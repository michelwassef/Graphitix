'use strict';
const { clickWorkspaceTab } = require('../helpers/uiDriver');
const fs = require('node:fs');
const path = require('node:path');
const JSZip = require('jszip');
const { test, expect } = require('@playwright/test');
const { privateWitnessUnavailable, externalFixtureUnavailable } = require('../helpers/privateWitness');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { buildWorkspaceArchive, openWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const { waitForOwnerReady } = require('../../test-support/readiness');

// These tests exercise the normal mounted import, not the numerical engine in
// isolation. No Calculate button, forced draw, result injection or explicit
// computation is allowed. Native results are test-only independent oracles.
const skipReason = '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires native numerical witness';
const externalSkipReason = '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Requires native numerical reference directory';
const uid = ref => typeof ref === 'string' ? ref : ref.uid;
const finiteNear = (actual, expected, tolerance, label) => {
  expect(Number.isFinite(expected), label + ': missing native oracle').toBe(true);
  expect(Number.isFinite(actual), label + ': missing owner result').toBe(true);
  expect(Math.abs(actual - expected), label).toBeLessThanOrEqual(tolerance);
};

async function nativeProject(file, analysisClass) {
  const bytes = fs.readFileSync(file);
  const zip = await JSZip.loadAsync(bytes, {checkCRC32:true});
  const read = async name => JSON.parse(await zip.file(name).async('string'));
  const document = await read('document.json');
  const analyses = [];
  for (const ref of document.sheets.analyses) {
    const id = uid(ref);
    const sheet = await read('analyses/' + id + '/sheet.json');
    if (sheet.analysisClass !== analysisClass) continue;
    expect(sheet.isCalculated, id).toBe(true);
    analyses.push({id, sheet, sourceId:uid(sheet.inputSheets[0]),
      oracle:zip.file('analyses/' + id + '/results.json')
        ? (await read('analyses/' + id + '/results.json')).content : null});
  }
  expect(analyses.length).toBeGreaterThan(0);
  return {bytes, zip, read, analyses};
}
async function open(page, file) {
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/index.html', {waitUntil:'domcontentloaded'});
  await page.locator('#welcomeGraphFileInput').setInputFiles(file);
  await page.waitForFunction(()=>Main.session.workspaceState.tabs.some(t=>t.prismBinding),null,{timeout:90000});
  await page.waitForFunction(()=>!Main.session.workspaceState.prismImportOperation?.active,null,{timeout:120000});
  await waitForDocumentOpenComplete(page);
}
async function owners(page) {
  return page.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.prismBinding?.graphId)
    .map(t=>({id:t.id,type:t.type,graphId:t.prismBinding.graphId,
      sourceId:t.prismBinding.dataSheetId,tableId:t.prismBinding.tableId})));
}
async function activate(page, owner) {
  expect(owner).toBeTruthy();
  if (await page.evaluate(()=>Main.session.getActiveTab()?.id)!==owner.id)
    await clickWorkspaceTab(page, owner.id);
  await waitForOwnerReady(page,{type:owner.type,expectedTabId:owner.id,
    requireMountedRoot:true,requireIdle:true,requirePublished:true});
}
async function scatterStats(page,id) {
  return page.evaluate(id=>{
    const p=Components.scatter.getPayload({tabId:id});
    const s=p.config?.stats?.precomputedStats;
    return s?.groupedSeriesStats?.length===1?s.groupedSeriesStats[0].stats:s;
  },id);
}

test('calculated native OLS publishes numerical results for every Scatter graph on import',async({page})=>{
  const key='GRAPHITIX_PRISM_OLS_FIXTURE';
  test.skip(privateWitnessUnavailable(key),skipReason);
  test.setTimeout(180000);
  const file=process.env[key],native=await nativeProject(file,'SIMPLE_LINEAR_REGRESSION');
  await open(page,file);
  const tabs=(await owners(page)).filter(t=>t.type==='scatter');
  expect(tabs).toHaveLength(native.analyses.length);
  for(const a of native.analyses){
    const matches=tabs.filter(t=>t.sourceId===a.sourceId);
    expect(matches,a.id).toHaveLength(1);
    const owner=matches[0];
    const expected=Object.values(a.oracle.models)[0].value;
    await activate(page,owner);
    await expect.poll(async()=>Number.isFinite((await scatterStats(page,owner.id))?.regression?.summary?.slope),{timeout:30000}).toBe(true);
    const fit=(await scatterStats(page,owner.id)).regression;
    finiteNear(fit.summary.slope,expected.model.parameters.Slope.estimate,1e-8,'slope '+a.id);
    finiteNear(fit.summary.intercept,expected.model.parameters['Y-intercept'].estimate,1e-8,'intercept '+a.id);
    finiteNear(fit.metrics.r2,expected.model.goodnessOfFit.r2,1e-8,'R squared '+a.id);
    expect(fit.metrics.sampleSize).toBe(expected.dataSummary.pointsAnalyzed);
  }
  expect(fs.readFileSync(file)).toEqual(native.bytes);
});

// A fit's displayed support is not the axis domain or a change to the
// observations used for inference. Both native-derived marks use the
// exact same independent result-table X lattice in these two witnesses.
for(const type of ['line','scatter']){
  test('native '+type+' OLS fitted support follows the derived X lattice',async({page})=>{
    const key=type==='line'?'GRAPHITIX_PRISM_LINE_OLS_BAND_95_FIXTURE':'GRAPHITIX_PRISM_OLS_BAND_95_FIXTURE';
    test.skip(privateWitnessUnavailable(key),skipReason);
    test.setTimeout(120000);
    const file=process.env[key],native=await nativeProject(file,'SIMPLE_LINEAR_REGRESSION');
    expect(native.analyses).toHaveLength(1);
    const analysis=native.analyses[0];
    const ref=analysis.sheet.resultSheets.find(r=>r.title==='Line');
    expect(ref).toBeTruthy();
    const view=await native.read('analyses/'+analysis.id+'/result_sheets/'+uid(ref)+'.json');
    const table=(await native.read('data/sheets/'+uid(view.dataSheet)+'/sheet.json')).table;
    expect(table.dataFormat).toBe('y_plus_minus');
    const rows=(await native.zip.file('data/tables/'+table.uid+'/data.csv').async('string')).trim().split(/\r?\n/);
    const x=await native.read('data/sets/'+uid(table.xDataSet)+'.json');
    expect(x.format).toBe('series');
    expect(x.replicates).toHaveLength(1);
    const lattice=x.replicates[0];
    expect(rows).toHaveLength(101);
    expect([lattice.startValue,lattice.startValue+(rows.length-1)*lattice.interval]).toEqual([1,3]);
    await open(page,file);
    const matches=(await owners(page)).filter(t=>t.type===type&&t.sourceId===analysis.sourceId);
    expect(matches).toHaveLength(1);
    const owner=matches[0];await activate(page,owner);
    const root=page.locator('#'+type+'Page:not([hidden])');
    const trend=type==='line'?'path[data-line-overlay^="trend::"]':'path[data-scatter-overlay="trend"]';
    const band=type==='line'?'path[data-line-overlay^="confidence::"]':'path[data-scatter-overlay="confidence"]';
    await expect(root.locator(trend)).toHaveCount(1,{timeout:35000});
    const intervalPaths = root.locator(band);
    await expect(intervalPaths).toHaveCount(2, { timeout: 35000 });
    const ribbon = root.locator(band + ':not([data-regression-interval-boundary])');
    const boundary = root.locator(band + '[data-regression-interval-boundary="1"]');
    await expect(ribbon).toHaveCount(1);
    await expect(boundary).toHaveCount(1);
    await expect(ribbon).toHaveAttribute('fill', 'none');
    await expect(ribbon).toHaveAttribute('stroke', 'none');
    await expect(boundary).toHaveAttribute('fill', 'none');
    await expect(boundary).toHaveAttribute('stroke', '#000000');
    const boundaryPath = await boundary.getAttribute('d');
    expect(boundaryPath.match(/M/g)).toHaveLength(2);
    expect(boundaryPath).not.toMatch(/[zZ]/);
    const measure = locator => locator.evaluate(node => {
      const box = node.getBBox();
      return { min: box.x, max: box.x + box.width };
    });
    const support=await page.evaluate(({type,id})=>Components[type].getPayload({tabId:id}).config.overlayStyles.displaySupport,{type,id:owner.id});
    expect(support).toEqual({mode:'fitted'});
    const [curve, interval, ribbonExtent] = await Promise.all([
      measure(root.locator(trend)), measure(boundary), measure(ribbon)
    ]);
    expect(interval.max - interval.min).toBeGreaterThan(0);
    finiteNear(ribbonExtent.min, interval.min, .01, 'ribbon support minimum');
    finiteNear(ribbonExtent.max, interval.max, .01, 'ribbon support maximum');
    // Compare the actual marks in the same SVG coordinate system. The
    // confidence band is independently checked numerically in the existing
    // reciprocal native tests; no fixed pixel coordinate or axis size.
    finiteNear(curve.min,interval.min,.01,'fitted support minimum');
    finiteNear(curve.max,interval.max,.01,'fitted support maximum');
    expect(fs.readFileSync(file)).toEqual(native.bytes);
  });
}

