const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { registerIssueCollectors } = require('../helpers/diagnostics');

async function startBoxFormulaEditing(page, rowIndex) {
  const editorInput = page.locator('#hot input.ag-text-field-input').first();
  await expect.poll(async () => {
    if (!await editorInput.isVisible().catch(() => false)) {
      await page.evaluate(displayedRow => {
        const box = window.Components?.box;
        const state = box?.__getState?.();
        const hot = state?.ensureHotForActiveTab?.() || state?.hot;
        hot?.gridApi?.startEditingCell?.({ rowIndex: displayedRow, colKey: 'c4' });
      }, rowIndex);
    }
    return await editorInput.isVisible().catch(() => false);
  }, { timeout: 15_000, intervals: [200, 400, 800] }).toBe(true);
  return editorInput;
}

test('box formula references highlight correct cells and resolve on first enter', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);

  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible();
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });

  await page.waitForFunction(() => {
    const box = window.Components?.box;
    if (!box || typeof box.__getState !== 'function') {
      return false;
    }
    const state = box.__getState();
    const hot = state?.ensureHotForActiveTab?.() || state?.hot;
    return !!(hot && typeof hot.setDataAtCell === 'function');
  });

  const target = await page.evaluate(() => {
    const box = window.Components.box;
    const state = box.__getState();
    const hot = state.ensureHotForActiveTab?.() || state.hot;
    let visualRow = 0;
    if (typeof hot.toPhysicalRow === 'function') {
      for (let candidate = 0; candidate < 40; candidate += 1) {
        if (hot.toPhysicalRow(candidate) === 1) {
          visualRow = candidate;
          break;
        }
      }
    }
    hot.setDataAtCell([
      [visualRow, 0, '1'],
      [visualRow, 1, ''],
      [visualRow, 2, '3'],
      [visualRow, 3, '4'],
      [visualRow, 4, '']
    ], 'e2e-seed');
    const bodyRow = visualRow - (Number(hot.getSettings?.().fixedRowsTop) || 0);
    hot.gridApi?.startEditingCell?.({ rowIndex: bodyRow, colKey: 'c4' });
    return { visualRow, bodyRow };
  });

  const editorInput = page.locator('#hot input.ag-text-field-input').first();
  await expect(editorInput).toBeVisible();
  await page.keyboard.type('=', { delay: 20 });
  const cellA = page.locator(`#hot .ag-center-cols-container .ag-row[row-index="${target.bodyRow}"] .ag-cell[col-id="c0"]`).first();
  const cellB = page.locator(`#hot .ag-center-cols-container .ag-row[row-index="${target.bodyRow}"] .ag-cell[col-id="c1"]`).first();
  await cellA.click({ force: true });
  await page.keyboard.type('+', { delay: 20 });
  await cellB.click({ force: true });

  const typedFormula = await editorInput.inputValue();
  expect(typedFormula.toUpperCase()).toBe('=A1+B1');

  await expect.poll(async () => {
    return await page.evaluate((rowIndex) => {
      if (!document.querySelector(`#hot .ag-row[row-index="${rowIndex}"]`)) {
        return false;
      }
      const bOutline = document.querySelector('#hot .hot-formula-ref-outline[data-row="1"][data-col="1"]');
      const cOutline = document.querySelector('#hot .hot-formula-ref-outline[data-row="1"][data-col="2"]');
      return !!bOutline && !cOutline;
    }, target.bodyRow);
  }, {
    timeout: 10_000,
    intervals: [200, 400, 800]
  }).toBe(true);

  const classSnapshot = await page.evaluate((rowIndex) => {
    const row = document.querySelector(`#hot .ag-row[row-index="${rowIndex}"]`);
    if (!row) {
      return null;
    }
    const hasOutline = (targetRowIndex, targetColIndex) => {
      return !!document.querySelector(`#hot .hot-formula-ref-outline[data-row="${targetRowIndex}"][data-col="${targetColIndex}"]`);
    };
    return {
      aHasRef1: hasOutline(1, 0),
      bHasRef2: hasOutline(1, 1),
      cHasRef2: hasOutline(1, 2)
    };
  }, target.bodyRow);

  expect(classSnapshot).toBeTruthy();
  expect(classSnapshot.aHasRef1).toBe(true);
  expect(classSnapshot.bHasRef2).toBe(true);
  expect(classSnapshot.cHasRef2).toBe(false);

  const referenceStroke = await page.evaluate(() => {
    const outline = document.querySelector('#hot .hot-formula-ref-outline');
    if (!outline) return null;
    const style = getComputedStyle(outline);
    const greenEdge = document.querySelector('#hot .hot-selection-outline-edge');
    return { radius: style.borderTopLeftRadius, width: style.borderTopWidth,
      selectionWidth: greenEdge?.getBoundingClientRect().height || 0,
      expectedWidth: `${Math.max(1, Math.round(window.devicePixelRatio)) / window.devicePixelRatio}px` };
  });
  expect(referenceStroke?.radius).toBe('0px');
  expect(referenceStroke?.width).toBe(referenceStroke?.expectedWidth);
  expect(referenceStroke?.selectionWidth).toBeGreaterThan(0);
  expect(parseFloat(referenceStroke.width)).toBe(referenceStroke.selectionWidth);

  const nativeAnchor = await page.evaluate(() => {
    const root = document.querySelector('#hot');
    const outline = root?.querySelector('.hot-formula-ref-outline[data-row="1"][data-col="1"]');
    const outlineRect = outline?.getBoundingClientRect();
    const cell = Array.from(root?.querySelectorAll('.ag-row .ag-cell[col-id="c1"]') || []).find(candidate => {
      const rect = candidate.getBoundingClientRect();
      return outlineRect && Math.abs(outlineRect.left - rect.left - 1) < 0.5
        && Math.abs(outlineRect.top - rect.top - 1) < 0.5;
    });
    const viewportX = root?.querySelector('.ag-center-cols-viewport');
    const viewportY = root?.querySelector('.ag-body-viewport');
    if (!outline || !cell || !viewportX || !viewportY) return null;
    const measure = () => {
      const outlineRect = outline.getBoundingClientRect();
      const cellRect = cell.getBoundingClientRect();
      return { left: outlineRect.left - cellRect.left, top: outlineRect.top - cellRect.top };
    };
    const before = measure();
    const pane = cell.closest('.ag-row')?.parentElement;
    const layer = outline.parentElement;
    const maxX = Math.max(0, viewportX.scrollWidth - viewportX.clientWidth);
    const maxY = Math.max(0, viewportY.scrollHeight - viewportY.clientHeight);
    const previousX = viewportX.scrollLeft;
    const previousY = viewportY.scrollTop;
    viewportX.scrollLeft = Math.min(maxX, previousX + 16);
    viewportY.scrollTop = Math.min(maxY, previousY + 16);
    return {
      native: layer?.classList.contains('hot-grid-selection-layer') && layer.parentElement === pane,
      detachedOverlayExists: !!root.querySelector('.hot-formula-ref-overlay'),
      horizontalScrollChanged: viewportX.scrollLeft > previousX,
      verticalScrollChanged: viewportY.scrollTop > previousY,
      before,
      after: measure()
    };
  });
  expect(nativeAnchor?.native).toBe(true);
  expect(nativeAnchor?.detachedOverlayExists).toBe(false);
  expect(nativeAnchor?.horizontalScrollChanged).toBe(true);
  expect(nativeAnchor?.verticalScrollChanged).toBe(true);
  expect(nativeAnchor?.after.left).toBeCloseTo(nativeAnchor.before.left, 1);
  expect(nativeAnchor?.after.top).toBeCloseTo(nativeAnchor.before.top, 1);
  await page.locator('#hot').screenshot({ path: testInfo.outputPath('formula-reference-outline.png') });

  await editorInput.press('Enter');

  await expect.poll(async () => {
    return await page.evaluate((rowIndex) => {
      const box = window.Components?.box;
      const state = box?.__getState?.();
      const hot = state?.ensureHotForActiveTab?.() || state?.hot;
      const api = hot?.gridApi;
      if (!api || typeof api.getDisplayedRowAtIndex !== 'function' || typeof api.getValue !== 'function') {
        return '';
      }
      const node = api.getDisplayedRowAtIndex(rowIndex);
      if (!node) {
        return '';
      }
      const value = api.getValue('c4', node);
      return value == null ? '' : String(value).trim();
    }, target.bodyRow);
  }, {
    timeout: 15_000,
    intervals: [200, 400, 800]
  }).toBe('1');

  const remainingHighlights = await page.evaluate(() => {
    return document.querySelectorAll('#hot .hot-formula-ref-outline').length;
  });
  expect(remainingHighlights).toBe(0);

  expect(issues.critical).toEqual([]);
});

