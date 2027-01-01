'use strict';
const { clickWorkspaceTab } = require('../helpers/uiDriver');
const path=require('node:path');
const fs = require('node:fs');
const JSZip = require('jszip');
const nativeReader = require('../../js/shared/prismBinary.js');
const { installPrismCopyProbe, exportPrismCopy } = require('../helpers/prismCopyDriver');
const {test,expect}=require('@playwright/test');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {waitForDocumentOpenComplete}=require('../helpers/workspaceDriver');
const {waitForOwnerReady}=require('../../test-support/readiness');
const {buildWorkspaceArchive,openWorkspaceArchiveBuffer}=require('../helpers/archiveDriver');
const {externalFixtureUnavailable}=require('../helpers/privateWitness');
const {legendEntriesControls, selectTitle}=require('../helpers/graphPresentationToolbar');

const root=process.env.GRAPHITIX_PRISM_AXIS_REFERENCE_FIXTURES;
const read=(page,type,axis)=>page.evaluate(({type,axis})=>{
  const tab=Main.session.getActiveTab();
  const cfg=Components[type].getPayload({tabId:tab.id}).config.axis;
  const suffix=axis.toUpperCase();
  const svg=document.querySelector('#'+type+'Plot svg[data-cartesian-axis-length-x]');
  const nodes=[...svg.querySelectorAll('[data-axis-minor-tick="'+axis+'"]')];
  const positions=nodes.map(n=>Number(n.getAttribute(axis==='x'?'x1':'y1')));
  const length=Number(svg.getAttribute('data-cartesian-axis-length-'+axis));
  const field=name=>type==='box'?cfg[name]?.[axis]:cfg[name+suffix];
  return {enabled:field('minorTicks'),count:field('minorTickSubdivisions'),
    spacing:field('minorTickSpacing'),positions,length,
    xLog:cfg.logEnabledX,notation:field('notation')};
},{type,axis});

for(const item of [
  {folder:'drug-response',file:'drug-response.prism',type:'scatter',title:'Transform of Data 1',axis:'x',count:8,intervals:7,spacing:'logarithmic'},
  {folder:'mitotic-index',file:'mitotic-index.prism',type:'line',title:'Mitotic Index',axis:'y',count:4,intervals:5,spacing:'equal'},
  ...['prism','pzfx'].map(ext=>({folder:'Logarithmic axis',file:'logarithmic-axis.'+ext,type:'box',title:'Logarithmic axis',axis:'y',count:8,intervals:4,spacing:'logarithmic'}))
]){
  test(item.file+' maps minor tick geometry to ordinary editable state',async({page,browser,baseURL},testInfo)=>{
    const source=root&&path.join(root,item.folder,item.file);
    test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_AXIS_REFERENCE_FIXTURES',source),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External controlled Prism fixture required.');
    test.setTimeout(150000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(source);
    await waitForDocumentOpenComplete(page);
    const activate=async p=>{
      const target=p.locator('.workspace-tab').filter({hasText:item.title});
      await expect(target).toHaveCount(1,{timeout:30000});
      await target.click();
      const id=await target.getAttribute('data-tab-id');
      expect(id).toBeTruthy();
      await waitForOwnerReady(p,{type:item.type,expectedTabId:id,requireIdle:true,requirePublished:true});
    };
    const check=actual=>{
      expect(actual).toMatchObject({enabled:true,count:item.count,spacing:item.spacing});
      if(item.type==='scatter')expect(actual).toMatchObject({xLog:false,notation:'power10'});
      expect(actual.positions).toHaveLength(item.count*item.intervals);
      const positions=actual.positions.map(v=>item.axis==='x'?v:-v).sort((a,b)=>a-b);
      const fractions=Array.from({length:item.intervals},(_,i)=>Array.from({length:item.count},(_,j)=>
        (i+(item.spacing==='logarithmic'?Math.log10(j+2):(j+1)/(item.count+1)))/item.intervals)).flat();
      const start=positions[0]-fractions[0]*actual.length;
      positions.forEach((v,i)=>expect(Math.abs(v-(start+fractions[i]*actual.length))).toBeLessThan(0.1));
    };
    await activate(page);
    const actual=await read(page,item.type,item.axis);
    check(actual);
    await page.screenshot({path:testInfo.outputPath('import.png')});
    await page.locator('#'+item.type+'Page:not([hidden]) [data-axis-control="1"][data-axis-key="'+item.axis+'"]').first().dispatchEvent('click');
    await expect(page.getByRole('combobox',{name:'Minor tick spacing'})).toHaveValue(item.spacing);
    await page.screenshot({path:testInfo.outputPath('axis-controls.png')});
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const context=await browser.newContext({baseURL});
    try{
      const reopened=await context.newPage();
      await installLocalCdnOverrides(reopened);
      await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:item.type});
      await waitForDocumentOpenComplete(reopened);
      await activate(reopened);
      check(await read(reopened,item.type,item.axis));
    }finally{await context.close();}
  });
}

async function activateNativeMinorOwner(page, { type, graphId }) {
  await expect.poll(() => page.evaluate(uid => Main.session.workspaceState.tabs.find(tab => tab.prismBinding?.graphId === uid)?.id || null, graphId), { timeout: 30000 }).not.toBeNull();
  const id = await page.evaluate(uid => Main.session.workspaceState.tabs.find(tab => tab.prismBinding?.graphId === uid)?.id, graphId);
  expect(id).toBeTruthy();
  await waitForDocumentOpenComplete(page);
  await clickWorkspaceTab(page, id);
  await waitForOwnerReady(page, { type, expectedTabId: id, requireIdle: true, requirePublished: true });
  return id;
}

function captureNativeMinorOwner(page, type, axis = 'y') {
  return page.evaluate(({ type, axis }) => {
    const tab = Main.session.getActiveTab();
    const project = payload => {
      const config = payload.config.axis;
      const field = key => type === 'box' ? config[key]?.[axis] : config[key + axis.toUpperCase()];
      return { enabled: field('minorTicks'), count: field('minorTickSubdivisions'), spacing: field('minorTickSpacing'), extent: field('minorTickExtent') };
    };
    const svg = document.querySelector('#' + type + 'Page:not([hidden]) #' + type + 'Svg');
    const labels = type === 'box' ? `text[data-box-axis-tick="${axis}"]` : `[data-font-role="${axis}Tick"]`;
    const major = [...svg.querySelectorAll(labels)].map(node => ({ v: Number(node.textContent.trim()), p: Number(node.getAttribute(axis)) }))
      .filter(tick => Number.isFinite(tick.v) && Number.isFinite(tick.p)).sort((a, b) => a.v - b.v);
    if (major.length < 2) throw Error('Missing published major tick anchors');
    const first = major[0], last = major.at(-1), slope = (last.v - first.v) / (last.p - first.p);
    const minor = [...svg.querySelectorAll(`[data-axis-minor-tick="${axis}"]`)]
      .map(node => first.v + (Number(node.getAttribute(axis + '1')) - first.p) * slope).sort((a, b) => a - b);
    return { graphId: tab.prismBinding?.graphId, accepted: project(tab.payload), live: project(Components[type].getPayload({ tabId: tab.id })),
      data: tab.payload.data, major: major.map(tick => tick.v), minor };
  }, { type, axis });
}


// Native desktop vector evidence retained in prism-c02-minor-policy-20261214.
// Expected positions are independently measured on the original fixtures,
// not computed by the Graphitix density compiler under test.
for (const item of [
  { name: 'zero', type: 'scatter', graphId: '425B6327-6132-4E4B-AC19-380AA57B5495', minor: [] },
  { name: 'nine', type: 'line', graphId: '6F17C452-2A15-4927-A826-2FA3DABF89EB',
    major: [240, 320, 400], minor: [184, 192, 200, 208, 216, 224, 232, 248, 256, 264, 272, 280, 288,
      296, 304, 312, 328, 336, 344, 352, 360, 368, 376, 384, 392, 408, 416] },
  { name: 'four', type: 'box', graphId: '6862DD70-0039-4AB2-A491-CFA61F9A8415',
    major: [0, 5.01, 10.02], minor: [1.002, 2.004, 3.006, 4.008, 6.012, 7.014, 8.016, 9.018, 11.022, 12.024] }
]) {
  test(`native automatic minor density ${item.name} maps to ordinary controls and geometry`, async ({ page }, testInfo) => {
    const directory = process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR;
    const source = directory && path.join(directory, `axis-minor-auto-${item.name}.prism`);
    test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR', source), '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External native minor authority reference required.');
    test.setTimeout(150000);
    const { type, graphId } = item;
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(source);
    await waitForDocumentOpenComplete(page);
    const ready = () => activateNativeMinorOwner(page, item);
    const id = await ready();
    const root = page.locator('#' + type + 'Page:not([hidden])');
    const svg = root.locator('#' + type + 'Svg');
    const capture = () => captureNativeMinorOwner(page, type);
    const initial = await capture();
    await testInfo.attach('import-state', { body: JSON.stringify(initial), contentType: 'application/json' });
    await svg.screenshot({ path: testInfo.outputPath('native-import.png') });
    const expected = { enabled: true, count: 'auto', spacing: 'equal', extent: 'full' };
    expect(initial).toMatchObject({ graphId, accepted: expected, live: expected });
    if (item.major) expect(initial.major).toEqual(item.major);
    expect(initial.minor).toHaveLength(item.minor.length);
    initial.minor.forEach((value, i) => expect(value).toBeCloseTo(item.minor[i], 4));
    await root.locator('[data-axis-hit-target="1"][data-axis-key="y"]').first().click();
    await expect(page.getByRole('checkbox', { name: 'Toggle minor ticks' })).toBeChecked();
    const count = page.getByRole('spinbutton', { name: 'Minor ticks per interval' });
    await expect(count).toHaveValue('');
    await expect(page.getByRole('combobox', { name: 'Minor tick spacing' })).toHaveValue('equal');
    await expect(page.getByRole('combobox', { name: 'Minor tick extent' })).toHaveValue('full');
    await count.fill('2');
    await count.press('Tab');
    await waitForOwnerReady(page, { type, expectedTabId: id, requireIdle: true, requirePublished: true });
    expect((await capture()).accepted).toEqual({ ...expected, count: 2 });
    expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id)).toBe(true);
    await waitForOwnerReady(page, { type, expectedTabId: id, requireIdle: true, requirePublished: true });
    expect(await capture()).toEqual(initial);
    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: type });
    await ready();
    expect(await capture()).toEqual(initial);
    await svg.screenshot({ path: testInfo.outputPath('native-import-reopened.png') });
  });

  test(`native automatic minor density ${item.name} retains authority through ordinary width edit and Prism copy`, async ({ page }, testInfo) => {
    const directory = process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR;
    const source = directory && path.join(directory, `axis-minor-auto-${item.name}.prism`);
    test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR', source), '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External native minor authority reference required.');
    test.setTimeout(150000);
    const { type, graphId } = item;
    const original = fs.readFileSync(source);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(source);
    const id = await activateNativeMinorOwner(page, item);
    const initial = await captureNativeMinorOwner(page, type);
    const root = page.locator('#' + type + 'Page:not([hidden])');
    const width = () => page.evaluate(id => {
      const tab = Main.session.workspaceState.tabs.find(tab => tab.id === id);
      return { accepted: tab.payload.config.axis.strokeWidth, live: Components[tab.type].getPayload({ tabId: id }).config.axis.strokeWidth };
    }, id);
    const beforeWidth = await width();
    expect(beforeWidth.accepted).toBeCloseTo(1.9168, 4);
    expect(beforeWidth.live).toBeCloseTo(beforeWidth.accepted, 6);
    await root.locator('[data-axis-hit-target="1"][data-axis-key="y"]').first().click();
    await page.locator('.axis-controls-panel__field--style .shared-border-style-chip:visible').click();
    const input = page.getByRole('spinbutton', { name: 'Thickness', exact: true });
    await input.fill('2.8744');
    await input.press('Tab');
    await waitForOwnerReady(page, { type, expectedTabId: id, requireIdle: true, requirePublished: true });
    const editedWidth = await width();
    expect(editedWidth.accepted).toBeCloseTo(2.8744, 4);
    expect(editedWidth.live).toBeCloseTo(editedWidth.accepted, 6);
    const edited = await captureNativeMinorOwner(page, type);
    expect(edited).toMatchObject({ graphId, accepted: initial.accepted, live: initial.live, data: initial.data, major: initial.major });
    expect(edited.minor).toHaveLength(initial.minor.length);
    edited.minor.forEach((v, i) => expect(v).toBeCloseTo(initial.minor[i], 4));
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await installPrismCopyProbe(page, 'nativeMinorWidthCopy', original.toString('base64'), path.basename(source));
    await root.getByRole('tab', { name: 'General', exact: true }).click();
    await root.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Export Prism copy', exact: true })).toBeEnabled({ timeout: 30000 });
    const bytes = await exportPrismCopy(page, 'nativeMinorWidthCopy');
    const before = await JSZip.loadAsync(original, { checkCRC32: true });
    const after = await JSZip.loadAsync(bytes, { checkCRC32: true });
    const member = `graphs/${graphId}/data.bin`;
    const names = zip => Object.keys(zip.files).filter(name => !zip.files[name].dir).sort();
    expect(names(after)).toEqual(names(before));
    for (const name of names(before).filter(name => name !== member)) {
      expect(await after.file(name).async('nodebuffer')).toEqual(await before.file(name).async('nodebuffer'));
    }
    const outer = nativeReader.parseOuter(await after.file(member).async('uint8array'));
    expect(nativeReader.extractAxisThickness(outer).points).toBe(2);
    expect(nativeReader.locateAxisMinorTickFields(outer, 'primaryY').modeFlags).toBe(5);
    expect(nativeReader.extractAxisSemantics(outer).primaryY.minorTickDensity)
      .toEqual(nativeReader.extractAxisSemantics(nativeReader.parseOuter(await before.file(member).async('uint8array'))).primaryY.minorTickDensity);
    expect(fs.readFileSync(source)).toEqual(original);
    fs.writeFileSync(testInfo.outputPath(`${item.name}-width-ui-copy.prism`), bytes);
    await root.locator('#' + type + 'Svg').screenshot({ path: testInfo.outputPath('width-ui-copy.png') });
  });

  test(`native automatic minor density ${item.name} retains width and geometry after desktop Save As`, async ({ page }, testInfo) => {
    const directory = process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR;
    const source = directory && path.join(directory, `axis-minor-mode5-${item.name}-ui-resaved.prism`);
    test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR', source), '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External native minor authority reference required.');
    test.setTimeout(150000);
    const { type, graphId } = item;
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(source);
    const id = await activateNativeMinorOwner(page, item);
    const state = await captureNativeMinorOwner(page, type);
    const expected = { enabled: true, count: 'auto', spacing: 'equal', extent: 'full' };
    expect(state).toMatchObject({ graphId, accepted: expected, live: expected });
    if (item.major) expect(state.major).toEqual(item.major);
    expect(state.minor).toHaveLength(item.minor.length);
    state.minor.forEach((value, i) => expect(value).toBeCloseTo(item.minor[i], 4));
    const width = await page.evaluate(id => {
      const tab = Main.session.workspaceState.tabs.find(tab => tab.id === id);
      return { accepted: tab.payload.config.axis.strokeWidth, live: Components[tab.type].getPayload({ tabId: id }).config.axis.strokeWidth };
    }, id);
    expect(width.accepted).toBeCloseTo(2.8744, 4);
    expect(width.live).toBeCloseTo(width.accepted, 6);
    const root = page.locator('#' + type + 'Page:not([hidden])');
    await root.locator('#' + type + 'Svg').screenshot({ path: testInfo.outputPath('native-resaved-import.png') });
    await root.locator('[data-axis-hit-target="1"][data-axis-key="y"]').first().click();
    await expect(page.getByRole('checkbox', { name: 'Toggle minor ticks' })).toBeChecked();
    await expect(page.getByRole('spinbutton', { name: 'Minor ticks per interval' })).toHaveValue('');
    await expect(page.getByRole('combobox', { name: 'Minor tick extent' })).toHaveValue('full');
    await expect(page.getByRole('combobox', { name: 'Minor tick spacing' })).toHaveValue('equal');
    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: type });
    await activateNativeMinorOwner(page, item);
    expect(await captureNativeMinorOwner(page, type)).toEqual(state);
    expect(await page.evaluate(() => Main.session.getActiveTab().payload.config.axis.strokeWidth)).toBeCloseTo(2.8744, 4);
  });
}



