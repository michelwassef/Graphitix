'use strict';
const { installPrismCopyProbe, exportPrismCopy } = require('../helpers/prismCopyDriver');
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { externalFixtureUnavailable } = require('../helpers/privateWitness');
// Like the other native suites, this requires a local, git-ignored fixture corpus.
const directory = process.env.PRISM_SUMMARY_FIXTURES
  || path.join(__dirname, '../../__tests__/fixtures/prism-binary/v10/summary');
const cases = [
  { extension: 'prism', name: 'bar-average-data', row: 2, col: 2, original: '1.457' },
  { extension: 'prism', name: 'bar-average-data-t-test', row: 2, col: 2, original: '1.457' },
  { extension: 'pzfx', name: 'bar-average-data', row: 2, col: 2, original: '1.457' },
  ...['bar-average-data-t-test', 'bar-average-data-welch-t-test',
    'bar-average-data-one-way-ANOVA-with-Tukey'].map(name =>
    ({ extension: 'pzfx', name, row: 2, col: 0, original: '0.532' })),
  { extension: 'pzfx', name: 'bar-2way-ANOVA-2', row: 3, col: 1, original: '0.7071068' }
];
for (const { extension, name, row, col, original } of cases) {
  test('native summary source save: ' + name + '.' + extension, async ({ page }) => {
    test.setTimeout(120_000);
    const file = path.join(directory, name + '.' + extension);
    await installLocalCdnOverrides(page);
    page.on('dialog', dialog => dialog.accept());
    await page.goto('/index.html');
    await installPrismCopyProbe(page, 'summarySaveTest', fs.readFileSync(file).toString('base64'), name + '.' + extension);
    await page.locator('#welcomeGraphFileInput').setInputFiles(file);
    await expect.poll(() => page.evaluate(() => Main.session.getActiveTab()?.prismBinding?.graphId),
      { timeout: 60000 }).toBeTruthy();
    await page.waitForFunction(() => !Main.session.workspaceState.prismImportOperation?.active);
    await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
    const admission = await page.evaluate(() => {
      const tab = Main.session.getActiveTab();
      return { availability: Main.prismDocuments.getSaveAvailability(tab.id),
        proof: tab.prismBinding.savebackProof?.schemaVersion, data: tab.payload.data };
    });
    expect(admission.availability.available, JSON.stringify(admission)).toBe(true);
    expect(admission.proof).toBe(7);
    const setValue = value => page.evaluate(({ row, col, value }) => {
      const tab = Main.session.getActiveTab();
      Shared.hot.__tabTablePools.box.byTab[tab.id].instance.setDataAtCell(row, col, value, 'edit');
    }, { row, col, value });
    expect(String(admission.data[row][col])).toBe(original);
    await setValue(20);
    await expect.poll(() => page.evaluate(({ row, col }) =>
      Number(Main.session.getActiveTab().payload.data[row][col]), { row, col })).toBe(20);
    const check = () => page.evaluate(async () => {
      const tab = Main.session.getActiveTab();
      const descriptor = Main.session.workspaceState.sourceDocuments.find(d => d.sourceId === tab.prismBinding.sourceId);
      const result = await Main.prismDocuments.preflightSaveToPrism(Main.tabs.getSessionActionsContext(), {
        initiatingTabId: tab.id, sourceId: descriptor.sourceId, sourceGeneration: descriptor.sourceGeneration
      });
      return { status: result.status, result: result.result, stateChanges: result.prepared?.preflight.stateChanges };
    });
    const preflight = await check();
    expect(preflight.status, JSON.stringify(preflight)).toBe('ready');
    await page.locator('#boxPage').getByRole('tab', { name: 'General', exact: true }).click();
    await page.locator('#saveBox').click();
    await exportPrismCopy(page, 'summarySaveTest');
    await expect.poll(() => page.evaluate(() => window.summarySaveTest.copies), { timeout: 30000 }).toBe(1);
    const candidate = Buffer.from(await page.evaluate(() => Array.from(window.summarySaveTest.bytes())));
    if (extension === 'pzfx') {
      // Fixed-cell editing must preserve the whole native template, including
      // analysis definitions and graphs, not just the visible source values.
      const source = fs.readFileSync(file, 'utf8');
      const marker = '<d>' + original + '</d>';
      expect(source.split(marker)).toHaveLength(2);
      expect(candidate).toEqual(Buffer.from(source.replace(marker, '<d>20</d>'), 'utf8'));
    } else {
      const csv = await page.evaluate(async () => {
        const tab = Main.session.getActiveTab(), zip = await JSZip.loadAsync(window.summarySaveTest.bytes());
        return (await zip.file('data/tables/' + tab.prismBinding.tableId + '/data.csv').async('string')).trimEnd().split(',');
      });
      expect(csv).toEqual(['', '3.74', '0.532', '5', '4.02', '1.264', '5', '6.38', '20', '5']);
    }
    await expect.poll(() => page.evaluate(async () => Main.session.workspaceState.sourceDocuments[0].baselineHash
      === await Shared.prismDocument.sha256(window.summarySaveTest.original))).toBe(true);
    const blob = await page.evaluate(async () => {
      const blob = await Main.sessionActions.buildWorkspaceArchiveBlob(Main.tabs.getSessionActionsContext(), {
        useWorker: false, captureRenderCacheBeforeSnapshot: false, includeRenderCacheInSnapshot: false
      });
      await Main.sessionActions.applyArchiveBlob(Main.tabs.getSessionActionsContext(), blob, {
        fileName: 'summary-saveback.graph', loadMode: 'replace'
      });
      const tab = Main.session.getActiveTab();
      return { data: tab.payload.data, available: Main.prismDocuments.getSaveAvailability(tab.id).available };
    });
    expect(blob.available).toBe(true);
    expect(Number(blob.data[row][col])).toBe(20);
    const reopened = await check();
    expect(reopened.status, JSON.stringify(reopened)).toBe('ready');
    expect(reopened.stateChanges.some(change => change.reason === 'table-data')).toBe(true);
    // Keep the first candidate for the native desktop certification probe.
    fs.writeFileSync(test.info().outputPath(name + '-graphitix-saved.' + extension), candidate);
    // A second export still uses the original retained source and current owner.
    await setValue(21);
    const next = await check();
    expect(next.status, JSON.stringify(next)).toBe('ready');
    await page.locator('#boxPage').getByRole('tab', { name: 'General', exact: true }).click();
    await page.locator('#saveBox').click();
    await exportPrismCopy(page, 'summarySaveTest');
    await expect.poll(() => page.evaluate(() => window.summarySaveTest.copies), { timeout: 30000 }).toBe(2);
    await expect.poll(() => page.evaluate(async () => Main.session.workspaceState.sourceDocuments[0].baselineHash
      === await Shared.prismDocument.sha256(window.summarySaveTest.original))).toBe(true);
    if (extension === 'prism' && name.endsWith('t-test')) {
      await page.evaluate(() => {
        const tab = Main.session.getActiveTab();
        Shared.hot.__tabTablePools.box.byTab[tab.id].instance.setDataAtCell(2, 0, 20, 'edit');
      });
      const blocked = await check();
      expect(blocked.status).toBe('blocked');
      expect(blocked.result.changes, JSON.stringify(blocked)).toEqual(expect.arrayContaining([
        expect.objectContaining({ reason: 'native-analysis-dependency-stale' })
      ]));
    }
    expect(await page.evaluate(() => window.summarySaveTest.copies)).toBe(2);
  });
}

