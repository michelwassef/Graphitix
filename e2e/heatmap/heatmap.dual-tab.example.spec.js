const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, clickExpectedExampleButton, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer, parseWorkspaceArchive, summarizeArchiveMetadata } = require('../helpers/archiveDriver');

async function waitForHeatmapCells(page) {
  await page.waitForFunction(() => {
    const cells = document.querySelectorAll('#heatmapPage:not([hidden]) #heatmapSvg [data-export-layer="heatmap-cells"] rect');
    return cells.length >= 9;
  }, null, { timeout: 60_000 });
}

async function activeHeatmapStatus(page) {
  return page.evaluate(() => {
    const cells = document.querySelectorAll('#heatmapPage:not([hidden]) #heatmapSvg [data-export-layer="heatmap-cells"] rect').length;
    const overlay = !!document.querySelector('#heatmapGraphPanel .venn-loading-overlay');
    const activeTabId = window.Main?.session?.workspaceState?.activeTabId || null;
    return { activeTabId, cells, overlay };
  });
}

async function captureHeatmapVisualSignature(page) {
  return page.evaluate(() => {
    const svg = document.querySelector('#heatmapPage:not([hidden]) #heatmapSvg');
    const rowLabel = svg?.querySelector('text[data-font-role="rowLabel"]') || null;
    const columnLabel = svg?.querySelector('text[data-font-role="columnLabel"]') || null;
    const cellRect = svg?.querySelector('[data-export-layer="heatmap-cells"] rect') || null;
    const cellValue = svg?.querySelector('text[data-font-role="cellValue"]') || null;
    const fontPx = node => {
      if (!node || typeof getComputedStyle !== 'function') {
        return NaN;
      }
      const parsed = Number.parseFloat(String(getComputedStyle(node).fontSize || '').trim());
      return Number.isFinite(parsed) ? Number(parsed.toFixed(3)) : NaN;
    };
    const box = target => {
      if (!target || typeof target.getBoundingClientRect !== 'function') {
        return null;
      }
      const rect = target.getBoundingClientRect();
      return { width: Number(rect.width.toFixed(3)), height: Number(rect.height.toFixed(3)) };
    };
    const cellRectBounds = cellRect?.getBoundingClientRect?.() || null;
    const cellValueBounds = cellValue?.getBoundingClientRect?.() || null;
    const ratio = (
      cellRectBounds
      && cellValueBounds
      && Number.isFinite(cellRectBounds.height)
      && cellRectBounds.height > 0
      && Number.isFinite(cellValueBounds.height)
    )
      ? Number((cellValueBounds.height / cellRectBounds.height).toFixed(4))
      : NaN;
    return {
      rowFontPx: fontPx(rowLabel),
      columnFontPx: fontPx(columnLabel),
      cellFontPx: fontPx(cellValue),
      rowRect: box(rowLabel),
      columnRect: box(columnLabel),
      cellRect: box(cellRect),
      cellValueRect: box(cellValue),
      cellValueToCellHeightRatio: ratio
    };
  });
}