// Expected marks come from the independent native desktop interval edits,
// including the far-edge tick at 30 when only two major ticks remain.
const dependentMinorCases = [
  { name: 'scatter-four', source: 'axis-minor-auto-zero', type: 'scatter',
    graphId: '425B6327-6132-4E4B-AC19-380AA57B5495', step: 15, count: 4, mode: 7,
    major: [0, 15, 30], minor: [3, 6, 9, 12, 18, 21, 24, 27] },
  { name: 'scatter-nine', source: 'axis-minor-auto-zero', type: 'scatter',
    graphId: '425B6327-6132-4E4B-AC19-380AA57B5495', step: 20, count: 9, mode: 7,
    major: [0, 20], minor: [2, 4, 6, 8, 10, 12, 14, 16, 18, 22, 24, 26, 28, 30] },
  { name: 'box-width-zero', source: 'axis-minor-mode5-four-ui-resaved', type: 'box',
    graphId: '6862DD70-0039-4AB2-A491-CFA61F9A8415', step: 1, count: 0, mode: 5,
    major: Array.from({ length: 13 }, (_, i) => i), minor: [] },
  { name: 'line-nine', source: 'axis-minor-lattice-line-aligned-source', type: 'line',
    graphId: '6F17C452-2A15-4927-A826-2FA3DABF89EB', step: 90, count: 9, mode: 7,
    major: [180, 270, 360], minor: [189, 198, 207, 216, 225, 234, 243, 252, 261, 279, 288, 297,
      306, 315, 324, 333, 342, 351, 369, 378, 387, 396, 405, 414] }
];

function assertDependentMinorGeometry(state, item) {
  const expected = { enabled: true, count: 'auto', spacing: 'equal', extent: 'full' };
  expect(state).toMatchObject({ graphId: item.graphId, accepted: expected, live: expected });
  expect(state.major).toEqual(item.major);
  expect(state.minor).toHaveLength(item.minor.length);
  state.minor.forEach((value, i) => expect(value).toBeCloseTo(item.minor[i], 4));
}

for (const item of dependentMinorCases) {
  test(`dependent automatic minor lattice ${item.name} edits ordinary major interval and exports native copy`, async ({ page }, testInfo) => {
    const directory = process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR;
    const source = directory && path.join(directory, item.source + '.prism');
    test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR', source), '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External native minor authority reference required.');
    test.setTimeout(150000);
    const { type, graphId } = item;
    const original = fs.readFileSync(source);
    const before = await JSZip.loadAsync(original, { checkCRC32: true });
    const member = `graphs/${graphId}/data.bin`;
    const raw = await before.file(member).async('uint8array');
    const initialOuter = nativeReader.parseOuter(raw);
    const range = nativeReader.extractAxisRanges(initialOuter).primaryY;
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(source);
    const id = await activateNativeMinorOwner(page, item);
    const initial = await captureNativeMinorOwner(page, type);
    const root = page.locator('#' + type + 'Page:not([hidden])');
    const ready = () => waitForOwnerReady(page, { type, expectedTabId: id, requireIdle: true, requirePublished: true });
    await root.locator('[data-axis-hit-target="1"][data-axis-key="y"]').first().click();
    const interval = root.locator('.axis-controls-panel__field--tick-interval input');
    await expect(interval).toHaveValue(String(range.majorTickInterval));
    await interval.fill(String(item.step));
    await interval.press('Tab');
    await ready();
    const edited = await captureNativeMinorOwner(page, type);
    assertDependentMinorGeometry(edited, item);
    expect(edited.data).toEqual(initial.data);
    await page.keyboard.press('Escape');
    await installPrismCopyProbe(page, 'nativeMinorLatticeCopy', original.toString('base64'), path.basename(source));
    await root.getByRole('tab', { name: 'General', exact: true }).click();
    await root.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Export Prism copy', exact: true })).toBeEnabled({ timeout: 30000 });
    const bytes = await exportPrismCopy(page, 'nativeMinorLatticeCopy');
    const after = await JSZip.loadAsync(bytes, { checkCRC32: true });
    const names = zip => Object.keys(zip.files).filter(name => !zip.files[name].dir).sort();
    expect(names(after)).toEqual(names(before));
    for (const name of names(before).filter(name => name !== member)) {
      expect(await after.file(name).async('nodebuffer')).toEqual(await before.file(name).async('nodebuffer'));
    }
    const changed = await after.file(member).async('uint8array');
    const outer = nativeReader.parseOuter(changed);
    expect(nativeReader.extractAxisRanges(outer).primaryY).toEqual({ ...range, majorTickInterval: item.step });
    expect(nativeReader.locateAxisMinorTickFields(outer, 'primaryY').modeFlags).toBe(item.mode);
    expect(nativeReader.extractAxisSemantics(outer).primaryY.minorTickDensity)
      .toEqual({ mode: 'automatic', spacing: 'equal', extent: 'full', storedSubdivisions: item.count });
    const expected = new Uint8Array(raw);
    const view = new DataView(expected.buffer);
    view.setFloat64(nativeReader.locateAxisNumericFields(initialOuter).y.range.interval.offset, item.step, true);
    view.setUint16(nativeReader.locateAxisMinorTickFields(initialOuter, 'primaryY').countOffset, item.count ? item.count + 1 : 0, true);
    expect(changed).toEqual(expected);
    expect(fs.readFileSync(source)).toEqual(original);
    fs.writeFileSync(testInfo.outputPath(`${item.name}-interval-ui-copy.prism`), bytes);
    await root.locator('#' + type + 'Svg').screenshot({ path: testInfo.outputPath('interval-ui-copy.png') });
    expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id)).toBe(true);
    await ready();
    expect(await captureNativeMinorOwner(page, type)).toEqual(initial);
    expect(await page.evaluate(id => Shared.undoManager.redo({ tabId: id }), id)).toBe(true);
    await ready();
    expect(await captureNativeMinorOwner(page, type)).toEqual(edited);
    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: type });
    await activateNativeMinorOwner(page, item);
    expect(await captureNativeMinorOwner(page, type)).toEqual(edited);
  });

  test(`dependent automatic minor lattice ${item.name} fresh desktop reimport`, async ({ page }, testInfo) => {
    const directory = process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR;
    const source = directory && path.join(directory, `axis-minor-lattice-${item.name}-ui-resaved.prism`);
    test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR', source), '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External native minor authority reference required.');
    test.setTimeout(150000);
    const { type } = item;
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(source);
    await activateNativeMinorOwner(page, item);
    const state = await captureNativeMinorOwner(page, type);
    assertDependentMinorGeometry(state, item);
    const root = page.locator('#' + type + 'Page:not([hidden])');
    await root.locator('#' + type + 'Svg').screenshot({ path: testInfo.outputPath(`${item.name}-fresh-reimport.png`) });
    await root.locator('[data-axis-hit-target="1"][data-axis-key="y"]').first().click();
    await expect(root.locator('.axis-controls-panel__field--tick-interval input')).toHaveValue(String(item.step));
    await expect(page.getByRole('checkbox', { name: 'Toggle minor ticks' })).toBeChecked();
    await expect(page.getByRole('spinbutton', { name: 'Minor ticks per interval' })).toHaveValue('');
    await expect(page.getByRole('combobox', { name: 'Minor tick extent' })).toHaveValue('full');
    await expect(page.getByRole('combobox', { name: 'Minor tick spacing' })).toHaveValue('equal');
    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: type });
    await activateNativeMinorOwner(page, item);
    expect(await captureNativeMinorOwner(page, type)).toEqual(state);
  });
}



// Native desktop vector positions, including partial edge intervals, from
// the explicit/reverse-mode experiments. Do not derive expected geometry
// from the ordinary compiler being qualified.
const fullMinorPolicyCases = [
  { name: 'scatter', type: 'scatter', graphId: '425B6327-6132-4E4B-AC19-380AA57B5495', width: 1,
    major: [0, 20], explicit: [5, 10, 15, 25, 30],
    automatic: [2, 4, 6, 8, 10, 12, 14, 16, 18, 22, 24, 26, 28, 30], automaticCount: 9 },
  { name: 'line', type: 'line', graphId: '6F17C452-2A15-4927-A826-2FA3DABF89EB', width: 1,
    major: [180, 270, 360], explicit: [202.5, 225, 247.5, 292.5, 315, 337.5, 382.5, 405],
    automatic: [189, 198, 207, 216, 225, 234, 243, 252, 261, 279, 288, 297, 306, 315, 324, 333, 342, 351, 369, 378, 387, 396, 405, 414], automaticCount: 9 },
  { name: 'box-width', type: 'box', graphId: '6862DD70-0039-4AB2-A491-CFA61F9A8415', width: 2,
    major: [0, 5.01, 10.02], explicit: [1.2525, 2.505, 3.7575, 6.2625, 7.515, 8.7675, 11.2725, 12.525],
    automatic: [1.002, 2.004, 3.006, 4.008, 6.012, 7.014, 8.016, 9.018, 11.022, 12.024], automaticCount: 4 }
];

function assertFullMinorPolicyGeometry(state, item, automatic) {
  const expected = { enabled: true, count: automatic ? 'auto' : 3, spacing: 'equal', extent: 'full' };
  expect(state).toMatchObject({ graphId: item.graphId, accepted: expected, live: expected });
  expect(state.major).toEqual(item.major);
  const minor = automatic ? item.automatic : item.explicit;
  expect(state.minor).toHaveLength(minor.length);
  state.minor.forEach((value, i) => expect(value).toBeCloseTo(minor[i], 4));
}

for (const item of fullMinorPolicyCases) {
  for (const target of ['explicit', 'auto']) {
    test(`full-edge minor policy ${item.name} switches to ${target} and exports native copy`, async ({ page }, testInfo) => {
      const directory = process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR;
      const source = directory && path.join(directory, `axis-minor-policy-${item.name}-${target === 'auto' ? 'explicit' : 'auto'}-resaved.prism`);
      test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR', source), '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External native minor policy reference required.');
      test.setTimeout(150000);
      const automatic = target === 'auto';
      const { type, graphId } = item;
      const original = fs.readFileSync(source);
      const before = await JSZip.loadAsync(original, { checkCRC32: true });
      const member = `graphs/${graphId}/data.bin`;
      const raw = await before.file(member).async('uint8array');
      const initialOuter = nativeReader.parseOuter(raw);
      await installLocalCdnOverrides(page);
      await page.setViewportSize({ width: 1600, height: 1000 });
      await page.goto('/index.html');
      await page.locator('#welcomeGraphFileInput').setInputFiles(source);
      const id = await activateNativeMinorOwner(page, item);
      const initial = await captureNativeMinorOwner(page, type);
      assertFullMinorPolicyGeometry(initial, item, !automatic);
      const root = page.locator('#' + type + 'Page:not([hidden])');
      const ready = () => waitForOwnerReady(page, { type, expectedTabId: id, requireIdle: true, requirePublished: true });
      await root.locator('[data-axis-hit-target="1"][data-axis-key="y"]').first().click();
      const count = page.getByRole('spinbutton', { name: 'Minor ticks per interval' });
      await expect(count).toHaveValue(automatic ? '3' : '');
      await expect(page.getByRole('combobox', { name: 'Minor tick extent' })).toHaveValue('full');
      await count.fill(automatic ? '' : '3');
      await count.press('Tab');
      await ready();
      const edited = await captureNativeMinorOwner(page, type);
      assertFullMinorPolicyGeometry(edited, item, automatic);
      expect(edited.data).toEqual(initial.data);
      await page.keyboard.press('Escape');
      await installPrismCopyProbe(page, 'nativeMinorPolicyCopy', original.toString('base64'), path.basename(source));
      await root.getByRole('tab', { name: 'General', exact: true }).click();
      await root.getByRole('button', { name: 'Save changes', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Export Prism copy', exact: true })).toBeEnabled({ timeout: 30000 });
      const bytes = await exportPrismCopy(page, 'nativeMinorPolicyCopy');
      const after = await JSZip.loadAsync(bytes, { checkCRC32: true });
      const names = zip => Object.keys(zip.files).filter(name => !zip.files[name].dir).sort();
      expect(names(after)).toEqual(names(before));
      for (const name of names(before).filter(name => name !== member)) {
        expect(await after.file(name).async('nodebuffer')).toEqual(await before.file(name).async('nodebuffer'));
      }
      const changed = await after.file(member).async('uint8array');
      const outer = nativeReader.parseOuter(changed);
      const location = nativeReader.locateAxisMinorTickFields(initialOuter, 'primaryY');
      const expected = new Uint8Array(raw);
      const view = new DataView(expected.buffer);
      view.setUint32(location.modeOffset, automatic ? location.modeFlags | 1 : location.modeFlags & ~1, true);
      view.setUint16(location.countOffset, automatic ? item.automaticCount + 1 : 4, true);
      expect(changed).toEqual(expected);
      expect(nativeReader.extractAxisThickness(outer).points).toBe(item.width);
      expect(nativeReader.extractAxisSemantics(outer).primaryY.minorTickDensity).toEqual(automatic
        ? { mode: 'automatic', spacing: 'equal', extent: 'full', storedSubdivisions: item.automaticCount }
        : { mode: 'explicit', spacing: 'equal', extent: 'full', subdivisions: 3 });
      expect(fs.readFileSync(source)).toEqual(original);
      fs.writeFileSync(testInfo.outputPath(`${item.name}-${target}-policy-ui-copy.prism`), bytes);
      await root.locator('#' + type + 'Svg').screenshot({ path: testInfo.outputPath('policy-ui-copy.png') });
      expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id)).toBe(true);
      await ready();
      expect(await captureNativeMinorOwner(page, type)).toEqual(initial);
      expect(await page.evaluate(id => Shared.undoManager.redo({ tabId: id }), id)).toBe(true);
      await ready();
      expect(await captureNativeMinorOwner(page, type)).toEqual(edited);
      const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
      await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: type });
      await activateNativeMinorOwner(page, item);
      expect(await captureNativeMinorOwner(page, type)).toEqual(edited);
    });

    test(`full-edge minor policy ${item.name} fresh desktop reimport ${target}`, async ({ page }, testInfo) => {
      const directory = process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR;
      const source = directory && path.join(directory, `axis-minor-policy-${item.name}-${target}-ui-resaved.prism`);
      test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR', source), '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External native minor policy reference required.');
      test.setTimeout(150000);
      const { type } = item;
      const automatic = target === 'auto';
      await installLocalCdnOverrides(page);
      await page.setViewportSize({ width: 1600, height: 1000 });
      await page.goto('/index.html');
      await page.locator('#welcomeGraphFileInput').setInputFiles(source);
      await activateNativeMinorOwner(page, item);
      const state = await captureNativeMinorOwner(page, type);
      assertFullMinorPolicyGeometry(state, item, automatic);
      const root = page.locator('#' + type + 'Page:not([hidden])');
      await root.locator('#' + type + 'Svg').screenshot({ path: testInfo.outputPath(`${item.name}-${target}-fresh-reimport.png`) });
      await root.locator('[data-axis-hit-target="1"][data-axis-key="y"]').first().click();
      await expect(page.getByRole('checkbox', { name: 'Toggle minor ticks' })).toBeChecked();
      await expect(page.getByRole('spinbutton', { name: 'Minor ticks per interval' })).toHaveValue(automatic ? '' : '3');
      await expect(page.getByRole('combobox', { name: 'Minor tick extent' })).toHaveValue('full');
      await expect(page.getByRole('combobox', { name: 'Minor tick spacing' })).toHaveValue('equal');
      const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
      await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: type });
      await activateNativeMinorOwner(page, item);
      expect(await captureNativeMinorOwner(page, type)).toEqual(state);
    });
  }
}



