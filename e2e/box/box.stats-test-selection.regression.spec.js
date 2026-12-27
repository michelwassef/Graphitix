const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { saveWorkspaceArchive, openWorkspaceArchive } = require('../helpers/archiveDriver');
const rowRandomSphericityFixture = require('../../test-support/fixtures/box-row-random-sphericity-v1.json');

const active = selector => `#boxPage:not([hidden]) ${selector}`;

for(const method of [
  {postHoc:'dunnettTest',mode:'reference',outlierMode:'none',label:'Dunnett'},
  {postHoc:'dunnettT3Test',mode:'all',outlierMode:'none',label:'Dunnett T3'},
  {postHoc:'dunnettT3Reference',mode:'reference',outlierMode:'none',label:'Dunnett T3 (versus control)'},
  {postHoc:'pairedDunnett',mode:'reference',paired:true,outlierMode:'none',label:'fixed-correlation approximation'},
  {postHoc:'pairedMaxT',mode:'reference',paired:true,outlierMode:'none',label:'Matched control max-T',seed:2468,monteCarloIterations:10000,resamplingMode:'asymptotic'},
  {postHoc:'standard',mode:'all',outlierMode:'routTest',label:'ROUT'}
]){
  test(`${method.label} settings and calculated results survive archive reopen`,async({page},testInfo)=>{
    test.setTimeout(180_000);
    await openBox(page);
    await page.evaluate(settings=>{
      const box=window.Components.box,payload=box.getPayload();
      payload.data=[['Control','B','C'],...[8,9,10,11,12,9,10,11,10,100].map((value,index)=>[value,index+12,2*index+5])];
      Object.assign(payload.config.stats,{test:'parametric',paired:false,parametricVariant:'classic',referenceIndex:0,...settings});
      box.loadFromPayload(payload,{source:'e2e-named-method'});
    },method);
    await waitForComponentOwnerReady(page,'box',{requireMountedRoot:true,requireIdle:true});
    await setConditionCount(page,3);
    await expect(page.locator(active('#boxStatsPostHoc'))).toHaveValue(method.postHoc);
    await page.locator(active('#boxComputeStats')).click();
    await expect(page.locator(active('#boxStatsStatus'))).toContainText('Statistics up to date.',{timeout:60_000});
    const read=()=>page.evaluate(()=>({report:window.Components.box.__getState().statsLastReport,settings:window.Components.box.getPayload().config.stats,text:document.querySelector('#boxPage:not([hidden]) #statsResults').textContent}));
    const before=await read();
    expect(JSON.stringify(before.report)).toContain(method.label);
    if(method.postHoc==='dunnettT3Test' || method.postHoc==='dunnettT3Reference'){
      expect(before.report.methodsText).toContain('nearest-integer Welch degrees of freedom');
      expect(before.report.analysisSpec.calibrationDegreesOfFreedomByComparison).toHaveLength(method.mode==='all'?3:2);
    }
    if(method.postHoc==='pairedMaxT'){
      expect(before.report.analysisSpec.comparisonCalibration).toMatchObject({method:'paired-gaussian-max-t',iterations:10000,seed:2468,approximate:true});
      expect(before.report.analysisSpec.inference.comparisons).toMatchObject({method:'paired-max-t',errorControl:'fwer'});
    }
    if(method.outlierMode==='routTest'){
      expect(before.report.methodsText).toContain('10 → 9');
      const df=await page.locator(active('#statsResults')).getByRole('row',{name:/^df /})
        .getByRole('cell').last().textContent();
      expect(df.split(',').map(Number)).toEqual([2,26]);
    }
    const archive=testInfo.outputPath(`${method.label.replace(/ /g,'-')}.graph`);
    await saveWorkspaceArchive(page,archive,{scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE'});
    await openWorkspaceArchive(page,archive,{componentType:'box'});
    await waitForComponentOwnerReady(page,'box',{requireMountedRoot:true,requireIdle:true});
    await expect.poll(async()=> (await read()).report).toEqual(before.report);
    expect((await read()).settings.postHoc).toBe(method.postHoc);
    expect((await read()).settings.outlierMode).toBe(method.outlierMode);
    await page.locator(active('#boxComputeStats')).click();
    await expect(page.locator(active('#boxStatsStatus'))).toContainText('Statistics up to date.',{timeout:60_000});
    expect((await read()).report).toEqual(before.report);
    expect((await read()).text).toBe(before.text);
  });
}

test('Friedman requested calibration and tied exact results survive archive reopen', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await openBox(page);
  await page.evaluate(() => {
    const box = window.Components.box;
    const payload = box.getPayload();
    payload.data = [['A', 'B', 'C'], [1, 1, 2], [1, 2, 2], [1, 1, 3], [1, 2, 3]];
    Object.assign(payload.config.stats, { test: 'nonparametric', paired: true, mode: 'all', postHoc: 'standard', resamplingMode: 'exact' });
    box.loadFromPayload(payload, { source: 'e2e-friedman-calibration' });
  });
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  await setConditionCount(page, 3);
  const before = await computeAndRead(page, 'friedman');
  expect(before.reportText).toContain('Friedman exact permutation distribution');
  expect(before.reportText).toContain('ties retained');
  const filePath = testInfo.outputPath('friedman-calibration.graph');
  await saveWorkspaceArchive(page, filePath, { scope: 'workspace', snapshotKind: 'document-snapshot', compression: 'STORE' });
  await openWorkspaceArchive(page, filePath, { componentType: 'box' });
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  await expect(page.locator(active('#statsResults'))).toHaveText(before.resultsText);
  expect((await computeAndRead(page, 'friedman')).reportText).toBe(before.reportText);
  await page.evaluate(() => {
    const box = window.Components.box;
    const payload = box.getPayload();
    payload.config.stats.resamplingMode = 'monte-carlo';
    box.loadFromPayload(payload, { source: 'e2e-friedman-monte-carlo' });
  });
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  expect((await computeAndRead(page, 'friedman')).reportText).toContain('Friedman Monte Carlo calibration');
});

test('paired rank-biserial effect preserves corrected decimal ranks after archive reopen', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await openBox(page);
  await page.evaluate(() => window.Components.box.__getState().hot.loadData([
    ['A', 'B'], [0.5, 0.525], [null, 100], [0.825, 0.775], [0.375, 0.325], [0.5, 0.55]
  ], { source: 'e2e-paired-rank-effect', recordUndo: false }));
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  await selectControl(page, '#boxStatsFamily', 'nonparametric');
  await selectControl(page, '#boxStatsDesign', 'paired');
  await setConditionCount(page, 2);
  await selectControl(page, '#boxStatsTestChoice', 'wilcoxonSignedRank');
  const before = await computeAndRead(page, 'wilcoxonSignedRank');
  expect(before.resultsText).toMatch(/Rank-biserial/);
  const effect=await page.locator(active('#statsResults')).getByRole('row',{name:/^Effect .*Rank-biserial/})
    .getByRole('cell').last().textContent();
  expect(Number(effect)).toBeCloseTo(0.2,12);
  const filePath = testInfo.outputPath('paired-rank-effect.graph');
  await saveWorkspaceArchive(page, filePath, { scope: 'workspace', snapshotKind: 'document-snapshot', compression: 'STORE' });
  await openWorkspaceArchive(page, filePath, { componentType: 'box' });
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  await expect(page.locator(active('#statsResults'))).toContainText('Rank-biserial');
  await expect(page.locator(active('#statsResults'))).toHaveText(before.resultsText);
  const after = await computeAndRead(page, 'wilcoxonSignedRank');
  expect(after.resultsText).toBe(before.resultsText);
});

