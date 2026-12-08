'use strict';
const fs=require('node:fs');
const JSZip=require('jszip');
const {installPrismCopyProbe,exportPrismCopy}=require('../helpers/prismCopyDriver');
const {privateWitnessUnavailable}=require('../helpers/privateWitness');
const {externalFixtureUnavailable}=require('../helpers/privateWitness');
const {test,expect}=require('@playwright/test');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {waitForDocumentOpenComplete}=require('../helpers/workspaceDriver');
const {waitForOwnerReady}=require('../../test-support/readiness');
const {buildWorkspaceArchive,openWorkspaceArchiveBuffer}=require('../helpers/archiveDriver');
const fixture=process.env.GRAPHITIX_PRISM_PONE_FIXTURE;
test('native log summary fit is recomputed by the ordinary owner and survives reopening',async({page,browser,baseURL})=>{
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_PONE_FIXTURE',fixture),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External PONE source required.');
  test.setTimeout(240000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  await waitForDocumentOpenComplete(page);
  const owners=()=>page.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.prismBinding?.graphId).map(t=>({id:t.id,title:t.title})));
  await expect.poll(async()=>(await owners()).length,{timeout:100000}).toBeGreaterThanOrEqual(23);
  const tabs=await owners();
  const a=tabs.find(t=>t.title==='Fig 2a'),b=tabs.find(t=>t.title==='Fig 2b');
  expect(a).toBeTruthy();expect(b).toBeTruthy();
  const ninth=tabs.find(t=>t.title==='Fig 9b');
  expect(ninth).toBeTruthy();
  const activate=async(p,t)=>{
    if(await p.evaluate(()=>Main.session.getActiveTab().id)!==t.id)await p.locator('.workspace-tab[data-tab-id="'+t.id+'"]').click();
    await waitForOwnerReady(p,{type:'scatter',expectedTabId:t.id,requireIdle:true,requirePublished:true});
  };
  const read=p=>p.evaluate(()=>{
    const tab=Main.session.getActiveTab();
    const c=Components.scatter.getPayload({tabId:tab.id}).config;
    const model=c.stats?.precomputedStats?.groupedSeriesStats?.[0]?.stats?.regression;
    const svg=document.querySelector('#scatterPage:not([hidden]) svg[data-cartesian-axis-length-x]');
    const length=axis=>Number(svg?.getAttribute('data-cartesian-axis-length-'+axis));
    return {fitSpec:c.regression.fitSpec,unit:c.stats.summaryObservationUnit,
      showLine:c.showLine,computed:tab.dataBindings[0].computed,
      coefficients:model?.coefficients,metrics:model?.metrics,
      axis:{broken:c.axis.brokenAxis.x,length:{x:length('x'),y:length('y')},origin:c.originMode,stroke:c.axis.strokeWidth,
        trendStroke:[...svg.querySelectorAll('path[data-scatter-overlay="trend"]')].map(path=>Number(path.getAttribute('stroke-width'))),
        bounds:[c.axis.manualMinX,c.axis.manualMaxX],marks:c.axis.additionalTicks.x.map(m=>[m.value,m.label]),angle:c.axis.xLabelAngle}};
  });
  const result=async(p,t)=>{
    await activate(p,t);
    await expect.poll(async()=>(await read(p)).coefficients?.length,{timeout:30000}).toBe(4);
    return read(p);
  };
  const first=await result(page,a);
  expect(first.axis.bounds).toEqual([-9,2]);
  expect(Math.abs(first.axis.length.x-623.84)).toBeLessThan(1.5);
  expect(Math.abs(first.axis.length.y-384)).toBeLessThan(1.5);
  expect(first.axis.origin).toBe('lower');
  expect(first.axis.stroke).toBeCloseTo(2.8744,8);
  expect(first.axis.trendStroke).toHaveLength(1);
  expect(first.axis.trendStroke[0]).toBeCloseTo(4.7896,8);
  expect(first.axis.broken).toEqual({enabled:true,segments:[
    {start:-9,end:-4,lengthWeight:184,tickInterval:2,tickStart:-9,gapAfterPx:18.24,showRegularTicks:false},
    {start:-3,end:2,lengthWeight:3601,tickInterval:1,tickStart:0,showRegularTicks:false}
  ]});
  expect(first.axis.marks).toEqual([[-9,'0'],[-3,'0.001'],[-2.5,'0.003'],[-2,'0.01'],[-1.5,'0.03'],[-1,'0.1'],[-0.5,'0.3'],[0,'1'],[0.5,'3'],[1,'10'],[1.5,'30'],[2,'100']]);
  expect(first.axis.angle).toBe(-90);
  expect(first.computed.version).toBe(2);
  expect(first.unit).toBe('individual');
  expect(first.fitSpec.xScale).toBe('log10');
  expect(first.metrics.degreesOfFreedom).toBe(36);
  expect(first.metrics.sse).toBeCloseTo(.3412891334731062,9);
  [ .12388762737658826,.883418876813877,-1.002228753396125,1.3789850994406563].forEach((value,i)=>expect(first.coefficients[i]).toBeCloseTo(value,4));
  const second=await result(page,b);
  expect(second.fitSpec.parameters).toEqual({Bottom:{fixed:true,value:0},Top:{fixed:true,value:100}});
  expect(second.coefficients.slice(0,2)).toEqual([0,100]);
  const ninthResult=await result(page,ninth);
  const ninthModels=await page.evaluate(()=>{
    const tab=Main.session.getActiveTab();
    const c=Components.scatter.getPayload({tabId:tab.id}).config;
    return c.stats.precomputedStats.groupedSeriesStats.map(entry=>entry.stats.regression);
  });
  expect(ninthModels).toHaveLength(2);
  expect(ninthModels.every(model=>model?.coefficients?.length===4)).toBe(true);
  expect(ninthModels[0].metrics.sse).toBeCloseTo(14447.249518,3);
  expect(ninthModels[1].metrics.sse).toBeCloseTo(4561.398753,3);
  expect(ninthModels[1].coefficientStats.find(row=>row.term==='HillSlope').estimateStatus).toBe('representative');
  expect(ninthModels[1].coefficientStats.find(row=>row.term==='IC50').ciLow).toBeNull();
  expect(ninthResult.axis.stroke).toBeCloseTo(2.8744,8);
  expect(ninthResult.axis.trendStroke).toHaveLength(2);
  for(const stroke of ninthResult.axis.trendStroke) expect(stroke).toBeCloseTo(4.7896,8);
  const returned=await result(page,a);
  expect(returned.coefficients).toEqual(first.coefficients);
  expect(returned.axis).toEqual(first.axis);
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
  const fresh=await browser.newContext({baseURL});
  try{
    const reopened=await fresh.newPage();
    await installLocalCdnOverrides(reopened);
    await reopened.goto('/index.html');
    await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'scatter'});
    await waitForDocumentOpenComplete(reopened);
    const restored=await reopened.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>['Fig 2a','Fig 2b','Fig 9b'].includes(t.title)).map(t=>({id:t.id,title:t.title})));
    const restoredFirst=await result(reopened,restored.find(t=>t.title==='Fig 2a'));
    expect(restoredFirst.coefficients).toEqual(first.coefficients);
    expect(restoredFirst.axis).toEqual(first.axis);
    expect((await result(reopened,restored.find(t=>t.title==='Fig 2b'))).coefficients).toEqual(second.coefficients);
    expect((await result(reopened,restored.find(t=>t.title==='Fig 9b'))).axis).toEqual(ninthResult.axis);
  }finally{await fresh.close();}
});

