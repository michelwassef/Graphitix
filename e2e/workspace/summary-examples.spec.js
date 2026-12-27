const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { waitForOwnerReady } = require('../../test-support/readiness');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const { getComponentByType } = require('../../test-support/componentCatalog');

const cases = [
  ['box','column','mean','sd'], ['box','grouped','median','se-median'],
  ['scatter','xy','mean','sem'], ['scatter','xy-labelled','median','limits'],
  ['line','xy','estimate','se']
];

async function ownerSnapshot(page){
  return page.evaluate(()=>{
    const tab = Main.session.getActiveTab();
    const grid = Shared.hot.__tabTablePools[tab.type].byTab[tab.id].instance;
    const payload = Components[tab.type].getPayload({tabId:tab.id});
    return {id:tab.id,type:tab.type,source:grid.getSummarySourcePayload(),notes:payload.config.notes};
  });
}

for(const [type,layout,center,uncertainty] of cases){
  test(type+' '+layout+' summary example: owner, history and archive',async ({page,browser,baseURL})=>{
    test.setTimeout(150000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html');
    await openComponentFromWelcome(page,getComponentByType(type),{first:true,loadExample:true});
    const sibling = await page.evaluate(()=>{
      const tab=Main.session.getActiveTab();
      return {id:tab.id,data:tab.payload.data};
    });
    const schema = {layout,datasets:8,format:{version:1,kind:'summary',center,uncertainty,sampleSize:true},
      ...(type==='box'?{orientation:'rows'}:{}),...(layout==='grouped'?{conditionsPerGroup:4}:{})};
    expect(await page.evaluate(async schema=>Main.tabs.createIndependentInputTab(Main.session.getActiveTab().id,schema,{rows:schema.orientation?1:52}),schema)).toBe(true);
    const id=await page.evaluate(()=>Main.session.getActiveTab().id);
    const ready=()=>waitForOwnerReady(page,{type,expectedTabId:id,requireIdle:true});
    await ready();
    const before=await ownerSnapshot(page);
    const root=page.locator(`#${type}Page[data-workspace-tab-id="${id}"]`);
    const button=root.locator('[data-plot-example-action]');
    await expect(button).toBeVisible();
    await button.click();
    await ready();
    const after=await ownerSnapshot(page);
    const expected=await page.evaluate(({type,schema})=>Shared.exampleDatasets.getSummary(type,schema),{type,schema});
    expect(after.source.schema).toEqual(expected.schema);
    expect(after.source.matrix.slice(0,expected.matrix.length)).toEqual(expected.matrix);
    expect(after.source.matrix.slice(expected.matrix.length).every(row=>row.every(value=>value===''))).toBe(true);
    const noteText=await page.evaluate(()=>document.querySelector('#'+Main.session.getActiveTab().type+'Page .shared-notes__editor').textContent);
    expect(noteText).toBe(expected.notes);
    expect(after.notes.text).toBe(await page.evaluate(text=>Shared.notes.fromPlainText(text),expected.notes));
    expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
    await ready();
    expect(await ownerSnapshot(page)).toEqual(before);
    expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
    await ready();
    expect(await ownerSnapshot(page)).toEqual(after);
    await page.locator('.workspace-tab[data-tab-id="'+sibling.id+'"]').click();
    await waitForOwnerReady(page,{type,expectedTabId:sibling.id,requireIdle:true});
    expect(await page.evaluate(()=>Main.session.getActiveTab().payload.data)).toEqual(sibling.data);
    await page.locator('.workspace-tab[data-tab-id="'+id+'"]').click();
    await ready();
    expect(await ownerSnapshot(page)).toEqual(after);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const fresh=await browser.newContext({baseURL});
    try{
      const reopened=await fresh.newPage();
      await installLocalCdnOverrides(reopened);
      await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(reopened);
      const restored=await ownerSnapshot(reopened);
      expect(restored.source).toEqual(after.source);
      expect(restored.notes).toEqual(after.notes);
    }finally{await fresh.close();}
  });
}