test('control Sidak reports and nonexcluding MAD flags survive archive reopen', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await openBox(page);
  await page.evaluate(() => {
    const box = window.Components.box;
    const payload = box.getPayload();
    payload.data = [['Control', 'B', 'C'], [10, 20, 4], [11, 21, 8], [12, 25, 9], [13, 22, 11], [14, 23, 14], [1000, 26, 18]];
    Object.assign(payload.config.stats, { mode: 'reference', referenceIndex: 0, paired: false, test: 'parametric', postHoc: 'dunnett', outlierMode: 'rout', advancedOpen: true });
    box.loadFromPayload(payload, { source: 'e2e-method-reopen' });
  });
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  await setConditionCount(page, 3);
  await page.locator(active('#boxComputeStats')).click();
  await expect(page.locator(active('#boxStatsStatus'))).toContainText('Statistics up to date.', { timeout: 40_000 });
  const read = () => page.evaluate(() => ({
    report: window.Components.box.__getState().statsLastReport,
    settings: window.Components.box.getPayload().config.stats,
    text: document.querySelector('#boxPage:not([hidden]) #boxStatsReportHost').textContent
  }));
  const before = await read();
  expect(before.text).toMatch(/Sidak/);
  expect(before.text).not.toMatch(/Dunnett/);
  expect(before.text).toMatch(/all observations.*retained/i);
  expect(before.report.analysisSpec.outlierMode).toBe('rout');
  const filePath = testInfo.outputPath('control-flags.graph');
  await saveWorkspaceArchive(page, filePath, { scope: 'workspace', snapshotKind: 'document-snapshot', compression: 'STORE' });
  await openWorkspaceArchive(page, filePath, { componentType: 'box' });
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  await expect.poll(async () => (await read()).report).toEqual(before.report);
  expect((await read()).settings.outlierMode).toBe('rout');
  expect((await read()).settings.postHoc).toBe('dunnett');
  await page.locator(active('#boxComputeStats')).click();
  await expect(page.locator(active('#boxStatsStatus'))).toContainText('Statistics up to date.');
  expect((await read()).report).toEqual(before.report);
});

