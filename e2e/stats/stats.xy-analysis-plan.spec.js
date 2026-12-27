const {test,expect}=require('@playwright/test');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {openComponentFromWelcome,waitForDocumentOpenComplete}=require('../helpers/workspaceDriver');
const {selectReplicateMode,clickExampleButton,activateTab}=require('../helpers/uiDriver');
const {saveWorkspaceArchive,openWorkspaceArchive,parseWorkspaceArchive}=require('../helpers/archiveDriver');
const {waitForComponentOwnerReady}=require('../helpers/contractWaits');
for(const type of ['scatter','line']) test(`${type}: explicit grouped XY comparisons`,async({page},info)=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:1600,height:1100});
 const errors=[];page.on('pageerror',error=>errors.push(String(error)));
 await installLocalCdnOverrides(page);
 await page.goto('/index.html',{waitUntil:'domcontentloaded'});
 await openComponentFromWelcome(page,{type,pageId:type+'Page'},{first:true});
 await selectReplicateMode(page,type,'grouped');
 await clickExampleButton(page,type);
 await waitForComponentOwnerReady(page,type,{requireIdle:true});
 const root=page.locator('#'+type+'Page:not([hidden])');
 const control=root.locator('#'+type+'ComparisonIntent');
 const compute=root.locator('#'+type+'ComputeStats');
 const status=root.locator('#'+type+'StatsStatus');
 const results=root.locator('#'+type+'StatsResults');
 await expect(control).toBeVisible();
 await expect(control).toHaveValue('none');
 await compute.click();await expect(status).toContainText('Statistics up to date',{timeout:30000});
 await expect(results.getByText('Between-dataset comparisons',{exact:true})).toHaveCount(0);
 await control.selectOption('pairwiseSlopes');
 await compute.click();await expect(status).toContainText('Statistics up to date',{timeout:30000});
 await expect(results.getByText('Between-dataset comparisons',{exact:true})).toBeVisible();
 await expect(results.getByText('Holm-adjusted p',{exact:true})).toBeVisible();
 await root.locator('.stats-analysis-settings').screenshot({path:info.outputPath(type+'-wide.png')});
 await page.setViewportSize({width:760,height:900});
 await root.locator('.stats-analysis-settings').screenshot({path:info.outputPath(type+'-narrow.png')});
 await control.selectOption('none');await compute.click();await expect(status).toContainText('Statistics up to date',{timeout:30000});
 await expect(results.getByText('Between-dataset comparisons',{exact:true})).toHaveCount(0);
 expect(errors).toEqual([]);
});


async function openOrdinaryPredictionFixture(page,type,{summary,grouped,mode='linear'}){
  const errors=[];page.on('pageerror',error=>errors.push(String(error)));
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1600,height:1100});
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  await openComponentFromWelcome(page,{type,pageId:type+'Page'},{first:true});
  const ready=()=>waitForComponentOwnerReady(page,type,{requireMountedRoot:true,requireIdle:true});
  await ready();
  const datasets=grouped?2:1;
  const values=mode==='linear'?Array.from({length:6},(_,i)=>[i+1,2*(i+1)+1+.1*Math.sin(i),3*(i+1)+2+.1*Math.sin(i)])
    :Array.from({length:17},(_,i)=>{
      const x=-3+i*.375,a=mode==='doseResponse5pl'?1.7:1;
      return [x,2+8/(1+10**((.15-x)*1.1))**a+.025*Math.sin(i*1.7),
        4+10/(1+10**((-.2-x)*-1.2))**a+.025*Math.cos(i*1.7)];
    });
  if(summary){
    const schema={layout:'xy',datasets,format:{version:1,kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true}};
    const matrix=[['X',...Array.from({length:datasets},(_,i)=>['Series '+(i+1),'','']).flat()],
      ...values.map(([x,...y])=>[x,...y.slice(0,datasets).flatMap(v=>[v,.25,4])])];
    while(matrix.length<53) matrix.push(Array(1+datasets*3).fill(''));
    expect(await page.evaluate(async({schema,matrix})=>Main.tabs.createIndependentInputTab(Main.session.getActiveTab().id,schema,{rows:52,matrix}),{schema,matrix})).toBe(true);
  }else{
    if(grouped){
      await selectReplicateMode(page,type,'grouped');await ready();
      await page.locator('#'+type+'Replicates').evaluate(el=>{el.value='2';el.dispatchEvent(new Event('change',{bubbles:true}));});
      await ready();
    }
    const matrix=[['X',...Array.from({length:datasets},(_,i)=>grouped?['Series '+(i+1),'']:['Y']).flat()],
      ...values.map(([x,...y])=>[x,...y.slice(0,datasets).flatMap(v=>grouped?[v-.1,v+.1]:[v])])]
      .map((row,i)=>type==='scatter'?[i?'p'+i:'Label',...row]:row);
    await page.evaluate(matrix=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).loadData(matrix,{source:'e2e-xy-predictions',recordUndo:true}),matrix);
  }
  await ready();
  const root=page.locator('#'+type+'Page:not([hidden])');
  const statsTab=root.getByRole('tab',{name:'Statistics',exact:true});
  if(await statsTab.count())await statsTab.click();
  await root.locator('#'+type+'RegressionMode').selectOption(mode);
  await ready();
  const host=root.locator('#'+type+'PredictionControls');
  await expect(host).toBeVisible({timeout:20000});
  await host.locator('summary').click();
  const enable=host.getByRole('checkbox',{name:'Enable predictions and interpolation'});
  await enable.check();
  // Match the actual accessible combobox name, not the text content of
  // the wrapping label (which also includes the option captions).
  await expect(host.getByRole('combobox',{name:'Datasets',exact:true})).toHaveCount(grouped?1:0);
  await host.getByLabel('Additional targets (one per line or tab-separated)').fill('2.5');
  await host.getByRole('button',{name:'Add targets'}).click();
  const target=host.getByLabel('X target 1',{exact:true});
  await expect(target).toHaveValue('2.5');
  const read=(targetPage=page)=>targetPage.evaluate(type=>{
    const tab=Main.session.getActiveTab(),owner=Components[type].__testHooks.getSession(tab.id);
    const manager=owner.managers.dataViews;
    const view=manager?.getViews().find(v=>v.computationKey===type+':predictions');
    const preferences=type==='scatter'?tab.payload.config.stats:tab.payload.config.regression;
    const fit=type==='scatter'?owner.state.stats.contextSignature:owner.state.statsState.signature;
    const observationUnit=tab.payload.config.inputData?preferences.summaryObservationUnit:preferences.observationUnit;
    return {id:tab.id,sourceId:tab.datasetId||tab.payload.sourceAxes?.sourceId,datasetId:tab.datasetId??null,
      settings:preferences.predictionSettings,expanded:preferences.predictionExpanded,showIdentities:preferences.predictionShowIdentities===true,
      observationUnit,fit,raw:manager.getView('raw').data,activeViewId:manager.getActiveViewId(),
      analysisViewId:manager.getAnalysisViewId(),
      view:view?{id:view.id,revision:view.revision,stale:view.sourceDataStale,data:view.data,report:view.summary?.report,
        archiveVerified:Shared.dataViewPersistence.verifyXYPredictionArchiveReceipt(view)}:null,
      current:Shared.statsInference.isXYPredictionOutputCurrent({owner,componentKey:type,
        settings:preferences.predictionSettings,fitSignature:fit}),
      cache:owner.cache.xyFit?.stats()};
  },type);
  await expect.poll(async()=>(await read()).settings?.targets?.[0]?.target).toBe(2.5);
  const compute=async()=>{
    await expect(root.locator('#'+type+'ComputeStats')).toBeEnabled({timeout:20000});
    await root.locator('#'+type+'ComputeStats').click();
    await expect.poll(async()=>(await read()).current,{timeout:35000}).toBe(true);
    await expect(root.locator('#'+type+'StatsStatus')).toContainText('Statistics up to date',{timeout:35000});
    return read();
  };
  return {root,host,target,read,compute,ready,errors,datasets};
}

