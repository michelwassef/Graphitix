'use strict';
const fs=require('node:fs');
const {test,expect}=require('@playwright/test');
const {privateWitnessUnavailable,externalFixtureUnavailable}=require('../helpers/privateWitness');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {waitForComponentOwnerReady}=require('../helpers/contractWaits');
const {waitForDocumentOpenComplete}=require('../helpers/workspaceDriver');
const {buildWorkspaceArchive,openWorkspaceArchiveBuffer,openWorkspaceArchive}=require('../helpers/archiveDriver');
const {installPrismCopyProbe,exportPrismCopy}=require('../helpers/prismCopyDriver');

// Independently prepared native CSV interventions are the inputs; the
// actual production copy must originate in the ordinary editable grid.
for(const [method,fixtureEnvironment] of [
  ['spearman','GRAPHITIX_PRISM_CORRELATION_FIXTURE'],
  ['pearson','GRAPHITIX_PRISM_PEARSON_FIXTURE']
]){
  const cases=[
    ['first-column',false,95,false,1],['two-columns',false,95,false,2],
    ['first-column',true,90,false,1],['two-columns',true,99,false,2],
    ['95-repeat-source',false,95,true,1],['95-repeat-combined-99',true,99,true,1],
    ['95-repeat-confidence-90',true,90,true,0],['99-repeat-source',false,99,true,1],
    ['99-repeat-combined-90',true,90,true,1]
  ];
  for(const [label,combined,confidence,repeated,editCount] of cases){
    const testType=repeated?'repeat':combined?'combined':'source';
    test('native correlation '+testType+' transaction '+method+' '+label,async({page,browser,baseURL},testInfo)=>{
      const referenceEnvironment=repeated?'GRAPHITIX_PRISM_CORRELATION_REPEAT_REFERENCE_DIR':
        combined?'GRAPHITIX_PRISM_SOURCE_NEXT_WAVE_REFERENCE_DIR':'GRAPHITIX_PRISM_CORRELATION_SOURCE_REFERENCE_DIR';
      const refs=process.env[referenceEnvironment];
      test.skip(externalFixtureUnavailable(referenceEnvironment,refs)
        ||(!repeated&&privateWitnessUnavailable(fixtureEnvironment)),
        '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires native correlation source witnesses');
      test.setTimeout(300000);
      const started=Date.now();
      const mark=phase=>{if(process.env.GRAPHITIX_PRISM_CORRELATION_PHASE_LOG==='1') console.log('[correlation-phase]',method,label,testType,phase,Date.now()-started);};
      mark('start');
      const path=require('node:path'),JSZip=require('jszip');
      const repeatName=method+'-'+label;
      const witness=repeated?JSON.parse(fs.readFileSync(path.join(refs,'qualification-inputs.json'),'utf8'))[repeatName]:null;
      if(repeated) expect(witness,'Qualified repeat source metadata').toBeTruthy();
      const fixture=repeated?witness.source:process.env[fixtureEnvironment];
      const original=fs.readFileSync(fixture),zip=await JSZip.loadAsync(original,{checkCRC32:true});
      const read=async(z,n)=>JSON.parse(await z.file(n).async('string'));
      const document=await read(zip,'document.json'),aid=document.sheets.analyses[0];
      const table=(await read(zip,'data/sheets/'+document.sheets.data[0]+'/sheet.json')).table;
      const csvName='data/tables/'+table.uid+'/data.csv',resultName='analyses/'+aid+'/results.json';
      const nativeName=repeated?repeatName+'-forced-reopen.prism':
        combined?'correlation-'+method+'-'+label+'-'+confidence+'-forced-reopen.prism':method+'-'+label+'-forced.prism';
      const native=await JSZip.loadAsync(fs.readFileSync(path.join(refs,nativeName)),{checkCRC32:true});
      const parse=async z=>(await z.file(csvName).async('string')).replace(/^\uFEFF/,'').trimEnd().split(/\r?\n/).map(row=>row.split(','));
      const before=await parse(zip),after=await parse(native);
      expect(after).toHaveLength(before.length);
      // A 43k-row fixture must not allocate two Playwright assertion
      // records per row. Check every row with one aggregate assertion.
      const badRow=before.findIndex((row,r)=>row.length!==5||after[r].length!==5);
      expect(badRow,'Native CSV width mismatch at row '+badRow).toBe(-1);
      const edits=[];
      for(let r=0;r<before.length;r++){
        for(let c=0;c<5;c++) if(before[r][c]!==after[r][c]) edits.push([r,c,after[r][c]]);
      }
      expect(edits).toHaveLength(editCount);
      if(repeated){
        expect(edits).toEqual(witness.source_edits.map(([r,c,old,v])=>{
          expect(before[r][c]).toBe(old);return [r,c,v];
        }));
        expect(!!zip.file(resultName)).toBe(false);
        expect(!!zip.file('analyses/'+aid+'/parameters.dt')).toBe(witness.cache_state==='result-only');
      }
      mark('native-inputs-read');
      await installLocalCdnOverrides(page);await page.setViewportSize({width:1920,height:1080});
      await page.goto('/index.html');await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
      mark('file-selected');
      await page.waitForFunction(()=>Main.session.workspaceState.sourceDocuments.length>0,null,{timeout:120000});
      await waitForDocumentOpenComplete(page);
      const id=await page.evaluate(()=>Main.session.workspaceState.tabs.find(t=>t.type==='heatmap')?.id);
      expect(id).toBeTruthy();
      const ready=target=>waitForComponentOwnerReady(target,'heatmap',{expectedTabId:id,requireIdle:true,requirePublished:true,requireMountedRoot:true});
      await ready(page);
      mark('owner-ready');
      const proof=await page.evaluate(()=>{
        const t=Main.session.getActiveTab();
        const p=Components.heatmap.getPayload({tabId:t.id});
        return {hash:t.prismBinding.savebackProof?.verifiedPrimaryViewDefinitionHash,
          verified:Components.heatmap.verifySavedRawCorrelationViews(p,t.uiState?.table),
          method:p.config.method};
      });
      expect(proof.method).toBe(method);
      expect(proof.verified).toHaveLength(1);
      expect(proof.hash).toMatch(/^[a-f0-9]{64}$/);
      mark('initial-proof');
      for(const [r,c,v] of edits){
        const bodyRow=await page.evaluate(r=>r+1-Number(Shared.hot.getOwnedTable(Main.session.getActiveTab()).getSettings().fixedRowsTop||0),r);
        // Heatmap pins its first column: resolve the physical cell in the
        // visible owner grid, not only the central column viewport.
        const cell=page.locator('#heatmapHotWrapper .ag-row[row-index="'+bodyRow+'"] .ag-cell[col-id="c'+c+'"]:visible');
        await expect(cell).toHaveText(before[r][c]);
        await cell.dblclick();await expect(cell).toHaveClass(/ag-cell-inline-editing/);
        const editor=cell.locator('input');await editor.fill(v);await editor.press('Enter');
        // Large correlation redraws can keep the browser event loop busy;
        // assert the exact owner publication, not a 5-second global poll.
        await expect.poll(()=>page.evaluate(({id,r,c})=>{
          const t=Main.session.workspaceState.tabs.find(tab=>tab.id===id);
          const raw=Shared.hot.getOwnedTable(t)?.__heatmapDataViewsManager?.getView?.('raw');
          return [Number(t?.payload?.data?.[r+1]?.[c]),Number(raw?.data?.[r+1]?.[c])];
        },{id,r,c}),{timeout:90000}).toEqual([Number(v),Number(v)]);
      }
      if(combined){
        await page.locator('#heatmapCorrelationConfidenceLevel').selectOption(String(confidence));
        await expect.poll(()=>page.evaluate(id=>Main.session.workspaceState.tabs.find(tab=>tab.id===id)?.payload?.config?.correlationConfidenceLevel,id),{timeout:90000}).toBe(confidence);
      }
      await ready(page);
      mark('edited-owner-ready');
      const checked=async (target,capture=false)=>target.evaluate(async ({capture,trace})=>{
        const summarize=p=>({status:p.status,result:p.result,invalidated:p.prepared?.preflight.plan.invalidatedAnalyses,
          patches:p.prepared?.preflight.patches?.map(x=>({kind:x.kind,name:x.name})),
          hash:p.prepared?.preflight.candidateHash});
        if(capture){
          const api=Main.prismDocuments,preflight=api.preflightSaveToPrism;
          api.preflightSaveToPrism=async function(...args){
            api.preflightSaveToPrism=preflight;
            const timings={};
            const restores=[];
            const calls={};
              let maxConcurrentRecoveryJobs=0;
            const record=(name,started)=>{
              const entry=timings[name]??={calls:0,ms:0};
              entry.calls++;entry.ms+=performance.now()-started;
            };
            const instrument=(object,name,asyncCall)=>{
              if(!trace||typeof object?.[name]!=='function')return;
              const original=object[name];
              object[name]=asyncCall?async function(...params){
                const call=calls[name]=(calls[name]||0)+1;
                const started=performance.now();
                console.log('[correlation-save-phase]',name+'#'+call,'start');
                try{return await original.apply(this,params);}finally{
                  record(name,started);
                  console.log('[correlation-save-phase]',name+'#'+call,'end',Math.round(performance.now()-started));
                }
              }:function(...params){
                const call=calls[name]=(calls[name]||0)+1;
                const started=performance.now();
                console.log('[correlation-save-phase]',name+'#'+call,'start');
                try{return original.apply(this,params);}finally{
                  record(name,started);
                  console.log('[correlation-save-phase]',name+'#'+call,'end',Math.round(performance.now()-started));
                }
              };
              restores.push(()=>{object[name]=original;});
            };
            if(typeof Shared.jobs?.onChange==='function'){
              const unsubscribe=Shared.jobs.onChange(snapshot=>{
                maxConcurrentRecoveryJobs=Math.max(maxConcurrentRecoveryJobs,
                  snapshot.active.filter(job=>job.kind==='recovery').length);
                if(trace) console.log('[correlation-active-jobs]',JSON.stringify(
                  snapshot.active.map(job=>({kind:job.kind,component:job.component,tabId:job.tabId,reason:job.reason,label:job.label}))
                ));
              });
              if(typeof unsubscribe==='function')restores.push(unsubscribe);
            }
            instrument(Main.sessionActions,'createDocumentCheckpoint',true);
            instrument(Main.prismDocuments,'captureArchiveState',true);
            instrument(Shared.prismDocument,'compareSavebackProof',true);
            instrument(Components.heatmap,'verifySavedRawCorrelationViews',false);
            instrument(Shared.prismWriter,'preflight',true);
            const started=performance.now();
            if(trace)console.log('[correlation-save-phase] preflightSaveToPrism start');
            try{
              const result=await preflight.apply(this,args);
              window.__correlationSavePreflight={...summarize(result),elapsedMs:performance.now()-started,timings,maxConcurrentRecoveryJobs};
              return result;
            }finally{
              if(trace)console.log('[correlation-save-phase] preflightSaveToPrism end',Math.round(performance.now()-started));
              for(const restore of restores.reverse())restore();
            }
          };
          return;
        }
        const t=Main.session.getActiveTab(),d=Main.session.workspaceState.sourceDocuments[0];
        const p=await Main.prismDocuments.preflightSaveToPrism(Main.tabs.getSessionActionsContext(),
          {initiatingTabId:t.id,sourceId:d.sourceId,sourceGeneration:d.sourceGeneration});
        return summarize(p);
      },{capture,trace:process.env.GRAPHITIX_PRISM_CORRELATION_PHASE_LOG==='1'});
      const parameterName='analyses/'+aid+'/parameters.json',cacheName='analyses/'+aid+'/parameters.dt';
      const removed=(combined?[resultName,cacheName]:[resultName]).filter(name=>!!zip.file(name));
      const replaced=[...(edits.length?[csvName]:[]),...(combined?[parameterName]:[])];
      if(label==='two-columns'){
        const guard=await page.evaluate(()=>{
          const t=Main.session.getActiveTab(),p=Components.heatmap.getPayload({tabId:t.id});
          const verify=x=>Components.heatmap.verifySavedRawCorrelationViews(x,t.uiState?.table);
          const fresh=verify(p);
          const forged=structuredClone(p);
          forged.dataViews.views.find(v=>v.id===fresh[0]).data[1][2]=123;
          const altered=structuredClone(p);altered.config.adjust.logTransform=true;
          return {fresh,forged:verify(forged),altered:verify(altered)};
        });
        expect(guard.fresh).toHaveLength(1);expect(guard.forged).toEqual([]);expect(guard.altered).toEqual([]);
      }
      mark('guards-verified');
      await installPrismCopyProbe(page,'correlationSource',original.toString('base64'),path.basename(fixture));
      // Capture the Save dialog's real preflight instead of computing the
      // same large correlation view twice for the same owner revision.
      await checked(page,true);
      const root=page.locator('#heatmapPage:not([hidden])');
      await root.getByRole('tab',{name:'General',exact:true}).click();
      await root.getByRole('button',{name:'Save changes',exact:true}).click();
      const dialog=page.getByRole('dialog',{name:'Save changes',exact:true});
      await expect(dialog).toBeVisible({timeout:90000});
      const valid=await page.evaluate(()=>window.__correlationSavePreflight);
      if(process.env.GRAPHITIX_PRISM_CORRELATION_PHASE_LOG==='1') console.log('[correlation-preflight]',method,label,JSON.stringify({elapsedMs:valid.elapsedMs,timings:valid.timings,maxConcurrentRecoveryJobs:valid.maxConcurrentRecoveryJobs}));
      expect(valid.status,JSON.stringify(valid.result)).toBe('ready');
      expect(valid.maxConcurrentRecoveryJobs).toBeLessThanOrEqual(1);
      expect(valid.invalidated).toEqual([aid]);
      expect(valid.patches.map(x=>x.name).sort()).toEqual([...removed,...replaced].sort());
      await expect(dialog.getByRole('button',{name:'Export Prism copy',exact:true})).toBeEnabled();
      mark('export-dialog-ready');
      const bytes=await exportPrismCopy(page,'correlationSource'),candidate=await JSZip.loadAsync(bytes,{checkCRC32:true});
      mark('copy-exported');
      expect(require('node:crypto').createHash('sha256').update(bytes).digest('hex')).toBe(valid.hash);
      const members=z=>Object.keys(z.files).filter(n=>!z.files[n].dir).sort();
      expect(members(candidate)).toEqual(members(zip).filter(n=>!removed.includes(n)));
      if(combined) expect(await read(candidate,parameterName)).toEqual(await read(native,parameterName));
      const rows=await parse(candidate);
      expect(rows).toHaveLength(after.length);
      const changed=new Set(edits.map(([r,c])=>r+':'+c));
      for(let r=0;r<after.length;r++)for(let c=0;c<5;c++){
        if(changed.has(r+':'+c)) expect(Number(rows[r][c])).toBe(Number(after[r][c]));
        else if(rows[r][c]!==before[r][c]) throw new Error('Unchanged native field changed at '+r+':'+c);
      }
      for(const n of members(candidate).filter(n=>!replaced.includes(n))){
        // Compare exact bytes without retaining large Buffer objects in the
        // assertion recorder (native table members can contain 43k rows).
        expect((await candidate.file(n).async('nodebuffer')).equals(await zip.file(n).async('nodebuffer')),n).toBe(true);
      }
      const out=process.env.GRAPHITIX_PRISM_CORRELATION_SOURCE_OUTPUT||testInfo.outputPath('correlation-source');
      fs.mkdirSync(out,{recursive:true});
      const copyName=repeated?repeatName:method+'-'+label+(combined?'-'+confidence:'');
      fs.writeFileSync(path.join(out,copyName+'.prism'),bytes);
      mark('archive-verified');
      if(method==='pearson'&&['two-columns','99-repeat-combined-90'].includes(label)){
        const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
        const context=await browser.newContext({baseURL});
        try{
          const restored=await context.newPage();await installLocalCdnOverrides(restored);await restored.goto('/index.html');
          await openWorkspaceArchive(restored,archive,{filePath:testInfo.outputPath(method+'-'+label+'-workspace.graph'),reload:false,componentType:'heatmap'});
          await waitForDocumentOpenComplete(restored);
          const restoredId=await restored.evaluate(()=>Main.session.workspaceState.tabs.find(t=>t.type==='heatmap')?.id);
          await waitForComponentOwnerReady(restored,'heatmap',{expectedTabId:restoredId,requireIdle:true,requirePublished:true,requireMountedRoot:true});
          const replay=await checked(restored);
          expect(replay.status,JSON.stringify(replay.result)).toBe('ready');expect(replay.hash).toBe(valid.hash);
        }finally{await context.close();}
      }
      expect(fs.readFileSync(fixture).equals(original),'Original native archive changed').toBe(true);
    });
  }
}