test('box click-to-reference remains column-accurate across repeated edits', async ({ page }) => {
  test.setTimeout(180_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);

  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible();
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });

  await page.waitForFunction(() => {
    const box = window.Components?.box;
    if (!box || typeof box.__getState !== 'function') {
      return false;
    }
    const state = box.__getState();
    const hot = state?.ensureHotForActiveTab?.() || state?.hot;
    return !!(hot && hot.gridApi && typeof hot.setDataAtCell === 'function');
  });

  const target = await page.evaluate(() => {
    const box = window.Components.box;
    const state = box.__getState();
    const hot = state.ensureHotForActiveTab?.() || state.hot;
    let visualRow = 0;
    if (typeof hot.toPhysicalRow === 'function') {
      for (let candidate = 0; candidate < 40; candidate += 1) {
        if (hot.toPhysicalRow(candidate) === 1) {
          visualRow = candidate;
          break;
        }
      }
    }
    hot.setDataAtCell([
      [visualRow, 0, '1'],
      [visualRow, 1, '2'],
      [visualRow, 2, '3'],
      [visualRow, 3, '4'],
      [visualRow, 4, '']
    ], 'e2e-seed-repeat');
    return {
      visualRow,
      bodyRow: visualRow - (Number(hot.getSettings?.().fixedRowsTop) || 0)
    };
  });

  const cellA = page.locator(`#hot .ag-center-cols-container .ag-row[row-index="${target.bodyRow}"] .ag-cell[col-id="c0"]`).first();
  const cellB = page.locator(`#hot .ag-center-cols-container .ag-row[row-index="${target.bodyRow}"] .ag-cell[col-id="c1"]`).first();
  const editorInput = page.locator('#hot input.ag-text-field-input').first();

  for (let i = 0; i < 8; i += 1) {
    await page.evaluate(({ visualRow, bodyRow, iteration }) => {
      const box = window.Components.box;
      const state = box.__getState();
      const hot = state.ensureHotForActiveTab?.() || state.hot;
      hot.setDataAtCell([[visualRow, 4, '']], `e2e-repeat-reset-${iteration}`);
      hot.gridApi?.startEditingCell?.({ rowIndex: bodyRow, colKey: 'c4' });
    }, { visualRow: target.visualRow, bodyRow: target.bodyRow, iteration: i });

    await expect(editorInput).toBeVisible();
    await page.keyboard.type('=', { delay: 10 });
    await cellA.click({ force: true });
    await page.keyboard.type('+', { delay: 10 });
    await cellB.click({ force: true });

    const typedFormula = await editorInput.inputValue();
    expect(typedFormula.toUpperCase()).toBe('=A1+B1');

    await editorInput.press('Escape');
  }

  expect(issues.critical).toEqual([]);
});

