const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { openComponentFromWelcome, clickExpectedExampleButton, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const { selectReplicateMode } = require('../helpers/uiDriver');

const fixture = path.join(__dirname, '..', '..', '__tests__', 'fixtures', 'prism-binary',
  'v10', 'controlled', 'grouped-individual-2-bar-bidirectional.pzfx');

for(const horizontal of [false, true]){
  test(`Box grouped category slots ignore unplotted groups (${horizontal ? 'horizontal' : 'vertical'})`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1550, height: 950 });
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
    await waitForComponentOwnerReady(page, 'box', {
      requireMountedRoot: true, requirePublished: true, requireIdle: true
    });
    const box = page.locator('#boxPage:not([hidden])');
    await box.locator('#boxLayoutMode').selectOption('interleaved');
    await box.locator('#boxFlipAxes').setChecked(horizontal);
    await waitForComponentOwnerReady(page, 'box', { requirePublished: true, requireIdle: true });

    const measure = async () => box.locator('#boxPlot svg:not([data-box-pending-render="1"]):not([aria-hidden="true"])')
      .evaluate((svg, useY) => {
        const coord = useY ? 'y' : 'x';
        const ticks = Array.from(svg.querySelectorAll(`[data-box-major-tick-axis="${coord}"]`), node =>
          Number(node.getAttribute(`${coord}1`))).sort((a, b) => a - b);
        const bodies = Array.from(svg.querySelectorAll('[data-box-shape="body"]'))
          .filter(node => node.getAttribute('fill') !== 'none')
          .map(node => {
            const bounds = node.getBBox();
            return {
              center: useY ? bounds.y + bounds.height / 2 : bounds.x + bounds.width / 2,
              width: useY ? bounds.height : bounds.width
            };
          });
        return { ticks, bodies };
      }, horizontal);
    const assertBands = (geometry, count) => {
      expect(geometry.ticks).toHaveLength(3);
      expect(geometry.bodies).toHaveLength(3 * count);
      const pitch = Math.abs(geometry.ticks[1] - geometry.ticks[0]);
      for(const tick of geometry.ticks){
        const bodies = geometry.bodies.filter(body => Math.abs(body.center - tick) < pitch * 0.49)
          .sort((a, b) => a.center - b.center);
        expect(bodies).toHaveLength(count);
        if(count === 1){
          expect(Math.abs(bodies[0].center - tick)).toBeLessThan(0.5);
          expect(bodies[0].width / pitch).toBeCloseTo(2 / 3, 2);
        }else{
          expect(Math.abs((bodies[0].center + bodies[1].center) / 2 - tick)).toBeLessThan(0.5);
          expect(bodies[1].center - bodies[0].center).toBeGreaterThan(bodies[0].width);
        }
      }
    };
    assertBands(await measure(), 2);

    await page.evaluate(async () => {
      const component = window.Components.box;
      const state = component.__getState();
      const hot = state.ensureHotForActiveTab?.() || state.hot;
      const matrix = hot.getData().map(row => row.slice());
      for(let row = 2; row < matrix.length; row++){
        for(let col = 3; col < 6; col++) matrix[row][col] = '';
      }
      hot.loadData(matrix);
      await component.draw({ force: true, reason: 'grouped-active-band-centers-regression' });
    });
    await waitForComponentOwnerReady(page, 'box', { requirePublished: true, requireIdle: true });
    assertBands(await measure(), 1);
  });
}

