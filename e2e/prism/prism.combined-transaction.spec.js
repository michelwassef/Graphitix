'use strict';
const { clickWorkspaceTab } = require('../helpers/uiDriver');
const fs = require('node:fs/promises');
const path = require('node:path');
const JSZip = require('jszip');
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { installPrismCopyProbe, exportPrismCopy } = require('../helpers/prismCopyDriver');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const { privateWitnessUnavailable, externalFixtureUnavailable } = require('../helpers/privateWitness');
const { legendEntriesControls } = require('../helpers/graphPresentationToolbar');

const root = path.resolve(__dirname, '../../__tests__/fixtures/prism-binary/v10');
const cases = [
  {file:'controlled/individual-baseline-boxplot.prism', type:'box', column:0},
  {file:'controlled/grouped-bar.prism', type:'box', grouped:true},
  {file:'controlled/line-graph.prism', type:'line', column:1},
  {file:'controlled/scatter-graph.prism', type:'scatter', column:2},
  {file:'summary/XY-summary-baseline.prism', type:'scatter', column:1, peer:'line', editGrid:true, editLegend:true},
  {file:'summary/XY-summary-baseline.pzfx', type:'scatter', column:1, peer:'line', editGrid:true},
  {file:'controlled/grouped-individual-2-boxplot.pzfx', type:'box', grouped:true},
  {file:'controlled/subclones-Foxa1-washout-linear-mean-SEM.pzfx', type:'box', grouped:true, independent:true}
];

async function load(page, file) {
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/index.html');
  await page.locator('#welcomeGraphFileInput').setInputFiles(file);
  await page.waitForFunction(()=>Main.session.workspaceState.sourceDocuments.length>0,null,{timeout:60000});
  await page.waitForFunction(()=>!Main.session.workspaceState.prismImportOperation?.active,null,{timeout:60000});
  await waitForDocumentOpenComplete(page);
}
const owners = page => page.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.prismBinding?.graphId).map(t=>({
  id:t.id,type:t.type,graphId:t.prismBinding.graphId,tableId:t.prismBinding.tableId,
  datasetId:t.datasetId,color:t.payload.config.axis?.color,tickFill:t.payload.config.fontStyles?.yTick?.fill,
  showGrid:t.payload.config.showGrid,gridColor:t.payload.config.gridStyle?.color,
  legendStyle:t.payload.config.fontStyles?.__legend__,
  data:t.payload.data,proof:!!t.prismBinding.savebackProof,projection:t.dataBindings?.[0]?.projection
})));
async function activate(page, owner) {
  if(await page.evaluate(()=>Main.session.getActiveTab().id)!==owner.id){
    await clickWorkspaceTab(page, owner.id);
  }
  await waitForComponentOwnerReady(page,owner.type,{expectedTabId:owner.id,requireIdle:true,requirePublished:true,requireMountedRoot:true});
}
async function appearance(page, owner, color, tickFill) {
  const panel=page.locator('#'+owner.type+'Page');
  await panel.locator('[data-axis-hit-target="1"][data-axis-key="x"]').first().click({force:true});
  await page.locator('button[title*="edit axis line color"]:visible').click();
  await page.locator('.shared-color-picker[data-visible="1"] [data-color="'+color+'"]').first().click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await panel.locator('text[data-font-role="yTick"]').first().dblclick();
  await page.locator('[aria-label="Font color"]:visible').click();
  await page.locator('.shared-color-picker[data-visible="1"] [data-color="'+tickFill+'"]').first().click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
}
async function gridAppearance(page, owner, color) {
  const panel=page.locator('#'+owner.type+'Page');
  await panel.locator('#'+owner.type+'ShowGrid').check();
  const grid=panel.locator('path[data-grid-control="1"]:not([data-grid-hit-overlay])').first();
  const point=await grid.evaluate(node=>{
    for(let distance=1;distance<node.getTotalLength();distance+=3){
      const {x,y}=node.getPointAtLength(distance).matrixTransform(node.getScreenCTM());
      if(document.elementFromPoint(x,y)?.closest('[data-grid-control="1"]')) return {x,y};
    }
    throw new Error('No exposed grid segment found.');
  });
  await page.mouse.click(point.x,point.y);
  await page.locator('button[title*="edit grid line color"]:visible').click();
  await page.locator('.shared-color-picker[data-visible="1"] [data-color="'+color+'"]').first().click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(grid).toHaveAttribute('stroke',new RegExp(`^${color}$`,'i'));
}
async function legendAppearance(page, owner, size, color) {
  const panel=page.locator('#'+owner.type+'Page');
  const label=panel.locator('[data-legend-viewport-content="true"] text').first();
  await expect(label).toBeVisible();
  await label.dispatchEvent('click');
  const controls=page.locator('.font-controls-panel[data-open="1"]');
  await expect(controls).toBeVisible();
  await expect(page.locator('.font-toolbar-host--visible [data-presentation-panel="legend"]')).toBeVisible();
  const input=controls.getByRole('combobox',{name:'Font size'});
  await input.fill(String(size));
  await input.dispatchEvent('change');
  await controls.locator('[aria-label="Font color"]').click();
  await page.locator('.shared-color-picker[data-visible="1"] [data-color="'+color+'"]').first().click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect.poll(async()=>{
    const state=(await owners(page)).find(item=>item.graphId===owner.graphId)?.legendStyle;
    return {fontSize:state?.fontSize,color:state?.fill?.toLowerCase()};
  }).toEqual({fontSize:`${size}pt`,color:color.toLowerCase()});
}
async function preflight(page) {
  return page.evaluate(async()=>{
    const t=Main.session.getActiveTab(),d=Main.session.workspaceState.sourceDocuments.find(x=>x.sourceId===t.prismBinding.sourceId);
    const r=await Main.prismDocuments.preflightSaveToPrism(Main.tabs.getSessionActionsContext(),{
      initiatingTabId:t.id,sourceId:d.sourceId,sourceGeneration:d.sourceGeneration
    });
    const p=r.prepared?.preflight;
    return {status:r.status,result:r.result,plan:p?.plan,patches:p?.patches?.map(x=>({kind:x.kind,name:x.name})),
      hash:p?.candidateHash};
  });
}
function cellEdits(owner,spec) {
  const positions=spec.grouped ? owner.data.flatMap((row,r)=>row.map((v,c)=>({r,c,v})))
    .filter(({r,v})=>r>=2&&String(v??'').trim()!==''&&Number.isFinite(Number(v))).slice(0,2).map(({r,c})=>[r,c])
    : [[1,spec.column],[2,spec.column]];
  expect(positions,JSON.stringify(owner.data.slice(0,6))).toHaveLength(2);
  return positions.map(([row,column],i)=>{
    const original=owner.data[row]?.[column];
    expect(String(original).trim()).not.toBe('');
    expect(Number.isFinite(Number(original))).toBe(true);
    return {row,column,value:Number((Number(original)*1.1+0.125*(i+1)).toPrecision(9))};
  });
}
async function checkState(page,baseline,targets,sourceEdits) {
  const current=await owners(page);
  for(const old of baseline){
    const now=current.find(x=>x.graphId===old.graphId);
    expect(now).toBeTruthy();
    const target=targets.find(x=>x.graphId===old.graphId);
    if(target){
      expect(now.color?.toLowerCase()).toBe(target.color.toLowerCase());
      expect(now.tickFill?.toLowerCase()).toBe(target.tickFill.toLowerCase());
      if(target.legendSize){
        const fontSize=/^(\d+(?:\.\d+)?)(pt|px)$/.exec(String(now.legendStyle?.fontSize));
        expect(fontSize, 'Expected explicit point or CSS pixel font units').toBeTruthy();
        expect(Number(fontSize[1])*(fontSize[2]==='px'?72/96:1)).toBe(target.legendSize);
        expect(now.legendStyle?.fill?.toLowerCase()).toBe(target.legendColor.toLowerCase());
      }
      if(target.editedGridColor){
        expect(now.showGrid).toBe(true);
        expect(now.gridColor?.toLowerCase()).toBe(target.editedGridColor.toLowerCase());
      }
    }else{
      expect(now.color).toEqual(old.color);
      expect(now.tickFill).toEqual(old.tickFill);
    }
    const sourceEdit=sourceEdits.find(x=>x.owner.graphId===old.graphId);
    if(sourceEdit){
      for(const edit of sourceEdit.edits) expect(Number(now.data[edit.row][edit.column])).toBeCloseTo(edit.value,7);
    }
  }
}

for(const spec of cases){
  test('combined table and graph: '+spec.file,async({page,browser,baseURL},testInfo)=>{
    test.setTimeout(150000);
    page.setDefaultTimeout(15000);
    const file=path.join(root,spec.file);
    const original=await fs.readFile(file);
    await load(page,file);
    const baseline=await owners(page);
    const source=baseline.find(t=>t.type===spec.type&&t.proof);
    expect(source,JSON.stringify(baseline.map(({data,projection,...t})=>t))).toBeTruthy();
    const sourceOwners=[source];
    if(spec.independent){
      const other=baseline.find(t=>t.type===spec.type&&t.proof&&t.datasetId!==source.datasetId&&t.tableId!==source.tableId);
      expect(other).toBeTruthy();
      sourceOwners.push(other);
    }
    const sourceEdits=sourceOwners.map(owner=>({owner,edits:cellEdits(owner,spec)}));
    for(const {owner,edits} of sourceEdits){
      await activate(page,owner);
      await page.evaluate(edits=>{
        const hot=Shared.hot.getOwnedTable(Main.session.getActiveTab());
        hot.setDataAtCell(edits.map(e=>[e.row,e.column,e.value]),'edit');
      },edits);
    }
    const targets=sourceOwners.map((owner,index)=>({...owner,
      color:index?'#00B050':'#C00000',tickFill:index?'#7030A0':'#0070C0'}));
    if(spec.peer){
      const peer=baseline.find(t=>t.type===spec.peer&&t.datasetId===source.datasetId);
      expect(peer).toBeTruthy();
      targets.push({...peer,color:'#00B050',tickFill:'#7030A0'});
    }
    for(const target of targets){
      await activate(page,target);
      await appearance(page,target,target.color,target.tickFill);
      if(spec.editGrid){
        target.editedGridColor=target.type==='scatter'?'#7030A0':'#0070C0';
        await gridAppearance(page,target,target.editedGridColor);
      }
      if(spec.editLegend){
        // Use exact point-to-pixel round trips. The ordinary font
        // controls currently quantize CSS pixels to two decimals;
        // the native codec deliberately rejects sub-millipoint values.
        target.legendSize=target.type==='scatter'?17:17.001;
        target.legendColor=target.type==='scatter'?'#C00000':'#0070C0';
        await legendAppearance(page,target,target.legendSize,target.legendColor);
      }
    }
    await activate(page,source);
    await checkState(page,baseline,targets,sourceEdits);
    const editedOwners=await owners(page);
    const checked=await preflight(page);
    expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
    expect(checked.plan.patchOperations.filter(op=>op.kind==='table')).toHaveLength(sourceEdits.length);
    expect(checked.plan.patchOperations.filter(op=>op.kind==='graph').map(op=>op.graphId).sort())
      .toEqual(targets.map(x=>x.graphId).sort());
    await installPrismCopyProbe(page,'combinedCopy',original.toString('base64'),path.basename(file));
    const panel=page.locator('#'+source.type+'Page');
    await panel.getByRole('tab',{name:'General',exact:true}).click();
    await panel.getByRole('button',{name:'Save changes',exact:true}).click();
    const candidate=await exportPrismCopy(page,'combinedCopy');
    const copy=testInfo.outputPath('combined'+path.extname(file));
    await fs.writeFile(copy,candidate);
    expect(await fs.readFile(file)).toEqual(original);
    if(path.extname(file)==='.prism'){
      const a=await JSZip.loadAsync(original,{checkCRC32:true}),b=await JSZip.loadAsync(candidate,{checkCRC32:true});
      const changes=[];
      expect(Object.keys(a.files).sort()).toEqual(Object.keys(b.files).sort());
      for(const [name,entry] of Object.entries(b.files)){
        if(!entry.dir&&!(await entry.async('nodebuffer')).equals(await a.file(name).async('nodebuffer')))changes.push(name);
      }
      const expected=[...sourceOwners.map(t=>'data/tables/'+t.tableId+'/data.csv'),...targets.map(t=>'graphs/'+t.graphId+'/data.bin')];
      expect(changes.sort()).toEqual(expected.sort());
    }
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const context=await browser.newContext({baseURL});
    try{
      const reopened=await context.newPage();
      await installLocalCdnOverrides(reopened);
      await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:source.type});
      await waitForDocumentOpenComplete(reopened);
      const restored=(await owners(reopened)).find(t=>t.graphId===source.graphId);
      await activate(reopened,restored);
      await checkState(reopened,baseline,targets,sourceEdits);
      if(spec.editLegend){
        const reopenedOwners=await owners(reopened);
        for(const target of targets){
          const before=editedOwners.find(x=>x.graphId===target.graphId).legendStyle;
          const after=reopenedOwners.find(x=>x.graphId===target.graphId).legendStyle;
          expect(Number.isFinite(before.fontSizeResizeReference)).toBe(true);
          expect(after.fontSizeResizeReference).toBe(before.fontSizeResizeReference);
          expect(after.fontSizeDisplayScaleReference).toBe(before.fontSizeDisplayScaleReference);
        }
      }
      const again=await preflight(reopened);
      expect(again.status,JSON.stringify(again.result)).toBe('ready');
      expect(again.hash).toEqual(checked.hash);
    }finally{await context.close();}
    const fresh=await browser.newContext({baseURL});
    try{
      const imported=await fresh.newPage();
      await load(imported,copy);
      const restored=(await owners(imported)).find(t=>t.graphId===source.graphId);
      expect(restored).toBeTruthy();
      await activate(imported,restored);
      await checkState(imported,baseline,targets,sourceEdits);
    }finally{await fresh.close();}
    await fs.writeFile(testInfo.outputPath('manifest.json'),JSON.stringify({
      file,copy,source:{graphId:source.graphId,tableId:source.tableId,type:source.type},
      targets:targets.map(({graphId,color,tickFill,editedGridColor,legendSize,legendColor})=>({graphId,color,tickFill,editedGridColor,legendSize,legendColor})),
      sourceEdits:sourceEdits.map(({owner,edits})=>({tableId:owner.tableId,graphId:owner.graphId,edits}))
    },null,2));
  });
}

test('PZFX summary Scatter legend visibility preserves its native graph and Line sibling',async({page,browser,baseURL},testInfo)=>{
  test.setTimeout(150000);
  page.setDefaultTimeout(15000);
  const file=path.join(root,'summary/XY-summary-baseline.pzfx');
  const original=await fs.readFile(file);
  await load(page,file);
  const baseline=await owners(page);
  const scatter=baseline.find(t=>t.type==='scatter'&&t.proof);
  const line=baseline.find(t=>t.type==='line'&&t.proof);
  expect(scatter).toBeTruthy();expect(line).toBeTruthy();
  expect(scatter.datasetId).toBe(line.datasetId);
  const snapshots=p=>p.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.prismBinding?.graphId)
    .map(t=>({graphId:t.prismBinding.graphId,type:t.type,data:t.payload.data,showLegend:t.payload.config.showLegend})));
  const before=await snapshots(page);
  expect(before).toHaveLength(2);expect(before.every(t=>t.showLegend===true)).toBe(true);
  const expected=before.map(t=>t.graphId===scatter.graphId?{...t,showLegend:false}:t);
  const legend=(p,owner)=>p.locator('#'+owner.type+'Page [data-legend-viewport-content="true"] text').first();
  await activate(page,scatter);
  await expect(legend(page,scatter)).toBeVisible();
  const panel=page.locator('#scatterPage');
  await panel.locator('.resizer-options-summary').click();
  const toggle=panel.locator('#scatterShowLegend');
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await expect.poll(()=>snapshots(page)).toEqual(expected);
  await expect(legend(page,scatter)).toBeHidden();
  await activate(page,line);
  await expect(legend(page,line)).toBeVisible();
  expect(await snapshots(page)).toEqual(expected);
  await activate(page,scatter);
  await expect(legend(page,scatter)).toBeHidden();
  const checked=await preflight(page);
  expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
  expect(checked.plan.patchOperations).toEqual([expect.objectContaining({
    kind:'graph',graphId:scatter.graphId
  })]);
  await installPrismCopyProbe(page,'pzfxLegendCopy',original.toString('base64'),path.basename(file));
  await panel.getByRole('tab',{name:'General',exact:true}).click();
  await panel.getByRole('button',{name:'Save changes',exact:true}).click();
  const candidate=await exportPrismCopy(page,'pzfxLegendCopy');
  const copy=testInfo.outputPath('pzfx-scatter-legend-hidden.pzfx');
  await fs.writeFile(copy,candidate);
  const compare=await page.evaluate(({source,copy,scatterId,lineId})=>{
    const fromBase64=value=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
    const a=Shared.pzfxTransport.open(fromBase64(source)),b=Shared.pzfxTransport.open(fromBase64(copy));
    const reader=Shared.prismBinary;
    const before=a.readGraph(scatterId),after=b.readGraph(scatterId);
    const entries=reader.extractSeriesLegendObjects(reader.parseOuter(before));
    const expected=new Uint8Array(before),dv=new DataView(expected.buffer);
    for(const entry of entries)for(const offset of [entry.flagsOffset,entry.mirrorOffset])dv.setUint16(offset,entry.flags|0x0200,true);
    const same=(x,y)=>x.length===y.length&&x.every((v,i)=>v===y[i]);
    return {exactScatterMirrorBytes:same(expected,after),lineUnchanged:same(a.readGraph(lineId),b.readGraph(lineId)),
      visible:reader.extractSeriesLegendVisibility(reader.parseOuter(after)),
      labels:reader.extractSeriesLegendObjects(reader.parseOuter(after)).map(t=>t.label)};
  },{source:original.toString('base64'),copy:candidate.toString('base64'),scatterId:scatter.graphId,lineId:line.graphId});
  expect(compare).toEqual({exactScatterMirrorBytes:true,lineUnchanged:true,visible:false,labels:['Control','Treated']});
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
  const context=await browser.newContext({baseURL});
  try{
    const reopened=await context.newPage();
    await installLocalCdnOverrides(reopened);
    await reopened.goto('/index.html');
    await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'scatter'});
    await waitForDocumentOpenComplete(reopened);
    const restored=await owners(reopened);
    const restoredScatter=restored.find(t=>t.graphId===scatter.graphId);
    const restoredLine=restored.find(t=>t.graphId===line.graphId);
    await activate(reopened,restoredLine);
    await expect(legend(reopened,restoredLine)).toBeVisible();
    await activate(reopened,restoredScatter);
    await expect(legend(reopened,restoredScatter)).toBeHidden();
    expect(await snapshots(reopened)).toEqual(expected);
    const again=await preflight(reopened);
    expect(again.status,JSON.stringify(again.result)).toBe('ready');
    expect(again.hash).toEqual(checked.hash);
    const imported=await context.newPage();
    await load(imported,copy);
    const reimported=await owners(imported);
    const importedScatter=reimported.find(t=>t.graphId===scatter.graphId);
    const importedLine=reimported.find(t=>t.graphId===line.graphId);
    await activate(imported,importedLine);
    await expect(legend(imported,importedLine)).toBeVisible();
    await activate(imported,importedScatter);
    await expect(legend(imported,importedScatter)).toBeHidden();
    expect(await snapshots(imported)).toEqual(expected);
  }finally{await context.close();}
  expect(await fs.readFile(file)).toEqual(original);
});

// The separately stored fitted confidence band is not an observation.
for (const mode of ['appearance', 'source-and-appearance', 'repeat-source']) {
const repeat = mode === 'repeat-source';
const editSource = mode !== 'appearance';
const title = repeat ? 'native decay repeated source transaction retains result view identities' : editSource
  ? 'native decay confidence band survives a combined source and graph export'
  : 'native generated confidence band and its observed source survive mounted import and graph export';
test(title, async ({page,browser,baseURL},testInfo) => {
  const fixtureKey=repeat?'GRAPHITIX_PRISM_DECAY_REPEAT_FIXTURE':'GRAPHITIX_PRISM_DECAY_BANDS_FIXTURE';
  const referenceKey=repeat?'GRAPHITIX_PRISM_DECAY_REPEAT_REFERENCE':'GRAPHITIX_PRISM_DECAY_BANDS_EDIT_REFERENCE';
  const file=process.env[fixtureKey],reference=process.env[referenceKey];
  test.skip(privateWitnessUnavailable(fixtureKey,...(editSource?[referenceKey]:[]),
    ...(repeat?['GRAPHITIX_PRISM_DECAY_REPEAT_CANDIDATE']:[])),
  '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires native decay witnesses');
  test.setTimeout(150000);
  page.setDefaultTimeout(20000);
  const original=await fs.readFile(file);
  await load(page,file);
  const baseline=await owners(page);
  const source=baseline.find(t=>t.type==='scatter');
  expect(source).toBeTruthy();
  const a=await JSZip.loadAsync(original,{checkCRC32:true});
  const document=JSON.parse(await a.file('document.json').async('string'));
  const [analysisId]=document.sheets.analyses;
  const resultMember=`analyses/${analysisId}/results.json`;
  expect(!!a.file(resultMember)).toBe(!repeat);
  const tableMember=`data/tables/${source.tableId}/data.csv`;
  await activate(page,source);
  const panel=page.locator('#scatterPage');
  const sourceEdits=[];
  let editedReference;
  if(editSource){
    editedReference=await JSZip.loadAsync(await fs.readFile(reference),{checkCRC32:true});
    const firstObservedY=Number((await editedReference.file(tableMember).async('string')).split(',')[1]);
    const baselineY=Number((await a.file(tableMember).async('string')).split(',')[1]);
    const row=source.data.findIndex(cells=>cells.some(value=>Number(value)===baselineY));
    const column=source.data[row].findIndex(value=>Number(value)===baselineY);
    const cell=panel.getByRole('gridcell',{name:String(baselineY),exact:true});
    await expect(cell).toHaveCount(1);
    expect(firstObservedY).not.toBe(baselineY);
    await cell.dblclick();
    await cell.locator('input').fill(String(firstObservedY));
    await page.keyboard.press('Enter');
    sourceEdits.push({owner:source,edits:[{row,column,value:firstObservedY}]});
    await activate(page,source);
  }
  const checkFit=async targetPage=>{
    const config=await targetPage.evaluate(()=>Main.session.getActiveTab().payload.config);
    expect(config.prismFitRecipe).toMatchObject({modelId:'onePhaseDecay',confidenceBand:'confidence',confidenceLevel:95});
    if(editSource){
      const {content}=JSON.parse(await editedReference.file(resultMember).async('string'));
      const {parameters,goodnessOfFit}=Object.values(content.models)[0].value;
      const sse=Object.values(goodnessOfFit.ss)[0].value;
      await expect.poll(async()=>{
        const stats=await targetPage.evaluate(()=>Main.session.getActiveTab().payload.config.stats.precomputedStats);
        const fit=stats?.regression || stats?.groupedSeriesStats?.[0]?.stats?.regression;
        return fit?.metrics?.sampleSize===37 && Math.abs(fit.metrics.sse-sse)<0.05
          && [['Y0',0.1],['Plateau',0.1],['K',1e-4]].every(([name,tolerance])=>
            Math.abs(fit.summary.parameters[name]-Object.values(parameters[name])[0].value.estimate)<tolerance);
      }).toBe(true);
    }
  };
  await checkFit(page);
  const targets=repeat?[]:[{...source,color:'#C00000',tickFill:'#0070C0'}];
  if(!repeat) await appearance(page,source,targets[0].color,targets[0].tickFill);
  await activate(page,source);
  await checkState(page,baseline,targets,sourceEdits);
  const checked=await preflight(page);
  expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
  expect(checked.plan.patchOperations.filter(op=>op.kind==='table')).toHaveLength(Number(editSource));
  expect(checked.plan.patchOperations.filter(op=>op.kind==='graph')).toHaveLength(repeat?0:1);
  expect(checked.plan.invalidatedAnalyses).toEqual(editSource?[analysisId]:[]);
  await installPrismCopyProbe(page,'decayCopy',original.toString('base64'),path.basename(file));
  await panel.getByRole('tab',{name:'General',exact:true}).click();
  await panel.getByRole('button',{name:'Save changes',exact:true}).click();
  const candidate=await exportPrismCopy(page,'decayCopy');
  const copy=testInfo.outputPath('confidence-bands.prism');
  await fs.writeFile(copy,candidate);
  const b=await JSZip.loadAsync(candidate,{checkCRC32:true});
  expect(Object.keys(a.files).filter(name=>!b.files[name])).toEqual(editSource&&!repeat?[resultMember]:[]);
  expect(Object.keys(b.files).filter(name=>!a.files[name])).toEqual([]);
  const changes=[];
  for(const [name,entry] of Object.entries(b.files)){
    if(!entry.dir&&!(await entry.async('nodebuffer')).equals(await a.file(name).async('nodebuffer')))changes.push(name);
  }
  const graphMember=`graphs/${source.graphId}/data.bin`;
  expect(changes.sort()).toEqual((repeat?[tableMember]:editSource?[graphMember,tableMember]:[graphMember]).sort());
  if(repeat){
    const oracle=await JSZip.loadAsync(await fs.readFile(process.env.GRAPHITIX_PRISM_DECAY_REPEAT_CANDIDATE),{checkCRC32:true});
    expect(Object.keys(b.files).filter(name=>!b.files[name].dir).sort()).toEqual(Object.keys(oracle.files).filter(name=>!oracle.files[name].dir).sort());
    for(const [name,entry] of Object.entries(b.files)){
      if(!entry.dir) expect(await entry.async('nodebuffer'),name).toEqual(await oracle.file(name).async('nodebuffer'));
    }
  }
  if(editSource) expect(await b.file(tableMember).async('string')).toEqual(await editedReference.file(tableMember).async('string'));
  expect(await fs.readFile(file)).toEqual(original);
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
  const context=await browser.newContext({baseURL});
  try{
    const reopened=await context.newPage();
    await installLocalCdnOverrides(reopened);
    await reopened.goto('/index.html');
    await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'scatter'});
    await waitForDocumentOpenComplete(reopened);
    const restored=(await owners(reopened)).find(t=>t.graphId===source.graphId);
    await activate(reopened,restored);
    await checkFit(reopened);
    await checkState(reopened,baseline,targets,sourceEdits);
    const again=await preflight(reopened);
    expect(again.status,JSON.stringify(again.result)).toBe('ready');
    expect(again.hash).toEqual(checked.hash);
  }finally{await context.close();}
  const fresh=await browser.newContext({baseURL});
  try{
    const imported=await fresh.newPage();
    await load(imported,copy);
    const restored=(await owners(imported)).find(t=>t.graphId===source.graphId);
    await activate(imported,restored);
    await checkFit(imported);
    await checkState(imported,baseline,targets,sourceEdits);
  }finally{await fresh.close();}
});
}


async function temporalOwnerSnapshot(page, owner) {
  await activate(page, owner);
  return page.evaluate(({type,id})=>{
    const tab=Main.session.getActiveTab();
    if(tab.id!==id) throw new Error('Temporal owner mismatch');
    return {graphId:tab.prismBinding.graphId, data:tab.payload.data,
      format:Components[type].getXColumnFormat(id), savedFormat:tab.payload.config.xColumnFormat,
      tableRetentionOnly:tab.prismBinding.tableRetentionOnly,
      ticks:[...document.querySelectorAll('#'+type+'Plot text[data-font-role="xTick"]')].map(node=>node.textContent)};
  },owner);
}

test('ordinary duration labels and linked temporal summary owners survive archive reopen',async({page,browser,baseURL},testInfo)=>{
  test.setTimeout(150000);
  const { temporalSummaryFixture }=require('../../test-support/prismTemporalSummaryFixture.js');
  const bytes=await temporalSummaryFixture(await fs.readFile(path.join(root,'summary/XY-summary-baseline.prism')),'Days');
  const file=testInfo.outputPath('temporal-summary.prism');
  await fs.writeFile(file,bytes);
  await load(page,file);
  const candidates=await owners(page);
  expect(candidates.map(owner=>owner.type).sort()).toEqual(['line','scatter']);
  const line=candidates.find(owner=>owner.type==='line'),scatter=candidates.find(owner=>owner.type==='scatter');
  expect(line.datasetId).toBe(scatter.datasetId);
  const snapshots=new Map();
  for(const owner of candidates){
    const state=await temporalOwnerSnapshot(page,owner);
    expect(state.format).toEqual({type:'duration',unit:'days',inputUnit:'days',axisDisplay:'numeric'});
    expect(state.savedFormat).toEqual(state.format);
    expect(state.tableRetentionOnly).toBe(true);
    expect(state.data.slice(1).map(row=>Number(row[0]))).toEqual([0,6,12,24,48,72]);
    expect(state.ticks.length).toBeGreaterThan(1);
    expect(state.ticks.every(tick=>!tick.includes(':'))).toBe(true);
    snapshots.set(owner.graphId,state);
  }
  await activate(page,line);
  const openData=()=>page.getByRole('tab',{name:'Data',exact:true}).click();
  await openData();
  const panel=page.locator('#linePage');
  const labels=panel.locator('[data-x-column-field="axisDisplay"]');
  await expect(labels).toBeVisible();
  await expect(labels).toHaveValue('numeric');
  await labels.selectOption('duration');
  await expect.poll(async()=> (await temporalOwnerSnapshot(page,line)).ticks.some(tick=>tick.includes(':'))).toBe(true);
  expect((await temporalOwnerSnapshot(page,scatter))).toEqual(snapshots.get(scatter.graphId));
  await activate(page,line);
  await openData();
  await labels.selectOption('numeric');
  await expect.poll(async()=> (await temporalOwnerSnapshot(page,line)).ticks).toEqual(snapshots.get(line.graphId).ticks);
  expect(await temporalOwnerSnapshot(page,line)).toEqual(snapshots.get(line.graphId));
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
  const context=await browser.newContext({baseURL});
  try{
    const reopened=await context.newPage();
    await installLocalCdnOverrides(reopened);
    await reopened.setViewportSize({width:1920,height:1080});
    await reopened.goto('/index.html');
    await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'line'});
    await waitForDocumentOpenComplete(reopened);
    const restoredOwners=await owners(reopened);
    expect(restoredOwners.map(owner=>owner.graphId).sort()).toEqual([...snapshots.keys()].sort());
    for(const owner of restoredOwners){
      expect(await temporalOwnerSnapshot(reopened,owner)).toEqual(snapshots.get(owner.graphId));
    }
  }finally{await context.close();}
});

test('authentic Degradation Analysis renders temporal Line owners in their original units',async({page},testInfo)=>{
  test.skip(privateWitnessUnavailable('GRAPHITIX_PRISM_DEGRADATION_FIXTURE'),
    '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires the authentic degradation project');
  test.setTimeout(300000);
  const file=process.env.GRAPHITIX_PRISM_DEGRADATION_FIXTURE;
  const bytes=await fs.readFile(file);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/index.html');
  await page.locator('#welcomeGraphFileInput').setInputFiles(file);
  await page.waitForFunction(()=>Main.session.workspaceState.sourceDocuments.length>0,null,{timeout:180000});
  await page.waitForFunction(()=>!Main.session.workspaceState.prismImportOperation?.active,null,{timeout:180000});
  await waitForDocumentOpenComplete(page);
  const candidates=await page.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.prismBinding?.graphId && t.payload?.config?.xColumnFormat?.type==='duration').map(t=>({id:t.id,type:t.type,graphId:t.prismBinding.graphId})));
  expect(candidates).toHaveLength(19);
  const days=candidates.find(t=>t.graphId==='02DCA23B-003F-4156-B2C2-225987A9333B');
  const hours=candidates.find(t=>t.graphId==='CCCE242E-612B-4FA0-8CC2-2963C11D1599');
  expect(days?.type).toBe('line');
  expect(hours?.type).toBe('line');
  const first=await temporalOwnerSnapshot(page,days);
  expect(first.format).toEqual({type:'duration',unit:'days',inputUnit:'days',axisDisplay:'numeric'});
  expect(first.savedFormat).toEqual(first.format);
  expect(first.data.slice(1).map(row=>Number(row[0]))).toEqual([0,1/6,1,2,3,4]);
  expect(first.ticks.map(Number)).toEqual([0,1,2,3,4]);
  await page.screenshot({path:testInfo.outputPath('82_MMPVars_Deg.png')});
  const second=await temporalOwnerSnapshot(page,hours);
  expect(second.format).toEqual({type:'duration',unit:'hours',inputUnit:'hours',axisDisplay:'numeric'});
  expect(second.savedFormat).toEqual(second.format);
  expect(second.ticks.map(Number)).toEqual([0,6,12,18,24,30,36,42,48,54]);
  expect(await temporalOwnerSnapshot(page,days)).toEqual(first);
  expect(await fs.readFile(file)).toEqual(bytes);
});


