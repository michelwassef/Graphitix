'use strict';
const {test,expect}=require('@playwright/test');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {COMPONENT_MATRIX,openComponentFromWelcome,waitForDocumentOpenComplete}=require('../helpers/workspaceDriver');
const {waitForComponentOwnerReady}=require('../helpers/contractWaits');
const {activateToolbarSection}=require('../helpers/uiDriver');
const {buildWorkspaceArchive,openWorkspaceArchiveBuffer,parseWorkspaceArchive}=require('../helpers/archiveDriver');

async function revealMinorTicks(page){
  const button = page.getByRole('button', { name: 'Minor ticks', exact: true });
  const toggle = page.getByRole('checkbox', { name: 'Toggle minor ticks' });
  await expect(button.or(toggle).first()).toBeVisible();
  if (!await toggle.isVisible()) await button.click();
  await expect(toggle).toBeVisible();
}

async function assertMinorAppearance(page,component,axis){
  const label=page.locator('.axis-controls-panel__mini-field-label:visible');
  await expect(label).toHaveText('Count');
  await expect(label).toHaveCSS('text-transform','none');
  const marks=page.locator('#'+component.pageId+' svg [data-axis-minor-tick="'+axis+'"]');
  await expect(marks.first()).toBeAttached();
  await expect.poll(()=>marks.evaluateAll(nodes=>nodes.length>0 && nodes.every(node=>{
    const style=getComputedStyle(node);
    const bounds=node.getBoundingClientRect();
    return node.getAttribute('stroke-linecap')==='butt' && style.strokeLinecap==='butt'
      && style.visibility==='visible' && Number.parseFloat(style.strokeWidth)>0
      && Math.max(bounds.width,bounds.height)>0;
  }))).toBe(true);
}

for(const type of ['box','scatter','line','hist','roc','survival']){
  test(type+' minor tick settings belong to an ordinary owner and survive archive reopen',async({page,browser,baseURL},testInfo)=>{
    test.setTimeout(150000);
    const component=COMPONENT_MATRIX.find(c=>c.type===type);
    const axis=type==='scatter'?'x':'y';
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1280,height:850});
    await page.goto('/index.html');
    await openComponentFromWelcome(page,component,{first:true,loadExample:true});
    const ready=p=>waitForComponentOwnerReady(p,type,{requireMountedRoot:true,requirePublished:true,requireIdle:true,timeout:30000});
    const owner=p=>p.evaluate(()=>({id:Main.session.getActiveTab().id,title:Main.session.getActiveTab().title}));
    const read=(p,id=null)=>p.evaluate(({type,axis,id})=>{
      const tabId=id||Main.session.getActiveTab().id;
      const cfg=Components[type].getPayload({tabId}).config.axis;
      const fields=['minorTicks','minorTickSubdivisions','minorTickSpacing'];
      return Object.fromEntries(fields.map(f=>[f,type==='box'?cfg[f]?.[axis]:cfg[f+axis.toUpperCase()]]));
    },{type,axis,id});
    const open=async p=>{
      await p.locator('#'+component.pageId+':not([hidden]) [data-axis-hit-target="1"][data-axis-key="'+axis+'"]').first().click();
      await revealMinorTicks(p);
      const select=p.getByRole('combobox',{name:'Minor tick spacing'});
      await expect(select).toBeVisible();
      return select;
    };
    await ready(page);
    const a=await owner(page);
    const initial=await read(page);
    expect(initial.minorTickSpacing).toBe('auto');
    let select=await open(page);
    expect(await read(page)).toEqual(initial);
    const toggle=page.getByRole('checkbox',{name:'Toggle minor ticks'});
    if(!(await toggle.isChecked())) await toggle.check();
    await expect(select).toBeEnabled();
    await select.selectOption('equal');
    await expect.poll(async()=>(await read(page)).minorTickSpacing).toBe('equal');
    const count=page.getByRole('spinbutton',{name:'Minor ticks per interval'});
    const readAccepted=()=>page.evaluate(()=>{
      const tab=Main.session.getActiveTab();
      return {payload:tab.payload,revision:tab.userRevision,history:Shared.undoManager.getTabHistoryInfo(tab.id)};
    });
    const beforeDraft=await readAccepted();
    await count.fill('9');
    expect(await readAccepted()).toEqual(beforeDraft);
    await count.press('Escape');
    await count.press('Tab');
    expect(await readAccepted()).toEqual(beforeDraft);
    await expect(count).toHaveValue(String(initial.minorTickSubdivisions));
    // Refusal must not change the live owner, history, or displayed value.
    await page.evaluate(()=>{
      const original=Main.session.commitTabPayload;
      Main.session.commitTabPayload=function(tab,payload,meta){
        if(meta?.reason?.endsWith('-minorTickSubdivisions')){
          Main.session.commitTabPayload=original;
          return false;
        }
        return original.call(this,tab,payload,meta);
      };
    });
    const rejected=initial.minorTickSubdivisions===7?6:7;
    await count.fill(String(rejected));
    await count.press('Tab');
    expect(await readAccepted()).toEqual(beforeDraft);
    await expect(count).toHaveValue(String(initial.minorTickSubdivisions));
    await count.fill('8');
    await count.press('Tab');
    await expect.poll(async()=>(await read(page)).minorTickSubdivisions).toBe(8);
    await select.selectOption('logarithmic');
    await expect.poll(async()=>(await read(page)).minorTickSpacing).toBe('logarithmic');
    const settings=await read(page);
    expect(settings).toEqual({minorTicks:true,minorTickSubdivisions:8,minorTickSpacing:'logarithmic'});
    await ready(page);
    await assertMinorAppearance(page,component,axis);
    await page.screenshot({path:testInfo.outputPath('minor-tick-spacing.png')});
    await page.keyboard.press('Escape');
    await openComponentFromWelcome(page,component,{loadExample:true});
    await ready(page);
    const b=await owner(page);
    expect(b.id).not.toBe(a.id);
    const other=await read(page);
    expect(other.minorTickSpacing).not.toBe('logarithmic');
    const undo=()=>page.evaluate(id=>Shared.undoManager.undo({tabId:id}),a.id);
    const redo=()=>page.evaluate(id=>Shared.undoManager.redo({tabId:id}),a.id);
    expect(await undo()).toBe(true);
    expect((await read(page,a.id)).minorTickSpacing).toBe('equal');
    expect(await read(page)).toEqual(other);
    if(initial.minorTickSubdivisions!==8){
      expect(await undo()).toBe(true);
      expect((await read(page,a.id)).minorTickSubdivisions).toBe(initial.minorTickSubdivisions);
      expect(await read(page)).toEqual(other);
    }
    expect(await undo()).toBe(true);
    expect((await read(page,a.id)).minorTickSpacing).toBe(initial.minorTickSpacing);
    if(!initial.minorTicks){
      expect(await undo()).toBe(true);
      expect((await read(page,a.id)).minorTicks).toBe(false);
    }
    expect(await read(page)).toEqual(other);
    for(let i=0;i<2+Number(initial.minorTickSubdivisions!==8)+Number(!initial.minorTicks);i++){
      expect(await redo()).toBe(true);
      expect(await read(page)).toEqual(other);
    }
    expect(await read(page,a.id)).toEqual(settings);
    await page.evaluate(id=>Main.tabs.activateTab(id,{reason:'e2e-minor-tick-owner'}),a.id);
    await ready(page);
    expect(await read(page)).toEqual(settings);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const parsed=await parseWorkspaceArchive(page,archive.base64);
    const saved=parsed.session.tabs.find(t=>t.archiveRuntimeTabId===a.id);
    expect(type==='box'?saved.payload.config.axis.minorTickSpacing[axis]:saved.payload.config.axis['minorTickSpacing'+axis.toUpperCase()]).toBe('logarithmic');
    const fresh=await browser.newContext({baseURL});
    try{
      const reopened=await fresh.newPage();
      await installLocalCdnOverrides(reopened);
      await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(reopened);
      const id=await reopened.evaluate(title=>Main.session.workspaceState.tabs.find(t=>t.title===title)?.id,saved.title);
      expect(id).toBeTruthy();
      await reopened.evaluate(id=>Main.tabs.activateTab(id,{reason:'e2e-minor-tick-reopen'}),id);
      await ready(reopened);
      expect(await read(reopened)).toEqual(settings);
      select=await open(reopened);
      await expect(select).toHaveValue('logarithmic');
      await assertMinorAppearance(reopened,component,axis);
      // A real archive synthesized without the new preference must use the
      // historical algorithm, not silently adopt new Auto semantics.
      const legacy=await reopened.evaluate(async ({saved,type})=>{
        const cfg=saved.payload.config.axis;
        if(type==='box') delete cfg.minorTickSpacing;
        else{delete cfg.minorTickSpacingX;delete cfg.minorTickSpacingY;}
        delete saved.archiveRenderCache;
        delete saved.previewMarkup;
        const blob=await Shared.graphArchive.buildArchiveBlob({scope:'workspace',activeIndex:0,useWorker:false,tabs:[saved]});
        return Array.from(new Uint8Array(await blob.arrayBuffer()));
      },{saved,type});
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(legacy),{componentType:type});
      await waitForDocumentOpenComplete(reopened);
      await ready(reopened);
      expect(await read(reopened)).toEqual({...settings,minorTickSpacing:null});
      await expect(await open(reopened)).toHaveValue('');
    }finally{await fresh.close();}
  });
}