for(const [type,fixture,color,points,boundaryColor='#000000',boundaryWidth=1.9168] of [
  ['scatter','native-fit-source-color-probes/source-connection-resaved.prism','#ff0000',2],
  ['line','native-band-paint-probes/connection-resaved.prism','#000000',2],
  ['line','native-fit-stroke-probes/line-width-resaved.prism','#000000',4],
  ['line','native-band-paint-probes/error-resaved.prism','#000000',2,'#ff0000'],
  ['line','native-fit-stroke-probes/error-width-resaved.prism','#000000',2,'#000000',4.7896]
]){
  test('native '+type+' OLS trend paint '+fixture,async({page,browser})=>{
    const key = 'GRAPHITIX_OLS_PAINT_PROBE_ROOT';
    test.skip(externalFixtureUnavailable(key), externalSkipReason);
    const dir = process.env[key];
    if (!fs.statSync(dir).isDirectory()) {
      throw new Error('Native paint probe root must be a readable directory: ' + dir);
    }
    test.setTimeout(180000);
    const file = path.resolve(dir, fixture);
    if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
      throw new Error('Missing required native paint probe file: ' + file);
    }
    fs.accessSync(file, fs.constants.R_OK);
    const original = fs.readFileSync(file);
    await open(page,file);
    const tabs=(await owners(page)).filter(t=>t.type===type);
    expect(tabs).toHaveLength(1);
    const owner=tabs[0];await activate(page,owner);
    const read=async(p,id)=>{
      const selector=type==='line'?'path[data-line-overlay^="trend::"]':'path[data-scatter-overlay="trend"]';
      const root=p.locator('#'+type+'Page:not([hidden])');
      await expect(root.locator(selector)).toHaveCount(1,{timeout:35000});
      const styles=await p.evaluate(({type,id})=>Components[type].getPayload({tabId:id}).config.overlayStyles,{type,id});
      const style=styles.trend;
      const stroke=await root.locator(selector).evaluate(node=>({color:node.getAttribute('stroke'),width:Number(node.getAttribute('stroke-width'))}));
      expect(style.color.toLowerCase()).toBe(color);
      expect(style.colorIntent).toBe('explicit');
      finiteNear(style.thickness,points===2?2.8744:4.7896,1e-8,'native trend thickness');
      expect(stroke.color.toLowerCase()).toBe(color);
      finiteNear(stroke.width,style.thickness,1e-8,'rendered trend thickness');
      expect(style.pattern).toBe('solid');
      await expect(root.locator(selector)).not.toHaveAttribute('stroke-dasharray',/\S/);
      expect(styles.confidence).toMatchObject({boundaryMode:'curves',boundaryColor,
        boundaryTransparency:0,boundaryVisible:true,fillVisible:false,pattern:'dotted'});
      finiteNear(styles.confidence.thickness,boundaryWidth,1e-8,'native confidence width');
      const bandSelector=type==='line'?'path[data-line-overlay^="confidence::"]':'path[data-scatter-overlay="confidence"]';
      const boundary=root.locator(bandSelector+'[data-regression-interval-boundary="1"]');
      const ribbon=root.locator(bandSelector+':not([data-regression-interval-boundary])');
      await expect(boundary).toHaveCount(1);await expect(ribbon).toHaveCount(1);
      await expect(ribbon).toHaveAttribute('fill','none');
      await expect(ribbon).toHaveAttribute('stroke','none');
      const ink=await boundary.evaluate(n=>Object.fromEntries(['d','stroke','stroke-width','stroke-opacity','stroke-dasharray','fill'].map(k=>[k,n.getAttribute(k)])));
      expect(ink.stroke.toLowerCase()).toBe(boundaryColor);
      expect(ink.fill).toBe('none');expect(ink['stroke-opacity']).toBe('1');
      expect(ink['stroke-dasharray']).toMatch(/\S/);
      expect(ink.d.match(/M/g)).toHaveLength(2);expect(ink.d).not.toMatch(/Z/i);
      finiteNear(Number(ink['stroke-width']),boundaryWidth,1e-8,'rendered boundary width');
      return {style,stroke,confidence:styles.confidence,ink};
    };
    const before=await read(page,owner.id);
    for(const payloadMode of ['full','lite','adaptive']){
      const archive=await buildWorkspaceArchive(page,{scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE',payloadMode});
      const context=await browser.newContext({viewport:{width:1920,height:1080}});
      try{
        const p=await context.newPage();await installLocalCdnOverrides(p);await p.goto(page.url(),{waitUntil:'domcontentloaded'});
        await openWorkspaceArchiveBuffer(p,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
        await waitForDocumentOpenComplete(p);
        const restored=(await owners(p)).find(t=>t.graphId===owner.graphId);await activate(p,restored);
        expect(await read(p,restored.id)).toEqual(before);
      }finally{await context.close();}
    }
    expect(fs.readFileSync(file)).toEqual(original);
  });
}

async function qualifyOlsBandCopy(page,root,{file,native,target,analysis,level,targetLevel,component,out,sourceTableId}){
  const parameterName='analyses/'+analysis.id+'/parameters.json';
  expect(native.zip.file('analyses/'+analysis.id+'/parameters.dt')).toBeNull();
  expect(analysis.sheet.resultSheets).toHaveLength(2);
  const guards=await page.evaluate(({origin,target,component,sourceEdit})=>{
    const t=Main.session.getActiveTab(),payload=Components[component].getPayload({tabId:t.id});
    const proof=t.prismBinding.savebackProof,codec=Shared.prismAnalyses;
    const path='/payload/config/regression/curveConfidenceLevel';
    const changedPaths=component==='scatter'?[path,'/payload/config/regression/fitSpec/curveConfidenceLevel',
      '/payload/config/stats/fitSpec/curveConfidenceLevel']:[path];
    const comparison={changedPaths,localPaths:[]};
    const verify=p=>Shared.prismDocument.verifyXYCurveConfidenceRecipeTransition(proof,p,origin,comparison);
    const bridge=codec.parameterOnlyBridge(payload.config.prismAnalysisBridges[0]);
    const options={component,rows:payload.data,sourceBinding:t.prismBinding,exclusions:payload.exclusions};
    const report=p=>codec.verifyNativeOlsCurveConfidenceReport(bridge,options,target,p);
    const mismatch=structuredClone(payload);
    if(component==='scatter') mismatch.config.stats.fitSpec.curveConfidenceLevel=origin;
    else mismatch.config.regression.curveConfidenceLevel=origin;
    const forged=structuredClone(payload);
    const fit=component==='scatter'?forged.config.stats.precomputedStats.regression:forged.config.regression.seriesSummaries[0].summary;
    fit.intervals.summary.ciMax+=1;
    if(sourceEdit){
      return {numerical:report(payload),mismatch:!codec.verifyNativeOlsCurveConfidenceReport(
        bridge,options,origin===90?95:90,payload),forged:!report(forged)};
    }
    return {control:!!verify(payload),numerical:report(payload),mismatch:verify(mismatch)===null,
      forged:!report(forged),unrelated:Shared.prismDocument.verifyXYCurveConfidenceRecipeTransition(
        proof,payload,origin,{...comparison,changedPaths:[...changedPaths,'/payload/data']})===null};
  },{origin:level,target:targetLevel,component,sourceEdit:!!sourceTableId});
  expect(guards).toEqual(sourceTableId?{numerical:true,mismatch:true,forged:true}:
    {control:true,numerical:true,mismatch:true,forged:true,unrelated:true});
  await installPrismCopyProbe(page,'olsBandCopy',native.bytes.toString('base64'),path.basename(file));
  await page.evaluate(()=>{
    const api=Main.prismDocuments,original=api.preflightSaveToPrism;
    api.preflightSaveToPrism=async function(...args){
      api.preflightSaveToPrism=original;
      const p=await original.apply(this,args),v=p.prepared?.preflight;
      window.__bandPreflight={status:p.status,result:p.result,invalidated:v?.plan.invalidatedAnalyses,
        patches:v?.patches?.map(x=>({kind:x.kind,name:x.name})),hash:v?.candidateHash};
      return p;
    };
  });
  await root.getByRole('tab',{name:'General',exact:true}).click();
  await root.getByRole('button',{name:'Save changes',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Save changes',exact:true});
  await expect(dialog).toBeVisible({timeout:60000});
  await expect.poll(()=>page.evaluate(()=>window.__bandPreflight?.status),{timeout:60000}).toBeTruthy();
  const receipt=await page.evaluate(()=>window.__bandPreflight);
  expect(receipt.status,JSON.stringify(receipt)).toBe('ready');
  expect(receipt.invalidated).toEqual([analysis.id]);
  const removed=['analyses/'+analysis.id+'/results.json'];
  for(const ref of analysis.sheet.resultSheets){
    const view=await native.read('analyses/'+analysis.id+'/result_sheets/'+uid(ref)+'.json');
    const table=(await native.read('data/sheets/'+uid(view.dataSheet)+'/sheet.json')).table;
    for(const suffix of ['data.csv','data.dt','content.json']) removed.push('data/tables/'+table.uid+'/'+suffix);
  }
  const changedMember=sourceTableId?'data/tables/'+sourceTableId+'/data.csv':parameterName;
  // Independent desktop open/resave proves that the source data.dt is
  // retained without overriding the edited CSV (unlike owned result caches).
  expect(receipt.patches.map(x=>x.name).sort()).toEqual([...removed,changedMember].sort());
  await expect(dialog.getByRole('button',{name:'Export Prism copy',exact:true})).toBeEnabled();
  const bytes=await exportPrismCopy(page,'olsBandCopy'),candidate=await JSZip.loadAsync(bytes,{checkCRC32:true});
  const members=z=>Object.keys(z.files).filter(n=>!z.files[n].dir).sort();
  expect(members(candidate)).toEqual(members(native.zip).filter(n=>!removed.includes(n)));
  if(sourceTableId){
    const rows=async zip=>(await zip.file(changedMember).async('string')).replace(/^\uFEFF/,'').trim().split(/\r?\n/).map(row=>row.split(',').map(Number));
    expect(await rows(candidate)).toEqual(await rows(target.zip));
  }else expect(JSON.parse(await candidate.file(parameterName).async('string'))).toEqual(await target.read(parameterName));
  for(const n of members(candidate).filter(n=>n!==changedMember))
    expect((await candidate.file(n).async('nodebuffer')).equals(await native.zip.file(n).async('nodebuffer')),n).toBe(true);
  const stem=sourceTableId?level+'-mounted':level+'-'+targetLevel;
  fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,stem+'.prism'),bytes);
  fs.writeFileSync(path.join(out,stem+'-receipt.json'),JSON.stringify({guards,receipt},null,2));
  return receipt;
}

for(const level of [90,95]) for(const sourceEdit of [false,true]){
  test('connected native Line OLS '+level+' percent '+(sourceEdit?'source edit':'band preserves ordinary owner and numerical inference'),async({page,browser},info)=>{
    const key='GRAPHITIX_PRISM_LINE_OLS_BAND_'+level+'_FIXTURE',targetLevel=sourceEdit?level:level===90?95:90;
    const targetKey='GRAPHITIX_PRISM_LINE_OLS_BAND_'+targetLevel+'_FIXTURE';
    const sourceOutput='GRAPHITIX_PRISM_LINE_OLS_SOURCE_OUTPUT';
    const reference=level===90?'90-y-reference.prism':'native-reference.prism';
    test.skip(privateWitnessUnavailable(key),skipReason);
    if(sourceEdit){
      test.skip(externalFixtureUnavailable(sourceOutput,process.env[sourceOutput]&&path.join(process.env[sourceOutput],reference)),externalSkipReason);
    }else{
      test.skip(privateWitnessUnavailable(targetKey),skipReason);
    }
    test.setTimeout(240000);
    const file=process.env[key],native=await nativeProject(file,'SIMPLE_LINEAR_REGRESSION');
    const target=await nativeProject(sourceEdit?path.join(process.env[sourceOutput],reference):process.env[targetKey],'SIMPLE_LINEAR_REGRESSION');
    expect(native.analyses).toHaveLength(1);expect(target.analyses).toHaveLength(1);
    const a=native.analyses[0],expected=Object.values(a.oracle.models)[0].value;
    expect(target.analyses[0].id).toBe(a.id);
    const bandRows=async project=>{
      const analysis=project.analyses[0],params=await project.read('analyses/'+analysis.id+'/parameters.json');
      const ref=analysis.sheet.resultSheets.find(r=>r.title==='Line');
      const view=await project.read('analyses/'+analysis.id+'/result_sheets/'+uid(ref)+'.json');
      const table=(await project.read('data/sheets/'+uid(view.dataSheet)+'/sheet.json')).table;
      expect(table.dataFormat).toBe('y_plus_minus');
      const rows=(await project.zip.file('data/tables/'+table.uid+'/data.csv').async('string')).replace(/^\uFEFF/,'').trim().split(/\r?\n/).map(row=>row.split(',').map(Number));
      expect(rows).toHaveLength(101);expect(rows.every(row=>row.length===3&&row.every(Number.isFinite))).toBe(true);
      return {level:params.content.graph.regressionLineBands.level,rows};
    };
    const bands=await bandRows(native),nextBands=await bandRows(target);
    expect(bands.level).toBe(level);expect(nextBands.level).toBe(targetLevel);
    await open(page,file);
    const tabs=await owners(page);
    expect(tabs).toHaveLength(1);expect(tabs[0].type).toBe('line');
    const owner=tabs[0];expect(owner.sourceId).toBe(a.sourceId);
    expect(owner.graphId).toBe('A1ECF6E5-64DF-4C08-9E54-086F098C15F1');
    await activate(page,owner);
    const read=(p,id)=>p.evaluate(id=>{
      const t=Main.session.workspaceState.tabs.find(t=>t.id===id),payload=Components.line.getPayload({tabId:id}),c=payload.config;
      const source=Main.session.linkedDatasetStore.get(t.datasetId);
      const projection=Shared.linkedDatasets.projectData(source.cells,t.dataBindings[0].projection);
      const manager=Shared.hot.getAttachedDataViewsManager(Shared.hot.getOwnedTable(t));
      const raw=manager.getView('raw').data,graph=manager.serialize({includeData:true});
      const views=graph.views.map(({createdAt,...view})=>view);
      const cache=Components.line.__testHooks.getSession(id)?.cache?.xyFit?.stats();
      return {binding:t.prismBinding,data:payload.data,projection,raw,committed:t.payload.data,exclusions:payload.exclusions,
        views,activeViewId:graph.activeViewId,cache,
        regression:c.regression,fit:c.regression?.seriesSummaries?.[0]?.summary,
        presentation:c.prismDatasetPresentation,overlayStyles:c.overlayStyles};
    },id);
    const geometry=p=>p.evaluate(()=>{
      const svg=document.querySelector('#linePage:not([hidden]) #lineSvg');
      const paths=selector=>[...svg.querySelectorAll(selector)].map(n=>['d','fill','stroke','stroke-width','stroke-dasharray','fill-opacity'].map(k=>n.getAttribute(k)));
      return {viewBox:svg.getAttribute('viewBox'),plot:[svg.dataset.cartesianPlotX,svg.dataset.cartesianPlotY,svg.dataset.cartesianPlotWidth,svg.dataset.cartesianPlotHeight],
        observed:paths('path[data-line-style-role="line"]'),markers:[...svg.querySelectorAll('g[data-line-style-role="markers"]')].map(n=>n.children.length),
        fit:paths('path[data-line-overlay^="trend::"]'),band:paths('path[data-line-overlay^="confidence::"]')};
    });
    const check=(state,reference,oracle=expected)=>{
      expect(state.data).toEqual(state.projection);
      expect(state.raw).toEqual(state.projection);
      expect(state.committed).toEqual(state.projection);
      expect(state.fit?.xyFitIdentity?.sourceIdentity).toBeTruthy();
      expect(state.regression.observationUnit).toBe('individual');
      expect(state.regression.curveConfidenceLevel).toBe(reference.level);
      expect(state.regression.seriesSummaries).toHaveLength(1);
      const fit=state.fit;expect(fit.metrics.sampleSize).toBe(oracle.dataSummary.pointsAnalyzed);
      finiteNear(fit.metrics.r2,oracle.model.goodnessOfFit.r2,1e-8,'R squared');
      for(const [name,value] of Object.entries(oracle.model.parameters).filter(([name])=>name!=='X-intercept')){
        const term=fit.coefficientStats.find(stat=>name==='Slope'?/slope/i.test(stat.term):/intercept/i.test(stat.term)&&!/^x[- ]/i.test(stat.term));
        expect(term,name).toBeTruthy();
        finiteNear(term.estimate,value.estimate,1e-8,name+' estimate');
        finiteNear(term.ciLow,value.ci.lower,1e-5,name+' lower');
        finiteNear(term.ciHigh,value.ci.upper,1e-5,name+' upper');
      }
      finiteNear(fit.intervals.alpha,1-reference.level/100,1e-12,'curve alpha');
      finiteNear(fit.intervals.summary.ciMin,Math.min(...reference.rows.map(([y,plus,minus])=>y-minus)),1e-5,'native curve lower extent');
      finiteNear(fit.intervals.summary.ciMax,Math.max(...reference.rows.map(([y,plus])=>y+plus)),1e-5,'native curve upper extent');
    };
    await expect.poll(async()=>!!(await read(page,owner.id)).fit?.coefficientStats?.length,{timeout:35000}).toBe(true);
    const before=await read(page,owner.id);check(before,bands);
    const beforeScene=await geometry(page);
    expect(beforeScene.observed).toHaveLength(1);expect(beforeScene.markers).toEqual([6]);
    expect(beforeScene.fit).toHaveLength(1);expect(beforeScene.band).toHaveLength(2);
    expect(beforeScene.band.map(p=>p[1])).toEqual(['none','none']);
    finiteNear(Number(beforeScene.fit[0][3]),before.overlayStyles.trend.thickness,1e-8,'authored fit stroke');
    finiteNear(Number(beforeScene.plot[2]),288,1.5,'x axis');
    finiteNear(Number(beforeScene.plot[3]),192,1.5,'y axis');
    const captureScene=async(p,name,scene)=>{
      const svg=p.locator('#linePage:not([hidden]) #lineSvg');
      await svg.screenshot({path:info.outputPath(name+'.png'),animations:'disabled'});
      fs.writeFileSync(info.outputPath(name+'.json'),JSON.stringify(scene));
    };
    await captureScene(page,'native-line-'+level+'-initial',beforeScene);
    const root=page.locator('#linePage:not([hidden])');
    const nextOracle=Object.values(target.analyses[0].oracle.models)[0].value;
    const statsTab=root.getByRole('tab',{name:'Statistics',exact:true});
    const compute=async()=>{
      if(await statsTab.count()) await statsTab.click({timeout:15000});
      await expect(root.locator('#lineComputeStats')).toBeEnabled({timeout:20000});
      await root.locator('#lineComputeStats').click();
      await expect(root.locator('#lineStatsStatus')).toContainText('Statistics up to date.',{timeout:35000});
      await activate(page,owner);
    };
    if(sourceEdit){
      const row=level===95?1:2,value=level===95?25:37;
      const editCell=async(row,column,value)=>{
        const bodyRow=await page.evaluate(row=>row-Number(Shared.hot.getOwnedTable(Main.session.getActiveTab()).getSettings().fixedRowsTop||0),row);
        const cell=root.locator('#lineHot .ag-row[row-index="'+bodyRow+'"] .ag-cell[col-id="c'+column+'"]');
        await cell.dblclick({timeout:15000});await expect(cell).toHaveClass(/ag-cell-inline-editing/);
        const editor=cell.locator('input');await editor.fill(String(value));await editor.press('Enter');
        await expect.poll(()=>page.evaluate(([r,c])=>Number(Main.session.getActiveTab().payload.data[r][c]),[row,column])).toBe(value);
        await activate(page,owner);
      };
      expect(Number(before.data[row][1])).toBe(level===95?23:35);
      await editCell(row,1,value);await compute();
      check(await read(page,owner.id),nextBands,nextOracle);
      await editCell(row,0,Number(before.data[row][0])+0.1);await compute();
      const refused=await page.evaluate(async()=>{
        const t=Main.session.getActiveTab(),d=Main.session.workspaceState.sourceDocuments[0];
        const result=await Main.prismDocuments.preflightSaveToPrism(Main.tabs.getSessionActionsContext(),
          {initiatingTabId:t.id,sourceId:d.sourceId,sourceGeneration:d.sourceGeneration});
        return {status:result.status,patches:result.prepared?.preflight.patches};
      });
      expect(refused.status).not.toBe('ready');expect(refused.patches??[]).toEqual([]);
      expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),owner.id)).toBe(true);
      await activate(page,owner);await compute();
      expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),owner.id)).toBe(true);
      await activate(page,owner);await compute();
      check(await read(page,owner.id),bands);expect((await read(page,owner.id)).data).toEqual(before.data);
      expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),owner.id)).toBe(true);
      await activate(page,owner);await compute();
    }else{
      if(await statsTab.count()) await statsTab.click({timeout:15000});
      const input=root.locator('#lineCurveConfidenceLevel');
      await expect(input).toBeVisible({timeout:15000});
      await expect(input).toHaveValue(String(level));
      await input.fill(String(targetLevel));await input.press('Tab');
      await compute();
    }
    const edited=await read(page,owner.id);check(edited,nextBands,nextOracle);
    expect(edited.binding).toEqual(before.binding);
    const expectedData=structuredClone(before.data);
    if(sourceEdit) expectedData[level===95?1:2][1]=String(level===95?25:37);
    expect(edited.data).toEqual(expectedData);
    expect(edited.exclusions).toEqual(before.exclusions);
    const scene=await geometry(page);
    expect(scene.markers).toEqual(beforeScene.markers);expect(scene.band).not.toEqual(beforeScene.band);
    if(sourceEdit){
      expect(edited.fit.coefficientStats).not.toEqual(before.fit.coefficientStats);
      expect(scene.fit).not.toEqual(beforeScene.fit);
    }else{
      expect(edited.fit.coefficientStats).toEqual(before.fit.coefficientStats);
      expect(scene.observed).toEqual(beforeScene.observed);expect(scene.fit).toEqual(beforeScene.fit);
    }
    await captureScene(page,'native-line-'+level+'-edited',scene);
    const out=process.env[sourceEdit?sourceOutput:'GRAPHITIX_PRISM_LINE_OLS_BAND_COPY_OUTPUT'];
    const receipt=out?await qualifyOlsBandCopy(page,root,{file,native,target,analysis:a,level,targetLevel,component:'line',out,
      sourceTableId:sourceEdit?owner.tableId:undefined}):null;
    for(const payloadMode of ['full','lite','adaptive']){
      const archive=await buildWorkspaceArchive(page,{scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE',payloadMode});
      const cold=await browser.newContext({viewport:{width:1920,height:1080}});
      try{
        const p=await cold.newPage();await installLocalCdnOverrides(p);await p.goto(page.url(),{waitUntil:'domcontentloaded'});
        await openWorkspaceArchiveBuffer(p,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'line'});
        await waitForDocumentOpenComplete(p);
        const restored=(await owners(p)).find(t=>t.graphId===owner.graphId);await activate(p,restored);
        const after=await read(p,restored.id);check(after,nextBands,nextOracle);
        expect(after.binding,payloadMode).toEqual(edited.binding);
        expect(after.data,payloadMode).toEqual(edited.data);expect(after.exclusions).toEqual(edited.exclusions);
        expect(after.regression,payloadMode).toEqual(edited.regression);expect(after.presentation).toEqual(edited.presentation);
        expect(after.views,payloadMode).toEqual(edited.views);expect(after.activeViewId).toBe(edited.activeViewId);
        expect(after.overlayStyles).toEqual(edited.overlayStyles);expect(await geometry(p)).toEqual(scene);
        // Keep the cache regression failing, but exercise every archive mode.
        expect.soft(after.cache===undefined||after.cache.misses===0,payloadMode+' saved fit reuse').toBe(true);
        if(receipt){
          const replay=await p.evaluate(async()=>{
            const t=Main.session.getActiveTab(),d=Main.session.workspaceState.sourceDocuments[0];
            const result=await Main.prismDocuments.preflightSaveToPrism(Main.tabs.getSessionActionsContext(),
              {initiatingTabId:t.id,sourceId:d.sourceId,sourceGeneration:d.sourceGeneration});
            return {status:result.status,result:result.result,hash:result.prepared?.preflight.candidateHash};
          });
          expect(replay.status,JSON.stringify(replay.result)).toBe('ready');
          expect(replay.hash).toBe(receipt.hash);
        }
      }finally{await cold.close();}
    }
    const reimportRoot=process.env[sourceEdit?'GRAPHITIX_PRISM_LINE_OLS_SOURCE_REIMPORT_ROOT':'GRAPHITIX_PRISM_LINE_OLS_BAND_REIMPORT_ROOT'];
    if(reimportRoot){
      const saved=path.join(reimportRoot,sourceEdit?`${level}-mounted-resaved.prism`:`${level}-${targetLevel}-resaved.prism`);
      const regenerated=await nativeProject(saved,'SIMPLE_LINEAR_REGRESSION');
      expect(regenerated.analyses[0].id).toBe(a.id);
      expect(await bandRows(regenerated)).toEqual(nextBands);
      const cold=await browser.newContext({viewport:{width:1920,height:1080}});
      try{
        const p=await cold.newPage();await installLocalCdnOverrides(p);await p.goto(page.url(),{waitUntil:'domcontentloaded'});
        await open(p,saved);
        const reopened=(await owners(p)).find(t=>t.graphId===owner.graphId);
        expect(reopened).toBeTruthy();expect(reopened.sourceId).toBe(owner.sourceId);
        await activate(p,reopened);
        await expect.poll(async()=>!!(await read(p,reopened.id)).fit?.coefficientStats?.length,{timeout:35000}).toBe(true);
        const after=await read(p,reopened.id);check(after,nextBands,nextOracle);
        expect(after.data).toEqual(edited.data);expect(after.exclusions).toEqual(edited.exclusions);
        expect(after.fit.coefficientStats).toEqual(edited.fit.coefficientStats);
        expect(after.presentation).toEqual(edited.presentation);
        expect(await geometry(p)).toEqual(scene);
        await captureScene(p,'native-line-'+level+'-desktop-reimport',await geometry(p));
      }finally{await cold.close();}
    }
    expect(fs.readFileSync(file)).toEqual(native.bytes);
  });
}

