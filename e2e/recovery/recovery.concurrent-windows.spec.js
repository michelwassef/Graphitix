const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { getComponentByType } = require('../../test-support/componentCatalog');
const { waitForOwnerReady } = require('../../test-support/readiness');
const { reloadAndAcceptRecovery, seedRecoveryArchive } = require('../helpers/recoveryDriver');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');

async function openWorkspace(page, title) {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
  await expect(page.locator('#welcomeScreen')).toBeVisible();
  await openComponentFromWelcome(page, getComponentByType('box'), { first: true, loadExample: true });
  await waitForOwnerReady(page, { type: 'box', requireIdle: true });
  return page.evaluate(async title => {
    const session = Main.session;
    const owner = session.getActiveTab();
    owner.title = title;
    session.markSessionDirty('recovery-isolation-rename', { tabId: owner.id, origin: 'user' });
    await session.flushCanonicalUserMutationState();
    if (!Main.documentState.persistCanonicalJournalNow()) throw new Error('Local journal write failed');
    const keys = Main.documentState.getRecoveryStorageKeys();
    const revision = session.workspaceState.sessionRevision;
    const checkpoint = await Main.documentState.writeRecoverySnapshot('recovery-isolation-checkpoint');
    if (!['saved', 'skipped'].includes(checkpoint.status)) throw new Error(JSON.stringify(checkpoint));
    return { keys, revision, ownerId: owner.id, title };
  }, title);
}

async function persisted(page, owner) {
  return page.evaluate(async owner => {
    const request = indexedDB.open('graphitix-document-state', 2);
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const tx = db.transaction(['snapshots', 'canonical-journal'], 'readonly');
      const read = request => new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const [snapshot, meta, tab] = await Promise.all([
        read(tx.objectStore('snapshots').get(owner.keys.snapshot)),
        read(tx.objectStore('canonical-journal').get(owner.keys.journalMeta)),
        read(tx.objectStore('canonical-journal').get(owner.keys.prefix + 'tab:' + owner.ownerId))
      ]);
      const mirror = JSON.parse(localStorage.getItem(owner.keys.local) || 'null');
      return {
        snapshot: snapshot?.meta?.revision ?? null,
        journal: meta?.revision ?? null,
        title: tab?.title ?? null,
        mirror: mirror?.tabs.find(tab => tab.id === owner.ownerId)?.title ?? null,
        identity: meta?.recoveryDocumentId ?? null
      };
    } finally { db.close(); }
  }, owner);
}

async function expectPersisted(page, owner) {
  await expect.poll(() => persisted(page, owner), { timeout: 15000 })
    .toMatchObject({ snapshot: expect.any(Number), journal: expect.any(Number), title: owner.title, mirror: owner.title });
  const record = await persisted(page, owner);
  expect(record.snapshot).toBeGreaterThanOrEqual(owner.revision);
  expect(record.journal).toBeGreaterThanOrEqual(owner.revision);
}

