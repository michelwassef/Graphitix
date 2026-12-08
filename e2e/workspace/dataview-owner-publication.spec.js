const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { waitForOwnerReady } = require('../../test-support/readiness');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const { getComponentByType } = require('../../test-support/componentCatalog');

async function activeId(page) {
  return page.evaluate(() => Main.session.getActiveTab().id);
}
async function ownerSnapshot(page, id) {
  return page.evaluate(id => {
    const owner = Main.session.workspaceState.tabs.find(tab => tab.id === id);
    const grid = Shared.hot.getOwnedTable(owner);
    const manager = grid && Object.entries(grid).find(([key, value]) => /DataViewsManager$/.test(key) && value?.serialize)?.[1];
    return { payload: owner.payload?.dataViews || null, live: manager?.serialize({includeData:true}) || null,
      raw: owner.payload?.data || grid?.getSourceData() || null, dirty: owner.payloadDirty };
  }, id);
}
for (const type of ['box','scatter','line']) {
  for (const populated of [false,true]) {
    test(type+' '+(populated?'populated':'empty')+' derived view survives ordinary owner switching and archive reopening', async ({page,browser,baseURL}) => {
      test.setTimeout(180000);
      await installLocalCdnOverrides(page);
      await page.goto('/index.html');
      await openComponentFromWelcome(page,getComponentByType(type),{first:true,loadExample:populated});
      const id=await activeId(page);
      await waitForOwnerReady(page,{type,expectedTabId:id,requireIdle:true});
      await openComponentFromWelcome(page,getComponentByType(type),{first:false});
      const sibling=await activeId(page);
      await waitForOwnerReady(page,{type,expectedTabId:sibling,requireIdle:true});
      await page.evaluate(()=>{
        const t=Main.session.getActiveTab(),g=Shared.hot.getOwnedTable(t);
        g.setDataAtCell(1,t.type==='box'?0:t.type==='scatter'?2:1,101,'edit');
        Shared.undoManager.flushPendingTransactions('sibling-fixture',{tabId:t.id});
      });
      await waitForOwnerReady(page,{type,expectedTabId:sibling,requireIdle:true});
      const siblingBefore=await ownerSnapshot(page,sibling);
      await page.locator('.workspace-tab[data-tab-id="'+id+'"]').click();
      await waitForOwnerReady(page,{type,expectedTabId:id,requireIdle:true});
      const created=await page.evaluate(populated=>{
        const t=Main.session.getActiveTab(),g=Shared.hot.getOwnedTable(t);
        const m=Object.entries(g).find(([key,value])=>/DataViewsManager$/.test(key)&&value?.applyTransform)?.[1];
        const result=m.applyTransform({type:populated?'add':'identity',...(populated?{value:3}:{})},
          {title:'Owner transform',activate:false,transformOptions:{headerRows:1,startCol:t.type==='box'?0:t.type==='scatter'?2:1}});
        if(!result.ok) throw new Error(result.error);
        return {id:result.view.id, data:result.view.data, dirty:t.payloadDirty, liveCount:m.getViewCount(),payloadCount:t.payload.dataViews?.views.length||1};
      },populated);
      expect(created.liveCount).toBe(2);
      expect(created.dirty).toBe(true);
      await page.locator('.workspace-tab[data-tab-id="'+sibling+'"]').click();
      await waitForOwnerReady(page,{type,expectedTabId:sibling,requireIdle:true});
      const siblingAfter=await ownerSnapshot(page,sibling);
      expect(siblingAfter.raw).toEqual(siblingBefore.raw);
      expect(siblingAfter.live.views.map(v=>v.id)).toEqual(['raw']);
      expect(siblingAfter.payload).toBeNull();
      await page.locator('.workspace-tab[data-tab-id="'+id+'"]').click();
      await waitForOwnerReady(page,{type,expectedTabId:id,requireIdle:true});
      const restored=await ownerSnapshot(page,id);
      expect(restored.live.views.find(v=>v.id===created.id)?.data).toEqual(created.data);
      expect(restored.payload.views.find(v=>v.id===created.id)?.data).toEqual(created.data);
      // Verify active-view selection and removal use the same publication contract.
      await page.evaluate(id=>{
        const g=Shared.hot.getOwnedTable(Main.session.getActiveTab());
        const m=Object.entries(g).find(([key,value])=>/DataViewsManager$/.test(key)&&value?.activateView)?.[1];
        if(!m.activateView(id)) throw new Error('View activation failed');
      },created.id);
      await waitForOwnerReady(page,{type,expectedTabId:id,requireIdle:true});
      const title=await page.evaluate(()=>Main.session.getActiveTab().title);
      const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
      const fresh=await browser.newContext({baseURL});
      try{
        const reopened=await fresh.newPage();
        await installLocalCdnOverrides(reopened);
        await reopened.goto('/index.html');
        await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
        await waitForDocumentOpenComplete(reopened);
        // Archive hydration may allocate new runtime tab IDs. Find the
        // original graph by its persisted title and component, never a stale ID.
        const reopenedId=await reopened.evaluate(({type,title})=>{
          const matches=Main.session.workspaceState.tabs.filter(t=>t.type===type && t.title===title);
          if(matches.length!==1) throw new Error('Expected exactly one reopened owner: '+title);
          return matches[0].id;
        },{type,title});
        if(await activeId(reopened)!==reopenedId) await reopened.locator('.workspace-tab[data-tab-id="'+reopenedId+'"]').click();
        await waitForOwnerReady(reopened,{type,expectedTabId:reopenedId,requireIdle:true});
        const restored=await ownerSnapshot(reopened,reopenedId);
        expect(restored.live.activeViewId).toBe(created.id);
        expect(restored.live.views.find(v=>v.id===created.id)?.data).toEqual(created.data);
      }finally{await fresh.close();}
      await page.evaluate(id=>{
        const g=Shared.hot.getOwnedTable(Main.session.getActiveTab());
        const m=Object.entries(g).find(([key,value])=>/DataViewsManager$/.test(key)&&value?.removeView)?.[1];
        if(!m.removeView(id)) throw new Error('View removal failed');
      },created.id);
      await page.locator('.workspace-tab[data-tab-id="'+sibling+'"]').click();
      await waitForOwnerReady(page,{type,expectedTabId:sibling,requireIdle:true});
      await page.locator('.workspace-tab[data-tab-id="'+id+'"]').click();
      await waitForOwnerReady(page,{type,expectedTabId:id,requireIdle:true});
      const removed=await ownerSnapshot(page,id);
      expect(removed.live.views.map(v=>v.id)).toEqual(['raw']);
      expect(removed.payload).toBeNull();
    });
  }
}