for(const level of [90,95]){
  test('native OLS '+level+' percent curve band preserves native coefficient inference',async({page,browser})=>{
    const key='GRAPHITIX_PRISM_OLS_BAND_'+level+'_FIXTURE';
    test.skip(privateWitnessUnavailable(key),skipReason);
    test.setTimeout(240000);
    const file=process.env[key],native=await nativeProject(file,'SIMPLE_LINEAR_REGRESSION');
    expect(native.analyses).toHaveLength(1);
    const a=native.analyses[0],expected=Object.values(a.oracle.models)[0].value;
    const params=await native.read('analyses/'+a.id+'/parameters.json');
    expect(params.content.graph.regressionLineBands).toEqual({type:'CONFIDENCE',level});
    const resultRef=a.sheet.resultSheets.find(ref=>ref.title==='Line');
    expect(resultRef).toBeTruthy();
    const view=await native.read('analyses/'+a.id+'/result_sheets/'+uid(resultRef)+'.json');
    const table=(await native.read('data/sheets/'+uid(view.dataSheet)+'/sheet.json')).table;
    expect(table.dataFormat).toBe('y_plus_minus');
    const rows=(await native.zip.file('data/tables/'+table.uid+'/data.csv').async('string'))
      .replace(/^\uFEFF/,'').trim().split(/\r?\n/).map(row=>row.split(',').map(Number));
    expect(rows).toHaveLength(101);
    expect(rows.every(row=>row.length===3&&row.every(Number.isFinite))).toBe(true);
    await open(page,file);
    const matches=(await owners(page)).filter(t=>t.type==='scatter'&&t.sourceId===a.sourceId);
    expect(matches).toHaveLength(1);
    const owner=matches[0];await activate(page,owner);
    await expect.poll(async()=>Number.isFinite((await scatterStats(page,owner.id))?.regression?.summary?.slope),{timeout:30000}).toBe(true);
    const fit=(await scatterStats(page,owner.id)).regression;
    const preference=await page.evaluate(id=>Components.scatter.getPayload({tabId:id}).config.regression.curveConfidenceLevel,owner.id);
    expect(preference).toBe(level);
    finiteNear(fit.fitSpec.alpha,.05,1e-12,'coefficient alpha');
    finiteNear(fit.intervals.alpha,1-level/100,1e-12,'curve alpha');
    for(const [name,value] of Object.entries(expected.model.parameters).filter(([name])=>name!=='X-intercept')){
      const term=fit.coefficientStats.find(stat=>name==='Slope'?/slope/i.test(stat.term):/intercept/i.test(stat.term)&&!/^x[- ]/i.test(stat.term));
      expect(term,name).toBeTruthy();
      finiteNear(term.estimate,value.estimate,1e-8,name+' estimate');
      finiteNear(term.ciLow,value.ci.lower,1e-5,name+' lower');
      finiteNear(term.ciHigh,value.ci.upper,1e-5,name+' upper');
    }
    finiteNear(fit.intervals.summary.ciMin,Math.min(...rows.map(([y,plus,minus])=>y-minus)),1e-5,'native curve lower extent');
    finiteNear(fit.intervals.summary.ciMax,Math.max(...rows.map(([y,plus])=>y+plus)),1e-5,'native curve upper extent');
    expect(fit.metrics.sampleSize).toBe(expected.dataSummary.pointsAnalyzed);
    // Exercise the same mounted control as on an ordinary Scatter graph.
    // The target witness is an independent Prism recalculation, not an
    // input to the Graphitix numerical engine.
    const targetLevel=level===90?95:90;
    const targetKey='GRAPHITIX_PRISM_OLS_BAND_'+targetLevel+'_FIXTURE';
    if(!privateWitnessUnavailable(targetKey)){
      const target=await nativeProject(process.env[targetKey],'SIMPLE_LINEAR_REGRESSION');
      const targetAnalysis=target.analyses[0];
      expect(targetAnalysis.id).toBe(a.id);
      const targetRef=targetAnalysis.sheet.resultSheets.find(ref=>ref.title==='Line');
      const targetView=await target.read('analyses/'+a.id+'/result_sheets/'+uid(targetRef)+'.json');
      const targetTable=(await target.read('data/sheets/'+uid(targetView.dataSheet)+'/sheet.json')).table;
      const targetRows=(await target.zip.file('data/tables/'+targetTable.uid+'/data.csv').async('string'))
        .replace(/^\uFEFF/,'').trim().split(/\r?\n/).map(row=>row.split(',').map(Number));
      const snapshot=()=>page.evaluate(id=>{
        const tab=Main.session.workspaceState.tabs.find(t=>t.id===id);
        const payload=Components.scatter.getPayload({tabId:id});
        return {binding:tab.prismBinding,data:payload.data,exclusions:payload.exclusions,
          config:payload.config.regression};
      },owner.id);
      const before=await snapshot();
      const root=page.locator('#scatterPage:not([hidden])');
      const statsTab=root.getByRole('tab',{name:'Statistics',exact:true});
      if(await statsTab.count())await statsTab.click();
      const input=root.locator('#scatterCurveConfidenceLevel');
      await expect(input).toHaveValue(String(level));
      await input.fill(String(targetLevel));await input.press('Tab');
      const calculate=root.locator('#scatterComputeStats');
      await expect(calculate).toBeEnabled({timeout:20000});
      await calculate.click();
      await expect(root.locator('#scatterStatsStatus')).toContainText('Statistics up to date.',{timeout:35000});
      const after=await snapshot(),edited=(await scatterStats(page,owner.id)).regression;
      expect(after.config.curveConfidenceLevel).toBe(targetLevel);
      expect(after.binding).toEqual(before.binding);
      expect(after.data).toEqual(before.data);
      expect(after.exclusions).toEqual(before.exclusions);
      expect(edited.coefficientStats).toEqual(fit.coefficientStats);
      finiteNear(edited.intervals.alpha,1-targetLevel/100,1e-12,'edited curve alpha');
      finiteNear(edited.intervals.summary.ciMin,Math.min(...targetRows.map(([y,plus,minus])=>y-minus)),1e-5,'edited curve lower extent');
      finiteNear(edited.intervals.summary.ciMax,Math.max(...targetRows.map(([y,plus])=>y+plus)),1e-5,'edited curve upper extent');
      const out=process.env.GRAPHITIX_PRISM_OLS_BAND_COPY_OUTPUT;
      if(out){
        const receipt=await qualifyOlsBandCopy(page,root,{file,native,target,analysis:a,level,targetLevel,component:'scatter',out});
        const saved=await snapshot();
        const savedFit=(await scatterStats(page,owner.id)).regression;
        for(const payloadMode of ['full','lite','adaptive']){
          const archive=await buildWorkspaceArchive(page,{scope:'workspace',snapshotKind:'document-snapshot',
            compression:'STORE',payloadMode});
          const cold=await browser.newContext({viewport:{width:1920,height:1080}});
          try{
            const reopened=await cold.newPage();
            await installLocalCdnOverrides(reopened);
            await reopened.goto(page.url(),{waitUntil:'domcontentloaded'});
            await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'scatter'});
            await waitForDocumentOpenComplete(reopened);
            const restored=(await owners(reopened)).find(item=>item.graphId===owner.graphId);
            expect(restored).toBeTruthy();
            await activate(reopened,restored);
            await expect.poll(async()=>(await scatterStats(reopened,restored.id))?.regression?.intervals?.alpha).toBe(savedFit.intervals.alpha);
            expect((await scatterStats(reopened,restored.id)).regression).toEqual(savedFit);
            const state=await reopened.evaluate(id=>{
              const t=Main.session.workspaceState.tabs.find(tab=>tab.id===id);
              const o=Components.scatter.__testHooks.getSession(id);
              const p=Components.scatter.getPayload({tabId:id});
              return {binding:t.prismBinding,data:p.data,exclusions:p.exclusions,config:p.config.regression,
                cache:o.cache.xyFit?.stats()};
            },restored.id);
            expect(state.binding).toEqual(saved.binding);
            expect(state.data).toEqual(saved.data);
            expect(state.exclusions).toEqual(saved.exclusions);
            expect(state.config).toEqual(saved.config);
            // The ordinary statistics restore can reuse the complete saved result
            // without allocating an XY fit cache at all. The execution path
            // allocates that owner cache before running any fresh fit.
            expect(state.cache===undefined || state.cache.misses===0).toBe(true);
            const replay=await reopened.evaluate(async()=>{
              const t=Main.session.getActiveTab(),d=Main.session.workspaceState.sourceDocuments[0];
              const p=await Main.prismDocuments.preflightSaveToPrism(Main.tabs.getSessionActionsContext(),
                {initiatingTabId:t.id,sourceId:d.sourceId,sourceGeneration:d.sourceGeneration});
              return {status:p.status,result:p.result,hash:p.prepared?.preflight.candidateHash};
            });
            expect(replay.status,JSON.stringify(replay.result)).toBe('ready');
            expect(replay.hash).toBe(receipt.hash);
          }finally{await cold.close();}
        }
      }
    }
    expect(fs.readFileSync(file)).toEqual(native.bytes);
  });
}

