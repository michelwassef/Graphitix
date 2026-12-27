'use strict';
const {test,expect}=require('@playwright/test');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {openComponentFromWelcome}=require('../helpers/workspaceDriver');
const {waitForOwnerReady}=require('../../test-support/readiness');
const {getComponentByType}=require('../../test-support/componentCatalog');
test('linked creation preserves prior source history and exact target identity across undo and redo',async({page},testInfo)=>{
  test.setTimeout(150000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/index.html');
  await openComponentFromWelcome(page,getComponentByType('scatter'),{first:true,loadExample:true});
  const source=await page.evaluate(()=>Main.session.getActiveTab().id);
  await waitForOwnerReady(page,{type:'scatter',expectedTabId:source,requireIdle:true,requirePublished:true});
  const snapshot=()=>page.evaluate(()=>{
    const tab=Main.session.getActiveTab(),table=Shared.hot.getOwnedTable(tab);
    const record=tab.datasetId && Main.session.linkedDatasetStore.get(tab.datasetId);
    const axes=record ? {sourceId:record.id,revision:record.revision,rowIds:record.rowIds,columnIds:record.columnIds,
      nextRowId:record.nextRowId,nextColumnId:record.nextColumnId} : tab.payload.sourceAxes;
    return {id:tab.id,dataset:tab.datasetId,axes,rows:table.getData().slice(0,4),tabs:Main.session.workspaceState.tabs.map(t=>t.id)};
  });
  const initial=await snapshot();
  await page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(1,1,123,'edit'));
  await expect.poll(async()=>(await snapshot()).rows[1][1]).toBe(123);
  const edited=await snapshot();
  const selector='.workspace-tab[data-tab-id="'+source+'"]';
  await page.locator(selector).click({button:'right'});
  await page.locator('#tabContextCreateLinked').click();
  await page.locator('[data-linked-type="scatter"]').click();
  await expect.poll(async()=>(await snapshot()).id).not.toBe(source);
  const target=await page.evaluate(()=>Main.session.getActiveTab().id);
  await waitForOwnerReady(page,{type:'scatter',expectedTabId:target,requireIdle:true,requirePublished:true});
  await expect.poll(()=>page.evaluate(()=>Main.session.workspaceState.documentOperation?.active===true)).toBe(false);
  const linked=await snapshot();
  expect(linked.dataset).toBe(edited.axes.sourceId);
  expect(linked.axes).toMatchObject({sourceId:edited.axes.sourceId,revision:edited.axes.revision,
    rowIds:edited.axes.rowIds,columnIds:edited.axes.columnIds,nextRowId:edited.axes.nextRowId,nextColumnId:edited.axes.nextColumnId});
  expect(linked.rows[1][1]).toBe(123);
  await page.screenshot({path:testInfo.outputPath('linked.png')});
  expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),target)).toBe(true);
  await waitForOwnerReady(page,{type:'scatter',expectedTabId:source,requireIdle:true});
  expect((await snapshot()).tabs).toEqual(initial.tabs);
  expect((await snapshot()).dataset).toBeFalsy();
  expect((await snapshot()).axes).toMatchObject(linked.axes);
  expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),source)).toBe(true);
  expect((await snapshot()).rows[1][1]).toBe(initial.rows[1][1]);
  expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),source)).toBe(true);
  expect((await snapshot()).rows[1][1]).toBe(123);
  expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),source)).toBe(true);
  await waitForOwnerReady(page,{type:'scatter',expectedTabId:target,requireIdle:true});
  const relinked=await snapshot();
  expect(relinked.axes.revision).toBeGreaterThan(linked.axes.revision);
  expect(relinked).toEqual({...linked,axes:{...linked.axes,revision:relinked.axes.revision}});
  // A new edit after undo discards the parked target and its history.
  expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),target)).toBe(true);
  await page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(1,1,456,'edit'));
  await expect.poll(async()=>(await snapshot()).rows[1][1]).toBe(456);
  expect(await page.evaluate(id=>!!Shared.hot.__tabTablePools.scatter?.byTab?.[id],target)).toBe(false);
  expect(await page.evaluate(id=>Shared.undoManager.canRedo({tabId:id}),source)).toBe(false);
  await page.locator(selector).click({button:'right'});
  await page.locator('#tabContextCreateLinked').click();
  await page.locator('[data-linked-type="scatter"]').click();
  await expect.poll(async()=>(await snapshot()).id).not.toBe(source);
  const sibling=await page.evaluate(()=>Main.session.getActiveTab().id);
  await waitForOwnerReady(page,{type:'scatter',expectedTabId:sibling,requireIdle:true,requirePublished:true});
  await expect.poll(()=>page.evaluate(()=>Main.session.workspaceState.documentOperation?.active===true)).toBe(false);
  const sharedSource=(await snapshot()).dataset;
  await page.locator(selector).click({button:'right'});
  await page.locator('#tabContextUnlink').click();
  await page.locator(selector).click();
  await waitForOwnerReady(page,{type:'scatter',expectedTabId:source,requireIdle:true});
  const fork=await snapshot();
  expect(fork.dataset).toBeNull();
  expect(fork.axes.sourceId).not.toBe(sharedSource);
  expect(fork.axes.revision).toBe(0);
  expect(fork.rows[1][1]).toBe(456);
  expect(await page.evaluate(id=>Shared.undoManager.getTabHistoryInfo({tabId:id}).labels.filter(label=>label.startsWith('table:')),source)).toEqual([]);
  await page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(1,1,789,'edit'));
  await expect.poll(async()=>(await snapshot()).rows[1][1]).toBe(789);
  expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),source)).toBe(true);
  expect((await snapshot()).rows[1][1]).toBe(456);
  expect((await snapshot()).axes.sourceId).toBe(fork.axes.sourceId);
  expect(await page.evaluate(id=>Main.session.linkedDatasetStore.get(id).cells[1][1],sharedSource)).toBe(456);
});

