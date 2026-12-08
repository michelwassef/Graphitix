'use strict';
const {test,expect}=require('@playwright/test');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {openComponentFromWelcome,waitForDocumentOpenComplete}=require('../helpers/workspaceDriver');
const {waitForOwnerReady}=require('../../test-support/readiness');
const {buildWorkspaceArchive,openWorkspaceArchiveBuffer,parseWorkspaceArchive}=require('../helpers/archiveDriver');
const {getComponentByType}=require('../../test-support/componentCatalog');
const schema={layout:'xy',datasets:2,format:{version:1,kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true}};
const matrix=[['X','Valid series','','','Invalid series','',''],...Array.from({length:8},(_,i)=>
  [i,2+1.5*i+.2*Math.sin(i),.5,4,i===0?'invalid':3+i,.5,4])];
while(matrix.length<53) matrix.push(Array(7).fill(''));
for(const type of ['scatter','line']){
  test(type+' independent fit failures retain sibling estimates and archive reports',async({page,browser,baseURL})=>{
    test.setTimeout(150000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html');
    await openComponentFromWelcome(page,getComponentByType(type),{first:true,loadExample:true});
    const make=async(m)=>{
      expect(await page.evaluate(async({schema,matrix})=>Main.tabs.createIndependentInputTab(Main.session.getActiveTab().id,schema,{rows:52,matrix}),{schema,matrix:m})).toBe(true);
      const id=await page.evaluate(()=>Main.session.getActiveTab().id);
      await waitForOwnerReady(page,{type,expectedTabId:id,requireIdle:true,requirePublished:true});
      return id;
    };
    const a=await make(matrix);
    const selectStats=async(p)=>{
      const root=p.locator('#'+type+'Page:not([hidden])');
      const tab=root.getByRole('tab',{name:'Statistics',exact:true});
      if(await tab.count())await tab.click({timeout:15000});
      return root;
    };
    const compute=async(p,unit='individual')=>{
      const root=await selectStats(p);
      await root.locator('#'+type+'RegressionMode').selectOption('linear');
      await root.locator('#'+type+'ObservationUnit').selectOption(unit);
      await expect(root.locator('#'+type+'ComputeStats')).toBeEnabled({timeout:20000});
      await root.locator('#'+type+'ComputeStats').click();
      await expect(root.locator('#'+type+'StatsStatus')).toContainText('Statistics up to date.',{timeout:35000});
      return root;
    };
    const read=p=>p.evaluate(type=>{
      const t=Main.session.getActiveTab(), c=Components[type].getPayload({tabId:t.id}).config;
      if(type==='scatter')return c.stats.precomputedStats?.groupedSeriesStats?.map(e=>({label:e.label,
        failure:e.stats.fitResult?.fitOutcome,coefficients:e.stats.regression?.coefficients}));
      return c.regression.seriesSummaries.map(e=>({label:e.name,failure:e.summary?.fitOutcome,
        coefficients:e.summary?.ok===false?undefined:e.summary?.coefficients}));
    },type);
    const root=await compute(page);
    await expect(root.locator('#'+type+'StatsResults')).toContainText('Fit unavailable');
    await expect(root.locator('#'+type+'StatsResults')).toContainText('Valid series');
    await expect(root.locator('#'+type+'StatsResults')).toContainText('Invalid series');
    const before=await read(page);
    expect(before).toHaveLength(2);
    expect(before[0].coefficients).toHaveLength(2);
    expect(before[1].failure.estimation).toBe('failed');
    expect(before[1].coefficients).toBeUndefined();
    const allValid=matrix.map((row,i)=>i>0&&i<9?[row[0],row[1],'','',i*i+.4*Math.sin(i),'','']:row.slice());
    const b=await make(allValid);
    await compute(page);
    const unavailable=await read(page);
    expect(unavailable.every(row=>row.failure?.estimation==='failed')).toBe(true);
    await compute(page,'mean');
    const other=await read(page);
    expect(other[0].coefficients).toHaveLength(2);
    expect(other[1].coefficients).toHaveLength(2);
    expect(other[1].failure).toBeUndefined();
    await page.locator('.workspace-tab[data-tab-id="'+a+'"]').click();
    await waitForOwnerReady(page,{type,expectedTabId:a,requireIdle:true,requirePublished:true});
    expect(await read(page)).toEqual(before);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const parsed=await parseWorkspaceArchive(page,archive.base64);
    const saved=[a,b].map(id=>parsed.session.tabs.find(t=>t.archiveRuntimeTabId===id));
    expect(saved.every(Boolean)).toBe(true);
    expect(new Set(saved.map(t=>t.title)).size).toBe(2);
    for(const [tab,expected] of [[saved[0],before],[saved[1],other]]){
      const c=tab.payload.config;
      const actual=type==='scatter'?c.stats.precomputedStats.groupedSeriesStats.map(e=>({label:e.label,failure:e.stats.fitResult?.fitOutcome,coefficients:e.stats.regression?.coefficients})):c.regression.seriesSummaries.map(e=>({label:e.name,failure:e.summary?.fitOutcome,coefficients:e.summary?.ok===false?undefined:e.summary?.coefficients}));
      expect(actual).toEqual(expected);
    }
    const fresh=await browser.newContext({baseURL});
    try{
      const reopened=await fresh.newPage();
      await installLocalCdnOverrides(reopened);
      await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(reopened);
      const tabs=await reopened.evaluate(titles=>Main.session.workspaceState.tabs.filter(t=>titles.includes(t.title)).map(t=>({id:t.id,title:t.title})),saved.map(t=>t.title));
      expect(tabs).toHaveLength(2);
      for(const [index,expected] of [[0,before],[1,other]]){
        const id=tabs.find(t=>t.title===saved[index].title).id;
        if(await reopened.evaluate(()=>Main.session.getActiveTab().id)!==id)await reopened.locator('.workspace-tab[data-tab-id="'+id+'"]').click();
        await waitForOwnerReady(reopened,{type,expectedTabId:id,requireIdle:true,requirePublished:true});
        await expect.poll(()=>read(reopened),{timeout:20000}).toEqual(expected);
      }
    }finally{await fresh.close();}
  });
}
