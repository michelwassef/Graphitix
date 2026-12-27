'use strict';

const path = require('path');
const { COMPONENT_CATALOG } = require('../../test-support/componentCatalog.js');
const { waitForOwnerReady } = require('../../test-support/readiness.js');
const { clickExampleButton } = require('./uiDriver');

const COMPONENT_MATRIX = COMPONENT_CATALOG;
const PARAMETER_ASSERTIONS_PATH = path.resolve(__dirname, './parameterAssertions.js');
const MUTATION_ADAPTER_PATH = path.resolve(__dirname, './mutationAdapters.js');
const OWNER_PAYLOAD_DRIVER_PATH = path.resolve(__dirname, './ownerPayloadDriver.js');

async function installOwnerPayloadDriver(page) {
  await page.addScriptTag({ path: PARAMETER_ASSERTIONS_PATH });
  await page.addScriptTag({ path: MUTATION_ADAPTER_PATH });
  await page.addScriptTag({ path: OWNER_PAYLOAD_DRIVER_PATH });
  await page.waitForFunction(() => !!window.GraphitixParameterAssertions
    && !!window.GraphitixMutationAdapters
    && !!window.GraphitixOwnerPayloadDriver?.runSameTypeIsolation);
}

async function getWorkspaceTabIds(page, type = null) {
  return page.evaluate(componentType => {
    const state = window.Main?.session?.workspaceState || {};
    return (state.tabs || [])
      .filter(tab => tab && !tab.isWelcome && (!componentType || tab.type === componentType))
      .map(tab => String(tab.id || '').trim())
      .filter(Boolean);
  }, type);
}

async function maybeHandleDuplicatePrompt(page) {
  const prompt = page.locator('#duplicatePrompt:not([hidden])');
  if (await prompt.count() < 1) {
    return;
  }
  const emptyButton = page.locator('#duplicateEmpty');
  if (await emptyButton.isVisible()) {
    await emptyButton.click();
    await prompt.waitFor({ state: 'hidden', timeout: 10_000 });
  }
}

async function getActiveWorkspaceTabMeta(page) {
  return page.evaluate(() => {
    const state = window.Main?.session?.workspaceState;
    const active = state?.tabs?.find(tab => tab?.id === state.activeTabId) || null;
    return active
      ? { id: String(active.id || ''), type: active.type || null, title: active.title || '' }
      : null;
  }).catch(() => null);
}

async function waitForActiveComponentLaunch(page, component, timeout = 20_000, expectedTabId = null) {
  await waitForOwnerReady(page, {
    type: component.type,
    pageId: component.pageId,
    expectedTabId,
    timeout,
    requireMountedRoot: false
  });
  return true;
}

async function openComponentFromWelcome(page, component, options = {}) {
  const previousActive = await getActiveWorkspaceTabMeta(page);
  let expectedTabId = options.expectedTabId || null;
  const tileAction = options.loadExample === true ? 'example' : 'new';
  if (!options.first) {
    await page.locator('#addWorkspaceTab').click();
    await maybeHandleDuplicatePrompt(page);
    if (!expectedTabId) {
      expectedTabId = await page.waitForFunction(previousId => {
        const state = window.Main?.session?.workspaceState;
        const active = state?.tabs?.find(tab => tab?.id === state.activeTabId) || null;
        return active?.id && String(active.id) !== String(previousId || '') ? String(active.id) : false;
      }, previousActive?.id || '', { timeout: 10_000, polling: 'raf' }).then(handle => handle.jsonValue());
    }
  }
  if (!expectedTabId && !options.first) {
    expectedTabId = (await getActiveWorkspaceTabMeta(page))?.id || null;
  }
  const selector = `#graphSelectionGrid [data-graph-type="${component.type}"]`;
  const card = page.locator(selector);
  await page.waitForSelector(selector, { timeout: 20_000 });
  await page.waitForFunction(type => {
    const target = document.querySelector(`#graphSelectionGrid [data-graph-type="${type}"]`);
    return target?.dataset?.welcomeCardHydrated === 'true';
  }, component.type, { timeout: 20_000 });
  let launched = false;
  let lastError = null;
  try {
    await card.scrollIntoViewIfNeeded({ timeout: 3000 });
    const target = tileAction === 'example'
      ? card.getByRole('button', { name: /^Load example\b/i }).first()
      : card.getByRole('button', { name: /^New\b/i }).first();
    // Welcome graph cards launch an in-page workspace action (`type=button` +
    // `launchWelcomeGraph`); owner readiness is the completion condition.
    try {
      await target.click({ timeout: 5000, noWaitAfter: true });
    } catch (err) {
      lastError = err;
      if (page.isClosed()) {
        throw err;
      }
    }
    // The launch handler can replace the Welcome card before Playwright's
    // click action settles. Owner readiness is authoritative, so still check
    // it after a click timeout before treating the launch as failed.
    launched = await waitForActiveComponentLaunch(page, component, 20_000, expectedTabId);
  } catch (err) {
    lastError = lastError || err;
    if (page.isClosed()) {
      throw err;
    }
  }
  if (!launched) {
    const state = await page.evaluate(expectedTabId => {
      const workspaceState = window.Main?.session?.workspaceState;
      const active = workspaceState?.tabs?.find(tab => tab?.id === workspaceState.activeTabId) || null;
      return {
        activeTabId: workspaceState?.activeTabId || null,
        active: active ? { id: active.id, type: active.type || null, title: active.title || '' } : null,
        tabs: Array.isArray(workspaceState?.tabs)
          ? workspaceState.tabs.map(tab => ({ id: tab.id, type: tab.type || null, title: tab.title || '', isWelcome: !!tab.isWelcome }))
          : [],
        expectedTabId: expectedTabId || null
      };
    }, expectedTabId).catch(() => null);
    const details = state ? ` ${JSON.stringify(state)}` : '';
    const causeMessage = lastError ? ` Cause: ${lastError.message || String(lastError)}` : '';
    throw new Error(`Failed to open component card: ${component.type}.${details}${causeMessage}`);
  }
}

