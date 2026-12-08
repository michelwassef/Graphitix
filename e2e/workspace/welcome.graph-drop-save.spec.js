const fs = require('node:fs/promises');
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');

test.beforeEach(async ({ browserName }) => {
  test.skip(browserName !== 'chromium', '[skip-policy issue=ROADMAP-FIREFOX-PARITY owner=test-infrastructure expires=2026-12-31 gate=firefox-file-handles-enabled] Native File System Access drop uses Chromium CDP.');
});

async function openWelcome(page) {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.Main?.components?.ensureComponent);
}

async function dropNativeGraph(page, testInfo) {
  const bytes = await page.evaluate(async () => {
    await window.Main.components.ensureComponent('scatter');
    const payload = window.Components.scatter.createEmptyPayload();
    payload.data = [['Label', 'X', 'Y', 'Z'], ['A', 1, 2, ''], ['B', 2, 3, ''], ['C', 3, 5, '']];
    const blob = await window.Shared.graphArchive.buildArchiveBlob({
      scope: 'workspace', activeIndex: 0, useWorker: false,
      tabs: [{ type: 'scatter', title: 'Dropped original', payload }]
    });
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  const filePath = testInfo.outputPath('dropped-original.graph');
  await fs.writeFile(filePath, Buffer.from(bytes));
  const dropZone = page.locator('#welcomeFileDropZone');
  const box = await dropZone.boundingBox();
  const cdp = await page.context().newCDPSession(page);
  for (const type of ['dragEnter', 'dragOver', 'drop']) {
    await cdp.send('Input.dispatchDragEvent', {
      type, x: box.x + box.width / 2, y: box.y + box.height / 2,
      data: { items: [], files: [filePath], dragOperationsMask: 1 }
    });
  }
  await cdp.detach();
  await expect(page.locator('#scatterPage:not([hidden]) .svgbox svg').first()).toBeVisible();
  await page.waitForFunction(() => !window.Main.session.workspaceState.documentOperation?.active);
}

test('native Welcome file drop retains the original handle for delayed toolbar Save', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await openWelcome(page);
  await dropNativeGraph(page, testInfo);
  expect(await page.evaluate(() => {
    const handle = window.Main.session.workspaceState.sessionFileHandle;
    return handle instanceof window.FileSystemFileHandle && handle.name === 'dropped-original.graph';
  })).toBe(true);

  // Keep the native drop/handle boundary real; simulate permission renewal and
  // capture writes so this contract never depends on an OS permission dialog.
  await page.evaluate(() => {
    const handle = window.Main.session.workspaceState.sessionFileHandle;
    const probe = window.__dropSave = { handle, requests: 0, writes: 0, pickers: 0 };
    handle.requestPermission = async options => {
      probe.requests++;
      probe.mode = options.mode;
      probe.activation = navigator.userActivation.isActive;
      return probe.activation ? 'granted' : 'prompt';
    };
    handle.createWritable = async () => ({
      write: async data => { probe.archive = data; probe.writes++; },
      close: async () => { console.debug('E2E dropped graph written'); }
    });
    window.showSaveFilePicker = async () => { probe.pickers++; throw new Error('Unexpected Save As'); };
    const tab = window.Main.session.getActiveTab();
    tab.title = 'Edited dropped file';
    window.Main.session.markSessionDirty('e2e-dropped-file-edit', { origin: 'user' });
  });
  await page.locator('#scatterPage:not([hidden])').getByRole('tab', { name: 'General', exact: true }).click();
  // Let the drop/open gesture expire. Save must renew access using its own click.
  await expect.poll(() => page.evaluate(() => navigator.userActivation.isActive), { timeout: 10000 })
    .toBe(false);
  const written = page.waitForEvent('console', {
    predicate: message => message.text() === 'E2E dropped graph written'
  });
  await page.locator('#scatterPage:not([hidden]) #saveScatter').click();
  await written;
  const result = await page.evaluate(async () => {
    const probe = window.__dropSave;
    const saved = await window.Shared.graphArchive.parseFile(probe.archive, { fileName: probe.handle.name });
    return {
      requests: probe.requests, mode: probe.mode, activation: probe.activation,
      writes: probe.writes, pickers: probe.pickers,
      sameHandle: window.Main.session.workspaceState.sessionFileHandle === probe.handle,
      title: saved.session.tabs[0].title
    };
  });
  expect(result).toEqual({
    requests: 1, mode: 'readwrite', activation: true, writes: 1, pickers: 0,
    sameHandle: true, title: 'Edited dropped file'
  });
});

test('native PZFX drop can export a copy without touching the dropped original', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await openWelcome(page);
  page.on('dialog', dialog => dialog.accept());
  const original = await fs.readFile(require('path').join(__dirname, '../../__tests__/fixtures/prism-binary/v10/parts-of-whole/donut.pzfx'));
  const filePath = testInfo.outputPath('dropped-original.pzfx');
  await fs.writeFile(filePath, original);
  const box = await page.locator('#welcomeFileDropZone').boundingBox();
  const cdp = await page.context().newCDPSession(page);
  for (const type of ['dragEnter', 'dragOver', 'drop']) {
    await cdp.send('Input.dispatchDragEvent', { type, x: box.x + box.width / 2, y: box.y + box.height / 2,
      data: { items: [], files: [filePath], dragOperationsMask: 1 } });
  }
  await cdp.detach();
  await expect.poll(() => page.evaluate(() => window.Main.session.getActiveTab()?.prismBinding?.sourceFormat), { timeout: 60_000 }).toBe('pzfx');
  await page.evaluate(encoded => {
    let disk = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
    window.__pzfxDrop = { writes: 0, pickers: 0 };
    const proto = window.FileSystemFileHandle.prototype;
    proto.queryPermission = async () => 'granted';
    proto.requestPermission = async () => 'granted';
    proto.getFile = async () => new File([disk], 'dropped-original.pzfx');
    proto.createWritable = async () => { window.__pzfxDrop.writes++; throw new Error('Original write forbidden'); };
    window.showOpenFilePicker = async () => { window.__pzfxDrop.pickers++; throw new Error('Unexpected source picker'); };
  }, original.toString('base64'));
  await page.waitForFunction(() => window.Components?.pie?.isIdleForSnapshot?.() === true);
  await page.evaluate(() => window.Components.pie.__testHooks.getSession(window.Main.session.getActiveTab().id)
    .managers.hot.setDataAtCell(1, 1, '24', 'edit'));
  const workspace = page.locator('#piePage:not([hidden])');
  await workspace.getByRole('tab', { name: 'General', exact: true }).click();
  await workspace.getByRole('button', { name: 'Save changes', exact: true }).click();
  const [copy] = await Promise.all([
    page.waitForEvent('download', { timeout: 30_000 }),
    page.getByRole('dialog', { name: 'Save changes', exact: true }).getByRole('button', { name: 'Export Prism copy', exact: true }).click()
  ]);
  expect(copy.suggestedFilename()).toMatch(/-Graphitix-copy-.+\.pzfx$/);
  expect(await fs.readFile(filePath)).toEqual(original);
  expect(await page.evaluate(() => window.__pzfxDrop.writes)).toBe(0);
  await expect(page.locator('#prismSaveFormatPrompt-status')).toContainText('Prism copy download started');
  expect(await page.evaluate(() => window.__pzfxDrop.pickers)).toBe(0);
});

