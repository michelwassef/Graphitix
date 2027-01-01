const { clickWorkspaceTab } = require('../helpers/uiDriver');
const {test,expect}=require('@playwright/test');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {openComponentFromWelcome,waitForDocumentOpenComplete}=require('../helpers/workspaceDriver');
const {buildWorkspaceArchive,openWorkspaceArchiveBuffer}=require('../helpers/archiveDriver');
const {waitForOwnerReady}=require('../../test-support/readiness');
const {getComponentByType}=require('../../test-support/componentCatalog');
for(const type of ['box','scatter','line','pca','heatmap','hist','surface']){
 test(type+' linked transformation output and lifecycle',async({page,browser,baseURL},testInfo)=>{
  test.setTimeout(120000);
  const errors=[];
  page.on('dialog',async d=>{errors.push(d.message());await d.dismiss();});
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/index.html');
  const component=getComponentByType(type);
  await openComponentFromWelcome(page,component,{first:true,loadExample:true});
  const owner=()=>page.evaluate(()=>Main.session.getActiveTab().id);
  const ready=id=>waitForOwnerReady(page,{type,expectedTabId:id,requireIdle:true,requirePublished:true});
  const source=await owner();await ready(source);
  const toolbar=()=>page.locator('#'+component.pageId+':not([hidden]) .workspace-toolbar');
  const showData=async()=>{
      await toolbar().getByRole('tab',{name:'Data',exact:true}).click();
      await toolbar().getByRole('button', { name: 'Transform', exact: true }).click();
    };
  const snap=()=>page.evaluate(type=>{
    const tab=Main.session.getActiveTab(),table=Shared.hot.getOwnedTable(tab),manager=table['__'+type+'DataViewsManager'];
    return {id:tab.id,dataset:tab.datasetId,binding:tab.dataBindings?.[0]||null,readOnly:table.__dataViewsReadOnly,
      views:manager.getViews().map(v=>({id:v.id,title:v.title,data:v.data}))};
  },type);
  await showData();
  const output=()=>toolbar().getByRole('combobox',{name:'Transformation output'});
  await expect(output()).toHaveValue('view');
  const linked = output().locator('option[value="linked"]');
  await expect(linked).toHaveJSProperty('disabled', false);
  if(type === 'box'){
    await expect(page.locator('#boxGraphType:visible')).toHaveValue('bar');
    const multiple = toolbar().locator('[data-transform-multi-toggle]');
    await multiple.check();
    await expect(linked).toHaveJSProperty('disabled', false);
    await multiple.uncheck();
    await expect(linked).toHaveJSProperty('disabled', false);
  }
  if(type==='scatter'||type==='line') await toolbar().getByRole('combobox',{name:'Transform target'}).selectOption('x');
  const before=await snap();
  await output().selectOption('linked');
  await toolbar().getByRole('button',{name:'Log10',exact:true}).click();
  await expect.poll(owner,{timeout:20000}).not.toBe(source);
  const target=await owner();await ready(target);
  const derived=await snap();
  expect(errors).toEqual([]);
  expect(derived.binding.computed.version).toBe(3);
  expect(derived.readOnly).toBe(true);
  // Heatmap normally publishes a correlation matrix for the active input.
  // Linked creation must retain this ordinary owner-local computed view.
  expect(derived.views.map(view=>view.title)).toEqual(type==='heatmap'
    ? [derived.binding.computed.title, 'Correlation matrix (columns)']
    : type==='hist' && derived.views.length===2
      ? [derived.binding.computed.title, 'Frequency table']
      : [derived.binding.computed.title]);
  const heatmapResults = p => p.evaluate(() => {
    const tab=Main.session.getActiveTab(), table=Shared.hot.getOwnedTable(tab);
    const manager=Shared.hot.getAttachedDataViewsManager(table);
    const owner=Components.heatmap.__testHooks.getSession(tab.id);
    const isCorrelation=view => view.transformSpec?.type==='heatmapCorrelationMatrix';
    const result=manager.serialize({includeData:true}).views.find(isCorrelation);
    const published=tab.payload.dataViews?.views.find(isCorrelation);
    return {result,published,stats:tab.payload.stats,report:tab.payload.config.statsPanelModel,
      ownerReport:owner.results.statsPanelModel};
  });
  const checkedHeatmap = async p => {
    const {result,published,stats,report,ownerReport}=await heatmapResults(p);
    expect(stats?.type).toBe('correlation');
    expect(result?.title).toBe('Correlation matrix (columns)');
    expect(published).toEqual(result);
    expect(report).toBeTruthy();
    expect(report).toEqual(ownerReport);
    expect(stats.statsPanelModel).toEqual(report);
    return {matrix:result.data,stats,report};
  };
  const originalHeatmap=type==='heatmap' ? await checkedHeatmap(page) : null;
  const raw=before.views.find(view=>view.id==='raw').data;
  const out=derived.views.find(view=>view.id==='raw').data;
  const opts=derived.binding.computed.stages[0].transformOptions;
  let checked=0;
  for(let r=opts.headerRows||1;r<raw.length;r++){
    for(let c=opts.startCol||0;c<=Math.min(opts.endCol??raw[r].length-1,raw[r].length-1);c++){
      if(typeof raw[r][c]==='number'&&raw[r][c]>0){expect(out[r][c]).toBeCloseTo(Math.log10(raw[r][c]),10);checked++;}
    }
  }
  expect(checked).toBeGreaterThan(0);
  await page.screenshot({path:testInfo.outputPath('linked.png')});
  expect(await page.evaluate(()=>Shared.undoManager.undo())).not.toBe(false);
  await expect.poll(owner).toBe(source);await ready(source);
  expect((await snap()).views).toEqual(before.views);
  expect(await page.evaluate(()=>Shared.undoManager.redo())).not.toBe(false);
  await expect.poll(owner).toBe(target);await ready(target);
  expect((await snap()).views).toEqual(derived.views);
  if(type==='heatmap'){
    await openComponentFromWelcome(page,component,{loadExample:true});
    const peer=await owner();
    await ready(peer);
    const peerBefore=await checkedHeatmap(page);
    await clickWorkspaceTab(page,source,{noWaitAfter:true});
    await ready(source);
    await page.evaluate(() => Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(1,1,100,'edit'));
    await expect.poll(async () => (await snap()).views.find(v=>v.id==='raw').data[1][1]).toBe(100);
    await clickWorkspaceTab(page,target,{noWaitAfter:true});
    await ready(target);
    expect((await snap()).views.find(v=>v.id==='raw').data[1][1]).toBe(2);
    const updated=await checkedHeatmap(page);
    expect(updated.matrix).not.toEqual(originalHeatmap.matrix);
    expect(updated.matrix[0]).toEqual(originalHeatmap.matrix[0]);
    await clickWorkspaceTab(page,peer,{noWaitAfter:true});
    await ready(peer);
    expect(await checkedHeatmap(page)).toEqual(peerBefore);
    await clickWorkspaceTab(page,target,{noWaitAfter:true});
    await ready(target);
    expect(await checkedHeatmap(page)).toEqual(updated);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const context=await browser.newContext({baseURL});
    try{
      const reopened=await context.newPage();
      await installLocalCdnOverrides(reopened);
      await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(reopened);
      const restored=await reopened.evaluate(() => Main.session.workspaceState.tabs.find(tab=>tab.dataBindings?.[0]?.computed)?.id);
      expect(restored).toBeTruthy();
      if(await reopened.evaluate(() => Main.session.getActiveTab().id)!==restored){
        await clickWorkspaceTab(reopened,restored,{noWaitAfter:true});
      }
      await waitForOwnerReady(reopened,{type,expectedTabId:restored,requireIdle:true,requirePublished:true});
      expect(await checkedHeatmap(reopened)).toEqual(updated);
      await reopened.screenshot({path:testInfo.outputPath('heatmap-linked-reopened.png')});
    }finally{await context.close();}
  }
 });
}

