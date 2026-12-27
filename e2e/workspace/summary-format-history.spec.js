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

const pasteRoleRectangle = (page,text,target=null) => page.evaluate(async ({text,target}) => {
  const owner = Main.session.getActiveTab(), grid = Shared.hot.getOwnedTable(owner);
  const reader = Shared.summaryData.createSourceReader(grid.getSummarySourceSchema());
  const {row,column} = target || reader.roleCoordinate(reader.headerRows,reader.blocks[0].firstColumn,0);
  grid.selectCell(row,column);
  const selection = grid.getSelectedLast();
  const original = grid.populateFromArray;
  let resolveMutation;
  const mutation = new Promise(resolve => { resolveMutation=resolve; });
  grid.populateFromArray = function(...args) {
    const result = original.apply(this,args);
    resolveMutation(result === false);
    return result;
  };
  try {
    const transfer = new DataTransfer();
    transfer.setData('text/plain',text);
    const event = new Event('paste',{bubbles:true,cancelable:true});
    Object.defineProperty(event,'clipboardData',{value:transfer});
    Shared.hot.__tabTablePools[owner.type].byTab[owner.id].container.dispatchEvent(event);
    const rejected = await mutation;
    return {rejected,selection,after:grid.getSelectedLast()};
  } finally { grid.populateFromArray=original; }
},{text,target});

