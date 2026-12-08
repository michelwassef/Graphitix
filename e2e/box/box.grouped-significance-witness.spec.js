const { privateWitnessUnavailable } = require('../helpers/privateWitness');
const {test,expect}=require('@playwright/test');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {waitForComponentOwnerReady}=require('../helpers/contractWaits');
const {registerIssueCollectors}=require('../helpers/diagnostics');
test('local NMDAR import computes and renders current grouped comparisons',async({page},testInfo)=>{
  test.skip(privateWitnessUnavailable('GRAPHITIX_REML_PRISM_WITNESS'), '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Local native witness not supplied');
  test.setTimeout(180000);
  const issues=registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1550,height:950});
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  await page.locator('#welcomeGraphFileInput').setInputFiles(process.env.GRAPHITIX_REML_PRISM_WITNESS);
  await expect.poll(()=>page.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.type==='box').length),{timeout:60000}).toBe(2);
  const notice=page.getByRole('region',{name:'Prism import notice'});
  await expect(notice).toBeVisible({timeout:60000});
  const ids=await page.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.type==='box').map(t=>t.id));
  for(const [i,id] of ids.entries()){
    await page.evaluate(id=>Main.tabs.activateTab(id,{reason:'local-native-witness'}),id);
    await waitForComponentOwnerReady(page,'box',{expectedTabId:id,requirePublished:true,requireIdle:true});
    const root=page.locator('#boxPage:not([hidden])');
    await expect(root.locator('#boxGroupedStatsAnalysis')).toHaveValue('mixedEffectsREML',{timeout:20000});
    await expect(root.locator('#boxGroupedStatsDesign')).toHaveValue('nested');
    await expect(root.locator('#boxGroupedComparisonScope')).toHaveValue('simpleEffects');
    await expect(root.locator('#boxAnalysisRecipeDetails')).toContainText('settings',{timeout:20000});
    // An inactive import may not have computed; exercise the ordinary calculation action.
    if(!(await root.locator('#boxStatsStatus').textContent()).includes('Statistics up to date.')){
      await root.locator('#boxComputeStats').click();
    }
    await expect(root.locator('#boxStatsStatus')).toContainText('Statistics up to date.',{timeout:40000});
    const toggle=root.locator('#boxShowSignificance');
    await expect(toggle).toBeEnabled();
    if(!(await toggle.isChecked()))await toggle.check();
    const paths=root.locator('#boxPlot path.box-significance-annotation');
    await expect(paths).toHaveCount(16,{timeout:30000});
    const pairs=await paths.evaluateAll(nodes=>nodes.map(node=>[Number(node.dataset.sigCellA),Number(node.dataset.sigCellB)]));
    for(const pair of pairs)for(const cell of pair)expect([1,2,3,4]).toContain(cell%6);
    const svg=root.locator('#boxPlot svg:not([data-box-pending-render="1"]):not([aria-hidden="true"])').first();
    await expect.poll(()=>svg.evaluate(node=>{
      const box=node.closest('.svgbox');
      const viewport=node.closest('.resizer-zoom-viewport');
      const frame=box?.closest('.graph-frame');
      const bounds=node.getBoundingClientRect();
      const outer=frame?.getBoundingClientRect();
      return box?.dataset.graphContentEnvelope==='true' &&
        (!viewport || getComputedStyle(viewport).overflow==='visible') &&
        !!outer && bounds.top>=outer.top-1 && bounds.bottom<=outer.bottom+1;
    })).toBe(true);
    await svg.screenshot({path:testInfo.outputPath('nmdar-'+i+'.png')});
  }
  expect(issues.critical.filter(e=>e.kind!=='requestfailed')).toEqual([]);
});