test('live browser workspaces cannot overwrite, restore, or clear each other', async ({ page, context }) => {
  test.setTimeout(150000);
  const a = await openWorkspace(page, 'First independent workspace');
  await expectPersisted(page, a);

  const other = await context.newPage();
  // Duplicated tabs and opener-created windows may inherit sessionStorage.
  const inherited = await page.evaluate(() => sessionStorage.getItem('graphitix.recovery.scope'));
  expect(inherited).toBeTruthy();
  await other.addInitScript(scope => {
    if (!sessionStorage.getItem('graphitix.recovery.scope')) sessionStorage.setItem('graphitix.recovery.scope', scope);
  }, inherited);
  let foreignOffer = false;
  other.on('dialog', async dialog => {
    if (/recover/i.test(dialog.message())) foreignOffer = true;
    await dialog.dismiss();
  });
  const b = await openWorkspace(other, 'Second independent workspace');
  await expectPersisted(other, b);
  expect(foreignOffer).toBe(false);
  expect(a.ownerId).toBe(b.ownerId); // same component and runtime owner IDs
  expect(a.keys.prefix).not.toBe(b.keys.prefix);
  expect((await persisted(page, a)).identity).not.toBe((await persisted(page, b)).identity);

  // The earlier window's next incremental write must not touch the second.
  await page.evaluate(() => {
    const session = Main.session;
    const owner = session.getActiveTab();
    owner.title = 'First updated workspace';
    session.markSessionDirty('recovery-isolation-rename', { tabId: owner.id, origin: 'user' });
    Main.documentState.persistCanonicalJournalNow();
  });
  await expect.poll(() => persisted(page, a)).toMatchObject({
    title: 'First updated workspace', mirror: 'First updated workspace'
  });
  await expectPersisted(page, b);

  // Exercise the real successful-save clean-state boundary in the first window.
  await page.evaluate(() => Main.session.clearSessionDirty('recovery-isolation-save', Main.session.workspaceState.sessionRevision));
  await expect.poll(() => persisted(page, a)).toMatchObject({ snapshot: null, journal: null, mirror: null });
  await expectPersisted(page, b);

  // Reload the second window. The previous window remains live, but the
  // second's prior namespace is now abandoned and can be claimed.
  other.removeAllListeners('dialog');
  expect(await reloadAndAcceptRecovery(other)).toBe(true);
  await waitForDocumentOpenComplete(other);
  await waitForOwnerReady(other, { type: 'box', requireIdle: true });
  expect(await other.evaluate(() => Main.session.getActiveTab().title)).toBe(b.title);
  expect(await other.evaluate(() => Main.documentState.getRecoveryStorageKeys())).toEqual(b.keys);
  await expect.poll(() => persisted(other, a)).toMatchObject({ snapshot: null, journal: null, mirror: null });
});

test('two abandoned workspaces can be recovered independently by different windows', async ({ page, context }) => {
  test.setTimeout(150000);
  const a = await openWorkspace(page, 'Abandoned first');
  await expectPersisted(page, a);
  const second = await context.newPage();
  const b = await openWorkspace(second, 'Abandoned second');
  await expectPersisted(second, b);

  // Closing a page releases its browser-managed lifetime lease. No recovery
  // store is shared with the next page, even though its browser origin is.
  await page.close();
  await second.close();
  const firstRestorer = await context.newPage();
  const secondRestorer = await context.newPage();
  for (const p of [firstRestorer, secondRestorer]) {
    await installLocalCdnOverrides(p);
    p.on('dialog', dialog => dialog.accept());
  }
  await Promise.all([firstRestorer.goto('/index.html'), secondRestorer.goto('/index.html')]);
  const titles = await Promise.all([firstRestorer, secondRestorer].map(async p => {
    await p.waitForFunction(() => Main.session.getActiveTab()?.type === 'box');
    await waitForDocumentOpenComplete(p);
    return p.evaluate(() => Main.session.getActiveTab().title);
  }));
  expect(titles.sort()).toEqual([a.title, b.title].sort());
  const scopes = await Promise.all([firstRestorer, secondRestorer].map(p =>
    p.evaluate(() => Main.documentState.getRecoveryStorageKeys().prefix)));
  expect(scopes.sort()).toEqual([a.keys.prefix, b.keys.prefix].sort());
});



test('declining a single abandoned recovery clears only that namespace', async ({ page, context }) => {
  test.setTimeout(150000);
  const a = await openWorkspace(page, 'Still live');
  await expectPersisted(page, a);
  const old = await context.newPage();
  const b = await openWorkspace(old, 'Discard this abandoned workspace');
  await expectPersisted(old, b);
  await old.close();

  const restorer = await context.newPage();
  await installLocalCdnOverrides(restorer);
  let prompt = '';
  restorer.on('dialog', async dialog => {
    prompt = dialog.message();
    await dialog.dismiss();
  });
  await restorer.goto('/index.html');
  await expect.poll(() => prompt).toContain(b.title);
  expect(prompt).not.toContain(a.title);
  await expect.poll(() => persisted(restorer, b)).toMatchObject({ snapshot: null, journal: null, mirror: null });
  await expectPersisted(page, a);
  await expect(restorer.locator('#welcomeScreen')).toBeVisible();
});