test('DataView publication addresses the exact registered owner and rejects mismatched managers', async ({page}) => {
  test.setTimeout(120000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
  await openComponentFromWelcome(page,getComponentByType('box'),{first:true,loadExample:true});
  const first=await activeId(page);
  await waitForOwnerReady(page,{type:'box',expectedTabId:first,requireIdle:true});
  await openComponentFromWelcome(page,getComponentByType('box'),{first:false,loadExample:true});
  const second=await activeId(page);
  await waitForOwnerReady(page,{type:'box',expectedTabId:second,requireIdle:true});
  const check=await page.evaluate(first=>{
    const a=Main.session.workspaceState.tabs.find(t=>t.id===first),b=Main.session.getActiveTab();
    const ga=Shared.hot.getOwnedTable(a),gb=Shared.hot.getOwnedTable(b);
    const ma=ga.__boxDataViewsManager,mb=gb.__boxDataViewsManager;
    const beforeB=b.userRevision;
    const rejected=Shared.hot.markOwnedDataViewsMutation(ga,mb,'invalid-manager');
    const beforeA=a.userRevision;
    const result=ma.applyTransform({type:'add',value:3},{activate:false,transformOptions:{headerRows:1,startCol:0}});
    if(!result.ok) throw new Error(result.error);
    return {rejected,deltaA:a.userRevision-beforeA,deltaB:b.userRevision-beforeB,id:result.view.id,data:result.view.data};
  },first);
  expect(check.rejected).toBe(false);
  expect(check.deltaA).toBe(1);
  expect(check.deltaB).toBe(0);
  await page.locator('.workspace-tab[data-tab-id="'+first+'"]').click();
  await waitForOwnerReady(page,{type:'box',expectedTabId:first,requireIdle:true});
  const restored=await ownerSnapshot(page,first);
  expect(restored.live.views.find(v=>v.id===check.id)?.data).toEqual(check.data);
});