test('paired missing-row calculations retain source subjects after archive reopen', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await openBox(page);
  await page.evaluate(() => {
    window.Components.box.__getState().hot.loadData([
      ['A', 'B'], [10, 9], [null, 20], [30, null], [40, 37], [50, 46]
    ], { source: 'e2e-paired-missing-rows', recordUndo: false });
  });
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  await selectControl(page, '#boxStatsFamily', 'parametric');
  await selectControl(page, '#boxStatsDesign', 'paired');
  await setConditionCount(page, 2);
  await selectControl(page, '#boxStatsTestChoice', 'classic');
  await computeAndRead(page, 'pairedT');
  const read = () => page.evaluate(() => ({
    annotations: window.Components.box.__getState().statsLastAnnotationModel,
    report: window.Components.box.__getState().statsLastReport,
    activeTabId: window.Main.session.getActiveTab().id,
    ownerAnnotations: window.Components.box.__testHooks.getSession(window.Main.session.getActiveTab().id).state.results.annotationModel,
    text: document.querySelector('#boxPage:not([hidden]) #statsResults').textContent
  }));
  const before = await read();
  expect(before.text).toContain('3.0237');
  expect(JSON.stringify(before.annotations)).toContain('0.094178');
  const filePath = testInfo.outputPath('paired-missing.graph');
  await saveWorkspaceArchive(page, filePath, { scope: 'workspace', snapshotKind: 'document-snapshot', compression: 'STORE' });
  await openWorkspaceArchive(page, filePath, { componentType: 'box' });
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  await expect.poll(async () => (await read()).report?.analysisSpec?.analysisId).toBe('pairedT');
  const reopened = await read();
  expect(reopened.report).toEqual(before.report);
  expect(reopened.annotations).toEqual(before.annotations);
  await computeAndRead(page, 'pairedT');
  expect((await read()).report).toEqual(before.report);
  const recalculated = await read();
  expect(recalculated.annotations.pairs).toEqual(before.annotations.pairs);
  expect(recalculated.annotations.signature).toBe(before.annotations.signature);
  expect(recalculated.ownerAnnotations).toEqual(recalculated.annotations);
  expect(recalculated.annotations).not.toHaveProperty('tabId');
});

test('repeated-measures and Friedman calculations use complete source subjects', async ({ page }) => {
  test.setTimeout(120_000);
  await openBox(page);
  await page.evaluate(() => window.Components.box.__getState().hot.loadData([
    ['A', 'B', 'C'], [10, 9, 11], [null, 20, 21], [30, null, 32], [40, 37, 42], [50, 46, 48]
  ], { source: 'e2e-repeated-missing-rows', recordUndo: false }));
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  await selectControl(page, '#boxStatsFamily', 'parametric');
  await selectControl(page, '#boxStatsDesign', 'paired');
  await setConditionCount(page, 3);
  await selectControl(page, '#boxStatsTestChoice', 'classic');
  const repeated = await computeAndRead(page, 'repeatedMeasuresAnova');
  expect(repeated.resultsText).toContain('5.0345');
  expect(repeated.reportText).toMatch(/3.*subjects|subjects.*3|3.*paired|paired.*3/);
  await selectControl(page, '#boxStatsFamily', 'nonparametric');
  await selectControl(page, '#boxStatsTestChoice', 'friedman');
  const friedman = await computeAndRead(page, 'friedman');
  expect(friedman.reportText).toContain('Friedman');
  expect(friedman.resultsText).toContain('4.6667');
});

