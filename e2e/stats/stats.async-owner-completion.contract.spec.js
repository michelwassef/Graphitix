const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, clickExpectedExampleButton } = require('../helpers/workspaceDriver');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { activateTab: activateTabWithUi } = require('../helpers/uiDriver');
const { legendLayoutControls, markerPolicyControl } = require('../helpers/graphPresentationToolbar');

async function activeTabId(page) {
  return page.evaluate(() => window.Main?.session?.workspaceState?.activeTabId || null);
}

async function openSiblingTab(page, type, pageId, exampleButtonId) {
  await page.evaluate(async componentType => {
    const tabs = window.Main?.tabs;
    await Promise.resolve(tabs?.handleAddTabClick?.());
    await Promise.resolve(tabs?.handleGraphSelection?.(componentType, { reason: 'e2e-stats-async-owner-sibling' }));
    const prompt = document.querySelector('#duplicatePrompt:not([hidden])');
    const empty = document.querySelector('#duplicateEmpty');
    if (prompt && empty && !empty.disabled) empty.click();
  }, type);
  await expect(page.locator(`#${pageId}:not([hidden])`)).toBeVisible({ timeout: 30_000 });
  await clickExpectedExampleButton(page, exampleButtonId);
  await waitForComponentOwnerReady(page, type, { requireMountedRoot: true });
  return activeTabId(page);
}

async function activateTab(page, tabId, type) {
  await activateTabWithUi(page, tabId, type, { requireMountedRoot: true });
}

async function installDelayedStatsWorker(page, action, key) {
  await page.evaluate(({ workerAction, storageKey }) => {
    const workers = window.Shared?.Workers;
    if (!workers || typeof workers.runTask !== 'function') throw new Error('Shared.Workers.runTask unavailable');
    if (!window.__statsOwnerWorkerDelays) window.__statsOwnerWorkerDelays = {};
    const registry = window.__statsOwnerWorkerDelays;
    if (!registry.__originalRunTask) registry.__originalRunTask = workers.runTask.bind(workers);
    registry[storageKey] = { intercepted: false, released: false, settled: false, release: null };
    workers.runTask = function delayedOwnerStatsWorker(task) {
      const record = registry[storageKey];
      if (task?.action === workerAction && record && !record.intercepted) {
        record.intercepted = true;
        return new Promise((resolve, reject) => {
          record.release = () => {
            if (record.released) return;
            record.released = true;
            registry.__originalRunTask(task).then(resolve, reject).finally(()=>{record.settled=true;});
          };
        });
      }
      return registry.__originalRunTask(task);
    };
  }, { workerAction: action, storageKey: key });
}

async function waitForWorkerIntercept(page, key) {
  await page.waitForFunction(storageKey => window.__statsOwnerWorkerDelays?.[storageKey]?.intercepted === true, key, { timeout: 30_000 });
}

async function releaseWorker(page, key) {
  await page.evaluate(storageKey => {
    const release = window.__statsOwnerWorkerDelays?.[storageKey]?.release;
    if (typeof release !== 'function') throw new Error(`Delayed stats worker ${storageKey} has no release function`);
    release();
  }, key);
}

async function getTabStatsPayload(page, tabId) {
  return page.evaluate(id => {
    const tab = (window.Main?.session?.workspaceState?.tabs || []).find(item => item?.id === id) || null;
    return tab?.payload?.config?.stats || null;
  }, tabId);
}

for(const type of ['scatter','box']){
  test(`${type} rejects obsolete worker publication after admitted decision-level edit`,async({page})=>{
    test.setTimeout(180000);
    const issues=registerIssueCollectors(page);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    await openComponentFromWelcome(page,{type,pageId:`${type}Page`},{first:true});
    const tabId=await activeTabId(page);
    await page.evaluate(type=>{
      const component=Components[type];
      const state=type==='box'?component.__getState():null;
      const hot=type==='box'?(state.ensureHotForActiveTab?.()||state.hot):component.__ensureHotForActiveTab();
      if(!hot) throw new Error('Owner table unavailable');
      const rows=type==='box'?[['Control','Treatment']]:[['Label','X title','Y title','Z title']];
      const count=type==='box'?5200:2200;
      for(let index=0;index<count;index++){
        rows.push(type==='box'?[index%19,50+index%23]:[`P${index}`,index+1,(index+1)*1.75+index%11,'']);
      }
      hot.loadData(rows,{source:'e2e-obsolete-worker-decision-data',recordUndo:false});
      component.draw?.({reason:'e2e-obsolete-worker-decision-data'});
    },type);
    const ready=()=>waitForComponentOwnerReady(page,type,{requireMountedRoot:true,requirePublished:true,requireIdle:true});
    await ready();
    const button=page.locator(`#${type}ComputeStats`);
    await expect(button).toBeEnabled({timeout:45000});
    if(type==='box'){
      const conditions=page.locator('.stats-conditions-checkboxes input[type="checkbox"]');
      for(let index=0;index<await conditions.count();index++) await conditions.nth(index).setChecked(index<2);
      await ready();
    }
    const key=`${type}-obsolete-decision`;
    await installDelayedStatsWorker(page,`${type}-stats`,key);
    await button.click();
    await waitForWorkerIntercept(page,key);
    const alpha=page.locator(`#${type}Page:not([hidden]) [data-stats-inference-key="alpha"]`);
    await alpha.fill('0.01');
    await alpha.press('Tab');
    await expect.poll(()=>page.evaluate(()=>Main.session.getActiveTab().payload.meta?.statsInference?.alpha)).toBe(.01);
    // The superseded worker is deliberately still held. A new calculation
    // must use the newly admitted owner context, independently of its result.
    await expect(button).toBeEnabled({timeout:45000});
    await button.click();
    await expect(page.locator(`#${type}StatsStatus`)).toContainText('Statistics up to date',{timeout:60000});
    const read=()=>page.evaluate(id=>{
      const tab=Main.session.workspaceState.tabs.find(item=>item.id===id);
      return {stats:tab.payload.config.stats,views:tab.payload.dataViews,inference:tab.payload.meta.statsInference,
        revision:tab.userRevision,history:Shared.undoManager.getTabHistoryInfo(id)};
    },tabId);
    const calculated=await read();
    expect(calculated.inference.alpha).toBe(.01);
    expect(type==='scatter'?calculated.stats.precomputedStats:calculated.stats.resultsModel).toBeTruthy();
    await releaseWorker(page,key);
    await page.waitForFunction(key=>window.__statsOwnerWorkerDelays[key].settled,key,{timeout:60000});
    await ready();
    expect(await read()).toEqual(calculated);
    await expect(alpha).toHaveValue('0.01');
    expect(issues.critical).toEqual([]);
  });
}

