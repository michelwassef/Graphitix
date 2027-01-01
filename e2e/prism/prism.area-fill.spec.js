'use strict';
const { openSeriesLayers } = require('../helpers/graphPresentationToolbar');
const fs = require('node:fs/promises');
const path = require('node:path');
const JSZip = require('jszip');
const { installPrismCopyProbe, exportPrismCopy } = require('../helpers/prismCopyDriver');
const { test, expect } = require('@playwright/test');
const {privateWitnessUnavailable,externalFixtureUnavailable}=require('../helpers/privateWitness');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');

const cases = [
  {label:'fill-only',env:'GRAPHITIX_PRISM_AREA_ONLY',graphId:'C859BEFF-D89B-45A3-986F-63F757166CD3',colors:['#210f40','#0f45d0'],paintOrder:['#0f45d0','#210f40'],connected:false,legendVisible:false},
  {label:'with-sd',env:'GRAPHITIX_PRISM_AREA_SD',graphId:'8423798D-276F-4611-9D74-E3C7C2FD99CC',colors:['#000000','#a0a0a4'],paintOrder:['#a0a0a4','#000000'],connected:true,legendVisible:true}
];

async function ready(page,id){
  await page.evaluate(id=>Main.tabs.activateTab(id),id);
  await waitForComponentOwnerReady(page,'line',{expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
}

async function read(page,id){
  return page.evaluate(id=>{
    const t=Main.session.workspaceState.tabs.find(tab=>tab.id===id);
    const p=Components.line.getPayload({tabId:id}),svg=document.querySelector('#linePlot #lineSvg');
    const data=p.data.slice();
    while(data.length>1&&data.at(-1).every(v=>v==='')) data.pop();
    const marks=role=>[...svg.querySelectorAll('path[data-line-style-role="'+role+'"]')].map(n=>({
      series:n.dataset.series,plotId:n.dataset.lineSeriesPlotId,d:n.getAttribute('d'),fill:n.getAttribute('fill'),opacity:n.getAttribute('fill-opacity'),
      stroke:n.getAttribute('stroke'),display:n.style.display
    }));
    // The existing source-proof comparator treats an omitted detached row
    // map and an empty map identically. Compare every other binding field
    // and every actual detached row without changing production restoration.
    const bindings=t.dataBindings.map(binding=>binding.projection ? {...binding,
      projection:{...binding.projection,detachedLocalRows:binding.projection.detachedLocalRows??{}}}:binding);
    const composition=[...svg.querySelectorAll('[data-layer="line-series-composition"] > [data-series-paint-key]')]
      .map(group=>({key:group.dataset.seriesPaintKey,roles:[...group.children].map(node=>node.dataset.lineStyleRole||
        (node.querySelector('[data-line-error-bar]')?'errors':node.dataset.lineUncertaintyBandLayer?'band':'unknown'))}));
    return {data,bindings,styles:p.config.seriesStyles,mode:p.config.displayMode,composition,
      area:marks('area'),lines:marks('line'),
      legend:[...svg.querySelectorAll('[data-legend-area="1"]')].map(n=>[n.getAttribute('fill'),n.getAttribute('fill-opacity')])};
  },id);
}

for(const spec of cases){
  test('native Area owner import and cold reopen: '+spec.env,async({page,browser,baseURL})=>{
    test.setTimeout(180000);
    const file=process.env[spec.env];
    test.skip(privateWitnessUnavailable(spec.env),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires native Area source witness.');
    const original=await fs.readFile(file);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1920,height:1080});
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(file);
    await page.waitForFunction(()=>Main.session.workspaceState.sourceDocuments.length>0,null,{timeout:60000});
    await page.waitForFunction(()=>!Main.session.workspaceState.prismImportOperation?.active,null,{timeout:60000});
    await waitForDocumentOpenComplete(page);
    const owner=await page.evaluate(graphId=>Main.session.workspaceState.tabs.find(t=>t.prismBinding?.graphId===graphId),spec.graphId);
    expect(owner?.type).toBe('line');
    await ready(page,owner.id);
    const before=await read(page,owner.id);
    expect(before.mode).toBe('area');
    expect(before.area.map(x=>x.fill.toLowerCase())).toEqual(spec.paintOrder);
    expect(before.composition.map(group=>group.key)).toEqual(before.area.map(mark=>'plot:'+mark.plotId));
    expect(before.composition.every(group=>group.roles.includes('area')&&group.roles.includes('line')
      && group.roles.includes('markers')&&group.roles.includes('errors')===spec.connected)).toBe(true);
    expect(before.composition.map(group=>before.styles[group.key].seriesPaintRank)).toEqual([0,1]);
    expect(before.area.every(x=>Number(x.opacity)===1&&x.d)).toBe(true);
    expect(before.lines.filter(n=>n.display!=='none'&&n.d)).toHaveLength(spec.connected?2:0);
    const styles=Object.values(before.styles).filter(x=>x.areaFillVisible===true);
    expect(styles.map(x=>x.areaFillColor.toLowerCase()).sort()).toEqual(spec.colors.slice().sort());
    expect(styles.every(x=>x.areaFillOpacity===1)).toBe(true);
    const showArea=async()=>{
      await page.locator('#linePage').getByRole('tab',{name:'General',exact:true}).click();
      await page.locator('#linePage').getByRole('tab',{name:'Format',exact:true}).click();
      const panel=page.locator('[data-line-area-panel="1"]:visible');
      await expect(panel).toBeVisible();
      await panel.getByRole('combobox',{name:'Area fill scope'}).selectOption('global');
      return panel;
    };
    let panel=await showArea();
    await panel.getByRole('button',{name:/Area fill color/}).click();
    await page.locator('.shared-color-picker[data-visible="1"] [data-color="#C00000"]').first().click();
    await page.keyboard.press('Escape');
    await ready(page,owner.id);
    panel=await showArea();
    await panel.getByRole('spinbutton',{name:'Area fill transparency (%)'}).fill('40');
    await panel.getByRole('spinbutton',{name:'Area fill transparency (%)'}).press('Tab');
    await ready(page,owner.id);
    const edited=await read(page,owner.id);
    expect(edited.area).toHaveLength(2);
    expect(edited.area.every(n=>n.fill.toLowerCase()==='#c00000'&&Number(n.opacity)===.6)).toBe(true);
    expect(edited.data).toEqual(before.data);
    expect(edited.bindings).toEqual(before.bindings);
    expect(edited.lines).toEqual(before.lines);
    expect(edited.composition).toEqual(before.composition);
    const saveCopy=async(target)=>{
      await installPrismCopyProbe(target,'areaCopy',original.toString('base64'),path.basename(file));
      const root=target.locator('#linePage:not([hidden])');
      await root.getByRole('tab',{name:'General',exact:true}).click({timeout:10000});
      await root.getByRole('button',{name:'Save changes',exact:true}).click({timeout:10000});
      await expect(target.getByRole('dialog',{name:'Save changes',exact:true})
        .getByRole('button',{name:'Export Prism copy',exact:true})).toBeEnabled({timeout:30000});
      return exportPrismCopy(target,'areaCopy');
    };
    const candidate=await saveCopy(page);
    // An order-changing native inverse is not qualified yet. The ordinary
    // change must not be silently treated as a supported paint-only copy.
    const root=page.locator('#linePage:not([hidden])');
    const saveDialog=page.getByRole('dialog',{name:'Save changes',exact:true});
    if(await saveDialog.isVisible()) await page.keyboard.press('Escape');
    await showArea();
    const layering=await openSeriesLayers(page);
    await expect(layering.getByRole('combobox',{name:'Series composition'})).toHaveValue('series');
    await layering.getByRole('combobox',{name:'Layering dataset'}).selectOption({value:before.composition[0].key});
    await layering.getByRole('combobox',{name:'Dataset layer position'}).selectOption({value:'1'});
    await ready(page,owner.id);
    expect((await read(page,owner.id)).composition).toEqual(before.composition.slice().reverse());
    await root.getByRole('tab',{name:'General',exact:true}).click();
    await root.getByRole('button',{name:'Save changes',exact:true}).click();
    await expect(saveDialog.getByText(/Prism save is blocked because this import includes unsupported or nonrepresentable changes/)).toBeVisible({timeout:30000});
    for(const group of before.composition){
      await expect(saveDialog.getByText(new RegExp('/payload/config/seriesStyles/'+group.key+'/seriesPaintRank'))).toBeVisible();
    }
    await expect(saveDialog.getByRole('button',{name:'Export Prism copy',exact:true,includeHidden:true})).toBeHidden();
    await expect(saveDialog.getByRole('button',{name:'Export Prism copy',exact:true,includeHidden:true})).toBeDisabled();
    await expect(saveDialog.getByRole('button',{name:'Save Graphitix file (.graph)',exact:true})).toBeEnabled();
    await saveDialog.getByRole('button',{name:'Cancel',exact:true}).click();
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),owner.id)).toBe(true);
    await ready(page,owner.id);
    expect(await read(page,owner.id)).toEqual(edited);
    const output=process.env.GRAPHITIX_PRISM_AREA_OUTPUT;
    if(output) await fs.writeFile(path.join(output,'actual-'+spec.label+'.prism'),candidate);
    const origZip=await JSZip.loadAsync(original),newZip=await JSZip.loadAsync(candidate);
    expect(Object.keys(newZip.files).sort()).toEqual(Object.keys(origZip.files).sort());
    const changed=[];
    for(const name of Object.keys(origZip.files)){
      if(origZip.files[name].dir) continue;
      if(!Buffer.from(await origZip.files[name].async('uint8array')).equals(Buffer.from(await newZip.files[name].async('uint8array')))) changed.push(name);
    }
    expect(changed).toEqual(['graphs/'+spec.graphId+'/data.bin']);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const cold=await browser.newContext({baseURL,viewport:{width:1920,height:1080}});
    try{
      const reopened=await cold.newPage();
      await installLocalCdnOverrides(reopened);await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'line'});
      await waitForDocumentOpenComplete(reopened);
      const id=await reopened.evaluate(graphId=>Main.session.workspaceState.tabs.find(t=>t.prismBinding?.graphId===graphId)?.id,spec.graphId);
      expect(id).toBeTruthy();await ready(reopened,id);
      expect(await read(reopened,id)).toEqual(edited);
      expect(await saveCopy(reopened)).toEqual(candidate);
    }finally{await cold.close();}
    expect(await fs.readFile(file)).toEqual(original);
  });
}

