'use strict';
const fs=require('node:fs');
const path=require('node:path');
const JSZip=require('jszip');
const {test,expect}=require('@playwright/test');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {waitForDocumentOpenComplete}=require('../helpers/workspaceDriver');
const {waitForComponentOwnerReady}=require('../helpers/contractWaits');
const {buildWorkspaceArchive,openWorkspaceArchiveBuffer}=require('../helpers/archiveDriver');
const {installPrismCopyProbe,exportPrismCopy}=require('../helpers/prismCopyDriver');
const {externalFixtureUnavailable}=require('../helpers/privateWitness');

const cases=[
  {name:'dunnett-ref',reference:1,postHoc:'dunnettTest',correction:'none',restore:true},
  {name:'dunnett-ref2',reference:2,postHoc:'dunnettTest',correction:'none'},
  {name:'tukey',scope:'all',postHoc:'tukey',correction:'none'},
  {name:'sidak',scope:'all',postHoc:'anovaPooled',correction:'sidak'},
  {name:'bonferroni',reference:1,postHoc:'anovaPooled',correction:'bonferroni'},
  {name:'holm',reference:1,postHoc:'anovaPooled',correction:'holm-sidak'},
  {name:'friedman-ref',source:'friedman-test-none',reference:1,postHoc:'friedmanDunn',correction:'bonferroni'},
  {name:'rm-ref',source:'repeated-measures-anova-glm',reference:1,postHoc:'pairedDunnett',correction:'none'},
  {name:'brown-ref',source:'brown-forsythe-anova-none',reference:1,postHoc:'dunnettT3Reference',correction:'none'},
  {name:'dependent native brackets',reference:1,postHoc:'dunnettTest',correction:'none',dependent:true},
  {name:'bh-reference',expansion:true,oracle:'bh',reference:1,postHoc:'anovaPooled',correction:'bh',restore:true},
  {name:'none-reference',expansion:true,oracle:'none',reference:1,postHoc:'anovaPooled',correction:'none'},
  {name:'bh-all',expansion:true,scope:'all',postHoc:'anovaPooled',correction:'bh'},
  {name:'none-all',expansion:true,scope:'all',postHoc:'anovaPooled',correction:'none'},
  {name:'friedman-all',expansion:true,source:'friedman-test-none',scope:'all',postHoc:'friedmanDunn',correction:'bonferroni'},
  {name:'sidak-ref',additional:true,reference:1,postHoc:'anovaPooled',correction:'sidak'},
  {name:'by-ref',additional:true,reference:1,postHoc:'anovaPooled',correction:'by'},
  {name:'by-all',additional:true,scope:'all',postHoc:'anovaPooled',correction:'by'},
  {name:'bonf-all',additional:true,scope:'all',postHoc:'anovaPooled',correction:'bonferroni'},
  {name:'holm-all',additional:true,scope:'all',postHoc:'anovaPooled',correction:'holm-sidak'},
  {name:'repeat-tukey-dunnett',additional:true,repeat:'tukey',scope:'reference',reference:1,postHoc:'dunnettTest',correction:'none'},
  {name:'repeat-sidak-tukey',additional:true,repeat:'sidak',scope:'all',postHoc:'tukey',correction:'none',retainedCorrection:'sidak',restore:true},
  {name:'repeat-bonf-holm',additional:true,repeat:'bonferroni',reference:2,postHoc:'anovaPooled',correction:'holm-sidak'},
  {name:'repeat-dunnett-tukey',additional:true,repeat:'dunnett-ref',scope:'all',postHoc:'tukey',correction:'none'},
  {name:'repeat-friedman-ref',additional:true,repeat:'friedman-ref',source:'friedman-test-none',reference:2,postHoc:'friedmanDunn',correction:'bonferroni'},
  {name:'ordinary-source',sourceEdit:true,postHoc:'dunnettTest',correction:'none'},
  {name:'friedman-source',sourceEdit:true,source:'friedman-test-none',postHoc:'friedmanDunn',correction:'bonferroni'},
  {name:'rm-source',sourceEdit:true,source:'repeated-measures-anova-glm',postHoc:'pairedDunnett',correction:'none'},
  {name:'brown-source',sourceEdit:true,source:'brown-forsythe-anova-none',postHoc:'dunnettT3Reference',correction:'none'},
  {name:'ordinary-source-ref',sourceEdit:true,reference:1,postHoc:'dunnettTest',correction:'none',restore:true},
  {name:'friedman-source-ref',sourceEdit:true,source:'friedman-test-none',reference:1,postHoc:'friedmanDunn',correction:'bonferroni'},
  {name:'rm-source-ref',sourceEdit:true,source:'repeated-measures-anova-glm',reference:1,postHoc:'pairedDunnett',correction:'none'},
  {name:'brown-source-ref',sourceEdit:true,source:'brown-forsythe-anova-none',reference:1,postHoc:'dunnettT3Reference',correction:'none'},
  {name:'dependent source brackets',sourceEdit:true,dependent:true,oracle:'ordinary-source',postHoc:'dunnettTest',correction:'none'},
  {name:'source-tukey',sourceEdit:true,sourceProcedure:true,scope:'all',postHoc:'tukey',correction:'none'},
  {name:'source-sidak-all',sourceEdit:true,sourceProcedure:true,scope:'all',postHoc:'anovaPooled',correction:'sidak'},
  {name:'source-bonf-ref',sourceEdit:true,sourceProcedure:true,reference:1,postHoc:'anovaPooled',correction:'bonferroni'},
  {name:'source-holm-ref',sourceEdit:true,sourceProcedure:true,reference:1,postHoc:'anovaPooled',correction:'holm-sidak'},
  {name:'source-bh-ref',sourceEdit:true,sourceProcedure:true,reference:1,postHoc:'anovaPooled',correction:'bh'},
  {name:'source-bh-all',sourceEdit:true,sourceProcedure:true,scope:'all',postHoc:'anovaPooled',correction:'bh',restore:true},
  {name:'source-by-ref',sourceEdit:true,sourceProcedure:true,reference:1,postHoc:'anovaPooled',correction:'by'},
  {name:'source-none-all',sourceEdit:true,sourceProcedure:true,scope:'all',postHoc:'anovaPooled',correction:'none'},
  {name:'source-friedman-all',sourceEdit:true,sourceProcedure:true,source:'friedman-test-none',scope:'all',postHoc:'friedmanDunn',correction:'bonferroni'},
  {name:'source-sidak-ref',sourceEdit:true,sourceProcedure:true,reference:1,postHoc:'anovaPooled',correction:'sidak'},
  {name:'unsupported source selection',sourceEdit:true,sourceColumn:3,reference:1,postHoc:'dunnettTest',correction:'none',drop:true,blocked:true},
  {name:'subset-ordinary',selected:[0,1,3],postHoc:'dunnettTest',correction:'none',restore:true},
  {name:'subset-ordinary-ref',selected:[1,2,3],reference:1,postHoc:'dunnettTest',correction:'none'},
  {name:'subset-ordinary-all',selected:[0,2,3],scope:'all',postHoc:'tukey',correction:'none'},
  {name:'subset-friedman',selected:[0,1,3],source:'friedman-test-none',postHoc:'friedmanDunn',correction:'bonferroni'},
  {name:'subset-friedman-ref',selected:[1,2,3],source:'friedman-test-none',reference:1,postHoc:'friedmanDunn',correction:'bonferroni'},
  {name:'subset-friedman-all',selected:[0,2,3],source:'friedman-test-none',scope:'all',postHoc:'friedmanDunn',correction:'bonferroni'},
  {name:'subset-rm',selected:[1,2,3],source:'repeated-measures-anova-glm',reference:1,postHoc:'pairedDunnett',correction:'none'},
  {name:'subset-brown',selected:[1,2,3],source:'brown-forsythe-anova-none',reference:1,postHoc:'dunnettT3Reference',correction:'none'},
  {name:'subset-restore-ordinary',subsetRepeat:'subset-ordinary',selected:[0,1,2,3],postHoc:'dunnettTest',correction:'none',restore:true},
  {name:'subset-swap-ordinary',subsetRepeat:'subset-ordinary',selected:[0,2,3],postHoc:'dunnettTest',correction:'none'},
  {name:'subset-repeat-ref',subsetRepeat:'subset-ordinary-ref',selected:[1,2,3],reference:2,postHoc:'dunnettTest',correction:'none'},
  {name:'subset-repeat-tukey',subsetRepeat:'subset-ordinary-ref',selected:[1,2,3],scope:'all',postHoc:'tukey',correction:'none'},
  {name:'subset-restore-tukey',subsetRepeat:'subset-ordinary-all',selected:[0,1,2,3],scope:'all',postHoc:'tukey',correction:'none'},
  {name:'subset-restore-friedman',subsetRepeat:'subset-friedman',selected:[0,1,2,3],postHoc:'friedmanDunn',correction:'bonferroni'},
  {name:'subset-swap-friedman',subsetRepeat:'subset-friedman',selected:[0,2,3],postHoc:'friedmanDunn',correction:'bonferroni'},
  {name:'subset-repeat-friedman-all',subsetRepeat:'subset-friedman-ref',selected:[1,2,3],scope:'all',postHoc:'friedmanDunn',correction:'bonferroni'},
  {name:'subset-restore-rm',subsetRepeat:'subset-rm',selected:[0,1,2,3],reference:1,postHoc:'pairedDunnett',correction:'none'},
  {name:'subset-restore-brown',subsetRepeat:'subset-brown',selected:[0,1,2,3],reference:1,postHoc:'dunnettT3Reference',correction:'none'},
  {name:'partial-source-ordinary',partialSource:true,subsetRepeat:'subset-ordinary',selected:[0,1,3],sourceEdit:true,postHoc:'dunnettTest',correction:'none'},
  {name:'partial-source-friedman',partialSource:true,subsetRepeat:'subset-friedman',selected:[0,1,3],sourceEdit:true,postHoc:'friedmanDunn',correction:'bonferroni'},
  {name:'partial-source-rm',partialSource:true,subsetRepeat:'subset-rm',selected:[1,2,3],sourceEdit:true,sourceColumn:1,postHoc:'pairedDunnett',correction:'none'},
  {name:'partial-source-brown',partialSource:true,subsetRepeat:'subset-brown',selected:[1,2,3],sourceEdit:true,sourceColumn:1,postHoc:'dunnettT3Reference',correction:'none'},
  {name:'source-subset-ordinary',partialSource:true,combinedSelection:true,selected:[0,1,3],sourceEdit:true,postHoc:'dunnettTest',correction:'none',restore:true},
  {name:'source-subset-friedman',partialSource:true,combinedSelection:true,selected:[0,1,3],source:'friedman-test-none',sourceEdit:true,postHoc:'friedmanDunn',correction:'bonferroni'},
  {name:'source-subset-rm',partialSource:true,combinedSelection:true,selected:[1,2,3],source:'repeated-measures-anova-glm',reference:1,sourceEdit:true,sourceColumn:1,postHoc:'pairedDunnett',correction:'none'},
  {name:'source-subset-brown',partialSource:true,combinedSelection:true,selected:[1,2,3],source:'brown-forsythe-anova-none',reference:1,sourceEdit:true,sourceColumn:1,postHoc:'dunnettT3Reference',correction:'none'},
  {name:'source-swap-ordinary',partialSource:true,combinedSelection:true,subsetRepeat:'subset-ordinary',selected:[0,2,3],sourceEdit:true,postHoc:'dunnettTest',correction:'none'},
  {name:'source-swap-friedman',partialSource:true,combinedSelection:true,subsetRepeat:'subset-friedman',selected:[0,2,3],sourceEdit:true,postHoc:'friedmanDunn',correction:'bonferroni'},
  {name:'unsupported newly selected source',partialSource:true,combinedSelection:true,subsetRepeat:'subset-ordinary',selected:[0,2,3],sourceEdit:true,sourceColumn:2,postHoc:'dunnettTest',correction:'none',blocked:true},
  {name:'unsupported selection',reference:1,postHoc:'dunnettTest',correction:'none',drop:true,blocked:true}
];
const read=(zip,name)=>zip.file(name).async('string').then(JSON.parse);
const uid=x=>typeof x==='string'?x:x.uid;
async function load(page,file){
  await page.locator('#welcomeGraphFileInput').setInputFiles(file);
  await page.waitForFunction(()=>Main.session.workspaceState.sourceDocuments.length>0&&Main.session.workspaceState.prismImportOperation?.active!==true);
  await waitForDocumentOpenComplete(page);
  await waitForComponentOwnerReady(page,'box',{requireIdle:true,requireMountedRoot:true,requirePublished:true});
}
const inspect=page=>page.evaluate(()=>{
  const t=Main.session.getActiveTab(),c=t.payload.config,s=c.stats,h=Shared.hot.getOwnedTable(t);
  const data=Shared.hot.trimTrailingEmptyCols(h.getData()).slice();
  while(data.length>1&&data.at(-1).every(v=>v==null||v===''))data.pop();
  return {id:c.prismImportedAnalysisId,edit:c.prismAnalysisEdit||null,selected:s.selectedColumns,
    mode:s.mode,reference:s.referenceIndex,postHoc:s.postHoc,correction:s.correction,
    pairs:s.annotationModel?.pairs||[],overall:s.annotationModel?.overall?.p??null,
    significance:c.showSignificanceBars,capacity:[h.countRows(),h.countCols()],data};
});

