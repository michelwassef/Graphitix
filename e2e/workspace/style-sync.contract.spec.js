const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { activateTab, revealMinorTicks, activateToolbarSection, selectReplicateMode, clickExampleButton } = require('../helpers/uiDriver');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer, parseWorkspaceArchive } = require('../helpers/archiveDriver');
const { legendEntriesControls, legendLayoutControls, markerPolicyControl } = require('../helpers/graphPresentationToolbar');

async function activeTabId(page) {
  return page.evaluate(() => window.Main?.session?.workspaceState?.activeTabId || null);
}

async function getTabConfig(page, tabId) {
  return page.evaluate(id => {
    const tab = (window.Main?.session?.workspaceState?.tabs || []).find(item => item?.id === id);
    return tab?.payload?.config || null;
  }, tabId);
}

for (const type of ['line','scatter','box','survival','hist','roc','pca','pie']) {
  test(type+' Match Styles transfers optional axis preferences including absence', async ({page}) => {
    test.setTimeout(150000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1600,height:1000});
    await page.goto('/index.html');
    const component={type,pageId:type+'Page'};
    const axis=['scatter','pca'].includes(type)?'x':'y';
    const hasOrigin=['line','scatter','box','survival'].includes(type);
    const root=page.locator('#'+type+'Page:not([hidden])');
    const ready=()=>waitForComponentOwnerReady(page,type,{requireMountedRoot:true,requirePublished:true,requireIdle:true,timeout:30000});
    const setup=async first=>{
      await openComponentFromWelcome(page,component,{first,loadExample:true});
      await ready();
      if(type==='pie'){
        await root.locator('#pieChartType').selectOption('stacked');
        await ready();
      }
      return page.evaluate(()=>({id:Main.session.getActiveTab().id,title:Main.session.getActiveTab().title}));
    };
    const open=async()=>{
      await root.locator('[data-axis-hit-target="1"][data-axis-key="'+axis+'"]').first().click();
      await revealMinorTicks(page);
    };
    const extent=root.getByRole('combobox',{name:'Minor tick extent'});
    const alignment=root.getByRole('combobox',{name:'Automatic tick alignment'});
    const read=id=>page.evaluate(({type,id,axis})=>{
      const tab=Main.session.workspaceState.tabs.find(tab=>tab.id===id);
      const project=payload=>{
        const cfg=payload.config.axis;
        const get=k=>type==='box'?cfg[k]?.[axis]:cfg[k+axis.toUpperCase()];
        return {extent:get('minorTickExtent')??null,origin:get('tickOriginPolicy')??null,
          count:get('minorTickSubdivisions'),enabled:get('minorTicks')};
      };
      return {accepted:project(tab.payload),live:project(Components[type].getPayload({tabId:id})),
        data:tab.payload.data};
    },{type,id,axis});
    const copy=async (source,target,groups,changed=true)=>{
      await activateToolbarSection(page,type,'General');
      await root.getByRole('button',{name:'Match styles across open graphs'}).click();
      const prompt=page.locator('#styleSyncPrompt');
      await page.locator('#styleSyncSource').selectOption(source);
      await page.locator('#styleSyncTargets input[value="'+target+'"]').check();
      for(const group of await prompt.locator('[data-style-group]:enabled').all()){
        await group.setChecked(groups.includes(await group.getAttribute('data-style-group')));
      }
      await prompt.locator('[data-style-sync-apply]').click();
      if(changed){
        await expect(prompt).toBeHidden();
        await expect(page.locator('#styleSyncStatus')).toContainText('Updated 1 tab');
      }else{
        await expect(page.locator('#styleSyncStatus')).toHaveText(/No tabs were updated|The selected properties did not produce any style updates/);
        await page.keyboard.press('Escape');
        await expect(prompt).toBeHidden();
      }
      await ready();
    };
    const source=await setup(true);
    const original=await read(source.id);
    expect(original.accepted).toMatchObject({extent:null,origin:null});
    expect(original.live).toEqual(original.accepted);
    const target=await setup(false);
    await open();
    const toggle=root.getByRole('checkbox',{name:'Toggle minor ticks'});
    if(!(await toggle.isChecked())) await toggle.check();
    await ready();
    await extent.selectOption('full');
    await ready();
    if(hasOrigin){
      await alignment.selectOption('frame');
      await ready();
    }
    const count=root.getByRole('spinbutton',{name:'Minor ticks per interval'});
    await count.fill('');
    await count.press('Tab');
    await ready();
    const explicit=await read(target.id);
    expect(explicit.accepted).toEqual({extent:'full',origin:hasOrigin?'frame':null,count:'auto',enabled:true});
    expect(explicit.live).toEqual(explicit.accepted);
    const expected={...explicit,accepted:original.accepted,live:original.live};
    await copy(source.id,target.id,['axes']);
    expect(await read(target.id)).toEqual(expected);
    expect(await read(source.id)).toEqual(original);
    await open();
    await expect(extent).toHaveValue('');
    if(hasOrigin) await expect(alignment).toHaveValue('');
    const replay=direction=>page.evaluate(({id,direction})=>Shared.undoManager[direction]({tabId:id}),{id:target.id,direction});
    expect(await replay('undo')).toBe(true);
    await ready();
    expect(await read(target.id)).toEqual(explicit);
    expect(await replay('redo')).toBe(true);
    await ready();
    expect(await read(target.id)).toEqual(expected);
    expect(await replay('undo')).toBe(true);
    await ready();
    // A group not owning these fields cannot clear them.
    await copy(source.id,target.id,['fonts'],false);
    expect(await read(target.id)).toEqual(explicit);
    // Copy explicit preferences to the inactive owner, then clear the original
    // target from the restored source, without mutating either source or data.
    await copy(target.id,source.id,['axes']);
    const copied={...original,accepted:explicit.accepted,live:explicit.live};
    expect(await read(source.id)).toEqual(copied);
    expect(await read(target.id)).toEqual(explicit);
    await copy(target.id,source.id,['axes'],false);
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),source.id)).toBe(true);
    expect(await read(source.id)).toEqual(original);
    expect(await read(target.id)).toEqual(explicit);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',snapshotKind:'document-snapshot'});
    await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:type});
    for(const [owner,snapshot] of [[source,original],[target,explicit]]){
      const id=await page.evaluate(title=>Main.session.workspaceState.tabs.find(tab=>tab.title===title)?.id,owner.title);
      expect(id).toBeTruthy();
      await activateTab(page,id,type,{requireMountedRoot:true});
      await ready();
      expect(await read(id)).toEqual(snapshot);
      await open();
      await expect(extent).toHaveValue(snapshot.accepted.extent??'');
      if(hasOrigin) await expect(alignment).toHaveValue(snapshot.accepted.origin??'');
    }
  });
}