for (const fixture of cases) {
  test(`${fixture.type} linked summary clipboard move replays one canonical source transition`, async ({page}) => {
    test.setTimeout(120_000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html');
    const {type,layout,orientation,rows,matrix}=fixture;
    await openComponentFromWelcome(page,getComponentByType(type),{first:true,loadExample:true});
    let sourceId;
    if(type==='box'){
      // Ordinary typed linking is currently admitted only for XY owners.
      // Use the existing controlled native column projection for Box.
      sourceId=await page.evaluate(async matrix=>{
        const source={source:'native-prism-table',sheetId:'column',canonicalModel:{
          sourceFormat:'prism',tableType:'column',dataFormat:'y_sd_n',sourceYSeries:matrix[0].map((title,i)=>({title,
            subcolumns:matrix.slice(1).map((row,j)=>({values:[row[i]],source:{datasetUid:title,subcolumnIndex:j}}))}))},
          summaryGraphCopies:['source','target'].map(id=>({id,component:'box',graphType:'bar',datasetIds:matrix[0]}))};
        const file=new File(['controlled column source'],'controlled-column.prism');
        const op=Main.prismDocuments.beginImportOperation(file);
        const owners=[];
        try {
          for(const graph of source.summaryGraphCopies){
            const plan=Shared.tableImport.planIndependentSummaryCopy(source,graph.id);
            owners.push(await Main.tabs.publishNativeSummaryOwner(plan,'box',graph.id,op,{file,tableId:source.sheetId}));
          }
        } finally {Main.prismDocuments.endImportOperation(op);}
        await Main.tabs.activateTab(owners[1].id);
        return owners[0].id;
      },matrix);
    }else{
      expect(await page.evaluate(async ({layout,orientation,rows,matrix,sd})=>Main.tabs.createIndependentInputTab(
        Main.session.getActiveTab().id,{layout,datasets:2,format:sd,...(orientation?{orientation}:{})},{rows,matrix}
      ),{layout,orientation,rows,matrix,sd})).toBe(true);
      sourceId=await page.evaluate(()=>Main.session.getActiveTab().id);
      await waitForOwnerReady(page,{type,expectedTabId:sourceId,requireIdle:true});
      await page.locator(`.workspace-tab[data-tab-id="${sourceId}"]`).click({button:'right'});
      await page.locator('#tabContextCreateLinked').click();
      await page.locator(`[data-linked-type="${type}"]`).click({timeout:10000});
      await expect.poll(()=>page.evaluate(()=>Main.session.getActiveTab().id)).not.toBe(sourceId);
    }
    const id=await page.evaluate(()=>Main.session.getActiveTab().id);
    const ready=tabId=>waitForOwnerReady(page,{type,expectedTabId:tabId,requireIdle:true});
    await ready(id);
    const snapshot=()=>page.evaluate(()=>{
      const owner=Main.session.getActiveTab(),grid=Shared.hot.getOwnedTable(owner);
      const record=Main.session.linkedDatasetStore.get(owner.datasetId);
      const manager=Shared.hot.getAttachedDataViewsManager(grid);
      if(owner.type!=='box' && !manager) throw new Error('Missing XY DataViews manager');
      return {cells:record.cells,rowIds:record.rowIds,columnIds:record.columnIds,revision:record.revision,
        data:owner.payload.data,editor:grid.getSummarySourcePayload(),capacity:grid.getSummaryCapacity(),
        raw:manager?.getView('raw').data ?? null,
        history:Shared.undoManager.getTabHistoryInfo({tabId:owner.id})};
    });
    await page.locator(`.workspace-tab[data-tab-id="${sourceId}"]`).click();
    await ready(sourceId);
    const siblingInitial=await snapshot();
    await page.locator(`.workspace-tab[data-tab-id="${id}"]`).click();
    await ready(id);
    const target=await page.evaluate(()=>{
      const owner=Main.session.getActiveTab(),grid=Shared.hot.getOwnedTable(owner);
      const reader=Shared.summaryData.createSourceReader(grid.getSummarySourceSchema());
      const from=reader.roleCoordinate(reader.headerRows,reader.blocks[0].firstColumn,0);
      const to=reader.roleCoordinate(reader.headerRows,reader.blocks[1].firstColumn,0);
      Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__summaryCutText=text;}}});
      grid.selectCell(from.row,from.column);
      Shared.hot.__tabTablePools[owner.type].byTab[owner.id].container.focus();
      return {from,to,value:owner.payload.data[from.row][from.column]};
    });
    const initial=await snapshot();
    await page.getByRole('gridcell',{name:String(target.value),exact:true}).first().click();
    await page.keyboard.press('Control+x');
    await expect.poll(()=>page.evaluate(()=>window.__summaryCutText)).toBe(String(target.value));
    await ready(id);
    const cut=await snapshot();
    expect(cut.data[target.from.row][target.from.column]).toBe('');
    expect(cut.history.pointer).toBe(initial.history.pointer+1);
    expect((await pasteRoleRectangle(page,String(target.value),target.to)).rejected).toBe(false);
    await ready(id);
    const moved=await snapshot();
    expect(moved.data[target.to.row][target.to.column]).toBe(String(target.value));
    expect(moved.history.pointer).toBe(cut.history.pointer);
    const endpoint=({cells,rowIds,columnIds,data,editor,raw,capacity})=>({cells,rowIds,columnIds,data,editor,raw,capacity});
    await page.locator(`.workspace-tab[data-tab-id="${sourceId}"]`).click();
    await ready(sourceId);
    expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
    await ready(sourceId);
    expect(endpoint(await snapshot())).toEqual(endpoint(siblingInitial));
    expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
    await ready(sourceId);
    expect(endpoint(await snapshot())).toEqual({...endpoint(moved),capacity:siblingInitial.capacity});
  });

  test(`${fixture.type} summary history survives independent spare editor growth`, async ({page}) => {
    test.setTimeout(120_000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html');
    const {type,layout,orientation}=fixture;
    await openComponentFromWelcome(page,getComponentByType(type),{first:true,loadExample:true});
    const matrix=fixture.matrix.map(row=>row.slice());
    if(type !== 'box') while(matrix.length < 53) matrix.push(Array(matrix[0].length).fill(''));
    expect(await page.evaluate(async ({layout,orientation,rows,matrix,sd})=>Main.tabs.createIndependentInputTab(
      Main.session.getActiveTab().id,{layout,datasets:2,format:sd,...(orientation?{orientation}:{})},{rows,matrix}
    ),{layout,orientation,rows:type==='box'?fixture.rows:matrix.length-1,matrix,sd})).toBe(true);
    const id=await page.evaluate(()=>Main.session.getActiveTab().id);
    const ready=()=>waitForOwnerReady(page,{type,expectedTabId:id,requireIdle:true});
    const snapshot=()=>page.evaluate(()=>{
      const owner=Main.session.getActiveTab(),grid=Shared.hot.getOwnedTable(owner);
      return {data:owner.payload.data,schema:owner.payload.config.inputData,axes:owner.payload.sourceAxes,
        projected:grid.getSummarySourcePayload(),
        views:Shared.hot.getAttachedDataViewsManager(grid)?.serialize({includeData:true}) || null,
        capacity:grid.getSummaryCapacity(),history:Shared.undoManager.getTabHistoryInfo({tabId:owner.id}),revision:owner.userRevision};
    });
    const source=({data,schema,axes,projected,views})=>({data,schema,projected,
      axes:axes&&{...axes,revision:0,nextRowId:0,nextColumnId:0},
      views:views&&{...views,views:views.views.map(view=>({...view,revision:0}))}});
    await ready();
    const grow = ()=>page.evaluate(()=>{
      const grid=Shared.hot.getOwnedTable(Main.session.getActiveTab());
      const reader=Shared.summaryData.createSourceReader(grid.getSummarySourceSchema());
      const row=reader.headerRows,col=grid.countCols();
      grid.populateFromArray(row,col,[[17]],row,col,'overwrite','edit');
    });
    const edit = async compact => {
      const before=await snapshot();
      if(compact) expect((await pasteRoleRectangle(page,Array.from({length:1025},(_,i)=>`${17+i}\t4`).join('\n'))).rejected).toBe(false);
      else await grow();
      await ready();
      const edited=await snapshot();
      if(!compact) expect(edited.schema.datasets).toBeGreaterThan(before.schema.datasets);
      else expect(edited.data.length).toBeGreaterThan(before.data.length);
      expect(edited.history.pointer).toBe(before.history.pointer+1);
      expect(await page.evaluate(growRows=>{
        const grid=Shared.hot.getOwnedTable(Main.session.getActiveTab());
        const capacity=grid.getSummaryCapacity();
        return grid.restoreSummaryCapacity({...capacity,cols:capacity.cols+12,rows:capacity.rows+(growRows?17:0)});
      },type!=='box')).toBe(true);
      await ready();
      const expanded=await snapshot();
      const surplus=expanded.capacity.cols-edited.capacity.cols;
      const spareRows=expanded.capacity.rows-edited.capacity.rows;
      expect(surplus).toBeGreaterThan(0);
      if(type!=='box') expect(spareRows).toBe(17);
      expect({...expanded,capacity:edited.capacity}).toEqual(edited);
      // Refusing a rebased history command must not change its editor,
      // canonical source, DataViews, revision or history pointer.
      expect(await page.evaluate(id=>{
        const session=Main.session,commit=session.commitTabPayload;
        let attempts=0;
        session.commitTabPayload=()=>{attempts++;return false;};
        try {return {accepted:Shared.undoManager.undo({tabId:id}),attempts};}
        finally {session.commitTabPayload=commit;}
      },id)).toEqual({accepted:false,attempts:1});
      await ready();
      expect(await snapshot()).toEqual(expanded);
      expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);
      await ready();
      const undone=await snapshot();
      expect(source(undone)).toEqual(source(before));
      expect(undone.capacity).toEqual({...before.capacity,cols:before.capacity.cols+surplus,rows:before.capacity.rows+spareRows});
      expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),id)).toBe(true);
      await ready();
      const redone=await snapshot();
      expect(source(redone)).toEqual(source(edited));
      expect(redone.capacity).toEqual(expanded.capacity);
    };
    await edit(false);
    if(type!=='box') await edit(true);
    // An ordinary typed move uses the same accepted cell-history command as
    // other clipboard moves, even when its destination extends the source.
    const target=await page.evaluate(()=>{
      const owner=Main.session.getActiveTab(),grid=Shared.hot.getOwnedTable(owner);
      const reader=Shared.summaryData.createSourceReader(grid.getSummarySourceSchema());
      const from=reader.roleCoordinate(reader.headerRows,reader.blocks[0].firstColumn,0);
      Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__summaryCutText=text;}}});
      grid.selectCell(from.row,from.column);
      const container=Shared.hot.__tabTablePools[owner.type].byTab[owner.id].container;
      container.focus();
      return {from,to:{row:reader.rowOriented?from.row:grid.countRows()-1,column:reader.width},value:owner.payload.data[from.row][from.column]};
    });
    const beforeMove=await snapshot();
    if(type==='box') await page.getByRole('grid',{name:'Box data table'}).getByRole('gridcell',{name:String(target.value),exact:true}).first().click();
    await page.keyboard.press('Control+x');
    await expect.poll(()=>page.evaluate(()=>window.__summaryCutText)).toBe(String(target.value));
    await ready();
    const cut=await snapshot();
    expect(cut.data[target.from.row][target.from.column]).toBe('');
    expect(cut.history.pointer).toBe(beforeMove.history.pointer+1);
    expect((await pasteRoleRectangle(page,String(target.value),target.to)).rejected).toBe(false);
    await ready();
    const moved=await snapshot();
    expect(moved.data[target.to.row][target.to.column]).toBe(type==='box'?String(target.value):target.value);
    expect(moved.history.pointer).toBe(cut.history.pointer);
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);
    await ready();
    expect(source(await snapshot())).toEqual(source(beforeMove));
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),id)).toBe(true);
    await ready();
    expect(source(await snapshot())).toEqual(source(moved));
  });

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
    const readAccepted = () => page.evaluate(() => {
      const owner = Main.session.getActiveTab(), grid = Shared.hot.getOwnedTable(owner);
      return { data:owner.payload.data, schema:owner.payload.config.inputData, grid:grid.getSourceData(),
        capacity:grid.getSummaryCapacity(), axes:owner.payload.sourceAxes || null, revision:owner.userRevision,
        views:Shared.hot.getAttachedDataViewsManager(grid)?.serialize({includeData:true}) || null,
        history:Shared.undoManager.getTabHistoryInfo({tabId:owner.id}) };
    });
    const sourceAction = (direction, reject) => page.evaluate(({direction,reject}) => {
      const session = Main.session, owner = session.getActiveTab(), grid = Shared.hot.getOwnedTable(owner);
      const commit = session.commitTabPayload, update = session.updateTabPayload;
      let attempts = 0;
      session.commitTabPayload = function(...args) { attempts++; return reject ? false : commit.apply(this,args); };
      session.updateTabPayload = function(...args) { attempts++; return reject ? false : update.apply(this,args); };
      try {
        let accepted;
        if(direction === 'edit') {
          const reader = Shared.summaryData.createSourceReader(grid.getSummarySourceSchema());
          const {row,column} = reader.roleCoordinate(reader.headerRows,reader.blocks[0].firstColumn,1);
          accepted = grid.setDataAtCell(row,column,8,'edit');
        } else if(direction === 'grow') {
          const reader = Shared.summaryData.createSourceReader(grid.getSummarySourceSchema());
          const row = reader.headerRows, col = grid.countCols();
          accepted = grid.populateFromArray(row,col,[[17]],row,col,'overwrite','edit');
        } else accepted = Shared.undoManager[direction]({tabId:owner.id});
        return {accepted,attempts};
      } finally { session.commitTabPayload = commit; session.updateTabPayload = update; }
    },{direction,reject});
    const refuse = direction => sourceAction(direction,true);
    // A clipboard rectangle with one invalid statistical role must not publish
    // any cell, expand the editor or present a successful pasted selection.
    const beforeInvalidPaste=await readAccepted();
    const invalidPaste=await pasteRoleRectangle(page,'17\tinvalid-role');
    expect(invalidPaste.rejected).toBe(true);
    expect(invalidPaste.after).toEqual(invalidPaste.selection);
    await ready();
    expect(await readAccepted()).toEqual(beforeInvalidPaste);
    // Both cell-sized and compact clipboard commands must replay the exact
    // typed source, including the editor capacity introduced by a paste.
    const rectangles = ['17\t23'];
    if(type !== 'box') rectangles.push(Array.from({length:1025},(_,i)=>`${17+i}\t4`).join('\n'));
    const withoutHistory = ({revision,history,axes,views,...snapshot}) => ({...snapshot,
      axes:axes && {...axes,revision:0,nextRowId:0,nextColumnId:0},
      views:views && {...views,views:views.views.map(view=>({...view,revision:0}))}
    });
    const expectNextRevision = (before,after) => {
      expect(after.revision).toBe(before.revision+1);
      if(before.axes){
        expect(after.axes.revision).toBe(before.axes.revision+1);
        expect(after.axes.nextRowId).toBeGreaterThanOrEqual(before.axes.nextRowId);
        expect(after.axes.nextColumnId).toBeGreaterThanOrEqual(before.axes.nextColumnId);
      }
      if(before.views) expect(after.views.views.find(view=>view.id==='raw').revision)
        .toBe(before.views.views.find(view=>view.id==='raw').revision+1);
    };
    for(const rectangle of rectangles){
      const before = await readAccepted();
      expect((await pasteRoleRectangle(page,rectangle)).rejected).toBe(false);
      await ready();
      const pasted = await readAccepted();
      expect(pasted.data).not.toEqual(before.data);
      expectNextRevision(before,pasted);
      expect(pasted.history.pointer).toBe(before.history.pointer+1);
      expect(await sourceAction('undo',false)).toMatchObject({accepted:true});
      await ready();
      const undone = await readAccepted();
      expectNextRevision(pasted,undone);
      expect(withoutHistory(undone)).toEqual(withoutHistory(before));
      expect(await sourceAction('redo',false)).toMatchObject({accepted:true});
      await ready();
      const redone = await readAccepted();
      expectNextRevision(undone,redone);
      expect(withoutHistory(redone)).toEqual(withoutHistory(pasted));
      expect(await sourceAction('undo',false)).toMatchObject({accepted:true});
      await ready();
      const restored = await readAccepted();
      expectNextRevision(redone,restored);
      expect(withoutHistory(restored)).toEqual(withoutHistory(before));
    }
    const beforeEdit = await readAccepted();
    const refusedEdit = await refuse('edit');
    expect(refusedEdit.attempts).toBeGreaterThan(0);
    expect(refusedEdit.accepted).toBe(false);
    await ready();
    expect(await readAccepted()).toEqual(beforeEdit);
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
    const acceptedEdit = await readAccepted();
    expect(acceptedEdit.revision).toBe(beforeEdit.revision+1);
    expect(acceptedEdit.history.pointer).toBe(beforeEdit.history.pointer+1);
    expect(await refuse('undo')).toMatchObject({accepted:false});
    await ready();
    expect(await readAccepted()).toEqual(acceptedEdit);
    expect(await sourceAction('undo',false)).toMatchObject({accepted:true});
    await ready();
    const undoneEdit = await readAccepted();
    expect(await refuse('redo')).toMatchObject({accepted:false});
    await ready();
    expect(await readAccepted()).toEqual(undoneEdit);
    expect(await sourceAction('redo',false)).toMatchObject({accepted:true});
    await ready();
    const beforeGrow = await readAccepted();
    expect(await refuse('grow')).toMatchObject({accepted:false});
    await ready();
    expect(await readAccepted()).toEqual(beforeGrow);
    expect((await sourceAction('grow',false)).attempts).toBeGreaterThan(0);
    await ready();
    const grown = await readAccepted();
    expect(grown.schema.datasets).toBeGreaterThan(beforeGrow.schema.datasets);
    expect(grown.revision).toBe(beforeGrow.revision+1);
    expect(await refuse('undo')).toMatchObject({accepted:false});
    await ready();
    expect(await readAccepted()).toEqual(grown);
    expect(await sourceAction('undo',false)).toMatchObject({accepted:true});
    await ready();
    const restoredGrowth = await readAccepted();
    expect(restoredGrowth.data).toEqual(beforeGrow.data);
    expect(restoredGrowth.schema).toEqual(beforeGrow.schema);
    expect(restoredGrowth.grid).toEqual(beforeGrow.grid);
    expect(restoredGrowth.capacity).toEqual(beforeGrow.capacity);
    expect(await refuse('redo')).toMatchObject({accepted:false});
    await ready();
    expect(await readAccepted()).toEqual(restoredGrowth);
    expect(await sourceAction('redo',false)).toMatchObject({accepted:true});
    await ready();
    const regrown = await readAccepted();
    expect(regrown.data).toEqual(grown.data);
    expect(regrown.schema).toEqual(grown.schema);
    expect(regrown.grid).toEqual(grown.grid);
    expect(regrown.capacity).toEqual(grown.capacity);
    expect(await sourceAction('undo',false)).toMatchObject({accepted:true});
    await ready();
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