for(const type of ['line', 'scatter']) {
  test(type + ' ordinary minor appearance is precise, owner-scoped and archive-stable', async ({page, browser, baseURL}, testInfo) => {
    test.setTimeout(150000);
    const component = COMPONENT_MATRIX.find(item => item.type === type);
    const axis = type === 'line' ? 'y' : 'x';
    const suffix = axis.toUpperCase();
    const root = p => p.locator('#' + component.pageId + ':not([hidden])');
    const ready = p => waitForComponentOwnerReady(p, type, {requireMountedRoot: true, requirePublished: true, requireIdle: true, timeout: 30000});
    const open = async p => {
      await root(p).locator(`[data-axis-hit-target="1"][data-axis-key="${axis}"]`).first().click();
      await revealMinorTicks(p);
      await expect(p.getByRole('spinbutton', {name: 'Minor tick length percent'})).toBeVisible();
    };
    const read = (p, id = null) => p.evaluate(({type, id}) => {
      const tab = id ? Main.session.workspaceState.tabs.find(item => item.id === id) : Main.session.getActiveTab();
      const project = payload => Object.fromEntries(['X', 'Y'].flatMap(suffix =>
        ['majorTickLength', 'minorTickLengthPercent', 'minorTickStroke', 'tickLengthReference'].map(field => {
          const key = field + suffix;
          return [key, payload.config.axis[key] ?? null];
        })));
      return {accepted: project(tab.payload), live: project(Components[type].getPayload({tabId: tab.id})), data: tab.payload.data};
    }, {type, id});
    const capture = p => root(p).locator('#' + type + 'Svg').evaluate((svg, axis) => {
      const spine = svg.querySelector(`[data-axis-control="1"][data-axis-key="${axis}"]:not([stroke="transparent"])`);
      const marks = [...svg.querySelectorAll(`[data-axis-minor-tick="${axis}"]`)];
      if(!spine || !marks.length) throw Error('Missing published axis or minor marks');
      const perpendicular = axis === 'x' ? 'y' : 'x';
      const role = spine.closest('[data-axis-presentation-role]');
      const center = Number(spine.getAttribute(perpendicular + '1'));
      const majorPositions = [...role.querySelectorAll(`[data-font-role="${axis}Tick"]`)].map(node => Number(node.getAttribute(axis)));
      const major = [...role.querySelectorAll('line')].filter(mark => !mark.hasAttribute('data-axis-minor-tick')
        && mark.getAttribute('stroke') !== 'transparent' && mark.dataset.axisHitTarget !== '1'
        && Number(mark.getAttribute(axis + '1')) === Number(mark.getAttribute(axis + '2'))
        && [Number(mark.getAttribute(perpendicular + '1')), Number(mark.getAttribute(perpendicular + '2'))].includes(center)
        && majorPositions.some(value => Math.abs(value - Number(mark.getAttribute(axis + '1'))) < 1e-6));
      if(!major.length) throw Error('Missing published major marks');
      const majorMarks = major.map(mark => ({
        length: Math.abs(Number(mark.getAttribute(perpendicular + '2')) - Number(mark.getAttribute(perpendicular + '1'))),
        cap: getComputedStyle(mark).strokeLinecap,
        width: parseFloat(getComputedStyle(mark).strokeWidth)
      }));
      return {axisWidth: Number(spine.getAttribute('stroke-width')), majorMarks, marks: marks.map(mark => ({
        length: Math.abs(Number(mark.getAttribute(perpendicular + '2')) - Number(mark.getAttribute(perpendicular + '1'))),
        width: Number(mark.getAttribute('stroke-width')), opacity: Number(mark.getAttribute('opacity')), cap: mark.getAttribute('stroke-linecap')
      }))};
    }, axis);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width: 1280, height: 850});
    await page.goto('/index.html');
    await openComponentFromWelcome(page, component, {first: true, loadExample: true});
    await ready(page);
    const owner = await page.evaluate(() => ({id: Main.session.getActiveTab().id, title: Main.session.getActiveTab().title}));
    await open(page);
    const toggle = page.getByRole('checkbox', {name: 'Toggle minor ticks'});
    if(!(await toggle.isChecked())) await toggle.check();
    await ready(page);
    const count = page.getByRole('spinbutton', {name: 'Minor ticks per interval'});
    await count.fill('4');
    await count.press('Tab');
    await ready(page);
    await page.getByRole('combobox', {name: 'Minor tick spacing'}).selectOption('equal');
    await ready(page);
    const major = page.getByRole('spinbutton', {name: 'Tick length in pixels', exact: true});
    await major.fill('7.2');
    await major.press('Tab');
    await ready(page);
    const fractional = await read(page);
    expect(fractional.accepted['majorTickLength' + suffix]).toBe(7.2);
    expect(fractional.live).toEqual(fractional.accepted);
    await expect(major).toHaveValue('7.2');
    await major.fill('10');
    await major.press('Tab');
    await ready(page);
    // Editing the major tick field moves focus outside the minor tick menu.
    await revealMinorTicks(page);
    const percent = page.getByRole('spinbutton', {name: 'Minor tick length percent'});
    const stroke = page.getByRole('combobox', {name: 'Minor tick stroke'});
    await expect(percent).toHaveValue('');
    await expect(stroke).toHaveValue('');
    const initial = await read(page);
    expect(initial.accepted).toEqual(initial.live);
    expect(initial.accepted['majorTickLength' + suffix]).toBe(10);
    const legacy = await capture(page);
    expect(legacy.marks.every(mark => mark.opacity === 0.85)).toBe(true);
    // Draft and cancellation do not touch the owner or its history.
    const endpoint = () => page.evaluate(() => {
      const tab = Main.session.getActiveTab();
      return {payload: tab.payload, revision: tab.userRevision, history: Shared.undoManager.getTabHistoryInfo(tab.id)};
    });
    const beforeDraft = await endpoint();
    await percent.fill('70');
    expect(await endpoint()).toEqual(beforeDraft);
    await percent.press('Escape');
    await percent.press('Tab');
    expect(await endpoint()).toEqual(beforeDraft);
    await expect(percent).toHaveValue('');
    await percent.fill('50');
    await percent.press('Tab');
    await ready(page);
    const lengthOnly = await read(page);
    expect(lengthOnly.accepted).toEqual({...initial.accepted, ['minorTickLengthPercent' + suffix]: 50});
    expect(lengthOnly.live).toEqual(lengthOnly.accepted);
    await stroke.selectOption('axis');
    await ready(page);
    const matched = await read(page);
    expect(matched.accepted).toEqual({...lengthOnly.accepted, ['minorTickStroke' + suffix]: 'axis'});
    expect(matched.live).toEqual(matched.accepted);
    expect(matched.data).toEqual(initial.data);
    const painted = await capture(page);
    expect(painted.marks).toHaveLength(legacy.marks.length);
    for(const mark of painted.marks) {
      expect(mark.length).toBeCloseTo(5, 10);
      expect(mark.width).toBe(painted.axisWidth);
      expect(mark.opacity).toBe(1);
      expect(mark.cap).toBe('butt');
    }
    expect(painted.majorMarks.every(mark => Math.abs(mark.length - 10) < 1e-8)).toBe(true);
    const reference = page.getByRole('combobox', {name: 'Tick length reference'});
    await expect(reference).toHaveValue('');
    await reference.selectOption('edge');
    await ready(page);
    const edge = await read(page);
    expect(edge.accepted).toEqual({...matched.accepted, ['tickLengthReference' + suffix]: 'edge'});
    expect(edge.live).toEqual(edge.accepted);
    const verifyEdge = frame => {
      // Square major caps extend past the SVG endpoint. Minor caps are flat.
      for(const mark of frame.majorMarks) {
        expect(mark.cap).toBe('square');
        expect(mark.width).toBe(frame.axisWidth);
        expect(mark.length + mark.width / 2).toBeCloseTo(10 + frame.axisWidth / 2, 8);
      }
      for(const mark of frame.marks) {
        expect(mark.length).toBeCloseTo(5 + frame.axisWidth / 2, 8);
        expect(mark.width).toBe(frame.axisWidth);
        expect(mark.opacity).toBe(1);
        expect(mark.cap).toBe('butt');
      }
    };
    const edgePaint = await capture(page);
    verifyEdge(edgePaint);
    const styleChip = root(page).locator('.axis-controls-panel__field--style .shared-border-style-chip');
    if(!await styleChip.isVisible()) await page.getByRole('button', {name: 'Size & style', exact: true}).click();
    await styleChip.click();
    const thickness = page.getByRole('spinbutton', {name: 'Thickness', exact: true});
    const originalWidth = await thickness.inputValue();
    const widthEndpoint = () => page.evaluate(({type, id}) => {
      const tab = Main.session.workspaceState.tabs.find(item => item.id === id);
      return {accepted: tab.payload.config.axis.strokeWidth,
        live: Components[type].getPayload({tabId: id}).config.axis.strokeWidth,
        history: Shared.undoManager.getTabHistoryInfo(id)};
    }, {type, id: owner.id});
    const beforeWidth = await widthEndpoint();
    const assertWidth = async (value, edits, pointer) => {
      const state = await widthEndpoint();
      expect(state.accepted).toBeCloseTo(value, 8);
      expect(state.live).toBeCloseTo(value, 8);
      expect(state.history.labels).toEqual([...beforeWidth.history.labels,
        ...Array(edits).fill(`axis:${type}:${axis}:thickness`)]);
      expect(state.history.pointer).toBe(beforeWidth.history.pointer + pointer);
    };
    await thickness.fill('3');
    await thickness.press('Tab');
    await ready(page);
    await assertWidth(3, 1, 1);
    const wider = await capture(page);
    expect(wider.axisWidth).toBeCloseTo(3, 8);
    expect(wider.axisWidth).not.toBe(edgePaint.axisWidth);
    verifyEdge(wider);
    expect(await read(page)).toEqual(edge);
    await thickness.fill(originalWidth);
    await thickness.press('Tab');
    await ready(page);
    expect(await capture(page)).toEqual(edgePaint);
    await assertWidth(Number(originalWidth), 2, 2);
    await page.keyboard.press('Escape');
    // Width edits are separate user commands; undo them both before testing
    // inactive-owner history. Both return to the exact original width.
    const replayWidth = action => page.evaluate(({action, id}) => Shared.undoManager[action]({tabId: id}), {action, id: owner.id});
    expect(await replayWidth('undo')).toBe(true);
    await ready(page);
    expect(await capture(page)).toEqual(wider);
    await assertWidth(3, 2, 1);
    expect(await replayWidth('undo')).toBe(true);
    await ready(page);
    expect(await capture(page)).toEqual(edgePaint);
    await assertWidth(Number(originalWidth), 2, 0);
    expect(await replayWidth('redo')).toBe(true);
    await ready(page);
    expect(await capture(page)).toEqual(wider);
    await assertWidth(3, 2, 1);
    expect(await replayWidth('redo')).toBe(true);
    await ready(page);
    expect(await capture(page)).toEqual(edgePaint);
    await assertWidth(Number(originalWidth), 2, 2);
    expect(await replayWidth('undo')).toBe(true);
    await ready(page);
    expect(await replayWidth('undo')).toBe(true);
    await ready(page);
    expect(await capture(page)).toEqual(edgePaint);
    await assertWidth(Number(originalWidth), 2, 0);
    await reference.scrollIntoViewIfNeeded();
    await page.screenshot({path: testInfo.outputPath('ordinary-edge-appearance.png')});
    await page.keyboard.press('Escape');
    await openComponentFromWelcome(page, component, {loadExample: true});
    await ready(page);
    const peer = await read(page);
    const peerWidth = () => page.evaluate(type => {
      const tab = Main.session.getActiveTab();
      return {accepted: tab.payload.config.axis.strokeWidth, live: Components[type].getPayload({tabId: tab.id}).config.axis.strokeWidth};
    }, type);
    const originalPeerWidth = await peerWidth();
    expect(await replayWidth('redo')).toBe(true);
    await assertWidth(3, 2, 1);
    expect(await peerWidth()).toEqual(originalPeerWidth);
    expect(await replayWidth('redo')).toBe(true);
    await assertWidth(Number(originalWidth), 2, 2);
    expect(await replayWidth('undo')).toBe(true);
    await assertWidth(3, 2, 1);
    expect(await peerWidth()).toEqual(originalPeerWidth);
    expect(await replayWidth('undo')).toBe(true);
    await assertWidth(Number(originalWidth), 2, 0);
    expect(await peerWidth()).toEqual(originalPeerWidth);
    expect(await read(page)).toEqual(peer);
    expect(peer.accepted['minorTickLengthPercent' + suffix]).toBeNull();
    expect(peer.accepted['minorTickStroke' + suffix]).toBeNull();
    const replay = action => page.evaluate(({action, id}) => Shared.undoManager[action]({tabId: id}), {action, id: owner.id});
    expect(await replay('undo')).toBe(true);
    expect(await read(page, owner.id)).toEqual(matched);
    expect(await replay('undo')).toBe(true);
    expect(await read(page, owner.id)).toEqual(lengthOnly);
    expect(await replay('undo')).toBe(true);
    expect(await read(page, owner.id)).toEqual(initial);
    expect(await read(page)).toEqual(peer);
    expect(await replay('redo')).toBe(true);
    expect(await replay('redo')).toBe(true);
    expect(await read(page, owner.id)).toEqual(matched);
    expect(await replay('redo')).toBe(true);
    expect(await read(page, owner.id)).toEqual(edge);
    expect(await read(page)).toEqual(peer);
    await page.evaluate(id => Main.tabs.activateTab(id, {reason: 'e2e-minor-appearance-owner'}), owner.id);
    await ready(page);
    expect(await capture(page)).toEqual(edgePaint);
    const archive = await buildWorkspaceArchive(page, {scope: 'workspace', useWorker: false});
    const fresh = await browser.newContext({baseURL, viewport: {width: 1280, height: 850}});
    try {
      const reopened = await fresh.newPage();
      await installLocalCdnOverrides(reopened);
      await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened, Buffer.from(archive.base64, 'base64'), {reload: false, componentType: type});
      await waitForDocumentOpenComplete(reopened);
      const id = await reopened.evaluate(title => Main.session.workspaceState.tabs.find(tab => tab.title === title)?.id, owner.title);
      expect(id).toBeTruthy();
      await reopened.evaluate(id => Main.tabs.activateTab(id, {reason: 'e2e-minor-appearance-reopen'}), id);
      await ready(reopened);
      expect(await read(reopened)).toEqual(edge);
      expect(await capture(reopened)).toEqual(edgePaint);
      await open(reopened);
      await expect(reopened.getByRole('spinbutton', {name: 'Minor tick length percent'})).toHaveValue('50');
      await expect(reopened.getByRole('combobox', {name: 'Minor tick stroke'})).toHaveValue('axis');
      const reopenedReference = reopened.getByRole('combobox', {name: 'Tick length reference'});
      await expect(reopenedReference).toHaveValue('edge');
      await reopenedReference.selectOption('');
      await ready(reopened);
      expect(await read(reopened)).toEqual(matched);
      expect(await capture(reopened)).toEqual(painted);
      // Explicitly clearing both settings restores the pre-extension policy.
      await revealMinorTicks(reopened);
      const reopenedPercent = reopened.getByRole('spinbutton', {name: 'Minor tick length percent'});
      await reopenedPercent.fill('');
      await reopenedPercent.press('Tab');
      await ready(reopened);
      await reopened.getByRole('combobox', {name: 'Minor tick stroke'}).selectOption('');
      await ready(reopened);
      expect(await read(reopened)).toEqual(initial);
      expect(await capture(reopened)).toEqual(legacy);
    } finally { await fresh.close(); }
  });
}

