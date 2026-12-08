const { test, expect } = require('@playwright/test');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { selectReplicateMode, clickExampleButton } = require('../helpers/uiDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForOwnerReady } = require('../../test-support/readiness');

const PATTERN_COUNT = 19;

function expectTranslucentRed(fill){
  const channels=String(fill).match(/[\d.]+/g)?.map(Number);
  expect(channels?.slice(0,3)).toEqual([230,30,60]);
  expect(Math.round(channels[3]*255)).toBe(128);
}

async function selectPattern(page, code) {
  const picker = page.locator('.shared-fill-pattern-picker:visible').last();
  await expect(picker).toBeVisible();
  await picker.click();
  const menu = page.locator('.shared-fill-pattern-menu:visible');
  await expect(menu.locator('[role="option"]')).toHaveCount(PATTERN_COUNT + 1);
  await menu.locator(`[data-pattern="${code}"]`).click();
  await expect(picker).toHaveAttribute('aria-expanded', 'false');
}

async function expectPatternOnShape(page, shapeSelector, code) {
  await expect.poll(() => page.evaluate(({ selector, expected }) => {
    const shape = document.querySelector(selector);
    const overlay = shape?.nextElementSibling;
    if(overlay?.getAttribute('data-fill-pattern') !== expected){return false;}
    const svg = shape.closest('svg');
    const match = /^url\(#([^)]+)\)$/.exec(overlay.getAttribute('fill') || '');
    const pattern = match && Array.from(svg.querySelectorAll('defs pattern'))
      .find(item => item.id === match[1]);
    const border=shape.getAttribute('stroke')==='none'
      ? shape.parentNode.querySelector('.hist-trace-border') : shape;
    const width=Number(border?.getAttribute('stroke-width')||0);
    if(width>0 && border.getAttribute('stroke')!=='none'){
      const id=/^url\(#([^)]+)\)$/.exec(overlay.getAttribute('mask')||'')?.[1];
      const mask=Array.from(svg.querySelectorAll('mask')).find(item=>item.id===id);
      if(!mask || Number(mask.lastElementChild.getAttribute('stroke-width'))!==width){return false;}
    }
    return !!pattern && getComputedStyle(overlay).fill.includes(`#${pattern.id}`)
      && pattern.getAttribute('data-graphitix-fill-pattern') === expected
      && !!pattern.querySelector('g > path') && !pattern.querySelector('image');
  }, { selector:shapeSelector, expected:code })).toBe(true);
}

async function expectPatternInkOnShape(page,shapeSelector,color){
  await expect.poll(()=>page.evaluate(({selector,expected})=>{
    const shape=document.querySelector(selector),overlay=shape?.nextElementSibling;
    const id=/^url\(#([^)]+)\)$/.exec(overlay?.getAttribute('fill')||'')?.[1];
    const path=id?shape.closest('svg').querySelector(`pattern[id="${id}"] path`):null;
    const fill=path?.getAttribute('fill');
    return fill&&fill!=='none'?fill:path?.getAttribute('stroke');
  },{selector:shapeSelector,expected:color})).toBe(color);
}

async function captureNativePreflight(page,sourceId){
  return page.evaluate(async id=>{
    const checkpoint=await Main.sessionActions.createDocumentCheckpoint(Main.tabs.getSessionActionsContext(),{
      sourceId:id,reason:'prism-pattern-compiler-audit',snapshotKind:'document-snapshot',policyMode:'manual-save',
      captureRenderCacheBeforeSnapshot:false,includeRenderCacheInSnapshot:false
    });
    const source=checkpoint.sourceArchive.assets.find(asset=>asset.sourceId===id);
    const descriptor=checkpoint.sourceArchive.documents.find(document=>document.sourceId===id);
    const preflight=await Shared.prismWriter.preflight({sourceBytes:source.bytes,descriptor,
      bindings:checkpoint.snapshot.tabs.filter(tab=>tab.prismBinding?.sourceId===id)
        .map(tab=>({tab,binding:tab.prismBinding}))});
    const owner=checkpoint.snapshot.tabs.find(tab=>tab.prismBinding?.sourceId===id);
    const planOwners=preflight.plan?.owners||[];
    return {available:preflight.available,status:preflight.status,reason:preflight.reason,
      changes:preflight.changes||preflight.plan?.changes||[],plan:preflight.plan||null,
      ownerTabId:owner?.runtimeTabId||owner?.id||null,graphId:owner?.prismBinding?.graphId||null,
      graphIds:preflight.graphIds||[],sourceFormat:descriptor?.sourceFormat||null,
      tableType:owner?.prismBinding?.tableType||null,bindingSourceId:owner?.prismBinding?.sourceId||null,
      bindingDatasetIds:owner?.prismBinding?.datasetIds||[],planOwners,
      bindingGraphDatasetIds:owner?.prismBinding?.graphDatasetIds||[],
      bindingViewDatasetIds:owner?.prismBinding?.viewDatasetIds||[],
      bindingSeriesIndices:(owner?.prismBinding?.viewDatasetIds||owner?.prismBinding?.datasetIds||[])
        .map(id=>(owner?.prismBinding?.graphDatasetIds||[]).indexOf(id)),
      presentation:owner?.payload?.config?.prismDatasetPresentation||[],
      plotStyles:owner?.payload?.config?.plotStyles||{},
      sourceBytes:Array.from(new Uint8Array(source.bytes)),
      candidateBytes:preflight.candidateBytes?Array.from(new Uint8Array(preflight.candidateBytes)):null};
  },sourceId);
}

async function writeNativeCandidateEvidence(test,audit,metadata){
  if(!audit.available){
    await test.info().attach('native-pattern-blocked-preflight',{contentType:'application/json',
      body:JSON.stringify({reason:audit.reason,changes:audit.changes,plan:audit.plan})});
  }
  expect(audit.available,audit.reason||'native pattern preflight must produce a candidate').toBe(true);
  expect(audit.status).toBe('candidate');
  expect(audit.sourceFormat).toBe('prism');
  expect(audit.ownerTabId).toBeTruthy();
  expect(audit.bindingSourceId).toBe(metadata.sourceId);
  expect(audit.graphId).toBeTruthy();
  expect(audit.graphIds).toContain(audit.graphId);
  expect(audit.candidateBytes?.length).toBeGreaterThan(0);
  const requests=audit.plan?.changes?.flatMap(change=>change.requested||[])||[];
  const affectedPlotIds=metadata.affectedPlotIds||[metadata.targetPlotId];
  for(const plotId of affectedPlotIds){
    const nativePlotPath=`/payload/config/plotStyles/plot:${plotId}/traceShapeStyle/`;
    expect(requests.some(edit=>edit.path===`${nativePlotPath}fillPattern`
      &&edit.value===`prism-${String(metadata.expectedPatternCode).padStart(2,'0')}`)).toBe(true);
    expect(requests.some(edit=>edit.path===`${nativePlotPath}fillPatternColor`
      &&String(edit.value).toLowerCase()===metadata.expectedPatternColor.toLowerCase())).toBe(true);
  }
  expect(audit.plan.changes.some(change=>change.tabId===audit.ownerTabId&&change.graphId===audit.graphId)).toBe(true);
  expect(requests.some(edit=>/\/colors\/0$/.test(edit.path))).toBe(false);
  const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
  const certDir=process.env.PRISM_PATTERN_CERT_OUTPUT
    ?path.resolve(process.env.PRISM_PATTERN_CERT_OUTPUT):test.info().outputPath('prism-pattern-writer');
  await fs.mkdir(certDir,{recursive:true});
  const prefix=metadata.caseId||metadata.graphType;
  const sourceFile=path.join(certDir,`${prefix}-source.prism`),candidateFile=path.join(certDir,`${prefix}-candidate.prism`);
  const sourceBytes=Buffer.from(audit.sourceBytes),candidateBytes=Buffer.from(audit.candidateBytes);
  await fs.writeFile(sourceFile,sourceBytes);await fs.writeFile(candidateFile,candidateBytes);
  const sha256=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
  const manifest={schemaVersion:1,caseId:prefix,editScope:metadata.editScope||'plot',
    affectedPlotIds,component:'box',graphType:metadata.graphType,
    sourceFile:path.basename(sourceFile),candidateFile:path.basename(candidateFile),
    ownerTabId:audit.ownerTabId,sourceId:metadata.sourceId,bindingSourceId:audit.bindingSourceId,
    graphId:audit.graphId,graphIds:audit.graphIds,
    tableType:audit.tableType,bindingDatasetIds:audit.bindingDatasetIds,
    bindingGraphDatasetIds:audit.bindingGraphDatasetIds,bindingViewDatasetIds:audit.bindingViewDatasetIds,planOwners:audit.planOwners,
    bindingSeriesIndices:audit.bindingSeriesIndices,
    presentation:audit.presentation,
    plotStyles:audit.plotStyles,
    targetPlotId:metadata.targetPlotId,siblingPlotId:metadata.siblingPlotId,
    baselinePatternCode:metadata.baselinePatternCode,expectedPatternCode:metadata.expectedPatternCode,
    expectedPatternColor:metadata.expectedPatternColor,expectedBackgroundRgba:metadata.expectedBackgroundRgba,
    sourceHash:sha256(sourceBytes),candidateHash:sha256(candidateBytes),sourceFormat:audit.sourceFormat,
    changes:audit.plan.changes};
  const manifestFile=path.join(certDir,`${prefix}-manifest.json`);
  await fs.writeFile(manifestFile,JSON.stringify(manifest,null,2));
  const summary={available:audit.available,status:audit.status,graphId:audit.graphId,
    graphIds:audit.graphIds,changes:audit.plan.changes,artifact:{directory:certDir,manifest:manifestFile}};
  await test.info().attach(`${prefix}-native-pattern-preflight`,{contentType:'application/json',body:JSON.stringify(summary)});
  return manifest;
}

test('pattern pixels never overwrite an inward or centered translucent border', async ({page}) => {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  const results=await page.evaluate(async () => {
    const ns='http://www.w3.org/2000/svg';
    const cases=[];
    for(const inner of [false,true]){
      const render=async patterned=>{
        const svg=document.createElementNS(ns,'svg');
        svg.setAttribute('width','80');
        svg.setAttribute('height','80');
        const rect=document.createElementNS(ns,'rect');
        for(const [key,value] of Object.entries({x:10,y:10,width:60,height:60,fill:'#fff',stroke:'#000','stroke-width':12,'stroke-opacity':0.5})){
          rect.setAttribute(key,String(value));
        }
        svg.appendChild(rect);
        if(patterned){Shared.fillPatterns.apply(svg,rect,'prism-10',{color:'#ff0000'});}
        if(inner){Shared.svgGeometry.applyInnerStroke(rect);}
        const image=new Image();
        const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)],{type:'image/svg+xml'}));
        try{
          image.src=url;
          await image.decode();
          const canvas=document.createElement('canvas');
          canvas.width=80;canvas.height=80;
          const ctx=canvas.getContext('2d');
          ctx.drawImage(image,0,0);
          return ctx.getImageData(0,0,80,80).data;
        }finally{URL.revokeObjectURL(url);}
      };
      const plain=await render(false), patterned=await render(true);
      let borderDifferences=0,interiorDifferences=0;
      for(let y=25;y<55;y++){
        for(let x=11;x<(inner?21:15);x++){
          const i=(y*80+x)*4;
          if(plain.slice(i,i+4).some((value,j)=>value!==patterned[i+j])){borderDifferences++;}
        }
        for(let x=25;x<55;x++){
          const i=(y*80+x)*4;
          if(plain.slice(i,i+4).some((value,j)=>value!==patterned[i+j])){interiorDifferences++;}
        }
      }
      cases.push({borderDifferences,interiorDifferences});
    }
    return cases;
  });
  for(const result of results){
    expect(result.borderDifferences).toBe(0);
    expect(result.interiorDifferences).toBeGreaterThan(0);
  }
});

