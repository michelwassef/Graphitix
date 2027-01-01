'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const zlib = require('node:zlib');
const JSZip = require('jszip');
const { test, expect } = require('@playwright/test');
const { parseOuter } = require('../../js/shared/prismBinary');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { externalFixtureUnavailable } = require('../helpers/privateWitness');
const { waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { activateToolbarSection } = require('../helpers/uiDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { getComponentByType } = require('../../test-support/componentCatalog');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const { installPrismCopyProbe, exportPrismCopy } = require('../helpers/prismCopyDriver');

const fixtures = path.resolve(__dirname, '../../__tests__/fixtures/prism-binary/v10/matched-pzfx');
const mixedPanelFixture = process.env.GRAPHITIX_PRISM_PANEL_VISIBILITY_FIXTURE || '';
function unknownPlot(bytes) {
  const plot = parseOuter(bytes).records.find(record => record.type === 0x8028);
  expect(plot).toBeTruthy();
  bytes.writeUInt16LE(0xffff, plot.start + 10);
  return bytes;
}
async function sourceWithUnknownGraph(extension) {
  const input = await fs.readFile(path.join(fixtures, 'individual-baseline.' + extension));
  if (extension === 'prism') {
    const zip = await JSZip.loadAsync(input);
    const doc = JSON.parse(await zip.file('document.json').async('string'));
    const member = `graphs/${doc.sheets.graphs[0]}/data.bin`;
    zip.file(member, unknownPlot(await zip.file(member).async('nodebuffer')));
    return zip.generateAsync({type:'nodebuffer'});
  }
  const xml = input.toString('utf8');
  const match = /(<Template\b[^>]*>)([\s\S]*?)(<\/Template>)/.exec(xml);
  expect(match).toBeTruthy();
  return Buffer.from(xml.replace(match[0], match[1] + zlib.deflateSync(unknownPlot(zlib.inflateSync(Buffer.from(match[2], 'base64')))).toString('base64') + match[3]));
}
async function open(page, bytes, name) {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
  await page.locator('#welcomeGraphFileInput').setInputFiles({name, mimeType:'application/octet-stream',buffer:bytes});
  await page.waitForFunction(()=>Main.session.workspaceState.sourceDocuments.length>0, null, {timeout:60000});
  await page.waitForFunction(()=>!Main.session.workspaceState.prismImportOperation?.active, null, {timeout:60000});
  await waitForDocumentOpenComplete(page);
}
async function snapshot(page) {
  const owner = await page.evaluate(()=>{const t=Main.session.getActiveTab();return {id:t.id,type:t.type,
    graphVisible:Main.session.readPanelVisibility(t).graph};});
  await waitForComponentOwnerReady(page,owner.type,{expectedTabId:owner.id,requireIdle:true,
    requirePublished:owner.graphVisible,requireMountedRoot:true});
  return page.evaluate(()=>{
    const t=Main.session.getActiveTab(), state=Main.session.workspaceState;
    const source=Main.session.linkedDatasetStore.get(t.datasetId);
    const grid=Shared.linkedDatasets.projectData(source.cells,t.dataBindings[0].projection);
    const live=Shared.hot.getOwnedTable(t).getData();
    const root=Shared.workspaceTabs.getMountedRoot(t,t.type);
    const visibility=Main.session.readPanelVisibility(t);
    const hidden=selector=>{
      const region=root?.querySelector(selector);
      return !region || getComputedStyle(region).display==='none' || getComputedStyle(region).visibility==='hidden';
    };
    const same=grid.every((row,r)=>row.every((value,c)=>String(value??'')===String(live[r]?.[c]??'')));
    return {title:t.title,type:t.type,graphId:t.prismBinding.graphId,tableId:t.prismBinding.tableId,
      sourceOnly:t.prismBinding.sourceTableOnly,ownerCount:state.tabs.filter(tab=>!tab.isWelcome).length,
      panelVisibility:visibility,graphRegionHidden:hidden('[data-workspace-region="graph"]'),
      statisticsRegionHidden:hidden('[data-workspace-region="statistics"]'),
      hasPreviewMarkup:typeof t.previewMarkup==='string'&&t.previewMarkup.length>0,
      canonical:source.cells,grid,liveMatchesProjection:same};
  });
}
async function preflight(page) {
  return page.evaluate(async()=>{
    const t=Main.session.getActiveTab(),d=Main.session.workspaceState.sourceDocuments[0];
    const r=await Main.prismDocuments.preflightSaveToPrism(Main.tabs.getSessionActionsContext(),{initiatingTabId:t.id,sourceId:d.sourceId,sourceGeneration:d.sourceGeneration});
    return {status:r.status,result:r.result,plan:r.prepared?.preflight?.plan,hash:r.prepared?.preflight?.candidateHash};
  });
}
async function downloadPng(page, controlsSelector, outputPath) {
  await page.evaluate(() => { window.showSaveFilePicker = undefined; });
  const controls = page.locator(controlsSelector);
  await controls.locator('button.export-select').click();
  const pending = page.waitForEvent('download');
  await controls.locator('[data-format="png"]').click();
  const download = await pending;
  expect(download.suggestedFilename()).toMatch(/\.png$/i);
  await download.saveAs(outputPath);
  return fs.readFile(outputPath);
}
for (const extension of ['prism','pzfx']) {
  test(`rejected ${extension} graph retains an independently editable source and cold archive identity`,async({page,browser,baseURL},testInfo)=>{
    test.setTimeout(120000);
    const bytes=await sourceWithUnknownGraph(extension);
    const name='unknown-graph.'+extension;
    await open(page,bytes,name);
    const notice=page.getByRole('region',{name:'Prism import notice'});
    await expect(notice).toBeVisible();
    await notice.getByRole('button',{name:'Show details'}).click();
    await expect(notice).toContainText('no verified source-backed plot records');
    await expect(notice).toContainText('This data-only view does not reproduce an original Prism graph.');
    const baseline=await snapshot(page);
    expect(baseline).toMatchObject({title:expect.stringMatching(/\(data only\)$/),graphId:'',sourceOnly:true,ownerCount:1,
      panelVisibility:{graph:false,statistics:false},graphRegionHidden:true,statisticsRegionHidden:true,
      hasPreviewMarkup:false,liveMatchesProjection:true});
    const edited=Number(baseline.grid[1][0])+0.125;
    expect(Number.isFinite(edited)).toBe(true);
    await page.evaluate(value=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(1,0,value,'edit'),edited);
    await expect.poll(async()=>Number((await snapshot(page)).grid[1][0])).toBe(edited);
    const checked=await preflight(page);
    expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
    expect(checked.plan.patchOperations.map(op=>op.kind)).toEqual(['table']);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const after=await snapshot(page);
    const context=await browser.newContext({baseURL});
    try {
      const restored=await context.newPage();
      await installLocalCdnOverrides(restored);
      await restored.goto('/index.html');
      await openWorkspaceArchiveBuffer(restored,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'box'});
      await waitForDocumentOpenComplete(restored);
      expect(await snapshot(restored)).toEqual(after);
      const again=await preflight(restored);
      expect(again.status,JSON.stringify(again.result)).toBe('ready');
      expect(again.hash).toEqual(checked.hash);
    } finally { await context.close(); }
    await installPrismCopyProbe(page,'sourceOnlyCopy',bytes.toString('base64'),name);
    await page.locator('#boxPage').getByRole('tab',{name:'General',exact:true}).click();
    await page.locator('#boxPage').getByRole('button',{name:'Save changes',exact:true}).click();
    const copy=await exportPrismCopy(page,'sourceOnlyCopy');
    if(extension==='prism'){
      const a=await JSZip.loadAsync(bytes),b=await JSZip.loadAsync(copy,{checkCRC32:true});
      expect(Object.keys(b.files).sort()).toEqual(Object.keys(a.files).sort());
      const changed=[];
      for(const [member,entry] of Object.entries(a.files)) if(!entry.dir&&!(await entry.async('nodebuffer')).equals(await b.file(member).async('nodebuffer'))) changed.push(member);
      expect(changed).toEqual([`data/tables/${baseline.tableId}/data.csv`]);
    }else{
      const template=xml=>/<Template\b[^>]*>([\s\S]*?)<\/Template>/.exec(xml.toString('utf8'))[1].replace(/\s/g,'');
      expect(template(copy)).toBe(template(bytes));
    }
    await fs.writeFile(testInfo.outputPath('source-only.'+extension),copy);
    const fresh=await browser.newContext({baseURL});
    try {
      const imported=await fresh.newPage();
      await open(imported,copy,name);
      const restored=await snapshot(imported);
      expect(restored).toMatchObject({tableId:baseline.tableId,graphId:'',sourceOnly:true,ownerCount:1});
      expect(Number(restored.grid[1][0])).toBe(edited);
    } finally { await fresh.close(); }
  });
}

test('mixed Prism import keeps its ungraphed data sheet data-only through cold reopen', async ({ page, browser, baseURL }, testInfo) => {
  test.setTimeout(180_000);
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_PANEL_VISIBILITY_FIXTURE', mixedPanelFixture),
    '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2027-06-30 gate=external-fixture-provisioning] Requires an external native panel-visibility fixture.');
  const bytes = await fs.readFile(mixedPanelFixture);
  await open(page, bytes, 'test-empty-sheet.prism');
  const owners = await page.evaluate(() => Main.session.workspaceState.tabs
    .filter(tab=>tab.prismBinding?.tableId)
    .map(tab => ({ id: tab.id, tableId: tab.prismBinding.tableId, graphId: tab.prismBinding.graphId || '' })));
  expect(owners.map(owner => owner.tableId).sort()).toEqual([
    '07D5D410-EFC4-4388-919F-60F1512C67E2',
    '2C14D6A9-3BA2-43F2-820D-29920A6698D3'
  ].sort());

  const inspect = async (target, owner) => {
    expect(owner).toBeTruthy();
    if (await target.evaluate(() => Main.session.getActiveTab()?.id) !== owner.id) {
      await target.locator(`.workspace-tab[data-tab-id="${owner.id}"]`).click();
    }
    return snapshot(target);
  };
  const linkedTableId = '2C14D6A9-3BA2-43F2-820D-29920A6698D3';
  const dataOnlyTableId = '07D5D410-EFC4-4388-919F-60F1512C67E2';
  const graphId = 'D9BDD3AA-7ACE-473F-B4BE-5DC450FE4719';
  const linkedSheetId = 'DAA6B83A-AB93-4819-A734-A79907B97F44';
  const dataOnlySheetId = '559DEAA4-3B86-46C1-BAEA-AB21D46EA5FD';
  const linked = owners.find(owner => owner.tableId === linkedTableId);
  const dataOnly = owners.find(owner => owner.tableId === dataOnlyTableId);
  expect(linked).toBeTruthy();
  expect(dataOnly).toBeTruthy();
  expect(linked.graphId).toBe(graphId);
  expect(dataOnly.graphId).toBe('');

  const native = await JSZip.loadAsync(bytes, { checkCRC32: true });
  const nativeDocument = JSON.parse(await native.file('document.json').async('string'));
  const nativeLinkedSheet = JSON.parse(await native.file(`data/sheets/${linkedSheetId}/sheet.json`).async('string'));
  const nativeDataOnlySheet = JSON.parse(await native.file(`data/sheets/${dataOnlySheetId}/sheet.json`).async('string'));
  const nativeGraph = JSON.parse(await native.file(`graphs/${graphId}/sheet.json`).async('string'));
  expect(nativeDocument.sheets.graphs).toEqual([graphId]);
  expect(nativeLinkedSheet.table.uid).toBe(linkedTableId);
  expect(nativeDataOnlySheet.table.uid).toBe(dataOnlyTableId);
  expect(nativeGraph.inputDataSets).toEqual(nativeLinkedSheet.table.dataSets);
  expect(nativeGraph.inputDataSets.every(id => !nativeDataOnlySheet.table.dataSets.includes(id))).toBe(true);
  const assertNativeTable = async (state, tableId) => {
    const entry = native.file(`data/tables/${tableId}/data.csv`);
    expect(entry).toBeTruthy();
    const csv = await entry.async('string');
    const expected = csv.trim().split(/\r?\n/).map(row => row.split(',').map(Number));
    expect(state.grid).toHaveLength(expected.length + 1);
    const actual = state.grid.slice(-expected.length)
      .map(row => row.slice(0, expected[0].length).map(Number));
    expect(actual).toEqual(expected);
  };

  const linkedState = await inspect(page, linked);
  expect(linkedState).toMatchObject({
    type: 'box', tableId: linked.tableId, graphId: linked.graphId,
    panelVisibility: { graph: true }, graphRegionHidden: false
  });
  await assertNativeTable(linkedState, linked.tableId);
  const box = getComponentByType('box');
  const linkedToolbar = await activateToolbarSection(page, box, 'General');
  await expect(linkedToolbar.locator('[data-panel-visibility-toggle="graph"]')).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: testInfo.outputPath('linked-native-graph-visible.png') });
  await downloadPng(page, '#boxExportControls [data-action-key="download"]',
    testInfo.outputPath('linked-graph-graphitix-download.png'));

  const dataOnlyState = await inspect(page, dataOnly);
  expect(dataOnlyState).toMatchObject({
    tableId: dataOnly.tableId, graphId: '', sourceOnly: true,
    panelVisibility: { graph: false, statistics: false },
    graphRegionHidden: true, statisticsRegionHidden: true,
    hasPreviewMarkup: false, liveMatchesProjection: true
  });
  await assertNativeTable(dataOnlyState, dataOnly.tableId);
  const dataOnlyToolbar = await activateToolbarSection(page, box, 'General');
  await expect(dataOnlyToolbar.locator('[data-panel-visibility-toggle="graph"]')).toHaveAttribute('aria-pressed', 'false');
  await expect(dataOnlyToolbar.locator('[data-panel-visibility-toggle="statistics"]')).toHaveAttribute('aria-pressed', 'false');
  await page.screenshot({ path: testInfo.outputPath('data-only-no-graph-no-statistics.png') });

  const archive = await buildWorkspaceArchive(page, { scope: 'workspace', useWorker: false });
  const context = await browser.newContext({ baseURL });
  try {
    const restored = await context.newPage();
    await installLocalCdnOverrides(restored);
    await restored.goto('/index.html');
    await openWorkspaceArchiveBuffer(restored, Buffer.from(archive.base64, 'base64'), { reload: false, componentType: 'box' });
    await waitForDocumentOpenComplete(restored);
    const reopenedOwners = await restored.evaluate(() => Main.session.workspaceState.tabs
      .filter(tab=>tab.prismBinding?.tableId)
      .map(tab => ({ id: tab.id, tableId: tab.prismBinding.tableId, graphId: tab.prismBinding.graphId || '' })));
    expect(reopenedOwners.map(owner => owner.tableId).sort()).toEqual(owners.map(owner => owner.tableId).sort());
    const reopenedLinked = reopenedOwners.find(owner => owner.tableId === linked.tableId);
    const reopenedDataOnly = reopenedOwners.find(owner => owner.tableId === dataOnly.tableId);
    const reopenedLinkedState = await inspect(restored, reopenedLinked);
    expect(reopenedLinkedState).toMatchObject({
      tableId: linked.tableId, graphId: linked.graphId,
      panelVisibility: { graph: true }, graphRegionHidden: false
    });
    await assertNativeTable(reopenedLinkedState, linked.tableId);
    const reopenedDataOnlyState = await inspect(restored, reopenedDataOnly);
    expect(reopenedDataOnlyState).toMatchObject({
      tableId: dataOnly.tableId, graphId: '',
      panelVisibility: { graph: false, statistics: false },
      graphRegionHidden: true, statisticsRegionHidden: true,
      hasPreviewMarkup: false, liveMatchesProjection: true
    });
    await assertNativeTable(reopenedDataOnlyState, dataOnly.tableId);
  } finally {
    await context.close();
  }

  const freshContext = await browser.newContext({ baseURL });
  try {
    const fresh = await freshContext.newPage();
    await open(fresh, bytes, 'test-empty-sheet.prism');
    const freshOwners = await fresh.evaluate(() => Main.session.workspaceState.tabs
      .filter(tab=>tab.prismBinding?.tableId)
      .map(tab => ({ id: tab.id, tableId: tab.prismBinding.tableId, graphId: tab.prismBinding.graphId || '' })));
    const freshDataOnly = freshOwners.find(owner => owner.tableId === dataOnly.tableId);
    expect(freshDataOnly).toBeTruthy();
    const freshDataOnlyState = await inspect(fresh, freshDataOnly);
    expect(freshDataOnlyState).toMatchObject({
      tableId: dataOnly.tableId, graphId: '',
      panelVisibility: { graph: false, statistics: false },
      graphRegionHidden: true, statisticsRegionHidden: true,
      hasPreviewMarkup: false, liveMatchesProjection: true
    });
    await assertNativeTable(freshDataOnlyState, dataOnly.tableId);
  } finally {
    await freshContext.close();
  }
});