// Reimport independently desktop-recalculated actual Graphitix copies.
// A native cache is an oracle here, never the ordinary numerical engine.
for(const [name,file] of [
  ['pearson-95-repeat-source','pearson-95-repeat-source-reopened.prism'],
  ['spearman-95-repeat-source','spearman-95-repeat-source-reopened.prism'],
  ['pearson-95-repeat-combined-99','pearson-95-repeat-combined-99-auto-reopen.prism']
]){
  test('native certified correlation fresh reimport '+name,async({page})=>{
    const key='GRAPHITIX_PRISM_CORRELATION_CERTIFIED_DIR';
    const dir=process.env[key];
    test.skip(externalFixtureUnavailable(key,dir),
      '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Requires desktop-certified production exports');
    test.setTimeout(180000);
    const path=require('node:path'),crypto=require('node:crypto'),JSZip=require('jszip');
    const fixture=path.join(dir,file),original=fs.readFileSync(fixture);
    const zip=await JSZip.loadAsync(original,{checkCRC32:true});
    const read=async n=>JSON.parse(await zip.file(n).async('string'));
    const document=await read('document.json'),[aid]=document.sheets.analyses,[graphId]=document.sheets.graphs;
    expect(document.sheets.analyses).toHaveLength(1);
    expect(document.sheets.graphs).toHaveLength(1);
    const prefix='analyses/'+aid+'/',sheet=await read(prefix+'sheet.json');
    const sourceSheetId=sheet.inputSheets[0].uid;
    const table=(await read('data/sheets/'+sourceSheetId+'/sheet.json')).table;
    const recipe=await read(prefix+'parameters.json');
    const method=name.split('-')[0],confidence=recipe.content.options.confidenceLevel;
    const native=await read(prefix+'results.json'),model=native.content[method+'TestModel'];
    expect(native.content.status.error).toBe('VALID');
    const labels=await Promise.all(table.dataSets.map(async id=>String((await read('data/sets/'+id+'.json')).title).replace(/\0/g,'').trim()));
    expect(new Set(labels).size).toBe(5);
    const normalize=cell=>cell==null||String(cell).trim()===''?null:Number(cell);
    const rows=(await zip.file('data/tables/'+table.uid+'/data.csv').async('string'))
      .replace(/^\uFEFF/,'').trimEnd().split(/\r?\n/).map(row=>row.split(',').map(normalize));
    expect(rows.every(row=>row.length===5&&row.every(cell=>cell===null||Number.isFinite(cell)))).toBe(true);
    const dataHash=crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex');
    const pairs=[];
    for(const entry of Object.values(model)){
      for(const pair of Object.values(entry.value)){
        const left=entry.id.col.idx,right=pair.id.col.idx;
        if(left===right)continue;
        expect(pair.value.status).toBe('VALID');
        pairs.push({left:labels[left],right:labels[right],r:pair.value.r,n:pair.value.n});
      }
    }
    expect(pairs).toHaveLength(10);
    await installLocalCdnOverrides(page);await page.setViewportSize({width:1920,height:1080});
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
    await page.waitForFunction(()=>Main.session.workspaceState.sourceDocuments.length>0,null,{timeout:120000});
    await waitForDocumentOpenComplete(page);
    const id=await page.evaluate(()=>Main.session.workspaceState.tabs.find(t=>t.type==='heatmap')?.id);
    expect(id).toBeTruthy();
    await waitForComponentOwnerReady(page,'heatmap',{expectedTabId:id,requireIdle:true,requirePublished:true,requireMountedRoot:true});
    const actual=await page.evaluate(async ({id,count})=>{
      const t=Main.session.workspaceState.tabs.find(t=>t.id===id);
      const p=Components.heatmap.getPayload({tabId:id}),binding=t.prismBinding;
      const normalize=cell=>cell==null||String(cell).trim()===''?null:Number(cell);
      const rows=p.data.slice(1,1+count).map(row=>row.map(normalize));
      return {graphId:binding.graphId,analysisId:p.config.prismDerivedResult?.analysisId,
        sourceSheetId:binding.dataSheetId,tableId:binding.tableId,sourceDatasetIds:binding.datasetIds,
        method:p.config.method,confidence:p.config.correlationConfidenceLevel,statsConfidence:p.stats.correlationConfidenceLevel,
        dataHash:await Shared.prismDocument.sha256(new TextEncoder().encode(JSON.stringify(rows))),
        extraData:p.data.slice(count+1).some(row=>row.some(cell=>normalize(cell)!==null)),
        verified:Components.heatmap.verifySavedRawCorrelationViews(p,t.uiState?.table),
        pairs:p.stats.pairResults.map(x=>({left:x.left,right:x.right,r:x.raw,n:x.n}))};
    },{id,count:rows.length});
    expect(actual).toMatchObject({graphId,analysisId:aid,sourceSheetId,tableId:table.uid,
      sourceDatasetIds:table.dataSets,method,confidence,statsConfidence:confidence,dataHash,extraData:false});
    expect(actual.verified).toHaveLength(1);
    expect(actual.pairs).toHaveLength(10);
    for(const expected of pairs){
      const matches=actual.pairs.filter(p=>(p.left===expected.left&&p.right===expected.right)
        ||(p.left===expected.right&&p.right===expected.left));
      expect(matches).toHaveLength(1);
      expect(matches[0].n).toBe(expected.n);
      expect(matches[0].r).toBeCloseTo(expected.r,10);
    }
    expect(fs.readFileSync(fixture).equals(original)).toBe(true);
  });
}

