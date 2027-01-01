const { buildWorkspaceArchive, openWorkspaceArchiveBuffer, parseWorkspaceArchive, summarizeArchiveMetadata } = require('../helpers/archiveDriver');
const { waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { registerIssueCollectors } = require('../helpers/diagnostics');

async function captureCorrelationRailLayout(page) {
  return page.evaluate(() => {
    const svgNode = document.querySelector('#heatmapSvg');
    const svg = svgNode?.getBoundingClientRect();
    const dendrogramNode = svgNode?.querySelector(
      '.heatmap-dendrogram[data-dendrogram-orientation="vertical"]'
    );
    const dendrogram = dendrogramNode?.getBoundingClientRect();
    const matrix = svgNode?.querySelector(
      '[data-export-layer="heatmap-cells"]'
    )?.getBoundingClientRect();
    const rowLabels = svgNode?.querySelector(
      '[data-layer="row-labels"]'
    )?.getBoundingClientRect();
    const columnLabels = svgNode?.querySelector(
      '[data-layer="column-labels"]'
    )?.getBoundingClientRect();
    const scale = svgNode?.querySelector(
      '[data-heatmap-color-scale-bar="1"]'
    )?.getBoundingClientRect();
    const rowLabel = svgNode?.querySelector('text[data-font-role="rowLabel"]');
    const columnLabel = svgNode?.querySelector('text[data-font-role="columnLabel"]');
    const readFontSize = node => Number.parseFloat(getComputedStyle(node).fontSize);
    return svg && dendrogram && matrix && rowLabels && columnLabels && scale ? {
      svgLeft: svg.left,
      dendrogramLeft: dendrogram.left,
      dendrogramRight: dendrogram.right,
      matrixLeft: matrix.left,
      matrixTop: matrix.top,
      matrixRight: matrix.right,
      rowLabelsLeft: rowLabels.left,
      rowLabelsRight: rowLabels.right,
      columnLabelsBottom: columnLabels.bottom,
      scaleLeft: scale.left,
      rowLabelFontSize: readFontSize(rowLabel),
      columnLabelFontSize: readFontSize(columnLabel),
      targetGap: Number(svgNode?.dataset?.heatmapLegendGapPx),
      dendrogramLineCap: dendrogramNode?.getAttribute('stroke-linecap') || null
    } : null;
  });
}

test('large correlation Heatmap places dendrogram left and row labels right of the matrix', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(
    page,
    { type: 'heatmap', pageId: 'heatmapPage', exampleButtonId: 'heatmapLoadExample' },
    { first: true, loadExample: true }
  );
  await page.waitForFunction(() => {
    const svg = document.getElementById('heatmapSvg');
    return svg?.dataset?.heatmapModelType === 'correlation'
      && Number(svg?.dataset?.heatmapRowLabelCount || 0) >= 20
      && !!svg.querySelector('.heatmap-dendrogram[data-dendrogram-orientation="vertical"]')
      && !!svg.querySelector('[data-heatmap-color-scale-bar="1"]');
  }, null, { timeout: 90_000 });

  const layout = await captureCorrelationRailLayout(page);

  expect(layout).toBeTruthy();
  expect(layout.dendrogramLineCap).toBe('square');
  expect(layout.dendrogramLeft - layout.svgLeft).toBeLessThanOrEqual(12);
  expect(layout.dendrogramRight).toBeLessThanOrEqual(layout.matrixLeft + 2);
  expect(layout.rowLabelsLeft).toBeGreaterThanOrEqual(layout.matrixRight - 1);
  expect(layout.rowLabelsLeft - layout.matrixRight)
    .toBeCloseTo(layout.matrixTop - layout.columnLabelsBottom, 0);
  const actualGap = layout.scaleLeft - layout.rowLabelsRight;
  expect(layout.targetGap).toBeGreaterThanOrEqual(20);
  expect(layout.targetGap).toBeLessThanOrEqual(30);
  expect(actualGap).toBeGreaterThanOrEqual(layout.targetGap - 2);
  expect(actualGap).toBeLessThanOrEqual(layout.targetGap + 2);
  expect(Math.abs(layout.rowLabelFontSize - layout.columnLabelFontSize)).toBeLessThan(0.1);

  const longLabel = 'WDBC-M-012 extended correlation label';
  await page.evaluate(label => {
    window.__LAST_HEATMAP_HOT__.setDataAtCell(0, 3, label, 'e2e-long-correlation-label');
  }, longLabel);
  await page.waitForFunction(label => {
    const svg = document.querySelector('#heatmapSvg');
    return Array.from(svg?.querySelectorAll('text[data-font-role="rowLabel"]') || [])
      .some(node => node.textContent === label)
      && svg?.getAttribute('data-heatmap-render-complete') === 'true';
  }, longLabel);

  const editedLayout = await captureCorrelationRailLayout(page);
  const editedGap = editedLayout.scaleLeft - editedLayout.rowLabelsRight;
  expect(editedLayout.rowLabelsRight - editedLayout.rowLabelsLeft)
    .toBeGreaterThan(layout.rowLabelsRight - layout.rowLabelsLeft);
  expect(editedGap).toBeGreaterThanOrEqual(editedLayout.targetGap - 2);
  expect(editedGap).toBeLessThanOrEqual(editedLayout.targetGap + 2);
  expect(Math.abs(editedLayout.rowLabelFontSize - editedLayout.columnLabelFontSize)).toBeLessThan(0.1);
  await page.locator('#heatmapRowLabelSide').selectOption('hidden');
  const svg = page.locator('#heatmapSvg');
  await expect(svg.locator('text[data-font-role="rowLabel"]')).toHaveCount(0);
  const gap = await svg.evaluate(node => {
    const matrix = node.querySelector('[data-export-layer="heatmap-cells"]').getBoundingClientRect();
    const bar = node.querySelector('[data-heatmap-color-scale-bar="1"]').getBoundingClientRect();
    return bar.left - matrix.right;
  });
  expect(gap).toBeGreaterThanOrEqual(18);
  expect(gap).toBeLessThanOrEqual(32);
  expect(issues.critical).toEqual([]);
});