test('ordinary interleaved cluster spacing preserves rails, owner history and full/lite archive geometry', async ({page},testInfo)=>{
  test.setTimeout(240000);
  await page.setViewportSize({width:1920,height:1080});
  await installLocalCdnOverrides(page);
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  const ready=id=>waitForComponentOwnerReady(page,'box',{expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
  const read=id=>page.evaluate(id=>{
    const tab=Main.session.workspaceState.tabs.find(t=>t.id===id);
    const owner=Components.box.__testHooks.getSession(id);
    return {spacing:tab.payload.config.groupSpacing??null,ownerSpacing:owner.state.controls.groupSpacing??null,data:tab.payload.data};
  },id);
  const load=async first=>{
    await openComponentFromWelcome(page,{type:'box',pageId:'boxPage'},{first});
    const id=await page.evaluate(()=>Main.session.getActiveTab().id);
    await selectReplicateMode(page,'box','grouped');
    await clickExpectedExampleButton(page,'boxLoadExample');
    await ready(id);
    await page.locator('#boxGraphType').selectOption('box');
    await page.locator('#boxPointMode').selectOption('none');
    await page.locator('#boxLayoutMode').selectOption('interleaved');
    await ready(id);
    return id;
  };
  const measure=async(horizontal=false)=>page.evaluate(horizontal=>{
    const tab=Main.session.getActiveTab();
    const root=Shared.workspaceTabs.getMountedRoot(tab.id,'box');
    const svg=root.querySelector('#boxPlot svg:not([data-box-pending-render="1"]):not([aria-hidden="true"])');
    const inverse=svg.getScreenCTM().inverse();
    const axis=horizontal?'y':'x';
    const project=(node,x,y)=>new DOMPoint(x,y).matrixTransform(node.getScreenCTM()).matrixTransform(inverse)[axis];
    const rail=[...svg.querySelectorAll('line[data-box-primary-axis="'+axis+'"]')].flatMap(n=>[1,2].map(i=>project(n,Number(n.getAttribute('x'+i)),Number(n.getAttribute('y'+i))))).sort((a,b)=>a-b);
    const ticks=[...svg.querySelectorAll('[data-box-major-tick-axis="'+axis+'"]')].map(n=>project(n,Number(n.getAttribute('x1')),Number(n.getAttribute('y1')))).sort((a,b)=>a-b);
    const bodies=[...svg.querySelectorAll('[data-box-shape="body"]:not([data-summary-line="1"])')].filter(n=>n.getAttribute('fill')!=='none').map(n=>{
      const b=n.getBBox();
      const start=project(n,b.x,b.y);
      const end=project(n,b.x+b.width,b.y+b.height);
      return {id:n.getAttribute('data-trace'),center:(start+end)/2,width:Math.abs(end-start)};
    }).sort((a,b)=>a.center-b.center);
    return {start:rail[0],end:rail.at(-1),ticks,centers:bodies.map(b=>b.center),bodies};
  },horizontal);
  const assertGaps=(g,additional,edge)=>{
    expect(g.ticks).toHaveLength(3);
    expect(g.centers).toHaveLength(6);
    expect(new Set(g.bodies.map(b=>b.id)).size).toBe(6);
    const groups=g.centers.length/g.ticks.length;
    expect(Number.isInteger(groups)).toBe(true);
    expect(groups).toBeGreaterThan(1);
    expect(g.ticks.length).toBeGreaterThan(1);
    const pitch=g.centers[1]-g.centers[0];
    expect(pitch).toBeGreaterThan(0);
    const width=g.bodies[0].width;
    expect((g.centers[groups]-g.centers[groups-1]-pitch)/width*100).toBeCloseTo(additional,2);
    expect((g.centers[0]-g.start-width/2)/width*100).toBeCloseTo(edge,2);
    expect((g.end-g.centers.at(-1)-width/2)/width*100).toBeCloseTo(edge,2);
    for(let i=0;i<g.ticks.length;i++){
      expect(Math.abs(g.ticks[i]-(g.centers[i*groups]+g.centers[(i+1)*groups-1])/2)).toBeLessThan(.5);
    }
  };
  const assertAdjacentGap=(g,gap)=>{
    const pitch=g.centers[1]-g.centers[0];
    for(const body of g.bodies){
      expect(body.width).toBeGreaterThan(0);
      expect((pitch-body.width)/body.width*100).toBeCloseTo(gap,2);
    }
  };
  // The lite loader expands the known 88 uncommitted spare rows from []
  // to six empty cells. Keep row count and every committed cell exact.
  const archiveState=state=>({...state,data:state.data.map((row,index)=>
    index>=12 && (row.length===0 || (row.length===6 && row.every(v=>v===''))) ? [] : row)});
  const apply=async(id,selector,value)=>{
    const input=page.locator(selector);
    await expect(input).toBeVisible();
    await input.fill(value);
    await input.press('Tab');
    await ready(id);
  };
  const a=await load(true);
  await expect(page.locator('#boxBetweenClusters')).toHaveValue('');
  await expect(page.locator('#boxGroupEndInset')).toHaveValue('');
  await expect(page.locator('#boxAdjacentGap')).toHaveValue('');
  await expect(page.locator('#boxAdjacentGap')).toHaveAttribute('placeholder','Default · 50');
  const before=await measure();
  assertAdjacentGap(before,50);
  await apply(a,'#boxAdjacentGap','');
  await expect(page.locator('#boxAdjacentGap')).toHaveValue('');
  await expect(page.locator('#boxAdjacentGap')).toHaveAttribute('placeholder','Default · 50');
  expect((await read(a)).spacing).toBeNull();
  await apply(a,'#boxBetweenClusters','100');
  await apply(a,'#boxGroupEndInset','50');
  const first=await read(a);
  expect(first.spacing).toEqual({version:2,additionalGapPercent:100,edgeGapPercent:50});
  expect(first.ownerSpacing).toEqual(first.spacing);
  const edited=await measure();
  assertGaps(edited,100,50);
  assertAdjacentGap(edited,50);
  for(const gap of [0,100,50]){
    await apply(a,'#boxAdjacentGap',String(gap));
    const geometry=await measure();
    assertGaps(geometry,100,50);
    assertAdjacentGap(geometry,gap);
    if(gap===50) geometry.centers.forEach((value,i)=>expect(value).toBeCloseTo(edited.centers[i],3));
    else expect(Math.abs(geometry.centers[0]-edited.centers[0])).toBeGreaterThan(0.5);
    expect(geometry.end-geometry.start).toBeCloseTo(edited.end-edited.start,3);
  }
  expect(await read(a)).toEqual(first);
  expect(Math.abs((edited.end-edited.start)-(before.end-before.start))).toBeLessThan(.5);
  await page.screenshot({path:testInfo.outputPath('group-spacing-desktop.png')});
  await apply(a,'#boxAdjacentGap','0');
  await page.locator('#boxFlipAxes').check();
  await ready(a);
  const horizontalGeometry=await measure(true);
  assertGaps(horizontalGeometry,100,50);
  assertAdjacentGap(horizontalGeometry,0);
  await page.locator('#boxFlipAxes').uncheck();
  await ready(a);
  await page.locator('#boxLayoutMode').selectOption('separated');
  await ready(a);
  await expect(page.locator('#boxGroupSpacingCtl')).toBeHidden();
  expect(await read(a)).toEqual({...first,spacing:{...first.spacing,adjacentGapPercent:0},ownerSpacing:{...first.ownerSpacing,adjacentGapPercent:0}});
  await page.locator('#boxLayoutMode').selectOption('interleaved');
  await ready(a);
  await expect(page.locator('#boxBetweenClusters')).toHaveValue('100');
  await expect(page.locator('#boxGroupEndInset')).toHaveValue('50');
  await expect(page.locator('#boxAdjacentGap')).toHaveValue('0');
  // Check that the adjacent-gap command itself replays on an inactive owner.
  await apply(a,'#boxAdjacentGap','50');
  expect(await read(a)).toEqual(first);
  await apply(a,'#boxAdjacentGap','0');
  const gapEdited=await read(a);
  await apply(a,'#boxGroupEndInset','60');
  const finalA=await read(a);
  const finalGeometry=await measure();
  assertGaps(finalGeometry,100,60);
  assertAdjacentGap(finalGeometry,0);
  await page.screenshot({path:testInfo.outputPath('adjacent-gap-desktop.png')});
  const b=await load(false);
  await expect(page.locator('#boxBetweenClusters')).toHaveValue('');
  await expect(page.locator('#boxGroupEndInset')).toHaveValue('');
  await expect(page.locator('#boxAdjacentGap')).toHaveValue('');
  await expect(page.locator('#boxAdjacentGap')).toHaveAttribute('placeholder','Default · 50');
  const second=await read(b);
  expect(second.spacing).toBeNull();
  expect(await read(a)).toEqual(finalA);
  expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),a)).toBe(true);
  await expect.poll(()=>read(a)).toEqual(gapEdited);
  expect(await read(b)).toEqual(second);
  expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),a)).toBe(true);
  await expect.poll(()=>read(a)).toEqual(first);
  expect(await read(b)).toEqual(second);
  expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),a)).toBe(true);
  await expect.poll(()=>read(a)).toEqual(gapEdited);
  expect(await read(b)).toEqual(second);
  expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),a)).toBe(true);
  await expect.poll(()=>read(a)).toEqual(finalA);
  expect(await read(b)).toEqual(second);
  await page.evaluate(id=>Main.tabs.activateTab(id),a);
  await ready(a);
  assertGaps(await measure(),100,60);
  assertAdjacentGap(await measure(),0);
  for(const full of [true,false]){
    const archive=await buildWorkspaceArchive(page,{useWorker:false,includeRenderCacheInSnapshot:full,captureRenderCacheBeforeSnapshot:full});
    await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'box'});
    await waitForDocumentOpenComplete(page);
    const ids=await page.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.type==='box').map(t=>t.id));
    expect(ids).toHaveLength(2);
    await page.evaluate(id=>Main.tabs.activateTab(id),ids[0]);
    await ready(ids[0]);
    expect(archiveState(await read(ids[0]))).toEqual(archiveState(finalA));
    await expect(page.locator('#boxGroupEndInset')).toHaveValue('60');
    await expect(page.locator('#boxAdjacentGap')).toHaveValue('0');
    const restored=await measure();
    assertGaps(restored,100,60);
    assertAdjacentGap(restored,0);
    expect(Math.abs((restored.end-restored.start)-(finalGeometry.end-finalGeometry.start))).toBeLessThan(.5);
    await page.evaluate(id=>Main.tabs.activateTab(id),ids[1]);
    await ready(ids[1]);
    expect(archiveState(await read(ids[1]))).toEqual(archiveState(second));
    await expect(page.locator('#boxAdjacentGap')).toHaveValue('');
    await expect(page.locator('#boxAdjacentGap')).toHaveAttribute('placeholder','Default · 50');
    await expect(page.locator('#boxGroupEndInset')).toHaveValue('');
    await page.evaluate(id=>Main.tabs.activateTab(id),ids[0]);
    await ready(ids[0]);
  }
  await page.setViewportSize({width:1000,height:900});
  const active=await page.evaluate(()=>Main.session.getActiveTab().id);
  await ready(active);
  await expect(page.locator('#boxAdjacentGap')).toBeVisible();
  await expect(page.locator('#boxBetweenClusters')).toBeVisible();
  await expect(page.locator('#boxGroupEndInset')).toBeVisible();
  await page.screenshot({path:testInfo.outputPath('group-spacing-narrow.png')});
  await page.setViewportSize({width:1920,height:1080});
  await ready(active);
  for(const type of ['bar','notched','violin']){
    await page.locator('#boxGraphType').selectOption(type);
    await ready(active);
    await expect(page.locator('#boxAdjacentGap')).toHaveValue('0');
    // Violin bodies are sampled density polygons; peak width is measured from the actual path.
    const zero=await measure();
    assertGaps(zero,100,60);
    assertAdjacentGap(zero,0);
    await apply(active,'#boxAdjacentGap','50');
    assertAdjacentGap(await measure(),50);
    await apply(active,'#boxAdjacentGap','0');
  }
  await page.locator('#boxGraphType').selectOption('strip');
  await ready(active);
  await expect(page.locator('#boxAdjacentGap')).toBeVisible();
  expect((await read(active)).spacing.adjacentGapPercent).toBe(0);
  await page.locator('#boxGraphType').selectOption('box');
  await ready(active);
  await expect(page.locator('#boxAdjacentGap')).toHaveValue('0');
  assertAdjacentGap(await measure(),0);
});