for (const extension of ['prism', 'pzfx']) {
  test('linked numeric XY summary survives cold reopen and native copy: ' + extension, async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    const { buildWorkspaceArchive, openWorkspaceArchive } = require('../helpers/archiveDriver');
    const { waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
    const name = 'XY-summary-baseline.' + extension;
    const file = path.join(directory, name);
    const original = fs.readFileSync(file);
    await installLocalCdnOverrides(page);
    page.on('dialog', dialog => dialog.accept());
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(file);
    const owners = () => page.evaluate(() => Main.session.workspaceState.tabs
      .filter(tab => ['scatter', 'line'].includes(tab.type) && tab.prismBinding?.graphId)
      .map(tab => ({ id: tab.id, type: tab.type, graphId: tab.prismBinding.graphId,
        datasetId: tab.datasetId, row: tab.payload.data[6].map(String),
        proof: tab.prismBinding.savebackProof?.schemaVersion })));
    await expect.poll(async () => (await owners()).length, { timeout: 60000 }).toBe(2);
    await page.waitForFunction(() => !Main.session.workspaceState.prismImportOperation?.active);
    const activate = async type => {
      const owner = (await owners()).find(tab => tab.type === type);
      if (await page.evaluate(() => Main.session.workspaceState.activeTabId) !== owner.id) {
        await page.locator('#workspaceTabsList .workspace-tab[data-tab-id="' + owner.id + '"] .workspace-tab__label').click();
      }
      await expect.poll(() => page.evaluate(() => Main.session.workspaceState.activeTabId)).toBe(owner.id);
      await waitForComponentOwnerReady(page, type, { tabId: owner.id, requireMountedRoot: true, requireIdle: true });
    };
    const baseline = await owners();
    expect(new Set(baseline.map(tab => tab.datasetId)).size).toBe(1);
    expect(baseline.every(tab => tab.proof === 7)).toBe(true);
    expect(baseline.map(tab => tab.row.slice(0, 4))).toEqual(Array(2).fill(['72', '97', '4.6', '4']));
    await activate('scatter');
    await page.evaluate(() => {
      const tab = Main.session.getActiveTab();
      Shared.hot.__tabTablePools.scatter.byTab[tab.id].instance.setDataAtCell(
        [[6, 0, 96], [6, 1, 250], [6, 2, 30], [6, 3, 20]], 'edit');
    });
    const expected = ['96', '250', '30', '20', '78.3', '5.3', '4'];
    await expect.poll(() => page.evaluate(() => {
      const tab = Main.session.getActiveTab();
      const source = Main.session.linkedDatasetStore.get(tab.datasetId);
      const peer = Main.session.workspaceState.tabs.find(candidate => candidate.type === 'line' && candidate.datasetId === tab.datasetId);
      return { canonical: source.cells[6].map(String), active: tab.payload.data[6].map(String),
        peerPending: peer.linkedDatasetProjectionPending === true };
    })).toEqual({ canonical: expected, active: expected, peerPending: true });
    const checkValues = () => expect.poll(async () => (await owners()).map(tab => tab.row))
      .toEqual(Array(2).fill(expected));
    await activate('line');
    await checkValues();
    const archive = await buildWorkspaceArchive(page);
    await openWorkspaceArchive(page, archive, { filePath: testInfo.outputPath('xy.graph'), componentType: 'line' });
    await waitForDocumentOpenComplete(page);
    await checkValues();
    expect((await owners()).map(tab => tab.graphId)).toEqual(baseline.map(tab => tab.graphId));
    await activate('scatter');
    const transaction = await page.evaluate(async () => {
      const t=Main.session.getActiveTab(),d=Main.session.workspaceState.sourceDocuments.find(item=>item.sourceId===t.prismBinding.sourceId);
      const r=await Main.prismDocuments.preflightSaveToPrism(Main.tabs.getSessionActionsContext(),{
        initiatingTabId:t.id,sourceId:d.sourceId,sourceGeneration:d.sourceGeneration});
      return {status:r.status,result:r.result,plan:r.prepared?.preflight.plan};
    });
    expect(transaction.status,JSON.stringify(transaction.result)).toBe('ready');
    const tableOperations=transaction.plan.patchOperations.filter(operation=>operation.kind==='table');
    expect(tableOperations).toHaveLength(1);
    expect(tableOperations[0].ownerTabIds).toHaveLength(2);
    expect(tableOperations[0].graphIds.sort()).toEqual(baseline.map(tab=>tab.graphId).sort());
    await installPrismCopyProbe(page, 'xySummaryCopy', original.toString('base64'), name);
    await page.locator('#scatterPage').getByRole('tab', { name: 'General', exact: true }).click();
    await page.locator('#saveScatter').click();
    const candidate = await exportPrismCopy(page, 'xySummaryCopy');
    const verified = await page.evaluate(async ({ extension, graphIds }) => {
      const probe = window.xySummaryCopy;
      const hash = Shared.prismDocument.sha256;
      if (extension === 'prism') {
        const before = await JSZip.loadAsync(probe.original), after = await JSZip.loadAsync(probe.bytes());
        const tab = Main.session.getActiveTab();
        const csv = await after.file('data/tables/' + tab.prismBinding.tableId + '/data.csv').async('string');
        const preserved = await Promise.all(graphIds.map(async id => {
          const member = 'graphs/' + id + '/data.bin';
          return await hash(await before.file(member).async('uint8array')) === await hash(await after.file(member).async('uint8array'));
        }));
        return { row: csv.trimEnd().split(/\r?\n/).at(-1).split(','), preserved };
      }
      const before = Shared.pzfxTransport.open(probe.original), after = Shared.pzfxTransport.open(probe.bytes());
      const tab = Main.session.getActiveTab();
      const columns = after.sourceColumns(after.table(tab.prismBinding.tableId));
      const row = columns.map(column => column.values.at(-1).textContent);
      const preserved = await Promise.all(graphIds.map(async id => await hash(before.readGraph(id)) === await hash(after.readGraph(id))));
      return { row, preserved, mirroredX: columns.displayColumns[0].values.at(-1).textContent };
    }, { extension, graphIds: baseline.map(tab => tab.graphId) });
    expect(verified.row).toEqual(['96', '250', '30', '20', '78.3', '5.3', '4']);
    expect(verified.preserved).toEqual([true, true]);
    if (extension === 'pzfx') expect(verified.mirroredX).toBe('96');
    fs.writeFileSync(testInfo.outputPath('XY-summary-Graphitix-copy.' + extension), candidate);
  });
}


