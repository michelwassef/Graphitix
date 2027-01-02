const { ensureJStatStub } = require('../helpers/jstatTestStub');
const {loadProductionBootstrap,resetProductionNamespaces}=require('../../test-support/productionLoader');
const {waitForIntegrationOwnerReady}=require('../../test-support/readiness');

async function settleScatterOwner(){
  await new Promise(resolve=>{setTimeout(resolve,0);});
  const tab=window.Main?.session?.getActiveTab?.(),prompt=document.getElementById('duplicatePrompt');
  if(tab?.type!=='scatter' || (prompt && !prompt.hidden)) return;
  await waitForIntegrationOwnerReady({type:'scatter',expectedTabId:tab.id,requireMountedRoot:true});
}

async function activateWorkspace(type){
  const result = window.Main?.tabs?.handleGraphSelection?.(type, { reason: 'test-select' });
  if(result && typeof result.then === 'function'){
    await result;
  }
  await settleScatterOwner();
}

async function ensureEmptyDuplicateTab(){
  const duplicatePrompt = document.getElementById('duplicatePrompt');
  if(duplicatePrompt && !duplicatePrompt.hasAttribute('hidden')){
    const emptyButton = document.getElementById('duplicateEmpty');
    expect(emptyButton).toBeTruthy();
    emptyButton.click();
    await settleScatterOwner();
  }
}

async function awaitScatterReadyForTest(reason = 'scatter-test-ready'){
  const component = window.Components?.scatter;
  if(typeof component?.awaitReadyForSnapshot === 'function'){
    const ready = component.awaitReadyForSnapshot({ reason });
    if(ready && typeof ready.then === 'function'){
      await ready;
    }
  }
  await settleScatterOwner();
}

async function computeCurrentScatterStats(regressionMode = 'linear'){
  const regression = document.getElementById('scatterRegressionMode');
  expect(regression).toBeTruthy();
  if(regression.value !== regressionMode){
    regression.value = regressionMode;
    regression.dispatchEvent(new window.Event('change', { bubbles: true }));
    await settleScatterOwner();
  }

  const computeButton = document.getElementById('scatterComputeStats');
  expect(computeButton).toBeTruthy();
  const ownerId=window.Main.session.getActiveTab().id;
  await waitForIntegrationOwnerReady({type:'scatter',expectedTabId:ownerId,requireMountedRoot:true,condition:()=>!computeButton.disabled});
  computeButton.click();
  await waitForIntegrationOwnerReady({
    type:'scatter',expectedTabId:ownerId,requireMountedRoot:true,
    condition:()=>{
      const stats=window.Components.scatter.__testHooks.getSession(ownerId)?.state?.stats;
      const root=window.Shared.workspaceTabs.getMountedRoot(ownerId,'scatter');
      return !!stats?.precomputedStats && Number(stats.lastRunVersion)>0
        && Number(stats.lastRunVersion)===Number(stats.contextVersion)
        && !!root?.querySelector('#scatterStatsResults .stats-table-card, #scatterStatsResults .stats-report-panel, #scatterStatsResults table');
    }
  });
  await awaitScatterReadyForTest('scatter-stats-computed-ready');
  const session=window.Components.scatter.__testHooks.getSession(ownerId);
  return {session,stats:session.state.stats,results:window.Shared.workspaceTabs.getMountedRoot(ownerId,'scatter').querySelector('#scatterStatsResults')};
}

async function loadScatterSeedAndComputeStats(scatterComponent, regressionMode = 'linear'){
  const tab = window.Main.session.getActiveTab();
  const payload = createSeedPayload(scatterComponent);
  const source = `test-scatter-stats-${regressionMode}`;
  window.Main.session.commitTabPayload(tab, payload, { reason: source, origin: 'lifecycle' });
  await scatterComponent.loadFromPayload(payload, { source, tab, tabId: tab.id });
  await settleScatterOwner();
  return computeCurrentScatterStats(regressionMode);
}

function getScatterOverlayCounts(){
  const root = document.querySelector('#scatterPage:not([hidden])') || document;
  return {
    trend: root.querySelectorAll('#scatterPlot svg path[data-scatter-overlay="trend"]').length,
    stats: root.querySelectorAll('#scatterPlot svg text').length,
    confidence: root.querySelectorAll('#scatterPlot svg path[data-scatter-overlay="confidence"]').length,
    prediction: root.querySelectorAll('#scatterPlot svg path[data-scatter-overlay="prediction"]').length
  };
}

