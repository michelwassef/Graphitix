const { selectReplicateMode } = require('../helpers/uiDriver');
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, clickExpectedExampleButton } = require('../helpers/workspaceDriver');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');

async function expectControlVisibility(locator, visible){
  if(visible){
    await expect(locator).toBeVisible();
    await expect(locator).not.toHaveAttribute('hidden');
  }else{
    await expect(locator).toBeHidden();
    await expect(locator).toHaveAttribute('hidden', '');
  }
}

test('Box conditional graph controls follow graph type and table format', async ({ page }) => {
  test.setTimeout(90_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });

  const graphType = page.locator('#boxGraphType');
  const summary = page.locator('#boxIndividualSummaryCtl');
  const pointMode = page.locator('#boxPointModeCtl');
  const whiskerRuleSelect = page.locator('#boxWhiskerRule');
  const whiskerCustom = page.locator('#boxWhiskerCustomLabel');
  const errorMode = page.locator('#boxErrorModeCtl');
  const whiskerRow = page.locator('#boxGraphWhiskerRow');
  const whiskerRule = page.locator('#boxWhiskerRuleCtl');
  const whiskerCaps = page.locator('#boxShowCapsCtl');
  const violinBandwidth = page.locator('#boxViolinBandwidthCtl');
  const violinExtent = page.locator('#boxViolinExtentCtl');
  const violinSamples = page.locator('#boxViolinSamplesCtl');
  const layoutMode = page.locator('#boxLayoutModeCtl');
  const significanceRow = page.locator('#boxGraphSignificanceRow');
  const significanceControls = page.locator('#boxSignificanceControls');

  await graphType.selectOption('strip');
  await expect(summary).toBeVisible();
  await expect(summary).not.toHaveAttribute('hidden');
  await expect(summary).toHaveJSProperty('style.display', '');
  await expectControlVisibility(pointMode, false);
  await expect(pointMode).toHaveJSProperty('style.display', '');
  await expectControlVisibility(whiskerCustom, false);
  await expect(whiskerCustom).toHaveJSProperty('style.display', '');
  await expectControlVisibility(significanceControls, true);
  await expect(significanceControls).toHaveJSProperty('style.display', '');
  await expectControlVisibility(errorMode, false);
  await expectControlVisibility(whiskerRow, false);
  await expectControlVisibility(whiskerRule, false);
  await expectControlVisibility(whiskerCaps, false);
  await expectControlVisibility(violinBandwidth, false);
  await expectControlVisibility(violinExtent, false);
  await expectControlVisibility(violinSamples, false);
  await expectControlVisibility(layoutMode, false);
  await expect(significanceRow).toHaveAttribute('hidden', '');

  await graphType.selectOption('bar');
  await expect(summary).toBeVisible();
  await expectControlVisibility(pointMode, true);
  await expectControlVisibility(errorMode, true);
  await expectControlVisibility(whiskerRow, false);
  await expectControlVisibility(whiskerRule, false);
  await expectControlVisibility(whiskerCaps, false);
  await expect(significanceRow).toHaveAttribute('hidden', '');

  await graphType.selectOption('violin');
  await expect(summary).toBeHidden();
  await expectControlVisibility(pointMode, true);
  await expectControlVisibility(errorMode, false);
  await expectControlVisibility(whiskerRow, true);
  await expectControlVisibility(whiskerRule, true);
  await expectControlVisibility(whiskerCaps, false);
  await expectControlVisibility(violinBandwidth, true);
  await expectControlVisibility(violinExtent, true);
  await expectControlVisibility(violinSamples, true);
  await expect(significanceRow).not.toHaveAttribute('hidden');

  await graphType.selectOption('box');
  await expect(summary).toBeHidden();
  await expectControlVisibility(pointMode, true);
  await expectControlVisibility(whiskerRow, true);
  await expectControlVisibility(whiskerRule, true);
  await expectControlVisibility(whiskerCaps, true);
  await whiskerRuleSelect.selectOption('custom');
  await expectControlVisibility(whiskerCustom, true);
  await expect(whiskerCustom).toHaveJSProperty('style.display', '');
  await whiskerRuleSelect.selectOption('iqr15');
  await expectControlVisibility(whiskerCustom, false);
  await expect(significanceRow).not.toHaveAttribute('hidden');

  await selectReplicateMode(page, 'box', 'grouped');
  await expectControlVisibility(layoutMode, true);
  await expectControlVisibility(significanceControls, true);
  await expect(page.locator('#boxShowSignificance')).toBeDisabled();
  await expect(significanceControls).toHaveJSProperty('style.display', '');
  await selectReplicateMode(page, 'box', 'single');
  await expectControlVisibility(layoutMode, false);
  await expectControlVisibility(significanceControls, true);
});

