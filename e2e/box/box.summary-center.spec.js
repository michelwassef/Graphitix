const { privateWitnessUnavailable } = require('../helpers/privateWitness');
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, clickExpectedExampleButton, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');

test('ordinary summary centers, raw observation visibility, and independent archive owners', async ({page}, testInfo) => {
  test.setTimeout(150000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  const ready=id=>waitForComponentOwnerReady(page,'box',{expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
  const snapshot=id=>page.evaluate(id=>{
    const p=window.Main.session.workspaceState.tabs.find(t=>t.id===id).payload;
    return {data:p.data,center:p.config.summaryCenter,observations:p.config.stripObservations};
  },id);
  const load=async first=>{
    await openComponentFromWelcome(page,{type:'box',pageId:'boxPage'},{first});
    const id=await page.evaluate(()=>window.Main.session.workspaceState.activeTabId);
    await clickExpectedExampleButton(page,'boxLoadExample');
    await ready(id);
    await page.locator('#boxGraphType').selectOption('strip');
    await page.locator('#boxIndividualSummary').selectOption('mean-sd');
    await ready(id);
    return id;
  };
  const symbols=page.locator('#boxPlot [data-box-summary-symbol]');
  const observations=page.locator('#boxPlot [data-box-point-interaction]');
  const a=await load(true);
  await expect(page.locator('#boxSummaryCenter')).toBeVisible();
  await expect(symbols).toHaveCount(0);
  await page.locator('#boxSummaryCenter').selectOption('both');
  await ready(a);
  await expect.poll(()=>symbols.count()).toBeGreaterThan(0);
  await page.locator('#boxStripObservations').uncheck();
  await ready(a);
  await expect(observations).toHaveCount(0);
  const first=await snapshot(a);
  expect(first).toMatchObject({center:'both',observations:false});
  await page.screenshot({path:testInfo.outputPath('summary-center.png')});
  const b=await load(false);
  await page.locator('#boxSummaryCenter').selectOption('symbol');
  await ready(b);
  const second=await snapshot(b);
  expect(second).toMatchObject({center:'symbol',observations:true});
  expect(await snapshot(a)).toEqual(first);
  expect(await page.evaluate(id=>window.Shared.undoManager.undo({tabId:id}),a)).toBe(true);
  await expect.poll(()=>snapshot(a)).toMatchObject({center:'both',observations:true});
  expect(await snapshot(b)).toEqual(second);
  expect(await page.evaluate(id=>window.Shared.undoManager.redo({tabId:id}),a)).toBe(true);
  await expect.poll(()=>snapshot(a)).toEqual(first);
  await page.evaluate(id=>window.Main.tabs.activateTab(id),a);
  await ready(a);
  await expect(page.locator('#boxSummaryCenter')).toHaveValue('both');
  await expect(page.locator('#boxStripObservations')).not.toBeChecked();
  await page.locator('#boxFlipAxes').check();
  await ready(a);
  await expect.poll(()=>symbols.count()).toBeGreaterThan(0);
  await expect(observations).toHaveCount(0);
  await page.locator('#boxFlipAxes').uncheck();
  await ready(a);
  const archive=await buildWorkspaceArchive(page);
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'box'});
  await waitForDocumentOpenComplete(page);
  const restored=await page.evaluate(()=>window.Main.session.workspaceState.tabs.filter(t=>t.type==='box').map(t=>t.id));
  expect(restored).toHaveLength(2);
  expect(await snapshot(restored[0])).toEqual(first);
  expect(await snapshot(restored[1])).toEqual(second);
  await page.evaluate(id=>window.Main.tabs.activateTab(id),restored[1]);
  await ready(restored[1]);
  await expect(page.locator('#boxSummaryCenter')).toHaveValue('symbol');
  await expect(page.locator('#boxStripObservations')).toBeChecked();
});

test('native single-row SDN categorical summaries render as ordinary symbols and reopen', async ({page},testInfo)=>{
  const fixture=process.env.GRAPHITIX_PRISM_GEL_PH_FIXTURE;
  test.skip(privateWitnessUnavailable('GRAPHITIX_PRISM_GEL_PH_FIXTURE'), '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires the private GelComponent pH reference');
  test.setTimeout(240000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  const owners=()=>page.evaluate(()=>window.Main.session.workspaceState.tabs.filter(t=>t.type==='box'&&t.payload?.config?.graphType==='point'&&t.payload.config.pointPlot?.center==='both').map(t=>({id:t.id,title:t.title,config:t.payload.config,data:t.payload.data})));
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  await page.waitForFunction(()=>window.Main.session.workspaceState.prismImportOperation?.active===true || window.Main.session.workspaceState.tabs.some(t=>t.payload?.config?.graphType==='point'&&t.payload.config.pointPlot?.center==='both'),null,{timeout:60000});
  await expect.poll(async()=> (await owners()).length,{timeout:90000}).toBe(2);
  await page.waitForFunction(()=>window.Main.session.workspaceState.prismImportOperation?.active!==true);
  await waitForDocumentOpenComplete(page);
  const verify=async(capture)=>{
    const tabs=await owners();
    expect(tabs).toHaveLength(2);
    const peptidesTabs = await page.evaluate(()=>window.Main.session.workspaceState.tabs
      .filter(t=>t.title==='Peptides-pH' || t.title==='Peptides-pH (data only)')
      .map(t=>({title:t.title,all:t.prismBinding?.datasetIds?.length,visible:t.prismBinding?.viewDatasetIds?.length})));
    expect(peptidesTabs).toEqual([{title:'Peptides-pH',all:11,visible:8}]);
    const counts=[];
    for(const t of tabs){
      await page.evaluate(id=>window.Main.tabs.activateTab(id),t.id);
      await waitForComponentOwnerReady(page,'box',{expectedTabId:t.id,requireIdle:true,requireMountedRoot:true,requirePublished:true});
      const plot=page.locator('#boxPlot svg').first();
      await expect.poll(()=>plot.locator('[data-box-summary-symbol]').count()).toBeGreaterThan(0);
      counts.push(await plot.locator('[data-box-summary-symbol]').count());
      await expect(plot.locator('[data-box-point-interaction]')).toHaveCount(0);
      await expect(page.locator('#boxGraphType')).toHaveValue('point');
      await expect(page.locator('#boxSummaryCenter')).toHaveValue('both');
      await expect(page.locator('#boxStripObservations')).toBeHidden();
      // Entered summary values cannot acquire a raw-data quartile convention.
      const quartile=page.locator('#boxQuartileMethod');
      await expect(quartile).toBeHidden();
      await expect(quartile).toBeDisabled();
      const summaryState=()=>page.evaluate(id=>{
        const tab=Main.session.workspaceState.tabs.find(t=>t.id===id);
        const owner=Components.box.__testHooks.getSession(id);
        return {input:tab.payload.config.inputData,data:tab.payload.data,
          method:tab.payload.config.quartileMethod||'linear',ownerMethod:owner.state.quartileMethod,
          stats:tab.payload.config.stats,display:tab.payload.config.summaryDisplay};
      },t.id);
      const before=await summaryState();
      expect(before.input.format.kind).toBe('summary');
      // Deliberate negative event: a disabled control must not mutate the
      // entered-summary owner even if a stale change event is delivered.
      await quartile.evaluate((node,value)=>{
        node.value=value;
        node.dispatchEvent(new Event('change',{bubbles:true}));
      },before.ownerMethod==='prism'?'linear':'prism');
      await waitForComponentOwnerReady(page,'box',{expectedTabId:t.id,requireIdle:true,requireMountedRoot:true,requirePublished:true});
      expect(await summaryState()).toEqual(before);
      await expect(quartile).toBeHidden();
      await expect(quartile).toBeDisabled();
      // Both native Grouped sources are admitted as row-oriented ordinary
      // Column summaries. Every visible summary column must retain its style.
      expect(t.config.inputData).toMatchObject({layout:'column',orientation:'rows'});
      const marks = await plot.locator('[data-box-summary-symbol]').evaluateAll(nodes=>nodes.map(node=>({
        column: Number(node.closest('[data-style-trace]').getAttribute('data-style-trace')),
        shape: node.getAttribute('data-point-shape')
      })).sort((a,b)=>a.column-b.column));
      const columns = Array.from({length:t.config.inputData.datasets},(_,index)=>index);
      expect(marks.map(mark=>mark.column)).toEqual(columns);
      expect(Object.keys(t.config.pointStyles).map(Number).sort((a,b)=>a-b)).toEqual(columns);
      expect(marks.map(mark=>mark.shape)).toEqual(columns.map(column=>t.config.pointStyles[column].shape));
      if(t.title === 'GelComponent-pH'){
        expect(marks.map(mark=>mark.shape)).toEqual([
          'circle','square','triangle','triangle-down','diamond',
          'circle','square','triangle','triangle-down','diamond','asterisk'
        ]);
        const asterisk = plot.locator('[data-box-summary-symbol][data-point-shape="asterisk"]');
        await expect(asterisk).toHaveCount(1);
        expect((await asterisk.getAttribute('d')).match(/L/g)).toHaveLength(23);
        // Typed categorical owners use the native summary column index as
        // their ordinary style identity (not a raw plot-occurrence ID).
        expect(await asterisk.evaluate(n=>n.closest('[data-style-trace]').getAttribute('data-style-trace'))).toBe('10');
        expect(t.config.pointStyles['10'].shape).toBe('asterisk');
      }
      if(capture) await page.screenshot({path:testInfo.outputPath('native-summary-'+counts.at(-1)+'.png')});
    }
    expect(counts.sort((a,b)=>a-b)).toEqual([8,11]);
  };
  await verify(true);
  const archive=await buildWorkspaceArchive(page);
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'box'});
  await waitForDocumentOpenComplete(page);
  await verify(false);
});


