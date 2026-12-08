'use strict';
const fs = require('node:fs/promises');
const { test, expect } = require('@playwright/test');
const { privateWitnessUnavailable } = require('../helpers/privateWitness');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');

const legacyKey='GRAPHITIX_PRISM_LEGACY_BAR_PZFX';
const modernKey='GRAPHITIX_PRISM_LEGACY_BAR_MODERN';
async function snapshot(page){
  const owner=await page.evaluate(()=>Main.session.getActiveTab().id);
  await waitForComponentOwnerReady(page,'box',{expectedTabId:owner,requireIdle:true,requirePublished:true,requireMountedRoot:true});
  await expect(page.locator('#boxGraphType')).toHaveValue('bar');
  await expect(page.locator('#boxPlot svg')).toBeVisible();
  return page.evaluate(()=>{
    const t=Main.session.getActiveTab();
    const c=t.payload.config;
    return {type:t.type,title:t.title,graphId:t.prismBinding.graphId,
      data:Main.session.linkedDatasetStore.get(t.datasetId).cells,
      graphType:c.graphType,groupLayout:c.groupLayout,flipAxes:c.flipAxes,pointMode:c.pointMode,
      dataOnly:t.prismBinding.sourceTableOnly===true,
      colors:c.seriesStyles?.map(s=>({fill:s.fillColor,pattern:s.fillPattern,border:s.borderColor})),
      bodies:[...document.querySelectorAll('#boxPlot [data-box-shape="body"]:not([data-summary-line="1"])')].map(e=>({
        d:e.getAttribute('d'),x:e.getAttribute('x'),y:e.getAttribute('y'),width:e.getAttribute('width'),height:e.getAttribute('height'),fill:e.getAttribute('fill')
      }))};
  });
}
async function open(page,file){
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/index.html');
  await page.locator('#welcomeGraphFileInput').setInputFiles(file);
  await page.waitForFunction(()=>Main.session.workspaceState.sourceDocuments.length>0,null,{timeout:60000});
  await page.waitForFunction(()=>!Main.session.workspaceState.prismImportOperation?.active,null,{timeout:60000});
  await waitForDocumentOpenComplete(page);
}
test('native legacy entered-value Bar matches its Prism-resaved counterpart',async({page,browser,baseURL},testInfo)=>{
  test.skip(privateWitnessUnavailable(legacyKey,modernKey),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires genuine legacy and native-resaved Bar witnesses');
  test.setTimeout(180000);
  const legacy=process.env[legacyKey],modern=process.env[modernKey];
  const inputs=await Promise.all([legacy,modern].map(file=>fs.readFile(file)));
  await open(page,legacy);
  const initial=await snapshot(page);
  expect(initial).toMatchObject({type:'box',graphType:'bar',groupLayout:'interleaved',flipAxes:true,dataOnly:false});
  expect(initial.graphId).toBeTruthy();
  expect(initial.bodies.length).toBeGreaterThan(50);
  await page.screenshot({path:testInfo.outputPath('legacy.png')});
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
  const context=await browser.newContext({baseURL});
  try{
    const restored=await context.newPage();
    await installLocalCdnOverrides(restored);
    await restored.setViewportSize({width:1920,height:1080});
    await restored.goto('/index.html');
    await openWorkspaceArchiveBuffer(restored,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'box'});
    await waitForDocumentOpenComplete(restored);
    expect(await snapshot(restored)).toEqual(initial);
  }finally{await context.close();}
  const fresh=await browser.newContext({baseURL});
  try{
    const converted=await fresh.newPage();
    await open(converted,modern);
    const reference=await snapshot(converted);
    expect(reference).toMatchObject({type:'box',graphType:'bar',groupLayout:'interleaved',flipAxes:true,dataOnly:false});
    // Native conversion renames the row-title header and may reformat numbers.
    // Compare the actual values, while requiring exact per-file archive fidelity above.
    const numericRows=rows=>rows.slice(1).map(row=>[row[0],...row.slice(1).map(value=>{
      if(value===null||value===undefined||value==='')return value;
      const n=Number(value);expect(Number.isFinite(n)).toBe(true);return n;
    })]);
    expect(reference.data[0].slice(1)).toEqual(initial.data[0].slice(1));
    expect(numericRows(reference.data)).toEqual(numericRows(initial.data));
    expect(reference.colors).toEqual(initial.colors);
    expect(reference.bodies.map(body=>body.fill)).toEqual(initial.bodies.map(body=>body.fill));
    await converted.screenshot({path:testInfo.outputPath('modern.png')});
    await fs.writeFile(testInfo.outputPath('projection-comparison.json'),JSON.stringify({legacy:initial,modern:reference},null,2));
  }finally{await fresh.close();}
  for(const [i,file] of [legacy,modern].entries())expect(await fs.readFile(file)).toEqual(inputs[i]);
});