for(const type of ['line','scatter']){
  test(`${type} linked topology replay cannot resurrect a retired scientific receipt`,async({page})=>{
    test.setTimeout(150000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html');
    await openComponentFromWelcome(page,getComponentByType(type),{first:true,loadExample:true});
    const source=await page.evaluate(()=>Main.session.getActiveTab().id);
    const ready=(component,id)=>waitForOwnerReady(page,{type:component,expectedTabId:id,requireIdle:true,requirePublished:true});
    await ready(type,source);
    const create=async component=>{
      const previous=await page.evaluate(()=>Main.session.workspaceState.tabs.map(tab=>tab.id));
      await page.locator(`.workspace-tab[data-tab-id="${source}"]`).click({button:'right'});
      await page.locator('#tabContextCreateLinked').click();
      const option=page.locator(`[data-linked-type="${component}"]`);
      await expect(option).toBeEnabled();
      await option.click();
      await expect.poll(()=>page.evaluate(ids=>!ids.includes(Main.session.getActiveTab()?.id),previous)).toBe(true);
      await expect.poll(()=>page.evaluate(()=>Main.session.workspaceState.documentOperation?.active===true)).toBe(false);
      const id=await page.evaluate(()=>Main.session.getActiveTab().id);
      expect(id).not.toBe(source);
      await ready(component,id);
      return id;
    };
    // The source is already shared when the second linked graph is created.
    // Its retirement/restore does not demote or repromote the dataset.
    const peer=await create(type);
    const target=await create(type);
    expect(target).not.toBe(peer);
    const initial=await page.evaluate(({source,peer,target})=>{
      const api=Main.session;
      const get=id=>api.workspaceState.tabs.find(tab=>tab.id===id);
      const owner=get(target),sibling=get(peer),origin=get(source);
      const scopes=['all','xy-fit','xy-prediction'];
      window.__topologyReceiptWitness={owner,sibling,origin,
        receipts:scopes.map(scope=>api.captureDerivedPublicationOwner(owner,{scope})),
        siblingReceipt:api.captureDerivedPublicationOwner(sibling,{scope:'xy-fit'})};
      return {data:owner.payload.data,datasetId:owner.datasetId,
        revision:api.linkedDatasetStore.get(owner.datasetId).revision,
        valid:window.__topologyReceiptWitness.receipts.map(api.isDerivedPublicationCurrent)};
    },{source,peer,target});
    expect(initial.valid).toEqual([true,true,true]);
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),target)).toBe(true);
    await ready(type,source);
    const read=()=>page.evaluate(()=>{
      const api=Main.session,{owner,siblingReceipt,receipts}=window.__topologyReceiptWitness;
      return {live:api.workspaceState.tabs.includes(owner),
        sameOwner:api.workspaceState.tabs.find(tab=>tab.id===owner.id)===owner,
        datasetId:owner.datasetId,revision:api.linkedDatasetStore.get(owner.datasetId).revision,
        data:owner.payload.data,valid:receipts.map(api.isDerivedPublicationCurrent),
        siblingValid:api.isDerivedPublicationCurrent(siblingReceipt)};
    });
    expect(await read()).toMatchObject({live:false,sameOwner:false,valid:[false,false,false],siblingValid:true});
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),source)).toBe(true);
    await ready(type,target);
    expect(await read()).toEqual({...initial,live:true,sameOwner:true,valid:[false,false,false],siblingValid:true});
    expect(await page.evaluate(()=>{
      const api=Main.session,owner=window.__topologyReceiptWitness.owner;
      return ['all','xy-fit','xy-prediction'].map(scope=>api.isDerivedPublicationCurrent(api.captureDerivedPublicationOwner(owner,{scope})));
    })).toEqual([true,true,true]);
  });
}