test('raw summary diagnostics are owner-local across cached switches and archive reopen', async ({page}) => {
  test.setTimeout(150000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  const ready=id=>waitForComponentOwnerReady(page,'box',{expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
  const load=async(first,values)=>{
    await openComponentFromWelcome(page,{type:'box',pageId:'boxPage'},{first});
    const id=await page.evaluate(()=>window.Main.session.workspaceState.activeTabId);
    await clickExpectedExampleButton(page,'boxLoadExample');
    await ready(id);
    await page.evaluate(async values=>{
      const box=window.Components.box;
      const state=box.__getState();
      (state.ensureHotForActiveTab?.() || state.hot).loadData([['Sample'], ...values.map(v=>[v])]);
      await box.draw({force:true,reason:'summary-model-contract'});
    },values);
    await ready(id);
    return id;
  };
  const root=page.locator('#boxPage:not([hidden])');
  const notice=root.locator('#boxSummaryWarning');
  const a=await load(true,[1,2,3,4,5]);
  await root.locator('#boxGraphType').selectOption('strip');
  await root.locator('#boxIndividualSummary').selectOption('median-ci');
  await ready(a);
  await expect(notice).toContainText('93.75% (requested 95%)');
  const b=await load(false,[-1,0,9]);
  await root.locator('#boxGraphType').selectOption('bar');
  await root.locator('#boxIndividualSummary').selectOption('geo-mean');
  await ready(b);
  await expect(notice).toContainText('all included observations must be positive');
  await expect(root.locator('#boxPlot [data-box-shape="body"]')).toHaveCount(0);
  const check=async(id,mode,message)=>{
    await page.evaluate(id=>window.Main.tabs.activateTab(id),id);
    await ready(id);
    await expect(root.locator('#boxIndividualSummary')).toHaveValue(mode);
    await expect(notice).toContainText(message);
  };
  await check(a,'median-ci','93.75% (requested 95%)');
  await check(b,'geo-mean','all included observations must be positive');
  const archive=await buildWorkspaceArchive(page);
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'box'});
  await waitForDocumentOpenComplete(page);
  const restored=await page.evaluate(()=>window.Main.session.workspaceState.tabs.filter(t=>t.type==='box').map(t=>t.id));
  expect(restored).toHaveLength(2);
  await check(restored[0],'median-ci','93.75% (requested 95%)');
  await check(restored[1],'geo-mean','all included observations must be positive');
  await expect(root.locator('#boxPlot [data-box-shape="body"]')).toHaveCount(0);
  await root.locator('#boxIndividualSummary').selectOption('mean-sd');
  await ready(restored[1]);
  await expect(notice).toBeHidden();
  await expect.poll(()=>root.locator('#boxPlot [data-box-shape="body"]').count()).toBeGreaterThan(0);
});

test('ordinary canonical Grouped Point scope preserves owner and archive',async ({page})=>{
  test.setTimeout(120000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  const ready=id=>waitForComponentOwnerReady(page,'box',{expectedTabId:id,requirePublished:true,requireIdle:true});
  const read=id=>page.evaluate(id=>window.Main.session.workspaceState.tabs.find(t=>t.id===id).payload.config.summaryScope,id);
  const load=async first=>{
    await openComponentFromWelcome(page,{type:'box',pageId:'boxPage'},{first});
    const id=await page.evaluate(()=>window.Main.session.getActiveTab().id);
    await require('../helpers/uiDriver').selectReplicateMode(page,'box','grouped');
    await clickExpectedExampleButton(page,'boxLoadExample');
    await ready(id);
    await page.locator('#boxGraphType').selectOption('point');
    await ready(id);
    return id;
  };
  const a=await load(true);
  await expect(page.locator('#boxSummaryScope')).toHaveValue('series');
  await page.locator('#boxSummaryScope').selectOption('category');
  await ready(a);
  expect(await read(a)).toBe('category');
  await expect(page.locator('#boxPlot [data-category-summary]').first()).toBeVisible();
  const b=await load(false);
  expect(await read(b)).toBe('series');
  expect(await page.evaluate(id=>window.Shared.undoManager.undo({tabId:id}),a)).toBe(true);
  await expect.poll(()=>read(a)).toBe('series');
  expect(await read(b)).toBe('series');
  expect(await page.evaluate(id=>window.Shared.undoManager.redo({tabId:id}),a)).toBe(true);
  await expect.poll(()=>read(a)).toBe('category');
  // Inactive history edits invalidate cached presentation, not schedule an
  // impossible draw against the mounted sibling's generation.
  expect(await page.evaluate(id=>Components.box.__testHooks.getSession(id).timers.drawRuntime.scheduled,a)).toBe(false);
  await page.evaluate(id=>window.Main.tabs.activateTab(id),a);
  await ready(a);
  await expect(page.locator('#boxSummaryScope')).toHaveValue('category');
  const archive=await buildWorkspaceArchive(page);
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'box'});
  await waitForDocumentOpenComplete(page);
  const ids=await page.evaluate(()=>window.Main.session.workspaceState.tabs.filter(t=>t.type==='box').map(t=>t.id));
  expect(await read(ids[0])).toBe('category');
  expect(await read(ids[1])).toBe('series');
  await page.evaluate(id=>window.Main.tabs.activateTab(id),ids[0]);
  await ready(ids[0]);
  await expect(page.locator('#boxSummaryScope')).toHaveValue('category');
  await expect(page.locator('#boxPlot [data-category-summary]').first()).toBeVisible();
});

