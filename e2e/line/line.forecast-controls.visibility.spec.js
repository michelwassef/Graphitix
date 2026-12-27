const { test, expect } = require('@playwright/test');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');

async function expectForecastVisibility(page, hidden){
  const fieldset = page.locator('#linePage:not([hidden]) #lineForecastControls');
  await expect.poll(() => fieldset.evaluate(node => ({
    hidden: node.hidden,
    inlineDisplay: node.style.display
  }))).toEqual({ hidden, inlineDisplay: '' });
  if(hidden){
    await expect(fieldset).toBeHidden();
  }else{
    await expect(fieldset).toBeVisible();
  }
}

test('Line forecast controls use native hidden state across regression modes', async ({ page }) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'line', pageId: 'linePage' }, { first: true, loadExample: true });

  const regression = page.locator('#linePage:not([hidden]) #lineRegressionMode');
  await expectForecastVisibility(page, true);

  await regression.selectOption('arima');
  await waitForComponentOwnerReady(page, 'line', { requireMountedRoot: true, requireIdle: true });
  await expectForecastVisibility(page, false);
  await expect(regression.locator('option[value=arima]')).toHaveText('Differenced autoregression AR(p)');
  await expect(page.locator('#linePage:not([hidden]) #lineForecastControls')).toContainText('AR order selection criterion');
  const read=()=>page.evaluate(()=>{
    const tab=Main.session.getActiveTab(),owner=Components.line.__testHooks.getSession(tab.id);
    return {forecast:tab.payload.config.forecast,controls:owner.state.controls.forecast,
      runtime:owner.state.forecast,
      stats:tab.payload.config.stats,views:tab.payload.dataViews,
      revision:tab.userRevision,history:Shared.undoManager.getTabHistoryInfo(tab.id)};
  });
  const horizon=page.locator('#lineForecastHorizon');
  const season=page.locator('#lineForecastSeasonLength');
  const auto=page.locator('#lineForecastAuto');
  const criterion=page.locator('#lineForecastCriterion');
  const ready=()=>waitForComponentOwnerReady(page,'line',{requireMountedRoot:true,requireIdle:true,requirePublished:true});
  const compute=async()=>{
    await page.locator('#lineComputeStats').click();
    await expect(page.locator('#lineStatsStatus')).toContainText('Statistics up to date',{timeout:60000});
    await ready();
    await expect.poll(async()=> (await read()).stats.hasResults).toBe(true);
  };
  const editNumber=async(control,value)=>{await control.fill(value);await control.press('Tab');};
  const assertControls=async expected=>{
    await expect(horizon).toHaveValue(expected.horizon);
    await expect(season).toHaveValue(expected.seasonLength);
    if(expected.autoTune) await expect(auto).toBeChecked();
    else await expect(auto).not.toBeChecked();
    await expect(criterion).toHaveValue(expected.criterion);
    const snapshot=await read();
    expect(snapshot.forecast).toEqual(expected);
    expect(snapshot.stats.statsOptions.forecast).toEqual(expected);
    expect(snapshot.controls).toEqual(expected);
    expect(snapshot.runtime).toEqual({...expected,horizon:Number(expected.horizon),seasonLength:Number(expected.seasonLength)});
  };
  const changes=[
    ['horizon', '7', value=>editNumber(horizon,value)],
    ['seasonLength','3', value=>editNumber(season,value)],
    ['criterion','aic', value=>criterion.selectOption(value)],
    ['autoTune',false, ()=>auto.click()]
  ];
  for(const [key,value,edit] of changes){
    await compute();
    const before=await read();
    expect(before.forecast[key]).not.toBe(value);
    await page.evaluate(()=>{
      const session=Main.session,tab=session.getActiveTab(),commit=session.commitTabPayload;
      let attempts=0;
      session.commitTabPayload=function(owner,payload,meta){
        if(owner===tab&&meta?.scientificSettings){attempts++;return false;}
        return commit.call(this,owner,payload,meta);
      };
      window.restoreForecastAdmission=()=>{session.commitTabPayload=commit;delete window.restoreForecastAdmission;return attempts;};
    });
    let attempts;
    try {await edit(value);await ready();}
    finally {attempts=await page.evaluate(()=>window.restoreForecastAdmission());}
    expect(attempts).toBe(1);
    expect(await read()).toEqual(before);
    await assertControls(before.forecast);
    await edit(value);
    await ready();
    const accepted=await read();
    const expected={...before.forecast,[key]:value};
    await assertControls(expected);
    expect(accepted.revision).toBe(before.revision+1);
    expect(accepted.history.stackLength).toBe(before.history.stackLength+1);
    expect(accepted.stats.hasResults).toBe(false);
    expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
    await ready();
    await assertControls(before.forecast);
    expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
    await ready();
    await assertControls(expected);
  }
  const accepted=await read();
  const archive = await buildWorkspaceArchive(page);
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'line' });
  await waitForComponentOwnerReady(page, 'line', { requireMountedRoot: true, requireIdle: true });
  await expect(regression).toHaveValue('arima');
  await expect(regression.locator('option[value=arima]')).toHaveText('Differenced autoregression AR(p)');
  await expectForecastVisibility(page, false);
  await assertControls(accepted.forecast);

  await regression.selectOption('linear');
  await waitForComponentOwnerReady(page, 'line', { requireMountedRoot: true, requireIdle: true });
  await expectForecastVisibility(page, true);

  await regression.selectOption('holtWinters');
  await waitForComponentOwnerReady(page, 'line', { requireMountedRoot: true, requireIdle: true });
  await expectForecastVisibility(page, false);
});

