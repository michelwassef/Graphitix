// Tests for js/shared/publicationStyles.js
// The only public export is namespace.init().  Everything else is driven through
// DOM events wired up by init().  We set up the DOM scaffold, call init(), then
// simulate "Apply style" button clicks and assert payload side-effects.

// publicationStyles.init() starts a setInterval(…, 1200) via startActiveMonitor().
// Fake timers prevent that interval from leaking into the real timer queue and
// interfering with timing-sensitive tests in other suites.
let listenerSpies;
beforeEach(() => {
  jest.useFakeTimers();
  document.body.innerHTML = '';
  listenerSpies = [document, window].map(target => ({
    target, spy: jest.spyOn(target, 'addEventListener')
  }));
});
afterEach(() => {
  // Each test reloads the application singleton. Match its listener lifetime
  // to the fixture rather than letting an earlier instance handle later clicks.
  for (const { target, spy } of listenerSpies) {
    for (const [type, listener, options] of spy.mock.calls) {
      if (['change', 'click', 'graphitix:document-state-change', 'graphitix:lifecycle-event'].includes(type)) {
        target.removeEventListener(type, listener, options);
      }
    }
    spy.mockRestore();
  }
  jest.clearAllTimers();
  jest.useRealTimers();
});

function loadModule() {
  jest.resetModules();
  delete window.Shared;
  delete window.Main;
  require('../../js/shared/chartStyle.js');
  require('../../js/shared/graphSizing.js');
  require('../../js/shared/cartesianAxisPresentation.js');
  require('../../js/shared/publicationStyles.js');
  return window.Shared.publicationStyles;
}

// Build a config panel with the IDs that publicationStyles.js expects
function buildConfigPanel(type) {
  const pageId = `${type}Page`;
  let page = document.getElementById(pageId);
  if (!page) {
    page = document.createElement('div');
    page.id = pageId;
    document.body.appendChild(page);
  }
  let panel = page.querySelector('.config-panel');
  if (!panel) {
    panel = document.createElement('div');
    panel.className = 'config-panel';
    page.appendChild(panel);
  }
  return { page, panel };
}

const FONT_CONTROL_IDS = {
  venn: { inputId: 'fontsize', labelId: 'fontsizeVal' },
  box: { inputId: 'boxFontSize', labelId: 'boxFontSizeVal' },
  scatter: { inputId: 'scatterFontSize', labelId: 'scatterFontSizeVal' },
  pca: { inputId: 'pcaFontSize', labelId: 'pcaFontSizeVal' },
  line: { inputId: 'lineFontSize', labelId: 'lineFontSizeVal' },
  heatmap: { inputId: 'heatmapFontSize', labelId: 'heatmapFontSizeVal' },
  surface: { inputId: 'surfaceFontSize', labelId: 'surfaceFontSizeVal' },
  roc: { inputId: 'rocFontSize', labelId: 'rocFontSizeVal' },
  survival: { inputId: 'survivalFontSize', labelId: 'survivalFontSizeVal' },
  hist: { inputId: 'histFontSize', labelId: 'histFontSizeVal' },
  pie: { inputId: 'pieFontSize', labelId: 'pieFontSizeVal' }
};

function buildFontControl(type, initialValue = '12') {
  const descriptor = FONT_CONTROL_IDS[type];
  if (!descriptor) throw new Error(`Missing font control descriptor for ${type}`);
  const { page } = buildConfigPanel(type);
  const input = document.createElement('input');
  input.id = descriptor.inputId;
  input.type = 'range';
  input.min = '1';
  input.max = '48';
  input.value = initialValue;
  const label = document.createElement('output');
  label.id = descriptor.labelId;
  page.appendChild(input);
  page.appendChild(label);
  const events = [];
  input.addEventListener('input', () => events.push(`input:${input.value}`));
  input.addEventListener('change', () => events.push(`change:${input.value}`));
  return { input, label, events };
}

function readPath(obj, path) {
  return String(path).split('.').reduce((cursor, key) => (
    cursor && typeof cursor === 'object' ? cursor[key] : undefined
  ), obj);
}