for(const sourceFormat of ['prism','pzfx']){
  test(`summary legend typography and explicit axis title preserve sibling identity (${sourceFormat})`,async({page},testInfo)=>{
    test.setTimeout(120000);
    const file=path.join(root,'summary/XY-summary-baseline.'+sourceFormat);
    const original=await fs.readFile(file);
    await load(page,file);
    const baseline=await owners(page);
    expect(baseline).toHaveLength(2);
    const scatter=baseline.find(t=>t.type==='scatter'&&t.proof);
    const line=baseline.find(t=>t.type==='line'&&t.proof);
    expect(scatter).toBeTruthy();expect(line).toBeTruthy();
    expect(scatter.datasetId).toBe(line.datasetId);
    await activate(page,scatter);
    const panel=page.locator('#scatterPage');
    const snapshot=()=>page.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.prismBinding?.graphId)
      .map(t=>({id:t.prismBinding.graphId,data:t.payload.data,config:t.payload.config})));
    const before=await snapshot();
    await legendAppearance(page,scatter,17,'#C00000');
    await panel.locator('.resizer-options-summary').click();
    const toggle=panel.locator('.resizer-axes-title-checkbox');
    await expect(toggle).not.toBeChecked();
    await toggle.check();
    await page.keyboard.press('Escape');
    const title=panel.locator('text[data-font-role="yTitle"]').first();
    await expect(title).toBeVisible();
    await title.dblclick();
    const editor=page.locator('.inline-edit-input').last();
    await expect(editor).toBeVisible();
    await editor.fill('Response (units)');
    await page.mouse.click(3,3);
    await expect(title).toHaveText('Response (units)');
    const changed=await snapshot();
    expect(changed.find(x=>x.id===line.graphId)).toEqual(before.find(x=>x.id===line.graphId));
    expect(changed.find(x=>x.id===scatter.graphId).data).toEqual(before.find(x=>x.id===scatter.graphId).data);
    const checked=await preflight(page);
    expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
    expect(checked.plan.patchOperations).toEqual([expect.objectContaining({kind:'graph',graphId:scatter.graphId,
      paths:expect.arrayContaining(['/payload/config/yLabel','/payload/config/fontStyles/yTitle/hidden',
        '/payload/config/fontStyles/__legend__/fontSize','/payload/config/fontStyles/__legend__/fill'])})]);
    await installPrismCopyProbe(page,'textCopy',original.toString('base64'),path.basename(file));
    await panel.getByRole('tab',{name:'General',exact:true}).click();
    await panel.getByRole('button',{name:'Save changes',exact:true}).click();
    const candidate=await exportPrismCopy(page,'textCopy');
    await fs.writeFile(testInfo.outputPath('text-copy.'+sourceFormat),candidate);
    const result=await page.evaluate(async({original,copy,sourceFormat,scatterId,lineId})=>{
      const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
      const a=bytes(original),b=bytes(copy);
      const read=async(raw,id)=>sourceFormat==='prism'
        ? (await JSZip.loadAsync(raw)).file('graphs/'+id+'/data.bin').async('uint8array')
        : Shared.pzfxTransport.open(raw).readGraph(id);
      const left=await read(a,scatterId),right=await read(b,scatterId);
      const peerA=await read(a,lineId),peerB=await read(b,lineId);
      const reader=Shared.prismBinary,codec=Shared.prismCodec;
      const identity=bin=>reader.extractSeriesLegendObjects(reader.parseOuter(bin)).map(e=>[e.plotObjectId,e.label,e.visible]);
      return {before:identity(left),after:identity(right),
        peerSame:peerA.length===peerB.length&&peerA.every((v,i)=>v===peerB[i]),
        title:reader.extractTexts(reader.parseOuter(right)).titleTextObjects[2],
        size:codec.readTextBaseline(right,'/payload/config/fontStyles/__legend__/fontSize'),
        color:codec.readTextBaseline(right,'/payload/config/fontStyles/__legend__/fill')};
    },{original:original.toString('base64'),copy:candidate.toString('base64'),sourceFormat,scatterId:scatter.graphId,lineId:line.graphId});
    expect(result.after).toEqual(result.before);
    expect(result.peerSame).toBe(true);
    expect(result.title).toMatchObject({value:'Response (units)',visible:true,textMode:'custom'});
    expect(result.size).toEqual({found:true,value:'17pt'});
    expect(result.color).toEqual({found:true,value:'#c00000'});
    expect(await fs.readFile(file)).toEqual(original);
  });
}

async function selectScatterGroupedPresentation(page, mode){
  const controls=page.locator('#scatterPage:not([hidden]) [data-xy-uncertainty-controls]');
  const display=controls.getByRole('combobox',{name:'Uncertainty display',exact:true});
  await expect(display).toBeVisible();
  if(mode==='mean'||mode==='individual'){
    await display.selectOption(mode==='mean'?'none':'individual');
    await expect(display).toHaveValue(mode==='mean'?'none':'individual');
  }else{
    await display.selectOption('bars');
    const metric=controls.getByRole('combobox',{name:'Uncertainty type',exact:true});
    await expect(metric).toBeVisible();
    const value=mode==='errorbars'?'sd':mode.slice(5);
    await metric.selectOption(value);
    await expect(metric).toHaveValue(value);
  }
}

for(const name of ['saveback/scatter-mixed-sem-native.prism','saveback/scatter-mixed-individual-native.prism']){
 for(const mode of ['mean','errorbars','mean-sem','mean-ci','mean-range','individual']){
  test('native Scatter grouped display '+mode+' '+name,async({page},testInfo)=>{
    test.setTimeout(45000);page.setDefaultTimeout(10000);
    const file=path.join(root,name),original=await fs.readFile(file);
    await load(page,file);
    const baseline=await owners(page),owner=baseline.find(t=>t.type==='scatter'&&t.proof);
    expect(owner).toBeTruthy();await activate(page,owner);
    const capture=()=>page.evaluate(()=>{const t=Main.session.getActiveTab(),c=t.payload.config;return {data:t.payload.data,showErrorBars:c.showErrorBars,showGroupedReplicatePoints:c.showGroupedReplicatePoints,presentation:c.prismDatasetPresentation,aliases:c.prismXYPresentation};});
    const before=await capture();
    const metric=mode==='errorbars'?'mean-sd':mode;
    expect(before.presentation.some(record=>record.xyPresentation!==metric)).toBe(true);
    const hideMixedMetrics=mode==='mean'&&name==='saveback/scatter-mixed-sem-native.prism';
    const expectedModes=hideMixedMetrics?['mean-sd','mean-sem']:before.presentation.map(()=>metric);
    if(hideMixedMetrics){
      expect(before.presentation.map(x=>x.xyPresentation)).toEqual(expectedModes);
      expect(before.presentation.map(x=>x.uncertaintyVisible)).toEqual([true,true]);
    }
    await selectScatterGroupedPresentation(page,mode);
    await expect.poll(async()=> (await capture()).presentation.map(x=>x.xyPresentation)).toEqual(expectedModes);
    await waitForComponentOwnerReady(page,'scatter',{expectedTabId:owner.id,requireIdle:true,requirePublished:true,requireMountedRoot:true});
    const after=await capture();expect(after.data).toEqual(before.data);
    expect(after.presentation.map(x=>x.dataSetId||x.sourceId||x.index)).toEqual(before.presentation.map(x=>x.dataSetId||x.sourceId||x.index));
    if(hideMixedMetrics){
      expect(after.presentation).toEqual(before.presentation.map(record=>({...record,uncertaintyVisible:false})));
      expect(after.aliases).toEqual(expectedModes);
    }
    const checked=await preflight(page);

    expect(after.showErrorBars).toBe(!['mean','individual'].includes(metric));
    expect(after.showGroupedReplicatePoints).toBe(metric==='individual');
    expect(checked.status, JSON.stringify(checked.result)).toBe('ready');
    expect(checked.plan.patchOperations).toEqual([expect.objectContaining({kind:'graph',graphId:owner.graphId})]);
    await installPrismCopyProbe(page,'aggregateCopy',original.toString('base64'),path.basename(file));
    await page.locator('#scatterPage').getByRole('tab',{name:'General',exact:true}).click();
    await page.locator('#scatterPage').getByRole('button',{name:'Save changes',exact:true}).click();
    const candidate=await exportPrismCopy(page,'aggregateCopy');
    await fs.writeFile(testInfo.outputPath('copy.prism'),candidate);
    const a=await JSZip.loadAsync(original),b=await JSZip.loadAsync(candidate);
    const member='graphs/'+owner.graphId+'/data.bin';
    expect(Object.keys(b.files).sort()).toEqual(Object.keys(a.files).sort());
    for(const entry of Object.values(a.files)){
      if(entry.dir||entry.name===member)continue;
      expect(await b.file(entry.name).async('nodebuffer')).toEqual(await entry.async('nodebuffer'));
    }
    const graph=await b.file(member).async('base64');
    const decoded=await page.evaluate(value=> {
      const reader=Shared.prismBinary;
      return reader.extractSeriesPlotModes(reader.parseOuter(Uint8Array.from(atob(value),c=>c.charCodeAt(0))))
        .map(x=>({index:x.dataSetIndex,id:String(x.plotObjectId),mode:x.xyPresentation,visible:x.xyUncertaintyVisible}));
    },graph);
    if(hideMixedMetrics){
      const originalGraph=await a.file(member).async('base64');
      const nativeBefore=await page.evaluate(value=>{
        const reader=Shared.prismBinary;
        return reader.extractSeriesPlotModes(reader.parseOuter(Uint8Array.from(atob(value),c=>c.charCodeAt(0))))
          .map(x=>({index:x.dataSetIndex,id:String(x.plotObjectId),mode:x.xyPresentation,visible:x.xyUncertaintyVisible}));
      },originalGraph);
      expect(nativeBefore.toSorted((x,y)=>x.index-y.index).map(x=>x.mode)).toEqual(expectedModes);
      expect(decoded).toEqual(nativeBefore.map(record=>({...record,visible:false})));
    }else{
      expect(decoded.map(x=>x.mode)).toEqual(expectedModes);
    }
    expect(await fs.readFile(file)).toEqual(original);
  });
 }
}


for(const sourceFormat of ['prism','pzfx']){
  test('native Line uncertainty thickness owner transaction '+sourceFormat,async({page},testInfo)=>{
    test.setTimeout(80000);
    const file=path.join(root,'summary/XY-summary-baseline.'+sourceFormat);
    const original=await fs.readFile(file);
    await load(page,file);
    const owner=(await owners(page)).find(t=>t.type==='line'&&t.proof);
    expect(owner).toBeTruthy();
    await activate(page,owner);
    const panel=page.locator('#linePage');
    const capture=()=>page.evaluate(()=>{
      const t=Main.session.getActiveTab();
      return {width:t.payload.config.errorBarWidth,data:t.payload.data,
        peer:Main.session.workspaceState.tabs.filter(x=>x.prismBinding?.graphId&&x.id!==t.id)
          .map(x=>({id:x.id,config:x.payload.config,data:x.payload.data}))};
    });
    const before=await capture();
    await panel.locator('path[data-line-style-role="line"]').first().dispatchEvent('click');
    const width=page.locator('input[aria-label="Error bar thickness"]:visible');
    await expect(width).toBeVisible();
    await expect(width).toBeEnabled();
    await page.evaluate(()=>Shared.undoManager.clear({all:false,reason:'native-width-transaction'}));
    await width.fill('4');
    await width.dispatchEvent('change');
    await expect.poll(async()=>Number((await capture()).width)).toBe(4);
    expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
    await expect.poll(async()=>Number((await capture()).width)).toBe(Number(before.width));
    expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
    await expect.poll(async()=>Number((await capture()).width)).toBe(4);
    await waitForComponentOwnerReady(page,'line',{expectedTabId:owner.id,requireIdle:true,requirePublished:true,requireMountedRoot:true});
    const after=await capture();
    expect(after.data).toEqual(before.data);
    expect(after.peer).toEqual(before.peer);
    const checked=await preflight(page);
    expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
    expect(checked.plan.patchOperations).toEqual([expect.objectContaining({kind:'graph',graphId:owner.graphId,paths:expect.arrayContaining(['/payload/config/errorBarWidth'])})]);
    await installPrismCopyProbe(page,'widthCopy',original.toString('base64'),path.basename(file));
    await panel.getByRole('tab',{name:'General',exact:true}).click();
    await panel.getByRole('button',{name:'Save changes',exact:true}).click();
    const candidate=await exportPrismCopy(page,'widthCopy');
    await fs.writeFile(testInfo.outputPath('copy.'+sourceFormat),candidate);
    expect(await fs.readFile(file)).toEqual(original);
    const baseline=await page.evaluate(async({raw,sourceFormat,graphId})=>{
      const bytes=Uint8Array.from(atob(raw),c=>c.charCodeAt(0));
      const binary=sourceFormat==='prism'
        ?await (await JSZip.loadAsync(bytes)).file('graphs/'+graphId+'/data.bin').async('uint8array')
        :Shared.pzfxTransport.open(bytes).readGraph(graphId);
      return Shared.prismCodec.readGraphStyleBaseline(binary,'/payload/config/errorBarWidth',
        {sourceFormat,component:'line',tableFormat:'xy'});
    },{raw:candidate.toString('base64'),sourceFormat,graphId:owner.graphId});
    expect(baseline.found).toBe(true);
    expect(baseline.value).toBeCloseTo(4,4);
  });
}


for(const sourceFormat of ['prism','pzfx']){
  test('Survival native legend hide and reimport restore '+sourceFormat,async({page},testInfo)=>{
    test.setTimeout(100000);
    const file=path.join(root,'matched-pzfx/survival-line-1pt-20261026.'+sourceFormat);
    const original=await fs.readFile(file);
    await load(page,file);
    let owner=(await owners(page)).find(t=>t.type==='survival'&&t.proof);
    expect(owner).toBeTruthy();await activate(page,owner);
    const panel=page.locator('#survivalPage');
    const capture=()=>page.evaluate(()=>{
      const t=Main.session.getActiveTab();
      return {data:t.payload.data,showLegend:t.payload.config.showLegend,
        presentation:t.payload.config.prismDatasetPresentation};
    });
    const before=await capture();
    expect(before.showLegend).toBe(true);
    const legend=panel.locator('#survivalSvg [data-legend-key]');
    expect(await legend.count()).toBeGreaterThan(0);
    const toggle=async checked=>{
      await panel.locator('.resizer-options-summary').click();
      const input=panel.locator('#survivalShowLegend');
      await expect(input).toBeVisible();
      await input.setChecked(checked);
      await page.keyboard.press('Escape');
      await waitForComponentOwnerReady(page,'survival',{expectedTabId:owner.id,requireIdle:true,requirePublished:true,requireMountedRoot:true});
      await expect.poll(async()=> (await capture()).showLegend).toBe(checked);
      if(checked)expect(await legend.count()).toBeGreaterThan(0);
      else await expect(legend).toHaveCount(0);
    };
    const exportCopy=async (key,source,name)=>{
      const checked=await preflight(page);
      expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
      expect(checked.plan.patchOperations).toEqual([expect.objectContaining({kind:'graph',graphId:owner.graphId,paths:expect.arrayContaining(['/payload/config/showLegend'])})]);
      await installPrismCopyProbe(page,key,source.toString('base64'),name);
      await panel.getByRole('tab',{name:'General',exact:true}).click();
      await panel.getByRole('button',{name:'Save changes',exact:true}).click();
      return exportPrismCopy(page,key);
    };
    await toggle(false);
    expect(await capture()).toEqual({...before,showLegend:false});
    const hidden=await exportCopy('survivalHidden',original,path.basename(file));
    const hiddenPath=testInfo.outputPath('hidden.'+sourceFormat);
    await fs.writeFile(hiddenPath,hidden);
    await load(page,hiddenPath);
    owner=(await owners(page)).find(t=>t.type==='survival'&&t.proof);
    expect(owner).toBeTruthy();await activate(page,owner);
    expect(await capture()).toEqual({...before,showLegend:false});
    await expect(legend).toHaveCount(0);
    await toggle(true);
    expect(await capture()).toEqual(before);
    const shown=await exportCopy('survivalShown',hidden,path.basename(hiddenPath));
    await fs.writeFile(testInfo.outputPath('shown.'+sourceFormat),shown);
    expect(await fs.readFile(file)).toEqual(original);
    const read=async(raw)=>page.evaluate(async({raw,sourceFormat,graphId})=>{
      const bytes=Uint8Array.from(atob(raw),c=>c.charCodeAt(0));
      const b=sourceFormat==='prism'?await(await JSZip.loadAsync(bytes)).file('graphs/'+graphId+'/data.bin').async('uint8array'):Shared.pzfxTransport.open(bytes).readGraph(graphId);
      return Array.from(b);
    },{raw:raw.toString('base64'),sourceFormat,graphId:owner.graphId});
    expect(await read(shown)).toEqual(await read(original));
  });
}


for(const sourceFormat of ['prism','pzfx']){
 for(const [component,fixture] of [['box','matched-pzfx/individual-baseline'],['scatter','summary/XY-summary-baseline'],['line','summary/XY-summary-baseline']]){
  test('actual coupled axis scale bars '+component+' '+sourceFormat,async({page},testInfo)=>{
    test.setTimeout(80000);page.setDefaultTimeout(12000);
    const file=path.join(root,fixture+'.'+sourceFormat),original=await fs.readFile(file);
    await load(page,file);const owner=(await owners(page)).find(t=>t.type===component&&t.proof);
    expect(owner).toBeTruthy();await activate(page,owner);
    const panel=page.locator('#'+component+'Page');
    const capture=()=>page.evaluate(()=>{
      const t=Main.session.getActiveTab(),c=t.payload.config;
      return {axes:c.axisPresentation2d,data:t.payload.data,peer:Main.session.workspaceState.tabs.filter(x=>x.prismBinding?.graphId&&x.id!==t.id).map(x=>({id:x.id,config:x.payload.config,data:x.payload.data}))};
    });
    const checkedBefore=await preflight(page);
    const before=await capture();
    expect(before.axes.axisVisibility).toBe('both');
    expect(before.axes.scaleBars.enabled).toBe(false);
    const host=panel.locator('[data-cartesian-axis-presentation-host="'+component+'"]');
    const axes=host.locator('[data-axis-presentation-field="axisVisibility"]');
    await expect(axes).toBeVisible();
    await axes.selectOption('neither');
    await host.getByText('More axis options',{exact:true}).click();
    const bars=host.locator('[data-axis-presentation-field="scaleBars"]');
    await expect(bars).toBeVisible();
    await bars.check();
    await expect.poll(async()=> (await capture()).axes).toMatchObject({axisVisibility:'neither',scaleBars:{enabled:true}});
    await waitForComponentOwnerReady(page,component,{expectedTabId:owner.id,requireIdle:true,requirePublished:true,requireMountedRoot:true});
    const after=await capture();
    const checked=await preflight(page);
    const receipt={file,component,sourceFormat,graphId:owner.graphId,before:before.axes,after:after.axes,baseline:checkedBefore.status,status:checked.status,reason:checked.result?.reason,plan:checked.plan?.patchOperations,hash:checked.hash,dataSame:JSON.stringify(before.data)===JSON.stringify(after.data),peerSame:JSON.stringify(before.peer)===JSON.stringify(after.peer)};
    await fs.writeFile(testInfo.outputPath('receipt.json'),JSON.stringify(receipt,null,2));
    console.log('SCALE_BAR',JSON.stringify({component,sourceFormat,status:receipt.status,reason:receipt.reason,after:receipt.after,dataSame:receipt.dataSame,peerSame:receipt.peerSame}).slice(0,2000));
    expect(receipt.dataSame).toBe(true);
    expect(receipt.peerSame).toBe(true);
    expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
    expect(checked.plan.patchOperations).toEqual([expect.objectContaining({kind:'graph',graphId:owner.graphId})]);
    await installPrismCopyProbe(page,'scaleCopy',original.toString('base64'),path.basename(file));
    await panel.getByRole('tab',{name:'General',exact:true}).click();
    await panel.getByRole('button',{name:'Save changes',exact:true}).click();
    const candidate=await exportPrismCopy(page,'scaleCopy');
    const copy=testInfo.outputPath('copy.'+sourceFormat);
    await fs.writeFile(copy,candidate);
    expect(await fs.readFile(file)).toEqual(original);
    await load(page,copy);
    const reopened=(await owners(page)).find(t=>t.type===component&&t.graphId===owner.graphId&&t.proof);
    expect(reopened).toBeTruthy();
    await activate(page,reopened);
    const restored=await capture();
    expect(restored.axes).toEqual(after.axes);
    expect(restored.data).toEqual(after.data);
  });
 }
}



for(const sourceFormat of ['prism','pzfx']){
 for(const scope of ['series','global']){
  test('forward Line marker border width '+scope+' '+sourceFormat,async({page},testInfo)=>{
    test.setTimeout(80000);
    const file=path.join(root,'summary/XY-summary-baseline.'+sourceFormat);
    const original=await fs.readFile(file);
    await load(page,file);
    const owner=(await owners(page)).find(t=>t.type==='line'&&t.proof);
    expect(owner).toBeTruthy();await activate(page,owner);
    const panel=page.locator('#linePage');
    const capture=()=>page.evaluate(()=>{
      const t=Main.session.getActiveTab();
      return {data:t.payload.data,styles:t.payload.config.seriesStyles,
        borderWidth:t.payload.config.borderWidth,
        peer:Main.session.workspaceState.tabs.filter(x=>x.prismBinding?.graphId&&x.id!==t.id)
          .map(x=>({id:x.id,config:x.payload.config,data:x.payload.data}))};
    });
    const marker=panel.locator('#linePlot [data-line-point-interaction]').first();
    await expect(marker).toBeVisible();
    const before=await capture();
    expect(Object.keys(before.styles).sort()).toEqual(['group:0','group:1']);
    expect(await marker.evaluate(node=>node.__linePointData.seriesName)).toBe('Control');
    await marker.click();
    const toolbar=page.locator('.font-toolbar-host[data-font-toolbar-scope="line"]').last();
    await expect(toolbar).toBeVisible();
    const symbol=toolbar.getByRole('toolbar',{name:'Symbol',exact:true});
    const scopeSelect=symbol.locator('.additional-line-controls-panel__field--scope select');
    if(scope==='global')await scopeSelect.selectOption('global');
    else expect(await scopeSelect.locator('option:checked').getAttribute('data-scope-key')).toBe('group:0');
    await symbol.locator('.shared-border-style-chip').click();
    const width=page.getByRole('dialog',{name:'Color picker'}).locator('input[aria-label="Border thickness"]');
    await expect(width).toBeVisible();
    await page.evaluate(()=>Shared.undoManager.clear({all:false,reason:'native-marker-width-transaction'}));
    await width.fill('2.8744');await width.press('Enter');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    const changed=scope==='global'?['group:0','group:1']:['group:0'];
    const expected=structuredClone(before.styles);
    for(const key of changed)expected[key].markerStrokeWidth=2.8744;
    await expect.poll(async()=> (await capture()).styles).toEqual(expected);
    await waitForComponentOwnerReady(page,'line',{expectedTabId:owner.id,requireIdle:true,requirePublished:true,requireMountedRoot:true});
    const after=await capture();
    expect(after.data).toEqual(before.data);
    expect(after.peer).toEqual(before.peer);
    expect(after.borderWidth).toBe(before.borderWidth);
    const checked=await preflight(page);
    expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
    expect(checked.plan.patchOperations).toEqual([expect.objectContaining({kind:'graph',graphId:owner.graphId,
      paths:changed.map(key=>'/payload/config/seriesStyles/'+key+'/markerStrokeWidth')})]);
    await installPrismCopyProbe(page,'markerWidthCopy',original.toString('base64'),path.basename(file));
    await panel.getByRole('tab',{name:'General',exact:true}).click();
    await panel.getByRole('button',{name:'Save changes',exact:true}).click();
    const candidate=await exportPrismCopy(page,'markerWidthCopy');
    const copy=testInfo.outputPath('copy.'+sourceFormat);
    await fs.writeFile(copy,candidate);
    expect(await fs.readFile(file)).toEqual(original);
    await load(page,copy);
    const reopened=(await owners(page)).find(t=>t.type==='line'&&t.graphId===owner.graphId&&t.proof);
    expect(reopened).toBeTruthy();await activate(page,reopened);
    const restored=await capture();
    expect(restored.data).toEqual(after.data);
    for(const key of Object.keys(expected))expect(restored.styles[key].markerStrokeWidth).toBeCloseTo(expected[key].markerStrokeWidth,4);
    await fs.writeFile(testInfo.outputPath('receipt.json'),JSON.stringify({sourceFormat,scope,graphId:owner.graphId,sourceFile:file,changed,before:before.styles,after:after.styles,paths:checked.plan.patchOperations},null,2));
  });
 }
}



for(const sourceFormat of ['prism','pzfx']){
 for(const component of ['box','scatter','line']){
  test('actual minor tick and grid transaction '+component+' '+sourceFormat,async({page},testInfo)=>{
    test.setTimeout(90000);
    const stem=component==='box'?'matched-pzfx/individual-baseline-boxplot':'summary/XY-summary-baseline';
    const file=path.join(root,stem+'.'+sourceFormat);
    const original=await fs.readFile(file);
    await load(page,file);
    const owner=(await owners(page)).find(t=>t.type===component&&t.proof);
    expect(owner).toBeTruthy();await activate(page,owner);
    const panel=page.locator('#'+component+'Page');
    const axis=component==='scatter'?'x':'y';
    const capture=()=>page.evaluate(({component,axis})=>{
      const t=Main.session.getActiveTab();
      const p=Components[component].getPayload({tabId:t.id}),c=p.config;
      const field=key=>component==='box'?c.axis[key]?.[axis]:c.axis[key+axis.toUpperCase()];
      return {data:p.data,ticks:{enabled:field('minorTicks'),count:field('minorTickSubdivisions'),spacing:field('minorTickSpacing')},
        grid:component==='box'?null:Shared.prismSemanticProjection.resolveXYGridAxes({showGrid:c.showGrid,gridAxes:c.axis?.gridAxes}),
        showGrid:c.showGrid,
        peer:Main.session.workspaceState.tabs.filter(x=>x.prismBinding?.graphId&&x.id!==t.id)
          .map(x=>({graphId:x.prismBinding.graphId,config:x.payload.config,data:x.payload.data}))};
    },{component,axis});
    const before=await capture();
    await panel.locator('[data-axis-control="1"][data-axis-key="'+axis+'"]').first().dispatchEvent('click');
    const spacing=page.getByRole('combobox',{name:'Minor tick spacing'});
    const toggle=page.getByRole('checkbox',{name:'Toggle minor ticks'});
    const count=page.getByRole('spinbutton',{name:'Minor ticks per interval'});
    await expect(spacing).toBeVisible();
    if(!(await toggle.isChecked()))await toggle.check();
    await expect(spacing).toBeEnabled();
    const extent=page.getByRole('combobox',{name:'Minor tick extent'});
    await count.fill('');
    await count.press('Tab');
    await expect.poll(async()=> (await capture()).ticks.count).toBe('auto');
    const refusedAuto=await preflight(page);
    expect(refusedAuto.status).not.toBe('ready');
    expect(JSON.stringify(refusedAuto.result)).toContain('Automatic minor tick count and partial edge intervals');
    await count.fill(String(before.ticks.count));
    await count.press('Tab');
    await extent.selectOption('full');
    const refusedExtent=await preflight(page);
    expect(refusedExtent.status).not.toBe('ready');
    expect(JSON.stringify(refusedExtent.result)).toContain('Automatic minor tick count and partial edge intervals');
    await extent.selectOption('');
    const requested={enabled:true,count:before.ticks.count===8?4:8,spacing:before.ticks.spacing==='logarithmic'?'equal':'logarithmic'};
    await count.fill(String(requested.count));
    await count.dispatchEvent('change');
    await spacing.selectOption(requested.spacing);
    await expect.poll(async()=> (await capture()).ticks).toEqual(requested);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    let expectedGrid=null;
    if(component!=='box'){
      const enable=!(before.grid.x||before.grid.y);
      await panel.locator('#'+component+'ShowGrid').setChecked(enable);
      expectedGrid={x:enable,y:enable};
      await expect.poll(async()=> (await capture()).grid).toEqual(expectedGrid);
    }
    await waitForComponentOwnerReady(page,component,{expectedTabId:owner.id,requireIdle:true,requirePublished:true,requireMountedRoot:true});
    const after=await capture();
    expect(after.data).toEqual(before.data);
    expect(after.peer).toEqual(before.peer);
    expect(after.ticks).toEqual(requested);
    expect(after.grid).toEqual(expectedGrid);
    const marks=panel.locator('[data-axis-minor-tick="'+axis+'"]');
    await expect(marks.first()).toBeAttached();
    expect(await marks.evaluateAll(nodes=>nodes.every(n=>n.getAttribute('stroke-linecap')==='butt'))).toBe(true);
    const checked=await preflight(page);
    expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
    const tickPath=field=>'/payload/config/axis/'+field+(component==='box'?'/'+axis:axis.toUpperCase());
    const expectedPaths=[tickPath('minorTickSubdivisions'),tickPath('minorTickSpacing')];
    if(!before.ticks.enabled)expectedPaths.push(tickPath('minorTicks'));
    if(expectedGrid)for(const key of ['x','y'])if(before.grid[key]!==expectedGrid[key])expectedPaths.push('/payload/config/axis/gridAxes/'+key);
    expect(checked.plan.patchOperations).toEqual([expect.objectContaining({kind:'graph',graphId:owner.graphId,paths:expect.arrayContaining(expectedPaths)})]);
    await installPrismCopyProbe(page,'axisTickCopy',original.toString('base64'),path.basename(file));
    await panel.getByRole('tab',{name:'General',exact:true}).click();
    await panel.getByRole('button',{name:'Save changes',exact:true}).click();
    const candidate=await exportPrismCopy(page,'axisTickCopy');
    const copy=testInfo.outputPath('copy.'+sourceFormat);
    await fs.writeFile(copy,candidate);
    expect(await fs.readFile(file)).toEqual(original);
    await load(page,copy);
    const reopened=(await owners(page)).find(t=>t.type===component&&t.graphId===owner.graphId&&t.proof);
    expect(reopened).toBeTruthy();await activate(page,reopened);
    const restored=await capture();
    expect(restored.ticks).toEqual(requested);
    expect(restored.data).toEqual(after.data);
    expect(restored.grid).toEqual(expectedGrid);
    await fs.writeFile(testInfo.outputPath('receipt.json'),JSON.stringify({sourceFormat,component,axis,graphId:owner.graphId,sourceFile:file,before:before.ticks,after:after.ticks,grid:after.grid,paths:checked.plan.patchOperations},null,2));
  });
 }
}



for(const sourceFormat of ['prism']){
 for(const [selection,mode] of [['mean','mean'],['errorbars','mean-sd'],['mean-sem','mean-sem'],['mean-ci','mean-ci'],['mean-range','mean-range']]){
  test('actual grouped Scatter mode '+mode+' '+sourceFormat,async({page},testInfo)=>{
    test.setTimeout(90000);
    const file=path.join(root,'controlled/linear-replicates-individual-1715.'+sourceFormat);
    const original=await fs.readFile(file);
    await load(page,file);
    const owner=(await owners(page)).find(t=>t.type==='scatter'&&t.proof);
    expect(owner).toBeTruthy();await activate(page,owner);
    const panel=page.locator('#scatterPage');
    const capture=()=>page.evaluate(()=>{
      const t=Main.session.getActiveTab(),p=Components.scatter.getPayload({tabId:t.id}),c=p.config;
      return {data:p.data,tableFormat:c.tableFormat,records:c.prismDatasetPresentation,
        modes:c.prismXYPresentation,errorBars:c.showErrorBars,replicates:c.showGroupedReplicatePoints,
        nativeIds:t.prismBinding.viewDatasetIds?.length?t.prismBinding.viewDatasetIds:t.prismBinding.datasetIds,
        peers:Main.session.workspaceState.tabs.filter(x=>x.prismBinding?.graphId&&x.id!==t.id)
          .map(x=>({graphId:x.prismBinding.graphId,config:x.payload.config,data:x.payload.data}))};
    });
    const before=await capture();
    expect(before.tableFormat).toBe('grouped');
    expect(before.records?.length).toBeGreaterThan(0);
    expect(before.records.every(record=>record.xyPresentation==='individual')).toBe(true);
    await expect(panel.locator('[data-xy-uncertainty-controls]').getByRole('combobox',{name:'Uncertainty display',exact:true})).toHaveValue('individual');
    await selectScatterGroupedPresentation(page,selection);
    await expect.poll(async()=> (await capture()).modes).toEqual(before.records.map(()=>mode));
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await waitForComponentOwnerReady(page,'scatter',{expectedTabId:owner.id,requireIdle:true,requirePublished:true,requireMountedRoot:true});
    const after=await capture();
    const uncertainty=mode!=='mean';
    expect(after.data).toEqual(before.data);
    expect(after.peers).toEqual(before.peers);
    expect(after.records).toEqual(before.records.map(record=>({...record,xyPresentation:mode,uncertaintyVisible:uncertainty})));
    expect(after.errorBars).toBe(uncertainty);
    expect(after.replicates).toBe(false);
    const checked=await preflight(page);
    expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
    const expectedPaths=before.records.map(record=>{
      const nativeIndex=before.nativeIds.findIndex(id=>String(id)===String(record.sourceId||record.dataSetId));
      expect(nativeIndex).toBeGreaterThanOrEqual(0);
      return '/payload/config/prismXYPresentation/'+nativeIndex;
    });
    expect(checked.plan.patchOperations).toEqual([expect.objectContaining({kind:'graph',graphId:owner.graphId,paths:expect.arrayContaining(expectedPaths)})]);
    await installPrismCopyProbe(page,'scatterModeCopy',original.toString('base64'),path.basename(file));
    await panel.getByRole('tab',{name:'General',exact:true}).click();
    await panel.getByRole('button',{name:'Save changes',exact:true}).click();
    const candidate=await exportPrismCopy(page,'scatterModeCopy');
    const copy=testInfo.outputPath('copy.'+sourceFormat);
    await fs.writeFile(copy,candidate);
    expect(await fs.readFile(file)).toEqual(original);
    await load(page,copy);
    const reopened=(await owners(page)).find(t=>t.type==='scatter'&&t.graphId===owner.graphId&&t.proof);
    expect(reopened).toBeTruthy();await activate(page,reopened);
    const restored=await capture();
    expect(restored.data).toEqual(after.data);
    expect(restored.modes).toEqual(after.modes);
    expect(restored.records.map(record=>({sourceId:record.sourceId,xyPresentation:record.xyPresentation,uncertaintyVisible:record.uncertaintyVisible}))).toEqual(after.records.map(record=>({sourceId:record.sourceId,xyPresentation:record.xyPresentation,uncertaintyVisible:record.uncertaintyVisible})));
    await fs.writeFile(testInfo.outputPath('receipt.json'),JSON.stringify({sourceFormat,component:'scatter',mode,graphId:owner.graphId,sourceFile:file,before:before.records,after:after.records,paths:checked.plan.patchOperations},null,2));
  });
 }
}



