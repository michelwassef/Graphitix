'use strict';

const { test, expect } = require('@playwright/test');
const fs = require('node:fs/promises');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { selectReplicateMode, clickExampleButton } = require('../helpers/uiDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const { waitForOwnerReady } = require('../../test-support/readiness');
const { legendEntriesControls, legendLayoutControls, selectLegend, selectTitle } = require('../helpers/graphPresentationToolbar');

const CARTESIAN_COMPONENTS = [
  'box', 'scatter', 'line', 'hist', 'pca', 'roc', 'survival', 'pie'
].map(type => ({ type, pageId: `${type}Page`, plotId: `${type}Plot` }));

const roleSelect = (page, type, field) => page.locator(
  `[data-cartesian-axis-presentation-host="${type}"] [data-axis-presentation-field="${field}"]`
);

async function downloadOrdinarySvg(page, type, path) {
  await page.evaluate(() => { window.showSaveFilePicker = undefined; });
  const menu = page.locator(`#${type}Page:not([hidden]) #${type}ExportControls [data-action-key="download"]`);
  await menu.locator('button.export-select').click();
  const pending = page.waitForEvent('download');
  await menu.locator('[data-format="svg"]').click();
  const download = await pending;
  expect(download.suggestedFilename()).toMatch(/\.svg$/i);
  await download.saveAs(path);
  return fs.readFile(path, 'utf8');
}

async function readAxisRoles(page, component) {
  return page.locator(`#${component.plotId} [data-axis-presentation-role]`).evaluateAll(nodes => (
    nodes.map(node => ({
      role: node.dataset.axisPresentationRole,
      hidden: node.querySelector('[data-axis-presentation-layer="geometry"]')?.getAttribute('display') === 'none',
      transform: node.getAttribute('transform')
    }))
  ));
}

for (const {type,profile} of [
  {type:'line',profile:'raw'}, {type:'line',profile:'grouped'},
  {type:'scatter',profile:'grouped'}, {type:'line',profile:'summary'},
  {type:'scatter',profile:'summary'}
]) {
  test(`${type} ${profile}: ordinary legend membership preserves slots and owner archive`, async ({page},testInfo)=>{
    test.setTimeout(180000);
    const component={type,pageId:`${type}Page`,plotId:`${type}Plot`};
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1400,height:900});
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    await openComponentFromWelcome(page,component,{first:true,loadExample:true});
    let id=await page.evaluate(()=>Main.session.getActiveTab().id);
    const ready=()=>waitForOwnerReady(page,{type,expectedTabId:id,requireIdle:true,requirePublished:true});
    await ready();
    if(profile==='grouped'){
      await selectReplicateMode(page,type,'grouped');
      await clickExampleButton(page,type);
      await ready();
    }
    if(profile==='summary'){
      const matrix=type==='line'
        ? [['X','Same','','','Same','',''],[1,12,4,4,20,6,9],[2,14,4,4,22,6,9]]
        : [['Label','X','Same','','','Same','',''],['p',1,12,4,4,20,6,9],['q',2,14,4,4,22,6,9]];
      while(matrix.length<53) matrix.push(Array(matrix[0].length).fill(''));
      expect(await page.evaluate(async ({type,matrix})=>Main.tabs.createIndependentInputTab(
        Main.session.getActiveTab().id,{layout:type==='line'?'xy':'xy-labelled',datasets:2,
          format:{version:1,kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true}},
        {rows:matrix.length-1,matrix}),{type,matrix})).toBe(true);
      id=await page.evaluate(()=>Main.session.getActiveTab().id);
      await ready();
    }
    const root=page.locator(`#${type}Page:not([hidden])`);
    const show=root.locator(`#${type}ShowLegend`);
    const setShowLegend=async value=>{
      if(await show.isChecked()===value) return;
      const options=root.locator('.resizer-options-summary');
      if(!await show.isVisible()) await options.click({timeout:10000});
      await show.setChecked(value,{timeout:10000});
      if(await show.isVisible()) await options.click({timeout:10000});
      await ready();
    };
    await setShowLegend(true);
    await ready();
    const legendEntries=await legendEntriesControls(page,type);
    const details=legendEntries.details;
    const fields=legendEntries.fields;
    const capture=()=>page.evaluate(type=>{
      const tab=Main.session.getActiveTab();
      const svg=document.querySelector(`#${type}Page:not([hidden]) #${type}Svg`);
      return {data:tab.payload.data,membership:tab.payload.config.legendMembership??null,
        live:Components[type].getPayload({tabId:tab.id}).config.legendMembership??null,
        rows:[...svg.querySelectorAll('[data-legend-viewport-content="true"] > text')].map(node=>[node.textContent,node.getAttribute('y'),node.dataset.legendFontIndex]),
        controls:[...document.querySelectorAll('[data-legend-membership-controls] [data-legend-occurrence-id]')].map(node=>[node.dataset.legendOccurrenceId,node.value,node.disabled])};
    },type);
    const baseline=await capture();
    expect(baseline.rows.length).toBeGreaterThan(1);
    expect(baseline.controls.length).toBe(baseline.rows.length);
    expect(baseline.controls.every(([key,,disabled])=>key&&!disabled)).toBe(true);
    expect(new Set(baseline.controls.map(([key])=>key)).size).toBe(baseline.controls.length);
    const key=baseline.controls[0][0];
    await fields.first().selectOption('hidden');
    await ready();
    const hidden=await capture();
    expect(hidden.membership).toEqual({[key]:'hidden'});
    expect(hidden.live).toEqual(hidden.membership);
    expect(hidden.data).toEqual(baseline.data);
    expect(hidden.rows).toEqual(baseline.rows.slice(1));
    await page.screenshot({path:testInfo.outputPath('legend-membership-hidden.png')});
    for(let i=1;i<baseline.controls.length;i++){
      await fields.nth(i).selectOption('hidden');await ready();
    }
    expect((await capture()).rows).toEqual([]);
    await expect(fields.first()).toBeVisible();
    for(let i=1;i<baseline.controls.length;i++){
      await fields.nth(i).selectOption('');await ready();
    }
    expect(await capture()).toEqual(hidden);
    await fields.first().selectOption('absent');
    await ready();
    const absent=await capture();
    expect(absent.membership).toEqual({[key]:'absent'});
    expect(absent.rows.map(row=>row[0])).toEqual(hidden.rows.map(row=>row[0]));
    expect(absent.rows[0][1]).toBe(baseline.rows[0][1]);
    await setShowLegend(false);
    await ready();
    expect((await capture()).rows).toEqual([]);
    expect((await capture()).membership).toEqual(absent.membership);
    await expect(page.locator('.font-controls-panel')).toBeHidden();
    await setShowLegend(true);
    await ready();
    expect(await capture()).toEqual(absent);
    await legendEntriesControls(page,type);
    await fields.first().selectOption('hidden');
    await ready();
    expect(await capture()).toEqual(hidden);
    const first=id;
    await openComponentFromWelcome(page,component,{first:false,loadExample:true});
    id=await page.evaluate(()=>Main.session.getActiveTab().id);
    await ready();
    const peer=await capture();
    expect(peer.membership).toBeNull();
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),first)).toBe(true);
    expect(await capture()).toEqual(peer);
    await page.evaluate(id=>Main.tabs.activateTab(id,{reason:'legend-membership-owner'}),first);
    id=first;
    await ready();
    await legendEntriesControls(page,type);
    expect(await capture()).toEqual(absent);
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),first)).toBe(true);
    await ready();
    expect(await capture()).toEqual(hidden);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'legend-membership-archive'});
    await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:type});
    id=await page.evaluate(()=>Main.session.getActiveTab().id);
    await ready();
    await legendEntriesControls(page,type);
    expect(await capture()).toEqual(hidden);
    await page.setViewportSize({width:900,height:850});
    await legendEntriesControls(page,type);
    await fields.first().scrollIntoViewIfNeeded();
    await expect(fields.first()).toBeVisible();
    await page.screenshot({path:testInfo.outputPath('legend-membership-narrow.png')});
    await fields.first().selectOption('visible');await ready();
    expect((await capture()).membership).toEqual({[key]:'visible'});
    await fields.first().selectOption('');await ready();
    expect(await capture()).toEqual(baseline);
    // The occurrence list is also the authoring surface for typography;
    // it must work even when no corresponding SVG text node exists.
    await fields.first().selectOption('absent');await ready();
    const occurrenceSize=details.locator('[data-legend-font-field="fontSize"]').first();
    const occurrenceFont=()=>page.evaluate(key=>{
      const tab=Main.session.getActiveTab();
      const token=Shared.datasetPresentation.legendOccurrences.fontKey(key);
      return {accepted:tab.payload.config.fontStyles?.[token]??null,
        live:Components[tab.type].getPayload({tabId:tab.id}).config.fontStyles?.[token]??null};
    },key);
    await expect(occurrenceSize).toBeEnabled();
    await occurrenceSize.fill('24');await occurrenceSize.press('Tab');await ready();
    const occurrenceAuthored=await occurrenceFont();
    expect(occurrenceAuthored.accepted.fontSize).toBe('24pt');
    expect(occurrenceAuthored.live).toEqual(occurrenceAuthored.accepted);
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);await ready();
    expect((await occurrenceFont()).accepted).toBeNull();
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),id)).toBe(true);await ready();
    expect(await occurrenceFont()).toEqual(occurrenceAuthored);
    await fields.first().selectOption('');await ready();
    await occurrenceSize.fill('');await occurrenceSize.press('Tab');await ready();
    expect((await occurrenceFont()).accepted).toBeNull();
    expect(await capture()).toEqual(baseline);
    // Text intent is independent of membership. Two authored modes may
    // initially render identical text yet react differently to a source
    // rename. The full physical occurrence key survives that rename.
    const textDetails=details;
    const textRows=textDetails.locator('[data-legend-text-occurrence]');
    const textModes=textRows.locator('[data-legend-text-mode]');
    const sourceTitle=await textRows.first().locator('[data-legend-custom-text]').inputValue();
    await textModes.first().selectOption('custom');await ready();
    await textModes.nth(1).selectOption('source');await ready();
    const readText=()=>page.evaluate(()=>Main.session.getActiveTab().payload.config.legendText??null);
    const secondKey=baseline.controls[1][0];
    const preferences={[key]:{mode:'custom',text:sourceTitle},[secondKey]:{mode:'source'}};
    expect(await readText()).toEqual(preferences);
    const rename=()=>page.evaluate(({key,secondKey})=>{
      const tab=Main.session.getActiveTab(),hot=Shared.hot.getOwnedTable(tab);
      const evidence=Shared.datasetPresentation.legendOccurrences.ownerSource(tab).sourceEvidence;
      const physicalRoles=id=>Shared.linkedDatasets.parseXYSourceDatasetId(JSON.parse(id)[1])[3];
      const col=id=>evidence.columnIds.indexOf(physicalRoles(id)[0]);
      const visual=id=>Array.from({length:hot.countCols()},(_,index)=>index).find(index=>hot.toPhysicalColumn(index)===col(id));
      if(visual(key)===undefined || visual(secondKey)===undefined) throw new Error('Missing physical title anchor');
      hot.setDataAtCell([[0,visual(key),'Renamed first'],[0,visual(secondKey),'Renamed second']],'edit');
    },{key,secondKey});
    await rename();await ready();
    const renamed=await capture();
    expect(renamed.controls.map(row=>row[0])).toEqual(baseline.controls.map(row=>row[0]));
    expect(renamed.rows.slice(0,2).map(row=>row[0])).toEqual([sourceTitle,'Renamed second']);
    expect(await readText()).toEqual(preferences);
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);await ready();
    expect((await capture()).data).toEqual(baseline.data);
    expect(await readText()).toEqual(preferences);
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),id)).toBe(true);await ready();
    expect(await capture()).toEqual(renamed);
    const fontKey=occurrence=>page.evaluate(occurrence=>Shared.datasetPresentation.legendOccurrences.fontKey(occurrence),occurrence);
    const firstFontKey=await fontKey(key),secondFontKey=await fontKey(secondKey);
    const readTypography=()=>page.evaluate(type=>{
      const tab=Main.session.getActiveTab();
      const styles=config=>Object.fromEntries(Object.entries(config.fontStyles||{}).filter(([key])=>Shared.datasetPresentation.legendOccurrences.parseFontKey(key)));
      const nodes=document.querySelectorAll(`#${type}Page:not([hidden]) #${type}Svg [data-legend-viewport-content="true"] > text`);
      return {accepted:styles(tab.payload.config),live:styles(Components[type].getPayload({tabId:tab.id}).config),
        rows:[...nodes].map(node=>[node.dataset.fontKey,parseFloat(getComputedStyle(node).fontSize)])};
    },type);
    const beforeTypography=await readTypography();
    const fontTransactionState=()=>page.evaluate(type=>{
      const owner=Main.session.getActiveTab();
      return {payload:owner.payload,live:Components[type].getPayload({tabId:owner.id}).config.fontStyles??null,
        revision:owner.userRevision,version:owner.payloadVersion,renderCacheSignature:owner.renderCacheSignature,
        archiveRenderCacheSignature:owner.archiveRenderCacheSignature,previewSignature:owner.previewSignature,
        history:Shared.undoManager.getTabHistoryInfo({tabId:owner.id})};
    },type);
    expect(beforeTypography.rows.slice(0,2).map(row=>row[0])).toEqual([firstFontKey,secondFontKey]);
    // The legend entries dropdown overlays the chart; close it before selecting a graph label.
    await page.keyboard.press('Escape');
    await root.locator(`#${type}Svg [data-legend-viewport-content="true"] > text`).first().click();
    const fontPanel=page.locator('.font-controls-panel[data-open="1"]');
    await fontPanel.locator('.font-controls-panel__field--scope select').selectOption('selection');
    const size=fontPanel.locator('input[aria-label="Font size"]');
    const beforeRefusal=await fontTransactionState();
    const editRefusal=await size.evaluate(input=>{
      const session=Main.session,commit=session.commitTabPayload;
      let attempts=0;
      session.commitTabPayload=function(owner,payload,meta){
        if(meta?.reason==='font-style-change'){attempts++;return false;}
        return commit.apply(this,arguments);
      };
      try{
        input.value='36';input.dispatchEvent(new Event('change',{bubbles:true}));return attempts;
      }finally{session.commitTabPayload=commit;}
    });
    expect(editRefusal).toBe(1);
    expect(await fontTransactionState()).toEqual(beforeRefusal);
    expect(await readTypography()).toEqual(beforeTypography);
    await size.fill('36');await size.dispatchEvent('change');await page.keyboard.press('Escape');await ready();
    const authoredTypography=await readTypography();
    expect(Object.keys(authoredTypography.accepted)).toEqual([firstFontKey]);
    expect(authoredTypography.live).toEqual(authoredTypography.accepted);
    expect(authoredTypography.rows[0][1]).toBeGreaterThan(authoredTypography.rows[1][1]);
    const nonoverlap=await root.locator(`#${type}Svg [data-legend-viewport-content="true"] > text`).evaluateAll(nodes=>{
      const boxes=nodes.slice(0,2).map(node=>node.getBoundingClientRect());
      return boxes[0].bottom<=boxes[1].top+0.05 || boxes[0].right<=boxes[1].left+0.05;
    });
    expect(nonoverlap).toBe(true);
    const beforeHistoryRefusal=await fontTransactionState();
    const historyRefusal=await page.evaluate(id=>{
      const session=Main.session,commit=session.commitTabPayload;
      let attempts=0;
      session.commitTabPayload=function(owner,payload,meta){
        if(meta?.reason==='font-style-history'){attempts++;return false;}
        return commit.apply(this,arguments);
      };
      try{return {attemptsBefore:attempts,accepted:Shared.undoManager.undo({tabId:id}),attempts};}
      finally{session.commitTabPayload=commit;}
    },id);
    expect(historyRefusal).toEqual({attemptsBefore:0,accepted:false,attempts:1});
    expect(await fontTransactionState()).toEqual(beforeHistoryRefusal);
    expect(await readTypography()).toEqual(authoredTypography);
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);await ready();
    expect(await readTypography()).toEqual(beforeTypography);
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),id)).toBe(true);await ready();
    expect(await readTypography()).toEqual(authoredTypography);
    const typographyOwner=id;
    const typographyPeer=await page.evaluate(({id,type})=>Main.session.workspaceState.tabs.find(tab=>tab.id!==id&&tab.type===type)?.id,{id,type});
    expect(typographyPeer).toBeTruthy();
    await page.evaluate(id=>Main.tabs.activateTab(id,{reason:'legend-typography-peer'}),typographyPeer);
    id=typographyPeer;await ready();
    const peerFonts=await readTypography(),peerState=await capture();
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),typographyOwner)).toBe(true);
    expect(await readTypography()).toEqual(peerFonts);
    expect(await capture()).toEqual(peerState);
    await page.evaluate(id=>Main.tabs.activateTab(id,{reason:'legend-typography-owner'}),typographyOwner);
    id=typographyOwner;await ready();
    expect(await readTypography()).toEqual(beforeTypography);
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),id)).toBe(true);await ready();
    expect(await readTypography()).toEqual(authoredTypography);
    const textArchive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'legend-text-archive'});
    await openWorkspaceArchiveBuffer(page,Buffer.from(textArchive.base64,'base64'),{componentType:type});
    id=await page.evaluate(()=>Main.session.getActiveTab().id);await ready();
    await legendEntriesControls(page,type);
    const styledRenamed=await capture();
    expect(styledRenamed.data).toEqual(renamed.data);
    expect(styledRenamed.controls).toEqual(renamed.controls);
    expect(await readTypography()).toEqual(authoredTypography);
    expect(await readText()).toEqual(preferences);
    await textModes.first().selectOption('source');await ready();
    expect((await capture()).rows[0][0]).toBe('Renamed first');
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);await ready();
    expect(await capture()).toEqual(styledRenamed);
    expect(await readText()).toEqual(preferences);
    if(profile==='raw'||(profile==='grouped'&&type==='scatter')){
      // The same physical roles retain authored intent when an ordinary
      // linked source is detached into an independent owner lifetime.
      const owner=id;
      await legendEntriesControls(page,type);
      await fields.first().selectOption('visible');await ready();
      expect((await capture()).membership).toEqual({[key]:'visible'});
      await page.locator(`.workspace-tab[data-tab-id="${owner}"]`).click({button:'right'});
      await page.locator('#tabContextCreateLinked').click();
      await page.locator(`[data-linked-type="${type}"]`).click();
      await expect.poll(()=>page.evaluate(()=>Main.session.getActiveTab().id)).not.toBe(owner);
      await page.locator(`.workspace-tab[data-tab-id="${owner}"]`).click();
      id=owner;await ready();
      const linked=await page.evaluate(()=>Main.session.getActiveTab().datasetId);
      expect(linked).toBeTruthy();
      expect(await readText()).toEqual(preferences);
      await page.locator(`.workspace-tab[data-tab-id="${owner}"]`).click({button:'right'});
      await page.locator('#tabContextUnlink').click();await ready();
      const detached=await page.evaluate(type=>{
        const tab=Main.session.getActiveTab();
        return {datasetId:tab.datasetId??null,sourceId:tab.payload.sourceAxes.sourceId,
          accepted:tab.payload.config.legendText,live:Components[type].getPayload({tabId:tab.id}).config.legendText};
      },type);
      expect(detached.datasetId).toBeNull();
      expect(detached.sourceId).not.toBe(linked);
      const transferId=id=>{
        const token=JSON.parse(id),source=JSON.parse(token[1]);
        source[1]=detached.sourceId;token[1]=JSON.stringify(source);return JSON.stringify(token);
      };
      const transferred=Object.fromEntries(Object.entries(preferences).map(([id,value])=>[transferId(id),value]));
      expect(detached.accepted).toEqual(transferred);
      expect(detached.live).toEqual(transferred);
      await legendEntriesControls(page,type);
      const transferredState=await capture();
      expect(transferredState.rows).toEqual(styledRenamed.rows);
      const transferredTypography=await readTypography();
      const transferredFontKey=await fontKey(transferId(key));
      expect(transferredTypography.accepted).toEqual({[transferredFontKey]:authoredTypography.accepted[firstFontKey]});
      expect(transferredTypography.live).toEqual(transferredTypography.accepted);
      expect(transferredTypography.rows[0]).toEqual([transferredFontKey,authoredTypography.rows[0][1]]);
      expect(transferredState.controls.map(row=>row[0])).toEqual(baseline.controls.map(row=>transferId(row[0])));
      expect(transferredState.membership).toEqual({[transferId(key)]:'visible'});
      expect(transferredState.live).toEqual(transferredState.membership);
      await fields.first().selectOption('hidden');await ready();
      expect((await capture()).rows).toEqual(styledRenamed.rows.slice(1));
      expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);await ready();
      expect(await capture()).toEqual(transferredState);
    }
  });
}

