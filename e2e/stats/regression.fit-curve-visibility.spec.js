'use strict';
const {test,expect}=require('@playwright/test');
const {openComponentFromWelcome,waitForDocumentOpenComplete}=require('../helpers/workspaceDriver');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {waitForComponentOwnerReady}=require('../helpers/contractWaits');
const {buildWorkspaceArchive,openWorkspaceArchiveBuffer}=require('../helpers/archiveDriver');
const {registerIssueCollectors}=require('../helpers/diagnostics');

for(const type of ['scatter','line']){
  test(type+' per-series fit visibility preserves analysis, owner history and cold reopen',async({page,browser,baseURL})=>{
    test.setTimeout(150000);
    const issues=registerIssueCollectors(page);
    const component={type,pageId:type+'Page'};
    const ready=p=>waitForComponentOwnerReady(p,type,{requireMountedRoot:true,requireIdle:true,timeout:30000});
    const active=p=>p.evaluate(()=>Main.session.getActiveTab().id);
    const payload=p=>p.evaluate(type=>Components[type].getPayload(),type);
    const configField=type==='scatter'?'labelStyles':'seriesStyles';
    const trendId=type==='scatter'?'scatterShowLine':'lineShowTrendLine';
    const trendSelector=type==='scatter'?'#scatterPlot svg path[data-scatter-overlay="trend"]':'#linePlot svg path[data-line-overlay-key="trend"]';
    const menu='#'+type+'RegressionOverlayMenu';
    const toggle=p=>p.locator(menu+' [data-fit-curve-key="group:0"]');
    const paths=p=>p.locator('#'+type+'Page:not([hidden]) '+trendSelector);
    async function setup(first){
      await openComponentFromWelcome(page,component,{first});
      await ready(page);
      await page.evaluate(async type=>{
        const payload=Components[type].getPayload();
        payload.data=[
          ...(type==='scatter'?[['Labels','Time','Drug','','Vehicle','']]:[['Time','Drug','','Vehicle','']]),
          ...[[1,11,12,34,32],[2,17,19,29,27],[3,25,27,21,19],[4,32,31,12,14],[5,38,39,7,8]].map(row=>type==='scatter'?['',...row]:row)
        ];
        Object.assign(payload.config,{tableFormat:'grouped',replicates:2,
          ...(type==='scatter'?{graphType:'scatter',showGroupedReplicatePoints:true,showErrorBars:false}:{viewMode:'2d'})});
        for(const field of ['prismXYPresentation','prismDatasetPresentation','prismDatasetIds'])delete payload.config[field];
        const tab=Main.session.getActiveTab();
        Main.session.assignTabPayload(tab,payload,{reason:'fit-visibility-witness'});
        await Components[type].loadFromPayload(payload,{tabId:tab.id,reason:'fit-visibility-witness'});
      },type);
      await ready(page);
      await page.locator('#'+type+'RegressionMode').selectOption('linear');
      await page.locator('#'+type+'ComputeStats').click();
      await expect(page.locator('#'+type+'StatsStatus')).toContainText('Statistics up to date.',{timeout:40000});
      await ready(page);
      await page.locator('#'+type+'RegressionOverlayButton').click();
      await page.locator('#'+trendId).check();
      await expect(paths(page)).toHaveCount(2,{timeout:30000});
      await expect(toggle(page)).toBeChecked();
      return active(page);
    }
    await installLocalCdnOverrides(page);
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    const a=await setup(true);
    const root=p=>p.locator('#'+type+'Page:not([hidden])');
    const overlayPanel=p=>root(p).locator('[data-xy-regression-overlay-panel]');
    const scatterFitLegend=p=>p.locator('#scatterPage:not([hidden]) #scatterPlot svg [data-legend-line="1"]');
    const readScatterFitLegend=p=>scatterFitLegend(p).evaluateAll(nodes=>nodes.map(node=>({
      key:node.dataset.legendKey||null,stroke:node.getAttribute('stroke')?.toLowerCase()||null,
      strokeWidth:node.getAttribute('stroke-width'),opacity:node.getAttribute('stroke-opacity'),
      dash:node.getAttribute('stroke-dasharray'),marker:!!node.parentElement?.querySelector('[data-legend-marker="1"]')
    })));
    const readScatterFitCurves=p=>paths(p).evaluateAll(nodes=>nodes.map(node=>({
      seriesId:node.dataset.seriesId||null,stroke:node.getAttribute('stroke')?.toLowerCase()||null,
      strokeWidth:node.getAttribute('stroke-width'),opacity:node.getAttribute('stroke-opacity'),
      dash:node.getAttribute('stroke-dasharray')
    })));
    const ensureScatterLegendVisible=async p=>{
      const showLegend=root(p).locator('#scatterShowLegend');
      if(!(await showLegend.isVisible())) await root(p).locator('.resizer-options-summary').first().click();
      if(!(await showLegend.isChecked())){
        await showLegend.check();
        await ready(p);
      }
    };
    const expectScatterFitLegendMatches=async p=>{
      const legend=await readScatterFitLegend(p);
      const curves=await readScatterFitCurves(p);
      expect(legend.map(({key,stroke,strokeWidth,opacity,dash})=>[key,stroke,strokeWidth,opacity,dash]))
        .toEqual(curves.map(({seriesId,stroke,strokeWidth,opacity,dash})=>[seriesId,stroke,strokeWidth,opacity,dash]));
      expect(legend.every(entry=>entry.marker)).toBe(true);
    };
    const overlayState=p=>p.evaluate(type=>{
      const t=Main.session.getActiveTab(),s=Components[type].__testHooks.getSession(t.id).state.styles;
      return {owner:structuredClone(type==='line'?s.overlays:s.overlayStyles),saved:structuredClone(t.payload.config.overlayStyles)};
    },type);
    const dash=p=>paths(p).evaluateAll(nodes=>nodes.map(node=>node.getAttribute('stroke-dasharray')));
    await page.keyboard.press('Escape');
    if(type==='scatter'){
      await ensureScatterLegendVisible(page);
      await expect(scatterFitLegend(page)).toHaveCount(2);
      expect((await readScatterFitLegend(page)).map(entry=>entry.key)).toEqual(['group:0','group:1']);
      await expectScatterFitLegendMatches(page);
    }
    await root(page).getByRole('tab',{name:'Format',exact:true}).click();
    await expect(overlayPanel(page)).toBeVisible();
    const scope=overlayPanel(page).getByLabel('Regression overlay scope');
    const pattern=overlayPanel(page).getByLabel('Regression overlay pattern');
    await scope.selectOption('trend');
    const overlayBefore=await overlayState(page),dashBefore=await dash(page);
    const newPattern=overlayBefore.owner.trend.pattern==='dotted'?'dashed':'dotted';
    await pattern.selectOption(newPattern);
    await ready(page);
    await expect.poll(async()=>(await overlayState(page)).owner.trend.pattern).toBe(newPattern);
    const overlayAfter=await overlayState(page),dashAfter=await dash(page);
    expect(overlayAfter.saved).toEqual(overlayAfter.owner);
    expect(dashAfter).not.toEqual(dashBefore);
    if(type==='scatter') await expectScatterFitLegendMatches(page);
    expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
    await ready(page);
    expect(await overlayState(page)).toEqual(overlayBefore);
    expect(await dash(page)).toEqual(dashBefore);
    await expect(pattern).toHaveValue(overlayBefore.owner.trend.pattern);
    expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
    await ready(page);
    expect(await overlayState(page)).toEqual(overlayAfter);
    expect(await dash(page)).toEqual(dashAfter);
    await expect(pattern).toHaveValue(newPattern);
    // Explicit overlay paint must win over the inherited series color for
    // both ordinary XY graph families, without changing the fit or geometry.
    const readPaint=p=>paths(p).evaluateAll(nodes=>nodes.map(node=>({
      stroke:node.getAttribute('stroke').toLowerCase(),d:node.getAttribute('d')
    })));
    const paintBefore=await readPaint(page);
    const scientificBefore=await payload(page);
    expect(new Set(paintBefore.map(entry=>entry.stroke)).size).toBe(2);
    await overlayPanel(page).getByRole('button',{name:'Regression overlay style',exact:true}).click();
    const picker=page.getByRole('dialog',{name:'Color picker'});
    await expect(picker).toBeVisible();
    await picker.getByRole('button',{name:'Standard colors color #FFFF00',exact:true}).click();
    await page.keyboard.press('Escape');
    await ready(page);
    const paintAfter=await readPaint(page);
    const colorAfter=await overlayState(page);
    expect(colorAfter.owner.trend.color.toLowerCase()).toBe('#ffff00');
    expect(colorAfter.owner).toEqual(colorAfter.saved);
    expect(paintAfter.map(entry=>entry.stroke)).toEqual(['#ffff00','#ffff00']);
    expect(paintAfter.map(entry=>entry.d)).toEqual(paintBefore.map(entry=>entry.d));
    if(type==='scatter'){
      await expectScatterFitLegendMatches(page);
      expect((await readScatterFitLegend(page)).map(entry=>entry.stroke)).toEqual(['#ffff00','#ffff00']);
    }
    const scientificAfter=await payload(page);
    expect(scientificAfter.data).toEqual(scientificBefore.data);
    expect(scientificAfter.config.stats).toEqual(scientificBefore.config.stats);
    expect(scientificAfter.config.regression).toEqual(scientificBefore.config.regression);
    expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
    await ready(page);
    expect(await overlayState(page)).toEqual(overlayAfter);
    expect(await readPaint(page)).toEqual(paintBefore);
    expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
    await ready(page);
    expect(await overlayState(page)).toEqual(colorAfter);
    expect(await readPaint(page)).toEqual(paintAfter);
    await page.locator('#'+type+'RegressionOverlayButton').click();
    const before=await payload(page);
    await toggle(page).uncheck();
    await expect(paths(page)).toHaveCount(1,{timeout:30000});
    await ready(page);
    if(type==='scatter'){
      await expect(scatterFitLegend(page)).toHaveCount(1);
      expect((await readScatterFitLegend(page)).map(entry=>entry.key)).toEqual(['group:1']);
      await expectScatterFitLegendMatches(page);
    }
    const hidden=await payload(page);
    expect(hidden.data).toEqual(before.data);
    expect(hidden.config.stats).toEqual(before.config.stats);
    expect(hidden.config[configField]['group:0'].fitCurveVisible).toBe(false);
    expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
    await expect(paths(page)).toHaveCount(2,{timeout:30000});
    if(type==='scatter'){
      await expect(scatterFitLegend(page)).toHaveCount(2);
      await expectScatterFitLegendMatches(page);
    }
    await expect(toggle(page)).toBeChecked();
    expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
    await expect(paths(page)).toHaveCount(1,{timeout:30000});
    if(type==='scatter'){
      await expect(scatterFitLegend(page)).toHaveCount(1);
      await expectScatterFitLegendMatches(page);
    }
    await expect(toggle(page)).not.toBeChecked();
    await page.keyboard.press('Escape');
    const b=await setup(false);
    expect(b).not.toBe(a);
    await expect(paths(page)).toHaveCount(2);
    if(type==='scatter'){
      await page.keyboard.press('Escape');
      await ensureScatterLegendVisible(page);
      await expect(scatterFitLegend(page)).toHaveCount(2);
      expect((await readScatterFitLegend(page)).map(entry=>entry.stroke)).toEqual(paintBefore.map(entry=>entry.stroke));
      await expectScatterFitLegendMatches(page);
    }
    const peer=await overlayState(page);
    expect(peer.owner.trend.pattern).not.toBe(newPattern);
    expect(peer.owner).toEqual(peer.saved);
    expect(await readPaint(page)).toEqual(paintBefore);
    await page.keyboard.press('Escape');
    await page.locator('.workspace-tab[data-tab-id="'+a+'"]').click();
    await ready(page);
    await expect(paths(page)).toHaveCount(1,{timeout:30000});
    if(type==='scatter'){
      await expect(scatterFitLegend(page)).toHaveCount(1);
      expect((await readScatterFitLegend(page)).map(entry=>entry.key)).toEqual(['group:1']);
      await expectScatterFitLegendMatches(page);
    }
    expect(await overlayState(page)).toEqual(colorAfter);
    expect((await readPaint(page)).map(entry=>entry.stroke)).toEqual(['#ffff00']);
    await page.locator('#'+type+'RegressionOverlayButton').click();
    await expect(toggle(page)).not.toBeChecked();
    await page.keyboard.press('Escape');
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const fresh=await browser.newContext({baseURL});
    try{
      const reopened=await fresh.newPage();
      await installLocalCdnOverrides(reopened);
      await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(reopened);
      await ready(reopened);
      await expect(paths(reopened)).toHaveCount(1,{timeout:30000});
      if(type==='scatter'){
        await expect(scatterFitLegend(reopened)).toHaveCount(1);
        expect((await readScatterFitLegend(reopened)).map(entry=>entry.key)).toEqual(['group:1']);
        await expectScatterFitLegendMatches(reopened);
      }
      const restored=await payload(reopened);
      expect(restored.data).toEqual(hidden.data);
      expect(await overlayState(reopened)).toEqual(colorAfter);
      expect((await readPaint(reopened)).map(entry=>entry.stroke)).toEqual(['#ffff00']);
      expect(restored.config[configField]['group:0'].fitCurveVisible).toBe(false);
      await reopened.locator('#'+type+'RegressionOverlayButton').click();
      await expect(toggle(reopened)).not.toBeChecked();
      await toggle(reopened).check();
      await expect(paths(reopened)).toHaveCount(2,{timeout:30000});
      if(type==='scatter'){
        await expect(scatterFitLegend(reopened)).toHaveCount(2);
        await expectScatterFitLegendMatches(reopened);
      }
      expect(await readPaint(reopened)).toEqual(paintAfter);
    }finally{await fresh.close();}
    await test.step('palette and Match Styles preserve regression paint authority',async()=>{
      const switchTo=async id=>{
        await page.locator('.workspace-tab[data-tab-id="'+id+'"]').click();
        await ready(page);
      };
      const changePalette=async()=>{
        await root(page).getByRole('tab',{name:'General',exact:true}).click();
        const picker=root(page).locator('.color-scheme-picker');
        await picker.locator('[data-color-scheme-toggle="1"]').click();
        await picker.locator('[data-scheme-id="colorblind-8"]').click();
        await ready(page);
        await expect(root(page).locator('select[data-color-scheme-select="1"]')).toHaveValue('colorblind-8');
      };
      const copyTraces=async(source,target)=>{
        await root(page).getByRole('tab',{name:'General',exact:true}).click();
        await page.getByRole('button',{name:'Match styles across open graphs'}).click();
        const prompt=page.locator('#styleSyncPrompt');
        await page.locator('#styleSyncSource').selectOption(source);
        await page.locator('#styleSyncTargets input[value="'+target+'"]').check();
        for(const group of await prompt.locator('[data-style-group]:enabled').all()){
          await group.setChecked(await group.getAttribute('data-style-group')==='traceStyles');
        }
        await prompt.locator('[data-style-sync-apply]').click();
        await expect(prompt).toBeHidden();
        await expect(page.locator('#styleSyncStatus')).toContainText('Updated 1 tab');
      };
      await changePalette();
      const explicit=await overlayState(page);
      expect(explicit.owner.trend.colorIntent).toBe('explicit');
      expect(explicit.owner.trend.color.toLowerCase()).toBe('#ffff00');
      expect(explicit.saved).toEqual(explicit.owner);
      expect((await readPaint(page)).map(entry=>entry.stroke)).toEqual(['#ffff00']);
      await copyTraces(a,b);
      await switchTo(b);
      const copied=await overlayState(page);
      expect(copied.owner.trend.colorIntent).toBe('explicit');
      expect(copied.owner.trend.color.toLowerCase()).toBe('#ffff00');
      expect(copied.saved).toEqual(copied.owner);
      const copiedPaint=await readPaint(page);
      expect(copiedPaint.length).toBeGreaterThan(0);
      expect(copiedPaint.every(entry=>entry.stroke==='#ffff00')).toBe(true);
      expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
      await ready(page);
      expect(await overlayState(page)).toEqual(peer);
      expect(await readPaint(page)).toEqual(paintBefore);
      if(type==='scatter'){
        await changePalette();
        const inherited=await overlayState(page);
        expect(inherited.owner.trend.colorIntent).toBeUndefined();
        expect(inherited.owner.trend.color.toLowerCase()).not.toBe('#ffff00');
        const inheritedPaint=await readPaint(page);
        expect(new Set(inheritedPaint.map(entry=>entry.stroke)).size).toBe(2);
        // A non-default inherited palette color copied into a previously
        // explicit destination must retain its meaning, not only its RGB.
        await copyTraces(b,a);
        await switchTo(a);
        const destination=await overlayState(page);
        expect(destination.owner.trend.color).toBe(inherited.owner.trend.color);
        expect(destination.owner.trend.colorIntent).toBeUndefined();
        expect(destination.saved).toEqual(destination.owner);
        expect((await readPaint(page)).every(entry=>inheritedPaint.some(baseline=>baseline.stroke===entry.stroke))).toBe(true);
      }
    });
    expect(issues.critical).toEqual([]);
  });
}