test('native correlation rejects incomplete parameter cache after ordinary confidence edit',async({page})=>{
  const key='GRAPHITIX_PRISM_CORRELATION_COMPACT_DIR',dir=process.env[key];
  test.skip(externalFixtureUnavailable(key,dir),
    '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Requires compact native correlation source');
  test.setTimeout(120000);
  const path=require('node:path'),JSZip=require('jszip');
  const fixture=path.join(dir,'pearson-compact.prism'),original=fs.readFileSync(fixture);
  const zip=await JSZip.loadAsync(original,{checkCRC32:true});
  const document=JSON.parse(await zip.file('document.json').async('string')),[aid]=document.sheets.analyses;
  const prefix='analyses/'+aid+'/';
  expect(zip.file(prefix+'parameters.dt')).not.toBeNull();
  expect(zip.file(prefix+'results.json')).not.toBeNull();
  // This is the unqualified directional cache state: a result without
  // its required binary parameter cache. Never manufacture a native edit.
  zip.remove(prefix+'parameters.dt');
  const incomplete=await zip.generateAsync({type:'nodebuffer'});
  await installLocalCdnOverrides(page);await page.setViewportSize({width:1920,height:1080});
  await page.goto('/index.html');
  await page.locator('#welcomeGraphFileInput').setInputFiles({name:'incomplete-correlation.prism',
    mimeType:'application/octet-stream',buffer:incomplete});
  await page.waitForFunction(()=>Main.session.workspaceState.sourceDocuments.length>0,null,{timeout:60000});
  await waitForDocumentOpenComplete(page);
  const id=await page.evaluate(()=>Main.session.workspaceState.tabs.find(t=>t.type==='heatmap')?.id);
  expect(id).toBeTruthy();
  await waitForComponentOwnerReady(page,'heatmap',{expectedTabId:id,requireIdle:true,requirePublished:true,requireMountedRoot:true});
  await page.locator('#heatmapCorrelationConfidenceLevel').selectOption('99');
  await expect(page.locator('#heatmapCorrelationConfidenceLevel')).toHaveValue('99');
  await expect.poll(()=>page.evaluate(id=>Components.heatmap.__testHooks.getSession(id)?.state?.controls?.correlationConfidenceLevel,id)).toBe(99);
  await waitForComponentOwnerReady(page,'heatmap',{expectedTabId:id,requireIdle:true,requirePublished:true,requireMountedRoot:true});
  const checked=await page.evaluate(async id=>{
    const t=Main.session.workspaceState.tabs.find(t=>t.id===id);
    const d=Main.session.workspaceState.sourceDocuments.find(d=>d.sourceId===t.prismBinding.sourceId);
    const p=await Main.prismDocuments.preflightSaveToPrism(Main.tabs.getSessionActionsContext(),
      {initiatingTabId:id,sourceId:d.sourceId,sourceGeneration:d.sourceGeneration});
    return {status:p.status,result:p.result,prepared:!!p.prepared};
  },id);
  expect(checked.status).toBe('blocked');
  expect(checked.prepared).toBe(false);
  expect(JSON.stringify(checked.result)).toMatch(/cache|incomplete/i);
  expect(fs.readFileSync(fixture).equals(original)).toBe(true);
});