for (const type of ['line', 'scatter', 'box', 'pca', 'hist', 'roc', 'survival', 'pie']) {
  test(`${type}: ordinary legend layout owns physical sample geometry and exact history`, async ({ page }, testInfo) => {
    test.setTimeout(180000);
    const component = { type, pageId: `${type}Page`, plotId: `${type}Plot` };
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, component, { first: true, loadExample: true });
    let id = await page.evaluate(() => Main.session.getActiveTab().id);
    const ready = () => waitForOwnerReady(page, { type, expectedTabId: id, requireIdle: true, requirePublished: true });
    await ready();
    if(type === 'scatter' || type === 'box'){
      await selectReplicateMode(page, type, 'grouped');
      await clickExampleButton(page, type);
      await ready();
    }
    if(type === 'box'){
      await page.locator('#boxGraphType').selectOption('strip');
      await ready();
    }
    const showLegend = page.locator(`#${type}Page:not([hidden]) #${type}ShowLegend`);
    if(!await showLegend.isChecked()) await showLegend.check({ timeout: 10000 });
    await ready();
    const legendLayout=await legendLayoutControls(page,type);
    const field = legendLayout.field;
    const capture = () => page.evaluate(type => {
      const tab = Main.session.getActiveTab();
      const svg = document.querySelector(`#${type}Page:not([hidden]) #${type}Svg`);
      const legend = svg.querySelector('[data-legend-viewport-content="true"]');
      const local = node => { const b = node.getBBox(); return [b.x, b.y, b.width, b.height]; };
      return { accepted: tab.payload.config.legendLayout ?? null,
        live: Components[type].getPayload({ tabId: tab.id }).config.legendLayout ?? null,
        data: tab.payload.data,
        legend: legend ? [...legend.querySelectorAll(':scope > text')].map(node => [node.textContent, ...local(node)]) : [],
        markers: legend ? [...legend.querySelectorAll(type === 'line' || type === 'box' ? '[data-legend-marker="1"]' : '[data-legend-swatch="1"]')].map(local) : [],
        observationWidths: type === 'box' ? [...svg.querySelectorAll('[data-export-layer="box-points"] circle')].map(node => node.getBBox().width) : [],
        plotRect: (() => { const data=svg.closest('.svgbox')?.dataset || {}; return [data.cartesianPlotX,data.cartesianPlotY,data.cartesianPlotWidth,data.cartesianPlotHeight]; })() };
    }, type);
    // Text getBBox can vary by ~0.01 px after a fresh browser layout. Keep
    // canonical data/settings exact and compare every measured dimension.
    const expectGeometry = (actual, expected) => {
      expect(actual.length).toBe(expected.length);
      actual.forEach((row, i) => {
        expect(row.length).toBe(expected[i].length);
        row.forEach((value, j) => {
          if(typeof value === 'number') expect(Math.abs(value - expected[i][j])).toBeLessThan(0.05);
          else expect(value).toBe(expected[i][j]);
        });
      });
    };
    const expectCapture = async expected => {
      const actual = await capture();
      for(const key of ['accepted', 'live', 'data']) expect(actual[key]).toEqual(expected[key]);
      for(const key of ['legend', 'markers']) expectGeometry(actual[key], expected[key]);
      expect(actual.plotRect).toEqual(expected.plotRect);
    };
    const before = await capture();
    expect(before.accepted).toBeNull();
    expect(before.legend.length).toBeGreaterThan(0);
    await field('sampleWidthPx').fill('32');
    await field('sampleWidthPx').press('Tab');
    await ready();
    await field('sampleGapPx').fill('16');
    await field('sampleGapPx').press('Shift+Tab');
    await ready();
    await legendLayout.openGroup('Spacing');
    await field('rowSpacingMode').selectOption('rowGapPx');await ready();
    await field('rowGapPx').fill('10');
    await field('rowGapPx').press('Tab');
    await ready();
    const spaced = await capture();
    expect(spaced.accepted).toEqual({ sampleWidthPx: 32, sampleGapPx: 16, rowGapPx: 10 });
    expect(spaced.live).toEqual(spaced.accepted);
    expect(spaced.legend).not.toEqual(before.legend);
    expect(spaced.plotRect).toEqual(before.plotRect);
    expect(spaced.data).toEqual(before.data);
    await legendLayout.openGroup('Samples');
    await field('matchMarkers').check();
    await ready();
    const matched = await capture();
    expect(matched.accepted).toEqual({ ...spaced.accepted, matchMarkers: true });
    expect(matched.live).toEqual(matched.accepted);
    expect(matched.plotRect).toEqual(before.plotRect);
    expect(matched.markers.length).toBeGreaterThan(0);
    if(type === 'box'){
      expect(matched.observationWidths.length).toBeGreaterThan(0);
      for(const marker of matched.markers) expect(matched.observationWidths.some(width=>Math.abs(width-marker[2])<0.05)).toBe(true);
    }
    await page.screenshot({ path: testInfo.outputPath('legend-layout-desktop.png') });
    const xml = await downloadOrdinarySvg(page, type, testInfo.outputPath('ordinary-legend.svg'));
    const exportedLegend = await page.evaluate(xml => {
      const svg = new DOMParser().parseFromString(xml, 'image/svg+xml');
      return [...svg.querySelectorAll('text')].map(node => node.textContent);
    }, xml);
    for (const [label] of matched.legend) expect(exportedLegend).toContain(label);
    expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id)).toBe(true);
    await ready();
    await expectCapture(spaced);
    expect(await page.evaluate(id => Shared.undoManager.redo({ tabId: id }), id)).toBe(true);
    await ready();
    await expectCapture(matched);
    const firstId = id;
    await openComponentFromWelcome(page, component, { first: false, loadExample: true });
    id = await page.evaluate(() => Main.session.getActiveTab().id);
    await ready();
    const peer = await capture();
    expect(peer.accepted).toBeNull();
    expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), firstId)).toBe(true);
    await expectCapture(peer);
    await page.evaluate(id => Main.tabs.activateTab(id, { reason: 'legend-layout-owner-check' }), firstId);
    id = firstId;
    await ready();
    await expectCapture(spaced);
    expect(await page.evaluate(id => Shared.undoManager.redo({ tabId: id }), id)).toBe(true);
    await ready();
    await expectCapture(matched);
    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', reason: 'legend-layout-archive' });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: type });
    id = await page.evaluate(() => Main.session.getActiveTab().id);
    await ready();
    await expectCapture(matched);
    await page.setViewportSize({ width: 900, height: 850 });
    const restoredLayout = await legendLayoutControls(page, type);
    const restoredField = restoredLayout.field;
    await expect(restoredField('sampleWidthPx')).toHaveValue('32');
    await expect(restoredField('sampleGapPx')).toHaveValue('16');
    await expect(restoredField('matchMarkers')).toBeChecked();
    await restoredLayout.openGroup('Spacing');
    await restoredField('rowGapPx').scrollIntoViewIfNeeded();
    await expect(restoredField('rowGapPx')).toBeVisible();
    await expect(restoredField('rowGapPx')).toHaveValue('10');
    const previewAndEditorVisible = () => restoredField('rowGapPx').evaluate((input, type) => {
      const svg = document.querySelector(`#${type}Page:not([hidden]) #${type}Svg`);
      const preview = svg?.closest('.workspace-plot-region') || svg?.closest('.diagram-area');
      const tray = input.closest('.ribbon-tray');
      const bounds = node => node.getBoundingClientRect();
      const visibleArea = (node, region) => {
        const a = bounds(node), b = bounds(region);
        return Math.max(0, Math.min(a.right, b.right, innerWidth) - Math.max(a.left, b.left, 0))
          * Math.max(0, Math.min(a.bottom, b.bottom, innerHeight) - Math.max(a.top, b.top, 0));
      };
      return !!svg && !!preview && !!tray && visibleArea(svg, preview) > 10000
        && visibleArea(input, tray) > 0 && bounds(input).top >= 0 && bounds(input).bottom <= innerHeight;
    }, type);
    await expect.poll(previewAndEditorVisible).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('legend-layout-narrow.png') });
    await restoredLayout.openGroup('Samples');
    await restoredField('matchMarkers').uncheck();
    await ready();
    await restoredField('sampleWidthPx').fill('');
    await restoredField('sampleWidthPx').press('Tab');
    await ready();
    await restoredField('sampleGapPx').fill('');
    await restoredField('sampleGapPx').press('Shift+Tab');
    await ready();
    await restoredLayout.openGroup('Spacing');
    await restoredField('rowGapPx').fill('');
    await restoredField('rowGapPx').press('Tab');
    await ready();
    const reset = await capture();
    expect(reset.accepted).toBeNull();
    expect(reset.live).toBeNull();
    expect(reset.data).toEqual(before.data);
  });

}