// A stored count above nine must not become an ordinary count above nine.
// Expected rendered marks are from the native desktop vector witnesses.
for (const [name, sourceName, stored] of [
  ['scatter', 'axis-minor-policy-scatter-count-12-resaved', 12],
  ['line', 'axis-minor-effective-line-y-10-resaved', 10],
  ['box-width', 'axis-minor-effective-box-y-12-resaved', 12]
]) {
  const item = fullMinorPolicyCases.find(row => row.name === name);
  test(`clipped native minor count ${name} preserves stored count until ordinary edit`, async ({ page }, testInfo) => {
    const directory = process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR;
    const source = directory && path.join(directory, sourceName + '.prism');
    test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR', source), '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External native minor count reference required.');
    test.setTimeout(150000);
    const { type, graphId } = item;
    const original = fs.readFileSync(source);
    const before = await JSZip.loadAsync(original, { checkCRC32: true });
    const member = `graphs/${graphId}/data.bin`;
    const raw = await before.file(member).async('uint8array');
    const initialOuter = nativeReader.parseOuter(raw);
    const location = nativeReader.locateAxisMinorTickFields(initialOuter, 'primaryY');
    expect(location.decoded.subdivisions).toBe(stored);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(source);
    const id = await activateNativeMinorOwner(page, item);
    const initial = await captureNativeMinorOwner(page, type);
    const expected = { enabled: true, count: 9, spacing: 'equal', extent: 'full' };
    expect(initial).toMatchObject({ graphId, accepted: expected, live: expected });
    expect(initial.major).toEqual(item.major);
    const marks = name === 'box-width' ? [0.501, 1.002, 1.503, 2.004, 2.505, 3.006, 3.507, 4.008, 4.509,
      5.511, 6.012, 6.513, 7.014, 7.515, 8.016, 8.517, 9.018, 9.519, 10.521, 11.022, 11.523, 12.024, 12.525] : item.automatic;
    expect(initial.minor).toHaveLength(marks.length);
    initial.minor.forEach((value, i) => expect(value).toBeCloseTo(marks[i], 4));
    const root = page.locator('#' + type + 'Page:not([hidden])');
    const ready = () => waitForOwnerReady(page, { type, expectedTabId: id, requireIdle: true, requirePublished: true });
    await root.locator('#' + type + 'Svg').screenshot({ path: testInfo.outputPath('clipped-import.png') });
    await installPrismCopyProbe(page, 'nativeClippedMinorCopy', original.toString('base64'), path.basename(source));
    await root.getByRole('tab', { name: 'General', exact: true }).click();
    await root.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Export Prism copy', exact: true })).toBeEnabled({ timeout: 30000 });
    const untouched = await exportPrismCopy(page, 'nativeClippedMinorCopy');
    expect(untouched).toEqual(original);
    await root.locator('[data-axis-hit-target="1"][data-axis-key="y"]').first().click();
    const count = page.getByRole('spinbutton', { name: 'Minor ticks per interval' });
    await expect(count).toHaveValue('9');
    await count.fill('3');
    await count.press('Tab');
    await ready();
    const edited = await captureNativeMinorOwner(page, type);
    assertFullMinorPolicyGeometry(edited, item, false);
    expect(edited.data).toEqual(initial.data);
    await page.keyboard.press('Escape');
    await installPrismCopyProbe(page, 'nativeClippedMinorEditedCopy', original.toString('base64'), path.basename(source));
    await root.getByRole('tab', { name: 'General', exact: true }).click();
    await root.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Export Prism copy', exact: true })).toBeEnabled({ timeout: 30000 });
    const bytes = await exportPrismCopy(page, 'nativeClippedMinorEditedCopy');
    const after = await JSZip.loadAsync(bytes, { checkCRC32: true });
    const names = zip => Object.keys(zip.files).filter(name => !zip.files[name].dir).sort();
    expect(names(after)).toEqual(names(before));
    for (const name of names(before).filter(name => name !== member)) {
      expect(await after.file(name).async('nodebuffer')).toEqual(await before.file(name).async('nodebuffer'));
    }
    const changed = await after.file(member).async('uint8array');
    const expectedRaw = new Uint8Array(raw);
    new DataView(expectedRaw.buffer).setUint16(location.countOffset, 4, true);
    expect(changed).toEqual(expectedRaw);
    expect(fs.readFileSync(source)).toEqual(original);
    fs.writeFileSync(testInfo.outputPath(`${name}-clipped-ui-copy.prism`), bytes);
    expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id)).toBe(true);
    await ready();
    expect(await captureNativeMinorOwner(page, type)).toEqual(initial);
    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: type });
    await activateNativeMinorOwner(page, item);
    expect(await captureNativeMinorOwner(page, type)).toEqual(initial);
  });

  test(`clipped native minor count ${name} fresh desktop reimport after edit`, async ({ page }, testInfo) => {
    const directory = process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR;
    const source = directory && path.join(directory, `axis-minor-effective-${name}-ui-resaved.prism`);
    test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR', source), '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External native minor count reference required.');
    test.setTimeout(150000);
    const { type } = item;
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(source);
    await activateNativeMinorOwner(page, item);
    const state = await captureNativeMinorOwner(page, type);
    assertFullMinorPolicyGeometry(state, item, false);
    const root = page.locator('#' + type + 'Page:not([hidden])');
    await root.locator('#' + type + 'Svg').screenshot({ path: testInfo.outputPath('effective-count-reimport.png') });
    await root.locator('[data-axis-hit-target="1"][data-axis-key="y"]').first().click();
    await expect(page.getByRole('spinbutton', { name: 'Minor ticks per interval' })).toHaveValue('3');
    await expect(page.getByRole('combobox', { name: 'Minor tick extent' })).toHaveValue('full');
    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: type });
    await activateNativeMinorOwner(page, item);
    expect(await captureNativeMinorOwner(page, type)).toEqual(state);
  });
}


// Native desktop fixed X profiles and independent Y count edits share one
// owner transaction. The source high count is preserved until edited.
const xyMinorCases = [
  { name: 'scatter-x-high', type: 'scatter', graphId: '425B6327-6132-4E4B-AC19-380AA57B5495', count: 9, stored: 12,
    major: [0, 4, 8, 12], minor: [0.4, 0.8, 1.2, 1.6, 2, 2.4, 2.8, 3.2, 3.6, 4.4, 4.8, 5.2, 5.6, 6, 6.4, 6.8, 7.2, 7.6, 8.4, 8.8, 9.2, 9.6, 10, 10.4, 10.8, 11.2, 11.6, 12.4, 12.8, 13.2, 13.6, 14, 14.4, 14.8],
    edited: [0.8, 1.6, 2.4, 3.2, 4.8, 5.6, 6.4, 7.2, 8.8, 9.6, 10.4, 11.2, 12.8, 13.6, 14.4] },
  { name: 'line-x', type: 'line', graphId: '6F17C452-2A15-4927-A826-2FA3DABF89EB', count: 3, stored: 3,
    major: [0, 3, 6, 9], minor: [0.75, 1.5, 2.25, 3.75, 4.5, 5.25, 6.75, 7.5, 8.25, 9.75],
    edited: [0.6, 1.2, 1.8, 2.4, 3.6, 4.2, 4.8, 5.4, 6.6, 7.2, 7.8, 8.4, 9.6] },
  { name: 'scatter-width-xy', type: 'scatter', graphId: '425B6327-6132-4E4B-AC19-380AA57B5495', count: 3, stored: 3,
    major: [0, 4, 8, 12], minor: [1, 2, 3, 5, 6, 7, 9, 10, 11, 13, 14, 15],
    edited: [0.8, 1.6, 2.4, 3.2, 4.8, 5.6, 6.4, 7.2, 8.8, 9.6, 10.4, 11.2, 12.8, 13.6, 14.4] }
];

function assertXYMinorAxis(state, count, major, minor) {
  const expected = { enabled: true, count, spacing: 'equal', extent: 'full' };
  expect(state).toMatchObject({ accepted: expected, live: expected, major });
  expect(state.minor).toHaveLength(minor.length);
  state.minor.forEach((value, i) => expect(value).toBeCloseTo(minor[i], 4));
}

for (const item of xyMinorCases) {
  test(`fixed X minor policy ${item.name} composes independent XY edits`, async ({ page }, testInfo) => {
    const directory = process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR;
    const source = directory && path.join(directory, `axis-minor-x-${item.name}-native.prism`);
    test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR', source), '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External native X minor policy reference required.');
    test.setTimeout(150000);
    const { type, graphId } = item;
    const original = fs.readFileSync(source);
    const before = await JSZip.loadAsync(original, { checkCRC32: true });
    const member = `graphs/${graphId}/data.bin`;
    const raw = await before.file(member).async('uint8array');
    const outer = nativeReader.parseOuter(raw);
    expect(nativeReader.locateAxisMinorTickFields(outer, 'x').decoded.subdivisions).toBe(item.stored);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(source);
    const id = await activateNativeMinorOwner(page, item);
    const capture = async () => ({ x: await captureNativeMinorOwner(page, type, 'x'), y: await captureNativeMinorOwner(page, type) });
    const initial = await capture();
    assertXYMinorAxis(initial.x, item.count, item.major, item.minor);
    expect(initial.y.accepted).toMatchObject({ count: 3, extent: 'full' });
    const root = page.locator('#' + type + 'Page:not([hidden])');
    const ready = () => waitForOwnerReady(page, { type, expectedTabId: id, requireIdle: true, requirePublished: true });
    const edit = async (axis, from, to) => {
      await root.locator(`[data-axis-hit-target="1"][data-axis-key="${axis}"]`).first().click();
      const count = page.getByRole('spinbutton', { name: 'Minor ticks per interval' });
      await expect(count).toHaveValue(String(from));
      await expect(page.getByRole('combobox', { name: 'Minor tick extent' })).toHaveValue('full');
      await count.fill(String(to));
      await count.press('Tab');
      await ready();
      await page.keyboard.press('Escape');
    };
    await root.locator('#' + type + 'Svg').screenshot({ path: testInfo.outputPath('xy-import.png') });
    await edit('x', item.count, 4);
    const xEdited = await capture();
    assertXYMinorAxis(xEdited.x, 4, item.major, item.edited);
    expect(xEdited.y).toEqual(initial.y);
    await edit('y', 3, 5);
    const both = await capture();
    expect(both.x).toEqual(xEdited.x);
    expect(both.y.accepted).toMatchObject({ count: 5, extent: 'full' });
    expect(both.y.live).toEqual(both.y.accepted);
    expect(both.y.data).toEqual(initial.y.data);
    await installPrismCopyProbe(page, 'nativeXYMinorCopy', original.toString('base64'), path.basename(source));
    await root.getByRole('tab', { name: 'General', exact: true }).click();
    await root.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Export Prism copy', exact: true })).toBeEnabled({ timeout: 30000 });
    const bytes = await exportPrismCopy(page, 'nativeXYMinorCopy');
    const after = await JSZip.loadAsync(bytes, { checkCRC32: true });
    const names = zip => Object.keys(zip.files).filter(name => !zip.files[name].dir).sort();
    expect(names(after)).toEqual(names(before));
    for (const name of names(before).filter(name => name !== member)) expect(await after.file(name).async('nodebuffer')).toEqual(await before.file(name).async('nodebuffer'));
    const expected = new Uint8Array(raw);
    const view = new DataView(expected.buffer);
    view.setUint16(nativeReader.locateAxisMinorTickFields(outer, 'x').countOffset, 5, true);
    view.setUint16(nativeReader.locateAxisMinorTickFields(outer, 'primaryY').countOffset, 6, true);
    expect(await after.file(member).async('uint8array')).toEqual(expected);
    expect(fs.readFileSync(source)).toEqual(original);
    fs.writeFileSync(testInfo.outputPath(`${item.name}-xy-ui-copy.prism`), bytes);
    await root.locator('#' + type + 'Svg').screenshot({ path: testInfo.outputPath('xy-edited.png') });
    for (const state of [xEdited, initial]) {
      expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id)).toBe(true);
      await ready();
      expect(await capture()).toEqual(state);
    }
    for (const state of [xEdited, both]) {
      expect(await page.evaluate(id => Shared.undoManager.redo({ tabId: id }), id)).toBe(true);
      await ready();
      expect(await capture()).toEqual(state);
    }
    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: type });
    await activateNativeMinorOwner(page, item);
    expect(await capture()).toEqual(both);
  });

  test(`fixed X minor policy ${item.name} fresh desktop reimport`, async ({ page }, testInfo) => {
    const directory = process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR;
    const source = directory && path.join(directory, `axis-minor-x-${item.name}-ui-resaved.prism`);
    test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR', source), '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External native X minor policy reference required.');
    test.setTimeout(150000);
    const { type } = item;
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(source);
    await activateNativeMinorOwner(page, item);
    const capture = async () => ({ x: await captureNativeMinorOwner(page, type, 'x'), y: await captureNativeMinorOwner(page, type) });
    const state = await capture();
    assertXYMinorAxis(state.x, 4, item.major, item.edited);
    // Native desktop vector witness for the independent Y lattice, with
    // full-edge marks and dense labels retained on the explicit-width case.
    const [min, max, step] = item.name === 'line-x' ? [180, 420, 90]
      : item.name === 'scatter-width-xy' ? [0, 30, 0.5] : [0, 30, 20];
    const major = Array.from({ length: Math.floor((max - min) / step) + 1 }, (_, i) => min + i * step);
    const minor = major.flatMap(v => Array.from({ length: 5 }, (_, i) => v + (i + 1) * step / 6)).filter(v => v <= max);
    assertXYMinorAxis(state.y, 5, major, minor);
    const root = page.locator('#' + type + 'Page:not([hidden])');
    await root.locator('#' + type + 'Svg').screenshot({ path: testInfo.outputPath('xy-fresh-reimport.png') });
    for (const [axis, count] of [['x', '4'], ['y', '5']]) {
      await root.locator(`[data-axis-hit-target="1"][data-axis-key="${axis}"]`).first().click();
      await expect(page.getByRole('spinbutton', { name: 'Minor ticks per interval' })).toHaveValue(count);
      await expect(page.getByRole('combobox', { name: 'Minor tick extent' })).toHaveValue('full');
      await page.keyboard.press('Escape');
    }
    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: type });
    await activateNativeMinorOwner(page, item);
    expect(await capture()).toEqual(state);
  });
}



// Preserve the actual mounted scene and its screen-to-graph scale alongside
// the existing screenshot, so native PDF comparisons do not confuse Fit zoom
// with a different native font, stroke or physical axis size.
async function captureNativeMinorVisualFrame(root, type, testInfo, stem) {
  const svg = root.locator('#' + type + 'Svg');
  const frame = await svg.evaluate(node => {
    const rect = node.getBoundingClientRect();
    const matrix = node.getScreenCTM();
    const bounds = element => {
      const box = element.getBoundingClientRect();
      return { x: box.x - rect.x, y: box.y - rect.y, width: box.width, height: box.height };
    };
    return {
      viewport: { width: rect.width, height: rect.height, devicePixelRatio: window.devicePixelRatio },
      transform: { a: matrix.a, b: matrix.b, c: matrix.c, d: matrix.d, e: matrix.e - rect.x, f: matrix.f - rect.y },
      axisLength: ['x', 'y'].map(axis => Number(node.getAttribute('data-cartesian-axis-length-' + axis))),
      text: [...node.querySelectorAll('text')].map(element => {
        const style = getComputedStyle(element);
        return {
          role: element.getAttribute('data-font-role'), text: element.textContent,
          fontFamily: style.fontFamily, fontSize: style.fontSize, fontWeight: style.fontWeight,
          fill: style.fill, bounds: bounds(element)
        };
      }),
      minor: [...node.querySelectorAll('[data-axis-minor-tick]')].map(element => ({
        axis: element.getAttribute('data-axis-minor-tick'),
        strokeWidth: getComputedStyle(element).strokeWidth, bounds: bounds(element)
      })),
      markup: node.outerHTML
    };
  });
  const { markup, ...metrics } = frame;
  fs.writeFileSync(testInfo.outputPath(stem + '.svg'), markup);
  fs.writeFileSync(testInfo.outputPath(stem + '.json'), JSON.stringify(metrics, null, 2));
  await svg.screenshot({ path: testInfo.outputPath(stem + '.png') });
  return metrics;
}

async function captureNativeMinorDownloadedPng(page, root, type, testInfo, stem) {
  const controls = root.locator('#' + type + 'ExportControls');
  await controls.getByRole('button', { name: 'Download', exact: true }).click();
  await controls.getByRole('menuitem', { name: 'PNG', exact: true }).click();
  const suggestedFilename = type + '.png';
  await page.waitForFunction(name => Boolean(window.__r07GraphitixPngExports?.[name]), suggestedFilename);
  const exported = await page.evaluate(name => window.__r07GraphitixPngExports[name], suggestedFilename);
  const bytes = Buffer.from(exported.base64, 'base64');
  expect(exported.type).toBe('image/png');
  expect(bytes.byteLength).toBe(exported.size);
  expect(bytes.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const outputPath = testInfo.outputPath(stem + '-download.png');
  fs.writeFileSync(outputPath, bytes);
  return {
    path: outputPath,
    suggestedFilename,
    mimeType: exported.type,
    byteLength: bytes.byteLength,
    sha256: require('node:crypto').createHash('sha256').update(bytes).digest('hex')
  };
}

async function installGraphitixPngCapture(page) {
  // Keep the Download control and capture bytes where Chromium's native picker starts.
  await page.addInitScript(() => {
    window.__r07GraphitixPngExports = {};
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async ({ suggestedName }) => ({
        createWritable: async () => ({
          write: async blob => {
            const bytes = new Uint8Array(await blob.arrayBuffer());
            let binary = '';
            for (let offset = 0; offset < bytes.length; offset += 0x8000) {
              binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
            }
            window.__r07GraphitixPngExports[suggestedName] = {
              base64: btoa(binary), type: blob.type, size: blob.size
            };
          },
          close: async () => {}
        })
      })
    });
  });
}