test('box formula reference highlighting follows displayed row coordinates after sort', async ({ page }) => {
  test.setTimeout(180_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);

  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible();
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });

  await page.waitForFunction(() => {
    const box = window.Components?.box;
    if (!box || typeof box.__getState !== 'function') {
      return false;
    }
    const state = box.__getState();
    const hot = state?.ensureHotForActiveTab?.() || state?.hot;
    return !!(hot && hot.gridApi && typeof hot.loadData === 'function');
  });

  await page.evaluate(() => {
    const box = window.Components.box;
    const state = box.__getState();
    const hot = state.ensureHotForActiveTab?.() || state.hot;
    hot.loadData([
      ['Group 1', 'Sort Key', 'Group 3', 'Group 4', 'Formula'],
      ['P1', '30', '', '', ''],
      ['P2', '10', '', '', ''],
      ['P3', '20', '', '', ''],
      ['', '', '', '', ''],
      ['', '', '', '', '']
    ], {
      source: 'e2e-sort-ref-load',
      recordUndo: false
    });
  });

  const sortIndicator = page.locator('#hot .ag-header-cell[col-id="c1"] .hot-filter-indicator').first();
  await expect(sortIndicator).toBeVisible();
  await expect.poll(() => sortIndicator.evaluate(button => {
    const arrow = getComputedStyle(button, '::before');
    return arrow.content === '""' && parseFloat(arrow.borderTopWidth) > 0;
  })).toBe(true);
  await sortIndicator.click();
  await page.getByRole('button', { name: 'Sort smallest to largest' }).click();

  await expect.poll(async () => {
    return await page.evaluate(() => {
      const indicator = document.querySelector('#hot .ag-header-cell[col-id="c1"] .hot-filter-indicator');
      return !!indicator && indicator.classList.contains('is-sorted-asc');
    });
  }, {
    timeout: 10_000,
    intervals: [200, 400, 800]
  }).toBe(true);

  const p1DisplayRow = await page.evaluate(() => {
    const box = window.Components?.box;
    const state = box?.__getState?.();
    const hot = state?.ensureHotForActiveTab?.() || state?.hot;
    const api = hot?.gridApi;
    if (!api || typeof api.getDisplayedRowCount !== 'function' || typeof api.getDisplayedRowAtIndex !== 'function' || typeof api.getValue !== 'function') {
      return null;
    }
    const total = api.getDisplayedRowCount();
    for (let idx = 0; idx < total; idx += 1) {
      const node = api.getDisplayedRowAtIndex(idx);
      if (!node) {
        continue;
      }
      const value = String(api.getValue('c0', node) ?? '').trim();
      if (value === 'P1') {
        return Number(node.rowIndex);
      }
    }
    return null;
  });
  expect(Number.isInteger(p1DisplayRow)).toBe(true);

  const editorInput = await startBoxFormulaEditing(page, p1DisplayRow);
  await editorInput.fill('=');

  const refCell = page.locator(`#hot .ag-center-cols-container .ag-row[row-index="${p1DisplayRow}"] .ag-cell[col-id="c0"]`).first();
  await refCell.click({ force: true });

  const p1VisualRow = p1DisplayRow + 1;
  await expect(editorInput).toHaveValue(`=A${p1VisualRow}`);

  await expect.poll(async () => {
    return await page.evaluate((rowIndex) => {
      return !!document.querySelector(`#hot .hot-formula-ref-outline[data-row="${rowIndex}"][data-col="0"]`);
    }, p1VisualRow);
  }, {
    timeout: 10_000,
    intervals: [200, 400, 800]
  }).toBe(true);

  expect(issues.critical).toEqual([]);
});