test('startup offers only the newest abandoned workspace and does not cascade on Cancel', async ({ page, context }) => {
  test.setTimeout(150000);
  const a = await openWorkspace(page, 'Older abandoned workspace');
  await expectPersisted(page, a);
  const old = await context.newPage();
  const b = await openWorkspace(old, 'Latest abandoned workspace');
  await expectPersisted(old, b);
  await page.close();
  await old.close();

  const restorer = await context.newPage();
  await installLocalCdnOverrides(restorer);
  const prompts = [];
  restorer.on('dialog', async dialog => {
    prompts.push(dialog.message());
    await dialog.dismiss();
  });
  await restorer.goto('/index.html');
  await expect.poll(() => prompts.length).toBe(1);
  expect(prompts[0]).toContain(b.title);
  await expect.poll(() => persisted(restorer, b)).toMatchObject({ snapshot: null, journal: null, mirror: null });
  await expectPersisted(restorer, a);
  await expect(restorer.locator('#welcomeScreen')).toBeVisible();
  await expect.poll(() => restorer.evaluate(() => {
    const scope = sessionStorage.getItem('graphitix.recovery.scope');
    return !!scope && Main.documentState.getRecoveryStorageKeys().prefix === 'recovery:' + scope + ':';
  })).toBe(true);
  await restorer.reload({ waitUntil: 'domcontentloaded' });
  await expect.poll(() => restorer.evaluate(() => {
    const scope = sessionStorage.getItem('graphitix.recovery.scope');
    return !!scope && Main.documentState.getRecoveryStorageKeys().prefix === 'recovery:' + scope + ':';
  })).toBe(true);
  expect(prompts).toHaveLength(1);
  await expectPersisted(restorer, a);

  // The older independent crash is not silently discarded. A genuinely new
  // window can still claim it without involving this clean window.
  const independent = await context.newPage();
  await installLocalCdnOverrides(independent);
  independent.on('dialog', dialog => dialog.accept());
  await independent.goto('/index.html');
  await independent.waitForFunction(() => Main.session.getActiveTab()?.type === 'box');
  await waitForDocumentOpenComplete(independent);
  expect(await independent.evaluate(() => Main.session.getActiveTab().title)).toBe(a.title);
});

test('reload restores only its own prior workspace, even when a newer abandoned workspace exists', async ({ page, context }) => {
  test.setTimeout(150000);
  const a = await openWorkspace(page, 'This window workspace');
  await expectPersisted(page, a);
  const old = await context.newPage();
  const b = await openWorkspace(old, 'Newer other window workspace');
  await expectPersisted(old, b);
  await old.close();

  expect(await reloadAndAcceptRecovery(page)).toBe(true);
  await waitForDocumentOpenComplete(page);
  await waitForOwnerReady(page, { type: 'box', requireIdle: true });
  expect(await page.evaluate(() => Main.session.getActiveTab().title)).toBe(a.title);
  expect(await page.evaluate(() => Main.documentState.getRecoveryStorageKeys())).toEqual(a.keys);
  await expectPersisted(page, b);

  await page.evaluate(() => Main.session.clearSessionDirty('recovery-isolation-save', Main.session.workspaceState.sessionRevision));
  await expect.poll(() => persisted(page, a)).toMatchObject({ snapshot: null, journal: null, mirror: null });
  const prompts = [];
  page.on('dialog', async dialog => { prompts.push(dialog.message()); await dialog.dismiss(); });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect.poll(() => page.evaluate(() => {
    const scope = sessionStorage.getItem('graphitix.recovery.scope');
    return !!scope && Main.documentState.getRecoveryStorageKeys().prefix === 'recovery:' + scope + ':';
  })).toBe(true);
  expect(prompts).toHaveLength(0);
  await expect(page.locator('#welcomeScreen')).toBeVisible();
  await expectPersisted(page, b);
});