test('calculated native Scatter correlation publishes its coefficient and p-value automatically',async({page})=>{
  const key='GRAPHITIX_PRISM_XY_CORRELATION_FIXTURE';
  test.skip(privateWitnessUnavailable(key),skipReason);
  test.setTimeout(120000);
  const file=process.env[key],native=await nativeProject(file,'CORRELATION');
  expect(native.analyses).toHaveLength(1);
  const a=native.analyses[0];
  const expected=Object.values(Object.values(a.oracle.spearmanTestModel)[0].value)[0].value;
  await open(page,file);
  const matches=(await owners(page)).filter(t=>t.type==='scatter'&&t.sourceId===a.sourceId);
  expect(matches.length).toBeGreaterThan(0);
  for(const owner of matches){
    await activate(page,owner);
    await expect.poll(async()=>Number.isFinite((await scatterStats(page,owner.id))?.r),{timeout:30000}).toBe(true);
    const s=await scatterStats(page,owner.id);
    finiteNear(s.r,expected.r,1e-12,'Spearman r');
    finiteNear(s.p,expected.pValue.value,1e-12,'Spearman p');
    await expect(page.locator('#scatterStatsResults')).toContainText('Association summary');
  }
  expect(fs.readFileSync(file)).toEqual(native.bytes);
});

test('calculated native OLS on an explicit Line source-table view publishes its numerical fit automatically',async({page})=>{
  test.setTimeout(120000);
  const file=path.resolve(__dirname,'../../__tests__/fixtures/prism-binary/v10/controlled/linear-replicates-individual-1715.prism');
  const native=await nativeProject(file,'SIMPLE_LINEAR_REGRESSION');
  expect(native.analyses).toHaveLength(1);
  const a=native.analyses[0];
  // This native fixture has a materialized report, not a results.json content object.
  // Resolve its owned result table by native identity and compare at the report's
  // authored four significant digits, not at invented JSON precision.
  const viewRef=a.sheet.resultSheets.find(ref=>ref.title==='Tabular results');
  expect(viewRef).toBeTruthy();
  const view=await native.read('analyses/'+a.id+'/result_sheets/'+uid(viewRef)+'.json');
  const table=(await native.read('data/sheets/'+uid(view.dataSheet)+'/sheet.json')).table;
  expect(table.dataFormat).toBe('text');
  const report=(await native.zip.file('data/tables/'+table.uid+'/data.csv').async('string')).replace(/^\uFEFF/,'').split(/\r?\n/);
  const rowValue=(section,label)=>{
    const start=report.findIndex(row=>row===section+',');
    expect(start,section).toBeGreaterThanOrEqual(0);
    const rows=report.slice(start+1);
    const end=rows.findIndex(row=>row.length>0&&!/^\s/.test(row)&&!row.startsWith('"     '));
    const matches=(end<0?rows:rows.slice(0,end)).filter(row=>row.trimStart().startsWith(label+','));
    expect(matches,label).toHaveLength(1);
    const value=Number.parseFloat(matches[0].slice(matches[0].indexOf(',')+1));
    expect(Number.isFinite(value),label).toBe(true);
    return value;
  };
  const expected={slope:rowValue('Best-fit values','Slope'),intercept:rowValue('Best-fit values','Y-intercept when X=0.0'),r2:rowValue('Goodness of Fit','R square'),n:rowValue('Data','Total number of values')};
  const nativePrecision=(actual,value,label)=>{
    expect(Number.isFinite(actual),label).toBe(true);
    expect(Number(actual.toPrecision(4)),label).toBe(value);
  };
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  // The ordinary picker opens the project; dispatch the explicitly selected
  // source view inside the actual native import transaction, as below.
  const ownerId=await page.evaluate(async({sourceId,bytes,name})=>{
    const file=new File([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],name);
    const operation=Main.prismDocuments.beginImportOperation(file);
    try{
      const id=await Main.tabs.launchWelcomeGraph('line',{reason:'welcome-file-import',allowDuringPrismImport:true});
      const input=document.getElementById('lineFile');
      Object.assign(input.dataset,{firstRowIsTitles:'true',prismTableId:sourceId,
        prismGraphId:'',prismTableOnly:'true',suppressPrismBatch:'true',importOptionsConfirmed:'true'});
      const transfer=new DataTransfer();transfer.items.add(file);input.files=transfer.files;
      let completion;
      try{completion=Shared.tableImport.dispatchSelectedFile(input,id);}
      finally{for(const key of ['firstRowIsTitles','prismTableId','prismGraphId','prismTableOnly','suppressPrismBatch','importOptionsConfirmed'])delete input.dataset[key];}
      const receipt=await completion;
      if(receipt?.prismImportAccepted!==true)throw new Error('Source-only import not accepted');
      return id;
    }catch(error){Main.prismDocuments.abortImportOperation(operation);throw error;}
    finally{Main.prismDocuments.endImportOperation(operation);}
  },{sourceId:a.sourceId,bytes:native.bytes.toString('base64'),name:path.basename(file)});
  const binding=await page.evaluate(id=>Main.session.workspaceState.tabs.find(t=>t.id===id)?.prismBinding,ownerId);
  expect(binding?.dataSheetId).toBe(a.sourceId);
  expect(binding?.graphId).toBe('');
  await page.waitForFunction(()=>!Main.session.workspaceState.prismImportOperation?.active,null,{timeout:90000});
  await waitForDocumentOpenComplete(page);
  await activate(page,{id:ownerId,type:'line'});
  const read=()=>page.evaluate(id=>{
    const s=Components.line.__testHooks.getSession(id,{create:false})?.state?.statsState;
    const owner=Main.session.workspaceState.tabs.find(t=>t.id===id);
    return {hasResults:s?.hasResults===true,fit:s?.regressionSummaries?.[0]?.summary,
      bridgeIds:owner?.payload?.config?.prismAnalysisBridges?.map(b=>b.analysisId)};
  },ownerId);
  await expect.poll(async()=>{const r=await read();return r.hasResults&&Number.isFinite(r.fit?.summary?.slope);},{timeout:30000}).toBe(true);
  const {fit,bridgeIds}=await read();
  expect(bridgeIds).toContain(a.id);
  nativePrecision(fit.summary.slope,expected.slope,'Line slope');
  nativePrecision(fit.summary.intercept,expected.intercept,'Line intercept');
  nativePrecision(fit.metrics.r2,expected.r2,'Line R squared');
  expect(fit.metrics.sampleSize).toBe(expected.n);
  expect(fs.readFileSync(file)).toEqual(native.bytes);
});

test('calculated native Line regression publishes its numerical fit automatically',async({page})=>{
  const key='GRAPHITIX_PRISM_LINE_OLS_FIXTURE';
  test.skip(privateWitnessUnavailable(key),skipReason);
  test.setTimeout(180000);
  const file=process.env[key],native=await nativeProject(file,'SIMPLE_LINEAR_REGRESSION');
  await open(page,file);
  // Select an authentic native Line graph, not a Scatter graph opened from
  // a Line file picker (the production importer redirects that selection).
  const tabs=(await owners(page)).filter(t=>t.type==='line');
  expect(tabs.length,'Expected an admitted native Line graph').toBeGreaterThan(0);
  for(const owner of tabs){
    const matches=native.analyses.filter(a=>a.sourceId===owner.sourceId);
    expect(matches,owner.graphId).toHaveLength(1);
    const a=matches[0];
    const expected=Object.values(a.oracle.models)[0].value;
    await activate(page,owner);
    const read=()=>page.evaluate(id=>{
      const s=Components.line.__testHooks.getSession(id,{create:false})?.state?.statsState;
      return {hasResults:s?.hasResults===true,fit:s?.regressionSummaries?.[0]?.summary};
    },owner.id);
    await expect.poll(async()=>{const r=await read();return r.hasResults&&!!r.fit;},{timeout:30000}).toBe(true);
    const {fit}=await read();
    finiteNear(fit.summary.slope,expected.model.parameters.Slope.estimate,1e-8,'Line slope');
    finiteNear(fit.summary.intercept,expected.model.parameters['Y-intercept'].estimate,1e-8,'Line intercept');
    finiteNear(fit.metrics.r2,expected.model.goodnessOfFit.r2,1e-8,'Line R squared');
    expect(fit.metrics.sampleSize).toBe(expected.dataSummary.pointsAnalyzed);
  }
  expect(fs.readFileSync(file)).toEqual(native.bytes);
});

