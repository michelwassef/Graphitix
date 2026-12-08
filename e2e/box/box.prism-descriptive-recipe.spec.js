const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const path=require('node:path');
const Zip=require('../../libs/jszip.min.js');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {waitForOwnerReady}=require('../../test-support/readiness');

const analysisId='F1111111-2222-4333-8444-555555555555';
async function fixture(columnStatistics){
  const zip=await Zip.loadAsync(fs.readFileSync(path.join(__dirname,
    '../../__tests__/fixtures/prism-binary/v10/controlled/individual-baseline-bar.prism')));
  const doc=JSON.parse(await zip.file('document.json').async('string'));
  const sheetId=doc.sheets.data[0];
  const source=JSON.parse(await zip.file(`data/sheets/${sheetId}/sheet.json`).async('string'));
  doc.sheets.analyses=[analysisId];
  zip.file('document.json',JSON.stringify(doc));
  zip.file(`analyses/${analysisId}/sheet.json`,JSON.stringify({uid:analysisId,
    title:'Source statistical analysis',analysisClass:columnStatistics?'COLUMN_STATISTICS':'DESCRIPTIVE_STATISTICS',isAllDataAnalyzed:true,
    inputSheets:[{uid:sheetId}],inputDataSets:source.table.dataSets.map(uid=>({uid}))}));
  zip.file(`analyses/${analysisId}/parameters.json`,JSON.stringify({
    $id:columnStatistics?'analyses/column_statistics/parameters.schema.json':'analyses/descriptive_statistics/parameters.schema.json',content:{
      data:{handleReplicatesAs:'AVERAGE'},
      calc:columnStatistics?{descriptiveStatistics:{sum:false,mean:true,meanCI:false,coefficientOfVariation:false,
      skewnessAndKurtosis:false,minMaxRange:false,median:false,medianCI:false,
      percentiles:false,geometricMean:false,geometricMeanCI:false},
    normalityTests:{dAgostinoPearson:false,shaproWilks:false,kolmogorovSmirnov:false},
    oneSampleTests:{parametric:false,nonparametric:false,hypotheticalValue:0,usePrattMethod:false}}:{sum:true,mean:true,meanCI:true,minMaxRange:true,median:false,
        coefficientOfVariation:false,skewnessAndKurtosis:false,medianCI:false,percentiles:false,
        geometricMean:false,geometricMeanCI:false,harmonicMean:false,harmonicMeanCI:false,
        quadraticMean:false,quadraticMeanCI:false},
      options:{confidenceLevel:95,percentileLevel:90},
      output:{significantDigitCount:4,pValueStyle:{type:'P_VALUE_STYLE_GP',decimalDigitCount:6}}
    }}));
  return zip.generateAsync({type:'nodebuffer'});
}
async function open(page){
  await installLocalCdnOverrides(page);
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  page.on('dialog',dialog=>dialog.accept());
}
async function snapshot(page,id,family){
  return page.evaluate(({id,analysisId,family})=>{
    const session=Components.box.__testHooks.getSession(id);
    const manager=session?.managers?.dataViews;
    const view=manager?.getViews().find(view=>view.computationKey===`prism:${family}:${analysisId}`);
    return view?{id:view.id,data:view.data,replayable:view.replayable,stale:view.sourceDataStale,
      analysisId:session.state.prismImportedAnalysisId}:null;
  },{id,analysisId,family});
}
async function ready(page,id){
  await waitForOwnerReady(page,{type:'box',expectedTabId:id,requireMountedRoot:true,requirePublished:true,requireIdle:true});
}
for(const columnStatistics of [false,true]){
const family=columnStatistics?'column-statistics':'descriptive-statistics';
const title=columnStatistics?'Column statistics':'Descriptive statistics';
const countLabel=columnStatistics?'Number of values':'n';
const capture=(page,id)=>snapshot(page,id,family);
test(`native ${family} results follow source exclusions, isolate owners and reopen`,async({page,browser})=>{
  test.setTimeout(180_000);
  const input=await fixture(columnStatistics);
  await open(page);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const owners=[];
  for(let index=0;index<2;index++){
    if(index)await page.locator('#addWorkspaceTab').click();
    await page.locator('#welcomeGraphFileInput').setInputFiles({name:`descriptive-${index}.prism`,
      mimeType:'application/octet-stream',buffer:input});
    await expect.poll(()=>page.evaluate(()=>Main.session.getActiveTab()?.type)).toBe('box');
    const id=await page.evaluate(()=>Main.session.getActiveTab().id);
    await ready(page,id);
    await expect.poll(()=>page.evaluate(id=>Main.session.workspaceState.tabs.find(tab=>tab.id===id)?.prismBinding?.sourceId,id)).toBeTruthy();
    await expect.poll(()=>capture(page,id)).not.toBeNull();
    if(columnStatistics){
      const importedProof=await page.evaluate(async id=>{
        const tab=Main.session.workspaceState.tabs.find(t=>t.id===id);
        const proof=tab.prismBinding.savebackProof;
        const metadata={title:tab.title,type:tab.type,uiState:tab.uiState};
        const verified=Shared.prismDocument.verifySavedColumnStatisticsViews(tab.payload,metadata);
        const comparison=await Shared.prismDocument.compareSavebackProof(proof,tab.payload,tab.layoutState,metadata);
        return {verified,hash:proof?.verifiedPrimaryViewDefinitionHash,changed:comparison.changedPaths};
      },id);
      expect(importedProof.verified).toHaveLength(1);
      expect(importedProof.hash).toMatch(/^[a-f0-9]{64}$/);
      expect(importedProof.changed).not.toContain('/payload/dataViews/views');
    }
    await expect(page.locator('#boxAnalysisRecipeSelect')).toHaveValue(analysisId);
    await expect(page.locator('#statsControls')).toBeHidden();
    await expect(page.locator('#statsResults')).toBeHidden();
    await expect(page.locator('#boxAnalysisRecipeDetails')).toContainText(columnStatistics?'mean, sample SD and SEM':'95% mean confidence interval');
    await expect(page.locator('#boxComputeStats')).toHaveText('Calculate '+title.toLowerCase());
    owners.push({id,sourceId:await page.evaluate(id=>Main.session.workspaceState.tabs.find(tab=>tab.id===id).prismBinding.sourceId,id),baseline:await capture(page,id)});
  }
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${owners[0].id}"]`).click();
  await ready(page,owners[0].id);
  await page.locator('#boxAnalysisRecipeSelect').selectOption('ordinary');
  await expect(page.locator('#statsControls')).toBeVisible();
  await expect(page.locator('#boxComputeStats')).toHaveText('Calculate statistics');
  await page.locator('#boxAnalysisRecipeSelect').selectOption(analysisId);
  await expect(page.locator('#statsControls')).toBeHidden();
  await page.locator('#boxComputeStats').click();
  await expect.poll(()=>capture(page,owners[0].id)).toEqual(owners[0].baseline);
  await expect(page.locator('.data-view-tabs__tab').filter({hasText:title+':'})).toBeVisible();
  expect(await capture(page,owners[0].id)).toEqual(owners[0].baseline);
  await page.evaluate(id=>{
    const session=Components.box.__testHooks.getSession(id);
    session.managers.hot.setDataAtCell(1,0,100,'edit');
  },owners[0].id);
  await expect.poll(async()=>JSON.stringify((await capture(page,owners[0].id))?.data)).not.toBe(JSON.stringify(owners[0].baseline.data));
  await page.evaluate(id=>Components.box.__testHooks.getSession(id).managers.hot
    .applyExclusions({rows:[],cols:[],cells:[[1,0]]},{silent:false,source:'test-user-exclusion'}),owners[0].id);
  await expect.poll(async()=>(await capture(page,owners[0].id))?.data.find(row=>row[0]===countLabel)[1]).toBe(4);
  const edited=await capture(page,owners[0].id);
  expect(edited.data.find(row=>row[0]===countLabel)[1]).toBe(4);
  expect(edited.replayable).toBe(true);
  expect(edited.stale).toBe(false);
  expect(edited.id).toBe(owners[0].baseline.id);
  expect(await capture(page,owners[1].id)).toEqual(owners[1].baseline);
  const archive=await page.evaluate(async()=>Array.from(new Uint8Array(await (await
    Main.sessionActions.buildWorkspaceArchiveBlob(Main.tabs.getSessionActionsContext(),{scope:'workspace'})).arrayBuffer())));
  fs.writeFileSync(test.info().outputPath('descriptive-owners.graph'),Buffer.from(archive));
  expect(errors).toEqual([]);
  await page.close();
  const reopened=await browser.newPage();
  try{
    await open(reopened);
    await reopened.locator('#workspaceSessionInput').setInputFiles({name:'descriptive-owners.graph',
      mimeType:'application/octet-stream',buffer:Buffer.from(archive)});
    await expect.poll(()=>reopened.evaluate(()=>Main.session.workspaceState.tabs.filter(tab=>!tab.isWelcome).length)).toBe(2);
    for(const [index,owner]of owners.entries()){
      const id=await reopened.evaluate(sourceId=>Main.session.workspaceState.tabs.find(tab=>tab.prismBinding?.sourceId===sourceId)?.id,owner.sourceId);
      await reopened.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${id}"]`).click();
      await ready(reopened,id);
      expect(await capture(reopened,id)).toEqual(index===0?edited:owner.baseline);
    }
    if(process.env.PRISM_RECIPE_CERT_OUTPUT && !columnStatistics){
      const output=path.resolve(process.env.PRISM_RECIPE_CERT_OUTPUT);
      fs.mkdirSync(output,{recursive:true});
      fs.writeFileSync(path.join(output,'descriptive-source.prism'),input);
      fs.writeFileSync(path.join(output,'descriptive-owners.graph'),Buffer.from(archive));
      fs.writeFileSync(path.join(output,'browser-receipt.json'),JSON.stringify({schemaVersion:1,passed:true,
        scope:'Bounded descriptive recipe selection, Calculate, source/exclusion replay, two owners and fresh-page graph reopening; no native dependency-write certificate.',
        analysisId,owners,edited},null,2));
    }
  }finally{await reopened.close();}
});

}
