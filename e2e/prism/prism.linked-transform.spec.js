'use strict';
const { clickWorkspaceTab } = require('../helpers/uiDriver');
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { waitForOwnerReady } = require('../../test-support/readiness');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const { installPrismCopyProbe, exportPrismCopy } = require('../helpers/prismCopyDriver');
const { externalFixtureUnavailable } = require('../helpers/privateWitness');
const JSZip = require('jszip');

const root = process.env.GRAPHITIX_PRISM_TRANSFORM_FIXTURES;
const files = ['drug-response.prism', 'example-linked-data.prism', 'example-linked-data-standard.prism'];
const fixtureFor = filename => {
  const file = root && path.join(root, filename);
  if (!file) {
    if (process.env.GRAPHITIX_REQUIRE_PRIVATE_WITNESSES === '1') {
      throw new Error('Missing GRAPHITIX_PRISM_TRANSFORM_FIXTURES');
    }
    return null;
  }
  if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
    throw new Error('Missing transform witness: ' + filename);
  }
  fs.accessSync(file, fs.constants.R_OK);
  return file;
};
const read = page => page.evaluate(() => {
  const tab = Main.session.getActiveTab();
  const table = Shared.hot.getOwnedTable(tab);
  const binding = tab.dataBindings[0];
  const manager = table['__' + tab.type + 'DataViewsManager'];
  const raw = manager.getView('raw');
  const source = Main.session.linkedDatasetStore.get(tab.datasetId);
  return { id: tab.id, datasetId: tab.datasetId, binding, data: raw.data,
    title: raw.title, readOnly: raw.readOnly, gridReadOnly: table.__dataViewsReadOnly,
    canonical: Shared.linkedDatasets.projectData(source.cells, binding.projection),
    fit: tab.payload.config?.prismFitRecipe || null };
});
const activate = async (page, id, type) => {
  if (await page.evaluate(() => Main.session.getActiveTab().id) !== id) {
    await clickWorkspaceTab(page, id);
  }
  await waitForOwnerReady(page, { type, expectedTabId: id, requireIdle: true, requirePublished: true });
};