test('partial native summary fitted curves preserve both observed datasets and owner visibility',async({page,browser,baseURL})=>{
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_PONE_FIXTURE',fixture),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External PONE source required.');
  test.setTimeout(240000);
  const original=fs.readFileSync(fixture);
  const cases=[
    {title:'Fig 8e',id:'512CB6AE-FED9-4F5F-833F-D21D1AAE5C19'},
    {title:'S3c',id:'FE4D7CA2-B6CD-4D9B-9F07-D167A803FE63'},
    {title:'S4a',id:'79F24828-5A75-43EC-9283-684271F4BF7E'}
  ];
  const closure=['F561ED75-5D63-4307-A547-E4A428A078F1','B978A9E0-947E-48E4-9E59-440F569A17F6',
    '6F473DC0-81F7-4CFF-85C4-C8A8064CE043','0A96E78E-708E-4F47-9AEE-BB108D466F51',
    '250EE6C3-2D39-44FB-831B-5DA99AB30DE4','154E423B-57B2-408A-B2FB-123A638CCD20',
    '11294700-83F0-4F9C-AFF3-3EDA1D9DD7AF','06F78D1E-142B-4EDD-968D-DD8E9A89E39A',
    'E96292EF-5705-4222-892D-6750B3CE0884','68B6A55A-E36C-4559-A216-E39B9A8E684C',
    'A898B0AA-CF97-429E-8573-A494CBFBD141','6844D46F-2DD9-4916-A5D3-FD2666D333EC',
    '940E0BCD-6530-423D-A842-DF6B37ACC4E2','A6B2280D-4F6C-4991-88F6-0241CB03C6DD',
    'E48D3C66-7420-408E-B659-832825E08530','A154AC22-2C05-4E92-A400-72EFB7304667',
    ...cases.map(item=>item.id)];
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  await waitForDocumentOpenComplete(page);
  const owners=p=>p.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.prismBinding?.graphId)
    .map(t=>({id:t.id,graphId:t.prismBinding.graphId,title:t.title})));
  await expect.poll(async()=>(await owners(page)).map(t=>t.graphId),{timeout:100000})
    .toEqual(expect.arrayContaining(closure));
  const select=async(p,id)=>{
    const tab=(await owners(p)).find(t=>t.graphId===id);
    expect(tab).toBeTruthy();
    if(await p.evaluate(()=>Main.session.getActiveTab().id)!==tab.id)await p.locator('.workspace-tab[data-tab-id="'+tab.id+'"]').click();
    await waitForOwnerReady(p,{type:'scatter',expectedTabId:tab.id,requireIdle:true,requirePublished:true});
    return tab;
  };
  const read=p=>p.evaluate(()=>{
    const tab=Main.session.getActiveTab();
    const payload=Components.scatter.getPayload({tabId:tab.id});
    const config=payload.config;
    const groups=config.stats?.precomputedStats?.groupedSeriesStats||[];
    return {data:payload.data,models:groups.map(g=>({id:g.id,coefficients:g.stats?.regression?.coefficients,metrics:g.stats?.regression?.metrics})),
      styles:config.labelStyles,source:tab.dataBindings[0].computed};
  });
  const trends=p=>p.locator('#scatterPage:not([hidden]) #scatterPlot svg path[data-scatter-overlay="trend"]');
  const fitToggle=(p,index)=>p.locator('#scatterRegressionOverlayMenu [data-fit-curve-key="group:'+index+'"]');
  const snapshots=new Map();
  for(const item of cases){
    await select(page,item.id);
    await expect.poll(async()=>(await read(page)).models.filter(m=>m.coefficients?.length===4).length,{timeout:30000}).toBe(2);
    const before=await read(page);
    expect(before.models).toHaveLength(2);
    expect(before.styles['group:0'].fitCurveVisible).toBe(false);
    expect(before.styles['group:1'].fitCurveVisible).not.toBe(false);
    expect(before.source.version).toBe(2);
    await expect(trends(page)).toHaveCount(1,{timeout:30000});
    await page.locator('#scatterRegressionOverlayButton').click();
    await expect(fitToggle(page,0)).not.toBeChecked();
    await expect(fitToggle(page,1)).toBeChecked();
    await fitToggle(page,0).check();
    await expect(trends(page)).toHaveCount(2,{timeout:30000});
    expect((await read(page)).models).toEqual(before.models);
    expect((await read(page)).data).toEqual(before.data);
    expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
    await expect(trends(page)).toHaveCount(1,{timeout:30000});
    await expect(fitToggle(page,0)).not.toBeChecked();
    await page.keyboard.press('Escape');
    snapshots.set(item.id,before);
  }
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
  const fresh=await browser.newContext({baseURL});
  try{
    const reopened=await fresh.newPage();
    await installLocalCdnOverrides(reopened);
    await reopened.goto('/index.html');
    await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'scatter'});
    await waitForDocumentOpenComplete(reopened);
    for(const item of cases){
      await select(reopened,item.id);
      await expect(trends(reopened)).toHaveCount(1,{timeout:30000});
      const restored=await read(reopened);
      expect(restored.models).toEqual(snapshots.get(item.id).models);
      expect(restored.data).toEqual(snapshots.get(item.id).data);
      expect(restored.styles['group:0'].fitCurveVisible).toBe(false);
      await reopened.locator('#scatterRegressionOverlayButton').click();
      await expect(fitToggle(reopened,0)).not.toBeChecked();
      await expect(fitToggle(reopened,1)).toBeChecked();
      await reopened.keyboard.press('Escape');
    }
  }finally{await fresh.close();}
  expect(fs.readFileSync(fixture)).toEqual(original);
});

