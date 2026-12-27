(function() {
  "use strict";

  const Main = window.Main = window.Main || {};
  const Shared = window.Shared = window.Shared || {};
  const debug = (message, payload) => {
    if(typeof Shared.debug === 'function'){
      Shared.debug(message, payload);
      return;
    }
    if(typeof Shared.isDebugEnabled === 'function' && !Shared.isDebugEnabled()){
      return;
    }
    if(typeof console !== 'undefined' && typeof console.debug === 'function'){
      if(typeof payload === 'undefined'){
        console.debug(message);
      }else{
        console.debug(message, payload);
      }
    }
  };

  debug("Debug: main.js loaded");
  const chartStyle = Shared.chartStyle = Shared.chartStyle || {};
  if (typeof chartStyle.renderFontSizeLabel !== 'function') {
    chartStyle.renderFontSizeLabel = function fallbackFontLabel(options) {
      const opts = options || {};
      const info = opts.fontInfo || {};
      const displayPt = Number.isFinite(info.displayPt) ? info.displayPt
        : Number.isFinite(info.scaledPt) ? info.scaledPt
        : Number.isFinite(info.pt) ? info.pt
        : Number(opts.pt);
      const pxValue = Number.isFinite(info.scaledPx) ? info.scaledPx
        : (Number.isFinite(displayPt) ? displayPt * (96 / 72) : Number(opts.scaledPx));
      const roundedPt = Number.isFinite(displayPt) ? Math.round(displayPt * 10) / 10 : displayPt;
      const roundedPx = Number.isFinite(pxValue) ? Math.round(pxValue) : pxValue;
      if (opts.element) {
        const label = (Number.isFinite(roundedPt) && Number.isFinite(roundedPx))
          ? `${roundedPt} pt (${roundedPx}px)`
          : (Number.isFinite(roundedPt) ? `${roundedPt} pt` : (Number.isFinite(roundedPx) ? `${roundedPx}px` : ''));
        opts.element.textContent = label;
      }
      if (opts.input && Number.isFinite(displayPt)) {
        try {
          opts.input.value = String(displayPt);
        } catch (assignErr) {
          console.error('chartStyle.renderFontSizeLabel fallback input sync error', assignErr);
        }
      }
      debug('Debug: chartStyle.renderFontSizeLabel fallback used', {
        hasElement: !!opts.element,
        hasInput: !!opts.input,
        displayPt: displayPt,
        scaledPx: pxValue
      });
    };
  }

  if ((!Main.bootstrap || typeof Main.bootstrap.init !== 'function') && typeof require === 'function') {
    try {
      require('./main/bootstrap.js');
      debug('Debug: main.js bootstrap fallback required via Node');
    } catch (err) {
      debug('Debug: main.js bootstrap fallback require failed', { err });
    }
  }
  if ((!Main.tabs || typeof Main.tabs.createManager !== 'function') && typeof require === 'function') {
    try {
      require('./main/tabs/render.js');
      require('./main/tabs/gallery.js');
      require('./main/tabs/unsavedPrompt.js');
      require('./main/tabs/duplicatePrompt.js');
      require('./main/tabs.js');
      debug('Debug: main.js tabs fallback required via Node (helpers + manager)');
    } catch (err) {
      debug('Debug: main.js tabs fallback require failed', { err });
    }
  }
  if ((!Main.desktopCommands || typeof Main.desktopCommands.init !== 'function') && typeof require === 'function') {
    try {
      require('./main/desktopCommands.js');
      debug('Debug: main.js desktop commands fallback required via Node');
    } catch (err) {
      debug('Debug: main.js desktop commands fallback require failed', { err });
    }
  }
  if (!Main.bootstrap || typeof Main.bootstrap.init !== 'function') {
    const message = 'main.js requires Main.bootstrap.init to be available.';
    console.error(message);
    throw new Error(message);
  }
  if (!Main.tabs || typeof Main.tabs.createManager !== 'function') {
    const message = 'main.js requires Main.tabs.createManager to be available.';
    console.error(message);
    throw new Error(message);
  }

  const bootstrap = Main.bootstrap.init(Main);
  debug('Debug: main.js bootstrap context resolved', {
    hasSession: !!bootstrap?.session,
    hasPreviews: !!bootstrap?.previews,
    domReady: !!bootstrap?.dom
  });

  (function scheduleGraphArchivePreload() {
    const preload = Shared?.graphArchive?.preload;
    if (typeof preload !== 'function') {
      return;
    }
    const runner = () => {
      preload().then(ok => {
        debug('Debug: graph archive preload complete', { ok });
      }).catch(err => {
        debug('Debug: graph archive preload failed', { error: err?.message || String(err) });
      });
    };
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(() => runner(), { timeout: 2000 });
      return;
    }
    window.setTimeout(() => runner(), 500);
  })();

  const MainComponents = Main.components || {};
  const MainSession = bootstrap.session;
  const MainPreviews = bootstrap.previews;
  const MainDomControls = bootstrap.domControls;
  const MainSessionActions = bootstrap.sessionActions;
  const MainDocumentState = Main.documentState || null;
  const MainTabDrag = bootstrap.tabDrag;
  const WORKSPACES = bootstrap.workspaces;
  const GRAPH_TYPES = bootstrap.graphTypes || [];
  const GRAPH_VARIANTS = bootstrap.graphVariants || [];
  const dom = bootstrap.dom;
  const workspaceState = bootstrap.workspaceState;
  const withSessionContext = bootstrap.withSessionContext;
  Main.prismDocuments?.init?.({ session: MainSession, workspaceState });
  const WELCOME_DATA_COMPONENTS = ['box', 'scatter', 'line', 'hist', 'heatmap', 'pca', 'pie', 'roc', 'survival', 'surface'];
  const WELCOME_FILE_TYPES = [{
    description: 'Graphitix, Prism, CSV, TSV, Excel, or ODS files',
    accept: {
      'application/zip': ['.graph'],
      'application/octet-stream': ['.prism', '.pzfx'],
      'text/csv': ['.csv'],
      'text/tab-separated-values': ['.tsv'],
      'application/vnd.ms-excel': ['.xls'],
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
      'application/vnd.oasis.opendocument.spreadsheet': ['.ods']
    }
  }];

  const requiredSessionHelpers = [
    'getActiveTab',
    'persistActiveTabState',
    'applySessionData',
    'createTab'
  ];
  const missingSessionHelpers = requiredSessionHelpers.filter(name => typeof MainSession[name] !== 'function');
  if (missingSessionHelpers.length) {
    const message = `main.js requires session helpers: ${missingSessionHelpers.join(', ')}`;
    console.error(message);
    throw new Error(message);
  }
  debug('Debug: main.js session helpers verified', { helpers: requiredSessionHelpers });

  const scheduleDrawBoxplot = typeof MainComponents.scheduleDrawBoxplot === 'function'
    ? MainComponents.scheduleDrawBoxplot
    : () => debug('Debug: main scheduler fallback used', { type: 'boxplot' });
  const scheduleDrawScatter = typeof MainComponents.scheduleDrawScatter === 'function'
    ? MainComponents.scheduleDrawScatter
    : () => debug('Debug: main scheduler fallback used', { type: 'scatter' });
  const scheduleDrawPca = typeof MainComponents.scheduleDrawPca === 'function'
    ? MainComponents.scheduleDrawPca
    : () => debug('Debug: main scheduler fallback used', { type: 'pca' });
  const scheduleDrawLine = typeof MainComponents.scheduleDrawLine === 'function'
    ? MainComponents.scheduleDrawLine
    : () => debug('Debug: main scheduler fallback used', { type: 'line' });
  const scheduleDrawHeatmap = typeof MainComponents.scheduleDrawHeatmap === 'function'
    ? MainComponents.scheduleDrawHeatmap
    : () => debug('Debug: main scheduler fallback used', { type: 'heatmap' });
  const scheduleDrawHist = typeof MainComponents.scheduleDrawHist === 'function'
    ? MainComponents.scheduleDrawHist
    : () => debug('Debug: main scheduler fallback used', { type: 'hist' });
  const scheduleDrawPie = typeof MainComponents.scheduleDrawPie === 'function'
    ? MainComponents.scheduleDrawPie
    : () => debug('Debug: main scheduler fallback used', { type: 'pie' });
  const scheduleDrawSurvival = typeof MainComponents.scheduleDrawSurvival === 'function'
    ? MainComponents.scheduleDrawSurvival
    : () => debug('Debug: main scheduler fallback used', { type: 'survival' });

  // Shared color palette
  const palette = Shared.palette = Shared.palette || {};
  const DEFAULT_SCATTER_COLORS = typeof palette.ensureDefaultScatterColors === 'function'
    ? palette.ensureDefaultScatterColors()
    : (Array.isArray(palette.DEFAULT_SCATTER_COLORS) && palette.DEFAULT_SCATTER_COLORS.length
      ? palette.DEFAULT_SCATTER_COLORS
      : (Array.isArray(window.DEFAULT_SCATTER_COLORS) ? window.DEFAULT_SCATTER_COLORS : []));
  window.DEFAULT_SCATTER_COLORS = DEFAULT_SCATTER_COLORS;

  // Color picker fallback
  function attachColorPickerNear(el) {
    if (window.Shared?.attachColorPickerNear) window.Shared.attachColorPickerNear(el);
  }
  window.attachColorPickerNear = attachColorPickerNear;

  // Initialize color overlay
  (function initColorOverlay() {
    if (window.Shared?.initColorPickerOverlay) {
      const overlay = window.Shared.initColorPickerOverlay();
      document.querySelectorAll('input[type="color"]').forEach(el => {
        if (el !== overlay) attachColorPickerNear(el);
      });
      debug('Debug: color overlay initialized', { overlay: !!overlay });
    }
  })();

  // Fallback for jQuery-like selector
  const fallbackDollar = (selector) => {
    const el = document.querySelector(selector);
    debug('Debug: fallback $ helper used', { selector, found: !!el });
    return el;
  };
  const hasCustomDollar = typeof window.$ === 'function' && !(window.$.fn?.jquery);

  if (!hasCustomDollar) {
    window.$ = fallbackDollar;
    debug('Debug: window.$ fallback installed');
  }

  if (typeof Shared.makeEditable === 'function') {
    window.makeEditable = Shared.makeEditable;
    debug('Debug: main linked Shared.makeEditable', { hasShared: true }); // Debug: shared makeEditable bridge
  }
  if (typeof Shared.autoResizeSvg === 'function') {
    window.autoResizeSvg = Shared.autoResizeSvg;
    debug('Debug: main linked Shared.autoResizeSvg', { hasShared: true }); // Debug: shared autoResize bridge
  }
  if (typeof Shared.serializeCleanSVG === 'function') {
    window.serializeCleanSVG = Shared.serializeCleanSVG;
    debug('Debug: main linked Shared.serializeCleanSVG', { hasShared: true }); // Debug: shared serialize bridge
  }

  // Workspace layout state and configuration
  if (typeof chartStyle.onProportionalFontResizeChange === 'function') {
    chartStyle.onProportionalFontResizeChange((enabled, origin, details) => {
      const scopeId = details?.scopeId || null;
      const normalizedScope = scopeId && scopeId.endsWith('-scope') ? scopeId.replace(/-scope$/, '') : scopeId;
      debug('Debug: main proportional font resize broadcast', {
        enabled,
        origin,
        scope: normalizedScope || 'global'
      });
      const scopeHandlers = {
        vennGraphPanel: () => { try { window.Components?.venn?.draw?.(); } catch (err) { console.error('main proportional font resize venn redraw error', err); } },
        boxGraphPanel: () => { try { scheduleDrawBoxplot(); } catch (err) { console.error('main proportional font resize box redraw error', err); } },
        scatterGraphPanel: () => { try { scheduleDrawScatter(); } catch (err) { console.error('main proportional font resize scatter redraw error', err); } },
        pcaGraphPanel: () => { try { scheduleDrawPca(); } catch (err) { console.error('main proportional font resize pca redraw error', err); } },
        lineGraphPanel: () => { try { scheduleDrawLine(); } catch (err) { console.error('main proportional font resize line redraw error', err); } },
        heatmapGraphPanel: () => { try { scheduleDrawHeatmap(); } catch (err) { console.error('main proportional font resize heatmap redraw error', err); } },
        histGraphPanel: () => { try { scheduleDrawHist(); } catch (err) { console.error('main proportional font resize hist redraw error', err); } },
        pieGraphPanel: () => { try { scheduleDrawPie(); } catch (err) { console.error('main proportional font resize pie redraw error', err); } },
        survivalGraphPanel: () => { try { scheduleDrawSurvival(); } catch (err) { console.error('main proportional font resize survival redraw error', err); } },
        rocGraphPanel: () => {
          try {
            if (window.Components?.roc?.draw) {
              window.Components.roc.draw();
            }
          } catch (err) { console.error('main proportional font resize roc redraw error', err); }
        }
      };
      if (normalizedScope && scopeHandlers[normalizedScope]) {
        scopeHandlers[normalizedScope]();
      } else {
        Object.keys(scopeHandlers).forEach(key => {
          try {
            scopeHandlers[key]();
          } catch (err) {
            console.error('main proportional font resize handler error', err);
          }
        });
      }
    }, { origin: 'main-font-resize-listener' });
  } else {
    debug('Debug: main proportional font resize setup skipped', {
      hasOnChange: typeof chartStyle.onProportionalFontResizeChange === 'function',
      hasSetter: typeof chartStyle.setProportionalFontResize === 'function'
    });
  }

  const tabsManager = Main.tabs.createManager({
    session: MainSession,
    previews: MainPreviews,
    domControls: MainDomControls,
    tabDrag: MainTabDrag,
    workspaces: WORKSPACES,
    graphTypes: bootstrap.graphTypes,
    graphVariants: GRAPH_VARIANTS,
    sessionFileTypes: bootstrap.sessionFileTypes,
    dom,
    workspaceState,
    withSessionContext
  });
  debug('Debug: main.js tabs manager ready', { hasManager: !!tabsManager });

  const { initializeWorkspace } = tabsManager;

  const styleSyncApi = Main.styleSync && typeof Main.styleSync.init === 'function'
    ? Main.styleSync.init({
      session: MainSession,
      workspaceState,
      workspaces: WORKSPACES,
      domControls: MainDomControls,
      previews: MainPreviews,
      dom,
      renderTabs: typeof tabsManager.renderTabs === 'function' ? () => tabsManager.renderTabs() : null
    })
    : null;
  if (!styleSyncApi) {
    debug('Debug: styleSync init skipped or unavailable');
  }

  const colorSchemesApi = Shared.colorSchemes && typeof Shared.colorSchemes.init === 'function'
    ? Shared.colorSchemes.init({
      session: MainSession,
      workspaceState,
      workspaces: WORKSPACES,
      domControls: MainDomControls,
      components: MainComponents
    })
    : null;
  if (!colorSchemesApi) {
    debug('Debug: color schemes init skipped or unavailable');
  }

  const publicationStylesApi = Shared.publicationStyles && typeof Shared.publicationStyles.init === 'function'
    ? Shared.publicationStyles.init({
      session: MainSession,
      workspaceState,
      workspaces: WORKSPACES,
      domControls: MainDomControls,
      components: MainComponents
    })
    : null;
  if (!publicationStylesApi) {
    debug('Debug: publication styles init skipped or unavailable');
  }

  const getSessionActionsContext = () => tabsManager.getSessionActionsContext();

  function reportSessionSaveFailure(result) {
    if (result?.status !== 'error' || typeof window.alert !== 'function') {
      return;
    }
    const fileName = result.fileName || workspaceState?.sessionFileName || 'the current graph';
    const detail = result.reason === 'existing-file-write-permission-denied'
      ? `The browser did not grant write access to ${fileName}. Your changes remain unsaved.`
      : result.reason === 'existing-file-handle-unavailable'
        ? `The browser opened ${fileName} for reading only. Use Save As and select the original file to save your changes.`
        : result.reason === 'existing-file-target-mismatch'
          ? `The current save target does not belong to this tab. Your changes remain unsaved.`
          : `Graphitix could not save ${fileName}. Your changes remain unsaved.`;
    window.alert(detail);
  }

  async function handleSessionSaveClick(options) {
    const rawOptions = (options && typeof options === 'object' && typeof options.preventDefault !== 'function')
      ? options
      : {};
    try {
      const result = await MainSessionActions.handleSessionSaveClick(getSessionActionsContext(), rawOptions);
      reportSessionSaveFailure(result);
      return result;
    } catch (err) {
      console.error('Graphitix save failed', { message: err?.message || String(err) });
      reportSessionSaveFailure({ status: 'error', reason: 'save-failed' });
      return { status: 'error', error: err };
    }
  }

  async function handleSessionLoadClick(options) {
    return MainSessionActions.handleSessionLoadClick(getSessionActionsContext(), options);
  }

  Main.fileActions = Object.freeze({
    save: () => handleSessionSaveClick({ reason: 'component-file-action-save' }),
    saveAs: () => handleSessionSaveClick({ reason: 'component-file-action-save-as', forcePicker: true }),
    open: () => handleSessionLoadClick({ reason: 'component-file-action-open' })
  });

  function handleSessionInputChange(event) {
    MainSessionActions.handleSessionInputChange(getSessionActionsContext(), event);
  }

  function getOpenWorkspaceGraphTabCount() {
    if (!Array.isArray(workspaceState?.tabs)) {
      return 0;
    }
    return workspaceState.tabs.filter(tab => tab && !tab.isWelcome && typeof tab.type === 'string' && tab.type.length > 0).length;
  }

  function hasWelcomeOpenModePrompt() {
    return !!dom?.welcomeOpenModePrompt
      && !!dom?.welcomeOpenModeAdd
      && !!dom?.welcomeOpenModeReplace
      && !!dom?.welcomeOpenModeCancel;
  }

  function fallbackWelcomeOpenModePrompt() {
    if (typeof window.confirm !== 'function') {
      return 'replace';
    }
    const addToCurrent = window.confirm('Add tabs from the opened file to your current tabs? Click "Cancel" to choose replace.');
    if (addToCurrent) {
      return 'append';
    }
    const replaceCurrent = window.confirm('Replace current tabs with the opened file? Click "Cancel" to abort opening.');
    return replaceCurrent ? 'replace' : null;
  }

  function showWelcomeOpenModePrompt(options = {}) {
    if (!hasWelcomeOpenModePrompt()) {
      return Promise.resolve(fallbackWelcomeOpenModePrompt());
    }
    const prompt = dom.welcomeOpenModePrompt;
    const title = dom.welcomeOpenModeTitle;
    const message = dom.welcomeOpenModeMessage;
    const addBtn = dom.welcomeOpenModeAdd;
    const replaceBtn = dom.welcomeOpenModeReplace;
    const cancelBtn = dom.welcomeOpenModeCancel;
    if (title) {
      title.textContent = options.title || 'How should this file be opened?';
    }
    if (message) {
      message.textContent = options.message || 'You already have tabs open. Add file tabs to your current workspace, or replace the current tabs.';
    }
    return new Promise(resolve => {
      let settled = false;
      const modal = Shared.modalLifecycle;
      const cleanup = () => {
        if (modal?.isOpen?.(prompt)) {
          modal.close(prompt);
        } else {
          prompt.setAttribute('hidden', 'hidden');
        }
        addBtn.removeEventListener('click', onAdd);
        replaceBtn.removeEventListener('click', onReplace);
        cancelBtn.removeEventListener('click', onCancel);
      };
      const finish = mode => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        resolve(mode || null);
      };
      const onAdd = () => finish('append');
      const onReplace = () => finish('replace');
      const onCancel = () => finish(null);
      addBtn.addEventListener('click', onAdd);
      replaceBtn.addEventListener('click', onReplace);
      cancelBtn.addEventListener('click', onCancel);
      if (modal?.open) {
        modal.open(prompt, {
          initialFocus: addBtn,
          returnFocus: () => document.querySelector('.workspace-tab[aria-selected="true"]')
            || dom.welcomeFileDropZone,
          onEscape: () => finish(null)
        });
      } else {
        prompt.removeAttribute('hidden');
        addBtn.focus?.();
      }
    });
  }

  function hasWelcomeReplaceUnsavedPrompt() {
    return !!dom?.welcomeReplaceUnsavedPrompt
      && !!dom?.welcomeReplaceUnsavedSave
      && !!dom?.welcomeReplaceUnsavedDiscard
      && !!dom?.welcomeReplaceUnsavedCancel;
  }

  function fallbackWelcomeReplaceUnsavedPrompt() {
    if (typeof window.confirm !== 'function') {
      return 'cancel';
    }
    const shouldSave = window.confirm('Current workspace has unsaved changes. Save before replacing?');
    if (shouldSave) {
      return 'save';
    }
    const replaceWithoutSaving = window.confirm('Replace current tabs without saving? Click "Cancel" to abort.');
    return replaceWithoutSaving ? 'discard' : 'cancel';
  }

  function showWelcomeReplaceUnsavedPrompt(options = {}) {
    if (!hasWelcomeReplaceUnsavedPrompt()) {
      return Promise.resolve(fallbackWelcomeReplaceUnsavedPrompt());
    }
    const prompt = dom.welcomeReplaceUnsavedPrompt;
    const title = dom.welcomeReplaceUnsavedTitle;
    const message = dom.welcomeReplaceUnsavedMessage;
    const saveBtn = dom.welcomeReplaceUnsavedSave;
    const discardBtn = dom.welcomeReplaceUnsavedDiscard;
    const cancelBtn = dom.welcomeReplaceUnsavedCancel;
    if (title) {
      title.textContent = options.title || 'Save before replacing?';
    }
    if (message) {
      message.textContent = options.message || 'Current workspace has unsaved changes. Save it before replacing tabs?';
    }
    return new Promise(resolve => {
      let settled = false;
      const modal = Shared.modalLifecycle;
      const cleanup = () => {
        if (modal?.isOpen?.(prompt)) {
          modal.close(prompt);
        } else {
          prompt.setAttribute('hidden', 'hidden');
        }
        saveBtn.removeEventListener('click', onSave);
        discardBtn.removeEventListener('click', onDiscard);
        cancelBtn.removeEventListener('click', onCancel);
      };
      const finish = mode => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        resolve(mode || 'cancel');
      };
      const onSave = () => finish('save');
      const onDiscard = () => finish('discard');
      const onCancel = () => finish('cancel');
      saveBtn.addEventListener('click', onSave);
      discardBtn.addEventListener('click', onDiscard);
      cancelBtn.addEventListener('click', onCancel);
      if (modal?.open) {
        modal.open(prompt, {
          initialFocus: saveBtn,
          returnFocus: () => document.querySelector('.workspace-tab[aria-selected="true"]')
            || dom.welcomeFileDropZone,
          onEscape: () => finish('cancel')
        });
      } else {
        prompt.removeAttribute('hidden');
        saveBtn.focus?.();
      }
    });
  }

  async function prepareWelcomeGraphLoadPlan() {
    const tabCount = getOpenWorkspaceGraphTabCount();
    let loadMode = 'replace';
    if (tabCount > 0) {
      loadMode = await showWelcomeOpenModePrompt({
        message: 'You already have tabs open. Add file tabs to your current workspace, or replace the current tabs.'
      });
      debug('Debug: welcome open mode decision', { tabCount, loadMode: loadMode || null });
      if (!loadMode) {
        return { proceed: false, loadMode: null };
      }
    }
    if (loadMode !== 'replace') {
      return { proceed: true, loadMode };
    }
    const context = getSessionActionsContext();
    if (!MainSessionActions.shouldWarnBeforeUnload(context)) {
      return { proceed: true, loadMode };
    }
    const unsavedChoice = await showWelcomeReplaceUnsavedPrompt({
      message: 'Current workspace has unsaved changes. Save it before replacing tabs?'
    });
    debug('Debug: welcome replace unsaved decision', { unsavedChoice: unsavedChoice || null });
    if (unsavedChoice === 'cancel') {
      return { proceed: false, loadMode: null };
    }
    if (unsavedChoice === 'save') {
      const saveResult = await handleSessionSaveClick({
        reason: 'welcome-open-before-replace-save'
      });
      const saveStatus = saveResult?.status || null;
      if (saveStatus !== 'saved' && saveStatus !== 'downloaded') {
        debug('Debug: welcome replace pre-save cancelled', { saveStatus });
        return { proceed: false, loadMode: null };
      }
    }
    return { proceed: true, loadMode };
  }

  async function importGraphFileFromWelcome(file, meta = {}) {
    if (!file) {
      debug('Debug: welcome graph import skipped', { reason: 'no-file' });
      return false;
    }
    try {
      await MainSessionActions.loadWorkspaceFile(getSessionActionsContext(), file, {
        reason: 'welcome-graph-load',
        fileHandle: meta.fileHandle || null,
        fileName: meta.fileName || file.name || '',
        loadMode: meta.loadMode === 'append' ? 'append' : 'replace'
      });
      debug('Debug: welcome graph imported', {
        fileName: meta.fileName || file.name || null,
        loadMode: meta.loadMode === 'append' ? 'append' : 'replace'
      });
      return true;
    } catch (err) {
      console.error('welcome graph import error', err);
      return false;
    }
  }

  function getFileExtension(file) {
    const name = String(file?.name || '').trim();
    const match = name.match(/\.([^.]+)$/);
    return match ? match[1].toLowerCase() : '';
  }

  function getWelcomeGraphLabel(type) {
    return GRAPH_TYPES.find(item => item.type === type)?.label || WORKSPACES[type]?.tabLabel || type;
  }

  function hasWelcomeDataImportPrompt() {
    return !!dom?.welcomeDataImportPrompt
      && !!dom?.welcomeDataImportComponent
      && !!dom?.welcomeDataImportComponentButton
      && !!dom?.welcomeDataImportComponentMenu
      && !!dom?.welcomeDataImportStartColumn
      && !!dom?.welcomeDataImportTranspose
      && !!dom?.welcomeDataImportFirstRow
      && !!dom?.welcomeDataImportOpen
      && !!dom?.welcomeDataImportCancel;
  }

  function getWelcomeImportPositiveIndex(input) {
    const value = Number.parseInt(input?.value, 10);
    return Number.isFinite(value) && value > 0 ? value : 1;
  }

  function getWelcomeDataImportOptions() {
    const component = dom.welcomeDataImportComponent?.value || 'box';
    return {
      component,
      delimiter: dom.welcomeDataImportDelimiter?.value || 'auto',
      sheetName: dom.welcomeDataImportSheet?.value || '',
      sourceStartRow: getWelcomeImportPositiveIndex(dom.welcomeDataImportStartRow),
      sourceStartColumn: getWelcomeImportPositiveIndex(dom.welcomeDataImportStartColumn),
      firstRowIsTitles: dom.welcomeDataImportFirstRow?.checked !== false,
      trimCells: dom.welcomeDataImportTrim?.checked !== false,
      transposeData: dom.welcomeDataImportTranspose?.checked === true,
      targetFirstRowIsHeader: component !== 'survival'
    };
  }

  function getWelcomeGraphDefinition(type) {
    return GRAPH_TYPES.find(item => item.type === type) || null;
  }

  function setWelcomeComponentPickerOpen(open) {
    const button = dom.welcomeDataImportComponentButton;
    const menu = dom.welcomeDataImportComponentMenu;
    if (!button || !menu) return;
    const nextOpen = !!open;
    button.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
    menu.hidden = !nextOpen;
  }

  function syncWelcomeComponentPicker(type) {
    const select = dom.welcomeDataImportComponent;
    const button = dom.welcomeDataImportComponentButton;
    const icon = dom.welcomeDataImportComponentButtonIcon;
    const label = dom.welcomeDataImportComponentButtonLabel;
    const menu = dom.welcomeDataImportComponentMenu;
    if (!select) return;
    const resolved = WELCOME_DATA_COMPONENTS.includes(type) ? type : (select.value || 'box');
    if (select.value !== resolved) select.value = resolved;
    const definition = getWelcomeGraphDefinition(resolved);
    if (icon) icon.innerHTML = definition?.icon || '';
    if (label) label.textContent = definition?.label || getWelcomeGraphLabel(resolved);
    if (button) button.dataset.component = resolved;
    menu?.querySelectorAll?.('[role="option"]').forEach(option => {
      const selected = option.dataset.component === resolved;
      option.setAttribute('aria-selected', selected ? 'true' : 'false');
      option.classList.toggle('is-selected', selected);
    });
  }

  function buildWelcomeComponentPicker() {
    const select = dom.welcomeDataImportComponent;
    const menu = dom.welcomeDataImportComponentMenu;
    if (!select || !menu) return;
    const types = WELCOME_DATA_COMPONENTS.filter(type => WORKSPACES[type]);
    select.replaceChildren(...types.map(type => {
      const option = document.createElement('option');
      option.value = type;
      option.textContent = getWelcomeGraphLabel(type);
      return option;
    }));
    menu.replaceChildren(...types.map(type => {
      const definition = getWelcomeGraphDefinition(type);
      const option = document.createElement('li');
      option.className = 'welcome-import-component-option';
      option.setAttribute('role', 'option');
      option.tabIndex = -1;
      option.dataset.component = type;
      const icon = document.createElement('span');
      icon.className = 'welcome-import-component-icon graph-card__icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.innerHTML = definition?.icon || '';
      const text = document.createElement('span');
      text.textContent = definition?.label || getWelcomeGraphLabel(type);
      option.append(icon, text);
      return option;
    }));
  }

  function renderWelcomeImportFormatAssessment(assessment) {
    const panel = dom.welcomeDataImportFormatCheck;
    if (!panel) return;
    if (!assessment || assessment.status === 'ok') {
      panel.hidden = true;
      panel.removeAttribute('data-status');
      return;
    }
    panel.hidden = false;
    panel.dataset.status = assessment.status === 'ok' ? 'ok' : 'warning';
    if (dom.welcomeDataImportFormatCheckTitle) {
      dom.welcomeDataImportFormatCheckTitle.textContent = assessment.title || 'Check data layout';
    }
    if (dom.welcomeDataImportFormatCheckMessage) {
      dom.welcomeDataImportFormatCheckMessage.textContent = assessment.message || '';
    }
  }

  function syncWelcomeSheetOptions(sheetNames = [], selected = '') {
    const field = dom.welcomeDataImportSheetField;
    const select = dom.welcomeDataImportSheet;
    if (!field || !select) return;
    const names = Array.isArray(sheetNames) ? sheetNames.filter(Boolean) : [];
    field.hidden = names.length < 2;
    if (!names.length) {
      select.replaceChildren();
      return;
    }
    const current = names.includes(selected) ? selected : (names.includes(select.value) ? select.value : names[0]);
    select.replaceChildren(...names.map(name => {
      const option = document.createElement('option');
      option.value = name;
      option.textContent = name;
      return option;
    }));
    select.value = current;
  }

  function columnName(index) {
    let n = index + 1;
    let label = '';
    while (n > 0) {
      n -= 1;
      label = String.fromCharCode(65 + (n % 26)) + label;
      n = Math.floor(n / 26);
    }
    return label;
  }

  function renderWelcomeImportPreviewTable(rows) {
    const table = dom.welcomeDataImportPreview;
    if (!table) return;
    table.replaceChildren();
    const safeRows = Array.isArray(rows) ? rows : [];
    const colCount = Math.max(1, ...safeRows.map(row => Array.isArray(row) ? row.length : 0));
    const head = document.createElement('thead');
    const headRow = document.createElement('tr');
    const numberHead = document.createElement('th');
    numberHead.className = 'row-number';
    headRow.appendChild(numberHead);
    for (let c = 0; c < colCount; c += 1) {
      const th = document.createElement('th');
      th.textContent = columnName(c);
      headRow.appendChild(th);
    }
    head.appendChild(headRow);
    const body = document.createElement('tbody');
    if (!safeRows.length) {
      const row = document.createElement('tr');
      const empty = document.createElement('td');
      empty.colSpan = colCount + 1;
      empty.textContent = 'No previewable rows.';
      row.appendChild(empty);
      body.appendChild(row);
    } else {
      safeRows.forEach((sourceRow, r) => {
        const row = document.createElement('tr');
        if (r === 0
          && dom.welcomeDataImportFirstRow?.checked !== false
          && dom.welcomeDataImportComponent?.value !== 'survival') {
          row.className = 'is-title-row';
        }
        const numberCell = document.createElement('td');
        numberCell.className = 'row-number';
        numberCell.textContent = String(r + 1);
        row.appendChild(numberCell);
        for (let c = 0; c < colCount; c += 1) {
          const cell = document.createElement('td');
          const value = Array.isArray(sourceRow) ? sourceRow[c] : '';
          cell.textContent = value == null ? '' : String(value);
          row.appendChild(cell);
        }
        body.appendChild(row);
      });
    }
    table.append(head, body);
  }

  // One shared dialog has exactly one owner. A newer selection replaces
  // an unconfirmed request, including its preview and keyboard handlers.
  let cancelWelcomeImportPrompt = null;
  function showWelcomeDataImportPrompt(file, promptOptions = {}) {
    cancelWelcomeImportPrompt?.();
    const fixedComponent = promptOptions.component && WORKSPACES[promptOptions.component]
      ? promptOptions.component
      : '';
    if (!hasWelcomeDataImportPrompt()) {
      return Promise.resolve({ component: fixedComponent || 'box', firstRowIsTitles: fixedComponent !== 'survival' });
    }
    const prompt = dom.welcomeDataImportPrompt;
    const message = dom.welcomeDataImportMessage;
    const select = dom.welcomeDataImportComponent;
    const componentField = dom.welcomeDataImportComponentField;
    const componentButton = dom.welcomeDataImportComponentButton;
    const componentMenu = dom.welcomeDataImportComponentMenu;
    const firstRow = dom.welcomeDataImportFirstRow;
    const openBtn = dom.welcomeDataImportOpen;
    const cancelBtn = dom.welcomeDataImportCancel;
    const delimiterField = dom.welcomeDataImportDelimiterField;
    const delimiter = dom.welcomeDataImportDelimiter;
    const startRow = dom.welcomeDataImportStartRow;
    const startColumn = dom.welcomeDataImportStartColumn;
    const trim = dom.welcomeDataImportTrim;
    const transpose = dom.welcomeDataImportTranspose;
    const status = dom.welcomeDataImportPreviewStatus;
    const ext = getFileExtension(file);
    const isSpreadsheet = ['xls', 'xlsx', 'ods'].includes(ext);
    let previewRun = 0;

    buildWelcomeComponentPicker();
    select.value = fixedComponent || select.value || 'box';
    syncWelcomeComponentPicker(select.value);
    if (componentField) componentField.hidden = !!fixedComponent;
    firstRow.checked = select.value !== 'survival';
    if (trim) trim.checked = true;
    if (transpose) transpose.checked = false;
    if (startRow) startRow.value = '1';
    if (startColumn) startColumn.value = '1';
    if (delimiter) delimiter.value = ext === 'tsv' ? 'tab' : 'auto';
    if (delimiterField) delimiterField.hidden = isSpreadsheet;
    syncWelcomeSheetOptions([], '');
    renderWelcomeImportFormatAssessment(null);
    if (message) {
      message.textContent = fixedComponent
        ? `Import ${file?.name || 'this table'} into ${getWelcomeGraphLabel(fixedComponent)}.`
        : `Choose where to import ${file?.name || 'this table'}.`;
    }

    const renderPreview = async () => {
      const tableImport = Shared.tableImport;
      if (!tableImport || typeof tableImport.previewFile !== 'function') {
        renderWelcomeImportPreviewTable([]);
        renderWelcomeImportFormatAssessment(null);
        if (status) status.textContent = 'Preview unavailable';
        return;
      }
      const runId = ++previewRun;
      if (status) status.textContent = 'Loading preview...';
      try {
        const options = getWelcomeDataImportOptions();
        const preview = await tableImport.previewFile(file, Object.assign({}, options, { limit: 20 }));
        if (runId !== previewRun) return;
        syncWelcomeSheetOptions(preview?.sheetNames || [], preview?.sheetName || '');
        renderWelcomeImportPreviewTable(preview?.rows || []);
        const assessment = typeof tableImport.assessComponentLayout === 'function'
          ? tableImport.assessComponentLayout(preview?.rows || [], options.component, options)
          : null;
        renderWelcomeImportFormatAssessment(assessment);
        const shown = preview?.rows?.length || 0;
        const total = preview?.totalRows || shown;
        const details = preview?.sheetName ? `, sheet: ${preview.sheetName}` : '';
        if (status) status.textContent = `${shown} of ${total} rows${details}`;
      } catch (err) {
        if (runId !== previewRun) return;
        renderWelcomeImportPreviewTable([]);
        renderWelcomeImportFormatAssessment({
          status: 'warning',
          title: 'Preview could not be validated',
          message: err?.message || String(err)
        });
        if (status) status.textContent = `Preview failed: ${err?.message || err}`;
      }
    };

    return new Promise(resolve => {
      let settled = false;
      const listeners = [
        [dom.welcomeDataImportSheet, 'change', renderPreview],
        [delimiter, 'change', renderPreview],
        [startRow, 'input', renderPreview],
        [startColumn, 'input', renderPreview],
        [firstRow, 'change', renderPreview],
        [trim, 'change', renderPreview],
        [transpose, 'change', renderPreview]
      ].filter(([node]) => !!node);
      const onComponentOptionClick = event => {
        const option = event.target?.closest?.('[role="option"][data-component]');
        if (!option || !componentMenu?.contains(option)) return;
        const nextType = option.dataset.component;
        if (!WELCOME_DATA_COMPONENTS.includes(nextType)) return;
        select.value = nextType;
        syncWelcomeComponentPicker(nextType);
        setWelcomeComponentPickerOpen(false);
        firstRow.checked = nextType !== 'survival';
        componentButton?.focus?.();
        void renderPreview();
      };
      const focusComponentOption = (direction = 0) => {
        if (settled) return;
        const options = Array.from(componentMenu?.querySelectorAll?.('[role="option"]') || []);
        if (!options.length) return;
        const activeIndex = options.indexOf(document.activeElement);
        const selectedIndex = Math.max(0, options.findIndex(option => option.getAttribute('aria-selected') === 'true'));
        const baseIndex = activeIndex >= 0 ? activeIndex : selectedIndex;
        const nextIndex = direction === Number.POSITIVE_INFINITY
          ? options.length - 1
          : direction === Number.NEGATIVE_INFINITY
            ? 0
            : (baseIndex + direction + options.length) % options.length;
        options[nextIndex]?.focus?.();
      };
      const onComponentButtonClick = () => {
        const opening = componentMenu?.hidden !== false;
        setWelcomeComponentPickerOpen(opening);
        if (opening) window.requestAnimationFrame?.(() => focusComponentOption(0));
      };
      const onComponentButtonKeyDown = event => {
        if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
        event.preventDefault();
        setWelcomeComponentPickerOpen(true);
        window.requestAnimationFrame?.(() => focusComponentOption(event.key === 'ArrowDown' ? 0 : Number.POSITIVE_INFINITY));
      };
      const onComponentMenuKeyDown = event => {
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          focusComponentOption(1);
        } else if (event.key === 'ArrowUp') {
          event.preventDefault();
          focusComponentOption(-1);
        } else if (event.key === 'Home') {
          event.preventDefault();
          focusComponentOption(Number.NEGATIVE_INFINITY);
        } else if (event.key === 'End') {
          event.preventDefault();
          focusComponentOption(Number.POSITIVE_INFINITY);
        }
      };
      const onDocumentPointerDown = event => {
        if (componentMenu?.hidden !== false) return;
        if (componentField?.contains?.(event.target)) return;
        setWelcomeComponentPickerOpen(false);
      };
      const cleanup = () => {
        previewRun++;
        prompt.removeEventListener('keydown', onKeyDown);
        setWelcomeComponentPickerOpen(false);
        if (Shared.modalLifecycle?.isOpen?.(prompt)) {
          Shared.modalLifecycle.close(prompt);
        } else {
          prompt.setAttribute('hidden', 'hidden');
        }
        openBtn.removeEventListener('click', onOpen);
        cancelBtn.removeEventListener('click', onCancel);
        componentButton?.removeEventListener('click', onComponentButtonClick);
        componentButton?.removeEventListener('keydown', onComponentButtonKeyDown);
        componentMenu?.removeEventListener('click', onComponentOptionClick);
        componentMenu?.removeEventListener('keydown', onComponentMenuKeyDown);
        document.removeEventListener('pointerdown', onDocumentPointerDown, true);
        listeners.forEach(([node, event, handler]) => node.removeEventListener(event, handler));
      };
      const finish = result => {
        if (settled) return;
        settled = true;
        cancelWelcomeImportPrompt = null;
        cleanup();
        resolve(result || null);
      };
      const onOpen = () => finish(getWelcomeDataImportOptions());
      const onCancel = () => finish(null);
      const onKeyDown = event => {
        if (event.key === 'Enter' && componentMenu?.hidden !== false) {
          event.preventDefault();
          onOpen();
        }
      };
      cancelWelcomeImportPrompt = onCancel;
      prompt.addEventListener('keydown', onKeyDown);
      openBtn.addEventListener('click', onOpen);
      cancelBtn.addEventListener('click', onCancel);
      componentButton?.addEventListener('click', onComponentButtonClick);
      componentButton?.addEventListener('keydown', onComponentButtonKeyDown);
      componentMenu?.addEventListener('click', onComponentOptionClick);
      componentMenu?.addEventListener('keydown', onComponentMenuKeyDown);
      document.addEventListener('pointerdown', onDocumentPointerDown, true);
      listeners.forEach(([node, event, handler]) => node.addEventListener(event, handler));
      if (Shared.modalLifecycle?.open) {
        Shared.modalLifecycle.open(prompt, {
          initialFocus: fixedComponent ? delimiter : componentButton,
          returnFocus: () => fixedComponent
            ? Array.from(document.querySelectorAll('.workspace-tab'))
              .find(tab => tab.getAttribute('aria-selected') === 'true')
            : dom.welcomeFileDropZone,
          fallbackFocus: () => dom.welcomeFileDropZone,
          onEscape: () => {
            if (componentMenu?.hidden === false) {
              setWelcomeComponentPickerOpen(false);
              componentButton?.focus?.();
              return;
            }
            finish(null);
          }
        });
      } else {
        prompt.removeAttribute('hidden');
        (fixedComponent ? delimiter : componentButton)?.focus?.();
      }
      void renderPreview();
    });
  }

  Shared.tableImport?.setImportOptionsPrompt?.(async file => {
    const owner = MainSession.getActiveTab();
    if (!owner || owner.isWelcome || !WELCOME_DATA_COMPONENTS.includes(owner.type)) {
      return null;
    }
    const choice = await showWelcomeDataImportPrompt(file, { component: owner.type });
    const active = MainSession.getActiveTab();
    return active?.id === owner.id ? choice : null;
  });

  function resolvePrismComponent(prismMeta) {
    if(prismMeta?.supported === false){
      return null;
    }
    const explicit = String(prismMeta?.component || '').toLowerCase();
    if(explicit === 'box' || explicit === 'heatmap' || explicit === 'line' || explicit === 'scatter' || explicit === 'survival' || explicit === 'pie' || explicit === 'roc' || explicit === 'hist'){
      return explicit;
    }
    const kind = String(prismMeta?.kind || '').toLowerCase();
    if(kind === 'heatmap' || kind === 'line' || kind === 'scatter' || kind === 'survival' || kind === 'pie' || kind === 'roc' || kind === 'hist'){
      return kind;
    }
    if(kind === 'column'){
      return 'box';
    }
    return null;
  }

  async function inspectPrismImportPlan(file) {
    const tableImport = Shared.tableImport;
    if(!tableImport || typeof tableImport.openFile !== 'function'){
      return null;
    }
    const fakeInput = { id: 'welcomePrismInspect', files: [file], dataset: {} };
    try {
      const result = await tableImport.openFile(fakeInput, {
        renameTab: false,
        suppressPrismBatch: true,
        inspectPrismOnly: true,
        debugLabel: 'welcome-prism-inspect',
        onError: err => { throw err; }
      });
      const workspacePlan = result?.prismWorkspaceImport;
      const tables = workspacePlan?.tables || (Array.isArray(result?.prismTables) ? result.prismTables : []);
      const views = workspacePlan?.views || (Array.isArray(result?.prismImportViews) ? result.prismImportViews : []);
      const unsupported = [
        ...tables.filter(table => table?.prismMeta?.supported === false),
        ...views.filter(view => view?.prismMeta?.supported === false).map(view => ({
          id: view.id, title: view.title, graphId: view.graphId, prismMeta: view.prismMeta
        }))
      ];
      const importableViews = views.filter(view => view?.prismMeta?.supported !== false
        && resolvePrismComponent(view?.prismMeta));
      const selectedTableId = String(result?.prismTableId || '');
      const selectedGraphId = String(result?.prismGraphId || '');
      const selectedTableViews = selectedTableId
        ? importableViews.filter(view => String(view?.tableId || view?.id || '') === selectedTableId)
        : [];
      const selectedView = selectedTableViews.find(view => selectedGraphId
          && String(view?.graphId || '') === selectedGraphId)
        || selectedTableViews.find(view => view?.graphId)
        || selectedTableViews[0]
        || importableViews[0];
      let selected = selectedView;
      if(selected?.groupedReductionPlan){
        selected=importableViews.find(view=>view.id===selected.groupedReductionPlan.sourceViewId);
      }
      if(!selected && !views.length){
        selected = result?.prismMeta?.supported !== false && resolvePrismComponent(result?.prismMeta)
          ? {
            id: result?.prismTableId || '',
            tableId: result?.prismTableId || '',
            graphId: result?.prismGraphId || '',
            title: result?.prismTableTitle || '',
            prismMeta: result?.prismMeta || null
          }
          : tables.find(table => resolvePrismComponent(table?.prismMeta));
      }
      const component = resolvePrismComponent(selected?.prismMeta);
      return component ? {
        component,
        prismTableId: selected?.tableId || selected?.id || '',
        prismGraphId: selected?.graphId || '',
        selectedView: selected, inspectedResult: result,
        unsupportedTables: unsupported
      } : {
        component: null,
        prismTableId: '',
        prismGraphId: '',
        unsupportedTables: unsupported
      };
    } catch (err) {
      debug('Debug: welcome prism inspection failed', { fileName: file?.name || '', error: err?.message || String(err) });
      return null;
    }
  }

  function setInputFile(input, file) {
    if (!input || !file) {
      return false;
    }
    try {
      const transfer = new DataTransfer();
      transfer.items.add(file);
      input.files = transfer.files;
      return true;
    } catch (err) {
      try {
        Object.defineProperty(input, 'files', { value: [file], configurable: true });
        return true;
      } catch (fallbackErr) {
        console.error('welcome data import file assignment failed', fallbackErr);
        return false;
      }
    }
  }

  function nextPaint() {
    const raf = typeof window.requestAnimationFrame === 'function'
      ? window.requestAnimationFrame.bind(window)
      : callback => window.setTimeout(callback, 0);
    return new Promise(resolve => {
      raf(() => {
        raf(resolve);
      });
    });
  }

  async function importWelcomeDataFile(file, component, options = {}) {
    const checkBatch = () => {
      if (options.prismBatchToken) Main.prismDocuments.assertImportBatchCurrent(options.prismBatchToken);
    };
    checkBatch();
    const type = component && WORKSPACES[component] ? component : 'box';
    const active = typeof MainSession.getActiveTab === 'function' ? MainSession.getActiveTab() : null;
    if (active && !active.isWelcome && typeof tabsManager.handleAddTabClick === 'function') {
      tabsManager.handleAddTabClick({ allowDuringPrismImport: !!options.prismBatchToken || options.prismBatchRoot === true });
    }
    if (typeof tabsManager.launchWelcomeGraph !== 'function') {
      throw new Error('Welcome graph launcher is unavailable.');
    }
    const ownerTabId = await tabsManager.launchWelcomeGraph(type, {
      reason: 'welcome-file-import',
      allowDuringPrismImport: !!options.prismBatchToken || options.prismBatchRoot === true,
      initialPanelVisibility: options.initialPanelVisibility || null
    });
    checkBatch();
    await nextPaint();
    checkBatch();
    if (!ownerTabId || MainSession.getActiveTab()?.id !== ownerTabId) return false;
    const input = document.getElementById(`${type}File`);
    if (!input) {
      throw new Error(`Import input for ${type} was not found.`);
    }
    const importDataset = {
      firstRowIsTitles: options.firstRowIsTitles === false ? 'false' : 'true',
      importDelimiter: options.delimiter || '',
      sourceStartRow: String(options.sourceStartRow || 1),
      sourceStartColumn: String(options.sourceStartColumn || 1),
      trimCells: options.trimCells === false ? 'false' : 'true',
      transposeData: options.transposeData ? 'true' : 'false',
      sheetName: options.sheetName || '',
      prismTableId: options.prismTableId || '',
      prismGraphId: options.prismGraphId || '',
      prismTableOnly: options.prismTableOnly === true ? 'true' : 'false',
      prismBatchRoot: options.prismBatchRoot ? 'true' : 'false',
      suppressPrismBatch: options.suppressPrismBatch ? 'true' : 'false',
      importOptionsConfirmed: 'true'
    };
    Object.entries(importDataset).forEach(([key, value]) => { input.dataset[key] = value; });
    input.value = '';
    if (!setInputFile(input, file)) {
      throw new Error('Could not attach the selected file to the component importer.');
    }
    let completion;
    try {
      // The shared importer claims this dispatch synchronously and returns
      // its exact promise. No other input's completion can satisfy it.
      completion = Shared.tableImport.dispatchSelectedFile(input, ownerTabId);
    } finally {
      Object.keys(importDataset).forEach(key => { delete input.dataset[key]; });
    }
    const result = await completion;
    debug('Debug: welcome data import dispatched', Object.assign({ fileName: file?.name || '', component: type }, importDataset));
    return options.returnImportResult === true ? result : !!result;
  }

  async function awaitPrismImportedTabReady(component, tabId) {
    const type = component && WORKSPACES[component] ? component : 'box';
    const ownerId = String(tabId || '');
    const active = MainSession.getActiveTab();
    if (!ownerId || active?.id !== ownerId) {
      throw new Error('Prism import owner changed before its graph was ready.');
    }
    const target = window.Components?.[type] || null;
    if (!target || typeof target.awaitReadyForSnapshot !== 'function') {
      throw new Error(`Prism import readiness is unavailable for ${type}.`);
    }
    const readiness = await target.awaitReadyForSnapshot({
      tabId: ownerId,
      reason: 'prism-batch-import-settle',
      // Multi-table Prism imports can trigger a full Box redraw before the
      // next table is opened. The snapshot default is intentionally short;
      // give this sequential import boundary enough time to settle.
      timeoutMs: 30_000
    });
    if (readiness?.ok === false) {
      throw new Error(`Prism import graph did not settle for ${type}.`);
    }
    // Use the same Fit projection as ordinary graphs. It adjusts viewing
    // zoom, never the imported figure's dimensions or Prism saveback state.
    const svgBox = document.getElementById(`${type}GraphPanel`)?.querySelector('.svgbox');
    svgBox?.__sharedResizableBoxApi?.setViewMode?.('fit', { markUserModified: false });
  }

  async function importPrismWorkspaceView(file, component, view, token = null, inspectedResult = null, sourceOwner = null) {
    if(token) Main.prismDocuments.assertImportBatchCurrent(token);
    if(view.groupedReductionPlan){
      const tab=await Main.tabs.publishNativeGroupedReductionOwner(sourceOwner,view,MainSession.workspaceState.prismImportOperation,{file,inspectedResult});
      if(token) Main.prismDocuments.assertImportBatchCurrent(token);
      if(!tab) throw new Error(`Could not publish grouped Heatmap ${view.title}.`);
      return {prismImportAccepted:true,prismImportOwnerTabId:tab.id};
    }
    if(view.summaryPlan){
      const operation = MainSession.workspaceState.prismImportOperation;
      if(!operation?.active) throw new Error('The summary graph import is outside its owner transaction.');
      const tab = await Main.tabs.publishNativeSummaryOwner(view.summaryPlan, component, view.title, operation, { file, tableId: view.tableId, inspectedResult, prismMeta: view.prismMeta, initialPanelVisibility: view.initialPanelVisibility || null });
      if(token) Main.prismDocuments.assertImportBatchCurrent(token);
      if(!tab) throw new Error(`Could not publish summary graph ${view.title}.`);
      return { prismImportAccepted: true, prismImportOwnerTabId: tab.id };
    }
    return importWelcomeDataFile(file, component, {
      firstRowIsTitles: true,
      prismTableId: view.tableId || view.id || '',
      prismGraphId: view.graphId || '',
      prismTableOnly: !view.graphId,
      initialPanelVisibility: view.initialPanelVisibility || null,
      returnImportResult: true,
      prismBatchToken: token,
      prismBatchRoot: !token,
      suppressPrismBatch: true
    });
  }

  const runPrismWorkspaceBatch = (file, firstResult) => Main.prismDocuments.runImportBatch(file, firstResult, {
    resolveComponent: resolvePrismComponent,
    awaitReady: awaitPrismImportedTabReady,
    importTable: (source, component, view, token, sourceOwner) => importPrismWorkspaceView(source, component, view, token, firstResult, sourceOwner)
  });
  Shared.tableImport?.setPrismBatchHandler?.(runPrismWorkspaceBatch);

  Shared.tableImport?.setPrismImportResultHandler?.((file, result, context) => (
    Main.prismDocuments?.bindImportedTab?.(file, result, context)
  ), options => Main.prismDocuments?.captureImportOwner?.(options));

  let welcomeFileRequest = null;
  async function openWelcomeFile(file, meta = {}) {
    const ext = getFileExtension(file);
    if (!file || !ext || welcomeFileRequest?.committed) return false;
    const tabular = ['csv', 'tsv', 'txt', 'xlsx', 'xls', 'ods'].includes(ext);
    const request = { committed: !tabular };
    welcomeFileRequest = request;
    cancelWelcomeImportPrompt?.();
    try {
      return await openWelcomeFileCore(file, meta, request, tabular);
    } finally {
      if (welcomeFileRequest === request) welcomeFileRequest = null;
    }
  }

  async function openWelcomeFileCore(file, meta, request, tabular) {
    const ext = getFileExtension(file);
    if (!file || !ext) {
      return false;
    }
    if (ext === 'graph') {
      const loadPlan = await prepareWelcomeGraphLoadPlan();
      if (!loadPlan.proceed) {
        return false;
      }
      return importGraphFileFromWelcome(file, {
        fileHandle: meta.fileHandle || null,
        fileName: meta.fileName || file.name || '',
        loadMode: loadPlan.loadMode || 'replace'
      });
    }
    if (ext === 'prism' || ext === 'pzfx') {
      Shared.tableImport?.setPrismFileSourceContext?.(file, {
        fileHandle: meta.fileHandle || null,
        fileName: meta.fileName || file.name || ''
      });
      const plan = await inspectPrismImportPlan(file);
      if(!plan?.component){
        const details = Main.prismDocuments.describeImportLimitations(plan?.unsupportedTables || []);
        if(typeof window.alert === 'function'){
          window.alert(plan ? ['No supported Prism views could be imported.', ...details].join('\n')
            : 'Graphitix could not inspect this Prism file.');
        }
        return false;
      }
      // The root promise resolves only after the complete Prism batch has
      // published all of its owners and source/derived bindings.
      const operation = Main.prismDocuments.beginImportOperation(file);
      try {
        const receipt = await importPrismWorkspaceView(file, plan.component, plan.selectedView, null, plan.inspectedResult);
        if(!receipt || receipt.prismImportAccepted !== true) throw new Error('Prism import did not publish its first owner.');
        const batch = await runPrismWorkspaceBatch(file, {
          ...plan.inspectedResult, ...receipt,
          prismTableId: plan.prismTableId, prismGraphId: plan.prismGraphId,
          prismMeta: plan.selectedView.prismMeta,
          prismWorkspaceImport: plan.inspectedResult.prismWorkspaceImport || receipt.prismWorkspaceImport
        });
        if(batch.status !== 'completed' || operation.aborted){
          Main.prismDocuments.abortImportOperation(operation);
          return false;
        }
        return true;
      } catch (error) {
        Main.prismDocuments.abortImportOperation(operation);
        throw error;
      } finally {
        Main.prismDocuments.endImportOperation(operation);
      }
    }
    if (tabular) {
      const choice = await showWelcomeDataImportPrompt(file);
      if (!choice || welcomeFileRequest !== request) return false;
      request.committed = true;
      return importWelcomeDataFile(file, choice.component, choice);
    }
    if (typeof window.alert === 'function') {
      window.alert(`Unsupported file format: .${ext}`);
    }
    return false;
  }

  function initializeWelcomeDropZone() {
    const dropZone = dom?.welcomeFileDropZone;
    if (!dropZone) {
      return;
    }
    const setActive = active => dropZone.classList.toggle('welcome-drop-zone--active', !!active);
    const prevent = event => {
      event.preventDefault();
      event.stopPropagation();
    };
    ['dragenter', 'dragover'].forEach(type => {
      dropZone.addEventListener(type, event => {
        prevent(event);
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
        setActive(true);
      });
    });
    ['dragleave', 'drop'].forEach(type => {
      dropZone.addEventListener(type, event => {
        prevent(event);
        setActive(false);
      });
    });
    dropZone.addEventListener('drop', async event => {
      const file = event.dataTransfer?.files?.[0] || null;
      if (!file) return;
      try {
        let fileHandle = null;
        if (['graph', 'prism', 'pzfx'].includes(getFileExtension(file))) {
          const item = Array.from(event.dataTransfer?.items || []).find(entry => entry.kind === 'file');
          if (typeof item?.getAsFileSystemHandle === 'function') {
            // Acquire the handle during the drop event, before any await or
            // opening prompt makes the drag data store inaccessible.
            fileHandle = await item.getAsFileSystemHandle().catch(err => {
              debug('Debug: welcome dropped file handle unavailable', { name: err?.name });
              return null;
            });
          }
        }
        await openWelcomeFile(file, {
          fileHandle: fileHandle?.kind === 'file' ? fileHandle : null,
          fileName: file.name
        });
      } catch (err) {
        console.error('welcome drop import error', err);
      }
    });
    dropZone.addEventListener('click', () => {
      void handleWelcomeGraphOpen();
    });
    dropZone.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        void handleWelcomeGraphOpen();
      }
    });
  }

  function debugInteraction(message, payload) {
    debug(message, payload || {});
  }

  function findClosestInteractive(target, selector) {
    if (!target || !selector) {
      return null;
    }
    let node = target;
    while (node) {
      if (node.nodeType === 1 && typeof node.matches === 'function' && node.matches(selector)) {
        return node;
      }
      const parentElement = node.parentElement || (typeof node.getRootNode === 'function' ? node.getRootNode().host : null);
      if (!parentElement && node.assignedSlot) {
        node = node.assignedSlot;
      } else {
        node = parentElement;
      }
    }
    return null;
  }

  async function handleWelcomeGraphOpen() {
    const context = getSessionActionsContext();
    const shared = context.Shared;
    if (!shared?.fileIO || typeof shared.fileIO.openGraphFile !== 'function') {
      console.warn('Welcome file picker unavailable: missing Shared.fileIO.openGraphFile');
      if (dom?.welcomeGraphInput) {
        dom.welcomeGraphInput.value = '';
        dom.welcomeGraphInput.click();
      }
      return;
    }
    let pendingHandle = null;
    let pendingName = '';
    try {
      const result = await shared.fileIO.openGraphFile({
        context: 'welcome-file',
        fileTypes: WELCOME_FILE_TYPES,
        setFileHandle: handle => { pendingHandle = handle || null; },
        setFileName: name => { pendingName = name || ''; },
        loadFromFile: selectedFile => openWelcomeFile(selectedFile, {
          fileHandle: pendingHandle,
          fileName: selectedFile?.name || pendingName
        }),
        triggerInput: () => {
          pendingHandle = null;
          pendingName = '';
          if (dom?.welcomeGraphInput) {
            dom.welcomeGraphInput.value = '';
            dom.welcomeGraphInput.click();
          }
        }
      });
      debug('Debug: welcome file picker result', { status: result?.status, via: result?.via });
    } catch (err) {
      console.error('handleWelcomeGraphOpen error', err);
    }
  }

  async function handleWelcomeGraphInputChange(event) {
    const input = event?.target;
    const file = input?.files && input.files[0];
    if (!file) {
      debug('Debug: welcome file input change without file');
      return;
    }
    input.value = '';
    void openWelcomeFile(file, { fileName: file.name }).catch(err => {
      console.error('welcome file input import error', err);
    });
  }

  // Prism files are project opens, regardless of which workspace's Import
  // picker initiated them. Internally dispatched per-view hydration events
  // belong to the existing batch and must reach their component importer.
  function routePrismProjectSelection(event) {
    const input = event.target;
    const file = input?.files?.[0];
    if(!file || !['prism','pzfx'].includes(getFileExtension(file))
      || !Object.keys(WORKSPACES).some(type => input.id === `${type}File`)
      || (input.dataset.suppressPrismBatch === 'true' && MainSession.workspaceState.prismImportOperation?.active)) return;
    event.stopImmediatePropagation();
    input.value = '';
    if(MainSession.workspaceState.prismImportOperation?.active || MainSession.workspaceState.documentOperation?.active) return;
    void openWelcomeFile(file, {fileName:file.name}).catch(error => {
      console.error('Prism project import failed', error);
      window.alert(`Could not import ${file.name}: ${error.message}`);
    });
  }

  function resolveUnifiedFileActionTarget(target) {
    const explicit = findClosestInteractive(target, '[data-file-action]');
    if (explicit) {
      const action = explicit.dataset.fileAction || '';
      if (action === 'open' || action === 'save' || action === 'saveAs') {
        return { action, element: explicit };
      }
    }
    const idOwner = findClosestInteractive(target, '[id]');
    if (!idOwner || !idOwner.id) {
      return null;
    }
    const id = idOwner.id;
    if (/^open[A-Z].*Graph$/.test(id)) {
      return { action: 'open', element: idOwner };
    }
    if (/^save[A-Z].*Graph$/.test(id)) {
      return { action: 'save', element: idOwner };
    }
    if (/^saveAs[A-Z].*/.test(id)) {
      return { action: 'saveAs', element: idOwner };
    }
    return null;
  }

  function closeToolbarMenuFromActionTarget(target) {
    const menuWrapper = target?.closest?.('.workspace-toolbar__menu');
    if (!menuWrapper) {
      return;
    }
    menuWrapper.classList.remove('workspace-toolbar__menu--open');
    const trigger = menuWrapper.querySelector('.workspace-toolbar__button[data-menu-id]');
    if (trigger) {
      trigger.setAttribute('aria-expanded', 'false');
    }
  }

  function shouldWarnBeforeUnload() {
    return MainSessionActions.shouldWarnBeforeUnload(getSessionActionsContext());
  }

  // A gallery deep link is a one-shot document-open intent, not another
  // component initialization or archive restoration implementation.
  function readStartupExample() {
    if (window.desktop?.isDesktop || !window.location?.search) return null;
    const url = new URL(window.location.href);
    const ids = url.searchParams.getAll('example');
    if (!ids.length) return null;
    url.searchParams.delete('example');
    // Consume the startup intent so a later reload uses ordinary recovery.
    window.history.replaceState(window.history.state, '', url.href);
    return { id: ids.length === 1 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(ids[0]) ? ids[0] : null };
  }

  async function openStartupExample(request) {
    const initialTab = MainSession.getActiveTab();
    const initialTabs = workspaceState.tabs;
    const revision = workspaceState.sessionRevision;
    const generation = workspaceState.documentGeneration;
    const isInitialWorkspace = () => initialTab?.isWelcome
      && MainSession.getActiveTab() === initialTab
      && workspaceState.tabs === initialTabs
      && getOpenWorkspaceGraphTabCount() === 0
      && workspaceState.sessionRevision === revision
      && workspaceState.documentGeneration === generation
      && !workspaceState.documentOperation?.active;
    const options = { credentials: 'same-origin', redirect: 'error' };
    const catalogUrl = new URL('assets/readme-examples/catalog.json', window.location.href);
    try {
      if (!request.id) throw new Error('Invalid example identifier.');
      const catalogResponse = await window.fetch(catalogUrl, options);
      if (!catalogResponse.ok) throw new Error('Example catalog is unavailable.');
      const catalog = await catalogResponse.json();
      if (!Array.isArray(catalog) || !catalog.some(entry => entry?.id === request.id)) {
        throw new Error('Unknown example.');
      }
      if (!isInitialWorkspace()) return;
      const name = request.id + '.graph';
      const response = await window.fetch(new URL(name, catalogUrl), options);
      if (!response.ok) throw new Error('Example file is unavailable.');
      const file = new File([await response.blob()], name, { type: 'application/zip' });
      // A user who starts working while the network request is outstanding
      // wins. Never replace that workspace with a late startup response.
      if (!isInitialWorkspace()) return;
      await MainSessionActions.loadWorkspaceFile(getSessionActionsContext(), file, {
        reason: 'readme-example-open',
        fileName: name,
        openAsCopy: true
      });
    } catch (error) {
      console.warn('Graphitix example could not be opened', error);
      // The native document-open transaction owns archive/restore errors.
      // Network/catalog errors leave the original welcome screen usable.
      if (isInitialWorkspace()) {
        window.alert('This Graphitix example could not be opened. You can still create a graph or load an example from the Welcome screen.');
      }
    }
  }

  const startupExample = readStartupExample();
  initializeWorkspace({
    onSessionSaveClick: handleSessionSaveClick,
    onSessionLoadClick: handleSessionLoadClick,
    onSessionInputChange: handleSessionInputChange,
    onMatchStylesClick: styleSyncApi?.handleMatchStylesClick,
    onWelcomeGraphInputChange: handleWelcomeGraphInputChange
  });
  initializeWelcomeDropZone();
  document.addEventListener('change', routePrismProjectSelection, true);

  if (MainDocumentState && typeof MainDocumentState.init === 'function') {
    MainDocumentState.init({
      session: MainSession,
      sessionActions: MainSessionActions,
      workspaceState,
      getSessionActionsContext,
      dom
    });
    if (typeof MainDocumentState.maybeRestoreRecovery === 'function') {
      const recovery = MainDocumentState.maybeRestoreRecovery(
        startupExample ? { freshBrowserDocument: true } : {}
      );
      void recovery.then(() => {
        if (startupExample) return openStartupExample(startupExample);
      }).catch(err => {
        console.error('document startup error', err);
      });
    } else if (startupExample) {
      void openStartupExample(startupExample);
    }
  }

  if (Main.desktopCommands && typeof Main.desktopCommands.init === 'function') {
    Main.desktopCommands.init({
      session: MainSession,
      workspaceState,
      tabsManager,
      sessionActions: MainSessionActions,
      workspaces: WORKSPACES,
      styleSyncApi,
      getSessionActionsContext,
      handleSessionSaveClick,
      handleSessionLoadClick
    });
    debug('Debug: desktop command dispatcher initialized');
  }

  function handleDesktopOpenGraphFilePayload(payload) {
    const filePaths = Array.isArray(payload?.filePaths)
      ? payload.filePaths
      : (payload?.filePath ? [payload.filePath] : []);
    const firstGraphPath = filePaths.find(filePath => /\.graph$/i.test(String(filePath || '').trim()));
    if (!firstGraphPath) {
      debug('Debug: desktop open graph payload ignored', { payload });
      return;
    }
    MainSessionActions.handleDesktopOpenFilePath(getSessionActionsContext(), firstGraphPath, {
      reason: 'desktop-file-association'
    }).catch(err => {
      console.error('desktop graph file open error', { filePath: firstGraphPath, err });
    });
  }

  if (window.desktop?.isDesktop && typeof window.desktop.onOpenGraphFile === 'function') {
    window.desktop.onOpenGraphFile(handleDesktopOpenGraphFilePayload);
    debug('Debug: desktop graph file open handler registered');
  }

  if (window.desktop?.isDesktop) {
    document.addEventListener('keydown', event => {
      const key = String(event.key || '').toLowerCase();
      if (key !== 's' || !(event.ctrlKey || event.metaKey) || event.altKey) {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      void handleSessionSaveClick({ reason: 'desktop-keyboard-save' });
    }, true);
  }

  document.addEventListener('click', event => {
    const actionTarget = resolveUnifiedFileActionTarget(event.target);
    if (!actionTarget) {
      return;
    }
    closeToolbarMenuFromActionTarget(actionTarget.element);
    event.preventDefault();
    event.stopImmediatePropagation();
    const action = actionTarget.action;
    if (action === 'open') {
      void handleSessionLoadClick({ reason: 'toolbar-open' });
      return;
    }
    if (action === 'save') {
      void handleSessionSaveClick({ reason: 'toolbar-save' });
      return;
    }
    if (action === 'saveAs') {
      void handleSessionSaveClick({ reason: 'toolbar-save-as', forcePicker: true });
    }
  }, true);

  document.addEventListener('click', event => {
    const target = event.target;
    const sessionButton = findClosestInteractive(target, '[data-session-action]');
    if (sessionButton) {
      event.preventDefault();
      const action = sessionButton.dataset.sessionAction;
      if (action === 'save') {
        void handleSessionSaveClick();
      } else if (action === 'open') {
        const policy = sessionButton.dataset.sessionActionNewWindow;
        void handleSessionLoadClick({ openInNewWindowIfDirty: policy === 'dirty' });
      }
      return;
    }
    const panelVisibilityToggle = findClosestInteractive(target, '[data-panel-visibility-toggle]');
    if (panelVisibilityToggle) {
      event.preventDefault();
      const panel = panelVisibilityToggle.dataset.panelVisibilityToggle;
      const activeTab = Main.session?.getActiveTab?.() || null;
      const toolbar = panelVisibilityToggle.closest('.workspace-toolbar');
      const ownerRoot = activeTab ? Shared.workspaceTabs?.getMountedRoot?.(activeTab, activeTab.type) : null;
      if ((panel === 'graph' || panel === 'statistics') && activeTab && !activeTab.isWelcome
        && toolbar && ownerRoot?.contains?.(toolbar) && !panelVisibilityToggle.disabled) {
        const visible = Main.session.readPanelVisibility(activeTab)[panel];
        Main.session.setPanelVisibility(activeTab, panel, !visible);
      }
      return;
    }
    const styleSyncTrigger = findClosestInteractive(target, '[data-style-sync-trigger]');
    if (styleSyncTrigger) {
      event.preventDefault();
      debugInteraction('Debug: match styles trigger detected', {
        id: styleSyncTrigger.id || null,
        tag: styleSyncTrigger.tagName
      });
      if (styleSyncApi?.handleMatchStylesClick) {
        styleSyncApi.handleMatchStylesClick();
      }
    }
  });

  window.addEventListener('beforeunload', event => {
    if (shouldWarnBeforeUnload()) {
      const message = 'You have unsaved workspace changes. Save your .graph file before leaving?';
      event.preventDefault();
      event.returnValue = message;
      debug('Debug: beforeunload prompt engaged', { message }); // Debug: beforeunload trigger trace
      return message;
    }
    debug('Debug: beforeunload bypassed', { dirty: workspaceState.sessionDirty }); // Debug: beforeunload bypass trace
    return undefined;
  });

  window.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter'
      && Main.tabs?.isGraphInteractionAvailable?.(e.target) !== false) {
      e.preventDefault();
      const activeTab = Main.session?.getActiveTab?.();
      if(activeTab?.type === 'venn'){
        window.Components?.venn?.drawFromLists?.();
      }
    }
  });

  window.addEventListener('scroll', event => {
    const target = event?.target;
    const isViewportScroll = target === window
      || target === document
      || target === document.documentElement
      || target === document.body;
    if (isViewportScroll) {
      MainPreviews.hideTabPreviewTooltip('scroll');
    }
  }, true);
  window.addEventListener('resize', () => MainPreviews.hideTabPreviewTooltip('resize'));

})();
