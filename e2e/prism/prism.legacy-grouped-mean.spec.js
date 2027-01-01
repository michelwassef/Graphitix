'use strict';
const { clickWorkspaceTab } = require('../helpers/uiDriver');
const fs = require('node:fs');
const { test, expect } = require('@playwright/test');
const { privateWitnessUnavailable } = require('../helpers/privateWitness');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');

for (const variable of ['GRAPHITIX_PRISM_LEGACY_MEAN_PZFX', 'GRAPHITIX_PRISM_LEGACY_MEAN_MODERN']) {
  test(variable + ' imports the native grouped individual values and mean lines', async ({page, browser, baseURL}, testInfo) => {
    test.skip(privateWitnessUnavailable(variable),
      '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires the genuine legacy grouped-mean witness');
    test.setTimeout(180000);
    const file = process.env[variable];
    const original = fs.readFileSync(file);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1600,height:1000});
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(file);
    await waitForDocumentOpenComplete(page);
    await page.waitForFunction(() => !Main.session.workspaceState.prismImportOperation?.active
      && Main.session.workspaceState.tabs.filter(t => t.prismBinding?.graphId).length === 2, null, {timeout:60000});
    const owners = target => target.evaluate(() => Main.session.workspaceState.tabs.filter(t => t.prismBinding?.graphId)
      .map(t => ({id:t.id,title:t.title,graphId:t.prismBinding.graphId,type:t.type,
        data: Main.session.linkedDatasetStore.get(t.datasetId)?.cells, config:t.payload.config})));
    const verify = async (target, capture = false) => {
      const tabs = await owners(target);
      expect(tabs).toHaveLength(2);
      for (const [index, owner] of tabs.entries()) {
        expect(owner.type).toBe('box');
        expect(owner.config.graphType).toBe('strip');
        expect(owner.config.individualSummary).toBe('mean-point');
        if(await target.evaluate(()=>Main.session.getActiveTab().id)!==owner.id){
          await clickWorkspaceTab(target, owner.id);
        }
        await waitForComponentOwnerReady(target,'box',{expectedTabId:owner.id,requireIdle:true,requirePublished:true,requireMountedRoot:true});
        await expect(target.locator('#boxGraphType')).toHaveValue('strip');
        await expect(target.locator('#boxIndividualSummary')).toHaveValue('mean-point');
        expect(await target.locator('#boxPlot svg').count()).toBeGreaterThan(0);
        if(capture)await target.screenshot({path:testInfo.outputPath('grouped-'+index+'.png')});
      }
      return tabs.map(({graphId,title,data,config})=>({graphId,title,data,graphType:config.graphType,summary:config.individualSummary}));
    };
    const before = await verify(page,true);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const context=await browser.newContext({baseURL});
    try{
      const reopened=await context.newPage();
      await installLocalCdnOverrides(reopened);
      await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'box'});
      await waitForDocumentOpenComplete(reopened);
      expect(await verify(reopened)).toEqual(before);
    }finally{await context.close();}
    expect(errors).toEqual([]);
    expect(fs.readFileSync(file)).toEqual(original);
  });
}