for(const type of ['scatter','line'])for(const profile of ['raw-single','summary-single','summary-grouped']){
  test(type+' ordinary regression Format qualification '+profile,async({page,browser,baseURL},info)=>{
    test.setTimeout(180000);
    const issues=registerIssueCollectors(page);
    const root=p=>p.locator('#'+type+'Page:not([hidden])');
    const ready=p=>waitForComponentOwnerReady(p,type,{requireMountedRoot:true,requireIdle:true,timeout:30000});
    const panel=p=>root(p).locator('[data-xy-regression-overlay-panel]');
    const pathSelector=type==='scatter'?'#scatterPlot path[data-scatter-overlay="trend"]':'#linePlot path[data-line-overlay-key="trend"]';
    const paths=p=>root(p).locator(pathSelector);
    const read=p=>p.evaluate(type=>{
      const t=Main.session.getActiveTab(),owner=Components[type].__testHooks.getSession(t.id);
      const payload=Components[type].getPayload({tabId:t.id});
      return {style:structuredClone(type==='line'?owner.state.styles.overlays:owner.state.styles.overlayStyles),
        saved:structuredClone(t.payload.config.overlayStyles),data:payload.data,
        scientific:structuredClone(type==='line'?payload.config.regression:payload.config.stats)};
    },type);
    const scene=p=>paths(p).evaluateAll(nodes=>nodes.map(node=>['d','stroke','stroke-width','stroke-dasharray','stroke-opacity'].map(k=>node.getAttribute(k))));
    const datasets=profile==='summary-grouped'?2:1;
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1440,height:900});
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    await openComponentFromWelcome(page,{type,pageId:type+'Page'},{first:true});
    await ready(page);
    if(profile==='raw-single'){
      const matrix=[['X','Y'],[1,2],[2,5],[3,7],[4,8],[5,11]].map((row,i)=>type==='scatter'?[i?'p'+i:'Label',...row]:row);
      await page.evaluate(matrix=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).loadData(matrix,{source:'e2e-regression-format',recordUndo:true}),matrix);
    }else{
      const schema={layout:'xy',datasets,format:{version:1,kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true}};
      const matrix=[['X',...Array.from({length:datasets},(_,i)=>['Response '+(i+1),'','']).flat()],
        ...Array.from({length:7},(_,i)=>[i+1,...Array.from({length:datasets},(_,d)=>[2+2*i+3*d+.2*Math.sin(i),.5,4]).flat()])];
      while(matrix.length<53)matrix.push(Array(1+datasets*3).fill(''));
      expect(await page.evaluate(async({schema,matrix})=>Main.tabs.createIndependentInputTab(Main.session.getActiveTab().id,schema,{rows:52,matrix}),{schema,matrix})).toBe(true);
    }
    await ready(page);
    const statsTab=root(page).getByRole('tab',{name:'Statistics',exact:true});
    if(await statsTab.count())await statsTab.click();
    await root(page).locator('#'+type+'RegressionMode').selectOption('linear');
    await root(page).locator('#'+type+'ComputeStats').click();
    await expect(root(page).locator('#'+type+'StatsStatus')).toContainText('Statistics up to date.',{timeout:40000});
    await ready(page);
    await root(page).locator('#'+type+'RegressionOverlayButton').click();
    await root(page).locator(type==='scatter'?'#scatterShowLine':'#lineShowTrendLine').check();
    await expect(paths(page)).toHaveCount(datasets,{timeout:30000});
    await page.keyboard.press('Escape');
    await root(page).getByRole('tab',{name:'Format',exact:true}).click();
    await expect(panel(page)).toHaveCount(1);
    await expect(panel(page)).toBeVisible();
    const scope=panel(page).getByLabel('Regression overlay scope');
    const chip=p=>panel(p).getByRole('button',{name:'Regression overlay style',exact:true});
    const picker=p=>p.getByRole('dialog',{name:'Color picker'});
    const thickness=p=>picker(p).getByRole('spinbutton',{name:'Regression overlay thickness',exact:true});
    const openThickness=async p=>{
      await chip(p).click({timeout:10000});
      await expect(picker(p)).toBeVisible();
      await expect(thickness(p)).toBeVisible();
    };
    const closePicker=async p=>{
      await p.keyboard.press('Escape');
      await expect(picker(p)).toBeHidden();
    };
    await scope.selectOption('trend');
    for(const width of [1440,1024]){
      await page.setViewportSize({width,height:900});
      await expect(panel(page)).toBeVisible();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.screenshot({path:info.outputPath('format-'+width+'.png')});
      await openThickness(page);
      await thickness(page).click({timeout:10000});
      await expect(thickness(page)).toBeFocused();
      const bounds=await thickness(page).boundingBox();
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x+bounds.width).toBeLessThanOrEqual(width+1);
      await page.screenshot({path:info.outputPath('picker-'+width+'.png')});
      await closePicker(page);
    }
    await ready(page);
    const before=await read(page),beforeScene=await scene(page);
    expect(before.style).toEqual(before.saved);
    const next=before.style.trend.thickness===3?4:3;
    await openThickness(page);
    await thickness(page).fill(String(next),{timeout:10000});
    await thickness(page).press('Tab',{timeout:10000});
    await closePicker(page);
    await ready(page);
    await expect.poll(async()=>(await read(page)).style.trend.thickness).toBe(next);
    const edited=await read(page),editedScene=await scene(page);
    expect(edited.style).toEqual(edited.saved);
    expect(edited.data).toEqual(before.data);
    expect(edited.scientific).toEqual(before.scientific);
    expect(editedScene.map(row=>Number(row[2]))).toEqual(Array(datasets).fill(next));
    expect(editedScene.map(row=>row[0])).toEqual(beforeScene.map(row=>row[0]));
    expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
    await ready(page);
    expect(await read(page)).toEqual(before);
    expect(await scene(page)).toEqual(beforeScene);
    await openThickness(page);
    await expect(thickness(page)).toHaveValue(String(before.style.trend.thickness));
    await closePicker(page);
    expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
    await ready(page);
    expect(await read(page)).toEqual(edited);
    expect(await scene(page)).toEqual(editedScene);
    // The display range changes only graphical support, not the estimator,
    // coefficient inference or reported numerical intervals.
    await root(page).locator('#'+type+'RegressionOverlayButton').click();
    await root(page).locator(type==='scatter'?'#scatterShowCI':'#lineShowIntervals').check();
    await root(page).locator(type==='scatter'?'#scatterShowPI':'#lineShowPredictionIntervals').check();
    await page.keyboard.press('Escape');
    await ready(page);
    await root(page).getByRole('tab',{name:'Format',exact:true}).click();
    const range=p=>panel(p).getByLabel('Regression curve range',{exact:true});
    await expect(range(page)).toHaveValue('default');
    const beforeRange=await read(page);
    const marks=p=>root(p).locator(type==='scatter'
      ?'path[data-scatter-overlay="trend"],path[data-scatter-overlay="confidence"],path[data-scatter-overlay="prediction"]'
      :'path[data-line-overlay^="trend::"],path[data-line-overlay^="confidence::"],path[data-line-overlay^="prediction::"]');
    const supportScene=p=>marks(p).evaluateAll(nodes=>nodes.map(node=>{
      const b=node.getBBox();
      return {min:b.x,max:b.x+b.width,d:node.getAttribute('d')};
    }));
    const verifySupport=async p=>{
      await expect(marks(p)).toHaveCount(datasets*3,{timeout:30000});
      const extents=await supportScene(p);
      expect(extents.every(entry=>entry.max>entry.min)).toBe(true);
      for(const entry of extents){
        expect(Math.abs(entry.min-extents[0].min)).toBeLessThan(.05);
        expect(Math.abs(entry.max-extents[0].max)).toBeLessThan(.05);
      }
      return extents;
    };
    await range(page).selectOption('fitted');
    await ready(page);
    await expect.poll(async()=>(await read(page)).style.displaySupport).toEqual({mode:'fitted'});
    const fittedScene=await verifySupport(page);
    expect((await read(page)).scientific).toEqual(beforeRange.scientific);
    await range(page).selectOption('axis');
    await ready(page);
    await expect.poll(async()=>(await read(page)).style.displaySupport).toEqual({mode:'axis'});
    const axisState=await read(page),axisScene=await verifySupport(page);
    expect(axisState.scientific).toEqual(beforeRange.scientific);
    expect(axisScene[0].max-axisScene[0].min).toBeGreaterThanOrEqual(fittedScene[0].max-fittedScene[0].min-.05);
    await range(page).selectOption('custom');
    await panel(page).getByLabel('Curve range minimum X',{exact:true}).fill('2');
    await panel(page).getByLabel('Curve range maximum X',{exact:true}).fill('4');
    await panel(page).getByRole('button',{name:'Apply regression curve range',exact:true}).click();
    await ready(page);
    await expect.poll(async()=>(await read(page)).style.displaySupport).toEqual({mode:'custom',minX:2,maxX:4});
    const rangeEdited=await read(page),rangeScene=await scene(page),rangeSupport=await verifySupport(page);
    expect(rangeEdited.style).toEqual(rangeEdited.saved);
    expect(rangeEdited.scientific).toEqual(beforeRange.scientific);
    expect(rangeEdited.data).toEqual(beforeRange.data);
    expect(rangeSupport[0].max-rangeSupport[0].min).toBeLessThan(axisScene[0].max-axisScene[0].min);
    expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
    await ready(page);
    expect(await read(page)).toEqual(axisState);
    expect(await supportScene(page)).toEqual(axisScene);
    await expect(range(page)).toHaveValue('axis');
    expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
    await ready(page);
    expect(await read(page)).toEqual(rangeEdited);
    expect(await supportScene(page)).toEqual(rangeSupport);
    await expect(range(page)).toHaveValue('custom');
    // Independently author the interval ribbon and its open boundaries.
    const intervalScope=p=>panel(p).getByLabel('Regression overlay scope',{exact:true});
    const boundary=p=>panel(p).getByLabel('Interval boundary geometry',{exact:true});
    const fill=p=>panel(p).getByLabel('Show interval fill',{exact:true});
    const boundaryAlpha=p=>panel(p).getByLabel('Boundary transparency',{exact:true});
    const intervalScene=p=>root(p).locator('path[data-band],path[data-regression-interval-boundary]').evaluateAll(nodes=>
      nodes.map(n=>['d','fill','fill-opacity','stroke','stroke-width','stroke-opacity','stroke-dasharray',
        'data-band','data-regression-interval-boundary'].map(k=>n.getAttribute(k))));
    const preInterval=await read(page),preIntervalScene=await intervalScene(page);
    const color=async(p,button,value)=>{
      await button.click();
      const hex=picker(p).getByLabel('Enter a hex color',{exact:true});
      await hex.fill(value);await hex.press('Tab');
      await closePicker(p);await ready(p);
    };
    await intervalScope(page).selectOption('confidence');
    await expect(boundary(page)).toHaveValue('off');
    for(const width of [1440,1024]){
      await page.setViewportSize({width,height:900});
      await expect(boundary(page)).toBeVisible();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.screenshot({path:info.outputPath('interval-format-'+width+'.png')});
    }
    await boundary(page).selectOption('curves');
    await ready(page);
    await expect.poll(async()=>(await read(page)).style.confidence.boundaryMode).toBe('curves');
    const changedBoundary=await read(page),changedScene=await intervalScene(page);
    expect(changedBoundary.style.confidence).toMatchObject({boundaryVisible:true,thickness:1});
    expect(changedScene.filter(row=>row[8]==='1')).toHaveLength(datasets);
    expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
    await ready(page);
    expect(await read(page)).toEqual(preInterval);
    expect(await intervalScene(page)).toEqual(preIntervalScene);
    expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
    await ready(page);
    expect(await read(page)).toEqual(changedBoundary);
    expect(await intervalScene(page)).toEqual(changedScene);
    await color(page,panel(page).getByRole('button',{name:'Interval fill color',exact:true}),'#225588');
    await color(page,chip(page),'#AA3311');
    await boundaryAlpha(page).fill('20');await boundaryAlpha(page).press('Tab');
    await panel(page).getByLabel('Regression overlay pattern',{exact:true}).selectOption('dotted');
    await ready(page);
    const painted=await read(page);
    expect(painted.style.confidence.color.toLowerCase()).toBe('#225588');
    expect(painted.style.confidence.boundaryColor.toLowerCase()).toBe('#aa3311');
    expect(painted.style.confidence.boundaryTransparency).toBe(20);
    const paintedScene=await intervalScene(page);
    const ribbons=paintedScene.filter(row=>row[7]==='confidence');
    const curves=paintedScene.filter(row=>row[8]==='1');
    expect(ribbons).toHaveLength(datasets);expect(curves).toHaveLength(datasets);
    expect(ribbons.every(row=>row[1].toLowerCase()==='#225588'&&row[3]==='none')).toBe(true);
    expect(curves.every(row=>row[0].includes('M')&&!row[0].includes('Z')&&row[1]==='none'
      &&row[3].toLowerCase()==='#aa3311'&&Number(row[5])===.8&&row[6])).toBe(true);
    await fill(page).uncheck();await ready(page);
    expect((await intervalScene(page)).filter(row=>row[7]==='confidence').every(row=>row[1]==='none')).toBe(true);
    await boundary(page).selectOption('off');await ready(page);
    expect((await intervalScene(page)).filter(row=>row[8]==='1')).toHaveLength(0);
    expect((await read(page)).style.confidence.boundaryColor.toLowerCase()).toBe('#aa3311');
    expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);await ready(page);
    expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);await ready(page);
    expect(await read(page)).toEqual(painted);
    expect(await intervalScene(page)).toEqual(paintedScene);
    const intervalEdited=await read(page),intervalSupport=await supportScene(page),intervalPaint=await intervalScene(page);
    expect(intervalEdited.style).toEqual(intervalEdited.saved);
    expect(intervalEdited.style.trend).toEqual(rangeEdited.style.trend);
    expect(intervalEdited.style.prediction).toEqual(rangeEdited.style.prediction);
    expect(intervalEdited.scientific).toEqual(rangeEdited.scientific);
    expect(intervalEdited.data).toEqual(rangeEdited.data);
    expect(await scene(page)).toEqual(rangeScene);
    const readFitArchive=p=>p.evaluate(type=>{
      const t=Main.session.getActiveTab(),owner=Components[type].__testHooks.getSession(t.id);
      const payload=Components[type].getPayload({tabId:t.id});
      const manager=Shared.hot.getAttachedDataViewsManager(Shared.hot.getOwnedTable(t));
      const settings=type==='line'?payload.config.regression:payload.config.stats;
      return {receipt:payload.config.stats?.ordinaryFitArchive,
        saved:t.payload.config.stats?.ordinaryFitArchive,
        cache:owner.cache?.xyFit?.stats(),
        enabled:Shared.regressionTools.normalizeXYPredictionPreferences(settings).predictionSettings.enabled,
        outputs:manager.serialize({includeData:false}).views.filter(v=>v.transformSpec?.type==='xy-predictions').map(v=>v.id)};
    },type);
    const fitBefore=await readFitArchive(page);
    expect(fitBefore.enabled).toBe(false);
    expect(fitBefore.outputs).toEqual([]);
    expect.soft(fitBefore.receipt).toBeTruthy();
    expect.soft(fitBefore.receipt?.archiveFits?.entries).toHaveLength(datasets);
    expect.soft(fitBefore.cache?.size).toBe(datasets);
    const payloadMode={'raw-single':'full','summary-single':'lite','summary-grouped':'adaptive'}[profile];
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE',payloadMode});
    const cold=await browser.newContext({baseURL,viewport:{width:1024,height:900}});
    try{
      const p=await cold.newPage();
      await installLocalCdnOverrides(p);
      await p.goto('/index.html',{waitUntil:'domcontentloaded'});
      await openWorkspaceArchiveBuffer(p,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(p);
      await ready(p);
      await expect(paths(p)).toHaveCount(datasets,{timeout:30000});
      expect(await read(p)).toEqual(intervalEdited);
      expect(await scene(p)).toEqual(rangeScene);
      expect(await supportScene(p)).toEqual(intervalSupport);
      expect(await intervalScene(p)).toEqual(intervalPaint);
      const fitAfter=await readFitArchive(p);
      expect(fitAfter.enabled).toBe(false);
      expect(fitAfter.outputs).toEqual([]);
      expect.soft(fitAfter.receipt).toEqual(fitBefore.receipt);
      expect.soft(fitAfter.saved).toEqual(fitBefore.receipt);
      expect.soft(fitAfter.cache?.size).toBe(datasets);
      expect.soft(fitAfter.cache?.misses).toBe(0);
      await root(p).getByRole('tab',{name:'Format',exact:true}).click();
      await expect(panel(p)).toBeVisible();
      await panel(p).getByLabel('Regression overlay scope').selectOption('trend');
      await expect(range(p)).toHaveValue('custom');
      await expect(panel(p).getByLabel('Curve range minimum X',{exact:true})).toHaveValue('2');
      await expect(panel(p).getByLabel('Curve range maximum X',{exact:true})).toHaveValue('4');
      await intervalScope(p).selectOption('confidence');
      await expect(boundary(p)).toHaveValue('curves');
      await expect(fill(p)).toBeChecked();
      await expect(boundaryAlpha(p)).toHaveValue('20');
      await intervalScope(p).selectOption('trend');
      await openThickness(p);
      await expect(thickness(p)).toHaveValue(String(next));
      await closePicker(p);
    }finally{await cold.close();}
    expect(issues.critical).toEqual([]);
  });
}