test('split-axis tick typography exports without touching unsupported entered-summary data',async({page},testInfo)=>{
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_PONE_FIXTURE',fixture),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External PONE source required.');
  test.setTimeout(240000);
  const original=fs.readFileSync(fixture),graphId='DB6137D9-6BD6-4BAF-8E73-5BF6ABE33ADA';
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/index.html');
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  await waitForDocumentOpenComplete(page);
  const owners=()=>page.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.prismBinding?.graphId).map(t=>({id:t.id,graphId:t.prismBinding.graphId,type:t.type})));
  await expect.poll(async()=>(await owners()).length,{timeout:100000}).toBeGreaterThanOrEqual(23);
  const target=(await owners()).find(t=>t.graphId===graphId);
  expect(target?.type).toBe('scatter');
  const sibling=(await owners()).find(t=>t.type==='scatter'&&t.id!==target.id);
  const activate=async(t)=>{
    if(await page.evaluate(()=>Main.session.getActiveTab().id)!==t.id)await page.locator('.workspace-tab[data-tab-id="'+t.id+'"]').click();
    await waitForOwnerReady(page,{type:t.type,expectedTabId:t.id,requireIdle:true,requirePublished:true});
  };
  const read=()=>page.evaluate(()=>{
    const t=Main.session.getActiveTab(),c=Components.scatter.getPayload({tabId:t.id}).config;
    return {font:c.fontStyles.xTick,marks:c.axis.additionalTicks.x,broken:c.axis.brokenAxis.x,fit:c.regression.fitSpec};
  });
  await activate(sibling);const other=await read();
  await activate(target);const before=await read();
  const preflight=()=>page.evaluate(async()=>{
    const t=Main.session.getActiveTab();
    const d=Main.session.workspaceState.sourceDocuments.find(d=>d.sourceId===t.prismBinding.sourceId);
    const r=await Main.prismDocuments.preflightSaveToPrism(Main.tabs.getSessionActionsContext(),{initiatingTabId:t.id,sourceId:d.sourceId,sourceGeneration:d.sourceGeneration});
    return {status:r.status,result:r.result,changes:r.prepared?.preflight?.stateChanges};
  });
  const root=page.locator('#scatterPage');
  await root.locator('text[data-font-role="xTick"]').first().dblclick();
  await page.getByRole('button',{name:'Toggle bold',exact:true}).click();
  await page.getByRole('button',{name:'Toggle italic',exact:true}).click();
  await page.locator('[aria-label="Font color"]:visible').click();
  await page.locator('.shared-color-picker[data-visible="1"] [data-color="#FF0000"]').first().click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  const edited=await read();
  expect(edited.font).not.toEqual(before.font);
  expect(edited.marks).toEqual(before.marks);expect(edited.broken).toEqual(before.broken);expect(edited.fit).toEqual(before.fit);
  await activate(sibling);expect(await read()).toEqual(other);
  await activate(target);expect(await read()).toEqual(edited);
  const checked=await preflight();
  expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
  const {installPrismCopyProbe,exportPrismCopy}=require('../helpers/prismCopyDriver');
  const JSZip=require('jszip');
  await installPrismCopyProbe(page,'poneAppearanceCopy',original.toString('base64'),require('node:path').basename(fixture));
  await root.getByRole('tab',{name:'General',exact:true}).click();
  await page.locator('#saveScatter').click();
  const candidate=await exportPrismCopy(page,'poneAppearanceCopy');
  const a=await JSZip.loadAsync(original,{checkCRC32:true}),b=await JSZip.loadAsync(candidate,{checkCRC32:true});
  expect(Object.keys(b.files).sort()).toEqual(Object.keys(a.files).sort());
  const changed=[];
  for(const [name,entry] of Object.entries(a.files)) {
    if(!entry.dir&&!(await entry.async('nodebuffer')).equals(await b.file(name).async('nodebuffer')))changed.push(name);
  }
  expect(changed).toEqual(['graphs/'+graphId+'/data.bin']);
  fs.writeFileSync(testInfo.outputPath('pone-appearance-copy.prism'),candidate);
  expect(fs.readFileSync(fixture)).toEqual(original);
});


