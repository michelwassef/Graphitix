'use strict';
const fs=require('node:fs');
const path=require('node:path');
const JSZip=require('jszip');
const {test,expect}=require('@playwright/test');
const {privateWitnessUnavailable,externalFixtureUnavailable}=require('../helpers/privateWitness');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {waitForDocumentOpenComplete}=require('../helpers/workspaceDriver');
const {waitForComponentOwnerReady}=require('../helpers/contractWaits');
const {buildWorkspaceArchive,openWorkspaceArchiveBuffer}=require('../helpers/archiveDriver');
const {installPrismCopyProbe,exportPrismCopy}=require('../helpers/prismCopyDriver');

const studentKey='GRAPHITIX_PRISM_TWO_SAMPLE_FIXTURE';
const sourceKeys=Object.freeze({mw:'GRAPHITIX_PRISM_TWO_SAMPLE_MW_FIXTURE',welch:'GRAPHITIX_PRISM_TWO_SAMPLE_WELCH_FIXTURE',paired:'GRAPHITIX_PRISM_TWO_SAMPLE_PAIRED_FIXTURE'});
const cases=[
  {name:'second',inputs:[0,2],direction:[2,0],test:'parametric',p:0.005188055993281923},
  {name:'first',inputs:[2,1],direction:[1,2],test:'parametric',p:0.025590190621375766},
  {name:'reverse',inputs:[1,0],direction:[0,1],test:'parametric',p:0.660079739001615},
  {name:'method',inputs:[0,1],direction:[1,0],test:'nonparametric',p:0.5476190476190477},
  {name:'combined',inputs:[0,2],direction:[2,0],test:'nonparametric',p:0.015873015873015872},
  {name:'welch',inputs:[0,2],direction:[2,0],test:'parametric',variant:'welch',design:'WELCH_T_TEST',p:0.01232000814907706},
  {name:'paired',inputs:[0,2],direction:[2,0],test:'parametric',paired:true,design:'PAIRED_T_TEST',p:0.006064482254503021},
  {name:'mw-input',source:'mw',inputs:[0,2],direction:[2,0],test:'nonparametric',p:0.015873015873015872},
  {name:'mw-reverse',source:'mw',inputs:[1,0],direction:[0,1],test:'nonparametric',p:0.5476190476190477},
  {name:'welch-input',source:'welch',inputs:[0,1],direction:[1,0],test:'parametric',variant:'welch',design:'WELCH_T_TEST',p:0.6658034155124152},
  {name:'welch-reverse',source:'welch',inputs:[2,0],direction:[0,2],test:'parametric',variant:'welch',design:'WELCH_T_TEST',p:0.01232000814907706},
  {name:'paired-input',source:'paired',inputs:[0,1],direction:[1,0],test:'parametric',paired:true,design:'PAIRED_T_TEST',p:0.6162925248278577},
  {name:'paired-reverse',source:'paired',inputs:[2,0],direction:[0,2],test:'parametric',paired:true,design:'PAIRED_T_TEST',p:0.006064482254503021},
  {name:'welch-student',source:'welch',inputs:[0,1],direction:[1,0],test:'parametric',variant:'classic',design:'UNPAIRED_T_TEST',p:0.660079739001615},
  {name:'paired-welch',source:'paired',inputs:[0,2],direction:[2,0],test:'parametric',variant:'welch',design:'WELCH_T_TEST',p:0.01232000814907706},
  {name:'student-source',inputs:[0,1],direction:[1,0],test:'parametric',sourceEdit:true,p:0.8367620066690844},
  {name:'student-source-input',inputs:[0,2],direction:[2,0],test:'parametric',sourceEdit:true,combinedSource:true,p:0.006966939447605694},
  {name:'welch-source',source:'welch',inputs:[0,2],direction:[2,0],test:'parametric',variant:'welch',design:'WELCH_T_TEST',sourceEdit:true,p:0.015547785305719663},
  {name:'paired-source',source:'paired',inputs:[0,2],direction:[2,0],test:'parametric',paired:true,design:'PAIRED_T_TEST',sourceEdit:true,p:0.01757461747061058},
  {name:'mw-source-discriminating',source:'mw',inputs:[0,1],direction:[1,0],test:'nonparametric',sourceEdit:true,increment:10,p:1},
  {name:'welch-source-input',source:'welch',inputs:[0,1],direction:[1,0],test:'parametric',variant:'welch',design:'WELCH_T_TEST',sourceEdit:true,combinedSource:true,p:0.839376816950691},
  {name:'paired-source-input',source:'paired',inputs:[0,1],direction:[1,0],test:'parametric',paired:true,design:'PAIRED_T_TEST',sourceEdit:true,combinedSource:true,p:0.845734170426358},
  {name:'student-source-welch',inputs:[0,2],direction:[2,0],test:'parametric',variant:'welch',design:'WELCH_T_TEST',sourceEdit:true,combinedSource:true,restore:true,p:0.015547785305719663},
  {name:'student-source-paired',inputs:[0,2],direction:[2,0],test:'parametric',paired:true,design:'PAIRED_T_TEST',sourceEdit:true,combinedSource:true,p:0.01757461747061058},
  {name:'welch-source-student',source:'welch',inputs:[0,1],direction:[1,0],test:'parametric',variant:'classic',design:'UNPAIRED_T_TEST',sourceEdit:true,combinedSource:true,p:0.8367620066690844},
  {name:'paired-source-welch',source:'paired',inputs:[0,2],direction:[2,0],test:'parametric',variant:'welch',design:'WELCH_T_TEST',sourceEdit:true,combinedSource:true,p:0.015547785305719663},
  {name:'unsupported source and method',inputs:[0,2],direction:[2,0],test:'nonparametric',sourceEdit:true,combinedSource:true,blocked:'combined'},
  {name:'unsupported source outside next selection',inputs:[1,2],direction:[2,1],test:'parametric',sourceEdit:true,combinedSource:true,blocked:'combined'},
  {name:'unsupported new-only source',inputs:[0,2],direction:[2,0],test:'parametric',sourceEdit:true,sourceEditColumn:2,combinedSource:true,blocked:'combined'},
  {name:'unsupported paired method',inputs:[0,1],direction:[1,0],test:'nonparametric',blocked:true}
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
  const t=Main.session.getActiveTab(),c=t.payload.config,s=c.stats,hot=Shared.hot.getOwnedTable(t);
  // Archive storage trims unused cells; independently assert actual editor
  // capacity and every populated cell rather than its spare matrix storage.
  const data=Shared.hot.trimTrailingEmptyCols(hot.getData()).slice();
  while(data.length>1&&data.at(-1).every(value=>value==null||value==='')) data.pop();
  return {capacity:[hot.countRows(),hot.countCols()],id:c.prismImportedAnalysisId,edit:c.prismAnalysisEdit||null,test:s.test,
    selected:s.selectedColumns,contrast:s.contrastColumns,p:s.annotationModel?.pairs?.[0]?.p??null,
    significance:c.showSignificanceBars,data};
});
const preflight=page=>page.evaluate(async()=>{
  const t=Main.session.getActiveTab(),d=Main.session.workspaceState.sourceDocuments.find(x=>x.sourceId===t.prismBinding.sourceId);
  const r=await Main.prismDocuments.preflightSaveToPrism(Main.tabs.getSessionActionsContext(),{
    initiatingTabId:t.id,sourceId:d.sourceId,sourceGeneration:d.sourceGeneration
  });
  const candidate=r.prepared?.preflight?.candidateBytes;
  return {status:r.status,result:r.result,hash:r.prepared?.preflight?.candidateHash,
    base64:candidate?btoa(Array.from(candidate,c=>String.fromCharCode(c)).join('')):null};
});