for(const type of ['scatter','line']){
  test(type+': stale report reopens with its accepted fit and publishes the latest request',async({page},info)=>{
    test.setTimeout(180000);
    const {root,target,read,compute,ready,errors}=await openOrdinaryPredictionFixture(page,type,{summary:false,grouped:false});
    const first=await compute();
    await target.fill('4.5');await target.press('Tab');
    await expect.poll(async()=>(await read()).view?.stale).toBe(true);
    const pending=await read();
    expect(pending.fit).toBe(first.fit);
    expect(pending.current).toBe(false);
    const button=root.locator('#'+type+'ComputeStats');
    await expect(button).toHaveText('Update predictions');
    await expect(root.locator('#'+type+'StatsStatus')).toContainText('Fit is up to date');
    const archive=info.outputPath(type+'-pending.graph');
    const bytes=await saveWorkspaceArchive(page,archive,{scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE',payloadMode:'full'});
    const saved=await parseWorkspaceArchive(page,bytes.base64);
    const payload=saved.session.tabs[saved.session.activeIndex].payload;
    expect(payload.config.stats.ordinaryFitArchive).toBeTruthy();
    await openWorkspaceArchive(page,archive,{componentType:type,timeout:60000});
    await waitForDocumentOpenComplete(page);await ready();
    const restored=await read();
    expect(restored.settings).toEqual(pending.settings);
    expect(restored.raw).toEqual(pending.raw);
    expect(restored.fit).toBe(pending.fit);
    expect(restored.current).toBe(false);
    expect(restored.view).toEqual(pending.view);
    expect(restored.cache).toMatchObject({size:1,misses:0});
    await expect(button).toHaveText('Update predictions');
    const updated=await compute();
    expect(updated.fit).toBe(first.fit);
    expect(updated.view.id).toBe(first.view.id);
    expect(updated.settings.targets[0].id).toBe(first.settings.targets[0].id);
    expect(updated.view.report.outcomes[0].estimate).toBeCloseTo(9.9733428297,6);
    expect(updated.cache).toMatchObject({size:1,misses:0,hits:restored.cache.hits+1});
    await root.getByRole('button',{name:'Predictions, computed read-only data',exact:true}).click();
    await ready();
    await root.locator('#'+type+'ComputeStats').scrollIntoViewIfNeeded();
    await page.screenshot({path:info.outputPath('current-report-and-action.png')});
    const current=await read();
    const second=info.outputPath(type+'-current.graph');
    await saveWorkspaceArchive(page,second,{scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE',payloadMode:'adaptive'});
    await openWorkspaceArchive(page,second,{componentType:type,timeout:60000});
    await waitForDocumentOpenComplete(page);await ready();
    const reopened=await read();
    expect(reopened.current).toBe(true);
    expect(reopened.view).toEqual(current.view);
    expect(reopened.settings).toEqual(current.settings);
    expect(reopened.fit).toBe(current.fit);
    expect(reopened.raw).toEqual(current.raw);
    expect(reopened.activeViewId).toBe(current.activeViewId);
    expect(reopened.cache).toMatchObject({size:1,misses:0});
    expect(errors).toEqual([]);
  });
}

for(const mode of ['doseResponse4pl','doseResponse5pl'])for(const type of ['scatter','line'])
for(const summary of [false,true])for(const grouped of [false,true]){
  test(type+': nonlinear predictions '+mode+' '+(summary?'summary':'raw')+' '+(grouped?'grouped':'single'),async({page,browser},info)=>{
    test.setTimeout(300000);
    const {root,host,target,read,compute,ready,errors,datasets}=await openOrdinaryPredictionFixture(page,type,{summary,grouped,mode});
    await host.getByRole('combobox',{name:'Forward interval',exact:true}).selectOption('mean');
    await host.getByRole('combobox',{name:'Inverse interval',exact:true}).selectOption('prediction');
    await host.getByRole('combobox',{name:'New target type',exact:true}).selectOption('inverse');
    await host.getByLabel('Additional targets (one per line or tab-separated)').fill('6');
    await host.getByRole('button',{name:'Add targets'}).click();
    await expect(host.getByLabel('Y target 2',{exact:true})).toHaveValue('6');
    await expect(host.getByText('Nonlinear intervals use a local Jacobian / t approximation.',{exact:false})).toBeVisible();
    const first=await compute();
    // The historical linear report deliberately omits modelMode. Only the
    // versioned nonlinear report profile carries this field.
    expect(first.view.report.modelMode).toBe(mode==='linear'?undefined:mode);
    expect(first.view.report.status).toBe('ok');
    expect(first.view.report.outcomes).toHaveLength(2*datasets);
    expect(first.view.report.outcomes.every(row=>row.status==='ok'&&row.intervalStatus==='available')).toBe(true);
    expect(first.view.report.outcomes.filter(row=>row.direction==='forward').every(row=>row.intervalMethod==='local-jacobian-t')).toBe(true);
    expect(first.view.report.outcomes.filter(row=>row.direction==='inverse').every(row=>row.intervalMethod==='local-jacobian-t-inversion')).toBe(true);
    expect(first.view.data[0]).toEqual([
      'Dataset','Direction','Known value','Estimate','Estimate status','Reason',
      'Lower bound','Upper bound','Interval','Interval status','Requested confidence (%)',
      'Confidence (%)','Sample count','Confidence set','Extrapolated',
      'Interval method','Estimate qualification','Dataset identity','Target identity'
    ]);
    const header=first.view.data[0];
    expect(first.view.data.slice(1).every(row=>{
      const direction=row[header.indexOf('Direction')];
      const method=row[header.indexOf('Interval method')];
      return method===(direction==='forward'?'Local Jacobian / t approximation':'Inverted local Jacobian / t band')
        && row[header.indexOf('Dataset identity')]
        && JSON.parse(row[header.indexOf('Target identity')]);
    })).toBe(true);
    expect(first.view.archiveVerified).toBe(true);
    expect(first.cache.size).toBe(datasets);
    const misses=first.cache.misses;
    await target.fill('2.25');await target.press('Tab');
    await expect.poll(async()=>(await read()).settings?.targets?.[0]?.target).toBe(2.25);
    await expect.poll(async()=>(await read()).view?.stale).toBe(true);
    const next=await compute();
    expect(next.fit).toBe(first.fit);
    expect(next.view.id).toBe(first.view.id);
    expect(next.cache.misses).toBe(misses);
    expect(next.view.report.outcomes.filter(row=>row.direction==='forward').every(row=>row.target===2.25)).toBe(true);
    await root.getByRole('button',{name:'Predictions, computed read-only data',exact:true}).click();
    await ready();
    const saved=await read();
    expect(saved.current).toBe(true);
    expect(saved.activeViewId).toBe(saved.view.id);
    expect(saved.analysisViewId).toBe('raw');
    for(const payloadMode of ['full','lite','adaptive']){
      const archive=info.outputPath(mode+'-'+type+'-'+(summary?'summary':'raw')+'-'+(grouped?'grouped':'single')+'-'+payloadMode+'.graph');
      await saveWorkspaceArchive(page,archive,{scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE',payloadMode});
      const cold=await browser.newContext({viewport:{width:1600,height:1100}});
      try{
        const reopened=await cold.newPage();
        reopened.on('pageerror',error=>errors.push(String(error)));
        await installLocalCdnOverrides(reopened);
        await reopened.goto(page.url(),{waitUntil:'domcontentloaded'});
        await openWorkspaceArchive(reopened,archive,{reload:false,componentType:type,timeout:60000});
        await waitForDocumentOpenComplete(reopened);
        await waitForComponentOwnerReady(reopened,type,{requireMountedRoot:true,requireIdle:true});
        await expect.poll(async()=>(await read(reopened)).current,{timeout:35000}).toBe(true);
        const restored=await read(reopened);
        expect(restored.settings).toEqual(saved.settings);
        expect(restored.raw).toEqual(saved.raw);
        expect(restored.fit).toBe(saved.fit);
        expect(restored.view).toEqual(saved.view);
        expect(restored.activeViewId).toBe(saved.activeViewId);
        expect(restored.cache.size).toBe(datasets);
        expect(restored.cache.misses).toBe(0);
      }finally{await cold.close();}
    }
    expect(errors).toEqual([]);
  });
}

for(const type of ['scatter','line'])for(const summary of [false,true])for(const grouped of [false,true]){
  test(type+': ordinary predictions '+(summary?'summary':'raw')+' '+(grouped?'grouped':'single'),async({page,browser},info)=>{
    test.setTimeout(300000);
    const {root,host,target,read,compute,ready,errors,datasets}=await openOrdinaryPredictionFixture(page,type,{summary,grouped});
    const first=await compute();
    expect(first.view.report.status).toBe('ok');
    expect(first.view.report.outcomes).toHaveLength(datasets);
    const estimates=first.view.report.outcomes.map(row=>row.estimate).sort((a,b)=>a-b);
    expect(estimates[0]).toBeCloseTo(6,0);
    if(grouped)expect(estimates[1]).toBeCloseTo(9.5,0);
    await target.fill('3');
    await target.press('Tab');
    await expect.poll(async()=>(await read()).settings?.targets?.[0]?.target).toBe(3);
    await expect.poll(async()=>(await read()).view?.stale).toBe(true);
    expect((await read()).fit).toBe(first.fit);
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),first.id)).toBe(true);
    await expect(host.getByLabel('X target 1',{exact:true})).toHaveValue('2.5');
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),first.id)).toBe(true);
    await expect(host.getByLabel('X target 1',{exact:true})).toHaveValue('3');
    const next=await compute();
    expect(next.fit).toBe(first.fit);
    expect(next.view.id).toBe(first.view.id);
    expect(next.view.report.outcomes.every(row=>row.target===3)).toBe(true);
    expect(next.cache.size).toBe(first.cache.size);
    if(!summary&&!grouped){
      // Exercise the new shared overlay command against an actual current
      // prediction, including canonical scientific receipts and undo/redo.
      const science=()=>page.evaluate(type=>{
        const tab=Main.session.getActiveTab(),config=tab.payload.config;
        const stats=structuredClone(config.stats);
        if(type==='line'){
          for(const key of ['showIntervals','showConfidenceIntervals','showPredictionIntervals','showPlotStats']) delete stats.statsOptions?.[key];
        }else{
          delete stats.showCI;delete stats.showPI;
        }
        return {stats,regression:config.regression,raw:tab.payload.data,views:tab.payload.dataViews};
      },type);
      const scientific=await science();
      await page.evaluate(()=>{
        const tab=Main.session.getActiveTab();
        window.__overlayFitReceipt=Main.session.captureDerivedPublicationOwner(tab,{scope:'xy-fit'});
        window.__overlayReportReceipt=Main.session.captureDerivedPublicationOwner(tab,{scope:'xy-prediction'});
      });
      const checkScientific=async()=>{
        expect(await science()).toEqual(scientific);
        const result=await read();
        expect(result.current).toBe(true);
        expect(result.fit).toBe(next.fit);
        expect(result.view).toEqual(next.view);
        expect(result.cache.size).toBe(next.cache.size);
        expect(result.cache.misses).toBe(next.cache.misses);
        expect(await page.evaluate(()=>Main.session.isDerivedPublicationCurrent(window.__overlayFitReceipt)
          && Main.session.isDerivedPublicationCurrent(window.__overlayReportReceipt))).toBe(true);
      };
      const overlayButton=root.locator('#'+type+'RegressionOverlayButton');
      const overlayMenu=root.locator('#'+type+'RegressionOverlayMenu');
      const trend=root.locator(type==='scatter'?'#scatterShowLine':'#lineShowTrendLine');
      const ci=root.locator(type==='scatter'?'#scatterShowCI':'#lineShowIntervals');
      const pi=root.locator(type==='scatter'?'#scatterShowPI':'#lineShowPredictionIntervals');
      const openOverlay=async()=>{if(!await overlayMenu.isVisible())await overlayButton.click();};
      const marks=root.locator(type==='scatter'
        ?'path[data-scatter-overlay="trend"],path[data-scatter-overlay="confidence"],path[data-scatter-overlay="prediction"]'
        :'path[data-line-overlay^="trend::"],path[data-line-overlay^="confidence::"],path[data-line-overlay^="prediction::"]');
      for(const field of [trend,ci,pi]){
        await openOverlay();await field.check();await ready();await checkScientific();
      }
      await expect(marks).toHaveCount(3);
      const visible=await marks.evaluateAll(nodes=>nodes.map(node=>node.getAttribute('d')));
      await openOverlay();await trend.uncheck();await ready();
      await expect(marks).toHaveCount(0);await checkScientific();
      await page.keyboard.press('Escape');
      expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),next.id)).toBe(true);
      await ready();await expect(marks).toHaveCount(3);
      expect(await marks.evaluateAll(nodes=>nodes.map(node=>node.getAttribute('d')))).toEqual(visible);
      await checkScientific();
      expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),next.id)).toBe(true);
      await ready();await expect(marks).toHaveCount(0);await checkScientific();
      expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),next.id)).toBe(true);
      await ready();await expect(marks).toHaveCount(3);await checkScientific();
      await page.screenshot({path:info.outputPath('current-fit-overlay.png')});
      const checkLayout=async()=>{
        const metrics=await host.evaluate(node=>{
          const body=node.querySelector('.xy-prediction-controls__body');
          const sections=[...body.querySelectorAll('.xy-prediction-controls__section')];
          const bounds=body.getBoundingClientRect();
          return {gap:Number.parseFloat(getComputedStyle(body).rowGap),sections:sections.length,
            overflow:[...body.querySelectorAll('input,select,textarea,button')].filter(el=>{
              const rect=el.getBoundingClientRect();
              return rect.width>0&&(rect.left<bounds.left-1||rect.right>bounds.right+1);
            }).map(el=>el.textContent||el.getAttribute('aria-label')||el.tagName),
            buttonStretched:body.querySelector('.xy-prediction-controls__add > .btn').getBoundingClientRect().width
              >=body.querySelector('.xy-prediction-controls__add').getBoundingClientRect().width-1};
        });
        expect(metrics.sections).toBe(3);
        expect(metrics.gap).toBeGreaterThanOrEqual(8);
        expect(metrics.overflow).toEqual([]);
        expect(metrics.buttonStretched).toBe(false);
      };
      await checkLayout();
      await host.screenshot({path:info.outputPath('prediction-controls-wide.png')});
      await page.setViewportSize({width:760,height:900});
      await checkLayout();
      await host.screenshot({path:info.outputPath('prediction-controls-narrow.png')});
      await page.setViewportSize({width:1600,height:1100});
    }
    await root.getByRole('button',{name:'Predictions, computed read-only data',exact:true}).click();
    await ready();
    const saved=await read();
    expect(saved.current).toBe(true);
    expect(saved.view.archiveVerified).toBe(true);
    expect(saved.activeViewId).toBe(saved.view.id);
    expect(saved.analysisViewId).toBe('raw');
    const dataHost=root.locator('#'+type+'HotWrapper');
    await expect(dataHost.locator(':scope > .data-view-host__result')).toBeVisible();
    const identityToggle=dataHost.getByLabel('Show dataset and target identities');
    await expect(identityToggle).not.toBeChecked();
    const resultGrid=dataHost.locator('.data-view-host__result [role="treegrid"], .data-view-host__result [role="grid"]').first();
    await expect(resultGrid).toHaveAttribute('aria-colcount',String(saved.view.data[0].length-2));
    await identityToggle.check();
    await expect(resultGrid).toHaveAttribute('aria-colcount',String(saved.view.data[0].length));
    expect(await read()).toEqual({...saved,showIdentities:true});
    await identityToggle.uncheck();
    await expect(resultGrid).toHaveAttribute('aria-colcount',String(saved.view.data[0].length-2));
    await expect(dataHost.locator(':scope > .data-view-host__table:not(.data-view-host__result)')).toBeHidden();
    await root.getByRole('button',{name:'Raw',exact:true}).click();
    await expect(dataHost.locator(':scope > .data-view-host__result')).toBeHidden();
    await expect(dataHost.locator(':scope > .data-view-host__table:not(.data-view-host__result)')).toBeVisible();
    await root.getByRole('button',{name:'Predictions, computed read-only data',exact:true}).click();
    await ready();
    expect(await read()).toEqual(saved);
    await identityToggle.check();
    await expect.poll(async()=>(await read()).showIdentities).toBe(true);
    // Every storage policy gets a cold document lifetime; no live owner,
    // DataViews manager or numerical cache survives the browser context.
    for(const payloadMode of ['full','lite','adaptive']){
      const archive=info.outputPath(type+'-'+payloadMode+'-predictions.graph');
      const bytes=await saveWorkspaceArchive(page,archive,{scope:'workspace',snapshotKind:'document-snapshot',
        compression:'STORE',payloadMode});
      // Separate checkpoint corruption, archive codec and cold owner admission.
      const parsed=await parseWorkspaceArchive(page,bytes.base64);
      const persisted=parsed.session.tabs[parsed.session.activeIndex].payload;
      const persistedRaw=persisted.dataViews.views.find(view=>view.id==='raw');
      const persistedResult=persisted.dataViews.views.find(view=>view.id===saved.view.id);
      expect(persisted.data,payloadMode+' checkpoint canonical matrix').toEqual(saved.raw);
      expect(persistedRaw.data,payloadMode+' checkpoint Raw matrix').toEqual(saved.raw);
      expect(persistedResult.sourceDataStale,payloadMode+' checkpoint result lineage').toBe(false);
      expect(persistedResult.sourceDatasetRevision).toBe(persistedRaw.revision);
      expect(persistedResult.summary.report).toEqual(saved.view.report);
      expect(persisted.dataViews.activeViewId).toBe(saved.activeViewId);
      expect((type==='scatter'?persisted.config.stats:persisted.config.regression).predictionShowIdentities).toBe(true);
      expect((await read()).current,payloadMode+' saving leaves live output current').toBe(true);
      const cold=await browser.newContext({viewport:{width:1600,height:1100}});
      try{
        const reopened=await cold.newPage();
        reopened.on('pageerror',error=>errors.push(String(error)));
        await installLocalCdnOverrides(reopened);
        await reopened.goto(page.url(),{waitUntil:'domcontentloaded'});
        await openWorkspaceArchive(reopened,archive,{reload:false,componentType:type,timeout:60000});
        await waitForDocumentOpenComplete(reopened);
        await waitForComponentOwnerReady(reopened,type,{requireMountedRoot:true,requireIdle:true});
        await expect.poll(async()=>{
          const restored=await read(reopened);
          return {current:restored.current,settingsMatch:JSON.stringify(restored.settings)===JSON.stringify(saved.settings),
            fitMatch:restored.fit===saved.fit,rawMatch:JSON.stringify(restored.raw)===JSON.stringify(saved.raw),
            active:restored.activeViewId,stale:restored.view?.stale,archiveVerified:restored.view?.archiveVerified,
            reportMatch:JSON.stringify(restored.view?.report)===JSON.stringify(saved.view.report),cacheSize:restored.cache?.size??0};
        },{timeout:15000,message:payloadMode+' cold prediction admission'}).toEqual({
          current:true,settingsMatch:true,fitMatch:true,rawMatch:true,active:saved.activeViewId,
          stale:false,archiveVerified:true,reportMatch:true,cacheSize:datasets});
        const restored=await read(reopened);
        expect(restored.settings).toEqual(saved.settings);
        expect(restored.expanded).toBe(saved.expanded);
        expect(restored.showIdentities).toBe(true);
        expect(restored.fit).toBe(saved.fit);
        expect(restored.raw).toEqual(saved.raw);
        expect(restored.view).toEqual(saved.view);
        expect(restored.activeViewId).toBe(saved.activeViewId);
        expect(restored.analysisViewId).toBe('raw');
        expect(restored.cache.size).toBe(datasets);
        expect(restored.cache.misses).toBe(0);
        const reopenedRoot=reopened.locator('#'+type+'Page:not([hidden])');
        await expect(reopenedRoot.getByRole('button',{name:'Predictions, computed read-only data',exact:true})).toHaveAttribute('aria-pressed','true');
        await expect(reopenedRoot.locator('#'+type+'HotWrapper > .data-view-host__result')).toBeVisible();
        await expect(reopenedRoot.getByLabel('Show dataset and target identities')).toBeChecked();
        await expect(reopenedRoot.locator('#'+type+'HotWrapper > .data-view-host__table:not(.data-view-host__result)')).toBeHidden();
        await expect(reopenedRoot.locator('#'+type+'StatsStatus')).toContainText('Statistics up to date');
        await expect(reopenedRoot.locator('#'+type+'PredictionControls').getByLabel('X target 1',{exact:true})).toHaveValue('3');
      }finally{
        await cold.close();
      }
    }
    expect(errors).toEqual([]);
  });
}