for (const {type} of CARTESIAN_COMPONENTS) {
  test(`${type}: ordinary independent scale bars retain owner history and archive`, async ({ page }, testInfo) => {
    test.setTimeout(180000);
    const component = { type, pageId: `${type}Page`, plotId: `${type}Plot` };
    const categorical = ['box','pie'].includes(type);
    const numericAxes = categorical ? ['y'] : ['x','y'];
    const selectedAxis = numericAxes[0];
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, component, { first: true, loadExample: true });
    if(type==='pie') await page.locator('#pieChartType').selectOption('stacked');
    let id = await page.evaluate(() => Main.session.getActiveTab().id);
    const ready = () => waitForOwnerReady(page, { type, expectedTabId: id, requireIdle: true, requirePublished: true });
    await ready();
    const host = page.locator(`[data-cartesian-axis-presentation-host="${type}"]`);
    const capture = () => page.evaluate(type => {
      const tab = Main.session.getActiveTab();
      const svg = document.querySelector(`#${type}Page:not([hidden]) #${type}Svg`);
      const parts = kind => [...svg.querySelectorAll(`[data-presentation-part="${kind}"]`)].map(node => ({
        axis: node.dataset.frameEdge, cap: getComputedStyle(node).strokeLinecap,
        coords: ['x1','y1','x2','y2'].map(key => Number(node.getAttribute(key)))
      }));
      return { accepted: tab.payload.config.axisPresentation2d,
        live: Components[type].getPayload({ tabId: tab.id }).config.axisPresentation2d,
        data: tab.payload.data, bars: parts('scale-bar'), caps: parts('scale-bar-cap') };
    }, type);
    await roleSelect(page, type, 'axisVisibility').selectOption('neither');
    const axisOptions = host.locator('[data-axis-presentation-options]');
    if (await axisOptions.getAttribute('open') === null) await axisOptions.locator('summary').click();
    await roleSelect(page, type, 'scaleBars').check();
    await ready();
    const both = await capture();
    expect(both.live).toEqual(both.accepted);
    expect(both.bars.map(bar => bar.axis)).toEqual(numericAxes);
    expect(both.caps).toHaveLength(numericAxes.length*2);
    if(categorical) await expect(roleSelect(page,type,'scaleBarAxes').locator('option[value="x"]')).toHaveAttribute('disabled','');
    await roleSelect(page, type, 'scaleBarAxes').selectOption(selectedAxis);
    await ready();
    const x = await capture();
    expect(x.live).toEqual(x.accepted);
    expect(x.bars.map(bar => bar.axis)).toEqual([selectedAxis]);
    expect(x.caps).toHaveLength(2);
    await roleSelect(page, type, 'scaleBarCaps').uncheck();
    await ready();
    const plain = await capture();
    expect(plain.live).toEqual(plain.accepted);
    expect(plain.accepted.scaleBars).toEqual({ enabled: true, axes: selectedAxis, endCaps: false });
    expect(plain.caps).toHaveLength(0);
    expect(plain.bars[0].cap).toBe('butt');
    expect(plain.data).toEqual(both.data);
    await page.screenshot({path:testInfo.outputPath('ordinary-scale-bars.png')});
    expect(await page.evaluate(id => Shared.undoManager.undo({tabId:id}),id)).toBe(true);
    await ready();
    expect(await capture()).toEqual(x);
    expect(await page.evaluate(id => Shared.undoManager.redo({tabId:id}),id)).toBe(true);
    await ready();
    expect(await capture()).toEqual(plain);
    const firstId = id;
    await openComponentFromWelcome(page, component, {first:false,loadExample:true});
    if(type==='pie') await page.locator('#pieChartType').selectOption('stacked');
    id = await page.evaluate(() => Main.session.getActiveTab().id);
    expect(id).not.toBe(firstId);
    await ready();
    const peer = await capture();
    expect(peer.accepted.scaleBars).toEqual({enabled:false});
    await page.evaluate(id => Main.tabs.activateTab(id,{reason:'scale-bar-owner-check'}),firstId);
    id = firstId;
    await ready();
    expect(await capture()).toEqual(plain);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'scale-bar-owner-archive'});
    await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:type});
    await waitForDocumentOpenComplete(page);
    id=await page.evaluate(() => Main.session.getActiveTab().id);
    await ready();
    expect(await capture()).toEqual(plain);
    await expect(roleSelect(page,type,'scaleBarAxes')).toHaveValue(selectedAxis);
    await expect(roleSelect(page,type,'scaleBarCaps')).not.toBeChecked();
    if (await axisOptions.getAttribute('open') === null) await axisOptions.locator('summary').click();
    await roleSelect(page,type,'scaleBarAxes').selectOption('both');
    await roleSelect(page,type,'scaleBarPositionMode').selectOption('manual');
    await roleSelect(page,type,'scaleBarX').fill('-24');
    await roleSelect(page,type,'scaleBarX').press('Tab');
    await roleSelect(page,type,'scaleBarY').fill('20');
    await roleSelect(page,type,'scaleBarY').press('Tab');
    await ready();
    const corner=await capture();
    expect(corner.accepted.scaleBars.position).toEqual({xPx:-24,yPx:20});
    expect(corner.live).toEqual(corner.accepted);
    expect(corner.bars).toHaveLength(numericAxes.length);
    if(!categorical) expect(corner.bars[0].coords.slice(0,2)).toEqual(corner.bars[1].coords.slice(0,2));
    expect(corner.data).toEqual(plain.data);
    await roleSelect(page,type,'scaleBarPositionMode').selectOption('auto');
    await ready();
    expect((await capture()).accepted.scaleBars.position).toBeUndefined();
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);
    await ready();
    expect(await capture()).toEqual(corner);
    const cornerArchive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'scale-bar-corner'});
    await openWorkspaceArchiveBuffer(page,Buffer.from(cornerArchive.base64,'base64'),{componentType:type});
    await waitForDocumentOpenComplete(page);
    id=await page.evaluate(()=>Main.session.getActiveTab().id);
    await ready();
    expect(await capture()).toEqual(corner);
    // Independent anchors remain physical; explicit lengths are data units.
    const rect=await page.evaluate(type=>{
      const svg=document.querySelector(`#${type}Page:not([hidden]) #${type}Svg`);
      return {x:Number(svg.dataset.cartesianPlotX),bottom:Number(svg.dataset.cartesianPlotY)+Number(svg.dataset.cartesianPlotHeight)};
    },type);
    if(await axisOptions.getAttribute('open')===null) await axisOptions.locator('summary').click();
    await roleSelect(page,type,'scaleBarPositionMode').selectOption('auto');
    if(!categorical) await roleSelect(page,type,'scaleBarXAnchorMode').selectOption('manual');
    await roleSelect(page,type,'scaleBarYAnchorMode').selectOption('manual');
    await ready();
    // Keep Y last so the history witness below always replays its origin.
    for(const [key,value] of Object.entries({...(!categorical?{XLength:1,XAnchorX:18,XAnchorY:20}:{}),YLength:1,YAnchorX:-22,YAnchorY:-8})){
      await roleSelect(page,type,'scaleBar'+key).fill(String(value));
      await roleSelect(page,type,'scaleBar'+key).press('Tab');
      await ready();
    }
    const independent=await capture();
    expect(independent.accepted.scaleBars.bars).toEqual({...(!categorical?{x:{anchor:{xPx:18,yPx:20},length:1}}:{}),y:{anchor:{xPx:-22,yPx:-8},length:1}});
    expect(independent.live).toEqual(independent.accepted);
    expect(independent.data).toEqual(plain.data);
    expect(independent.bars).toHaveLength(numericAxes.length);
    if(!categorical) expect(independent.bars.find(bar=>bar.axis==='x').coords.slice(0,2)).toEqual([rect.x+18,rect.bottom+20]);
    expect(independent.bars.find(bar=>bar.axis==='y').coords.slice(0,2)).toEqual([rect.x-22,rect.bottom-8]);
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);
    await ready();
    expect((await capture()).accepted.scaleBars.bars.y.anchor.yPx).not.toBe(-8);
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),id)).toBe(true);
    await ready();
    expect(await capture()).toEqual(independent);
    const independentArchive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'scale-bar-independent-anchors'});
    await openWorkspaceArchiveBuffer(page,Buffer.from(independentArchive.base64,'base64'),{componentType:type});
    await waitForDocumentOpenComplete(page);
    id=await page.evaluate(()=>Main.session.getActiveTab().id);
    await ready();
    expect(await capture()).toEqual(independent);
    const xml = await downloadOrdinarySvg(page,type,testInfo.outputPath('independent-scale-bars.svg'));
    const exportedLines = await page.evaluate(xml => {
      const svg = new DOMParser().parseFromString(xml,'image/svg+xml');
      return [...svg.querySelectorAll('line')].map(node => ['x1','y1','x2','y2'].map(key => Number(node.getAttribute(key))));
    },xml);
    // The static exporter removes interactive metadata and rounds logical
    // coordinates to three decimals, retaining the physical projection group.
    for(const bar of independent.bars) expect(exportedLines).toContainEqual(bar.coords.map(value=>Number(value.toFixed(3))));
    if(type==='line' || type==='scatter'){
      if(await axisOptions.getAttribute('open')===null) await axisOptions.locator('summary').click();
      await roleSelect(page,type,'scaleBarXLength').fill('1000000000');
      await roleSelect(page,type,'scaleBarXLength').press('Tab');
      await ready();
      const oversized=await capture();
      expect(oversized.accepted.scaleBars.bars.x.length).toBe(1000000000);
      expect(oversized.bars.some(bar=>bar.axis==='x')).toBe(false);
      await expect(host.locator('[data-scale-bar-render-status-message="x"]')).toContainText('exceeds the plot span');
      expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);
      await ready();
      expect(await capture()).toEqual(independent);
      await expect(host.locator('[data-scale-bar-render-status-message="x"]')).toContainText('Drawn in the current graph');
    }
  });
}