for(const sourceFormat of ['prism','pzfx']){
for(const target of ['individual','individual-means']){
 test('actual compound Line display '+target+' '+sourceFormat,async({page},testInfo)=>{
    test.setTimeout(90000);
    const file=path.join(root,'saveback/line-replicates-exchange-native.'+sourceFormat);
    const original=await fs.readFile(file);await load(page,file);
    const owner=(await owners(page)).find(t=>t.type==='line'&&t.proof);
    expect(owner).toBeTruthy();await activate(page,owner);
    const panel=page.locator('#linePage');
    const capture=()=>page.evaluate(()=>{
      const t=Main.session.getActiveTab(),p=Components.line.getPayload({tabId:t.id}),c=p.config;
      return {display:c.uncertaintyDisplay,presentation:c.prismDatasetPresentation,
      data:p.data,peer:Main.session.workspaceState.tabs.filter(x=>x.prismBinding?.graphId&&x.id!==t.id).map(x=>({id:x.id,config:x.payload.config,data:x.payload.data}))};
    });
    const before=await capture();
    expect(before.presentation.every(x=>x.xyPresentation==='mean-sd'&&x.connectLines===true&&x.uncertaintyVisible===true)).toBe(true);
    await panel.locator('path[data-line-style-role="line"]').first().dispatchEvent('click');
    const mode=page.locator('select[aria-label="Uncertainty display"]:visible');
    await expect(mode).toHaveValue('bars');await mode.selectOption(target);
    const connection=target==='individual'?'replicates':'means';
    await expect.poll(async()=> (await capture()).presentation.map(x=>x.individualConnection)).toEqual(before.presentation.map(()=>connection));
    await waitForComponentOwnerReady(page,'line',{expectedTabId:owner.id,requireIdle:true,requirePublished:true,requireMountedRoot:true});
    const after=await capture();expect(after.data.slice(1)).toEqual(before.data.slice(1));expect(after.peer).toEqual(before.peer);
    expect(after.presentation).toEqual(before.presentation.map(x=>({...x,xyPresentation:'individual',individualConnection:connection,uncertaintyVisible:false})));
    const checked=await preflight(page);
    if(checked.status!=='ready')throw new Error(JSON.stringify({status:checked.status,result:checked.result,plan:checked.plan}));
    const paths=before.presentation.flatMap((x,i)=>['/payload/config/prismXYPresentation/'+i,'/payload/config/prismDatasetPresentation/'+i+'/individualConnection']);
    expect(checked.plan.patchOperations).toEqual([expect.objectContaining({kind:'graph',graphId:owner.graphId,paths:expect.arrayContaining(paths)})]);
    await installPrismCopyProbe(page,'compoundLineCopy',original.toString('base64'),path.basename(file));
    await panel.getByRole('tab',{name:'General',exact:true}).click();
    await panel.getByRole('button',{name:'Save changes',exact:true}).click();
    const candidate=await exportPrismCopy(page,'compoundLineCopy');
    if(sourceFormat==='prism'){
      const sourceZip=await JSZip.loadAsync(original),candidateZip=await JSZip.loadAsync(candidate);
      expect(Object.keys(candidateZip.files).sort()).toEqual(Object.keys(sourceZip.files).sort());
      const changed=[];
      for(const [name,entry] of Object.entries(sourceZip.files)){
        if(entry.dir)continue;
        if(!(await entry.async('nodebuffer')).equals(await candidateZip.file(name).async('nodebuffer')))changed.push(name);
      }
      expect(changed).toEqual(['graphs/'+owner.graphId+'/data.bin']);
    }else{
      const outsideTemplate=bytes=>bytes.toString('utf8').replace(/(<Template\b[^>]*>)[\s\S]*?(<\/Template>)/g,'$1$2');
      expect(outsideTemplate(candidate)).toBe(outsideTemplate(original));
    }
    await fs.writeFile(testInfo.outputPath('copy.'+sourceFormat),candidate);
    expect(await fs.readFile(file)).toEqual(original);
    await load(page,testInfo.outputPath('copy.'+sourceFormat));
    const reopened=(await owners(page)).find(t=>t.type==='line'&&t.graphId===owner.graphId&&t.proof);
    expect(reopened).toBeTruthy();await activate(page,reopened);
    const restored=await capture();
    expect(restored.presentation).toEqual(after.presentation);
    expect(restored.data.slice(1)).toEqual(after.data.slice(1));
    await fs.writeFile(testInfo.outputPath('receipt.json'),JSON.stringify({file,sourceFormat,graphId:owner.graphId,connection,paths:checked.plan.patchOperations,hash:checked.hash},null,2));
 });
}

}



test('legacy graph and data-only imports share physical source identity',async({page})=>{
  const file=path.join(root,'saveback/line-replicates-exchange-native.pzfx');
  await load(page,file);
  const bytes=await fs.readFile(file);
  const detail=await page.evaluate(async encoded=>{
    const mounted=Main.session.getActiveTab().prismBinding;
    const source=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
    const read=async opts=>{
      const errors=[];
      const result=await Shared.tableImport.openFile({files:[new File([source],'line-replicates-exchange-native.pzfx')],dataset:{}},{
        suppressPrismBatch:true,renameTab:false,onRows:rows=>({rows:rows.length}),
        onError:(e,m)=>errors.push(e?.message||m),...opts
      });
      if(!result||errors.length)throw Error(JSON.stringify(errors));
      const b=result.prismSourceBinding;
      return {tableId:b?.tableId,graphId:b?.graphId,ids:b?.datasetIds,viewIds:b?.viewDatasetIds,
        x:b?.xDatasetId,columns:b?.sourceCellMap?.sourceColumns?.map(c=>({id:c.datasetUid,role:c.role,subcolumn:c.subcolumnIndex})),
        inventory:result.prismNativeGraphInventory?.map(g=>({id:g.graphId,ids:g.inputDatasetUids,status:g.sourceStatus}))};
    };
    return {graph:await read({prismTableId:mounted.tableId,prismGraphId:mounted.graphId}),
      source:await read({prismTableId:mounted.tableId,prismTableOnly:true})};
  },bytes.toString('base64'));
  expect(detail.graph.tableId).toBe(detail.source.tableId);
  expect(detail.graph.ids).toHaveLength(detail.source.ids.length);
  expect(detail.graph.columns).toEqual(detail.source.columns);
  expect(detail.graph.ids).toEqual(detail.source.ids);
  expect(detail.graph.ids).toEqual(['Table0:Y1','Table0:Y2']);
  expect(detail.graph.viewIds).toEqual(detail.source.viewIds);
  expect(detail.graph.inventory[0].ids).toEqual(detail.source.ids);
  expect(detail.graph.x).toBe(detail.source.x);
  expect(detail.graph.x).toBe('Table0:x');
  expect(detail.graph.columns.filter(c=>c.role==='x').map(c=>c.id)).toEqual([detail.source.x]);
  expect([...new Set(detail.graph.columns.filter(c=>c.role==='y').map(c=>c.id))]).toEqual(detail.source.ids);
});




test('native legacy ordinary OLS owners recompute, isolate, reopen and export source edits',async({page,browser,baseURL},testInfo)=>{
  test.skip(privateWitnessUnavailable('GRAPHITIX_PRISM_LEGACY_OLS_FIXTURE','GRAPHITIX_PRISM_LEGACY_OLS_REFERENCE'),
    '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires paired ordinary legacy OLS witnesses');
  test.setTimeout(240000);
  page.setDefaultTimeout(25000);
  const file=process.env.GRAPHITIX_PRISM_LEGACY_OLS_FIXTURE;
  const original=await fs.readFile(file);
  const reference=await JSZip.loadAsync(await fs.readFile(process.env.GRAPHITIX_PRISM_LEGACY_OLS_REFERENCE),{checkCRC32:true});
  const doc=JSON.parse(await reference.file('document.json').async('string'));
  const oracle=new Map();
  for(const uid of doc.sheets.analyses){
    const sheet=JSON.parse(await reference.file('analyses/'+uid+'/sheet.json').async('string'));
    if(sheet.analysisClass!=='SIMPLE_LINEAR_REGRESSION') continue;
    const native=JSON.parse(await reference.file('analyses/'+uid+'/results.json').async('string'));
    const v=Object.values(native.content.models)[0].value;
    oracle.set(sheet.fenID,{slope:v.model.parameters.Slope.estimate,intercept:v.model.parameters['Y-intercept'].estimate,
      r2:v.model.goodnessOfFit.r2,n:v.dataSummary.pointsAnalyzed});
  }
  expect(oracle.size).toBe(4);
  const critical=[];
  page.on('pageerror',error=>critical.push(error.message));
  await load(page,file);
  const baseline=await owners(page);
  expect(baseline.map(t=>t.type)).toEqual(Array(4).fill('scatter'));
  expect(new Set(baseline.map(t=>t.datasetId)).size).toBe(4);
  expect(new Set(baseline.map(t=>t.tableId)).size).toBe(4);
  expect(baseline.every(t=>t.proof)).toBe(true);
  const mounted=async(p,owner,previousSlope=null)=>{
    await activate(p,owner);
    const snapshot=()=>p.evaluate(()=>{
      const t=Main.session.getActiveTab(),c=t.payload.config,b=t.prismBinding;
      const stats=c.stats?.precomputedStats;
      const fit=stats?.regression||stats?.groupedSeriesStats?.[0]?.stats?.regression;
      const projection=t.dataBindings[0].projection;
      const canonical=Main.session.linkedDatasetStore.snapshot(t.datasetId).data;
      const data=Shared.linkedDatasets.projectData(canonical,projection);
      const hot=Shared.hot.getOwnedTable(t);
      const editor={rows:hot.countRows(),cols:hot.countCols(),
        data:Array.from({length:hot.countRows()},(_,row)=>Array.from({length:hot.countCols()},(_,col)=>String(hot.getDataAtCell(row,col)??'')))};
      const sourceSignature=Shared.hot.computeSourceContentSignature(data);
      const payloadMatches=sourceSignature===Shared.hot.computeSourceContentSignature(t.payload.data);
      const textSignature=matrix=>Shared.hot.computeSourceContentSignature(matrix.map(row=>row.map(value=>String(value??''))));
      const editorMatches=textSignature(data)===textSignature(hot.getData());
      const box=document.querySelector('#scatterPage .svgbox');
      const frame={width:box?.dataset.graphWidthPx,height:box?.dataset.graphHeightPx,
        view:Shared.resizer.getGraphViewState(t)};
      return {graphId:b.graphId,tableId:b.tableId,sourceIds:b.datasetIds,graphIds:b.graphDatasetIds,plotIds:b.graphPlotIds,
        analysisIds:c.prismAnalysisBridges?.map(a=>a.analysisId),bridge:c.prismAnalysisBridges?.[0],
        regressionMode:c.stats?.regressionMode,showLine:c.showLine,fitMethod:c.stats?.fitMethod,
        data,source:canonical,editor,payloadMatches,editorMatches,frame,layout:t.layout,fit:fit?.summary?{slope:fit.summary.slope,intercept:fit.summary.intercept,r2:fit.metrics.r2,n:fit.metrics.sampleSize}:null};
    });
    await expect.poll(async()=>{
      const fit=(await snapshot()).fit;
      return fit?.n===247 && (previousSlope===null||Math.abs(fit.slope-previousSlope)>1e-10);
    },{timeout:35000}).toBe(true);
    const state=await snapshot();
    expect(state.graphId).toBe(owner.graphId);
    expect(state.payloadMatches,JSON.stringify({id:state.graphId,editor:{rows:state.editor.rows,cols:state.editor.cols},canonical:{rows:state.data.length,cols:state.data[0].length}})).toBe(true);
    expect(state.editorMatches).toBe(true);
    expect(Number(state.frame.width)).toBeGreaterThan(0);
    expect(Number(state.frame.height)).toBeGreaterThan(0);
    expect(state.analysisIds).toHaveLength(1);
    expect(state.sourceIds).toEqual([state.tableId+':Y1']);
    expect(state.graphIds).toHaveLength(2);
    expect(new Set(state.plotIds).size).toBe(2);
    expect(state.bridge.nativeDescriptor).not.toHaveProperty('results');
    expect(state.regressionMode).toBe('linear');
    expect(state.showLine).toBe(true);
    expect(state.fitMethod).toBe('ols');
    await expect(p.locator('#scatterPlot svg path[data-scatter-overlay="trend"]')).toHaveCount(1,{timeout:30000});
    return state;
  };
  const equivalent=(actual,expected)=>{
    expect(actual.n).toBe(expected.n);
    for(const key of ['slope','intercept','r2']) expect(actual[key]).toBeCloseTo(expected[key],8);
  };
  const before=[];
  for(const owner of baseline){
    const state=await mounted(page,owner);
    const fen=Number(state.analysisIds[0].split(':').at(-1));
    expect(oracle.has(fen)).toBe(true);
    equivalent(state.fit,oracle.get(fen));
    before.push(state);
  }
  expect(await page.evaluate(()=>Main.session.workspaceState.sourceDocuments.map(d=>({
    sourceFormat:d.sourceFormat,complete:d.nativeAnalysisDescriptorsComplete,
    analyses:d.nativeAnalysisDescriptors.map(a=>a.id)
  })))).toEqual([{sourceFormat:'pzfx',complete:false,analyses:before.map(t=>t.analysisIds[0])}]);
  const sourceOwners=[baseline[0],baseline[2]];
  const sourceEdits=sourceOwners.map(owner=>({owner,edits:cellEdits(owner,{column:2})}));
  for(const {owner,edits} of sourceEdits){
    await activate(page,owner);
    await page.evaluate(edits=>Shared.hot.getOwnedTable(Main.session.getActiveTab())
      .setDataAtCell(edits.map(e=>[e.row,e.column,e.value]),'edit'),edits);
  }
  const after=[];
  for(const owner of baseline){
    const old=before.find(x=>x.graphId===owner.graphId);
    const edits=sourceEdits.find(x=>x.owner.graphId===owner.graphId)?.edits||[];
    const state=await mounted(page,owner,edits.length?old.fit.slope:null);
    if(edits.length){
      for(const e of edits) expect(Number(state.data[e.row][e.column])).toBeCloseTo(e.value,8);
      expect(state.fit.slope).not.toBeCloseTo(old.fit.slope,10);
    }else{
      expect(state.data).toEqual(old.data);
      expect(state.source).toEqual(old.source);
      expect(state.editor).toEqual(old.editor);
      expect(state.frame).toEqual(old.frame);
      equivalent(state.fit,old.fit);
    }
    expect(state.analysisIds).toEqual(old.analysisIds);
    after.push(state);
  }
  const source=sourceOwners[0];
  await activate(page,source);
  const checked=await preflight(page);
  expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
  expect(checked.plan.patchOperations.filter(op=>op.kind==='table')).toHaveLength(2);
  expect(checked.plan.patchOperations.filter(op=>op.kind==='graph')).toHaveLength(0);
  await installPrismCopyProbe(page,'legacyOlsCopy',original.toString('base64'),path.basename(file));
  const panel=page.locator('#scatterPage');
  await panel.getByRole('tab',{name:'General',exact:true}).click();
  await panel.getByRole('button',{name:'Save changes',exact:true}).click();
  const candidate=await exportPrismCopy(page,'legacyOlsCopy');
  const copy=testInfo.outputPath('legacy-ols-copy.pzfx');
  await fs.writeFile(copy,candidate);
  const relation=await page.evaluate(({original,candidate,owners})=>{
    const bytes=encoded=>Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
    const a=Shared.pzfxTransport.open(bytes(original)),b=Shared.pzfxTransport.open(bytes(candidate));
    return owners.map(o=>({graphId:o.graphId,tableId:o.tableId,
      graphUnchanged:Array.from(a.readGraph(o.graphId)).join(',')===Array.from(b.readGraph(o.graphId)).join(','),
      tableUnchanged:a.table(o.tableId).isEqualNode(b.table(o.tableId))}));
  },{original:original.toString('base64'),candidate:candidate.toString('base64'),owners:baseline});
  expect(relation.every(r=>r.graphUnchanged)).toBe(true);
  expect(relation.filter(r=>!r.tableUnchanged).map(r=>r.tableId)).toEqual(sourceOwners.map(o=>o.tableId));
  const evidence={file,copy,before:before.map(({graphId,tableId,analysisIds,fit,frame})=>({graphId,tableId,analysisIds,fit,frame})),
    after:after.map(({graphId,tableId,analysisIds,fit,frame})=>({graphId,tableId,analysisIds,fit,frame})),
    sourceEdits:sourceEdits.map(({owner,edits})=>({tableId:owner.tableId,graphId:owner.graphId,edits})),relation};
  await fs.writeFile(testInfo.outputPath('pre-reopen-receipt.json'),JSON.stringify(evidence,null,2));
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
  const context=await browser.newContext({baseURL});
  try{
    const reopened=await context.newPage();
    await reopened.setViewportSize({width:1920,height:1080});
    await installLocalCdnOverrides(reopened);
    await reopened.goto('/index.html');
    await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'scatter'});
    await waitForDocumentOpenComplete(reopened);
    for(const owner of await owners(reopened)){
      const state=await mounted(reopened,owner),expected=after.find(x=>x.graphId===owner.graphId);
      expect(state.data).toEqual(expected.data);
      expect(state.source).toEqual(expected.source);
      expect(state.editor).toEqual(expected.editor);
      expect(state.frame).toEqual(expected.frame);
      expect(state.analysisIds).toEqual(expected.analysisIds);
      expect(state.sourceIds).toEqual(expected.sourceIds);
      equivalent(state.fit,expected.fit);
    }
    const restored=(await owners(reopened)).find(o=>o.graphId===source.graphId);
    await activate(reopened,restored);
    const again=await preflight(reopened);
    expect(again.status,JSON.stringify(again.result)).toBe('ready');
    expect(again.hash).toEqual(checked.hash);
  }finally{await context.close();}
  const fresh=await browser.newContext({baseURL});
  try{
    const imported=await fresh.newPage();
    await load(imported,copy);
    for(const owner of await owners(imported)){
      const state=await mounted(imported,owner),expected=after.find(x=>x.graphId===owner.graphId);
      expect(state.data.map(row=>row.map(String))).toEqual(expected.data.map(row=>row.map(String)));
      expect(state.analysisIds).toEqual(expected.analysisIds);
      equivalent(state.fit,expected.fit);
    }
  }finally{await fresh.close();}
  expect(await fs.readFile(file)).toEqual(original);
  expect(critical).toEqual([]);
  await fs.writeFile(testInfo.outputPath('receipt.json'),JSON.stringify(evidence,null,2));
});



for(const spec of [...cases.filter(c=>['controlled/individual-baseline-boxplot.prism','controlled/line-graph.prism','controlled/scatter-graph.prism'].includes(c.file))]){
  test('linked editor coordinates and post-reopen history remain identical: '+(spec.type),async({page,browser,baseURL})=>{
    test.setTimeout(150000);
    const file=path.join(root,spec.file);
    await load(page,file);
    const owner=(await owners(page)).find(o=>o.type===spec.type&&o.proof);
    expect(owner).toBeTruthy();
    await activate(page,owner);
    const snapshot=async(p)=>p.evaluate(()=>{
      const t=Main.session.getActiveTab(),h=Shared.hot.getOwnedTable(t);
      const source=Main.session.linkedDatasetStore.snapshot(t.datasetId).data;
      const canonical=Shared.linkedDatasets.projectData(source,t.dataBindings[0].projection);
      return {editor:[h.countRows(),h.countCols()],
        cells:Array.from({length:h.countRows()},(_,row)=>Array.from({length:h.countCols()},(_,col)=>String(h.getDataAtCell(row,col)??''))),canonical,source};
    });
    const edits=cellEdits(owner,spec);
    await page.evaluate(edits=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(edits.map(e=>[e.row,e.column,e.value]),'edit'),edits);
    await activate(page,owner);
    const edited=await snapshot(page);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const context=await browser.newContext({baseURL});
    try{
      const reopened=await context.newPage();
      await reopened.setViewportSize({width:1920,height:1080});
      await installLocalCdnOverrides(reopened);
      await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:spec.type});
      await waitForDocumentOpenComplete(reopened);
      const selected=(await owners(reopened)).find(o=>o.graphId===owner.graphId);
      expect(selected).toBeTruthy();await activate(reopened,selected);
      const restored=await snapshot(reopened);
      expect(restored.canonical).toEqual(edited.canonical);
      expect(restored.source).toEqual(edited.source);
      expect(restored.editor).toEqual(edited.editor);
      expect(restored.cells).toEqual(edited.cells);
      const nextEdit={...edits[0],value:edits[0].value+1};
      await reopened.evaluate(e=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(e.row,e.column,e.value,'edit'),nextEdit);
      await expect.poll(async()=>Number((await snapshot(reopened)).cells[nextEdit.row][nextEdit.column])).toBeCloseTo(nextEdit.value,8);
      const changed=await snapshot(reopened);
      expect(changed.source).not.toEqual(restored.source);
      await reopened.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).undo());
      await expect.poll(async()=> (await snapshot(reopened)).source).toEqual(restored.source);
      expect((await snapshot(reopened)).cells).toEqual(restored.cells);
      await reopened.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).redo());
      await expect.poll(async()=> (await snapshot(reopened)).source).toEqual(changed.source);
      expect((await snapshot(reopened)).cells).toEqual(changed.cells);
    }finally{await context.close();}
  });
}


const replicatedOlsSpecs=[
  {format:'pzfx',unit:'mean',n:3,r2:0.9892768521800781},
  {format:'prism',unit:'individual',n:6,r2:0.911265306122449}
];
for(const profile of [
  {key:'GRAPHITIX_OLS_RECALCULATED_INDIVIDUAL',unit:'individual',n:6,r2:0.8607809847198643},
  {key:'GRAPHITIX_OLS_RECALCULATED_MEAN',unit:'mean',n:3,r2:0.9530075187969926}
]){
  if(process.env[profile.key]){
    replicatedOlsSpecs.push({...profile,format:'prism',file:process.env[profile.key],
      initial:32,edited:35,slope:13,intercept:15.333333333333336});
  }
}
for(const spec of replicatedOlsSpecs){
  test('native replicated OLS retains its observation policy: '+ (spec.key||spec.format),async({page,browser,baseURL},testInfo)=>{
    test.setTimeout(240000);
    const file=spec.file||path.join(root,'controlled/linear-replicates-individual-1715.'+spec.format);
    const original=await fs.readFile(file);
    await load(page,file);
    const owner=(await owners(page)).find(t=>t.type==='scatter'&&t.proof);
    expect(owner).toBeTruthy();
    const snapshot=async(p)=>{
      const selected=(await owners(p)).find(t=>t.graphId===owner.graphId);
      expect(selected).toBeTruthy();await activate(p,selected);
      return p.evaluate(()=>{
        const t=Main.session.getActiveTab(),c=t.payload.config,b=t.prismBinding;
        const s=c.stats?.precomputedStats;
        const fit=s?.regression||s?.groupedSeriesStats?.[0]?.stats?.regression;
        const hot=Shared.hot.getOwnedTable(t);
        return {unit:c.stats?.observationUnit,graphId:b.graphId,analysisIds:c.prismAnalysisBridges?.map(a=>a.analysisId),
          raw:t.payload.data.slice(1,4).map(row=>row.slice(1,4).map(Number)),
          source:Main.session.linkedDatasetStore.snapshot(t.datasetId).data,
          editor:[hot.countRows(),hot.countCols()],cells:Array.from({length:hot.countRows()},(_,row)=>
            Array.from({length:hot.countCols()},(_,col)=>String(hot.getDataAtCell(row,col)??''))),
          fit:fit?.summary?{n:fit.metrics.sampleSize,slope:fit.summary.slope,intercept:fit.summary.intercept,r2:fit.metrics.r2}:null};
      });
    };
    const ready=async p=>{await expect.poll(async()=> (await snapshot(p)).fit?.n,{timeout:35000}).toBe(spec.n);return snapshot(p);};
    const before=await ready(page);
    expect(before.unit).toBe(spec.unit);
    expect(before.raw).toEqual([[1,spec.initial??23,28],[2,35,41],[3,51,61]]);
    expect(before.fit.slope).toBeCloseTo(spec.slope??15.25,8);
    expect(before.fit.intercept).toBeCloseTo(spec.intercept??9.333333333333336,8);
    expect(before.fit.r2).toBeCloseTo(spec.r2,8);
    expect(before.analysisIds).toHaveLength(1);
    await expect(page.locator('#scatterPlot svg path[data-scatter-overlay="trend"]')).toHaveCount(1);
    if(spec.format==='prism'){
      await page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(1,1,0.5,'edit'));
      await expect.poll(async()=> (await snapshot(page)).raw[0][0]).toBe(0.5);
      const rejected=await preflight(page);
      expect(rejected.status,JSON.stringify(rejected.result)).toBe('blocked');
      expect(rejected.result.changes).toContainEqual(expect.objectContaining({
        reason:'native-analysis-dependency-stale',impactedAnalyses:before.analysisIds
      }));
      await page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).undo());
      await expect.poll(async()=> (await snapshot(page)).raw).toEqual(before.raw);
      await expect.poll(async()=> (await snapshot(page)).fit).toEqual(before.fit);
    }
    await page.evaluate(value=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(1,2,value,'edit'),spec.edited??32);
    await expect.poll(async()=>Math.abs((await snapshot(page)).fit?.slope-before.fit.slope),{timeout:35000}).toBeGreaterThan(0.1);
    const after=await ready(page);
    expect(after.raw).toEqual([[1,spec.edited??32,28],[2,35,41],[3,51,61]]);
    expect(after.unit).toBe(spec.unit);
    expect(after.analysisIds).toEqual(before.analysisIds);
    const checked=await preflight(page);
    expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
    expect(checked.plan.patchOperations.filter(op=>op.kind==='table')).not.toHaveLength(0);
    expect(checked.plan.patchOperations.filter(op=>op.kind==='graph')).toHaveLength(0);
    if(spec.format==='prism'){
      expect(checked.plan.patchOperations.filter(op=>op.kind==='analysis-cache')).toEqual([
        expect.objectContaining({analysisId:before.analysisIds[0],graphId:owner.graphId})
      ]);
    }
    await installPrismCopyProbe(page,'replicateOlsCopy',original.toString('base64'),path.basename(file));
    const panel=page.locator('#scatterPage');
    await panel.getByRole('tab',{name:'General',exact:true}).click();
    await panel.getByRole('button',{name:'Save changes',exact:true}).click();
    const copy=testInfo.outputPath('replicate-ols-copy.'+spec.format);
    await fs.writeFile(copy,await exportPrismCopy(page,'replicateOlsCopy'));
    if(spec.format==='prism'){
      const input=await JSZip.loadAsync(original),output=await JSZip.loadAsync(await fs.readFile(copy));
      const names=zip=>Object.keys(zip.files).filter(name=>!zip.files[name].dir).sort();
      const removed=names(input).filter(name=>!output.file(name));
      expect(removed).toHaveLength(7);
      expect(removed).toContain('analyses/'+before.analysisIds[0]+'/results.json');
      const tables=removed.filter(name=>name.startsWith('data/tables/')).map(name=>name.split('/')[2]);
      expect(new Set(tables).size).toBe(2);
      for(const id of new Set(tables)){
        expect(removed.filter(name=>name.startsWith('data/tables/'+id+'/')).sort()).toEqual(
          ['content.json','data.csv','data.dt'].map(name=>'data/tables/'+id+'/'+name).sort());
      }
      expect(names(output).filter(name=>!input.file(name))).toEqual([]);
      for(const name of names(output)){
        const beforeBytes=await input.file(name).async('nodebuffer'),afterBytes=await output.file(name).async('nodebuffer');
        if(name==='data/tables/'+owner.tableId+'/data.csv') expect(afterBytes).not.toEqual(beforeBytes);
        else expect(afterBytes,name).toEqual(beforeBytes);
      }
    }
    let secondCopy=null,secondFit=null;
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const context=await browser.newContext({baseURL});
    try{
      const reopened=await context.newPage();
      await reopened.setViewportSize({width:1920,height:1080});
      await installLocalCdnOverrides(reopened);await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'scatter'});
      await waitForDocumentOpenComplete(reopened);
      expect(await ready(reopened)).toEqual(after);
      const again=await preflight(reopened);
      expect(again.status,JSON.stringify(again.result)).toBe(checked.status);
      expect(again.hash).toEqual(checked.hash);
      const imported=await context.newPage();await load(imported,copy);
      const restored=await ready(imported);
      expect(restored.raw).toEqual(after.raw);expect(restored.unit).toBe(after.unit);
      for(const key of ['slope','intercept','r2'])expect(restored.fit[key]).toBeCloseTo(after.fit[key],8);
      if(spec.format==='prism'){
        await imported.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(2,3,44,'edit'));
        await expect.poll(async()=> (await snapshot(imported)).fit?.intercept,{timeout:35000})
          .not.toBeCloseTo(after.fit.intercept,8);
        const second=await ready(imported);
        expect(second.raw).toEqual([[1,spec.edited??32,28],[2,35,44],[3,51,61]]);
        expect(second.unit).toBe(spec.unit);
        const next=await preflight(imported);
        expect(next.status,JSON.stringify(next.result)).toBe('ready');
        expect(next.patches.filter(p=>p.kind.startsWith('analysis-'))).toEqual([]);
        expect(next.patches).toContainEqual({kind:'table-data',name:'data/tables/'+owner.tableId+'/data.csv'});
        const bytes=await fs.readFile(copy);
        await installPrismCopyProbe(imported,'replicateOlsSecond',bytes.toString('base64'),path.basename(copy));
        await imported.locator('#scatterPage').getByRole('tab',{name:'General',exact:true}).click();
        await imported.locator('#scatterPage').getByRole('button',{name:'Save changes',exact:true}).click();
        secondCopy=testInfo.outputPath('replicate-ols-second-copy.prism');
        await fs.writeFile(secondCopy,await exportPrismCopy(imported,'replicateOlsSecond'));
        secondFit=second.fit;
        const firstZip=await JSZip.loadAsync(bytes),secondZip=await JSZip.loadAsync(await fs.readFile(secondCopy));
        const names=z=>Object.keys(z.files).filter(name=>!z.files[name].dir).sort();
        expect(names(secondZip)).toEqual(names(firstZip));
        for(const name of names(firstZip)){
          const a=await firstZip.file(name).async('nodebuffer'),b=await secondZip.file(name).async('nodebuffer');
          if(name==='data/tables/'+owner.tableId+'/data.csv') expect(b).not.toEqual(a);
          else expect(b,name).toEqual(a);
        }
        // Partial cache storage does not equal a fully invalidated cache.
        const partial=await JSZip.loadAsync(original);
        const removed=names(partial).filter(name=>!firstZip.file(name));
        const missing=removed.find(name=>name.startsWith('data/tables/')&&name.endsWith('/data.dt'));
        expect(missing).toBeTruthy();partial.remove(missing);
        const partialFile=testInfo.outputPath('replicate-ols-partial-cache.prism');
        await fs.writeFile(partialFile,await partial.generateAsync({type:'nodebuffer'}));
        const negative=await context.newPage();await load(negative,partialFile);
        await ready(negative);
        await negative.evaluate(value=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(1,2,value,'edit'),spec.edited??32);
        await expect.poll(async()=> (await snapshot(negative)).raw[0][1]).toBe(spec.edited??32);
        const rejected=await preflight(negative);
        expect(rejected.status,JSON.stringify(rejected.result)).toBe('blocked');
        expect(rejected.result.changes).toContainEqual(expect.objectContaining({
          reason:'native-analysis-dependency-stale',impactedAnalyses:before.analysisIds
        }));
      }
    }finally{await context.close();}
    expect(await fs.readFile(file)).toEqual(original);
    await fs.writeFile(testInfo.outputPath('replicate-receipt.json'),JSON.stringify({
      format:spec.format,copy,unit:spec.unit,before:before.fit,after:after.fit,raw:after.raw,secondCopy,secondFit,profile:spec.key||spec.format
    },null,2));
  });
}

// Authentic native single-Y witnesses independently qualified on desktop.
const singleOlsCases=process.env.GRAPHITIX_OLS_SINGLE_Y_WITNESSES
  ? JSON.parse(require('node:fs').readFileSync(process.env.GRAPHITIX_OLS_SINGLE_Y_WITNESSES,'utf8')) : [];
