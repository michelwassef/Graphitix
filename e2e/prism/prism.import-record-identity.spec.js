'use strict';

const {test,expect}=require('@playwright/test');
const {privateWitnessUnavailable}=require('../helpers/privateWitness');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {waitForComponentOwnerReady}=require('../helpers/contractWaits');
const {waitForDocumentOpenComplete}=require('../helpers/workspaceDriver');
const {buildWorkspaceArchive,openWorkspaceArchiveBuffer}=require('../helpers/archiveDriver');

async function openNative(page,fixture,type){
  await installLocalCdnOverrides(page);
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  await expect.poll(()=>page.evaluate(()=>window.Main.session.workspaceState.sourceDocuments.length),
    {timeout:120_000}).toBe(1);
  await waitForDocumentOpenComplete(page);
  await page.waitForFunction(()=>!window.Main.session.workspaceState.prismImportOperation?.active,null,{timeout:120_000});
  await expect.poll(()=>page.evaluate(()=>window.Main.session.getActiveTab()?.type),
    {timeout:60_000}).toBe(type);
  await waitForComponentOwnerReady(page,type,{requireIdle:true,requireMountedRoot:true,requirePublished:true});
}

test('native XY graph selecting its third dataset retains the original table and visible points',async({page},testInfo)=>{
  test.skip(privateWitnessUnavailable('GRAPHITIX_PRISM_HOX_FIXTURE'),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Private Hox project unavailable');
  test.setTimeout(180_000);
  await openNative(page,process.env.GRAPHITIX_PRISM_HOX_FIXTURE,'scatter');
  const snapshot=()=>page.evaluate(()=>{
    const tab=window.Main.session.getActiveTab(),binding=tab.prismBinding;
    const points=[...document.querySelectorAll('#scatterPlot svg [data-scatter-point-interaction]')];
    return {datasetIds:binding.datasetIds,viewDatasetIds:binding.viewDatasetIds,
      graphDatasetIds:binding.graphDatasetIds,graphPlotIds:binding.graphPlotIds,
      pointCount:points.length,
      pointGeometry:points.map(node=>({x:node.getAttribute('cx'),y:node.getAttribute('cy'),
        r:node.getAttribute('r'),d:node.getAttribute('d'),fill:node.getAttribute('fill')}))};
  });
  await expect.poll(async()=>(await snapshot()).pointCount).toBe(13);
  const original=await snapshot();
  expect(original.datasetIds).toHaveLength(3);
  expect(original.viewDatasetIds).toEqual([original.datasetIds[2]]);
  expect(original.graphDatasetIds).toEqual(original.viewDatasetIds);
  expect(original.graphPlotIds).toEqual(['6']);
  await page.screenshot({path:testInfo.outputPath('hox.png')});
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'native-selected-series'});
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'scatter'});
  await waitForDocumentOpenComplete(page);
  await waitForComponentOwnerReady(page,'scatter',{requireIdle:true,requireMountedRoot:true,requirePublished:true});
  await expect.poll(snapshot).toEqual(original);
});

test('legacy native column graph draws nonzero markers and restores them on reopen',async({page},testInfo)=>{
  test.skip(privateWitnessUnavailable('GRAPHITIX_PRISM_VPR_FIXTURE'),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Private VPR project unavailable');
  test.setTimeout(240_000);
  await openNative(page,process.env.GRAPHITIX_PRISM_VPR_FIXTURE,'box');
  const snapshot=()=>page.evaluate(()=>{
    const tab=window.Main.session.getActiveTab();
    const points=[...document.querySelectorAll('#boxPlot svg [data-box-point-interaction]')];
    return {graphId:tab.prismBinding.graphId,points:points.map(node=>{
      const bounds=node.getBBox();
      return {width:bounds.width,height:bounds.height,fill:node.getAttribute('fill')};
    })};
  });
  await expect.poll(async()=>(await snapshot()).points.length).toBeGreaterThan(0);
  const original=await snapshot();
  expect(original.points.every(point=>point.width>0.5&&point.height>0.5)).toBe(true);
  await page.screenshot({path:testInfo.outputPath('vpr.png')});
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'legacy-symbol-size'});
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'box'});
  await waitForDocumentOpenComplete(page);
  await waitForComponentOwnerReady(page,'box',{requireIdle:true,requireMountedRoot:true,requirePublished:true});
  await expect.poll(snapshot).toEqual(original);
});