const preflight=page=>page.evaluate(async()=>{
  const t=Main.session.getActiveTab(),d=Main.session.workspaceState.sourceDocuments.find(x=>x.sourceId===t.prismBinding.sourceId);
  const r=await Main.prismDocuments.preflightSaveToPrism(Main.tabs.getSessionActionsContext(),{
    initiatingTabId:t.id,sourceId:d.sourceId,sourceGeneration:d.sourceGeneration});
  const candidate=r.prepared?.preflight?.candidateBytes;
  return {status:r.status,result:r.result,hash:r.prepared?.preflight?.candidateHash,
    base64:candidate?btoa(Array.from(candidate,c=>String.fromCharCode(c)).join('')):null};
});
const pairKey=(a,b)=>[a,b].sort((x,y)=>x-y).join(':');
function nativePairs(result){
  const models=Object.values(result.content).filter(m=>m?.multipleComparisons?.tests);
  expect(models).toHaveLength(1);
  const family=models[0].multipleComparisons;
  const pairs={};
  for(const a of Object.values(family.tests))for(const b of Object.values(a.value)){
    const value=b.value;
    // FDR reports native q-values, statistical corrections adjusted p-values,
    // and uncorrected reports the individual p-value.
    const metric=value.qValue??value.pValueAdjusted??value.pValueIndividual;
    expect(Number.isFinite(metric?.value)).toBe(true);
    pairs[pairKey(a.id.col.idx,b.id.col.idx)]=metric.value;
  }
  expect(Object.keys(pairs)).toHaveLength(family.comparisonCount);
  return pairs;
}
function assertPairs(actual,expected){
  const pairs=Object.fromEntries(actual.map(p=>[pairKey(p.ai,p.bi),p.adjP??p.pAdj??p.adjustedP??p.p_adjusted]));
  expect(Object.keys(pairs).sort()).toEqual(Object.keys(expected).sort());
  for(const [key,p] of Object.entries(expected)){
    expect(Number.isFinite(pairs[key])).toBe(true);
    // Native extreme tails may have roundoff; retain absolute precision of
    // the existing independently qualified native numerical profiles.
    expect(Math.abs(pairs[key]-p),key+' expected '+p+' actual '+pairs[key]).toBeLessThan(6e-10);
  }
}
test.describe('editable native one-way private comparison transaction',()=>{
  test.describe.configure({mode:'parallel'});
  for(const item of cases)test(item.name,async({page},testInfo)=>{
    const atlasKey=item.dependent?'GRAPHITIX_PRISM_ANOVA_ANNOTATED_ROOT':'GRAPHITIX_PRISM_ANOVA_FIXTURE_ROOT';
    const atlas=process.env[atlasKey];
    const refsKey=item.partialSource?'GRAPHITIX_PRISM_ANOVA_PARTIAL_SOURCE_ROOT'
      :item.subsetRepeat?'GRAPHITIX_PRISM_ANOVA_SUBSET_REPEAT_REFERENCE_ROOT'
      :item.selected?'GRAPHITIX_PRISM_ANOVA_SUBSET_ROOT'
      :item.sourceProcedure?'GRAPHITIX_PRISM_ANOVA_SOURCE_PROCEDURE_ROOT'
      :item.sourceEdit?'GRAPHITIX_PRISM_ANOVA_SOURCE_REFERENCE_ROOT'
      :item.additional?'GRAPHITIX_PRISM_ANOVA_ADDITIONAL_REFERENCE_ROOT'
      :item.expansion?'GRAPHITIX_PRISM_ANOVA_EXPANSION_REFERENCE_ROOT':'GRAPHITIX_PRISM_ANOVA_REFERENCE_ROOT';
    const refs=process.env[refsKey];
    test.skip(externalFixtureUnavailable(atlasKey,atlas)||externalFixtureUnavailable(refsKey,refs),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Requires native ANOVA and independent forced references');
    test.setTimeout(120000);
    const repeatRoot=process.env.GRAPHITIX_PRISM_ANOVA_REPEAT_ROOT;
    test.skip(!!item.repeat&&externalFixtureUnavailable('GRAPHITIX_PRISM_ANOVA_REPEAT_ROOT',repeatRoot),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Requires previously native-certified source');
    const subsetRepeatRoot=process.env.GRAPHITIX_PRISM_ANOVA_SUBSET_REPEAT_ROOT;
    test.skip(!!item.subsetRepeat&&externalFixtureUnavailable('GRAPHITIX_PRISM_ANOVA_SUBSET_REPEAT_ROOT',subsetRepeatRoot),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Requires previously native-certified selected source');
    const file=item.subsetRepeat?path.join(subsetRepeatRoot,item.subsetRepeat+'-visited-reopen.prism')
      :item.repeat?path.join(repeatRoot,item.repeat+'-visited-reopen.prism')
      :path.join(atlas,'recipe-one-way-'+(item.source||'ordinary-anova-none'),'project.prism');
    const original=fs.readFileSync(file),native=await JSZip.loadAsync(original,{checkCRC32:true});
    const document=await read(native,'document.json'),aid=uid(document.sheets.analyses[0]),prefix='analyses/'+aid+'/';
    const old=await read(native,prefix+'sheet.json');
    const source=await read(native,'data/sheets/'+uid(old.inputSheets[0])+'/sheet.json');
    const graphId=uid(document.sheets.graphs[0]),csv='data/tables/'+source.table.uid+'/data.csv';
    const initialPairs=nativePairs(await read(native,prefix+'results.json'));
    await installLocalCdnOverrides(page);await page.setViewportSize({width:1600,height:1000});
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});await load(page,file);
    await expect.poll(async()=>(await inspect(page)).pairs.length).toBe(Object.keys(initialPairs).length);
    const initial=await inspect(page);expect(initial.id).toBe(aid);
    expect(initial.selected).toEqual(old.inputDataSets.map(ref=>ref.idx.charCodeAt(0)-65));
    const root=page.locator('#boxPage:not([hidden])');
    const expectedData=initial.data.map(row=>row.slice());
    if(item.sourceEdit){
      const column=item.sourceColumn??0;
      expectedData[1][column]=String(Number(expectedData[1][column])+15.375);
      await page.evaluate(({column,value})=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(1,column,value,'edit'),{column,value:expectedData[1][column]});
    }
    if(item.scope)await root.locator('#boxStatsScope').selectOption(item.scope);
    if(item.reference!=null){
      const label=item.reference===1?'Drug A':'Drug B';
      await root.locator('select').filter({has:page.locator('option[value="'+item.reference+'"]',{hasText:label})}).selectOption(String(item.reference));
    }
    await root.locator('#boxStatsPostHoc').selectOption(item.postHoc);
    if(item.postHoc==='anovaPooled')await root.locator('#boxStatsCorrection').selectOption(item.correction);
    if(item.selected){
      // Add before dropping to keep the ordinary ANOVA family valid during
      // the edit, even when exchanging one of three currently selected groups.
      for(const i of item.selected.filter(i=>!initial.selected.includes(i))){
        await root.locator('input[data-source-column-index="'+i+'"]').check();
      }
      for(const i of initial.selected.filter(i=>!item.selected.includes(i))){
        await root.locator('input[data-source-column-index="'+i+'"]').uncheck();
      }
    }
    if(item.drop){
      await root.locator('input[data-source-column-index="3"]').uncheck();
      if(!item.sourceEdit) await root.locator('input[data-source-column-index="2"]').uncheck();
    }
    if(item.blocked){expect((await preflight(page)).status).toBe('blocked');return;}
    const oracle=await JSZip.loadAsync(fs.readFileSync(path.join(refs,(item.oracle||(item.dependent?'dunnett-ref':item.name))+'-forced-reopen.prism')));
    const expectedPairs=nativePairs(await read(oracle,prefix+'results.json'));
    await root.locator('#boxComputeStats').click();
    await expect.poll(async()=>(await inspect(page)).pairs.length).toBe(Object.keys(expectedPairs).length);
    const edited=await inspect(page);
    expect(edited).toMatchObject({id:aid,edit:item.sourceEdit&&!item.sourceProcedure&&!item.combinedSelection&&item.reference==null?null:{schemaVersion:1,analysisId:aid},selected:item.selected||[0,1,2,3],
      mode:item.scope||'reference',postHoc:item.postHoc,correction:item.retainedCorrection??item.correction,significance:initial.significance,data:expectedData});
    if(item.reference!=null)expect(edited.reference).toBe(item.reference);
    assertPairs(edited.pairs,expectedPairs);
    const checked=await preflight(page);
    if(item.dependent){
      expect(checked.status).toBe('blocked');
      expect(checked.result.changes.some(c=>c.guidance?.includes('native graph comparison'))).toBe(true);
      expect(fs.readFileSync(file)).toEqual(original);return;
    }
    expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
    const candidate=Buffer.from(checked.base64,'base64'),zip=await JSZip.loadAsync(candidate,{checkCRC32:true});
    expect(await read(zip,prefix+'parameters.json')).toEqual(await read(oracle,prefix+'parameters.json'));
    const oracleSheet=await read(oracle,prefix+'sheet.json');
    expect(await read(zip,prefix+'sheet.json')).toEqual(item.selected?{...old,isAllDataAnalyzed:item.selected.length===4,
      inputDataSets:oracleSheet.inputDataSets}:old);
    expect(await read(zip,'document.json')).toEqual(document);
    expect(zip.file(prefix+'results.json')).toBeNull();expect(zip.file(prefix+'parameters.dt')).toBeNull();
    expect(await zip.file(csv).async('nodebuffer')).toEqual(await (item.sourceEdit?oracle:native).file(csv).async('nodebuffer'));
    expect(await zip.file('graphs/'+graphId+'/data.bin').async('nodebuffer')).toEqual(await native.file('graphs/'+graphId+'/data.bin').async('nodebuffer'));
    if(item.restore){
      const archive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'one-way-transition'});
      await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'box'});
      await waitForDocumentOpenComplete(page);
      await waitForComponentOwnerReady(page,'box',{requireIdle:true,requireMountedRoot:true,requirePublished:true});
      expect(await inspect(page)).toEqual(edited);
      const repeated=await preflight(page);expect(repeated.status,JSON.stringify(repeated.result)).toBe('ready');
      expect(repeated.hash).toBe(checked.hash);
      await installPrismCopyProbe(page,'oneWayCopy',original.toString('base64'),path.basename(file));
      await root.getByRole('tab',{name:'General',exact:true}).click();
      await root.getByRole('button',{name:'Save changes',exact:true}).click();
      expect(await exportPrismCopy(page,'oneWayCopy')).toEqual(candidate);
    }
    fs.writeFileSync(testInfo.outputPath(item.name+'.prism'),candidate);
    expect(fs.readFileSync(file)).toEqual(original);
    await page.reload({waitUntil:'domcontentloaded'});
    await load(page,{name:item.name+'.prism',mimeType:'application/octet-stream',buffer:candidate});
    await expect.poll(async()=>(await inspect(page)).pairs.length).toBe(Object.keys(expectedPairs).length);
    const restored=await inspect(page);assertPairs(restored.pairs,expectedPairs);
    expect(restored).toMatchObject({id:aid,edit:null,selected:item.selected||[0,1,2,3],mode:edited.mode,
      postHoc:item.postHoc,correction:item.correction,significance:initial.significance,data:expectedData});
    if(item.reference!=null)expect(restored.reference).toBe(item.reference);
  });
});