test('Heatmap puts inference methods in the copyable report, not graph controls', async ({ page }, testInfo) => {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const component = { type: 'heatmap', pageId: 'heatmapPage', exampleButtonId: 'heatmapLoadExample' };
  await openComponentFromWelcome(page, component, { first: true });
  await clickExpectedExampleButton(page, 'heatmapLoadExample');
  await waitForHeatmapCells(page);

  const graphControls = page.locator('#heatmapPage:not([hidden]) #heatmapGraphPanel');
  const methods = page.locator('#heatmapStatsContent pre[data-stats-report-block="methods"]');
  const inferenceHelp = page.locator('#heatmapInferenceHelp');
  const inferenceToggle = graphControls.locator('#heatmapShowSignificance');
  const inferenceOption = graphControls.locator('label:has(#heatmapShowSignificance)');
  const helpText = 'See Methods in Reporting and reproducibility for correlation test details.';
  await expect(inferenceOption).toHaveAttribute('title', helpText);
  await expect(inferenceToggle).toHaveAttribute('aria-describedby', 'heatmapInferenceHelp');
  await expect(inferenceHelp).toHaveClass(/visually-hidden/);
  await expect(inferenceHelp).toHaveText('See Methods in Reporting and reproducibility for correlation test details.');
  await expect(graphControls.locator('p#heatmapInferenceHelp')).toHaveCount(0);
  const spacing = await graphControls.evaluate(() => {
    const row = document.querySelector('#heatmapStatsFigureControls');
    const list = row?.parentElement;
    if(!row || !list) return null;
    const visible = Array.from(list.children).filter(child => {
      const style = getComputedStyle(child);
      const rect = child.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden'
        && style.position !== 'absolute' && rect.height > 0;
    });
    const previous = visible[visible.indexOf(row) - 1];
    return previous ? {
      marginTop: getComputedStyle(row).marginTop,
      rowGap: Number.parseFloat(getComputedStyle(list).rowGap),
      actualGap: row.getBoundingClientRect().top - previous.getBoundingClientRect().bottom
    } : null;
  });
  expect(spacing).not.toBeNull();
  expect(spacing.marginTop).toBe('0px');
  expect(spacing.actualGap).toBeCloseTo(spacing.rowGap, 1);
  await page.screenshot({ path: testInfo.outputPath('inference-help-layout.png') });
  await expect(graphControls).not.toContainText('Pearson tests H₀');
  await expect(methods).toContainText('Inference is off; no cell p-values or adjustments are shown.');

  await graphControls.locator('#heatmapShowSignificance').check();
  await expect(methods).toContainText('two-sided Student t approximation', { timeout: 30_000 });
  await expect(methods).toContainText('computable unique off-diagonal pairs');
  await expect(methods).toContainText('zero population correlation');
  await expect(methods).toContainText('available finite observations for each item pair');
});

function expectNear(actual, expected, tolerance, label) {
  expect(Number.isFinite(actual), `${label}: actual is not finite (${actual})`).toBe(true);
  expect(Number.isFinite(expected), `${label}: expected is not finite (${expected})`).toBe(true);
  expect(Math.abs(actual - expected), `${label}: ${actual} vs ${expected}`).toBeLessThanOrEqual(tolerance);
}

function expectOptionalNear(actual, expected, tolerance, label) {
  const actualFinite = Number.isFinite(actual);
  const expectedFinite = Number.isFinite(expected);
  expect(actualFinite, `${label}: presence changed`).toBe(expectedFinite);
  if(actualFinite){
    expectNear(actual, expected, tolerance, label);
  }
}

test('Heatmap example load works in two heatmap tabs', async ({ page }) => {
  test.setTimeout(120_000);
  const lifecycleOwnershipWarnings = [];
  page.on('console', msg => {
    const text = msg.text();
    if (text.includes('component lifecycle skipped without explicit tab id')) {
      lifecycleOwnershipWarnings.push(text);
    }
  });
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });

  await openComponentFromWelcome(
    page,
    { type: 'heatmap', pageId: 'heatmapPage', exampleButtonId: 'heatmapLoadExample' },
    { first: true }
  );
  await clickExpectedExampleButton(page, 'heatmapLoadExample');
  await waitForHeatmapCells(page);
  const first = await activeHeatmapStatus(page);
  expect(first.overlay).toBe(false);
  expect(first.cells).toBeGreaterThanOrEqual(9);
  const firstSignature = await captureHeatmapVisualSignature(page);

  const firstTabId = first.activeTabId;
  expect(firstTabId).toBeTruthy();

  await openComponentFromWelcome(
    page,
    { type: 'heatmap', pageId: 'heatmapPage', exampleButtonId: 'heatmapLoadExample' },
    { first: false }
  );
  await clickExpectedExampleButton(page, 'heatmapLoadExample');
  await waitForHeatmapCells(page);
  const second = await activeHeatmapStatus(page);
  expect(second.overlay).toBe(false);
  expect(second.cells).toBeGreaterThanOrEqual(9);

  await page.evaluate((tabId) => {
    document.querySelector(`#workspaceTabsList .workspace-tab[data-tab-id="${tabId}"]`)?.click();
  }, firstTabId);
  await page.waitForSelector('#heatmapPage:not([hidden])', { timeout: 20_000 });
  await waitForHeatmapCells(page);
  const restoredFirst = await activeHeatmapStatus(page);
  expect(restoredFirst.overlay).toBe(false);
  expect(restoredFirst.cells).toBeGreaterThanOrEqual(9);
  const restoredFirstSignature = await captureHeatmapVisualSignature(page);
  expectNear(restoredFirstSignature.rowFontPx, firstSignature.rowFontPx, 0.7, 'row font size');
  expectNear(restoredFirstSignature.columnFontPx, firstSignature.columnFontPx, 0.7, 'column font size');
  expectOptionalNear(restoredFirstSignature.cellFontPx, firstSignature.cellFontPx, 0.7, 'cell value font size');
  expectNear(restoredFirstSignature.rowRect.height, firstSignature.rowRect.height, 2, 'row label height');
  expectNear(restoredFirstSignature.columnRect.width, firstSignature.columnRect.width, 2, 'column label width');
  expectNear(restoredFirstSignature.cellRect.height, firstSignature.cellRect.height, 2, 'cell height');
  expect(restoredFirstSignature.cellValueRect === null, 'cell-value presence changed').toBe(firstSignature.cellValueRect === null);
  if(restoredFirstSignature.cellValueRect){
    expectNear(restoredFirstSignature.cellValueRect.height, firstSignature.cellValueRect.height, 2, 'cell value height');
  }
  expectOptionalNear(
    restoredFirstSignature.cellValueToCellHeightRatio,
    firstSignature.cellValueToCellHeightRatio,
    0.08,
    'cell value/cell height ratio'
  );
  expect(lifecycleOwnershipWarnings).toEqual([]);
});