test('Surface axis titles are presentation state, not source headers', async ({page,browser,baseURL},testInfo)=>{
  test.setTimeout(150000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
  await openComponentFromWelcome(page,getComponentByType('surface'),{first:true,loadExample:true});
  const owner=()=>page.evaluate(()=>Main.session.getActiveTab().id);
  const a=await owner();
  const ready=id=>waitForOwnerReady(page,{type:'surface',expectedTabId:id,requireIdle:true,requirePublished:true});
  await ready(a);
  const snapshot=p=>p.evaluate(()=>{
    const tab=Main.session.getActiveTab();
    const hot=Shared.hot.getOwnedTable(tab);
    const payload=Components.surface.getPayload({tabId:tab.id});
    return {rows:hot.getData(),labels:payload.config.labels,axisMap:payload.config.axisMap};
  });
  const title=p=>p.locator('#surfacePage:not([hidden]) #surfaceSvg [data-axis-label][data-axis-key="y"]');
  const before=await snapshot(page);
  const original=await title(page).textContent();
  const custom='Independent response title';
  await title(page).dblclick();
  const editor=page.locator('.inline-edit-input').last();
  await expect(editor).toBeVisible();
  await editor.fill(custom);
  await page.mouse.click(3,3);
  await expect(editor).toBeHidden();
  await expect.poll(async()=>(await snapshot(page)).labels.axisOverrides.y).toBe(custom);
  await ready(a);
  await expect(title(page)).toHaveText(custom);
  const after=await snapshot(page);
  expect(after.rows).toEqual(before.rows);
  expect(after.axisMap).toEqual(before.axisMap);
  expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),a)).toBe(true);
  await expect(title(page)).toHaveText(original);
  expect((await snapshot(page)).rows).toEqual(before.rows);
  expect((await snapshot(page)).labels.axisOverrides.y).toBeUndefined();
  expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),a)).toBe(true);
  await expect(title(page)).toHaveText(custom);
  expect(await snapshot(page)).toEqual(after);
  await openComponentFromWelcome(page,getComponentByType('surface'),{loadExample:true});
  const b=await owner();
  await ready(b);
  expect(b).not.toBe(a);
  expect((await snapshot(page)).labels.axisOverrides.y).toBeUndefined();
  await clickWorkspaceTab(page, a);
  await ready(a);
  expect(await snapshot(page)).toEqual(after);
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
  const fresh=await browser.newContext({baseURL});
  try{
    const reopened=await fresh.newPage();
    await installLocalCdnOverrides(reopened);
    await reopened.goto('/index.html');
    await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'surface'});
    await waitForDocumentOpenComplete(reopened);
    const restored=await reopened.evaluate(()=>Main.session.workspaceState.tabs.find(tab=>tab.payload?.config?.labels?.axisOverrides?.y==='Independent response title')?.id);
    expect(restored).toBeTruthy();
    await clickWorkspaceTab(reopened, restored);
    await waitForOwnerReady(reopened,{type:'surface',expectedTabId:restored,requireIdle:true});
    await expect(title(reopened)).toHaveText(custom);
    expect(await snapshot(reopened)).toEqual(after);
    await reopened.screenshot({path:testInfo.outputPath('surface-title-reopened.png')});
  }finally{await fresh.close();}
});

