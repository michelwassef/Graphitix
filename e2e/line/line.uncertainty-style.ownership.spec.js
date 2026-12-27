const {test,expect}=require('@playwright/test');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {openComponentFromWelcome,clickExpectedExampleButton,waitForDocumentOpenComplete}=require('../helpers/workspaceDriver');
const {waitForComponentOwnerReady}=require('../helpers/contractWaits');
const {selectReplicateMode,activateToolbarSection}=require('../helpers/uiDriver');
const {buildWorkspaceArchive,openWorkspaceArchiveBuffer}=require('../helpers/archiveDriver');

for(const type of ['line','scatter']){
  test(type+' scoped uncertainty style owns exact series, global defaults and inactive history',async({page,browser,baseURL})=>{
    test.setTimeout(60000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1920,height:1080});await page.goto('/index.html');
    const ready=(page,id)=>waitForComponentOwnerReady(page,type,{expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
    const activate=async(page,id)=>{await page.evaluate(id=>Main.tabs.activateTab(id),id);await ready(page,id);};
    const read=(page,id)=>page.evaluate(({type,id})=>{
      const t=Main.session.workspaceState.tabs.find(tab=>tab.id===id);
      const c=t.payload.config;
      return {data:t.payload.data,styles:c[type==='line'?'seriesStyles':'labelStyles'],width:c.errorBarWidth};
    },{type,id});
    const scene=page=>page.evaluate(type=>{
      const svg=document.querySelector('#'+type+'Plot svg');
      return [...svg.querySelectorAll('[data-'+type+'-error-bar="1"]')].map(n=>{
        const el=type==='line'?n.parentElement:n;
        return [n.getAttribute('d'),el.getAttribute('stroke'),el.getAttribute('stroke-width'),el.getAttribute('stroke-opacity')];
      });
    },type);
    const load=async(first)=>{
      await openComponentFromWelcome(page,{type,pageId:type+'Page'},{first});
      const id=await page.evaluate(()=>Main.session.getActiveTab().id);
      await selectReplicateMode(page,type,'grouped');
      await clickExpectedExampleButton(page,type+'LoadExample');await ready(page,id);
      const display=page.locator('[data-xy-uncertainty-controls]:visible select[aria-label="Uncertainty display"]');
      await display.selectOption('bars');await ready(page,id);
      expect((await scene(page)).length).toBeGreaterThan(0);
      return id;
    };
    const open=async()=>{
      const mark=page.locator(type==='line'?'#linePlot path[data-line-style-role="line"]':'#scatterPlot [data-scatter-point-interaction]').first();
      await mark.dispatchEvent('click');
      const panel=page.locator('[data-xy-uncertainty-appearance]:visible');
      await expect(panel).toBeVisible();
      return panel;
    };
    const number=async(panel,name,value,id)=>{
      const input=panel.getByRole('spinbutton',{name,exact:true});
      await input.fill(String(value));await input.press('Tab');await ready(page,id);
    };
    const a=await load(true);const original=await read(page,a);
    let panel=await open();
    const scope=panel.getByRole('combobox',{name:'Uncertainty style scope'});
    const keys=await scope.locator('option').evaluateAll(nodes=>nodes.map(n=>n.value).filter(k=>k!=='global'));
    expect(keys.length).toBeGreaterThan(1);
    await scope.selectOption(keys[0]);
    await number(panel,'Error bar thickness',3,a);
    panel=await open();await panel.getByRole('combobox',{name:'Uncertainty style scope'}).selectOption(keys[0]);
    await number(panel,'Error bar transparency',40,a);
    panel=await open();await panel.getByRole('combobox',{name:'Uncertainty style scope'}).selectOption(keys[0]);
    await panel.getByRole('button',{name:/Error bar color/}).click();
    await page.locator('.shared-color-picker[data-visible="1"] [data-color="#C00000"]').first().click();
    await page.keyboard.press('Escape');await ready(page,a);
    const edited=await read(page,a),editedScene=await scene(page);
    expect(edited.styles[keys[0]]).toMatchObject({errorBarColor:'#C00000',errorBarWidth:3,errorBarOpacity:0.6});
    expect(edited.styles[keys[1]]).toEqual(original.styles[keys[1]]);
    expect(edited.data).toEqual(original.data);
    expect(editedScene.some(n=>n[1].toLowerCase()==='#c00000'&&Number(n[3])===0.6)).toBe(true);
    expect(editedScene.some(n=>n[1].toLowerCase()!=='#c00000')).toBe(true);
    panel=await open();await panel.getByRole('combobox',{name:'Uncertainty style scope'}).selectOption('global');
    await number(panel,'Error bar thickness',4,a);
    const global=await read(page,a),globalScene=await scene(page);
    expect(global.width).toBe('4');expect(global.styles[keys[0]].errorBarWidth).toBeUndefined();
    const b=await load(false);const sibling=await read(page,b),siblingScene=await scene(page);
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),a)).toBe(true);
    expect(await read(page,a)).toEqual(edited);expect(await read(page,b)).toEqual(sibling);
    expect(await scene(page)).toEqual(siblingScene);
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),a)).toBe(true);
    expect(await read(page,a)).toEqual(global);
    await activate(page,a);expect(await scene(page)).toEqual(globalScene);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const cold=await browser.newContext({baseURL,viewport:{width:1920,height:1080}});
    try{
      const reopened=await cold.newPage();await installLocalCdnOverrides(reopened);await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(reopened);
      const ids=await reopened.evaluate(type=>Main.session.workspaceState.tabs.filter(t=>t.type===type).map(t=>t.id),type);
      expect(ids).toHaveLength(2);
      for(const [id,state,render] of [[ids[0],global,globalScene],[ids[1],sibling,siblingScene]]){
        await activate(reopened,id);expect(await read(reopened,id)).toEqual(state);expect(await scene(reopened)).toEqual(render);
      }
    }finally{await cold.close();}
  });

  test(type+' raw uncertainty settings stay per dataset through history, tab switch and archive',async({page,browser,baseURL},testInfo)=>{
    test.setTimeout(60000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1440,height:1000});await page.goto('/index.html');
    const ready=async(target,id)=>waitForComponentOwnerReady(target,type,{expectedTabId:id,
      requirePublished:true,requireIdle:true,requireMountedRoot:true});
    const activate=async(target,id)=>{await target.evaluate(id=>Main.tabs.activateTab(id),id);await ready(target,id);};
    const load=async(first)=>{
      await openComponentFromWelcome(page,{type,pageId:type+'Page'},{first});
      const id=await page.evaluate(()=>Main.session.getActiveTab().id);
      await selectReplicateMode(page,type,'grouped');
      await clickExpectedExampleButton(page,type+'LoadExample');await ready(page,id);
      const controls=page.locator('[data-xy-uncertainty-controls]:visible');
      await controls.getByRole('combobox',{name:'Uncertainty display'}).selectOption('bars');
      await ready(page,id);
      return id;
    };
    const read=async(target,id)=>target.evaluate(({type,id})=>{
      const tab=Main.session.workspaceState.tabs.find(entry=>entry.id===id);
      return {data:tab.payload.data,styles:tab.payload.config[type==='line'?'seriesStyles':'labelStyles'],
        display:tab.payload.config.uncertaintyDisplay,summaryDisplay:tab.payload.config.summaryDisplay};
    },{type,id});
    const scene=async target=>target.evaluate(type=>{
      const selector=type==='line'?'[data-line-error-bar="1"]':'[data-scatter-error-bar="1"]';
      return [...document.querySelectorAll('#'+type+'Plot '+selector)].map(node=>[
        node.getAttribute('data-xy-series-style-key')||node.closest('[data-xy-series-style-key]')?.getAttribute('data-xy-series-style-key')||'',
        node.getAttribute('d')||''
      ]);
    },type);
    const a=await load(true),controls=page.locator('[data-xy-uncertainty-controls]:visible');
    const dataset=controls.getByRole('combobox',{name:'Uncertainty dataset'});
    const keys=await dataset.locator('option').evaluateAll(nodes=>nodes.map(node=>node.value).filter(value=>value!=='global'));
    expect(keys.length).toBeGreaterThan(1);
    await dataset.selectOption(keys[0]);
    const metric=controls.getByRole('combobox',{name:'Uncertainty type'});
    const confidence=controls.getByRole('combobox',{name:'Confidence level'});
    const before=await scene(page);
    await metric.selectOption('ci');await ready(page,a);
    await expect(confidence).toBeVisible();
    await confidence.selectOption('0.9');await ready(page,a);
    const confidenceScene=await scene(page);
    expect(confidenceScene.filter(entry=>entry[0]==='group:0').map(entry=>entry[1]))
      .not.toEqual(before.filter(entry=>entry[0]==='group:0').map(entry=>entry[1]));
    expect(confidenceScene.filter(entry=>entry[0]==='group:1')).toEqual(before.filter(entry=>entry[0]==='group:1'));
    expect((await read(page,a)).styles['group:0']).toMatchObject({
      xyUncertaintyMetric:'ci',xyUncertaintyConfidenceLevel:0.9
    });
    expect((await read(page,a)).styles['group:1']?.xyUncertaintyMetric).toBeUndefined();

    await page.screenshot({path:testInfo.outputPath(type+'-uncertainty-wide.png'),fullPage:true});
    await page.setViewportSize({width:390,height:844});
    await page.screenshot({path:testInfo.outputPath(type+'-uncertainty-narrow.png'),fullPage:true});
    await page.setViewportSize({width:1440,height:1000});

    const display=controls.getByRole('combobox',{name:'Uncertainty display'});
    await display.selectOption('none');await ready(page,a);
    const hiddenScene=await scene(page);
    expect(hiddenScene.some(entry=>entry[0]==='group:0')).toBe(false);
    expect(hiddenScene.some(entry=>entry[0]==='group:1')).toBe(true);
    expect((await read(page,a)).styles['group:0']).toMatchObject({
      xyUncertaintyDisplay:'none',xyUncertaintyMetric:'ci',xyUncertaintyConfidenceLevel:0.9
    });
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),a)).toBe(true);
    await ready(page,a);
    expect((await scene(page)).some(entry=>entry[0]==='group:0')).toBe(true);
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),a)).toBe(true);
    await ready(page,a);
    expect((await scene(page)).some(entry=>entry[0]==='group:0')).toBe(false);

    const b=await load(false),sibling=await read(page,b),siblingScene=await scene(page);
    expect(sibling.styles['group:0']?.xyUncertaintyDisplay).toBeUndefined();
    expect(sibling.styles['group:0']?.xyUncertaintyMetric).toBeUndefined();
    expect(await read(page,a)).not.toEqual(sibling);
    await activate(page,a);
    const edited=await read(page,a),editedScene=await scene(page);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const cold=await browser.newContext({baseURL,viewport:{width:1440,height:1000}});
    try{
      const reopened=await cold.newPage();await installLocalCdnOverrides(reopened);await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(reopened);
      const ids=await reopened.evaluate(type=>Main.session.workspaceState.tabs.filter(tab=>tab.type===type).map(tab=>tab.id),type);
      expect(ids).toHaveLength(2);
      await activate(reopened,ids[0]);
      expect(await read(reopened,ids[0])).toEqual(edited);
      expect(await scene(reopened)).toEqual(editedScene);
      await activate(reopened,ids[1]);
      expect(await read(reopened,ids[1])).toEqual(sibling);
      expect(await scene(reopened)).toEqual(siblingScene);
    }finally{await cold.close();}
  });

  test(type+' entered-summary uncertainty settings retain dataset identity on archive reopen',async({page,browser,baseURL})=>{
    test.setTimeout(60000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1440,height:1000});await page.goto('/index.html');
    await openComponentFromWelcome(page,{type,pageId:type+'Page'},{first:true});
    const initialId=await page.evaluate(()=>Main.session.getActiveTab().id);
    await waitForComponentOwnerReady(page,type,{expectedTabId:initialId,requirePublished:true,
      requireIdle:true,requireMountedRoot:true});
    await activateToolbarSection(page,type,'Data');
    const root=page.locator(`#${type}Page[data-workspace-tab-id="${initialId}"]`);
    await root.getByRole('button',{name:'Summary data',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Summary table',exact:true});
    await expect(dialog).toBeVisible();
    if(type==='scatter') await dialog.getByRole('combobox',{name:'Table layout'}).selectOption('xy');
    await dialog.getByRole('spinbutton',{name:'Datasets',exact:true}).fill('2');
    await dialog.getByRole('button',{name:'Apply',exact:true}).click();
    await expect(dialog).toBeHidden();
    const id=await page.evaluate(()=>Main.session.getActiveTab().id);
    const ready=async(target,tabId)=>waitForComponentOwnerReady(target,type,{expectedTabId:tabId,
      requirePublished:true,requireIdle:true,requireMountedRoot:true});
    await ready(page,id);
    const ownerRoot=page.locator(`#${type}Page[data-workspace-tab-id="${id}"]`);
    const example=ownerRoot.locator('[data-plot-example-action]');
    await expect(example).toBeVisible();await example.click();await ready(page,id);
    const controls=page.locator('[data-xy-uncertainty-controls]:visible');
    const dataset=controls.getByRole('combobox',{name:'Uncertainty dataset'});
    const keys=await dataset.locator('option').evaluateAll(nodes=>nodes.map(node=>node.value).filter(value=>value!=='global'));
    expect(keys.length).toBeGreaterThan(1);
    await dataset.selectOption(keys[0]);
    const metric=controls.getByRole('combobox',{name:'Uncertainty type'});
    const confidence=controls.getByRole('combobox',{name:'Confidence level'});
    const display=controls.getByRole('combobox',{name:'Uncertainty display'});
    const scene=async target=>target.evaluate(type=>{
      const selector=type==='line'?'[data-line-error-bar="1"]':'[data-scatter-error-bar="1"]';
      return [...document.querySelectorAll('#'+type+'Plot '+selector)].map(node=>[
        node.getAttribute('data-xy-series-style-key')||node.closest('[data-xy-series-style-key]')?.getAttribute('data-xy-series-style-key')||'',
        node.getAttribute('d')||''
      ]);
    },type);
    const before=await scene(page);
    expect(before.some(entry=>entry[0]==='group:0')).toBe(true);
    expect(before.some(entry=>entry[0]==='group:1')).toBe(true);
    await metric.selectOption('ci');await ready(page,id);
    await confidence.selectOption('0.9');await ready(page,id);
    const editedScene=await scene(page);
    expect(editedScene.filter(entry=>entry[0]==='group:0').map(entry=>entry[1]))
      .not.toEqual(before.filter(entry=>entry[0]==='group:0').map(entry=>entry[1]));
    expect(editedScene.filter(entry=>entry[0]==='group:1')).toEqual(before.filter(entry=>entry[0]==='group:1'));
    const edited=await page.evaluate(({type,id})=>{
      const tab=Main.session.workspaceState.tabs.find(entry=>entry.id===id);
      return {data:tab.payload.data,inputData:tab.payload.config.inputData,
        summaryDisplay:tab.payload.config.summaryDisplay,
        styles:tab.payload.config[type==='line'?'seriesStyles':'labelStyles']};
    },{type,id});
    expect(edited.styles['group:0']).toMatchObject({
      xyUncertaintyMetric:'ci',xyUncertaintyConfidenceLevel:0.9
    });
    expect(edited.styles['group:1']?.xyUncertaintyMetric).toBeUndefined();
    expect(edited.inputData.format).toMatchObject({kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true});
    expect(await display.inputValue()).toBe('inherit');

    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const cold=await browser.newContext({baseURL,viewport:{width:1440,height:1000}});
    try{
      const reopened=await cold.newPage();await installLocalCdnOverrides(reopened);await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(reopened);
      const restoredId=await reopened.evaluate(type=>Main.session.workspaceState.tabs.find(tab=>tab.type===type)?.id,type);
      await ready(reopened,restoredId);
      const restored=await reopened.evaluate(({type,id})=>{
        const tab=Main.session.workspaceState.tabs.find(entry=>entry.id===id);
        return {data:tab.payload.data,inputData:tab.payload.config.inputData,
          summaryDisplay:tab.payload.config.summaryDisplay,
          styles:tab.payload.config[type==='line'?'seriesStyles':'labelStyles']};
      },{type,id:restoredId});
      expect(restored).toEqual(edited);
      expect(await scene(reopened)).toEqual(editedScene);
    }finally{await cold.close();}
  });
}