test('Heatmap palette controls close when their tab deactivates', async ({ page }) => {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });

  const component = { type: 'heatmap', pageId: 'heatmapPage', exampleButtonId: 'heatmapLoadExample' };
  const cellSelector = '#heatmapPage:not([hidden]) #heatmapSvg [data-export-layer="heatmap-cells"] rect';
  const host = page.locator('.font-toolbar-host[data-font-toolbar-scope="heatmap"]');
  await openComponentFromWelcome(page, component, { first: true });
  await clickExpectedExampleButton(page, 'heatmapLoadExample');
  await waitForHeatmapCells(page);
  const firstTabId = (await activeHeatmapStatus(page)).activeTabId;

  await page.locator(cellSelector).first().click({ force: true });
  await expect(host.locator('.heatmap-palette-controls-panel')).toBeVisible();
  const firstPositiveColor = host.locator('input[data-heatmap-palette-key="positive"]');
  await firstPositiveColor.fill('#12ab34', { force: true });
  await page.waitForFunction(tabId => (
    window.Components?.heatmap?.__testHooks?.getSession?.(tabId)?.state?.palette?.positive === '#12ab34'
  ), firstTabId);

  await openComponentFromWelcome(page, component, { first: false });
  const secondTabId = (await activeHeatmapStatus(page)).activeTabId;
  const newTabState = await page.evaluate(tabId => {
    const tab = window.Main?.session?.workspaceState?.tabs?.find?.(entry => entry.id === tabId) || null;
    const session = window.Components?.heatmap?.__testHooks?.getSession?.(tabId) || null;
    return {
      payloadColors: tab?.payload?.config?.colors || null,
      sessionPalette: session?.state?.palette || null,
      runtimePalette: tab?.sharedState?.runtime?.heatmap?.palette || null,
      runtimeRecords: tab?.sharedState?.sessions || null
    };
  }, secondTabId);
  expect(newTabState.sessionPalette.positive, JSON.stringify(newTabState)).not.toBe('#12ab34');
  await clickExpectedExampleButton(page, 'heatmapLoadExample');
  await waitForHeatmapCells(page);
  expect(secondTabId).not.toBe(firstTabId);
  const paletteStillVisible = await page.evaluate(() => !!document.querySelector(
    '.font-toolbar-host[data-font-toolbar-scope="heatmap"].font-toolbar-host--visible'
  ));
  expect(paletteStillVisible).toBe(false);

  const colors = await page.evaluate(ids => ids.map(tabId => ({
    tabId,
    positive: window.Components?.heatmap?.__testHooks?.getSession?.(tabId)?.state?.palette?.positive || null
  })), [firstTabId, secondTabId]);
  expect(colors[0].positive).toBe('#12ab34');
  expect(colors[1].positive).not.toBe('#12ab34');
});