const summaryChainCases = [
  { title:'Fig 9b', key:'fig9b', tableId:'7839B1C8-9762-4D36-88A8-FABB8F3DE42C', before:0.6255, after:'0.63550',
    analysisIds:['57823B1D-75D1-4C3B-B43B-A7BB486CA595','F5FFFF86-4FD4-4862-AD76-D1D9CBDEEBEC'] },
  { title:'Fig 2a', key:'fig2a', tableId:'B4DB8D7E-6431-4151-9B85-F9C05CD362C1', before:0.866, after:'0.876',
    analysisIds:['04B1A162-F0C6-4557-BDB7-1818248BC96B','F9B91018-5F22-4CD1-8E77-8E5F5C3DECD3'] },
  { title:'Fig 2b', key:'fig2b', tableId:'22E2F147-9A77-4D77-B164-D0A4D5EB8A6E', before:99.948, after:'99.958',
    analysisIds:['A433BF4A-D4CE-47E2-BDCF-F37202447E4F','7F5D51F1-9920-4521-9A9F-CA9A5F4F7803'] },
  { title:'Shared 24-series Fig 4a-d', key:'shared24', tableId:'31691B02-43F4-4EBB-BFD1-EBAF1C8D700B',
    before:2.255, after:'2.265', physicalColumn:10,
    graphIds:['BBA5DE44-EEFF-4408-B70C-2E73C5EB0D64','6EF8D24E-D6D7-454E-B579-BF776974F6DE',
      '1B1D80BB-F6CA-4F9F-9327-940C2A6D9086','0AB347E5-62FB-4D3C-AF15-8FA44BA4FEE1'],
    analysisIds:['F8350C82-F749-42D2-9C0E-BD9CB1AF8BD4','8D841B5D-D9DE-48AA-8B97-74F9DA8AFD41'] },
  { title:'Shared 40-series mixed and transform-only graphs', key:'shared40',
    tableId:'4230E088-F021-4E8F-B979-422DCAFE97A1',
    before:94.013, after:'94.023', physicalColumn:14, sourceCount:40, viewIndices:[4,24],
    graphIds:["512CB6AE-FED9-4F5F-833F-D21D1AAE5C19", "F561ED75-5D63-4307-A547-E4A428A078F1", "B978A9E0-947E-48E4-9E59-440F569A17F6", "6F473DC0-81F7-4CFF-85C4-C8A8064CE043", "0A96E78E-708E-4F47-9AEE-BB108D466F51", "250EE6C3-2D39-44FB-831B-5DA99AB30DE4", "154E423B-57B2-408A-B2FB-123A638CCD20", "11294700-83F0-4F9C-AFF3-3EDA1D9DD7AF", "06F78D1E-142B-4EDD-968D-DD8E9A89E39A", "E96292EF-5705-4222-892D-6750B3CE0884", "68B6A55A-E36C-4559-A216-E39B9A8E684C", "A898B0AA-CF97-429E-8573-A494CBFBD141", "6844D46F-2DD9-4916-A5D3-FD2666D333EC", "FE4D7CA2-B6CD-4D9B-9F07-D167A803FE63", "940E0BCD-6530-423D-A842-DF6B37ACC4E2", "79F24828-5A75-43EC-9283-684271F4BF7E", "A6B2280D-4F6C-4991-88F6-0241CB03C6DD", "E48D3C66-7420-408E-B659-832825E08530", "A154AC22-2C05-4E92-A400-72EFB7304667"],
    rejectionGraphIds:['A6B2280D-4F6C-4991-88F6-0241CB03C6DD','FE4D7CA2-B6CD-4D9B-9F07-D167A803FE63'],
    analysisIds:['A48B7280-6263-4687-A887-0CE7EBEADBF5','E7149973-CCBB-41F0-999F-9163793C33D2'] }
];
const shared40Case = summaryChainCases.find(item=>item.key==='shared40');
summaryChainCases.push({...shared40Case,title:'Shared 40-series combined source and tick typography',
  key:'shared40-combined',appearance:true});