for(const type of ['pca','pie']){
  test(type+' Cartesian minor tick marks use the shared flat cap and prepared owner history',async({page},testInfo)=>{
    test.setTimeout(120000);
    const component=COMPONENT_MATRIX.find(c=>c.type===type);
    const axis=type==='pca'?'x':'y';
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1280,height:850});
    await page.goto('/index.html');
    await openComponentFromWelcome(page,component,{first:true,loadExample:true});
    const ready=()=>waitForComponentOwnerReady(page,type,{requireMountedRoot:true,requirePublished:true,requireIdle:true,timeout:30000});
    await ready();
    if(type==='pie'){
      await page.locator('#pieChartType').selectOption('stacked');
      await ready();
    }
    const open=()=> page.locator('#'+component.pageId+':not([hidden]) [data-axis-hit-target="1"][data-axis-key="'+axis+'"]').first().click().then(() => revealMinorTicks(page));
    await open();
    const read=id=>page.evaluate(({id,axis})=>{
      const tab=id?Main.session.workspaceState.tabs.find(tab=>tab.id===id):Main.session.getActiveTab();
      const config=tab.payload.config;
      return {data:tab.payload.data,stats:tab.payload.stats,enabled:config.axis['minorTicks'+axis.toUpperCase()],
        count:config.axis['minorTickSubdivisions'+axis.toUpperCase()]};
    },{id,axis});
    const owner=await page.evaluate(()=>({id:Main.session.getActiveTab().id,title:Main.session.getActiveTab().title}));
    const initial=await read();
    const toggle=page.getByRole('checkbox',{name:'Toggle minor ticks'});
    await expect(toggle).toBeVisible();
    if(!(await toggle.isChecked())) await toggle.check();
    await ready();
    await assertMinorAppearance(page,component,axis);
    const count=page.getByRole('spinbutton',{name:'Minor ticks per interval'});
    const targetCount=initial.count===7?8:7;
    await count.fill(String(targetCount));
    await count.press('Tab');
    await ready();
    const edited=await read();
    expect(edited).toEqual({...initial,enabled:true,count:targetCount});
    await page.screenshot({path:testInfo.outputPath('minor-tick-caps.png')});
    await openComponentFromWelcome(page,component,{loadExample:true});
    await ready();
    const peer=await read();
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),owner.id)).toBe(true);
    expect(await read(owner.id)).toEqual({...edited,count:initial.count});
    if(!initial.enabled){
      expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),owner.id)).toBe(true);
      expect(await read(owner.id)).toEqual(initial);
      expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),owner.id)).toBe(true);
    }
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),owner.id)).toBe(true);
    expect(await read()).toEqual(peer);
    expect(await read(owner.id)).toEqual(edited);
    await page.evaluate(id=>Main.tabs.activateTab(id,{reason:'minor-tick-reactivate'}),owner.id);
    await ready();
    expect(await read()).toEqual(edited);
    await open();
    await assertMinorAppearance(page,component,axis);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',snapshotKind:'document-snapshot'});
    await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:type});
    const reopenedId=await page.evaluate(title=>Main.session.workspaceState.tabs.find(tab=>tab.title===title)?.id,owner.title);
    expect(reopenedId).toBeTruthy();
    await page.evaluate(id=>Main.tabs.activateTab(id,{reason:'minor-tick-cold-reopen'}),reopenedId);
    await ready();
    expect(await read()).toEqual(edited);
    await open();
    await expect(count).toHaveValue(String(targetCount));
    await assertMinorAppearance(page,component,axis);
    await page.setViewportSize({width:1024,height:850});
    await expect(count).toBeVisible();
    await page.screenshot({path:testInfo.outputPath('minor-tick-caps-narrow.png')});
  });
}

