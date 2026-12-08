'use strict';
const {test,expect}=require('@playwright/test');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {openComponentFromWelcome,waitForDocumentOpenComplete}=require('../helpers/workspaceDriver');
const {waitForOwnerReady}=require('../../test-support/readiness');
const {buildWorkspaceArchive,openWorkspaceArchiveBuffer}=require('../helpers/archiveDriver');
const {getComponentByType}=require('../../test-support/componentCatalog');
const schema={layout:'xy',datasets:1,format:{version:1,kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true}};
const matrix=[['X','Response','',''],[.01,2,.1,4],[1,3,.2,5],[10,5,.3,6],[0,6,.4,7],[-2,7,.5,8]];
while(matrix.length<53) matrix.push(Array(4).fill(''));
for(const type of ['scatter','line']){
  test(type+' linked summary X computation is read-only and restores from its source',async({page,browser,baseURL})=>{
    test.setTimeout(150000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html');
    await openComponentFromWelcome(page,getComponentByType(type),{first:true,loadExample:true});
    expect(await page.evaluate(async({schema,matrix})=>Main.tabs.createIndependentInputTab(Main.session.getActiveTab().id,schema,{rows:52,matrix}),{schema,matrix})).toBe(true);
    const source=await page.evaluate(()=>Main.session.getActiveTab().id);
    await waitForOwnerReady(page,{type,expectedTabId:source,requireIdle:true,requirePublished:true});
    await page.locator('#'+type+'Page:not([hidden])').getByRole('tab',{name:'Data',exact:true}).click();
    await page.getByRole('button',{name:'Create linked log10(X) summary graph',exact:true}).click({timeout:15000});
    await expect.poll(()=>page.evaluate(()=>Main.session.getActiveTab().dataBindings?.[0]?.computed?.version)).toBe(2);
    const target=await page.evaluate(()=>Main.session.getActiveTab().id);
    await waitForOwnerReady(page,{type,expectedTabId:target,requireIdle:true,requirePublished:true});
    const snapshot=()=>page.evaluate(()=>{
      const tab=Main.session.getActiveTab(), hot=Shared.hot.getOwnedTable(tab);
      return {id:tab.id, datasetId:tab.datasetId,readOnly:hot.__dataViewsReadOnly,rows:hot.getData().slice(0,6).map(row=>row.slice(0,4))};
    });
    let computed=await snapshot();
    expect(computed.readOnly).toBe(true);
    expect(computed.rows.slice(1).map(row=>row[0])).toEqual([-2,0,1,'','']);
    await page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(1,0,99,'edit'));
    expect((await snapshot()).rows[1][0]).toBe(-2);
    await page.locator('.workspace-tab[data-tab-id="'+source+'"]').click();
    await waitForOwnerReady(page,{type,expectedTabId:source,requireIdle:true});
    expect((await snapshot()).readOnly).toBe(false);
    expect((await snapshot()).datasetId).toBe(computed.datasetId);
    await page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(1,0,100,'edit'));
    await expect.poll(async()=>(await snapshot()).rows[1][0]).toBe(100);
    await page.locator('.workspace-tab[data-tab-id="'+target+'"]').click();
    await waitForOwnerReady(page,{type,expectedTabId:target,requireIdle:true});
    await expect.poll(async()=>(await snapshot()).rows[1][0]).toBe(2);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const fresh=await browser.newContext({baseURL});
    try{
      const reopened=await fresh.newPage();
      await installLocalCdnOverrides(reopened);
      await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(reopened);
      const restored=await reopened.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.dataBindings?.length).map(t=>({
        dataset:t.datasetId, computed:!!t.dataBindings[0].computed, rows:t.payload.data.slice(0,6)
      })));
      expect(restored).toHaveLength(2);
      expect(restored[0].dataset).toBe(restored[1].dataset);
      expect(restored.map(t=>t.computed)).toEqual([false,true]);
      expect(restored[0].rows[1][0]).toBe(100);
      expect(restored[1].rows[1][0]).toBe(2);
    }finally{await fresh.close();}
  });
}