// Minimal session / workspace / domControls scaffold
function buildMain(type, payloadOverrides = {}) {
  const basePayload = {
    type,
    config: {
      colorScheme: 'scientific',
      colorMode: 'individual',
      axis: {},
      showGrid: true,
      showFrame: true,
      fontSize: '12',
      significance: { color: '#000', thickness: 1 },
      summaryGlobalStyle: { color: '#000' },
      pointGlobalStyle: { size: 8, borderWidth: 1 },
      ...payloadOverrides
    }
  };

  const tab = {
    id: 'workspace-1', type, payload: JSON.parse(JSON.stringify(basePayload)),
    layoutState: {
      version: 1, graphView: { version: 1, mode: 'manual', zoomLevel: 1.5 },
      workspace: { tableFraction: 0.4 },
      svgBox: {
        style: { width: '450px', height: '450px' },
        dataset: {
          graphWidthPx: '300', graphHeightPx: '300',
          resizerBaseWidth: '300', resizerBaseHeight: '300',
          resizerDefaultWidth: '300', resizerDefaultHeight: '300',
          resizerZoom: '1.5', resizerZoomLevel: '1.5',
          resizerAspectLocked: 'true', resizerProportionalFontResize: 'true'
        }
      }
    }
  };

  window.Shared = window.Shared || {};
  window.Shared.colorSchemes = {
    applyToPayload: jest.fn((t, p, schemeId) => {
      const clone = JSON.parse(JSON.stringify(p));
      clone.config = clone.config || {};
      clone.config.colorScheme = schemeId;
      return clone;
    })
  };
  window.Shared.workspaceTabs = {
    resolveTabScopedRoot: jest.fn((t) => document.getElementById(`${t}Page`) || null),
    getSessionRecord: jest.fn(() => ({ generation: 7 }))
  };

  const session = {
    getActiveTab: jest.fn(() => tab),
    persistActiveTabState: jest.fn((_owner, options) => {
      options.captureReceipt.captured = true;
      options.captureReceipt.exactLayout = true;
    }),
    assignTabPayload: jest.fn((t, p) => { t.payload = JSON.parse(JSON.stringify(p)); }),
    markSessionDirty: jest.fn()
  };
  const workspace = {
    getPayload: jest.fn(() => JSON.parse(JSON.stringify(tab.payload))),
    createEmptyPayload: jest.fn(() => ({ type, config: {} })),
    captureEmptyPayloadTemplate: jest.fn(() => null),
    restoreEmptyPayloadTemplate: jest.fn()
  };
  const domControls = {
    applyWorkspacePayload: jest.fn(),
    ensureDefaultPayload: jest.fn(() => null),
    setWorkspaceDefaultPayload: jest.fn()
  };
  const components = { get: jest.fn(t => (t === type ? workspace : null)) };

  // The actual presentation transaction is independently exercised by its
  // shared transaction and mounted tests. This fixture observes the command's
  // prepared endpoints and receipt without simulating component hydration.
  const presentation = {
    captureOwner: jest.fn(owner => ({ tab: owner, payload: owner.payload, layout: owner.layoutState })),
    current: jest.fn(receipt => receipt?.tab === tab && receipt.payload === tab.payload && receipt.layout === tab.layoutState),
    commit: jest.fn((owner, payload, layout, options) => {
      if (!options.isCurrent()) return false;
      owner.payload = payload;
      owner.layoutState = layout;
      return true;
    }),
    record: jest.fn()
  };
  window.Shared.undoManager = { presentation };
  window.Main = { session, domControls, components };
  return { tab, session, workspace, domControls, presentation };
}

async function clickApplyButton(type) {
  const btn = document.querySelector(
    `button[data-publication-style-apply="1"][data-component-type="${type}"]`
  );
  if (!btn) throw new Error(`Apply button not found for type "${type}"`);
  btn.click();
  await Promise.resolve();
  await Promise.resolve();
}

function selectPublicationPreset(type, presetId) {
  const select = document.querySelector(
    `select[data-publication-style-select="1"][data-component-type="${type}"]`
  );
  if (!select) throw new Error(`Publication style select not found for type "${type}"`);
  select.value = presetId;
  select.dispatchEvent(new window.Event('change', { bubbles: true }));
}

// ─── init() ────────────────────────────────────────────────────────────────