for(const type of ['box','scatter','line','hist','roc','survival','pca','pie']){
  test(type+' automatic minor count and edge extent are independent persisted owner preferences',async({page,browser,baseURL},testInfo)=>{
    test.setTimeout(150000);
    const component=COMPONENT_MATRIX.find(c=>c.type===type);
    const axis=['scatter','pca'].includes(type)?'x':'y';
    const ready=p=>waitForComponentOwnerReady(p,type,{requireMountedRoot:true,requirePublished:true,requireIdle:true,timeout:30000});
    const open=async p=>{
      await p.locator('#'+component.pageId+':not([hidden]) [data-axis-hit-target="1"][data-axis-key="'+axis+'"]').first().click();
      await revealMinorTicks(p);
      await expect(p.getByRole('combobox',{name:'Minor tick extent'})).toBeVisible();
    };
    const read=(p,id=null)=>p.evaluate(({type,axis,id})=>{
      const tab=id?Main.session.workspaceState.tabs.find(tab=>tab.id===id):Main.session.getActiveTab();
      const fields=payload=>{
        const cfg=payload.config.axis;
        const get=k=>type==='box'?cfg[k]?.[axis]:cfg[k+axis.toUpperCase()];
        return {enabled:get('minorTicks'),count:get('minorTickSubdivisions'),extent:get('minorTickExtent')??null};
      };
      return {accepted:fields(tab.payload),live:fields(Components[type].getPayload({tabId:tab.id})),data:tab.payload.data};
    },{type,axis,id});
    const geometry=p=>p.evaluate(({pageId,axis})=>{
      const svg=[...document.querySelectorAll('#'+pageId+' svg[data-cartesian-axis-length-x]')].find(node=>node.getBoundingClientRect().width>0);
      if(!svg) throw Error('No mounted Cartesian scene');
      return {
        width:svg.getAttribute('data-cartesian-axis-length-x'),height:svg.getAttribute('data-cartesian-axis-length-y'),
        ticks:[...svg.querySelectorAll('[data-axis-minor-tick="'+axis+'"]')].map(n=>
          [n.getAttribute('x1'),n.getAttribute('y1'),n.getAttribute('x2'),n.getAttribute('y2')])
      };
    },{pageId:component.pageId,axis});
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1440,height:900});
    await page.goto('/index.html');
    await openComponentFromWelcome(page,component,{first:true,loadExample:true});
    await ready(page);
    if(type==='pie'){
      await page.locator('#pieChartType').selectOption('stacked');
      await ready(page);
    }
    const owner=await page.evaluate(()=>({id:Main.session.getActiveTab().id,title:Main.session.getActiveTab().title}));
    await open(page);
    const toggle=page.getByRole('checkbox',{name:'Toggle minor ticks'});
    if(!(await toggle.isChecked())) await toggle.check();
    await ready(page);
    const count=page.getByRole('spinbutton',{name:'Minor ticks per interval'});
    const extent=page.getByRole('combobox',{name:'Minor tick extent'});
    const initial=await read(page);
    expect(initial.accepted.extent).toBeNull();
    expect(initial.live).toEqual(initial.accepted);
    await count.fill('');
    await count.press('Tab');
    await ready(page);
    const automatic=await read(page);
    expect(automatic).toEqual({...initial,accepted:{...initial.accepted,count:'auto'},live:{...initial.live,count:'auto'}});
    await expect(count).toHaveValue('');
    await extent.selectOption('full');
    await ready(page);
    const edited=await read(page);
    expect(edited).toEqual({...automatic,accepted:{...automatic.accepted,extent:'full'},live:{...automatic.live,extent:'full'}});
    const scene=await geometry(page);
    await page.screenshot({path:testInfo.outputPath('automatic-minors.png')});
    // Removing the extent preference restores absence, not a second default.
    await extent.selectOption('');
    await ready(page);
    expect(await read(page)).toEqual(automatic);
    await extent.selectOption('full');
    await ready(page);
    expect(await read(page)).toEqual(edited);
    // Count can be changed independently of extent, then undone.
    await count.fill('4');
    await count.press('Tab');
    await ready(page);
    expect((await read(page)).accepted).toEqual({...edited.accepted,count:4});
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),owner.id)).toBe(true);
    await ready(page);
    expect(await read(page)).toEqual(edited);
    await openComponentFromWelcome(page,component,{loadExample:true});
    await ready(page);
    const peer=await read(page);
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),owner.id)).toBe(true);
    expect(await read(page,owner.id)).toEqual(automatic);
    expect(await read(page)).toEqual(peer);
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),owner.id)).toBe(true);
    expect(await read(page,owner.id)).toEqual(edited);
    expect(await read(page)).toEqual(peer);
    await page.evaluate(id=>Main.tabs.activateTab(id,{reason:'minor-policy-reactivate'}),owner.id);
    await ready(page);
    expect(await read(page)).toEqual(edited);
    expect(await geometry(page)).toEqual(scene);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const context=await browser.newContext({baseURL,viewport:{width:1440,height:900}});
    try{
      const reopened=await context.newPage();
      await installLocalCdnOverrides(reopened);
      await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(reopened);
      const id=await reopened.evaluate(title=>Main.session.workspaceState.tabs.find(tab=>tab.title===title)?.id,owner.title);
      expect(id).toBeTruthy();
      await reopened.evaluate(id=>Main.tabs.activateTab(id,{reason:'minor-policy-reopen'}),id);
      await ready(reopened);
      expect(await read(reopened)).toEqual(edited);
      expect(await geometry(reopened)).toEqual(scene);
      await open(reopened);
      await expect(reopened.getByRole('spinbutton',{name:'Minor ticks per interval'})).toHaveValue('');
      await expect(reopened.getByRole('combobox',{name:'Minor tick extent'})).toHaveValue('full');
      await reopened.setViewportSize({width:1024,height:850});
      await revealMinorTicks(reopened);
      await expect(reopened.getByRole('combobox',{name:'Minor tick extent'})).toBeVisible();
      await reopened.screenshot({path:testInfo.outputPath('automatic-minors-narrow.png')});
    }finally{await context.close();}
  });
}