test('calculated native survival analysis publishes log-rank results automatically',async({page})=>{
  test.setTimeout(120000);
  const file=path.resolve(__dirname,'../../__tests__/fixtures/prism-binary/v10/matched-pzfx/survival-line-1pt-20261026.prism');
  const native=await nativeProject(file,'SURVIVAL');
  expect(native.analyses).toHaveLength(1);
  const a=native.analyses[0];
  await open(page,file);
  const tabs=(await owners(page)).filter(t=>t.type==='survival');
  expect(tabs).toHaveLength(1);
  await activate(page,tabs[0]);
  const read=()=>page.evaluate(id=>{
    const s=Components.survival.__testHooks.getSession(id,{create:false})?.state?.lastSummary;
    return {calculated:s?.statisticsCalculated===true,logRank:s?.logRank,wilcoxon:s?.logRankWilcoxon,
      series:s?.series?.map(g=>({name:g.name,steps:g.km?.steps?.length}))};
  },tabs[0].id);
  await expect.poll(async()=>(await read()).calculated,{timeout:30000}).toBe(true);
  const s=await read();
  for(const [result,key] of [[s.logRank,'logrankMantelCoxTest'],[s.wilcoxon,'gehanBreslowWilcoxonTest']]){
    const expected=a.oracle.curveComparison[key];
    finiteNear(result?.chi2,expected.chiSquared,1e-9,key+' chi squared');
    finiteNear(result?.p,expected.pValue.value,1e-12,key+' p');
    expect(result?.df).toBe(expected.df);
  }
  expect(s.series).toHaveLength(a.sheet.inputDataSets.length);
  expect(s.series.every(g=>g.steps>0)).toBe(true);
  expect(fs.readFileSync(file)).toEqual(native.bytes);
});

test('calculated native ROC publishes AUC, CI and p-value automatically for every independent curve',async({page},testInfo)=>{
  const key='GRAPHITIX_PRISM_ROC_FIXTURE';
  test.skip(privateWitnessUnavailable(key),skipReason);
  test.setTimeout(180000);
  const file=process.env[key],native=await nativeProject(file,'ROC_CURVE');
  const document=await native.read('document.json');
  const graphs=await Promise.all(document.sheets.graphs.map(async ref=>{
    const id=uid(ref),sheet=await native.read('graphs/'+id+'/sheet.json');
    return {id,inputs:sheet.inputDataSets.map(uid)};
  }));
  expect(native.analyses).toHaveLength(3);
  const witnesses=[];
  for(const a of native.analyses){
    const derived=new Set();
    for(const ref of a.sheet.resultSheets){
      const view=await native.read('analyses/'+a.id+'/result_sheets/'+uid(ref)+'.json');
      const table=(await native.read('data/sheets/'+uid(view.dataSheet)+'/sheet.json')).table;
      for(const id of table.dataSets.map(uid)) derived.add(id);
    }
    const matches=graphs.filter(g=>g.inputs.length===1&&derived.has(g.inputs[0]));
    const combined=graphs.filter(g=>g.inputs.length>1&&g.inputs.some(id=>derived.has(id)));
    // The third analysis in this authentic project is represented only in the
    // multi-source overlay. Do not invent a standalone native graph for it.
    if(a.id==='14955DAA-0FCE-49B4-8E9E-53E07AB771C5'){
      expect(matches,a.id+' standalone graph must be absent').toHaveLength(0);
      expect(combined.map(g=>g.id)).toEqual(['461AB105-1EC4-4B0F-BA58-D074B76425A1']);
      continue;
    }
    expect(matches,a.id+' independent native graph').toHaveLength(1);
    witnesses.push({a,graphId:matches[0].id});
  }
  expect(new Set(witnesses.map(w=>w.graphId))).toEqual(new Set(['7A0231E0-A531-494E-9231-5CA1436D52B6','95539D4D-395A-4316-8CB0-526FBBBD5A0D']));
  await open(page,file);
  const importedOwners=await owners(page);
  const tabs=importedOwners.filter(t=>t.type==='roc');
  expect(tabs).toHaveLength(witnesses.length);
  expect(importedOwners.some(t=>t.graphId==='461AB105-1EC4-4B0F-BA58-D074B76425A1')).toBe(false);
  const numericalReports=new Map();
  const roleReports=new Map();
  const verify=async()=>{
    for(const {a,graphId} of witnesses){
      const owner=(await owners(page)).find(t=>t.graphId===graphId);
      expect(owner?.type,graphId).toBe('roc');
      expect(owner.sourceId).toBe(a.sourceId);
      await activate(page,owner);
      const read=()=>page.evaluate(id=>{
        const tab=Main.session.workspaceState.tabs.find(item=>item.id===id);
        const session=Components.roc.__testHooks.getSession(id,{create:false});
        const estimates=Components.roc.__testHooks.currentCurveEstimates(session);
        const stat=estimates?.curves?.[0];
        const payload=Components.roc.getPayload({tabId:id});
        const inference=payload.stats?.singleCurveInference?.curves?.[0]?.aucUncertainty;
        return {stat,inference,estimates,savedEstimates:payload.stats?.curveEstimates,
          roleAxes:tab.dataBindings?.[0]?.ownerRoleAxes||null,
          roles:payload.config?.rocAnalysisRoles||null,dataWidth:payload.data?.[0]?.length||0};
      },owner.id);
      await expect.poll(async()=>{const r=await read();return Number.isFinite(r.inference?.pValue)&&Number.isFinite(r.stat?.aucCiLow);},{timeout:30000}).toBe(true);
      const {stat,inference,estimates,savedEstimates,roleAxes,roles,dataWidth}=await read(),expected=a.oracle.aucTest;
      expect(roleAxes?.sourceIdentity,graphId).toBe(roles?.sourceIdentity);
      expect(roleAxes?.columnIds).toHaveLength(dataWidth);
      expect(roleAxes.columnIds).toContain(roles.outcomeColumnId);
      const roleState={roleAxes,roles,dataWidth};
      if(roleReports.has(graphId)) expect(roleState).toEqual(roleReports.get(graphId));
      else roleReports.set(graphId,roleState);
      expect(savedEstimates).toEqual(estimates);
      expect(estimates.version).toBe(2);
      expect(stat.cutoff.rows.length).toBeGreaterThan(0);
      expect(stat.cutoff.selectedIndex).toBeGreaterThanOrEqual(0);
      if(numericalReports.has(graphId)){
        expect(estimates).toEqual(numericalReports.get(graphId));
      }else{
        numericalReports.set(graphId,estimates);
      }
      finiteNear(stat?.auc,expected.area,1e-12,'AUC '+a.id);
      finiteNear(stat?.aucCiLow,expected.ci.lower,1e-12,'AUC lower CI '+a.id);
      finiteNear(stat?.aucCiHigh,expected.ci.upper,1e-12,'AUC upper CI '+a.id);
      finiteNear(inference.pValue,expected.pValue.value,Math.max(1e-18,Math.abs(expected.pValue.value)*1e-10),'AUC p '+a.id);
      finiteNear(stat?.aucSe,expected.se,1e-12,'AUC standard error '+a.id);
      expect(stat.aucVarianceMethod).toBe('hanley-mcneil-empirical');
      await expect(page.locator('#rocAucVarianceMethod')).toHaveValue('hanley-mcneil-empirical');
      await expect(page.locator('#rocSinglePMethod')).toHaveValue('normal-null');
      expect(stat.positiveCount).toBe(a.oracle.dataSummary.patientCount);
      expect(stat.negativeCount).toBe(a.oracle.dataSummary.controlCount);
      await expect(page.locator('#rocStatsResults')).toContainText('AUC');
      await expect(page.locator('#rocStatsResults .stats-table-card').filter({hasText:'ROC discrimination'}).locator('tbody')).toContainText('normal AUC null, no tie or continuity correction');
    }
  };
  await verify();
  const ki67Owner=tabs.find(owner=>owner.graphId==='95539D4D-395A-4316-8CB0-526FBBBD5A0D');
  expect(ki67Owner).toBeTruthy();
  const otherOwner=tabs.find(owner=>owner.graphId!==ki67Owner.graphId);
  expect(otherOwner).toBeTruthy();
  await activate(page,otherOwner);
  const otherLegendBefore=await page.locator('#rocShowLegend').isChecked();
  expect(otherLegendBefore).toBe(false);
  const assertLegendOwner=async(graphId,visible)=>{
    const owner=(await owners(page)).find(item=>item.graphId===graphId);
    expect(owner).toBeTruthy();
    await activate(page,owner);
    await expect(page.locator('#rocShowLegend')).toBeChecked({checked:visible});
  };
  await activate(page,ki67Owner);
  await expect(page.locator('#rocShowLegend')).not.toBeChecked();
  await page.evaluate(()=>{window.showSaveFilePicker=undefined;});
  const downloadRocPng=async(owner,fileName)=>{
    await activate(page,owner);
    const control=page.locator('#rocExportControls [data-action-key="download"]');
    await control.locator('button.export-select').click();
    const download=page.waitForEvent('download');
    await control.locator('[data-format="png"]').click();
    const png=await download;
    expect(png.suggestedFilename().toLowerCase()).toMatch(/\.png$/);
    await png.saveAs(testInfo.outputPath(fileName));
  };
  await downloadRocPng(ki67Owner,'roc-955-ki67-download.png');
  await downloadRocPng(otherOwner,'roc-7a-metagene-download.png');
  await expect(page.locator('#rocShowLegend')).not.toBeChecked();
  await activate(page,ki67Owner);
  const graphOptions=page.locator('.resizer-options-control').filter({has:page.locator('#rocShowLegend')});
  await graphOptions.locator('summary').click();
  const legendControl=graphOptions.locator('label').filter({has:page.locator('#rocShowLegend')});
  await expect(legendControl).toBeVisible();
  await legendControl.click();
  await expect(page.locator('#rocShowLegend')).toBeChecked();
  await activate(page,otherOwner);
  await expect(page.locator('#rocShowLegend')).toBeChecked({checked:otherLegendBefore});
  await activate(page,ki67Owner);
  await expect(page.locator('#rocShowLegend')).toBeChecked();
  await activate(page,tabs[0]);
  await expect(page.locator('#rocStatsResults')).toBeVisible();
  await page.setViewportSize({width:1440,height:1000});
  await page.screenshot({path:testInfo.outputPath('roc-results-desktop.png'),fullPage:true});
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:testInfo.outputPath('roc-results-narrow.png'),fullPage:true});
  await page.setViewportSize({width:1920,height:1080});
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'automatic-native-roc-numerical-reopen'});
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'roc'});
  await waitForDocumentOpenComplete(page);
  await verify();
  await assertLegendOwner(ki67Owner.graphId,true);
  await assertLegendOwner(otherOwner.graphId,otherLegendBefore);
  expect(fs.readFileSync(file)).toEqual(native.bytes);
});

test('calculated native Histogram publishes all nine numerical frequency bins automatically',async({page})=>{
  const key='GRAPHITIX_PRISM_FREQUENCY_SOURCE_FIXTURE';
  test.skip(privateWitnessUnavailable(key),skipReason);
  test.setTimeout(120000);
  const file=process.env[key],native=await nativeProject(file,'FREQUENCY_DISTRIBUTION');
  const references=[];
  for(const name of Object.keys(native.zip.files)){
    if(!/^data\/tables\/[^/]+\/data\.csv$/.test(name))continue;
    const records=(await native.zip.file(name).async('string')).replace(/^\uFEFF/,'').trim().split(/\r?\n/).map(row=>row.split(','));
    if(records.length===9&&records.every(row=>row.length===3&&!row[0]&&row[1].trim()&&row[2].trim())){
      const pairs=records.map(row=>[Number(row[1]),Number(row[2])]);
      if(pairs.every(row=>Number.isFinite(row[0])&&Number.isInteger(row[1]))&&pairs.reduce((sum,row)=>sum+row[1],0)===50)references.push(pairs);
    }
  }
  expect(references).toHaveLength(1);
  await open(page,file);
  const owner=(await owners(page)).find(t=>t.graphId==='9AD3A56D-AD19-4036-982C-5840E4D6A808');
  expect(owner?.type).toBe('hist');
  await activate(page,owner);
  const read=()=>page.evaluate(id=>Main.session.workspaceState.tabs.find(t=>t.id===id)
    ?.payload?.dataViews?.views?.find(v=>v.computationKey==='hist:frequency-table')?.data,owner.id);
  await expect.poll(async()=>(await read())?.length,{timeout:30000}).toBe(10);
  const actual=(await read()).slice(1).map(row=>[Number(row[0]),Number(row[1])]);
  expect(actual).toEqual(references[0]);
  expect(fs.readFileSync(file)).toEqual(native.bytes);
});

