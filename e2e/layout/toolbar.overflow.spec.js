const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const {
  openComponentFromWelcome,
  clickExpectedExampleButton
} = require('../helpers/workspaceDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const { selectReplicateMode } = require('../helpers/uiDriver');
const { waitForOwnerReady } = require('../../test-support/readiness');
const { clickPaintedSvgTarget } = require('../helpers/svgGeometry');
const { selectLegend, selectTitle } = require('../helpers/graphPresentationToolbar');
const { COMPONENT_CATALOG } = require('../../test-support/componentCatalog');

const LINE_TOOLBAR = '#linePage:not([hidden]) .workspace-toolbar';

async function openLineExample(page) {
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible();
  await openComponentFromWelcome(page, { type: 'line', pageId: 'linePage' }, { first: true });
  await clickExpectedExampleButton(page, 'lineLoadExample');
  await page.waitForFunction(() => document.querySelectorAll('#linePlot path[data-series]').length > 0);
}

async function constrainLineToolbar(page, width = 400) {
  await page.addStyleTag({
    content: `${LINE_TOOLBAR}{width:${width}px!important;max-width:${width}px!important}`
  });
  await page.evaluate(() => {
    const toolbar = document.querySelector('#linePage:not([hidden]) .workspace-toolbar');
    window.Shared?.toolbarOverflow?.refresh?.(toolbar);
  });
}

async function activeRailState(page) {
  return page.evaluate(() => {
    const toolbar = document.querySelector('#linePage:not([hidden]) .workspace-toolbar');
    const section = toolbar?.querySelector('.workspace-toolbar__section--active');
    const shell = section?.querySelector('[data-toolbar-overflow-shell="1"]');
    const viewport = section?.querySelector('[data-toolbar-overflow-viewport="1"]');
    const track = section?.querySelector('[data-toolbar-overflow-track="1"]');
    const previous = section?.querySelector('[data-toolbar-overflow-direction="previous"]');
    const next = section?.querySelector('[data-toolbar-overflow-direction="next"]');
    return {
      sectionId: section?.dataset?.toolbarSectionId || null,
      overflow: shell?.dataset?.toolbarOverflow || null,
      scrollLeft: viewport?.scrollLeft || 0,
      maxScroll: viewport ? Math.max(0, viewport.scrollWidth - viewport.clientWidth) : 0,
      previousVisible: !!previous && !previous.hidden && !previous.disabled,
      nextVisible: !!next && !next.hidden && !next.disabled,
      controlCount: track?.querySelectorAll('button,input,select').length || 0,
      duplicateControlIds: (() => {
        const ids = Array.from(toolbar?.querySelectorAll('[id]') || []).map(node => node.id).filter(Boolean);
        return ids.filter((id, index) => ids.indexOf(id) !== index);
      })()
    };
  });
}

function expectRibbonFormGeometry(geometry, context) {
  expect(geometry.scrollWidth, context).toBeLessThanOrEqual(geometry.clientWidth);
  expect(geometry.anchorGap, context).toBeGreaterThanOrEqual(-1);
  expect(geometry.anchorGap, context).toBeLessThanOrEqual(2);
  for (const row of geometry.rows) expect(row.row?.height, `${context}: ${row.text}`).toBeGreaterThanOrEqual(24);
  const starts = geometry.rows.filter(row => row.label && row.control && !row.action && !row.dependent
    && Math.abs(row.label.x - row.control.x) >= 1).map(row => row.control.x);
  if (starts.length > 1) expect(Math.max(...starts) - Math.min(...starts), context).toBeLessThanOrEqual(1);
}

test('ribbon dropdown form reference captures', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 540, height: 580 });
  await openLineExample(page);
  const toolbar = page.locator(LINE_TOOLBAR);
  const axis = page.locator('#lineSvg [data-axis-hit-target="1"][data-axis-key="y"]').first();
  await clickPaintedSvgTarget(page, axis);
  await toolbar.getByRole('tab', { name: 'Format', exact: true }).click();
  await expect(toolbar.getByRole('button', { name: 'Size & style', exact: true })).toBeVisible();

  const captures = [];
  const stage = process.env.GRAPHITIX_DROPDOWN_EVIDENCE_STAGE || 'latest';
  const evidenceDir = path.resolve(process.cwd(), 'artifacts/toolbar-body-grouping-2026-12-28/review/dropdown-composition', stage);
  fs.mkdirSync(evidenceDir, { recursive: true });
  async function capture(label, target, file, scrollBottomFile = null) {
    await target.click();
    const tray = page.locator(`${LINE_TOOLBAR} .ribbon-tray:not([hidden])`);
    await expect(tray).toBeVisible();
    const geometry = await tray.evaluate(element => {
      const rect = node => {
        const box = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        return { label: node.getAttribute('aria-label') || node.textContent.trim(),
          x: box.x, y: box.y, width: box.width, height: box.height,
          display: style.display, gridColumns: style.gridTemplateColumns,
          margin: style.margin, gap: style.gap };
      };
      const trigger = element.previousElementSibling.getBoundingClientRect();
      const rows = Array.from(element.querySelectorAll('.ribbon-form-row')).filter(node => !node.hidden).map(node => {
        const children = Array.from(node.children);
        const label = children[0];
        const control = node.classList.contains('ribbon-form-row--action') ? label
          : node.classList.contains('ribbon-form-row--dependent') ? label
            : children.slice(1).find(child => child.getClientRects().length && getComputedStyle(child).display !== 'none');
        const labelRect = label?.getBoundingClientRect();
        const controlRect = control?.getBoundingClientRect();
        return { text: node.textContent.trim().replace(/\s+/g, ' '),
          x: node.getBoundingClientRect().x, y: node.getBoundingClientRect().y,
          width: node.getBoundingClientRect().width, height: node.getBoundingClientRect().height,
          labelX: labelRect?.x ?? null, controlX: controlRect?.x ?? null,
          labelWidth: labelRect?.width ?? null, controlWidth: controlRect?.width ?? null,
          stacked: !!labelRect && !!controlRect && !node.classList.contains('ribbon-form-row--dependent')
            && Math.abs(labelRect.x - controlRect.x) < 1,
          dependent: node.classList.contains('ribbon-form-row--dependent'),
          action: node.classList.contains('ribbon-form-row--action') };
      });
      return { viewport: { width: innerWidth, height: innerHeight },
        rail: element.closest('.workspace-toolbar__section')?.querySelector('[data-toolbar-overflow-viewport="1"]')?.clientWidth,
        tray: rect(element), groups: Array.from(element.children).map(group => Array.from(group.children)
          .filter(row => row.matches('.ribbon-form-row') && !row.hidden).map(row => row.textContent.trim().replace(/\s+/g, ' '))),
        rows, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth,
        scrollHeight: element.scrollHeight, clientHeight: element.clientHeight,
        triggerGap: element.getBoundingClientRect().top - trigger.bottom,
        lengthBefore: (() => { const length = element.querySelector('.axis-controls-panel__field--length');
          return length ? getComputedStyle(length, '::before').content : null; })() };
    });
    expect(geometry.tray.width).toBeLessThanOrEqual(label === 'Line' ? 300 : 352);
    expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.clientWidth);
    expect(geometry.triggerGap).toBeGreaterThanOrEqual(0);
    expect(geometry.triggerGap).toBeLessThanOrEqual(2);
    for (const row of geometry.rows) {
      expect(row.height).toBeGreaterThanOrEqual(24);
    }
    const controlStarts = geometry.rows.filter(row => !row.action && !row.stacked)
      .map(row => row.controlX).filter(Number.isFinite);
    if (controlStarts.length > 1) expect(Math.max(...controlStarts) - Math.min(...controlStarts),
      JSON.stringify(geometry.rows)).toBeLessThanOrEqual(1);
    if (label === 'Size & style') expect(geometry.lengthBefore).toBe('none');
    if (label === 'Line') {
      expect(geometry.rows.map(row => row.text)).toEqual([
        expect.stringMatching(/^Scope/), expect.stringMatching(/^Style/), 'Thickness', expect.stringMatching(/^Transparency/)
      ]);
    }
    if (label === 'Symbol') expect(geometry.rows).toHaveLength(6);
    captures.push({ label, geometry });
    await page.screenshot({ path: path.join(evidenceDir, file) });
    if (scrollBottomFile) {
      const lastControl = tray.locator('input[type="checkbox"][aria-label^="Connect points"]');
      await lastControl.focus();
      const scrolled = await tray.evaluate(element => {
        element.scrollTop = element.scrollHeight;
        const rows = Array.from(element.querySelectorAll('.ribbon-form-row')).filter(node => !node.hidden);
        return { top: element.scrollTop, max: element.scrollHeight - element.clientHeight,
          overflowY: getComputedStyle(element).overflowY, firstRowTop: rows[0]?.getBoundingClientRect().top,
          lastRowBottom: rows.at(-1)?.getBoundingClientRect().bottom,
          trayBottom: element.getBoundingClientRect().bottom };
      });
      expect(scrolled.top, JSON.stringify(scrolled)).toBeGreaterThan(0);
      expect(scrolled.lastRowBottom).toBeLessThanOrEqual(scrolled.trayBottom + 1);
      captures[captures.length - 1].scrollBottom = scrolled;
      await tray.screenshot({ path: path.join(evidenceDir, scrollBottomFile) });
    }
    await page.keyboard.press('Escape');
  }

  await capture('Size & style', toolbar.getByRole('button', { name: 'Size & style', exact: true }), 'size-and-style-reference.png');
  const series = page.locator('#lineSvg path[data-line-style-role="line"][data-series]').first();
  await clickPaintedSvgTarget(page, series);
  await toolbar.getByRole('tab', { name: 'Format', exact: true }).click();
  await capture('Symbol', toolbar.getByRole('button', { name: 'Symbol', exact: true }), 'symbol-reference.png');
  await capture('Line', toolbar.getByRole('button', { name: 'Line', exact: true }), 'line-reference.png');
  await page.setViewportSize({ width: 320, height: 400 });
  await page.evaluate(() => window.Shared?.toolbarOverflow?.refresh?.(
    document.querySelector('#linePage:not([hidden]) .workspace-toolbar')));
  const narrowAxis = page.locator('#lineSvg [data-axis-hit-target="1"][data-axis-key="y"]').first();
  await clickPaintedSvgTarget(page, narrowAxis);
  await toolbar.getByRole('tab', { name: 'Format', exact: true }).click();
  await capture('Size & style', toolbar.getByRole('button', { name: 'Size & style', exact: true }), 'size-and-style-320x400.png');
  const narrowSeries = page.locator('#lineSvg path[data-line-style-role="line"][data-series]').first();
  await clickPaintedSvgTarget(page, narrowSeries);
  await toolbar.getByRole('tab', { name: 'Format', exact: true }).click();
  const symbolButton = toolbar.getByRole('button', { name: 'Symbol', exact: true });
  await capture('Symbol', symbolButton, 'symbol-320x400.png');
  expect(captures.at(-1).geometry.scrollHeight).toBe(captures.at(-1).geometry.clientHeight);
  await capture('Line', toolbar.getByRole('button', { name: 'Line', exact: true }), 'line-320x400.png');
  // The six-row menu fits at 400px. Keep the overflow witness on a shorter screen.
  await page.setViewportSize({ width: 320, height: 260 });
  await capture('Symbol', symbolButton, 'symbol-320x260.png', 'symbol-320x260-bottom.png');
  await page.setViewportSize({ width: 1280, height: 840 });
  await clickPaintedSvgTarget(page, page.locator('#lineSvg text[data-font-role="xTitle"]').first());
  await toolbar.getByRole('tab', { name: 'Format', exact: true }).click();
  await page.setViewportSize({ width: 360, height: 580 });
  await toolbar.getByRole('button', { name: 'Title position', exact: true }).click();
  const positions = toolbar.locator('.ribbon-tray:visible');
  for (const title of ['Graph title', 'X-axis title', 'Y-axis title']) {
    await expect(positions.getByLabel(`${title} position`, { exact: true })).toBeVisible();
  }
  await positions.getByLabel('X-axis title position', { exact: true }).selectOption('outer-edge');
  await expect(positions.getByLabel('X-axis title distance in pixels')).toBeVisible();
  await expect(positions.locator('input:visible')).toHaveCount(1);
  await positions.screenshot({ path: path.join(evidenceDir, 'title-position.png') });
  await page.keyboard.press('Escape');
  await testInfo.attach('ribbon-dropdown-reference-metrics.json', {
    body: Buffer.from(JSON.stringify(captures, null, 2)), contentType: 'application/json'
  });
  fs.writeFileSync(path.join(evidenceDir, 'metrics.json'), JSON.stringify(captures, null, 2) + '\n');
});

