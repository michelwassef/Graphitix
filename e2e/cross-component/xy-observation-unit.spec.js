const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { activateTab } = require('../helpers/uiDriver');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const JSZip = require('../../libs/jszip.min.js');

for (const type of ['scatter', 'line']) {
  test('GTX-014 '+type+' observation units remain owner-local and migrate old results', async ({page}) => {
    test.setTimeout(150000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', {waitUntil:'domcontentloaded'});
    const component = {type,pageId:type+'Page'};
    const ready = () => waitForComponentOwnerReady(page,type,{requireMountedRoot:true,requireIdle:true});
    const control = () => page.locator('#'+type+'ObservationUnit');
    const read = () => page.evaluate(type => {
      const id=window.Main.session.getActiveTab().id;
      const owner=window.Components[type].__testHooks.getSession(id);
      const stats=type==='scatter'?owner.state.stats:owner.state.statsState;
      const signature=JSON.parse(type==='scatter'?stats.contextSignature:stats.signature);
      const points=type==='scatter'?signature[2][0][4]:signature.at(-1)[0][4].map(entry=>entry[0]);
      return {id,signature,points,lastRunVersion:stats.lastRunVersion,
        unit:type==='scatter'?owner.state.analysisSettings.observationUnit:owner.state.controls.regressionObservationUnit};
    },type);
    async function setup(first) {
      await openComponentFromWelcome(page,component,{first});
      await ready();
      // Use the ordinary table format controls, then populate the owner grid.
      const format=page.locator('#'+type+'TableFormat');
      await format.evaluate(el=>{el.value='grouped';el.dispatchEvent(new Event('change',{bubbles:true}));});
      await ready();
      const replicates=page.locator('#'+type+'Replicates');
      await replicates.evaluate(el=>{el.value='2';el.dispatchEvent(new Event('change',{bubbles:true}));});
      await ready();
      const matrix=type==='scatter'?[['Labels','X','A',''],['a',1,2,4],['b',2,5,7],['c',3,8,''],['d',4,10,14]]
        :[['X','A',''],[1,2,4],[2,5,7],[3,8,''],[4,10,14]];
      await page.evaluate(({type,matrix})=>{
        const owner=window.Components[type].__testHooks.getSession(window.Main.session.getActiveTab().id);
        owner.managers.hot.loadData(matrix,{source:'e2e-gtx014',recordUndo:false});
      },{type,matrix});
      await ready();
      await expect(control()).toBeVisible();
    }
    async function compute(unit,count) {
      await control().selectOption(unit);
      await ready();
      await expect(page.locator('#'+type+'ComputeStats')).toBeEnabled();
      await page.locator('#'+type+'ComputeStats').click();
      await expect(page.locator('#'+type+'StatsStatus')).toContainText('Statistics up to date.',{timeout:40000});
      const result=await read();
      expect(result.unit).toBe(unit);
      expect(result.points).toHaveLength(count);
      expect(result.lastRunVersion).toBeGreaterThan(0);
      return result;
    }
    await setup(true);
    await expect(control()).toHaveValue(type==='scatter'?'individual':'mean');
    const a=await compute('individual',7);
    await setup(false);
    await expect(control()).toHaveValue(type==='scatter'?'individual':'mean');
    let b=await compute('mean',4);
    expect(b.points.map(p=>p.slice(0,2))).toEqual([[1,3],[2,6],[3,8],[4,12]]);
    const lineResidual = () => page.evaluate(()=>{
      const s=Components.line.__testHooks.getSession(Main.session.getActiveTab().id);
      const m=s.managers.dataViews;
      const v=m.getViews().find(v=>v.computationKey==='line:residuals');
      return {id:v.id,stale:v.sourceDataStale,sourceRevision:v.sourceDatasetRevision,
        parentRevision:m.getView(v.sourceViewId).revision,data:v.data.slice(0,5).map(row=>row.slice(0,3))};
    });
    const firstResidual = type==='line' ? await lineResidual() : null;
    await page.evaluate(type=>{
      const owner=window.Components[type].__testHooks.getSession(window.Main.session.getActiveTab().id);
      owner.managers.hot.applyExclusions({rows:[3],cols:[],cells:[]},{silent:false,source:'e2e-gtx014'});
      owner.managers.hot.setDataAtCell(1,type==='scatter'?2:1,6,'edit');
    },type);
    await ready();
    b=await compute('mean',3);
    expect(b.points.map(p=>p.slice(0,2))).toEqual([[1,5],[2,6],[4,12]]);
    if(type==='line'){
      const residual=await lineResidual();
      expect(residual.id).toBe(firstResidual.id);
      expect(residual.stale).toBe(false);
      expect(residual.sourceRevision).toBe(residual.parentRevision);
      expect(residual.data[3]).toEqual([3,'','']);
      expect(residual.data[1][1]-residual.data[1][2]).toBeCloseTo(2,10);
    }
    expect(a.id).not.toBe(b.id);
    await activateTab(page,a.id,type,{requireMountedRoot:true});
    await ready();
    await expect(control()).toHaveValue('individual');
    expect((await read()).signature).toEqual(a.signature);
    await activateTab(page,b.id,type,{requireMountedRoot:true});
    await ready();
    await expect(control()).toHaveValue('mean');
    expect((await read()).signature).toEqual(b.signature);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE',useWorker:false});
    // Exercise the real ZIP reader with historical signature tokens in all
    // serialized owner projections. Deliberately leave stale result data in place.
    const zip=await JSZip.loadAsync(Buffer.from(archive.base64,'base64'));
    let replaced=0;
    let removedLegacyDefault=0;
    function legacy(value, omitDefault) {
      if(typeof value==='string' && value.startsWith(type==='scatter'?'["scatter-stats-v4","scatter",':'["line-stats-v3","raw",')){
        const parsed=JSON.parse(value);
        parsed[0]=type==='scatter'?'scatter-stats-v3':'line-stats-v2';
        if(type==='scatter') parsed.pop();
        // A pre-fix signature can describe a different set of observations.
        const points=type==='scatter'?parsed[2][0][4]:parsed.at(-1)[0][4];
        if(points.length) points.pop();
        replaced++;
        return JSON.stringify(parsed);
      }
      if(Array.isArray(value)) return value.map(item=>legacy(item,omitDefault));
      if(value && typeof value==='object') return Object.fromEntries(Object.entries(value).flatMap(([k,v])=>{
        if(omitDefault && (k==='observationUnit' || k==='regressionObservationUnit') && v===(type==='scatter'?'individual':'mean')){
          removedLegacyDefault++;
          return [];
        }
        return [[k,legacy(v,omitDefault)]];
      }));
      return value;
    }
    const manifest=JSON.parse(await zip.file('manifest.json').async('string'));
    const defaultFolder=manifest.tabs.find((tab,index)=>index===(type==='scatter'?0:1)).folder;
    for(const entry of Object.values(zip.files)){
      if(entry.dir || !entry.name.endsWith('.json')) continue;
      const original=await entry.async('string');
      const updated=JSON.stringify(legacy(JSON.parse(original),entry.name.startsWith(defaultFolder+'/')));
      if(updated!==original) zip.file(entry.name,updated);
    }
    expect(replaced).toBeGreaterThan(0);
    expect(removedLegacyDefault).toBeGreaterThan(0);
    const bytes=await zip.generateAsync({type:'nodebuffer'});
    await openWorkspaceArchiveBuffer(page,bytes,{reload:false,componentType:type,fileName:'legacy-xy.graph'});
    await ready();
    await expect(page.locator('#'+type+'StatsStatus')).toContainText('Statistics up to date.',{timeout:40000});
    const reopened=await read();
    expect(reopened.unit).toBe('mean');
    expect(reopened.signature).toEqual(b.signature);
    const tabIds=await page.evaluate(type=>window.Main.session.workspaceState.tabs.filter(t=>t.type===type).map(t=>t.id),type);
    await activateTab(page,tabIds.find(id=>id!==reopened.id),type,{requireMountedRoot:true});
    await ready();
    await expect(page.locator('#'+type+'StatsStatus')).toContainText('Statistics up to date.',{timeout:40000});
    expect((await read()).signature).toEqual(a.signature);
    await expect(control()).toHaveValue('individual');
    expect(errors).toEqual([]);
  });
}