test.describe('editable native two-sample analysis transaction',()=>{
  test.describe.configure({mode:'parallel'});
  for(const item of cases) test(item.name,async({page},testInfo)=>{
    const key=item.source?sourceKeys[item.source]:studentKey;
    test.skip(privateWitnessUnavailable(key),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires native two-sample analysis witness');
    test.setTimeout(120000);
    const file=process.env[key],original=fs.readFileSync(file);
    const native=await JSZip.loadAsync(original,{checkCRC32:true});
    const document=await read(native,'document.json'),aid=uid(document.sheets.analyses[0]),prefix='analyses/'+aid+'/';
    const old=await read(native,prefix+'sheet.json');
    const source=await read(native,'data/sheets/'+uid(old.inputSheets[0])+'/sheet.json');
    const ids=source.table.dataSets,graphId=document.sheets.graphs[0],sourceCsv='data/tables/'+source.table.uid+'/data.csv';
    expect(ids).toHaveLength(3);
    const oldP=({mw:0.5476190476190477,welch:0.01232000814907706,paired:0.006064482254503021})[item.source]??0.660079739001615;
    const initialSelection=old.inputDataSets.map(ref=>ids.indexOf(uid(ref))).sort((a,b)=>a-b);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1600,height:1000});
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    await load(page,file);
    const initial=await inspect(page);
    expect(initial.id).toBe(aid);expect(initial.selected).toEqual(initialSelection);
    await expect.poll(async()=>(await inspect(page)).p).toBeCloseTo(oldP,9);
    const root=page.locator('#boxPage:not([hidden])');
    const expectedData=initial.data.map(row=>row.slice());
    if(item.sourceEdit){
      const column=item.sourceEditColumn??0;
      expectedData[1][column]=Number(expectedData[1][column])+(item.increment??0.75);
      await page.evaluate(({column,value})=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(1,column,value,'edit'),{column,value:expectedData[1][column]});
    }
    if(!item.sourceEdit||item.combinedSource){
    for(let i=0;i<ids.length;i++){
      const checkbox=root.locator('input[data-source-column-index="'+i+'"]');
      await checkbox.setChecked(item.inputs.includes(i));
    }
    await root.locator('#boxStatsFamily').selectOption(item.test);
    if(item.source==='paired'||item.paired) await root.locator('#boxStatsDesign').selectOption(item.paired?'paired':'unpaired');
    if(item.variant) await root.locator('#boxStatsTestChoice').selectOption(item.variant);
    await root.locator('#boxStatsContrastDirection').selectOption(JSON.stringify(item.direction));
    }
    if(item.blocked){
      if(item.blocked===true) await root.locator('#boxStatsDesign').selectOption('paired');
      expect((await preflight(page)).status).toBe('blocked');
      expect(fs.readFileSync(file)).toEqual(original);return;
    }
    await root.locator('#boxComputeStats').click();
    await expect.poll(async()=>(await inspect(page)).p).toBeCloseTo(item.p,9);
    const edited=await inspect(page);
    expect(edited).toMatchObject({id:aid,edit:item.sourceEdit&&!item.combinedSource?null:{schemaVersion:1,analysisId:aid},
      test:item.test,selected:item.inputs.slice().sort((a,b)=>a-b),contrast:item.direction,significance:initial.significance,data:expectedData});
    const checked=await preflight(page);
    expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
    const candidate=Buffer.from(checked.base64,'base64');
    const zip=await JSZip.loadAsync(candidate,{checkCRC32:true});
    const a=await read(zip,prefix+'sheet.json'),p=await read(zip,prefix+'parameters.json');
    expect(a.uid).toBe(aid);expect(a.inputDataSets.map(uid)).toEqual(item.inputs.map(i=>ids[i]));
    const mw=item.test==='nonparametric';
    expect(p.content.experimentalDesign).toBe(item.design||(mw?'MANN_WHITNEY_TEST':'UNPAIRED_T_TEST'));
    if(item.design){
      const titlePrefix=item.paired?'Paired t test of ':item.design==='WELCH_T_TEST'?"Welch's t test of ":'Unpaired t test of ';
      expect(a.title).toBe(titlePrefix+source.title);
      for(const ref of a.resultSheets){
        const v=await read(zip,prefix+'result_sheets/'+uid(ref)+'.json');
        expect((await read(zip,'data/sheets/'+v.dataSheet+'/sheet.json')).title).toBe(a.title+':'+v.name);
      }
    }
    expect(zip.file(prefix+'results.json')).toBeNull();expect(zip.file(prefix+'parameters.dt')).toBeNull();
    if(item.sourceEdit){
      if(!item.combinedSource) expect(a).toEqual(old);
      const priorParameters=await read(native,prefix+'parameters.json');
      expect(p).toEqual({...priorParameters,content:{...priorParameters.content,experimentalDesign:p.content.experimentalDesign}});
      const before=(await native.file(sourceCsv).async('string')).split(/\r?\n/);
      const after=(await zip.file(sourceCsv).async('string')).split(/\r?\n/);
      expect(Number(after[0].split(',')[0].replace(/^\uFEFF/,''))).toBeCloseTo(expectedData[1][0],12);
      expect(after[0].split(',').slice(1)).toEqual(before[0].split(',').slice(1));
      expect(after.slice(1)).toEqual(before.slice(1));
    }else expect(await zip.file(sourceCsv).async('nodebuffer')).toEqual(await native.file(sourceCsv).async('nodebuffer'));
    expect(await zip.file('graphs/'+graphId+'/data.bin').async('nodebuffer')).toEqual(await native.file('graphs/'+graphId+'/data.bin').async('nodebuffer'));
    const nextDocument=await read(zip,'document.json');
    expect(a.resultSheets).toHaveLength(mw?1:2);
    expect(nextDocument.sheets.graphs).toHaveLength(mw?1:2);
    if(item.name==='combined'||item.name==='student-source-input'||item.restore){
      const archive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'two-sample-transition'});
      await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'box'});
      await waitForDocumentOpenComplete(page);
      await waitForComponentOwnerReady(page,'box',{requireIdle:true,requireMountedRoot:true,requirePublished:true});
      expect(await inspect(page)).toEqual(edited);
      const repeated=await preflight(page);
      expect(repeated.status,JSON.stringify(repeated.result)).toBe('ready');
      expect(repeated.hash).toBe(checked.hash);
      await installPrismCopyProbe(page,'twoSampleCopy',original.toString('base64'),path.basename(file));
      await root.getByRole('tab',{name:'General',exact:true}).click();
      await root.getByRole('button',{name:'Save changes',exact:true}).click();
      expect(await exportPrismCopy(page,'twoSampleCopy')).toEqual(candidate);
    }
    fs.writeFileSync(testInfo.outputPath(item.name+'.prism'),candidate);
    expect(fs.readFileSync(file)).toEqual(original);
    await page.reload({waitUntil:'domcontentloaded'});
    await load(page,{name:item.name+'.prism',mimeType:'application/octet-stream',buffer:candidate});
    await expect.poll(async()=>(await inspect(page)).p).toBeCloseTo(item.p,9);
    const reimported=await inspect(page);
    if(item.sourceEdit) expect(reimported.data.map(row=>row.map(String))).toEqual(expectedData.map(row=>row.map(String)));
    else expect(reimported.data).toEqual(expectedData);
    expect(reimported).toMatchObject({id:aid,edit:null,test:item.test,
      selected:item.inputs.slice().sort((a,b)=>a-b),contrast:item.direction,significance:initial.significance});
  });
});

