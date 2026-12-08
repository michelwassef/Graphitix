const {test,expect}=require('@playwright/test');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {openComponentFromWelcome,waitForDocumentOpenComplete}=require('../helpers/workspaceDriver');
const {selectReplicateMode,clickExampleButton,activateTab}=require('../helpers/uiDriver');
const {saveWorkspaceArchive,openWorkspaceArchive}=require('../helpers/archiveDriver');
const {waitForComponentOwnerReady}=require('../helpers/contractWaits');
for(const type of ['scatter','line']) test(`${type}: explicit grouped XY comparisons`,async({page},info)=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:1600,height:1100});
 const errors=[];page.on('pageerror',error=>errors.push(String(error)));
 await installLocalCdnOverrides(page);
 await page.goto('/index.html',{waitUntil:'domcontentloaded'});
 await openComponentFromWelcome(page,{type,pageId:type+'Page'},{first:true});
 await selectReplicateMode(page,type,'grouped');
 await clickExampleButton(page,type);
 await waitForComponentOwnerReady(page,type,{requireIdle:true});
 const root=page.locator('#'+type+'Page:not([hidden])');
 const control=root.locator('#'+type+'ComparisonIntent');
 const compute=root.locator('#'+type+'ComputeStats');
 const status=root.locator('#'+type+'StatsStatus');
 const results=root.locator('#'+type+'StatsResults');
 await expect(control).toBeVisible();
 await expect(control).toHaveValue('none');
 await compute.click();await expect(status).toContainText('Statistics up to date',{timeout:30000});
 await expect(results.getByText('Between-dataset comparisons',{exact:true})).toHaveCount(0);
 await control.selectOption('pairwiseSlopes');
 await compute.click();await expect(status).toContainText('Statistics up to date',{timeout:30000});
 await expect(results.getByText('Between-dataset comparisons',{exact:true})).toBeVisible();
 await expect(results.getByText('Holm-adjusted p',{exact:true})).toBeVisible();
 await root.locator('.stats-analysis-settings').screenshot({path:info.outputPath(type+'-wide.png')});
 await page.setViewportSize({width:760,height:900});
 await root.locator('.stats-analysis-settings').screenshot({path:info.outputPath(type+'-narrow.png')});
 await control.selectOption('none');await compute.click();await expect(status).toContainText('Statistics up to date',{timeout:30000});
 await expect(results.getByText('Between-dataset comparisons',{exact:true})).toHaveCount(0);
 expect(errors).toEqual([]);
});


for (const type of ['scatter','line']) {
  test(type+': analysis settings and computed comparisons remain owner-local after switch and reopen', async ({page},info) => {
    test.setTimeout(180000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1600,height:1100});
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    const root=page.locator('#'+type+'Page:not([hidden])');
    const control=id=>root.locator('#'+type+id);
    const alpha=control('StatsInferenceControls').locator('[data-stats-inference-key="alpha"]');
    const results=control('StatsResults');
    const capture=()=>page.evaluate(component=>{
      const tab=Main.session.getActiveTab();
      const p=Components[component].getPayload();
      const root=Shared.workspaceTabs.getMountedRoot(tab.id,component);
      const read=id=>root.querySelector('#'+component+id)?.value;
      const config=component==='line'?p.config.regression:p.config.stats;
      return {id:tab.id,intent:read('ComparisonIntent'),confidence:Number(read('ConfidenceLevel')),
        alpha:Number(root.querySelector('#'+component+'StatsInferenceControls [data-stats-inference-key="alpha"]').value),
        storedIntent:config.comparisonIntent,
        storedAlpha:Shared.statsInference.getAlpha({tabId:tab.id}),
        result:root.querySelector('#'+component+'StatsResults').textContent.replace(/\s+/g,' ').trim()};
    },type);
    async function create(first,intent,confidence,level){
      await openComponentFromWelcome(page,{type,pageId:type+'Page'},{first});
      await selectReplicateMode(page,type,'grouped');
      await clickExampleButton(page,type);
      await waitForComponentOwnerReady(page,type,{requireIdle:true});
      await control('ComparisonIntent').selectOption(intent);
      await control('ConfidenceLevel').fill(String(confidence));
      await control('ConfidenceLevel').press('Tab');
      await alpha.fill(String(level));
      await alpha.press('Tab');
      await control('ComputeStats').click();
      await expect(control('StatsStatus')).toContainText('Statistics up to date',{timeout:30000});
      await expect(results.getByText('Between-dataset comparisons',{exact:true})).toBeVisible();
      const value=await capture();
      expect(value).toMatchObject({intent,confidence,alpha:level,storedIntent:intent,storedAlpha:level});
      return value;
    }
    const a=await create(true,'pairwiseSlopes',90,.01);
    await page.evaluate(component=>{
      const tab=Main.session.getActiveTab();
      const root=Shared.workspaceTabs.getMountedRoot(tab.id,component);
      window.__staleXYFields=[
        [root.querySelector('#'+component+'ComparisonIntent'),'none'],
        [root.querySelector('#'+component+'ConfidenceLevel'),'99'],
        [root.querySelector('#'+component+'StatsInferenceControls [data-stats-inference-key="alpha"]'),'.2']
      ];
    },type);
    const b=await create(false,'common',99,.1);
    expect(a.id).not.toBe(b.id);
    expect(a.result).not.toBe(b.result);
    await page.evaluate(()=>{
      for(const [field,value] of window.__staleXYFields){
        field.value=value;
        field.dispatchEvent(new Event('change',{bubbles:true}));
      }
      delete window.__staleXYFields;
    });
    await expect.poll(capture).toEqual(b);
    await activateTab(page,a.id,type,{requireMountedRoot:true});
    await expect.poll(capture,{timeout:30000}).toEqual(a);
    const archive=info.outputPath(type+'-comparison-owners.graph');
    await saveWorkspaceArchive(page,archive,{scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE'});
    await openWorkspaceArchive(page,archive,{componentType:type,timeout:60000});
    await waitForDocumentOpenComplete(page);
    const reopened=await page.evaluate(component=>Main.session.workspaceState.tabs.filter(t=>t.type===component).map(t=>t.id),type);
    expect(reopened).toHaveLength(2);
    for(const [i,saved] of [a,b].entries()){
      await activateTab(page,reopened[i],type,{requireMountedRoot:true});
      await expect.poll(capture,{timeout:30000}).toEqual({...saved,id:reopened[i]});
      await expect(control('StatsStatus')).toContainText('Statistics up to date');
    }
  });
}