for(const witness of singleOlsCases){
  test('ordinary native single-Y OLS source transaction: '+path.basename(witness.source)+' '+witness.graph,async({page,browser,baseURL},testInfo)=>{
    test.setTimeout(180000);
    const original=await fs.readFile(witness.source);
    const input=await JSZip.loadAsync(original,{checkCRC32:true});
    await load(page,witness.source);
    const owner=(await owners(page)).find(t=>t.graphId===witness.graph&&t.type==='scatter'&&t.proof);
    expect(owner).toBeTruthy();
    const snapshot=async(p)=>{
      const selected=(await owners(p)).find(t=>t.graphId===witness.graph);
      expect(selected).toBeTruthy();await activate(p,selected);
      return p.evaluate(()=>{
        const t=Main.session.getActiveTab(),c=t.payload.config,b=t.prismBinding;
        const s=c.stats?.precomputedStats;
        const fit=s?.regression||s?.groupedSeriesStats?.[0]?.stats?.regression;
        return {source:Main.session.linkedDatasetStore.snapshot(t.datasetId).data,
          data:t.payload.data,analysisIds:c.prismAnalysisBridges?.map(a=>a.analysisId),tableId:b.tableId,
          fit:fit?.summary?{n:fit.metrics.sampleSize,slope:fit.summary.slope,intercept:fit.summary.intercept,r2:fit.metrics.r2}:null};
      });
    };
    const close=(a,b)=>a&&Object.keys(b).every(k=>Math.abs(a[k]-b[k])<=1e-8*Math.max(1,Math.abs(b[k])));
    const ready=async(p,expected)=>{
      await expect.poll(async()=>!!close((await snapshot(p)).fit,expected),{timeout:35000}).toBe(true);
      return snapshot(p);
    };
    const before=await ready(page,witness.before);
    expect(before.analysisIds).toHaveLength(1);
    const aid=before.analysisIds[0],member='data/tables/'+before.tableId+'/data.csv';
    const raw=(await input.file(member).async('string')).trimEnd().split(/\r?\n/).map(row=>row.split(','));
    expect(raw.every(row=>row.length===3)).toBe(true);
    expect(raw.length).toBe(witness.before.n);
    expect(String(before.data[witness.row+1][0])).toBe(raw[witness.row][0]);
    expect(Number(before.data[witness.row+1][2])).toBeCloseTo(Number(raw[witness.row][2]),8);
    for(const [col,value] of [[1,Number(raw[witness.row][1])*1.01+0.001],[0,'123456789']]){
      await page.evaluate(({row,col,value})=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(row+1,col,value,'edit'),{row:witness.row,col,value});
      await expect.poll(async()=>String((await snapshot(page)).data[witness.row+1][col])).toBe(String(value));
      const rejected=await preflight(page);
      expect(rejected.status,JSON.stringify(rejected.result)).toBe('blocked');
      expect(rejected.result.changes).toContainEqual(expect.objectContaining({
        reason:'native-analysis-dependency-stale',impactedAnalyses:before.analysisIds
      }));
      await page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).undo());
      await expect.poll(async()=> (await snapshot(page)).source).toEqual(before.source);
    }
    await ready(page,witness.before);
    await page.evaluate(({row,newY})=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(row+1,2,newY,'edit'),witness);
    const after=await ready(page,witness.after);
    expect(after.analysisIds).toEqual(before.analysisIds);
    const checked=await preflight(page);
    expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
    expect(checked.plan.patchOperations.filter(op=>op.kind==='analysis-cache')).toEqual([
      expect.objectContaining({analysisId:aid,graphId:owner.graphId})]);
    const json=async name=>JSON.parse(await input.file(name).async('string'));
    const analysis=await json('analyses/'+aid+'/sheet.json');
    const removal=['analyses/'+aid+'/results.json'];
    for(const ref of analysis.resultSheets){
      const v=await json('analyses/'+aid+'/result_sheets/'+ref.uid+'.json');
      const t=await json('data/sheets/'+v.dataSheet+'/sheet.json');
      removal.push(...['content.json','data.csv','data.dt'].map(m=>'data/tables/'+t.table.uid+'/'+m));
    }
    expect(removal).toHaveLength(7);
    await installPrismCopyProbe(page,'singleOlsCopy',original.toString('base64'),path.basename(witness.source));
    const panel=page.locator('#scatterPage');
    await panel.getByRole('tab',{name:'General',exact:true}).click();
    await panel.getByRole('button',{name:'Save changes',exact:true}).click();
    const candidate=await exportPrismCopy(page,'singleOlsCopy');
    const copy=testInfo.outputPath('single-ols-copy.prism');await fs.writeFile(copy,candidate);
    const output=await JSZip.loadAsync(candidate,{checkCRC32:true});
    const names=z=>Object.keys(z.files).filter(name=>!z.files[name].dir).sort();
    expect(names(input).filter(n=>!output.file(n))).toEqual(removal.sort());
    expect(names(output).filter(n=>!input.file(n))).toEqual([]);
    raw[witness.row][2]=String(witness.newY);
    for(const n of names(output)){
      if(n===member){
        const values=(await output.file(n).async('string')).trimEnd().split(/\r?\n/).map(row=>row.split(','));
        expect(values.map(row=>[row[0],Number(row[1]),Number(row[2])])).toEqual(raw.map(row=>[row[0],Number(row[1]),Number(row[2])]));
      }else expect(await output.file(n).async('nodebuffer'),n).toEqual(await input.file(n).async('nodebuffer'));
    }
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const context=await browser.newContext({baseURL});
    try{
      const restored=await context.newPage();await installLocalCdnOverrides(restored);
      await restored.goto('/index.html');
      await openWorkspaceArchiveBuffer(restored,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'scatter'});
      await waitForDocumentOpenComplete(restored);
      const state=await ready(restored,witness.after);
      expect(state.source).toEqual(after.source);expect(state.analysisIds).toEqual(after.analysisIds);
      const again=await preflight(restored);
      expect(again.status,JSON.stringify(again.result)).toBe('ready');expect(again.hash).toEqual(checked.hash);
      const imported=await context.newPage();await load(imported,copy);
      const reread=await ready(imported,witness.after);
      expect(reread.source.map(row=>row.map(cell=>String(cell??'')))).toEqual(after.source.map(row=>row.map(cell=>String(cell??''))));expect(reread.analysisIds).toEqual(after.analysisIds);
    }finally{await context.close();}
    expect(await fs.readFile(witness.source)).toEqual(original);
    await fs.writeFile(testInfo.outputPath('single-ols-receipt.json'),JSON.stringify({...witness,copy},null,2));
  });
}

test('linked raw history republishes ordinary residual views after exact undo and redo',async({page})=>{
  test.skip(privateWitnessUnavailable('GRAPHITIX_OLS_SINGLE_Y_WITNESSES'),
    '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires independently qualified labelled OLS witnesses.');
  test.setTimeout(150000);
  expect(singleOlsCases.length).toBe(5);
  const witness=singleOlsCases[0];
  await load(page,witness.source);
  const owner=(await owners(page)).find(t=>t.graphId===witness.graph);
  expect(owner).toBeTruthy();await activate(page,owner);
  const snapshot=()=>page.evaluate(()=>{
    const t=Main.session.getActiveTab(),m=Shared.hot.getAttachedDataViewsManager(Shared.hot.getOwnedTable(t));
    const live=m.serialize(),payload=t.payload;
    const verified=Components.scatter.verifySavedRawRegressionViews(payload,t.uiState?.table);
    const raw=payload.dataViews.views.find(v=>v.id==='raw');
    const outputs=payload.dataViews.views.filter(v=>v.kind==='derived');
    return {source:Main.session.linkedDatasetStore.snapshot(t.datasetId).data,
      verified,revision:raw.revision,outputs:outputs.map(v=>({id:v.id,data:v.data,
        sourceDatasetRevision:v.sourceDatasetRevision,stale:v.sourceDataStale})),
      liveEqual:JSON.stringify(live.views)===JSON.stringify(payload.dataViews.views)};
  });
  const ready=async()=>{
    await expect.poll(async()=>{
      const v=await snapshot();
      return v.verified.length===2&&v.liveEqual&&v.outputs.length===2
        &&v.outputs.every(o=>!o.stale&&o.sourceDatasetRevision===v.revision);
    },{timeout:30000}).toBe(true);
    return snapshot();
  };
  const matrix=v=>v.outputs.map(({id,data})=>({id,data}));
  const baseline=await ready();
  expect((await preflight(page)).status).toBe('ready');
  const original=Number(owner.data[witness.row+1][1]),value=original*1.01+0.001;
  await page.evaluate(({row,value})=>Shared.hot.getOwnedTable(Main.session.getActiveTab())
    .setDataAtCell(row+1,1,value,'edit'),{row:witness.row,value});
  await expect.poll(()=>page.evaluate(row=>Number(Main.session.getActiveTab().payload.data[row+1][1]),witness.row)).toBeCloseTo(value,8);
  const changed=await ready();
  expect(matrix(changed)).not.toEqual(matrix(baseline));
  expect((await preflight(page)).status).toBe('blocked');
  await page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).undo());
  await expect.poll(async()=>(await snapshot()).source).toEqual(baseline.source);
  const undone=await ready();
  expect(matrix(undone)).toEqual(matrix(baseline));
  expect((await preflight(page)).status).toBe('ready');
  await page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).redo());
  await expect.poll(async()=>(await snapshot()).source).toEqual(changed.source);
  const redone=await ready();
  expect(matrix(redone)).toEqual(matrix(changed));
  expect((await preflight(page)).status).toBe('blocked');
});

test('native OLS four independent labelled sources in one atomic transaction',async({page,browser,baseURL},testInfo)=>{
  test.skip(privateWitnessUnavailable('GRAPHITIX_OLS_SINGLE_Y_WITNESSES'),
    '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires native labelled OLS witnesses');
  test.setTimeout(240000);
  const witnesses=singleOlsCases.filter(w=>path.basename(w.source)==='baseline.prism');
  expect(witnesses).toHaveLength(4);expect(new Set(witnesses.map(w=>w.source)).size).toBe(1);
  const file=witnesses[0].source,original=await fs.readFile(file),input=await JSZip.loadAsync(original,{checkCRC32:true});
  await load(page,file);
  const originalOwners=await owners(page);
  const dataMembers=new Map(),removal=[],baselines=new Map();
  const state=async(p,w)=>{
    const o=(await owners(p)).find(t=>t.graphId===w.graph&&t.type==='scatter'&&t.proof);
    expect(o).toBeTruthy();await activate(p,o);
    return p.evaluate(()=>{
      const t=Main.session.getActiveTab(),s=t.payload.config.stats?.precomputedStats;
      const fit=s?.regression||s?.groupedSeriesStats?.[0]?.stats?.regression;
      return {id:t.id,table:t.prismBinding.tableId,data:t.payload.data,source:Main.session.linkedDatasetStore.snapshot(t.datasetId).data,
        aids:t.payload.config.prismAnalysisBridges?.map(a=>a.analysisId),fit:fit?.summary?{n:fit.metrics.sampleSize,slope:fit.summary.slope,intercept:fit.summary.intercept,r2:fit.metrics.r2}:null};
    });
  };
  const ready=async(p,w,expected)=>{
    await expect.poll(async()=>{const f=(await state(p,w)).fit;return !!f&&Object.keys(expected).every(k=>Math.abs(f[k]-expected[k])<=1e-8*Math.max(1,Math.abs(expected[k])));},{timeout:35000}).toBe(true);
    return state(p,w);
  };
  const j=async n=>JSON.parse(await input.file(n).async('string'));
  for(const w of witnesses){
    const b=await ready(page,w,w.before);expect(b.aids).toHaveLength(1);baselines.set(w.graph,b);
    const aid=b.aids[0],member='data/tables/'+b.table+'/data.csv';
    expect(dataMembers.has(member)).toBe(false);dataMembers.set(member,w);
    const a=await j('analyses/'+aid+'/sheet.json');removal.push('analyses/'+aid+'/results.json');
    for(const ref of a.resultSheets){
      const v=await j('analyses/'+aid+'/result_sheets/'+ref.uid+'.json');
      const t=await j('data/sheets/'+v.dataSheet+'/sheet.json');
      removal.push(...['content.json','data.csv','data.dt'].map(m=>'data/tables/'+t.table.uid+'/'+m));
    }
  }
  expect(removal).toHaveLength(28);expect(new Set(removal).size).toBe(28);
  const saved=new Map();
  for(const w of witnesses){
    const b=await ready(page,w,w.before);
    expect(b.source).toEqual(baselines.get(w.graph).source);
    await page.evaluate(({row,newY})=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(row+1,2,newY,'edit'),w);
    saved.set(w.graph,await ready(page,w,w.after));
    for(const peer of witnesses.filter(x=>x.graph!==w.graph)){
      const current=(await owners(page)).find(t=>t.graphId===peer.graph);
      const expected=(saved.get(peer.graph)||baselines.get(peer.graph)).data;
      const entered=matrix=>matrix.flatMap((row,r)=>row.flatMap((value,c)=>
        value===null||value===undefined||value===''?[]:[[r,c,value]]));
      expect(entered(current.data)).toEqual(entered(expected));
      const peerSource=await page.evaluate(id=>Main.session.linkedDatasetStore.snapshot(id).data,current.datasetId);
      expect(peerSource).toEqual((saved.get(peer.graph)||baselines.get(peer.graph)).source);

    }
  }
  const checked=await preflight(page);expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
  expect(checked.plan.patchOperations.filter(op=>op.kind==='analysis-cache')).toHaveLength(4);
  await installPrismCopyProbe(page,'multiOls',original.toString('base64'),path.basename(file));
  await page.locator('#scatterPage').getByRole('tab',{name:'General',exact:true}).click();
  await page.locator('#scatterPage').getByRole('button',{name:'Save changes',exact:true}).click();
  const bytes=await exportPrismCopy(page,'multiOls'),copy=testInfo.outputPath('four-source-copy.prism');
  await fs.writeFile(copy,bytes);
  const output=await JSZip.loadAsync(bytes,{checkCRC32:true}),names=z=>Object.keys(z.files).filter(n=>!z.files[n].dir).sort();
  expect(names(input).filter(n=>!output.file(n))).toEqual(removal.sort());
  expect(names(output).filter(n=>!input.file(n))).toEqual([]);
  for(const n of names(output)){
    if(dataMembers.has(n)){
      const w=dataMembers.get(n),rows=(await input.file(n).async('string')).trimEnd().split(/\r?\n/).map(x=>x.split(','));
      rows[w.row][2]=String(w.newY);
      const next=(await output.file(n).async('string')).trimEnd().split(/\r?\n/).map(x=>x.split(','));
      const normalize=x=>x.map(r=>[r[0],Number(r[1]),Number(r[2])]);
      expect(normalize(next)).toEqual(normalize(rows));
    }else expect(await output.file(n).async('nodebuffer'),n).toEqual(await input.file(n).async('nodebuffer'));
  }
  const context=await browser.newContext({baseURL});
  try{
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const restored=await context.newPage();await installLocalCdnOverrides(restored);await restored.goto('/index.html');
    await openWorkspaceArchiveBuffer(restored,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'scatter'});
    await waitForDocumentOpenComplete(restored);
    for(const w of witnesses)expect((await ready(restored,w,w.after)).source).toEqual(saved.get(w.graph).source);
    const again=await preflight(restored);
    expect(again.status,JSON.stringify(again.result)).toBe('ready');expect(again.hash).toEqual(checked.hash);
    const imported=await context.newPage();await load(imported,copy);
    for(const w of witnesses){
      const actual=await ready(imported,w,w.after),text=m=>m.map(row=>row.map(cell=>String(cell??'')));
      expect(text(actual.source)).toEqual(text(saved.get(w.graph).source));
    }
    expect((await owners(imported)).map(o=>o.graphId).sort()).toEqual(originalOwners.map(o=>o.graphId).sort());
  }finally{await context.close();}
  expect(await fs.readFile(file)).toEqual(original);
  await fs.writeFile(testInfo.outputPath('multi-receipt.json'),JSON.stringify({file,copy,witnesses},null,2));
});

test('native Column disconnected mean SD points render in both orientations',async({page})=>{
  const key='GRAPHITIX_PRISM_COLUMN_POINT_FIXTURE';
  test.skip(privateWitnessUnavailable(key),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires native Column point witness');
  test.setTimeout(150000);
  await load(page,process.env[key]);
  for(const [id,flipAxes] of [['EB986608-6FE6-4E16-BEDE-B86129444A5D',false],['E0B5D430-B4DB-439E-898F-9C5F60E755F5',true]]){
    const owner=(await owners(page)).find(item=>item.graphId===id);
    expect(owner).toBeTruthy();
    await activate(page,owner);
    const result=await page.evaluate(()=>{
      const config=Main.session.getActiveTab().payload.config,root=document.querySelector('#boxPage');
      const groups=[...root.querySelectorAll('g[data-summary="mean-sd"][data-trace]')];
      return {graphType:config.graphType,flipAxes:config.flipAxes,pointPlot:config.pointPlot,
        marks:groups.map(g=>({symbols:g.querySelectorAll('[data-box-summary-symbol="1"]').length,intervals:g.querySelectorAll('[data-summary-line="1"]').length})),
        observations:root.querySelectorAll('[data-export-layer="box-points"] :is(circle,rect,path):not([data-point-proxy="1"])').length};
    });
    expect(result.graphType).toBe('point');
    expect(result.flipAxes).toBe(flipAxes);
    expect(result.pointPlot).toEqual({summary:'mean-sd',center:'symbol',observations:false,errorMode:'both'});
    expect(result.marks.length).toBeGreaterThan(0);
    for(const mark of result.marks){expect(mark.symbols).toBe(1);expect(mark.intervals).toBeGreaterThanOrEqual(1);}
    expect(result.observations).toBe(0);
  }
});

test('native Histogram publishes its editable source and render without import timeout',async({page},testInfo)=>{
  const key='GRAPHITIX_PRISM_FREQUENCY_SOURCE_FIXTURE';
  test.skip(privateWitnessUnavailable(key),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires native frequency source witness');
  test.setTimeout(120000);
  const file=process.env[key],original=await fs.readFile(file);
  await load(page,file);
  const source=(await owners(page)).find(t=>t.graphId==='9AD3A56D-AD19-4036-982C-5840E4D6A808');
  expect(source?.type).toBe('hist');
  await activate(page,source);
  await expect(page.locator('#histPage [data-hist-bar="1"]').first()).toBeVisible();
  expect(await page.evaluate(()=>Components.hist.isIdleForSnapshot({tabId:Main.session.getActiveTab().id}))).toBe(true);
  expect(await page.evaluate(()=>Components.hist.isIdleForSnapshot({tabId:'nonexistent-hist-owner'}))).toBe(false);
  const before=await page.evaluate(()=>{
    const tab=Main.session.getActiveTab();
    const ids=Shared.histFrequencyModel.verifySavedRawFrequencyViews(tab.payload,tab.uiState?.table);
    return {ids,hash:tab.prismBinding.savebackProof?.verifiedPrimaryViewDefinitionHash,
      data:tab.payload.dataViews.views.find(view=>view.computationKey==='hist:frequency-table')?.data};
  });
  expect(before.ids).toHaveLength(1);
  expect(before.hash).toMatch(/^[a-f0-9]{64}$/);
  // Import must establish the final owner title before capturing native proof.
  // Neither source publication nor the import completion may rename it afterwards.
  const baselineChanges=await page.evaluate(async()=>{
    const t=Main.session.getActiveTab();
    const diff=await Shared.prismDocument.compareSavebackProof(t.prismBinding.savebackProof,
      t.payload,t.layoutState,{title:t.title,type:t.type,uiState:t.uiState});
    return diff.changedPaths;
  });
  expect(baselineChanges).not.toContain('/metadata/title');
  const old=Number(source.data[1][0]);
  const value=process.env.GRAPHITIX_PRISM_FREQUENCY_SOURCE_EDIT_VALUE==null
    ? old+10 : Number(process.env.GRAPHITIX_PRISM_FREQUENCY_SOURCE_EDIT_VALUE);
  expect(Number.isFinite(value)).toBe(true);
  // AG Grid indexes unpinned body rows independently of the logical
  // source matrix. The header occupies a pinned row in this editor.
  const bodyRow=await page.evaluate(()=>1-Number(Shared.hot.getOwnedTable(Main.session.getActiveTab()).getSettings().fixedRowsTop||0));
  expect(bodyRow).toBeGreaterThanOrEqual(0);
  const cell=page.locator('#histHot .ag-center-cols-container .ag-row[row-index="'+bodyRow+'"] .ag-cell[col-id="c0"]');
  await expect(cell).toHaveText(String(old));
  await cell.dblclick();
  await expect(cell).toHaveClass(/ag-cell-inline-editing/);
  const editor=cell.locator('input');
  await editor.fill(String(value));
  await editor.press('Enter');
  await expect.poll(()=>page.evaluate(()=>Number(Main.session.getActiveTab().payload.data[1][0]))).toBe(value);
  await activate(page,source);
  expect(await page.evaluate(()=>Components.hist.isIdleForSnapshot({tabId:Main.session.getActiveTab().id}))).toBe(true);
  const state=await page.evaluate(()=>{
    const tab=Main.session.getActiveTab(),dataset=Main.session.linkedDatasetStore.get(tab.datasetId);
    const binding=tab.prismBinding;
    return {cell:Number(dataset.cells[1][0]),computed:!!tab.dataBindings[0].computed,source:binding.tableId,
      relation:binding.derivedFrequency,graphDatasetIds:binding.graphDatasetIds,datasetIds:binding.datasetIds,
      role:Shared.prismDocument.nativeSourceRole(binding,tab.dataBindings[0])};
  });
  expect(state).toMatchObject({cell:value,computed:false,source:source.tableId,role:'dependent-raw'});
  expect(state.relation).toEqual({analysisId:expect.any(String),graphId:source.graphId,
    sourceDatasetIds:state.datasetIds,resultDatasetId:state.graphDatasetIds[0]});
  expect(state.relation.resultDatasetId).not.toBe(state.datasetIds[0]);
  // A settled graph is not proof that the periodic owner-payload capture
  // has completed. Await the actual independently verified saved result.
  await expect.poll(()=>page.evaluate(()=>{
    const tab=Main.session.getActiveTab();
    return Shared.histFrequencyModel.verifySavedRawFrequencyViews(tab.payload,tab.uiState?.table).length;
  }),{timeout:10000}).toBe(1);
  const after=await page.evaluate(async()=>{
    const tab=Main.session.getActiveTab(),verify=Shared.histFrequencyModel.verifySavedRawFrequencyViews;
    const payload=tab.payload,ui=tab.uiState?.table;
    const ids=verify(payload,ui);
    const view=payload.dataViews.views.find(item=>item.computationKey==='hist:frequency-table');
    const proof=await Shared.prismDocument.createSavebackProof(payload,tab.layoutState,{title:tab.title,type:tab.type,uiState:tab.uiState});
    const rejected=[];
    for(const kind of ['matrix','summary','revision','bounds','recipe']){
      const altered=JSON.parse(JSON.stringify(payload)),result=altered.dataViews.views.find(item=>item.computationKey==='hist:frequency-table');
      if(kind==='matrix') result.data[1][1]+=100;
      if(kind==='summary') result.summary.bins+=1;
      if(kind==='revision') result.sourceDatasetRevision-=1;
      if(kind==='bounds') altered.config.axisLimits.xMin=100000;
      if(kind==='recipe') result.transformSpec.tabulateMode=result.transformSpec.tabulateMode==='percent'?'fraction':'percent';
      rejected.push(verify(altered,ui).length===0);
    }
    return {ids,hash:proof.verifiedPrimaryViewDefinitionHash,data:view.data,rejected};
  });
  expect(after.ids).toEqual(before.ids);
  expect(after.hash).toEqual(before.hash);
  // A within-bin observation edit can leave the frequency counts unchanged.
  // The independent output/revision proof and the native reference still
  // verify that the edited source, not a stale result, owns the table.
  expect(after.rejected).toEqual([true,true,true,true,true]);
  const referenceFile=process.env.GRAPHITIX_PRISM_FREQUENCY_REFERENCE_FIXTURE;
  if(referenceFile){
    const reference=await JSZip.loadAsync(await fs.readFile(referenceFile),{checkCRC32:true});
    const readRef=async name=>JSON.parse(await reference.file(name).async('string'));
    const analysis=await readRef('analyses/'+state.relation.analysisId+'/sheet.json');
    const frequency=analysis.resultSheets.find(view=>view.title==='Frequency distribution');
    expect(frequency).toBeTruthy();
    const view=await readRef('analyses/'+state.relation.analysisId+'/result_sheets/'+frequency.uid+'.json');
    const sheet=await readRef('data/sheets/'+view.dataSheet+'/sheet.json');
    const csv=await reference.file('data/tables/'+sheet.table.uid+'/data.csv').async('string');
    const expected=csv.trim().split(/\r?\n/).map(row=>row.split(',').slice(1).map(Number));
    const actual=after.data.slice(1).map(row=>row.map(Number));
    expect(actual).toHaveLength(expected.length);
    actual.forEach((row,i)=>{
      expect(row[0]).toBe(expected[i][0]);
      expect(row[1]).toBeCloseTo(expected[i][1],12);
    });
  }
  const nativePlan=await preflight(page);
  expect(nativePlan.status,JSON.stringify(nativePlan.result)).toBe('ready');
  expect(nativePlan.patches.filter(item=>item.kind==='analysis-result-invalidation')).toHaveLength(1);
  expect(nativePlan.patches.filter(item=>item.kind==='analysis-materialized-invalidation')).toHaveLength(6);
  expect(nativePlan.patches.some(item=>item.name==='data/tables/'+source.tableId+'/data.csv')).toBe(true);
  expect(nativePlan.patches.some(item=>item.kind==='graph')).toBe(false);
  // Exercise the real copy dialog and independently enumerate native cache
  // ownership from the retained document, not the planner's own patch list.
  await installPrismCopyProbe(page,'frequencyCopy',original.toString('base64'),path.basename(file));
  const panel=page.locator('#histPage');
  await panel.getByRole('tab',{name:'General',exact:true}).click();
  await panel.getByRole('button',{name:'Save changes',exact:true}).click();
  const candidate=await exportPrismCopy(page,'frequencyCopy');
  const a=await JSZip.loadAsync(original,{checkCRC32:true}),b=await JSZip.loadAsync(candidate,{checkCRC32:true});
  const read=async(name)=>JSON.parse(await a.file(name).async('string'));
  const document=await read('document.json');
  expect(document.sheets.analyses).toEqual([state.relation.analysisId]);
  const prefix='analyses/'+state.relation.analysisId+'/';
  const analysis=await read(prefix+'sheet.json');
  expect(analysis.resultSheets).toHaveLength(2);
  const removed=[prefix+'results.json'];
  for(const ref of analysis.resultSheets){
    const view=await read(prefix+'result_sheets/'+ref.uid+'.json');
    const sheet=await read('data/sheets/'+view.dataSheet+'/sheet.json');
    for(const member of ['content.json','data.csv','data.dt']) removed.push('data/tables/'+sheet.table.uid+'/'+member);
  }
  expect(removed).toHaveLength(7);
  const members=zip=>Object.keys(zip.files).filter(name=>!zip.files[name].dir).sort();
  expect(members(b)).toEqual(members(a).filter(name=>!removed.includes(name)));
  const changed=[];
  for(const name of members(b)){
    if(!(await b.file(name).async('nodebuffer')).equals(await a.file(name).async('nodebuffer'))) changed.push(name);
  }
  const csv='data/tables/'+source.tableId+'/data.csv';
  expect(changed).toEqual([csv]);
  const rows=async zip=>(await zip.file(csv).async('string')).trim().split(/\r?\n/);
  const beforeRows=await rows(a),afterRows=await rows(b);
  expect(Number(beforeRows[0])).toBe(old);
  expect(Number(afterRows[0])).toBe(value);
  expect(afterRows.slice(1)).toEqual(beforeRows.slice(1));
  expect(await fs.readFile(file)).toEqual(original);
  const out=process.env.GRAPHITIX_PRISM_FREQUENCY_MOUNTED_OUTPUT||testInfo.outputPath('frequency-copy');
  await fs.mkdir(out,{recursive:true});
  await fs.writeFile(path.join(out,'mounted.prism'),candidate);
  await fs.writeFile(path.join(out,'mounted-frequency.json'),JSON.stringify({
    graphId:source.graphId,analysisId:state.relation.analysisId,tableId:source.tableId,old,value,data:after.data,removed
  }));
});


test('native Histogram shorter X retains every category without data edits',async({page})=>{
  const key='GRAPHITIX_PRISM_FREQUENCY_SOURCE_FIXTURE';
  test.skip(privateWitnessUnavailable(key),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires native frequency source witness');
  const file=process.env[key],original=await fs.readFile(file);
  await load(page,file);
  const source=(await owners(page)).find(t=>t.graphId==='9AD3A56D-AD19-4036-982C-5840E4D6A808');
  await activate(page,source);
  const panel=page.locator('#histPage');
  const lengths=()=>panel.locator('#histPlot svg[data-cartesian-axis-length-x]').evaluate(svg=>
    [Number(svg.dataset.cartesianAxisLengthX),Number(svg.dataset.cartesianAxisLengthY)]);
  const before=await lengths();
  const grip=panel.locator('#histGraphPanel .svgbox .resizer-corner');
  await grip.hover();
  const box=await grip.boundingBox();
  await page.mouse.down();
  await page.mouse.move(box.x+box.width/2-70,box.y+box.height/2+46,{steps:10});
  await page.mouse.up();
  await expect.poll(async()=> (await lengths())[0]<before[0]).toBe(true);
  const resized=await lengths();
  const alone=await preflight(page);
  expect(alone.status).toBe('ready');
  expect(alone.patches.some(p=>p.kind==='graph')).toBe(true);
  await installPrismCopyProbe(page,'shortCopy',original.toString('base64'),path.basename(file));
  await panel.getByRole('button',{name:'Save changes',exact:true}).click();
  const candidate=await exportPrismCopy(page,'shortCopy');
  const zip=await JSZip.loadAsync(candidate);
  const reader=require('../../js/shared/prismBinary');
  const graph=reader.parseOuter(await zip.file('graphs/'+source.graphId+'/data.bin').async('uint8array'));
  const units=Math.round(resized[0]*600/96);
  expect(reader.extractAxisGeometry(graph).x.storedUnits).toBe(units);
  const doc=JSON.parse(await zip.file('document.json').async('string'));
  expect(zip.file('analyses/'+doc.sheets.analyses[0]+'/results.json')).toBeNull();
  const csv='data/tables/'+source.tableId+'/data.csv';
  expect(await zip.file(csv).async('string')).toEqual(await (await JSZip.loadAsync(original)).file(csv).async('string'));
  const out=process.env.GRAPHITIX_PRISM_FREQUENCY_MOUNTED_OUTPUT;
  if(out) await fs.writeFile(path.join(out,'short.prism'),candidate);
});

test('native Histogram corner resize and linked observation save together',async({page},testInfo)=>{
  const key='GRAPHITIX_PRISM_FREQUENCY_SOURCE_FIXTURE';
  test.skip(privateWitnessUnavailable(key),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires native frequency source witness');
  const file=process.env[key],original=await fs.readFile(file);
  await load(page,file);
  const source=(await owners(page)).find(t=>t.graphId==='9AD3A56D-AD19-4036-982C-5840E4D6A808');
  await activate(page,source);
  const panel=page.locator('#histPage');
  const lengths=()=>panel.locator('#histPlot svg[data-cartesian-axis-length-x]').evaluate(svg=>
    [Number(svg.dataset.cartesianAxisLengthX),Number(svg.dataset.cartesianAxisLengthY)]);
  const before=await lengths();
  const grip=panel.locator('#histGraphPanel .svgbox .resizer-corner');
  await grip.hover();
  const box=await grip.boundingBox();
  await page.mouse.down();
  await page.mouse.move(box.x+box.width/2+68,box.y+box.height/2+46,{steps:10});
  await page.mouse.up();
  await expect.poll(async()=> (await lengths()).every((v,i)=>v>before[i])).toBe(true);
  const resized=await lengths();
  const alone=await preflight(page);
  expect(alone.status).toBe('ready');
  expect(alone.patches.some(p=>p.kind==='graph')).toBe(true);
  const cell=panel.locator('#histHot .ag-center-cols-container .ag-row[row-index="5"] .ag-cell[col-id="c0"]');
  await expect(cell).toHaveText('17');
  await cell.dblclick();
  await cell.locator('input').fill('30');
  await cell.locator('input').press('Enter');
  await expect.poll(()=>page.evaluate(()=>Number(Main.session.getActiveTab().payload.data[6][0]))).toBe(30);
  const combined=await preflight(page);
  expect(combined.status).toBe('ready');
  expect(await lengths()).toEqual(resized);
  const out=process.env.GRAPHITIX_PRISM_FREQUENCY_MOUNTED_OUTPUT;
  if(out){
    await page.evaluate(()=>{window.showSaveFilePicker=undefined;});
    const controls=panel.locator('#histExportControls');
    await controls.getByRole('button',{name:'Download',exact:true}).click();
    const download=page.waitForEvent('download');
    await controls.getByRole('menuitem',{name:'PNG',exact:true}).click();
    await (await download).saveAs(path.join(out,'edited.png'));
  }
  await installPrismCopyProbe(page,'frequencyResize',original.toString('base64'),path.basename(file));
  await panel.getByRole('tab',{name:'General',exact:true}).click();
  await panel.getByRole('button',{name:'Save changes',exact:true}).click();
  const candidate=await exportPrismCopy(page,'frequencyResize');
  const zip=await JSZip.loadAsync(candidate,{checkCRC32:true});
  const csv=await zip.file('data/tables/'+source.tableId+'/data.csv').async('string');
  expect(Number(csv.split(/\r?\n/)[5])).toBe(30);
  const reader=require('../../js/shared/prismBinary');
  const bytes=await zip.file('graphs/'+source.graphId+'/data.bin').async('uint8array');
  const geometry=reader.extractAxisGeometry(reader.parseOuter(bytes));
  expect([geometry.x.storedUnits,geometry.y.storedUnits]).toEqual(resized.map(px=>Math.round(px*600/96)));
  expect(geometry.secondaryY.storedUnits).toBe(geometry.y.storedUnits);
  const other='graphs/879EC059-EB7A-4DEA-9664-9A5C5B48B202/data.bin';
  expect(await zip.file(other).async('nodebuffer')).toEqual(await (await JSZip.loadAsync(original)).file(other).async('nodebuffer'));
  const copy=out ? path.join(out,'resize.prism') : testInfo.outputPath('resize.prism');
  await fs.writeFile(copy,candidate);
  const ticks=()=>panel.locator('#histSvg text').allTextContents();
  expect((await ticks()).slice(-8,-4)).toEqual(['0','5','10','15']);
  const fresh=await page.context().newPage();
  await load(fresh,copy);
  const restored=(await owners(fresh)).find(t=>t.graphId===source.graphId);
  expect(Number(restored.data[6][0])).toBe(30);
  await activate(fresh,restored);
  const svg=fresh.locator('#histSvg');
  expect(await svg.locator('text').allTextContents()).toEqual(await ticks());
  expect(await svg.evaluate(s=>[Number(s.dataset.cartesianAxisLengthX),Number(s.dataset.cartesianAxisLengthY)]))
    .toEqual([geometry.x.cssPixelsAt96Dpi,geometry.y.cssPixelsAt96Dpi]);
  await fresh.close();
});

// D-01: clearing the final occupied observation is not row deletion.
// This witness retains the original physical extent, recipe and graph IDs.
for(const terminal of [true,false]){
  test('native Histogram fixed-shape '+(terminal?'terminal clear':'interior clear refusal'),async({page,browser,baseURL},testInfo)=>{
    const key='GRAPHITIX_PRISM_FREQUENCY_SOURCE_FIXTURE',refKey='GRAPHITIX_PRISM_FREQUENCY_TERMINAL_CLEAR_REFERENCE';
    test.skip(privateWitnessUnavailable(key,refKey),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires native terminal-clear reference');
    test.setTimeout(120000);
    const file=process.env[key],original=await fs.readFile(file);
    const a=await JSZip.loadAsync(original,{checkCRC32:true});
    const reference=await JSZip.loadAsync(await fs.readFile(process.env[refKey]),{checkCRC32:true});
    const read=async(z,n)=>JSON.parse(await z.file(n).async('string'));
    const document=await read(a,'document.json'),aid=document.sheets.analyses[0],prefix='analyses/'+aid+'/';
    const analysis=await read(a,prefix+'sheet.json');
    const sourceSheet=await read(a,'data/sheets/'+analysis.inputSheets[0].uid+'/sheet.json');
    const table=sourceSheet.table,csv='data/tables/'+table.uid+'/data.csv',dataset='data/sets/'+table.dataSets[0]+'.json';
    const initialRows=(await a.file(csv).async('string')).trimEnd().split(/\r?\n/);
    expect(initialRows).toHaveLength(50);
    const row=terminal?50:2;
    await load(page,file);
    const source=(await owners(page)).find(t=>t.graphId==='9AD3A56D-AD19-4036-982C-5840E4D6A808');
    expect(source?.type).toBe('hist');await activate(page,source);
    const bodyRow=await page.evaluate(row=>row-Number(Shared.hot.getOwnedTable(Main.session.getActiveTab()).getSettings().fixedRowsTop||0),row);
    // Scroll the actual grid to its virtualized body row before editing.
    await page.evaluate(bodyRow=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).gridApi.ensureIndexVisible(bodyRow),bodyRow);
    const cell=page.locator('#histHot .ag-center-cols-container .ag-row[row-index="'+bodyRow+'"] .ag-cell[col-id="c0"]');
    await expect(cell).toHaveText(initialRows[row-1]);
    await cell.dblclick();await expect(cell).toHaveClass(/ag-cell-inline-editing/);
    const editor=cell.locator('input');await editor.fill('');await editor.press('Enter');
    await expect.poll(()=>page.evaluate(row=>{
      const t=Main.session.getActiveTab(),d=Main.session.linkedDatasetStore.get(t.datasetId);
      return [String(t.payload.data[row]?.[0]??''),String(d.cells[row]?.[0]??'')];
    },row)).toEqual(['','']);
    await activate(page,source);
    await expect.poll(()=>page.evaluate(()=>{
      const t=Main.session.getActiveTab();return Shared.histFrequencyModel.verifySavedRawFrequencyViews(t.payload,t.uiState?.table).length;
    }),{timeout:10000}).toBe(1);
    const checked=await preflight(page);
    if(!terminal){
      expect(checked.status).not.toBe('ready');expect(checked.patches??[]).toEqual([]);return;
    }
    expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
    const removed=[prefix+'results.json'];
    for(const ref of analysis.resultSheets){
      const view=await read(a,prefix+'result_sheets/'+ref.uid+'.json');
      const ds=await read(a,'data/sheets/'+view.dataSheet+'/sheet.json');
      for(const member of ['content.json','data.csv','data.dt']) removed.push('data/tables/'+ds.table.uid+'/'+member);
      if(ref.title==='Frequency distribution'){
        const nativeView=await read(reference,prefix+'result_sheets/'+ref.uid+'.json');
        const nativeTable=(await read(reference,'data/sheets/'+nativeView.dataSheet+'/sheet.json')).table;
        const expected=(await reference.file('data/tables/'+nativeTable.uid+'/data.csv').async('string')).trim().split(/\r?\n/).map(row=>row.split(',').slice(1).map(Number));
        const actual=await page.evaluate(()=>Main.session.getActiveTab().payload.dataViews.views.find(v=>v.computationKey==='hist:frequency-table').data.slice(1).map(row=>row.map(Number)));
        expect(actual).toEqual(expected);
      }
    }
    expect(checked.patches.map(p=>p.name).sort()).toEqual([...removed,csv,dataset].sort());
    await installPrismCopyProbe(page,'frequencyTerminalClear',original.toString('base64'),path.basename(file));
    const panel=page.locator('#histPage');await panel.getByRole('tab',{name:'General',exact:true}).click();
    await panel.getByRole('button',{name:'Save changes',exact:true}).click();
    const candidate=await exportPrismCopy(page,'frequencyTerminalClear');
    const b=await JSZip.loadAsync(candidate,{checkCRC32:true});
    const members=z=>Object.keys(z.files).filter(n=>!z.files[n].dir).sort();
    expect(members(b)).toEqual(members(a).filter(n=>!removed.includes(n)));
    for(const n of members(b).filter(n=>n!==csv&&n!==dataset)){
      expect((await b.file(n).async('nodebuffer')).equals(await a.file(n).async('nodebuffer')),n).toBe(true);
    }
    expect(await read(b,dataset)).toEqual(await read(reference,dataset));
    const changed=await b.file(csv).async('string');
    // Keep the terminal blank physical record, including an unterminated
    // quoted empty record. Do not trim the CSV before counting rows.
    const decoded=await page.evaluate(text=>Shared.prismSourceModel.parseNativeCsvRows(text),changed);
    expect(decoded).toEqual([...initialRows.slice(0,-1).map(value=>[value]),['']]);
    const out=process.env.GRAPHITIX_PRISM_FREQUENCY_MOUNTED_OUTPUT||testInfo.outputPath('frequency-terminal-clear');
    await fs.mkdir(out,{recursive:true});await fs.writeFile(path.join(out,'terminal-clear.prism'),candidate);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const context=await browser.newContext({baseURL});
    try{
      const restored=await context.newPage();await installLocalCdnOverrides(restored);await restored.goto('/index.html');
      await openWorkspaceArchiveBuffer(restored,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'hist'});
      await waitForDocumentOpenComplete(restored);
      const owner=(await owners(restored)).find(t=>t.graphId===source.graphId);await activate(restored,owner);
      const replay=await preflight(restored);
      expect(replay.status,JSON.stringify(replay.result)).toBe('ready');
      expect(replay.patches.map(p=>p.name).sort()).toEqual(checked.patches.map(p=>p.name).sort());
    }finally{await context.close();}
    expect(await fs.readFile(file)).toEqual(original);
  });
}

// D-01: an ordinary linked source-label edit must not acquire native write
// authority until automatic graph-title and dependent cache closure is proven.
// D-01: shared physical label edits must retain both graph owners and
// their independent styles. This fixture has two admitted native graphs.
test('native XY summary D01 linked source label owner history',async({page,browser,baseURL},testInfo)=>{
  test.setTimeout(120000);
  const file=path.join(root,'summary/XY-summary-baseline.prism');
  const original=await fs.readFile(file);
  await load(page,file);
  const baseline=await owners(page);
  const scatter=baseline.find(t=>t.type==='scatter'&&t.proof);
  const line=baseline.find(t=>t.type==='line'&&t.proof);
  expect(baseline).toHaveLength(2);expect(scatter).toBeDefined();expect(line).toBeDefined();
  expect(scatter.datasetId).toBe(line.datasetId);
  const readOwners=async p=>{
    // Inactive linked owners intentionally project on activation. Assert
    // against each current owner, not its deliberately deferred payload.
    for(const owner of await owners(p)) await activate(p,owner);
    return p.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.prismBinding?.graphId).map(t=>({
      graphId:t.prismBinding.graphId,datasetId:t.datasetId,tableId:t.prismBinding.tableId,
      nativeDatasetIds:t.prismBinding.datasetIds,projection:t.dataBindings[0].projection,
      data:t.payload.data,source:Main.session.linkedDatasetStore.snapshot(t.datasetId).data
    })));
  };
  const legends=async(p)=>{
    const result=[];
    for(const owner of await owners(p)){
      await activate(p,owner);
      const labels=await p.locator('#'+owner.type+'Page [data-legend-viewport-content="true"] text').allTextContents();
      result.push({graphId:owner.graphId,labels});
    }
    return result;
  };
  const markerPaint=async p=>{
    const result=[];
    for(const owner of await owners(p)){
      await activate(p,owner);
      const selector=owner.type==='line'?'[data-legend-marker]':'[data-legend-swatch]';
      const markers=await p.locator('#'+owner.type+'Page '+selector).evaluateAll(nodes=>nodes.map(node=>({
        key:node.dataset.legendKey,shape:node.tagName,fill:node.getAttribute('fill'),stroke:node.getAttribute('stroke'),
        strokeWidth:node.getAttribute('stroke-width'),fillOpacity:node.getAttribute('fill-opacity'),d:node.getAttribute('d')
      })));
      expect(markers).toHaveLength(2);
      result.push({graphId:owner.graphId,markers});
    }
    return result;
  };
  // Give one owner independent visible appearance; a shared rename is
  // not authorization to overwrite it on either owner.
  await activate(page,scatter);
  await legendAppearance(page,scatter,17,'#C00000');
  const appearances=p=>p.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.prismBinding?.graphId).map(t=>({
    graphId:t.prismBinding.graphId,style:t.payload.config.fontStyles?.__legend__,
    showLegend:t.payload.config.showLegend
  })));
  const before=await readOwners(page),beforeAppearance=await appearances(page);
  const beforePaint=await markerPaint(page);
  expect((await legends(page)).every(x=>x.labels.includes('Treated'))).toBe(true);
  await activate(page,scatter);
  const headerCell=page.locator('#scatterHot .ag-row-pinned .ag-cell').filter({hasText:/^Treated$/});
  await expect(headerCell).toHaveCount(1,{timeout:10000});
  const address=await headerCell.evaluate(node=>({
    column:node.getAttribute('col-id'),row:node.closest('.ag-row-pinned').getAttribute('row-index')
  }));
  expect(address.column).toMatch(/^c\d+$/);
  expect(address.row).not.toBeNull();
  const cell=page.locator('#scatterHot .ag-row-pinned[row-index="'+address.row+'"] .ag-cell[col-id="'+address.column+'"]');
  await expect(cell).toHaveText('Treated');
  await cell.dblclick({timeout:10000});
  await expect(cell).toHaveClass(/ag-cell-inline-editing/);
  const editor=cell.locator('input');await editor.fill('RenamedControl');await editor.press('Enter');
  const renameMatrix=rows=>rows.map((row,index)=>index===0?row.map(v=>v==='Treated'?'RenamedControl':v):row);
  const expected=before.map(t=>({...t,data:renameMatrix(t.data),source:renameMatrix(t.source)}));
  // A logical series label may be represented in a projection metadata
  // field; compare source/visible data independently of metadata evolution.
  const sourceState=rows=>rows.map(({projection,...t})=>t);
  await expect.poll(async()=>sourceState(await readOwners(page)),{timeout:10000}).toEqual(sourceState(expected));
  expect(await appearances(page)).toEqual(beforeAppearance);
  const renamedLegends=await legends(page);
  expect(renamedLegends.every(x=>x.labels.includes('RenamedControl')&&!x.labels.includes('Treated'))).toBe(true);
  expect(await markerPaint(page)).toEqual(beforePaint);
  await activate(page,scatter);
  await page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).undo());
  await expect.poll(async()=>sourceState(await readOwners(page)),{timeout:10000}).toEqual(sourceState(before));
  expect((await legends(page)).every(x=>x.labels.includes('Treated'))).toBe(true);
  expect(await markerPaint(page)).toEqual(beforePaint);
  await activate(page,scatter);
  await page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).redo());
  await expect.poll(async()=>sourceState(await readOwners(page)),{timeout:10000}).toEqual(sourceState(expected));
  expect(await appearances(page)).toEqual(beforeAppearance);
  const after=await readOwners(page);
  const checked=await preflight(page);
  expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
  const graphMembers=baseline.map(t=>'graphs/'+t.graphId+'/data.bin');
  expect(checked.patches.map(p=>p.name).sort()).toEqual([...graphMembers,
    'data/sets/F1EB8F81-A791-4A41-99F7-BF481A07164F.json'].sort());
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
  const context=await browser.newContext({baseURL});
  try{
    const reopened=await context.newPage();await installLocalCdnOverrides(reopened);
    await reopened.goto('/index.html');
    await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'scatter'});
    await waitForDocumentOpenComplete(reopened);
    expect(await readOwners(reopened)).toEqual(after);
    expect(await appearances(reopened)).toEqual(beforeAppearance);
    expect(await legends(reopened)).toEqual(renamedLegends);
    expect(await markerPaint(reopened)).toEqual(beforePaint);
    const restored=(await owners(reopened)).find(t=>t.graphId===scatter.graphId);
    await activate(reopened,restored);
    const replay=await preflight(reopened);
    expect(replay.status).toEqual(checked.status);
    expect(replay.patches).toEqual(checked.patches);
    expect(replay.hash).toEqual(checked.hash);
  }finally{await context.close();}
  expect(await fs.readFile(file)).toEqual(original);
  await fs.writeFile(testInfo.outputPath('label-receipt.json'),JSON.stringify({after,renamedLegends,checked},null,2));
});