test('box formula drag range selection inserts A1:A10 and evaluates AVERAGE', async ({ page }) => {
  test.setTimeout(180_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);

  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible();
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });

  await page.waitForFunction(() => {
    const box = window.Components?.box;
    if (!box || typeof box.__getState !== 'function') {
      return false;
    }
    const state = box.__getState();
    const hot = state?.ensureHotForActiveTab?.() || state?.hot;
    return !!(hot && hot.gridApi && typeof hot.setDataAtCell === 'function');
  });

  const rangeInfo = await page.evaluate(() => {
    const box = window.Components.box;
    const state = box.__getState();
    const hot = state.ensureHotForActiveTab?.() || state.hot;
    let startRow = 0;
    if (typeof hot.toPhysicalRow === 'function') {
      for (let candidate = 0; candidate < 80; candidate += 1) {
        if (hot.toPhysicalRow(candidate) === 1) {
          startRow = candidate;
          break;
        }
      }
    }
    const endRow = startRow + 9;
    const updates = [];
    for (let i = 0; i < 10; i += 1) {
      updates.push([startRow + i, 0, String(i + 1)]);
    }
    updates.push([startRow, 4, '']);
    hot.setDataAtCell(updates, 'e2e-drag-range-seed');
    const pinnedRows = Number(hot.getSettings?.().fixedRowsTop) || 0;
    hot.gridApi?.startEditingCell?.({ rowIndex: startRow - pinnedRows, colKey: 'c4' });
    return {
      startRow,
      endRow,
      startBodyRow: startRow - pinnedRows,
      endBodyRow: endRow - pinnedRows
    };
  });

  const editorInput = page.locator('#hot input.ag-text-field-input').first();
  await expect(editorInput).toBeVisible();
  await editorInput.fill('=AVERAGE(');

  const startCell = page.locator(`#hot .ag-center-cols-container .ag-row[row-index="${rangeInfo.startBodyRow}"] .ag-cell[col-id="c0"]`).first();
  const endCell = page.locator(`#hot .ag-center-cols-container .ag-row[row-index="${rangeInfo.endBodyRow}"] .ag-cell[col-id="c0"]`).first();
  await startCell.scrollIntoViewIfNeeded();
  await endCell.scrollIntoViewIfNeeded();

  const startBox = await startCell.boundingBox();
  const endBox = await endCell.boundingBox();
  if (!startBox || !endBox) {
    throw new Error('Unable to resolve bounding boxes for range drag test');
  }

  await page.mouse.move(startBox.x + startBox.width / 2, startBox.y + startBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(endBox.x + endBox.width / 2, endBox.y + endBox.height / 2, { steps: 14 });
  await page.mouse.up();

  await expect(editorInput).toHaveValue('=AVERAGE(A1:A10');

  await expect.poll(async () => {
    return await page.evaluate(() => {
      const startOutline = document.querySelector('#hot .hot-formula-ref-outline[data-row="1"][data-col="0"]');
      const endOutline = document.querySelector('#hot .hot-formula-ref-outline[data-row="10"][data-col="0"]');
      return !!startOutline && !!endOutline;
    });
  }, {
    timeout: 10_000,
    intervals: [200, 400, 800]
  }).toBe(true);

  await page.keyboard.press('Enter');

  await expect.poll(async () => {
    return await page.evaluate((rowIndex) => {
      const box = window.Components?.box;
      const state = box?.__getState?.();
      const hot = state?.ensureHotForActiveTab?.() || state?.hot;
      const api = hot?.gridApi;
      if (!api || typeof api.getDisplayedRowAtIndex !== 'function' || typeof api.getValue !== 'function') {
        return null;
      }
      const node = api.getDisplayedRowAtIndex(rowIndex);
      if (!node) {
        return null;
      }
      const value = api.getValue('c4', node);
      const numeric = Number(value);
      return Number.isFinite(numeric) ? numeric : null;
    }, rangeInfo.startBodyRow);
  }, {
    timeout: 15_000,
    intervals: [200, 400, 800]
  }).toBe(5.5);

  await expect.poll(async () => {
    return await page.evaluate((rowIndex) => {
      const box = window.Components?.box;
      const state = box?.__getState?.();
      const hot = state?.ensureHotForActiveTab?.() || state?.hot;
      if(!hot || typeof hot.getDataAtCell !== 'function'){
        return '';
      }
      const raw = hot.getDataAtCell(rowIndex, 4);
      return raw == null ? '' : String(raw);
    }, rangeInfo.startRow);
  }, {
    timeout: 10_000,
    intervals: [200, 400, 800]
  }).toBe('=AVERAGE(A1:A10)');

  expect(issues.critical).toEqual([]);
});

