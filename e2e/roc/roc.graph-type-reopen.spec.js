const { test, expect } = require('@playwright/test');
const { saveWorkspaceArchive } = require('../helpers/archiveDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, clickExpectedExampleButton, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { registerIssueCollectors } = require('../helpers/diagnostics');

async function waitForRocRender(page, expectedType) {
  await page.waitForFunction((type) => {
    const root = document.querySelector('#rocPage:not([hidden])');
    const svg = root?.querySelector?.('#rocSvg') || null;
    const select = root?.querySelector?.('#rocGraphType') || null;
    if (!svg || select?.value !== type) {
      return false;
    }
    const active = window.Main?.session?.workspaceState?.activeTabId || null;
    const publication = window.Shared?.componentLifecycle?.isPublicationSettled?.(window.Components?.roc, {
      componentKey: 'roc',
      tabId: active
    });
    if (!active || publication?.staged === true) {
      return false;
    }
    const xLabel = svg.querySelector('[data-font-role="xTitle"]')?.textContent?.trim() || '';
    const yLabel = svg.querySelector('[data-font-role="yTitle"]')?.textContent?.trim() || '';
    const title = svg.querySelector('[data-font-role="graphTitle"]')?.textContent?.trim() || '';
    const statsText = root?.querySelector?.('#rocStatsResults')?.textContent || '';
    const hasCurve = Array.from(svg.querySelectorAll('path[data-series][d]'))
      .some(path => String(path.getAttribute('d') || '').trim().length > 0);
    if (type === 'roc') {
      return svg.dataset?.rocGraphType === 'roc'
        && hasCurve
        && title === 'ROC curve'
        && xLabel === 'False Positive Rate'
        && yLabel === 'True Positive Rate'
        && /\bAUC\b/i.test(statsText)
        && /ROC metrics|ROC summary/i.test(statsText);
    }
    return svg.dataset?.rocGraphType === 'pr'
      && hasCurve
      && /Precision-Recall/i.test(title)
      && xLabel === 'Recall'
      && yLabel === 'Precision'
      && /Average Precision|AP\b/i.test(statsText)
      && /Precision.*Recall|Precision-Recall|Precision–Recall/i.test(statsText);
  }, expectedType, { timeout: 45_000 });
}

async function readRocState(page) {
  return page.evaluate(() => {
    const root = document.querySelector('#rocPage:not([hidden])');
    const svg = root?.querySelector?.('#rocSvg') || null;
    const stats = root?.querySelector?.('#rocStatsResults') || null;
    const payload = window.Components?.roc?.getPayload?.() || null;
    return {
      graphType: root?.querySelector?.('#rocGraphType')?.value || null,
      payloadGraphType: payload?.config?.graphType || null,
      payloadTitle: payload?.config?.title || null,
      renderedGraphType: svg?.dataset?.rocGraphType || null,
      xLabel: svg?.querySelector?.('[data-font-role="xTitle"]')?.textContent?.trim() || null,
      yLabel: svg?.querySelector?.('[data-font-role="yTitle"]')?.textContent?.trim() || null,
      title: svg?.querySelector?.('[data-font-role="graphTitle"]')?.textContent?.trim() || null,
      curveCount: svg ? Array.from(svg.querySelectorAll('path[data-series][d]')).filter(path => String(path.getAttribute('d') || '').trim()).length : 0,
      svgText: svg?.textContent || '',
      statsText: stats?.textContent || '',
      hasSvg: !!svg,
      hasStats: !!stats
    };
  });
}

async function setFastRocResamplingForContract(page) {
  await page.evaluate(() => {
    const roc = window.Components?.roc;
    const workspace = window.Main?.session?.workspaceState || {};
    const tabId = workspace.activeTabId || null;
    const payload = roc?.getPayload?.();
    if (!roc?.loadFromPayload || !payload || payload.type !== 'roc' || !tabId) {
      throw new Error('Unable to configure deterministic ROC resampling for contract test');
    }
    payload.stats = { ...(payload.stats || {}), resamplingIterations: 100 };
    roc.loadFromPayload(payload, {
      tabId,
      source: 'e2e-contract-fast-resampling',
      skipDraw: true,
      skipDataLoad: true
    });
    if (roc.getPayload?.()?.stats?.resamplingIterations !== 100) {
      throw new Error('ROC contract-test resampling override did not persist');
    }
  });
}

async function setRocGraphType(page, graphType, options = {}) {
  await setFastRocResamplingForContract(page);
  const select = page.locator('#rocPage:not([hidden]) #rocGraphType');
  await select.focus();
  const current = await select.inputValue();
  if (current !== graphType) {
    await select.press(graphType === 'pr' ? 'ArrowDown' : 'ArrowUp');
  }
  await expect(select).toHaveValue(graphType, { timeout: 20_000 });
  if (options.assertStatsAtBaseFrame) {
    await expectRocStatsAtBaseFrame(page, graphType);
  }
  await waitForRocRender(page, graphType);
}

async function expectRocStatsAtBaseFrame(page, graphType) {
  await page.waitForFunction(type => {
    const root = document.querySelector('#rocPage:not([hidden])');
    return root?.querySelector?.('#rocSvg')?.dataset?.rocGraphType === type;
  }, graphType, { timeout: 45_000 });
  const statsText = await page.locator('#rocPage:not([hidden]) #rocStatsResults').textContent();
  if (graphType === 'roc') {
    expect(statsText).toMatch(/ROC metrics|ROC summary/i);
    expect(statsText).toMatch(/\bAUC\b/i);
  } else {
    expect(statsText).toMatch(/Average Precision|AP\b/i);
  }
}

async function expectRocResamplingLayout(page) {
  await expect(page.locator('#rocPage:not([hidden]) #rocDiffMethod')).toHaveValue('bootstrap');
  const layout = await page.locator('#rocPage:not([hidden]) #rocStatsControls').evaluate(controls => {
    const group = controls.querySelector('.roc-resampling-controls');
    const iterations = group?.querySelector('#rocResamplingIterations');
    const seed = group?.querySelector('#rocResamplingSeed');
    if (!group || !iterations || !seed) {
      return null;
    }
    const groupRect = group.getBoundingClientRect();
    const controlsRect = controls.getBoundingClientRect();
    const iterationsRect = iterations.getBoundingClientRect();
    const seedRect = seed.getBoundingClientRect();
    return {
      groupTop: groupRect.top,
      controlsTop: controlsRect.top,
      iterationsTop: iterationsRect.top,
      seedTop: seedRect.top,
      iterationsWidth: iterationsRect.width,
      seedWidth: seedRect.width
    };
  });
  expect(layout).not.toBeNull();
  expect(layout.groupTop).toBeGreaterThan(layout.controlsTop);
  expect(Math.abs(layout.iterationsTop - layout.seedTop)).toBeLessThan(2);
  expect(layout.iterationsWidth).toBeLessThan(200);
  expect(layout.seedWidth).toBeLessThan(200);
}

async function captureWorkspaceArchive(page, outputPath) {
  if (!outputPath) {
    throw new Error('ROC graph archive capture requires a per-test output path.');
  }
  await saveWorkspaceArchive(page, outputPath, {
    scope: 'workspace',
    snapshotKind: 'document-snapshot',
    compression: 'STORE',
    reason: 'e2e-roc-graph-type-reopen'
  });
  return outputPath;
}

async function reopenArchive(page, archivePath) {
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible({ timeout: 20_000 });
  await page.locator('#workspaceSessionInput').setInputFiles(archivePath);
  await waitForDocumentOpenComplete(page);
  await page.waitForFunction(() => {
    const state = window.Main?.session?.workspaceState || {};
    return (state.tabs || []).some(tab => tab && tab.type === 'roc');
  }, null, { timeout: 60_000 });
  const tabId = await page.evaluate(() => {
    const state = window.Main?.session?.workspaceState || {};
    return (state.tabs || []).find(tab => tab && tab.type === 'roc')?.id || null;
  });
  expect(tabId).toBeTruthy();
  await page.evaluate(async (id) => {
    const result = window.Main?.tabs?.activateTab?.(id, { reason: 'e2e-roc-reopen-activate' });
    if (result && typeof result.then === 'function') {
      await result;
    }
  }, tabId);
  await page.waitForSelector('#rocPage:not([hidden])', { timeout: 30_000 });
}

function expectRocConsistency(state, graphType) {
  expect(state.hasSvg).toBe(true);
  expect(state.hasStats).toBe(true);
  expect(state.graphType).toBe(graphType);
  expect(state.payloadGraphType).toBe(graphType);
  expect(state.renderedGraphType).toBe(graphType);
  expect(state.curveCount).toBeGreaterThan(0);
  if (graphType === 'roc') {
    expect(state.payloadTitle).toBe('ROC curve');
    expect(state.title).toBe('ROC curve');
    expect(state.xLabel).toBe('False Positive Rate');
    expect(state.yLabel).toBe('True Positive Rate');
    expect(state.svgText).toMatch(/ROC curve/i);
    expect(state.svgText).toMatch(/False Positive Rate/i);
    expect(state.svgText).toMatch(/True Positive Rate/i);
    expect(state.statsText).toMatch(/\bAUC\b/i);
    expect(state.statsText).toMatch(/ROC metrics|ROC summary/i);
  } else {
    expect(state.payloadTitle).toBe('Precision-Recall curve');
    expect(state.title).toMatch(/Precision-Recall/i);
    expect(state.xLabel).toBe('Recall');
    expect(state.yLabel).toBe('Precision');
    expect(state.svgText).toMatch(/Precision-Recall curve/i);
    expect(state.svgText).toMatch(/\bRecall\b/i);
    expect(state.svgText).toMatch(/Precision/i);
    expect(state.statsText).toMatch(/Average Precision|AP\b/i);
    expect(state.statsText).toMatch(/Precision.*Recall|Precision-Recall|Precision–Recall/i);
  }
}

test('ROC and Precision-Recall graph type survives toggles, tab switch, and reopen', async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);

  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible({ timeout: 20_000 });
  await openComponentFromWelcome(page, { type: 'roc', pageId: 'rocPage' }, { first: true });
  await clickExpectedExampleButton(page, 'rocLoadExample');
  await waitForRocRender(page, 'roc');
  expectRocConsistency(await readRocState(page), 'roc');

  await setRocGraphType(page, 'pr');
  await expectRocResamplingLayout(page);
  expectRocConsistency(await readRocState(page), 'pr');

  await setRocGraphType(page, 'roc', { assertStatsAtBaseFrame: true });
  expectRocConsistency(await readRocState(page), 'roc');

  await setRocGraphType(page, 'pr');
  const rocTabId = await page.evaluate(() => {
    const state = window.Main?.session?.workspaceState || {};
    const active = (state.tabs || []).find(tab => tab && tab.id === state.activeTabId) || null;
    return active && active.type === 'roc' ? active.id : null;
  });
  expect(rocTabId).toBeTruthy();
  await page.evaluate(async () => {
    const result = window.Main?.tabs?.handleAddTabClick?.();
    if (result && typeof result.then === 'function') {
      await result;
    }
    const prompt = document.querySelector('#duplicatePrompt:not([hidden])');
    const empty = document.querySelector('#duplicateEmpty');
    if (prompt && empty && !empty.disabled) {
      empty.click();
      await new Promise(resolve => setTimeout(resolve, 200));
    }
  });
  await page.waitForFunction((id) => {
    const state = window.Main?.session?.workspaceState || {};
    return state.activeTabId && state.activeTabId !== id;
  }, rocTabId, { timeout: 20_000 });
  const rocTab = page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${rocTabId}"]`).first();
  await expect(rocTab).toBeVisible({ timeout: 20_000 });
  await rocTab.click({ force: true });
  await page.waitForSelector('#rocPage:not([hidden])', { timeout: 30_000 });
  await waitForRocRender(page, 'pr');
  expectRocConsistency(await readRocState(page), 'pr');

  const archivePath = await captureWorkspaceArchive(
    page,
    testInfo.outputPath('roc-pr-graph-type.graph')
  );
  await reopenArchive(page, archivePath);
  await waitForRocRender(page, 'pr');
  expectRocConsistency(await readRocState(page), 'pr');

  await setRocGraphType(page, 'roc');
  expectRocConsistency(await readRocState(page), 'roc');

  expect(issues.critical.filter(entry => entry.kind !== 'requestfailed')).toEqual([]);
});