for (const component of COMPONENT_CATALOG) {
  test(`toolbar dropdown route inventory: ${component.type}`, async ({ page }) => {
    test.setTimeout(180_000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 320, height: 560 });
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, { type: component.type, pageId: component.pageId },
      { first: true, loadExample: true });
    const toolbar = page.locator(`#${component.pageId}:not([hidden]) .workspace-toolbar`);
    const keyboardFormat = {
      venn: { plotId: 'stage', point: '[data-venn-trace-id]', host: '.venn-upset-trace-controls' },
      box: { plotId: 'boxPlot', point: '[data-box-shape="body"]:not([data-summary-line="1"])', host: '.font-toolbar-host[data-font-toolbar-scope="box"]' },
      scatter: { plotId: 'scatterPlot', point: '[data-scatter-point-interaction]', host: '.font-toolbar-host[data-font-toolbar-scope="scatter"]' },
      pca: { plotId: 'pcaPlot', point: '[data-pca-point-interaction]', host: '.font-toolbar-host[data-font-toolbar-scope="pca"]' },
      heatmap: { plotId: 'heatmapSvg', point: '[data-heatmap-cell-hit-layer="1"]', host: '.font-toolbar-host[data-font-toolbar-scope="heatmap"]', focusTarget: true },
      line: { plotId: 'linePlot', point: 'path[data-line-style-role="line"][data-series]:not([data-plot-point="1"]):not([data-line-overlay])', host: '.font-toolbar-host[data-font-toolbar-scope="line"]' },
      hist: { plotId: 'histPlot', point: '[data-hist-bar="1"]', host: '.font-toolbar-host[data-font-toolbar-scope="hist"]' },
      roc: { plotId: 'rocPlot', point: 'path[data-series]', host: '.font-toolbar-host[data-font-toolbar-scope="roc"]' },
      survival: { plotId: 'survivalPlot', point: 'path[data-survival-series-color-target="stroke"][data-group]:not([data-survival-censor-mark="1"])', host: '.font-toolbar-host[data-font-toolbar-scope="survival"]' },
      pie: { plotId: 'piePlot', point: '[data-pie-trace="1"]', host: '.font-toolbar-host[data-font-toolbar-scope="pie"]' }
    };
    const tabTargets = await toolbar.locator('[data-toolbar-section-target]').evaluateAll(nodes => nodes.map(node => ({
      id: node.dataset.toolbarSectionTarget,
      label: node.getAttribute('aria-label') || node.textContent.trim().replace(/\s+/g, ' ')
    })));
    const evidenceDir = path.resolve(process.cwd(), 'artifacts/toolbar-body-grouping-2026-12-28/review/dropdown-composition',
      'route-audit-final-2026-12-30', component.type);
    fs.mkdirSync(evidenceDir, { recursive: true });
    const records = [];
    const sectionStates = [];
    for (const tabInfo of tabTargets) {
      const tab = toolbar.locator(`[data-toolbar-section-target="${tabInfo.id}"]`);
      if (!await tab.isVisible()) continue;
      await tab.click();
      if (tabInfo.id.includes('format') && keyboardFormat[component.type]) {
        const format = keyboardFormat[component.type];
        const plot = page.locator(`#${component.pageId}:not([hidden]) #${format.plotId}`);
        const mark = plot.locator(format.point).first();
        await expect(mark).toBeVisible();
        await (format.focusTarget ? mark : plot).focus();
        await page.keyboard.press('ArrowRight');
        await expect(mark).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(page.locator(`#${component.pageId}:not([hidden]) ${format.host}`).last()).toBeVisible();
      }
      const section = toolbar.locator('.workspace-toolbar__section--active');
      await expect(section).toBeVisible();
      await page.evaluate(selector => window.Shared?.toolbarOverflow?.refresh?.(document.querySelector(selector)),
        `#${component.pageId}:not([hidden]) .workspace-toolbar`);
      sectionStates.push(await section.evaluate(node => {
        const viewport = node.querySelector('[data-toolbar-overflow-viewport="1"]');
        const track = node.querySelector('[data-toolbar-overflow-track="1"]');
        return { id: node.dataset.toolbarSectionId, width: node.getBoundingClientRect().width,
          overflow: node.querySelector('[data-toolbar-overflow-shell="1"]')?.dataset.toolbarOverflow || null,
          scrollWidth: viewport?.scrollWidth || 0, clientWidth: viewport?.clientWidth || 0,
          trackWidth: track?.getBoundingClientRect().width || 0,
          panels: Array.from(node.querySelectorAll('.workspace-toolbar__panel')).map(panel => ({
            className: String(panel.className || ''), title: panel.querySelector('.workspace-toolbar__panel-title')?.textContent.trim() || '',
            width: panel.getBoundingClientRect().width, hidden: panel.hidden,
            provider: panel.dataset.ribbonProvider || panel.dataset.xyRegressionOverlayPanel || panel.dataset.xyUncertaintyAppearance || null
          })) };
      }));
      await page.screenshot({ path: path.join(evidenceDir, `${tabInfo.id}-inline.png`) });
      const triggers = section.locator('[data-ribbon-disclosure="1"]');
      const count = await triggers.count();
      for (let index = 0; index < count; index += 1) {
        const trigger = triggers.nth(index);
        if (!await trigger.isVisible()) continue;
        const label = await trigger.getAttribute('aria-label');
        const provider = await trigger.evaluate(node => {
          const panel = node.closest('.workspace-toolbar__panel');
          return panel?.dataset.ribbonProvider || panel?.dataset.xyRegressionOverlayPanel
            || panel?.dataset.xyUncertaintyAppearance || panel?.className || 'unknown-provider';
        });
        await trigger.scrollIntoViewIfNeeded();
        await trigger.click();
        const tray = section.locator('.ribbon-tray:not([hidden])');
        await expect(tray).toBeVisible();
        const geometry = await tray.evaluate(element => ({
          x: element.getBoundingClientRect().x,
          y: element.getBoundingClientRect().y,
          width: element.getBoundingClientRect().width,
          height: element.getBoundingClientRect().height,
          anchorGap: element.getBoundingClientRect().top - element.previousElementSibling.getBoundingClientRect().bottom,
          maxHeight: getComputedStyle(element).maxHeight,
          overflowX: getComputedStyle(element).overflowX,
          overflowY: getComputedStyle(element).overflowY,
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
          scrollHeight: element.scrollHeight,
          clientHeight: element.clientHeight,
          rows: Array.from(element.querySelectorAll('.ribbon-form-row')).filter(row => !row.hidden).map(row => {
            const cells = Array.from(row.children).filter(child => child.getClientRects().length);
            const label = cells[0];
            const control = cells.slice(1).find(child => getComputedStyle(child).display !== 'none') || null;
            const box = node => { const rect = node?.getBoundingClientRect(); return rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null; };
            return { text: row.textContent.trim().replace(/\s+/g, ' '), row: box(row), label: box(label), control: box(control),
              action: row.classList.contains('ribbon-form-row--action'), dependent: row.classList.contains('ribbon-form-row--dependent') };
          })
        }));
        expectRibbonFormGeometry(geometry, `${component.type} ${tabInfo.id} ${label}`);
        const safe = String(label || 'unnamed').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        const file = `${tabInfo.id}-${safe || index}.png`;
        await page.screenshot({ path: path.join(evidenceDir, file) });
        records.push({ component: component.type, section: tabInfo.id, label, provider, file, geometry });
        await page.keyboard.press('Escape');
        await expect(tray).toBeHidden();
      }
    }
    if (['box', 'scatter', 'pca', 'line', 'hist', 'roc', 'survival'].includes(component.type)) {
      const axis = page.locator(`#${component.pageId}:not([hidden]) [data-axis-hit-target="1"][data-axis-key="y"]`).first();
      if (await axis.count()) {
        const formatTab = toolbar.locator('[data-toolbar-section-target*="format"]');
        await formatTab.click();
        await clickPaintedSvgTarget(page, axis);
        const section = toolbar.locator('.workspace-toolbar__section--active');
        await expect(section).toBeVisible();
        await expect(section.locator('.axis-controls-panel')).toBeVisible();
        await page.evaluate(selector => window.Shared?.toolbarOverflow?.refresh?.(document.querySelector(selector)),
          `#${component.pageId}:not([hidden]) .workspace-toolbar`);
        const sectionId = await section.getAttribute('data-toolbar-section-id');
        await page.screenshot({ path: path.join(evidenceDir, `${sectionId}-axis-inline.png`) });
        const triggers = section.locator('[data-ribbon-disclosure="1"]');
        for (let index = 0; index < await triggers.count(); index += 1) {
          const trigger = triggers.nth(index);
          if (!await trigger.isVisible()) continue;
          const label = await trigger.getAttribute('aria-label');
          const provider = await trigger.evaluate(node => node.closest('.workspace-toolbar__panel')?.className || 'unknown-provider');
          await trigger.scrollIntoViewIfNeeded();
          await trigger.click();
          const tray = section.locator('.ribbon-tray:not([hidden])');
          await expect(tray, `${component.type} axis ${label}`).toBeVisible();
          const geometry = await tray.evaluate(element => ({
            x: element.getBoundingClientRect().x, y: element.getBoundingClientRect().y,
            width: element.getBoundingClientRect().width, height: element.getBoundingClientRect().height,
            anchorGap: element.getBoundingClientRect().top - element.previousElementSibling.getBoundingClientRect().bottom,
            overflowX: getComputedStyle(element).overflowX, overflowY: getComputedStyle(element).overflowY,
            scrollWidth: element.scrollWidth, clientWidth: element.clientWidth,
            scrollHeight: element.scrollHeight, clientHeight: element.clientHeight,
            rows: Array.from(element.querySelectorAll('.ribbon-form-row')).filter(row => !row.hidden).map(row => {
              const cells = Array.from(row.children).filter(child => child.getClientRects().length);
              const label = cells[0];
              const control = cells.slice(1).find(child => getComputedStyle(child).display !== 'none') || null;
              const box = node => { const rect = node?.getBoundingClientRect(); return rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null; };
              return { text: row.textContent.trim().replace(/\s+/g, ' '), row: box(row), label: box(label), control: box(control),
                action: row.classList.contains('ribbon-form-row--action'), dependent: row.classList.contains('ribbon-form-row--dependent') };
            })
          }));
          expectRibbonFormGeometry(geometry, `${component.type} ${sectionId} axis ${label}`);
          const safe = String(label || 'unnamed').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
          const file = `${sectionId}-axis-${safe || index}.png`;
          await page.screenshot({ path: path.join(evidenceDir, file) });
          records.push({ component: component.type, section: sectionId, context: 'axis', label, provider, file, geometry });
          await page.keyboard.press('Escape');
          await expect(tray).toBeHidden();
        }
      }
    }
    fs.writeFileSync(path.join(evidenceDir, 'route-ledger.json'), JSON.stringify({
      component: component.type, pageId: component.pageId, viewport: { width: 320, height: 560 },
      tabs: tabTargets, sections: sectionStates, disclosures: records
    }, null, 2) + '\n');
    expect(tabTargets.length, component.type).toBeGreaterThan(0);
  });
}

for (const viewport of [
  { width: 320, height: 400 }, { width: 540, height: 580 }, { width: 768, height: 720 },
  { width: 1280, height: 590 }, { width: 1365, height: 768 }
]) {
  test(`Transform dropdown fits ${viewport.width}x${viewport.height}`, async ({ page }, testInfo) => {
    test.setTimeout(60_000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize(viewport);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true, loadExample: true });
    const toolbar = page.locator('#boxPage:not([hidden]) .workspace-toolbar');
    await toolbar.locator('[data-toolbar-section-target*="data"]').click();
    const safe = `${viewport.width}x${viewport.height}`;
    const evidenceDir = path.resolve(process.cwd(), 'artifacts/toolbar-body-grouping-2026-12-28/review/dropdown-composition/transform-final-2026-12-30');
    fs.mkdirSync(evidenceDir, { recursive: true });
    const trigger = toolbar.getByRole('button', { name: 'Transform', exact: true });
    await expect(trigger).toBeVisible();
    await trigger.click();
    const tray = toolbar.locator('.ribbon-tray:not([hidden])');
    await expect(tray).toBeVisible();
    const geometry = await tray.evaluate(element => {
      const options = element.querySelector('.workspace-toolbar__transform-row--options');
      return { x: element.getBoundingClientRect().x, y: element.getBoundingClientRect().y,
        width: element.getBoundingClientRect().width, height: element.getBoundingClientRect().height,
        maxHeight: getComputedStyle(element).maxHeight, overflowX: getComputedStyle(element).overflowX,
        overflowY: getComputedStyle(element).overflowY, scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth, scrollHeight: element.scrollHeight, clientHeight: element.clientHeight,
        optionColumns: options ? getComputedStyle(options).gridTemplateColumns : '',
        families: Array.from(element.querySelectorAll('.ribbon-family')).map(family => ({
          name: family.firstElementChild?.textContent.trim(), buttons: family.querySelectorAll('button').length,
          width: family.getBoundingClientRect().width, height: family.getBoundingClientRect().height
        })),
        controls: Array.from(element.querySelectorAll('[data-xy-transform-scope], [data-transform-output], [data-transform-multi-toggle], [data-transform-apply], [data-transform-clear]')).map(node => ({
          label: node.getAttribute('aria-label') || node.textContent.trim(), visible: !!node.getClientRects().length,
          disabled: !!node.disabled
        })) };
    });
    expect(geometry.scrollWidth, safe).toBeLessThanOrEqual(geometry.clientWidth);
    await page.screenshot({ path: path.join(evidenceDir, `transform-${safe}-top.png`) });
    expect(geometry.width).toBeCloseTo(Math.min(560, viewport.width - 16), 0);
    expect(geometry.optionColumns.split(' ')).toHaveLength(viewport.width >= 540 ? 2 : 1);
    if (geometry.scrollHeight > geometry.clientHeight) {
      const bottom = await tray.evaluate(element => {
        element.scrollTo({ top: element.scrollHeight, behavior: 'instant' });
        return { top: element.scrollTop, max: element.scrollHeight - element.clientHeight,
          lastFamilyBottom: element.querySelector('.ribbon-family:last-child')?.getBoundingClientRect().bottom,
          trayBottom: element.getBoundingClientRect().bottom };
      });
      expect(bottom.top).toBeGreaterThan(0);
      expect(bottom.lastFamilyBottom).toBeLessThanOrEqual(bottom.trayBottom + 1);
      geometry.scrollBottom = bottom;
      await page.screenshot({ path: path.join(evidenceDir, `transform-${safe}-bottom.png`) });
      const custom = tray.locator('[data-transform-option="custom"]');
      const customBox = await custom.evaluate(element => {
        const rect = element.getBoundingClientRect();
        const tray = element.closest('.ribbon-tray');
        const trayRect = tray.getBoundingClientRect();
        const family = element.closest('.ribbon-family');
        const familyRect = family?.getBoundingClientRect();
        return { top: rect.top, bottom: rect.bottom, position: getComputedStyle(element).position,
          parent: element.parentElement?.className, family: family?.textContent.trim(),
          familyTop: familyRect?.top, familyBottom: familyRect?.bottom,
          trayTop: trayRect.top, trayBottom: trayRect.bottom, scrollTop: tray.scrollTop,
          contained: rect.top >= trayRect.top && rect.bottom <= trayRect.bottom };
      });
      expect(customBox.contained, JSON.stringify(customBox)).toBe(true);
      await custom.click();
      const customDialog = tray.getByRole('dialog', { name: 'Custom transformation' });
      await expect(customDialog).toBeVisible();
      await expect(customDialog.locator('[data-transform-custom-input="1"]')).toBeInViewport();
      await page.screenshot({ path: path.join(evidenceDir, `transform-${safe}-custom-formula.png`) });
      await customDialog.getByRole('button', { name: 'Close', exact: true }).click();
    }
    const multiple = tray.locator('[data-transform-multi-toggle="1"]');
    await multiple.check();
    const actions = tray.locator('[data-transform-apply="1"], [data-transform-clear="1"]');
    await expect(actions).toHaveCount(2);
    await expect(actions.first()).toBeVisible();
    const tops = await actions.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().top));
    expect(tops[0]).toBeCloseTo(tops[1], 0);
    await page.screenshot({ path: path.join(evidenceDir, `transform-${safe}-multiple-actions.png`) });
    fs.writeFileSync(path.join(evidenceDir, `transform-${safe}.json`), JSON.stringify({ viewport, geometry }, null, 2) + '\n');
    await testInfo.attach('transform-dropdown-metrics.json', {
      body: Buffer.from(JSON.stringify({ viewport, geometry }, null, 2)), contentType: 'application/json'
    });
  });
}

test('Custom formula editor stays inside each eligible Transform owner and Escape cancels in place', async ({ page }) => {
  test.setTimeout(300_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 320, height: 560 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const evidenceDir = path.resolve(process.cwd(), 'artifacts/toolbar-body-grouping-2026-12-28/review/dropdown-composition/conditional-final-2026-12-30/transform-custom');
  fs.mkdirSync(evidenceDir, { recursive: true });
  const captures = [];
  const owners = ['box', 'scatter', 'pca', 'line', 'heatmap', 'hist', 'surface'];

  for (const [index, type] of owners.entries()) {
    const component = COMPONENT_CATALOG.find(item => item.type === type);
    await openComponentFromWelcome(page, component, { first: index === 0, loadExample: true });
    const ownerId = await page.evaluate(() => window.Main.session.getActiveTab().id);
    await waitForOwnerReady(page, { type, expectedTabId: ownerId, requireIdle: true, requirePublished: true });
    const root = page.locator(`#${component.pageId}:not([hidden])`);
    const toolbar = root.locator('.workspace-toolbar');
    await toolbar.locator('[data-toolbar-section-target*="data"]').click();
    const trigger = toolbar.locator('.workspace-toolbar__section--active [data-ribbon-disclosure="1"][aria-label="Transform"]');
    await expect(trigger, `${type} Transform disclosure`).toBeVisible();
    await trigger.click();
    const tray = toolbar.locator('.workspace-toolbar__section--active .ribbon-tray:not([hidden])');
    await expect(tray).toBeVisible();
    expect(await tray.evaluate(node => node.scrollWidth <= node.clientWidth), `${type} Transform horizontal fit`).toBe(true);
    const custom = tray.locator('[data-transform-option="custom"]');
    await custom.scrollIntoViewIfNeeded();
    await expect(custom).toBeVisible();
    const tabIdsBefore = await page.locator('#workspaceTabsList .workspace-tab').evaluateAll(nodes => nodes.map(node => node.dataset.tabId));
    await custom.click();
    const editor = tray.getByRole('dialog', { name: 'Custom transformation' });
    const input = editor.locator('[data-transform-custom-input="1"]');
    await expect(editor, `${type} custom editor`).toBeVisible();
    await expect(input).toBeVisible();
    const dataBefore = await page.evaluate(ownerType => JSON.stringify(window.Components[ownerType].getPayload()?.data ?? null), type);
    await input.fill('x*7');
    await expect(input).toHaveValue('x*7');
    const geometry = await page.evaluate(() => {
      const tray = document.querySelector('.workspace-toolbar__section--active .ribbon-tray:not([hidden])');
      const editor = tray?.querySelector('[role="dialog"][aria-label="Custom transformation"]');
      if (!tray || !editor) return null;
      const rect = node => { const box = node.getBoundingClientRect(); return { left: box.left, right: box.right, top: box.top, bottom: box.bottom }; };
      return { tray: rect(tray), editor: rect(editor), scrollWidth: tray.scrollWidth, clientWidth: tray.clientWidth };
    });
    expect(geometry, `${type} editor geometry`).not.toBeNull();
    expect(geometry.editor.left).toBeGreaterThanOrEqual(geometry.tray.left);
    expect(geometry.editor.right).toBeLessThanOrEqual(geometry.tray.right + 1);
    expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.clientWidth);
    const topFile = `${type}-custom-formula-top-320x560.png`;
    await page.screenshot({ path: path.join(evidenceDir, topFile) });
    const bottomGeometry = await tray.evaluate(node => {
      node.scrollTo({ top: node.scrollHeight, behavior: 'instant' });
      const rect = node.getBoundingClientRect();
      const close = node.querySelector('[data-transform-custom-close="1"]')?.getBoundingClientRect();
      return { scrollTop: node.scrollTop, maxScroll: node.scrollHeight - node.clientHeight,
        trayBottom: rect.bottom, closeBottom: close?.bottom ?? null };
    });
    expect(bottomGeometry.scrollTop).toBeGreaterThan(0);
    expect(bottomGeometry.closeBottom).not.toBeNull();
    expect(bottomGeometry.closeBottom).toBeLessThanOrEqual(bottomGeometry.trayBottom + 1);
    await expect(editor.locator('[data-transform-custom-close="1"]')).toBeInViewport();
    const bottomFile = `${type}-custom-formula-bottom-320x560.png`;
    await page.screenshot({ path: path.join(evidenceDir, bottomFile) });
    await page.keyboard.press('Escape');
    await expect(editor, `${type} Escape closes only the custom editor`).toBeHidden();
    await expect(tray, `${type} Escape keeps Transform open`).toBeVisible();
    await expect(custom, `${type} Escape restores Custom focus`).toBeFocused();
    await custom.click();
    await expect(editor).toBeVisible();
    await expect(input).toHaveValue('x*7');
    await page.keyboard.press('Escape');
    await expect(editor).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(tray).toBeHidden();
    await expect(trigger).toBeFocused();
    const dataAfter = await page.evaluate(ownerType => JSON.stringify(window.Components[ownerType].getPayload()?.data ?? null), type);
    expect(dataAfter, `${type} Escape does not execute the transform`).toBe(dataBefore);
    const tabIdsAfter = await page.locator('#workspaceTabsList .workspace-tab').evaluateAll(nodes => nodes.map(node => node.dataset.tabId));
    expect(tabIdsAfter).toEqual(tabIdsBefore);
    captures.push({ type, ownerId, viewport: { width: 320, height: 560 }, geometry, bottomGeometry, escape: 'draft-retained-without-execution-then-tray', tabIdsUnchanged: true, files: [topFile, bottomFile] });
  }
  fs.writeFileSync(path.join(evidenceDir, 'custom-formula-owner-ledger.json'), JSON.stringify(captures, null, 2) + '\n');
});