async function waitForScatterRegressionOverlays(){
  await awaitScatterReadyForTest('scatter-overlays-ready');
  let counts = getScatterOverlayCounts();
  for(let attempt = 0; attempt < 6; attempt += 1){
    if(counts.trend > 0 && counts.confidence > 0 && counts.prediction > 0){
      return counts;
    }
    await settleScatterOwner();
    await awaitScatterReadyForTest('scatter-overlays-ready-retry');
    counts = getScatterOverlayCounts();
  }
  return counts;
}

async function enableScatterRegressionOverlays(){
  const showLine = document.getElementById('scatterShowLine');
  const showStats = document.getElementById('scatterShowPlotStats');
  const showCI = document.getElementById('scatterShowCI');
  const showPI = document.getElementById('scatterShowPI');
  [showLine, showStats, showCI, showPI].forEach(control => expect(control).toBeTruthy());
  expect(showLine.disabled).toBe(false);
  showLine.checked = true;
  showLine.dispatchEvent(new window.Event('change', { bubbles: true }));
  await settleScatterOwner();
  [showStats, showCI, showPI].forEach(control => {
    expect(control.disabled).toBe(false);
    control.checked = true;
    control.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  await awaitScatterReadyForTest('scatter-overlay-controls-applied');
}

function createSeedPayload(scatterComponent){
  const payload = scatterComponent.createEmptyPayload();
  payload.data = [
    ['Label', 'X title', 'Y title', 'Z title'],
    ['A', 1, 2, ''],
    ['B', 2, 3.5, ''],
    ['C', 3, 5.1, ''],
    ['D', 4, 7.2, '']
  ];
  return payload;
}

function createVolcanoPayload(scatterComponent){
  const payload = scatterComponent.createEmptyPayload();
  payload.data = [
    ['Gene', 'log2FoldChange', 'pValue', '', ''],
    ['Gene A', 2.4, 0.001, '', ''],
    ['Gene B', -1.8, 0.004, '', ''],
    ['Gene C', 0.2, 0.68, '', ''],
    ['Gene D', 1.1, 0.03, '', '']
  ];
  payload.config = payload.config || {};
  payload.config.graphType = 'volcano';
  payload.config.viewMode = '2d';
  payload.config.title = 'Volcano plot';
  payload.config.xLabel = 'log2FoldChange';
  payload.config.yLabel = 'pValue';
  payload.config.showLine = false;
  payload.config.showSignificantLabels = true;
  payload.config.log2fcThreshold = '1';
  payload.config.negLogPThreshold = '1.3';
  return payload;
}

describe('Scatter stats defaults isolation', () => {
  jest.setTimeout(30000);
  let restoreJStat;

  beforeEach(() => {
    jest.resetModules();
    restoreJStat = ensureJStatStub();
    if(typeof global.__restoreTestDebugLogs === 'function'){
      global.__restoreTestDebugLogs();
    }
    if(typeof global.__resetGrid__ === 'function'){
      global.__resetGrid__();
    }
    window.localStorage?.clear?.();
    window.sessionStorage?.clear?.();
    resetProductionNamespaces();

    loadProductionBootstrap({
      fixtureLifetime:true,
      vendorMode: 'fake',
      preloadComponents: ['scatter']
    });
  });

  afterEach(() => {
    if(restoreJStat){
      restoreJStat();
      restoreJStat = null;
    }
    resetProductionNamespaces();
    if(typeof global.__suppressTestDebugLogs === 'function'){
      global.__suppressTestDebugLogs();
    }
  });

  test('Scatter hydrates native plot-keyed series styles into its physical group owner state',async()=>{
    await activateWorkspace('scatter');
    const Main=window.Main,scatter=window.Components.scatter;
    const tab=Main.session.getActiveTab();
    const payload=createSeedPayload(scatter);
    payload.data=[
      ['Label','X title','A','A','B','B'],
      ['p1',1,5,6,7,8],
      ['p2',2,6,7,8,9]
    ];
    Object.assign(payload.config,{graphType:'scatter',tableFormat:'grouped',replicates:2,xReplicates:false,
      groupLabels:['A','B'],prismDatasetIds:['source-a','source-b'],
      prismDatasetPresentation:[
        {sourceId:'source-a',plotObjectId:'plot-a',order:0,role:'dataset-series'},
        {sourceId:'source-b',plotObjectId:'plot-b',order:1,role:'dataset-series'}
      ],labelColors:{'plot:plot-a':'#aa0000','plot:plot-b':'#0000aa'},
      labelStyles:{'plot:plot-a':{fill:'#aa0000'},'plot:plot-b':{fill:'#0000aa'}}});
    expect(scatter.loadFromPayload(payload,{source:'test-native-series-style-hydration',skipDraw:true})).toBe(true);
    const session=scatter.__testHooks.getSession(tab.id);
    expect(session.state.styles.labelColors).toEqual({'group:0':'#aa0000','group:1':'#0000aa'});
    expect(session.state.styles.labelStyles).toEqual({
      'group:0':{fill:'#aa0000'},'group:1':{fill:'#0000aa'}
    });
    expect(JSON.stringify(payload.config.labelStyles)).toContain('plot:plot-a');
  });

  test('snapshot readiness reads the requested Scatter owner instead of the active mirror', async () => {
    await activateWorkspace('scatter');
    const Main = window.Main;
    const scatter = window.Components.scatter;
    const tabA = Main.tabs.getActiveTab();
    const sessionA = scatter.__testHooks.getSession(tabA.id);

    Main.tabs.handleAddTabClick();
    await settleScatterOwner();
    await activateWorkspace('scatter');
    await ensureEmptyDuplicateTab();
    const tabB = Main.tabs.getActiveTab();
    const sessionB = scatter.__testHooks.getSession(tabB.id);
    expect(tabB.id).not.toBe(tabA.id);

    sessionA.timers.drawRuntime.inProgress = true;
    sessionB.timers.drawRuntime.inProgress = false;
    expect(scatter.isIdleForSnapshot({ tabId: tabA.id })).toBe(false);
    expect(scatter.isIdleForSnapshot({ tabId: tabB.id })).toBe(true);
  });

  test('a stale Scatter font event with no owner session cannot schedule the active sibling', async () => {
    await activateWorkspace('scatter');
    const Main = window.Main;
    const scatter = window.Components.scatter;
    const seedA = Main.tabs.getActiveTab();
    scatter.loadFromPayload(createSeedPayload(scatter), { source: 'scatter-font-owner-a' });
    await awaitScatterReadyForTest('scatter-font-owner-a-ready');

    Main.tabs.handleAddTabClick();
    await settleScatterOwner();
    await activateWorkspace('scatter');
    await ensureEmptyDuplicateTab();
    const tabB = Main.tabs.getActiveTab();
    expect(tabB.type).toBe('scatter');
    expect(tabB.id).not.toBe(seedA.id);
    scatter.loadFromPayload(createSeedPayload(scatter), { source: 'scatter-font-owner-b' });
    await awaitScatterReadyForTest('scatter-font-owner-b-ready');

    const sessionB = scatter.__testHooks.getSession(tabB.id);
    const payloadBefore = JSON.stringify(tabB.payload);
    const drawRuntimeBefore = JSON.stringify(sessionB.timers.drawRuntime);
    const renderRuntimeBefore = JSON.stringify(sessionB.cache.renderRuntime);
    const staleTabId = 'scatter-stale-font-owner-without-session';
    window.document.dispatchEvent(new CustomEvent('fontControls:styleChanged', {
      detail: {
        scopeId: 'scatter',
        key: '__labels__',
        storeKey: `scatter::tabbed::${staleTabId}::__labels__`,
        tabId: staleTabId
      }
    }));

    expect(JSON.stringify(tabB.payload)).toBe(payloadBefore);
    expect(JSON.stringify(sessionB.timers.drawRuntime)).toBe(drawRuntimeBefore);
    expect(JSON.stringify(sessionB.cache.renderRuntime)).toBe(renderRuntimeBefore);
  });

  test('loading an inactive Scatter payload cannot replace the active sibling projection', async () => {
    await activateWorkspace('scatter');
    const Main = window.Main;
    const scatter = window.Components.scatter;
    const tabA = Main.tabs.getActiveTab();
    const payloadA = createSeedPayload(scatter);
    payloadA.config.title = 'Inactive A';
    scatter.loadFromPayload(payloadA, { reason: 'test-scatter-inactive-a' });
    await settleScatterOwner();

    Main.tabs.handleAddTabClick();
    await settleScatterOwner();
    await activateWorkspace('scatter');
    await ensureEmptyDuplicateTab();
    const tabB = Main.tabs.getActiveTab();
    const sessionB = scatter.__testHooks.getSession(tabB.id);
    const payloadB = createSeedPayload(scatter);
    payloadB.config.title = 'Active B';
    scatter.loadFromPayload(payloadB, { reason: 'test-scatter-active-b' });
    await settleScatterOwner();
    const payloadBBefore = JSON.stringify(tabB.payload);
    const stateBBefore = JSON.stringify(sessionB.state);
    expect(tabB.id).not.toBe(tabA.id);
    expect(scatter.__boundTabId).toBe(tabB.id);

    expect(scatter.loadFromPayload(payloadA, { tabId: tabA.id, skipDraw: true, reason: 'test-scatter-inactive-payload' })).toBe(false);

    expect(scatter.__boundTabId).toBe(tabB.id);
    expect(JSON.stringify(tabB.payload)).toBe(payloadBBefore);
    expect(JSON.stringify(sessionB.state)).toBe(stateBBefore);
  });

  test('an inactive Scatter table press cannot activate the sibling toolbar section', async () => {
    await activateWorkspace('scatter');
    const Main = window.Main;
    const scatter = window.Components.scatter;
    const shared = window.Shared;
    scatter.loadFromPayload(createSeedPayload(scatter), { source: 'test-scatter-toolbar-owner-a' });
    await settleScatterOwner();
    const tabA = Main.session.getActiveTab();
    const rootA = document.querySelector('#scatterPage:not([hidden])');
    const wrapperA = rootA?.querySelector('#scatterHotWrapper');
    expect(rootA && wrapperA && tabA?.id).toBeTruthy();

    Main.tabs.handleAddTabClick();
    await settleScatterOwner();
    await activateWorkspace('scatter');
    await ensureEmptyDuplicateTab();
    const tabB = Main.session.getActiveTab();
    const rootB = document.querySelector('#scatterPage:not([hidden])');
    const wrapperB = rootB?.querySelector('#scatterHotWrapper');
    expect(wrapperB && tabB?.id).toBeTruthy();
    expect(tabB.id).not.toBe(tabA.id);
    const activation = jest.spyOn(shared.workspaceToolbar, 'activateSection');

    try{
      rootA.setAttribute('data-workspace-tab-id', tabA.id);
      expect(shared.componentLifecycle.resolveTabIdFromTarget(wrapperA)).toBe(tabA.id);
      wrapperA.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true }));
      expect(activation).not.toHaveBeenCalled();

      wrapperB.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true }));
      expect(activation).toHaveBeenCalledWith('scatter', 'Data');
    }finally{
      activation.mockRestore();
    }
  });

  test('large-dataset render summaries stay with their Scatter tab', async () => {
    await activateWorkspace('scatter');

    const scatter = window.Components.scatter;
    const main = window.Main;
    const payloadA = createSeedPayload(scatter);
    scatter.loadFromPayload(payloadA, { source: 'test-render-summary-a' });
    await settleScatterOwner();
    const tabA = main.session.getActiveTab();
    await scatter.draw({ reason: 'test-render-summary-a' });
    await awaitScatterReadyForTest('test-render-summary-a-ready');

    main.tabs.handleAddTabClick();
    await settleScatterOwner();
    await activateWorkspace('scatter');
    await ensureEmptyDuplicateTab();
    const tabB = main.session.getActiveTab();
    expect(tabB.id).not.toBe(tabA.id);

    const payloadB = createSeedPayload(scatter);
    payloadB.data = payloadB.data.slice(0, 4);
    scatter.loadFromPayload(payloadB, { source: 'test-render-summary-b' });
    await settleScatterOwner();
    await scatter.draw({ reason: 'test-render-summary-b' });
    await awaitScatterReadyForTest('test-render-summary-b-ready');

    expect(scatter.__testHooks.getLargeDatasetRenderSummary(tabA.id).pointCount).toBe(4);
    expect(scatter.__testHooks.getLargeDatasetRenderSummary(tabB.id).pointCount).toBe(3);
  });

  test('new empty scatter tab resets association metric to default', async () => {
    await activateWorkspace('scatter');

    const scatterComponent = window.Components?.scatter;
    const main = window.Main;
    expect(scatterComponent).toBeTruthy();
    expect(main?.tabs).toBeTruthy();
    expect(scatterComponent.createEmptyPayload()?.data?.[0]?.[0]).toBe('Labels');

    scatterComponent.loadFromPayload(createSeedPayload(scatterComponent), { source: 'test-scatter-seed-a' });
    await settleScatterOwner();

    const statSelect = document.getElementById('scatterStatType');
    expect(statSelect).toBeTruthy();
    expect(statSelect.value).toBe('auto');

    statSelect.value = 'spearman';
    statSelect.dispatchEvent(new window.Event('change', { bubbles: true }));
    await settleScatterOwner();
    expect(document.getElementById('scatterStatType').value).toBe('spearman');

    const defaultsPayload = window.Main?.domControls?.ensureDefaultPayload?.(
      window.Main?.session,
      'scatter',
      window.Main?.components?.registry?.scatter
    );
    expect(defaultsPayload?.config?.stats?.statType).toBe('auto');

    main.tabs.handleAddTabClick();
    await settleScatterOwner();
    await activateWorkspace('scatter');

    const duplicatePrompt = document.getElementById('duplicatePrompt');
    if(duplicatePrompt && !duplicatePrompt.hasAttribute('hidden')){
      const emptyButton = document.getElementById('duplicateEmpty');
      expect(emptyButton).toBeTruthy();
      emptyButton.click();
      await settleScatterOwner();
    }

    expect(document.getElementById('scatterStatType').value).toBe('auto');
  });

  test('computed regression statistics commit to the owner session before payload capture', async () => {
    await activateWorkspace('scatter');

    const scatterComponent = window.Components?.scatter;
    expect(scatterComponent).toBeTruthy();

    await loadScatterSeedAndComputeStats(scatterComponent);
    await settleScatterOwner();

    const session = scatterComponent.__testHooks?.getSession?.();
    expect(session?.state?.stats).toBeTruthy();
    const ownerStats = session.state.stats;
    expect(ownerStats.precomputedStats).toBeTruthy();
    expect(ownerStats.precomputedStats.regression).toBeTruthy();
    expect(ownerStats.contextVersion).toBeGreaterThan(0);
    expect(ownerStats.lastRunVersion).toBe(ownerStats.contextVersion);
    expect(ownerStats.restorePending).toBeNull();

    const payload = scatterComponent.getPayload();
    expect(payload?.config?.stats?.precomputedStats).toBeTruthy();
    expect(payload.config.stats.lastRunVersion).toBe(ownerStats.lastRunVersion);
    expect(payload.config.stats.contextVersion).toBe(ownerStats.contextVersion);
    expect(payload.config.stats.contextSignature).toBe(ownerStats.contextSignature);
  });

  test('new empty scatter tab sanitizes contaminated cached defaults', async () => {
    await activateWorkspace('scatter');

    const scatterComponent = window.Components?.scatter;
    const main = window.Main;
    const domControls = main?.domControls;
    const session = main?.session;
    const scatterConfig = main?.components?.registry?.scatter;
    expect(scatterComponent).toBeTruthy();
    expect(main?.tabs).toBeTruthy();
    expect(domControls).toBeTruthy();
    expect(session).toBeTruthy();
    expect(scatterConfig).toBeTruthy();

    scatterComponent.loadFromPayload(createSeedPayload(scatterComponent), { source: 'test-scatter-seed-b' });
    await settleScatterOwner();

    const contaminated = scatterComponent.createEmptyPayload();
    contaminated.config = contaminated.config || {};
    contaminated.config.stats = contaminated.config.stats || {};
    contaminated.config.stats.statType = 'spearman';
    contaminated.config.stats.resultsModel = {
      schemaVersion: 1,
      kind: 'stats-panel',
      children: [{ type: 'element', tag: 'div', children: [{ type: 'text', text: 'stale' }] }]
    };
    contaminated.config.stats.lastRunVersion = 9;
    contaminated.config.stats.contextVersion = 9;
    contaminated.config.stats.contextSignature = 'stale-signature';
    domControls.setWorkspaceDefaultPayload(session, 'scatter', contaminated);

    const sanitizedDefaults = domControls.ensureDefaultPayload(session, 'scatter', scatterConfig);
    expect(sanitizedDefaults?.config?.stats?.statType).toBe('auto');
    expect(Object.prototype.hasOwnProperty.call(sanitizedDefaults?.config?.stats || {}, 'resultsHtml')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(sanitizedDefaults?.config?.stats || {}, 'resultsModel')).toBe(false);
    expect(sanitizedDefaults?.config?.stats?.lastRunVersion).toBe(0);
    expect(sanitizedDefaults?.config?.stats?.contextVersion).toBe(0);
    expect(sanitizedDefaults?.config?.stats?.contextSignature).toBeNull();

    main.tabs.handleAddTabClick();
    await settleScatterOwner();
    await activateWorkspace('scatter');

    const duplicatePrompt = document.getElementById('duplicatePrompt');
    if(duplicatePrompt && !duplicatePrompt.hasAttribute('hidden')){
      const emptyButton = document.getElementById('duplicateEmpty');
      expect(emptyButton).toBeTruthy();
      emptyButton.click();
      await settleScatterOwner();
    }

    expect(document.getElementById('scatterStatType').value).toBe('auto');
    expect((document.getElementById('scatterComputeStats')?.textContent || '').trim()).toBe('Calculate statistics');
  });

  test('same-component scatter tabs preserve independent trendline toggles', async () => {
    await activateWorkspace('scatter');

    const scatterComponent = window.Components?.scatter;
    const main = window.Main;
    expect(scatterComponent).toBeTruthy();
    expect(main?.tabs).toBeTruthy();

    await loadScatterSeedAndComputeStats(scatterComponent, 'linear');

    const tabA = main.session.getActiveTab();
    expect(tabA?.type).toBe('scatter');

    const showLine = document.getElementById('scatterShowLine');
    expect(showLine).toBeTruthy();
    expect(showLine.disabled).toBe(false);
    showLine.checked = true;
    showLine.dispatchEvent(new window.Event('change', { bubbles: true }));
    await settleScatterOwner();
    expect(document.getElementById('scatterShowLine').checked).toBe(true);
    const livePayloadBeforePersist = scatterComponent.getPayload();
    expect(livePayloadBeforePersist?.config?.showLine).toBe(true);
    main.session.persistActiveTabState(tabA, {
      workspaces: main.components.registry,
      previews: main.previews,
      reason: 'test-trendline-persist-a'
    });
    expect(tabA.payload?.config?.showLine).toBe(true);

    main.tabs.handleAddTabClick();
    await settleScatterOwner();
    await activateWorkspace('scatter');

    const duplicatePrompt = document.getElementById('duplicatePrompt');
    if(duplicatePrompt && !duplicatePrompt.hasAttribute('hidden')){
      const emptyButton = document.getElementById('duplicateEmpty');
      expect(emptyButton).toBeTruthy();
      emptyButton.click();
      await settleScatterOwner();
    }

    const tabB = main.session.getActiveTab();
    expect(tabB?.type).toBe('scatter');
    expect(tabB?.id).not.toBe(tabA.id);

    const payloadB = createSeedPayload(scatterComponent);
    payloadB.config = payloadB.config || {};
    payloadB.config.graphType = 'scatter';
    payloadB.config.viewMode = '2d';
    payloadB.config.showLine = false;
    scatterComponent.loadFromPayload(payloadB, { source: 'test-trendline-b' });
    await settleScatterOwner();
    expect(document.getElementById('scatterShowLine').checked).toBe(false);
    main.session.persistActiveTabState(tabB, {
      workspaces: main.components.registry,
      previews: main.previews,
      reason: 'test-trendline-persist-b'
    });
    expect(tabB.payload?.config?.showLine).toBe(false);

    const switchToA = main.tabs.activateTab(tabA.id, { reason: 'test-trendline-switch-a' });
    if(switchToA && typeof switchToA.then === 'function'){
      await switchToA;
    }
    await settleScatterOwner();
    expect(document.getElementById('scatterShowLine').checked).toBe(true);
    expect(scatterComponent.getPayload()?.config?.showLine).toBe(true);

    const switchToB = main.tabs.activateTab(tabB.id, { reason: 'test-trendline-switch-b' });
    if(switchToB && typeof switchToB.then === 'function'){
      await switchToB;
    }
    await settleScatterOwner();
    expect(document.getElementById('scatterShowLine').checked).toBe(false);
    expect(scatterComponent.getPayload()?.config?.showLine).toBe(false);
  });

  test('same-component scatter second-tab computation renders into its owning statistics panel', async () => {
    await activateWorkspace('scatter');

    const scatterComponent = window.Components?.scatter;
    const main = window.Main;
    expect(scatterComponent).toBeTruthy();
    expect(main?.tabs).toBeTruthy();

    const tabA = main.session.getActiveTab();
    const sessionA = scatterComponent.__testHooks?.getSession?.(tabA?.id);
    const resultsA = document.getElementById('scatterStatsResults');
    const regressionA = document.getElementById('scatterRegressionMode');
    expect(tabA?.type).toBe('scatter');
    expect(resultsA).toBeTruthy();
    expect(regressionA).toBeTruthy();
    expect(sessionA?.refs?.root?.contains?.(resultsA)).toBe(true);
    expect(sessionA?.refs?.statsResults).toBe(resultsA);

    // The original regression was a stale module-level results target: after a
    // second Scatter tab became active, its calculation could still publish the
    // report into tab A. A sentinel makes that ownership failure observable
    // without performing a redundant first statistics calculation. The full
    // Linear-vs-Exponential two-computation + archive round-trip remains covered
    // by stats.same-component-isolation-restore.contract.spec.js.
    regressionA.value = 'linear';
    const sentinelA = document.createElement('div');
    sentinelA.setAttribute('data-scatter-stats-owner-sentinel', 'tab-a');
    sentinelA.textContent = 'Tab A statistics target';
    resultsA.replaceChildren(sentinelA);

    main.tabs.handleAddTabClick();
    await settleScatterOwner();
    await activateWorkspace('scatter');
    await ensureEmptyDuplicateTab();

    const tabB = main.session.getActiveTab();
    expect(tabB?.type).toBe('scatter');
    expect(tabB?.id).not.toBe(tabA?.id);

    await loadScatterSeedAndComputeStats(scatterComponent, 'exponential');

    const sessionB = scatterComponent.__testHooks?.getSession?.(tabB?.id);
    const payloadB = scatterComponent.getPayload();
    const resultsB = document.getElementById('scatterStatsResults');
    expect(payloadB?.config?.stats?.regressionMode).toBe('exponential');
    expect(payloadB?.config?.stats?.precomputedStats).toBeTruthy();
    expect(resultsB?.querySelector('.stats-table-card, .stats-report-panel, table')).toBeTruthy();
    expect(sessionB?.refs?.root?.contains?.(resultsB)).toBe(true);
    expect(sessionB?.refs?.statsResults).toBe(resultsB);
    expect(resultsB).not.toBe(resultsA);

    // Tab B must not have rendered into the inactive tab A projection.
    expect(resultsA.querySelector('[data-scatter-stats-owner-sentinel="tab-a"]')).toBe(sentinelA);
    expect(resultsA.querySelector('.stats-table-card, .stats-report-panel, table')).toBeNull();
    expect(sessionA?.refs?.statsResults).not.toBe(resultsB);
  });

  test('same-component scatter tabs preserve rendered regression overlays after activation', async () => {
    await activateWorkspace('scatter');

    const scatterComponent = window.Components?.scatter;
    const main = window.Main;
    expect(scatterComponent).toBeTruthy();
    expect(main?.tabs).toBeTruthy();

    await loadScatterSeedAndComputeStats(scatterComponent);
    const tabA = main.session.getActiveTab();
    await enableScatterRegressionOverlays();
    let counts = await waitForScatterRegressionOverlays();
    expect(counts.trend).toBeGreaterThan(0);
    expect(counts.confidence).toBeGreaterThan(0);
    expect(counts.prediction).toBeGreaterThan(0);
    main.session.persistActiveTabState(tabA, {
      workspaces: main.components.registry,
      previews: main.previews,
      reason: 'test-scatter-overlay-persist-a'
    });

    main.tabs.handleAddTabClick();
    await settleScatterOwner();
    await activateWorkspace('scatter');
    await ensureEmptyDuplicateTab();
    await loadScatterSeedAndComputeStats(scatterComponent);
    const tabB = main.session.getActiveTab();
    expect(tabB?.id).not.toBe(tabA?.id);

    const switchToB = main.tabs.activateTab(tabB.id, { reason: 'test-scatter-overlay-switch-b' });
    if(switchToB && typeof switchToB.then === 'function'){
      await switchToB;
    }
    await awaitScatterReadyForTest('scatter-overlay-switch-b-ready');

    const switchToA = main.tabs.activateTab(tabA.id, { reason: 'test-scatter-overlay-switch-a' });
    if(switchToA && typeof switchToA.then === 'function'){
      await switchToA;
    }
    await awaitScatterReadyForTest('scatter-overlay-switch-a-ready');

    expect(document.getElementById('scatterShowLine').checked).toBe(true);
    expect(document.getElementById('scatterShowPlotStats').checked).toBe(true);
    expect(document.getElementById('scatterShowCI').checked).toBe(true);
    expect(document.getElementById('scatterShowPI').checked).toBe(true);
    counts = await waitForScatterRegressionOverlays();
    expect(counts.trend).toBeGreaterThan(0);
    expect(counts.confidence).toBeGreaterThan(0);
    expect(counts.prediction).toBeGreaterThan(0);
  });

  test('same-component scatter tabs preserve independent graph types', async () => {
    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    try{
      await activateWorkspace('scatter');

      const scatterComponent = window.Components?.scatter;
      const main = window.Main;
      expect(scatterComponent).toBeTruthy();
      expect(main?.tabs).toBeTruthy();

      const payloadA = createSeedPayload(scatterComponent);
      payloadA.config = payloadA.config || {};
      payloadA.config.graphType = 'scatter';
      payloadA.config.viewMode = '2d';
      payloadA.config.title = 'Scatter plot';
      payloadA.config.xLabel = 'X title';
      payloadA.config.yLabel = 'Y title';
      payloadA.config.showLine = false;
      payloadA.config.showSignificantLabels = false;
      scatterComponent.loadFromPayload(payloadA, { source: 'test-graph-type-scatter' });
      await settleScatterOwner();

      const tabA = main.session.getActiveTab();
      expect(tabA?.type).toBe('scatter');
      expect(document.getElementById('scatterGraphType').value).toBe('scatter');
      expect(document.getElementById('scatterShowLine').checked).toBe(false);
      main.session.persistActiveTabState(tabA, {
        workspaces: main.components.registry,
        previews: main.previews,
        reason: 'test-graph-type-persist-scatter'
      });
      expect(tabA.payload?.config?.graphType).toBe('scatter');
      expect(tabA.payload?.config?.showLine).toBe(false);

      main.tabs.handleAddTabClick();
      await settleScatterOwner();
      await activateWorkspace('scatter');

      const duplicatePrompt = document.getElementById('duplicatePrompt');
      if(duplicatePrompt && !duplicatePrompt.hasAttribute('hidden')){
        const emptyButton = document.getElementById('duplicateEmpty');
        expect(emptyButton).toBeTruthy();
        emptyButton.click();
        await settleScatterOwner();
      }

      const tabB = main.session.getActiveTab();
      expect(tabB?.type).toBe('scatter');
      expect(tabB?.id).not.toBe(tabA.id);

      scatterComponent.loadFromPayload(createVolcanoPayload(scatterComponent), { source: 'test-graph-type-volcano' });
      await settleScatterOwner();
      expect(document.getElementById('scatterGraphType').value).toBe('volcano');
      expect(document.getElementById('scatterSignificantOptions').hidden).toBe(false);
      expect(document.getElementById('scatterShowSignificantLabels').disabled).toBe(false);
      main.session.persistActiveTabState(tabB, {
        workspaces: main.components.registry,
        previews: main.previews,
        reason: 'test-graph-type-persist-volcano'
      });
      expect(tabB.payload?.config?.graphType).toBe('volcano');

      const switchToA = main.tabs.activateTab(tabA.id, { reason: 'test-graph-type-switch-scatter' });
      if(switchToA && typeof switchToA.then === 'function'){
        await switchToA;
      }
      await settleScatterOwner();
      expect(tabA.payload?.config?.showLine).toBe(false);
      expect(document.getElementById('scatterGraphType').value).toBe('scatter');
      expect(document.getElementById('scatterSignificantOptions').hidden).toBe(true);
      expect(document.getElementById('scatterShowLine').checked).toBe(false);
      expect(scatterComponent.getPayload()?.config?.graphType).toBe('scatter');
      expect(scatterComponent.getPayload()?.config?.showLine).toBe(false);

      const switchToB = main.tabs.activateTab(tabB.id, { reason: 'test-graph-type-switch-volcano' });
      if(switchToB && typeof switchToB.then === 'function'){
        await switchToB;
      }
      await settleScatterOwner();
      expect(document.getElementById('scatterGraphType').value).toBe('volcano');
      expect(document.getElementById('scatterSignificantOptions').hidden).toBe(false);
      expect(scatterComponent.getPayload()?.config?.graphType).toBe('volcano');

      const hookErrors = consoleErrorSpy.mock.calls.filter(call => String(call[0] || '').includes('workspaceTabs hook error'));
      expect(hookErrors).toHaveLength(0);
    }finally{
      consoleErrorSpy.mockRestore();
    }
  });
});