test('ordinary canonical ROC chance diagonal controls preserve owner and archive',async ({page})=>{
  test.setTimeout(120000);
  const {waitForComponentOwnerReady}=require('../helpers/contractWaits');
  const {buildWorkspaceArchive,openWorkspaceArchiveBuffer}=require('../helpers/archiveDriver');
  await installLocalCdnOverrides(page);
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  const ready=id=>waitForComponentOwnerReady(page,'roc',{expectedTabId:id,requirePublished:true,requireIdle:true});
  const read=id=>page.evaluate(id=>window.Main.session.workspaceState.tabs.find(t=>t.id===id).payload.config.axis?.referenceLine ?? null,id);
  const load=async first=>{
    await openComponentFromWelcome(page,{type:'roc',pageId:'rocPage',exampleButtonId:'rocLoadExample'},{first,loadExample:true});
    const id=await page.evaluate(()=>window.Main.session.getActiveTab().id);
    await ready(id);
    return id;
  };
  const a=await load(true);
  const line=page.locator('#rocSvg [data-roc-reference-line]');
  await expect(line).toHaveCount(1);
  for(const [id,value] of [['Color','#c00000'],['Width','2.5'],['Opacity','0.4']]){
    const input=page.locator('#rocReference'+id);
    await input.fill(value);
    await input.dispatchEvent('change');
    await ready(a);
  }
  await ready(a);
  await expect(line).toHaveAttribute('stroke','#c00000');
  await expect(line).toHaveAttribute('stroke-width','2.5');
  await expect(line).toHaveAttribute('stroke-opacity','0.4');
  const pattern=page.locator('#rocReferencePattern');
  await expect(pattern).toHaveValue('dashed');
  const initialDash=await line.getAttribute('stroke-dasharray');
  await pattern.selectOption('solid');
  await ready(a);
  await expect(line).toHaveAttribute('stroke-dasharray','none');
  await pattern.selectOption('dashed');
  await ready(a);
  await expect(line).toHaveAttribute('stroke-dasharray',initialDash);
  await pattern.selectOption('dotted');
  await ready(a);
  await expect(line).toHaveAttribute('stroke-linecap','round');
  await expect(line).toHaveAttribute('stroke-dasharray','0 10');
  await page.locator('#rocReferenceVisible').uncheck();
  await ready(a);
  await expect(line).toHaveCount(0);
  const hidden=await read(a);
  expect(hidden).toMatchObject({color:'#c00000',width:2.5,opacity:0.4,pattern:'dotted',visible:false});
  const b=await load(false);
  expect(await read(a)).toEqual(hidden);
  expect(await read(b)).toBeNull();
  expect(await page.evaluate(id=>window.Shared.undoManager.undo({tabId:id}),a)).toBe(true);
  const visible={...hidden}; delete visible.visible;
  await expect.poll(()=>read(a)).toEqual(visible);
  expect(await read(b)).toBeNull();
  expect(await page.evaluate(id=>window.Shared.undoManager.redo({tabId:id}),a)).toBe(true);
  await expect.poll(()=>read(a)).toEqual(hidden);
  await page.evaluate(id=>window.Main.tabs.activateTab(id),a);
  await ready(a);
  await expect(page.locator('#rocReferenceVisible')).not.toBeChecked();
  const archive=await buildWorkspaceArchive(page);
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'roc'});
  await waitForDocumentOpenComplete(page);
  const ids=await page.evaluate(()=>window.Main.session.workspaceState.tabs.filter(t=>t.type==='roc').map(t=>t.id));
  expect(await read(ids[0])).toMatchObject({color:'#c00000',width:2.5,opacity:0.4,pattern:'dotted',visible:false});
  expect(await read(ids[1])).toBeNull();
  await page.evaluate(id=>window.Main.tabs.activateTab(id),ids[0]);
  await ready(ids[0]);
  await expect(page.locator('#rocReferenceVisible')).not.toBeChecked();
  await expect(page.locator('#rocReferencePattern')).toHaveValue('dotted');
  await expect(line).toHaveCount(0);
});