async function expectIconDisclosures(triggers) {
  const audit = await triggers.evaluateAll(buttons => buttons.map(button => {
    const label = button.querySelector('.ribbon-disclosure__label');
    const text = label.getBoundingClientRect();
    const icon = button.querySelector('svg.ribbon-disclosure__icon[aria-hidden="true"]').getBoundingClientRect();
    const arrow = button.querySelector('.ribbon-disclosure__chevron[aria-hidden="true"]').getBoundingClientRect();
    return {
      label: button.getAttribute('aria-label'),
      icon: icon.width > 0,
      caption: label.textContent.trim(),
      height: button.getBoundingClientRect().height,
      top: button.getBoundingClientRect().top,
      arrowWidth: arrow.width,
      placement: text.bottom <= icon.top && icon.bottom < arrow.top
        && Math.abs(arrow.left + arrow.width / 2 - icon.left - icon.width / 2) < 1
        && Math.abs(text.left + text.width / 2 - icon.left - icon.width / 2) < 1
    };
  }));
  expect(audit.length).toBeGreaterThan(0);
  for (const disclosure of audit) {
    expect(disclosure.icon).toBe(true);
    expect(disclosure.caption).toBe(disclosure.label);
    expect(disclosure.height).toBe(47);
    expect(disclosure.top, disclosure.label).toBeCloseTo(audit[0].top, 0);
    expect(disclosure.arrowWidth).toBeGreaterThan(0);
    expect(disclosure.arrowWidth).toBeLessThanOrEqual(7);
    expect(disclosure.placement, disclosure.label).toBe(true);
  }
}

test('toolbar controls stay left-aligned even when the ribbon fits', async ({ page }) => {
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true, loadExample: true });
  const root = page.locator('#boxPage:not([hidden])');
  const toolbar = root.locator('.workspace-toolbar');
  const shell = toolbar.locator('.workspace-toolbar__section--active [data-toolbar-overflow-shell="1"]');
  const leftGap = () => shell.evaluate(el => {
    const viewport = el.querySelector('[data-toolbar-overflow-viewport="1"]');
    const track = el.querySelector('[data-toolbar-overflow-track="1"]');
    return track.getBoundingClientRect().left - viewport.getBoundingClientRect().left;
  });

  await expect(shell).toHaveAttribute('data-toolbar-overflow', '0');
  await expect.poll(leftGap).toBeCloseTo(0, 0);
  await page.setViewportSize({ width: 1320, height: 900 });
  await toolbar.locator('.workspace-toolbar__tab', { hasText: /^Data$/ }).click();
  await expect(shell).toHaveAttribute('data-toolbar-overflow', '0');
  await expect(toolbar.getByRole('button', { name: 'Transform', exact: true })).toBeVisible();
  await expect.poll(leftGap).toBeCloseTo(0, 0);

  await toolbar.locator('.workspace-toolbar__tab', { hasText: /^General$/ }).click();
  await expect(shell).toHaveAttribute('data-toolbar-overflow', '0');
  await expect.poll(leftGap).toBeCloseTo(0, 0);
  await root.locator('#boxSvg [data-box-shape="body"][data-trace="1"]:not([data-summary-line])').first().dispatchEvent('click');
  await expect(root.locator('.box-shape-controls')).toBeVisible();
  await expect.poll(leftGap).toBeCloseTo(0, 0);
  await page.setViewportSize({ width: 2600, height: 900 });
  await expect(shell).toHaveAttribute('data-toolbar-overflow', '0');
  await expect.poll(leftGap).toBeCloseTo(0, 0);
  await toolbar.locator('.workspace-toolbar__tab', { hasText: /^Data$/ }).click();
  await expect(shell).toHaveAttribute('data-toolbar-overflow', '0');
  await expect.poll(leftGap).toBeCloseTo(0, 0);
  await page.setViewportSize({ width: 1320, height: 900 });
  await expect(shell).toHaveAttribute('data-toolbar-overflow', '0');
  await expect.poll(leftGap).toBeCloseTo(0, 0);
  await page.setViewportSize({ width: 2600, height: 900 });
  await expect(shell).toHaveAttribute('data-toolbar-overflow', '0');
  await expect.poll(leftGap).toBeCloseTo(0, 0);
});

async function expectFlush(button) {
  await expect(button).toBeVisible();
  const edge = await button.evaluate(el => {
    const content = el.closest('.workspace-toolbar__content');
    const outer = content.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    const previous = el.dataset.toolbarOverflowDirection === 'previous';
    const style = getComputedStyle(el);
    const outerStyle = getComputedStyle(content);
    return {
      edgeGap: Math.abs(previous ? rect.left - outer.left : outer.right - rect.right),
      topGap: Math.abs(rect.top - outer.top),
      bottomGap: Math.abs(outer.bottom - rect.bottom),
      outerCornersMatch: previous
        ? style.borderTopLeftRadius === outerStyle.borderTopLeftRadius && style.borderBottomLeftRadius === outerStyle.borderBottomLeftRadius
        : style.borderTopRightRadius === outerStyle.borderTopRightRadius && style.borderBottomRightRadius === outerStyle.borderBottomRightRadius,
      innerCornersSquare: previous
        ? style.borderTopRightRadius === '0px' && style.borderBottomRightRadius === '0px'
        : style.borderTopLeftRadius === '0px' && style.borderBottomLeftRadius === '0px'
    };
  });
  expect(edge.edgeGap).toBeLessThan(0.5);
  expect(edge.topGap).toBeLessThan(0.5);
  expect(edge.bottomGap).toBeLessThan(0.5);
  expect(edge.outerCornersMatch).toBe(true);
  expect(edge.innerCornersSquare).toBe(true);
}

test('the General ribbon reserves space only for available overflow directions', async ({ page }) => {
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 400, height: 900 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true, loadExample: true });
  const toolbar = page.locator('#boxPage:not([hidden]) .workspace-toolbar');
  await toolbar.locator('.workspace-toolbar__tab', { hasText: 'General' }).click();
  const section = toolbar.locator('.workspace-toolbar__section--active');
  const shell = section.locator('[data-toolbar-overflow-shell="1"]');
  const viewport = shell.locator('[data-toolbar-overflow-viewport="1"]');
  const previous = shell.locator('[data-toolbar-overflow-direction="previous"]');
  const next = shell.locator('[data-toolbar-overflow-direction="next"]');
  const geometry = () => shell.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const view = el.querySelector('[data-toolbar-overflow-viewport="1"]');
    const viewRect = view.getBoundingClientRect();
    return {
      leftGap: viewRect.left - rect.left,
      rightGap: rect.right - viewRect.right,
      scrollLeft: view.scrollLeft,
      remaining: view.scrollWidth - view.clientWidth - view.scrollLeft
    };
  });

  await expect(shell).toHaveAttribute('data-toolbar-overflow', '1');
  await expectFlush(next);
  await expect.poll(async () => (await geometry()).leftGap).toBeCloseTo(0, 0);
  expect((await geometry()).rightGap).toBeGreaterThan(0);

  await next.click();
  await expectFlush(previous);
  // One item can span the entire remaining distance. Exercise the middle explicitly.
  await viewport.evaluate(el => { el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2; });
  await expectFlush(previous);
  await expectFlush(next);
  await expect.poll(async () => (await geometry()).leftGap).toBeGreaterThan(0);
  await viewport.evaluate(el => { el.scrollLeft = el.scrollWidth; });
  await expect.poll(async () => (await geometry()).rightGap).toBeCloseTo(0, 0);
  await expect.poll(async () => (await geometry()).remaining).toBeLessThanOrEqual(1);
  await expect(next).toBeHidden();
  await expectFlush(previous);
  await previous.click();
  await expectFlush(next);
  await viewport.evaluate(el => { el.scrollLeft = 0; });
  await expect.poll(async () => (await geometry()).leftGap).toBeCloseTo(0, 0);
  await expect(previous).toBeHidden();
  expect((await geometry()).scrollLeft).toBe(0);
});

test('toolbar overflow keeps General and Data controls in one scrollable owner rail', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await openLineExample(page);
  await constrainLineToolbar(page);

  await page.waitForFunction(() => {
    const shell = document.querySelector('#linePage:not([hidden]) .workspace-toolbar__section--active [data-toolbar-overflow-shell="1"]');
    return shell?.dataset?.toolbarOverflow === '1';
  });

  const initial = await activeRailState(page);
  expect(initial.overflow).toBe('1');
  expect(initial.previousVisible).toBe(false);
  expect(initial.nextVisible).toBe(true);
  expect(initial.duplicateControlIds).toEqual([]);

  const next = page.locator(`${LINE_TOOLBAR} .workspace-toolbar__section--active [data-toolbar-overflow-direction="next"]`);
  const generalSectionId = initial.sectionId;
  await next.click();
  await expect.poll(async () => (await activeRailState(page)).scrollLeft).toBeGreaterThan(0);
  await expect.poll(async () => (await activeRailState(page)).previousVisible).toBe(true);
  const scrolledGeneral = await activeRailState(page);
  expect(scrolledGeneral.sectionId).toBe(generalSectionId);
  expect(scrolledGeneral.previousVisible).toBe(true);

  await page.locator(`${LINE_TOOLBAR} .workspace-toolbar__tab`, { hasText: 'Data' }).click();
  await expect.poll(async () => (await activeRailState(page)).sectionId).toContain('data');
  const dataState = await activeRailState(page);
  expect(dataState.controlCount).toBeGreaterThan(1);
  expect(dataState.duplicateControlIds).toEqual([]);

  const dataSectionGeometry = await page.evaluate(() => {
    const section = document.querySelector('#linePage:not([hidden]) .workspace-toolbar__section--active');
    const buttons = section?.querySelector('.workspace-toolbar__buttons');
    const style = buttons ? getComputedStyle(buttons) : null;
    return {
      flexWrap: style?.flexWrap || null,
      sectionHeight: section?.getBoundingClientRect().height || 0,
      toolbarHeight: section?.closest('.workspace-toolbar__content')?.getBoundingClientRect().height || 0
    };
  });
  expect(dataSectionGeometry.flexWrap).toBe('nowrap');
  expect(dataSectionGeometry.sectionHeight).toBeLessThanOrEqual(dataSectionGeometry.toolbarHeight + 1);
  // Protect spacing and containment, not the chosen font, shade, or pixel size.
  await page.locator(LINE_TOOLBAR).getByRole('button', { name: 'Transform', exact: true }).click();
  const multiple = page.locator(LINE_TOOLBAR).getByLabel('Multiple', { exact: true });
  for (const checked of [false, true]) {
    await multiple.setChecked(checked);
    const geometry = await page.locator(`${LINE_TOOLBAR} .workspace-toolbar__panel--transform`).evaluate(panel => {
      const options = panel.querySelector('.workspace-toolbar__transform-row--options').getBoundingClientRect();
      const selection = panel.querySelector('.workspace-toolbar__transform-row--selection').getBoundingClientRect();
      const trigger = panel.querySelector('.ribbon-disclosure').getBoundingClientRect();
      const tray = panel.querySelector('.ribbon-tray').getBoundingClientRect();
      const ribbon = panel.closest('.workspace-toolbar__content').getBoundingClientRect();
      return {
        gap: options.top - selection.bottom,
        panelHeight: panel.getBoundingClientRect().height,
        ribbonHeight: ribbon.height,
        anchorGap: tray.top - trigger.bottom,
        triggerBottom: trigger.bottom,
        ribbonBottom: ribbon.bottom
      };
    });
    expect(geometry.gap).toBeGreaterThan(0);
    expect(geometry.panelHeight).toBeLessThanOrEqual(geometry.ribbonHeight + 1);
    expect(geometry.anchorGap).toBeGreaterThanOrEqual(0);
    expect(geometry.anchorGap).toBeLessThanOrEqual(1.5);
    expect(geometry.triggerBottom).toBeLessThanOrEqual(geometry.ribbonBottom + 1);
  }
  expect(issues.critical).toEqual([]);
});

test('format overflow reveals hidden panels and toolbar menus escape clipping', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 320, height: 400 });
  await openLineExample(page);
  await constrainLineToolbar(page, 230);

  await page.evaluate(() => {
    const path = document.querySelector('#linePlot path[data-series]');
    path?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
  });
  await page.waitForFunction(() => {
    const toolbar = document.querySelector('#linePage:not([hidden]) .workspace-toolbar');
    const section = toolbar?.querySelector('.workspace-toolbar__section--active');
    const visibleHost = section?.querySelector('.font-toolbar-host.font-toolbar-host--visible');
    return !!visibleHost;
  });
  await page.evaluate(() => {
    const toolbar = document.querySelector('#linePage:not([hidden]) .workspace-toolbar');
    window.Shared?.toolbarOverflow?.refresh?.(toolbar);
  });
  await page.waitForFunction(() => {
    const shell = document.querySelector('#linePage:not([hidden]) .workspace-toolbar__section--active [data-toolbar-overflow-shell="1"]');
    return shell?.dataset?.toolbarOverflow === '1';
  });

  const formatState = await activeRailState(page);
  const disclosures = page.locator(`${LINE_TOOLBAR} .workspace-toolbar__section--active [data-ribbon-disclosure="1"]`);
  await expectIconDisclosures(disclosures);
  const symbolTrigger = page.locator(`${LINE_TOOLBAR} .workspace-toolbar__section--active [data-ribbon-disclosure="1"][aria-label="Symbol"]`);
  await expect(symbolTrigger).toBeVisible();
  await symbolTrigger.click();
  const symbolTray = page.locator(`${LINE_TOOLBAR} .workspace-toolbar__section--active .ribbon-tray:not([hidden])`);
  await expect(symbolTray).toBeVisible();
  const symbolGeometry = await symbolTray.evaluate(tray => {
    const popup = tray.getBoundingClientRect();
    const anchor = tray.previousElementSibling.getBoundingClientRect();
    return { top: popup.top, anchorBottom: anchor.bottom, gap: popup.top - anchor.bottom };
  });
  expect(symbolGeometry.gap).toBeGreaterThanOrEqual(0);
  expect(symbolGeometry.gap).toBeLessThanOrEqual(1.5);
  await page.screenshot({ path: testInfo.outputPath('ribbon-symbol-open-narrow.png') });
  await page.keyboard.press('Escape');
  await expect(symbolTrigger).toBeFocused();

  const banners = await page.locator(`${LINE_TOOLBAR} .workspace-toolbar__panel`).evaluateAll(panels => panels
    .filter(panel => panel.getBoundingClientRect().width > 0)
    .map(panel => {
      const rect = panel.getBoundingClientRect();
      const title = panel.querySelector('.workspace-toolbar__panel-title');
      const titleRect = title.getBoundingClientRect();
      const titleVisible = title.getClientRects().length > 0;
      const contentBottom = Math.max(...Array.from(panel.children)
        .filter(child => child !== title).map(child => child.getBoundingClientRect().bottom));
      return {
        height: rect.height,
        containerHeight: panel.closest('.workspace-toolbar__content').getBoundingClientRect().height,
        bottomGap: rect.bottom - titleRect.bottom,
        contentGap: (titleVisible ? titleRect.top : rect.bottom) - contentBottom,
      };
    }));
  expect(banners.length).toBeGreaterThan(0);
  for (const banner of banners) {
    expect(banner.height).toBeLessThanOrEqual(banner.containerHeight + 1);
    expect(banner.bottomGap).toBeGreaterThanOrEqual(-0.5);
    expect(banner.contentGap).toBeGreaterThanOrEqual(-0.5);
  }
  expect(formatState.overflow).toBe('1');
  expect(formatState.scrollLeft).toBeLessThanOrEqual(1);
  expect(formatState.nextVisible).toBe(true);
  const formatNext = page.locator(`${LINE_TOOLBAR} .workspace-toolbar__section--active [data-toolbar-overflow-direction="next"]`);
  const scrollerStyle = await formatNext.evaluate(button => {
    const buttonRect = button.getBoundingClientRect();
    const shellRect = button.closest('[data-toolbar-overflow-shell="1"]').getBoundingClientRect();
    const style = getComputedStyle(button);
    return {
      buttonHeight: buttonRect.height,
      shellHeight: shellRect.height,
      marginLeft: style.marginLeft,
      marginRight: style.marginRight,
      boxShadow: style.boxShadow,
      filter: style.filter
    };
  });
  expect(scrollerStyle.buttonHeight).toBeCloseTo(scrollerStyle.shellHeight, 0);
  expect(scrollerStyle.marginLeft).toBe('0px');
  expect(scrollerStyle.marginRight).toBe('0px');
  await expectFlush(formatNext);
  expect(scrollerStyle.boxShadow).toBe('none');
  expect(scrollerStyle.filter).toBe('none');

  await formatNext.click();
  await expect.poll(async () => (await activeRailState(page)).scrollLeft).toBeGreaterThan(0);
  const scrolledFormat = await activeRailState(page);
  expect(scrolledFormat.sectionId).toBe(formatState.sectionId);
  expect(scrolledFormat.controlCount).toBe(formatState.controlCount);

  await page.locator(`${LINE_TOOLBAR} .workspace-toolbar__tab`, { hasText: 'General' }).click();
  const openTrigger = page.locator(`${LINE_TOOLBAR} #openLine`);
  await openTrigger.click();
  const menu = page.locator(`${LINE_TOOLBAR} .workspace-toolbar__menu--open > .workspace-toolbar__menu-list`);
  await expect(menu).toBeVisible();
  const popupGeometry = await menu.evaluate(node => {
    const rect = node.getBoundingClientRect();
    const viewport = node.closest('[data-toolbar-overflow-viewport="1"]')?.getBoundingClientRect() || null;
    return {
      position: getComputedStyle(node).position,
      inlinePosition: node.style.position,
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
      margin: getComputedStyle(node).margin,
      viewportTop: viewport?.top ?? null,
      viewportBottom: viewport?.bottom ?? null,
      zIndex: getComputedStyle(node).zIndex,
      floatingLayer: getComputedStyle(document.documentElement).getPropertyValue('--ui-layer-floating-overlay').trim(),
      windowWidth: window.innerWidth,
      windowHeight: window.innerHeight
    };
  });
  expect(popupGeometry.position).toBe('fixed');
  expect(popupGeometry.inlinePosition).toBe('fixed');
  expect(popupGeometry.margin).toBe('0px');
  expect(popupGeometry.left).toBeGreaterThanOrEqual(0);
  expect(popupGeometry.right).toBeLessThanOrEqual(popupGeometry.windowWidth + 1);
  expect(popupGeometry.top).toBeGreaterThanOrEqual(0);
  expect(popupGeometry.bottom).toBeLessThanOrEqual(popupGeometry.windowHeight + 1);
  expect(popupGeometry.bottom).toBeGreaterThan(popupGeometry.viewportBottom);
  expect(popupGeometry.zIndex).toBe(popupGeometry.floatingLayer);

  await page.locator(`${LINE_TOOLBAR} .workspace-toolbar__tab`, { hasText: 'Data' }).click();
  const dataDisclosures = page.locator(`${LINE_TOOLBAR} .workspace-toolbar__section--active [data-ribbon-disclosure="1"]`);
  await expectIconDisclosures(dataDisclosures);
  const transformTrigger = page.locator(`${LINE_TOOLBAR} .workspace-toolbar__section--active [data-ribbon-disclosure="1"][aria-label="Transform"]`);
  await expect(transformTrigger).toBeVisible();
  await expect(transformTrigger).toHaveText('Transform');
  await expect(transformTrigger).toHaveAccessibleDescription(/Data view/);
  await transformTrigger.click();
  const transformGap = await transformTrigger.evaluate(button =>
    document.getElementById(button.getAttribute('aria-controls')).getBoundingClientRect().top
      - button.getBoundingClientRect().bottom);
  expect(transformGap).toBeGreaterThanOrEqual(0);
  expect(transformGap).toBeLessThanOrEqual(1.5);
  await page.screenshot({ path: testInfo.outputPath('ribbon-transform-open-narrow.png') });
  const customTransformTrigger = page.locator(`${LINE_TOOLBAR} [data-transform-option="custom"]`);
  await customTransformTrigger.scrollIntoViewIfNeeded();
  await customTransformTrigger.click();
  const transformPopup = page.locator(`${LINE_TOOLBAR} .workspace-toolbar__transform-custom-dropdown[data-open="1"]`);
  await expect(transformPopup).toBeVisible();
  await expect.poll(() => transformPopup.evaluate(node => getComputedStyle(node).margin)).toBe('0px');
  await page.keyboard.press('Escape');
  await expect(transformPopup).toBeHidden();
  await expect(customTransformTrigger).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(transformTrigger).toBeFocused();

  await page.setViewportSize({ width: 1365, height: 768 });
  await constrainLineToolbar(page, 1365);
  await page.evaluate(() => {
    const path = document.querySelector('#linePlot path[data-series]');
    path?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
  });
  await page.waitForFunction(() => {
    const toolbar = document.querySelector('#linePage:not([hidden]) .workspace-toolbar');
    return !!toolbar?.querySelector('.workspace-toolbar__section--active .font-toolbar-host.font-toolbar-host--visible');
  });
  await page.locator(`${LINE_TOOLBAR} .workspace-toolbar__tab`, { hasText: 'Format' }).click();
  await page.waitForFunction(() => {
    const triggers = document.querySelectorAll('#linePage:not([hidden]) .workspace-toolbar .workspace-toolbar__section--active [data-ribbon-disclosure="1"]');
    return Array.from(triggers).some(trigger => trigger.getClientRects().length > 0);
  });
  const desktopDisclosure = page.locator(`${LINE_TOOLBAR} .workspace-toolbar__section--active [data-ribbon-disclosure="1"]`).first();
  await expect(desktopDisclosure).toBeVisible();
  const desktopLabelFit = await desktopDisclosure.locator('.ribbon-disclosure__label').evaluate(label => ({
    text: label.textContent.trim(),
    scrollHeight: label.scrollHeight,
    clientHeight: label.clientHeight,
    height: label.getBoundingClientRect().height,
    fontSize: getComputedStyle(label).fontSize,
    lineHeight: getComputedStyle(label).lineHeight
  }));
  expect(desktopLabelFit.scrollHeight <= desktopLabelFit.clientHeight + 1, JSON.stringify(desktopLabelFit)).toBe(true);
  await desktopDisclosure.click();
  const desktopSymbolTray = page.locator(`${LINE_TOOLBAR} .workspace-toolbar__section--active .ribbon-tray:not([hidden])`);
  await expect(desktopSymbolTray).toBeVisible();
  const desktopSymbolGeometry = await desktopSymbolTray.evaluate(tray => {
    const popup = tray.getBoundingClientRect();
    const anchor = tray.previousElementSibling.getBoundingClientRect();
    return { top: popup.top, anchorBottom: anchor.bottom, gap: popup.top - anchor.bottom };
  });
  expect(desktopSymbolGeometry.gap).toBeGreaterThanOrEqual(0);
  expect(desktopSymbolGeometry.gap).toBeLessThanOrEqual(1.5);
  await page.screenshot({ path: testInfo.outputPath('ribbon-symbol-open-desktop.png') });
  expect(issues.critical).toEqual([]);
});