test.describe('repeat fully invalidated native two-sample source transaction',()=>{
  test.describe.configure({mode:'parallel'});
  for(const name of ['student-source','welch-source','paired-source','mw-source-discriminating']) test(name+'-repeat',async({page},testInfo)=>{
    const key='GRAPHITIX_PRISM_TWO_SAMPLE_REPEAT_REFERENCE_DIR';
    const folder=process.env[key];
    test.skip(externalFixtureUnavailable(key,folder),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Requires qualified repeat native two-sample witnesses');
    test.setTimeout(120000);
    const witness=JSON.parse(fs.readFileSync(path.join(folder,'qualification-inputs.json'),'utf8'))[name+'-repeat'];
    const file=witness.source,original=fs.readFileSync(file);
    const native=await JSZip.loadAsync(original,{checkCRC32:true});
    const reference=await JSZip.loadAsync(fs.readFileSync(path.join(folder,name+'-repeat-forced-reopen.prism')),{checkCRC32:true});
    const document=await read(native,'document.json'),aid=uid(document.sheets.analyses[0]),prefix='analyses/'+aid+'/';
    const sheet=await read(native,prefix+'sheet.json'),table=(await read(native,'data/sheets/'+uid(sheet.inputSheets[0])+'/sheet.json')).table;
    const csvName='data/tables/'+table.uid+'/data.csv';
    expect(native.file(prefix+'results.json')).toBeNull();
    expect(native.file(prefix+'parameters.dt')).toBeNull();
    const pvalues=function* (value){
      if(value&&typeof value==='object')for(const [k,v] of Object.entries(value)){
        if(k==='pValue'&&v&&typeof v==='object'&&typeof v.value==='number') yield v.value;
        else yield* pvalues(v);
      }
    };
    const expectedP=[...pvalues(await read(reference,prefix+'results.json'))][0];
    expect(Number.isFinite(expectedP)).toBe(true);
    await installLocalCdnOverrides(page);await page.setViewportSize({width:1600,height:1000});
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});await load(page,file);
    const initial=await inspect(page);expect(initial.id).toBe(aid);expect(initial.edit).toBeNull();
    const expectedData=initial.data.map(row=>row.slice());
    for(const [r,c,old,value] of witness.source_edits){
      expect(Number(expectedData[r+1][c])).toBe(Number(old));
      expectedData[r+1][c]=Number(value);
      await page.evaluate(({r,c,value})=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(r+1,c,value,'edit'),{r,c,value:Number(value)});
    }
    const root=page.locator('#boxPage:not([hidden])');
    await root.locator('#boxComputeStats').click();
    await expect.poll(async()=>(await inspect(page)).p).toBeCloseTo(expectedP,9);
    const edited=await inspect(page);
    expect(edited).toMatchObject({id:aid,edit:null,selected:initial.selected,contrast:initial.contrast,significance:initial.significance,data:expectedData});
    const checked=await preflight(page);
    expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
    const candidate=Buffer.from(checked.base64,'base64'),zip=await JSZip.loadAsync(candidate,{checkCRC32:true});
    const members=z=>Object.keys(z.files).filter(n=>!z.files[n].dir).sort();
    expect(members(zip)).toEqual(members(native));
    for(const n of members(zip).filter(n=>n!==csvName)){
      expect((await zip.file(n).async('nodebuffer')).equals(await native.file(n).async('nodebuffer')),n).toBe(true);
    }
    const rows=z=>z.file(csvName).async('string').then(s=>s.replace(/^\uFEFF/,'').trimEnd().split(/\r?\n/).map(row=>row.split(',')));
    const a=await rows(zip),b=await rows(reference),prior=await rows(native);
    const changed=new Set(witness.source_edits.map(([r,c])=>r+':'+c));
    expect(a.length).toBe(b.length);
    for(let r=0;r<a.length;r++)for(let c=0;c<a[r].length;c++){
      if(changed.has(r+':'+c))expect(Number(a[r][c])).toBe(Number(b[r][c]));
      else expect(a[r][c]).toBe(prior[r][c]);
    }
    await installPrismCopyProbe(page,'twoSampleRepeatCopy',original.toString('base64'),path.basename(file));
    await root.getByRole('tab',{name:'General',exact:true}).click();
    await root.getByRole('button',{name:'Save changes',exact:true}).click();
    expect(await exportPrismCopy(page,'twoSampleRepeatCopy')).toEqual(candidate);
    fs.writeFileSync(testInfo.outputPath(name+'-repeat.prism'),candidate);
    expect(fs.readFileSync(file).equals(original)).toBe(true);
    await page.reload({waitUntil:'domcontentloaded'});
    await load(page,{name:name+'-repeat.prism',mimeType:'application/octet-stream',buffer:candidate});
    await expect.poll(async()=>(await inspect(page)).p).toBeCloseTo(expectedP,9);
    const restored=await inspect(page);expect(restored.id).toBe(aid);expect(restored.edit).toBeNull();
    expect(restored.data.map(row=>row.map(String))).toEqual(expectedData.map(row=>row.map(String)));
  });
});