for(const type of ['line', 'scatter']) {
  test(type + ' Match Styles preserves owner occurrence typography', async ({page}) => {
    test.setTimeout(150000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1400,height:900});
    await page.goto('/index.html');
    const component={type,pageId:type+'Page'};
    const root=page.locator('#'+component.pageId+':not([hidden])');
    const ready=()=>waitForComponentOwnerReady(page,type,{requireMountedRoot:true,requirePublished:true,requireIdle:true,timeout:30000});
    const setup=async first=>{
      await openComponentFromWelcome(page,component,{first,loadExample:true});
      await ready();
      if(type==='scatter'){
        await selectReplicateMode(page,type,'grouped');
        await clickExampleButton(page,type);await ready();
      }
      const show=root.locator('#'+type+'ShowLegend');
      if(!await show.isChecked()){
        const options=root.locator('.resizer-options-summary');
        if(!await show.isVisible()) await options.click();
        await show.check();
        if(await show.isVisible()) await options.click();
        await ready();
      }
      return page.evaluate(()=>({id:Main.session.getActiveTab().id,title:Main.session.getActiveTab().title}));
    };
    const labels=root.locator('[data-legend-viewport-content="true"] > text');
    const author=async(scope,value)=>{
      await labels.first().click();
      const panel=page.locator('.font-controls-panel[data-open="1"]');
      await panel.locator('.font-controls-panel__field--scope select').selectOption(scope);
      const size=panel.locator('input[aria-label="Font size"]');
      await size.fill(String(value));await size.dispatchEvent('change');
      await page.keyboard.press('Escape');await ready();
    };
    const read=id=>page.evaluate(({type,id})=>{
      const tab=Main.session.workspaceState.tabs.find(item=>item.id===id);
      const project=payload=>({fonts:payload.config.fontStyles??null,data:payload.data,
        membership:payload.config.legendMembership??null,text:payload.config.legendText??null});
      return {accepted:project(tab.payload),live:project(Components[type].getPayload({tabId:id}))};
    },{type,id});
    const source=await setup(true);
    await author('legend',19);await author('selection',31);
    const sourceState=await read(source.id);
    const sourceKey=await labels.first().getAttribute('data-font-key');
    expect(sourceKey).toMatch(/^legend-occurrence:/);
    expect(sourceState.live).toEqual(sourceState.accepted);
    const target=await setup(false);
    await author('selection',25);
    const targetKey=await labels.first().getAttribute('data-font-key');
    expect(targetKey).toMatch(/^legend-occurrence:/);
    expect(targetKey).not.toBe(sourceKey);
    const before=await read(target.id);
    expect(before.live).toEqual(before.accepted);
    expect(before.accepted.fonts[targetKey]).toBeTruthy();
    await activateTab(page,source.id,type,{requireMountedRoot:true});await ready();
    expect(await read(source.id)).toEqual(sourceState);
    await activateToolbarSection(page,type,'General');
    await root.getByRole('button',{name:'Match styles across open graphs'}).click();
    const prompt=page.locator('#styleSyncPrompt');
    await page.locator('#styleSyncSource').selectOption(source.id);
    await page.locator('#styleSyncTargets input[value="'+target.id+'"]').check();
    for(const group of await prompt.locator('[data-style-group]:enabled').all()){
      await group.setChecked(await group.getAttribute('data-style-group')==='fonts');
    }
    await prompt.locator('[data-style-sync-apply]').click();
    await expect(prompt).toBeHidden();
    await expect(page.locator('#styleSyncStatus')).toContainText('Updated 1 tab');
    await ready();
    const after=await read(target.id);
    expect(after.live).toEqual(after.accepted);
    expect(after.accepted).toEqual({...before.accepted,fonts:{...before.accepted.fonts,
      __legend__:sourceState.accepted.fonts.__legend__}});
    expect(after.accepted.fonts[sourceKey]).toBeUndefined();
    expect(await read(source.id)).toEqual(sourceState);
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),target.id)).toBe(true);
    expect(await read(target.id)).toEqual(before);
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),target.id)).toBe(true);
    expect(await read(target.id)).toEqual(after);
    await activateTab(page,target.id,type,{requireMountedRoot:true});await ready();
    expect(await labels.first().getAttribute('data-font-key')).toBe(targetKey);
    expect(await read(target.id)).toEqual(after);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',snapshotKind:'document-snapshot'});
    await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:type});
    for(const [owner,snapshot] of [[source,sourceState],[target,after]]){
      const id=await page.evaluate(title=>Main.session.workspaceState.tabs.find(tab=>tab.title===title)?.id,owner.title);
      expect(id).toBeTruthy();
      await activateTab(page,id,type,{requireMountedRoot:true});await ready();
      expect(await read(id)).toEqual(snapshot);
    }
  });

  test(type + ' Match Styles transfers minor appearance and its absence', async ({page}, testInfo) => {
    test.setTimeout(150000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width: 1024, height: 768});
    await page.goto('/index.html');
    const component = {type, pageId: type + 'Page'};
    const axis = type === 'line' ? 'y' : 'x';
    const root = page.locator('#' + component.pageId + ':not([hidden])');
    const ready = () => waitForComponentOwnerReady(page, type, {requireMountedRoot: true, requirePublished: true, requireIdle: true, timeout: 30000});
    const setup = async first => {
      await openComponentFromWelcome(page, component, {first, loadExample: true});
      await ready();
      return activeTabId(page);
    };
    const read = id => page.evaluate(({type, id}) => {
      const tab = Main.session.workspaceState.tabs.find(item => item.id === id);
      const project = payload => Object.fromEntries(['X', 'Y'].flatMap(suffix =>
        ['minorTickLengthPercent', 'minorTickStroke', 'tickLengthReference'].map(field => {
          const key = field + suffix;
          return [key, payload.config.axis[key] ?? null];
        })));
      return {accepted: project(tab.payload), live: project(Components[type].getPayload({tabId: id})), data: tab.payload.data};
    }, {type, id});
    const copy = async (source, target) => {
      await page.keyboard.press('Escape');
      await activateToolbarSection(page, type, 'General');
      await root.getByRole('button', {name: 'Match styles across open graphs'}).click();
      const prompt = page.locator('#styleSyncPrompt');
      await page.locator('#styleSyncSource').selectOption(source);
      await page.locator('#styleSyncTargets input[value="' + target + '"]').check();
      for(const group of await prompt.locator('[data-style-group]:enabled').all()) {
        await group.setChecked(await group.getAttribute('data-style-group') === 'axes');
      }
      await prompt.locator('[data-style-sync-apply]').click();
      await expect(prompt).toBeHidden();
      await expect(page.locator('#styleSyncStatus')).toContainText('Updated 1 tab');
      await ready();
    };
    const source = await setup(true);
    const original = await read(source);
    expect(Object.values(original.accepted).every(value => value === null)).toBe(true);
    expect(original.live).toEqual(original.accepted);
    const target = await setup(false);
    const peer = await read(target);
    expect(peer.accepted).toEqual(original.accepted);
    await root.locator(`[data-axis-hit-target="1"][data-axis-key="${axis}"]`).first().click();
    await revealMinorTicks(page);
    const toggle = root.getByRole('checkbox', {name: 'Toggle minor ticks'});
    if(!(await toggle.isChecked())) await toggle.check();
    await ready();
    const percent = root.getByRole('spinbutton', {name: 'Minor tick length percent'});
    await percent.fill('55');
    await percent.press('Tab');
    await ready();
    const stroke = root.getByRole('combobox', {name: 'Minor tick stroke'});
    await stroke.selectOption('axis');
    await ready();
    // Measure each field while its ribbon tray is open.
    await expect(percent).toBeVisible();
    const fits = await percent.evaluate(element => {
      const field = element.closest('.axis-controls-panel__field');
      const tray = element.closest('.ribbon-tray');
      if(!field || !tray) return false;
      const f = field.getBoundingClientRect(), t = tray.getBoundingClientRect();
      return f.top >= t.top - 1 && f.bottom <= t.bottom + 1 && t.top >= 0 && t.bottom <= innerHeight;
    });
    expect(fits).toBe(true);
    await page.screenshot({path: testInfo.outputPath('narrow-minor-appearance.png')});
    const reference = root.getByRole('combobox', {name: 'Tick length reference'});
    if(!await reference.isVisible()) await root.getByRole('button', {name: 'Major ticks', exact: true}).click();
    await reference.selectOption('edge');
    await ready();
    const explicit = await read(target);
    expect(explicit.accepted).toEqual({...peer.accepted, ['minorTickLengthPercent' + axis.toUpperCase()]: 55,
      ['minorTickStroke' + axis.toUpperCase()]: 'axis', ['tickLengthReference' + axis.toUpperCase()]: 'edge'});
    expect(explicit.live).toEqual(explicit.accepted);
    expect(explicit.data).toEqual(peer.data);
    await reference.scrollIntoViewIfNeeded();
    const referenceLayout = await reference.evaluate(element => {
      const field = element.closest('.axis-controls-panel__field');
      const tray = element.closest('.ribbon-tray');
      const major = tray.querySelector('[aria-label="Tick length in pixels"]');
      const f = field.getBoundingClientRect(), t = tray.getBoundingClientRect();
      return {label: field.querySelector('.axis-controls-panel__field-label')?.textContent,
        fits: f.top >= t.top - 1 && f.bottom <= t.bottom + 1 && t.top >= 0 && t.bottom <= innerHeight,
        aligned: Math.abs(element.getBoundingClientRect().left - major.getBoundingClientRect().left) <= 2
          && element.getBoundingClientRect().top >= major.getBoundingClientRect().bottom};
    });
    expect(referenceLayout).toEqual({label: 'Reference', fits: true, aligned: true});
    await page.screenshot({path: testInfo.outputPath('narrow-tick-reference.png')});
    await copy(source, target);
    expect(await read(target)).toEqual(peer);
    expect(await read(source)).toEqual(original);
    const replay = (id, action) => page.evaluate(({id, action}) => Shared.undoManager[action]({tabId: id}), {id, action});
    expect(await replay(target, 'undo')).toBe(true);
    await ready();
    expect(await read(target)).toEqual(explicit);
    await copy(target, source);
    const copied = {...original, accepted: explicit.accepted, live: explicit.live};
    expect(await read(source)).toEqual(copied);
    expect(await read(target)).toEqual(explicit);
    expect(await replay(source, 'undo')).toBe(true);
    expect(await read(source)).toEqual(original);
    expect(await read(target)).toEqual(explicit);
    expect(await replay(source, 'redo')).toBe(true);
    expect(await read(source)).toEqual(copied);
    expect(await read(target)).toEqual(explicit);
  });
}