for (const profile of [
  {file:'controlled/line-graph.prism',type:'line'},
  {file:'controlled/scatter-graph.prism',type:'scatter'}
]) {
  test(`native raw XY source label ${profile.type} edit preserves physical identity`,async({page,browser,baseURL},testInfo)=>{
    test.setTimeout(150000);
    page.setDefaultTimeout(15000);
    const file=path.join(root,profile.file),original=await fs.readFile(file);
    const native=await JSZip.loadAsync(original,{checkCRC32:true});
    const document=JSON.parse(await native.file('document.json').async('string'));
    expect(document.sheets.graphs).toHaveLength(1);
    const graphId=document.sheets.graphs[0];
    const nativeGraphMember=`graphs/${graphId}/data.bin`;
    const nativeGraph=await native.file(nativeGraphMember).async('uint8array');
    const reader=require('../../js/shared/prismBinary.js');
    const nativeLabels=reader.extractSeriesLegendLabels(reader.parseOuter(nativeGraph));
    expect(nativeLabels.length).toBeGreaterThan(0);
    expect(nativeLabels.every(item=>item.labelIntent==='source')).toBe(true);

    await load(page,file);
    const baseline=await owners(page);
    expect(baseline).toHaveLength(1);
    const owner=baseline[0];
    expect(owner).toMatchObject({type:profile.type,graphId,proof:true});
    const binding=await page.evaluate(id=>{
      const tab=Main.session.workspaceState.tabs.find(item=>item.id===id);
      return {tableId:tab.prismBinding.tableId,datasetIds:tab.prismBinding.datasetIds,
        graphDatasetIds:tab.prismBinding.graphDatasetIds,tableType:tab.prismBinding.tableType,
        dataFormat:tab.prismBinding.dataFormat,groupLabels:tab.payload.config.groupLabels,
        prismDatasetIds:tab.payload.config.prismDatasetIds,replicates:tab.payload.config.replicates};
    },owner.id);
    expect(binding.tableId).toBe(owner.tableId);
    expect(binding.datasetIds.length).toBeGreaterThan(0);

    const labelRecord=nativeLabels[0];
    const beforeLabel=labelRecord.label;
    const changedIndex=owner.data[0].findIndex(value=>String(value)===beforeLabel);
    expect(changedIndex).toBeGreaterThanOrEqual(0);
    const sourceSet=binding.graphDatasetIds[labelRecord.dataSetIndex];
    expect(sourceSet).toBeTruthy();
    const sourceTitleMember=`data/sets/${sourceSet}.json`;
    expect(JSON.parse(await native.file(sourceTitleMember).async('string')).title).toBe(beforeLabel);
    const renamedLabel=`${profile.type} source revised`;

    await activate(page,owner);
    const pinned=page.locator(`#${profile.type}Hot .ag-row-pinned .ag-cell`);
    const cellIndex=await pinned.evaluateAll((nodes,label)=>nodes.findIndex(node=>node.textContent.trim()===label),beforeLabel);
    expect(cellIndex).toBeGreaterThanOrEqual(0);
    const labelCell=pinned.nth(cellIndex);
    await labelCell.dblclick();
    await expect(labelCell).toHaveClass(/ag-cell-inline-editing/);
    const editor=labelCell.locator('input');
    await editor.fill(renamedLabel);
    await editor.press('Enter');
    await expect.poll(async()=> (await owners(page)).find(item=>item.graphId===graphId)?.data[0][changedIndex])
      .toBe(renamedLabel);
    await waitForComponentOwnerReady(page,profile.type,{expectedTabId:owner.id,requireIdle:true,requirePublished:true,requireMountedRoot:true});
    const plot=page.locator(profile.type==='line'?'#linePlot svg':'#scatterPlot svg');
    await expect(plot.locator('[data-legend-viewport-content="true"] text').filter({hasText:renamedLabel})).toBeVisible();

    await page.keyboard.press('Control+z');
    await expect.poll(async()=> (await owners(page)).find(item=>item.graphId===graphId)?.data[0][changedIndex])
      .toBe(beforeLabel);
    await page.keyboard.press('Control+y');
    await expect.poll(async()=> (await owners(page)).find(item=>item.graphId===graphId)?.data[0][changedIndex])
      .toBe(renamedLabel);
    await expect(plot.locator('[data-legend-viewport-content="true"] text').filter({hasText:renamedLabel})).toBeVisible();

    const checked=await preflight(page);
    const liveLabelState=await page.evaluate(id=>{
      const tab=Main.session.workspaceState.tabs.find(item=>item.id===id);
      return {groupLabels:tab.payload.config.groupLabels,dataHeader:tab.payload.data?.[0],
        dataFormat:tab.prismBinding.dataFormat,tableType:tab.prismBinding.tableType,
        replicates:tab.payload.config.replicates,prismDatasetIds:tab.payload.config.prismDatasetIds};
    },owner.id);
    await fs.writeFile(testInfo.outputPath('label-state-review.json'),JSON.stringify({binding,liveLabelState,checked},null,2));
    expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
    const edited=await owners(page);
    const graphitixPng=testInfo.outputPath(`r24-${profile.type}-graphitix-edited.png`);
    const exportControls=page.locator(`#${profile.type}Page #${profile.type}ExportControls`);
    await page.evaluate(()=>{window.showSaveFilePicker=undefined;});
    await exportControls.getByRole('button',{name:'Download',exact:true}).click();
    const downloadPending=page.waitForEvent('download');
    await exportControls.getByRole('menuitem',{name:'PNG',exact:true}).click();
    const graphitixDownload=await downloadPending;
    expect(graphitixDownload.suggestedFilename()).toMatch(/\.png$/i);
    await graphitixDownload.saveAs(graphitixPng);
    const graphitixPngBytes=await fs.readFile(graphitixPng);
    const graphitixPngSha256=require('node:crypto').createHash('sha256').update(graphitixPngBytes).digest('hex');
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    await installPrismCopyProbe(page,'r24RawXYLabel',original.toString('base64'),path.basename(file));
    const panel=page.locator(`#${profile.type}Page`);
    await panel.getByRole('tab',{name:'General',exact:true}).click();
    await panel.getByRole('button',{name:'Save changes',exact:true}).click();
    const candidate=await exportPrismCopy(page,'r24RawXYLabel');
    const copy=testInfo.outputPath(`r24-${profile.type}-source-label.prism`);
    await fs.writeFile(copy,candidate);
    expect(await fs.readFile(file)).toEqual(original);

    const output=await JSZip.loadAsync(candidate,{checkCRC32:true});
    const changedMembers=[];
    for(const name of Object.keys(native.files).filter(name=>!native.files[name].dir).sort()){
      expect(output.file(name),`missing native member ${name}`).toBeTruthy();
      if(!Buffer.from(await native.file(name).async('nodebuffer')).equals(await output.file(name).async('nodebuffer'))) changedMembers.push(name);
    }
    expect(changedMembers).toEqual([sourceTitleMember]);
    expect(JSON.parse(await output.file(sourceTitleMember).async('string')).title).toBe(renamedLabel);
    const writtenLabels=reader.extractSeriesLegendLabels(reader.parseOuter(await output.file(nativeGraphMember).async('uint8array')));
    expect(writtenLabels.map(({dataSetIndex,label,plotObjectId,labelIntent})=>({dataSetIndex,label,plotObjectId,labelIntent})))
      .toEqual(nativeLabels.map(({dataSetIndex,label,plotObjectId,labelIntent})=>({dataSetIndex,label,plotObjectId,labelIntent})));

    const fresh=await browser.newContext({baseURL});
    try{
      const reopened=await fresh.newPage();
      await installLocalCdnOverrides(reopened);
      await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:profile.type});
      await waitForDocumentOpenComplete(reopened);
      const restored=(await owners(reopened)).find(item=>item.graphId===graphId);
      expect(restored).toMatchObject({tableId:owner.tableId,datasetId:owner.datasetId});
      await activate(reopened,restored);
      expect((await owners(reopened)).find(item=>item.graphId===graphId).data).toEqual(edited[0].data);
      const replay=await preflight(reopened);
      expect(replay.status).toBe(checked.status);
      expect(replay.hash).toBe(checked.hash);
      const imported=await fresh.newPage();
      await load(imported,copy);
      const reimported=(await owners(imported)).find(item=>item.graphId===graphId);
      expect(reimported).toBeTruthy();
      await activate(imported,reimported);
      expect(reimported.data[0][changedIndex]).toBe(renamedLabel);
      const importedPlot=imported.locator(profile.type==='line'?'#linePlot svg':'#scatterPlot svg');
      await expect(importedPlot.locator('[data-legend-viewport-content="true"] text').filter({hasText:renamedLabel})).toBeVisible();
    }finally{await fresh.close();}

    await fs.writeFile(testInfo.outputPath('r24-source-label-receipt.json'),JSON.stringify({
      source:file,graphId,tableId:owner.tableId,datasetId:sourceSet,graphDatasetIds:binding.graphDatasetIds,
      sourceTitleMember,nativeLabels,writtenLabels,changedMembers,renamedLabel,checked,
      candidate:copy,graphitixPng,graphitixPngSha256,binding,liveLabelState,archiveReopen:true,copyReimport:true
    },null,2));
  });
}

for(const mode of ['automatic','custom-equal','custom-different']){
  test('native XY summary D01 production rename '+mode,async({page,browser,baseURL},testInfo)=>{
    test.setTimeout(120000);
    const key='GRAPHITIX_D01_'+mode.toUpperCase().replace('-','_')+'_XY_SOURCE';
    if(mode!=='automatic') test.skip(privateWitnessUnavailable(key),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires independently authored custom legend');
    const file=mode==='automatic'?path.join(root,'summary/XY-summary-baseline.prism'):process.env[key];
    const original=await fs.readFile(file);
    const native=await JSZip.loadAsync(original,{checkCRC32:true});
    const decoder=require('../../js/shared/prismBinary.js');
    const document=JSON.parse(await native.file('document.json').async('string'));
    const graphIds=document.sheets.graphs;
    expect(graphIds).toEqual(['3867FAFE-B1D4-4D82-9905-1CBDF647D9C0','DD04F65F-0AF0-4358-8597-D649A549D683']);
    const expected=[];
    for(const graphId of graphIds){
      const before=decoder.extractSeriesLegendLabels(decoder.parseOuter(await native.file('graphs/'+graphId+'/data.bin').async('uint8array')));
      expect(before).toHaveLength(2);
      const target=before.find(item=>item.dataSetIndex===1);
      expect(target).toBeTruthy();
      const custom=graphId===graphIds[0]&&mode!=='automatic';
      expect(target.labelIntent).toBe(custom?'custom':'source');
      expect(target.label).toBe(custom&&mode==='custom-different'?'Explicit legend':'Treated');
      expect(before.find(item=>item.dataSetIndex===0)).toMatchObject({label:'Control',labelIntent:'source'});
      expected.push({graphId,labels:before.map(item=>item===target&&item.labelIntent==='source'? 'RenamedTreated':item.label),
        records:before.map(item=>({plotObjectId:item.plotObjectId,label:item===target&&item.labelIntent==='source'?'RenamedTreated':item.label,labelIntent:item.labelIntent}))});
    }
    await load(page,file);
    const source=(await owners(page)).find(item=>item.type==='scatter');
    expect(source).toBeTruthy();await activate(page,source);
    const out=process.env.GRAPHITIX_D01_XY_OUTPUT||testInfo.outputPath('rename-copy');
    await fs.mkdir(out,{recursive:true});
    const capture=async(p,stem)=>{
      const result=[];
      for(const graphId of graphIds){
        const owner=(await owners(p)).find(item=>item.graphId===graphId);
        expect(owner).toBeTruthy();await activate(p,owner);
        const plot=p.locator('#'+owner.type+'Plot svg').first();
        await expect(plot).toBeVisible();
        await plot.screenshot({path:path.join(out,mode+'-'+stem+'-g'+(graphIds.indexOf(graphId)+1)+'.png')});
        result.push({graphId,labels:await p.locator('#'+owner.type+'Page [data-legend-viewport-content="true"] text').allTextContents()});
      }
      return result;
    };
    await capture(page,'before');await activate(page,source);
    const header=page.locator('#scatterHot .ag-row-pinned .ag-cell').filter({hasText:/^Treated$/});
    await expect(header).toHaveCount(1);
    const address=await header.evaluate(node=>({column:node.getAttribute('col-id'),row:node.closest('.ag-row-pinned').getAttribute('row-index')}));
    expect(address.column).toMatch(/^c\d+$/);expect(address.row).not.toBeNull();
    const cell=page.locator(`#scatterHot .ag-row-pinned[row-index="${address.row}"] .ag-cell[col-id="${address.column}"]`);
    await cell.dblclick();await expect(cell).toHaveClass(/ag-cell-inline-editing/);
    await cell.locator('input').fill('RenamedTreated');await cell.locator('input').press('Enter');
    const visible=await capture(page,'mounted');
    expect(visible).toEqual(expected.map(({records,...entry})=>entry));
    await activate(page,source);
    const checked=await preflight(page);
    expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
    const changedMembers=[
      'data/sets/F1EB8F81-A791-4A41-99F7-BF481A07164F.json',
      'graphs/'+graphIds[1]+'/data.bin',
      ...(mode==='automatic'?['graphs/'+graphIds[0]+'/data.bin']:[])
    ].sort();
    expect(checked.patches.map(p=>p.name).sort()).toEqual(changedMembers);
    await installPrismCopyProbe(page,'xyRenameCopy',original.toString('base64'),path.basename(file));
    const panel=page.locator('#scatterPage');await panel.getByRole('tab',{name:'General',exact:true}).click();
    await panel.getByRole('button',{name:'Save changes',exact:true}).click();
    const candidate=await exportPrismCopy(page,'xyRenameCopy');
    const copy=path.join(out,mode+'-mounted.prism');await fs.writeFile(copy,candidate);
    const zip=await JSZip.loadAsync(candidate,{checkCRC32:true});
    expect(Object.keys(zip.files).sort()).toEqual(Object.keys(native.files).sort());
    const changed=[];
    for(const [name,entry] of Object.entries(zip.files))if(!entry.dir&&!(await entry.async('nodebuffer')).equals(await native.file(name).async('nodebuffer')))changed.push(name);
    expect(changed.sort()).toEqual(changedMembers);
    for(const entry of expected){
      const actual=decoder.extractSeriesLegendLabels(decoder.parseOuter(await zip.file('graphs/'+entry.graphId+'/data.bin').async('uint8array')));
      expect(actual.map(({plotObjectId,label,labelIntent})=>({plotObjectId,label,labelIntent}))).toEqual(entry.records);
    }
    const context=await browser.newContext({baseURL});
    try{
      const reopened=await context.newPage();await load(reopened,copy);
      expect(await capture(reopened,'reimport')).toEqual(visible);
    }finally{await context.close();}
    expect(await fs.readFile(file)).toEqual(original);
    await fs.writeFile(path.join(out,mode+'-receipt.json'),JSON.stringify({expected,visible,checked},null,2));
  });
}

for(const [mode,beforeText,afterText] of [['custom-equal','Treated','Explicit legend'],['custom-different','Explicit legend','Treated']]){
  test('native XY summary D01 retained custom text edit '+mode,async({page,browser,baseURL},testInfo)=>{
    test.setTimeout(120000);
    const key='GRAPHITIX_D01_'+mode.toUpperCase().replace('-','_')+'_XY_SOURCE';
    test.skip(privateWitnessUnavailable(key),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires independently authored custom legend');
    const file=process.env[key],original=await fs.readFile(file);
    const native=await JSZip.loadAsync(original,{checkCRC32:true});
    const decoder=require('../../js/shared/prismBinary.js');
    await load(page,file);
    const members=await owners(page),target=members.find(t=>t.type==='scatter'),peer=members.find(t=>t.type==='line');
    expect(members).toHaveLength(2);
    expect(target.datasetId).toBe(peer.datasetId);
    const capture=async p=>{
      const state=[];
      for(const owner of await owners(p)){
        await activate(p,owner);
        state.push(await p.evaluate(()=>{
          const tab=Main.session.getActiveTab();
          return {graphId:tab.prismBinding.graphId,data:tab.payload.data,source:Main.session.linkedDatasetStore.snapshot(tab.datasetId).data,
            text:tab.payload.config.legendText??null,live:Components[tab.type].getPayload({tabId:tab.id}).config.legendText??null,
            labels:[...document.querySelectorAll(`#${tab.type}Page [data-legend-viewport-content="true"] text`)].map(node=>node.textContent)};
        }));
      }
      return state;
    };
    const before=await capture(page);
    expect(before.find(t=>t.graphId===target.graphId).labels).toEqual(['Control',beforeText]);
    await activate(page,target);
    const legendEntries=await legendEntriesControls(page,target.type);
    const row=legendEntries.details.locator('[data-legend-text-occurrence]').nth(1);
    const occurrence=await row.getAttribute('data-legend-text-occurrence');
    expect(occurrence).toBeTruthy();
    await row.locator('[data-legend-text-mode]').selectOption('source');
    await activate(page,target);
    const refused=await preflight(page);
    expect(refused.status).not.toBe('ready');
    expect(refused.patches??[]).toEqual([]);
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),target.id)).toBe(true);
    expect(await capture(page)).toEqual(before);
    await activate(page,target);
    await legendEntriesControls(page,target.type);
    await row.locator('[data-legend-text-mode]').selectOption('custom');
    await activate(page,target);
    await legendEntriesControls(page,target.type);
    await row.locator('input').fill(afterText);
    await row.locator('input').press('Tab');
    await activate(page,target);
    const expected=before.map(t=>t.graphId===target.graphId?{...t,text:{[occurrence]:{mode:'custom',text:afterText}},
      live:{[occurrence]:{mode:'custom',text:afterText}},labels:['Control',afterText]}:t);
    expect(await capture(page)).toEqual(expected);
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),target.id)).toBe(true);
    await activate(page,target);
    expect(await page.locator('#scatterPage [data-legend-viewport-content="true"] text').allTextContents()).toEqual(['Control',beforeText]);
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),target.id)).toBe(true);
    expect(await capture(page)).toEqual(expected);
    await activate(page,target);
    const checked=await preflight(page);
    expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
    const graphMember='graphs/'+target.graphId+'/data.bin';
    expect(checked.patches.map(p=>p.name)).toEqual([graphMember]);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const context=await browser.newContext({baseURL});
    try{
      const reopened=await context.newPage();await installLocalCdnOverrides(reopened);await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'scatter'});
      await waitForDocumentOpenComplete(reopened);
      expect(await capture(reopened)).toEqual(expected);
      await activate(reopened,(await owners(reopened)).find(t=>t.graphId===target.graphId));
      expect((await preflight(reopened)).hash).toEqual(checked.hash);
    }finally{await context.close();}
    await installPrismCopyProbe(page,'xyCustomTextCopy',original.toString('base64'),path.basename(file));
    const panel=page.locator('#scatterPage');await panel.getByRole('tab',{name:'General',exact:true}).click();
    await panel.getByRole('button',{name:'Save changes',exact:true}).click();
    const candidate=await exportPrismCopy(page,'xyCustomTextCopy');
    const zip=await JSZip.loadAsync(candidate,{checkCRC32:true});
    expect(Object.keys(zip.files).sort()).toEqual(Object.keys(native.files).sort());
    const changed=[];
    for(const [name,entry] of Object.entries(zip.files))if(!entry.dir&&!(await entry.async('nodebuffer')).equals(await native.file(name).async('nodebuffer')))changed.push(name);
    expect(changed).toEqual([graphMember]);
    const labels=decoder.extractSeriesLegendLabels(decoder.parseOuter(await zip.file(graphMember).async('uint8array')));
    expect(labels).toEqual([{dataSetIndex:0,label:'Control',plotObjectId:'0',labelIntent:'source'},
      {dataSetIndex:1,label:afterText,plotObjectId:'1',labelIntent:'custom'}]);
    const out=process.env.GRAPHITIX_D01_CUSTOM_TEXT_OUTPUT||testInfo.outputPath('custom-copy');
    await fs.mkdir(out,{recursive:true});
    const copy=path.join(out,mode+'-mounted.prism');await fs.writeFile(copy,candidate);
    const fresh=await browser.newContext({baseURL});
    try{
      const reopened=await fresh.newPage();await load(reopened,copy);
      expect((await capture(reopened)).map(({text,live,...rest})=>rest)).toEqual(expected.map(({text,live,...rest})=>rest));
    }finally{await fresh.close();}
    expect(await fs.readFile(file)).toEqual(original);
  });
}