// The dataset captions are the actual table's current group labels, not
// hard-coded Series names. Scope to the dataset selector's own option group
// and separately verify the selected physical role and numerical outcome.
async function selectFirstPredictionDataset(page,host,read,index=0){
  await host.getByRole('combobox',{name:'Datasets',exact:true}).selectOption('selected');
  const choices=host.locator('.xy-prediction-controls__option').filter({
    has:page.getByRole('combobox',{name:'Datasets',exact:true})
  }).getByRole('checkbox');
  await expect(choices).toHaveCount(2);
  await expect(choices.nth(0)).toBeChecked();
  await expect(choices.nth(1)).toBeChecked();
  const before=await read();
  expect(before.settings.datasetIds).toHaveLength(2);
  await choices.nth(1-index).uncheck();
  await expect(choices.nth(index)).toBeChecked();
  await expect(choices.nth(1-index)).not.toBeChecked();
  await expect.poll(async()=>(await read()).settings.datasetIds).toEqual([before.settings.datasetIds[index]]);
  return before.settings.datasetIds[index];
}

// Independent analytical OLS reference: six X levels; the entered-summary
// fixture has four observations per level (SD .25) and the raw grouped
// fixture has two observations per level (offsets +/- .1). Use a 90% Student
// t interval, residual SSE/df and exact inversion of the prediction band.
// The three arrays for each dataset are point estimate, lower and upper.
const predictionReference={
  rowMeans:{
    mean:[[6.0325292253,5.9705765571,6.0944818935],[9.5325292253,9.4705765571,9.5944818935]],
    prediction:[[6.0325292253,5.8876594961,6.1773989545],[9.5325292253,9.3876594961,9.6773989545]],
    replicated:[[6.0325292253,5.9347820947,6.1302763559],[9.5325292253,9.4347820947,9.6302763559]],
    inverse:[[2.9910005252,2.9186230074,3.0631210338],[1.6474133363,1.5957385119,1.6986766053]]
  },
  rawGrouped:{
    mean:[[6.0325292253,5.9582257535,6.1068326971],[9.5325292253,9.4582257535,9.6068326971]],
    prediction:[[6.0325292253,5.7983121153,6.2667463353],[9.5325292253,9.2983121153,9.7667463353]],
    replicated:[[6.0325292253,5.8843180399,6.1807404107],[9.5325292253,9.3843180399,9.6807404107]],
    inverse:[[2.9910005252,2.8730637177,3.1085675941],[1.6474133363,1.5658335922,1.7284010450]]
  },
  summary:{
    mean:[[6.0325292253,5.9382464315,6.1268120192],[9.5325292253,9.4382464315,9.6268120192]],
    prediction:[[6.0325292253,5.6229430172,6.4421154334],[9.5325292253,9.1229430172,9.9421154334]],
    replicated:[[6.0325292253,5.7838397588,6.2812186918],[9.5325292253,9.2838397588,9.7812186918]],
    inverse:[[2.9910005252,2.7838176897,3.1975879210],[1.6474133363,1.5067787953,1.7870945618]]
  }
};