for(const type of ['line', 'scatter']) {
  test(`${type} Match Styles transfers legend layout without changing science or cold-cache ownership`, async ({page}) => {
    test.setTimeout(180000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1600,height:1000});
    await page.goto('/index.html');
    const component={type,pageId:type+'Page'};
    const root=page.locator(`#${component.pageId}:not([hidden])`);
    const ready=()=>waitForComponentOwnerReady(page,type,{requireMountedRoot:true,requirePublished:true,requireIdle:true,timeout:30000});
    const setup=async first=>{
      await openComponentFromWelcome(page,component,{first,loadExample:true});
      await ready();
      if(type==='scatter'){
        await selectReplicateMode(page,type,'grouped');
        await clickExampleButton(page,type);
        await ready();
      }
      return page.evaluate(()=>({id:Main.session.getActiveTab().id,title:Main.session.getActiveTab().title}));
    };
    const read=id=>page.evaluate(({type,id})=>{
      const tab=Main.session.workspaceState.tabs.find(item=>item.id===id);
      const project=p=>({layout:p.config.legendLayout??null,membership:p.config.legendMembership??null,text:p.config.legendText??null,
        policy:p.config.markerSizePolicy??null,data:p.data,stats:p.config.stats,exclusions:p.exclusions,
        regression:p.config.regression});
      // Canonical JSON is the archive's value domain, including the absence
      // of optional fields whose live value is undefined.
      return JSON.parse(JSON.stringify({accepted:project(tab.payload),live:project(Components[type].getPayload({tabId:id}))}));
    },{type,id});
    const transfer=async(source,target)=>{
      await activateToolbarSection(page,type,'General');
      await root.getByRole('button',{name:'Match styles across open graphs'}).click();
      const prompt=page.locator('#styleSyncPrompt');
      await page.locator('#styleSyncSource').selectOption(source);
      await page.locator(`#styleSyncTargets input[value="${target}"]`).check();
      for(const group of await prompt.locator('[data-style-group]:enabled').all()){
        await group.setChecked(['legends','appearance'].includes(await group.getAttribute('data-style-group')));
      }
      await prompt.locator('[data-style-sync-apply]').click();
      await expect(prompt).toBeHidden();
      await expect(page.locator('#styleSyncStatus')).toContainText('Updated 1 tab');
      await ready();
    };
    const compute=async()=>{
      await root.locator(`#${type}ComputeStats`).click();
      await expect(root.locator(`#${type}StatsStatus`)).toContainText('Statistics up to date.',{timeout:40000});
      await ready();
    };
    const source=await setup(true);
    await compute();
    const original=await read(source.id);
    expect(original.accepted.layout).toBeNull();
    expect(original.accepted.policy).toBeNull();
    const target=await setup(false);
    await root.locator(`#${type}RegressionMode`).selectOption('quadratic');
    await ready();
    await compute();
    // Isolate any passive activation defect from the actual style transfer.
    expect(await read(source.id)).toEqual(original);
    const beforeMembership=await read(target.id);
    expect(beforeMembership.accepted.regression.mode).toBe('quadratic');
    expect(original.accepted.regression.mode).not.toBe('quadratic');
    const legendEntries=await legendEntriesControls(page,type);
    const member=legendEntries.fields.first();
    const occurrenceId=await member.getAttribute('data-legend-occurrence-id');
    expect(occurrenceId).toBeTruthy();
    await member.selectOption('hidden');await ready();
    const textHost=legendEntries.details;
    const textRow=textHost.locator('[data-legend-text-occurrence]').first();
    await textRow.locator('[data-legend-text-mode]').selectOption('custom');await ready();
    await textRow.locator('[data-legend-custom-text]').fill('Owner-local legend');
    await textRow.locator('[data-legend-custom-text]').press('Tab');await ready();
    const text={[occurrenceId]:{mode:'custom',text:'Owner-local legend'}};
    const before=await read(target.id);
    expect(before).toEqual({accepted:{...beforeMembership.accepted,membership:{[occurrenceId]:'hidden'},text},
      live:{...beforeMembership.live,membership:{[occurrenceId]:'hidden'},text}});
    expect(before.accepted.layout).toBeNull();
    expect(before.accepted.policy).toBeNull();
    expect(before.accepted.stats.ordinaryFitArchive || before.accepted.stats.hasResults || before.accepted.stats.precomputedStats).toBeTruthy();
    const layout=await legendLayoutControls(page,type);
    const {field}=layout;
    await field('sampleWidthPx').fill('32');await field('sampleWidthPx').press('Tab');await ready();
    await field('sampleGapPx').fill('16');await field('sampleGapPx').press('Shift+Tab');await ready();
    await layout.openGroup('Spacing');
    await field('rowSpacingMode').selectOption('rowGapPx');await ready();
    await field('rowGapPx').fill('10');await field('rowGapPx').press('Tab');await ready();
    await field('labelWidthPx').fill('90');await field('labelWidthPx').press('Tab');await ready();
    await field('lineSpacingPx').fill('24');await field('lineSpacingPx').press('Shift+Tab');await ready();
    await layout.openGroup('Samples');
    await field('matchMarkers').check();await ready();
    const policy=await markerPolicyControl(page,type);
    await policy.check();await ready();
    const explicit={sampleWidthPx:32,sampleGapPx:16,rowGapPx:10,labelWidthPx:90,lineSpacingPx:24,matchMarkers:true};
    const withLayout=(snapshot,layout)=>({accepted:{...snapshot.accepted,layout,policy:'fixed'},live:{...snapshot.live,layout,policy:'fixed'}});
    const edited=withLayout(before,explicit);
    expect(await read(target.id)).toEqual(edited);
    await transfer(source.id,target.id);
    expect(await read(target.id)).toEqual(before);
    expect(await read(source.id)).toEqual(original);
    const replay=(id,action)=>page.evaluate(({id,action})=>Shared.undoManager[action]({tabId:id}),{id,action});
    expect(await replay(target.id,'undo')).toBe(true);await ready();
    expect(await read(target.id)).toEqual(edited);
    await transfer(target.id,source.id);
    expect(await read(source.id)).toEqual(withLayout(original,explicit));
    expect(await read(target.id)).toEqual(edited);
    expect(await replay(source.id,'undo')).toBe(true);
    expect(await read(source.id)).toEqual(original);
    // An inactive style edit invalidates its old scene. Mount both final
    // owners to materialize their valid, independently reusable caches.
    await activateTab(page,source.id,type,{requireMountedRoot:true});await ready();
    expect(await read(source.id)).toEqual(original);
    await activateTab(page,target.id,type,{requireMountedRoot:true});await ready();
    expect(await read(target.id)).toEqual(edited);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',snapshotKind:'document-snapshot',useWorker:false,
      includeRenderCacheInSnapshot:true,captureRenderCacheBeforeSnapshot:true});
    const parsed=await parseWorkspaceArchive(page,archive.base64);
    for(const owner of [source,target]){
      const saved=parsed.session.tabs.find(tab=>tab.title===owner.title);
      expect(saved.archiveRenderCache).toBeTruthy();
      expect(saved.previewMarkup).toBeTruthy();
      expect(saved.payload.config.stats).toEqual((owner===source?original:edited).accepted.stats);
      expect(saved.payload.config.legendMembership??null).toEqual((owner===source?original:edited).accepted.membership);
      expect(saved.payload.config.legendText??null).toEqual((owner===source?original:edited).accepted.text);
    }
    await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:type});
    for(const [owner,snapshot] of [[source,original],[target,edited]]){
      const id=await page.evaluate(title=>Main.session.workspaceState.tabs.find(tab=>tab.title===title)?.id,owner.title);
      expect(id).toBeTruthy();
      await activateTab(page,id,type,{requireMountedRoot:true});await ready();
      expect(await read(id)).toEqual(snapshot);
      expect(await page.evaluate(id=>Shared.renderCacheDiagnostics.getEvents().some(event=>event.tabId===id&&event.phase==='hydrate'&&event.outcome==='hit'),id)).toBe(true);
      const restoredLayout=await legendLayoutControls(page,type);
      const restoredField=restoredLayout.field;
      await expect(restoredField('sampleWidthPx')).toHaveValue(snapshot.accepted.layout?.sampleWidthPx?.toString()??'');
      await expect(restoredField('matchMarkers')).toBeChecked({checked:snapshot.accepted.layout?.matchMarkers===true});
      await restoredLayout.openGroup('Spacing');
      await expect(restoredField('labelWidthPx')).toHaveValue(snapshot.accepted.layout?.labelWidthPx?.toString()??'');
      await expect(restoredField('lineSpacingPx')).toHaveValue(snapshot.accepted.layout?.lineSpacingPx?.toString()??'');
      const policyInput = await markerPolicyControl(page, type);
      await expect(policyInput).toBeChecked({checked:snapshot.accepted.policy==='fixed'});
    }
  });
}

