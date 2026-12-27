const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const Zip = require('../../libs/jszip.min.js');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { externalFixtureUnavailable } = require('../helpers/privateWitness');
const { waitForOwnerReady } = require('../../test-support/readiness');

const analysisId = 'F2222222-3333-4444-8555-666666666666';
const fixturePath = path.join(__dirname,
  '../../__tests__/fixtures/prism-binary/v10/controlled/individual-baseline-bar.prism');

async function makeFixture({
  unrelatedPosition = 'trailing', calculated = false, secondGraph = false, selectedUnpairedTTest = false
} = {}){
  const zip = await Zip.loadAsync(fs.readFileSync(fixturePath));
  const read = async name => JSON.parse(await zip.file(name).async('string'));
  const document = await read('document.json');
  const sheetId = document.sheets.data[0];
  const sheetPath = `data/sheets/${sheetId}/sheet.json`;
  const sheet = await read(sheetPath);
  const tableId = sheet.table.uid;
  const dataSets = sheet.table.dataSets.map(String);
  if(sheet.table.format !== 'column' || sheet.table.dataFormat !== 'y_single' || dataSets.length < 3){
    throw new Error('The controlled Prism fixture must have at least three ordinary Y columns.');
  }
  const csvPath = `data/tables/${tableId}/data.csv`;
  const sourceRows = unrelatedPosition === 'leading'
    ? ['90,1,4', '91,2,5', '92,3,6']
    : (unrelatedPosition === 'intermediate'
      ? ['1,90,4', '2,91,5', '3,92,6']
      : ['1,4,90', '2,5,91', '3,6,92']);
  zip.file(csvPath, sourceRows.join('\n'));
  for(const id of dataSets){
    const setPath = `data/sets/${id}.json`;
    const dataSet = await read(setPath);
    dataSet.replicates.forEach(replicate => { replicate.lastRow = 2; });
    zip.file(setPath, JSON.stringify(dataSet));
  }
  const analysisDataSets = unrelatedPosition === 'leading'
    ? dataSets.slice(1, 3)
    : (unrelatedPosition === 'intermediate' ? [dataSets[0], dataSets[2]] : dataSets.slice(0, 2));
  const sourceLabels = await Promise.all(analysisDataSets.map(async id =>
    (await read(`data/sets/${id}.json`)).title));
  document.sheets.analyses = [analysisId];
  if(secondGraph){
    const original = `graphs/${document.sheets.graphs[0]}`;
    const uid = 'F2222222-3333-4444-8555-777777777777';
    const graph = await read(`${original}/sheet.json`);
    zip.file(`graphs/${uid}/sheet.json`, JSON.stringify({ ...graph, uid, fenID: 1, title: 'Second graph' }));
    zip.file(`graphs/${uid}/data.bin`, await zip.file(`${original}/data.bin`).async('nodebuffer'));
    document.sheets.graphs.push(uid);
  }
  zip.file('document.json', JSON.stringify(document));
  zip.file(`analyses/${analysisId}/sheet.json`, JSON.stringify({
    uid: analysisId,
    title: selectedUnpairedTTest ? 'Selected unpaired t test' : 'Independent two-group Mann-Whitney test',
    analysisClass: 'T_TESTS_AND_NONPARAMETRIC',
    isAllDataAnalyzed: !selectedUnpairedTTest,
    isCalculated: calculated,
    inputSheets: [{ uid: sheetId }],
    inputDataSets: analysisDataSets.map(uid => ({ uid }))
  }));
  zip.file(`analyses/${analysisId}/parameters.json`, JSON.stringify({
    $id: 'analyses/two_sample_tests/parameters.schema.json',
    content: {
      experimentalDesign: selectedUnpairedTTest ? 'UNPAIRED_T_TEST' : 'MANN_WHITNEY_TEST',
      ...(selectedUnpairedTTest ? { graph: { confidenceInterval: true } } : {}),
      options: {
        pValueTailType: 'P_VALUE_TWO_TAILED',
        significanceLevel: 0.05,
        swapDirection: selectedUnpairedTTest
      }
    }
  }));
  return {
    bytes: await zip.generateAsync({ type: 'nodebuffer' }),
    sheetId,
    dataSets,
    analysisDataSets,
    sourceLabels
  };
}

async function openApp(page){
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  page.on('dialog', dialog => dialog.accept());
}

async function importOwner(page, bytes, index){
  if(index) await page.locator('#addWorkspaceTab').click();
  await page.locator('#welcomeGraphFileInput').setInputFiles({
    name: `mw-owner-${index}.prism`, mimeType: 'application/octet-stream', buffer: bytes
  });
  await expect.poll(() => page.evaluate(() => Main.session.getActiveTab()?.type)).toBe('box');
  const id = await page.evaluate(() => Main.session.getActiveTab().id);
  await waitForOwnerReady(page, {
    type: 'box', expectedTabId: id, requireMountedRoot: true,
    requirePublished: true, requireIdle: true
  });
  try{await expect.poll(() => page.evaluate(({ id, analysisId }) => {
    const owner = Components.box.__testHooks.getSession(id, { create: false });
    const tab = Main.session.workspaceState.tabs.find(item => item.id === id);
    return {selected:owner?.state?.prismImportedAnalysisId,bound:!!tab?.prismBinding?.sourceId};
  }, { id, analysisId })).toEqual({selected:analysisId,bound:true});}catch(error){
    fs.writeFileSync(test.info().outputPath('import-owner.json'),JSON.stringify(await ownerSnapshot(page,id),null,2));
    throw error;
  }
  await expect(page.locator('#boxPage:not([hidden]) #boxStatsFamily')).toHaveValue('nonparametric');
  await expect(page.locator('#boxPage:not([hidden]) #boxStatsDesign')).toHaveValue('unpaired');
  await expect(page.locator('#boxPage:not([hidden]) #boxStatsTestChoice')).toHaveValue('mannWhitney');
  await expect(page.getByLabel('Rank p-values')).toHaveValue('exact');
  await expect(page.getByLabel('Hypothesis')).toHaveValue('two-sided');
  return {
    id,
    sourceId: await page.evaluate(ownerId => Main.session.workspaceState.tabs
      .find(item => item.id === ownerId).prismBinding.sourceId, id)
  };
}