for(const {type,axis} of [
  {type:'line',axis:'y'},{type:'scatter',axis:'y'},
  {type:'box',axis:'y'},{type:'box',axis:'x'},{type:'survival',axis:'x'}
]){
  test(type+' '+axis+' automatic minor density follows the actual major lattice including edge intervals',async({page},testInfo)=>{
    test.setTimeout(120000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1600,height:1000});
    await page.goto('/index.html');
    await openComponentFromWelcome(page,{type,pageId:type+'Page'},{first:true,loadExample:true});
    const ready=()=>waitForComponentOwnerReady(page,type,{requireMountedRoot:true,requirePublished:true,requireIdle:true});
    const root=page.locator('#'+type+'Page:not([hidden])');
    const factor=type==='line'?31:type==='scatter'?11:1;
    const set=async(control,value)=>{
      await control.fill(String(value));
      await control.press('Tab');
      await ready();
    };
    await ready();
    await activateToolbarSection(page,type,'Format');
    if(type!=='survival') await set(root.locator('#'+type+'YMin'),0);
    await set(root.locator('#'+type+(type==='survival'?'TimeMax':'YMax')),12*factor);
    if(type==='box'&&axis==='x'){
      await root.locator('#boxFlipAxes').check();
      await ready();
    }
    await root.locator('[data-axis-hit-target="1"][data-axis-key="'+axis+'"]').first().click();
    const interval=root.locator('.axis-controls-panel__field--tick-interval input');
    const origin=root.locator('.axis-controls-panel__field--tick-origin input');
    await set(interval,5*factor);
    await set(origin,0);
    await revealMinorTicks(page);
    const toggle=page.getByRole('checkbox',{name:'Toggle minor ticks'});
    if(!(await toggle.isChecked())) await toggle.check();
    await set(page.getByRole('spinbutton',{name:'Minor ticks per interval'}),'');
    await page.getByRole('combobox',{name:'Minor tick spacing'}).selectOption('equal');
    await ready();
    const read=()=>page.evaluate(({type,axis})=>{
      const svg=[...document.querySelectorAll('#'+type+'Page:not([hidden]) #'+type+'Svg')]
        .find(node=>node.dataset.graphFramePublication!=='staged'&&getComputedStyle(node).visibility==='visible');
      if(!svg) throw Error('Missing published graph');
      const labels=type==='box'?'text[data-box-axis-tick="'+axis+'"]':'[data-font-role="'+axis+'Tick"]';
      const major=[...svg.querySelectorAll(labels)].map(n=>({v:Number(n.textContent.trim()),p:Number(n.getAttribute(axis))}))
        .filter(t=>Number.isFinite(t.v)&&Number.isFinite(t.p)).sort((a,b)=>a.v-b.v);
      if(major.length<2) throw Error('Missing major tick anchors');
      const first=major[0],last=major.at(-1),slope=(last.v-first.v)/(last.p-first.p);
      const positions=[...svg.querySelectorAll('[data-axis-minor-tick="'+axis+'"]')]
        .map(n=>first.v+(Number(n.getAttribute(axis+'1'))-first.p)*slope).sort((a,b)=>a-b);
      const spine=svg.querySelector(type==='box'?'line[data-box-primary-axis="'+axis+'"]':'line[data-axis-control="1"][data-axis-key="'+axis+'"]');
      if(!spine) throw Error('Missing published axis spine');
      const bounds=['1','2'].map(end=>first.v+(Number(spine.getAttribute(axis+end))-first.p)*slope).sort((a,b)=>a-b);
      return {major:major.map(t=>t.v),minor:positions,min:bounds[0],max:bounds[1]};
    },{type,axis});
    const check=async(major,minor,{full=false,anchor=0}={})=>{
      const actual=await read();
      expect(actual.major).toEqual(major.map(v=>v*factor));
      expect(actual.max).toBeCloseTo(12*factor,5);
      if(type!=='survival') expect(actual.min).toBeCloseTo(0,5);
      let expected=minor.map(v=>v*factor);
      if(type==='survival'&&full&&minor.length){
        // Survival retains an automatic lower limit; independently calculate
        // edge marks from the published spine rather than assuming zero.
        expected=[];
        for(let i=Math.floor((actual.min-anchor)/5);i<=Math.floor((actual.max-anchor)/5);i++){
          for(let j=1;j<=4;j++){
            const v=anchor+i*5+j;
            if(v>actual.min+1e-6&&v<=actual.max+1e-6) expected.push(v);
          }
        }
      }
      expect(actual.minor).toHaveLength(expected.length);
      actual.minor.forEach((v,i)=>expect(v).toBeCloseTo(expected[i],5));
    };
    await check([0,5,10],[1,2,3,4,6,7,8,9]);
    await page.getByRole('combobox',{name:'Minor tick extent'}).selectOption('full');
    await ready();
    await check([0,5,10],[1,2,3,4,6,7,8,9,11,12],{full:true});
    await page.screenshot({path:testInfo.outputPath('full-minor-lattice.png')});
    await set(interval,3*factor);
    await check([0,3,6,9,12],[]);
    await revealMinorTicks(page);
    await expect(page.getByRole('spinbutton',{name:'Minor ticks per interval'})).toHaveValue('');
    expect(await page.evaluate(()=>Shared.undoManager.undo({tabId:Main.session.getActiveTab().id}))).toBe(true);
    await ready();
    await check([0,5,10],[1,2,3,4,6,7,8,9,11,12],{full:true});
    await set(origin,1*factor);
    await check([1,6,11],[2,3,4,5,7,8,9,10,12],{full:true,anchor:1});
    const before=await read();
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:type});
    await ready();
    await check([1,6,11],[2,3,4,5,7,8,9,10,12],{full:true,anchor:1});
    expect(await read()).toEqual(before);
  });
}



