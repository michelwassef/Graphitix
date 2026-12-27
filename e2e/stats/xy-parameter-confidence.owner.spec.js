'use strict';
const {test,expect}=require('@playwright/test');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {openComponentFromWelcome,waitForDocumentOpenComplete}=require('../helpers/workspaceDriver');
const {waitForOwnerReady}=require('../../test-support/readiness');
const {buildWorkspaceArchive,openWorkspaceArchiveBuffer,parseWorkspaceArchive}=require('../helpers/archiveDriver');
const {getComponentByType}=require('../../test-support/componentCatalog');
const schema={layout:'xy',datasets:1,format:{version:1,kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true}};
const rows=Array.from({length:13},(_,i)=>{
  const x=i/2;
  return [x,2+10*Math.exp(-.7*x)+.12*Math.sin(i),.18+.01*i,3+i%3];
});
const matrix=[['X','Response','',''],...rows];
while(matrix.length<53) matrix.push(Array(4).fill(''));

for(const type of ['scatter','line']){
  test(type+' parameter confidence preference survives sibling switching and fresh archive reopening',async({page,browser,baseURL},testInfo)=>{
    test.setTimeout(150000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1920,height:1080});
    await page.goto('/index.html');
    await openComponentFromWelcome(page,getComponentByType(type),{first:true,loadExample:true});
    const owner=p=>p.evaluate(()=>Main.session.getActiveTab().id);
    const ready=(p,id)=>waitForOwnerReady(p,{type,expectedTabId:id,requireIdle:true,requirePublished:true});
    const activate=async(p,id)=>{
      if(await owner(p)!==id)await p.locator('.workspace-tab[data-tab-id="'+id+'"]').click();
      await ready(p,id);
    };
    const stats=async p=>{
      const root=p.locator('#'+type+'Page:not([hidden])');
      const tab=root.getByRole('tab',{name:'Statistics',exact:true});
      if(await tab.count())await tab.click();
      return root;
    };
    const methodControl=root=>root.locator('#'+type+'ParameterConfidenceMethod');
    const showMethod=async root=>{
      await expect(methodControl(root)).toBeVisible();
      if(type==='scatter') await expect(root.locator('#scatterAssociationConfidenceLevel')).toBeHidden();
    };
    const read=p=>p.evaluate(type=>{
      const t=Main.session.getActiveTab(),c=Components[type].getPayload({tabId:t.id}).config;
      const model=type==='scatter'?(c.stats?.precomputedStats?.groupedSeriesStats?.[0]?.stats?.regression
        ||c.stats?.precomputedStats?.regression||c.regression?.summary):c.regression?.seriesSummaries?.[0]?.summary;
      return {preference:type==='scatter'?c.stats.parameterConfidenceMethod:c.regression.parameterConfidenceMethod,
        signature:type==='scatter'?c.stats.contextSignature:c.stats.signature,
        coefficients:model?.coefficients,profile:model?.profileLikelihood,metrics:model?.metrics,
        method:model?.coefficientStats?.[0]?.confidenceMethod};
    },type);
    const compute=async(p,root)=>{
      await expect(root.locator('#'+type+'ComputeStats')).toBeEnabled({timeout:20000});
      await root.locator('#'+type+'ComputeStats').click();
      await expect(root.locator('#'+type+'StatsStatus')).toContainText('Statistics up to date.',{timeout:35000});
      return read(p);
    };
    const make=async()=>{
      expect(await page.evaluate(async({schema,matrix})=>Main.tabs.createIndependentInputTab(Main.session.getActiveTab().id,schema,{rows:52,matrix}),{schema,matrix})).toBe(true);
      const id=await owner(page);await ready(page,id);return id;
    };
    const a=await make();
    let root=await stats(page);
    await root.locator('#'+type+'RegressionMode').selectOption('doseResponse4pl');
    await showMethod(root);
    await expect(methodControl(root)).toHaveValue('auto');
    await expect(methodControl(root).locator('option[value="auto"]')).toHaveText('Automatic (profile likelihood)');
    await root.locator('#'+type+'RegressionMode').selectOption('onePhaseDecay');
    await expect(methodControl(root).locator('option[value="auto"]')).toHaveText('Automatic (Wald)');
    await methodControl(root).selectOption('profile-likelihood');
    const before=await compute(page,root);
    expect(before.preference).toBe('profile-likelihood');
    expect(before.method).toBe('profile-likelihood');
    expect(before.profile.status).toBe('complete');
    expect(before.coefficients).toHaveLength(3);
    await expect(root.locator('#'+type+'StatsResults')).toContainText(/profil/i);
    await page.screenshot({path:testInfo.outputPath('profile-summary.png')});
    await root.locator('#'+type+'RegressionMode').selectOption('linear');
    await expect(methodControl(root)).toBeHidden();
    await root.locator('#'+type+'RegressionMode').selectOption('onePhaseDecay');
    await showMethod(root);
    await expect(methodControl(root)).toHaveValue('profile-likelihood');
    expect((await compute(page,root)).signature).toBe(before.signature);
    const b=await make();root=await stats(page);
    await root.locator('#'+type+'RegressionMode').selectOption('onePhaseDecay');
    await showMethod(root);
    await expect(methodControl(root)).toHaveValue('auto');
    await methodControl(root).selectOption('wald');
    const other=await compute(page,root);
    expect(other.preference).toBe('wald');
    expect(other.method).toBe('wald');
    expect(other.profile??null).toBeNull();
    expect(other.signature).not.toBe(before.signature);
    expect(other.coefficients).toEqual(before.coefficients);
    await activate(page,a);root=await stats(page);await showMethod(root);
    await expect(methodControl(root)).toHaveValue('profile-likelihood');
    await expect.poll(()=>read(page)).toEqual(before);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const parsed=await parseWorkspaceArchive(page,archive.base64);
    const saved=[a,b].map(id=>parsed.session.tabs.find(t=>t.archiveRuntimeTabId===id));
    expect(saved.every(Boolean)).toBe(true);
    const fresh=await browser.newContext({baseURL});
    try{
      const reopened=await fresh.newPage();await installLocalCdnOverrides(reopened);await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(reopened);
      const tabs=await reopened.evaluate(titles=>Main.session.workspaceState.tabs.filter(t=>titles.includes(t.title)).map(t=>({id:t.id,title:t.title})),saved.map(t=>t.title));
      for(const [index,expected] of [[0,before],[1,other]]){
        const id=tabs.find(t=>t.title===saved[index].title).id;
        await activate(reopened,id);
        const reopenedRoot=await stats(reopened);await showMethod(reopenedRoot);
        await expect(methodControl(reopenedRoot)).toHaveValue(expected.preference);
        await expect.poll(()=>read(reopened),{timeout:20000}).toEqual(expected);
      }
      // Old archives did not carry the durable preference. Do not silently
      // adopt a new-owner default during recursive payload hydration.
      const legacy=await reopened.evaluate(async ({saved,type})=>{
        const cfg=saved.payload.config;
        if(type==='scatter') delete cfg.stats.parameterConfidenceMethod;
        else delete cfg.regression.parameterConfidenceMethod;
        for(const section of [cfg.stats,cfg.regression]){
          if(section?.fitSpec) delete section.fitSpec.parameterConfidenceMethod;
        }
        delete saved.archiveRenderCache;
        delete saved.previewMarkup;
        const blob=await Shared.graphArchive.buildArchiveBlob({scope:'workspace',activeIndex:0,useWorker:false,tabs:[saved]});
        return Array.from(new Uint8Array(await blob.arrayBuffer()));
      },{saved:saved[1],type});
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(legacy),{componentType:type});
      await waitForDocumentOpenComplete(reopened);
      await ready(reopened,await owner(reopened));
      const legacyRoot=await stats(reopened);
      await showMethod(legacyRoot);
      await expect(methodControl(legacyRoot)).toHaveValue('wald');
      await expect.poll(()=>read(reopened)).toEqual(other);
    }finally{await fresh.close();}
  });
}