test('calculated native Box Column Statistics publishes numerical report automatically',async({page})=>{
  const key='GRAPHITIX_PRISM_COLUMN_STATISTICS_ISOLATED_FIXTURE';
  test.skip(privateWitnessUnavailable(key),skipReason);
  test.setTimeout(120000);
  const file=process.env[key],native=await nativeProject(file,'COLUMN_STATISTICS');
  expect(native.analyses).toHaveLength(1);
  const a=native.analyses[0],source=(await native.read('data/sheets/'+a.sourceId+'/sheet.json')).table;
  await open(page,file);
  const matches=(await owners(page)).filter(t=>t.type==='box'&&t.tableId===source.uid);
  expect(matches).toHaveLength(1);
  await activate(page,matches[0]);
  const read=()=>page.evaluate(({id,aid})=>Main.session.workspaceState.tabs.find(t=>t.id===id)
    ?.payload?.dataViews?.views?.find(v=>v.computationKey==='prism:column-statistics:'+aid)?.data,
  {id:matches[0].id,aid:a.id});
  await expect.poll(async()=>(await read())?.length,{timeout:30000}).toBeGreaterThan(1);
  const rows=await read();
  expect(a.sheet.resultSheets).toHaveLength(1);
  const view=await native.read('analyses/'+a.id+'/result_sheets/'+uid(a.sheet.resultSheets[0])+'.json');
  const table=(await native.read('data/sheets/'+view.dataSheet+'/sheet.json')).table;
  const csv=await native.zip.file('data/tables/'+table.uid+'/data.csv').async('string');
  const reference=csv.trim().split(/\r?\n/).map(line=>line.split(',').map(cell=>cell.trim().replace(/^"|"$/g,'')));
  const fields=['Number of values','Mean','Std. Deviation','Std. Error of Mean'];
  for(const label of fields){
    const expected=reference.filter(row=>row[0]===label);
    const actual=rows.filter(row=>row[0]===label);
    expect(expected,label).toHaveLength(1);
    expect(actual,label).toHaveLength(1);
    expect(actual[0]).toHaveLength(a.sheet.inputDataSets.length+1);
    expect(expected[0]).toHaveLength(actual[0].length);
    for(let i=1;i<actual[0].length;i++){
      const raw=expected[0][i],decimals=raw.includes('.')?raw.split('.')[1].length:0;
      expect(raw,label+' native cell').not.toBe('');
      finiteNear(actual[0][i],Number(raw),0.5*10**(-decimals)+1e-9,label+' sample '+i);
    }
  }
  expect(fs.readFileSync(file)).toEqual(native.bytes);
});

test('calculated native Heatmap correlation publishes every pair automatically',async({page})=>{
  const key='GRAPHITIX_PRISM_CORRELATION_FIXTURE';
  test.skip(privateWitnessUnavailable(key),skipReason);
  test.setTimeout(240000);
  const file=process.env[key],native=await nativeProject(file,'CORRELATION');
  expect(native.analyses).toHaveLength(1);
  const a=native.analyses[0];
  const sheet=await native.read('data/sheets/'+a.sourceId+'/sheet.json');
  const datasets=sheet.table.dataSets.map(uid);
  const oracle=a.oracle.spearmanTestModel;
  const labels=await Promise.all(datasets.map(async id=>(await native.read('data/sets/'+id+'.json')).title));
  await open(page,file);
  const matches=(await owners(page)).filter(t=>t.type==='heatmap');
  expect(matches).toHaveLength(1);
  await activate(page,matches[0]);
  const read=()=>page.evaluate(id=>Components.heatmap.getPayload({tabId:id}).stats?.pairResults,matches[0].id);
  await expect.poll(async()=>(await read())?.length,{timeout:60000}).toBe(datasets.length*(datasets.length-1)/2);
  const pairs=await read();
  for(let i=0;i<datasets.length;i++)for(let j=i+1;j<datasets.length;j++){
    const row=Object.values(oracle).find(e=>e.id?.col?.uid===datasets[i]);
    const cell=Object.values(row.value).find(e=>e.id?.col?.uid===datasets[j]).value;
    const p=pairs.find(p=>(p.left===labels[i]&&p.right===labels[j])||(p.left===labels[j]&&p.right===labels[i]));
    expect(p,labels[i]+' / '+labels[j]).toBeTruthy();
    finiteNear(p.raw,cell.r,2e-9,'Heatmap coefficient');
    expect(p.n).toBe(cell.n);
    const expectedP=cell.pValue?.value;
    if(Number.isFinite(expectedP)&&expectedP>1e-300){
      expect(Number.isFinite(p.rawPValue)).toBe(true);
      expect(Math.abs(p.rawPValue-expectedP)/expectedP).toBeLessThan(5e-4);
    }
  }
  expect(fs.readFileSync(file)).toEqual(native.bytes);
});

test('calculated native Heatmap correlation recomputes without native result caches and cold reopens exactly',async({browser,baseURL},testInfo)=>{
  const key='GRAPHITIX_PRISM_CORRELATION_FIXTURE';
  test.skip(privateWitnessUnavailable(key),skipReason);
  test.setTimeout(240000);
  const file=process.env[key],original=fs.readFileSync(file),native=await nativeProject(file,'CORRELATION');
  expect(native.analyses).toHaveLength(1);
  const analysis=native.analyses[0],document=await native.read('document.json');
  const graphId=uid(document.sheets.graphs[0]);
  const sheet=await native.read('data/sheets/'+analysis.sourceId+'/sheet.json');
  const datasets=sheet.table.dataSets.map(uid),oracle=analysis.oracle.spearmanTestModel;
  const labels=await Promise.all(datasets.map(async id=>(await native.read('data/sets/'+id+'.json')).title));
  const prefix='analyses/'+analysis.id+'/';
  expect(native.zip.file(prefix+'results.json')).not.toBeNull();
  expect(native.zip.file(prefix+'parameters.dt')).not.toBeNull();
  const sourceZip=await JSZip.loadAsync(original,{checkCRC32:true});
  sourceZip.remove(prefix+'results.json');sourceZip.remove(prefix+'parameters.dt');
  const withoutCaches=await sourceZip.generateAsync({type:'nodebuffer'});
  const negative=await JSZip.loadAsync(withoutCaches,{checkCRC32:true});
  expect(negative.file(prefix+'results.json')).toBeNull();
  expect(negative.file(prefix+'parameters.dt')).toBeNull();
  expect(negative.file(prefix+'parameters.json')).not.toBeNull();
  const inputPath=testInfo.outputPath('heatmap-correlation-no-analysis-cache.prism');
  fs.writeFileSync(inputPath,withoutCaches);
  const expectedPairs=[];
  for(let i=0;i<datasets.length;i++)for(let j=i+1;j<datasets.length;j++){
    const row=Object.values(oracle).find(entry=>entry.id?.col?.uid===datasets[i]);
    const cell=Object.values(row.value).find(entry=>entry.id?.col?.uid===datasets[j]).value;
    expectedPairs.push({left:labels[i],right:labels[j],r:cell.r,n:cell.n,p:cell.pValue?.value});
  }
  const context=await browser.newContext({baseURL});
  try{
    const working=await context.newPage();
    await open(working,inputPath);
    const snapshot=async target=>{
      const owner=(await owners(target)).find(item=>item.type==='heatmap'&&item.graphId===graphId);
      expect(owner).toBeTruthy();
      await activate(target,owner);
      await expect.poll(async()=>target.evaluate(id=>Components.heatmap.getPayload({tabId:id}).stats?.pairResults?.length,owner.id),
        {timeout:60000}).toBe(datasets.length*(datasets.length-1)/2);
      return target.evaluate(async id=>{
        const tab=Main.session.workspaceState.tabs.find(item=>item.id===id);
        const payload=Components.heatmap.getPayload({tabId:id});
        return {graphId:tab.prismBinding.graphId,analysisId:payload.config.prismDerivedResult?.analysisId,
          sourceSheetId:tab.prismBinding.dataSheetId,tableId:tab.prismBinding.tableId,
          sourceDatasetIds:tab.prismBinding.datasetIds,dataHash:await Shared.prismDocument.sourceMatrixHash(payload.data),
          method:payload.config.method,confidence:payload.config.correlationConfidenceLevel,
          statsConfidence:payload.stats.correlationConfidenceLevel,
          verified:Components.heatmap.verifySavedRawCorrelationViews(payload,tab.uiState?.table).length,
          pairs:payload.stats.pairResults.map(pair=>({left:pair.left,right:pair.right,r:pair.raw,n:pair.n,p:pair.rawPValue}))};
      },owner.id);
    };
    const actual=await snapshot(working);
    expect(actual).toMatchObject({graphId,analysisId:analysis.id,sourceSheetId:analysis.sourceId,
      tableId:sheet.table.uid,sourceDatasetIds:datasets,method:'spearman',confidence:95,statsConfidence:95,verified:1});
    expect(actual.pairs).toHaveLength(expectedPairs.length);
    for(const expected of expectedPairs){
      const matches=actual.pairs.filter(pair=>(pair.left===expected.left&&pair.right===expected.right)
        ||(pair.left===expected.right&&pair.right===expected.left));
      expect(matches).toHaveLength(1);
      expect(matches[0].n).toBe(expected.n);
      finiteNear(matches[0].r,expected.r,2e-9,expected.left+' / '+expected.right+' coefficient');
      if(Number.isFinite(expected.p)&&expected.p>1e-300){
        expect(Number.isFinite(matches[0].p)).toBe(true);
        expect(Math.abs(matches[0].p-expected.p)/expected.p).toBeLessThan(5e-4);
      }
    }
    const archive=await buildWorkspaceArchive(working,{scope:'workspace',reason:'automatic-native-correlation-no-cache',useWorker:false});
    const archivePath=testInfo.outputPath('heatmap-correlation-no-analysis-cache.graph');
    fs.mkdirSync(path.dirname(archivePath),{recursive:true});
    fs.writeFileSync(archivePath,Buffer.from(archive.base64,'base64'));
    const coldContext=await browser.newContext({baseURL});
    try{
      const reopened=await coldContext.newPage();
      await installLocalCdnOverrides(reopened);await reopened.goto('/index.html',{waitUntil:'domcontentloaded'});
      await openWorkspaceArchive(reopened,archivePath,{reload:false,componentType:'heatmap'});
      await waitForDocumentOpenComplete(reopened);
      expect(await snapshot(reopened)).toEqual(actual);
      await expect(reopened.locator('#heatmapCorrelationConfidenceLevel')).toHaveValue('95');
    }finally{await coldContext.close();}
  }finally{await context.close();}
  expect(fs.readFileSync(file)).toEqual(original);
});

