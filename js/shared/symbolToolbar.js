(function(global){
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  if(!Shared.chartStyle?.dimensionField && typeof require === 'function') require('./chartStyle.js');
  if(!Shared.styleUndo && typeof require === 'function'){
    try{ require('./styleUndo.js'); }catch(err){}
  }

  function isDebugEnabled(){
    try{
      return !Shared.isDebugEnabled || Shared.isDebugEnabled();
    }catch(err){
      return true;
    }
  }

  function debugLog(message, payload){
    if(!isDebugEnabled()){
      return;
    }
    if(payload === undefined){
      console.debug('[symbolToolbar] ' + message);
      return;
    }
    console.debug('[symbolToolbar] ' + message, payload);
  }

  function getUndoManager(){
    return Shared.styleUndo?.getUndoManager?.() || null;
  }

  function clampNumeric(value, min, fallback){
    const numeric = Number(value);
    if(!Number.isFinite(numeric)){
      return fallback;
    }
    return Math.max(min, numeric);
  }

  function resolveShapeOptions(options){
    if(Array.isArray(options) && options.length){
      return options;
    }
    if(typeof Shared.getShapePickerOptions === 'function'){
      const resolved = Shared.getShapePickerOptions();
      if(Array.isArray(resolved) && resolved.length){
        return resolved;
      }
    }
    return [{ value: 'circle', label: 'Circle' }];
  }

  function encodeScopeValueInternal(kind, dataset){
    const scopeKind = String(kind == null ? '' : kind).trim();
    if(!scopeKind){ return ''; }
    const datasetValue = dataset == null ? '' : String(dataset).trim();
    if(!datasetValue){
      return scopeKind;
    }
    return `${scopeKind}::${encodeURIComponent(datasetValue)}`;
  }

  function decodeScopeValueInternal(value){
    const raw = String(value == null ? '' : value).trim();
    if(!raw){
      return { raw: '', kind: '', dataset: '' };
    }
    const tokenIndex = raw.indexOf('::');
    if(tokenIndex <= 0){
      return { raw, kind: raw, dataset: '' };
    }
    const kind = String(raw.slice(0, tokenIndex) || '').trim();
    const encodedDataset = raw.slice(tokenIndex + 2);
    let dataset = encodedDataset;
    try{
      dataset = decodeURIComponent(encodedDataset);
    }catch(err){}
    const normalizedDataset = String(dataset == null ? '' : dataset).trim();
    return {
      raw,
      kind: kind || raw,
      dataset: normalizedDataset
    };
  }

  Shared.encodeScopeValue = function encodeScopeValue(kind, dataset){
    return encodeScopeValueInternal(kind, dataset);
  };
  Shared.decodeScopeValue = function decodeScopeValue(value){
    return decodeScopeValueInternal(value);
  };

  function readFirstNonEmpty(values){
    if(!Array.isArray(values)){ return ''; }
    for(let i = 0; i < values.length; i += 1){
      const value = values[i];
      if(value == null){ continue; }
      const text = String(value).trim();
      if(text){ return text; }
    }
    return '';
  }

  function toDataAttrName(value){
    const raw = String(value == null ? '' : value).trim();
    if(!raw){ return ''; }
    return raw
      .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
      .replace(/_/g, '-')
      .toLowerCase();
  }

  function inferScopeDatasetLabel(optionValue, target){
    if(!target){ return ''; }
    const ds = target.dataset || {};
    const getAttr = name => {
      if(!name || typeof target.getAttribute !== 'function'){ return ''; }
      const value = target.getAttribute(name);
      return value == null ? '' : String(value).trim();
    };
    const normalized = String(optionValue == null ? '' : optionValue).trim().toLowerCase();
    if(!normalized){ return ''; }
    if(normalized === 'series'){
      return readFirstNonEmpty([
        ds.series,
        getAttr('data-series'),
        ds.group,
        getAttr('data-group'),
        ds.dist,
        getAttr('data-dist')
      ]);
    }
    if(normalized === 'trace'){
      return readFirstNonEmpty([
        ds.upsetTraceId,
        getAttr('data-upset-trace-id'),
        ds.vennTraceId,
        getAttr('data-venn-trace-id'),
        ds.traceId,
        getAttr('data-trace-id'),
        ds.trace,
        getAttr('data-trace')
      ]);
    }
    if(normalized === 'label'){
      return readFirstNonEmpty([
        target.__scatterPointData?.label,
        target.__pcaPointData?.label,
        ds.label,
        getAttr('data-label')
      ]);
    }
    const dataAttr = toDataAttrName(optionValue);
    return readFirstNonEmpty([
      ds[optionValue],
      dataAttr ? getAttr(`data-${dataAttr}`) : ''
    ]);
  }

  function normalizeScopeOptionsInternal(options, context, scopeCfg){
    const list = Array.isArray(options) ? options : [];
    const ctx = context || {};
    const cfg = scopeCfg && typeof scopeCfg === 'object' ? scopeCfg : {};
    const target = ctx.target || null;
    const datasetLabels = cfg.datasetLabels && typeof cfg.datasetLabels === 'object'
      ? cfg.datasetLabels
      : {};
    const genericLabels = new Set(['trace', 'series', 'label', 'dataset', 'scope']);
    const mapped = list.map(option => {
      const source = option && typeof option === 'object' ? option : {};
      const value = source.value == null ? '' : String(source.value);
      const lowerValue = value.trim().toLowerCase();
      const rawLabel = source.label == null ? value : String(source.label);
      const trimmedLabel = rawLabel.trim();
      const lowerLabel = trimmedLabel.toLowerCase();
      const isGlobal = lowerValue === 'global';
      const explicitDataset = source.datasetLabel == null ? '' : String(source.datasetLabel).trim();
      const mappedDataset = datasetLabels[value] == null ? '' : String(datasetLabels[value]).trim();
      const inferredDataset = inferScopeDatasetLabel(value, target);
      const isGeneric = !trimmedLabel || genericLabels.has(lowerLabel) || lowerLabel === lowerValue;
      let nextLabel = trimmedLabel || value;
      if(isGlobal){
        nextLabel = 'Global';
      }else if(explicitDataset){
        nextLabel = explicitDataset;
      }else if(mappedDataset){
        nextLabel = mappedDataset;
      }else if(isGeneric && inferredDataset){
        nextLabel = inferredDataset;
      }
      return {
        ...source,
        value,
        label: nextLabel,
        __isGlobal: isGlobal
      };
    });
    const globals = [];
    const others = [];
    mapped.forEach(option => {
      if(option.__isGlobal){
        globals.push(option);
      }else{
        others.push(option);
      }
    });
    return globals.length ? globals.concat(others) : mapped;
  }

  Shared.normalizeScopeOptions = function normalizeScopeOptions(options, context, scopeCfg){
    return normalizeScopeOptionsInternal(options, context, scopeCfg);
  };

  function resolveOwnerTabId(config, anchor){
    const cfg = config && typeof config === 'object' ? config : {};
    const explicit = String(cfg.ownerTabId || cfg.tabId || cfg.workspaceTabId || '').trim();
    if(explicit){ return explicit; }
    let cursor = anchor || cfg.target || null;
    while(cursor && cursor !== global.document){
      const candidate = String(cursor.dataset?.workspaceTabId || cursor.dataset?.tabId || '').trim();
      if(candidate){ return candidate; }
      cursor = cursor.parentElement || cursor.parentNode || null;
    }
    try{
      return String(global.Main?.session?.getActiveTab?.()?.id || '').trim() || null;
    }catch(_err){
      return null;
    }
  }

  function ensureToolbarHost(anchor, scopeId, doc){
    if(!anchor){ return null; }
    let host = anchor.nextElementSibling && anchor.nextElementSibling.classList && anchor.nextElementSibling.classList.contains('font-toolbar-host')
      ? anchor.nextElementSibling
      : null;
    if(!host){
      host = doc.createElement('div');
      host.className = 'font-toolbar-host';
      host.dataset.fontToolbarScope = scopeId || 'symbol';
      host.style.display = 'none';
      anchor.insertAdjacentElement('afterend', host);
    }
    return host;
  }

  function resetHostPresentation(host, options){
    if(!host){ return; }
    const opts = options || {};
    const keepVisible = !!opts.keepVisible;
    try{
      Array.from(host.classList || []).forEach(cls => {
        if(typeof cls !== 'string' || cls.indexOf('font-toolbar-host--') !== 0){ return; }
        if(keepVisible && cls === 'font-toolbar-host--visible'){ return; }
        host.classList.remove(cls);
      });
    }catch(e){
      if(!keepVisible){
        host.classList.remove('font-toolbar-host--visible');
      }
    }
    host.style.removeProperty('grid-auto-flow');
    host.style.removeProperty('grid-auto-columns');
    host.style.removeProperty('column-gap');
    host.style.removeProperty('row-gap');
    host.style.removeProperty('align-items');
    host.style.removeProperty('justify-content');
    host.style.removeProperty('overflow-x');
    host.style.removeProperty('overflow-y');
    host.style.removeProperty('min-width');
    host.style.removeProperty('max-width');
    host.style.removeProperty('width');
    const dock = host.closest('.workspace-toolbar__dock');
    if(dock){
      dock.style.removeProperty('min-width');
      dock.style.removeProperty('max-width');
      dock.style.removeProperty('width');
      if(!keepVisible){
        dock.classList.remove('workspace-toolbar__dock--active');
      }
    }
  }

  function hideOtherVisibleHosts(currentHost, doc){
    doc.querySelectorAll('.font-toolbar-host.font-toolbar-host--visible').forEach(host => {
      if(host !== currentHost){
        hideHost(host);
      }
    });
  }

  function hideHost(host){
    if(!host){ return; }
    host.__fillPatternPickerClose?.();
    const toolbarApi = Shared.getWorkspaceToolbarApi();
    if(typeof toolbarApi.hideHost === 'function'){
      toolbarApi.hideHost(host);
      return;
    }
    resetHostPresentation(host, { keepVisible: false });
    host.style.display = 'none';
    const dock = host.closest('.workspace-toolbar__dock');
    if(dock){
      dock.classList.remove('workspace-toolbar__dock--active');
    }
  }

  Shared.symbolToolbar = Shared.symbolToolbar || {};

  Shared.symbolToolbar.refreshActive = function refreshActiveSymbolToolbar(scope){
    let refreshed = false;
    document.querySelectorAll('.font-toolbar-host--visible').forEach(host => {
      if(scope && host.dataset.fontToolbarScope !== scope) return;
      if(typeof host.__symbolToolbarRefresh !== 'function') return;
      if(host.__symbolToolbarRefresh()) refreshed = true;
    });
    return refreshed;
  };

  Shared.symbolToolbar.show = function showSymbolToolbar(config){
    const cfg = config || {};
    const doc = cfg.document || global.document;
    if(!doc){ return null; }
    const anchor = typeof cfg.anchorId === 'string' ? doc.getElementById(cfg.anchorId) : cfg.anchor;
    if(!anchor){ return null; }
    const ownerTabId = resolveOwnerTabId(cfg, anchor);
    if(ownerTabId){
      Shared.workspaceToolbar?.finishTabOwnedNumericDrag?.(ownerTabId, {
        commit: true,
        reason: 'symbol-toolbar-replaced'
      });
    }
    const hostOverride = cfg.host && cfg.host.nodeType === 1 ? cfg.host : null;
    const host = hostOverride || ensureToolbarHost(anchor, cfg.scopeId, doc);
    if(!host){ return null; }
    host.__fillPatternPickerClose?.();
    host.__fillPatternPickerClose = null;
    const appendToHost = cfg.appendToHost === true;
    const shouldClearHost = cfg.clearHost === true || (!appendToHost && cfg.clearHost !== false);
    if(!appendToHost){
      resetHostPresentation(host, { keepVisible: false });
    }
    hideOtherVisibleHosts(host, doc);

    const panelTitleText = typeof cfg.panelTitle === 'string' && cfg.panelTitle.trim()
      ? cfg.panelTitle.trim()
      : 'Symbol';
    const className = cfg.formClass || 'workspace-toolbar__form workspace-toolbar__form--single scatter-format-controls';
    const normalizedClassName = /\badditional-line-controls-panel__row\b/.test(className)
      ? className
      : `${className} additional-line-controls-panel__row`;
    const toolbarApi = Shared.getWorkspaceToolbarApi();
    const formatStyleNumericDisplay = (value, step) => {
      const numeric = Number(value);
      if(!Number.isFinite(numeric)){ return '0'; }
      return toolbarApi.formatNumericValue?.(numeric, step || 'any', { maxPrecision: 2 })
        || String(Math.round(numeric * 100) / 100);
    };
    const sharedPanel = toolbarApi.createSubPanel({
      panelClass: 'workspace-toolbar__panel--symbol',
      role: 'toolbar',
      ariaLabel: panelTitleText,
      title: panelTitleText,
      rowClass: normalizedClassName
    });
    const panel = sharedPanel.panel;
    const wrap = sharedPanel.row;
    panel.dataset.ribbonProvider = cfg.ribbonProvider || 'symbol';
    if(cfg.formDataKey){
      wrap.dataset[cfg.formDataKey] = '1';
    }

    const makeInput = (labelText, inputEl, extraClass) => {
      const classNames = ['additional-line-controls-panel__field'];
      if(extraClass){
        String(extraClass)
          .split(/\s+/)
          .filter(Boolean)
          .forEach(cls => classNames.push(cls));
      }
      if(inputEl && inputEl.classList){
        inputEl.classList.add('workspace-toolbar__input-control');
        const tagName = String(inputEl.tagName || '').toUpperCase();
        if(tagName === 'SELECT'){
          inputEl.classList.add('additional-line-controls-panel__input', 'additional-line-controls-panel__input--select');
        }else if(tagName === 'INPUT' && inputEl.type === 'number'){
          inputEl.classList.add('additional-line-controls-panel__input', 'additional-line-controls-panel__input--small');
        }
      }
      const fieldParts = toolbarApi.createLabeledField({
        fieldClass: classNames.join(' '),
        label: labelText,
        labelClass: 'additional-line-controls-panel__field-label',
        control: inputEl
      });
      return fieldParts.field;
    };

    const scopeCfg = cfg.scope || {};
    const scopeSelect = doc.createElement('select');
    scopeSelect.className = 'workspace-toolbar__select';
    scopeSelect.setAttribute('data-undo-ignore', '1');
    const scopeOptions = Shared.normalizeScopeOptions(Array.isArray(scopeCfg.options) ? scopeCfg.options : [], { target: cfg.target }, scopeCfg);
    scopeOptions.forEach(option => {
      const opt = doc.createElement('option');
      opt.value = option.value;
      opt.textContent = option.label || option.value;
      opt.disabled = !!option.disabled;
      if(option.scopeDataset != null){
        opt.dataset.scopeDataset = String(option.scopeDataset);
      }
      if(option.scopeKind != null){
        opt.dataset.scopeKind = String(option.scopeKind);
      }
      if(option.scopeKey != null){
        opt.dataset.scopeKey = String(option.scopeKey);
      }
      scopeSelect.appendChild(opt);
    });
    if(scopeSelect.options.length){
      const desiredRaw = typeof scopeCfg.value === 'string' ? scopeCfg.value : scopeSelect.options[0].value;
      const desiredKey = String(scopeCfg.scopeKey == null ? '' : scopeCfg.scopeKey).trim();
      const desiredKeyIndex = desiredKey
        ? Array.from(scopeSelect.options).findIndex(opt => !opt.disabled && opt.value === desiredRaw && String(opt.dataset?.scopeKey || '').trim() === desiredKey)
        : -1;
      if(desiredKeyIndex >= 0){
        scopeSelect.selectedIndex = desiredKeyIndex;
      }else{
        const desired = Array.from(scopeSelect.options).some(opt => opt.value === desiredRaw && !opt.disabled)
          ? desiredRaw
          : (Array.from(scopeSelect.options).find(opt => !opt.disabled)?.value || scopeSelect.options[0].value);
        scopeSelect.value = desired;
      }
    }
    wrap.appendChild(makeInput(scopeCfg.label || 'Scope', scopeSelect, 'additional-line-controls-panel__field--scope'));

    const getContext = () => {
      const rawScopeValue = String(scopeSelect.value == null ? '' : scopeSelect.value).trim();
      const parsedScope = Shared.decodeScopeValue(rawScopeValue);
      const selectedOption = Number.isInteger(scopeSelect.selectedIndex) && scopeSelect.selectedIndex >= 0
        ? scopeSelect.options[scopeSelect.selectedIndex]
        : null;
      const optionDataset = String(selectedOption?.dataset?.scopeDataset || '').trim();
      const optionKind = String(selectedOption?.dataset?.scopeKind || '').trim();
      const optionKey = String(selectedOption?.dataset?.scopeKey || '').trim();
      const scopeKind = String(parsedScope.kind || optionKind || rawScopeValue || '').trim();
      const scopeDataset = String(parsedScope.dataset || optionDataset || '').trim();
      return {
        scope: scopeKind || null,
        scopeValue: parsedScope.raw || rawScopeValue || null,
        scopeDataset: scopeDataset || null,
        scopeKey: optionKey || null,
        target: cfg.target || null
      };
    };
    const undoManager = getUndoManager();
    let applyingFromUndo = false;
    const normalizeColorForCompare = value => String(value == null ? '' : value).trim().toLowerCase();
    const normalizeTextForCompare = value => String(value == null ? '' : value).trim();
    const normalizeNumberForCompare = value => {
      const numeric = Number(value);
      return Number.isFinite(numeric) ? numeric : 0;
    };
    const numericEquals = (a, b) => Math.abs(normalizeNumberForCompare(a) - normalizeNumberForCompare(b)) <= 1e-9;
    const colorEquals = (a, b) => normalizeColorForCompare(a) === normalizeColorForCompare(b);
    const textEquals = (a, b) => normalizeTextForCompare(a) === normalizeTextForCompare(b);
    const getUndoScope = () => {
      if(typeof cfg.undoScope === 'string' && cfg.undoScope.trim()){
        return cfg.undoScope.trim();
      }
      if(typeof cfg.scopeId === 'string' && cfg.scopeId.trim()){
        return `${cfg.scopeId.trim()}GraphPanel`;
      }
      return null;
    };
    const snapshotContext = context => {
      const ctx = context && typeof context === 'object' ? context : getContext();
      return {
        scope: ctx.scope || null,
        scopeValue: ctx.scopeValue || null,
        scopeDataset: ctx.scopeDataset || null,
        scopeKey: ctx.scopeKey || null,
        target: ctx.target || cfg.target || null
      };
    };
    const contextsMatch = (a, b) => !!(
      a
      && b
      && a.target === b.target
      && String(a.scope || '') === String(b.scope || '')
      && String(a.scopeValue || '') === String(b.scopeValue || '')
      && String(a.scopeDataset || '') === String(b.scopeDataset || '')
      && String(a.scopeKey || '') === String(b.scopeKey || '')
    );
    const buildContextFromSnapshot = snapshot => {
      const fallback = getContext();
      if(!snapshot || typeof snapshot !== 'object'){
        return fallback;
      }
      const scope = String(snapshot.scope || '').trim() || fallback.scope || null;
      const scopeDataset = String(snapshot.scopeDataset || '').trim() || fallback.scopeDataset || null;
      const scopeValueRaw = String(snapshot.scopeValue || '').trim();
      const scopeValue = scopeValueRaw || encodeScopeValueInternal(scope || '', scopeDataset || '') || fallback.scopeValue || null;
      return {
        scope: scope || null,
        scopeValue: scopeValue || null,
        scopeDataset: scopeDataset || null,
        scopeKey: String(snapshot.scopeKey || '').trim() || fallback.scopeKey || null,
        target: snapshot.target || cfg.target || fallback.target || null
      };
    };
    const buildContextFromScopeOption = option => {
      const rawScopeValue = String(option?.value == null ? '' : option.value).trim();
      const parsedScope = Shared.decodeScopeValue(rawScopeValue);
      const scopeKind = String(parsedScope.kind || option?.scopeKind || rawScopeValue || '').trim();
      const scopeDataset = String(parsedScope.dataset || option?.scopeDataset || '').trim();
      return {
        scope: scopeKind || null,
        scopeValue: parsedScope.raw || rawScopeValue || null,
        scopeDataset: scopeDataset || null,
        scopeKey: String(option?.scopeKey || '').trim() || null,
        target: cfg.target || null
      };
    };
    const captureScopedValues = (context, getter) => Shared.styleUndo?.captureScopedValues?.({
      context,
      getter,
      scopeOptions,
      snapshotContext,
      buildContextFromScopeOption,
      onScopeContext(scopedContext){
        if(typeof scopeCfg.onChange !== 'function'){ return; }
        try{
          scopeCfg.onChange(scopedContext.scopeValue || scopedContext.scope, buildContextFromSnapshot(scopedContext));
        }catch(err){
          debugLog('scope onChange failed during scoped undo capture', { message: err?.message || String(err) });
        }
      }
    }) || null;
    const resolveScopeOptionIndex = snapshot => {
      if(!scopeSelect || !scopeSelect.options || !scopeSelect.options.length){
        return -1;
      }
      const options = Array.from(scopeSelect.options || []);
      const scope = String(snapshot?.scope || '').trim();
      const scopeDataset = String(snapshot?.scopeDataset || '').trim();
      const scopeKey = String(snapshot?.scopeKey || '').trim();
      const scopeValue = String(snapshot?.scopeValue || '').trim();
      if(scopeKey){
        const keyIndex = options.findIndex(opt => !opt.disabled && (!scope || decodeScopeValueInternal(opt.value).kind === scope)
          && String(opt?.dataset?.scopeKey || '').trim() === scopeKey);
        if(keyIndex >= 0){
          return keyIndex;
        }
      }
      if(scope && scopeDataset){
        const encodedScope = encodeScopeValueInternal(scope, scopeDataset);
        if(encodedScope){
          const encodedIndex = options.findIndex(opt => !opt.disabled && String(opt.value || '').trim() === encodedScope);
          if(encodedIndex >= 0){
            return encodedIndex;
          }
        }
        const exactIndex = options.findIndex(opt => (
          !opt.disabled
          && String(opt.value || '').trim() === scope
          && String(opt?.dataset?.scopeDataset || '').trim() === scopeDataset
        ));
        if(exactIndex >= 0){
          return exactIndex;
        }
      }
      if(scopeValue){
        const rawValueIndex = options.findIndex(opt => !opt.disabled && String(opt.value || '').trim() === scopeValue);
        if(rawValueIndex >= 0){
          return rawValueIndex;
        }
      }
      if(scopeValue){
        const parsed = Shared.decodeScopeValue(scopeValue);
        const parsedScope = String(parsed.kind || '').trim();
        const parsedDataset = String(parsed.dataset || '').trim();
        if(parsedScope && parsedDataset){
          const parsedEncoded = encodeScopeValueInternal(parsedScope, parsedDataset);
          if(parsedEncoded){
            const parsedEncodedIndex = options.findIndex(opt => !opt.disabled && String(opt.value || '').trim() === parsedEncoded);
            if(parsedEncodedIndex >= 0){
              return parsedEncodedIndex;
            }
          }
          const encodedIndex = options.findIndex(opt => (
            !opt.disabled
            && String(opt.value || '').trim() === parsedScope
            && String(opt?.dataset?.scopeDataset || '').trim() === parsedDataset
          ));
          if(encodedIndex >= 0){
            return encodedIndex;
          }
        }
        if(parsedScope){
          const parsedOnlyIndex = options.findIndex(opt => !opt.disabled && String(opt.value || '').trim() === parsedScope);
          if(parsedOnlyIndex >= 0){
            return parsedOnlyIndex;
          }
        }
      }
      if(scope){
        const scopeOnlyIndex = options.findIndex(opt => !opt.disabled && String(opt.value || '').trim() === scope);
        if(scopeOnlyIndex >= 0){
          return scopeOnlyIndex;
        }
      }
      return -1;
    };
    const restoreScopeFromSnapshot = snapshot => {
      const contextSnapshot = snapshotContext(snapshot);
      const optionIndex = resolveScopeOptionIndex(contextSnapshot);
      if(optionIndex >= 0 && scopeSelect.selectedIndex !== optionIndex){
        scopeSelect.selectedIndex = optionIndex;
      }
      if(typeof scopeCfg.onChange === 'function'){
        try{
          scopeCfg.onChange(scopeSelect.value, getContext());
        }catch(err){
          debugLog('scope onChange failed during undo apply', { message: err?.message || String(err) });
        }
      }
      return buildContextFromSnapshot({
        ...getContext(),
        ...contextSnapshot
      });
    };
    const buildUndoLabel = (fieldType, snapshot) => {
      const parts = ['symbol'];
      if(cfg?.scopeId){
        parts.push(String(cfg.scopeId).trim());
      }
      if(snapshot?.scope){
        parts.push(String(snapshot.scope).trim());
      }
      if(snapshot?.scopeDataset){
        parts.push(String(snapshot.scopeDataset).trim());
      }
      parts.push(fieldType);
      return parts.filter(Boolean).join(':');
    };
    let syncPatternUi = () => {};
    let syncPolicyUi = () => {};
    const recordSymbolStateChange = (fieldType, previousValue, nextValue, applyFn, options) => {
      if(!undoManager || applyingFromUndo){
        return;
      }
      const opts = options || {};
      const equals = typeof opts.equals === 'function' ? opts.equals : ((a, b) => a === b);
      const contextSnapshot = snapshotContext(opts.contextSnapshot || opts.context);
      const aggregatePrevious = Shared.styleUndo?.isAggregateStateSnapshot?.(opts.scopedPrevious)
        ? opts.scopedPrevious
        : null;
      const aggregateNext = aggregatePrevious
        ? captureAggregateUndoState(aggregatePrevious.field || fieldType, contextSnapshot)
        : null;
      const scopedPrevious = !aggregatePrevious && Array.isArray(opts.scopedPrevious) ? opts.scopedPrevious : null;
      Shared.styleUndo.recordStateChange({
        manager: undoManager,
        label: buildUndoLabel(fieldType, contextSnapshot),
        scope: getUndoScope(),
        tabId: ownerTabId || undefined,
        from: previousValue,
        to: nextValue,
        equals,
        scopedFrom: scopedPrevious,
        aggregateFrom: aggregatePrevious,
        aggregateTo: aggregateNext,
        applyAggregate: aggregatePrevious && aggregateNext
          ? (state, applyContext, phase) => aggregateUndoCfg.apply(aggregatePrevious.field || fieldType, state, applyContext, phase)
          : null,
        context: contextSnapshot,
        restoreContext: restoreScopeFromSnapshot,
        beforeApply(){ applyingFromUndo = true; },
        afterApply(){ applyingFromUndo = false; },
        apply: applyFn,
        sync(){
          syncPolicyUi();
          syncFillChipUi();
          syncBorderChipUi();
          syncPatternUi();
          try{
            syncTransparency();
          }catch(err){}
        }
      });
    };

    const ownerTransaction = cfg.markerPaintTransaction;
    const canEditMarkerOwner = () => wrap.isConnected && ownerTransaction.isLive()
      && ownerTransaction.isActive() && ownerTabId === String(global.Main?.session?.getActiveTab?.()?.id || '');
    const recordMarkerOwnerChange = (field,context,before,sync) => {
      if(applyingFromUndo) return;
      Shared.styleUndo.recordOwnedStyleSnapshot({
        manager:undoManager,tabId:ownerTabId,scope:getUndoScope(),label:buildUndoLabel(field,snapshotContext(context)),
        before,after:ownerTransaction.capture(field),
        isLive:()=>ownerTransaction.isLive(),capture:()=>ownerTransaction.capture(field),
        restore(value,phase){
          const result = ownerTransaction.restore(value,phase,field);
          if(result !== false && canEditMarkerOwner()) sync();
          return result;
        }
      });
    };
    const fillCfg = cfg.fillShape || {};
    const patternCfg = cfg.fillPattern || null;
    const borderCfg = cfg.border || {};
    const sizeCfg = cfg.size || {};
    const transparencyCfg = cfg.transparency || {};
    const outlineTransparencyCfg = cfg.outlineTransparency;
    const transparencyFields = [
      ['transparency', transparencyCfg],
      ...(outlineTransparencyCfg ? [['outlineTransparency', outlineTransparencyCfg]] : [])
    ].filter(([,field]) => field.enabled !== false);
    const aggregateUndoCfg = cfg.aggregateUndo && typeof cfg.aggregateUndo === 'object'
      ? cfg.aggregateUndo
      : null;
    const captureAggregateUndoState = (fieldType, context) => {
      if(!aggregateUndoCfg || typeof aggregateUndoCfg.capture !== 'function' || typeof aggregateUndoCfg.apply !== 'function'){
        return null;
      }
      return Shared.styleUndo?.captureAggregateState?.({
        field: fieldType,
        context,
        capture: (field, captureContext) => aggregateUndoCfg.capture(field, captureContext)
      }) || null;
    };
    const sizeEnabled = sizeCfg.enabled !== false;
    const shapePickerEnabled = fillCfg.showShapePicker !== false;
    // Label, unit, and help can be functions so a policy change can reproject
    // the size picker in place while the toolbar stays open.
    const resolveSizeOption = (key, fallback) => {
      const raw = sizeCfg[key];
      const value = typeof raw === 'function' ? raw(getContext()) : raw;
      return value === undefined || value === null || value === '' ? fallback : value;
    };

    const readSize = context => sizeCfg.dimension
      ? sizeCfg.dimension(context).effective
      : (typeof sizeCfg.get === 'function' ? sizeCfg.get(context) : 0);
    let currentSize = clampNumeric(readSize(getContext()), 0, 0);
    let currentBorderWidth = clampNumeric(typeof borderCfg.getWidth === 'function' ? borderCfg.getWidth(getContext()) : 0, 0, 0);
    let currentBorderColor = typeof borderCfg.getColor === 'function' ? borderCfg.getColor(getContext()) : '#000000';
    const aggregateScopedBaselines = Object.create(null);
    const readAggregateBaseline = (key, context, getter) => {
      if(!Shared.styleUndo?.isAggregateScopeContext?.(context)){
        return null;
      }
      const aggregateSnapshot = captureAggregateUndoState(key, context);
      if(aggregateSnapshot){
        return aggregateSnapshot;
      }
      if(Array.isArray(aggregateScopedBaselines[key])){
        return aggregateScopedBaselines[key];
      }
      return typeof getter === 'function' ? captureScopedValues(context, getter) : null;
    };
    const refreshAggregateScopedBaselines = (context = getContext()) => {
      if(!Shared.styleUndo?.isAggregateScopeContext?.(context)){
        return;
      }
      if(aggregateUndoCfg){
        Object.keys(aggregateScopedBaselines).forEach(key => { delete aggregateScopedBaselines[key]; });
        return;
      }
      aggregateScopedBaselines.fillColor = typeof fillCfg.getColor === 'function'
        ? captureScopedValues(context, ctx => fillCfg.getColor(ctx))
        : null;
      aggregateScopedBaselines.fillShape = !ownerTransaction && typeof fillCfg.getShape === 'function'
        ? captureScopedValues(context, ctx => fillCfg.getShape(ctx))
        : null;
      aggregateScopedBaselines.fillPattern = patternCfg?.get && Shared.fillPatterns
        ? captureScopedValues(context, ctx => Shared.fillPatterns.normalize(patternCfg.get(ctx)))
        : null;
      aggregateScopedBaselines.fillPatternColor = patternCfg?.getColor
        ? captureScopedValues(context, ctx => patternCfg.getColor(ctx))
        : null;
      aggregateScopedBaselines.borderColor = typeof borderCfg.getColor === 'function'
        ? captureScopedValues(context, ctx => borderCfg.getColor(ctx))
        : null;
      aggregateScopedBaselines.borderWidth = typeof borderCfg.getWidth === 'function'
        ? captureScopedValues(context, ctx => clampNumeric(borderCfg.getWidth(ctx), 0, currentBorderWidth))
        : null;
      aggregateScopedBaselines.size = typeof sizeCfg.get === 'function'
        ? captureScopedValues(context, ctx => clampNumeric(sizeCfg.get(ctx), 0, currentSize))
        : null;
      for(const [key,field] of transparencyFields){
        aggregateScopedBaselines[key] = !ownerTransaction && typeof field.get === 'function'
          ? captureScopedValues(context, ctx => field.get(ctx)) : null;
      }
    };
    refreshAggregateScopedBaselines(getContext());

    const applySize = (nextValue, options = {}) => {
      if(!sizeEnabled){ return; }
      const opts = options && typeof options === 'object' ? options : {};
      const context = opts.context && typeof opts.context === 'object' ? opts.context : getContext();
      const previous = clampNumeric(readSize(context), 0, currentSize);
      const scopedPrevious = typeof sizeCfg.get === 'function'
        ? readAggregateBaseline('size', context, ctx => clampNumeric(sizeCfg.get(ctx), 0, currentSize))
        : null;
      const next = nextValue===null&&sizeCfg.dimension&&ownerTransaction ? null : clampNumeric(nextValue, 0, 0);
      if(typeof sizeCfg.onChange === 'function'){
        sizeCfg.onChange(next, context);
      }
      const nextResolved = clampNumeric(readSize(context), 0, currentSize);
      currentSize = nextResolved;
      if(opts.record !== false){
        const contextSnapshot = snapshotContext(context);
        recordSymbolStateChange('size', previous, nextResolved, (value, applyContext) => {
          const normalized = clampNumeric(value, 0, nextResolved);
          currentSize = normalized;
          if(typeof sizeCfg.onChange === 'function'){
            sizeCfg.onChange(normalized, applyContext || context);
          }
        }, {
          equals: numericEquals,
          contextSnapshot,
          scopedPrevious
        });
      }
      syncFillChipUi();
    };

    const applyBorderWidth = (nextValue, options = {}) => {
      const opts = options && typeof options === 'object' ? options : {};
      const context = opts.context && typeof opts.context === 'object' ? opts.context : getContext();
      const previous = clampNumeric(typeof borderCfg.getWidth === 'function' ? borderCfg.getWidth(context) : currentBorderWidth, 0, currentBorderWidth);
      const scopedPrevious = typeof borderCfg.getWidth === 'function'
        ? readAggregateBaseline('borderWidth', context, ctx => clampNumeric(borderCfg.getWidth(ctx), 0, currentBorderWidth))
        : null;
      const next = clampNumeric(nextValue, 0, 0);
      currentBorderWidth = next;
      if(typeof borderCfg.onWidthChange === 'function'){
        borderCfg.onWidthChange(next, context);
      }
      const nextResolved = clampNumeric(typeof borderCfg.getWidth === 'function' ? borderCfg.getWidth(context) : next, 0, next);
      currentBorderWidth = nextResolved;
      if(opts.record !== false){
        const contextSnapshot = snapshotContext(context);
        recordSymbolStateChange('border-width', previous, nextResolved, (value, applyContext) => {
          const normalized = clampNumeric(value, 0, nextResolved);
          currentBorderWidth = normalized;
          if(typeof borderCfg.onWidthChange === 'function'){
            borderCfg.onWidthChange(normalized, applyContext || context);
          }
        }, {
          equals: numericEquals,
          contextSnapshot,
          scopedPrevious
        });
      }
      syncBorderChipUi();
    };

    const createNumericStyleInteraction = ({ fieldType, aggregateKey, readValue, applyValue, owned = false, sync = () => {} }) => {
      let pending = null;
      const cancel = () => {
        const interaction = pending;
        pending = null;
        if(owned && interaction?.liveApplied && ownerTransaction.isLive()){
          const current = ownerTransaction.capture(fieldType);
          const restored = Shared.styleUndo.replayOwnedStyleSnapshot(current, interaction.after, interaction.before);
          if(ownerTransaction.restore(restored,'cancel',fieldType) !== false && canEditMarkerOwner()) sync();
        }
      };
      const ensurePending = () => {
        const context = getContext();
        const contextSnapshot = snapshotContext(context);
        if(!pending || !contextsMatch(pending.contextSnapshot, contextSnapshot)){
          if(owned) cancel();
          pending = {
            contextSnapshot,
            previousValue: readValue(context),
            ...(owned ? {before:ownerTransaction.capture(fieldType)}
              : {scopedPrevious:readAggregateBaseline(aggregateKey, context, readValue)}),
            liveApplied: false
          };
        }
        return { context, interaction: pending };
      };
      return {
        input(rawValue){
          if(owned && !canEditMarkerOwner()){ cancel(); return; }
          const { context, interaction } = ensurePending();
          applyValue(rawValue, context);
          interaction.liveApplied = true;
          interaction.lastInput = rawValue;
          if(owned) interaction.after = ownerTransaction.capture(fieldType);
        },
        change(rawValue){
          if(owned && !canEditMarkerOwner()){ cancel(); return; }
          const { context, interaction } = ensurePending();
          if(!interaction.liveApplied || interaction.lastInput !== rawValue){
            applyValue(rawValue, context);
          }
          const nextValue = readValue(context);
          pending = null;
          if(owned){
            recordMarkerOwnerChange(fieldType,context,interaction.before,sync);
            return;
          }
          recordSymbolStateChange(fieldType, interaction.previousValue, nextValue, (value, applyContext) => {
            applyValue(value, applyContext || context);
          }, {
            equals: numericEquals,
            contextSnapshot: interaction.contextSnapshot,
            scopedPrevious: interaction.scopedPrevious
          });
        },
        cancel
      };
    };

    const sizeNumericInteraction = createNumericStyleInteraction({
      fieldType: 'size',
      aggregateKey: 'size',
      owned: !!ownerTransaction,
      sync(){
        currentSize = clampNumeric(readSize(getContext()),0,currentSize);
        syncFillChipUi();
      },
      readValue: context => clampNumeric(readSize(context), 0, currentSize),
      applyValue: (value, context) => applySize(value, { record: false, context })
    });
    const borderWidthNumericInteraction = createNumericStyleInteraction({
      fieldType: 'border-width',
      aggregateKey: 'borderWidth',
      readValue: context => clampNumeric(typeof borderCfg.getWidth === 'function' ? borderCfg.getWidth(context) : currentBorderWidth, 0, currentBorderWidth),
      applyValue: (value, context) => applyBorderWidth(value, { record: false, context })
    });

    let policyControl = null;
    let sizeSection = null;
    const attachSizeSection = overlayEl => {
      if(!sizeEnabled){
        return () => {};
      }
      if(!overlayEl){ return () => {}; }
      const cleanup = toolbarApi.attachColorPickerNumericSection(overlayEl, {
        canonicalInput: sizeWheelInput,
        title: resolveSizeOption('label', 'Size'),
        ariaLabel: resolveSizeOption('label', 'Size'),
        sectionClass: 'shared-color-picker__section--symbol-size',
        clearSelector: '.shared-color-picker__section--scatter-style',
        insertAfterSelector: '.shared-color-picker__section--shapes',
        min: '0',
        max: null,
        step: sizeWheelInput?.step || '0.5',
        value: currentSize
      });
      sizeSection = overlayEl.querySelector('.shared-color-picker__section--symbol-size');
      if(policyControl) sizeSection.appendChild(policyControl);
      return () => {
        sizeSection = null;
        cleanup();
      };
    };

    const attachBorderSection = overlayEl => {
      if(!overlayEl){ return () => {}; }
      return toolbarApi.attachColorPickerNumericSection(overlayEl, {
        canonicalInput: borderWheelInput,
        title: 'Border thickness',
        ariaLabel: 'Border thickness',
        sectionClass: 'shared-color-picker__section--symbol-border',
        clearSelector: '.shared-color-picker__section--scatter-style',
        min: '0',
        max: null,
        step: borderWheelInput?.step || '0.5',
        value: currentBorderWidth
      });
    };

    let syncFillChipUi = () => {};
    let syncBorderChipUi = () => {};
    let sizeWheelInput = null;
    let borderWheelInput = null;
    const createNumericWheelProxyInput = (value, step, ariaLabel, unit, help) => {
      const input = doc.createElement('input');
      Shared.chartStyle.dimensionField.configure(input,{unit,min:0,increment:step,allowBlank:false,blank:null,placeholder:'',help});
      input.hidden = true;
      input.value = String(value);
      input.setAttribute('aria-label', ariaLabel);
      input.setAttribute('data-undo-ignore', '1');
      wrap.appendChild(input);
      return input;
    };
    const bindDimensionInteraction=(input,interaction)=>{
      let preview;
      for(const event of ['input','change']) input.addEventListener(event,()=>{
        const field=Shared.chartStyle.dimensionField.read(input);
        if(field.valid){
          interaction[event](field.value);
          preview=event==='input'?field.value:undefined;
        }else if(event==='change'){
          if(preview!==undefined) interaction.change(preview);
          Shared.chartStyle.dimensionField.restore(input);
          preview=undefined;
        }
      });
      toolbarApi?.bindNumericWheelEnd?.(input,()=>{preview=undefined;});
    };
    if(sizeEnabled){
      const sizeStep = Number(sizeCfg.step);
      sizeWheelInput = createNumericWheelProxyInput(currentSize, Number.isFinite(sizeStep) && sizeStep > 0 ? sizeStep : 0.5, 'Marker size',
        resolveSizeOption('unit', 'markerScale'), resolveSizeOption('help', 'Editing sets a manual size for the selected scope'));
      bindDimensionInteraction(sizeWheelInput,sizeNumericInteraction);
      toolbarApi?.bindNumericWheelEnd?.(sizeWheelInput, detail => {
        if(detail.committed !== true){
          sizeNumericInteraction.cancel();
        }
      });
    }
    const borderStep = Number(borderCfg.widthStep ?? borderCfg.step);
    borderWheelInput = createNumericWheelProxyInput(currentBorderWidth, Number.isFinite(borderStep) && borderStep > 0 ? borderStep : 0.5, 'Border thickness','px','Outline thickness');
    bindDimensionInteraction(borderWheelInput,borderWidthNumericInteraction);
    toolbarApi?.bindNumericWheelEnd?.(borderWheelInput, detail => {
      if(detail.committed !== true){
        borderWidthNumericInteraction.cancel();
      }
    });
    const buildContextKey = context => {
      const snapshot = snapshotContext(context);
      return [
        String(snapshot.scope || '').trim(),
        String(snapshot.scopeDataset || '').trim(),
        String(snapshot.scopeValue || '').trim(),
        String(snapshot.scopeKey || '').trim()
      ].join('::');
    };
    let pendingFillColorChange = null;
    let pendingBorderColorChange = null;
    const applyFillColorChange = (value, options = {}) => {
      if(typeof fillCfg.onColorChange !== 'function'){
        return;
      }
      const opts = options && typeof options === 'object' ? options : {};
      const context = opts.context && typeof opts.context === 'object' ? opts.context : getContext();
      const hasPreviousOverride = Object.prototype.hasOwnProperty.call(opts, 'previousValue');
      const previous = hasPreviousOverride
        ? opts.previousValue
        : (typeof fillCfg.getColor === 'function' ? fillCfg.getColor(context) : null);
      const scopedPrevious = opts.scopedPrevious != null
        ? opts.scopedPrevious
        : (hasPreviousOverride ? null : readAggregateBaseline('fillColor', context, ctx => fillCfg.getColor(ctx)));
      fillCfg.onColorChange(value, context);
      syncPatternUi();
      const readCommittedColor = fillCfg.getCommittedColor || fillCfg.getColor;
      const next = typeof readCommittedColor === 'function' ? readCommittedColor(context) : value;
      if(opts.record !== false){
        const contextSnapshot = snapshotContext(opts.contextSnapshot || context);
        recordSymbolStateChange('fill-color', previous, next, (resolvedValue, applyContext) => {
          if(typeof fillCfg.onColorChange === 'function'){
            fillCfg.onColorChange(resolvedValue, applyContext || context);
          }
        }, {
          equals: colorEquals,
          contextSnapshot,
          scopedPrevious
        });
      }
    };
    const applyFillShapeChange = (value, options = {}) => {
      if(typeof fillCfg.onShapeChange !== 'function'){
        return;
      }
      const opts = options && typeof options === 'object' ? options : {};
      const context = opts.context && typeof opts.context === 'object' ? opts.context : getContext();
      if(ownerTransaction){
        if(!canEditMarkerOwner()) return;
        const field = 'fill-shape';
        const before = ownerTransaction.capture(field);
        fillCfg.onShapeChange(value,context);
        if(opts.record !== false){
          recordMarkerOwnerChange(field,context,before,()=>{
            const current = getContext();
            fillShapeSwatch?.update(fillCfg.getColor?.(current),fillCfg.getShape?.(current));
          });
        }
        return;
      }
      const previous = typeof fillCfg.getShape === 'function' ? fillCfg.getShape(context) : null;
      const scopedPrevious = readAggregateBaseline('fillShape', context, ctx => fillCfg.getShape(ctx));
      fillCfg.onShapeChange(value, context);
      const next = typeof fillCfg.getShape === 'function' ? fillCfg.getShape(context) : value;
      if(opts.record !== false){
        const contextSnapshot = snapshotContext(context);
        recordSymbolStateChange('fill-shape', previous, next, (resolvedValue, applyContext) => {
          if(typeof fillCfg.onShapeChange === 'function'){
            fillCfg.onShapeChange(resolvedValue, applyContext || context);
          }
        }, {
          equals: textEquals,
          contextSnapshot,
          scopedPrevious
        });
      }
    };
    const applyBorderColorChange = (value, options = {}) => {
      if(typeof borderCfg.onColorChange !== 'function'){
        return;
      }
      const opts = options && typeof options === 'object' ? options : {};
      const context = opts.context && typeof opts.context === 'object' ? opts.context : getContext();
      const hasPreviousOverride = Object.prototype.hasOwnProperty.call(opts, 'previousValue');
      const previous = hasPreviousOverride
        ? opts.previousValue
        : (typeof borderCfg.getColor === 'function' ? borderCfg.getColor(context) : currentBorderColor);
      const scopedPrevious = opts.scopedPrevious != null
        ? opts.scopedPrevious
        : (hasPreviousOverride ? null : readAggregateBaseline('borderColor', context, ctx => borderCfg.getColor(ctx)));
      currentBorderColor = value;
      borderCfg.onColorChange(value, context);
      const next = typeof borderCfg.getColor === 'function' ? borderCfg.getColor(context) : value;
      currentBorderColor = next || value;
      if(opts.record !== false){
        const contextSnapshot = snapshotContext(opts.contextSnapshot || context);
        recordSymbolStateChange('border-color', previous, next, (resolvedValue, applyContext) => {
          currentBorderColor = resolvedValue;
          if(typeof borderCfg.onColorChange === 'function'){
            borderCfg.onColorChange(resolvedValue, applyContext || context);
          }
        }, {
          equals: colorEquals,
          contextSnapshot,
          scopedPrevious
        });
      }
      syncBorderChipUi();
    };

    const fillShapeSwatch = typeof Shared.createShapeColorSwatch === 'function'
      ? Shared.createShapeColorSwatch({
          document: doc,
          label: fillCfg.label || 'Fill / shape',
          color: typeof fillCfg.getColor === 'function' ? fillCfg.getColor(getContext()) : '#0000ff',
          shape: typeof fillCfg.getShape === 'function' ? fillCfg.getShape(getContext()) : 'circle',
          shapeOptions: resolveShapeOptions(fillCfg.shapeOptions),
          showShapePicker: shapePickerEnabled,
          onColorInput(value){
            const context = getContext();
            const contextSnapshot = snapshotContext(context);
            const contextKey = buildContextKey(contextSnapshot);
            if(!pendingFillColorChange || pendingFillColorChange.key !== contextKey){
              pendingFillColorChange = {
                key: contextKey,
                previous: typeof fillCfg.getColor === 'function' ? fillCfg.getColor(context) : null,
                scopedPrevious: typeof fillCfg.getColor === 'function' ? readAggregateBaseline('fillColor', context, ctx => fillCfg.getColor(ctx)) : null,
                contextSnapshot
              };
            }
            if(typeof fillCfg.onColorInput === 'function'){
              fillCfg.onColorInput(value, context);
            }
          },
          onColorChange(value){
            const context = getContext();
            const contextSnapshot = snapshotContext(context);
            const contextKey = buildContextKey(contextSnapshot);
            const pending = pendingFillColorChange && pendingFillColorChange.key === contextKey
              ? pendingFillColorChange
              : null;
            const applyOptions = {
              context,
              contextSnapshot: pending?.contextSnapshot || contextSnapshot
            };
            if(pending){
              applyOptions.previousValue = pending.previous;
              applyOptions.scopedPrevious = pending.scopedPrevious;
            }
            applyFillColorChange(value, applyOptions);
            pendingFillColorChange = null;
          },
          onShapeChange(value){
            applyFillShapeChange(value);
          },
          onPickerOpen(payload){
            fillPickerCleanup = attachSizeSection(payload?.overlay || null);
          },
          onPickerClose(){
            if(typeof fillPickerCleanup === 'function'){
              fillPickerCleanup();
              fillPickerCleanup = null;
            }
          }
        })
      : null;

    let fillPickerCleanup = null;
    const fillControlElement = fillShapeSwatch?.element || (() => {
      const fallback = doc.createElement('input');
      fallback.type = 'color';
      fallback.value = typeof fillCfg.getColor === 'function' ? fillCfg.getColor(getContext()) : '#0000ff';
      fallback.setAttribute('data-undo-ignore', '1');
      fallback.addEventListener('input', () => {
        const context = getContext();
        const contextSnapshot = snapshotContext(context);
        const contextKey = buildContextKey(contextSnapshot);
        if(!pendingFillColorChange || pendingFillColorChange.key !== contextKey){
          pendingFillColorChange = {
            key: contextKey,
            previous: typeof fillCfg.getColor === 'function' ? fillCfg.getColor(context) : null,
            scopedPrevious: typeof fillCfg.getColor === 'function' ? readAggregateBaseline('fillColor', context, ctx => fillCfg.getColor(ctx)) : null,
            contextSnapshot
          };
        }
        if(typeof fillCfg.onColorInput === 'function'){
          fillCfg.onColorInput(fallback.value, context);
        }
      });
      fallback.addEventListener('change', () => {
        const context = getContext();
        const contextSnapshot = snapshotContext(context);
        const contextKey = buildContextKey(contextSnapshot);
        const pending = pendingFillColorChange && pendingFillColorChange.key === contextKey
          ? pendingFillColorChange
          : null;
        const applyOptions = {
          context,
          contextSnapshot: pending?.contextSnapshot || contextSnapshot
        };
        if(pending){
          applyOptions.previousValue = pending.previous;
          applyOptions.scopedPrevious = pending.scopedPrevious;
        }
        applyFillColorChange(fallback.value, applyOptions);
        pendingFillColorChange = null;
      });
      return fallback;
    })();
    if(fillShapeSwatch?.input){
      fillShapeSwatch.input.setAttribute('data-undo-ignore', '1');
    }

    if(fillShapeSwatch?.swatch){
      fillShapeSwatch.swatch.classList.add('shared-fill-style-chip');
      syncFillChipUi = () => {
        if(!sizeEnabled){
          delete fillShapeSwatch.swatch.dataset.sizeText;
          return;
        }
        const dimension=sizeCfg.dimension?.(getContext()) || {authored:currentSize,effective:currentSize,mode:'Manual'};
        const unit=dimension.unit||resolveSizeOption('unit','markerScale');
        if(sizeWheelInput){
          Shared.chartStyle.dimensionField.configure(sizeWheelInput,{unit,min:0,positive:dimension.positive===true,
            increment:dimension.increment||sizeCfg.step||0.5,allowBlank:dimension.allowBlank===true,
            blank:dimension.blank||null,placeholder:dimension.mode||'',help:resolveSizeOption('help','')});
          Shared.chartStyle.dimensionField.project(sizeWheelInput,dimension);
          if(sizeSection && policyControl){
            const label = resolveSizeOption('label', 'Size');
            const input = sizeSection.querySelector('.shared-color-picker__scatter-style-input');
            if(input.getAttribute('aria-label') !== label){
              sizeSection.querySelector('.shared-color-picker__section-title').textContent = label;
              input.setAttribute('aria-label', label);
              Shared.chartStyle.dimensionField.mirror(input, sizeWheelInput);
            }
          }
        }
        const text = Number.isFinite(dimension.effective)
          ? formatStyleNumericDisplay(dimension.effective, sizeWheelInput?.step || 0.5)
          : null;
        fillShapeSwatch.swatch.dataset.sizeText = text==null?(dimension.mode||'Auto'):(unit==='px'?`${text}px`:text);
        fillShapeSwatch.swatch.title=`Click to edit fill/shape. Wheel or Alt+drag to adjust ${unit==='px'?'physical marker half-size (px)':'nominal marker size (graph-scaled)'}. ${sizeWheelInput?.title||''}`;
      };
      syncFillChipUi();
      if(!sizeEnabled) fillShapeSwatch.swatch.title='Click to edit fill.';
      if(sizeEnabled && sizeWheelInput && typeof toolbarApi.bindNumericWheelProxy === 'function'){
        toolbarApi.bindNumericWheelProxy(fillShapeSwatch.swatch, sizeWheelInput);
      }
      let suppressClick = false;
      if(sizeEnabled){
        toolbarApi.bindTabOwnedNumericDrag(fillShapeSwatch.swatch, sizeWheelInput, {
          resolveOwner: () => ownerTabId ? { tabId: ownerTabId, token: cfg } : null,
          onStart: () => { suppressClick = true; },
          calculateValue: ({ startValue, deltaX, step }) =>
            startValue + (Math.round(deltaX / 8) * step)
        });
      }
      fillShapeSwatch.swatch.addEventListener('click', evt => {
        if(!suppressClick){ return; }
        suppressClick = false;
        evt.preventDefault();
        evt.stopPropagation();
      }, true);
    }
    const fillLabel = makeInput(fillCfg.label || 'Fill/Shape', fillControlElement, 'additional-line-controls-panel__field--style additional-line-controls-panel__field--symbol-fill');
    wrap.appendChild(fillLabel);

    // The live checkbox belongs to the size picker and follows its owner.
    const policyCfg = cfg.markerSizePolicy;
    if(policyCfg && sizeEnabled){
      policyControl = doc.createElement('label');
      policyControl.className = 'workspace-toolbar__check';
      policyControl.title = 'Use fixed CSS-pixel marker dimensions, independent of plot resize. Automatic point-count sizing remains available.';
      const policyInput = doc.createElement('input');
      policyInput.type = 'checkbox';
      policyInput.dataset.markerSizePolicyField = 'fixed';
      policyInput.dataset.undoIgnore = '1';
      policyInput.dataset.sessionIgnoreDirty = '1';
      policyInput.setAttribute('aria-label', 'Fixed marker dimensions (px)');
      const policyText = doc.createElement('span');
      policyText.textContent = 'Fixed marker dimensions (px)';
      policyControl.append(policyInput, policyText);
      syncPolicyUi = () => {
        policyInput.checked = policyCfg.get?.() === true;
      };
      syncPolicyUi();
      policyInput.addEventListener('change', () => {
        if(typeof policyCfg.canEdit === 'function' && policyCfg.canEdit() !== true){
          syncPolicyUi();
          return;
        }
        policyCfg.onChange?.(policyInput.checked);
        syncPolicyUi();
        syncFillChipUi();
      });
    }

    // Optional fill overlay; only enabled by components with fillable trace bodies.
    // This control shares Scope and the existing undo transaction machinery.
    if(patternCfg && Shared.fillPatterns){
      const patterns = Shared.fillPatterns;
      // A native <select> cannot display SVG swatches in its option rows across
      // browsers. Use one accessible, single-selection popup instead of a
      // duplicated preview chip + textual selector.
      const picker = doc.createElement('button');
      picker.type = 'button';
      picker.className = 'shared-fill-pattern-picker';
      picker.setAttribute('data-undo-ignore', '1');
      // Opening the list is navigation, not an edit. A selection is committed
      // by the owning component through fillPattern.onChange.
      picker.setAttribute('data-session-ignore-dirty', '1');
      picker.setAttribute('aria-label', 'Fill pattern');
      picker.setAttribute('aria-haspopup', 'listbox');
      picker.setAttribute('aria-expanded', 'false');
      const selectedSwatch = doc.createElement('span');
      selectedSwatch.className = 'shared-fill-pattern-picker__swatch';
      selectedSwatch.setAttribute('aria-hidden', 'true');
      const chevron = doc.createElement('span');
      chevron.className = 'shared-fill-pattern-picker__chevron';
      chevron.setAttribute('aria-hidden', 'true');
      chevron.textContent = '▾';
      picker.append(selectedSwatch, chevron);
      const inkInput = patternCfg.getColor && patternCfg.onColorChange
        ? doc.createElement('input') : null;
      if(inkInput){
        inkInput.type = 'color';
        inkInput.className = 'shared-fill-pattern-ink';
        inkInput.title = 'Pattern ink color (overlays the trace fill color)';
        inkInput.setAttribute('aria-label', 'Pattern ink color');
        inkInput.setAttribute('data-undo-ignore','1');
      }
      const body = doc.createElement('span');
      body.className = 'shared-fill-pattern-control';
      body.appendChild(picker);
      if(inkInput){body.appendChild(inkInput);}
      wrap.appendChild(makeInput('Fill pattern', body, 'additional-line-controls-panel__field--fill-pattern'));

      // The toolbar lives in a horizontal overflow viewport. The menu is
      // attached to the document, so all Prism SVG swatches remain unclipped.
      const menu = doc.createElement('div');
      menu.className = 'shared-fill-pattern-menu';
      menu.setAttribute('role', 'listbox');
      menu.setAttribute('aria-label', 'Fill pattern choices');
      menu.setAttribute('data-undo-ignore','1');
      menu.hidden = true;
      const options = patterns.catalog.map((item, index) => {
        const option = doc.createElement('button');
        option.type = 'button';
        option.className = 'shared-fill-pattern-menu__option';
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', 'false');
        option.setAttribute('aria-label', item.label);
        option.setAttribute('data-pattern', item.value);
        option.setAttribute('data-undo-ignore','1');
        option.title = item.label;
        option.tabIndex = -1;
        const swatch = doc.createElement('span');
        swatch.className = 'shared-fill-pattern-menu__swatch';
        swatch.setAttribute('aria-hidden','true');
        swatch.style.backgroundImage = patterns.preview(item.value,'#ffffff','#000000');
        option.appendChild(swatch);
        menu.appendChild(option);
        return option;
      });
      let menuOpen = false;
      let activeIndex = 0;
      const positionMenu = () => {
        const rect = picker.getBoundingClientRect();
        const viewportWidth = doc.documentElement.clientWidth || global.innerWidth || 800;
        const viewportHeight = doc.documentElement.clientHeight || global.innerHeight || 600;
        const width = menu.getBoundingClientRect().width;
        menu.style.left = `${Math.max(4, Math.min(rect.left, viewportWidth - width - 4))}px`;
        const below = viewportHeight - rect.bottom;
        const above = rect.top;
        menu.style.maxHeight = `${Math.max(92, Math.min(360, (below >= 140 || below >= above ? below : above) - 10))}px`;
        if(below < 140 && above > below){
          menu.style.top = 'auto';
          menu.style.bottom = `${Math.max(4, viewportHeight - rect.top + 4)}px`;
        }else{
          menu.style.bottom = 'auto';
          menu.style.top = `${rect.bottom + 4}px`;
        }
      };
      const closeMenu = ({restoreFocus=false}={}) => {
        if(!menuOpen){return;}
        menuOpen = false;
        menu.hidden = true;
        picker.setAttribute('aria-expanded','false');
        doc.removeEventListener('pointerdown', onOutsidePointerDown, true);
        global.removeEventListener?.('resize', onViewportChange);
        global.removeEventListener?.('scroll', onViewportChange, true);
        if(restoreFocus){picker.focus();}
      };
      const onOutsidePointerDown = evt => {
        if(!picker.contains(evt.target) && !menu.contains(evt.target)){closeMenu();}
      };
      const onViewportChange = evt => {
        // Window captures descendant scroll events. Scrolling this list must
        // never dismiss it; external scrolling repositions the popup.
        if(evt.type === 'scroll' && evt.composedPath().includes(menu)){return;}
        if(!menuOpen || !picker.isConnected){closeMenu();return;}
        positionMenu();
      };
      host.__fillPatternPickerClose = () => {closeMenu();menu.remove();};
      const focusOption = index => {
        activeIndex = (index + options.length) % options.length;
        options[activeIndex].focus();
        options[activeIndex].scrollIntoView?.({block:'nearest'});
      };
      const openMenu = () => {
        if(menuOpen){return;}
        // Nothing is stored globally: the menu is owned by this toolbar host.
        doc.body.appendChild(menu);
        menu.hidden = false;
        positionMenu(); // Measure the styled width after making it visible.
        menuOpen = true;
        picker.setAttribute('aria-expanded','true');
        const current=patterns.normalize(patternCfg.get?.(getContext()));
        activeIndex = Math.max(0,patterns.catalog.findIndex(item => item.value===current));
        doc.addEventListener('pointerdown',onOutsidePointerDown,true);
        global.addEventListener?.('resize',onViewportChange);
        global.addEventListener?.('scroll',onViewportChange,true);
        focusOption(activeIndex);
      };
      const applyPattern = next => {
        const ctx = getContext();
        const previous = patterns.normalize(patternCfg.get?.(ctx));
        const scopedPrevious = readAggregateBaseline('fillPattern', ctx, scopedCtx => patterns.normalize(patternCfg.get?.(scopedCtx)));
        if(next !== previous){
          patternCfg.onChange?.(next,ctx);
          if(patternCfg.recordUndo !== false){
            recordSymbolStateChange('fill-pattern',previous,next,(value,applyContext) => {
              patternCfg.onChange?.(patterns.normalize(value),applyContext || ctx);
              syncPatternUi();
            },{contextSnapshot:snapshotContext(ctx),scopedPrevious});
          }
        }
        syncPatternUi();
        closeMenu({restoreFocus:true});
      };
      syncPatternUi = () => {
        const ctx = getContext();
        const value = patterns.normalize(patternCfg.get?.(ctx));
        const ink = patternCfg.getColor?.(ctx) || '#000000';
        const fill = fillCfg.getColor?.(ctx) || '#aaaaaa';
        if(inkInput){
          inkInput.value = /^#[0-9a-f]{6}$/i.test(ink) ? ink : '#000000';
          inkInput.hidden = value === 'solid';
        }
        selectedSwatch.style.backgroundImage = patterns.preview(value,fill,ink);
        picker.title = patterns.catalog.find(item => item.value === value)?.label || 'Solid';
        picker.setAttribute('aria-label', `Fill pattern: ${picker.title}`);
        options.forEach((option,i) => {
          const item=patterns.catalog[i];
          const selected=item.value===value;
          option.setAttribute('aria-selected',String(selected));
          option.classList.toggle('shared-fill-pattern-menu__option--selected',selected);
        });
      };
      picker.addEventListener('click', () => {if(menuOpen){closeMenu();}else{openMenu();}});
      picker.addEventListener('keydown', evt => {
        if(evt.key==='ArrowDown' || evt.key==='ArrowUp' || evt.key==='Enter' || evt.key===' '){
          evt.preventDefault();openMenu();
        }
      });
      menu.addEventListener('click', evt => {
        // Portal clicks are still toolbar interactions, not outside clicks.
        evt.stopPropagation();
        const option=evt.target.closest?.('[data-pattern]');
        if(option && menu.contains(option)){applyPattern(patterns.normalize(option.dataset.pattern));}
      });
      menu.addEventListener('keydown', evt => {
        if(evt.key==='Escape'){evt.preventDefault();closeMenu({restoreFocus:true});return;}
        if(evt.key==='ArrowDown' || evt.key==='ArrowUp' || evt.key==='Home' || evt.key==='End'){
          evt.preventDefault();
          if(evt.key==='Home'){focusOption(0);}
          else if(evt.key==='End'){focusOption(options.length-1);}
          else{focusOption(activeIndex+(evt.key==='ArrowDown'?1:-1));}
        }else if(evt.key==='Enter' || evt.key===' '){
          evt.preventDefault();applyPattern(patterns.normalize(options[activeIndex].dataset.pattern));
        }
      });
      if(inkInput){
        inkInput.addEventListener('change', () => {
          const ctx=getContext();
          const previous=patternCfg.getColor?.(ctx) || '#000000';
          const scopedPrevious=readAggregateBaseline('fillPatternColor',ctx,scopedCtx => patternCfg.getColor?.(scopedCtx) || '#000000');
          const next=inkInput.value;
          if(previous.toLowerCase()===next.toLowerCase()){return;}
          patternCfg.onColorChange(next,ctx);
          syncPatternUi();
          if(patternCfg.recordUndo !== false){
            recordSymbolStateChange('fill-pattern-color', previous, next, (value,applyContext) => {
              patternCfg.onColorChange(value,applyContext || ctx);
              syncPatternUi();
            },{contextSnapshot:snapshotContext(ctx),scopedPrevious,equals:colorEquals});
          }
        });
      }
      syncPatternUi();
    }


    const borderControlParts = toolbarApi.createBorderStyleControl({
      chipTitle: 'Click to edit border color. Wheel or Alt+drag to adjust border thickness.',
      colorInputClass: 'shared-border-style-input',
      colorInputAttrs: { 'data-undo-ignore': '1' },
      colorValue: currentBorderColor || '#000000'
    });
    const borderInput = borderControlParts.colorInput;
    const borderControl = borderControlParts.control;
    const borderChip = borderControlParts.chip;
    const borderPreview = borderControlParts.preview;
    const borderValue = borderControlParts.value;

    syncBorderChipUi = () => {
      if(borderWheelInput){
        borderWheelInput.value = String(currentBorderWidth);
      }
      const widthText = Number.isFinite(currentBorderWidth)
        ? formatStyleNumericDisplay(currentBorderWidth, borderWheelInput?.step || 0.5)
        : '0';
      borderValue.textContent = `${widthText}px`;
      borderPreview.style.background = currentBorderColor || '#000000';
    };
    syncBorderChipUi();

    borderInput.addEventListener('input', () => {
      const context = getContext();
      const contextSnapshot = snapshotContext(context);
      const contextKey = buildContextKey(contextSnapshot);
      if(!pendingBorderColorChange || pendingBorderColorChange.key !== contextKey){
        pendingBorderColorChange = {
          key: contextKey,
          previous: typeof borderCfg.getColor === 'function' ? borderCfg.getColor(context) : currentBorderColor,
          scopedPrevious: typeof borderCfg.getColor === 'function' ? readAggregateBaseline('borderColor', context, ctx => borderCfg.getColor(ctx)) : null,
          contextSnapshot
        };
      }
      currentBorderColor = borderInput.value;
      if(typeof borderCfg.onColorInput === 'function'){
        borderCfg.onColorInput(currentBorderColor, context);
      }
      syncBorderChipUi();
    });
    borderInput.addEventListener('change', () => {
      const context = getContext();
      const contextSnapshot = snapshotContext(context);
      const contextKey = buildContextKey(contextSnapshot);
      const pending = pendingBorderColorChange && pendingBorderColorChange.key === contextKey
        ? pendingBorderColorChange
        : null;
      const applyOptions = {
        context,
        contextSnapshot: pending?.contextSnapshot || contextSnapshot
      };
      if(pending){
        applyOptions.previousValue = pending.previous;
        applyOptions.scopedPrevious = pending.scopedPrevious;
      }
      applyBorderColorChange(borderInput.value, applyOptions);
      pendingBorderColorChange = null;
    });

    if(borderWheelInput && typeof toolbarApi.bindNumericWheelProxy === 'function'){
      toolbarApi.bindNumericWheelProxy(borderChip, borderWheelInput);
    }
    let suppressBorderClick = false;
    toolbarApi.bindTabOwnedNumericDrag(borderChip, borderWheelInput, {
      resolveOwner: () => ownerTabId ? { tabId: ownerTabId, token: cfg } : null,
      onStart: () => { suppressBorderClick = true; },
      calculateValue: ({ startValue, deltaX, step }) =>
        startValue + (Math.round(deltaX / 8) * step)
    });
    borderChip.addEventListener('click', evt => {
      if(!suppressBorderClick){ return; }
      suppressBorderClick = false;
      evt.preventDefault();
      evt.stopPropagation();
    }, true);

    let borderPickerCleanup = null;
    if(typeof Shared.openColorPicker === 'function'){
      borderChip.addEventListener('click', evt => {
        evt.preventDefault();
        evt.stopPropagation();
        const overlayEl = Shared.openColorPicker({
          anchor: borderChip,
          color: borderInput.value,
          element: borderInput,
          onInput(value){
            borderInput.value = value;
            borderInput.dispatchEvent(new Event('input', { bubbles: true }));
          },
          onChange(value){
            borderInput.value = value;
            borderInput.dispatchEvent(new Event('change', { bubbles: true }));
          },
          onClose(){
            if(typeof borderPickerCleanup === 'function'){
              borderPickerCleanup();
              borderPickerCleanup = null;
            }
          }
        });
        borderPickerCleanup = attachBorderSection(overlayEl);
      });
    }else if(typeof Shared.attachColorPickerNear === 'function'){
      Shared.attachColorPickerNear(borderInput);
      borderChip.addEventListener('click', evt => {
        evt.preventDefault();
        borderInput.click();
      });
    }

    const borderLabel = makeInput(borderCfg.label || 'Border', borderControl, 'additional-line-controls-panel__field--style additional-line-controls-panel__field--symbol-border');
    wrap.appendChild(borderLabel);

    const transparencySyncs = [];
    const syncTransparency = () => transparencySyncs.forEach(sync => sync());
    for(const [fieldKey,transparencyCfg] of transparencyFields){
      const transparencyField = doc.createElement('label');
      transparencyField.className = 'additional-line-controls-panel__field additional-line-controls-panel__field--transparency';
      transparencyField.dataset.symbolTransparencyControl = fieldKey === 'transparency' ? '1' : 'outline';
      const transparencyLabel = doc.createElement('span');
      transparencyLabel.className = 'additional-line-controls-panel__field-label';
      transparencyLabel.textContent = transparencyCfg.label || 'Transparency';
      const transparencyParts = toolbarApi.createTransparencyControl({
        wrapClass: 'additional-line-controls-panel__range',
        inputClass: 'additional-line-controls-panel__transparency-input',
        inputAttrs: {
          min: '0',
          max: '100',
          step: '1',
          'data-undo-ignore': '1'
        },
        valueClass: 'additional-line-controls-panel__range-value'
      });
      const transparencyWrap = transparencyParts.wrap;
      const transparencyInput = transparencyParts.input;
      transparencyInput.setAttribute('aria-label',transparencyLabel.textContent);
      const transparencyValue = transparencyParts.value;
      const resolveTransparencyPercent = () => {
        const raw = typeof transparencyCfg.get === 'function' ? transparencyCfg.get(getContext()) : 0;
        const numeric = Number(raw);
        if(!Number.isFinite(numeric)){
          return 0;
        }
        const scale = typeof transparencyCfg.scale === 'string' ? transparencyCfg.scale.trim().toLowerCase() : '';
        const asPercent = scale === 'percent' || (scale !== 'fraction' && numeric > 1);
        return asPercent
          ? Math.min(100, Math.max(0, numeric))
          : (Math.min(1, Math.max(0, numeric)) * 100);
      };
      const quantizeTransparencyPercent = value => {
        const bounded = Number.isFinite(Number(value)) ? Math.min(100, Math.max(0, Number(value))) : 0;
        let display = Math.round(bounded);
        if(display === 0 && bounded > 0){
          display = 1;
        }else if(display === 100 && bounded < 100){
          display = 99;
        }
        return display;
      };
      const syncField = () => {
        const display = quantizeTransparencyPercent(resolveTransparencyPercent());
        transparencyInput.value = String(display);
        transparencyValue.textContent = `${display}%`;
      };
      transparencySyncs.push(syncField);
      syncField();
      transparencyInput.addEventListener('input', () => {
        if(ownerTransaction && !canEditMarkerOwner()) return;
        const context = getContext();
        const before = ownerTransaction?.capture(fieldKey);
        const previous = !ownerTransaction && typeof transparencyCfg.get === 'function' ? transparencyCfg.get(context) : 0;
        const scopedPrevious = !ownerTransaction && typeof transparencyCfg.get === 'function'
          ? readAggregateBaseline(fieldKey, context, ctx => transparencyCfg.get(ctx))
          : null;
        const pct = Number(transparencyInput.value);
        const bounded = Number.isFinite(pct) ? Math.min(100, Math.max(0, pct)) : 0;
        const scale = typeof transparencyCfg.scale === 'string' ? transparencyCfg.scale.trim().toLowerCase() : '';
        const outgoing = scale === 'percent' ? bounded : (bounded / 100);
        if(typeof transparencyCfg.onChange === 'function'){
          transparencyCfg.onChange(outgoing, context);
        }
        if(ownerTransaction){
          recordMarkerOwnerChange(fieldKey,context,before,syncTransparency);
          transparencyValue.textContent = `${quantizeTransparencyPercent(bounded)}%`;
          return;
        }
        const next = typeof transparencyCfg.get === 'function' ? transparencyCfg.get(context) : outgoing;
        recordSymbolStateChange(fieldKey, previous, next, (value, applyContext) => {
          if(typeof transparencyCfg.onChange !== 'function'){
            return;
          }
          const rawNumeric = Number(value);
          const normalized = Number.isFinite(rawNumeric) ? rawNumeric : 0;
          transparencyCfg.onChange(normalized, applyContext || context);
        }, {
          equals: numericEquals,
          contextSnapshot: snapshotContext(context),
          scopedPrevious
        });
        const display = quantizeTransparencyPercent(bounded);
        transparencyValue.textContent = `${display}%`;
      });
      transparencyWrap.appendChild(transparencyInput);
      transparencyWrap.appendChild(transparencyValue);
      transparencyField.appendChild(transparencyLabel);
      transparencyField.appendChild(transparencyWrap);
      wrap.appendChild(transparencyField);
    }

    scopeSelect.addEventListener('change', () => {
      sizeNumericInteraction.cancel();
      pendingFillColorChange = null;
      pendingBorderColorChange = null;
      if(typeof scopeCfg.onChange === 'function'){
        scopeCfg.onChange(scopeSelect.value, getContext());
      }
      refreshAggregateScopedBaselines(getContext());
      if(sizeEnabled){
        currentSize = clampNumeric(readSize(getContext()), 0, currentSize);
      }
      currentBorderWidth = clampNumeric(typeof borderCfg.getWidth === 'function' ? borderCfg.getWidth(getContext()) : currentBorderWidth, 0, currentBorderWidth);
      currentBorderColor = typeof borderCfg.getColor === 'function' ? (borderCfg.getColor(getContext()) || currentBorderColor) : currentBorderColor;
      syncFillChipUi();
      syncPatternUi();
      borderInput.value = currentBorderColor || borderInput.value;
      syncBorderChipUi();
      syncTransparency();
      if(fillShapeSwatch && typeof fillShapeSwatch.update === 'function'){
        const nextColor = typeof fillCfg.getColor === 'function' ? fillCfg.getColor(getContext()) : null;
        const nextShape = typeof fillCfg.getShape === 'function' ? fillCfg.getShape(getContext()) : null;
        fillShapeSwatch.update(nextColor, nextShape);
      }
    });

    panel.appendChild(wrap);
    toolbarApi.mountPanels(host, [panel], {
      appendToHost: !shouldClearHost,
      clearHost: shouldClearHost
    });
    if(typeof cfg.hostClass === 'string' && cfg.hostClass.trim()){
      host.classList.add(cfg.hostClass.trim());
    }
    if(toolbarApi && typeof toolbarApi.showHost === 'function'){
      toolbarApi.showHost(host, {
        ownerTabId,
        hostClasses: [typeof cfg.hostClass === 'string' ? cfg.hostClass.trim() : ''].filter(Boolean)
      });
      const requestedDisplay = (typeof cfg.hostDisplay === 'string' && cfg.hostDisplay.trim())
        ? cfg.hostDisplay.trim()
        : '';
      if(requestedDisplay && requestedDisplay !== 'flex'){
        host.style.display = requestedDisplay;
      }
    }else{
      host.style.display = (typeof cfg.hostDisplay === 'string' && cfg.hostDisplay.trim())
        ? cfg.hostDisplay.trim()
        : 'block';
      host.classList.add('font-toolbar-host--visible');
      const dock = host.closest('.workspace-toolbar__dock');
      if(dock){
        dock.classList.add('workspace-toolbar__dock--active');
      }
    }

    try{
      if(host.__symbolToolbarDocClickHandler){
        doc.removeEventListener('click', host.__symbolToolbarDocClickHandler);
        host.__symbolToolbarDocClickHandler = null;
      }
      const onDocClick = evt => {
        const target = evt?.target;
        if(!target){ return; }
        if(host.contains(target)){ return; }
        if(typeof Shared.isColorPickerOpenFor === 'function' && Shared.isColorPickerOpenFor(host)){ return; }
        if(target.closest && target.closest('.shared-color-picker')){ return; }
        hideHost(host);
        if(typeof Shared.hideAllFormatControls === 'function'){
          try{ Shared.hideAllFormatControls(); }catch(e){}
        }
        doc.removeEventListener('click', onDocClick);
        host.__symbolToolbarDocClickHandler = null;
        if(typeof cfg.onClose === 'function'){
          cfg.onClose();
        }
      };
      doc.addEventListener('click', onDocClick);
      host.__symbolToolbarDocClickHandler = onDocClick;
    }catch(e){}

    host.__symbolToolbarRefresh = () => {
      if(!wrap.isConnected || !host.classList.contains('font-toolbar-host--visible')) return false;
      syncPolicyUi();
      syncFillChipUi();
      return true;
    };

    return { host, panel, wrap, scopeSelect };
  };
})(window);
