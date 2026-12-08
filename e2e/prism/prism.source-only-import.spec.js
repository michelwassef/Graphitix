'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const zlib = require('node:zlib');
const JSZip = require('jszip');
const { test, expect } = require('@playwright/test');
const { parseOuter } = require('../../js/shared/prismBinary');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const { installPrismCopyProbe, exportPrismCopy } = require('../helpers/prismCopyDriver');

const fixtures = path.resolve(__dirname, '../../__tests__/fixtures/prism-binary/v10/matched-pzfx');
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
  const owner = await page.evaluate(()=>{const t=Main.session.getActiveTab();return {id:t.id,type:t.type};});
  await waitForComponentOwnerReady(page,owner.type,{expectedTabId:owner.id,requireIdle:true,requirePublished:true,requireMountedRoot:true});
  return page.evaluate(()=>{
    const t=Main.session.getActiveTab(), state=Main.session.workspaceState;
    const source=Main.session.linkedDatasetStore.get(t.datasetId);
    const grid=Shared.linkedDatasets.projectData(source.cells,t.dataBindings[0].projection);
    const live=Shared.hot.getOwnedTable(t).getData();
    const same=grid.every((row,r)=>row.every((value,c)=>String(value??'')===String(live[r]?.[c]??'')));
    return {title:t.title,type:t.type,graphId:t.prismBinding.graphId,tableId:t.prismBinding.tableId,
      sourceOnly:t.prismBinding.sourceTableOnly,ownerCount:state.tabs.filter(tab=>!tab.isWelcome).length,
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
    expect(baseline).toMatchObject({title:expect.stringMatching(/\(data only\)$/),graphId:'',sourceOnly:true,ownerCount:1,liveMatchesProjection:true});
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


// Private corpus witnesses are opt-in. Exercise real rejected graphs across
// versions and table layouts, not only the controlled unknown-mode mutation.
const witnessRoot=process.env.GRAPHITIX_PRISM_SOURCE_ONLY_WITNESSES;
for(const witness of [
  {file:'testfiles/2017-09-28 Mann-Whitney.pzfx',types:['box']},
  {file:'testfiles/opossum-score-correlation.pzfx',types:['box']},
  {file:'testfiles/heatmap-tests.prism',types:['box','box']},
  {file:'Prism-compatibility-atlas-20261113/seeds/portfolio-error-bar-direction/baseline.prism',types:['scatter']},
  {file:'Prism-compatibility-atlas-20261113/seeds/portfolio-error-bar-direction/baseline.pzfx',types:['scatter']}
]){
  (witnessRoot ? test : test.skip)(`authentic source-only witness: ${witness.file}`,async({page,browser,baseURL})=>{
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