async function clickExpectedExampleButton(page, buttonId) {
  if (!buttonId) {
    throw new Error('Expected example action requires a button ID');
  }
  const activeTabMeta = await getActiveWorkspaceTabMeta(page);
  const activeType = String(activeTabMeta?.type || '').trim();
  if (!activeType) {
    throw new Error(`Expected an active component before clicking example button ${buttonId}`);
  }
  const component = COMPONENT_CATALOG.find(entry => entry.type === activeType);
  if (!component) {
    throw new Error(`Unknown active component type: ${activeType}`);
  }
  if (buttonId !== component.exampleButtonId) {
    throw new Error(`${activeType}: expected example button ${component.exampleButtonId}, received ${buttonId}`);
  }
  await clickExampleButton(page, component, { expectedTabId: activeTabMeta.id });
  return true;
}

async function confirmDataImportPrompt(page, options = {}) {
  const timeout = Number.isFinite(Number(options.timeout)) ? Number(options.timeout) : 60_000;
  const prompt = page.locator('#welcomeDataImportPrompt');
  await prompt.waitFor({ state: 'visible', timeout });
  await page.waitForFunction(() => {
    const modal = document.getElementById('welcomeDataImportPrompt');
    const status = document.getElementById('welcomeDataImportPreviewStatus');
    const submit = document.getElementById('welcomeDataImportOpen');
    if (!modal || modal.hidden || !status || !submit || submit.disabled) {
      return false;
    }
    const text = String(status.textContent || '').trim();
    return !!text && !/loading preview/i.test(text) && !/preview failed|preview unavailable/i.test(text);
  }, null, { timeout });
  await page.locator('#welcomeDataImportOpen').click();
  await prompt.waitFor({ state: 'hidden', timeout });
}

async function importDataFile(page, inputSelector, filePath, options = {}) {
  await page.locator(inputSelector).setInputFiles(filePath);
  await confirmDataImportPrompt(page, options);
}

async function waitForDocumentOpenComplete(page, timeoutMs = 120_000) {
  const handle = await page.waitForFunction(() => {
    const operation = window.Main?.session?.workspaceState?.documentOperation || null;
    const overlay = document.getElementById('documentOpenOverlay');
    if (overlay?.dataset?.state === 'error') {
      const diagnostics = window.Main?.sessionActions?.getDocumentOpenDiagnostics?.() || null;
      return {
        status: 'error',
        title: overlay.querySelector('.document-open-overlay__title')?.textContent || '',
        detail: overlay.querySelector('.document-open-overlay__detail')?.textContent || '',
        diagnostics: diagnostics?.message || ''
      };
    }
    if (operation?.active !== true && (!overlay || overlay.hidden === true)) {
      return { status: 'complete' };
    }
    return false;
  }, null, { timeout: timeoutMs });
  const result = await handle.jsonValue();
  if (result?.status === 'error') {
    throw new Error([result.title, result.detail, result.diagnostics].filter(Boolean).join(': ') || 'Document open failed');
  }
}

// Opening a replacement archive must establish a new document, not merely
// observe that the existing workspace has no active document operation.
async function openReplacementWorkspaceArchive(page, filePath, timeoutMs = 120_000) {
  const previousTabs = await page.evaluateHandle(() => window.Main.session.workspaceState.tabs);
  const confirmReplacement = async dialog => {
    if (dialog.type() === 'confirm' && dialog.message() === 'This will replace your current workspace tabs. Continue without saving first?') {
      await dialog.accept();
    } else {
      await dialog.dismiss();
    }
  };
  page.on('dialog', confirmReplacement);
  try {
    await page.locator('#workspaceSessionInput').setInputFiles(filePath);
    await page.waitForFunction(({ previous, name }) => {
      const state = window.Main.session.workspaceState;
      const graphs = state.tabs.filter(tab => !tab.isWelcome);
      return state.tabs !== previous && state.sessionFileName === name
        && graphs.length > 0 && graphs.every(tab => tab.loadedFromArchive === true);
    }, { previous: previousTabs, name: path.basename(filePath) }, { timeout: timeoutMs });
    await waitForDocumentOpenComplete(page, timeoutMs);
  } finally {
    page.off('dialog', confirmReplacement);
    await previousTabs.dispose();
  }
}

module.exports = {
  COMPONENT_MATRIX,
  clickExpectedExampleButton,
  confirmDataImportPrompt,
  getActiveWorkspaceTabMeta,
  getWorkspaceTabIds,
  importDataFile,
  installOwnerPayloadDriver,
  maybeHandleDuplicatePrompt,
  openComponentFromWelcome,
  openReplacementWorkspaceArchive,
  waitForActiveComponentLaunch,
  waitForDocumentOpenComplete
};
