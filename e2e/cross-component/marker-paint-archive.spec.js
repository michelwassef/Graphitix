const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, clickExpectedExampleButton, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, parseWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const { selectReplicateMode, clickExampleButton } = require('../helpers/uiDriver');
const { legendLayoutControls, markerPolicyControl } = require('../helpers/graphPresentationToolbar');

for (const type of ['box', 'pca']) {
  test(type + ' independent marker paint, inactive undo and archive fidelity', async ({page}, testInfo) => {
    test.setTimeout(150_000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1920,height:1080});
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    const ready = id => waitForComponentOwnerReady(page,type,{expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
    const snapshot = id => page.evaluate(({type,id}) => {
      const p=window.Main.session.workspaceState.tabs.find(t=>t.id===id).payload;
      const c=p.config;
      return { data:p.data, paint:type==='box' ? {global:c.pointGlobalStyle,points:c.pointStyles||{},plots:c.plotStyles||{}} : c.pointStyleScopes };
    },{type,id});
    const load = async first => {
      await openComponentFromWelcome(page,{type,pageId:type+'Page'},{first});
      const id=await page.evaluate(()=>window.Main.session.getActiveTab().id);
      await clickExpectedExampleButton(page,type+'LoadExample');
      await ready(id);
      if(type==='box') {
        await page.locator('#boxGraphType').selectOption('strip');
        await ready(id);
      }
      return id;
    };
    const show = async () => {
      await page.locator('#'+type+'Plot [data-'+type+'-point-interaction]').first().dispatchEvent('click');
      const toolbar=page.locator('.'+type+'-point-controls');
      await expect(toolbar).toBeVisible();
      await toolbar.locator('.additional-line-controls-panel__field--scope select').selectOption('global');
      return toolbar;
    };
    const edit = async (id,name,value) => {
      const slider=(await show()).getByRole('slider',{name,exact:true});
      await slider.evaluate((node,value)=>{node.value=String(value);node.dispatchEvent(new Event('input',{bubbles:true}));},value);
      await ready(id);
      const current=await snapshot(id);
      const key=name==='Fill transparency'?'markerFillAlpha':'markerOutlineAlpha';
      expect(current.paint.global[key]).toBe(value/100);
    };
    const activate=async id=>{await page.evaluate(id=>window.Main.tabs.activateTab(id),id);await ready(id);};
    const a=await load(true);
    await edit(a,'Fill transparency',80);
    const beforeOutline=await snapshot(a);
    await edit(a,'Outline transparency',20);
    const first=await snapshot(a);
    const b=await load(false);
    await edit(b,'Fill transparency',25);
    await edit(b,'Outline transparency',75);
    const second=await snapshot(b);
    expect(await snapshot(a)).toEqual(first);
    expect(await page.evaluate(id=>window.Shared.undoManager.undo({tabId:id}),a)).toBe(true);
    await expect.poll(()=>snapshot(a)).toEqual(beforeOutline);
    expect(await snapshot(b)).toEqual(second);
    expect(await page.evaluate(id=>window.Shared.undoManager.redo({tabId:id}),a)).toBe(true);
    await expect.poll(()=>snapshot(a)).toEqual(first);
    expect(await snapshot(b)).toEqual(second);
    await activate(a);
    const toolbar=await show();
    await expect(toolbar.getByRole('slider',{name:'Fill transparency',exact:true})).toHaveValue('80');
    await expect(toolbar.getByRole('slider',{name:'Outline transparency',exact:true})).toHaveValue('20');
    await toolbar.screenshot({path:testInfo.outputPath(type+'-toolbar.png')});
    await page.locator('#'+type+'Plot svg').first().screenshot({path:testInfo.outputPath(type+'-graph.png')});
    const archive=await buildWorkspaceArchive(page);
    const parsed=await parseWorkspaceArchive(page,archive.base64);
    const saved=parsed.session.tabs.filter(t=>t.type===type).map(t=>{
      const c=t.payload.config;
      return {data:t.payload.data,paint:type==='box'?{global:c.pointGlobalStyle,points:c.pointStyles||{},plots:c.plotStyles||{}}:c.pointStyleScopes};
    });
    expect(saved).toEqual([first,second]);
    await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:type});
    await waitForDocumentOpenComplete(page);
    const restored=await page.evaluate(type=>window.Main.session.workspaceState.tabs.filter(t=>t.type===type).map(t=>t.id),type);
    expect(restored).toHaveLength(2);
    await activate(restored[0]); expect(await snapshot(restored[0])).toEqual(first);
    await activate(restored[1]); expect(await snapshot(restored[1])).toEqual(second);
    expect(await snapshot(restored[0])).toEqual(first);
  });
}

async function clickVisibleMarker(page, points){
  const target = await points.evaluateAll(nodes => {
    for (const node of nodes) {
      const rect = node.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      for (const dx of [0.5, 0.25, 0.75]) {
        for (const dy of [0.5, 0.25, 0.75]) {
          // Test the same whole-pixel pointer coordinates sent to the browser.
          // Firefox can quantize fractional SVG hit tests differently from
          // native pointer input, notably for thin symbols near an axis.
          const x = Math.round(rect.left + rect.width * dx);
          const y = Math.round(rect.top + rect.height * dy);
          if (node.contains(document.elementFromPoint(x, y))) return {x, y};
        }
      }
    }
    return null;
  });
  expect(target, 'At least one visible marker must be hit-testable').not.toBeNull();
  await page.mouse.click(target.x, target.y);
}