for(const type of ['scatter','line'])for(const summary of [false,true])for(const grouped of [false,true]){
  test(type+': iterative prediction workflow '+(summary?'summary':'raw')+' '+(grouped?'grouped':'single'),async({page},info)=>{
    test.setTimeout(150000);
    page.setDefaultTimeout(10000);
    const {root,host,read,compute,ready,errors,datasets}=await openOrdinaryPredictionFixture(page,type,{summary,grouped});
    const first=await compute();
    // Existing Line raw defaults to independent row means; Scatter raw and
    // both entered-summary components default to individual observations.
    // The test must compare the selected estimator, not change that policy.
    expect(first.observationUnit).toBe(!summary&&type==='line'?'mean':'individual');
    const referenceFor=unit=>predictionReference[unit==='mean'||(!summary&&!grouped)
      ?'rowMeans':summary?'summary':'rawGrouped'];
    const reference=referenceFor(first.observationUnit);
    expect(first.view.report.status).toBe('ok');
    const trace=[];
    const rowsFor=(record,direction,target)=>record.view.report.outcomes.filter(row=>row.direction===direction&&row.target===target);
    const assertRows=(record,direction,target,expected)=>{
      const rows=rowsFor(record,direction,target).sort((a,b)=>a.estimate-b.estimate);
      const values=expected.slice().sort((a,b)=>a[0]-b[0]);
      expect(rows).toHaveLength(values.length);
      rows.forEach((row,i)=>{
        const [estimate,lower,upper]=values[i];
        expect(row.status).toBe('ok');
        expect(row.estimate).toBeCloseTo(estimate,6);
        if(lower!==undefined){
          expect(row.intervalStatus).toBe('available');
          expect(row.confidenceLevel).toBe(90);
          expect(row.confidenceSet.kind).toBe('bounded');
          expect(row.confidenceSet.intervals).toHaveLength(1);
          expect(row.confidenceSet.intervals[0].lower).toBeCloseTo(lower,5);
          expect(row.confidenceSet.intervals[0].upper).toBeCloseTo(upper,5);
        }
      });
    };
    const calculate=async(label)=>{
      const result=await compute();
      expect(result.fit).toBe(first.fit);
      expect(result.cache.misses).toBe(first.cache.misses);
      expect(result.cache.size).toBe(first.cache.size);
      expect(result.view.id).toBe(first.view.id);
      expect(result.raw).toEqual(first.raw);
      trace.push({label,settings:result.settings,cache:result.cache,outcomes:result.view.report.outcomes});
      return result;
    };
    assertRows(first,'forward',2.5,[[6.0325292253],[9.5325292253]].slice(0,datasets));
    const add=host.getByLabel('Additional targets (one per line or tab-separated)');
    await add.fill('4.5\n9');
    await host.getByRole('button',{name:'Add targets'}).click();
    await expect.poll(async()=>(await read()).settings.targets.length).toBe(3);
    const confidence=host.getByRole('textbox',{name:/Report confidence/});
    await confidence.fill('90');
    await confidence.press('Tab');
    const outside=await calculate('block extrapolation');
    expect(outside.settings.confidenceLevel).toBe(90);
    expect(outside.view.report.status).toBe('partial');
    expect(rowsFor(outside,'forward',9)).toHaveLength(datasets);
    expect(rowsFor(outside,'forward',9).every(r=>r.status==='unavailable'&&r.reason==='outside-fit-support'&&r.estimate===null)).toBe(true);
    await host.getByRole('checkbox',{name:'Allow extrapolation outside fitted standards'}).check();
    const allowed=await calculate('allow extrapolation');
    assertRows(allowed,'forward',4.5,[[9.9733428297],[15.4733428297]].slice(0,datasets));
    assertRows(allowed,'forward',9,[[18.8401734396],[28.8401734396]].slice(0,datasets));
    expect(rowsFor(allowed,'forward',9).every(row=>row.extrapolated===true)).toBe(true);
    const forward=host.getByRole('combobox',{name:'Forward interval',exact:true});
    await forward.selectOption('mean');
    assertRows(await calculate('mean response'),'forward',2.5,reference.mean.slice(0,datasets));
    await forward.selectOption('prediction');
    assertRows(await calculate('new observation'),'forward',2.5,reference.prediction.slice(0,datasets));
    // The inner locator starts from each candidate target row, not from a
    // previously scoped host; this keeps the count paired with its target.
    const firstRow=host.locator('.xy-prediction-controls__target').filter({
      has:page.getByRole('textbox',{name:'X target 1',exact:true})
    });
    const count=firstRow.getByRole('textbox',{name:first.observationUnit==='mean'
      ?'Independent row means':'Independent observations',exact:true});
    await expect(count).toHaveValue('1');
    await count.fill('3');
    await count.press('Tab');
    const replicated=await calculate('mean of three new observations');
    assertRows(replicated,'forward',2.5,reference.replicated.slice(0,datasets));
    expect(rowsFor(replicated,'forward',2.5).every(row=>row.newObservationCount===3)).toBe(true);
    await host.getByRole('combobox',{name:'New target type',exact:true}).selectOption('inverse');
    await add.fill('7');
    await host.getByRole('button',{name:'Add targets'}).click();
    const inverse=host.getByRole('combobox',{name:'Inverse interval',exact:true});
    await inverse.selectOption('prediction');
    const calibration=await calculate('unknown sample calibration');
    assertRows(calibration,'inverse',7,reference.inverse.slice(0,datasets));
    if(grouped){
      const selected=await selectFirstPredictionDataset(page,host,read);
      const subset=await calculate('first dataset only');
      assertRows(subset,'inverse',7,[reference.inverse[0]]);
      expect(subset.settings.datasetIds).toEqual([selected]);
      expect(subset.view.report.outcomes.every(row=>row.datasetId===selected)).toBe(true);
    }
    await host.getByRole('button',{name:'Remove Y target 4',exact:true}).click();
    const removed=await calculate('remove inverse target');
    expect(rowsFor(removed,'inverse',7)).toEqual([]);
    if(grouped){
      const alternate=first.observationUnit==='mean'?'individual':'mean';
      await root.locator('#'+type+'ObservationUnit').selectOption(alternate);
      await ready();
      const changed=await compute();
      expect(changed.observationUnit).toBe(alternate);
      expect(changed.fit).not.toBe(first.fit);
      expect(changed.raw).toEqual(first.raw);
      expect(changed.settings.targets).toEqual(removed.settings.targets);
      expect(changed.settings.datasetIds).toEqual(removed.settings.datasetIds);
      assertRows(changed,'forward',2.5,[referenceFor(alternate).replicated[0]]);
      trace.push({label:'scientific observation-unit change',observationUnit:alternate,
        settings:changed.settings,cache:changed.cache,outcomes:changed.view.report.outcomes});
    }
    await root.getByRole('button',{name:'Predictions, computed read-only data',exact:true}).click();
    await ready();
    const shown=await read();
    expect(shown.activeViewId).toBe(shown.view.id);
    expect(shown.analysisViewId).toBe('raw');
    expect(shown.current).toBe(true);
    await expect(root.getByRole('button',{name:'Predictions, computed read-only data',exact:true})).toHaveAttribute('aria-pressed','true');
    await info.attach('prediction-workflow.json',{body:JSON.stringify(trace,null,2),contentType:'application/json'});
    if(summary===grouped){
      await host.screenshot({path:info.outputPath('prediction-workflow-controls.png')});
      await root.screenshot({path:info.outputPath('prediction-workflow-results.png')});
    }
    expect(errors).toEqual([]);
  });
}