async function capturePhysicalXYTicks(page, type) {
  return page.evaluate(type => {
    const tab = Main.session.getActiveTab();
    const svg = document.querySelector('#' + type + 'Page:not([hidden]) #' + type + 'Svg');
    const projection = payload => {
      const a = payload.config.axis;
      return { strokeWidth: a.strokeWidth, ...Object.fromEntries(['X', 'Y'].flatMap(suffix =>
        ['majorTickLength', 'minorTickLengthPercent', 'minorTickStroke', 'tickLengthReference']
          .map(field => [field + suffix, a[field + suffix]]))) };
    };
    const metrics = mark => ({width: Number(getComputedStyle(mark).strokeWidth.replace('px','')),
      opacity: Number(getComputedStyle(mark).opacity), cap: getComputedStyle(mark).strokeLinecap,
      length: Math.hypot(Number(mark.getAttribute('x2')) - Number(mark.getAttribute('x1')),
        Number(mark.getAttribute('y2')) - Number(mark.getAttribute('y1')))});
    const axes = Object.fromEntries(['x','y'].map(axis => {
      const spine = svg.querySelector(`[data-axis-control="1"][data-axis-key="${axis}"]:not([stroke="transparent"])`);
      if(!spine) throw Error('Missing published axis ' + axis);
      const perp = axis === 'x' ? 'y' : 'x';
      const role = spine.closest('[data-axis-presentation-role]');
      const center = Number(spine.getAttribute(perp+'1'));
      const positions = [...role.querySelectorAll(`[data-font-role="${axis}Tick"]`)].map(n=>Number(n.getAttribute(axis)));
      const major = [...role.querySelectorAll('line')].filter(mark => !mark.hasAttribute('data-axis-minor-tick')
        && mark.getAttribute('stroke') !== 'transparent' && mark.dataset.axisHitTarget !== '1'
        && Number(mark.getAttribute(axis+'1')) === Number(mark.getAttribute(axis+'2'))
        && [Number(mark.getAttribute(perp+'1')),Number(mark.getAttribute(perp+'2'))].includes(center)
        && positions.some(value=>Math.abs(value-Number(mark.getAttribute(axis+'1')))<1e-6));
      const minor = [...role.querySelectorAll(`[data-axis-minor-tick="${axis}"]`)];
      return [axis,{spine:metrics(spine),major:major.map(metrics),minor:minor.map(metrics),positions}];
    }));
    return {accepted:projection(tab.payload),live:projection(Components[type].getPayload({tabId:tab.id})),axes};
  },type);
}

function assertPhysicalXYTicks(paint, width, counts) {
  expect(paint.live).toEqual(paint.accepted);
  expect(paint.accepted.strokeWidth).toBe(width);
  for(const [index,axis] of ['x','y'].entries()) {
    const suffix=axis.toUpperCase();
    expect(paint.accepted['majorTickLength'+suffix]).toBe(7.2);
    expect(paint.accepted['minorTickLengthPercent'+suffix]).toBeCloseTo(100*22/45,9);
    expect(paint.accepted['minorTickStroke'+suffix]).toBe('axis');
    expect(paint.accepted['tickLengthReference'+suffix]).toBe('edge');
    const frame=paint.axes[axis];
    expect(frame.spine.width).toBe(width);
    expect(frame.major.length).toBeGreaterThanOrEqual(3);
    expect(frame.minor).toHaveLength(counts[index]);
    for(const [marks,reach] of [[frame.major,7.2+width/2],[frame.minor,3.52+width/2]]){
      for(const mark of marks){
        expect(mark.width).toBe(width);
        expect(mark.length).toBeCloseTo(reach,7);
        expect(mark.opacity).toBe(1);
        expect(mark.cap).toBe('butt');
      }
    }
  }
}

async function exportPhysicalXYCopy(page, root, source, original, graphId, testInfo, stem, options = {}) {
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await installPrismCopyProbe(page,'physicalXYCopy',original.toString('base64'),path.basename(source));
  await root.getByRole('tab',{name:'General',exact:true}).click();
  await root.getByRole('button',{name:'Save changes',exact:true}).click();
  await expect(page.getByRole('button',{name:'Export Prism copy',exact:true})).toBeEnabled({timeout:30000});
  const bytes=await exportPrismCopy(page,'physicalXYCopy');
  const before=await JSZip.loadAsync(original,{checkCRC32:true});
  const after=await JSZip.loadAsync(bytes,{checkCRC32:true});
  const names=zip=>Object.keys(zip.files).filter(name=>!zip.files[name].dir).sort();
  const member=`graphs/${graphId}/data.bin`;
  const expectedChangedMembers=new Set([member,...(options.expectedChangedMembers||[])]);
  expect(names(after)).toEqual(names(before));
  const changedMembers=[];
  for(const name of names(before)){
    const [beforeBytes,afterBytes]=await Promise.all([before.file(name).async('nodebuffer'),after.file(name).async('nodebuffer')]);
    if(!beforeBytes.equals(afterBytes))changedMembers.push(name);
    if(!expectedChangedMembers.has(name))expect(afterBytes).toEqual(beforeBytes);
  }
  if(options.expectedChangedMembers)expect(changedMembers.sort()).toEqual([...expectedChangedMembers].sort());
  fs.writeFileSync(testInfo.outputPath(stem+'.prism'),bytes);
  return nativeReader.parseOuter(await after.file(member).async('uint8array'));
}

async function setManualScaleBarAnchors(host,ready,target){
  const field=name=>host.locator(`[data-axis-presentation-field="${name}"]`);
  for(const axis of ['X','Y']){
    const mode=field(`scaleBar${axis}AnchorMode`),anchorX=field(`scaleBar${axis}AnchorX`),anchorY=field(`scaleBar${axis}AnchorY`);
    if(await mode.inputValue()==='inherit'){
      await expect(anchorX).toBeDisabled();await expect(anchorY).toBeDisabled();
      await mode.selectOption('manual');await ready();
    }
    await expect(anchorX).toBeEnabled();await expect(anchorY).toBeEnabled();
  }
  for(const [index,axis] of ['X','Y'].entries()){
    for(const [coordinate,offset] of ['X','Y'].entries()){
      const control=field(`scaleBar${axis}Anchor${offset}`);
      await control.fill(String(target[index][coordinate]));
      await control.press('Tab');await ready();
    }
  }
}

async function readGraphWidth(root,keepOpen=false){
  const options=root.locator('.graph-controls-header .resizer-options-summary');
  if(await options.locator('..').getAttribute('open')===null)await options.click();
  const width=root.getByRole('spinbutton',{name:'Graph width in pixels',exact:true});
  await expect(width).toBeVisible();
  const value=Number(await width.inputValue());
  if(!keepOpen)await options.click();
  return value;
}

async function captureNativeScaleBarWriteState(page,type){
  return page.evaluate(type=>{
    const tab=Main.session.getActiveTab(),svg=document.querySelector(`#${type}Page:not([hidden]) #${type}Svg`);
    const plot={x:Number(svg.dataset.cartesianPlotX),y:Number(svg.dataset.cartesianPlotY),
      width:Number(svg.dataset.cartesianPlotWidth),height:Number(svg.dataset.cartesianPlotHeight)};
    const bottom=plot.y+plot.height;
    return {graphId:tab.prismBinding?.graphId,tableId:tab.prismBinding?.tableId,
      accepted:tab.payload.config.axisPresentation2d,live:Components[type].getPayload({tabId:tab.id}).config.axisPresentation2d,
      data:tab.payload.data,viewBox:svg.getAttribute('viewBox'),plot,
      bars:[...svg.querySelectorAll('[data-presentation-part="scale-bar"]')].map(node=>{
        const [x1,y1,x2,y2]=['x1','y1','x2','y2'].map(key=>Number(node.getAttribute(key)));
        return {axis:node.dataset.frameEdge,anchor:[x1-plot.x,y1-bottom],length:Math.hypot(x2-x1,y2-y1),width:parseFloat(getComputedStyle(node).strokeWidth)};
      })};
  },type);
}

async function editVisibleXYSourceCell(page,root,type,id){
  const target=await page.evaluate(type=>{
    const tab=Main.session.getActiveTab(),rows=tab.payload.data;
    const candidates=rows.map((row,index)=>({row,index})).filter(({row,index})=>index>0&&index<rows.length-1&&Array.isArray(row))
      .sort((a,b)=>Math.abs(a.index-rows.length/2)-Math.abs(b.index-rows.length/2));
    const values=rows.flat();
    const number=value=>typeof value==='number'?value:typeof value==='string'&&value.trim()!==''?Number(value):NaN;
    for(const {row,index} of candidates){
      for(let column=row.length-1;column>=0;column--){
        const beforeValue=number(row[column]);
        if(!Number.isFinite(beforeValue))continue;
        if(values.filter(candidate=>number(candidate)===beforeValue).length!==1)continue;
        return {row:index,column,beforeValue,tableId:tab.prismBinding?.tableId};
      }
    }
    throw new Error(`${type} has no unique visible interior numeric source cell`);
  },type);
  expect(target.tableId).toBeTruthy();
  const component=type==='line'?'Line':'Scatter';
  const dataGroup=root.getByRole('grid',{name:`${component} data table`})
    .getByRole('rowgroup',{name:`${component} data table horizontal scroll area`});
  const cell=dataGroup.getByRole('gridcell',{name:String(target.beforeValue),exact:true});
  await expect(cell).toHaveCount(1);
  const delta=Math.max(0.01,Math.abs(target.beforeValue)*0.001);
  const value=Number((target.beforeValue+delta).toPrecision(12));
  expect(value).not.toBe(target.beforeValue);
  await cell.dblclick();
  const editor=cell.locator('input');
  await expect(editor).toBeVisible();
  await editor.fill(String(value));
  await page.keyboard.press('Enter');
  await waitForOwnerReady(page,{type,expectedTabId:id,requireIdle:true,requirePublished:true});
  await expect(dataGroup.getByRole('gridcell',{name:String(value),exact:true})).toHaveCount(1);
  return {...target,value};
}

for(const item of [
  {type:'line',graphId:'6F17C452-2A15-4927-A826-2FA3DABF89EB'},
  {type:'scatter',graphId:'425B6327-6132-4E4B-AC19-380AA57B5495'}
]){
  const {type,graphId}=item;
  const directory=process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR;
  const capture=page=>page.evaluate(type=>{
    const tab=Main.session.getActiveTab();
    const project=p=>({policy:p.config.markerSizePolicy,layout:p.config.legendLayout,
      size:p.config.dotSize,series:p.config.seriesStyles??p.config.labelStyles,
      override:p.config.dotSizeOverrideRaw,manual:p.config.dotSizeOverrideEnabled,data:p.data});
    const svg=document.querySelector('#'+type+'Page:not([hidden]) #'+type+'Svg');
    const diameter=node=>{const b=node.getBBox();return Math.max(b.width,b.height);};
    const marks=[...svg.querySelectorAll('[data-'+type+'-point-interaction]:not([data-point-proxy="1"])')];
    return JSON.parse(JSON.stringify({accepted:project(tab.payload),
      live:project(Components[type].getPayload({tabId:tab.id})),marks:marks.map(diameter),
      legend:[...svg.querySelectorAll(type==='line'?'[data-legend-marker]':'[data-legend-swatch]')].map(diameter),
      samples:[...svg.querySelectorAll('[data-legend-line]')].map(sample=>{
        const index=sample.dataset.legendIndex;
        const label=sample.closest('[data-legend-origin-x]').querySelector(`[data-legend-font-index="${index}"]`);
        const x1=Number(sample.getAttribute('x1')),x2=Number(sample.getAttribute('x2'));
        return {width:x2-x1,gap:Number(label.getAttribute('x'))-x2,y:Number(sample.getAttribute('y1'))};
      })}));
  },type);
  const check=(state,radius)=>{
    expect(state.accepted.policy).toBe('fixed');
    expect(state.live).toEqual(state.accepted);
    expect(state.marks.length).toBeGreaterThan(0);
    if(type==='line'){
      expect(state.legend.length).toBe(3);
      expect(state.accepted.layout).toMatchObject({matchMarkers:true,sampleWidthPx:20.48,sampleGapPx:11.52,rowPitchPx:25.6});
      expect(state.samples).toHaveLength(3);
      for(const sample of state.samples){
        expect(sample.width).toBeCloseTo(20.48,2);
        expect(sample.gap).toBeCloseTo(11.52,2);
      }
      for(let i=1;i<state.samples.length;i++) expect(state.samples[i].y-state.samples[i-1].y).toBeCloseTo(25.6,2);
    }
    for(const diameter of [...state.marks,...state.legend]) expect(diameter).toBeCloseTo(radius*2,2);
  };
  test(type+' native calibrated marker dimensions ordinary UI and exact copy',async({page},testInfo)=>{
    const source=directory&&path.join(directory,type+'-6-resaved.prism');
    test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR',source),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Retained calibrated native marker fixture required.');
    test.setTimeout(180000);
    const original=fs.readFileSync(source);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1600,height:1000});
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(source);
    let id=await activateNativeMinorOwner(page,item);
    const root=page.locator('#'+type+'Page:not([hidden])');
    const ready=()=>waitForOwnerReady(page,{type,expectedTabId:id,requireIdle:true,requirePublished:true});
    const before=await capture(page);check(before,5.76);
    await captureNativeMinorVisualFrame(root,type,testInfo,'marker-import');
    const point=root.locator('#'+type+'Plot [data-'+type+'-point-interaction]:not([data-point-proxy="1"])');
    const hit=await point.evaluateAll(nodes=>{
      for(const node of nodes){
        const b=node.getBoundingClientRect();
        for(const x of [0.5,0.25,0.75])for(const y of [0.5,0.25,0.75]){
          const px=b.left+b.width*x,py=b.top+b.height*y;
          if(b.width&&b.height&&node.contains(document.elementFromPoint(px,py)))return {x:px,y:py};
        }
      }
      return null;
    });
    expect(hit).not.toBeNull();await page.mouse.click(hit.x,hit.y);
    const toolbar=page.locator('.font-toolbar-host[data-font-toolbar-scope="'+type+'"]').last();
    await expect(toolbar).toBeVisible();
    await toolbar.locator('.additional-line-controls-panel__field--scope select').first().selectOption('global');
    await toolbar.locator('.shared-shape-color-swatch').first().click();
    await expect(page.getByRole('dialog',{name:'Color picker'}).locator('[data-marker-size-policy-field="fixed"]')).toBeChecked();
    const size=page.getByRole('dialog',{name:'Color picker'}).getByRole('spinbutton',{name:'Half-size (px)',exact:true});
    await size.fill('9.6');await size.press('Tab');await expect(size).toHaveValue('9.6');
    await page.keyboard.press('Escape');await ready();
    const edited=await capture(page);check(edited,9.6);expect(edited.accepted.data).toEqual(before.accepted.data);
    await captureNativeMinorVisualFrame(root,type,testInfo,'marker-edited');
    const out=await exportPhysicalXYCopy(page,root,source,original,graphId,testInfo,type+'-physical-marker');
    const zip=await JSZip.loadAsync(original,{checkCRC32:true});
    const nativeBefore=nativeReader.parseOuter(await zip.file('graphs/'+graphId+'/data.bin').async('uint8array'));
    const bytes=nativeBefore.bytes.slice(),view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    for(const f of Object.values(nativeReader.locateSeriesStyleFields(nativeBefore))){
      view.setUint8(f.symbolSize.offset,10);
      view.setUint8(f.plotRecordStart+62,10);
      view.setFloat32(f.explicitSymbolSize.offset,10,true);
    }
    expect(Buffer.from(out.bytes)).toEqual(Buffer.from(bytes));
    expect(nativeReader.extractCalibratedXYMarkerProfile(out).series.every(s=>s.nominal===10)).toBe(true);
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);await ready();
    check(await capture(page),5.76);
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),id)).toBe(true);await ready();
    check(await capture(page),9.6);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'physical-marker'});
    await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:type});
    id=await activateNativeMinorOwner(page,item);check(await capture(page),9.6);
    expect(fs.readFileSync(source)).toEqual(original);
  });
  test(type+' native calibrated marker dimensions desktop copy reimport',async({page},testInfo)=>{
    const source=directory&&path.join(directory,type+'-physical-marker-roundtrip.prism');
    test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR',source),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Actual desktop-resaved physical marker copy required.');
    test.setTimeout(120000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1600,height:1000});
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(source);
    await activateNativeMinorOwner(page,item);
    check(await capture(page),9.6);
    await captureNativeMinorVisualFrame(page.locator('#'+type+'Page:not([hidden])'),type,testInfo,'marker-roundtrip');
  });
}

