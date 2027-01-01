'use strict';
const { clickWorkspaceTab } = require('../helpers/uiDriver');
const fs = require('node:fs');
const { test, expect } = require('@playwright/test');
const JSZip = require('jszip');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { waitForOwnerReady } = require('../../test-support/readiness');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const { installPrismCopyProbe, exportPrismCopy } = require('../helpers/prismCopyDriver');
const { privateWitnessUnavailable } = require('../helpers/privateWitness');

async function activate(page, owner) {
  if (await page.evaluate(() => Main.session.getActiveTab().id) !== owner.id) {
    await clickWorkspaceTab(page, owner.id);
  }
  await waitForOwnerReady(page, {type:owner.type,expectedTabId:owner.id,requireIdle:true,requirePublished:true});
}
async function preflight(page) {
  return page.evaluate(async () => {
    const t=Main.session.getActiveTab(),d=Main.session.workspaceState.sourceDocuments[0];
    const r=await Main.prismDocuments.preflightSaveToPrism(Main.tabs.getSessionActionsContext(),{
      initiatingTabId:t.id,sourceId:d.sourceId,sourceGeneration:d.sourceGeneration
    });
    const plan=r.prepared?.preflight?.plan;
    return {status:r.status,result:r.result,operations:plan?.patchOperations,
      invalidated:plan?.invalidatedAnalyses,patches:r.prepared?.preflight?.patches?.map(p=>({kind:p.kind,name:p.name}))};
  });
}

async function openNativeProject(page, fixture) {
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/index.html');
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  await page.waitForFunction(()=>Main.session.workspaceState.tabs.some(t=>t.prismBinding));
  await page.waitForFunction(()=>!Main.session.workspaceState.prismImportOperation?.active,null,{timeout:120000});
  await waitForDocumentOpenComplete(page);
}

const rocGraphId='7A0231E0-A531-494E-9231-5CA1436D52B6';
const scenarios = [
  {label:'source, interval and axis edits', fixtureKey:'GRAPHITIX_PRISM_ROC_FIXTURE', score:1.25, changeInterval:true, color:'#C00000'},
  {label:'source and axis edits after native resave at 99% Wilson', fixtureKey:'GRAPHITIX_PRISM_ROC_WILSON_FIXTURE', score:0.125, changeInterval:false, color:'#0070C0'}
];
for (const scenario of scenarios) {
  test(`linked ROC ${scenario.label} export atomically`,async({page,browser,baseURL},testInfo)=>{
    const {fixtureKey,score,changeInterval,color}=scenario;
    const fixture=process.env[fixtureKey];
    if(changeInterval){
      test.skip(privateWitnessUnavailable('GRAPHITIX_PRISM_ROC_FIXTURE'),
        '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires native ROC witness');
    }else{
      test.skip(privateWitnessUnavailable('GRAPHITIX_PRISM_ROC_WILSON_FIXTURE'),
        '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires the Prism-resaved ROC witness');
    }
    test.setTimeout(180000);
    page.setDefaultTimeout(20000);
    const original=fs.readFileSync(fixture);
    await openNativeProject(page,fixture);
    const owners=await page.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.prismBinding).map(t=>({
      id:t.id,type:t.type,datasetId:t.datasetId,graphId:t.prismBinding.graphId,tableId:t.prismBinding.tableId
    })));
    const roc=owners.find(t=>t.graphId===rocGraphId);
    expect(roc?.type,JSON.stringify(owners.map(({type,graphId})=>({type,graphId})))).toBe('roc');
    expect(owners.some(t=>t.graphId==='461AB105-1EC4-4B0F-BA58-D074B76425A1')).toBe(false);
    const source=owners.find(t=>t.type==='box'&&t.datasetId===roc.datasetId);
    expect(source).toBeTruthy();
    await activate(page,roc);
    const unchanged=await preflight(page);
    expect(unchanged.status,JSON.stringify(unchanged.result)).toBe('ready');
    expect(unchanged.operations).toEqual([]);
    expect(unchanged.patches).toEqual([]);
    await activate(page,source);
    const cell=page.locator('#boxPage .ag-center-cols-container .ag-row[row-index="0"] .ag-cell[col-id="c0"]');
    await cell.dblclick();
    await cell.locator('input').fill(String(score));
    await page.keyboard.press('Enter');
    await activate(page,roc);
    await expect.poll(()=>page.evaluate(()=>Number(Shared.hot.getOwnedTable(Main.session.getActiveTab()).getData()[1][1]))).toBe(score);
    const root=page.locator('#rocPage');
    if(changeInterval){
      await expect(root.locator('#rocRateCiMethod')).toHaveValue('clopper-pearson');
      await root.locator('#rocConfidenceLevel').fill('99');
      await root.locator('#rocConfidenceLevel').press('Tab');
      await root.locator('#rocRateCiMethod').selectOption('wilson');
    }
    await expect(root.locator('#rocConfidenceLevel')).toHaveValue('99');
    await expect(root.locator('#rocRateCiMethod')).toHaveValue('wilson');
    if(!changeInterval) await expect(root.locator('[data-roc-reference-line]')).toHaveCount(0);
    await root.locator('[data-axis-hit-target="1"][data-axis-key="x"]').first().click({force:true});
    await page.locator('button[title*="edit axis line color"]:visible').click();
    await page.locator(`.shared-color-picker[data-visible="1"] [data-color="${color}"]`).first().click();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await activate(page,roc);
    const checked=await preflight(page);
    expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
    expect(checked.invalidated).toHaveLength(1);
    expect(checked.operations.filter(op=>op.kind==='table')).toHaveLength(1);
    expect(checked.operations.filter(op=>op.kind==='analysis')).toHaveLength(Number(changeInterval));
    expect(checked.operations.filter(op=>op.kind==='analysis-cache').map(op=>op.analysisId)).toEqual(checked.invalidated);
    expect(checked.patches.filter(p=>p.kind==='analysis-result-invalidation')).toHaveLength(1);
    const analysisId=checked.invalidated[0],member='analyses/'+analysisId+'/parameters.json';
    await installPrismCopyProbe(page,'rocCombined',original.toString('base64'),require('node:path').basename(fixture));
    await root.getByRole('tab',{name:'General',exact:true}).click();
    await page.locator('#saveRoc').click();
    const candidate=await exportPrismCopy(page,'rocCombined');
    const a=await JSZip.loadAsync(original,{checkCRC32:true}),b=await JSZip.loadAsync(candidate,{checkCRC32:true});
    expect(Object.keys(a.files).filter(name=>!b.files[name])).toEqual(['analyses/'+analysisId+'/results.json']);
    const changed=[];
    for(const [name,entry] of Object.entries(b.files)){
      if(!entry.dir&&!(await entry.async('nodebuffer')).equals(await a.file(name).async('nodebuffer')))changed.push(name);
    }
    const changedExpected=['data/tables/'+source.tableId+'/data.csv','graphs/'+roc.graphId+'/data.bin'];
    if(changeInterval) changedExpected.push(member);
    expect(changed.sort()).toEqual(changedExpected.sort());
    expect(JSON.parse(await b.file(member).async('string')).content.options).toMatchObject({confidenceLevel:99,confidenceMethod:'WILSON'});
    expect(Number((await b.file('data/tables/'+source.tableId+'/data.csv').async('string')).split(',')[0])).toBe(score);
    fs.writeFileSync(testInfo.outputPath('roc-combined.prism'),candidate);
    expect(fs.readFileSync(fixture)).toEqual(original);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const context=await browser.newContext({baseURL});
    try {
      const reopened=await context.newPage();
      await installLocalCdnOverrides(reopened);
      await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'roc'});
      await waitForDocumentOpenComplete(reopened);
      const restored=await reopened.evaluate(id=>Main.session.workspaceState.tabs.find(t=>t.prismBinding?.graphId===id),roc.graphId);
      await activate(reopened,restored);
      const again=await preflight(reopened);
      expect(again.status,JSON.stringify(again.result)).toBe('ready');
      expect(again.invalidated).toEqual(checked.invalidated);
      expect(again.patches).toEqual(checked.patches);
      if(!changeInterval) await expect(reopened.locator('#rocPage [data-roc-reference-line]')).toHaveCount(0);
    }finally{await context.close();}
  });
}