describe('publicationStyles — init()', () => {
  let ps;

  beforeEach(() => {
    Object.keys({ venn: 1, box: 1, scatter: 1, pca: 1, line: 1, heatmap: 1,
      surface: 1, roc: 1, survival: 1, hist: 1, pie: 1 }).forEach(t => buildConfigPanel(t));
    ps = loadModule();
  });

  afterEach(() => { delete window.Main; });

  test('init() returns the namespace', () => {
    expect(ps.init()).toBe(ps);
  });

  test('init() is idempotent — calling twice does not throw', () => {
    expect(() => { ps.init(); ps.init(); }).not.toThrow();
  });

  test('init() renders apply buttons for all component types', () => {
    ps.init();
    const types = ['venn', 'box', 'scatter', 'pca', 'line', 'heatmap', 'surface', 'roc', 'survival', 'hist', 'pie'];
    types.forEach(type => {
      const btn = document.querySelector(
        `button[data-publication-style-apply="1"][data-component-type="${type}"]`
      );
      expect(btn).not.toBeNull();
    });
  });

  test('init() renders preset select for each type', () => {
    ps.init();
    const selects = document.querySelectorAll('select[data-publication-style-select="1"]');
    expect(selects.length).toBeGreaterThanOrEqual(11);
  });

  test('publication preset starts with a helpful prompt and Apply stays disabled until a choice', () => {
    buildMain('scatter');
    ps.init();
    const select = document.querySelector('select[data-publication-style-select="1"][data-component-type="scatter"]');
    const applyButton = document.querySelector('button[data-publication-style-apply="1"][data-component-type="scatter"]');

    expect(select.value).toBe('');
    expect(select.options[0].textContent).toBe('Choose a publisher style');
    expect(select.options[0].defaultSelected).toBe(true);
    expect(applyButton.disabled).toBe(true);

    const clonedFieldset = select.closest('[data-publication-style-fieldset="1"]').cloneNode(true);
    const clonedSelect = clonedFieldset.querySelector('select[data-publication-style-select="1"]');
    expect(clonedSelect.value).toBe('');
    document.body.appendChild(clonedFieldset);

    select.value = 'npg_single';
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
    expect(applyButton.disabled).toBe(false);

    clonedSelect.value = 'npg_single';
    clonedSelect.dispatchEvent(new window.Event('change', { bubbles: true }));
    expect(clonedSelect.title).toMatch(/Nature \/ NPG/i);
    expect(clonedFieldset.querySelector('button[data-publication-style-apply="1"]').disabled).toBe(false);
  });

  test('init() exposes the documented publisher style presets in stable order', () => {
    ps.init();
    const select = document.querySelector('select[data-publication-style-select="1"]');
    const options = Array.from(select.options)
      .filter(option => option.value)
      .map(option => ({ value: option.value, text: option.textContent }));
    expect(options.map(option => option.value)).toEqual([
      'npg_single',
      'npg_15col_120',
      'npg_15col_136',
      'npg_double',
      'science_1col',
      'science_2col',
      'science_3col',
      'cell_press_single',
      'plos_text',
      'plos_full',
      'jcb_max',
      'jcs_full',
      'embo_single',
      'embo_double',
      'jci_single',
      'jci_double'
    ]);
    expect(options.find(option => option.value === 'plos_text')?.text).toBe('Text column (132 mm)');
    expect(options.find(option => option.value === 'jci_double')?.text).toBe('Double column (180 mm)');
  });
});

// ─── Apply preset via DOM click — scatter ──────────────────────────────────

