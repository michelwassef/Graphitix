const { test, expect } = require('@playwright/test');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const read = file => readFileSync(path.join(root, file), 'utf8');

async function loadProbe(page) {
  await page.setViewportSize({ width: 1250, height: 900 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setContent('<body></body>');
  for (const file of ['libs/ag-grid-community/ag-grid.css', 'libs/ag-grid-community/ag-theme-balham.css', 'css/style.css']) {
    await page.addStyleTag({ content: read(file) });
  }
  for (const file of ['libs/ag-grid-community/ag-grid-community.min.noStyle.js', 'js/shared/editableCombobox.js',
    'js/shared/hotFilterModel.js', 'js/shared/dataViewPersistence.js', 'js/shared/hotUiStateAdapter.js',
    'js/shared/agGridAdapter.js', 'js/shared/undo.js', 'js/shared/hot.js', 'e2e/aggrid/fixtures/atomic-column-groups.js']) {
    await page.addScriptTag({ content: read(file) });
  }
  return errors;
}

test('real Community grid protects atomic role blocks, metadata and independent histories', async ({ page }) => {
  const errors = await loadProbe(page);
  expect(await page.evaluate(() => window.atomicColumnGroupsProbe.exercise())).toEqual({
    permutations: 40320, admitted: 2, mountedOwners: 3, historyEntries: 1
  });
  const anchor = page.locator('#atomic-b .ag-header-cell[col-id="c2"] .hot-col-drag-handle');
  const target = page.locator('#atomic-b .ag-header-cell[col-id="c7"]');
  const from = await anchor.boundingBox();
  const to = await target.boundingBox();
  expect(from).not.toBeNull();
  expect(to).not.toBeNull();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width * 0.85, to.y + to.height / 2, { steps: 15 });
  // Wait for the real requestAnimationFrame-driven preview before mouseup.
  await expect.poll(() => page.evaluate(() => window.atomicColumnGroupsProbe.tables.get('atomic-b').hot.gridApi
    .getColumnState().filter(c => /^c\d+$/.test(c.colId)).slice(2, 5).map(c => c.colId))).toEqual(['c5','c6','c7']);
  await page.mouse.up();
  const row = () => page.evaluate(() => window.atomicColumnGroupsProbe.tables.get('atomic-b').hot.getSourceData()[1].slice(0, 8));
  await expect.poll(row).toEqual(['A',0,14,3,8,10,2,6]);
  await page.locator('#atomic-b .ag-header-cell[col-id="c3"]').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Move column group right', exact: true }).click();
  await expect.poll(row).toEqual(['A',0,10,2,6,14,3,8]);
  expect(await page.evaluate(() => Shared.undoManager.getTabHistoryInfo({ tabId: 'atomic-b' }).stackLength)).toBe(2);
  expect(await page.evaluate(() => window.atomicColumnGroupsProbe.exerciseOwnerPublication())).toBe(3);
  await page.locator('#owner-a .ag-header-cell[col-id="c2"] .hot-header-action').click();
  await page.locator('.ag-hot-filter-menu__sort-button').first().click();
  expect(await page.evaluate(() => window.ownerPublicationTrace.at(-1))).toEqual({
    id: 'owner-a', reason: 'table-sort-changed', sort: [{ colId: 'c2', sort: 'asc' }]
  });
  expect(errors).toEqual([]);
});

// Production session and linked store, without mounted component controllers.
test('linked source axis identities follow real grid edits and sibling history', async ({ page }) => {
  const errors = await loadProbe(page);
  for (const file of ['js/shared/linkedDatasets.js', 'js/main/session.js']) {
    await page.addScriptTag({ content: read(file) });
  }
  expect(await page.evaluate(() => window.atomicColumnGroupsProbe.exerciseLinkedSourceAxes())).toEqual({
    sourceRevision: 7, sourceColumns: [1, 0, 2, 3], sourceRows: [0, 1, 2], independentGrid: true
  });
  expect(errors).toEqual([]);
});