for(const type of ['scatter','line']){
  test(type+' fitted overlay survives viewport without visible observations',async({page})=>{
    test.setTimeout(120000);
    const issues=registerIssueCollectors(page);
    const root=page.locator('#'+type+'Page:not([hidden])');
    const ready=()=>waitForComponentOwnerReady(page,type,{requireMountedRoot:true,requireIdle:true,timeout:30000});
    const read=()=>page.evaluate(type=>{
      const tab=Main.session.getActiveTab();
      const p=Components[type].getPayload({tabId:tab.id});
      return {data:p.data,scientific:type==='line'?p.config.regression:p.config.stats,
        support:p.config.overlayStyles.displaySupport,xMin:p.config.xMin,xMax:p.config.xMax};
    },type);
    const trend=root.locator(type==='scatter'?'path[data-scatter-overlay="trend"]':'path[data-line-overlay^="trend::"]');
    const ci=root.locator(type==='scatter'?'path[data-scatter-overlay="confidence"]':'path[data-line-overlay^="confidence::"]');
    await installLocalCdnOverrides(page);
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    await openComponentFromWelcome(page,{type,pageId:type+'Page'},{first:true});
    await ready();
    const matrix=[['X','Y'],[1,2],[2,5],[3,7],[4,8],[5,11]].map((row,i)=>type==='scatter'?[i?'p'+i:'Label',...row]:row);
    await page.evaluate(matrix=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).loadData(matrix,{source:'e2e-regression-viewport',recordUndo:true}),matrix);
    await ready();
    const statsTab=root.getByRole('tab',{name:'Statistics',exact:true});
    if(await statsTab.count())await statsTab.click();
    await root.locator('#'+type+'RegressionMode').selectOption('linear');
    await root.locator('#'+type+'ComputeStats').click();
    await expect(root.locator('#'+type+'StatsStatus')).toContainText('Statistics up to date.',{timeout:40000});
    await ready();
    await root.locator('#'+type+'RegressionOverlayButton').click();
    await root.locator(type==='scatter'?'#scatterShowLine':'#lineShowTrendLine').check();
    await root.locator(type==='scatter'?'#scatterShowCI':'#lineShowIntervals').check();
    await page.keyboard.press('Escape');
    await root.getByRole('tab',{name:'Format',exact:true}).click();
    await root.getByLabel('Regression curve range',{exact:true}).selectOption('fitted');
    await ready();
    await expect(trend).toHaveCount(1);
    await expect(ci).toHaveCount(1);
    const before=await read();
    expect(before.support).toEqual({mode:'fitted'});
    // Use the ordinary manual bound inputs; their panels need not remain
    // selected after Format. Dispatch the same change event as a user edit.
    for(const [suffix,value] of [['XMin','2.2'],['XMax','2.8']]){
      await root.locator('#'+type+suffix).evaluate((input,value)=>{
        input.value=value;
        input.dispatchEvent(new Event('input',{bubbles:true}));
        input.dispatchEvent(new Event('change',{bubbles:true}));
      },value);
      await ready();
    }
    const after=await read();
    expect(Number(after.xMin)).toBe(2.2);
    expect(Number(after.xMax)).toBe(2.8);
    expect(after.data).toEqual(before.data);
    expect(after.scientific).toEqual(before.scientific);
    expect(after.support).toEqual(before.support);
    // No original X is in [2.2,2.8], but both marks cross it.
    await expect(trend).toHaveCount(1,{timeout:10000});
    await expect(ci).toHaveCount(1);
    const extent=node=>node.evaluate(el=>{const b=el.getBBox();return {min:b.x,max:b.x+b.width};});
    const [curve,band]=await Promise.all([extent(trend),extent(ci)]);
    expect(curve.max-curve.min).toBeGreaterThan(0);
    expect(Math.abs(curve.min-band.min)).toBeLessThan(.05);
    expect(Math.abs(curve.max-band.max)).toBeLessThan(.05);
    await test.step('log axes preserve raw fitted support and scientific results',async()=>{
      const setLog=async(axis,checked)=>{
        await root.locator('#'+type+'Log'+axis).evaluate((input,checked)=>{
          input.checked=checked;
          input.dispatchEvent(new Event('input',{bubbles:true}));
          input.dispatchEvent(new Event('change',{bubbles:true}));
        },checked);
        await ready();
      };
      for(const axis of ['X','Y'])await setLog(axis,true);
      for(const base of ['2','10']){
        for(const axis of ['X','Y']){
          await root.locator('#'+type+'LogBase'+axis).evaluate((input,value)=>{
            input.value=value;
            input.dispatchEvent(new Event('change',{bubbles:true}));
          },base);
          await ready();
        }
        const state=await read();
        expect(state.scientific).toEqual(before.scientific);
        expect(state.support).toEqual(before.support);
        expect(Number(state.xMin)).toBe(2.2);
        expect(Number(state.xMax)).toBe(2.8);
        await expect(trend).toHaveCount(1);
        await expect(ci).toHaveCount(1);
        const [fit,interval]=await Promise.all([extent(trend),extent(ci)]);
        expect(fit.max-fit.min).toBeGreaterThan(0);
        expect(Math.abs(fit.min-interval.min)).toBeLessThan(.05);
        expect(Math.abs(fit.max-interval.max)).toBeLessThan(.05);
      }
      for(const axis of ['X','Y'])await setLog(axis,false);
    });
    await test.step('broken axis separates fitted curve and interval segments',async()=>{
      for(const [suffix,value] of [['XMin','1'],['XMax','5']]){
        await root.locator('#'+type+suffix).evaluate((input,value)=>{
          input.value=value;
          input.dispatchEvent(new Event('input',{bubbles:true}));
          input.dispatchEvent(new Event('change',{bubbles:true}));
        },value);
        await ready();
      }
      await root.locator('[data-axis-control="1"][data-axis-key="x"]').first().dispatchEvent('click');
      await page.getByRole('button',{name:'Break axis',exact:true}).click();
      const dialog=page.getByRole('dialog',{name:'Broken axis settings'});
      await dialog.getByRole('checkbox',{name:'Enable Broken Axis'}).check();
      const rows=dialog.locator('.axis-controls-panel__segment-row');
      await expect(rows).toHaveCount(2);
      for(const [i,key,value] of [[0,'end','2.2'],[1,'start','3.8']]){
        const input=rows.nth(i).locator('[data-segment-field="'+key+'"]');
        await input.fill(value);
        await input.dispatchEvent('change');
      }
      const broken=await page.evaluate(type=>Components[type].getPayload({tabId:Main.session.getActiveTab().id}).config.axis.brokenAxis.x,type);
      expect(broken.enabled).toBe(true);
      expect(broken.segments.map(s=>[s.start,s.end])).toEqual([[1,2.2],[3.8,5]]);
      await page.keyboard.press('Escape');
      await ready();
      expect((await read()).scientific).toEqual(before.scientific);
      await expect(trend).toHaveCount(1);
      await expect(ci).toHaveCount(1);
      expect((await trend.getAttribute('d')).match(/M/g)).toHaveLength(2);
      expect((await ci.getAttribute('d')).match(/M/g)).toHaveLength(2);
      expect((await ci.getAttribute('d')).match(/Z/g)).toHaveLength(2);
      const [fit,interval]=await Promise.all([extent(trend),extent(ci)]);
      expect(Math.abs(fit.min-interval.min)).toBeLessThan(.05);
      expect(Math.abs(fit.max-interval.max)).toBeLessThan(.05);
    });
    expect(issues.critical).toEqual([]);
  });
}



