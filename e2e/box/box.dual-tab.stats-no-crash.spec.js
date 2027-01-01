const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { selectReplicateMode, clickExampleButton } = require('../helpers/uiDriver');
const { saveWorkspaceArchive } = require('../helpers/archiveDriver');

async function openBoxTab(page, { first = false } = {}) {
  if (first) {
    await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  } else {
    await page.evaluate(async () => {
      const tabs = window.Main?.tabs;
      if (tabs && typeof tabs.handleAddTabClick === 'function') {
        const maybe = tabs.handleAddTabClick();
        if (maybe && typeof maybe.then === 'function') await maybe;
      }
      if (tabs && typeof tabs.handleGraphSelection === 'function') {
        const maybe = tabs.handleGraphSelection('box', { reason: 'e2e-box-dual-tab-stats' });
        if (maybe && typeof maybe.then === 'function') await maybe;
      }
      const prompt = document.querySelector('#duplicatePrompt:not([hidden])');
      const duplicateEmpty = document.querySelector('#duplicateEmpty');
      if (prompt && duplicateEmpty && !duplicateEmpty.disabled) {
        duplicateEmpty.click();
      }
    });
    const visibleCard = page.locator('#graphSelectionGrid [data-graph-type="box"]').first();
    if (await visibleCard.isVisible().catch(() => false)) {
      await visibleCard.click({ force: true });
    }
    await page.waitForSelector('#boxPage:not([hidden])', { timeout: 20_000 });
  }
  await page.waitForFunction(() => !!window.Components?.box?.getPayload, null, { timeout: 20_000 });
  await clickExampleButton(page, 'box');
  await expect(page.locator('#boxComputeStats')).toBeEnabled({ timeout: 20_000 });
}

async function getWorkspaceTabIds(page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('#workspaceTabsList .workspace-tab[data-tab-id]'))
      .map(tab => String(tab.getAttribute('data-tab-id') || '').trim())
      .filter(id => id && id !== 'welcome')
  );
}

async function activateTabById(page, tabId) {
  const tab = page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${tabId}"]`).first();
  await expect(tab).toBeVisible({ timeout: 20_000 });
  await tab.click({ force: true });
  await waitForComponentOwnerReady(page, 'box', {
    expectedTabId: tabId,
    requireMountedRoot: true,
    requireIdle: true,
    timeout: 20_000
  });
}

async function computeStats(page) {
  await expect(page.locator('#boxComputeStats')).toBeEnabled({ timeout: 20_000 });
  await page.locator('#boxComputeStats').click();
  await expect(page.locator('#boxStatsStatus')).toContainText('Statistics up to date.', { timeout: 35_000 });
}

test('box stats compute does not crash when run across two box tabs', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);

  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible();

  const beforeFirst = new Set(await getWorkspaceTabIds(page));
  await openBoxTab(page, { first: true });
  const firstId = (await getWorkspaceTabIds(page)).find(id => !beforeFirst.has(id));
  expect(firstId).toBeTruthy();
  await computeStats(page);

  const beforeSecond = new Set(await getWorkspaceTabIds(page));
  await openBoxTab(page, { first: false });
  const secondId = (await getWorkspaceTabIds(page)).find(id => !beforeSecond.has(id));
  expect(secondId).toBeTruthy();
  expect(secondId).not.toBe(firstId);
  await computeStats(page);

  await activateTabById(page, firstId);
  await computeStats(page);

  await activateTabById(page, secondId);
  await computeStats(page);

  expect(issues.critical).toEqual([]);
});

