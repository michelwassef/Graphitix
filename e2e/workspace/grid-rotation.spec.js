const assert = require('node:assert/strict');
const { test } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { clickExampleButton, clickWorkspaceTab } = require('../helpers/uiDriver');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const { openComponentFromWelcome, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { getComponentByType } = require('../../test-support/componentCatalog');
const { waitForOwnerReady } = require('../../test-support/readiness');

async function gridStroke(page, svgId){
  return page.waitForFunction(id => {
    const svg = document.getElementById(id);
    for(const path of svg?.querySelectorAll('[data-grid-control="1"]:not([data-grid-hit-overlay])') || []){
      if(typeof path.getTotalLength !== 'function' || getComputedStyle(path).stroke === 'none') continue;
      const ctm = path.getScreenCTM();
      if(!ctm) continue;
      const length = path.getTotalLength();
      for(let step=1;step<100;step+=1){
        const {x,y} = path.getPointAtLength(length * step / 100).matrixTransform(ctm);
        const hit = document.elementFromPoint(x,y);
        if(hit?.closest('[data-grid-control="1"]') && (id === 'boxSvg' || hit === document.elementFromPoint(x+1,y+1))) return {x,y};
      }
    }
    return false;
  },svgId).then(handle => handle.jsonValue());
}

for(const type of ['box','scatter','pca','line','surface']){
  test(`${type} grid click and 3D drag use the real stroke`, async ({page,browser,baseURL,browserName}, testInfo) => {
    const component = getComponentByType(type);
    const svgId = `${type}Svg`;
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1365,height:768});
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    await openComponentFromWelcome(page,component,{first:true,loadExample:true});
    const id = await page.evaluate(() => Main.session.getActiveTab().id);
    const ready = () => waitForOwnerReady(page,{type,expectedTabId:id,requireIdle:true});
    const root = page.locator(`#${component.pageId}:not([hidden])`);
    const toolbar = root.locator('.workspace-toolbar');
    await toolbar.getByRole('tab',{name:'General',exact:true}).click();
    if(['scatter','pca','line'].includes(type)){
      await root.locator(`#${type}ViewMode`).selectOption('3d');
      await ready();
      if(type === 'scatter' || type === 'line'){
        await clickExampleButton(page, component);
        await ready();
      }
    }
    const showGrid = root.locator(`#${type}ShowGrid`);
    if(!await showGrid.isChecked()) await showGrid.check();
    await ready();
    const snapshot = () => page.evaluate(svgId => {
      const tab = Main.session.getActiveTab();
      const state = document.getElementById(svgId).__plot3dRotationControl?.state;
      return {rotation:state ? [state.x,state.y,state.z] : null,
        history:Shared.undoManager.getTabHistoryInfo({tabId:tab.id})};
    },svgId);
    const before = await snapshot();
    const panel = toolbar.locator('.grid-controls-panel:visible');
    let hit = await gridStroke(page,svgId);
    await page.mouse.click(hit.x,hit.y);
    await panel.waitFor({state:'visible'});
    assert.deepEqual(await snapshot(),before);
    await page.screenshot({path:testInfo.outputPath(`${type}-grid.png`)});
    if(type === 'box') return;
    await toolbar.getByRole('tab',{name:'General',exact:true}).click();
    hit = await gridStroke(page,svgId);
    await page.mouse.move(hit.x,hit.y);
    await page.mouse.down();
    await page.mouse.move(hit.x+1,hit.y+1);
    await page.mouse.up();
    await panel.waitFor({state:'visible'});
    assert.deepEqual(await snapshot(),before);
    await toolbar.getByRole('tab',{name:'General',exact:true}).click();
    hit = await gridStroke(page,svgId);
    await page.mouse.move(hit.x,hit.y);
    await page.mouse.down();
    await page.mouse.move(hit.x+45,hit.y+20,{steps:5});
    await page.mouse.up();
    await ready();
    const rotated = await snapshot();
    assert.notDeepEqual(rotated.rotation,before.rotation);
    assert.equal(rotated.history.pointer,before.history.pointer+1);
    assert.equal(rotated.history.stackLength,rotated.history.pointer+1);
    assert.equal(await panel.count(),0);
    assert.equal(await page.evaluate(tabId => Shared.undoManager.undo({tabId}),id),true);
    await ready();
    assert.deepEqual((await snapshot()).rotation,before.rotation);
    assert.equal(await page.evaluate(tabId => Shared.undoManager.redo({tabId}),id),true);
    await ready();
    assert.deepEqual((await snapshot()).rotation,rotated.rotation);
    if(type === 'pca'){
      // Cached SVG markup contains the strokes but no runtime event handlers.
      const cacheReady=await page.evaluate(() => {
        const tab=Main.session.getActiveTab();
        const svg=document.getElementById('pcaSvg');
        svg.replaceWith(svg.cloneNode(true));
        return Shared.componentLifecycle.rehydrateRenderCacheInteractions('pca',{tab,tabId:tab.id});
      });
      assert.equal(cacheReady,true);
      hit=await gridStroke(page,svgId);
      await page.mouse.click(hit.x,hit.y);
      await panel.waitFor({state:'visible'});
      assert.deepEqual(await snapshot(),rotated);
    }
    if(type === 'scatter'){
      hit=await gridStroke(page,svgId);
      await page.mouse.click(hit.x,hit.y);
      await panel.waitFor({state:'visible'});
      const readColor=() => page.evaluate(() => Main.session.getActiveTab().payload.config.gridStyle.color);
      const previousColor=await readColor();
      const color='#b52d78';
      const expectGridColor=async expected => {
        await ready();
        await page.waitForFunction(({svgId,expected}) => {
          const svg=document.getElementById(svgId);
          const strokes=Array.from(svg?.querySelectorAll('[data-grid-control="1"]')||[])
            .filter(node => ['path','line'].includes(node.localName) && !node.closest('[data-grid-hit-layer]'));
          return strokes.some(node => (node.getAttribute('stroke')||node.parentNode.getAttribute('stroke'))===expected);
        },{svgId,expected});
        assert.equal(await readColor(),expected);
      };
      await panel.getByTitle('Click to edit grid line color. Wheel or Alt+drag to adjust line thickness.').click();
      const hex=page.locator('.shared-color-picker[data-visible="1"] .shared-color-picker__hex-input');
      await hex.fill(color);
      await hex.press('Enter');
      await expectGridColor(color);
      assert.equal(await page.evaluate(tabId => Shared.undoManager.undo({tabId}),id),true);
      await expectGridColor(previousColor);
      assert.equal(await page.evaluate(tabId => Shared.undoManager.redo({tabId}),id),true);
      await expectGridColor(color);
    }
    if(type !== 'surface') return;

    const beginDrag = async () => {
      const {x,y} = await gridStroke(page,svgId);
      await page.mouse.move(x,y);
      await page.mouse.down();
      await page.mouse.move(x+20,y+10);
      // One more native pointer move applies pending capture.
      await page.mouse.move(x+24,y+12);
    };
    await beginDrag();
    await page.locator(`#${svgId}`).evaluate(svg => {
      const {pointerId}=svg.__plot3dRotationControl.pointerState;
      if(!svg.hasPointerCapture(pointerId)) throw new Error('Expected native SVG pointer capture');
      svg.releasePointerCapture(pointerId);
    });
    await page.mouse.move(hit.x+25,hit.y+13);
    await page.mouse.up();
    await ready();
    assert.deepEqual(await snapshot(),rotated);

    if(browserName==='chromium'){
      const cdp=await page.context().newCDPSession(page);
      try{
        const {x,y}=await gridStroke(page,svgId);
        await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
        await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+20,y:y+10}]});
        await page.waitForFunction(() => Shared.plot3d.hasActiveRotationGesture());
        await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
        await page.waitForFunction(() => !Shared.plot3d.hasActiveRotationGesture());
        await ready();
        assert.deepEqual(await snapshot(),rotated);
      }finally{await cdp.detach();}
    }

    await openComponentFromWelcome(page,component,{loadExample:true});
    const peer=await page.evaluate(() => Main.session.getActiveTab().id);
    const peerBefore=await snapshot();
    await clickWorkspaceTab(page,id,{noWaitAfter:true});
    await ready();
    await beginDrag();
    await page.evaluate(tabId => Main.tabs.activateTab(tabId),peer);
    await page.mouse.up();
    await waitForOwnerReady(page,{type,expectedTabId:peer,requireIdle:true});
    assert.deepEqual(await snapshot(),peerBefore);
    await clickWorkspaceTab(page,id,{noWaitAfter:true});
    await ready();
    assert.deepEqual(await snapshot(),rotated);

    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const context=await browser.newContext({baseURL});
    try{
      const reopened=await context.newPage();
      await reopened.setViewportSize({width:1365,height:768});
      await installLocalCdnOverrides(reopened);
      await reopened.goto('/index.html',{waitUntil:'domcontentloaded'});
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(reopened);
      const restored=await reopened.evaluate(() => Main.session.getActiveTab().id);
      await waitForOwnerReady(reopened,{type,expectedTabId:restored,requireIdle:true});
      const state=await reopened.locator(`#${svgId}`).evaluate(svg => {
        const {x,y,z}=svg.__plot3dRotationControl.state;
        return [x,y,z];
      });
      assert.deepEqual(state,rotated.rotation);
      const {x,y}=await gridStroke(reopened,svgId);
      await reopened.mouse.click(x,y);
      await reopened.locator('.workspace-toolbar .grid-controls-panel:visible').waitFor({state:'visible'});
    }finally{await context.close();}

  });
}
