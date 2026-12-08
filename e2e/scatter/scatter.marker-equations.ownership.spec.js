'use strict';
const {test,expect}=require('@playwright/test');
const {openComponentFromWelcome,waitForDocumentOpenComplete}=require('../helpers/workspaceDriver');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {waitForComponentOwnerReady}=require('../helpers/contractWaits');
const {buildWorkspaceArchive,openWorkspaceArchiveBuffer,parseWorkspaceArchive}=require('../helpers/archiveDriver');

test('manual Scatter marker channels and reference equations remain independent across owners, undo and archive',async({page},testInfo)=>{
  test.setTimeout(180_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  const type={type:'scatter',pageId:'scatterPage'};
  const ready=id=>waitForComponentOwnerReady(page,'scatter',{expectedTabId:id,requireMountedRoot:true,requireIdle:true,requirePublished:true});
  const ownerId=()=>page.evaluate(()=>window.Main.session.getActiveTab().id);
  const state=id=>page.evaluate(id=>{
    const tab=window.Main.session.workspaceState.tabs.find(t=>t.id===id);
    const c=tab.payload.config;
    return {fill:c.markerFillAlpha??null,outline:c.markerOutlineAlpha??null,
      styles:c.labelStyles||{},equations:c.axis?.equationLines||[]};
  },id);
  const load=async(first)=>{
    await openComponentFromWelcome(page,type,{first});
    const id=await ownerId();
    await page.evaluate(()=>{
      const scatter=window.Components.scatter;
      scatter.__ensureHotForActiveTab().loadData([['Sample','X','Y'],['A',1,2],['A',2,3],['B',3,4],['B',4,5]]);
      scatter.draw();
    });
    await ready(id);
    return id;
  };
  const editPaint=async(id,fill,outline)=>{
    await page.locator('#scatterPlot [data-scatter-point-interaction]').first().dispatchEvent('click');
    const toolbar=page.locator('.scatter-point-controls');
    await expect(toolbar).toBeVisible();
    await toolbar.locator('.additional-line-controls-panel__field--scope select').selectOption('global');
    for(const [name,value] of [['Fill transparency',fill],['Outline transparency',outline]]){
      const slider=toolbar.locator('input[aria-label="'+name+'"]');
      await slider.evaluate((node,value)=>{node.value=String(value);node.dispatchEvent(new Event('input',{bubbles:true}));},value);
      await ready(id);
    }
    await expect.poll(async()=>{const p=await state(id);return [p.fill,p.outline];}).toEqual([fill/100,outline/100]);
    await toolbar.screenshot({path:testInfo.outputPath(id+'-symbol-controls.png')});
  };
  const addEquation=async(id,slope,colors)=>{
    const opened=await page.evaluate(()=>{
      const axis=document.querySelector('#scatterPlot [data-axis-control="1"][data-axis-key="y"]');
      if(!axis)return false;
      axis.dispatchEvent(new MouseEvent('click',{bubbles:true}));return true;
    });
    expect(opened).toBe(true);
    await page.locator('.axis-controls-panel__button--additional-ticks:visible').click();
    await page.getByRole('button',{name:'+ Add Y = X',exact:true}).click();
    if(slope!==1){
      const input=page.locator('.axis-controls-panel__equation-row input[aria-label="Slope"]');
      await input.fill(String(slope));await input.dispatchEvent('change');
    }
    await ready(id);
    await expect.poll(async()=> (await state(id)).equations.map(e=>e.slope)).toEqual([slope]);
    const input=page.locator('.axis-controls-panel__equation-row input[aria-label="Color"]');
    const picker=page.locator('.shared-color-picker[data-visible="1"]');
    await input.click();
    for(const color of colors){
      await picker.locator(`[data-color="${color}"]`).first().click();
      await ready(id);
      await expect.poll(async()=> (await state(id)).equations[0].lineColor).toBe(color.toLowerCase());
      await expect(input).toHaveValue(color.toLowerCase());
      expect(await input.evaluate(node=>window.Shared.getColorPickerAnchor()===node)).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();
    await page.locator('.axis-controls-panel__equations').screenshot({path:testInfo.outputPath(id+'-equation-controls.png')});
  };
  const activate=async id=>{await page.evaluate(id=>window.Main.tabs.activateTab(id,{reason:'marker-equation-owner-test'}),id);await ready(id);};
  const a=await load(true);
  await editPaint(a,100,0);
  await addEquation(a,1,['#FF0000','#FFFF00']);
  const originalA=await state(a);
  await expect(page.locator('#scatterPlot [data-equation-reference-line]')).toHaveCount(1);
  const b=await load(false);
  await editPaint(b,25,75);
  await addEquation(b,0.5,['#0070C0','#00B050']);
  const originalB=await state(b);
  expect(await state(a)).toEqual(originalA);
  await activate(a);
  expect(await state(a)).toEqual(originalA);
  expect(await state(b)).toEqual(originalB);
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',snapshotKind:'save',policyMode:'manual-save',compression:'STORE',useWorker:false});
  const parsed=await parseWorkspaceArchive(page,archive.base64);
  const saved=parsed.session.tabs.filter(tab=>tab.type==='scatter').map(tab=>{
    const c=tab.payload.config;
    return {fill:c.markerFillAlpha??null,outline:c.markerOutlineAlpha??null,
      styles:c.labelStyles||{},equations:c.axis?.equationLines||[]};
  });
  expect(saved).toEqual([originalA,originalB]);
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'scatter'});
  await waitForDocumentOpenComplete(page);
  const restored=await page.evaluate(()=>window.Main.session.workspaceState.tabs.filter(t=>t.type==='scatter').map(t=>t.id));
  expect(restored).toHaveLength(2);
  await activate(restored[0]);expect(await state(restored[0])).toEqual(originalA);
  await activate(restored[1]);expect(await state(restored[1])).toEqual(originalB);
  expect(await state(restored[0])).toEqual(originalA);
});