// Regression for GTX-001/GTX-082: the matrix reader must use the requested
// owner's source schema, not the table mode or layout of the visible Box.
test('Box raw trace reader follows each owner across group layouts and cold reopen', async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const spec = { type: 'box', pageId: 'boxPage', exampleButtonId: 'boxLoadExample' };
  const activeId = () => page.evaluate(() => Main.session.getActiveTab().id);
  const ready = id => waitForComponentOwnerReady(page, 'box', {
    expectedTabId: id, requirePublished: true, requireIdle: true, requireMountedRoot: true
  });
  const read = ids => page.evaluate(ids => {
    const hooks = Components.box.__testHooks;
    const describe = traces => (traces || []).map(trace => ({
      name: trace.name, col: trace.columnIndex, rawY: trace.rawY, rows: trace.rowIndices,
      group: trace.groupIndex ?? null, condition: trace.replicateIndex ?? null,
      ...(trace.groupIndex == null ? {} : { category: trace.categoryName, slot: trace.categoryIndex })
    }));
    return ids.map(id => {
      const tab = Main.session.workspaceState.tabs.find(tab => tab.id === id);
      const owner = hooks.getSession(id);
      const matrix = hooks.getStatsMatrixForTab(tab, { tabId: id });
      return { mode: tab.payload.config.tableFormat,
        traces: describe(hooks.getStatsTracesFromMatrix(matrix, { tabId: id })),
        drawn: describe(owner?.cache?.statsContext?.traces) };
    });
  }, ids);
  const activate = async id => {
    await page.locator('#workspaceTabsList .workspace-tab[data-tab-id="' + id + '"]').click();
    await ready(id);
  };
  const layout = page.locator('#boxPage:not([hidden]) #boxLayoutMode');
  await openComponentFromWelcome(page, spec, { first: true, loadExample: true });
  const singleId = await activeId();
  await ready(singleId);
  const [single] = await read([singleId]);
  expect(single.mode).toBe('single');
  expect(single.traces).toHaveLength(6);
  expect(single.traces).toEqual(single.drawn);

  await openComponentFromWelcome(page, spec, { first: false });
  await selectReplicateMode(page, 'box', 'grouped');
  await clickExampleButton(page, 'box');
  const groupedId = await activeId();
  expect(groupedId).not.toBe(singleId);
  await ready(groupedId);
  await layout.selectOption('interleaved');
  await ready(groupedId);
  const [inactiveSingle, grouped] = await read([singleId, groupedId]);
  expect(inactiveSingle.traces).toEqual(single.traces);
  expect(grouped.mode).toBe('grouped');
  expect(grouped.traces.map(trace => trace.col)).toEqual([0, 3, 1, 4, 2, 5]);
  expect(grouped.traces).toEqual(grouped.drawn);

  await layout.selectOption('separated');
  await ready(groupedId);
  const [separated] = await read([groupedId]);
  expect(separated.traces.map(trace => trace.col)).toEqual([0, 1, 2, 3, 4, 5]);
  expect(separated.traces).toEqual(separated.drawn);
  const observations = traces => traces.map(({ col, rawY, rows, group, condition }) => ({ col, rawY, rows, group, condition })).sort((a, b) => a.col - b.col);
  expect(observations(separated.traces)).toEqual(observations(grouped.traces));
  await activate(singleId);
  const [activeSingle, inactiveGrouped] = await read([singleId, groupedId]);
  expect(activeSingle.traces).toEqual(single.traces);
  expect(inactiveGrouped.traces).toEqual(separated.traces);

  const archivePath = (await saveWorkspaceArchive(page, testInfo.outputPath('raw-owner-traces.graph'), {
    scope: 'workspace', snapshotKind: 'document-snapshot', compression: 'STORE', reason: 'box-raw-owner-traces'
  })).filePath;
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#workspaceSessionInput').setInputFiles(archivePath);
  await waitForDocumentOpenComplete(page);
  const ids = await page.evaluate(() => Main.session.workspaceState.tabs.filter(tab => tab.type === 'box')
    .map(tab => ({ id: tab.id, mode: tab.payload.config.tableFormat })));
  expect(ids).toHaveLength(2);
  const restoredSingle = ids.find(tab => tab.mode === 'single').id;
  const restoredGrouped = ids.find(tab => tab.mode === 'grouped').id;
  await ready(restoredSingle);
  const reopened = await read([restoredSingle, restoredGrouped]);
  expect(reopened[0].traces).toEqual(single.traces);
  expect(reopened[1].traces).toEqual(separated.traces);
  await activate(restoredGrouped);
  const [finalGrouped] = await read([restoredGrouped]);
  expect(finalGrouped.traces).toEqual(separated.traces);
  // A restored SVG may have no transient calculation context until an actual
  // calculation is requested. If already present it must match exactly.
  console.log('Cold Grouped context trace count:', finalGrouped.drawn.length);
  if(finalGrouped.drawn.length) expect(finalGrouped.drawn).toEqual(separated.traces);
  await computeStats(page);
  const [computed] = await read([restoredGrouped]);
  expect(computed.traces).toEqual(separated.traces);
  expect(computed.drawn).toEqual(separated.traces);
  expect(issues.critical.filter(entry => entry.kind !== 'requestfailed')).toEqual([]);
});