// Private corpus witnesses are opt-in. Exercise real rejected graphs across
// versions and table layouts, not only the controlled unknown-mode mutation.
const witnessRoot=process.env.GRAPHITIX_PRISM_SOURCE_ONLY_WITNESSES;
for(const witness of [
  {file:'testfiles/2017-09-28 Mann-Whitney.pzfx',types:['box']},
  {file:'testfiles/opossum-score-correlation.pzfx',types:['box']},
  {file:'Prism-compatibility-atlas-20261113/seeds/portfolio-error-bar-direction/baseline.prism',types:['scatter']},
  {file:'Prism-compatibility-atlas-20261113/seeds/portfolio-error-bar-direction/baseline.pzfx',types:['scatter']}
]){
  test('authentic source-only witness: '+witness.file,async({page,browser,baseURL})=>{
    test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_SOURCE_ONLY_WITNESSES', witnessRoot && path.join(witnessRoot,witness.file)),
      '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Requires independently authored source-only native witness.');
    test.setTimeout(150000);
    const bytes=await fs.readFile(path.join(witnessRoot,witness.file));
    await open(page,bytes,path.basename(witness.file));
    const inspectOwners=async target=>{
      const owners=await target.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>!t.isWelcome).map(t=>({id:t.id,type:t.type,datasetId:t.datasetId})));
      expect(owners.map(t=>t.type)).toEqual(witness.types);
      expect(new Set(owners.map(t=>t.datasetId)).size).toBe(owners.length);
      const snapshots=[];
      for(const owner of owners){
        if(await target.evaluate(()=>Main.session.getActiveTab().id)!==owner.id){
          await target.locator('.workspace-tab[data-tab-id="'+owner.id+'"]').click();
        }
        const state=await snapshot(target);
        expect(state).toMatchObject({title:expect.stringMatching(/\(data only\)$/),graphId:'',sourceOnly:true,liveMatchesProjection:true});
        expect(state.canonical.length).toBeGreaterThan(1);
        snapshots.push(state);
      }
      return snapshots;
    };
    const before=await inspectOwners(page);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const context=await browser.newContext({baseURL});
    try{
      const restored=await context.newPage();
      await installLocalCdnOverrides(restored);
      await restored.goto('/index.html');
      await openWorkspaceArchiveBuffer(restored,Buffer.from(archive.base64,'base64'),{reload:false,componentType:witness.types[0]});
      await waitForDocumentOpenComplete(restored);
      expect(await inspectOwners(restored)).toEqual(before);
    }finally{await context.close();}
  });
}
