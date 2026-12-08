'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const JSZip = require('../../libs/jszip.min.js');
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');

async function graphOnlyBytes(extension){
  // Optional authored atlas pair exercises the same test as the portable
  // negative control, without copying private Prism files into the repo.
  const authored = process.env.PRISM_SOURCE_FREE_FIXTURE_DIR;
  if(authored) return fs.readFile(path.join(authored, 'baseline.' + extension));
  const source = await fs.readFile(path.join(__dirname, '../../__tests__/fixtures/prism-binary/v10/notes',
    'individual-baseline-notes.' + extension));
  if(extension === 'pzfx'){
    return Buffer.from(source.toString('utf8').replace(/<Table\b[^>]*>[\s\S]*?<\/Table>/g, '')
      .replace(/<TableSequence\b[^>]*>[\s\S]*?<\/TableSequence>/g, '<TableSequence/>'));
  }
  const zip = await JSZip.loadAsync(source);
  const manifest = JSON.parse(await zip.file('document.json').async('string'));
  manifest.sheets.data = [];
  zip.file('document.json', JSON.stringify(manifest));
  for(const name of ['data/sheets', 'data/tables', 'data/sets']) zip.remove(name);
  return zip.generateAsync({type:'nodebuffer'});
}

for(const extension of ['prism','pzfx']){
  test(`source-free ${extension} reports unsupported graph and leaves Welcome intact`, async ({page}) => {
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', {waitUntil:'domcontentloaded'});
    await expect(page.locator('#welcomeScreen')).toBeVisible();
    const before = await page.evaluate(() => ({
      active: Main.session.workspaceState.activeTabId,
      tabs: Main.session.workspaceState.tabs.map(tab => tab.id),
      sources: Main.session.workspaceState.sourceDocuments.length
    }));
    const message = new Promise(resolve => page.once('dialog', async dialog => {
      const text = dialog.message();
      await dialog.accept();
      resolve(text);
    }));
    await page.locator('#welcomeGraphFileInput').setInputFiles({
      name:'graph-only.' + extension, mimeType:'application/octet-stream',
      buffer:await graphOnlyBytes(extension)
    });
    const text = await message;
    expect(text).toContain('No supported Prism views could be imported.');
    expect(text).toMatch(/Graph .*no editable source data sheet/);
    await expect(page.locator('#welcomeScreen')).toBeVisible();
    const after = await page.evaluate(() => ({
      active: Main.session.workspaceState.activeTabId,
      tabs: Main.session.workspaceState.tabs.map(tab => tab.id),
      sources: Main.session.workspaceState.sourceDocuments.length
    }));
    expect(after).toEqual(before);
  });
}

test('unassociated PZFX graph is reported rather than silently replaced by the data-only view', async ({page}) => {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', {waitUntil:'domcontentloaded'});
  const authored = process.env.PRISM_UNASSOCIATED_FIXTURE;
  const bytes = authored ? await fs.readFile(authored) : Buffer.from(
    (await fs.readFile(path.join(__dirname, '../../__tests__/fixtures/prism-binary/v10/notes',
      'individual-baseline-notes.pzfx'), 'utf8'))
      .replace(/ID="Table0"/g, 'ID="UnrelatedTable"')
      .replace(/(<Table\b[^>]*>\s*<Title>)[\s\S]*?(<\/Title>)/, '$1Other data$2'));
  await page.locator('#welcomeGraphFileInput').setInputFiles({
    name:'unassociated.pzfx', mimeType:'application/octet-stream', buffer:bytes
  });
  const notice = page.getByRole('region', {name:'Prism import notice'});
  await expect(notice).toBeVisible({timeout:40_000});
  await notice.getByRole('button', {name:'Show details'}).click();
  await expect(notice).toContainText('This native graph cannot be safely matched to an editable source table.');
  await expect(notice).toContainText('This data-only view does not reproduce an original Prism graph.');
  const owners = await page.evaluate(() => Main.session.workspaceState.tabs
    .filter(tab => !tab.isWelcome).map(tab => ({type:tab.type, graphId:tab.prismBinding?.graphId || null})));
  expect(owners).toHaveLength(1);
  expect(owners[0].graphId).toBeNull();
});
