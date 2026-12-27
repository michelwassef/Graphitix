'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const { waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');

for (const extension of ['prism','pzfx']) {
  test('native XY summary styling uses the same editable series slots in Scatter and Line: '+extension,
    async ({page,browser,baseURL}) => {
      test.setTimeout(150000);
      const file = path.join(process.env.PRISM_SUMMARY_FIXTURES ||
        path.join(__dirname,'../../__tests__/fixtures/prism-binary/v10/summary'),
        'XY-summary-baseline.'+extension);
      expect(fs.existsSync(file),file).toBe(true);
      await installLocalCdnOverrides(page);
      await page.goto('/index.html');
      await page.locator('#welcomeGraphFileInput').setInputFiles(file);
      const owners = p => p.evaluate(()=>Main.session.workspaceState.tabs
        .filter(t=>['scatter','line'].includes(t.type)&&t.prismBinding?.graphId)
        .map(t=>({id:t.id,type:t.type})));
      await expect.poll(async()=> (await owners(page)).length,{timeout:60000}).toBe(2);
      await page.waitForFunction(()=>!Main.session.workspaceState.prismImportOperation?.active);
      const activate = async (p,type) => {
        const owner=(await owners(p)).find(t=>t.type===type);
        if(await p.evaluate(()=>Main.session.workspaceState.activeTabId)!==owner.id){
          await p.locator('#workspaceTabsList .workspace-tab[data-tab-id="'+owner.id+'"] .workspace-tab__label').click();
        }
        await waitForComponentOwnerReady(p,type,{expectedTabId:owner.id,requireMountedRoot:true,requireIdle:true,requirePublished:true});
        return owner.id;
      };
      const snapshot=(p,type,id)=>p.evaluate(({type,id})=>{
        const tab=Main.session.workspaceState.tabs.find(t=>t.id===id);
        const c=tab.payload.config;
        const styles=c[type==='scatter'?'labelStyles':'seriesStyles'];
        const source=Shared.hot.__tabTablePools[type].byTab[id].instance.getSummarySourcePayload();
        const keys=Shared.summaryData.createSourceReader(source.schema).blocks.map((_,i)=>Shared.datasetPresentation.groupKey(i));
        const entries=Components[type].getXYUncertaintyAppearance(id);
        const markers=type==='scatter'?[...document.querySelectorAll('#scatterPlot [data-scatter-point-interaction]')].map(n=>({
          plot:n.__scatterPointData?.plotObjectId,key:n.__scatterPointData?.styleKey,
          fill:n.getAttribute('fill')
        })):[];
        return {keys,styles,entries,markers,data:tab.payload.data};
      },{type,id});
      const lineId=await activate(page,'line');
      const line=await snapshot(page,'line',lineId);
      expect(line.keys.length).toBeGreaterThan(1);
      expect(line.entries.map(e=>e.key)).toEqual(line.keys);
      const scatterId=await activate(page,'scatter');
      const before=await snapshot(page,'scatter',scatterId);
      expect(before.keys).toEqual(line.keys);
      expect(before.entries.map(e=>e.key),JSON.stringify({entries:before.entries,styles:before.styles,markers:before.markers.slice(0,4)})).toEqual(before.keys);
      expect(before.markers.length).toBeGreaterThan(0);
      expect(new Set(before.markers.map(m=>m.key))).toEqual(new Set(before.keys));
      const mark=page.locator('#scatterPlot [data-scatter-point-interaction]').first();
      await mark.dispatchEvent('click');
      const panel=page.locator('[data-xy-uncertainty-appearance]:visible');
      await expect(panel).toBeVisible();
      await panel.getByRole('combobox',{name:'Uncertainty style scope'}).selectOption(before.keys[0]);
      const input=panel.getByRole('spinbutton',{name:'Error bar thickness',exact:true});
      await input.fill('3');await input.press('Tab');
      await waitForComponentOwnerReady(page,'scatter',{expectedTabId:scatterId,requireIdle:true,requirePublished:true,requireMountedRoot:true});
      const edited=await snapshot(page,'scatter',scatterId);
      expect(edited.styles[before.keys[0]].errorBarWidth).toBe(3);
      expect(edited.styles[before.keys[1]]).toEqual(before.styles[before.keys[1]]);
      expect(edited.data).toEqual(before.data);
      expect(edited.entries[0].paint.width).toBe(3);
      expect(edited.entries[1]).toEqual(before.entries[1]);
      await activate(page,'line');
      expect(await snapshot(page,'line',lineId)).toEqual(line);
      const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
      const cold=await browser.newContext({baseURL});
      try{
        const reopened=await cold.newPage();
        await installLocalCdnOverrides(reopened);
        await reopened.goto('/index.html');
        await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'line'});
        await waitForDocumentOpenComplete(reopened);
        const reopenedId=await activate(reopened,'scatter');
        expect(await snapshot(reopened,'scatter',reopenedId)).toEqual(edited);
      }finally{await cold.close();}
    });
}