for(const type of ['scatter','line']){
  test(type+' independent OLS curve confidence preserves coefficient inference and owner archives',async({page,browser,baseURL})=>{
    test.setTimeout(150000);
    await installLocalCdnOverrides(page);await page.setViewportSize({width:1920,height:1080});
    await page.goto('/index.html');
    await openComponentFromWelcome(page,getComponentByType(type),{first:true,loadExample:true});
    const owner=p=>p.evaluate(()=>Main.session.getActiveTab().id);
    const ready=(p,id)=>waitForOwnerReady(p,{type,expectedTabId:id,requireIdle:true,requirePublished:true});
    const activate=async(p,id)=>{
      if(await owner(p)!==id)await p.locator('.workspace-tab[data-tab-id="'+id+'"]').click();
      await ready(p,id);
    };
    const stats=async p=>{
      const root=p.locator('#'+type+'Page:not([hidden])');
      const tab=root.getByRole('tab',{name:'Statistics',exact:true});if(await tab.count())await tab.click();
      return root;
    };
    const level=root=>root.locator('#'+type+'CurveConfidenceLevel');
    const read=p=>p.evaluate(type=>{
      const t=Main.session.getActiveTab(),c=Components[type].getPayload({tabId:t.id}).config;
      const model=type==='scatter'?(c.stats?.precomputedStats?.groupedSeriesStats?.[0]?.stats?.regression
        ||c.stats?.precomputedStats?.regression||c.regression?.summary):c.regression?.seriesSummaries?.[0]?.summary;
      return {preference:c.regression.curveConfidenceLevel??null,
        signature:type==='scatter'?c.stats.contextSignature:c.stats.signature,
        coefficients:model?.coefficients,coefficientStats:model?.coefficientStats,
        intervals:model?.intervals?.summary,curveAlpha:model?.intervals?.alpha};
    },type);
    const compute=async(p,root)=>{
      await expect(root.locator('#'+type+'ComputeStats')).toBeEnabled({timeout:20000});
      await root.locator('#'+type+'ComputeStats').click();
      await expect(root.locator('#'+type+'StatsStatus')).toContainText('Statistics up to date.',{timeout:35000});
      return read(p);
    };
    const set=async(root,value)=>{
      await expect(level(root)).toBeVisible();await level(root).fill(value);await level(root).press('Tab');
    };
    const raw=await owner(page);await ready(page,raw);
    let root=await stats(page);await root.locator('#'+type+'RegressionMode').selectOption('linear');
    await expect(level(root)).toHaveValue('');
    const baseline=await compute(page,root);
    expect(baseline.coefficientStats?.length).toBeGreaterThan(0);
    expect(baseline.curveAlpha).toBeCloseTo(.05,10);
    await set(root,'90');const edited=await compute(page,root);
    expect(edited.preference).toBe(90);expect(edited.curveAlpha).toBeCloseTo(.1,10);
    expect(edited.coefficients).toEqual(baseline.coefficients);
    expect(edited.coefficientStats).toEqual(baseline.coefficientStats);
    expect(edited.intervals).not.toEqual(baseline.intervals);expect(edited.signature).not.toBe(baseline.signature);
    expect(await page.evaluate(async({schema,matrix})=>Main.tabs.createIndependentInputTab(Main.session.getActiveTab().id,schema,{rows:52,matrix}),{schema,matrix})).toBe(true);
    const entered=await owner(page);await ready(page,entered);root=await stats(page);
    await root.locator('#'+type+'RegressionMode').selectOption('linear');
    await expect(level(root)).toHaveValue('');
    const typedBefore=await compute(page,root);
    await set(root,'99');const typed=await compute(page,root);
    expect(typed.preference).toBe(99);expect(typed.curveAlpha).toBeCloseTo(.01,10);
    expect(typed.coefficients).toEqual(typedBefore.coefficients);
    expect(typed.coefficientStats).toEqual(typedBefore.coefficientStats);
    expect(typed.intervals).not.toEqual(typedBefore.intervals);
    await root.locator('#'+type+'RegressionMode').selectOption('onePhaseDecay');
    await expect(level(root)).toBeHidden();
    await root.locator('#'+type+'RegressionMode').selectOption('linear');
    await expect(level(root)).toHaveValue('99');
    expect((await compute(page,root)).signature).toBe(typed.signature);
    await activate(page,raw);root=await stats(page);
    await expect(level(root)).toHaveValue('90');await expect.poll(()=>read(page)).toEqual(edited);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const parsed=await parseWorkspaceArchive(page,archive.base64);
    const saved=[raw,entered].map(id=>parsed.session.tabs.find(t=>t.archiveRuntimeTabId===id));
    const fresh=await browser.newContext({baseURL});
    try{
      const reopened=await fresh.newPage();await installLocalCdnOverrides(reopened);await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(reopened);
      const tabs=await reopened.evaluate(titles=>Main.session.workspaceState.tabs.filter(t=>titles.includes(t.title)).map(t=>({id:t.id,title:t.title})),saved.map(t=>t.title));
      for(const [index,expected] of [[0,edited],[1,typed]]){
        const id=tabs.find(t=>t.title===saved[index].title).id;await activate(reopened,id);
        const reopenedRoot=await stats(reopened);await expect(level(reopenedRoot)).toHaveValue(String(expected.preference));
        await expect.poll(()=>read(reopened),{timeout:20000}).toEqual(expected);
      }
    }finally{await fresh.close();}
  });
}