test('replacing a dirty file retires its recovery lineage and reload restores only the last opened file', async ({ page }) => {
  test.setTimeout(150000);
  const a = await openWorkspace(page, 'First file edits');
  await expectPersisted(page, a);
  const firstIdentity = (await persisted(page, a)).identity;
  const archive = await buildWorkspaceArchive(page, { scope: 'workspace' });
  const acceptReplacement = dialog => dialog.accept();
  page.on('dialog', acceptReplacement);
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), {
    reload: false, fileName: 'last-opened.graph', componentType: 'box'
  });
  await expect.poll(() => page.evaluate(() => ({
    fileName: Main.session.workspaceState.sessionFileName,
    dirty: Main.session.workspaceState.sessionUserDirty
  }))).toEqual({ fileName: 'last-opened.graph', dirty: false });
  await waitForDocumentOpenComplete(page);
  await expect.poll(() => persisted(page, a)).toMatchObject({ snapshot: null, journal: null, mirror: null });
  page.off('dialog', acceptReplacement);

  const b = await page.evaluate(async () => {
    const session = Main.session;
    const owner = session.getActiveTab();
    owner.title = 'Last file edits';
    session.markSessionDirty('recovery-isolation-rename', { tabId: owner.id, origin: 'user' });
    await session.flushCanonicalUserMutationState();
    if (!Main.documentState.persistCanonicalJournalNow()) throw new Error('Local journal write failed');
    const checkpoint = await Main.documentState.writeRecoverySnapshot('last-file-checkpoint');
    if (!['saved', 'skipped'].includes(checkpoint.status)) throw new Error(JSON.stringify(checkpoint));
    return { keys: Main.documentState.getRecoveryStorageKeys(), ownerId: owner.id,
      revision: session.workspaceState.sessionRevision, title: owner.title };
  });
  await expectPersisted(page, b);
  expect(b.keys).toEqual(a.keys);
  expect((await persisted(page, b)).identity).not.toBe(firstIdentity);
  expect(await reloadAndAcceptRecovery(page)).toBe(true);
  await waitForDocumentOpenComplete(page);
  expect(await page.evaluate(() => ({
    title: Main.session.getActiveTab().title,
    fileName: Main.session.workspaceState.sessionFileName,
    tabCount: Main.session.workspaceState.tabs.filter(tab => tab.type && !tab.isWelcome).length
  }))).toEqual({ title: b.title, fileName: 'last-opened.graph', tabCount: 1 });
});

test('without Web Locks a recovered copy cannot adopt or delete a foreign namespace', async ({ page, context }) => {
  test.setTimeout(150000);
  const a = await openWorkspace(page, 'Original workspace');
  await expectPersisted(page, a);
  const copy = await context.newPage();
  await copy.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true }));
  await installLocalCdnOverrides(copy);
  let prompt = '';
  copy.on('dialog', async dialog => { prompt = dialog.message(); await dialog.accept(); });
  await copy.goto('/index.html');
  await copy.waitForFunction(() => Main.session.getActiveTab()?.type === 'box');
  await waitForDocumentOpenComplete(copy);
  expect(prompt).toContain('Restore a separate copy');
  expect(await copy.evaluate(() => Main.session.getActiveTab().title)).toBe(a.title);
  const keys = await copy.evaluate(() => Main.documentState.getRecoveryStorageKeys());
  expect(keys.prefix).not.toBe(a.keys.prefix);
  await expect.poll(async () => copy.evaluate(key => !!localStorage.getItem(key), keys.local)).toBe(true);
  const capable = await context.newPage();
  await installLocalCdnOverrides(capable);
  let copyPrompt = '';
  capable.on('dialog', async dialog => { copyPrompt = dialog.message(); await dialog.dismiss(); });
  await capable.goto('/index.html');
  await expect.poll(() => copyPrompt).toContain('Restore a separate copy');
  expect(await capable.evaluate(key => !!localStorage.getItem(key), keys.local)).toBe(true);
  await copy.evaluate(() => Main.session.clearSessionDirty('recovery-copy-save', Main.session.workspaceState.sessionRevision));
  await expect.poll(async () => copy.evaluate(key => localStorage.getItem(key), keys.local)).toBeNull();
  await expectPersisted(page, a);
});