test('Box Match Styles projects free text and appearance without restoring scientific state', async ({ page }) => {
  test.setTimeout(150000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto('/index.html');
  const component = { type: 'box', pageId: 'boxPage' };
  const root = page.locator('#boxPage:not([hidden])');
  const ready = () => waitForComponentOwnerReady(page, 'box', {
    requireMountedRoot: true, requirePublished: true, requireIdle: true, timeout: 30000
  });
  const open = async first => {
    await openComponentFromWelcome(page, component, { first, loadExample: true });
    await ready();
    return activeTabId(page);
  };
  const read = id => page.evaluate(id => {
    const tab = Main.session.workspaceState.tabs.find(item => item.id === id);
    const project = payload => ({
      graphType: payload.config.graphType,
      showGrid: payload.config.showGrid,
      notes: payload.config.notes,
      data: payload.data,
      exclusions: payload.exclusions,
      stats: payload.config.stats,
      pointSizing: payload.config.pointSizing
    });
    return { accepted: project(tab.payload), live: project(Components.box.getPayload({ tabId: id })) };
  }, id);
  const source = await open(true);
  await root.locator('#boxGraphType').selectOption('box');
  await root.locator('#boxShowGrid').check();
  const notes = root.locator('.shared-notes');
  if (!(await notes.locator('.shared-notes__editor').isVisible())) await notes.locator(':scope > summary').click();
  await notes.locator('.shared-notes__editor').fill('Presentation source note');
  await notes.locator('.shared-notes__editor').press('Tab');
  await ready();
  const sourceState = await read(source);
  expect(sourceState.live).toMatchObject({ graphType: 'box', showGrid: true, notes: { text: 'Presentation source note', open: true } });
  const target = await open(false);
  await root.locator('#boxGraphType').selectOption('bar');
  await root.locator('#boxShowGrid').uncheck();
  await root.locator('#boxComputeStats').click();
  await expect(root.locator('#boxStatsStatus')).toContainText('Statistics up to date.', { timeout: 35000 });
  await ready();
  const before = await read(target);
  expect(before.live.graphType).toBe('bar');
  expect(before.live.notes.text).not.toBe(sourceState.live.notes.text);
  await activateToolbarSection(page, 'box', 'General');
  await root.getByRole('button', { name: 'Match styles across open graphs' }).click();
  const prompt = page.locator('#styleSyncPrompt');
  await page.locator('#styleSyncSource').selectOption(source);
  await page.locator(`#styleSyncTargets input[value="${target}"]`).check();
  for (const group of await prompt.locator('[data-style-group]:enabled').all()) {
    await group.setChecked(['appearance', 'freeText'].includes(await group.getAttribute('data-style-group')));
  }
  await prompt.locator('[data-style-sync-apply]').click();
  await expect(prompt).toBeHidden();
  await expect(page.locator('#styleSyncStatus')).toContainText('Updated 1 tab');
  await ready();
  const after = await read(target);
  expect(after.live).toMatchObject({ graphType: 'box', showGrid: true, notes: sourceState.live.notes });
  expect(after.accepted).toMatchObject({ graphType: 'box', showGrid: true, notes: sourceState.live.notes });
  await expect(root.locator('#boxGraphType')).toHaveValue('box');
  await expect(notes.locator('.shared-notes__editor')).toHaveText('Presentation source note');
  for (const key of ['data', 'exclusions', 'stats', 'pointSizing']) {
    expect(after.live[key], key).toEqual(before.live[key]);
    expect(after.accepted[key], key).toEqual(before.accepted[key]);
  }
  expect(await read(source)).toEqual(sourceState);
  expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), target)).toBe(true);
  await ready();
  expect(await read(target)).toEqual(before);
  expect(await page.evaluate(id => Shared.undoManager.redo({ tabId: id }), target)).toBe(true);
  await ready();
  expect(await read(target)).toEqual(after);
  const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'box' });
  await ready();
  const reopened = await activeTabId(page);
  expect(await read(reopened)).toEqual(after);
});

test('Match Styles copies a selected style group to a same-type target tab', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });

  await openComponentFromWelcome(page, { type: 'scatter', pageId: 'scatterPage' }, { first: true, loadExample: true });
  const sourceTabId = await activeTabId(page);
  await openComponentFromWelcome(page, { type: 'scatter', pageId: 'scatterPage' }, { first: false, loadExample: true });
  const targetTabId = await activeTabId(page);
  expect(targetTabId).not.toBe(sourceTabId);
  await waitForComponentOwnerReady(page, 'scatter', {
    expectedTabId: targetTabId, requireMountedRoot: true, requireIdle: true
  });
  expect(await page.evaluate(() => {
    const session = Main.session;
    return session.setPanelVisibility(session.getActiveTab(), 'statistics', false);
  })).toBe(true);

  await activateTab(page, sourceTabId, 'scatter', { requireMountedRoot: true });
  await activateToolbarSection(page, 'scatter', 'Format');
  await page.locator('#scatterPage:not([hidden]) [data-plot-point="1"]').last().click();
  const scope = page.locator('.scatter-point-controls select').first();
  await scope.selectOption('global');
  await expect(scope).toHaveValue('global');
  await page.getByRole('button', { name: 'Fill / shape' }).click();
  const picker = page.locator('.shared-color-picker');
  await expect(picker).toBeVisible();
  const hex = picker.locator('.shared-color-picker__hex-input');
  await hex.fill('#e74c3c');
  await hex.press('Enter');
  await page.keyboard.press('Escape');
  await page.waitForFunction(({ id, expected }) => {
    const tab = (window.Main?.session?.workspaceState?.tabs || []).find(item => item?.id === id);
    return String(tab?.payload?.config?.fill || '').toLowerCase() === expected;
  }, { id: sourceTabId, expected: '#e74c3c' });

  await activateToolbarSection(page, 'scatter', 'General');
  const openStyleSync = page.getByRole('button', { name: 'Match styles across open graphs' });
  await openStyleSync.click();
  const prompt = page.locator('#styleSyncPrompt');
  await expect(prompt).toBeVisible();
  await expect(prompt).toHaveAttribute('aria-describedby', 'styleSyncDescription');
  await expect(page.locator('#workspaceMain')).toHaveAttribute('inert', '');
  await expect(page.locator('#styleSyncSource')).toHaveValue(sourceTabId);
  await expect(page.locator('#styleSyncSource')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(prompt).toBeHidden();
  await expect(page.locator('#workspaceMain')).not.toHaveAttribute('inert', '');
  await expect(openStyleSync).toBeFocused();

  await openStyleSync.click();
  await expect(prompt).toBeVisible();
  const target = page.locator(`#styleSyncTargets input[value="${targetTabId}"]`);
  await expect(target).toBeVisible();
  await target.check();
  const apply = page.locator('#styleSyncPrompt [data-style-sync-apply]');
  await expect(apply).toBeInViewport();
  await apply.click();

  await expect(prompt).toBeHidden();
  await expect(page.locator('#styleSyncStatus')).toContainText('Updated 1 tab');
  await page.waitForFunction(({ id, expected }) => {
    const tab = (window.Main?.session?.workspaceState?.tabs || []).find(item => item?.id === id);
    return String(tab?.payload?.config?.fill || '').toLowerCase() === expected;
  }, { id: targetTabId, expected: '#e74c3c' });
  expect(String((await getTabConfig(page, targetTabId))?.fill || '').toLowerCase()).toBe('#e74c3c');
  expect(await page.evaluate(id => {
    const session = Main.session;
    return session.readPanelVisibility(session.workspaceState.tabs.find(tab => tab.id === id));
  }, targetTabId)).toEqual({ graph: true, statistics: false });
  expect(issues.critical).toEqual([]);
});

