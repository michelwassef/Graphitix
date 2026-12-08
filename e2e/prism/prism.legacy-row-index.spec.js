'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const { externalFixtureUnavailable } = require('../helpers/privateWitness');

async function snapshot(page){
  const owner=await page.evaluate(()=>Main.session.getActiveTab().id);
  await waitForComponentOwnerReady(page,'line',{expectedTabId:owner,requireIdle:true,requirePublished:true,requireMountedRoot:true});
  await expect(page.locator('#linePlot svg')).toBeVisible();
  return page.evaluate(()=>{
    const t=Main.session.getActiveTab();
    const cells=Main.session.linkedDatasetStore.get(t.datasetId).cells;
    return {type:t.type,title:t.title,graphId:t.prismBinding.graphId,cells,
      dataOnly:t.prismBinding.sourceTableOnly===true,
      seriesStyles:t.payload.config.seriesStyles,
      markers:[...document.querySelectorAll('#linePlot [data-line-point-interaction]')]
        .map(e=>({position:e.getAttribute('data-line-point-interaction'),fill:e.getAttribute('fill')})),
      paths:[...document.querySelectorAll('#linePlot path[data-line-style-role="line"][data-series]:not([data-plot-point="1"]):not([data-line-overlay])')]
        .map(e=>({connection:e.dataset.lineConnection,display:getComputedStyle(e).display}))};
  });
}
for(const filename of ['03-original.pzfx','03-modern.prism']){
  test(`native row-index marker graph survives cold reopen: ${filename}`,async({page,browser,baseURL},testInfo)=>{
    const root=process.env.GRAPHITIX_PRISM_ROW_INDEX_DIR;
    test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_ROW_INDEX_DIR',root),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Requires genuine native row-index witnesses');
    test.setTimeout(180000);
    const file=path.join(root,filename);
    const bytes=await fs.readFile(file);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1920,height:1080});
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(file);
    await page.waitForFunction(()=>Main.session.workspaceState.sourceDocuments.length>0,null,{timeout:60000});
    await page.waitForFunction(()=>!Main.session.workspaceState.prismImportOperation?.active,null,{timeout:60000});
    await waitForDocumentOpenComplete(page);
    const initial=await snapshot(page);
    expect(initial).toMatchObject({type:'line',dataOnly:false});
    expect(initial.graphId).toBeTruthy();
    expect(initial.cells).toHaveLength(1051);
    expect(initial.markers).toHaveLength(1050);
    expect(initial.paths).toEqual([{connection:'disconnected',display:'none'}]);
    await page.screenshot({path:testInfo.outputPath('original.png')});
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const context=await browser.newContext({baseURL});
    try{
      const restored=await context.newPage();
      await installLocalCdnOverrides(restored);
      await restored.setViewportSize({width:1920,height:1080});
      await restored.goto('/index.html');
      await openWorkspaceArchiveBuffer(restored,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'line'});
      await waitForDocumentOpenComplete(restored);
      expect(await snapshot(restored)).toEqual(initial);
    }finally{await context.close();}
    expect(await fs.readFile(file)).toEqual(bytes);
  });
}