test('long linked reduction disclosure stays readable at a narrow width', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 1365, height: 768 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true, loadExample: true });
  await selectReplicateMode(page, 'box', 'grouped');
  await page.locator('#boxGroupedReplicates').fill('2');
  await page.locator('#boxGroupedReplicates').press('Enter');
  await page.evaluate(async data => {
    Shared.hot.getOwnedTable(Main.session.getActiveTab()).loadData(data, {
      source: 'toolbar-linked-recipe-visual', recordUndo: true
    });
    await Components.box.draw({ force: true, reason: 'toolbar-linked-recipe-visual' });
  }, [['Control', '', 'Treatment', ''], ['Early', 'Late', 'Early', 'Late'], [1, 2, -2, 4], [2, '', 0, 4], [9, '', 2, '']]);
  await page.waitForFunction(() => window.Components.box.isIdleForSnapshot());
  await page.setViewportSize({ width: 320, height: 560 });
  const boxToolbar = page.locator('#boxPage:not([hidden]) .workspace-toolbar');
  await boxToolbar.getByRole('tab', { name: 'Data', exact: true }).click();
  const groupedTrigger = boxToolbar.locator('.workspace-toolbar__section--active [data-ribbon-disclosure="1"][aria-label="Grouped reduction"]');
  await expect(groupedTrigger).toBeVisible();
  await groupedTrigger.click();
  const groupedTray = boxToolbar.locator('.workspace-toolbar__section--active .ribbon-tray:not([hidden])');
  await expect(groupedTray).toBeVisible();
  await expect(groupedTray.locator('.ribbon-form-row:visible')).toHaveCount(4);
  const recipeRows = await groupedTray.locator('.ribbon-form-row:visible').evaluateAll(rows => rows.map(row => {
    const label = row.querySelector('span')?.textContent.trim();
    const selected = row.querySelector('select')?.selectedOptions?.[0]?.textContent.trim();
    return label && selected ? `${label} ${selected}` : row.textContent.trim().replace(/\s+/g, ' ');
  }));
  expect(recipeRows).toEqual([
    'Grouped statistic Median', 'Row labels Source titles', 'Column labels Source titles', 'Create Heatmap'
  ]);
  const groupedEvidenceDir = path.resolve(process.cwd(), 'artifacts/toolbar-body-grouping-2026-12-28/review/dropdown-composition/conditional-final-2026-12-30/box');
  fs.mkdirSync(groupedEvidenceDir, { recursive: true });
  await page.screenshot({ path: path.join(groupedEvidenceDir, 'grouped-reduction-320x560.png') });
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1365, height: 768 });
  const create = page.locator('[data-grouped-reduction]:visible');
  await expect(create).toBeEnabled();
  await create.click();
  await page.waitForFunction(() => window.Main.session.getActiveTab()?.type === 'heatmap');
  const heatmapId = await page.evaluate(() => window.Main.session.getActiveTab().id);
  await waitForOwnerReady(page, { type: 'heatmap', expectedTabId: heatmapId, requireIdle: true, requirePublished: true });

  await page.setViewportSize({ width: 320, height: 560 });
  const toolbar = page.locator('#heatmapPage:not([hidden]) .workspace-toolbar');
  await toolbar.getByRole('tab', { name: 'Data', exact: true }).click();
  const trigger = toolbar.locator('.workspace-toolbar__section--active [data-ribbon-disclosure="1"][aria-label="Linked reduction recipe"]');
  await expect(trigger).toBeVisible();
  const dataButtons = toolbar.locator('.workspace-toolbar__section--active .ribbon-disclosure');
  await expect(dataButtons).toHaveCount(2);
  await expectIconDisclosures(dataButtons);
  const singleLine = await trigger.locator('.ribbon-disclosure__label').evaluate(label =>
    label.scrollWidth <= label.clientWidth && label.clientHeight <= parseFloat(getComputedStyle(label).lineHeight) + 1);
  expect(singleLine).toBe(true);
  await trigger.click();
  const tray = toolbar.locator('.workspace-toolbar__section--active .ribbon-tray:not([hidden])');
  await expect(tray).toBeVisible();
  const geometry = await tray.evaluate(popup => {
    const anchor = popup.previousElementSibling.getBoundingClientRect();
    const bounds = popup.getBoundingClientRect();
    return { gap: bounds.top - anchor.bottom, overflow: popup.scrollWidth - popup.clientWidth };
  });
  expect(geometry.gap).toBeGreaterThanOrEqual(0);
  expect(geometry.gap).toBeLessThanOrEqual(1.5);
  expect(geometry.overflow).toBe(0);
  await page.screenshot({ path: testInfo.outputPath('ribbon-linked-reduction-open-narrow.png') });
  await page.screenshot({ path: path.join(groupedEvidenceDir, 'linked-reduction-320x560.png') });
});

test('conditional Line area and uncertainty disclosures remain composed at 320px', async ({ page }) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 1365, height: 768 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'line', pageId: 'linePage' }, { first: true });
  const ownerId = await page.evaluate(() => window.Main.session.getActiveTab().id);
  await selectReplicateMode(page, 'line', 'grouped');
  await clickExpectedExampleButton(page, 'lineLoadExample');
  await waitForOwnerReady(page, { type: 'line', expectedTabId: ownerId, requireIdle: true, requirePublished: true });
  const display = page.locator('[data-xy-uncertainty-controls]:visible select[aria-label="Uncertainty display"]');
  await expect(display).toBeVisible();
  await display.selectOption('bars');
  await waitForOwnerReady(page, { type: 'line', expectedTabId: ownerId, requireIdle: true, requirePublished: true });
  const root = page.locator('#linePage:not([hidden])');
  await root.locator('#lineDisplayMode').selectOption('area');
  await waitForOwnerReady(page, { type: 'line', expectedTabId: ownerId, requireIdle: true, requirePublished: true });
  await page.setViewportSize({ width: 320, height: 560 });

  const toolbar = root.locator('.workspace-toolbar');
  const evidenceDir = path.resolve(process.cwd(), 'artifacts/toolbar-body-grouping-2026-12-28/review/dropdown-composition/conditional-final-2026-12-30/line');
  fs.mkdirSync(evidenceDir, { recursive: true });
  const captures = [];
  const capture = async (caption, fileStem = caption.toLowerCase().replace(/[^a-z0-9]+/g, '-')) => {
    await toolbar.getByRole('tab', { name: 'Format', exact: true }).click();
    const trigger = toolbar.locator(`.workspace-toolbar__section--active [data-ribbon-disclosure="1"][aria-label="${caption}"]`);
    await expect(trigger, `mounted Line ${caption} disclosure`).toBeVisible();
    const provider = await trigger.evaluate(node => node.closest('.workspace-toolbar__panel')?.dataset.ribbonProvider || node.closest('.workspace-toolbar__panel')?.className || 'unknown');
    await trigger.click();
    const tray = toolbar.locator('.workspace-toolbar__section--active .ribbon-tray:not([hidden])');
    await expect(tray).toBeVisible();
    const geometry = await tray.evaluate(element => ({
      x: element.getBoundingClientRect().x, y: element.getBoundingClientRect().y,
      width: element.getBoundingClientRect().width, height: element.getBoundingClientRect().height,
      anchorGap: element.getBoundingClientRect().top - element.previousElementSibling.getBoundingClientRect().bottom,
      scrollWidth: element.scrollWidth, clientWidth: element.clientWidth,
      scrollHeight: element.scrollHeight, clientHeight: element.clientHeight,
      rowLabels: Array.from(element.querySelectorAll('.ribbon-form-row')).filter(row => row.getClientRects().length).map(row =>
        row.querySelector('span')?.textContent.trim() || row.textContent.trim().replace(/\s+/g, ' '))
    }));
    expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.clientWidth);
    expect(geometry.x).toBeGreaterThanOrEqual(0);
    expect(geometry.x + geometry.width).toBeLessThanOrEqual(320);
    if (caption === 'Uncertainty style') expect(geometry.rowLabels[0]).toBe('Scope');
    const file = `${fileStem}-320x560.png`;
    await page.screenshot({ path: path.join(evidenceDir, file) });
    captures.push({ ownerId, caption, provider, viewport: { width: 320, height: 560 }, file, geometry });
    await page.keyboard.press('Escape');
    await expect(tray).toBeHidden();
  };

  await capture('Area fill');
  await root.locator('#linePlot path[data-line-style-role="line"]').first().dispatchEvent('click');
  await expect(root.locator('[data-xy-uncertainty-appearance]:visible')).toBeVisible();
  await capture('Uncertainty style', 'uncertainty-style-bars');
  await page.setViewportSize({ width: 1365, height: 768 });
  await display.selectOption('band');
  await waitForOwnerReady(page, { type: 'line', expectedTabId: ownerId, requireIdle: true, requirePublished: true });
  await page.setViewportSize({ width: 320, height: 560 });
  await root.locator('#linePlot path[data-line-style-role="line"]').first().dispatchEvent('click');
  await expect(root.locator('[data-xy-uncertainty-appearance]:visible')).toBeVisible();
  await capture('Uncertainty style', 'uncertainty-style-band');
  fs.writeFileSync(path.join(evidenceDir, 'conditional-ledger.json'), JSON.stringify(captures, null, 2) + '\n');
});