// Real one-sided table rows, committed via the ordinary editor transaction.
// Explicit targets are retained and table targets are never written back into
// the blanks. Every combination proves the physical roles and exclusion path.
for(const type of ['scatter','line'])for(const summary of [false,true])for(const grouped of [false,true]){
  test(type+': table prediction unknowns '+(summary?'summary':'raw')+' '+(grouped?'grouped':'single'),async({page})=>{
    test.setTimeout(150000);
    const {root,host,read,compute,ready,errors,datasets}=await openOrdinaryPredictionFixture(page,type,{summary,grouped});
    const unknowns=host.getByRole('checkbox',{name:'Include unknown samples from input table',exact:true});
    await unknowns.check();
    await expect.poll(async()=>(await read()).settings.includeUnknowns).toBe(true);
    const rowX=7,rowY=8;
    const xCol=!summary&&type==='scatter'?1:0;
    const width=summary?3:grouped?2:1;
    const changes=[[rowY,xCol,2.5]];
    for(let i=0;i<datasets;i++){
      const col=xCol+1+i*width;
      changes.push([rowX,col,7+i*3]);
      if(summary)changes.push([rowX,col+1,.25],[rowX,col+2,4]);
      else if(grouped)changes.push([rowX,col+1,7+i*3]);
    }
    await page.evaluate(changes=>{
      Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(changes,'edit');
    },changes);
    await ready();
    const before=await read();
    for(const [row,col,value] of changes) expect(before.raw[row][col]).toBe(value);
    const first=await compute();
    expect(first.raw).toEqual(before.raw);
    expect(first.view.report.status).toBe('ok');
    expect(first.view.archiveVerified).toBe(true);
    const tableRows=record=>record.view.report.outcomes.filter(r=>r.identity.kind==='table');
    const ids=await page.evaluate(({rowX,rowY})=>{
      const axes=Main.session.getActiveTab().payload.sourceAxes;
      return {x:axes.rowIds[rowX],y:axes.rowIds[rowY]};
    },{rowX,rowY});
    expect(Number.isSafeInteger(ids.x)).toBe(true);
    expect(Number.isSafeInteger(ids.y)).toBe(true);
    const explicit=first.view.report.outcomes.filter(r=>r.identity.kind==='explicit');
    expect(explicit).toHaveLength(datasets);
    const forward=tableRows(first).filter(r=>r.direction==='forward');
    const inverse=tableRows(first).filter(r=>r.direction==='inverse');
    const perDataset=!summary&&grouped&&first.observationUnit==='individual'?2:1;
    expect(forward).toHaveLength(datasets);
    expect(inverse).toHaveLength(datasets*perDataset);
    const expectations=[6.0325292253,9.5325292253];
    for(let i=0;i<datasets;i++){
      const datasetId=explicit.find(r=>Math.abs(r.estimate-expectations[i])<1e-6)?.datasetId;
      expect(datasetId).toBeTruthy();
      const f=forward.find(r=>r.datasetId===datasetId);
      expect(f.identity.rowId).toBe(ids.y);
      expect(f.target).toBe(2.5);
      expect(f.estimate).toBeCloseTo(expectations[i],6);
      const ys=inverse.filter(r=>r.datasetId===datasetId);
      expect(ys).toHaveLength(perDataset);
      expect(new Set(ys.map(r=>JSON.stringify(r.identity.columnIds))).size).toBe(perDataset);
      // The independent inverse for the second curve is evaluated at Y=10,
      // not at the first curve's unknown response Y=7.
      const estimate=i===0?2.9910005252:2.657376011377;
      for(const row of ys){
        expect(row.identity.rowId).toBe(ids.x);
        expect(row.target).toBe(7+i*3);
        expect(row.newObservationCount).toBe(summary&&first.observationUnit==='individual'?4:1);
        expect(row.estimate).toBeCloseTo(estimate,5);
      }
    }
    // Removing only the table's inverse requests must not delete explicit
    // targets or synthesize new observations in the fit.
    await page.evaluate(({type,row})=>{
      const tab=Main.session.getActiveTab();
      Components[type].__testHooks.getSession(tab.id).managers.hot.applyExclusions(
        {rows:[row],cols:[],cells:[]},{silent:false,source:'test-user-exclusion'});
    },{type,row:rowX});
    await ready();
    await expect.poll(async()=>{
      const current=await read();
      return current.current&&current.view.report.outcomes.filter(r=>r.identity.kind==='table'&&r.direction==='inverse').length===0;
    },{timeout:35000}).toBe(true);
    const excluded=await read();
    expect(excluded.raw).toEqual(first.raw);
    expect(excluded.view.report.outcomes.filter(r=>r.identity.kind==='explicit')).toEqual(explicit);
    expect(tableRows(excluded)).toEqual(forward);
    expect(excluded.view.archiveVerified).toBe(true);
    await root.getByRole('button',{name:'Predictions, computed read-only data',exact:true}).click();
    await ready();
    const shown=await read();
    expect(shown.activeViewId).toBe(shown.view.id);
    expect(shown.analysisViewId).toBe('raw');
    expect(errors).toEqual([]);
  });
}

