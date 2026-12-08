const {test,expect}=require('@playwright/test');
const {openComponentFromWelcome,waitForDocumentOpenComplete}=require('../helpers/workspaceDriver');
const {selectReplicateMode,clickExampleButton}=require('../helpers/uiDriver');
const {waitForComponentOwnerReady}=require('../helpers/contractWaits');
const {saveWorkspaceArchive,openWorkspaceArchive}=require('../helpers/archiveDriver');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {registerIssueCollectors}=require('../helpers/diagnostics');
const {buildCases}=require('../../test-support/mixedEffectsCases');
const root='#boxPage:not([hidden])';
function matrixFor(c){
  const rows=[['A','','','B','',''],['First','Second','Third','First','Second','Third']];
  for(const obs of c.observations){
    const row=2+Number(obs.subject.split(':').at(-1));
    while(rows.length<=row)rows.push(Array(c.cellCount).fill(''));
    rows[row][obs.cell]=obs.value;
  }
  return rows;
}
async function create(page,first,c,analysis){
  await openComponentFromWelcome(page,{type:'box',pageId:'boxPage'},{first});
  await selectReplicateMode(page,'box','grouped');
  await clickExampleButton(page,'box');
  await waitForComponentOwnerReady(page,'box',{requirePublished:true,requireIdle:true});
  await page.evaluate(async rows=>{
    const component=window.Components.box;
    const state=component.__getState();
    const hot=state.ensureHotForActiveTab?.()||state.hot;
    hot.loadData(rows);
    await component.draw({force:true,reason:'e2e-reml-fixture'});
  },matrixFor(c));
  await waitForComponentOwnerReady(page,'box',{requirePublished:true,requireIdle:true});
  await page.locator(root+' #boxGroupedStatsDesign').selectOption('nested');
  await expect(page.locator(root+' #boxGroupedStatsAnalysis')).toHaveValue('mixedEffectsREML');
  if(analysis==='mixedEffectsREMLPostHoc'){
    await page.locator(root+' #boxGroupedComparisonScope').selectOption('conditionsWithinGroup');
    await page.locator(root+' #boxGroupedMultiplicityFamily').selectOption('global');
    await page.locator(root+' #boxGroupedStatsCorrection').selectOption('holm');
  }
  await page.locator(root+' #boxComputeStats').click();
  await expect(page.locator(root+' #boxStatsStatus')).toContainText('Statistics up to date.',{timeout:40000});
  await expect(page.locator(root+' #statsResults')).toContainText('Estimated marginal means');
  return page.evaluate(()=>window.Main.session.workspaceState.activeTabId);
}
async function snapshot(page){
  return page.evaluate(()=>{
    const root=document.querySelector('#boxPage:not([hidden])');
    return {id:window.Main.session.workspaceState.activeTabId,
      design:root.querySelector('#boxGroupedStatsDesign')?.value,
      analysis:root.querySelector('#boxGroupedStatsAnalysis')?.value,
      scope:root.querySelector('#boxGroupedComparisonScope')?.value||null,
      correction:root.querySelector('#boxGroupedStatsCorrection')?.value,
      result:root.querySelector('#statsResults')?.textContent?.replace(/\s+/g,' ').trim()};
  });
}
async function activate(page,id){
  await page.locator('#workspaceTabsList .workspace-tab[data-tab-id="'+id+'"]').click({force:true});
  await waitForComponentOwnerReady(page,'box',{expectedTabId:id,requirePublished:true,requireIdle:true});
}
test('ordinary REML results and settings remain isolated and reopen without recalculation',async({page},testInfo)=>{
  test.setTimeout(180000);
  const issues=registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  const cases=buildCases();
  const a=await create(page,true,cases.find(c=>c.id==='balanced-two-way'),'mixedEffectsREMLPostHoc');
  const brackets=page.locator(root+' #boxPlot path.box-significance-annotation');
  const expectPairs=async()=>{
    await expect(brackets).toHaveCount(6,{timeout:30000});
    const actual=await brackets.evaluateAll(nodes=>nodes.map(node=>[
      Number(node.dataset.sigCellA),Number(node.dataset.sigCellB)].join(':')).sort());
    expect(actual).toEqual(['0:1','0:2','1:2','3:4','3:5','4:5']);
  };
  await expectPairs();
  for(const layout of ['separated','interleaved']){
    await page.locator(root+' #boxLayoutMode').selectOption(layout);
    await waitForComponentOwnerReady(page,'box',{requirePublished:true,requireIdle:true});
    await expectPairs();
    await expect(page.locator(root+' #boxStatsStatus')).toContainText('Statistics up to date.');
  }
  const toggle=page.locator(root+' #boxShowSignificance');
  await toggle.uncheck();
  await expect(brackets).toHaveCount(0);
  await toggle.check();
  await expectPairs();
  await page.locator(root+' #boxGraphType').selectOption('bar');
  await page.locator(root+' #boxLayoutMode').selectOption('stacked');
  await waitForComponentOwnerReady(page,'box',{requirePublished:true,requireIdle:true});
  await expect(toggle).toBeDisabled();
  await expect(brackets).toHaveCount(0);
  await expect(page.locator(root+' #boxStatsStatus')).toContainText('Statistics up to date.');
  await page.locator(root+' #boxLayoutMode').selectOption('interleaved');
  await waitForComponentOwnerReady(page,'box',{requirePublished:true,requireIdle:true});
  await expectPairs();
  await page.locator(root+' #boxFlipAxes').check();
  await waitForComponentOwnerReady(page,'box',{requirePublished:true,requireIdle:true});
  await expectPairs();
  await expect(brackets.first()).toHaveAttribute('data-sig-orientation','horizontal');
  const A=await snapshot(page);
  const b=await create(page,false,cases.find(c=>c.id==='small-unbalanced'),'mixedEffectsREML');
  const B=await snapshot(page);
  await expect(brackets).toHaveCount(0);
  expect(a).not.toBe(b);
  expect(A.result).not.toBe(B.result);
  await activate(page,a);
  await expect.poll(()=>snapshot(page)).toEqual(A);
  await expectPairs();
  const archive=(await saveWorkspaceArchive(page,testInfo.outputPath('reml-isolated.graph'),{
    scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE',reason:'e2e-reml'})).filePath;
  await openWorkspaceArchive(page,archive,{componentType:'box',timeout:40000});
  await waitForDocumentOpenComplete(page);
  const reopened=await page.evaluate(()=>window.Main.session.workspaceState.tabs.filter(t=>t.type==='box').map(t=>t.id));
  expect(reopened).toHaveLength(2);
  await activate(page,reopened[0]);
  await expect.poll(()=>snapshot(page),{timeout:30000}).toEqual({...A,id:reopened[0]});
  await expectPairs();
  await activate(page,reopened[1]);
  await expect.poll(()=>snapshot(page),{timeout:30000}).toEqual({...B,id:reopened[1]});
  await expect(brackets).toHaveCount(0);
  expect(issues.critical.filter(e=>e.kind!=='requestfailed')).toEqual([]);
});
test('grouped form preserves explicit pairing, reports effective families, and fits narrow panels',async({page},testInfo)=>{
  test.setTimeout(180000);
  const issues=registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1649,height:950});
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  await openComponentFromWelcome(page,{type:'box',pageId:'boxPage'},{first:true});
  await selectReplicateMode(page,'box','grouped');
  await clickExampleButton(page,'box');
  await waitForComponentOwnerReady(page,'box',{requirePublished:true,requireIdle:true});
  const field=id=>page.locator(root+' #'+id);
  await field('boxGroupedStatsAnalysis').selectOption('multipleComparisons');
  await expect(field('boxGroupedStatsDesign')).toHaveValue('independent');
  await field('boxGroupedComparisonScope').selectOption('groupsWithinCondition');
  await field('boxGroupedMultiplicityFamily').selectOption('within-scope');
  await expect(field('boxGroupedStatsCorrection')).toBeDisabled();
  await expect(field('statsCorrectionNote')).toContainText('3 families of 1');
  await expect(field('statsCorrectionNote')).toContainText('No multiplicity adjustment');
  await expect(field('statsPostHocHelp')).toBeHidden();
  await field('boxGroupedMultiplicityFamily').selectOption('global');
  await expect(field('boxGroupedStatsCorrection')).toBeEnabled();
  await field('boxGroupedStatsCorrection').selectOption('holm');
  await expect(field('statsCorrectionNote')).toContainText('1 family of 3');
  await field('boxGroupedComparisonScope').selectOption('conditionsWithinGroup');
  await expect(field('boxGroupedStatsDesign')).toHaveValue('independent');
  await field('boxComputeStats').click();
  await expect(field('boxStatsStatus')).toContainText('Statistics up to date.',{timeout:40000});
  await expect(field('statsResults')).toContainText('Welch t-test');
  const readSettings=()=>page.evaluate(()=>window.Components.box.getPayload().config.stats);
  const before=await readSettings();
  expect(before.groupedComparisonDesign).toBe('independent');
  await field('statsControls').screenshot({path:testInfo.outputPath('grouped-independent-form.png')});
  for(const width of [1200,1100,700]){
    await page.setViewportSize({width,height:950});
    const layout=await field('statsControls').evaluate(node=>{
      const bounds=node.getBoundingClientRect();
      const selects=[...node.querySelectorAll('select')].filter(el=>el.getBoundingClientRect().height>0);
      return {overflow:node.scrollWidth-node.clientWidth,inside:selects.every(el=>{
        const r=el.getBoundingClientRect();return r.left>=bounds.left-1&&r.right<=bounds.right+1;
      }),widths:selects.map(el=>el.getBoundingClientRect().width),
      ci:node.querySelector('#boxGroupedStatsCiLevel').getBoundingClientRect().width};
    });
    expect(layout.overflow).toBeLessThanOrEqual(1);
    expect(layout.inside).toBe(true);
    expect(Math.max(...layout.widths)-Math.min(...layout.widths)).toBeLessThanOrEqual(1);
    expect(layout.ci).toBeLessThanOrEqual(110);
  }
  await page.setViewportSize({width:1649,height:950});
  await field('boxGroupedStatsDesign').selectOption('nested');
  await expect(field('boxGroupedStatsAnalysis')).toHaveValue('mixedEffectsREML');
  await field('boxGroupedStatsAnalysis').selectOption('multipleComparisons');
  await field('boxGroupedComparisonScope').selectOption('conditionsWithinGroup');
  await field('boxComputeStats').click();
  await expect(field('boxStatsStatus')).toContainText('Statistics up to date.',{timeout:40000});
  await expect(field('statsResults')).toContainText('Paired t-test');
  const after=await readSettings();
  expect(after.groupedComparisonDesign).toBe('nested');
  expect(after.contextSignature).not.toBe(before.contextSignature);
  await field('boxStatsAdvancedParameters').locator('summary').click();
  await field('statsControls').screenshot({path:testInfo.outputPath('grouped-paired-form.png')});
  const archive=(await saveWorkspaceArchive(page,testInfo.outputPath('grouped-pairing.graph'),{
    scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE',reason:'e2e-grouped-pairing'})).filePath;
  await openWorkspaceArchive(page,archive,{componentType:'box',timeout:40000});
  await waitForDocumentOpenComplete(page);
  await waitForComponentOwnerReady(page,'box',{requirePublished:true,requireIdle:true});
  await expect(field('boxGroupedStatsDesign')).toHaveValue('nested');
  await expect(field('boxGroupedStatsAnalysis')).toHaveValue('multipleComparisons');
  await expect(field('boxGroupedComparisonScope')).toHaveValue('conditionsWithinGroup');
  await expect(field('statsResults')).toContainText('Paired t-test');
  await expect(field('boxStatsAdvancedParameters')).toHaveAttribute('open','');
  expect((await readSettings()).groupedComparisonDesign).toBe('nested');
  expect(issues.critical.filter(e=>e.kind!=='requestfailed')).toEqual([]);
});