for(const {mode,publication,excludeColumn} of [
  {mode:'single',publication:true,excludeColumn:true},
  {mode:'grouped',publication:false,excludeColumn:true},
  {mode:'grouped',publication:true,excludeColumn:false}
]){
  test(`Box ${mode} transformed/excluded source survives inactive and cold owner reads${publication ? ' with descriptive publication' : ''}`, async ({page},testInfo) => {
    test.setTimeout(150_000);
    const issues = registerIssueCollectors(page);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', {waitUntil:'domcontentloaded'});
    const spec = {type:'box',pageId:'boxPage',exampleButtonId:'boxLoadExample'};
    await openComponentFromWelcome(page,spec,{first:true,loadExample:mode==='single'});
    if(mode==='grouped'){
      await selectReplicateMode(page,'box','grouped');
      await clickExampleButton(page,'box');
    }
    const activeId = () => page.evaluate(()=>Main.session.getActiveTab().id);
    const ready = id => waitForComponentOwnerReady(page,'box',{
      expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true
    });
    const id = await activeId();
    await ready(id);
    const read = tabId => page.evaluate(tabId=>{
      const tab = Main.session.workspaceState.tabs.find(entry=>entry.id===tabId);
      const hooks = Components.box.__testHooks;
      const source = Shared.dataViewPersistence.resolveSavedAnalysisSource(tab.payload);
      const projection = {pinnedRowCount:tab.payload.config.tableFormat==='grouped'?2:1};
      const replay = Shared.hot.projectSavedAnalysisView(tab.payload,tab.uiState?.component?.table,projection);
      const saved = Shared.hot.readSavedOwnerAnalysis(tab,projection);
      const foreign = Shared.hot.readSavedOwnerAnalysis({...tab},projection);
      const describe = matrix => hooks.getStatsTracesFromMatrix(matrix,{tabId}).map(t=>({
        name:t.name,col:t.columnIndex,values:t.rawY,rows:t.rowIndices
      }));
      return {
        active:Main.session.getActiveTab().id===tabId,
        mode:tab.payload.config.tableFormat,selected:source?.selectedViewId,view:source?.viewId,
        exclusions:source?.exclusions,
        traces:describe(hooks.getStatsMatrixForTab(tab,{tabId})),
        replayed:describe(replay?.data), admitted:describe(saved?.data), foreignRejected:foreign===null
      };
    },tabId);
    const readDescriptive = tabId => page.evaluate(tabId=>{
      const tab = Main.session.workspaceState.tabs.find(entry=>entry.id===tabId);
      const owner = Components.box.__testHooks.getSession(tabId);
      return {
        method: tab.payload.config.quartileMethod || 'linear',
        stats: structuredClone(tab.payload.config.stats),
        ownerTable: structuredClone(owner?.state?.results?.tableModel || null)
      };
    },tabId);
    const inferenceOnly = ({tableModel: _table, ...stats}) => stats;
    const raw = await read(id);
    expect(raw.mode).toBe(mode);
    expect(raw.traces).toHaveLength(6);
    expect(raw.traces).toEqual(raw.replayed);
    const toolbar = page.locator('#boxPage:not([hidden]) .workspace-toolbar');
    await toolbar.getByRole('tab',{name:'Data',exact:true}).click();
    await toolbar.getByRole('button', { name: 'Transform', exact: true }).click();
    await toolbar.getByRole('button',{name:'Log10',exact:true}).click();
    await expect.poll(async()=> (await read(id)).selected).not.toBe('raw');
    await ready(id);
    const transformed = await read(id);
    expect(transformed.view).toBe(transformed.selected);
    expect(transformed.traces).not.toEqual(raw.traces);
    expect(transformed.traces.map(t=>t.rows)).toEqual(raw.traces.map(t=>t.rows));
    transformed.traces.forEach((t,i)=>t.values.forEach((v,j)=>expect(v).toBeCloseTo(Math.log10(raw.traces[i].values[j]),12)));
    expect(transformed.replayed).toEqual(transformed.traces);
    const firstBody = mode==='grouped'?2:1;
    await page.evaluate(({id,firstBody,excludeColumn})=>{
      const tab = Main.session.workspaceState.tabs.find(t=>t.id===id);
      const controller = Shared.hot.getOwnedTable(tab).__hotExclusionController;
      controller.markCells([{row:firstBody,col:0}],true);
      controller.markRows([firstBody+1],true);
      if(excludeColumn) controller.markColumns([5],true);
    },{id,firstBody,excludeColumn});
    await expect.poll(async()=>{
      const exclusions = (await read(id)).exclusions;
      return exclusions?.rows?.includes(firstBody+1) && Boolean(exclusions?.cols?.includes(5))===excludeColumn
        && exclusions?.cells?.some(pair=>pair[0]===firstBody&&pair[1]===0);
    }).toBe(true);
    await ready(id);
    const excluded = await read(id);
    const expected = transformed.traces.filter(t=>!excludeColumn||t.col!==5).map(t=>{
      const indices = t.rows.map((row,i)=>row===firstBody+1||(t.col===0&&row===firstBody)?-1:i).filter(i=>i>=0);
      return {...t,values:indices.map(i=>t.values[i]),rows:indices.map(i=>t.rows[i])};
    });
    expect(excluded.traces).toEqual(expected);
    expect(excluded.replayed).toEqual(expected);
    let descriptiveBefore, descriptiveAfter;
    if(publication){
      await computeStats(page);
      await ready(id);
      descriptiveBefore = await readDescriptive(id);
      expect(descriptiveBefore.method).toBe('linear');
      expect(descriptiveBefore.stats.tableModel.sourceSignature).toBeTruthy();
      expect(descriptiveBefore.stats.tableModel.rows.map(row=>row.n)).toEqual(expected.map(trace=>String(trace.values.length)));
      expect(descriptiveBefore.ownerTable).toEqual(descriptiveBefore.stats.tableModel);
    }
    await openComponentFromWelcome(page,spec,{first:false,loadExample:true});
    const siblingId = await activeId();
    expect(siblingId).not.toBe(id);
    await ready(siblingId);
    const sibling = await read(siblingId);
    if(publication){
      await computeStats(page);
      await ready(siblingId);
      const siblingStats = await readDescriptive(siblingId);
      expect(siblingStats.stats.tableModel.sourceSignature).toBeTruthy();
      const update = await page.evaluate(id=>{
        const hooks = Components.box.__testHooks;
        const owner = hooks.getSession(id);
        const tab = Main.session.workspaceState.tabs.find(t=>t.id===id);
        // Exercise the new internal transaction before exposing a quartile UI.
        const foreign = hooks.commitDescriptiveSummary({...owner});
        const stale = hooks.commitDescriptiveSummary(owner,{tabId:id,signature:'stale',version:-1});
        const marked=Main.session.markTabUserModified(tab,'test-pending-scientific-source',{captureCanonical:false});
        const dirty=tab.payloadDirty;
        const beforePending=JSON.stringify(tab.payload.config.stats.tableModel);
        const pending=hooks.commitDescriptiveSummary(owner);
        const pendingUnchanged=JSON.stringify(tab.payload.config.stats.tableModel)===beforePending;
        owner.state.quartileMethod='prism';
        const changed = Main.session.updateTabPayload(tab,draft=>({
          ...draft,config:{...draft.config,quartileMethod:'prism'}
        }),{reason:'test-box-quartile-method',origin:'user'});
        const published = hooks.commitDescriptiveSummary(owner);
        return {foreign,stale,marked,dirty,pending,pendingUnchanged,changed,published};
      },id);
      expect(update).toEqual({foreign:false,stale:false,marked:true,dirty:true,pending:false,pendingUnchanged:true,changed:true,published:true});
      descriptiveAfter = await readDescriptive(id);
      expect(descriptiveAfter.method).toBe('prism');
      expect(descriptiveAfter.stats.tableModel.sourceSignature).not.toBe(descriptiveBefore.stats.tableModel.sourceSignature);
      expect(descriptiveAfter.stats.tableModel.footnotes[0]).toContain('type 6');
      const q1 = values => {
        const sorted = values.slice().sort((a,b)=>a-b);
        const pos = Math.max(0,Math.min(sorted.length-1,(sorted.length+1)*0.25-1));
        const lo = Math.floor(pos),hi = Math.ceil(pos);
        return (sorted[lo]+(sorted[hi]-sorted[lo])*(pos-lo)).toFixed(2);
      };
      expect(descriptiveAfter.stats.tableModel.rows.map(row=>row.q1)).toEqual(expected.map(trace=>q1(trace.values)));
      expect(inferenceOnly(descriptiveAfter.stats)).toEqual(inferenceOnly(descriptiveBefore.stats));
      expect(descriptiveAfter.ownerTable).toEqual(descriptiveAfter.stats.tableModel);
      expect(await readDescriptive(siblingId)).toEqual(siblingStats);
    }
    const inactive = await read(id);
    expect(inactive.active).toBe(false);
    expect(inactive.selected).toBe(excluded.selected);
    expect(inactive.traces).toEqual(expected);
    expect(inactive.replayed).toEqual(expected);
    expect(inactive.admitted).toEqual(expected);
    expect(inactive.foreignRejected).toBe(true);
    expect((await read(siblingId)).traces).toEqual(sibling.traces);
    const archivePath = (await saveWorkspaceArchive(page,testInfo.outputPath('transformed-owner.graph'),{
      scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE',reason:'box-transformed-owner'
    })).filePath;
    await page.reload({waitUntil:'domcontentloaded'});
    await page.locator('#workspaceSessionInput').setInputFiles(archivePath);
    await waitForDocumentOpenComplete(page);
    const ids = await page.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.type==='box')
      .map(t=>({id:t.id,view:t.payload.activeDataViewId||'raw'})));
    expect(ids).toHaveLength(2);
    const restored = ids.find(t=>t.view!=='raw').id;
    const restoredSibling = ids.find(t=>t.view==='raw').id;
    await ready(restoredSibling);
    const cold = await read(restored);
    expect(cold.active).toBe(false);
    expect(cold.selected).toBe(excluded.selected);
    expect(cold.traces).toEqual(expected);
    expect(cold.replayed).toEqual(expected);
    expect(cold.admitted).toEqual(expected);
    expect(cold.foreignRejected).toBe(true);
    if(publication){
      const reopenedDescriptive = await readDescriptive(restored);
      expect(reopenedDescriptive.method).toBe('prism');
      expect(reopenedDescriptive.stats.tableModel).toEqual(descriptiveAfter.stats.tableModel);
      expect(inferenceOnly(reopenedDescriptive.stats)).toEqual(inferenceOnly(descriptiveAfter.stats));
    }
    await activateTabById(page,restored);
    await ready(restored);
    if(publication){
      await expect(page.locator('#boxPage:not([hidden]) #statsTable')).toContainText('type 6');
      expect((await readDescriptive(restored)).ownerTable).toEqual(descriptiveAfter.stats.tableModel);
    }
    expect((await read(restored)).traces).toEqual(expected);
    expect((await read(restoredSibling)).traces).toEqual(sibling.traces);
    if(publication){
      // A stale or unsigned report must not acquire current provenance by
      // simply surviving hydration. Keep the original archive untouched.
      const fs=require('fs');
      const JSZip=require('jszip');
      const original=fs.readFileSync(archivePath);
      for(const variant of ['mismatched','unsigned']){
        const zip=await JSZip.loadAsync(original);
        const manifest=JSON.parse(await zip.file('manifest.json').async('string'));
        let changed=0;
        for(const entry of manifest.tabs){
          const payload=JSON.parse(await zip.file(entry.files.payload).async('string'));
          if(!payload.activeDataViewId||payload.activeDataViewId==='raw')continue;
          for(const file of [entry.files.payload,entry.files.config]){
            const data=JSON.parse(await zip.file(file).async('string'));
            const model=data.config.stats.tableModel;
            expect(model.sourceSignature).toBeTruthy();
            if(variant==='unsigned')delete model.sourceSignature;
            else model.sourceSignature='diagnostic-invalid-source';
            model.rows[0].q1='98765.43';
            zip.file(file,JSON.stringify(data));
          }
          changed++;
        }
        expect(changed).toBe(1);
        const copy=testInfo.outputPath(variant+'-descriptive-cache.graph');
        fs.writeFileSync(copy,await zip.generateAsync({type:'nodebuffer'}));
        await page.reload({waitUntil:'domcontentloaded'});
        await page.locator('#workspaceSessionInput').setInputFiles(copy);
        await waitForDocumentOpenComplete(page);
        const target=await page.evaluate(()=>Main.session.workspaceState.tabs.find(t=>t.type==='box'&&t.payload.activeDataViewId&&t.payload.activeDataViewId!=='raw').id);
        await activateTabById(page,target);
        await ready(target);
        const rebuilt=await readDescriptive(target);
        expect(rebuilt.stats.tableModel).toEqual(descriptiveAfter.stats.tableModel);
        expect(rebuilt.ownerTable).toEqual(descriptiveAfter.stats.tableModel);
        expect(inferenceOnly(rebuilt.stats)).toEqual(inferenceOnly(descriptiveAfter.stats));
        expect((await read(target)).traces).toEqual(expected);
        await expect(page.locator('#boxPage:not([hidden]) #statsTable')).not.toContainText('98765.43');
        await expect(page.locator('#boxPage:not([hidden]) #statsTable')).toContainText('type 6');
      }
      expect(fs.readFileSync(archivePath).equals(original)).toBe(true);
    }
    expect(issues.critical.filter(entry=>entry.kind!=='requestfailed')).toEqual([]);
  });
}