test('Box bar fills use 19 actual Prism vector textures without replacing the source color', async ({page}) => {
  test.setTimeout(90_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  await openComponentFromWelcome(page,
    {type:'box',pageId:'boxPage',exampleButtonId:'boxLoadExample'},
    {first:true});
  await selectReplicateMode(page, 'box', 'grouped');
  await clickExampleButton(page, 'box');
  await page.locator('#boxGraphType').selectOption('bar');
  await page.locator('#boxShowLegend').check();
  const selector='#boxPage:not([hidden]) #boxPlot svg [data-box-shape="body"]';
  const legend='#boxSvg [data-box-legend] [data-legend-swatch][data-legend-index="0"]';
  await page.waitForSelector(selector,{timeout:30_000});
  const before=await page.locator(selector).first().getAttribute('fill');
  await page.locator(selector).first().dispatchEvent('click');
  await selectPattern(page,'prism-09');
  await expectPatternOnShape(page,selector,'prism-09');
  await expectPatternOnShape(page,legend,'prism-09');
  expect(await page.locator(selector).first().getAttribute('fill')).toBe(before);

  // The last dense Prism texture is independently selectable and exported as
  // a vector tile; changing style never modifies the underlying data shape.
  await page.locator(selector).first().dispatchEvent('click');
  await selectPattern(page,'prism-19');
  await expectPatternOnShape(page,selector,'prism-19');
  await expectPatternOnShape(page,legend,'prism-19');
  await expect(page.locator('#boxSvg [data-legend-swatch][data-legend-index="1"] + [data-fill-pattern]')).toHaveCount(0);
  expect(await page.locator(selector).first().getAttribute('fill')).toBe(before);
});

test('Histogram bar textures share the Box vector catalog but stay owner-scoped', async ({page, browser}) => {
  test.setTimeout(90_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  await openComponentFromWelcome(page,
    {type:'hist',pageId:'histPage',exampleButtonId:'histLoadExample'},
    {first:true,loadExample:true});
  const selector='#histPage:not([hidden]) #histSvg .hist-trace-fill';
  await page.waitForSelector(selector,{timeout:45_000});
  const before=await page.locator(selector).first().getAttribute('fill');
  await page.locator(selector).first().dispatchEvent('click');
  await selectPattern(page,'prism-18');
  await expectPatternOnShape(page,selector,'prism-18');
  const legend = '#histSvg [data-series-role="legend-swatch"][data-legend-index="0"]';
  await expectPatternOnShape(page,legend,'prism-18');
  const swatch = await page.locator(legend).evaluate(node => {
    const { width, height } = node.getBBox();
    const fontSize = Number(node.parentNode.dataset.legendContentFontSize);
    return { width, height, fontSize };
  });
  expect(swatch.width).toBe(Math.max(12, Math.round(swatch.fontSize * 1.15)));
  expect(swatch.height).toBe(Math.max(6, Math.round(swatch.fontSize * 0.55)));
  await expect(page.locator('#histSvg [data-legend-swatch][data-legend-index="1"] + [data-fill-pattern]')).toHaveCount(0);
  expect(await page.locator(selector).first().getAttribute('fill')).toBe(before);

  const archive = await page.evaluate(async () => {
    const blob = await Main.sessionActions.buildWorkspaceArchiveBlob(Main.tabs.getSessionActionsContext(), { scope: 'workspace' });
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  const reopened = await browser.newPage();
  try {
    await installLocalCdnOverrides(reopened);
    await reopened.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await reopened.locator('#workspaceSessionInput').setInputFiles({
      name: 'histogram-legend.graph',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from(archive)
    });
    await expectPatternOnShape(reopened, selector, 'prism-18');
    await expectPatternOnShape(reopened, legend, 'prism-18');
  } finally {
    await reopened.close();
  }
});


test('Prism pattern popup shows one fixed-width swatch per option and stays open while scrolling', async ({page}) => {
  test.setTimeout(90_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  await openComponentFromWelcome(page,
    {type:'box',pageId:'boxPage',exampleButtonId:'boxLoadExample'},
    {first:true,loadExample:true});
  await page.locator('#boxGraphType').selectOption('bar');
  const selector='#boxPage:not([hidden]) #boxPlot svg [data-box-shape="body"]';
  await page.waitForSelector(selector,{timeout:30_000});
  await page.locator(selector).first().dispatchEvent('click');
  const picker=page.locator('.shared-fill-pattern-picker:visible').last();
  await picker.click();
  const menu=page.locator('.shared-fill-pattern-menu:visible');
  await expect(menu.locator('[role="option"]')).toHaveCount(PATTERN_COUNT+1);

  const geometry=await menu.evaluate(node=>{
    const swatch=node.querySelector('.shared-fill-pattern-menu__swatch');
    const css=getComputedStyle(swatch);
    return {
      width:node.getBoundingClientRect().width,
      swatchWidth:swatch.getBoundingClientRect().width,
      repeat:css.backgroundRepeat,
      size:css.backgroundSize,
      maxScroll:node.scrollHeight-node.clientHeight
    };
  });
  expect(geometry.width).toBeLessThanOrEqual(86);
  expect(geometry.swatchWidth).toBe(62);
  expect(geometry.repeat).toBe('no-repeat');
  expect(geometry.size).toBe('60px 24px');
  expect(geometry.maxScroll).toBeGreaterThan(0);

  await menu.hover();
  await page.mouse.wheel(0,600);
  await expect.poll(()=>menu.evaluate(node=>node.scrollTop)).toBeGreaterThan(0);
  await expect(menu).toBeVisible();
  await expect(picker).toHaveAttribute('aria-expanded','true');
  await menu.locator('[data-pattern="prism-19"]').click();
  await expect(menu).toBeHidden();
  await expect(picker).toHaveAttribute('aria-expanded','false');
  await expectPatternOnShape(page,selector,'prism-19');
});

test('native Box patterns retain independent ink and same-type owners through editing and graph reopen', async ({page,browser}) => {
  test.setTimeout(120_000);
  const fs=require('node:fs'),path=require('node:path');
  const Zip=require('../../libs/jszip.min.js');
  globalThis.Shared=globalThis.Shared || {};
  globalThis.Shared.prismBinary=require('../../js/shared/prismBinary.js');
  require('../../js/shared/prismCapabilities.js');
  globalThis.pako=require('../../libs/pako.min.js');
  const codec=require('../../js/shared/prismCodec.js');
  const source=fs.readFileSync(path.join(__dirname,
    '../../__tests__/fixtures/prism-binary/v10/matched-pzfx/individual-baseline-boxplot.prism'));
  const body='#boxPage:not([hidden]) #boxPlot svg [data-box-shape="body"][data-plot-object-id="0"]';
  await installLocalCdnOverrides(page);
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  page.on('dialog',dialog=>dialog.accept());
  const owners=[];
  for(const code of [19,1]){
    const zip=await Zip.loadAsync(source);
    const document=JSON.parse(await zip.file('document.json').async('string'));
    const member=`graphs/${document.sheets.graphs[0]}/data.bin`;
    let raw=codec.patchSeriesFillPattern(await zip.file(member).async('uint8array'),0,code).after;
    const options={component:'box',graphType:'box',tableFormat:'column'};
    const baseline=codec.readGraphStyleBaseline(raw,'/payload/config/colors/0',options);
    expect(baseline.found).toBe(true);
    raw=codec.patchGraphStyleFields(raw,[{path:'/payload/config/colors/0',baseline:baseline.value,
      value:'rgba(230,30,60,0.502)'}],options).after;
    const inkPath='/payload/config/shapeStyles/0/fillPatternColor';
    raw=codec.patchGraphStyleFields(raw,[{path:inkPath,
      baseline:codec.readGraphStyleBaseline(raw,inkPath,options).value,value:'#000000'}],options).after;
    zip.file(member,raw);
    await page.locator('#welcomeGraphFileInput').setInputFiles({name:`native-pattern-${code}.prism`,
      mimeType:'application/octet-stream',buffer:await zip.generateAsync({type:'nodebuffer'})});
    await expect.poll(()=>page.evaluate(()=>Main.session.workspaceState.tabs.filter(tab=>!tab.isWelcome).length)).toBe(owners.length+1);
    const owner=await page.evaluate(()=>{
      const tab=Main.session.getActiveTab();
      return {id:tab.id,sourceId:tab.prismBinding?.sourceId};
    });
    await waitForOwnerReady(page,{type:'box',expectedTabId:owner.id,requireMountedRoot:true,requirePublished:true,requireIdle:true});
    await expect.poll(()=>page.evaluate(id=>Main.session.workspaceState.tabs
      .find(tab=>tab.id===id)?.prismBinding?.sourceId,owner.id)).toBeTruthy();
    owner.sourceId=await page.evaluate(id=>Main.session.workspaceState.tabs
      .find(tab=>tab.id===id).prismBinding.sourceId,owner.id);
    const ownerAudit=await page.evaluate(()=>{
      const tab=Main.session.getActiveTab();
      const ownerSession=Components.box.__testHooks.getSession(tab.id,{create:false});
      const body=document.querySelector('#boxPage:not([hidden]) #boxPlot svg [data-box-shape="body"][data-plot-object-id="0"]');
      const overlay=body?.nextElementSibling;
      const patternId=/^url\(#([^)]+)\)$/.exec(overlay?.getAttribute('fill')||'')?.[1]||null;
      const pattern=patternId?body.closest('svg')?.querySelector(`pattern[id="${patternId}"]`):null;
      return {
        owner:{tabId:tab.id,sourceId:tab.prismBinding?.sourceId},
        plotStyle:ownerSession?.state?.styles?.plotStyles?.['plot:0']||null,
        presentation:(ownerSession?.state?.prismDatasetPresentation||[]).filter(record=>String(record.plotObjectId)==='0'),
        render:{bodyFill:body?.getAttribute('fill')||null,bodyFillComputed:body?getComputedStyle(body).fill:null,
          bodyFillOpacity:body?getComputedStyle(body).fillOpacity:null,bodyOpacity:body?getComputedStyle(body).opacity:null,
          patternCode:overlay?.getAttribute('data-fill-pattern')||null,
          patternInk:pattern?.querySelector('path')?.getAttribute('fill')||pattern?.querySelector('path')?.getAttribute('stroke')||null}
      };
    });
    await test.info().attach(`native-pattern-${code}`,{contentType:'application/json',body:JSON.stringify(ownerAudit)});
    await expectPatternOnShape(page,body,`prism-${String(code).padStart(2,'0')}`);
    const ink=await page.locator(body).first().evaluate(shape=>{
      const overlay=shape.nextElementSibling;
      const id=overlay.getAttribute('fill').slice(5,-1);
      const path=shape.closest('svg').querySelector(`pattern[id="${id}"] path`);
      return {fill:path.getAttribute('fill'),overlayOpacity:getComputedStyle(overlay).opacity,
        overlayFillOpacity:getComputedStyle(overlay).fillOpacity};
    });
    expect(ink).toEqual({fill:'#000000',overlayOpacity:'1',overlayFillOpacity:'1'});
    expectTranslucentRed(ownerAudit.render.bodyFillComputed);
    expect(ownerAudit.render.bodyFillOpacity).toBe('1');
    expect(ownerAudit.render.bodyOpacity).toBe('1');
    expect(owner.sourceId).toBeTruthy();
    owners.push({...owner,pattern:`prism-${String(code).padStart(2,'0')}`,
      bodyFill:ownerAudit.render.bodyFill,bodyFillComputed:ownerAudit.render.bodyFillComputed});
  }
  expect(new Set(owners.map(owner=>owner.sourceId)).size).toBe(owners.length);
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${owners[0].id}"]`).click();
  await waitForOwnerReady(page,{type:'box',expectedTabId:owners[0].id,requireMountedRoot:true,requirePublished:true,requireIdle:true});
  await page.locator(body).first().dispatchEvent('click');
  await selectPattern(page,'prism-06');
  const inkInput=page.locator('.shared-fill-pattern-ink:visible').last();
  await expect(inkInput).toBeVisible();
  await inkInput.evaluate(input=>{
    input.value='#123456';
    input.dispatchEvent(new Event('input',{bubbles:true}));
    input.dispatchEvent(new Event('change',{bubbles:true}));
  });
  await expectPatternInkOnShape(page,body,'#123456');
  const editedBackground=await page.locator(body).first().evaluate(shape=>({
    fill:shape.getAttribute('fill'),computed:getComputedStyle(shape).fill,
    fillOpacity:getComputedStyle(shape).fillOpacity,opacity:getComputedStyle(shape).opacity
  }));
  expect(editedBackground.fill).toBe(owners[0].bodyFill);
  expect(editedBackground.computed).toBe(owners[0].bodyFillComputed);
  expect(editedBackground.fillOpacity).toBe('1');
  expect(editedBackground.opacity).toBe('1');
  owners[0].pattern='prism-06';
  await expectPatternOnShape(page,body,owners[0].pattern);
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${owners[1].id}"]`).click();
  await waitForOwnerReady(page,{type:'box',expectedTabId:owners[1].id,requireMountedRoot:true,requirePublished:true,requireIdle:true});
  await expectPatternOnShape(page,body,owners[1].pattern);
  await expectPatternInkOnShape(page,body,'#000000');
  const nativeSaveAudit=await captureNativePreflight(page,owners[0].sourceId);
  await writeNativeCandidateEvidence(test,nativeSaveAudit,{sourceId:owners[0].sourceId,
    graphType:'box',targetPlotId:0,siblingPlotId:1,baselinePatternCode:19,
    expectedPatternCode:6,expectedPatternColor:'#123456',expectedBackgroundRgba:[230,30,60,128]});
  const archive=await page.evaluate(async()=>{
    const blob=await Main.sessionActions.buildWorkspaceArchiveBlob(Main.tabs.getSessionActionsContext(),{scope:'workspace'});
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  await page.close();
  const reopened=await browser.newPage();
  try{
    await installLocalCdnOverrides(reopened);
    await reopened.goto('/index.html',{waitUntil:'domcontentloaded'});
    reopened.on('dialog',dialog=>dialog.accept());
    await reopened.locator('#workspaceSessionInput').setInputFiles({name:'native-pattern-owners.graph',
      mimeType:'application/octet-stream',buffer:Buffer.from(archive)});
    await expect.poll(()=>reopened.evaluate(()=>Main.session.workspaceState.tabs.filter(tab=>!tab.isWelcome).length)).toBe(2);
    for(const expected of owners){
      const id=await reopened.evaluate(sourceId=>Main.session.workspaceState.tabs.find(tab=>tab.prismBinding?.sourceId===sourceId)?.id,expected.sourceId);
      expect(id).toBeTruthy();
      await reopened.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${id}"]`).click();
      await waitForOwnerReady(reopened,{type:'box',expectedTabId:id,requireMountedRoot:true,requirePublished:true,requireIdle:true});
      await expectPatternOnShape(reopened,body,expected.pattern);
      await expectPatternInkOnShape(reopened,body,expected.sourceId===owners[0].sourceId?'#123456':'#000000');
      const background=await reopened.locator(body).first().evaluate(shape=>({
        fill:shape.getAttribute('fill'),computed:getComputedStyle(shape).fill,
        fillOpacity:getComputedStyle(shape).fillOpacity,opacity:getComputedStyle(shape).opacity
      }));
      expect(background.fill).toBe(expected.bodyFill);
      expect(background.computed).toBe(expected.bodyFillComputed);
      expect(background.fillOpacity).toBe('1');
      expect(background.opacity).toBe('1');
    }
  }finally{await reopened.close();}
});

test('native Bar preset and ink edits yield a source-bound candidate',async({page})=>{
  test.setTimeout(120_000);
  const fs=require('node:fs'),path=require('node:path');
  const Zip=require('../../libs/jszip.min.js');
  globalThis.Shared=globalThis.Shared||{};
  globalThis.Shared.prismBinary=require('../../js/shared/prismBinary.js');
  require('../../js/shared/prismCapabilities.js');
  globalThis.pako=require('../../libs/pako.min.js');
  const codec=require('../../js/shared/prismCodec.js');
  const source=fs.readFileSync(path.join(__dirname,
    '../../__tests__/fixtures/prism-binary/v10/controlled/individual-baseline-bar.prism'));
  const zip=await Zip.loadAsync(source);
  const document=JSON.parse(await zip.file('document.json').async('string'));
  const member=`graphs/${document.sheets.graphs[0]}/data.bin`;
  let raw=await zip.file(member).async('uint8array');
  for(const [plotObjectId,code] of [[0,19],[1,1]])raw=codec.patchSeriesFillPattern(raw,plotObjectId,code).after;
  const options={component:'box',graphType:'bar',tableFormat:'column'};
  const backgroundPath='/payload/config/colors/0';
  let baseline=codec.readGraphStyleBaseline(raw,backgroundPath,options);
  expect(baseline.found).toBe(true);
  raw=codec.patchGraphStyleFields(raw,[{path:backgroundPath,baseline:baseline.value,
    value:'rgba(230,30,60,0.502)'}],options).after;
  const inkPath='/payload/config/shapeStyles/0/fillPatternColor';
  baseline=codec.readGraphStyleBaseline(raw,inkPath,options);
  expect(baseline.found).toBe(true);
  raw=codec.patchGraphStyleFields(raw,[{path:inkPath,baseline:baseline.value,value:'#000000'}],options).after;
  zip.file(member,raw);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  page.on('dialog',dialog=>dialog.accept());
  await page.locator('#welcomeGraphFileInput').setInputFiles({name:'native-bar-pattern.prism',
    mimeType:'application/octet-stream',buffer:await zip.generateAsync({type:'nodebuffer'})});
  await expect.poll(()=>page.evaluate(()=>Main.session.workspaceState.tabs.filter(tab=>!tab.isWelcome).length)).toBe(1);
  const owner=await page.evaluate(()=>{const tab=Main.session.getActiveTab();return {id:tab.id,sourceId:tab.prismBinding?.sourceId};});
  await waitForOwnerReady(page,{type:'box',expectedTabId:owner.id,requireMountedRoot:true,requirePublished:true,requireIdle:true});
  await expect.poll(()=>page.evaluate(id=>Main.session.workspaceState.tabs.find(tab=>tab.id===id)?.prismBinding?.sourceId,owner.id)).toBeTruthy();
  owner.sourceId=await page.evaluate(id=>Main.session.workspaceState.tabs.find(tab=>tab.id===id).prismBinding.sourceId,owner.id);
  const body='#boxPage:not([hidden]) #boxPlot svg [data-box-shape="body"][data-plot-object-id="0"]';
  await expectPatternOnShape(page,body,'prism-19');
  const originalBackground=await page.locator(body).first().evaluate(shape=>({fill:shape.getAttribute('fill'),computed:getComputedStyle(shape).fill}));
  expectTranslucentRed(originalBackground.computed);
  await page.locator(body).first().dispatchEvent('click');
  await selectPattern(page,'prism-06');
  const ink=page.locator('.shared-fill-pattern-ink:visible').last();
  await ink.evaluate(input=>{input.value='#123456';input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));});
  await expectPatternOnShape(page,body,'prism-06');
  await expectPatternInkOnShape(page,body,'#123456');
  const editedBackground=await page.locator(body).first().evaluate(shape=>({fill:shape.getAttribute('fill'),computed:getComputedStyle(shape).fill}));
  expect(editedBackground).toEqual(originalBackground);
  const audit=await captureNativePreflight(page,owner.sourceId);
  await writeNativeCandidateEvidence(test,audit,{sourceId:owner.sourceId,graphType:'bar',targetPlotId:0,
    siblingPlotId:1,baselinePatternCode:19,expectedPatternCode:6,expectedPatternColor:'#123456',
    expectedBackgroundRgba:[230,30,60,128]});
});

for(const graphType of ['bar','box']){
test(`native Column ${graphType} global preset and ink edit every retained plot without changing backgrounds`,async({page})=>{
  test.setTimeout(120_000);
  const fs=require('node:fs'),path=require('node:path');
  const fixture=graphType==='bar'
    ?'controlled/individual-baseline-bar.prism':'matched-pzfx/individual-baseline-boxplot.prism';
  const source=fs.readFileSync(path.join(__dirname,
    '../../__tests__/fixtures/prism-binary/v10',fixture));
  await installLocalCdnOverrides(page);
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  page.on('dialog',dialog=>dialog.accept());
  await page.locator('#welcomeGraphFileInput').setInputFiles({name:`native-global-${graphType}-pattern.prism`,
    mimeType:'application/octet-stream',buffer:source});
  await expect.poll(()=>page.evaluate(()=>Main.session.workspaceState.tabs.filter(tab=>!tab.isWelcome).length)).toBe(1);
  const owner=await page.evaluate(()=>{const tab=Main.session.getActiveTab();return {id:tab.id,sourceId:tab.prismBinding?.sourceId};});
  await waitForOwnerReady(page,{type:'box',expectedTabId:owner.id,requireMountedRoot:true,requirePublished:true,requireIdle:true});
  await expect.poll(()=>page.evaluate(id=>Main.session.workspaceState.tabs.find(tab=>tab.id===id)?.prismBinding?.sourceId,owner.id)).toBeTruthy();
  owner.sourceId=await page.evaluate(id=>Main.session.workspaceState.tabs.find(tab=>tab.id===id)?.prismBinding?.sourceId,owner.id);
  expect(owner.sourceId).toBeTruthy();
  const plotIds=await page.evaluate(()=>{
    const tab=Main.session.getActiveTab();
    return Array.from(new Set((tab.payload?.config?.prismDatasetPresentation||[])
      .filter(item=>item?.plotObjectId!=null).map(item=>String(item.plotObjectId))));
  });
  expect(plotIds.length).toBeGreaterThan(1);
  const bodyFor=id=>`#boxPage:not([hidden]) #boxPlot svg [data-box-shape="body"][data-plot-object-id="${id}"]`;
  const backgrounds={};
  for(const id of plotIds){
    const body=bodyFor(id);
    await expect(page.locator(body).first()).toBeVisible();
    backgrounds[id]=await page.locator(body).first().evaluate(shape=>({
      fill:shape.getAttribute('fill'),computed:getComputedStyle(shape).fill,
      fillOpacity:getComputedStyle(shape).fillOpacity,opacity:getComputedStyle(shape).opacity
    }));
  }
  await page.locator(bodyFor(plotIds[0])).first().click();
  const scope=page.locator('.box-shape-controls select').first();
  await expect(scope).toBeVisible();
  await scope.selectOption('global');
  await expect(scope).toHaveValue('global');
  await selectPattern(page,'prism-06');
  const ink=page.locator('.shared-fill-pattern-ink:visible').last();
  await expect(ink).toBeVisible();
  await ink.evaluate(input=>{input.value='#123456';input.dispatchEvent(new Event('input',{bubbles:true}));
    input.dispatchEvent(new Event('change',{bubbles:true}));});
  for(const id of plotIds){
    await expectPatternOnShape(page,bodyFor(id),'prism-06');
    await expectPatternInkOnShape(page,bodyFor(id),'#123456');
    const after=await page.locator(bodyFor(id)).first().evaluate(shape=>({
      fill:shape.getAttribute('fill'),computed:getComputedStyle(shape).fill,
      fillOpacity:getComputedStyle(shape).fillOpacity,opacity:getComputedStyle(shape).opacity
    }));
    expect(after).toEqual(backgrounds[id]);
  }
  const audit=await captureNativePreflight(page,owner.sourceId);
  await writeNativeCandidateEvidence(test,audit,{sourceId:owner.sourceId,graphType,caseId:`${graphType}-global`,
    editScope:'global',targetPlotId:Number(plotIds[0]),affectedPlotIds:plotIds.map(Number),
    expectedPatternCode:6,expectedPatternColor:'#123456'});
});
}