test.describe('repeat fully invalidated native one-way source transaction',()=>{
  test.describe.configure({mode:'parallel'});
  for(const method of ['ordinary','friedman','rm','brown'])test('partial-source-'+method+'-repeat',async({page},testInfo)=>{
    const folder=process.env.GRAPHITIX_PRISM_ANOVA_REPEAT_SOURCE_ROOT;
    test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_ANOVA_REPEAT_SOURCE_ROOT',folder),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Requires qualified repeat native one-way witnesses');
    test.setTimeout(120000);
    const name='partial-source-'+method+'-repeat';
    const witness=JSON.parse(fs.readFileSync(path.join(folder,'qualification-inputs.json'),'utf8'))[name];
    expect(witness.cache_state).toBe('complete-absent');
    const file=witness.source,original=fs.readFileSync(file);
    const open=bytes=>JSZip.loadAsync(bytes,{checkCRC32:true});
    const native=await open(original);
    const automatic=await open(fs.readFileSync(path.join(folder,name+'-auto.prism')));
    const reference=await open(fs.readFileSync(path.join(folder,name+'-forced-reopen.prism')));
    const document=await read(native,'document.json'),aid=uid(document.sheets.analyses[0]),prefix='analyses/'+aid+'/';
    const sheet=await read(native,prefix+'sheet.json');
    const table=(await read(native,'data/sheets/'+uid(sheet.inputSheets[0])+'/sheet.json')).table;
    const csv='data/tables/'+table.uid+'/data.csv';
    expect(native.file(prefix+'results.json')).toBeNull();
    expect(native.file(prefix+'parameters.dt')).toBeNull();
    const expectedPairs=nativePairs(await read(reference,prefix+'results.json'));
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1600,height:1000});
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    await load(page,file);
    const initial=await inspect(page);
    const selected=sheet.inputDataSets.map(ref=>ref.idx.charCodeAt(0)-65);
    expect(initial).toMatchObject({id:aid,edit:null,selected,mode:'reference'});
    const expectedData=initial.data.map(row=>row.slice());
    for(const [row,column,old,value] of witness.source_edits){
      expect(selected).toContain(column);
      expect(Number(expectedData[row+1][column])).toBe(Number(old));
      expectedData[row+1][column]=String(value);
      await page.evaluate(({row,column,value})=>{
        Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(row+1,column,value,'edit');
      },{row,column,value:String(value)});
    }
    const root=page.locator('#boxPage:not([hidden])');
    await root.locator('#boxComputeStats').click();
    await expect.poll(async()=>(await inspect(page)).pairs.length).toBe(Object.keys(expectedPairs).length);
    const edited=await inspect(page);
    const controls={
      id:aid,edit:null,selected,mode:initial.mode,reference:initial.reference,postHoc:initial.postHoc,
      correction:initial.correction,significance:initial.significance
    };
    expect(edited).toMatchObject({...controls,data:expectedData});
    assertPairs(edited.pairs,expectedPairs);
    const checked=await preflight(page);
    expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
    const candidate=Buffer.from(checked.base64,'base64'),zip=await open(candidate);
    const members=archive=>Object.keys(archive.files).filter(n=>!archive.files[n].dir).sort();
    expect(members(zip)).toEqual(members(native));
    for(const member of members(native)){
      const expected=member===csv?automatic:native;
      expect((await zip.file(member).async('nodebuffer')).equals(await expected.file(member).async('nodebuffer')),member).toBe(true);
    }
    await installPrismCopyProbe(page,'oneWayRepeatCopy',original.toString('base64'),path.basename(file));
    await root.getByRole('tab',{name:'General',exact:true}).click();
    await root.getByRole('button',{name:'Save changes',exact:true}).click();
    expect(await exportPrismCopy(page,'oneWayRepeatCopy')).toEqual(candidate);
    fs.writeFileSync(testInfo.outputPath(name+'.prism'),candidate);
    expect(fs.readFileSync(file).equals(original)).toBe(true);
    await page.reload({waitUntil:'domcontentloaded'});
    await load(page,{name:name+'.prism',mimeType:'application/octet-stream',buffer:candidate});
    await expect.poll(async()=>(await inspect(page)).pairs.length).toBe(Object.keys(expectedPairs).length);
    const restored=await inspect(page);
    expect(restored).toMatchObject(controls);
    expect(restored.data.map(row=>row.map(String))).toEqual(expectedData.map(row=>row.map(String)));
    assertPairs(restored.pairs,expectedPairs);
  });
});