for(const mode of ['single','grouped']){
  test('Box '+mode+' ordinary quartile method changes rendered quartiles and owned reports',async({page},testInfo)=>{
    test.setTimeout(150000);
    const issues=registerIssueCollectors(page);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    const spec={type:'box',pageId:'boxPage',exampleButtonId:'boxLoadExample'};
    await openComponentFromWelcome(page,spec,{first:true,loadExample:mode==='single'});
    if(mode==='grouped'){
      await selectReplicateMode(page,'box','grouped');
      await clickExampleButton(page,'box');
    }
    const activeId=()=>page.evaluate(()=>Main.session.getActiveTab().id);
    const ready=id=>waitForComponentOwnerReady(page,'box',{
      expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true
    });
    const id=await activeId();
    await ready(id);
    const root=page.locator('#boxPage:not([hidden])');
    const select=root.locator('#boxQuartileMethod');
    const captureControl=async width=>{
      await select.scrollIntoViewIfNeeded();
      await expect(select).toBeInViewport({ratio:0.99});
      await expect(select).toBeEnabled();
      // A CSS-visible control can still be behind a sticky panel or outside
      // the actual interactive viewport. Verify the real pointer hit target.
      expect(await select.evaluate(node=>{
        const r=node.getBoundingClientRect();
        return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===node;
      })).toBe(true);
      await page.screenshot({path:testInfo.outputPath('quartile-'+width+'-viewport.png')});
      await root.locator('fieldset[data-graph-selection-fieldset="1"]').screenshot({
        path:testInfo.outputPath('quartile-'+width+'-controls.png')
      });
    };
    const keyboardMethod=async key=>{
      await select.scrollIntoViewIfNeeded();
      await select.click();
      await select.press('Escape');
      await expect(select).toBeFocused();
      await select.press(key);
      await select.press('Enter');
    };
    const read=tabId=>page.evaluate(tabId=>{
      const tab=Main.session.workspaceState.tabs.find(t=>t.id===tabId);
      const owner=Components.box.__testHooks.getSession(tabId);
      const {tableModel,...inference}=tab.payload.config.stats;
      const traces=Components.box.__testHooks.getStatsTracesFromMatrix(
        Components.box.__testHooks.getStatsMatrixForTab(tab,{tabId}),{tabId});
      return {method:tab.payload.config.quartileMethod||'linear',ownerMethod:owner?.state.quartileMethod,
        table:tableModel,ownerTable:owner?.state.results?.tableModel,inference,
        values:traces.map(t=>t.rawY)};
    },tabId);
    const body=()=>root.locator('#boxPlot svg:not([data-box-pending-render="1"]):not([aria-hidden="true"]) [data-box-shape="body"]').evaluateAll(nodes=>
      nodes.map(n=>[n.getAttribute('x'),n.getAttribute('y'),n.getAttribute('width'),n.getAttribute('height'),n.getAttribute('d')]));
    await root.locator('#boxGraphType').selectOption('box');
    await ready(id);
    await expect(select).toBeVisible();
    await expect(select).toHaveValue('linear');
    const initial=await read(id);
    await select.selectOption('prism');
    await ready(id);
    expect((await read(id)).method).toBe('prism');
    expect((await read(id)).table).toEqual(initial.table);
    await select.selectOption('linear');
    await ready(id);
    await computeStats(page);
    await ready(id);
    const before=await read(id);
    const beforeBody=await body();
    expect(beforeBody.length).toBeGreaterThan(0);
    expect(before.table.sourceSignature).toBeTruthy();
    await keyboardMethod('End');
    await expect(select).toHaveValue('prism');
    await ready(id);
    const after=await read(id);
    expect(after.method).toBe('prism');
    expect(after.ownerMethod).toBe('prism');
    expect(after.inference).toEqual(before.inference);
    expect(after.ownerTable).toEqual(after.table);
    expect(after.table.sourceSignature).not.toBe(before.table.sourceSignature);
    const q1=values=>{
      const s=values.slice().sort((a,b)=>a-b);
      const p=Math.max(0,Math.min(s.length-1,(s.length+1)*.25-1));
      const lo=Math.floor(p),hi=Math.ceil(p);
      return (s[lo]+(s[hi]-s[lo])*(p-lo)).toFixed(2);
    };
    expect(after.table.rows.map(row=>row.q1)).toEqual(after.values.map(q1));
    expect(await body()).not.toEqual(beforeBody);
    const afterBody=await body();
    await expect(root.locator('#statsTable')).toContainText('type 6');
    await captureControl('desktop');
    await openComponentFromWelcome(page,spec,{first:false,loadExample:true});
    const sibling=await activeId();
    await ready(sibling);
    const siblingBefore=await read(sibling);
    await expect(select).toHaveValue('linear');
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);
    expect((await read(id)).table).toEqual(before.table);
    expect((await read(id)).inference).toEqual(before.inference);
    expect(await read(sibling)).toEqual(siblingBefore);
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),id)).toBe(true);
    expect(await read(id)).toEqual(after);
    expect(await read(sibling)).toEqual(siblingBefore);
    await activateTabById(page,id);
    await ready(id);
    await expect(select).toHaveValue('prism');
    expect(await body()).toEqual(afterBody);
    const archive=(await saveWorkspaceArchive(page,testInfo.outputPath('quartile.graph'),{
      scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE',reason:'box-quartile-method'
    })).filePath;
    await page.reload({waitUntil:'domcontentloaded'});
    await page.locator('#workspaceSessionInput').setInputFiles(archive);
    await waitForDocumentOpenComplete(page);
    let reopened=await page.evaluate(()=>Main.session.workspaceState.tabs.find(t=>t.type==='box'&&t.payload.config.quartileMethod==='prism').id);
    await activateTabById(page,reopened);
    await ready(reopened);
    await expect(select).toHaveValue('prism');
    expect(await read(reopened)).toEqual(after);
    expect(await body()).toEqual(afterBody);
    // Remove only the edited owner's optional render artifacts from an archive
    // copy. The scientific payload, settings, inference and sibling stay intact.
    const fs = require('node:fs');
    const zip = await require('jszip').loadAsync(fs.readFileSync(archive));
    const manifest = JSON.parse(await zip.file('manifest.json').async('string'));
    let stripped = 0;
    for(const entry of manifest.tabs){
      const payload = JSON.parse(await zip.file(entry.files.payload).async('string'));
      if(payload.config?.quartileMethod !== 'prism') continue;
      expect(entry.files.renderCache).toBeTruthy();
      expect(zip.file(entry.files.renderCache)).toBeTruthy();
      for(const field of ['preview','renderCache']){
        if(entry.files[field]) zip.remove(entry.files[field]);
        entry.files[field] = null;
      }
      stripped++;
    }
    expect(stripped).toBe(1);
    zip.file('manifest.json',JSON.stringify(manifest));
    const uncached = testInfo.outputPath('quartile-without-render-cache.graph');
    fs.writeFileSync(uncached,await zip.generateAsync({type:'nodebuffer'}));
    await page.reload({waitUntil:'domcontentloaded'});
    await page.locator('#workspaceSessionInput').setInputFiles(uncached);
    await waitForDocumentOpenComplete(page);
    const uncachedId = await page.evaluate(()=>Main.session.workspaceState.tabs.find(t=>t.type==='box'&&t.payload.config.quartileMethod==='prism').id);
    reopened=uncachedId;
    await activateTabById(page,uncachedId);
    await ready(uncachedId);
    await expect(select).toHaveValue('prism');
    expect(await read(uncachedId)).toEqual(after);
    expect(await body()).toEqual(afterBody);
    await page.setViewportSize({width:1000,height:800});
    await ready(reopened);
    await keyboardMethod('Home');
    await expect(select).toHaveValue('linear');
    await ready(reopened);
    expect((await read(reopened)).table).toEqual(before.table);
    await keyboardMethod('End');
    await expect(select).toHaveValue('prism');
    await ready(reopened);
    expect(await read(reopened)).toEqual(after);
    await captureControl('narrow');
    expect(issues.critical.filter(entry=>entry.kind!=='requestfailed')).toEqual([]);
  });
}