// Controlled native variants have the same physical summary coordinates
// as the baseline, but the metric and presence of N are independent.
for(const [nativeFormat,metric,hasN] of [['SEN','sem',true],['SD','sd',false],['SE','sem',false]]) {
  for(const extension of ['prism','pzfx']) {
    test('fixed mean summary inverse: '+nativeFormat+'.'+extension,async({page},testInfo)=>{
      const root=process.env.GRAPHITIX_PRISM_FIXED_MEAN_FIXTURES;
      test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_FIXED_MEAN_FIXTURES',root),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External controlled format fixtures required.');
      test.setTimeout(150000);
      const file=path.join(root,nativeFormat+'.'+extension);
      const original=fs.readFileSync(file);
      await installLocalCdnOverrides(page);
      await page.goto('/index.html');
      await page.locator('#welcomeGraphFileInput').setInputFiles(file);
      const owners=()=>page.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.prismBinding?.graphId).map(t=>({
        id:t.id,type:t.type,graphId:t.prismBinding.graphId,datasetId:t.datasetId,
        format:t.payload.config.inputData?.format,row:t.payload.data[6]?.map(String),
        proof:t.prismBinding.savebackProof?.schemaVersion
      })));
      await expect.poll(async()=>(await owners()).length,{timeout:60000}).toBe(2);
      await page.waitForFunction(()=>!Main.session.workspaceState.prismImportOperation?.active);
      const initial=await owners();
      expect(new Set(initial.map(t=>t.datasetId)).size).toBe(1);
      expect(initial.every(t=>t.proof===7&&t.format.uncertainty===metric&&t.format.sampleSize===hasN)).toBe(true);
      const activate=async type=>{
        const target=initial.find(t=>t.type===type);
        if(await page.evaluate(()=>Main.session.getActiveTab().id)!==target.id)
          await page.locator('.workspace-tab[data-tab-id="'+target.id+'"] .workspace-tab__label').click();
        await waitForComponentOwnerReady(page,type,{requireMountedRoot:true,requireIdle:true});
      };
      await activate('scatter');
      await page.evaluate(({hasN})=>{
        const t=Main.session.getActiveTab();
        Shared.hot.__tabTablePools.scatter.byTab[t.id].instance.setDataAtCell(
          [[6,1,123],[6,2,7],...(hasN?[[6,3,9]]:[])],'edit');
      },{hasN});
      const expected=initial[0].row.slice();expected[1]='123';expected[2]='7';if(hasN)expected[3]='9';
      await expect.poll(async()=>(await owners()).find(t=>t.type==='scatter').row).toEqual(expected);
      await activate('line');
      await expect.poll(async()=>(await owners()).map(t=>t.row)).toEqual([expected,expected]);
      const preflight=await page.evaluate(async()=>{
        const t=Main.session.getActiveTab(),d=Main.session.workspaceState.sourceDocuments.find(d=>d.sourceId===t.prismBinding.sourceId);
        const r=await Main.prismDocuments.preflightSaveToPrism(Main.tabs.getSessionActionsContext(),{
          initiatingTabId:t.id,sourceId:d.sourceId,sourceGeneration:d.sourceGeneration});
        return {status:r.status,result:r.result};
      });
      expect(preflight.status,JSON.stringify(preflight.result)).toBe('ready');
      await installPrismCopyProbe(page,'fixedMeanCopy',original.toString('base64'),path.basename(file));
      await page.locator('#linePage').getByRole('tab',{name:'General',exact:true}).click();
      await page.locator('#saveLine').click();
      const candidate=await exportPrismCopy(page,'fixedMeanCopy');
      const verified=await page.evaluate(async extension=>{
        const t=Main.session.getActiveTab(),binding=t.prismBinding,probe=window.fixedMeanCopy;
        const hash=Shared.prismDocument.sha256;
        const graphIds=Main.session.workspaceState.tabs.filter(t=>t.prismBinding?.graphId).map(t=>t.prismBinding.graphId);
        if(extension==='prism'){
          const a=await JSZip.loadAsync(probe.original),b=await JSZip.loadAsync(probe.bytes());
          const csv=await b.file('data/tables/'+binding.tableId+'/data.csv').async('string');
          const graphs=await Promise.all(graphIds.map(async id=>{
            const member='graphs/'+id+'/data.bin';
            return await hash(await a.file(member).async('uint8array'))===await hash(await b.file(member).async('uint8array'));
          }));
          return {row:csv.trimEnd().split(/\r?\n/).at(-1).split(','),graphs};
        }
        const a=Shared.pzfxTransport.open(probe.original),b=Shared.pzfxTransport.open(probe.bytes());
        return {row:b.sourceColumns(b.table(binding.tableId)).map(c=>c.values.at(-1).textContent),
          graphs:await Promise.all(graphIds.map(async id=>await hash(a.readGraph(id))===await hash(b.readGraph(id))))};
      },extension);
      expect(verified.row).toEqual(expected);
      expect(verified.graphs).toEqual([true,true]);
      expect(fs.readFileSync(file)).toEqual(original);
      fs.writeFileSync(testInfo.outputPath(nativeFormat+'-edited.'+extension),candidate);
    });
  }
}

