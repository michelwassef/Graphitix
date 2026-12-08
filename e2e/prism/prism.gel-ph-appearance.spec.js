'use strict';
const { privateWitnessUnavailable } = require('../helpers/privateWitness');

const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const { waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');

test('GelComponent pH: ordinary legend, reference line and singleton strip survive owner activation and reopen', async ({ page }, testInfo) => {
  const fixture = process.env.GRAPHITIX_PRISM_GEL_PH_FIXTURE;
  test.skip(privateWitnessUnavailable('GRAPHITIX_PRISM_GEL_PH_FIXTURE'), '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires the private GelComponent_pH reference');
  test.setTimeout(240_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  const ids = {
    legend:'A5ED7D5D-A17E-4513-8785-5A07AAAC896B',
    reference:'B267185B-5B4C-4F9F-829B-7D3F71A1F95A',
    singleton:'5F7ADB70-E0F8-4A46-A1AD-D02305AA7789'
  };
  const owners = () => page.evaluate(() => window.Main.session.workspaceState.tabs
    .filter(tab => tab.prismBinding?.graphId && ['scatter','box'].includes(tab.type))
    .map(tab => ({id:tab.id,graphId:tab.prismBinding.graphId,type:tab.type})));
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  await expect.poll(async () => (await owners()).length,{timeout:60_000}).toBeGreaterThanOrEqual(4);
  await page.waitForFunction(() => window.Main.session.workspaceState.prismImportOperation?.active !== true);
  await waitForDocumentOpenComplete(page);
  const verify = async (capture = false) => {
    const tabs = await owners();
    for(const [kind,id] of Object.entries(ids)){
      const owner = tabs.find(tab => tab.graphId === id);
      expect(owner).toBeTruthy();
      if(await page.evaluate(() => window.Main.session.workspaceState.activeTabId) !== owner.id){
        await page.evaluate(id => window.Main.tabs.activateTab(id,{reason:'gel-ph-native-round-trip'}),owner.id);
      }
      await waitForComponentOwnerReady(page,owner.type,{expectedTabId:owner.id,requireIdle:true,requireMountedRoot:true,requirePublished:true});
      const plot = page.locator(owner.type === 'box' ? '#boxPlot svg' : '#scatterPlot svg').first();
      if(kind === 'legend'){
        await expect(plot.locator('text[data-font-role="legend"]')).toHaveText(['PEG-VS','PEG-DT','RGD','PEG-VS & RGD','PEG-DT & Pan']);
        await expect(plot.locator('[data-equation-reference-line]')).toHaveCount(1);
        const equations = await page.evaluate(id => window.Main.session.workspaceState.tabs.find(t=>t.id===id).payload.config.axis.equationLines,owner.id);
        expect(equations).toHaveLength(1);
        expect(equations[0]).toMatchObject({slope:1,intercept:0,linePattern:'dashed'});
      }else if(kind === 'reference'){
        const line = plot.locator('line[stroke="#000000"][stroke-dasharray]');
        await expect(line).toHaveCount(1);
        await expect(line).toHaveAttribute('stroke-width','2.8744');
        expect(await line.getAttribute('stroke-opacity')).toBeNull();
        const points = await plot.locator('[data-plot-point]').evaluateAll(nodes=>nodes.map(n=>{
          const style=getComputedStyle(n);
          return {plot:JSON.parse(n.dataset.scatterPointInteraction).plotObjectId,
            fill:Number(style.fillOpacity),stroke:Number(style.strokeOpacity),
            color:style.stroke,width:parseFloat(style.strokeWidth)};
        }));
        expect(points).toHaveLength(36);
        const hollow=points.filter(p=>p.fill===0&&p.stroke===1&&p.color!=='none'&&p.width>0);
        expect(new Set(hollow.map(p=>p.plot)).size).toBe(4);
        expect(hollow.length).toBeGreaterThan(0);
      }else{
        await expect(plot.locator('[data-box-point-interaction]')).toHaveCount(10);
        await expect(plot.locator('g[data-summary]')).toHaveCount(0);
        const separators = plot.locator('line[data-box-category-separator="1"]');
        await expect(separators).toHaveCount(2);
        const entries = await page.evaluate(id=>window.Main.session.workspaceState.tabs.find(t=>t.id===id).payload.config.axis.categoricalSeparators,owner.id);
        expect(entries).toMatchObject([
          {before:[4],after:[5],lineColor:'#000000',linePattern:'dashed',lineTransparency:0},
          {before:[6],after:[7],lineColor:'#000000',linePattern:'dashed',lineTransparency:0}
        ]);
        const positions = await plot.evaluate(svg=>{
          const ticks = Array.from(svg.querySelectorAll('[data-box-major-tick-axis="x"]'),n=>Number(n.getAttribute('x1'))).sort((a,b)=>a-b);
          return {ticks,lines:Array.from(svg.querySelectorAll('line[data-box-category-separator="1"]'),n=>Number(n.getAttribute('x1'))).sort((a,b)=>a-b)};
        });
        expect(positions.ticks).toHaveLength(10);
        expect(positions.lines[0]).toBeCloseTo((positions.ticks[4]+positions.ticks[5])/2,4);
        expect(positions.lines[1]).toBeCloseTo((positions.ticks[6]+positions.ticks[7])/2,4);
      }
      if(capture) await plot.screenshot({path:testInfo.outputPath(kind+'.png')});
    }
  };
  await verify(true);
  await verify();
  const archive = await buildWorkspaceArchive(page,{scope:'workspace',reason:'gel-ph-appearance'});
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'box'});
  await waitForDocumentOpenComplete(page);
  await verify();
});