test('conditional XY fit and interval disclosures keep their live range and paint fields', async ({ page }) => {
  test.setTimeout(240_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 1365, height: 768 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const evidenceRoot = path.resolve(process.cwd(), 'artifacts/toolbar-body-grouping-2026-12-28/review/dropdown-composition/conditional-final-2026-12-30/xy');
  const captures = [];

  for (const [index, type] of ['line', 'scatter'].entries()) {
    await openComponentFromWelcome(page, { type, pageId: `${type}Page` }, { first: index === 0 });
    const root = page.locator(`#${type}Page:not([hidden])`);
    const ownerId = await page.evaluate(() => window.Main.session.getActiveTab().id);
    await waitForOwnerReady(page, { type, expectedTabId: ownerId, requireIdle: true, requirePublished: true });
    const matrix = [['X', 'Y'], [1, 2], [2, 5], [3, 7], [4, 8], [5, 11]].map((row, rowIndex) =>
      type === 'scatter' ? [rowIndex ? `p${rowIndex}` : 'Label', ...row] : row);
    await page.evaluate(data => Shared.hot.getOwnedTable(Main.session.getActiveTab()).loadData(data, {
      source: 'toolbar-conditional-overlay-visual', recordUndo: true
    }), matrix);
    await waitForOwnerReady(page, { type, expectedTabId: ownerId, requireIdle: true, requirePublished: true });
    const statisticsTab = root.getByRole('tab', { name: 'Statistics', exact: true });
    if (await statisticsTab.count()) await statisticsTab.click();
    await root.locator(`#${type}RegressionMode`).selectOption('linear');
    await root.locator(`#${type}ComputeStats`).click();
    await expect(root.locator(`#${type}StatsStatus`)).toContainText('Statistics up to date.', { timeout: 40_000 });
    await waitForOwnerReady(page, { type, expectedTabId: ownerId, requireIdle: true, requirePublished: true });
    await root.locator(`#${type}RegressionOverlayButton`).click();
    await root.locator(type === 'line' ? '#lineShowTrendLine' : '#scatterShowLine').check();
    await root.locator(type === 'line' ? '#lineShowIntervals' : '#scatterShowCI').check();
    await page.keyboard.press('Escape');
    await root.getByRole('tab', { name: 'Format', exact: true }).click();
    const componentDir = path.join(evidenceRoot, type);
    fs.mkdirSync(componentDir, { recursive: true });
    const toolbar = root.locator('.workspace-toolbar');
    const refresh = () => page.evaluate(selector => window.Shared?.toolbarOverflow?.refresh?.(document.querySelector(selector)),
      `#${type}Page:not([hidden]) .workspace-toolbar`);
    await page.screenshot({ path: path.join(componentDir, 'overlay-inline-or-folded-1365x768.png') });
    const scopeControl = root.getByLabel('Regression overlay scope', { exact: true });
    const rangeControl = root.getByLabel('Regression curve range', { exact: true });
    if (await scopeControl.isVisible() && await rangeControl.isVisible()) {
      await scopeControl.selectOption('trend');
      await rangeControl.selectOption('custom');
      await expect(root.getByLabel('Curve range minimum X', { exact: true })).toBeVisible();
      await expect(root.getByLabel('Curve range maximum X', { exact: true })).toBeVisible();
    } else {
      const setupTrigger = toolbar.locator('.workspace-toolbar__section--active [data-ribbon-disclosure="1"][aria-label="Overlay"]');
      await expect(setupTrigger).toBeVisible();
      await setupTrigger.click();
      const setupTray = toolbar.locator('.workspace-toolbar__section--active .ribbon-tray:not([hidden])');
      await setupTray.getByLabel('Regression overlay scope', { exact: true }).selectOption('trend');
      await setupTray.getByLabel('Regression curve range', { exact: true }).selectOption('custom');
      await expect(setupTray.getByLabel('Curve range minimum X', { exact: true })).toBeVisible();
      await expect(setupTray.getByLabel('Curve range maximum X', { exact: true })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(setupTray).toBeHidden();
    }
    const capture = async (caption, width, suffix, rangeMode = 'custom') => {
      await page.setViewportSize({ width, height: 560 });
      await refresh();
      const trigger = toolbar.locator(`.workspace-toolbar__section--active [data-ribbon-disclosure="1"][aria-label="${caption}"]`);
      await expect(trigger, `${type} ${caption} at ${width}px`).toBeVisible();
      const provider = await trigger.evaluate(node => node.closest('.workspace-toolbar__panel')?.dataset.xyRegressionOverlayPanel || node.closest('.workspace-toolbar__panel')?.className || 'unknown');
      await trigger.click();
      const tray = toolbar.locator('.workspace-toolbar__section--active .ribbon-tray:not([hidden])');
      await expect(tray).toBeVisible();
      const rangeControl = tray.getByLabel('Regression curve range', { exact: true });
      await rangeControl.selectOption(rangeMode);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const minimum = tray.getByLabel('Curve range minimum X', { exact: true });
      const maximum = tray.getByLabel('Curve range maximum X', { exact: true });
      if (rangeMode === 'custom') {
        await expect(minimum).toBeVisible();
        await expect(maximum).toBeVisible();
      } else {
        await expect(minimum).toBeHidden();
        await expect(maximum).toBeHidden();
      }
      const geometry = await tray.evaluate(element => {
        const rect = element.getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height,
          anchorGap: rect.top - element.previousElementSibling.getBoundingClientRect().bottom,
          scrollWidth: element.scrollWidth, clientWidth: element.clientWidth,
          scrollHeight: element.scrollHeight, clientHeight: element.clientHeight,
          rowLabels: Array.from(element.querySelectorAll('.ribbon-form-row')).filter(row => row.getClientRects().length).map(row =>
            row.querySelector('span')?.textContent.trim() || row.textContent.trim().replace(/\s+/g, ' ')) };
      });
      expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.clientWidth);
      expect(geometry.x).toBeGreaterThanOrEqual(0);
      expect(geometry.x + geometry.width).toBeLessThanOrEqual(width);
      const file = `${suffix}-${width}x560-top.png`;
      await page.screenshot({ path: path.join(componentDir, file) });
      let bottom = null;
      if (geometry.scrollHeight > geometry.clientHeight) {
        bottom = await tray.evaluate(element => {
          element.scrollTo({ top: element.scrollHeight, behavior: 'instant' });
          const last = element.querySelector('.ribbon-form-row:last-of-type')?.getBoundingClientRect();
          const bounds = element.getBoundingClientRect();
          return { scrollTop: element.scrollTop, lastRowBottom: last?.bottom || null, trayBottom: bounds.bottom };
        });
        expect(bottom.scrollTop).toBeGreaterThan(0);
        expect(bottom.lastRowBottom).toBeLessThanOrEqual(bottom.trayBottom + 1);
        await page.screenshot({ path: path.join(componentDir, `${suffix}-${width}x560-bottom.png`) });
      }
      captures.push({ type, ownerId, caption, provider, rangeMode, viewport: { width, height: 560 }, file, geometry, bottom });
      await page.keyboard.press('Escape');
      await expect(tray).toBeHidden();
    };

    await capture('Overlay', 540, 'overlay-trend-default', 'default');
    await capture('Overlay', 540, 'overlay-trend-custom', 'custom');
    const overlayTrigger = toolbar.locator('.workspace-toolbar__section--active [data-ribbon-disclosure="1"][aria-label="Overlay"]');
    await overlayTrigger.click();
    const overlayTray = toolbar.locator('.workspace-toolbar__section--active .ribbon-tray:not([hidden])');
    await overlayTray.getByLabel('Regression overlay scope', { exact: true }).selectOption('confidence');
    await overlayTray.getByLabel('Interval boundary geometry', { exact: true }).selectOption('curves');
    await expect(overlayTray.getByLabel('Show interval fill', { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(overlayTray).toBeHidden();
    await capture('Overlay', 320, 'overlay-interval');
  }
  fs.writeFileSync(path.join(evidenceRoot, 'conditional-ledger.json'), JSON.stringify(captures, null, 2) + '\n');
});

test('conditional Heatmap scale, palette and text scopes plus Histogram fit stay composed at 320px', async ({ page }) => {
  test.setTimeout(180_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 320, height: 560 });
  const evidenceRoot = path.resolve(process.cwd(), 'artifacts/toolbar-body-grouping-2026-12-28/review/dropdown-composition/conditional-final-2026-12-30');
  const captures = [];

  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'heatmap', pageId: 'heatmapPage' }, { first: true, loadExample: true });
  let ownerId = await page.evaluate(() => window.Main.session.getActiveTab().id);
  await waitForOwnerReady(page, { type: 'heatmap', expectedTabId: ownerId, requireIdle: true, requirePublished: true });
  const heatmapRoot = page.locator('#heatmapPage:not([hidden])');
  const heatmapToolbar = heatmapRoot.locator('.workspace-toolbar');
  await heatmapRoot.locator('#heatmapView').selectOption('values');
  await waitForOwnerReady(page, { type: 'heatmap', expectedTabId: ownerId, requireIdle: true, requirePublished: true });
  fs.mkdirSync(path.join(evidenceRoot, 'heatmap'), { recursive: true });
  const openHeatmapPaletteContext = async suffix => {
    const legend = heatmapRoot.locator('#heatmapSvg [data-heatmap-color-scale-bar="1"]').first();
    await expect(legend, `${suffix} Heatmap color scale target`).toBeVisible();
    await clickPaintedSvgTarget(page, legend);
    await heatmapToolbar.getByRole('tab', { name: 'Format', exact: true }).click();
  };
  const captureHeatmapDisclosure = async (caption, suffix, view) => {
    const trigger = heatmapToolbar.locator(`.workspace-toolbar__section--active [data-ribbon-disclosure="1"][aria-label="${caption}"]`);
    await expect(trigger, `${suffix} ${caption} disclosure`).toBeVisible();
    const provider = await trigger.evaluate(node => node.closest('.workspace-toolbar__panel')?.className || 'unknown');
    await trigger.click();
    const tray = heatmapToolbar.locator('.workspace-toolbar__section--active .ribbon-tray:not([hidden])');
    await expect(tray).toBeVisible();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const rowLabels = await tray.locator('.ribbon-form-row').evaluateAll(rows => rows.filter(row => row.getClientRects().length)
      .map(row => row.querySelector('span')?.textContent.trim() || row.textContent.trim().replace(/\s+/g, ' ')));
    expect(await tray.locator('.ribbon-form-row').evaluateAll(rows => rows.filter(row => row.getClientRects().length)
      .every(row => !!row.querySelector('span')?.getClientRects().length)), `${suffix} visible field labels`).toBe(true);
    if (suffix === 'scale-and-range-values') {
      expect(rowLabels).toEqual(['Scale', 'Min', 'Max', 'Color interpolation', 'Outside color range', 'Missing color']);
    } else if (suffix === 'palette-values') {
      expect(rowLabels).toEqual(['Color stops', 'Negative', 'Neutral', 'Positive']);
    } else if (suffix === 'palette-correlation') {
      expect(rowLabels).toEqual(['Color stops', 'Negative', 'Neutral', 'Positive', 'Color interpolation', 'Missing color']);
    }
    expect(rowLabels.length, `${suffix} ${caption} fields`).toBeGreaterThan(0);
    expect(await tray.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    const file = `heatmap/${suffix}-320x560.png`;
    await page.screenshot({ path: path.join(evidenceRoot, file) });
    captures.push({ type: 'heatmap', ownerId, view, caption, provider,
      viewport: { width: 320, height: 560 }, rowLabels, file });
    await page.keyboard.press('Escape');
    await expect(tray).toBeHidden();
  };
  await expect(heatmapRoot.locator('#heatmapSvg')).toHaveAttribute('data-heatmap-model-type', 'values');
  await openHeatmapPaletteContext('values');
  await captureHeatmapDisclosure('Scale & range', 'scale-and-range-values', 'values');
  await captureHeatmapDisclosure('Palette', 'palette-values', 'values');
  await heatmapRoot.locator('#heatmapView').selectOption('corr-columns');
  await waitForOwnerReady(page, { type: 'heatmap', expectedTabId: ownerId, requireIdle: true, requirePublished: true });
  await expect(heatmapRoot.locator('#heatmapSvg')).toHaveAttribute('data-heatmap-model-type', 'correlation');
  const scaleTitle = heatmapRoot.locator('#heatmapSvg text[data-font-role="scaleTitle"]').first();
  await expect(scaleTitle, 'correlation scale title text target').toBeVisible();
  await clickPaintedSvgTarget(page, scaleTitle);
  await heatmapToolbar.getByRole('tab', { name: 'Format', exact: true }).click();
  const textTrigger = heatmapToolbar.locator('.workspace-toolbar__section--active [data-ribbon-disclosure="1"][aria-label="Text"]');
  await expect(textTrigger, 'scale title selects Text controls').toBeVisible();
  await textTrigger.click();
  const textTray = heatmapToolbar.locator('.workspace-toolbar__section--active .ribbon-tray:not([hidden])');
  await expect(textTray).toBeVisible();
  const textRows = await textTray.locator('.ribbon-form-row').evaluateAll(rows => rows.filter(row => row.getClientRects().length)
    .map(row => row.querySelector('span')?.textContent.trim() || row.textContent.trim().replace(/\s+/g, ' ')));
  expect(textRows.length).toBeGreaterThan(0);
  expect(await textTray.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  const textFile = 'heatmap/correlation-scale-title-text-320x560.png';
  await page.screenshot({ path: path.join(evidenceRoot, textFile) });
  captures.push({ type: 'heatmap', ownerId, view: 'corr-columns', caption: 'Text', provider: 'heatmap-scale-title',
    context: 'correlation-scale-title', viewport: { width: 320, height: 560 }, rowLabels: textRows, file: textFile });
  await page.keyboard.press('Escape');
  await expect(textTray).toBeHidden();
  await openHeatmapPaletteContext('correlation');
  await captureHeatmapDisclosure('Palette', 'palette-correlation', 'corr-columns');

  await openComponentFromWelcome(page, { type: 'hist', pageId: 'histPage' }, { first: false, loadExample: true });
  ownerId = await page.evaluate(() => window.Main.session.getActiveTab().id);
  await waitForOwnerReady(page, { type: 'hist', expectedTabId: ownerId, requireIdle: true, requirePublished: true });
  const histRoot = page.locator('#histPage:not([hidden])');
  const histToolbar = histRoot.locator('.workspace-toolbar');
  await histRoot.locator('#histDistributionList input[data-dist-key]').first().check();
  await histRoot.locator('#histShowPdf').check();
  await waitForOwnerReady(page, { type: 'hist', expectedTabId: ownerId, requireIdle: true, requirePublished: true });
  const overlay = histRoot.locator('#histSvg .hist-overlay').first();
  await expect(overlay).toBeVisible();
  await clickPaintedSvgTarget(page, overlay);
  await histToolbar.getByRole('tab', { name: 'Format', exact: true }).click();
  const fitTrigger = histToolbar.locator('.workspace-toolbar__section--active [data-ribbon-disclosure="1"][aria-label="Distribution fit"]');
  await expect(fitTrigger, 'mounted Histogram distribution fit').toBeVisible();
  const fitProvider = await fitTrigger.evaluate(node => node.closest('.workspace-toolbar__panel')?.dataset.ribbonProvider || 'unknown');
  await fitTrigger.click();
  const tray = histToolbar.locator('.workspace-toolbar__section--active .ribbon-tray:not([hidden])');
  await expect(tray).toBeVisible();
  const rowLabels = await tray.locator('.ribbon-form-row').evaluateAll(rows => rows.filter(row => row.getClientRects().length)
    .map(row => row.querySelector('span')?.textContent.trim() || row.textContent.trim().replace(/\s+/g, ' ')));
  expect(rowLabels).toEqual(['Scope', 'Style', 'Thickness', 'Pattern', 'Transparency']);
  expect(await tray.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  const histFile = 'hist/distribution-fit-320x560.png';
  fs.mkdirSync(path.join(evidenceRoot, 'hist'), { recursive: true });
  await page.screenshot({ path: path.join(evidenceRoot, histFile) });
  captures.push({ type: 'hist', ownerId, caption: 'Distribution fit', provider: fitProvider,
    state: 'histogram-frequency-single-pdf', viewport: { width: 320, height: 560 }, rowLabels, file: histFile });
  await page.keyboard.press('Escape');
  await expect(tray).toBeHidden();

  const captureFitState = async stateName => {
    const target = histRoot.locator('#histSvg .hist-overlay').first();
    await expect(target, `${stateName} distribution curve`).toBeVisible();
    await clickPaintedSvgTarget(page, target);
    await histToolbar.getByRole('tab', { name: 'Format', exact: true }).click();
    const trigger = histToolbar.locator('.workspace-toolbar__section--active [data-ribbon-disclosure="1"][aria-label="Distribution fit"]');
    await expect(trigger, `${stateName} Distribution fit disclosure`).toBeVisible();
    await trigger.click();
    const openTray = histToolbar.locator('.workspace-toolbar__section--active .ribbon-tray:not([hidden])');
    await expect(openTray).toBeVisible();
    const labels = await openTray.locator('.ribbon-form-row').evaluateAll(rows => rows.filter(row => row.getClientRects().length)
      .map(row => row.querySelector('span')?.textContent.trim() || row.textContent.trim().replace(/\s+/g, ' ')));
    expect(labels).toEqual(['Scope', 'Style', 'Thickness', 'Pattern', 'Transparency']);
    expect(await openTray.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    const scopeOptions = await openTray.getByLabel('Scope', { exact: true }).locator('option').allTextContents();
    const file = `hist/distribution-fit-${stateName}-320x560.png`;
    await page.screenshot({ path: path.join(evidenceRoot, file) });
    captures.push({ type: 'hist', ownerId, caption: 'Distribution fit', provider: fitProvider,
      state: stateName, viewport: { width: 320, height: 560 }, rowLabels: labels, scopeOptions, file });
    await page.keyboard.press('Escape');
    await expect(openTray).toBeHidden();
  };

  await histRoot.locator('#histPlotMode').selectOption('density');
  await waitForOwnerReady(page, { type: 'hist', expectedTabId: ownerId, requireIdle: true, requirePublished: true });
  await captureFitState('density-pdf');

  await histRoot.locator('#histPlotMode').selectOption('histogram');
  await histRoot.locator('#histFrequencyCreateMode').selectOption('cumulative');
  await histRoot.locator('#histShowCdf').check();
  await waitForOwnerReady(page, { type: 'hist', expectedTabId: ownerId, requireIdle: true, requirePublished: true });
  await captureFitState('cumulative-cdf');

  const fitInputs = histRoot.locator('#histDistributionList input[data-dist-key]');
  const fitCount = await fitInputs.count();
  expect(fitCount, 'Histogram exposes more than one distribution fit').toBeGreaterThan(1);
  for (let index = 0; index < fitCount; index += 1) await fitInputs.nth(index).check();
  await waitForOwnerReady(page, { type: 'hist', expectedTabId: ownerId, requireIdle: true, requirePublished: true });
  await captureFitState('cumulative-multiple-fits');
  fs.writeFileSync(path.join(evidenceRoot, 'remaining-conditional-ledger.json'), JSON.stringify(captures, null, 2) + '\n');
});

test('Heatmap centered Scale & range keeps its dependent field in the tray', async ({ page }) => {
  test.setTimeout(90_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 320, height: 560 });
  const evidenceRoot = path.resolve(process.cwd(), 'artifacts/toolbar-body-grouping-2026-12-28/review/dropdown-composition/conditional-final-2026-12-30');
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'heatmap', pageId: 'heatmapPage' }, { first: true, loadExample: true });
  const ownerId = await page.evaluate(() => window.Main.session.getActiveTab().id);
  const root = page.locator('#heatmapPage:not([hidden])');
  await root.locator('#heatmapView').selectOption('values');
  await page.evaluate(() => window.Components.heatmap.__getState().hot.loadData([
    ['Feature', 'A', 'B', 'C'],
    ['Row 1', 0, 1, 2],
    ['Row 2', -1, 0.5, 3],
    ['Row 3', 2, 1, -1]
  ]));
  await waitForOwnerReady(page, { type: 'heatmap', expectedTabId: ownerId, requireIdle: true, requirePublished: true });
  const toolbar = root.locator('.workspace-toolbar');
  const colorBar = root.locator('#heatmapSvg [data-heatmap-color-scale-bar="1"]');
  await expect(colorBar).toBeVisible();
  await clickPaintedSvgTarget(page, colorBar);
  await toolbar.getByRole('tab', { name: 'Format', exact: true }).click();
  const trigger = toolbar.locator('.workspace-toolbar__section--active [data-ribbon-disclosure="1"][aria-label="Scale & range"]');
  await expect(trigger).toBeVisible();
  await trigger.click();
  const tray = toolbar.locator('.workspace-toolbar__section--active .ribbon-tray:not([hidden])');
  await expect(tray).toBeVisible();
  await tray.locator('[data-quantitative-field="mode"]').selectOption('centered');
  await expect(tray.locator('[data-quantitative-field="center"]')).toBeVisible();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const rowLabels = await tray.locator('.ribbon-form-row').evaluateAll(rows => rows.filter(row => row.getClientRects().length)
    .map(row => row.querySelector('span')?.textContent.trim() || row.textContent.trim().replace(/\s+/g, ' ')));
  expect(rowLabels).toEqual(['Scale', 'Min', 'Center', 'Max', 'Color interpolation', 'Outside color range', 'Missing color']);
  expect(await tray.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  const file = 'heatmap/scale-and-range-centered-320x560.png';
  await page.screenshot({ path: path.join(evidenceRoot, file) });
  fs.writeFileSync(path.join(evidenceRoot, 'heatmap', 'centered-scale-ledger.json'), JSON.stringify({
    type: 'heatmap', ownerId, view: 'values', scaleMode: 'centered', caption: 'Scale & range', rowLabels,
    viewport: { width: 320, height: 560 }, file
  }, null, 2) + '\n');
});

test('Heatmap Palette tray reflows from named colors to a custom stop editor', async ({ page }) => {
  test.setTimeout(90_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 320, height: 560 });
  const evidenceRoot = path.resolve(process.cwd(), 'artifacts/toolbar-body-grouping-2026-12-28/review/dropdown-composition/conditional-final-2026-12-30');
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'heatmap', pageId: 'heatmapPage' }, { first: true, loadExample: true });
  const ownerId = await page.evaluate(() => window.Main.session.getActiveTab().id);
  const root = page.locator('#heatmapPage:not([hidden])');
  await root.locator('#heatmapView').selectOption('values');
  await waitForOwnerReady(page, { type: 'heatmap', expectedTabId: ownerId, requireIdle: true, requirePublished: true });
  const colorBar = root.locator('#heatmapSvg [data-heatmap-color-scale-bar="1"]');
  await clickPaintedSvgTarget(page, colorBar);
  const toolbar = root.locator('.workspace-toolbar');
  await toolbar.getByRole('tab', { name: 'Format', exact: true }).click();
  const trigger = toolbar.locator('.workspace-toolbar__section--active [data-ribbon-disclosure="1"][aria-label="Palette"]');
  await expect(trigger).toBeVisible();
  await trigger.press('Enter');
  let tray = toolbar.locator('.workspace-toolbar__section--active .ribbon-tray:not([hidden])');
  await expect(tray).toBeVisible();
  // Simulate one status line wrapping and unwrapping without a window resize.
  const baseline = (await trigger.boundingBox()).y;
  for (const shift of [20, 0]) {
    await toolbar.evaluate((node, px) => { node.style.paddingTop = px ? px + 'px' : ''; }, shift);
    await expect.poll(() => trigger.evaluate(button => {
      const rect = button.getBoundingClientRect();
      const gap = button.nextElementSibling.getBoundingClientRect().top - rect.bottom;
      return { y: rect.y, attached: gap >= 0 && gap <= 2 };
    })).toEqual({ y: baseline + shift, attached: true });
  }
  const stopCount = tray.locator('[data-quantitative-field="stopCount"]');
  await stopCount.fill('7');
  await page.evaluate(() => window.Shared.colorSchemes.syncQuantitativeFields('heatmap', document));
  await stopCount.press('Tab');
  await waitForOwnerReady(page, { type: 'heatmap', expectedTabId: ownerId, requireIdle: true, requirePublished: true });
  const paletteLength = await page.evaluate(tabId => window.Components.heatmap.getQuantitativeStyle(tabId).palette.length, ownerId);
  expect(paletteLength).toBe(7);
  if (!await tray.isVisible()) {
    await expect(trigger).toBeVisible();
    await trigger.click();
    tray = toolbar.locator('.workspace-toolbar__section--active .ribbon-tray:not([hidden])');
  }
  await expect(tray.locator('[data-quantitative-field="stopIndex"]')).toBeVisible();
  const stopIndex = tray.locator('[data-quantitative-field="stopIndex"]');
  const stopColor = tray.locator('[data-quantitative-field="stopColor"]');
  await expect(stopColor).toBeVisible();
  await stopIndex.selectOption('3');
  expect(await stopColor.inputValue()).toBe(await page.evaluate(tabId => window.Components.heatmap.getQuantitativeStyle(tabId).palette[3], ownerId));
  const selectedStopIndex = await stopIndex.inputValue();
  const rowLabels = await tray.locator('.ribbon-form-row').evaluateAll(rows => rows.filter(row => row.getClientRects().length)
    .map(row => row.querySelector('span')?.textContent.trim() || row.textContent.trim().replace(/\s+/g, ' ')));
  expect(rowLabels).toEqual(['Color stops', 'Stop', 'Stop color']);
  expect(await tray.locator('[data-quantitative-field="interpolation"]').count()).toBe(0);
  expect(await tray.locator('[data-quantitative-field="missingColor"]').count()).toBe(0);
  expect(await tray.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  const file = 'heatmap/palette-seven-stops-320x560.png';
  await page.screenshot({ path: path.join(evidenceRoot, file) });
  await trigger.click();
  await expect(tray).toBeHidden();
  const scaleTrigger = toolbar.locator('.workspace-toolbar__section--active [data-ribbon-disclosure="1"][aria-label="Scale & range"]');
  await expect(scaleTrigger).toBeVisible();
  await scaleTrigger.click();
  const scaleTray = toolbar.locator('.workspace-toolbar__section--active .ribbon-tray:not([hidden])');
  await expect(scaleTray).toBeVisible();
  const scaleRows = await scaleTray.locator('.ribbon-form-row').evaluateAll(rows => rows.filter(row => row.getClientRects().length)
    .map(row => row.querySelector('span')?.textContent.trim() || row.textContent.trim().replace(/\s+/g, ' ')));
  expect(scaleRows).toEqual(['Scale', 'Min', 'Max', 'Color interpolation', 'Outside color range', 'Missing color']);
  expect(await scaleTray.locator('[data-quantitative-field="interpolation"]').count()).toBe(1);
  expect(await scaleTray.locator('[data-quantitative-field="missingColor"]').count()).toBe(1);
  expect(await scaleTray.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  const scaleFile = 'heatmap/scale-and-range-seven-stops-320x560.png';
  await page.screenshot({ path: path.join(evidenceRoot, scaleFile) });
  fs.writeFileSync(path.join(evidenceRoot, 'heatmap', 'custom-palette-ledger.json'), JSON.stringify({
    type: 'heatmap', ownerId, view: 'values', paletteLength, caption: 'Palette', rowLabels, scaleRows,
    viewport: { width: 320, height: 560 }, files: { palette: file, scale: scaleFile }, stopIndex: selectedStopIndex
  }, null, 2) + '\n');
});

test('Text and Text style disclosures stay scoped to graph, axis and legend targets at narrow widths', async ({ page }) => {
  test.setTimeout(90_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 320, height: 560 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'line', pageId: 'linePage' }, { first: true, loadExample: true });

  const toolbar = page.locator('#linePage:not([hidden]) .workspace-toolbar');
  const evidenceDir = path.resolve(process.cwd(), 'artifacts/toolbar-body-grouping-2026-12-28/review/dropdown-composition/conditional-final-2026-12-30/text');
  fs.mkdirSync(evidenceDir, { recursive: true });
  const ledger = [];
  const openGroup = async (label, file, expectedRows) => {
    const section = toolbar.locator('.workspace-toolbar__section--active');
    const button = section.locator(`[data-ribbon-disclosure="1"][aria-label="${label}"]`);
    await expect(button, `${label} disclosure`).toBeVisible();
    await button.click();
    const tray = section.locator('.ribbon-tray:visible').last();
    await expect(tray).toBeVisible();
    await expect(tray).toHaveAttribute('aria-label', label);
    const rows = await tray.locator('.ribbon-form-row').evaluateAll(nodes => nodes.map(node => node.textContent.trim().replace(/\s+/g, ' ')));
    expect(rows, `${label} row order`).toHaveLength(expectedRows.length);
    expectedRows.forEach((value, index) => expect(rows[index], `${label} row ${index + 1}`).toContain(value));
    const geometry = await tray.evaluate(node => {
      const rect = node.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height,
        clientWidth: node.clientWidth, scrollWidth: node.scrollWidth,
        rows: [...node.querySelectorAll('.ribbon-form-row')].map(row => {
          const box = row.getBoundingClientRect();
          return { text: row.textContent.trim().replace(/\s+/g, ' '), x: box.x, y: box.y, width: box.width, height: box.height };
        }) };
    });
    expect(geometry.scrollWidth, `${label} tray overflow`).toBeLessThanOrEqual(geometry.clientWidth);
    for (const row of geometry.rows) {
      expect(row.x, `${label} row starts inside tray`).toBeGreaterThanOrEqual(geometry.x - 1);
      expect(row.x + row.width, `${label} row ends inside tray`).toBeLessThanOrEqual(geometry.x + geometry.width + 1);
    }
    const image = path.join(evidenceDir, file);
    await page.screenshot({ path: image });
    ledger.push({ label, file, rows, geometry });
    await page.keyboard.press('Escape');
    await expect(tray).toBeHidden();
  };

  for (const role of ['graphTitle', 'xTitle', 'yTitle']) {
    await selectTitle(page, 'line', role);
    await page.setViewportSize({ width: 320, height: 560 });
    await page.evaluate(() => window.Shared?.toolbarOverflow?.refresh?.(document.querySelector('#linePage:not([hidden]) .workspace-toolbar')));
    await openGroup('Text', `${role}-text-320x560.png`, ['Font', 'Size', 'Color', 'Format', 'Alignment']);
  }

  await selectLegend(page, 'line');
  await expect(page.locator('.font-controls-panel')).toBeVisible();
  await openGroup('Text', 'legend-text-320x560.png', ['Font', 'Size', 'Color', 'Format', 'Alignment']);

  await clickPaintedSvgTarget(page, page.locator('#lineSvg text[data-font-role="graphTitle"]').first());
  const widths = [];
  for (const width of [360, 400, 440, 480, 520, 560, 600, 640, 680, 720]) {
    await page.setViewportSize({ width, height: 560 });
    await page.evaluate(() => window.Shared?.toolbarOverflow?.refresh?.(document.querySelector('#linePage:not([hidden]) .workspace-toolbar')));
    const labels = await toolbar.locator('.workspace-toolbar__section--active [data-ribbon-disclosure="1"]:visible').evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label')));
    widths.push({ width, labels });
  }
  const styleWidth = widths.find(item => item.labels.includes('Text style'))?.width;
  expect(styleWidth, 'Text style should fold before the full Text group at an intermediate width').toBeDefined();
  await page.setViewportSize({ width: styleWidth, height: 560 });
  await page.evaluate(() => window.Shared?.toolbarOverflow?.refresh?.(document.querySelector('#linePage:not([hidden]) .workspace-toolbar')));
  await openGroup('Text style', `graphTitle-text-style-${styleWidth}x560.png`, ['Format', 'Alignment']);
  fs.writeFileSync(path.join(evidenceDir, 'text-groups-ledger.json'), JSON.stringify(ledger, null, 2) + '\n');
  fs.writeFileSync(path.join(evidenceDir, 'text-style-width-ledger.json'), JSON.stringify({ widths, styleWidth }, null, 2) + '\n');
});