for(const [file,graphIds] of [
  ['Column.prism',['25ED9AFB-8BC0-4803-BF60-25D6EFE2E3B0','4A5DF804-976C-43A6-BC15-F729BD3BF5E2']],
  ['Grouped.prism',['3BF453B9-9A51-4818-965A-77608A7C8C9B','33D83250-A94C-4EFF-9A8A-68ABF336C45A','A7026BFD-97A5-428D-8DE8-019EDC6BE5FB','08A626F4-624B-432F-AA53-A80532865F80']]
]){
  test('native '+file+' Box quartile convention projects into ordinary owner controls',async({page},testInfo)=>{
    const {externalFixtureUnavailable}=require('../helpers/privateWitness');
    const key='GRAPHITIX_PRISM_QUARTILE_CORPUS_DIR';
    test.skip(externalFixtureUnavailable(key), '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Requires private native quartile corpus');
    const fs=require('node:fs'),path=require('node:path');
    const fixture=path.join(process.env[key],file);
    const original=fs.readFileSync(fixture);
    test.setTimeout(180000);
    const issues=registerIssueCollectors(page);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    const owners=()=>page.evaluate(ids=>Main.session.workspaceState.tabs
      .filter(t=>t.type==='box'&&ids.includes(t.prismBinding?.graphId))
      .map(t=>({id:t.id,graphId:t.prismBinding.graphId,method:t.payload.config.quartileMethod})),graphIds);
    await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
    await expect.poll(async()=> (await owners()).length,{timeout:90000}).toBe(graphIds.length);
    await page.waitForFunction(()=>Main.session.workspaceState.prismImportOperation?.active!==true);
    await waitForDocumentOpenComplete(page);
    const verify=async()=>{
      const imported=await owners();
      expect(imported.map(t=>t.graphId).sort()).toEqual(graphIds.slice().sort());
      for(const {id,graphId,method} of imported){
        expect(method).toBe('prism');
        await activateTabById(page,id);
        await waitForComponentOwnerReady(page,'box',{expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
        const control=page.locator('#boxPage:not([hidden]) #boxQuartileMethod');
        await expect(control).toBeVisible();
        await expect(control).toBeEnabled();
        await expect(control).toHaveValue('prism');
        expect(await page.evaluate(id=>Components.box.__testHooks.getSession(id).state.quartileMethod,id)).toBe('prism');
        await expect.poll(()=>page.locator('#boxPage:not([hidden]) #boxPlot [data-box-shape="body"]').count()).toBeGreaterThan(0);
        console.log('native quartile control',graphId,method);
      }
    };
    await verify();
    const archive=(await saveWorkspaceArchive(page,testInfo.outputPath('native-quartile.graph'),{
      scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE',reason:'native-quartile-control'
    })).filePath;
    await page.reload({waitUntil:'domcontentloaded'});
    await page.locator('#workspaceSessionInput').setInputFiles(archive);
    await waitForDocumentOpenComplete(page);
    await verify();
    expect(fs.readFileSync(fixture).equals(original)).toBe(true);
    expect(issues.critical.filter(entry=>entry.kind!=='requestfailed')).toEqual([]);
  });
}