test('scatter fixed physical marker dimensions agree in indexed canvas and vector export',async({page,browser,baseURL},testInfo)=>{
  test.setTimeout(240000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1600,height:1000});
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  await openComponentFromWelcome(page,{type:'scatter',pageId:'scatterPage'},{first:true});
  const ready=()=>waitForComponentOwnerReady(page,'scatter',{requireMountedRoot:true,requirePublished:true,requireIdle:true,timeout:90000});
  await ready();
  const load=async count=>{
    await page.evaluate(count=>{
      const rows=[['Sample','X','Y'],['Isolated',80,80]];
      for(let i=0;i<count-1;i++) rows.push([`P${i}`,i%100/10,Math.floor(i/100)/10]);
      Components.scatter.__ensureHotForActiveTab().loadData(rows);
      Components.scatter.draw({reason:'e2e-physical-marker-canvas-data',userInitiated:true});
    },count);
    await ready();
  };
  await load(12);
  const root=page.locator('#scatterPage:not([hidden])');
  const policy=await markerPolicyControl(page,'scatter');
  await policy.check();await ready();
  await clickVisibleMarker(page,root.locator('#scatterPlot [data-scatter-point-interaction]:not([data-point-proxy="1"])'));
  const toolbar=page.locator('.font-toolbar-host[data-font-toolbar-scope="scatter"]').last();
  await toolbar.locator('.additional-line-controls-panel__field--scope select').first().selectOption('global');
  await toolbar.locator('.shared-shape-color-swatch').first().click();
  const picker=page.getByRole('dialog',{name:'Color picker'});
  await picker.locator('[data-shape-value="diamond"]').click();
  const size=picker.getByRole('spinbutton',{name:'Half-size (px)',exact:true});
  await size.fill('5.76');await size.press('Tab');await page.keyboard.press('Escape');await ready();
  await load(12001);
  const measure=()=>page.evaluate(()=>{
    const layer=document.querySelector('#scatterPage:not([hidden]) #scatterPlot svg [data-layer="points"]');
    const state=Shared.renderCacheSchema.readSceneCapability(layer,'marker-vector-geometry');
    const surface=layer?.querySelector('foreignObject');
    const canvas=surface?.querySelector('canvas');
    const vector=Components.scatter.getExportSvg();
    const vectorLayer=vector?.querySelector('[data-export-layer="scatter-points"]');
    if(!canvas||!state||!vectorLayer) return {mode:layer?.getAttribute('data-render-mode'),hasState:!!state,hasCanvas:!!canvas};
    const x=state.cxValues[0],y=state.cyValues[0];
    const sx=canvas.width/Number(surface.getAttribute('width')),sy=canvas.height/Number(surface.getAttribute('height'));
    const cx=(x-Number(surface.getAttribute('x')))*sx,cy=(y-Number(surface.getAttribute('y')))*sy;
    const rgba=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
    const painted=[];
    for(let py=Math.max(0,Math.floor(cy-12*sy));py<Math.min(canvas.height,Math.ceil(cy+12*sy));py++){
      for(let px=Math.max(0,Math.floor(cx-12*sx));px<Math.min(canvas.width,Math.ceil(cx+12*sx));px++){
        if(rgba[(py*canvas.width+px)*4+3]>16) painted.push([px,py]);
      }
    }
    const width=axis=>painted.length?(Math.max(...painted.map(p=>p[axis]))-Math.min(...painted.map(p=>p[axis]))+1)/(axis===0?sx:sy):0;
    const segments=Array.from(vectorLayer.querySelectorAll('path')).flatMap(path=>(path.getAttribute('d')||'').match(/M[^M]+/g)||[]);
    const probe=document.createElementNS('http://www.w3.org/2000/svg','svg');
    probe.style.cssText='position:absolute;visibility:hidden;pointer-events:none';
    const path=document.createElementNS(probe.namespaceURI,'path');
    probe.appendChild(path);document.body.appendChild(probe);
    // The isolated first point is present in exactly one exported bucket.
    path.setAttribute('d',segments[0]);
    const b=path.getBBox();
    const marker={x:b.x+b.width/2,y:b.y+b.height/2,width:b.width,height:b.height};
    probe.remove();
    const c=Components.scatter.getPayload().config;
    return {mode:layer.getAttribute('data-render-mode'),strategy:layer.getAttribute('data-canvas-render-strategy'),
      points:segments.length,marker,center:{x,y},canvasWidth:width(0),canvasHeight:width(1),sx,sy,
      vectorMode:vectorLayer.getAttribute('data-render-mode'),policy:c.markerSizePolicy,manual:c.dotSizeOverrideEnabled,raw:c.dotSizeOverrideRaw};
  });
  await expect(root.locator('#scatterPlot svg [data-layer="points"]')).toHaveAttribute('data-canvas-render-strategy','indexed-sprite',{timeout:90000});
  const receipt=await measure();
  await testInfo.attach('canvas-vector-geometry',{body:JSON.stringify(receipt,null,2),contentType:'application/json'});
  expect(receipt).toMatchObject({mode:'canvas',strategy:'indexed-sprite',points:12001,vectorMode:'batched-vector-export',policy:'fixed',manual:true,raw:5.76});
  expect(receipt.marker.width).toBeCloseTo(11.52,3);
  expect(receipt.marker.height).toBeCloseTo(11.52,3);
  expect(receipt.marker.x).toBeCloseTo(receipt.center.x,3);
  expect(receipt.marker.y).toBeCloseTo(receipt.center.y,3);
  expect(Math.abs(receipt.canvasWidth-11.52)).toBeLessThanOrEqual(2/receipt.sx);
  expect(Math.abs(receipt.canvasHeight-11.52)).toBeLessThanOrEqual(2/receipt.sy);
  await root.locator('#scatterPlot').screenshot({path:testInfo.outputPath('fixed-canvas.png')});
  const exportSnapshot=p=>p.evaluate(()=>{
    const layer=Components.scatter.getExportSvg()?.querySelector('[data-export-layer="scatter-points"]');
    const payload=Components.scatter.getPayload();
    return {mode:layer?.getAttribute('data-render-mode'),
      paths:Array.from(layer?.querySelectorAll('path')||[],node=>node.outerHTML),
      payload,bitmap:!!layer?.querySelector('canvas,img')};
  });
  const before=await exportSnapshot(page);
  const captureLegendProjection=p=>p.evaluate(()=>{
    const tab=Main.session.getActiveTab();
    const owner=Components.scatter.__testHooks?.getSession?.(tab?.id,{create:false})||null;
    const root=document.querySelector('#scatterPage:not([hidden])');
    const svg=root?.querySelector('#scatterPlot svg');
    return {tabId:tab?.id||null,showLegend:tab?.payload?.config?.showLegend,
      legendAutoHidden:tab?.payload?.config?.legendAutoHidden,
      controlChecked:root?.querySelector('#scatterShowLegend')?.checked??null,
      controlsRuntime:owner?.cache?.controlsRuntime||null,
      renderedLegendCount:svg?.querySelectorAll('[data-layer*="legend"], [data-legend-viewport-content="true"]').length||0};
  });
  const beforeLegend=await captureLegendProjection(page);
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE',payloadMode:'full',
    includeRenderCacheInSnapshot:true,captureRenderCacheBeforeSnapshot:true,useWorker:false});
  const parsedArchive=await parseWorkspaceArchive(page,archive.base64);
  const archivedScatter=parsedArchive.session.tabs.find(tab=>tab.type==='scatter');
  const archivedLegend={showLegend:archivedScatter?.payload?.config?.showLegend,
    legendAutoHidden:archivedScatter?.payload?.config?.legendAutoHidden};
  expect(beforeLegend).toMatchObject({showLegend:true,legendAutoHidden:false,controlChecked:true});
  expect(beforeLegend.controlsRuntime).toMatchObject({legendUserOverride:false,legendAutoHidden:false});
  expect(archivedLegend).toEqual({showLegend:true,legendAutoHidden:false});
  const fresh=await browser.newContext({baseURL,viewport:{width:1600,height:1000}});
  try{
    const p=await fresh.newPage();await installLocalCdnOverrides(p);await p.goto('/index.html');
    await openWorkspaceArchiveBuffer(p,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'scatter'});
    await waitForDocumentOpenComplete(p);
    const id=await p.evaluate(()=>Main.session.workspaceState.activeTabId);
    await waitForComponentOwnerReady(p,'scatter',{expectedTabId:id,requireMountedRoot:true,requirePublished:true,requireIdle:true,timeout:90000});
    const after=await exportSnapshot(p);
    const afterLegend=await captureLegendProjection(p);
    const cacheHit=await p.evaluate(id=>Shared.renderCacheDiagnostics.getEvents().some(event=>event.tabId===id&&event.phase==='hydrate'&&event.outcome==='hit'),id);
    await testInfo.attach('cold-vector-export',{body:JSON.stringify({cacheHit,before:{mode:before.mode,paths:before.paths.length,bitmap:before.bitmap},after:{mode:after.mode,paths:after.paths.length,bitmap:after.bitmap},
      beforeLegend,archivedLegend,afterLegend},null,2),contentType:'application/json'});
    expect(cacheHit).toBe(true);
    expect(afterLegend).toMatchObject({showLegend:true,legendAutoHidden:false,controlChecked:true});
    expect(afterLegend.controlsRuntime).toMatchObject({legendUserOverride:false,legendAutoHidden:false});
    expect(after,JSON.stringify({beforeLegend,archivedLegend,afterLegend},null,2)).toEqual(before);
  }finally{await fresh.close();}

  // The same dense vector capability must coexist with accepted computed
  // statistics and survive a warm owner switch and a fresh archive recovery.
  const statistics=root.getByRole('tab',{name:'Statistics',exact:true});
  if(await statistics.count()) await statistics.click();
  await root.locator('#scatterRegressionMode').selectOption('linear');
  await root.locator('#scatterComputeStats').click();
  await expect(root.locator('#scatterStatsStatus')).toContainText('Statistics up to date.',{timeout:60000});
  await ready();
  const science=p=>p.evaluate(()=>{
    const tab=Main.session.getActiveTab(),owner=Components.scatter.__testHooks.getSession(tab.id);
    return {stats:Components.scatter.getPayload().config.stats,
      accepted:tab.payload.config.stats,
      status:Shared.workspaceTabs.getMountedRoot(tab.id,'scatter').querySelector('#scatterStatsStatus').textContent,
      signature:owner.state.stats.contextSignature};
  });
  const calculated=await exportSnapshot(page),calculatedScience=await science(page);
  expect(calculatedScience.stats).toEqual(calculatedScience.accepted);
  expect(calculatedScience.signature).toBeTruthy();
  expect(calculated.paths).toEqual(before.paths);
  const original=await page.evaluate(()=>Main.session.getActiveTab().id);
  await openComponentFromWelcome(page,{type:'scatter',pageId:'scatterPage'},{first:false,loadExample:true});
  await ready();
  const peer=await page.evaluate(()=>Main.session.getActiveTab().id);
  expect(peer).not.toBe(original);
  const peerSnapshot=await exportSnapshot(page);
  await page.evaluate(id=>Main.tabs.activateTab(id,{reason:'dense-vector-warm-owner-check'}),original);
  await ready();
  expect(await exportSnapshot(page)).toEqual(calculated);
  expect(await science(page)).toEqual(calculatedScience);
  await page.evaluate(id=>Main.tabs.activateTab(id,{reason:'dense-vector-peer-check'}),peer);
  await ready();
  expect(await exportSnapshot(page)).toEqual(peerSnapshot);
  // Save with the dense, computed owner inactive. Recovery must admit its
  // own graph and scientific state rather than the mounted peer's context.
  const computedArchive=await buildWorkspaceArchive(page,{scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE',payloadMode:'full',
    includeRenderCacheInSnapshot:true,captureRenderCacheBeforeSnapshot:true,useWorker:false});
  const coldComputed=await browser.newContext({baseURL,viewport:{width:1600,height:1000}});
  try{
    const p=await coldComputed.newPage();await installLocalCdnOverrides(p);await p.goto('/index.html');
    await openWorkspaceArchiveBuffer(p,Buffer.from(computedArchive.base64,'base64'),{reload:false,componentType:'scatter'});
    await waitForDocumentOpenComplete(p);
    const id=await p.evaluate(()=>Main.session.workspaceState.tabs.find(tab=>tab.type==='scatter'&&tab.payload.data.length>12000)?.id);
    expect(id).toBeTruthy();
    await p.evaluate(id=>Main.tabs.activateTab(id,{reason:'dense-vector-inactive-recovery-check'}),id);
    await waitForComponentOwnerReady(p,'scatter',{expectedTabId:id,requireMountedRoot:true,requirePublished:true,requireIdle:true,timeout:90000});
    expect(await p.evaluate(id=>Shared.renderCacheDiagnostics.getEvents().some(event=>event.tabId===id&&event.phase==='hydrate'&&event.outcome==='hit'),id)).toBe(true);
    expect(await exportSnapshot(p)).toEqual(calculated);
    expect(await science(p)).toEqual(calculatedScience);
  }finally{await coldComputed.close();}
});