for (const type of ['line', 'scatter']) {
  test(`${type}: title movement restores exact ordinary owner position`, async ({ page }) => {
    test.setTimeout(180000);
    const component = { type, pageId: `${type}Page`, plotId: `${type}Plot` };
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, component, { first: true, loadExample: true });
    let id = await page.evaluate(() => Main.session.getActiveTab().id);
    const ready = () => waitForOwnerReady(page, { type, expectedTabId: id, requireIdle: true, requirePublished: true });
    await ready();
    const capture = () => page.evaluate(type => {
      const tab = Main.session.getActiveTab();
      const svg = document.querySelector(`#${type}Page:not([hidden]) #${type}Svg`);
      const positions = config => config.labelPositions;
      return {
        accepted: positions(tab.payload.config),
        live: positions(Components[type].getPayload({ tabId: tab.id }).config),
        data: tab.payload.data,
        geometry: ['graphTitle', 'xTitle', 'yTitle'].map(role => {
          const node = svg.querySelector(`[data-font-role="${role}"]`);
          return ['x', 'y', 'transform'].map(key => node.getAttribute(key));
        })
      };
    }, type);
    const before = await capture();
    expect(before.live).toEqual(before.accepted);
    expect(before.accepted.xLabel).toBeNull();
    const label = page.locator(`#${type}Page:not([hidden]) #${type}Svg [data-font-role="xTitle"]`);
    await expect(label).toBeVisible();
    await label.press('ArrowDown');
    await ready();
    const after = await capture();
    expect(after.live).toEqual(after.accepted);
    expect(after.accepted.xLabel).not.toBeNull();
    expect(after.geometry[1]).not.toEqual(before.geometry[1]);
    expect(after.data).toEqual(before.data);
    expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id)).toBe(true);
    await ready();
    expect(await capture()).toEqual(before);
    expect(await page.evaluate(id => Shared.undoManager.redo({ tabId: id }), id)).toBe(true);
    await ready();
    expect(await capture()).toEqual(after);
    const firstId = id;
    await openComponentFromWelcome(page, component, { first: false, loadExample: true });
    id = await page.evaluate(() => Main.session.getActiveTab().id);
    expect(id).not.toBe(firstId);
    await ready();
    const peer = await capture();
    expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), firstId)).toBe(true);
    expect(await capture()).toEqual(peer);
    await page.evaluate(id => Main.tabs.activateTab(id, { reason: 'title-position-owner-check' }), firstId);
    id = firstId;
    await ready();
    expect(await capture()).toEqual(before);
    expect(await page.evaluate(id => Shared.undoManager.redo({ tabId: id }), id)).toBe(true);
    await ready();
    expect(await capture()).toEqual(after);
    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', reason: 'title-position-archive' });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: type });
    id = await page.evaluate(() => Main.session.getActiveTab().id);
    await ready();
    expect(await capture()).toEqual(after);
    await label.press('ArrowDown');
    await ready();
    const reopenedEdit = await capture();
    expect(reopenedEdit.accepted.xLabel).not.toEqual(after.accepted.xLabel);
    expect(reopenedEdit.live).toEqual(reopenedEdit.accepted);
    expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id)).toBe(true);
    await ready();
    expect(await capture()).toEqual(after);
    const panel=await selectTitle(page,type);
    const field=(role,key)=>panel.locator(`[data-title-position-role="${role}"][data-title-position-field="${key}"]`);
    await field('xLabel','mode').selectOption('outer-edge');
    await field('xLabel','distance').fill('32.64');
    await field('xLabel','distance').press('Tab');
    await ready();
    const physical=await capture();
    expect(physical.live).toEqual(physical.accepted);
    expect(physical.accepted.xLabel).toEqual({mode:'distance',reference:'outer-edge',distancePx:32.64});
    expect(physical.data).toEqual(before.data);
    await field('xLabel','mode').selectOption('auto');
    await ready();
    expect((await capture()).accepted.xLabel).toBeNull();
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);
    await ready();
    expect(await capture()).toEqual(physical);
  });
}