function exactUntiedOracle(a, b){
  const observed = a.reduce((sum, value) => sum + b.filter(other => value > other).length, 0);
  const n = a.length + b.length;
  const choose = (total, count) => {
    let result = 1;
    for(let index = 1; index <= count; index += 1) result = result * (total - index + 1) / index;
    return Math.round(result);
  };
  const uValues = [];
  const enumerate = (next, chosen) => {
    if(chosen.length === a.length){
      uValues.push(chosen.reduce((sum, rank) => sum + rank, 0) - a.length * (a.length + 1) / 2);
      return;
    }
    for(let rank = next; rank <= n - (a.length - chosen.length) + 1; rank += 1){
      enumerate(rank + 1, [...chosen, rank]);
    }
  };
  enumerate(1, []);
  const lower = uValues.filter(value => value <= observed).length;
  const upper = uValues.filter(value => value >= observed).length;
  return { u: observed, p: Math.min(1, 2 * Math.min(lower, upper) / choose(n, a.length)) };
}

async function ownerSnapshot(page, id){
  return page.evaluate(({ id, analysisId }) => {
    const owner = Components.box.__testHooks.getSession(id, { create: false });
    const state = owner?.state || {};
    const tab = Main.session.workspaceState.tabs.find(item => item.id === id);
    const hot = owner?.managers?.hot;
    const matrix = hot?.getData?.() || null;
    const annotation = state.results?.annotationModel || null;
    const report = state.results?.report || null;
    const resultSection = report?.figureSummary?.sections?.find(section => section.key === 'results');
    const overallResult = resultSection?.rows?.find(row => Array.isArray(row.valueParts)
      && row.valueParts.some(value => typeof value === 'string' && /\bU\s*=/.test(value))) || null;
    const valueParts = Array.isArray(overallResult?.valueParts) ? overallResult.valueParts : [];
    const pValue = valueParts.find(value => value && typeof value === 'object' && value.type === 'pValue');
    const statisticText = valueParts.filter(value => typeof value === 'string').join('');
    return {
      sourceId: tab?.prismBinding?.sourceId || null,
      binding: tab?.prismBinding || null,
      analysisId: state.prismImportedAnalysisId || null,
      definition: state.prismAnalyses?.find(item => item.id === analysisId) || null,
      bridge: state.prismAnalysisBridge || null,
      stats: state.stats || null,
      selectedColumns: state.selection?.selectedCols || null,
      // Source signatures compare every cell and its type while excluding the
      // grid's placeholder padding, which is not part of archive data.
      sourceContentSignature: Shared.hot.computeSourceContentSignature(matrix),
      exclusions: tab?.payload?.exclusions || null,
      signature: owner?.cache?.statsContext?.signature || state.statsContextSignature || null,
      resultSignature: state.results?.signature || null,
      annotation,
      report,
      overallResult: overallResult ? { label: overallResult.label, statisticText, pValue: pValue?.value ?? null } : null
    };
  }, { id, analysisId });
}

async function calculate(page, id, expected, labels){
  await page.locator('#boxPage:not([hidden]) #boxComputeStats').click();
  await expect.poll(async () => {
    const current = await ownerSnapshot(page, id);
    const status = await page.locator('#boxPage:not([hidden]) #boxStatsStatus').textContent();
    return status.includes('Statistics up to date.')
      && current.annotation?.pairs?.[0]?.p === expected.p;
  }, { timeout: 60_000 }).toBe(true);
  const after = await ownerSnapshot(page, id);
  const resultsText = await page.locator('#boxPage:not([hidden]) #statsResults').innerText();
  expect(after.signature).toBeTruthy();
  expect(after.resultSignature).toBe(after.signature);
  expect(after.annotation?.signature).toBe(after.signature);
  expect(after.annotation?.pairs).toHaveLength(1);
  expect(after.annotation.pairs[0].p).toBe(expected.p);
  expect(after.overallResult?.label).toContain(labels[0]);
  expect(after.overallResult?.label).toContain(labels[1]);
  expect(after.overallResult.statisticText).toMatch(new RegExp(`\\bU\\s*=\\s*${expected.u}\\b`));
  expect(after.overallResult.pValue).toBe(expected.p);
  expect(resultsText).toMatch(/Mann[–-]Whitney/i);
  expect(resultsText).toContain(String(expected.u));
  expect(resultsText).toMatch(new RegExp(`(?:p|P)[^\\d]{0,16}${expected.p}`));
  return { after, resultsText };
}

