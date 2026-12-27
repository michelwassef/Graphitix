const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { activateToolbarSection, selectReplicateMode, clickExampleButton } = require('../helpers/uiDriver');
const { saveWorkspaceArchive, openWorkspaceArchive } = require('../helpers/archiveDriver');
const pageErrors = new WeakMap();
test.beforeEach(({ page }) => {
  const errors = [];
  pageErrors.set(page, errors);
  page.on('pageerror', error => errors.push(error.message));
});
test.afterEach(({ page }) => {
  expect(pageErrors.get(page)).toEqual([]);
});

async function open(page, type) {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type, pageId: `${type}Page` }, { first: true, loadExample: true });
  await waitForComponentOwnerReady(page, type, { requireIdle: true });
}

async function refuseScientificAdmission(page, gesture) {
  await page.evaluate(() => {
    const session=Main.session, owner=session.getActiveTab(), commit=session.commitTabPayload;
    let attempts=0;
    session.commitTabPayload=function(tab,payload,meta){
      if(tab===owner && meta?.scientificSettings){attempts++;return false;}
      return commit.call(this,tab,payload,meta);
    };
    window.restoreScientificAdmission=()=>{
      session.commitTabPayload=commit;
      delete window.restoreScientificAdmission;
      return attempts;
    };
  });
  let attempts;
  try { await gesture(); }
  finally { attempts=await page.evaluate(()=>window.restoreScientificAdmission()); }
  expect(attempts).toBe(1);
}