test('native ROC analysis parameters use the ordinary owner and invalidate only its result cache',async({page},testInfo)=>{
  const fixture=process.env.GRAPHITIX_PRISM_ROC_FIXTURE;
  test.skip(privateWitnessUnavailable('GRAPHITIX_PRISM_ROC_FIXTURE'),
    '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires native ROC source');
  test.setTimeout(240_000);
  const original=fs.readFileSync(fixture);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  const uid='7A0231E0-A531-494E-9231-5CA1436D52B6';
  const analysisId='4FDCDFD7-C8D6-4ABC-8C7C-BCBB6275F9FE';
  const owners=()=>page.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.prismBinding?.graphId)
    .map(t=>({id:t.id,type:t.type,graphId:t.prismBinding.graphId,settings:t.payload?.stats?.intervalSettings})));
  await expect.poll(async()=>(await owners()).some(t=>t.graphId===uid),{timeout:90_000}).toBe(true);
  await page.waitForFunction(()=>Main.session.workspaceState.prismImportOperation?.active!==true);
  await waitForDocumentOpenComplete(page);
  const activate=async()=>{
    const owner=(await owners()).find(t=>t.graphId===uid);
    expect(owner?.type).toBe('roc');
    if(await page.evaluate(()=>Main.session.workspaceState.activeTabId)!==owner.id){
      await page.evaluate(id=>Main.tabs.activateTab(id,{reason:'analysis-contract-witness'}),owner.id);
    }
    await waitForComponentOwnerReady(page,'roc',{expectedTabId:owner.id,requireIdle:true,requireMountedRoot:true,requirePublished:true});
    return owner;
  };
  const initial=await activate();
  expect(initial.settings).toEqual({confidenceLevel:0.95,aucCiMethod:'normal',aucVarianceMethod:'hanley-mcneil-empirical',rateCiMethod:'clopper-pearson'});
  const siblings=(await owners()).filter(t=>t.graphId!==uid).map(({graphId,settings})=>({graphId,settings}));
  const root=page.locator('#rocPage:not([hidden])');
  await root.locator('#rocConfidenceLevel').fill('99');
  await root.locator('#rocConfidenceLevel').dispatchEvent('change');
  await root.locator('#rocRateCiMethod').selectOption('wilson');
  const requested={...initial.settings,confidenceLevel:0.99,rateCiMethod:'wilson'};
  await expect.poll(async()=>(await owners()).find(t=>t.graphId===uid).settings).toEqual(requested);
  expect((await owners()).filter(t=>t.graphId!==uid).map(({graphId,settings})=>({graphId,settings}))).toEqual(siblings);
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'analysis-contract-witness'});
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'roc'});
  await waitForDocumentOpenComplete(page);
  await activate();
  expect((await owners()).find(t=>t.graphId===uid).settings).toEqual(requested);
  expect((await owners()).filter(t=>t.graphId!==uid).map(({graphId,settings})=>({graphId,settings}))).toEqual(siblings);
  const checked=await page.evaluate(async({analysisId,source})=>{
    const tab=Main.session.getActiveTab(),descriptor=Main.session.workspaceState.sourceDocuments.find(d=>d.sourceId===tab.prismBinding.sourceId);
    const availability=Main.prismDocuments.getSaveAvailability(tab.id);
    const result=await Main.prismDocuments.preflightSaveToPrism(Main.tabs.getSessionActionsContext(),{
      initiatingTabId:tab.id,sourceId:descriptor.sourceId,sourceGeneration:descriptor.sourceGeneration
    });
    if(result.status!=='ready') return {availability,status:result.status,result:result.result};
    const candidate=result.prepared.preflight.candidateBytes;
    const before=await JSZip.loadAsync(Uint8Array.from(atob(source),c=>c.charCodeAt(0)));
    const after=await JSZip.loadAsync(candidate,{checkCRC32:true});
    const removed=Object.keys(before.files).filter(n=>!after.files[n]);
    const added=Object.keys(after.files).filter(n=>!before.files[n]);
    const changed=[];
    for(const n of Object.keys(after.files)){
      if(after.files[n].dir||!before.files[n])continue;
      if(await Shared.prismDocument.sha256(await before.file(n).async('uint8array'))!==
        await Shared.prismDocument.sha256(await after.file(n).async('uint8array')))changed.push(n);
    }
    const parameters=JSON.parse(await after.file('analyses/'+analysisId+'/parameters.json').async('string'));
    const encoded=Array.from(candidate,c=>String.fromCharCode(c)).join('');
    return {availability,status:result.status,removed,added,changed,parameters:parameters.content.options,
      invalidated:result.prepared.preflight.plan.invalidatedAnalyses,base64:btoa(encoded)};
  },{analysisId,source:original.toString('base64')});
  expect(checked.status,JSON.stringify({...checked,base64:undefined})).toBe('ready');
  expect(checked.availability.available).toBe(true);
  expect(checked.removed).toEqual(['analyses/'+analysisId+'/results.json']);
  expect(checked.added).toEqual([]);
  expect(checked.changed).toEqual(['analyses/'+analysisId+'/parameters.json']);
  expect(checked.parameters).toMatchObject({confidenceLevel:99,confidenceMethod:'WILSON'});
  expect(checked.invalidated).toEqual([analysisId]);
  await installPrismCopyProbe(page,'rocCopy',original.toString('base64'),require('node:path').basename(fixture));
  await root.getByRole('tab',{name:'General',exact:true}).click();
  await root.getByRole('button',{name:'Save changes',exact:true}).click();
  const candidate=await exportPrismCopy(page,'rocCopy');
  expect(candidate).toEqual(Buffer.from(checked.base64,'base64'));
  fs.writeFileSync(testInfo.outputPath('roc-copy.prism'),candidate);
  expect(fs.readFileSync(fixture)).toEqual(original);
});

