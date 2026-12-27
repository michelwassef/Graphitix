const { installPrismCopyProbe, exportPrismCopy } = require('../helpers/prismCopyDriver');
const path = require('path');
const fs = require('fs');
const JSZip = require('jszip');
const { createHash } = require('crypto');
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');

test('retains native graph membership and exports an edited summary after workspace reopening', async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  const { buildWorkspaceArchive, openWorkspaceArchive } = require('../helpers/archiveDriver');
  const file = path.join(__dirname, '../../__tests__/fixtures/prism-binary/v10/linked/one-table-2-box.prism');
  const bytes = fs.readFileSync(file);
  const source = await JSZip.loadAsync(bytes);
  const manifest = JSON.parse(await source.file('document.json').async('string'));
  const declared = manifest.sheets.graphs;
  const orphanMembers = Object.keys(source.files).filter(name => /^graphs\/[^/]+\/(?:data\.bin|sheet\.json)$/.test(name)
    && !declared.includes(name.split('/')[1]));
  expect(declared).toHaveLength(2);
  expect(orphanMembers.filter(name => name.endsWith('/data.bin'))).toHaveLength(1);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await page.locator('#welcomeGraphFileInput').setInputFiles(file);
  const owners = () => page.evaluate(() => window.Main.session.workspaceState.tabs.filter(tab =>
    !tab.isWelcome).map(tab => ({ id: tab.id, graphId: tab.prismBinding?.graphId, type: tab.type, title: tab.title })));
  await expect.poll(async () => (await owners()).map(tab => tab.graphId), { timeout: 60_000 }).toEqual(declared);
  const tabs = await owners();
  const activate = async tab => {
    if (await page.evaluate(() => window.Main.session.workspaceState.activeTabId) !== tab.id) {
      await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${tab.id}"] .workspace-tab__label`).click();
    }
    await expect.poll(() => page.evaluate(() => window.Main.session.workspaceState.activeTabId)).toBe(tab.id);
    await waitForComponentOwnerReady(page, 'box', { tabId: tab.id, requireMountedRoot: true, requireIdle: true });
  };
  let edited;
  for (const tab of tabs) {
    await activate(tab);
    if (await page.locator('#boxGraphType').inputValue() === 'strip') {
      edited = tab;
      break;
    }
  }
  expect(edited).toBeTruthy();
  const initial = await page.locator('#boxIndividualSummary').inputValue();
  const next = initial === 'mean-sd' ? 'median-point' : 'mean-sd';
  await page.locator('#boxIndividualSummary').selectOption(next);
  await waitForComponentOwnerReady(page, 'box', { tabId: edited.id, requireMountedRoot: true, requireIdle: true });
  await page.locator('#boxPage').getByRole('tab', { name: 'Data', exact: true }).click();
  const archive = await buildWorkspaceArchive(page);
  await openWorkspaceArchive(page, archive, { filePath: testInfo.outputPath('orphan.graph'), componentType: 'box' });
  await require('../helpers/workspaceDriver').waitForDocumentOpenComplete(page);
  await expect.poll(async () => (await owners()).map(tab => tab.graphId), { timeout: 60_000 }).toEqual(declared);
  await activate((await owners()).find(tab => tab.graphId === edited.graphId));
  expect((await owners()).map(({ graphId, title }) => ({ graphId, title })))
    .toEqual(tabs.map(({ graphId, title }) => ({ graphId, title })));
  await expect(page.locator('#boxIndividualSummary')).toHaveValue(next);
  const data = page.locator('#boxPage').getByRole('tab', { name: 'Data', exact: true });
  await expect(data).toHaveAttribute('aria-selected', 'true');
  const raw = page.locator('#boxPage').getByRole('button', { name: 'Raw values', exact: true });
  await expect(raw).toBeVisible();
  expect(await raw.evaluate(button => !!button.closest('[data-toolbar-overflow-track="1"]'))).toBe(true);
  // A real, unforced pointer action catches controls positioned over the tabs.
  await page.locator('#boxPage').getByRole('tab', { name: 'General', exact: true }).click();
  // Certify the retained native project asset after workspace reopening.
  const reopened = await buildWorkspaceArchive(page);
  const reopenedZip = await JSZip.loadAsync(Buffer.from(reopened.base64, 'base64'));
  const sourceMembers = Object.keys(reopenedZip.files).filter(name => /^sources\/[^/]+\/baseline\.prism$/.test(name));
  expect(sourceMembers).toHaveLength(1);
  const retained = await reopenedZip.file(sourceMembers[0]).async('nodebuffer');
  expect(retained).toEqual(bytes);
  const retainedProject = await JSZip.loadAsync(retained);
  expect(JSON.parse(await retainedProject.file('document.json').async('string')).sheets.graphs).toEqual(declared);
  for (const name of orphanMembers) {
    expect(await retainedProject.file(name).async('nodebuffer')).toEqual(await source.file(name).async('nodebuffer'));
  }
  // The graph archive reader uses ZIP, not the native graph property codec.
  // This is a new document session without the original import's pako global.
  expect(await page.evaluate(() => typeof window.pako)).toBe('undefined');
  await installPrismCopyProbe(page, 'orphanProbe', bytes.toString('base64'), path.basename(file));
  await page.locator('#saveBox').click();
  const candidate = await exportPrismCopy(page, 'orphanProbe');
  expect(await page.evaluate(() => typeof window.pako?.Inflate)).toBe('function');
  const zip = await JSZip.loadAsync(candidate);
  const savedManifest = JSON.parse(await zip.file('document.json').async('string'));
  expect(savedManifest.sheets.graphs).toEqual(declared);
  const editedMember = `graphs/${edited.graphId}/data.bin`;
  for (const [name, member] of Object.entries(source.files)) {
    if (member.dir || name === editedMember) continue;
    expect(await zip.file(name).async('nodebuffer'), name).toEqual(await member.async('nodebuffer'));
  }
  const reader = require('../../js/shared/prismBinary.js');
  const updated = reader.parseOuter(await zip.file(editedMember).async('uint8array'));
  expect(reader.extractSeriesPlotModes(updated).map(mode => mode.columnSummary)).toEqual(['mean-sd', 'mean-sd', 'mean-sd']);
  fs.writeFileSync(testInfo.outputPath('native-summary-copy.prism'), candidate);
});

test('exports a Column individual-value summary as a Prism copy', async ({ page }) => {
  test.setTimeout(90_000);
  const name = 'individual-baseline-notes.prism';
  const file = path.join(__dirname, '../../__tests__/fixtures/prism-binary/v10/notes', name);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await installPrismCopyProbe(page, 'savedPrismSummaryProbe', fs.readFileSync(file).toString('base64'), name);
  await page.locator('#welcomeGraphFileInput').setInputFiles(file);
  await expect.poll(() => page.evaluate(() => window.Main.session.getActiveTab()?.prismBinding?.graphId),
    { timeout: 60_000 }).toBeTruthy();
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  await expect(page.locator('#boxIndividualSummary')).toHaveValue('median-point');
  await page.locator('#boxIndividualSummary').selectOption('mean-ci');
  await page.locator('#boxPage').getByRole('tab', { name: 'General', exact: true }).click();
  await page.locator('#saveBox').click();
  await exportPrismCopy(page, 'savedPrismSummaryProbe');
  await expect.poll(() => page.evaluate(() => window.savedPrismSummaryProbe.bytes()?.length > 0
    || document.getElementById('prismSaveFormatPrompt-status')?.textContent), { timeout: 30_000 }).toBe(true);
  const summary = await page.evaluate(async () => {
    const { graphId } = window.Main.session.getActiveTab().prismBinding;
    const zip = await window.JSZip.loadAsync(window.savedPrismSummaryProbe.bytes());
    const bytes = await zip.file(`graphs/${graphId}/data.bin`).async('uint8array');
    const reader = window.Shared.prismBinary;
    return reader.extractSeriesPlotModes(reader.parseOuter(bytes)).map(plot => plot.columnSummary);
  });
  expect(summary).toEqual(['mean-ci', 'mean-ci', 'mean-ci']);
});