// A new import must reconstruct native paint, rather than replay the saved
// Graphitix owner. Check both the actual export and an ordinary Prism resave.
for(const spec of cases){
  test('fresh native Area copies: '+spec.env,async({browser,baseURL})=>{
    test.setTimeout(180000);
    const file=process.env[spec.env],out=process.env.GRAPHITIX_PRISM_AREA_REIMPORT;
    test.skip(privateWitnessUnavailable(spec.env)||externalFixtureUnavailable('GRAPHITIX_PRISM_AREA_REIMPORT'),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires native Area source and certified copy witnesses.');
    async function importScene(input){
      const ctx=await browser.newContext({baseURL,viewport:{width:1920,height:1080}});
      try{
        const page=await ctx.newPage();await installLocalCdnOverrides(page);
        await page.goto('/index.html');
        await page.locator('#welcomeGraphFileInput').setInputFiles(input);
        await page.waitForFunction(()=>Main.session.workspaceState.sourceDocuments.length>0,null,{timeout:60000});
        await page.waitForFunction(()=>!Main.session.workspaceState.prismImportOperation?.active,null,{timeout:60000});
        await waitForDocumentOpenComplete(page);
        const owner=await page.evaluate(graphId=>Main.session.workspaceState.tabs.find(t=>t.prismBinding?.graphId===graphId),spec.graphId);
        expect(owner?.type).toBe('line');await ready(page,owner.id);
        const {data,styles,mode,area,lines,legend,composition}=await read(page,owner.id);
        const errors=await page.locator('#linePlot #lineSvg [data-line-error-bar="1"]').evaluateAll(nodes=>nodes.map(n=>({
          d:n.getAttribute('d'),stroke:n.parentElement.getAttribute('stroke'),
          width:n.parentElement.getAttribute('stroke-width'),opacity:n.parentElement.getAttribute('stroke-opacity')
        })));
        return {data,styles,mode,area,lines,legend,errors,composition};
      }finally{await ctx.close();}
    }
    const original=await importScene(file);
    const candidate=await importScene(path.join(out,'actual-'+spec.label+'.prism'));
    const desktop=await importScene(path.join(out,'actual-'+spec.label+'-desktop.prism'));
    expect(candidate).toEqual(desktop);
    expect(candidate.mode).toBe('area');
    expect(candidate.data).toEqual(original.data);
    expect(candidate.area).toHaveLength(2);
    expect(original.area.map(mark=>mark.fill.toLowerCase())).toEqual(spec.paintOrder);
    expect(candidate.composition).toEqual(original.composition);
    expect(candidate.area.every(n=>n.fill.toLowerCase()==='#c00000'&&Number(n.opacity)===.6&&n.d)).toBe(true);
    const legendCount=spec.legendVisible?2:0;
    expect(original.legend).toHaveLength(legendCount);
    expect(candidate.legend).toHaveLength(legendCount);
    expect(candidate.legend.every(([c,o])=>c.toLowerCase()==='#c00000'&&Number(o)===.6)).toBe(true);
    expect(candidate.lines.filter(n=>n.display!=='none'&&n.d)).toHaveLength(spec.connected?2:0);
    expect(candidate.errors.length).toBe(original.errors.length);
    expect(candidate.errors.length>0).toBe(spec.connected);
    const otherStyle=styles=>Object.fromEntries(Object.entries(styles).map(([key,value])=>{
      const rest={...value};delete rest.areaFillColor;delete rest.areaFillOpacity;return [key,rest];
    }));
    expect(otherStyle(candidate.styles)).toEqual(otherStyle(original.styles));
  });
}

// User-authored minimal witness: an opaque green body, an independent red
// boundary, no symbols and no error bars. Import must work before any edit.
test('native connected Area without error bars and ordinary Format access',async({page,browser,baseURL})=>{
  test.setTimeout(150000);
  const file=process.env.GRAPHITIX_PRISM_AREA_LINE;
  test.skip(privateWitnessUnavailable('GRAPHITIX_PRISM_AREA_LINE'),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires independently authored connected Area witness.');
  const original=await fs.readFile(file);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1649,height:928});
  await page.goto('/index.html');
  await page.locator('#welcomeGraphFileInput').setInputFiles(file);
  await page.waitForFunction(()=>Main.session.workspaceState.sourceDocuments.length>0,null,{timeout:60000});
  await page.waitForFunction(()=>!Main.session.workspaceState.prismImportOperation?.active,null,{timeout:60000});
  await waitForDocumentOpenComplete(page);
  const owner=await page.evaluate(()=>Main.session.workspaceState.tabs.find(t=>t.prismBinding?.graphId==='C4798B9E-0780-4C2C-AA5B-11B929C0A208'));
  expect(owner?.type).toBe('line');await ready(page,owner.id);
  const before=await read(page,owner.id);
  expect(before.mode).toBe('area');
  expect(before.data.slice(1,5).map(row=>row.slice(0,2).map(Number))).toEqual([[1,4],[2,6],[5,8],[20,90]]);
  expect(before.area).toHaveLength(1);
  expect(before.area[0].fill.toLowerCase()).toBe('#00ff00');
  expect(Number(before.area[0].opacity)).toBe(1);
  expect(before.lines.filter(n=>n.d&&n.display!=='none')).toHaveLength(1);
  expect(before.lines[0].stroke.toLowerCase()).toBe('#ff0000');
  expect(before.area[0].d.startsWith(before.lines[0].d)).toBe(true);
  expect(before.area[0].d.endsWith('Z')).toBe(true);
  await expect(page.locator('#linePlot [data-line-error-bar="1"]')).toHaveCount(0);
  // Independent Prism export of this exact source (#2128/#2132) renders
  // Data 1, but not the editor's automatic XTitle/YTitle placeholders.
  const svg = page.locator('#linePlot #lineSvg');
  await expect(svg.getByText('Data 1', { exact: true })).toBeVisible();
  // The canonical font-visibility contract retains hidden text for editing
  // and native writeback; check both the owner and the actual SVG visibility.
  const titleStyles = await page.evaluate(id=>Components.line.getPayload({tabId:id}).config.fontStyles,owner.id);
  for (const [role,placeholder] of [['xTitle','XTitle'],['yTitle','YTitle']]) {
    expect(titleStyles[role]?.hidden).toBe(true);
    const label=svg.locator('[data-font-role="'+role+'"]');
    await expect(label).toHaveText(placeholder);
    await expect(label).toHaveCSS('visibility','hidden');
    await expect(label).toBeHidden();
  }
  await expect(svg.getByText('Y1Title',{exact:true})).toBeHidden();
  await expect(page.locator('#lineAreaFormat')).toHaveCount(0);
  const format=async(p)=>{
    await p.locator('#linePage').getByRole('tab',{name:'General',exact:true}).click();
    await p.locator('#linePage').getByRole('tab',{name:'Format',exact:true}).click();
    const panel=p.locator('[data-line-area-panel="1"]:visible');
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('combobox',{name:'Area fill scope'})).toBeVisible();
    const box=await panel.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x+box.width).toBeLessThanOrEqual(1649);
    return panel;
  };
  let panel=await format(page);
  await expect(panel.getByRole('spinbutton',{name:'Area fill transparency (%)'})).toHaveValue('0');
  await panel.getByRole('spinbutton',{name:'Area fill transparency (%)'}).fill('40');
  await panel.getByRole('spinbutton',{name:'Area fill transparency (%)'}).press('Tab');
  await ready(page,owner.id);
  const edited=await read(page,owner.id);
  expect(edited.area[0].fill.toLowerCase()).toBe('#00ff00');
  expect(Number(edited.area[0].opacity)).toBe(.6);
  expect(edited.lines).toEqual(before.lines);
  expect(edited.data).toEqual(before.data);
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
  const cold=await browser.newContext({baseURL,viewport:{width:1649,height:928}});
  try{
    const reopened=await cold.newPage();await installLocalCdnOverrides(reopened);await reopened.goto('/index.html');
    await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'line'});
    await waitForDocumentOpenComplete(reopened);
    const id=await reopened.evaluate(()=>Main.session.getActiveTab().id);
    await ready(reopened,id);
    expect(await read(reopened,id)).toEqual(edited);
    panel=await format(reopened);
    await expect(panel.getByRole('spinbutton',{name:'Area fill transparency (%)'})).toHaveValue('40');
  }finally{await cold.close();}
  expect(await fs.readFile(file)).toEqual(original);
});