for(const size of [3,6,10,'manual']){
test(`line native calibrated sample anchor ${size} physical position and persistence`,async({page},testInfo)=>{
  const directory=process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR;
  const manual=size==='manual';
  const receiptDir=directory&&path.join(directory,'..','prism-t13-native-lut-20261216','manual-anchor-native-desktop');
  const source=directory&&(manual?path.join(receiptDir,`legend-anchor-${testInfo.project.name}.prism`):path.join(directory,`line-${size}-resaved.prism`));
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR',source),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Calibrated native sample anchor reference required.');
  const evidence=JSON.parse(fs.readFileSync(path.join(manual?receiptDir:directory,'legend-anchor-oracle.json'),'utf8'))[manual?testInfo.project.name:size];
  const oracle=manual?{sourceSha256:evidence.resavedSha256,sampleOffsets:evidence.scene.offsets}:evidence;
  const original=fs.readFileSync(source),graphId='6F17C452-2A15-4927-A826-2FA3DABF89EB';
  expect(require('node:crypto').createHash('sha256').update(original).digest('hex')).toBe(oracle.sourceSha256);
  const item={type:'line',graphId};
  test.setTimeout(150000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1600,height:1000});
  await page.goto('/index.html');
  await page.locator('#welcomeGraphFileInput').setInputFiles(source);
  let id=await activateNativeMinorOwner(page,item);
  const read=()=>page.evaluate(()=>{
    const svg=document.querySelector('#linePage:not([hidden]) #lineSvg');
    const frame=svg.dataset,tab=Main.session.getActiveTab();
    const samples=[...svg.querySelectorAll('[data-legend-line]')].map(line=>{
      const m=svg.getScreenCTM().inverse().multiply(line.getScreenCTM());
      const p=new DOMPoint(Number(line.getAttribute('x1')),Number(line.getAttribute('y1'))).matrixTransform(m);
      return [p.x-Number(frame.cartesianPlotX),p.y-Number(frame.cartesianPlotY)];
    });
    return {samples,position:tab.payload.config.labelPositions?.legend??null,
      frame:tab.payload.config.frameLayout??tab.payload.config.cartesianFrameLayout,
      plot:[Number(frame.cartesianPlotWidth),Number(frame.cartesianPlotHeight)]};
  });
  const before=await read();
  expect(before.samples).toHaveLength(3);
  for(let i=0;i<3;i++) for(let k=0;k<2;k++) expect(Math.abs(before.samples[i][k]-oracle.sampleOffsets[i][k]),JSON.stringify(before)).toBeLessThan(0.06);
  if(size!==6&&!manual) return;
  const root=page.locator('#linePage:not([hidden])');
  const label=root.locator('[data-legend-drag-contract] text').first();
  await label.hover();
  const start=await label.evaluate(node=>{
    const rect=node.getBoundingClientRect(),m=node.ownerSVGElement.getScreenCTM();
    const svg=node.ownerSVGElement;
    const points={};
    svg.addEventListener('pointerdown',event=>{
      const p=new DOMPoint(event.clientX,event.clientY).matrixTransform(svg.getScreenCTM().inverse());
      points.start=[p.x,p.y];
    },{capture:true,once:true});
    window.addEventListener('pointerup',event=>{
      const p=new DOMPoint(event.clientX,event.clientY).matrixTransform(svg.getScreenCTM().inverse());
      points.end=[p.x,p.y];
    },{capture:true,once:true});
    window.__nativeLegendGesture=points;
    return {x:rect.x+rect.width/2,y:rect.y+rect.height/2,dx:-32*m.a+24*m.c,dy:-32*m.b+24*m.d};
  });
  await page.mouse.move(start.x,start.y);await page.mouse.down();
  await page.mouse.move(start.x+start.dx,start.y+start.dy,{steps:10});await page.mouse.up();
  const ready=()=>waitForOwnerReady(page,{type:'line',expectedTabId:id,requireIdle:true,requirePublished:true});
  await ready();
  const moved=await read();
  expect(moved.position).not.toBeNull();
  // Firefox quantizes pointer coordinates to CSS pixels. Compare against
  // the actual delivered gesture in SVG space, not automation's fractional request.
  const gesture=await page.evaluate(()=>window.__nativeLegendGesture);
  const delta=gesture.end.map((value,k)=>value-gesture.start[k]);
  expect(Math.abs(delta[0]+32)).toBeLessThan(2);
  expect(Math.abs(delta[1]-24)).toBeLessThan(2);
  for(let i=0;i<3;i++) for(let k=0;k<2;k++) expect(Math.abs(moved.samples[i][k]-before.samples[i][k]-delta[k])).toBeLessThan(0.06);
  let edited=moved;
  const captureFrame=()=>page.evaluate(()=>{
    const tab=Main.session.getActiveTab();
    const box=document.querySelector('#linePage:not([hidden]) .svgbox');
    return {layout:tab.layoutState?.svgBox,live:{style:box.getAttribute('style'),dataset:{...box.dataset}},
      captured:Shared.componentLayout.captureStateFor('line',{tabId:tab.id,exact:true,preparation:true})?.svgBox,
      sizing:tab.payload.meta?.graphSizing,history:Shared.undoManager.getTabHistoryInfo(tab.id),
      view:tab.layoutState?.graphView,revision:tab.userRevision};
  });
  let resizeBefore,resizeAfter;
  if(manual){
    resizeBefore=await captureFrame();
    const options=root.locator('.graph-controls-header .resizer-options-summary');
    await options.click();
    const width=root.getByRole('spinbutton',{name:'Graph width in pixels',exact:true});
    await expect(width).toBeVisible();
    const originalWidth=Number(await width.inputValue());
    await width.focus();await width.press('Control+A');
    await width.pressSequentially(String(Math.round(originalWidth+32)));await width.press('Enter');
    await ready();
    edited=await read();
    resizeAfter=await captureFrame();
    expect(resizeAfter.history.labels.slice(resizeBefore.history.stackLength)).toEqual([expect.stringMatching(/^resize:.*:keyboard-x$/)]);
    expect(edited.plot[0]).toBeGreaterThan(moved.plot[0]+20);
    // The ordinary drag stores a right-reserve position; sample-start is
    // the native codec's physical measurement, not an ordinary owner anchor.
    expect(moved.position.anchor).toBe('right-reserve');
    expect(edited.position).toEqual(moved.position);
    await captureNativeMinorVisualFrame(root,'line',testInfo,'manual-legend-resized');
  }
  const out=await exportPhysicalXYCopy(page,root,source,original,graphId,testInfo,'line-legend-anchor');
  const placement=nativeReader.locateLegendPlacement(out).value;
  fs.writeFileSync(testInfo.outputPath('anchor-scenes.json'),JSON.stringify({before,moved,edited,placement},null,2));
  expect(placement.anchor).toBe('sample-start');
  expect(Math.abs(placement.offsetX-edited.samples[0][0])).toBeLessThan(0.09);
  expect(Math.abs(placement.offsetY-edited.samples[0][1])).toBeLessThan(0.09);
  if(manual){
    // Axis lengths are the physical rendering authority. The native drawing
    // cache can retain a pre-existing rectangle/axis difference; resizing must
    // preserve that difference rather than silently normalize the source.
    const zip=await JSZip.loadAsync(original);
    const sourceOuter=nativeReader.parseOuter(await zip.file('graphs/'+graphId+'/data.bin').async('uint8array'));
    const sourceFrame=nativeReader.locateCartesianFrameResize(sourceOuter);
    const finalFrame=nativeReader.locateCartesianFrameResize(out);
    const finalAxis=nativeReader.extractAxisGeometry(out);
    expect(Math.abs(finalAxis.x.cssPixelsAt96Dpi-edited.plot[0])).toBeLessThan(0.09);
    expect(finalAxis.y.cssPixelsAt96Dpi).toBe(edited.plot[1]);
    expect(finalFrame.units[1]).toBe(sourceFrame.units[1]);
    const dx=finalFrame.units[0]-sourceFrame.units[0];
    expect(finalFrame.rectTuple).toEqual(sourceFrame.rectTuple.map(([left,top,right,bottom])=>[left,top,right+dx,bottom]));
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);await ready();
    fs.writeFileSync(testInfo.outputPath('resize-history.json'),JSON.stringify({before:resizeBefore,after:resizeAfter,undo:await captureFrame()},null,2));
    expect(await read()).toEqual(moved);
  }
  expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);await ready();
  expect((await read()).samples).toEqual(before.samples);
  expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),id)).toBe(true);await ready();
  expect((await read()).samples).toEqual(moved.samples);
  if(manual){
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),id)).toBe(true);await ready();
    expect(await read()).toEqual(edited);
  }
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'legend-sample-anchor'});
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'line'});
  id=await activateNativeMinorOwner(page,item);
  expect((await read()).samples).toEqual(edited.samples);
  if(manual) expect(await read()).toEqual(edited);
});
}

for(const composed of [false,true]){
test(`line native ${composed?'composed resized':'manually positioned'} legend desktop copy reimports physical sample geometry`,async({page},testInfo)=>{
  const directory=process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR;
  const receiptDir=directory&&path.join(directory,'..','prism-t13-native-lut-20261216',composed?'condition-and-legend-native-desktop':'manual-anchor-native-desktop');
  const browser=testInfo.project.name;
  const source=receiptDir&&path.join(receiptDir,`${composed?'legend-composed':'legend-anchor'}-${browser}.prism`);
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR',source),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Actual manually positioned native legend desktop copy required.');
  const oracle=JSON.parse(fs.readFileSync(path.join(receiptDir,composed?'composed-legend-oracle.json':'legend-anchor-oracle.json'),'utf8'))[browser];
  expect(require('node:crypto').createHash('sha256').update(fs.readFileSync(source)).digest('hex')).toBe(oracle.resavedSha256);
  test.setTimeout(120000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1600,height:1000});
  await page.goto('/index.html');
  await page.locator('#welcomeGraphFileInput').setInputFiles(source);
  await activateNativeMinorOwner(page,{type:'line',graphId:'6F17C452-2A15-4927-A826-2FA3DABF89EB'});
  const scene=await page.evaluate(()=>{
    const svg=document.querySelector('#linePage:not([hidden]) #lineSvg');
    return [...svg.querySelectorAll('[data-legend-line]')].map(line=>{
      const m=svg.getScreenCTM().inverse().multiply(line.getScreenCTM());
      const start=new DOMPoint(Number(line.getAttribute('x1')),Number(line.getAttribute('y1'))).matrixTransform(m);
      const end=new DOMPoint(Number(line.getAttribute('x2')),Number(line.getAttribute('y2'))).matrixTransform(m);
      return {offset:[start.x-Number(svg.dataset.cartesianPlotX),start.y-Number(svg.dataset.cartesianPlotY)],
        width:Math.hypot(end.x-start.x,end.y-start.y),stroke:parseFloat(getComputedStyle(line).strokeWidth)};
    });
  });
  expect(scene).toHaveLength(3);
  if(composed){
    const axis=await page.evaluate(()=>{
      const {dataset}=document.querySelector('#linePage:not([hidden]) #lineSvg');
      return [Number(dataset.cartesianPlotWidth),Number(dataset.cartesianPlotHeight)];
    });
    expect(axis).toEqual(oracle.graphitix.plot);
    axis.forEach((value,i)=>expect(Math.abs(value-oracle.scene.axes[i])).toBeLessThan(0.09));
  }
  for(let i=0;i<scene.length;i++){
    for(let k=0;k<2;k++) expect(Math.abs(scene[i].offset[k]-oracle.scene.offsets[i][k])).toBeLessThan(0.09);
    expect(Math.abs(scene[i].width-oracle.scene.widths[i])).toBeLessThan(0.06);
    expect(Math.abs(scene[i].stroke-oracle.scene.strokes[i])).toBeLessThan(0.06);
  }
  await captureNativeMinorVisualFrame(page.locator('#linePage:not([hidden])'),'line',testInfo,'manual-anchor-reimport');
});
}

for(const [hidden,nextHidden] of [
  [[0],[1]], [[1],[2]], [[2],[0,2]], [[0,2],[0,1,2]], [[0,1,2],[0]]
]){
test('native selective Line legend retains exact source occurrences and row slots '+hidden.join('-'),async({page},testInfo)=>{
  const directory=process.env.GRAPHITIX_PRISM_LEGEND_MEMBERSHIP_DIR;
  const source=directory&&path.join(directory,'hidden-'+hidden.join('-')+'-resaved.prism');
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_LEGEND_MEMBERSHIP_DIR',source),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Retained selective legend fixture required.');
  test.setTimeout(120000);
  const type='line',graphId='6F17C452-2A15-4927-A826-2FA3DABF89EB';
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1600,height:1000});
  await page.goto('/index.html');
  await page.locator('#welcomeGraphFileInput').setInputFiles(source);
  let id=await activateNativeMinorOwner(page,{type,graphId});
  const capture=()=>page.evaluate(id=>{
    const tab=Main.session.workspaceState.tabs.find(t=>t.id===id);
    const binding=tab.prismBinding;
    const source=Shared.datasetPresentation.legendOccurrences.ownerSource(tab);
    return {membership:tab.payload.config.legendMembership??null,showLegend:tab.payload.config.showLegend,
      sourceId:source?.sourceEvidence?.sourceIdentity,sourceColumns:source?.sourceEvidence?.columnIds,
      dataSetIds:tab.payload.config.prismDatasetIds,
      records:tab.payload.config.prismDatasetPresentation,
      binding:{dataFormat:binding.dataFormat,tableType:binding.tableType,
        graphDatasetIds:binding.graphDatasetIds,graphPlotIds:binding.graphPlotIds,
        viewDatasetIds:binding.viewDatasetIds,projection:binding.sourceProjection,
        sourceCells:binding.sourceCellMap?.sourceCells?.slice(0,3)},
      controls:[...document.querySelectorAll('[data-legend-membership-controls] [data-legend-occurrence-id]')].map(n=>({id:n.dataset.legendOccurrenceId,state:n.value})),
      rows:[...document.querySelectorAll('#lineSvg [data-legend-viewport-content="true"] > text')].map(n=>[n.textContent,n.getAttribute('y'),n.dataset.legendFontIndex])};
  },id);
  await legendEntriesControls(page,type);
  const state=await capture();
  fs.writeFileSync(testInfo.outputPath('source-occurrences.json'),JSON.stringify(state,null,2));
  await captureNativeMinorVisualFrame(page.locator('#linePage:not([hidden])'),type,testInfo,'selective-import');
  expect(state.controls).toHaveLength(3);
  const labels=['Mean reaction time','Median reaction time','25th percentile'];
  const check=(actual,indices)=>{
    expect(actual.showLegend).toBe(true);
    expect(actual.controls.map(c=>c.state)).toEqual(labels.map((_,i)=>indices.includes(i)?'hidden':''));
    expect(actual.rows.map(r=>r[0])).toEqual(labels.filter((_,i)=>!indices.includes(i)));
    expect(actual.rows.map(r=>r[2])).toEqual(labels.map((_,i)=>String(i)).filter((_,i)=>!indices.includes(i)));
  };
  check(state,hidden);
  const root=page.locator('#linePage:not([hidden])');
  const ready=()=>waitForOwnerReady(page,{type,expectedTabId:id,requirePublished:true,requireIdle:true});
  const {fields}=await legendEntriesControls(page,type);
  for(let i=0;i<3;i++){
    await fields.nth(i).selectOption(nextHidden.includes(i)?'hidden':'');
    await ready();
  }
  const edited=await capture();
  check(edited,nextHidden);
  for(const row of state.rows){
    const retained=edited.rows.find(item=>item[0]===row[0]);
    if(retained) expect(retained).toEqual(row);
  }
  const original=fs.readFileSync(source);
  const out=await exportPhysicalXYCopy(page,root,source,original,graphId,testInfo,'legend-copy');
  const zip=await JSZip.loadAsync(original,{checkCRC32:true});
  const before=nativeReader.parseOuter(await zip.file('graphs/'+graphId+'/data.bin').async('uint8array'));
  const expected=before.bytes.slice();
  const flags=new DataView(expected.buffer,expected.byteOffset,expected.byteLength);
  for(const entry of nativeReader.extractSeriesLegendObjects(before)){
    const value=nextHidden.includes(Number(entry.plotObjectId)) ? entry.flags|0x0200 : entry.flags&~0x0200;
    flags.setUint16(entry.flagsOffset,value,true);
    flags.setUint16(entry.mirrorOffset,value,true);
  }
  expect(Buffer.from(out.bytes)).toEqual(Buffer.from(expected));
  expect(nativeReader.extractSeriesLegendObjects(out).filter(entry=>!entry.visible).map(entry=>Number(entry.plotObjectId))).toEqual(nextHidden);
  if(hidden.length===1 && hidden[0]===0){
    // The existing flag inverse cannot create/delete native drawing objects
    // or write a separate graph-wide switch. Prove refusal using the exact
    // edited owner and original bytes, including forged physical identities.
    const admission=await page.evaluate(async({graphId,encoded,occurrenceId})=>{
      const checkpoint=await Main.sessionActions.createDocumentCheckpoint(Main.tabs.getSessionActionsContext(),{
        reason:'legend-negative-preflight',snapshotKind:'document-snapshot',policyMode:'manual-save',
        captureRenderCacheBeforeSnapshot:false,includeRenderCacheInSnapshot:false});
      const tabs=checkpoint.snapshot.tabs.filter(tab=>tab.prismBinding);
      const descriptor=Main.session.workspaceState.sourceDocuments[0];
      const sourceBytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
      const outcomes={};
      for(const variant of ['positive','absent','unresolved','global','foreign-plot','foreign-source','source-text','custom-text']){
        const candidate=structuredClone(tabs);
        const owner=candidate.filter(tab=>tab.prismBinding.graphId===graphId);
        if(owner.length!==1) throw new Error('Expected exactly one native graph owner in checkpoint.');
        const config=owner[0].payload.config;
        const token=JSON.parse(occurrenceId);
        if(variant==='absent'||variant==='unresolved') config.legendMembership={...config.legendMembership,[occurrenceId]:variant};
        if(variant==='global') config.showLegend=false;
        if(variant==='source-text') config.legendText={[occurrenceId]:{mode:'source'}};
        if(variant==='custom-text') config.legendText={[occurrenceId]:{mode:'custom',text:'Explicit custom text'}};
        if(variant==='foreign-plot'||variant==='foreign-source'){
          if(variant==='foreign-plot') token[3]='foreign-native-plot';
          else {const source=JSON.parse(token[1]);source[1]='foreign-source';token[1]=JSON.stringify(source);}
          config.legendMembership={...config.legendMembership,[JSON.stringify(token)]:'hidden'};
        }
        const result=await Shared.prismWriter.preflight({sourceBytes,descriptor,
          bindings:candidate.map(tab=>({tab,binding:tab.prismBinding}))});
        outcomes[variant]={available:result.available,candidate:!!result.candidateBytes,reason:result.reason||null};
      }
      return outcomes;
    },{graphId,encoded:original.toString('base64'),occurrenceId:edited.controls[0].id});
    fs.writeFileSync(testInfo.outputPath('legend-negative-admission.json'),JSON.stringify(admission,null,2));
    expect(admission.positive).toMatchObject({available:true,candidate:true});
    for(const variant of ['absent','unresolved','global','foreign-plot','foreign-source','source-text','custom-text']){
      expect(admission[variant],variant).toMatchObject({available:false,candidate:false});
      expect(admission[variant].reason,variant).toBeTruthy();
    }
    expect(await capture()).toEqual(edited);
  }
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'selective-legend'});
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:type});
  id=await activateNativeMinorOwner(page,{type,graphId});
  await legendEntriesControls(page,type);
  expect(await capture()).toEqual(edited);
  expect(fs.readFileSync(source)).toEqual(original);
  await captureNativeMinorVisualFrame(root,type,testInfo,'selective-edited');
  const resaved=path.join(directory,'actual-desktop',hidden.join('-')+'-resaved.prism');
  if(process.env.GRAPHITIX_REQUIRE_PRIVATE_WITNESSES==='1'){
    externalFixtureUnavailable('GRAPHITIX_PRISM_LEGEND_MEMBERSHIP_DIR',resaved);
  }
  if(fs.existsSync(resaved)){
    await page.reload();
    await page.locator('#welcomeGraphFileInput').setInputFiles(resaved);
    id=await activateNativeMinorOwner(page,{type,graphId});
    await legendEntriesControls(page,type);
    const reimported=await capture();
    check(reimported,nextHidden);
    expect(reimported.rows).toEqual(edited.rows);
    expect(reimported.records.map(r=>[r.sourceId,r.plotObjectId])).toEqual(edited.records.map(r=>[r.sourceId,r.plotObjectId]));
    expect(reimported.binding.graphDatasetIds).toEqual(edited.binding.graphDatasetIds);
    expect(reimported.binding.graphPlotIds).toEqual(edited.binding.graphPlotIds);
    await captureNativeMinorVisualFrame(root,type,testInfo,'selective-desktop-reimport');
  }
});
}