for (const extension of ['prism', 'pzfx']) {
  for (const [graphTitle, targetType, sourceName] of [
    ['H3K4me3', 'strip', 'C&RwKingFisher_Fig2'],
    ['H3K27me3', 'strip', 'C&RwKingFisher_Fig2'],
    ['H3K4me3', 'box', 'C&RwKingFisher_Fig2-individual'],
    ['H3K4me3', 'violin', 'C&RwKingFisher_Fig2-individual'],
    ['H3K27me3', 'box', 'C&RwKingFisher_Fig2-individual'],
    ['H3K27me3', 'violin', 'C&RwKingFisher_Fig2-individual']
  ]) {
    test(`saves grouped ${graphTitle} as ${targetType} in ${extension}`, async ({ page }, testInfo) => {
      test.setTimeout(120_000);
      const file = path.join(__dirname, '../../__tests__/fixtures/prism-binary/v10/controlled',
        `${sourceName}.${extension}`);
      await installLocalCdnOverrides(page);
      await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
      await installPrismCopyProbe(page, '__reverseGroupedSave', fs.readFileSync(file).toString('base64'), `grouped.${extension}`);
      page.once('dialog', dialog => dialog.accept());
      await page.locator('#welcomeGraphFileInput').setInputFiles(file);
      await expect.poll(() => page.evaluate(() => window.Main.session.workspaceState.tabs
        .filter(tab => !tab.isWelcome).length), { timeout: 60_000 }).toBe(2);
      await expect.poll(() => page.evaluate(title => window.Main.session.workspaceState.tabs
        .find(tab => tab.title === title)?.id, graphTitle), { timeout: 60_000 }).toBeTruthy();
      const tabId = await page.evaluate(title => window.Main.session.workspaceState.tabs.find(tab => tab.title === title).id, graphTitle);
      if (await page.evaluate(() => window.Main.session.workspaceState.activeTabId) !== tabId) {
        const label = page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${tabId}"] .workspace-tab__label`);
        await label.hover();
        await page.waitForFunction(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await label.click();
      }
      await expect.poll(() => page.evaluate(() => window.Main.session.workspaceState.activeTabId)).toBe(tabId);
      await waitForComponentOwnerReady(page, 'box', { tabId, requireMountedRoot: true, requireIdle: true });
      const binding = await page.evaluate(() => ({ ...window.Main.session.getActiveTab().prismBinding }));
      const untouched = await page.evaluate(async ({ tabId, extension }) => {
        const other = window.Main.session.workspaceState.tabs.find(tab => !tab.isWelcome && tab.id !== tabId).prismBinding;
        const bytes = window.__reverseGroupedSave.bytes();
        const graph = extension === 'pzfx' ? window.Shared.pzfxTransport.open(bytes).readGraph(other.graphId)
          : await (await window.JSZip.loadAsync(bytes)).file(`graphs/${other.graphId}/data.bin`).async('uint8array');
        return { graphId: other.graphId, hash: await window.Shared.prismDocument.sha256(graph) };
      }, { tabId, extension });
      await page.locator('#boxGraphType').selectOption(targetType);
      await waitForComponentOwnerReady(page, 'box', { tabId, requireMountedRoot: true, requireIdle: true });
      if (targetType === 'box' || targetType === 'violin') {
        const config = await page.evaluate(() => window.Components.box.getPayload().config);
        expect(Object.keys(config.shapeStyles)).toHaveLength(8);
        expect(config.axis.additionalTicks).toEqual({ x: [], y: [] });
        if (targetType === 'violin') {
          await expect(page.locator('#boxPlot [data-box-zero-reference="1"]')).toHaveCount(1);
        }
        for (const [index, body] of Object.entries(config.shapeStyles)) {
          expect(Number(body.thickness)).toBeGreaterThan(0);
          expect(config.summaryStyles[index]).toMatchObject({ color: body.borderColor, thickness: body.thickness });
        }
      }
      await page.locator('#boxPage').getByRole('tab', { name: 'General', exact: true }).click();
      await page.locator('#saveBox').click();
      await exportPrismCopy(page, '__reverseGroupedSave');
      await expect.poll(() => page.evaluate(() => window.__reverseGroupedSave.copies ||
        document.getElementById('prismSaveFormatPrompt-status')?.textContent), { timeout: 30_000 }).toBe(1);
      fs.writeFileSync(testInfo.outputPath(`reverse.${extension}`), Buffer.from(await page.evaluate(() => Array.from(window.__reverseGroupedSave.bytes()))));
      const untouchedHash = await page.evaluate(async ({ graphId, extension }) => {
        const bytes = window.__reverseGroupedSave.bytes();
        const graph = extension === 'pzfx' ? window.Shared.pzfxTransport.open(bytes).readGraph(graphId)
          : await (await window.JSZip.loadAsync(bytes)).file(`graphs/${graphId}/data.bin`).async('uint8array');
        return window.Shared.prismDocument.sha256(graph);
      }, { graphId: untouched.graphId, extension });
      expect(untouchedHash).toBe(untouched.hash);
      const reopened = await page.evaluate(async ({ extension, binding }) => {
        const result = await window.Shared.tableImport.openFile({ files: [new File([window.__reverseGroupedSave.bytes()], `saved.${extension}`)], dataset: {} }, {
          ...(extension === 'pzfx' ? { prismTableId: binding.tableId } : {}), prismGraphId: binding.graphId,
          suppressPrismBatch: true, renameTab: false, onRows: rows => ({ rows })
        });
        return { type: result.prismMeta?.graphType, summary: result.prismStyle?.columnSummary };
      }, { extension, binding });
      expect(reopened).toEqual({ type: targetType, summary: targetType === 'strip' ? 'median-point' : null });
    });
  }
}

for (const extension of ['prism', 'pzfx']) {
  test(`saves a grouped individual graph as upper SD bars in ${extension}`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const file = path.join(__dirname, '../../__tests__/fixtures/prism-binary/v10/controlled',
      `C&RwKingFisher_Fig2-individual.${extension}`);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await installPrismCopyProbe(page, '__groupedSave', fs.readFileSync(file).toString('base64'), `grouped.${extension}`);
    page.once('dialog', dialog => dialog.accept());
    await page.locator('#welcomeGraphFileInput').setInputFiles(file);
    await expect.poll(() => page.evaluate(() => window.Main.session.workspaceState.tabs
      .filter(tab => !tab.isWelcome).length), { timeout: 60_000 }).toBe(2);
    await expect.poll(() => page.evaluate(() => window.Main.session.workspaceState.tabs
      .some(tab => tab.title === 'H3K4me3')), { timeout: 30_000 }).toBe(true);
    const tabId = await page.evaluate(() => window.Main.session.workspaceState.tabs.find(tab => tab.title === 'H3K4me3').id);
    const tabLabel = page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${tabId}"] .workspace-tab__label`);
    if (await page.evaluate(() => window.Main.session.workspaceState.activeTabId) !== tabId) {
      await tabLabel.hover();
      await page.waitForFunction(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await tabLabel.click();
    }
    await expect.poll(() => page.evaluate(() => window.Main.session.workspaceState.activeTabId)).toBe(tabId);
    await waitForComponentOwnerReady(page, 'box', { tabId, requireMountedRoot: true, requireIdle: true });
    const sourceBinding = await page.evaluate(() => ({ ...window.Main.session.getActiveTab().prismBinding }));
    expect(sourceBinding.graphId).toBeTruthy();
    await page.locator('#boxGraphType').selectOption('bar');
    await expect(page.locator('#boxErrorMode')).toHaveValue('upper');
    await waitForComponentOwnerReady(page, 'box', { tabId, requireMountedRoot: true, requireIdle: true });
    await page.locator('#boxPage').getByRole('tab', { name: 'General', exact: true }).click();
    await page.locator('#saveBox').click();
    await exportPrismCopy(page, '__groupedSave');
    await expect.poll(() => page.evaluate(() => window.__groupedSave.copies ||
      document.getElementById('prismSaveFormatPrompt-status')?.textContent), { timeout: 30_000 }).toBe(1);
    const disk = await page.evaluate(() => Array.from(window.__groupedSave.bytes()));
    fs.writeFileSync(testInfo.outputPath(`saved.${extension}`), Buffer.from(disk));
    const reopened = await page.evaluate(async ({ extension, binding }) => {
      const result = await window.Shared.tableImport.openFile({ files: [new File([window.__groupedSave.bytes()], `saved.${extension}`)], dataset: {} }, {
        ...(extension === 'pzfx' ? { prismTableId: binding.tableId } : {}),
        prismGraphId: binding.graphId,
        suppressPrismBatch: true, renameTab: false, onRows: rows => ({ rows })
      });
      return { graphType: result.prismMeta?.graphType, errorMode: result.prismStyle?.barErrorMode,
        colors: result.prismStyle?.seriesStyles?.map(style => style.fillColor.hex), reason: result.prismMeta?.reason,
        table: binding.tableId, graph: binding.graphId };
    }, { extension, binding: sourceBinding });
    expect(reopened, JSON.stringify(reopened)).toMatchObject({ graphType: 'bar', errorMode: 'upper', colors: ['#7a7a7a', '#4d4d4d'] });
  });
}

for (const extension of ['prism', 'pzfx']) {
  test(`project information edits save to ${extension} and survive workspace reopen`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    const file = path.join(__dirname, '../../__tests__/fixtures/prism-binary/v10/notes', `individual-baseline-notes.${extension}`);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await installPrismCopyProbe(page, '__notesSave', fs.readFileSync(file).toString('base64'), `notes.${extension}`);
    await page.locator('#welcomeGraphFileInput').setInputFiles(file);
    await expect.poll(() => page.evaluate(() => window.Main.session.getActiveTab()?.prismBinding?.sourceId), { timeout: 60_000 }).toBeTruthy();
    const tabId = await page.evaluate(() => window.Main.session.getActiveTab().id);
    await waitForComponentOwnerReady(page, 'box', { tabId, requireMountedRoot: true, requireIdle: true });
    const notice = page.getByRole('region', { name: 'Prism import notice' });
    await expect(notice).toBeVisible();
    await notice.getByRole('button', { name: 'Show details' }).click();
    await expect(notice).toContainText('Project info 1: native note or information-field formatting is not reproduced');
    await expect(notice).toContainText('Source table notes: native note or information-field formatting is not reproduced');
    await notice.getByRole('button', { name: 'Dismiss Prism import notice' }).click();
    const notes = page.locator('#boxPage .shared-notes');
    await notes.locator(':scope > summary').click();
    await notes.locator('.project-details summary').filter({ hasText: 'Project info 1' }).click();
    await expect(notes.locator('.shared-notes__editor')).toHaveText('just a test with notes');
    await expect(notes.getByLabel('Project info 1 notes', { exact: true })).toHaveCount(0);
    await notes.locator('.shared-notes__editor').fill('Updated project notes\nSecond line');
    await notes.getByLabel('Project info 1 field 2 value', { exact: true }).fill('Experiment 42');
    await notes.locator('.project-details summary').filter({ hasText: /^Project details$/ }).click();
    await notes.locator('.project-details > details').first().getByRole('button', { name: 'Add field', exact: true }).click();
    await notes.getByLabel('Project details field 1 name', { exact: true }).fill('Batch');
    await notes.getByLabel('Project details field 1 value', { exact: true }).fill('Graphitix document context');
    await page.screenshot({ path: testInfo.outputPath(`project-details-${extension}.png`), fullPage: true });
    await page.locator('#boxPage').getByRole('tab', { name: 'General', exact: true }).click();
    await page.locator('#saveBox').click();
    await exportPrismCopy(page, '__notesSave');
    await expect.poll(() => page.evaluate(() => window.__notesSave.copies || document.getElementById('prismSaveFormatPrompt-status')?.textContent), { timeout: 30_000 }).toBe(1);
    const saved = await page.evaluate(async extension => {
      const result = await window.Shared.tableImport.openFile({ files: [new File([window.__notesSave.bytes()], `saved.${extension}`)], dataset: {} }, {
        suppressPrismBatch: true, renameTab: false, onRows: rows => ({ rows })
      });
      return result.prismProjectNotes;
    }, extension);
    expect(saved[0].notes).toBe('Updated project notes\nSecond line');
    expect(saved[0].fields[1].value).toBe('Experiment 42');
    const archive = await page.evaluate(async () => {
      const context = window.Main.tabs.getSessionActionsContext();
      const checkpoint = await window.Main.sessionActions.createDocumentCheckpoint(context, { scope: 'workspace', includeRenderCacheInSnapshot: false });
      const blob = await window.Main.sessionActions.serializeDocumentCheckpoint(context, checkpoint, { useWorker: false });
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    });
    const archivePath = testInfo.outputPath('notes.graph'); fs.writeFileSync(archivePath, Buffer.from(archive));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#welcomeGraphFileInput').setInputFiles(archivePath);
    await expect.poll(() => page.evaluate(() => window.Main.session.workspaceState.projectDetails?.[0]?.fields?.[0]?.value), { timeout: 60_000 }).toBe('Graphitix document context');
    await expect.poll(() => page.evaluate(() => window.Main.session.workspaceState.sourceDocuments?.[0]?.projectNotes?.[0]?.notes)).toBe('Updated project notes\nSecond line');
    await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
    const fidelity = page.locator('#prismFidelityDetailsButton');
    await expect(fidelity).toBeVisible();
    await fidelity.click();
    const details = page.getByRole('dialog', { name: 'Prism fidelity details' });
    await expect(details).toContainText('Project info 1: native note or information-field formatting is not reproduced');
    await expect(details).toContainText('Source table notes: native note or information-field formatting is not reproduced');
    await details.getByRole('button', { name: 'Close', exact: true }).click();
  });
}

async function commitNumericCellWithEnter(workspace){
  const target = await workspace.locator('.ag-center-cols-container .ag-row:not(.ag-row-pinned) .ag-cell[col-id^="c"]')
    .evaluateAll(cells => {
      for(const cell of cells){
        const col = Number(String(cell.getAttribute('col-id') || '').slice(1));
        const row = Number(cell.closest('.ag-row')?.getAttribute('row-index'));
        const text = String(cell.innerText || '').trim();
        if(col > 0 && row > 1 && Number.isInteger(row) && text && Number.isFinite(Number(text))){
          return { row, col, value: String(Number(text) + 1) };
        }
      }
      return null;
    });
  expect(target).toBeTruthy();
  const cell = workspace.locator(`.ag-center-cols-container .ag-row[row-index="${target.row}"] .ag-cell[col-id="c${target.col}"]`).first();
  await cell.dblclick();
  const editor = workspace.locator('.ag-cell-inline-editing input.ag-text-field-input, .ag-cell-inline-editing input.ag-input-field-input[type="text"]').first();
  await expect(editor).toBeVisible();
  await editor.fill(target.value);
  await editor.press('Enter');
  await expect.poll(() => cell.innerText()).toBe(target.value);
  await expect(cell).not.toHaveClass(/ag-cell-inline-editing/);
  return target;
}

