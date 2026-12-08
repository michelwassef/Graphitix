const fs = require('node:fs/promises');
const { expect } = require('@playwright/test');

async function installPrismCopyProbe(page, key, encoded, name, { allowOpen = false } = {}) {
  await page.evaluate(({ key, encoded, name, allowOpen }) => {
    const original = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    let source = original.slice(), candidate = original.slice();
    const probe = {
      original, copies: 0, opens: 0, writeAttempts: 0,
      bytes: () => candidate,
      source: () => source,
      change: () => { source = Uint8Array.from([...source, 32]); },
      accept: bytes => { candidate = bytes; probe.copies++; }
    };
    window[key] = probe;
    const handle = {
      name, kind: 'file', queryPermission: async () => 'granted',
      requestPermission: async () => 'granted', getFile: async () => new File([source], name),
      createWritable: async () => { probe.writeAttempts++; throw new Error('Original write forbidden'); }
    };
    window.showOpenFilePicker = async () => {
      probe.opens++;
      if (!allowOpen || probe.opens > 1) throw new Error('Unexpected original-file picker');
      return [handle];
    };
  }, { key, encoded, name, allowOpen });
}

async function exportPrismCopy(page, key, { close = true } = {}) {
  const dialog = page.getByRole('dialog', { name: 'Save changes', exact: true });
  const button = dialog.getByRole('button', { name: 'Export Prism copy', exact: true });
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), button.click()]);
  expect(download.suggestedFilename()).toMatch(/-Graphitix-copy-.+\.(prism|pzfx)$/);
  const bytes = await fs.readFile(await download.path());
  await expect(page.locator('#prismSaveFormatPrompt-status')).toContainText('Prism copy download started', { timeout: 30_000 });
  const probe = await page.evaluate(({ key, encoded }) => {
    const p = window[key];
    p.accept(Uint8Array.from(atob(encoded), c => c.charCodeAt(0)));
    return { writeAttempts: p.writeAttempts, opens: p.opens };
  }, { key, encoded: bytes.toString('base64') });
  expect(probe.writeAttempts).toBe(0);
  if (close) await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  return bytes;
}

module.exports = { installPrismCopyProbe, exportPrismCopy };