test('box formula reference outlines stay clipped under pinned/header overlays while scrolling', async ({ page }) => {
  test.setTimeout(180_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);

  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible();
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });

  await page.waitForFunction(() => {
    const box = window.Components?.box;
    if (!box || typeof box.__getState !== 'function') {
      return false;
    }
    const state = box.__getState();
    const hot = state?.ensureHotForActiveTab?.() || state?.hot;
    return !!(hot && hot.gridApi && typeof hot.setDataAtCell === 'function');
  });

  await page.evaluate(() => {
    const box = window.Components.box;
    const state = box.__getState();
    const hot = state.ensureHotForActiveTab?.() || state.hot;
    const updates = [];
    for (let row = 1; row <= 24; row += 1) {
      updates.push([row, 1, String(100 + row)]);
      updates.push([row, 2, String(200 + row)]);
      updates.push([row, 4, '']);
    }
    hot.setDataAtCell(updates, 'e2e-formula-clip-seed');
    hot.gridApi?.startEditingCell?.({ rowIndex: 0, colKey: 'c4' });
  });

  const editorInput = page.locator('#hot input.ag-text-field-input').first();
  await expect(editorInput).toBeVisible();
  await editorInput.fill('=B2+C2');

  await expect.poll(async () => {
    return await page.evaluate(() => document.querySelectorAll('#hot .hot-formula-ref-outline').length);
  }, {
    timeout: 10_000,
    intervals: [200, 400, 800]
  }).toBeGreaterThan(0);

  const scrollTargets = await page.evaluate(() => {
    const bodyViewport = document.querySelector('#hot .ag-body-viewport');
    const centerViewport = document.querySelector('#hot .ag-center-cols-viewport');
    const firstOutline = document.querySelector('#hot .hot-formula-ref-outline');
    const firstRect = firstOutline?.getBoundingClientRect?.() || null;
    const rowHeader = document.querySelector('#hot .ag-pinned-left-cols-viewport, #hot .ag-pinned-left-header-viewport, #hot .ag-pinned-left-header');
    const rowHeaderRect = rowHeader?.getBoundingClientRect?.() || null;
    const headerRect = document.querySelector('#hot .ag-header, #hot .ag-header-viewport')?.getBoundingClientRect?.() || null;
    const floatingTopRect = document.querySelector('#hot .ag-floating-top, #hot .ag-pinned-top, #hot .ag-floating-top-viewport, #hot .ag-pinned-top-viewport')?.getBoundingClientRect?.() || null;
    const stickyRect = document.querySelector('#hot .ag-row.hot-sticky-row')?.getBoundingClientRect?.() || null;
    const topOcclusion = Math.max(
      Number(headerRect?.bottom || 0),
      Number(floatingTopRect?.bottom || 0),
      Number(stickyRect?.bottom || 0)
    );
    const leftOcclusion = Number(rowHeaderRect?.right || 0);
    if (!bodyViewport || !centerViewport || !firstRect || topOcclusion <= 0 || leftOcclusion <= 0) {
      return null;
    }
    const horizontalShift = Math.max(0, Math.ceil(firstRect.left - (leftOcclusion + 6)));
    const verticalShift = Math.max(0, Math.ceil(firstRect.top - (topOcclusion + 6)));
    return {
      left: horizontalShift,
      top: verticalShift
    };
  });
  expect(scrollTargets).toBeTruthy();

  await page.evaluate(({ left, top }) => {
    const bodyViewport = document.querySelector('#hot .ag-body-viewport');
    const centerViewport = document.querySelector('#hot .ag-center-cols-viewport');
    if (bodyViewport) {
      bodyViewport.scrollLeft = left;
      bodyViewport.scrollTop = top;
    }
    if (centerViewport) {
      centerViewport.scrollLeft = left;
      centerViewport.scrollTop = top;
    }
  }, scrollTargets);

  await expect.poll(async () => {
    return await page.evaluate(() => {
      const outlines = Array.from(document.querySelectorAll('#hot .hot-formula-ref-outline'));
      if (!outlines.length) {
        return false;
      }
      const rowHeader = document.querySelector('#hot .ag-pinned-left-cols-viewport, #hot .ag-pinned-left-header-viewport, #hot .ag-pinned-left-header');
      const rowHeaderRect = rowHeader?.getBoundingClientRect?.() || null;
      const headerRect = document.querySelector('#hot .ag-header, #hot .ag-header-viewport')?.getBoundingClientRect?.() || null;
      const floatingTopRect = document.querySelector('#hot .ag-floating-top, #hot .ag-pinned-top, #hot .ag-floating-top-viewport, #hot .ag-pinned-top-viewport')?.getBoundingClientRect?.() || null;
      const stickyRect = document.querySelector('#hot .ag-row.hot-sticky-row')?.getBoundingClientRect?.() || null;
      const topOcclusion = Math.max(
        Number(headerRect?.bottom || 0),
        Number(floatingTopRect?.bottom || 0),
        Number(stickyRect?.bottom || 0)
      );
      const leftOcclusion = Number(rowHeaderRect?.right || 0);
      if (topOcclusion <= 0 || leftOcclusion <= 0) {
        return false;
      }
      return outlines.every((outline) => {
        const rect = outline.getBoundingClientRect();
        return rect.top >= (topOcclusion - 1) && rect.left >= (leftOcclusion - 1);
      });
    });
  }, {
    timeout: 15_000,
    intervals: [250, 500, 1000]
  }).toBe(true);

  expect(issues.critical).toEqual([]);
});