for (const component of COMPONENT_CATALOG) {
  test(`${component.type}: graph title Text groups fit the mounted owner`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    const type = component.type;
    const browser = testInfo.project.name;
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 320, height: 560 });
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, component, { first: true });
    await clickExpectedExampleButton(page, component.exampleButtonId);
    const ownerId = await page.evaluate(() => Main.session.getActiveTab().id);
    await waitForOwnerReady(page, {
      type,
      pageId: component.pageId,
      expectedTabId: ownerId,
      requireIdle: true,
      requirePublished: true
    });
    await selectTitle(page, type);
    const toolbar = page.locator(`#${component.pageId}:not([hidden]) .workspace-toolbar`);
    const section = toolbar.locator('.workspace-toolbar__section--active');
    const evidenceDir = path.resolve(process.cwd(), 'artifacts/toolbar-body-grouping-2026-12-28/review/dropdown-composition/conditional-final-2026-12-30/text/owners');
    fs.mkdirSync(evidenceDir, { recursive: true });
    const openGroup = async label => {
      const button = section.locator(`[data-ribbon-disclosure="1"][aria-label="${label}"]`);
      await expect(button, `${type} ${label} disclosure`).toBeVisible();
      await button.click();
      const tray = section.locator(`.ribbon-tray[aria-label="${label}"]:visible`).last();
      await expect(tray).toBeVisible();
      return tray;
    };
    const inspect = async (label, expected, file) => {
      const tray = await openGroup(label);
      const rows = await tray.locator('.ribbon-form-row').evaluateAll(nodes => nodes.map(node => node.textContent.trim().replace(/\s+/g, ' ')));
      expect(rows, `${type} ${label} row order`).toHaveLength(expected.length);
      expected.forEach((value, index) => expect(rows[index]).toContain(value));
      const geometry = await tray.evaluate(node => ({ clientWidth: node.clientWidth, scrollWidth: node.scrollWidth, viewportWidth: innerWidth,
        rows: [...node.querySelectorAll('.ribbon-form-row')].map(row => { const rect=row.getBoundingClientRect(); return { x:rect.x, right:rect.right, y:rect.y, height:rect.height }; }) }));
      expect(geometry.scrollWidth, `${type} ${label} tray overflow`).toBeLessThanOrEqual(geometry.clientWidth);
      expect(geometry.rows.every(row => row.x >= 0 && row.right <= geometry.viewportWidth && row.height >= 24)).toBe(true);
      await page.screenshot({ path: path.join(evidenceDir, file) });
      await page.keyboard.press('Escape');
      await expect(tray).toBeHidden();
      return { rows, geometry };
    };
    const text = await inspect('Text', ['Font', 'Size', 'Color', 'Format', 'Alignment'], `${type}-graph-title-text-320x560-${browser}.png`);

    const widths = [];
    for (const width of [360, 400, 440, 480, 520, 560, 600, 640, 680, 720]) {
      await page.setViewportSize({ width, height: 560 });
      await page.evaluate(type => window.Shared?.toolbarOverflow?.refresh?.(document.querySelector(`#${type}Page:not([hidden]) .workspace-toolbar`)), type);
      const labels = await section.locator('[data-ribbon-disclosure="1"]:visible').evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label')));
      widths.push({ width, labels });
    }
    const styleWidth = widths.find(item => item.labels.includes('Text style'))?.width;
    expect(styleWidth, `${type} Text style folding threshold`).toBeDefined();
    await page.setViewportSize({ width: styleWidth, height: 560 });
    await page.evaluate(type => window.Shared?.toolbarOverflow?.refresh?.(document.querySelector(`#${type}Page:not([hidden]) .workspace-toolbar`)), type);
    const textStyle = await inspect('Text style', ['Format', 'Alignment'], `${type}-graph-title-text-style-${styleWidth}x560-${browser}.png`);
    fs.writeFileSync(path.join(evidenceDir, `${type}-text-owner-ledger-${browser}.json`), JSON.stringify({ type, browser, viewport: { narrow: { width: 320, height: 560 }, textStyle: { width: styleWidth, height: 560 } }, widths, text, textStyle }, null, 2) + '\n');
  });
}

const TITLE_POSITION_ROLES = {
  venn: ['title'], box: ['title', 'xLabel', 'yLabel'], scatter: ['title', 'xLabel', 'yLabel'],
  pca: ['title', 'xLabel', 'yLabel'], line: ['title', 'xLabel', 'yLabel'], heatmap: ['title'],
  surface: ['title'], roc: ['title', 'xLabel', 'yLabel'], survival: ['title', 'xLabel', 'yLabel'],
  hist: ['title', 'xLabel', 'yLabel'], pie: ['title']
};
const TITLE_POSITION_LABELS = { title: 'Graph title', xLabel: 'X-axis title', yLabel: 'Y-axis title' };