for (const type of ['line', 'scatter', 'box', 'hist', 'survival', 'roc', 'pie', 'pca']) {
  test(`${type}: legend movement preserves automatic position and inactive owner history`, async ({ page }) => {
    test.setTimeout(180000);
    const component = { type, pageId: `${type}Page`, plotId: `${type}Plot` };
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, component, { first: true, loadExample: true });
    let id = await page.evaluate(() => Main.session.getActiveTab().id);
    const ready = () => waitForOwnerReady(page, { type, expectedTabId: id, requireIdle: true, requirePublished: true });
    await ready();
    if(['line','scatter','box'].includes(type)){
      await selectReplicateMode(page,type,'grouped');
      await clickExampleButton(page,type);
      await ready();
    }
    const root = page.locator(`#${type}Page:not([hidden])`);
    const show = root.locator(`#${type}ShowLegend`);
    if(!await show.isChecked()){
      const options = root.locator('.resizer-options-summary');
      if(!await show.isVisible()) await options.click();
      await show.check();
      if(await show.isVisible()) await options.click();
    }
    await ready();
    const legend = root.locator(`#${type}Svg [data-keyboard-movable="legend"]`);
    await expect(legend).toBeVisible();
    const capture = () => page.evaluate(type => {
      const tab = Main.session.getActiveTab();
      const group = document.querySelector(`#${type}Page:not([hidden]) #${type}Svg [data-keyboard-movable="legend"]`);
      return {accepted:tab.payload.config.labelPositions,live:Components[type].getPayload({tabId:tab.id}).config.labelPositions,
        data:tab.payload.data,geometry:group?.getAttribute('transform')??null};
    },type);
    const before = await capture();
    expect(before.live).toEqual(before.accepted);
    expect(before.accepted.legend).toBeNull();
    await legend.press('ArrowLeft');
    await ready();
    const moved = await capture();
    expect(moved.live).toEqual(moved.accepted);
    expect(moved.accepted.legend).not.toBeNull();
    expect(moved.geometry).not.toEqual(before.geometry);
    expect(moved.data).toEqual(before.data);
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);
    await ready();
    expect(await capture()).toEqual(before);
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),id)).toBe(true);
    await ready();
    expect(await capture()).toEqual(moved);
    const firstId=id;
    await openComponentFromWelcome(page,component,{first:false,loadExample:true});
    id=await page.evaluate(()=>Main.session.getActiveTab().id);
    await ready();
    const peer=await capture();
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),firstId)).toBe(true);
    expect(await capture()).toEqual(peer);
    await page.evaluate(id=>Main.tabs.activateTab(id,{reason:'legend-position-owner-check'}),firstId);
    id=firstId;
    await ready();
    expect(await capture()).toEqual(before);
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),id)).toBe(true);
    await ready();
    expect(await capture()).toEqual(moved);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'legend-position-archive'});
    await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:type});
    id=await page.evaluate(()=>Main.session.getActiveTab().id);
    await ready();
    expect(await capture()).toEqual(moved);
    await legend.press('ArrowDown');
    await ready();
    const reopenedEdit=await capture();
    expect(reopenedEdit.accepted.legend).not.toEqual(moved.accepted.legend);
    expect(reopenedEdit.live).toEqual(reopenedEdit.accepted);
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);
    await ready();
    expect(await capture()).toEqual(moved);
    const refusal=await legend.evaluate((group,type)=>{
      const session=Main.session,commit=session.commitTabPayload;
      let attempts=0;
      session.commitTabPayload=function(owner,payload,meta){
        if(meta?.reason===type+'-legend-position'){
          attempts++;
          return false;
        }
        return commit.apply(this,arguments);
      };
      try{
        group.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));
        return attempts;
      }finally{session.commitTabPayload=commit;}
    },type);
    expect(refusal).toBe(1);
    await ready();
    expect(await capture()).toEqual(moved);
  });
}