test('native axis title distances are ordinary physical owner settings and export signed references', async ({page},testInfo) => {
  const item={type:'scatter',graphId:'425B6327-6132-4E4B-AC19-380AA57B5495'};
  const directory=process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR;
  const source=directory&&path.join(directory,'axis-title-distance-source.prism');
  const target=directory&&path.join(directory,'axis-title-distance-target.prism');
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR',source)||externalFixtureUnavailable('GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR',target),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External native axis title distance references required.');
  test.setTimeout(180000);
  const original=fs.readFileSync(source), expected=fs.readFileSync(target);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1600,height:1000});
  await page.goto('/index.html');
  await page.locator('#welcomeGraphFileInput').setInputFiles(source);
  let id=await activateNativeMinorOwner(page,item);
  const root=page.locator('#scatterPage:not([hidden])');
  const panel=await selectTitle(page,item.type);
  const field=(role,key)=>panel.locator(`[data-title-position-role="${role}"][data-title-position-field="${key}"]`);
  const ready=()=>waitForOwnerReady(page,{type:item.type,expectedTabId:id,requireIdle:true,requirePublished:true});
  const capture=()=>page.evaluate(()=>{
    const tab=Main.session.getActiveTab(),svg=document.querySelector('#scatterPage:not([hidden]) #scatterSvg');
    const metrics=Object.fromEntries(['x','y'].map(axis=>{
      const spine=svg.querySelector(`[data-axis-control="1"][data-axis-key="${axis}"]:not([stroke="transparent"])`);
      const title=svg.querySelector(`[data-font-role="${axis}Title"]`);
      const gap=axis==='x' ? Number(title.getAttribute('y'))-Number(spine.getAttribute('y1'))
        : Number(spine.getAttribute('x1'))-Number(title.getAttribute('x'));
      return [axis,{gap,fontSize:getComputedStyle(title).fontSize}];
    }));
    return {accepted:tab.payload.config.labelPositions,live:Components.scatter.getPayload({tabId:tab.id}).config.labelPositions,
      metrics,data:tab.payload.data};
  });
  await expect(field('xLabel','mode')).toHaveValue('outer-edge');
  await expect(field('xLabel','distance')).toHaveValue('32.64');
  await expect(field('yLabel','distance')).toHaveValue('34.08');
  const before=await capture();
  expect(before.live).toEqual(before.accepted);
  await captureNativeMinorVisualFrame(root,item.type,testInfo,'title-distance-import');
  // Independent desktop PDF baseline-to-spine measurements in CSS pixels.
  expect(Math.abs(before.metrics.x.gap-48)).toBeLessThan(1);
  expect(Math.abs(before.metrics.y.gap-37.28)).toBeLessThan(1);
  await field('xLabel','distance').fill('38.56');await field('xLabel','distance').press('Tab');await ready();
  await field('yLabel','distance').fill('40.96');await field('yLabel','distance').press('Tab');await ready();
  const edited=await capture();
  expect(edited.live).toEqual(edited.accepted);
  expect(edited.data).toEqual(before.data);
  expect(edited.metrics.x.gap-before.metrics.x.gap).toBeCloseTo(5.92,4);
  expect(edited.metrics.y.gap-before.metrics.y.gap).toBeCloseTo(6.88,4);
  expect(Math.abs(edited.metrics.x.gap-54.08)).toBeLessThan(1);
  expect(Math.abs(edited.metrics.y.gap-43.84)).toBeLessThan(1);
  await captureNativeMinorVisualFrame(root,item.type,testInfo,'title-distance-edited');
  const out=await exportPhysicalXYCopy(page,root,source,original,item.graphId,testInfo,'title-distance');
  const reference=await JSZip.loadAsync(expected,{checkCRC32:true});
  const member=`graphs/${item.graphId}/data.bin`;
  // Compare exact edited bytes to the separately authored intervention,
  // rather than the desktop's subsequently regenerated caches.
  expect(Buffer.from(out.bytes)).toEqual(await reference.file(member).async('nodebuffer'));
  expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);await ready();
  expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);await ready();
  expect(await capture()).toEqual(before);
  expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),id)).toBe(true);await ready();
  expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),id)).toBe(true);await ready();
  expect(await capture()).toEqual(edited);
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'native-title-distance'});
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:item.type});
  id=await activateNativeMinorOwner(page,item);
  expect(await capture()).toEqual(edited);
  expect(fs.readFileSync(source)).toEqual(original);expect(fs.readFileSync(target)).toEqual(expected);
});

test('native axis title distances survive actual desktop Save As and fresh import', async ({page},testInfo) => {
  const item={type:'scatter',graphId:'425B6327-6132-4E4B-AC19-380AA57B5495'};
  const directory=process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR;
  const source=directory&&path.join(directory,'axis-title-distance-roundtrip.prism');
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR',source),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Actual desktop-resaved axis title copy required.');
  test.setTimeout(180000);
  const original=fs.readFileSync(source);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1600,height:1000});
  await page.goto('/index.html');
  await page.locator('#welcomeGraphFileInput').setInputFiles(source);
  const id=await activateNativeMinorOwner(page,item);
  const root=page.locator('#scatterPage:not([hidden])');
  const panel=await selectTitle(page,item.type);
  await expect(panel.locator('[data-title-position-role="xLabel"][data-title-position-field="distance"]')).toHaveValue('38.56');
  await expect(panel.locator('[data-title-position-role="yLabel"][data-title-position-field="distance"]')).toHaveValue('40.96');
  const state=await page.evaluate(id=>({accepted:Main.session.getActiveTab().payload.config.labelPositions,live:Components.scatter.getPayload({tabId:id}).config.labelPositions}),id);
  expect(state.live).toEqual(state.accepted);
  expect(state.accepted.xLabel).toEqual({mode:'distance',reference:'outer-edge',distancePx:38.56});
  expect(state.accepted.yLabel).toEqual({mode:'distance',reference:'center',distancePx:40.96});
  await captureNativeMinorVisualFrame(root,item.type,testInfo,'title-distance-native-reimport');
  expect(fs.readFileSync(source)).toEqual(original);
});

test('native independent scale bars use ordinary selection and uncapped stroke', async ({page},testInfo) => {
  const item={type:'line',graphId:'6F17C452-2A15-4927-A826-2FA3DABF89EB'};
  const directory=process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR;
  const source=directory&&path.join(directory,'axis-scale-bars-x-only-both-hidden.prism');
  const target=directory&&path.join(directory,'axis-scale-bars-y-only-both-hidden.prism');
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR',source)||externalFixtureUnavailable('GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR',target),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External native scale bar reference required.');
  test.setTimeout(180000);
  const original=fs.readFileSync(source), expected=fs.readFileSync(target);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1600,height:1000});
  await page.goto('/index.html');
  await page.locator('#welcomeGraphFileInput').setInputFiles(source);
  let id=await activateNativeMinorOwner(page,item);
  const root=page.locator('#linePage:not([hidden])');
  const host=root.locator('[data-cartesian-axis-presentation-host="line"]');
  const field=name=>host.locator(`[data-axis-presentation-field="${name}"]`);
  const ready=()=>waitForOwnerReady(page,{type:'line',expectedTabId:id,requireIdle:true,requirePublished:true});
  const capture=()=>page.evaluate(()=>{
    const tab=Main.session.getActiveTab(),svg=document.querySelector('#linePage:not([hidden]) #lineSvg');
    const bars=[...svg.querySelectorAll('[data-presentation-part="scale-bar"]')].map(node=>({axis:node.dataset.frameEdge,
      width:parseFloat(getComputedStyle(node).strokeWidth),cap:getComputedStyle(node).strokeLinecap,
      length:Math.hypot(Number(node.getAttribute('x2'))-Number(node.getAttribute('x1')),Number(node.getAttribute('y2'))-Number(node.getAttribute('y1')))}));
    return {accepted:tab.payload.config.axisPresentation2d,live:Components.line.getPayload({tabId:tab.id}).config.axisPresentation2d,
      data:tab.payload.data,bars,caps:svg.querySelectorAll('[data-presentation-part="scale-bar-cap"]').length};
  });
  const axisOptions=host.locator('[data-axis-presentation-options]');
  if(await axisOptions.getAttribute('open')===null)await axisOptions.locator('summary').click();
  await expect(field('scaleBarAxes')).toHaveValue('x');
  await expect(field('scaleBarCaps')).not.toBeChecked();
  const before=await capture();
  expect(before.live).toEqual(before.accepted);
  expect(before.accepted).toMatchObject({axisVisibility:'neither',scaleBars:{enabled:true,axes:'x',endCaps:false}});
  expect(before.bars).toEqual([expect.objectContaining({axis:'x',width:2.88,cap:'butt'})]);
  expect(before.caps).toBe(0);
  await field('scaleBarAxes').selectOption('y');await ready();
  const edited=await capture();
  expect(edited.live).toEqual(edited.accepted);
  expect(edited.accepted.scaleBars).toEqual({enabled:true,axes:'y',endCaps:false});
  expect(edited.bars).toEqual([expect.objectContaining({axis:'y',width:2.88,cap:'butt'})]);
  expect(edited.caps).toBe(0);expect(edited.data).toEqual(before.data);
  const out=await exportPhysicalXYCopy(page,root,source,original,item.graphId,testInfo,'scale-bars-y-only');
  expect(nativeReader.extractCartesianAxisPresentation(out).scaleBars).toEqual({enabled:true,axes:'y'});
  const reference=await JSZip.loadAsync(expected,{checkCRC32:true});
  expect(Buffer.from(out.bytes)).toEqual(await reference.file(`graphs/${item.graphId}/data.bin`).async('nodebuffer'));
  expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);await ready();
  expect(await capture()).toEqual(before);
  expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),id)).toBe(true);await ready();
  expect(await capture()).toEqual(edited);
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'native-scale-bars'});
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'line'});
  id=await activateNativeMinorOwner(page,item);
  expect(await capture()).toEqual(edited);
  expect(fs.readFileSync(source)).toEqual(original);expect(fs.readFileSync(target)).toEqual(expected);
  await captureNativeMinorVisualFrame(root,'line',testInfo,'native-scale-bars');
});

test('native independent scale bars fresh desktop reimport', async ({page},testInfo) => {
  const item={type:'line',graphId:'6F17C452-2A15-4927-A826-2FA3DABF89EB'};
  const directory=process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR;
  const source=directory&&path.join(directory,'axis-scale-bars-y-only-roundtrip.prism');
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR',source),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External native scale bar roundtrip required.');
  test.setTimeout(150000);
  const original=fs.readFileSync(source);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1600,height:1000});
  await page.goto('/index.html');
  await page.locator('#welcomeGraphFileInput').setInputFiles(source);
  await activateNativeMinorOwner(page,item);
  const root=page.locator('#linePage:not([hidden])');
  const host=root.locator('[data-cartesian-axis-presentation-host="line"]');
  const field=name=>host.locator(`[data-axis-presentation-field="${name}"]`);
  const capture=()=>page.evaluate(()=>{
    const tab=Main.session.getActiveTab(),svg=document.querySelector('#linePage:not([hidden]) #lineSvg');
    return {accepted:tab.payload.config.axisPresentation2d,live:Components.line.getPayload({tabId:tab.id}).config.axisPresentation2d,
      data:tab.payload.data,bars:[...svg.querySelectorAll('[data-presentation-part="scale-bar"]')].map(node=>({axis:node.dataset.frameEdge,
        width:parseFloat(getComputedStyle(node).strokeWidth),cap:getComputedStyle(node).strokeLinecap,
        coords:['x1','y1','x2','y2'].map(key=>Number(node.getAttribute(key)))})),
      caps:svg.querySelectorAll('[data-presentation-part="scale-bar-cap"]').length};
  });
  const before=await capture();
  expect(before.live).toEqual(before.accepted);
  expect(before.accepted).toMatchObject({axisVisibility:'neither',scaleBars:{enabled:true,axes:'y',endCaps:false}});
  expect(before.bars).toEqual([expect.objectContaining({axis:'y',width:2.88,cap:'butt'})]);
  expect(before.caps).toBe(0);
  await expect(field('scaleBarAxes')).toHaveValue('y');
  await expect(field('scaleBarCaps')).not.toBeChecked();
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'native-scale-bars-fresh'});
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'line'});
  await activateNativeMinorOwner(page,item);
  expect(await capture()).toEqual(before);
  await expect(field('scaleBarAxes')).toHaveValue('y');
  await expect(field('scaleBarCaps')).not.toBeChecked();
  expect(fs.readFileSync(source)).toEqual(original);
  await captureNativeMinorVisualFrame(root,'line',testInfo,'native-scale-bars-fresh');
});