test('Box row-random inference renders effect-specific corrections and survives archive reopen', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await openBox(page);
  await page.evaluate(rows => {
    const box=window.Components.box;
    const groupsCount=rows[0]?.length || 0;
    const conditionsCount=rows[0]?.[0]?.length || 0;
    const groups=Array.from({length:groupsCount},(_,index)=>`Group ${index+1}`);
    const conditions=Array.from({length:conditionsCount},(_,index)=>`Condition ${index+1}`);
    const payload=box.createEmptyPayload();
    payload.config.tableFormat='grouped';
    payload.config.grouped={
      ...(payload.config.grouped || {}),
      replicatesPerGroup:conditionsCount,
      groups,
      conditions
    };
    payload.config.stats={
      ...(payload.config.stats || {}),
      groupedAnalysis:'rowRandomMixed',
      test:'parametric',
      mode:'all'
    };
    const groupHeader=groups.flatMap(label=>[label,...Array(conditionsCount-1).fill('')]);
    const conditionHeader=groups.flatMap(()=>conditions);
    payload.data=[groupHeader,conditionHeader,...rows.map(subject=>subject.flat())];
    box.loadFromPayload(payload,{source:'e2e-row-random-sphericity'});
  },rowRandomSphericityFixture.rows);
  await waitForComponentOwnerReady(page,'box',{requireMountedRoot:true,requireIdle:true});
  await page.locator(active('#boxComputeStats')).click();
  await expect(page.locator(active('#boxStatsStatus'))).toContainText('Statistics up to date.',{timeout:60_000});

  const read=()=>page.evaluate(()=>{
    const box=window.Components.box;
    const owner=box.__testHooks.getSession(window.Main.session.getActiveTab().id,{create:false});
    return {
      report:owner?.state?.results?.report || null,
      text:document.querySelector('#boxPage:not([hidden]) #statsResults')?.textContent || ''
    };
  });
  const before=await read();
  const repeated=before.report?.analysisSpec?.repeatedMeasures;
  expect(repeated).toMatchObject({
    design:'fully-crossed-within-subjects',
    primaryCorrection:'greenhouse-geisser',
    subjectCount:16
  });
  for(const effect of Object.values(repeated.effects)){
    expect(effect.gg.available).toBe(true);
    expect(effect.hf.available).toBe(true);
    expect(effect.primaryMethod).toBe('greenhouse-geisser');
  }
  expect(before.text).toContain('Effect-specific sphericity corrections');
  expect(before.text).toContain('p (GG primary)');
  expect(before.text).toContain('p (HF supplementary)');
  expect(before.text).toContain('p (uncorrected reference)');

  const archive=testInfo.outputPath('row-random-sphericity.graph');
  await saveWorkspaceArchive(page,archive,{scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE'});
  await openWorkspaceArchive(page,archive,{componentType:'box'});
  await waitForComponentOwnerReady(page,'box',{requireMountedRoot:true,requireIdle:true});
  await expect.poll(async()=>(await read()).report).toEqual(before.report);
  expect((await read()).text).toBe(before.text);
});

test('Box grouped model guidance stays concise while Methods records each design', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await openBox(page);
  await page.evaluate(() => {
    const box=window.Components.box;
    const rows=[
      [[10,13],[16,18]], [[12,14],[17,21]], [[9,12],[16,17]],
      [[13,17],[19,20]], [[11,15],[18,22]], [[14,16],[21,22]]
    ];
    const groups=['Control','Treatment'];
    const conditions=['Before','After'];
    const payload=box.createEmptyPayload();
    payload.config.tableFormat='grouped';
    payload.config.grouped={
      ...(payload.config.grouped || {}),
      replicatesPerGroup:2,
      groups,
      conditions
    };
    payload.config.stats={
      ...(payload.config.stats || {}),
      groupedAnalysis:'rowRandomMixed',
      groupedComparisonScope:'groupsWithinCondition',
      groupedMultiplicityFamily:'global',
      correction:'holm',
      test:'parametric',
      mode:'all'
    };
    payload.data=[
      ['Control','','Treatment',''],
      ['Before','After','Before','After'],
      ...rows.map(subject=>subject.flat())
    ];
    const tab=window.Main.session.getActiveTab();
    window.Main.session.assignTabPayload(tab,payload,{reason:'e2e-grouped-methods-guidance'});
    return box.loadFromPayload(payload,{tab,tabId:tab.id,source:'e2e-grouped-methods-guidance'});
  });
  await waitForComponentOwnerReady(page,'box',{requireMountedRoot:true,requireIdle:true});

  const cases=[
    {
      analysis:'rowRandomMixed',
      controlHint:'Each complete row represents the same subject in every cell. Greenhouse-Geisser primary inference.',
      methodTerms:['normal contrast errors','Greenhouse–Geisser','Huynh–Feldt','No formal sphericity test']
    },
    {
      analysis:'nestedRepeatedTwoWay',
      controlHint:'Independent subjects within groups; exactly two repeated conditions, complete balanced data and normal errors.',
      methodTerms:['exactly two conditions','complete and balanced','approximately normal residuals','homogeneous group-level error variances','subject-within-group-by-condition error']
    },
    {
      analysis:'multipleComparisons',
      controlHint:'Independent comparisons use Welch tests; repeated conditions within a group use paired tests. No omnibus model is fitted.',
      methodTerms:['groups within each condition','Welch t-tests','global multiplicity family','Holm adjustment']
    }
  ];
  for(const item of cases){
    const design = item.analysis === 'rowRandomMixed' ? 'crossed' : 'nested';
    await selectControl(page, '#boxGroupedStatsDesign', design);
    await selectControl(page, '#boxGroupedStatsAnalysis', item.analysis);
    if(item.analysis === 'multipleComparisons'){
      await selectControl(page, '#boxGroupedComparisonScope', 'groupsWithinCondition');
      await selectControl(page, '#boxGroupedMultiplicityFamily', 'global');
      await selectControl(page, '#boxGroupedStatsCorrection', 'holm');
    }
    await testInfo.attach(`${item.analysis}-owner-input`,{body:JSON.stringify(await page.evaluate(()=>{
      const tab=Main.session.getActiveTab();
      const owner=Components.box.__testHooks.getSession(tab.id);
      return {data:owner.managers.hot.getData().slice(0,10).map(row=>row.slice(0,10)), config:tab.payload.config.grouped, stats:tab.payload.config.stats};
    }),null,2),contentType:'application/json'});
    const assumptions=page.locator(active('#statsControls .box-grouped-model-assumptions'));
    await expect(assumptions.locator('summary')).toHaveText('Model assumptions');
    const guidance=assumptions.locator('.stats-help-text');
    await expect(guidance).toBeHidden();
    await assumptions.locator('summary').click();
    await expect(guidance).toBeVisible();
    await expect(guidance).toHaveText(item.controlHint);
    await assumptions.locator('summary').click();
    await expect(guidance).toBeHidden();
    await page.locator(active('#boxComputeStats')).click();
    await expect(page.locator(active('#boxStatsStatus'))).toContainText('Statistics up to date.',{timeout:60_000});
    const report=await page.evaluate(()=>{
      const tab=window.Main.session.getActiveTab();
      return window.Components.box.__testHooks.getSession(tab.id,{create:false})?.state?.results?.report || null;
    });
    expect(report?.methodsText).toBeTruthy();
    for(const term of item.methodTerms){
      expect(report.methodsText).toContain(term);
    }
  }
});