for (const component of CARTESIAN_COMPONENTS) {
  test(`${component.type}: 2D axis options survive redraw, hide axes and offset only their own roles`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, component, { first: true, loadExample: true });
    if (component.type === 'pie') {
      await page.locator('#pieChartType').selectOption('stacked');
    }
    await waitForComponentOwnerReady(page, component.type, { requireIdle: true, requireMountedRoot: true });

    // Inkscape must select a whole axis, including its endpoint ticks.
    const strokes = await page.locator(`#${component.plotId} svg`).evaluate(svg => {
      const xml = window.Shared.exporter.svgElementToXml(svg, 'axis-strokes');
      const exported = new DOMParser().parseFromString(xml, 'image/svg+xml');
      const paths = [...exported.querySelectorAll('path[stroke-linecap="square"][fill="none"]')];
      return [...svg.querySelectorAll('[data-axis-presentation-layer="geometry"]')].map(layer => {
        const lines = [...layer.querySelectorAll('line:not([stroke="transparent"]):not([data-axis-minor-tick])')];
        const coordinates = lines.flatMap(line => ['x1','y1','x2','y2'].map(key =>
          Number(Number(line.getAttribute(key)).toFixed(3))));
        return lines.length > 1 && lines.every(line => getComputedStyle(line).strokeLinecap === 'square')
          && paths.some(path => {
            const values = path.getAttribute('d').split(/[ML ]/).filter(Boolean).map(Number);
            return values.length === coordinates.length && values.every((v, i) => v === coordinates[i]);
          });
      });
    });
    expect(strokes).toEqual([true, true]);
    if (component.type === 'hist') {
      const rail = page.locator('#histPlot [data-axis-presentation-role="y"] line[data-axis-control]').first();
      const measure = () => rail.evaluate(axis => {
        const layer = axis.parentNode;
        const tick = layer.querySelector('line[data-hist-axis-style-target]');
        const width = Number(axis.getAttribute('stroke-width'));
        const tip = Number(tick.getAttribute('x1')) - Number(tick.getAttribute('stroke-width')) / 2;
        const svg = axis.ownerSVGElement;
        const axes = [...svg.querySelectorAll('[data-axis-presentation-layer="geometry"] line:not([stroke="transparent"])')]
          .map(line => ['x1', 'y1', 'x2', 'y2'].map(key => line.getAttribute(key)));
        const bars = [...svg.querySelectorAll('path[data-hist-bar]')].map(path => path.getAttribute('d'));
        return { width, gap: tip - Number(layer.querySelector('text').getAttribute('x')), axes, bars };
      });
      const initial = await measure();
      expect(initial.width).toBe(1);
      expect(initial.bars).toHaveLength(2);
      expect(initial.gap).toBeGreaterThan(0);
      const bounds = await rail.boundingBox();
      await page.mouse.click(bounds.x, bounds.y + bounds.height / 3);
      await page.locator('[title*="edit axis line color"]:visible').click();
      const thickness = page.getByLabel('Thickness', { exact: true }).filter({ visible: true });
      await thickness.fill('6');
      await thickness.press('Enter');
      await page.keyboard.press('Escape');
      const thick = { ...initial, width: 6 };
      await expect.poll(measure).toEqual(thick);
      for (const action of ['undo', 'redo']) {
        expect(await page.evaluate(key => window.Shared.undoManager[key]({
          tabId: window.Main.session.getActiveTab().id
        }), action)).toBe(true);
        await expect.poll(measure).toEqual(action === 'undo' ? initial : thick);
      }
    }

    const frame = roleSelect(page, component.type, 'frameStyle');
    const visibility = roleSelect(page, component.type, 'axisVisibility');
    await expect(frame).toBeVisible();
    await frame.selectOption('mirrored');
    await visibility.selectOption('neither');
    await expect.poll(() => readAxisRoles(page, component)).toEqual([
      expect.objectContaining({ role: 'x', hidden: true }),
      expect.objectContaining({ role: 'y', hidden: true })
    ]);
    const titleMetrics = await page.locator(`#${component.plotId} svg`).evaluate(svg =>
      [...svg.querySelectorAll('[data-font-role="xTitle"], [data-font-role="yTitle"]')]
        .filter(node => node.textContent.trim())
        .map(node => {
          const box = node.getBBox();
          return { text: node.textContent.trim(), width: box.width, height: box.height,
            hiddenByAxis: !!node.closest('[data-axis-presentation-layer="geometry"]') };
        })
    );
    expect(titleMetrics.length).toBeGreaterThan(0);
    expect(titleMetrics.every(title => title.width > 0 && title.height > 0 && !title.hiddenByAxis), JSON.stringify(titleMetrics)).toBe(true);
    const plotSvg=page.locator(`#${component.plotId} svg`);
    await plotSvg.screenshot({path:testInfo.outputPath(`${component.type}-hidden-axes-desktop.png`)});
    if (component.type === 'line') {
      const dataPaths = await page.locator('#linePlot svg').evaluate(svg =>
        [...svg.querySelectorAll('path[data-series]')].filter(path =>
          !path.closest('[data-axis-presentation-role]') && !!path.getAttribute('d')
        ).length
      );
      expect(dataPaths).toBeGreaterThan(0);
    }
    await frame.selectOption('offset');
    await expect.poll(() => readAxisRoles(page, component)).toEqual([
      expect.objectContaining({ role: 'x', hidden: true, transform: 'translate(0 10)' }),
      expect.objectContaining({ role: 'y', hidden: true, transform: 'translate(-10 0)' })
    ]);
    const config = await page.evaluate(type => window.Components[type].getPayload()?.config?.axisPresentation2d, component.type);
    expect(config).toMatchObject({ version: 1, frameStyle: 'offset', axisVisibility: 'neither' });
    await page.setViewportSize({width:390,height:844});
    await waitForComponentOwnerReady(page, component.type, { requireIdle: true, requireMountedRoot: true });
    const narrowTitleMetrics=await plotSvg.evaluate(svg=>
      [...svg.querySelectorAll('[data-font-role="xTitle"], [data-font-role="yTitle"]')]
        .filter(node=>node.textContent.trim())
        .map(node=>{const box=node.getBBox();return {width:box.width,height:box.height,hiddenByAxis:!!node.closest('[data-axis-presentation-layer="geometry"]')};})
    );
    expect(narrowTitleMetrics.length).toBeGreaterThan(0);
    expect(narrowTitleMetrics.every(title=>title.width>0&&title.height>0&&!title.hiddenByAxis),JSON.stringify(narrowTitleMetrics)).toBe(true);
    await plotSvg.screenshot({path:testInfo.outputPath(`${component.type}-hidden-axes-narrow.png`)});
  });
}

test('Line: restored .graph retains both the controls and axis geometry', async ({ page }) => {
  test.setTimeout(120_000);
  const component = { type: 'line', pageId: 'linePage', plotId: 'linePlot' };
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, component, { first: true, loadExample: true });
  await roleSelect(page, 'line', 'frameStyle').selectOption('inward');
  await roleSelect(page, 'line', 'axisVisibility').selectOption('x');
  await waitForComponentOwnerReady(page, 'line', { requireIdle: true, requireMountedRoot: true });
  const before = await page.evaluate(() => window.Components.line.getPayload()?.config?.axisPresentation2d);
  expect(before).toMatchObject({ frameStyle: 'inward', axisVisibility: 'x' });
  const archive = await buildWorkspaceArchive(page, { scope: 'workspace', reason: 'e2e-cartesian-presentation' });
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'line' });
  await waitForComponentOwnerReady(page, 'line', { requireIdle: true, requireMountedRoot: true });
  await expect(roleSelect(page, 'line', 'frameStyle')).toHaveValue('inward');
  await expect(roleSelect(page, 'line', 'axisVisibility')).toHaveValue('x');
  expect(await page.evaluate(() => window.Components.line.getPayload()?.config?.axisPresentation2d)).toEqual(before);
  const roles = await readAxisRoles(page, component);
  expect(roles).toEqual([
    expect.objectContaining({ role: 'x', hidden: false }),
    expect.objectContaining({ role: 'y', hidden: true })
  ]);
});