for(const extension of ['prism','pzfx']){
  test('native source-only summary table: '+extension,async({page},testInfo)=>{
    const root=process.env.GRAPHITIX_PRISM_SOURCE_ONLY_FIXTURES;
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_SOURCE_ONLY_FIXTURES',root),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External native source-only fixtures required.');
    test.setTimeout(150000);
    const file=path.join(root,'source-only.'+extension),original=fs.readFileSync(file);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(file);
    await expect.poll(()=>page.evaluate(()=>Main.session.workspaceState.tabs.find(t=>t.prismBinding)?.prismBinding.sourceTableOnly),{timeout:60000}).toBe(true);
    await page.waitForFunction(()=>!Main.session.workspaceState.prismImportOperation?.active);
    const owner=await page.evaluate(()=>{
      const t=Main.session.workspaceState.tabs.find(t=>t.prismBinding?.sourceTableOnly);
      const d=Main.session.workspaceState.sourceDocuments.find(d=>d.sourceId===t.prismBinding.sourceId);
      return {id:t.id,type:t.type,graphId:t.prismBinding.graphId,graphHash:t.prismBinding.savebackProof?.prismGraphBinaryHash,
        proofCount:d.sourceTableProofs.length,tableId:t.prismBinding.tableId,available:Main.prismDocuments.getSaveAvailability(t.id),
        sourceProof:Shared.prismDocument.getSourceTableProof(d,t.prismBinding)};
    });
    expect(owner.graphId).toBe('');expect(owner.graphHash).toBeUndefined();expect(owner.proofCount).toBe(1);
    expect(owner.sourceProof?.version).toBe(1);expect(owner.available.available,JSON.stringify(owner.available)).toBe(true);
    if(await page.evaluate(()=>Main.session.getActiveTab().id)!==owner.id)
      await page.locator('.workspace-tab[data-tab-id="'+owner.id+'"]').click();
    await waitForComponentOwnerReady(page,owner.type,{requireMountedRoot:true,requireIdle:true});
    await page.evaluate(({type})=>{
      const t=Main.session.getActiveTab();
      Shared.hot.__tabTablePools[type].byTab[t.id].instance.setDataAtCell([[6,1,123],[6,2,7],[6,3,9]],'edit');
    },owner);
    const coordinates=await page.evaluate(()=>{
      const t=Main.session.getActiveTab(),p=t.dataBindings[0].projection;
      return [1,2,3].map(col=>({row:Math.floor(p.cells[6][col]/p.width),col:p.cells[6][col]%p.width}));
    });
    expect(coordinates.map(c=>c.col)).toEqual([1,2,3]);
    expect(new Set(coordinates.map(c=>c.row)).size).toBe(1);
    const physicalRow=coordinates[0].row-1;
    const cells=()=>page.evaluate(coords=>{
      const t=Main.session.getActiveTab(),source=Main.session.linkedDatasetStore.get(t.datasetId);
      return coords.map(c=>Number(source.cells[c.row][c.col]));
    },coordinates);
    await expect.poll(cells).toEqual([123,7,9]);
    const {buildWorkspaceArchive,openWorkspaceArchive}=require('../helpers/archiveDriver');
    const {waitForDocumentOpenComplete}=require('../helpers/workspaceDriver');
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:true});
    await openWorkspaceArchive(page,archive,{filePath:testInfo.outputPath('source-only.graph'),componentType:owner.type});
    await waitForDocumentOpenComplete(page);
    await waitForComponentOwnerReady(page,owner.type,{requireMountedRoot:true,requireIdle:true});
    await expect.poll(cells).toEqual([123,7,9]);
    const restored=await page.evaluate(()=>{
      const t=Main.session.getActiveTab(),d=Main.session.workspaceState.sourceDocuments.find(item=>item.sourceId===t.prismBinding.sourceId);
      return {proof:Shared.prismDocument.getSourceTableProof(d,t.prismBinding),graphProof:t.prismBinding.savebackProof};
    });
    expect(restored.proof).toEqual(owner.sourceProof);
    expect(restored.graphProof).toBeNull();
    const result=await page.evaluate(async()=>{
      const t=Main.session.getActiveTab(),d=Main.session.workspaceState.sourceDocuments.find(d=>d.sourceId===t.prismBinding.sourceId);
      const r=await Main.prismDocuments.preflightSaveToPrism(Main.tabs.getSessionActionsContext(),{initiatingTabId:t.id,sourceId:d.sourceId,sourceGeneration:d.sourceGeneration});
      return {status:r.status,result:r.result,changes:r.prepared?.preflight.stateChanges};
    });
    expect(result.status,JSON.stringify(result)).toBe('ready');
    expect(result.changes.filter(c=>c.reason==='table-data')).toHaveLength(1);
    await installPrismCopyProbe(page,'sourceOnlyCopy',original.toString('base64'),path.basename(file));
    await page.locator('#'+owner.type+'Page').getByRole('tab',{name:'General',exact:true}).click();
    await page.locator('#save'+owner.type[0].toUpperCase()+owner.type.slice(1)).click();
    const candidate=await exportPrismCopy(page,'sourceOnlyCopy');
    const verified=await page.evaluate(async({extension,tableId,physicalRow})=>{
      const probe=window.sourceOnlyCopy;
      if(extension==='prism'){
        const a=await JSZip.loadAsync(probe.original),b=await JSZip.loadAsync(probe.bytes());
        const d=JSON.parse(await b.file('document.json').async('string'));
        const csv=await b.file('data/tables/'+tableId+'/data.csv').async('string');
        return {graphs:(d.sheets.graphs||[]).length,unchangedDocument:(await a.file('document.json').async('string'))===(await b.file('document.json').async('string')),values:csv.trimEnd().split(/\r?\n/)[physicalRow].split(',').slice(1,4).map(Number)};
      }
      const a=Shared.pzfxTransport.open(probe.original),b=Shared.pzfxTransport.open(probe.bytes());
      return {graphs:0,unchangedDocument:a.doc.getElementsByTagName('Table').length===b.doc.getElementsByTagName('Table').length,values:b.sourceColumns(b.table(tableId)).slice(1,4).map(c=>Number(c.values[physicalRow].textContent))};
    },{extension,tableId:owner.tableId,physicalRow});
    expect(verified).toEqual({graphs:0,unchangedDocument:true,values:[123,7,9]});
    expect(fs.readFileSync(file)).toEqual(original);
    fs.writeFileSync(testInfo.outputPath('source-only-edited.'+extension),candidate);
  });
}