test('native XY Individual Values desktop-resaved summary width retains graph and owner data',async({page,browser,baseURL},testInfo)=>{
  test.setTimeout(120000);
  const key='GRAPHITIX_BOX_SUMMARY_WIDTH_DIR';
  test.skip(externalFixtureUnavailable(key),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Requires actual desktop-resaved production copy');
  const directory=process.env[key];
  const capture=async (p,stage)=>{
    const members=await owners(p);
    expect(members).toHaveLength(1);
    const owner=members[0];
    expect(owner.type).toBe('box');
    await activate(p,owner);
    const state=await p.evaluate(()=>{
      const tab=Main.session.getActiveTab(),config=tab.payload.config;
      return {graphId:tab.prismBinding.graphId,tableId:tab.prismBinding.tableId,
        nativeDatasetIds:tab.prismBinding.datasetIds,data:tab.payload.data,graphType:config.graphType,
        summaryStyles:config.summaryStyles,live:Components.box.getPayload({tabId:tab.id}).config.summaryStyles,
        axis:config.axis,liveAxis:Components.box.getPayload({tabId:tab.id}).config.axis};
    });
    expect(state.graphType).toBe('strip');
    expect(state.summaryStyles[1]).toMatchObject({color:'#ff0000',thickness:3.832});
    expect(state.summaryStyles[0]).toMatchObject({color:'#000000',thickness:1.9168});
    expect(state.live).toEqual(state.summaryStyles);
    const median=p.locator('#boxPlot g[data-summary][data-trace="1"] [data-summary-line="1"]').first();
    await expect(median).toHaveAttribute('stroke','#ff0000');
    expect(Number(await median.getAttribute('stroke-width'))).toBeCloseTo(3.832,4);
    const titleGeometry=await p.locator('#boxPlot svg').first().evaluate(svg=>{
      const title=svg.querySelector('text[data-font-role="graphTitle"]');
      const b=title.getBBox(),m=svg.getScreenCTM().inverse().multiply(title.getScreenCTM());
      const corners=[[b.x,b.y],[b.x+b.width,b.y],[b.x,b.y+b.height],[b.x+b.width,b.y+b.height]]
        .map(([x,y])=>new DOMPoint(x,y).matrixTransform(m));
      const bounds={minX:Math.min(...corners.map(p=>p.x)),minY:Math.min(...corners.map(p=>p.y)),
        maxX:Math.max(...corners.map(p=>p.x)),maxY:Math.max(...corners.map(p=>p.y))};
      const v=svg.viewBox.baseVal;
      const ancestors=[];
      for(let n=title;n;n=n.parentElement){
        const r=n.getBoundingClientRect(),s=getComputedStyle(n);
        ancestors.push({tag:n.tagName,id:n.id,transform:n.getAttribute('transform'),
          x:r.x,y:r.y,width:r.width,height:r.height,overflow:s.overflow,visibility:s.visibility});
        if(n.id==='boxPage') break;
      }
      return {bounds,viewBox:{x:v.x,y:v.y,width:v.width,height:v.height},ancestors,svgData:{...svg.dataset},
        title:title.outerHTML};
    });
    await fs.writeFile(testInfo.outputPath(stage+'-title-geometry.json'),JSON.stringify(titleGeometry,null,2));
    expect(titleGeometry.bounds.minX).toBeGreaterThanOrEqual(titleGeometry.viewBox.x-0.5);
    expect(titleGeometry.bounds.minY).toBeGreaterThanOrEqual(titleGeometry.viewBox.y-0.5);
    expect(titleGeometry.bounds.maxX).toBeLessThanOrEqual(titleGeometry.viewBox.x+titleGeometry.viewBox.width+0.5);
    expect(titleGeometry.bounds.maxY).toBeLessThanOrEqual(titleGeometry.viewBox.y+titleGeometry.viewBox.height+0.5);
    const ticks = await p.locator('#boxPlot svg text[data-box-axis-tick="y"]').allTextContents();
    const png = await p.locator('#boxPlot svg').first().screenshot();
    await fs.writeFile(testInfo.outputPath(stage+'-svg.png'), png);
    await fs.writeFile(testInfo.outputPath(stage+'-range.json'), JSON.stringify({
      axis: state.axis, liveAxis: state.liveAxis, ticks
    }, null, 2));
    expect(ticks.map(Number).sort((a,b)=>a-b)).toEqual([0,50,100,150]);
    return {state,png};
  };
  await load(page,path.join(directory,'box-mounted.prism'));
  const expected=await capture(page,'candidate');
  const context=await browser.newContext({baseURL});
  try{
    const reopened=await context.newPage();
    await load(reopened,path.join(directory,'box-native-resaved.prism'));
    const actual=await capture(reopened,'desktop');
    expect(actual.state).toEqual(expected.state);
    expect(actual.png).toEqual(expected.png);
    const archive=await buildWorkspaceArchive(reopened,{scope:'workspace',useWorker:false});
    const restored=await context.newPage();
    await installLocalCdnOverrides(restored);
    await restored.setViewportSize({width:1920,height:1080});
    await restored.goto('/index.html');
    await openWorkspaceArchiveBuffer(restored,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'box'});
    await waitForDocumentOpenComplete(restored);
    const cold=await capture(restored,'archive');
    expect(cold.state).toEqual(actual.state);
    expect(cold.png).toEqual(actual.png);
  }finally{await context.close();}
});

for(const transition of ['source rename','custom text edit']){
test('native XY summary D01 desktop-resaved '+transition+' copies retain physical owners and rendered appearance',async({page,browser,baseURL},testInfo)=>{
  test.setTimeout(180000);
  const customEdit=transition==='custom text edit';
  const key=customEdit?'GRAPHITIX_D01_CUSTOM_TEXT_OUTPUT':'GRAPHITIX_D01_DESKTOP_OUTPUT';
  test.skip(externalFixtureUnavailable(key),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Requires actual desktop-resaved production copies');
  const directory=process.env[key];
  const graphIds=['3867FAFE-B1D4-4D82-9905-1CBDF647D9C0','DD04F65F-0AF0-4358-8597-D649A549D683'];
  const capture=async (p,stage,mode)=>{
    const members=await owners(p);
    expect(members.map(owner=>owner.graphId)).toEqual(graphIds);
    expect(members[0].datasetId).toBe(members[1].datasetId);
    await p.evaluate(()=>{window.showSaveFilePicker=undefined;});
    const result=[];
    for(let index=0;index<members.length;index++){
      const owner=members[index];
      await activate(p,owner);
      const state=await p.evaluate(()=>{
        const tab=Main.session.getActiveTab(),config=tab.payload.config;
        const presentation=config.prismDatasetPresentation.map(record=>{
          const [kind,source,format,columns]=JSON.parse(record.sourceDatasetId);
          if(source!==tab.datasetId || kind!=='xy-source-dataset-v1' || format!=='summary') throw new Error('Unbound physical plot owner');
          return {...record,sourceDatasetId:[kind,format,columns]};
        });
        return {graphId:tab.prismBinding.graphId,tableId:tab.prismBinding.tableId,
          nativeDatasetIds:tab.prismBinding.datasetIds,projection:tab.dataBindings[0].projection,
          data:tab.payload.data,inputData:config.inputData,legendText:config.legendText,
          presentation,labels:[...document.querySelectorAll('#'+tab.type+'Page [data-legend-viewport-content="true"] text')].map(n=>n.textContent)};
      });
      const png=await p.locator('#'+owner.type+'Plot svg').first().screenshot();
      const controls=p.locator(`#${owner.type}Page #${owner.type}ExportControls [data-action-key="download"]`);
      await controls.locator('button.export-select').click();
      const downloadPromise=p.waitForEvent('download');
      await controls.locator('[data-format="png"]').click();
      const download=await downloadPromise;
      expect(download.suggestedFilename().toLowerCase()).toMatch(/\.png$/);
      const visualDirectory=path.join(directory,'visual-download');
      await fs.mkdir(visualDirectory,{recursive:true});
      const visualPath=path.join(visualDirectory,`${mode}-${stage}-g${index+1}.png`);
      await download.saveAs(visualPath);
      result.push({state,png,downloadPng:await fs.readFile(visualPath)});
    }
    return result;
  };
  for(const mode of customEdit?['custom-equal','custom-different']:['automatic','custom-equal','custom-different']){
    const copy=path.join(directory,mode+'-mounted.prism');
    const resaved=path.join(directory,mode+'-desktop-resaved.prism');
    await load(page,copy);
    const expected=await capture(page,'candidate',mode);
    expect(expected.map(entry=>entry.state.labels)).toEqual(customEdit?[
      ['Control',mode==='custom-equal'?'Explicit legend':'Treated'],['Control','Treated']
    ]:[
      ['Control',mode==='automatic'?'RenamedTreated':mode==='custom-equal'?'Treated':'Explicit legend'],
      ['Control','RenamedTreated']
    ]);
    const context=await browser.newContext({baseURL});
    try{
      const reopened=await context.newPage();await load(reopened,resaved);
      const actual=await capture(reopened,'native-resaved-reopen',mode);
      expect(actual.map(entry=>entry.state)).toEqual(expected.map(entry=>entry.state));
      for(let index=0;index<actual.length;index++){
        await fs.writeFile(testInfo.outputPath(mode+'-desktop-reimport-g'+(index+1)+'.png'),actual[index].png);
        expect(actual[index].png).toEqual(expected[index].png);
        expect(actual[index].downloadPng).toEqual(expected[index].downloadPng);
      }
    }finally{await context.close();}
  }
});
}

test('native XY summary D01 explicitly authored linked source and custom label intents',async({page,browser,baseURL})=>{
  test.setTimeout(120000);
  const file=path.join(root,'summary/XY-summary-baseline.prism');
  const original=await fs.readFile(file);
  await load(page,file);
  const members=await owners(page),scatter=members.find(t=>t.type==='scatter'),line=members.find(t=>t.type==='line');
  expect(members).toHaveLength(2);
  expect(scatter.datasetId).toBe(line.datasetId);
  const keys={};
  for(const [owner,mode] of [[scatter,'custom'],[line,'source']]){
    await activate(page,owner);
    const {details}=await legendEntriesControls(page,owner.type);
    const rows=details.locator('[data-legend-text-occurrence]');
    const index=await rows.evaluateAll(items=>items.findIndex(row=>row.querySelector('input')?.value==='Treated'));
    expect(index).toBeGreaterThanOrEqual(0);
    keys[owner.type]=await rows.nth(index).getAttribute('data-legend-text-occurrence');
    await rows.nth(index).locator('[data-legend-text-mode]').selectOption(mode);
  }
  const read=async p=>{
    const result={};
    for(const owner of await owners(p)){
      await activate(p,owner);
      result[owner.type]=await p.evaluate(({type,key})=>{
        const tab=Main.session.getActiveTab(),grid=Shared.hot.getOwnedTable(tab);
        return {intent:tab.payload.config.legendText?.[key],labels:[...document.querySelectorAll(`#${type}Page [data-legend-viewport-content="true"] > text`)].map(node=>node.textContent),
          source:Main.session.linkedDatasetStore.get(tab.datasetId).cells[0],header:grid.getSourceData()[0],
          payload:tab.payload.data[0],fonts:tab.payload.config.fontStyles,
          groups:tab.payload.config.groupLabels,liveGroups:Components[type].getPayload({tabId:tab.id}).config.groupLabels};
      },{type:owner.type,key:keys[owner.type]});
    }
    return result;
  };
  const before=await read(page);
  expect(before.scatter.intent).toEqual({mode:'custom',text:'Treated'});
  expect(before.line.intent).toEqual({mode:'source'});
  expect(before.scatter.labels).toContain('Treated');expect(before.line.labels).toContain('Treated');
  await activate(page,scatter);
  const headerCell=page.locator('#scatterHot .ag-row-pinned .ag-cell').filter({hasText:/^Treated$/});
  await expect(headerCell).toHaveCount(1);
  const address=await headerCell.evaluate(node=>({column:node.getAttribute('col-id'),row:node.closest('.ag-row-pinned').getAttribute('row-index')}));
  expect(address.column).toMatch(/^c\d+$/);expect(address.row).not.toBeNull();
  const cell=page.locator(`#scatterHot .ag-row-pinned[row-index="${address.row}"] .ag-cell[col-id="${address.column}"]`);
  await cell.dblclick();
  await expect(cell).toHaveClass(/ag-cell-inline-editing/);
  const editor=cell.locator('input');await editor.fill('RenamedControl');await editor.press('Enter');
  const renamed=await read(page);
  expect(renamed.scatter.labels).toEqual(before.scatter.labels);
  expect(renamed.line.labels).toEqual(before.line.labels.map(value=>value==='Treated'?'RenamedControl':value));
  for(const type of ['scatter','line']){
    expect(renamed[type].intent).toEqual(before[type].intent);
    expect(renamed[type].fonts).toEqual(before[type].fonts);
    expect(renamed[type].groups).toEqual(before[type].groups.map(value=>value==='Treated'?'RenamedControl':value));
    expect(renamed[type].liveGroups).toEqual(renamed[type].groups);
    for(const field of ['source','header','payload']) expect(renamed[type][field]).toEqual(before[type][field].map(value=>value==='Treated'?'RenamedControl':value));
  }
  await activate(page,scatter);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  expect(await read(page)).toEqual(before);
  await activate(page,line);
  expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
  expect(await read(page)).toEqual(renamed);
  const checked=await preflight(page);
  expect(checked.status).not.toBe('ready');
  expect(checked.patches??[]).toEqual([]);
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
  const context=await browser.newContext({baseURL});
  try{
    const reopened=await context.newPage();await installLocalCdnOverrides(reopened);await reopened.goto('/index.html');
    await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'scatter'});
    await waitForDocumentOpenComplete(reopened);
    expect(await read(reopened)).toEqual(renamed);
  }finally{await context.close();}
  expect(await fs.readFile(file)).toEqual(original);
});