for (const extension of ['prism', 'pzfx']) for (const name of ['pie', 'donut', 'stacked']) {
  test(`saves edited ${name} data to its original ${extension} project`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    const file = path.join(__dirname, '../../__tests__/fixtures/prism-binary/v10/parts-of-whole', `${name}.${extension}`);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await installPrismCopyProbe(page, '__pieSave', fs.readFileSync(file).toString('base64'), `${name}.${extension}`);
    await page.locator('#welcomeGraphFileInput').setInputFiles(file);
    await expect.poll(() => page.evaluate(() => window.Main.session.getActiveTab()?.prismBinding?.graphId), { timeout: 60_000 }).toBeTruthy();
    const tabId = await page.evaluate(() => window.Main.session.getActiveTab().id);
    await waitForComponentOwnerReady(page, 'pie', { tabId, requireMountedRoot: true, requireIdle: true });
    const workspace = page.locator('#piePage:not([hidden])');
    const edit = await commitNumericCellWithEnter(workspace);
    if (extension === 'pzfx' && name === 'donut') {
      const title = workspace.locator('text[data-font-role="graphTitle"]').first();
      const graphToggle = workspace.locator('.resizer-graph-title-checkbox');
      await expect(graphToggle).not.toBeChecked();
      await workspace.locator('.resizer-options-summary').click();
      await graphToggle.check();
      await workspace.locator('.resizer-options-summary').click();
      await expect(title).toBeVisible();
      await title.dblclick();
      const editor = page.locator('textarea.inline-edit-input');
      await editor.fill('Updated proportion');
      const bounds = await workspace.locator('#pieSvg').boundingBox();
      await page.mouse.click(bounds.x + 2, bounds.y + 2);
      await expect(editor).toBeHidden();
      await workspace.locator('#pieChartType').selectOption('pie');
      await waitForComponentOwnerReady(page, 'pie', { tabId, requireMountedRoot: true, requireIdle: true });
    }
    await workspace.getByRole('tab', { name: 'General', exact: true }).click();
    await workspace.getByRole('button', { name: 'Save changes', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Save changes', exact: true });
    await exportPrismCopy(page, '__pieSave');
    await expect.poll(() => page.evaluate(() => window.__pieSave.copies || document.getElementById('prismSaveFormatPrompt-status')?.textContent), { timeout: 30_000 }).toBe(1);
    if (extension === 'pzfx') {
      const encoded = await page.evaluate(() => btoa(Array.from(window.__pieSave.bytes(), value => String.fromCharCode(value)).join('')));
      fs.writeFileSync(testInfo.outputPath('saved.pzfx'), Buffer.from(encoded, 'base64'));
    }
    const saved = await page.evaluate(async ext => {
      const result = await window.Shared.tableImport.openFile({ files: [new File([window.__pieSave.bytes()], `saved.${ext}`)], dataset: {} }, {
        suppressPrismBatch: true, renameTab: false, onRows: rows => ({ rows })
      });
      return { type: result.prismMeta.graphType, rows: result.rows, title: result.prismStyle?.title,
        border: result.prismStyle?.pieBorder?.outer };
    }, extension);
    expect(saved.type).toBe(extension === 'pzfx' && name === 'donut' ? 'pie' : name);
    if (extension === 'pzfx' && name === 'donut') expect(saved.title).toBe('Updated proportion');
    expect(saved.rows.flat().map(String)).toContain(edit.value);
    if (extension === 'pzfx' && name === 'donut') {
      // The ordinary divider editor must not overwrite an unrelated native perimeter.
      const hashBefore = await page.evaluate(() => Shared.prismDocument.sha256(window.__pieSave.bytes()));
      await workspace.locator('#pieSvg [data-pie-trace="1"]').first().dispatchEvent('click');
      await page.locator('.pie-trace-controls .shared-border-style-chip').click();
      const picker = page.getByRole('dialog', { name: 'Color picker' });
      const thickness = picker.locator('input[aria-label="Border thickness"]');
      await thickness.fill('2.874');
      await thickness.press('Enter');
      const color = picker.getByRole('textbox', { name: 'Enter a hex color' });
      await color.fill('#ff0000');
      await color.press('Enter');
      await page.keyboard.press('Escape');
      await workspace.getByRole('tab', { name: 'General', exact: true }).click();
      await workspace.getByRole('button', { name: 'Save changes', exact: true }).click();
      await expect(dialog.getByRole('button', { name: 'Export Prism copy', exact: true })).toBeDisabled();
      await expect(dialog.getByRole('button', { name: 'Save Graphitix file (.graph)', exact: true })).toBeEnabled();
      await expect.poll(() => page.evaluate(() => window.__pieSave.copies)).toBe(1);
      expect(await page.evaluate(() => Shared.prismDocument.sha256(window.__pieSave.bytes()))).toBe(hashBefore);
    }
  });
}

test('cold workspace reopen loads native compression support for a PZFX copy', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const { buildWorkspaceArchive, openWorkspaceArchive } = require('../helpers/archiveDriver');
  const { waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
  const name = 'individual-baseline.pzfx';
  const file = path.join(__dirname, '../../__tests__/fixtures/prism-binary/v10/matched-pzfx', name);
  const source = fs.readFileSync(file);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await page.locator('#welcomeGraphFileInput').setInputFiles(file);
  await expect.poll(() => page.evaluate(() => window.Main.session.getActiveTab()?.prismBinding?.graphId),
    { timeout: 60_000 }).toBeTruthy();
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  await expect(page.locator('#boxIndividualSummary')).toHaveValue('median-point');
  await page.locator('#boxIndividualSummary').selectOption('mean-ci');
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  const archive = await buildWorkspaceArchive(page);
  await openWorkspaceArchive(page, archive, { filePath: testInfo.outputPath('pzfx.graph'), componentType: 'box' });
  await waitForDocumentOpenComplete(page);
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  await expect(page.locator('#boxIndividualSummary')).toHaveValue('mean-ci');
  expect(await page.evaluate(() => typeof window.pako)).toBe('undefined');
  await installPrismCopyProbe(page, 'coldPzfxProbe', source.toString('base64'), name);
  await page.locator('#boxPage').getByRole('tab', { name: 'General', exact: true }).click();
  await page.locator('#saveBox').click();
  await exportPrismCopy(page, 'coldPzfxProbe');
  const result = await page.evaluate(() => {
    const { prismBinding: binding } = Main.session.getActiveTab();
    const probe = window.coldPzfxProbe;
    const before = Shared.pzfxTransport.open(probe.original);
    const after = Shared.pzfxTransport.open(probe.bytes());
    const reader = Shared.prismBinary;
    const graph = reader.parseOuter(after.readGraph(binding.graphId));
    return {
      dataPreserved: before.table(binding.tableId).isEqualNode(after.table(binding.tableId)),
      summaries: reader.extractSeriesPlotModes(graph).map(mode => mode.columnSummary),
      loaded: typeof window.pako?.Inflate === 'function'
    };
  });
  expect(result).toEqual({ dataPreserved: true, summaries: ['mean-ci', 'mean-ci', 'mean-ci'], loaded: true });
});

test('imports Prism radial plot dimensions into Pie and Donut geometry', async ({ page }) => {
  test.setTimeout(90_000);
  const file = path.join(__dirname, '../../__tests__/fixtures/prism-binary/v10/parts-of-whole/donut-big.prism');
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await page.locator('#welcomeGraphFileInput').setInputFiles(file);
  await expect.poll(() => page.evaluate(() => window.Main.session.getActiveTab()?.prismBinding?.graphId), { timeout: 60_000 }).toBeTruthy();
  const tabId = await page.evaluate(() => window.Main.session.getActiveTab().id);
  await waitForComponentOwnerReady(page, 'pie', { tabId, requireMountedRoot: true, requireIdle: true });
  const measured = await page.locator('#pieSvg').evaluate(svg => {
    const nodes = Array.from(svg.querySelectorAll('[data-pie-trace]'));
    const boxes = nodes.map(node => node.getBBox());
    const left = Math.min(...boxes.map(box => box.x));
    const top = Math.min(...boxes.map(box => box.y));
    const right = Math.max(...boxes.map(box => box.x + box.width));
    const bottom = Math.max(...boxes.map(box => box.y + box.height));
    const node = nodes[0];
    const box = { width: right - left, height: bottom - top };
    const tab = window.Main.session.getActiveTab();
    return { width: box.width, height: box.height, type: node.getAttribute('data-pie-trace-mode'),
      svg: { width: svg.getAttribute('width'), height: svg.getAttribute('height'), viewBox: svg.getAttribute('viewBox') }, count: nodes.length,
      config: tab?.payload?.config?.prismRadialDiameterPx };
  });
  expect(measured, JSON.stringify(measured)).toMatchObject({ type: 'donut' });
  expect(measured.width, JSON.stringify(measured)).toBeGreaterThan(340);
  expect(measured.width).toBeLessThan(350);
  expect(Math.abs(measured.width - measured.height)).toBeLessThan(1);
});

for (const [name, component] of [['column', 'box'], ['x_y_no_rep', 'scatter']]) {
  test(`saves ${component} table edits to its PZFX source`, async ({ page }) => {
    test.setTimeout(100_000);
    const file = path.join(__dirname, '../../__tests__/fixtures/prism/v1', `${name}.pzfx`);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await installPrismCopyProbe(page, '__pzfxGeneralSave', fs.readFileSync(file).toString('base64'), `${name}.pzfx`);
    await page.locator('#welcomeGraphFileInput').setInputFiles(file);
    await expect.poll(() => page.evaluate(type => window.Main.session.workspaceState.tabs.find(tab => tab.type === type)?.prismBinding?.graphId, component),
      { timeout: 60_000 }).toBeTruthy();
    const tabId = await page.evaluate(type => window.Main.session.workspaceState.tabs.find(tab => tab.type === type).id, component);
    await page.locator(`.workspace-tab[data-tab-id="${tabId}"]`).click();
    await waitForComponentOwnerReady(page, component, { tabId, requireMountedRoot: true, requireIdle: true });
    const workspace = page.locator(`#${component}Page:not([hidden])`);
    const edit = await commitNumericCellWithEnter(workspace);
    await workspace.getByRole('tab', { name: 'General', exact: true }).click();
    await workspace.getByRole('button', { name: 'Save changes', exact: true }).click();
    await exportPrismCopy(page, '__pzfxGeneralSave');
    await expect.poll(() => page.evaluate(() => window.__pzfxGeneralSave.copies || document.getElementById('prismSaveFormatPrompt-status')?.textContent),
      { timeout: 30_000 }).toBe(1);
    const values = await page.evaluate(() => {
      const project = Shared.pzfxTransport.open(window.__pzfxGeneralSave.bytes());
      return project.sourceColumns(project.table(window.Main.session.getActiveTab().prismBinding.tableId))
        .flatMap(column => column.values.map(node => node.textContent));
    });
    expect(values).toContain(edit.value);
  });
}

for (const [extension, file] of [
  ['prism', 'prism-binary/v10/controlled/survival-baseline-20261026.prism'],
  ['pzfx', 'prism-binary/v10/matched-pzfx/survival-line-1pt-20261026.pzfx']
]) {
  test(`saves Survival observations to its original ${extension} project`, async ({ page }) => {
    test.setTimeout(100_000);
    const filePath = path.join(__dirname, '../../__tests__/fixtures', file);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await installPrismCopyProbe(page, '__survivalSave', fs.readFileSync(filePath).toString('base64'), path.basename(filePath));
    await page.locator('#welcomeGraphFileInput').setInputFiles(filePath);
    await expect.poll(() => page.evaluate(() => window.Main.session.getActiveTab()?.type), { timeout: 60_000 }).toBe('survival');
    const tabId = await page.evaluate(() => window.Main.session.getActiveTab().id);
    await waitForComponentOwnerReady(page, 'survival', { tabId, requireMountedRoot: true, requireIdle: true });
    const workspace = page.locator('#survivalPage:not([hidden])');
    const edit = await commitNumericCellWithEnter(workspace);
    await workspace.getByRole('tab', { name: 'General', exact: true }).click();
    await workspace.getByRole('button', { name: 'Save changes', exact: true }).click();
    await exportPrismCopy(page, '__survivalSave');
    await expect.poll(() => page.evaluate(() => window.__survivalSave.copies
      || document.getElementById('prismSaveFormatPrompt-status')?.textContent), { timeout: 30_000 }).toBe(1);
    const savedRows = await page.evaluate(async ext => {
      const result = await window.Shared.tableImport.openFile({ files: [new File([window.__survivalSave.bytes()], `saved.${ext}`)], dataset: {} }, {
        suppressPrismBatch: true, renameTab: false, onRows: rows => ({ rows })
      });
      return result.rows;
    }, extension);
    expect(savedRows.flat().map(String)).toContain(edit.value);
  });
}

test('exports a PZFX copy without overwriting an external modification', async ({ page }) => {
  test.setTimeout(90_000);
  const file = path.join(__dirname, '../../__tests__/fixtures/prism-binary/v10/parts-of-whole/donut.pzfx');
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await installPrismCopyProbe(page, '__pzfxConflict', fs.readFileSync(file).toString('base64'), 'donut.pzfx');
  await page.locator('#welcomeGraphFileInput').setInputFiles(file);
  await expect.poll(() => page.evaluate(() => window.Main.session.getActiveTab()?.prismBinding?.graphId), { timeout: 60_000 }).toBeTruthy();
  await waitForComponentOwnerReady(page, 'pie', { requireMountedRoot: true, requireIdle: true });
  const workspace = page.locator('#piePage:not([hidden])');
  await commitNumericCellWithEnter(workspace);
  await page.evaluate(() => window.__pzfxConflict.change());
  await workspace.getByRole('tab', { name: 'General', exact: true }).click();
  await workspace.getByRole('button', { name: 'Save changes', exact: true }).click();
  await exportPrismCopy(page, '__pzfxConflict');
  expect(await page.evaluate(() => window.__pzfxConflict.copies)).toBe(1);
  expect(await page.evaluate(() => Array.from(window.__pzfxConflict.source()))).toEqual([...fs.readFileSync(file), 32]);
});

test('retains the PZFX file handle selected at Welcome', async ({ page }) => {
  test.setTimeout(90_000);
  const file = path.join(__dirname, '../../__tests__/fixtures/prism-binary/v10/parts-of-whole/donut.pzfx');
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await installPrismCopyProbe(page, '__pzfxPicker', fs.readFileSync(file).toString('base64'), 'donut.pzfx', { allowOpen: true });
  await page.locator('#welcomeFileDropZone').click();
  await expect.poll(() => page.evaluate(() => window.Main.session.getActiveTab()?.prismBinding?.graphId), { timeout: 60_000 }).toBeTruthy();
  await waitForComponentOwnerReady(page, 'pie', { requireMountedRoot: true, requireIdle: true });
  const workspace = page.locator('#piePage:not([hidden])');
  await expect(workspace.locator('[data-document-title="1"]')).toContainText('Imported: donut.pzfx');
  await commitNumericCellWithEnter(workspace);
  await workspace.getByRole('tab', { name: 'General', exact: true }).click();
  await workspace.getByRole('button', { name: 'Save changes', exact: true }).click();
  await exportPrismCopy(page, '__pzfxPicker');
  await expect.poll(() => page.evaluate(() => window.__pzfxPicker.copies || document.getElementById('prismSaveFormatPrompt-status')?.textContent),
    { timeout: 30_000 }).toBe(1);
  expect(await page.evaluate(() => window.__pzfxPicker.opens)).toBe(1);
});

test('saves a Line marker color to its PZFX graph template', async ({ page }, testInfo) => {
  test.setTimeout(100_000);
  const file = path.join(__dirname, '../../__tests__/fixtures/prism-binary/v10/paired/line-graph.pzfx');
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await installPrismCopyProbe(page, '__pzfxStyle', fs.readFileSync(file).toString('base64'), 'line-graph.pzfx');
  await page.locator('#welcomeGraphFileInput').setInputFiles(file);
  await expect.poll(() => page.evaluate(() => window.Main.session.getActiveTab()?.prismBinding?.graphId), { timeout: 60_000 }).toBeTruthy();
  await waitForComponentOwnerReady(page, 'line', { requireMountedRoot: true, requireIdle: true });
  const readGraph = () => page.evaluate(() => {
    const id = window.Main.session.getActiveTab().prismBinding.graphId;
    const project = window.Shared.pzfxTransport.open(window.__pzfxStyle.bytes());
    const reader = window.Shared.prismBinary;
    return reader.inspect(project.readGraph(id), data => window.pako.inflate(data));
  });
  const original = await readGraph();
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: viewport.width - 120, height: viewport.height + 60 });
  await waitForComponentOwnerReady(page, 'line', { requireMountedRoot: true, requireIdle: true });
  const workspace = page.locator('#linePage:not([hidden])');
  const marker = workspace.locator('#linePlot [data-line-point-interaction]').nth(7);
  await expect(marker).toBeVisible();
  await marker.click();
  const toolbar = page.locator('.font-toolbar-host[data-font-toolbar-scope="line"]').last();
  await expect(toolbar).toBeVisible();
  await toolbar.locator('.shared-fill-style-chip').first().click();
  const picker = page.getByRole('dialog', { name: 'Color picker' });
  const color = picker.getByRole('textbox', { name: 'Enter a hex color' });
  await color.fill('#008000');
  await color.press('Enter');
  await page.keyboard.press('Escape');
  await workspace.getByRole('tab', { name: 'General', exact: true }).click();
  await workspace.getByRole('button', { name: 'Save changes', exact: true }).click();
  await exportPrismCopy(page, '__pzfxStyle');
  await expect.poll(() => page.evaluate(() => window.__pzfxStyle.copies || document.getElementById('prismSaveFormatPrompt-status')?.textContent),
    { timeout: 30_000 }).toBe(1);
  const encoded = await page.evaluate(() => btoa(Array.from(window.__pzfxStyle.bytes(), value => String.fromCharCode(value)).join('')));
  fs.writeFileSync(testInfo.outputPath('saved.pzfx'), Buffer.from(encoded, 'base64'));
  const saved = await readGraph();
  expect(saved.seriesStyles.map(item => item.symbolColor?.hex)).toContain('#008000');
  expect(saved.axisGeometry).toEqual(original.axisGeometry);
});

for (const extension of ['prism', 'pzfx']) for (const [from, to] of [['pie', 'donut'], ['pie', 'stacked'], ['donut', 'pie'], ['donut', 'stacked'], ['stacked', 'pie'], ['stacked', 'donut']]) {
test(`saves ${from} as ${to} to the original ${extension} file`, async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const file = path.join(__dirname, '../../__tests__/fixtures/prism-binary/v10/parts-of-whole', `${from}.${extension}`);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await installPrismCopyProbe(page, '__pieTypeSave', fs.readFileSync(file).toString('base64'), `${from}.${extension}`);
  await page.locator('#welcomeGraphFileInput').setInputFiles(file);
  await expect.poll(() => page.evaluate(() => window.Main.session.getActiveTab()?.prismBinding?.graphId), { timeout: 60_000 }).toBeTruthy();
  await waitForComponentOwnerReady(page, 'pie', { requireMountedRoot: true, requireIdle: true });
  await page.locator('#pieChartType').selectOption(to);
  await waitForComponentOwnerReady(page, 'pie', { requireMountedRoot: true, requireIdle: true });
  const workspace = page.locator('#piePage:not([hidden])');
  await workspace.getByRole('tab', { name: 'General', exact: true }).click();
  await workspace.getByRole('button', { name: 'Save changes', exact: true }).click();
  await exportPrismCopy(page, '__pieTypeSave');
  await expect.poll(() => page.evaluate(() => window.__pieTypeSave.copies || document.getElementById('prismSaveFormatPrompt-status')?.textContent), { timeout: 30_000 }).toBe(1);
  if (extension === 'pzfx') {
    const encoded = await page.evaluate(() => btoa(Array.from(window.__pieTypeSave.bytes(), value => String.fromCharCode(value)).join('')));
    fs.writeFileSync(testInfo.outputPath('saved.pzfx'), Buffer.from(encoded, 'base64'));
  }
  const graphType = await page.evaluate(async ext => {
    const result = await window.Shared.tableImport.openFile({ files: [new File([window.__pieTypeSave.bytes()], `saved.${ext}`)], dataset: {} }, {
      suppressPrismBatch: true, renameTab: false, onRows: rows => ({ rows })
    });
    return result.prismMeta.graphType;
  }, extension);
  expect(graphType).toBe(to);
});
}

