(function(global){
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  const inference = Shared.statsInference = Shared.statsInference || {};

  const CONTROL_KEY = 'statsInference';
  const SCHEMA_VERSION = 1;
  const DEFAULT_ALPHA = 0.05;
  const DEFAULT_TARGET_FDR = 0.05;
  const FDR_METHODS = new Set(['bh', 'by']);
  const FWER_METHODS = new Set([
    'bonferroni', 'holm', 'holm-sidak', 'sidak', 'hochberg',
    'tukey', 'games-howell', 'tamhane-t2', 'dunnett', 'dunnett-t3', 'dunnett-test', 'dunnett-t3-test', 'dunnett-paired', 'paired-max-t', 'dunnett-t3-reference', 'nemenyi'
  ]);
  const METHOD_ALIASES = Object.freeze({
    'unadjusted': 'none',
    'holm-bonferroni': 'holm',
    'holm_bonferroni': 'holm',
    'holm sidak': 'holm-sidak',
    'holmsidak': 'holm-sidak',
    'holm_sidak': 'holm-sidak',
    'sidak-bonferroni': 'sidak',
    'sidak_bonferroni': 'sidak',
    'fdr': 'bh',
    'benjamini-hochberg': 'bh',
    'benjaminihochberg': 'bh',
    'bh-fdr': 'bh',
    'benjamini-yekutieli': 'by',
    'benjaminiyekutieli': 'by',
    'by-fdr': 'by',
    'gameshowell': 'games-howell',
    'games_howell': 'games-howell',
    'tamhanet2': 'tamhane-t2',
    'tamhane_t2': 'tamhane-t2',
    'dunnettt3': 'dunnett-t3',
    'dunnett_t3': 'dunnett-t3'
  });
  const mountedHosts = new Set();

  function debug(label, payload){
    if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
      console.debug(`Debug: statsInference.${label}`, payload || {});
    }
  }

  function toNumericPValue(value){
    if(typeof Shared.pValueFormatter?.toNumericValue === 'function'){
      return Shared.pValueFormatter.toNumericValue(value);
    }
    if(value === null || value === undefined || typeof value === 'boolean' || typeof value === 'symbol'){
      return NaN;
    }
    if(typeof value !== 'number' && typeof value !== 'string' && !(value instanceof Number)){
      return NaN;
    }
    if(typeof value === 'string' && value.trim() === ''){
      return NaN;
    }
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : NaN;
  }

  function normalizeTabId(value){
    if(value == null){
      return null;
    }
    const text = String(value).trim();
    return text || null;
  }

  function getActiveTab(){
    return global.Main?.session?.getActiveTab?.() || null;
  }

  function resolveTab(options = {}){
    if(options && typeof options === 'object' && options.id != null && !Object.prototype.hasOwnProperty.call(options, 'tab')){
      return options;
    }
    const explicitTab = options?.tab && typeof options.tab === 'object' ? options.tab : null;
    if(explicitTab?.id != null){
      return explicitTab;
    }
    const tabId = normalizeTabId(options?.tabId || (typeof options?.tab === 'string' ? options.tab : null));
    if(tabId){
      const byGetter = global.Main?.session?.getTabById?.(tabId) || null;
      if(byGetter){
        return byGetter;
      }
      const activeTab = getActiveTab();
      if(normalizeTabId(activeTab?.id) === tabId){
        return activeTab;
      }
      return tabId;
    }
    return getActiveTab();
  }

  function resolveTabId(options = {}){
    const tab = resolveTab(options);
    return normalizeTabId(typeof tab === 'string' ? tab : tab?.id);
  }

  function sanitizeLevel(value, fallback = DEFAULT_ALPHA){
    const fallbackNumeric = Number(fallback);
    const safeFallback = Number.isFinite(fallbackNumeric) && fallbackNumeric > 0 && fallbackNumeric < 1
      ? fallbackNumeric
      : DEFAULT_ALPHA;
    const numeric = Number(value);
    if(!Number.isFinite(numeric) || numeric <= 0 || numeric >= 1){
      return safeFallback;
    }
    return numeric;
  }

  function normalizeMethod(method){
    const raw = String(method || 'none').trim().toLowerCase() || 'none';
    return METHOD_ALIASES[raw] || raw;
  }

  function getMethodSemantics(method){
    const key = normalizeMethod(method);
    if(FDR_METHODS.has(key)){
      return Object.freeze({
        method: key,
        criterion: 'fdr',
        errorControl: 'fdr',
        levelLabel: 'Target FDR',
        decisionLabel: 'Discovery',
        negativeDecisionLabel: 'No discovery'
      });
    }
    const errorControl = key === 'none' ? 'unadjusted' : (FWER_METHODS.has(key) ? 'fwer' : 'unadjusted');
    return Object.freeze({
      method: key,
      criterion: 'alpha',
      errorControl,
      levelLabel: errorControl === 'fwer' ? 'Family-wise significance level (α)' : 'Significance level (α)',
      decisionLabel: 'Significant',
      negativeDecisionLabel: 'Not significant'
    });
  }

  function getControlState(tabLike, options = {}){
    const tab = tabLike != null ? tabLike : resolveTab(options);
    const tabId = normalizeTabId(typeof tab === 'string' ? tab : tab?.id);
    if(!tabId || !Shared.workspaceTabs){
      return null;
    }
    try{
      const values = options.create === true
        ? Shared.workspaceTabs.ensureSharedControlState?.(tab, CONTROL_KEY, {
            tabId,
            reason: options.reason || 'stats-inference-state-ensure'
          })
        : Shared.workspaceTabs.getSharedControlState?.(tab, CONTROL_KEY, {
            tabId,
            reason: options.reason || 'stats-inference-state-read'
          });
      return values && typeof values === 'object' ? values : null;
    }catch(error){
      debug('stateError', { tabId, reason: options.reason || null, message: error?.message || String(error) });
      return null;
    }
  }

  function readState(options = {}){
    const tab = resolveTab(options);
    const sharedState = getControlState(tab, { create: false, reason: options.reason || 'stats-inference-read' });
    return {
      schemaVersion: SCHEMA_VERSION,
      alpha: sanitizeLevel(sharedState?.alpha, DEFAULT_ALPHA),
      targetFdr: sanitizeLevel(sharedState?.targetFdr, DEFAULT_TARGET_FDR)
    };
  }

  function writeState(partial, options = {}){
    const tab = resolveTab(options);
    const tabId = normalizeTabId(typeof tab === 'string' ? tab : tab?.id);
    if(!tabId){
      return readState(options);
    }
    const previous = readState({ tab, reason: 'stats-inference-write-previous' });
    const next = {
      schemaVersion: SCHEMA_VERSION,
      alpha: Object.prototype.hasOwnProperty.call(partial || {}, 'alpha')
        ? sanitizeLevel(partial.alpha, previous.alpha)
        : previous.alpha,
      targetFdr: Object.prototype.hasOwnProperty.call(partial || {}, 'targetFdr')
        ? sanitizeLevel(partial.targetFdr, previous.targetFdr)
        : previous.targetFdr
    };
    const sharedState = getControlState(tab, { create: true, reason: options.reason || 'stats-inference-write' });
    if(sharedState){
      sharedState.alpha = next.alpha;
      sharedState.targetFdr = next.targetFdr;
      sharedState.schemaVersion = SCHEMA_VERSION;
    }
    return next;
  }

  function persistStateForTab(tabId, options = {}){
    const key = normalizeTabId(tabId);
    const sessionApi = global.Main?.session || null;
    const activeTab = sessionApi?.getActiveTab?.() || null;
    if(!key || normalizeTabId(activeTab?.id) !== key){
      debug('persistSkipped', { tabId: key, activeTabId: activeTab?.id || null, source: options.source || null });
      return false;
    }
    try{
      if(typeof sessionApi.updateTabPayload === 'function'){
        return sessionApi.updateTabPayload(activeTab, draft => {
          const payload = draft && typeof draft === 'object' && !Array.isArray(draft)
            ? draft
            : { type: activeTab.type || null };
          if(!payload.meta || typeof payload.meta !== 'object' || Array.isArray(payload.meta)){
            payload.meta = {};
          }
          payload.meta.statsInference = readState({ tab: activeTab, reason: 'stats-inference-persist-read' });
          return payload;
        }, {
          reason: options.reason || 'stats-inference-state-change',
          origin: 'user'
        }) !== false;
      }
      const persistOptions = {
        reason: options.reason || 'stats-inference-state-change',
        origin: 'user',
        affectsPayload: true,
        snapshotIntent: {
          captureLivePayload: true,
          allowSkipLivePayloadCapture: false
        }
      };
      if(typeof sessionApi.persistUserModifiedTabState === 'function'){
        return sessionApi.persistUserModifiedTabState(activeTab, persistOptions) !== false;
      }
      if(typeof sessionApi.persistActiveTabState === 'function'){
        return sessionApi.persistActiveTabState(activeTab, persistOptions) !== false;
      }
    }catch(error){
      debug('persistError', { tabId: key, message: error?.message || String(error) });
    }
    return false;
  }

  function dispatchChange(previous, next, options = {}){
    const tabId = resolveTabId(options);
    try{
      if(typeof global.dispatchEvent === 'function' && typeof global.CustomEvent === 'function'){
        global.dispatchEvent(new global.CustomEvent('stats:inference-change', {
          detail: {
            tabId,
            previous,
            next,
            changed: {
              alpha: previous.alpha !== next.alpha,
              targetFdr: previous.targetFdr !== next.targetFdr
            },
            source: options.source || null,
            reason: options.reason || null
          }
        }));
      }
    }catch(error){
      debug('dispatchError', { tabId, message: error?.message || String(error) });
    }
    refreshMountedControlsForTab(tabId);
  }

  function setState(partial, options = {}){
    const tab = resolveTab(options);
    const tabId = normalizeTabId(typeof tab === 'string' ? tab : tab?.id);
    const previous = readState({ tab, reason: 'stats-inference-set-previous' });
    const next = writeState(partial, { tab, reason: options.reason || 'stats-inference-set' });
    if(previous.alpha !== next.alpha || previous.targetFdr !== next.targetFdr){
      if(options.persist !== false && tabId){
        persistStateForTab(tabId, options);
      }
      dispatchChange(previous, next, { ...options, tab, tabId });
    }else{
      refreshMountedControlsForTab(tabId);
    }
    return next;
  }

  function makeDecisionSpec(options = {}){
    const methodSemantics = getMethodSemantics(options.method);
    const state = readState(options);
    const criterion = options.criterion === 'fdr' || options.criterion === 'alpha'
      ? options.criterion
      : methodSemantics.criterion;
    const level = sanitizeLevel(
      options.level,
      criterion === 'fdr' ? state.targetFdr : state.alpha
    );
    const isFdr = criterion === 'fdr';
    return Object.freeze({
      schemaVersion: SCHEMA_VERSION,
      criterion,
      level,
      method: normalizeMethod(options.method),
      errorControl: isFdr ? 'fdr' : (methodSemantics.errorControl === 'fdr' ? 'unadjusted' : methodSemantics.errorControl),
      valueKind: options.valueKind || (normalizeMethod(options.method) === 'none' ? 'raw-p' : 'adjusted-p'),
      decisionLabel: options.decisionLabel || (isFdr ? 'Discovery' : 'Significant'),
      negativeDecisionLabel: options.negativeDecisionLabel || (isFdr ? 'No discovery' : 'Not significant')
    });
  }

  function createSnapshot(options = {}){
    const state = readState(options);
    const snapshot = {
      schemaVersion: SCHEMA_VERSION,
      alpha: state.alpha,
      targetFdr: state.targetFdr
    };
    if(options.includeOverall !== false){
      snapshot.overall = makeDecisionSpec({
        ...options,
        criterion: 'alpha',
        method: 'none',
        valueKind: 'raw-p'
      });
    }
    if(options.includeComparisons === true || options.method != null){
      snapshot.comparisons = makeDecisionSpec({
        ...options,
        method: options.method || 'none'
      });
    }
    return Object.freeze(snapshot);
  }

  function classifyPValue(pValue, spec){
    const numeric = toNumericPValue(pValue);
    const normalizedSpec = spec && typeof spec === 'object'
      ? makeDecisionSpec(spec)
      : makeDecisionSpec({});
    if(!Number.isFinite(numeric) || numeric < 0 || numeric > 1){
      return Object.freeze({
        valid: false,
        meetsCriterion: false,
        token: '',
        label: '',
        criterion: normalizedSpec.criterion,
        level: normalizedSpec.level
      });
    }
    const meetsCriterion = numeric <= normalizedSpec.level;
    const isFdr = normalizedSpec.criterion === 'fdr';
    return Object.freeze({
      valid: true,
      meetsCriterion,
      token: isFdr ? (meetsCriterion ? 'Discovery' : 'No discovery') : (meetsCriterion ? '*' : 'NS'),
      label: meetsCriterion ? normalizedSpec.decisionLabel : normalizedSpec.negativeDecisionLabel,
      criterion: normalizedSpec.criterion,
      level: normalizedSpec.level,
      method: normalizedSpec.method,
      valueKind: normalizedSpec.valueKind
    });
  }

  // Figure labels are presentation only. The inference decision and its
  // table/report token remain unchanged when graded stars are selected.
  function normalizeSignificanceLabelMode(value){
    return value === 'decision' || value === 'stars' ? value : 'p';
  }

  function formatSignificanceToken(pValue, spec, mode){
    const decision = classifyPValue(pValue, spec);
    if(!decision.valid) return '';
    // Conventional stars are meaningful only for the conventional 5% alpha
    // criterion. Never relabel FDR discoveries or another alpha as such.
    if(mode !== 'stars' || decision.criterion !== 'alpha' || decision.level !== 0.05){
      return decision.token;
    }
    const p = toNumericPValue(pValue);
    if(p > 0.05) return 'ns';
    if(p <= 0.0001) return '****';
    if(p <= 0.001) return '***';
    if(p <= 0.01) return '**';
    return '*';
  }

  function formatLevel(value){
    const numeric = Number(value);
    if(!Number.isFinite(numeric)){
      return '0.05';
    }
    if(numeric >= 0.001){
      return numeric.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
    }
    return numeric.toExponential(2).replace(/\.0+(?=e)/, '').replace(/e\+?(-?)0+/, 'e$1');
  }

  function createLevelField(documentRef, config){
    const label = documentRef.createElement('label');
    label.className = 'stats-inference-controls__field';
    const labelText = documentRef.createElement('span');
    labelText.className = 'stats-inference-controls__label';
    labelText.textContent = config.label;
    const input = documentRef.createElement('input');
    input.type = 'number';
    input.min = '0.000001';
    input.max = '0.999999';
    input.step = '0.001';
    input.className = 'stats-inference-controls__input';
    input.dataset.statsInferenceKey = config.key;
    input.setAttribute('data-undo-ignore', '1');
    input.setAttribute('aria-label', config.label);
    label.appendChild(labelText);
    label.appendChild(input);
    return { label, input };
  }

  function normalizeMountConfig(host, options = {}){
    const methodProvider = typeof options.method === 'function' ? options.method : () => options.method || 'none';
    const includeOverallProvider = typeof options.includeOverall === 'function' ? options.includeOverall : () => options.includeOverall !== false;
    const includeComparisonsProvider = typeof options.includeComparisons === 'function' ? options.includeComparisons : () => options.includeComparisons === true;
    const tabIdProvider = typeof options.tabId === 'function' ? options.tabId : () => options.tabId;
    return {
      host,
      tabIdProvider,
      methodProvider,
      includeOverallProvider,
      includeComparisonsProvider,
      commit: typeof options.commit === 'function' ? options.commit : null,
      onChange: typeof options.onChange === 'function' ? options.onChange : null,
      source: options.source || host.id || 'stats-inference-control',
      compact: options.compact === true
    };
  }

  function getMountTabId(config){
    const rootOwner = normalizeTabId(Shared.componentLifecycle?.resolveTabIdFromTarget?.(config?.host));
    return rootOwner || normalizeTabId(config?.tabIdProvider?.()) || resolveTabId({});
  }

  // A mounted field is only a projection. An event from a detached, replaced,
  // or inactive projection cannot authorize either a write or its callback.
  function isCurrentInferenceMount(host, config, tabId){
    if(!host?.isConnected || host.__statsInferenceMount !== config) return false;
    const rootOwner = normalizeTabId(Shared.componentLifecycle?.resolveTabIdFromTarget?.(host));
    const projectedOwner = normalizeTabId(config.tabIdProvider());
    const activeOwner = resolveTabId({});
    return !!tabId && activeOwner === tabId
      && (!rootOwner || rootOwner === tabId)
      && (!projectedOwner || projectedOwner === tabId);
  }

  function bindLevelChange(field, host, config, tabId, method, key){
    if(config.commit) field.input.dataset.sessionIgnoreDirty='1';
    field.input.addEventListener('change', () => {
      if(!host.contains(field.input) || !isCurrentInferenceMount(host,config,tabId)) return;
      const previous = readState({ tabId });
      if(config.commit){
        const next={...previous,[key]:sanitizeLevel(field.input.value,previous[key])};
        const reason=key==='alpha'?'stats-inference-alpha-change':'stats-inference-fdr-change';
        if(next[key]!==previous[key]) config.commit({key,previous,next,tabId,method,reason});
        if(isCurrentInferenceMount(host,config,tabId)) syncMountedHost(host);
        return;
      }
      const next = setState({ [key]: field.input.value }, {
        tabId, source: config.source,
        reason: key === 'alpha' ? 'stats-inference-alpha-change' : 'stats-inference-fdr-change',
        persist: true
      });
      // setState publishes synchronously and may replace the field. The
      // callback still belongs to the validated mount, never another owner.
      if(isCurrentInferenceMount(host,config,tabId)){
        config.onChange?.({ key, previous, next, tabId, method });
      }
    });
  }

  function syncMountedHost(host){
    const config = host?.__statsInferenceMount;
    if(!config || !host.ownerDocument){
      return false;
    }
    const tabId = getMountTabId(config);
    if(tabId && !isCurrentInferenceMount(host,config,tabId)) return false;
    const method = normalizeMethod(config.methodProvider());
    const semantics = getMethodSemantics(method);
    const includeOverall = !!config.includeOverallProvider();
    const includeComparisons = !!config.includeComparisonsProvider();
    const state = readState({ tabId });
    const needsFdr = includeComparisons && semantics.criterion === 'fdr';
    const needsAlpha = includeOverall || (includeComparisons && !needsFdr);

    host.classList.add('stats-inference-controls');
    host.classList.toggle('stats-inference-controls--compact', config.compact);
    host.dataset.statsInferenceTabId = tabId || '';
    host.dataset.statsInferenceMethod = method;
    host.replaceChildren();

    if(needsAlpha){
      const alphaLabel = includeOverall && needsFdr
        ? 'Overall-test significance level (α)'
        : (!includeOverall && includeComparisons && semantics.errorControl === 'fwer'
          ? 'Family-wise significance level (α)'
          : 'Significance level (α)');
      const field = createLevelField(host.ownerDocument, { key: 'alpha', label: alphaLabel });
      field.input.value = formatLevel(state.alpha);
      bindLevelChange(field,host,config,tabId,method,'alpha');
      host.appendChild(field.label);
    }

    if(needsFdr){
      const field = createLevelField(host.ownerDocument, {
        key: 'targetFdr',
        label: includeOverall ? 'Pairwise target FDR' : 'Target FDR'
      });
      field.input.value = formatLevel(state.targetFdr);
      bindLevelChange(field,host,config,tabId,method,'targetFdr');
      host.appendChild(field.label);
    }

    const help = host.ownerDocument.createElement('span');
    help.className = 'stats-inference-controls__help';
    if(needsFdr && includeOverall){
      help.textContent = `Overall tests use α = ${formatLevel(state.alpha)}; ${semantics.method.toUpperCase()} pairwise discoveries use target FDR = ${formatLevel(state.targetFdr)}.`;
    }else if(needsFdr){
      help.textContent = `${semantics.method.toUpperCase()}-adjusted p-values are compared with target FDR = ${formatLevel(state.targetFdr)}.`;
    }else if(includeComparisons && method !== 'none'){
      const correctionMeta = ['bonferroni','holm','holm-sidak','sidak','hochberg','none'].includes(method)
        ? Shared.stats?.getCorrectionMeta?.(method)
        : null;
      const methodLabel = correctionMeta?.shortLabel || method.replace(/(^|[-_])([a-z])/g, (_m, sep, ch) => `${sep ? ' ' : ''}${ch.toUpperCase()}`);
      help.textContent = includeOverall
        ? `Overall tests use α = ${formatLevel(state.alpha)}; ${methodLabel}-adjusted pairwise p-values use the same α.`
        : `${methodLabel}-adjusted p-values are compared with family-wise α = ${formatLevel(state.alpha)}.`;
    }else{
      help.textContent = `Results are interpreted at α = ${formatLevel(state.alpha)}.`;
    }
    host.appendChild(help);
    host.hidden = !needsAlpha && !needsFdr;
    return true;
  }

  function mountControls(host, options = {}){
    if(!host || host.nodeType !== 1){
      return null;
    }
    host.__statsInferenceMount = normalizeMountConfig(host, options);
    mountedHosts.add(host);
    syncMountedHost(host);
    return {
      host,
      refresh(){ syncMountedHost(host); },
      destroy(){
        mountedHosts.delete(host);
        delete host.__statsInferenceMount;
        host.replaceChildren();
      }
    };
  }

  function refreshMountedControlsForTab(tabId){
    const key = normalizeTabId(tabId);
    for(const host of Array.from(mountedHosts)){
      if(!host || !host.isConnected){
        mountedHosts.delete(host);
        continue;
      }
      const config = host.__statsInferenceMount;
      if(!config){
        mountedHosts.delete(host);
        continue;
      }
      const hostTabId = getMountTabId(config);
      if(!key || !hostTabId || hostTabId === key){
        syncMountedHost(host);
      }
    }
  }

  inference.DEFAULT_ALPHA = DEFAULT_ALPHA;
  inference.DEFAULT_TARGET_FDR = DEFAULT_TARGET_FDR;
  inference.sanitizeLevel = sanitizeLevel;
  inference.normalizeMethod = normalizeMethod;
  inference.getMethodSemantics = getMethodSemantics;
  inference.getState = readState;
  inference.setState = setState;
  inference.getAlpha = options => readState(options).alpha;
  inference.getTargetFdr = options => readState(options).targetFdr;
  inference.getComparisonLevel = function getComparisonLevel(options = {}){
    const semantics = getMethodSemantics(options.method);
    const state = readState(options);
    return semantics.criterion === 'fdr' ? state.targetFdr : state.alpha;
  };
  inference.createDecisionSpec = makeDecisionSpec;
  // Dataset identities are source identities, not positions in a compact plot.
  // An explicit empty request differs from the initial automatic selection.
  inference.resolveDatasetSelection = function resolveDatasetSelection(available, requested, initialized){
    const identities = new Set(available);
    const selection = new Set(initialized ? requested : identities);
    return {
      requested: selection,
      effective: new Set([...selection].filter(identity => identities.has(identity)))
    };
  };

  inference.createSnapshot = createSnapshot;
  inference.classifyPValue = classifyPValue;
  inference.normalizeSignificanceLabelMode = normalizeSignificanceLabelMode;
  inference.formatSignificanceToken = formatSignificanceToken;
  inference.formatLevel = formatLevel;
  inference.mountControls = mountControls;
  inference.refreshMountedControls = refreshMountedControlsForTab;
  // Reattach projections from the actual mounted owner root. Detached roots
  // are intentionally not retained by the connected-host registry.
  inference.activateOwner = function activateOwner(root, tabId){
    const key = normalizeTabId(tabId);
    if(!root?.isConnected || !key || resolveTabId({}) !== key) return;
    for(const host of root.querySelectorAll('.stats-inference-controls')){
      const config = host.__statsInferenceMount;
      if(!config || getMountTabId(config) !== key) continue;
      if(syncMountedHost(host)) mountedHosts.add(host);
    }
  };
  inference.persistStateForTab = persistStateForTab;

  inference.captureTabState = function captureTabState(tabLike){
    const stored = getControlState(tabLike, { create: false, reason: 'stats-inference-capture' });
    if(!stored || (!Object.prototype.hasOwnProperty.call(stored, 'alpha') && !Object.prototype.hasOwnProperty.call(stored, 'targetFdr'))){
      return null;
    }
    return {
      schemaVersion: SCHEMA_VERSION,
      alpha: sanitizeLevel(stored.alpha, DEFAULT_ALPHA),
      targetFdr: sanitizeLevel(stored.targetFdr, DEFAULT_TARGET_FDR)
    };
  };

  // The same metadata selection is used by ordinary decision-level edits and
  // native recipe selection; absence is a real historical endpoint.
  inference.ownedFields = function ownedInferenceFields(next){
    return {
      selectMeta:meta=>Object.hasOwn(meta,'statsInference')?{statsInference:meta.statsInference}:{},
      metaChange:{statsInference:next},
      selectInferenceState:value=>value.inference
    };
  };

  // Stage decision levels with the scientific owner command. Hydration and
  // ordinary controls share the same state representation; notification is
  // deliberately separate from installation so observers see the new recipe.
  inference.prepareTabState = function prepareTabState(tab, source, options = {}){
    if(!tab?.id || !global.Main?.session?.workspaceState?.tabs?.includes(tab)) return null;
    const stored = inference.captureTabState(tab);
    const previous = readState({tab});
    const next = source == null ? null : {
      schemaVersion:SCHEMA_VERSION,
      alpha:sanitizeLevel(source.alpha,DEFAULT_ALPHA),
      targetFdr:sanitizeLevel(source.targetFdr,DEFAULT_TARGET_FDR)
    };
    if(source!=null && (source.schemaVersion!==SCHEMA_VERSION
      || source.alpha!==next.alpha || source.targetFdr!==next.targetFdr)) return null;
    let installed=false, notified=false;
    const isCurrent=()=>!installed && global.Main.session.workspaceState.tabs.includes(tab)
      && JSON.stringify(inference.captureTabState(tab))===JSON.stringify(stored);
    return Object.freeze({isCurrent,
      install(){
        if(!isCurrent()) return false;
        if(next) writeState(next,{tab,reason:options.reason});
        else Shared.workspaceTabs.clearSharedControlState(tab,CONTROL_KEY,{tabId:tab.id,reason:options.reason});
        installed=true;
        return true;
      },
      notify(){
        if(!installed||notified) return false;
        notified=true;
        const applied=readState({tab});
        if(previous.alpha!==applied.alpha||previous.targetFdr!==applied.targetFdr){
          dispatchChange(previous,applied,{...options,tab,tabId:tab.id});
        }else refreshMountedControlsForTab(tab.id);
        return true;
      }
    });
  };

  inference.applyTabState = function applyTabState(tabLike, source = {}, options = {}){
    const hasPersistedState = !!source && typeof source === 'object' && (
      Object.prototype.hasOwnProperty.call(source, 'alpha')
      || Object.prototype.hasOwnProperty.call(source, 'targetFdr')
    );
    const tabId = normalizeTabId(typeof tabLike === 'string' ? tabLike : tabLike?.id);
    if(!hasPersistedState){
      Shared.workspaceTabs?.clearSharedControlState?.(tabLike, CONTROL_KEY, {
        tabId,
        reason: options.reason || 'stats-inference-apply-empty'
      });
      refreshMountedControlsForTab(tabId);
      return null;
    }
    const next = writeState({
      alpha: Object.prototype.hasOwnProperty.call(source, 'alpha') ? source.alpha : DEFAULT_ALPHA,
      targetFdr: Object.prototype.hasOwnProperty.call(source, 'targetFdr') ? source.targetFdr : DEFAULT_TARGET_FDR
    }, {
      tab: tabLike,
      reason: options.reason || 'stats-inference-apply'
    });
    refreshMountedControlsForTab(tabId);
    return next;
  };

  // Both XY components project a method plan; the owner is the only
  // authority that may mutate the preference.
  inference.projectParameterConfidenceControl = ({select,plan,hidden=false}) => {
    if(!select) return;
    const label=select.closest('label');
    if(label) label.hidden=hidden||!plan.available;
    select.value=plan.requested;
    const automatic=Array.from(select.options).find(option=>option.value==='auto');
    if(automatic) automatic.textContent=plan.recommended==='profile-likelihood'
      ? 'Automatic (profile likelihood)' : 'Automatic (Wald)';
    select.title='Parameter intervals only. Curve confidence bands use local covariance; profile likelihood may take longer.';
  };

  // The selector is a projection of the analysis plan, never its owner.
  inference.projectXYComparisonControl = ({select,note,plan,seriesCount,hidden=false}) => {
    if(!select || !note) return;
    const entries=plan.choices.map(([value,label])=>({value,label,disabled:false}));
    if(!plan.available) entries.push({value:plan.requested,label:'Saved selection (unavailable)',disabled:true});
    const key=JSON.stringify(entries);
    if(select.dataset.optionsKey!==key){
      select.replaceChildren(...entries.map(entry=>{
        const option=select.ownerDocument.createElement('option');
        option.value=entry.value; option.textContent=entry.label; option.disabled=entry.disabled;
        return option;
      }));
      select.dataset.optionsKey=key;
    }
    select.value=plan.requested;
    const hide=hidden||(seriesCount<2&&plan.requested==='none');
    select.closest('label').hidden=hide;
    note.hidden=hide;
    note.textContent=!plan.available?plan.reason:plan.requested==='legacy'
      ?'Legacy comparison procedure. Select a planned comparison to use the current inference method.'
      :plan.requested==='pairwiseSlopes'
        ?((seriesCount*(seriesCount-1)/2)===1?'1 planned contrast':(seriesCount*(seriesCount-1)/2)+' planned contrasts')+'; one Holm-adjusted family. '+plan.assumption
        :plan.requested==='none'?'Separate fits. Individual observations must be independent.':plan.assumption;
  };

  // Projection only. The component supplies the current session, verifies its
  // generation, commits settings/history and explicitly projects the new state.
  // Never read a previous root or infer the owner from a global active session.
  // Capture the physical input, owner and view supplying the ordinary
  // calculation. The caller retains the ordinary fit-context guard; this
  // receipt independently guards report intent and source lifetime. Neither
  // a session nor a manager travels to workers or into persisted state.
  function resolveXYPredictionOwner(owner,componentKey){
    const manager=owner?.managers?.dataViews;
    const tab=Shared.componentLifecycle.resolveComponentRuntimeOwner(componentKey,{tabId:owner?.tabId})?.tab;
    if(!tab||!manager||!owner.cache) return null;
    const table=Shared.hot.getOwnedTable(tab);
    if(!table||table!==owner.managers.hot||Shared.hot.getAttachedDataViewsManager(table)!==manager) return null;
    return {tab,manager,table};
  }

  function readXYPredictionSourceEvidence(tab){
    const record=tab.datasetId?global.Main.session.linkedDatasetStore?.get(tab.datasetId):null;
    const binding=tab.datasetId?tab.dataBindings?.[0]:null;
    if(tab.datasetId&&(!record||!binding)) return null;
    return Shared.linkedDatasets.sourceAxes.resolveOwner(tab.payload,binding,record);
  }

  const samePredictionSource=(a,b)=>!!a&&!!b
    &&a.sourceIdentity===b.sourceIdentity&&a.sourceRevision===b.sourceRevision;
  const predictionIntent=settings=>JSON.stringify(Shared.regressionTools.normalizeXYPredictionSettings(settings));

  // Ordinary fits use the same physical owner/source boundary as predictions,
  // but do not require a report, a selected view, or prediction preferences.
  function ordinaryXYFitArchiveInput(owner,componentKey,input){
    const binding=resolveXYPredictionOwner(owner,componentKey);
    if(!binding||binding.manager.getAnalysisView()?.id!=='raw'||!input?.series?.length) return null;
    const evidence=readXYPredictionSourceEvidence(binding.tab);
    if(!evidence||!input.series.every(entry=>samePredictionSource(entry.sourceDataset,evidence))) return null;
    return binding;
  }

  inference.captureOrdinaryXYFitArchive=({owner,componentKey,fitPublication,...input})=>{
    const cache=Shared.regressionTools.getOwnerXYFitPublicationCache(owner,fitPublication);
    if(!ordinaryXYFitArchiveInput(owner,componentKey,input)||!cache) return null;
    return Shared.regressionTools.captureOrdinaryXYFitArchive({...input,cache});
  };

  inference.restoreOrdinaryXYFitArchive=({owner,componentKey,...input})=>{
    const binding=ordinaryXYFitArchiveInput(owner,componentKey,input);
    const receipt=binding?.tab.payload?.config?.stats?.ordinaryFitArchive;
    if(!receipt||receipt.fitContextSignature!==input.fitContextSignature) return false;
    return Shared.regressionTools.admitOrdinaryXYFitArchive({...input,receipt,
      cache:Shared.regressionTools.ownerXYFitCache(owner)});
  };

  // Native report calculation must begin after canonical linked-source
  // binding. The provisional grid fit cannot own the linked report, even
  // when its numerical coefficients happen to agree. Use the same ordinary
  // computation and publication barrier as a user calculation.
  inference.completeImportedXYPredictions=async ({owner,componentKey,result,readSettings,readFitSignature,run})=>{
    if(!readSettings(owner)?.enabled) return;
    const binding=resolveXYPredictionOwner(owner,componentKey);
    if(!binding||!binding.tab.datasetId) return;
    const {batch,recomputeRequested}=Shared.prismAnalyses.planXYOwnerImport(result,componentKey,binding.table.getData());
    const plan=batch?.regression;
    if(!recomputeRequested||!plan?.predictionSettings) return;
    const intent=predictionIntent(plan.predictionSettings);
    const component=global.Components[componentKey];
    const session=global.Main.session,tab=binding.tab;
    const generation=session.workspaceState.documentGeneration;
    const datasetId=tab.datasetId,record=session.linkedDatasetStore.get(datasetId);
    const sourceBinding=tab.dataBindings?.[0];
    const readWorkRevision=()=>session.getComponentWorkRevision?.(tab) ?? (Number(tab.userRevision)||0);
    const workRevision=readWorkRevision();
    const unavailable=reason=>({status:'unavailable',reason});
    const current=()=>{
      const resolved=resolveXYPredictionOwner(owner,componentKey);
      return !!record&&resolved?.tab===tab&&resolved.table===binding.table&&resolved.manager===binding.manager
        &&session.getActiveTab()===tab&&session.workspaceState.documentGeneration===generation
        &&tab.datasetId===datasetId&&tab.dataBindings?.[0]===sourceBinding
        &&session.linkedDatasetStore.get(datasetId)===record
        &&readWorkRevision()===workRevision&&predictionIntent(readSettings(owner))===intent;
    };
    const settle=()=>component.awaitReadyForSnapshot({tabId:owner.tabId,
      reason:'prism-xy-prediction-source-bound',timeoutMs:30000});
    const reportCurrent=()=>inference.isXYPredictionOutputCurrent({owner,componentKey,
      settings:readSettings(owner),fitSignature:readFitSignature(owner)});
    // The linked record is installed before the normal settled owner
    // snapshot captures the corresponding canonical projection.
    if(!(await settle())?.ok||!current()) return unavailable('owner-not-settled');
    const captureReceipt={captured:false};
    session.persistActiveTabState(tab,{reason:'prism-xy-prediction-source-bound',
      origin:'lifecycle',captureRenderCache:false,captureReceipt,
      snapshotIntent:{captureLivePayload:true,allowSkipLivePayloadCapture:false,snapshotCapture:true}});
    if(!captureReceipt.captured||!current()) return unavailable('canonical-source-capture-declined');
    const evidence=readXYPredictionSourceEvidence(tab);
    if(!evidence||evidence.sourceIdentity!==datasetId||evidence.sourceRevision!==record.revision)
      return unavailable('canonical-source-evidence-unavailable');
    if(!reportCurrent()){
      await run();
      if(!(await settle())?.ok||!current()
        ||!samePredictionSource(readXYPredictionSourceEvidence(tab),evidence)||!reportCurrent())
        return unavailable('report-not-published');
    }
    return {status:'completed'};
  };

  // A published table is an output, not proof that its scientific settings
  // are current. Keep the live receipt in its existing owner cache. A cold
  // archive needs independent numerical admission, never this runtime stamp.
  inference.isXYPredictionOutputCurrent = ({owner,componentKey,settings,fitSignature}) => {
    if(!settings?.enabled) return true;
    const proof=owner?.cache?.xyPredictionPublication;
    if(!proof||proof.fitSignature!==fitSignature||proof.intent!==predictionIntent(settings)
      ||proof.documentGeneration!==global.Main.session.workspaceState.documentGeneration) return false;
    const binding=resolveXYPredictionOwner(owner,componentKey);
    if(!binding||binding.tab!==proof.tab||binding.table!==proof.table||binding.manager!==proof.manager) return false;
    const source=binding.manager.getAnalysisView();
    const result=binding.manager.getView(proof.resultId);
    return source===proof.source&&source.revision===proof.sourceRevision
      &&samePredictionSource(readXYPredictionSourceEvidence(binding.tab),proof.evidence)
      &&result===proof.result&&result.revision===proof.resultRevision&&!result.sourceDataStale
      &&result.summary?.report?.signature===proof.reportSignature
      &&Shared.dataViewPersistence.isViewLineageCurrent(binding.manager.getViews(),result.id);
  };

  inference.invalidateXYPredictionOutput = ({owner,componentKey,retire=false,deferNotification,outputsPrepared=false}) => {
    if(!owner?.cache) return false;
    delete owner.cache.xyPredictionPublication;
    // Prepared settings changes have already advanced canonical authority.
    // Independent output retirement uses that same epoch, not a second
    // request counter in the component cache.
    if(outputsPrepared) return true;
    const binding=resolveXYPredictionOwner(owner,componentKey);
    if(!binding) return false;
    global.Main.session.retireXYPredictionPublication(binding.tab);
    const key=componentKey+':predictions';
    const raw=binding.manager.getView('raw');
    if(retire&&raw&&binding.manager.retireComputedView({computationKey:key,
      sourceViewId:raw.id,expectedSourceRevision:raw.revision,transformType:'xy-predictions',
      reason:componentKey+'-predictions-disabled'})) return true;
    return binding.manager.invalidateComputedViews([key],{deferNotification})>0;
  };

  function stampXYPredictionPublication(owner,{tab,table,manager},source,result,evidence,fitSignature,settings){
    owner.cache.xyPredictionPublication=Object.freeze({
      tab,table,manager,source,sourceRevision:source.revision,evidence,fitSignature,
      intent:predictionIntent(settings),documentGeneration:global.Main.session.workspaceState.documentGeneration,
      result,resultId:result.id,resultRevision:result.revision,reportSignature:result.summary.report.signature
    });
  }

  function resolveXYPredictionResult(manager,componentKey){
    const record=manager.getViews().find(view=>view.computationKey===componentKey+':predictions');
    return record&&manager.getView(record.id);
  }

  // This is a readiness question, not a proof of currentness. A regression
  // context may already be admitted while its terminal report still needs
  // independent numerical validation after the physical source becomes ready.
  inference.needsXYPredictionArchiveAdmission=({owner,componentKey,settings,fitSignature})=>{
    if(!settings?.enabled||inference.isXYPredictionOutputCurrent({owner,componentKey,settings,fitSignature})) return false;
    const binding=resolveXYPredictionOwner(owner,componentKey);
    const result=binding&&resolveXYPredictionResult(binding.manager,componentKey);
    return !!result&&!result.sourceDataStale;
  };

  // Ordinary context hydration calls this only after its saved regression
  // result has been admitted. A matching Raw revision alone is insufficient.
  // Never publish a saved matrix or a partial cache transaction on failure.
  inference.restoreXYPredictionArchiveOutput=({owner,componentKey,context,settings,fitSignature,fitOptions})=>{
    if(!settings?.enabled) return false;
    if(inference.isXYPredictionOutputCurrent({owner,componentKey,settings,fitSignature})) return true;
    const binding=resolveXYPredictionOwner(owner,componentKey);
    if(!binding||!context?.sourceEvidence||!context.predictionSeries?.length) return false;
    const {tab,manager}=binding;
    const source=manager.getAnalysisView();
    if(source?.id!=='raw') return false;
    const result=resolveXYPredictionResult(manager,componentKey);
    if(!result||result.sourceDataStale) return false;
    const reject=()=>{
      inference.invalidateXYPredictionOutput({owner,componentKey});
      return false;
    };
    const evidence={sourceIdentity:context.sourceEvidence.sourceIdentity,
      sourceRevision:context.sourceEvidence.sourceRevision};
    const persistence=Shared.dataViewPersistence,regression=Shared.regressionTools;
    const receipt=result.summary?.archiveReceipt;
    if(!samePredictionSource(readXYPredictionSourceEvidence(tab),evidence)
      ||!persistence.isViewLineageCurrent(manager.getViews(),result.id)
      ||receipt?.fitContextSignature!==fitSignature||!persistence.verifyXYPredictionArchiveReceipt(result)) return reject();
    const restore=regression.prepareXYPredictionArchiveRestore({
      archiveFits:receipt.archiveFits,report:result.summary.report,settings,series:context.predictionSeries,
      sourceEvidence:evidence,inputKind:context.inputKind||'raw',observationUnit:context.observationUnit,fitOptions
    });
    if(!restore) return reject();
    const series=context.predictionSeries.map(entry=>({
      datasetId:entry.sourceDataset.datasetId,label:entry.label??entry.name
    }));
    const actual=JSON.stringify(result.data);
    const expected=regression.projectXYPredictionMatrix(result.summary.report,series);
    // Old archived views retain their exact historical table order, not
    // merely a matching report digest. New publications use result-first order.
    if((JSON.stringify(expected)!==actual
      &&JSON.stringify(regression.projectXYPredictionMatrix(result.summary.report,series,{legacyOrder:true}))!==actual)
      ||!restore.adopt(regression.ownerXYFitCache(owner))) return reject();
    stampXYPredictionPublication(owner,binding,source,result,evidence,fitSignature,settings);
    return true;
  };

  inference.captureXYPredictionPublication = ({owner,componentKey,sourceEvidence,readSettings,readFitSignature,isFitCurrent}) => {
    const regression=Shared.regressionTools;
    const binding=resolveXYPredictionOwner(owner,componentKey);
    if(!binding||typeof readSettings!=='function'||typeof readFitSignature!=='function'||typeof isFitCurrent!=='function') return null;
    const {tab,manager,table}=binding;
    const view=manager.getAnalysisView();
    if(view?.id!=='raw'||!Number.isSafeInteger(view.revision)) return null;
    const sourceIdentity=sourceEvidence?.sourceIdentity,sourceRevision=sourceEvidence?.sourceRevision;
    if(typeof sourceIdentity!=='string'||!sourceIdentity||!Number.isSafeInteger(sourceRevision)||sourceRevision<0) return null;
    const evidence={sourceIdentity,sourceRevision};
    const settings=regression.normalizeXYPredictionSettings(readSettings(owner));
    const fitSignature=readFitSignature(owner);
    if(!settings.enabled||typeof fitSignature!=='string'||!fitSignature
      ||!samePredictionSource(readXYPredictionSourceEvidence(tab),evidence)) return null;
    const intent=predictionIntent(settings),revision=view.revision;
    const api=global.Main.session;
    const receipt=api.captureDerivedPublicationOwner(tab,{scope:'xy-prediction'});
    if(!receipt) return null;
    const current=()=>{
      const resolved=resolveXYPredictionOwner(owner,componentKey);
      return resolved?.tab===tab&&resolved.table===table&&resolved.manager===manager
        &&api.isDerivedPublicationCurrent(receipt)
        &&manager.getAnalysisView()===view&&view.revision===revision
        &&samePredictionSource(readXYPredictionSourceEvidence(tab),evidence)
        &&predictionIntent(readSettings(owner))===intent&&readFitSignature(owner)===fitSignature
        &&isFitCurrent(owner)===true;
    };
    const prepare=({series,outcomes,inputKind='raw',observationUnit,fitOptions,fitPublication})=>{
      if(!current()) return null;
      const cache=regression.getOwnerXYFitPublicationCache(owner,fitPublication);
      if(fitPublication&&!cache) return null;
      const bound=regression.bindXYPredictionFitOutcomes(series,outcomes,inputKind);
      const input=regression.prepareLiveXYPredictionInput({settings,series:bound,
        sourceEvidence:{sourceIdentity,sourceRevision},inputKind,observationUnit,fitOptions});
      const report=regression.buildXYPredictionReport(input);
      const data=regression.projectXYPredictionMatrix(report,bound.map(entry=>({
        datasetId:entry.sourceDataset.datasetId,label:entry.label??entry.name
      })));
      const archiveFits=regression.captureXYPredictionArchiveFits({series:bound,inputKind,
        observationUnit,fitOptions,cache});
      const archiveReceipt=Shared.dataViewPersistence.createXYPredictionArchiveReceipt({
        report,archiveFits,fitContextSignature:fitSignature,data});
      // A terminal result contains one canonical report and its tabular
      // projection, not a second fit or a new scientific data source.
      if(!current()) return null;
      const operation={
        computationKey:componentKey+':predictions',sourceViewId:view.id,expectedSourceRevision:revision,
        title:'Predictions',data,activate:false,userMutation:false,
        transformSpec:{type:'xy-predictions',presentationOnly:true,runtimeOnly:true,
          numericalVersion:regression.xyPredictionReportVersion},
        summary:{transform:'xy-predictions',runtimeOnly:true,rows:data.length-1,cols:data[0].length,report,
          ...(archiveReceipt?{archiveReceipt}:{})}
      };
      return Object.freeze({operation,isCurrent:current,
        stamp(result){
          if(result) stampXYPredictionPublication(owner,binding,view,result,evidence,fitSignature,settings);
        }});
    };
    const prepareCached=({series,inputKind='raw',observationUnit,fitOptions})=>{
      if(!current()) return null;
      const outcomes=regression.readCachedXYPredictionFitOutcomes({
        series,inputKind,observationUnit,fitOptions,cache:owner.cache?.xyFit
      });
      return outcomes?prepare({series,outcomes,inputKind,observationUnit,fitOptions}):null;
    };
    return Object.freeze({
      receipt,
      prepare,
      prepareCached
    });
  };

  // Confirm a report against an already-current ordinary analysis without
  // changing its statistics, graph, residuals or other owner settings.
  inference.confirmCachedXYPredictions = ({owner,componentKey,context,readSettings,readFitSignature,isFitCurrent,fitOptions}) => {
    if(!context?.sourceEvidence||!context.predictionSeries?.length
      ||!context.predictionSeries.every(entry=>entry.sourceDataset)||!isFitCurrent(owner)) return false;
    const api=global.Main.session;
    const publication=inference.captureXYPredictionPublication({
      owner,componentKey,sourceEvidence:context.sourceEvidence,readSettings,readFitSignature,
      isFitCurrent
    });
    const output=publication?.prepareCached({series:context.predictionSeries,
      inputKind:context.inputKind||'raw',observationUnit:context.observationUnit,fitOptions});
    const manager=resolveXYPredictionOwner(owner,componentKey)?.manager;
    const prepared=output&&manager?.prepareComputedPublication([output.operation]);
    return !!prepared&&output.isCurrent()&&api.publishDerivedTabPayload(publication.receipt,{},{
      computedPublication:prepared,reason:componentKey+'-predictions-confirmed',renderEquivalent:true,
      acceptUnchanged:true,installAcceptedOwner:()=>output.stamp(prepared.getResult(componentKey+':predictions'))
    });
  };

  // Source ownership transfers are not UI edits. The topology transaction
  // has already committed the remapped canonical preferences, and the
  // ordinary owner adapter must adopt them before its next payload capture.
  inference.applyXYPredictionSourceTransfer=({owner,componentKey,payload,write,project})=>{
    if(!owner) return false;
    const field=componentKey==='scatter'?'stats':'regression';
    const preferences=Shared.regressionTools.normalizeXYPredictionPreferences(payload.config?.[field]);
    write(owner,preferences);
    inference.invalidateXYPredictionOutput({owner,componentKey});
    project(owner);
    return true;
  };

  // The host is a projection. History stores the exact tab lifetime and
  // plain preferences; replay never depends on a detached control or on
  // whichever same-component owner happens to be active.
  inference.commitXYPredictionPreference=({owner,componentKey,adapter,key,value})=>{
    const binding=resolveXYPredictionOwner(owner,componentKey);
    if(!binding||!adapter.isCurrentOwner(owner)) return false;
    const regression=Shared.regressionTools;
    const section=componentKey==='scatter'?'stats':'regression';
    const normalize=regression.normalizeXYPredictionPreferences;
    if(!Object.hasOwn(normalize(),key)) return false;
    const readPreferences=()=>normalize(adapter.read(owner));
    const read=()=>({[key]:readPreferences()[key]});
    const next={[key]:normalize({...readPreferences(),[key]:value})[key]};
    const serialize=preferences=>{
      const fields=regression.serializeXYPredictionPreferences(preferences);
      return Object.hasOwn(fields,key)?{[key]:fields[key]}:{};
    };
    const selectConfig=config=>({[section]:Object.hasOwn(config[section]||{},key)?{[key]:config[section][key]}:{}});
    const isLive=()=>{
      const current=resolveXYPredictionOwner(owner,componentKey);
      return adapter.isLive(owner)&&current?.tab===binding.tab;
    };
    return Shared.componentLifecycle.statsCalculation.commitSettings(componentKey,owner,{
      read,next,selectConfig,configChange:{[section]:serialize(next)},isLive,
      label:'Predictions & interpolation',scope:componentKey+'StatsPanel',reason:'xy-prediction-preferences-change',
      sourceHistory:key==='predictionSettings',history:key==='predictionSettings',
      preparePredictionChange(candidate,state){
        const before=readPreferences(),after=normalize({...before,...state});
        const impact=regression.classifyXYPredictionPreferenceChange(before,after);
        if(impact==='none') return null;
        const fit=impact==='scientific'?adapter.prepareFitChange(owner,after):null;
        if(impact==='scientific'&&!fit) return null;
        const outputKey=componentKey+':predictions';
        return {impact,after,fit,
          payload:fit?.changed?adapter.invalidateFitPayload(candidate):candidate,
          outputKeys:impact==='presentation'?[]:[outputKey,...(fit?.changed?adapter.fitOutputKeys:[])],
          retireKeys:impact!=='presentation'&&!after.predictionSettings.enabled?[outputKey]:[]};
      },
      project(_state,_phase,prepared){
        adapter.write(owner,prepared.change.after);
        if(prepared.change.fit) adapter.reconcile(owner,prepared.change.fit);
        if(adapter.isCurrentOwner(owner)) adapter.project(owner);
        resolveXYPredictionOwner(owner,componentKey)?.manager.refresh();
      }
    });
  };

  inference.commitXYOverlayPreference=({owner,componentKey,key,value,read,project,isLive,afterCommit})=>{
    const tab=Shared.componentLifecycle.resolveComponentRuntimeOwner(componentKey,{tabId:owner.tabId})?.tab;
    if(!tab||!isLive()) return false;
    const overlay=Shared.regressionTools.xyOverlay;
    const readState=()=>overlay.read(componentKey,read());
    const next=overlay.edit(componentKey,readState(),key,value);
    if(!next) return false;
    return Shared.undoManager.presentation.commitOwnedConfigFields({
      tab,isLive,read:readState,next,selectConfig:config=>overlay.select(componentKey,config),
      configChange:overlay.serialize(componentKey,next),project,afterCommit,
      xyOverlayPreferences:true,label:'Regression overlay visibility',scope:componentKey+'StatsPanel',reason:'xy-overlay-visibility'
    });
  };

  inference.createXYPredictionPresentation=({componentKey,resolveOwner,adapter})=>({
    read(){
      const owner=resolveOwner();
      if(!owner) return false;
      // A DataViews mount can precede hydration of the runtime controls.
      // The admitted tab payload already owns the saved preference.
      const tab=Shared.componentLifecycle.resolveComponentRuntimeOwner(componentKey,{tabId:owner.tabId})?.tab;
      const section=componentKey==='scatter'?'stats':'regression';
      return tab?.payload?.config?.[section]?.predictionShowIdentities===true;
    },
    write(value){
      const owner=resolveOwner();
      return !!owner&&inference.commitXYPredictionPreference({owner,componentKey,adapter,key:'predictionShowIdentities',value});
    }
  });

  const predictionControlMounts=new WeakMap();
  inference.projectOwnedXYPredictionControls=({host,owner,componentKey,adapter,view})=>{
    if(!host||!owner||!adapter.isCurrentOwner(owner)) return false;
    const api=global.Main.session;
    const tab=api.getActiveTab();
    if(tab?.id!==owner.tabId||tab.type!==componentKey) return false;
    let mount=predictionControlMounts.get(host);
    if(!mount){
      mount={adapter,controller:null};
      const current=owner=>mount.adapter.isCurrentOwner(owner);
      const change=(owner,key,value)=>inference.commitXYPredictionPreference({owner,componentKey,adapter:mount.adapter,key,value});
      mount.controller=inference.createXYPredictionControls(host,{
        isCurrentOwner:current,
        onSettingsChange:(owner,settings)=>change(owner,'predictionSettings',settings),
        onDisclosureChange:(owner,expanded)=>change(owner,'predictionExpanded',expanded),
        allocateTargetId:()=>{
          const bytes=new Uint8Array(16);
          global.crypto.getRandomValues(bytes);
          return 'target-'+Array.from(bytes,value=>value.toString(16).padStart(2,'0')).join('');
        }
      });
      predictionControlMounts.set(host,mount);
    }
    mount.adapter=adapter;
    // The fitted basis can predate an enabled report. Build the report's
    // source catalog independently when that basis has no report projection;
    // do not prime, invalidate or recompute the statistical context.
    const series=view.eligible&&view.settings?.enabled&&view.grouped
      ? (view.series??adapter.readReportSeries(owner)) : [];
    const datasets=(series||[]).filter(entry=>entry.sourceDataset?.datasetId!=null)
      .map(entry=>({id:entry.sourceDataset.datasetId,label:entry.label??entry.name??'Dataset'}));
    return mount.controller.project(owner,{...view,datasets});
  };

  inference.createXYPredictionControls = (host, adapter) => {
    const doc=host.ownerDocument;
    let projection=null;
    const isCurrent=owner => host.isConnected
      && Shared.componentLifecycle.resolveTabIdFromTarget(host)===owner.tabId
      && global.Main.session.getActiveTab()?.id===owner.tabId
      && adapter.isCurrentOwner(owner);
    const normalize=value=>Shared.regressionTools.normalizeXYPredictionSettings(value);
    const numeric=value=>Shared.dataTransforms.toFiniteNumber(value);
    const make=(tag,cls,text)=>{
      const node=doc.createElement(tag);
      if(cls) node.className=cls;
      if(text!=null) node.textContent=text;
      return node;
    };
    const project=(owner,view)=>{
      if(!owner?.tabId||!isCurrent(owner)) return false;
      const settings=normalize(view.settings);
      const datasets=view.datasets.map(({id,label})=>({id,label:String(label)}));
      const key=JSON.stringify([settings,datasets,view.grouped,view.eligible,view.reason,
        view.expanded,view.inheritedConfidence,view.observationUnit,view.modelMode]);
      if(projection?.owner===owner&&projection.key===key) return true;
      const current={owner,key};
      projection=current;
      host.replaceChildren();
      host.hidden=!view.eligible&&!settings.enabled;
      if(host.hidden) return true;
      const details=make('details','fit-specification-foldable xy-prediction-controls');
      details.open=view.expanded===true;
      details.append(make('summary','fit-specification-summary','Predictions & interpolation'));
      const body=make('div','fit-specification-body xy-prediction-controls__body');
      details.append(body);
      host.append(details);
      const live=node=>projection===current&&host.contains(node)&&isCurrent(owner);
      details.addEventListener('toggle',()=>{
        if(live(details)&&details.open!==(view.expanded===true)){
          adapter.onDisclosureChange(owner,details.open);
        }
      });
      if(!view.eligible){
        body.append(make('p','xy-analysis-note',view.reason));
        return true;
      }
      const error=make('p','xy-analysis-note');
      error.setAttribute('role','status');
      const commit=(node,patch)=>{
        if(!live(node)) return;
        adapter.onSettingsChange(owner,normalize({...settings,...patch}));
      };
      const field=(parent,label,node)=>{
        const wrapper=make('label','xy-analysis-field');
        wrapper.append(make('span','stats-analysis-field-label',label),node);
        parent.append(wrapper);
        return node;
      };
      const checkbox=(parent,label,checked,change)=>{
        const wrapper=make('label','graph-control-label xy-prediction-controls__checkbox');
        const node=make('input');
        node.type='checkbox';node.checked=checked;
        node.setAttribute('data-undo-ignore','1');
        wrapper.append(node,make('span',null,label));
        parent.append(wrapper);
        node.addEventListener('change',()=>{if(live(node)) change(node,node.checked);});
        return node;
      };
      const select=(parent,label,entries,value,change)=>{
        const node=field(parent,label,make('select'));
        node.setAttribute('data-undo-ignore','1');
        for(const [id,title] of entries){
          const option=make('option',null,title);option.value=id;node.append(option);
        }
        node.value=value;
        node.addEventListener('change',()=>{if(live(node)) change(node,node.value);});
        return node;
      };
      const input=(parent,label,value,change)=>{
        const node=field(parent,label,make('input'));
        node.type='text';node.inputMode='decimal';node.value=value;
        node.setAttribute('data-undo-ignore','1');
        node.addEventListener('change',()=>{if(live(node)) change(node,node.value);});
        return node;
      };
      const validate=(node,ok,message)=>{
        node.toggleAttribute('aria-invalid',!ok);
        if(!ok) node.setAttribute('aria-invalid','true');
        error.textContent=ok?'':message;
        return ok;
      };
      const button=(parent,label,click)=>{
        const node=make('button','btn',label);node.type='button';
        parent.append(node);
        node.addEventListener('click',()=>{if(live(node)) click(node);});
        return node;
      };
      const section=title=>{
        const node=make('div','xy-prediction-controls__section');
        if(title) node.append(make('h3','xy-prediction-controls__heading',title));
        body.append(node);
        return node;
      };
      const source=section();
      checkbox(source,'Enable predictions and interpolation',settings.enabled,(node,value)=>commit(node,{enabled:value}));
      if(!settings.enabled) return true;
      const unknowns=make('div','xy-prediction-controls__option');
      source.append(unknowns);
      checkbox(unknowns,'Include unknown samples from input table',settings.includeUnknowns,
        (node,value)=>commit(node,{includeUnknowns:value}));
      unknowns.append(make('p','stats-help-text','Use a known X with missing Y for prediction, or a known Y with missing X for interpolation. Only committed, eligible table cells are used.'));
      if(view.grouped){
        const scope=make('div','xy-prediction-controls__option');
        source.append(scope);
        select(scope,'Datasets',[['all','All eligible datasets'],['selected','Selected datasets']],
          settings.datasetIds===null?'all':'selected',(node,value)=>commit(node,{
            datasetIds:value==='all'?null:datasets.map(entry=>entry.id)
          }));
        if(settings.datasetIds!==null){
          const selected=new Set(settings.datasetIds);
          const entries=[...datasets,...settings.datasetIds.filter(id=>!datasets.some(entry=>entry.id===id))
            .map(id=>({id,label:'Unavailable dataset'}))];
          for(const {id,label} of entries){
            const title=entries.filter(entry=>entry.label===label).length>1||!datasets.some(entry=>entry.id===id)
              ? label+' ('+id+')':label;
            checkbox(scope,title,selected.has(id),(node,value)=>{
              const next=new Set(settings.datasetIds);
              if(value) next.add(id);else next.delete(id);
              commit(node,{datasetIds:[...next]});
            });
          }
        }
      }
      const intervals=section('Intervals and extrapolation');
      if(['doseResponse4pl','doseResponse5pl'].includes(view.modelMode)){
        intervals.append(make('p','stats-help-text','Nonlinear intervals use a local Jacobian / t approximation. Inverse intervals are confidence sets and may be unbounded or disconnected.'));
      }
      const grid=make('div','xy-prediction-controls__grid');
      intervals.append(grid);
      select(grid,'Forward interval',[['none','Point estimate'],['mean','Mean response confidence'],
        ['prediction','New observation prediction']],settings.forwardInterval,
        (node,value)=>commit(node,{forwardInterval:value}));
      select(grid,'Inverse interval',[['none','Point estimate'],['mean','Inverse mean confidence'],
        ['prediction','Unknown sample calibration']],settings.inverseInterval,
        (node,value)=>commit(node,{inverseInterval:value}));
      if(settings.includeUnknowns){
        const inherit=['inherit','Same as explicit targets'];
        select(grid,'Unknown-sample forward interval',[inherit,['none','Point estimate'],
          ['mean','Mean response confidence'],['prediction','New observation prediction']],
          settings.unknownForwardInterval??'inherit',
          (node,value)=>commit(node,{unknownForwardInterval:value==='inherit'?null:value}));
        select(grid,'Unknown-sample inverse interval',[inherit,['none','Point estimate'],
          ['mean','Inverse mean confidence'],['prediction','Unknown sample calibration']],
          settings.unknownInverseInterval??'inherit',
          (node,value)=>commit(node,{unknownInverseInterval:value==='inherit'?null:value}));
      }
      const confidence=input(grid,'Report confidence (%) — blank to inherit '+view.inheritedConfidence+'%',
        settings.confidenceLevel??'',(node,value)=>{
          const level=value.trim()===''?null:numeric(value);
          if(validate(node,value.trim()===''||(level!==null&&level>0&&level<100),'Enter a confidence level between 0 and 100.')){
            commit(node,{confidenceLevel:level});
          }
        });
      confidence.placeholder=String(view.inheritedConfidence);
      confidence.classList.add('xy-prediction-controls__number');
      checkbox(intervals,'Allow extrapolation outside fitted standards',settings.allowExtrapolation,
        (node,value)=>commit(node,{allowExtrapolation:value}));
      const targetsSection=section('Prediction and interpolation targets');
      const countLabel=view.observationUnit==='mean'?'Independent row means':'Independent observations';
      const editTarget=(node,id,patch)=>commit(node,{targets:settings.targets.map(target=>
        target.id===id?{...target,...patch}:target)});
      for(const [index,target] of settings.targets.entries()){
        const row=make('div','xy-prediction-controls__target');
        targetsSection.append(row);
        const title=(target.direction==='forward'?'X target':'Y target')+' '+(index+1);
        input(row,title,target.target,(node,value)=>{
          const number=numeric(value);
          if(validate(node,number!==null,'Enter a finite target value.')) editTarget(node,target.id,{target:number});
        });
        if((target.direction==='forward'?settings.forwardInterval:settings.inverseInterval)==='prediction'){
          input(row,countLabel,target.newObservationCount??'',(node,value)=>{
            const count=numeric(value);
            if(validate(node,Number.isSafeInteger(count)&&count>0,'Enter a positive whole number.')){
              editTarget(node,target.id,{newObservationCount:count});
            }
          });
        }
        const remove=button(row,'Remove '+title,node=>commit(node,{targets:settings.targets.filter(entry=>entry.id!==target.id)}));
        remove.classList.add('xy-prediction-controls__remove');
      }
      const add=make('div','xy-prediction-controls__add');
      targetsSection.append(add);
      const direction=select(add,'New target type',[['forward','X → Y (prediction)'],['inverse','Y → X (interpolation)']],
        'forward',()=>{});
      const values=field(add,'Additional targets (one per line or tab-separated)',make('textarea','fit-textarea'));
      values.rows=2;values.setAttribute('data-undo-ignore','1');
      button(add,'Add targets',node=>{
        const parts=values.value.split(/[\r\n\t;]+/).map(value=>value.trim()).filter(Boolean);
        const numbers=parts.map(numeric);
        if(!validate(values,numbers.length>0&&numbers.every(value=>value!==null),'Enter one or more finite target values.')) return;
        const targets=numbers.map(target=>({id:adapter.allocateTargetId(owner),direction:direction.value,
          target,newObservationCount:1}));
        commit(node,{targets:[...settings.targets,...targets]});
      });
      targetsSection.append(error);
      return true;
    };
    return {project,destroy(){projection=null;host.replaceChildren();host.hidden=true;}};
  };

})(window);
