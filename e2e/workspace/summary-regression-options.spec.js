'use strict';
const {test,expect}=require('@playwright/test');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {openComponentFromWelcome,waitForDocumentOpenComplete}=require('../helpers/workspaceDriver');
const {waitForOwnerReady}=require('../../test-support/readiness');
const {buildWorkspaceArchive,openWorkspaceArchiveBuffer}=require('../helpers/archiveDriver');
const {getComponentByType}=require('../../test-support/componentCatalog');
const schema={layout:'xy',datasets:1,format:{version:1,kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true}};
const matrix=[['X','Response','',''],...Array.from({length:13},(_,i)=>{
  const x=-3+i/2; return [x,2+8/(1+10**((.25-x)*1.1))+.12*Math.sin(i),.15+.02*i,3+i%3];
})];
while(matrix.length<53) matrix.push(Array(4).fill(''));
for(const type of ['scatter','line']){
  test(type+' ordinary summary regression options remain owner-local across archive reopen',async({page,browser,baseURL})=>{
    test.setTimeout(150000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html');
    await openComponentFromWelcome(page,getComponentByType(type),{first:true,loadExample:true});
    const make=async()=>{
      expect(await page.evaluate(async({schema,matrix})=>Main.tabs.createIndependentInputTab(Main.session.getActiveTab().id,schema,{rows:52,matrix}),{schema,matrix})).toBe(true);
      const id=await page.evaluate(()=>Main.session.getActiveTab().id);
      await waitForOwnerReady(page,{type,expectedTabId:id,requireIdle:true,requirePublished:true});
      return id;
    };
    const mode=type==='scatter'?'doseResponse4pl':'linear';
    const a=await make();
    const root=page.locator('#'+type+'Page:not([hidden])');
    const unit=root.locator('#'+type+'ObservationUnit');
    const statsTab=root.getByRole('tab',{name:'Statistics',exact:true});
    const selectStats=async()=>{if(await statsTab.count())await statsTab.click();};
    const payload=()=>page.evaluate(()=>{const t=Main.session.getActiveTab();return Components[t.type].getPayload({tabId:t.id}).config;});
    const compute=async()=>{
      await expect(root.locator('#'+type+'ComputeStats')).toBeEnabled({timeout:20000});
      await root.locator('#'+type+'ComputeStats').click();
      await expect(root.locator('#'+type+'StatsStatus')).toContainText('Statistics up to date.',{timeout:35000});
      return payload();
    };
    await selectStats();
    await root.locator('#'+type+'RegressionMode').selectOption(mode);
    await expect(unit).toBeVisible();
    await expect(unit).toHaveValue('individual');
    await unit.selectOption('mean');
    if(type==='scatter'){
      await root.locator('#scatterFitSpecControls > summary').click();
      const advanced=root.locator('.scatter-fit-advanced-options');
      await expect(advanced).toBeVisible();
      await advanced.locator('summary').click();
      const constraints=root.locator('#scatterParameterConstraintsJson');
      await constraints.fill('{"Bottom":{"fixed":true,"value":0},"Top":{"fixed":true,"value":12}}');
      await constraints.dispatchEvent('change');
    }
    const before=await compute();
    const config=(p)=>type==='scatter'?p.stats:p.regression;
    expect(config(before).summaryObservationUnit).toBe('mean');
    if(type==='scatter')expect(before.regression.fitSpec.parameters.Bottom.value).toBe(0);
    const results=root.locator('#'+type+'StatsResults');
    await expect(results).toContainText('Number of means');
    if(type==='scatter')await expect(results).toContainText('Bottom');
    await make();
    await selectStats();
    await root.locator('#'+type+'RegressionMode').selectOption(mode);
    await expect(unit).toHaveValue('individual');
    const other=await compute();
    expect(config(other).summaryObservationUnit).toBe('individual');
    await expect(results).toContainText('Total N');
    if(type==='scatter')expect(other.regression.fitSpec.parameters).toBeUndefined();
    await page.locator('.workspace-tab[data-tab-id="'+a+'"]').click();
    await waitForOwnerReady(page,{type,expectedTabId:a,requireIdle:true});
    await selectStats();
    await expect(unit).toHaveValue('mean');
    const current=await payload();
    expect(config(current).summaryObservationUnit).toBe('mean');
    if(type==='scatter')expect(current.regression.fitSpec.parameters).toEqual(before.regression.fitSpec.parameters);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const fresh=await browser.newContext({baseURL});
    try{
      const reopened=await fresh.newPage();
      await installLocalCdnOverrides(reopened);
      await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(reopened);
      const restored=await reopened.evaluate(type=>Main.session.workspaceState.tabs.filter(t=>t.type===type && t.payload.config.inputData).map(t=>({
        unit:type==='scatter'?t.payload.config.stats.summaryObservationUnit:t.payload.config.regression.summaryObservationUnit,
        spec:t.payload.config.regression.fitSpec
      })),type);
      expect(restored.map(t=>t.unit)).toEqual(['mean','individual']);
      if(type==='scatter')expect(restored[0].spec.parameters).toEqual(before.regression.fitSpec.parameters);
    }finally{await fresh.close();}
  });
}