for(const type of ['scatter','line']){
  test(type+' independently authored interval paint and palette ownership witness',async({page,browser,baseURL})=>{
    test.setTimeout(180000);
    const issues=registerIssueCollectors(page);
    const root=page.locator('#'+type+'Page:not([hidden])');
    const ready=(p=page)=>waitForComponentOwnerReady(p,type,{requireMountedRoot:true,requireIdle:true,timeout:30000});
    const panel=root.locator('[data-xy-regression-overlay-panel]');
    const picker=root.locator('.color-scheme-picker');
    const read=(p=page)=>p.evaluate(type=>{
      const t=Main.session.getActiveTab(),owner=Components[type].__testHooks.getSession(t.id);
      const payload=Components[type].getPayload({tabId:t.id});
      return {style:structuredClone(type==='line'?owner.state.styles.overlays:owner.state.styles.overlayStyles),
        saved:structuredClone(t.payload.config.overlayStyles),data:payload.data,
        scientific:structuredClone(type==='line'?payload.config.regression:payload.config.stats),
        palette:t.payload.config.colorScheme};
    },type);
    const scene=(p=page)=>p.locator('#'+type+'Page:not([hidden])').locator('path[data-band="confidence"],path[data-regression-interval-boundary]').evaluateAll(nodes=>
      nodes.map(n=>['d','fill','fill-opacity','stroke','stroke-width','stroke-opacity','stroke-dasharray',
        'data-band','data-regression-interval-boundary'].map(k=>n.getAttribute(k))));
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1440,height:900});
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    await openComponentFromWelcome(page,{type,pageId:type+'Page'},{first:true});
    await ready();
    const matrix=[['X','Y'],[1,2],[2,5],[3,7],[4,8],[5,11]].map((row,i)=>type==='scatter'?[i?'p'+i:'Label',...row]:row);
    await page.evaluate(matrix=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).loadData(matrix,{source:'e2e-interval-palette',recordUndo:true}),matrix);
    await ready();
    const statsTab=root.getByRole('tab',{name:'Statistics',exact:true});
    if(await statsTab.count())await statsTab.click();
    await root.locator('#'+type+'RegressionMode').selectOption('linear');
    await root.locator('#'+type+'ComputeStats').click();
    await expect(root.locator('#'+type+'StatsStatus')).toContainText('Statistics up to date.',{timeout:40000});
    await ready();
    await root.locator('#'+type+'RegressionOverlayButton').click();
    await root.locator(type==='scatter'?'#scatterShowLine':'#lineShowTrendLine').check();
    await root.locator(type==='scatter'?'#scatterShowCI':'#lineShowIntervals').check();
    await page.keyboard.press('Escape');
    await ready();
    await root.getByRole('tab',{name:'Format',exact:true}).click();
    await panel.getByLabel('Regression overlay scope',{exact:true}).selectOption('confidence');
    await panel.getByLabel('Interval boundary geometry',{exact:true}).selectOption('curves');
    const color=async(button,value)=>{
      await button.click();
      const dialog=page.getByRole('dialog',{name:'Color picker'});
      const hex=dialog.getByLabel('Enter a hex color',{exact:true});
      await hex.fill(value);await hex.press('Tab');
      await page.keyboard.press('Escape');await expect(dialog).toBeHidden();await ready();
    };
    await color(panel.getByRole('button',{name:'Interval fill color',exact:true}),'#225588');
    await color(panel.getByRole('button',{name:'Regression overlay style',exact:true}),'#aa3311');
    const authored=await read(),authoredScene=await scene();
    expect(authored.style).toEqual(authored.saved);
    expect(authored.style.confidence.color.toLowerCase()).toBe('#225588');
    expect(authored.style.confidence.boundaryColor.toLowerCase()).toBe('#aa3311');
    expect(authoredScene.some(row=>row[1]?.toLowerCase()==='#225588')).toBe(true);
    expect(authoredScene.some(row=>row[3]?.toLowerCase()==='#aa3311')).toBe(true);
    const appearance=root.locator('select[data-color-appearance-select="1"]');
    await appearance.selectOption('dark');await ready();
    const dark=await read();
    expect(dark.style).toEqual(authored.style);
    expect(dark.scientific).toEqual(authored.scientific);
    await appearance.selectOption('light');await ready();
    expect(await read()).toEqual(authored);
    expect(await scene()).toEqual(authoredScene);
    const displayed=await root.locator('select[data-color-scheme-select="1"]').inputValue();
    await picker.locator('[data-color-scheme-toggle="1"]').click();
    await picker.locator('[data-scheme-id="colorblind-8"]').click();
    const choice=picker.locator('[data-color-scheme-choice="1"]');
    const prompted=await choice.isVisible();
    if(prompted)await choice.locator('[data-color-scheme-choice-action="replace"]').click();
    await ready();
    const changed=await read(),changedScene=await scene();
    console.log('INTERVAL_PALETTE_WITNESS',JSON.stringify({type,displayed,prompted,before:authored.style.confidence,
      after:changed.style.confidence,sceneBefore:authoredScene.map(r=>[r[1],r[3]]),sceneAfter:changedScene.map(r=>[r[1],r[3]])}));
    expect(changed.style).toEqual(changed.saved);
    expect(changed.palette).toBe('colorblind-8');
    expect(changed.data).toEqual(authored.data);
    expect(changed.scientific).toEqual(authored.scientific);
    expect(changed.style.confidence.boundaryColor.toLowerCase()).toBe('#aa3311');
    expect(changedScene.some(row=>row[3]?.toLowerCase()==='#aa3311')).toBe(true);
    // Dataset palette selection does not own independently authored interval paint.
    expect(displayed).not.toBe('custom');
    expect(displayed).toBe(authored.palette);
    expect(prompted).toBe(false);
    expect(authored.style.confidence.colorIntent).toBe('explicit');
    expect(changed.style.confidence).toEqual(authored.style.confidence);
    expect(changedScene.some(row=>row[1]?.toLowerCase()==='#225588')).toBe(true);
    expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);await ready();
    expect(await read()).toEqual(authored);
    expect(await scene()).toEqual(authoredScene);
    expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);await ready();
    expect(await read()).toEqual(changed);
    expect(await scene()).toEqual(changedScene);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',snapshotKind:'document-snapshot',
      compression:'STORE',payloadMode:type==='scatter'?'full':'lite'});
    const cold=await browser.newContext({baseURL,viewport:{width:1440,height:900}});
    try{
      const p=await cold.newPage();
      await installLocalCdnOverrides(p);
      await p.goto('/index.html',{waitUntil:'domcontentloaded'});
      await openWorkspaceArchiveBuffer(p,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(p);
      await ready(p);
      expect(await read(p)).toEqual(changed);
      expect(await scene(p)).toEqual(changedScene);
    }finally{await cold.close();}
    expect(issues.critical).toEqual([]);
  });
}
