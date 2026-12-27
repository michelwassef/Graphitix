const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');

for(const type of ['box', 'scatter', 'line']){
  test(`${type} log display choices preserve raw observations and report hidden values`, async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, { type, pageId: `${type}Page` }, { first: true });
    const matrix = type === 'box' ? [['A', 'B'], [0, 2], [1, 4], [3, 6], [9, 8]]
      : type === 'scatter' ? [['Labels','X','Y'], ['p1',1,0], ['p2',2,1], ['p3',3,3], ['p4',4,9]]
      : [['X', 'Y'], [1, 0], [2, 1], [3, 3], [4, 9]];
    await page.evaluate(({ type, matrix }) => {
      const owner = window.Components[type].__testHooks.getSession(window.Main.session.getActiveTab().id);
      const hot = owner.managers.hot || window.Components[type].getHot?.();
      hot.loadData(matrix, { source: 'e2e-log-display', recordUndo: false });
    }, { type, matrix });
    await waitForComponentOwnerReady(page, type, { requireMountedRoot: true, requireIdle: true });
    const toggle = page.locator(type === 'box' ? '#boxLogScale' : `#${type}LogY`);
    const policy = page.locator(type === 'box' ? '#boxLogDisplayPolicy' : `#${type}LogDisplayPolicyY`);
    await expect(policy).toBeHidden();
    await toggle.click();
    const dialog = page.getByRole('dialog', { name: 'Logarithmic scale' });
    await expect(dialog).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`${type}-log-choice.png`) });
    await dialog.locator('input[value="hide"]').check();
    await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(policy).toBeVisible();
    await expect(policy).toHaveValue('hide');
    await waitForComponentOwnerReady(page, type, { requireMountedRoot: true, requireIdle: true });
    await expect(page.locator(`#${type}Page .config-panel__warning`).filter({ hasText: /1 observation.*hidden/ })).toBeVisible();
    const readRaw = () => page.evaluate(type => {
      const owner = window.Components[type].__testHooks.getSession(window.Main.session.getActiveTab().id);
      const hot = owner.managers.hot || window.Components[type].getHot?.();
      return hot.getData().slice(0, 5).map(row => row.slice(0, type === 'scatter' ? 3 : 2));
    }, type);
    expect(await readRaw()).toEqual(matrix);
    const invalidGeometry = () => page.evaluate(type => [...document.querySelectorAll(`#${type}Page svg *`)]
      .flatMap(node => [...node.attributes]).some(attr => /(?:NaN|Infinity)/.test(attr.value)), type);
    expect(await invalidGeometry()).toBe(false);
    await page.screenshot({ path: testInfo.outputPath(`${type}-log-hide.png`) });
    await policy.selectOption('offset');
    expect(await page.evaluate(type => {
      const state = window.Components[type].__testHooks.getSession(window.Main.session.getActiveTab().id).state;
      return (type === 'box' ? state.visual?.logDisplayPolicy : type === 'scatter' ? state.view?.logDisplayPolicy : state.logDisplayPolicy)?.y;
    }, type)).toBe('offset');
    await waitForComponentOwnerReady(page, type, { requireMountedRoot: true, requireIdle: true });
    expect(await readRaw()).toEqual(matrix);
    await expect(page.locator(`#${type}Page .config-panel__warning`).filter({ hasText: /observation.*hidden/ })).toHaveCount(0);
    expect(await invalidGeometry()).toBe(false);
    await toggle.uncheck();
    await expect(policy).toBeHidden();
    await toggle.click();
    await expect(dialog).toBeHidden();
    await expect(policy).toHaveValue('offset');
    await page.evaluate(async type => {
      const component = window.Components[type];
      const tab = window.Main.session.getActiveTab();
      await component.awaitReadyForSnapshot({ tab, tabId: tab.id, type, componentKey: type, timeoutMs: 20_000 });
      const context = window.Main.tabs.getSessionActionsContext();
      const blob = await window.Main.sessionActions.buildWorkspaceArchiveBlob(context, {
        scope: 'workspace', snapshotKind: 'document-snapshot', compression: 'STORE', useWorker: false
      });
      if(!blob) throw new Error('Archive was not created');
      const file = new File([blob], 'log-display.graph', { type: 'application/zip' });
      await window.Main.sessionActions.loadWorkspaceFile(context, file, { fileName: file.name });
    }, type);
    await waitForComponentOwnerReady(page, type, { requireMountedRoot: true, requireIdle: true });
    await expect(dialog).toBeHidden();
    await expect(toggle).toBeChecked();
    await expect(policy).toHaveValue('offset');
    expect(await readRaw()).toEqual(matrix);
    await toggle.uncheck();
    await toggle.click();
    await expect(dialog).toBeHidden();
    await expect(policy).toHaveValue('offset');

    await openComponentFromWelcome(page, { type, pageId: `${type}Page` }, { first: false });
    const zeros = matrix.map((row, index) => index ? row.map((value, col) =>
      type === 'box' || col === (type === 'scatter' ? 2 : 1) ? 0 : value) : row);
    await page.evaluate(({type, zeros}) => {
      const owner = window.Components[type].__testHooks.getSession(window.Main.session.getActiveTab().id);
      owner.managers.hot.loadData(zeros, { source: 'e2e-log-empty', recordUndo: false });
    }, {type, zeros});
    await waitForComponentOwnerReady(page, type, { requireMountedRoot: true, requireIdle: true });
    await toggle.click();
    await expect(dialog).toBeVisible();
    await dialog.locator('input[value="hide"]').check();
    await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
    await waitForComponentOwnerReady(page, type, { requireMountedRoot: true, requireIdle: true });
    await expect(policy).toHaveValue('hide');
    await expect(page.locator(`#${type}Page .config-panel__warning`).filter({ hasText: /observations.*hidden/ })).toBeVisible();
    await expect(page.locator(`#${type}Page #${type}Plot svg`).first()).toBeVisible();
    expect(await invalidGeometry()).toBe(false);
    expect(errors).toEqual([]);
  });
}