test('Box conditional controls restore after archive reopen', async ({ page }) => {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true, loadExample: true });

  await page.locator('#boxGraphType').selectOption('box');
  await page.locator('#boxWhiskerRule').selectOption('custom');
  await selectReplicateMode(page, 'box', 'grouped');
  await expectControlVisibility(page.locator('#boxWhiskerCustomLabel'), true);
  await expectControlVisibility(page.locator('#boxViolinBandwidthCtl'), false);
  await expectControlVisibility(page.locator('#boxLayoutModeCtl'), true);
  await waitForComponentOwnerReady(page, 'box', {
    requireMountedRoot: true,
    requirePublished: true,
    requireIdle: true,
    timeout: 30_000
  });

  const archive = await buildWorkspaceArchive(page, {
    scope: 'workspace',
    snapshotKind: 'document-snapshot',
    compression: 'STORE',
    reason: 'e2e-box-conditional-controls-reopen'
  });
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), {
    fileName: 'box-conditional-controls.graph',
    componentType: 'box',
    timeout: 60_000
  });

  await waitForComponentOwnerReady(page, 'box', {
    requireMountedRoot: true,
    requirePublished: true,
    requireIdle: true,
    timeout: 60_000
  });
  await expect(page.locator('#boxGraphType')).toHaveValue('box');
  await expect(page.locator('#boxTableFormat')).toHaveValue('grouped');
  await expectControlVisibility(page.locator('#boxWhiskerCustomLabel'), true);
  await expectControlVisibility(page.locator('#boxViolinBandwidthCtl'), false);
  await expectControlVisibility(page.locator('#boxLayoutModeCtl'), true);
  await expectControlVisibility(page.locator('#boxErrorModeCtl'), false);
  await expectControlVisibility(page.locator('#boxSignificanceControls'), true);
  await expect(page.locator('#boxShowSignificance')).toBeDisabled();

  await page.locator('#boxGraphType').selectOption('violin');
  await waitForComponentOwnerReady(page, 'box', {
    requireMountedRoot: true,
    requirePublished: true,
    requireIdle: true,
    timeout: 30_000
  });
  await expectControlVisibility(page.locator('#boxViolinBandwidthCtl'), true);
});

