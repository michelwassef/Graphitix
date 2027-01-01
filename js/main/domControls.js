(function() {
  "use strict";

  const Main = window.Main = window.Main || {};
  const Shared = window.Shared = window.Shared || {};
  if(typeof Shared.workspaceTabs?.activateWorkspace !== 'function' && typeof require === 'function'){
    try {
      require('../shared/workspaceTabs.js');
    } catch (err) {
      console.debug('Debug: domControls workspaceTabs helper require failed', { message: err?.message || String(err) });
    }
  }
  const namespace = Main.domControls = Main.domControls || {};
  const emitRenderCacheEvent = event => Shared.renderCacheDiagnostics?.emit?.(event);



  function refreshWorkspaceTabStrip(reason = 'activation-error-state') {
    try {
      const tabsApi = window.Main?.tabs;
      if (tabsApi && typeof tabsApi.renderTabs === 'function') {
        tabsApi.renderTabs();
        console.debug('Debug: workspace tab strip refreshed', { reason });
      }
    } catch (err) {
      console.debug('Debug: workspace tab strip refresh failed', { reason, err: err?.message || String(err) });
    }
  }

  function setWorkspaceActivationError(tab, details = {}) {
    if (!tab || tab.isWelcome) {
      return;
    }
    tab.activationError = {
      reason: details.reason || 'workspace-activation-error',
      message: details.message || details.err?.message || String(details.err || details.reason || 'Workspace activation failed'),
      at: Date.now(),
      type: tab.type || null
    };
    console.warn('Debug: workspace activation error recorded', {
      tabId: tab.id,
      type: tab.type,
      reason: tab.activationError.reason,
      message: tab.activationError.message
    });
    refreshWorkspaceTabStrip('activation-error-recorded');
  }

  function clearWorkspaceActivationError(tab, details = {}) {
    if (!tab || !tab.activationError) {
      return;
    }
    delete tab.activationError;
    console.debug('Debug: workspace activation error cleared', {
      tabId: tab.id,
      type: tab.type,
      reason: details.reason || 'workspace-displayed'
    });
    refreshWorkspaceTabStrip('activation-error-cleared');
  }

  const moduleState = {
    appHeaderVisible: true,
    workspaceDefaults: {},
    workspaceLayoutDefaults: {},
    workspaceInitialized: {},
    activationSequence: 0
  };
  namespace.isActivationCurrent = token => token === moduleState.activationSequence;
  namespace.getActivationSequence = () => moduleState.activationSequence;

  namespace.createDomHandles = function createDomHandles() {
    const handles = {
      appHeader: document.getElementById('appHeader'),
      welcomeScreen: document.getElementById('welcomeScreen'),
      workspacePages: document.getElementById('workspacePages'),
      selectionGrid: document.getElementById('graphSelectionGrid'),
      tabsList: document.getElementById('workspaceTabsList'),
      addTabBtn: document.getElementById('addWorkspaceTab'),
      sessionSaveBtn: document.getElementById('saveWorkspaceSession'),
      sessionLoadBtn: document.getElementById('loadWorkspaceSession'),
      matchStylesBtn: document.getElementById('matchWorkspaceStyles'),
      sessionFileInput: document.getElementById('workspaceSessionInput'),
      welcomeGraphInput: document.getElementById('welcomeGraphFileInput'),
      welcomeFileDropZone: document.getElementById('welcomeFileDropZone'),
      tabsScrollLeft: document.getElementById('workspaceTabsScrollLeft'),
      tabsScrollRight: document.getElementById('workspaceTabsScrollRight'),
      welcomePicker: document.querySelector('.welcome-picker'),
      welcomeGraphSearch: document.getElementById('welcomeGraphSearch'),
      welcomeGraphSearchPopup: document.getElementById('welcomeGraphResultsPopup'),
      welcomeGraphSearchResults: document.getElementById('welcomeGraphResults'),
      welcomePopularExamplesList: document.getElementById('welcomePopularExamplesList'),
      welcomePopularExamplesPrev: document.getElementById('welcomePopularExamplesPrev'),
      welcomePopularExamplesNext: document.getElementById('welcomePopularExamplesNext'),
      welcomeViewAllExamples: document.getElementById('welcomeViewAllExamples'),
      welcomeExamplesDialog: document.getElementById('welcomeExamplesDialog'),
      welcomeExamplesDialogClose: document.getElementById('welcomeExamplesDialogClose'),
      welcomeAllExamplesList: document.getElementById('welcomeAllExamplesList'),
      duplicatePrompt: document.getElementById('duplicatePrompt'),
      duplicateTitle: document.getElementById('duplicatePromptTitle'),
      duplicateMessage: document.getElementById('duplicatePromptMessage'),
      duplicateReuse: document.getElementById('duplicateReuse'),
      duplicateEmpty: document.getElementById('duplicateEmpty'),
      duplicateCancel: document.getElementById('duplicateCancel'),
      unsavedPrompt: document.getElementById('unsavedPrompt'),
      unsavedTitle: document.getElementById('unsavedPromptTitle'),
      unsavedMessage: document.getElementById('unsavedPromptMessage'),
      unsavedSave: document.getElementById('unsavedPromptSave'),
      unsavedDiscard: document.getElementById('unsavedPromptDiscard'),
      unsavedCancel: document.getElementById('unsavedPromptCancel'),
      welcomeOpenModePrompt: document.getElementById('welcomeOpenModePrompt'),
      welcomeOpenModeTitle: document.getElementById('welcomeOpenModeTitle'),
      welcomeOpenModeMessage: document.getElementById('welcomeOpenModeMessage'),
      welcomeOpenModeAdd: document.getElementById('welcomeOpenModeAdd'),
      welcomeOpenModeReplace: document.getElementById('welcomeOpenModeReplace'),
      welcomeOpenModeCancel: document.getElementById('welcomeOpenModeCancel'),
      welcomeReplaceUnsavedPrompt: document.getElementById('welcomeReplaceUnsavedPrompt'),
      welcomeReplaceUnsavedTitle: document.getElementById('welcomeReplaceUnsavedTitle'),
      welcomeReplaceUnsavedMessage: document.getElementById('welcomeReplaceUnsavedMessage'),
      welcomeReplaceUnsavedSave: document.getElementById('welcomeReplaceUnsavedSave'),
      welcomeReplaceUnsavedDiscard: document.getElementById('welcomeReplaceUnsavedDiscard'),
      welcomeReplaceUnsavedCancel: document.getElementById('welcomeReplaceUnsavedCancel'),
      welcomeDataImportPrompt: document.getElementById('welcomeDataImportPrompt'),
      welcomeDataImportTitle: document.getElementById('welcomeDataImportTitle'),
      welcomeDataImportMessage: document.getElementById('welcomeDataImportMessage'),
      welcomeDataImportComponentField: document.getElementById('welcomeDataImportComponentField'),
      welcomeDataImportComponent: document.getElementById('welcomeDataImportComponent'),
      welcomeDataImportComponentButton: document.getElementById('welcomeDataImportComponentButton'),
      welcomeDataImportComponentButtonIcon: document.getElementById('welcomeDataImportComponentButtonIcon'),
      welcomeDataImportComponentButtonLabel: document.getElementById('welcomeDataImportComponentButtonLabel'),
      welcomeDataImportComponentMenu: document.getElementById('welcomeDataImportComponentMenu'),
      welcomeDataImportSheetField: document.getElementById('welcomeDataImportSheetField'),
      welcomeDataImportSheet: document.getElementById('welcomeDataImportSheet'),
      welcomeDataImportDelimiterField: document.getElementById('welcomeDataImportDelimiterField'),
      welcomeDataImportDelimiter: document.getElementById('welcomeDataImportDelimiter'),
      welcomeDataImportStartRow: document.getElementById('welcomeDataImportStartRow'),
      welcomeDataImportStartColumn: document.getElementById('welcomeDataImportStartColumn'),
      welcomeDataImportFirstRow: document.getElementById('welcomeDataImportFirstRow'),
      welcomeDataImportTrim: document.getElementById('welcomeDataImportTrim'),
      welcomeDataImportTranspose: document.getElementById('welcomeDataImportTranspose'),
      welcomeDataImportFormatCheck: document.getElementById('welcomeDataImportFormatCheck'),
      welcomeDataImportFormatCheckTitle: document.getElementById('welcomeDataImportFormatCheckTitle'),
      welcomeDataImportFormatCheckMessage: document.getElementById('welcomeDataImportFormatCheckMessage'),
      welcomeDataImportPreview: document.getElementById('welcomeDataImportPreview'),
      welcomeDataImportPreviewStatus: document.getElementById('welcomeDataImportPreviewStatus'),
      welcomeDataImportOpen: document.getElementById('welcomeDataImportOpen'),
      welcomeDataImportCancel: document.getElementById('welcomeDataImportCancel'),
      styleSyncPrompt: document.getElementById('styleSyncPrompt'),
      styleSyncForm: document.querySelector('#styleSyncPrompt [data-style-sync-form]'),
      styleSyncSource: document.getElementById('styleSyncSource'),
      styleSyncTargets: document.getElementById('styleSyncTargets'),
      styleSyncSelectAll: document.getElementById('styleSyncTargetSelectAll'),
      styleSyncStatus: document.getElementById('styleSyncStatus'),
      styleSyncApply: document.querySelector('#styleSyncPrompt [data-style-sync-apply]'),
      styleSyncCancel: document.querySelector('#styleSyncPrompt [data-style-sync-cancel]')
      ,
      tabContextMenu: document.getElementById('tabContextMenu'),
      tabContextCreateLinked: document.getElementById('tabContextCreateLinked'),
      tabContextLinkedTypes: document.getElementById('tabContextLinkedTypes'),
      tabContextUnlink: document.getElementById('tabContextUnlink'),
      tabContextDuplicateReuse: document.getElementById('tabContextDuplicateReuse'),
      tabContextDuplicateEmpty: document.getElementById('tabContextDuplicateEmpty'),
      tabContextSaveCurrent: document.getElementById('tabContextSaveCurrent'),
      tabContextRename: document.getElementById('tabContextRename'),
      tabContextDelete: document.getElementById('tabContextDelete')
    };
    console.debug('Debug: domControls.createDomHandles generated', { keys: Object.keys(handles) });
    return handles;
  };

  namespace.isWorkspaceInitialized = function isWorkspaceInitialized(type) {
    if (!type) {
      console.debug('Debug: workspace initialization check skipped', { type });
      return false;
    }
    const initialized = moduleState.workspaceInitialized?.[type] === true;
    console.debug('Debug: workspace initialization status', { type, initialized });
    return initialized;
  };

  namespace.markWorkspaceInitialized = function markWorkspaceInitialized(type, meta = {}) {
    if (!type) {
      console.debug('Debug: workspace initialization mark skipped', { type, meta });
      return;
    }
    if (!moduleState.workspaceInitialized) {
      moduleState.workspaceInitialized = {};
    }
    if (moduleState.workspaceInitialized[type]) {
      console.debug('Debug: workspace initialization mark ignored', { type, reason: 'already-initialized', meta });
      return;
    }
    moduleState.workspaceInitialized[type] = true;
    console.debug('Debug: workspace initialization recorded', { type, meta });
  };

  namespace.setAppHeaderVisibility = function setAppHeaderVisibility(dom, shouldShow, meta = {}) {
    if (!dom || !dom.appHeader) {
      console.debug('Debug: setAppHeaderVisibility skipped', { hasHeader: !!dom?.appHeader, requested: shouldShow });
      return;
    }
    if (moduleState.appHeaderVisible === shouldShow) {
      console.debug('Debug: app header visibility unchanged', {
        visible: moduleState.appHeaderVisible,
        requested: shouldShow,
        reason: meta.reason || 'no-change'
      });
      return;
    }
    dom.appHeader.style.display = shouldShow ? '' : 'none';
    moduleState.appHeaderVisible = shouldShow;
    console.debug('Debug: app header visibility set', {
      visible: moduleState.appHeaderVisible,
      reason: meta.reason || 'unspecified'
    });
  };



  function resolveDefaultFontSizeForType(type) {
    if (!type || !document || typeof document.getElementById !== "function") {
      return null;
    }
    const inputId = `${type}FontSize`;
    const input = document.getElementById(inputId);
    if (!input) {
      console.debug('Debug: resolveDefaultFontSizeForType skipped', { type, reason: 'missing-input', inputId });
      return null;
    }
    const raw = input.defaultValue != null && String(input.defaultValue).trim() !== ""
      ? input.defaultValue
      : input.getAttribute?.('value');
    const numeric = Number(raw);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      console.debug('Debug: resolveDefaultFontSizeForType skipped', { type, reason: 'invalid-default', inputId, raw });
      return null;
    }
    console.debug('Debug: resolveDefaultFontSizeForType resolved', { type, inputId, defaultPt: numeric });
    return numeric;
  }

  function normalizeDefaultPayloadForType(type, payload) {
    if (!payload || typeof payload !== "object") {
      return payload;
    }
    const cfg = payload.config;
    if (!cfg || typeof cfg !== "object") {
      return payload;
    }
    const defaultFontSize = resolveDefaultFontSizeForType(type);
    if (!Number.isFinite(defaultFontSize) || defaultFontSize <= 0) {
      return payload;
    }
    const previousFontSize = cfg.fontSize;
    cfg.fontSize = defaultFontSize;
    if (cfg.fontStyles && typeof cfg.fontStyles === "object" && cfg.fontStyles.__graph__ && typeof cfg.fontStyles.__graph__ === "object") {
      if (Object.prototype.hasOwnProperty.call(cfg.fontStyles.__graph__, 'fontSize')) {
        delete cfg.fontStyles.__graph__.fontSize;
      }
      if (!Object.keys(cfg.fontStyles.__graph__).length) {
        delete cfg.fontStyles.__graph__;
      }
      if (!Object.keys(cfg.fontStyles).length) {
        delete cfg.fontStyles;
      }
    }
    console.debug('Debug: normalizeDefaultPayloadForType applied', {
      type,
      previousFontSize,
      normalizedFontSize: cfg.fontSize
    });
    return payload;
  }

  function isPlainObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function cloneValue(value, cloneFn) {
    if (value === undefined) {
      return undefined;
    }
    if (typeof cloneFn === 'function') {
      try {
        return cloneFn(value);
      } catch (err) {
        console.error('domControls cloneValue via cloneFn failed', { err });
      }
    }
    try {
      return JSON.parse(JSON.stringify(value));
    } catch (err) {
      console.error('domControls cloneValue JSON fallback failed', { err });
      return value;
    }
  }

  function deepFreezeValue(value, seen = new WeakSet()) {
    if (!value || typeof value !== 'object') {
      return value;
    }
    if (seen.has(value)) {
      return value;
    }
    seen.add(value);
    if (Array.isArray(value)) {
      value.forEach(entry => deepFreezeValue(entry, seen));
    } else {
      Object.keys(value).forEach(key => {
        deepFreezeValue(value[key], seen);
      });
    }
    try {
      Object.freeze(value);
    } catch (err) {
      console.error('domControls deepFreezeValue failed', { err });
    }
    return value;
  }

  function cacheWorkspaceDefaultPayload(type, payload, cloneFn) {
    if (!type || !payload || typeof payload !== 'object') {
      return null;
    }
    const themed = enforceImmutableDefaultTheme(type, cloneValue(payload, cloneFn));
    const normalized = normalizeDefaultPayloadForType(type, themed);
    moduleState.workspaceDefaults[type] = deepFreezeValue(normalized);
    return moduleState.workspaceDefaults[type];
  }

  function cacheWorkspaceDefaultLayout(type, layout, cloneFn) {
    if (!type || !layout || typeof layout !== 'object') {
      return null;
    }
    moduleState.workspaceLayoutDefaults[type] = deepFreezeValue(cloneValue(layout, cloneFn));
    return moduleState.workspaceLayoutDefaults[type];
  }

  // These are complete owner maps, not records of structural defaults.
  // A present map (including {}) is authoritative at hydration; an omitted
  // field still inherits its default for older archives. Use full paths so
  // similarly named structural objects (e.g. Heatmap colors) remain mergeable.
  const COMPLETE_OWNER_MAP_PATHS = new Set([
    'config.labelColors', 'config.labelShapes', 'config.labelStyles',
    'config.seriesStyles', 'config.seriesColors', 'config.labelPointStyles',
    'config.shapeStyles', 'config.pointStyles', 'config.summaryStyles',
    'config.overlayStyles.bySeries', 'config.pointStyleScopes.groups',
    'config.pointStyleScopes.points'
  ]);

  function isCompleteOwnerMap(path, type) {
    return COMPLETE_OWNER_MAP_PATHS.has(path)
      || (type === 'pie' && path === 'config.colors');
  }

  function childPayloadPath(path, key) {
    return path ? path + '.' + key : key;
  }

  function mergePayloadWithDefaultsRecursive(defaultValue, payloadValue, cloneFn, type, path = '') {
    if (payloadValue === undefined) {
      return cloneValue(defaultValue, cloneFn);
    }
    if (defaultValue === undefined || isCompleteOwnerMap(path, type)) {
      return cloneValue(payloadValue, cloneFn);
    }
    if (payloadValue === null || defaultValue === null) {
      return cloneValue(payloadValue, cloneFn);
    }
    if (Array.isArray(payloadValue)) {
      return cloneValue(payloadValue, cloneFn);
    }
    if (Array.isArray(defaultValue)) {
      return cloneValue(payloadValue, cloneFn);
    }
    if (isPlainObject(defaultValue) && isPlainObject(payloadValue)) {
      const merged = {};
      const keys = new Set([...Object.keys(defaultValue), ...Object.keys(payloadValue)]);
      keys.forEach(key => {
        const hasPayloadKey = Object.prototype.hasOwnProperty.call(payloadValue, key);
        if (!hasPayloadKey) {
          merged[key] = cloneValue(defaultValue[key], cloneFn);
          return;
        }
        merged[key] = mergePayloadWithDefaultsRecursive(defaultValue[key], payloadValue[key], cloneFn, type, childPayloadPath(path, key));
      });
      return merged;
    }
    return cloneValue(payloadValue, cloneFn);
  }

  function mergePayloadWithDefaults(payload, defaults, cloneFn, type) {
    if (!payload || typeof payload !== 'object') {
      return cloneValue(defaults, cloneFn);
    }
    if (!defaults || typeof defaults !== 'object') {
      return cloneValue(payload, cloneFn);
    }
    return mergePayloadWithDefaultsRecursive(defaults, payload, cloneFn, type);
  }

  const WORKSPACE_ENSURE_TIMEOUT_MS = 12000;
  const WORKSPACE_RESTORE_SETTLE_FRAMES = 2;

  async function workspacePromiseWithTimeout(promise, timeoutMs, meta = {}) {
    const label = meta.label || 'workspace-promise';
    const tabId = meta.tabId || null;
    const type = meta.type || null;
    let timer = null;
    let timedOut = false;
    const timerApi = typeof window !== 'undefined' && typeof window.setTimeout === 'function'
      ? { set: window.setTimeout.bind(window), clear: window.clearTimeout.bind(window) }
      : { set: setTimeout, clear: clearTimeout };
    const timeout = new Promise(resolve => {
      timer = timerApi.set(() => {
        timedOut = true;
        console.warn('Debug: workspace async step timed out', {
          label,
          tabId,
          type,
          timeoutMs
        });
        resolve({ timedOut: true, label });
      }, Math.max(250, Number(timeoutMs) || WORKSPACE_ENSURE_TIMEOUT_MS));
    });
    try {
      const result = await Promise.race([Promise.resolve(promise), timeout]);
      return timedOut ? { timedOut: true, label } : { timedOut: false, value: result };
    } finally {
      if (timer !== null) {
        try { timerApi.clear(timer); } catch (_err) {}
      }
    }
  }

  function cloneWorkspaceApplyValue(value, cloneFn, key = null) {
    if (Array.isArray(value)) {
      return value.map(item => cloneWorkspaceApplyValue(item, cloneFn, null));
    }
    if (isPlainObject(value)) {
      const cloned = {};
      Object.keys(value).forEach(childKey => {
        cloned[childKey] = cloneWorkspaceApplyValue(value[childKey], cloneFn, childKey);
      });
      return cloned;
    }
    return cloneValue(value, cloneFn);
  }

  function mergeWorkspaceApplyPayloadWithDefaults(payload, defaults, cloneFn, type, path = '', prepared = false) {
    if (payload === undefined) {
      return cloneWorkspaceApplyValue(defaults, cloneFn);
    }
    if (defaults === undefined || payload === null || defaults === null || isCompleteOwnerMap(path, type)) {
      return prepared ? payload : cloneWorkspaceApplyValue(payload, cloneFn);
    }
    if (Array.isArray(payload)) {
      return prepared ? payload : cloneWorkspaceApplyValue(payload, cloneFn);
    }
    if (Array.isArray(defaults)) {
      return prepared ? payload : cloneWorkspaceApplyValue(payload, cloneFn);
    }
    if (isPlainObject(defaults) && isPlainObject(payload)) {
      const merged = {};
      const keys = new Set([...Object.keys(defaults), ...Object.keys(payload)]);
      keys.forEach(childKey => {
        const hasPayloadKey = Object.prototype.hasOwnProperty.call(payload, childKey);
        merged[childKey] = hasPayloadKey
          ? mergeWorkspaceApplyPayloadWithDefaults(payload[childKey], defaults[childKey], cloneFn, type, childPayloadPath(path, childKey), prepared)
          : cloneWorkspaceApplyValue(defaults[childKey], cloneFn, childKey);
      });
      return merged;
    }
    return prepared ? payload : cloneWorkspaceApplyValue(payload, cloneFn);
  }

  function resolveWorkspaceConfigForType(type) {
    if (!type) {
      return null;
    }
    const registry = Main?.components?.registry;
    if (!registry || typeof registry !== 'object') {
      return null;
    }
    return registry[type] || null;
  }

  function captureBaselineDefaultPayload(type, config, cloneFn) {
    if (!config || typeof config.createEmptyPayload !== 'function') {
      return null;
    }
    try {
      const baseline = config.createEmptyPayload();
      return cloneValue(baseline, cloneFn);
    } catch (err) {
      console.error('captureBaselineDefaultPayload error', { type, err });
      return null;
    }
  }

  function enforceImmutableDefaultTheme(type, payload) {
    if (!payload || typeof payload !== 'object') {
      return payload;
    }
    const colorSchemes = Shared.colorSchemes;
    if (!colorSchemes || typeof colorSchemes.applyDefaultToPayload !== 'function') {
      return payload;
    }
    try {
      return colorSchemes.applyDefaultToPayload(type, payload) || payload;
    } catch (err) {
      console.error('enforceImmutableDefaultTheme error', { type, err });
      return payload;
    }
  }

  function sanitizeDefaultPayloadVolatileState(type, payload, baseline, cloneFn) {
    if (!payload || typeof payload !== 'object') {
      return payload;
    }
    const next = enforceImmutableDefaultTheme(type, cloneValue(payload, cloneFn) || payload);
    const nextConfig = isPlainObject(next.config) ? next.config : {};
    next.config = nextConfig;
    const baselineConfig = isPlainObject(baseline?.config) ? baseline.config : {};
    const baselineStats = isPlainObject(baselineConfig.stats) ? baselineConfig.stats : null;
    const baselineRegression = isPlainObject(baselineConfig.regression) ? baselineConfig.regression : null;
    let strippedGraphSizing = false;

    if (baselineStats) {
      nextConfig.stats = cloneValue(baselineStats, cloneFn);
    } else if (Object.prototype.hasOwnProperty.call(nextConfig, 'stats')) {
      delete nextConfig.stats;
    }

    if (baselineRegression) {
      nextConfig.regression = cloneValue(baselineRegression, cloneFn);
    } else if (Object.prototype.hasOwnProperty.call(nextConfig, 'regression')) {
      const regression = nextConfig.regression;
      if (isPlainObject(regression)) {
        delete regression.summary;
        delete regression.resultsHtml;
        delete regression.reportHtml;
        delete regression.lastRunVersion;
        delete regression.contextSignature;
        delete regression.contextVersion;
        delete regression.precomputedStats;
        delete regression.precomputedSignature;
      }
    }

    if (Object.prototype.hasOwnProperty.call(baseline || {}, 'stats')) {
      next.stats = cloneValue(baseline.stats, cloneFn);
    } else if (Object.prototype.hasOwnProperty.call(next, 'stats')) {
      delete next.stats;
    }

    if (isPlainObject(next.meta) && Object.prototype.hasOwnProperty.call(next.meta, 'graphSizing')) {
      delete next.meta.graphSizing;
      strippedGraphSizing = true;
      if (!Object.keys(next.meta).length) {
        delete next.meta;
      }
    }

    console.debug('Debug: sanitizeDefaultPayloadVolatileState applied', {
      type,
      hasBaselineStats: !!baselineStats,
      hasBaselineRegression: !!baselineRegression,
      strippedGraphSizing
    });
    return next;
  }

  namespace.mergePayloadWithDefaults = function mergePayloadWithDefaultsForWorkspace(type, payload, defaults, options = {}) {
    const cloneFn = options.cloneFn;
    const merged = mergePayloadWithDefaults(payload, defaults, cloneFn, type);
    console.debug('Debug: mergePayloadWithDefaults applied', {
      type,
      hasPayload: !!payload,
      hasDefaults: !!defaults,
      hasMerged: !!merged
    });
    return merged;
  };

  namespace.hideWorkspaceElement = function hideWorkspaceElement(config) {
    const element = config?.activeElement || config?.element;
    if (!element) return;
    element.setAttribute('hidden', 'hidden');
    element.style.display = 'none';
  };

  namespace.hideAllWorkspaces = function hideAllWorkspaces(workspaces) {
    if (!workspaces) return;
    Object.values(workspaces).forEach(namespace.hideWorkspaceElement);
  };

  namespace.ensureDefaultPayload = function ensureDefaultPayload(session, type, config, { allowUnmounted = false } = {}) {
    const cloneRaw = session?.fastClonePayload || session?.clonePayload;
    const cloneFn = typeof cloneRaw === 'function'
      ? value => cloneRaw.call(session, value)
      : null;
    if (moduleState.workspaceDefaults[type]) {
      try {
        const cachedClone = cloneValue(moduleState.workspaceDefaults[type], cloneFn);
        const baseline = captureBaselineDefaultPayload(type, config, cloneFn);
        const sanitizedCached = sanitizeDefaultPayloadVolatileState(type, cachedClone, baseline, cloneFn);
        return normalizeDefaultPayloadForType(type, sanitizedCached);
      } catch (err) {
        console.error('ensureDefaultPayload cached clone error', { type, err });
        const fallbackClone = cloneValue(moduleState.workspaceDefaults[type], null);
        const baseline = captureBaselineDefaultPayload(type, config, null);
        const sanitizedFallback = sanitizeDefaultPayloadVolatileState(type, fallbackClone, baseline, null);
        return normalizeDefaultPayloadForType(type, sanitizedFallback);
      }
    }
    if (!session || typeof cloneFn !== 'function' || !config) {
      console.debug('Debug: ensureDefaultPayload skipped', {
        hasSession: !!session,
        hasClone: typeof cloneFn === 'function',
        hasConfig: !!config,
        type
      });
      return null;
    }
    const workspaceInitialized = namespace.isWorkspaceInitialized(type);
    const requiresWorkspaceInitialization = !!config?.element;
    if (requiresWorkspaceInitialization && !workspaceInitialized && !allowUnmounted) {
      console.debug('Debug: ensureDefaultPayload deferred until workspace initialization', { type });
      return null;
    }
    const resolveEmptyPayload = () => {
      let emptyPayload = null;
      if (typeof config.createEmptyPayload === 'function') {
        try {
          emptyPayload = config.createEmptyPayload();
          console.debug('Debug: ensureDefaultPayload using createEmptyPayload', { type, hasPayload: !!emptyPayload });
        } catch (err) {
          console.error('ensureDefaultPayload empty payload error', { type, err });
          emptyPayload = null;
        }
      }
      if (emptyPayload) {
        return emptyPayload;
      }
      console.debug('Debug: ensureDefaultPayload immutable factory unavailable', { type });
      return null;
    };
    try {
      let payload = resolveEmptyPayload();
      if (!payload) {
        console.debug('Debug: ensureDefaultPayload payload unavailable', { type });
        return null;
      }
      // The immutable factory is sufficient for a cold linked owner. Do not
      // capture a layout from a component that has not mounted yet.
      if (requiresWorkspaceInitialization && !workspaceInitialized) {
        return normalizeDefaultPayloadForType(type, enforceImmutableDefaultTheme(type, cloneValue(payload, cloneFn)));
      }
      cacheWorkspaceDefaultPayload(type, payload, cloneFn);
      console.debug('Debug: workspace default captured', { type, hasPayload: !!moduleState.workspaceDefaults[type] });
      const layoutGetter = (typeof config.getDefaultLayoutState === 'function')
        ? config.getDefaultLayoutState
        : (typeof config.getLayoutState === 'function' ? config.getLayoutState : null);
      if (layoutGetter) {
        try {
          const layout = layoutGetter();
          cacheWorkspaceDefaultLayout(type, layout, cloneFn);
          console.debug('Debug: workspace layout default captured', {
            type,
            hasLayout: !!moduleState.workspaceLayoutDefaults[type]
          });
        } catch (layoutErr) {
          console.error('ensureDefaultPayload layout capture error', { type, err: layoutErr });
        }
      }
      try {
        const clonedDefault = cloneValue(moduleState.workspaceDefaults[type], cloneFn);
        return normalizeDefaultPayloadForType(type, clonedDefault);
      } catch (cloneErr) {
        console.error('ensureDefaultPayload return clone error', { type, err: cloneErr });
        return normalizeDefaultPayloadForType(type, cloneValue(moduleState.workspaceDefaults[type], null));
      }
    } catch (err) {
      console.error('ensureDefaultPayload error', { type, err });
      return null;
    }
  };

  namespace.setWorkspaceDefaultPayload = function setWorkspaceDefaultPayload(session, type, payload) {
    if (!type) {
      console.debug('Debug: setWorkspaceDefaultPayload skipped', { reason: 'missing-type' });
      return false;
    }
    if (!payload || typeof payload !== 'object') {
      console.debug('Debug: setWorkspaceDefaultPayload skipped', { type, reason: 'invalid-payload' });
      return false;
    }
    const cloneRaw = session?.fastClonePayload || session?.clonePayload;
    const cloneFn = typeof cloneRaw === 'function'
      ? value => cloneRaw.call(session, value)
      : null;
    let cloned = null;
    if (typeof cloneFn === 'function') {
      try {
        cloned = cloneFn(payload);
      } catch (err) {
        console.error('setWorkspaceDefaultPayload clone via session failed', { type, err });
      }
    }
    if (!cloned) {
      try {
        cloned = JSON.parse(JSON.stringify(payload));
      } catch (err) {
        console.error('setWorkspaceDefaultPayload JSON clone failed', { type, err });
        return false;
      }
    }
    const config = resolveWorkspaceConfigForType(type);
    const baseline = captureBaselineDefaultPayload(type, config, cloneFn);
    cloned = sanitizeDefaultPayloadVolatileState(type, cloned, baseline, cloneFn);
    cacheWorkspaceDefaultPayload(type, cloned, cloneFn);
    console.debug('Debug: workspace default payload overridden', {
      type,
      hasPayload: !!moduleState.workspaceDefaults[type]
    });
    return true;
  };

  function resolveWorkspacePayloadSizingOwner(type, options = {}) {
    const nested = options?.payloadSizingOptions && typeof options.payloadSizingOptions === 'object'
      ? options.payloadSizingOptions
      : {};
    let tabId = String(
      nested.tabId
      || nested.workspaceTabId
      || nested.ownerTabId
      || options.tabId
      || options.workspaceTabId
      || options.ownerTabId
      || ''
    ).trim();

    if (!tabId) {
      const activeTab = Main.session?.getActiveTab?.() || null;
      if (activeTab && !activeTab.isWelcome && String(activeTab.type || '') === String(type || '')) {
        tabId = String(activeTab.id || '').trim();
      }
    }

    let sessionGeneration = Number(
      nested.sessionGeneration
      || nested.ownerSessionGeneration
      || options.sessionGeneration
      || options.ownerSessionGeneration
      || 0
    ) || 0;
    if (tabId && sessionGeneration <= 0) {
      try {
        sessionGeneration = Number(Shared.workspaceTabs?.getSessionRecord?.(tabId, type)?.generation) || 0;
      } catch (_err) {
        sessionGeneration = 0;
      }
    }

    return {
      tabId: tabId || null,
      sessionGeneration: sessionGeneration > 0 ? sessionGeneration : 0,
      element: nested.element || options.element || null
    };
  }

  function buildWorkspacePayloadSizingOptions(options, owner, hasAuthoritativeLayoutState, context) {
    const nested = options?.payloadSizingOptions && typeof options.payloadSizingOptions === 'object'
      ? options.payloadSizingOptions
      : {};
    return {
      ...nested,
      context: nested.context || context,
      tabId: owner?.tabId || null,
      sessionGeneration: Number(owner?.sessionGeneration) || 0,
      element: owner?.element || nested.element || undefined,
      authoritativeLayoutState: hasAuthoritativeLayoutState
    };
  }

  namespace.applyWorkspacePayload = function applyWorkspacePayload(config, payload, options = {}) {
    if (!config || payload === undefined) {
      console.debug('Debug: applyWorkspacePayload skipped', { hasConfig: !!config, hasPayload: payload !== undefined });
      return false;
    }
    const label = config.type || 'workspace';
    // Capture sizing ownership before loadFromPayload/loadFromFile can cross an async boundary.
    // Every later retry must remain tied to this initiating tab/session generation.
    const payloadSizingOwner = resolveWorkspacePayloadSizingOwner(label, options);
    const hasAuthoritativeLayoutState = options?.authoritativeLayoutState === true
      || options?.hasAuthoritativeLayoutState === true
      || !!options?.layoutStatePresent;
    const skipManagedPayloadSizing = hasAuthoritativeLayoutState
      && typeof config.applyLayoutState === 'function';
    const shouldApplyPayloadSizing = !options?.skipPayloadSizing
      && !skipManagedPayloadSizing
      && !!Shared.graphSizing?.applyPayloadSizingForType;
    if (skipManagedPayloadSizing) {
      console.debug('Debug: workspace payload sizing skipped', {
        type: label,
        reason: 'authoritative-layout-state'
      });
    }
    const complete = (result, asyncLoad, reason) => {
      if (result === false || options.canCommit?.() === false) return false;
      if (shouldApplyPayloadSizing && (!asyncLoad || payloadSizingOwner.tabId || payloadSizingOwner.element)) {
        Shared.graphSizing.applyPayloadSizingForType(label, payload,
          buildWorkspacePayloadSizingOptions(options, payloadSizingOwner, hasAuthoritativeLayoutState, reason));
      }
      return true;
    };
    const failed = err => {
      console.error('applyWorkspacePayload error', { type: label, err });
      return false;
    };
    try {
      let result;
      let reason;
      if (typeof config.loadFromPayload === 'function') {
        result = config.loadFromPayload(payload, options);
        reason = 'workspace-payload-' + label;
      } else if (typeof config.loadFromFile === 'function') {
        const blob = new (window.Blob || Blob)([JSON.stringify(payload)], { type: 'application/json' });
        Shared.fileIO?.registerPayloadBlob?.(blob, payload);
        result = config.loadFromFile(blob, options);
        reason = 'workspace-blob-' + label;
      } else {
        return false;
      }
      return result && typeof result.then === 'function'
        ? Promise.resolve(result).then(value => complete(value, true, reason)).catch(failed)
        : complete(result, false, reason);
    } catch (err) {
      return failed(err);
    }
  };

  namespace.showWorkspaceForTab = function showWorkspaceForTab(params) {
    const {
      tab,
      options = {},
      dom,
      workspaces,
      session,
      workspaceState
    } = params || {};
    const activationErrorAtStart = tab?.activationError;
    const hasNewActivationError = () => !!tab?.activationError && tab.activationError !== activationErrorAtStart;
    if (!tab || !tab.type) {
      namespace.showGraphSelection({ dom, workspaces, reason: 'no-type' });
      return;
    }
    const activeTabId = String(workspaceState?.activeTabId || '').trim();
    if (activeTabId && activeTabId !== String(tab.id || '').trim()) {
      console.debug('Debug: stale workspace activation skipped', {
        tabId: tab.id,
        activeTabId,
        type: tab.type,
        reason: options.reason || 'workspace-view'
      });
      return false;
    }
    const config = workspaces ? workspaces[tab.type] : null;
    const activationToken = ++moduleState.activationSequence;
    if (!config) {
      console.warn('Unknown workspace type', { type: tab?.type });
      namespace.showGraphSelection({ dom, workspaces, reason: 'unknown-type' });
      return;
    }
    if (workspaceState && !workspaceState.loadedWorkspaces) {
      workspaceState.loadedWorkspaces = {};
    }
    if (workspaceState && !workspaceState.renderedWorkspaceByType) {
      workspaceState.renderedWorkspaceByType = {};
    }
    const loadedWorkspaces = workspaceState?.loadedWorkspaces || {};
    let fallbackDrawReason = null;
    let renderCacheRestored = false;
    const cachedWorkspace = loadedWorkspaces[tab.id] || null;
    // New owners can create their payload during hydration (e.g. Venn), but
    // must not expose controls before the matching layout is initialized.
    const canonicalBootstrap = tab.payload == null || (!tab.loadedFromArchive && !cachedWorkspace
      && tab.layoutState === null && tab.layoutSignature === null);
    Main.workspacePresentation?.stage(tab, { canonicalBootstrap });
    const requiresLinkedSummaryAdmission = session?.hasPendingLinkedSummaryTable?.(tab) === true;
    const renderedWorkspaceByType = workspaceState?.renderedWorkspaceByType || {};
    const renderedTabForType = renderedWorkspaceByType[tab.type] || null;
    const targetPayloadSignature = tab.payloadSignature !== undefined ? tab.payloadSignature : null;
    const targetLayoutSignature = tab.layoutSignature !== undefined ? tab.layoutSignature : null;
    const activationSourceKeys = ['payload', 'layoutState', 'payloadSignature', 'layoutSignature',
      'payloadVersion', 'layoutVersion', 'renderCommitVersion', 'archiveRenderCache', 'renderCache'];
    const activationSource = activationSourceKeys.map(key => tab[key]);
    const prepared = Main.workspacePreparation?.take(tab) || null;
    const hadArchiveRenderCache = !!tab.archiveRenderCache;
    const archiveRenderCache = prepared?.renderCache || ((typeof session?.peekArchiveRenderCache === 'function')
      ? session.peekArchiveRenderCache(tab, {
          reason: options.reason || 'workspace-view',
          type: tab.type,
          payloadSignature: targetPayloadSignature,
          layoutSignature: targetLayoutSignature
        })
      : null);
    const renderCache = tab.renderCache || archiveRenderCache || null;
    const renderCacheIsArchiveBacked = !!(archiveRenderCache || renderCache?.archiveBacked);
    const renderPayloadSignature = renderCache?.payloadSignature ?? tab.renderCacheSignature ?? tab.archiveRenderCacheSignature ?? null;
    const renderLayoutSignature = renderCache?.layoutSignature ?? tab.renderCacheLayoutSignature ?? tab.archiveRenderCacheLayoutSignature ?? null;
    const renderCacheOwnerTabId = renderCache?.tabId ?? tab.renderCacheTabId ?? null;
    const cartesianCacheProvenance = renderCache?.cache?.__graphitixRenderCache?.cartesianLayout || null;
    const cartesianCacheProvenanceValid = !cartesianCacheProvenance || (
      cartesianCacheProvenance.complete === true
      && String(cartesianCacheProvenance.owner?.tabId || '') === String(tab.id)
      && String(cartesianCacheProvenance.owner?.component || '') === String(tab.type)
      && Number(cartesianCacheProvenance.publicationGeneration) > 0
      && cartesianCacheProvenance.payloadSignature === targetPayloadSignature
      && cartesianCacheProvenance.layoutSignature === targetLayoutSignature
    );
    const isSameComponentTabSwitch = !!(renderedTabForType && renderedTabForType !== tab.id);
    const hasRenderCacheValidator = typeof config.canRestoreRenderCache === 'function';
    const hasRenderCacheRestoreHook = typeof config.restoreRenderCache === 'function';
    const renderCacheUnavailableReasons = [];
    if (options.forceReload) { renderCacheUnavailableReasons.push('forceReload'); }
    if (!renderCache) { renderCacheUnavailableReasons.push('missing-wrapper'); }
    if (renderCache && !renderCache.cache) { renderCacheUnavailableReasons.push('missing-cache-payload'); }
    if (renderCacheOwnerTabId && String(renderCacheOwnerTabId) !== String(tab.id)) { renderCacheUnavailableReasons.push('owner-tab-mismatch'); }
    if (renderPayloadSignature !== targetPayloadSignature) { renderCacheUnavailableReasons.push('payload-signature-mismatch'); }
    const layoutSignatureMatches = renderLayoutSignature === targetLayoutSignature;
    if (!layoutSignatureMatches) { renderCacheUnavailableReasons.push('layout-signature-mismatch'); }
    if (!cartesianCacheProvenanceValid) { renderCacheUnavailableReasons.push('cartesian-publication-provenance-mismatch'); }
    if (!hasRenderCacheRestoreHook) { renderCacheUnavailableReasons.push('missing-restore-hook'); }
    const hasBasicRestorableRenderCache = !!(!options.forceReload
      && renderCache
      && renderCache.cache
      && (!renderCacheOwnerTabId || String(renderCacheOwnerTabId) === String(tab.id))
      && renderPayloadSignature === targetPayloadSignature
      && layoutSignatureMatches
      && cartesianCacheProvenanceValid
      && hasRenderCacheRestoreHook);
    if (renderCache && !hasBasicRestorableRenderCache) {
      console.debug('Debug: workspace render cache basic validation failed', {
        tabId: tab.id,
        type: tab.type,
        reasons: renderCacheUnavailableReasons,
        reasonText: renderCacheUnavailableReasons.join('|'),
        renderCacheOwnerTabId,
        targetPayloadSignatureLength: targetPayloadSignature ? String(targetPayloadSignature).length : 0,
        renderPayloadSignatureLength: renderPayloadSignature ? String(renderPayloadSignature).length : 0,
        targetLayoutSignatureLength: targetLayoutSignature ? String(targetLayoutSignature).length : 0,
        renderLayoutSignatureLength: renderLayoutSignature ? String(renderLayoutSignature).length : 0
      });
      emitRenderCacheEvent({
        tabId: tab.id,
        component: tab.type,
        phase: 'eligibility',
        outcome: 'rejected',
        reason: renderCacheUnavailableReasons[0] || 'basic-validation-failed',
        source: renderCacheIsArchiveBacked ? 'archive' : 'runtime',
        cacheOwnerTabId: renderCacheOwnerTabId,
        payloadSignature: renderPayloadSignature,
        layoutSignature: renderLayoutSignature,
        details: { reasons: renderCacheUnavailableReasons.slice() }
      });
    } else if (!renderCache) {
      emitRenderCacheEvent({
        tabId: tab.id,
        component: tab.type,
        phase: 'eligibility',
        outcome: 'miss',
        reason: hadArchiveRenderCache ? 'archive-cache-unusable' : 'cache-absent',
        source: hadArchiveRenderCache ? 'archive' : 'none',
        payloadSignature: targetPayloadSignature,
        layoutSignature: targetLayoutSignature
      });
    }
    let renderCacheValidationDeferred = false;
    const validateRenderCacheForRestore = stage => {
      if (!hasBasicRestorableRenderCache) {
        return false;
      }
      if (!hasRenderCacheValidator) {
        // No component-specific validator — the basic check (cache present + restore
        // hook + signature match) is sufficient. Returning false here used to cause
        // 9 of 11 component types (venn, line, heatmap, surface, pca, pie, hist,
        // roc, survival) to silently bypass their render cache and re-draw on every
        // activation, even after a clean reopen. Components that need stricter
        // validation can opt in by exporting canRestoreRenderCache.
        return true;
      }
      try {
        const validationResult = config.canRestoreRenderCache(renderCache.cache, {
          tab,
          tabId: tab.id,
          type: tab.type,
          payload: tab.payload || null,
          payloadSignature: targetPayloadSignature,
          layoutSignature: targetLayoutSignature,
          renderCache,
          reason: options.reason || 'workspace-view',
          validationStage: stage || 'workspace-view'
        });
        if (validationResult === true) {
          emitRenderCacheEvent({
            tabId: tab.id,
            component: tab.type,
            phase: 'component-validation',
            outcome: 'accepted',
            reason: stage || 'workspace-view',
            source: renderCacheIsArchiveBacked ? 'archive' : 'runtime',
            cacheOwnerTabId: renderCacheOwnerTabId,
            payloadSignature: renderPayloadSignature,
            layoutSignature: renderLayoutSignature
          });
          return true;
        }
        if (validationResult === false) {
          emitRenderCacheEvent({
            tabId: tab.id,
            component: tab.type,
            phase: 'component-validation',
            outcome: 'rejected',
            reason: 'component-validator-rejected',
            source: renderCacheIsArchiveBacked ? 'archive' : 'runtime',
            cacheOwnerTabId: renderCacheOwnerTabId,
            payloadSignature: renderPayloadSignature,
            layoutSignature: renderLayoutSignature
          });
          return false;
        }
        // Lazy registry hooks can exist before the component bundle has loaded.
        // In that case, keep the archive cache on the restore path and let the
        // real component validator run after ensure()/init().
        renderCacheValidationDeferred = true;
        console.debug('Debug: workspace render cache validation deferred', {
          tabId: tab.id,
          type: tab.type,
          stage: stage || 'workspace-view',
          hasArchiveRenderCache: hadArchiveRenderCache
        });
        return !!hadArchiveRenderCache;
      } catch (err) {
        console.error('workspace render cache validation error', { type: tab.type, err });
        return false;
      }
    };
    let canRestoreRender = validateRenderCacheForRestore('pre-ensure');
    // Structural isolation guard:
    // For per-tab DOM workspaces, runtime (non-archive) render cache restore can
    // replay serialized markup without guaranteed interactive bindings. That can
    // leave controls visually present but behaviorally stale after tab switches.
    // During ordinary in-session activation, prefer live per-tab DOM reuse or a
    // normal payload/layout draw path. Keep archive-backed restore enabled for
    // reopen/recovery flows where no live interactive DOM exists.
    if (canRestoreRender && config.perTabDomInstances === true && !renderCacheIsArchiveBacked) {
      canRestoreRender = false;
      renderCacheUnavailableReasons.push('runtime-cache-restore-disabled-for-per-tab');
      console.debug('Debug: workspace runtime render cache restore disabled for per-tab isolation', {
        tabId: tab.id,
        type: tab.type,
        reason: options.reason || 'workspace-view'
      });
    }
    if (renderCacheValidationDeferred && !canRestoreRender) {
      console.debug('Debug: workspace render cache unavailable after deferred validation', {
        tabId: tab.id,
        type: tab.type
      });
    }
    const deferInitialDraw = canRestoreRender || options.awaitReadyForRestore === true;
    if (isSameComponentTabSwitch && canRestoreRender) {
      console.debug('Debug: workspace same-component render cache restore allowed', {
        tabId: tab.id,
        type: tab.type,
        renderedTabForType,
        renderCacheOwnerTabId,
        payloadSignatureMatched: renderPayloadSignature === targetPayloadSignature,
        layoutSignatureMatched: layoutSignatureMatches,
        hasRenderCacheValidator
      });
    } else if (isSameComponentTabSwitch && !canRestoreRender) {
      console.debug('Debug: workspace same-component render cache unavailable', {
        tabId: tab.id,
        type: tab.type,
        renderedTabForType,
        renderCacheOwnerTabId,
        renderCacheOwnerMatched: !renderCacheOwnerTabId || String(renderCacheOwnerTabId) === String(tab.id),
        hasRenderCache: !!(renderCache && renderCache.cache),
        payloadSignatureMatched: renderPayloadSignature === targetPayloadSignature,
        layoutSignatureMatched: layoutSignatureMatches,
        hasRenderCacheValidator,
        validationDeferred: renderCacheValidationDeferred,
        hasRestoreHook: typeof config.restoreRenderCache === 'function',
        reasonText: renderCacheUnavailableReasons.join('|')
      });
    }
    const activeWorkspaceElement = Shared.workspaceTabs?.ensureMountedRoot
      ? (Shared.workspaceTabs.ensureMountedRoot(tab, config, {
          reason: options.reason || 'workspace-view-prepare'
        }) || config.element)
      : config.element;
    const buildWorkspaceEnsureOptions = reason => ({
      root: activeWorkspaceElement,
      tabId: tab.id,
      workspaceActivationToken: activationToken,
      tab,
      type: tab.type,
      restoreRenderCache: canRestoreRender,
      skipInitialDraw: deferInitialDraw,
      suppressDraw: deferInitialDraw,
      suppressAutoDraw: deferInitialDraw,
      suppressResizeDraw: deferInitialDraw,
      suppressStatsRecompute: deferInitialDraw,
      passiveControls: deferInitialDraw,
      reason: reason || options.reason || 'workspace-ensure'
    });
    if (config.perTabDomInstances === true) {
      config.activeElement = activeWorkspaceElement;
    }
    const preparedLayoutState = Shared.componentLayout?.withTabLayoutOverrides
      ? Shared.componentLayout.withTabLayoutOverrides(tab.layoutState, tab)
      : tab.layoutState;
    namespace.hideAllWorkspaces(workspaces);
    if (dom?.welcomeScreen) {
      dom.welcomeScreen.style.display = 'none';
    }
    namespace.setAppHeaderVisibility(dom, false, { reason: 'workspace-view', tabId: tab.id, type: tab.type });
    namespace.hideWorkspaceElement(config);
    const visibleWorkspaceElement = config.activeElement || config.element;
    // A reopened cold root stays measurable, but its unfinished controls/table
    // cannot be seen or edited before the owning graph is published.
    const coldRestore = tab.loadedFromArchive === true && !cachedWorkspace;
    const finishPresentation = (coldRestore || canonicalBootstrap) && visibleWorkspaceElement
      ? Main.workspacePresentation?.beginActivation(tab, visibleWorkspaceElement, {
          canonicalBootstrap,
          restoreRenderCache: canRestoreRender,
          prepared: !!prepared,
          preparedBytes: prepared?.bytes || 0,
          bundleRequired: !window.Components?.[tab.type]
        })
      : null;
    if (visibleWorkspaceElement) {
      visibleWorkspaceElement.removeAttribute('hidden');
      visibleWorkspaceElement.style.display = '';
    }
    if (Shared.workspaceTabs?.ensureActiveSession) {
      Shared.workspaceTabs.ensureActiveSession(tab, tab.type, {
        reason: options.reason || 'workspace-view-prepare-session'
      });
    }
    const alreadyInitialized = namespace.isWorkspaceInitialized(config.type);
    const markInitialized = reason => {
      namespace.markWorkspaceInitialized(config.type, { reason, tabId: tab.id });
    };
    const getWorkspaceSessionRecord = () => Shared.workspaceTabs?.getSessionRecord?.(tab, tab.type) || null;
    const getWorkspaceComponent = () => window.Components?.[tab.type] || null;
    const hasRequiredInteractiveTable = () => {
      if (config.perTabDomInstances !== true || !activeWorkspaceElement) {
        return true;
      }
      if (typeof Shared.hot?.hasRequiredTableForRoot === 'function') {
        return !!Shared.hot.hasRequiredTableForRoot(tab.type, tab.id, activeWorkspaceElement, {
          reason: options.reason || 'workspace-view-bind-check'
        });
      }
      return true;
    };
    const logMissingInteractiveTable = reasonText => {
      console.debug('Debug: workspace bound-root reuse blocked until table exists', {
        tabId: tab.id,
        type: tab.type,
        reason: reasonText || options.reason || 'workspace-bind-check',
        hasTableHost: !!Shared.hot?.rootHasTableHost?.(activeWorkspaceElement)
      });
    };
    let didRuntimeRebindForActivation = false;
    const bindPerTabRootIfNeeded = reason => {
      if (config.perTabDomInstances !== true || !activeWorkspaceElement) {
        return false;
      }
      const record = getWorkspaceSessionRecord();
      const component = getWorkspaceComponent();
      if (!component || typeof component.init !== 'function') {
        return false;
      }
      if (record?.dom?.bound && config.__activeRuntimeTabId && String(config.__activeRuntimeTabId) === String(tab.id)) {
        if (hasRequiredInteractiveTable()) {
          console.debug('Debug: workspace per-tab root already active', {
            tabId: tab.id,
            type: tab.type,
            reason: reason || options.reason || 'bind-per-tab-root'
          });
          return false;
        }
        logMissingInteractiveTable(`${reason || options.reason || 'bind-per-tab-root'}-already-active`);
      }
      let currentComponentRoot = null;
      if (component.ready && typeof component.__getState === 'function') {
        try {
          const componentState = component.__getState();
          currentComponentRoot = componentState?.ui?.root || componentState?.root || null;
        } catch (err) {
          currentComponentRoot = null;
        }
      }
      if (component.ready && currentComponentRoot === activeWorkspaceElement) {
        if (hasRequiredInteractiveTable()) {
          if (record) {
            record.dom = record.dom || {};
            record.dom.bound = true;
            record.dom.boundAt = Date.now();
          }
          config.__activeRuntimeTabId = tab.id;
          didRuntimeRebindForActivation = false;
          console.debug('Debug: workspace per-tab root already bound', {
            tabId: tab.id,
            type: tab.type,
            reason: reason || options.reason || 'bind-per-tab-root'
          });
          return true;
        }
        logMissingInteractiveTable(`${reason || options.reason || 'bind-per-tab-root'}-component-root`);
      }
      const bindReason = reason || options.reason || 'bind-per-tab-root';
      const markDomBound = reasonText => {
        const nextRecord = getWorkspaceSessionRecord();
        if (nextRecord) {
          nextRecord.dom = nextRecord.dom || {};
          nextRecord.dom.root = activeWorkspaceElement;
          nextRecord.dom.bound = true;
          nextRecord.dom.boundAt = Date.now();
        }
        config.__activeRuntimeTabId = tab.id;
        console.debug('Debug: workspace per-tab root bound', {
          tabId: tab.id,
          type: tab.type,
          reason: reasonText || bindReason
        });
      };
      const isComponentBoundToActiveRoot = () => {
        if (!component || !activeWorkspaceElement) {
          return false;
        }
        if (String(component.__boundTabId || '') !== String(tab.id || '')) {
          return false;
        }
        if (!hasRequiredInteractiveTable()) {
          logMissingInteractiveTable(`${bindReason}-component-sentinel`);
          return false;
        }
        const sentinel = component.__domSentinel || null;
        if (sentinel && activeWorkspaceElement.contains?.(sentinel)) {
          return true;
        }
        try {
          if (typeof component.__getState === 'function') {
            const componentState = component.__getState();
            const root = componentState?.ui?.root || componentState?.root || componentState?.activeRoot || null;
            if (root === activeWorkspaceElement) {
              return true;
            }
          }
        } catch (_err) {}
        return false;
      };
      if (isComponentBoundToActiveRoot()) {
        didRuntimeRebindForActivation = false;
        markDomBound(`${bindReason}-already-bound`);
        return true;
      }
      const canUsePassiveRebind = !!(
        record?.dom?.bound
        && record?.dom?.root === activeWorkspaceElement
      );
      if (canUsePassiveRebind) {
        const passiveBindOptions = {
          root: activeWorkspaceElement,
          tab,
          tabId: tab.id,
          type: tab.type,
          restoreRenderCache: canRestoreRender,
          skipInitialDraw: true,
          liveDomFastPath: true,
          liveDomReuse: true,
          passiveControls: true,
          suppressDraw: true,
          suppressAutoDraw: true,
          suppressResizeDraw: true,
          suppressStatsRecompute: true,
          reason: `${bindReason}-passive`
        };
        if (typeof component.ensure === 'function') {
          try {
            const ensureResult = component.ensure(passiveBindOptions);
            if (ensureResult && typeof ensureResult.then === 'function') {
              console.debug('Debug: workspace per-tab passive root bind deferred', {
                tabId: tab.id,
                type: tab.type,
                reason: bindReason
              });
            }
            if (isComponentBoundToActiveRoot()) {
              didRuntimeRebindForActivation = false;
              markDomBound(`${bindReason}-passive`);
              return true;
            }
          } catch (err) {
            console.debug('Debug: workspace per-tab passive root bind failed', {
              tabId: tab.id,
              type: tab.type,
              reason: bindReason,
              err: err?.message || String(err)
            });
          }
        }
      } else {
        console.debug('Debug: workspace passive root bind skipped for uninitialized tab root', {
          tabId: tab.id,
          type: tab.type,
          reason: bindReason,
          hasRecord: !!record,
          domBound: !!record?.dom?.bound
        });
      }
      const previousReady = component.ready;
      try {
        component.ready = false;
        component.init({
          root: activeWorkspaceElement,
          tabId: tab.id,
          type: tab.type,
          restoreRenderCache: canRestoreRender,
          skipInitialDraw: canRestoreRender,
          reason: bindReason
        });
        markDomBound(bindReason);
        didRuntimeRebindForActivation = true;
        return true;
      } catch (err) {
        component.ready = previousReady;
        console.error('workspace per-tab root bind error', { tabId: tab.id, type: tab.type, err });
        setWorkspaceActivationError(tab, { reason: 'per-tab-root-bind-error', err });
        return false;
      }
    };
    const cloneFn = session?.fastClonePayload
      ? value => session.fastClonePayload(value)
      : (session?.clonePayload ? value => session.clonePayload(value) : null);
    const hasRenderableGraphContent = root => {
      if (config.perTabDomInstances !== true) {
        return true;
      }
      if (typeof Shared.componentLifecycle?.hasRenderableGraphContent === 'function') {
        return !!Shared.componentLifecycle.hasRenderableGraphContent(root);
      }
      if (!root || typeof root.querySelector !== 'function') {
        return false;
      }
      const canvases = Array.from(root.querySelectorAll('canvas'));
      if (canvases.some(canvas => Number(canvas.width) > 0 && Number(canvas.height) > 0)) {
        return true;
      }
      const svgs = Array.from(root.querySelectorAll('.svgbox svg, [id$="Plot"] svg, svg'));
      return svgs.some(svg => {
        if (!svg) {
          return false;
        }
        const meaningfulChildren = Array.from(svg.children || []).filter(child => {
          const name = String(child?.tagName || '').toLowerCase();
          return name && name !== 'defs' && name !== 'style' && name !== 'title' && name !== 'desc';
        });
        return meaningfulChildren.length > 0 || String(svg.textContent || '').trim().length > 0;
      });
    };
    const hasPublishedWorkspaceGraphContent = (root, reason = 'workspace-graph-publication-check') => {
      if (typeof config.hasRenderedGraph !== 'function') {
        return hasRenderableGraphContent(root);
      }
      try {
        return config.hasRenderedGraph({
          tab,
          tabId: tab.id,
          type: tab.type,
          root,
          payload: tab.payload || null,
          reason
        }) === true;
      } catch (err) {
        console.warn('workspace rendered-graph validation error', {
          tabId: tab.id,
          type: tab.type,
          reason,
          err
        });
        return false;
      }
    };
    const tabShowsGraph = () => {
      try {
        return session?.readPanelVisibility?.(tab)?.graph !== false;
      } catch (_err) {
        return true;
      }
    };
    const canReuseWorkspaceForActivation = () => {
      const runtimeAlreadyBoundToTarget = config.perTabDomInstances !== true
        || !config.__activeRuntimeTabId
        || String(config.__activeRuntimeTabId) === String(tab.id);
      const mountedTabRoot = config.perTabDomInstances === true
        ? (Shared.workspaceTabs?.getMountedRoot?.(tab, tab.type) || activeWorkspaceElement || null)
        : null;
      const mountedTabRootHasGraph = !tabShowsGraph() || hasPublishedWorkspaceGraphContent(
        mountedTabRoot,
        'workspace-reuse-publication-check'
      );
      if (!mountedTabRootHasGraph && config.perTabDomInstances === true) {
        console.debug('Debug: workspace reuse blocked because mounted graph is empty', {
          tabId: tab.id,
          type: tab.type,
          reason: options.reason || 'workspace-view'
        });
      }
      return !tab.activationError && !requiresLinkedSummaryAdmission
        && Shared.componentLifecycle?.canReuseOwnerDrawPublication?.(tab) !== false
        && !didRuntimeRebindForActivation
        && runtimeAlreadyBoundToTarget
        && mountedTabRootHasGraph
        && !options.forceReload
        && cachedWorkspace
        && cachedWorkspace.tabId === tab.id
        && cachedWorkspace.payloadSignature === targetPayloadSignature
        && cachedWorkspace.layoutSignature === targetLayoutSignature
        && alreadyInitialized;
    };

    const canUseLiveDomFastPath = () => {
      const reasonText = String(options.reason || '').toLowerCase();
      const captureLikeReason = reasonText.includes('warmup')
        || reasonText.includes('archive')
        || reasonText.includes('save')
        || reasonText.includes('snapshot')
        || reasonText.includes('recovery')
        || reasonText.includes('capture-cache')
        || reasonText.includes('cache-prime');
      if (tab.activationError || requiresLinkedSummaryAdmission || options.forceReload || captureLikeReason || config.perTabDomInstances !== true || canRestoreRender) {
        return false;
      }
      const currentCachedWorkspace = cachedWorkspace && cachedWorkspace.tabId === tab.id ? cachedWorkspace : null;
      // Never use the live-DOM fast path for a tab that has not completed a normal
      // workspace initialization cycle. Fresh tabs may already contain template SVG
      // nodes, so checking for graph-like DOM alone can incorrectly bypass component
      // setup and prevent AG Grid/table creation. A completed loadedWorkspaces record
      // is the shared proof that payload, layout, grid/table, and component bindings
      // were previously established for this exact tab.
      if (!currentCachedWorkspace) {
        return false;
      }
      const root = Shared.workspaceTabs?.getMountedRoot?.(tab, tab.type)
        || activeWorkspaceElement
        || Shared.workspaceTabs?.getSessionRecord?.(tab, tab.type)?.dom?.root
        || null;
      if (!root) {
        return false;
      }
      // A newly imported tab can already contain a mounted grid and decorative
      // SVG elements without having published its graph. Only the owning
      // component can certify that the plot itself is ready for DOM reuse.
      if (tabShowsGraph() && !hasPublishedWorkspaceGraphContent(root, 'workspace-live-dom-fast-path-eligibility')) {
        console.debug('Debug: workspace live DOM reuse blocked: owning graph unpublished', {
          tabId: tab.id,
          type: tab.type,
          reason: options.reason || 'workspace-view'
        });
        return false;
      }
      return !!Shared.componentLifecycle?.canReuseLiveDom?.(tab, {
        root,
        cachedWorkspace: currentCachedWorkspace,
        payloadSignature: targetPayloadSignature,
        layoutSignature: targetLayoutSignature,
        forceReload: options.forceReload
      });
    };

    const applyReusedWorkspaceSharedPayloadState = reason => {
      if (!Shared.workspaceTabs?.applySharedPayloadState) {
        return false;
      }
      try {
        return Shared.workspaceTabs.applySharedPayloadState(
          tab,
          tab.type,
          tab.payload && typeof tab.payload === 'object' ? tab.payload : {},
          config,
          { reason: reason || 'workspace-reuse-shared-payload' }
        ) !== false;
      } catch (err) {
        console.debug('Debug: workspace reused shared payload state apply failed', {
          tabId: tab.id,
          type: tab.type,
          reason: reason || 'workspace-reuse-shared-payload',
          err: err?.message || String(err)
        });
        return false;
      }
    };

    const applyLiveDomFastPath = reason => {
      const fastReason = reason || 'live-dom-fast-path';
      if (!canUseLiveDomFastPath()) {
        return false;
      }
      const endPassiveActivation = Shared.componentLifecycle?.beginRestoreTransaction
        ? Shared.componentLifecycle.beginRestoreTransaction(tab.type, {
            tab,
            tabId: tab.id,
            type: tab.type,
            componentKey: tab.type,
            reason: `${fastReason}-passive-bind`,
            passiveControls: true,
            suppressDraw: true,
            suppressAutoDraw: true,
            suppressResizeDraw: true,
            suppressStatsRecompute: true,
            liveDomFastPath: true
          })
        : null;
      try {
        applyReusedWorkspaceSharedPayloadState(`${fastReason}-shared-payload`);
        if (Shared.workspaceTabs?.activateWorkspace) {
          const activated = Shared.workspaceTabs.activateWorkspace(tab, config, {
            reason: fastReason,
            liveDomFastPath: true,
            liveDomReuse: true,
            passiveControls: true,
            suppressDraw: true,
            suppressAutoDraw: true,
            suppressResizeDraw: true,
            suppressStatsRecompute: true
          });
          if (activated === false) throw new Error('Workspace activation hook rejected the owner.');
        }
        // Important: re-run the component's activation hook in passive mode. Reattaching
        // the stored DOM alone leaves shared layout registries and toolbar bindings stale,
        // which later causes exact-layout capture failures. The shared transaction above
        // suppresses any draw/autodraw work that a component activation might otherwise schedule.
        if (typeof config.activateTab === 'function') {
          try {
            const activated = config.activateTab(tab, {
              tabId: tab.id,
              type: tab.type,
              componentKey: tab.type,
              reason: `${fastReason}-activate`,
              passiveControls: true,
              suppressDraw: true,
              suppressAutoDraw: true,
              suppressResizeDraw: true,
              suppressStatsRecompute: true,
              liveDomFastPath: true
            });
            if (activated === false) throw new Error('Workspace passive activation rejected the owner.');
          } catch (err) {
            console.debug('Debug: workspace live DOM passive activation error', {
              tabId: tab.id,
              type: tab.type,
              reason: fastReason,
              err: err?.message || String(err)
            });
            throw err;
          }
        }
        if (Shared.componentLayout?.captureStateFor && !Shared.componentLayout.captureStateFor(tab.type, { tabId: tab.id, exact: true, reason: `${fastReason}-registry-probe` })) {
          const component = getWorkspaceComponent();
          if (component && (typeof component.ensure === 'function' || typeof component.init === 'function')) {
            const registryOptions = {
              root: activeWorkspaceElement,
              tab,
              tabId: tab.id,
              type: tab.type,
              reason: `${fastReason}-registry-rebind`,
              liveDomFastPath: true,
              liveDomReuse: true,
              passiveControls: true,
              skipInitialDraw: true,
              suppressDraw: true,
              suppressAutoDraw: true,
              suppressResizeDraw: true,
              suppressStatsRecompute: true
            };
            try {
              if (typeof component.ensure === 'function') {
                component.ensure(registryOptions);
              } else {
                const previousReady = component.ready;
                component.ready = false;
                component.init(registryOptions);
                if (previousReady === false && component.ready !== true) {
                  component.ready = previousReady;
                }
              }
              console.debug('Debug: workspace live DOM registry rebound', {
                tabId: tab.id,
                type: tab.type,
                reason: fastReason
              });
            } catch (err) {
              console.debug('Debug: workspace live DOM registry rebind failed', {
                tabId: tab.id,
                type: tab.type,
                reason: fastReason,
                err: err?.message || String(err)
              });
            }
          }
        }
        if (tab.layoutState && typeof config.applyLayoutState === 'function') {
          let layoutSource = cloneFn?.(tab.layoutState) || tab.layoutState;
          if (Shared.componentLayout?.withTabLayoutOverrides) {
            layoutSource = Shared.componentLayout.withTabLayoutOverrides(layoutSource, tab);
          }
          try {
            config.applyLayoutState(layoutSource, {
              tabId: tab.id,
              reason: `${fastReason}-layout-restore`,
              resetStyles: true,
              resetDataset: true,
              skipSchedule: true,
              skipIfUnchanged: true,
              passiveControls: true,
              suppressDraw: true,
              suppressAutoDraw: true,
              suppressResizeDraw: true,
              suppressStatsRecompute: true,
              liveDomFastPath: true
            });
          } catch (err) {
            console.debug('Debug: workspace live DOM layout restore failed', {
              tabId: tab.id,
              type: tab.type,
              reason: fastReason,
              err: err?.message || String(err)
            });
          }
        }
        loadedWorkspaces[tab.id] = {
          tabId: tab.id,
          type: tab.type,
          payloadSignature: targetPayloadSignature,
          layoutSignature: targetLayoutSignature
        };
        if (workspaceState) {
          workspaceState.lastActiveGraphId = tab.id;
          workspaceState.renderedWorkspaceByType[tab.type] = tab.id;
        }
        config.__activeRuntimeTabId = tab.id;
        if (Shared.componentLayout?.syncTabStateToControlsFor) {
          Shared.componentLayout.syncTabStateToControlsFor(tab.type, {
            tabId: tab.id,
            reason: fastReason,
            passive: true,
            skipSchedule: true
          });
        }
        if (tab.uiState && typeof session?.applyWorkspaceUiState === 'function') {
          session.applyWorkspaceUiState(tab, { reason: fastReason });
        }
        // A passive rebind must not downgrade a fully published owner to an
        // empty graph. A pristine imported dataset has no preview/dirty flags,
        // so decide from its actual data instead of those optional markers.
        if (tabRequiresPublishedGraph()) {
          const liveRoot = Shared.workspaceTabs?.getMountedRoot?.(tab, tab.type)
            || activeWorkspaceElement
            || Shared.workspaceTabs?.getSessionRecord?.(tab, tab.type)?.dom?.root
            || null;
          if (!hasPublishedWorkspaceGraphContent(liveRoot, 'workspace-live-dom-fast-path-publication-check')) {
            console.warn('workspace live DOM fast path rejected: missing renderable graph content', {
              tabId: tab.id,
              type: tab.type,
              reason: fastReason
            });
            setWorkspaceActivationError(tab, {
              reason: 'live-dom-fast-path-empty-graph',
              message: 'Live DOM reuse produced an empty graph; falling back to full restore.'
            });
            return false;
          }
        }
        // Passive activation can still leave delayed resize/autodraw callbacks queued by
        // component setup. Keep the shared suppression gate active briefly after the
        // fast path returns so live-DOM reuse remains a true no-redraw path.
        Shared.componentLifecycle?.markPostRestoreDrawSuppression?.(
          tab.type,
          tab.id,
          {
            reason: `${fastReason}-post-suppress`,
            delayMs: 1200,
            count: 18
          }
        );
        Shared.componentLifecycle?.emitLifecycleEvent?.({
          componentKey: tab.type,
          tabId: tab.id,
          action: 'live-dom-reused',
          reason: fastReason,
          details: { cachedWorkspace: true, renderedTabForType, passiveActivation: true }
        });
        console.debug('Debug: workspace live DOM fast path reused', {
          tabId: tab.id,
          type: tab.type,
          reason: fastReason,
          renderedTabForType,
          passiveActivation: true
        });
        clearWorkspaceActivationError(tab, { reason: fastReason });
        return true;
      } finally {
        if (typeof endPassiveActivation === 'function') {
          endPassiveActivation({ reason: `${fastReason}-passive-bind-complete`, cancelPostSuppress: true });
        }
      }
    };

    let workspaceSessionGeneration = 0;
    const isCurrentWorkspaceSession = () => {
      if (!Shared.workspaceTabs?.isSessionCurrent || !workspaceSessionGeneration) {
        return true;
      }
      return !!Shared.workspaceTabs.isSessionCurrent(tab.type, tab.id, workspaceSessionGeneration);
    };
    const guardWorkspaceMutation = label => {
      if (activationToken === moduleState.activationSequence && isCurrentWorkspaceSession()) {
        return true;
      }
      console.debug('Debug: workspace mutation skipped (stale session)', {
        tabId: tab.id,
        type: tab.type,
        label,
        sessionGeneration: workspaceSessionGeneration
      });
      return false;
    };
    const buildWorkspaceDrawMeta = reason => ({
      tabId: tab.id,
      sessionGeneration: workspaceSessionGeneration,
      componentType: tab.type,
      reason: reason || options.reason || 'workspace-view'
    });

    let earlyRenderRestoreTransactionEnd = null;
    let deferredRestoreTransactionEnd = null;
    const isWorkspaceActivationCurrent = label => {
      const activeTabId = String(workspaceState?.activeTabId || '').trim();
      if (activeTabId && activeTabId !== String(tab.id || '').trim()) {
        console.debug('Debug: workspace activation skipped after tab switch', {
          tabId: tab.id,
          activeTabId,
          type: tab.type,
          label
        });
        return false;
      }
      return guardWorkspaceMutation(label);
    };
    const cancelStaleWorkspaceActivation = reason => {
      finishPresentation?.(null, { retainPresentation: reason === 'workspace-source-changed-during-ensure' });
      const endTransactions = [earlyRenderRestoreTransactionEnd, deferredRestoreTransactionEnd]
        .filter(endTransaction => typeof endTransaction === 'function');
      earlyRenderRestoreTransactionEnd = null;
      deferredRestoreTransactionEnd = null;
      endTransactions.forEach(endTransaction => {
        endTransaction({ reason: reason || 'stale-workspace-activation', cancelPostSuppress: true });
      });
      if (endTransactions.length) {
        Shared.componentLifecycle?.clearPostRestoreDrawSuppression?.(tab.type, {
          tabId: tab.id,
          reason: reason || 'stale-workspace-activation'
        });
        Shared.componentLayout?.releaseSuppressedSchedulesFor?.(tab.type, {
          tabId: tab.id,
          reason: reason || 'stale-workspace-activation'
        });
      }
      return false;
    };
    const beginEarlyRenderRestoreTransaction = () => {
      const beginRestore = canRestoreRender
        ? Shared.componentLifecycle?.beginRenderCacheRestoreTransaction
        : Shared.componentLifecycle?.beginRestoreTransaction;
      if (!deferInitialDraw || earlyRenderRestoreTransactionEnd || typeof beginRestore !== 'function') {
        return null;
      }
      earlyRenderRestoreTransactionEnd = beginRestore.call(Shared.componentLifecycle, tab.type, {
        tab,
        tabId: tab.id,
        type: tab.type,
        componentKey: tab.type,
        reason: 'workspace-render-cache-restore-activation',
        passiveControls: true,
        suppressAutosize: true,
        suppressDraw: true,
        suppressAutoDraw: true,
        suppressResizeDraw: true,
        suppressStatsRecompute: true,
      });
      return earlyRenderRestoreTransactionEnd;
    };

    const applyWorkspaceState = () => {
      const transactionMeta = {
        tab,
        tabId: tab.id,
        type: tab.type,
        componentKey: tab.type,
        reason: canRestoreRender ? 'workspace-render-cache-restore' : (options.reason || 'workspace-view-restore'),
        passiveControls: true,
        suppressAutosize: true,
        suppressDraw: deferInitialDraw,
        suppressAutoDraw: deferInitialDraw,
        suppressResizeDraw: deferInitialDraw,
        suppressStatsRecompute: deferInitialDraw
      };
      const endRestoreTransaction = earlyRenderRestoreTransactionEnd
        || (canRestoreRender && Shared.componentLifecycle?.beginRenderCacheRestoreTransaction
          ? Shared.componentLifecycle.beginRenderCacheRestoreTransaction(tab.type, transactionMeta)
          : (Shared.componentLifecycle?.beginRestoreTransaction
              ? Shared.componentLifecycle.beginRestoreTransaction(tab.type, transactionMeta)
              : () => {}));
      earlyRenderRestoreTransactionEnd = null;
      const project = () => {
        const canReuseWorkspace = canReuseWorkspaceForActivation();
        let sessionRecord = null;
        if (canReuseWorkspace) {
          applyReusedWorkspaceSharedPayloadState(`${options.reason || 'workspace-view'}-shared-payload`);
        }
        if (Shared.workspaceTabs?.activateWorkspace) {
          const activated = Shared.workspaceTabs.activateWorkspace(tab, config, {
            reason: options.reason || 'workspace-view'
          });
          if (activated === false) throw new Error('Workspace activation hook rejected the owner.');
          sessionRecord = Shared.workspaceTabs.getSessionRecord?.(tab, tab.type) || null;
        }
        workspaceSessionGeneration = Number(sessionRecord?.generation) || 0;
        const sessionGeneration = workspaceSessionGeneration;
        const drawMeta = buildWorkspaceDrawMeta(options.reason || 'workspace-view');
        if (canRestoreRender) {
          const postEnsureCanRestore = validateRenderCacheForRestore('post-ensure');
          if (postEnsureCanRestore !== canRestoreRender || renderCacheValidationDeferred) {
            canRestoreRender = postEnsureCanRestore;
            console.debug('Debug: workspace render cache validation finalized', {
              tabId: tab.id,
              type: tab.type,
              canRestoreRender,
              validationDeferred: renderCacheValidationDeferred
            });
            if (!canRestoreRender) {
              if (typeof endRestoreTransaction === 'function') {
                endRestoreTransaction({ reason: 'render-cache-restore-validation-failed', cancelPostSuppress: true });
              }
              Shared.componentLifecycle?.clearPostRestoreDrawSuppression?.(tab.type, { tabId: tab.id, reason: 'render-cache-restore-validation-failed' });
              if (Shared.componentLayout?.releaseSuppressedSchedulesFor) {
                Shared.componentLayout.releaseSuppressedSchedulesFor(tab.type, {
                  tabId: tab.id,
                  reason: 'render-cache-restore-validation-failed'
                });
              }
            }
          }
        }
        const resolveBaselineResetPayload = () => {
          if (typeof config.createEmptyPayload === 'function') {
            try {
              const freshPayload = config.createEmptyPayload();
              if (freshPayload && typeof freshPayload === 'object') {
                console.debug('Debug: workspace baseline reset payload created from empty payload', {
                  tabId: tab.id,
                  type: tab.type,
                  reason: options.reason || 'workspace-view'
                });
                return cloneWorkspaceApplyValue(freshPayload, cloneFn);
              }
            } catch (err) {
              console.error('workspace baseline reset createEmptyPayload error', { type: tab.type, err });
            }
          }
          const ensuredDefaults = namespace.ensureDefaultPayload(session, tab.type, config);
          if (ensuredDefaults) {
            console.debug('Debug: workspace baseline reset payload using ensured defaults', {
              tabId: tab.id,
              type: tab.type,
              reason: options.reason || 'workspace-view'
            });
            return cloneWorkspaceApplyValue(ensuredDefaults, cloneFn);
          }
          console.debug('Debug: workspace baseline reset payload unavailable', {
            tabId: tab.id,
            type: tab.type,
            reason: options.reason || 'workspace-view'
          });
          return null;
        };
        if (canReuseWorkspace) {
          loadedWorkspaces[tab.id] = {
            tabId: tab.id,
            type: tab.type,
            payloadSignature: targetPayloadSignature,
            layoutSignature: targetLayoutSignature
          };
          if (workspaceState) {
            workspaceState.lastActiveGraphId = tab.id;
            workspaceState.renderedWorkspaceByType[tab.type] = tab.id;
          }
          // A reusable per-tab workspace already contains the live graph DOM. Do not
          // restore a fragment cache over it during ordinary in-session switching:
          // component captureRenderCache() implementations move children into fragments,
          // and consuming a cache here can blank a tab if the restored fragment is stale
          // or if only non-plot fragments are present. Cache restore is still used in the
          // non-reuse path, e.g. after reopening from file or when the mounted DOM is empty.
          console.debug('Debug: workspace reuse without redraw', {
            tabId: tab.id,
            type: tab.type,
            reason: options.reason || 'reuse-live-dom',
            renderCacheAvailable: !!(renderCache && renderCache.cache),
            renderCacheRestored: false,
            liveDomReused: true
          });
          if (canRestoreRender && renderCacheIsArchiveBacked) {
            emitRenderCacheEvent({
              tabId: tab.id,
              component: tab.type,
              phase: 'hydrate',
              outcome: 'hit',
              reason: 'archive-backed-live-dom-reused',
              source: 'archive',
              cacheOwnerTabId: renderCacheOwnerTabId,
              payloadSignature: renderPayloadSignature,
              layoutSignature: renderLayoutSignature,
              details: { liveDomReused: true }
            });
          }
          return;
        }
        const defaultPayload = namespace.ensureDefaultPayload(session, tab.type, config);
        // Capture component defaults from the pristine root before projecting the
        // archive owner's layout. Otherwise the first reopened tab defines the
        // defaults used by every subsequent blank tab of this component.
        if (config.perTabDomInstances === true && activeWorkspaceElement && preparedLayoutState && Shared.componentLayout?.hydrateRootFromState) {
          Shared.componentLayout.hydrateRootFromState(tab.type, activeWorkspaceElement, preparedLayoutState, {
            tabId: tab.id,
            reason: options.reason || 'workspace-view-prepare'
          });
          if (Shared.workspaceTabs?.stampWorkspaceScopeDeep) {
            Shared.workspaceTabs.stampWorkspaceScopeDeep(activeWorkspaceElement, tab.id);
          }
        }
        const shouldResetSharedComponentState = isSameComponentTabSwitch
          && !options.skipApply
          && options.skipBaselineReset !== true
          // Per-tab DOM components either reuse their own already-loaded live DOM or run
          // a real component init for the target root before payload restore. Applying an
          // empty baseline payload in that path is both redundant and harmful: it briefly
          // resets the target tab to defaults, triggers component table normalizers, and
          // can mark the reopened file dirty before the saved payload is applied. Keep the
          // old defensive baseline reset only for legacy singleton-DOM components.
          && config.perTabDomInstances !== true
          && !didRuntimeRebindForActivation;
        const completeProjection = () => {
          if (!options.skipApply) {
            // Payload hydration may reset component projections to archive/default values.
            // Runtime state is the live owner after hydration, so apply it again at the
            // owner boundary before layout/cache projection can capture the reset mirror.
            if (guardWorkspaceMutation('apply-runtime-after-payload')
              && Shared.workspaceTabs?.applyRuntimeState) {
              Shared.workspaceTabs.applyRuntimeState(tab, tab.type, config, {
                ...drawMeta,
                tabId: tab.id,
                type: tab.type,
                reason: `${options.reason || 'workspace-view'}:apply-runtime-after-payload`,
                passiveControls: deferInitialDraw,
                suppressDraw: deferInitialDraw,
                suppressAutoDraw: deferInitialDraw,
                suppressResizeDraw: deferInitialDraw,
                suppressStatsRecompute: deferInitialDraw,
                preservePayloadState: true
              });
            }
          }
          if (typeof config.applyLayoutState === 'function') {
            let defaultLayout = moduleState.workspaceLayoutDefaults[tab.type] || null;
            if (!defaultLayout && typeof config.getDefaultLayoutState === 'function') {
              try {
                defaultLayout = config.getDefaultLayoutState({ tabId: tab.id });
                if (defaultLayout) {
                  cacheWorkspaceDefaultLayout(tab.type, defaultLayout, cloneFn);
                }
              } catch (err) {
                console.error('workspace layout default fallback error', { type: tab.type, err });
              }
            }
            const hasAuthoritativeLayoutState = !!tab.layoutState;
            let layoutSource = hasAuthoritativeLayoutState
              ? cloneFn?.(tab.layoutState)
              : (defaultLayout ? cloneFn?.(defaultLayout) : null);
            if (Shared.componentLayout?.withTabLayoutOverrides) {
              layoutSource = Shared.componentLayout.withTabLayoutOverrides(layoutSource, tab);
            }
            if (Shared.graphSizing?.mergePayloadSizingIntoLayout) {
              if (hasAuthoritativeLayoutState) {
                console.debug('Debug: workspace layout graph sizing merge skipped', {
                  tabId: tab.id,
                  type: tab.type,
                  reason: 'authoritative-layout-state'
                });
              } else {
                try {
                  layoutSource = Shared.graphSizing.mergePayloadSizingIntoLayout(layoutSource, tab.payload, {
                    context: `workspace-layout-${tab.type}`
                  });
                } catch (err) {
                  console.error('workspace layout graph sizing merge error', { tabId: tab.id, type: tab.type, err });
                }
              }
            }
            const applied = guardWorkspaceMutation('apply-layout')
              ? config.applyLayoutState(layoutSource, {
                  tabId: tab.id,
                  reason: options.reason || 'workspace-view',
                  resetStyles: true,
                  resetDataset: true,
                  skipSchedule: deferInitialDraw,
                  suppressAutoDraw: deferInitialDraw,
                  suppressResizeDraw: deferInitialDraw,
                  suppressStatsRecompute: deferInitialDraw,
                  passiveControls: deferInitialDraw,
                  ...drawMeta
                })
              : false;
            console.debug('Debug: workspace layout applied', {
              tabId: tab.id,
              type: tab.type,
              hasState: !!layoutSource,
              applied
            });
          }
          let restored = false;
          if (canRestoreRender) {
            try {
              const restoreCachePayload = typeof session?.cloneRenderCacheForRestore === 'function'
                ? (session.cloneRenderCacheForRestore(renderCache.cache) || renderCache.cache)
                : renderCache.cache;
              restored = guardWorkspaceMutation('restore-render-cache') && !!config.restoreRenderCache(restoreCachePayload, {
                tab,
                tabId: tab.id,
                type: tab.type,
                payload: tab.payload || null,
                payloadSignature: targetPayloadSignature,
                layoutSignature: targetLayoutSignature,
                suppressDraw: canRestoreRender,
                suppressAutoDraw: canRestoreRender,
                suppressResizeDraw: canRestoreRender,
                suppressStatsRecompute: canRestoreRender,
                passiveControls: canRestoreRender,
                reason: canRestoreRender ? 'workspace-render-cache-restore' : (options.reason || 'workspace-view'),
                sessionGeneration
              });
              if (restored && config.perTabDomInstances === true) {
                const restoredRoot = Shared.workspaceTabs?.getMountedRoot?.(tab, tab.type) || activeWorkspaceElement || null;
                const graphReady = hasPublishedWorkspaceGraphContent(
                  restoredRoot,
                  'workspace-render-cache-post-restore-validation'
                );
                if (!graphReady) {
                  console.warn('workspace render cache restore produced invalid graph; falling back to draw', {
                    tabId: tab.id,
                    type: tab.type,
                    reason: options.reason || 'workspace-view'
                  });
                  emitRenderCacheEvent({
                    tabId: tab.id,
                    component: tab.type,
                    phase: 'visual-validation',
                    outcome: 'rejected',
                    reason: 'published-frame-empty',
                    source: renderCacheIsArchiveBacked ? 'archive' : 'runtime',
                    cacheOwnerTabId: renderCacheOwnerTabId,
                    payloadSignature: renderPayloadSignature,
                    layoutSignature: renderLayoutSignature
                  });
                  restored = false;
                }
              }
              if(restored && cartesianCacheProvenance){
                const restoredRoot = Shared.workspaceTabs?.getMountedRoot?.(tab, tab.type) || activeWorkspaceElement || null;
                const restoredSvgBox = restoredRoot?.querySelector?.('.svgbox') || null;
                const cartesianRehydrated = !!(restoredSvgBox
                  && Shared.cartesianLayout?.rehydratePublishedLayout?.(restoredSvgBox, restoredRoot, {
                    tabId: tab.id,
                    component: tab.type,
                    generation: sessionGeneration,
                    payloadSignature: targetPayloadSignature,
                    layoutSignature: targetLayoutSignature,
                    canCommit: () => guardWorkspaceMutation('rehydrate-cartesian-layout')
                  }));
                const componentGeometryRehydrated = !cartesianRehydrated
                  ? false
                  : (typeof config.rehydrateCartesianLayoutState !== 'function'
                    ? true
                    : guardWorkspaceMutation('rehydrate-component-cartesian-state')
                      && config.rehydrateCartesianLayoutState({
                        tab,
                        tabId: tab.id,
                        type: tab.type,
                        root: restoredRoot,
                        svgBox: restoredSvgBox,
                        cartesianPlan: restoredSvgBox?.__cartesianLayoutPlan || null,
                        reason: 'workspace-cartesian-layout-rehydrate',
                        sessionGeneration
                      }) !== false);
                if(!cartesianRehydrated || !componentGeometryRehydrated){
                  console.warn('workspace render cache Cartesian publication rejected; falling back to draw', {
                    tabId: tab.id,
                    type: tab.type,
                    publicationGeneration: cartesianCacheProvenance.publicationGeneration || null,
                    cartesianRehydrated,
                    componentGeometryRehydrated
                  });
                  emitRenderCacheEvent({
                    tabId: tab.id,
                    component: tab.type,
                    phase: 'cartesian-layout-rehydrate',
                    outcome: 'rejected',
                    reason: 'cartesian-publication-rehydrate-failed',
                    source: renderCacheIsArchiveBacked ? 'archive' : 'runtime',
                    cacheOwnerTabId: renderCacheOwnerTabId,
                    payloadSignature: renderPayloadSignature,
                    layoutSignature: renderLayoutSignature
                  });
                  restored = false;
                }
              }
              if (restored) {
                if (renderCacheIsArchiveBacked && typeof session?.promoteArchiveRenderCacheToRuntime === 'function') {
                  session.promoteArchiveRenderCacheToRuntime(tab, renderCache, { reason: 'render-cache-restored' });
                } else if (renderCacheIsArchiveBacked && typeof session?.clearTabArchiveRenderCache === 'function') {
                  session.clearTabArchiveRenderCache(tab, { reason: 'render-cache-restored' });
                } else if (typeof session?.clearTabRenderCache === 'function') {
                  // Keep the runtime cache after a successful restore so a future activation can
                  // reuse it if the live DOM has been discarded. It is pruned by the normal cache
                  // budget rather than consumed immediately.
                  console.debug('Debug: workspace runtime render cache retained after restore', { tabId: tab.id, type: tab.type, reason: 'render-cache-restored' });
                }
              }
            } catch (err) {
              console.error('workspace render cache restore error', { type: tab.type, err });
              setWorkspaceActivationError(tab, { reason: 'render-cache-restore-error', err });
              restored = false;
            }
          }
          if (!restored) {
            if (canRestoreRender && renderCacheIsArchiveBacked && typeof session?.clearTabArchiveRenderCache === 'function') {
              session.clearTabArchiveRenderCache(tab, { reason: 'render-cache-restore-fallback' });
            }
            if (canRestoreRender && typeof session?.clearTabRenderCache === 'function') {
              session.clearTabRenderCache(tab, { reason: 'render-cache-restore-fallback' });
            }
            // Hydration must settle before the single payload redraw starts.
            fallbackDrawReason = drawMeta.reason || options.reason || 'workspace-view';
          } else {
            renderCacheRestored = true;
            Shared.componentLifecycle?.acceptRestoredOwnerDrawPublication?.(tab);
            Shared.componentLifecycle?.emitLifecycleEvent?.({ componentKey: tab.type, tabId: tab.id, action: renderCacheIsArchiveBacked ? 'saved-render-cache-restored' : 'runtime-render-cache-restored', reason: 'workspace-render-cache-restored' });
            emitRenderCacheEvent({
              tabId: tab.id,
              component: tab.type,
              phase: 'hydrate',
              outcome: 'hit',
              reason: 'workspace-render-cache-restored',
              source: renderCacheIsArchiveBacked ? 'archive' : 'runtime',
              cacheOwnerTabId: renderCacheOwnerTabId,
              payloadSignature: renderPayloadSignature,
              layoutSignature: renderLayoutSignature
            });
            console.debug('Debug: workspace render cache restored', { tabId: tab.id, type: tab.type });
          }
          if (Shared.componentLayout?.syncTabStateToControlsFor) {
            Shared.componentLayout.syncTabStateToControlsFor(tab.type, {
              tabId: tab.id,
              reason: options.reason || 'workspace-view'
            });
          }
          if (workspaceState) {
            workspaceState.lastActiveGraphId = tab.id;
            workspaceState.renderedWorkspaceByType[tab.type] = tab.id;
          }
          // Apply persisted workspace UI state (toolbar sub-page + per-component table
          // scroll/selection). The session helper isolates each leg behind try/catch so a
          // flaky component cannot block the rest of the activation path.
          if (tab.uiState && typeof session?.applyWorkspaceUiState === 'function') {
            session.applyWorkspaceUiState(tab, { reason: options.reason || 'workspace-view' });
          }
          if (!hasNewActivationError()) {
            clearWorkspaceActivationError(tab, { reason: options.reason || 'workspace-displayed' });
          }
          console.debug('Debug: workspace state projected', {
            tabId: tab.id,
            type: tab.type,
            activationError: tab.activationError?.reason || null
          });
          return true;
        };
        const loadPayload = () => {
          if (!options.skipApply) {
            const sourcePayload = tab.payload ? (prepared?.payload || tab.payload) : defaultPayload;
            let payload = tab.payload
              ? mergeWorkspaceApplyPayloadWithDefaults(sourcePayload, defaultPayload, cloneFn, tab.type, '', !!prepared)
              : cloneWorkspaceApplyValue(defaultPayload, cloneFn);
            if (!payload && typeof config.createEmptyPayload === 'function') {
              try {
                const emptyPayload = config.createEmptyPayload();
                if (!moduleState.workspaceDefaults[tab.type]) {
                  cacheWorkspaceDefaultPayload(tab.type, emptyPayload, cloneFn);
                }
                payload = cloneFn?.(emptyPayload) || emptyPayload;
                console.debug('Debug: workspace payload rebuilt from empty template', { tabId: tab.id, type: tab.type });
              } catch (err) {
                console.error('workspace payload empty rebuild error', { type: tab.type, err });
              }
            }
            if (Shared.workspaceTabs?.applySharedPayloadState) {
              Shared.workspaceTabs.applySharedPayloadState(tab, tab.type, payload, config, {
                reason: options.reason || 'workspace-view'
              });
            }
            if (!guardWorkspaceMutation('apply-payload')) return false;
            return namespace.applyWorkspacePayload(config, payload, {
              skipDraw: deferInitialDraw,
              skipInitialDraw: deferInitialDraw,
              restoreRenderCache: canRestoreRender,
              skipPayloadSizing: canRestoreRender || !!tab.layoutState,
              authoritativeLayoutState: !!tab.layoutState,
              layoutStatePresent: !!tab.layoutState,
              suppressAutoDraw: deferInitialDraw,
              suppressResizeDraw: deferInitialDraw,
              suppressStatsRecompute: deferInitialDraw,
              passiveControls: deferInitialDraw,
              // Some persisted preferences distinguish absent from explicit defaults.
              // Expose the source config only during this owner-scoped hydration.
              unmergedConfig: sourcePayload?.config || payload?.config || {},
              ...drawMeta,
              canCommit: () => isWorkspaceActivationCurrent('payload-loader-completion')
            });
          }
          return true;
        };
        const resetBaseline = () => {
          if (shouldResetSharedComponentState) {
            const baselineResetPayload = resolveBaselineResetPayload();
            if (baselineResetPayload && guardWorkspaceMutation('baseline-reset')) {
              return namespace.applyWorkspacePayload(config, baselineResetPayload, {
                tabId: tab.id,
                componentKey: tab.type,
                type: tab.type,
                skipDraw: true,
                skipDataLoad: true,
                skipPayloadSizing: true,
                reason: 'workspace-baseline-reset',
                baselineReset: true,
                canCommit: () => isWorkspaceActivationCurrent('baseline-loader-completion')
              });

            }
          } else if (isSameComponentTabSwitch && !options.skipApply) {
            console.debug('Debug: workspace baseline reset skipped', {
              tabId: tab.id,
              type: tab.type,
              reason: 'same-component-reset-not-required'
            });
          }
          return true;
        };
        const accept = (result, stage, next) => {
          const proceed = value => {
            if (!isWorkspaceActivationCurrent(stage)) return false;
            if (value === false) throw new Error('Workspace ' + stage + ' rejected the owner payload.');
            return next();
          };
          return result && typeof result.then === 'function' ? Promise.resolve(result).then(proceed) : proceed(result);
        };
        return accept(resetBaseline(), 'baseline-reset', () => accept(loadPayload(), 'payload-hydration', completeProjection));
      };
      const release = () => {
        if (fallbackDrawReason) {
          deferredRestoreTransactionEnd = endRestoreTransaction;
        } else {
          endRestoreTransaction({
            reason: options.reason || 'workspace-view-restore-complete',
            cancelPostSuppress: true
          });
        }
      };
      let result;
      try { result = project(); } catch (err) { release(); throw err; }
      if (result && typeof result.then === 'function') return result.finally(release);
      release();
      return result;
    };

    const resolveMountedWorkspaceRoot = () => Shared.workspaceTabs?.getMountedRoot?.(tab, tab.type)
      || activeWorkspaceElement
      || config.element
      || null;

    const isWorkspaceGraphPublished = () => {
      const root = resolveMountedWorkspaceRoot();
      return hasPublishedWorkspaceGraphContent(root, 'workspace-post-restore-publication-check');
    };

    const tabRequiresPublishedGraph = () => {
      // A hidden Graph region is not a projection target. Activation proves the
      // interactive table and owner controls without requesting or requiring a
      // painted figure; showing Graph resumes ordinary publication.
      if (!tabShowsGraph()) return false;
      if (typeof config?.hasRenderablePayload === 'function') {
        try {
          return !!config.hasRenderablePayload(tab?.payload || null, {
            tab,
            tabId: tab?.id || null,
            type: tab?.type || null,
            reason: options.reason || 'workspace-publication-check'
          });
        } catch (err) {
          console.warn('workspace renderable payload inspection error', { tabId: tab.id, type: tab.type, err });
        }
      }
      if (typeof session?.tabHasTableData === 'function') {
        try { return !!session.tabHasTableData(tab); }
        catch (err) {
          console.warn('workspace recovery data inspection error', { tabId: tab.id, type: tab.type, err });
        }
      }
      return !!tab?.payload?.data;
    };

    const requestWorkspaceFallbackDraw = reason => {
      if (typeof config.draw !== 'function' || !guardWorkspaceMutation('post-restore-fallback-draw')) {
        return false;
      }
      const originReason = reason || fallbackDrawReason || options.reason || 'workspace-post-restore-fallback';
      fallbackDrawReason = null;
      const fallbackMeta = {
        ...buildWorkspaceDrawMeta('workspace-draw-fallback'),
        force: true,
        forceDraw: true,
        reason: 'workspace-draw-fallback',
        originReason
      };
      emitRenderCacheEvent({
        tabId: tab.id,
        component: tab.type,
        phase: 'activation',
        outcome: 'fallback-redraw',
        reason: originReason,
        source: hadArchiveRenderCache ? 'archive' : 'none',
        cacheOwnerTabId: renderCacheOwnerTabId,
        payloadSignature: targetPayloadSignature,
        layoutSignature: targetLayoutSignature
      });
      console.warn('workspace graph missing after restore; forcing payload redraw', {
        tabId: tab.id,
        type: tab.type,
        originReason
      });
      try {
        return config.draw(fallbackMeta);
      } catch (err) {
        console.error('workspace recovery fallback draw error', { tabId: tab.id, type: tab.type, err });
        setWorkspaceActivationError(tab, { reason: 'workspace-draw-error', err });
        return false;
      }
    };

    const waitForWorkspaceGraphPublication = async (timeoutMs = 90000) => {
      const deadline = Date.now() + Math.max(1000, Number(timeoutMs) || 90000);
      while (Date.now() < deadline) {
        if (!isWorkspaceActivationCurrent('post-restore-publication-wait')) {
          return false;
        }
        if (isWorkspaceGraphPublished()) {
          return true;
        }
        if (typeof Shared.componentLifecycle?.waitForAnimationFrames === 'function') {
          await Shared.componentLifecycle.waitForAnimationFrames(1);
        } else {
          await new Promise(resolve => { setTimeout(resolve, 16); });
        }
      }
      return isWorkspaceActivationCurrent('post-restore-publication-complete')
        && isWorkspaceGraphPublished();
    };

    const ensureWorkspaceGraphPublishedAfterRestore = async reason => {
      if (!isWorkspaceActivationCurrent('post-restore-publication-start')) {
        return false;
      }
      if (!tabRequiresPublishedGraph() || isWorkspaceGraphPublished()) {
        return true;
      }
      const drawResult = requestWorkspaceFallbackDraw(reason || 'workspace-post-restore-empty-graph');
      if (drawResult && typeof drawResult.then === 'function') {
        try {
          await drawResult;
        } catch (err) {
          if (!isWorkspaceActivationCurrent('post-restore-draw-error')) {
            return false;
          }
          console.error('workspace recovery fallback draw async error', { tabId: tab.id, type: tab.type, err });
          setWorkspaceActivationError(tab, { reason: 'workspace-draw-error', err });
          return false;
        }
      }
      if (!isWorkspaceActivationCurrent('post-restore-draw-complete')) {
        return false;
      }
      const published = await waitForWorkspaceGraphPublication(90000);
      if (!isWorkspaceActivationCurrent('post-restore-publication-settled')) {
        return false;
      }
      if (published) {
        clearWorkspaceActivationError(tab, { reason: 'workspace-post-restore-fallback-succeeded' });
        emitRenderCacheEvent({
          tabId: tab.id,
          component: tab.type,
          phase: 'activation',
          outcome: 'redraw-succeeded',
          reason: reason || 'workspace-post-restore-empty-graph',
          source: 'payload',
          payloadSignature: targetPayloadSignature,
          layoutSignature: targetLayoutSignature
        });
        console.debug('Debug: workspace graph published after forced recovery redraw', {
          tabId: tab.id,
          type: tab.type,
          reason: reason || 'workspace-post-restore-empty-graph'
        });
        return true;
      }
      const error = new Error('Workspace graph remained empty after forced payload redraw.');
      setWorkspaceActivationError(tab, {
        reason: 'workspace-post-restore-fallback-failed',
        message: error.message,
        err: error
      });
      return false;
    };


    // Graph-off activation requires the owner's interactive table and mounted
    // projection instead of a painted figure. It never requests a fallback draw.
    const isWorkspaceReadyWithoutGraph = reason => {
      const root = resolveMountedWorkspaceRoot();
      if (!root?.isConnected || root.hidden) return false;
      let renderable = false;
      if (typeof config?.hasRenderablePayload === 'function') {
        try {
          renderable = !!config.hasRenderablePayload(tab?.payload || null, {
            tab,
            tabId: tab?.id || null,
            type: tab?.type || null,
            reason: reason || 'workspace-hidden-graph-ready'
          });
        } catch (_err) {
          renderable = false;
        }
      }
      if (renderable) {
        const table = Shared.hot?.getOwnedTable?.(tab) || null;
        if (!table || table.__destroyed) return false;
      }
      return true;
    };
    const ensureWorkspaceReadyAfterRestore = reason => {
      if (tabShowsGraph()) return ensureWorkspaceGraphPublishedAfterRestore(reason);
      if (!isWorkspaceActivationCurrent('workspace-hidden-graph-ready')) return Promise.resolve(false);
      return Promise.resolve(isWorkspaceReadyWithoutGraph(reason));
    };

    const finishWorkspaceActivation = () => {
      if (!isWorkspaceActivationCurrent('workspace-activation-finish-start')) {
        return cancelStaleWorkspaceActivation('stale-workspace-activation');
      }
      const publishPresentation = result => {
        if (!isWorkspaceActivationCurrent('workspace-presentation-commit')) {
          return cancelStaleWorkspaceActivation('stale-workspace-activation');
        }
        if (result === false || tab.activationError) {
          finishPresentation?.('This workspace could not be restored. Switch tabs to try again.');
          return false;
        }
        // A newly hydrated blank workspace is an ordinary editable owner.
        // Install its canonical endpoint before certifying activation or
        // releasing the interaction barrier. Never recapture an existing owner.
        if (canonicalBootstrap && session.initializeCanonicalWorkspace(tab) !== true) {
          return failActivation(new Error('Workspace canonical initialization refused.'));
        }
        // This record certifies a completed activation, never an intermediate
        // payload projection awaiting an asynchronous graph publication.
        loadedWorkspaces[tab.id] = {
          tabId: tab.id, type: tab.type,
          payloadSignature: tab.payloadSignature ?? null, layoutSignature: tab.layoutSignature ?? null
        };
        finishPresentation?.(null, { completed: true });
        Shared.componentLifecycle?.emitLifecycleEvent?.({
          componentKey: tab.type, tabId: tab.id, action: 'activate-complete',
          reason: options.reason || 'workspace-displayed',
          details: { workspaceDisplayed: true, renderCacheRestored }
        });
        return config;
      };
      if (fallbackDrawReason) {
        const originReason = fallbackDrawReason;
        const settle = typeof Shared.componentLifecycle?.waitForAnimationFrames === 'function'
          ? Shared.componentLifecycle.waitForAnimationFrames(WORKSPACE_RESTORE_SETTLE_FRAMES)
          : Promise.resolve();
        return Promise.resolve(settle)
          .then(() => {
            if (!isWorkspaceActivationCurrent('workspace-activation-restore-settled')) {
              return cancelStaleWorkspaceActivation('stale-workspace-activation');
            }
            deferredRestoreTransactionEnd({
              reason: options.reason || 'workspace-view-fallback-ready',
              cancelPostSuppress: true
            });
            deferredRestoreTransactionEnd = null;
            return ensureWorkspaceReadyAfterRestore(originReason);
          })
          .then(publishPresentation);
      }
      if (options.awaitReadyForRestore !== true && !coldRestore) {
        return publishPresentation(true);
      }
      // Restore completion is defined by publication of the owning workspace graph,
      // not by snapshot-idle state. Snapshot readiness may legitimately remain false
      // while owner-scoped layout or statistics work is queued, and waiting for it
      // here can deadlock the document-open transaction behind its own restore gate.
      return ensureWorkspaceReadyAfterRestore('workspace-activation-finish')
        .then(publishPresentation);
    };

    const failActivation = err => {
      if (!isWorkspaceActivationCurrent('workspace-hydration-error')) {
        return cancelStaleWorkspaceActivation('stale-workspace-activation');
      }
      delete loadedWorkspaces[tab.id];
      setWorkspaceActivationError(tab, { reason: 'workspace-hydration-failed', err });
      earlyRenderRestoreTransactionEnd?.({ reason: 'workspace-hydration-failed', cancelPostSuppress: true });
      deferredRestoreTransactionEnd?.({ reason: 'workspace-hydration-failed', cancelPostSuppress: true });
      earlyRenderRestoreTransactionEnd = deferredRestoreTransactionEnd = null;
      finishPresentation?.('This workspace could not be restored. Switch tabs to try again.');
      return false;
    };
    const applyAndFinish = () => {
      const finish = result => result === false
        ? cancelStaleWorkspaceActivation('stale-workspace-activation')
        : finishWorkspaceActivation();
      try {
        if (hasNewActivationError() && tab.activationError.reason !== 'live-dom-fast-path-empty-graph') {
          return failActivation(new Error(tab.activationError.message));
        }
        const result = applyWorkspaceState();
        return result && typeof result.then === 'function' ? result.then(finish, failActivation) : finish(result);
      } catch (err) { return failActivation(err); }
    };

    const activateWorkspace = () => {
      if (!isWorkspaceActivationCurrent('workspace-before-ensure')) {
        return cancelStaleWorkspaceActivation('stale-workspace-activation');
      }
      if (activationSourceKeys.some((key, index) => tab[key] !== activationSource[index])) {
        cancelStaleWorkspaceActivation('workspace-source-changed-during-ensure');
        return namespace.showWorkspaceForTab(params);
      }
      try {
        if (applyLiveDomFastPath('pre-ensure-live-dom-fast-path')) return finishWorkspaceActivation();
      } catch (err) { return failActivation(err); }

      beginEarlyRenderRestoreTransaction();

      if (requiresLinkedSummaryAdmission) {
        try {
          session.admitLinkedSummaryTable(tab);
        } catch (err) {
          // Failed source admission must not certify the old editor under the
          // new payload signature, or proceed into readers of that editor.
          delete loadedWorkspaces[tab.id];
          setWorkspaceActivationError(tab, { reason: 'workspace-source-admission-failed', err });
          earlyRenderRestoreTransactionEnd?.({ reason: 'workspace-source-admission-failed', cancelPostSuppress: true });
          earlyRenderRestoreTransactionEnd = null;
          finishPresentation?.('This workspace could not be restored. Switch tabs to try again.');
          return false;
        }
      }

      const afterEnsure = value => {
        if (!isWorkspaceActivationCurrent('workspace-apply-after-ensure')) {
          return cancelStaleWorkspaceActivation('stale-workspace-activation');
        }
        if (value === false || value === null) {
          return failActivation(new Error('Workspace initialization refused.'));
        }
        if (activationSourceKeys.some((key, index) => tab[key] !== activationSource[index])) {
          // Owner work can finish while its bundle loads. Restart from its
          // latest canonical checkpoint, never the older prepared payload.
          cancelStaleWorkspaceActivation('workspace-source-changed-during-ensure');
          return namespace.showWorkspaceForTab(params);
        }
        if (!alreadyInitialized) {
          if (typeof config.ensure === 'function') {
            bindPerTabRootIfNeeded('tab-activation');
          }
          if (hasNewActivationError()) return failActivation(new Error(tab.activationError.message));
          markInitialized(typeof config.ensure === 'function' ? 'tab-activation' : 'no-ensure-handler');
        }
        return applyAndFinish();
      };

      try {
        if (alreadyInitialized && bindPerTabRootIfNeeded('cached-workspace-bind')) {
          return applyAndFinish();
        }
        if (hasNewActivationError() && tab.activationError.reason !== 'live-dom-fast-path-empty-graph') {
          return failActivation(new Error(tab.activationError.message));
        }
        if (typeof config.ensure !== 'function') return afterEnsure(undefined);
        const label = alreadyInitialized ? 'workspace-ensure-cached' : 'workspace-ensure';
        const result = config.ensure(buildWorkspaceEnsureOptions(options.reason || label));
        if (result && typeof result.then === 'function') {
          return workspacePromiseWithTimeout(result, WORKSPACE_ENSURE_TIMEOUT_MS, {
            label, tabId: tab.id, type: tab.type
          }).then(outcome => {
            if (outcome.timedOut) {
              return failActivation(new Error(`Workspace ensure timed out after ${WORKSPACE_ENSURE_TIMEOUT_MS} ms.`));
            }
            return afterEnsure(outcome.value);
          }).catch(failActivation);
        }
        return afterEnsure(result);
      } catch (err) {
        return failActivation(err);
      }
    };
    return Main.workspacePresentation
      ? Main.workspacePresentation.run(tab, activateWorkspace)
      : activateWorkspace();
  };

  namespace.showGraphSelection = function showGraphSelection(params = {}) {
    Main.workspacePresentation?.cancel();
    const { dom, workspaces, reason } = params;
    namespace.hideAllWorkspaces(workspaces);
    if (dom?.welcomeScreen) {
      dom.welcomeScreen.style.display = 'flex';
    }
    namespace.setAppHeaderVisibility(dom, true, { reason: reason || 'graph-selection' });
    console.debug('Debug: welcome screen shown', { reason: reason || 'unspecified' });
  };

  // Selection-card rendering now lives in Main.tabs so card actions can launch graph tabs
  // and component examples through the tab lifecycle without a second legacy renderer.


  console.debug('Debug: domControls.js wiring complete', { exports: Object.keys(namespace) });
})();
