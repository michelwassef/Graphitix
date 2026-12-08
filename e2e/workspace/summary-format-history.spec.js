const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { waitForOwnerReady } = require('../../test-support/readiness');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const { getComponentByType } = require('../../test-support/componentCatalog');

const sd = { version: 1, kind: 'summary', center: 'mean', uncertainty: 'sd', sampleSize: true };
const sem = { ...sd, uncertainty: 'sem' };
const noN = { ...sem, sampleSize: false };
const cases = [
  { type: 'box', layout: 'column', orientation: 'rows', rows: 1, matrix: [['A','B'],[12,20],[4,6],[4,9]] },
  { type: 'scatter', layout: 'xy-labelled', rows: 2, matrix: [['Label','X','A','','','B','',''],['p',1,12,4,4,20,6,9],['q',2,14,4,4,22,6,9]] },
  { type: 'line', layout: 'xy', rows: 2, matrix: [['X','A','','','B','',''],[1,12,4,4,20,6,9],[2,14,4,4,22,6,9]] }
];

async function readOwner(page) {
  return page.evaluate(() => {
    const owner = Main.session.getActiveTab();
    const grid = Shared.hot.__tabTablePools[owner.type].byTab[owner.id].instance;
    const source = grid.getSummarySourcePayload();
    return { id: owner.id, title: owner.title, source, payload: {
      schema: owner.payload.config.inputData, matrix: owner.payload.data,
      display: Shared.summaryData.normalizeDisplaySettings(owner.payload.config.summaryDisplay, source.schema.format)
    }};
  });
}