async function openBox(page) {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(
    page,
    { type: 'box', pageId: 'boxPage', exampleButtonId: 'boxLoadExample' },
    { first: true, loadExample: true }
  );
  await expect(page.locator(active('#boxStatsTestChoice'))).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(active('#boxComputeStats'))).toBeEnabled({ timeout: 30_000 });
}

async function selectControl(page, selector, value) {
  const locator = page.locator(active(selector));
  await expect(locator).toBeVisible({ timeout: 20_000 });
  await locator.selectOption(value);
  await waitForComponentOwnerReady(page, 'box', {
    requireMountedRoot: true,
    requireIdle: true,
    timeout: 20_000
  });
}

async function setConditionCount(page, count) {
  const conditionCount = await page.locator(active('.stats-conditions-checkboxes input[type="checkbox"]')).count();
  expect(conditionCount).toBeGreaterThanOrEqual(count);
  for(let index = 0; index < conditionCount; index += 1){
    const checkbox = page.locator(active(`#statCol${index}`));
    const checked = index < count;
    if ((await checkbox.isChecked()) !== checked) {
      await checkbox.setChecked(checked);
      await waitForComponentOwnerReady(page, 'box', {
        requireMountedRoot: true,
        requireIdle: true,
        timeout: 20_000
      });
    }
  }
}