describe('publicationStyles — NPG single preset on scatter (via DOM click)', () => {
  let ps;
  let scaffold;

  beforeEach(() => {
    buildConfigPanel('scatter');
    ps = loadModule();
    ps.init();
    scaffold = buildMain('scatter');
    selectPublicationPreset('scatter', 'npg_single');
  });

  afterEach(() => { delete window.Main; });

  test('clicking Apply does not throw', async () => {
    await expect(clickApplyButton('scatter')).resolves.toBeUndefined();
  });

  test('tab payload is updated after Apply click', async () => {
    const before = JSON.stringify(scaffold.tab.payload);
    await clickApplyButton('scatter');
    const after = JSON.stringify(scaffold.tab.payload);
    // Payload must have changed (preset was applied)
    expect(after).not.toEqual(before);
  });

  test('NPG preset sets axis.color to #000000', async () => {
    await clickApplyButton('scatter');
    expect(scaffold.tab.payload.config?.axis?.color).toBe('#000000');
  });

  test('NPG preset sets showGrid to false', async () => {
    await clickApplyButton('scatter');
    expect(scaffold.tab.payload.config?.showGrid).toBe(false);
  });

  test('NPG preset sets showFrame to false', async () => {
    await clickApplyButton('scatter');
    expect(scaffold.tab.payload.config?.showFrame).toBe(false);
  });

  test('NPG preset forces a colorScheme string', async () => {
    await clickApplyButton('scatter');
    const cs = scaffold.tab.payload.config?.colorScheme;
    expect(typeof cs).toBe('string');
    expect(cs.length).toBeGreaterThan(0);
  });

  test('NPG preset sets a positive fontSize', async () => {
    await clickApplyButton('scatter');
    const fs = scaffold.tab.payload.config?.fontSize;
    expect(Number.isFinite(Number(fs))).toBe(true);
    expect(Number(fs)).toBeGreaterThan(0);
  });

  test('NPG preset plans font size and figure geometry without synthetic authoring events', async () => {
    const { input, events } = buildFontControl('scatter');
    await clickApplyButton('scatter');
    const { payload, layoutState } = scaffold.tab;
    expect(payload.config.fontSize).toBe('7');
    expect(input.value).toBe('12'); // The command does not mutate controls itself.
    expect(events).toEqual([]);
    expect(layoutState.svgBox.dataset).toMatchObject({
      fontBasePt: '7', fontDisplayPt: '7', resizerProportionalFontResize: 'false',
      resizerFontResizeBaseWidth: '336', resizerFontResizeBaseHeight: '300'
    });
    expect(layoutState.graphView).toMatchObject({ mode: 'manual', zoomLevel: 1 });
  });

  test('publication command prepares both endpoints for the initiating owner', async () => {
    const { tab, presentation } = scaffold;
    const beforePayload = tab.payload;
    const beforeLayout = tab.layoutState;
    await clickApplyButton('scatter');
    expect(presentation.commit).toHaveBeenCalledTimes(1);
    const [owner, payload, layout, options] = presentation.commit.mock.calls[0];
    expect(owner).toBe(tab);
    expect(options.receipt).toMatchObject({ tab, payload: beforePayload, layout: beforeLayout });
    expect(payload.meta.graphSizing.display).toMatchObject({ widthPx: 336, heightPx: 300, defaultWidthPx: 300, defaultHeightPx: 300 });
    expect(layout.svgBox.style).toMatchObject({ width: '336px', height: '300px' });
    expect(layout.workspace).toEqual(beforeLayout.workspace);
    expect(beforeLayout.svgBox.style.width).toBe('450px');
    expect(beforePayload.config.fontSize).toBe('12');
    expect(scaffold.domControls.applyWorkspacePayload).not.toHaveBeenCalled();
  });

  test('captures the live owner before patching a stale saved style snapshot', async () => {
    const liveGeometry = { pointSizing: { baseCategorySpanPx: 312, baseValueSpanPx: 264 } };
    scaffold.session.persistActiveTabState.mockImplementation((tab, options) => {
      options.captureReceipt.captured = true;
      options.captureReceipt.exactLayout = true;
      if (options.snapshotIntent?.captureLivePayload) {
        tab.payload.layout = { graphGeometry: liveGeometry };
        tab.payload.notes = { text: 'live note' };
      }
    });
    await clickApplyButton('scatter');
    expect(scaffold.session.persistActiveTabState).toHaveBeenCalledWith(scaffold.tab, expect.objectContaining({
      origin: 'lifecycle',
      snapshotIntent: expect.objectContaining({ captureLivePayload: true, allowSkipLivePayloadCapture: false })
    }));
    expect(scaffold.tab.payload.layout.graphGeometry).toEqual(liveGeometry);
    expect(scaffold.tab.payload.notes).toEqual({ text: 'live note' });
  });

  test('records exact history only after accepted owner presentation', async () => {
    const { tab, presentation } = scaffold;
    const beforePayload = tab.payload;
    const beforeLayout = tab.layoutState;
    let accept;
    presentation.commit.mockImplementation((owner, payload, layout) => new Promise(resolve => {
      accept = () => { owner.payload = payload; owner.layoutState = layout; resolve(true); };
    }));
    await clickApplyButton('scatter');
    expect(tab.payload).toBe(beforePayload);
    expect(tab.layoutState).toBe(beforeLayout);
    expect(presentation.record).not.toHaveBeenCalled();
    accept();
    await Promise.resolve();
    await Promise.resolve();
    expect(presentation.record).toHaveBeenCalledTimes(1);
    expect(presentation.record).toHaveBeenCalledWith(expect.objectContaining({
      tab, beforePayload, beforeLayout, afterPayload: tab.payload, afterLayout: tab.layoutState
    }));
    expect(scaffold.session.persistActiveTabState).toHaveBeenCalledTimes(1);
  });

  test('presentation edits neither capture nor rewrite defaults for other tabs', async () => {
    await clickApplyButton('scatter');
    expect(scaffold.domControls.ensureDefaultPayload).not.toHaveBeenCalled();
    expect(scaffold.domControls.setWorkspaceDefaultPayload).not.toHaveBeenCalled();
    expect(scaffold.workspace.captureEmptyPayloadTemplate).not.toHaveBeenCalled();
    expect(scaffold.workspace.restoreEmptyPayloadTemplate).not.toHaveBeenCalled();
  });

  test('uses captured live geometry rather than a stale saved snapshot', async () => {
    scaffold.tab.payload.layout = { graphGeometry: { pointSizing: { baseCategorySpanPx: 0 } } };
    scaffold.session.persistActiveTabState.mockImplementation((tab, options) => {
      tab.payload = { ...tab.payload, layout: { graphGeometry: { pointSizing: { baseCategorySpanPx: 312 } } } };
      options.captureReceipt.captured = true;
      options.captureReceipt.exactLayout = true;
    });
    await clickApplyButton('scatter');
    expect(scaffold.tab.payload.layout.graphGeometry.pointSizing.baseCategorySpanPx).toBe(312);
  });

  test('refused projection never falls back to direct DOM sizing or records history', async () => {
    const { tab, presentation } = scaffold;
    const before = tab.payload;
    const beforeLayout = tab.layoutState;
    const resize = jest.spyOn(window.Shared.graphSizing, 'applyPayloadSizingForType');
    presentation.commit.mockReturnValue(false);
    await clickApplyButton('scatter');
    expect(presentation.commit).toHaveBeenCalledTimes(1);
    expect(tab.payload).toBe(before);
    expect(tab.layoutState).toBe(beforeLayout);
    expect(resize).not.toHaveBeenCalled();
    expect(presentation.record).not.toHaveBeenCalled();
    expect(scaffold.session.assignTabPayload).not.toHaveBeenCalled();
  });

  test.each([false, true])('declines the command if live owner capture is unavailable (stored fallback: %s)', async captured => {
    scaffold.session.persistActiveTabState.mockImplementation((_tab, options) => {
      options.captureReceipt.captured = captured;
      options.captureReceipt.exactLayout = false;
    });
    const before = scaffold.tab.payload;
    await clickApplyButton('scatter');
    expect(scaffold.tab.payload).toBe(before);
    expect(scaffold.presentation.commit).not.toHaveBeenCalled();
    expect(scaffold.presentation.record).not.toHaveBeenCalled();
  });
});