test('example Data-values scale labels both canonical endpoints', async ({ page }) => {
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(
    page,
    { type: 'heatmap', pageId: 'heatmapPage', exampleButtonId: 'heatmapLoadExample' },
    { first: true, loadExample: true }
  );
  await page.locator('#heatmapView').selectOption('values');
  await page.waitForFunction(() => {
    const svg = document.getElementById('heatmapSvg');
    const scale = window.Components?.heatmap?.__getState?.()?.lastResolvedValueScale;
    return svg?.dataset?.heatmapModelType === 'values'
      && Number.isFinite(scale?.domainMin)
      && Number.isFinite(scale?.domainMax)
      && svg.querySelectorAll('.heatmap-color-scale text').length === 5;
  });

  expect(await page.evaluate(() => Main.session.getActiveTab().payload.config.view)).toBe('values');

  const metrics = await page.evaluate(() => {
    const scale = window.Components.heatmap.__getState().lastResolvedValueScale;
    const owner = window.Components.heatmap.__testHooks.getSession(window.Main.session.getActiveTab().id);
    const sourceSvg = document.getElementById('heatmapSvg');
    const bar = sourceSvg.querySelector('[data-heatmap-color-scale-bar="1"]')
      .getBoundingClientRect();
    const labels = Array.from(sourceSvg.querySelectorAll('.heatmap-color-scale text'))
      .map(node => {
        const rect = node.getBoundingClientRect();
        return { text: node.textContent, centerY: rect.top + rect.height / 2 };
      })
      .sort((a, b) => a.centerY - b.centerY);
    const exportSvg = window.Components.heatmap.__testHooks.buildExportSvgFromSource(sourceSvg);
    const exportLabels = Array.from(exportSvg.querySelectorAll('.heatmap-color-scale text'))
      .map(node => node.textContent);
    return {
      scale,
      ownerScale: owner.cache.renderRuntime.lastResolvedValueScale,
      domainMin: scale.domainMin,
      domainMax: scale.domainMax,
      expectedMin: window.Shared.chartStyle.formatScientific(scale.domainMin, { maxDecimals: 2 }),
      expectedMax: window.Shared.chartStyle.formatScientific(scale.domainMax, { maxDecimals: 2 }),
      barTop: bar.top,
      barBottom: bar.bottom,
      topLabel: labels[0],
      bottomLabel: labels.at(-1),
      exportLabels
    };
  });

  expect(metrics.ownerScale).toEqual(metrics.scale);
  expect(metrics.domainMin).toBeCloseTo(-metrics.domainMax, 8);
  expect(metrics.topLabel.text).toBe(metrics.expectedMax);
  expect(metrics.bottomLabel.text).toBe(metrics.expectedMin);
  expect(Math.abs(metrics.topLabel.centerY - metrics.barTop)).toBeLessThan(2);
  expect(Math.abs(metrics.bottomLabel.centerY - metrics.barBottom)).toBeLessThan(2);
  expect(metrics.exportLabels).toContain(metrics.expectedMax);
  expect(metrics.exportLabels).toContain(metrics.expectedMin);
  expect(issues.critical).toEqual([]);
});