test('native ordinary canonical ROC chance diagonal retains peer graph settings',async ({page})=>{
  const {privateWitnessUnavailable}=require('../helpers/privateWitness');
  const fixture=process.env.GRAPHITIX_PRISM_ROC_FIXTURE;
  test.skip(privateWitnessUnavailable('GRAPHITIX_PRISM_ROC_FIXTURE'),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires the independent ROC source');
  test.setTimeout(120000);
  const {waitForComponentOwnerReady}=require('../helpers/contractWaits');
  const {buildWorkspaceArchive,openWorkspaceArchiveBuffer}=require('../helpers/archiveDriver');
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  await page.waitForFunction(()=>Main.session.workspaceState.tabs.filter(t=>t.type==='roc'&&t.prismBinding).length===2);
  await page.waitForFunction(()=>Main.session.workspaceState.prismImportOperation?.active!==true);
  await waitForDocumentOpenComplete(page);
  const graphId='7A0231E0-A531-494E-9231-5CA1436D52B6';
  const owners=()=>page.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.type==='roc'&&t.prismBinding).map(t=>({
    id:t.id,graphId:t.prismBinding.graphId,reference:t.payload.config.axis?.referenceLine??null
  })));
  const activate=async()=>{
    const tabs=await owners();
    expect(tabs).toHaveLength(2);
    const owner=tabs.find(t=>t.graphId===graphId);
    expect(owner).toBeTruthy();
    await page.evaluate(id=>Main.tabs.activateTab(id),owner.id);
    await waitForComponentOwnerReady(page,'roc',{expectedTabId:owner.id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
    return owner.id;
  };
  const id=await activate();
  const read=async()=> (await owners()).find(t=>t.graphId===graphId).reference;
  const peer=async()=> (await owners()).find(t=>t.graphId!==graphId).reference;
  const initial=await read(),initialPeer=await peer();
  const line=page.locator('#rocSvg [data-roc-reference-line]');
  const control=page.locator('#rocReferenceVisible');
  const ready=()=>waitForComponentOwnerReady(page,'roc',{requirePublished:true,requireIdle:true});
  expect(initial?.visible).not.toBe(false);
  await expect(control).toBeChecked();
  await expect(line).toHaveCount(1);
  await control.uncheck();
  await ready();
  const changed={...(initial||{}),visible:false};
  expect(await read()).toEqual(changed);
  expect(await peer()).toEqual(initialPeer);
  await expect(line).toHaveCount(0);
  expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);
  await ready();
  expect(await read()).toEqual(initial);
  await expect(line).toHaveCount(1);
  expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),id)).toBe(true);
  await ready();
  expect(await read()).toEqual(changed);
  const archive=await buildWorkspaceArchive(page);
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'roc'});
  await waitForDocumentOpenComplete(page);
  await activate();
  expect(await read()).toEqual(changed);
  expect(await peer()).toEqual(initialPeer);
  await expect(control).not.toBeChecked();
  await expect(line).toHaveCount(0);
});
