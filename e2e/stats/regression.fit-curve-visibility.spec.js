'use strict';
const {test,expect}=require('@playwright/test');
const {openComponentFromWelcome,waitForDocumentOpenComplete}=require('../helpers/workspaceDriver');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {waitForComponentOwnerReady}=require('../helpers/contractWaits');
const {buildWorkspaceArchive,openWorkspaceArchiveBuffer}=require('../helpers/archiveDriver');
const {registerIssueCollectors}=require('../helpers/diagnostics');

for(const type of ['scatter','line']){
  test(type+' per-series fit visibility preserves analysis, owner history and cold reopen',async({page,browser,baseURL})=>{
    test.setTimeout(150000);
    const issues=registerIssueCollectors(page);
    const component={type,pageId:type+'Page'};
    const ready=p=>waitForComponentOwnerReady(p,type,{requireMountedRoot:true,requireIdle:true,timeout:30000});
    const active=p=>p.evaluate(()=>Main.session.getActiveTab().id);
    const payload=p=>p.evaluate(type=>Components[type].getPayload(),type);
    const configField=type==='scatter'?'labelStyles':'seriesStyles';
    const trendId=type==='scatter'?'scatterShowLine':'lineShowTrendLine';
    const trendSelector=type==='scatter'?'#scatterPlot svg path[data-scatter-overlay="trend"]':'#linePlot svg path[data-line-overlay-key="trend"]';
    const menu='#'+type+'RegressionOverlayMenu';
    const toggle=p=>p.locator(menu+' [data-fit-curve-key="group:0"]');
    const paths=p=>p.locator('#'+type+'Page:not([hidden]) '+trendSelector);
    async function setup(first){
      await openComponentFromWelcome(page,component,{first});
      await ready(page);
      await page.evaluate(async type=>{
        const payload=Components[type].getPayload();
        payload.data=[
          ...(type==='scatter'?[['Labels','Time','Drug','','Vehicle','']]:[['Time','Drug','','Vehicle','']]),
          ...[[1,11,12,34,32],[2,17,19,29,27],[3,25,27,21,19],[4,32,31,12,14],[5,38,39,7,8]].map(row=>type==='scatter'?['',...row]:row)
        ];
        Object.assign(payload.config,{tableFormat:'grouped',replicates:2,
          ...(type==='scatter'?{graphType:'scatter',showGroupedReplicatePoints:true,showErrorBars:false}:{viewMode:'2d'})});
        for(const field of ['prismXYPresentation','prismDatasetPresentation','prismDatasetIds'])delete payload.config[field];
        const tab=Main.session.getActiveTab();
        Main.session.assignTabPayload(tab,payload,{reason:'fit-visibility-witness'});
        await Components[type].loadFromPayload(payload,{tabId:tab.id,reason:'fit-visibility-witness'});
      },type);
      await ready(page);
      await page.locator('#'+type+'RegressionMode').selectOption('linear');
      await page.locator('#'+type+'ComputeStats').click();
      await expect(page.locator('#'+type+'StatsStatus')).toContainText('Statistics up to date.',{timeout:40000});
      await ready(page);
      await page.locator('#'+type+'RegressionOverlayButton').click();
      await page.locator('#'+trendId).check();
      await expect(paths(page)).toHaveCount(2,{timeout:30000});
      await expect(toggle(page)).toBeChecked();
      return active(page);
    }
    await installLocalCdnOverrides(page);
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    const a=await setup(true);
    const before=await payload(page);
    await toggle(page).uncheck();
    await expect(paths(page)).toHaveCount(1,{timeout:30000});
    await ready(page);
    const hidden=await payload(page);
    expect(hidden.data).toEqual(before.data);
    expect(hidden.config.stats).toEqual(before.config.stats);
    expect(hidden.config[configField]['group:0'].fitCurveVisible).toBe(false);
    expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
    await expect(paths(page)).toHaveCount(2,{timeout:30000});
    await expect(toggle(page)).toBeChecked();
    expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
    await expect(paths(page)).toHaveCount(1,{timeout:30000});
    await expect(toggle(page)).not.toBeChecked();
    await page.keyboard.press('Escape');
    const b=await setup(false);
    expect(b).not.toBe(a);
    await expect(paths(page)).toHaveCount(2);
    await page.keyboard.press('Escape');
    await page.locator('.workspace-tab[data-tab-id="'+a+'"]').click();
    await ready(page);
    await expect(paths(page)).toHaveCount(1,{timeout:30000});
    await page.locator('#'+type+'RegressionOverlayButton').click();
    await expect(toggle(page)).not.toBeChecked();
    await page.keyboard.press('Escape');
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const fresh=await browser.newContext({baseURL});
    try{
      const reopened=await fresh.newPage();
      await installLocalCdnOverrides(reopened);
      await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(reopened);
      await ready(reopened);
      await expect(paths(reopened)).toHaveCount(1,{timeout:30000});
      const restored=await payload(reopened);
      expect(restored.data).toEqual(hidden.data);
      expect(restored.config[configField]['group:0'].fitCurveVisible).toBe(false);
      await reopened.locator('#'+type+'RegressionOverlayButton').click();
      await expect(toggle(reopened)).not.toBeChecked();
      await toggle(reopened).check();
      await expect(paths(reopened)).toHaveCount(2,{timeout:30000});
    }finally{await fresh.close();}
    expect(issues.critical).toEqual([]);
  });
}