test('native reopened Wilson copy reimports and recomputes ROC from source scores',async({page})=>{
  test.skip(privateWitnessUnavailable('GRAPHITIX_PRISM_ROC_REOPENED_FIXTURE'),
    '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires the independently verified Prism copy');
  test.setTimeout(120000);
  const fixture=process.env.GRAPHITIX_PRISM_ROC_REOPENED_FIXTURE;
  const zip=await JSZip.loadAsync(fs.readFileSync(fixture),{checkCRC32:true});
  const {content:{aucTest:native}}=JSON.parse(await zip.file('analyses/4FDCDFD7-C8D6-4ABC-8C7C-BCBB6275F9FE/results.json').async('string'));
  expect(native.ci.level).toBe(99);
  await openNativeProject(page,fixture);
  const roc=await page.evaluate(graphId=>{
    const tab=Main.session.workspaceState.tabs.find(item=>item.prismBinding?.graphId===graphId);
    return tab && {id:tab.id,type:tab.type};
  },rocGraphId);
  expect(roc?.type).toBe('roc');
  await activate(page,roc);
  await expect(page.locator('#rocConfidenceLevel')).toHaveValue('99');
  await expect(page.locator('#rocRateCiMethod')).toHaveValue('wilson');
  await expect(page.locator('#rocPage [data-roc-reference-line]')).toHaveCount(0);
  const value=await page.evaluate(({id})=>{
    const tab=Main.session.getActiveTab();
    const fit=Components.roc.__testHooks.getSession(id).cache.analysisModel.stats[0];
    return {auc:fit.auc,low:fit.aucCiLow,high:fit.aucCiHigh,score:Number(tab.payload.data[1][1]),
      color:tab.payload.config.axis.color.toUpperCase()};
  },roc);
  expect(value).toMatchObject({score:0.125,color:'#0070C0'});
  expect(value.auc).toBeCloseTo(native.area,10);
  // Native Prism's independently recalculated interval is the oracle.
  await expect(page.locator('#rocAucVarianceMethod')).toHaveValue('hanley-mcneil-empirical');
  expect(value.low).toBeCloseTo(native.ci.lower,10);
  expect(value.high).toBeCloseTo(native.ci.upper,10);
});