test('Scatter worker completion patches its inactive owner and not the active sibling', async ({ page }) => {
  test.setTimeout(180_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'scatter', pageId: 'scatterPage' }, { first: true });
  const tabA = await activeTabId(page);

  await page.evaluate(() => {
    const scatter = window.Components?.scatter;
    const hot = scatter?.__ensureHotForActiveTab?.();
    if (!scatter || !hot || typeof hot.loadData !== 'function') throw new Error('Scatter table unavailable');
    const rows = [['Label', 'X title', 'Y title', 'Z title']];
    for (let index = 1; index <= 2_200; index += 1) {
      rows.push([`P${index}`, index, (index * 1.75) + (index % 11), '']);
    }
    hot.loadData(rows);
    scatter.draw?.({ reason: 'e2e-scatter-stats-worker-owner-data' });
  });
  await page.waitForFunction(() => {
    const root = document.querySelector('#scatterPage:not([hidden])');
    return !!root?.querySelector('#scatterComputeStats:not([disabled])');
  }, null, { timeout: 45_000 });
  const prediction=page.locator('#scatterPredictionControls');
  await prediction.locator('summary').click();
  await prediction.getByRole('checkbox',{name:'Enable predictions and interpolation'}).check();
  await prediction.getByLabel('Additional targets (one per line or tab-separated)').fill('500');
  await prediction.getByRole('button',{name:'Add targets'}).click();
  await waitForComponentOwnerReady(page,'scatter',{requireIdle:true,requirePublished:true});
  await installDelayedStatsWorker(page, 'scatter-stats', 'scatter-owner-A');
  await page.locator('#scatterComputeStats').click();
  await waitForWorkerIntercept(page, 'scatter-owner-A');

  // An equivalent draw must not replace the exact context owned by the worker.
  // Wait for the draw only, not the snapshot barrier (which awaits this worker).
  const previousCycle = await page.evaluate(id => {
    const scatter = Components.scatter;
    const owner = scatter.__testHooks.getSession(id);
    window.__scatterInFlightStatsContext = owner.cache.statsRuntime.context;
    const cycle = owner.timers.drawRuntime.cycleId;
    scatter.draw({ tabId: id, force: true, reason: 'manual-equivalent-stats-owner-redraw', renderImpact: 'analysis' });
    return cycle;
  }, tabA);
  await page.waitForFunction(({ id, cycle }) => {
    const runtime = Components.scatter.__testHooks.getSession(id).timers.drawRuntime;
    return runtime.cycleId > cycle && !runtime.inProgress && !runtime.scheduled;
  }, { id: tabA, cycle: previousCycle }, { timeout: 15_000 });
  expect(await page.evaluate(id => {
    const runtime = Components.scatter.__testHooks.getSession(id).cache.statsRuntime;
    return runtime.computationPending && runtime.context === window.__scatterInFlightStatsContext;
  }, tabA)).toBe(true);

  const tabB = await openSiblingTab(page, 'scatter', 'scatterPage', 'scatterLoadExample');
  expect(tabB).not.toBe(tabA);
  await page.locator('#scatterRegressionMode').selectOption('exponential');
  await page.locator('#scatterComputeStats').click();
  await page.waitForFunction(id => {
    const tab = (window.Main?.session?.workspaceState?.tabs || []).find(item => item?.id === id);
    return !!tab?.payload?.config?.stats?.precomputedStats;
  }, tabB, { timeout: 45_000 });
  const readEndpoint=id=>page.evaluate(id=>{
    const tab=Main.session.workspaceState.tabs.find(entry=>entry.id===id);
    const owner=Components.scatter.__testHooks.getSession(id);
    const stats=tab.payload.config.stats;
    const graph=owner.managers.dataViews.serialize({includeData:true});
    return {stats,graph,canonicalGraph:tab.payload.dataViews,policy:tab.uiState.statisticsCalculation,
      cache:owner.cache.xyFit?.stats(),pending:owner.cache.statsRuntime.computationPending};
  },id);
  const bBefore = await readEndpoint(tabB);

  await releaseWorker(page, 'scatter-owner-A');
  await page.waitForFunction(id => {
    const tab = (window.Main?.session?.workspaceState?.tabs || []).find(item => item?.id === id);
    const stats = tab?.payload?.config?.stats;
    return !!stats?.precomputedStats && Number(stats?.lastRunVersion) > 0;
  }, tabA, { timeout: 60_000 });
  expect(await readEndpoint(tabB)).toEqual(bBefore);
  expect(await activeTabId(page)).toBe(tabB);
  const accepted=await readEndpoint(tabA);
  expect(accepted.pending).toBe(false);
  expect(accepted.stats.ordinaryFitArchive?.fitContextSignature).toBe(accepted.stats.contextSignature);
  expect(accepted.stats.resultsModel.children.length).toBeGreaterThan(0);
  expect(accepted.stats.reportModel.kind).toBe('stats-report');
  expect(accepted.policy).toMatchObject({hasCalculated:true,pendingData:false,confirmationRequired:false});
  expect(accepted.canonicalGraph).toEqual(accepted.graph);
  const outputs=accepted.graph.views.filter(view=>view.computationKey);
  expect(outputs.map(view=>view.computationKey).sort()).toEqual(['scatter:predictions','scatter:residual-qq','scatter:residuals']);
  expect(outputs.every(view=>!view.sourceDataStale&&view.sourceDatasetRevision===accepted.graph.views[0].revision)).toBe(true);
  expect(outputs.find(view=>view.computationKey==='scatter:predictions').summary.report.outcomes[0].status).toBe('ok');
  expect(accepted.cache.size).toBeGreaterThan(0);

  await activateTab(page, tabA, 'scatter');
  await expect(page.locator('#scatterStatsResults')).toContainText(/correlation|regression|R²|p-value/i, { timeout: 45_000 });
  const ownerState = await page.evaluate(id => {
    const session = window.Components?.scatter?.__testHooks?.getSession?.(id) || null;
    return {
      tabId: session?.tabId || null,
      hasComputed: !!session?.state?.stats?.precomputedStats,
      ownerRef: session?.refs?.root?.contains?.(session?.refs?.statsResults) === true
    };
  }, tabA);
  expect(ownerState).toMatchObject({ tabId: tabA, hasComputed: true, ownerRef: true });
  expect(issues.critical).toEqual([]);
});
test('Independent held Scatter workers retain owner authority when one owner is discarded', async ({page})=>{
  test.setTimeout(180000);
  const issues=registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  await openComponentFromWelcome(page,{type:'scatter',pageId:'scatterPage'},{first:true});
  const ready=()=>waitForComponentOwnerReady(page,'scatter',{requireMountedRoot:true,requireIdle:true,requirePublished:true});
  const startFit=async(key,slope,intercept)=>{
    await ready();
    const id=await activeTabId(page);
    await page.evaluate(({slope,intercept})=>{
      Shared.hot.getOwnedTable(Main.session.getActiveTab()).loadData([
        ['Label','X','Y','Z'],...Array.from({length:2200},(_,i)=>[
          'P'+i,i+1,slope*(i+1)+intercept,''])
      ]);
    },{slope,intercept});
    await ready();
    await page.locator('#scatterRegressionMode').selectOption('linear');
    const prediction=page.locator('#scatterPredictionControls');
    if(await prediction.locator('details').getAttribute('open')===null)
      await prediction.locator('summary').click();
    await prediction.getByRole('checkbox',{name:'Enable predictions and interpolation'}).check();
    await prediction.getByLabel('Additional targets (one per line or tab-separated)').fill('10');
    await prediction.getByRole('button',{name:'Add targets'}).click();
    await ready();
    await installDelayedStatsWorker(page,'scatter-stats',key);
    await page.locator('#scatterComputeStats').click();
    await waitForWorkerIntercept(page,key);
    return id;
  };
  const tabA=await startFit('retired-owner-a',2,1);
  await openSiblingTab(page,'scatter','scatterPage','scatterLoadExample');
  const tabB=await startFit('surviving-owner-b',3,7);
  expect(tabB).not.toBe(tabA);
  const bothPending=await page.evaluate(({tabA,tabB})=>{
    const a=Main.session.workspaceState.tabs.find(tab=>tab.id===tabA);
    const b=Main.session.workspaceState.tabs.find(tab=>tab.id===tabB);
    window.__retiredStatsOwner=a;
    window.__retiredStatsReceipt=Main.session.captureDerivedPublicationOwner(a,{scope:'xy-fit'});
    return [a,b].map(tab=>({
      pending:Components.scatter.__testHooks.getSession(tab.id).cache.statsRuntime.computationPending,
      valid:Main.session.isDerivedPublicationCurrent(Main.session.captureDerivedPublicationOwner(tab,{scope:'xy-fit'})),
      hasFit:!!tab.payload.config.stats.precomputedStats
    }));
  },{tabA,tabB});
  expect(bothPending).toEqual([
    {pending:true,valid:true,hasFit:false},{pending:true,valid:true,hasFit:false}
  ]);
  await releaseWorker(page,'surviving-owner-b');
  await expect(page.locator('#scatterStatsStatus')).toContainText('Statistics up to date',{timeout:60000});
  await ready();
  const readB=()=>page.evaluate(id=>{
    const tab=Main.session.workspaceState.tabs.find(entry=>entry.id===id);
    const owner=Components.scatter.__testHooks.getSession(id);
    return {payload:tab.payload,policy:tab.uiState.statisticsCalculation,
      views:owner.managers.dataViews.serialize({includeData:true}),cache:owner.cache.xyFit.stats(),
      revision:tab.userRevision,history:Shared.undoManager.getTabHistoryInfo(id)};
  },tabB);
  const accepted=await readB();
  expect(accepted.payload.config.stats.precomputedStats).toBeTruthy();
  expect(accepted.views).toEqual(accepted.payload.dataViews);
  expect(accepted.views.views.find(view=>view.computationKey==='scatter:predictions')
    .summary.report.outcomes[0].estimate).toBeCloseTo(37,8);
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${tabA}"]`).click({button:'right'});
  await page.locator('#tabContextDelete').click();
  await expect(page.locator('#unsavedPrompt')).toBeVisible();
  await page.locator('#unsavedPromptDiscard').click();
  await expect(page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${tabA}"]`)).toHaveCount(0);
  expect(await activeTabId(page)).toBe(tabB);
  expect(await page.evaluate(()=>Main.session.isDerivedPublicationCurrent(window.__retiredStatsReceipt))).toBe(false);
  const retiredPayload=await page.evaluate(()=>window.__retiredStatsOwner.payload);
  await releaseWorker(page,'retired-owner-a');
  await page.waitForFunction(()=>window.__statsOwnerWorkerDelays['retired-owner-a'].settled,{},{timeout:60000});
  await ready();
  expect(await page.evaluate(()=>window.__retiredStatsOwner.payload)).toEqual(retiredPayload);
  expect(await page.evaluate(id=>Main.session.workspaceState.tabs.some(tab=>tab.id===id),tabA)).toBe(false);
  expect(await readB()).toEqual(accepted);
  expect(issues.critical).toEqual([]);
});

test('Linked Scatter retirement rejects a held worker after redo and admits a newly authorized calculation', async ({page})=>{
  test.setTimeout(180000);
  const issues=registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  await openComponentFromWelcome(page,{type:'scatter',pageId:'scatterPage'},{first:true});
  const ready=()=>waitForComponentOwnerReady(page,'scatter',{requireMountedRoot:true,requireIdle:true,requirePublished:true});
  await ready();
  const source=await activeTabId(page);
  await page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).loadData([
    ['Label','X','Y','Z'],...Array.from({length:2200},(_,i)=>['P'+i,i+1,2*(i+1)+1,''])
  ]));
  await ready();
  const create=async()=>{
    const previous=await page.evaluate(()=>Main.session.workspaceState.tabs.map(tab=>tab.id));
    await page.locator(`.workspace-tab[data-tab-id="${source}"]`).click({button:'right'});
    await page.locator('#tabContextCreateLinked').click();
    await page.locator('[data-linked-type="scatter"]').click();
    await expect.poll(()=>page.evaluate(ids=>!ids.includes(Main.session.getActiveTab()?.id),previous)).toBe(true);
    await expect.poll(()=>page.evaluate(()=>Main.session.workspaceState.documentOperation?.active===true)).toBe(false);
    await ready();
    return activeTabId(page);
  };
  const peer=await create(),target=await create();
  await page.locator('#scatterRegressionMode').selectOption('linear');
  const prediction=page.locator('#scatterPredictionControls');
  if(await prediction.locator('details').getAttribute('open')===null) await prediction.locator('summary').click();
  await prediction.getByRole('checkbox',{name:'Enable predictions and interpolation'}).check();
  await prediction.getByLabel('Additional targets (one per line or tab-separated)').fill('10');
  await prediction.getByRole('button',{name:'Add targets'}).click();
  await ready();
  const key='linked-retired-worker';
  await installDelayedStatsWorker(page,'scatter-stats',key);
  await page.locator('#scatterComputeStats').click();
  await waitForWorkerIntercept(page,key);
  const before=await page.evaluate(({target,peer})=>{
    const api=Main.session,owner=api.getActiveTab(),sibling=api.workspaceState.tabs.find(tab=>tab.id===peer);
    if(owner.id!==target) throw new Error('Wrong linked calculation owner');
    window.__linkedWorkerWitness={owner,sibling,fit:api.captureDerivedPublicationOwner(owner,{scope:'xy-fit'}),
      report:api.captureDerivedPublicationOwner(owner,{scope:'xy-prediction'}),peerFit:api.captureDerivedPublicationOwner(sibling,{scope:'xy-fit'})};
    return {datasetId:owner.datasetId,revision:api.linkedDatasetStore.get(owner.datasetId).revision,
      data:owner.payload.data,peer:sibling.payload,settings:owner.payload.config.stats.predictionSettings,
      pending:Components.scatter.__testHooks.getSession(target).cache.statsRuntime.computationPending,
      fit:api.isDerivedPublicationCurrent(window.__linkedWorkerWitness.fit),report:api.isDerivedPublicationCurrent(window.__linkedWorkerWitness.report)};
  },{target,peer});
  expect(before).toMatchObject({pending:true,fit:true,report:true});
  const read=()=>page.evaluate(()=>{
    const api=Main.session,{owner,sibling,fit,report,peerFit}=window.__linkedWorkerWitness;
    const runtime=Components.scatter.__testHooks.getSession(owner.id);
    return {live:api.workspaceState.tabs.includes(owner),datasetId:owner.datasetId,
      revision:api.linkedDatasetStore.get(owner.datasetId).revision,data:owner.payload.data,peer:sibling.payload,
      settings:owner.payload.config.stats.predictionSettings,fit:api.isDerivedPublicationCurrent(fit),
      report:api.isDerivedPublicationCurrent(report),peerFit:api.isDerivedPublicationCurrent(peerFit),
      hasFit:!!owner.payload.config.stats.precomputedStats,views:owner.payload.dataViews||null,
      runtimeViews:runtime?.managers?.dataViews?.serialize({includeData:true})||null,
      cache:runtime?.cache.xyFit.stats(),history:Shared.undoManager.getTabHistoryInfo(owner.id)};
  });
  try{
    // The creation belongs to the source history; target appearance and
    // analysis edits are independent commands owned by the linked graph.
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),source)).toBe(true);
    expect(await read()).toMatchObject({live:false,fit:false,report:false,peerFit:true});
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),source)).toBe(true);
    expect(await activeTabId(page)).toBe(target);
    const restored=await read();
    expect(restored).toMatchObject({live:true,fit:false,report:false,peerFit:true,hasFit:false,
      datasetId:before.datasetId,revision:before.revision,data:before.data,settings:before.settings,peer:before.peer});
    await releaseWorker(page,key);
    await page.waitForFunction(()=>window.__statsOwnerWorkerDelays['linked-retired-worker'].settled,{},{timeout:60000});
    await ready();
    const rejected=await read();
    expect(rejected).toEqual(restored);
    expect(await page.evaluate(()=>{
      const api=Main.session,owner=window.__linkedWorkerWitness.owner;
      return ['xy-fit','xy-prediction'].every(scope=>api.isDerivedPublicationCurrent(api.captureDerivedPublicationOwner(owner,{scope})));
    })).toBe(true);
    await page.locator('#scatterComputeStats').click();
    await expect(page.locator('#scatterStatsStatus')).toContainText('Statistics up to date',{timeout:60000});
    await ready();
    const accepted=await read();
    expect(accepted).toMatchObject({live:true,fit:false,report:false,peerFit:true,hasFit:true,
      datasetId:before.datasetId,revision:before.revision,data:before.data,settings:before.settings,peer:before.peer,
      history:rejected.history});
    expect(accepted.runtimeViews).toEqual(accepted.views);
    expect(accepted.views.views.find(view=>view.computationKey==='scatter:predictions').summary.report.outcomes[0].estimate).toBeCloseTo(21,8);
    expect(issues.critical).toEqual([]);
  }finally{
    await releaseWorker(page,key);
  }
});