test('Box grouped spacing settings remain aligned and usable at desktop and narrow widths', async ({page},testInfo) => {
  test.setTimeout(180_000);
  await page.setViewportSize({width:1550,height:950});
  await installLocalCdnOverrides(page);
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  await openComponentFromWelcome(page,{type:'box',pageId:'boxPage'},{first:true});
  await selectReplicateMode(page,'box','grouped');
  await clickExpectedExampleButton(page,'boxLoadExample');
  const ready=()=>waitForComponentOwnerReady(page,'box',{requireMountedRoot:true,requirePublished:true,requireIdle:true,timeout:30_000});
  await ready();
  await page.locator('#boxGraphType').selectOption('bar');
  await page.locator('#boxPointMode').selectOption('overlay');
  await page.locator('#boxLayoutMode').selectOption('interleaved');
  await ready();

  const group=page.locator('#boxLayoutModeCtl');
  const graph=page.locator('#boxPage fieldset[data-graph-selection-fieldset="1"]');
  const spacing=page.locator('#boxGroupSpacingCtl');
  const fields=['boxAdjacentGap','boxBetweenClusters','boxGroupEndInset'];
  await expect(group.locator('#boxGroupedLayoutHeading')).toHaveText('Grouped layout');
  await expect(graph.locator('#boxGroupSpacingCtl')).toHaveCount(1);
  await expect(page.getByLabel('Within condition (%)',{exact:true})).toHaveValue('');
  await expect(page.getByLabel('Within condition (%)',{exact:true})).toHaveAttribute('placeholder','Default · 50');
  await expect(page.getByLabel('Arrangement',{exact:true})).toHaveValue('interleaved');
  for(const [width,height,gap] of [[1550,950,'0'],[1319,760,'100'],[1000,900,'50']]){
    await page.setViewportSize({width,height});
    await expect(spacing).toBeVisible();
    // Test the initial visible panel before any helper scrolls controls into view.
    // The desktop screenshot must show all three controls at once.
    if(width>=1319){
      const initial=await spacing.evaluate((node,ids)=>ids.map(id=>{
        const el=node.querySelector('#'+id),r=el.getBoundingClientRect();
        const x=r.left+r.width/2,y=r.top+r.height/2;
        return {id,top:r.top,bottom:r.bottom,viewportHeight:innerHeight,
          reachable:document.elementFromPoint(x,y)===el};
      }),fields);
      for(const row of initial){
        expect(row.top).toBeGreaterThanOrEqual(0);
        expect(row.bottom).toBeLessThanOrEqual(row.viewportHeight);
        expect(row.reachable).toBe(true);
      }
      await page.screenshot({path:testInfo.outputPath('grouped-initial-'+width+'.png')});
    }
    await group.scrollIntoViewIfNeeded();
    const layout=await spacing.evaluate((node,ids)=>{
      const rect=el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height};};
      const root=rect(node);
      const rows=ids.map(id=>{
        const input=node.querySelector('#'+id),label=node.querySelector('label[for="'+id+'"]');
        const style=getComputedStyle(input);
        const context=document.createElement('canvas').getContext('2d');
        context.font=style.font;
        const textWidth=context.measureText(input.value||input.placeholder).width;
        // Firefox's number-input clientWidth already excludes the native spin
        // control. Reserve at least 20px from the border-box interior, rather
        // than subtracting that reserve twice in engines that exclude it.
        const padding=parseFloat(style.paddingLeft)+parseFloat(style.paddingRight);
        const interior=input.getBoundingClientRect().width-parseFloat(style.borderLeftWidth)-parseFloat(style.borderRightWidth);
        const availableWidth=Math.min(input.clientWidth,interior-20)-padding;
        return {id,input:rect(input),label:rect(label),availableWidth,textWidth,clientWidth:input.clientWidth,interior};
      });
      return {root,rows,overflow:node.scrollWidth-node.clientWidth,viewport:{width:innerWidth,height:innerHeight}};
    },fields);
    expect(layout.overflow).toBeLessThanOrEqual(1);
    expect(layout.root.width).toBeGreaterThan(100);
    for(const row of layout.rows){
      expect(row.input.left).toBeCloseTo(layout.rows[0].input.left,0);
      expect(row.input.width).toBeCloseTo(layout.rows[0].input.width,0);
      expect(row.input.height).toBeCloseTo(layout.rows[0].input.height,0);
      expect(row.label.right).toBeLessThanOrEqual(row.input.left);
      expect(row.input.right).toBeLessThanOrEqual(layout.root.right+1);
      expect(row.availableWidth).toBeGreaterThanOrEqual(row.textWidth);
    }
    const input=page.locator('#boxAdjacentGap');
    await input.scrollIntoViewIfNeeded();
    const bounds=await input.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x+bounds.width).toBeLessThanOrEqual(width+1);
    await page.mouse.click(bounds.x+bounds.width/2,bounds.y+bounds.height/2);
    await expect(input).toBeFocused();
    await input.fill(gap);
    await input.press('Tab');
    await ready();
    await expect(input).toHaveValue(gap==='50'?'':gap);
    if(gap==='50') await expect(input).toHaveAttribute('placeholder','Default · 50');
    await expect.poll(()=>page.evaluate(()=>Main.session.getActiveTab().payload.config.groupSpacing?.adjacentGapPercent??50)).toBe(Number(gap));
    await group.screenshot({path:testInfo.outputPath('grouped-layout-'+width+'.jpg'),type:'jpeg',quality:78});
    await graph.screenshot({path:testInfo.outputPath('graph-controls-'+width+'.jpg'),type:'jpeg',quality:78});
    console.log('GROUPED_UI',JSON.stringify({width,layout}));
  }
  await page.locator('#boxLayoutMode').selectOption('separated');
  await ready();
  await expect(group).toBeVisible();
  await expect(spacing).toBeHidden();
  await page.locator('#boxLayoutMode').selectOption('interleaved');
  await ready();
  await expect(spacing).toBeVisible();
  await page.locator('#boxGraphType').selectOption('strip');
  await ready();
  await expect(page.locator('#boxAdjacentGapCtl')).toBeVisible();
  await expect(page.locator('#boxBetweenClusters')).toBeVisible();
  await selectReplicateMode(page,'box','single');
  await ready();
  await expect(group).toBeHidden();
});