for (const component of COMPONENT_CATALOG) {
  test(`${component.type}: Title position follows supported mounted title roles`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    const type = component.type;
    const browser = testInfo.project.name;
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 320, height: 560 });
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, component, { first: true });
    await clickExpectedExampleButton(page, component.exampleButtonId);
    const ownerId = await page.evaluate(() => Main.session.getActiveTab().id);
    await waitForOwnerReady(page, {
      type,
      pageId: component.pageId,
      expectedTabId: ownerId,
      requireIdle: true,
      requirePublished: true
    });

    const titlePanel = await selectTitle(page, type);
    const toolbar = page.locator(`#${component.pageId}:not([hidden]) .workspace-toolbar`);
    const section = toolbar.locator('.workspace-toolbar__section--active');
    const button = section.locator('[data-ribbon-disclosure="1"][aria-label="Title position"]');
    await expect(button, `${type} Title position disclosure`).toBeVisible();
    await button.click();
    const tray = section.locator('.ribbon-tray:visible').last();
    await expect(tray).toHaveAttribute('aria-label', 'Title position');

    const field = (role, key) => titlePanel.locator(`[data-title-position-role="${role}"][data-title-position-field="${key}"]`);
    const roles = TITLE_POSITION_ROLES[type];
    const actualRoles = await titlePanel.locator('[data-title-position-field="mode"]:not(:disabled)').evaluateAll(nodes =>
      nodes.filter(node => !node.closest('label')?.hidden).map(node => node.dataset.titlePositionRole));
    expect(actualRoles, `${type} supported title roles`).toEqual(roles);
    const rowLabels = await tray.locator('.ribbon-form-row:visible').evaluateAll(nodes => nodes.map(node => node.textContent.trim().replace(/\s+/g, ' ')));
    expect(rowLabels).toHaveLength(roles.length);
    roles.forEach((role, index) => expect(rowLabels[index]).toContain(TITLE_POSITION_LABELS[role]));
    for (const role of roles) {
      await expect(field(role, 'mode')).toHaveValue('auto');
      expect(await field(role, 'mode').locator('option[value="free"]').evaluate(option => option.disabled)).toBe(true);
      if (role === 'title') await expect(field(role, 'mode').locator('option[value="outer-edge"]')).toHaveCount(0);
      else await expect(field(role, 'mode').locator('option[value="outer-edge"]')).toBeAttached();
      await expect(field(role, 'distance')).toBeHidden();
    }

    const geometry = await tray.evaluate(node => ({ clientWidth: node.clientWidth, scrollWidth: node.scrollWidth, viewportWidth: innerWidth,
      rows: [...node.querySelectorAll('.ribbon-form-row')].filter(row => row.getClientRects().length > 0)
        .map(row => { const rect = row.getBoundingClientRect(); return { x: rect.x, right: rect.right, height: rect.height }; }) }));
    expect(geometry.scrollWidth, `${type} Title position tray overflow`).toBeLessThanOrEqual(geometry.clientWidth);
    expect(geometry.rows.every(row => row.x >= 0 && row.right <= geometry.viewportWidth && row.height >= 24)).toBe(true);

    const evidenceDir = path.resolve(process.cwd(), 'artifacts/toolbar-body-grouping-2026-12-28/review/dropdown-composition/conditional-final-2026-12-30/title/owners');
    fs.mkdirSync(evidenceDir, { recursive: true });
    const autoFile = `${type}-title-position-auto-320x560-${browser}.png`;
    await page.screenshot({ path: path.join(evidenceDir, autoFile) });

    const modes = {};
    for (const role of roles) {
      const mode = role === 'xLabel' ? 'outer-edge' : 'center';
      await field(role, 'mode').selectOption(mode);
      await expect(field(role, 'distance')).toBeVisible();
      modes[role] = mode;
    }
    const manualFile = `${type}-title-position-manual-320x560-${browser}.png`;
    await page.screenshot({ path: path.join(evidenceDir, manualFile) });
    const captures = [autoFile, manualFile];
    const centerModes = {};
    const outerEdgeModes = {};
    if (roles.some(role => role !== 'title')) {
      for (const role of roles) {
        await field(role, 'mode').selectOption('center');
        await expect(field(role, 'distance')).toBeVisible();
        centerModes[role] = 'center';
      }
      const centerFile = `${type}-title-position-all-center-320x560-${browser}.png`;
      await page.screenshot({ path: path.join(evidenceDir, centerFile) });
      captures.push(centerFile);

      for (const role of roles) {
        const mode = role === 'title' ? 'center' : 'outer-edge';
        await field(role, 'mode').selectOption(mode);
        await expect(field(role, 'distance')).toBeVisible();
        outerEdgeModes[role] = mode;
      }
      const outerEdgeFile = `${type}-title-position-axis-outer-edge-320x560-${browser}.png`;
      await page.screenshot({ path: path.join(evidenceDir, outerEdgeFile) });
      captures.push(outerEdgeFile);
    }
    fs.writeFileSync(path.join(evidenceDir, `${type}-title-position-ledger-${browser}.json`), JSON.stringify({
      type, browser, ownerId, viewport: { width: 320, height: 560 }, roles, rowLabels, modes, centerModes, outerEdgeModes,
      distanceVisibility: Object.fromEntries(roles.map(role => [role, true])), geometry,
      captures
    }, null, 2) + '\n');
  });
}