for (const [source, from, to, reference] of [
  ['xy-individual-values-baseline', 'strip', 'box', 'xy-boxplot-baseline'],
  ['xy-boxplot-baseline', 'box', 'strip', 'xy-individual-values-baseline']
]) {
  test(`Prism XY graph type change from ${from} to ${to} saves through the live dialog`, async ({ page }) => {
    test.setTimeout(120_000);
    const fixtures = path.join(__dirname, '../../__tests__/fixtures/prism-binary/v10/controlled');
    const file = path.join(fixtures, `${source}.prism`);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    await installPrismCopyProbe(page, '__prismTypeWrite', fs.readFileSync(file).toString('base64'), `${source}.prism`);
    await page.locator('#welcomeGraphFileInput').setInputFiles(file);
    await expect.poll(() => page.evaluate(() => window.Main.session.getActiveTab()?.type), { timeout: 60_000 }).toBe('box');
    const tabId = await page.evaluate(() => window.Main.session.getActiveTab().id);
    await waitForComponentOwnerReady(page, 'box', { tabId, requireMountedRoot: true, requireIdle: true });
    const workspace = page.locator('#boxPage:not([hidden])');
    const graphType = workspace.locator('#boxGraphType');
    await expect(graphType).toHaveValue(from);
    const original = await page.evaluate(async () => {
      const imported = await window.Shared.tableImport.openFile({ files: [new File([window.__prismTypeWrite.bytes()], 'source.prism')], dataset: {} }, {
        suppressPrismBatch: true, renameTab: false, onRows: rows => ({ rows })
      });
      return imported.rows;
    });
    await graphType.selectOption(to);
    await waitForComponentOwnerReady(page, 'box', { tabId, requireMountedRoot: true, requireIdle: true });
    await expect.poll(() => page.evaluate(() => window.Components.box.getPayload().config.graphType)).toBe(to);
    const directory = path.resolve(__dirname, '../../artifacts/prism-type-change', `${from}-to-${to}`);
    fs.mkdirSync(directory, { recursive: true });
    const diagnostic = await page.evaluate(() => ({ config: window.Components.box.getPayload().config,
      baseline: window.Main.session.getActiveTab().prismBinding.savebackProof.styleFields }));
    fs.writeFileSync(path.join(directory, 'graphitix-state.json'), JSON.stringify(diagnostic, null, 2));
    await workspace.locator('#boxPlot svg').screenshot({ path: path.join(directory, 'graphitix.png') });
    await workspace.getByRole('tab', { name: 'General', exact: true }).click();
    await workspace.getByRole('button', { name: 'Save changes', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Save changes', exact: true });
    await exportPrismCopy(page, '__prismTypeWrite');
    await expect.poll(() => page.evaluate(() => window.__prismTypeWrite.copies > 0 ? 'saved'
      : document.getElementById('prismSaveFormatPrompt-status')?.textContent || 'pending'), { timeout: 30_000 }).toBe('saved');
    await expect(dialog).toBeHidden();
    const saved = await page.evaluate(async () => {
      const bytes = window.__prismTypeWrite.bytes();
      const imported = await window.Shared.tableImport.openFile({ files: [new File([bytes], 'saved.prism')], dataset: {} }, {
        suppressPrismBatch: true, renameTab: false, onRows: rows => ({ rows })
      });
      return { rows: imported.rows, component: imported.prismMeta.component, graphType: imported.prismMeta.graphType,
        tableType: imported.prismMeta.tableType, tableId: imported.prismTableId,
        graphId: window.Main.session.getActiveTab().prismBinding.graphId,
        disk: btoa(Array.from(bytes, value => String.fromCharCode(value)).join('')) };
    });
    expect(saved).toMatchObject({ component: 'box', graphType: to, tableType: 'xy' });
    expect(saved.rows).toEqual(original);
    expect(pageErrors).toEqual([]);
    const candidate = path.join(directory, 'candidate.prism');
    fs.writeFileSync(candidate, Buffer.from(saved.disk, 'base64'));
    fs.writeFileSync(path.join(directory, 'manifest.json'), JSON.stringify([{
      component: `${from}-to-${to}`, sourceFile: file, file: candidate, styleOnlyFile: candidate,
      presentationReferenceFile: path.join(fixtures, `${reference}.prism`), graphId: saved.graphId,
      styleOptions: { component: 'box', graphType: to, tableFormat: 'xy', dataFormat: 'y_replicates', seriesIndices: [0, 1] },
      requestedEdits: [{ path: '/payload/config/graphType', value: to }],
      expectedImportedData: { tableId: saved.tableId, rows: saved.rows }
    }], null, 2));
    if (from === 'strip') {
      await graphType.selectOption(from);
      await waitForComponentOwnerReady(page, 'box', { tabId, requireMountedRoot: true, requireIdle: true });
      await workspace.getByRole('tab', { name: 'General', exact: true }).click();
      await workspace.getByRole('button', { name: 'Save changes', exact: true }).click();
      const secondDialog = page.getByRole('dialog', { name: 'Save changes', exact: true });
      await exportPrismCopy(page, '__prismTypeWrite');
      await expect.poll(() => page.evaluate(() => window.__prismTypeWrite.copies), { timeout: 30_000 }).toBe(2);
      await expect(secondDialog).toBeHidden();
      const twice = await page.evaluate(async () => {
        const imported = await window.Shared.tableImport.openFile({ files: [new File([window.__prismTypeWrite.bytes()], 'twice.prism')], dataset: {} }, {
          suppressPrismBatch: true, renameTab: false, onRows: rows => ({ rows })
        });
        return { graphType: imported.prismMeta.graphType, rows: imported.rows };
      });
      expect(twice).toEqual({ graphType: from, rows: original });
    }
  });
}

test('numeric Scatter saves display changes and raw replicates to Prism', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const file = path.join(__dirname, '../../__tests__/fixtures/prism-binary/v10/saveback/scatter-mixed-sem-native.prism');
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await installPrismCopyProbe(page, '__prismMixedWrite', fs.readFileSync(file).toString('base64'), 'scatter-mixed-sem-native.prism');
  await page.locator('#welcomeGraphFileInput').setInputFiles(file);
  await expect.poll(() => page.evaluate(() => window.Main.session.getActiveTab()?.type), { timeout: 60_000 }).toBe('scatter');
  const tabId = await page.evaluate(() => window.Main.session.getActiveTab().id);
  await waitForComponentOwnerReady(page, 'scatter', { tabId, requireMountedRoot: true, requireIdle: true });
  await page.locator('#scatterPage:not([hidden]) [data-scatter-point-interaction]').first().click();
  const mode = page.locator('.scatter-grouped-mode-select:visible').last();
  await expect(mode).toHaveValue('per-dataset');
  await mode.selectOption('individual');
  await expect.poll(() => page.evaluate(() => window.Components.scatter.getPayload().config.prismXYPresentation)).toEqual(['individual', 'individual']);
  const replicate = page.locator('#scatterPage .ag-center-cols-container .ag-row[row-index="0"] .ag-cell[col-id="c6"]');
  await replicate.dblclick();
  await replicate.locator('input').fill('24');
  await page.keyboard.press('Enter');
  await waitForComponentOwnerReady(page, 'scatter', { tabId, requireMountedRoot: true, requireIdle: true });
  const directory = testInfo.outputPath('live-save');
  fs.mkdirSync(directory, { recursive: true });
  await page.locator('#scatterPage:not([hidden]) #scatterPlot').screenshot({ path: path.join(directory, 'graphitix.png') });
  await page.locator('#scatterPage:not([hidden])').getByRole('tab', { name: 'General', exact: true }).click();
  await page.locator('#scatterPage:not([hidden])').getByRole('button', { name: 'Save changes', exact: true }).click();
  await exportPrismCopy(page, '__prismMixedWrite');
  await expect.poll(() => page.evaluate(() => window.__prismMixedWrite.copies > 0 ? 'saved'
    : document.getElementById('prismSaveFormatPrompt-status')?.textContent || 'pending'), { timeout: 30_000 }).toBe('saved');
  const firstModes = await page.evaluate(async () => {
    const imported = await window.Shared.tableImport.openFile({ files: [new File([window.__prismMixedWrite.bytes()], 'saved.prism')], dataset: {} }, {
      suppressPrismBatch: true, renameTab: false, onRows: rows => ({ rows })
    });
    return imported.prismMeta.prismXYPresentation;
  });
  expect(firstModes).toEqual(['individual', 'individual']);
  await page.locator('#scatterPage:not([hidden]) [data-scatter-point-interaction]').first().click();
  await page.locator('.scatter-grouped-mode-select:visible').last().selectOption('mean-sem');
  await expect.poll(() => page.evaluate(() => window.Components.scatter.getPayload().config.prismXYPresentation)).toEqual(['mean-sem', 'mean-sem']);
  await expect(page.locator('#scatterPage:not([hidden]) [data-scatter-error-bar]')).toHaveCount(12);
  await page.locator('#scatterPage:not([hidden])').getByRole('tab', { name: 'General', exact: true }).click();
  await page.locator('#scatterPage:not([hidden])').getByRole('button', { name: 'Save changes', exact: true }).click();
  await exportPrismCopy(page, '__prismMixedWrite');
  await expect.poll(() => page.evaluate(() => window.__prismMixedWrite.copies), { timeout: 30_000 }).toBe(2);
  const saved = await page.evaluate(async () => {
    const bytes = window.__prismMixedWrite.bytes();
    const imported = await window.Shared.tableImport.openFile({ files: [new File([bytes], 'saved.prism')], dataset: {} }, {
      suppressPrismBatch: true, renameTab: false, onRows: rows => ({ rows })
    });
    return { presentation: imported.prismMeta.prismXYPresentation, visible: imported.prismMeta.prismXYUncertaintyVisible,
      row: imported.rows[1].slice(0, 8), rows: imported.rows,
      binding: window.Main.session.getActiveTab().prismBinding,
      disk: btoa(Array.from(bytes, value => String.fromCharCode(value)).join('')) };
  });
  expect(saved.presentation).toEqual(['mean-sem', 'mean-sem']);
  expect(saved.visible).toEqual([true, true]);
  expect(saved.row).toEqual(['', '0', '45', '34', '', '12', '24', '20']);
  const candidate = path.join(directory, 'scatter-live.prism');
  await page.locator('#scatterPage:not([hidden]) #scatterPlot').screenshot({ path: path.join(directory, 'graphitix.png') });
  fs.writeFileSync(candidate, Buffer.from(saved.disk, 'base64'));
  fs.writeFileSync(path.join(directory, 'manifest.json'), JSON.stringify([{ component: 'scatter', file: candidate,
    sourceFile: file, graphId: saved.binding.graphId,
    styleOptions: { component: 'scatter', seriesIndices: [0, 1] },
    requestedEdits: [0, 1].map(index => ({ path: `/payload/config/prismXYPresentation/${index}`, value: 'mean-sem' })),
    expectedImportedData: { tableId: saved.binding.dataSheetId, rows: saved.rows,
      prismXYPresentation: saved.presentation } }], null, 2));
});

for (const [component, fixture, folder = 'controlled'] of [
  ['line', 'line-graph'], ['scatter', 'scatter-graph'],
  ['box', 'xy-individual-values-baseline'], ['box', 'xy-boxplot-baseline'],
  ['survival', 'survival-baseline-20261026'], ['pie', 'pie-chart-import-baseline'],
  ['pie', 'donut', 'parts-of-whole']
]) {
  test(`Prism ${component} title${component === 'line' ? ' and symbol' : ''} edits save through the owning live component: ${fixture}`, async ({ page }) => {
    test.setTimeout(100_000);
    page.setDefaultTimeout(12_000);
    const file = path.join(__dirname, '../../__tests__/fixtures/prism-binary/v10', folder, `${fixture}.prism`);
    const inputArchive = await JSZip.loadAsync(fs.readFileSync(file));
    const expectedTables = JSON.parse(await inputArchive.file('document.json').async('string')).sheets.data.length;
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    await installPrismCopyProbe(page, '__prismSharedWrite', fs.readFileSync(file).toString('base64'), `${fixture}.prism`);
    await page.evaluate(() => {
      window.Shared.tableImport.setPrismImportTrace(true);
      window.__prismBaselineTraces = [];
      const info = console.info.bind(console);
      console.info = (label, payload) => {
        if (label === '[Graphitix Prism import trace]') window.__prismBaselineTraces.push(payload);
        info(label, payload);
      };
    });
    await page.locator('#welcomeGraphFileInput').setInputFiles(file);
    await expect.poll(() => page.evaluate(() => window.Main.session.workspaceState.tabs.filter(tab => tab.prismBinding).length),
      { timeout: 60_000 }).toBe(expectedTables);
    const targetId = await page.evaluate(type => window.Main.session.workspaceState.tabs.find(tab => tab.type === type)?.id, component);
    expect(targetId).toBeTruthy();
    await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${targetId}"]`).click();
    const availability = await page.evaluate(id => ({ ...window.Main.prismDocuments.getSaveAvailability(id),
      traces: window.__prismBaselineTraces?.filter(event => event.tabId === id) }), targetId);
    expect(availability.available, JSON.stringify(availability)).toBe(true);
    await waitForComponentOwnerReady(page, component, { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });
    const workspace = page.locator(`#${component}Page:not([hidden])`);
    const title = workspace.locator('text[data-font-role="graphTitle"]').first();
    if(component === 'pie') {
      await expect(title).toHaveAttribute('data-font-hidden', 'true');
      const options = workspace.locator('.resizer-options-summary');
      await options.click();
      await workspace.locator('.resizer-graph-title-checkbox').check();
      await options.click();
    }
    await expect(title).toBeVisible();
    if (component !== 'box') {
    await title.dblclick();
    const editor = page.locator('textarea.inline-edit-input');
    await expect(editor).toBeVisible();
    await editor.fill(`Saved ${component} title`);
    const point = await title.evaluate(node => {
      const bounds = node.ownerSVGElement.getBoundingClientRect();
      return { x: bounds.left + 1, y: bounds.top + 1 };
    });
    await page.mouse.click(point.x, point.y);
    await expect(editor).toBeHidden();
    }
    await waitForComponentOwnerReady(page, component, { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });
    let symbolSeries;
    let numericTableEdit = null;
    const tableDialogs = [];
    if (component === 'pie') page.on('dialog', async dialog => { tableDialogs.push(dialog.message()); await dialog.dismiss(); });
    if (component === 'box') {
      await page.evaluate(id => {
        const hot = window.Components.box.__testHooks.getSession(id).managers.hot;
        hot.setDataAtCell([[1, 0, '3'], [1, 2, '55'], [1, 3, '65']], 'edit');
      }, targetId);
      await waitForComponentOwnerReady(page, component, { tabId: targetId, requireMountedRoot: true, requireIdle: true });
    }
    if (component === 'box' || component === 'line' || component === 'pie') {
      numericTableEdit = await commitNumericCellWithEnter(workspace);
      expect(pageErrors).toEqual([]);
      await waitForComponentOwnerReady(page, component, { tabId: targetId, requireMountedRoot: true, requireIdle: true });
      if (component === 'pie') expect(tableDialogs).toEqual([]);
    }
    if (component === 'box' && fixture === 'xy-individual-values-baseline') {
      const summary = workspace.locator('#boxPlot g[data-summary][data-trace="1"] [data-summary-line="1"]').first();
      await expect(summary).toHaveCount(1);
      const position = await summary.evaluate(node => {
        const bounds = node.getBoundingClientRect();
        return { x: bounds.left + bounds.width * 0.2, y: bounds.top };
      });
      await page.mouse.click(position.x, position.y);
      const toolbar = page.locator('.additional-line-controls-panel[data-open="1"]').last();
      await expect(toolbar).toBeVisible();
      await toolbar.locator('.shared-border-style-chip').click();
      const picker = page.getByRole('dialog', { name: 'Color picker' });
      const thickness = picker.locator('input[aria-label="Thickness"]');
      // The independent Prism-authored 3 pt median uses compact code 11.
      // Ordinary Graphitix widths are CSS pixels, not native point values.
      await thickness.fill('3.832');
      await thickness.press('Enter');
      const hex = picker.getByRole('textbox', { name: 'Enter a hex color' });
      await hex.fill('#ff0000');
      await hex.press('Enter');
      await page.keyboard.press('Escape');
      await expect(summary).toHaveAttribute('stroke', /#ff0000/i);
      await expect.poll(async () => Number(await summary.getAttribute('stroke-width'))).toBeCloseTo(3.832, 3);
      await expect.poll(() => page.evaluate(id => {
        return window.Components.box.__testHooks.getSession(id).state.styles.summaryStyles[1]?.thickness;
      }, targetId)).toBeCloseTo(3.832, 3);
      await page.keyboard.press('Escape');
    }
    if (component === 'line') {
      const marker = workspace.locator('#linePlot [data-line-point-interaction]').nth(7);
      await expect(marker).toBeVisible();
      symbolSeries = await marker.evaluate(node => node.__linePointData.seriesName);
      await marker.click();
      const toolbar = page.locator('.font-toolbar-host[data-font-toolbar-scope="line"]').last();
      await expect(toolbar).toBeVisible();
      await toolbar.locator('.shared-fill-style-chip').first().click();
      const picker = page.getByRole('dialog', { name: 'Color picker' });
      const hex = picker.getByRole('textbox', { name: 'Enter a hex color' });
      await hex.fill('#008000');
      await hex.press('Enter');
      await page.keyboard.press('Escape');
      await toolbar.locator('.shared-border-style-chip').first().click();
      const borderPicker = page.getByRole('dialog', { name: 'Color picker' });
      const borderWidth = borderPicker.locator('input[aria-label="Border thickness"]');
      await borderWidth.fill('2.874');
      await borderWidth.press('Enter');
      const borderHex = borderPicker.getByRole('textbox', { name: 'Enter a hex color' });
      await borderHex.fill('#ff00ff');
      await borderHex.press('Enter');
      await page.keyboard.press('Escape');
      await toolbar.locator('[data-symbol-transparency-control] input').evaluate(input => {
        input.value = '50'; input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await expect(marker).toHaveAttribute('fill', /#008000/i);
      await expect(marker).toHaveAttribute('fill-opacity', '0.5');
      await expect(marker).toHaveAttribute('stroke', /#ff00ff/i);
      await expect.poll(async () => Number(await marker.getAttribute('stroke-width'))).toBeGreaterThan(0);
      await page.keyboard.press('Escape');
    }
    await workspace.getByRole('tab', { name: 'General', exact: true }).click();
    await workspace.getByRole('button', { name: 'Save changes', exact: true }).click();
    const choice = page.getByRole('dialog', { name: 'Save changes', exact: true });
    await exportPrismCopy(page, '__prismSharedWrite');
    await expect.poll(() => page.evaluate(() => window.__prismSharedWrite.copies > 0 ? 'saved'
      : document.getElementById('prismSaveFormatPrompt-status')?.textContent || 'pending'), { timeout: 25_000 }).toBe('saved');
    await expect(choice).toBeHidden();
    expect(pageErrors).toEqual([]);
    const saved = await page.evaluate(async () => {
      const tab = window.Main.session.getActiveTab();
      const zip = await window.JSZip.loadAsync(window.__prismSharedWrite.bytes());
      const bytes = await zip.file(`graphs/${tab.prismBinding.graphId}/data.bin`).async('uint8array');
      const info = await window.Shared.prismBinary.inspect(bytes, data => window.pako.inflate(data));
      return { title: info.labels.title, dirty: tab.userModified,
        series: info.seriesStyles, binding: tab.prismBinding,
        disk: btoa(Array.from(window.__prismSharedWrite.bytes(), value => String.fromCharCode(value)).join('')) };
    });
    expect(saved).toMatchObject({ title: component === 'box' ? 'XY: Entering replicate data' : `Saved ${component} title`, dirty: true });
    if (component === 'pie') {
      const rows = await page.evaluate(async () => {
        const imported = await window.Shared.tableImport.openFile({ files: [new File([window.__prismSharedWrite.bytes()], 'saved.prism')], dataset: {} }, {
          suppressPrismBatch: true, renameTab: false, onRows: values => ({ rows: values })
        });
        return imported.rows;
      });
      expect(rows.flat().map(String)).toContain(numericTableEdit.value);
    }
    if (component === 'box') {
      if (fixture === 'xy-individual-values-baseline') {
        expect(saved.series.find(series => series.dataSetIndex === 1))
          .toMatchObject({ lineColor: { hex: '#ff0000' }, plotLineThicknessCode: 11,
            plotLineThickness: { points: 3, mode: 'explicit' } });
        expect(saved.series.find(series => series.dataSetIndex === 0))
          .toMatchObject({ lineColor: { hex: '#000000' }, plotLineThicknessCode: 9,
            plotLineThickness: { points: 1, mode: 'explicit' } });
      }
      const data = await page.evaluate(async () => {
        const bytes = window.__prismSharedWrite.bytes();
        const imported = await window.Shared.tableImport.openFile({ files: [new File([bytes], 'saved.prism')], dataset: {} }, {
          suppressPrismBatch: true, renameTab: false,
          onRows: rows => ({ rows })
        });
        return { component: imported.prismMeta.component, graphType: imported.prismMeta.graphType, tableId: imported.prismTableId,
          raw: imported.rows.slice(0, 7).map(row => row.slice(0, 7)),
          derived: window.Shared.tableImport.projectPrismCategoricalAnalysis({ data: imported.rows }, imported.prismMeta.prismGraphPresentation).data[1] };
      });
      expect(data.component).toBe('box');
      expect(data.graphType).toBe(fixture.includes('boxplot') ? 'box' : 'strip');
      expect(data.raw[1]).toEqual(['3', '45', '55', '65', '34', '31', '29']);
      expect(data.raw.flat().map(String)).toContain(numericTableEdit.value);
      expect(data.derived[0]).toBe(55);
      const directory = path.resolve(__dirname, '../../artifacts/prism-exchange-audit', `live-${fixture}`);
      fs.mkdirSync(directory, { recursive: true });
      const candidateFile = path.join(directory, 'live-controls.prism');
      fs.writeFileSync(candidateFile, Buffer.from(saved.disk, 'base64'));
      fs.writeFileSync(path.join(directory, 'manifest.json'), JSON.stringify([{
        component: 'box', file: candidateFile, sourceFile: file, graphId: saved.binding.graphId,
        expectedImportedData: { tableId: data.tableId, rows: data.raw },
        styleOptions: { component: 'box', graphType: data.graphType, seriesIndices: [0, 1] },
        requestedEdits: [{ path: '/payload/config/title', value: saved.title },
          ...(fixture === 'xy-individual-values-baseline' ? [
            { path: '/payload/config/summaryStyles/1/color', value: '#ff0000' },
            { path: '/payload/config/summaryStyles/1/thickness', value: 3.832 }
          ] : [])],
        visibleColorChecks: fixture === 'xy-individual-values-baseline'
          ? [{ label: 'red median line', rgb: [255, 0, 0], minPixels: 5 }] : undefined
      }], null, 2));
      await workspace.locator('#boxPlot svg').screenshot({ path: path.join(directory, 'graphitix.png') });
    }
    if (component === 'line') {
      const savedRows = await page.evaluate(async () => {
        const bytes = window.__prismSharedWrite.bytes();
        const imported = await window.Shared.tableImport.openFile({ files: [new File([bytes], 'saved-line.prism')], dataset: {} }, {
          suppressPrismBatch: true, renameTab: false, onRows: rows => ({ rows })
        });
        return { rows: imported.rows, tableId: imported.prismTableId };
      });
      expect(savedRows.rows.flat().map(String)).toContain(numericTableEdit.value);
      const symbol = saved.series.find(series => series.dataSetIndex === 0);
      expect(symbol.symbolColor.hex).toBe('#008000');
      expect(symbol.symbolColor.opacity).toBeCloseTo(0.5, 2);
      expect(symbol.symbolBorderColor.hex).toBe('#ff00ff');
      expect(symbol.symbolBorderColor.opacity).toBeCloseTo(0.5, 2);
      expect(symbol.symbolBorderThickness.points).toBe(3);
      expect(symbol.symbolOutlined).toBe(true);
      // Feed this actual UI-produced save to the same native Prism runner.
      const directory = path.resolve(__dirname, '../../artifacts/prism-exchange-audit/live-line');
      fs.mkdirSync(directory, { recursive: true });
      const candidateFile = path.join(directory, 'line-live-controls.prism');
      fs.writeFileSync(candidateFile, Buffer.from(saved.disk, 'base64'));
      const escape = value => value.replace(/~/g, '~0').replace(/\//g, '~1');
      const manifest = [{ component, file: candidateFile, sourceFile: file, graphId: saved.binding.graphId,
        expectedImportedData: { tableId: savedRows.tableId, rows: savedRows.rows },
        styleOptions: { component, seriesLabels: [{ label: symbolSeries, index: 0 }] },
        requestedEdits: [{ path: '/payload/config/title', value: saved.title },
          { path: `/payload/config/seriesStyles/${escape(symbolSeries)}/markerFill`, value: '#008000' },
          { path: `/payload/config/seriesStyles/${escape(symbolSeries)}/markerAlpha`, value: 0.5 },
          { path: `/payload/config/seriesStyles/${escape(symbolSeries)}/markerStroke`, value: '#ff00ff' },
          { path: `/payload/config/seriesStyles/${escape(symbolSeries)}/markerStrokeWidth`, value: 2.874 }],
        visibleColorChecks: [{ label: 'translucent magenta marker outline', rgb: [255, 127, 255], minPixels: 20 },
          { label: 'translucent green marker fill', rgb: [127, 191, 127], minPixels: 20 }] }];
      fs.writeFileSync(path.join(directory, 'manifest.json'), JSON.stringify(manifest, null, 2));
      await workspace.locator('#linePlot').screenshot({ path: path.join(directory, 'line-graphitix.png') });
    }
  });
}

test('Prism sources survive toolbar Save, reopen, tab export, append and recovery', async ({ page }) => {
  test.setTimeout(150_000);
  const fixturePath = path.join(__dirname, '../../__tests__/fixtures/prism-binary/v10/controlled/testfile-multigraph.prism');
  let expectedHash = createHash('sha256').update(fs.readFileSync(fixturePath)).digest('hex');
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  page.on('dialog', dialog => dialog.accept());
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixturePath);
  await expect.poll(() => page.evaluate(() => {
    const state = window.Main.session.workspaceState;
    return state.tabs.filter(tab => !tab.isWelcome && tab.prismBinding).length;
  }), { timeout: 80_000 }).toBe(6);
  await page.waitForFunction(() => window.Components.box.isIdleForSnapshot());
  const baseline = await page.evaluate(() => {
    const state = window.Main.session.workspaceState;
    window.__prismSourceSave = { writes: 0, pickerActive: false };
    window.showSaveFilePicker = async () => {
      window.__prismSourceSave.pickerActive = navigator.userActivation.isActive;
      return {
        name: 'prism-linked.graph',
        createWritable: async () => ({
          write: async blob => { window.__prismSourceSave.archive = blob; window.__prismSourceSave.writes++; },
          close: async () => {}
        })
      };
    };
    return {
      sources: state.sourceDocuments.length,
      hash: state.sourceDocuments[0].baselineHash,
      graphIds: state.tabs.filter(tab => !tab.isWelcome).map(tab => tab.prismBinding.graphId)
    };
  });
  expect(baseline.sources).toBe(1);
  expect(baseline.hash).toBe(expectedHash);
  expect(new Set(baseline.graphIds).size).toBe(6);
  const unchanged = await page.evaluate(async () => {
    const { session, sessionActions, tabs } = window.Main;
    const sourceId = session.workspaceState.sourceDocuments[0].sourceId;
    const checkpoint = await sessionActions.createDocumentCheckpoint(tabs.getSessionActionsContext(), {
      sourceId, reason: 'prism-original-save', snapshotKind: 'document-snapshot',
      captureRenderCacheBeforeSnapshot: false, includeRenderCacheInSnapshot: false
    });
    return Promise.all(checkpoint.snapshot.tabs.map(async tab => {
      const proof = await window.Shared.prismDocument.compareSavebackProof(
        tab.prismBinding.savebackProof, tab.payload, tab.layout,
        { title: tab.title, type: tab.type, uiState: tab.uiState }
      );
      return { title: tab.title, valid: proof.valid, changedPaths: proof.changedPaths };
    }));
  });
  expect(unchanged.filter(item => !item.valid)).toEqual([]);

  await installPrismCopyProbe(page, '__prismMultiSave', fs.readFileSync(fixturePath).toString('base64'), 'testfile-multigraph.prism');
  const targetGraphId = await page.evaluate(() => window.Main.session.getActiveTab().prismBinding.graphId);
  const axisPosition = await page.locator('#boxPage line[data-box-primary-axis="y"]').first().evaluate(line => {
    const rect = line.getBoundingClientRect();
    return { x: rect.x, y: rect.y + rect.height / 2 };
  });
  await page.mouse.click(axisPosition.x, axisPosition.y);
  await page.locator('.axis-controls-panel__field--style .shared-border-style-chip').click();
  const thickness = page.getByRole('spinbutton', { name: 'Thickness', exact: true });
  await thickness.fill(String(3.832));
  await thickness.press('Tab');
  await page.waitForFunction(() => window.Components.box.isIdleForSnapshot());
  const boxPage = page.locator('#boxPage:not([hidden])');
  await boxPage.getByRole('tab', { name: 'General', exact: true }).click();
  await boxPage.locator('#saveBox').click();
  const choice = page.getByRole('dialog', { name: 'Save changes', exact: true });
  await expect(choice.getByRole('button', { name: 'Export Prism copy', exact: true })).toBeEnabled();
  await exportPrismCopy(page, '__prismMultiSave');
  await expect.poll(() => page.evaluate(() => {
    const dialog = document.getElementById('prismSaveFormatPrompt');
    return window.__prismMultiSave.copies > 0
      || (!dialog.hidden && !dialog.__prismSaveFormatControls.exportCopy.disabled);
  }), { timeout: 30_000 }).toBe(true);
  const multiSave = await page.evaluate(async graphId => {
    const targetPath = `graphs/${graphId}/data.bin`;
    const before = await window.JSZip.loadAsync(window.__prismMultiSave.original);
    const after = await window.JSZip.loadAsync(window.__prismMultiSave.bytes());
    const names = Object.keys(before.files).filter(name => !before.files[name].dir);
    const preserved = await Promise.all(names.filter(name => name !== targetPath).map(async name => {
      if (!after.file(name)) return false;
      const original = await before.file(name).async('uint8array');
      const saved = await after.file(name).async('uint8array');
      return original.length === saved.length && original.every((value, index) => value === saved[index]);
    }));
    const binary = await after.file(targetPath).async('uint8array');
    return {
      writes: window.__prismMultiSave.copies,
      status: document.getElementById('prismSaveFormatPrompt-status')?.textContent,
      preserved: preserved.every(Boolean),
      points: window.Shared.prismBinary.extractAxisThickness(window.Shared.prismBinary.parseOuter(binary)).points,
      hash: await window.Shared.prismDocument.sha256(window.__prismMultiSave.bytes())
    };
  }, targetGraphId);
  expect(multiSave.writes, multiSave.status).toBe(1);
  expect(multiSave.preserved).toBe(true);
  expect(multiSave.points).toBe(3);
  expect(multiSave.hash).not.toBe(expectedHash);

  await boxPage.getByRole('tab', { name: 'General', exact: true }).click();
  await boxPage.locator('#saveBox').click();
  await expect(choice).toBeVisible();
  await expect(choice.getByRole('button', { name: 'Export Prism copy', exact: true })).toBeEnabled();
  await choice.getByRole('button', { name: 'Save Graphitix file (.graph)', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__prismSourceSave.writes)).toBe(1);
  await expect.poll(() => page.evaluate(() => window.Main.session.workspaceState.sessionDirty)).toBe(false);

  const result = await page.evaluate(async () => {
    const { session, sessionActions: actions, tabs } = window.Main;
    const context = tabs.getSessionActionsContext();
    const sourceHash = async archive => {
      const parsed = await window.Shared.graphArchive.parseFile(archive, { fileName: 'linked.graph' });
      return {
        parsed,
        hashes: await Promise.all(parsed.sourceAssets.map(asset => window.Shared.prismDocument.sha256(asset.bytes)))
      };
    };
    const saved = await sourceHash(window.__prismSourceSave.archive);
    await actions.loadWorkspaceFile(context, window.__prismSourceSave.archive, { fileName: 'linked.graph' });
    const restored = session.workspaceState.tabs.filter(tab => !tab.isWelcome);
    const restoredGraphIds = restored.map(tab => tab.prismBinding.graphId);
    const tabArchive = await actions.buildWorkspaceArchiveBlob(context, {
      scope: 'tab', targetTabId: restored[0].id, useWorker: false
    });
    const exported = await sourceHash(tabArchive);
    await actions.loadWorkspaceFile(context, tabArchive, { fileName: 'one-tab.graph', loadMode: 'append' });
    const appended = session.workspaceState.tabs.filter(tab => !tab.isWelcome);
    const newTab = appended[appended.length - 1];
    const appendState = {
      count: appended.length,
      sourceCount: session.workspaceState.sourceDocuments.length,
      originalSourceId: appended[0].prismBinding.sourceId,
      appendedSourceId: newTab.prismBinding.sourceId,
      appendedGraphId: newTab.prismBinding.graphId
    };
    session.markSessionDirty('prism-source-retention-check', { origin: 'user' });
    return {
      pickerActive: window.__prismSourceSave.pickerActive,
      savedHashes: saved.hashes,
      savedBindings: saved.parsed.session.tabs.map(tab => tab.prismBinding.graphId),
      restoredGraphIds,
      exportedTabs: exported.parsed.session.tabs.length,
      exportedHashes: exported.hashes,
      appendState
    };
  });
  expect(result.pickerActive).toBe(true);
  expect(result.savedHashes).toEqual([expectedHash]);
  expect(result.savedBindings).toEqual(baseline.graphIds);
  expect(result.restoredGraphIds).toEqual(baseline.graphIds);
  expect(result.exportedTabs).toBe(1);
  expect(result.exportedHashes).toEqual([expectedHash]);
  expect(result.appendState).toMatchObject({ count: 7, sourceCount: 2, appendedGraphId: baseline.graphIds[0] });
  expect(result.appendState.appendedSourceId).not.toBe(result.appendState.originalSourceId);
  // File restore clears the old recovery record asynchronously. Wait for that
  // documented storage transition before requesting the next dirty checkpoint.
  await expect.poll(async () => page.evaluate(async () => {
    const checkpoint = await window.Main.documentState.writeRecoverySnapshot('prism-source-retention-check');
    if (checkpoint.status === 'error') throw checkpoint.error;
    return checkpoint.status === 'saved' || (checkpoint.status === 'skipped' && checkpoint.reason === 'current');
  }), { timeout: 30_000 }).toBe(true);
  const recovery = await page.evaluate(async () => {
    const record = await new Promise((resolve, reject) => {
      const open = indexedDB.open('graphitix-document-state');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const request = db.transaction('snapshots', 'readonly').objectStore('snapshots').get(window.Main.documentState.getRecoveryStorageKeys().snapshot);
        request.onsuccess = () => { db.close(); resolve(request.result); };
        request.onerror = () => { db.close(); reject(request.error); };
      };
    });
    const parsed = await window.Shared.graphArchive.parseFile(record.blob, { fileName: 'recovery.graph' });
    return {
      tabs: parsed.session.tabs.length,
      hashes: await Promise.all(parsed.sourceAssets.map(asset => window.Shared.prismDocument.sha256(asset.bytes)))
    };
  });
  expect(recovery.tabs).toBe(7);
  expect(recovery.hashes).toEqual([expectedHash, expectedHash]);
});

test('updates the original Prism file after changing Box axis thickness', async ({ page }) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(12_000);
  const fixturePath = path.join(__dirname, '../../__tests__/fixtures/prism-binary/v10/matched-pzfx/individual-baseline-boxplot.prism');
  const bytes = fs.readFileSync(fixturePath).toString('base64');
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  page.on('dialog', dialog => dialog.accept());
  await installPrismCopyProbe(page, '__prismUpdate', bytes, 'individual-baseline-boxplot.prism');
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixturePath);
  await expect.poll(() => page.evaluate(() => {
    const tab = window.Main.session.getActiveTab();
    return tab?.prismBinding && window.Main.prismDocuments.getSaveAvailability(tab.id).available;
  }), { timeout: 60_000 }).toBe(true);
  await page.waitForFunction(() => window.Components.box.isIdleForSnapshot());
  await page.evaluate(async () => {
    const tabId = window.Main.session.getActiveTab().id;
    window.Components.box.draw({ tabId, force: true, renderImpact: 'structural', reason: 'prism-save-redraw-check' });
    const ready = await window.Components.box.awaitReadyForSnapshot({ tabId, timeoutMs: 30_000 });
    if (!ready.ok) throw new Error('Box redraw did not settle.');
  });
  const axisPosition = await page.locator('#boxPage line[data-box-primary-axis="y"]').first().evaluate(line => {
    const rect = line.getBoundingClientRect();
    return { x: rect.x, y: rect.y + rect.height / 2 };
  });
  await page.mouse.click(axisPosition.x, axisPosition.y);
  await page.locator('.axis-controls-panel__field--style .shared-border-style-chip').click();
  const width = page.getByRole('spinbutton', { name: 'Thickness', exact: true });
  const choice = page.getByRole('dialog', { name: 'Save changes', exact: true });
  await width.fill('1');
  await expect(width).toHaveAttribute('aria-invalid', 'true');
  await expect(width).toHaveAttribute('title', /1\.1986 px/);
  await width.press('Tab');
  await expect.poll(() => page.evaluate(() => window.Components.box.getPayload()?.config?.axis?.strokeWidth))
    .toBeCloseTo(1.9168, 4);
  await expect(width).toHaveValue('1.9168');

  await width.fill('1.438');
  await width.press('Tab');
  await expect.poll(() => page.evaluate(() => window.Components.box.getPayload()?.config?.axis?.strokeWidth))
    .toBeCloseTo(1.438, 4);
  await page.locator('#boxPage text[data-font-role="yTick"]').first().click();
  await page.locator('.font-controls-panel[data-open="1"]')
    .getByRole('button', { name: 'Toggle bold' }).click();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.Components.box.isIdleForSnapshot());
  await page.locator('#boxPage').getByRole('tab', { name: 'General', exact: true }).click();
  await page.locator('#saveBox').click();
  await expect(choice.getByRole('button', { name: 'Export Prism copy', exact: true })).toBeEnabled();
  await exportPrismCopy(page, '__prismUpdate');
  await expect.poll(() => page.evaluate(() => {
    const dialog = document.getElementById('prismSaveFormatPrompt');
    return window.__prismUpdate.copies > 0
      || (!dialog.hidden && Boolean(document.getElementById('prismSaveFormatPrompt-status')?.textContent));
  }), { timeout: 30_000 }).toBe(true);
  const saveResult = await page.evaluate(() => ({
    writes: window.__prismUpdate.copies,
    status: document.getElementById('prismSaveFormatPrompt-status')?.textContent
  }));
  expect(saveResult.writes, JSON.stringify(saveResult)).toBe(1);
  await expect(choice).toBeHidden();
  const saved = await page.evaluate(async () => {
    const zip = await window.JSZip.loadAsync(window.__prismUpdate.bytes());
    const original = await window.JSZip.loadAsync(window.__prismUpdate.original);
    const document = JSON.parse(await zip.file('document.json').async('string'));
    const graphPath = `graphs/${document.sheets.graphs[0]}/data.bin`;
    const bytes = await zip.file(graphPath).async('uint8array');
    const binary = window.Shared.prismBinary;
    const names = Object.keys(original.files).filter(name => !original.files[name].dir);
    const savedNames = Object.keys(zip.files).filter(name => !zip.files[name].dir);
    const otherMembersPreserved = names.length === savedNames.length && (await Promise.all(
      names.filter(name => name !== graphPath).map(async name => {
        if (!zip.file(name)) return false;
        const before = await original.file(name).async('uint8array');
        const after = await zip.file(name).async('uint8array');
        return before.length === after.length && before.every((value, index) => value === after[index]);
      })
    )).every(Boolean);
    return {
      points: binary.extractAxisThickness(binary.parseOuter(bytes)).points,
      tickWeight: window.Shared.prismCodec.readAxisNumericBaseline(bytes, '/payload/config/fontStyles/yTick/fontWeight').value,
      pickerActive: window.__prismUpdate.opens,
      dirty: window.Main.session.getActiveTab().userModified,
      manualAxes: window.Shared.prismCodec.locateAxisThickness(bytes).modeRecords.every(record => (record.flags & 2) === 0),
      otherMembersPreserved
    };
  });
  expect(saved.points).toBeCloseTo(0.5, 5);
  expect(saved).toMatchObject({ pickerActive: 0, dirty: true, manualAxes: true, otherMembersPreserved: true, tickWeight: '400' });

  await page.mouse.click(axisPosition.x, axisPosition.y);
  await page.locator('.axis-controls-panel__field--style .shared-border-style-chip').click();
  await page.getByRole('spinbutton', { name: 'Thickness', exact: true }).fill(String(2.8744));
  await page.getByRole('spinbutton', { name: 'Thickness', exact: true }).press('Tab');
  await expect.poll(() => page.evaluate(() => window.Components.box.getPayload()?.config?.axis?.strokeWidth))
    .toBeCloseTo(2.8744, 3);
  await page.waitForFunction(() => window.Components.box.isIdleForSnapshot());
  await page.locator('#boxPage').getByRole('tab', { name: 'General', exact: true }).click();
  await page.locator('#saveBox').click();
  await exportPrismCopy(page, '__prismUpdate');
  await expect.poll(() => page.evaluate(() => {
    const dialog = document.getElementById('prismSaveFormatPrompt');
    return window.__prismUpdate.copies > 1
      || (!dialog.hidden && !dialog.__prismSaveFormatControls.exportCopy.disabled);
  }), { timeout: 30_000 }).toBe(true);
  // A disk write precedes baseline promotion and clean-coverage publication.
  await expect(choice).toBeHidden();
  const secondSave = await page.evaluate(async () => {
    const zip = await window.JSZip.loadAsync(window.__prismUpdate.bytes());
    const prismDocument = JSON.parse(await zip.file('document.json').async('string'));
    const bytes = await zip.file(`graphs/${prismDocument.sheets.graphs[0]}/data.bin`).async('uint8array');
    const binary = window.Shared.prismBinary;
    return {
      writes: window.__prismUpdate.copies,
      points: binary.extractAxisThickness(binary.parseOuter(bytes)).points,
      dirty: window.Main.session.getActiveTab().userModified,
      status: document.getElementById('prismSaveFormatPrompt-status')?.textContent
    };
  });
  expect(secondSave.writes, secondSave.status).toBe(2);
  expect(secondSave.points).toBe(2);
  expect(secondSave.dirty).toBe(true);

  const addedValueCell = page.locator('#hot .ag-center-cols-container .ag-row[row-index="5"] .ag-cell[col-id="c2"]').first();
  await addedValueCell.dblclick();
  const addedValueEditor = page.locator('#hot input.ag-text-field-input').first();
  await addedValueEditor.fill('1');
  await addedValueEditor.press('Enter');
  await expect(addedValueCell).toContainText('1');
  await expect.poll(() => page.evaluate(() => window.Main.session.getActiveTab()?.payload?.data?.[6]?.[2]))
    .toBe('1');
  await page.waitForFunction(() => window.Components.box.isIdleForSnapshot());
  await page.locator('#boxPage').getByRole('tab', { name: 'General', exact: true }).click();
  await page.locator('#saveBox').click();
  await exportPrismCopy(page, '__prismUpdate');
  await expect.poll(() => page.evaluate(() => window.__prismUpdate.copies), { timeout: 30_000 }).toBe(3);
  await expect(choice).toBeHidden();
  const savedData = await page.evaluate(async () => {
    const zip = await window.JSZip.loadAsync(window.__prismUpdate.bytes(), { checkCRC32: true });
    const document = JSON.parse(await zip.file('document.json').async('string'));
    const tableSheetId = document.sheets.data[0];
    const tableSheet = JSON.parse(await zip.file(`data/sheets/${tableSheetId}/sheet.json`).async('string'));
    const tableId = tableSheet.table.uid;
    const csv = await zip.file(`data/tables/${tableId}/data.csv`).async('string');
    const content = JSON.parse(await zip.file(`data/tables/${tableId}/content.json`).async('string'));
    const sourceBinding = window.Main.session.getActiveTab().prismBinding;
    const treated = JSON.parse(await zip.file(`data/sets/${sourceBinding.datasetIds[2]}.json`).async('string'));
    return {
      writes: window.__prismUpdate.copies,
      rows: content.numberOfRows,
      finalCsvRow: csv.trimEnd().split(/\r?\n/).at(-1),
      treatedBounds: treated.replicates[0],
      dirty: window.Main.session.getActiveTab().userModified,
      status: window.document.getElementById('prismSaveFormatPrompt-status')?.textContent
    };
  });
  expect(savedData.writes, savedData.status).toBe(3);
  expect(savedData).toMatchObject({
    rows: 6,
    finalCsvRow: ',,1',
    treatedBounds: { firstRow: 0, lastRow: 5 },
    dirty: true
  });
});

test('Prism Box axis lengths save after width, height and corner resizing', async ({ page }) => {
  test.setTimeout(60_000);
  page.setDefaultTimeout(12_000);
  const fixturePath = path.join(__dirname, '../../__tests__/fixtures/prism-binary/v10/controlled/individual-baseline-boxplot-Treated-red-filled.prism');
  const sourceBytes = fs.readFileSync(fixturePath).toString('base64');
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await installPrismCopyProbe(page, '__prismAxisLengthSave', sourceBytes, 'individual-baseline-boxplot-Treated-red-filled.prism');
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixturePath);
  await expect(page.locator('#boxPage [data-document-title="1"]')).toContainText('Imported: individual-baseline-boxplot-Treated-red-filled.prism');
  await expect.poll(() => page.evaluate(() => {
    const tab = window.Main.session.getActiveTab();
    return Boolean(tab?.prismBinding && window.Main.prismDocuments.getSaveAvailability(tab.id).available);
  }), { timeout: 60_000 }).toBe(true);
  await page.waitForFunction(() => window.Components.box.isIdleForSnapshot());
  const beforeRedraw = await page.evaluate(async () => {
    const tab = window.Main.session.getActiveTab();
    const compare = async (layout, subject = tab) => {
      const result = await window.Shared.prismDocument.compareSavebackProof(tab.prismBinding.savebackProof, tab.payload, layout, {
        title: subject.title, type: subject.type, uiState: subject.uiState
      });
      return { valid: result.valid, changedPaths: result.changedPaths };
    };
    const checkpoint = await window.Main.sessionActions.createDocumentCheckpoint(
      window.Main.tabs.getSessionActionsContext(),
      { sourceId: tab.prismBinding.sourceId, reason: 'prism-layout-proof-diagnostic', snapshotKind: 'document-snapshot', captureRenderCacheBeforeSnapshot: false, includeRenderCacheInSnapshot: false }
    );
    const snapshotTab = checkpoint.snapshot.tabs.find(item => item.prismBinding?.graphId === tab.prismBinding.graphId);
    return {
      live: await compare(tab.layoutState),
      snapshotLayout: await compare(snapshotTab.layout, snapshotTab)
    };
  });
  expect(beforeRedraw.live).toMatchObject({ valid: true, changedPaths: [] });
  expect(beforeRedraw.snapshotLayout).toMatchObject({ valid: true, changedPaths: [] });
  await page.evaluate(async () => {
    const tabId = window.Main.session.getActiveTab().id;
    window.Components.box.draw({ tabId, force: true, renderImpact: 'structural', reason: 'prism-style-baseline-check' });
    const ready = await window.Components.box.awaitReadyForSnapshot({ tabId, timeoutMs: 30_000 });
    if (!ready.ok) throw new Error('Box redraw did not settle.');
  });
  const afterRedraw = await page.evaluate(async () => {
    const tab = window.Main.session.getActiveTab();
    return window.Shared.prismDocument.compareSavebackProof(tab.prismBinding.savebackProof, tab.payload, tab.layoutState, {
      title: tab.title, type: tab.type, uiState: tab.uiState
    });
  });
  expect(afterRedraw).toMatchObject({ valid: true });
  await page.locator('#boxPage [data-axis-control="1"][data-axis-key="x"]').first().dispatchEvent('click');
  const axisLength = page.locator('.axis-controls-panel__input--length');
  await expect(axisLength).toBeVisible();
  const targetLength = Number(await axisLength.inputValue()) + 17;
  await axisLength.fill(String(targetLength));
  await axisLength.press('Enter');
  await expect.poll(async () => Number(await axisLength.inputValue()), { timeout: 20_000 })
    .toBeCloseTo(targetLength, 0);
  await page.waitForFunction(() => window.Components.box.isIdleForSnapshot());
  await page.locator('#hot .ag-center-cols-container .ag-row[row-index="9"] .ag-cell[col-id="c2"]').click();
  const afterTableSelection = await page.evaluate(async () => {
    const tab = window.Main.session.getActiveTab();
    return window.Shared.prismDocument.compareSavebackProof(
      tab.prismBinding.savebackProof, tab.payload, tab.layoutState,
      { title: tab.title, type: tab.type, uiState: tab.uiState }
    );
  });
  expect(afterTableSelection, JSON.stringify(afterTableSelection.unrelatedPaths)).toMatchObject({ valid: true });
  const afterAxisLength = await page.evaluate(async () => {
    const tab = window.Main.session.getActiveTab();
    const checkpoint = await window.Main.sessionActions.createDocumentCheckpoint(
      window.Main.tabs.getSessionActionsContext(),
      { sourceId: tab.prismBinding.sourceId, reason: 'prism-axis-length-proof-diagnostic', snapshotKind: 'document-snapshot', captureRenderCacheBeforeSnapshot: false, includeRenderCacheInSnapshot: false }
    );
    const snapshotTab = checkpoint.snapshot.tabs.find(item => item.prismBinding?.graphId === tab.prismBinding.graphId);
    return window.Shared.prismDocument.compareSavebackProof(tab.prismBinding.savebackProof, snapshotTab.payload, snapshotTab.layout, {
      title: snapshotTab.title, type: snapshotTab.type, uiState: snapshotTab.uiState
    });
  });
  expect(afterAxisLength).toMatchObject({
    valid: true,
    changedPaths: ['/layout/svgBox/dataset/cartesianAxisLengthX'],
    numericPaths: ['/layout/svgBox/dataset/cartesianAxisLengthX']
  });
  await page.locator('#boxPage').getByRole('tab', { name: 'General', exact: true }).click();
  await page.locator('#saveBox').click();
  const saveDialog = page.getByRole('dialog', { name: 'Save changes', exact: true });
  const saveOriginal = saveDialog.getByRole('button', { name: 'Export Prism copy', exact: true });
  await expect(saveOriginal).toBeEnabled();
  await exportPrismCopy(page, '__prismAxisLengthSave');
  await expect.poll(() => page.evaluate(() => window.__prismAxisLengthSave.copies), { timeout: 20_000 }).toBe(1);
  await expect.poll(() => page.evaluate(() => window.Main.session.getActiveTab().userModified)).toBe(true);
  const readSavedState = () => page.evaluate(async () => {
    const zip = await window.JSZip.loadAsync(window.__prismAxisLengthSave.bytes());
    const document = JSON.parse(await zip.file('document.json').async('string'));
    const graphBytes = await zip.file(`graphs/${document.sheets.graphs[0]}/data.bin`).async('uint8array');
    return {
      geometry: window.Shared.prismBinary.extractAxisGeometry(window.Shared.prismBinary.parseOuter(graphBytes)),
      pickerActive: window.__prismAxisLengthSave.opens
    };
  });
  const savedAxisLength = await readSavedState();
  expect(savedAxisLength.geometry.x.cssPixelsAt96Dpi).toBeCloseTo(targetLength, 0);
  expect(savedAxisLength.pickerActive).toBe(0);

  const svgBox = page.locator('#boxGraphPanel .svgbox');
  const resize = async (direction, deltaX, deltaY) => {
    const resizeHandle = svgBox.locator(`.resizer-${direction}`).first();
    await resizeHandle.scrollIntoViewIfNeeded();
    const handle = await resizeHandle.boundingBox();
    expect(handle).toBeTruthy();
    const x = handle.x + handle.width / 2;
    const y = handle.y + handle.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + deltaX, y + deltaY, { steps: 8 });
    await page.mouse.up();
    await page.waitForFunction(() => window.Components.box.isIdleForSnapshot());
  };
  let previous = savedAxisLength.geometry;
  for (const [dimension, handle, deltaX, deltaY, writes] of [
    ['width', 'vertical', 64, 0, 2],
    ['height', 'horizontal', 0, 48, 3],
    ['both axes', 'corner', 40, 40, 4]
  ]) {
    await test.step(`resize and save ${dimension}`, async () => {
      const previousHash = await page.evaluate(() => window.Main.session.getActiveTab().prismBinding.savebackProof.prismGraphBinaryHash);
      await resize(handle, deltaX, deltaY);
      const lengths = await svgBox.evaluate(box => ({
        x: Number(box.dataset.cartesianAxisLengthX), y: Number(box.dataset.cartesianAxisLengthY)
      }));
      if (deltaX) expect(Math.abs(lengths.x - previous.x.cssPixelsAt96Dpi)).toBeGreaterThan(20);
      else expect(lengths.x).toBeCloseTo(previous.x.cssPixelsAt96Dpi, 0);
      if (deltaY) expect(Math.abs(lengths.y - previous.y.cssPixelsAt96Dpi)).toBeGreaterThan(20);
      else expect(lengths.y).toBeCloseTo(previous.y.cssPixelsAt96Dpi, 0);
      await page.locator('#saveBox').click();
      await expect(saveOriginal).toBeEnabled();
      await exportPrismCopy(page, '__prismAxisLengthSave');
      await expect.poll(() => page.evaluate(() => window.__prismAxisLengthSave.copies), { timeout: 10_000 }).toBe(writes);
      const { geometry } = await readSavedState();
      expect(geometry.x.cssPixelsAt96Dpi).toBeCloseTo(lengths.x, 0);
      expect(geometry.y.cssPixelsAt96Dpi).toBeCloseTo(lengths.y, 0);
      previous = geometry;
      await expect.poll(() => page.evaluate(() => window.Main.session.getActiveTab().prismBinding.savebackProof.prismGraphBinaryHash))
        .toBe(previousHash);
      await expect(saveDialog).toBeHidden();
      await expect(page.locator('#boxPage [data-document-title="1"]')).toContainText('Imported: individual-baseline-boxplot-Treated-red-filled.prism');
    });
  }
});