for(const tableFormat of ['single','grouped']){
  test('Box '+tableFormat+' graph controls have semantic visibility and order for all six graph types',async({page},testInfo)=>{
    test.setTimeout(180_000);
    await page.setViewportSize({width:1550,height:950});
    await installLocalCdnOverrides(page);
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    await openComponentFromWelcome(page,{type:'box',pageId:'boxPage'},{first:true});
    if(tableFormat==='grouped') await selectReplicateMode(page,'box','grouped');
    await clickExpectedExampleButton(page,'boxLoadExample');
    const ready=()=>waitForComponentOwnerReady(page,'box',{requireMountedRoot:true,requirePublished:true,requireIdle:true,timeout:30_000});
    await ready();
    const root=page.locator('#boxPage:not([hidden])');
    const fieldset=root.locator('fieldset[data-graph-selection-fieldset="1"]');
    const loc=id=>root.locator('#'+id);
    const visible=async(id,value)=>{
      const node=loc(id);
      if(value) await expect(node).toBeVisible();
      else await expect(node).toBeHidden();
    };
    const quartile=async(inGraph,value)=>{
      await expect(root.locator('#boxQuartileMethod')).toHaveCount(1);
      await expect(fieldset.locator('#boxQuartileMethod')).toHaveCount(inGraph?1:0);
      await expect(loc('boxStatsQuartileMethodHost').locator('#boxQuartileMethod')).toHaveCount(inGraph?0:1);
      await expect(loc('boxQuartileMethod')).toHaveValue(value);
      await expect(loc('boxQuartileMethod')).toBeEnabled();
      await visible('boxGraphQuartileMethodHost',inGraph);
      await visible('boxStatsQuartileMethodHost',!inGraph);
    };
    const before=async(a,b)=>{
      expect(await root.evaluate((el,[a,b])=>{
        const x=el.querySelector('#'+a),y=el.querySelector('#'+b);
        return !!(x.compareDocumentPosition(y)&Node.DOCUMENT_POSITION_FOLLOWING);
      },[a,b])).toBe(true);
    };
    // Default and explicit raw convention must survive graph-type and summary
    // transitions without inventing separate scientific settings.
    await loc('boxGraphType').selectOption('box');await ready();
    await loc('boxQuartileMethod').selectOption('prism');await ready();
    for(const graphType of ['box','notched','violin','bar','point','strip']){
      await loc('boxGraphType').selectOption(graphType);await ready();
      const distribution=['box','notched','violin'].includes(graphType);
      const usesSummary=['bar','point','strip'].includes(graphType);
      const bodyBearing=['box','notched','violin','bar'].includes(graphType);
      if(bodyBearing){await loc('boxPointMode').selectOption('overlay');await ready();}
      if(tableFormat==='grouped'){await loc('boxLayoutMode').selectOption('interleaved');await ready();}
      await visible('boxGraphWhiskerRow',distribution);
      await visible('boxWhiskerRuleCtl',distribution);
      await visible('boxShowCapsCtl',graphType==='box'||graphType==='notched');
      for(const id of ['boxViolinBandwidthCtl','boxViolinExtentCtl','boxViolinSamplesCtl'])await visible(id,graphType==='violin');
      await visible('boxPointModeCtl',bodyBearing);
      await visible('boxIndividualSummaryCtl',usesSummary);
      await visible('boxLayoutModeCtl',tableFormat==='grouped');
      if(tableFormat==='grouped'){
        await visible('boxGroupSpacingCtl',true);
        await visible('boxAdjacentGapCtl',true);
        for(const id of ['boxGraphPrimaryRow','boxConnectPointsCtl','boxGraphWhiskerRow','boxIndividualSummaryCtl','boxSummaryScopeCtl','boxSummaryCenterCtl','boxPointErrorModeCtl','boxErrorModeCtl','boxViolinBandwidthCtl','boxViolinExtentCtl','boxViolinSamplesCtl','boxGraphQuartileMethodHost']){
          await before(id,'boxLayoutModeCtl');
        }
        await before('boxLayoutModeCtl','boxStatsFigureControls');
      }
      await before('boxStripObservationsCtl','boxConnectPointsCtl');
      if(distribution){
        await quartile(true,'prism');
        await visible('boxErrorModeCtl',false);await visible('boxPointErrorModeCtl',false);
        if(graphType!=='violin'){
          await loc('boxWhiskerRule').selectOption('custom');await ready();
          await visible('boxWhiskerCustomLabel',true);
          await loc('boxWhiskerRule').selectOption('iqr15');await ready();
          await visible('boxWhiskerCustomLabel',false);
        }
      }else{
        for(const [summary,hasInterval,usesQuartile] of [['mean-sd',true,false],['mean-sem',true,false],['mean-point',false,false],['median-range',true,false],['median-ci',true,false],['median-iqr',true,true]]){
          await loc('boxIndividualSummary').selectOption(summary);await ready();
          await quartile(usesQuartile,'prism');
          await visible('boxErrorModeCtl',graphType==='bar'&&hasInterval);
          await visible('boxPointErrorModeCtl',graphType==='point'&&hasInterval);
          await visible('boxSummaryCenterCtl',graphType!=='bar');
          await visible('boxSummaryScopeCtl',graphType!=='bar'&&tableFormat==='grouped');
          await visible('boxConnectSummariesCtl',graphType==='point');
        }
        await loc('boxIndividualSummary').selectOption('mean-sd');await ready();
        if(graphType!=='bar'){
          const observations=loc('boxStripObservations');
          const connections=loc('boxConnectPointsAcrossDatasets');
          const original=await observations.isChecked();
          await observations.uncheck();await ready();
          await expect(connections).toBeDisabled();
          await observations.check();await ready();
          await expect(connections).toBeEnabled();
          await observations.setChecked(original);await ready();
        }
      }
      // Capture the complete graph settings, not just the changed row.
      await fieldset.screenshot({path:testInfo.outputPath(tableFormat+'-'+graphType+'.png')});
    }
    await loc('boxGraphType').selectOption('bar');await ready();
    await loc('boxIndividualSummary').selectOption('mean-sd');await ready();
    await quartile(false,'prism');
    // Editing the descriptive-statistics control updates the same owner.
    await loc('boxQuartileMethod').selectOption('linear');await ready();
    await quartile(false,'linear');
    await expect.poll(()=>page.evaluate(()=>Main.session.getActiveTab().payload.config.quartileMethod??'linear')).toBe('linear');
    await loc('boxGraphType').selectOption('box');await ready();
    await quartile(true,'linear');
    await loc('boxQuartileMethod').selectOption('prism');await ready();
    await loc('boxGraphType').selectOption('bar');await ready();
    await quartile(false,'prism');
    const archive=await buildWorkspaceArchive(page,{useWorker:false,includeRenderCacheInSnapshot:false});
    await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'box'});
    await ready();
    await expect(loc('boxGraphType')).toHaveValue('bar');
    await quartile(false,'prism');
    await loc('boxGraphType').selectOption('box');await ready();
    await quartile(true,'prism');
  });
}

