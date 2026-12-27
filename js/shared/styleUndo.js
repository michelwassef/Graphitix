(function(global){
  'use strict';
  const Shared = global.Shared = global.Shared || {};
  // Style-specific undo helper for aggregate-risk controls.
  // Shared.undoManager remains the undo/redo engine; scalar-only controls may use it directly.
  const styleUndo = Shared.styleUndo = Shared.styleUndo || {};
  const AGGREGATE_SNAPSHOT_MARKER = '__graphitixStyleUndoAggregateSnapshot';

  function getUndoManager(){
    const manager = Shared.undoManager || null;
    if(manager && (typeof manager.recordStateChange === 'function' || typeof manager.record === 'function')){
      return manager;
    }
    return null;
  }

  function defaultSnapshotContext(context){
    const ctx = context && typeof context === 'object' ? context : {};
    return {
      scope: ctx.scope || null,
      scopeValue: ctx.scopeValue || null,
      scopeDataset: ctx.scopeDataset || null,
      scopeKey: ctx.scopeKey || null,
      target: ctx.target || null
    };
  }

  function isAggregateScopeContext(context){
    const scope = String(context?.scope || '').trim().toLowerCase();
    return scope === 'global' || scope === 'graph';
  }

  function captureAggregateState(options = {}){
    const context = options.context;
    const capture = options.capture;
    if(typeof capture !== 'function' || !isAggregateScopeContext(context)){
      return null;
    }
    return {
      [AGGREGATE_SNAPSHOT_MARKER]: true,
      field: String(options.field || '').trim() || null,
      state: capture(String(options.field || '').trim() || null, context)
    };
  }

  function isAggregateStateSnapshot(value){
    return !!(value && typeof value === 'object' && value[AGGREGATE_SNAPSHOT_MARKER] === true);
  }

  function captureScopedValues(options = {}){
    const context = options.context;
    const getter = options.getter;
    if(typeof getter !== 'function' || !isAggregateScopeContext(context)){
      return null;
    }
    const snapshotContext = typeof options.snapshotContext === 'function' ? options.snapshotContext : defaultSnapshotContext;
    const buildContextFromScopeOption = typeof options.buildContextFromScopeOption === 'function'
      ? options.buildContextFromScopeOption
      : null;
    const scopeOptions = Array.isArray(options.scopeOptions) ? options.scopeOptions : [];
    const onScopeContext = typeof options.onScopeContext === 'function' ? options.onScopeContext : null;
    const originalContext = snapshotContext(context);
    const snapshots = [];
    const addSnapshot = scopedContext => {
      if(!scopedContext || !scopedContext.scope){ return; }
      const resolvedContext = snapshotContext(scopedContext);
      if(onScopeContext){
        try{ onScopeContext(resolvedContext, originalContext); }catch(err){}
      }
      snapshots.push({
        context: snapshotContext(resolvedContext),
        value: getter(resolvedContext)
      });
    };
    try{
      addSnapshot(context);
      scopeOptions.forEach(option => {
        if(!option || option.disabled || !buildContextFromScopeOption){ return; }
        const scopedContext = buildContextFromScopeOption(option);
        if(!scopedContext?.scope || isAggregateScopeContext(scopedContext)){ return; }
        addSnapshot(scopedContext);
      });
      return snapshots.length > 1 ? snapshots : null;
    }finally{
      if(onScopeContext){
        try{ onScopeContext(originalContext, originalContext); }catch(err){}
      }
    }
  }

  function recordStateChange(options = {}){
    const manager = options.manager || getUndoManager();
    if(!manager || typeof manager.recordStateChange !== 'function'){
      return false;
    }
    const compare = typeof options.equals === 'function'
      ? options.equals
      : ((a, b) => (a === b) || (a === null && b === null));
    const aggregateFrom = isAggregateStateSnapshot(options.aggregateFrom) ? options.aggregateFrom : null;
    const aggregateTo = isAggregateStateSnapshot(options.aggregateTo) ? options.aggregateTo : null;
    const hasAggregateState = !!(aggregateFrom && aggregateTo && typeof options.applyAggregate === 'function');
    const scopedFrom = !hasAggregateState && Array.isArray(options.scopedFrom) ? options.scopedFrom : null;
    const fromValue = hasAggregateState ? aggregateFrom.state : (scopedFrom || options.from);
    const toValue = hasAggregateState ? aggregateTo.state : options.to;
    if(!hasAggregateState && !scopedFrom && compare(options.from, options.to)){
      return false;
    }
    const restoreContext = typeof options.restoreContext === 'function'
      ? options.restoreContext
      : (snapshot => defaultSnapshotContext(snapshot));
    const apply = typeof options.apply === 'function' ? options.apply : null;
    const beforeApply = typeof options.beforeApply === 'function' ? options.beforeApply : null;
    const afterApply = typeof options.afterApply === 'function' ? options.afterApply : null;
    const sync = typeof options.sync === 'function' ? options.sync : null;
    manager.recordStateChange({
      label: options.label || 'style',
      scope: options.scope || null,
      tabId: options.tabId || undefined,
      from: fromValue,
      to: toValue,
      equals: (hasAggregateState || scopedFrom) ? () => false : compare,
      apply(value, phase){
        if(beforeApply){ beforeApply(value, phase); }
        try{
          if(hasAggregateState){
            options.applyAggregate(value, restoreContext(options.context), phase);
          }else if(apply){
            if(phase === 'undo' && Array.isArray(value)){
              value.forEach(item => {
                apply(item?.value, restoreContext(item?.context), phase, item);
              });
            }else{
              apply(value, restoreContext(options.context), phase, null);
            }
          }
        }finally{
          if(afterApply){ afterApply(value, phase); }
        }
        if(sync){ sync(value, phase); }
        return true;
      }
    });
    return true;
  }

  // A scoped style edit owns only its addressed scalar fields. Absent
  // overrides are part of the history, not equivalent to explicit defaults.
  // Adapters read/write the named live session even during inactive undo.
  function commitOwnedStyleFields({
    tabId, scope, label, changes, isActive, isLive, readStyles, writeStyles,
    defaultChanges = {}, readDefaults = () => ({})
  }){
    const manager = getUndoManager();
    if(!tabId || !manager || !isActive() || !isLive()) return false;
    const entries = Object.entries(changes).filter(([, patch]) => Object.keys(patch).length);
    const defaultFields = Object.keys(defaultChanges);
    if(!entries.length && !defaultFields.length) return false;

    const capture = (source, fields) => Object.fromEntries(
      fields.filter(field => Object.hasOwn(source, field)).map(field => [field, source[field]])
    );
    // An explicit undefined change removes the override; it is not a new
    // stored value. Undo retains exact field presence, including zero.
    const desired = patch => Object.fromEntries(
      Object.entries(patch).filter(([, value]) => value !== undefined)
    );
    const current = readStyles();
    const from = {
      series: Object.fromEntries(entries.map(([key, patch]) =>
        [key, capture(current[key] || {}, Object.keys(patch))])),
      defaults: capture(readDefaults(), defaultFields)
    };
    const to = {
      series: Object.fromEntries(entries.map(([key, patch]) => [key, desired(patch)])),
      defaults: desired(defaultChanges)
    };
    const differs = (before, after, fields) => fields.some(field =>
      Object.hasOwn(before, field) !== Object.hasOwn(after, field) || !Object.is(before[field], after[field]));
    if(!entries.some(([key, patch]) => differs(from.series[key], to.series[key], Object.keys(patch)))
      && !differs(from.defaults, to.defaults, defaultFields)) return false;

    const applyFields = (current, fields, snapshot) => {
      const next = { ...current };
      for(const field of fields){
        if(Object.hasOwn(snapshot, field)) next[field] = snapshot[field];
        else delete next[field];
      }
      return next;
    };
    const apply = snapshot => {
      if(!isLive()) return manager.BLOCKED;
      const styles = { ...readStyles() };
      for(const [key, patch] of entries){
        const next = applyFields(styles[key], Object.keys(patch), snapshot.series[key]);
        if(Object.keys(next).length) styles[key] = next;
        else delete styles[key];
      }
      return writeStyles(styles, applyFields(readDefaults(), defaultFields, snapshot.defaults));
    };
    if(apply(to) !== true) return false;
    manager.recordStateChange({ label, tabId, scope, from, to, apply });
    return true;
  }

  // Overlay roles use the same field-local history as other owned styles.
  // Undo of a newly authored scope restores inheritance, not a default override.
  function commitOwnedOverlayFields({
    targets, patch, readOverlayStyles, writeOverlayStyles, resolveStyle,
    normalizeStyle, patchForTarget = (_target, value) => value, ...owner
  }){
    if(!owner.isActive() || !owner.isLive()) return false;
    const entries = targets.map(target => ({
      target,
      id: JSON.stringify([target.key, target.seriesKey || ''])
    }));
    const readRole = (map, { key, seriesKey }) => seriesKey
      ? map.bySeries?.[seriesKey]?.[key]
      : map[key];
    const readStyles = () => {
      const map = readOverlayStyles();
      return Object.fromEntries(entries.flatMap(({ target, id }) => {
        const role = readRole(map, target);
        return role ? [[id, role]] : [];
      }));
    };

    const map = readOverlayStyles(),
      changes = {};
    for(const { target, id } of entries){
      const inherited = resolveStyle(map, target);
      const rolePatch = patchForTarget(target, patch);
      const editsColor = Object.hasOwn(rolePatch, 'color');
      const colorIntent = editsColor ? { colorIntent: 'explicit' } : {};
      const next = normalizeStyle({ ...inherited, ...rolePatch, ...colorIntent }, target.key);
      if(!next) continue;
      const previous = readRole(map, target),
        effective = previous || inherited || {};
      const candidates = new Set(Object.keys(next));
      if(editsColor && Object.hasOwn(effective, 'colorIntent')) candidates.add('colorIntent');
      const fields = [...candidates].filter(field => !Object.is(next[field], effective[field]));
      if(!fields.length) continue;
      changes[id] = Object.fromEntries((previous ? fields : Object.keys(next)).map(field => [field, next[field]]));
    }

    return commitOwnedStyleFields({
      ...owner,
      changes,
      readStyles,
      writeStyles(roles){
        const next = { ...readOverlayStyles() };
        for(const { target, id } of entries){
          if(!Object.hasOwn(changes, id)) continue;
          const { key, seriesKey } = target,
            role = roles[id];
          if(seriesKey){
            const bySeries = { ...next.bySeries },
              group = { ...bySeries[seriesKey] };
            if(role) group[key] = role;
            else delete group[key];
            if(Object.keys(group).length) bySeries[seriesKey] = group;
            else delete bySeries[seriesKey];
            next.bySeries = bySeries;
          }else if(role) next[key] = role;
          else delete next[key];
        }
        return writeOverlayStyles(next);
      }
    });
  }

  // A marker gesture can fan out over nested owner styles. Replay only the
  // fields it actually changed, including absent overrides; unrelated styles
  // may have changed since the gesture. Ordered arrays are atomic fields.
  function replayOwnedStyleSnapshot(current, before, after){
    if(JSON.stringify(before) === JSON.stringify(after)) return current;
    const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
    if((before === undefined || isRecord(before)) && (after === undefined || isRecord(after))){
      const next = new Map(Object.entries(isRecord(current) ? current : {}));
      const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
      for(const key of keys){
        const value = replayOwnedStyleSnapshot(next.get(key),
          Object.hasOwn(before || {},key) ? before[key] : undefined,
          Object.hasOwn(after || {},key) ? after[key] : undefined);
        if(value === undefined) next.delete(key);
        else next.set(key,value);
      }
      return after === undefined && !next.size ? undefined : Object.fromEntries(next);
    }
    return after;
  }

  function recordOwnedStyleSnapshot({manager=getUndoManager(),tabId,scope,label,before,after,isLive,capture,restore}){
    if(!manager || !tabId || !isLive() || JSON.stringify(before) === JSON.stringify(after)) return false;
    return manager.recordStateChange({
      tabId,scope,label,from:before,to:after,
      apply(snapshot,phase){
        if(!isLive()) return manager.BLOCKED;
        const next = replayOwnedStyleSnapshot(capture(),phase === 'undo' ? after : before,snapshot);
        return restore(next,phase) === false ? manager.BLOCKED : true;
      }
    });
  }

  function recordCommand(options = {}){
    const manager = options.manager || getUndoManager();
    if(!manager || typeof manager.record !== 'function'){
      return false;
    }
    if(typeof options.undo !== 'function' || typeof options.redo !== 'function'){
      return false;
    }
    manager.record({
      label: options.label || 'style',
      scope: options.scope || null,
      ...(options.tabId ? {tabId:options.tabId} : {}),
      ...(options.sourceHistory ? {sourceHistory:true} : {}),
      undo: options.undo,
      redo: options.redo
    });
    return true;
  }

  styleUndo.getUndoManager = getUndoManager;
  styleUndo.isAggregateScopeContext = isAggregateScopeContext;
  styleUndo.captureAggregateState = captureAggregateState;
  styleUndo.isAggregateStateSnapshot = isAggregateStateSnapshot;
  styleUndo.captureScopedValues = captureScopedValues;
  styleUndo.recordStateChange = recordStateChange;
  styleUndo.commitOwnedStyleFields = commitOwnedStyleFields;
  styleUndo.commitOwnedOverlayFields = commitOwnedOverlayFields;
  styleUndo.commitXYRegressionDisplaySupport = function(preference, { readOverlayStyles, writeOverlayStyles, ...owner }){
    const support = Shared.chartStyle.normalizeXYRegressionDisplaySupport(preference);
    if(preference !== null && !support) return false;
    const readDefaults = () => {
      const current = readOverlayStyles();
      return Object.hasOwn(current, 'displaySupport') ? { displaySupport: current.displaySupport } : {};
    };
    if(JSON.stringify(readDefaults().displaySupport) === JSON.stringify(support || undefined)) return false;
    return commitOwnedStyleFields({
      ...owner,
      changes: {},
      readStyles: () => ({}),
      readDefaults,
      defaultChanges: { displaySupport: support || undefined },
      writeStyles(_styles, defaults){
        const next = { ...readOverlayStyles() };
        if(Object.hasOwn(defaults, 'displaySupport')) next.displaySupport = defaults.displaySupport;
        else delete next.displaySupport;
        return writeOverlayStyles(next);
      }
    });
  };
  styleUndo.recordOwnedStyleSnapshot = recordOwnedStyleSnapshot;
  styleUndo.replayOwnedStyleSnapshot = replayOwnedStyleSnapshot;

  // Endpoint fields are drafts until change. Reuse the toolbar's coalesced
  // wheel lifecycle, and restore only the currently projected owner's value
  // on cancellation (never the previous owner's DOM after a tab switch).
  styleUndo.bindAxisEndpointInput = function(input, { bind, key, read, commit }){
    input.dataset.undoIgnore = '1';
    input.dataset.sessionIgnoreDirty = '1';
    input.dataset.toolbarNumericWheelSurface = '1';
    input.dataset.preparedNumericDraft = '1';
    bind(input, 'change', key, (_event, owner) => commit(owner, input));
    bind(input, Shared.workspaceToolbar.numericWheelEndEventName, key, (event, owner) => {
      if(event.detail?.committed !== true && event.detail?.ownerTabId === owner.tabId){
        input.value = read(owner);
      }
    });
    bind(input, 'keydown', key, (event, owner) => {
      if(event.key === 'Escape'){
        input.value = read(owner);
      }
    });
  };

  // Shared ordinary endpoint semantics. Components supply their own
  // serialized field mapping; none publishes a draft or an equivalent value.
  styleUndo.prepareAxisEndpointEdit = function({ endpoint, value, initial }){
    const numeric = value === '' ? null : Number(value);
    const previousNumeric = initial.limit === '' ? null : Number(initial.limit);
    if((numeric !== null && !Number.isFinite(numeric)) || numeric === previousNumeric) return null;
    const nonpositive = number => number !== null && number <= 0;
    const disableLog = initial.logEnabled === true && nonpositive(numeric);
    return {
      numeric, disableLog,
      tracksLog: disableLog || nonpositive(numeric) || nonpositive(previousNumeric),
      hint: Shared.chartStyle.axisTicks.invalidateAutoRangeHintEndpoint(initial.hint, endpoint)
    };
  };

  // Both XY owners serialize the same public limits and saved hints.
  // Scatter additionally retains its historical numeric axis fields.
  styleUndo.commitXYAxisEndpoint = function({ tab, axis, endpoint, value, read,
    project, isLive, captureInitialPayload, afterCommit, duplicateAxisFields = false }){
    const suffix = axis.toUpperCase();
    const bound = endpoint === 'min' ? 'Min' : 'Max';
    const limitKey = axis + bound;
    const hintKey = 'autoRangeHint' + suffix;
    const logKey = 'log' + suffix;
    const zeroKey = 'includeZero' + suffix;
    const manualKey = 'manual' + bound + suffix;
    const axisLogKey = 'logEnabled' + suffix;
    const initial = read();
    const edit = styleUndo.prepareAxisEndpointEdit({ endpoint, value, initial });
    if(!edit) return false;
    const { numeric, disableLog, tracksLog, hint } = edit;
    // An unchanged log choice is not part of this edit. A nonpositive
    // endpoint nevertheless requires a linear axis for safe replay.
    const ownsZero = disableLog && initial.originMode === 'zero';
    const selectState = ({ limit, hint, logEnabled, includeZero }) => ({
      limit, hint, ...(tracksLog ? { logEnabled } : {}), ...(ownsZero ? { includeZero } : {})
    });
    const next = {
      ...selectState(initial), limit: value,
      hint,
      ...(disableLog ? { logEnabled: false } : {}),
      ...(ownsZero ? { includeZero: true } : {})
    };
    const rootKeys = [limitKey, ...(disableLog ? [logKey] : []), ...(ownsZero ? [zeroKey] : [])];
    const axisKeys = [hintKey, ...(duplicateAxisFields ? [manualKey, ...(disableLog ? [axisLogKey] : [])] : [])];
    const pick = (source, keys) => Object.fromEntries(keys
      .filter(key => Object.hasOwn(source, key)).map(key => [key, source[key]]));
    const selectConfig = config => {
      const axisFields = pick(config.axis || {}, axisKeys);
      return { ...pick(config, rootKeys), ...(Object.keys(axisFields).length ? { axis: axisFields } : {}) };
    };
    const configChange = {
      [limitKey]: next.limit,
      ...(disableLog ? { [logKey]: next.logEnabled } : {}),
      ...(ownsZero ? { [zeroKey]: next.includeZero } : {}),
      axis: {
        [hintKey]: next.hint,
        ...(duplicateAxisFields ? {
          [manualKey]: numeric,
          ...(disableLog ? { [axisLogKey]: next.logEnabled } : {})
        } : {})
      }
    };
    return Shared.undoManager.presentation.commitOwnedConfigFields({
      tab, isLive, read: () => selectState(read()), next, selectConfig, configChange,
      captureInitialPayload, project, afterCommit,
      scope: tab.type + 'GraphPanel', label: tab.type + ':' + limitKey,
      reason: tab.type + '-axis-limit-change'
    });
  };

  // Tick presentation settings are independent of each other and the
  // bounds. Own only the edited setting and any affected major observation.
  styleUndo.commitAxisTickSetting = function({ tab, axis, value, read, project,
    isLive, captureInitialPayload, afterCommit, nested = false, setting = 'interval' }){
    if(!tab || !['x','y'].includes(axis) || !isLive()) return false;
    const minor = ['minorTicks', 'minorTickSubdivisions', 'minorTickSpacing', 'minorTickExtent', 'minorTickLengthPercent', 'minorTickStroke'].includes(setting);
    const alignment = setting === 'tickOriginPolicy';
    const reference = setting === 'tickLengthReference';
    const majorLength = setting === 'majorTickLength';
    const independent = minor || alignment || reference || majorLength;
    if(!independent && !['interval', 'origin'].includes(setting)) return false;
    const isInterval = setting === 'interval';
    if(minor){
      if(setting === 'minorTicks' && typeof value !== 'boolean') return false;
      if(setting === 'minorTickSubdivisions' && value !== 'auto' && (!Number.isInteger(value) || value < 1 || value > 9)) return false;
      if(setting === 'minorTickExtent' && value !== null && value !== 'full') return false;
      if(setting === 'minorTickLengthPercent' && value !== null
        && Shared.chartStyle.normalizeMinorTickLengthPercent(value) !== value) return false;
      if(setting === 'minorTickStroke' && value !== null && value !== 'axis') return false;
      if(setting === 'minorTickSpacing' && value !== null
        && Shared.chartStyle.normalizeMinorTickSpacing(value) !== value) return false;
    }else if(majorLength){
      if(value !== null && Shared.chartStyle.normalizeOptionalMajorTickLength(value) !== value) return false;
    }else if(reference){
      if(value !== null && value !== 'edge') return false;
    }else if(alignment){
      if(value !== null && Shared.chartStyle.normalizeTickOriginPolicy(value) !== value) return false;
    }else if(value !== null && (!Number.isFinite(value) || (isInterval && value <= 0))) return false;
    const field = independent ? setting : isInterval ? 'tickInterval' : 'tickStart';
    const initial = read();
    const tracksHint = !independent && initial.hint?.[field] != null;
    if(initial[setting] === value && (value !== null || !tracksHint)) return false;
    // A spacing-only observation has no independent bound leaves. Clearing
    // it must remove the entire observation, not leave an invalid empty hint.
    const spacingOnly = isInterval && tracksHint && Shared.chartStyle.axisTicks.isSpacingOnlyAutoRangeHint(initial.hint);
    const selectState = current => ({ [setting]: current[setting],
      ...(spacingOnly ? { hint: current.hint } :
        tracksHint ? { hintPresent: !!current.hint, hintValue: current.hint?.[field] ?? null } : {}) });
    const next = { [setting]: value, ...(spacingOnly ? { hint: null } :
      tracksHint ? { hintPresent: true, hintValue: null } : {}) };
    const suffix = axis.toUpperCase();
    const settingKey = nested ? field : field + suffix;
    const hintKey = nested ? 'autoRangeHint' : 'autoRangeHint' + suffix;
    const selectConfig = config => {
      const source = config.axis || {};
      const fields = {};
      if(nested){
        if(Object.hasOwn(source[settingKey] || {}, axis)) fields[settingKey] = { [axis]: source[settingKey][axis] };
      }else if(Object.hasOwn(source, settingKey)){
        fields[settingKey] = source[settingKey];
      }
      const hint = nested ? source[hintKey]?.[axis] : source[hintKey];
      if(spacingOnly && (nested ? Object.hasOwn(source[hintKey] || {}, axis) : Object.hasOwn(source, hintKey))){
        fields[hintKey] = nested ? { [axis]: hint } : hint;
      }else if(tracksHint && hint && Object.hasOwn(hint, field)){
        const spacing = { [field]: hint[field] };
        fields[hintKey] = nested ? { [axis]: spacing } : spacing;
      }
      return Object.keys(fields).length ? { axis: fields } : {};
    };
    const hintChange = spacingOnly ? null : { [field]: null };
    const optional = ['minorTickExtent', 'minorTickLengthPercent', 'minorTickStroke'].includes(setting) || alignment || reference;
    const configChange = optional && value === null ? {} : { axis: {
      [settingKey]: nested ? { [axis]: next[setting] } : next[setting],
      ...(tracksHint ? { [hintKey]: nested ? { [axis]: hintChange } : hintChange } : {})
    } };
    return Shared.undoManager.presentation.commitOwnedConfigFields({
      tab, isLive, read: () => selectState(read()), next, selectConfig, configChange,
      project(snapshot){
        const current = read();
        project({ ...current, [setting]: snapshot[setting],
          ...(spacingOnly ? { hint: snapshot.hint } :
            tracksHint ? { hint: { ...current.hint, [field]: snapshot.hintValue } } : {}) });
      },
      captureInitialPayload, afterCommit, scope: tab.type + 'GraphPanel',
      label: tab.type + ':axis:' + axis + ':' + (independent ? setting : 'tick-' + setting),
      reason: tab.type + '-axis-' + (independent ? setting : 'tick-' + setting)
    });
  };
  styleUndo.commitAxisTickInterval = options => styleUndo.commitAxisTickSetting(options);

  // The axis presentation and legacy frame flag are one owner setting.
  // A checkbox/select is only a draft until the owner accepts the edit.
  styleUndo.commitCartesianAxisPresentation = function({ tab, value, read, project,
    isLive, captureInitialPayload, afterCommit }){
    const model = Shared.cartesianAxisPresentation;
    const next = model.normalize(value);
    const selectConfig = config => Object.fromEntries(['axisPresentation2d', 'showFrame']
      .filter(key => Object.hasOwn(config, key)).map(key => [key, config[key]]));
    return Shared.undoManager.presentation.commitOwnedConfigFields({
      tab, isLive, read, next, selectConfig,
      configChange: { axisPresentation2d: next, showFrame: model.toLegacyShowFrame(next) },
      project, captureInitialPayload, afterCommit, scope: tab.type + 'GraphPanel',
      label: tab.type + ':axis-presentation', reason: tab.type + '-axis-presentation'
    });
  };

  // Shared adapter for owner-local controls. The DOM is a draft/projection;
  // history and the durable payload use the same accepted owner endpoint.
  styleUndo.commitOwnerCartesianAxisPresentation = function({owner, host, readControls,
    writeControls, isLive, isActive, frameControl, redraw, projectOptions}){
    const tab = global.Main.session.workspaceState.tabs.find(item => item.id === owner?.tabId);
    if(!tab || !isLive() || !isActive()) return false;
    const model = Shared.cartesianAxisPresentation;
    const controls = Shared.cartesianAxisPresentationControls;
    const read = () => model.fromControls(readControls());
    const prior = read();
    const reason = tab.type + '-axis-presentation';
    const project = value => {
      const showFrame = model.toLegacyShowFrame(value);
      const frame = frameControl?.();
      if(frame) frame.checked = showFrame;
      controls.project(host, value, {showFrame, ...projectOptions?.()});
    };
    const accepted = styleUndo.commitCartesianAxisPresentation({
      tab, value: controls.read(host, prior), read, isLive,
      captureInitialPayload: () => global.Main.components.registry[tab.type].getPayload({tab,tabId:tab.id}),
      project(value){
        writeControls(value, model.toLegacyShowFrame(value));
        if(isActive()) project(value);
      },
      afterCommit(){
        Shared.componentLifecycle.clearPostRestoreDrawSuppression(tab.type,{tabId:tab.id,reason});
        if(isActive()) redraw({reason,renderImpact:'layout',userInitiated:true,silentOverlay:true});
      }
    });
    if(!accepted && isActive()) project(prior);
    return accepted;
  };

  // Label movement owns just one position, including its automatic/null
  // representation. Replaying a rendered baseline would invent a manual
  // position and break subsequent resize/font layout.
  styleUndo.commitLabelPosition = function({ tab, key, value, read, project,
    isLive, captureInitialPayload, afterCommit }){
    const legend = key === 'legend';
    const coordinates = ['x', 'y', 'relX', 'relY'].every(field => Number.isFinite(value?.[field]));
    if(!['title', 'xLabel', 'yLabel', 'legend'].includes(key) || (value !== null && (legend
      ? !coordinates || value.anchor !== Shared.chartStyle.LEGEND_POSITION_ANCHOR
      : !coordinates && !Shared.cartesianAxisPresentation?.isTitleDistance(value)))) return false;
    const selectConfig = config => Object.hasOwn(config.labelPositions || {}, key)
      ? { labelPositions: { [key]: config.labelPositions[key] } } : {};
    return Shared.undoManager.presentation.commitOwnedConfigFields({
      tab, isLive, read, next: value, selectConfig,
      configChange: { labelPositions: { [key]: value } },
      project, captureInitialPayload, afterCommit, scope: tab.type + 'GraphPanel',
      label: tab.type + ':' + key + '-position', reason: tab.type + (legend ? '-legend-position' : '-title-position')
    });
  };

  // Ordinary legend binders supply their owner-local projection, not a
  // persistence callback. The shared transaction publishes exactly once.
  styleUndo.commitStyleLabelPosition = function({ tab, key, value, read, project,
    isLive, captureInitialPayload, afterCommit }){
    const coordinates = ['x', 'y', 'relX', 'relY'].every(field => Number.isFinite(value?.[field]));
    if(!['title', 'xLabel', 'yLabel', 'legend'].includes(key) || (value !== null
      && !coordinates && !Shared.cartesianAxisPresentation?.isTitleDistance(value))) return false;
    const selectStyle = style => Object.hasOwn(style.labelPositions || {}, key)
      ? { labelPositions: { [key]: style.labelPositions[key] } } : {};
    return Shared.undoManager.presentation.commitOwnedConfigFields({
      tab, isLive, read, next: value,
      selectConfig: () => ({}), configChange: {},
      selectStyle, styleChange: { labelPositions: { [key]: value } },
      project, captureInitialPayload, afterCommit, scope: tab.type + 'GraphPanel',
      label: tab.type + ':' + key + '-position', reason: tab.type + '-title-position'
    });
  };

  styleUndo.commitLegendPosition = function({owner,value,read,project,isLive,redraw}){
    const session = global.Main.session;
    const tab = session.workspaceState.tabs.find(item => item.id === owner?.tabId);
    if(!tab) return false;
    const reason = tab.type + '-legend-position';
    return styleUndo.commitLabelPosition({
      tab,key:'legend',value,read,project,isLive,
      captureInitialPayload:()=>global.Main.components.registry[tab.type].getPayload({tab,tabId:tab.id}),
      afterCommit(phase){
        Shared.componentLifecycle.clearPostRestoreDrawSuppression(tab.type,{tabId:tab.id,reason});
        // The accepted gesture already painted the exact position. History
        // replay, unlike the gesture, has no live preview to publish.
        if(phase !== 'commit' && session.getActiveTab() === tab) redraw(reason);
      }
    });
  };

  styleUndo.commitLegendLayout = function({ tab, value, read, project,
    isLive, captureInitialPayload, afterCommit }){
    const next = Shared.chartStyle.normalizeLegendLayout(value);
    const selectConfig = config => {
      const layout = Shared.chartStyle.normalizeLegendLayout(config.legendLayout);
      return layout ? { legendLayout: layout } : {};
    };
    return Shared.undoManager.presentation.commitOwnedConfigFields({
      tab, isLive, read, next, selectConfig,
      configChange: next ? { legendLayout: next } : {},
      project, captureInitialPayload, afterCommit, scope: tab.type + 'GraphPanel',
      label: tab.type + ':legend-layout', reason: tab.type + '-legend-layout'
    });
  };

  // Membership belongs to one admitted occurrence, not to the appearance
  // map or the graph-wide legend switch. Undo must leave other occurrences
  // (including dormant entries) and their exact automatic state untouched.
  function commitLegendOccurrenceField({tab,id,value,read,project,isLive,canEdit,
    captureInitialPayload,afterCommit,field,withValue,reason}){
    if(!Shared.datasetPresentation.legendOccurrences.parse(id) || !canEdit()) return false;
    const selectConfig = config => Object.hasOwn(config[field] || {},id)
      ? {[field]:{[id]:config[field][id]}} : {};
    return Shared.undoManager.presentation.commitOwnedConfigFields({
      tab,isLive,sourceHistory:true,read:()=>read()?.[id] ?? null,next:value,selectConfig,
      configChange:value === null ? {} : {[field]:{[id]:value}},
      project:state=>project(withValue(read(),id,state)),
      captureInitialPayload,afterCommit,scope:tab.type+'GraphPanel',
      label:tab.type+':'+reason,reason:tab.type+'-'+reason
    });
  }

  styleUndo.commitLegendMembership = function(options){
    if(![null,'visible','hidden','absent'].includes(options.value)) return false;
    return commitLegendOccurrenceField({...options,field:'legendMembership',reason:'legend-membership',
      withValue:Shared.datasetPresentation.legendOccurrences.withState});
  };

  styleUndo.commitLegendText = function(options){
    const model = Shared.datasetPresentation.legendOccurrences;
    if(!model.parse(options.id)) return false;
    const value = options.value === null ? null : model.normalizeText({[options.id]:options.value})[options.id];
    return commitLegendOccurrenceField({...options,value,field:'legendText',reason:'legend-text',withValue:model.withText});
  };

  // A palette projection is not an authored override. Select only the
  // addressed durable leaf and retain the actual absence of that leaf in
  // history. Physical linked-series addresses use the presentation rebase
  // path rather than replaying a stale slot in a changed source.
  styleUndo.commitStyleMapValue = function({tab,field,key,property,value,read,project,isLive,
    captureInitialPayload,afterCommit,reason,physical=false}){
    if(!key || value===undefined || !isLive()) return false;
    const preserveEntry=property && Object.hasOwn(read()||{},key);
    const selectConfig=config=>{
      if(!Object.hasOwn(config,field)) return {};
      const map=config[field]||{};
      if(!Object.hasOwn(map,key)) return {[field]:{}};
      const entry=map[key];
      if(property && !Object.hasOwn(entry||{},property) && !preserveEntry) return {[field]:{}};
      return {[field]:{[key]:property
        ? (Object.hasOwn(entry||{},property)?{[property]:entry[property]}:{}) : entry}};
    };
    const change={[field]:{[key]:property?{[property]:value}:value}};
    return Shared.undoManager.presentation.commitOwnedConfigFields({
      tab,isLive,read:()=>selectConfig({[field]:read()}),next:change,
      selectConfig,configChange:change,project:()=>project(tab.payload.config[field]||{}),
      captureInitialPayload,afterCommit,scope:tab.type+'GraphPanel',
      label:tab.type+':'+reason,reason:tab.type+'-'+reason,
      sourceHistory:physical,rebaseLinkedAppearance:physical
    });
  };

  styleUndo.commitMarkerSizePolicy = function({tab,value,read,project,isLive,captureInitialPayload,afterCommit}){
    const next = Shared.symbolGeometry.normalizeSizePolicy(value);
    const selectConfig = config => config.markerSizePolicy === 'fixed' ? {markerSizePolicy:'fixed'} : {};
    return Shared.undoManager.presentation.commitOwnedConfigFields({
      tab,isLive,read,next,selectConfig,configChange:next ? {markerSizePolicy:next} : {},
      project,captureInitialPayload,afterCommit,scope:tab.type+'GraphPanel',
      label:tab.type+':marker-size-policy',reason:tab.type+'-marker-size-policy'
    });
  };

  styleUndo.recordCommand = recordCommand;
})(typeof window !== 'undefined' ? window : globalThis);