test('Box worker completion stores and materializes only its inactive owner result', async ({ page }) => {
  test.setTimeout(180_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  const tabA = await activeTabId(page);

  await page.evaluate(() => {
    const box = window.Components?.box;
    const state = box?.__getState?.();
    const hot = state?.ensureHotForActiveTab?.() || state?.hot;
    if (!box || !hot || typeof hot.loadData !== 'function') throw new Error('Box table unavailable');
    const rows = [['Control', 'Treatment']];
    for (let index = 0; index < 5_200; index += 1) rows.push([index % 19, 50 + (index % 23)]);
    hot.loadData(rows, { source: 'e2e-box-stats-worker-owner-data', recordUndo: false });
  });
  await page.waitForFunction(() => {
    const state = window.Components?.box?.__getState?.() || null;
    const traces = state?.cachedDrawInput?.traces || [];
    return traces.reduce((count, trace) => count + (trace?.rawY?.length || 0), 0) >= 10_000;
  }, null, { timeout: 45_000 });
  await page.waitForFunction(() => !!document.querySelector('#boxPlot svg'), null, { timeout: 45_000 });
  const conditions = page.locator('.stats-conditions-checkboxes input[type="checkbox"]');
  const conditionCount = await conditions.count();
  for (let index = 0; index < conditionCount; index += 1) {
    if (index < 2) await conditions.nth(index).check();
    else await conditions.nth(index).uncheck();
  }
  await installDelayedStatsWorker(page, 'box-stats', 'box-owner-A');
  await page.locator('#boxComputeStats').click();
  await waitForWorkerIntercept(page, 'box-owner-A');

  const tabB = await openSiblingTab(page, 'box', 'boxPage', 'boxLoadExample');
  expect(tabB).not.toBe(tabA);
  await page.waitForFunction(() => !document.querySelector('#boxComputeStats')?.disabled, null, { timeout: 30_000 });
  await page.locator('#boxComputeStats').click();
  await page.waitForFunction(id => {
    const tab = (window.Main?.session?.workspaceState?.tabs || []).find(item => item?.id === id);
    const stats = tab?.payload?.config?.stats;
    return !!(stats?.resultsModel || stats?.reportModel);
  }, tabB, { timeout: 45_000 });
  const bBefore = JSON.stringify(await getTabStatsPayload(page, tabB));

  await releaseWorker(page, 'box-owner-A');
  await page.waitForFunction(id => {
    const tab = (window.Main?.session?.workspaceState?.tabs || []).find(item => item?.id === id);
    return !!tab?.payload?.config?.stats?.deferredModel;
  }, tabA, { timeout: 60_000 });
  expect(JSON.stringify(await getTabStatsPayload(page, tabB))).toBe(bBefore);
  expect(await activeTabId(page)).toBe(tabB);

  await activateTab(page, tabA, 'box');
  await expect(page.locator('#statsResults')).toContainText(/p-value|ANOVA|t-test|Mann|comparison/i, { timeout: 45_000 });
  const ownerState = await page.evaluate(id => {
    const session = window.Components?.box?.__testHooks?.getSession?.(id) || null;
    return {
      tabId: session?.tabId || null,
      deferredCleared: !session?.state?.results?.deferredModel,
      ownerRef: session?.refs?.root?.contains?.(session?.refs?.statsResults) === true
    };
  }, tabA);
  expect(ownerState.tabId).toBe(tabA);
  expect(ownerState.ownerRef).toBe(true);
  expect(issues.critical).toEqual([]);
});

test('Scatter pending ordinary fit survives an accepted legend appearance edit', async ({ page }) => {
  test.setTimeout(180_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'scatter', pageId: 'scatterPage' }, { first: true });
  const id = await activeTabId(page);
  await page.evaluate(() => {
    const component = Components.scatter;
    const hot = component.__ensureHotForActiveTab();
    const rows = [['Label', 'X title', 'Y title', 'Z title']];
    for (let index = 1; index <= 2200; index++) rows.push([`P${index}`, index, index * 1.75 + index % 11, '']);
    hot.loadData(rows);
    component.draw({ reason: 'e2e-pending-fit-appearance-source' });
  });
  const ready = () => waitForComponentOwnerReady(page, 'scatter', { requireMountedRoot: true, requireIdle: true, requirePublished: true });
  await ready();
  const legendLayout=await legendLayoutControls(page,'scatter');
  await expect(legendLayout.field('sampleWidthPx')).toBeVisible();
  const key = 'scatter-pending-fit-appearance';
  await installDelayedStatsWorker(page, 'scatter-stats', key);
  await page.locator('#scatterComputeStats').click();
  await waitForWorkerIntercept(page, key);
  const width=(await legendLayoutControls(page,'scatter')).field('sampleWidthPx');
  await expect(width).toBeVisible();
  const before = await page.evaluate(id => {
    const tab = Main.session.workspaceState.tabs.find(tab => tab.id === id);
    window.__pendingAppearanceFitReceipt = Main.session.captureDerivedPublicationOwner(tab, { scope: 'xy-fit' });
    window.__pendingAppearanceReportReceipt = Main.session.captureDerivedPublicationOwner(tab, { scope: 'xy-prediction' });
    return { data: tab.payload.data, stats: tab.payload.config.stats, revision: tab.userRevision };
  }, id);
  let edited;
  try {
    await width.fill('32');
    await width.press('Tab');
    await expect.poll(() => page.evaluate(() => Main.session.getActiveTab().payload.config.legendLayout?.sampleWidthPx)).toBe(32);
    edited = await page.evaluate(id => {
      const tab = Main.session.workspaceState.tabs.find(tab => tab.id === id);
      return { data: tab.payload.data, stats: tab.payload.config.stats, revision: tab.userRevision,
        fitCurrent: Main.session.isDerivedPublicationCurrent(window.__pendingAppearanceFitReceipt),
        reportCurrent: Main.session.isDerivedPublicationCurrent(window.__pendingAppearanceReportReceipt) };
    }, id);
  } finally {
    await releaseWorker(page, key);
  }
  expect(edited.data).toEqual(before.data);
  expect(edited.stats).toEqual(before.stats);
  expect(edited.revision).toBeGreaterThan(before.revision);
  expect.soft(edited.fitCurrent).toBe(true);
  expect.soft(edited.reportCurrent).toBe(true);
  await page.waitForFunction(key => window.__statsOwnerWorkerDelays[key].settled, key, { timeout: 60_000 });
  await ready();
  expect(await page.evaluate(() => Main.session.getActiveTab().payload.config.legendLayout.sampleWidthPx)).toBe(32);
  expect((await getTabStatsPayload(page, id)).precomputedStats).toBeTruthy();
  await expect(page.locator('#scatterStatsStatus')).toContainText('Statistics up to date');
  expect(issues.critical).toEqual([]);
});