for (const {type,axis,factor,fractional=false} of [
  {type:'line',axis:'x',factor:1},{type:'scatter',axis:'y',factor:11},
  {type:'line',axis:'x',factor:1,fractional:true},{type:'scatter',axis:'y',factor:11,fractional:true},
  {type:'box',axis:'y',factor:1,fractional:true}
]) {
  const name = fractional ? 'retains fractional physical axis length at automatic density boundary'
    : 'automatic minor density follows physical axis resize, not view zoom';
  test(`${type} ${axis} ${name}`,async({page},testInfo)=>{
    test.setTimeout(150000);
    const component = COMPONENT_MATRIX.find(c=>c.type === type);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1600,height:1000});
    await page.goto('/index.html');
    await openComponentFromWelcome(page,component,{first:true,loadExample:true});
    const ready = ()=>waitForComponentOwnerReady(page,type,{requireMountedRoot:true,requirePublished:true,requireIdle:true});
    const root = page.locator('#' + type + 'Page:not([hidden])');
    const set = async(control,value)=>{
      await control.fill(String(value));
      await control.press('Tab');
      await ready();
    };
    await ready();
    const owner = await page.evaluate(()=>({id:Main.session.getActiveTab().id,title:Main.session.getActiveTab().title}));
    await activateToolbarSection(page,type,'Format');
    await set(root.locator('#' + type + axis.toUpperCase() + 'Min'),0);
    await set(root.locator('#' + type + axis.toUpperCase() + 'Max'),15 * factor);
    const open = ()=> root.locator(`[data-axis-hit-target="1"][data-axis-key="${axis}"]`).first().click().then(() => revealMinorTicks(page));
    await open();
    await set(root.locator('.axis-controls-panel__field--tick-interval input'),5 * factor);
    await set(root.locator('.axis-controls-panel__field--tick-origin input'),0);
    await revealMinorTicks(page);
    const toggle = page.getByRole('checkbox',{name:'Toggle minor ticks'});
    if(!(await toggle.isChecked())) await toggle.check();
    await set(page.getByRole('spinbutton',{name:'Minor ticks per interval'}),'');
    await page.getByRole('combobox',{name:'Minor tick spacing'}).selectOption('equal');
    await page.getByRole('combobox',{name:'Minor tick extent'}).selectOption('full');
    await ready();
    const read = ()=>page.evaluate(({type,axis})=>{
      const tab = Main.session.getActiveTab();
      const fields = payload=>{
        const cfg = payload.config.axis;
        return ['minorTicks','minorTickSubdivisions','minorTickSpacing','minorTickExtent'].map(k=>type === 'box' ? cfg[k]?.[axis] : cfg[k + axis.toUpperCase()]);
      };
      const svg = [...document.querySelectorAll('#' + type + 'Page:not([hidden]) svg[data-cartesian-axis-length-' + axis + ']')]
        .find(node=>node.dataset.graphFramePublication !== 'staged' && getComputedStyle(node).visibility === 'visible');
      if(!svg) throw Error('Missing published Cartesian scene');
      const labels = [...svg.querySelectorAll(type === 'box' ? `text[data-box-axis-tick="${axis}"]` : `[data-font-role="${axis}Tick"]`)]
        .map(n=>({v:Number(n.textContent.trim()),p:Number(n.getAttribute(axis))}))
        .filter(t=>Number.isFinite(t.v) && Number.isFinite(t.p)).sort((a,b)=>a.v - b.v);
      if(labels.length < 2) throw Error('Missing major tick anchors');
      const first = labels[0],last = labels.at(-1),slope = (last.v - first.v) / (last.p - first.p);
      return {accepted:fields(tab.payload),live:fields(Components[type].getPayload({tabId:tab.id})),data:tab.payload.data,
        axisLength:Number(svg.getAttribute('data-cartesian-axis-length-' + axis)),major:labels.map(t=>t.v),
        minor:[...svg.querySelectorAll(`[data-axis-minor-tick="${axis}"]`)]
          .map(n=>first.v + (Number(n.getAttribute(axis + '1')) - first.p) * slope).sort((a,b)=>a - b)};
    },{type,axis});
    const length = root.locator('.axis-controls-panel__input--length');
    await expect(length).toBeVisible();
    await root.locator('.axis-controls-panel__input--unit').selectOption('px');
    const preserve = page.getByRole('checkbox',{name:'preserve ratio',exact:true});
    if(await preserve.isEnabled() && await preserve.isChecked()) await preserve.uncheck();
    const resize = async(value)=>{
      await length.fill(String(value));
      await length.press('Enter');
      await ready();
      await expect.poll(async()=> (await read()).axisLength,{timeout:20000}).toBeCloseTo(value,fractional ? 5 : 0);
    };
    await resize(fractional ? 287.84 : 220);
    const short = await read();
    expect(short.major).toEqual([0,5,10,15].map(v=>v * factor));
    expect(short.minor).toEqual([]);
    expect(short.accepted).toEqual([true,'auto','equal','full']);
    expect(short.live).toEqual(short.accepted);
    await root.locator('#' + type + 'Svg').screenshot({path:testInfo.outputPath('short-axis.png')});
    await resize(fractional ? 288 : 320);
    const long = await read();
    expect(long.major).toEqual(short.major);
    expect(long.data).toEqual(short.data);
    expect(long.accepted).toEqual(short.accepted);
    expect(long.live).toEqual(short.live);
    const marks = [1,2,3,4,6,7,8,9,11,12,13,14].map(v=>v * factor);
    expect(long.minor).toHaveLength(marks.length);
    long.minor.forEach((value,i)=>expect(value).toBeCloseTo(marks[i],4));
    await root.locator('#' + type + 'Svg').screenshot({path:testInfo.outputPath('long-axis.png')});
    await page.keyboard.press('Escape');
    const history = async action=>{
      expect(await page.evaluate(({action,id})=>Shared.undoManager[action]({tabId:id}),{action,id:owner.id})).toBe(true);
      await ready();
    };
    await history('undo');
    expect(await read()).toEqual(short);
    await history('redo');
    expect(await read()).toEqual(long);
    const actual = root.getByRole('button',{name:'View graph at actual size',exact:true});
    await actual.click();
    const zoom = root.getByRole('spinbutton',{name:'Zoom level percent',exact:true});
    await zoom.fill('125');
    await zoom.press('Enter');
    await expect.poll(()=>root.locator('.svgbox').getAttribute('data-resizer-zoom-level')).toBe('1.25');
    await ready();
    expect(await read()).toEqual(long);
    await openComponentFromWelcome(page,component,{loadExample:true});
    await ready();
    const peer = await read();
    expect(peer.accepted).not.toEqual(long.accepted);
    await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${owner.id}"]`).click();
    await ready();
    expect(await read()).toEqual(long);
    const archive = await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:type});
    await ready();
    expect(await read()).toEqual(long);
    await open();
    await expect(page.getByRole('spinbutton',{name:'Minor ticks per interval'})).toHaveValue('');
    await page.setViewportSize({width:1024,height:850});
    await revealMinorTicks(page);
    await expect(page.getByRole('combobox',{name:'Minor tick extent'})).toBeVisible();
    await page.screenshot({path:testInfo.outputPath('geometry-density-narrow.png')});
    // A real archive with the previous density algorithm's missing marks.
    // Keep the numerical payload, layout and signatures exact; only the
    // derived graphical artifact is historical. Exercise the peer first.
    if (fractional || type !== 'scatter') return;
    await page.keyboard.press('Escape');
    await page.setViewportSize({width:1600,height:1000});
    const currentArchive = await buildWorkspaceArchive(page, {scope:'workspace', useWorker:false,
      snapshotKind:'document-snapshot', includeRenderCacheInSnapshot:true, captureRenderCacheBeforeSnapshot:true});
    const parsed = await parseWorkspaceArchive(page, currentArchive.base64);
    expect(parsed.session.tabs).toHaveLength(2);
    const saved = parsed.session.tabs.find(tab => tab.title === owner.title);
    const savedPeer = parsed.session.tabs.find(tab => tab.title !== owner.title);
    expect(saved.archiveRenderCache?.__graphitixRenderCache?.minorDensityGeometryVersion).toBe(1);
    expect(savedPeer.archiveRenderCache?.__graphitixRenderCache?.minorDensityGeometryVersion).toBe(1);
    expect(saved.previewMeta?.minorDensityGeometryVersion).toBe(1);
    expect(savedPeer.previewMarkup).toBeTruthy();
    const legacy = await page.evaluate(async ({tabs, title, axis}) => {
      let removed = 0;
      for (const tab of tabs) {
        const metadata = tab.archiveRenderCache.__graphitixRenderCache;
        delete metadata.minorDensityGeometryVersion;
        if (tab.previewMeta) delete tab.previewMeta.minorDensityGeometryVersion;
        if (tab.title !== title) continue;
        const graphic = tab.archiveRenderCache[metadata.graphicKey];
        for (const node of graphic.nodes) {
          if (node.kind !== 'element' || !node.markup.includes('data-axis-minor-tick')) continue;
          const template = document.createElement('template');
          template.innerHTML = node.markup;
          const marks = [...template.content.querySelectorAll(`[data-axis-minor-tick="${axis}"]`)];
          removed += marks.length;
          for (const mark of marks) mark.remove();
          node.markup = template.innerHTML;
        }
      }
      const blob = await Shared.graphArchive.buildArchiveBlob({scope:'workspace',useWorker:false,
        activeIndex:tabs.findIndex(tab => tab.title !== title),tabs});
      return { bytes:Array.from(new Uint8Array(await blob.arrayBuffer())), removed };
    }, {tabs:parsed.session.tabs,title:owner.title,axis});
    expect(legacy.removed).toBe(12);
    const legacyBytes = Buffer.from(legacy.bytes);
    require('fs').writeFileSync(testInfo.outputPath('historical-density.graph'), legacyBytes);
    await openWorkspaceArchiveBuffer(page,legacyBytes,{componentType:type});
    await waitForDocumentOpenComplete(page);
    await ready();
    const admitted = await page.evaluate(title => {
      const tabs = Main.session.workspaceState.tabs.filter(tab => tab.type === 'scatter');
      const old = tabs.find(tab => tab.title === title);
      const peer = tabs.find(tab => tab.title !== title);
      return {old:{id:old.id,cache:!!old.archiveRenderCache,preview:!!old.previewMarkup,
        payload:old.payload,layout:Main.session.rehomeTabScopedState(old.layoutState,'workspace-0')},
        peer:{id:peer.id,cache:!!peer.archiveRenderCache,preview:!!peer.previewMarkup},
        events:Shared.renderCacheDiagnostics.getEvents()};
    },owner.title);
    expect(admitted.old).toMatchObject({cache:false,preview:false});
    expect(admitted.old.payload).toEqual(saved.payload);
    expect(admitted.old.layout).toEqual(await page.evaluate(layout => Main.session.rehomeTabScopedState(layout,'workspace-0'),saved.layout));
    expect(admitted.peer).toMatchObject({cache:true,preview:true});
    expect(admitted.events).toEqual(expect.arrayContaining([
      expect.objectContaining({tabId:admitted.old.id,phase:'runtime-rehome',outcome:'rejected',reason:'minor-density-geometry-version-mismatch'}),
      expect.objectContaining({tabId:admitted.peer.id,phase:'hydrate',outcome:'hit'})
    ]));
    expect(await read()).toEqual(peer);
    await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${admitted.old.id}"]`).click();
    await ready();
    expect(await read()).toEqual(long);
    await root.locator('#scatterSvg').screenshot({path:testInfo.outputPath('historical-density-regenerated.png')});
    const regenerated = await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false,
      snapshotKind:'document-snapshot',includeRenderCacheInSnapshot:true,captureRenderCacheBeforeSnapshot:true});
    const reloaded = await parseWorkspaceArchive(page,regenerated.base64);
    const rebuilt = reloaded.session.tabs.find(tab => tab.title === owner.title);
    expect(rebuilt.archiveRenderCache?.__graphitixRenderCache?.minorDensityGeometryVersion).toBe(1);
    expect(rebuilt.previewMeta?.minorDensityGeometryVersion).toBe(1);
    await openWorkspaceArchiveBuffer(page,Buffer.from(regenerated.base64,'base64'),{componentType:type});
    await waitForDocumentOpenComplete(page);
    await ready();
    expect(await read()).toEqual(long);
    expect(await page.evaluate(() => {
      const tab = Main.session.getActiveTab();
      return Shared.renderCacheDiagnostics.getEvents().some(event => event.tabId === tab.id && event.phase === 'hydrate' && event.outcome === 'hit');
    })).toBe(true);
  });
}