for (const type of ['line', 'scatter']) {
  test(`${type}: large axis offset must not invent saved axis-title positions`, async ({ page }) => {
    test.setTimeout(120_000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, { type, pageId: `${type}Page`, plotId: `${type}Plot` },
      { first: true, loadExample: true });
    await waitForComponentOwnerReady(page, type, { requireIdle: true, requireMountedRoot: true });
    const frame = roleSelect(page, type, 'frameStyle');
    await frame.selectOption('offset');
    const host = page.locator(`[data-cartesian-axis-presentation-host="${type}"]`);
    const details = host.locator('[data-axis-presentation-options]');
    if ((await details.getAttribute('open')) === null) await details.locator('summary').click();
    const gap = host.locator('[data-axis-presentation-field="gapPx"]');
    await gap.fill('48');
    await gap.dispatchEvent('change');
    await expect.poll(async () => page.evaluate(component => {
      const value = window.Components[component]?.getPayload?.()?.config;
      const roles = document.querySelectorAll(`#${component}Plot [data-axis-presentation-role]`);
      const labelPositions = value?.labelPositions;
      return {
        xOffset: roles[0]?.getAttribute('transform'),
        yOffset: roles[1]?.getAttribute('transform'),
        xPosition: labelPositions?.xLabel ?? null,
        yPosition: labelPositions?.yLabel ?? null
      };
    }, type)).toEqual({
      xOffset: 'translate(0 48)', yOffset: 'translate(-48 0)',
      xPosition: null, yPosition: null
    });
    const titleOverlap = await page.locator(`#${type}Plot svg`).evaluate(svg => {
      const intersects = (a, b) => a.left < b.right && a.right > b.left
        && a.top < b.bottom && a.bottom > b.top;
      for (const [titleRole, tickRole] of [['xTitle', 'xTick'], ['yTitle', 'yTick']]) {
        const title = svg.querySelector(`[data-font-role="${titleRole}"]`);
        if (!title) continue;
        const titleRect = title.getBoundingClientRect();
        for (const tick of svg.querySelectorAll(`[data-font-role="${tickRole}"]`)) {
          if (intersects(titleRect, tick.getBoundingClientRect())) return true;
        }
      }
      return false;
    });
    expect(titleOverlap).toBe(false);
  });
}

// The settings must be owned by the original tab, even when the second tab is
// created from a payload that predates axisPresentation2d. In particular Pie
// must never hydrate a replacement payload from another tab's control mirror.
for (const type of ['box', 'line', 'pie']) {
  test(`${type}: a new same-type tab starts independently and both owners survive switching`, async ({ page }) => {
    test.setTimeout(150_000);
    const component = { type, pageId: `${type}Page`, plotId: `${type}Plot` };
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, component, { first: true, loadExample: true });
    if (type === 'pie') await page.locator('#pieChartType').selectOption('stacked');
    await waitForComponentOwnerReady(page, type, { requireMountedRoot: true });

    const frame = roleSelect(page, type, 'frameStyle');
    const visibility = roleSelect(page, type, 'axisVisibility');
    const firstId = await page.evaluate(() => window.Main.session.workspaceState.activeTabId);
    await frame.selectOption('mirrored');
    await visibility.selectOption('x');
    await expect.poll(() => page.evaluate(t => window.Components[t].getPayload()?.config?.axisPresentation2d, type))
      .toMatchObject({ frameStyle: 'mirrored', axisVisibility: 'x' });

    await openComponentFromWelcome(page, component, { first: false, loadExample: true });
    if (type === 'pie') await page.locator('#pieChartType').selectOption('stacked');
    await waitForComponentOwnerReady(page, type, { requireMountedRoot: true });
    const secondId = await page.evaluate(() => window.Main.session.workspaceState.activeTabId);
    expect(secondId).not.toBe(firstId);

    // A fresh Pie/Box/Line must not inherit the prior owner's mirrored frame
    // or X-only visibility, even if the newly loaded payload omits these keys.
    await expect(frame).not.toHaveValue('mirrored');
    await expect(visibility).toHaveValue('both');
    await frame.selectOption('offset');
    await visibility.selectOption('neither');
    await expect.poll(() => page.evaluate(t => window.Components[t].getPayload()?.config?.axisPresentation2d, type))
      .toMatchObject({ frameStyle: 'offset', axisVisibility: 'neither' });

    for (const [tabId, expectedFrame, expectedVisibility] of [
      [firstId, 'mirrored', 'x'], [secondId, 'offset', 'neither'],
      [firstId, 'mirrored', 'x'], [secondId, 'offset', 'neither']
    ]) {
      await page.evaluate(id => window.Main.tabs.activateTab(id, { reason: 'cartesian-axis-owner-isolation' }), tabId);
      await waitForComponentOwnerReady(page, type, { requireMountedRoot: true });
      await expect(frame).toHaveValue(expectedFrame);
      await expect(visibility).toHaveValue(expectedVisibility);
      await expect.poll(() => page.evaluate(t => window.Components[t].getPayload()?.config?.axisPresentation2d, type))
        .toMatchObject({ frameStyle: expectedFrame, axisVisibility: expectedVisibility });
    }
  });
}

// The shared editor is used by every 2D Cartesian component. Its layout must
// stay compact in ordinary control panels and remain readable when they narrow.
test('Shared 2D axis controls: inline labels and responsive field-pair reflow', async ({ page }) => {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect.poll(() => page.evaluate(() => !!window.Shared?.cartesianAxisPresentationControls)).toBe(true);

  await page.evaluate(() => {
    const panel = document.createElement('div');
    panel.className = 'config-panel';
    panel.innerHTML = '<fieldset><div class="cartesian-axis-presentation" id="axis-reflow-fixture"></div></fieldset>';
    document.body.append(panel);
    const host = document.querySelector('#axis-reflow-fixture');
    window.Shared.cartesianAxisPresentationControls.project(host, {
      frameStyle: 'mirrored', axisVisibility: 'x'
    });
  });

  for (const [width, pairOnOneRow, inlineLabels] of [
    [540, true, true], [320, false, true], [180, false, false]
  ]) {
    const geometry = await page.evaluate(nextWidth => {
      const host = document.querySelector('#axis-reflow-fixture');
      host.style.width = `${nextWidth}px`;
        const fields = [...host.querySelectorAll('.cartesian-axis-presentation__row .cartesian-axis-presentation__field')];
      return fields.map(field => {
        const label = field.querySelector('span').getBoundingClientRect();
        const select = field.querySelector('select').getBoundingClientRect();
        const boundary = field.getBoundingClientRect();
        return {
          top: boundary.top,
          inline: Math.abs((label.top + label.height / 2) - (select.top + select.height / 2)) < 5,
          selectWithinField: select.left >= boundary.left - 1 && select.right <= boundary.right + 1
        };
      });
    }, width);
    expect(geometry).toHaveLength(2);
    expect(geometry.every(field => field.selectWithinField)).toBe(true);
    expect(Math.abs(geometry[0].top - geometry[1].top) < 5).toBe(pairOnOneRow);
    expect(geometry.every(field => field.inline)).toBe(inlineLabels);
  }
  expect(await page.evaluate(() => window.Shared.cartesianAxisPresentationControls.read(
    document.querySelector('#axis-reflow-fixture')
  ))).toMatchObject({ frameStyle: 'mirrored', axisVisibility: 'x' });
});

for (const type of ['line', 'scatter', 'box']) {
  test(`${type}: automatic legend dimension steps from effective geometry using keyboard and wheel`, async ({ page }) => {
    test.setTimeout(120_000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    const component = { type, pageId: `${type}Page`, plotId: `${type}Plot` };
    await openComponentFromWelcome(page, component, { first: true, loadExample: true });
    const id = await page.evaluate(() => Main.session.getActiveTab().id);
    const ready = () => waitForOwnerReady(page, { type, expectedTabId: id, requireIdle: true, requirePublished: true });
    await ready();
    if (type !== 'line') {
      await selectReplicateMode(page, type, 'grouped');
      await clickExampleButton(page, type);
      await ready();
    }
    if (type === 'box') {
      await page.locator('#boxGraphType').selectOption('strip');
      await ready();
    }
    const legend = page.locator(`#${type}Page:not([hidden]) #${type}ShowLegend`);
    if (!await legend.isChecked()) await legend.check();
    await ready();
    const legendLayout=await legendLayoutControls(page,type);
    const width=legendLayout.field('sampleWidthPx');
    const baseline = await width.evaluate(input => ({ authored: input.value, effective: Shared.chartStyle.dimensionField.stepBase(input), increment: Number(input.dataset.wheelStep) || 1 }));
    expect(baseline.authored).toBe('');
    expect(baseline.effective).toBeGreaterThan(0);
    const snapshot = () => page.evaluate(id => {
      const tab = Main.session.workspaceState.tabs.find(tab => tab.id === id);
      return { legend: tab.payload.config.legendLayout ?? null, data: tab.payload.data, stats: tab.payload.config.stats,
        pointer: Shared.undoManager.getTabHistoryInfo(id).pointer };
    }, id);
    const before = await snapshot();
    for (const gesture of ['keyboard', 'wheel']) {
      await width.focus();
      if (gesture === 'keyboard') await width.press('ArrowUp');
      else { await width.hover(); await page.mouse.wheel(0, -120); }
      await width.press('Tab');
      await ready();
      const after = await snapshot();
      expect(after.legend?.sampleWidthPx).toBeCloseTo(baseline.effective + baseline.increment, 9);
      expect(after.pointer).toBe(before.pointer + 1);
      expect(after.data).toEqual(before.data);
      expect(after.stats).toEqual(before.stats);
      expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id)).toBe(true);
      await ready();
      expect(await snapshot()).toEqual(before);
      await expect(width).toHaveValue('');
    }
    const wrap = legendLayout.field('labelWidthPx');
    expect(await wrap.evaluate(input => Shared.chartStyle.dimensionField.stepBase(input))).toBeNull();
    await wrap.focus();
    await wrap.press('ArrowUp');
    await wrap.press('Tab');
    await ready();
    expect(await snapshot()).toEqual(before);
    await expect(wrap).toHaveValue('');
  });
}