test('Prism Box title text and typography save to their matching Prism records', async ({ page }) => {
  test.setTimeout(90_000);
  page.setDefaultTimeout(12_000);
  const fixturePath = path.join(__dirname, '../../__tests__/fixtures/prism-binary/v10/controlled/individual-baseline-boxplot-Treated-red-filled.prism');
  const bytes = fs.readFileSync(fixturePath).toString('base64');
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await installPrismCopyProbe(page, '__prismTitleSave', bytes, 'individual-baseline-boxplot-Treated-red-filled.prism');
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixturePath);
  await expect.poll(() => page.evaluate(() => {
    const tab = window.Main.session.getActiveTab();
    return Boolean(tab?.prismBinding && window.Main.prismDocuments.getSaveAvailability(tab.id).available);
  }), { timeout: 60_000 }).toBe(true);
  await page.waitForFunction(() => window.Components.box.isIdleForSnapshot());
  const editText = async (node, value) => {
    await node.dblclick();
    const editor = page.locator('textarea.inline-edit-input');
    await expect(editor).toBeVisible();
    await editor.fill(value);
    const clickPoint = await node.evaluate(target => {
      const rect = target.ownerSVGElement.getBoundingClientRect();
      return { x: rect.left + 1, y: rect.top + 1 };
    });
    await page.mouse.click(clickPoint.x, clickPoint.y);
    await expect(editor).toBeHidden();
  };
  const graphTitle = page.locator('#boxPage text[data-font-role="graphTitle"][data-font-key="graphTitle"]');
  await expect(graphTitle).toBeVisible();
  await editText(graphTitle, 'Edited graph title');
  const xTitle = page.locator('#boxPage text[data-box-axis-title="x"]');
  const yTitle = page.locator('#boxPage text[data-box-axis-title="y"]');
  await expect(xTitle).toBeHidden();
  const options = page.locator('#boxPage .resizer-options-summary');
  await options.click();
  await page.locator('#boxPage .resizer-axes-title-checkbox').check();
  await options.click();
  await editText(xTitle, 'Edited X title');
  await editText(yTitle, 'Edited Y title');
  await graphTitle.click();
  const fontPanel = page.locator('.font-controls-panel[data-open="1"]');
  const family = fontPanel.getByRole('combobox', { name: 'Font family' });
  await family.fill('Georgia');
  await family.dispatchEvent('change');
  await fontPanel.getByRole('button', { name: 'Toggle italic' }).click();
  await fontPanel.getByRole('button', { name: 'Toggle bold' }).click();
  await fontPanel.locator('input[aria-label="Font color"]').fill('#123456');
  await page.keyboard.press('Escape');
  await xTitle.click();
  await family.fill('Cambria');
  await family.dispatchEvent('change');
  await fontPanel.getByRole('button', { name: 'Toggle italic' }).click();
  await page.keyboard.press('Escape');
  const yTick = page.locator('#boxPage text[data-font-role="yTick"]').first();
  await yTick.click();
  await family.fill('Corbel');
  await family.dispatchEvent('change');
  const size = fontPanel.getByRole('combobox', { name: 'Font size' });
  await size.fill('15');
  await size.dispatchEvent('change');
  await page.keyboard.press('Escape');
  await page.locator('#boxPage').getByRole('combobox', { name: 'Frame', exact: true }).selectOption('mirrored');
  await page.waitForFunction(() => window.Components.box.isIdleForSnapshot());
  await expect(graphTitle).toHaveCSS('font-weight', '400');
  await page.locator('#boxPage').getByRole('tab', { name: 'General', exact: true }).click();
  await page.locator('#saveBox').click();
  const choice = page.getByRole('dialog', { name: 'Save changes', exact: true });
  await expect(choice.getByRole('button', { name: 'Export Prism copy', exact: true })).toBeEnabled();
  await exportPrismCopy(page, '__prismTitleSave');
  await expect.poll(() => page.evaluate(() => window.__prismTitleSave.copies)).toBe(1);
  const savedText = await page.evaluate(async () => {
    const archive = await window.JSZip.loadAsync(window.__prismTitleSave.bytes());
    const graphId = window.Main.session.getActiveTab().prismBinding.graphId;
    const binary = await archive.file(`graphs/${graphId}/data.bin`).async('uint8array');
    const reader = window.Shared.prismBinary;
    const outer = reader.parseOuter(binary);
    const texts = reader.extractTexts(outer);
    const view = new DataView(binary.buffer, binary.byteOffset, binary.byteLength);
    const titleLengthMirrors = texts.titleTextObjects.map(item => {
      const index = outer.records.findIndex(record => record.offset === item.recordOffset);
      return view.getUint16(outer.records[index - 1].start + 6, true);
    });
    const titleFlags = texts.titleTextObjects.map(item => {
      const index = outer.records.findIndex(record => record.offset === item.recordOffset);
      return view.getUint16(outer.records[index - 1].start + 8, true);
    });
    const fontTable = reader.parseFontTable(await archive.file('misc/used_fonts.bin').async('uint8array'));
    const codec = window.Shared.prismCodec;
    const readStyle = (role, fields, read) => Object.fromEntries(fields.map(field => [field,
      read(binary, `/payload/config/fontStyles/${role}/${field}`, { fontTable, component: 'box' }).value
    ]));
    return { labels: texts.labels, titleLengthMirrors, titleFlags,
      frameStyle: reader.extractCartesianAxisPresentation(outer)?.frameStyle,
      titleStyle: readStyle('graphTitle', ['fontFamily', 'fontStyle', 'fontWeight', 'fill'], codec.readTextBaseline),
      axisTitleStyle: readStyle('xTitle', ['fontFamily', 'fontStyle'], codec.readTextBaseline),
      tickStyle: readStyle('yTick', ['fontFamily', 'fontSize'], codec.readAxisNumericBaseline) };
  });
  expect(savedText.labels).toMatchObject({ title: 'Edited graph title', xLabel: 'Edited X title', yLabel: 'Edited Y title' });
  expect(savedText.titleLengthMirrors).toEqual([
    Buffer.byteLength('Edited graph title'), Buffer.byteLength('Edited X title'), Buffer.byteLength('Edited Y title')
  ]);
  expect(savedText.titleFlags.map(flags => flags & 0x4400)).toEqual([0x0400, 0x0400, 0x0400]);
  expect(savedText.titleStyle).toEqual({ fontFamily: 'Georgia', fontStyle: 'italic', fontWeight: '400', fill: '#123456' });
  expect(savedText.axisTitleStyle).toEqual({ fontFamily: 'Cambria', fontStyle: 'italic' });
  expect(savedText.tickStyle).toEqual({ fontFamily: 'Corbel', fontSize: '15pt' });
  expect(savedText.frameStyle).toBe('mirrored');
});