for(const type of ['scatter','line']){
  test(`GTX-014 ${type} axis display preserves the fitted observations and archive signature`, async ({page}) => {
    test.setTimeout(120_000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await installLocalCdnOverrides(page);
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    await openComponentFromWelcome(page,{type,pageId:`${type}Page`},{first:true});
    const rows=[[-0.75,1],[-0.5,3],[0,5],[1,8],[2,9]];
    const matrix=type==='scatter' ? [['Labels','X','Y'],...rows.map(([x,y],i)=>[`p${i}`,x,y])]
      : [['X','Y'],...rows];
    await page.evaluate(({type,matrix})=>{
      const owner=window.Components[type].__testHooks.getSession(window.Main.session.getActiveTab().id);
      owner.managers.hot.loadData(matrix,{source:'e2e-gtx014',recordUndo:false});
    },{type,matrix});
    const ready=()=>waitForComponentOwnerReady(page,type,{requireMountedRoot:true,requireIdle:true});
    const read=()=>page.evaluate(type=>{
      const owner=window.Components[type].__testHooks.getSession(window.Main.session.getActiveTab().id);
      const stats=type==='scatter'?owner.state.stats:owner.state.statsState;
      return {signature:type==='scatter'?stats.contextSignature:stats.signature,lastRunVersion:stats.lastRunVersion};
    },type);
    await ready();
    await expect(page.locator(`#${type}ComputeStats`)).toBeEnabled({timeout:25_000});
    await page.locator(`#${type}ComputeStats`).click();
    await expect(page.locator(`#${type}StatsStatus`)).toContainText('Statistics up to date.',{timeout:40_000});
    const baseline=await read();
    expect(baseline.lastRunVersion).toBeGreaterThan(0);
    const signature=JSON.parse(baseline.signature);
    let observations;
    if(type==='scatter'){
      observations=signature[2];
    }else{
      expect(signature[0]).toBe('line-stats-v3');
      // The raw Line contract ends with association version, inference version
      // and comparison intent. The series records precede those three fields.
      const series=signature.at(-4);
      expect(series).toHaveLength(1);
      observations=series[0][4].map(entry=>entry[0]);
    }
    expect(observations.map(p=>p.slice(0,2))).toEqual(rows);
    await page.locator(`#${type}LogX`).click();
    const dialog=page.getByRole('dialog',{name:'Logarithmic scale'});
    await expect(dialog).toBeVisible();
    await dialog.locator('input[value="hide"]').check();
    await dialog.getByRole('button',{name:'Apply',exact:true}).click();
    await ready();
    expect((await read()).signature).toBe(baseline.signature);
    await page.locator(`#${type}LogDisplayPolicyX`).selectOption('offset');
    await ready();
    expect((await read()).signature).toBe(baseline.signature);
    await page.evaluate(async type=>{
      const component=window.Components[type];
      const tab=window.Main.session.getActiveTab();
      await component.awaitReadyForSnapshot({tab,tabId:tab.id,type,componentKey:type,timeoutMs:20_000});
      const context=window.Main.tabs.getSessionActionsContext();
      const blob=await window.Main.sessionActions.buildWorkspaceArchiveBlob(context,{
        scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE',useWorker:false
      });
      if(!blob) throw new Error('Archive was not created');
      const file=new File([blob],'gtx014.graph',{type:'application/zip'});
      await window.Main.sessionActions.loadWorkspaceFile(context,file,{fileName:file.name});
    },type);
    await ready();
    await expect(page.locator(`#${type}StatsStatus`)).toContainText('Statistics up to date.',{timeout:40_000});
    expect((await read()).signature).toBe(baseline.signature);
    expect(errors).toEqual([]);
  });
}