test('native Histogram D01 row bars and frequency share a source while unqualified label writes remain refused',async({page})=>{
  const key='GRAPHITIX_PRISM_FREQUENCY_SOURCE_FIXTURE';
  test.skip(privateWitnessUnavailable(key),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires native linked source-label witness');
  test.setTimeout(120000);
  const file=process.env[key],original=await fs.readFile(file);
  await load(page,file);
  const entries=await owners(page);
  const source=entries.find(t=>t.graphId==='9AD3A56D-AD19-4036-982C-5840E4D6A808');
  expect(source?.type).toBe('hist');
  const sourceGraph='879EC059-EB7A-4DEA-9664-9A5C5B48B202';
  const zip=await JSZip.loadAsync(original,{checkCRC32:true});
  const native=JSON.parse(await zip.file('document.json').async('string'));
  expect(native.sheets.graphs).toContain(sourceGraph);
  expect(zip.file('graphs/'+sourceGraph+'/data.bin')).not.toBeNull();
  const inventory=await page.evaluate(async base64=>{
    const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
    const input=new File([bytes],'histogram.prism');
    const result=await Shared.tableImport.openFile({files:[input],dataset:{}},{
      inspectPrismOnly:true,suppressPrismBatch:true,onRows:rows=>({count:rows.length})
    });
    return result.prismImportViews.map(v=>({graphId:v.graphId,supported:v.prismMeta.supported,reason:v.prismMeta.unsupportedReason}));
  },original.toString('base64'));
  expect(inventory.find(v=>v.graphId===sourceGraph)?.supported).toBe(true);
  const raw=entries.find(t=>t.graphId===sourceGraph);
  expect(raw?.type).toBe('hist');
  const scene=async owner=>{
    await activate(page,owner);
    return page.locator('#histPage:not([hidden])').evaluate(root=>{
      const fill=root.querySelector('#histSvg .hist-trace-fill');
      return {id:Main.session.getActiveTab().datasetId, mode:root.querySelector('#histBarBasis').value,
        bars:fill.getAttribute('d').split('M').length-1, color:fill.getAttribute('fill'),
        labels:Array.from(root.querySelectorAll('#histSvg text'),n=>n.textContent)};
    });
  };
  const observations=await scene(raw), counts=await scene(source);
  expect(observations.id).toBeTruthy();
  expect(observations).toMatchObject({mode:'rows',bars:50,color:'#000000'});
  expect(counts).toMatchObject({id:observations.id,mode:'centers',bars:9,color:'#000000'});
  expect(counts.labels).toEqual(expect.arrayContaining(['# values','0','10','20','30','40','50','60','70','80']));
  expect(counts.labels).toHaveLength(18);
  const readOwner=()=>page.evaluate(()=>{
    const t=Main.session.getActiveTab(),d=Main.session.linkedDatasetStore.get(t.datasetId);
    return {id:t.id,datasetId:t.datasetId,header:t.payload.data[0],linkedHeader:d?.cells?.[0],
      observations:t.payload.data.slice(1),yLabel:t.payload.config.yLabel,
      renderedYTitle:Array.from(document.querySelectorAll('#'+t.type+'Page:not([hidden]) text[data-font-role="yTitle"]')).map(n=>n.textContent),
      views:t.payload.dataViews?.views?.map(v=>({id:v.id,kind:v.kind,computationKey:v.computationKey,title:v.title,header:v.data?.[0]}))};
  });
  await activate(page,source);const before=await readOwner();
  expect(before.header[0]).toBe('Frequency');
  const cell=page.locator('#histHot .ag-row-pinned .ag-cell[col-id="c0"]');
  await expect(cell).toHaveText('Frequency',{timeout:10000});
  await cell.dblclick({timeout:10000});
  await expect(cell).toHaveClass(/ag-cell-inline-editing/);
  const editor=cell.locator('input');await editor.fill('Renamed');await editor.press('Enter');
  await expect.poll(async()=>{const s=await readOwner();return [s.header[0],s.linkedHeader?.[0]];},{timeout:10000}).toEqual(['Renamed','Renamed']);
  await activate(page,source);
  const after=await readOwner();
  expect(after.datasetId).toBe(before.datasetId);
  expect(after.observations).toEqual(before.observations);
  console.log('D01_LINKED_LABEL',JSON.stringify({before:{...before,observations:undefined},after:{...after,observations:undefined}}));
  await activate(page,source);
  const checked=await preflight(page);
  expect(checked.status).not.toBe('ready');
  expect(checked.patches??[]).toEqual([]);
  expect(await fs.readFile(file)).toEqual(original);
});

test('native Histogram terminal-clear fresh reimport retains physical rows and recomputes frequency',async({page})=>{
  const key='GRAPHITIX_PRISM_FREQUENCY_TERMINAL_REOPEN';
  test.skip(privateWitnessUnavailable(key),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires desktop-reopened terminal-clear production copy');
  test.setTimeout(120000);
  const file=process.env[key],original=await fs.readFile(file);
  const zip=await JSZip.loadAsync(original,{checkCRC32:true});
  const read=async n=>JSON.parse(await zip.file(n).async('string'));
  const document=await read('document.json'),aid=document.sheets.analyses[0],prefix='analyses/'+aid+'/';
  const analysis=await read(prefix+'sheet.json'),sheetId=analysis.inputSheets[0].uid;
  const table=(await read('data/sheets/'+sheetId+'/sheet.json')).table;
  const storage=await read('data/tables/'+table.uid+'/content.json');
  expect(storage.numberOfRows).toBe(50);
  expect((await read('data/sets/'+table.dataSets[0]+'.json')).replicates[0].lastRow).toBe(48);
  const csv=await zip.file('data/tables/'+table.uid+'/data.csv').async('string');
  const resultRef=analysis.resultSheets.find(v=>v.title==='Frequency distribution');
  const resultView=await read(prefix+'result_sheets/'+resultRef.uid+'.json');
  const resultTable=(await read('data/sheets/'+resultView.dataSheet+'/sheet.json')).table;
  const expected=(await zip.file('data/tables/'+resultTable.uid+'/data.csv').async('string')).trim().split(/\r?\n/).map(row=>row.split(',').slice(1).map(Number));
  await load(page,file);
  const source=(await owners(page)).find(t=>t.graphId==='9AD3A56D-AD19-4036-982C-5840E4D6A808');
  expect(source?.type).toBe('hist');await activate(page,source);
  const actual=await page.evaluate(({csv,id})=>{
    const t=Main.session.workspaceState.tabs.find(tab=>tab.id===id),p=t.payload;
    const d=Main.session.linkedDatasetStore.get(t.datasetId);
    return {decoded:Shared.prismSourceModel.parseNativeCsvRows(csv),
      rows:d.cells.slice(1).map(row=>row.map(v=>String(v??''))),
      rowIds:t.dataBindings[0].projection.sourceRowIds,
      tableId:t.prismBinding.tableId,sheetId:t.prismBinding.dataSheetId,
      datasetIds:t.prismBinding.datasetIds,analysisId:t.prismBinding.derivedFrequency.analysisId,
      settings:Shared.histFrequencyModel.effectiveFrequencyRecipe(p.config.frequency),
      defaultSettings:Shared.histFrequencyModel.createDefaultHistFrequencySettings(),
      verified:Shared.histFrequencyModel.verifySavedRawFrequencyViews(p,t.uiState?.table),
      data:p.dataViews.views.find(v=>v.computationKey==='hist:frequency-table').data.slice(1).map(row=>row.map(Number))};
  },{csv,id:source.id});
  expect(actual).toMatchObject({tableId:table.uid,sheetId,datasetIds:table.dataSets,analysisId:aid,data:expected});
  expect(actual.decoded).toHaveLength(50);
  expect(actual.decoded.at(-1)).toEqual(['']);
  expect(actual.rows).toEqual(actual.decoded);
  expect(actual.rowIds).toHaveLength(51);
  expect(new Set(actual.rowIds).size).toBe(51);
  expect(actual.settings).toEqual(actual.defaultSettings);
  expect(actual.verified).toHaveLength(1);
  expect(await fs.readFile(file)).toEqual(original);
});

// Native recipe transitions use ordinary controls and independent native
// result tables. Each case runs in an isolated browser context.
const frequencyRecipeCases=[
  ['base','first-center',10,null,false,'options'],
  ['base','last-center',null,70,false,'options'],
  ['base','both-centers',10,70,false,'options'],
  ['base','cumulative',null,null,true,'options'],
  ['base','first20',20,null,false,'transition'],
  ['base','last60',null,60,false,'transition'],
  ['base','both20-60',20,60,false,'transition'],
  ['first-center','first20',20,null,false,'transition'],
  ['last-center','last60',null,60,false,'transition'],
  ['both-centers','both20-60',20,60,false,'transition'],
  ['first-center','base',null,null,false,'transition'],
  ['both-centers','cumulative',null,null,true,'transition'],
  ['cumulative','base',null,null,false,'transition'],
  ['cumulative','both10-70',10,70,false,'transition'],
  ['base','off-lattice',13,null,false,'reject'],
  ['base','bin-count',null,null,false,'reject'],
  ['base','fraction-auto',null,null,false,'enum','fraction'],
  ['base','percent-auto',null,null,false,'enum','percent'],
  ['base','fraction-clipped',10,70,false,'enum','fraction'],
  ['base','percent-clipped',10,70,false,'enum','percent'],
  ['base','fraction-cumulative',null,null,true,'enum','fraction'],
  ['base','percent-cumulative',null,null,true,'enum','percent'],
  ['fraction-auto','count-auto',null,null,false,'relative','count'],
  ['percent-auto','count-auto',null,null,false,'relative','count'],
  ['fraction-auto','percent-auto',null,null,false,'relative','percent'],
  ['percent-auto','fraction-auto',null,null,false,'relative','fraction'],
  ['fraction-clipped','percent-clipped',10,70,false,'relative','percent'],
  ['percent-clipped','fraction-cumulative',null,null,true,'relative','fraction'],
  ['fraction-cumulative','percent-cumulative',null,null,true,'relative','percent'],
  ['percent-cumulative','count-cumulative',null,null,true,'relative','count'],
  ['base','width20',null,null,false,'width','count','width',20],
  ['base','width30',null,null,false,'width','count','width',30],
  ['base','width15',null,null,false,'width','count','width',15],
  ['base','width20-clipped',20,60,false,'width','count','width',20],
  ['base','exact',null,null,false,'width','count','exact',null],
  ['custom-width','width30',null,null,false,'width','count','width',30],
  ['custom-both','width20-auto',null,null,false,'width','count','width',20],
  ['custom-width','auto',null,null,false,'width','count','auto',null],
  ['custom-width','exact',null,null,false,'width','count','exact',null],
  ['exact','width30',null,null,false,'width','count','width',30],
  ['exact','auto',null,null,false,'width','count','auto',null],
  ['base','percent',null,null,false,'combined','percent','auto',null,45],
  ['base','fraction-clipped',10,70,false,'combined','fraction','auto',null,45],
  ['base','cumulative',null,null,true,'combined','count','auto',null,45],
  ['base','width30',null,null,false,'combined','count','width',30,45],
  ['base','exact',null,null,false,'combined','count','exact',null,45],
  ['fraction-clipped','percent-cumulative',null,null,true,'combined','percent','auto',null,45],
  ['percent-auto','count',null,null,false,'combined','count','auto',null,45],
  ['custom-width','width30',null,null,false,'combined','count','width',30,45],
  ['custom-width','auto',null,null,false,'combined','count','auto',null,45],
  ['exact','width20',null,null,false,'combined','count','width',20,45],
  ['base','off-lattice',13,null,false,'reject','count','auto',null,45],
  ['base','range-change',null,null,false,'reject','percent','auto',null,115],
  ['base--percent','count',null,null,false,'repeat','count'],
  ['base--fraction-clipped','percent-cumulative',null,null,true,'repeat','percent'],
  ['base--width30','width20',null,null,false,'repeat','count','width',20],
  ['base--cumulative','fraction',null,null,false,'repeat','fraction','auto',null,35],
  ['base--exact','width30',null,null,false,'repeat','count','width',30,35],
  ['custom-width--auto','exact',null,null,false,'repeat','count','exact',null,35],
  ['base--percent','count',null,null,false,'repeat-reject','count']
];
test.describe('native Histogram recipe transaction',()=>{
  test.describe.configure({mode:'parallel'});
  for(const [origin,target,first,last,cumulative,kind,tabulate='count',binning='auto',manualWidth=null,sourceEdit=null] of frequencyRecipeCases){
    const repeated=kind==='repeat'||kind==='repeat-reject';
    test((repeated?(kind==='repeat-reject'?'repeat partial-cache ':'repeat '):'')+
      (sourceEdit!==null?'combined ':'')+origin+' to '+target,async({page,browser,baseURL},testInfo)=>{
      const base=process.env.GRAPHITIX_PRISM_FREQUENCY_SOURCE_FIXTURE;
      const options=process.env.GRAPHITIX_PRISM_FREQUENCY_OPTIONS_DIR;
      const references=process.env.GRAPHITIX_PRISM_FREQUENCY_TRANSITION_DIR;
      const enums=process.env.GRAPHITIX_PRISM_FREQUENCY_ENUM_DIR;
      const relatives=process.env.GRAPHITIX_PRISM_FREQUENCY_RELATIVE_DIR;
      const widths=process.env.GRAPHITIX_PRISM_FREQUENCY_WIDTH_DIR;
      const combined=process.env.GRAPHITIX_PRISM_FREQUENCY_COMBINED_DIR;
      const repeatInputs=process.env.GRAPHITIX_PRISM_FREQUENCY_REPEAT_INPUT_DIR;
      const repeatReferences=process.env.GRAPHITIX_PRISM_FREQUENCY_REPEAT_REFERENCE_DIR;
      test.skip(repeated?
        (externalFixtureUnavailable('GRAPHITIX_PRISM_FREQUENCY_REPEAT_INPUT_DIR',repeatInputs)
        ||externalFixtureUnavailable('GRAPHITIX_PRISM_FREQUENCY_REPEAT_REFERENCE_DIR',repeatReferences)):
        (privateWitnessUnavailable('GRAPHITIX_PRISM_FREQUENCY_SOURCE_FIXTURE')
        ||externalFixtureUnavailable('GRAPHITIX_PRISM_FREQUENCY_OPTIONS_DIR',options)
        ||externalFixtureUnavailable('GRAPHITIX_PRISM_FREQUENCY_TRANSITION_DIR',references)
        ||(['enum','relative','width','combined'].includes(kind)&&externalFixtureUnavailable('GRAPHITIX_PRISM_FREQUENCY_ENUM_DIR',enums))
        ||(kind==='relative'&&externalFixtureUnavailable('GRAPHITIX_PRISM_FREQUENCY_RELATIVE_DIR',relatives))
        ||(kind==='width'&&externalFixtureUnavailable('GRAPHITIX_PRISM_FREQUENCY_WIDTH_DIR',widths))
        ||(kind==='combined'&&externalFixtureUnavailable('GRAPHITIX_PRISM_FREQUENCY_COMBINED_DIR',combined))),
        '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires native frequency recipe witnesses');
      test.setTimeout(120000);
      const inputFile=repeated?path.join(repeatInputs,'combined-'+origin+'.prism'):
        origin==='base'?base:path.join(['relative','width','combined'].includes(kind)?enums:options,origin+'-forced-reopen.prism');
      const originalInput=await fs.readFile(inputFile);
      let file=inputFile;
      if(kind==='repeat-reject'){
        // One unexpected cache member is enough to make this otherwise
        // fully invalidated owner unsafe. Do not alter the actual witness.
        const partial=await JSZip.loadAsync(originalInput,{checkCRC32:true});
        const document=JSON.parse(await partial.file('document.json').async('string'));
        const name='analyses/'+document.sheets.analyses[0]+'/parameters.dt';
        expect(partial.file(name)).toBeNull();
        partial.file(name,new Uint8Array([1]));
        file=testInfo.outputPath('partial-cache.prism');
        await fs.mkdir(path.dirname(file),{recursive:true});
        await fs.writeFile(file,await partial.generateAsync({type:'nodebuffer'}));
      }
      const original=await fs.readFile(file);
      await load(page,file);
      const source=(await owners(page)).find(t=>t.type==='hist');
      expect(source).toBeTruthy();
      await activate(page,source);
      const inspect=()=>page.evaluate(()=>{
        const t=Main.session.getActiveTab(),p=t.payload;
        return {settings:p.config.frequency,effective:Shared.histFrequencyModel.effectiveFrequencyRecipe(p.config.frequency),
          verified:Shared.histFrequencyModel.verifySavedRawFrequencyViews(p,t.uiState?.table),
          data:p.dataViews.views.find(v=>v.computationKey==='hist:frequency-table')?.data};
      });
      const before=await inspect();
      expect(before.verified).toHaveLength(1);
      if(sourceEdit!==null){
        const bodyRow=await page.evaluate(()=>1-Number(Shared.hot.getOwnedTable(Main.session.getActiveTab()).getSettings().fixedRowsTop||0));
        const cell=page.locator('#histHot .ag-center-cols-container .ag-row[row-index="'+bodyRow+'"] .ag-cell[col-id="c0"]');
        await expect(cell).toHaveText(String(source.data[1][0]));
        await cell.dblclick();await expect(cell).toHaveClass(/ag-cell-inline-editing/);
        const editor=cell.locator('input');await editor.fill(String(sourceEdit));await editor.press('Enter');
        await expect.poll(()=>page.evaluate(()=>Number(Main.session.getActiveTab().payload.data[1][0]))).toBe(sourceEdit);
        await activate(page,source);
      }
      const panel=page.locator('#histPage');
      await panel.getByRole('tab',{name:'General',exact:true}).click();
      if(target==='bin-count'){
        await panel.locator('#histBinningMode').selectOption('count');
      }else{
        await panel.locator('#histFrequencyTabulateMode').selectOption(tabulate);
        await panel.locator('#histFrequencyCreateMode').selectOption('frequency');
        await panel.locator('#histBinningMode').selectOption(binning==='exact'?'auto':binning);
        if(binning==='width'){
          const width=panel.locator('#histBinWidth');
          await width.fill(String(manualWidth));await width.press('Tab');
        }
        for(const [name,value] of [['First',first],['Last',last]]){
          const auto=panel.locator('#hist'+name+'BinCenterAuto');
          await auto.setChecked(value===null);
          if(value!==null){
            const center=panel.locator('#hist'+name+'BinCenter');
            await center.fill(String(value));await center.press('Tab');
          }
        }
        if(binning==='exact') await panel.locator('#histBinningMode').selectOption('exact');
        if(cumulative) await panel.locator('#histFrequencyCreateMode').selectOption('cumulative');
      }
      if(kind==='reject'||kind==='repeat-reject'){
        await expect.poll(async()=>{const state=await inspect();return target==='bin-count'?state.settings.binningMode:
          target==='range-change'||kind==='repeat-reject'?state.settings.tabulateMode:state.settings.firstCenter;})
          .toBe(target==='bin-count'?'count':kind==='repeat-reject'?'count':target==='range-change'?'percent':first);
        await activate(page,source);
        const blocked=await preflight(page);
        expect(blocked.status,JSON.stringify(blocked.result)).not.toBe('ready');
        expect(blocked.patches??[]).toEqual([]);
        if(kind==='repeat-reject'){
          expect(JSON.stringify(blocked.result)).toContain('incomplete');
        }
        expect(await fs.readFile(file)).toEqual(original);
        expect(await fs.readFile(inputFile)).toEqual(originalInput);
        return;
      }
      const expected={createMode:cumulative?'cumulative':'frequency',tabulateMode:tabulate,binningMode:binning,manualBinWidth:manualWidth,
        firstCenterAuto:first===null,firstCenter:first,lastCenterAuto:last===null,lastCenter:last};
      await expect.poll(async()=>{const state=await inspect();return state.verified.length?state.effective:null;},{timeout:20000}).toEqual(expected);
      const after=await inspect();
      const referenceFile=repeated?path.join(repeatReferences,origin+'--repeat-'+target+'-forced-reopen.prism'):
        kind==='options'?path.join(options,target+'-forced-reopen.prism'):
        kind==='enum'?path.join(enums,target+'-forced-reopen.prism'):
          path.join(kind==='relative'?relatives:kind==='width'?widths:kind==='combined'?combined:references,origin+'--'+target+'-forced-reopen.prism');
      const reference=await JSZip.loadAsync(await fs.readFile(referenceFile),{checkCRC32:true});
      const a=await JSZip.loadAsync(original,{checkCRC32:true});
      const read=async(z,n)=>JSON.parse(await z.file(n).async('string'));
      const document=await read(a,'document.json');
      const aid=document.sheets.analyses[0],prefix='analyses/'+aid+'/';
      const sheet=await read(a,prefix+'sheet.json');
      const cacheMembers=[prefix+'results.json',prefix+'parameters.dt'];
      let expectedRows;
      for(const ref of sheet.resultSheets){
        const view=await read(reference,prefix+'result_sheets/'+ref.uid+'.json');
        const table=(await read(reference,'data/sheets/'+view.dataSheet+'/sheet.json')).table;
        const oldView=await read(a,prefix+'result_sheets/'+ref.uid+'.json');
        const oldTable=(await read(a,'data/sheets/'+oldView.dataSheet+'/sheet.json')).table;
        // Native recalculation may allocate a fresh private table UUID.
        // Removal authority comes from the original archive, while the
        // separately regenerated reference supplies only expected results.
        for(const member of ['content.json','data.csv','data.dt']) cacheMembers.push('data/tables/'+oldTable.uid+'/'+member);
        if(ref.title==='Frequency distribution'){
          const csv=await reference.file('data/tables/'+table.uid+'/data.csv').async('string');
          expectedRows=csv.trim().split(/\r?\n/).map(row=>row.split(',').slice(1).map(Number));
        }
      }
      expect(cacheMembers.every(name=>repeated?!a.file(name):!!a.file(name))).toBe(true);
      const removed=repeated?[]:cacheMembers;
      const actualRows=after.data.slice(1).map(row=>row.map(Number));
      expect(actualRows).toHaveLength(expectedRows.length);
      actualRows.forEach((row,i)=>{
        expect(row[0]).toBe(expectedRows[i][0]);
        if(tabulate==='count') expect(row[1]).toBe(expectedRows[i][1]);
        else expect(row[1]).toBeCloseTo(expectedRows[i][1],12);
      });
      const checked=await preflight(page);
      expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
      expect(checked.patches.filter(item=>item.kind==='analysis-transition').map(item=>item.name).sort())
        .toEqual([...removed,prefix+'parameters.json'].sort());
      const sourceCsv='data/tables/'+source.tableId+'/data.csv';
      expect(checked.patches.filter(item=>item.kind==='table-data').map(item=>item.name))
        .toEqual(sourceEdit===null?[]:[sourceCsv]);
      await installPrismCopyProbe(page,'frequencyRecipe',original.toString('base64'),path.basename(file));
      await panel.getByRole('button',{name:'Save changes',exact:true}).click();
      const candidate=await exportPrismCopy(page,'frequencyRecipe');
      const b=await JSZip.loadAsync(candidate,{checkCRC32:true});
      const members=z=>Object.keys(z.files).filter(n=>!z.files[n].dir).sort();
      expect(members(b)).toEqual(members(a).filter(n=>!removed.includes(n)));
      for(const n of members(b)){
        if(n===prefix+'parameters.json') expect(await read(b,n)).toEqual(await read(reference,n));
        else if(sourceEdit!==null&&n===sourceCsv){
          const beforeRows=(await a.file(n).async('string')).trim().split(/\r?\n/);
          const editedRows=(await b.file(n).async('string')).trim().split(/\r?\n/);
          expect(Number(editedRows[0])).toBe(sourceEdit);
          expect(editedRows.slice(1)).toEqual(beforeRows.slice(1));
        }else expect(await b.file(n).async('nodebuffer'),n).toEqual(await a.file(n).async('nodebuffer'));
      }
      const out=process.env.GRAPHITIX_PRISM_FREQUENCY_RECIPE_OUTPUT||testInfo.outputPath('frequency-recipe');
      await fs.mkdir(out,{recursive:true});
      const copy=path.join(out,repeated?'repeat-'+origin+'--'+target+'.prism':
        (sourceEdit!==null?'combined-':'')+origin+'--'+target+'.prism');
      await fs.writeFile(copy,candidate);
      if((repeated&&['base--percent','base--cumulative'].includes(origin))||
        (origin==='base'&&(sourceEdit===null?['cumulative','percent-cumulative','exact','width30'].includes(target):target==='percent'))){
        const context=await browser.newContext({baseURL});
        try{
          const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
          const restored=await context.newPage();await installLocalCdnOverrides(restored);await restored.goto('/index.html');
          await openWorkspaceArchiveBuffer(restored,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'hist'});
          await waitForDocumentOpenComplete(restored);
          const owner=(await owners(restored)).find(t=>t.type==='hist');
          await activate(restored,owner);
          const restoredCheck=await preflight(restored);
          expect(restoredCheck.status,JSON.stringify(restoredCheck.result)).toBe('ready');
          expect(restoredCheck.hash).toBe(checked.hash);
          const imported=await context.newPage();await load(imported,copy);
          const importedOwner=(await owners(imported)).find(t=>t.type==='hist');
          await activate(imported,importedOwner);
          const state=await imported.evaluate(()=>{
            const t=Main.session.getActiveTab();
            return {settings:t.payload.config.frequency,data:t.payload.dataViews.views.find(v=>v.computationKey==='hist:frequency-table')?.data};
          });
          expect(state.settings).toEqual(expected);
          expect(state.data.slice(1).map(row=>row.map(Number))).toEqual(actualRows);
        }finally{await context.close();}
      }
      expect(await fs.readFile(file)).toEqual(original);
    });
  }
});

test.describe('native Survival source transaction',()=>{
  test.describe.configure({mode:'parallel'});
  const cases=[
    ['event-to-censor',[[0,2,'0']]],
    ['censor-to-event',[[2,2,'1']]],
    ['time-change',[[0,1,'78.25']]],
    ['time-and-event',[[0,1,'78.25'],[0,2,'0']]],
    ['event-to-censor',[[2,2,'1']],true],
    ['censor-to-event',[[0,1,'79.5']],true],
    ['time-change',[[0,2,'0']],true],
    ['time-and-event',[[0,1,'80.25'],[2,2,'1']],true],
    ['invalid-event',[[0,2,'2']]],
    ['range-change',[[0,1,'99999']]]
  ];
  for(const [name,edits,repeated=false] of cases) test((repeated?'repeat ':'')+name,async({page,browser,baseURL},testInfo)=>{
    const refs=repeated?process.env.GRAPHITIX_PRISM_SOURCE_NEXT_WAVE_REFERENCE_DIR:
      process.env.GRAPHITIX_PRISM_SURVIVAL_SOURCE_REFERENCE_DIR;
    const repeatInputs=process.env.GRAPHITIX_PRISM_SURVIVAL_REPEAT_INPUT_DIR;
    test.skip(repeated&&externalFixtureUnavailable('GRAPHITIX_PRISM_SURVIVAL_REPEAT_INPUT_DIR',repeatInputs),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Requires prior production Survival copies');
    test.skip(repeated
      ?externalFixtureUnavailable('GRAPHITIX_PRISM_SOURCE_NEXT_WAVE_REFERENCE_DIR',refs)
      :externalFixtureUnavailable('GRAPHITIX_PRISM_SURVIVAL_SOURCE_REFERENCE_DIR',refs),
      '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Requires native Survival source references');
    test.setTimeout(120000);
    const file=repeated?path.join(repeatInputs,name+'.prism'):path.join(root,'matched-pzfx/survival-line-1pt-20261026.prism');
    const original=await fs.readFile(file),zip=await JSZip.loadAsync(original,{checkCRC32:true});
    const read=async(z,n)=>JSON.parse(await z.file(n).async('string'));
    const document=await read(zip,'document.json'),aid=document.sheets.analyses[0];
    const resultName='analyses/'+aid+'/results.json';
    await load(page,file);
    const owner=(await owners(page)).find(t=>t.type==='survival');
    expect(owner?.proof).toBe(true);
    await activate(page,owner);
    const width=owner.projection.width;
    for(const [r,c,v] of edits){
      const index=(r+1)*width+c;
      const matches=owner.projection.cells.flatMap((row,vr)=>row.flatMap((cell,vc)=>cell===index?[[vr,vc]]:[]));
      expect(matches).toHaveLength(1);
      const [vr,vc]=matches[0];
      const bodyRow=await page.evaluate(vr=>vr-Number(Shared.hot.getOwnedTable(Main.session.getActiveTab()).getSettings().fixedRowsTop||0),vr);
      const cell=page.locator('#survivalHot .ag-center-cols-container .ag-row[row-index="'+bodyRow+'"] .ag-cell[col-id="c'+vc+'"]');
      await expect(cell).toHaveText(String(owner.data[vr][vc]));
      await cell.dblclick();await expect(cell).toHaveClass(/ag-cell-inline-editing/);
      const editor=cell.locator('input');await editor.fill(v);await editor.press('Enter');
      await expect.poll(()=>page.evaluate(([r,c])=>String(Main.session.getActiveTab().payload.data[r][c]),[vr,vc])).toBe(v);
    }
    await activate(page,owner);
    if(name==='invalid-event'||name==='range-change'){
      const check=await preflight(page);
      expect(check.status,JSON.stringify(check.result)).not.toBe('ready');
      expect(check.patches??[]).toEqual([]);
      expect(await fs.readFile(file)).toEqual(original);return;
    }
    const panel=page.locator('#survivalPage');
    await panel.locator('#survivalComputeStats').click();
    const reference=await JSZip.loadAsync(await fs.readFile(path.join(refs,(repeated?'survival-':'')+name+'-forced-reopen.prism')),{checkCRC32:true});
    const expected=(await read(reference,resultName)).content.curveComparison;
    await expect.poll(()=>page.evaluate(id=>{
      const s=Components.survival.__testHooks.getSession(id,{create:false})?.state?.lastSummary;
      return s?.statisticsCalculated===true?[s.logRank?.p,s.logRankWilcoxon?.p]:null;
    },owner.id)).toEqual([expect.closeTo(expected.logrankMantelCoxTest.pValue.value,10),
      expect.closeTo(expected.gehanBreslowWilcoxonTest.pValue.value,10)]);
    const check=await preflight(page);
    expect(check.status,JSON.stringify(check.result)).toBe('ready');
    const csvName='data/tables/'+owner.tableId+'/data.csv';
    expect(!!zip.file(resultName)).toBe(!repeated);
    expect(check.patches.map(p=>p.name).sort()).toEqual((repeated?[csvName]:[csvName,resultName]).sort());
    await installPrismCopyProbe(page,'survivalSource',original.toString('base64'),path.basename(file));
    await panel.getByRole('button',{name:'Save changes',exact:true}).click();
    const candidate=await exportPrismCopy(page,'survivalSource');
    const saved=await JSZip.loadAsync(candidate,{checkCRC32:true});
    const members=z=>Object.keys(z.files).filter(n=>!z.files[n].dir).sort();
    expect(members(saved)).toEqual(members(zip).filter(n=>n!==resultName));
    expect(await saved.file(csvName).async('string')).toBe(await reference.file(csvName).async('string'));
    for(const n of members(saved).filter(n=>n!==csvName)){
      expect((await saved.file(n).async('nodebuffer')).equals(await zip.file(n).async('nodebuffer')),n).toBe(true);
    }
    const out=process.env.GRAPHITIX_PRISM_SURVIVAL_SOURCE_OUTPUT||testInfo.outputPath('survival');
    await fs.mkdir(out,{recursive:true});
    const copy=path.join(out,(repeated?'repeat-':'')+name+'.prism');await fs.writeFile(copy,candidate);
    if(name==='time-and-event'){
      const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
      const context=await browser.newContext({baseURL});
      try{
        const restored=await context.newPage();await installLocalCdnOverrides(restored);await restored.goto('/index.html');
        await openWorkspaceArchiveBuffer(restored,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'survival'});
        await waitForDocumentOpenComplete(restored);
        await activate(restored,(await owners(restored)).find(t=>t.type==='survival'));
        const replay=await preflight(restored);
        expect(replay.status,JSON.stringify(replay.result)).toBe('ready');expect(replay.hash).toBe(check.hash);
      }finally{await context.close();}
    }
    expect(await fs.readFile(file)).toEqual(original);
  });
});

test('native Column Statistics with an unsupported sibling analysis blocks source copy',async({page})=>{
  const key='GRAPHITIX_PRISM_COLUMN_STATISTICS_FIXTURE';
  test.skip(privateWitnessUnavailable(key),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires native mixed Column Statistics witness');
  test.setTimeout(120000);
  const file=process.env[key],original=await fs.readFile(file);
  await load(page,file);
  const source=(await owners(page)).find(t=>t.type==='box'&&t.tableId==='81A5228E-E186-498F-AF07-49408908D6A5'&&t.proof);
  expect(source).toBeTruthy();
  await activate(page,source);
  const aid='EEDEF96C-6C9C-4B62-8F86-E5F4BECAFF37',outlier='42096F8E-A59A-4CA6-930D-652B32B0F373';
  const imported=await page.evaluate(()=>{
    const c=Main.session.getActiveTab().payload.config;
    return {selected:c.prismImportedAnalysisId,analyses:c.prismAnalyses.map(a=>({id:a.id,status:a.status}))};
  });
  expect(imported.selected).toBeNull();
  expect(imported.analyses).toEqual(expect.arrayContaining([{id:aid,status:'supported'},{id:outlier,status:'unsupported'}]));
  const old=Number(source.data[1][0]),value=old+10;
  expect(old).toBe(54);
  const bodyRow=await page.evaluate(()=>1-Number(Shared.hot.getOwnedTable(Main.session.getActiveTab()).getSettings().fixedRowsTop||0));
  const cell=page.locator('#boxPage .ag-center-cols-container .ag-row[row-index="'+bodyRow+'"] .ag-cell[col-id="c0"]');
  await expect(cell).toHaveText(String(old));
  await cell.dblclick();
  await expect(cell).toHaveClass(/ag-cell-inline-editing/);
  const editor=cell.locator('input');
  await editor.fill(String(value));
  await editor.press('Enter');
  await expect.poll(()=>page.evaluate(()=>Number(Main.session.getActiveTab().payload.data[1][0]))).toBe(value);
  const blocked=await preflight(page);
  expect(blocked.status,JSON.stringify(blocked.result)).not.toBe('ready');
  expect(blocked.patches??[]).toEqual([]);
  expect(blocked.result?.changes).toEqual(expect.arrayContaining([
    expect.objectContaining({reason:'native-analysis-dependency-stale',impactedAnalyses:expect.arrayContaining([aid,outlier])})
  ]));
  expect(await fs.readFile(file)).toEqual(original);
});

for(const profile of ['initial','repeat','repeat-first','repeat-two']) {
const repeated=profile!=='initial',qualifiedRepeat=profile.startsWith('repeat-');
test(qualifiedRepeat?'native Column Statistics qualified '+profile+' source copy':repeated?'native Column Statistics repeat source copy retains private report ownership':'native Column Statistics source copy retains private report ownership',async({page},testInfo)=>{
  const key=repeated?'GRAPHITIX_PRISM_COLUMN_STATISTICS_REPEAT_FIXTURE':'GRAPHITIX_PRISM_COLUMN_STATISTICS_ISOLATED_FIXTURE';
  const folder=process.env.GRAPHITIX_PRISM_COLUMN_STATISTICS_REPEAT_REFERENCE_DIR;
  test.skip(qualifiedRepeat?externalFixtureUnavailable('GRAPHITIX_PRISM_COLUMN_STATISTICS_REPEAT_REFERENCE_DIR',folder):privateWitnessUnavailable(key),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires isolated native Column Statistics witness');
  test.setTimeout(120000);
  const witnessName='column-statistics-'+profile;
  const witness=qualifiedRepeat?JSON.parse(await fs.readFile(path.join(folder,'qualification-inputs.json'),'utf8'))[witnessName]:null;
  const file=qualifiedRepeat?witness.source:process.env[key],original=await fs.readFile(file);
  const native=await JSZip.loadAsync(original,{checkCRC32:true});
  const read=async(name)=>JSON.parse(await native.file(name).async('string'));
  const document=await read('document.json');
  const uid=ref=>typeof ref==='string'?ref:ref.uid;
  const analyses=await Promise.all(document.sheets.analyses.map(ref=>read('analyses/'+uid(ref)+'/sheet.json')));
  const candidates=analyses.filter(a=>a.analysisClass==='COLUMN_STATISTICS');
  expect(candidates).toHaveLength(1);
  const analysis=candidates[0],aid=analysis.uid,sheetId=uid(analysis.inputSheets[0]);
  const resultMember='analyses/'+aid+'/results.json';
  expect(!!native.file(resultMember)).toBe(!repeated);
  const table=(await read('data/sheets/'+sheetId+'/sheet.json')).table;
  const ids=analysis.inputDataSets.map(uid);
  expect(ids).toEqual(table.dataSets);
  expect(ids).toHaveLength(3);
  const affected=analyses.filter(a=>a.inputSheets.some(ref=>uid(ref)===sheetId)||a.inputDataSets.some(ref=>ids.includes(uid(ref))));
  expect(affected.map(a=>a.uid)).toEqual([aid]);
  await load(page,file);
  const sources=(await owners(page)).filter(t=>t.type==='box'&&t.tableId===table.uid&&t.proof);
  expect(sources).toHaveLength(1);
  const source=sources[0];
  await activate(page,source);
  const inspect=()=>page.evaluate(aid=>{
    const t=Main.session.getActiveTab(),v=t.payload.dataViews?.views?.find(x=>x.computationKey==='prism:column-statistics:'+aid);
    return {selected:t.payload.config.prismImportedAnalysisId,ids:Shared.prismDocument.verifySavedColumnStatisticsViews(t.payload,{uiState:t.uiState}),
      proof:t.prismBinding.savebackProof?.verifiedPrimaryViewDefinitionHash,data:v?.data};
  },aid);
  const before=await inspect();
  expect(before.selected).toBe(aid);
  expect(before.ids).toHaveLength(1);
  expect(before.proof).toMatch(/^[a-f0-9]{64}$/);
  const old=Number(source.data[1][0]),value=old+10;
  expect(Number.isFinite(old)).toBe(true);
  const offset=Number(!!table.rowTitlesDataSet);
  const edits=qualifiedRepeat?witness.source_edits.map(([r,c,prior,next])=>[r+1,c-offset,Number(prior),Number(next)]):[[1,0,old,value]];
  for(const [row,col,prior,next] of edits){
    expect(Number(source.data[row][col])).toBe(prior);
    const bodyRow=await page.evaluate(row=>row-Number(Shared.hot.getOwnedTable(Main.session.getActiveTab()).getSettings().fixedRowsTop||0),row);
    const cell=page.locator('#boxPage .ag-row[row-index="'+bodyRow+'"] .ag-cell[col-id="c'+col+'"]:visible');
    await expect(cell).toHaveText(String(prior));
    await cell.dblclick();
    await expect(cell).toHaveClass(/ag-cell-inline-editing/);
    const editor=cell.locator('input');
    await editor.fill(String(next));
    await editor.press('Enter');
    await expect.poll(()=>page.evaluate(([r,c])=>Number(Main.session.getActiveTab().payload.data[r][c]),[row,col])).toBe(next);
  }
  await expect.poll(async()=>(await inspect()).ids).toEqual(before.ids);
  const after=await inspect();
  expect(after.data).not.toEqual(before.data);
  const checked=await preflight(page);
  expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
  expect(checked.patches.filter(item=>item.kind==='analysis-result-invalidation').map(item=>item.name))
    .toEqual(repeated?[]:[resultMember]);
  expect(checked.plan.invalidatedAnalyses).toContain(aid);
  expect(checked.patches.filter(item=>item.kind==='analysis-materialized-invalidation'||item.kind==='graph')).toEqual([]);
  await installPrismCopyProbe(page,'columnStatisticsCopy',original.toString('base64'),path.basename(file));
  const panel=page.locator('#boxPage');
  await panel.getByRole('tab',{name:'General',exact:true}).click();
  await panel.getByRole('button',{name:'Save changes',exact:true}).click();
  const candidate=await exportPrismCopy(page,'columnStatisticsCopy');
  const a=await JSZip.loadAsync(original,{checkCRC32:true}),b=await JSZip.loadAsync(candidate,{checkCRC32:true});
  const members=zip=>Object.keys(zip.files).filter(name=>!zip.files[name].dir).sort();
  expect(members(b)).toEqual(members(a).filter(name=>name!==resultMember));
  const changed=[];
  for(const name of members(b)){
    if(!(await b.file(name).async('nodebuffer')).equals(await a.file(name).async('nodebuffer')))changed.push(name);
  }
  const csvName='data/tables/'+source.tableId+'/data.csv';
  expect(changed).toEqual([csvName]);
  if(qualifiedRepeat){
    const ref=await JSZip.loadAsync(await fs.readFile(path.join(folder,witnessName+'-forced-reopen.prism')),{checkCRC32:true});
    const rows=z=>z.file(csvName).async('string').then(s=>s.replace(/^\uFEFF/,'').trimEnd().split(/\r?\n/).map(row=>row.split(',')));
    const actual=await rows(b),expected=await rows(ref),prior=await rows(a);
    const editedCells=new Set(witness.source_edits.map(([r,c])=>r+':'+c));
    expect(actual.length).toBe(expected.length);
    for(let r=0;r<actual.length;r++)for(let c=0;c<actual[r].length;c++){
      if(editedCells.has(r+':'+c))expect(Number(actual[r][c])).toBe(Number(expected[r][c]));
      else expect(actual[r][c]).toBe(prior[r][c]);
    }
  }
  expect(await fs.readFile(file)).toEqual(original);
  const out=process.env[repeated?'GRAPHITIX_PRISM_COLUMN_STATISTICS_REPEAT_OUTPUT':'GRAPHITIX_PRISM_COLUMN_STATISTICS_OUTPUT']||testInfo.outputPath('column-statistics-copy');
  await fs.mkdir(out,{recursive:true});
  const base=qualifiedRepeat?witnessName:'mounted';
  await fs.writeFile(path.join(out,base+'.prism'),candidate);
  await fs.writeFile(path.join(out,base+'-report.json'),JSON.stringify({analysisId:aid,data:after.data,old,value,edits}));
});
}

test('native Grouped disconnected mean SD points render in three layouts and both orientations',async({page})=>{
  const key='GRAPHITIX_PRISM_GROUPED_POINT_FIXTURE';
  test.skip(privateWitnessUnavailable(key),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires native Grouped point witness');
  test.setTimeout(150000);
  await load(page,process.env[key]);
  for(const [id,flipAxes,groupLayout] of [["183620EC-C26A-4A53-964D-1618D7CBA9CD", false, "interleaved"], ["D2A30AE6-75FB-4761-9543-0FB6D51143CF", false, "separated"], ["544A1195-4C9B-4812-B76A-E0527282DA51", true, "interleaved"], ["FE8D4B0C-9237-445D-90B3-B09BAC697525", true, "separated"], ["3AFE9185-8632-416D-A9D7-EC820D33EF63", false, "superimposed"], ["077547E7-2227-4461-B3EC-57DC776D9867", true, "superimposed"]]){
    const owner=(await owners(page)).find(item=>item.graphId===id);
    expect(owner).toBeTruthy();
    await activate(page,owner);
    const result=await page.evaluate(()=>{
      const config=Main.session.getActiveTab().payload.config,root=document.querySelector('#boxPage');
      const groups=[...root.querySelectorAll('g[data-summary="mean-sd"][data-trace]')];
      return {graphType:config.graphType,flipAxes:config.flipAxes,groupLayout:config.groupLayout,pointPlot:config.pointPlot,
        marks:groups.map(g=>({symbols:g.querySelectorAll('[data-box-summary-symbol="1"]').length,intervals:g.querySelectorAll('[data-summary-line="1"]').length})),
        observations:root.querySelectorAll('[data-export-layer="box-points"] :is(circle,rect,path):not([data-point-proxy="1"])').length};
    });
    expect(result.graphType).toBe('point');
    expect(result.flipAxes).toBe(flipAxes);
    expect(result.groupLayout).toBe(groupLayout);
    expect(result.pointPlot).toEqual({summary:'mean-sd',center:'symbol',observations:false,errorMode:'both'});
    expect(result.marks.length).toBeGreaterThan(0);
    for(const mark of result.marks){expect(mark.symbols).toBe(1);expect(mark.intervals).toBeGreaterThanOrEqual(1);}
    expect(result.observations).toBe(0);
  }
});

for(const spec of [
  {kind:'column',key:'GRAPHITIX_PRISM_COLUMN_POINT_FIXTURE',ids:['EB986608-6FE6-4E16-BEDE-B86129444A5D','E0B5D430-B4DB-439E-898F-9C5F60E755F5']},
  {kind:'grouped',key:'GRAPHITIX_PRISM_GROUPED_POINT_FIXTURE',ids:['183620EC-C26A-4A53-964D-1618D7CBA9CD','D2A30AE6-75FB-4761-9543-0FB6D51143CF','544A1195-4C9B-4812-B76A-E0527282DA51','FE8D4B0C-9237-445D-90B3-B09BAC697525']},
  {kind:'grouped-superimposed',key:'GRAPHITIX_PRISM_GROUPED_POINT_FIXTURE',ids:['3AFE9185-8632-416D-A9D7-EC820D33EF63','077547E7-2227-4461-B3EC-57DC776D9867']},
  {kind:'grouped-connected',key:'GRAPHITIX_PRISM_GROUPED_POINT_FIXTURE',ids:['D8941807-95F0-4DEC-B93A-BED478853BC4','EA14BB46-C64F-406C-8713-72CB226CF886']},
  {kind:'grouped-connected-style',connection:true,key:'GRAPHITIX_PRISM_GROUPED_POINT_FIXTURE',ids:['D8941807-95F0-4DEC-B93A-BED478853BC4','EA14BB46-C64F-406C-8713-72CB226CF886']},
  {kind:'grouped-raw-superimposed',raw:true,key:'GRAPHITIX_PRISM_GROUPED_STRIP_FIXTURE',ids:['EC3042B2-D81E-4AAC-AA08-0EC7F0D69A2D']}
]){
  test((spec.raw?'native Strip median':'native Point '+(spec.connection?'connection':'interval'))+' combined copy '+spec.kind,async({page,browser,baseURL})=>{
    test.skip(privateWitnessUnavailable(spec.key),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires native Point witness');
    test.setTimeout(120000);
    page.setDefaultTimeout(12000);
    const file=process.env[spec.key],original=await fs.readFile(file);
    await load(page,file);
    const baseline=await owners(page),edits=[];
    const summaryGroupSelector='#boxPage g[data-summary="'+(spec.raw?'median-point':'mean-sd')+'"][data-trace]';
    const intervalSelector=summaryGroupSelector+' [data-summary-line="1"]';
    const selector=spec.connection?'#boxPlot [data-box-summary-connections="1"]':intervalSelector;
    const styleMarks=(page,selector)=>page.locator(selector).evaluateAll(nodes=>nodes.map(n=>({
      stroke:n.getAttribute('stroke').toLowerCase(),width:Number(n.getAttribute('stroke-width'))
    })));
    for(const id of spec.ids){
      const owner=baseline.find(t=>t.graphId===id);
      expect(owner?.proof).toBe(true);
      await activate(page,owner);
      const mark=page.locator(selector).first();
      await expect(mark).toBeAttached();
      const intervals=spec.connection?await styleMarks(page,intervalSelector):null;
      if(spec.connection) await expect(page.locator(selector)).toHaveCount(4);
      // A horizontal SVG median line has a zero-height geometric bounding
      // box; Playwright visibility is not a painted-stroke assertion.
      if(spec.raw){
        expect(await mark.evaluate(n=>({display:getComputedStyle(n).display,
          visibility:getComputedStyle(n).visibility,stroke:getComputedStyle(n).stroke,
          width:parseFloat(getComputedStyle(n).strokeWidth)}))).toMatchObject({
          display:'inline',visibility:'visible',stroke:'rgb(0, 0, 0)'});
        expect(await mark.evaluate(n=>parseFloat(getComputedStyle(n).strokeWidth))).toBeGreaterThan(0);
      }else await expect(page.locator(summaryGroupSelector).first()).toBeVisible();
      if(spec.raw){
        const config=await page.evaluate(()=>Main.session.getActiveTab().payload.config);
        expect(config.graphType).toBe('strip');
        expect(config.groupLayout).toBe('superimposed');
        expect(config.stripObservations).toBe(true);
        expect(config.summaryCenter).toBe('line');
        await expect(page.locator(summaryGroupSelector)).toHaveCount(16);
        await expect(page.locator('#boxPlot [data-box-point-interaction][data-point-cx][data-point-cy]')).toHaveCount(128);
      }
      expect(await mark.evaluate(n=>n.getTotalLength())).toBeGreaterThan(0);
      const before=await mark.evaluate(n=>({stroke:n.getAttribute('stroke'),width:Number(n.getAttribute('stroke-width'))}));
      const color=spec.connection?(id===spec.ids[0]?'#C00000':'#0070C0')
        :before.stroke.toLowerCase()==='#c00000'?'#0070C0':'#C00000';
      const width=await page.evaluate(old=>{
        const px=Shared.prismCapabilities.strokeWidthToCssPixels;
        return Math.abs(old-px(2))<0.001?px(3):px(2);
      },before.width);
      await mark.dispatchEvent('click');
      const controls=page.locator('.additional-line-controls-panel[data-open="1"]:visible');
      await expect(controls).toBeVisible();
      const chip=controls.locator('button[title*="edit line color"]').first();
      await chip.click();
      await page.locator('.shared-color-picker[data-visible="1"] [data-color="'+color+'"]').first().click();
      await page.keyboard.press('Escape');
      const input=controls.locator('input[type="number"]').first();
      await input.evaluate((el,v)=>{el.value=String(v);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));},width);
      await page.keyboard.press('Escape');
      await expect.poll(()=>mark.evaluate(n=>n.getAttribute('stroke').toLowerCase())).toBe(color.toLowerCase());
      await expect.poll(()=>mark.evaluate(n=>Number(n.getAttribute('stroke-width')))).toBeCloseTo(width,5);
      if(spec.connection){
        expect(await styleMarks(page,selector)).toEqual(Array(4).fill({stroke:color.toLowerCase(),width}));
        expect(await styleMarks(page,intervalSelector)).toEqual(intervals);
      }
      edits.push({id,color,width,...(spec.connection?{intervals}:{})});
    }
    const source=baseline.find(t=>t.graphId===spec.ids[0]);
    await activate(page,source);
    const checked=await preflight(page);
    expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
    expect(checked.plan.patchOperations.map(op=>({kind:op.kind,graphId:op.graphId}))).toEqual(expect.arrayContaining(spec.ids.map(id=>({kind:'graph',graphId:id}))));
    expect(checked.plan.patchOperations).toHaveLength(spec.ids.length);
    await installPrismCopyProbe(page,'pointCopy',original.toString('base64'),path.basename(file));
    const panel=page.locator('#boxPage');
    await panel.getByRole('tab',{name:'General',exact:true}).click();
    await panel.getByRole('button',{name:'Save changes',exact:true}).click();
    const candidate=await exportPrismCopy(page,'pointCopy');
    const before=await JSZip.loadAsync(original,{checkCRC32:true}),after=await JSZip.loadAsync(candidate,{checkCRC32:true});
    expect(Object.keys(after.files).sort()).toEqual(Object.keys(before.files).sort());
    const changes=[];
    for(const [name,entry] of Object.entries(after.files)){
      if(!entry.dir&&!(await entry.async('nodebuffer')).equals(await before.file(name).async('nodebuffer')))changes.push(name);
    }
    expect(changes.sort()).toEqual(spec.ids.map(id=>'graphs/'+id+'/data.bin').sort());
    expect(await fs.readFile(file)).toEqual(original);
    const copy=path.join(process.env.GRAPHITIX_POINT_MOUNTED_OUTPUT,spec.kind+'-mounted.prism');
    await fs.writeFile(copy,candidate);
    const context=await browser.newContext({baseURL});
    try{
      const imported=await context.newPage();await load(imported,copy);
      expect((await owners(imported)).map(t=>t.graphId).sort()).toEqual(baseline.map(t=>t.graphId).sort());
      for(const edit of edits){
        const owner=(await owners(imported)).find(t=>t.graphId===edit.id);
        await activate(imported,owner);
        const mark=imported.locator(selector).first();
        expect(await mark.evaluate(n=>n.getAttribute('stroke').toLowerCase())).toBe(edit.color.toLowerCase());
        expect(await mark.evaluate(n=>Number(n.getAttribute('stroke-width')))).toBeCloseTo(edit.width,3);
        if(spec.connection){
          expect(await styleMarks(imported,selector)).toEqual(Array(4).fill({stroke:edit.color.toLowerCase(),width:edit.width}));
          expect(await styleMarks(imported,intervalSelector)).toEqual(edit.intervals);
        }
      }
    }finally{await context.close();}
    if(spec.connection||spec.raw){
      // Archives persist the canonical source rather than incidental blank
      // editor rows. Assert every admitted row and physical binding exactly,
      // and independently verify the mounted grid's extent on cold reopen.
      const readPointOwners=page=>page.evaluate(ids=>{
        const usedRows=matrix=>{
          let end=matrix.length;
          while(end&&matrix[end-1].every(value=>value==='')) end--;
          return matrix.slice(0,end);
        };
        return Main.session.workspaceState.tabs.filter(t=>ids.includes(t.prismBinding?.graphId)).map(t=>({
          graphId:t.prismBinding.graphId,data:usedRows(t.payload.data),
          projection:t.dataBindings?.[0]?.projection,
          pointPlot:t.payload.config.pointPlot,graphType:t.payload.config.graphType,
          stripObservations:t.payload.config.stripObservations,summaryCenter:t.payload.config.summaryCenter,
          layout:t.payload.config.groupLayout,flip:t.payload.config.flipAxes
        })).sort((a,b)=>a.graphId.localeCompare(b.graphId));
      },spec.ids);
      const gridExtent=async(page,owner)=>{
        await activate(page,owner);
        return page.evaluate(()=>{
          const grid=Shared.hot.getOwnedTable(Main.session.getActiveTab());
          return {rows:grid.countRows(),columns:grid.countCols()};
        });
      };
      const extents=new Map();
      for(const id of spec.ids) extents.set(id,await gridExtent(page,baseline.find(t=>t.graphId===id)));
      const edited=await readPointOwners(page);
      const editedStyles=await styleMarks(page,selector);
      const rawGeometry=page=>page.locator('#boxPlot [data-box-point-interaction][data-point-cx][data-point-cy]').evaluateAll(nodes=>nodes.map(n=>[n.getAttribute('data-point-cx'),n.getAttribute('data-point-cy'),n.getAttribute('fill'),n.getAttribute('stroke')]));
      const editedRaw=spec.raw?await rawGeometry(page):null;
      const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
      const cold=await browser.newContext({baseURL});
      try{
        const reopened=await cold.newPage();
        await installLocalCdnOverrides(reopened);
        await reopened.setViewportSize({width:1920,height:1080});
        await reopened.goto('/index.html');
        await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'box'});
        await waitForDocumentOpenComplete(reopened);
        const restored=await owners(reopened);
        expect(restored.map(t=>t.graphId).sort()).toEqual(baseline.map(t=>t.graphId).sort());
        for(const edit of edits){
          expect(await gridExtent(reopened,restored.find(t=>t.graphId===edit.id))).toEqual(extents.get(edit.id));
          expect(await styleMarks(reopened,selector)).toEqual(spec.raw?editedStyles:Array(4).fill({stroke:edit.color.toLowerCase(),width:edit.width}));
          if(spec.raw) expect(await rawGeometry(reopened)).toEqual(editedRaw);
          else expect(await styleMarks(reopened,intervalSelector)).toEqual(edit.intervals);
        }
        expect(await readPointOwners(reopened)).toEqual(edited);
        const reopenedPlan=await preflight(reopened);
        expect(reopenedPlan.status,JSON.stringify(reopenedPlan.result)).toBe('ready');
        expect(reopenedPlan.hash).toBe(checked.hash);
      }finally{await cold.close();}
      const desktopFile=spec.raw?process.env.GRAPHITIX_PRISM_GROUPED_STRIP_STYLE_REOPEN:process.env.GRAPHITIX_PRISM_GROUPED_CONNECTED_STYLE_REOPEN;
      if(desktopFile){
        const desktop=await browser.newContext({baseURL});
        try{
          const imported=await desktop.newPage();
          await load(imported,desktopFile);
          const restored=await owners(imported);
          expect(restored.map(t=>t.graphId).sort()).toEqual(baseline.map(t=>t.graphId).sort());
          for(const edit of edits){
            await activate(imported,restored.find(t=>t.graphId===edit.id));
            expect(await styleMarks(imported,selector)).toEqual(spec.raw?editedStyles:Array(4).fill({stroke:edit.color.toLowerCase(),width:edit.width}));
            if(spec.raw) await expect(imported.locator('#boxPlot [data-box-point-interaction][data-point-cx][data-point-cy]')).toHaveCount(128);
            else expect(await styleMarks(imported,intervalSelector)).toEqual(edit.intervals);
          }
          expect(await readPointOwners(imported)).toEqual(edited);
        }finally{await desktop.close();}
      }
    }
    await fs.writeFile(path.join(process.env.GRAPHITIX_POINT_MOUNTED_OUTPUT,spec.kind+'-edits.json'),JSON.stringify(edits));
  });
}

// A physical inclusion change is not a value edit. Verify the actual
// exported archive and independent native frequency results in both directions.
for(const include of [false,true]){
  const mode=include?'include':'exclude';
  test('native Histogram D01 single observation '+mode,async({page,browser,baseURL},testInfo)=>{
    const key='GRAPHITIX_D01_'+mode.toUpperCase()+'_SOURCE',refKey='GRAPHITIX_D01_'+mode.toUpperCase()+'_REFERENCE';
    test.skip(privateWitnessUnavailable(key,refKey),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires native exclusion witness');
    test.setTimeout(120000);
    const file=process.env[key],original=await fs.readFile(file);
    const a=await JSZip.loadAsync(original,{checkCRC32:true});
    const reference=await JSZip.loadAsync(await fs.readFile(process.env[refKey]),{checkCRC32:true});
    const read=async(z,n)=>JSON.parse(await z.file(n).async('string'));
    const document=await read(a,'document.json'),aid=document.sheets.analyses[0],prefix='analyses/'+aid+'/';
    const analysis=await read(a,prefix+'sheet.json');
    const table=(await read(a,'data/sheets/'+analysis.inputSheets[0].uid+'/sheet.json')).table;
    const dataset='data/sets/'+table.dataSets[0]+'.json';
    await load(page,file);
    const source=(await owners(page)).find(t=>t.type==='hist'&&t.tableId===table.uid);
    expect(source).toBeTruthy();await activate(page,source);
    const snapshot=()=>page.evaluate(()=>{
      const t=Main.session.getActiveTab(),p=t.payload;
      return {data:p.data,exclusions:p.exclusions,raw:p.dataViews.views.find(v=>v.id==='raw').exclusions,
        shared:p.dataViews.sharedExclusions,rows:t.dataBindings[0].projection.sourceRowIds,
        verified:Shared.histFrequencyModel.verifySavedRawFrequencyViews(p,t.uiState?.table),
        result:p.dataViews.views.find(v=>v.computationKey==='hist:frequency-table').data.slice(1).map(row=>row.map(Number))};
    });
    const before=await snapshot(),mask=cells=>({rows:[],cols:[],cells});
    expect(before.exclusions).toEqual(mask(include?[[2,0]]:[]));
    const bodyRow=await page.evaluate(()=>2-Number(Shared.hot.getOwnedTable(Main.session.getActiveTab()).getSettings().fixedRowsTop||0));
    await page.evaluate(row=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).gridApi.ensureIndexVisible(row),bodyRow);
    const cell=page.locator('#histHot .ag-center-cols-container .ag-row[row-index="'+bodyRow+'"] .ag-cell[col-id="c0"]');
    await expect(cell).toHaveText('17');
    await cell.click();await cell.click({button:'right'});
    await page.getByText(include?'Include selection in analysis':'Exclude selection from analysis',{exact:true}).filter({visible:true}).click();
    await activate(page,source);
    await expect.poll(async()=>(await snapshot()).verified.length).toBe(1);
    const after=await snapshot(),target=mask(include?[]:[[2,0]]);
    expect(after).toMatchObject({data:before.data,rows:before.rows,exclusions:target,raw:target,shared:target});
    expect(after.result).not.toEqual(before.result);
    const checked=await preflight(page);
    expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
    const removed=[prefix+'results.json'];
    for(const ref of analysis.resultSheets){
      const view=await read(a,prefix+'result_sheets/'+ref.uid+'.json');
      const ds=await read(a,'data/sheets/'+view.dataSheet+'/sheet.json');
      for(const member of ['content.json','data.csv','data.dt']) removed.push('data/tables/'+ds.table.uid+'/'+member);
      if(ref.title==='Frequency distribution'){
        const nativeView=await read(reference,prefix+'result_sheets/'+ref.uid+'.json');
        const nativeTable=(await read(reference,'data/sheets/'+nativeView.dataSheet+'/sheet.json')).table;
        const expected=(await reference.file('data/tables/'+nativeTable.uid+'/data.csv').async('string')).trim().split(/\r?\n/).map(row=>row.split(',').slice(1).map(Number));
        expect(after.result).toEqual(expected);
      }
    }
    expect(checked.patches.map(p=>p.name).sort()).toEqual([...removed,dataset].sort());
    await installPrismCopyProbe(page,'frequencyExclusionCopy',original.toString('base64'),path.basename(file));
    const panel=page.locator('#histPage');await panel.getByRole('tab',{name:'General',exact:true}).click();
    await panel.getByRole('button',{name:'Save changes',exact:true}).click();
    const candidate=await exportPrismCopy(page,'frequencyExclusionCopy');
    const b=await JSZip.loadAsync(candidate,{checkCRC32:true});
    const members=z=>Object.keys(z.files).filter(n=>!z.files[n].dir).sort();
    expect(members(b)).toEqual(members(a).filter(n=>!removed.includes(n)));
    for(const n of members(b).filter(n=>n!==dataset)){
      expect((await b.file(n).async('nodebuffer')).equals(await a.file(n).async('nodebuffer')),n).toBe(true);
    }
    expect(await read(b,dataset)).toEqual(await read(reference,dataset));
    const out=process.env.GRAPHITIX_D01_EXCLUSION_OUTPUT||testInfo.outputPath('exclusion-copy');
    await fs.mkdir(out,{recursive:true});await fs.writeFile(path.join(out,mode+'-mounted.prism'),candidate);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const context=await browser.newContext({baseURL});
    try{
      const restored=await context.newPage();await installLocalCdnOverrides(restored);await restored.goto('/index.html');
      await openWorkspaceArchiveBuffer(restored,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'hist'});
      await waitForDocumentOpenComplete(restored);
      const owner=(await owners(restored)).find(t=>t.graphId===source.graphId);await activate(restored,owner);
      const replay=await preflight(restored);
      expect(replay.status,JSON.stringify(replay.result)).toBe('ready');
      expect(replay.hash).toBe(checked.hash);
    }finally{await context.close();}
    expect(await fs.readFile(file)).toEqual(original);
  });
}