for (const [filename, combined] of files.flatMap(file => [[file, false], [file, true]])) {
  test(filename + (combined ? ' exports combined source and derived graph edits' : ' has one canonical source and a live read-only transformed graph'), async ({ page, browser, baseURL }, testInfo) => {
    const file = fixtureFor(filename);
    test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_TRANSFORM_FIXTURES',file), '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External native fixture required.');
    test.setTimeout(240000);
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    await installLocalCdnOverrides(page);
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(file);
    await page.waitForFunction(() => Main.session.workspaceState.prismImportOperation?.active === true || Main.session.workspaceState.tabs.some(t => t.prismBinding));
    await page.waitForFunction(() => Main.session.workspaceState.prismImportOperation?.active !== true, null, {timeout: 120000});
    await waitForDocumentOpenComplete(page);
    const owners = await page.evaluate(() => Main.session.workspaceState.tabs.filter(t => t.type).map(t => ({
      id:t.id, type:t.type, datasetId:t.datasetId, computed:t.dataBindings?.[0]?.computed
    })));
    expect(owners).toHaveLength(2);
    const derived = owners.find(t => t.computed);
    const source = owners.find(t => !t.computed);
    expect(derived).toBeTruthy();
    expect(source).toBeTruthy();
    expect(derived.datasetId).toBe(source.datasetId);
    expect(derived.computed.version).toBe(3);
    await activate(page, derived.id, derived.type);
    const check = state => {
      expect(state.title).toBe('log10(X)');
      expect(state.readOnly).toBe(true);
      expect(state.gridReadOnly).toBe(true);
      const opts = state.binding.computed.stages[0].transformOptions;
      expect(opts.invalidNumeric).toBe('missing');
      const expected = state.canonical.map((row,r) => row.map((cell,c) => {
        if (r < opts.headerRows || c !== opts.startCol || cell === '' || cell == null) return cell;
        return Number(cell) > 0 ? Math.log10(Number(cell)) : '';
      }));
      expect(state.data).toEqual(expected);
      if (filename === 'drug-response.prism') expect(state.fit?.modelId).toBe('doseResponse4pl');
      else expect(state.fit).toBeNull();
    };
    const first = await read(page);
    check(first);
    const c = first.binding.computed.stages[0].transformOptions.startCol;
    const sourceX = first.canonical[1][c];
    if (filename !== 'drug-response.prism') {
      expect(Number(sourceX)).toBe(0);
      expect(first.data[1][c]).toBe('');
    }
    await page.screenshot({path:testInfo.outputPath('computed.png')});
    expect(await page.evaluate(c => Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(1,c,999,'edit'), c)).toBe(false);
    // The verified standalone transform admits X edits; the nonlinear
    // dependency chain is qualified for same-shape numeric Y edits.
    const editColumn=filename==='drug-response.prism'?c+1:c;
    const requested=filename==='drug-response.prism'?12:100;
    const expected=filename==='drug-response.prism'?12:2;
    await activate(page, source.id, source.type);
    const original = await read(page);
    expect(original.readOnly).toBe(false);
    await page.evaluate(({col,value})=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(1,col,value,'edit'),
      {col:editColumn,value:requested});
    await activate(page,derived.id,derived.type);
    await expect.poll(async()=>Number((await read(page)).data[1][editColumn])).toBe(expected);
    check(await read(page));
    const native=await page.evaluate(async()=>{
      const t=Main.session.getActiveTab(),d=Main.session.workspaceState.sourceDocuments[0];
      const r=await Main.prismDocuments.preflightSaveToPrism(Main.tabs.getSessionActionsContext(),{
        initiatingTabId:t.id,sourceId:d.sourceId,sourceGeneration:d.sourceGeneration});
      return {status:r.status,result:r.result,patches:r.prepared?.preflight?.patches?.map(p=>({kind:p.kind,name:p.name,analysisId:p.analysisId}))};
    });
    expect(native.status,JSON.stringify(native.result)).toBe('ready');
    const invalidations=native.patches.filter(p=>p.kind==='analysis-result-invalidation'||p.kind==='analysis-materialized-invalidation');
    expect(invalidations.filter(p=>p.kind==='analysis-result-invalidation')).toHaveLength(filename==='drug-response.prism'?2:1);
    expect(invalidations.filter(p=>p.kind==='analysis-materialized-invalidation')).toHaveLength(filename==='drug-response.prism'?12:3);
    await activate(page,source.id,source.type);
    expect(await page.evaluate(()=>Shared.undoManager.undo())).not.toBe(false);
    await activate(page,derived.id,derived.type);
    await expect.poll(async()=> (await read(page)).data[1][editColumn]).toEqual(first.data[1][editColumn]);
    await activate(page,source.id,source.type);
    expect(await page.evaluate(()=>Shared.undoManager.redo())).not.toBe(false);
    await activate(page,derived.id,derived.type);
    await expect.poll(async()=>Number((await read(page)).data[1][editColumn])).toBe(expected);
    let graphMember;
    if(combined){
      graphMember=await page.evaluate(()=> 'graphs/'+Main.session.getActiveTab().prismBinding.graphId+'/data.bin');
      const panel=page.locator('#'+derived.type+'Page');
      await panel.locator('[data-axis-hit-target="1"][data-axis-key="x"]').first().click({force:true});
      await page.locator('button[title*="edit axis line color"]:visible').click();
      await page.locator('.shared-color-picker[data-visible="1"] [data-color="#C00000"]').first().click();
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await panel.locator('text[data-font-role="yTick"]').first().dblclick();
      await page.locator('[aria-label="Font color"]:visible').click();
      await page.locator('.shared-color-picker[data-visible="1"] [data-color="#0070C0"]').first().click();
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await activate(page,derived.id,derived.type);
    }
    const checkAppearance=async target=>{
      if(!combined)return;
      const config=await target.evaluate(()=>Main.session.getActiveTab().payload.config);
      expect(config.axis.color.toLowerCase()).toBe('#c00000');
      expect(config.fontStyles.yTick.fill.toLowerCase()).toBe('#0070c0');
    };
    await checkAppearance(page);
    const originalBytes=fs.readFileSync(file);
    await installPrismCopyProbe(page,'__sourceEditCopy',originalBytes.toString('base64'),filename);
    await page.locator('#'+derived.type+'Page').getByRole('tab',{name:'General',exact:true}).click();
    await page.locator('#save'+derived.type[0].toUpperCase()+derived.type.slice(1)).click();
    const exported=await exportPrismCopy(page,'__sourceEditCopy');
    const originalZip=await JSZip.loadAsync(originalBytes,{checkCRC32:true}),candidate=await JSZip.loadAsync(exported,{checkCRC32:true});
    const removed=Object.keys(originalZip.files).filter(name=>!candidate.files[name]).sort();
    expect(removed).toEqual(invalidations.map(p=>p.name).sort());
    const changed=[];
    for(const [name,member] of Object.entries(candidate.files)){
      if(!member.dir&&!(await member.async('nodebuffer')).equals(await originalZip.file(name).async('nodebuffer')))changed.push(name);
    }
    expect(changed.filter(name=>/^data\/tables\/[^/]+\/data\.csv$/.test(name))).toHaveLength(1);
    expect(changed.filter(name=>name.startsWith('graphs/'))).toEqual(combined?[graphMember]:[]);
    expect(changed.every(name=>name===graphMember||/^data\/(tables\/[^/]+\/data\.csv|sets\/[^/]+\.json)$/.test(name))).toBe(true);
    const copy=testInfo.outputPath('source-edit-copy.prism');
    fs.writeFileSync(copy,exported);
    expect(fs.readFileSync(file)).toEqual(originalBytes);
    const saved = await read(page);
    check(saved);
    const archive = await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const context = await browser.newContext({baseURL});
    try {
      const reopened = await context.newPage();
      await installLocalCdnOverrides(reopened);
      await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:derived.type});
      await waitForDocumentOpenComplete(reopened);
      const restored = await reopened.evaluate(() => Main.session.workspaceState.tabs.find(t => t.dataBindings?.[0]?.computed));
      await activate(reopened, restored.id, restored.type);
      const actual = await read(reopened);
      check(actual);
      expect(actual.data).toEqual(saved.data);
      expect(actual.binding.computed).toEqual(saved.binding.computed);
      await checkAppearance(reopened);
      const imported=await context.newPage();
      await installLocalCdnOverrides(imported);
      await imported.goto('/index.html');
      await imported.locator('#welcomeGraphFileInput').setInputFiles(copy);
      await waitForDocumentOpenComplete(imported);
      await imported.waitForFunction(()=>Main.session.workspaceState.prismImportOperation?.active!==true
        &&Main.session.workspaceState.tabs.some(t=>t.dataBindings?.[0]?.computed));
      const importedOwner=await imported.evaluate(()=>Main.session.workspaceState.tabs.find(t=>t.dataBindings?.[0]?.computed));
      await activate(imported,importedOwner.id,importedOwner.type);
      const reimported=await read(imported);
      check(reimported);
      // Native CSV observations reimport as text; the .graph check above
      // still requires exact typed matrix equality.
      expect(reimported.data.map(row=>row.map(cell=>String(cell??''))))
        .toEqual(saved.data.map(row=>row.map(cell=>String(cell??''))));
      expect(reimported.binding.computed).toEqual(saved.binding.computed);
      await checkAppearance(imported);

      // Reimport the first copy as a new document and change the source
      // again. The entire dependency chain was invalidated on first save.
      // No cache member needs removing a second time.
      const sourceOwner = await imported.evaluate(() => Main.session.workspaceState.tabs.find(
        t => t.prismBinding && !t.dataBindings?.[0]?.computed));
      expect(sourceOwner).toBeTruthy();
      await activate(imported, sourceOwner.id, sourceOwner.type);
      const secondValue = filename === 'drug-response.prism' ? 13 : 50;
      const secondExpected = filename === 'drug-response.prism' ? 13 : Math.log10(50);
      expect(await imported.evaluate(({col,value}) =>
        Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(1,col,value,'edit'),
      {col:editColumn,value:secondValue})).not.toBe(false);
      await activate(imported, importedOwner.id, importedOwner.type);
      await expect.poll(async()=>Number((await read(imported)).data[1][editColumn])).toBeCloseTo(secondExpected,12);
      const secondState = await read(imported);
      check(secondState);
      await checkAppearance(imported);
      const inspect = target => target.evaluate(async()=>{
        const t=Main.session.getActiveTab(),d=Main.session.workspaceState.sourceDocuments[0];
        const r=await Main.prismDocuments.preflightSaveToPrism(Main.tabs.getSessionActionsContext(),{
          initiatingTabId:t.id,sourceId:d.sourceId,sourceGeneration:d.sourceGeneration});
        return {status:r.status,result:r.result,patches:r.prepared?.preflight?.patches?.map(p=>({kind:p.kind,name:p.name}))};
      });
      const secondPreflight=await inspect(imported);
      expect(secondPreflight.status,JSON.stringify(secondPreflight.result)).toBe('ready');
      expect(secondPreflight.patches.filter(p=>p.kind.startsWith('analysis-'))).toEqual([]);
      const sourceMember=changed.find(name=>/^data\/tables\/[^/]+\/data\.csv$/.test(name));
      expect(secondPreflight.patches).toEqual(expect.arrayContaining([
        expect.objectContaining({kind:'table-data',name:sourceMember})
      ]));
      await installPrismCopyProbe(imported,'__repeatCopy',exported.toString('base64'),path.basename(copy));
      await imported.locator('#'+importedOwner.type+'Page').getByRole('tab',{name:'General',exact:true}).click();
      await imported.locator('#save'+importedOwner.type[0].toUpperCase()+importedOwner.type.slice(1)).click();
      const secondBytes=await exportPrismCopy(imported,'__repeatCopy');
      const secondZip=await JSZip.loadAsync(secondBytes,{checkCRC32:true});
      expect(Object.keys(secondZip.files).sort()).toEqual(Object.keys(candidate.files).sort());
      const changedAgain=[];
      for(const [name,member] of Object.entries(secondZip.files)){
        if(member.dir)continue;
        const previous=await candidate.file(name).async('nodebuffer');
        const next=await member.async('nodebuffer');
        if(previous.equals(next))continue;
        changedAgain.push(name);
        if(name!==sourceMember){
          expect(name).toMatch(/^data\/sets\/[^/]+\.json$/);
          expect(JSON.parse(next.toString('utf8'))).toEqual(JSON.parse(previous.toString('utf8')));
        }
      }
      expect(changedAgain).toContain(sourceMember);
      const secondCopy=testInfo.outputPath('second-source-edit-copy.prism');
      fs.writeFileSync(secondCopy,secondBytes);
      expect(fs.readFileSync(copy)).toEqual(exported);
      const finalPage=await context.newPage();
      await installLocalCdnOverrides(finalPage);
      await finalPage.goto('/index.html');
      await finalPage.locator('#welcomeGraphFileInput').setInputFiles(secondCopy);
      await waitForDocumentOpenComplete(finalPage);
      await finalPage.waitForFunction(()=>Main.session.workspaceState.prismImportOperation?.active!==true
        &&Main.session.workspaceState.tabs.some(t=>t.dataBindings?.[0]?.computed));
      const finalOwner=await finalPage.evaluate(()=>Main.session.workspaceState.tabs.find(t=>t.dataBindings?.[0]?.computed));
      await activate(finalPage,finalOwner.id,finalOwner.type);
      const finalState=await read(finalPage);
      check(finalState);
      expect(finalState.data.map(row=>row.map(cell=>String(cell??''))))
        .toEqual(secondState.data.map(row=>row.map(cell=>String(cell??''))));
      expect(finalState.binding.computed).toEqual(secondState.binding.computed);
      await checkAppearance(finalPage);
      await finalPage.close();

      if(!combined){
        // Reinsert either one orphaned member or one whole analysis's
        // cache into an otherwise completely invalidated native copy.
        // Neither partial storage nor mixed chain states may be writable.
        const materialized=invalidations.find(p=>p.kind==='analysis-materialized-invalidation');
        expect(materialized).toBeTruthy();
        const invalidStates=[[materialized.name]];
        if(filename==='drug-response.prism'){
          const rootId=invalidations.find(p=>p.kind==='analysis-result-invalidation').analysisId;
          const rootMembers=invalidations.filter(p=>p.analysisId===rootId).map(p=>p.name);
          expect(rootMembers.length).toBeGreaterThan(1);
          expect(rootMembers.length).toBeLessThan(invalidations.length);
          invalidStates.push(rootMembers);
        }
        for(const [i,names] of invalidStates.entries()){
          const invalidZip=await JSZip.loadAsync(exported,{checkCRC32:true});
          for(const name of names) invalidZip.file(name,await originalZip.file(name).async('nodebuffer'),{createFolders:false});
          const invalidFile=testInfo.outputPath('incomplete-cache-'+i+'.prism');
          fs.writeFileSync(invalidFile,await invalidZip.generateAsync({type:'nodebuffer'}));
          const invalidPage=await context.newPage();
          try{
            await installLocalCdnOverrides(invalidPage);
            await invalidPage.goto('/index.html');
            await invalidPage.locator('#welcomeGraphFileInput').setInputFiles(invalidFile);
            await waitForDocumentOpenComplete(invalidPage);
            await invalidPage.waitForFunction(()=>Main.session.workspaceState.prismImportOperation?.active!==true
              &&Main.session.workspaceState.tabs.some(t=>t.dataBindings?.[0]?.computed));
            const invalidOwners=await invalidPage.evaluate(()=>Main.session.workspaceState.tabs
              .filter(t=>t.prismBinding).map(t=>({id:t.id,type:t.type,computed:!!t.dataBindings?.[0]?.computed})));
            expect(invalidOwners).toHaveLength(2);
            const editable=invalidOwners.find(t=>!t.computed);
            const computed=invalidOwners.find(t=>t.computed);
            expect(editable).toBeTruthy();
            expect(computed).toBeTruthy();
            await activate(invalidPage,editable.id,editable.type);
            await invalidPage.evaluate(({col,value})=>Shared.hot.getOwnedTable(Main.session.getActiveTab())
              .setDataAtCell(1,col,value,'edit'),{col:editColumn,value:secondValue});
            await activate(invalidPage,computed.id,computed.type);
            await expect.poll(async()=>Number((await read(invalidPage)).data[1][editColumn])).toBeCloseTo(secondExpected,12);
            const denied=await inspect(invalidPage);
            expect(denied.status,JSON.stringify(denied.result)).toBe('blocked');
            expect(denied.result.changes).toContainEqual(expect.objectContaining({reason:'native-analysis-dependency-stale'}));
          }finally{await invalidPage.close();}
        }
      }
      fs.writeFileSync(testInfo.outputPath('repeat-receipt.json'),JSON.stringify({
        filename,combined,copy,secondCopy,sourceMember,secondValue,secondExpected
      },null,2));
    } finally { await context.close(); }
    expect(errors).toEqual([]);
  });
}