for(const item of [
  {type:'scatter',graphId:'425B6327-6132-4E4B-AC19-380AA57B5495',file:'short-explicit/xy-moved.prism',anchors:[[-67.52,65.28],[-103.04,77.28]],lengths:[64,64],width:1.92},
  {type:'line',graphId:'6F17C452-2A15-4927-A826-2FA3DABF89EB',file:'line-explicit/xy-moved.prism',anchors:[[-67.52,66.72],[-102.24,78.72]],lengths:[135,90],width:2.88},
  {type:'scatter',graphId:'425B6327-6132-4E4B-AC19-380AA57B5495',file:'length-v2/xy-interval-3-2-resaved.prism',anchors:[[-56,67.04],[-112,74.24]],lengths:[38.4,25.6],width:1.92},
  {type:'scatter',graphId:'425B6327-6132-4E4B-AC19-380AA57B5495',file:'mounted-scatter-write-resaved.prism',anchors:[[-67.52,65.28],[-103.04,77.28]],lengths:[64,64],width:1.92},
  {type:'line',graphId:'6F17C452-2A15-4927-A826-2FA3DABF89EB',file:'mounted-line-write-resaved.prism',anchors:[[-56,64],[-96,80]],lengths:[135,90],width:2.88}
]){
  test(`native translated scale bars READ ${item.file}`,async({page},testInfo)=>{
    const directory=process.env.GRAPHITIX_PRISM_SCALE_BAR_AUTHORITY_DIR;
    const source=directory&&path.join(directory,item.file);
    test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_SCALE_BAR_AUTHORITY_DIR',source),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Independent native scale bar reference required.');
    test.setTimeout(150000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1600,height:1000});
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(source);
    await activateNativeMinorOwner(page,item);
    const capture=()=>page.evaluate(type=>{
      const tab=Main.session.getActiveTab(),svg=document.querySelector(`#${type}Page:not([hidden]) #${type}Svg`);
      const plotX=Number(svg.dataset.cartesianPlotX),bottom=Number(svg.dataset.cartesianPlotY)+Number(svg.dataset.cartesianPlotHeight);
      const bars=[...svg.querySelectorAll('[data-presentation-part="scale-bar"]')].map(node=>{
        const [x1,y1,x2,y2]=['x1','y1','x2','y2'].map(key=>Number(node.getAttribute(key)));
        return {axis:node.dataset.frameEdge,anchor:[x1-plotX,y1-bottom],length:Math.hypot(x2-x1,y2-y1),width:parseFloat(getComputedStyle(node).strokeWidth),cap:getComputedStyle(node).strokeLinecap};
      });
      return {accepted:tab.payload.config.axisPresentation2d,live:Components[type].getPayload({tabId:tab.id}).config.axisPresentation2d,bars};
    },item.type);
    const before=await capture();
    fs.writeFileSync(testInfo.outputPath('scale-bar-metrics.json'),JSON.stringify(before,null,2));
    expect(before.live).toEqual(before.accepted);
    expect(before.bars).toHaveLength(2);
    for(const [index,axis] of ['x','y'].entries()){
      const bar=before.bars.find(bar=>bar.axis===axis);
      expect(before.accepted.scaleBars.bars[axis]).toEqual({anchor:{xPx:item.anchors[index][0],yPx:item.anchors[index][1]}});
      expect(bar.anchor[0]).toBeCloseTo(item.anchors[index][0],5);
      expect(bar.anchor[1]).toBeCloseTo(item.anchors[index][1],5);
      expect(bar.length).toBeCloseTo(item.lengths[index],5);
      expect(bar.width).toBeCloseTo(item.width,5);
      expect(bar.cap).toBe('butt');
    }
    await assertScaleBarInkContained(page,item.type);
    await captureNativeMinorVisualFrame(page.locator(`#${item.type}Page:not([hidden])`),item.type,testInfo,'scale-bars-native-read');
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'native-explicit-scale-bars'});
    await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:item.type});
    await activateNativeMinorOwner(page,item);
    expect(await capture()).toEqual(before);
  });
}

for(const item of [
  {type:'scatter',graphId:'425B6327-6132-4E4B-AC19-380AA57B5495',file:'../../prism-c02-text-geometry-20261214/bars-scatter-short-resaved.prism',target:[[-67.52,65.28],[-103.04,77.28]]},
  {type:'line',graphId:'6F17C452-2A15-4927-A826-2FA3DABF89EB',file:'line-explicit/xy-moved.prism',target:[[-56,64],[-96,80]]}
]){
  test(`native translated scale bars WRITE ${item.type}`,async({page},testInfo)=>{
    const directory=process.env.GRAPHITIX_PRISM_SCALE_BAR_AUTHORITY_DIR;
    const source=directory&&path.join(directory,item.file);
    test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_SCALE_BAR_AUTHORITY_DIR',source),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Independent native scale bar reference required.');
    test.setTimeout(180000);
    const original=fs.readFileSync(source),type=item.type;
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1600,height:1000});
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(source);
    let id=await activateNativeMinorOwner(page,item);
    const root=page.locator(`#${type}Page:not([hidden])`);
    const host=root.locator(`[data-cartesian-axis-presentation-host="${type}"]`);
    const ready=()=>waitForOwnerReady(page,{type,expectedTabId:id,requireIdle:true,requirePublished:true});
    const capture=()=>captureNativeScaleBarWriteState(page,type);
    const before=await capture();
    expect(before.live).toEqual(before.accepted);
    expect(before.accepted.scaleBars.enabled).toBe(true);
    const options=host.locator('[data-axis-presentation-options]');
    if(await options.getAttribute('open')===null)await options.locator('summary').click();
    await setManualScaleBarAnchors(host,ready,item.target);
    const edited=await capture();
    expect(edited.live).toEqual(edited.accepted);
    expect(edited.data).toEqual(before.data);
    for(const [index,axis] of ['x','y'].entries()){
      expect(edited.accepted.scaleBars.bars[axis]).toEqual({anchor:{xPx:item.target[index][0],yPx:item.target[index][1]}});
      const bar=edited.bars.find(bar=>bar.axis===axis);
      expect(bar.anchor[0]).toBeCloseTo(item.target[index][0],5);
      expect(bar.anchor[1]).toBeCloseTo(item.target[index][1],5);
      expect(bar.length).toBe(before.bars.find(bar=>bar.axis===axis).length);
    }
    await assertScaleBarInkContained(page,type);
    await captureNativeMinorVisualFrame(root,type,testInfo,'scale-bars-native-write');
    const output=await exportPhysicalXYCopy(page,root,source,original,item.graphId,testInfo,'scale-bars-native-write');
    const tree=nativeReader.parsePropertyTree(require('node:zlib').inflateSync(nativeReader.extractZvalFrame(output).payload));
    expect(nativeReader.locateCartesianScaleBarPlacement(output,tree).manualBars).toEqual(edited.accepted.scaleBars.bars);
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);await ready();
    expect((await capture()).accepted.scaleBars.bars.y.anchor.yPx).not.toBe(item.target[1][1]);
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),id)).toBe(true);await ready();
    expect(await capture()).toEqual(edited);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'native-explicit-scale-bar-write'});
    await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:type});
    id=await activateNativeMinorOwner(page,item);
    expect(await capture()).toEqual(edited);
    expect(fs.readFileSync(source)).toEqual(original);
  });
}

for(const item of [
  {type:'scatter',graphId:'425B6327-6132-4E4B-AC19-380AA57B5495',file:'../../prism-c02-text-geometry-20261214/bars-scatter-short-resaved.prism',target:[[-67.52,65.28],[-103.04,77.28]]},
  {type:'line',graphId:'6F17C452-2A15-4927-A826-2FA3DABF89EB',file:'line-explicit/xy-moved.prism',target:[[-56,64],[-96,80]]}
]){
  test(`native ${item.type} composed resize, source edit and scale bar WRITE`,async({page,browser,baseURL},testInfo)=>{
    const directory=process.env.GRAPHITIX_PRISM_SCALE_BAR_AUTHORITY_DIR;
    const source=directory&&path.join(directory,item.file);
    test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_SCALE_BAR_AUTHORITY_DIR',source),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Independent native scale bar reference required.');
    const resavedDirectory=process.env.GRAPHITIX_PRISM_R07_RESAVED_COPY_DIR;
    const prismResavedCopy=resavedDirectory&&path.join(resavedDirectory,`${item.type}-composed-candidate-prism-resaved-20261219.prism`);
    test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_R07_RESAVED_COPY_DIR',prismResavedCopy),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Actual Prism Save As/reopen copy required.');
    test.setTimeout(180000);
    const original=fs.readFileSync(source),type=item.type;
    await installGraphitixPngCapture(page);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1600,height:1000});
    await page.goto('/index.html');
    expect(await page.evaluate(() => typeof window.showSaveFilePicker)).toBe('function');
    await page.locator('#welcomeGraphFileInput').setInputFiles(source);
    let id=await activateNativeMinorOwner(page,item);
    const root=page.locator(`#${type}Page:not([hidden])`);
    const host=root.locator(`[data-cartesian-axis-presentation-host="${type}"]`);
    const ready=()=>waitForOwnerReady(page,{type,expectedTabId:id,requireIdle:true,requirePublished:true});
    const capture=()=>captureNativeScaleBarWriteState(page,type);
    const before=await capture();
    expect(before.graphId).toBe(item.graphId);expect(before.tableId).toBeTruthy();
    expect(before.live).toEqual(before.accepted);expect(before.accepted.scaleBars.enabled).toBe(true);
    expect(before.bars).toHaveLength(2);
    const previousWidth=await readGraphWidth(root,true),nextWidth=previousWidth+36;
    const width=root.getByRole('spinbutton',{name:'Graph width in pixels',exact:true});
    await width.fill(String(nextWidth));await width.press('Tab');await ready();
    await expect(width).toHaveValue(String(nextWidth));
    const resizeOptions=root.locator('.graph-controls-header .resizer-options-summary');
    if(await resizeOptions.locator('..').getAttribute('open')!==null)await resizeOptions.click();
    const resized=await capture();
    expect(resized.data).toEqual(before.data);expect(resized.accepted).toEqual(before.accepted);
    expect(resized.live).toEqual(resized.accepted);
    await captureNativeMinorVisualFrame(root,type,testInfo,'composed-resized');

    const sourceEdit=await editVisibleXYSourceCell(page,root,type,id);
    const sourceEdited=await capture(),changedCells=[];
    for(let row=0;row<before.data.length;row++)for(let column=0;column<before.data[row].length;column++){
      if(before.data[row][column]!==sourceEdited.data[row][column])changedCells.push({row,column,before:before.data[row][column],after:sourceEdited.data[row][column]});
    }
    expect(changedCells).toHaveLength(1);
    expect({row:changedCells[0].row,column:changedCells[0].column}).toEqual({row:sourceEdit.row,column:sourceEdit.column});
    expect(Number(changedCells[0].before)).toBe(sourceEdit.beforeValue);
    expect(Number(changedCells[0].after)).toBe(sourceEdit.value);
    expect(sourceEdited.live).toEqual(sourceEdited.accepted);
    expect(sourceEdited.bars).toEqual(resized.bars);
    await captureNativeMinorVisualFrame(root,type,testInfo,'composed-source-edited');

    const options=root.locator('.graph-controls-header .resizer-options-summary');
    if(await options.locator('..').getAttribute('open')!==null)await options.click();
    const scaleOptions=host.locator('[data-axis-presentation-options]');
    if(await scaleOptions.getAttribute('open')===null)await scaleOptions.locator('summary').click();
    await setManualScaleBarAnchors(host,ready,item.target);
    const composed=await capture();
    expect(composed.graphId).toBe(item.graphId);expect(composed.tableId).toBe(sourceEdit.tableId);
    expect(composed.live).toEqual(composed.accepted);expect(composed.data).toEqual(sourceEdited.data);
    for(const [index,axis] of ['x','y'].entries()){
      expect(composed.accepted.scaleBars.bars[axis]).toEqual({anchor:{xPx:item.target[index][0],yPx:item.target[index][1]}});
      const bar=composed.bars.find(bar=>bar.axis===axis);
      expect(bar.anchor[0]).toBeCloseTo(item.target[index][0],5);expect(bar.anchor[1]).toBeCloseTo(item.target[index][1],5);
      expect(bar.length).toBe(sourceEdited.bars.find(bar=>bar.axis===axis).length);
    }
    await assertScaleBarInkContained(page,type);
    await captureNativeMinorVisualFrame(root,type,testInfo,'composed-before-native-copy');
    const graphitixPng=await captureNativeMinorDownloadedPng(page,root,type,testInfo,'composed-before-native-copy');
    const csvMember=`data/tables/${sourceEdit.tableId}/data.csv`;
    const output=await exportPhysicalXYCopy(page,root,source,original,item.graphId,testInfo,`r07-${type}-composed`,{expectedChangedMembers:[csvMember]});
    const tree=nativeReader.parsePropertyTree(require('node:zlib').inflateSync(nativeReader.extractZvalFrame(output).payload));
    expect(nativeReader.locateCartesianScaleBarPlacement(output,tree).manualBars).toEqual(composed.accepted.scaleBars.bars);
    expect(await readGraphWidth(root)).toBe(nextWidth);

    expect(await page.evaluate(tabId=>Shared.undoManager.undo({tabId}),id)).toBe(true);await ready();
    const undone=await capture();expect(undone.accepted.scaleBars.bars.y.anchor.yPx).not.toBe(item.target[1][1]);
    expect(undone.data).toEqual(composed.data);
    expect(await page.evaluate(tabId=>Shared.undoManager.redo({tabId}),id)).toBe(true);await ready();
    expect(await capture()).toEqual(composed);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'native-composed-scale-bar-source-resize'});
    const graphPath=testInfo.outputPath(`r07-${type}-composed.graph`),graphBytes=Buffer.from(archive.base64,'base64');
    fs.writeFileSync(graphPath,graphBytes);
    const coldContext=await browser.newContext({baseURL});
    try{
      const cold=await coldContext.newPage();await installLocalCdnOverrides(cold);await cold.goto('/index.html');
      await cold.locator('#welcomeGraphFileInput').setInputFiles(graphPath);
      const coldId=await activateNativeMinorOwner(cold,item),coldState=await captureNativeScaleBarWriteState(cold,type);
      expect(coldState).toEqual(composed);expect(await readGraphWidth(cold.locator(`#${type}Page:not([hidden])`))).toBe(nextWidth);
      expect(await cold.evaluate(tabId=>Main.session.getActiveTab().id===tabId,coldId)).toBe(true);
      await captureNativeMinorVisualFrame(cold.locator(`#${type}Page:not([hidden])`),type,testInfo,'composed-cold-graph-reopen');
    }finally{await coldContext.close();}

    const candidatePath=testInfo.outputPath(`r07-${type}-composed.prism`),candidateContext=await browser.newContext({baseURL});
    try{
      const candidate=await candidateContext.newPage();await installLocalCdnOverrides(candidate);await candidate.goto('/index.html');
      await candidate.locator('#welcomeGraphFileInput').setInputFiles(candidatePath);
      const candidateId=await activateNativeMinorOwner(candidate,item),candidateState=await captureNativeScaleBarWriteState(candidate,type);
      expect(candidateState.graphId).toBe(composed.graphId);expect(candidateState.tableId).toBe(composed.tableId);
      expect(candidateState.data).toEqual(composed.data);expect(candidateState.accepted.scaleBars).toEqual(composed.accepted.scaleBars);
      expect(candidateState.bars).toEqual(composed.bars);
      expect(candidateState.live).toEqual(candidateState.accepted);
      expect(await readGraphWidth(candidate.locator(`#${type}Page:not([hidden])`))).toBe(nextWidth);
      await captureNativeMinorVisualFrame(candidate.locator(`#${type}Page:not([hidden])`),type,testInfo,'composed-native-copy-reimport');
      expect(await candidate.evaluate(tabId=>Main.session.getActiveTab().id===tabId,candidateId)).toBe(true);
    }finally{await candidateContext.close();}
    const prismResavedContext=await browser.newContext({baseURL});
    try{
      const prismResavedPage=await prismResavedContext.newPage();
      await installGraphitixPngCapture(prismResavedPage);
      await installLocalCdnOverrides(prismResavedPage);await prismResavedPage.goto('/index.html');
      await prismResavedPage.locator('#welcomeGraphFileInput').setInputFiles(prismResavedCopy);
      const prismResavedId=await activateNativeMinorOwner(prismResavedPage,item);
      const prismResavedRoot=prismResavedPage.locator(`#${type}Page:not([hidden])`);
      const prismResavedState=await captureNativeScaleBarWriteState(prismResavedPage,type);
      expect(prismResavedState).toEqual(composed);
      expect(await readGraphWidth(prismResavedRoot)).toBe(nextWidth);
      expect(await prismResavedPage.evaluate(tabId=>Main.session.getActiveTab().id===tabId,prismResavedId)).toBe(true);
      await captureNativeMinorVisualFrame(prismResavedRoot,type,testInfo,'composed-prism-resaved-reimport');
      const prismResavedPng=await captureNativeMinorDownloadedPng(prismResavedPage,prismResavedRoot,type,testInfo,'composed-prism-resaved-reimport');
      fs.writeFileSync(testInfo.outputPath(`r07-${type}-prism-resaved-reimport.json`),JSON.stringify({
        path:prismResavedCopy,
        sha256:require('node:crypto').createHash('sha256').update(fs.readFileSync(prismResavedCopy)).digest('hex'),
        png:prismResavedPng,
        state:prismResavedState
      },null,2));
    }finally{await prismResavedContext.close();}
    expect(fs.readFileSync(source)).toEqual(original);
    const receipt={type,graphId:item.graphId,tableId:sourceEdit.tableId,width:{before:previousWidth,after:nextWidth},sourceEdit,
      graphArchiveSha256:require('node:crypto').createHash('sha256').update(graphBytes).digest('hex'),candidatePath,graphitixPng};
    fs.writeFileSync(testInfo.outputPath(`r07-${type}-composed-state.json`),JSON.stringify({receipt,before,resized,sourceEdited,composed},null,2));
  });
}