async function computeAndRead(page, expectedAnalysisId) {
  await page.locator(active('#boxComputeStats')).click();
  await page.waitForFunction(expected => {
    const state = window.Components?.box?.__getState?.();
    const status = document.querySelector('#boxPage:not([hidden]) #boxStatsStatus')?.textContent || '';
    return state?.statsLastReport?.analysisSpec?.analysisId === expected
      && /Statistics up to date\./i.test(status);
  }, expectedAnalysisId, { timeout: 40_000 });
  await expect(page.locator(active('#boxStatsStatus'))).toContainText('Statistics up to date.');
  return page.evaluate(() => {
    const root = document.querySelector('#boxPage:not([hidden])');
    const state = window.Components?.box?.__getState?.();
    const report = state?.statsLastReport || null;
    return {
      analysisId: report?.analysisSpec?.analysisId || null,
      selectedColumns: Array.from(state?.selectedCols || []),
      testChoice: root?.querySelector('#boxStatsTestChoice')?.value || null,
      statsLastRunVersion: Number(state?.statsLastRunVersion || 0),
      statsContextVersion: Number(state?.statsContextVersion || 0),
      resultsText: root?.querySelector('#statsResults')?.textContent || '',
      reportText: root?.querySelector('#boxStatsReportHost')?.textContent || ''
    };
  });
}

async function assertSelection(page, { family, design, groups, choice, expectedId, expectedText }) {
  await selectControl(page, '#boxStatsFamily', family);
  await selectControl(page, '#boxStatsDesign', design);
  await setConditionCount(page, groups);
  await selectControl(page, '#boxStatsTestChoice', choice);
  const result = await computeAndRead(page, expectedId);
  expect(result.selectedColumns).toHaveLength(groups);
  expect(result.analysisId).toBe(expectedId);
  expect(result.statsLastRunVersion).toBe(result.statsContextVersion);
  expect(result.testChoice).toBe(choice);
  expect(`${result.resultsText} ${result.reportText}`.replace(/[\u2013\u2014]/g,'-'))
    .toContain(expectedText.replace(/[\u2013\u2014]/g,'-'));
  if(family === 'parametric' && design === 'unpaired' && groups >= 3 && choice === 'welch'){
    expect(result.reportText).toMatch(/Games[-–—]?Howell/i);
  }
  return result;
}

test('ordinary trend and sphericity controls commit to the Box owner and survive archive reopen', async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  await openBox(page);
  await setConditionCount(page, 3);
  await selectControl(page, '#boxStatsFamily', 'parametric');
  await selectControl(page, '#boxStatsDesign', 'unpaired');
  await selectControl(page, '#boxStatsScope', 'all');
  const advanced = page.locator(active('#boxStatsAdvancedParameters'));
  if (!(await advanced.evaluate(node => node.open))) await advanced.locator('summary').click();
  const trend = page.locator(active('#statsControls')).getByLabel('Linear trend', { exact: true });
  await expect(trend).toBeEnabled();
  await trend.check();
  await expect.poll(() => page.evaluate(() => window.Components.box.getPayload().config.stats.trendTest)).toBe(true);
  await selectControl(page, '#boxStatsDesign', 'paired');
  const correction = '[data-box-stats-control="sphericity-correction"]';
  await selectControl(page, correction, 'greenhouse-geisser');
  await expect.poll(() => page.evaluate(() => window.Components.box.getPayload().config.stats.sphericityCorrection)).toBe('greenhouse-geisser');
  const archive = testInfo.outputPath('ordinary-stats-settings.graph');
  await saveWorkspaceArchive(page, archive, { scope:'workspace', snapshotKind:'document-snapshot', compression:'STORE' });
  await openWorkspaceArchive(page, archive, { componentType:'box' });
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot:true, requireIdle:true });
  await expect(page.locator(active(correction))).toHaveValue('greenhouse-geisser');
  await selectControl(page, '#boxStatsDesign', 'unpaired');
  await expect(trend).toBeChecked();
});

