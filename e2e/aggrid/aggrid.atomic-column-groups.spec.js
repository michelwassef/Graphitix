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

// Production session, component owner adapters and real grid publication.
test('linked source axis identities follow real grid edits and sibling history', async ({ page }, testInfo) => {
  const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
  const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
  const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
  test.setTimeout(120_000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', {waitUntil:'domcontentloaded'});
  const component = {type:'box',pageId:'boxPage'};
  const matrix = [['A','B','C','D'],[1,2,5,6],[3,4,7,8]];
  const active = () => page.evaluate(() => Main.session.getActiveTab().id);
  const ready = id => waitForComponentOwnerReady(page,'box',{expectedTabId:id,requireMountedRoot:true,requirePublished:true,requireIdle:true});
  const activate = async id => {
    if (await active() !== id) await page.locator(`.workspace-tab[data-tab-id="${id}"]`).click();
    await ready(id);
  };
  const seed = async title => {
    const replacement = await page.evaluate(matrix => {
      const tab = Main.session.getActiveTab();
      const hot = Shared.hot.getOwnedTable(tab);
      const before = { data: tab.payload.data, sourceAxes: tab.payload.sourceAxes };
      const accepted = hot.loadData(matrix, { source: 'e2e-full-table-edit', recordUndo: true });
      return { accepted, before, after: { data: tab.payload.data, sourceAxes: tab.payload.sourceAxes } };
    },matrix);
    await testInfo.attach(`source-replacement-${title}`, {body:JSON.stringify(replacement),contentType:'application/json'});
    expect(replacement.accepted).not.toBe(false);
    await ready(await active());
    await page.locator('#boxPage:not([hidden]) #boxPlot svg text[data-font-role="graphTitle"]').dblclick();
    const editor = page.locator('.inline-edit-overlay .inline-edit-input');
    await editor.fill(title);
    await page.mouse.click(3,3);
    await expect(editor).toBeHidden();
    await expect.poll(()=>page.evaluate(()=>Components.box.getPayload({tabId:Main.session.getActiveTab().id}).config.title)).toBe(title);
    await ready(await active());
  };
  await openComponentFromWelcome(page,component,{first:true});
  await seed('Left');
  const left = await active();
  await testInfo.attach('independent-source-before-promotion', {body:JSON.stringify(await page.evaluate(()=>{
    const tab=Main.session.getActiveTab();
    return {data:tab.payload.data,sourceAxes:tab.payload.sourceAxes};
  })),contentType:'application/json'});
  await page.locator(`.workspace-tab[data-tab-id="${left}"]`).click({button:'right'});
  await page.locator('#tabContextCreateLinked').click();
  await page.locator('[data-linked-type="box"]').click();
  await expect.poll(active).not.toBe(left);
  const right = await active();
  await ready(right);
  const sourceSnapshot = () => page.evaluate(() => {
    const tab = Main.session.getActiveTab();
    const r = Main.session.linkedDatasetStore.get(tab.datasetId);
    return { tabId:tab.id, revision:r.revision, rowIds:r.rowIds, columnIds:r.columnIds, cells:r.cells };
  });
  const beforeTitle = await sourceSnapshot();
  await testInfo.attach('linked-source-before-title', {body:JSON.stringify(beforeTitle),contentType:'application/json'});
  await page.locator('#boxPage:not([hidden]) #boxPlot svg text[data-font-role="graphTitle"]').dblclick();
  const editor = page.locator('.inline-edit-overlay .inline-edit-input');
  await editor.fill('Right');
  await page.mouse.click(3,3);
  await expect(editor).toBeHidden();
  await expect.poll(()=>page.evaluate(()=>Components.box.getPayload({tabId:Main.session.getActiveTab().id}).config.title)).toBe('Right');
  await ready(right);
  const afterTitle = await sourceSnapshot();
  await testInfo.attach('linked-source-after-title', {body:JSON.stringify(afterTitle),contentType:'application/json'});
  expect(afterTitle).toEqual(beforeTitle);
  await openComponentFromWelcome(page,component,{first:false});
  await seed('Independent');
  const independent = await active();
  await activate(left);
  const source = () => page.evaluate(() => {
    const t=Main.session.getActiveTab(), r=Main.session.linkedDatasetStore.get(t.datasetId);
    return {revision:r.revision,columnIds:r.columnIds,rowIds:r.rowIds,cells:r.cells,nextRowId:r.nextRowId,nextColumnId:r.nextColumnId};
  });
  const start = await source();
  expect(start.columnIds).toEqual([0,1,2,3]);
  expect(start.rowIds).toEqual([0,1,2]);
  expect(start.cells).toEqual(matrix);
  const reordered = [['B','A','C','D'],[2,1,5,6],[4,3,7,8]];
  const gridRow = () => page.evaluate(() => Shared.hot.getOwnedTable(Main.session.getActiveTab()).getSourceData()[1].slice(0,4));
  const accepted = await page.evaluate(() => {
    const hot=Shared.hot.getOwnedTable(Main.session.getActiveTab());
    const order=Array.from({length:hot.countCols()},(_,i)=>i);
    [order[0],order[1]]=[order[1],order[0]];
    return hot.applyColumnOrder(order);
  });
  expect(accepted).toBe(true);
  expect((await source()).columnIds).toEqual([1,0,2,3]);
  expect((await source()).cells).toEqual(reordered);
  await activate(right);
  await page.evaluate(() => Shared.hot.getOwnedTable(Main.session.getActiveTab()).undo());
  expect((await source()).columnIds).toEqual(start.columnIds);
  expect((await source()).rowIds).toEqual(start.rowIds);
  expect((await source()).cells).toEqual(matrix);
  expect(await gridRow()).toEqual([1,2,5,6]);
  await page.evaluate(() => Shared.hot.getOwnedTable(Main.session.getActiveTab()).redo());
  expect((await source()).columnIds).toEqual([1,0,2,3]);
  expect((await source()).rowIds).toEqual(start.rowIds);
  expect((await source()).cells).toEqual(reordered);
  expect(await gridRow()).toEqual([2,1,5,6]);
  const before = await source();
  const alter = (action,index) => page.evaluate(({action,index}) => Shared.hot.getOwnedTable(Main.session.getActiveTab()).alter(action,index,1,'header-menu'),{action,index});
  await alter('insert_row_above',1);
  expect((await source()).rowIds).toEqual([before.rowIds[0],before.nextRowId,...before.rowIds.slice(1)]);
  await alter('remove_row',1);
  expect((await source()).rowIds).toEqual(before.rowIds);
  expect((await source()).cells).toEqual(reordered);
  await alter('insert_col_left',1);
  expect((await source()).columnIds).toEqual([before.columnIds[0],before.nextColumnId,...before.columnIds.slice(1)]);
  await alter('remove_col',1);
  const final = await source();
  expect(final.revision-start.revision).toBe(7);
  expect(final.columnIds).toEqual([1,0,2,3]);
  expect(final.rowIds).toEqual([0,1,2]);
  expect(final.cells).toEqual(reordered);
  expect(await page.evaluate(() => Components.box.getPayload().config.title)).toBe('Right');
  await activate(left);
  expect(await source()).toEqual(final);
  expect(await gridRow()).toEqual([2,1,5,6]);
  expect(await page.evaluate(() => Components.box.getPayload().config.title)).toBe('Left');
  await activate(independent);
  expect(await gridRow()).toEqual([1,2,5,6]);
  expect(await page.evaluate(() => Components.box.getPayload().config.title)).toBe('Independent');
  expect(errors).toEqual([]);
});