for(const name of ['individual-baseline-boxplot','line-graph','grouped-individual-2','pie-chart-import-baseline']){
  for(const extension of ['prism','pzfx']){
    test('native raw source-only table: '+name+'.'+extension,async({page},testInfo)=>{
      const root=process.env.GRAPHITIX_PRISM_SOURCE_ONLY_FIXTURES;
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_SOURCE_ONLY_FIXTURES',root),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External native source-only fixtures required.');
      test.setTimeout(150000);
      const file=path.join(root,name+'.'+extension),original=fs.readFileSync(file);
      await installLocalCdnOverrides(page);
      await page.goto('/index.html');
      await page.locator('#welcomeGraphFileInput').setInputFiles(file);
      await expect.poll(()=>page.evaluate(()=>Main.session.workspaceState.tabs.some(t=>t.prismBinding)),{timeout:30000}).toBe(true);
      await page.waitForFunction(()=>!Main.session.workspaceState.prismImportOperation?.active);
      const diagnostic=await page.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.prismBinding).map(t=>({sourceTableOnly:t.prismBinding.sourceTableOnly,proof:t.prismBinding.savebackProof?.schemaVersion,projection:!!t.prismBinding.sourceProjection,linked:!!t.datasetId,format:t.prismBinding.dataFormat,type:t.prismBinding.tableType})));
      expect(diagnostic.some(t=>t.sourceTableOnly),JSON.stringify(diagnostic)).toBe(true);
      await page.waitForFunction(()=>!Main.session.workspaceState.prismImportOperation?.active);
      const owner=await page.evaluate(()=>{
        const t=Main.session.workspaceState.tabs.find(t=>t.prismBinding?.sourceTableOnly);
        const d=Main.session.workspaceState.sourceDocuments.find(d=>d.sourceId===t.prismBinding.sourceId);
        return {id:t.id,type:t.type,tableId:t.prismBinding.tableId,available:Main.prismDocuments.getSaveAvailability(t.id),
          proof:Shared.prismDocument.getSourceTableProof(d,t.prismBinding),graphHash:t.prismBinding.savebackProof?.prismGraphBinaryHash};
      });
      expect(owner.proof?.version).toBe(1);expect(owner.graphHash).toBeUndefined();
      expect(owner.available.available,JSON.stringify(owner.available)).toBe(true);
      if(await page.evaluate(()=>Main.session.getActiveTab().id)!==owner.id)
        await page.locator('.workspace-tab[data-tab-id="'+owner.id+'"]').click();
      await waitForComponentOwnerReady(page,owner.type,{requireMountedRoot:true,requireIdle:true});
      const cell=await page.evaluate(()=>{
        const t=Main.session.getActiveTab(),p=t.dataBindings[0].projection,source=Main.session.linkedDatasetStore.get(t.datasetId);
        for(let r=2;r<p.cells.length;r++)for(let c=0;c<p.cells[r].length;c++){
          const index=p.cells[r][c];
          if(index==null||index<p.width)continue;
          const row=Math.floor(index/p.width),col=index%p.width;
          const v=source.cells[row]?.[col];
          if(v!==''&&v!=null&&Number.isFinite(Number(v)))return {r,c,row,col,value:Number(v)+10};
        }
        throw new Error('No mapped numeric cell');
      });
      await page.evaluate(({type,cell})=>{
        const t=Main.session.getActiveTab();Shared.hot.__tabTablePools[type].byTab[t.id].instance.setDataAtCell(cell.r,cell.c,cell.value,'edit');
      },{type:owner.type,cell});
      await expect.poll(()=>page.evaluate(cell=>{
        const t=Main.session.getActiveTab();return Number(Main.session.linkedDatasetStore.get(t.datasetId).cells[cell.row][cell.col]);
      },cell)).toBe(cell.value);
      const result=await page.evaluate(async()=>{
        const t=Main.session.getActiveTab(),d=Main.session.workspaceState.sourceDocuments.find(d=>d.sourceId===t.prismBinding.sourceId);
        const r=await Main.prismDocuments.preflightSaveToPrism(Main.tabs.getSessionActionsContext(),{initiatingTabId:t.id,sourceId:d.sourceId,sourceGeneration:d.sourceGeneration});
        return {status:r.status,result:r.result,changes:r.prepared?.preflight.stateChanges};
      });
      expect(result.status,JSON.stringify(result)).toBe('ready');
      await installPrismCopyProbe(page,'rawSourceCopy',original.toString('base64'),path.basename(file));
      await page.locator('#'+owner.type+'Page').getByRole('tab',{name:'General',exact:true}).click();
      await page.locator('#save'+owner.type[0].toUpperCase()+owner.type.slice(1)).click();
      const candidate=await exportPrismCopy(page,'rawSourceCopy');
      const value=await page.evaluate(async({extension,tableId,cell})=>{
        const probe=window.rawSourceCopy;
        if(extension==='prism'){
          const a=await JSZip.loadAsync(probe.original),b=await JSZip.loadAsync(probe.bytes());
          if(await a.file('document.json').async('string')!==await b.file('document.json').async('string'))throw new Error('Document changed');
          const csv=await b.file('data/tables/'+tableId+'/data.csv').async('string');
          return Number(csv.trimEnd().split(/\r?\n/)[cell.row-1].split(',')[cell.col]);
        }
        return Number(Shared.pzfxTransport.open(probe.bytes()).sourceColumns(Shared.pzfxTransport.open(probe.bytes()).table(tableId))[cell.col].values[cell.row-1].textContent);
      },{extension,tableId:owner.tableId,cell});
      expect(value).toBe(cell.value);
      expect(fs.readFileSync(file)).toEqual(original);
      fs.writeFileSync(testInfo.outputPath(name+'-edited.'+extension),candidate);
    });
  }
}