for(const [expectedMethod,fixtureEnvironment] of [
  ['spearman','GRAPHITIX_PRISM_CORRELATION_FIXTURE'],
  ['pearson','GRAPHITIX_PRISM_PEARSON_FIXTURE']
]){
test('native correlation owner retains actual result graph identity and original observations through cold reopen ('+expectedMethod+')',async({page,browser,baseURL},testInfo)=>{
  const fixture=process.env[fixtureEnvironment];
  test.skip(privateWitnessUnavailable(fixtureEnvironment),
    '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires native correlation source');
  test.setTimeout(420_000);
  page.setDefaultTimeout(20000);
  const original=fs.readFileSync(fixture);
  const zip=await require('jszip').loadAsync(original,{checkCRC32:true});
  const document=JSON.parse(await zip.file('document.json').async('string'));
  const [analysisId]=document.sheets.analyses;
  const recipe=JSON.parse(await zip.file('analyses/'+analysisId+'/parameters.json').async('string'));
  const method=recipe.content.experimentalDesign==='PARAMETRIC'?'pearson':'spearman';
  expect(['PARAMETRIC','NONPARAMETRIC']).toContain(recipe.content.experimentalDesign);
  expect(method).toBe(expectedMethod);
  expect(document.sheets.graphs).toHaveLength(1);
  const [graphId]=document.sheets.graphs;
  const graph=JSON.parse(await zip.file('graphs/'+graphId+'/sheet.json').async('string'));
  const graphHash=require('node:crypto').createHash('sha256')
    .update(await zip.file('graphs/'+graphId+'/data.bin').async('nodebuffer')).digest('hex');
  const [sourceSheetId]=document.sheets.data;
  const sheet=JSON.parse(await zip.file('data/sheets/'+sourceSheetId+'/sheet.json').async('string'));
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/index.html');
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  await page.waitForFunction(()=>Main.session.workspaceState.sourceDocuments.length>0,null,{timeout:120_000});
  await waitForDocumentOpenComplete(page);
  async function snapshot(targetPage){
    const id=await targetPage.evaluate(()=>Main.session.workspaceState.tabs.find(t=>t.type==='heatmap')?.id);
    expect(id).toBeTruthy();
    await waitForComponentOwnerReady(targetPage,'heatmap',{expectedTabId:id,requireIdle:true,requirePublished:true,requireMountedRoot:true});
    return targetPage.evaluate(async()=>{
      const tab=Main.session.getActiveTab(),binding=tab.prismBinding;
      const p=Components.heatmap.getPayload({tabId:tab.id});
      const descriptor=Main.session.workspaceState.sourceDocuments.find(d=>d.sourceId===binding.sourceId);
      const sourceProof=Shared.prismDocument.getSourceTableProof(descriptor,binding);
      return {graphId:binding.graphId,graphDatasetIds:binding.graphDatasetIds,graphHash:binding.savebackProof?.prismGraphBinaryHash,
        sourceSheetId:binding.dataSheetId,tableId:binding.tableId,sourceDatasetIds:binding.datasetIds,
        dataHash:await Shared.prismDocument.sourceMatrixHash(p.data),dataRows:p.data.length,
        method:p.config.method,confidence:p.config.correlationConfidenceLevel,view:p.config.view,
        sourceProof:!!sourceProof,colors:p.config.colors,provenance:p.config.prismDerivedResult||null};
    });
  }
  const baseline=await snapshot(page);
  expect(baseline).toMatchObject({graphId,graphDatasetIds:graph.inputDataSets,graphHash,
    sourceSheetId,tableId:sheet.table.uid,sourceDatasetIds:sheet.table.dataSets,
    method,confidence:95,view:'corr-columns'});
  expect(baseline.provenance).toMatchObject({
    mode:'analysis-result-linked-source',
    computation:'graphitix-from-original-observations',
    graphId,method,correlationConfidenceLevel:95,
    excludeIncompleteRows:false
  });
  expect(baseline.dataRows).toBeGreaterThan(43000);
  expect(baseline.graphDatasetIds.every(id=>!baseline.sourceDatasetIds.includes(id))).toBe(true);
  const level=page.locator('#heatmapCorrelationConfidenceLevel');
  await expect(level).toBeVisible();
  await expect(level).toHaveValue('95');
  await expect(page.locator('#heatmapShowSignificance')).not.toBeChecked();
  await level.selectOption('99');
  await expect.poll(()=>page.evaluate(()=>Main.session.getActiveTab().payload?.config?.correlationConfidenceLevel),
    {timeout:90000}).toBe(99);
  const edited=await snapshot(page);
  expect(edited).toEqual({...baseline,confidence:99});
  const inference=await page.evaluate(()=>{
    const tab=Main.session.getActiveTab(),p=Components.heatmap.getPayload({tabId:tab.id});
    return {confidence:p.stats.correlationConfidenceLevel,level:p.stats.inferenceLevel,pairs:p.stats.pairResults.length,
      computeInference:p.config.computeInference,showSignificance:p.config.showSignificance};
  });
  expect(inference).toMatchObject({confidence:99,pairs:10,computeInference:true,showSignificance:false});
  expect(inference.level).toBeCloseTo(0.01,12);
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'correlation-owner-identity',useWorker:false});
  const context=await browser.newContext({baseURL});
  try{
    const reopened=await context.newPage();
    await installLocalCdnOverrides(reopened);
    await reopened.goto('/index.html');
    await openWorkspaceArchive(reopened,archive,{filePath:testInfo.outputPath('correlation-owner.graph'),reload:false,componentType:'heatmap'});
    await waitForDocumentOpenComplete(reopened);
    expect(await snapshot(reopened)).toEqual(edited);
    await expect(reopened.locator('#heatmapCorrelationConfidenceLevel')).toHaveValue('99');
    await expect(reopened.locator('#heatmapCorrelationConfidenceLevel')).toBeVisible();
    expect(edited.sourceProof).toBe(true);
    const checked=await reopened.evaluate(async()=>{
      const tab=Main.session.getActiveTab(),descriptor=Main.session.workspaceState.sourceDocuments.find(d=>d.sourceId===tab.prismBinding.sourceId);
      const availability=Main.prismDocuments.getSaveAvailability(tab.id);
      const result=await Main.prismDocuments.preflightSaveToPrism(Main.tabs.getSessionActionsContext(),{
        initiatingTabId:tab.id,sourceId:descriptor.sourceId,sourceGeneration:descriptor.sourceGeneration
      });
      if(result.status!=='ready'){
        return {availability,status:result.status,reason:result.reason,
          changes:result.result?.changes?.map(c=>({reason:c.reason,paths:c.paths,guidance:c.guidance})),
          guidance:result.result?.guidance};
      }
      const p=result.prepared.preflight;
      return {availability,status:result.status,hash:p.candidateHash,invalidated:p.plan.invalidatedAnalyses,
        operations:p.plan.patchOperations.map(o=>({kind:o.kind,analysisId:o.analysisId,graphIds:o.graphIds}))};
    });
    console.log('CONFIDENCE PREFLIGHT',JSON.stringify(checked));
    expect(checked.status,JSON.stringify(checked)).toBe('ready');
    expect(checked.availability.available).toBe(true);
    expect(baseline.provenance.analysisId).toBe(analysisId);
    expect(checked.invalidated).toEqual([analysisId]);
    expect(checked.operations).toEqual([expect.objectContaining({kind:'analysis',analysisId})]);
    await installPrismCopyProbe(reopened,'correlationCopy',original.toString('base64'),require('node:path').basename(fixture));
    const root=reopened.locator('#heatmapPage:not([hidden])');
    await root.getByRole('tab',{name:'General',exact:true}).click();
    await root.getByRole('button',{name:'Save changes',exact:true}).click();
    await expect(reopened.getByRole('dialog',{name:'Save changes',exact:true})
      .getByRole('button',{name:'Export Prism copy',exact:true})).toBeEnabled({timeout:90000});
    const candidate=await exportPrismCopy(reopened,'correlationCopy');
    expect(require('node:crypto').createHash('sha256').update(candidate).digest('hex')).toBe(checked.hash);
    const output=await require('jszip').loadAsync(candidate,{checkCRC32:true});
    const prefix='analyses/'+analysisId+'/',parameterName=prefix+'parameters.json';
    const removed=Object.keys(zip.files).filter(n=>!output.files[n]).sort();
    expect(removed).toEqual([prefix+'parameters.dt',prefix+'results.json'].sort());
    expect(Object.keys(output.files).filter(n=>!zip.files[n])).toEqual([]);
    const changed=[];
    for(const n of Object.keys(output.files)){
      if(output.files[n].dir) continue;
      if(!(await zip.file(n).async('nodebuffer')).equals(await output.file(n).async('nodebuffer'))) changed.push(n);
    }
    expect(changed).toEqual([parameterName]);
    expect(JSON.parse(await output.file(parameterName).async('string'))).toEqual({
      ...recipe,content:{...recipe.content,options:{...recipe.content.options,confidenceLevel:99}}
    });
    fs.writeFileSync(testInfo.outputPath('correlation-confidence-copy.prism'),candidate);

  }finally{await context.close();}
  expect(fs.readFileSync(fixture)).toEqual(original);
});
}