for(const tableFormat of ['column','grouped']){
  test('Box entered '+tableFormat+' summary graph controls exclude raw-only settings',async({page},testInfo)=>{
    test.setTimeout(150_000);
    await page.setViewportSize({width:1550,height:950});
    await installLocalCdnOverrides(page);
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    await openComponentFromWelcome(page,{type:'box',pageId:'boxPage'},{first:true,loadExample:true});
    const ready=()=>waitForComponentOwnerReady(page,'box',{requireMountedRoot:true,requirePublished:true,requireIdle:true,timeout:30_000});
    await ready();
    await page.locator('#boxGraphType').selectOption('box');await ready();
    await page.locator('#boxQuartileMethod').selectOption('prism');await ready();
    const rawId=await page.evaluate(()=>Main.session.getActiveTab().id);
    const schema={layout:tableFormat,datasets:8,format:{version:1,kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true},orientation:'rows',...(tableFormat==='grouped'?{conditionsPerGroup:4}:{})};
    expect(await page.evaluate(async schema=>Main.tabs.createIndependentInputTab(Main.session.getActiveTab().id,schema,{rows:1}),schema)).toBe(true);
    // An empty entered-summary table is initialized but cannot publish a graph yet.
    await waitForComponentOwnerReady(page,'box',{requireMountedRoot:true,requireIdle:true,timeout:30_000});
    await clickExpectedExampleButton(page,'boxLoadExample');await ready();
    const root=page.locator('#boxPage:not([hidden])');
    const loc=id=>root.locator('#'+id);
    const assertMode=async graphType=>{
      await expect(loc('boxGraphType')).toHaveValue(graphType);
      await expect(loc('boxQuartileMethod')).toHaveCount(1);
      await expect(loc('boxQuartileMethod')).toBeHidden();
      await expect(loc('boxQuartileMethod')).toBeDisabled();
      await expect(loc('boxGraphQuartileMethodHost')).toBeHidden();
      await expect(loc('boxStatsQuartileMethodHost')).toBeHidden();
      for(const id of ['boxPointModeCtl','boxWhiskerRuleCtl','boxShowCapsCtl','boxIndividualSummaryCtl','boxStripObservationsCtl','boxSummaryScopeCtl','boxViolinBandwidthCtl','boxViolinExtentCtl','boxViolinSamplesCtl'])await expect(loc(id),id).toBeHidden();
      if(graphType==='point')await expect(loc('boxSummaryCenterCtl')).toBeVisible();else await expect(loc('boxSummaryCenterCtl')).toBeHidden();
      if(tableFormat==='grouped')await expect(loc('boxLayoutModeCtl')).toBeVisible();
      else await expect(loc('boxLayoutModeCtl')).toBeHidden();
      const display=root.locator('[data-summary-display-control]');
      await expect(display).toHaveCount(1);
      await expect(display).toBeVisible();
      for(const id of ['boxPointErrorModeCtl','boxErrorModeCtl','boxLayoutModeCtl','boxStatsFigureControls']){
        expect(await display.evaluate((node,id)=>{
          const target=node.closest('fieldset').querySelector('#'+id);
          return !!(node.compareDocumentPosition(target)&Node.DOCUMENT_POSITION_FOLLOWING);
        },id),id).toBe(true);
      }
      await root.locator('fieldset[data-graph-selection-fieldset="1"]').screenshot({path:testInfo.outputPath(tableFormat+'-'+graphType+'-entered.png')});
    };
    for(const graphType of ['bar','point']){
      await loc('boxGraphType').selectOption(graphType);await ready();
      await assertMode(graphType);
    }
    const metric=root.getByRole('combobox',{name:'Displayed uncertainty',exact:true});
    await metric.selectOption('none');await ready();
    await expect(loc('boxPointErrorModeCtl')).toBeHidden();
    await metric.selectOption('ci');await ready();
    await expect(loc('boxPointErrorModeCtl')).toBeVisible();
    await expect(root.getByRole('combobox',{name:'Confidence level',exact:true})).toBeVisible();
    await metric.selectOption('entered');await ready();
    await expect(root.locator('[data-summary-confidence-level]')).toBeHidden();
    const summaryId=await page.evaluate(()=>Main.session.getActiveTab().id);
    await page.evaluate(id=>Main.tabs.activateTab(id),rawId);await ready();
    await expect(root.locator('[data-summary-display-control]')).toBeHidden();
    await expect(loc('boxQuartileMethod')).toBeVisible();await expect(loc('boxQuartileMethod')).toHaveValue('prism');
    await page.evaluate(id=>Main.tabs.activateTab(id),summaryId);await ready();
    await assertMode('point');
    const archive=await buildWorkspaceArchive(page,{useWorker:false,includeRenderCacheInSnapshot:false});
    await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'box'});await ready();
    await assertMode('point');
  });
}