// Exercise the real duplicate workflow: selected physical roles must be rehomed
// without copying authority for the old owner's result or modifying its request.
for(const mode of ['linear','doseResponse4pl','doseResponse5pl'])for(const type of ['scatter','line']) test(type+': prediction selection survives independent duplication'+(mode==='linear'?'':' '+mode),async({page},info)=>{
  test.setTimeout(240000);
  const {root,host,read:readState,compute,ready,errors}=await openOrdinaryPredictionFixture(page,type,{summary:false,grouped:true,mode});
  // Preserve both a generated default header and a committed custom title
  // through the normal owner activation/duplicate/archive lifecycle.
  const secondAnchor=type==='scatter'?4:3;
  await page.evaluate(col=>Shared.hot.getOwnedTable(Main.session.getActiveTab())
    .setDataAtCell(0,col,'Treatment title','edit'),secondAnchor);
  await ready();
  expect((await readState()).raw[0][secondAnchor]).toBe('Treatment title');
  // Select before the first calculation, proving that selection does not
  // depend on a previously generated report.
  const selected=await selectFirstPredictionDataset(page,host,readState);
  expect((await readState()).view).toBeNull();
  const read=async()=>{
    const {cache:_cache,...state}=await readState();
    return state;
  };
  await compute();
  const a=await read();
  expect(a.view.report.outcomes).toHaveLength(1);
  expect(a.settings.datasetIds).toEqual([selected]);
  expect(a.view.report.outcomes[0].datasetId).toBe(selected);
  const first=a.view.report.outcomes[0];
  expect(first.status).toBe('ok');
  expect(a.view.report.modelMode).toBe(mode==='linear'?undefined:mode);
  if(mode==='linear')expect(first.estimate).toBeCloseTo(6.0325292253,6);
  const secondTarget=mode==='linear'?4.5:0.5;

  await page.evaluate(async type=>{
    await Main.tabs.handleAddTabClick();
    await Main.tabs.handleGraphSelection(type,{reason:'e2e-prediction-duplicate'});
  },type);
  await expect(page.locator('#duplicatePrompt:not([hidden])')).toBeVisible();
  await page.locator('#duplicateReuse').click({force:true});
  await ready();
  await expect.poll(async()=>(await read()).id).not.toBe(a.id);
  const duplicate=await read();
  expect(duplicate.sourceId).not.toBe(a.sourceId);
  expect(duplicate.raw).toEqual(a.raw);
  expect(duplicate.settings.targets).toEqual(a.settings.targets);
  expect(duplicate.settings.datasetIds).toHaveLength(1);
  const role=JSON.parse(a.settings.datasetIds[0]);
  expect(role[1]).toBe(a.sourceId);
  role[1]=duplicate.sourceId;
  expect(JSON.parse(duplicate.settings.datasetIds[0])).toEqual(role);
  if(duplicate.current)expect(duplicate.view.report.sourceIdentity).toBe(duplicate.sourceId);
  const stats=root.getByRole('tab',{name:'Statistics',exact:true});
  if(await stats.count())await stats.click();
  const details=host.locator('details');
  if(!(await details.evaluate(el=>el.open))) await details.locator('summary').click();
  await expect(host.getByLabel('X target 1',{exact:true})).toHaveValue('2.5');
  await host.getByLabel('X target 1',{exact:true}).fill(String(secondTarget));
  await host.getByLabel('X target 1',{exact:true}).press('Tab');
  await expect.poll(async()=>(await read()).settings.targets[0].target).toBe(secondTarget);
  await compute();
  const b=await read();
  expect(b.view.report.outcomes).toHaveLength(1);
  expect(b.view.report.outcomes[0].datasetId).toBe(b.settings.datasetIds[0]);
  expect(b.view.report.modelMode).toBe(mode==='linear'?undefined:mode);
  expect(b.view.report.outcomes[0]).toMatchObject({target:secondTarget,status:'ok'});
  if(mode==='linear')expect(b.view.report.outcomes[0].estimate).toBeCloseTo(9.9733428297,6);
  else expect(b.view.report.outcomes[0].estimate).toBeLessThan(first.estimate);
  expect(b.view.report.sourceIdentity).toBe(b.sourceId);

  await activateTab(page,a.id,type,{requireMountedRoot:true});
  await ready();
  await expect.poll(read,{timeout:30000}).toEqual(a);
  await activateTab(page,b.id,type,{requireMountedRoot:true});
  await ready();
  await expect.poll(read,{timeout:30000}).toEqual(b);

  const archive=info.outputPath(type+'-prediction-duplicate.graph');
  await saveWorkspaceArchive(page,archive,{scope:'workspace',snapshotKind:'document-snapshot',
    compression:'STORE',payloadMode:'full'});
  await openWorkspaceArchive(page,archive,{componentType:type,timeout:60000});
  await waitForDocumentOpenComplete(page);
  const reopened=await page.evaluate(type=>Main.session.workspaceState.tabs.filter(t=>t.type===type).map(t=>t.id),type);
  expect(reopened).toHaveLength(2);
  for(const [index,saved] of [a,b].entries()){
    await activateTab(page,reopened[index],type,{requireMountedRoot:true});
    await ready();
    await expect.poll(read,{timeout:30000}).toEqual({...saved,id:reopened[index]});
  }
  expect(errors).toEqual([]);
});