for (const mode of ['unsupported', 'null', 'rejected']) {
  test(`Welcome still reads a dropped file when handle acquisition is ${mode}`, async ({ page }, testInfo) => {
    await openWelcome(page);
    await page.evaluate(handleMode => {
      DataTransferItem.prototype.getAsFileSystemHandle = handleMode === 'unsupported' ? undefined : () => {
        if (handleMode === 'null') return Promise.resolve(null);
        return Promise.reject(new DOMException('Handle unavailable', 'NotAllowedError'));
      };
    }, mode);
    await dropNativeGraph(page, testInfo);
    expect(await page.evaluate(() => window.Main.session.workspaceState.sessionFileHandle)).toBeNull();
    await page.evaluate(() => {
      window.__unexpectedDropPicker = 0;
      window.showSaveFilePicker = async () => { window.__unexpectedDropPicker++; };
      window.Main.session.markSessionDirty('e2e-dropped-file-edit', { origin: 'user' });
    });
    const dialogPromise = page.waitForEvent('dialog');
    const click = page.locator('#scatterPage:not([hidden]) #saveScatter').click();
    const dialog = await dialogPromise;
    expect(dialog.message()).toContain('Use Save As and select the original file');
    await dialog.dismiss();
    await click;
    expect(await page.evaluate(() => ({
      pickers: window.__unexpectedDropPicker,
      dirty: window.Main.session.workspaceState.sessionUserDirty,
      target: window.Main.session.workspaceState.sessionFileName
    }))).toEqual({ pickers: 0, dirty: true, target: 'dropped-original.graph' });
  });
}


test('Welcome overlapping import selections replace only the unconfirmed request', async ({page}) => {
  test.setTimeout(90000);
  await openWelcome(page);
  await page.evaluate(() => {
    const original = Shared.tableImport.previewFile;
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    window.__releaseFirstPreview = release;
    Shared.tableImport.previewFile = async (file, options) => {
      const result = await original(file, options);
      if(file.name === 'first.csv') await gate;
      return result;
    };
  });
  const input = page.locator('#welcomeGraphFileInput');
  const select = (name, value) => input.setInputFiles({
    name, mimeType:'text/csv', buffer:Buffer.from('X,Y\n'+value+',2')
  });
  const dialog = page.locator('#welcomeDataImportPrompt');
  await select('first.csv',11);
  await expect(dialog).toBeVisible();
  await select('second.csv',99);
  await expect(dialog.locator('#welcomeDataImportMessage')).toContainText('second.csv');
  const preview = dialog.locator('#welcomeDataImportPreview');
  await expect(preview).toContainText('99');
  await page.evaluate(() => window.__releaseFirstPreview());
  await expect(preview).toContainText('99');
  await dialog.locator('#welcomeDataImportOpen').click();
  await expect.poll(() => page.evaluate(() => {
    const tabs = Main.session.workspaceState.tabs.filter(t => !t.isWelcome);
    return tabs.map(t=>({type:t.type,first:Number(t.payload?.data?.[1]?.[0])}));
  }),{timeout:30000}).toEqual([{type:'box',first:99}]);
  await expect(dialog).toBeHidden();
  // A new unconfirmed dialog can be cancelled without creating another owner.
  await select('cancelled.csv',42);
  await expect(dialog).toBeVisible();
  await dialog.locator('#welcomeDataImportCancel').click();
  await expect(dialog).toBeHidden();
  expect(await page.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>!t.isWelcome).length)).toBe(1);
});