const JSZip = require('../../libs/jszip.min.js');
const { activateTab } = require('../helpers/uiDriver');

for (const mode of ['arima','holtWinters']) {
  test('GTX-080 '+mode+' rejects duplicate and irregular time axes and restores old results safely', async ({page}) => {
    test.setTimeout(150000);
    const errors=[];
    page.on('pageerror', error=>errors.push(error.message));
    await installLocalCdnOverrides(page);
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    const component={type:'line',pageId:'linePage'};
    const ready=()=>waitForComponentOwnerReady(page,'line',{requireMountedRoot:true,requireIdle:true});
    const owner=()=>page.evaluate(()=>{
      const id=Main.session.getActiveTab().id;
      const session=Components.line.__testHooks.getSession(id);
      const stats=session.state.statsState;
      return {id,unit:session.state.controls.regressionObservationUnit,signature:stats.signature,
        summary:stats.regressionSummaries[0]?.summary,version:stats.lastRunVersion};
    });
    async function setup(first) {
      await openComponentFromWelcome(page,component,{first});
      await ready();
      await page.locator('#lineTableFormat').evaluate(el=>{el.value='grouped';el.dispatchEvent(new Event('change',{bubbles:true}));});
      await ready();
      await page.locator('#lineReplicates').evaluate(el=>{el.value='2';el.dispatchEvent(new Event('change',{bubbles:true}));});
      await ready();
      await page.evaluate(()=>{
        const s=Components.line.__testHooks.getSession(Main.session.getActiveTab().id);
        s.managers.hot.loadData([['X','Response',''],[1,2,4],[2,5,7],[3,8,10],[4,10,14],[5,15,18],[6,18,20]],{source:'e2e-gtx080',recordUndo:false});
      });
      await ready();
      await page.locator('#lineRegressionMode').selectOption(mode);
      await page.locator('#lineForecastHorizon').fill('2');
      await page.locator('#lineForecastHorizon').dispatchEvent('change');
      await page.locator('#lineForecastSeasonLength').fill('2');
      await page.locator('#lineForecastSeasonLength').dispatchEvent('change');
      await page.locator('#lineForecastAuto').uncheck();
      await ready();
    }
    const compute=async()=>{
      await page.locator('#lineComputeStats').click();
      await expect(page.locator('#lineStatsStatus')).toContainText('Statistics up to date.',{timeout:40000});
      await ready();
      return owner();
    };
    await setup(true);
    const a=await compute();
    expect(a.unit).toBe('mean');
    expect(a.summary.forecast.points.map(p=>p.x)).toEqual([7,8]);
    expect(a.summary.mode).toBe(mode);
    const projection = await page.evaluate(()=>{
      const s=Components.line.__testHooks.getSession(Main.session.getActiveTab().id);
      return { paths:document.querySelectorAll('#linePlot svg path[stroke-dasharray="6 4"]').length,
        residualKey:s.managers.hot.__lineDataViewsManager.getViews().find(v=>v.summary?.transform==='residuals')?.computationKey || null };
    });
    expect(projection).toEqual({paths:1,residualKey:'line:residuals'});
    const residual = await page.evaluate(()=>{
      const s=Components.line.__testHooks.getSession(Main.session.getActiveTab().id);
      const m=s.managers.hot.__lineDataViewsManager;
      const v=m.getViews().find(v=>v.computationKey==='line:residuals');
      return {id:v.id,revision:v.sourceDatasetRevision,parent:m.getView(v.sourceViewId).revision};
    });
    expect(residual.revision).toBe(residual.parent);
    await page.locator('#lineXMax').evaluate(el=>{el.value='6';el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));});
    await ready();
    await expect(page.locator('#linePlot svg [data-line-forecast="true"]')).toHaveCount(0);
    expect((await owner()).signature).toBe(a.signature);
    await page.locator('#lineXMax').evaluate(el=>{el.value='';el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));});
    await ready();
    await expect(page.locator('#linePlot svg [data-line-forecast="true"]')).toHaveCount(1);
    // Axis policy and viewport affect display only, including a future-only viewport.
    await page.locator('#lineXMin').evaluate(el=>{el.value='7';el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));});
    await ready();
    await expect(page.locator('#linePlot svg [data-line-forecast="true"]')).toHaveCount(1);
    await page.locator('#lineXMin').evaluate(el=>{el.value='';el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));});
    await page.locator('#lineLogX').evaluate(el=>{el.checked=true;el.dispatchEvent(new Event('change',{bubbles:true}));});
    await ready();
    await expect(page.locator('#linePlot svg [data-line-forecast="true"]')).toHaveCount(1);
    expect((await owner()).signature).toBe(a.signature);
    await page.locator('#lineLogX').evaluate(el=>{el.checked=false;el.dispatchEvent(new Event('change',{bubbles:true}));});
    await ready();
    expect(await page.locator('#linePlot svg').evaluate(svg=>JSON.parse(svg.__lineRegressionSignature)[3])).toBe((mode==='arima'?'conditional-ar-common-holdback-v2':'forecast-time-axis-admission-v2'));
    await setup(false);
    await page.locator('#lineObservationUnit').selectOption('individual');
    await ready();
    let b=await compute();
    expect(b.summary).toMatchObject({ok:false,mode,failureReason:expect.stringMatching(/repeated X values/),forecast:null,coefficients:[]});
    expect(await page.evaluate(()=>Components.line.__testHooks.getSession(Main.session.getActiveTab().id).managers.hot.__lineDataViewsManager.getViews().some(v=>v.summary?.transform==='residuals'))).toBe(false);
    await expect(page.locator('#lineStatsResults')).toContainText('repeated X values');
    await expect(page.locator('#lineShowTrendLine')).toBeDisabled();
    await expect(page.locator('#linePlot svg path[stroke-dasharray="6 4"]')).toHaveCount(0);
    // Mean mode works only if every interior time point remains present.
    await page.locator('#lineObservationUnit').selectOption('mean');
    await page.evaluate(()=>{
      const s=Components.line.__testHooks.getSession(Main.session.getActiveTab().id);
      s.managers.hot.applyExclusions({rows:[3],cols:[],cells:[]},{silent:false,source:'e2e-gtx080'});
    });
    await ready();
    b=await compute();
    expect(b.summary).toMatchObject({ok:false,mode,failureReason:expect.stringMatching(/regularly spaced/),forecast:null});
    await expect(page.locator('#lineStatsResults')).toContainText('regularly spaced');
    await activateTab(page,a.id,'line',{requireMountedRoot:true});
    await ready();
    expect((await owner()).summary.forecast.points.map(p=>p.x)).toEqual([7,8]);
    await activateTab(page,b.id,'line',{requireMountedRoot:true});
    await ready();
    expect((await owner()).summary.ok).toBe(false);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE',useWorker:false});
    // First exercise genuine current-format save/reopen.
    await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'line'});
    await ready();
    await expect(page.locator('#lineStatsResults')).toContainText('regularly spaced');
    expect((await owner()).summary.ok).toBe(false);
    // Then supply a historical forecast contract and obsolete successful
    // summary for the invalid tab. The actual archive reader must recalculate.
    const zip=await JSZip.loadAsync(Buffer.from(archive.base64,'base64'));
    let oldSignatures=0;
    const manifest=JSON.parse(await zip.file('manifest.json').async('string'));
    const invalidFolder=manifest.tabs[1].folder;
    function legacy(value,invalid) {
      if(typeof value==='string' && value.startsWith('["line-stats-v3","raw",')){
        const parsed=JSON.parse(value);
        if(parsed[3]===(mode==='arima'?'conditional-ar-common-holdback-v2':'forecast-time-axis-admission-v2')){
          parsed[3]='regression-constraint-admission-v1';
          oldSignatures++;
          return JSON.stringify(parsed);
        }
      }
      if(Array.isArray(value)) return value.map(item=>legacy(item,invalid));
      if(value && typeof value==='object'){
        if(invalid && value.mode===mode && value.ok===false && value.failureReason) return a.summary;
        return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,legacy(v,invalid)]));
      }
      return value;
    }
    for(const entry of Object.values(zip.files)){
      if(entry.dir || !entry.name.endsWith('.json')) continue;
      const original=await entry.async('string');
      const updated=JSON.stringify(legacy(JSON.parse(original),entry.name.startsWith(invalidFolder+'/')));
      if(updated!==original) zip.file(entry.name,updated);
    }
    expect(oldSignatures).toBeGreaterThan(0);
    await openWorkspaceArchiveBuffer(page,await zip.generateAsync({type:'nodebuffer'}),{reload:false,componentType:'line'});
    await ready();
    await expect(page.locator('#lineStatsStatus')).toContainText('Statistics up to date.',{timeout:40000});
    const restored=await owner();
    expect(JSON.parse(restored.signature)[3]).toBe((mode==='arima'?'conditional-ar-common-holdback-v2':'forecast-time-axis-admission-v2'));
    expect(restored.summary).toMatchObject({ok:false,mode,forecast:null});
    await expect(page.locator('#lineStatsResults')).toContainText('regularly spaced');
    const ids=await page.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.type==='line').map(t=>t.id));
    await activateTab(page,ids.find(id=>id!==restored.id),'line',{requireMountedRoot:true});
    await ready();
    await expect(page.locator('#lineStatsStatus')).toContainText('Statistics up to date.',{timeout:40000});
    expect((await owner()).summary.forecast.points.map(p=>p.x)).toEqual([7,8]);
    await expect(page.locator('#linePlot svg [data-line-forecast="true"]')).toHaveCount(1);
    expect(errors).toEqual([]);
  });
}