describe('publicationStyles — canonical font-size persistence path', () => {
  const cases = [
    ['venn', 'style.fontsize'],
    ['box', 'config.fontSize'],
    ['scatter', 'config.fontSize'],
    ['pca', 'config.fontSize'],
    ['line', 'config.fontSize'],
    ['heatmap', 'config.fontSize'],
    ['surface', 'config.settings.fontSize'],
    ['roc', 'config.fontSize'],
    ['survival', 'config.fontSize'],
    ['hist', 'config.fontSize'],
    ['pie', 'config.fontSize']
  ];

  test.each(cases)('%s preset writes %s even when missing from the source payload', async (type, path) => {
    buildConfigPanel(type);
    buildFontControl(type);
    const ps = loadModule();
    ps.init();
    const scaffold = buildMain(type);
    scaffold.tab.payload = type === 'venn'
      ? { type, data: {}, style: {}, config: { colorScheme: 'scientific', axis: {} } }
      : { type, data: [], config: { colorScheme: 'scientific', axis: {} } };
    selectPublicationPreset(type, 'npg_single');

    await clickApplyButton(type);

    expect(readPath(scaffold.tab.payload, path)).toBe(['surface', 'heatmap'].includes(type) ? 7 : '7');
  });
});

// ─── Apply preset via DOM click — box (single format) ──────────────────────

