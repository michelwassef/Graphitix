'use strict';
const path=require('node:path');
const fs=require('node:fs/promises');
const {test,expect}=require('@playwright/test');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {waitForDocumentOpenComplete}=require('../helpers/workspaceDriver');
const {waitForOwnerReady}=require('../../test-support/readiness');
const {buildWorkspaceArchive,openWorkspaceArchiveBuffer}=require('../helpers/archiveDriver');
const {externalFixtureUnavailable}=require('../helpers/privateWitness');

const root=process.env.GRAPHITIX_PRISM_AXIS_REFERENCE_FIXTURES;
async function downloadScatterPng(page,outputPath){
  await page.evaluate(()=>{window.showSaveFilePicker=undefined;});
  const menu=page.locator('#scatterPage:not([hidden]) #scatterExportControls [data-action-key="download"]');
  await menu.locator('button.export-select').click();
  const pending=page.waitForEvent('download');
  await menu.locator('[data-format="png"]').click();
  const download=await pending;
  expect(download.suggestedFilename()).toMatch(/\.png$/i);
  await download.saveAs(outputPath);
  return fs.readFile(outputPath);
}
const read=(page,type)=>page.evaluate(type=>{
  const tab=Main.session.getActiveTab();
  const axis=Components[type].getPayload({tabId:tab.id}).config.axis;
  const svg=document.querySelector('#'+type+'Plot svg[data-cartesian-axis-length-x]');
  const lines=[...svg.querySelectorAll('[data-layer="axis-reference-lines"] line')].map(node=>({
    color:node.getAttribute('stroke'),opacity:Number(node.getAttribute('opacity')??node.getAttribute('stroke-opacity')??1),
    dash:node.getAttribute('stroke-dasharray'),
    vertical:node.getAttribute('x1')===node.getAttribute('x2')
  }));
  const fitCurves=[...svg.querySelectorAll('path[data-scatter-overlay="trend"][data-plot-object-id]')].map(node=>({
    plotObjectId:node.dataset.plotObjectId,seriesId:node.dataset.seriesId,color:node.getAttribute('stroke'),
    strokeWidth:node.getAttribute('stroke-width'),opacity:node.getAttribute('stroke-opacity'),dash:node.getAttribute('stroke-dasharray')
  }));
  const fitLegendLines=[...svg.querySelectorAll('[data-legend-line="1"]')].map(node=>({
    key:node.dataset.legendKey,plotObjectId:node.dataset.plotObjectId,color:node.getAttribute('stroke'),
    strokeWidth:node.getAttribute('stroke-width'),opacity:node.getAttribute('stroke-opacity'),dash:node.getAttribute('stroke-dasharray'),
    marker:!!node.parentElement?.querySelector('[data-legend-marker="1"]')
  }));
  const marks=axis.additionalTicks||{x:axis.additionalTicksX,y:axis.additionalTicksY};
  return {marks,lines,shades:svg.querySelectorAll('[data-axis-shade="x"]').length,fitCurves,fitLegendLines};
},type);

for(const [folder,file,type,title,expected,shade] of [
  ['drug-response','drug-response.prism','scatter','Transform of Data 1',[],0],
  ['mitotic-index','mitotic-index.prism','line','Mitotic Index',[18,30],1],
  ['mitotic-index','mitotic-index-no-extra-lines.prism','line','Mitotic Index',[],1],
  ['mitotic-index','mitotic-index-nofillshade.prism','line','Mitotic Index',[18,30],0],
  ['mitotic-index','mitotic-index-axes-black.prism','line','Mitotic Index',[18,30],1]
]){
  test(file+' preserves only requested axis reference lines',async({page,browser,baseURL},testInfo)=>{
    const source=root&&path.join(root,folder,file);
    test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_AXIS_REFERENCE_FIXTURES',source),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External controlled Prism fixture required.');
    test.setTimeout(120000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(source);
    await waitForDocumentOpenComplete(page);
    const activate=async p=>{
      const target=p.locator('.workspace-tab').filter({hasText:title});
      await expect(target).toHaveCount(1,{timeout:30000});
      await target.click();
      const id=await target.getAttribute('data-tab-id');
      expect(id).toBeTruthy();
      await waitForOwnerReady(p,{type,expectedTabId:id,requireIdle:true,requirePublished:true});
    };
    await activate(page);
    const actual=await read(page,type);
    expect((actual.marks.x||[]).filter(m=>m.showLine).map(m=>m.value)).toEqual(expected);
    expect((actual.marks.y||[]).filter(m=>m.showLine)).toEqual([]);
    expect(actual.lines).toHaveLength(expected.length);
    for(const line of actual.lines){
      expect(line.vertical).toBe(true);
      expect(line.color).toBe(file.includes('axes-black')?'#000000':'#000080');
      expect(line.opacity).toBe(1);
      expect(line.dash).toBeTruthy();
    }
    if(file==='drug-response.prism'){
      expect(actual.fitCurves).toHaveLength(2);
      expect(actual.fitLegendLines).toHaveLength(2);
      expect(actual.fitLegendLines.every(line=>line.marker)).toBe(true);
      expect(actual.fitLegendLines.map(({key,color,strokeWidth,opacity,dash})=>[key,color,strokeWidth,opacity,dash]))
        .toEqual(actual.fitCurves.map(({seriesId,color,strokeWidth,opacity,dash})=>[seriesId,color,strokeWidth,opacity,dash]));
      const png=await downloadScatterPng(page,testInfo.outputPath('graphitix-download.png'));
      await testInfo.attach('graphitix-download.png',{body:png,contentType:'image/png'});
    }
    expect(actual.shades).toBe(shade);
    await page.screenshot({path:testInfo.outputPath('import.png')});
    if(file==='drug-response.prism'){
      const desktopViewport=await page.evaluate(()=>({width:window.innerWidth,height:window.innerHeight}));
      const activeTabId=await page.evaluate(()=>Main.session.workspaceState.activeTabId);
      await page.setViewportSize({width:980,height:850});
      await waitForOwnerReady(page,{type,expectedTabId:activeTabId,requireIdle:true,requirePublished:true});
      const narrow=await read(page,type);
      expect(narrow.fitLegendLines.map(({key,color,marker})=>[key,color,marker]))
        .toEqual(actual.fitLegendLines.map(({key,color,marker})=>[key,color,marker]));
      await page.screenshot({path:testInfo.outputPath('fit-legend-narrow.png')});
      await page.setViewportSize(desktopViewport);
      await waitForOwnerReady(page,{type,expectedTabId:activeTabId,requireIdle:true,requirePublished:true});
    }
    // Reopening uses ordinary archived marks, not the native source decoder.
    if(!['drug-response.prism','mitotic-index.prism'].includes(file))return;
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const context=await browser.newContext({baseURL});
    try{
      const reopened=await context.newPage();
      await installLocalCdnOverrides(reopened);
      await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(reopened);
      await activate(reopened);
      expect(await read(reopened,type)).toEqual(actual);
    }finally{await context.close();}
  });
}