test('calculated native Mann-Whitney starts on both graphs during batch import', async ({ page }) => {
  test.setTimeout(60_000);
  const fixture = await makeFixture({ calculated: true, secondGraph: true });
  await openApp(page);
  await page.locator('#welcomeGraphFileInput').setInputFiles({
    name: 'calculated-two-graphs.prism', mimeType: 'application/octet-stream', buffer: fixture.bytes
  });
  const expected = exactUntiedOracle([1, 2, 3], [4, 5, 6]);
  await expect.poll(() => page.evaluate(() => {
    const workspace = Main.session.workspaceState;
    if(workspace.prismImportOperation) return [];
    return workspace.tabs.filter(tab => tab.type === 'box' && tab.prismBinding).map(tab => tab.id);
  }), { timeout: 30_000 }).toHaveLength(2);
  const ids = await page.evaluate(() => Main.session.workspaceState.tabs.filter(tab => tab.type === 'box').map(tab => tab.id));
  for(const id of ids){
    await expect.poll(async () => (await ownerSnapshot(page, id)).overallResult?.pValue).toBe(expected.p);
    await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${id}"]`).click();
    await expect(page.locator('#boxPage:not([hidden]) #statsResults')).toContainText(/Mann[–-]Whitney/i);
  }
});

test('a calculated Prism t test keeps its selected columns when estimation output is requested', async ({ page }) => {
  test.setTimeout(60_000);
  const fixture = await makeFixture({ calculated: true, selectedUnpairedTTest: true });
  await openApp(page);
  await page.locator('#welcomeGraphFileInput').setInputFiles({
    name: 'selected-unpaired-t-test.prism', mimeType: 'application/octet-stream', buffer: fixture.bytes
  });
  // Import completion and statistical result admission are separate conditions.
  await expect.poll(() => page.evaluate(() => {
    const workspace = Main.session.workspaceState;
    return !workspace.prismImportOperation && !!Main.session.getActiveTab()?.prismBinding;
  }), { timeout: 30_000 }).toBe(true);
  await expect.poll(() => page.evaluate(() => {
    const tab = Main.session.getActiveTab();
    if(!tab?.prismBinding || Main.session.workspaceState.prismImportOperation) return null;
    const { state } = Components.box.__testHooks.getSession(tab.id);
    return {
      columns: state.selection.selectedCols,
      contrast: state.stats.statsContrastColumns,
      pair: state.results.annotationModel?.pairs?.[0] ?? null
    };
  })).toEqual({ columns: [0, 1], contrast: [1, 0],
    pair: expect.objectContaining({ ai: 1, bi: 0, p: expect.closeTo(0.02131164113, 9) }) });
  await expect(page.locator('#boxStatsTestChoice')).toHaveValue('classic');
  await expect(page.locator('#statsResults')).toContainText(/Unpaired t[- ]test/i);
});

test('calculated private t-test imports automatically on its source graph',async({page})=>{
  const file=process.env.GRAPHITIX_PRISM_USER_TTEST_FIXTURE;
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_USER_TTEST_FIXTURE',file),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Requires user native t-test witness');
  test.setTimeout(80000);
  const bytes=fs.readFileSync(file);
  const zip=await Zip.loadAsync(bytes);
  const read=async n=>JSON.parse(await zip.file(n).async('string'));
  const document=await read('document.json');
  const native=await read('analyses/'+document.sheets.analyses[0]+'/sheet.json');
  const result=await read('analyses/'+native.uid+'/results.json');
  expect(native.isCalculated).toBe(true);
  expect(native.inputDataSets.map(d=>d.title)).toEqual(['Untreated','Placebo']);
  const p=result.content.unpairedTTestModel.unpairedTTest.pValue.value;
  await openApp(page);
  await page.locator('#welcomeGraphFileInput').setInputFiles(file);
  await expect.poll(()=>page.evaluate(()=>!Main.session.workspaceState.prismImportOperation
    && Main.session.workspaceState.tabs.some(t=>t.type==='box'&&!!t.prismBinding)),{timeout:60000}).toBe(true);
  const id=await page.evaluate(()=>Main.session.workspaceState.tabs.find(t=>t.type==='box'&&t.prismBinding).id);
  await expect.poll(()=>page.evaluate(({id,aid})=>{
    const owner=Components.box.__testHooks.getSession(id,{create:false});
    const tab=Main.session.workspaceState.tabs.find(t=>t.id===id);
    return {selected:owner.state.prismImportedAnalysisId,columns:owner.state.selection.selectedCols,
      contrast:owner.state.stats.statsContrastColumns,p:owner.state.results.annotationModel?.pairs?.[0]?.p??null,
      saved:tab.payload?.config?.stats?.lastRunVersion>0,proof:!!tab.prismBinding.savebackProof};
  },{id,aid:native.uid}),{timeout:20000}).toEqual({selected:native.uid,columns:[0,1],contrast:[1,0],
    p:expect.closeTo(p,8),saved:true,proof:true});
  await expect(page.locator('#boxPage:not([hidden]) #statsResults')).toContainText(/Unpaired t[- ]test/i);
  expect(fs.readFileSync(file)).toEqual(bytes);
});