describe('publicationStyles — NPG single preset on box/single (via DOM click)', () => {
  let ps;
  let scaffold;

  beforeEach(() => {
    buildConfigPanel('box');
    ps = loadModule();
    ps.init();
    scaffold = buildMain('box', {
      tableFormat: 'single',
      colors: ['#ff0000', '#00ff00'],
      borderColors: ['#ff0000', '#00ff00']
    });
    selectPublicationPreset('box', 'npg_single');
  });

  afterEach(() => { delete window.Main; });

  test('clicking Apply updates the box payload', async () => {
    const before = JSON.stringify(scaffold.tab.payload);
    await clickApplyButton('box');
    expect(JSON.stringify(scaffold.tab.payload)).not.toEqual(before);
  });

  test('single-format box: colorScheme is grayscale', async () => {
    await clickApplyButton('box');
    expect(scaffold.tab.payload.config?.colorScheme).toBe('grayscale');
  });

  test('single-format box: fill is #666666', async () => {
    await clickApplyButton('box');
    expect(scaffold.tab.payload.config?.fill).toBe('#666666');
  });

  test('single-format box: border is #000000', async () => {
    await clickApplyButton('box');
    expect(scaffold.tab.payload.config?.border).toBe('#000000');
  });

  test('single-format box: all colors set to gray fill', async () => {
    await clickApplyButton('box');
    const colors = scaffold.tab.payload.config?.colors;
    expect(Array.isArray(colors)).toBe(true);
    colors.forEach(c => expect(c).toBe('#666666'));
  });

  test('single-format box: colorMode is individual', async () => {
    await clickApplyButton('box');
    expect(scaffold.tab.payload.config?.colorMode).toBe('individual');
  });

  test.each([0.6, 1, 1.4])('single-format box: preserves user dataset spacing %s', async spacing => {
    scaffold.tab.payload.config.axis = { datasetSpacing: { x: spacing }, datasetSpacingX: spacing };
    await clickApplyButton('box');
    expect(scaffold.tab.payload.config?.axis?.datasetSpacing?.x).toBe(spacing);
    expect(scaffold.tab.payload.config?.axis?.datasetSpacingX).toBe(spacing);
  });

  test('single-values box: publication style keeps point sizing in explicit auto mode', async () => {
    scaffold.tab.payload.config.graphType = 'strip';
    scaffold.tab.payload.config.pointGlobalStyle = { size: 8, borderWidth: 1 };
    await clickApplyButton('box');
    expect(scaffold.tab.payload.config?.pointGlobalStyle?.size).toBeUndefined();
    expect(scaffold.tab.payload.config?.pointGlobalStyle?.sizeMode).toBe('auto');
  });
});

// ─── Apply preset via DOM click — box (grouped format) ─────────────────────

describe('publicationStyles — NPG single preset on box/grouped (via DOM click)', () => {
  let ps;
  let scaffold;

  beforeEach(() => {
    buildConfigPanel('box');
    ps = loadModule();
    ps.init();
    scaffold = buildMain('box', { tableFormat: 'grouped' });
    selectPublicationPreset('box', 'npg_single');
  });

  afterEach(() => { delete window.Main; });

  test('grouped-format box: colorScheme is colorblind', async () => {
    await clickApplyButton('box');
    expect(scaffold.tab.payload.config?.colorScheme).toBe('colorblind');
  });
});


// ─── Non-NPG publisher presets ─────────────────────────────────────────────