test('native ordinary canonical Grouped Point scope uses exact physical observations',async ({page})=>{
  const fixture=process.env.GRAPHITIX_PRISM_RAINBOW_FIXTURE;
  test.skip(privateWitnessUnavailable('GRAPHITIX_PRISM_RAINBOW_FIXTURE'), '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires the independent rainbow source');
  test.setTimeout(120000);
  const zip=await require('jszip').loadAsync(require('node:fs').readFileSync(fixture));
  const sources=Object.keys(zip.files).filter(name=>/^data\/tables\/[^/]+\/data\.csv$/.test(name));
  expect(sources).toHaveLength(1);
  const nativeRows=(await zip.file(sources[0]).async('string')).replace(/^\uFEFF/,'').trim().split(/\r?\n/).map(row=>row.split(',').map(value=>value.trim().replace(/^"(.*)"$/,'$1')));
  expect(nativeRows.map(row=>row[0])).toEqual(['a','b','c','d']);
  const observations=nativeRows.map(row=>row.slice(1).map(value=>value===''?NaN:Number(value)));
  for(const row of observations){expect(row).toHaveLength(5);expect(row.every(Number.isFinite)).toBe(true);}
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  const document=JSON.parse(await zip.file('document.json').async('string'));
  const nativeGraphIds=document.sheets.graphs;
  const owners=()=>page.evaluate(ids=>Main.session.workspaceState.tabs
    .filter(t=>t.type==='box'&&ids.includes(t.prismBinding?.graphId))
    .map(t=>({id:t.id,graphId:t.prismBinding.graphId})),nativeGraphIds);
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  await expect.poll(async()=> (await owners()).length,{timeout:60000}).toBeGreaterThan(0);
  await page.waitForFunction(()=>Main.session.workspaceState.prismImportOperation?.active!==true);
  await waitForDocumentOpenComplete(page);
  const imported=await owners();
  expect(imported).toHaveLength(1);
  const graphId=imported[0].graphId;
  let ownerId;
  const ready=()=>waitForComponentOwnerReady(page,'box',{expectedTabId:ownerId,requirePublished:true,requireIdle:true,requireMountedRoot:true});
  const activate=async()=>{
    const tabs=(await owners()).filter(t=>t.graphId===graphId);
    expect(tabs).toHaveLength(1);
    ownerId=tabs[0].id;
    await page.evaluate(id=>Main.tabs.activateTab(id),ownerId);
    await ready();
  };
  await activate();
  const plot=page.locator('#boxPlot svg');
  const scope=page.locator('#boxSummaryScope');
  const summaries=()=>plot.locator('[data-category-summary="1"]').evaluateAll(nodes=>nodes.map(n=>({
    category:Number(n.dataset.categoryIndex),count:Number(n.dataset.summaryCount),mean:Number(n.dataset.summaryValue)
  })).sort((a,b)=>a.category-b.category));
  const verify=async rows=>{
    await expect.poll(async()=> (await summaries()).length).toBe(4);
    const actual=await summaries();
    rows.forEach((values,index)=>{
      expect(actual[index].category).toBe(index);
      expect(actual[index].count).toBe(values.length);
      expect(actual[index].mean).toBeCloseTo(values.reduce((a,b)=>a+b,0)/values.length,9);
    });
  };
  await expect(scope).toHaveValue('category');
  await verify(observations);
  const tableUid=sources[0].split('/')[2];
  const {matrix,cells}=await page.evaluate(()=>{
    const owner=Main.session.getActiveTab();
    return {
      matrix:Shared.hot.getOwnedTable(owner).getData(),
      cells:owner.prismBinding.sourceCellMap.sourceCells.flat()
        .filter(cell=>cell?.role==='y'&&Number.isInteger(cell.physicalRow))
    };
  });
  // Graph-local series order need not match physical CSV column order.
  // Compare every source coordinate, not just the aggregate or a sorted multiset.
  expect(cells).toHaveLength(20);
  const seen=new Set();
  for(const cell of cells){
    const {physicalRow,physicalColumn,viewRow,viewColumn}=cell;
    expect(cell.tableUid).toBe(tableUid);
    expect(viewRow).toBe(2);
    expect(physicalRow).toBeGreaterThanOrEqual(0);
    expect(physicalRow).toBeLessThan(4);
    expect(physicalColumn).toBeGreaterThanOrEqual(1);
    expect(physicalColumn).toBeLessThanOrEqual(5);
    expect(matrix[1][viewColumn]).toBe(nativeRows[physicalRow][0]);
    expect(Number(matrix[viewRow][viewColumn])).toBe(observations[physicalRow][physicalColumn-1]);
    seen.add(physicalRow*5+physicalColumn-1);
  }
  expect([...seen].sort((a,b)=>a-b)).toEqual(Array.from({length:20},(_,i)=>i));
  expect(new Set(cells.map(cell=>cell.viewColumn)).size).toBe(20);
  const excluded=cells.filter(cell=>cell.physicalColumn===cell.physicalRow+1)
    .map(cell=>({row:cell.viewRow,col:cell.viewColumn}));
  expect(excluded).toHaveLength(4);
  await scope.selectOption('series');
  await ready();
  const scopeState=()=>page.evaluate(id=>({
    owner:Components.box.__testHooks.getSession(id).state.controls.summaryScope,
    payload:Main.session.workspaceState.tabs.find(t=>t.id===id).payload.config.summaryScope,
    control:document.querySelector('#boxSummaryScope').value
  }),ownerId);
  await expect.poll(scopeState).toEqual({owner:'series',payload:'series',control:'series'});
  await expect(plot.locator('[data-category-summary="1"]')).toHaveCount(0);
  expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),ownerId)).toBe(true);
  await ready();
  await expect.poll(scopeState).toEqual({owner:'category',payload:'category',control:'category'});
  await verify(observations);
  expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),ownerId)).toBe(true);
  await ready();
  await expect.poll(scopeState).toEqual({owner:'series',payload:'series',control:'series'});
  await expect(plot.locator('[data-category-summary="1"]')).toHaveCount(0);
  await scope.selectOption('category');
  await ready();
  await verify(observations);
  // Remove a different original source occurrence from each category.
  await page.evaluate(cells=>{
    const hot=Shared.hot.getOwnedTable(Main.session.getActiveTab());
    hot.__hotExclusionController.markCells(cells,true);
  },excluded);
  const retained=observations.map((values,index)=>values.filter((_value,series)=>series!==index));
  await expect.poll(async()=> (await summaries()).map(entry=>entry.count)).toEqual([4,4,4,4]);
  await ready();
  await verify(retained);
  const archive=await buildWorkspaceArchive(page);
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'box'});
  await waitForDocumentOpenComplete(page);
  await activate();
  await expect(scope).toHaveValue('category');
  await verify(retained);
});
