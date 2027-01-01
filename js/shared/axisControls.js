(function(global){
  'use strict';
  const Shared = global.Shared = global.Shared || {};
  if(!Shared.styleUndo && typeof require === 'function'){
    try{ require('./styleUndo.js'); }catch(err){}
  }
  const axisControls = Shared.axisControls = Shared.axisControls || {};

  let panelEl = null;
  let panelTitleEl = null;
  let tickFieldEl = null;
  let tickInput = null;
  let tickOriginFieldEl = null;
  let tickOriginInput = null;
  let tickOriginPolicyFieldEl = null;
  let tickOriginPolicyContainer = null;
  let tickLabelAngleFieldEl = null;
  let tickLabelAngleInput = null;
  let majorTickLengthFieldEl = null;
  let majorTickLengthInput = null;
  let tickLengthReferenceFieldEl = null;
  let tickLengthReferenceContainer = null;
  let axisLengthFieldEl = null;
  let axisLengthInput = null;
  let axisLengthUnitSelect = null;
  let axisLengthPreserveToggleInput = null;
  let datasetSpacingFieldEl = null;
  let datasetSpacingLabelEl = null;
  let datasetSpacingInput = null;
  let minorTicksFieldEl = null;
  let minorTicksSwitch = null;
  let minorTicksToggleInput = null;
  let minorTicksSubdivInput = null;
  let minorTicksSubdivWrapper = null;
  let minorTickSpacingContainer = null;
  let minorTickSpacingFieldEl = null;
  let minorTickExtentContainer = null;
  let minorTickExtentFieldEl = null;
  let minorTickAppearanceField = null;
  let minorTickLengthFieldEl = null;
  let minorTickLengthPercentInput = null;
  let minorTickStrokeContainer = null;
  let minorTickStrokeFieldEl = null;
  const axisPreferenceConfigs = new WeakMap();
  let styleChipEl = null;
  let styleChipPreviewEl = null;
  let styleChipValueEl = null;
  let stylePickerCleanup = null;
  let finishThicknessDrag = null;
  let suppressStyleChipClick = false;
  let thicknessInput = null;
  let colorInput = null;
  let notationFieldEl = null;
  let notationComboWrapper = null;
  let notationDisplayInput = null;
  let notationMenuToggle = null;
  let notationMenuPopup = null;
  let notationMenuVisible = false;
  let notationActiveValue = 'auto';
  let brokenAxisFieldEl = null;
  let brokenAxisCheckbox = null;
  let brokenAxisSegmentsContainer = null;
  let brokenAxisAddButton = null;
  let brokenAxisConfigButton = null;
  let brokenAxisDropdown = null;
  let brokenAxisConfigExpanded = false;
  let additionalTicksFieldEl = null;
  let additionalTicksButton = null;
  let additionalTicksDropdown = null;
  let additionalTicksContainer = null;
  let additionalTicksProjection = null;
  let additionalTicksAddButton = null;
  let additionalTicksConfigExpanded = false;
  let activeConfig = null;
  let activeHost = null;
  let hasDocListener = false;
  let applyingFromUndo = false;
  let panelRefreshFrame = 0;
  let axisLengthWheelInteraction = null;
  const AXIS_CONTROLS_STATE_KEY = 'axisControls';
  const AXIS_LENGTH_UI_STATE_KEY = 'axisLengthUi';
  const AXIS_CONTROLS_RUNTIME_KEY = 'axisControls';
  const AXIS_LENGTH_GENERATIONS_RUNTIME_KEY = 'axisLengthGenerations';


  function normalizeAxisControlsTabId(value){
    const text = String(value || '').trim();
    return text || null;
  }

  function resolveAxisControlsActiveTabId(){
    try{
      return normalizeAxisControlsTabId(global.Main?.session?.getActiveTab?.()?.id || null);
    }catch(err){
      return null;
    }
  }

  function resolveAxisControlsTabIdFromNode(node){
    let cursor = node || null;
    while(cursor && cursor !== global.document){
      const dataset = cursor.dataset || null;
      const candidate = normalizeAxisControlsTabId(
        dataset?.workspaceTabId
        || dataset?.tabId
        || dataset?.fontTabId
        || null
      );
      if(candidate){
        return candidate;
      }
      if(typeof cursor.getAttribute === 'function'){
        const attrCandidate = normalizeAxisControlsTabId(
          cursor.getAttribute('data-workspace-tab-id')
          || cursor.getAttribute('data-tab-id')
          || cursor.getAttribute('data-font-tab-id')
        );
        if(attrCandidate){
          return attrCandidate;
        }
      }
      cursor = cursor.parentElement || cursor.parentNode || null;
    }
    return null;
  }

  function resolveAxisControlsTabId(config){
    return normalizeAxisControlsTabId(
      config?.tabId
      || config?.workspaceTabId
      || resolveAxisControlsTabIdFromNode(config?.target || config?.svg || config?.host || config?.root || null)
      || resolveAxisControlsTabIdFromNode(activeHost || panelEl || null)
      || resolveAxisControlsActiveTabId()
    );
  }

  function resolveAxisControlsComponentKey(config, target){
    const direct = String(config?.componentKey || config?.type || config?.componentName || config?.component || '').trim();
    if(direct){ return direct; }
    const scopedRoot = target?.closest?.('[data-workspace-component]') || null;
    const fromRoot = String(scopedRoot?.dataset?.workspaceComponent || '').trim();
    if(fromRoot){ return fromRoot; }
    return 'axisControls';
  }

  function scheduleAxisControlFrame(config, target, reason, callback){
    if(typeof callback !== 'function'){ return null; }
    const tabId = resolveAxisControlsTabId({ ...(config || {}), target });
    if(!tabId){ return null; }
    const componentKey = resolveAxisControlsComponentKey(config, target);
    const owner = global.Components?.[componentKey] || axisControls;
    return Shared.componentLifecycle?.scheduleComponentFrame?.(owner, componentKey, {
      tabId,
      componentKey,
      reason: reason || 'axis-control-frame',
      strictRuntimeOwner: true
    }, callback) || null;
  }

  function scheduleAxisControlTimeout(config, target, reason, callback, delay){
    if(typeof callback !== 'function'){ return null; }
    const tabId = resolveAxisControlsTabId({ ...(config || {}), target });
    if(!tabId){ return null; }
    const componentKey = resolveAxisControlsComponentKey(config, target);
    const owner = global.Components?.[componentKey] || axisControls;
    return Shared.componentLifecycle?.scheduleComponentTimeout?.(owner, componentKey, {
      tabId,
      componentKey,
      reason: reason || 'axis-control-timeout',
      strictRuntimeOwner: true
    }, callback, delay) || null;
  }

  function getAxisLengthUiScopeKey(config){
    return (config && config.scopeId) ? String(config.scopeId) : '__default__';
  }

  function ensureAxisControlsState(config, reason){
    const tabId = resolveAxisControlsTabId(config);
    if(!tabId){
      return null;
    }
    const store = Shared.workspaceTabs?.ensureSharedControlState?.(tabId, AXIS_CONTROLS_STATE_KEY, {
      tabId,
      controlKey: AXIS_CONTROLS_STATE_KEY,
      reason: reason || 'axis-controls-state',
      strictTabOwnership: true
    });
    if(!store){
      return null;
    }
    if(!store[AXIS_LENGTH_UI_STATE_KEY] || typeof store[AXIS_LENGTH_UI_STATE_KEY] !== 'object'){
      store[AXIS_LENGTH_UI_STATE_KEY] = {};
    }
    return store;
  }

  function getAxisLengthGenerationKey(config, axisKey){
    const scopeKey = getAxisLengthUiScopeKey(config);
    return `${scopeKey}::${axisKey === 'y' ? 'y' : 'x'}`;
  }

  function ensureAxisControlsRuntime(config, target, reason){
    const tabId = resolveAxisControlsTabId({ ...(config || {}), target });
    if(!tabId){
      return null;
    }
    const runtime = Shared.workspaceTabs?.ensureRuntimeBucket?.(tabId, AXIS_CONTROLS_RUNTIME_KEY, {
      tabId,
      componentKey: AXIS_CONTROLS_RUNTIME_KEY,
      reason: reason || 'axis-controls-runtime',
      strictTabOwnership: true
    });
    return runtime ? { tabId, runtime } : null;
  }

  function nextAxisLengthGeneration(config, target, axisKey){
    const runtimeOwner = ensureAxisControlsRuntime(config, target, 'axis-length-generation-next');
    if(!runtimeOwner){
      return null;
    }
    const generations = runtimeOwner.runtime[AXIS_LENGTH_GENERATIONS_RUNTIME_KEY]
      || (runtimeOwner.runtime[AXIS_LENGTH_GENERATIONS_RUNTIME_KEY] = {});
    const key = getAxisLengthGenerationKey(config, axisKey);
    const previous = Number(generations[key]);
    const generation = Number.isFinite(previous) ? previous + 1 : 1;
    generations[key] = generation;
    return { tabId: runtimeOwner.tabId, key, generation };
  }

  function isAxisLengthGenerationCurrent(token){
    if(!token?.tabId || !token?.key || !Number.isFinite(Number(token.generation))){
      return false;
    }
    const runtime = Shared.workspaceTabs?.ensureRuntimeBucket?.(token.tabId, AXIS_CONTROLS_RUNTIME_KEY, {
      tabId: token.tabId,
      componentKey: AXIS_CONTROLS_RUNTIME_KEY,
      reason: 'axis-length-generation-check',
      strictTabOwnership: true
    });
    const generations = runtime?.[AXIS_LENGTH_GENERATIONS_RUNTIME_KEY];
    return Number(generations?.[token.key]) === Number(token.generation);
  }

  function resetAxisLengthWheelInteraction(){
    axisLengthWheelInteraction = null;
  }

  // Standard Cartesian axis edits own the graph frame, not the mounted axis
  // callback. Keep any ongoing refinement with that owner until it settles.
  function captureAxisFrameHistory(config){
    const target = config.getResizeTarget?.();
    const api = target?.__sharedResizableBoxApi;
    const owner = ensureAxisControlsRuntime(config, target, 'axis-frame-history');
    if(!owner || typeof api?.captureFrameHistory !== 'function') return null;
    owner.runtime.axisFrameSettlement?.finish();
    const before = api.captureFrameHistory();
    return before?.layout?.svgBox && before.owner?.id === owner.tabId
      ? { api, before, runtime: owner.runtime }
      : null;
  }

  function settleAxisFrameHistory(frame, axis, reason){
    const {api, before, runtime} = frame;
    let unregister = () => {};
    const settlement = {
      isCurrent: () => runtime.axisFrameSettlement === settlement
        && api.isFrameHistoryCurrent(before),
      finish(){
        if(runtime.axisFrameSettlement !== settlement) return false;
        const current = settlement.isCurrent();
        delete runtime.axisFrameSettlement;
        try{
          return current && api.commitFrameHistory(before, `axis-length-${axis}`, reason);
        }finally{
          unregister();
        }
      }
    };
    runtime.axisFrameSettlement = settlement;
    unregister = Shared.registerSvgPointerGestureForTab?.(before.owner, settlement.finish) || (() => {});
    return settlement;
  }

  function getNumericWheelPhase(input){
    const toolbarApi = Shared.getWorkspaceToolbarApi?.() || Shared.workspaceToolbar || null;
    return typeof toolbarApi?.getNumericWheelPhase === 'function'
      ? toolbarApi.getNumericWheelPhase(input)
      : null;
  }


  function bindWheelAwareAxisNumericInput(input, spec){
    if(!input || !spec || typeof spec.read !== 'function' || typeof spec.apply !== 'function'){
      return;
    }
    const isPrepared = config => typeof spec.prepared === 'function' ? spec.prepared(config) : spec.prepared === true;
    let interaction = null;
    const run = commit => {
      if(applyingFromUndo || !activeConfig || input.disabled){ return; }
      const config = activeConfig;
      const prepared = isPrepared(config);
      if(prepared && resolveAxisControlsTabId(config) !== resolveAxisControlsActiveTabId()) return;
      if(typeof spec.isSupported === 'function' && !spec.isSupported(config)){
        interaction = null;
        if(typeof spec.onUnsupported === 'function'){
          spec.onUnsupported(config, input);
        }
        return;
      }
      if(commit && interaction && (prepared || isPrepared(interaction.config))
        && !configsMatch(interaction.config, config)){
        interaction = null;
        syncPanelInputsFromConfig(config);
        return;
      }
      if(!interaction || !configsMatch(interaction.config, config)){
        interaction = {
          config,
          previousValue: spec.read(config)
        };
      }
      // Prepared commands have no live mutation or legacy snapshot replay.
      // The input is a draft until the owner accepts the entire gesture.
      if(prepared){
        if(!commit) return;
        const current = spec.read(config);
        const unchanged = Object.is(current, interaction.previousValue);
        interaction = null;
        if(unchanged && !input.validity.badInput
          && (input.value === '' || (Number.isFinite(Number(input.value))
            && (spec.allowSigned === true || Number(input.value) > 0
              || (spec.allowZero === true && Number(input.value) === 0))))){
          spec.apply(config, spec.parse(input.value, config));
        }
        syncPanelInputsFromConfig(config);
        return;
      }
      const requestedValue = typeof spec.parse === 'function'
        ? spec.parse(input.value, config)
        : input.value;
      if(typeof spec.log === 'function'){
        spec.log({ config, raw: input.value, requestedValue, commit });
      }
      spec.apply(config, requestedValue);
      const nextValue = spec.read(config, requestedValue);
      if(spec.sync !== false){
        syncPanelInputsFromConfig(config);
      }
      if(!commit){
        return;
      }
      const previousValue = interaction.previousValue;
      interaction = null;
      recordAxisStateChange(
        config,
        spec.stateKey,
        previousValue,
        nextValue,
        value => typeof spec.applySnapshot==='function' ? spec.applySnapshot(config,value) : spec.apply(config, value),
        spec.equals
      );
    };
    input.addEventListener('input', () => {
      if(isPrepared(activeConfig) || getNumericWheelPhase(input) === 'live'){
        run(false);
      }
    });
    input.addEventListener('change', () => run(true));
    // A user can deliberately type the currently displayed automatic
    // value. Browsers then omit change on blur although input occurred.
    // Commit the actual draft, not mere focus or a coalesced wheel gesture.
    input.addEventListener('blur', () => {
      if(isPrepared(activeConfig) && interaction && getNumericWheelPhase(input) !== 'live') run(true);
    });
    const toolbarApi = Shared.getWorkspaceToolbarApi?.() || Shared.workspaceToolbar || null;
    toolbarApi?.bindNumericWheelEnd?.(input, detail => {
      if(detail.committed !== true){
        const config = interaction?.config;
        interaction = null;
        if(config && isPrepared(config)
          && detail.ownerTabId === resolveAxisControlsTabId(config)){
          syncPanelInputsFromConfig(config);
        }
      }
    });
    input.addEventListener('keydown', event => {
      if(event.key === 'Escape' && activeConfig && isPrepared(activeConfig)){
        if(interaction){
          event.preventDefault();
          event.stopPropagation();
        }
        interaction = null;
        syncPanelInputsFromConfig(activeConfig);
      }
    });
  }

  function resolveToolbarHost(scopeId){
    const toolbarApi = Shared.getWorkspaceToolbarApi();
    if(typeof toolbarApi.resolveHost === 'function'){
      return toolbarApi.resolveHost(scopeId);
    }
    return null;
  }

  function showToolbarHost(host, hostClass, ownerTabId){
    const toolbarApi = Shared.getWorkspaceToolbarApi();
    if(typeof toolbarApi.showHost === 'function'){
      toolbarApi.showHost(host, { hostClass, ownerTabId });
      return;
    }
    if(!host){ return; }
    host.style.display = 'flex';
    host.classList.add('font-toolbar-host--visible');
    if(hostClass){ host.classList.add(hostClass); }
  }

  function hideToolbarHost(host){
    const toolbarApi = Shared.getWorkspaceToolbarApi();
    if(typeof toolbarApi.hideHost === 'function'){
      toolbarApi.hideHost(host);
      return;
    }
    if(!host){ return; }
    host.classList.remove('font-toolbar-host--visible');
    host.style.display = 'none';
  }

  function clearHostSizing(host){
    const toolbarApi = Shared.getWorkspaceToolbarApi();
    if(typeof toolbarApi.clearHostSizing === 'function'){
      toolbarApi.clearHostSizing(host);
      return;
    }
    if(!host || !host.style){ return; }
    host.style.removeProperty('min-width');
    host.style.removeProperty('max-width');
    host.style.removeProperty('width');
  }

  function getUndoManager(){
    return Shared.styleUndo?.getUndoManager?.() || null;
  }

  function configsMatch(a, b){
    if(!a || !b){ return false; }
    const axisA = a.axis || '';
    const axisB = b.axis || '';
    if(axisA !== axisB){ return false; }
    const scopeA = a.scopeId || '';
    const scopeB = b.scopeId || '';
    if(scopeA !== scopeB){ return false; }
    const tabA = normalizeAxisControlsTabId(a.tabId || a.workspaceTabId || resolveAxisControlsTabIdFromNode(a.target || a.svg || a.host || a.root || null));
    const tabB = normalizeAxisControlsTabId(b.tabId || b.workspaceTabId || resolveAxisControlsTabIdFromNode(b.target || b.svg || b.host || b.root || null));
    return !tabA && !tabB ? true : tabA === tabB;
  }

  function sanitizeTickValue(value){
    if(value === null || value === undefined || value === ''){ return null; }
    const numeric = Number(value);
    if(!Number.isFinite(numeric) || numeric <= 0){ return null; }
    return numeric;
  }

  function sanitizeTickOrigin(value){
    if(value == null || value === '') return null;
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : null;
  }

  function sanitizeTickLabelAngleValue(value){
    if(value === null || value === undefined || value === ''){ return null; }
    if(typeof Shared.chartStyle?.normalizeOptionalXAxisLabelAngle === 'function'){
      return Shared.chartStyle.normalizeOptionalXAxisLabelAngle(value);
    }
    const numeric = Number(value);
    if(!Number.isFinite(numeric)){ return null; }
    return Math.max(-90, Math.min(90, numeric));
  }

  function resolveDisplayedTickInterval(config){
    const storedValue = sanitizeTickValue(
      typeof config?.getTickInterval === 'function'
        ? config.getTickInterval(config.axis)
        : null
    );
    if(storedValue !== null){
      return { value: storedValue, automatic: false };
    }
    const effectiveValue = sanitizeTickValue(
      typeof config?.getEffectiveTickInterval === 'function'
        ? config.getEffectiveTickInterval(config.axis)
        : null
    );
    return { value: effectiveValue, automatic: effectiveValue !== null };
  }

  function resolveTickInputMinimum(value){
    const numeric = sanitizeTickValue(value);
    if(numeric === null){
      return 1;
    }
    const fractional = numeric - Math.floor(numeric);
    if(fractional > 1e-12){
      return Number.parseFloat(fractional.toPrecision(12));
    }
    return 1;
  }

  function resolveDefaultMajorTickLength(config){
    const configuredDefault = typeof config?.getDefaultMajorTickLength === 'function'
      ? config.getDefaultMajorTickLength(config.axis)
      : config?.defaultMajorTickLength;
    const sanitizedConfiguredDefault = sanitizeMajorTickLengthValue(configuredDefault);
    if(sanitizedConfiguredDefault !== null){
      return sanitizedConfiguredDefault;
    }
    const sharedDefault = sanitizeMajorTickLengthValue(Shared.chartStyle?.DEFAULT_MAJOR_TICK_LENGTH);
    return sharedDefault === null ? 6 : sharedDefault;
  }

  function sanitizeMajorTickLengthValue(value){
    if(value === null || value === undefined || value === ''){ return null; }
    const numeric = Number(value);
    if(!Number.isFinite(numeric) || numeric < 0 || numeric > 100){ return null; }
    return numeric;
  }

  function sanitizeThicknessValue(value){
    if(value === null || value === undefined || value === ''){ return null; }
    const numeric = Number(value);
    if(!Number.isFinite(numeric) || numeric <= 0){ return null; }
    return numeric;
  }

  function resolveThicknessEditorConstraint(config){
    const configuredMinimum = Number(config?.thicknessMin);
    const minimum = Number.isFinite(configuredMinimum) ? configuredMinimum : 0.25;
    const tabId = String(config?.tabId || '').trim();
    const tabs = global.Main?.session?.workspaceState?.tabs;
    const tab = tabId && Array.isArray(tabs)
      ? tabs.find(item => String(item?.id || '') === tabId) : null;
    const binding = tab?.prismBinding;
    const proof = binding?.savebackProof;
    const profile = Shared.prismCodec?.capabilities?.axisThickness;
    const points = Number(profile?.pointRange?.min);
    const slope = Number(profile?.importCalibration?.slope);
    const intercept = Number(profile?.importCalibration?.intercept);
    const baselinePoints = Number(proof?.prismAxisThicknessPoints);
    if(binding?.sourceFormat !== 'prism' || proof?.axisThicknessSupported !== true
      || proof?.prismAxisThicknessPoints == null || !Number.isFinite(baselinePoints)
      || !Number.isFinite(points) || !Number.isFinite(slope) || !Number.isFinite(intercept)){
      return { minimum, message: String(config?.thicknessMinimumMessage || ''), prismBound: false };
    }
    const nativeMinimum = Number((points * slope + intercept).toFixed(4));
    const useNativeMinimum = nativeMinimum >= minimum;
    return {
      minimum: Math.max(minimum, nativeMinimum),
      message: useNativeMinimum
        ? `Prism's minimum is ${nativeMinimum.toFixed(4)} px (${points} pt).`
        : String(config?.thicknessMinimumMessage || `Thickness must be at least ${minimum} px.`),
      prismBound: true
    };
  }

  function sanitizeDatasetSpacingValue(value){
    if(value === null || value === undefined || value === ''){ return null; }
    const numeric = Number(value);
    if(!Number.isFinite(numeric) || numeric <= 0){ return null; }
    return numeric;
  }

  const PX_PER_INCH = 96;
  const MM_PER_INCH = 25.4;
  const PX_PER_MM = PX_PER_INCH / MM_PER_INCH;
  const AXIS_LENGTH_UNIT_PX = 'px';
  const AXIS_LENGTH_UNIT_MM = 'mm';
  const AXIS_LENGTH_UNITS = new Set([AXIS_LENGTH_UNIT_PX, AXIS_LENGTH_UNIT_MM]);

  function sanitizeAxisLengthValue(value){
    if(value === null || value === undefined || value === ''){ return null; }
    const numeric = Number(value);
    if(!Number.isFinite(numeric) || numeric <= 0){ return null; }
    return numeric;
  }

  function sanitizeAxisLengthUnit(value){
    const normalized = String(value || '').trim().toLowerCase();
    return AXIS_LENGTH_UNITS.has(normalized) ? normalized : AXIS_LENGTH_UNIT_PX;
  }

  function convertAxisLengthToPx(value, unit){
    const numeric = sanitizeAxisLengthValue(value);
    if(numeric == null){ return null; }
    const normalizedUnit = sanitizeAxisLengthUnit(unit);
    if(normalizedUnit === AXIS_LENGTH_UNIT_MM){
      return numeric * PX_PER_MM;
    }
    return numeric;
  }

  function convertAxisLengthFromPx(valuePx, unit){
    const numeric = sanitizeAxisLengthValue(valuePx);
    if(numeric == null){ return null; }
    const normalizedUnit = sanitizeAxisLengthUnit(unit);
    if(normalizedUnit === AXIS_LENGTH_UNIT_MM){
      return numeric / PX_PER_MM;
    }
    return numeric;
  }

  function formatAxisLengthDisplay(value, unit){
    const numeric = sanitizeAxisLengthValue(value);
    if(numeric == null){ return ''; }
    const normalizedUnit = sanitizeAxisLengthUnit(unit);
    const decimals = normalizedUnit === AXIS_LENGTH_UNIT_MM ? 2 : 4;
    const factor = Math.pow(10, decimals);
    const rounded = Math.round(numeric * factor) / factor;
    return String(rounded).replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
  }

  function sanitizeGraphSizeSnapshot(value){
    if(!value || typeof value !== 'object'){
      return null;
    }
    const width = sanitizeAxisLengthValue(value.width);
    const height = sanitizeAxisLengthValue(value.height);
    if(width == null || height == null){
      return null;
    }
    return { width, height };
  }

  function areGraphSizeSnapshotsEqual(a, b){
    const left = sanitizeGraphSizeSnapshot(a);
    const right = sanitizeGraphSizeSnapshot(b);
    if(!left || !right){
      return false;
    }
    return areNumbersClose(left.width, right.width, 1e-6)
      && areNumbersClose(left.height, right.height, 1e-6);
  }

  function isAxisLengthProportionLocked(config){
    if(!config || typeof config !== 'object'){
      return false;
    }
    if(typeof config.isAxisLengthProportionLocked === 'function'){
      try{
        return config.isAxisLengthProportionLocked(config.axis, config) === true;
      }catch(err){
        logDebug('axis length proportion-lock read failed', {
          axis: config.axis || null,
          scopeId: config.scopeId || null,
          error: err && err.message
        });
      }
    }
    return config.axisLengthProportionLocked === true;
  }

  function getAxisLengthUiState(config){
    const scopeKey = getAxisLengthUiScopeKey(config);
    const store = ensureAxisControlsState(config, 'axis-length-ui-state');
    if(!store){
      return {
        unit: AXIS_LENGTH_UNIT_PX,
        preserveProportions: false
      };
    }
    const bucket = store[AXIS_LENGTH_UI_STATE_KEY];
    if(!bucket[scopeKey] || typeof bucket[scopeKey] !== 'object'){
      bucket[scopeKey] = {
        unit: AXIS_LENGTH_UNIT_PX,
        preserveProportions: false
      };
    }
    const state = bucket[scopeKey];
    state.unit = sanitizeAxisLengthUnit(state.unit);
    state.preserveProportions = state.preserveProportions === true;
    return state;
  }

  function readAxisLengthPx(config){
    if(!config || typeof config.getAxisLength !== 'function'){
      return null;
    }
    try{
      const value = config.getAxisLength(config.axis, { unit: AXIS_LENGTH_UNIT_PX, config });
      return sanitizeAxisLengthValue(value);
    }catch(err){
      logDebug('axis length read failed', {
        axis: config ? config.axis : null,
        scopeId: config ? config.scopeId : null,
        error: err && err.message
      });
      return null;
    }
  }

  function readAxisLengthBounds(config){
    if(!config || typeof config.getAxisLengthBounds !== 'function'){
      return null;
    }
    try{
      const raw = config.getAxisLengthBounds(config.axis, config);
      if(!raw || typeof raw !== 'object'){
        return null;
      }
      const min = sanitizeAxisLengthValue(raw.min);
      const max = sanitizeAxisLengthValue(raw.max);
      const step = sanitizeAxisLengthValue(raw.step);
      const result = {};
      if(min != null){ result.min = min; }
      if(max != null){ result.max = max; }
      if(step != null){ result.step = step; }
      return Object.keys(result).length ? result : null;
    }catch(err){
      logDebug('axis length bounds read failed', {
        axis: config ? config.axis : null,
        scopeId: config ? config.scopeId : null,
        error: err && err.message
      });
      return null;
    }
  }

  function readGraphSizeSnapshot(config){
    if(!config || typeof config.getGraphSize !== 'function'){
      return null;
    }
    try{
      const raw = config.getGraphSize(config.axis, config);
      return sanitizeGraphSizeSnapshot(raw);
    }catch(err){
      logDebug('graph size snapshot read failed', {
        axis: config ? config.axis : null,
        scopeId: config ? config.scopeId : null,
        error: err && err.message
      });
      return null;
    }
  }

  function resolveAxisBounds(config){
    if(!config || typeof config !== 'object'){
      return null;
    }
    let bounds = null;
    if(typeof config.getAxisBounds === 'function'){
      try{
        bounds = config.getAxisBounds(config.axis, config) || null;
      }catch(err){
        bounds = null;
      }
    }
    const minRaw = bounds && bounds.min !== undefined
      ? bounds.min
      : (bounds && bounds.axisMin !== undefined ? bounds.axisMin : config.axisMin);
    const maxRaw = bounds && bounds.max !== undefined
      ? bounds.max
      : (bounds && bounds.axisMax !== undefined ? bounds.axisMax : config.axisMax);
    const min = Number(minRaw);
    const max = Number(maxRaw);
    if(!Number.isFinite(min) || !Number.isFinite(max) || max <= min){
      return null;
    }
    return { min, max };
  }

  function areNumbersClose(a, b, tolerance){
    if(!Number.isFinite(a) || !Number.isFinite(b)){
      return false;
    }
    const delta = Math.abs(a - b);
    const base = Math.max(1, Math.abs(a), Math.abs(b));
    const epsilon = Number.isFinite(tolerance) && tolerance > 0
      ? tolerance
      : base * 1e-9;
    return delta <= epsilon;
  }

  function buildInitialBrokenAxisSegments(bounds){
    if(!bounds || !Number.isFinite(bounds.min) || !Number.isFinite(bounds.max) || bounds.max <= bounds.min){
      return null;
    }
    const span = bounds.max - bounds.min;
    if(!Number.isFinite(span) || span <= 0){
      return null;
    }
    // Keep a visible gap while leaving enough room for both edge segments.
    const minGap = Math.max(span * 0.08, span * 0.02);
    let firstEnd = bounds.min + span * 0.45;
    let secondStart = bounds.min + span * 0.55;
    if(secondStart - firstEnd < minGap){
      const mid = bounds.min + span * 0.5;
      firstEnd = mid - (minGap / 2);
      secondStart = mid + (minGap / 2);
    }
    firstEnd = Math.max(bounds.min + (span * 0.05), Math.min(firstEnd, bounds.max - (span * 0.1)));
    secondStart = Math.min(bounds.max - (span * 0.05), Math.max(secondStart, bounds.min + (span * 0.1)));
    if(!(firstEnd > bounds.min && secondStart < bounds.max && firstEnd < secondStart)){
      return null;
    }
    return [
      { start: bounds.min, end: firstEnd },
      { start: secondStart, end: bounds.max }
    ];
  }

  const MIN_MINOR_SUBDIVISIONS = 1;
  const MAX_MINOR_SUBDIVISIONS = 9;
  const DEFAULT_MINOR_SUBDIVISIONS = (
    Shared && Shared.chartStyle && Number.isFinite(Shared.chartStyle.DEFAULT_MINOR_TICK_SUBDIVISIONS)
  )
    ? Shared.chartStyle.DEFAULT_MINOR_TICK_SUBDIVISIONS
    : 3;

  function sanitizeMinorSubdivisionValue(value){
    if(value==='auto') return value;
    const numeric = Number(value);
    if(!Number.isFinite(numeric)){
      return DEFAULT_MINOR_SUBDIVISIONS;
    }
    const rounded = Math.round(numeric);
    return Math.max(MIN_MINOR_SUBDIVISIONS, Math.min(MAX_MINOR_SUBDIVISIONS, rounded));
  }

  function sanitizeColorState(value){
    if(typeof value !== 'string'){ return null; }
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  }

  function normalizeColorForCompare(value){
    const sanitized = sanitizeColorState(value);
    return sanitized ? sanitized.toLowerCase() : '';
  }

  const axisExtras = Shared.axisExtras = Shared.axisExtras || {};
  if(typeof axisExtras.sanitizeEntry !== 'function'){
    const AXIS_EXTRA_LINE_PATTERNS = new Set(['solid', 'dashed', 'dotted']);
    const AXIS_EXTRA_DEFAULTS = Object.freeze({
      showTick: false,
      showLine: true,
      label: '',
      lineColor: null,
      lineWidth: 1,
      linePattern: 'dotted',
      lineTransparency: 0,
      shadeToNext: false,
      shadeColor: '#82c8b6',
      shadeOpacity: 25
    });

    function sanitizeAxisExtraLineColor(value){
      if(typeof value !== 'string'){
        return null;
      }
      const trimmed = value.trim();
      return trimmed ? trimmed : null;
    }

    function sanitizeAxisExtraLineWidth(value){
      const numeric = Number(value);
      if(!Number.isFinite(numeric) || numeric <= 0){
        return null;
      }
      return numeric;
    }

    function sanitizeAxisExtraLinePattern(value){
      if(typeof value !== 'string'){
        return AXIS_EXTRA_DEFAULTS.linePattern;
      }
      const normalized = value.trim().toLowerCase();
      return AXIS_EXTRA_LINE_PATTERNS.has(normalized) ? normalized : AXIS_EXTRA_DEFAULTS.linePattern;
    }

    function sanitizeAxisExtraLineTransparency(value){
      if(value === undefined || value === null || value === ''){
        return AXIS_EXTRA_DEFAULTS.lineTransparency;
      }
      const numeric = Number(value);
      if(!Number.isFinite(numeric)){
        return AXIS_EXTRA_DEFAULTS.lineTransparency;
      }
      if(numeric < 0){
        return 0;
      }
      if(numeric > 100){
        return 100;
      }
      return numeric;
    }

    function sanitizeShadeColor(value){
      return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value.trim())
        ? value.trim().toLowerCase() : AXIS_EXTRA_DEFAULTS.shadeColor;
    }

    function sanitizeShadeOpacity(value){
      const numeric = Number(value);
      return value == null || value === '' || !Number.isFinite(numeric)
        ? AXIS_EXTRA_DEFAULTS.shadeOpacity : Math.min(100, Math.max(0, numeric));
    }

    function getAxisExtraDefaults(options){
      const defaults = options && options.defaults ? options.defaults : AXIS_EXTRA_DEFAULTS;
      return {
        showTick: defaults.showTick !== undefined ? !!defaults.showTick : AXIS_EXTRA_DEFAULTS.showTick,
        showLine: defaults.showLine !== undefined ? !!defaults.showLine : AXIS_EXTRA_DEFAULTS.showLine,
        label: defaults.label != null ? String(defaults.label) : AXIS_EXTRA_DEFAULTS.label,
        lineColor: sanitizeAxisExtraLineColor(defaults.lineColor ?? defaults.color),
        lineWidth: sanitizeAxisExtraLineWidth(defaults.lineWidth ?? defaults.thickness ?? defaults.strokeWidth),
        linePattern: sanitizeAxisExtraLinePattern(defaults.linePattern ?? defaults.pattern ?? defaults.lineStyle),
        lineTransparency: sanitizeAxisExtraLineTransparency(defaults.lineTransparency ?? defaults.transparency),
        shadeToNext: !!defaults.shadeToNext,
        shadeColor: sanitizeShadeColor(defaults.shadeColor),
        shadeOpacity: sanitizeShadeOpacity(defaults.shadeOpacity)
      };
    }

    function sanitizeAxisExtraEntry(entry, options){
      if(!entry || typeof entry !== 'object'){
        return null;
      }
      const defaults = getAxisExtraDefaults(options);
      const rawValue = entry.value ?? entry.at ?? entry.position ?? entry.y ?? entry.x;
      const value = Number(rawValue);
      if(!Number.isFinite(value)){
        return null;
      }
      const showTick = entry.showTick !== undefined ? !!entry.showTick : (entry.tick !== undefined ? !!entry.tick : defaults.showTick);
      const showLine = entry.showLine !== undefined ? !!entry.showLine : (entry.line !== undefined ? !!entry.line : defaults.showLine);
      let label = defaults.label;
      if(entry.label !== undefined && entry.label !== null){
        label = String(entry.label);
      }else if(entry.text !== undefined && entry.text !== null){
        label = String(entry.text);
      }
      const lineColor = sanitizeAxisExtraLineColor(entry.lineColor ?? entry.color ?? defaults.lineColor);
      const lineWidth = sanitizeAxisExtraLineWidth(entry.lineWidth ?? entry.thickness ?? entry.strokeWidth ?? defaults.lineWidth);
      const linePattern = sanitizeAxisExtraLinePattern(entry.linePattern ?? entry.pattern ?? entry.lineStyle ?? defaults.linePattern);
      const rawLineTransparency = entry.lineTransparency ?? entry.transparency;
      const rawAlpha = rawLineTransparency == null ? entry.alpha : null;
      const rawOpacity = rawLineTransparency == null && rawAlpha == null ? entry.opacity : null;
      let lineTransparency = rawLineTransparency;
      if(lineTransparency == null && rawAlpha != null){
        const alphaNumeric = Number(rawAlpha);
        lineTransparency = Number.isFinite(alphaNumeric) && alphaNumeric >= 0 && alphaNumeric <= 1
          ? alphaNumeric * 100
          : alphaNumeric;
      }
      if(lineTransparency == null && rawOpacity != null){
        const opacityNumeric = Number(rawOpacity);
        lineTransparency = Number.isFinite(opacityNumeric) && opacityNumeric >= 0 && opacityNumeric <= 1
          ? (1 - opacityNumeric) * 100
          : opacityNumeric;
      }
      lineTransparency = sanitizeAxisExtraLineTransparency(lineTransparency ?? defaults.lineTransparency);
      const source = typeof entry.source === 'string' && entry.source.trim()
        ? entry.source.trim()
        : null;
      const shadeEnd = entry.shadeEnd == null || entry.shadeEnd === '' ? NaN : Number(entry.shadeEnd);
      return {
        value,
        showTick,
        showLine,
        label,
        lineColor,
        lineWidth,
        linePattern,
        lineTransparency,
        shadeToNext: entry.shadeToNext === true,
        shadeColor: sanitizeShadeColor(entry.shadeColor),
        shadeOpacity: sanitizeShadeOpacity(entry.shadeOpacity),
        ...(Number.isFinite(shadeEnd) ? { shadeEnd } : {}),
        ...(source ? { source } : {})
      };
    }

    function sanitizeAxisExtraEntries(entries, options){
      if(!Array.isArray(entries)){
        return [];
      }
      return entries
        .map(entry => sanitizeAxisExtraEntry(entry, options))
        .filter(entry => !!entry);
    }

    function toScaleValue(rawValue, options){
      const numeric = Number(rawValue);
      if(!Number.isFinite(numeric)){
        return null;
      }
      const logScale = !!(options && options.logScale);
      if(logScale){
        if(numeric <= 0){
          return null;
        }
        return Math.log10(numeric);
      }
      return numeric;
    }

    function getAxisExtraLabel(entry){
      if(!entry || typeof entry !== 'object'){
        return '';
      }
      const raw = entry.label ?? entry.text;
      if(raw === undefined || raw === null){
        return '';
      }
      const text = String(raw).trim();
      return text;
    }

    function isAxisExtraNearMajor(value, majorTicks, tolerance){
      if(!Array.isArray(majorTicks) || !majorTicks.length){
        return false;
      }
      return majorTicks.some(tick => Number.isFinite(tick) && Math.abs(tick - value) <= tolerance);
    }

    function renderLinearAxisExtras(options){
      const entries = sanitizeAxisExtraEntries(options && options.entries, options);
      const axisMin = Number(options && options.axisMin);
      const axisMax = Number(options && options.axisMax);
      const toPixel = options && typeof options.toPixel === 'function' ? options.toPixel : null;
      const convert = options && typeof options.toScaleValue === 'function'
        ? options.toScaleValue
        : value => toScaleValue(value, { logScale: !!(options && options.logScale) });
      const majorTicks = Array.isArray(options && options.majorTicks) ? options.majorTicks : [];
      const isValueVisible = options && typeof options.isValueVisible === 'function'
        ? options.isValueVisible
        : (() => true);
      const onSkip = options && typeof options.onSkip === 'function' ? options.onSkip : null;
      const onLine = options && typeof options.onLine === 'function' ? options.onLine : null;
      const onTick = options && typeof options.onTick === 'function' ? options.onTick : null;
      const onLabel = options && typeof options.onLabel === 'function' ? options.onLabel : null;
      const showGrid = !!(options && options.showGrid);
      const span = Math.abs((axisMax - axisMin) || 1);
      const tolerance = Number.isFinite(options && options.tolerance)
        ? Math.max(0, Number(options.tolerance))
        : Math.max(1e-9, span / 1000000);
      const stats = { rendered: 0, ticks: 0, lines: 0, labels: 0, skipped: 0 };

      if(!toPixel || !Number.isFinite(axisMin) || !Number.isFinite(axisMax)){
        return stats;
      }

      entries.forEach((entry, index) => {
        const scaleValue = convert(entry.value);
        if(!Number.isFinite(scaleValue)){
          stats.skipped += 1;
          if(onSkip){ onSkip({ reason: 'invalid-value', index, entry, scaleValue }); }
          return;
        }
        if(scaleValue < axisMin || scaleValue > axisMax){
          stats.skipped += 1;
          if(onSkip){ onSkip({ reason: 'outside-range', index, entry, scaleValue }); }
          return;
        }
        if(!isValueVisible(scaleValue)){
          stats.skipped += 1;
          if(onSkip){ onSkip({ reason: 'axis-gap', index, entry, scaleValue }); }
          return;
        }
        const pixel = toPixel(scaleValue);
        if(!Number.isFinite(pixel)){
          stats.skipped += 1;
          if(onSkip){ onSkip({ reason: 'non-finite-pixel', index, entry, scaleValue, pixel }); }
          return;
        }
        const nearMajor = isAxisExtraNearMajor(scaleValue, majorTicks, tolerance);
        if(entry.showLine && !(showGrid && nearMajor) && onLine){
          onLine({ index, entry, scaleValue, pixel, nearMajor, tolerance });
          stats.lines += 1;
        }
        if(entry.showTick && !nearMajor && onTick){
          onTick({ index, entry, scaleValue, pixel, nearMajor, tolerance });
          stats.ticks += 1;
        }
        const label = getAxisExtraLabel(entry);
        if(label && onLabel){
          onLabel({ index, entry, scaleValue, pixel, label, nearMajor, tolerance });
          stats.labels += 1;
        }
        stats.rendered += 1;
      });
      return stats;
    }

    // An explicit endpoint allows shading independently of boundary strokes.
    // Otherwise follow the next visible reference line as it moves.
    function renderAxisShading(options = {}){
      const entries = sanitizeAxisExtraEntries(options.entries, options);
      const axisMin = Number(options.axisMin);
      const axisMax = Number(options.axisMax);
      const toPixel = options.toPixel;
      const addRect = options.addRect;
      if(!Number.isFinite(axisMin) || !Number.isFinite(axisMax) || axisMax <= axisMin
        || typeof toPixel !== 'function' || typeof addRect !== 'function'){
        return 0;
      }
      const convert = typeof options.toScaleValue === 'function'
        ? options.toScaleValue
        : value => toScaleValue(value, { logScale: !!options.logScale });
      const boundaries = entries.filter(entry => entry.showLine || entry.shadeEnd != null)
        .map(entry => ({ entry, position: convert(entry.value) }))
        .filter(item => Number.isFinite(item.position))
        .sort((a, b) => a.position - b.position);
      const segments = Array.isArray(options.visibleSegments) && options.visibleSegments.length
        ? options.visibleSegments
        : [{ start: axisMin, end: axisMax }];
      let count = 0;
      boundaries.forEach((current, index) => {
        if(!current.entry.shadeToNext){ return; }
        const endPosition = current.entry.shadeEnd != null ? convert(current.entry.shadeEnd)
          : boundaries.find((candidate, candidateIndex) => candidate.entry.showLine
            && candidateIndex > index && candidate.position > current.position)?.position;
        if(!Number.isFinite(endPosition) || endPosition <= current.position){ return; }
        segments.forEach(segment => {
          const start = Math.max(axisMin, current.position, Number(segment.start));
          const end = Math.min(axisMax, endPosition, Number(segment.end));
          if(!Number.isFinite(start) || !Number.isFinite(end) || end <= start){ return; }
          const a = toPixel(start);
          const b = toPixel(end);
          if(!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a - b) < 0.01){ return; }
          const first = Math.min(a, b);
          const length = Math.abs(a - b);
          const horizontal = options.axis === 'x';
          const crossStart = Number(options.plotStart);
          const crossEnd = Number(options.plotEnd);
          if(!Number.isFinite(crossStart) || !Number.isFinite(crossEnd)){ return; }
          addRect({
            x: horizontal ? first : Math.min(crossStart, crossEnd),
            y: horizontal ? Math.min(crossStart, crossEnd) : first,
            width: horizontal ? length : Math.abs(crossEnd - crossStart),
            height: horizontal ? Math.abs(crossEnd - crossStart) : length,
            fill: current.entry.shadeColor,
            'fill-opacity': current.entry.shadeOpacity / 100,
            'pointer-events': 'none',
            'data-axis-shade': options.axis,
            'data-graph-viewport-exclude': '1'
          });
          count += 1;
        });
      });
      return count;
    }

    // SVG paint order is document order. Keep user reference regions and lines
    // together beneath all plot content, even if renderers append axes, data,
    // regression overlays or annotations in a different order.
    function createReferenceBackgroundLayers(svg){
      const doc = svg.ownerDocument;
      const namespace = svg.namespaceURI;
      const shadingLayer = doc.createElementNS(namespace, 'g');
      shadingLayer.setAttribute('data-layer', 'axis-reference-shading');
      shadingLayer.style.pointerEvents = 'none';
      const lineLayer = doc.createElementNS(namespace, 'g');
      lineLayer.setAttribute('data-layer', 'axis-reference-lines');
      svg.insertBefore(shadingLayer, svg.firstChild);
      svg.insertBefore(lineLayer, shadingLayer.nextSibling);
      return { shadingLayer, lineLayer };
    }

    function getAxisExtraLineStyle(entry, options){
      const fallbackStroke = sanitizeAxisExtraLineColor(options && options.defaultStroke) || '#000000';
      const fallbackWidth = sanitizeAxisExtraLineWidth(options && options.defaultStrokeWidth) || 1;
      const fallbackPattern = sanitizeAxisExtraLinePattern(options && options.defaultPattern);
      const fallbackTransparency = sanitizeAxisExtraLineTransparency(options && options.defaultTransparency);
      const stroke = sanitizeAxisExtraLineColor(entry && entry.lineColor) || fallbackStroke;
      const strokeWidth = sanitizeAxisExtraLineWidth(entry && entry.lineWidth) || fallbackWidth;
      const linePattern = sanitizeAxisExtraLinePattern((entry && entry.linePattern) || fallbackPattern);
      const lineTransparency = sanitizeAxisExtraLineTransparency((entry && entry.lineTransparency) ?? fallbackTransparency);
      const opacity = Math.max(0, Math.min(1, 1 - (lineTransparency / 100)));
      let strokeDasharray = null;
      let strokeLinecap = 'butt';
      if(linePattern === 'dashed'){
        const dash = Math.max(3, Math.round(strokeWidth * 3));
        const gap = Math.max(2, Math.round(strokeWidth * 2));
        strokeDasharray = `${dash} ${gap}`;
      }else if(linePattern === 'dotted'){
        // Zero-length dashes with round caps render true circular dots.
        const gap = Math.max(2, Number((strokeWidth * 4).toFixed(2)));
        strokeDasharray = `0 ${gap}`;
        strokeLinecap = 'round';
      }
      return {
        stroke,
        strokeWidth,
        linePattern,
        lineTransparency,
        opacity,
        strokeDasharray,
        strokeLinecap
      };
    }

    function ensureAxisExtrasNode(settings, axis){
      if(!settings || typeof settings !== 'object' || !axis){
        return null;
      }
      if(!settings[axis] || typeof settings[axis] !== 'object'){
        settings[axis] = {};
      }
      if(!Array.isArray(settings[axis].additionalTicks)){
        settings[axis].additionalTicks = [];
      }
      return settings[axis];
    }

    function getAxisEntries(settings, axis, options){
      const node = ensureAxisExtrasNode(settings, axis);
      if(!node){
        return [];
      }
      const sanitized = sanitizeAxisExtraEntries(node.additionalTicks, options);
      node.additionalTicks = sanitized;
      return sanitized;
    }

    function setAxisEntries(settings, axis, entries, options){
      const node = ensureAxisExtrasNode(settings, axis);
      if(!node){
        return [];
      }
      node.additionalTicks = sanitizeAxisExtraEntries(entries, options);
      return node.additionalTicks;
    }

    function updateAxisEntry(settings, axis, index, entry, options){
      const node = ensureAxisExtrasNode(settings, axis);
      if(!node || !Number.isInteger(index) || index < 0){
        return null;
      }
      const next = sanitizeAxisExtraEntry(entry, options);
      if(!next){
        return null;
      }
      const entries = sanitizeAxisExtraEntries(node.additionalTicks, options);
      if(index >= entries.length){
        return null;
      }
      entries[index] = next;
      node.additionalTicks = entries;
      return next;
    }

    function addAxisEntry(settings, axis, options){
      const node = ensureAxisExtrasNode(settings, axis);
      if(!node){
        return null;
      }
      const entries = sanitizeAxisExtraEntries(node.additionalTicks, options);
      const defaults = getAxisExtraDefaults(options);
      const increment = Number.isFinite(options && options.increment) ? Number(options.increment) : 1;
      const last = entries.length ? entries[entries.length - 1] : null;
      const value = Number.isFinite(last?.value) ? Number(last.value) + increment : 0;
      const next = {
        value,
        showTick: defaults.showTick,
        showLine: defaults.showLine,
        label: defaults.label,
        lineColor: defaults.lineColor,
        lineWidth: defaults.lineWidth,
        linePattern: defaults.linePattern,
        lineTransparency: defaults.lineTransparency,
        shadeToNext: defaults.shadeToNext,
        shadeColor: defaults.shadeColor,
        shadeOpacity: defaults.shadeOpacity
      };
      entries.push(next);
      node.additionalTicks = entries;
      return next;
    }

    function removeAxisEntry(settings, axis, index, options){
      const node = ensureAxisExtrasNode(settings, axis);
      if(!node || !Number.isInteger(index) || index < 0){
        return null;
      }
      const entries = sanitizeAxisExtraEntries(node.additionalTicks, options);
      if(index >= entries.length){
        return null;
      }
      const removed = entries.splice(index, 1)[0] || null;
      node.additionalTicks = entries;
      return removed;
    }

    // Equation references are graph decorations, not extra ticks or data.
    function normalizeEquationLines(entries){
      if(!Array.isArray(entries)) return [];
      return entries.flatMap(entry => {
        if(!entry || entry.slope == null || entry.intercept == null
          || entry.slope === '' || entry.intercept === '') return [];
        const slope = Number(entry.slope), intercept = Number(entry.intercept);
        if(!Number.isFinite(slope) || !Number.isFinite(intercept)) return [];
        const paint = sanitizeAxisExtraEntry({ ...entry, value: 0 });
        return [{ slope, intercept, lineColor: paint.lineColor, lineWidth: paint.lineWidth,
          linePattern: paint.linePattern, lineTransparency: paint.lineTransparency }];
      });
    }

    // Clip in data coordinates before converting to pixels. Do not extend
    // ranges, mutate observations or use a regression model.
    function clipEquationLine(entry, xScale, yScale){
      const { slope, intercept } = entry;
      let lo = xScale.min, hi = xScale.max;
      if(![lo, hi, yScale.min, yScale.max, slope, intercept].every(Number.isFinite)
        || lo >= hi || yScale.min >= yScale.max) return null;
      if(slope === 0){
        if(intercept < yScale.min || intercept > yScale.max) return null;
      }else{
        const a = (yScale.min - intercept) / slope, b = (yScale.max - intercept) / slope;
        lo = Math.max(lo, Math.min(a,b)); hi = Math.min(hi, Math.max(a,b));
      }
      if(!(hi > lo)) return null;
      return [{x:lo,y:slope*lo+intercept},{x:hi,y:slope*hi+intercept}];
    }

    function renderEquationLines({entries, layer, xScale, yScale, xToPixel, yToPixel, supported}){
      if(!supported || !layer) return;
      normalizeEquationLines(entries).forEach(entry => {
        const points = clipEquationLine(entry,xScale,yScale);
        if(!points) return;
        const style = getAxisExtraLineStyle(entry);
        const line = layer.ownerDocument.createElementNS('http://www.w3.org/2000/svg','line');
        const attrs = { x1:xToPixel(points[0].x), y1:yToPixel(points[0].y),
          x2:xToPixel(points[1].x), y2:yToPixel(points[1].y), stroke:style.stroke,
          'stroke-width':style.strokeWidth, opacity:style.opacity,
          'data-equation-reference-line':'1' };
        if(style.strokeDasharray) attrs['stroke-dasharray'] = style.strokeDasharray;
        if(style.strokeLinecap) attrs['stroke-linecap'] = style.strokeLinecap;
        for(const [key,value] of Object.entries(attrs)) line.setAttribute(key,String(value));
        layer.appendChild(line);
      });
    }

    function normalizeCategoryAnchor(columns){
      if(!Array.isArray(columns) || !columns.length || columns.some(c => !Number.isSafeInteger(c) || c < 0)) return null;
      return [...new Set(columns)].sort((a,b) => a-b);
    }

    function categoryPairKey(pair){
      const a = normalizeCategoryAnchor(pair?.before);
      const b = normalizeCategoryAnchor(pair?.after);
      if(!a || !b || a.some(c => b.includes(c))) return null;
      return JSON.stringify([JSON.stringify(a),JSON.stringify(b)].sort());
    }

    function normalizeCategoricalSeparators(entries){
      const seen = new Set();
      return (Array.isArray(entries) ? entries : []).flatMap(entry => {
        const key = categoryPairKey(entry);
        if(!key || seen.has(key)) return [];
        seen.add(key);
        return [{
          before: normalizeCategoryAnchor(entry.before), after: normalizeCategoryAnchor(entry.after),
          lineColor: sanitizeAxisExtraLineColor(entry.lineColor),
          lineWidth: sanitizeAxisExtraLineWidth(entry.lineWidth) || 1,
          linePattern: sanitizeAxisExtraLinePattern(entry.linePattern || 'dashed'),
          lineTransparency: sanitizeAxisExtraLineTransparency(entry.lineTransparency)
        }];
      });
    }

    function remapCategoricalSeparators(entries, mapColumn){
      return normalizeCategoricalSeparators(normalizeCategoricalSeparators(entries).flatMap(entry => {
        const before = entry.before.map(mapColumn), after = entry.after.map(mapColumn);
        return [...before,...after].every(c => Number.isSafeInteger(c) && c >= 0)
          ? [{...entry,before,after}] : [];
      }));
    }

    function categoricalSeparatorGaps(categories){
      const gaps = [];
      for(let index=0; index+1<categories.length; index++){
        const pair = {before:categories[index]?.columns,after:categories[index+1]?.columns};
        const key = categoryPairKey(pair);
        if(key) gaps.push({...pair,key,index,
          label:`${categories[index].label} / ${categories[index+1].label}`});
      }
      const counts = new Map();
      for(const gap of gaps) counts.set(gap.label,(counts.get(gap.label) || 0)+1);
      return gaps.map(gap => counts.get(gap.label) > 1
        ? {...gap,label:`${gap.label} (positions ${gap.index+1}–${gap.index+2})`} : gap);
    }

    axisExtras.categoricalSeparators = Object.freeze({
      normalize: normalizeCategoricalSeparators,
      // Explicit defaults for new lines; never reinterpret historical separator styles.
      create: gap => ({before:gap.before.slice(),after:gap.after.slice(),lineColor:'#000000',
        lineWidth:1.9168,linePattern:'dashed',lineTransparency:0}),
      key: categoryPairKey,
      remap: remapCategoricalSeparators,
      gaps: categoricalSeparatorGaps
    });

    axisExtras.normalizeEquationLines = normalizeEquationLines;
    axisExtras.clipEquationLine = clipEquationLine;
    axisExtras.renderEquationLines = renderEquationLines;
    axisExtras.DEFAULTS = AXIS_EXTRA_DEFAULTS;
    axisExtras.sanitizeEntry = sanitizeAxisExtraEntry;
    axisExtras.sanitizeEntries = sanitizeAxisExtraEntries;
    axisExtras.sanitizeLineColor = sanitizeAxisExtraLineColor;
    axisExtras.sanitizeLineWidth = sanitizeAxisExtraLineWidth;
    axisExtras.sanitizeLinePattern = sanitizeAxisExtraLinePattern;
    axisExtras.sanitizeLineTransparency = sanitizeAxisExtraLineTransparency;
    axisExtras.toScaleValue = toScaleValue;
    axisExtras.getLabel = getAxisExtraLabel;
    axisExtras.getLineStyle = getAxisExtraLineStyle;
    axisExtras.renderLinearExtras = renderLinearAxisExtras;
    axisExtras.renderShading = renderAxisShading;
    axisExtras.createReferenceBackgroundLayers = createReferenceBackgroundLayers;
    axisExtras.getEntries = getAxisEntries;
    axisExtras.setEntries = setAxisEntries;
    axisExtras.updateEntry = updateAxisEntry;
    axisExtras.addEntry = addAxisEntry;
    axisExtras.removeEntry = removeAxisEntry;
  }

  function isMinorTicksSupported(config){
    if(!config){ return false; }
    if(typeof config.getMinorTicksEnabled !== 'function' || typeof config.onMinorTicksChange !== 'function'){
      return false;
    }
    if(typeof config.isMinorTicksSupported === 'function'){
      return config.isMinorTicksSupported(config.axis) !== false;
    }
    return true;
  }

  const AXIS_NOTATION_DEFAULT = Shared.chartStyle?.AXIS_NOTATION_DEFAULT || 'auto';
  const AXIS_NOTATION_VALUES = new Set(['auto','decimal','scientific','logarithm','power10']);
  const AXIS_NOTATION_OPTIONS = [
    { value: 'auto', label: 'Automatic' },
    { value: 'decimal', label: 'Decimal' },
    { value: 'scientific', label: 'Scientific' },
    { value: 'logarithm', label: 'Logarithms' },
    { value: 'power10', label: 'Powers of 10 (10ˣ)' }
  ];
  const AXIS_NOTATION_LABELS = AXIS_NOTATION_OPTIONS.reduce((map, opt) => {
    map[opt.value] = opt.label;
    return map;
  }, {});

  function sanitizeNotationValue(value){
    if(typeof Shared.chartStyle?.normalizeAxisNotation === 'function'){
      return Shared.chartStyle.normalizeAxisNotation(value);
    }
    if(typeof value !== 'string'){ return AXIS_NOTATION_DEFAULT; }
    const normalized = value.trim().toLowerCase();
    return AXIS_NOTATION_VALUES.has(normalized) ? normalized : AXIS_NOTATION_DEFAULT;
  }

  function getNotationLabel(value){
    const sanitized = sanitizeNotationValue(value);
    return AXIS_NOTATION_LABELS[sanitized] || AXIS_NOTATION_LABELS[AXIS_NOTATION_DEFAULT];
  }

  function setNotationDisplayValue(value){
    notationActiveValue = sanitizeNotationValue(value);
    if(notationDisplayInput){
      notationDisplayInput.value = getNotationLabel(notationActiveValue);
    }
    if(!notationMenuPopup){ return; }
    const options = notationMenuPopup.querySelectorAll('.font-controls-panel__combo-option');
    options.forEach(optionEl => {
      const isActive = optionEl.dataset.value === notationActiveValue;
      optionEl.classList.toggle('font-controls-panel__combo-option--active', isActive);
      optionEl.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
  }

  function focusNotationOptionByIndex(index){
    if(!notationMenuPopup){ return false; }
    const options = notationMenuPopup.querySelectorAll('.font-controls-panel__combo-option');
    if(!options.length){ return false; }
    const clamped = Math.max(0, Math.min(options.length - 1, index));
    const option = options[clamped];
    if(option){
      option.focus();
      return true;
    }
    return false;
  }

  function focusNotationOptionByValue(value){
    if(!notationMenuPopup){ return false; }
    const normalized = sanitizeNotationValue(value);
    const option = notationMenuPopup.querySelector(`.font-controls-panel__combo-option[data-value="${normalized}"]`);
    if(option){
      option.focus();
      return true;
    }
    return false;
  }

  function closeNotationMenu(reason){
    if(!notationMenuPopup || !notationMenuVisible){ return; }
    notationMenuVisible = false;
    Shared.toolbarOverflow?.clearPopup?.(notationMenuPopup);
    notationMenuPopup.hidden = true;
    notationMenuPopup.classList.remove('font-controls-panel__combo-menu--open');
    if(notationMenuToggle){
      notationMenuToggle.setAttribute('aria-expanded', 'false');
    }
    logDebug('notation menu closed', { reason });
  }

  function openNotationMenu(reason){
    if(!notationMenuPopup || notationMenuVisible){ return; }
    notationMenuVisible = true;
    notationMenuPopup.hidden = false;
    Shared.toolbarOverflow?.positionPopup?.(notationMenuPopup, notationComboWrapper || notationMenuToggle, {
      align: 'start',
      offset: -1,
      minWidth: 100,
      matchAnchorWidth: true,
      maxHeight: 220,
      zIndex: 12050
    });
    requestAnimationFrame(() => {
      if(notationMenuPopup){
        notationMenuPopup.classList.add('font-controls-panel__combo-menu--open');
      }
    });
    if(notationMenuToggle){
      notationMenuToggle.setAttribute('aria-expanded', 'true');
    }
    const focused = focusNotationOptionByValue(notationActiveValue);
    if(!focused){ focusNotationOptionByIndex(0); }
    logDebug('notation menu opened', { reason, value: notationActiveValue });
  }

  function toggleNotationMenu(reason){
    if(notationMenuVisible){
      closeNotationMenu(reason || 'toggle');
    }else{
      openNotationMenu(reason || 'toggle');
    }
  }

  function handleNotationOptionSelect(requestedValue){
    if(applyingFromUndo){ return; }
    if(!activeConfig || !notationMenuToggle || notationMenuToggle.disabled){
      closeNotationMenu('notation-disabled');
      return;
    }
    const config = activeConfig;
    if(typeof config.onNotationChange !== 'function'){ return; }
    const previousValue = sanitizeNotationValue(config.getNotationMode ? config.getNotationMode(config.axis) : AXIS_NOTATION_DEFAULT);
    const nextRequested = sanitizeNotationValue(requestedValue);
    if(previousValue === nextRequested){
      closeNotationMenu('notation-noop');
      return;
    }
    logDebug('notation change',{ axis: config.axis, mode: nextRequested });
    config.onNotationChange(nextRequested, config.axis);
    const resolvedNext = sanitizeNotationValue(config.getNotationMode ? config.getNotationMode(config.axis) : nextRequested);
    syncPanelInputsFromConfig(config);
    recordAxisStateChange(
      config,
      'notation',
      previousValue,
      resolvedNext,
      value => {
        if(config.onNotationChange){
          config.onNotationChange(value, config.axis);
        }
      }
    );
    closeNotationMenu('notation-select');
  }

  function toColorInputValue(value){
    const sanitized = sanitizeColorState(value);
    if(!sanitized){ return '#000000'; }
    const normalized = sanitized.toLowerCase();
    if(/^#([0-9a-f]{6})$/.test(normalized)){
      return normalized;
    }
    if(/^#([0-9a-f]{3})$/.test(normalized)){
      const hex = normalized.slice(1);
      return `#${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`;
    }
    return '#000000';
  }

  function formatThicknessChipValue(value){
    const numeric = Number(value);
    if(!Number.isFinite(numeric)){
      return '0px';
    }
    const toolbarApi = Shared.getWorkspaceToolbarApi?.() || Shared.workspaceToolbar || null;
    const step = thicknessInput?.step || 0.25;
    const formatted = toolbarApi?.formatPxDisplayValue?.(numeric, step)
      || toolbarApi?.formatNumericValue?.(numeric, step, { maxPrecision: 2 })
      || String(Math.round(numeric * 100) / 100);
    return `${formatted}px`;
  }

  function syncStyleChipUi(){
    if(!styleChipEl || !styleChipPreviewEl || !styleChipValueEl || !thicknessInput || !colorInput){
      return;
    }
    const thicknessValue = sanitizeThicknessValue(thicknessInput.value);
    styleChipPreviewEl.style.background = toColorInputValue(colorInput.value);
    styleChipValueEl.textContent = formatThicknessChipValue(thicknessValue == null ? 0 : thicknessValue);
  }

  function getUndoScope(config){
    if(!config){ return null; }
    if(typeof config.undoScope === 'string' && config.undoScope){
      return config.undoScope;
    }
    if(typeof config.scopeId === 'string' && config.scopeId){
      return `${config.scopeId}GraphPanel`;
    }
    return null;
  }

  function commitBrokenAxis(config,section,next){
    return commitOwnerAxisValue(config,section,next,{
      normalize:Shared.chartStyle.normalizeBrokenAxis,
      read:config.getBrokenAxisState,
      change:config.onBrokenAxisStateChange,
      applySnapshot:config.applyBrokenAxisSnapshot,
      label:'broken-axis'
    });
  }

  function renderBrokenAxisSegments(config){
    if(!brokenAxisSegmentsContainer || !config){ return; }
    const doc = brokenAxisSegmentsContainer.ownerDocument || global.document;
    if(!doc){ return; }

    const ownerKey=String(config.tabId??'')+':'+config.axis;
    const sameOwner=brokenAxisSegmentsContainer.dataset.segmentOwner===ownerKey;
    brokenAxisSegmentsContainer.dataset.segmentOwner=ownerKey;
    const focused=doc.activeElement;
    const focusedField=sameOwner&&brokenAxisSegmentsContainer.contains(focused)
      ? {index:focused.dataset.segmentIndex,field:focused.dataset.segmentField} : null;
    // Disclosure state and focus are local to the same owner and axis.
    const openSegments=sameOwner?Array.from(brokenAxisSegmentsContainer.querySelectorAll('.axis-controls-panel__segment-options'))
      .map(details=>details.open):[];
    brokenAxisSegmentsContainer.innerHTML = '';

    const snapshot=Shared.chartStyle.normalizeBrokenAxis(config.getBrokenAxisState?.());
    const rawSegmentList=snapshot.segments;
    const bounds = resolveAxisBounds(config);
    // The editor is a projection. Never persist an adjustment just because
    // a toolbar is opened, a graph is redrawn or a tab becomes active.
    const normalizedSegments=rawSegmentList.map((segment,index)=>({
      ...segment,
      start:bounds&&index===0?bounds.min:segment.start,
      end:bounds&&index===rawSegmentList.length-1?bounds.max:segment.end
    }));

    if(!normalizedSegments.length){
      const emptyState = doc.createElement('div');
      emptyState.className = 'axis-controls-panel__segments-empty';
      emptyState.textContent = 'No breaks yet — add an interval to hide a range of values.';
      brokenAxisSegmentsContainer.appendChild(emptyState);
      return;
    }

    normalizedSegments.forEach((segment, index) => {
      const lockStartToAxisMin = !!bounds && index === 0;
      const lockEndToAxisMax = !!bounds && index === (normalizedSegments.length - 1);
      const segmentRow = doc.createElement('div');
      segmentRow.className = 'axis-controls-panel__segment-row';

      const title = doc.createElement('span');
      title.className = 'axis-controls-panel__segment-title';
      title.textContent = `Segment ${index + 1}`;
      segmentRow.appendChild(title);

      const inputsGroup = doc.createElement('div');
      inputsGroup.className = 'axis-controls-panel__segment-inputs';

      const startInput = doc.createElement('input');
      startInput.type = 'number';
      startInput.step = '0.1';
      startInput.placeholder = 'Start';
      startInput.title = 'Break start value';
      startInput.className = 'axis-controls-panel__input axis-controls-panel__input--xs axis-controls-panel__segment-input';
      startInput.value = segment.start != null ? segment.start : '';
      startInput.setAttribute('data-undo-ignore', '1');
      startInput.setAttribute('data-segment-index', index);
      startInput.setAttribute('data-segment-field', 'start');
      if(lockStartToAxisMin && bounds){
        startInput.value = String(bounds.min);
        startInput.readOnly = true;
        startInput.setAttribute('aria-readonly', 'true');
        startInput.title = 'Locked to the axis minimum';
      }

      const separator = doc.createElement('span');
      separator.className = 'axis-controls-panel__segment-separator';
      separator.textContent = '→';
      separator.setAttribute('aria-hidden', 'true');

      const endInput = doc.createElement('input');
      endInput.type = 'number';
      endInput.step = '0.1';
      endInput.placeholder = 'End';
      endInput.title = 'Break end value';
      endInput.className = 'axis-controls-panel__input axis-controls-panel__input--xs axis-controls-panel__segment-input';
      endInput.value = segment.end != null ? segment.end : '';
      endInput.setAttribute('data-undo-ignore', '1');
      endInput.setAttribute('data-segment-index', index);
      endInput.setAttribute('data-segment-field', 'end');
      if(lockEndToAxisMax && bounds){
        endInput.value = String(bounds.max);
        endInput.readOnly = true;
        endInput.setAttribute('aria-readonly', 'true');
        endInput.title = 'Locked to the axis maximum';
      }

      inputsGroup.appendChild(startInput);
      inputsGroup.appendChild(separator);
      inputsGroup.appendChild(endInput);
      segmentRow.appendChild(inputsGroup);

      const removeButton = doc.createElement('button');
      removeButton.type = 'button';
      removeButton.className = 'axis-controls-panel__button axis-controls-panel__button--remove-segment';
      removeButton.textContent = '×';
      removeButton.title = 'Remove break';
      removeButton.setAttribute('data-undo-ignore', '1');
      removeButton.setAttribute('data-segment-index', index);
      segmentRow.appendChild(removeButton);

      const advanced=doc.createElement('details');
      advanced.className='axis-controls-panel__segment-options';
      advanced.open=openSegments[index]??['lengthWeight','tickInterval','tickStart','gapAfterPx','showRegularTicks'].some(key=>segment[key]!=null);
      const disclosure=doc.createElement('summary');
      disclosure.textContent='Segment options';
      advanced.appendChild(disclosure);
      const fields=doc.createElement('div');
      fields.className='axis-controls-panel__segment-options-fields';
      const optionalInputs=new Map();
      const definitions=[
        ['lengthWeight','Length weight','Auto','Relative displayed length; Auto uses the numerical span.',true],
        ['tickInterval','Tick interval','Auto','Major tick spacing in axis units; Auto uses the axis interval.',true],
        ['tickStart','Tick origin','Auto','Origin of the major tick lattice in axis units.',false],
        ...(index<normalizedSegments.length-1?[['gapAfterPx','Gap after (px)','20','Physical gap after this segment in figure pixels.',false]]:[])
      ];
      for(const [key,labelText,placeholder,description,positive] of definitions){
        const label=doc.createElement('label');
        label.textContent=labelText;
        const input=doc.createElement('input');
        input.type='number';
        input.step='any';
        input.className='axis-controls-panel__input axis-controls-panel__segment-input';
        input.placeholder=placeholder;
        input.title=description;
        input.value=segment[key]??'';
        input.dataset.undoIgnore='1';
        input.dataset.segmentIndex=String(index);
        input.dataset.segmentField=key;
        if(positive||key==='gapAfterPx') input.min=positive?'0.000000000001':'0';
        label.appendChild(input);
        fields.appendChild(label);
        optionalInputs.set(key,input);
      }
      const tickLabel=doc.createElement('label');
      tickLabel.className='axis-controls-panel__checkbox-label';
      const regularTicks=doc.createElement('input');
      regularTicks.type='checkbox';
      regularTicks.className='axis-controls-panel__checkbox';
      regularTicks.checked=segment.showRegularTicks!==false;
      regularTicks.dataset.undoIgnore='1';
      regularTicks.dataset.segmentIndex=String(index);
      regularTicks.dataset.segmentField='showRegularTicks';
      tickLabel.title='When disabled, use Additional ticks/lines for custom labels.';
      tickLabel.append(regularTicks,doc.createTextNode('Regular ticks'));
      advanced.appendChild(fields);
      advanced.appendChild(tickLabel);
      segmentRow.appendChild(advanced);
      brokenAxisSegmentsContainer.appendChild(segmentRow);

      const updateSegment = () => {
        if(applyingFromUndo || !segmentRow.isConnected || activeConfig!==config){ return; }
        if(JSON.stringify(Shared.chartStyle.normalizeBrokenAxis(config.getBrokenAxisState()))!==JSON.stringify(snapshot)) return;
        let start = Number(startInput.value);
        let end = Number(endInput.value);
        if(lockStartToAxisMin && bounds){
          start = bounds.min;
          startInput.value = String(start);
        }
        if(lockEndToAxisMax && bounds){
          end = bounds.max;
          endInput.value = String(end);
        }
        if(Number.isFinite(start) && Number.isFinite(end) && start < end){
          const next={...rawSegmentList[index],start:lockStartToAxisMin?rawSegmentList[index].start:start,
            end:lockEndToAxisMax?rawSegmentList[index].end:end};
          for(const [key,input] of optionalInputs){
            if(input.value===''){delete next[key];continue;}
            if(!input.checkValidity()||!Number.isFinite(input.valueAsNumber)) return;
            next[key]=input.valueAsNumber;
          }
          if(regularTicks.checked) delete next.showRegularTicks;
          else next.showRegularTicks=false;
          const segments=rawSegmentList.map((item,i)=>i===index?next:item);
          if(commitBrokenAxis(config,segmentRow,{...snapshot,segments})){
            logDebug('broken axis segment changed',{index,start,end});
          }
        }
      };

      startInput.addEventListener('change', updateSegment);
      endInput.addEventListener('change', updateSegment);
      for(const input of optionalInputs.values()) input.addEventListener('change',updateSegment);
      regularTicks.addEventListener('change',updateSegment);

      removeButton.addEventListener('click', evt => {
        // Keep the dropdown open while removing a break.
        evt.preventDefault();
        evt.stopPropagation();
        if(applyingFromUndo || !segmentRow.isConnected || activeConfig!==config){ return; }
        if(JSON.stringify(Shared.chartStyle.normalizeBrokenAxis(config.getBrokenAxisState()))!==JSON.stringify(snapshot)) return;
        const segments=rawSegmentList.filter((_item,i)=>i!==index);
        commitBrokenAxis(config,segmentRow,{...snapshot,segments,enabled:segments.length>1});
        // Re‑assert expanded state in case a global click handler tried to close it.
        setBrokenAxisConfigExpanded(true);
      });
    });
    if(focusedField?.field!=null && focusedField?.index!=null){
      const target=Array.from(brokenAxisSegmentsContainer.querySelectorAll('[data-segment-field]'))
        .find(node=>node.dataset.segmentIndex===focusedField.index&&node.dataset.segmentField===focusedField.field);
      target?.focus({preventScroll:true});
    }
  }

  function normalizeAdditionalTickValue(entry){
    if(!entry || typeof entry !== 'object'){ return null; }
    const raw = entry.value ?? entry.at ?? entry.position ?? entry.y ?? entry.x;
    const numeric = Number(raw);
    return Number.isFinite(numeric) ? numeric : null;
  }

  function normalizeAdditionalTickLabel(entry){
    if(!entry || typeof entry !== 'object'){ return ''; }
    if(entry.label !== undefined && entry.label !== null){ return String(entry.label); }
    if(entry.text !== undefined && entry.text !== null){ return String(entry.text); }
    return '';
  }

  function normalizeAdditionalTickToggle(entry, key, fallback){
    if(!entry || typeof entry !== 'object'){ return !!fallback; }
    if(entry[key] !== undefined){ return !!entry[key]; }
    if(key === 'showTick' && entry.tick !== undefined){ return !!entry.tick; }
    if(key === 'showLine' && entry.line !== undefined){ return !!entry.line; }
    return !!fallback;
  }

  function commitOwnerAxisValue(config, section, requested, adapter){
    if(applyingFromUndo || !section.isConnected || !configsMatch(config, activeConfig)
      || resolveAxisControlsTabId(config) !== resolveAxisControlsActiveTabId()) return false;
    const previous = adapter.normalize(adapter.read());
    const next = adapter.normalize(requested);
    const equals = (a,b) => JSON.stringify(a) === JSON.stringify(b);
    if(equals(previous,next) || adapter.change(next) === false) return false;
    const actual = adapter.normalize(adapter.read());
    if(equals(previous,actual)) return false;
    const applySnapshot = adapter.applySnapshot;
    const snapshotKey = Array.isArray(previous) ? 'entries' : 'value';
    getUndoManager()?.recordStateChange({
      tabId: resolveAxisControlsTabId(config),
      scope: getUndoScope(config),
      label: ['axis', config.scopeId, config.axis, adapter.label].filter(Boolean).join(':'),
      from: {[snapshotKey]:previous},
      to: {[snapshotKey]:actual},
      equals,
      apply(snapshot){
        applyingFromUndo = true;
        try{
          if(applySnapshot(snapshot[snapshotKey]) === false) return false;
          syncPanelInputsFromConfig(config);
          return true;
        }finally{ applyingFromUndo = false; }
      }
    });
    syncPanelInputsFromConfig(config);
    return true;
  }

  function disposeAxisPreferences(){
    for(const container of [minorTickSpacingContainer,minorTickExtentContainer,minorTickStrokeContainer,tickOriginPolicyContainer,tickLengthReferenceContainer]){
      if(!container) continue;
      container.replaceChildren();
      axisPreferenceConfigs.delete(container);
    }
  }

  // Disposable views of the captured owner's preferences. Never reuse
  // a change handler for another tab or axis.
  function renderAxisPreference(config,container,spec){
    if(!container) return;
    const {normalize,read,change,label,title,options:resolveOptions}=spec;
    const supported=(spec.isSupported?.(config)??isMinorTicksSupported(config))&&typeof normalize==='function'
      &&typeof config[read]==='function'&&typeof config[change]==='function';
    container.hidden=!supported;
    if(!supported){
      container.replaceChildren();
      axisPreferenceConfigs.delete(container);
      return;
    }
    const value=normalize(config[read](config.axis));
    const enabled=spec.isEnabled?.(config)??!!config.getMinorTicksEnabled(config.axis);
    let select=container.firstElementChild;
    const previousConfig=axisPreferenceConfigs.get(container);
    if(previousConfig!==config||!select){
      const restoreFocus=container.contains(global.document.activeElement)
        &&configsMatch(previousConfig,config);
      select=global.document.createElement('select');
      select.className='axis-controls-panel__input';
      select.setAttribute('aria-label',label);
      select.dataset.undoIgnore='1';
      select.dataset.sessionIgnoreDirty='1';
      select.title=title;
      select.addEventListener('change',()=>{
        if(applyingFromUndo||config!==activeConfig||!select.isConnected||select.disabled
          ||resolveAxisControlsTabId(config)!==resolveAxisControlsActiveTabId()) return;
        config[change](normalize(select.value),config.axis);
        syncPanelInputsFromConfig(config);
      });
      container.replaceChildren(select);
      axisPreferenceConfigs.set(container,config);
      if(restoreFocus) select.focus({preventScroll:true});
    }
    // Only an older owner (or undo to that owner state) exposes Original.
    // It is not a second automatic setting offered to new graphs.
    const options=resolveOptions(value);
    if(select.options.length!==options.length||options.some(([key],i)=>select.options[i]?.value!==key)){
      select.replaceChildren(...options.map(([key,label])=>{
        const option=global.document.createElement('option');
        option.value=key;
        option.textContent=label;
        return option;
      }));
    }
    select.value=value??'';
    select.disabled=!enabled;
    select.setAttribute('aria-disabled',String(!enabled));
  }

  function renderMinorTickPreferences(config){
    renderAxisPreference(config,minorTickSpacingContainer,{
      normalize:Shared.chartStyle?.normalizeMinorTickSpacing,
      read:'getMinorTickSpacing',change:'onMinorTickSpacingChange',label:'Minor tick spacing',
      title:'Automatic follows axis scale and notation. Logarithmic on a linear axis assumes log10-transformed values. Original preserves the previous graph behavior.',
      options:value=>[...(value===null?[['','Original']]:[]),['auto','Automatic'],['equal','Equal'],['logarithmic','Logarithmic']]
    });
    if(minorTickSpacingFieldEl) minorTickSpacingFieldEl.hidden=minorTickSpacingContainer.hidden;
    renderAxisPreference(config,minorTickExtentContainer,{
      normalize:Shared.chartStyle?.normalizeMinorTickExtent,
      read:'getMinorTickExtent',change:'onMinorTickExtentChange',label:'Minor tick extent',
      title:'Include partial intervals at the edges of a regular major-tick lattice, or restrict minor ticks to intervals between visible major ticks.',
      options:()=>[['','Between ticks'],['full','Include edges']]
    });
    if(minorTickExtentFieldEl) minorTickExtentFieldEl.hidden=minorTickExtentContainer.hidden;
    const appearanceSupported = isMinorTicksSupported(config)
      && typeof config.getMinorTickLengthPercent === 'function'
      && typeof config.onMinorTickLengthPercentChange === 'function'
      && typeof config.getMinorTickStroke === 'function'
      && typeof config.onMinorTickStrokeChange === 'function';
    if(minorTickAppearanceField && minorTickLengthPercentInput){
      minorTickAppearanceField.hidden = !appearanceSupported;
      if(minorTickLengthFieldEl) minorTickLengthFieldEl.hidden=!appearanceSupported;
      const value = appearanceSupported ? config.getMinorTickLengthPercent(config.axis) : null;
      minorTickLengthPercentInput.value = value === null ? '' : String(value);
      minorTickLengthPercentInput.disabled = !appearanceSupported || !config.getMinorTicksEnabled(config.axis);
    }
    renderAxisPreference(config,minorTickStrokeContainer,{
      normalize:Shared.chartStyle?.normalizeMinorTickStroke,
      read:'getMinorTickStroke',change:'onMinorTickStrokeChange',label:'Minor tick stroke',
      title:'Match the axis thickness and opacity, or use the original lighter marks.',
      isSupported:()=>appearanceSupported,
      options:()=>[['','Light'],['axis','Match axis']]
    });
    if(minorTickStrokeFieldEl) minorTickStrokeFieldEl.hidden=minorTickStrokeContainer.hidden;
  }

  function renderCategoricalSeparatorRows(doc, container, config){
    const model = axisExtras.categoricalSeparators;
    const entries = model.normalize(config.getCategoricalSeparators());
    const gaps = model.gaps(config.getCategoricalCategories() || []);
    const section = doc.createElement('div');
    section.className = 'axis-controls-panel__categorical-separators';
    const caption = doc.createElement('div');
    caption.className = 'axis-controls-panel__extra-head-cell';
    caption.textContent = 'Between datasets';
    section.appendChild(caption);
    const commit = next => {
      if(JSON.stringify(model.normalize(config.getCategoricalSeparators())) !== JSON.stringify(entries)
        || JSON.stringify(model.gaps(config.getCategoricalCategories() || [])) !== JSON.stringify(gaps)){
        syncPanelInputsFromConfig(config);
        return false;
      }
      return commitOwnerAxisValue(config,section,next,{
        normalize:model.normalize,read:config.getCategoricalSeparators,
        change:config.onCategoricalSeparatorsChange,applySnapshot:config.applyCategoricalSeparatorsSnapshot,
        label:'categorical-separators'
      });
    };
    const used = new Set(entries.map(model.key));
    entries.forEach((entry,index) => {
      const row = doc.createElement('div');
      row.className = 'axis-controls-panel__separator-row';
      const current = model.key(entry);
      const select = doc.createElement('select');
      select.className = 'axis-controls-panel__input';
      select.setAttribute('aria-label',`Separator ${index+1}: between datasets`);
      select.setAttribute('data-undo-ignore','1');
      if(!gaps.some(gap => gap.key === current)){
        const unavailable = new Option('Datasets not adjacent or visible',current);
        unavailable.disabled = true;
        select.appendChild(unavailable);
      }
      for(const gap of gaps){
        if(gap.key === current || !used.has(gap.key)){
          select.appendChild(new Option(gap.label,gap.key));
        }
      }
      select.value = current;
      select.addEventListener('change',event => {
        event.stopPropagation();
        const gap = gaps.find(item => item.key === select.value);
        if(gap) commit(entries.map((item,i) => i === index ? {...item,before:gap.before,after:gap.after} : item));
      });
      const preview = doc.createElementNS('http://www.w3.org/2000/svg','svg');
      preview.setAttribute('viewBox','0 0 42 18');
      preview.setAttribute('aria-hidden','true');
      const style = axisExtras.getLineStyle(entry,{defaultStroke:config.getColor?.() || 'currentColor'});
      const line = doc.createElementNS(preview.namespaceURI,'line');
      for(const [key,value] of Object.entries({x1:2,y1:9,x2:40,y2:9,stroke:style.stroke,
        'stroke-width':style.strokeWidth,opacity:style.opacity,'stroke-linecap':style.strokeLinecap,
        ...(style.strokeDasharray ? {'stroke-dasharray':style.strokeDasharray} : {})})) line.setAttribute(key,String(value));
      preview.appendChild(line);
      const remove = doc.createElement('button');
      remove.type = 'button';
      remove.className = 'axis-controls-panel__button axis-controls-panel__button--remove-extra';
      remove.textContent = '×';
      remove.setAttribute('aria-label',`Remove separator ${index+1}`);
      remove.setAttribute('data-undo-ignore','1');
      remove.addEventListener('click',event => {
        event.preventDefault(); event.stopPropagation();
        commit(entries.filter((_,i) => i !== index));
      });
      row.append(select,preview,remove);
      section.appendChild(row);
    });
    const add = doc.createElement('button');
    add.type = 'button';
    add.className = 'axis-controls-panel__button axis-controls-panel__button--add-extra';
    add.textContent = '+ Add line';
    add.setAttribute('data-undo-ignore','1');
    const nextGap = gaps.find(gap => !used.has(gap.key));
    add.disabled = !nextGap;
    add.addEventListener('click',event => {
      event.preventDefault(); event.stopPropagation();
      if(nextGap) commit([...entries,model.create(nextGap)]);
    });
    section.appendChild(add);
    if(!gaps.length){
      const note = doc.createElement('small');
      note.textContent = 'At least two adjacent visible datasets are required.';
      section.appendChild(note);
    }
    container.appendChild(section);
  }

  function renderEquationLineEditor(doc, container, config, initialEntries, supported){
    const section = doc.createElement('div');
    section.className = 'axis-controls-panel__equations';
    const title = doc.createElement('strong');
    title.textContent = 'Reference lines';
    section.appendChild(title);
    let entries = initialEntries;
    const projectFields = [];
    const commit = next => commitOwnerAxisValue(config,section,next,{
      normalize:axisExtras.normalizeEquationLines,read:config.getEquationLines,
      change:config.onEquationLinesChange,applySnapshot:config.applyEquationLinesSnapshot,label:'equation-lines'
    });
    if(!supported){
      const note = doc.createElement('small');
      note.textContent = 'Shown on continuous linear numeric axes only.';
      section.appendChild(note);
    }
    entries.forEach((_,index) => {
      const row = doc.createElement('div');
      row.className = 'axis-controls-panel__equation-row';
      const replace = patch => commit(entries.map((item,i) => i === index ? {...item,...patch} : item));
      const field = (label, type, key, attrs = {}) => {
        const wrapper = doc.createElement('label');
        wrapper.textContent = label;
        const control = doc.createElement(type === 'select' ? 'select' : 'input');
        control.className = 'axis-controls-panel__input';
        control.setAttribute('aria-label', label);
        if(type === 'select'){
          ['solid','dashed','dotted'].forEach(pattern => control.appendChild(new Option(pattern,pattern)));
        }else control.type = type;
        for(const [key,val] of Object.entries(attrs)) control.setAttribute(key,val);
        const project = () => {
          const value = String(entries[index][key] ?? (type === 'color' ? '#000000' : ''));
          if(control.value !== value) control.value = value;
        };
        projectFields.push(project);
        project();
        control.setAttribute('data-undo-ignore','1');
        control.addEventListener('change', () => {
          if(type === 'number' && (control.value === '' || !control.validity.valid)){
            project(); return;
          }
          replace({[key]:type === 'number' ? Number(control.value) : control.value});
        });
        wrapper.appendChild(control);
        row.appendChild(wrapper);
      };
      field('Slope','number','slope',{step:'any'});
      field('Intercept','number','intercept',{step:'any'});
      field('Color','color','lineColor');
      field('Width','number','lineWidth',{min:'0',step:'any'});
      field('Pattern','select','linePattern');
      field('Transparency %','number','lineTransparency',{min:'0',max:'100',step:'1'});
      const remove = doc.createElement('button');
      remove.type = 'button'; remove.textContent = '×';
      remove.className = 'axis-controls-panel__button';
      remove.setAttribute('aria-label','Remove reference line');
      remove.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        commit(entries.filter((_,i) => i !== index));
      });
      row.appendChild(remove);
      section.appendChild(row);
    });
    const add = doc.createElement('button');
    add.type = 'button';
    add.className = 'axis-controls-panel__button axis-controls-panel__button--add-equation';
    add.disabled = !supported;
    add.textContent = '+ Add Y = X';
    add.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      commit([...entries,{slope:1,intercept:0,lineColor:'#000000',
        lineWidth:1,linePattern:'dashed',lineTransparency:0}]);
    });
    section.appendChild(add);
    container.appendChild(section);
    return nextEntries => {
      entries = nextEntries;
      projectFields.forEach(project => project());
    };
  }

  function closeAdditionalTickPicker(reason){
    if(Shared.isColorPickerOpenFor?.(additionalTicksContainer)){
      Shared.closeColorPickerForTab?.(
        resolveAxisControlsTabId(additionalTicksProjection?.config || activeConfig), reason
      );
    }
  }

  function clearAdditionalTickRows(){
    closeAdditionalTickPicker('axis-reference-editor-rebuilt');
    additionalTicksProjection = null;
    additionalTicksContainer?.replaceChildren();
  }

  function renderAdditionalTickRows(config){
    if(!additionalTicksContainer || !config){ return; }
    const doc = additionalTicksContainer.ownerDocument || global.document;
    if(!doc){ return; }
    if(config.isCategoricalSeparatorsSupported?.() === true){
      clearAdditionalTickRows();
      renderCategoricalSeparatorRows(doc,additionalTicksContainer,config);
      return;
    }
    const rawEntries = config.getAdditionalTicks ? config.getAdditionalTicks(config.axis) : [];
    const entries = Array.isArray(rawEntries) ? rawEntries : [];
    const equations = typeof config.getEquationLines === 'function'
      ? axisExtras.normalizeEquationLines(config.getEquationLines()) : null;
    const equationsSupported = config.areEquationLinesSupported?.() !== false;
    // Mark order and coordinates define the row binding. Paint and other
    // nonstructural edits project into existing controls, preserving the
    // anchor of a multi-selection color picker across redraws.
    const structure = JSON.stringify([
      entries.map(normalizeAdditionalTickValue),
      equations?.map(({slope,intercept}) => [slope,intercept]),
      equationsSupported
    ]);
    if(additionalTicksProjection?.config === config && additionalTicksProjection.structure === structure){
      additionalTicksProjection.project(entries,equations);
      return;
    }

    clearAdditionalTickRows();
    const projectRows = [];
    const projectEquations = equations
      ? renderEquationLineEditor(doc,additionalTicksContainer,config,equations,equationsSupported) : null;
    additionalTicksProjection = {
      config, structure,
      project(nextEntries,nextEquations){
        projectRows.forEach((project,index) => project(nextEntries[index]));
        projectEquations?.(nextEquations);
      }
    };
    if(!entries.length){
      return;
    }

    const header = doc.createElement('div');
    header.className = 'axis-controls-panel__extra-head';
    ['At', 'Tick', 'Line', 'Label', ''].forEach(text => {
      const cell = doc.createElement('span');
      cell.className = 'axis-controls-panel__extra-head-cell';
      cell.textContent = text;
      header.appendChild(cell);
    });
    additionalTicksContainer.appendChild(header);

    const extraDefaults = (config && typeof config.additionalTickDefaults === 'object' && config.additionalTickDefaults)
      ? config.additionalTickDefaults
      : (axisExtras.DEFAULTS || {});
    const defaultShowTick = extraDefaults.showTick !== undefined ? !!extraDefaults.showTick : false;
    const defaultShowLine = extraDefaults.showLine !== undefined ? !!extraDefaults.showLine : true;

    entries.forEach((entry, index) => {
      const row = doc.createElement('div');
      row.className = 'axis-controls-panel__extra-row';

      const valueInput = doc.createElement('input');
      valueInput.type = 'number';
      valueInput.step = '0.1';
      valueInput.placeholder = 'At value';
      valueInput.title = 'Axis value';
      valueInput.className = 'axis-controls-panel__input axis-controls-panel__input--xs axis-controls-panel__extra-input axis-controls-panel__extra-input--value';
      valueInput.setAttribute('data-undo-ignore', '1');
      row.appendChild(valueInput);

      const tickToggle = doc.createElement('label');
      tickToggle.className = 'axis-controls-panel__extra-toggle';
      const tickToggleInput = doc.createElement('input');
      tickToggleInput.type = 'checkbox';
      tickToggleInput.className = 'axis-controls-panel__checkbox';
      tickToggleInput.setAttribute('data-undo-ignore', '1');
      const tickToggleText = doc.createElement('span');
      tickToggleText.textContent = 'Tick';
      tickToggle.appendChild(tickToggleInput);
      tickToggle.appendChild(tickToggleText);
      row.appendChild(tickToggle);

      const lineToggle = doc.createElement('label');
      lineToggle.className = 'axis-controls-panel__extra-toggle';
      const lineToggleInput = doc.createElement('input');
      lineToggleInput.type = 'checkbox';
      lineToggleInput.className = 'axis-controls-panel__checkbox';
      lineToggleInput.setAttribute('data-undo-ignore', '1');
      const lineToggleText = doc.createElement('span');
      lineToggleText.textContent = 'Line';
      lineToggle.appendChild(lineToggleInput);
      lineToggle.appendChild(lineToggleText);
      row.appendChild(lineToggle);

      const labelInput = doc.createElement('input');
      labelInput.type = 'text';
      labelInput.placeholder = 'Label';
      labelInput.title = 'Custom tick label';
      labelInput.className = 'axis-controls-panel__input axis-controls-panel__extra-input axis-controls-panel__extra-input--label';
      labelInput.setAttribute('data-undo-ignore', '1');
      row.appendChild(labelInput);

      const removeButton = doc.createElement('button');
      removeButton.type = 'button';
      removeButton.className = 'axis-controls-panel__button axis-controls-panel__button--remove-extra';
      removeButton.textContent = 'x';
      removeButton.title = 'Remove mark';
      removeButton.setAttribute('data-undo-ignore', '1');
      row.appendChild(removeButton);

      additionalTicksContainer.appendChild(row);

      const shadeRow = doc.createElement('div');
      shadeRow.className = 'axis-controls-panel__shade-row';
      const shadeToggleLabel = doc.createElement('label');
      shadeToggleLabel.className = 'axis-controls-panel__shade-toggle';
      const shadeToggle = doc.createElement('input');
      shadeToggle.type = 'checkbox';
      shadeToggle.setAttribute('data-undo-ignore', '1');
      shadeToggleLabel.append(shadeToggle, doc.createTextNode(' Shade'));
      shadeRow.appendChild(shadeToggleLabel);
      // The persisted endpoint is an ordinary axis setting, irrespective
      // of whether the mark originated in an import or the Add mark button.
      const shadeEndLabel = doc.createElement('label');
      shadeEndLabel.className = 'axis-controls-panel__shade-field';
      shadeEndLabel.appendChild(doc.createTextNode('To'));
      const shadeEnd = doc.createElement('input');
      shadeEnd.type = 'number';
      shadeEnd.step = 'any';
      shadeEnd.placeholder = 'Next line';
      shadeEnd.title = 'End position; leave blank to follow the next reference line';
      shadeEnd.className = 'axis-controls-panel__input axis-controls-panel__shade-end';
      shadeEnd.setAttribute('aria-label', 'Shade end');
      shadeEnd.setAttribute('data-undo-ignore', '1');
      shadeEndLabel.appendChild(shadeEnd);
      shadeRow.appendChild(shadeEndLabel);
      const shadeColorLabel = doc.createElement('label');
      shadeColorLabel.className = 'axis-controls-panel__shade-field';
      shadeColorLabel.appendChild(doc.createTextNode('Fill'));
      const shadeColor = doc.createElement('input');
      shadeColor.type = 'color';
      shadeColor.className = 'axis-controls-panel__shade-color';
      shadeColor.setAttribute('data-undo-ignore', '1');
      shadeColorLabel.appendChild(shadeColor);
      shadeRow.appendChild(shadeColorLabel);
      const shadeOpacityLabel = doc.createElement('label');
      shadeOpacityLabel.className = 'axis-controls-panel__shade-field';
      shadeOpacityLabel.appendChild(doc.createTextNode('Opacity'));
      const shadeOpacity = doc.createElement('input');
      shadeOpacity.type = 'number';
      shadeOpacity.min = '0';
      shadeOpacity.max = '100';
      shadeOpacity.step = '5';
      shadeOpacity.className = 'axis-controls-panel__input axis-controls-panel__shade-number';
      shadeOpacity.setAttribute('data-undo-ignore', '1');
      shadeOpacityLabel.appendChild(shadeOpacity);
      shadeOpacityLabel.appendChild(doc.createTextNode('%'));
      shadeRow.appendChild(shadeOpacityLabel);
      const updateShadeEnabled = () => {
        shadeColor.disabled = !shadeToggle.checked;
        shadeOpacity.disabled = !shadeToggle.checked;
        shadeEnd.disabled = !shadeToggle.checked;
      };
      const projectRow = next => {
        const value = normalizeAdditionalTickValue(next);
        const shade = axisExtras.sanitizeEntry(next);
        valueInput.value = value === null ? '' : String(value);
        tickToggleInput.checked = normalizeAdditionalTickToggle(next,'showTick',defaultShowTick);
        lineToggleInput.checked = normalizeAdditionalTickToggle(next,'showLine',defaultShowLine);
        labelInput.value = normalizeAdditionalTickLabel(next);
        shadeToggle.checked = next?.shadeToNext === true;
        shadeEnd.value = next?.shadeEnd == null ? '' : String(next.shadeEnd);
        shadeColor.value = shade?.shadeColor || '#82c8b6';
        shadeOpacity.value = String(shade?.shadeOpacity ?? 25);
        updateShadeEnabled();
      };
      projectRows.push(projectRow);
      projectRow(entry);
      additionalTicksContainer.appendChild(shadeRow);

      const commitRow = (patch, options = {}) => {
        if(applyingFromUndo || !row.isConnected || !configsMatch(config,activeConfig)
          || resolveAxisControlsTabId(config) !== resolveAxisControlsActiveTabId()) return;
        if(!config || typeof config.onAdditionalTickChange !== 'function'){ return; }
        const current = config.getAdditionalTicks(config.axis)?.[index];
        if(!current){ return; }
        config.onAdditionalTickChange(config.axis,index,{...current,...patch});
        logDebug('additional tick changed',{axis:config.axis,index,patch});
        if(options.sync !== false){
          syncPanelInputsFromConfig(config);
          setAdditionalTicksConfigExpanded(true);
        }
      };

      const commitValue = options => {
        const value = Number(valueInput.value);
        if(Number.isFinite(value)) commitRow({value},options);
      };
      const commitLabel = () => commitRow({label:labelInput.value});
      valueInput.addEventListener('input', () => {
        if(getNumericWheelPhase(valueInput) === 'live'){
          commitValue({sync:false});
        }
      });
      valueInput.addEventListener('change', () => commitValue());
      tickToggleInput.addEventListener('change', () => commitRow({showTick:tickToggleInput.checked}));
      lineToggleInput.addEventListener('change', () => commitRow({showLine:lineToggleInput.checked}));
      labelInput.addEventListener('change', commitLabel);
      shadeToggle.addEventListener('change', () => commitRow({shadeToNext:shadeToggle.checked}));
      shadeColor.addEventListener('change', () => commitRow({shadeColor:shadeColor.value}));
      shadeOpacity.addEventListener('change', () => commitRow({shadeOpacity:shadeOpacity.value}));
      shadeEnd.addEventListener('change', () => commitRow({shadeEnd:shadeEnd.value === '' ? null : Number(shadeEnd.value)}));
      labelInput.addEventListener('keydown', evt => {
        if(evt.key === 'Enter'){
          evt.preventDefault();
          commitLabel();
        }
      });

      removeButton.addEventListener('click', evt => {
        evt.preventDefault();
        evt.stopPropagation();
        if(applyingFromUndo || !row.isConnected || !configsMatch(config,activeConfig)
          || resolveAxisControlsTabId(config) !== resolveAxisControlsActiveTabId()) return;
        if(!config || typeof config.onAdditionalTickRemove !== 'function'){ return; }
        config.onAdditionalTickRemove(config.axis, index);
        logDebug('additional tick removed',{ axis: config.axis, index });
        syncPanelInputsFromConfig(config);
        setAdditionalTicksConfigExpanded(true);
      });
    });
  }

  function setAdditionalTicksConfigExpanded(expanded){
    if(!expanded) closeAdditionalTickPicker('axis-reference-editor-closed');
    additionalTicksConfigExpanded = !!expanded;
    if(additionalTicksButton){
      additionalTicksButton.setAttribute('aria-expanded', additionalTicksConfigExpanded ? 'true' : 'false');
    }
    const shouldShow = additionalTicksConfigExpanded;
    if(additionalTicksDropdown){
      additionalTicksDropdown.hidden = !shouldShow;
      additionalTicksDropdown.dataset.open = shouldShow ? '1' : '0';
      if(shouldShow){
        alignDropdownToTrigger(additionalTicksButton, additionalTicksDropdown);
      }else{
        Shared.toolbarOverflow?.clearPopup?.(additionalTicksDropdown);
      }
    }
    if(additionalTicksAddButton){
      additionalTicksAddButton.hidden = !shouldShow || activeConfig?.isCategoricalSeparatorsSupported?.() === true;
    }
  }

  function setBrokenAxisConfigExpanded(expanded){
    brokenAxisConfigExpanded = !!expanded;
    if(brokenAxisConfigButton){
      brokenAxisConfigButton.setAttribute('aria-expanded', brokenAxisConfigExpanded ? 'true' : 'false');
    }
    const shouldShow = brokenAxisConfigExpanded;
    if(brokenAxisDropdown){
      brokenAxisDropdown.hidden = !shouldShow;
      brokenAxisDropdown.dataset.open = shouldShow ? '1' : '0';
      if(shouldShow){
        alignDropdownToTrigger(brokenAxisConfigButton, brokenAxisDropdown);
      }else{
        Shared.toolbarOverflow?.clearPopup?.(brokenAxisDropdown);
      }
    }
    const segmentsVisible = shouldShow && brokenAxisCheckbox && brokenAxisCheckbox.checked;
    if(brokenAxisSegmentsContainer){
      brokenAxisSegmentsContainer.hidden = !segmentsVisible;
    }
    if(brokenAxisAddButton){
      brokenAxisAddButton.hidden = !segmentsVisible;
      const enabled = brokenAxisCheckbox ? brokenAxisCheckbox.checked : false;
      brokenAxisAddButton.disabled = !enabled;
      brokenAxisAddButton.setAttribute('aria-disabled', enabled ? 'false' : 'true');
    }
  }

  function alignDropdownToTrigger(triggerEl, dropdownEl){
    if(!triggerEl || !dropdownEl){
      return;
    }
    Shared.toolbarOverflow?.positionPopup?.(dropdownEl, triggerEl, {
      align: dropdownEl.classList.contains('axis-controls-panel__dropdown--additional-ticks') ? 'end' : 'start',
      offset: 0,
      minWidth: dropdownEl.classList.contains('axis-controls-panel__dropdown--additional-ticks') ? 360 : 260,
      zIndex: 12050
    });
  }

  function focusFirstPopupControl(popup){
    const control = popup?.querySelector?.('input:not(:disabled), select:not(:disabled), textarea:not(:disabled), button:not(:disabled)');
    if(!control || control.closest('[hidden]')){
      return false;
    }
    control.focus();
    return global.document?.activeElement === control;
  }


  function updatePanelInputs(config){
    if(!panelEl || !config || !tickInput || !thicknessInput || !colorInput){ return; }
    const axisKey = String(config.axis || '').trim().toLowerCase();
    const axisName = axisKey === 'y' ? 'Y axis' : 'X axis';
    if(panelTitleEl){
      panelTitleEl.textContent = axisName;
    }
    panelEl.setAttribute('aria-label', `${axisName} controls`);
    const tickSupported = config.isTickIntervalEnabled
      ? !!config.isTickIntervalEnabled(config.axis)
      : true;
    const tickDisabledMessage = config.getTickIntervalDisabledMessage
      ? config.getTickIntervalDisabledMessage(config.axis)
      : (config.tickIntervalDisabledMessage || 'Tick interval available only for numeric axes.');
    if(tickSupported){
      const displayedTick = resolveDisplayedTickInterval(config);
      tickInput.step = '1';
      tickInput.min = String(resolveTickInputMinimum(displayedTick.value));
      tickInput.disabled = false;
      tickInput.placeholder = config.tickPlaceholder || 'Auto';
      tickInput.title = '';
      if(tickFieldEl){ tickFieldEl.dataset.disabled = '0'; }
      tickInput.value = displayedTick.value === null ? '' : String(displayedTick.value);
      tickInput.dataset.usesDefault = displayedTick.automatic ? '1' : '0';
    }else{
      tickInput.disabled = true;
      tickInput.value = '';
      tickInput.dataset.usesDefault = '0';
      tickInput.placeholder = 'Not available';
      tickInput.title = tickDisabledMessage || '';
      if(tickFieldEl){ tickFieldEl.dataset.disabled = '1'; }
      logDebug('tick interval disabled',{ axis: config.axis, scopeId: config.scopeId, reason: tickDisabledMessage });
    }

    if(tickOriginFieldEl && tickOriginInput){
      const supported = tickSupported && typeof config.getTickOrigin === 'function'
        && typeof config.onTickOriginChange === 'function'
        && config.isTickOriginSupported?.(config.axis) !== false;
      tickOriginFieldEl.hidden = !supported;
      tickOriginInput.disabled = !supported;
      const origin = supported ? sanitizeTickOrigin(config.getTickOrigin(config.axis)) : null;
      tickOriginInput.value = origin === null ? '' : String(origin);
      tickOriginInput.dataset.usesDefault = origin === null ? '1' : '0';
      const policySupported=supported&&typeof config.getTickOriginPolicy==='function'
        &&typeof config.onTickOriginPolicyChange==='function';
      tickOriginPolicyFieldEl.hidden=!policySupported;
      renderAxisPreference(config,tickOriginPolicyContainer,{
        normalize:Shared.chartStyle?.normalizeTickOriginPolicy,
        read:'getTickOriginPolicy',change:'onTickOriginPolicyChange',label:'Automatic tick alignment',
        title:'Alignment used when Tick origin is blank. Original retains the existing graph alignment.',
        isSupported:()=>policySupported,isEnabled:()=>origin===null,
        options:()=>[['','Original'],['zero','Zero'],['frame','Axis minimum']]
      });
    }

    const tickLabelAngleSupported = axisKey === 'x'
      && typeof config.getTickLabelAngle === 'function'
      && typeof config.onTickLabelAngleChange === 'function'
      && (typeof config.isTickLabelAngleSupported !== 'function' || config.isTickLabelAngleSupported(config.axis) !== false);
    if(tickLabelAngleFieldEl && tickLabelAngleInput){
      tickLabelAngleFieldEl.hidden = !tickLabelAngleSupported;
      tickLabelAngleFieldEl.dataset.disabled = tickLabelAngleSupported ? '0' : '1';
      tickLabelAngleInput.disabled = !tickLabelAngleSupported;
      if(tickLabelAngleSupported){
        const angle = sanitizeTickLabelAngleValue(config.getTickLabelAngle(config.axis));
        tickLabelAngleInput.value = angle === null ? '' : String(angle);
        tickLabelAngleInput.placeholder = 'Auto';
        tickLabelAngleInput.title = 'Leave blank for automatic collision-based rotation.';
      }else{
        tickLabelAngleInput.value = '';
        tickLabelAngleInput.title = '';
      }
    }

    const majorTickLengthSupported = (
      typeof config.getMajorTickLength === 'function' &&
      typeof config.onMajorTickLengthChange === 'function' &&
      (typeof config.isMajorTickLengthSupported !== 'function' || config.isMajorTickLengthSupported(config.axis) !== false)
    );
    if(majorTickLengthFieldEl && majorTickLengthInput){
      majorTickLengthFieldEl.hidden = !majorTickLengthSupported;
      majorTickLengthInput.disabled = !majorTickLengthSupported;
      majorTickLengthFieldEl.dataset.disabled = majorTickLengthSupported ? '0' : '1';
      if(majorTickLengthSupported && config.majorTickLengthPrepared === true){
        majorTickLengthInput.dataset.preparedNumericDraft = '1';
        majorTickLengthInput.dataset.sessionIgnoreDirty = '1';
        majorTickLengthInput.step = 'any';
        majorTickLengthInput.dataset.wheelStep = '1';
      }else{
        delete majorTickLengthInput.dataset.preparedNumericDraft;
        delete majorTickLengthInput.dataset.sessionIgnoreDirty;
        delete majorTickLengthInput.dataset.wheelStep;
        majorTickLengthInput.step = '1';
      }
      if(majorTickLengthSupported){
        const storedMajorTickLength = sanitizeMajorTickLengthValue(config.getMajorTickLength(config.axis));
        const displayedMajorTickLength = storedMajorTickLength ?? resolveDefaultMajorTickLength(config);
        majorTickLengthInput.value = String(displayedMajorTickLength);
        majorTickLengthInput.placeholder = config.majorTickLengthPlaceholder || 'Auto';
        majorTickLengthInput.dataset.usesDefault = storedMajorTickLength === null ? '1' : '0';
      }else{
        majorTickLengthInput.value = '';
        majorTickLengthInput.dataset.usesDefault = '0';
      }
    }

    const referenceSupported = majorTickLengthSupported
      && typeof config.getTickLengthReference === 'function'
      && typeof config.onTickLengthReferenceChange === 'function';
    tickLengthReferenceFieldEl.hidden = !referenceSupported;
    renderAxisPreference(config,tickLengthReferenceContainer,{
      normalize:Shared.chartStyle?.normalizeTickLengthReference,
      read:'getTickLengthReference',change:'onTickLengthReferenceChange',label:'Tick length reference',
      title:'Measure tick length from the axis center or beyond its stroke edge. Minor percentages use the same reference.',
      isSupported:()=>referenceSupported,isEnabled:()=>referenceSupported,
      options:()=>[['','Axis center'],['edge','Axis edge']]
    });

    const datasetSpacingSupported = (
      typeof config.getDatasetSpacing === 'function' &&
      typeof config.onDatasetSpacingChange === 'function' &&
      (
        typeof config.isDatasetSpacingSupported === 'function'
          ? config.isDatasetSpacingSupported(config.axis) !== false
          : true
      )
    );
    if(datasetSpacingFieldEl && datasetSpacingInput){
      if(datasetSpacingSupported){
        datasetSpacingFieldEl.hidden = false;
        datasetSpacingFieldEl.dataset.disabled = '0';
        datasetSpacingInput.disabled = false;
        const minValue = sanitizeDatasetSpacingValue(config.datasetSpacingMin);
        const maxValue = sanitizeDatasetSpacingValue(config.datasetSpacingMax);
        const stepValue = sanitizeDatasetSpacingValue(config.datasetSpacingStep);
        datasetSpacingInput.min = String(minValue == null ? 0.05 : minValue);
        if(maxValue == null){
          datasetSpacingInput.removeAttribute('max');
        }else{
          datasetSpacingInput.max = String(maxValue);
        }
        datasetSpacingInput.step = String(stepValue == null ? 0.05 : stepValue);
        datasetSpacingInput.placeholder = config.datasetSpacingPlaceholder || '1';
        const requestedLabel = typeof config.datasetSpacingLabel === 'string' && config.datasetSpacingLabel.trim()
          ? config.datasetSpacingLabel.trim()
          : 'Dataset spacing';
        if(datasetSpacingLabelEl){
          datasetSpacingLabelEl.textContent = requestedLabel;
        }
        const datasetSpacingRaw = config.getDatasetSpacing ? config.getDatasetSpacing(config.axis) : null;
        const datasetSpacing = sanitizeDatasetSpacingValue(datasetSpacingRaw);
        datasetSpacingInput.value = datasetSpacing == null ? '' : String(datasetSpacing);
      }else{
        datasetSpacingFieldEl.hidden = true;
        datasetSpacingFieldEl.dataset.disabled = '1';
        datasetSpacingInput.disabled = true;
        datasetSpacingInput.value = '';
      }
    }

    const axisLengthSupported = (
      typeof config.getAxisLength === 'function' &&
      typeof config.onAxisLengthChange === 'function' &&
      (
        typeof config.isAxisLengthSupported === 'function'
          ? config.isAxisLengthSupported(config.axis) !== false
          : true
      )
    );
    if(axisLengthFieldEl && axisLengthInput && axisLengthUnitSelect && axisLengthPreserveToggleInput){
      if(axisLengthSupported){
        const uiState = getAxisLengthUiState(config);
        const unit = sanitizeAxisLengthUnit(uiState.unit);
        const lengthBounds = readAxisLengthBounds(config);
        const minPx = sanitizeAxisLengthValue(lengthBounds && lengthBounds.min);
        const maxPx = sanitizeAxisLengthValue(lengthBounds && lengthBounds.max);
        const stepPx = sanitizeAxisLengthValue(lengthBounds && lengthBounds.step);
        const minDisplay = convertAxisLengthFromPx(minPx == null ? 1 : minPx, unit);
        const maxDisplay = convertAxisLengthFromPx(maxPx, unit);
        const stepDisplay = convertAxisLengthFromPx(stepPx, unit);
        // A wheel gesture owns its requested length until the commit. The
        // rendered axis can still describe the preceding preview frame.
        const axisLengthPx = configsMatch(axisLengthWheelInteraction?.config, config)
          ? axisLengthWheelInteraction.requestedPx : readAxisLengthPx(config);
        const displayValue = convertAxisLengthFromPx(axisLengthPx, unit);
        axisLengthFieldEl.hidden = false;
        axisLengthFieldEl.dataset.disabled = '0';
        axisLengthInput.disabled = false;
        axisLengthInput.removeAttribute('aria-disabled');
        axisLengthInput.min = formatAxisLengthDisplay(minDisplay, unit) || (unit === AXIS_LENGTH_UNIT_MM ? '0.1' : '1');
        if(maxDisplay == null){
          axisLengthInput.removeAttribute('max');
        }else{
          axisLengthInput.max = formatAxisLengthDisplay(maxDisplay, unit) || '';
        }
        axisLengthInput.step = formatAxisLengthDisplay(stepDisplay, unit) || (unit === AXIS_LENGTH_UNIT_MM ? '0.1' : '1');
        axisLengthInput.value = formatAxisLengthDisplay(displayValue, unit);
        axisLengthInput.placeholder = unit === AXIS_LENGTH_UNIT_MM ? 'mm' : 'px';
        axisLengthUnitSelect.disabled = false;
        axisLengthUnitSelect.value = unit;
        const proportionLocked = isAxisLengthProportionLocked(config);
        if(proportionLocked){
          uiState.preserveProportions = true;
        }
        axisLengthPreserveToggleInput.disabled = proportionLocked;
        axisLengthPreserveToggleInput.checked = proportionLocked || uiState.preserveProportions === true;
        axisLengthPreserveToggleInput.title = proportionLocked
          ? 'Axis proportions are fixed by this graph type.'
          : '';
      }else{
        axisLengthFieldEl.hidden = true;
        axisLengthFieldEl.dataset.disabled = '1';
        axisLengthInput.disabled = true;
        axisLengthInput.value = '';
        axisLengthUnitSelect.disabled = true;
        axisLengthUnitSelect.value = AXIS_LENGTH_UNIT_PX;
        axisLengthPreserveToggleInput.disabled = true;
        axisLengthPreserveToggleInput.checked = false;
        axisLengthPreserveToggleInput.title = '';
      }
    }

    const minorTickSupported = isMinorTicksSupported(config);
    const minorSubdivisionsSupported = minorTickSupported
      && typeof config.getMinorTickSubdivisions === 'function'
      && typeof config.onMinorTickSubdivisionsChange === 'function';
    const minorSubdivisionsValue = sanitizeMinorSubdivisionValue(
      config.getMinorTickSubdivisions ? config.getMinorTickSubdivisions(config.axis) : DEFAULT_MINOR_SUBDIVISIONS
    );
    if(minorTicksFieldEl){
      if(minorTickSupported){
        minorTicksFieldEl.hidden = false;
        if(minorTicksSubdivWrapper) minorTicksSubdivWrapper.hidden = false;
        minorTicksFieldEl.dataset.disabled = '0';
        if(minorTicksSwitch){ minorTicksSwitch.dataset.disabled = '0'; }
        if(minorTicksSubdivWrapper){ minorTicksSubdivWrapper.dataset.disabled = '0'; }
        const enabled = config.getMinorTicksEnabled ? !!config.getMinorTicksEnabled(config.axis) : false;
        if(minorTicksToggleInput){
          minorTicksToggleInput.checked = enabled;
          minorTicksToggleInput.disabled = false;
          minorTicksToggleInput.setAttribute('aria-checked', enabled ? 'true' : 'false');
        }
        if(minorTicksSwitch){
          minorTicksSwitch.dataset.checked = enabled ? '1' : '0';
        }
        if(minorTicksSubdivInput){
          minorTicksSubdivInput.value = minorSubdivisionsValue==='auto'?'':String(minorSubdivisionsValue);
          const canEditSubdiv = minorSubdivisionsSupported && enabled;
          minorTicksSubdivInput.disabled = !canEditSubdiv;
          minorTicksSubdivInput.setAttribute('aria-disabled', canEditSubdiv ? 'false' : 'true');
        }
        if(minorTicksSubdivWrapper){
          minorTicksSubdivWrapper.dataset.disabled = (minorSubdivisionsSupported && enabled) ? '0' : '1';
        }
      }else{
        minorTicksFieldEl.hidden = true;
        if(minorTicksSubdivWrapper) minorTicksSubdivWrapper.hidden = true;
        minorTicksFieldEl.dataset.disabled = '1';
        if(minorTicksSwitch){
          minorTicksSwitch.dataset.checked = '0';
          minorTicksSwitch.dataset.disabled = '1';
        }
        if(minorTicksToggleInput){
          minorTicksToggleInput.checked = false;
          minorTicksToggleInput.disabled = true;
          minorTicksToggleInput.setAttribute('aria-checked','false');
        }
        if(minorTicksSubdivInput){
          minorTicksSubdivInput.value = minorSubdivisionsValue==='auto'?'':String(minorSubdivisionsValue);
          minorTicksSubdivInput.disabled = true;
          minorTicksSubdivInput.setAttribute('aria-disabled','true');
        }
        if(minorTicksSubdivWrapper){
          minorTicksSubdivWrapper.dataset.disabled = '1';
        }
      }
    }
    renderMinorTickPreferences(config);
    const thicknessValueRaw = config.getThickness ? config.getThickness() : null;
    const thicknessValue = sanitizeThicknessValue(thicknessValueRaw);
    const thicknessConstraint = resolveThicknessEditorConstraint(config);
    thicknessInput.min = String(thicknessConstraint.minimum);
    const defaultThicknessStep = thicknessInput.dataset.graphitixDefaultStep || thicknessInput.step || '0.25';
    thicknessInput.step = thicknessConstraint.prismBound ? 'any' : defaultThicknessStep;
    thicknessInput.dataset.wheelStep = defaultThicknessStep;
    thicknessInput.title = thicknessConstraint.message;
    thicknessInput.setCustomValidity('');
    thicknessInput.removeAttribute('aria-invalid');
    thicknessInput.value = thicknessValue === null ? '' : String(thicknessValue);
    const colorValueRaw = config.getColor ? config.getColor() : null;
    colorInput.value = toColorInputValue(colorValueRaw);
    syncStyleChipUi();

    const notationSupported = notationMenuToggle && typeof config.isNotationSupported === 'function'
      ? config.isNotationSupported(config.axis) !== false
      : (notationMenuToggle && typeof config.getNotationMode === 'function' && typeof config.onNotationChange === 'function');
    if(notationFieldEl){
      if(notationSupported){
        notationFieldEl.hidden = false;
        notationFieldEl.dataset.disabled = '0';
        if(notationMenuToggle){ notationMenuToggle.disabled = false; }
        if(notationDisplayInput){ notationDisplayInput.disabled = false; }
        const notationRaw = config.getNotationMode ? config.getNotationMode(config.axis) : AXIS_NOTATION_DEFAULT;
        setNotationDisplayValue(notationRaw);
      }else{
        notationFieldEl.dataset.disabled = '1';
        notationFieldEl.hidden = true;
        if(notationMenuToggle){ notationMenuToggle.disabled = true; }
        if(notationDisplayInput){ notationDisplayInput.disabled = true; }
        setNotationDisplayValue(AXIS_NOTATION_DEFAULT);
        closeNotationMenu('notation-disabled');
      }
    }

    const categoricalSeparatorsSupported = config.isCategoricalSeparatorsSupported?.() === true;
    const additionalTicksSupported = categoricalSeparatorsSupported || (
      typeof config.getAdditionalTicks === 'function' &&
      typeof config.onAdditionalTickChange === 'function' &&
      typeof config.onAdditionalTickAdd === 'function' &&
      typeof config.onAdditionalTickRemove === 'function' &&
      (
        typeof config.isAdditionalTicksSupported === 'function'
          ? config.isAdditionalTicksSupported(config.axis) !== false
          : true
      )
    );
    if(additionalTicksFieldEl){
      if(additionalTicksSupported){
        additionalTicksFieldEl.hidden = false;
        if(additionalTicksButton){
          additionalTicksButton.textContent = categoricalSeparatorsSupported ? 'Additional lines' : 'Additional ticks/lines';
          additionalTicksButton.disabled = false;
          additionalTicksButton.setAttribute('aria-disabled', 'false');
        }
        if(additionalTicksAddButton){
          additionalTicksAddButton.disabled = categoricalSeparatorsSupported;
          additionalTicksAddButton.setAttribute('aria-disabled', categoricalSeparatorsSupported ? 'true' : 'false');
        }
        renderAdditionalTickRows(config);
        setAdditionalTicksConfigExpanded(additionalTicksConfigExpanded);
      }else{
        additionalTicksFieldEl.hidden = true;
        if(additionalTicksButton){
          additionalTicksButton.disabled = true;
          additionalTicksButton.setAttribute('aria-disabled', 'true');
        }
        if(additionalTicksAddButton){
          additionalTicksAddButton.disabled = true;
          additionalTicksAddButton.setAttribute('aria-disabled', 'true');
        }
        clearAdditionalTickRows();
        additionalTicksConfigExpanded = false;
        setAdditionalTicksConfigExpanded(false);
      }
    }

    // Update broken axis controls
    const brokenAxisSupported = (
      typeof config.isBrokenAxisSupported === 'function'
        ? config.isBrokenAxisSupported(config.axis) !== false
        : true
    ) &&
      typeof config.getBrokenAxisState === 'function' &&
      typeof config.onBrokenAxisStateChange === 'function';
    if(brokenAxisFieldEl){
      if(brokenAxisSupported){
        brokenAxisFieldEl.hidden = false;
        const enabled = config.getBrokenAxisState()?.enabled===true;

        if(brokenAxisCheckbox){
          brokenAxisCheckbox.checked = enabled;
        }
        if(brokenAxisConfigButton){
          brokenAxisConfigButton.disabled = false;
          brokenAxisConfigButton.setAttribute('aria-disabled', 'false');
        }
        if(!enabled){
          if(brokenAxisSegmentsContainer){ brokenAxisSegmentsContainer.innerHTML = ''; }
        }else{
          renderBrokenAxisSegments(config);
        }
        setBrokenAxisConfigExpanded(brokenAxisConfigExpanded);
      }else{
        brokenAxisFieldEl.hidden = true;
        if(brokenAxisSegmentsContainer){
          brokenAxisSegmentsContainer.hidden = true;
          brokenAxisSegmentsContainer.innerHTML = '';
        }
        if(brokenAxisConfigButton){
          brokenAxisConfigButton.disabled = true;
          brokenAxisConfigButton.setAttribute('aria-disabled', 'true');
        }
        brokenAxisConfigExpanded = false;
        setBrokenAxisConfigExpanded(false);
      }
    }

  }

  function syncPanelInputsFromConfig(config){
    if(!panelEl || panelEl.dataset.open !== '1'){ return; }
    if(!configsMatch(activeConfig, config)){ return; }
    const ownerTabId = resolveAxisControlsTabId(config);
    if(ownerTabId && ownerTabId !== resolveAxisControlsActiveTabId()){ return; }
    updatePanelInputs(activeConfig);
  }

  function recordAxisStateChange(config, type, previousValue, nextValue, applyFn, equals){
    const manager = getUndoManager();
    if(!manager){ return; }
    const compare = typeof equals === 'function'
      ? equals
      : ((a, b) => (a === b) || (a === null && b === null));
    const parts = ['axis'];
    if(config?.scopeId){ parts.push(config.scopeId); }
    if(config?.axis){ parts.push(config.axis); }
    parts.push(type);
    const label = parts.filter(Boolean).join(':');
    Shared.styleUndo.recordStateChange({
      manager,
      label,
      scope: getUndoScope(config),
      tabId: resolveAxisControlsTabId(config),
      from: previousValue,
      to: nextValue,
      equals: compare,
      beforeApply(){ applyingFromUndo = true; },
      afterApply(){ applyingFromUndo = false; },
      apply: value => {
        if(typeof applyFn === 'function'){
          applyFn(value);
        }
      },
      sync(){ syncPanelInputsFromConfig(config); }
    });
  }

  const SVG_NS = 'http://www.w3.org/2000/svg';

  function logDebug(message, payload){
    try{
      if(typeof Shared.isDebugEnabled === 'function' && !Shared.isDebugEnabled()){
        return;
      }
    }catch(err){
      return;
    }
    console.debug('Debug: axisControls ' + message, payload || {});
  }

  function scheduleActivePanelRefresh(reason, payload){
    if(!panelEl || panelEl.dataset.open !== '1' || !activeConfig){
      return false;
    }
    if(panelRefreshFrame){
      return true;
    }
    const runRefresh = () => {
      panelRefreshFrame = 0;
      if(!panelEl || panelEl.dataset.open !== '1' || !activeConfig){
        return;
      }
      updatePanelInputs(activeConfig);
      logDebug('panel refreshed', {
        reason: reason || 'external',
        axis: activeConfig.axis,
        scopeId: activeConfig.scopeId,
        payload: payload || null
      });
    };
    if(typeof global.requestAnimationFrame === 'function'){
      panelRefreshFrame = global.requestAnimationFrame(runRefresh);
    }else{
      panelRefreshFrame = global.setTimeout(runRefresh, 0);
    }
    return true;
  }

  function ensureDocumentListener(){
    if(hasDocListener || !global.document){ return; }
    global.document.addEventListener('click', evt => {
      if(!panelEl || panelEl.dataset.open !== '1'){ return; }
      const target = evt.target;
      if(panelEl.contains(target)){ return; }
      if(target?.dataset?.axisControl === '1'){ return; }
      if(typeof Shared.isColorPickerOpenFor === 'function' && Shared.isColorPickerOpenFor(panelEl)){ return; }
      if(target?.closest && (target.closest('.shared-color-picker') || target.closest('[data-font-controls-overlay="1"]'))){ return; }
      closePanel('outside');
    });
    hasDocListener = true;
    logDebug('document listener attached');
  }

  function updateAxisSectionActiveState(host, isActive){
    if(!host || typeof host.closest !== 'function'){ return; }
    const section = host.closest('.workspace-toolbar__section--dock');
    if(!section || !section.classList){ return; }
    section.classList.toggle('workspace-toolbar__section--axis-active', !!isActive);
  }

  function ensurePanel(){
    if(panelEl || !global.document){ return panelEl; }
    const doc = global.document;
    const toolbarApi = Shared.getWorkspaceToolbarApi();
    const panelParts = toolbarApi.createSubPanel({
      panelClass: 'workspace-toolbar__panel--axis axis-controls-panel',
      role: 'toolbar',
      ariaLabel: 'Axis controls',
      title: 'Axis',
      rowClass: 'additional-line-controls-panel__row axis-controls-panel__row'
    });
    panelEl = panelParts.panel;
    panelEl.dataset.open = '0';
    panelEl.hidden = true;
    panelTitleEl = panelParts.title;
    panelTitleEl.classList.add('axis-controls-panel__title');

    const fieldsRowEl = panelParts.row;

    const tickField = doc.createElement('label');
    tickField.className = 'axis-controls-panel__field additional-line-controls-panel__field';
    tickField.classList.add('axis-controls-panel__field--numeric', 'axis-controls-panel__field--tick-interval');
    const tickLabel = doc.createElement('span');
    tickLabel.className = 'axis-controls-panel__field-label additional-line-controls-panel__field-label';
    tickLabel.textContent = 'Tick interval';
    tickInput = doc.createElement('input');
    tickInput.type = 'number';
    tickInput.min = '0';
    tickInput.step = '0.1';
    tickInput.placeholder = 'Auto';
    tickInput.className = 'axis-controls-panel__input additional-line-controls-panel__input';
    tickInput.classList.add('axis-controls-panel__input--small');
    tickInput.setAttribute('data-undo-ignore','1');
    tickInput.dataset.preparedNumericDraft = '1';
    tickInput.dataset.sessionIgnoreDirty = '1';
    tickField.appendChild(tickLabel);
    tickField.appendChild(tickInput);
    fieldsRowEl.appendChild(tickField);
    tickFieldEl = tickField;

    tickOriginFieldEl = doc.createElement('label');
    tickOriginFieldEl.className = 'axis-controls-panel__field additional-line-controls-panel__field axis-controls-panel__field--numeric axis-controls-panel__field--tick-origin';
    tickOriginFieldEl.hidden = true;
    const originLabel = doc.createElement('span');
    originLabel.className = 'axis-controls-panel__field-label additional-line-controls-panel__field-label';
    originLabel.textContent = 'Tick origin';
    tickOriginInput = doc.createElement('input');
    tickOriginInput.type = 'number';
    tickOriginInput.step = '1';
    tickOriginInput.placeholder = 'Auto';
    tickOriginInput.title = 'Anchor of the major tick lattice in axis units. Leave blank for automatic alignment.';
    tickOriginInput.className = 'axis-controls-panel__input additional-line-controls-panel__input axis-controls-panel__input--small';
    tickOriginInput.dataset.undoIgnore = '1';
    tickOriginInput.dataset.preparedNumericDraft = '1';
    tickOriginInput.dataset.sessionIgnoreDirty = '1';
    tickOriginFieldEl.append(originLabel, tickOriginInput);
    fieldsRowEl.appendChild(tickOriginFieldEl);

    tickOriginPolicyFieldEl=doc.createElement('label');
    tickOriginPolicyFieldEl.className='axis-controls-panel__field additional-line-controls-panel__field';
    tickOriginPolicyFieldEl.classList.add('axis-controls-panel__field--tick-origin-policy');
    tickOriginPolicyFieldEl.hidden=true;
    const alignmentLabel=doc.createElement('span');
    alignmentLabel.className='axis-controls-panel__field-label additional-line-controls-panel__field-label';
    alignmentLabel.textContent='Auto alignment';
    tickOriginPolicyContainer=doc.createElement('span');
    tickOriginPolicyFieldEl.append(alignmentLabel,tickOriginPolicyContainer);
    fieldsRowEl.appendChild(tickOriginPolicyFieldEl);

    const tickLabelAngleField = doc.createElement('label');
    tickLabelAngleField.className = 'axis-controls-panel__field additional-line-controls-panel__field axis-controls-panel__field--numeric axis-controls-panel__field--tick-label-angle';
    const tickLabelAngleLabel = doc.createElement('span');
    tickLabelAngleLabel.className = 'axis-controls-panel__field-label additional-line-controls-panel__field-label';
    tickLabelAngleLabel.textContent = 'Label angle (°)';
    tickLabelAngleInput = doc.createElement('input');
    tickLabelAngleInput.type = 'number';
    tickLabelAngleInput.min = '-90';
    tickLabelAngleInput.max = '90';
    tickLabelAngleInput.step = '5';
    tickLabelAngleInput.placeholder = 'Auto';
    tickLabelAngleInput.className = 'axis-controls-panel__input additional-line-controls-panel__input axis-controls-panel__input--small';
    tickLabelAngleInput.setAttribute('aria-label', 'X-axis tick label angle in degrees');
    tickLabelAngleInput.setAttribute('data-undo-ignore','1');
    tickLabelAngleField.appendChild(tickLabelAngleLabel);
    tickLabelAngleField.appendChild(tickLabelAngleInput);
    fieldsRowEl.appendChild(tickLabelAngleField);
    tickLabelAngleFieldEl = tickLabelAngleField;

    const majorTickLengthField = doc.createElement('label');
    majorTickLengthField.className = 'axis-controls-panel__field additional-line-controls-panel__field axis-controls-panel__field--numeric axis-controls-panel__field--major-tick-length';
    const majorTickLengthLabel = doc.createElement('span');
    majorTickLengthLabel.className = 'axis-controls-panel__field-label additional-line-controls-panel__field-label';
    majorTickLengthLabel.textContent = 'Tick length';
    majorTickLengthInput = doc.createElement('input');
    majorTickLengthInput.type = 'number';
    majorTickLengthInput.min = '0';
    majorTickLengthInput.max = '100';
    majorTickLengthInput.step = '1';
    majorTickLengthInput.placeholder = 'Auto';
    majorTickLengthInput.className = 'axis-controls-panel__input additional-line-controls-panel__input axis-controls-panel__input--small';
    majorTickLengthInput.setAttribute('aria-label', 'Tick length in pixels');
    majorTickLengthInput.setAttribute('data-undo-ignore', '1');
    majorTickLengthField.appendChild(majorTickLengthLabel);
    majorTickLengthField.appendChild(majorTickLengthInput);
    fieldsRowEl.appendChild(majorTickLengthField);
    majorTickLengthFieldEl = majorTickLengthField;
    tickLengthReferenceFieldEl = doc.createElement('label');
    tickLengthReferenceFieldEl.className = 'axis-controls-panel__field additional-line-controls-panel__field';
    tickLengthReferenceFieldEl.classList.add('axis-controls-panel__field--tick-length-reference');
    tickLengthReferenceFieldEl.hidden = true;
    const referenceLabel = doc.createElement('span');
    referenceLabel.className = 'axis-controls-panel__field-label additional-line-controls-panel__field-label';
    referenceLabel.textContent = 'Reference';
    tickLengthReferenceContainer = doc.createElement('span');
    tickLengthReferenceFieldEl.append(referenceLabel, tickLengthReferenceContainer);
    fieldsRowEl.appendChild(tickLengthReferenceFieldEl);

    const axisLengthField = doc.createElement('div');
    axisLengthField.className = 'axis-controls-panel__field additional-line-controls-panel__field axis-controls-panel__field--length';
    axisLengthField.hidden = true;
    const axisLengthLabel = doc.createElement('span');
    axisLengthLabel.className = 'axis-controls-panel__field-label additional-line-controls-panel__field-label';
    axisLengthLabel.textContent = 'Axis length';
    axisLengthField.appendChild(axisLengthLabel);

    const axisLengthRow = doc.createElement('div');
    axisLengthRow.className = 'axis-controls-panel__length-row';
    axisLengthInput = doc.createElement('input');
    axisLengthInput.type = 'number';
    axisLengthInput.min = '1';
    axisLengthInput.step = '1';
    axisLengthInput.placeholder = 'px';
    axisLengthInput.className = 'axis-controls-panel__input additional-line-controls-panel__input axis-controls-panel__input--length';
    axisLengthInput.setAttribute('data-undo-ignore', '1');
    axisLengthRow.appendChild(axisLengthInput);
    axisLengthUnitSelect = doc.createElement('select');
    axisLengthUnitSelect.className = 'axis-controls-panel__input axis-controls-panel__input--unit';
    axisLengthUnitSelect.setAttribute('data-undo-ignore', '1');
    const axisLengthPxOption = doc.createElement('option');
    axisLengthPxOption.value = AXIS_LENGTH_UNIT_PX;
    axisLengthPxOption.textContent = 'px';
    axisLengthUnitSelect.appendChild(axisLengthPxOption);
    const axisLengthMmOption = doc.createElement('option');
    axisLengthMmOption.value = AXIS_LENGTH_UNIT_MM;
    axisLengthMmOption.textContent = 'mm';
    axisLengthUnitSelect.appendChild(axisLengthMmOption);
    axisLengthRow.appendChild(axisLengthUnitSelect);
    const axisLengthPreserveLabel = doc.createElement('label');
    axisLengthPreserveLabel.className = 'axis-controls-panel__checkbox-label axis-controls-panel__length-preserve';
    axisLengthPreserveToggleInput = doc.createElement('input');
    axisLengthPreserveToggleInput.type = 'checkbox';
    axisLengthPreserveToggleInput.className = 'axis-controls-panel__checkbox';
    axisLengthPreserveToggleInput.setAttribute('aria-label', 'preserve ratio');
    axisLengthPreserveToggleInput.setAttribute('data-undo-ignore', '1');
    const axisLengthPreserveText = doc.createElement('span');
    axisLengthPreserveText.textContent = 'Preserve ratio';
    axisLengthPreserveLabel.appendChild(axisLengthPreserveToggleInput);
    axisLengthPreserveLabel.appendChild(axisLengthPreserveText);
    axisLengthRow.appendChild(axisLengthPreserveLabel);
    axisLengthField.appendChild(axisLengthRow);

    fieldsRowEl.appendChild(axisLengthField);
    axisLengthFieldEl = axisLengthField;

    const datasetSpacingField = doc.createElement('label');
    datasetSpacingField.className = 'axis-controls-panel__field additional-line-controls-panel__field';
    datasetSpacingField.classList.add('axis-controls-panel__field--numeric', 'axis-controls-panel__field--spacing');
    datasetSpacingField.hidden = true;
    const datasetSpacingLabel = doc.createElement('span');
    datasetSpacingLabel.className = 'axis-controls-panel__field-label additional-line-controls-panel__field-label';
    datasetSpacingLabel.textContent = 'Dataset spacing';
    datasetSpacingInput = doc.createElement('input');
    datasetSpacingInput.type = 'number';
    datasetSpacingInput.min = '0.05';
    datasetSpacingInput.step = '0.05';
    datasetSpacingInput.placeholder = '1';
    datasetSpacingInput.className = 'axis-controls-panel__input additional-line-controls-panel__input';
    datasetSpacingInput.classList.add('axis-controls-panel__input--small');
    datasetSpacingInput.setAttribute('data-undo-ignore','1');
    datasetSpacingField.appendChild(datasetSpacingLabel);
    datasetSpacingField.appendChild(datasetSpacingInput);
    fieldsRowEl.appendChild(datasetSpacingField);
    datasetSpacingFieldEl = datasetSpacingField;
    datasetSpacingLabelEl = datasetSpacingLabel;

    const minorTicksGroup = doc.createElement('div');
    minorTicksGroup.className = 'axis-controls-panel__minor-ticks-group';
    fieldsRowEl.appendChild(minorTicksGroup);

    const minorTicksField = doc.createElement('div');
    minorTicksField.className = 'axis-controls-panel__field additional-line-controls-panel__field axis-controls-panel__field--toggle axis-controls-panel__field--minor-ticks';
    const minorTicksLabel = doc.createElement('span');
    minorTicksLabel.className = 'axis-controls-panel__field-label additional-line-controls-panel__field-label';
    minorTicksLabel.textContent = 'Minor ticks';
    minorTicksField.appendChild(minorTicksLabel);

    minorTicksSwitch = doc.createElement('label');
    minorTicksSwitch.className = 'axis-controls-panel__checkbox-chip';
    minorTicksSwitch.dataset.checked = '0';
    minorTicksSwitch.dataset.disabled = '0';

    minorTicksToggleInput = doc.createElement('input');
    minorTicksToggleInput.type = 'checkbox';
    minorTicksToggleInput.className = 'axis-controls-panel__checkbox';
    minorTicksToggleInput.setAttribute('aria-label', 'Toggle minor ticks');
    minorTicksToggleInput.setAttribute('data-undo-ignore','1');
    minorTicksToggleInput.dataset.sessionIgnoreDirty = '1';
    minorTicksSwitch.appendChild(minorTicksToggleInput);
    minorTicksField.appendChild(minorTicksSwitch);
    minorTicksGroup.appendChild(minorTicksField);

    minorTicksSubdivWrapper = doc.createElement('label');
    minorTicksSubdivWrapper.className = 'axis-controls-panel__mini-field axis-controls-panel__field additional-line-controls-panel__field axis-controls-panel__field--minor-count';
    minorTicksSubdivWrapper.dataset.disabled = '1';
    const minorSubdivLabel = doc.createElement('span');
    minorSubdivLabel.className = 'axis-controls-panel__field-label additional-line-controls-panel__field-label';
    minorSubdivLabel.textContent = 'Count';
    minorTicksSubdivInput = doc.createElement('input');
    minorTicksSubdivInput.type = 'number';
    minorTicksSubdivInput.min = String(MIN_MINOR_SUBDIVISIONS);
    minorTicksSubdivInput.max = String(MAX_MINOR_SUBDIVISIONS);
    minorTicksSubdivInput.step = '1';
    minorTicksSubdivInput.value = String(DEFAULT_MINOR_SUBDIVISIONS);
    minorTicksSubdivInput.className = 'axis-controls-panel__input axis-controls-panel__input--xs axis-controls-panel__input--subdivision';
    minorTicksSubdivInput.setAttribute('aria-label', 'Minor ticks per interval');
    minorTicksSubdivInput.placeholder = 'Auto';
    minorTicksSubdivInput.title = 'Number of minor ticks per major interval. Clear the count for automatic density.';
    minorTicksSubdivInput.setAttribute('data-undo-ignore','1');
    minorTicksSubdivInput.dataset.preparedNumericDraft = '1';
    minorTicksSubdivInput.dataset.sessionIgnoreDirty = '1';
    minorTicksSubdivInput.disabled = true;
    minorTicksSubdivInput.setAttribute('aria-disabled','true');
    minorTicksSubdivWrapper.appendChild(minorSubdivLabel);
    minorTicksSubdivWrapper.appendChild(minorTicksSubdivInput);
    minorTicksGroup.appendChild(minorTicksSubdivWrapper);

    minorTickSpacingContainer=doc.createElement('span');
    minorTickSpacingContainer.hidden=true;
    minorTickSpacingFieldEl=doc.createElement('label');
    minorTickSpacingFieldEl.className='axis-controls-panel__field additional-line-controls-panel__field axis-controls-panel__field--minor-spacing';
    const minorSpacingLabel=doc.createElement('span');
    minorSpacingLabel.className='axis-controls-panel__field-label additional-line-controls-panel__field-label';
    minorSpacingLabel.textContent='Spacing';
    minorTickSpacingFieldEl.append(minorSpacingLabel,minorTickSpacingContainer);
    minorTicksGroup.appendChild(minorTickSpacingFieldEl);

    minorTickExtentContainer=doc.createElement('span');
    minorTickExtentContainer.hidden=true;
    minorTickExtentFieldEl=doc.createElement('label');
    minorTickExtentFieldEl.className='axis-controls-panel__field additional-line-controls-panel__field axis-controls-panel__field--minor-extent';
    const minorExtentLabel=doc.createElement('span');
    minorExtentLabel.className='axis-controls-panel__field-label additional-line-controls-panel__field-label';
    minorExtentLabel.textContent='Extent';
    minorTickExtentFieldEl.append(minorExtentLabel,minorTickExtentContainer);
    minorTicksGroup.appendChild(minorTickExtentFieldEl);
    minorTicksFieldEl = minorTicksField;

    minorTickAppearanceField = doc.createElement('div');
    minorTickAppearanceField.className = 'axis-controls-panel__minor-appearance-group';
    minorTickAppearanceField.hidden = true;
    const minorLengthField = doc.createElement('label');
    minorLengthField.className = 'axis-controls-panel__mini-field axis-controls-panel__field additional-line-controls-panel__field axis-controls-panel__field--minor-appearance';
    const minorLengthLabel = doc.createElement('span');
    minorLengthLabel.className = 'axis-controls-panel__field-label';
    minorLengthLabel.textContent = 'Length (%)';
    minorTickLengthPercentInput = doc.createElement('input');
    minorTickLengthPercentInput.type = 'number';
    minorTickLengthPercentInput.min = '0.01';
    minorTickLengthPercentInput.max = '100';
    minorTickLengthPercentInput.step = 'any';
    minorTickLengthPercentInput.dataset.wheelStep = '1';
    minorTickLengthPercentInput.placeholder = 'Auto';
    minorTickLengthPercentInput.className = 'axis-controls-panel__input axis-controls-panel__input--xs';
    minorTickLengthPercentInput.setAttribute('aria-label', 'Minor tick length percent');
    minorTickLengthPercentInput.title = 'Percentage of the major tick length. Clear for the original automatic length.';
    minorTickLengthPercentInput.dataset.undoIgnore = '1';
    minorTickLengthPercentInput.dataset.preparedNumericDraft = '1';
    minorTickLengthPercentInput.dataset.sessionIgnoreDirty = '1';
    minorLengthField.append(minorLengthLabel, minorTickLengthPercentInput);
    minorTickLengthFieldEl = minorLengthField;

    minorTickStrokeContainer = doc.createElement('span');
    minorTickStrokeContainer.hidden = true;
    minorTickStrokeFieldEl=doc.createElement('label');
    minorTickStrokeFieldEl.className='axis-controls-panel__field additional-line-controls-panel__field axis-controls-panel__field--minor-appearance';
    const minorStrokeLabel=doc.createElement('span');
    minorStrokeLabel.className='axis-controls-panel__field-label additional-line-controls-panel__field-label';
    minorStrokeLabel.textContent='Stroke';
    minorTickStrokeFieldEl.append(minorStrokeLabel,minorTickStrokeContainer);
    minorTickAppearanceField.append(minorLengthField,minorTickStrokeFieldEl);
    fieldsRowEl.appendChild(minorTickAppearanceField);

    const styleField = doc.createElement('label');
    styleField.className = 'axis-controls-panel__field additional-line-controls-panel__field additional-line-controls-panel__field--style axis-controls-panel__field--style';
    const styleLabel = doc.createElement('span');
    styleLabel.className = 'axis-controls-panel__field-label additional-line-controls-panel__field-label';
    styleLabel.textContent = 'Style';
    const styleControlParts = toolbarApi.createBorderStyleControl({
      chipTitle: 'Click to edit axis line color. Wheel or Alt+drag to adjust line thickness.',
      includeThicknessInput: true,
      thicknessInputClass: 'axis-controls-panel__input additional-line-controls-panel__input axis-controls-panel__input--small',
      thicknessInputAttrs: {
        min: '0.25',
        max: '10',
        step: '0.25',
        placeholder: '1',
        'data-undo-ignore': '1'
      },
      colorInputClass: 'shared-border-style-input axis-controls-panel__color-input',
      colorInputAttrs: { 'data-undo-ignore': '1' }
    });
    const styleControl = styleControlParts.control;
    styleChipEl = styleControlParts.chip;
    styleChipPreviewEl = styleControlParts.preview;
    styleChipValueEl = styleControlParts.value;
    thicknessInput = styleControlParts.thicknessInput;
    thicknessInput.dataset.graphitixDefaultStep = thicknessInput.step || '0.25';
    colorInput = styleControlParts.colorInput;
    styleField.appendChild(styleLabel);
    // Keep thickness input in DOM for shared event wiring while using the style chip UI.
    styleField.appendChild(thicknessInput);
    styleField.appendChild(styleControl);
    fieldsRowEl.appendChild(styleField);

    const notationField = doc.createElement('label');
    notationField.className = 'axis-controls-panel__field additional-line-controls-panel__field axis-controls-panel__field--notation';
    const notationLabel = doc.createElement('span');
    notationLabel.className = 'axis-controls-panel__field-label additional-line-controls-panel__field-label';
    notationLabel.textContent = 'Number format';
    notationField.appendChild(notationLabel);

    notationComboWrapper = doc.createElement('div');
    notationComboWrapper.className = 'font-controls-panel__combo axis-controls-panel__notation-combo';

    const notationComboRow = doc.createElement('div');
    notationComboRow.className = 'font-controls-panel__combo-row';
    notationDisplayInput = doc.createElement('input');
    notationDisplayInput.type = 'text';
    notationDisplayInput.className = 'font-controls-panel__input font-controls-panel__input--combo axis-controls-panel__notation-display';
    notationDisplayInput.value = getNotationLabel(AXIS_NOTATION_DEFAULT);
    notationDisplayInput.readOnly = true;
    notationDisplayInput.setAttribute('tabindex','-1');
    notationDisplayInput.setAttribute('aria-hidden','true');
    notationDisplayInput.setAttribute('data-undo-ignore','1');
    notationComboRow.appendChild(notationDisplayInput);

    notationMenuToggle = doc.createElement('button');
    notationMenuToggle.type = 'button';
    notationMenuToggle.className = 'font-controls-panel__combo-toggle axis-controls-panel__notation-toggle';
    notationMenuToggle.setAttribute('aria-label', 'Choose number format');
    notationMenuToggle.setAttribute('aria-haspopup', 'listbox');
    notationMenuToggle.setAttribute('aria-expanded', 'false');
    notationMenuToggle.setAttribute('data-undo-ignore','1');
    notationComboRow.appendChild(notationMenuToggle);

    notationComboWrapper.appendChild(notationComboRow);

    notationMenuPopup = doc.createElement('div');
    notationMenuPopup.id = 'axis-number-format-options';
    notationMenuPopup.className = 'font-controls-panel__combo-menu axis-controls-panel__notation-menu';
    notationMenuPopup.setAttribute('role', 'listbox');
    notationMenuPopup.setAttribute('aria-label', 'Number format');
    notationMenuPopup.hidden = true;
    notationMenuToggle.setAttribute('aria-controls', notationMenuPopup.id);

    AXIS_NOTATION_OPTIONS.forEach(opt => {
      const optionEl = doc.createElement('button');
      optionEl.type = 'button';
      optionEl.className = 'font-controls-panel__combo-option';
      optionEl.dataset.value = opt.value;
      optionEl.textContent = opt.label;
      optionEl.setAttribute('role', 'option');
      optionEl.setAttribute('tabindex', '-1');
      optionEl.addEventListener('mousedown', evt => { evt.preventDefault(); });
      optionEl.addEventListener('click', () => { handleNotationOptionSelect(opt.value); });
      optionEl.addEventListener('keydown', evt => {
        if(evt.key === 'ArrowDown'){
          evt.preventDefault();
          const options = notationMenuPopup ? Array.from(notationMenuPopup.querySelectorAll('.font-controls-panel__combo-option')) : [];
          const idx = options.indexOf(optionEl);
          focusNotationOptionByIndex(idx + 1);
        }else if(evt.key === 'ArrowUp'){
          evt.preventDefault();
          const options = notationMenuPopup ? Array.from(notationMenuPopup.querySelectorAll('.font-controls-panel__combo-option')) : [];
          const idx = options.indexOf(optionEl);
          focusNotationOptionByIndex(idx - 1);
        }else if(evt.key === 'Home'){
          evt.preventDefault();
          focusNotationOptionByIndex(0);
        }else if(evt.key === 'End'){
          evt.preventDefault();
          if(notationMenuPopup){
            const opts = notationMenuPopup.querySelectorAll('.font-controls-panel__combo-option');
            focusNotationOptionByIndex(opts.length - 1);
          }
        }else if(evt.key === 'Escape'){
          evt.preventDefault();
          closeNotationMenu('escape');
          if(notationMenuToggle){ notationMenuToggle.focus(); }
        }else if(evt.key === 'Enter' || evt.key === ' '){
          evt.preventDefault();
          handleNotationOptionSelect(opt.value);
        }
      });
      notationMenuPopup.appendChild(optionEl);
    });

    notationComboWrapper.appendChild(notationMenuPopup);
    setNotationDisplayValue(AXIS_NOTATION_DEFAULT);
    notationField.appendChild(notationComboWrapper);
    fieldsRowEl.appendChild(notationField);
    notationFieldEl = notationField;

    additionalTicksFieldEl = doc.createElement('div');
    additionalTicksFieldEl.className = 'axis-controls-panel__field additional-line-controls-panel__field axis-controls-panel__field--additional-ticks';
    additionalTicksFieldEl.hidden = true;

    additionalTicksButton = doc.createElement('button');
    additionalTicksButton.type = 'button';
    additionalTicksButton.className = 'axis-controls-panel__button axis-controls-panel__button--additional-ticks';
    additionalTicksButton.textContent = 'Additional ticks/lines';
    additionalTicksButton.disabled = true;
    additionalTicksButton.setAttribute('aria-expanded', 'false');
    additionalTicksButton.setAttribute('aria-disabled', 'true');
    additionalTicksButton.setAttribute('aria-haspopup', 'dialog');
    additionalTicksButton.setAttribute('aria-controls', 'axis-additional-ticks-dialog');
    additionalTicksButton.setAttribute('data-undo-ignore', '1');
    additionalTicksFieldEl.appendChild(additionalTicksButton);

    additionalTicksDropdown = doc.createElement('div');
    additionalTicksDropdown.id = 'axis-additional-ticks-dialog';
    additionalTicksDropdown.className = 'axis-controls-panel__dropdown axis-controls-panel__dropdown--additional-ticks';
    additionalTicksDropdown.setAttribute('role', 'dialog');
    additionalTicksDropdown.setAttribute('aria-label', 'Additional ticks and lines settings');
    additionalTicksDropdown.hidden = true;
    additionalTicksDropdown.dataset.open = '0';
    additionalTicksFieldEl.appendChild(additionalTicksDropdown);

    additionalTicksContainer = doc.createElement('div');
    additionalTicksContainer.className = 'axis-controls-panel__extras-container';
    additionalTicksDropdown.appendChild(additionalTicksContainer);

    additionalTicksAddButton = doc.createElement('button');
    additionalTicksAddButton.type = 'button';
    additionalTicksAddButton.className = 'axis-controls-panel__button axis-controls-panel__button--add-extra';
    additionalTicksAddButton.textContent = '+ Add mark';
    additionalTicksAddButton.hidden = true;
    additionalTicksAddButton.setAttribute('data-undo-ignore', '1');
    additionalTicksAddButton.disabled = true;
    additionalTicksAddButton.setAttribute('aria-disabled', 'true');
    additionalTicksDropdown.appendChild(additionalTicksAddButton);

    fieldsRowEl.appendChild(additionalTicksFieldEl);

    // Broken axis controls
    brokenAxisFieldEl = doc.createElement('div');
    brokenAxisFieldEl.className = 'axis-controls-panel__field additional-line-controls-panel__field axis-controls-panel__field--broken-axis';
    brokenAxisFieldEl.hidden = true;

    const brokenAxisHeader = doc.createElement('div');
    brokenAxisHeader.className = 'axis-controls-panel__broken-axis-header';
    brokenAxisFieldEl.appendChild(brokenAxisHeader);

    brokenAxisConfigButton = doc.createElement('button');
    brokenAxisConfigButton.type = 'button';
    brokenAxisConfigButton.className = 'axis-controls-panel__button axis-controls-panel__button--segments-toggle axis-controls-panel__button--break-axis';
    brokenAxisConfigButton.textContent = 'Break axis';
    brokenAxisConfigButton.disabled = true;
    brokenAxisConfigButton.setAttribute('aria-expanded', 'false');
    brokenAxisConfigButton.setAttribute('aria-disabled', 'true');
    brokenAxisConfigButton.setAttribute('aria-haspopup', 'dialog');
    brokenAxisConfigButton.setAttribute('aria-controls', 'axis-broken-axis-dialog');
    brokenAxisConfigButton.setAttribute('data-undo-ignore', '1');
    brokenAxisFieldEl.appendChild(brokenAxisConfigButton);

    brokenAxisDropdown = doc.createElement('div');
    brokenAxisDropdown.id = 'axis-broken-axis-dialog';
    brokenAxisDropdown.className = 'axis-controls-panel__dropdown';
    brokenAxisDropdown.setAttribute('role', 'dialog');
    brokenAxisDropdown.setAttribute('aria-label', 'Broken axis settings');
    brokenAxisDropdown.hidden = true;
    brokenAxisDropdown.dataset.open = '0';
    brokenAxisFieldEl.appendChild(brokenAxisDropdown);

    const brokenAxisCheckboxLabel = doc.createElement('label');
    brokenAxisCheckboxLabel.className = 'axis-controls-panel__checkbox-label';
    brokenAxisCheckbox = doc.createElement('input');
    brokenAxisCheckbox.type = 'checkbox';
    brokenAxisCheckbox.className = 'axis-controls-panel__checkbox';
    brokenAxisCheckbox.setAttribute('data-undo-ignore', '1');
    const brokenAxisLabelText = doc.createElement('span');
    brokenAxisLabelText.textContent = 'Enable Broken Axis';
    brokenAxisCheckboxLabel.appendChild(brokenAxisCheckbox);
    brokenAxisCheckboxLabel.appendChild(brokenAxisLabelText);
    brokenAxisDropdown.appendChild(brokenAxisCheckboxLabel);

    brokenAxisSegmentsContainer = doc.createElement('div');
    brokenAxisSegmentsContainer.className = 'axis-controls-panel__segments-container';
    brokenAxisSegmentsContainer.hidden = true;
    brokenAxisDropdown.appendChild(brokenAxisSegmentsContainer);

    brokenAxisAddButton = doc.createElement('button');
    brokenAxisAddButton.type = 'button';
    brokenAxisAddButton.className = 'axis-controls-panel__button axis-controls-panel__button--add-segment';
    brokenAxisAddButton.textContent = '+ Add Break';
    brokenAxisAddButton.hidden = true;
    brokenAxisAddButton.setAttribute('data-undo-ignore', '1');
    brokenAxisAddButton.disabled = true;
    brokenAxisAddButton.setAttribute('aria-disabled', 'true');
    brokenAxisDropdown.appendChild(brokenAxisAddButton);

    fieldsRowEl.appendChild(brokenAxisFieldEl);

    if(notationDisplayInput){
      notationDisplayInput.addEventListener('click', evt => {
        evt.preventDefault();
        if(notationFieldEl?.dataset?.disabled === '1'){ return; }
        toggleNotationMenu('display-click');
        if(notationMenuToggle && !notationMenuToggle.disabled){
          notationMenuToggle.focus();
        }
      });
    }
    if(notationMenuToggle){
      notationMenuToggle.addEventListener('mousedown', evt => { evt.preventDefault(); });
      notationMenuToggle.addEventListener('click', () => {
        if(notationMenuToggle.disabled){ return; }
        toggleNotationMenu('button-click');
      });
      notationMenuToggle.addEventListener('keydown', evt => {
        if(notationMenuToggle.disabled){ return; }
        if(evt.key === 'ArrowDown' || evt.key === 'ArrowUp'){
          evt.preventDefault();
          openNotationMenu('button-arrow');
        }else if(evt.key === 'Escape' && notationMenuVisible){
          evt.preventDefault();
          closeNotationMenu('button-escape');
        }else if(evt.key === 'Enter' || evt.key === ' '){
          evt.preventDefault();
          toggleNotationMenu('button-enter');
        }
      });
    }

    panelEl.addEventListener('click', evt => {
      if(notationMenuVisible && (!notationFieldEl || !notationFieldEl.contains(evt.target))){
        closeNotationMenu('panel-click');
      }
      if(brokenAxisConfigExpanded && brokenAxisDropdown){
        const insideDropdown = brokenAxisDropdown.contains(evt.target);
        const onToggle = brokenAxisConfigButton && brokenAxisConfigButton.contains(evt.target);
        if(!insideDropdown && !onToggle){
          setBrokenAxisConfigExpanded(false);
        }
      }
      if(additionalTicksConfigExpanded && additionalTicksDropdown){
        const insideExtraDropdown = additionalTicksDropdown.contains(evt.target);
        const onExtraToggle = additionalTicksButton && additionalTicksButton.contains(evt.target);
        if(!insideExtraDropdown && !onExtraToggle){
          setAdditionalTicksConfigExpanded(false);
        }
      }
    });

    panelEl.addEventListener('keydown', evt => {
      if(evt.key !== 'Escape'){ return; }
      let handled = false;
      if(notationMenuVisible){
        closeNotationMenu('panel-escape');
        if(notationMenuToggle && !notationMenuToggle.disabled){
          notationMenuToggle.focus();
        }
        handled = true;
      }
      if(brokenAxisConfigExpanded){
        setBrokenAxisConfigExpanded(false);
        if(brokenAxisConfigButton && !brokenAxisConfigButton.disabled){
          brokenAxisConfigButton.focus();
        }
        handled = true;
      }
      if(additionalTicksConfigExpanded){
        setAdditionalTicksConfigExpanded(false);
        if(additionalTicksButton && !additionalTicksButton.disabled){
          additionalTicksButton.focus();
        }
        handled = true;
      }
      if(handled){
        evt.preventDefault();
        evt.stopPropagation();
      }
    });

    if(minorTicksToggleInput){
      minorTicksToggleInput.addEventListener('change', () => {
        if(applyingFromUndo){ return; }
        if(!activeConfig){ return; }
        if(!isMinorTicksSupported(activeConfig)){
          minorTicksToggleInput.checked = false;
          return;
        }
        const config = activeConfig;
        if(resolveAxisControlsTabId(config)!==resolveAxisControlsActiveTabId()) return;
        const requestedValue = !!minorTicksToggleInput.checked;
        logDebug('minor ticks toggle change',{ axis: config.axis, requestedValue });
        if(config.onMinorTicksChange){
          config.onMinorTicksChange(requestedValue, config.axis);
        }
        syncPanelInputsFromConfig(config);
      });
    }

    if(minorTicksSubdivInput){
      bindWheelAwareAxisNumericInput(minorTicksSubdivInput, {
        stateKey: 'minorSubdivisions',
        prepared: true,
        isSupported: config => isMinorTicksSupported(config) && typeof config.onMinorTickSubdivisionsChange === 'function',
        onUnsupported: () => {
          minorTicksSubdivInput.value = String(DEFAULT_MINOR_SUBDIVISIONS);
        },
        read: (config, fallback = DEFAULT_MINOR_SUBDIVISIONS) => sanitizeMinorSubdivisionValue(
          config.getMinorTickSubdivisions ? config.getMinorTickSubdivisions(config.axis) : fallback
        ),
        parse: value => value===''?'auto':sanitizeMinorSubdivisionValue(value),
        apply: (config, value) => config.onMinorTickSubdivisionsChange(value, config.axis)
      });
    }

    bindWheelAwareAxisNumericInput(minorTickLengthPercentInput, {
      stateKey: 'minorTickLengthPercent',
      prepared: true,
      isSupported: config => typeof config.onMinorTickLengthPercentChange === 'function',
      read: config => config.getMinorTickLengthPercent(config.axis),
      parse: value => value === '' ? null : Number(value),
      apply: (config, value) => config.onMinorTickLengthPercentChange(value, config.axis)
    });

    bindWheelAwareAxisNumericInput(tickInput, {
      stateKey: 'tick',
      prepared: true,
      isSupported: config => !tickInput.disabled && typeof config.onTickIntervalChange === 'function',
      read: config => sanitizeTickValue(config.getTickInterval ? config.getTickInterval(config.axis) : null),
      parse: value => sanitizeTickValue(value),
      apply: (config, value) => {
        config.onTickIntervalChange(value, config.axis);
      },
      log: ({ config, raw, requestedValue, commit }) => {
        logDebug('tick interval change', {
          raw,
          value: requestedValue,
          axis: config.axis,
          phase: commit ? 'commit' : 'live'
        });
      }
    });

    bindWheelAwareAxisNumericInput(tickOriginInput, {
      stateKey: 'tickOrigin',
      prepared: true,
      allowSigned: true,
      isSupported: config => !tickOriginInput.disabled && typeof config.onTickOriginChange === 'function',
      read: config => sanitizeTickOrigin(config.getTickOrigin(config.axis)),
      parse: sanitizeTickOrigin,
      apply: (config, value) => config.onTickOriginChange(value, config.axis)
    });

    if(tickLabelAngleInput){
      bindWheelAwareAxisNumericInput(tickLabelAngleInput, {
        stateKey: 'tickLabelAngle',
        isSupported: config => config.axis === 'x' && !tickLabelAngleInput.disabled && typeof config.onTickLabelAngleChange === 'function',
        read: config => sanitizeTickLabelAngleValue(config.getTickLabelAngle ? config.getTickLabelAngle(config.axis) : null),
        parse: value => sanitizeTickLabelAngleValue(value),
        apply: (config, value) => {
          config.onTickLabelAngleChange(value, config.axis);
        },
        log: ({ config, raw, requestedValue, commit }) => {
          logDebug('tick label angle change', {
            raw,
            value: requestedValue,
            axis: config.axis,
            phase: commit ? 'commit' : 'live'
          });
        }
      });
    }

    if(majorTickLengthInput){
      bindWheelAwareAxisNumericInput(majorTickLengthInput, {
        stateKey: 'majorTickLength',
        prepared: config => config?.majorTickLengthPrepared === true,
        allowZero: true,
        isSupported: config => typeof config.onMajorTickLengthChange === 'function',
        read: (config, fallback = null) => sanitizeMajorTickLengthValue(
          config.getMajorTickLength ? config.getMajorTickLength(config.axis) : fallback
        ),
        parse: (value, config) => config.majorTickLengthPrepared === true
          ? (value === '' ? null : Number(value)) : sanitizeMajorTickLengthValue(value),
        apply: (config, value) => config.onMajorTickLengthChange(value, config.axis)
      });
    }

    if(datasetSpacingInput){
      bindWheelAwareAxisNumericInput(datasetSpacingInput, {
        stateKey: 'datasetSpacing',
        isSupported: config => typeof config.onDatasetSpacingChange === 'function',
        read: config => sanitizeDatasetSpacingValue(config.getDatasetSpacing ? config.getDatasetSpacing(config.axis) : null),
        parse: value => sanitizeDatasetSpacingValue(value),
        apply: (config, value) => {
          config.onDatasetSpacingChange(value, config.axis);
        },
        log: ({ config, raw, requestedValue, commit }) => {
          logDebug('dataset spacing change', {
            raw,
            value: requestedValue,
            axis: config.axis,
            phase: commit ? 'commit' : 'live'
          });
        }
      });
    }

    if(axisLengthUnitSelect){
      axisLengthUnitSelect.addEventListener('change', () => {
        if(!activeConfig){ return; }
        const config = activeConfig;
        const uiState = getAxisLengthUiState(config);
        uiState.unit = sanitizeAxisLengthUnit(axisLengthUnitSelect.value);
        axisLengthUnitSelect.value = uiState.unit;
        syncPanelInputsFromConfig(config);
        logDebug('axis length unit changed', {
          axis: config.axis,
          scopeId: config.scopeId,
          unit: uiState.unit
        });
      });
    }

    if(axisLengthPreserveToggleInput){
      axisLengthPreserveToggleInput.addEventListener('change', () => {
        if(!activeConfig){ return; }
        const config = activeConfig;
        const uiState = getAxisLengthUiState(config);
        if(isAxisLengthProportionLocked(config)){
          uiState.preserveProportions = true;
          axisLengthPreserveToggleInput.checked = true;
          return;
        }
        uiState.preserveProportions = axisLengthPreserveToggleInput.checked === true;
        logDebug('axis length preserve toggle', {
          axis: config.axis,
          scopeId: config.scopeId,
          preserveProportions: uiState.preserveProportions
        });
      });
    }

    if(axisLengthInput){
      const readAxisLengthRequest = config => {
        const uiState = getAxisLengthUiState(config);
        const unit = sanitizeAxisLengthUnit(uiState.unit);
        const proportionLocked = isAxisLengthProportionLocked(config);
        if(proportionLocked){
          uiState.preserveProportions = true;
        }
        return {
          unit,
          preserveProportions: proportionLocked || uiState.preserveProportions === true,
          requestedPx: convertAxisLengthToPx(axisLengthInput.value, unit)
        };
      };
      const interactionMatches = config => (
        !!axisLengthWheelInteraction
        && configsMatch(axisLengthWheelInteraction.config, config)
      );
      axisLengthInput.addEventListener('input', () => {
        if(getNumericWheelPhase(axisLengthInput) !== 'live'){ return; }
        if(applyingFromUndo || !activeConfig || axisLengthInput.disabled){ return; }
        const config = activeConfig;
        if(typeof config.onAxisLengthChange !== 'function' || typeof config.getAxisLength !== 'function'){
          return;
        }
        const request = readAxisLengthRequest(config);
        if(request.requestedPx == null){ return; }
        if(!interactionMatches(config)){
          const frameHistory = config.usesSharedGraphFrame ? captureAxisFrameHistory(config) : null;
          if(config.usesSharedGraphFrame && !frameHistory) return;
          const previousLengthPx = readAxisLengthPx(config);
          const previousSize = readGraphSizeSnapshot(config);
          const previousBasis = previousSize
            ? Number(config.axis === 'y' ? previousSize.height : previousSize.width)
            : NaN;
          const numericPreviousLength = Number(previousLengthPx);
          const basisOffsetPx = Number.isFinite(previousBasis) && Number.isFinite(numericPreviousLength)
            ? Math.max(0, previousBasis - numericPreviousLength)
            : null;
          axisLengthWheelInteraction = {
            config,
            previousLengthPx,
            previousSize,
            frameHistory,
            basisOffsetPx,
            preserveProportions: request.preserveProportions
          };
        }
        axisLengthWheelInteraction.requestedPx = request.requestedPx;
        config.onAxisLengthChange(request.requestedPx, config.axis, {
          unit: request.unit,
          preserveProportions: request.preserveProportions,
          axisBasisOffsetPx: axisLengthWheelInteraction.basisOffsetPx,
          reason: 'axis-length-wheel-live',
          refine: false
        });
        syncPanelInputsFromConfig(config);
      });

      axisLengthInput.addEventListener('change', () => {
        if(applyingFromUndo){ return; }
        if(!activeConfig || axisLengthInput.disabled){ return; }
        const config = activeConfig;
        if(typeof config.onAxisLengthChange !== 'function' || typeof config.getAxisLength !== 'function'){
          resetAxisLengthWheelInteraction();
          syncPanelInputsFromConfig(config);
          return;
        }
        const request = readAxisLengthRequest(config);
        if(request.requestedPx == null){
          resetAxisLengthWheelInteraction();
          syncPanelInputsFromConfig(config);
          return;
        }
        const wheelCommit = getNumericWheelPhase(axisLengthInput) === 'commit' && interactionMatches(config);
        const frameHistory = config.usesSharedGraphFrame
          ? (wheelCommit ? axisLengthWheelInteraction.frameHistory : captureAxisFrameHistory(config))
          : null;
        if(config.usesSharedGraphFrame && !frameHistory){
          resetAxisLengthWheelInteraction();
          syncPanelInputsFromConfig(config);
          return;
        }
        const previousLengthPx = wheelCommit
          ? axisLengthWheelInteraction.previousLengthPx
          : readAxisLengthPx(config);
        const previousSize = wheelCommit
          ? axisLengthWheelInteraction.previousSize
          : readGraphSizeSnapshot(config);
        const preserveAtChange = wheelCommit
          ? axisLengthWheelInteraction.preserveProportions
          : request.preserveProportions;
        logDebug('axis length change requested', {
          axis: config.axis,
          scopeId: config.scopeId,
          unit: request.unit,
          requestedInput: axisLengthInput.value,
          requestedPx: request.requestedPx,
          preserveProportions: preserveAtChange,
          source: wheelCommit ? 'wheel-commit' : 'change'
        });
        const reason = wheelCommit ? 'axis-length-wheel-commit' : 'axis-length-input';
        const settlement = frameHistory && settleAxisFrameHistory(frameHistory, config.axis, reason);
        const applied = config.onAxisLengthChange(request.requestedPx, config.axis, {
          unit: request.unit,
          preserveProportions: preserveAtChange,
          axisBasisOffsetPx: wheelCommit ? axisLengthWheelInteraction.basisOffsetPx : null,
          reason,
          refine: true,
          settlement
        });
        const nextLengthPx = readAxisLengthPx(config);
        const nextSize = readGraphSizeSnapshot(config);
        resetAxisLengthWheelInteraction();
        syncPanelInputsFromConfig(config);
        if(settlement){
          if(!applied) settlement.finish();
          return;
        }
        const canRecordGraphSizeUndo = previousSize && nextSize && typeof config.onGraphSizeChange === 'function';
        if(canRecordGraphSizeUndo){
          recordAxisStateChange(
            config,
            'axisLengthSize',
            previousSize,
            nextSize,
            value => {
              if(config.onGraphSizeChange){
                config.onGraphSizeChange(value, config.axis, {
                  reason: 'axis-length-undo'
                });
              }
            },
            areGraphSizeSnapshotsEqual
          );
          return;
        }
        recordAxisStateChange(
          config,
          'axisLength',
          previousLengthPx,
          nextLengthPx,
          value => {
            if(config.onAxisLengthChange){
              config.onAxisLengthChange(value, config.axis, {
                unit: AXIS_LENGTH_UNIT_PX,
                preserveProportions: preserveAtChange,
                reason: 'axis-length-undo',
                refine: true
              });
            }
          },
          (a, b) => {
            const left = sanitizeAxisLengthValue(a);
            const right = sanitizeAxisLengthValue(b);
            if(left == null || right == null){
              return left === right;
            }
            return areNumbersClose(left, right, 1e-6);
          }
        );
      });
      const toolbarApi = Shared.getWorkspaceToolbarApi?.() || Shared.workspaceToolbar || null;
      toolbarApi?.bindNumericWheelEnd?.(axisLengthInput, detail => {
        if(detail.committed !== true){
          resetAxisLengthWheelInteraction();
        }
      });
    }

    let thicknessInteractionStartValue = null;
    let thicknessInteractionActive = false;

    const readCurrentThickness = config => sanitizeThicknessValue(
      config?.getThickness ? config.getThickness() : null
    );
    const thicknessValidationMessage = (config, value) => {
      const constraint = resolveThicknessEditorConstraint(config);
      if (constraint.minimum <= 0.25 || (value !== null && value >= constraint.minimum)) return '';
      return constraint.message || `Thickness must be at least ${constraint.minimum} px.`;
    };
    const thicknessValuesEqual = (a, b) => {
      const left = sanitizeThicknessValue(a);
      const right = sanitizeThicknessValue(b);
      return left === right;
    };
    const applyThicknessValue = (config, value, reason) => {
      if(!config || typeof config.onThicknessChange !== 'function'){
        return readCurrentThickness(config);
      }
      const currentValue = readCurrentThickness(config);
      const validationMessage = thicknessValidationMessage(config, value);
      if (validationMessage) {
        thicknessInput.setCustomValidity(validationMessage);
        thicknessInput.setAttribute('aria-invalid', 'true');
        return currentValue;
      }
      thicknessInput.setCustomValidity('');
      thicknessInput.removeAttribute('aria-invalid');
      if(thicknessValuesEqual(currentValue, value)){
        return currentValue;
      }
      logDebug('thickness change', { numeric: value, reason });
      config.onThicknessChange(value);
      return readCurrentThickness(config);
    };
    const ensureThicknessInteraction = config => {
      if(thicknessInteractionActive){
        return;
      }
      thicknessInteractionStartValue = readCurrentThickness(config);
      thicknessInteractionActive = true;
    };
    const applyThicknessFromInput = () => {
      if(applyingFromUndo || !activeConfig){ return; }
      const config = activeConfig;
      ensureThicknessInteraction(config);
      const requestedValue = sanitizeThicknessValue(thicknessInput.value);
      if (thicknessValidationMessage(config, requestedValue)) {
        applyThicknessValue(config, requestedValue, 'input');
        return;
      }
      applyThicknessValue(config, requestedValue, 'input');
      syncPanelInputsFromConfig(config);
    };
    const commitThicknessFromInput = () => {
      if(applyingFromUndo || !activeConfig){ return; }
      const config = activeConfig;
      ensureThicknessInteraction(config);
      const previousValue = thicknessInteractionStartValue;
      const requestedValue = sanitizeThicknessValue(thicknessInput.value);
      const validationMessage = thicknessValidationMessage(config, requestedValue);
      if (validationMessage) {
        thicknessInput.setCustomValidity(validationMessage);
        thicknessInput.setAttribute('aria-invalid', 'true');
        thicknessInput.reportValidity?.();
        const current = readCurrentThickness(config);
        thicknessInput.value = current === null ? '' : String(current);
        thicknessInput.setCustomValidity('');
        thicknessInput.removeAttribute('aria-invalid');
        thicknessInteractionActive = false;
        thicknessInteractionStartValue = null;
        return;
      }
      const nextValue = applyThicknessValue(config, requestedValue, 'commit');
      syncPanelInputsFromConfig(config);
      thicknessInteractionActive = false;
      thicknessInteractionStartValue = null;
      recordAxisStateChange(
        config,
        'thickness',
        previousValue,
        nextValue,
        config.applyThicknessSnapshot || (value => applyThicknessValue(config, sanitizeThicknessValue(value), 'undo')),
        thicknessValuesEqual
      );
    };
    thicknessInput.addEventListener('input', applyThicknessFromInput);
    thicknessInput.addEventListener('change', commitThicknessFromInput);
    (Shared.getWorkspaceToolbarApi?.() || Shared.workspaceToolbar)?.bindNumericWheelEnd?.(thicknessInput, detail => {
      if(detail.committed !== true){
        thicknessInteractionActive = false;
        thicknessInteractionStartValue = null;
      }
    });

    if(styleChipEl){
      const toolbarApi = Shared.getWorkspaceToolbarApi();
      if(typeof toolbarApi.bindNumericWheelProxy === 'function'){
        toolbarApi.bindNumericWheelProxy(styleChipEl, thicknessInput);
      }
      finishThicknessDrag = typeof toolbarApi.bindTabOwnedNumericDrag === 'function'
        ? toolbarApi.bindTabOwnedNumericDrag(styleChipEl, thicknessInput, {
          resolveOwner: () => {
            const config = activeConfig;
            const tabId = normalizeAxisControlsTabId(
              config?.tabId
              || config?.workspaceTabId
              || resolveAxisControlsTabIdFromNode(config?.target || config?.svg || config?.host || config?.root || activeHost)
            );
            return tabId && config ? { tabId, token: config } : null;
          },
          onStart: () => { suppressStyleChipClick = true; },
          calculateValue: ({ startValue, deltaX, step }) =>
            startValue + (Math.round(deltaX / 8) * step)
        })
        : null;
      styleChipEl.addEventListener('click', evt => {
        if(!suppressStyleChipClick){ return; }
        suppressStyleChipClick = false;
        evt.preventDefault();
        evt.stopPropagation();
      }, true);
      if(typeof Shared.openColorPicker === 'function'){
        styleChipEl.addEventListener('click', evt => {
          evt.preventDefault();
          evt.stopPropagation();
          const overlayEl = Shared.openColorPicker({
            anchor: styleChipEl,
            color: colorInput.value,
            element: colorInput,
            onInput(value){
              colorInput.value = value;
              colorInput.dispatchEvent(new Event('input', { bubbles: true }));
            },
            onChange(value){
              colorInput.value = value;
              colorInput.dispatchEvent(new Event('input', { bubbles: true }));
            },
            onClose(){
              if(typeof stylePickerCleanup === 'function'){
                stylePickerCleanup();
                stylePickerCleanup = null;
              }
            }
          });
          const toolbarApi = Shared.getWorkspaceToolbarApi();
          stylePickerCleanup = toolbarApi.attachColorPickerNumericSection(overlayEl, {
            canonicalInput: thicknessInput,
            title: 'Thickness',
            ariaLabel: 'Thickness',
            sectionClass: 'shared-color-picker__section--axis-style',
            clearSelector: '.shared-color-picker__section--axis-style',
            min: '0.25',
            max: '10',
            step: thicknessInput?.step || '0.25',
            wheelStep: thicknessInput?.dataset?.wheelStep || '0.25',
            value: '1'
          });
        });
      }else if(typeof Shared.attachColorPickerNear === 'function'){
        Shared.attachColorPickerNear(colorInput);
        styleChipEl.addEventListener('click', evt => {
          evt.preventDefault();
          colorInput.click();
        });
      }
    }

    colorInput.addEventListener('input', () => {
      if(applyingFromUndo){ return; }
      if(!activeConfig){ return; }
      const config = activeConfig;
      const previousValue = sanitizeColorState(config.getColor ? config.getColor() : null);
      const raw = colorInput.value || null;
      const requestedValue = sanitizeColorState(raw);
      logDebug('color change',{ value: requestedValue });
      if(config.onColorChange){
        config.onColorChange(requestedValue);
      }
      const nextValue = sanitizeColorState(config.getColor ? config.getColor() : null);
      syncPanelInputsFromConfig(config);
      recordAxisStateChange(
        config,
        'color',
        previousValue,
        nextValue,
        value => {
          if(config.onColorChange){
            config.onColorChange(value);
          }
        },
        (a, b) => normalizeColorForCompare(a) === normalizeColorForCompare(b)
      );
      syncStyleChipUi();
    });

    // Broken axis event listeners
    if(brokenAxisCheckbox){
      brokenAxisCheckbox.addEventListener('change', () => {
        if(applyingFromUndo){ return; }
        if(!activeConfig){ return; }
        const config = activeConfig;
        const previous=Shared.chartStyle.normalizeBrokenAxis(config.getBrokenAxisState?.());
        const enabled=brokenAxisCheckbox.checked;
        const segments=enabled&&previous.segments.length<2
          ? buildInitialBrokenAxisSegments(resolveAxisBounds(config)) : previous.segments;
        if(!segments){syncPanelInputsFromConfig(config);return;}
        commitBrokenAxis(config,brokenAxisCheckbox,{enabled,segments});
      });
    }

    if(brokenAxisAddButton){
      brokenAxisAddButton.addEventListener('click', () => {
        if(applyingFromUndo){ return; }
        if(!activeConfig){ return; }
        const config = activeConfig;
        const previous=Shared.chartStyle.normalizeBrokenAxis(config.getBrokenAxisState?.());
        // Split the largest visible interval, preserving other segment settings
        // and order. Never append a guessed zero-to-one segment.
        const effective=Shared.chartStyle.resolveBrokenAxisSegmentsForBounds(previous.segments,resolveAxisBounds(config));
        if(effective.length!==previous.segments.length) return;
        const index=effective.reduce((best,seg,i)=>best<0||seg.end-seg.start>effective[best].end-effective[best].start?i:best,-1);
        if(index<0) return;
        const split=buildInitialBrokenAxisSegments(effective[index]&&{min:effective[index].start,max:effective[index].end});
        if(!split) return;
        const original=previous.segments[index];
        const first={...original,end:split[0].end};
        const second={...original,start:split[1].start};
        if(original.lengthWeight!=null){
          const ratio=(first.end-effective[index].start)/(effective[index].end-effective[index].start);
          first.lengthWeight=original.lengthWeight*ratio;
          second.lengthWeight=original.lengthWeight*(1-ratio);
        }
        delete first.gapAfterPx;
        const segments=previous.segments.flatMap((seg,i)=>i===index?[first,second]:[seg]);
        commitBrokenAxis(config,brokenAxisAddButton,{...previous,segments});
      });
    }

    if(brokenAxisConfigButton){
      brokenAxisConfigButton.addEventListener('click', () => {
        if(brokenAxisConfigButton.disabled){ return; }
        const opening = !brokenAxisConfigExpanded;
        setAdditionalTicksConfigExpanded(false);
        setBrokenAxisConfigExpanded(opening);
        if(activeConfig){
          renderBrokenAxisSegments(activeConfig);
        }
        if(opening){
          focusFirstPopupControl(brokenAxisDropdown);
        }
      });
    }

    if(additionalTicksButton){
      additionalTicksButton.addEventListener('click', () => {
        if(additionalTicksButton.disabled){ return; }
        const opening = !additionalTicksConfigExpanded;
        setBrokenAxisConfigExpanded(false);
        setAdditionalTicksConfigExpanded(opening);
        if(activeConfig){
          renderAdditionalTickRows(activeConfig);
        }
        if(opening){
          focusFirstPopupControl(additionalTicksDropdown);
        }
      });
    }

    if(additionalTicksAddButton){
      additionalTicksAddButton.addEventListener('click', evt => {
        evt.preventDefault();
        evt.stopPropagation();
        if(applyingFromUndo){ return; }
        if(!activeConfig){ return; }
        const config = activeConfig;
        if(config.isCategoricalSeparatorsSupported?.() === true || typeof config.onAdditionalTickAdd !== 'function'){ return; }
        logDebug('additional tick add',{ axis: config.axis });
        config.onAdditionalTickAdd(config.axis);
        syncPanelInputsFromConfig(config);
        setAdditionalTicksConfigExpanded(true);
      });
    }

    // notation combo listeners defined above

    ensureDocumentListener();
    logDebug('panel created');
    return panelEl;
  }

  function updateOverlayBounds(target, overlay, padding){
    if(!target || !overlay || typeof target.getBBox !== 'function'){ return null; }
    let bbox;
    try {
      bbox = target.getBBox();
    } catch(err){
      logDebug('overlay bbox failed',{ error: err && err.message });
      return null;
    }
    if(!bbox || !Number.isFinite(bbox.width) || !Number.isFinite(bbox.height)){ return null; }
    const pad = Number.isFinite(padding) ? padding : 5;
    const inflate = Math.max(2, pad);
    const width = Math.max(1, bbox.width + inflate * 2);
    const height = Math.max(1, bbox.height + inflate * 2);
    overlay.setAttribute('x', String(bbox.x - inflate));
    overlay.setAttribute('y', String(bbox.y - inflate));
    overlay.setAttribute('width', String(width));
    overlay.setAttribute('height', String(height));
    return { width, height, inflate };
  }

  function scheduleAxisOverlayFront(axisElement, overlayInfo){
    if(!axisElement || !overlayInfo || overlayInfo.frontOrderScheduled){
      return;
    }
    overlayInfo.frontOrderScheduled = true;
    const moveToFront = () => {
      overlayInfo.frontOrderScheduled = false;
      const overlay = overlayInfo.element;
      const parent = axisElement.parentNode;
      if(parent && overlay?.parentNode === parent){
        parent.appendChild(overlay);
      }
    };
    if(typeof global.queueMicrotask === 'function'){
      global.queueMicrotask(moveToFront);
    }else if(typeof global.setTimeout === 'function'){
      global.setTimeout(moveToFront, 0);
    }else{
      moveToFront();
    }
  }

  function ensureAxisOverlay(axisElement){
    if(!axisElement){
      return null;
    }
    if(axisElement.__axisControlOverlay){
      const info = axisElement.__axisControlOverlay;
      updateOverlayBounds(axisElement, info.element, info.padding);
      scheduleAxisOverlayFront(axisElement, info);
      return info;
    }
    const svg = axisElement.ownerSVGElement;
    const parent = axisElement.parentNode;
    if(!svg || !parent || typeof svg.ownerDocument?.createElementNS !== 'function'){
      return null;
    }

    // Render-cache serialization preserves DOM nodes but not expando properties or
    // listeners. Re-adopt the cached hit target when it is still the axis' immediate
    // sibling instead of appending a duplicate transparent overlay on every restore.
    let overlay = axisElement.nextElementSibling;
    const reusedCachedOverlay = overlay?.dataset?.axisHitTarget === '1';
    if(!reusedCachedOverlay && parent.querySelectorAll){
      const axisKey = axisElement.dataset?.axisKey || null;
      const axisSegment = axisElement.dataset?.axisSegment || null;
      const axisScope = axisElement.dataset?.axisScope || null;
      const axisTabId = axisElement.dataset?.axisTabId || null;
      overlay = Array.from(parent.querySelectorAll('[data-axis-hit-target="1"]'))
        .find(candidate => (
          (!axisKey || candidate.dataset?.axisKey === axisKey)
          && (!axisSegment || candidate.dataset?.axisSegment === axisSegment)
          && (!axisScope || candidate.dataset?.axisScope === axisScope)
          && (!axisTabId || candidate.dataset?.axisTabId === axisTabId)
        )) || null;
    }
    const reusedMatchingCachedOverlay = overlay?.dataset?.axisHitTarget === '1';
    if(!reusedCachedOverlay && !reusedMatchingCachedOverlay){
      overlay = svg.ownerDocument.createElementNS(SVG_NS, 'rect');
      parent.insertBefore(overlay, axisElement.nextSibling);
    }
    overlay.setAttribute('fill', 'transparent');
    overlay.setAttribute('stroke', 'none');
    overlay.setAttribute('pointer-events', 'fill');
    overlay.dataset.axisControl = '1';
    overlay.dataset.axisHitTarget = '1';
    overlay.style.cursor = 'pointer';

    const padding = 6;
    const bounds = updateOverlayBounds(axisElement, overlay, padding);
    const observer = typeof MutationObserver === 'function'
      ? new MutationObserver(() => { updateOverlayBounds(axisElement, overlay, padding); })
      : null;
    if(observer){
      observer.observe(axisElement, { attributes: true, attributeFilter: ['x1','y1','x2','y2','transform','x','y','width','height'] });
    }
    let removalObserver = null;
    if(typeof MutationObserver === 'function'){
      removalObserver = new MutationObserver(records => {
        for(let i = 0; i < records.length; i += 1){
          const record = records[i];
          if(record.type !== 'childList'){ continue; }
          const removed = Array.from(record.removedNodes || []);
          const axisRemoved = removed.includes(axisElement) && axisElement.parentNode !== parent;
          const overlayRemoved = removed.includes(overlay) && overlay.parentNode !== parent;
          if(axisRemoved || overlayRemoved){
            observer?.disconnect?.();
            removalObserver?.disconnect?.();
            overlay.remove();
            axisElement.__axisControlOverlay = null;
            return;
          }
        }
      });
      removalObserver.observe(parent, { childList: true });
    }
    const overlayInfo = {
      element: overlay,
      observer,
      removalObserver,
      padding,
      meta: bounds
    };
    axisElement.__axisControlOverlay = overlayInfo;
    scheduleAxisOverlayFront(axisElement, overlayInfo);
    logDebug('axis overlay ensured',{ inflate: bounds ? bounds.inflate : null, reused: reusedCachedOverlay });
    return overlayInfo;
  }

  function closePanel(reason){
    if(!panelEl){ return; }
    finishThicknessDrag?.({ commit: true, reason: reason || 'panel-close' });
    if(panelRefreshFrame){
      if(typeof global.cancelAnimationFrame === 'function'){
        global.cancelAnimationFrame(panelRefreshFrame);
      }else{
        global.clearTimeout(panelRefreshFrame);
      }
      panelRefreshFrame = 0;
    }
    if(typeof stylePickerCleanup === 'function'){
      try{ stylePickerCleanup(); }catch(err){}
      stylePickerCleanup = null;
    }
    closeNotationMenu(reason || 'panel-close');
    panelEl.hidden = true;
    panelEl.dataset.open = '0';
    if(activeHost){
      updateAxisSectionActiveState(activeHost, false);
      activeHost.classList.remove('font-toolbar-host--axis');
      const fontPanel = activeHost.querySelector('.font-controls-panel');
      const additionalLinePanel = activeHost.querySelector('.additional-line-controls-panel');
      const significancePanel = activeHost.querySelector('.significance-controls-panel');
      const dendrogramPanel = activeHost.querySelector('.dendrogram-controls-panel');
      const gridPanel = activeHost.querySelector('.grid-controls-panel');
      const hasEmbeddedForm = !!activeHost.querySelector('.workspace-toolbar__form, .box-point-controls, [data-point-controls=\"1\"]');
      const additionalLineOpen = !!(additionalLinePanel && additionalLinePanel !== panelEl && additionalLinePanel.dataset.open === '1');
      if((!fontPanel || fontPanel.dataset.open !== '1')
        && (!significancePanel || significancePanel.dataset.open !== '1')
        && (!dendrogramPanel || dendrogramPanel.dataset.open !== '1')
        && (!gridPanel || gridPanel.dataset.open !== '1')
        && !additionalLineOpen
        && !hasEmbeddedForm){
        hideToolbarHost(activeHost);
      }
    }
    try {
      const editHighlight = Shared.editHighlight;
      if(editHighlight && typeof editHighlight.clearAxis === 'function'){
        editHighlight.clearAxis(reason || 'close');
        logDebug('axis highlight cleared via close', { reason });
      }
    } catch(highlightErr){
      console.error('axisControls closePanel highlight error', highlightErr);
    }
    logDebug('panel closed',{ reason });
    resetAxisLengthWheelInteraction();
    disposeAxisPreferences();
    clearAdditionalTickRows();
    activeConfig = null;
    activeHost = null;
  }

  function openPanel(config){
    ensurePanel();
    if(!panelEl){ return; }
    // Close any existing font/per-component FORMAT controls to avoid mixed UI
    try{
      if(Shared && typeof Shared.hideAllFormatControls === 'function'){
        try{ Shared.hideAllFormatControls({ force: true }); }catch(e){}
      }
    }catch(e){}
    // Also ensure component hosts are hidden and cleaned again before we attach
    try{
      if(Shared && typeof Shared.hideComponentHosts === 'function'){
        try{ Shared.hideComponentHosts(); }catch(e){}
      }
    }catch(e){}
    // (axis panel will open after hiding other FORMAT controls)
    activeConfig = config;
    additionalTicksConfigExpanded = false;
    brokenAxisConfigExpanded = false;
    const host = resolveToolbarHost(config.scopeId);
    if(host){
      Shared.getWorkspaceToolbarApi().mountPanels(host, [panelEl]);
      clearHostSizing(host);
      showToolbarHost(host, 'font-toolbar-host--axis', resolveAxisControlsTabId(config));
      updateAxisSectionActiveState(host, true);
      activeHost = host;
    } else {
      activeHost = null;
      logDebug('host unavailable for open',{ scopeId: config.scopeId });
    }
    updatePanelInputs(config);
    setAdditionalTicksConfigExpanded(false);
    setBrokenAxisConfigExpanded(false);
    panelEl.hidden = false;
    panelEl.dataset.open = '1';
    logDebug('panel opened',{ axis: config.axis, scopeId: config.scopeId });
  }

  function resolveAxisResizeTarget(axisElement, config){
    if(config){
      if(typeof config.getResizeTarget === 'function'){
        try{
          const targetFromCallback = config.getResizeTarget(config);
          if(targetFromCallback){
            return targetFromCallback;
          }
        }catch(err){
          logDebug('axis resize target callback failed',{
            axis: config.axis || null,
            scopeId: config.scopeId || null,
            error: err && err.message
          });
        }
      }
      if(config.resizeTarget){
        return config.resizeTarget;
      }
    }
    const svg = axisElement && axisElement.ownerSVGElement ? axisElement.ownerSVGElement : null;
    if(svg && typeof svg.closest === 'function'){
      const svgBox = svg.closest('.svgbox');
      if(svgBox){
        return svgBox;
      }
      const graphScope = svg.closest('.graph-and-options, .graph-panel, .workspace-page');
      if(graphScope && typeof graphScope.querySelector === 'function'){
        const fallbackBox = graphScope.querySelector('.svgbox');
        if(fallbackBox){
          return fallbackBox;
        }
      }
    }
    if(svg && svg.parentElement){
      const parent = svg.parentElement;
      if(parent.classList && parent.classList.contains('svgbox')){
        return parent;
      }
      if(typeof parent.querySelector === 'function'){
        const nested = parent.querySelector('.svgbox');
        if(nested){
          return nested;
        }
      }
    }
    return null;
  }

  // The resizer accepts canonical pixels. Screen measurements include the
  // owner's display zoom and must cross this boundary before toolbar editing.
  function resolveAxisDisplayZoom(target){
    return sanitizeAxisLengthValue(target?.__sharedResizableBoxApi?.getZoomLevel?.()) || 1;
  }

  function resolveResizeTargetGraphSize(target){
    if(!target) return null;
    const width = sanitizeAxisLengthValue(target.dataset?.resizerBaseWidth);
    const height = sanitizeAxisLengthValue(target.dataset?.resizerBaseHeight);
    if(width != null && height != null) return { width, height };
    const rect = target.getBoundingClientRect?.();
    const zoom = resolveAxisDisplayZoom(target);
    const measuredWidth = sanitizeAxisLengthValue(rect?.width);
    const measuredHeight = sanitizeAxisLengthValue(rect?.height);
    return measuredWidth != null && measuredHeight != null
      ? { width: measuredWidth / zoom, height: measuredHeight / zoom }
      : null;
  }

  function resolveAxisCanonicalLength(axisElement, axis, target){
    const svg = axisElement?.ownerSVGElement;
    const rootMatrix = svg?.getCTM?.();
    const axisMatrix = axisElement?.getCTM?.();
    if(rootMatrix && axisMatrix){
      const isLine = String(axisElement.localName).toLowerCase() === 'line';
      let dx;
      let dy;
      if(isLine){
        dx = Number(axisElement.getAttribute('x2')) - Number(axisElement.getAttribute('x1'));
        dy = Number(axisElement.getAttribute('y2')) - Number(axisElement.getAttribute('y1'));
        // Ordinary Cartesian axes already have exact coordinates in the root
        // SVG's user space. Independently quantized browser CTMs need not
        // cancel at fractional display zoom (notably in Firefox).
        let node = axisElement;
        while(node && node !== svg){
          const style = global.getComputedStyle?.(node);
          const hasTransform = node.hasAttribute('transform')
            || [style?.transform, style?.scale, style?.rotate, style?.offsetPath]
              .some(value => value && value !== 'none');
          if(hasTransform) break;
          node = node.parentElement;
        }
        if(node === svg) return sanitizeAxisLengthValue(Math.hypot(dx, dy));
      }else{
        const bounds = axisElement.getBBox();
        dx = axis === 'y' ? 0 : bounds.width;
        dy = axis === 'y' ? bounds.height : 0;
      }
      // Remove the SVG viewport transform as well as display magnification.
      // Nested renderer transforms still belong to the exported geometry.
      const matrix = rootMatrix.inverse().multiply(axisMatrix);
      return sanitizeAxisLengthValue(Math.hypot(matrix.a * dx + matrix.c * dy, matrix.b * dx + matrix.d * dy));
    }
    const displayedLength = resolveAxisDisplayLength(axisElement, axis);
    return displayedLength == null ? null : displayedLength / resolveAxisDisplayZoom(target);
  }

  function resolveAxisDisplayLength(axisElement, axis){
    if(!axisElement){
      return null;
    }
    const axisKey = axis === 'y' ? 'y' : 'x';
    const explicitAxisLine = axisElement.getAttribute?.('data-axis-line') === '1'
      && axisElement.getAttribute?.('data-axis-key') === axisKey;
    const elementName = String(axisElement.localName || axisElement.tagName || '').toLowerCase();
    const hasLineCoordinates = elementName === 'line'
      && ['x1', 'y1', 'x2', 'y2'].every(name => Number.isFinite(Number(axisElement.getAttribute?.(name))));
    if(!explicitAxisLine || !hasLineCoordinates){
      try{
        const rect = typeof axisElement.getBoundingClientRect === 'function'
          ? axisElement.getBoundingClientRect()
          : null;
        const rectLength = sanitizeAxisLengthValue(axisKey === 'y' ? rect && rect.height : rect && rect.width);
        if(rectLength != null && rectLength > 0){
          return rectLength;
        }
      }catch(err){
        logDebug('axis display length from rect failed', {
          axis: axisKey,
          error: err && err.message
        });
      }
      try{
        const bbox = typeof axisElement.getBBox === 'function' ? axisElement.getBBox() : null;
        const bboxLength = sanitizeAxisLengthValue(axisKey === 'y' ? bbox && bbox.height : bbox && bbox.width);
        if(bboxLength != null && bboxLength > 0){
          return bboxLength;
        }
      }catch(err){
        logDebug('axis display length from bbox failed', {
          axis: axisKey,
          error: err && err.message
        });
      }
    }
    try{
      const x1 = Number(axisElement.getAttribute && axisElement.getAttribute('x1'));
      const x2 = Number(axisElement.getAttribute && axisElement.getAttribute('x2'));
      const y1 = Number(axisElement.getAttribute && axisElement.getAttribute('y1'));
      const y2 = Number(axisElement.getAttribute && axisElement.getAttribute('y2'));
      const rawLength = explicitAxisLine
        ? Math.hypot(x2 - x1, y2 - y1)
        : axisKey === 'y'
        ? (Number.isFinite(y1) && Number.isFinite(y2) ? Math.abs(y2 - y1) : NaN)
        : (Number.isFinite(x1) && Number.isFinite(x2) ? Math.abs(x2 - x1) : NaN);
      if(!Number.isFinite(rawLength) || rawLength <= 0){
        return null;
      }
      const svg = axisElement.ownerSVGElement || null;
      if(!svg || typeof svg.getBoundingClientRect !== 'function'){
        return rawLength;
      }
      const svgRect = svg.getBoundingClientRect();
      const vb = (svg.getAttribute && svg.getAttribute('viewBox')) ? String(svg.getAttribute('viewBox')).trim().split(/\s+/).map(Number) : null;
      const vbWidth = vb && vb.length >= 4 ? sanitizeAxisLengthValue(vb[2]) : null;
      const vbHeight = vb && vb.length >= 4 ? sanitizeAxisLengthValue(vb[3]) : null;
      if(explicitAxisLine){
        const scaleX = (sanitizeAxisLengthValue(svgRect?.width) || 0) / (vbWidth || 0);
        const scaleY = (sanitizeAxisLengthValue(svgRect?.height) || 0) / (vbHeight || 0);
        const preserveAspectRatio = String(svg.getAttribute?.('preserveAspectRatio') || 'xMidYMid meet').trim();
        const uniformScale = preserveAspectRatio !== 'none' ? Math.min(scaleX, scaleY) : null;
        const projectedLength = uniformScale && uniformScale > 0
          ? Math.hypot(x2 - x1, y2 - y1) * uniformScale
          : Math.hypot((x2 - x1) * scaleX, (y2 - y1) * scaleY);
        if(Number.isFinite(projectedLength) && projectedLength > 0){
          return projectedLength;
        }
      }
      const scale = axisKey === 'y'
        ? ((sanitizeAxisLengthValue(svgRect && svgRect.height) || 0) / (vbHeight || 0))
        : ((sanitizeAxisLengthValue(svgRect && svgRect.width) || 0) / (vbWidth || 0));
      return Number.isFinite(scale) && scale > 0 ? rawLength * scale : rawLength;
    }catch(err){
      logDebug('axis display length from geometry failed', {
        axis: axisKey,
        error: err && err.message
      });
    }
    return null;
  }

  function resolveAxisControlElementFromTarget(target, axis, options = {}){
    if(!target || typeof target.querySelectorAll !== 'function'){
      return null;
    }
    const axisKey = axis === 'y' ? 'y' : 'x';
    const explicit = target.querySelector(`*[data-axis-line="1"][data-axis-key="${axisKey}"]`);
    if(explicit){
      return explicit;
    }
    const semanticElements = Array.from(target.querySelectorAll(
      `*[data-axis-control="1"][data-axis-key="${axisKey}"]`
    )).filter(element => element?.dataset?.axisHitTarget !== '1');
    if(semanticElements.length){
      const measured = semanticElements.map(element => ({
        element,
        length: resolveAxisDisplayLength(element, axisKey)
      })).filter(entry => Number.isFinite(entry.length) && entry.length > 0);
      if(measured.length){
        measured.sort((a, b) => b.length - a.length);
        return measured[0].element;
      }
      return semanticElements[0];
    }
    const selector = options.includeUnregistered === true
      ? 'svg:not(.resizer-options-icon) line'
      : 'line[data-axis-control="1"]';
    const lines = Array.from(target.querySelectorAll(selector));
    if(!lines.length){
      return null;
    }
    const scored = lines.map(line => {
      const x1 = Number(line.getAttribute && line.getAttribute('x1'));
      const x2 = Number(line.getAttribute && line.getAttribute('x2'));
      const y1 = Number(line.getAttribute && line.getAttribute('y1'));
      const y2 = Number(line.getAttribute && line.getAttribute('y2'));
      const dx = Number.isFinite(x1) && Number.isFinite(x2) ? Math.abs(x2 - x1) : NaN;
      const dy = Number.isFinite(y1) && Number.isFinite(y2) ? Math.abs(y2 - y1) : NaN;
      return { line, dx, dy };
    }).filter(entry => Number.isFinite(entry.dx) && Number.isFinite(entry.dy));
    if(!scored.length){
      return null;
    }
    if(axisKey === 'y'){
      return scored
        .filter(entry => entry.dx <= Math.max(2, entry.dy * 0.05))
        .sort((a, b) => b.dy - a.dy)[0]?.line || null;
    }
    return scored
      .filter(entry => entry.dy <= Math.max(2, entry.dx * 0.05))
      .sort((a, b) => b.dx - a.dx)[0]?.line || null;
  }

  function computeAxisLengthResizeRequest(options = {}){
    const axisKey = options.axis === 'y' ? 'y' : 'x';
    const requestedLength = sanitizeAxisLengthValue(options.requestedLength);
    const currentAxisLength = sanitizeAxisLengthValue(options.currentAxisLength);
    const currentSize = sanitizeGraphSizeSnapshot(options.currentSize);
    if(requestedLength == null || currentAxisLength == null || !currentSize){
      return null;
    }

    if(options.preserveProportions === true){
      // Proportional axis-length editing is a scale operation, not an additive
      // one. `frame += axisError` assumes one frame pixel always changes the
      // rendered axis by one pixel. Metric plots such as PCA can have a much
      // steeper response, which makes additive refinement overshoot/oscillate.
      const currentBasis = sanitizeAxisLengthValue(axisKey === 'y' ? currentSize.height : currentSize.width);
      if(currentBasis == null){
        return null;
      }
      const previousBasis = sanitizeAxisLengthValue(options.previousSample?.basis);
      const previousLength = sanitizeAxisLengthValue(options.previousSample?.length);
      const basisDelta = previousBasis == null ? NaN : currentBasis - previousBasis;
      const lengthDelta = previousLength == null ? NaN : currentAxisLength - previousLength;
      const measuredSensitivity = Number.isFinite(basisDelta) && Math.abs(basisDelta) > 0.25
        && Number.isFinite(lengthDelta)
        ? lengthDelta / basisDelta
        : NaN;
      const scaledTargetBasis = currentBasis * (requestedLength / currentAxisLength);
      const sensitivityTargetBasis = Number.isFinite(measuredSensitivity) && measuredSensitivity > 0.01
        ? currentBasis + ((requestedLength - currentAxisLength) / measuredSensitivity)
        : NaN;
      const targetBasis = Number.isFinite(sensitivityTargetBasis) && sensitivityTargetBasis > 0
        ? sensitivityTargetBasis
        : scaledTargetBasis;
      const scale = targetBasis / currentBasis;
      if(!Number.isFinite(scale) || scale <= 0){
        return null;
      }
      return {
        axis: 'both',
        width: Math.max(1, currentSize.width * scale),
        height: Math.max(1, currentSize.height * scale),
        scale,
        sensitivity: Number.isFinite(measuredSensitivity) ? measuredSensitivity : null
      };
    }

    const currentBasis = sanitizeAxisLengthValue(axisKey === 'y' ? currentSize.height : currentSize.width);
    if(currentBasis == null){
      return null;
    }
    const requestedOffset = options.axisBasisOffsetPx === null
      || options.axisBasisOffsetPx === undefined
      || options.axisBasisOffsetPx === ''
      ? null
      : Number(options.axisBasisOffsetPx);
    const currentOffset = Math.max(0, currentBasis - currentAxisLength);
    const axisOffset = requestedOffset != null && Number.isFinite(requestedOffset) && requestedOffset >= 0
      ? requestedOffset
      : currentOffset;
    const nextBasis = requestedLength + axisOffset;
    return {
      axis: axisKey,
      width: axisKey === 'x' ? nextBasis : undefined,
      height: axisKey === 'y' ? nextBasis : undefined,
      scale: null
    };
  }

  function resolveAxisLengthBoundsFromTarget(target, axis){
    const api = target && target.__sharedResizableBoxApi;
    if(!api || typeof api.getState !== 'function'){
      return null;
    }
    try{
      const state = api.getState();
      if(!state || typeof state !== 'object'){
        return null;
      }
      if(axis === 'y'){
        return {
          min: sanitizeAxisLengthValue(state.minHeight),
          max: sanitizeAxisLengthValue(state.maxHeight),
          step: 1
        };
      }
      return {
        min: sanitizeAxisLengthValue(state.minWidth),
        max: sanitizeAxisLengthValue(state.maxWidth),
        step: 1
      };
    }catch(err){
      logDebug('axis length bounds from target failed',{
        axis,
        error: err && err.message
      });
      return null;
    }
  }

  function registerAxisElement(element, config){
    if(!element || !config){ return false; }
    const axisKey = config.axis === 'y' ? 'y' : 'x';
    const axisSegment = config.axisSegment ?? config.segmentId ?? config.segment ?? element.dataset?.axisSegment ?? null;
    element.dataset.axisControl = '1';
    element.dataset.axisKey = axisKey;
    if(axisSegment != null && String(axisSegment).trim()){
      element.dataset.axisSegment = String(axisSegment);
    }else{
      delete element.dataset.axisSegment;
    }
    if(config.scopeId){ element.dataset.axisScope = String(config.scopeId); }
    else{ delete element.dataset.axisScope; }
    if(config.tabId){ element.dataset.axisTabId = String(config.tabId); }
    else{ delete element.dataset.axisTabId; }
    try{
      const bounds = typeof config.getAxisBounds === 'function' ? config.getAxisBounds() : null;
      const min = Number(bounds?.min);
      const max = Number(bounds?.max);
      if(Number.isFinite(min) && Number.isFinite(max) && max > min){
        element.dataset.axisBoundMin = String(min);
        element.dataset.axisBoundMax = String(max);
      }else{
        delete element.dataset.axisBoundMin;
        delete element.dataset.axisBoundMax;
      }
    }catch(_err){}
    try{
      const interval = typeof config.getEffectiveTickInterval === 'function' ? Number(config.getEffectiveTickInterval()) : NaN;
      if(Number.isFinite(interval) && interval > 0){
        element.dataset.axisEffectiveTickInterval = String(interval);
      }else{
        delete element.dataset.axisEffectiveTickInterval;
      }
    }catch(_err){}
    element.style.cursor = 'pointer';

    const previousBinding = element.__graphitixAxisControlBinding || null;
    if(previousBinding?.handler){
      element.removeEventListener('click', previousBinding.handler);
    }
    if(previousBinding?.overlay && previousBinding?.handler){
      previousBinding.overlay.removeEventListener?.('click', previousBinding.handler);
    }

    const overlayInfo = ensureAxisOverlay(element);
    if(overlayInfo?.element?.dataset){
      overlayInfo.element.dataset.axisKey = axisKey;
      if(axisSegment != null && String(axisSegment).trim()){
        overlayInfo.element.dataset.axisSegment = String(axisSegment);
      }else{
        delete overlayInfo.element.dataset.axisSegment;
      }
      if(config.scopeId){ overlayInfo.element.dataset.axisScope = String(config.scopeId); }
      else{ delete overlayInfo.element.dataset.axisScope; }
      if(config.tabId){ overlayInfo.element.dataset.axisTabId = String(config.tabId); }
      else{ delete overlayInfo.element.dataset.axisTabId; }
    }
    const handler = evt => {
      evt.preventDefault();
      evt.stopPropagation();
      logDebug('axis clicked',{ axis: config.axis, scopeId: config.scopeId });
      try {
        const editHighlight = Shared.editHighlight;
        if(editHighlight && typeof editHighlight.highlightAxis === 'function'){
          editHighlight.highlightAxis(element, { overlay: overlayInfo ? overlayInfo.element : null });
          logDebug('axis highlight requested',{ axis: config.axis, scopeId: config.scopeId });
        }
      } catch(highlightErr){
        console.error('axisControls registerAxisElement highlight error', highlightErr);
      }
      let cachedResizeTarget = null;
      const resolveResizeTarget = () => {
        const target = resolveAxisResizeTarget(element, config);
        if(target){
          cachedResizeTarget = target;
          return target;
        }
        return cachedResizeTarget;
      };
      const fallbackGetAxisLength = axisName => {
        const axisKey = axisName === 'y' ? 'y' : 'x';
        const target = resolveResizeTarget();
        const currentAxisElement = resolveAxisControlElementFromTarget(target, axisKey) || element;
        const axisLength = resolveAxisCanonicalLength(currentAxisElement, axisKey, target);
        if(axisLength != null){
          return axisLength;
        }
        const size = resolveResizeTargetGraphSize(target);
        if(!size){
          return null;
        }
        return axisKey === 'y' ? size.height : size.width;
      };
      const fallbackGetAxisLengthBounds = axisName => {
        const axisKey = axisName === 'y' ? 'y' : 'x';
        const target = resolveResizeTarget();
        const bounds = resolveAxisLengthBoundsFromTarget(target, axisName);
        if(!bounds){
          return null;
        }
        const currentAxisElement = resolveAxisControlElementFromTarget(target, axisKey) || element;
        const size = resolveResizeTargetGraphSize(target);
        const axisLength = resolveAxisCanonicalLength(currentAxisElement, axisKey, target);
        const basis = size ? sanitizeAxisLengthValue(axisKey === 'y' ? size.height : size.width) : null;
        const axisOffset = (axisLength != null && basis != null) ? Math.max(0, basis - axisLength) : 0;
        const min = sanitizeAxisLengthValue(bounds.min);
        const max = sanitizeAxisLengthValue(bounds.max);
        const step = sanitizeAxisLengthValue(bounds.step);
        return {
          min: min == null ? null : Math.max(1, min - axisOffset),
          max: max == null ? null : Math.max(1, max - axisOffset),
          step: step == null ? 1 : Math.max(1, step)
        };
      };
      const fallbackGetGraphSize = () => {
        const target = resolveResizeTarget();
        return resolveResizeTargetGraphSize(target);
      };
      const fallbackOnAxisLengthChange = (valuePx, axisName, options = {}) => {
        const numericLength = sanitizeAxisLengthValue(valuePx);
        if(numericLength == null){
          return null;
        }
        const target = resolveResizeTarget();
        if(!target || typeof Shared.applyResizableBoxSize !== 'function'){
          logDebug('axis length apply skipped', {
            axis: axisName,
            scopeId: config.scopeId || null,
            hasTarget: !!target,
            hasHelper: typeof Shared.applyResizableBoxSize === 'function'
          });
          return null;
        }
        const axisKey = axisName === 'y' ? 'y' : 'x';
        const generationToken = nextAxisLengthGeneration(config, target, axisKey);
        const currentAxisElement = resolveAxisControlElementFromTarget(target, axisKey) || element;
        const currentSize = resolveResizeTargetGraphSize(target);
        const currentAxisLength = resolveAxisCanonicalLength(currentAxisElement, axisKey, target);
        const resizePlan = computeAxisLengthResizeRequest({
          axis: axisKey,
          requestedLength: numericLength,
          currentAxisLength,
          currentSize,
          preserveProportions: options.preserveProportions === true,
          axisBasisOffsetPx: options.axisBasisOffsetPx
        });
        if(!resizePlan){
          return null;
        }
        const initialBasis = currentSize
          ? sanitizeAxisLengthValue(axisKey === 'y' ? currentSize.height : currentSize.width)
          : null;
        const initialSample = initialBasis != null && currentAxisLength != null
          ? { basis: initialBasis, length: currentAxisLength }
          : null;
        const request = {
          axis: resizePlan.axis,
          width: resizePlan.width,
          height: resizePlan.height,
          reason: options.reason || `axis-length-${axisKey}`,
          updateDefaults: false,
          updateAspectRatio: false,
          preserveAspectLock: true,
          forceExact: true,
          simulateAspectLock: options.preserveProportions === true,
          resizePhase: options.refine === false ? 'move' : 'programmatic'
        };
        logDebug('axis length apply request', {
          axis: axisKey,
          scopeId: config.scopeId || null,
          currentAxisLength,
          currentSize,
          requestedAxisLength: numericLength,
          proportionalScale: resizePlan.scale,
          request
        });
        const firstApply = Shared.applyResizableBoxSize(target, request);
        if(options.refine === false){
          return firstApply;
        }
        const scheduledTabId = resolveAxisControlsTabId({ ...(config || {}), target });
        const isCurrent = () => isAxisLengthGenerationCurrent(generationToken)
          && options.settlement?.isCurrent() !== false;
        const finish = () => options.settlement?.finish();
        const runRefine = (pass = 0, previousSample = null) => {
          if(!scheduledTabId || !generationToken || !isCurrent()){
            return;
          }
          scheduleAxisControlFrame({ ...(config || {}), tabId: scheduledTabId }, target, `${options.reason || `axis-length-${axisKey}`}-refine-frame`, () => {
            if(!isCurrent()){
              return;
            }
            scheduleAxisControlTimeout({ ...(config || {}), tabId: scheduledTabId }, target, `${options.reason || `axis-length-${axisKey}`}-refine-delay`, async () => {
              if(!isCurrent()){
                return;
              }
              const componentKey = resolveAxisControlsComponentKey(config, target);
              const component = global.Components?.[componentKey];
              if(typeof component?.awaitReadyForSnapshot === 'function'){
                // A requested frame size is published before its SVG. Refine
                // only after the owning renderer has committed that frame.
                const ready = await component.awaitReadyForSnapshot({
                  tabId: scheduledTabId,
                  componentKey,
                  reason: 'axis-length-refinement'
                });
                if(ready?.ok === false || !isCurrent()
                  || resolveAxisControlsActiveTabId() !== scheduledTabId){
                  return;
                }
              }
              const latestTarget = resolveResizeTarget();
              if(!latestTarget || latestTarget.isConnected === false || typeof Shared.applyResizableBoxSize !== 'function'){
                return;
              }
              const latestTabId = resolveAxisControlsTabId({ ...(config || {}), target: latestTarget });
              if(latestTabId && latestTabId !== scheduledTabId){
                return;
              }
              const latestSize = resolveResizeTargetGraphSize(latestTarget);
              if(!latestSize){
                finish();
                return;
              }
              const latestAxisElement = resolveAxisControlElementFromTarget(latestTarget, axisKey);
              const measuredLength = resolveAxisCanonicalLength(latestAxisElement, axisKey, latestTarget);
              const latestBasis = sanitizeAxisLengthValue(axisKey === 'y' ? latestSize.height : latestSize.width);
              if(measuredLength == null || latestBasis == null){
                finish();
                return;
              }
              const delta = numericLength - measuredLength;
              if(Math.abs(delta) < 0.25 || pass >= 6){
                finish();
                syncPanelInputsFromConfig(config);
                return;
              }
              const refinePlan = computeAxisLengthResizeRequest({
                axis: axisKey,
                requestedLength: numericLength,
                currentAxisLength: measuredLength,
                currentSize: latestSize,
                preserveProportions: options.preserveProportions === true,
                previousSample
              });
              if(!refinePlan){
                finish();
                return;
              }
              const refineRequest = {
                axis: refinePlan.axis,
                width: refinePlan.width,
                height: refinePlan.height,
                reason: `${options.reason || `axis-length-${axisKey}`}-refine`,
                updateDefaults: false,
                updateAspectRatio: false,
                preserveAspectLock: true,
                forceExact: true,
                simulateAspectLock: options.preserveProportions === true
              };
              logDebug('axis length refine request', {
                axis: axisKey,
                scopeId: config.scopeId || null,
                tabId: scheduledTabId,
                generation: generationToken.generation,
                requestedAxisLength: numericLength,
                measuredLength,
                delta,
                proportionalScale: refinePlan.scale,
                measuredSensitivity: refinePlan.sensitivity,
                refineRequest
              });
              Shared.applyResizableBoxSize(latestTarget, refineRequest);
              runRefine(pass + 1, { basis: latestBasis, length: measuredLength });
            }, 90);
          });
        };
        runRefine(0, initialSample);
        return firstApply;
      };
      const fallbackOnGraphSizeChange = (nextSize, axisName, options = {}) => {
        const safeSize = sanitizeGraphSizeSnapshot(nextSize);
        if(!safeSize){
          return null;
        }
        const target = resolveResizeTarget();
        if(!target || typeof Shared.applyResizableBoxSize !== 'function'){
          return null;
        }
        return Shared.applyResizableBoxSize(target, {
          axis: 'both',
          width: safeSize.width,
          height: safeSize.height,
          reason: options.reason || `axis-size-${axisName || 'both'}`,
          updateDefaults: false,
          updateAspectRatio: false,
          preserveAspectLock: true,
          forceExact: true
        });
      };
      const openConfig = {
        target: element,
        tabId: resolveAxisControlsTabId({ ...config, target: element }),
        componentKey: resolveAxisControlsComponentKey(config, element),
        axis: config.axis,
        scopeId: config.scopeId,
        getTickInterval: config.getTickInterval,
        getEffectiveTickInterval: config.getEffectiveTickInterval,
        getTickLengthReference: config.getTickLengthReference,
        onTickLengthReferenceChange: config.onTickLengthReferenceChange,
        getMajorTickLength: config.getMajorTickLength,
        onMajorTickLengthChange: config.onMajorTickLengthChange,
        majorTickLengthPrepared: config.majorTickLengthPrepared,
        getTickLabelAngle: config.getTickLabelAngle,
        onTickLabelAngleChange: config.onTickLabelAngleChange,
        isTickLabelAngleSupported: config.isTickLabelAngleSupported,
        isMajorTickLengthSupported: config.isMajorTickLengthSupported,
        majorTickLengthPlaceholder: config.majorTickLengthPlaceholder,
        getThickness: config.getThickness,
        getColor: config.getColor,
        isTickIntervalEnabled: config.isTickIntervalEnabled,
        getTickIntervalDisabledMessage: config.getTickIntervalDisabledMessage,
        tickIntervalDisabledMessage: config.tickIntervalDisabledMessage,
        tickPlaceholder: config.tickPlaceholder,
        onTickIntervalChange: config.onTickIntervalChange,
        getTickOrigin: config.getTickOrigin,
        onTickOriginChange: config.onTickOriginChange,
        getTickOriginPolicy: config.getTickOriginPolicy,
        onTickOriginPolicyChange: config.onTickOriginPolicyChange,
        isTickOriginSupported: config.isTickOriginSupported,
        getDatasetSpacing: config.getDatasetSpacing,
        onDatasetSpacingChange: config.onDatasetSpacingChange,
        isDatasetSpacingSupported: config.isDatasetSpacingSupported,
        datasetSpacingLabel: config.datasetSpacingLabel,
        datasetSpacingMin: config.datasetSpacingMin,
        datasetSpacingMax: config.datasetSpacingMax,
        datasetSpacingStep: config.datasetSpacingStep,
        datasetSpacingPlaceholder: config.datasetSpacingPlaceholder,
        getMinorTicksEnabled: config.getMinorTicksEnabled,
        onMinorTicksChange: config.onMinorTicksChange,
        isMinorTicksSupported: config.isMinorTicksSupported,
        getMinorTickSubdivisions: config.getMinorTickSubdivisions,
        onMinorTickSubdivisionsChange: config.onMinorTickSubdivisionsChange,
        getMinorTickLengthPercent: config.getMinorTickLengthPercent,
        onMinorTickLengthPercentChange: config.onMinorTickLengthPercentChange,
        getMinorTickStroke: config.getMinorTickStroke,
        onMinorTickStrokeChange: config.onMinorTickStrokeChange,
        getMinorTickExtent: config.getMinorTickExtent,
        onMinorTickExtentChange: config.onMinorTickExtentChange,
        getMinorTickSpacing: config.getMinorTickSpacing,
        onMinorTickSpacingChange: config.onMinorTickSpacingChange,
        thicknessMin: config.thicknessMin,
        thicknessMinimumMessage: config.thicknessMinimumMessage,
        onThicknessChange: config.onThicknessChange,
        // Owner-scoped history is separate from the active mounted control callback.
        applyThicknessSnapshot: config.applyThicknessSnapshot,
        onColorChange: config.onColorChange,
        getNotationMode: config.getNotationMode,
        onNotationChange: config.onNotationChange,
        isNotationSupported: config.isNotationSupported,
        getResizeTarget: config.getResizeTarget || resolveResizeTarget,
        usesSharedGraphFrame: !config.onAxisLengthChange && !config.onGraphSizeChange
          && typeof resolveResizeTarget()?.__sharedResizableBoxApi?.captureFrameHistory === 'function',
        getAxisLength: config.getAxisLength || fallbackGetAxisLength,
        onAxisLengthChange: config.onAxisLengthChange || fallbackOnAxisLengthChange,
        getAxisLengthBounds: config.getAxisLengthBounds || fallbackGetAxisLengthBounds,
        isAxisLengthSupported: config.isAxisLengthSupported || (() => {
          if(typeof config.getAxisLength === 'function' && typeof config.onAxisLengthChange === 'function'){
            return true;
          }
          const target = resolveResizeTarget();
          return !!(target && target.__sharedResizableBoxApi && typeof Shared.applyResizableBoxSize === 'function');
        }),
        isAxisLengthProportionLocked: config.isAxisLengthProportionLocked,
        axisLengthProportionLocked: config.axisLengthProportionLocked === true,
        getGraphSize: config.getGraphSize || fallbackGetGraphSize,
        onGraphSizeChange: config.onGraphSizeChange || fallbackOnGraphSizeChange,
        isAdditionalTicksSupported: config.isAdditionalTicksSupported,
        isCategoricalSeparatorsSupported: config.isCategoricalSeparatorsSupported,
        getCategoricalCategories: config.getCategoricalCategories,
        getCategoricalSeparators: config.getCategoricalSeparators,
        onCategoricalSeparatorsChange: config.onCategoricalSeparatorsChange,
        applyCategoricalSeparatorsSnapshot: config.onCategoricalSeparatorsChange,
        getAdditionalTicks: config.getAdditionalTicks,
        getEquationLines: config.getEquationLines,
        areEquationLinesSupported: config.areEquationLinesSupported,
        onEquationLinesChange: config.onEquationLinesChange,
        // Unlike a mounted control event, history targets its captured owner even when inactive.
        applyEquationLinesSnapshot: config.onEquationLinesChange,
        onAdditionalTickChange: config.onAdditionalTickChange,
        onAdditionalTickAdd: config.onAdditionalTickAdd,
        onAdditionalTickRemove: config.onAdditionalTickRemove
      };
      if(typeof config.getAxisBounds === 'function'){
        openConfig.getAxisBounds = config.getAxisBounds;
      }else{
        if(config.axisMin !== undefined){
          openConfig.axisMin = config.axisMin;
        }
        if(config.axisMax !== undefined){
          openConfig.axisMax = config.axisMax;
        }
      }
      if(typeof config.getBrokenAxisState==='function'&&typeof config.onBrokenAxisStateChange==='function'){
        openConfig.getBrokenAxisState=config.getBrokenAxisState;
        openConfig.onBrokenAxisStateChange=config.onBrokenAxisStateChange;
        openConfig.applyBrokenAxisSnapshot=config.onBrokenAxisStateChange;
      }
      const ownerTabId = normalizeAxisControlsTabId(openConfig.tabId);
      Object.keys(openConfig).forEach(key => {
        if(!/^(get|is|on)/.test(key) || typeof openConfig[key] !== 'function'){
          return;
        }
        const callback = openConfig[key];
        openConfig[key] = (...args) => {
          const activeTabId = resolveAxisControlsActiveTabId();
          if(ownerTabId && activeTabId && ownerTabId !== activeTabId){
            return undefined;
          }
          return callback(...args);
        };
      });
      openPanel(openConfig);
    };
    const bindClickTarget = (target, isOverlay = false) => {
      if(!target){ return; }
      const previousTargetBinding = target.__graphitixAxisControlBinding || null;
      if(previousTargetBinding?.handler){
        target.removeEventListener('click', previousTargetBinding.handler);
      }
      target.addEventListener('click', handler);
      target.__graphitixAxisControlBinding = {
        handler,
        overlay: isOverlay ? null : (overlayInfo?.element || null),
        axis: axisKey,
        scopeId: config.scopeId || null
      };
    };
    bindClickTarget(element);
    if(overlayInfo){
      bindClickTarget(overlayInfo.element, true);
    }
    logDebug('axis element registered',{ axis: config.axis, scopeId: config.scopeId, overlay: overlayInfo ? overlayInfo.meta : null });
    return true;
  }

  function inferAxisKeyFromElement(element){
    const explicit = String(element?.dataset?.axisKey || '').trim().toLowerCase();
    if(explicit === 'x' || explicit === 'y'){
      return explicit;
    }
    const x1 = Number(element?.getAttribute?.('x1'));
    const x2 = Number(element?.getAttribute?.('x2'));
    const y1 = Number(element?.getAttribute?.('y1'));
    const y2 = Number(element?.getAttribute?.('y2'));
    if([x1, x2, y1, y2].every(Number.isFinite)){
      const dx = Math.abs(x2 - x1);
      const dy = Math.abs(y2 - y1);
      if(dx > dy){ return 'x'; }
      if(dy > dx){ return 'y'; }
    }
    return null;
  }

  function getAxisElementMetadata(element){
    const min = Number(element?.dataset?.axisBoundMin);
    const max = Number(element?.dataset?.axisBoundMax);
    const effectiveTickInterval = Number(element?.dataset?.axisEffectiveTickInterval);
    return {
      axis: inferAxisKeyFromElement(element),
      axisSegment: element?.dataset?.axisSegment || null,
      scopeId: element?.dataset?.axisScope || null,
      tabId: element?.dataset?.axisTabId || null,
      bounds: Number.isFinite(min) && Number.isFinite(max) && max > min ? { min, max } : null,
      effectiveTickInterval: Number.isFinite(effectiveTickInterval) && effectiveTickInterval > 0 ? effectiveTickInterval : null
    };
  }

  function rehydrateAxisElements(root, configFactory){
    if(!root || typeof root.querySelectorAll !== 'function' || typeof configFactory !== 'function'){
      return false;
    }
    const elements = Array.from(root.querySelectorAll('[data-axis-control="1"]'))
      .filter(element => element?.dataset?.axisHitTarget !== '1');
    if(!elements.length){
      return true;
    }
    let bound = 0;
    for(const element of elements){
      const axis = inferAxisKeyFromElement(element);
      if(!axis){
        logDebug('axis rehydrate rejected', { reason: 'axis-key-unresolved' });
        return false;
      }
      const config = configFactory(axis, element, getAxisElementMetadata(element));
      if(!config || registerAxisElement(element, { ...config, axis }) !== true){
        logDebug('axis rehydrate rejected', { axis, reason: 'config-or-bind-failed' });
        return false;
      }
      bound += 1;
    }
    logDebug('axis elements rehydrated', { total: elements.length, bound });
    return bound === elements.length;
  }

  axisControls.deactivateTab = function deactivateTab(tabLike, meta = {}){
    const tabId = normalizeAxisControlsTabId(meta?.tabId || tabLike?.id || tabLike);
    if(activeConfig && tabId && resolveAxisControlsTabId(activeConfig) === tabId){
      const reason = meta.reason || 'owner-deactivated';
      setAdditionalTicksConfigExpanded(false);
      setBrokenAxisConfigExpanded(false);
      closePanel(reason);
      return true;
    }
    return false;
  };

  axisControls.disposeTab = function disposeTab(tabLike, meta = {}){
    const tabId = normalizeAxisControlsTabId(meta?.tabId || tabLike?.id || tabLike);
    if(activeConfig && tabId && resolveAxisControlsTabId(activeConfig) === tabId){
      closePanel(meta.reason || 'dispose-tab');
      return true;
    }
    return false;
  };

  try{
    Shared.workspaceTabs?.registerSharedControlDisposer?.(AXIS_CONTROLS_STATE_KEY, axisControls.disposeTab);
  }catch(_err){}

  axisControls.ensurePanel = ensurePanel;
  axisControls.registerAxisElement = registerAxisElement;
  axisControls.rehydrateAxisElements = rehydrateAxisElements;
  axisControls.getAxisElementMetadata = getAxisElementMetadata;
  axisControls.isAxisElementBound = element => !!element?.__graphitixAxisControlBinding?.handler;
  axisControls.computeAxisLengthResizeRequest = options => computeAxisLengthResizeRequest(options);
  axisControls.measureRenderedAxes = function measureRenderedAxes(target, options = {}){
    let xElement = resolveAxisControlElementFromTarget(target, 'x');
    let yElement = resolveAxisControlElementFromTarget(target, 'y');
    let x = resolveAxisDisplayLength(xElement, 'x');
    let y = resolveAxisDisplayLength(yElement, 'y');
    if(x == null || y == null || x <= 0 || y <= 0){
      if(options.includeUnregistered !== true){
        return null;
      }
      xElement = resolveAxisControlElementFromTarget(target, 'x', { includeUnregistered: true });
      yElement = resolveAxisControlElementFromTarget(target, 'y', { includeUnregistered: true });
      x = resolveAxisDisplayLength(xElement, 'x');
      y = resolveAxisDisplayLength(yElement, 'y');
      if(x == null || y == null || x <= 0 || y <= 0){
        return null;
      }
    }
    const projected3d = xElement?.getAttribute?.('data-axis-line') === '1'
      && yElement?.getAttribute?.('data-axis-line') === '1';
    const constraintRect = projected3d ? target?.getBoundingClientRect?.() : null;
    return {
      x,
      y,
      ratio: x / y,
      xElement,
      yElement,
      constraintWidth: projected3d ? sanitizeAxisLengthValue(constraintRect?.width) : null,
      constraintHeight: projected3d ? sanitizeAxisLengthValue(constraintRect?.height) : null
    };
  };
  // Renderer-specific editors share the same canonical-pixel boundary. Keep
  // measureRenderedAxes in display pixels for viewport and ratio-lock consumers.
  axisControls.measureCanonicalAxes = function measureCanonicalAxes(target){
    const measured = axisControls.measureRenderedAxes(target);
    if(!measured) return null;
    const x = resolveAxisCanonicalLength(measured.xElement, 'x', target);
    const y = resolveAxisCanonicalLength(measured.yElement, 'y', target);
    return { x, y, ratio: x / y, xElement: measured.xElement, yElement: measured.yElement };
  };
  axisControls.refreshActivePanel = function refreshActivePanel(options = {}){
    if(typeof options === 'string'){
      return scheduleActivePanelRefresh(options, { scopeId: null });
    }
    const scopeFilter = options && options.scopeId ? String(options.scopeId) : '';
    if(scopeFilter && activeConfig && activeConfig.scopeId && String(activeConfig.scopeId) !== scopeFilter){
      return false;
    }
    const reason = options && options.reason ? options.reason : 'external-refresh';
    return scheduleActivePanelRefresh(reason, options || null);
  };
  axisControls.close = closePanel;
})(typeof window !== 'undefined' ? window : globalThis);