async function assertScaleBarInkContained(page,type){
  const clearance=await page.evaluate(type=>{
    const svg=document.querySelector(`#${type}Page:not([hidden]) #${type}Svg`);
    // The DOM SVGRect exposes float32 values, whereas the serialized viewBox
    // is the actual exported coordinate contract. Compare that contract.
    const [left,top,width,height]=svg.getAttribute('viewBox').split(/\s+/).map(Number);
    return [...svg.querySelectorAll('[data-presentation-part="scale-bar"]')].map(node=>{
      const [x1,y1,x2,y2]=['x1','y1','x2','y2'].map(key=>Number(node.getAttribute(key)));
      const half=parseFloat(getComputedStyle(node).strokeWidth)/2;
      const horizontal=node.dataset.frameEdge==='x';
      const x=Math.min(x1,x2)-(horizontal?0:half);
      const y=Math.min(y1,y2)-(horizontal?half:0);
      const right=Math.max(x1,x2)+(horizontal?0:half);
      const bottom=Math.max(y1,y2)+(horizontal?half:0);
      return Math.min(x-left,y-top,left+width-right,top+height-bottom);
    });
  },type);
  expect(clearance).toHaveLength(2);
  for(const value of clearance)expect(value).toBeGreaterThanOrEqual(-1e-6);
}

// Independently measured desktop vectors (length-vector-report.json and
// threshold-and-boundary-evidence.json), including stale native count=0.
for (const item of [
  { name: 'auto-geometry-scatter-x-1200', type: 'scatter', graphId: '425B6327-6132-4E4B-AC19-380AA57B5495', top: 15, units: [1200, 1200], counts: [0, 0] },
  { name: 'auto-geometry-scatter-x-1800', type: 'scatter', graphId: '425B6327-6132-4E4B-AC19-380AA57B5495', top: 15, units: [1800, 1200], counts: [4, 0] },
  { name: 'auto-geometry-scatter-y-1800', type: 'scatter', graphId: '425B6327-6132-4E4B-AC19-380AA57B5495', top: 15, units: [1200, 1800], counts: [0, 4] },
  { name: 'geometry-boundary-1799-16-5', type: 'line', graphId: '6F17C452-2A15-4927-A826-2FA3DABF89EB', top: 16, units: [2698, 1799], counts: [4, 0] },
  { name: 'geometry-boundary-1800-16-5', type: 'line', graphId: '6F17C452-2A15-4927-A826-2FA3DABF89EB', top: 16, units: [2700, 1800], counts: [4, 4] }
]) {
  test(`native geometry-dependent automatic read ${item.name}`, async ({ page }, testInfo) => {
    const directory = process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR;
    const source = directory && path.join(directory, `axis-minor-${item.name}.prism`);
    test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR', source), '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External native minor geometry reference required.');
    test.setTimeout(150000);
    const { type, graphId } = item;
    const original = fs.readFileSync(source);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(source);
    let id = await activateNativeMinorOwner(page, item);
    const capture = async () => ({ x: await captureNativeMinorOwner(page, type, 'x'), y: await captureNativeMinorOwner(page, type, 'y'),
      geometry: await page.evaluate(type => {
        const svg = document.querySelector('#' + type + 'Page:not([hidden]) #' + type + 'Svg');
        const measured = Shared.axisControls.measureCanonicalAxes(svg);
        const tab = Main.session.getActiveTab();
        return { planned: ['x', 'y'].map(axis => Number(svg.getAttribute('data-cartesian-axis-length-' + axis))),
          actual: ['x', 'y'].map(axis => Number(measured[axis].toFixed(6))),
          acceptedTarget: tab.payload.config.axis.prismAxisTargetPx ?? null,
          liveTarget: Components[type].getPayload({ tabId: tab.id }).config.axis.prismAxisTargetPx ?? null };
      }, type) });
    const initial = await capture();
    await testInfo.attach('import-state', { body: JSON.stringify(initial), contentType: 'application/json' });
    const root = page.locator('#' + type + 'Page:not([hidden])');
    await captureNativeMinorVisualFrame(root, type, testInfo, 'native-geometry-read');
    const width=type==='line'?2.88:1.92;
    const paint=await capturePhysicalXYTicks(page,type);
    assertPhysicalXYTicks(paint,width,item.counts.map(count=>count?item.top-Math.floor(item.top/5):0));
    await testInfo.attach('physical-ticks',{body:JSON.stringify(paint),contentType:'application/json'});
    const expected = { enabled: true, count: 'auto', spacing: 'equal', extent: 'full' };
    for (const [index, axis] of ['x', 'y'].entries()) {
      const state = initial[axis];
      expect(state).toMatchObject({ graphId, accepted: expected, live: expected });
      expect(state.major).toEqual([0, 5, 10, 15]);
      const values = item.counts[index] ? Array.from({ length: item.top }, (_, i) => i + 1).filter(v => v % 5 !== 0) : [];
      expect(state.minor).toHaveLength(values.length);
      state.minor.forEach((value, i) => expect(value).toBeCloseTo(values[i], 4));
      expect(initial.geometry.planned[index]).toBe(Number((item.units[index] * .16).toFixed(6)));
      expect(initial.geometry.actual[index]).toBe(initial.geometry.planned[index]);
      expect(initial.geometry.acceptedTarget).toBeNull();
      expect(initial.geometry.liveTarget).toBeNull();
      await root.locator(`[data-axis-hit-target="1"][data-axis-key="${axis}"]`).first().click();
      await expect(page.getByRole('checkbox', { name: 'Toggle minor ticks' })).toBeChecked();
      await expect(page.getByRole('spinbutton', { name: 'Minor ticks per interval' })).toHaveValue('');
      await expect(page.getByRole('combobox', { name: 'Minor tick extent' })).toHaveValue('full');
      await expect(page.getByRole('combobox', {name:'Tick length reference'})).toHaveValue('edge');
      await expect(page.getByRole('spinbutton',{name:'Tick length in pixels',exact:true})).toHaveValue('7.2');
      await expect(page.getByRole('combobox',{name:'Minor tick stroke'})).toHaveValue('axis');
      expect(Number(await page.getByRole('spinbutton',{name:'Minor tick length percent'}).inputValue())).toBeCloseTo(100*22/45,8);
      await page.keyboard.press('Escape');
    }
    await root.locator('[data-axis-hit-target="1"][data-axis-key="x"]').first().click();
    const count = page.getByRole('spinbutton', { name: 'Minor ticks per interval' });
    await count.fill('2');
    await count.press('Tab');
    await waitForOwnerReady(page, { type, expectedTabId: id, requireIdle: true, requirePublished: true });
    const edited = await capture();
    expect(edited.x.accepted).toEqual({ ...expected, count: 2 });
    expect(edited.y).toEqual(initial.y);
    expect(edited.x.data).toEqual(initial.x.data);
    expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id)).toBe(true);
    await waitForOwnerReady(page, { type, expectedTabId: id, requireIdle: true, requirePublished: true });
    expect(await capture()).toEqual(initial);
    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: type });
    id = await activateNativeMinorOwner(page, item);
    expect(await capture()).toEqual(initial);
    await captureNativeMinorVisualFrame(root, type, testInfo, 'native-geometry-reopened');
    expect(await capturePhysicalXYTicks(page,type)).toEqual(paint);
    if(item.name==='auto-geometry-scatter-x-1800'){
      await root.locator('[data-axis-hit-target="1"][data-axis-key="y"]').first().click();
      await page.locator('.axis-controls-panel__field--style .shared-border-style-chip:visible').click();
      const thickness=page.getByRole('spinbutton',{name:'Thickness',exact:true});
      await thickness.fill('2.88');
      await thickness.press('Tab');
      await waitForOwnerReady(page,{type,expectedTabId:id,requireIdle:true,requirePublished:true});
      const wider=await capturePhysicalXYTicks(page,type);
      assertPhysicalXYTicks(wider,2.88,[12,0]);
      const widthCopy=await exportPhysicalXYCopy(page,root,source,original,graphId,testInfo,'physical-width');
      expect(nativeReader.extractCalibratedXYTickPaintProfile(widthCopy)).toEqual({strokeUnits:18,codes:{x:3,y:3}});
      expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);
      await waitForOwnerReady(page,{type,expectedTabId:id,requireIdle:true,requirePublished:true});
      expect(await capturePhysicalXYTicks(page,type)).toEqual(paint);
      expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),id)).toBe(true);
      await waitForOwnerReady(page,{type,expectedTabId:id,requireIdle:true,requirePublished:true});
      expect(await capturePhysicalXYTicks(page,type)).toEqual(wider);
      await captureNativeMinorVisualFrame(root,type,testInfo,'physical-width');
    }
    expect(fs.readFileSync(source)).toEqual(original);
  });
}

test('physical Line tick paint preserves native count, interval, offset and visibility writes',async({page},testInfo)=>{
  const item={type:'line',graphId:'6F17C452-2A15-4927-A826-2FA3DABF89EB'};
  const directory=process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR;
  const source=directory&&path.join(directory,'axis-minor-geometry-boundary-1800-16-5.prism');
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR',source),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External native minor geometry reference required.');
  test.setTimeout(240000);
  const original=fs.readFileSync(source);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1600,height:1000});
  await page.goto('/index.html');
  await page.locator('#welcomeGraphFileInput').setInputFiles(source);
  let id=await activateNativeMinorOwner(page,item);
  const root=page.locator('#linePage:not([hidden])');
  const ready=()=>waitForOwnerReady(page,{type:'line',expectedTabId:id,requireIdle:true,requirePublished:true});
  const undo=async()=>{
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);
    await ready();
  };
  const initial=await capturePhysicalXYTicks(page,'line');
  assertPhysicalXYTicks(initial,2.88,[13,13]);
  const initialY=await captureNativeMinorOwner(page,'line','y');
  const openY=()=>root.locator('[data-axis-hit-target="1"][data-axis-key="y"]').first().click();
  await openY();
  const count=page.getByRole('spinbutton',{name:'Minor ticks per interval'});
  await count.fill('3');await count.press('Tab');await ready();
  const edited=await captureNativeMinorOwner(page,'line','y');
  expect(edited.accepted.count).toBe(3);
  expect(edited.data).toEqual(initialY.data);
  const countCopy=await exportPhysicalXYCopy(page,root,source,original,item.graphId,testInfo,'physical-count');
  expect(nativeReader.extractAxisSemantics(countCopy).primaryY.minorTickDensity.subdivisions).toBe(3);
  expect(nativeReader.extractCalibratedXYTickPaintProfile(countCopy)).toEqual({strokeUnits:18,codes:{x:3,y:3}});
  await undo();
  expect(await captureNativeMinorOwner(page,'line','y')).toEqual(initialY);
  await openY();
  const interval=root.locator('.axis-controls-panel__field--tick-interval input');
  await interval.fill('10');await interval.press('Tab');await ready();
  const intervalCopy=await exportPhysicalXYCopy(page,root,source,original,item.graphId,testInfo,'physical-interval');
  expect(nativeReader.extractAxisRanges(intervalCopy).primaryY.majorTickInterval).toBe(10);
  expect(nativeReader.extractCalibratedXYTickPaintProfile(intervalCopy)).toEqual({strokeUnits:18,codes:{x:3,y:3}});
  await undo();
  expect(await capturePhysicalXYTicks(page,'line')).toEqual(initial);
  const host=root.locator('[data-cartesian-axis-presentation-host="line"]');
  const frame=host.locator('[data-axis-presentation-field="frameStyle"]');
  await frame.selectOption('offset');
  const details=host.locator('[data-axis-presentation-options]');
  if(await details.getAttribute('open')===null) await details.locator('summary').click();
  const gap=host.locator('[data-axis-presentation-field="gapPx"]');
  await gap.fill('28.8');await gap.dispatchEvent('change');await ready();
  const offset=await capturePhysicalXYTicks(page,'line');
  assertPhysicalXYTicks(offset,2.88,[13,0]);
  expect(offset.axes.x.spine.length).toBeCloseTo(403.2,7);
  expect(offset.axes.y.spine.length).toBeCloseTo(259.2,7);
  expect(Math.abs(offset.axes.x.positions[1]-offset.axes.x.positions[0])).toBeCloseTo(126,7);
  expect(Math.abs(offset.axes.y.positions[1]-offset.axes.y.positions[0])).toBeCloseTo(81,7);
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'physical-offset'});
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'line'});
  id=await activateNativeMinorOwner(page,item);
  expect(await capturePhysicalXYTicks(page,'line')).toEqual(offset);
  const offsetCopy=await exportPhysicalXYCopy(page,root,source,original,item.graphId,testInfo,'physical-offset');
  expect(nativeReader.extractCartesianAxisPresentation(offsetCopy)).toMatchObject({frameStyle:'offset',offset:{gapPx:28.8}});
  expect(nativeReader.extractAxisGeometry(offsetCopy).y.storedUnits).toBe(1800);
  await captureNativeMinorVisualFrame(root,'line',testInfo,'physical-offset');
  await frame.selectOption('none');await ready();
  await host.locator('[data-axis-presentation-field="axisVisibility"]').selectOption('x');await ready();
  const visibilityCopy=await exportPhysicalXYCopy(page,root,source,original,item.graphId,testInfo,'physical-visibility');
  expect(nativeReader.extractCartesianAxisPresentation(visibilityCopy)).toMatchObject({frameStyle:'none',axisVisibility:'x'});
  expect(nativeReader.extractCalibratedXYTickPaintProfile(visibilityCopy)).toEqual({strokeUnits:18,codes:{x:3,y:3}});
  expect(fs.readFileSync(source)).toEqual(original);
});


test('physical Scatter tick length pair exports through ordinary controls', async ({page},testInfo) => {
  const item = {type:'scatter',graphId:'425B6327-6132-4E4B-AC19-380AA57B5495'};
  const directory = process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR;
  const source = directory && path.join(directory,'axis-minor-auto-geometry-scatter-x-1800.prism');
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR',source),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External native minor geometry reference required.');
  test.setTimeout(150000);
  const original = fs.readFileSync(source);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1600,height:1000});
  await page.goto('/index.html');
  await page.locator('#welcomeGraphFileInput').setInputFiles(source);
  const id = await activateNativeMinorOwner(page,item);
  const root = page.locator('#scatterPage:not([hidden])');
  const ready = () => waitForOwnerReady(page,{type:item.type,expectedTabId:id,requireIdle:true,requirePublished:true});
  const before = await capturePhysicalXYTicks(page,item.type);
  await root.locator('[data-axis-hit-target="1"][data-axis-key="x"]').first().click();
  const length = page.getByRole('spinbutton',{name:'Tick length in pixels',exact:true});
  await length.fill('9.6');
  await length.press('Tab');
  await ready();
  const percentage = page.getByRole('spinbutton',{name:'Minor tick length percent'});
  await percentage.fill('50');
  await percentage.press('Tab');
  await ready();
  const after = await capturePhysicalXYTicks(page,item.type);
  expect(after.live).toEqual(after.accepted);
  expect(after.accepted).toEqual({...before.accepted,majorTickLengthX:9.6,minorTickLengthPercentX:50});
  expect(after.axes.y).toEqual(before.axes.y);
  expect(after.axes.x.minor).toHaveLength(12);
  for(const [marks,reach] of [[after.axes.x.major,10.56],[after.axes.x.minor,5.76]]) {
    for(const mark of marks) {
      expect(mark.length).toBeCloseTo(reach,7);
      expect(mark.width).toBe(1.92);
      expect(mark.cap).toBe('butt');
      expect(mark.opacity).toBe(1);
    }
  }
  const copy = await exportPhysicalXYCopy(page,root,source,original,item.graphId,testInfo,'physical-length');
  expect(nativeReader.extractCalibratedXYTickPaintProfile(copy)).toEqual({strokeUnits:12,codes:{x:4,y:3}});
  await captureNativeMinorVisualFrame(root,item.type,testInfo,'physical-length');
  for(let i=0;i<2;i++) {
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);
    await ready();
  }
  expect(await capturePhysicalXYTicks(page,item.type)).toEqual(before);
  for(let i=0;i<2;i++) {
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),id)).toBe(true);
    await ready();
  }
  expect(await capturePhysicalXYTicks(page,item.type)).toEqual(after);
  expect(fs.readFileSync(source)).toEqual(original);
});
