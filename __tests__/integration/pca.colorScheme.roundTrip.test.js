const { loadProductionBootstrap } = require('../../test-support/productionLoader');
const { waitForIntegrationOwnerReady } = require('../../test-support/readiness');

// Reproduction for the PCA color-scheme tab round-trip revert:
//   open 2 PCA tabs > load example data in both > change tab B scheme to Grayscale
//   > switch to tab A and back to tab B > tab B scheme must STILL be Grayscale.
//
// The pre-existing tab-isolation suites only assert (a) the scheme applies on the
// active tab and (b) it does not leak to the sibling. Neither re-asserts the
// *originating* tab after a switch-away/switch-back round-trip, and neither drives
// the change through the real color-scheme control with example data loaded -- which
// is exactly the path that reverts. This test closes that gap for PCA.

describe('PCA color scheme survives a tab round-trip (regression)', () => {
  jest.setTimeout(240000);

  async function flush() {
    await Promise.resolve();
    await new Promise(resolve => setTimeout(resolve, 0));
  }

  async function flushAll(count = 12) {
    for (let i = 0; i < count; i += 1) {
      await flush();
    }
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
    await waitForIntegrationOwnerReady({ type: 'pca' });
  }

  async function activateTabById(Main, tabId, reason) {
    const maybe = Main.tabs.activateTab(tabId, { reason: reason || 'test-activate' });
    if (maybe && typeof maybe.then === 'function') {
      await maybe;
    }
    await flushAll();
    await waitForIntegrationOwnerReady({ type: 'pca', expectedTabId: tabId });
  }

  function readSchemeId(workspace) {
    const payload = workspace.getPayload?.();
    return String(payload?.config?.colorScheme || '');
  }

  // Capture every color-bearing field the grayscale scheme writes into the PCA
  // payload, so the assertion catches a visual revert even if the scheme *id* survives.
  function readColorState(workspace) {
    const cfg = workspace.getPayload?.()?.config || {};
    return {
      colorScheme: String(cfg.colorScheme || ''),
      fill: String(cfg.fill || ''),
      border: String(cfg.border || ''),
      axisColor: String(cfg.axis?.color || ''),
      labelColors: JSON.stringify(cfg.labelColors || {})
    };
  }

  // Fill colors of the rendered 2D scatter points in the live PCA SVG.
  function readRenderedPointFills() {
    const plot = document.getElementById('pcaPlot');
    if (!plot) return [];
    const circles = Array.from(plot.querySelectorAll('svg circle'));
    return circles
      .map(c => String(c.getAttribute('fill') || '').trim().toLowerCase())
      .filter(fill => fill && fill !== 'none');
  }

  async function loadExampleData() {
    const exampleBtn = document.getElementById('pcaLoadExample');
    expect(exampleBtn).toBeTruthy();
    exampleBtn.click();
    await flushAll(20);
    await waitForIntegrationOwnerReady({
      type: 'pca',
      condition: () => !!document.getElementById('pcaSvg')
    });
  }

  beforeEach(() => {
    jest.resetModules();
    if (typeof global.__restoreTestDebugLogs === 'function') {
      global.__restoreTestDebugLogs();
    }
    if (typeof global.__resetGrid__ === 'function') {
      global.__resetGrid__();
    }

    loadProductionBootstrap({
      vendorMode: 'fake',
      preloadComponents: ['pca']
    });
  });

  afterEach(() => {
    if (typeof global.__suppressTestDebugLogs === 'function') {
      global.__suppressTestDebugLogs();
    }
  });

  test('Grayscale on tab B is retained after switching to tab A and back', async () => {
    const Main = window.Main;
    const workspace = Main.components.registry.pca;
    expect(workspace).toBeTruthy();

    // Tab A: PCA + example data.
    await handleGraphSelection(Main, 'pca');
    const tabA = Main.tabs.getActiveTab();
    expect(tabA?.type).toBe('pca');
    await loadExampleData();

    // Tab B: PCA + example data.
    Main.tabs.handleAddTabClick();
    await flush();
    await handleGraphSelection(Main, 'pca');
    const tabB = Main.tabs.getActiveTab();
    expect(tabB?.type).toBe('pca');
    expect(tabB?.id).not.toBe(tabA.id);
    await loadExampleData();

    // Change tab B's color scheme to Grayscale through the real control.
    const page = document.getElementById('pcaPage');
    const schemeSelect = page.querySelector('select[data-color-scheme-select="1"][data-component-type="pca"]');
    expect(schemeSelect).toBeTruthy();
    const geometryBeforeScheme = document.getElementById('pcaSvg');
    expect(geometryBeforeScheme).toBeTruthy();
    const labelKeys = workspace.getColorSchemeContext?.({ tabId: tabB.id })?.labelKeys || [];
    expect(labelKeys.length).toBeGreaterThan(0);
    const representativeLabel = labelKeys[0];
    schemeSelect.value = 'grayscale';
    schemeSelect.dispatchEvent(new Event('change', { bubbles: true }));
    await flushAll();
    await waitForIntegrationOwnerReady({ type: 'pca', expectedTabId: tabB.id });

    // Applied on the active (B) tab.
    expect(readSchemeId(workspace)).toBe('grayscale');
    const before = readColorState(workspace);
    expect(before.colorScheme).toBe('grayscale');
    expect(Object.keys(JSON.parse(before.labelColors))).toContain(representativeLabel);
    // Grayscale must actually have changed the fill away from the default blue.
    expect(before.fill).not.toBe('#0000ff');
    const renderedBefore = readRenderedPointFills();
    expect(renderedBefore.length).toBeGreaterThan(0);
    expect(document.getElementById('pcaSvg')).toBe(geometryBeforeScheme);
    expect(window.Components.pca.__state?.performance?.draw?.inPlace).toBe(true);
    // The live graph is grayscale right after applying.
    expect(renderedBefore).not.toContain('#0000ff');

    // Round-trip: switch to A, then back to B.
    await activateTabById(Main, tabA.id, 'roundtrip-to-a');
    await activateTabById(Main, tabB.id, 'roundtrip-back-to-b');

    // The select control still shows Grayscale (this part already works).
    const schemeSelectAfter = page.querySelector('select[data-color-scheme-select="1"][data-component-type="pca"]');
    expect(String(schemeSelectAfter?.value || '')).toBe('grayscale');
    expect(String(tabB.payload?.config?.colorScheme || '')).toBe('grayscale');
    expect(readSchemeId(workspace)).toBe('grayscale');

    // The headline assertion: the RENDERED graph must still be grayscale, not reverted
    // to the default palette. This is the user-visible revert.
    const renderedAfter = readRenderedPointFills();
    expect(renderedAfter.length).toBeGreaterThan(0);
    expect(renderedAfter).not.toContain('#0000ff');
    expect(renderedAfter.sort()).toEqual(renderedBefore.slice().sort());
  });

  test('in-place dark theme paints visible geometry without exposing axis hit targets', async () => {
    const Main = window.Main;
    await handleGraphSelection(Main, 'pca');
    await loadExampleData();

    const hot = window.Components.pca.getHotInstance();
    hot.setDataAtCell([[0, 1, true]], 'pca-point-label-toggle');
    await flushAll(20);

    const svg = document.getElementById('pcaSvg');
    expect(svg).toBeTruthy();
    expect(svg.querySelectorAll('[data-axis-hit-target="1"]').length).toBeGreaterThan(0);
    expect(svg.querySelectorAll('[data-axis-tick="1"]').length).toBeGreaterThan(0);
    expect(svg.querySelectorAll('[data-frame-edge]').length).toBeGreaterThan(0);
    expect(svg.querySelectorAll('[data-label-leader="1"]').length).toBeGreaterThan(0);

    window.Shared.colorSchemes.applyToActiveTab('pca', 'dark');
    await flushAll(20);

    expect(document.getElementById('pcaSvg')).toBe(svg);
    svg.querySelectorAll('[data-axis-hit-target="1"]').forEach(node => {
      expect(node.getAttribute('fill')).toBe('transparent');
      expect(node.getAttribute('stroke')).toBe('none');
    });
    svg.querySelectorAll('[data-axis-line="1"], [data-axis-tick="1"], [data-frame-edge]').forEach(node => {
      expect(node.getAttribute('stroke')).toBe('#e6e6e6');
    });
    svg.querySelectorAll('[data-label-leader="1"]').forEach(node => {
      expect(node.getAttribute('stroke')).toBe('#f2f2f2');
    });
    expect(svg.getAttribute('data-color-scheme-bg-color')).toBe('#000000');

    window.Shared.colorSchemes.applyToActiveTab('pca', 'scientific');
    await flushAll(20);

    expect(document.getElementById('pcaSvg')).toBe(svg);
    svg.querySelectorAll('[data-axis-hit-target="1"]').forEach(node => {
      expect(node.getAttribute('stroke')).toBe('none');
    });
    svg.querySelectorAll('[data-axis-line="1"], [data-axis-tick="1"], [data-frame-edge]').forEach(node => {
      expect(node.getAttribute('stroke')).toBe('#000000');
    });
    svg.querySelectorAll('[data-label-leader="1"]').forEach(node => {
      expect(node.getAttribute('stroke')).toBe('#000000');
    });
    expect(svg.hasAttribute('data-color-scheme-bg-color')).toBe(false);
  });

  // The earlier test exercises actual sibling activation. This one verifies
  // both complete color capture and rejection of an obsolete same-owner record.
  test('runtime captures resolved colors and rejects obsolete same-owner colors', async () => {
    const Main = window.Main;
    await handleGraphSelection(Main, 'pca');
    expect(Main.tabs.getActiveTab()?.type).toBe('pca');
    await loadExampleData();

    const component = window.Components.pca;
    const workspace = Main.components.registry.pca;
    const page = document.getElementById('pcaPage');
    const schemeSelect = page.querySelector('select[data-color-scheme-select="1"][data-component-type="pca"]');
    expect(schemeSelect).toBeTruthy();

    // Render Grayscale and snapshot the runtime state (as a tab switch-away would).
    schemeSelect.value = 'grayscale';
    schemeSelect.dispatchEvent(new Event('change', { bubbles: true }));
    await flushAll(20);
    const grayBefore = readColorState(workspace);
    expect(grayBefore.fill).toBe('#000000');
    const activeTabId = Main.tabs.getActiveTab()?.id;
    const snapshot = component.captureRuntimeState({ tabId: activeTabId, reason: 'test-capture-runtime' });
    expect(snapshot).toBeTruthy();

    // Commit a real newer edit on the same owner.
    schemeSelect.value = 'scientific';
    schemeSelect.dispatchEvent(new Event('change', { bubbles: true }));
    await flushAll(20);
    expect(readColorState(workspace).fill).toBe('#0000ff');

    const scientific = readColorState(workspace);
    const meta = { tabId: activeTabId };
    expect(component.applyRuntimeState(snapshot, { ...meta, reason: 'reject-obsolete-colors' })).toBe(false);
    expect(readColorState(workspace)).toEqual(scientific);
    const fresh = component.captureRuntimeState(meta);
    expect(component.applyRuntimeState(fresh, { ...meta, reason: 'restore-current-colors' })).toBe(true);
    await flushAll(10);
    expect(readColorState(workspace)).toEqual(scientific);

    // Reapplying Grayscale through the actual owner control must reproduce
    // the original resolved colors rather than just changing the scheme ID.
    schemeSelect.value = 'grayscale';
    schemeSelect.dispatchEvent(new Event('change', { bubbles: true }));
    await flushAll(20);
    expect(readColorState(workspace)).toEqual(grayBefore);
  });

});