test('palette picker keeps the named scheme when its saved payload is stale', async ({ page }) => {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });

  const component = { type: 'heatmap', pageId: 'heatmapPage', exampleButtonId: 'heatmapLoadExample' };
  await openComponentFromWelcome(page, component, { first: true });
  await clickExpectedExampleButton(page, 'heatmapLoadExample');
  await waitForHeatmapCells(page);

  await page.evaluate(() => {
    const tab = window.Main.session.getActiveTab();
    tab.payload.config.colors = { negative: '#123456', zero: '#abcdef', positive: '#fedcba' };
    window.Shared.colorSchemes.refreshActiveTabVisuals('e2e-stale-heatmap-palette', {
      preferWorkspace: true
    });
  });

  const trigger = page.locator('#heatmapPage:not([hidden]) .color-scheme-picker__button').first();
  await trigger.click();
  const menu = trigger.locator('xpath=..').locator('.color-scheme-picker__menu');
  await menu.getByRole('option', { name: 'Plasma' }).click();

  await expect(trigger).toHaveAccessibleName('Palette: Plasma');
  await trigger.click();
  const reopenedMenu = trigger.locator('xpath=..').locator('.color-scheme-picker__menu');
  await expect(reopenedMenu.getByRole('option', { name: 'Plasma' })).toHaveAttribute('aria-selected', 'true');
  await expect(reopenedMenu.getByRole('option', { name: 'Custom' })).toHaveAttribute('aria-selected', 'false');
});