// Promotion preserves the source lifetime; unlinking creates an independent
// lifetime. Neither operation grants another owner authority over a report.
for(const mode of ['linear','doseResponse4pl','doseResponse5pl'])for(const type of ['scatter','line'])for(const summary of [false,true]){
  test(type+': linked prediction owners '+(summary?'summary':'raw')+' detach and reopen'+(mode==='linear'?'':' '+mode),async({page,browser},info)=>{
    test.setTimeout(240000);
    const {root,host,read,compute,ready,errors}=await openOrdinaryPredictionFixture(page,type,{summary,grouped:true,mode});
    // Test the committed source and its physical axes across topology changes,
    // separately from the Raw view's potentially padded editor representation.
    const readTopology=async(targetPage=page)=>{
      const state=await read(targetPage);
      const source=await targetPage.evaluate(raw=>{
        const tab=Main.session.getActiveTab();
        const record=tab.datasetId?Main.session.linkedDatasetStore.get(tab.datasetId):null;
        const axes=record?{sourceId:record.id,revision:record.revision,rowIds:record.rowIds,columnIds:record.columnIds,
          nextRowId:record.nextRowId,nextColumnId:record.nextColumnId}:tab.payload.sourceAxes;
        const evidence=Shared.linkedDatasets.sourceAxes.resolveProjection(tab.payload,raw,
          tab.datasetId?tab.dataBindings?.[0]:null,record);
        return {id:tab.id,canonical:record?record.cells:tab.payload.data,axes,evidence};
      },state.raw);
      expect(source.id).toBe(state.id);
      expect(source.evidence).toMatchObject({sourceIdentity:state.sourceId,sourceRevision:source.axes.revision});
      return {...state,...source};
    };
    const assertTopologyMatrix=(actual,expected)=>{
      expect(actual.canonical).toEqual(expected.canonical);
      for(const key of ['rowIds','columnIds','nextRowId','nextColumnId']) expect(actual.axes[key]).toEqual(expected.axes[key]);
    };
    const firstId=await selectFirstPredictionDataset(page,host,read);
    await compute();
    const original=await readTopology();
    expect(original.datasetId).toBeNull();
    expect(original.view.report.outcomes).toHaveLength(1);
    expect(original.view.report.modelMode).toBe(mode==='linear'?undefined:mode);
    expect(original.view.report.outcomes[0].status).toBe('ok');
    const initialEstimate=original.view.report.outcomes[0].estimate;
    if(mode==='linear')expect(initialEstimate).toBeCloseTo(6.0325292253,6);
    const secondTarget=mode==='linear'?4.5:0.5;
    const tabButton=id=>page.locator('.workspace-tab[data-tab-id="'+id+'"]');
    const activate=async(id,targetPage=page)=>{
      await activateTab(targetPage,id,type,{requireMountedRoot:true});
      await waitForComponentOwnerReady(targetPage,type,{requireMountedRoot:true,requireIdle:true});
    };
    const settled=async(targetPage=page)=>{
      await expect.poll(async()=>(await read(targetPage)).current,{timeout:35000}).toBe(true);
      return readTopology(targetPage);
    };
    const assertOutcome=(state,id,target,estimate)=>{
      expect(state.settings.datasetIds).toEqual([id]);
      expect(state.view.report.outcomes).toHaveLength(1);
      expect(state.view.report.outcomes[0]).toMatchObject({datasetId:id,target,status:'ok'});
      expect(state.view.report.modelMode).toBe(mode==='linear'?undefined:mode);
      expect(Number.isFinite(state.view.report.outcomes[0].estimate)).toBe(true);
      expect(state.view.report.outcomes[0].estimate).toBeCloseTo(estimate,6);
      expect(state.view.report.sourceIdentity).toBe(state.sourceId);
      expect(state.view.archiveVerified).toBe(true);
    };

    await tabButton(original.id).click({button:'right'});
    await page.locator('#tabContextCreateLinked').click();
    const linkChoice=page.locator('[data-linked-type="'+type+'"]');
    await expect(linkChoice).toBeEnabled({timeout:5000});
    await linkChoice.click();
    await expect.poll(async()=>(await read()).id).not.toBe(original.id);
    await ready();
    await expect.poll(()=>page.evaluate(()=>Main.session.workspaceState.documentOperation?.active===true)).toBe(false);
    const linked=await readTopology();
    expect(linked.datasetId).toBe(original.sourceId);
    assertTopologyMatrix(linked,original);
    expect(linked.axes.revision).toBe(original.axes.revision);
    expect(linked.settings?.enabled??false).toBe(false);
    expect(linked.view).toBeNull();

    // Create a different ordinary report in the new graph, using the
    // other physical response block. Linking must not copy analysis intent.
    const stats=root.getByRole('tab',{name:'Statistics',exact:true});
    if(await stats.count())await stats.click();
    await root.locator('#'+type+'RegressionMode').selectOption(mode);
    await ready();
    await expect(host).toBeVisible();
    if(!(await host.locator('details').evaluate(el=>el.open)))await host.locator('summary').click();
    await host.getByRole('checkbox',{name:'Enable predictions and interpolation'}).check();
    await host.getByLabel('Additional targets (one per line or tab-separated)').fill(String(secondTarget));
    await host.getByRole('button',{name:'Add targets'}).click();
    const secondId=await selectFirstPredictionDataset(page,host,read,1);
    expect(secondId).not.toBe(firstId);
    await compute();
    const second=await readTopology();
    const secondEstimate=mode==='linear'?15.4733428297:second.view.report.outcomes[0].estimate;
    assertOutcome(second,secondId,secondTarget,secondEstimate);

    await activate(original.id);
    const promoted=await settled();
    expect(promoted.datasetId).toBe(original.sourceId);
    assertTopologyMatrix(promoted,original);
    expect(promoted.axes.revision).toBe(original.axes.revision);
    expect(promoted.settings).toEqual(original.settings);
    assertOutcome(promoted,firstId,2.5,initialEstimate);

    // Edit a standard of the first physical response through the second
    // owner. Both must see the same data, but only the first selected
    // dataset's estimate changes. Independent OLS influence at X=2.5:
    // 1/6+(2.5-3.5)*(1-3.5)/17.5; raw has two replicates per row.
    await activate(second.id);
    const yCol=!summary&&type==='scatter'?2:1;
    const editDelta=mode==='linear'?1:.05;
    const value=Number(second.raw[1][yCol])+editDelta;
    await page.evaluate(({yCol,value})=>Shared.hot.getOwnedTable(Main.session.getActiveTab())
      .setDataAtCell(1,yCol,value,'edit'),{yCol,value});
    await ready();
    await expect.poll(async()=>{
      const state=await read();
      return state.current&&state.raw[1][yCol]===value
        &&state.view.report.sourceRevision>second.view.report.sourceRevision;
    },{timeout:35000}).toBe(true);
    const sharedSecond=await readTopology();
    assertOutcome(sharedSecond,secondId,secondTarget,secondEstimate);
    if(summary){
      // The retained typed editor has its own terminal report manager. A
      // refused source load must not advance that manager to the new Raw
      // revision, clear pending admission or mutate the shared source.
      const admission=await page.evaluate(async({id,type})=>{
        const session=Main.session;
        const tab=session.workspaceState.tabs.find(item=>item.id===id);
        const table=Shared.hot.getOwnedTable(tab);
        const manager=Components[type].__testHooks.getSession(id).managers.dataViews;
        const source=()=>session.linkedDatasetStore.get(tab.datasetId);
        const before={matrix:table.getSummarySourcePayload().matrix,views:manager.serialize(),source:source()};
        const pending=session.hasPendingLinkedSummaryTable(tab);
        const load=table.loadData;
        let accepted;
        try{
          table.loadData=()=>false;
          accepted=await Main.tabs.activateTab(id);
        }finally{table.loadData=load;}
        return {pending,accepted,error:tab.activationError?.reason,
          stillPending:session.hasPendingLinkedSummaryTable(tab),
          before,after:{matrix:table.getSummarySourcePayload().matrix,views:manager.serialize(),source:source()}};
      },{id:original.id,type});
      expect(admission).toMatchObject({pending:true,accepted:false,error:'workspace-source-admission-failed',stillPending:true});
      expect(admission.after).toEqual(admission.before);
      // The failed owner is selected but not activated. Follow the ordinary
      // recovery instruction by switching away and back, not by clicking the
      // already-selected tab (which is intentionally a no-op).
      expect(await page.evaluate(()=>Main.session.getActiveTab().uiState.statisticsCalculation.pendingData)).toBe(true);
      await activate(second.id);
      assertOutcome(await settled(),secondId,secondTarget,secondEstimate);
    }
    await activate(original.id);
    const sharedFirst=await settled();
    assertTopologyMatrix(sharedFirst,sharedSecond);
    expect(sharedFirst.axes.revision).toBe(sharedSecond.axes.revision);
    if(summary){
      expect(await page.evaluate(()=>{
        const tab=Main.session.getActiveTab();
        return {matrix:Shared.hot.getOwnedTable(tab).getSummarySourcePayload().matrix,
          pending:Main.session.hasPendingLinkedSummaryTable(tab),error:tab.activationError??null};
      })).toEqual({matrix:sharedFirst.raw,pending:false,error:null});
    }
    const influence=(1/6+2.5/17.5)*(summary?1:.5);
    const sharedEstimate=mode==='linear'?initialEstimate+influence:sharedFirst.view.report.outcomes[0].estimate;
    assertOutcome(sharedFirst,firstId,2.5,sharedEstimate);
    if(mode!=='linear')expect(sharedEstimate).not.toBe(initialEstimate);

    // Detach an inactive owner via the ordinary context menu. Its request
    // follows the forked physical block; the sibling retains shared source
    // identity, its own settings and its verified numerical report.
    await activate(second.id);
    await tabButton(original.id).click({button:'right'});
    await page.locator('#tabContextUnlink').click();
    await ready();
    const sibling=await settled();
    expect(sibling.datasetId).toBe(original.sourceId);
    expect(sibling.settings).toEqual(sharedSecond.settings);
    expect(sibling.raw).toEqual(sharedSecond.raw);
    expect(sibling.view.report).toEqual(sharedSecond.view.report);
    await activate(original.id);
    const fork=await settled();
    expect(fork.datasetId).toBeNull();
    expect(fork.sourceId).not.toBe(original.sourceId);
    assertTopologyMatrix(fork,sharedFirst);
    expect(fork.axes.revision).toBe(0);
    expect(fork.settings.targets).toEqual(sharedFirst.settings.targets);
    const rehomed=JSON.parse(firstId);
    rehomed[1]=fork.sourceId;
    const forkId=JSON.stringify(rehomed);
    assertOutcome(fork,forkId,2.5,sharedEstimate);
    expect(fork.view.report.sourceRevision).toBe(0);
    await page.evaluate(({yCol,value})=>Shared.hot.getOwnedTable(Main.session.getActiveTab())
      .setDataAtCell(1,yCol,value,'edit'),{yCol,value:value+2*editDelta});
    await ready();
    await expect.poll(async()=>{
      const state=await read();
      return state.current&&state.raw[1][yCol]===value+2*editDelta
        &&state.view.report.sourceRevision>fork.view.report.sourceRevision;
    },{timeout:35000}).toBe(true);
    const editedFork=await readTopology();
    const forkEstimate=mode==='linear'?initialEstimate+3*influence:editedFork.view.report.outcomes[0].estimate;
    assertOutcome(editedFork,forkId,2.5,forkEstimate);
    if(mode!=='linear')expect(forkEstimate).not.toBe(sharedEstimate);
    await activate(second.id);
    const unchanged=await settled();
    expect(unchanged.settings).toEqual(sibling.settings);
    expect(unchanged.raw).toEqual(sibling.raw);
    expect(unchanged.view.report).toEqual(sibling.view.report);

    const archive=info.outputPath(type+'-linked-predictions.graph');
    // Typed input creation deliberately leaves the original ordinary graph
    // in the workspace. Certify the complete saved topology, then compare
    // the two identified prediction owners in a new document lifetime.
    const describeTabs=targetPage=>targetPage.evaluate(()=>Main.session.workspaceState.tabs
      .filter(t=>!t.isWelcome).map(t=>({id:t.id,title:t.title,type:t.type,
        sourceId:t.datasetId||t.payload.sourceAxes?.sourceId||null})));
    const liveTabs=await describeTabs(page);
    expect(liveTabs).toHaveLength(summary?3:2);
    const bytes=await saveWorkspaceArchive(page,archive,{scope:'workspace',snapshotKind:'document-snapshot',
      compression:'STORE',payloadMode:'full'});
    const parsed=await parseWorkspaceArchive(page,bytes.base64);
    expect(parsed.session.tabs.filter(t=>!t.isWelcome).map(t=>({title:t.title,type:t.type,
      sourceId:t.datasetId||t.payload.sourceAxes?.sourceId||null})))
      .toEqual(liveTabs.map(({id:_id,...tab})=>tab));
    const cold=await browser.newContext({viewport:{width:1600,height:1100}});
    try{
      const reopened=await cold.newPage();
      reopened.on('pageerror',error=>errors.push(String(error)));
      await installLocalCdnOverrides(reopened);
      await reopened.goto(page.url(),{waitUntil:'domcontentloaded'});
      await openWorkspaceArchive(reopened,archive,{reload:false,componentType:type,timeout:60000});
      await waitForDocumentOpenComplete(reopened);
      const ids=await describeTabs(reopened);
      expect(ids.map(({id:_id,...tab})=>tab)).toEqual(liveTabs.map(({id:_id,...tab})=>tab));
      for(const saved of [editedFork,unchanged]){
        const target=ids.find(t=>t.sourceId===saved.sourceId);
        expect(target).toBeTruthy();
        await activate(target.id,reopened);
        const restored=await settled(reopened);
        expect(restored.settings).toEqual(saved.settings);
        expect(restored.raw).toEqual(saved.raw);
        assertTopologyMatrix(restored,saved);
        expect(restored.axes.revision).toBe(saved.axes.revision);
        expect(restored.view.report).toEqual(saved.view.report);
        expect(restored.view.data).toEqual(saved.view.data);
        expect(restored.fit).toBe(saved.fit);
        expect(restored.cache.misses).toBe(0);
      }
    }finally{await cold.close();}
    expect(errors).toEqual([]);
  });
}