describe('publicationStyles — documented publisher presets', () => {
  let ps;
  let scaffold;

  beforeEach(() => {
    buildConfigPanel('scatter');
    ps = loadModule();
    ps.init();
    scaffold = buildMain('scatter');
  });

  afterEach(() => { delete window.Main; });

  test.each(['plos_text', 'plos_full'])(
    'PLOS %s preset applies 8 pt text and 0.2 mm axis width',
    async (presetId) => {
      selectPublicationPreset('scatter', presetId);
      await clickApplyButton('scatter');

      expect(scaffold.tab.payload.config?.fontSize).toBe('8');
      expect(scaffold.tab.payload.config?.axis?.strokeWidth).toBeCloseTo(0.756, 3);
    }
  );

  test('Science one-column preset applies the documented 57 mm width', async () => {
    selectPublicationPreset('scatter', 'science_1col');
    await clickApplyButton('scatter');
    const sizing = scaffold.tab.payload.meta.graphSizing;
    expect(sizing.display.widthPx).toBe(215);
    expect(sizing.display.heightPx).toBe(192);
    expect(sizing).not.toHaveProperty('export');
  });

  test('JCI double-column preset respects the 8 pt Helvetica/Arial typography rule', async () => {
    selectPublicationPreset('scatter', 'jci_double');
    await clickApplyButton('scatter');

    expect(scaffold.tab.payload.config?.fontSize).toBe('8');
    expect(scaffold.tab.payload.config?.axis?.color).toBe('#000000');
    expect(scaffold.tab.payload.config?.showGrid).toBe(false);
  });

  test.each([
    ['npg_single', 0.3647540984, 0.25], ['npg_15col_120', 0.4918032787, 0.25],
    ['npg_15col_136', 0.5573770492, 0.25], ['npg_double', 0.75, 0.25],
    ['science_1col', 0.5, 0.5], ['science_2col', 0.5, 0.5], ['science_3col', 0.75, 0.5],
    ['cell_press_single', 0.5, 0.5], ['jcb_max', 0.75, 0.5], ['jcs_full', 0.75, 0.5],
    ['embo_single', 0.3625, 0.3], ['embo_double', 0.75, 0.3],
    ['jci_single', 0.5, 0.5], ['jci_double', 0.75, 0.5]
  ])(
    '%s scales axis weight with print width, within its stroke policy',
    async (presetId, expectedPt, minimumPt) => {
      selectPublicationPreset('scatter', presetId);
      await clickApplyButton('scatter');
      const points = scaffold.tab.payload.config.axis.strokeWidth * 72 / 96;
      expect(points).toBeCloseTo(expectedPt, 8);
      expect(points).toBeGreaterThanOrEqual(minimumPt);
      expect(points).toBeLessThanOrEqual(0.75);
    }
  );

  test('unsourced numerical limits are identified as application choices in hover help', () => {
    selectPublicationPreset('scatter', 'science_3col');
    const select = document.querySelector('[data-publication-style-select="1"][data-component-type="scatter"]');
    expect(select.title).toMatch(/Graphitix 0.5-0.75 pt; no verified publisher range/);
    selectPublicationPreset('scatter', 'embo_double');
    expect(select.title).toMatch(/minimum 0.3 pt.*Graphitix maximum 0.75 pt/);
  });


  test('Nature/NPG variants are grouped and explained as width variants, not separate visual styles', () => {
    const select = document.querySelector(
      'select[data-publication-style-select="1"][data-component-type="scatter"]'
    );

    expect(select.querySelector('optgroup[label="Nature / NPG — choose final width"]')).not.toBeNull();
    expect(select.closest('[data-publication-style-fieldset="1"]')
      .querySelector('[data-publication-style-hint="1"]')).toBeNull();
    expect(select.title).toBe('');
    expect(select.querySelector('option[value="npg_double"]').title)
      .toMatch(/183 mm double column/i);

    select.value = 'npg_single';
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
    expect(select.title).toMatch(/Nature \/ NPG/i);
    expect(select.title).toMatch(/89 mm single column/i);
    expect(select.title).toMatch(/Arial\/Helvetica, 7 pt/i);

    select.value = 'npg_double';
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
    expect(select.title).toMatch(/Nature \/ NPG/i);
    expect(select.title).toMatch(/183 mm double column/i);
    expect(select.title).toMatch(/0\.25-1 pt strokes/i);

    select.value = 'science_1col';
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
    expect(select.title).toMatch(/Science \/ AAAS/i);
  });
});

// ─── Apply button when no active tab for that type ─────────────────────────

describe('publicationStyles — mismatched type does not modify payload', () => {
  let ps;
  let scaffold;

  beforeEach(() => {
    buildConfigPanel('scatter');
    buildConfigPanel('box');
    ps = loadModule();
    ps.init();
    // Active tab is scatter but we click box button
    scaffold = buildMain('scatter');
  });

  afterEach(() => { delete window.Main; });

  test('box Apply does not update scatter payload', async () => {
    const before = JSON.stringify(scaffold.tab.payload);
    // click box button — type mismatch → should be a no-op
    const boxBtn = document.querySelector(
      'button[data-publication-style-apply="1"][data-component-type="box"]'
    );
    selectPublicationPreset('box', 'npg_single');
    expect(boxBtn).not.toBeNull();
    await clickApplyButton('box');
    expect(JSON.stringify(scaffold.tab.payload)).toEqual(before);
  });
});
