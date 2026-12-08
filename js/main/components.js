(function() {
  "use strict";
  const Main = window.Main = window.Main || {};
  const Shared = window.Shared = window.Shared || {};
  const namespace = Main.components = Main.components || {};
  const componentLayout = Shared.componentLayout = Shared.componentLayout || {};

  function logDebug(...args) {
    if (typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()) {
      console.debug(...args);
    }
  }

  const isNodeLike = typeof process !== 'undefined' && !!process?.versions?.node;
  const COMPONENT_BUNDLES = {
    venn: { browserPath: '../components/venn.js', requirePath: '../components/venn.js' },
    box: { browserPath: '../components/box.js', requirePath: '../components/box.js' },
    scatter: { browserPath: '../components/scatter.js', requirePath: '../components/scatter.js' },
    pca: { browserPath: '../components/pca.js', requirePath: '../components/pca.js' },
    line: { browserPath: '../components/line.js', requirePath: '../components/line.js' },
    heatmap: { browserPath: '../components/heatmap.js', requirePath: '../components/heatmap.js' },
    surface: { browserPath: '../components/surface.js', requirePath: '../components/surface.js' },
    roc: { browserPath: '../components/roc.js', requirePath: '../components/roc.js' },
    survival: { browserPath: '../components/survival.js', requirePath: '../components/survival.js' },
    hist: { browserPath: '../components/hist.js', requirePath: '../components/hist.js' },
    pie: { browserPath: '../components/pie.js', requirePath: '../components/pie.js' }
  };
  const COMPONENT_BUNDLE_DEPENDENCIES = {
    box: [{
      browserPath: '../components/boxIndexedStylesModel.js',
      requirePath: '../components/boxIndexedStylesModel.js'
    }]
  };
  const bundlePromises = new Map();
  const cachedBundles = new Set();

  function loadComponentBundle(type, options = {}) {
    const descriptor = COMPONENT_BUNDLES[type];
    if (!descriptor) {
      logDebug('Debug: loadComponentBundle missing descriptor', { type });
      return Promise.resolve(window.Components?.[type] || null);
    }
    const cached = bundlePromises.get(type);
    if (cached && !options.forceReload) {
      return cached;
    }
    const useRequire = options.forceRequire || (isNodeLike && typeof require === 'function');
    if (useRequire) {
      let component = null;
      try {
        (COMPONENT_BUNDLE_DEPENDENCIES[type] || []).forEach(dependency => require(dependency.requirePath));
        require(descriptor.requirePath);
        component = window.Components?.[type] || null;
        logDebug('Debug: component bundle required via Node', { type, path: descriptor.requirePath, hasComponent: !!component }); // Debug: Node require path
      } catch (err) {
        console.error('components require bundle error', { type, err });
        throw err;
      }
      if (!cachedBundles.has(type)) {
        cachedBundles.add(type);
        logDebug('Debug: component bundle cached', { type, hasComponent: !!component }); // Debug: cache entry established
      } else {
        logDebug('Debug: component bundle reuse', { type, hasComponent: !!component }); // Debug: cache reuse
      }
      const promise = Promise.resolve(component);
      bundlePromises.set(type, promise);
      return promise;
    }

    const dependencies = COMPONENT_BUNDLE_DEPENDENCIES[type] || [];
    const promise = Promise.all(dependencies.map(dependency => import(/* webpackIgnore: true */ dependency.browserPath)))
      .then(() => import(/* webpackIgnore: true */ descriptor.browserPath))
      .then(module => {
        const moduleKeys = module ? Object.keys(module) : [];
        logDebug('Debug: component bundle imported', { type, path: descriptor.browserPath, moduleKeys }); // Debug: import keys
        return window.Components?.[type] || null;
      })
      .then(component => {
        if (!cachedBundles.has(type)) {
          cachedBundles.add(type);
          logDebug('Debug: component bundle cached', { type, hasComponent: !!component }); // Debug: cache entry established
        } else {
          logDebug('Debug: component bundle reuse', { type, hasComponent: !!component }); // Debug: cache reuse
        }
        return component;
      })
      .catch(err => {
        bundlePromises.delete(type);
        throw err;
      });
    bundlePromises.set(type, promise);
    return promise;
  }

  function resolveComponentFromGlobal(name) {
    return window.Components?.[name] || null;
  }

  function invokeComponentLifecycle(name, methodName, args = []) {
    const component = resolveComponentFromGlobal(name);
    const handler = component && typeof component[methodName] === 'function'
      ? component[methodName]
      : null;
    if (!handler) {
      return undefined;
    }
    return handler.apply(component, args);
  }

  const LIFECYCLE_CAPABILITY_METHODS = Object.freeze([
    'activateTab',
    'deactivateTab',
    'disposeTab',
    'captureRuntimeState',
    'applyRuntimeState',
    'captureUiState',
    'applyUiState',
    'awaitReadyForSnapshot',
    'isRenderCacheCurrent',
    'captureRenderCache',
    'canRestoreRenderCache',
    'restoreRenderCache'
  ]);

  function captureDeclaredLifecycleCapabilities(target) {
    if (!target || typeof target !== 'object') {
      return Object.freeze({});
    }
    if (target.__declaredLifecycleCapabilities) {
      return target.__declaredLifecycleCapabilities;
    }
    const declared = {};
    LIFECYCLE_CAPABILITY_METHODS.forEach(methodName => {
      declared[methodName] = typeof target[methodName] === 'function';
    });
    const frozen = Object.freeze(declared);
    Object.defineProperty(target, '__declaredLifecycleCapabilities', {
      configurable: true,
      enumerable: false,
      writable: true,
      value: frozen
    });
    return frozen;
  }

  function markLifecycleFallback(handler) {
    if (typeof handler === 'function') {
      Object.defineProperty(handler, '__graphitixLifecycleFallback', {
        configurable: false,
        enumerable: false,
        writable: false,
        value: true
      });
    }
    return handler;
  }

  function publishLifecycleCapabilities(type, workspace, component = resolveComponentFromGlobal(type)) {
    if (!workspace || typeof workspace !== 'object') {
      return null;
    }
    const workspaceDeclared = captureDeclaredLifecycleCapabilities(workspace);
    const componentDeclared = component?.__declaredLifecycleCapabilities
      || (component ? captureDeclaredLifecycleCapabilities(component) : null);
    const capabilities = {};
    LIFECYCLE_CAPABILITY_METHODS.forEach(methodName => {
      capabilities[methodName] = !!(workspaceDeclared[methodName] || componentDeclared?.[methodName]);
    });
    const frozen = Object.freeze(capabilities);
    Object.defineProperty(workspace, '__lifecycleCapabilities', {
      configurable: true,
      enumerable: false,
      writable: true,
      value: frozen
    });
    workspace.__lifecycleContract = {
      ...frozen,
      roundTripPayload: typeof workspace.roundTripPayload === 'function'
    };
    return frozen;
  }



  function installGenericRenderCacheValidator(workspace, type) {
    if (!workspace || typeof workspace.restoreRenderCache !== 'function' || typeof workspace.canRestoreRenderCache === 'function') {
      return;
    }
    workspace.canRestoreRenderCache = (cache, meta = {}) => {
      const wrapper = meta?.renderCache || null;
      const tabId = String(meta?.tabId || meta?.tab?.id || '').trim() || null;
      const expectedPayloadSignature = meta?.payloadSignature ?? meta?.tab?.payloadSignature ?? null;
      const expectedLayoutSignature = meta?.layoutSignature ?? meta?.tab?.layoutSignature ?? null;
      const ownerTabId = wrapper?.tabId ?? null;
      const ownerType = wrapper?.type ?? type;
      const payloadSignature = wrapper?.payloadSignature ?? null;
      const layoutSignature = wrapper?.layoutSignature ?? null;
      const fragments = cache && typeof cache === 'object'
        ? Object.keys(cache).filter(key => {
            const item = cache[key];
            return !!(item && typeof item === 'object' && (
              'fragment' in item
              || 'count' in item
              || item.__graphitixKind === 'fragment-payload'
              || Array.isArray(item.nodes)
            ));
          })
        : [];
      const preferredGraphicKey = typeof cache?.__graphitixRenderCache?.graphicKey === 'string'
        ? cache.__graphitixRenderCache.graphicKey
        : null;
      const hasRenderableContent = fragments.some(key => {
        const item = cache[key];
        return item?.fragment || Number(item?.count) > 0 || item?.__graphitixKind === 'fragment-payload' || Array.isArray(item?.nodes);
      }) || !!(
        (preferredGraphicKey && cache?.[preferredGraphicKey])
        || cache?.preview
        || cache?.graph
        || cache?.plot
        || cache?.svg
        || cache?.stage
        || cache?.renderState
        || cache?.analysisState
        || cache?.svgRootState
        || cache?.plotStyle
        || cache?.uiState
      );
      let ok = true;
      let reason = null;
      if (!cache || typeof cache !== 'object') {
        ok = false;
        reason = 'missing-cache-object';
      } else if (ownerTabId && tabId && String(ownerTabId) !== tabId) {
        ok = false;
        reason = 'owner-tab-mismatch';
      } else if (ownerType && type && String(ownerType) !== String(type)) {
        ok = false;
        reason = 'owner-type-mismatch';
      } else if (payloadSignature !== null && expectedPayloadSignature !== null && payloadSignature !== expectedPayloadSignature) {
        ok = false;
        reason = 'payload-signature-mismatch';
      } else if (layoutSignature !== null && expectedLayoutSignature !== null && layoutSignature !== expectedLayoutSignature && meta?.renderCache?.archiveBacked !== true) {
        ok = false;
        reason = 'layout-signature-mismatch';
      } else if (!hasRenderableContent) {
        ok = false;
        reason = 'empty-cache';
      }
      if (!ok) {
        logDebug('Debug: generic render cache validation rejected', {
          type,
          tabId,
          reason,
          fragments,
          ownerTabId,
          ownerType
        });
        return false;
      }
      logDebug('Debug: generic render cache validation accepted', {
        type,
        tabId,
        fragments,
        reason: meta?.reason || null
      });
      return true;
    };
  }



  function cloneForLifecycleTest(value) {
    if (value == null) {
      return value;
    }
    try {
      if (typeof structuredClone === 'function') {
        return structuredClone(value);
      }
    } catch (_err) {
      // Fall back to JSON below.
    }
    try {
      return JSON.parse(JSON.stringify(value));
    } catch (_err) {
      return value;
    }
  }

  function stableStringifyForLifecycle(value) {
    const seen = new WeakSet();
    const normalize = input => {
      if (input === null || typeof input !== 'object') {
        return input;
      }
      if (seen.has(input)) {
        return '[Circular]';
      }
      seen.add(input);
      if (Array.isArray(input)) {
        return input.map(item => normalize(item));
      }
      const output = {};
      Object.keys(input).sort().forEach(key => {
        const value = input[key];
        if (typeof value === 'function') {
          return;
        }
        output[key] = normalize(value);
      });
      return output;
    };
    try {
      return JSON.stringify(normalize(value));
    } catch (_err) {
      try { return JSON.stringify(value); } catch (_err2) { return ''; }
    }
  }

  function payloadSignatureForLifecycle(value) {
    try {
      const session = window.Main?.session;
      if (session && typeof session.serializePayloadSignature === 'function') {
        return session.serializePayloadSignature(value);
      }
    } catch (_err) {
      // Fall through to stable stringify.
    }
    return stableStringifyForLifecycle(value);
  }

  function describePayloadRoundTripDrift(before, after) {
    const left = before && typeof before === 'object' ? before : {};
    const right = after && typeof after === 'object' ? after : {};
    const keys = Array.from(new Set([...Object.keys(left), ...Object.keys(right)])).sort();
    return keys.filter(key => payloadSignatureForLifecycle(left[key]) !== payloadSignatureForLifecycle(right[key]));
  }

  function shouldRunPayloadRoundTripSelfTest(meta = {}) {
    if (meta.roundTripSelfTest === false) {
      return false;
    }
    if (meta.roundTripSelfTest === true || meta.forceRoundTripSelfTest === true) {
      return true;
    }
    if (Shared.__payloadRoundTripSelfTest === true || window.GraphitixPayloadRoundTripSelfTest === true) {
      return true;
    }
    try {
      if (window.localStorage?.getItem?.('graphitix.payloadRoundTripSelfTest') === '1') {
        return true;
      }
    } catch (_err) {
      // localStorage may be blocked in some shells.
    }
    const reason = String(meta.reason || '').toLowerCase();
    return Shared.__payloadRoundTripSelfTest !== false && (
      reason.includes('archive-save')
      || reason.includes('pre-save')
      || reason.includes('manual-save')
      || reason.includes('payload-round-trip')
    );
  }

  function runWorkspacePayloadRoundTripSelfTest(workspace, type, payload, meta = {}) {
    if (!workspace || typeof workspace.getPayload !== 'function' || typeof workspace.loadFromPayload !== 'function') {
      return { skipped: true, reason: 'missing-payload-hooks' };
    }
    if (!shouldRunPayloadRoundTripSelfTest(meta)) {
      return { skipped: true, reason: 'disabled' };
    }
    const tabId = meta.tabId || meta.tab?.id || null;
    const reason = meta.reason || 'payload-round-trip-self-test';
    let runtimeSnapshot = null;
    let beforePayload = null;
    let testPayload = null;
    try {
      const payloadReadMeta = {
        ...meta,
        tabId,
        type,
        reason: `${reason}:round-trip-capture`
      };
      try {
        beforePayload = cloneForLifecycleTest(workspace.getPayload(payloadReadMeta));
      } catch (err) {
        console.warn('Debug: payload round-trip self-test could not capture pre-test payload', {
          type,
          tabId,
          reason,
          err: err?.message || String(err)
        });
      }
      try {
        if (typeof workspace.captureRuntimeState === 'function') {
          runtimeSnapshot = cloneForLifecycleTest(workspace.captureRuntimeState({
            ...meta,
            tabId,
            type,
            reason: `${reason}:capture-runtime-before`
          }));
        }
      } catch (err) {
        console.warn('Debug: payload round-trip self-test runtime capture failed', {
          type,
          tabId,
          reason,
          err: err?.message || String(err)
        });
      }
      testPayload = cloneForLifecycleTest(payload || beforePayload || null);
      if (!testPayload || typeof testPayload !== 'object') {
        return { skipped: true, reason: 'missing-payload' };
      }
      const expectedSignature = payloadSignatureForLifecycle(testPayload);
      workspace.loadFromPayload(cloneForLifecycleTest(testPayload), {
        ...meta,
        reason: `${reason}:apply-test-payload`,
        skipDraw: true,
        skipInitialDraw: true,
        skipPayloadSizing: true,
        roundTripSelfTest: true
      });
      const roundTripped = cloneForLifecycleTest(workspace.getPayload({
        ...payloadReadMeta,
        reason: `${reason}:round-trip-readback`
      }));
      const actualSignature = payloadSignatureForLifecycle(roundTripped);
      const ok = !!expectedSignature && expectedSignature === actualSignature;
      const changedTopLevelKeys = ok ? [] : describePayloadRoundTripDrift(testPayload, roundTripped);
      if (!ok) {
        console.warn('Debug: payload round-trip self-test mismatch', {
          type,
          tabId,
          reason,
          changedTopLevelKeys,
          expectedSignatureLength: expectedSignature ? expectedSignature.length : 0,
          actualSignatureLength: actualSignature ? actualSignature.length : 0
        });
      } else {
        logDebug('Debug: payload round-trip self-test passed', {
          type,
          tabId,
          reason,
          signatureLength: expectedSignature.length
        });
      }
      return { ok, skipped: false, expectedSignature, actualSignature, changedTopLevelKeys };
    } catch (err) {
      console.error('payload round-trip self-test error', {
        type,
        tabId,
        reason,
        err
      });
      return { ok: false, error: err?.message || String(err) };
    } finally {
      try {
        if (beforePayload && typeof workspace.loadFromPayload === 'function') {
          workspace.loadFromPayload(cloneForLifecycleTest(beforePayload), {
            ...meta,
            reason: `${reason}:restore-pre-test-payload`,
            skipDraw: true,
            skipInitialDraw: true,
            skipPayloadSizing: true,
            roundTripSelfTestRestore: true
          });
        }
      } catch (err) {
        console.error('payload round-trip self-test restore payload error', { type, tabId, err });
      }
      try {
        if (runtimeSnapshot && typeof workspace.applyRuntimeState === 'function') {
          workspace.applyRuntimeState(runtimeSnapshot, {
            ...meta,
            tabId,
            type,
            reason: `${reason}:restore-runtime-after`
          });
        }
      } catch (err) {
        console.error('payload round-trip self-test restore runtime error', { type, tabId, err });
      }
    }
  }

  function installStandardWorkspaceLifecycle(workspace) {
    if (!workspace || !workspace.type) {
      return workspace;
    }
    const type = workspace.type;
    captureDeclaredLifecycleCapabilities(workspace);
    if (typeof workspace.activateTab !== 'function') {
      workspace.activateTab = (tab, meta) => {
        const component = resolveComponentFromGlobal(type);
        if (component && typeof component.activateTab === 'function') {
          return component.activateTab(tab, meta);
        }
        logDebug('Debug: workspace activateTab noop', { type, tabId: tab?.id || null, reason: meta?.reason || null });
        return undefined;
      };
    }
    if (typeof workspace.deactivateTab !== 'function') {
      workspace.deactivateTab = (tab, meta) => {
        const result = invokeComponentLifecycle(type, 'deactivateTab', [tab, meta]);
        if (typeof result === 'undefined') {
          logDebug('Debug: workspace deactivateTab noop', { type, tabId: tab?.id || null, reason: meta?.reason || null });
        }
        return result;
      };
    }
    if (Shared.componentLifecycle?.attachWorkspace && !workspace.__lifecycleDescriptor) {
      Shared.componentLifecycle.attachWorkspace(workspace, buildWorkspaceLifecycleDescriptor(type, workspace));
    }
    if (typeof workspace.disposeTab !== 'function') {
      workspace.disposeTab = (tab, meta) => {
        const result = invokeComponentLifecycle(type, 'disposeTab', [tab, meta]);
        try {
          window.Shared?.hot?.disposeTableForTab?.(type, tab?.id || meta?.tabId || null, {
            reason: meta?.reason || 'workspace-dispose-tab',
            type
          });
        } catch (err) {
          console.error('workspace disposeTab table cleanup error', { type, tabId: tab?.id || null, err });
        }
        return result;
      };
    }
    if (typeof workspace.captureRuntimeState !== 'function') {
      workspace.captureRuntimeState = meta => {
        const captured = invokeComponentLifecycle(type, 'captureRuntimeState', [meta]);
        return captured && typeof captured === 'object' ? captured : null;
      };
    }
    if (typeof workspace.applyRuntimeState !== 'function') {
      workspace.applyRuntimeState = (snapshot, meta) => invokeComponentLifecycle(type, 'applyRuntimeState', [snapshot, meta]);
    }
    if (typeof workspace.captureUiState !== 'function') {
      workspace.captureUiState = meta => {
        const component = resolveComponentFromGlobal(type);
        return typeof component?.captureUiState === 'function'
          ? (component.captureUiState(meta || {}) || null)
          : null;
      };
    }
    if (typeof workspace.applyUiState !== 'function') {
      workspace.applyUiState = (state, meta) => {
        const component = resolveComponentFromGlobal(type);
        return typeof component?.applyUiState === 'function'
          ? component.applyUiState(state, meta || {})
          : false;
      };
    }
    if (typeof workspace.awaitReadyForSnapshot !== 'function') {
      workspace.awaitReadyForSnapshot = meta => {
        const component = resolveComponentFromGlobal(type);
        if (component && typeof component.awaitReadyForSnapshot === 'function') {
          return component.awaitReadyForSnapshot({ ...(meta || {}), componentKey: type, type });
        }
        return Shared.componentLifecycle?.awaitReadyForSnapshot?.(component || workspace, { ...(meta || {}), componentKey: type, type })
          || Promise.resolve({ ok: true, type, skipped: true, reason: 'missing-componentLifecycle' });
      };
    }
    if (typeof workspace.isRenderCacheCurrent !== 'function') {
      workspace.isRenderCacheCurrent = meta => {
        const component = resolveComponentFromGlobal(type);
        return typeof component?.isRenderCacheCurrent === 'function'
          ? component.isRenderCacheCurrent({ ...(meta || {}), componentKey: type, type }) !== false
          : true;
      };
    }
    if (typeof workspace.roundTripPayload !== 'function' || workspace.roundTripPayload.__legacyRoundTripPayload === true) {
      workspace.roundTripPayload = (payload, meta) => Shared.componentLifecycle?.roundTripPayload?.(workspace, payload, { ...(meta || {}), componentKey: type, type })
        || runWorkspacePayloadRoundTripSelfTest(workspace, type, payload, meta || {});
    }
    installGenericRenderCacheValidator(workspace, type);
    publishLifecycleCapabilities(type, workspace);
    logDebug('Debug: workspace lifecycle contract installed', { type, contract: workspace.__lifecycleContract });
    return workspace;
  }

  function installComponentLifecycleDefaults(type, component) {
    if (!component || typeof component !== 'object') {
      return component;
    }
    captureDeclaredLifecycleCapabilities(component);
    const lifecycleDescriptor = Shared.componentLifecycle?.getDescriptor?.(type) || null;
    if (lifecycleDescriptor) {
      Shared.componentLifecycle?.attachComponent?.(type, component, lifecycleDescriptor);
      lifecycleDescriptor.component = component;
      component.__lifecycleDescriptor = lifecycleDescriptor;
      component.__stateModel = component.__stateModel || lifecycleDescriptor.stateModel || Shared.componentLifecycle?.createStateModel?.(type, {
        payload: () => ({}),
        runtime: () => ({}),
        ui: () => ({}),
        layout: () => ({}),
        cache: () => ({}),
        async: () => ({})
      }) || null;
      component.__asyncScope = component.__asyncScope || lifecycleDescriptor.asyncScope || Shared.componentLifecycle?.createAsyncScope?.(type) || null;
      component.__componentKey = component.__componentKey || type;
    }
    if (typeof component.deactivateTab !== 'function') {
      component.deactivateTab = markLifecycleFallback((tab, meta) => {
        logDebug('Debug: component deactivateTab noop', { type, tabId: tab?.id || null, reason: meta?.reason || null });
        return false;
      });
    }
    if (typeof component.disposeTab !== 'function') {
      component.disposeTab = markLifecycleFallback((tab, meta) => {
        try {
          window.Shared?.hot?.disposeTableForTab?.(type, tab?.id || meta?.tabId || null, {
            reason: meta?.reason || 'component-dispose-tab',
            type
          });
        } catch (err) {
          console.error('component disposeTab table cleanup error', { type, tabId: tab?.id || null, err });
        }
        logDebug('Debug: component disposeTab default complete', { type, tabId: tab?.id || null, reason: meta?.reason || null });
        return true;
      });
    }
    if (typeof component.captureRuntimeState !== 'function') {
      component.captureRuntimeState = markLifecycleFallback(() => null);
    }
    if (typeof component.applyRuntimeState !== 'function') {
      component.applyRuntimeState = markLifecycleFallback(() => false);
    }
    if (typeof component.captureUiState !== 'function') {
      component.captureUiState = markLifecycleFallback(() => null);
    }
    if (typeof component.applyUiState !== 'function') {
      component.applyUiState = markLifecycleFallback(() => false);
    }
    if (typeof component.awaitReadyForSnapshot !== 'function') {
      component.awaitReadyForSnapshot = meta => Shared.componentLifecycle?.awaitReadyForSnapshot?.(component, { ...(meta || {}), componentKey: type, type })
        || Promise.resolve({ ok: true, type, skipped: true, reason: 'missing-componentLifecycle' });
    }
    component.__lifecycleDefaultsInstalled = true;
    return component;
  }

  function normalizeComponentEnsureOptions(component, ensureOptions) {
    const source = ensureOptions && typeof ensureOptions === 'object'
      ? ensureOptions
      : {};
    if (component?.ready === true) {
      return source;
    }
    const requestedPassiveProjection = source.liveDomFastPath === true
      || source.liveDomReuse === true
      || source.passiveControls === true;
    if (!requestedPassiveProjection) {
      return source;
    }
    const normalized = {
      ...source,
      liveDomFastPath: false,
      liveDomReuse: false,
      passiveControls: false
    };
    logDebug('Debug: uninitialized component passive projection promoted to full initialization', {
      component: component?.__componentKey || null,
      tabId: source.tabId || source.tab?.id || null,
      reason: source.reason || 'component-ensure'
    });
    return normalized;
  }

  function isEnsureOwnerCurrent(name, options) {
    const meta = options?.ensureOptions;
    const tabId = meta?.tabId || meta?.tab?.id;
    if (!tabId) return true;
    const state = Main.session?.workspaceState;
    if (state?.activeTabId && state.activeTabId !== tabId) return false;
    if (meta.tab && state?.tabs && !state.tabs.includes(meta.tab)) return false;
    if (meta.workspaceActivationToken !== undefined
      && Main.domControls?.isActivationCurrent?.(meta.workspaceActivationToken) === false) return false;
    const rootOwner = meta.root?.getAttribute?.('data-workspace-tab-id');
    if (rootOwner && rootOwner !== tabId) return false;
    return !meta.type || meta.type === name;
  }

  function ensureComponent(name, options = {}) {
    if (!isEnsureOwnerCurrent(name, options)) return resolveComponentFromGlobal(name);
    const component = installComponentLifecycleDefaults(name, resolveComponentFromGlobal(name));
    if (component && WORKSPACES?.[name]) {
      publishLifecycleCapabilities(name, WORKSPACES[name], component);
    }
    if (component && !options.forceReload) {
      try {
        let ensureResult = null;
        const ensureOptions = normalizeComponentEnsureOptions(component, options.ensureOptions);
        if (typeof component.ensure === 'function') {
          ensureResult = component.ensure(ensureOptions);
        } else if (typeof component.init === 'function') {
          ensureResult = component.init(ensureOptions);
        }
        if (ensureResult && typeof ensureResult.then === 'function') {
          return ensureResult.then(() => {
            logDebug('Debug: ensureComponent resolved async (cached)', { name, ready: !!component.ready });
            return component;
          });
        }
        logDebug('Debug: ensureComponent resolved synchronously (cached)', { name, ready: !!component.ready });
        return component;
      } catch (err) {
        console.error('ensureComponent error during cached component ensure', {
          name,
          message: err?.message || String(err)
        });
        return component;
      }
    }

    return loadComponentBundle(name, options).then(() => {
      // Bundle loading is asynchronous. Recheck before invoking setup, not merely
      // after it has already rebound controls, table managers and active mirrors.
      if (!isEnsureOwnerCurrent(name, options)) return resolveComponentFromGlobal(name);
      const loadedComponent = installComponentLifecycleDefaults(name, resolveComponentFromGlobal(name));
      if (loadedComponent && WORKSPACES?.[name]) {
        publishLifecycleCapabilities(name, WORKSPACES[name], loadedComponent);
      }
      if (!loadedComponent) {
        logDebug('Debug: ensureComponent missing global export', { name });
        return null;
      }
      let ensureResult = null;
      const ensureOptions = normalizeComponentEnsureOptions(loadedComponent, options.ensureOptions);
      if (typeof loadedComponent.ensure === 'function') {
        ensureResult = loadedComponent.ensure(ensureOptions);
      } else if (typeof loadedComponent.init === 'function') {
        ensureResult = loadedComponent.init(ensureOptions);
      }
      return Promise.resolve(ensureResult).then(() => {
        logDebug('Debug: ensureComponent resolved', { name, ready: !!loadedComponent.ready }); // Debug: ensure completion
        return loadedComponent;
      });
    }).catch(err => {
      console.error('ensureComponent error', {
        name,
        message: err?.message || String(err)
      });
      return resolveComponentFromGlobal(name) || null;
    });
  }

  function ensureWorkspaceComponent(type, options) {
    return ensureComponent(type, {
      ensureOptions: options || {}
    });
  }

  namespace.getLifecycleDescriptor = type => Shared.componentLifecycle?.getDescriptor?.(type) || null;
  namespace.getLifecycleCapabilities = type => ({ ...(WORKSPACES?.[type]?.__lifecycleCapabilities || {}) });
  namespace.getLifecycleSpecs = () => ({ ...WORKSPACE_LIFECYCLE_SPECS });

  namespace.loadComponentBundle = function loadComponentBundleForExternal(type, options) {
    return loadComponentBundle(type, options || {});
  };

  namespace.preloadAllBundlesSync = function preloadAllBundlesSync() {
    Object.keys(COMPONENT_BUNDLES).forEach(type => {
      try {
        const promise = loadComponentBundle(type, { forceRequire: true });
        bundlePromises.set(type, promise);
      } catch (err) {
        console.error('components preload error', { type, err });
      }
    });
  };

  function createRegistryDrawScheduler(componentKey, componentName = componentKey) {
    const registryAsyncOwner = { __componentKey: componentKey };
    const runRegistryDraw = (options = {}) => {
      const meta = options?.__workspaceSessionMeta || null;
      const tabId = options?.tabId || meta?.tabId || null;
      const reason = options?.reason || options?.source || null;
      if (Shared.workspaceTabs?.isSessionMetaCurrent && !Shared.workspaceTabs.isSessionMetaCurrent(componentKey, meta)) {
        logDebug('Debug: registry draw skipped stale tab session', {
          componentKey,
          tabId: meta?.tabId || null,
          sessionGeneration: meta?.sessionGeneration || 0,
          reason
        });
        Shared.componentLifecycle?.emitLifecycleEvent?.({ componentKey, tabId, action: 'draw-skipped-stale-session', reason });
        return;
      }
      if (Shared.componentLifecycle?.shouldSuppressDraw?.(componentKey, { ...(options || {}), tabId, reason })) {
        logDebug('Debug: registry draw suppressed by lifecycle transaction', { componentKey, tabId, reason });
        Shared.componentLifecycle?.emitLifecycleEvent?.({ componentKey, tabId, action: 'draw-suppressed', reason, details: { source: options?.source || null } });
        return;
      }
      const draw = window.Components?.[componentName]?.draw;
      if (typeof draw === 'function') {
        Shared.componentLifecycle?.emitLifecycleEvent?.({ componentKey, tabId, action: 'draw-executed', reason, details: { scheduler: 'registry' } });
        return draw(options || {});
      }
      return undefined;
    };
    const raw = Shared.componentLifecycle?.createTabScopedFrameDebouncer
      ? Shared.componentLifecycle.createTabScopedFrameDebouncer(registryAsyncOwner, componentKey, runRegistryDraw, { reason: 'registry-draw-frame' })
      : runRegistryDraw;
    const scheduled = Shared.workspaceTabs?.createTabScopedScheduler
      ? Shared.workspaceTabs.createTabScopedScheduler({
          componentKey,
          debugLabel: `registry-${componentKey}`,
          getTabId: options => options?.tabId || options?.workspaceTabId || options?.tab?.id || null,
          scheduleRaw: raw
        })
      : raw;
    return scheduled;
  };

  function resolveWorkspacePreviewSvg(type, tab) {
    const tabId = tab?.id || null;
    const mountedRoot = Shared.workspaceTabs?.getMountedRoot?.(tabId, type) || null;
    const hostRoot = mountedRoot || document.getElementById(`${type}Page`) || null;
    if (!hostRoot || typeof hostRoot.querySelector !== 'function') {
      return null;
    }
    const isUiIconSvg = node => {
      if (!node || String(node.nodeName || '').toLowerCase() !== 'svg') {
        return false;
      }
      const className = String(node.getAttribute?.('class') || '').toLowerCase();
      if (className.includes('resizer-options-icon')) {
        return true;
      }
      const ariaHidden = String(node.getAttribute?.('aria-hidden') || '').toLowerCase() === 'true';
      const focusable = String(node.getAttribute?.('focusable') || '').toLowerCase() === 'false';
      const hasPlotMarkers = !!node.querySelector?.('[data-export-layer], [data-layer], [data-venn-trace-id], [data-upset-trace-id]');
      if (ariaHidden && focusable && !hasPlotMarkers) {
        return true;
      }
      if (node.closest?.('.workspace-toolbar, .resizer-control-tray, .resizer-options, .resizer-options-menu, button')) {
        return true;
      }
      return false;
    };
    const hasPlotMarkers = node => !!node?.querySelector?.('[data-export-layer], [data-layer], [data-venn-trace-id], [data-upset-trace-id]');
    const isLikelyPlotSvg = node => {
      if (!node || String(node.nodeName || '').toLowerCase() !== 'svg') {
        return false;
      }
      if (isUiIconSvg(node)) {
        return false;
      }
      if (node.getAttribute?.('data-preview-source') === 'true') {
        return true;
      }
      if (hasPlotMarkers(node)) {
        return true;
      }
      const viewBox = String(node.getAttribute?.('viewBox') || '').trim();
      if (viewBox) {
        const parts = viewBox.split(/[\s,]+/).map(item => Number.parseFloat(item));
        if (parts.length === 4 && Number.isFinite(parts[2]) && Number.isFinite(parts[3])) {
          if (parts[2] < 80 || parts[3] < 80) {
            return false;
          }
        }
      }
      const width = Number.parseFloat(node.getAttribute?.('width'));
      const height = Number.parseFloat(node.getAttribute?.('height'));
      if (Number.isFinite(width) && Number.isFinite(height) && (width < 80 || height < 80)) {
        return false;
      }
      return true;
    };
    const tagged = hostRoot.querySelector('.svgbox svg[data-preview-source="true"], svg[data-preview-source="true"]');
    if (isLikelyPlotSvg(tagged)) {
      return tagged;
    }
    const candidates = Array.from(hostRoot.querySelectorAll('.svgbox svg, svg[data-preview-source="true"]'));
    const likely = candidates.filter(isLikelyPlotSvg);
    if (!likely.length) {
      return null;
    }
    return likely.find(node => hasPlotMarkers(node))
      || likely.find(node => !node.closest('.workspace-toolbar, .resizer-control-tray, .resizer-options, .resizer-options-menu, button'))
      || likely[0]
      || null;
  }

  function createPrimaryGraphPublicationValidator(type, selectors, contentSelectors = null) {
    const scopedSelectors = Array.isArray(selectors)
      ? selectors.slice()
      : [selectors];
    const scopedContentSelectors = Array.isArray(contentSelectors)
      ? contentSelectors.slice()
      : (contentSelectors ? [contentSelectors] : []);
    return meta => {
      const validator = Shared.componentLifecycle?.hasRenderableGraphContent;
      if (typeof validator !== 'function') {
        return null;
      }
      const root = meta?.root
        || Shared.workspaceTabs?.getMountedRoot?.(meta?.tab || meta?.tabId || null, type)
        || null;
      return validator(root, {
        selectors: scopedSelectors,
        contentSelectors: scopedContentSelectors,
        allowText: false
      });
    };
  }

  const scheduleDrawBoxplot = createRegistryDrawScheduler('box', 'box');
  const scheduleDrawScatter = createRegistryDrawScheduler('scatter', 'scatter');
  const scheduleDrawPca = createRegistryDrawScheduler('pca', 'pca');
  const scheduleDrawLine = createRegistryDrawScheduler('line', 'line');
  const scheduleDrawHeatmap = options => window.Components?.heatmap?.scheduleDraw?.(options || {});
  const scheduleDrawSurface = createRegistryDrawScheduler('surface', 'surface');
  const scheduleDrawHist = createRegistryDrawScheduler('hist', 'hist');
  const scheduleDrawPie = createRegistryDrawScheduler('pie', 'pie');
  const scheduleDrawSurvival = createRegistryDrawScheduler('survival', 'survival');
  const scheduleDraw = {
    boxplot: scheduleDrawBoxplot,
    scatter: scheduleDrawScatter,
    pca: scheduleDrawPca,
    line: scheduleDrawLine,
    heatmap: scheduleDrawHeatmap,
    hist: scheduleDrawHist,
    pie: scheduleDrawPie,
    survival: scheduleDrawSurvival
  };

  function isFinitePayloadNumber(value) {
    if (value == null || (typeof value === 'string' && !value.trim())) {
      return false;
    }
    return Number.isFinite(Number(value));
  }

  function resolvePayloadAnalysisMatrix(payload) {
    const activeViewId = payload?.activeDataViewId || payload?.dataViews?.activeViewId || null;
    const views = Array.isArray(payload?.dataViews?.views) ? payload.dataViews.views : [];
    const activeView = activeViewId ? views.find(view => String(view?.id || '') === String(activeViewId)) : null;
    return Array.isArray(activeView?.data) ? activeView.data : payload?.data;
  }

  function resolvePayloadExclusions(payload) {
    const exclusions = payload?.exclusions && typeof payload.exclusions === 'object' ? payload.exclusions : {};
    const rows = new Set((Array.isArray(exclusions.rows) ? exclusions.rows : []).map(Number).filter(Number.isInteger));
    const cols = new Set((Array.isArray(exclusions.cols) ? exclusions.cols : []).map(Number).filter(Number.isInteger));
    const cells = new Set((Array.isArray(exclusions.cells) ? exclusions.cells : []).map(pair => {
      if (!Array.isArray(pair) || pair.length < 2) return '';
      const row = Number(pair[0]);
      const col = Number(pair[1]);
      return Number.isInteger(row) && Number.isInteger(col) ? `${row}:${col}` : '';
    }).filter(Boolean));
    return { rows, cols, cells };
  }

  function getRenderablePayloadRows(type, payload) {
    const matrix = resolvePayloadAnalysisMatrix(payload);
    if (!Array.isArray(matrix)) return [];
    const config = payload?.config && typeof payload.config === 'object' ? payload.config : {};
    const tableFormat = String(config.tableFormat || config.replicateMode || '').toLowerCase();
    const viewMode = String(config.viewMode || '').toLowerCase();
    let structuralRows = 1;
    if (type === 'box' && tableFormat === 'grouped') structuralRows = 2;
    if (type === 'pca') structuralRows = tableFormat === 'grouped' ? 3 : 2;
    if (type === 'line' && (tableFormat === 'grouped' || tableFormat === '3d' || viewMode === '3d')) structuralRows = 2;
    const exclusions = resolvePayloadExclusions(payload);
    const rows = [];
    for (let rowIndex = structuralRows; rowIndex < matrix.length; rowIndex += 1) {
      if (exclusions.rows.has(rowIndex) || !Array.isArray(matrix[rowIndex])) continue;
      const row = matrix[rowIndex].map((value, colIndex) => (
        exclusions.cols.has(colIndex) || exclusions.cells.has(`${rowIndex}:${colIndex}`) ? null : value
      ));
      rows.push(row);
    }
    return rows;
  }

  function hasRenderablePayloadData(type, payload) {
    const normalizedType = String(type || payload?.type || '').trim().toLowerCase();
    if (payload?.config?.inputData !== undefined) {
      return Shared.summaryData.hasRenderablePayload(payload);
    }
    if (normalizedType === 'venn') {
      const data = payload?.data && typeof payload.data === 'object' ? payload.data : {};
      const hasList = ['listA', 'listB', 'listC'].some(key => String(data[key] || '').trim().length > 0);
      const hasCounts = ['nA', 'nB', 'nC', 'nAB', 'nAC', 'nBC', 'nABC'].some(key => Number(data[key]) > 0);
      return hasList || hasCounts;
    }
    const rows = getRenderablePayloadRows(normalizedType, payload);
    if (!rows.length) return false;
    const finiteCount = row => row.reduce((count, value) => count + (isFinitePayloadNumber(value) ? 1 : 0), 0);
    if (normalizedType === 'surface') return rows.some(row => finiteCount(row) >= 3);
    if (normalizedType === 'scatter' || normalizedType === 'line') return rows.some(row => finiteCount(row) >= 2);
    if (normalizedType === 'pca') return rows.filter(row => finiteCount(row) >= 2).length >= 2;
    if (normalizedType === 'survival') {
      return rows.some(row => String(row[0] == null ? '' : row[0]).trim()
        && isFinitePayloadNumber(row[1])
        && isFinitePayloadNumber(row[2]));
    }
    if (normalizedType === 'pie') {
      return rows.some(row => String(row[0] == null ? '' : row[0]).trim() && row.slice(1).some(isFinitePayloadNumber));
    }
    if (normalizedType === 'roc') {
      const labels = new Set();
      rows.forEach(row => {
        if (String(row[0] == null ? '' : row[0]).trim() && isFinitePayloadNumber(row[1])) labels.add(String(row[0]));
      });
      return labels.size >= 2;
    }
    return rows.some(row => row.some(isFinitePayloadNumber));
  }
  logDebug('Debug: main tab-scoped lifecycle schedulers ready', { schedulers: ['boxplot', 'scatter', 'pca', 'line', 'heatmap', 'hist', 'pie', 'survival'] });

  const WORKSPACES = {
    venn: {
      type: 'venn',
      tabLabel: 'Venn',
      perTabDomInstances: true,
      element: document.getElementById('vennPage'),
      ensure: options => ensureWorkspaceComponent('venn', options),
      draw: meta => window.Components?.venn?.draw?.(meta || {}),
      getPreviewSvg: tab => window.Components?.venn?.getThumbnailSvg?.(tab) || window.Components?.venn?.getPreviewSvg?.(tab),
      hasRenderedGraph: meta => window.Components?.venn?.hasRenderedGraph?.(meta),
      getPayload: (meta) => window.Components?.venn?.getPayload?.(meta || {}),      loadFromPayload: (payload, options) => window.Components?.venn?.loadFromPayload?.(payload, options),
      createEmptyPayload: () => window.Components?.venn?.createEmptyPayload?.(),
      captureRenderCache: meta => window.Components?.venn?.captureRenderCache?.(meta),
      canRestoreRenderCache: (cache, meta) => window.Components?.venn?.canRestoreRenderCache?.(cache, meta),
      restoreRenderCache: (cache, meta) => window.Components?.venn?.restoreRenderCache?.(cache, meta),
      getLayoutState: options => componentLayout.captureStateFor?.('venn', options || {}),
      getDefaultLayoutState: options => componentLayout.getDefaultStateFor?.('venn', options || {}),
      applyLayoutState: (state, options) => componentLayout.applyStateFor?.('venn', state, options || {})
    },
    box: {
      type: 'box',
      tabLabel: 'Box Plot',
      perTabDomInstances: true,
      element: document.getElementById('boxPage'),
      ensure: options => ensureWorkspaceComponent('box', options),
      draw: meta => window.Components?.box?.draw?.(meta || {}),
      getPreviewSvg: tab => window.Components?.box?.getThumbnailSvg?.(tab) || window.Components?.box?.getPreviewSvg?.(tab),
      getPayload: (meta) => window.Components?.box?.getPayload?.(meta || {}),      loadFromPayload: (payload, options) => window.Components?.box?.loadFromPayload?.(payload, options),
      applyColorSchemePayload: (payload, options) => window.Components?.box?.applyColorSchemePayload?.(payload, options),
      createEmptyPayload: () => window.Components?.box?.createEmptyPayload?.(),
      activateTab: (tab, meta) => window.Components?.box?.activateTab?.(tab, meta),
      captureRenderCache: meta => window.Components?.box?.captureRenderCache?.(meta),
      canRestoreRenderCache: (cache, meta) => window.Components?.box?.canRestoreRenderCache?.(cache, meta),
      restoreRenderCache: (cache, meta) => window.Components?.box?.restoreRenderCache?.(cache, meta),
      rehydrateCartesianLayoutState: meta => window.Components?.box?.rehydrateCartesianLayoutState?.(meta),
      hasRenderedGraph: meta => window.Components?.box?.hasRenderedGraph?.(meta),
      captureUiState: (meta) => window.Components?.box?.captureUiState?.(meta || {}) || null,
      applyUiState: (state, meta) => window.Components?.box?.applyUiState?.(state, meta || {}),
      getLayoutState: options => componentLayout.captureStateFor?.('box', options || {}),
      getDefaultLayoutState: options => componentLayout.getDefaultStateFor?.('box', options || {}),
      applyLayoutState: (state, options) => componentLayout.applyStateFor?.('box', state, options || {})
    },
    scatter: {
      type: 'scatter',
      tabLabel: 'Scatter',
      perTabDomInstances: true,
      element: document.getElementById('scatterPage'),
      ensure: options => ensureWorkspaceComponent('scatter', options),
      draw: meta => window.Components?.scatter?.draw?.(meta || {}),
      getPreviewSvg: tab => window.Components?.scatter?.getPreviewSvg?.(tab) || window.Components?.scatter?.getThumbnailSvg?.(tab),
      getPayload: (meta) => window.Components?.scatter?.getPayload?.(meta || {}),      loadFromPayload: (payload, options) => window.Components?.scatter?.loadFromPayload?.(payload, options),
      applyColorSchemePayload: (payload, options) => window.Components?.scatter?.applyColorSchemePayload?.(payload, options),
      createEmptyPayload: () => window.Components?.scatter?.createEmptyPayload?.(),
      activateTab: (tab, meta) => window.Components?.scatter?.activateTab?.(tab, meta),
      captureRenderCache: meta => window.Components?.scatter?.captureRenderCache?.(meta),
      canRestoreRenderCache: (cache, meta) => window.Components?.scatter?.canRestoreRenderCache?.(cache, meta),
      restoreRenderCache: (cache, meta) => window.Components?.scatter?.restoreRenderCache?.(cache, meta),
      hasRenderedGraph: meta => window.Components?.scatter?.hasRenderedGraph?.(meta),
      captureUiState: (meta) => window.Components?.scatter?.captureUiState?.(meta || {}) || null,
      applyUiState: (state, meta) => window.Components?.scatter?.applyUiState?.(state, meta || {}),
      getLayoutState: options => componentLayout.captureStateFor?.('scatter', options || {}),
      getDefaultLayoutState: options => componentLayout.getDefaultStateFor?.('scatter', options || {}),
      applyLayoutState: (state, options) => componentLayout.applyStateFor?.('scatter', state, options || {})
    },
    pca: {
      type: 'pca',
      tabLabel: 'PCA / MDS',
      perTabDomInstances: true,
      element: document.getElementById('pcaPage'),
      ensure: options => ensureWorkspaceComponent('pca', options),
      draw: meta => scheduleDrawPca(meta || {}),
      getPreviewSvg: tab => resolveWorkspacePreviewSvg('pca', tab),
      hasRenderedGraph: meta => window.Components?.pca?.hasRenderedGraph?.(meta),
      getPayload: (meta) => window.Components?.pca?.getPayload?.(meta || {}),
      getColorSchemeContext: (meta) => window.Components?.pca?.getColorSchemeContext?.(meta || {}),      loadFromPayload: (payload, options) => window.Components?.pca?.loadFromPayload?.(payload, options),
      applyColorSchemePayload: (payload, options) => window.Components?.pca?.applyColorSchemePayload?.(payload, options),
      createEmptyPayload: () => window.Components?.pca?.createEmptyPayload?.(),
      activateTab: (tab, meta) => window.Components?.pca?.activateTab?.(tab, meta),
      captureRenderCache: meta => window.Components?.pca?.captureRenderCache?.(meta),
      canRestoreRenderCache: (cache, meta) => window.Components?.pca?.canRestoreRenderCache?.(cache, meta),
      restoreRenderCache: (cache, meta) => window.Components?.pca?.restoreRenderCache?.(cache, meta),
      captureUiState: (meta) => window.Components?.pca?.captureUiState?.(meta || {}) || null,
      applyUiState: (state, meta) => window.Components?.pca?.applyUiState?.(state, meta || {}),
      getLayoutState: options => componentLayout.captureStateFor?.('pca', options || {}),
      getDefaultLayoutState: options => componentLayout.getDefaultStateFor?.('pca', options || {}),
      applyLayoutState: (state, options) => componentLayout.applyStateFor?.('pca', state, options || {})
    },
    line: {
      type: 'line',
      tabLabel: 'Line Graph',
      perTabDomInstances: true,
      element: document.getElementById('linePage'),
      ensure: options => ensureWorkspaceComponent('line', options),
      draw: meta => scheduleDrawLine(meta || {}),
      getPreviewSvg: tab => window.Components?.line?.getPreviewSvg?.(tab) || window.Components?.line?.getThumbnailSvg?.(tab) || resolveWorkspacePreviewSvg('line', tab),
      hasRenderedGraph: createPrimaryGraphPublicationValidator('line', ['#linePlot'], ['#lineSvg [data-series]', 'canvas']),
      getPayload: (meta) => window.Components?.line?.getPayload?.(meta || {}),
      getColorSchemePayload: meta => window.Components?.line?.getColorSchemePayload?.(meta || {}) || null,      loadFromPayload: (payload, options) => window.Components?.line?.loadFromPayload?.(payload, options),
      applyColorSchemePayload: (payload, options) => window.Components?.line?.applyColorSchemePayload?.(payload, options),
      createEmptyPayload: () => window.Components?.line?.createEmptyPayload?.(),
      activateTab: (tab, meta) => window.Components?.line?.activateTab?.(tab, meta),
      captureRenderCache: meta => window.Components?.line?.captureRenderCache?.(meta),
      canRestoreRenderCache: (cache, meta) => window.Components?.line?.canRestoreRenderCache?.(cache, meta),
      restoreRenderCache: (cache, meta) => window.Components?.line?.restoreRenderCache?.(cache, meta),
      captureUiState: (meta) => window.Components?.line?.captureUiState?.(meta || {}) || null,
      applyUiState: (state, meta) => window.Components?.line?.applyUiState?.(state, meta || {}),
      getLayoutState: options => componentLayout.captureStateFor?.('line', options || {}),
      getDefaultLayoutState: options => componentLayout.getDefaultStateFor?.('line', options || {}),
      applyLayoutState: (state, options) => componentLayout.applyStateFor?.('line', state, options || {})
    },
    heatmap: {
      type: 'heatmap',
      tabLabel: 'Heatmap',
      perTabDomInstances: true,
      element: document.getElementById('heatmapPage'),
      ensure: options => ensureWorkspaceComponent('heatmap', options),
      draw: meta => window.Components?.heatmap?.draw?.(meta || {}),
      getPreviewSvg: tab => window.Components?.heatmap?.getPreviewSvg?.(tab) || resolveWorkspacePreviewSvg('heatmap', tab),
      getPayload: (meta) => window.Components?.heatmap?.getPayload?.(meta || {}),
      loadFromPayload: (payload, options) => window.Components?.heatmap?.loadFromPayload?.(payload, options),
      applyColorSchemePayload: (payload, options) => window.Components?.heatmap?.applyColorSchemePayload?.(payload, options),
      createEmptyPayload: () => window.Components?.heatmap?.createEmptyPayload?.(),
      activateTab: (tab, meta) => window.Components?.heatmap?.activateTab?.(tab, meta),
      captureRenderCache: meta => window.Components?.heatmap?.captureRenderCache?.(meta),
      canRestoreRenderCache: (cache, meta) => window.Components?.heatmap?.canRestoreRenderCache?.(cache, meta),
      restoreRenderCache: (cache, meta) => window.Components?.heatmap?.restoreRenderCache?.(cache, meta),
      hasRenderedGraph: createPrimaryGraphPublicationValidator('heatmap', ['#heatmapSvg'], [
        '[data-export-layer="heatmap-cells"] rect:not([data-heatmap-cell-hit-layer])',
        '[data-export-layer="heatmap-cells"] path[data-heatmap-vector-cell-bucket]',
        '[data-export-layer="heatmap-cells"] [data-heatmap-cell-value]',
        '[data-export-layer="heatmap-cells"] canvas',
        '[data-export-layer="heatmap-cells"] img[data-graphitix-render-cache-canvas-bitmap="true"]',
        '[data-export-layer="heatmap-cells"] img[data-graphitix-render-cache-canvas-restored="true"]',
        '[data-export-layer="heatmap-cells"] image[data-heatmap-raster-export="1"]'
      ]),
      captureUiState: (meta) => window.Components?.heatmap?.captureUiState?.(meta || {}) || null,
      applyUiState: (state, meta) => window.Components?.heatmap?.applyUiState?.(state, meta || {}),
      getLayoutState: options => componentLayout.captureStateFor?.('heatmap', options || {}),
      getDefaultLayoutState: options => componentLayout.getDefaultStateFor?.('heatmap', options || {}),
      applyLayoutState: (state, options) => componentLayout.applyStateFor?.('heatmap', state, options || {})
    },
    surface: {
      type: 'surface',
      tabLabel: 'Surface Plot',
      perTabDomInstances: true,
      element: document.getElementById('surfacePage'),
      ensure: options => ensureWorkspaceComponent('surface', options),
      draw: meta => scheduleDrawSurface(meta || {}),
      getPreviewSvg: tab => resolveWorkspacePreviewSvg('surface', tab),
      hasRenderedGraph: createPrimaryGraphPublicationValidator('surface', ['#surfaceSvg'], ['.surface-face', '.surface-point']),
      getPayload: (meta) => window.Components?.surface?.getPayload?.(meta || {}),      loadFromPayload: (payload, options) => window.Components?.surface?.loadFromPayload?.(payload, options),
      createEmptyPayload: () => window.Components?.surface?.createEmptyPayload?.(),
      activateTab: (tab, meta) => window.Components?.surface?.activateTab?.(tab, meta),
      captureRenderCache: meta => window.Components?.surface?.captureRenderCache?.(meta),
      canRestoreRenderCache: (cache, meta) => window.Components?.surface?.canRestoreRenderCache?.(cache, meta),
      restoreRenderCache: (cache, meta) => window.Components?.surface?.restoreRenderCache?.(cache, meta),
      captureUiState: (meta) => window.Components?.surface?.captureUiState?.(meta || {}) || null,
      applyUiState: (state, meta) => window.Components?.surface?.applyUiState?.(state, meta || {}),
      getLayoutState: options => componentLayout.captureStateFor?.('surface', options || {}),
      getDefaultLayoutState: options => componentLayout.getDefaultStateFor?.('surface', options || {}),
      applyLayoutState: (state, options) => componentLayout.applyStateFor?.('surface', state, options || {})
    },
    roc: {
      type: 'roc',
      tabLabel: 'ROC / PR',
      perTabDomInstances: true,
      element: document.getElementById('rocPage'),
      ensure: options => ensureWorkspaceComponent('roc', options),
      draw: meta => window.Components?.roc?.draw?.(meta || {}),
      getPreviewSvg: tab => resolveWorkspacePreviewSvg('roc', tab),
      hasRenderedGraph: meta => window.Components?.roc?.hasRenderedGraph?.(meta),
      getPayload: (meta) => window.Components?.roc?.getPayload?.(meta || {}),
      getColorSchemePayload: meta => window.Components?.roc?.getColorSchemePayload?.(meta || {}) || null,      loadFromPayload: (payload, options) => window.Components?.roc?.loadFromPayload?.(payload, options),
      createEmptyPayload: () => window.Components?.roc?.createEmptyPayload?.(),
      activateTab: (tab, meta) => window.Components?.roc?.activateTab?.(tab, meta),
      captureRenderCache: meta => window.Components?.roc?.captureRenderCache?.(meta),
      canRestoreRenderCache: (cache, meta) => window.Components?.roc?.canRestoreRenderCache?.(cache, meta),
      restoreRenderCache: (cache, meta) => window.Components?.roc?.restoreRenderCache?.(cache, meta),
      captureUiState: (meta) => window.Components?.roc?.captureUiState?.(meta || {}) || null,
      applyUiState: (state, meta) => window.Components?.roc?.applyUiState?.(state, meta || {}),
      getLayoutState: options => componentLayout.captureStateFor?.('roc', options || {}),
      getDefaultLayoutState: options => componentLayout.getDefaultStateFor?.('roc', options || {}),
      applyLayoutState: (state, options) => componentLayout.applyStateFor?.('roc', state, options || {})
    },
    survival: {
      type: 'survival',
      tabLabel: 'Survival',
      perTabDomInstances: true,
      element: document.getElementById('survivalPage'),
      ensure: options => ensureWorkspaceComponent('survival', options),
      draw: meta => scheduleDrawSurvival(meta || {}),
      getPreviewSvg: tab => resolveWorkspacePreviewSvg('survival', tab),
      hasRenderedGraph: createPrimaryGraphPublicationValidator('survival', ['#survivalPlot'], ['#survivalSvg path[data-group]']),
      getPayload: (meta) => window.Components?.survival?.getPayload?.(meta || {}),      loadFromPayload: (payload, options) => window.Components?.survival?.loadFromPayload?.(payload, options),
      createEmptyPayload: () => window.Components?.survival?.createEmptyPayload?.(),
      activateTab: (tab, meta) => window.Components?.survival?.activateTab?.(tab, meta),
      captureRenderCache: meta => window.Components?.survival?.captureRenderCache?.(meta),
      canRestoreRenderCache: (cache, meta) => window.Components?.survival?.canRestoreRenderCache?.(cache, meta),
      restoreRenderCache: (cache, meta) => window.Components?.survival?.restoreRenderCache?.(cache, meta),
      captureUiState: (meta) => window.Components?.survival?.captureUiState?.(meta || {}) || null,
      applyUiState: (state, meta) => window.Components?.survival?.applyUiState?.(state, meta || {}),
      getLayoutState: options => componentLayout.captureStateFor?.('survival', options || {}),
      getDefaultLayoutState: options => componentLayout.getDefaultStateFor?.('survival', options || {}),
      applyLayoutState: (state, options) => componentLayout.applyStateFor?.('survival', state, options || {})
    },
    hist: {
      type: 'hist',
      tabLabel: 'Histogram',
      perTabDomInstances: true,
      element: document.getElementById('histPage'),
      ensure: options => ensureWorkspaceComponent('hist', options),
      draw: meta => scheduleDrawHist(meta || {}),
      getPreviewSvg: tab => resolveWorkspacePreviewSvg('hist', tab),
      hasRenderedGraph: createPrimaryGraphPublicationValidator('hist', ['#histPlot'], ['#histSvg [data-hist-bar="1"]']),
      getPayload: (meta) => window.Components?.hist?.getPayload?.(meta || {}),      loadFromPayload: (payload, options) => window.Components?.hist?.loadFromPayload?.(payload, options),
      createEmptyPayload: () => window.Components?.hist?.createEmptyPayload?.(),
      activateTab: (tab, meta) => window.Components?.hist?.activateTab?.(tab, meta),
      captureRenderCache: meta => window.Components?.hist?.captureRenderCache?.(meta),
      canRestoreRenderCache: (cache, meta) => window.Components?.hist?.canRestoreRenderCache?.(cache, meta),
      restoreRenderCache: (cache, meta) => window.Components?.hist?.restoreRenderCache?.(cache, meta),
      captureUiState: (meta) => window.Components?.hist?.captureUiState?.(meta || {}) || null,
      applyUiState: (state, meta) => window.Components?.hist?.applyUiState?.(state, meta || {}),
      getLayoutState: options => componentLayout.captureStateFor?.('hist', options || {}),
      getDefaultLayoutState: options => componentLayout.getDefaultStateFor?.('hist', options || {}),
      applyLayoutState: (state, options) => componentLayout.applyStateFor?.('hist', state, options || {})
    },
    pie: {
      type: 'pie',
      tabLabel: 'Proportion',
      perTabDomInstances: true,
      element: document.getElementById('piePage'),
      ensure: options => ensureWorkspaceComponent('pie', options),
      draw: meta => scheduleDrawPie(meta || {}),
      getPreviewSvg: tab => window.Components?.pie?.getThumbnailSvg?.(tab) || window.Components?.pie?.getPreviewSvg?.(tab) || resolveWorkspacePreviewSvg('pie', tab),
      hasRenderedGraph: createPrimaryGraphPublicationValidator('pie', ['#piePlot'], ['#pieSvg [data-pie-trace="1"]']),
      getPayload: (meta) => window.Components?.pie?.getPayload?.(meta || {}),      loadFromPayload: (payload, options) => window.Components?.pie?.loadFromPayload?.(payload, options),
      createEmptyPayload: () => window.Components?.pie?.createEmptyPayload?.(),
      activateTab: (tab, meta) => window.Components?.pie?.activateTab?.(tab, meta),
      captureRenderCache: meta => window.Components?.pie?.captureRenderCache?.(meta),
      canRestoreRenderCache: (cache, meta) => window.Components?.pie?.canRestoreRenderCache?.(cache, meta),
      restoreRenderCache: (cache, meta) => window.Components?.pie?.restoreRenderCache?.(cache, meta),
      captureUiState: (meta) => window.Components?.pie?.captureUiState?.(meta || {}) || null,
      applyUiState: (state, meta) => window.Components?.pie?.applyUiState?.(state, meta || {}),
      getLayoutState: options => componentLayout.captureStateFor?.('pie', options || {}),
      getDefaultLayoutState: options => componentLayout.getDefaultStateFor?.('pie', options || {}),
      applyLayoutState: (state, options) => componentLayout.applyStateFor?.('pie', state, options || {})
    }
  };

  Object.keys(WORKSPACES).forEach(type => {
    WORKSPACES[type].executeCommand = (command, payload = {}) => {
      const component = window.Components?.[type];
      if (typeof component?.executeDesktopCommand !== 'function') {
        return { status: 'skipped', reason: 'component-command-unavailable' };
      }
      return component.executeDesktopCommand(command, payload);
    };
    WORKSPACES[type].hasRenderablePayload = (payload, meta = {}) => {
      const componentCheck = window.Components?.[type]?.hasRenderablePayload;
      if (typeof componentCheck === 'function') {
        return !!componentCheck(payload, meta);
      }
      return hasRenderablePayloadData(type, payload);
    };
  });

  const WORKSPACE_LIFECYCLE_SPECS = {
    venn: {
      payloadKeys: Object.freeze(['type', 'data', 'style', 'notes', 'analysis']),
      root: { pageId: 'vennPage', sentinelSelector: '#vennHot' },
      table: { wrapperSelector: '#vennHotWrapper', containerSelector: '#vennHot' },
      renderCache: { selectors: ['#vennGraphPanel svg', '#vennPlot svg', 'svg', 'canvas'], graphSelectors: ['#vennGraphPanel svg', 'svg'], markupPattern: /(<svg\b|data-venn-trace-id|data-upset-trace-id)/i }
    },
    box: {
      payloadKeys: Object.freeze(['type', 'data', 'exclusions', 'config']),
      root: { pageId: 'boxPage', sentinelSelector: '#boxPlot' },
      table: { wrapperSelector: '#boxTablePanel', containerSelector: '#boxTablePanel' },
      renderCache: { selectors: ['#boxPlot svg', '#boxPlot canvas', 'svg', 'canvas'], graphSelectors: ['#boxPlot svg', '#boxPlot canvas', 'svg', 'canvas'], markupPattern: /(<svg\b|<canvas\b|data-significance|data-export-layer)/i }
    },
    scatter: {
      payloadKeys: Object.freeze(['type', 'data', 'exclusions', 'series', 'config']),
      root: { pageId: 'scatterPage', sentinelSelector: '#scatterHot' },
      table: { wrapperSelector: '#scatterHotWrapper', containerSelector: '#scatterHot' },
      renderCache: { selectors: ['#scatterPlot svg', '#scatterPlot canvas', 'svg', 'canvas'], graphSelectors: ['#scatterPlot svg', '#scatterPlot canvas', 'svg', 'canvas'], markupPattern: /(<svg\b|<canvas\b|data-export-layer|data-layer)/i }
    },
    pca: {
      payloadKeys: Object.freeze(['type', 'data', 'exclusions', 'stats', 'config']),
      root: { pageId: 'pcaPage', sentinelSelector: '#pcaHot' },
      table: { wrapperSelector: '#pcaHotWrapper', containerSelector: '#pcaHot' },
      renderCache: { selectors: ['#pcaPlot svg', '#pcaScreePlot svg', 'svg', 'canvas'], graphSelectors: ['#pcaPlot svg', '#pcaScreePlot svg', 'svg'], markupPattern: /(<svg\b|id=["']pcaSvg["']|id=["']pcaScreePlot["'])/i }
    },
    line: {
      payloadKeys: Object.freeze(['type', 'data', 'exclusions', 'series', 'config']),
      root: { pageId: 'linePage', sentinelSelector: '#lineHot' },
      table: { wrapperSelector: '#lineHotWrapper', containerSelector: '#lineHot' },
      renderCache: { selectors: ['#linePlot svg', '#linePlot canvas', 'svg', 'canvas'], graphSelectors: ['#linePlot svg', '#linePlot canvas', 'svg', 'canvas'], markupPattern: /(<svg\b|<canvas\b|data-export-layer|data-layer)/i }
    },
    heatmap: {
      payloadKeys: Object.freeze(['type', 'data', 'exclusions', 'filters', 'dataViews', 'activeDataViewId', 'stats', 'renderModelCache', 'config']),
      root: { pageId: 'heatmapPage', sentinelSelector: '#heatmapHot' },
      table: { wrapperSelector: '#heatmapHotWrapper', containerSelector: '#heatmapHot' },
      renderCache: { selectors: ['#heatmapSvg', '#heatmapGraphPanel svg', 'svg', 'canvas'], graphSelectors: ['#heatmapSvg', '#heatmapGraphPanel svg', 'svg'], markupPattern: /(<svg\b|id=["']heatmapSvg["'])/i }
    },
    surface: {
      payloadKeys: Object.freeze(['type', 'data', 'exclusions', 'config']),
      root: { pageId: 'surfacePage', sentinelSelector: '#surfaceHot' },
      table: { wrapperSelector: '#surfaceHotWrapper', containerSelector: '#surfaceHot' },
      renderCache: { selectors: ['#surfaceSvg', '#surfaceGraphPanel svg', 'svg', 'canvas'], graphSelectors: ['#surfaceSvg', '#surfaceGraphPanel svg', 'svg'], markupPattern: /(<svg\b|id=["']surfaceSvg["'])/i }
    },
    roc: {
      payloadKeys: Object.freeze(['type', 'data', 'exclusions', 'stats', 'config']),
      root: { pageId: 'rocPage', sentinelSelector: '#rocHot' },
      table: { wrapperSelector: '#rocHotWrapper', containerSelector: '#rocHot' },
      renderCache: { selectors: ['#rocPlot svg', 'svg', 'canvas'], graphSelectors: ['#rocPlot svg', 'svg'], markupPattern: /(<svg\b|id=["']rocSvg["'])/i }
    },
    survival: {
      payloadKeys: Object.freeze(['type', 'data', 'exclusions', 'stats', 'config']),
      root: { pageId: 'survivalPage', sentinelSelector: '#survivalHot' },
      table: { wrapperSelector: '#survivalHotWrapper', containerSelector: '#survivalHot' },
      renderCache: { selectors: ['#survivalPlot svg', 'svg', 'canvas'], graphSelectors: ['#survivalPlot svg', 'svg'], markupPattern: /(<svg\b|id=["']survivalSvg["'])/i }
    },
    hist: {
      payloadKeys: Object.freeze(['type', 'data', 'exclusions', 'config']),
      root: { pageId: 'histPage', sentinelSelector: '#histHot' },
      table: { wrapperSelector: '#histHotWrapper', containerSelector: '#histHot' },
      renderCache: { selectors: ['#histPlot svg', 'svg', 'canvas'], graphSelectors: ['#histPlot svg', 'svg'], markupPattern: /(<svg\b|id=["']histSvg["'])/i }
    },
    pie: {
      payloadKeys: Object.freeze(['type', 'data', 'exclusions', 'config']),
      root: { pageId: 'piePage', sentinelSelector: '#pieHot' },
      table: { wrapperSelector: '#pieHotWrapper', containerSelector: '#pieHot' },
      renderCache: { selectors: ['#piePlot svg', 'svg', 'canvas'], graphSelectors: ['#piePlot svg', 'svg'], markupPattern: /(<svg\b|id=["']pieSvg["'])/i }
    }
  };

  function buildWorkspaceLifecycleDescriptor(type, workspace) {
    const spec = WORKSPACE_LIFECYCLE_SPECS[type] || {};
    return {
      componentKey: type,
      type,
      workspace,
      root: spec.root || {},
      table: {
        ...(spec.table || {}),
        getInstance: () => window.Components?.[type]?.hot || window.Components?.[type]?.grid || null
      },
      payload: {
        documentedTopLevelKeys: Array.isArray(spec.payloadKeys) ? spec.payloadKeys.slice() : [],
        get: () => workspace.getPayload?.(),
        load: (payload, options) => workspace.loadFromPayload?.(payload, options),
        createEmpty: () => workspace.createEmptyPayload?.(),
        hasRenderableData: (payload, meta) => workspace.hasRenderablePayload?.(payload, meta)
      },
      runtime: {
        capture: meta => workspace.captureRuntimeState?.(meta),
        apply: (snapshot, meta) => workspace.applyRuntimeState?.(snapshot, meta)
      },
      layout: {
        capture: meta => workspace.getLayoutState?.(meta),
        apply: (state, meta) => workspace.applyLayoutState?.(state, meta)
      },
      renderCache: spec.renderCache || {},
      snapshot: {
        isIdle: meta => window.Components?.[type]?.isIdleForSnapshot?.(meta),
        cancelPendingWork: (tab, meta) => window.Components?.[type]?.deactivateTab?.(tab, { ...(meta || {}), reason: meta?.reason || 'descriptor-cancel-pending-work' })
      },
      draw: {
        run: meta => workspace.draw?.(meta),
        acceptsMeta: true
      }
    };
  }

  Object.keys(WORKSPACES).forEach(type => {
    const descriptor = buildWorkspaceLifecycleDescriptor(type, WORKSPACES[type]);
    Shared.componentLifecycle?.register?.(descriptor);
    installStandardWorkspaceLifecycle(WORKSPACES[type]);
  });

  namespace.scheduleDraw = scheduleDraw;
  namespace.scheduleDrawBoxplot = scheduleDrawBoxplot;
  namespace.scheduleDrawScatter = scheduleDrawScatter;
  namespace.scheduleDrawPca = scheduleDrawPca;
  namespace.scheduleDrawLine = scheduleDrawLine;
  namespace.scheduleDrawHeatmap = scheduleDrawHeatmap;
  namespace.scheduleDrawSurface = scheduleDrawSurface;
  namespace.scheduleDrawHist = scheduleDrawHist;
  namespace.scheduleDrawPie = scheduleDrawPie;
  namespace.scheduleDrawSurvival = scheduleDrawSurvival;
  namespace.hasRenderablePayloadData = hasRenderablePayloadData;
  namespace.ensureComponent = ensureComponent;
  namespace.registry = WORKSPACES;
  namespace.get = type => WORKSPACES[type] || null;
  logDebug('Debug: Main components module initialized', { workspaceCount: Object.keys(WORKSPACES).length });
})();