// Native numerical references are test-only, independently recalculated
// by desktop Prism (#1778/#1780); no forced draw or result injection.
for(const type of ['scatter','line'])for(const profile of ['explicit-only','unknown-only','combined']){
  test(type+': native linear prediction report '+profile,async({page})=>{
    const key='GRAPHITIX_PRISM_PREDICTION_WITNESS_ROOT';
    test.skip(externalFixtureUnavailable(key),externalSkipReason);
    test.setTimeout(150000);
    const file=path.join(process.env[key],profile+'-reopen.prism');
    const native=await nativeProject(file,'SIMPLE_LINEAR_REGRESSION');
    const a=native.analyses.find(entry=>entry.id==='9B5C2E3E-6C2F-4F8D-B835-FE7B1476BE2E');
    expect(a).toBeTruthy();
    const unknown=profile!=='explicit-only',explicit=profile!=='unknown-only';
    const errors=[];page.on('pageerror',error=>errors.push(String(error)));
    let ownerId;
    if(type==='scatter'){
      // A component's native file picker opens the entire project. Select
      // the actual native graph by its immutable source and graph identities.
      await open(page,file);
      const matches=(await owners(page)).filter(t=>t.type===type&&t.sourceId===a.sourceId
        &&t.graphId==='F1B583E5-1846-47FF-945B-1921D48280AE');
      expect(matches,JSON.stringify(await owners(page))).toHaveLength(1);
      ownerId=matches[0].id;
    }else{
      // This witness has Scatter graphs, not Line graphs. Exercise the
      // production per-view hydration dispatch inside its actual import
      // transaction, without pretending that the user picker selects a
      // component or that this source-only view is an original Line graph.
      await installLocalCdnOverrides(page);
      await page.setViewportSize({width:1600,height:1100});
      await page.goto('/index.html',{waitUntil:'domcontentloaded'});
      ownerId=await page.evaluate(async({sourceId,bytes,name})=>{
        const file=new File([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],name);
        const operation=Main.prismDocuments.beginImportOperation(file);
        try{
          const id=await Main.tabs.launchWelcomeGraph('line',{reason:'welcome-file-import',allowDuringPrismImport:true});
          const input=document.getElementById('lineFile');
          Object.assign(input.dataset,{firstRowIsTitles:'true',prismTableId:sourceId,
            prismGraphId:'',prismTableOnly:'true',suppressPrismBatch:'true',importOptionsConfirmed:'true'});
          const transfer=new DataTransfer();transfer.items.add(file);input.files=transfer.files;
          let completion;
          try{completion=Shared.tableImport.dispatchSelectedFile(input,id);}
          finally{for(const key of ['firstRowIsTitles','prismTableId','prismGraphId','prismTableOnly','suppressPrismBatch','importOptionsConfirmed'])delete input.dataset[key];}
          const receipt=await completion;
          if(receipt?.prismImportAccepted!==true)throw new Error('Source-only import not accepted');
          return id;
        }catch(error){Main.prismDocuments.abortImportOperation(operation);throw error;}
        finally{Main.prismDocuments.endImportOperation(operation);}
      },{sourceId:a.sourceId,bytes:native.bytes.toString('base64'),name:path.basename(file)});
      const binding=await page.evaluate(id=>Main.session.workspaceState.tabs.find(t=>t.id===id)?.prismBinding,ownerId);
      expect(binding?.dataSheetId).toBe(a.sourceId);
      expect(binding?.graphId).toBe('');
    }
    await page.waitForFunction(()=>!Main.session.workspaceState.prismImportOperation?.active,null,{timeout:90000});
    await waitForDocumentOpenComplete(page);
    await activate(page,{id:ownerId,type});
    const read=()=>page.evaluate(({type,id})=>{
      const owner=Components[type].__testHooks.getSession(id);
      const tab=Main.session.workspaceState.tabs.find(t=>t.id===id);
      const preferences=type==='scatter'?tab.payload.config.stats:tab.payload.config.regression;
      const settings=preferences.predictionSettings;
      const fit=type==='scatter'?owner.state.stats.contextSignature:owner.state.statsState.signature;
      const view=owner.managers.dataViews.getViews().find(v=>v.computationKey===type+':predictions');
      return {settings,fit,report:view?.summary?.report,viewId:view?.id,
        diagnostics:{datasetId:tab.datasetId,sourceEvidence:Shared.hot.getOwnedTable(tab).getAnalysisData?.()?.sourceEvidence,
          publishedEvidence:owner.cache.xyPredictionPublication?.evidence,
          publicationFit:owner.cache.xyPredictionPublication?.fitSignature,
          publicationIntent:owner.cache.xyPredictionPublication?.intent,
          rawRevision:owner.managers.dataViews.getView('raw')?.revision,
          resultStale:view?.sourceDataStale,viewCount:owner.managers.dataViews.getViews().length,
          policy:Shared.componentLifecycle.statsCalculation.read(type,tab),
          settingsInRuntime:type==='scatter'?owner.state.analysisSettings.predictionSettings:owner.state.controls.predictionSettings,
          status:document.querySelector('#'+type+'StatsStatus')?.textContent},
        current:Shared.statsInference.isXYPredictionOutputCurrent({owner,componentKey:type,settings,fitSignature:fit}),
        cache:owner.cache.xyFit?.stats()};
    },{type,id:ownerId});
    // Include the complete observed state in a failure, not just a Boolean.
    await expect.poll(async()=>{
      const state=await read();
      return state.current&&state.report?true:{...state,fit:state.fit?.slice(0,200),
        diagnostics:{...state.diagnostics,publicationFit:state.diagnostics.publicationFit?.slice(0,200)}};
    },{timeout:15000}).toBe(true);
    const before=await read();
    expect(before.settings.includeUnknowns).toBe(unknown);
    expect(before.settings.targets).toHaveLength(explicit?2:0);
    expect(before.report.outcomes).toHaveLength((unknown?4:0)+(explicit?2:0));
    expect(before.report.status).toBe('ok');
    const expected=Object.values(a.oracle.models)[0].value.model.parameters;
    const slope=expected.Slope.estimate,intercept=expected['Y-intercept'].estimate;
    for(const row of before.report.outcomes){
      finiteNear(row.estimate,row.direction==='forward'?slope*row.target+intercept:(row.target-intercept)/slope,1e-8,'prediction estimate');
      expect(row.interval).toBe(row.identity.kind==='explicit'?'mean':'none');
      if(row.identity.kind==='explicit')expect(row.intervalStatus).toBe('available');
    }
    const root=page.locator('#'+type+'Page:not([hidden])');
    const statsTab=root.getByRole('tab',{name:'Statistics',exact:true});
    if(await statsTab.count())await statsTab.click();
    const host=root.locator('#'+type+'PredictionControls');
    await expect(host.getByRole('checkbox',{name:'Enable predictions and interpolation'})).toBeChecked();
    if(unknown){
      await expect(host.getByRole('combobox',{name:'Unknown-sample forward interval',exact:true})).toHaveValue('none');
      await host.getByRole('combobox',{name:'Unknown-sample forward interval',exact:true}).selectOption('mean');
    }else{
      const field=host.getByLabel('X target 1',{exact:true});
      await field.fill('4.5');await field.press('Tab');
    }
    await expect.poll(async()=>{
      const state=await read();
      return unknown?state.settings.unknownForwardInterval:state.settings.targets[0].target;
    }).toBe(unknown?'mean':4.5);
    const edited=await read();
    expect(edited.current).toBe(false);
    await root.locator('#'+type+'ComputeStats').click();
    await expect.poll(async()=>{
      const state=await read();
      return state.current?true:{settings:state.settings,fitUnchanged:state.fit===before.fit,
        diagnostics:{...state.diagnostics,publicationFit:state.diagnostics.publicationFit?.slice(0,200)},
        cache:state.cache,viewId:state.viewId,report:state.report?.outcomes.map(row=>[row.identity,row.target,row.interval,row.status])};
    },{timeout:15000}).toBe(true);
    const after=await read();
    expect(after.fit).toBe(before.fit);
    expect(after.cache.misses).toBe(before.cache.misses);
    expect(after.viewId).toBe(before.viewId);
    if(unknown)expect(after.report.outcomes.filter(r=>r.identity.kind==='table'&&r.direction==='forward').every(r=>r.interval==='mean')).toBe(true);
    else expect(after.report.outcomes.find(r=>r.direction==='forward').target).toBe(4.5);
    expect(errors).toEqual([]);
    expect(fs.readFileSync(file)).toEqual(native.bytes);
  });
}


// Actual native-copy workflow, with exact owned member and parameter parity.
const {installPrismCopyProbe,exportPrismCopy}=require('../helpers/prismCopyDriver');
for(const profile of ['explicit-only','combined','unknown-only']){
  test('native prediction target copy '+profile,async({page,browser},info)=>{
    const key='GRAPHITIX_PRISM_PREDICTION_WITNESS_ROOT';
    const dir=process.env[key];
    test.skip(externalFixtureUnavailable(key),externalSkipReason);
    test.setTimeout(420000);
    const file=path.join(dir,profile+'-reopen.prism');
    const native=await nativeProject(file,'SIMPLE_LINEAR_REGRESSION');
    const a=native.analyses.find(item=>item.id==='9B5C2E3E-6C2F-4F8D-B835-FE7B1476BE2E');
    expect(a).toBeTruthy();
    await open(page,file);
    const owner=(await owners(page)).find(item=>item.type==='scatter'&&item.sourceId===a.sourceId
      &&item.graphId==='F1B583E5-1846-47FF-945B-1921D48280AE');
    await activate(page,owner);
    const read=(targetPage=page,id=owner.id)=>targetPage.evaluate(id=>{
      const tab=Main.session.workspaceState.tabs.find(t=>t.id===id);
      const owner=Components.scatter.__testHooks.getSession(id);
      const settings=tab.payload.config.stats.predictionSettings;
      const manager=owner.managers.dataViews;
      const view=manager.getViews().find(v=>v.computationKey==='scatter:predictions');
      return {proof:tab.prismBinding.savebackProof?.xyPredictionDefinitionHash,settings,
        current:Shared.statsInference.isXYPredictionOutputCurrent({owner,componentKey:'scatter',settings,
          fitSignature:owner.state.stats.contextSignature}),
        fit:owner.state.stats.contextSignature,raw:manager.getView('raw').data,
        active:manager.getActiveViewId(),analysis:manager.getAnalysisViewId(),
        cache:owner.cache.xyFit?.stats(),
        view: {id:view?.id,readOnly:view?.readOnly,replayable:view?.replayable,
          data:view?.data,report:view?.summary?.report,revision:view?.revision,
          archiveVerified:Shared.dataViewPersistence.verifyXYPredictionArchiveReceipt(view)}};
    },id);
    await expect.poll(async()=>(await read()).current,{timeout:30000}).toBe(true);
    const initial=await read();
    expect(initial.proof,JSON.stringify(initial)).toMatch(/^[a-f0-9]{64}$/);
    const root=page.locator('#scatterPage:not([hidden])');
    const statsTab=root.getByRole('tab',{name:'Statistics',exact:true});
    if(await statsTab.count()) await statsTab.click();
    const host=root.locator('#scatterPredictionControls');
    if(profile==='unknown-only'){
      await host.getByRole('combobox',{name:'Forward interval',exact:true}).selectOption('mean');
      await host.getByRole('combobox',{name:'Inverse interval',exact:true}).selectOption('mean');
      await host.getByLabel('Additional targets (one per line or tab-separated)').fill('5');
      await host.getByRole('button',{name:'Add targets'}).click();
      await host.getByRole('combobox',{name:'New target type',exact:true}).selectOption('inverse');
      await host.getByLabel('Additional targets (one per line or tab-separated)').fill('1.5');
      await host.getByRole('button',{name:'Add targets'}).click();
    }else{
      const forward=host.getByLabel('X target 1',{exact:true}),inverse=host.getByLabel('Y target 2',{exact:true});
      await forward.fill('5');await forward.press('Tab');
      await inverse.fill('1.5');await inverse.press('Tab');
    }
    await expect.poll(async()=>(await read()).settings.targets.map(t=>[t.direction,t.target])).toEqual([['forward',5],['inverse',1.5]]);
    await root.locator('#scatterComputeStats').click();
    await expect.poll(async()=>(await read()).current,{timeout:30000}).toBe(true);
    await installPrismCopyProbe(page,'predictionCopy',native.bytes.toString('base64'),path.basename(file));
    await page.evaluate(()=>{
      const api=Main.prismDocuments,original=api.preflightSaveToPrism;
      api.preflightSaveToPrism=async function(...args){
        api.preflightSaveToPrism=original;
        const p=await original.apply(this,args),v=p.prepared?.preflight;
        window.__predictionPreflight={status:p.status,result:p.result,invalidated:v?.plan.invalidatedAnalyses,
          patches:v?.patches?.map(x=>({kind:x.kind,name:x.name})),
          changes:v?.stateChanges?.map(x=>({reason:x.reason,paths:x.paths,guidance:x.guidance})),hash:v?.candidateHash};
        return p;
      };
    });
    await root.getByRole('tab',{name:'General',exact:true}).click();
    await root.getByRole('button',{name:'Save changes',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Save changes',exact:true});
    await expect(dialog).toBeVisible({timeout:90000});
    await expect.poll(()=>page.evaluate(()=>window.__predictionPreflight?.status),{timeout:60000}).toBeTruthy();
    const receipt=await page.evaluate(()=>window.__predictionPreflight);
    expect(receipt.status,JSON.stringify(receipt)).toBe('ready');
    expect(receipt.invalidated).toEqual([a.id]);
    const parameterName='analyses/'+a.id+'/parameters.json';
    const removed=['analyses/'+a.id+'/results.json','analyses/'+a.id+'/parameters.dt'];
    for(const ref of a.sheet.resultSheets){
      const view=await native.read('analyses/'+a.id+'/result_sheets/'+uid(ref)+'.json');
      const table=(await native.read('data/sheets/'+uid(view.dataSheet)+'/sheet.json')).table;
      for(const suffix of ['data.csv','data.dt','content.json']) removed.push('data/tables/'+table.uid+'/'+suffix);
    }
    expect(receipt.patches.map(x=>x.name).sort()).toEqual([...removed,parameterName].sort());
    await expect(dialog.getByRole('button',{name:'Export Prism copy',exact:true})).toBeEnabled();
    const bytes=await exportPrismCopy(page,'predictionCopy'),candidate=await JSZip.loadAsync(bytes,{checkCRC32:true});
    const members=z=>Object.keys(z.files).filter(n=>!z.files[n].dir).sort();
    expect(members(candidate)).toEqual(members(native.zip).filter(n=>!removed.includes(n)));
    const expected=await native.read(parameterName);
    expected.content.calc.yCI={enabled:true,x:5};
    expected.content.calc.xCI={enabled:true,y:1.5};
    expect(JSON.parse(await candidate.file(parameterName).async('string'))).toEqual(expected);
    for(const n of members(candidate).filter(n=>n!==parameterName))
      expect((await candidate.file(n).async('nodebuffer')).equals(await native.zip.file(n).async('nodebuffer')),n).toBe(true);
    const out=process.env.GRAPHITIX_PRISM_PREDICTION_COPY_OUTPUT||info.outputPath('prediction-copy');
    fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,profile+'.prism'),bytes);
    // Compare with the exact bytes that previously opened successfully in
    // desktop Prism, not just their decoded parameters.
    const certified=process.env.GRAPHITIX_PRISM_PREDICTION_CERTIFIED_ROOT;
    if(certified) expect(bytes.equals(fs.readFileSync(path.join(certified,profile+'.prism'))),
      'production candidate unchanged by precision/owner fixes').toBe(true);
    await root.getByRole('button',{name:'Predictions, computed read-only data',exact:true}).click();
    await activate(page,owner);
    const saved=await read();
    expect(saved.current).toBe(true);
    expect(saved.active).toBe(saved.view.id);
    expect(saved.analysis).toBe('raw');
    // Verify selection and the same ordinary export before archive hydration.
    const selected=await page.evaluate(async()=>{
      const t=Main.session.getActiveTab(),d=Main.session.workspaceState.sourceDocuments[0];
      const p=await Main.prismDocuments.preflightSaveToPrism(Main.tabs.getSessionActionsContext(),
        {initiatingTabId:t.id,sourceId:d.sourceId,sourceGeneration:d.sourceGeneration});
      return {status:p.status,result:p.result,hash:p.prepared?.preflight.candidateHash};
    });
    expect(selected.status,JSON.stringify(selected.result)).toBe('ready');
    expect(selected.hash).toBe(receipt.hash);
    // The local selection proof must reject mismatched selection fields,
    // a fabricated view identity, changed source lineage and view metadata.
    const rejected=await page.evaluate(async()=>{
      const t=Main.session.getActiveTab(),proof=t.prismBinding.savebackProof;
      const payload=t.payload,view=payload.dataViews.views.find(v=>v.computationKey==='scatter:predictions');
      const codec=Shared.prismAnalyses,origin=codec.planNativeXYLinearRegression(
        [codec.parameterOnlyBridge(payload.config.prismAnalysisBridges[0])],
        {component:'scatter',rows:payload.data,sourceBinding:t.prismBinding,
          exclusions:payload.exclusions,predictionReportImport:true}).predictionSettings;
      const meta={title:t.title,type:t.type,uiState:t.uiState};
      const check=async mutate=>{
        const next=structuredClone(payload);
        mutate(next,next.dataViews.views.find(v=>v.id===view.id));
        const comparison=await Shared.prismDocument.compareSavebackProof(proof,next,t.layout,meta);
        return (await Shared.prismDocument.verifyXYPredictionRecipeTransition(
          proof,next,t.layout,meta,origin,comparison))===null;
      };
      return Promise.all([
        check(p=>{p.activeDataViewId='raw';}),
        check(p=>{p.activeDataViewId=p.dataViews.activeViewId='missing-view';}),
        check((p,v)=>{v.sourceViewId='missing-source';}),
        check((p,v)=>{v.title+=' edited';})
      ]);
    });
    expect(rejected).toEqual([true,true,true,true]);
    for(const payloadMode of ['full','lite','adaptive']){
      const archive=await buildWorkspaceArchive(page,{scope:'workspace',snapshotKind:'document-snapshot',
        compression:'STORE',payloadMode});
      fs.writeFileSync(info.outputPath(profile+'-'+payloadMode+'.graph'),Buffer.from(archive.base64,'base64'));
      const cold=await browser.newContext({viewport:{width:1920,height:1080}});
      try{
        const reopened=await cold.newPage();
        await installLocalCdnOverrides(reopened);
        await reopened.goto(page.url(),{waitUntil:'domcontentloaded'});
        await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'scatter'});
        await waitForDocumentOpenComplete(reopened);
        const restoredOwner=(await owners(reopened)).find(item=>item.graphId===owner.graphId);
        await activate(reopened,restoredOwner);
        try{
          await expect.poll(async()=>(await read(reopened,restoredOwner.id)).current,{timeout:12000}).toBe(true);
        }catch(error){
          const diagnostic=await reopened.evaluate(id=>{
            const t=Main.session.workspaceState.tabs.find(t=>t.id===id);
            const o=Components.scatter.__testHooks.getSession(id),m=o.managers.dataViews;
            const v=m.getViews().find(v=>v.computationKey==='scatter:predictions');
            const record=Main.session.linkedDatasetStore.get(t.datasetId),raw=m.getView('raw');
            return {active:m.getActiveViewId(),analysis:m.getAnalysisViewId(),
              fit:o.state.stats.contextSignature?.length,precomputed:o.state.stats.precomputedSignature?.length,
              versions:[o.state.stats.contextVersion,o.state.stats.lastRunVersion],cache:o.cache.xyFit?.stats(),
              raw:[raw.revision,raw.data.length,raw.data[0]?.length],payload:[t.payload.data.length,t.payload.data[0]?.length],
              record:record&&[record.id,record.revision],binding:t.dataBindings?.[0]?.datasetId,
              receipt:Shared.dataViewPersistence.verifyXYPredictionArchiveReceipt(v),stale:v?.sourceDataStale,
              reportSource:v?.summary?.report?.sourceIdentity,reportRevision:v?.summary?.report?.sourceRevision,
              archiveFit:v?.summary?.archiveReceipt?.fitContextSignature?.length};
          },restoredOwner.id);
          await info.attach('cold-reopen-' + payloadMode + '-failure', {
            body: JSON.stringify(diagnostic, null, 2),
            contentType: 'application/json'
          });
          throw error;
        }
        const state=await read(reopened,restoredOwner.id);
        expect(state.proof).toBe(saved.proof);
        expect(state.settings).toEqual(saved.settings);
        expect(state.raw).toEqual(saved.raw);
        expect(state.fit).toBe(saved.fit);
        expect(state.view).toEqual(saved.view);
        expect(state.active).toBe(saved.active);
        expect(state.analysis).toBe(saved.analysis);
        expect(state.cache.misses).toBe(0);
        const replay=await reopened.evaluate(async()=>{
          const t=Main.session.getActiveTab(),d=Main.session.workspaceState.sourceDocuments[0];
          const p=await Main.prismDocuments.preflightSaveToPrism(Main.tabs.getSessionActionsContext(),
            {initiatingTabId:t.id,sourceId:d.sourceId,sourceGeneration:d.sourceGeneration});
          return {status:p.status,result:p.result,hash:p.prepared?.preflight.candidateHash};
        });
        expect(replay.status,JSON.stringify(replay.result)).toBe('ready');
        expect(replay.hash).toBe(receipt.hash);
      }finally{await cold.close();}
    }
    expect(fs.readFileSync(file)).toEqual(native.bytes);
  });
}