for (const type of ['line', 'scatter', 'pca']) {
  test(`${type} 3D: Format toolbar exposes title distance and legend layout`, async ({ page }) => {
    test.setTimeout(180000);
    const component = { type, pageId: `${type}Page`, plotId: `${type}Plot` };
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, component, { first: true, loadExample: true });
    let id = await page.evaluate(() => Main.session.getActiveTab().id);
    const ready = () => waitForOwnerReady(page, { type, expectedTabId: id, requireIdle: true, requirePublished: true });
    await ready();
    await page.locator(`#${type}Page:not([hidden]) #${type}ViewMode`).selectOption('3d');
    if (type === 'scatter') await clickExampleButton(page, type);
    await ready();
    const root = page.locator(`#${type}Page:not([hidden])`);
    const showLegend = root.locator(`#${type}ShowLegend`);
    if (!await showLegend.isChecked()) {
      const options = root.locator('.resizer-options-summary');
      let openedOptions = false;
      if (!await showLegend.isVisible()) {
        await options.click({ timeout: 10000 });
        openedOptions = true;
      }
      await showLegend.setChecked(true, { timeout: 10000 });
      if (openedOptions) await page.keyboard.press('Escape');
      await ready();
    }
    const capture = () => page.evaluate(type => {
      const tab = Main.session.getActiveTab();
      const svg = document.querySelector(`#${type}Page:not([hidden]) #${type}Svg`);
      const title = svg.querySelector('text[data-font-role="graphTitle"]');
      const legend = svg.querySelector('[data-legend-viewport-content="true"]');
      return {
        titleAccepted: tab.payload.config.labelPositions?.title ?? null,
        viewMode: tab.payload.config.viewMode ?? null,
        titleLive: Components[type].getPayload({ tabId: tab.id }).config.labelPositions?.title ?? null,
        legendAccepted: tab.payload.config.legendLayout ?? null,
        legendLive: Components[type].getPayload({ tabId: tab.id }).config.legendLayout ?? null,
        data: tab.payload.data,
        titleY: title?.getAttribute('y') ?? null,
        legendSample: legend?.dataset.legendEffectiveSampleWidthPx ?? null,
        legendWidth: legend?.dataset.legendContentWidth ?? null
      };
    }, type);
    const titlePanel = await selectTitle(page, type);
    await expect(titlePanel.locator('[data-title-position-role="title"][data-title-position-field="mode"]')).toBeVisible({ timeout: 10000 });
    await expect(titlePanel.locator('[data-title-position-role="xLabel"][data-title-position-field="mode"]')).toBeHidden();
    await expect(titlePanel.locator('[data-title-position-role="yLabel"][data-title-position-field="mode"]')).toBeHidden();
    const before = await capture();
    expect(before.titleAccepted).toBeNull();
    expect(before.titleLive).toBeNull();
    const titleMode = titlePanel.locator('[data-title-position-role="title"][data-title-position-field="mode"]');
    const titleDistance = titlePanel.locator('[data-title-position-role="title"][data-title-position-field="distance"]');
    await titleMode.selectOption('center');
    await ready();
    const centered = await capture();
    expect(centered.titleAccepted).toEqual({ mode: 'distance', reference: 'center', distancePx: 20 });
    expect(centered.titleLive).toEqual(centered.titleAccepted);
    expect(centered.titleY).not.toBe(before.titleY);
    expect(centered.data).toEqual(before.data);
    await titleDistance.fill('48');
    await titleDistance.press('Tab');
    await ready();
    const moved = await capture();
    expect(moved.titleAccepted).toEqual({ mode: 'distance', reference: 'center', distancePx: 48 });
    expect(moved.titleLive).toEqual(moved.titleAccepted);
    expect(moved.titleY).not.toBe(centered.titleY);
    expect(moved.data).toEqual(before.data);
    expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id)).toBe(true);
    await ready();
    expect(await capture()).toEqual(centered);
    expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id)).toBe(true);
    await ready();
    expect(await capture()).toEqual(before);
    expect(await page.evaluate(id => Shared.undoManager.redo({ tabId: id }), id)).toBe(true);
    await ready();
    expect(await capture()).toEqual(centered);
    expect(await page.evaluate(id => Shared.undoManager.redo({ tabId: id }), id)).toBe(true);
    await ready();
    expect(await capture()).toEqual(moved);
    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', reason: 'presentation-3d-archive' });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: type });
    id = await page.evaluate(() => Main.session.getActiveTab().id);
    await ready();
    expect(await capture()).toEqual(moved);
    const legendPanel = await selectLegend(page, type);
    await expect(legendPanel.locator('[data-legend-layout-field="sampleWidthPx"]')).toBeVisible({ timeout: 10000 });
    await expect(legendPanel.locator('[data-presentation-entries]')).toBeHidden();
    const legendBefore = await capture();
    expect(legendBefore.legendAccepted).toBeNull();
    expect(Number(legendBefore.legendSample)).toBeGreaterThan(0);
    const sampleWidth = legendPanel.locator('[data-legend-layout-field="sampleWidthPx"]');
    await sampleWidth.fill('44');
    await sampleWidth.press('Tab');
    await ready();
    const legendAfter = await capture();
    expect(legendAfter.legendAccepted).toEqual({ sampleWidthPx: 44 });
    expect(legendAfter.legendLive).toEqual(legendAfter.legendAccepted);
    expect(legendAfter.legendSample).toBe('44');
    expect(legendAfter.legendWidth).not.toBe(legendBefore.legendWidth);
    expect(legendAfter.data).toEqual(legendBefore.data);
    expect(legendAfter.titleAccepted).toEqual(legendBefore.titleAccepted);
    expect(legendAfter.titleY).toBe(legendBefore.titleY);
    expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id)).toBe(true);
    await ready();
    expect(await capture()).toEqual(legendBefore);
  });
}

for (const graphType of ['volcano', 'ma']) {
  test(`scatter ${graphType}: Legend panel exposes layout without occurrence entries`, async ({ page }) => {
    test.setTimeout(120000);
    const component = { type: 'scatter', pageId: 'scatterPage', plotId: 'scatterPlot' };
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, component, { first: true, loadExample: true });
    const id = await page.evaluate(() => Main.session.getActiveTab().id);
    const ready = () => waitForOwnerReady(page, { type: 'scatter', expectedTabId: id, requireIdle: true, requirePublished: true });
    await ready();
    await page.locator('#scatterPage:not([hidden]) #scatterGraphType').selectOption(graphType);
    await ready();
    const legendPanel = await selectLegend(page, 'scatter');
    await expect(legendPanel.locator('[data-legend-layout-field="sampleWidthPx"]')).toBeVisible({ timeout: 10000 });
    await expect(legendPanel.locator('[data-presentation-entries]')).toBeHidden();
    const before = await page.evaluate(() => {
      const tab = Main.session.getActiveTab();
      const legend = document.querySelector('#scatterPage:not([hidden]) #scatterSvg [data-legend-viewport-content="true"]');
      return { accepted: tab.payload.config.legendLayout ?? null, width: legend?.dataset.legendContentWidth ?? null };
    });
    expect(before.accepted).toBeNull();
    const sampleWidth = legendPanel.locator('[data-legend-layout-field="sampleWidthPx"]');
    await sampleWidth.fill('36');
    await sampleWidth.press('Tab');
    await ready();
    const after = await page.evaluate(() => {
      const tab = Main.session.getActiveTab();
      const legend = document.querySelector('#scatterPage:not([hidden]) #scatterSvg [data-legend-viewport-content="true"]');
      return {
        accepted: tab.payload.config.legendLayout ?? null,
        live: Components.scatter.getPayload({ tabId: tab.id }).config.legendLayout ?? null,
        sample: legend?.dataset.legendEffectiveSampleWidthPx ?? null,
        width: legend?.dataset.legendContentWidth ?? null
      };
    });
    expect(after.accepted).toEqual({ sampleWidthPx: 36 });
    expect(after.live).toEqual(after.accepted);
    expect(after.sample).toBe('36');
    expect(after.width).not.toBe(before.width);
    expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id)).toBe(true);
    await ready();
    expect(await page.evaluate(() => Main.session.getActiveTab().payload.config.legendLayout ?? null)).toBeNull();
  });
}