test('box keeps raw formula after edit session is interrupted by vertical scroll', async ({ page }) => {
  test.setTimeout(180_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);

  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible();
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });

  await page.waitForFunction(() => {
    const box = window.Components?.box;
    if (!box || typeof box.__getState !== 'function') {
      return false;
    }
    const state = box.__getState();
    const hot = state?.ensureHotForActiveTab?.() || state?.hot;
    return !!(hot && hot.gridApi && typeof hot.setDataAtCell === 'function');
  });

  await page.evaluate(() => {
    const box = window.Components.box;
    const state = box.__getState();
    const hot = state.ensureHotForActiveTab?.() || state.hot;
    const updates = [];
    for (let row = 1; row <= 24; row += 1) {
      updates.push([row, 1, String(10 + row)]);
      updates.push([row, 2, String(20 + row)]);
    }
    updates.push([1, 3, '=B1+C1']);
    hot.setDataAtCell(updates, 'e2e-scroll-interrupt-seed');
  });

  const formulaCell = page.locator('#hot .ag-center-cols-container .ag-row[row-index="0"] .ag-cell[col-id="c3"]').first();
  await formulaCell.dblclick();
  const editorInput = page.locator('#hot input.ag-text-field-input').first();
  await expect(editorInput).toBeVisible();
  await expect(editorInput).toHaveValue('=B1+C1');

  await page.evaluate(() => {
    const bodyViewport = document.querySelector('#hot .ag-body-viewport');
    const centerViewport = document.querySelector('#hot .ag-center-cols-viewport');
    if (bodyViewport) {
      bodyViewport.scrollTop = 260;
      bodyViewport.dispatchEvent(new Event('scroll', { bubbles: true }));
    }
    if (centerViewport) {
      centerViewport.scrollTop = 260;
      centerViewport.dispatchEvent(new Event('scroll', { bubbles: true }));
    }
  });
  await page.evaluate(() => {
    const bodyViewport = document.querySelector('#hot .ag-body-viewport');
    const centerViewport = document.querySelector('#hot .ag-center-cols-viewport');
    if (bodyViewport) {
      bodyViewport.scrollTop = 0;
      bodyViewport.dispatchEvent(new Event('scroll', { bubbles: true }));
    }
    if (centerViewport) {
      centerViewport.scrollTop = 0;
      centerViewport.dispatchEvent(new Event('scroll', { bubbles: true }));
    }
  });

  await expect(formulaCell).toBeVisible({ timeout: 10_000 });

  await formulaCell.click({ force: true });
  await page.keyboard.press('Enter');
  await expect(editorInput).toBeHidden({ timeout: 10_000 });
  await formulaCell.dblclick();
  await expect(editorInput).toBeVisible();
  await expect(editorInput).toHaveValue('=B1+C1');

  await expect.poll(async () => {
    return await page.evaluate(() => {
      const box = window.Components?.box;
      const state = box?.__getState?.();
      const hot = state?.ensureHotForActiveTab?.() || state?.hot;
      if (!hot || typeof hot.getDataAtCell !== 'function') {
        return null;
      }
      return hot.getDataAtCell(1, 3);
    });
  }, {
    timeout: 10_000,
    intervals: [200, 400, 800]
  }).toBe('=B1+C1');

  expect(issues.critical).toEqual([]);
});
