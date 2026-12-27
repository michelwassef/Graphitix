'use strict';
const fs = require('node:fs/promises');
const { test, expect } = require('@playwright/test');
const { privateWitnessUnavailable } = require('../helpers/privateWitness');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');

async function snapshot(page){
  const owner=await page.evaluate(()=>Main.session.getActiveTab().id);
  await waitForComponentOwnerReady(page,'box',{expectedTabId:owner,requireIdle:true,requirePublished:true,requireMountedRoot:true});
  await expect(page.locator('#boxGraphType')).toHaveValue('box');
  await expect(page.locator('#boxPlot svg')).toBeVisible();
  return page.evaluate(()=>{
    const t=Main.session.getActiveTab();
    const svg=document.querySelector('#boxPlot svg');
    const frame=svg.closest('.svgbox').dataset;
    return {graphId:t.prismBinding.graphId,dataOnly:t.prismBinding.sourceTableOnly===true,
      data:Main.session.linkedDatasetStore.get(t.datasetId).cells,
      whisker:t.payload.config.whisker.rule,flipAxes:t.payload.config.flipAxes,pointMode:t.payload.config.pointMode,
      frame:[frame.graphWidthPx,frame.graphHeightPx],viewBox:svg.getAttribute('viewBox'),
      axes:[...svg.querySelectorAll('[data-box-primary-axis]')].map(e=>['x1','y1','x2','y2'].map(key=>e.getAttribute(key))),
      painted:[...document.querySelectorAll('#boxPlot [data-export-layer="box-points"] [data-point-size]:not([data-point-proxy="1"])')]
        .map(node=>JSON.parse(node.getAttribute('data-box-point-interaction')).value).sort((a,b)=>a-b),
      paths:[...document.querySelectorAll('#boxPlot [data-box-overlay-kind="box-whiskers"]')].map(e=>e.getAttribute('d'))};
  });
}
for(const key of ['GRAPHITIX_PRISM_PERCENTILE_MODERN','GRAPHITIX_PRISM_PERCENTILE_PZFX']){
  test(`native percentile whiskers and ordinary control round-trip: ${key}`,async({page,browser,baseURL},testInfo)=>{
    test.skip(privateWitnessUnavailable(key),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires genuine percentile whisker witness');
    test.setTimeout(180000);
    const file=process.env[key], input=await fs.readFile(file);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1920,height:1080});
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(file);
    await page.waitForFunction(()=>Main.session.workspaceState.sourceDocuments.length>0,null,{timeout:60000});
    await page.waitForFunction(()=>!Main.session.workspaceState.prismImportOperation?.active,null,{timeout:60000});
    await waitForDocumentOpenComplete(page);
    const initial=await snapshot(page);
    expect(initial).toMatchObject({dataOnly:false,whisker:'percentile10-90',pointMode:'outliers'});
    // Prism's four 25-observation groups have two observations beyond each endpoint.
    expect(initial.painted).toEqual([-96.30226,-71.11236,-40.08793,-31.87733,-29.70674,-20.09189,-16.2165,2.135025,
      83.08333,92.84486,113.2997,119.1727,138.2588,161.0379,169.1885,185.1548]);
    await expect(page.locator('#boxPointMode')).toHaveValue('outliers');
    await page.screenshot({path:testInfo.outputPath('original.png')});
    await page.locator('#boxPointMode').selectOption('overlay');
    await expect.poll(async()=> (await snapshot(page)).painted.length).toBe(100);
    await page.locator('#boxPointMode').selectOption('outliers');
    await expect.poll(async()=> (await snapshot(page)).painted).toEqual(initial.painted);
    expect(initial.graphId).toBeTruthy();
    expect(initial.paths.length).toBeGreaterThan(0);
    await expect(page.locator('#boxWhiskerRule')).toHaveValue('percentile10-90');
    await page.locator('#boxWhiskerRule').selectOption('iqr15');
    await expect.poll(async()=> (await snapshot(page)).whisker).toBe('iqr15');
    expect((await snapshot(page)).paths).not.toEqual(initial.paths);
    await page.locator('#boxWhiskerRule').selectOption('percentile10-90');
    await expect.poll(async()=> (await snapshot(page)).whisker).toBe('percentile10-90');
    await expect.poll(async()=> (await snapshot(page)).paths).toEqual(initial.paths);
    expect((await snapshot(page)).painted).toEqual(initial.painted);
    await page.locator('#boxFlipAxes').setChecked(!initial.flipAxes);
    await expect.poll(async()=> (await snapshot(page)).flipAxes).toBe(!initial.flipAxes);
    const flipped=await snapshot(page);
    expect(flipped.painted).toEqual(initial.painted);
    expect(flipped.paths.length).toBe(initial.paths.length);
    expect(flipped.paths).not.toEqual(initial.paths);
    await page.screenshot({path:testInfo.outputPath('flipped.png')});
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const context=await browser.newContext({baseURL});
    try{
      const restored=await context.newPage();
      await installLocalCdnOverrides(restored);
      await restored.setViewportSize({width:1920,height:1080});
      await restored.goto('/index.html');
      await openWorkspaceArchiveBuffer(restored,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'box'});
      await waitForDocumentOpenComplete(restored);
      expect(await snapshot(restored)).toEqual(flipped);
      await restored.screenshot({path:testInfo.outputPath('restored.png')});
      await restored.locator('#boxPointMode').selectOption('overlay');
      await expect.poll(async()=> (await snapshot(restored)).painted.length).toBe(100);
      await restored.locator('#boxPointMode').selectOption('outliers');
      await expect.poll(async()=>await snapshot(restored)).toEqual(flipped);
    }finally{await context.close();}
    expect(await fs.readFile(file)).toEqual(input);
  });
}