async function prepareActiveStyleTarget(page) {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'scatter', pageId: 'scatterPage' }, { first: true, loadExample: true });
  const sourceId = await activeTabId(page);
  await activateToolbarSection(page, 'scatter', 'Format');
  await page.locator('#scatterPage:not([hidden]) [data-plot-point="1"]').last().click();
  await page.locator('.scatter-point-controls select').first().selectOption('global');
  await page.getByRole('button', { name: 'Fill / shape' }).click();
  const hex = page.locator('.shared-color-picker__hex-input');
  await hex.fill('#e74c3c');
  await hex.press('Enter');
  await page.keyboard.press('Escape');
  await expect.poll(async () => String((await getTabConfig(page, sourceId))?.fill).toLowerCase()).toBe('#e74c3c');

  await openComponentFromWelcome(page, { type: 'scatter', pageId: 'scatterPage' }, { first: false, loadExample: true });
  const targetId = await activeTabId(page);
  expect(targetId).not.toBe(sourceId);
  await activateToolbarSection(page, 'scatter', 'General');
  await page.getByRole('button', { name: 'Match styles across open graphs' }).click();
  const prompt = page.locator('#styleSyncPrompt');
  await expect(prompt).toBeVisible();
  await page.locator('#styleSyncSource').selectOption(sourceId);
  await page.locator(`#styleSyncTargets input[value="${targetId}"]`).check();
  for (const group of await prompt.locator('[data-style-group]:enabled').all()) {
    await group.setChecked(['appearance', 'layout'].includes(await group.getAttribute('data-style-group')));
  }
  const before = await getTabConfig(page, targetId);
  expect(String(before?.fill).toLowerCase()).not.toBe('#e74c3c');
  return { sourceId, targetId, before, apply: prompt.locator('[data-style-sync-apply]') };
}

test('Match Styles refuses an active-target initialization failure without committing or projecting', async ({ page }) => {
  test.setTimeout(120_000);
  const { targetId, before, apply } = await prepareActiveStyleTarget(page);
  await page.evaluate(() => {
    const config = Main.components.registry.scatter;
    const originalEnsure = config.ensure;
    const originalApply = Main.domControls.applyWorkspacePayload;
    const probe = window.__styleMatchFault = { ensures: 0, projections: 0 };
    config.ensure = () => { probe.ensures++; config.ensure = originalEnsure; return false; };
    Main.domControls.applyWorkspacePayload = function (workspace, payload, options) {
      if (options?.reason === 'style-sync') probe.projections++;
      return originalApply.call(this, workspace, payload, options);
    };
  });
  await apply.click();
  await expect.poll(() => page.evaluate(() => window.__styleMatchFault.ensures)).toBe(1);
  const result = await page.evaluate(() => ({
    ...window.__styleMatchFault,
    status: document.getElementById('styleSyncStatus').textContent
  }));
  expect.soft(result.projections, 'refused initialization must not project style').toBe(0);
  expect.soft((await getTabConfig(page, targetId))?.fill, 'refused initialization must not commit style').toBe(before?.fill);
  expect.soft(result.status).not.toContain('Updated 1 tab');
});

test('Match Styles cannot project an asynchronously initialized target after its owner changes', async ({ page }) => {
  test.setTimeout(120_000);
  const { sourceId, targetId, apply } = await prepareActiveStyleTarget(page);
  await page.evaluate(() => {
    const config = Main.components.registry.scatter;
    const originalEnsure = config.ensure;
    const originalApply = Main.domControls.applyWorkspacePayload;
    const originalLayout = config.applyLayoutState;
    const probe = window.__styleMatchFault = { ensures: 0, stale: [] };
    const pending = new Promise(resolve => { probe.finish = resolve; });
    config.ensure = () => { probe.ensures++; config.ensure = originalEnsure; return pending; };
    Main.domControls.applyWorkspacePayload = function (workspace, payload, options) {
      if (options?.reason === 'style-sync' && options.tabId !== Main.session.workspaceState.activeTabId) {
        probe.stale.push({ step: 'payload', owner: options.tabId, active: Main.session.workspaceState.activeTabId });
      }
      return originalApply.call(this, workspace, payload, options);
    };
    config.applyLayoutState = function (layout, options) {
      if (options?.reason === 'style-sync') {
        probe.stale.push({ step: 'layout', owner: options.tabId || null, active: Main.session.workspaceState.activeTabId });
      }
      return originalLayout.call(this, layout, options);
    };
  });
  await apply.click();
  await expect.poll(() => page.evaluate(() => window.__styleMatchFault.ensures)).toBe(1);
  // Simulate an external owner transition while the deliberately delayed
  // initialization is outstanding. The command itself is invoked via the UI.
  const result = await page.evaluate(async ({ sourceId, targetId }) => {
    const probe = window.__styleMatchFault;
    await Main.tabs.activateTab(sourceId);
    if (Main.session.workspaceState.activeTabId !== sourceId) throw new Error('Fault witness did not switch owners');
    probe.finish(true);
    await Promise.resolve();
    await Promise.resolve();
    return { active: Main.session.workspaceState.activeTabId, sourceId, targetId, stale: probe.stale };
  }, { sourceId, targetId });
  expect(result.active).toBe(sourceId);
  expect(result.stale, 'no late style payload or layout publication into the active sibling').toEqual([]);
});