for(const specimen of [
  {name:'GelComponent pH',env:'GRAPHITIX_PRISM_GEL_PH_FIXTURE',uid:'A5ED7D5D-A17E-4513-8785-5A07AAAC896B',count:4},
  {name:'XY identity',env:'GRAPHITIX_PRISM_IDENTITY_FIXTURE',uid:'431FEA0B-1156-437D-9194-98B6F47BD9AF',count:1}
]){
test(specimen.name+' identity-line field contract through ordinary mounted editor and container admission', async ({page},testInfo)=>{
  const fixture=process.env[specimen.env];
  test.skip(privateWitnessUnavailable(specimen.env), '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires the private native identity reference');
  test.setTimeout(240_000);
  const fs=require('node:fs');
  const {installPrismCopyProbe,exportPrismCopy}=require('../helpers/prismCopyDriver');
  const original=fs.readFileSync(fixture);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  const {uid}=specimen;
  const owners=()=>page.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.prismBinding?.graphId)
    .map(t=>({id:t.id,graphId:t.prismBinding.graphId,type:t.type,lines:t.payload.config.axis?.equationLines})));
  await expect.poll(async()=>(await owners()).length,{timeout:60_000}).toBeGreaterThanOrEqual(specimen.count);
  await page.waitForFunction(()=>!Main.session.workspaceState.prismImportOperation?.active);
  await waitForDocumentOpenComplete(page);
  const activate=async()=>{
    const owner=(await owners()).find(t=>t.graphId===uid);
    expect(owner).toBeTruthy();
    if(await page.evaluate(()=>Main.session.workspaceState.activeTabId)!==owner.id){
      await page.evaluate(id=>Main.tabs.activateTab(id,{reason:'identity-contract-witness'}),owner.id);
    }
    await waitForComponentOwnerReady(page,owner.type,{expectedTabId:owner.id,requireIdle:true,requireMountedRoot:true,requirePublished:true});
    return owner;
  };
  const initial=await activate();
  const siblings=(await owners()).filter(t=>t.graphId!==uid).map(({graphId,lines})=>({graphId,lines}));
  expect(initial.lines).toHaveLength(1);
  await page.locator('#scatterPage:not([hidden]) [data-axis-control="1"][data-axis-key="y"]').first().dispatchEvent('click');
  await page.getByRole('button',{name:'Additional ticks/lines',exact:true}).click();
  const row=page.locator('.axis-controls-panel__equation-row');
  await expect(row).toHaveCount(1);
  const width=await page.evaluate(()=>Shared.prismCapabilities.strokeWidthToCssPixels(6));
  await row.getByLabel('Width',{exact:true}).fill(String(width));
  await row.getByLabel('Width',{exact:true}).dispatchEvent('change');
  await row.getByLabel('Pattern',{exact:true}).selectOption('dotted');
  const requested=[{...initial.lines[0],lineWidth:width,linePattern:'dotted'}];
  await expect.poll(async()=>(await owners()).find(t=>t.graphId===uid).lines).toEqual(requested);
  expect((await owners()).filter(t=>t.graphId!==uid).map(({graphId,lines})=>({graphId,lines}))).toEqual(siblings);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'identity-contract-witness'});
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:initial.type});
  await waitForDocumentOpenComplete(page);
  await activate();
  expect((await owners()).find(t=>t.graphId===uid).lines).toEqual(requested);
  expect((await owners()).filter(t=>t.graphId!==uid).map(({graphId,lines})=>({graphId,lines}))).toEqual(siblings);
  const preflight=await page.evaluate(async()=>{
    const tab=Main.session.getActiveTab(),descriptor=Main.session.workspaceState.sourceDocuments.find(d=>d.sourceId===tab.prismBinding.sourceId);
    const result=await Main.prismDocuments.preflightSaveToPrism(Main.tabs.getSessionActionsContext(),{
      initiatingTabId:tab.id,sourceId:descriptor.sourceId,sourceGeneration:descriptor.sourceGeneration
    });
    return {status:result.status,result:result.result,stateChanges:result.prepared?.preflight.stateChanges};
  });
  expect(preflight.status,JSON.stringify(preflight)).toBe('ready');
  await installPrismCopyProbe(page,'identityCopy',original.toString('base64'),require('node:path').basename(fixture));
  await page.locator('#scatterPage').getByRole('tab',{name:'General',exact:true}).click();
  await page.locator('#saveScatter').click();
  const candidate=await exportPrismCopy(page,'identityCopy');
  const checked=await page.evaluate(async({uid})=>{
    const before=await JSZip.loadAsync(window.identityCopy.original),after=await JSZip.loadAsync(window.identityCopy.bytes());
    const changed=[];
    for(const name of Object.keys(before.files)){
      if(before.files[name].dir)continue;
      if(await Shared.prismDocument.sha256(await before.file(name).async('uint8array'))!==
        await Shared.prismDocument.sha256(await after.file(name).async('uint8array')))changed.push(name);
    }
    const graph=await after.file('graphs/'+uid+'/data.bin').async('uint8array');
    const read=Shared.prismCodec.readNativeFieldBaseline(graph,'/payload/config/axis/equationLines',{component:'scatter'});
    return {changed,read};
  },{uid});
  expect(checked.changed).toEqual(['graphs/'+uid+'/data.bin']);
  expect(checked.read).toEqual({found:true,value:requested});
  fs.writeFileSync(testInfo.outputPath('identity-copy.prism'),candidate);
  expect(fs.readFileSync(fixture)).toEqual(original);
});
}
