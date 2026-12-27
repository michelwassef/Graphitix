const {test,expect}=require('@playwright/test');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {openComponentFromWelcome,clickExpectedExampleButton,waitForDocumentOpenComplete}=require('../helpers/workspaceDriver');
const {waitForComponentOwnerReady}=require('../helpers/contractWaits');
const {selectReplicateMode}=require('../helpers/uiDriver');
const {buildWorkspaceArchive,openWorkspaceArchiveBuffer}=require('../helpers/archiveDriver');

test('ordinary raw single and grouped Area fills have independent paint and owner history',async({page,browser,baseURL})=>{
  test.setTimeout(150000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  const ready=(page,id)=>waitForComponentOwnerReady(page,'line',{expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
  const read=(page,id)=>page.evaluate(id=>{
    const t=Main.session.workspaceState.tabs.find(tab=>tab.id===id),p=Components.line.getPayload({tabId:id});
    const rows=p.data.slice();
    while(rows.length>1&&rows.at(-1).every(v=>v==='')) rows.pop();
    return {data:rows,binding:t.dataBindings,styles:p.config.seriesStyles,mode:p.config.displayMode,format:p.config.tableFormat};
  },id);
  const scene=page=>page.evaluate(()=>{
    const svg=document.querySelector('#linePlot #lineSvg');
    const marks=role=>[...svg.querySelectorAll('path[data-line-style-role="'+role+'"]')].map(n=>({
      series:n.dataset.series,d:n.getAttribute('d'),fill:n.getAttribute('fill'),opacity:n.getAttribute('fill-opacity'),
      stroke:n.getAttribute('stroke'),strokeOpacity:n.getAttribute('stroke-opacity'),display:n.style.display
    }));
    const groups=[...svg.querySelectorAll('[data-layer="line-series-composition"] > [data-series-paint-key]')].map(n=>({
      key:n.dataset.seriesPaintKey,roles:[...n.children].map(c=>c.dataset.lineStyleRole||
        (c.querySelector('[data-line-error-bar]')?'errors':c.dataset.lineUncertaintyBandLayer?'band':'unknown'))
    }));
    return {area:marks('area'),lines:marks('line'),groups,legend:[...svg.querySelectorAll('[data-legend-area="1"]')].map(n=>[n.getAttribute('fill'),n.getAttribute('fill-opacity')])};
  });
  const activate=async(page,id)=>{await page.evaluate(id=>Main.tabs.activateTab(id),id);await ready(page,id);};
  const load=async(first,grouped)=>{
    await openComponentFromWelcome(page,{type:'line',pageId:'linePage'},{first});
    const id=await page.evaluate(()=>Main.session.getActiveTab().id);
    if(grouped) await selectReplicateMode(page,'line','grouped');
    await clickExpectedExampleButton(page,'lineLoadExample');await ready(page,id);
    expect((await read(page,id)).format).toBe(grouped?'grouped':'single');
    await page.locator('#lineDisplayMode').selectOption('area');await ready(page,id);
    expect((await scene(page)).area.length).toBeGreaterThan(0);
    return id;
  };
  const show=async(global=true)=>{
    await page.locator('#linePage').getByRole('tab',{name:'General',exact:true}).click();
    if(global) await page.locator('#linePage').getByRole('tab',{name:'Format',exact:true}).click();
    else await page.locator('#linePlot path[data-line-style-role="area"]').first().dispatchEvent('click');
    const panel=page.locator('[data-line-area-panel="1"]:visible');
    await expect(panel).toBeVisible();
    if(global) await panel.getByRole('combobox',{name:'Area fill scope'}).selectOption('global');
    return panel;
  };
  const style=async(id,color,transparency)=>{
    let panel=await show();
    await panel.getByRole('button',{name:/Area fill color/}).click();
    await page.locator('.shared-color-picker[data-visible="1"] [data-color="'+color+'"]').first().click();
    await page.keyboard.press('Escape');await ready(page,id);
    panel=await show();
    await panel.getByRole('spinbutton',{name:'Area fill transparency (%)'}).fill(String(transparency));
    await panel.getByRole('spinbutton',{name:'Area fill transparency (%)'}).press('Tab');await ready(page,id);
    const result=await scene(page);
    expect(result.area.length).toBeGreaterThan(0);
    expect(result.area.every(n=>n.fill.toLowerCase()===color.toLowerCase()&&Number(n.opacity)===1-transparency/100)).toBe(true);
    expect(result.legend.length).toBe(result.area.length);
    expect(result.legend.every(([c,o])=>c.toLowerCase()===color.toLowerCase()&&Number(o)===1-transparency/100)).toBe(true);
  };
  const a=await load(true,false);
  await style(a,'#C00000',20);
  // A fill-only graph remains configurable even after every fill is hidden.
  let panel=await show();
  await panel.getByRole('checkbox',{name:'Show area fill'}).uncheck();await ready(page,a);
  expect((await scene(page)).area).toHaveLength(0);
  panel=await show();
  await panel.getByRole('checkbox',{name:'Show area fill'}).check();await ready(page,a);
  const before=await read(page,a),beforeScene=await scene(page);
  await show(false);
  await page.locator('.line-point-controls:visible').getByRole('checkbox',{name:/Connect points for/}).uncheck();
  await ready(page,a);
  const first=await read(page,a),firstScene=await scene(page);
  expect(firstScene.area).toEqual(beforeScene.area);
  expect(firstScene.lines.filter(n=>n.display==='none')).toHaveLength(1);
  expect(first.data).toEqual(before.data);
  // Formatting does not depend on a visible area or connecting stroke.
  panel=await show();
  await panel.getByRole('checkbox',{name:'Show area fill'}).uncheck();await ready(page,a);
  expect((await scene(page)).area).toHaveLength(0);
  panel=await show();
  await panel.getByRole('checkbox',{name:'Show area fill'}).check();await ready(page,a);
  expect((await scene(page)).area).toEqual(firstScene.area);
  // Return the owner's history to its original position for inactive replay.
  expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),a)).toBe(true);
  expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),a)).toBe(true);
  await ready(page,a);
  expect(await read(page,a)).toEqual(first);
  const b=await load(false,true);await style(b,'#0070C0',60);
  const second=await read(page,b),secondScene=await scene(page);
  expect(await read(page,a)).toEqual(first);
  expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),a)).toBe(true);
  expect(await read(page,a)).toEqual(before);
  expect(await read(page,b)).toEqual(second);
  expect(await scene(page)).toEqual(secondScene);
  expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),a)).toBe(true);
  expect(await read(page,a)).toEqual(first);
  await activate(page,a);expect(await scene(page)).toEqual(firstScene);
  const showLayers=async()=>{
    await page.locator('#linePage').getByRole('tab',{name:'General',exact:true}).click();
    await page.locator('#linePage').getByRole('tab',{name:'Format',exact:true}).click();
    const layers=page.locator('[data-series-layering-panel]:visible');
    await expect(layers).toBeVisible();
    return layers;
  };
  let layers=await showLayers();
  await expect(layers.getByRole('combobox',{name:'Series composition'})).toHaveValue('roles');
  await layers.getByRole('combobox',{name:'Series composition'}).selectOption('series');
  await ready(page,a);
  const enabled=await read(page,a),enabledScene=await scene(page);
  const keys=enabledScene.groups.map(g=>g.key);
  expect(keys.length).toBeGreaterThan(1);
  expect(keys).toEqual(firstScene.lines.map(n=>n.series));
  expect(enabledScene.groups.every(g=>g.roles.includes('area')&&g.roles.includes('line')&&g.roles.includes('markers'))).toBe(true);
  layers=await showLayers();
  await layers.getByRole('combobox',{name:'Layering dataset'}).selectOption(keys[0]);
  const position=layers.getByRole('combobox',{name:'Dataset layer position'});
  const top=await position.locator('option').last().getAttribute('value');
  expect(await position.selectOption({value:top})).toEqual([top]);await ready(page,a);
  const layered=await read(page,a),layeredScene=await scene(page);
  expect(layeredScene.groups.map(g=>g.key)).toEqual([...keys.slice(1),keys[0]]);
  expect(layeredScene.area.map(n=>n.series)).toEqual(layeredScene.groups.map(g=>g.key));
  expect(layered.data).toEqual(first.data);
  expect(layered.binding).toEqual(first.binding);
  const byKey=items=>items.slice().sort((x,y)=>x.series.localeCompare(y.series));
  expect(byKey(layeredScene.area)).toEqual(byKey(firstScene.area));
  expect(byKey(layeredScene.lines)).toEqual(byKey(firstScene.lines));
  expect(layeredScene.legend).toEqual(firstScene.legend);
  await activate(page,b);
  expect(await scene(page)).toEqual(secondScene);
  expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),a)).toBe(true);
  expect(await read(page,a)).toEqual(enabled);
  expect(await read(page,b)).toEqual(second);
  expect(await scene(page)).toEqual(secondScene);
  expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),a)).toBe(true);
  expect(await read(page,a)).toEqual(layered);
  await activate(page,a);expect(await scene(page)).toEqual(layeredScene);
  layers=await showLayers();
  await expect(layers.getByRole('combobox',{name:'Series composition'})).toHaveValue('series');
  await page.screenshot({path:test.info().outputPath('series-layering-desktop.png')});
  await page.setViewportSize({width:1280,height:800});
  layers=await showLayers();
  await expect(layers.getByRole('combobox',{name:'Layering dataset'})).toBeVisible();
  await layers.getByRole('combobox',{name:'Layering dataset'}).selectOption(keys[0]);
  await expect(layers.getByRole('combobox',{name:'Dataset layer position'})).toHaveValue(top);
  await page.screenshot({path:test.info().outputPath('series-layering-narrow.png')});
  await page.setViewportSize({width:1920,height:1080});await ready(page,a);
  expect(await read(page,a)).toEqual(layered);
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
  const cold=await browser.newContext({baseURL,viewport:{width:1920,height:1080}});
  try{
    const reopened=await cold.newPage();await installLocalCdnOverrides(reopened);await reopened.goto('/index.html');
    await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'line'});
    await waitForDocumentOpenComplete(reopened);
    const ids=await reopened.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.type==='line').map(t=>t.id));
    expect(ids).toHaveLength(2);
    for(const [id,state,render] of [[ids[0],layered,layeredScene],[ids[1],second,secondScene]]){
      await activate(reopened,id);
      expect(await read(reopened,id)).toEqual(state);
      expect(await scene(reopened)).toEqual(render);
      await expect(reopened.locator('#lineAreaFormat')).toHaveCount(0);
      await reopened.locator('#linePage').getByRole('tab',{name:'General',exact:true}).click();
      await reopened.locator('#linePage').getByRole('tab',{name:'Format',exact:true}).click();
      await expect(reopened.locator('[data-line-area-panel="1"]:visible')).toBeVisible();
    }
  }finally{await cold.close();}
});