test('Prism Save repairs coupled Box fill records when recoloring a prior partial export', async ({ page }) => {
  test.setTimeout(90_000);
  page.setDefaultTimeout(12_000);
  const fixturePath = path.join(__dirname, '../../__tests__/fixtures/prism-binary/v10/matched-pzfx/individual-baseline-boxplot.prism');
  const sourceBase64 = fs.readFileSync(fixturePath).toString('base64');
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.Shared?.prismCodec?.patchGraphStyleFields);
  const partialBase64 = await page.evaluate(async encoded => {
    const source = Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
    const archive = await window.JSZip.loadAsync(source, { checkCRC32: true });
    const document = JSON.parse(await archive.file('document.json').async('string'));
    const graphId = String(document.sheets.graphs[0]);
    const graphName = `graphs/${graphId}/data.bin`;
    const graph = new Uint8Array(await archive.file(graphName).async('uint8array'));
    const reader = window.Shared.prismBinary;
    const fields = reader.locateSeriesStyleFields(reader.parseOuter(graph));
    const partial = new Uint8Array(graph);
    partial.set([255, 0, 0, 255], fields[2].fillColor.offset);
    archive.file(graphName, partial);
    return archive.generateAsync({ type: 'base64', compression: 'DEFLATE' });
  }, sourceBase64);
  await installPrismCopyProbe(page, '__prismCoupledColorSave', partialBase64, 'individual-baseline-boxplot-red-Graphitix.prism');
  await page.locator('#welcomeGraphFileInput').setInputFiles({
    name: 'individual-baseline-boxplot-red-Graphitix.prism',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(partialBase64, 'base64')
  });
  await expect.poll(() => page.evaluate(() => {
    const tab = window.Main.session.getActiveTab();
    return Boolean(tab?.prismBinding && window.Main.prismDocuments.getSaveAvailability(tab.id).available);
  }), { timeout: 60_000 }).toBe(true);
  await page.waitForFunction(() => window.Components.box.isIdleForSnapshot());
  const treatedBox = page.locator('#boxPlot [data-box-shape="body"][data-style-trace="2"]').first();
  await expect(treatedBox).toBeVisible();
  await treatedBox.click();
  const traceFill = page.getByRole('toolbar', { name: 'Trace' }).getByRole('button', { name: 'Fill', exact: true });
  await expect(traceFill).toBeVisible();
  await traceFill.click();
  const colorPicker = page.getByRole('dialog', { name: 'Color picker', exact: true });
  const hexColor = colorPicker.getByRole('textbox', { name: 'Enter a hex color', exact: true });
  await expect(hexColor).toBeVisible();
  await hexColor.fill('#008000');
  await hexColor.press('Enter');
  await page.waitForFunction(() => window.Components.box.isIdleForSnapshot());
  await expect.poll(() => page.evaluate(() => window.Main.session.getActiveTab()?.payload?.config?.shapeStyles?.[2]?.fill))
    .toBe('#008000');

  await page.locator('#boxPage').getByRole('tab', { name: 'General', exact: true }).click();
  await page.locator('#saveBox').click();
  const choice = page.getByRole('dialog', { name: 'Save changes', exact: true });
  const update = choice.getByRole('button', { name: 'Export Prism copy', exact: true });
  await expect(update).toBeEnabled();
  await exportPrismCopy(page, '__prismCoupledColorSave');
  await expect.poll(() => page.evaluate(() => window.__prismCoupledColorSave.copies)).toBe(1);
  const colors = await page.evaluate(async () => {
    const archive = await window.JSZip.loadAsync(window.__prismCoupledColorSave.bytes());
    const graphId = window.Main.session.getActiveTab().prismBinding.graphId;
    const binary = new Uint8Array(await archive.file(`graphs/${graphId}/data.bin`).async('uint8array'));
    const reader = window.Shared.prismBinary;
    const outer = reader.parseOuter(binary);
    const frame = reader.extractZvalFrame(outer);
    const properties = window.pako.inflate(frame.payload);
    const tree = reader.parsePropertyTree(properties);
    const typed = reader.locateSeriesPlotColorFields(outer, tree, properties);
    return {
      raw: reader.locateSeriesStyleFields(outer)[2].fillColor.color.hex,
      fill: typed[2].colors.fillcolor.color.hex,
      pattern: typed[2].colors.patterncolor.color.hex
    };
  });
  expect(colors).toEqual({ raw: '#008000', fill: '#008000', pattern: '#008000' });
});
test('PNAS bulk global color saves while preserving mixed title formatting', async ({ page }) => {
  test.setTimeout(120_000);
  const file = path.join(__dirname, '../../__tests__/fixtures/prism-binary/v10/paired/figure-PNAS.prism');
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  page.on('dialog', dialog => dialog.accept());
  await installPrismCopyProbe(page, '__pnasWrite', fs.readFileSync(file).toString('base64'), 'figure-PNAS.prism');
  await page.locator('#welcomeGraphFileInput').setInputFiles(file);
  await expect.poll(() => page.evaluate(() => window.Main.session.workspaceState.tabs.filter(tab => tab.prismBinding).length),
    { timeout: 60_000 }).toBe(4);
  const id = await page.evaluate(() => window.Main.session.workspaceState.tabs.find(tab => tab.title.endsWith('MKI67 bulk')).id);
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${id}"]`).click();
  await waitForComponentOwnerReady(page, 'scatter', { tabId: id, requireMountedRoot: true, requireIdle: true });
  expect(await page.evaluate(id => window.Main.prismDocuments.getSaveAvailability(id), id)).toMatchObject({ available: true });
  await page.evaluate(id => {
    const root = window.Shared.workspaceTabs.getMountedRoot(id, 'scatter');
    const input = root.querySelector('#scatterFill');
    input.value = '#008000';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, id);
  await expect.poll(() => page.evaluate(() => window.Components.scatter.getPayload().config.fill)).toBe('#008000');
  const workspace = page.locator('#scatterPage:not([hidden])');
  await workspace.getByRole('tab', { name: 'General', exact: true }).click();
  await workspace.getByRole('button', { name: 'Save changes', exact: true }).click();
  await exportPrismCopy(page, '__pnasWrite');
  await expect.poll(() => page.evaluate(() => window.__pnasWrite.copies ? 'saved'
    : document.getElementById('prismSaveFormatPrompt-status')?.textContent || 'pending'), { timeout: 30_000 }).toBe('saved');
  const bytes = Buffer.from(await page.evaluate(() => Array.from(window.__pnasWrite.bytes())));
  const source = await JSZip.loadAsync(fs.readFileSync(file));
  const candidate = await JSZip.loadAsync(bytes);
  const graphId = await page.evaluate(id => window.Main.session.workspaceState.tabs.find(tab => tab.id === id).prismBinding.graphId, id);
  const member = `graphs/${graphId}/data.bin`;
  const reader = require('../../js/shared/prismBinary.js');
  const pako = require('pako');
  const before = await reader.inspect(await source.file(member).async('uint8array'), bytes => pako.inflate(bytes));
  const after = await reader.inspect(await candidate.file(member).async('uint8array'), bytes => pako.inflate(bytes));
  expect(after.seriesStyles[0].symbolColor.hex).toBe('#008000');
  expect(after.titleTextObjects.map(item => ({ value: item.value, runs: item.runs })))
    .toEqual(before.titleTextObjects.map(item => ({ value: item.value, runs: item.runs })));
  for(const name of Object.keys(source.files).filter(name => !source.files[name].dir && name !== member)){
    expect(await candidate.file(name).async('uint8array'), name).toEqual(await source.file(name).async('uint8array'));
  }
  const directory = path.resolve(__dirname, '../../artifacts/prism-pnas-diagnosis/bulk-save');
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, 'candidate.prism'), bytes);
  fs.writeFileSync(path.join(directory, 'manifest.json'), JSON.stringify([{ component: 'scatter',
    sourceFile: file, file: path.join(directory, 'candidate.prism'), graphId, graphNumber: 4,
    styleOptions: { component: 'scatter', seriesLabels: [{ label: '0', index: 0 }] },
    requestedEdits: [{ path: '/payload/config/labelStyles/0/fill', value: '#008000' }],
    visibleColorChecks: [{ rgb: [0, 128, 0], minPixels: 50 }]
  }], null, 2));
});