for(const method of ['spearman','pearson']){
  test('native correlation repeated confidence transaction ('+method+')',async({page,browser,baseURL},testInfo)=>{
    test.skip(privateWitnessUnavailable('GRAPHITIX_CORRELATION_REPEAT_ORACLES'),
      '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires native repeat witnesses');
    test.setTimeout(300000);
    const witness=JSON.parse(fs.readFileSync(process.env.GRAPHITIX_CORRELATION_REPEAT_ORACLES,'utf8')).find(w=>w.method===method);
    expect(witness?.qualified).toBe(true);
    const source=fs.readFileSync(witness.first),JSZip=require('jszip'),zip=await JSZip.loadAsync(source,{checkCRC32:true});
    const prefix='analyses/'+witness.analysisId+'/',parameter=prefix+'parameters.json';
    expect(zip.file(prefix+'results.json')).toBeNull();expect(zip.file(prefix+'parameters.dt')).toBeNull();
    const recipe=JSON.parse(await zip.file(parameter).async('string'));
    const snapshot=async target=>{
      // Input selection is asynchronous; document-open completion may
      // still describe the previous blank document before import starts.
      await target.waitForFunction(()=>Main.session.workspaceState.sourceDocuments.length>0,null,{timeout:120000});
      await waitForDocumentOpenComplete(target);
      await target.waitForFunction(()=>Main.session.workspaceState.prismImportOperation?.active!==true
        &&Main.session.workspaceState.tabs.some(t=>t.type==='heatmap'),null,{timeout:120000});
      const id=await target.evaluate(()=>Main.session.workspaceState.tabs.find(t=>t.type==='heatmap')?.id);
      expect(id).toBeTruthy();
      await waitForComponentOwnerReady(target,'heatmap',{expectedTabId:id,requireIdle:true,requirePublished:true,requireMountedRoot:true});
      return target.evaluate(async()=>{
        const t=Main.session.getActiveTab(),p=Components.heatmap.getPayload({tabId:t.id});
        return {graph:t.prismBinding.graphId,analysis:p.config.prismDerivedResult.analysisId,
          data:await Shared.prismDocument.sourceMatrixHash(p.data),method:p.config.method,
          confidence:p.config.correlationConfidenceLevel,stats:p.stats.correlationConfidenceLevel,
          graphIds:t.prismBinding.graphDatasetIds,sourceIds:t.prismBinding.datasetIds};
      });
    };
    await installLocalCdnOverrides(page);await page.setViewportSize({width:1920,height:1080});
    await page.goto('/index.html');await page.locator('#welcomeGraphFileInput').setInputFiles(witness.first);
    await waitForDocumentOpenComplete(page);
    const before=await snapshot(page);
    expect(before).toMatchObject({method,confidence:99,stats:99,analysis:witness.analysisId});
    await page.locator('#heatmapCorrelationConfidenceLevel').selectOption('90');
    await expect.poll(async()=>(await snapshot(page)).stats,{timeout:90000}).toBe(90);
    const after=await snapshot(page);expect(after).toEqual({...before,confidence:90,stats:90});
    const checked=await page.evaluate(async()=>{
      const t=Main.session.getActiveTab(),d=Main.session.workspaceState.sourceDocuments[0];
      const p=await Main.prismDocuments.preflightSaveToPrism(Main.tabs.getSessionActionsContext(),
        {initiatingTabId:t.id,sourceId:d.sourceId,sourceGeneration:d.sourceGeneration});
      return {status:p.status,result:p.result,invalidated:p.prepared?.preflight.plan.invalidatedAnalyses,
        patches:p.prepared?.preflight.patches?.map(x=>({kind:x.kind,name:x.name})),
        hash:p.prepared?.preflight.candidateHash};
    });
    expect(checked.status,JSON.stringify(checked.result)).toBe('ready');
    expect(checked.invalidated).toEqual([witness.analysisId]);
    expect(checked.patches).toEqual([{kind:'analysis-parameters',name:parameter}]);
    await installPrismCopyProbe(page,'repeatCorrelation',source.toString('base64'),require('node:path').basename(witness.first));
    const root=page.locator('#heatmapPage:not([hidden])');
    await root.getByRole('tab',{name:'General',exact:true}).click();
    await root.getByRole('button',{name:'Save changes',exact:true}).click();
    await expect(page.getByRole('dialog',{name:'Save changes',exact:true}).getByRole('button',{name:'Export Prism copy',exact:true})).toBeEnabled({timeout:90000});
    const bytes=await exportPrismCopy(page,'repeatCorrelation'),copy=testInfo.outputPath('repeat-correlation.prism');
    expect(require('node:crypto').createHash('sha256').update(bytes).digest('hex')).toBe(checked.hash);
    const candidate=await JSZip.loadAsync(bytes,{checkCRC32:true});
    expect(Object.keys(candidate.files).sort()).toEqual(Object.keys(zip.files).sort());
    for(const [name,member] of Object.entries(candidate.files)){
      if(member.dir||name===parameter)continue;
      expect(await member.async('nodebuffer'),name).toEqual(await zip.file(name).async('nodebuffer'));
    }
    expect(JSON.parse(await candidate.file(parameter).async('string'))).toEqual({
      ...recipe,content:{...recipe.content,options:{...recipe.content.options,confidenceLevel:90}}
    });
    fs.writeFileSync(copy,bytes);
    const context=await browser.newContext({baseURL});
    try{
      const imported=await context.newPage();await installLocalCdnOverrides(imported);
      await imported.goto('/index.html');await imported.locator('#welcomeGraphFileInput').setInputFiles(copy);
      await waitForDocumentOpenComplete(imported);expect(await snapshot(imported)).toEqual(after);
    }finally{await context.close();}
    expect(fs.readFileSync(witness.first)).toEqual(source);
    fs.writeFileSync(testInfo.outputPath('repeat-receipt.json'),JSON.stringify({method,copy,hash:checked.hash},null,2));
  });
}