for (const type of ['scatter','line']) {
  test(type+': analysis settings and computed comparisons remain owner-local after switch and reopen', async ({page},info) => {
    test.setTimeout(180000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1600,height:1100});
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    const root=page.locator('#'+type+'Page:not([hidden])');
    const control=id=>root.locator('#'+type+id);
    const alpha=control('StatsInferenceControls').locator('[data-stats-inference-key="alpha"]');
    const results=control('StatsResults');
    const capture=()=>page.evaluate(component=>{
      const tab=Main.session.getActiveTab();
      const p=Components[component].getPayload();
      const root=Shared.workspaceTabs.getMountedRoot(tab.id,component);
      const read=id=>root.querySelector('#'+component+id)?.value;
      const config=component==='line'?p.config.regression:p.config.stats;
      return {id:tab.id,intent:read('ComparisonIntent'),confidence:Number(read('ConfidenceLevel')),
        alpha:Number(root.querySelector('#'+component+'StatsInferenceControls [data-stats-inference-key="alpha"]').value),
        storedIntent:config.comparisonIntent,
        storedAlpha:Shared.statsInference.getAlpha({tabId:tab.id}),
        result:root.querySelector('#'+component+'StatsResults').textContent.replace(/\s+/g,' ').trim()};
    },type);
    async function create(first,intent,confidence,level){
      await openComponentFromWelcome(page,{type,pageId:type+'Page'},{first});
      await selectReplicateMode(page,type,'grouped');
      await clickExampleButton(page,type);
      await waitForComponentOwnerReady(page,type,{requireIdle:true});
      await control('ComparisonIntent').selectOption(intent);
      await control('ConfidenceLevel').fill(String(confidence));
      await control('ConfidenceLevel').press('Tab');
      await alpha.fill(String(level));
      await alpha.press('Tab');
      await control('ComputeStats').click();
      await expect(control('StatsStatus')).toContainText('Statistics up to date',{timeout:30000});
      await expect(results.getByText('Between-dataset comparisons',{exact:true})).toBeVisible();
      const value=await capture();
      expect(value).toMatchObject({intent,confidence,alpha:level,storedIntent:intent,storedAlpha:level});
      return value;
    }
    const a=await create(true,'pairwiseSlopes',90,.01);
    await page.evaluate(component=>{
      const tab=Main.session.getActiveTab();
      const root=Shared.workspaceTabs.getMountedRoot(tab.id,component);
      window.__staleXYFields=[
        [root.querySelector('#'+component+'ComparisonIntent'),'none'],
        [root.querySelector('#'+component+'ConfidenceLevel'),'99'],
        [root.querySelector('#'+component+'StatsInferenceControls [data-stats-inference-key="alpha"]'),'.2']
      ];
    },type);
    const b=await create(false,'common',99,.1);
    expect(a.id).not.toBe(b.id);
    expect(a.result).not.toBe(b.result);
    await page.evaluate(()=>{
      for(const [field,value] of window.__staleXYFields){
        field.value=value;
        field.dispatchEvent(new Event('change',{bubbles:true}));
      }
      delete window.__staleXYFields;
    });
    await expect.poll(capture).toEqual(b);
    await activateTab(page,a.id,type,{requireMountedRoot:true});
    await expect.poll(capture,{timeout:30000}).toEqual(a);
    const archive=info.outputPath(type+'-comparison-owners.graph');
    await saveWorkspaceArchive(page,archive,{scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE'});
    await openWorkspaceArchive(page,archive,{componentType:type,timeout:60000});
    await waitForDocumentOpenComplete(page);
    const reopened=await page.evaluate(component=>Main.session.workspaceState.tabs.filter(t=>t.type===component).map(t=>t.id),type);
    expect(reopened).toHaveLength(2);
    for(const [i,saved] of [a,b].entries()){
      await activateTab(page,reopened[i],type,{requireMountedRoot:true});
      await expect.poll(capture,{timeout:30000}).toEqual({...saved,id:reopened[i]});
      await expect(control('StatsStatus')).toContainText('Statistics up to date');
    }
  });
}