test('Box pairwise procedure keeps its long selection inside the dropdown', async ({ page }) => {
  await openBox(page);
  await selectControl(page, '#boxStatsFamily', 'nonparametric');
  await selectControl(page, '#boxStatsDesign', 'unpaired');
  await setConditionCount(page, 3);
  await selectControl(page, '#boxStatsTestChoice', 'kruskalWallis');
  const procedure = page.locator(active('#boxStatsPostHoc'));
  await expect(procedure.locator('option:checked')).toHaveText('Automatic (Independent pairwise rank tests)');
  await expect.poll(() => procedure.evaluate(select => select.scrollWidth - select.clientWidth)).toBeLessThanOrEqual(0);
  if (await page.evaluate(() => CSS.supports('appearance', 'base-select'))) {
    await expect(procedure.locator('selectedcontent')).toHaveText('Automatic (Independent pairwise rank tests)');
    await procedure.click();
    await expect(procedure.locator('option:checked')).toBeVisible();
    await page.keyboard.press('Escape');
  }
});

test('every Box test dropdown choice executes its exact analysis without fallback', async ({ page }) => {
  test.setTimeout(240_000);
  const issues = registerIssueCollectors(page);
  await openBox(page);

  const cases = [
    { family: 'parametric', design: 'unpaired', groups: 3, choice: 'classic', expectedId: 'oneWayAnova', expectedText: 'One-way ANOVA' },
    { family: 'parametric', design: 'unpaired', groups: 3, choice: 'welch', expectedId: 'welchAnova', expectedText: 'Welch ANOVA' },
    { family: 'parametric', design: 'unpaired', groups: 3, choice: 'lognormalClassic', expectedId: 'lognormalAnova', expectedText: 'Lognormal one-way ANOVA' },
    { family: 'parametric', design: 'unpaired', groups: 3, choice: 'lognormalWelch', expectedId: 'lognormalWelchAnova', expectedText: 'Lognormal Welch ANOVA' },
    { family: 'nonparametric', design: 'unpaired', groups: 3, choice: 'kruskalWallis', expectedId: 'kruskalWallis', expectedText: 'Kruskal-Wallis' },
    { family: 'parametric', design: 'paired', groups: 3, choice: 'classic', expectedId: 'repeatedMeasuresAnova', expectedText: 'Repeated-measures ANOVA' },
    { family: 'nonparametric', design: 'paired', groups: 3, choice: 'friedman', expectedId: 'friedman', expectedText: 'Friedman' },
    { family: 'parametric', design: 'unpaired', groups: 2, choice: 'classic', expectedId: 'studentT', expectedText: 'Unpaired t-test' },
    { family: 'parametric', design: 'unpaired', groups: 2, choice: 'welch', expectedId: 'welchT', expectedText: 'Welch t-test' },
    { family: 'parametric', design: 'unpaired', groups: 2, choice: 'lognormalClassic', expectedId: 'lognormalT', expectedText: 'Lognormal t-test' },
    { family: 'parametric', design: 'unpaired', groups: 2, choice: 'lognormalWelch', expectedId: 'lognormalWelchT', expectedText: "Lognormal Welch's t-test" },
    { family: 'nonparametric', design: 'unpaired', groups: 2, choice: 'mannWhitney', expectedId: 'mannWhitney', expectedText: 'Mann-Whitney' },
    { family: 'nonparametric', design: 'unpaired', groups: 2, choice: 'kolmogorovSmirnov', expectedId: 'kolmogorovSmirnov', expectedText: 'Kolmogorov-Smirnov' },
    { family: 'parametric', design: 'paired', groups: 2, choice: 'classic', expectedId: 'pairedT', expectedText: 'Paired t-test' },
    { family: 'parametric', design: 'paired', groups: 2, choice: 'ratioT', expectedId: 'ratioT', expectedText: 'Ratio t-test' },
    { family: 'nonparametric', design: 'paired', groups: 2, choice: 'wilcoxonSignedRank', expectedId: 'wilcoxonSignedRank', expectedText: 'Wilcoxon signed-rank' }
  ];

  for (const item of cases) {
    await test.step(`${item.groups} groups: ${item.design} ${item.choice}`, async () => {
      await assertSelection(page, item);
    });
  }

  expect(issues.critical.filter(entry => entry.kind !== 'requestfailed')).toEqual([]);
});
