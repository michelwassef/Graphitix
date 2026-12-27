const { selectReplicateMode, clickExampleButton } = require('../helpers/uiDriver');
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { registerIssueCollectors } = require('../helpers/diagnostics');

test('Box grouped editable headers meet the first data row without a body-model gap', async ({ page }) => {
  test.setTimeout(90_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });

  const boxPage = page.locator('#boxPage:not([hidden])');
  await selectReplicateMode(page, 'box', 'grouped');
  await clickExampleButton(page, 'box');

  const table = boxPage.locator('#hot');
  const lastPinnedRow = table.locator('.ag-floating-top-viewport .ag-row[row-index="t-1"]');
  const firstBodyRow = table.locator('.ag-center-cols-container .ag-row[row-index="0"]');
  await expect(lastPinnedRow).toBeVisible();
  await expect(firstBodyRow).toBeVisible();

  const groupedDivider = await page.evaluate(() => {
    const root = document.querySelector('#boxPage:not([hidden]) #hot');
    const cell = root?.querySelector('.ag-floating-top-viewport .ag-cell.box-grouped-header-anchor, .ag-floating-top-viewport .ag-cell.box-grouped-header-follower');
    if (!root || !cell) return null;
    const style = getComputedStyle(cell);
    const borderReference = document.createElement('div');
    borderReference.style.cssText = 'position:fixed;left:-2000px;top:0;visibility:hidden;border-bottom:1px solid var(--gt-border)';
    root.appendChild(borderReference);
    const expectedColor = getComputedStyle(borderReference).borderBottomColor;
    borderReference.remove();
    return {
      width: style.borderBottomWidth,
      line: style.borderBottomStyle,
      color: style.borderBottomColor,
      expectedColor
    };
  });
  expect(groupedDivider).toMatchObject({ width: '1px', line: 'solid' });
  expect(groupedDivider.color).toBe(groupedDivider.expectedColor);

  const seam = await page.evaluate(() => {
    const root = document.querySelector('#boxPage:not([hidden]) #hot');
    const pinned = root?.querySelector('.ag-floating-top-viewport .ag-row[row-index="t-1"]');
    const body = root?.querySelector('.ag-center-cols-container .ag-row[row-index="0"]');
    const pinnedRect = pinned?.getBoundingClientRect();
    const bodyRect = body?.getBoundingClientRect();
    return {
      gap: pinnedRect && bodyRect ? bodyRect.top - pinnedRect.bottom : null,
      ghostRows: root?.querySelectorAll('.hot-pinned-ghost-row').length ?? null
    };
  });

  expect(seam.ghostRows).toBe(0);
  expect(seam.gap).not.toBeNull();
  expect(Math.abs(seam.gap)).toBeLessThanOrEqual(0.25);

  const firstBodyCell = firstBodyRow.locator('.ag-cell[col-id="c0"]');
  await firstBodyCell.dblclick();
  const editor = firstBodyCell.locator('input');
  await expect(editor).toBeVisible();
  await editor.fill('19.75');
  await editor.press('Enter');

  await expect.poll(() => page.evaluate(() => {
    const workspace = window.Main?.session?.workspaceState;
    const tabId = workspace?.activeTabId;
    const hot = tabId ? window.Shared?.hot?.__tabTablePools?.box?.byTab?.[tabId]?.instance : null;
    return hot?.getDataAtCell?.(2, 0);
  })).toBe('19.75');
  expect(issues.critical).toEqual([]);
});

test('Box grouped empty headers retain edits in the third and later groups', async ({ page }) => {
  test.setTimeout(90_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });

  const boxPage = page.locator('#boxPage:not([hidden])');
  await selectReplicateMode(page, 'box', 'grouped');
  await boxPage.locator('#boxGroupedReplicates').fill('2');
  await boxPage.locator('#boxGroupedReplicates').press('Enter');
  await page.waitForFunction(() => {
    const tabId = window.Main?.session?.workspaceState?.activeTabId;
    const hot = tabId
      ? window.Shared?.hot?.__tabTablePools?.box?.byTab?.[tabId]?.instance
      : null;
    return hot?.__boxTableFormat === 'grouped'
      && hot?.rootElement?.classList?.contains('box-grouped-header-merge');
  });

  const headers = await page.evaluate(() => {
    const tabId = window.Main?.session?.workspaceState?.activeTabId;
    const hot = tabId
      ? window.Shared?.hot?.__tabTablePools?.box?.byTab?.[tabId]?.instance
      : null;
    if (!hot || typeof hot.setDataAtCell !== 'function' || typeof hot.getDataAtCell !== 'function') {
      throw new Error('Box grouped table unavailable');
    }
    hot.setDataAtCell([[0, 4, 'Third group']], 'e2e-grouped-header-edit');
    const third = hot.getDataAtCell(0, 4);
    hot.setDataAtCell([[0, 6, 'Fourth group']], 'e2e-grouped-header-edit');
    return { third, fourth: hot.getDataAtCell(0, 6) };
  });

  expect(headers).toEqual({ third: 'Third group', fourth: 'Fourth group' });
  expect(issues.critical).toEqual([]);
});



test('Box grouped source adapters derive headers from the candidate without reading the live table', async ({ page }) => {
  test.setTimeout(90000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', {waitUntil:'domcontentloaded'});
  await openComponentFromWelcome(page, {type:'box',pageId:'boxPage'}, {first:true});
  await selectReplicateMode(page,'box','grouped');
  await clickExampleButton(page,'box');
  await page.waitForFunction(() => {
    const owner=Main.session.getActiveTab();
    return owner.payload?.config?.tableFormat==='grouped' && owner.payload.data?.length>2
      && Shared.hot.getOwnedTable(owner)?.getDataAtCell(0,0);
  });
  const result=await page.evaluate(() => {
    const owner=Main.session.getActiveTab(), hot=Shared.hot.getOwnedTable(owner);
    const before=JSON.parse(JSON.stringify(owner.payload));
    const grid=hot.getSourceData();
    const getData=hot.getData;
    let reads=0;
    hot.getData=(...args)=>{reads++;return getData.apply(hot,args);};
    let changes, replacement;
    try{
      changes=Components.box.applyTablePayloadChanges(JSON.parse(JSON.stringify(before)),
        [{row:0,col:0,value:'Proposed group'}],{tab:owner,hotInstance:hot});
      const matrix=before.data.map(row=>row.slice());
      matrix[0][0]='Replacement group';
      replacement=Components.box.applyTablePayloadData(JSON.parse(JSON.stringify(before)),matrix,
        {tab:owner,hotInstance:hot});
    }finally{
      hot.getData=getData;
    }
    return {reads,changes:changes.config.grouped.groups[0],replacement:replacement.config.grouped.groups[0],
      samePayload:JSON.stringify(owner.payload)===JSON.stringify(before),
      sameGrid:JSON.stringify(hot.getSourceData())===JSON.stringify(grid)};
  });
  expect.soft(result.changes).toBe('Proposed group');
  expect.soft(result.replacement).toBe('Replacement group');
  expect.soft(result.reads).toBe(0);
  expect(result.samePayload && result.sameGrid).toBe(true);
});