for (const filename of files) {
  test(filename + ' exports graph appearance without editing native analysis or source data', async ({ page }, testInfo) => {
    const file = fixtureFor(filename);
    test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_TRANSFORM_FIXTURES',file), '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External native fixture required.');
    test.setTimeout(180000);
    const original = fs.readFileSync(file);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1920,height:1080});
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(file);
    await page.waitForFunction(() => Main.session.workspaceState.prismImportOperation?.active === true || Main.session.workspaceState.tabs.some(t => t.prismBinding));
    await page.waitForFunction(() => Main.session.workspaceState.prismImportOperation?.active !== true, null, {timeout:120000});
    await waitForDocumentOpenComplete(page);
    const owners = () => page.evaluate(() => Main.session.workspaceState.tabs.filter(t => t.prismBinding).map(t => ({
      id:t.id,type:t.type,computed:!!t.dataBindings?.[0]?.computed,graphId:t.prismBinding.graphId,
      color:t.payload.config.axis.color
    })));
    const initial = await owners();
    const derived = initial.find(t => t.computed);
    const source = initial.find(t => !t.computed);
    expect(derived).toBeTruthy();
    expect(source).toBeTruthy();
    await activate(page,derived.id,derived.type);
    const baseline = await read(page);
    const preflight = () => page.evaluate(async () => {
      const t=Main.session.getActiveTab();
      const d=Main.session.workspaceState.sourceDocuments.find(d=>d.sourceId===t.prismBinding.sourceId);
      const r=await Main.prismDocuments.preflightSaveToPrism(Main.tabs.getSessionActionsContext(),{
        initiatingTabId:t.id,sourceId:d.sourceId,sourceGeneration:d.sourceGeneration
      });
      return {status:r.status,result:r.result,changes:r.prepared?.preflight?.stateChanges};
    });
    const unchanged=await preflight();
    expect(unchanged.status,JSON.stringify(unchanged.result)).toBe('ready');
    const pageRoot = page.locator('#'+derived.type+'Page');
    await pageRoot.locator('[data-axis-hit-target="1"][data-axis-key="x"]').first().click({force:true});
    await page.locator('button[title*="edit axis line color"]:visible').click();
    await page.locator('.shared-color-picker[data-visible="1"] [data-color="#C00000"]').first().click();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect.poll(async()=> (await owners()).find(t=>t.id===derived.id).color.toLowerCase()).toBe('#c00000');
    if(filename==='drug-response.prism'){
      await pageRoot.locator('[data-axis-hit-target="1"][data-axis-key="x"]').first().click({force:true});
      const minor=page.getByRole('checkbox',{name:'Toggle minor ticks'});
      await minor.setChecked(!await minor.isChecked());
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await pageRoot.locator('text[data-font-role="yTick"]').first().dblclick();
      await page.getByRole('button',{name:'Toggle italic',exact:true}).click();
      await page.locator('[aria-label="Font color"]:visible').click();
      await page.locator('.shared-color-picker[data-visible="1"] [data-color="#FF0000"]').first().click();
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await pageRoot.locator('text[data-font-role="xTitle"]').first().dblclick();
      await page.getByRole('button',{name:'Toggle bold',exact:true}).click();
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await page.locator('#scatterPlot [data-scatter-point-interaction]').first().dispatchEvent('click');
      await page.getByRole('button',{name:'Fill / shape',exact:true}).click();
      await page.locator('.shared-color-picker[data-visible="1"] [data-color="#FF0000"]').first().click();
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
    }
    await activate(page,derived.id,derived.type);
    const checked=await preflight();
    expect(checked.status).toBe('ready');
    const edits=checked.changes.filter(change=>change.reason!=='graphitix-local-differences').flatMap(change=>change.edits||[]);
    expect(edits).toEqual(expect.arrayContaining([expect.objectContaining({path:'/payload/config/axis/color',value:'#c00000'})]));
    if(filename==='drug-response.prism') expect(edits).toEqual(expect.arrayContaining([
      expect.objectContaining({path:'/payload/config/labelStyles/plot:0/fill',value:'#FF0000'}),
      expect.objectContaining({path:'/payload/config/axis/minorTicksX'}),
      expect.objectContaining({path:'/payload/config/fontStyles/yTick/fontStyle'}),
      expect.objectContaining({path:'/payload/config/fontStyles/yTick/fill'}),
      expect.objectContaining({path:'/payload/config/fontStyles/xTitle/fontWeight'})
    ]));
    expect((await owners()).find(t=>t.id===source.id)).toEqual(source);
    expect((await read(page)).data).toEqual(baseline.data);
    expect((await read(page)).fit).toEqual(baseline.fit);
    await installPrismCopyProbe(page,'__derivedCopy',original.toString('base64'),filename);
    await pageRoot.getByRole('tab',{name:'General',exact:true}).click();
    const saveId='#save'+derived.type[0].toUpperCase()+derived.type.slice(1);
    await page.locator(saveId).click();
    const dialog=page.getByRole('dialog',{name:'Save changes',exact:true});
    await expect(dialog.getByRole('button',{name:'Export Prism copy',exact:true})).toBeEnabled();
    await page.screenshot({path:testInfo.outputPath('save-dialog.png')});
    const exported=await exportPrismCopy(page,'__derivedCopy');
    const a=await JSZip.loadAsync(original,{checkCRC32:true});
    const b=await JSZip.loadAsync(exported,{checkCRC32:true});
    expect(Object.keys(b.files).sort()).toEqual(Object.keys(a.files).sort());
    const changed=[];
    for(const [name,entry] of Object.entries(a.files)){
      if(!entry.dir&&!(await entry.async('nodebuffer')).equals(await b.file(name).async('nodebuffer'))) changed.push(name);
    }
    expect(changed).toEqual(['graphs/'+derived.graphId+'/data.bin']);
    expect(fs.readFileSync(file)).toEqual(original);
    const copy=testInfo.outputPath('derived-copy.prism');
    fs.writeFileSync(copy,exported);
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(copy);
    await page.waitForFunction(()=>Main.session.workspaceState.prismImportOperation?.active===true||Main.session.workspaceState.tabs.some(t=>t.prismBinding));
    await page.waitForFunction(()=>Main.session.workspaceState.prismImportOperation?.active!==true,null,{timeout:120000});
    await waitForDocumentOpenComplete(page);
    const restored=(await owners()).find(t=>t.computed);
    expect(restored.color.toLowerCase()).toBe('#c00000');
    await activate(page,restored.id,restored.type);
    const actual=await read(page);
    expect(actual.readOnly).toBe(true);
    expect(actual.data).toEqual(baseline.data);
    expect(actual.fit).toEqual(baseline.fit);
    // Editing the canonical source is a different transaction; it must
    // not be silently exported as an appearance-only modification.
    const restoredSource=(await owners()).find(t=>!t.computed);
    await activate(page,restoredSource.id,restoredSource.type);
    const c=baseline.binding.computed.stages[0].transformOptions.startCol;
    await page.evaluate(c=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(1,c,100,'edit'),c);
    await activate(page,restored.id,restored.type);
    await expect.poll(async()=>(await read(page)).data[1][c]).toBe(2);
    expect((await preflight()).status).toBe(filename==='drug-response.prism'?'blocked':'ready');
  });
}