for (const type of ['heatmap', 'surface']) {
  test(type + ' multi-stop quantitative palettes retain exact colors through owner history and archive', async ({page,browser,baseURL},testInfo) => {
    test.setTimeout(180000);
    const viewport = {width:1440,height:900};
    const component = { type, pageId: type + 'Page', exampleButtonId: type + 'LoadExample' };
    await page.setViewportSize(viewport);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html');
    const ready = p => waitForComponentOwnerReady(p,type,{requireMountedRoot:true,requirePublished:true,requireIdle:true});
    const root = page.locator('#' + type + 'Page:not([hidden])');
    const field = key => root.locator('[data-quantitative-type="' + type + '"]:visible [data-quantitative-field="' + key + '"]');
    const setup = async first => {
      await openComponentFromWelcome(page,component,{first,loadExample:true});
      if(type === 'heatmap') await root.locator('#heatmapView').selectOption('values');
      await ready(page);
    };
    const read = p => p.evaluate(type => {
      const tab = Main.session.getActiveTab();
      const svg = document.querySelector('#' + type + 'Page:not([hidden]) #' + type + 'Svg');
      const style = type === 'heatmap' ? tab.payload.config.colors : tab.payload.config.settings.colorRamp;
      const markSelector = type === 'heatmap' ? '[data-heatmap-value-cell="1"]' : 'g.surface-faces polygon';
      return {
        data:tab.payload.data, stats:tab.payload.stats, style,
        ownerPalette:Components[type].getQuantitativeStyle(tab.id).palette,
        frame:svg.getAttribute('viewBox'),
        stops:Array.from(svg.querySelectorAll('stop[data-quantitative-ramp],rect[data-heatmap-color-scale-step]'),
          node=>node.localName==='rect'
            ? [node.getAttribute('data-heatmap-color-scale-step'),node.getAttribute('fill')]
            : [node.getAttribute('offset'),node.getAttribute('stop-color')]),
        marks:Array.from(svg.querySelectorAll(markSelector),node=>node.outerHTML)
      };
    },type);
    const choose = async name => {
      await root.locator('.color-scheme-picker__button').click();
      await root.getByRole('option',{name,exact:true}).click();
      await ready(page);
    };
    const resizeStops = async count => {
      await field('stopCount').fill(String(count));
      await field('stopCount').press('Tab');
      await ready(page);
    };
    await setup(true);
    await choose('Magma (256 stops)');
    const full = await read(page);
    expect(full.style.palette).toBe('magma-256');
    expect(full.stops).toHaveLength(256);
    expect(full.stops[0][1]).toBe('rgb(0,0,4)');
    expect(full.stops.at(-1)[1]).toBe('rgb(252,253,191)');
    await choose('Plasma');
    await choose('Custom');
    const triple = await read(page);
    expect(triple.style.palette).toHaveLength(3);
    expect(triple.marks.length).toBeGreaterThan(0);
    await resizeStops(6);
    const six = await read(page);
    expect(six.style.palette).toHaveLength(6);
    expect(six.stops).toHaveLength(6);
    expect(six.style.palette[0]).toBe(triple.style.palette[0]);
    expect(six.style.palette.at(-1)).toBe(triple.style.palette.at(-1));
    await field('stopIndex').selectOption('2');
    await field('stopColor').fill('#123456');
    await ready(page);
    const editedSix = await read(page);
    expect(editedSix.style.palette).toEqual(six.style.palette.map((color, i) => i === 2 ? '#123456' : color));
    await resizeStops(256);
    const nearest = await read(page);
    await field('interpolation').selectOption('toward-next');
    await ready(page);
    const before = await read(page);
    expect(before.style.scale).toEqual({ ...nearest.style.scale, interpolation: 'toward-next' });
    expect(before.style.palette).toEqual(nearest.style.palette);
    expect(before.marks).not.toEqual(nearest.marks);
    expect(before.frame).toEqual(nearest.frame);
    expect(before.data).toEqual(nearest.data);
    expect(before.stats).toEqual(nearest.stats);
    expect(before.style.palette).toHaveLength(256);
    expect(before.stops).toHaveLength(256);
    await field('stopIndex').selectOption('127');
    const revisionBeforeColor = await page.evaluate(() => Main.session.getActiveTab().userRevision);
    await field('stopColor').click();
    const picker = page.getByRole('dialog', { name: 'Color picker' });
    const hex = picker.getByRole('textbox', { name: 'Enter a hex color' });
    await hex.fill('#abcdef');
    expect(await page.evaluate(() => Main.session.getActiveTab().userRevision)).toBe(revisionBeforeColor);
    expect(await read(page)).toEqual(before);
    await hex.press('Enter');
    await hex.press('Escape');
    await ready(page);
    const edited = await read(page);
    // The shared overlay emits uppercase hex, while native color inputs
    // emit lowercase hex. Preserve the accepted owner value byte-for-byte.
    expect(edited.style.palette).toEqual(before.style.palette.map((color, i) => i === 127 ? '#ABCDEF' : color));
    expect(await page.evaluate(() => Main.session.getActiveTab().userRevision)).toBe(revisionBeforeColor + 1);
    expect(edited.ownerPalette).toEqual(edited.style.palette);
    expect(edited.stops[127][1]).toBe('rgb(171,205,239)');
    expect(edited.data).toEqual(triple.data);
    expect(edited.stats).toEqual(triple.stats);
    expect(edited.style.scale).toEqual(before.style.scale);
    const first = await activeTabId(page);
    const revision = await page.evaluate(()=>Main.session.getActiveTab().userRevision);
    await resizeStops(257);
    expect(await page.evaluate(()=>Main.session.getActiveTab().userRevision)).toBe(revision);
    expect(await read(page)).toEqual(edited);
    await page.screenshot({path:testInfo.outputPath('palette-256.png')});
    await setup(false);
    const sibling = await read(page);
    for(const [phase,expected] of [['undo',before],['undo',nearest],['redo',before],['redo',edited]]){
      expect(await page.evaluate(({first,phase})=>Shared.undoManager[phase]({tabId:first}),{first,phase})).toBe(true);
      const config = await getTabConfig(page,first);
      expect(type === 'heatmap' ? config.colors : config.settings.colorRamp).toEqual(expected.style);
      expect(await read(page)).toEqual(sibling);
    }
    await activateTab(page,first,type,{requireMountedRoot:true});
    await ready(page);
    expect(await read(page)).toEqual(edited);
    // The formatting panel is transient; reopen it through the ordinary
    // palette menu without changing the already-selected custom palette.
    await choose('Custom');
    await expect(field('interpolation')).toHaveValue('toward-next');
    await page.setViewportSize({ width: 900, height: 900 });
    await ready(page);
    if(!await field('interpolation').isVisible()){
      await root.getByRole('button', {name: 'Scale & range', exact: true}).click();
    }
    await expect(field('interpolation')).toBeVisible();
    await page.screenshot({path:testInfo.outputPath('palette-narrow.png')});
    await page.setViewportSize(viewport);
    await ready(page);
    expect(await read(page)).toEqual(edited);
    for(const [payloadMode,includeRenderCacheInSnapshot] of [['full',true],['lite',true],['adaptive',false]]){
      const archive = await buildWorkspaceArchive(page,{scope:'workspace',snapshotKind:'document-snapshot',payloadMode,includeRenderCacheInSnapshot});
      const context = await browser.newContext({baseURL,viewport});
      try{
        const fresh = await context.newPage();
        await installLocalCdnOverrides(fresh);
        await fresh.goto('/index.html');
        await openWorkspaceArchiveBuffer(fresh,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
        await waitForDocumentOpenComplete(fresh);
        await ready(fresh);
        expect(await read(fresh)).toEqual(edited);
        const freshRoot = fresh.locator('#' + type + 'Page:not([hidden])');
        await freshRoot.locator('.color-scheme-picker__button').click();
        await freshRoot.getByRole('option', {name:'Custom',exact:true}).click();
        await ready(fresh);
        await expect(fresh.locator('[data-quantitative-type="' + type + '"]:visible [data-quantitative-field="interpolation"]')).toHaveValue('toward-next');
        expect(await read(fresh)).toEqual(edited);
        const ids = await fresh.evaluate(type => Main.session.workspaceState.tabs.filter(tab => tab.type === type).map(tab => tab.id), type);
        expect(ids).toHaveLength(2);
        await activateTab(fresh,ids[1],type,{requireMountedRoot:true});
        await ready(fresh);
        expect(await read(fresh)).toEqual(sibling);
      }finally{await context.close();}
    }
  });
}

test('Match Styles replaces a Heatmap palette atomically between historical and versioned colors', async ({page}) => {
  test.setTimeout(120000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
  const component = {type:'heatmap',pageId:'heatmapPage',exampleButtonId:'heatmapLoadExample'};
  const root = page.locator('#heatmapPage:not([hidden])');
  const copy = async (source, target) => {
    const targetConfig=await getTabConfig(page,target);
    await activateToolbarSection(page, 'heatmap', 'General');
    await page.getByRole('button', {name:'Match styles across open graphs'}).click();
    const prompt = page.locator('#styleSyncPrompt');
    await page.locator('#styleSyncSource').selectOption(source);
    await page.locator('#styleSyncTargets input[value="'+target+'"]').check();
    for(const group of await prompt.locator('[data-style-group]:enabled').all()){
      await group.setChecked(await group.getAttribute('data-style-group') === 'appearance');
    }
    await prompt.locator('[data-style-sync-apply]').click();
    await expect(prompt).toBeHidden();
    const {colors,valueScale} = await getTabConfig(page,source);
    await expect.poll(async()=> (await getTabConfig(page,target)).colors).toEqual(colors);
    expect((await getTabConfig(page,target)).valueScale).toEqual(valueScale);
    expect((await getTabConfig(page,target)).view).toEqual(targetConfig.view);
    expect((await getTabConfig(page,target)).useAbsolute).toEqual(targetConfig.useAbsolute);
    await activateTab(page,target,'heatmap',{requireMountedRoot:true});
    await expect.poll(()=>page.evaluate(()=>Components.heatmap.getPayload().config.colors)).toEqual(colors);
  };
  await openComponentFromWelcome(page,component,{first:true,loadExample:true});
  const first = await activeTabId(page);
  await root.locator('#heatmapView').selectOption('values');
  await root.locator('.color-scheme-picker__button').click();
  await root.getByRole('option',{name:'Magma',exact:true}).click();
  await expect(root.locator('.color-scheme-picker__button')).toHaveAccessibleName('Palette: Magma');
  await root.locator('.color-scheme-picker__button').click();
  await root.getByRole('option',{name:'Custom',exact:true}).click();
  await root.locator('[data-quantitative-field="interpolation"]:visible').selectOption('toward-next');
  expect((await getTabConfig(page,first)).colors.scale.interpolation).toBe('toward-next');
  await openComponentFromWelcome(page,component,{loadExample:true});
  const second = await activeTabId(page);
  await root.locator('#heatmapView').selectOption('corr-columns');
  await root.locator('#heatmapAbsValues').check();
  await expect.poll(async()=> (await getTabConfig(page,second)).useAbsolute).toBe(true);
  await copy(first,second);
  await openComponentFromWelcome(page,component,{loadExample:true});
  const third = await activeTabId(page);
  await copy(third,second);
});

test('Heatmap correlation palette edits preserve the authored value-domain policy through reopen',async({page},testInfo)=>{
  test.setTimeout(150000);
  const issues=registerIssueCollectors(page);
  await installLocalCdnOverrides(page);await page.goto('/index.html');
  await openComponentFromWelcome(page,{type:'heatmap',pageId:'heatmapPage'},{first:true,loadExample:true});
  const root=page.locator('#heatmapPage:not([hidden])');
  const ready=()=>waitForComponentOwnerReady(page,'heatmap',{requireMountedRoot:true,requireIdle:true,requirePublished:true});
  const config=()=>page.evaluate(()=>Main.session.getActiveTab().payload.config);
  const field=k=>root.locator(`[data-quantitative-field="${k}"]:visible`);
  const edit=async()=>{if(!await field('stopCount').count())await root.getByRole('button',{name:'Edit colors and scale',exact:true}).click();};
  const set=async(k,v)=>{await field(k).fill(String(v));await field(k).press('Tab');await ready();};
  await root.locator('#heatmapView').selectOption('values');await ready();await edit();
  await set('min',-6);await set('max',8);
  const legacy=await config();
  expect(legacy.colors.version).toBeUndefined();
  expect(legacy.valueScale).toEqual({min:-6,max:8});
  await root.locator('#heatmapView').selectOption('corr-columns');await ready();await edit();
  await expect(field('min')).toHaveCount(0);
  await set('stopCount',7);
  const migrated=await config();
  expect(migrated.colors.palette).toHaveLength(7);
  expect(migrated.colors.scale).toEqual({mode:'signed',min:-6,max:8});
  const verifyValues=async()=>{
    await root.locator('#heatmapView').selectOption('values');await ready();await edit();
    await expect(field('mode')).toHaveValue('signed');
    await expect(field('min')).toHaveValue('-6');await expect(field('max')).toHaveValue('8');
    expect((await config()).colors).toEqual(migrated.colors);
  };
  await verifyValues();
  await root.locator('#heatmapView').selectOption('corr-columns');await ready();
  await root.locator('#heatmapAbsValues').check();await ready();
  expect((await config()).colors).toEqual(migrated.colors);
  await verifyValues();
  await page.screenshot({path:testInfo.outputPath('preserved-value-domain.png')});
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',payloadMode:'full',includeRenderCacheInSnapshot:true});
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{reload:true,componentType:'heatmap'});
  await waitForDocumentOpenComplete(page);await ready();
  await verifyValues();
  expect(await activeTabId(page)).toBeTruthy();
  expect(issues.critical).toEqual([]);
});


for (const type of ['line', 'scatter']) {
  test(type + ' Match Styles transfers coherent regression interval paint', async ({ page }) => {
    test.setTimeout(150000);
    const issues = registerIssueCollectors(page);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    const component = { type, pageId: type + 'Page' };
    const root = page.locator('#' + type + 'Page:not([hidden])');
    const panel = root.locator('[data-xy-regression-overlay-panel]');
    const boundary = panel.getByLabel('Interval boundary geometry', { exact: true });
    const opacity = panel.getByLabel('Boundary transparency', { exact: true });
    const scope = panel.getByLabel('Regression overlay scope', { exact: true });
    const activeSection = root.locator('.workspace-toolbar__section--active');
    const overlayDisclosure = activeSection.locator('[data-ribbon-disclosure="1"][aria-label="Overlay"]');
    const revealOverlayTray = async () => {
      if(!(await overlayDisclosure.count())) return;
      if(await overlayDisclosure.getAttribute('aria-expanded') !== 'true') await overlayDisclosure.click();
      await expect(activeSection.locator('.ribbon-tray[aria-label="Overlay"]:not([hidden])')).toBeVisible();
    };
    const setup = async first => {
      await openComponentFromWelcome(page, component, { first, loadExample: true });
      const id = await activeTabId(page);
      await activateTab(page, id, type, { requireMountedRoot: true });
      const statsTab = root.getByRole('tab', { name: 'Statistics', exact: true });
      if (await statsTab.count()) await statsTab.click();
      await root.locator('#' + type + 'RegressionMode').selectOption('linear');
      await root.locator('#' + type + 'ComputeStats').click();
      await expect(root.locator('#' + type + 'StatsStatus')).toContainText('Statistics up to date.', { timeout: 40000 });
      await root.locator('#' + type + 'RegressionOverlayButton').click();
      await root.locator(type === 'scatter' ? '#scatterShowLine' : '#lineShowTrendLine').check();
      await root.locator(type === 'scatter' ? '#scatterShowCI' : '#lineShowIntervals').check();
      await page.keyboard.press('Escape');
      await waitForComponentOwnerReady(page, type, {
        expectedTabId: id, requireMountedRoot: true, requirePublished: true, requireIdle: true
      });
      await activateToolbarSection(page, type, 'Format');
      await revealOverlayTray();
      await scope.selectOption('confidence');
      await expect(scope).toHaveValue('confidence');
      // Scope changes can regroup controls into the ribbon tray after layout.
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await revealOverlayTray();
      await expect(boundary).toBeVisible();
      return id;
    };
    const read = async id => (await getTabConfig(page, id)).overlayStyles.confidence;
    const source = await setup(true);
    await boundary.selectOption('curves');
    await expect.poll(async () => (await read(source)).boundaryMode).toBe('curves');
    const sourceStyle = await read(source);
    expect(sourceStyle.boundaryTransparency).toBeUndefined();
    expect(sourceStyle.boundaryColor).toBeUndefined();
    const target = await setup(false);
    await boundary.selectOption('perimeter');
    await opacity.fill('25');
    await opacity.press('Tab');
    await panel.getByRole('button', { name: 'Interval fill color', exact: true }).click();
    const fillHex = page.getByLabel('Enter a hex color', { exact: true });
    await fillHex.fill('#225588');
    await fillHex.press('Enter');
    await page.keyboard.press('Escape');
    await panel.getByRole('button', { name: 'Regression overlay style', exact: true }).click();
    const hex = page.getByLabel('Enter a hex color', { exact: true });
    await hex.fill('#AA3311');
    await hex.press('Enter');
    await page.keyboard.press('Escape');
    await panel.getByLabel('Show interval fill', { exact: true }).uncheck();
    await boundary.selectOption('off');
    await expect.poll(async () => (await read(target)).boundaryVisible).toBe(false);
    const before = await read(target), beforeConfig = await getTabConfig(page, target);
    expect(before).toMatchObject({
      boundaryMode: 'perimeter', boundaryTransparency: 25,
      boundaryVisible: false, fillVisible: false
    });
    expect(before.boundaryColor.toLowerCase()).toBe('#aa3311');
    expect(before.color.toLowerCase()).toBe('#225588');
    expect(before.colorIntent).toBe('explicit');
    await activateToolbarSection(page, type, 'General');
    await page.getByRole('button', { name: 'Match styles across open graphs' }).click();
    const prompt = page.locator('#styleSyncPrompt');
    await page.locator('#styleSyncSource').selectOption(source);
    await page.locator('#styleSyncTargets input[value="' + target + '"]').check();
    for (const group of await prompt.locator('[data-style-group]:enabled').all()) {
      await group.setChecked(await group.getAttribute('data-style-group') === 'traceStyles');
    }
    await prompt.locator('[data-style-sync-apply]').click();
    await expect(prompt).toBeHidden();
    await expect(page.locator('#styleSyncStatus')).toContainText('Updated 1 tab');
    await activateTab(page, target, type, { requireMountedRoot: true });
    const actual = await read(target);
    expect(actual.boundaryMode).toBe('curves');
    expect(actual.boundaryVisible).toBe(true);
    expect(actual.boundaryTransparency).toBeUndefined();
    expect(actual.boundaryColor).toBeUndefined();
    expect(actual.fillVisible).not.toBe(false);
    expect(actual).toEqual(sourceStyle);
    expect(await read(source)).toEqual(sourceStyle);
    expect((await getTabConfig(page, target)).regression).toEqual(beforeConfig.regression);
    expect(await page.evaluate(() => Shared.undoManager.undo())).toBe(true);
    await expect.poll(() => read(target)).toEqual(before);
    // Reverse the transfer: explicit dormant paint, including hidden fill
    // and boundary, must survive when copied onto an inherited appearance.
    await activateToolbarSection(page, type, 'General');
    await page.getByRole('button', { name: 'Match styles across open graphs' }).click();
    await page.locator('#styleSyncSource').selectOption(target);
    await page.locator('#styleSyncTargets input[value="' + source + '"]').check();
    for (const group of await prompt.locator('[data-style-group]:enabled').all()) {
      await group.setChecked(await group.getAttribute('data-style-group') === 'traceStyles');
    }
    await prompt.locator('[data-style-sync-apply]').click();
    await expect(prompt).toBeHidden();
    await activateTab(page, source, type, { requireMountedRoot: true });
    await expect.poll(() => read(source)).toEqual(before);
    expect(await read(target)).toEqual(before);
    expect(issues.critical).toEqual([]);
  });
}



test('Box Match Styles independently transfers layout, fonts and graph title', async ({page}) => {
  test.setTimeout(150000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1600,height:1000});
  await page.goto('/index.html');
  const component = {type:'box',pageId:'boxPage'};
  const root = page.locator('#boxPage:not([hidden])');
  const ready = () => waitForComponentOwnerReady(page,'box',{requireMountedRoot:true,requirePublished:true,requireIdle:true,timeout:30000});
  const open = async first => {
    await openComponentFromWelcome(page,component,{first,loadExample:true});
    await ready();
    await root.getByRole('button',{name:'View graph at actual size',exact:true}).click();
    await ready();
    return page.evaluate(()=>({id:Main.session.getActiveTab().id,title:Main.session.getActiveTab().title}));
  };
  const read = id => page.evaluate(id=>{
    const tab=Main.session.workspaceState.tabs.find(item=>item.id===id);
    const project=p=>({font:p.config.fontSize,title:p.config.title,yLabel:p.config.yLabel,
      grid:p.config.showGrid,graphType:p.config.graphType,data:p.data,stats:p.config.stats,exclusions:p.exclusions});
    const sizing=Shared.graphSizing.captureLayoutSizing(tab.layoutState)?.display;
    return {accepted:project(tab.payload),live:project(Components.box.getPayload({tabId:id})),
      frame:[sizing?.widthPx,sizing?.heightPx]};
  },id);
  const liveFrame = () => page.evaluate(()=>{
    const tab=Main.session.getActiveTab();
    const box=Shared.workspaceTabs.getMountedRoot(tab.id,'box').querySelector('.svgbox');
    return {frame:[Number(box.dataset.resizerBaseWidth),Number(box.dataset.resizerBaseHeight)],font:Number(box.dataset.fontBasePt)};
  });
  const copy = async (source,target,group) => {
    await activateToolbarSection(page,'box','General');
    await root.getByRole('button',{name:'Match styles across open graphs'}).click();
    const prompt=page.locator('#styleSyncPrompt');
    await page.locator('#styleSyncSource').selectOption(source);
    await prompt.locator('[data-style-group="'+group+'"]').check();
    for(const input of await prompt.locator('[data-style-group]:enabled').all()){
      await input.setChecked(await input.getAttribute('data-style-group')===group);
    }
    if(group==='titles'){
      for(const input of await prompt.locator('[data-style-title-scope]:enabled').all()){
        await input.setChecked(await input.getAttribute('data-style-title-scope')==='graph');
      }
    }
    await prompt.locator('input[value="'+target+'"]').check();
    await prompt.locator('[data-style-sync-apply]').click();
    await expect(prompt).toBeHidden();
    await expect(page.locator('#styleSyncStatus')).toContainText('Updated 1 tab');
    await ready();
  };
  const source=await open(true);
  await root.locator('[data-publication-style-select]').selectOption('npg_single');
  await root.locator('[data-publication-style-apply]').click();
  await ready();
  const title=root.locator('#boxSvg text[data-font-role="graphTitle"]').first();
  await title.dblclick();
  const editor=page.locator('.inline-edit-input').last();
  await expect(editor).toBeVisible();
  await editor.fill('Match Styles source title');
  await page.mouse.click(3,3);
  await expect(editor).toBeHidden();
  await ready();
  const sourceState=await read(source.id);
  expect(sourceState.live.title).toBe('Match Styles source title');
  expect(Number(sourceState.live.font)).toBe(7);
  expect(sourceState.frame).toEqual([336,300]);
  const target=await open(false);
  const before=await read(target.id);
  const beforeFrame=await liveFrame();
  expect(Number(before.live.font)).not.toBe(7);
  expect(before.frame).not.toEqual(sourceState.frame);
  expect(before.live.title).not.toBe(sourceState.live.title);
  const replay=async direction=>{
    expect(await page.evaluate(({id,direction})=>Shared.undoManager[direction]({tabId:id}),{id:target.id,direction})).toBe(true);
    await ready();
  };
  await copy(source.id,target.id,'layout');
  const layoutOnly={...before,frame:sourceState.frame};
  expect(await read(target.id)).toEqual(layoutOnly);
  expect(await liveFrame()).toEqual({frame:sourceState.frame,font:beforeFrame.font});
  await replay('undo');
  expect(await read(target.id)).toEqual(before);
  expect(await liveFrame()).toEqual(beforeFrame);
  await replay('redo');
  expect(await read(target.id)).toEqual(layoutOnly);
  expect(await liveFrame()).toEqual({frame:sourceState.frame,font:beforeFrame.font});
  await copy(source.id,target.id,'fonts');
  const fonts={...layoutOnly,accepted:{...layoutOnly.accepted,font:sourceState.accepted.font},live:{...layoutOnly.live,font:sourceState.live.font}};
  expect(await read(target.id)).toEqual(fonts);
  expect(await liveFrame()).toEqual({frame:sourceState.frame,font:7});
  await copy(source.id,target.id,'titles');
  const final={...fonts,accepted:{...fonts.accepted,title:sourceState.accepted.title},live:{...fonts.live,title:sourceState.live.title}};
  expect(await read(target.id)).toEqual(final);
  await expect(title).toHaveText(sourceState.live.title);
  expect(await read(source.id)).toEqual(sourceState);
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',snapshotKind:'document-snapshot'});
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'box'});
  await ready();
  const reopened=await activeTabId(page);
  expect(await read(reopened)).toEqual(final);
  expect(await liveFrame()).toEqual({frame:sourceState.frame,font:7});
});