for(const profile of ['explicit-only','combined','unknown-only']){
  test('native prediction copy fresh import '+profile,async({page})=>{
    const key='GRAPHITIX_PRISM_PREDICTION_DESKTOP_ROOT';
    const dir=process.env[key];
    test.skip(externalFixtureUnavailable(key),externalSkipReason);
    test.setTimeout(150000);
    const file=path.join(dir,profile+'-graphitix-reopen.prism');
    const native=await nativeProject(file,'SIMPLE_LINEAR_REGRESSION');
    const a=native.analyses.find(item=>item.id==='9B5C2E3E-6C2F-4F8D-B835-FE7B1476BE2E');
    const params=Object.values(a.oracle.models)[0].value.model.parameters;
    await open(page,file);
    const owner=(await owners(page)).find(item=>item.type==='scatter'&&item.sourceId===a.sourceId
      &&item.graphId==='F1B583E5-1846-47FF-945B-1921D48280AE');
    await activate(page,owner);
    const read=()=>page.evaluate(id=>{
      const tab=Main.session.workspaceState.tabs.find(t=>t.id===id);
      const owner=Components.scatter.__testHooks.getSession(id),settings=tab.payload.config.stats.predictionSettings;
      const view=owner.managers.dataViews.getViews().find(v=>v.computationKey==='scatter:predictions');
      return {settings,report:view?.summary?.report,proof:tab.prismBinding.savebackProof?.xyPredictionDefinitionHash,
        current:Shared.statsInference.isXYPredictionOutputCurrent({owner,componentKey:'scatter',settings,
          fitSignature:owner.state.stats.contextSignature}),
        archiveVerified:Shared.dataViewPersistence.verifyXYPredictionArchiveReceipt(view)};
    },owner.id);
    await expect.poll(async()=>(await read()).current,{timeout:30000}).toBe(true);
    const state=await read();
    expect(state.settings.targets.map(t=>[t.direction,t.target])).toEqual([['forward',5],['inverse',1.5]]);
    expect(state.settings.includeUnknowns).toBe(profile!=='explicit-only');
    expect(state.report.outcomes).toHaveLength(profile==='explicit-only'?2:6);
    expect(state.report.status).toBe('ok');
    expect(state.archiveVerified).toBe(true);
    expect(state.proof).toMatch(/^[a-f0-9]{64}$/);
    const ciErrors=[];
    for(const row of state.report.outcomes){
      const slope=params.Slope.estimate,intercept=params['Y-intercept'].estimate;
      finiteNear(row.estimate,row.direction==='forward'?slope*row.target+intercept:(row.target-intercept)/slope,1e-8,'fresh prediction estimate');
      if(row.identity.kind==='explicit'){
        const result=params[row.direction==='forward'?'Y value when X':'X value when Y'];
        expect(row.confidenceSet.kind).toBe('bounded');
        finiteNear(row.estimate,result.estimate,1e-8,'native explicit estimate');
        ciErrors.push({direction:row.direction,actual:row.confidenceSet.intervals[0],expected:result.ci,
          errors:[Math.abs(row.confidenceSet.intervals[0].lower-result.ci.lower),Math.abs(row.confidenceSet.intervals[0].upper-result.ci.upper)]});
      }else expect(row.interval).toBe('none');
    }
    for(const row of ciErrors){
      for(const error of row.errors){
        expect(error, JSON.stringify(row)).toBeLessThanOrEqual(1e-8);
      }
    }
    expect(fs.readFileSync(file)).toEqual(native.bytes);
  });
}

test('native OLS unqualified display support edit blocks otherwise qualified copy',async({page})=>{
  const key='GRAPHITIX_PRISM_OLS_BAND_90_FIXTURE';
  test.skip(privateWitnessUnavailable(key),skipReason);
  test.setTimeout(180000);
  const file=process.env[key],native=await nativeProject(file,'SIMPLE_LINEAR_REGRESSION');
  await open(page,file);
  const matches=(await owners(page)).filter(t=>t.type==='scatter'&&t.sourceId===native.analyses[0].sourceId);
  expect(matches).toHaveLength(1);
  const owner=matches[0];await activate(page,owner);
  const root=page.locator('#scatterPage:not([hidden])');
  const statsTab=root.getByRole('tab',{name:'Statistics',exact:true});
  if(await statsTab.count()) await statsTab.click();
  const level=root.locator('#scatterCurveConfidenceLevel');
  await expect(level).toHaveValue('90');
  await level.fill('95');await level.press('Tab');
  await expect(root.locator('#scatterComputeStats')).toBeEnabled({timeout:20000});
  await root.locator('#scatterComputeStats').click();
  await expect(root.locator('#scatterStatsStatus')).toContainText('Statistics up to date.',{timeout:35000});
  const preflight=()=>page.evaluate(async()=>{
    const t=Main.session.getActiveTab(),d=Main.session.workspaceState.sourceDocuments[0];
    const p=await Main.prismDocuments.preflightSaveToPrism(Main.tabs.getSessionActionsContext(),
      {initiatingTabId:t.id,sourceId:d.sourceId,sourceGeneration:d.sourceGeneration});
    return {status:p.status,result:p.result,hash:p.prepared?.preflight.candidateHash};
  });
  const baseline=await preflight();
  expect(baseline.status,JSON.stringify(baseline.result)).toBe('ready');
  expect(baseline.hash).toBeTruthy();
  const fit=(await scatterStats(page,owner.id)).regression;
  await root.getByRole('tab',{name:'Format',exact:true}).click();
  const range=root.getByLabel('Regression curve range',{exact:true});
  await expect(range).toBeVisible();
  await expect(range).toHaveValue('fitted');
  await range.selectOption('custom');
  await root.getByLabel('Curve range minimum X',{exact:true}).fill('1.25');
  await root.getByLabel('Curve range maximum X',{exact:true}).fill('2.75');
  await root.getByRole('button',{name:'Apply regression curve range',exact:true}).click();
  await expect.poll(()=>page.evaluate(id=>Components.scatter.getPayload({tabId:id}).config.overlayStyles.displaySupport,owner.id))
    .toEqual({mode:'custom',minX:1.25,maxX:2.75});
  await activate(page,owner);
  expect((await scatterStats(page,owner.id)).regression).toEqual(fit);
  const blocked=await preflight();
  expect(blocked.status).toBe('blocked');
  expect(blocked.result.savePolicy).toBe('blocked-unsupported');
  expect(JSON.stringify(blocked.result)).toContain('displaySupport');
  expect(blocked.hash).toBeUndefined();
  await range.selectOption('fitted');
  await expect.poll(()=>page.evaluate(id=>Components.scatter.getPayload({tabId:id}).config.overlayStyles.displaySupport,owner.id))
    .toEqual({mode:'fitted'});
  await activate(page,owner);
  const restored=await preflight();
  expect(restored.status,JSON.stringify(restored.result)).toBe('ready');
  expect(restored.hash).toBe(baseline.hash);
  expect(fs.readFileSync(file)).toEqual(native.bytes);
});