test('Scatter held fit preserves presentation history and rejects a superseded prediction request', async ({page},testInfo)=>{
  test.setTimeout(180000);
  const issues=registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1600,height:1000});
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  await openComponentFromWelcome(page,{type:'scatter',pageId:'scatterPage'},{first:true});
  const id=await activeTabId(page);
  const ready=()=>waitForComponentOwnerReady(page,'scatter',{requireMountedRoot:true,requirePublished:true,requireIdle:true});
  await ready();
  await page.evaluate(()=>{
    const table=Shared.hot.getOwnedTable(Main.session.getActiveTab());
    table.loadData([['Label','X','Y','Z'],...Array.from({length:2200},(_,i)=>[
      'P'+i,i+1,2*(i+1)+1,''])]);
  });
  await ready();
  const root=page.locator('#scatterPage:not([hidden])');
  await root.locator('#scatterRegressionMode').selectOption('linear');
  const prediction=root.locator('#scatterPredictionControls');
  if(await prediction.locator('details').getAttribute('open')===null) await prediction.locator('summary').click();
  await prediction.getByRole('checkbox',{name:'Enable predictions and interpolation'}).check();
  await prediction.getByLabel('Additional targets (one per line or tab-separated)').fill('10');
  await prediction.getByRole('button',{name:'Add targets'}).click();
  const target=prediction.getByLabel('X target 1',{exact:true});
  await expect(target).toHaveValue('10');
  await ready();
  const key='scatter-held-report-authority';
  const sourceProof=await page.evaluate(id=>{
    const tab=Main.session.workspaceState.tabs.find(tab=>tab.id===id);
    const owner=Components.scatter.__testHooks.getSession(id);
    const hot=owner.managers.hot,manager=owner.managers.dataViews;
    const analysis=hot.getAnalysisData();
    return {axisId:tab.payload.sourceAxes?.sourceId,axisRevision:tab.payload.sourceAxes?.revision,
      sourceId:analysis.sourceEvidence?.sourceIdentity,sourceRevision:analysis.sourceEvidence?.sourceRevision,
      analysisView:manager.getAnalysisViewId(),rawMatches:Shared.dataViewPersistence.sameRawValues(manager.getView('raw').data,tab.payload.data),
      liveRows:hot.getSourceData().length,canonicalRows:tab.payload.data.length,
      liveCols:hot.getSourceData()[0].length,canonicalCols:tab.payload.data[0].length};
  },id);
  await testInfo.attach('held-prediction-source-proof.json',{body:JSON.stringify(sourceProof,null,2),contentType:'application/json'});
  expect(sourceProof.rawMatches).toBe(true);
  expect(sourceProof.analysisView).toBe('raw');
  expect(sourceProof.sourceId).toBeTruthy();
  expect(sourceProof.sourceId).toBe(sourceProof.axisId);
  expect(sourceProof.sourceRevision).toBe(sourceProof.axisRevision);
  await page.evaluate(()=>{
    const api=Shared.statsInference;
    window.__predictionDiagnostic=[];
    for(const key of ['captureXYPredictionPublication','confirmCachedXYPredictions','captureOrdinaryXYFitArchive']){
      const original=api[key];
      api[key]=function(input){
        const owner=input.owner;
        const result=original.call(this,input);
        window.__predictionDiagnostic.push({key,result:!!result,sourceEvidence:!!(input.sourceEvidence||input.context?.sourceEvidence),
          series:(input.series||input.context?.predictionSeries)?.map(s=>({id:s.sourceDataset?.datasetId,n:s.points?.length})),
          cache:owner.cache.xyFit?.stats(),settings:input.readSettings?.(owner),signature:input.readFitSignature?.(owner)?.slice(0,160)});
        return result;
      };
    }
  });
  await installDelayedStatsWorker(page,'scatter-stats',key);
  const button=root.locator('#scatterComputeStats');
  await button.click();await waitForWorkerIntercept(page,key);
  const snapshot=()=>page.evaluate(id=>{
    const tab=Main.session.workspaceState.tabs.find(tab=>tab.id===id);
    const owner=Components.scatter.__testHooks.getSession(id);
    const state=tab.payload.config.stats;
    const report=tab.payload.dataViews?.views.find(view=>view.computationKey==='scatter:predictions');
    return {data:tab.payload.data,settings:state.predictionSettings,signature:state.contextSignature,
      calculated:state.precomputedStats,archive:state.ordinaryFitArchive,report:report??null,
      cache:owner.cache.xyFit.stats(),policy:tab.uiState.statisticsCalculation,
      legend:tab.payload.config.legendLayout,axes:tab.payload.config.axisPresentation2d,
      markerPolicy:tab.payload.config.markerSizePolicy,
      fitCurrent:Main.session.isDerivedPublicationCurrent(window.__heldFit),
      reportCurrent:Main.session.isDerivedPublicationCurrent(window.__heldReport)};
  },id);
  await page.evaluate(id=>{
    window.__heldFit=Main.session.captureDerivedPublicationOwner(id,{scope:'xy-fit'});
    window.__heldReport=Main.session.captureDerivedPublicationOwner(id,{scope:'xy-prediction'});
  },id);
  const original=await snapshot();
  expect(await page.evaluate(()=>window.__predictionDiagnostic.some(entry=>entry.key==='captureXYPredictionPublication'&&entry.result&&entry.settings.targets[0].target===10))).toBe(true);
  expect(original.fitCurrent).toBe(true);expect(original.reportCurrent).toBe(true);
  try{
    const legendLayout=await legendLayoutControls(page,'scatter');
    const width=legendLayout.field('sampleWidthPx');
    await width.fill('37');await width.press('Tab');
    await expect.poll(async()=> (await snapshot()).legend?.sampleWidthPx).toBe(37);
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),id)).toBe(true);
    const axis=root.locator('[data-cartesian-axis-presentation-host="scatter"]');
    await axis.locator('[data-axis-presentation-field="axisVisibility"]').selectOption('neither');
    if(await axis.locator('[data-axis-presentation-options]').getAttribute('open')===null)
      await axis.locator('[data-axis-presentation-options] > summary').click();
    await axis.locator('[data-axis-presentation-field="scaleBars"]').check();
    await expect.poll(async()=> (await snapshot()).axes?.scaleBars?.enabled).toBe(true);
    const policyControl=await markerPolicyControl(page,'scatter');
    await policyControl.check();
    await expect.poll(async()=> (await snapshot()).markerPolicy).toBe('fixed');
    expect((await snapshot()).fitCurrent).toBe(true);
    expect((await snapshot()).reportCurrent).toBe(true);
    await target.fill('15');await target.press('Tab');
    await expect.poll(async()=> (await snapshot()).settings.targets[0].target).toBe(15);
    await target.fill('20');await target.press('Tab');
    await expect.poll(async()=> (await snapshot()).settings.targets[0].target).toBe(20);
    expect((await snapshot()).fitCurrent).toBe(true);
    expect((await snapshot()).reportCurrent).toBe(false);
    expect((await snapshot()).data).toEqual(original.data);
  }finally{await releaseWorker(page,key);}
  await page.waitForFunction(key=>window.__statsOwnerWorkerDelays[key].settled,key,{timeout:60000});
  await expect.poll(async()=>!!(await snapshot()).calculated,{timeout:60000}).toBe(true);
  const fitted=await snapshot();
  expect(fitted.report).toBeNull();
  expect(fitted.archive).toBeTruthy();
  expect(fitted.policy).toMatchObject({hasCalculated:true,confirmationRequired:true,pendingData:false});
  expect(fitted.fitCurrent).toBe(true);
  expect(fitted.reportCurrent).toBe(false);
  expect(fitted.data).toEqual(original.data);
  expect(fitted.legend.sampleWidthPx).toBe(37);
  expect(fitted.axes.scaleBars.enabled).toBe(true);
  expect(fitted.markerPolicy).toBe('fixed');
  await expect(button).toHaveText('Update predictions');
  await expect(root.locator('#scatterStatsStatus')).toContainText('Fit is up to date');
  await button.scrollIntoViewIfNeeded();
  await page.screenshot({path:testInfo.outputPath('accepted-fit-predictions-pending.png')});
  await expect(button).toBeEnabled();await button.click();
  try{
    await expect.poll(async()=> (await snapshot()).report?.sourceDataStale,{timeout:35000}).toBe(false);
  }finally{
    await testInfo.attach('held-prediction-lifecycle.json',{body:JSON.stringify(await page.evaluate(()=>window.__predictionDiagnostic),null,2),contentType:'application/json'});
  }
  const result=await snapshot();
  expect(result.calculated).toEqual(fitted.calculated);
  expect(result.archive).toEqual(fitted.archive);
  expect(result.cache).toMatchObject({hits:fitted.cache.hits+1,misses:fitted.cache.misses,size:fitted.cache.size});
  expect(result.policy).toMatchObject({hasCalculated:true,confirmationRequired:false,pendingData:false});
  expect(result.report.summary.report.outcomes[0].estimate).toBeCloseTo(41,8);
  expect(result.report.summary.report.outcomes[0].target).toBe(20);
  expect(result.settings.targets[0].id).toBe(original.settings.targets[0].id);
  await target.fill('25');await target.press('Tab');
  await expect.poll(async()=> (await snapshot()).report?.sourceDataStale).toBe(true);
  await expect(button).toHaveText('Update predictions');
  await button.click();
  await expect.poll(async()=> (await snapshot()).report?.sourceDataStale).toBe(false);
  const updated=await snapshot();
  expect(updated.report.id).toBe(result.report.id);
  expect(updated.report.summary.report.outcomes[0].estimate).toBeCloseTo(51,8);
  expect(updated.report.summary.report.outcomes[0].target).toBe(25);
  expect(updated.settings.targets[0].id).toBe(original.settings.targets[0].id);
  expect(updated.calculated).toEqual(fitted.calculated);
  expect(updated.archive).toEqual(fitted.archive);
  expect(updated.cache).toMatchObject({hits:result.cache.hits+1,misses:result.cache.misses,size:result.cache.size});
  await root.getByRole('button',{name:'Predictions, computed read-only data',exact:true}).click();
  await ready();
  await button.scrollIntoViewIfNeeded();
  await page.screenshot({path:testInfo.outputPath('accepted-fit-and-revised-prediction.png')});
  expect(issues.critical).toEqual([]);
});