for(const include of [false,true]){
  const mode=include?'include':'exclude';
  test('native Histogram D01 fresh reimport '+mode,async({page})=>{
    const key='GRAPHITIX_D01_'+mode.toUpperCase()+'_REOPEN';
    test.skip(privateWitnessUnavailable(key),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires desktop-reopened production copy');
    const file=process.env[key],original=await fs.readFile(file);
    const zip=await JSZip.loadAsync(original,{checkCRC32:true});
    const read=async n=>JSON.parse(await zip.file(n).async('string'));
    const document=await read('document.json'),aid=document.sheets.analyses[0],prefix='analyses/'+aid+'/';
    const analysis=await read(prefix+'sheet.json');
    const table=(await read('data/sheets/'+analysis.inputSheets[0].uid+'/sheet.json')).table;
    const csv=await zip.file('data/tables/'+table.uid+'/data.csv').async('string');
    const ref=analysis.resultSheets.find(v=>v.title==='Frequency distribution');
    const view=await read(prefix+'result_sheets/'+ref.uid+'.json');
    const result=(await read('data/sheets/'+view.dataSheet+'/sheet.json')).table;
    const expected=(await zip.file('data/tables/'+result.uid+'/data.csv').async('string')).trim().split(/\r?\n/).map(row=>row.split(',').slice(1).map(Number));
    await load(page,file);
    const source=(await owners(page)).find(t=>t.type==='hist'&&t.tableId===table.uid);
    expect(source).toBeTruthy();await activate(page,source);
    const actual=await page.evaluate(csv=>{
      const t=Main.session.getActiveTab(),p=t.payload;
      const d=Main.session.linkedDatasetStore.get(t.datasetId);
      return {data:d.cells.slice(1).map(row=>row.map(String)),decoded:Shared.prismSourceModel.parseNativeCsvRows(csv),
        exclusions:p.exclusions,raw:p.dataViews.views.find(v=>v.id==='raw').exclusions,shared:p.dataViews.sharedExclusions,
        verified:Shared.histFrequencyModel.verifySavedRawFrequencyViews(p,t.uiState?.table),
        result:p.dataViews.views.find(v=>v.computationKey==='hist:frequency-table').data.slice(1).map(row=>row.map(Number))};
    },csv);
    const mask={rows:[],cols:[],cells:include?[]:[[2,0]]};
    expect(actual).toMatchObject({exclusions:mask,raw:mask,shared:mask,result:expected});
    expect(actual.data).toEqual(actual.decoded);
    expect(actual.data).toHaveLength(50);
    expect(actual.data[1]).toEqual(['17']);
    expect(actual.verified).toHaveLength(1);
    expect(await fs.readFile(file)).toEqual(original);
  });
}
test('native Histogram D01 multiple and range-changing exclusions remain refused',async({page})=>{
  const key='GRAPHITIX_D01_EXCLUDE_SOURCE';
  test.skip(privateWitnessUnavailable(key),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires native exclusion witness');
  const file=process.env[key],original=await fs.readFile(file);
  await load(page,file);
  const source=(await owners(page)).find(t=>t.type==='hist');
  await activate(page,source);
  const vals=source.data.slice(1,51).map(row=>Number(row[0]));
  const extreme=[Math.min(...vals),Math.max(...vals)].find(v=>vals.filter(x=>x===v).length===1);
  expect(extreme).toBeDefined();
  const toggle=async(row,include)=>{
    const body=await page.evaluate(r=>r-Number(Shared.hot.getOwnedTable(Main.session.getActiveTab()).getSettings().fixedRowsTop||0),row);
    await page.evaluate(r=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).gridApi.ensureIndexVisible(r),body);
    const cell=page.locator('#histHot .ag-center-cols-container .ag-row[row-index="'+body+'"] .ag-cell[col-id="c0"]');
    await cell.click();await cell.click({button:'right'});
    await page.getByText(include?'Include selection in analysis':'Exclude selection from analysis',{exact:true}).filter({visible:true}).click();
    await activate(page,source);
  };
  const refuse=async()=>{
    const checked=await preflight(page);
    expect(checked.status).not.toBe('ready');
    expect(checked.patches??[]).toEqual([]);
  };
  await toggle(vals.indexOf(extreme)+1,false);await refuse();
  await toggle(vals.indexOf(extreme)+1,true);
  await toggle(2,false);await toggle(3,false);
  await refuse();
  expect(await fs.readFile(file)).toEqual(original);
});

test('native Grouped Point bidirectional summary connection visibility and cold copy',async({page,browser,baseURL})=>{
  const key='GRAPHITIX_PRISM_GROUPED_POINT_FIXTURE';
  test.skip(privateWitnessUnavailable(key),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires native Grouped point witness');
  test.setTimeout(180000);
  page.setDefaultTimeout(12000);
  const cases=[
    ['3AFE9185-8632-416D-A9D7-EC820D33EF63',false],
    ['D8941807-95F0-4DEC-B93A-BED478853BC4',true],
    ['077547E7-2227-4461-B3EC-57DC776D9867',false],
    ['EA14BB46-C64F-406C-8713-72CB226CF886',true]
  ];
  const file=process.env[key],original=await fs.readFile(file);
  const control=page=>page.locator('#boxConnectSummaries');
  const snapshot=async(page,owner,enabled)=>{
    await activate(page,owner);
    await expect(control(page)).toBeChecked({checked:enabled});
    return page.evaluate(()=>{
      const t=Main.session.getActiveTab(),c=t.payload.config;
      const svg=document.querySelector('#boxPlot svg:not([data-box-pending-render="1"]):not([aria-hidden="true"])');
      const marks=[...svg.querySelectorAll('g[data-summary="mean-sd"][data-trace]')];
      const axes=Object.fromEntries(['x','y'].map(axis=>[axis,
        [...svg.querySelectorAll('text[data-box-axis-tick="'+axis+'"]')]
          .map(n=>({label:n.textContent,pos:Number(n.getAttribute(axis))})).sort((a,b)=>a.pos-b.pos)]));
      const project=(axis,value)=>{
        const ticks=axes[axis],span=ticks.at(-1)?.pos-ticks[0]?.pos;
        if(!Number.isFinite(span)||span<=0) throw new Error('Missing native coordinate scale');
        return Number(((Number(value)-ticks[0].pos)/span).toFixed(8));
      };
      const markAttributes=node=>Object.fromEntries([...node.attributes].map(({name,value})=>{
        const coordinate=/^(?:c)?([xy])(?:[12])?$/.exec(name);
        return [name,coordinate?project(coordinate[1],value):value];
      }));
      const connections=[...svg.querySelectorAll('[data-box-summary-connections="1"]')];
      const semantic={
        marks:marks.map(g=>({
          symbol:markAttributes(g.querySelector('[data-box-summary-symbol="1"]')),
          lines:[...g.querySelectorAll('[data-summary-line="1"]')].map(markAttributes)
        })),
        paths:connections.map(n=>({
          group:Number(n.dataset.seriesGroup),
          points:[...n.getAttribute('d').matchAll(/([ML])\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/g)]
            .map(([,command,x,y])=>[command,project('x',x),project('y',y)]),
          stroke:n.getAttribute('stroke').toLowerCase(),width:Number(n.getAttribute('stroke-width')),
          opacity:Number(n.getAttribute('stroke-opacity')||1)
        }))
      };
      const data=t.payload.data;
      let rows=data.length;
      while(rows&&data[rows-1].every(v=>v==='')) rows--;
      const grid=Shared.hot.getOwnedTable(t);
      return {data:data.slice(0,rows),projection:t.dataBindings?.[0]?.projection,
        extent:{rows:grid.countRows(),columns:grid.countCols()},point:c.pointPlot,
        enabled:c.pointPlot.connectSummaries===true,layout:c.groupLayout,flip:c.flipAxes,axes,semantic,
        marks:marks.map(g=>({
          symbol:g.querySelector('[data-box-summary-symbol="1"]')?.outerHTML,
          lines:[...g.querySelectorAll('[data-summary-line="1"]')].map(n=>n.outerHTML)
        })),
        paths:[...svg.querySelectorAll('[data-box-summary-connections="1"]')].map(n=>({
          group:Number(n.dataset.seriesGroup),d:n.getAttribute('d'),stroke:n.getAttribute('stroke').toLowerCase(),
          width:Number(n.getAttribute('stroke-width')),opacity:Number(n.getAttribute('stroke-opacity')||1)
        }))
      };
    });
  };
  const initial=new Map(),edited=new Map();
  await load(page,file);
  const sourceOwners=await owners(page);
  for(const [id,on] of cases){
    const owner=sourceOwners.find(t=>t.graphId===id);
    expect(owner?.proof).toBe(true);
    const before=await snapshot(page,owner,on);
    initial.set(id,before);
    expect(before.layout).toBe('superimposed');
    expect(before.point.connectionStyle).toMatchObject({color:'#000000',pattern:'solid',opacity:1});
    expect(before.paths).toHaveLength(on?4:0);
    expect(before.marks).toHaveLength(16);
    await control(page).setChecked(!on);
    const after=await snapshot(page,owner,!on);
    expect(after.point.connectionStyle).toEqual(before.point.connectionStyle);
    expect(after.paths).toHaveLength(on?0:4);
    for(const line of after.paths){
      expect(line.stroke).toBe('#000000');
      expect(line.width).toBeCloseTo(before.point.connectionStyle.thickness,5);
      expect(line.opacity).toBe(1);
      expect([...line.d.matchAll(/[ML]/g)]).toHaveLength(4);
    }
    const withoutConnection=({paths,enabled,point,semantic,...rest})=>({...rest,semanticMarks:semantic.marks});
    expect(withoutConnection(after)).toEqual(withoutConnection(before));
    edited.set(id,after);
  }
  const first=sourceOwners.find(t=>t.graphId===cases[0][0]);
  // Undo the inactive owner's toggle without touching any sibling.
  expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),first.id)).toBe(true);
  expect(await snapshot(page,first,false)).toEqual(initial.get(first.graphId));
  for(const [id,on] of cases.slice(1)) expect(await snapshot(page,sourceOwners.find(t=>t.graphId===id),!on)).toEqual(edited.get(id));
  expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),first.id)).toBe(true);
  expect(await snapshot(page,first,true)).toEqual(edited.get(first.graphId));
  const checked=await preflight(page);
  expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
  expect(checked.plan.patchOperations.map(op=>({kind:op.kind,graphId:op.graphId})))
    .toEqual(expect.arrayContaining(cases.map(([graphId])=>({kind:'graph',graphId}))));
  expect(checked.plan.patchOperations).toHaveLength(4);
  await installPrismCopyProbe(page,'pointToggle',original.toString('base64'),path.basename(file));
  const panel=page.locator('#boxPage');
  await panel.getByRole('tab',{name:'General',exact:true}).click();
  await panel.getByRole('button',{name:'Save changes',exact:true}).click();
  const candidate=await exportPrismCopy(page,'pointToggle');
  const a=await JSZip.loadAsync(original,{checkCRC32:true}),b=await JSZip.loadAsync(candidate,{checkCRC32:true});
  expect(Object.keys(b.files).sort()).toEqual(Object.keys(a.files).sort());
  const changes=[];
  for(const [name,entry] of Object.entries(b.files)){
    if(!entry.dir&&!(await entry.async('nodebuffer')).equals(await a.file(name).async('nodebuffer'))) changes.push(name);
  }
  expect(changes.sort()).toEqual(cases.map(([id])=>'graphs/'+id+'/data.bin').sort());
  expect(await fs.readFile(file)).toEqual(original);
  const copy=path.join(process.env.GRAPHITIX_POINT_MOUNTED_OUTPUT,'grouped-connected-toggle-mounted.prism');
  await fs.writeFile(copy,candidate);
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
  const verify=async(page,{nativeImport=false}={})=>{
    const actualOwners=await owners(page);
    expect(actualOwners.map(o=>o.graphId).sort()).toEqual(sourceOwners.map(o=>o.graphId).sort());
    for(const [id,on] of cases){
      const restored=await snapshot(page,actualOwners.find(t=>t.graphId===id),!on);
      const expected=edited.get(id);
      if(!nativeImport){
        // A cold Graphitix archive must restore exact rendered coordinates.
        expect(restored).toEqual(expected);
        continue;
      }
      // A fresh Prism import independently solves integer CSS frame size;
      // each solve accepts 0.75 px axis-length residual (GTX-001/P0-06).
      // The binary witness establishes exact native geometry. Compare all
      // physical coordinates in their measured axes, all visual attributes,
      // and the independent bounded pixel extent rather than raw SVG strings.
      const nativeState=({marks,paths,axes,...rest})=>rest;
      expect(nativeState(restored)).toEqual(nativeState(expected));
      for(const axis of ['x','y']){
        const before=expected.axes[axis],after=restored.axes[axis];
        expect(after.map(t=>t.label)).toEqual(before.map(t=>t.label));
        for(const [i,tick] of after.entries()){
          expect(Math.abs(tick.pos-before[i].pos)).toBeLessThanOrEqual(1.5);
        }
      }
    }
  };
  const cold=await browser.newContext({baseURL});
  try{
    const reopened=await cold.newPage();
    await installLocalCdnOverrides(reopened);
    await reopened.setViewportSize({width:1920,height:1080});
    await reopened.goto('/index.html');
    await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'box'});
    await waitForDocumentOpenComplete(reopened);
    await verify(reopened);
    const repeat=await preflight(reopened);
    expect(repeat.status,JSON.stringify(repeat.result)).toBe('ready');
    expect(repeat.hash).toBe(checked.hash);
  }finally{await cold.close();}
  for(const input of [copy,process.env.GRAPHITIX_PRISM_GROUPED_CONNECTED_TOGGLE_REOPEN].filter(Boolean)){
    const context=await browser.newContext({baseURL});
    try{
      const imported=await context.newPage();await load(imported,input);
      await verify(imported,{nativeImport:true});
    }finally{await context.close();}
  }
});

async function assertGroupedSuperimposedPointGeometry(page,file,expectedEdits=null,connected=false){
  const original=await fs.readFile(file);
  const native=await JSZip.loadAsync(original,{checkCRC32:true});
  const csv=(await native.file('data/tables/0E1142BB-3677-4E40-A3AB-EC8D3B4C3835/data.csv').async('string')).trim().split(/\r?\n/).map(row=>row.split(','));
  expect(csv).toHaveLength(4);
  expect(csv.every(row=>row.length===33)).toBe(true);
  await load(page,file);
  const baseline=await owners(page);
  for(const [id,flip,startPlot] of (connected?[['D8941807-95F0-4DEC-B93A-BED478853BC4',false,362],['EA14BB46-C64F-406C-8713-72CB226CF886',true,458]]:[['3AFE9185-8632-416D-A9D7-EC820D33EF63',false,338],['077547E7-2227-4461-B3EC-57DC776D9867',true,434]])){
    const owner=baseline.find(t=>t.graphId===id);expect(owner?.proof).toBe(true);
    await activate(page,owner);
    await expect(page.locator('#boxLayoutMode')).toHaveValue('superimposed');
    await expect(page.locator('#boxConnectSummaries')).toBeChecked({checked:connected});
    const g=await page.evaluate(flip=>{
      const t=Main.session.getActiveTab(),svg=document.querySelector('#boxPlot svg:not([data-box-pending-render="1"]):not([aria-hidden="true"])');
      const categorical=flip?'y':'x',numeric=flip?'x':'y';
      const ticks=axis=>[...svg.querySelectorAll('text[data-box-axis-tick="'+axis+'"]')].map(n=>({label:n.textContent,pos:Number(n.getAttribute(axis))})).sort((a,b)=>a.pos-b.pos);
      return {data:t.payload.data,layout:t.payload.config.groupLayout,bottomUp:t.payload.config.axis.categoriesBottomUp,
        categories:ticks(categorical),numeric:ticks(numeric),
        nativeWidth:Shared.prismCapabilities.strokeWidthToCssPixels(1),
        connection:t.payload.config.pointPlot?.connectionStyle,
        paths:[...svg.querySelectorAll('[data-box-summary-connections="1"]')].map(n=>({
          group:Number(n.dataset.seriesGroup),d:n.getAttribute('d'),stroke:n.getAttribute('stroke'),
          width:Number(n.getAttribute('stroke-width')),opacity:Number(n.getAttribute('stroke-opacity')||1)
        })),
        marks:[...svg.querySelectorAll('g[data-summary="mean-sd"][data-trace]')].map(group=>{
          const mark=group.querySelector('[data-box-summary-symbol="1"]');
          const line=[...group.querySelectorAll('line[data-summary-line="1"]')].find(n=>Math.abs(Number(n.getAttribute(numeric+'1'))-Number(n.getAttribute(numeric+'2')))>0.01);
          return {plot:Number(mark?.getAttribute('data-plot-object-id')||group.getAttribute('data-plot-object-id')),
            category:Number(mark?.getAttribute('c'+categorical)),value:Number(mark?.getAttribute('c'+numeric)),
            interval:line?[Number(line.getAttribute(numeric+'1')),Number(line.getAttribute(numeric+'2'))].sort((a,b)=>a-b):null,
            stroke:line?.getAttribute('stroke'),width:Number(line?.getAttribute('stroke-width'))};
        })};
    },flip);
    expect(g.layout).toBe('superimposed');
    expect(g.bottomUp).toBe(flip);
    const expectedLabels=csv.map(row=>row[0]);
    expect(g.categories.map(t=>t.label)).toEqual(flip?expectedLabels.slice().reverse():expectedLabels);
    expect(g.marks).toHaveLength(16);
    expect(g.paths).toHaveLength(connected?4:0);
    if(connected){
      expect(g.connection).toMatchObject({color:'#000000',pattern:'solid',opacity:1});
      expect(g.connection.thickness).toBeCloseTo(g.nativeWidth,5);
      for(let j=0;j<4;j++){
        const line=g.paths.find(p=>p.group===j);
        expect(line).toBeTruthy();
        expect(line.stroke.toLowerCase()).toBe('#000000');
        expect(line.width).toBeCloseTo(g.nativeWidth,5);
        expect(line.opacity).toBe(1);
        const parts=[...line.d.matchAll(/([ML])\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/g)];
        expect(parts).toHaveLength(4);
        for(let i=0;i<4;i++){
          const cat=g.categories.find(t=>t.label===csv[i][0]);
          const mark=g.marks.find(m=>m.plot===startPlot+j&&Math.abs(m.category-cat.pos)<0.02);
          expect(mark).toBeTruthy();
          expect(parts[i][1]).toBe(i===0?'M':'L');
          expect(Number(parts[i][2])).toBeCloseTo(flip?mark.value:mark.category,2);
          expect(Number(parts[i][3])).toBeCloseTo(flip?mark.category:mark.value,2);
        }
      }
    }
    if(expectedEdits){
      const edit=expectedEdits.find(x=>x.id===id);
      expect(edit).toBeTruthy();
      for(const m of g.marks.filter(m=>m.plot===startPlot)){
        expect(m.stroke.toLowerCase()).toBe(edit.color.toLowerCase());
        expect(m.width).toBeCloseTo(edit.width,3);
      }
    }
    const [lo,hi]=[g.numeric[0],g.numeric.at(-1)];
    const scale=(hi.pos-lo.pos)/(Number(hi.label)-Number(lo.label));
    expect(Number.isFinite(scale)&&scale!==0).toBe(true);
    const pixel=value=>lo.pos+(value-Number(lo.label))*scale;
    for(let i=0;i<4;i++){
      const cat=g.categories.find(t=>t.label===csv[i][0]);
      const marks=g.marks.filter(m=>Math.abs(m.category-cat.pos)<0.02);
      expect(marks).toHaveLength(4);
      for(let j=0;j<4;j++){
        const values=csv[i].slice(1+j*8,1+(j+1)*8).map(Number);
        const mean=values.reduce((a,b)=>a+b,0)/values.length;
        const sd=Math.sqrt(values.reduce((sum,v)=>sum+(v-mean)**2,0)/(values.length-1));
        const m=marks.find(m=>m.plot===startPlot+j);
        expect(m).toBeTruthy();
        expect(m.value).toBeCloseTo(pixel(mean),2);
        expect(m.interval).not.toBeNull();
        const endpoints=[pixel(mean-sd),pixel(mean+sd)].sort((a,b)=>a-b);
        expect(m.interval[0]).toBeCloseTo(endpoints[0],2);
        expect(m.interval[1]).toBeCloseTo(endpoints[1],2);
      }
    }
  }
  expect(baseline.filter(t=>['D8941807-95F0-4DEC-B93A-BED478853BC4','EA14BB46-C64F-406C-8713-72CB226CF886'].includes(t.graphId))).toHaveLength(2);
  expect(await fs.readFile(file)).toEqual(original);
}

test('native Grouped superimposed Point exact source, marker/interval geometry and native category direction',async({page})=>{
  const key='GRAPHITIX_PRISM_GROUPED_POINT_FIXTURE';
  test.skip(privateWitnessUnavailable(key),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires native Grouped point witness');
  test.setTimeout(150000);
  await assertGroupedSuperimposedPointGeometry(page,process.env[key]);
});

test('native Grouped superimposed Point fresh desktop reimport preserves geometry and interval edits',async({page})=>{
  const key='GRAPHITIX_PRISM_GROUPED_POINT_REOPEN',editsKey='GRAPHITIX_PRISM_GROUPED_POINT_EDITS';
  test.skip(privateWitnessUnavailable(key,editsKey),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires actual desktop-reopened Grouped copy');
  test.setTimeout(150000);
  const edits=JSON.parse(await fs.readFile(process.env[editsKey],'utf8'));
  expect(edits).toHaveLength(2);
  await assertGroupedSuperimposedPointGeometry(page,process.env[key],edits);
});

test('native Grouped connected Point exact source, solid summary paths and geometry',async({page})=>{
  const key='GRAPHITIX_PRISM_GROUPED_POINT_FIXTURE';
  test.skip(privateWitnessUnavailable(key),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires native connected Grouped point witness');
  test.setTimeout(150000);
  await assertGroupedSuperimposedPointGeometry(page,process.env[key],null,true);
});

test('native Grouped connected Point desktop reimport preserves paths and interval edits',async({page})=>{
  const key='GRAPHITIX_PRISM_GROUPED_CONNECTED_REOPEN',editsKey='GRAPHITIX_PRISM_GROUPED_CONNECTED_EDITS';
  test.skip(privateWitnessUnavailable(key,editsKey),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires desktop-reopened connected Grouped copy');
  test.setTimeout(150000);
  const edits=JSON.parse(await fs.readFile(process.env[editsKey],'utf8'));
  expect(edits).toHaveLength(2);
  await assertGroupedSuperimposedPointGeometry(page,process.env[key],edits,true);
});