test('native Mann-Whitney uses visible Box controls, owner data and exclusions through fresh .graph reopen', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const fixture = await makeFixture();
  await openApp(page);
  const owners = [
    await importOwner(page, fixture.bytes, 0),
    await importOwner(page, fixture.bytes, 1)
  ];
  expect(fixture.dataSets.slice(0, 2)).toHaveLength(2);

  const initial = exactUntiedOracle([1, 2, 3], [4, 5, 6]);
  expect(initial).toEqual({ u: 0, p: 0.1 });
  expect((await ownerSnapshot(page, owners[1].id)).overallResult).toBeNull();
  const siblingCalculation = await calculate(page, owners[1].id, initial, fixture.sourceLabels);
  const siblingBaseline = siblingCalculation.after;

  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${owners[0].id}"]`).click();
  await waitForOwnerReady(page, {
    type: 'box', expectedTabId: owners[0].id, requireMountedRoot: true,
    requirePublished: true, requireIdle: true
  });
  const { after: baseline } = await calculate(page, owners[0].id, initial, fixture.sourceLabels);
  expect(baseline.definition.nativeDescriptor.sheet.inputDataSets.map(item => item.uid))
    .toEqual(fixture.analysisDataSets);
  expect(baseline.selectedColumns).toEqual([0, 1]);
  expect(baseline.bridge.datasetIds).toEqual(fixture.analysisDataSets);
  expect(baseline.stats.statsResamplingMode).toBe('exact');
  expect(baseline.stats.statsAlternative).toBe('two-sided');
  expect(siblingBaseline.signature).toBeTruthy();

  await page.evaluate(id=>Components.box.__testHooks.getSession(id).managers.hot
    .setDataAtCell(1,0,'4','e2e-tied-source'),owners[0].id);
  await expect.poll(async()=>(await ownerSnapshot(page,owners[0].id)).signature).not.toBe(baseline.signature);
  await page.locator('#boxComputeStats').click();
  await expect(page.locator('#boxStatsStatus')).toContainText('requires its original, numerically valid source observations');
  await page.evaluate(id=>Components.box.__testHooks.getSession(id).managers.hot
    .setDataAtCell(1,0,'1','e2e-restore-source'),owners[0].id);
  await calculate(page,owners[0].id,initial,fixture.sourceLabels);

  await page.evaluate(id => {
    Components.box.__testHooks.getSession(id, { create: false }).managers.hot
      .setDataAtCell(3, 0, '7', 'e2e-source-edit');
  }, owners[0].id);
  await expect.poll(async () => (await ownerSnapshot(page, owners[0].id)).signature)
    .not.toBe(baseline.signature);
  expect((await ownerSnapshot(page, owners[0].id)).resultSignature).not.toBe(baseline.signature);
  const edited = exactUntiedOracle([1, 2, 7], [4, 5, 6]);
  expect(edited.p).not.toBe(initial.p);
  const editResult = await calculate(page, owners[0].id, edited, fixture.sourceLabels);

  await page.evaluate(id => Components.box.__testHooks.getSession(id, { create: false }).managers.hot
    .applyExclusions({ rows: [1], cols: [], cells: [] }, { silent: false, source: 'e2e-row-exclusion' }), owners[0].id);
  await expect.poll(async () => (await ownerSnapshot(page, owners[0].id)).signature)
    .not.toBe(editResult.after.signature);
  const rowExcluded = exactUntiedOracle([2, 7], [5, 6]);
  const rowResult = await calculate(page, owners[0].id, rowExcluded, fixture.sourceLabels);

  await page.evaluate(id => Components.box.__testHooks.getSession(id, { create: false }).managers.hot
    .applyExclusions({ rows: [], cols: [], cells: [[2, 0]] }, { silent: false, source: 'e2e-cell-exclusion' }), owners[0].id);
  await expect.poll(async () => (await ownerSnapshot(page, owners[0].id)).signature)
    .not.toBe(rowResult.after.signature);
  const cellExcluded = exactUntiedOracle([1, 7], [4, 5, 6]);
  const cellResult = await calculate(page, owners[0].id, cellExcluded, fixture.sourceLabels);

  await page.evaluate(id=>Components.box.__testHooks.getSession(id).managers.hot
    .applyExclusions({rows:[],cols:[0],cells:[]},{silent:false,source:'e2e-selected-column-exclusion'}),owners[0].id);
  await expect.poll(async()=>(await ownerSnapshot(page,owners[0].id)).signature).not.toBe(cellResult.after.signature);
  await page.locator('#boxComputeStats').click();
  await expect(page.locator('#boxStatsStatus')).toContainText('requires its original, numerically valid source observations');

  await page.evaluate(id => Components.box.__testHooks.getSession(id, { create: false }).managers.hot
    .applyExclusions({ rows: [], cols: [2], cells: [] }, { silent: false, source: 'e2e-unrelated-column-exclusion' }), owners[0].id);
  await expect.poll(async () => (await ownerSnapshot(page, owners[0].id)).signature)
    .not.toBe(cellResult.after.signature);
  const columnExcluded = await calculate(page, owners[0].id, edited, fixture.sourceLabels);
  expect(columnExcluded.after.annotation.pairs[0].p).toBe(edited.p);
  expect(columnExcluded.after.signature).not.toBe(cellResult.after.signature);

  const editedOwner = await ownerSnapshot(page, owners[0].id);
  expect(await ownerSnapshot(page, owners[1].id)).toEqual(siblingBaseline);
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${owners[1].id}"]`).click();
  await waitForOwnerReady(page, {
    type: 'box', expectedTabId: owners[1].id, requireMountedRoot: true,
    requirePublished: true, requireIdle: true
  });
  await expect(page.locator('#boxPage:not([hidden]) #boxStatsTestChoice')).toHaveValue('mannWhitney');
  await expect(page.locator('#boxPage:not([hidden]) #statsResults')).toContainText(String(initial.p));
  await expect(page.locator('#boxPage:not([hidden]) #statsResults')).toContainText(String(initial.u));
  expect(await page.locator('#boxPage:not([hidden]) #statsResults').innerText())
    .toBe(siblingCalculation.resultsText);
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${owners[0].id}"]`).click();
  await waitForOwnerReady(page, {
    type: 'box', expectedTabId: owners[0].id, requireMountedRoot: true,
    requirePublished: true, requireIdle: true
  });
  const archive = await page.evaluate(async () => {
    const blob = await Main.sessionActions.buildWorkspaceArchiveBlob(
      Main.tabs.getSessionActionsContext(), { scope: 'workspace' });
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  fs.writeFileSync(test.info().outputPath('mw-owners.graph'),Buffer.from(archive));
  fs.writeFileSync(test.info().outputPath('before-reopen.json'),JSON.stringify({editedOwner,siblingBaseline},null,2));
  await page.close();

  const reopened = await browser.newPage();
  try{
    await openApp(reopened);
    await reopened.locator('#workspaceSessionInput').setInputFiles({
      name: 'mw-owner-lifecycle.graph', mimeType: 'application/octet-stream', buffer: Buffer.from(archive)
    });
    await expect.poll(() => reopened.evaluate(() =>
      Main.session.workspaceState.tabs.filter(tab => !tab.isWelcome).length)).toBe(2);
    for(const [index, prior] of owners.entries()){
      const id = await reopened.evaluate(sourceId => Main.session.workspaceState.tabs
        .find(tab => tab.prismBinding?.sourceId === sourceId)?.id, prior.sourceId);
      expect(id).toBeTruthy();
      await reopened.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${id}"]`).click();
      await waitForOwnerReady(reopened, {
        type: 'box', expectedTabId: id, requireMountedRoot: true,
        requirePublished: true, requireIdle: true
      });
      const restored = await ownerSnapshot(reopened, id);
      fs.writeFileSync(test.info().outputPath(`restored-${index}.json`),JSON.stringify(restored,null,2));
      expect(restored.analysisId).toBe(analysisId);
      await expect(reopened.locator('#boxPage:not([hidden]) #boxStatsFamily')).toHaveValue('nonparametric');
      await expect(reopened.locator('#boxPage:not([hidden]) #boxStatsDesign')).toHaveValue('unpaired');
      await expect(reopened.locator('#boxPage:not([hidden]) #boxStatsTestChoice')).toHaveValue('mannWhitney');
      await expect(reopened.getByLabel('Rank p-values')).toHaveValue('exact');
      if(index === 0){
        expect(restored.stats).toEqual(editedOwner.stats);
        expect(restored.definition).toEqual(editedOwner.definition);
        expect(restored.bridge).toEqual(editedOwner.bridge);
        expect(restored.binding).toEqual(editedOwner.binding);
        expect(restored.sourceContentSignature).toBe(editedOwner.sourceContentSignature);
        expect(restored.exclusions).toEqual(editedOwner.exclusions);
        expect(restored.signature).toBe(editedOwner.signature);
        expect(restored.resultSignature).toBe(editedOwner.resultSignature);
        expect(restored.annotation).toEqual(editedOwner.annotation);
        expect(restored.report).toEqual(editedOwner.report);
        expect(restored.overallResult).toEqual(editedOwner.overallResult);
        expect(await reopened.locator('#boxPage:not([hidden]) #statsResults').innerText())
          .toBe(columnExcluded.resultsText);
      }else{
        expect(restored).toEqual(siblingBaseline);
      }
    }
    if(process.env.PRISM_MW_CERT_OUTPUT){
      const output = path.resolve(process.env.PRISM_MW_CERT_OUTPUT);
      fs.mkdirSync(output, { recursive: true });
      fs.writeFileSync(path.join(output, 'synthetic-mw-source.prism'), fixture.bytes);
      fs.writeFileSync(path.join(output, 'mw-owner-lifecycle.graph'), Buffer.from(archive));
      fs.writeFileSync(path.join(output, 'browser-receipt.json'), JSON.stringify({
        schemaVersion: 1,
        passed: true,
        scope: 'Synthetic parameter-only exact untied MW import, visible controls, normal Calculate, independent finite oracle, HOT edit/exclusions, same-type owner isolation and fresh-page .graph reopen.',
        analysisId,
        sourceSheetId: fixture.sheetId,
        sourceDataSets: fixture.analysisDataSets,
        expected: { initial, edited, rowExcluded, cellExcluded },
        owners
      }, null, 2));
    }
  }finally{
    await reopened.close();
  }
});

// Native-bound column changes require an atomic source/owner/writer identity
// transaction. Until GTX-065 is completed, admission must reject them without
// moving the displayed grid, source coordinates, or any analysis state.
async function assertRejectedNativeColumnMove(page, ownerId, from, to){
  const before = await ownerSnapshot(page, ownerId);
  const move = await page.evaluate(({ownerId,from,to}) => {
    const manager = Components.box.__testHooks.getSession(ownerId, {create:false}).managers.hot;
    const displayed = () => manager.gridApi.getAllDisplayedColumns().map(column => column.getColId());
    const before = displayed();
    const order = Array.from({length:manager.countCols()}, (_,index)=>index);
    order.splice(to,0,order.splice(from,1)[0]);
    const accepted = manager.applyColumnOrder(order, {reason:'e2e-native-source-column-reorder'});
    return {accepted,before,after:displayed()};
  },{ownerId,from,to});
  expect(move.accepted).toBe(false);
  expect(move.after).toEqual(move.before);
  const after = await ownerSnapshot(page, ownerId);
  expect(after.sourceContentSignature).toBe(before.sourceContentSignature);
  expect(after.binding).toEqual(before.binding);
  expect(after.selectedColumns).toEqual(before.selectedColumns);
  expect(after.stats.statsContrastColumns).toEqual(before.stats.statsContrastColumns);
  expect(after.analysisId).toBe(before.analysisId);
  expect(after.annotation).toEqual(before.annotation);
  expect(after.resultSignature).toBe(before.resultSignature);
}

test('native source-column inputs survive an unrelated leading exclusion and reject a missing selected group', async ({ page }) => {
  test.setTimeout(90_000);
  const fixture = await makeFixture({ unrelatedPosition: 'leading' });
  await openApp(page);
  const owner = await importOwner(page, fixture.bytes, 0);
  const expected = exactUntiedOracle([1, 2, 3], [4, 5, 6]);
  const initial = await ownerSnapshot(page, owner.id);
  expect(initial.selectedColumns).toEqual([1, 2]);
  await page.evaluate(id => Components.box.__testHooks.getSession(id, { create: false }).managers.hot
    .applyExclusions({ rows: [], cols: [0], cells: [] }, { silent: false, source: 'e2e-leading-unrelated-column-exclusion' }), owner.id);
  const unrelatedExcluded = await calculate(page, owner.id, expected, fixture.sourceLabels);
  expect(unrelatedExcluded.after.selectedColumns).toEqual([1, 2]);
  await page.evaluate(id => Components.box.__testHooks.getSession(id, { create: false }).managers.hot
    .applyExclusions({ rows: [], cols: [], cells: [] }, { silent: false, source: 'e2e-clear-leading-unrelated-exclusion' }), owner.id);
  await calculate(page, owner.id, expected, fixture.sourceLabels);
  await assertRejectedNativeColumnMove(page, owner.id, 0, 2);
  const unchanged = await calculate(page, owner.id, expected, fixture.sourceLabels);
  expect(unchanged.after.selectedColumns).toEqual([1, 2]);

  await page.evaluate(id => Components.box.__testHooks.getSession(id, { create: false }).managers.hot
    .applyExclusions({ rows: [], cols: [1], cells: [] }, { silent: false, source: 'e2e-selected-source-column-exclusion' }), owner.id);
  await page.locator('#boxComputeStats').click();
  await expect(page.locator('#boxStatsStatus')).toContainText('requires its original, numerically valid source observations');
  expect((await ownerSnapshot(page, owner.id)).analysisId).toBe(analysisId);
});

test('native source identities survive an intermediate exclusion and rejected source reorders', async ({ page }) => {
  test.setTimeout(90_000);
  const fixture = await makeFixture({ unrelatedPosition: 'intermediate' });
  await openApp(page);
  const owner = await importOwner(page, fixture.bytes, 0);
  const expected = exactUntiedOracle([1, 2, 3], [4, 5, 6]);
  expect((await ownerSnapshot(page, owner.id)).selectedColumns).toEqual([0, 2]);
  await page.evaluate(id => Components.box.__testHooks.getSession(id, { create: false }).managers.hot
    .applyExclusions({ rows: [], cols: [1], cells: [] }, { silent: false, source: 'e2e-intermediate-unrelated-column-exclusion' }), owner.id);
  await calculate(page, owner.id, expected, fixture.sourceLabels);
  await page.evaluate(id => Components.box.__testHooks.getSession(id, { create: false }).managers.hot
    .applyExclusions({ rows: [], cols: [], cells: [] }, { silent: false, source: 'e2e-clear-intermediate-unrelated-exclusion' }), owner.id);
  const baseline = await calculate(page, owner.id, expected, fixture.sourceLabels);
  await assertRejectedNativeColumnMove(page, owner.id, 1, 2);
  await assertRejectedNativeColumnMove(page, owner.id, 2, 4);
  const after = await calculate(page, owner.id, expected, fixture.sourceLabels);
  expect(after.after.selectedColumns).toEqual([0, 2]);
  expect(after.after.signature).toBe(baseline.after.signature);
});

test('ordinary reference and custom-pair settings map physical source columns after an unrelated exclusion', async ({ page }) => {
  test.setTimeout(90_000);
  const fixture = await makeFixture({ unrelatedPosition: 'leading' });
  await openApp(page);
  const owner = await importOwner(page, fixture.bytes, 0);
  const expected = exactUntiedOracle([1, 2, 3], [4, 5, 6]);
  await page.evaluate(id => Components.box.__testHooks.getSession(id, { create: false }).managers.hot
    .applyExclusions({ rows: [], cols: [0], cells: [] }, { silent: false, source: 'e2e-ordinary-unrelated-exclusion' }), owner.id);
  await calculate(page, owner.id, expected, fixture.sourceLabels);
  await page.locator('#boxAnalysisRecipeSelect').selectOption('ordinary');
  await page.locator('#boxStatsScope').selectOption('custom');
  await page.locator('[data-box-stats-control="custom-pairs"]').fill('1-2');
  await page.locator('#boxComputeStats').click();
  await expect.poll(async () => (await ownerSnapshot(page, owner.id)).annotation?.pairs?.[0]?.p)
    .toBe(expected.p);
  expect((await ownerSnapshot(page, owner.id)).selectedColumns).toEqual([1, 2]);

  await page.locator('#boxStatsScope').selectOption('reference');
  await page.getByLabel('Reference', { exact: true }).selectOption('1');
  await page.locator('#boxComputeStats').click();
  await expect.poll(async () => (await ownerSnapshot(page, owner.id)).annotation?.pairs?.[0]?.p)
    .toBe(expected.p);
});

test('native analysis selection admits recipe, Raw source and decision levels atomically',async({page})=>{
  test.setTimeout(180000);
  const fixture=await makeFixture({unrelatedPosition:'leading'});
  await openApp(page);
  const owner=await importOwner(page,fixture.bytes,0);
  const ready=()=>waitForOwnerReady(page,{type:'box',expectedTabId:owner.id,requireMountedRoot:true,requirePublished:true,requireIdle:true});
  const select=page.locator('#boxAnalysisRecipeSelect');
  await select.selectOption('ordinary');
  await ready();
  const alpha=page.locator('#boxStatsInferenceControls [data-stats-inference-key="alpha"]');
  await alpha.fill('0.02');
  await alpha.press('Tab');
  await ready();
  const toolbar=page.locator('#boxPage:not([hidden]) .workspace-toolbar');
  await toolbar.getByRole('tab',{name:'Data',exact:true}).click();
  await expect(toolbar.getByRole('combobox',{name:'Transformation output'})).toHaveValue('view');
  await toolbar.getByRole('button',{name:'Log10',exact:true}).click();
  await ready();
  const read=()=>page.evaluate(id=>{
    const tab=Main.session.getActiveTab(),owner=Components.box.__testHooks.getSession(id,{create:false});
    const config=tab.payload.config,manager=owner.managers.dataViews;
    return {recipe:config.prismImportedAnalysisId,bridge:config.prismAnalysisBridge,edit:config.prismAnalysisEdit,
      runtimeRecipe:owner.state.prismImportedAnalysisId,runtimeBridge:owner.state.prismAnalysisBridge,
      selected:config.stats.selectedColumns,runtimeSelected:owner.state.selection.selectedCols,
      inference:tab.payload.meta?.statsInference,runtimeInference:Shared.statsInference.getState({tab}),
      activeView:manager.getActiveViewId(),graph:manager.serialize(),savedGraph:tab.payload.dataViews,
      data:tab.payload.data,binding:tab.prismBinding,stats:config.stats,revision:tab.userRevision,
      history:Shared.undoManager.getTabHistoryInfo(id)};
  },owner.id);
  const before=await read();
  expect(before.recipe).toBeNull();
  expect(before.inference.alpha).toBe(.02);
  expect(before.runtimeInference).toEqual(before.inference);
  expect(before.activeView).not.toBe('raw');
  await page.evaluate(()=>{
    const session=Main.session,tab=session.getActiveTab(),commit=session.commitTabPayload;
    let attempts=0;
    session.commitTabPayload=function(owner,payload,meta){
      if(owner===tab&&meta?.scientificSettings){attempts++;return false;}
      return commit.call(this,owner,payload,meta);
    };
    window.restoreRecipeAdmission=()=>{session.commitTabPayload=commit;delete window.restoreRecipeAdmission;return attempts;};
  });
  let attempts;
  try{await select.selectOption(analysisId);}finally{attempts=await page.evaluate(()=>window.restoreRecipeAdmission());}
  expect(attempts).toBe(1);
  await ready();
  await expect(select).toHaveValue('ordinary');
  expect(await read()).toEqual(before);
  await select.selectOption(analysisId);
  await ready();
  const accepted=await read();
  expect(accepted.recipe).toBe(analysisId);
  expect(accepted.runtimeRecipe).toBe(analysisId);
  expect(accepted.bridge).toEqual(accepted.runtimeBridge);
  expect(accepted.bridge.datasetIds).toEqual(fixture.analysisDataSets);
  expect(accepted.selected).toEqual([1,2]);
  expect(accepted.runtimeSelected).toEqual([1,2]);
  expect(accepted.inference).toMatchObject({alpha:.05,targetFdr:.05});
  expect(accepted.runtimeInference).toEqual(accepted.inference);
  expect(accepted.activeView).toBe('raw');
  expect(accepted.graph).toEqual({...before.graph,activeViewId:'raw'});
  expect(accepted.savedGraph.activeViewId).toBe('raw');
  expect(accepted.data).toEqual(before.data);
  expect(accepted.binding).toEqual(before.binding);
  expect(accepted.revision).toBe(before.revision+1);
  expect(accepted.history.stackLength).toBe(before.history.stackLength+1);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  await ready();
  const undone=await read();
  for(const key of ['recipe','bridge','edit','runtimeRecipe','runtimeBridge','selected','runtimeSelected','inference','runtimeInference','activeView','graph','data','binding']) expect(undone[key]).toEqual(before[key]);
  expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
  await ready();
  const redone=await read();
  for(const key of ['recipe','bridge','edit','runtimeRecipe','runtimeBridge','selected','runtimeSelected','inference','runtimeInference','activeView','graph','data','binding']) expect(redone[key]).toEqual(accepted[key]);
  await calculate(page,owner.id,exactUntiedOracle([1,2,3],[4,5,6]),fixture.sourceLabels);
});


test('independent table transactions keep native inputs aligned through replacement, splice and undo', async ({ page }) => {
  test.setTimeout(120_000);
  const fixture = await makeFixture({ unrelatedPosition: 'leading' });
  await openApp(page);
  const owner = await importOwner(page, fixture.bytes, 0);
  const expected = exactUntiedOracle([1, 2, 3], [4, 5, 6]);
  // Native imports initially share a mapped source. Structural column edits
  // are available on independent tables; mapped-source schema edits are gated.
  await page.evaluate(id => Main.session.linkedDatasetStore.unlink(
    Main.session.workspaceState.tabs.find(tab => tab.id === id)), owner.id);
  const original = await ownerSnapshot(page, owner.id);
  const history = async direction => {
    await page.evaluate(({ id, direction }) => Shared.undoManager[direction]({ tabId: id }), { id: owner.id, direction });
    await waitForOwnerReady(page, { type: 'box', expectedTabId: owner.id,
      requireMountedRoot: true, requirePublished: true, requireIdle: true });
  };
  await page.evaluate(id => Components.box.__testHooks.getSession(id, { create: false }).managers.hot.loadData([
    ['Replacement A', 'Replacement B'], [10, 20], [11, 21], [12, 22]
  ], { source: 'e2e-replace-table', recordUndo: true }), owner.id);
  await expect.poll(async () => (await ownerSnapshot(page, owner.id)).selectedColumns).toEqual([0, 1]);
  expect((await ownerSnapshot(page, owner.id)).binding.viewDatasetIds).toEqual([]);
  await history('undo');
  let restored = await ownerSnapshot(page, owner.id);
  expect(restored.selectedColumns).toEqual(original.selectedColumns);
  expect(restored.binding.viewDatasetIds).toEqual(original.binding.viewDatasetIds);
  expect(restored.analysisId).toBe(analysisId);
  await calculate(page, owner.id, expected, fixture.sourceLabels);
  await history('redo');
  expect((await ownerSnapshot(page, owner.id)).binding.viewDatasetIds).toEqual([]);
  await history('undo');
  await calculate(page, owner.id, expected, fixture.sourceLabels);

  const columnAction = async (column, label) => {
    await page.evaluate(({ id, column }) => {
      const hot = Components.box.__testHooks.getSession(id, { create: false }).managers.hot;
      hot.selectCell(0, column, hot.countRows() - 1);
    }, { id: owner.id, column });
    await page.locator(`#hot .ag-header-cell[col-id="c${column}"]`).click({ button: 'right' });
    await page.locator('.ag-hot-menu').last().getByText(label, { exact: true }).click();
    await waitForOwnerReady(page, { type: 'box', expectedTabId: owner.id,
      requireMountedRoot: true, requirePublished: true, requireIdle: true });
  };
  await columnAction(0, 'Insert 1 column(s) before');
  await expect.poll(async () => (await ownerSnapshot(page, owner.id)).selectedColumns).toEqual([2, 3]);
  expect((await ownerSnapshot(page, owner.id)).analysisId).toBe(analysisId);
  await calculate(page, owner.id, expected, fixture.sourceLabels);
  await history('undo');
  expect((await ownerSnapshot(page, owner.id)).binding.viewDatasetIds).toEqual(original.binding.viewDatasetIds);
  await columnAction(1, 'Delete 1 column(s)');
  expect((await ownerSnapshot(page, owner.id)).analysisId).toBe(analysisId);
  await expect(page.locator('#boxComputeStats')).toBeDisabled();
  await expect(page.locator('#boxAnalysisRecipeDetails')).toContainText('unavailable');
  await history('undo');
  restored = await ownerSnapshot(page, owner.id);
  expect(restored.binding.viewDatasetIds).toEqual(original.binding.viewDatasetIds);
  expect(restored.selectedColumns).toEqual(original.selectedColumns);
  await calculate(page, owner.id, expected, fixture.sourceLabels);
  await history('redo');
  expect((await ownerSnapshot(page, owner.id)).analysisId).toBe(analysisId);
  await expect(page.locator('#boxComputeStats')).toBeDisabled();
  await expect(page.locator('#boxAnalysisRecipeDetails')).toContainText('unavailable');
  await history('undo');
  await page.locator('#boxAnalysisRecipeSelect').selectOption('ordinary');
  await page.locator('#boxStatsScope').selectOption('reference');
  await page.getByLabel('Reference', { exact: true }).selectOption('1');
  expect((await ownerSnapshot(page, owner.id)).stats.statsRef, 'reference control writes through').toBe(1);
  await page.locator('#boxStatsScope').selectOption('custom');
  expect((await ownerSnapshot(page, owner.id)).stats.statsRef, 'scope change preserves reference').toBe(1);
  await page.locator('[data-box-stats-control="custom-pairs"]').fill('2-3');
  const ordinary = await ownerSnapshot(page, owner.id);
  expect(ordinary.stats.statsRef).toBe(1);
  expect(ordinary.stats.statsCustomPairs).toEqual([{ ai: 1, bi: 2 }]);
  await columnAction(0, 'Insert 1 column(s) before');
  const inserted = await ownerSnapshot(page, owner.id);
  expect(inserted.stats.statsRef).toBe(2);
  expect(inserted.stats.statsCustomPairs).toEqual([{ ai: 2, bi: 3 }]);
  await page.locator('#boxComputeStats').click();
  await expect.poll(async () => (await ownerSnapshot(page, owner.id)).annotation?.pairs?.[0]?.p).toBe(expected.p);
  await history('undo');
  const undone = await ownerSnapshot(page, owner.id);
  expect(undone.stats.statsRef).toBe(ordinary.stats.statsRef);
  expect(undone.stats.statsCustomPairs).toEqual(ordinary.stats.statsCustomPairs);
  expect(undone.stats.statsPairsText).toBe(ordinary.stats.statsPairsText);

});