for (const {title, tableId, analysisIds, before, after, key, graphIds, physicalColumn,
  sourceCount=24, viewIndices=[3], rejectionGraphIds=[], appearance=false} of summaryChainCases) {
test(title + ' summary mean and fitted graph export as one dependency transaction',async({page,browser,baseURL},testInfo)=>{
  test.skip(privateWitnessUnavailable('GRAPHITIX_PRISM_PONE_FIXTURE'),
    '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires the native summary-chain witness');
  test.setTimeout(sourceCount===40?480000:240000);
  const original=fs.readFileSync(fixture);
  const owners=p=>p.evaluate(id=>Main.session.workspaceState.tabs.filter(t=>t.prismBinding?.tableId===id)
    .map(t=>({id:t.id,type:t.type,source:t.prismBinding.sourceTableOnly,graphId:t.prismBinding.graphId,
      datasetId:t.datasetId,sourceDatasetIds:t.prismBinding.datasetIds,viewDatasetIds:t.prismBinding.viewDatasetIds})),tableId);
  const activate=async(p,t)=>{
    if(await p.evaluate(()=>Main.session.getActiveTab().id)!==t.id)
      await p.locator('.workspace-tab[data-tab-id="'+t.id+'"]').click();
    await waitForOwnerReady(p,{type:t.type,expectedTabId:t.id,requireIdle:true,requirePublished:true});
  };
  const load=async(p,file)=>{
    await installLocalCdnOverrides(p);
    await p.goto('/index.html');
    await p.locator('#welcomeGraphFileInput').setInputFiles(file);
    await waitForDocumentOpenComplete(p);
    await expect.poll(async()=>(await owners(p)).length,{timeout:100000}).toBe((graphIds?.length || 1)+1);
  };
  const preflight=(page, rejectGraphId=null)=>page.evaluate(async ({rejectGraphId,rejectionGraphIds})=>{
    const t=Main.session.getActiveTab();
    const d=Main.session.workspaceState.sourceDocuments.find(item=>item.sourceId===t.prismBinding.sourceId);
    const result=await Main.prismDocuments.preflightSaveToPrism(Main.tabs.getSessionActionsContext(),
      {initiatingTabId:t.id,sourceId:d.sourceId,sourceGeneration:d.sourceGeneration});
    const p=result.prepared?.preflight;
    const summary={status:result.status,result:result.result,hash:p?.candidateHash,invalidated:p?.plan.invalidatedAnalyses,
      tables:p?.plan.patchOperations.filter(operation=>operation.kind==='table'),
      graphs:p?.plan.patchOperations.filter(operation=>operation.kind==='graph')};
    if(rejectGraphId && result.status==='ready') {
      // Negative tests use independent copies of the real, captured owner
      // snapshots. They must never mutate the live workspace or the source.
      const {checkpoint,sourceBytes}=result.prepared;
      const descriptor=checkpoint.sourceArchive.documents.find(item=>item.sourceId===d.sourceId);
      const bindings=checkpoint.snapshot.tabs.filter(tab=>tab.prismBinding?.sourceId===d.sourceId)
        .map(tab=>({tab,binding:tab.prismBinding}));
      const check=async bindings=>{
        const out=await Shared.prismWriter.preflight({sourceBytes,descriptor,bindings});
        return {available:out.available,reason:out.reason,changes:out.changes?.map(c=>c.reason)};
      };
      const missing=await check(bindings.filter(entry=>entry.binding.graphId!==rejectGraphId));
      const forged=structuredClone(bindings);
      const derived=forged.find(entry=>entry.binding.graphId===rejectGraphId);
      derived.tab.payload.data[1][1]=String(Number(derived.tab.payload.data[1][1])+1);
      const forgedResult=await check(forged);
      const conflict=structuredClone(bindings);
      const conflictingOwner=conflict.find(entry=>entry.binding.graphId===rejectGraphId);
      // The captured canonical matrix may be shared by reference. Change
      // only this owner's independent copy, in a non-displayed source column.
      conflictingOwner.tab.linkedSourceData=structuredClone(conflictingOwner.tab.linkedSourceData);
      conflictingOwner.tab.linkedSourceData[1][10]='999';
      const view=conflictingOwner.tab.dataBindings[0];
      if(!Shared.linkedDatasets.matchesProjectedData(conflictingOwner.tab.linkedSourceData,
        view.projection,conflictingOwner.tab.payload.data,view.computed,conflictingOwner.tab.payload.config?.inputData)) {
        throw new Error('Conflicting-source witness must retain a valid local computed projection');
      }
      const additionalMissing=[];
      for(const graphId of rejectionGraphIds){
        if(!bindings.some(entry=>entry.binding.graphId===graphId)) throw new Error('Missing negative-test graph identity');
        additionalMissing.push(await check(bindings.filter(entry=>entry.binding.graphId!==graphId)));
      }
      summary.rejections={missing,forged:forgedResult,conflict:await check(conflict),additionalMissing};
    }
    return summary;
  },{rejectGraphId,rejectionGraphIds});
  await load(page,fixture);
  const tabs=await owners(page);
  const source=tabs.find(t=>t.source), graph=tabs.find(t=>graphIds ? t.graphId===graphIds[0] : t.graphId);
  expect(source).toBeTruthy();
  expect(graph).toBeTruthy();
  const graphRead=p=>p.evaluate(includeAppearance=>{
    const tab=Main.session.getActiveTab();
    const snapshot={values:tab.payload.data[1],matrix:tab.payload.data,computed:!!tab.dataBindings[0].computed};
    if(!includeAppearance)return snapshot;
    const root=document.querySelector('#'+tab.type+'Page');
    const tick=root?.querySelector('text[data-font-role="xTick"]');
    const paint=tick?getComputedStyle(tick):null;
    const c=Components[tab.type].getPayload({tabId:tab.id}).config;
    return {...snapshot,tickPaint:paint?{weight:paint.fontWeight,slant:paint.fontStyle,fill:paint.fill}:null,
      fitVisible:c.labelStyles?.['group:0']?.fitCurveVisible??null,
      fittedPaths:root?.querySelectorAll('path[data-scatter-overlay="trend"]').length??0};
  },appearance);
  // The source-only case mounts every sibling. The additional appearance
  // case mounts a paired-fit and transform-only sibling, while preflight
  // still verifies the complete native dependency closure.
  const siblings = tabs.filter(t=>t.graphId && t.graphId!==graph.graphId &&
    (!appearance || [graphIds[1],rejectionGraphIds[0]].includes(t.graphId)));
  if(appearance)expect(siblings).toHaveLength(2);
  const siblingBefore = new Map();
  if(graphIds) {
    expect(tabs.filter(t=>t.graphId).map(t=>t.graphId).sort()).toEqual(graphIds.slice().sort());
    expect(new Set(tabs.map(t=>t.datasetId)).size).toBe(1);
    expect(source.sourceDatasetIds).toHaveLength(sourceCount);
    expect(graph.viewDatasetIds).toEqual(viewIndices.map(index=>source.sourceDatasetIds[index]));
    for(const owner of siblings) {
      await activate(page,owner);
      const snapshot=await graphRead(page);
      expect(snapshot.computed).toBe(true);
      siblingBefore.set(owner.graphId,snapshot);
    }
  }
  await activate(page,source);
  await page.evaluate(({before,after,physicalColumn})=>{
    const tab=Main.session.getActiveTab(), hot=Shared.hot.getOwnedTable(tab);
    const projection=tab.dataBindings[0].projection;
    const column=physicalColumn==null ? tab.payload.data[1].findIndex(x=>Number(x)===before)
      : projection.cells[1].indexOf(projection.width+physicalColumn);
    if(column<0 || Number(tab.payload.data[1][column])!==before) throw new Error('Summary mean not found at its physical source cell');
    hot.setDataAtCell(1,column,after,'edit');
  },{before,after,physicalColumn});
  for(const owner of siblings) {
    await activate(page,owner);
    expect(await graphRead(page)).toEqual(siblingBefore.get(owner.graphId));
  }
  await activate(page,graph);
  await expect.poll(async()=>(await graphRead(page)).values.map(Number)).toContain(Number(after));
  expect((await graphRead(page)).computed).toBe(true);
  if(appearance){
    const beforeAppearance=await graphRead(page);
    expect(beforeAppearance.fitVisible).toBe(false);
    expect(beforeAppearance.fittedPaths).toBe(1);
    expect(beforeAppearance.tickPaint).toBeTruthy();
    const root=page.locator('#scatterPage');
    await root.locator('text[data-font-role="xTick"]').first().dblclick();
    await page.getByRole('button',{name:'Toggle bold',exact:true}).click();
    await page.getByRole('button',{name:'Toggle italic',exact:true}).click();
    await page.locator('[aria-label="Font color"]:visible').click();
    await page.locator('.shared-color-picker[data-visible="1"] [data-color="#FF0000"]').first().click();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await waitForOwnerReady(page,{type:graph.type,expectedTabId:graph.id,requireIdle:true,requirePublished:true});
    const editedAppearance=await graphRead(page);
    expect(editedAppearance.tickPaint.fill).toBe('rgb(255, 0, 0)');
    expect(editedAppearance.tickPaint.weight).not.toBe(beforeAppearance.tickPaint.weight);
    expect(editedAppearance.tickPaint.slant).not.toBe(beforeAppearance.tickPaint.slant);
    expect({...editedAppearance,tickPaint:beforeAppearance.tickPaint}).toEqual(beforeAppearance);
    for(const owner of siblings){
      await activate(page,owner);
      expect(await graphRead(page)).toEqual(siblingBefore.get(owner.graphId));
    }
    await activate(page,graph);
    expect(await graphRead(page)).toEqual(editedAppearance);
  }
  const checked=await preflight(page,graphIds?.[1]);
  expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
  expect(checked.invalidated).toEqual(analysisIds);
  if(graphIds) {
    expect(checked.rejections.missing.available).toBe(false);
    expect(checked.rejections.missing.changes).toContain('native-analysis-dependency-stale');
    expect(checked.rejections.forged.available).toBe(false);
    expect(checked.rejections.forged.reason).toMatch(/Computed native data or its recipe/);
    expect(checked.rejections.conflict.available).toBe(false);
    expect(checked.rejections.conflict.reason).toMatch(/conflicting versions/);
    expect(checked.rejections.additionalMissing).toHaveLength(rejectionGraphIds.length);
    for(const missing of checked.rejections.additionalMissing){
      expect(missing.available).toBe(false);
      expect(missing.changes).toContain('native-analysis-dependency-stale');
    }
  }
  expect(checked.tables).toHaveLength(1);
  expect(checked.tables[0].tableId).toBe(tableId);
  expect(checked.tables[0].graphIds.slice().sort()).toEqual((graphIds || [graph.graphId]).slice().sort());
  expect(checked.graphs).toHaveLength(appearance?1:0);
  if(appearance){
    expect(checked.graphs[0].graphId).toBe(graph.graphId);
    expect(checked.graphs[0].paths.slice().sort()).toEqual([
      '/payload/config/fontStyles/xTick/fill',
      '/payload/config/fontStyles/xTick/fontStyle',
      '/payload/config/fontStyles/xTick/fontWeight'
    ]);
  }
  await installPrismCopyProbe(page,'summaryChain',original.toString('base64'),'summary-chain.prism');
  await page.locator('#scatterPage').getByRole('tab',{name:'General',exact:true}).click();
  await page.locator('#saveScatter').click();
  const candidate=await exportPrismCopy(page,'summaryChain');
  const copy=testInfo.outputPath(key+'-mounted.prism');
  fs.writeFileSync(copy,candidate);
  const a=await JSZip.loadAsync(original,{checkCRC32:true}), b=await JSZip.loadAsync(candidate,{checkCRC32:true});
  expect(Object.keys(a.files).filter(name=>!b.files[name]).sort()).toEqual(analysisIds.map(id=>'analyses/'+id+'/results.json').sort());
  expect(Object.keys(b.files).filter(name=>!a.files[name])).toEqual([]);
  const changed=[];
  for(const [name,entry] of Object.entries(b.files)){
    if(!entry.dir&&!(await entry.async('nodebuffer')).equals(await a.file(name).async('nodebuffer'))) changed.push(name);
  }
  const sourceMember='data/tables/'+tableId+'/data.csv';
  expect(changed.slice().sort()).toEqual([sourceMember,...(appearance?['graphs/'+graph.graphId+'/data.bin']:[])].sort());
  if(physicalColumn!=null) {
    const expected=(await a.file(sourceMember).async('string')).replace(/^[^\r\n]*/,row=>{
      const cells=row.split(',');
      expect(Number(cells[physicalColumn])).toBe(before);
      cells[physicalColumn]=after;
      return cells.join(',');
    });
    expect(await b.file(sourceMember).async('string')).toBe(expected);
  }
  expect(fs.readFileSync(fixture)).toEqual(original);
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
  const fresh=await browser.newContext({baseURL});
  try{
    const reopened=await fresh.newPage();
    await installLocalCdnOverrides(reopened);
    await reopened.goto('/index.html');
    await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'scatter'});
    await waitForDocumentOpenComplete(reopened);
    const restoredOwners=await owners(reopened);
    expect(restoredOwners.filter(t=>t.graphId).map(t=>t.graphId).sort()).toEqual((graphIds || [graph.graphId]).slice().sort());
    for(const owner of siblings) {
      await activate(reopened,restoredOwners.find(t=>t.graphId===owner.graphId));
      expect(await graphRead(reopened)).toEqual(siblingBefore.get(owner.graphId));
    }
    await activate(reopened,restoredOwners.find(t=>t.graphId===graph.graphId));
    expect(await graphRead(reopened)).toEqual(await graphRead(page));
    const again=await preflight(reopened);
    expect(again.status,JSON.stringify(again.result)).toBe('ready');
    expect(again.hash).toEqual(checked.hash);
    const imported=await fresh.newPage();
    await load(imported,copy);
    const importedOwners=await owners(imported);
    for(const owner of siblings) {
      await activate(imported,importedOwners.find(t=>t.graphId===owner.graphId));
      expect(await graphRead(imported)).toEqual(siblingBefore.get(owner.graphId));
    }
    await activate(imported,importedOwners.find(t=>t.graphId===graph.graphId));
    expect(await graphRead(imported)).toEqual(await graphRead(page));
    if(graphIds) {
      // The native formatting receipt covers immutable X only.
      await activate(reopened,restoredOwners.find(t=>t.source));
      await reopened.evaluate(xPhysicalColumn=>{
        const tab=Main.session.getActiveTab(), hot=Shared.hot.getOwnedTable(tab);
        const projection=tab.dataBindings[0].projection;
        const column=projection.cells[1].indexOf(projection.width+xPhysicalColumn);
        if(column<0 || Number(tab.payload.data[1][column])!==31.6) throw new Error('Expected physical X cell');
        hot.setDataAtCell(1,column,'31.601','edit');
      },sourceCount===40?1:0);
      await activate(reopened,restoredOwners.find(t=>t.graphId===graph.graphId));
      const immutable=await preflight(reopened);
      expect(immutable.status).toBe('blocked');
      expect(immutable.result.changes).toContainEqual(expect.objectContaining({
        reason:'table-data-unrepresentable',guidance:expect.stringMatching(sourceCount===40
          ? /Labelled entered-summary writeback requires unchanged row labels and X values/
          : /Formatted entered-summary writeback requires unchanged X values/)
      }));
    }
  }finally{await fresh.close();}
});
}
