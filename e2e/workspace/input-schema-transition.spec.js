const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { waitForOwnerReady } = require('../../test-support/readiness');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const { getComponentByType } = require('../../test-support/componentCatalog');
const { activateToolbarSection } = require('../helpers/uiDriver');

for (const type of ['box','scatter','line']) {
  test(type+' empty input transition retains owner and replays edits across editor lifetimes', async ({page,browser,baseURL}) => {
    test.setTimeout(150000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html');
    await openComponentFromWelcome(page,getComponentByType(type),{first:true,loadExample:true});
    const sibling=await page.evaluate(()=>{const t=Main.session.getActiveTab();return {id:t.id,data:t.payload.data};});
    await openComponentFromWelcome(page,getComponentByType(type),{first:false});
    const id=await page.evaluate(()=>Main.session.getActiveTab().id);
    const ready=()=>waitForOwnerReady(page,{type,expectedTabId:id,requireIdle:true});
    await ready();
    const root=page.locator('#'+type+'Page:not([hidden])');
    const notes=root.locator('.shared-notes');
    if(!(await notes.locator('.shared-notes__editor').isVisible())) await notes.locator(':scope > summary').click();
    await notes.locator('.shared-notes__editor').fill('Input transition note');
    await notes.locator('.shared-notes__editor').press('Tab');
    expect(await page.evaluate(type=>Shared.colorSchemes.applyToActiveTab(type,'normal-dark',{colorMode:'replace'}),type)).toBe(true);
    await ready();
    const read=()=>page.evaluate(()=>{
      const t=Main.session.getActiveTab(),g=Shared.hot.__tabTablePools[t.type].byTab[t.id].instance;
      const source=g.getSummarySourcePayload(),p=Components[t.type].getPayload({tabId:t.id});
      const c=t.type==='box'?0:t.type==='scatter'?2:1;
      const cell=source?Shared.summaryData.createSourceReader(source.schema):null;
      const role=cell?cell.roleCoordinate(cell.headerRows,cell.blocks[0].firstColumn,0):{row:1,column:c};
      return {id:t.id,title:t.title,count:Main.session.workspaceState.tabs.length,
        schema:source?.schema||null,value:g.getSourceData()[role.row]?.[role.column]??'',
        notes:p.config.notes,palette:p.config.colorScheme,
        hasInput:g.hasEnteredInput(),matrix:source?.matrix||p.data,
        managerKeys:Object.keys(g).filter(k=>/DataViewsManager$/.test(k))};
    });
    const edit=async value=>{
      await page.evaluate(value=>{
        const t=Main.session.getActiveTab(),g=Shared.hot.__tabTablePools[t.type].byTab[t.id].instance;
        const source=g.getSummarySourcePayload(),c=t.type==='box'?0:t.type==='scatter'?2:1;
        const reader=source?Shared.summaryData.createSourceReader(source.schema):null;
        const pos=reader?reader.roleCoordinate(reader.headerRows,reader.blocks[0].firstColumn,0):{row:1,column:c};
        g.setDataAtCell(pos.row,pos.column,value,'edit');
        Shared.undoManager.flushPendingTransactions('transition-test',{tabId:t.id});
      },value);
      await ready();
    };
    const history=async(direction,schema,value)=>{
      expect(await page.evaluate(direction=>Shared.undoManager[direction](),direction)).toBe(true);
      await ready();
      const state=await read();
      expect(state.id).toBe(id);
      expect(state.schema?.layout||null).toBe(schema);
      expect(state.value).toBe(value);
    };
    const raw=await read();
    expect(raw.hasInput).toBe(false);
    await edit(17); expect((await read()).value).toBe(17);
    await edit(''); expect((await read()).hasInput).toBe(false);
    await activateToolbarSection(page,type,'Data');
    await root.getByRole('button',{name:'Summary data',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Summary table',exact:true});
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button',{name:'Apply',exact:true}).click();
    await expect(dialog).toBeHidden();
    await ready();
    const summary=await read();
    expect(summary.id).toBe(id);
    expect(summary.count).toBe(raw.count);
    expect(summary.title).toBe(raw.title);
    expect(summary.notes).toEqual(raw.notes);
    expect(summary.palette).toBe(raw.palette);
    expect(summary.managerKeys).toEqual([]);
    const layout=summary.schema.layout;
    await edit(23); expect((await read()).value).toBe(23);
    await history('undo',layout,'');
    await history('undo',null,'');
    await history('undo',null,17);
    await history('redo',null,'');
    await history('redo',layout,'');
    await history('redo',layout,23);
    await history('undo',layout,'');
    await activateToolbarSection(page,type,'Data');
    await root.getByRole('button',{name:'Raw values',exact:true}).click();
    await ready();
    expect((await read()).schema).toBeNull();
    if(type==='line'){
      await expect.poll(()=>page.evaluate(()=>{
        const t=Main.session.getActiveTab(),g=Shared.hot.__tabTablePools[t.type].byTab[t.id].instance;
        const api=g.gridApi;
        const col=api.getColumnState().find(c=>c.colId==='c0');
        return {pinned:col?.pinned??null,def:api.getColumnDef('c0')?.pinned??null,format:t.payload.config.tableFormat};
      })).toEqual({pinned:'left',def:'left',format:'single'});
    }
    expect((await read()).count).toBe(raw.count);
    await history('undo',layout,'');
    // Reopen the transitioned workspace through the actual archive reader.
    const expected=await read();
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const fresh=await browser.newContext({baseURL});
    try{
      const reopened=await fresh.newPage();
      await installLocalCdnOverrides(reopened);await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(reopened);
      const restored=await reopened.evaluate(()=>{
        const t=Main.session.getActiveTab(),g=Shared.hot.__tabTablePools[t.type].byTab[t.id].instance;
        const p=Components[t.type].getPayload({tabId:t.id});
        return {schema:g.getSummarySourceSchema(),matrix:g.getSummarySourcePayload().matrix,
          title:t.title,notes:p.config.notes,palette:p.config.colorScheme};
      });
      expect(restored).toEqual({schema:expected.schema,matrix:expected.matrix,title:expected.title,notes:expected.notes,palette:expected.palette});
    }finally{await fresh.close();}
    await page.locator('.workspace-tab[data-tab-id="'+sibling.id+'"]').click();
    await waitForOwnerReady(page,{type,expectedTabId:sibling.id,requireIdle:true});
    expect(await page.evaluate(()=>Main.session.getActiveTab().payload.data)).toEqual(sibling.data);
  });
}

test('Box grouped transitions preserve compatible display and protect populated sources', async ({page}) => {
  test.setTimeout(150000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
  await openComponentFromWelcome(page,getComponentByType('box'),{first:true});
  const id=await page.evaluate(()=>Main.session.getActiveTab().id);
  const ready=()=>waitForOwnerReady(page,{type:'box',expectedTabId:id,requireIdle:true});
  await ready();
  const root=page.locator('#boxPage:not([hidden])');
  const read=()=>page.evaluate(()=>{
    const t=Main.session.getActiveTab(),g=Shared.hot.getOwnedTable(t),p=Components.box.getPayload({tabId:t.id});
    return {id:t.id,schema:g.getSummarySourceSchema(),matrix:g.getSummarySourcePayload()?.matrix,display:p.config.summaryDisplay};
  });
  const apply=async(button,title='Summary table',action='Apply')=>{
    await activateToolbarSection(page,'box','Data');
    await button.click();
    const dialog=page.getByRole('dialog',{name:title,exact:true});
    await dialog.getByRole('button',{name:action,exact:true}).click();
    await expect(dialog).toBeHidden();
  };
  await apply(root.getByRole('button',{name:'Summary data',exact:true}));
  await ready();
  await page.getByRole('combobox',{name:'Displayed uncertainty'}).selectOption('ci');
  await ready();
  const single=await read();
  expect(single.schema.layout).toBe('column');
  expect(single.display.metric).toBe('ci');
  await apply(root.getByRole('button',{name:'Grouped',exact:true}));
  await ready();
  const grouped=await read();
  expect(grouped.id).toBe(id);
  expect(grouped.schema.layout).toBe('grouped');
  expect(grouped.display).toEqual(single.display);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  await ready();
  expect(await read()).toEqual(single);
  expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
  await ready();
  expect(await read()).toEqual(grouped);
  await page.evaluate(()=>{
    const t=Main.session.getActiveTab(),g=Shared.hot.getOwnedTable(t);
    const r=Shared.summaryData.createSourceReader(g.getSummarySourceSchema());
    const pos=r.roleCoordinate(r.headerRows,r.blocks[0].firstColumn,0);
    g.setDataAtCell(pos.row,pos.column,17,'edit');
    Shared.undoManager.flushPendingTransactions('transition-test',{tabId:t.id});
  });
  await ready();
  const populated=await read();
  await apply(root.getByRole('button',{name:'Single',exact:true}),'New summary table','Create table');
  await expect.poll(()=>page.evaluate(()=>Main.session.getActiveTab().id)).not.toBe(id);
  await page.locator('.workspace-tab[data-tab-id="'+id+'"]').click();
  await ready();
  expect(await read()).toEqual(populated);
});

test('Box structural history restores deleted column presentation after input editor replacement', async ({page}) => {
  test.setTimeout(150000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
  await openComponentFromWelcome(page,getComponentByType('box'),{first:true});
  const id=await page.evaluate(()=>Main.session.getActiveTab().id);
  const ready=()=>waitForOwnerReady(page,{type:'box',expectedTabId:id,requireIdle:true});
  await ready();
  const before=await page.evaluate(()=>{
    const t=Main.session.getActiveTab(),g=Shared.hot.getOwnedTable(t);
    g.setDataAtCell(1,2,17,'edit');
    Shared.undoManager.flushPendingTransactions('transition-test',{tabId:t.id});
    Components.box.__testHooks.persistTraceShapeStyle(2,{fill:'#123456'});
    return {value:g.getSourceData()[1][2],style:Components.box.getPayload({tabId:t.id}).config.shapeStyles[2]};
  });
  expect(before.value).toBe(17);
  expect(before.style.fill).toBe('#123456');
  expect(await page.evaluate(()=>{
    const t=Main.session.getActiveTab(),g=Shared.hot.getOwnedTable(t);
    g.spliceSourceColumns(2,1,false);
    return g.hasEnteredInput();
  })).toBe(false);
  await ready();
  await activateToolbarSection(page,'box','Data');
  await page.locator('#boxPage:not([hidden])').getByRole('button',{name:'Summary data',exact:true}).click();
  await page.getByRole('dialog',{name:'Summary table',exact:true}).getByRole('button',{name:'Apply',exact:true}).click();
  await ready();
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  await ready();
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  await ready();
  expect(await page.evaluate(()=>{
    const t=Main.session.getActiveTab(),g=Shared.hot.getOwnedTable(t);
    return {value:g.getSourceData()[1][2],style:Components.box.getPayload({tabId:t.id}).config.shapeStyles[2]};
  })).toEqual(before);
});

test('Empty raw source with a derived view must create an independent summary owner', async ({page}) => {
  test.setTimeout(150000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
  await openComponentFromWelcome(page,getComponentByType('box'),{first:true});
  const id=await page.evaluate(()=>Main.session.getActiveTab().id);
  await waitForOwnerReady(page,{type:'box',expectedTabId:id,requireIdle:true});
  const initial=await page.evaluate(()=>{
    const t=Main.session.getActiveTab(),g=Shared.hot.getOwnedTable(t);
    const m=Object.entries(g).find(([key,value])=>/DataViewsManager$/.test(key)&&value?.createDerivedView)?.[1];
    if(!m) throw new Error('Missing owner DataViews manager');
    const result=m.applyTransform({type:'identity'},{title:'Derived',activate:false,transformOptions:{headerRows:1,startCol:0}});
    return {created:result.ok,count:m.getViewCount(),empty:!g.hasEnteredInput(),replace:Main.tabs.canReplaceInputSource(t.id)};
  });
  expect(initial).toEqual({created:true,count:2,empty:true,replace:false});
  await activateToolbarSection(page,'box','Data');
  await page.locator('#boxPage:not([hidden])').getByRole('button',{name:'Summary data',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'New summary table',exact:true});
  await dialog.getByRole('button',{name:'Create table',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>Main.session.getActiveTab().id)).not.toBe(id);
  await page.locator('.workspace-tab[data-tab-id="'+id+'"]').click();
  await waitForOwnerReady(page,{type:'box',expectedTabId:id,requireIdle:true});
  expect(await page.evaluate(()=>{
    const t=Main.session.getActiveTab(),g=Shared.hot.getOwnedTable(t);
    const m=Object.entries(g).find(([key,value])=>/DataViewsManager$/.test(key)&&value?.getViewCount)?.[1];
    return {count:m?.getViewCount(),schema:g.getSummarySourceSchema(),empty:!g.hasEnteredInput()};
  })).toEqual({count:2,schema:null,empty:true});
});