test('Legend Spacing, Samples and Frame groups expose only their applicable fields at 320px', async ({ page }) => {
  test.setTimeout(60_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 320, height: 560 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'line', pageId: 'linePage' }, { first: true, loadExample: true });
  let ownerId = await page.evaluate(() => Main.session.getActiveTab().id);
  const ready = () => waitForOwnerReady(page, { type: 'line', expectedTabId: ownerId, requireIdle: true, requirePublished: true });
  const panel = await selectLegend(page, 'line');
  const field = key => panel.locator(`[data-legend-layout-field="${key}"]`);
  const section = page.locator('#linePage:not([hidden]) .workspace-toolbar__section--active');
  const evidenceDir = path.resolve(process.cwd(), 'artifacts/toolbar-body-grouping-2026-12-28/review/dropdown-composition/conditional-final-2026-12-30/legend');
  fs.mkdirSync(evidenceDir, { recursive: true });
  const openTray = async label => {
    const button = section.locator(`[data-ribbon-disclosure="1"][aria-label="${label}"]`);
    await expect(button).toBeVisible();
    await button.click();
    const tray = section.locator('.ribbon-tray:visible').last();
    await expect(tray).toHaveAttribute('aria-label', label);
    return tray;
  };
  const capture = async (label, file, expectedRows, tray) => {
    const rows = await tray.locator('.ribbon-form-row').evaluateAll(nodes => nodes.filter(node => node.getClientRects().length)
      .map(node => node.textContent.trim().replace(/\s+/g, ' ')));
    expect(rows, `${label} row order`).toHaveLength(expectedRows.length);
    expectedRows.forEach((value, index) => expect(rows[index], `${label} row ${index + 1}`).toContain(value));
    const geometry = await tray.evaluate(node => ({ clientWidth: node.clientWidth, scrollWidth: node.scrollWidth,
      rows: [...node.querySelectorAll('.ribbon-form-row')].filter(row => row.getClientRects().length).map(row => {
        const rect = row.getBoundingClientRect();
        return { text: row.textContent.trim().replace(/\s+/g, ' '), x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      }) }));
    expect(geometry.scrollWidth, `${label} tray overflow`).toBeLessThanOrEqual(geometry.clientWidth);
    await page.screenshot({ path: path.join(evidenceDir, file) });
    return { label, file, rows, geometry };
  };

  const spacingTray = await openTray('Spacing');
  const spacingField = key => spacingTray.locator(`[data-legend-layout-field="${key}"]`);
  await spacingField('rowSpacingMode').selectOption('rowGapPx');
  await spacingField('rowGapPx').fill('10');
  await spacingField('rowGapPx').press('Tab');
  await spacingField('labelWidthPx').fill('96');
  await spacingField('labelWidthPx').press('Tab');
  await spacingField('lineSpacingPx').fill('16');
  await spacingField('lineSpacingPx').press('Shift+Tab');
  await ready();
  const spacingGap = await capture('Spacing', 'spacing-row-gap-320x560.png', ['Row spacing', 'Row gap', 'Wrap labels', 'Label line spacing'], spacingTray);
  await spacingField('rowSpacingMode').selectOption('rowPitchPx');
  await spacingField('rowPitchPx').fill('28');
  await spacingField('rowPitchPx').press('Tab');
  await ready();
  const spacingPitch = await capture('Spacing', 'spacing-minimum-pitch-320x560.png', ['Row spacing', 'Minimum pitch', 'Wrap labels', 'Label line spacing'], spacingTray);
  await spacingField('rowSpacingMode').selectOption('auto');
  await ready();
  await expect(spacingField('rowGapPx')).toBeHidden();
  await expect(spacingField('rowPitchPx')).toBeHidden();
  await expect(field('labelWidthPx')).toBeVisible();
  await expect(field('lineSpacingPx')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(spacingTray).toBeHidden();
  const samplesTray = await openTray('Samples');
  const samples = await capture('Samples', 'samples-line-and-markers-320x560.png', ['Sample width', 'Match series marker sizes', 'Text gap'], samplesTray);
  await page.keyboard.press('Escape');
  const frameTray = await openTray('Frame');
  const frame = await capture('Frame', 'frame-legend-only-320x560.png', ['Legend border', 'Pattern', 'Transparency'], frameTray);
  await page.keyboard.press('Escape');
  fs.writeFileSync(path.join(evidenceDir, 'legend-groups-ledger.json'), JSON.stringify({ viewport: { width: 320, height: 560 },
    spacingGap, spacingPitch, samples, frame, automaticSpacing: { rowGapHidden: true, rowPitchHidden: true } }, null, 2) + '\n');
});

test('ROC and Survival Curve disclosures keep provider scope and stroke controls ordered', async ({ page }) => {
  test.setTimeout(180_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 320, height: 560 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const evidenceRoot = path.resolve(process.cwd(), 'artifacts/toolbar-body-grouping-2026-12-28/review/dropdown-composition/conditional-final-2026-12-30');
  const captures = [];

  for (const [index, type] of ['roc', 'survival'].entries()) {
    const component = COMPONENT_CATALOG.find(item => item.type === type);
    await openComponentFromWelcome(page, component, { first: index === 0, loadExample: true });
    const ownerId = await page.evaluate(() => window.Main.session.getActiveTab().id);
    await waitForOwnerReady(page, { type, expectedTabId: ownerId, requireIdle: true, requirePublished: true });
    const root = page.locator(`#${component.pageId}:not([hidden])`);
    const toolbar = root.locator('.workspace-toolbar');
    const modes = type === 'roc' ? ['roc', 'pr'] : ['survival'];

    for (const mode of modes) {
      if (type === 'roc') {
        await root.locator('#rocGraphType').selectOption(mode);
        await waitForOwnerReady(page, { type, expectedTabId: ownerId, requireIdle: true, requirePublished: true });
      }
      const curve = root.locator(type === 'roc'
        ? '#rocPlot path[data-series]'
        : '#survivalPlot path[data-survival-series-color-target="stroke"][data-group]:not([data-survival-censor-mark="1"])').first();
      await expect(curve, `${type} ${mode} curve`).toBeVisible();
      await clickPaintedSvgTarget(page, curve);
      await toolbar.getByRole('tab', { name: 'Format', exact: true }).click();
      const trigger = toolbar.locator('.workspace-toolbar__section--active [data-ribbon-disclosure="1"][aria-label="Curve"]');
      await expect(trigger, `${type} ${mode} Curve disclosure`).toBeVisible();
      const provider = await trigger.evaluate(node => node.closest('.workspace-toolbar__panel')?.dataset.ribbonProvider || 'unknown');
      expect(provider).toBe(`${type}-curve`);
      await trigger.click();
      const tray = toolbar.locator('.workspace-toolbar__section--active .ribbon-tray:not([hidden])');
      await expect(tray).toBeVisible();
      const rowLabels = await tray.locator('.ribbon-form-row').evaluateAll(rows => rows.filter(row => row.getClientRects().length)
        .map(row => row.querySelector('span')?.textContent.trim() || row.textContent.trim().replace(/\s+/g, ' ')));
      expect(rowLabels).toEqual(['Scope', 'Style', 'Thickness', 'Pattern', 'Transparency']);
      expect(await tray.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
      const file = `${type}/curve-${mode}-320x560.png`;
      fs.mkdirSync(path.join(evidenceRoot, type), { recursive: true });
      await page.screenshot({ path: path.join(evidenceRoot, file) });
      captures.push({ type, ownerId, mode, provider, viewport: { width: 320, height: 560 }, rowLabels, file });
      await page.keyboard.press('Escape');
      await expect(tray).toBeHidden();
    }
  }
  fs.writeFileSync(path.join(evidenceRoot, 'curve-provider-ledger.json'), JSON.stringify(captures, null, 2) + '\n');
});

test('Trace and slice formatting stays mounted in Pie, Donut, Stacked, Venn and UpSet modes', async ({ page }) => {
  test.setTimeout(180_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 320, height: 560 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const evidenceRoot = path.resolve(process.cwd(), 'artifacts/toolbar-body-grouping-2026-12-28/review/dropdown-composition/conditional-final-2026-12-30');
  const captures = [];
  const perimeterCaptures = [];

  for (const [componentIndex, type] of ['venn', 'pie'].entries()) {
    const component = COMPONENT_CATALOG.find(item => item.type === type);
    await openComponentFromWelcome(page, component, { first: componentIndex === 0, loadExample: true });
    const ownerId = await page.evaluate(() => window.Main.session.getActiveTab().id);
    await waitForOwnerReady(page, { type, expectedTabId: ownerId, requireIdle: true, requirePublished: true });
    const root = page.locator(`#${component.pageId}:not([hidden])`);
    const toolbar = root.locator('.workspace-toolbar');
    const modes = type === 'venn' ? ['venn', 'upset'] : ['pie', 'donut', 'stacked'];

    for (const mode of modes) {
      await root.locator(type === 'venn' ? '#vennPlotType' : '#pieChartType').selectOption(mode);
      if (type === 'venn' && mode === 'upset') {
        await page.evaluate(() => {
          const hot = window.Components?.venn?.__getState?.()?.ui?.hot;
          if (!hot) throw new Error('Active Venn table is unavailable for the UpSet witness');
          hot.alter('insert_col_end', 2, 1, 'toolbar-trace-upset-mode');
          hot.setDataAtCell([
            [0, 0, 'Set A'], [0, 1, 'Set B'], [0, 2, 'Set C'], [0, 3, 'Set D'],
            [1, 0, 'A_ONLY'], [1, 1, 'B_ONLY'], [1, 2, 'C_ONLY'], [1, 3, 'D_ONLY'],
            [2, 0, 'AD_SHARED'], [2, 3, 'AD_SHARED']
          ], 'toolbar-trace-upset-mode');
          window.Components.venn.refreshDiagram?.();
        });
      }
      await waitForOwnerReady(page, { type, expectedTabId: ownerId, requireIdle: true, requirePublished: true });
      const target = root.locator(type === 'venn'
        ? (mode === 'upset' ? '#stage [data-upset-trace-kind]' : '#stage [data-venn-trace-id]')
        : '#piePlot [data-pie-trace="1"]').first();
      await expect(target, `${type} ${mode} formatted mark`).toBeVisible();
      await clickPaintedSvgTarget(page, target);
      await toolbar.getByRole('tab', { name: 'Format', exact: true }).click();
      const label = type === 'venn' && mode !== 'upset' ? 'Outline & opacity' : 'Trace';
      const trigger = toolbar.locator(`.workspace-toolbar__section--active [data-ribbon-disclosure="1"][aria-label="${label}"]`);
      await expect(trigger, `${type} ${mode} ${label} disclosure`).toBeVisible();
      const provider = await trigger.evaluate(node => node.closest('.workspace-toolbar__panel')?.dataset.ribbonProvider || 'unknown');
      expect(provider).toBe('trace');
      await trigger.click();
      const tray = toolbar.locator('.workspace-toolbar__section--active .ribbon-tray:not([hidden])');
      await expect(tray).toBeVisible();
      const rowLabels = await tray.locator('.ribbon-form-row').evaluateAll(rows => rows.filter(row => row.getClientRects().length)
        .map(row => row.querySelector('span')?.textContent.trim() || row.textContent.trim().replace(/\s+/g, ' ')));
      expect(rowLabels.length).toBeGreaterThan(0);
      expect(await tray.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
      const visiblePanels = await toolbar.locator('.ribbon-tray:not([hidden]), .additional-line-controls-panel').evaluateAll(nodes =>
        nodes.filter(node => node.getClientRects().length).map(node => {
          const rect = node.getBoundingClientRect();
          return {
            kind: node.classList.contains('ribbon-tray') ? 'tray' : 'panel',
            title: node.getAttribute('aria-label') || node.querySelector('.workspace-toolbar__panel-title')?.textContent.trim() || '',
            bounds: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
          };
        }));
      const file = `trace/${type}-${mode}-320x560.png`;
      fs.mkdirSync(path.join(evidenceRoot, 'trace'), { recursive: true });
      await page.screenshot({ path: path.join(evidenceRoot, file) });
      captures.push({ type, ownerId, mode, label, provider, viewport: { width: 320, height: 560 }, rowLabels, visiblePanels, file });
      await page.keyboard.press('Escape');
      await expect(tray).toBeHidden();
      if (type === 'pie') {
        const perimeterTrigger = toolbar.locator('.workspace-toolbar__section--active [data-ribbon-disclosure="1"][aria-label="Outer border"]');
        await expect(perimeterTrigger, `${mode} Outer border disclosure`).toBeVisible();
        await perimeterTrigger.click();
        const perimeterTray = toolbar.locator('.workspace-toolbar__section--active .ribbon-tray:not([hidden])');
        await expect(perimeterTray).toBeVisible();
        const perimeterRows = await perimeterTray.locator('.ribbon-form-row').evaluateAll(rows => rows.filter(row => row.getClientRects().length)
          .map(row => row.querySelector('span')?.textContent.trim() || row.textContent.trim().replace(/\s+/g, ' ')));
        expect(perimeterRows).toEqual(['Show', 'Color', 'Width']);
        expect(await perimeterTray.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
        const perimeterFile = `perimeter/pie-outer-border-${mode}-320x560.png`;
        fs.mkdirSync(path.join(evidenceRoot, 'perimeter'), { recursive: true });
        await page.screenshot({ path: path.join(evidenceRoot, perimeterFile) });
        perimeterCaptures.push({ type, ownerId, mode, provider: 'pie-perimeter', viewport: { width: 320, height: 560 }, rowLabels: perimeterRows, file: perimeterFile });
        await page.keyboard.press('Escape');
        await expect(perimeterTray).toBeHidden();
      }
    }
  }
  fs.writeFileSync(path.join(evidenceRoot, 'trace-conditional-ledger.json'), JSON.stringify(captures, null, 2) + '\n');
  fs.writeFileSync(path.join(evidenceRoot, 'pie-perimeter-conditional-ledger.json'), JSON.stringify(perimeterCaptures, null, 2) + '\n');
});

test('Line keeps the same controls when moving from By series to Global scope', async ({ page }) => {
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await openLineExample(page);
  const toolbar = page.locator(LINE_TOOLBAR);
  await clickPaintedSvgTarget(page, page.locator('#lineSvg path[data-line-style-role="line"][data-series]').nth(1));
  await toolbar.getByRole('tab', { name: 'Format', exact: true }).click();
  const layers = toolbar.getByRole('button', { name: 'Layers', exact: true });
  const scope = toolbar.locator('.additional-line-controls-panel__field--scope select:visible').last();
  const chip = toolbar.locator('.shared-fill-style-chip:visible').first();
  await expect(chip).toBeVisible();
  await expect(scope).toHaveValue('series');
  const bounds = await scope.boundingBox();
  await layers.click();
  const composition = toolbar.getByRole('combobox', { name: 'Series composition' });
  await composition.selectOption('series');
  const dataset = toolbar.getByRole('combobox', { name: 'Layering dataset' });
  await expect(dataset).toBeVisible();
  await page.keyboard.press('Escape');
  await scope.click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  await expect(scope).toHaveValue('global');
  await expect(chip).toBeVisible();
  expect(await scope.boundingBox()).toEqual(bounds);
  await layers.click();
  await expect(dataset).toBeVisible();
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1920, height: 800 });
  await expect(dataset).toBeVisible();
  await expect(layers).toBeHidden();
  await chip.click();
  const picker = page.getByRole('dialog', { name: 'Color picker' });
  await expect(picker.getByLabel('Fixed marker dimensions (px)')).toBeVisible();
  await page.keyboard.press('Escape');
  await chip.focus();
  await page.setViewportSize({ width: 540, height: 800 });
  await expect(toolbar.getByRole('button', { name: 'Symbol', exact: true })).toBeFocused();
  await expect(layers).toBeVisible();
});

test('Line Layers reveals dataset positions only for by-series composition', async ({ page }) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 1365, height: 768 });
  await openLineExample(page);
  const ownerId = await page.evaluate(() => window.Main.session.getActiveTab().id);
  await waitForOwnerReady(page, { type: 'line', expectedTabId: ownerId, requireIdle: true, requirePublished: true });
  const root = page.locator('#linePage:not([hidden])');
  await root.locator('#lineDisplayMode').selectOption('area');
  await waitForOwnerReady(page, { type: 'line', expectedTabId: ownerId, requireIdle: true, requirePublished: true });
  const series = root.locator('#linePlot path[data-line-style-role="line"][data-series]').first();
  await clickPaintedSvgTarget(page, series);
  await waitForOwnerReady(page, { type: 'line', expectedTabId: ownerId, requireIdle: true, requirePublished: true });
  await root.getByRole('tab', { name: 'Format', exact: true }).click();
  await page.setViewportSize({ width: 320, height: 560 });
  const toolbar = root.locator('.workspace-toolbar');
  await page.evaluate(() => window.Shared?.toolbarOverflow?.refresh?.(
    document.querySelector('#linePage:not([hidden]) .workspace-toolbar')));
  const trigger = toolbar.locator('.workspace-toolbar__section--active [data-ribbon-disclosure="1"][aria-label="Layers"]');
  await expect(trigger).toBeVisible();
  const evidenceDir = path.resolve(process.cwd(), 'artifacts/toolbar-body-grouping-2026-12-28/review/dropdown-composition/conditional-final-2026-12-30/line');
  fs.mkdirSync(evidenceDir, { recursive: true });
  const captures = [];
  const openTray = async () => {
    await trigger.click();
    const tray = toolbar.locator('.workspace-toolbar__section--active .ribbon-tray:not([hidden])');
    await expect(tray).toBeVisible();
    expect(await tray.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    return tray;
  };
  const inspectTray = async tray => tray.evaluate(node => {
    const rect = node.getBoundingClientRect();
    const anchor = node.previousElementSibling.getBoundingClientRect();
    return {
      x: rect.x, y: rect.y, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height,
      anchorGap: rect.top - anchor.bottom, scrollWidth: node.scrollWidth, clientWidth: node.clientWidth,
      viewportWidth: innerWidth, visualViewportWidth: visualViewport.width, documentClientWidth: document.documentElement.clientWidth,
      rowLabels: Array.from(node.querySelectorAll('.ribbon-form-row')).filter(row => row.getClientRects().length)
        .map(row => row.querySelector('span')?.textContent.trim() || row.textContent.trim().replace(/\s+/g, ' '))
    };
  });
  const assertTrayFits = geometry => {
    expect(geometry.viewportWidth).toBe(320);
    expect(geometry.x).toBeGreaterThanOrEqual(0);
    expect(geometry.right, JSON.stringify(geometry)).toBeLessThanOrEqual(320);
    expect(geometry.y).toBeGreaterThanOrEqual(0);
    expect(geometry.bottom).toBeLessThanOrEqual(560);
    expect(geometry.anchorGap).toBeGreaterThanOrEqual(0);
    expect(geometry.anchorGap).toBeLessThanOrEqual(1.5);
    expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.clientWidth);
  };
  let tray = await openTray();
  const composition = tray.getByRole('combobox', { name: 'Series composition' });
  const dataset = tray.getByRole('combobox', { name: 'Layering dataset' });
  const position = tray.getByRole('combobox', { name: 'Dataset layer position' });
  await expect(composition).toHaveValue('roles');
  await expect(dataset).toBeHidden();
  await expect(position).toBeHidden();
  let geometry = await inspectTray(tray);
  assertTrayFits(geometry);
  expect(geometry.rowLabels).toEqual(['Composition']);
  await page.screenshot({ path: path.join(evidenceDir, 'layers-by-mark-type-320x560.png') });
  captures.push({ ownerId, composition: 'roles', visible: ['Composition'], geometry,
    file: 'layers-by-mark-type-320x560.png' });

  await composition.selectOption('series');
  await waitForOwnerReady(page, { type: 'line', expectedTabId: ownerId, requireIdle: true, requirePublished: true });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(dataset).toBeVisible();
  await expect(position).toBeVisible();
  geometry = await inspectTray(tray);
  assertTrayFits(geometry);
  expect(geometry.rowLabels).toEqual(['Composition', 'Dataset', 'Position']);
  const datasets = await dataset.locator('option').evaluateAll(options => options.map(option => ({ value: option.value, label: option.textContent.trim() })));
  expect(datasets.length).toBeGreaterThan(1);
  expect(datasets.length).toBe(await root.locator('#lineSvg [data-layer="line-series-composition"] > [data-series-paint-key]').count());
  await dataset.selectOption(datasets[0].value);
  await waitForOwnerReady(page, { type: 'line', expectedTabId: ownerId, requireIdle: true, requirePublished: true });
  const firstPositions = await position.locator('option').evaluateAll(options => options.map(option => ({ value: option.value, label: option.textContent.trim() })));
  expect(firstPositions.length).toBe(datasets.length);
  const readLayerState = key => page.evaluate(({ tabId, datasetKey }) => {
    const payload = window.Components.line.getPayload({ tabId });
    const groups = Array.from(document.querySelectorAll(
      '#lineSvg [data-layer="line-series-composition"] > [data-series-paint-key]'
    )).map(group => group.getAttribute('data-series-paint-key'));
    const styles = payload.config.seriesStyles || {};
    return { groups, selectedRank: styles[datasetKey]?.seriesPaintRank,
      ranks: Object.fromEntries(Object.entries(styles).map(([id, style]) => [id, style.seriesPaintRank ?? null])) };
  }, { tabId: ownerId, datasetKey: key });
  await position.selectOption({ value: firstPositions[0].value });
  await waitForOwnerReady(page, { type: 'line', expectedTabId: ownerId, requireIdle: true, requirePublished: true });
  await expect(position).toHaveValue(firstPositions[0].value);
  const firstState = await readLayerState(datasets[0].value);
  expect(firstState.groups[0], JSON.stringify(firstState)).toBe(datasets[0].value);
  geometry = await inspectTray(tray);
  assertTrayFits(geometry);
  await page.screenshot({ path: path.join(evidenceDir, 'layers-by-series-first-320x560.png') });
  captures.push({ ownerId, composition: 'series', dataset: datasets[0], position: firstPositions[0], state: firstState, geometry,
    file: 'layers-by-series-first-320x560.png' });

  const settledPositions = await position.locator('option').evaluateAll(options => options.map(option => ({ value: option.value, label: option.textContent.trim() })));
  expect(settledPositions.length).toBe(datasets.length);
  await position.selectOption({ value: settledPositions.at(-1).value });
  await waitForOwnerReady(page, { type: 'line', expectedTabId: ownerId, requireIdle: true, requirePublished: true });
  const lastState = await readLayerState(datasets[0].value);
  expect(lastState.groups.at(-1), JSON.stringify(lastState)).toBe(datasets[0].value);
  await expect(position).toHaveValue(settledPositions.at(-1).value);
  geometry = await inspectTray(tray);
  assertTrayFits(geometry);
  await page.screenshot({ path: path.join(evidenceDir, 'layers-by-series-last-320x560.png') });
  captures.push({ ownerId, composition: 'series', dataset: datasets[0], position: settledPositions.at(-1), state: lastState, geometry,
    file: 'layers-by-series-last-320x560.png' });
  fs.writeFileSync(path.join(evidenceDir, 'layers-conditional-ledger.json'), JSON.stringify(captures, null, 2) + '\n');
  await page.keyboard.press('Escape');
  await expect(tray).toBeHidden();
  await expect(trigger).toBeFocused();
});

async function getActiveTabId(page) {
  return page.evaluate(() => String(window.Main?.session?.workspaceState?.activeTabId || ''));
}

test('Format toolbar keeps panels and group labels inside the ribbon at 1280 CSS pixels', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 1280, height: 590 });
  await openLineExample(page);
  await page.locator('#linePlot path[data-series]').first().dispatchEvent('click');
  await expect(page.locator(`${LINE_TOOLBAR} .font-toolbar-host.font-toolbar-host--visible`)).toBeVisible();
  const toolbar = page.locator(LINE_TOOLBAR);
  await toolbar.getByRole('tab', { name: 'Format', exact: true }).click();
  await expect(toolbar.locator('.workspace-toolbar__section--active')).toHaveAttribute('aria-label', 'Format controls');
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const widths = [320, 480, 768, 1280, 1365, 1920, 2600];
  let targetWidthAudit;
  for (const width of widths) {
    await page.setViewportSize({ width, height: 590 });
    await page.evaluate(() => {
      const ownerToolbar = document.querySelector('#linePage:not([hidden]) .workspace-toolbar');
      window.Shared?.toolbarOverflow?.refresh?.(ownerToolbar);
    });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.waitForFunction(expectedWidth => window.innerWidth === expectedWidth &&
      !!document.querySelector('#linePage:not([hidden]) .workspace-toolbar__section--active'), width);
    const audit = await page.evaluate(() => {
      const ownerToolbar = document.querySelector('#linePage:not([hidden]) .workspace-toolbar');
      const section = ownerToolbar.querySelector('.workspace-toolbar__section--active');
      const content = ownerToolbar.querySelector('.workspace-toolbar__content').getBoundingClientRect();
      const track = section.querySelector('[data-toolbar-overflow-track]');
      const clipped = [...track.querySelectorAll('.workspace-toolbar__panel')]
        .filter(panel => panel.getBoundingClientRect().width > 0)
        .flatMap(panel => {
          const rect = panel.getBoundingClientRect();
          const title = panel.querySelector(':scope > .workspace-toolbar__panel-title');
          const titleRect = title?.getClientRects().length ? title.getBoundingClientRect() : null;
          const name = title?.textContent?.trim() || panel.getAttribute('aria-label') || panel.className;
          const problems = [];
          if(rect.top < content.top - 0.5 || rect.bottom > content.bottom + 0.5) problems.push(`${name} panel`);
          if(titleRect && (titleRect.top < content.top - 0.5 || titleRect.bottom > content.bottom + 0.5)) problems.push(`${name} caption`);
          return problems;
        });
      return {
        clipped,
        contentHeight: content.height,
        disclosureCount: track.querySelectorAll('.ribbon-disclosure').length
      };
    });
    expect(audit.clipped, `clipped panels at ${width} CSS pixels`).toEqual([]);
    expect(audit.contentHeight, `toolbar content height at ${width} CSS pixels`).toBe(70);
    if(width === 1280) {
      expect(audit.disclosureCount).toBeGreaterThan(0);
      targetWidthAudit = audit;
    }
    if([320, 768, 1280, 1920, 2600].includes(width)) {
      await page.screenshot({ path: testInfo.outputPath(`format-ribbon-${width}-css.png`) });
    }
  }
  expect(targetWidthAudit?.disclosureCount).toBeGreaterThan(0);
  await page.setViewportSize({ width: 1280, height: 590 });
  await page.evaluate(() => {
    const ownerToolbar = document.querySelector('#linePage:not([hidden]) .workspace-toolbar');
    window.Shared?.toolbarOverflow?.refresh?.(ownerToolbar);
  });
  const disclosures = toolbar.locator('.workspace-toolbar__section--active .ribbon-disclosure');
  await expectIconDisclosures(disclosures);
  const trigger = toolbar.locator('.workspace-toolbar__section--active .ribbon-disclosure[aria-label="Outline & opacity"]');
  await expect(trigger).toBeVisible();
  await trigger.click();
  const tray = toolbar.locator('.workspace-toolbar__section--active .ribbon-tray:not([hidden])');
  await expect(tray).toBeVisible();
  const popup = await tray.evaluate(node => {
    const rect = node.getBoundingClientRect();
    const anchor = node.previousElementSibling.getBoundingClientRect();
    return { gap: rect.top - anchor.bottom, overflow: node.scrollWidth - node.clientWidth };
  });
  expect(popup.gap).toBeGreaterThanOrEqual(0);
  expect(popup.gap).toBeLessThanOrEqual(1.5);
  expect(popup.overflow).toBe(0);
  await page.screenshot({ path: testInfo.outputPath('format-ribbon-disclosure-open-1280-css.png') });
});

async function activateWorkspaceTab(page, tabId) {
  const tab = page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${tabId}"]`).first();
  await expect(tab).toBeVisible();
  await tab.click({ force: true });
  const activated = await page.waitForFunction(
    id => window.Main?.session?.workspaceState?.activeTabId === id,
    tabId,
    { timeout: 3_000 }
  ).then(() => true).catch(() => false);
  if (!activated) {
    await page.evaluate(id => {
      window.Main?.tabs?.activateTab?.(id, { reason: 'e2e-toolbar-overflow-owner-switch' });
    }, tabId);
    await page.waitForFunction(
      id => window.Main?.session?.workspaceState?.activeTabId === id,
      tabId,
      { timeout: 20_000 }
    );
  }
  await page.waitForFunction(() => {
    const toolbar = document.querySelector('#linePage:not([hidden]) .workspace-toolbar');
    const shell = toolbar?.querySelector('.workspace-toolbar__section--active [data-toolbar-overflow-shell="1"]');
    return !!shell;
  });
}

test('same-component tab activation resets transient toolbar scroll without cloning state', async ({ page }) => {
  test.setTimeout(150_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await openLineExample(page);
  await constrainLineToolbar(page);

  await page.waitForFunction(() => {
    const shell = document.querySelector('#linePage:not([hidden]) .workspace-toolbar__section--active [data-toolbar-overflow-shell="1"]');
    return shell?.dataset?.toolbarOverflow === '1';
  });
  const firstTabId = await getActiveTabId(page);
  expect(firstTabId).toBeTruthy();

  await page.locator(`${LINE_TOOLBAR} .workspace-toolbar__section--active [data-toolbar-overflow-direction="next"]`).click();
  await expect.poll(async () => (await activeRailState(page)).scrollLeft).toBeGreaterThan(0);

  await openComponentFromWelcome(page, { type: 'line', pageId: 'linePage' }, {
    first: false,
    loadExample: true
  });
  const secondTabId = await getActiveTabId(page);
  expect(secondTabId).toBeTruthy();
  expect(secondTabId).not.toBe(firstTabId);
  await constrainLineToolbar(page);
  await page.waitForFunction(() => {
    const shell = document.querySelector('#linePage:not([hidden]) .workspace-toolbar__section--active [data-toolbar-overflow-shell="1"]');
    return shell?.dataset?.toolbarOverflow === '1';
  });
  expect((await activeRailState(page)).scrollLeft).toBe(0);

  await page.locator(`${LINE_TOOLBAR} .workspace-toolbar__section--active [data-toolbar-overflow-direction="next"]`).click();
  await expect.poll(async () => (await activeRailState(page)).scrollLeft).toBeGreaterThan(0);

  await activateWorkspaceTab(page, firstTabId);
  await constrainLineToolbar(page);
  await expect.poll(async () => (await activeRailState(page)).scrollLeft).toBe(0);

  await activateWorkspaceTab(page, secondTabId);
  await constrainLineToolbar(page);
  await expect.poll(async () => (await activeRailState(page)).scrollLeft).toBe(0);
  expect(issues.critical).toEqual([]);
});