test('renderer crash releases its recovery lease while a sibling remains protected', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', '[skip-policy issue=ROADMAP-FIREFOX-PARITY owner=test-infrastructure expires=2026-12-31 gate=firefox-crash-command] Page.crash is a Chromium DevTools command');
  test.setTimeout(150000);
  const a = await openWorkspace(page, 'Surviving workspace');
  await expectPersisted(page, a);
  const crashing = await context.newPage();
  const b = await openWorkspace(crashing, 'Crashed workspace');
  await expectPersisted(crashing, b);
  const session = await context.newCDPSession(crashing);
  const crashed = crashing.waitForEvent('crash');
  // A crash can terminate the protocol command before acknowledgement. Only
  // the expected target termination is admissible, and the crash event is required.
  const command = session.send('Page.crash').catch(error => {
    if (!/target (?:crashed|closed)|target page, context or browser has been closed/i.test(error.message)) throw error;
  });
  // The protocol response may remain pending until the crashed target closes.
  // Require the crash event and surface unexpected command errors before closing.
  await Promise.race([crashed, command.then(() => crashed)]);
  await crashing.close();
  await command;

  const restorer = await context.newPage();
  await installLocalCdnOverrides(restorer);
  let prompt = '';
  restorer.on('dialog', async dialog => { prompt = dialog.message(); await dialog.accept(); });
  await restorer.goto('/index.html');
  await restorer.waitForFunction(() => Main.session.getActiveTab()?.type === 'box');
  await waitForDocumentOpenComplete(restorer);
  expect(prompt).toContain(b.title);
  expect(await restorer.evaluate(() => Main.documentState.getRecoveryStorageKeys())).toEqual(b.keys);
  await expectPersisted(page, a);
});

test('legacy migration preserves separately identified recovery backends', async ({ page, browser, baseURL }) => {
  test.setTimeout(150000);
  const a = await openWorkspace(page, 'Legacy rich document');
  await expectPersisted(page, a);
  const archive = await buildWorkspaceArchive(page, { scope: 'workspace' });
  const local = await page.evaluate(() => {
    const journal = JSON.parse(localStorage.getItem(Main.documentState.getRecoveryStorageKeys().local));
    journal.meta.recoveryDocumentId = 'distinct-legacy-journal';
    journal.meta.revision = 1;
    journal.meta.updatedAt = Date.now();
    journal.tabs[0].title = 'Legacy journal document';
    return JSON.stringify(journal);
  });
  const origin = new URL(baseURL).origin;
  const context = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [{
    origin, localStorage: [{ name: 'graphitix.canonical-journal.v1', value: local }]
  }] } });
  try {
    const first = await context.newPage();
    await installLocalCdnOverrides(first);
    const seedUrl = origin + '/legacy-recovery-seed';
    await first.route(seedUrl, route => route.fulfill({ contentType: 'text/html', body: '<html></html>' }));
    await first.goto(seedUrl);
    await seedRecoveryArchive(first, archive.base64, {
      revision: 100, recoveryDocumentId: 'distinct-legacy-checkpoint', updatedAt: JSON.parse(local).meta.updatedAt - 1000
    });
    first.on('dialog', dialog => dialog.accept());
    await first.goto('/index.html');
    await first.waitForFunction(() => Main.session.getActiveTab()?.type === 'box');
    await waitForDocumentOpenComplete(first);
    expect(await first.evaluate(() => Main.session.getActiveTab().title)).toBe('Legacy journal document');
    expect(await first.evaluate(() => Main.documentState.getRecoveryStorageKeys().prefix)).not.toBe('');
    await expect.poll(() => first.evaluate(() => localStorage.getItem('graphitix.canonical-journal.v1'))).toBeNull();

    // The rich legacy backend remains recoverable even though its revision
    // counter is larger than the more recent, separately identified journal.
    const second = await context.newPage();
    await installLocalCdnOverrides(second);
    second.on('dialog', dialog => dialog.accept());
    await second.goto('/index.html');
    await second.waitForFunction(() => Main.session.getActiveTab()?.type === 'box');
    await waitForDocumentOpenComplete(second);
    expect(await second.evaluate(() => Main.session.getActiveTab().title)).toBe(a.title);
    expect(await second.evaluate(() => Main.documentState.getRecoveryStorageKeys().prefix))
      .not.toBe(await first.evaluate(() => Main.documentState.getRecoveryStorageKeys().prefix));
  } finally { await context.close(); }
});