for(const type of ['hist','surface']){
  test(type+' direct and computed linked owners propagate data and restore independently',async({page,browser,baseURL},testInfo)=>{
    test.setTimeout(180000);
    const errors=[];
    page.on('dialog',async dialog=>{errors.push(dialog.message());await dialog.dismiss();});
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1920,height:1080});
    await page.goto('/index.html');
    const component=getComponentByType(type);
    await openComponentFromWelcome(page,component,{first:true,loadExample:true});
    const owner=()=>page.evaluate(()=>Main.session.getActiveTab().id);
    const ready=id=>waitForOwnerReady(page,{type,expectedTabId:id,requireIdle:true,requirePublished:true});
    const source=await owner();await ready(source);
    const root=page.locator('#'+component.pageId+':not([hidden])');
    const snapshot=p=>p.evaluate(type=>{
      const tab=Main.session.getActiveTab(),table=Shared.hot.getOwnedTable(tab);
      const manager=table['__'+type+'DataViewsManager'];
      const payload=Components[type].getPayload({tabId:tab.id});
      return {id:tab.id,title:tab.title,dataset:tab.datasetId,binding:tab.dataBindings?.[0]||null,
        readOnly:table.__dataViewsReadOnly===true,config:type==='surface'?{axisMap:payload.config.axisMap,labels:payload.config.labels}:{frequency:payload.config.frequency},
        views:manager.getViews().map(view=>({id:view.id,title:view.title,data:view.data}))};
    },type);
    const switchTo=async id=>{await clickWorkspaceTab(page, id);await ready(id);};
    if(type==='surface'){
      // Reassign existing physical columns without moving source cells.
      await root.locator('#surfaceXAxis').selectOption('1');
      await root.locator('#surfaceYAxis').selectOption('0');
      expect(await page.evaluate(()=>Main.session.getActiveTab().payload.config.axisMap)).toEqual({x:1,y:0,z:2});
      await ready(source);
      expect((await snapshot(page)).config.axisMap).toEqual({x:1,y:0,z:2});
    }
    const before=await snapshot(page);
    await clickWorkspaceTab(page, source, {button:'right'});
    await page.locator('#tabContextCreateLinked').click();
    await page.locator('[data-linked-type="'+type+'"]').click();
    await expect.poll(owner,{timeout:30000}).not.toBe(source);
    const direct=await owner();await ready(direct);
    await expect.poll(()=>page.evaluate(()=>Main.session.workspaceState.documentOperation?.active===true)).toBe(false);
    const plain=await snapshot(page);
    expect(plain.dataset).toBeTruthy();
    expect(plain.readOnly).toBe(false);
    expect(plain.binding.computed).toBeUndefined();
    expect(plain.views.find(v=>v.id==='raw').data).toEqual(before.views.find(v=>v.id==='raw').data);
    if(type==='surface') expect(plain.config.axisMap).toEqual(before.config.axisMap);
    if(type==='hist'){
      await root.locator('#histFrequencyCreateMode').selectOption('cumulative');
      await expect.poll(async()=>(await snapshot(page)).views.map(v=>v.title)).toContain('Cumulative frequency table');
      await ready(direct);
      await expect.poll(()=>page.evaluate(()=>Main.session.getActiveTab().payload.config.frequency.createMode)).toBe('cumulative');
    }else{
      const title=root.locator('#surfaceSvg [data-axis-label][data-axis-key="y"]');
      await title.dblclick();
      const editor=page.locator('.inline-edit-input').last();
      await editor.fill('Local linked title');
      await page.mouse.click(3,3);
      await expect(editor).toBeHidden();
      await expect(title).toHaveText('Local linked title');
    }
    await switchTo(source);
    expect((await snapshot(page)).config).toEqual(before.config);
    const toolbar=root.locator('.workspace-toolbar');
    await toolbar.getByRole('tab',{name:'Data',exact:true}).click();
    await toolbar.getByRole('button', { name: 'Transform', exact: true }).click();
    await toolbar.getByRole('combobox',{name:'Transformation output'}).selectOption('linked');
    await toolbar.getByRole('button',{name:'Log10',exact:true}).click();
    await expect.poll(owner,{timeout:30000}).not.toBe(source);
    const derived=await owner();await ready(derived);
    await expect.poll(()=>page.evaluate(()=>Main.session.workspaceState.documentOperation?.active===true)).toBe(false);
    const computed=await snapshot(page);
    expect(computed.dataset).toBe(plain.dataset);
    expect(computed.binding.computed.version).toBe(3);
    expect(computed.readOnly).toBe(true);
    if(type==='surface') expect(computed.config.axisMap).toEqual(before.config.axisMap);
    const row=1,col=type==='surface'?2:0;
    await page.evaluate(({row,col})=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(row,col,999,'edit'),{row,col});
    expect((await snapshot(page)).views.find(v=>v.id==='raw').data[row][col]).toEqual(computed.views.find(v=>v.id==='raw').data[row][col]);
    await switchTo(source);
    await page.evaluate(({row,col})=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(row,col,100,'edit'),{row,col});
    await expect.poll(async()=>(await snapshot(page)).views.find(v=>v.id==='raw').data[row][col]).toBe(100);
    await switchTo(direct);
    await expect.poll(async()=>(await snapshot(page)).views.find(v=>v.id==='raw').data[row][col]).toBe(100);
    if(type==='hist') expect((await snapshot(page)).views.map(v=>v.title)).toContain('Cumulative frequency table');
    else expect((await snapshot(page)).config.labels.axisOverrides.y).toBe('Local linked title');
    await switchTo(derived);
    await expect.poll(async()=>(await snapshot(page)).views.find(v=>v.id==='raw').data[row][col]).toBe(2);
    // Shared source edit history is visible from its computed consumer.
    const history=await page.evaluate(()=>Shared.undoManager.getAllHistoryInfo());
    expect(history.some(bucket=>bucket.labels[bucket.pointer]?.includes('linked-dataset-edit'))).toBe(true);
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),derived)).toBe(true);
    expect(await page.evaluate(({row,col})=>Main.session.linkedDatasetStore.get(Main.session.getActiveTab().datasetId).cells[row][col],{row,col})).toBe(before.views.find(v=>v.id==='raw').data[row][col]);
    await expect.poll(async()=>(await snapshot(page)).views.find(v=>v.id==='raw').data[row][col]).toEqual(computed.views.find(v=>v.id==='raw').data[row][col]);
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),derived)).toBe(true);
    await expect.poll(async()=>(await snapshot(page)).views.find(v=>v.id==='raw').data[row][col]).toBe(2);
    expect(errors).toEqual([]);
    const canonical=await page.evaluate(()=>Main.session.linkedDatasetStore.get(Main.session.getActiveTab().datasetId).cells);
    const snapshots=[];
    for(const id of [source,direct,derived]){
      await switchTo(id);
      const {id:_id,...record}=await snapshot(page);
      snapshots.push(record);
    }
    await page.screenshot({path:testInfo.outputPath(type+'-computed.png')});
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const fresh=await browser.newContext({baseURL,viewport:page.viewportSize()});
    try{
      const reopened=await fresh.newPage();
      await installLocalCdnOverrides(reopened);
      await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(reopened);
      const restored=await reopened.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.dataBindings?.length).map(t=>({id:t.id,title:t.title,dataset:t.datasetId})));
      expect(restored).toHaveLength(3);
      expect(new Set(restored.map(t=>t.dataset)).size).toBe(1);
      expect(await reopened.evaluate(id=>Main.session.linkedDatasetStore.get(id).cells,restored[0].dataset)).toEqual(canonical);
      // The compact editable payload intentionally omits trailing grid
      // capacity; compare its full canonical cells and require all extra
      // cells to be blank. Derived/analysis matrices must remain exact.
      const viewsForComparison = record => record.views.map(({id,title,data})=>{
        if(id!=='raw'||record.readOnly) return {title,data};
        expect(data).toHaveLength(canonical.length);
        const cells=data.map((row,r)=>{
          const width=canonical[r].length;
          expect(row.slice(width).every(value=>value===''||value==null)).toBe(true);
          return row.slice(0,width);
        });
        expect(cells).toEqual(canonical);
        return {title,data:cells};
      });
      for(let i=0;i<restored.length;i++){
        const tab=restored[i];
        await clickWorkspaceTab(reopened, tab.id);
        await waitForOwnerReady(reopened,{type,expectedTabId:tab.id,requireIdle:true,requirePublished:true});
        const current=await snapshot(reopened);
        expect(current.config).toEqual(snapshots[i].config);
        expect(current.readOnly).toEqual(snapshots[i].readOnly);
        expect(current.binding.computed||null).toEqual(snapshots[i].binding.computed||null);
        // Computed-view identifiers can be restored or regenerated; compare
        // their numerical matrices and names, not runtime-generated IDs.
        expect(viewsForComparison(current)).toEqual(viewsForComparison(snapshots[i]));
      }
    }finally{await fresh.close();}
    await clickWorkspaceTab(page, derived, {button:'right'});
    await page.locator('#tabContextUnlink').click();
    await ready(derived);
    const detached=await snapshot(page);
    expect(detached.dataset).toBeNull();
    expect(detached.readOnly).toBe(false);
    expect(detached.views.find(v=>v.id==='raw').data[row][col]).toBe(2);
    await page.evaluate(({row,col})=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(row,col,7,'edit'),{row,col});
    await expect.poll(async()=>(await snapshot(page)).views.find(v=>v.id==='raw').data[row][col]).toBe(7);
    expect(await page.evaluate(({id,row,col})=>Main.session.linkedDatasetStore.get(id).cells[row][col],{id:computed.dataset,row,col})).toBe(100);
  });
}