for (const fixture of cases) {
  test(`${fixture.type} independent summary format preserves cell history and fresh archive state`, async ({ page, browser, baseURL }) => {
    test.setTimeout(150_000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html');
    await openComponentFromWelcome(page, getComponentByType(fixture.type), { first: true, loadExample: true });
    const sibling = await page.evaluate(() => {
      const t = Main.session.getActiveTab();
      return { id: t.id, data: t.payload.data };
    });
    const { type, layout, orientation } = fixture;
    // Match the existing XY editor row floor; verify the complete source throughout history.
    const matrix = fixture.matrix.map(row => row.slice());
    if(type !== 'box') while(matrix.length < 53) matrix.push(Array(matrix[0].length).fill(''));
    const rows = type === 'box' ? fixture.rows : matrix.length - 1;
    expect(await page.evaluate(async ({layout,orientation,rows,matrix,sd}) => {
      const tab = Main.session.getActiveTab();
      return Main.tabs.createIndependentInputTab(tab.id, {layout,datasets:2,format:sd,...(orientation?{orientation}:{})}, {rows,matrix});
    }, {layout,orientation,rows,matrix,sd})).toBe(true);
    const id = await page.evaluate(() => Main.session.getActiveTab().id);
    const ready = () => waitForOwnerReady(page, {type,expectedTabId:id,requireIdle:true});
    await ready();
    const initial = await readOwner(page);
    expect(initial.source.matrix.slice(0,matrix.length)).toEqual(matrix);
    expect(initial.source.matrix.slice(matrix.length).every(row=>row.every(value=>value===''))).toBe(true);
    await page.evaluate(() => {
      const t = Main.session.getActiveTab();
      const grid = Shared.hot.__tabTablePools[t.type].byTab[t.id].instance;
      const reader = Shared.summaryData.createSourceReader(grid.getSummarySourceSchema());
      const {row,column} = reader.roleCoordinate(reader.headerRows,reader.blocks[0].firstColumn,1);
      grid.setDataAtCell(row,column,8,'edit');
      Shared.undoManager.flushPendingTransactions('e2e-summary-cell-edit',{tabId:t.id});
    });
    await ready();
    const edited = await readOwner(page);
    const change = async (format, button) => {
      await page.evaluate(format => { void Shared.workspaceToolbar.requestSummaryFormatChange(Main.session.getActiveTab().id,format); }, format);
      const dialog = page.getByRole('dialog',{name:'Change summary input format'});
      await dialog.getByRole('button',{name:button,exact:true}).click();
      await expect(dialog).toBeHidden({timeout:10000});
      await ready();
    };
    await change(sem, 'Convert values');
    const converted = await readOwner(page);
    expect(converted.source.schema.format).toEqual(sem);
    expect(converted.payload.display.metric).toBe('sd');
    const expected = await page.evaluate(({source,format}) => {
      return Shared.summaryData.planSourceEdit(source.schema,source.matrix,{kind:'format',source:{...source.schema,format},policy:'convert'}).matrix;
    }, {source:edited.source,format:sem});
    expect(converted.source.matrix).toEqual(expected);
    expect(converted.payload.matrix).toEqual(expected);
    await change(noN, 'Correct labels only');
    const withoutN = await readOwner(page);
    expect(withoutN.source.schema.format).toEqual(noN);
    const history = async (direction, expected) => {
      expect(await page.evaluate(direction => Shared.undoManager[direction](), direction)).toBe(true);
      await ready();
      const current = await readOwner(page);
      expect(current.source).toEqual(expected.source);
      expect(current.payload).toEqual(expected.payload);
    };
    await history('undo',converted);
    await history('undo',edited);
    await history('undo',initial);
    await history('redo',edited);
    await history('redo',converted);
    await history('redo',withoutN);
    await page.locator(`.workspace-tab[data-tab-id="${sibling.id}"]`).click();
    await waitForOwnerReady(page,{type,expectedTabId:sibling.id,requireIdle:true});
    expect(await page.evaluate(()=>Main.session.getActiveTab().payload.data)).toEqual(sibling.data);
    await page.locator(`.workspace-tab[data-tab-id="${initial.id}"]`).click();
    await ready();
    expect((await readOwner(page)).source).toEqual(withoutN.source);
    const archive = await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const fresh = await browser.newContext({baseURL});
    try {
      const reopened = await fresh.newPage();
      await installLocalCdnOverrides(reopened);
      await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(reopened);
      const restored = await readOwner(reopened);
      expect(restored.title).toBe(withoutN.title);
      expect(restored.source).toEqual(withoutN.source);
      expect(restored.payload).toEqual(withoutN.payload);
    } finally { await fresh.close(); }
  });
}


for (const type of ['box', 'scatter', 'line']) {
  test(type + ' input-mode changes retain the original customized owner', async ({ page }) => {
    test.setTimeout(150_000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html');
    await openComponentFromWelcome(page, getComponentByType(type), { first: true });
    const customize = async text => {
      const owner = await page.evaluate(() => {
        const tab = Main.session.getActiveTab();
        return { id: tab.id, type: tab.type };
      });
      await waitForOwnerReady(page, { type, expectedTabId: owner.id, requireIdle: true });
      const root = page.locator('#' + type + 'Page:not([hidden])');
      const notes = root.locator('.shared-notes');
      if (!(await notes.locator('.shared-notes__editor').isVisible())) await notes.locator(':scope > summary').click();
      await notes.locator('.shared-notes__editor').fill(text);
      await notes.locator('.shared-notes__editor').press('Tab');
      expect(await page.evaluate(type => Shared.colorSchemes.applyToActiveTab(type, 'normal-dark', { colorMode: 'replace' }), type)).toBe(true);
      await waitForOwnerReady(page, { type, expectedTabId: owner.id, requireIdle: true });
      return page.evaluate(() => {
        const tab = Main.session.getActiveTab();
        const grid=Shared.hot.__tabTablePools[tab.type].byTab[tab.id].instance;
        const schema=grid.getSummarySourceSchema();
        const reader=schema?Shared.summaryData.createSourceReader(schema):null;
        const role=reader?reader.roleCoordinate(reader.headerRows,reader.blocks[0].firstColumn,0):
          {row:1,column:tab.type==='scatter'?2:tab.type==='line'?1:0};
        grid.setDataAtCell(role.row,role.column,17,'edit');
        Shared.undoManager.flushPendingTransactions('mode-retention', { tabId: tab.id });
        const payload = Components[tab.type].getPayload({ tabId: tab.id });
        return { id: tab.id, notes: payload.config.notes, palette: payload.config.colorScheme,
          data: payload.data, canUndo: Shared.undoManager.canUndo() };
      });
    };
    const activate = async id => {
      await page.locator('.workspace-tab[data-tab-id="' + id + '"]').click();
      await waitForOwnerReady(page, { type, expectedTabId: id, requireIdle: true });
    };
    const verify = async expected => {
      await activate(expected.id);
      const actual = await page.evaluate(() => {
        const tab = Main.session.getActiveTab();
        const payload = Components[tab.type].getPayload({ tabId: tab.id });
        return { id: tab.id, notes: payload.config.notes, palette: payload.config.colorScheme,
          data: payload.data, canUndo: Shared.undoManager.canUndo() };
      });
      expect(actual).toEqual(expected);
      expect(actual.canUndo).toBe(true);
    };
    const raw = await customize('Raw owner note');
    const dataToolbar = async () => page.locator('#' + type + 'Page:not([hidden])').getByRole('tab', { name: 'Data', exact: true }).click();
    await dataToolbar();
    await page.locator('#' + type + 'Page:not([hidden])').getByRole('button', { name: 'Summary data', exact: true }).click();
    await page.getByRole('dialog', { name: 'New summary table' }).getByRole('button', { name: 'Create table' }).click();
    await expect(page.getByRole('dialog', { name: 'New summary table' })).toBeHidden();
    const summary = await customize('Summary owner note');
    expect(summary.id).not.toBe(raw.id);
    await dataToolbar();
    await page.locator('#' + type + 'Page:not([hidden])').getByRole('button', { name: 'Raw values', exact: true }).click();
    await expect.poll(() => page.evaluate(() => Main.session.getActiveTab().id)).not.toBe(summary.id);
    await verify(raw);
    await verify(summary);
  });
}