for (const type of ['scatter', 'venn', 'heatmap', 'surface']) {
  test(`${type} Match Styles combines fonts and layout for an inactive target`, async ({page}) => {
    test.setTimeout(150000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1920,height:1080});
    await page.goto('/index.html');
    const component = {type,pageId:type+'Page'};
    const root = page.locator('#'+component.pageId+':not([hidden])');
    const ready = () => waitForComponentOwnerReady(page,type,{requireMountedRoot:true,requirePublished:true,requireIdle:true,timeout:30000});
    const open = async first => {
      await openComponentFromWelcome(page,component,{first,loadExample:true});
      await ready();
      await root.getByRole('button',{name:'View graph at actual size',exact:true}).click();
      await ready();
      return page.evaluate(()=>({id:Main.session.getActiveTab().id,title:Main.session.getActiveTab().title}));
    };
    const read = id => page.evaluate(({type,id})=>{
      const tab=Main.session.workspaceState.tabs.find(item=>item.id===id);
      const p=tab.payload;
      const font=type==='venn'?p.style.fontsize:type==='surface'?p.config.settings.fontSize:p.config.fontSize;
      const sizing=Shared.graphSizing.captureLayoutSizing(tab.layoutState,{strictSnapshot:true}).display;
      return {font,frame:[sizing.widthPx,sizing.heightPx],policy:sizing.proportionalFontResize,
        base:Number(tab.layoutState.svgBox.dataset.fontBasePt),
        data:p.data,stats:p.stats,exclusions:p.exclusions,
        notes:p.notes||p.config?.notes||p.style?.notes||null,
        title:p.config?.title??p.config?.labels?.title??p.style?.title??null};
    },{type,id});
    const live = () => page.evaluate(type=>{
      const tab=Main.session.getActiveTab();
      const p=Components[type].getPayload({tabId:tab.id});
      const box=Shared.workspaceTabs.getMountedRoot(tab.id,type).querySelector('.svgbox');
      const font=type==='venn'?p.style.fontsize:type==='surface'?p.config.settings.fontSize:p.config.fontSize;
      return {font,frame:[Number(box.dataset.resizerBaseWidth),Number(box.dataset.resizerBaseHeight)],
        base:Number(box.dataset.fontBasePt),policy:box.dataset.resizerProportionalFontResize==='true'};
    },type);
    const target=await open(true);
    const targetLive=await live();
    const source=await open(false);
    const before=await read(target.id);
    expect(targetLive).toEqual({font:before.font,frame:before.frame,base:before.base,policy:before.policy});
    await root.locator('[data-publication-style-select]').selectOption('npg_single');
    await root.locator('[data-publication-style-apply]').click();
    await ready();
    const sourceState=await read(source.id);
    expect(Number(sourceState.font)).toBe(7);
    expect(sourceState.base).toBe(7);
    expect(Number(before.font)).not.toBe(7);
    expect(before.frame).not.toEqual(sourceState.frame);
    await activateToolbarSection(page,type,'General');
    await root.getByRole('button',{name:'Match styles across open graphs'}).click();
    const prompt=page.locator('#styleSyncPrompt');
    await page.locator('#styleSyncSource').selectOption(source.id);
    for(const input of await prompt.locator('[data-style-group]:enabled').all()){
      await input.setChecked(['layout','fonts'].includes(await input.getAttribute('data-style-group')));
    }
    await prompt.locator('input[value="'+target.id+'"]').check();
    await prompt.locator('[data-style-sync-apply]').click();
    await expect(prompt).toBeHidden();
    await expect(page.locator('#styleSyncStatus')).toContainText('Updated 1 tab');
    await ready();
    const after={...before,font:sourceState.font,frame:sourceState.frame,base:7};
    expect(await read(target.id)).toEqual(after);
    expect(await read(source.id)).toEqual(sourceState);
    for(const [direction,expected] of [['undo',before],['redo',after]]){
      expect(await page.evaluate(({id,direction})=>Shared.undoManager[direction]({tabId:id}),{id:target.id,direction})).toBe(true);
      expect(await read(target.id)).toEqual(expected);
      expect(await read(source.id)).toEqual(sourceState);
      expect(await activeTabId(page)).toBe(source.id);
    }
    await activateTab(page,target.id,type,{requireMountedRoot:true});
    await ready();
    const projected={font:after.font,frame:after.frame,base:after.base,policy:after.policy};
    expect(await live()).toEqual(projected);
    expect(await read(target.id)).toEqual(after);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',snapshotKind:'document-snapshot'});
    await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:type});
    await ready();
    expect(await live()).toEqual(projected);
    expect(await read(await activeTabId(page))).toEqual(after);
  });
}
