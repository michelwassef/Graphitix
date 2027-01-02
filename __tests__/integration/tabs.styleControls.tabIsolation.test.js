const { loadProductionBootstrap, resetProductionNamespaces } = require('../../test-support/productionLoader');
const { waitForIntegrationOwnerReady } = require('../../test-support/readiness');

describe('Style controls remain functional and tab-isolated across components', () => {
  jest.setTimeout(240000);

  const WORKSPACES = [
    { type: 'venn', pageId: 'vennPage' },
    { type: 'box', pageId: 'boxPage' },
    { type: 'scatter', pageId: 'scatterPage' },
    { type: 'pca', pageId: 'pcaPage' },
    { type: 'line', pageId: 'linePage' },
    { type: 'heatmap', pageId: 'heatmapPage' },
    { type: 'surface', pageId: 'surfacePage' },
    { type: 'roc', pageId: 'rocPage' },
    { type: 'survival', pageId: 'survivalPage' },
    { type: 'hist', pageId: 'histPage' },
    { type: 'pie', pageId: 'piePage' }
  ];

  async function flush() {
    await Promise.resolve();
    await new Promise(resolve => setTimeout(resolve, 0));
  }

  async function waitForOwner(type, tabId) {
    await waitForIntegrationOwnerReady({
      type,
      ...(tabId ? { expectedTabId: tabId } : {}),
      condition: () => {
        const component = window.Components?.[type];
        const readSession = component?.__testHooks?.getSession || component?.__testHooks?.getSessionForTab;
        return typeof readSession !== 'function' || !!readSession(tabId || Main?.session?.workspaceState?.activeTabId);
      }
    });
  }

  async function handleGraphSelection(Main, type) {
    const maybe = Main.tabs.handleGraphSelection(type, { reason: 'test-selection' });
    if (maybe && typeof maybe.then === 'function') {
      await maybe;
    }
    const prompt = document.getElementById('duplicatePrompt');
    if (prompt && !prompt.hasAttribute('hidden')) {
      const emptyBtn = document.getElementById('duplicateEmpty');
      if (emptyBtn && typeof emptyBtn.click === 'function') {
        emptyBtn.click();
      }
    }
    await flush();
    await waitForOwner(type);
  }

  async function activateTabById(Main, tabId, reason) {
    const maybe = Main.tabs.activateTab(tabId, { reason: reason || 'test-activate' });
    if (maybe && typeof maybe.then === 'function') {
      await maybe;
    }
    await flush();
    const tab = Main.session?.workspaceState?.tabs?.find(entry => entry?.id === tabId);
    if (tab?.type) await waitForOwner(tab.type, tabId);
  }

  function readSchemeId(type, payload) {
    if (!payload || typeof payload !== 'object') {
      return '';
    }
    if (type === 'venn') {
      return String(payload.style?.colorScheme || '');
    }
    if (type === 'heatmap' || type === 'surface') {
      const displayed = window.Shared?.colorSchemes?.resolveDisplayedSchemeIdForType?.(type);
      if (displayed) return String(displayed);
    }
    return String(payload.config?.colorScheme || '');
  }

  function cloneValue(value) {
    return value == null ? value : JSON.parse(JSON.stringify(value));
  }

  beforeEach(() => {
    resetProductionNamespaces();
    jest.resetModules();
    if (typeof global.__restoreTestDebugLogs === 'function') {
      global.__restoreTestDebugLogs();
    }
    if (typeof global.__resetGrid__ === 'function') {
      global.__resetGrid__();
    }

    loadProductionBootstrap({
      fixtureLifetime: true,
      vendorMode: 'fake',
      beforeMain: () => {
        if (window.Main?.components?.preloadAllBundlesSync) {
          window.Main.components.preloadAllBundlesSync();
        }
      }
    });
  });

  afterEach(() => {
    resetProductionNamespaces();
    if (typeof global.__suppressTestDebugLogs === 'function') {
      global.__suppressTestDebugLogs();
    }
  });

  test('Box and PCA payloads keep their named default palettes', async () => {
    const Main = window.Main;

    await handleGraphSelection(Main, 'box');
    const boxDefault = window.Shared.colorSchemes.getDefaultSchemeId('box');
    expect(readSchemeId('box', Main.components.registry.box.getPayload())).toBe(boxDefault);

    Main.tabs.handleAddTabClick();
    await flush();
    await handleGraphSelection(Main, 'pca');
    const pcaDefault = window.Shared.colorSchemes.getDefaultSchemeId('pca');
    expect(readSchemeId('pca', Main.components.registry.pca.getPayload())).toBe(pcaDefault);

    document.getElementById('pcaLoadExample')?.click();
    for (let index = 0; index < 20; index += 1) {
      await flush();
    }
    expect(readSchemeId('pca', Main.components.registry.pca.getPayload())).toBe(pcaDefault);
  });

  test('PCA palette undo preserves graph size and skips layout restoration', async () => {
    const Main = window.Main;
    await handleGraphSelection(Main, 'pca');
    document.getElementById('pcaLoadExample')?.click();
    for (let index = 0; index < 20; index += 1) {
      await flush();
    }

    const tab = Main.tabs.getActiveTab();
    await waitForOwner('pca', tab.id);
    const workspace = Main.components.registry.pca;
    const graph = document.querySelector('#pcaGraphPanel .svgbox');
    const fillInput = document.getElementById('pcaFill');
    fillInput.value = '#123456';
    fillInput.dispatchEvent(new Event('input', { bubbles: true }));
    for (let index = 0; index < 8; index += 1) {
      await flush();
    }
    expect(workspace.getPayload().config.fill).toBe('#123456');
    const sizeBefore = {
      width: graph?.style.width || '',
      height: graph?.style.height || '',
      minWidth: graph?.style.minWidth || '',
      minHeight: graph?.style.minHeight || ''
    };
    const applyLayoutSpy = jest.spyOn(workspace, 'applyLayoutState');
    const schemeSelect = document.querySelector('#pcaColorSchemeSelect');
    const legendTextBefore = Array.from(document.querySelectorAll('#pcaSvg text[data-legend-key]'))
      .map(node => node.getAttribute('fill'));
    const legendSwatchesBefore = Array.from(document.querySelectorAll('#pcaSvg [data-legend-swatch="1"]'))
      .map(node => node.getAttribute('fill'));
    expect(legendTextBefore.length).toBeGreaterThan(0);
    expect(legendSwatchesBefore.length).toBeGreaterThan(0);

    schemeSelect.value = 'soft';
    schemeSelect.dispatchEvent(new Event('change', { bubbles: true }));
    const paletteChoice = schemeSelect.parentElement?.querySelector('[data-color-scheme-choice="1"]');
    expect(paletteChoice?.hidden).toBe(false);
    paletteChoice?.querySelector('[data-color-scheme-choice-action="match"]')?.click();
    for (let index = 0; index < 8; index += 1) {
      await flush();
    }
    expect(window.Shared.colorSchemes.resolveCategoricalPaletteForType('pca', { schemeId: 'soft' }))
      .toContain(workspace.getPayload().config.fill);
    await waitForOwner('pca', tab.id);
    expect(schemeSelect.value).toBe('soft');
    expect(Array.from(document.querySelectorAll('#pcaSvg text[data-legend-key]'))
      .map(node => node.getAttribute('fill'))).toEqual(legendTextBefore);
    expect(Array.from(document.querySelectorAll('#pcaSvg [data-legend-swatch="1"]'))
      .map(node => node.getAttribute('fill'))).not.toEqual(legendSwatchesBefore);
    expect(window.Shared.undoManager.undo({ tabId: tab.id })).toBe(true);
    for (let index = 0; index < 8; index += 1) {
      await flush();
    }
    await waitForOwner('pca', tab.id);

    expect(applyLayoutSpy).not.toHaveBeenCalled();
    expect({
      width: graph?.style.width || '',
      height: graph?.style.height || '',
      minWidth: graph?.style.minWidth || '',
      minHeight: graph?.style.minHeight || ''
    }).toEqual(sizeBefore);
    expect(schemeSelect.value).toBe('custom');
    expect(workspace.getPayload().config.fill).toBe('#123456');
    expect(Array.from(document.querySelectorAll('#pcaSvg text[data-legend-key]'))
      .map(node => node.getAttribute('fill'))).toEqual(legendTextBefore);
  });

  test.each(WORKSPACES)('$type color scheme and publication style controls remain tab-isolated', async ({ type, pageId }) => {
    const Main = window.Main;
    const registry = Main.components.registry;
    const workspace = registry[type];
    expect(workspace).toBeTruthy();

    await handleGraphSelection(Main, type);
    const tabA = Main.tabs.getActiveTab();
    expect(tabA).toEqual(expect.objectContaining({ type }));

    Main.tabs.handleAddTabClick();
    await flush();
    await handleGraphSelection(Main, type);
    const tabB = Main.tabs.getActiveTab();
    expect(tabB).toEqual(expect.objectContaining({ type }));
    expect(tabB.id).not.toBe(tabA.id);

    const payloadBBaseline = cloneValue(workspace.getPayload?.());
    const schemeBBaseline = readSchemeId(type, payloadBBaseline);
    await activateTabById(Main, tabA.id, `test-style-controls-${type}-to-a`);

    const page = document.getElementById(pageId);
    expect(page).toBeTruthy();
    const schemeSelect = page.querySelector(`select[data-color-scheme-select="1"][data-component-type="${type}"]`);
    expect(schemeSelect).toBeTruthy();
    const payloadABeforeScheme = cloneValue(workspace.getPayload?.());
    const colorSchemes = window.Shared.colorSchemes;
    const currentPaletteId = colorSchemes.getSchemeIdentity(readSchemeId(type, payloadABeforeScheme)).paletteId;
    const nextScheme = Array.from(schemeSelect.options)
      .map(option => String(option.value || ''))
      .find(schemeId => schemeId && schemeId !== 'custom'
        && colorSchemes.getSchemeIdentity(schemeId).paletteId !== currentPaletteId);
    expect(nextScheme).toBeTruthy();
    schemeSelect.value = nextScheme;
    schemeSelect.dispatchEvent(new Event('change', { bubbles: true }));
    await flush();
    await flush();
    await waitForOwner(type, tabA.id);

    const payloadAAfterScheme = cloneValue(workspace.getPayload?.());
    expect(colorSchemes.getSchemeIdentity(readSchemeId(type, payloadAAfterScheme)).paletteId)
      .toBe(colorSchemes.getSchemeIdentity(nextScheme).paletteId);
    expect(payloadAAfterScheme).not.toEqual(payloadABeforeScheme);

    await activateTabById(Main, tabB.id, `test-style-controls-${type}-to-b-after-scheme`);
    expect(readSchemeId(type, cloneValue(workspace.getPayload?.()))).toBe(schemeBBaseline);

    await activateTabById(Main, tabA.id, `test-style-controls-${type}-to-a-for-pub-style`);
    const payloadABeforePreset = cloneValue(workspace.getPayload?.());
    const publicationSelect = page.querySelector(`select[data-publication-style-select="1"][data-component-type="${type}"]`);
    const publicationApply = page.querySelector(`[data-publication-style-apply="1"][data-component-type="${type}"]`);
    expect(publicationSelect).toBeTruthy();
    expect(publicationApply).toBeTruthy();
    const nextPreset = Array.from(publicationSelect.options)
      .map(option => String(option.value || ''))
      .find(presetId => presetId && presetId !== 'npg_single');
    expect(nextPreset).toBeTruthy();
    publicationSelect.value = nextPreset;
    publicationSelect.dispatchEvent(new Event('change', { bubbles: true }));
    publicationApply.click();
    await flush();
    await flush();
    await waitForIntegrationOwnerReady({ type, expectedTabId: tabA.id });

    const payloadAAfterPreset = cloneValue(workspace.getPayload?.());
    expect(payloadAAfterPreset).not.toEqual(payloadABeforePreset);
    await activateTabById(Main, tabB.id, `test-style-controls-${type}-to-b-after-pub-style`);
    expect(cloneValue(workspace.getPayload?.())).not.toEqual(payloadAAfterPreset);
  }, 180000);
});