for(const type of ['line','scatter']){
  test(type+' fixed physical marker dimensions survive shape changes, resize and reopening',async({page,browser,baseURL},testInfo)=>{
    test.setTimeout(180_000);
    await installLocalCdnOverrides(page);
    const viewport={width:1440,height:900};
    await page.setViewportSize(viewport);
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    const ready=(p,id)=>waitForComponentOwnerReady(p,type,{expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
    const root=p=>p.locator('#'+type+'Page:not([hidden])');
    const points=p=>root(p).locator('#'+type+'Plot [data-'+type+'-point-interaction]:not([data-point-proxy="1"])');
    const policy=p=>markerPolicyControl(p,type);
    const snapshot=(p,id)=>p.evaluate(({type,id})=>{
      const tab=Main.session.workspaceState.tabs.find(t=>t.id===id);
      const c=tab.payload.config;
      return JSON.parse(JSON.stringify({data:tab.payload.data,stats:tab.payload.stats??c.stats,
        policy:c.markerSizePolicy??null,legendLayout:c.legendLayout,
        size:c.dotSize,series:c.seriesStyles??c.labelStyles,shapes:c.groupShapes??c.labelShapes,
        globalShape:c.globalShape,manual:c.dotSizeOverrideEnabled,raw:c.dotSizeOverrideRaw}));
    },{type,id});
    const sizes=async p=>{
      const dimensions=nodes=>nodes.map(node=>{const b=node.getBBox();return Math.max(b.width,b.height);});
      return {marks:await points(p).evaluateAll(dimensions),
        legend:await root(p).locator('#'+type+'Plot '+(type==='line'?'[data-legend-marker]':'[data-legend-swatch]')).evaluateAll(dimensions)};
    };
    const expectSizes=(actual,diameter)=>{
      for(const group of [actual.marks,actual.legend]){
        expect(group.length).toBeGreaterThan(0);
        group.forEach(value=>expect(Math.abs(value-diameter)).toBeLessThan(0.002));
      }
    };
    const load=async first=>{
      await openComponentFromWelcome(page,{type,pageId:type+'Page',exampleButtonId:type+'LoadExample'},{first,loadExample:true});
      const id=await page.evaluate(()=>Main.session.getActiveTab().id);
      await ready(page,id);
      if(type==='scatter'){
        await selectReplicateMode(page,type,'grouped');
        await clickExampleButton(page,type);
        await ready(page,id);
      }
      await root(page).locator('#'+type+'ComputeStats').click();
      await expect(root(page).locator('#'+type+'StatsStatus')).toContainText('Statistics up to date.',{timeout:40000});
      await ready(page,id);
      return id;
    };
    const id=await load(true);
    const before=await snapshot(page,id);
    expect(before.policy).toBeNull();
    await expect(await policy(page)).toBeVisible();
    await (await policy(page)).check();await ready(page,id);
    expect((await snapshot(page,id)).policy).toBe('fixed');
    // Undo and redo while the Symbol panel stays open must refresh the checkbox and size projection in place.
    const openHost=page.locator('.font-toolbar-host[data-font-toolbar-scope="'+type+'"].font-toolbar-host--visible');
    const openPolicy=openHost.locator('[data-marker-size-policy-field="fixed"]');
    await expect(openPolicy).toBeChecked();
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);
    await ready(page,id);
    await expect(openHost).toBeVisible();
    await expect(openPolicy).not.toBeChecked();
    expect((await snapshot(page,id)).policy).toBeNull();
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),id)).toBe(true);
    await ready(page,id);
    await expect(openPolicy).toBeChecked();
    expect((await snapshot(page,id)).policy).toBe('fixed');
    await openHost.locator('.shared-shape-color-swatch').first().click();
    const openPicker=page.getByRole('dialog',{name:'Color picker'});
    await expect(openPicker.getByRole('spinbutton',{name:'Half-size (px)',exact:true})).toBeVisible();
    await page.keyboard.press('Escape');await ready(page,id);
    const legend=root(page).locator('#'+type+'ShowLegend');
    if(!await legend.isChecked()) await legend.check();
    const layout=await legendLayoutControls(page,type);
    await layout.field('matchMarkers').check();
    await ready(page,id);
    await clickVisibleMarker(page,points(page));
    const toolbar=page.locator('.font-toolbar-host[data-font-toolbar-scope="'+type+'"]').last();
    await expect(toolbar).toBeVisible();
    await toolbar.locator('.additional-line-controls-panel__field--scope select').first().selectOption('global');
    await toolbar.locator('.shared-shape-color-swatch').first().click();
    const picker=page.getByRole('dialog',{name:'Color picker'});
    await picker.locator('[data-shape-value="diamond"]').click();
    const size=picker.getByRole('spinbutton',{name:'Half-size (px)',exact:true});
    await expect(size).toBeVisible();
    await size.fill('5.76');await size.press('Tab');
    await expect(size).toHaveValue('5.76');
    await picker.screenshot({path:testInfo.outputPath('fixed-size-picker.png')});
    await page.keyboard.press('Escape');await ready(page,id);
    expectSizes(await sizes(page),11.52);
    const handle=root(page).locator('.svgbox .resizer-horizontal').first();
    await handle.scrollIntoViewIfNeeded();
    const box=await handle.boundingBox();expect(box).not.toBeNull();
    const frame=root(page).locator('.svgbox').first();
    const frameBefore=await frame.boundingBox();
    await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
    await page.mouse.down();await page.mouse.move(box.x+box.width/2,box.y+box.height/2+76,{steps:10});await page.mouse.up();
    await ready(page,id);
    expect(await frame.boundingBox()).not.toEqual(frameBefore);
    expectSizes(await sizes(page),11.52);
    const fixed=await snapshot(page,id);
    expect(fixed.data).toEqual(before.data);
    expect(fixed.stats).toEqual(before.stats);
    await root(page).locator('#'+type+'Plot').screenshot({path:testInfo.outputPath('fixed-graph.png')});
    await (await policy(page)).uncheck();await ready(page,id);
    const legacy=await snapshot(page,id);
    expect(legacy.policy).toBeNull();
    expect((await sizes(page)).marks.some(value=>Math.abs(value-11.52)>0.1)).toBe(true);
    const peer=await load(false),peerBefore=await snapshot(page,peer);
    expect(peerBefore.policy).toBeNull();
    expect(await snapshot(page,id)).toEqual(legacy);
    const history=async(phase,expected)=>{
      expect(await page.evaluate(({id,phase})=>Shared.undoManager[phase]({tabId:id}),{id,phase})).toBe(true);
      await expect.poll(()=>snapshot(page,id)).toEqual(expected);
      expect(await snapshot(page,peer)).toEqual(peerBefore);
    };
    await history('undo',fixed);await history('redo',legacy);await history('undo',fixed);
    await page.evaluate(id=>Main.tabs.activateTab(id),id);await ready(page,id);
    await expect(await policy(page)).toBeChecked();
    expectSizes(await sizes(page),11.52);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE',payloadMode:'full',
      includeRenderCacheInSnapshot:true,captureRenderCacheBeforeSnapshot:true,useWorker:false});
    const fresh=await browser.newContext({baseURL,viewport});
    try{
      const p=await fresh.newPage();await installLocalCdnOverrides(p);await p.goto('/index.html');
      await openWorkspaceArchiveBuffer(p,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(p);
      const ids=await p.evaluate(type=>Main.session.workspaceState.tabs.filter(t=>t.type===type).map(t=>t.id),type);
      expect(ids).toHaveLength(2);
      await p.evaluate(id=>Main.tabs.activateTab(id),ids[0]);await ready(p,ids[0]);
      expect(await snapshot(p,ids[0])).toEqual(fixed);
      await expect(await policy(p)).toBeChecked();expectSizes(await sizes(p),11.52);
      await p.evaluate(id=>Main.tabs.activateTab(id),ids[1]);await ready(p,ids[1]);
      expect(await snapshot(p,ids[1])).toEqual(peerBefore);await expect(await policy(p)).not.toBeChecked();
    }finally{await fresh.close();}
  });
}