test('Heatmap centered palette survives an extreme source edit', async ({ page, browser, baseURL }, testInfo) => {
  const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
  test.setTimeout(180000);
  const viewport = { width: 1440, height: 900 };
  await page.setViewportSize(viewport);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
  await openComponentFromWelcome(page, {
    type: 'heatmap', pageId: 'heatmapPage', exampleButtonId: 'heatmapLoadExample'
  }, { first: true });
  const ready = (target = page) => waitForComponentOwnerReady(target, 'heatmap', {
    requireMountedRoot: true, requirePublished: true, requireIdle: true
  });
  await page.locator('#heatmapView').selectOption('values');
  await page.evaluate(() => Components.heatmap.__getState().hot.loadData([
    ['Feature', 'A', 'B'], ['Row 1', 0, 1], ['Row 2', 0, 1]
  ]));
  await page.waitForFunction(() => {
    const s = Components.heatmap.__getState().lastResolvedValueScale;
    return s?.autoMin === 0 && s.autoMax === 1;
  });
  await ready();
  const root = page.locator('#heatmapPage:not([hidden])');
  await root.locator('.color-scheme-picker__button').click();
  await page.getByRole('option', { name: 'Plasma', exact: true }).click();
  await ready();
  await root.locator('.color-scheme-picker__edit').click();
  const field = key => page.locator('[data-quantitative-type="heatmap"]:visible [data-quantitative-field="' + key + '"]');
  await field('mode').selectOption('centered');
  // The mode change schedules an owner redraw that can rebuild the editor.
  // Wait for that real transaction before starting a second independent edit.
  await ready();
  await expect.poll(() => page.evaluate(() => Main.session.getActiveTab().payload.config.colors.scale.mode)).toBe('centered');
  await field('center').fill('5e307');
  await field('center').press('Tab');
  await ready();
  const read = (target = page) => target.evaluate(() => {
    const tab = Main.session.getActiveTab();
    const svg = document.querySelector('#heatmapPage:not([hidden]) #heatmapSvg');
    return {
      data: tab.payload.data,
      style: tab.payload.config.colors,
      domain: Components.heatmap.__getState().lastResolvedValueScale,
      fills: Array.from(svg.querySelectorAll('[data-heatmap-value-cell="1"]'), node => node.getAttribute('fill')).sort(),
      stops: Array.from(svg.querySelectorAll('stop[data-quantitative-ramp]'), node => [node.getAttribute('offset'), node.getAttribute('stop-color')]),
      labels: Array.from(svg.querySelectorAll('.heatmap-color-scale text'), node => window.Shared.chartStyle.readMathText(node)),
      richRuns: Array.from(svg.querySelectorAll('.heatmap-color-scale text tspan[data-math-script="super"]'), node => node.textContent)
    };
  });
  const initial = await read();
  expect(initial.style.scale).toEqual({ mode: 'centered', center: 5e307, min: null, max: null });
  expect(initial.domain.domainMin).toBe(0);
  expect(initial.domain.domainMax).toBe(1e308);
  await page.evaluate(() => Components.heatmap.__getState().hot.setDataAtCell(1, 1, -1e308, 'edit'));
  await page.waitForFunction(() => Components.heatmap.__getState().lastResolvedValueScale?.autoMin === -1e308);
  await ready();
  const changed = await read();
  expect(changed.style).toEqual(initial.style);
  expect(changed.domain.domainMin).toBe(-1e308);
  expect(changed.domain.domainMax).toBe(Number.MAX_VALUE);
  expect(changed.fills).toHaveLength(4);
  expect(changed.fills).toContain('rgb(13,8,135)');
  expect(changed.fills.every(fill => /^rgb\(\d+,\d+,\d+\)$/.test(fill))).toBe(true);
  expect(changed.stops[0]).toEqual(['0%', 'rgb(13,8,135)']);
  expect(changed.stops.at(-1)[0]).toBe('100%');
  expect(changed.stops.at(-1)[1]).not.toBe('rgb(240,249,33)');
  expect(changed.labels).toContain('5×10³⁰⁷');
  expect(changed.richRuns).toContain('307');
  expect(changed.labels.every(label => !/NaN|Infinity/.test(label))).toBe(true);
  expect(await page.evaluate(() => Shared.undoManager.undo({ tabId: Main.session.getActiveTab().id }))).toBe(true);
  await ready();
  expect(await read()).toEqual(initial);
  expect(await page.evaluate(() => Shared.undoManager.redo({ tabId: Main.session.getActiveTab().id }))).toBe(true);
  await ready();
  expect(await read()).toEqual(changed);
  await page.screenshot({ path: testInfo.outputPath('extreme-centered.png') });
  const inspectEditor = target => target.evaluate(() => {
    const tab = Main.session.getActiveTab();
    const owner = Components.heatmap.__testHooks.getSession(tab.id);
    const hot = owner.managers.hot;
    const summarize = rows => ({
      count: rows.length, widths: rows.map(row => row.length),
      populated: rows.filter(row => row.some(value => value != null && value !== ''))
    });
    return {
      gridRows: hot.countRows(), gridCols: hot.countCols(),
      grid: summarize(hot.getData()),
      canonical: summarize(tab.payload.data),
      captured: summarize(Components.heatmap.getPayload({ tab, tabId: tab.id }).data),
      ownerScale: owner.cache.renderRuntime.lastResolvedValueScale,
      storedTableUi: tab.uiState?.component?.table || null,
      capturedTableUi: Shared.hot.captureHotUiState(hot)
    };
  });
  const editorBefore = await inspectEditor(page);
  // Keep the original cold-reopen assertions. Independently compare the
  // next real table mutation in spare capacity and its owner history,
  // without modifying the original session before archive construction.
  const subsequentEdits = [];
  const editSpareColumn = async target => {
    const before = await read(target);
    const beforeEditor = await inspectEditor(target);
    await target.evaluate(() => Components.heatmap.__getState().hot.setDataAtCell([
      [0, 3, 'C'], [1, 3, 2], [2, 3, 3]
    ], 'edit'));
    await expect.poll(() => target.evaluate(() => Main.session.getActiveTab().payload.data[2]?.[3])).toBe(3);
    await ready(target);
    const edited = await read(target);
    const editedEditor = await inspectEditor(target);
    expect.soft(await target.evaluate(() => Shared.undoManager.undo({ tabId: Main.session.getActiveTab().id }))).toBe(true);
    await ready(target);
    const undone = await read(target);
    const undoneEditor = await inspectEditor(target);
    expect.soft(undone).toEqual(before);
    expect.soft(undoneEditor.grid).toEqual(beforeEditor.grid);
    expect.soft(await target.evaluate(() => Shared.undoManager.redo({ tabId: Main.session.getActiveTab().id }))).toBe(true);
    await ready(target);
    const redone = await read(target);
    expect.soft(redone).toEqual(edited);
    return { before, edited, undone, redone, beforeEditor, editedEditor, undoneEditor };
  };
  for (const [payloadMode, stored, includeRenderCache] of [
    ['full', 'full', true], ['lite', 'lite', true], ['adaptive', 'full', false]
  ]) {
    const archive = await buildWorkspaceArchive(page, {
      scope: 'workspace', snapshotKind: 'document-snapshot', compression: 'STORE',
      payloadMode, includeRenderCacheInSnapshot: includeRenderCache
    });
    const archiveDocument = await parseWorkspaceArchive(page, archive.base64);
    const parsed = summarizeArchiveMetadata(archiveDocument);
    const archiveOwner = archiveDocument.session.tabs.find(tab => tab.type === 'heatmap');
    const owners = parsed.tabs.filter(tab => tab.type === 'heatmap');
    expect(owners).toHaveLength(1);
    expect(owners[0].payloadMode).toBe(stored);
    expect(owners[0].hasRenderCache).toBe(includeRenderCache);
    const fresh = await browser.newContext({ baseURL, viewport });
    try {
      const reopened = await fresh.newPage();
      const reopenedIssues = registerIssueCollectors(reopened);
      await installLocalCdnOverrides(reopened);
      await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened, Buffer.from(archive.base64, 'base64'), {
        reload: false, componentType: 'heatmap'
      });
      await waitForDocumentOpenComplete(reopened);
      await ready(reopened);
      const reopenedScene = await read(reopened);
      const editorAfter = await inspectEditor(reopened);
      const audit = {
        before: editorBefore, after: editorAfter,
        archiveTableUi: archiveOwner?.uiState?.component?.table || null
      };
      const auditPath = testInfo.outputPath('editor-shape-' + payloadMode + '.json');
      require('node:fs').writeFileSync(auditPath, JSON.stringify(audit, null, 2));
      await testInfo.attach('editor-shape-' + payloadMode, {
        path: auditPath, contentType: 'application/json'
      });
      // Keep the original strict witness. Report runtime scale separately
      // from source matrix shape so neither failure can mask the other.
      expect.soft(reopenedScene.domain).toEqual(changed.domain);
      expect.soft(editorAfter.ownerScale).toEqual(editorBefore.ownerScale);
      expect.soft(editorAfter.grid).toEqual(editorBefore.grid);
      expect.soft(reopenedScene).toEqual(changed);
      subsequentEdits.push({ payloadMode, outcome: await editSpareColumn(reopened) });
      expect(reopenedIssues.critical).toEqual([]);
    } finally {
      await fresh.close();
    }
  }
  const originalEdit = await editSpareColumn(page);
  for (const { payloadMode, outcome } of subsequentEdits) {
    const auditPath = testInfo.outputPath('next-edit-' + payloadMode + '.json');
    require('node:fs').writeFileSync(auditPath, JSON.stringify({ originalEdit, reopened: outcome }, null, 2));
    await testInfo.attach('next-edit-' + payloadMode, { path: auditPath, contentType: 'application/json' });
    expect.soft(outcome.edited).toEqual(originalEdit.edited);
    expect.soft(outcome.editedEditor.grid).toEqual(originalEdit.editedEditor.grid);
    expect.soft(outcome.redone).toEqual(originalEdit.redone);
  }
  expect(issues.critical).toEqual([]);
});