test('Heatmap ordinary value palette spans correlation, inactive history and cold archive', async ({page,browser,baseURL},testInfo) => {
  test.setTimeout(180_000);
  const viewport={width:1440,height:900};
  await page.setViewportSize(viewport);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  const component={type:'heatmap',pageId:'heatmapPage',exampleButtonId:'heatmapLoadExample'};
  const ready=(p,id)=>waitForComponentOwnerReady(p,'heatmap',{expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
  const svg=p=>p.locator('#heatmapPage:not([hidden]) #heatmapSvg');
  const panel=p=>p.locator('.font-toolbar-host[data-font-toolbar-scope="heatmap"] .heatmap-palette-controls-panel').last();
  const select=p=>p.locator('#heatmapPage:not([hidden]) .color-scheme-picker__button');
  const payload=(p,id)=>p.evaluate(id=>{
    const t=Main.session.workspaceState.tabs.find(tab=>tab.id===id);
    return {data:t.payload.data,colors:t.payload.config.colors,valueScale:t.payload.config.valueScale,stats:t.payload.stats,view:t.payload.config.view};
  },id);
  const scene=p=>svg(p).evaluate(node=>{
    const read=n=>{
      const bar=n.querySelector('[data-heatmap-color-scale-bar="1"]');
      const id=bar?.getAttribute('fill')?.match(/^url\(#(.+)\)$/)?.[1];
      const gradient=Array.from(n.querySelectorAll('linearGradient')).find(g=>g.id===id);
      return {
        cells:Array.from(n.querySelectorAll('[data-export-layer="heatmap-cells"] rect'),r=>r.getAttribute('fill')),
        stops:Array.from(gradient?.querySelectorAll('stop')||[],s=>[s.getAttribute('offset'),s.getAttribute('stop-color')]),
        ticks:Array.from(n.querySelectorAll('.heatmap-color-scale text'),t=>t.textContent)
      };
    };
    return {visible:read(node),exported:read(Components.heatmap.__testHooks.buildExportSvgFromSource(node))};
  });
  const activate=async(p,id)=>{await p.evaluate(id=>Main.tabs.activateTab(id),id);await ready(p,id);};
  const load=async first=>{
    await openComponentFromWelcome(page,component,{first,loadExample:true});
    const id=await page.evaluate(()=>Main.session.getActiveTab().id);
    await ready(page,id);return id;
  };
  const view=async(id,value)=>{
    await page.locator('#heatmapView').selectOption(value);
    await ready(page,id);
    await expect(svg(page)).toHaveAttribute('data-heatmap-model-type',value==='values'?'values':'correlation');
  };
  const openPalette=async p=>{
    await svg(p).locator('[data-heatmap-color-scale-bar="1"]').click();
    await expect(panel(p)).toBeVisible();
  };
  const choose=async(id,idRamp)=>{
    await select(page).click();
    await page.locator('#heatmapPage .color-scheme-picker__option[data-scheme-id="surface-'+idRamp+'"]').click();
    await expect.poll(async()=> (await payload(page,id)).colors.palette||'').toBe(idRamp);
    await ready(page,id);
  };
  const history=async(id,phase,expected)=>{
    expect(await page.evaluate(({id,phase})=>Shared.undoManager[phase]({tabId:id}),{id,phase})).toBe(true);
    await expect.poll(()=>payload(page,id)).toEqual(expected);
  };
  const a=await load(true), correlation=await scene(page);
  await view(a,'values');
  const before=await payload(page,a), beforeScene=await scene(page);
  expect(beforeScene.visible.cells.length).toBeGreaterThan(0);
  await openPalette(page);
  await expect(select(page)).toHaveAccessibleName('Palette: Color (normal)');
  await expect(panel(page).locator('input[data-heatmap-palette-key="positive"]')).toBeVisible();
  const stopCount=panel(page).locator('[data-quantitative-field="stopCount"]');
  await stopCount.fill('7');
  await page.evaluate(()=>Shared.colorSchemes.syncQuantitativeFields('heatmap',document));
  await expect(stopCount).toHaveValue('7');
  await stopCount.press('Tab');
  await ready(page,a);
  const expanded=await payload(page,a);
  expect(expanded.colors.palette).toHaveLength(7);
  expect(expanded.colors.scale.mode).toBe('signed');
  await history(a,'undo',before);await ready(page,a);
  expect(await scene(page)).toEqual(beforeScene);
  await openPalette(page);
  await panel(page).screenshot({path:testInfo.outputPath('custom-desktop.png')});
  await choose(a,'viridis');
  const signedViridis=await payload(page,a),signedViridisScene=await scene(page);
  expect(signedViridis.colors).toEqual({version:1,palette:'viridis',scale:{mode:'signed',min:null,max:null}});
  const signedScale=await page.evaluate(id=>Components.heatmap.__testHooks.getSession(id).cache.renderRuntime.lastResolvedValueScale,a);
  expect(signedScale).toMatchObject({domainMode:'signed',domainMin:-Math.max(-signedScale.min,signedScale.max),domainMax:Math.max(-signedScale.min,signedScale.max)});
  expect(signedViridisScene.exported).toEqual(signedViridisScene.visible);
  await openPalette(page);
  await panel(page).locator('[data-quantitative-field="mode"]').selectOption('linear');
  await ready(page,a);
  const viridis=await payload(page,a),viridisScene=await scene(page);
  expect(viridis.colors).toEqual({version:1,palette:'viridis',scale:{mode:'linear',min:null,max:null},correlation:{mode:'signed'}});
  expect(viridis.valueScale).toBeNull();
  expect(viridis.data).toEqual(before.data);
  expect(viridis.stats).toEqual(before.stats);
  expect(viridisScene.visible.cells).not.toEqual(beforeScene.visible.cells);
  expect(viridisScene.visible.stops.map(s=>s[1])).toEqual(['rgb(68,1,84)','rgb(59,82,139)','rgb(33,144,141)','rgb(93,200,99)','rgb(253,231,37)']);
  expect(viridisScene.exported).toEqual(viridisScene.visible);
  const scale=await page.evaluate(id=>Components.heatmap.__testHooks.getSession(id).cache.renderRuntime.lastResolvedValueScale,a);
  expect(scale).toMatchObject({domainMode:'linear',domainMin:scale.min,domainMax:scale.max});
  await openPalette(page);
  await expect(panel(page).locator('input[data-heatmap-palette-key="positive"]')).toBeHidden();
  await panel(page).screenshot({path:testInfo.outputPath('preset-desktop.png')});
  await history(a,'undo',signedViridis);await ready(page,a);expect(await scene(page)).toEqual(signedViridisScene);
  await history(a,'undo',before);await ready(page,a);expect(await scene(page)).toEqual(beforeScene);
  await history(a,'redo',signedViridis);await ready(page,a);expect(await scene(page)).toEqual(signedViridisScene);
  await history(a,'redo',viridis);await ready(page,a);expect(await scene(page)).toEqual(viridisScene);
  await view(a,'corr-columns');
  const mapped = await scene(page);
  expect(mapped.visible.cells).not.toEqual(correlation.visible.cells);
  expect(mapped.visible.stops).toEqual(viridisScene.visible.stops);
  expect(mapped.visible.ticks).toEqual(correlation.visible.ticks);
  expect(mapped.exported).toEqual(mapped.visible);
  await openPalette(page);
  await expect(panel(page).locator('[data-quantitative-field="mode"]')).toBeHidden();
  await expect(panel(page).locator('input[data-heatmap-palette-key="positive"]')).toBeHidden();
  await page.locator('#heatmapPage #heatmapAbsValues').check();
  await ready(page,a);
  const absolute = await scene(page);
  expect(absolute.visible.stops.map(stop=>stop[1])).toEqual(['rgb(33,144,141)','rgb(93,200,99)','rgb(253,231,37)']);
  expect(absolute.exported).toEqual(absolute.visible);
  expect(absolute.visible.cells).not.toEqual(mapped.visible.cells);
  expect(absolute.visible.ticks).toContain('0.25');
  await page.locator('#heatmapPage #heatmapAbsValues').uncheck();
  await ready(page,a);
  expect(await scene(page)).toEqual(mapped);
  await view(a,'values');await openPalette(page);await expect(select(page)).toHaveAccessibleName('Palette: Viridis');
  expect(await scene(page)).toEqual(viridisScene);
  const mode=panel(page).locator('[data-quantitative-field="mode"]');
  await mode.selectOption('centered');
  await ready(page,a);
  const center=panel(page).locator('[data-quantitative-field="center"]');
  await center.fill('1');
  await center.press('Tab');
  await ready(page,a);
  const centered=await payload(page,a);
  expect(centered.colors.scale).toEqual({mode:'centered',center:1,min:null,max:null});
  const centeredScene=await scene(page);
  expect(centeredScene.visible.stops).toEqual(viridisScene.visible.stops);
  expect(centeredScene.visible.cells).not.toEqual(viridisScene.visible.cells);
  await view(a,'corr-columns');
  expect(await scene(page)).toEqual(mapped);
  await view(a,'values');
  expect(await scene(page)).toEqual(centeredScene);
  await openPalette(page);
  await mode.selectOption('linear');
  await ready(page,a);
  expect(await payload(page,a)).toEqual(viridis);
  await page.setViewportSize({width:1000,height:800});
  await openPalette(page);
  await expect(select(page)).toBeInViewport();
  await select(page).focus();
  await select(page).press('ArrowDown');
  await page.screenshot({path:testInfo.outputPath('picker-narrow.png')});
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect.poll(async()=> (await payload(page,a)).colors.palette).toBe('plasma');
  await ready(page,a);
  const plasma=await payload(page,a),plasmaScene=await scene(page);
  await openPalette(page);
  await panel(page).screenshot({path:testInfo.outputPath('preset-narrow.png')});
  await page.setViewportSize(viewport);
  await ready(page,a);
  const b=await load(false);await view(b,'values');await openPalette(page);await choose(b,'magma');
  const peer=await payload(page,b),peerScene=await scene(page);
  expect(b).not.toBe(a);expect(peer.colors.palette).toBe('magma');
  await history(a,'undo',viridis);expect(await payload(page,b)).toEqual(peer);expect(await scene(page)).toEqual(peerScene);
  await history(a,'redo',plasma);expect(await payload(page,b)).toEqual(peer);expect(await scene(page)).toEqual(peerScene);
  await activate(page,a);expect(await scene(page)).toEqual(plasmaScene);
  for(const [payloadMode, stored, includeRenderCache] of [
    ['full', 'full', true], ['lite', 'lite', true], ['adaptive', 'full', false]
  ]){
    const archive = await buildWorkspaceArchive(page, {
      scope:'workspace', snapshotKind:'document-snapshot', compression:'STORE',
      payloadMode, includeRenderCacheInSnapshot: includeRenderCache
    });
    const parsed = summarizeArchiveMetadata(await parseWorkspaceArchive(page, archive.base64));
    const owners = parsed.tabs.filter(tab => tab.type === 'heatmap');
    expect(owners).toHaveLength(2);
    expect(owners.map(tab => tab.payloadMode)).toEqual([stored, stored]);
    expect(owners.map(tab => tab.hasRenderCache)).toEqual([includeRenderCache, includeRenderCache]);
    const fresh=await browser.newContext({baseURL,viewport});
    try{
      const p=await fresh.newPage();await installLocalCdnOverrides(p);await p.goto('/index.html');
      await openWorkspaceArchiveBuffer(p,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'heatmap'});
      await waitForDocumentOpenComplete(p);
      const ids=await p.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.type==='heatmap').map(t=>t.id));
      expect(ids).toHaveLength(2);
      await activate(p,ids[0]);expect(await payload(p,ids[0])).toEqual(plasma);expect(await scene(p)).toEqual(plasmaScene);
      const ownerPalette=(id)=>p.evaluate(id=>Components.heatmap.__testHooks.getSession(id).state.palette,id);
      expect(await ownerPalette(ids[0])).toEqual(plasma.colors);
      await openPalette(p);await expect(select(p)).toHaveAccessibleName('Palette: Plasma');
      await activate(p,ids[1]);expect(await payload(p,ids[1])).toEqual(peer);expect(await scene(p)).toEqual(peerScene);
      expect(await ownerPalette(ids[1])).toEqual(peer.colors);
      await openPalette(p);await expect(select(p)).toHaveAccessibleName('Palette: Magma');
      await activate(p,ids[0]);expect(await ownerPalette(ids[0])).toEqual(plasma.colors);
    }finally{await fresh.close();}
  }
});

test('Heatmap custom color picker commits one owner edit and cancels uncommitted input', async ({page}) => {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  await openComponentFromWelcome(page,{type:'heatmap',pageId:'heatmapPage',exampleButtonId:'heatmapLoadExample'},{first:true,loadExample:true});
  const id=await page.evaluate(()=>Main.session.getActiveTab().id);
  const ready=()=>waitForComponentOwnerReady(page,'heatmap',{expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
  await ready();
  const read=()=>page.evaluate(id=>{
    const tab=Main.session.workspaceState.tabs.find(t=>t.id===id);
    return {colors:tab.payload.config.colors,revision:tab.userRevision,owner:Components.heatmap.__testHooks.getSession(id).state.palette};
  },id);
  const bar=page.locator('#heatmapPage:not([hidden]) [data-heatmap-color-scale-bar="1"]');
  await bar.click();
  const input=page.locator('.heatmap-palette-controls-panel:visible input[data-heatmap-palette-key="positive"]');
  await expect(input).toBeVisible();
  const before=await read();
  await input.click();
  const picker=page.getByRole('dialog',{name:'Color picker'});
  const hex=picker.getByRole('textbox',{name:'Enter a hex color'});
  await hex.fill('#123456');
  await hex.fill('#654321');
  expect(await read()).toEqual(before);
  await hex.press('Enter');
  await expect.poll(async()=> (await read()).colors.positive.toLowerCase()).toBe('#654321');
  await ready();
  const after=await read();
  expect(after.colors).toEqual({...before.colors,positive:after.colors.positive});
  expect(after.owner).toEqual(after.colors);
  await hex.press('Escape');
  expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);
  await ready();
  expect((await read()).colors).toEqual(before.colors);
  expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),id)).toBe(true);
  await ready();
  expect((await read()).colors).toEqual(after.colors);
  await bar.click();
  await input.click();
  const committed=await read();
  await hex.fill('#abcdef');
  await hex.press('Escape');
  expect(await read()).toEqual(committed);
  await expect(input).toHaveValue('#654321');
});