// Shape history shares the same ordinary owner transaction as independent
// marker paint. Use real picker interactions, not payload mutations.
for(const type of ['box','scatter','line','pca']){
  test(type+' ordinary shape history restores inherited and scoped styles and cold archive',async({page,browser,baseURL},testInfo)=>{
    test.setTimeout(180_000);
    await installLocalCdnOverrides(page);
    const viewport={width:1440,height:900};
    await page.setViewportSize(viewport);
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    const ready=(p,id)=>waitForComponentOwnerReady(p,type,{expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
    const plot=p=>p.locator('#'+type+'Page:not([hidden]) #'+type+'Plot');
    const points=p=>plot(p).locator('[data-'+type+'-point-interaction]:not([data-point-proxy="1"])');
    const snapshot=(p,id)=>p.evaluate(({type,id})=>{
      const payload=Main.session.workspaceState.tabs.find(tab=>tab.id===id).payload;
      const c=payload.config;
      let style;
      if(type==='box') style={global:c.pointGlobalStyle,points:c.pointStyles||{},plots:c.plotStyles||{}};
      else if(type==='scatter') style={globalShape:c.globalShape,labelShapes:c.labelShapes||{},labelStyles:c.labelStyles||{}};
      else if(type==='line') style={groupShapes:c.groupShapes,seriesStyles:c.seriesStyles||{}};
      else style={pointStyleScopes:c.pointStyleScopes,labelShapes:c.labelShapes||{},groupShapes:c.grouped?.shapes||[]};
      return {data:payload.data,stats:payload.stats??c.stats,style};
    },{type,id});
    const scene=p=>points(p).evaluateAll(nodes=>nodes.map(node=>{
      const attrs=['d','cx','cy','r','x','y','width','height','transform','fill','stroke','stroke-width','fill-opacity','stroke-opacity'];
      const marks=node.matches('path,circle,rect,ellipse,polygon')?[node]:Array.from(node.querySelectorAll('path,circle,rect,ellipse,polygon'));
      return marks.map(mark=>[mark.tagName,...attrs.map(key=>mark.getAttribute(key))]);
    }));
    const load=async first=>{
      await openComponentFromWelcome(page,{type,pageId:type+'Page',exampleButtonId:type+'LoadExample'},{first,loadExample:true});
      const id=await page.evaluate(()=>Main.session.getActiveTab().id);await ready(page,id);
      if(type==='box'){await page.locator('#boxGraphType').selectOption('strip');await ready(page,id);}
      await expect(points(page).first()).toBeVisible();
      return id;
    };
    const activate=async(p,id)=>{
      await p.evaluate(id=>Main.tabs.activateTab(id),id);await ready(p,id);
    };
    const edit=async(id,shape,local=false)=>{
      await page.keyboard.press('Escape');
      // Select a real hit target, not a covered mark at the bottom of the SVG stack.
      await clickVisibleMarker(page, points(page));
      const toolbar=page.locator('.font-toolbar-host[data-font-toolbar-scope="'+type+'"]').last();
      await expect(toolbar).toBeVisible();
      const scope=toolbar.locator('.additional-line-controls-panel__field--scope select').first();
      if(local){
        const option=scope.locator('option:not([disabled]):not([value="global"])').first();
        await expect(option).toHaveCount(1);
        await scope.selectOption(await option.getAttribute('value'));
      }else await scope.selectOption('global');
      await toolbar.locator('.shared-shape-color-swatch').first().click();
      const picker=page.getByRole('dialog',{name:'Color picker'});
      const mark=picker.locator('[data-shape-value="'+shape+'"]');
      await expect(mark).toBeVisible();await mark.click();
      await expect(picker.locator('.shared-color-picker__shape-input[value="'+shape+'"]')).toBeChecked();
      if(type==='box') await picker.screenshot({path:testInfo.outputPath(shape+'-picker.png')});
      await page.keyboard.press('Escape');await ready(page,id);
    };
    const history=async(id,phase,expected)=>{
      expect(await page.evaluate(({id,phase})=>Shared.undoManager[phase]({tabId:id}),{id,phase})).toBe(true);
      await expect.poll(()=>snapshot(page,id)).toEqual(expected);
    };
    const a=await load(true),original=await snapshot(page,a),originalScene=await scene(page);
    expect(originalScene.length).toBeGreaterThan(0);
    const shapes=type==='box'?['cross','plus','circle-dot','square-dot','circle-cross']:['cross','plus'];
    for(const shape of shapes){
      const before=await snapshot(page,a),beforeScene=await scene(page);
      await edit(a,shape);
      const after=await snapshot(page,a),afterScene=await scene(page);
      expect(after.data).toEqual(original.data);expect(after.stats).toEqual(original.stats);
      expect(after.style).not.toEqual(before.style);
      expect(afterScene).not.toEqual(beforeScene);
      expect(afterScene.length).toBe(beforeScene.length);
      expect(JSON.stringify(afterScene)).not.toMatch(/NaN|Infinity/);
      await plot(page).screenshot({path:testInfo.outputPath(shape+'-graph.png')});
      await history(a,'undo',before);await ready(page,a);expect(await scene(page)).toEqual(beforeScene);
      await history(a,'redo',after);await ready(page,a);expect(await scene(page)).toEqual(afterScene);
    }
    const global=await snapshot(page,a),globalScene=await scene(page);
    await edit(a,'square',true);
    const scoped=await snapshot(page,a),scopedScene=await scene(page);
    expect(scoped.style).not.toEqual(global.style);
    expect(scopedScene).not.toEqual(globalScene);
    const b=await load(false),peer=await snapshot(page,b),peerScene=await scene(page);
    expect(b).not.toBe(a);expect(await snapshot(page,a)).toEqual(scoped);
    await history(a,'undo',global);expect(await snapshot(page,b)).toEqual(peer);
    await history(a,'redo',scoped);expect(await snapshot(page,b)).toEqual(peer);
    await activate(page,a);expect(await scene(page)).toEqual(scopedScene);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE',payloadMode:'full'});
    const fresh=await browser.newContext({baseURL,viewport});
    try{
      const p=await fresh.newPage();await installLocalCdnOverrides(p);await p.goto('/index.html');
      await openWorkspaceArchiveBuffer(p,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(p);
      const ids=await p.evaluate(type=>Main.session.workspaceState.tabs.filter(t=>t.type===type).map(t=>t.id),type);
      expect(ids).toHaveLength(2);
      await activate(p,ids[0]);expect(await snapshot(p,ids[0])).toEqual(scoped);expect(await scene(p)).toEqual(scopedScene);
      await activate(p,ids[1]);expect(await snapshot(p,ids[1])).toEqual(peer);expect(await scene(p)).toEqual(peerScene);
      expect(await snapshot(p,ids[0])).toEqual(scoped);
    }finally{await fresh.close();}
  });
}

for(const type of ['box','scatter','line','pca']){
  test(type+' ordinary marker size history preserves inherited settings',async({page,browser,baseURL},testInfo)=>{
    test.setTimeout(180_000);
    await installLocalCdnOverrides(page);
    const viewport={width:1440,height:900};
    await page.setViewportSize(viewport);
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    const ready=(p,id)=>waitForComponentOwnerReady(p,type,{expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
    const load=async first=>{
      await openComponentFromWelcome(page,{type,pageId:type+'Page',exampleButtonId:type+'LoadExample'},{first,loadExample:true});
      const id=await page.evaluate(()=>Main.session.getActiveTab().id);
      await ready(page,id);
      if(type==='box'){
        await page.locator('#boxGraphType').selectOption('strip');
        await ready(page,id);
      }
      return id;
    };
    const activate=async(p,id)=>{
      await p.evaluate(id=>Main.tabs.activateTab(id),id);
      await ready(p,id);
    };
    const points=p=>p.locator('#'+type+'Plot [data-'+type+'-point-interaction]:not([data-point-proxy="1"])');
    const snapshot=(p,id)=>p.evaluate(({type,id})=>{
      const p=Main.session.workspaceState.tabs.find(tab=>tab.id===id).payload;
      const c=p.config;
      const style=type==='box'?{global:c.pointGlobalStyle,points:c.pointStyles,plots:c.plotStyles}
        :type==='scatter'?{size:c.dotSize,enabled:c.dotSizeOverrideEnabled,raw:c.dotSizeOverrideRaw,labels:c.labelStyles}
        :type==='line'?{size:c.dotSize,series:c.seriesStyles}
        :{scopes:c.pointStyleScopes};
      return JSON.parse(JSON.stringify({data:p.data,stats:p.stats??c.stats,style}));
    },{type,id});
    const scene=p=>points(p).evaluateAll(nodes=>nodes.map(node=>{
      const attrs=['d','cx','cy','r','x','y','width','height','transform','stroke-width'];
      return [node.tagName,...attrs.map(key=>node.getAttribute(key))];
    }));
    const selectSizeScope=async(local)=>{
      await page.keyboard.press('Escape');
      await clickVisibleMarker(page,points(page));
      const toolbar=page.locator('.font-toolbar-host[data-font-toolbar-scope="'+type+'"]').last();
      await expect(toolbar).toBeVisible();
      const scope=toolbar.locator('.additional-line-controls-panel__field--scope select').first();
      if(local){
        const option=scope.locator('option:not([disabled]):not([value="global"])').first();
        await expect(option).toHaveCount(1);
        await scope.selectOption(await option.getAttribute('value'));
      }else await scope.selectOption('global');
      return toolbar;
    };
    const edit=async(id,local,operation='manual')=>{
      const toolbar=await selectSizeScope(local);
      await toolbar.locator('.shared-shape-color-swatch').first().click();
      const picker=page.getByRole('dialog',{name:'Color picker'});
      const size=picker.getByRole('spinbutton',{name:'Size',exact:true});
      await expect(size).toBeVisible();
      const base=await size.evaluate(input=>Shared.chartStyle.dimensionField.stepBase(input));
      expect(base).not.toBeNull();
      const prior=await size.inputValue();
      if(operation==='manual'&&local&&prior===''){
        await expect(size).toHaveAttribute('placeholder',/^Inherit · |^Auto · /);
        await expect(size).toHaveAttribute('aria-description',/effective:/);
      }
      const next=operation==='clear'?'':operation==='invalid'?'-1':String(Number((base+4.125).toFixed(6)));
      await size.fill(next);
      await size.press('Tab');
      await expect(size).toHaveValue(operation==='invalid'?prior:next);
      await picker.screenshot({path:testInfo.outputPath((local?'local':'global')+'-'+operation+'-size-picker.png')});
      await page.keyboard.press('Escape');
      await ready(page,id);
    };
    const history=async(id,phase,expected)=>{
      expect(await page.evaluate(({id,phase})=>Shared.undoManager[phase]({tabId:id}),{id,phase})).toBe(true);
      await expect.poll(()=>snapshot(page,id)).toEqual(expected);
    };
    const id=await load(true);
    await expect(points(page).first()).toBeVisible();
    const before=await snapshot(page,id),beforeScene=await scene(page);
    await edit(id,true);
    const after=await snapshot(page,id),afterScene=await scene(page);
    expect(after.style).not.toEqual(before.style);
    expect(afterScene).not.toEqual(beforeScene);
    expect(after.data).toEqual(before.data);
    expect(after.stats).toEqual(before.stats);
    await history(id,'undo',before);
    await ready(page,id);expect(await scene(page)).toEqual(beforeScene);
    await history(id,'redo',after);
    await ready(page,id);expect(await scene(page)).toEqual(afterScene);
    await edit(id,true,'invalid');
    expect(await snapshot(page,id)).toEqual(after);
    await edit(id,true,'clear');
    const inherited=await snapshot(page,id),inheritedScene=await scene(page);
    expect(inherited.style).not.toEqual(after.style);
    expect(inherited.data).toEqual(before.data);
    expect(inherited.stats).toEqual(before.stats);
    expect(inheritedScene).toEqual(beforeScene);
    await history(id,'undo',after);await ready(page,id);expect(await scene(page)).toEqual(afterScene);
    await history(id,'redo',inherited);await ready(page,id);expect(await scene(page)).toEqual(inheritedScene);
    // Both proxy gestures start from the effective figure dimension, not
    // a fabricated authored zero when the selected scope inherits its size.
    const historyPointer=()=>page.evaluate(id=>Shared.undoManager.getTabHistoryInfo(id).pointer,id);
    for(const gesture of ['wheel','drag']){
      const toolbar=await selectSizeScope(true);
      const chip=toolbar.locator('.shared-shape-color-swatch').first();
      const field=toolbar.locator('input[aria-label="Marker size"]');
      const start=await field.evaluate(input=>({authored:input.value,
        effective:Shared.chartStyle.dimensionField.stepBase(input),step:Number(input.dataset.wheelStep)}));
      expect(start.effective).not.toBeNull();
      expect(start.step).toBeGreaterThan(0);
      expect(start.authored).toBe('');
      const pointer=await historyPointer();
      await chip.hover();
      if(gesture==='wheel') await page.mouse.wheel(0,-120);
      else{
        const bounds=await chip.boundingBox();
        expect(bounds).toBeTruthy();
        const x=bounds.x+bounds.width/2,y=bounds.y+bounds.height/2;
        await page.keyboard.down('Alt');
        try{
          await page.mouse.move(x,y);await page.mouse.down();
          await page.mouse.move(x+24,y,{steps:3});await page.mouse.up();
        }finally{await page.keyboard.up('Alt');}
      }
      await expect.poll(historyPointer).toBe(pointer+1);
      await ready(page,id);
      const changed=await snapshot(page,id);
      const changedScene=await scene(page);
      expect(changed.style).not.toEqual(inherited.style);
      expect(changed.data).toEqual(inherited.data);
      expect(changed.stats).toEqual(inherited.stats);
      expect(changedScene).not.toEqual(inheritedScene);
      const updatedToolbar=await selectSizeScope(true);
      const updatedField=updatedToolbar.locator('input[aria-label="Marker size"]');
      const authored=await updatedField.evaluate(input=>({value:input.value,
        effective:Shared.chartStyle.dimensionField.stepBase(input)}));
      const expected=start.effective+start.step*(gesture==='wheel'?1:3);
      expect(authored.value).not.toBe('');
      expect(Number(authored.value)).toBeCloseTo(expected,9);
      expect(authored.effective).toBeCloseTo(expected,9);
      await history(id,'undo',inherited);await ready(page,id);
      expect(await scene(page)).toEqual(inheritedScene);
      await history(id,'redo',changed);await ready(page,id);
      expect(await scene(page)).toEqual(changedScene);
      await history(id,'undo',inherited);await ready(page,id);
    }
    await history(id,'undo',after);await ready(page,id);
    await edit(id,false);
    const globalStyle=await snapshot(page,id),globalScene=await scene(page);
    expect(globalStyle.style).not.toEqual(after.style);
    expect(globalScene).not.toEqual(afterScene);
    expect(globalStyle.data).toEqual(before.data);
    expect(globalStyle.stats).toEqual(before.stats);
    if(type==='scatter') expect(globalStyle.style.enabled).toBe(true);
    const peer=await load(false),peerState=await snapshot(page,peer),peerScene=await scene(page);
    expect(await snapshot(page,id)).toEqual(globalStyle);
    await history(id,'undo',after);expect(await snapshot(page,peer)).toEqual(peerState);
    await history(id,'undo',before);expect(await snapshot(page,peer)).toEqual(peerState);
    await history(id,'redo',after);expect(await snapshot(page,peer)).toEqual(peerState);
    await history(id,'redo',globalStyle);expect(await snapshot(page,peer)).toEqual(peerState);
    await activate(page,id);expect(await scene(page)).toEqual(globalScene);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE',payloadMode:'full'});
    const fresh=await browser.newContext({baseURL,viewport});
    try{
      const p=await fresh.newPage();await installLocalCdnOverrides(p);await p.goto('/index.html');
      await openWorkspaceArchiveBuffer(p,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(p);
      const ids=await p.evaluate(type=>Main.session.workspaceState.tabs.filter(t=>t.type===type).map(t=>t.id),type);
      expect(ids).toHaveLength(2);
      await activate(p,ids[0]);expect(await snapshot(p,ids[0])).toEqual(globalStyle);expect(await scene(p)).toEqual(globalScene);
      await activate(p,ids[1]);expect(await snapshot(p,ids[1])).toEqual(peerState);expect(await scene(p)).toEqual(peerScene);
      expect(await snapshot(p,ids[0])).toEqual(globalStyle);
    }finally{await fresh.close();}
  });
}