for(const type of ['line','scatter','box']){
  test(`${type} decision levels use the scientific owner transaction`,async({page},info)=>{
    test.setTimeout(180000);
    await open(page,type);
    const root=page.locator(`#${type}Page:not([hidden])`);
    const alpha=root.locator('[data-stats-inference-key="alpha"]');
    const ready=()=>waitForComponentOwnerReady(page,type,{requireMountedRoot:true,requireIdle:true});
    const compute=async()=>{
      await root.locator(`#${type}ComputeStats`).click();
      await expect(root.locator(`#${type}StatsStatus`)).toContainText('Statistics up to date',{timeout:60000});
      await ready();
    };
    const read=()=>page.evaluate(()=>{
      const tab=Main.session.getActiveTab();
      return {data:tab.payload.data,inference:tab.payload.meta?.statsInference??null,
        runtime:Shared.statsInference.captureTabState(tab),
        effective:Shared.statsInference.getState({tab}),stats:tab.payload.config.stats,
        revision:tab.userRevision,history:Shared.undoManager.getTabHistoryInfo(tab.id)};
    });
    const edit=async value=>{await alpha.fill(String(value));await alpha.press('Tab');await ready();};
    await compute();
    const before=await read();
    expect(before.effective.alpha).toBe(.05);
    await refuseScientificAdmission(page,()=>edit(.02));
    expect(await read()).toEqual(before);
    await expect(alpha).toHaveValue('0.05');
    await page.evaluate(()=>{
      const owner = Main.session.getActiveTab();
      const publications = [];
      const observe = phase => publications.push({
        phase, persisted: owner.payload.meta?.statsInference ?? null,
        runtime: Shared.statsInference.captureTabState(owner),
        revision: owner.userRevision, history: Shared.undoManager.getTabHistoryInfo(owner.id)
      });
      const documentChanged = event => {
        if(event.detail.details?.tabId === owner.id && event.detail.details.userRevisionAdvanced === true){
          observe('document');
        }
      };
      const inferenceChanged = event => {
        if(event.detail.tabId === owner.id) observe('inference');
      };
      window.addEventListener('graphitix:document-state-change',documentChanged);
      window.addEventListener('stats:inference-change',inferenceChanged);
      window.readScientificPublications = () => publications.splice(0);
      window.stopScientificPublications = () => {
        window.removeEventListener('graphitix:document-state-change',documentChanged);
        window.removeEventListener('stats:inference-change',inferenceChanged);
        delete window.readScientificPublications;
        delete window.stopScientificPublications;
      };
    });
    const expectPublished = async endpoint => {
      const expected = {persisted: endpoint.inference, runtime: endpoint.runtime,
        revision: endpoint.revision, history: endpoint.history};
      expect(await page.evaluate(()=>window.readScientificPublications())).toEqual([
        {phase:'document',...expected},{phase:'inference',...expected}
      ]);
    };
    await edit(.02);
    const accepted=await read();
    expect(accepted.inference).toEqual({schemaVersion:1,alpha:.02,targetFdr:before.effective.targetFdr});
    expect(accepted.runtime).toEqual(accepted.inference);
    expect(accepted.data).toEqual(before.data);
    expect(accepted.revision).toBe(before.revision+1);
    expect(accepted.history.stackLength).toBe(before.history.stackLength+1);
    await expectPublished(accepted);
    expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
    await ready();
    const undone=await read();
    expect(undone.inference).toEqual(before.inference);
    expect(undone.runtime).toEqual(before.runtime);
    await expect(alpha).toHaveValue('0.05');
    await expectPublished(undone);
    expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
    await ready();
    const redone=await read();
    expect(redone.inference).toEqual(accepted.inference);
    expect(redone.runtime).toEqual(accepted.runtime);
    await expect(alpha).toHaveValue('0.02');
    await expectPublished(redone);
    await page.evaluate(()=>window.stopScientificPublications());
    await compute();
    const calculated=await read();
    const archive=info.outputPath(type+'-inference.graph');
    await saveWorkspaceArchive(page,archive,{scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE'});
    await openWorkspaceArchive(page,archive,{componentType:type});
    await ready();
    const reopened=await read();
    expect(reopened.inference).toEqual(calculated.inference);
    expect(reopened.runtime).toEqual(calculated.runtime);
    expect(reopened.data).toEqual(calculated.data);
    expect(reopened.stats).toEqual(calculated.stats);
    await expect(root.locator(`#${type}StatsStatus`)).toContainText('Statistics up to date');
    await expect(alpha).toHaveValue('0.02');
  });
}

test('Survival scientific settings and advice admit the complete owner endpoint',async({page},info)=>{
  test.setTimeout(180000);
  await open(page,'survival');
  const root=page.locator('#survivalPage:not([hidden])');
  const ready=()=>waitForComponentOwnerReady(page,'survival',{requireMountedRoot:true,requireIdle:true});
  await page.evaluate(()=>{
    const tab=Main.session.getActiveTab(),owner=Components.survival.__testHooks.getSession(tab.id);
    const data=owner.managers.hot.getData().filter(row=>row[0]!=null&&String(row[0]).trim()!=='')
      .map((row,index)=>[row[0],row[1],row[2],row[3]??null,index+1]);
    owner.managers.hot.loadData(data,{source:'scientific-survival-fixture',recordUndo:true});
  });
  await ready();
  const read=()=>page.evaluate(()=>{
    const tab=Main.session.getActiveTab(),owner=Components.survival.__testHooks.getSession(tab.id),config=tab.payload.config;
    return {settings:{showHazardRatios:config.showHazardRatios,fitCoxModel:config.fitCoxModel,pairwiseCorrection:config.pairwiseCorrection,covariateSettings:config.covariateSettings,advisor:config.advisor},
      runtime:{showHazardRatios:owner.state.controls.showHazardRatios,fitCoxModel:owner.state.controls.fitCoxModel,pairwiseCorrection:owner.state.pairwiseCorrection,covariateSettings:owner.state.covariateSettings,advisor:owner.advisor},
      inference:tab.payload.meta?.statsInference??null,liveInference:Shared.statsInference.captureTabState(tab),
      stats:tab.payload.stats,liveStats:owner.results.stats,panels:config.statsPanels,data:tab.payload.data,revision:tab.userRevision,history:Shared.undoManager.getTabHistoryInfo(tab.id)};
  });
  const compute=async()=>{
    await root.locator('#survivalComputeStats').click();
    await expect.poll(async()=>!!(await read()).stats?.analysisSignature).toBe(true);
    await ready();
  };
  const cox=root.locator('#survivalFitCox');
  const correction=root.locator('#survivalPairwiseCorrection');
  await compute();
  const before=await read();
  expect(before.runtime).toEqual(before.settings);
  await refuseScientificAdmission(page,async()=>{await cox.click();await ready();});
  expect(await read()).toEqual(before);
  await expect(cox).toBeChecked({checked:before.settings.fitCoxModel});
  await cox.setChecked(!before.settings.fitCoxModel);
  await ready();
  const changed=await read();
  expect(changed.settings.fitCoxModel).toBe(!before.settings.fitCoxModel);
  expect(changed.runtime).toEqual(changed.settings);
  expect(changed.stats).toBeNull();
  expect(changed.liveStats).toBeNull();
  expect(changed.revision).toBe(before.revision+1);
  expect(changed.history.stackLength).toBe(before.history.stackLength+1);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  await ready();
  expect((await read()).settings).toEqual(before.settings);
  expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
  await ready();
  expect((await read()).settings).toEqual(changed.settings);
  await cox.check();await ready();
  const covariate=root.locator('#survivalCovariateToggle-4');
  await expect(covariate).toBeEnabled();
  const beforeCovariate=await read();
  await refuseScientificAdmission(page,async()=>{await covariate.click();await ready();});
  expect(await read()).toEqual(beforeCovariate);
  await expect(covariate).not.toBeChecked();
  await covariate.check();await ready();
  expect((await read()).settings.covariateSettings['4']).toEqual({type:'baseline',enabled:true});
  await compute();
  const beforeCorrection=await read();
  const target=beforeCorrection.settings.pairwiseCorrection==='holm'?'bh':'holm';
  await refuseScientificAdmission(page,async()=>{await correction.selectOption(target);await ready();});
  expect(await read()).toEqual(beforeCorrection);
  await correction.selectOption(target);await ready();
  expect((await read()).settings.pairwiseCorrection).toBe(target);
  const advisor=root.locator('.stats-advisor');
  await advisor.locator('.stats-advisor__toggle').click();
  await advisor.locator('input[data-advisor-question="survival-advisor-analysisFocus"][value="describe"]').check();
  await ready();
  const apply=advisor.getByRole('button',{name:'Apply recommendation'});
  const beforeAdvice=await read();
  await refuseScientificAdmission(page,async()=>{await apply.click();await ready();});
  expect(await read()).toEqual(beforeAdvice);
  await apply.click();await ready();
  const advised=await read();
  expect(advised.settings).toMatchObject({fitCoxModel:false,showHazardRatios:false,covariateSettings:beforeAdvice.settings.covariateSettings,advisor:{lastApplied:{fitCoxModel:false,showHazardRatios:false}}});
  expect(advised.runtime).toEqual(advised.settings);
  expect(advised.revision).toBe(beforeAdvice.revision+1);
  expect(advised.history.stackLength).toBe(beforeAdvice.history.stackLength+1);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);await ready();
  expect((await read()).settings).toEqual(beforeAdvice.settings);
  expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);await ready();
  expect((await read()).settings).toEqual(advised.settings);
  const alpha=root.locator('[data-stats-inference-key="alpha"]');
  const beforeAlpha=await read();
  const editAlpha=async()=>{await alpha.fill('0.02');await alpha.press('Tab');await ready();};
  await refuseScientificAdmission(page,editAlpha);
  expect(await read()).toEqual(beforeAlpha);
  await editAlpha();
  expect((await read()).inference).toMatchObject({alpha:.02});
  await compute();
  const final=await read();
  const archive=info.outputPath('survival-scientific-owner.graph');
  await saveWorkspaceArchive(page,archive,{scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE'});
  await openWorkspaceArchive(page,archive,{componentType:'survival'});await ready();
  const reopened=await read();
  for(const key of ['settings','runtime','inference','liveInference','stats','liveStats','panels','data']) expect(reopened[key]).toEqual(final[key]);
});

test('Pie scientific settings and advice admit the complete owner endpoint',async({page},info)=>{
  test.setTimeout(180000);
  await open(page,'pie');
  const root=page.locator('#piePage:not([hidden])');
  const ready=()=>waitForComponentOwnerReady(page,'pie',{requireMountedRoot:true,requireIdle:true});
  const read=()=>page.evaluate(()=>{
    const tab=Main.session.getActiveTab(),owner=Components.pie.__testHooks.getSession(tab.id);
    const keys=['scope','test','correction','sparseThreshold','yatesCorrection','referenceColumn','valueColumn','expectedColumn','selectionInitialized','customPairs'];
    const pick=value=>Object.fromEntries(keys.map(key=>[key,value[key]]));
    const stats=tab.payload.config.stats;
    return {recipe:{...pick(stats),selectedColumns:stats.selectedColumns},
      runtime:{...pick(owner.state.stats),selectedColumns:owner.state.stats.selectedCols},
      stats,advisor:owner.advisor,results:owner.results.statsPanelModel,
      inference:tab.payload.meta?.statsInference??null,decision:Shared.statsInference.captureTabState(tab),
      data:tab.payload.data,revision:tab.userRevision,history:Shared.undoManager.getTabHistoryInfo(tab.id)};
  });
  const compute=async()=>{
    await root.locator('#pieComputeStats').click();
    await expect(root.locator('#pieStatsStatus')).toContainText('Statistics up to date');
    await ready();
    expect((await read()).stats.lastRunSignature).toBeTruthy();
  };
  await root.getByLabel('Comparison scope',{exact:true}).selectOption('all');
  await ready();
  await root.getByLabel('Choose test',{exact:true}).selectOption('chi-square');
  await ready();
  await compute();
  const method=root.getByLabel('Choose test',{exact:true});
  const editMethod=async()=>{await method.selectOption('g-test');await ready();};
  const before=await read();
  expect(before.runtime).toEqual(before.recipe);
  await refuseScientificAdmission(page,editMethod);
  expect(await read()).toEqual(before);
  await expect(method).toHaveValue('chi-square');
  await editMethod();
  const accepted=await read();
  expect(accepted.runtime).toEqual(accepted.recipe);
  expect(accepted.recipe.test).toBe('g-test');
  expect(accepted.stats.lastRunSignature).toBeNull();
  expect(accepted.results).toEqual({resultsModel:null,reportModel:null});
  expect(accepted.data).toEqual(before.data);
  expect(accepted.revision).toBe(before.revision+1);
  expect(accepted.history.stackLength).toBe(before.history.stackLength+1);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);await ready();
  expect((await read()).recipe).toEqual(before.recipe);
  expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);await ready();
  expect((await read()).recipe).toEqual(accepted.recipe);
  await compute();
  const checkbox=root.locator(`#pieStatCol${accepted.recipe.selectedColumns[0]}`);
  const beforeSelection=await read();
  await refuseScientificAdmission(page,async()=>{await checkbox.click();await ready();});
  expect(await read()).toEqual(beforeSelection);
  await expect(checkbox).toBeChecked();
  await checkbox.uncheck();await ready();
  expect((await read()).recipe.selectedColumns).toEqual(beforeSelection.recipe.selectedColumns.slice(1));
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);await ready();
  expect((await read()).recipe).toEqual(beforeSelection.recipe);
  const advisor=root.locator('.stats-advisor');
  await advisor.locator('.stats-advisor__toggle').click();
  for(const [key,value] of [['objective','compare'],['scope','all'],['sparse','no']]){
    await advisor.locator(`input[data-advisor-question="pie-advisor-${key}"][value="${value}"]`).check();
  }
  await ready();
  const apply=advisor.getByRole('button',{name:'Apply recommendation'});
  await expect(apply).toBeEnabled();
  const beforeAdvice=await read();
  await refuseScientificAdmission(page,async()=>{await apply.click();await ready();});
  expect(await read()).toEqual(beforeAdvice);
  await apply.click();await ready();
  const advised=await read();
  expect(advised.recipe).toMatchObject({scope:'all',test:'auto',correction:'none'});
  expect(advised.runtime).toEqual(advised.recipe);
  expect(advised.advisor).toEqual(beforeAdvice.advisor);
  expect(advised.revision).toBe(beforeAdvice.revision+1);
  expect(advised.history.stackLength).toBe(beforeAdvice.history.stackLength+1);
  const alpha=root.locator('[data-stats-inference-key="alpha"]');
  const beforeAlpha=await read();
  const editAlpha=async()=>{await alpha.fill('0.02');await alpha.press('Tab');await ready();};
  await refuseScientificAdmission(page,editAlpha);
  expect(await read()).toEqual(beforeAlpha);
  await editAlpha();
  expect((await read()).inference).toMatchObject({alpha:.02});
  await compute();
  const final=await read();
  const archive=info.outputPath('pie-scientific-owner.graph');
  await saveWorkspaceArchive(page,archive,{scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE'});
  await openWorkspaceArchive(page,archive,{componentType:'pie'});await ready();
  const reopened=await read();
  for(const key of ['recipe','runtime','stats','advisor','results','inference','decision','data']) expect(reopened[key]).toEqual(final[key]);
});

test('Venn scientific settings atomically own universe, parsing and inference', async ({page}, info) => {
  test.setTimeout(180000);
  await open(page, 'venn');
  const root = page.locator('#vennPage:not([hidden])');
  const ready = () => waitForComponentOwnerReady(page, 'venn', {requireMountedRoot: true, requireIdle: true});
  const universe = root.locator('#totalGenes');
  if(!(await universe.isVisible())) await root.locator('#significanceSection summary').click();
  const read = () => page.evaluate(() => {
    const tab = Main.session.getActiveTab();
    const owner = Components.venn.__testHooks.getSession(tab.id);
    return {
      settings: {totalGenes: tab.payload.analysis.totalGenes, caseSensitive: tab.payload.config.caseSensitive},
      live: {totalGenes: owner.state.snapshot.payload.analysis.totalGenes,
        caseSensitive: owner.state.snapshot.payload.config.caseSensitive},
      significance: tab.payload.analysis.lastSignificance,
      liveSignificance: owner.results.lastSignificance,
      panel: tab.payload.analysis.significancePanelModel,
      inference: tab.payload.meta?.statsInference ?? null,
      liveInference: Shared.statsInference.captureTabState(tab),
      data: tab.payload.data, revision: tab.userRevision,
      history: Shared.undoManager.getTabHistoryInfo(tab.id)
    };
  });
  const compute = async () => {
    await root.locator('#calcSignificance').click();
    await expect.poll(async () => !!(await read()).significance).toBe(true);
    await ready();
  };
  await universe.fill('25000');
  await ready();
  await compute();
  const before = await read();
  expect(before.live).toEqual(before.settings);
  expect(before.liveSignificance).toEqual(before.significance);
  const editUniverse = async () => { await universe.fill('25001'); await ready(); };
  await refuseScientificAdmission(page, editUniverse);
  expect(await read()).toEqual(before);
  await expect(universe).toHaveValue('25000');
  await editUniverse();
  const changed = await read();
  expect(changed.settings.totalGenes).toBe('25001');
  expect(changed.live).toEqual(changed.settings);
  expect(changed.significance).toBeNull();
  expect(changed.liveSignificance).toBeNull();
  expect(changed.data).toEqual(before.data);
  expect(changed.revision).toBe(before.revision + 1);
  expect(changed.history.stackLength).toBe(before.history.stackLength + 1);
  expect(await page.evaluate(() => Shared.undoManager.undo())).toBe(true);
  await ready();
  await expect(universe).toHaveValue('25000');
  expect((await read()).settings).toEqual(before.settings);
  expect(await page.evaluate(() => Shared.undoManager.redo())).toBe(true);
  await ready();
  await expect(universe).toHaveValue('25001');
  await compute();
  const caseControl = root.locator('#caseSensitive');
  const beforeCase = await read();
  const editCase = async () => { await caseControl.click(); await ready(); };
  await refuseScientificAdmission(page, editCase);
  expect(await read()).toEqual(beforeCase);
  expect(await caseControl.isChecked()).toBe(beforeCase.settings.caseSensitive);
  await editCase();
  expect(await caseControl.isChecked()).toBe(!beforeCase.settings.caseSensitive);
  const caseChanged = await read();
  expect(caseChanged.settings.caseSensitive).toBe(!beforeCase.settings.caseSensitive);
  expect(caseChanged.live).toEqual(caseChanged.settings);
  expect(caseChanged.significance).toBeNull();
  expect(caseChanged.history.stackLength).toBe(beforeCase.history.stackLength + 1);
  expect(await page.evaluate(() => Shared.undoManager.undo())).toBe(true);
  await ready();
  expect((await read()).settings).toEqual(beforeCase.settings);
  const alpha = root.locator('[data-stats-inference-key="alpha"]');
  const beforeAlpha = await read();
  const editAlpha = async () => { await alpha.fill('0.02'); await alpha.press('Tab'); await ready(); };
  await refuseScientificAdmission(page, editAlpha);
  expect(await read()).toEqual(beforeAlpha);
  await editAlpha();
  expect((await read()).inference).toMatchObject({alpha: 0.02});
  await compute();
  const final = await read();
  const archive = info.outputPath('venn-scientific-owner.graph');
  await saveWorkspaceArchive(page, archive, {scope: 'workspace', snapshotKind: 'document-snapshot', compression: 'STORE'});
  await openWorkspaceArchive(page, archive, {componentType: 'venn'});
  await ready();
  const reopened = await read();
  for(const key of ['settings', 'live', 'significance', 'liveSignificance', 'panel', 'inference', 'liveInference', 'data']){
    expect(reopened[key]).toEqual(final[key]);
  }
});

test('ROC ordinary scientific settings own root stats and independent inference history',async({page},info)=>{
  test.setTimeout(180000);
  await open(page,'roc');
  const root=page.locator('#rocPage:not([hidden])');
  const ready=()=>waitForComponentOwnerReady(page,'roc',{requirePublished:true,requireIdle:true});
  const compute=async()=>{
    await root.locator('#rocComputeStats').click();
    await expect(root.locator('#rocStatsStatus')).toContainText('Calculated results are current',{timeout:60000});
    await ready();
  };
  const read=()=>page.evaluate(()=>{
    const tab=Main.session.getActiveTab(),owner=Components.roc.__testHooks.getSession(tab.id);
    const keys=['singleRocPMethod','diffMethod','intervalSettings','resamplingIterations','resamplingSeed','compareSelection'];
    const pick=value=>Object.fromEntries(keys.map(key=>[key,value[key]]));
    return {data:tab.payload.data,settings:pick(tab.payload.stats),runtime:pick(owner.state),
      stats:tab.payload.stats,results:owner.results,
      inference:tab.payload.meta?.statsInference??null,decision:Shared.statsInference.captureTabState(tab),
      revision:tab.userRevision,history:Shared.undoManager.getTabHistoryInfo(tab.id)};
  });
  await root.locator('#rocSinglePMethod').selectOption('auto');
  await ready();
  await compute();
  const edits=[
    ['#rocConfidenceLevel','90','', 'intervalSettings',value=>expect(value.confidenceLevel).toBe(.9)],
    ['#rocAucCiMethod','normal','logit','intervalSettings',value=>expect(value.aucCiMethod).toBe('normal')],
    ['#rocDiffMethod','bootstrap','delong','diffMethod',value=>expect(value).toBe('bootstrap')],
    ['#rocResamplingIterations','1000',null,'resamplingIterations',value=>expect(value).toBe(1000)],
    ['#rocResamplingSeed','123',null,'resamplingSeed',value=>expect(value).toBe(123)],
    ['[data-stats-inference-key="alpha"]','0.02','0.05',null,value=>expect(value.alpha).toBe(.02)]
  ];
  for(const [selector,value,expectedPrevious,key,assertValue] of edits){
    const field=root.locator(selector),previous=await field.inputValue();
    if(expectedPrevious!==null) expect(previous).toBe(expectedPrevious);
    const gesture=async()=>{
      if(await field.evaluate(node=>node.tagName==='SELECT')) await field.selectOption(value);
      else {await field.fill(value);await field.press('Tab');}
      await ready();
    };
    const before=await read();
    expect(before.runtime).toEqual(before.settings);
    expect(before.stats.singleCurveInference).not.toBeNull();
    await refuseScientificAdmission(page,gesture);
    expect(await read()).toEqual(before);
    await expect(field).toHaveValue(previous);
    await gesture();
    const accepted=await read();
    expect(accepted.runtime).toEqual(accepted.settings);
    assertValue(key?accepted.settings[key]:accepted.inference);
    expect(accepted.stats.singleCurveInference).toBeNull();
    expect(accepted.data).toEqual(before.data);
    expect(accepted.revision).toBe(before.revision+1);
    expect(accepted.history.stackLength).toBe(before.history.stackLength+1);
    expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
    await ready();
    const undone=await read();
    expect(undone.settings).toEqual(before.settings);
    expect(undone.runtime).toEqual(before.runtime);
    expect(undone.inference).toEqual(before.inference);
    await expect(field).toHaveValue(previous);
    expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
    await ready();
    const redone=await read();
    expect(redone.settings).toEqual(accepted.settings);
    expect(redone.runtime).toEqual(accepted.runtime);
    expect(redone.inference).toEqual(accepted.inference);
    await expect(field).toHaveValue(value);
    await compute();
  }
  const calculated=await read();
  expect(calculated.settings.intervalSettings.confidenceLevel).toBe(.9);
  expect(calculated.inference.alpha).toBe(.02);
  const archive=info.outputPath('roc-scientific-settings.graph');
  await saveWorkspaceArchive(page,archive,{scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE'});
  await openWorkspaceArchive(page,archive,{componentType:'roc'});
  await ready();
  const reopened=await read();
  expect(reopened.stats).toEqual(calculated.stats);
  expect(reopened.results).toEqual(calculated.results);
  expect(reopened.runtime).toEqual(calculated.runtime);
  expect(reopened.inference).toEqual(calculated.inference);
  expect(reopened.data).toEqual(calculated.data);
});

test('ROC classification edits atomically own both outcome classes and score direction',async({page},info)=>{
  test.setTimeout(180000);
  await open(page,'roc');
  const root=page.locator('#rocPage:not([hidden])');
  const ready=()=>waitForComponentOwnerReady(page,'roc',{requirePublished:true,requireIdle:true});
  const compute=async()=>{
    await root.locator('#rocComputeStats').click();
    await expect(root.locator('#rocStatsStatus')).toContainText('Calculated results are current',{timeout:60000});
    await ready();
  };
  const read=()=>page.evaluate(()=>{
    const tab=Main.session.getActiveTab(),owner=Components.roc.__testHooks.getSession(tab.id);
    const pick=value=>Object.fromEntries(['positiveClass','negativeClass','scoreDirection'].map(key=>[key,value[key]]));
    return {data:tab.payload.data,settings:pick(tab.payload.config),runtime:pick(owner.state),
      stats:tab.payload.stats,results:owner.results,revision:tab.userRevision,
      history:Shared.undoManager.getTabHistoryInfo(tab.id)};
  });
  await root.locator('#rocSinglePMethod').selectOption('auto');
  await ready();
  await compute();
  const initial=await read();
  const selectedClass=String(initial.settings.negativeClass);
  const classField=root.locator('#rocPositiveClass');
  const direction=root.locator('#rocScoreDirection');
  const assertControls=async expected=>{
    await expect(classField.locator('option:checked')).toHaveText(String(expected.positiveClass));
    await expect(direction).toHaveValue(expected.scoreDirection);
  };
  const nextDirection=initial.settings.scoreDirection==='higher'?'lower':'higher';
  for(const [gesture,expected] of [
    [()=>classField.selectOption({label:selectedClass}),
      {...initial.settings,positiveClass:initial.settings.negativeClass,negativeClass:initial.settings.positiveClass}],
    [()=>direction.selectOption(nextDirection),
      {...initial.settings,positiveClass:initial.settings.negativeClass,negativeClass:initial.settings.positiveClass,scoreDirection:nextDirection}]
  ]){
    const before=await read();
    expect(before.runtime).toEqual(before.settings);
    await refuseScientificAdmission(page,async()=>{await gesture();await ready();});
    expect(await read()).toEqual(before);
    await assertControls(before.settings);
    await gesture();
    await ready();
    const accepted=await read();
    expect(accepted.settings).toEqual(expected);
    expect(accepted.runtime).toEqual(expected);
    expect(accepted.data).toEqual(before.data);
    expect(accepted.stats.singleCurveInference).toBeNull();
    expect(accepted.revision).toBe(before.revision+1);
    expect(accepted.history.stackLength).toBe(before.history.stackLength+1);
    expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
    await ready();
    await assertControls(before.settings);
    expect((await read()).settings).toEqual(before.settings);
    expect((await read()).runtime).toEqual(before.runtime);
    expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
    await ready();
    await assertControls(expected);
    expect((await read()).settings).toEqual(expected);
    await compute();
  }
  const calculated=await read();
  expect(calculated.stats.singleCurveInference.curves.map(curve=>curve.aucUncertainty.pValue))
    .toEqual(initial.stats.singleCurveInference.curves.map(curve=>curve.aucUncertainty.pValue));
  const archive=info.outputPath('roc-classification.graph');
  await saveWorkspaceArchive(page,archive,{scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE'});
  await openWorkspaceArchive(page,archive,{componentType:'roc'});
  await ready();
  const reopened=await read();
  expect(reopened.settings).toEqual(calculated.settings);
  expect(reopened.runtime).toEqual(calculated.runtime);
  expect(reopened.stats).toEqual(calculated.stats);
  expect(reopened.results).toEqual(calculated.results);
  expect(reopened.data).toEqual(calculated.data);
});

test('ROC comparison selection uses admitted scientific history and retains the selected physical curves',async({page},info)=>{
  test.setTimeout(180000);
  await open(page,'roc');
  const root=page.locator('#rocPage:not([hidden])');
  const ready=()=>waitForComponentOwnerReady(page,'roc',{requirePublished:true,requireIdle:true});
  const pair=root.locator('#rocCompareSelection');
  await page.evaluate(()=>{
    const tab=Main.session.getActiveTab();
    const hot=Shared.hot.getOwnedTable(tab);
    hot.loadData([['Label','A','B','C'],[0,.1,.4,.7],[1,.9,.6,.2],[0,.2,.3,.8],[1,.8,.7,.1]],
      {source:'edit',recordUndo:true});
    Components.roc.draw();
  });
  await ready();
  await expect(pair.locator('option')).toHaveCount(4);
  await page.evaluate(()=>Main.session.persistActiveTabState(Main.session.getActiveTab(),
    {reason:'roc-roles-fixture-checkpoint',captureLivePayload:true}));
  await ready();
  const read=()=>page.evaluate(()=>{
    const tab=Main.session.getActiveTab(),owner=Components.roc.__testHooks.getSession(tab.id);
    return {data:tab.payload.data,axes:tab.payload.sourceAxes,stats:tab.payload.stats,
      roles:tab.payload.config.rocAnalysisRoles,
      selection:owner.state.compareSelection,results:owner.results,
      revision:tab.userRevision,history:Shared.undoManager.getTabHistoryInfo(tab.id)};
  });
  const before=await read();
  const previous=await pair.inputValue();
  const choose=async()=>{await pair.selectOption({label:'B vs C'});await ready();};
  await refuseScientificAdmission(page,choose);
  expect(await read()).toEqual(before);
  await expect(pair).toHaveValue(previous);
  await choose();
  const selected=await read();
  expect(selected.revision).toBe(before.revision+1);
  expect(selected.history.stackLength).toBe(before.history.stackLength+1);
  expect(selected.data).toEqual(before.data);
  expect(selected.roles).toEqual({sourceIdentity:selected.axes.sourceId,outcomeColumnId:selected.axes.columnIds[0],
    comparisonColumnIds:selected.axes.columnIds.slice(2,4)});
  await expect(pair.locator('option:checked')).toHaveText('B vs C');
  const changeFirstColumn=()=>page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab())
    .spliceSourceColumns(1,1,false));
  expect(await changeFirstColumn()).toBe(true);
  await ready();
  await expect(pair.locator('option:checked')).toHaveText('B vs C');
  const removed=await read();
  expect(removed.axes.sourceId).toBe(selected.axes.sourceId);
  expect(removed.axes.columnIds.slice(0,3)).toEqual([
    selected.axes.columnIds[0],selected.axes.columnIds[2],selected.axes.columnIds[3]
  ]);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  await ready();
  await expect(pair.locator('option:checked')).toHaveText('B vs C');
  expect((await read()).axes.columnIds).toEqual(selected.axes.columnIds);
  // Retirement cannot silently select a different curve, even if its title
  // or ordinal matches. The same source history restores the dormant role.
  expect(await page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab())
    .spliceSourceColumns(2,1,false))).toBe(true);
  await ready();
  await expect(pair).toHaveValue('');
  expect((await read()).roles).toEqual(selected.roles);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  await ready();
  await expect(pair.locator('option:checked')).toHaveText('B vs C');
  // Outcome header text is presentation, not an outcome-role selector.
  await page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(0,0,'Outcome'));
  await ready();
  expect((await read()).roles).toEqual(selected.roles);
  await root.locator('#rocComputeStats').click();
  await expect(root.locator('#rocStatsStatus')).toContainText('Calculated results are current',{timeout:60000});
  await ready();
  const calculated=await read();
  // B ranks every positive above every negative (AUC 1), C ranks all
  // positives below all negatives (AUC 0). The ordered contrast is +1.
  expect(calculated.stats.compareResult.result.diff).toBeCloseTo(1,12);
  expect(JSON.parse(calculated.stats.analysisSignature).roleContext).toMatchObject({
    sourceIdentity:selected.axes.sourceId,outcomeColumnId:selected.axes.columnIds[0],
    scoreColumnIds:selected.axes.columnIds.slice(1,4)});
  const archive=info.outputPath('roc-physical-comparison.graph');
  const restored=await read();
  await saveWorkspaceArchive(page,archive,{scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE'});
  await openWorkspaceArchive(page,archive,{componentType:'roc'});
  await ready();
  await expect(pair.locator('option:checked')).toHaveText('B vs C');
  const reopened=await read();
  expect(reopened.axes).toEqual(restored.axes);
  expect(reopened.roles).toEqual(restored.roles);
  expect(reopened.data).toEqual(restored.data);
  expect(reopened.stats).toEqual(restored.stats);
});

test('box grouped FDR decisions preserve independent alpha and admitted analysis settings',async({page},info)=>{
  test.setTimeout(180000);
  await open(page,'box');
  await selectReplicateMode(page,'box','grouped');
  await clickExampleButton(page,'box');
  const ready=()=>waitForComponentOwnerReady(page,'box',{requirePublished:true,requireIdle:true});
  await ready();
  const root=page.locator('#boxPage:not([hidden])');
  await root.locator('#boxGroupedStatsAnalysis').selectOption('multipleComparisons');
  await root.locator('#boxGroupedComparisonScope').selectOption('groupsWithinCondition');
  await root.locator('#boxGroupedMultiplicityFamily').selectOption('global');
  await root.locator('#boxGroupedStatsCorrection').selectOption('bh');
  await ready();
  const fdr=root.locator('[data-stats-inference-key="targetFdr"]');
  await expect(fdr).toBeVisible();
  await expect(root.locator('[data-stats-inference-key="alpha"]')).toHaveCount(0);
  const read=()=>page.evaluate(()=>{
    const tab=Main.session.getActiveTab(),stats=tab.payload.config.stats;
    return {data:tab.payload.data,inference:tab.payload.meta?.statsInference??null,
      runtime:Shared.statsInference.captureTabState(tab),effective:Shared.statsInference.getState({tab}),stats,
      settings:{analysis:stats.groupedAnalysis,design:stats.groupedComparisonDesign,scope:stats.groupedComparisonScope,
        family:stats.groupedMultiplicityFamily,correction:stats.correction},
      revision:tab.userRevision,history:Shared.undoManager.getTabHistoryInfo(tab.id)};
  });
  const compute=async()=>{
    await root.locator('#boxComputeStats').click();
    await expect(root.locator('#boxStatsStatus')).toContainText('Statistics up to date',{timeout:60000});
    await ready();
  };
  const edit=async value=>{await fdr.fill(String(value));await fdr.press('Tab');await ready();};
  await compute();
  const before=await read();
  expect(before.effective).toMatchObject({alpha:.05,targetFdr:.05});
  expect(before.settings.correction).toBe('bh');
  await expect(root.locator('#statsResults')).toContainText('target FDR = 0.05');
  await refuseScientificAdmission(page,()=>edit(.1));
  expect(await read()).toEqual(before);
  await expect(fdr).toHaveValue('0.05');
  await edit(.1);
  const accepted=await read();
  expect(accepted.inference).toEqual({schemaVersion:1,alpha:.05,targetFdr:.1});
  expect(accepted.runtime).toEqual(accepted.inference);
  expect(accepted.settings).toEqual(before.settings);
  expect(accepted.data).toEqual(before.data);
  expect(accepted.revision).toBe(before.revision+1);
  expect(accepted.history.stackLength).toBe(before.history.stackLength+1);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  await ready();
  expect((await read()).inference).toEqual(before.inference);
  await expect(fdr).toHaveValue('0.05');
  expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
  await ready();
  expect((await read()).inference).toEqual(accepted.inference);
  await expect(fdr).toHaveValue('0.1');
  await compute();
  const calculated=await read();
  await expect(root.locator('#statsResults')).toContainText('target FDR = 0.1');
  const archive=info.outputPath('grouped-fdr.graph');
  await saveWorkspaceArchive(page,archive,{scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE'});
  await openWorkspaceArchive(page,archive,{componentType:'box'});
  await ready();
  const reopened=await read();
  expect(reopened.inference).toEqual(calculated.inference);
  expect(reopened.runtime).toEqual(calculated.runtime);
  expect(reopened.settings).toEqual(calculated.settings);
  expect(reopened.data).toEqual(calculated.data);
  expect(reopened.stats).toEqual(calculated.stats);
  await expect(fdr).toHaveValue('0.1');
});

for(const type of ['line','scatter']){
  test(`${type} advisor admits method, overlays and applied plan as one owner command`,async({page},info)=>{
    test.setTimeout(180_000);
    await open(page,type);
    const ready=()=>waitForComponentOwnerReady(page,type,{requireMountedRoot:true,requireIdle:true});
    const root=page.locator(`#${type}Page:not([hidden])`);
    const compute=async()=>{
      await root.locator(`#${type}ComputeStats`).click();
      await expect(root.locator(`#${type}StatsStatus`)).toContainText('Statistics up to date.',{timeout:60000});
      await ready();
    };
    await compute();
    const advisor=root.locator('.stats-advisor');
    await advisor.locator('.stats-advisor__toggle').click();
    if(type==='scatter') await advisor.locator('details.stats-advisor__model-options > summary').click();
    const questions=type==='line'?
      [['measurement','continuousNonNormal'],['analysisGoal','trend'],['trendShape','curved'],['detailLevel','intervals']]:
      [['analysisGoal','modelAndAssociation'],['regressionModel','quadratic'],['associationPreference','spearman'],['lineDetail','intervals']];
    for(const [key,value] of questions) await advisor.locator(`input[data-advisor-question="${type}-advisor-${key}"][value="${value}"]`).check();
    await ready();
    const read=()=>page.evaluate(type=>{
      const tab=Main.session.getActiveTab(),config=tab.payload.config;
      const owner=Components[type].__testHooks.getSession(tab.id);
      const line=type==='line', controls=line?owner.state.controls:owner.state.analysisSettings;
      const advisor=line?owner.state.advisorState:owner.advisor;
      const savedAdvisor=line?config.advisorState:config.stats.advisor;
      return {
        settings:{
          model:config.regression.mode,method:line?config.stats.controls.method:config.stats.statType,
          line:line?config.showTrendLine:config.showLine,
          ci:line?config.showConfidenceIntervals:config.showCI,
          pi:line?config.showPredictionIntervals:config.showPI,
          advisor:savedAdvisor.lastApplied??null,answers:savedAdvisor.answers
        },
        runtime:{
          model:controls.regressionMode,method:controls.statType,
          line:line?controls.showTrendLine:controls.showLine,
          ci:line?controls.showIntervals:controls.showCI,
          pi:line?controls.showPredictionIntervals:controls.showPI,
          advisor:advisor.lastApplied??null,answers:advisor.answers
        },
        data:tab.payload.data,results:line?config.regression.seriesSummaries:config.regression.summary,
        stats:config.stats,revision:tab.userRevision,history:Shared.undoManager.getTabHistoryInfo(tab.id)
      };
    },type);
    const apply=advisor.getByRole('button',{name:'Apply recommendation'});
    await expect(apply).toBeEnabled();
    const before=await read();
    expect(before.runtime).toEqual(before.settings);
    expect(before.settings.advisor).toBeNull();
    await refuseScientificAdmission(page,()=>apply.click());
    await ready();
    expect(await read()).toEqual(before);
    await apply.click();
    await ready();
    const accepted=await read();
    expect(accepted.settings).toMatchObject({model:'quadratic',method:'spearman',line:true,ci:true,pi:true,
      advisor:{regression:'quadratic',statsMethod:'spearman',showIntervals:true}});
    expect(accepted.runtime).toEqual(accepted.settings);
    expect(accepted.data).toEqual(before.data);
    expect(accepted.settings.answers).toEqual(before.settings.answers);
    expect(accepted.revision).toBe(before.revision+1);
    expect(accepted.history.stackLength).toBe(before.history.stackLength+1);
    await expect(root.locator(`#${type}RegressionMode`)).toHaveValue('quadratic');
    expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
    await ready();
    const undone=await read();
    expect(undone.settings).toEqual(before.settings);
    expect(undone.runtime).toEqual(before.runtime);
    expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
    await ready();
    const redone=await read();
    expect(redone.settings).toEqual(accepted.settings);
    expect(redone.runtime).toEqual(accepted.runtime);
    await compute();
    const calculated=await read();
    expect(calculated.results).toBeTruthy();
    if(type==='scatter'){
      const computed=calculated.stats.precomputedStats;
      expect(computed).toMatchObject({associationMethod:'spearman',regression:{mode:'quadratic'}});
      expect(computed.regression.coefficients).toHaveLength(3);
      expect(computed.regression.coefficients.every(Number.isFinite)).toBe(true);
      expect(calculated.results.mode).toBe('quadratic');
      expect(calculated.results.coefficients).toEqual(computed.regression.coefficients);
    }
    const archive=info.outputPath(type+'-advisor-owner.graph');
    await saveWorkspaceArchive(page,archive,{scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE'});
    await openWorkspaceArchive(page,archive,{componentType:type});
    await ready();
    const reopened=await read();
    expect(reopened.settings).toEqual(calculated.settings);
    expect(reopened.runtime).toEqual(calculated.runtime);
    expect(reopened.results).toEqual(calculated.results);
    if(type==='scatter') expect(reopened.stats.precomputedStats).toEqual(calculated.stats.precomputedStats);
    expect(reopened.data).toEqual(calculated.data);
    await expect(root.locator(`#${type}StatsStatus`)).toContainText('Statistics up to date.');
    await page.screenshot({path:info.outputPath('advised-result.png')});
  });
}

for (const scenario of [
  { name: 'Welch', count: 2, distribution: 'normal', paired: 'unpaired', previous: 'classic', expected: 'welch', report: /Welch/i },
  { name: 'Mann-Whitney', count: 2, distribution: 'nonnormal', paired: 'unpaired', previous: 'kolmogorovSmirnov', expected: 'mannWhitney', report: /Mann.W?hitney/i },
  { name: 'Wilcoxon', count: 2, distribution: 'nonnormal', paired: 'paired', previous: 'mannWhitney', expected: 'wilcoxonSignedRank', report: /Wilcoxon/i },
  { name: 'Friedman', count: 3, distribution: 'nonnormal', paired: 'paired', previous: 'kruskalWallis', expected: 'friedman', report: /Friedman/i },
  { name: 'Lognormal repeated-measures ANOVA', count: 3, distribution: 'lognormal', paired: 'paired', previous: 'kruskalWallis', expected: 'lognormalClassic', report: /Lognormal repeated-measures ANOVA/i }
]) {
  test(`Box ${scenario.name} advice applies and calculates the named test`, async ({ page }, info) => {
    test.setTimeout(120_000);
    await open(page, 'box');
    await page.evaluate(scenario => {
      const component = window.Components.box;
      const payload = component.getPayload();
      payload.data = [ ['A', 'B', 'C'], [1, 2, 4], [2, 4, 3], [3, 5, 7], [4, 8, 8], [5, 12, 10] ]
        .map(row => row.slice(0, scenario.count));
      delete payload.dataViews;
      delete payload.activeDataViewId;
      Object.assign(payload.config.stats, {
        mode: 'all', paired: false, test: scenario.distribution === 'normal' ? 'parametric' : 'nonparametric',
        selectedColumns: Array.from({ length: scenario.count }, (_, index) => index),
        parametricVariant: 'classic', pairwiseParametricVariant: 'classic',
        nonParametricVariant: scenario.previous, postHoc: 'standard', advisor: { open: false, answers: {} }
      });
      component.loadFromPayload(payload, { source: 'advisor-reviewed-plan' });
    }, scenario);
    await waitForComponentOwnerReady(page, 'box', { requireIdle: true });
    const root = page.locator('#boxPage:not([hidden])');
    const choice = root.locator('#boxStatsTestChoice');
    await choice.selectOption(scenario.previous);
    const advisor = root.locator('.stats-advisor');
    await advisor.locator('.stats-advisor__toggle').click();
    for (const [key, value] of [ ['groups', scenario.count === 2 ? 'two' : 'threePlus'], ['paired', scenario.paired], ['distribution', scenario.distribution] ]) {
      await advisor.locator(`input[data-advisor-question="advisor-${key}"][value="${value}"]`).check();
    }
    const apply = advisor.getByRole('button', { name: 'Apply recommendation' });
    await expect(apply).toBeEnabled();
    await apply.click();
    await expect(choice).toHaveValue(scenario.expected);
    await root.locator('#boxComputeStats').click();
    await expect(root.locator('#boxStatsStatus')).toContainText('Statistics up to date.', { timeout: 60_000 });
    await expect(root.locator('#statsResults')).toContainText(scenario.report);
    await root.locator('#statsResults').scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath('calculated-advised-test.png') });
    if(scenario.expected==='lognormalClassic'){
      const read=()=>page.evaluate(()=>{
        const box=window.Components.box;
        const owner=box.__testHooks.getSession(window.Main.session.workspaceState.activeTabId);
        return {
          variant:box.getPayload().config.stats.parametricVariant,
          analysisSpec:owner?.state?.results?.report?.analysisSpec || null,
          text:document.querySelector('#boxPage:not([hidden]) #statsResults')?.textContent || ''
        };
      });
      const before=await read();
      expect(before.variant).toBe('lognormalClassic');
      expect(before.analysisSpec).toMatchObject({
        analysisId:'lognormalRepeatedMeasuresAnova',
        modelVersion:'box-lognormal-one-way-repeated-v1',
        estimand:'equality-of-geometric-means',
        primaryWithinSubjectCorrection:'greenhouse-geisser'
      });
      const archive=info.outputPath('lognormal-repeated-measures.graph');
      await saveWorkspaceArchive(page,archive,{scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE'});
      await openWorkspaceArchive(page,archive,{componentType:'box'});
      await waitForComponentOwnerReady(page,'box',{requireMountedRoot:true,requireIdle:true});
      await expect.poll(read).toEqual(before);
    }
  });
}

test('Histogram rejects retired controls from an earlier projection of the same owner', async ({ page }, info) => {
  test.setTimeout(120_000);
  await open(page, 'hist');
  const advisor = page.locator('#histPage:not([hidden]) #histStatsAdvisor');
  const toggle = advisor.locator('.stats-advisor__toggle');
  const retiredToggle = await toggle.elementHandle();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await retiredToggle.evaluate(node => node.click());
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');

  const retiredGoal = await advisor.locator('input[data-advisor-focus="goal"][value="describe"]').elementHandle();
  await advisor.locator('input[data-advisor-focus="goal"][value="compare"]').check();
  await retiredGoal.evaluate(node => {
    node.checked = true;
    node.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(advisor.locator('input[data-advisor-focus="goal"][value="compare"]')).toBeChecked();
  await toggle.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('retired-controls-ignored.png') });
});

test('Scatter preserves an explicit through-origin constraint when X has measurement error', async ({ page }) => {
  await open(page, 'scatter');
  const advisor = page.locator('#scatterPage:not([hidden]) .stats-advisor');
  await advisor.locator('.stats-advisor__toggle').click();
  await advisor.locator('details.stats-advisor__model-options > summary').click();
  for (const [key, value] of [['analysisGoal', 'modelOnly'], ['regressionModel', 'linearThroughOrigin'], ['xError', 'yes']]) {
    await advisor.locator(`input[data-advisor-question="scatter-advisor-${key}"][value="${value}"]`).check();
  }
  await expect(advisor.getByRole('button', { name: 'Apply recommendation' })).toBeDisabled();
  await expect(advisor.locator('.stats-advisor__summary')).toContainText('through-origin');
  await advisor.locator('input[data-advisor-question="scatter-advisor-analysisGoal"][value="associationOnly"]').check();
  await expect(advisor.getByRole('button', { name: 'Apply recommendation' })).toBeEnabled();
});

for (const type of ['line', 'scatter']) {
  test(`${type} polynomial guidance requires enough distinct X values`, async ({ page }) => {
    await open(page, type);
    await page.evaluate(type => {
      const component = window.Components[type];
      const id = window.Main.session.workspaceState.activeTabId;
      const owner = type === 'line' ? component.__testHooks.getActiveSession() : component.__testHooks.getSession(id);
      const hot = owner.managers.hot;
      const column = type === 'line' ? 0 : 1;
      const data = hot.getData().map(row => row.slice());
      data.slice(1).forEach((row, index) => { row[column] = index % 2 + 1; });
      hot.loadData(data, { source: 'advisor-test-edit', recordUndo: true });
      const values = new Set(hot.getData().slice(1).map(row => row[column]).filter(Number.isFinite));
      if (values.size !== 2 || !values.has(1) || !values.has(2)) {
        throw new Error('Distinct-X fixture was not committed');
      }
    }, type);
    const advisor = page.locator(`#${type}Page:not([hidden]) .stats-advisor`);
    await advisor.locator('.stats-advisor__toggle').click();
    if(type === 'scatter'){
      await advisor.locator('details.stats-advisor__model-options > summary').click();
    }
    const key = type === 'line' ? 'trendShape' : 'regressionModel';
    const value = type === 'line' ? 'curved' : 'quadratic';
    await advisor.locator(`input[data-advisor-question="${type}-advisor-${key}"][value="${value}"]`).check();
    await expect(advisor.getByRole('button', { name: 'Apply recommendation' })).toBeDisabled();
    await expect(advisor.locator('.stats-advisor__summary')).toContainText('distinct X');
  });
}

test('Box paired diagnostics assess aligned differences instead of marginal groups', async ({ page }) => {
  await open(page, 'box');
  const root = page.locator('#boxPage:not([hidden])');
  const conditions = root.locator('.stats-conditions-checkboxes input[type="checkbox"]');
  for (let index = await conditions.count() - 1; index >= 2; index -= 1) { await conditions.nth(index).uncheck(); }
  const advisor = root.locator('.stats-advisor');
  await advisor.locator('.stats-advisor__toggle').click();
  await advisor.locator('input[data-advisor-question="advisor-paired"][value="paired"]').check();
  await advisor.locator('input[data-advisor-question="advisor-distribution"][value="normal"]').check();
  await advisor.getByRole('button', { name: /Run (normality tests|distribution checks)/ }).click();
  await expect(advisor.locator('.stats-advisor__inline-results')).toContainText('paired differences');
});

test('Box diagnostic cache becomes stale after a value edit with unchanged sample counts', async ({ page }) => {
  await open(page, 'box');
  const advisor = page.locator('#boxPage:not([hidden]) .stats-advisor');
  await advisor.locator('.stats-advisor__toggle').click();
  await advisor.getByRole('button', { name: /Run (normality tests|distribution checks)/ }).click();
  await expect(advisor.locator('.stats-advisor__inline-results')).toBeVisible();
  await page.evaluate(() => {
    const id = window.Main.session.workspaceState.activeTabId;
    const hot = window.Components.box.__testHooks.getSession(id).managers.hot;
    const value = Number(hot.getDataAtCell(1, 0));
    hot.setDataAtCell(1, 0, value + 20);
  });
  await advisor.locator('.stats-advisor__toggle').click();
  await advisor.locator('.stats-advisor__toggle').click();
  await expect(advisor.locator('.stats-advisor__inline-stale')).toContainText('out of date');
});

test('Box grouped advice distinguishes crossed subjects from independent repeated-measure groups', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, 'box');
  await selectReplicateMode(page, 'box', 'grouped');
  await clickExampleButton(page, 'box');
  await waitForComponentOwnerReady(page, 'box', { requireIdle: true });
  const root = page.locator('#boxPage:not([hidden])');
  const advisor = root.locator('.stats-advisor');
  await advisor.locator('.stats-advisor__toggle').click();
  const answer = (key, value) => advisor.locator(`input[data-advisor-question="advisor-${key}"][value="${value}"]`).check();
  const apply = advisor.getByRole('button', { name: 'Apply recommendation' });
  await answer('groupedGoal', 'interaction');
  await answer('groupedRepeated', 'withinGroups');
  await expect(apply).toBeEnabled();
  await expect(advisor.locator('.stats-advisor__summary')).toContainText('REML');
  await answer('groupedRepeated', 'yes');
  await expect(apply).toBeEnabled();
  await answer('groupedGoal', 'perCondition');
  await expect(apply).toBeDisabled();
  await answer('groupedRepeated', 'no');
  await expect(apply).toBeEnabled();
  await apply.click();
  expect(await page.evaluate(() => window.Components.box.getPayload().config.stats.groupedAnalysis)).toBe('rowTTests');
});

test('Box nested repeated-measures advice computes and survives archive reopen', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await open(page, 'box');
  await selectReplicateMode(page, 'box', 'grouped');
  await clickExampleButton(page, 'box');
  await waitForComponentOwnerReady(page, 'box', { requireIdle: true });

  const root = page.locator('#boxPage:not([hidden])');
  const dataToolbar = await activateToolbarSection(page, 'box', 'Data');
  const replicates = dataToolbar.locator('#boxGroupedReplicates');
  await replicates.fill('2');
  await replicates.press('Tab');
  await waitForComponentOwnerReady(page, 'box', { requireIdle: true });
  expect(await page.evaluate(() => window.Components.box.getPayload().config.grouped.replicatesPerGroup)).toBe(2);
  const advisor = root.locator('.stats-advisor');
  await advisor.locator('.stats-advisor__toggle').click();
  const answer = (key, value) => advisor.locator(`input[data-advisor-question="advisor-${key}"][value="${value}"]`).check();
  await answer('groupedGoal', 'interaction');
  await answer('groupedRepeated', 'withinGroups');
  const apply = advisor.getByRole('button', { name: 'Apply recommendation' });
  await expect(advisor.locator('.stats-advisor__summary')).toContainText('two-way mixed ANOVA');
  await expect(apply).toBeEnabled();
  const ready=()=>waitForComponentOwnerReady(page,'box',{requireMountedRoot:true,requireIdle:true});
  await ready();
  const readSettings=()=>page.evaluate(()=>{
    const tab=Main.session.getActiveTab(),owner=Components.box.__testHooks.getSession(tab.id);
    const stats=tab.payload.config.stats;
    return {settings:{analysis:stats.groupedAnalysis,advisor:stats.advisor.lastApplied??null,answers:stats.advisor.answers},
      runtime:{analysis:owner.state.stats.groupedStats.analysis,advisor:owner.state.stats.statsAdvisor.lastApplied??null,
        answers:owner.state.stats.statsAdvisor.answers},
      data:tab.payload.data,revision:tab.userRevision,history:Shared.undoManager.getTabHistoryInfo(tab.id)};
  });
  const initial=await readSettings();
  expect(initial.runtime).toEqual(initial.settings);
  await refuseScientificAdmission(page,()=>apply.click());
  await ready();
  expect(await readSettings()).toEqual(initial);
  await apply.click();
  await ready();
  const applied=await readSettings();
  expect(applied.runtime).toEqual(applied.settings);
  expect(applied.settings).toMatchObject({analysis:'nestedRepeatedTwoWay',advisor:{analysis:'nestedRepeatedTwoWay'}});
  expect(applied.settings.answers).toEqual(initial.settings.answers);
  expect(applied.data).toEqual(initial.data);
  expect(applied.revision).toBe(initial.revision+1);
  expect(applied.history.stackLength).toBe(initial.history.stackLength+1);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  await ready();
  expect((await readSettings()).settings).toEqual(initial.settings);
  expect((await readSettings()).runtime).toEqual(initial.runtime);
  expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
  await ready();
  expect((await readSettings()).settings).toEqual(applied.settings);
  expect((await readSettings()).runtime).toEqual(applied.runtime);
  await expect.poll(() => page.evaluate(() => window.Components.box.getPayload().config.stats.groupedAnalysis))
    .toBe('nestedRepeatedTwoWay');

  await root.locator('#boxComputeStats').click();
  await expect(root.locator('#boxStatsStatus')).toContainText('Statistics up to date.', { timeout: 60_000 });
  const read = () => page.evaluate(() => {
    const box = window.Components.box;
    const owner = box.__testHooks.getSession(window.Main.session.workspaceState.activeTabId);
    const results = owner?.state?.results || {};
    return {
      report: results.report,
      settings: box.getPayload().config.stats,
      text: document.querySelector('#boxPage:not([hidden]) #statsResults')?.textContent || '',
      analysis: results.report?.analysisSpec?.analysisId || null
    };
  });
  const before = await read();
  expect(before.analysis).toBe('nestedRepeatedTwoWay');
  expect(before.settings.groupedAnalysis).toBe('nestedRepeatedTwoWay');
  expect(before.report.analysisSpec).toMatchObject({
    analysisId: 'nestedRepeatedTwoWay',
    experimentalUnit: 'subject-within-independent-group',
    repeatedFactor: 'condition',
    errorTerms: {
      group: 'subjects-within-group',
      condition: 'subjects-within-group-by-condition',
      interaction: 'subjects-within-group-by-condition'
    }
  });
  expect(before.text).toContain('Subjects within Group × Condition');
  await page.screenshot({ path: testInfo.outputPath('nested-repeated-two-way-results.png') });

  const archive = testInfo.outputPath('nested-repeated-two-way.graph');
  await saveWorkspaceArchive(page, archive, { scope: 'workspace', snapshotKind: 'document-snapshot', compression: 'STORE' });
  await openWorkspaceArchive(page, archive, { componentType: 'box' });
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  await expect.poll(async () => (await read()).report).toEqual(before.report);
  expect((await read()).settings.groupedAnalysis).toBe('nestedRepeatedTwoWay');
  expect((await readSettings()).settings).toEqual(applied.settings);
  expect((await readSettings()).runtime).toEqual(applied.runtime);
  await expect.poll(async () => (await read()).text).toContain('Subjects within Group × Condition');
  expect((await read()).text).toBe(before.text);
  await expect(page.locator('#boxPage:not([hidden]) #boxStatsStatus')).toContainText('Statistics up to date.');
});

test('ROC bootstrap guidance requires replication in both matched outcome classes', async ({ page }) => {
  await open(page, 'roc');
  await page.evaluate(() => {
    const owner = window.Components.roc.__testHooks.getSession(window.Main.session.workspaceState.activeTabId);
    const data = owner.managers.hot.getData();
    const header = data[0];
    const label = Math.max(0, header.findIndex(value => String(value).trim().toLowerCase() === 'label'));
    const classes = new Map();
    data.slice(1).forEach(row => {
      if (row[label] == null || String(row[label]).trim() === '') { return; }
      const key = String(row[label]);
      if (!classes.has(key)) { classes.set(key, []); }
      classes.get(key).push(row);
    });
    const [first, second] = [...classes.values()];
    owner.managers.hot.loadData([header, first[0], second[0], second[1]], {
      source: 'advisor-test-edit', recordUndo: true
    });
    const committed = owner.managers.hot.getData().slice(1)
      .filter(row => row[label] != null && String(row[label]).trim() !== '');
    if (committed.length !== 3 || new Set(committed.map(row => String(row[label]))).size !== 2) {
      throw new Error('Two-class bootstrap fixture was not committed');
    }
  });
  await waitForComponentOwnerReady(page, 'roc', { requireIdle: true });
  const advisor = page.locator('#rocPage:not([hidden]) .stats-advisor');
  await advisor.locator('.stats-advisor__toggle').click();
  await advisor.locator('input[data-advisor-question="roc-advisor-methodChoice"][value="bootstrap"]').check();
  await expect(advisor.getByRole('button', { name: 'Apply recommendation' })).toBeDisabled();
  await expect(advisor.locator('.stats-advisor__summary')).toContainText('at least two matched observations in each outcome class');
});
