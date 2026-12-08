'use strict';
const fs = require('node:fs');
const path = require('node:path');
const JSZip = require('jszip');
const { test, expect } = require('@playwright/test');
const { privateWitnessUnavailable } = require('../helpers/privateWitness');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const { waitForOwnerReady } = require('../../test-support/readiness');

// These tests exercise the normal mounted import, not the numerical engine in
// isolation. No Calculate button, forced draw, result injection or explicit
// computation is allowed. Native results are test-only independent oracles.
const skipReason = '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires native numerical witness';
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
    await page.locator('.workspace-tab[data-tab-id="'+owner.id+'"]').click();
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
  await openComponentFromWelcome(page,{type:'line',pageId:'linePage'},{first:true});
  const ownerId=await page.evaluate(()=>Main.session.getActiveTab().id);
  // This is the ordinary source-table-only selection, not a forced fit
  // or a relabelled native Scatter graph. No native graph is claimed.
  const input=page.locator('#lineFile');
  await input.evaluate((element,id)=>{
    element.dataset.prismTableId=id;
    element.dataset.prismTableOnly='true';
    element.dataset.suppressPrismBatch='true';
  },a.sourceId);
  await input.setInputFiles(file);
  await page.waitForFunction(({id,sheetId})=>{
    const t=Main.session.workspaceState.tabs.find(tab=>tab.id===id);
    return t?.type==='line' && t.prismBinding?.dataSheetId===sheetId && !t.prismBinding.graphId;
  },{id:ownerId,sheetId:a.sourceId},{timeout:90000});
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

test('calculated native ROC publishes AUC, CI and p-value automatically for every independent curve',async({page})=>{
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
  const verify=async()=>{
    for(const {a,graphId} of witnesses){
      const owner=(await owners(page)).find(t=>t.graphId===graphId);
      expect(owner?.type,graphId).toBe('roc');
      expect(owner.sourceId).toBe(a.sourceId);
      await activate(page,owner);
      const read=()=>page.evaluate(id=>{
        const session=Components.roc.__testHooks.getSession(id,{create:false});
        const estimates=Components.roc.__testHooks.currentCurveEstimates(session);
        const stat=estimates?.curves?.[0];
        const payload=Components.roc.getPayload({tabId:id});
        const inference=payload.stats?.singleCurveInference?.curves?.[0]?.aucUncertainty;
        return {stat,inference,estimates,savedEstimates:payload.stats?.curveEstimates};
      },owner.id);
      await expect.poll(async()=>{const r=await read();return Number.isFinite(r.inference?.pValue)&&Number.isFinite(r.stat?.aucCiLow);},{timeout:30000}).toBe(true);
      const {stat,inference,estimates,savedEstimates}=await read(),expected=a.oracle.aucTest;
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
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'automatic-native-roc-numerical-reopen'});
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'roc'});
  await waitForDocumentOpenComplete(page);
  await verify();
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