for (const extension of ['prism', 'pzfx']) {
  test(`native project field identities survive deletion, insertion and cold workspace reopening (${extension})`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const { buildWorkspaceArchive, openWorkspaceArchive } = require('../helpers/archiveDriver');
    const { waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
    const file = path.join(__dirname, '../../__tests__/fixtures/prism-binary/v10/notes', `individual-baseline-notes.${extension}`);
    const bytes = fs.readFileSync(file);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await page.locator('#welcomeGraphFileInput').setInputFiles(file);
    await expect.poll(() => page.evaluate(() => Main.session.getActiveTab()?.prismBinding?.sourceId),
      { timeout: 60_000 }).toBeTruthy();
    await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
    const read = () => page.evaluate(() => {
      const source = Main.session.workspaceState.sourceDocuments[0];
      return { fields: source.projectNotes[0].fields, original: source.baselineProjectNotes[0].fields };
    });
    const before = await read();
    expect(before.fields.map(field => field.id)).toEqual(before.original.map(field => field.id));
    const notes = page.locator('#boxPage .shared-notes');
    await notes.locator(':scope > summary').click();
    const info = notes.locator('.project-details > details').filter({ hasText: 'Project info 1' });
    await info.locator(':scope > summary').click();
    await info.getByRole('button', { name: 'Remove Experiment ID', exact: true }).click();
    await expect(info.getByLabel('Project info 1 field 2 name', { exact: true })).toHaveValue('Notebook ID');
    await info.getByRole('button', { name: 'Add field', exact: true }).click();
    await info.getByLabel('Project info 1 field 6 name', { exact: true }).fill('Protocol');
    await info.getByLabel('Project info 1 field 6 value', { exact: true }).fill('Duplicate protocol');
    const edited = await read();
    expect(edited.fields.slice(0, -1)).toEqual(before.fields.filter(field => field.name !== 'Experiment ID'));
    expect(edited.fields.at(-1)).toMatchObject({ id: expect.stringMatching(/^new:[a-f0-9]{32}$/), name: 'Protocol', value: 'Duplicate protocol' });
    expect(edited.original).toEqual(before.original);
    const archive = await buildWorkspaceArchive(page);
    await openWorkspaceArchive(page, archive, { filePath: testInfo.outputPath('fields.graph'), componentType: 'box' });
    await waitForDocumentOpenComplete(page);
    await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
    expect(await read()).toEqual(edited);
    await installPrismCopyProbe(page, '__fieldsSave', bytes.toString('base64'), path.basename(file));
    await page.locator('#boxPage').getByRole('tab', { name: 'General', exact: true }).click();
    await page.locator('#saveBox').click();
    if (extension === 'pzfx') {
      const dialog = page.getByRole('dialog', { name: 'Save changes', exact: true });
      await expect(dialog.getByRole('button', { name: 'Export Prism copy', exact: true })).toBeDisabled();
      await expect(dialog.getByRole('button', { name: 'Save Graphitix file (.graph)', exact: true })).toBeEnabled();
      expect(await page.evaluate(() => window.__fieldsSave.copies)).toBe(0);
      expect(await read()).toEqual(edited);
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
      return;
    }
    const candidate = await exportPrismCopy(page, '__fieldsSave');
    const result = await page.evaluate(async extension => {
      const result = await Shared.tableImport.openFile({ files: [new File([window.__fieldsSave.bytes()], `saved.${extension}`)], dataset: {} }, {
        suppressPrismBatch: true, renameTab: false, onRows: rows => ({ rows })
      });
      return { fields: result.prismProjectNotes[0].fields.map(({ name, value }) => ({ name, value })),
        sourceUnchanged: await Shared.prismDocument.sha256(window.__fieldsSave.original) === await Shared.prismDocument.sha256(window.__fieldsSave.source()),
        writes: window.__fieldsSave.writeAttempts };
    }, extension);
    expect(result.fields).toEqual(edited.fields.map(({ name, value }) => ({ name, value })));
    expect(result.sourceUnchanged).toBe(true);
    expect(result.writes).toBe(0);
    fs.writeFileSync(testInfo.outputPath('native-fields.' + extension), candidate);
  });
}