const paletteProfiles = [
  ['line','controlled/line-graph.prism'],
  ['scatter','controlled/scatter-graph.prism'],
  ['line','summary/XY-summary-baseline.prism'],
  ['scatter','summary/XY-summary-baseline.prism']
];
for(const [type,fixture] of paletteProfiles){
  test('palette target identity '+type+' '+fixture,async({page,browser,baseURL})=>{
    test.setTimeout(150000);
    const file=path.resolve(__dirname,'../../__tests__/fixtures/prism-binary/v10',fixture);
    expect(fs.existsSync(file),file).toBe(true);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(file);
    await page.waitForFunction(()=>Main.session.workspaceState.sourceDocuments.length>0,null,{timeout:60000});
    await page.waitForFunction(()=>!Main.session.workspaceState.prismImportOperation?.active,null,{timeout:60000});
    await waitForDocumentOpenComplete(page);
    const findOwner=p=>p.evaluate(type=>Main.session.workspaceState.tabs.find(t=>t.type===type&&t.prismBinding?.graphId)?.id,type);
    const ready=async(p,id)=>{
      if(await p.evaluate(()=>Main.session.workspaceState.activeTabId)!==id){
        await p.locator('#workspaceTabsList .workspace-tab[data-tab-id="'+id+'"] .workspace-tab__label').click();
      }
      await waitForComponentOwnerReady(p,type,{expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
    };
    const capture=(p,id)=>p.evaluate(({type,id})=>{
      const payload=Components[type].getPayload({tabId:id}),c=payload.config;
      const styles=c[type==='line'?'seriesStyles':'labelStyles'];
      const keys=c.inputData
        ? Shared.summaryData.createSourceReader(c.inputData).blocks.map(b=>Shared.datasetPresentation.groupKey(b.dataset))
        : Shared.datasetPresentation.normalize(c.prismDatasetPresentation).slice().sort((a,b)=>a.order-b.order)
          .filter(r=>r.role==='dataset-series').map(r=>Shared.datasetPresentation.groupKey(r.order));
      const root=document.getElementById(type+'Plot');
      const marks=type==='line'
        ? [...root.querySelectorAll('path[data-line-style-role="line"]')].filter(n=>n.getAttribute('d')&&n.style.display!=='none')
          .map(n=>({key:n.dataset.seriesStyleKey||n.dataset.series,color:n.getAttribute('stroke')}))
        : [...root.querySelectorAll('[data-scatter-point-interaction]')].map(n=>({
          key:n.__scatterPointData?.styleKey,color:n.getAttribute('fill')
        }));
      const data=payload.data.slice();
      let sourceAxes=null;
      if(!c.inputData){
        // A linked native Raw grid may include uncommitted spare rows; the
        // source-axis contract is the authority for which rows actually exist.
        const tab=Main.session.workspaceState.tabs.find(t=>t.id===id);
        const binding=tab.dataBindings[0];
        const record=Main.session.linkedDatasetStore.get(binding.datasetId);
        const evidence=Shared.linkedDatasets.sourceAxes.resolveProjection(tab.payload,payload.data,binding,record);
        if(!evidence) throw new Error('Cannot prove exact native Raw source projection');
        while(data.length>1&&evidence.rowIds[data.length-1]==null
          &&data.at(-1).every(cell=>cell==='')) data.pop();
        sourceAxes={sourceIdentity:evidence.sourceIdentity,sourceRevision:evidence.sourceRevision,
          rowIds:evidence.rowIds.slice(0,data.length),columnIds:evidence.columnIds};
      }
      return {data,sourceAxes,styles,labelColors:c.labelColors,scheme:c.colorScheme,keys,marks};
    },{type,id});
    const id=await findOwner(page);
    expect(id).toBeTruthy();await ready(page,id);
    const before=await capture(page,id);
    expect(before.keys.length).toBeGreaterThan(1);
    expect(Object.keys(before.styles).sort()).toEqual(before.keys.slice().sort());
    const root=page.locator('#'+type+'Page:not([hidden])');
    const general=root.getByRole('tab',{name:'General',exact:true});
    if(await general.isVisible())await general.click();
    const picker=root.locator('.color-scheme-picker:visible').first();
    await picker.locator('[data-color-scheme-toggle="1"]').click();
    await picker.locator('[data-scheme-id="colorblind-8"]').click();
    const choice=picker.locator('[data-color-scheme-choice="1"]');
    if(await choice.isVisible())await choice.locator('[data-color-scheme-choice-action="replace"]').click();
    await ready(page,id);
    const after=await capture(page,id);
    const palette=await page.evaluate(type=>Shared.colorSchemes.resolveCategoricalPaletteForType(type,{schemeId:'colorblind-8'}),type);
    expect(after.scheme).toBe('colorblind-8');
    expect(after.keys).toEqual(before.keys);
    expect(Object.keys(after.styles).sort()).toEqual(before.keys.slice().sort());
    expect(after.data).toEqual(before.data);
    after.keys.forEach((key,i)=>expect(after.styles[key].fill.toLowerCase()).toBe(palette[i%palette.length].toLowerCase()));
    expect(after.marks.length).toBeGreaterThan(0);
    after.marks.forEach(mark=>{
      expect(after.keys).toContain(mark.key);
      expect(mark.color.toLowerCase()).toBe(after.styles[mark.key][type==='line'?'lineStroke':'fill'].toLowerCase());
    });
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);
    await ready(page,id);expect(await capture(page,id)).toEqual(before);
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),id)).toBe(true);
    await ready(page,id);expect(await capture(page,id)).toEqual(after);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const cold=await browser.newContext({baseURL});
    try{
      const p=await cold.newPage();await installLocalCdnOverrides(p);await p.goto('/index.html');
      await openWorkspaceArchiveBuffer(p,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(p);
      const reopenedId=await findOwner(p);expect(reopenedId).toBeTruthy();
      await ready(p,reopenedId);expect(await capture(p,reopenedId)).toEqual(after);
    }finally{await cold.close();}
  });
}
