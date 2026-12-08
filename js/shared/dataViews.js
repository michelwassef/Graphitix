(function(global){
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  if(!Shared.delimitedText && typeof require === 'function') Shared.delimitedText = require('./delimitedText.js');
  const dataViews = Shared.dataViews = Shared.dataViews || {};
  if(!Shared.dataViewPersistence && typeof require === 'function'){
    try{
      require('./dataViewPersistence.js');
    }catch(_err){
      // Browser builds load dataViewPersistence.js before dataViews.js.
    }
  }
  const VERSION = 4;
  const DEFAULT_MAX_VIEWS = 12;
  const tableProjectionDepth = new WeakMap();
  let nextExportMenuId = 1;

  function debugLog(message, payload){
    if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
      console.debug('Debug: dataViews ' + message, payload || {});
    }
  }

  function nowMs(){
    if(global.performance && typeof global.performance.now === 'function'){
      return global.performance.now();
    }
    return Date.now();
  }

  function shapeOfMatrix(matrix){
    if(Shared.dataTransforms && typeof Shared.dataTransforms.matrixShape === 'function'){
      return Shared.dataTransforms.matrixShape(matrix);
    }
    if(!Array.isArray(matrix)){
      return { rows: 0, cols: 0 };
    }
    let cols = 0;
    for(let i = 0; i < matrix.length; i += 1){
      const row = matrix[i];
      if(Array.isArray(row) && row.length > cols){
        cols = row.length;
      }
    }
    return { rows: matrix.length, cols };
  }

  function cloneSimple(value){
    if(value === null || typeof value !== 'object') return value;
    // DataView descriptors are persisted JSON. If an unexpected circular or
    // unsupported object reaches this boundary, reject it rather than giving
    // another tab a writable alias to the owner's live descriptor.
    try{
      return JSON.parse(JSON.stringify(value));
    }catch(err){
      throw new TypeError('DataView metadata must be JSON-serializable.', { cause: err });
    }
  }

  // Persistable structured cells are plain objects/arrays. Copy them without
  // aliases, preserving undefined, NaN and negative zero inside the matrix.
  function copyPlainStructuredCell(value, seen = new WeakMap()){
    if(value === null || typeof value !== 'object') return value;
    if(seen.has(value)) return seen.get(value);
    const array = Array.isArray(value);
    const prototype = Object.getPrototypeOf(value);
    if(!array && prototype !== Object.prototype && prototype !== null){
      throw new TypeError('Unsupported structured DataView cell type.');
    }
    const copy = array ? new Array(value.length) : Object.create(prototype);
    seen.set(value, copy);
    for(const key of Object.keys(value)){
      Object.defineProperty(copy, key, {
        value: copyPlainStructuredCell(value[key], seen),
        enumerable: true, configurable: true, writable: true
      });
    }
    return copy;
  }

  // A detached transfer/snapshot is writable and never aliases the owner.
  // Only real edits/owner hydration call ownMatrix, which freezes the *owned*
  // copy once. A frozen canonical matrix can be read at native array speed
  // without the per-cell overhead or extra memory of deep read Proxies.
  function snapshotMatrix(matrix){
    if(!Array.isArray(matrix)) return [];
    return matrix.map(row => {
      if(!Array.isArray(row)) return [];
      const copy = row.slice();
      for(let i = 0; i < copy.length; i += 1){
        if(copy[i] !== null && typeof copy[i] === 'object'){
          copy[i] = copyPlainStructuredCell(copy[i]);
        }
      }
      return copy;
    });
  }

  function freezeOwnedMatrix(matrix){
    const visited = new WeakSet();
    function freezeCell(value){
      if(value === null || typeof value !== 'object' || visited.has(value)) return;
      visited.add(value);
      if(!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype
        && Object.getPrototypeOf(value) !== null){
        throw new TypeError('Unsupported structured DataView cell type.');
      }
      for(const key of Object.keys(value)){
        const child = value[key];
        if(child !== null && typeof child === 'object') freezeCell(child);
      }
      Object.freeze(value);
    }
    // Matrices/rows are always ordinary arrays. Avoid generating millions of
    // property keys and per-scalar recursive calls on large numeric tables.
    for(const row of matrix){
      for(let i = 0; i < row.length; i += 1){
        const cell = row[i];
        if(cell !== null && typeof cell === 'object') freezeCell(cell);
      }
      Object.freeze(row);
    }
    Object.freeze(matrix);
    return matrix;
  }

  function ownMatrix(matrix){
    return freezeOwnedMatrix(snapshotMatrix(matrix));
  }

  function matricesEqual(left, right){
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length
      && left.every((row, index) => Array.isArray(row) && Array.isArray(right[index])
        && row.length === right[index].length
        && row.every((cell, col) => Object.is(cell, right[index][col])));
  }

  function matrixShapesMatch(left, right){
    const leftShape = shapeOfMatrix(left);
    const rightShape = shapeOfMatrix(right);
    return leftShape.rows === rightShape.rows && leftShape.cols === rightShape.cols;
  }

  function truncateLabel(label, maxLength){
    const text = String(label || '').trim();
    const limit = Number.isFinite(maxLength) ? Math.max(8, Math.floor(maxLength)) : 40;
    if(text.length <= limit){
      return text;
    }
    return `${text.slice(0, Math.max(4, limit - 3))}...`;
  }

  function sanitizeSuggestedFileName(value, fallback){
    const base = String(value || '').trim() || String(fallback || '').trim() || 'data-view';
    return base.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim() || 'data-view';
  }

  function normalizePickerMimeType(value, fallback){
    const raw = String(value || '').trim();
    if(!raw){
      return fallback || 'application/octet-stream';
    }
    const primary = raw.split(';')[0].trim().toLowerCase();
    if(primary && /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(primary)){
      return primary;
    }
    return fallback || 'application/octet-stream';
  }

  function getActiveWorkspaceTitle(){
    try{
      const tab = global.Main?.session?.getActiveTab?.();
      const title = String(tab?.title || '').trim();
      return title || '';
    }catch(err){
      return '';
    }
  }

  function buildDelimitedText(data, delimiter){
    const delim = delimiter === '\t' ? '\t' : ',';
    return Shared.delimitedText.serialize(Array.isArray(data) ? data : [], {
      delimiter: delim, recordEnding: delim === '\t' ? '\n' : '\r\n',
      format: Shared.delimitedText.finiteText
    });
  }

  function normalizeTitle(value, fallback){
    const text = String(value || '').trim();
    return text || fallback;
  }

  function nextDerivedTitle(views){
    let count = 1;
    const source = Array.isArray(views) ? views : [];
    for(let i = 0; i < source.length; i += 1){
      const view = source[i];
      if(view && view.kind === 'derived'){
        count += 1;
      }
    }
    return `Derived ${count}`;
  }

  function normalizeViewRecord(input, fallbackKind){
    const source = input && typeof input === 'object' ? input : {};
    const kind = source.kind === 'raw' ? 'raw' : (fallbackKind === 'raw' ? 'raw' : 'derived');
    const id = kind === 'raw' ? 'raw' : String(source.id || '').trim();
    const transformOptions = source.transformOptions
      && typeof source.transformOptions === 'object'
      && !Array.isArray(source.transformOptions)
      ? cloneSimple(source.transformOptions)
      : null;
    const replayable = kind !== 'raw'
      && source.replayable === true
      && !!transformOptions
      && Shared.dataViewPersistence?.isTransformSpecReplayable?.(source.transformSpec) === true;
    return {
      id: id || null,
      kind,
      readOnly: kind === 'raw' && source.readOnly === true,
      title: normalizeTitle(source.title, kind === 'raw' ? 'Raw' : 'Derived'),
      data: ownMatrix(source.data),
      sourceViewId: source.sourceViewId == null ? null : String(source.sourceViewId),
      transformSpec: source.transformSpec ? cloneSimple(source.transformSpec) : null,
      transformOptions,
      replayable,
      // Absent is not an empty computed matrix. A lite archive must replay a
      // missing cache even when the saved source revision still matches.
      sourceDataStale: kind === 'derived'
        && (source.sourceDataStale === true || !Array.isArray(source.data)),
      replayProof: kind === 'derived' && source.replayProof ? cloneSimple(source.replayProof) : null,
      computationKey: kind === 'derived' ? String(source.computationKey || '') : '',
      sourceDatasetRevision: kind === 'derived' && Number.isSafeInteger(source.sourceDatasetRevision)
        ? source.sourceDatasetRevision : null,
      revision: Number.isSafeInteger(source.revision) ? source.revision : 0,
      summary: source.summary ? cloneSimple(source.summary) : null,
      shareExclusions: typeof source.shareExclusions === 'boolean' ? source.shareExclusions : null,
      exclusions: source.exclusions ? cloneSimple(source.exclusions) : null,
      filters: source.filters ? cloneSimple(source.filters) : null,
      createdAt: Number.isFinite(Number(source.createdAt)) ? Number(source.createdAt) : nowMs()
    };
  }

  // Resolve one canonical Raw record before hydrating any owner state. Raw is
  // positional only in legacy archives with *no* explicit Raw identity; an
  // explicit Raw record may appear anywhere in the serialized list. Derived
  // identifiers are immutable references in the dependency graph, so a
  // duplicate is corruption, not an opportunity to guess a new identifier.
  function normalizeRestoredViews(incomingViews, fallbackData){
    const usedIds = new Set(['raw']);
    for(const record of incomingViews){
      if(!record || typeof record !== 'object' || Array.isArray(record)){
        throw new Error('Invalid data view record.');
      }
    }
    const rawIndex = Shared.dataViewPersistence.resolveRawViewIndex(incomingViews);
    if(rawIndex < 0){
      throw new Error('Missing Raw data view identity.');
    }
    // Reserve explicit identifiers first. An unnamed legacy record must not
    // steal a name from a later, explicitly identified source/dependent.
    for(let index = 0; index < incomingViews.length; index += 1){
      if(index === rawIndex) continue;
      const id = String(incomingViews[index].id || '').trim();
      if(!id) continue;
      if(usedIds.has(id)) throw new Error('Duplicate data view identity.');
      usedIds.add(id);
    }

    const raw = normalizeViewRecord(incomingViews[rawIndex], 'raw');
    raw.sourceViewId = null;
    if(!Array.isArray(incomingViews[rawIndex].data)){
      raw.data = ownMatrix(fallbackData);
    }
    const restored = [raw];
    let localCounter = 1;
    for(let index = 0; index < incomingViews.length; index += 1){
      if(index === rawIndex) continue;
      const normalized = normalizeViewRecord(incomingViews[index], 'derived');
      if(!normalized.id){
        let candidate = index + 2;
        while(usedIds.has(`view-${candidate}`)) candidate += 1;
        normalized.id = `view-${candidate}`;
        usedIds.add(normalized.id);
      }
      const match = normalized.id.match(/^view-(\d+)$/);
      if(match){
        const value = Number(match[1]);
        if(Number.isSafeInteger(value)) localCounter = Math.max(localCounter, value);
      }
      restored.push(normalized);
    }
    return { views: restored, nextIdCounter: localCounter };
  }

  function isTableProjectionActive(table){
    return !!table && (tableProjectionDepth.get(table) || 0) > 0;
  }

  function applyViewToTable(table, view, options){
    if(!table || typeof table.loadData !== 'function' || !view){
      return false;
    }
    const settings = options && typeof options === 'object' ? options : {};
    const nextData = Array.isArray(view.data) ? view.data : [];
    table.__dataViewsReadOnly = view.kind !== 'raw' || view.readOnly === true;
    // Snapshot view-owned state before loadData. Component load hooks may run
    // synchronously, but an atomic projection must never capture the previous
    // table view into the newly activated DataView.
    const exclusions = view.exclusions ? cloneSimple(view.exclusions) : null;
    const filters = view.filters ? cloneSimple(view.filters) : null;
    const loadOptions = settings.loadOptions && typeof settings.loadOptions === 'object'
      ? { ...settings.loadOptions }
      : {};
    loadOptions.structureOperation = 'view-projection';
    if(!Object.prototype.hasOwnProperty.call(loadOptions, 'suppressSchedule')){
      loadOptions.suppressSchedule = settings.suppressLoadSchedule !== false;
    }

    return withTableProjection(table, () => {
      table.loadData(nextData, loadOptions);
      if(typeof settings.applyExclusions === 'function'){
        settings.applyExclusions(table, exclusions);
      }else if(typeof table.applyExclusions === 'function'){
        table.applyExclusions(exclusions, {
          silent: true,
          source: settings.exclusionSource || 'data-view-switch'
        });
      }
      if(typeof table.applyFilters === 'function'){
        table.applyFilters(filters, {
          schedule: false,
          reason: settings.filterReason || 'data-view-switch'
        });
      }
      return true;
    });
  }

  function withTableProjection(table, project){
    const currentDepth = tableProjectionDepth.get(table) || 0;
    tableProjectionDepth.set(table, currentDepth + 1);
    try{
      return project();
    }finally{
      if(currentDepth > 0){
        tableProjectionDepth.set(table, currentDepth);
      }else{
        tableProjectionDepth.delete(table);
      }
    }
  }

  function defaultLabelForTransform(spec){
    const normalized = Shared.dataTransforms?.normalizeTransformSpec
      ? Shared.dataTransforms.normalizeTransformSpec(spec)
      : (spec || {});
    const type = String(normalized.type || '').toLowerCase();
    if(type === 'cpm'){ return 'CPM'; }
    if(type === 'log'){
      const base = Number(normalized.base) || 2;
      const pseudo = Number(normalized.pseudoCount) || 0;
      if(pseudo === 1){
        return `log${base}(x+1)`;
      }
      if(pseudo){
        return `log${base}(x+${pseudo})`;
      }
      return `log${base}(x)`;
    }
    if(type === 'scale'){
      return `x*${normalized.factor}`;
    }
    if(type === 'divide'){
      return `x/${normalized.divisor}`;
    }
    if(type === 'add'){
      return `x+${normalized.value}`;
    }
    if(type === 'subtract'){
      return `x-${normalized.value}`;
    }
    if(type === 'custom'){
      return truncateLabel(normalized.expression, 28);
    }
    if(type === 'centerrows'){
      return normalized.method === 'median' ? 'Center rows (median)' : 'Center rows (mean)';
    }
    if(type === 'centercolumns'){
      return normalized.method === 'median' ? 'Center cols (median)' : 'Center cols (mean)';
    }
    if(type === 'normalizerows'){ return 'Normalize Rows'; }
    if(type === 'normalizecolumns'){ return 'Normalize Columns'; }
    if(type === 'rnaseqnormalizedlog'){ return 'RNA-seq log (filtered genes)'; }
    return type || 'Derived';
  }

  function defaultLabelForPipeline(specs){
    const source = Array.isArray(specs) ? specs : [];
    const labels = source
      .map(spec => defaultLabelForTransform(spec))
      .filter(label => typeof label === 'string' && label.trim().length > 0);
    if(!labels.length){
      return 'Pipeline';
    }
    const joined = labels.join(' + ');
    return joined.length > 64 ? `${joined.slice(0, 61)}...` : joined;
  }

  function scopedTransformTitle(title,scope){
    const labels={x:'X',y:'Y',xy:'X and Y'};
    return Object.hasOwn(labels,scope)?title+' ('+labels[scope]+')':title;
  }

  function describeTransformTitle(spec, options){
    const fallback = spec?.type === 'pipeline' ? defaultLabelForPipeline(spec.specs) : defaultLabelForTransform(spec);
    return scopedTransformTitle(normalizeTitle(options?.title, fallback), options?.transformOptions?.targetScope);
  }

  function createManager(options){
    const settings = options && typeof options === 'object' ? options : {};
    const componentKey = String(settings.componentKey || '').trim();
    // maxViews is legacy configuration; never silently discard user-created data.
    const maxViews = Math.max(2, Number(settings.maxViews) || DEFAULT_MAX_VIEWS);
    const onActiveViewChanged = typeof settings.onActiveViewChanged === 'function'
      ? settings.onActiveViewChanged
      : null;
    const onComputedInvalidated = typeof settings.onComputedInvalidated === 'function'
      ? settings.onComputedInvalidated
      : null;
    const onInteraction = typeof settings.onInteraction === 'function'
      ? settings.onInteraction
      : null;
    const resolveWorkspaceTitle = typeof settings.getFileTabTitle === 'function'
      ? settings.getFileTabTitle
      : getActiveWorkspaceTitle;

    let mounted = null;
    let views = [];
    let activeViewId = 'raw';
    let computedSelection = null;
    let nextIdCounter = 1;
    let inActiveCallback = false;
    let sharedExclusions = null;

    const manager = {};

    // Owner matrices are deeply frozen on publication and can be borrowed at
    // full native array speed. Only the mutable view *descriptor* and its
    // metadata need lazy read-only Proxies. No extra matrix cache is created.
    const borrowedValues = new WeakMap();
    // Preserve the immutable-matrix borrow contract for retained handles even
    // after a later deserialize replaces the owner's active view records.
    const borrowedOwnerViews = new WeakSet();
    function borrowReadOnly(value){
      if(value === null || typeof value !== 'object') return value;
      const existing = borrowedValues.get(value);
      if(existing) return existing;
      const borrowed = new Proxy(value, {
        get(target, property, receiver){
          const member = Reflect.get(target, property, receiver);
          // Only canonical owner views may expose their deeply frozen matrices
          // directly. Arbitrary frozen metadata objects can have mutable
          // descendants, so they must still pass through the read-only Proxy.
          if(property === 'data' && borrowedOwnerViews.has(target) && Array.isArray(member)
            && Object.isFrozen(member)) return member;
          return borrowReadOnly(member);
        },
        // Descriptors are another read path: without this trap a caller can
        // retrieve a canonical row via Object.getOwnPropertyDescriptor(data, '0').
        getOwnPropertyDescriptor(target, property){
          const descriptor = Reflect.getOwnPropertyDescriptor(target, property);
          if(descriptor && Object.prototype.hasOwnProperty.call(descriptor, 'value')
            && descriptor.configurable !== false){
            const member = descriptor.value;
            if(property === 'data' && borrowedOwnerViews.has(target) && Array.isArray(member)
              && Object.isFrozen(member)) return descriptor;
            return { ...descriptor, value: borrowReadOnly(member) };
          }
          return descriptor;
        },
        set(){ throw new TypeError('DataView data is read-only; use the manager update API.'); },
        deleteProperty(){ throw new TypeError('DataView data is read-only; use the manager update API.'); },
        defineProperty(){ throw new TypeError('DataView data is read-only; use the manager update API.'); },
        setPrototypeOf(){ throw new TypeError('DataView data is read-only; use the manager update API.'); },
        preventExtensions(){ throw new TypeError('DataView data is read-only; use the manager update API.'); }
      });
      borrowedValues.set(value, borrowed);
      return borrowed;
    }

    function publicView(view){
      // Read-only live descriptors preserve the existing identity contract:
      // a retained view handle observes later revisions/recomputations without
      // ever exposing a mutable owner reference.
      if(!view) return null;
      borrowedOwnerViews.add(view);
      return borrowReadOnly(view);
    }

    function findViewIndex(viewId){
      const id = String(viewId || '').trim();
      if(!id){
        return -1;
      }
      for(let i = 0; i < views.length; i += 1){
        if(views[i]?.id === id){
          return i;
        }
      }
      return -1;
    }

    function getView(viewId){
      const targetId = viewId == null ? activeViewId : viewId;
      const index = findViewIndex(targetId);
      if(index < 0){
        return null;
      }
      return views[index];
    }

    function viewSharesExclusions(view){
      return !!view && view.shareExclusions !== false;
    }

    function syncSharedExclusionsToViews(targetViews = views, exclusions = sharedExclusions){
      for(let i = 0; i < targetViews.length; i += 1){
        if(viewSharesExclusions(targetViews[i])){
          targetViews[i].exclusions = exclusions ? cloneSimple(exclusions) : null;
        }
      }
    }

    function inferViewExclusionSharing(view, resolving, resolveView = getView){
      if(!view){
        return false;
      }
      if(view.kind === 'raw'){
        view.shareExclusions = true;
        return true;
      }
      if(typeof view.shareExclusions === 'boolean'){
        return view.shareExclusions;
      }
      const resolvingIds = resolving || new Set();
      if(resolvingIds.has(view.id)){
        view.shareExclusions = false;
        return false;
      }
      resolvingIds.add(view.id);
      const sourceView = resolveView(view.sourceViewId || 'raw');
      const shares = !!sourceView
        && inferViewExclusionSharing(sourceView, resolvingIds, resolveView)
        && matrixShapesMatch(view.data, sourceView.data);
      resolvingIds.delete(view.id);
      view.shareExclusions = shares;
      return shares;
    }

    function notifyUserMutation(reason, userMutation){
      // Checkpoint the completed view operation, not intermediate projection
      // changes. Hydration and table write-through publish through their own paths.
      if(userMutation && settings.ownerTable){
        Shared.hot?.markOwnedDataViewsMutation?.(settings.ownerTable, manager, reason);
      }
    }

    function emitActiveChanged(reason, previousViewId){
      if(!onActiveViewChanged || inActiveCallback){
        return;
      }
      const active = getView(activeViewId);
      if(!active){
        return;
      }
      inActiveCallback = true;
      try{
        onActiveViewChanged(publicView(active), {
          reason: reason || 'activate',
          previousViewId: previousViewId || null,
          componentKey
        });
      }catch(err){
        debugLog('active view callback failed', { message: err?.message || String(err) });
      }finally{
        inActiveCallback = false;
      }
    }

    function buildViewId(){
      nextIdCounter += 1;
      return `view-${nextIdCounter}`;
    }

    function ensureRawView(rawData){
      if(views.length){
        const first = views[0];
        if(first && first.kind === 'raw'){
          if(Array.isArray(rawData)){
            first.data = ownMatrix(rawData);
          }
          if(!first.id){
            first.id = 'raw';
          }
          first.shareExclusions = true;
          first.exclusions = sharedExclusions ? cloneSimple(sharedExclusions) : null;
          return publicView(first);
        }
      }
      const raw = {
        id: 'raw',
        kind: 'raw',
        title: 'Raw',
        data: ownMatrix(rawData),
        sourceViewId: null,
        transformSpec: null,
        summary: null,
        shareExclusions: true,
        exclusions: sharedExclusions ? cloneSimple(sharedExclusions) : null,
        filters: null,
        createdAt: nowMs(),
        revision: 0
      };
      views.unshift(raw);
      return publicView(raw);
    }

    function toSerializableRecord(view){
      return {
        id: view.id,
        kind: view.kind,
        readOnly: view.readOnly === true,
        title: view.title,
        data: view.data,
        sourceViewId: view.sourceViewId || null,
        transformSpec: view.transformSpec ? cloneSimple(view.transformSpec) : null,
        transformOptions: view.transformOptions ? cloneSimple(view.transformOptions) : null,
        replayable: view.kind === 'derived' ? view.replayable === true : false,
        sourceDataStale: view.kind === 'derived' && view.sourceDataStale === true,
        computationKey: view.kind === 'derived' ? String(view.computationKey || '') : '',
        sourceDatasetRevision: view.kind === 'derived' ? view.sourceDatasetRevision ?? null : null,
        summary: view.summary ? cloneSimple(view.summary) : null,
        shareExclusions: viewSharesExclusions(view),
        exclusions: view.exclusions ? cloneSimple(view.exclusions) : null,
        filters: view.filters ? cloneSimple(view.filters) : null,
        createdAt: view.createdAt,
        revision: view.revision ?? 0
      };
    }

    function createTabItem(doc, view){
      const item = doc.createElement('div');
      item.className = 'data-view-tabs__item';
      item.dataset.viewId = view.id;

      const tab = doc.createElement('button');
      tab.type = 'button';
      tab.className = 'data-view-tabs__tab';
      tab.dataset.viewId = view.id;
      item.appendChild(tab);

      const save = doc.createElement('button');
      save.type = 'button';
      save.className = 'data-view-tabs__save';
      save.dataset.viewId = view.id;
      save.setAttribute('aria-haspopup', 'menu');
      save.setAttribute('aria-expanded', 'false');
      save.textContent = '\u{1F4BE}';
      item.appendChild(save);

      if(view.kind !== 'raw'){
        const close = doc.createElement('button');
        close.type = 'button';
        close.className = 'data-view-tabs__close';
        close.dataset.viewId = view.id;
        const closeIcon = doc.createElement('span');
        closeIcon.className = 'data-view-tabs__close-icon';
        closeIcon.setAttribute('aria-hidden', 'true');
        closeIcon.textContent = '\u00D7';
        close.appendChild(closeIcon);
        item.appendChild(close);
      }
      return item;
    }

    function updateTabItem(item, view){
      const [tab, save, close] = item.children;
      const active = view.id === activeViewId;
      const stale = view.kind === 'derived' && view.sourceDataStale === true;
      const readOnly = view.kind === 'derived' || view.readOnly === true;
      item.classList.toggle('data-view-tabs__item--active', active);
      tab.classList.toggle('data-view-tabs__tab--active', active);
      tab.setAttribute('aria-pressed', String(active));
      tab.disabled = stale;
      tab.title = stale
        ? 'Source changed. Recompute this result before opening it.'
        : readOnly ? 'Calculated data · read-only. Change the original data or analysis parameters to update.' : '';
      if(readOnly){
        tab.setAttribute('aria-label', `${view.title}, computed read-only data`);
      }else{
        tab.removeAttribute('aria-label');
      }
      if(tab.textContent !== view.title) tab.textContent = view.title;
      save.disabled = stale;
      save.setAttribute('aria-label', `Save ${view.title}`);
      save.title = stale ? 'Recompute before exporting this result.' : `Save ${view.title}`;
      close?.setAttribute('aria-label', `Close ${view.title}`);
    }

    function renderTabs(){
      if(!mounted?.tabs) return;
      const { tabs } = mounted;
      const doc = tabs.ownerDocument || global.document;
      const focused = tabs.contains(doc.activeElement) ? doc.activeElement : null;
      const existing = new Map(Array.from(tabs.children, item => [item.dataset.viewId, item]));
      const viewIds = new Set(views.map(view => view.id));
      for(const [id, item] of existing){
        if(!viewIds.has(id)){
          item.remove();
          existing.delete(id);
        }
      }

      // Reconcile this owner's mounted controls by view identity. Replacing a
      // pressed button during an analysis refresh cancels the browser's click;
      // replacing an export trigger also loses its keyboard/menu ownership.
      views.forEach((view, index) => {
        let item = existing.get(view.id);
        const needsClose = view.kind !== 'raw';
        if(item && !!item.querySelector('.data-view-tabs__close') !== needsClose){
          item.remove();
          item = null;
        }
        if(!item) item = createTabItem(doc, view);
        updateTabItem(item, view);
        const atIndex = tabs.children[index] || null;
        if(item !== atIndex) tabs.insertBefore(item, atIndex);
      });
      mounted.reconcileExportMenu();

      if(focused && (!tabs.contains(focused) || focused.disabled)){
        tabs.querySelector('.data-view-tabs__tab--active')?.focus({ preventScroll: true });
      }
    }

    function mount(params){
      const wrapper = params?.wrapper || null;
      const tableContainer = params?.tableContainer || null;
      if(!wrapper || !tableContainer){
        return false;
      }
      if(mounted && mounted.wrapper === wrapper && mounted.tableContainer === tableContainer){
        renderTabs();
        return true;
      }
      manager.unmount();
      const existingOwner = wrapper.__dataViewsOwner || null;
      if(existingOwner && existingOwner !== manager && typeof existingOwner.unmount === 'function'){
        existingOwner.unmount();
      }
      const doc = wrapper.ownerDocument || global.document;
      const tabs = doc.createElement('div');
      tabs.className = 'data-view-tabs';
      tabs.setAttribute('role', 'group');
      tabs.setAttribute('aria-label', 'Input data views');
      tabs.dataset.componentKey = componentKey || '';

      const exportMenu = doc.createElement('div');
      exportMenu.className = 'data-view-tabs__export-menu';
      exportMenu.id = `dataViewExportMenu-${nextExportMenuId++}`;
      exportMenu.setAttribute('hidden', 'hidden');
      exportMenu.setAttribute('role', 'menu');
      exportMenu.innerHTML = ''
        + '<div class="data-view-tabs__export-label" aria-hidden="true">Save as:</div>'
        + '<button type="button" class="data-view-tabs__export-item" data-format="csv" role="menuitem">CSV</button>'
        + '<button type="button" class="data-view-tabs__export-item" data-format="tsv" role="menuitem">TSV</button>'
        + '<button type="button" class="data-view-tabs__export-item" data-format="ods" role="menuitem">ODS</button>'
        + '<button type="button" class="data-view-tabs__export-item" data-format="xlsx" role="menuitem">XLSX</button>';

      let exportMenuViewId = null;
      const exportMenuKeyboard = Shared.menuKeyboard?.attach(exportMenu, {
        onClose: () => {
          exportMenuViewId = null;
        }
      }) || null;

      const hideExportMenu = (options = {}) => {
        if(exportMenuKeyboard){
          exportMenuKeyboard.close({
            reason: options.reason || 'close',
            restoreFocus: options.restoreFocus === true
          });
          return true;
        }
        exportMenu.setAttribute('hidden', 'hidden');
        exportMenuViewId = null;
        return true;
      };

      const reconcileExportMenu = () => {
        if(!exportMenuViewId) return;
        const view = getView(exportMenuViewId);
        if(!view || view.sourceDataStale === true){
          const restoreFocus = exportMenu.contains(doc.activeElement);
          hideExportMenu({ reason: 'view-unavailable' });
          if(restoreFocus) tabs.querySelector('.data-view-tabs__tab--active')?.focus({ preventScroll: true });
        }
      };

      const showExportMenu = (button, viewId) => {
        if(!button || !viewId){
          return;
        }
        exportMenuViewId = String(viewId);
        exportMenu.removeAttribute('hidden');
        const buttonRect = button.getBoundingClientRect();
        const hostRect = wrapper.getBoundingClientRect();
        let left = buttonRect.left - hostRect.left;
        let top = buttonRect.bottom - hostRect.top + 4;
        const maxLeft = Math.max(0, wrapper.clientWidth - exportMenu.offsetWidth - 6);
        if(left > maxLeft){
          left = maxLeft;
        }
        const maxTop = Math.max(0, wrapper.clientHeight - exportMenu.offsetHeight - 6);
        if(top > maxTop){
          top = Math.max(0, buttonRect.top - hostRect.top - exportMenu.offsetHeight - 4);
        }
        exportMenu.style.left = `${Math.round(Math.max(0, left))}px`;
        exportMenu.style.top = `${Math.round(Math.max(0, top))}px`;
        exportMenuKeyboard?.open(button);
      };

      const saveBlobAs = async (blob, fileName, contextLabel, acceptMime, acceptExt) => {
        const fileIO = Shared.fileIO;
        const pickerMime = normalizePickerMimeType(acceptMime, blob?.type || 'application/octet-stream');
        if(fileIO && typeof fileIO.saveGraphFileAs === 'function'){
          await fileIO.saveGraphFileAs({
            context: contextLabel,
            payload: blob,
            fileName,
            downloadFileName: fileName,
            mimeType: blob?.type || acceptMime || pickerMime,
            fileTypes: [
              {
                description: `Data Files (${String(acceptExt || '').toUpperCase()})`,
                accept: {
                  [pickerMime]: [acceptExt || '']
                }
              }
            ]
          });
          return;
        }
        if(Shared.exporter && typeof Shared.exporter.downloadBlob === 'function'){
          Shared.exporter.downloadBlob(blob, fileName, contextLabel);
          return;
        }
        if(fileIO && typeof fileIO.downloadBlob === 'function'){
          fileIO.downloadBlob(blob, fileName, blob?.type || acceptMime || 'application/octet-stream');
        }
      };

      const exportViewData = async (viewId, format) => {
        const view = getView(viewId);
        if(!view || view.sourceDataStale === true){
          return;
        }
        const ext = String(format || '').toLowerCase();
        const workspaceTitle = String(resolveWorkspaceTitle?.() || '').trim();
        const workspaceStem = sanitizeSuggestedFileName(workspaceTitle, '');
        const viewStem = sanitizeSuggestedFileName(view.title, view.kind === 'raw' ? 'raw' : 'derived');
        const fileStem = workspaceStem ? `${workspaceStem}_${viewStem}` : viewStem;
        const targetName = `${fileStem}.${ext}`;
        const rows = Array.isArray(view.data) ? view.data : [];
        if(ext === 'csv' || ext === 'tsv'){
          const delimiter = ext === 'tsv' ? '\t' : ',';
          const mime = ext === 'tsv' ? 'text/tab-separated-values;charset=utf-8' : 'text/csv;charset=utf-8';
          const text = buildDelimitedText(rows, delimiter);
          const blob = new Blob([text], { type: mime });
          await saveBlobAs(blob, targetName, `data-view-${ext}`, mime, `.${ext}`);
          return;
        }
        if(ext !== 'xlsx' && ext !== 'ods'){
          return;
        }
        const xlsxLoader = Shared.lazyXlsx;
        if(typeof xlsxLoader !== 'function'){
          return;
        }
        const XLSX = await xlsxLoader();
        if(!XLSX?.utils || typeof XLSX.write !== 'function'){
          return;
        }
        const workbook = XLSX.utils.book_new();
        const sheetName = String(view.title || 'Data').slice(0, 31) || 'Data';
        const worksheet = XLSX.utils.aoa_to_sheet(rows);
        XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
        const output = XLSX.write(workbook, { bookType: ext, type: 'array' });
        const mime = ext === 'ods'
          ? 'application/vnd.oasis.opendocument.spreadsheet'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        const blob = new Blob([output], { type: mime });
        await saveBlobAs(blob, targetName, `data-view-${ext}`, mime, `.${ext}`);
      };

      const pointerDownHandler = event => {
        if(exportMenu.hasAttribute('hidden')){
          return;
        }
        if(exportMenu.contains(event.target)){
          return;
        }
        if(tabs.contains(event.target) && event.target.closest('.data-view-tabs__save')){
          return;
        }
        hideExportMenu({ reason: 'outside-click' });
      };

      const keydownHandler = event => {
        if(event.key === 'Escape'){
          hideExportMenu({ reason: 'action', restoreFocus: true });
        }
      };

      const clickHandler = event => {
        const exportItem = event.target?.closest?.('.data-view-tabs__export-item[data-format]');
        if(exportItem){
          const format = exportItem.dataset.format || '';
          const targetViewId = exportMenuViewId;
          hideExportMenu({ reason: 'action', restoreFocus: true });
          if(targetViewId){
            exportViewData(targetViewId, format).catch(err => {
              if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
                console.debug('Debug: dataViews export failed', {
                  viewId: targetViewId,
                  format,
                  message: err?.message || String(err)
                });
              }
            });
          }
          return;
        }
        const saveButton = event.target?.closest?.('.data-view-tabs__save[data-view-id]');
        if(saveButton){
          event.preventDefault();
          event.stopPropagation();
          const viewId = saveButton.dataset.viewId || '';
          if(viewId){
            if(exportMenuViewId === viewId && !exportMenu.hasAttribute('hidden')){
              hideExportMenu({ reason: 'trigger-toggle' });
            }else{
              showExportMenu(saveButton, viewId);
            }
          }
          return;
        }
        const closeButton = event.target?.closest?.('.data-view-tabs__close[data-view-id]');
        if(closeButton){
          event.preventDefault();
          event.stopPropagation();
          const viewId = closeButton.dataset.viewId || '';
          manager.removeView(viewId, { reason: 'tab-close' });
          if(onInteraction){
            onInteraction({ reason: 'tab-close', viewId });
          }
          return;
        }
        const tabButton = event.target?.closest?.('.data-view-tabs__tab[data-view-id]');
        if(!tabButton){
          return;
        }
        const viewId = tabButton.dataset.viewId || '';
        if(!viewId){
          return;
        }
        const previousViewId = activeViewId;
        if(!manager.activateView(viewId, { reason: 'tab-click' })) return;
        if(onInteraction){
          onInteraction({ reason: 'tab-click', viewId });
        }
        // A user selecting another data view changes the graph's displayed data.
        // It is part of the owner payload, not transient tab-navigation state.
        // The ordinary canonical capture will preserve that choice on .graph reopen.
        if(previousViewId !== activeViewId){
          const session = global.Main?.session;
          const owner = session?.getActiveTab?.();
          if(owner?.type === componentKey){
            session.markTabUserModified?.(owner, 'data-view-selection', {
              origin: 'user', affectsPayload: true
            });
          }
        }
      };

      tabs.addEventListener('click', clickHandler);
      exportMenu.addEventListener('click', clickHandler);
      doc.addEventListener('pointerdown', pointerDownHandler);
      doc.addEventListener('keydown', keydownHandler);
      if(tableContainer.parentNode !== wrapper){
        wrapper.appendChild(tableContainer);
      }
      const inputHeader = wrapper.querySelector(':scope > .workspace-input-header');
      if(inputHeader){
        inputHeader.prepend(tabs);
      }else{
        wrapper.insertBefore(tabs, tableContainer);
      }
      wrapper.appendChild(exportMenu);
      wrapper.classList.add('data-view-host');
      tableContainer.classList.add('data-view-host__table');
      wrapper.__dataViewsOwner = manager;
      mounted = {
        wrapper,
        tableContainer,
        tabs,
        exportMenu,
        exportMenuKeyboard,
        closeExportMenu: hideExportMenu,
        reconcileExportMenu,
        clickHandler,
        pointerDownHandler,
        keydownHandler
      };
      if(manager.hot){
        const active = getView(activeViewId);
        manager.hot.__dataViewsReadOnly = active?.kind === 'derived' || active?.readOnly === true;
      }
      renderTabs();
      return true;
    }

    function unmount(){
      if(!mounted){
        return;
      }
      const { wrapper, tableContainer, tabs, exportMenu, exportMenuKeyboard, clickHandler, pointerDownHandler, keydownHandler } = mounted;
      if(tabs && clickHandler){
        tabs.removeEventListener('click', clickHandler);
      }
      if(exportMenu && clickHandler){
        exportMenu.removeEventListener('click', clickHandler);
      }
      const doc = wrapper?.ownerDocument || global.document;
      if(doc && pointerDownHandler){
        doc.removeEventListener('pointerdown', pointerDownHandler);
      }
      if(doc && keydownHandler){
        doc.removeEventListener('keydown', keydownHandler);
      }
      exportMenuKeyboard?.destroy?.();
      if(tabs && tabs.parentNode){
        tabs.parentNode.removeChild(tabs);
      }
      if(exportMenu && exportMenu.parentNode){
        exportMenu.parentNode.removeChild(exportMenu);
      }
      wrapper?.classList?.remove('data-view-host');
      tableContainer?.classList?.remove('data-view-host__table');
      if(wrapper && wrapper.__dataViewsOwner === manager){
        delete wrapper.__dataViewsOwner;
      }
      mounted = null;
    }

    function initialize(rawData, options){
      computedSelection = null;
      sharedExclusions = null;
      const rawTitle = normalizeTitle(options?.rawTitle, 'Raw');
      views = [{
        id: 'raw',
        kind: 'raw',
        readOnly: options?.readOnly === true,
        title: rawTitle,
        data: ownMatrix(rawData),
        sourceViewId: null,
        transformSpec: null,
        summary: null,
        shareExclusions: true,
        exclusions: null,
        filters: null,
        createdAt: nowMs(),
        revision: 0
      }];
      activeViewId = 'raw';
      nextIdCounter = 1;
      renderTabs();
      return publicView(views[0]);
    }

    function activateView(viewId, options){
      const targetId = String(viewId || '').trim();
      const next = getView(targetId);
      if(!next || (next.kind === 'derived' && next.sourceDataStale === true)){
        return null;
      }
      computedSelection = null;
      const previous = activeViewId;
      activeViewId = next.id;
      renderTabs();
      if(options?.silent !== true && previous !== activeViewId){
        emitActiveChanged(options?.reason || 'activate', previous);
        notifyUserMutation('activate', options?.userMutation !== false);
      }
      return publicView(next);
    }

    // A computed table keeps its actual lineage until fresh values are
    // published. Temporarily select the requested source and remember only
    // the user's intent to return to the same output, never a new lineage
    // for the previous matrix.
    function selectComputedSource(viewId, sourceViewId){
      const output = getView(viewId);
      const source = getView(sourceViewId);
      if(!output || output.id !== activeViewId || output.kind !== 'derived'
        || !output.computationKey || !source
        || !Shared.dataViewPersistence.isViewLineageCurrent(views, source.id)) return false;
      for(let ancestor = source; ancestor; ancestor = ancestor.kind === 'raw' ? null : getView(ancestor.sourceViewId || 'raw')){
        if(ancestor === output) return false;
      }
      if(!activateView(source.id, { reason: 'computed-source-selection' }) || activeViewId !== source.id) return false;
      computedSelection = { output, source };
      return true;
    }

    function notifyComputedInvalidation(sourceViewId, unavailable){
      if(unavailable.length && onComputedInvalidated){
        // The owner, not DataViews, decides how to run its statistical engine.
        // Carry identities/revisions only; never pass live HOT/DOM state to a
        // background computation or a different tab's session.
        const affected = unavailable.map(id => {
          const view = getView(id);
          return { id, computationKey: String(view?.computationKey || ''),
            type: String(view?.transformSpec?.type || ''),
            sourceViewId: view?.sourceViewId || null };
        });
        try{
          onComputedInvalidated({ sourceViewId, affected, componentKey });
        }catch(err){
          debugLog('computed invalidation callback failed', {
            message: err?.message || String(err), componentKey
          });
        }
      }
    }

    function refreshDerivedAfterChange(sourceViewId, options){
      const recompute = Shared.dataViewPersistence?.recomputeDependents;
      if(typeof recompute !== 'function'){
        throw new Error('Shared.dataViewPersistence.recomputeDependents is required.');
      }
      const previousActive = getView(activeViewId);
      const result = recompute(views, sourceViewId);
      const originals = new Map(views.map(view => [view.id, view]));
      views = result.views.map(view => {
        const original = originals.get(view.id);
        if(!original){
          view.data = freezeOwnedMatrix(view.data);
          return view;
        }
        Object.assign(original, view);
        original.data = freezeOwnedMatrix(original.data);
        return original;
      });
      if(getView(activeViewId)?.sourceDataStale === true){
        const staleId = activeViewId;
        computedSelection = null;
        activeViewId = 'raw';
        renderTabs();
        emitActiveChanged('source-invalidated', staleId);
      }else if(previousActive?.kind === 'derived' && result.refreshed.includes(activeViewId)){
        // Its owner still has the previous projection: refresh it in place.
        emitActiveChanged('source-recomputed', activeViewId);
      }
      renderTabs();
      // Source synchronization is not a user command. In particular, mounting
      // a fresh grid before archive hydration must not checkpoint its defaults.
      notifyUserMutation('source-recomputed', options?.userMutation === true);
      notifyComputedInvalidation(sourceViewId, result.unavailable);
      return result;
    }

    function updateViewData(viewId, data, options){
      const view = getView(viewId);
      if(!view || (view.readOnly === true && options?.sourceRecomputed !== true)
        || (view.kind !== 'raw' && options?.sourceRecomputed !== true)){
        return false;
      }
      const nextData = Array.isArray(data) ? data : [];
      if(matricesEqual(view.data, nextData) && view.sourceDataStale !== true
        && options?.invalidateDescendants !== true){
        return true;
      }
      view.data = ownMatrix(nextData);
      view.revision = (Number.isSafeInteger(view.revision) ? view.revision : 0) + 1;
      if(view.kind === 'derived'){
        view.sourceDataStale = false;
        view.sourceDatasetRevision = Number.isSafeInteger(options?.sourceDatasetRevision)
          ? options.sourceDatasetRevision : null;
      }
      if(options && Object.prototype.hasOwnProperty.call(options, 'summary')){
        view.summary = options.summary || null;
      }
      refreshDerivedAfterChange(view.id, options);
      return true;
    }

    function updateActiveData(data, options){
      return updateViewData(activeViewId, data, options);
    }

    function updateSharedExclusions(exclusions, options){
      if(!views.length){
        return false;
      }
      const next = exclusions ? cloneSimple(exclusions) : null;
      if(JSON.stringify(sharedExclusions) === JSON.stringify(next)) return true;
      sharedExclusions = next;
      syncSharedExclusionsToViews();
      const raw = getView('raw');
      if(raw){
        raw.revision = (Number.isSafeInteger(raw.revision) ? raw.revision : 0) + 1;
        refreshDerivedAfterChange('raw', options);
      }
      return true;
    }

    function updateActiveExclusions(exclusions, options){
      const active = getView(activeViewId);
      if(!active){
        return false;
      }
      if(viewSharesExclusions(active)){
        return updateSharedExclusions(exclusions, options);
      }
      const next = exclusions ? cloneSimple(exclusions) : null;
      if(JSON.stringify(active.exclusions) === JSON.stringify(next)) return true;
      active.exclusions = next;
      active.revision = (Number.isSafeInteger(active.revision) ? active.revision : 0) + 1;
      refreshDerivedAfterChange(active.id, options);
      return true;
    }

    function setViewExclusionSharing(viewId, shouldShare, options){
      const view = getView(viewId);
      if(!view){
        return false;
      }
      // Raw is the authoritative owner of the shared-exclusion set. It cannot
      // be made private and subsequently reopened as shared again.
      if(view.kind === 'raw' && shouldShare === false) return false;
      const share = shouldShare !== false;
      const exclusions = share
        ? (sharedExclusions ? cloneSimple(sharedExclusions) : null)
        : (options && Object.prototype.hasOwnProperty.call(options, 'exclusions')
          ? (options.exclusions ? cloneSimple(options.exclusions) : null)
          : view.exclusions);
      if(view.shareExclusions === share
        && JSON.stringify(view.exclusions) === JSON.stringify(exclusions)){
        return true;
      }
      view.shareExclusions = share;
      view.exclusions = exclusions;
      // Exclusions are inputs to downstream analysis, not merely tab UI
      // metadata. Changing their ownership must advance the source revision.
      view.revision = (Number.isSafeInteger(view.revision) ? view.revision : 0) + 1;
      refreshDerivedAfterChange(view.id, { userMutation: options?.userMutation !== false });
      return true;
    }

    function updateActiveFilters(filters){
      const active = getView(activeViewId);
      if(!active){
        return false;
      }
      active.filters = filters ? cloneSimple(filters) : null;
      return true;
    }

    function createDerivedView(params, replayProof = null){
      const source = params && typeof params === 'object' ? params : {};
      const data = Array.isArray(source.data) ? source.data : [];
      const sourceViewId = source.sourceViewId == null ? activeViewId : String(source.sourceViewId);
      const sourceView = getView(sourceViewId);
      if(!sourceView || Shared.dataViewPersistence?.isViewLineageCurrent?.(views, sourceViewId) !== true
        || (source.expectedSourceRevision != null
          && source.expectedSourceRevision !== sourceView.revision)){
        return null;
      }
      const shareExclusions = typeof source.shareExclusions === 'boolean'
        ? source.shareExclusions
        : !!sourceView && viewSharesExclusions(sourceView) && matrixShapesMatch(data, sourceView.data);
      const transformSpec = source.transformSpec ? cloneSimple(source.transformSpec) : null;
      const transformOptions = source.transformOptions
        && typeof source.transformOptions === 'object'
        && !Array.isArray(source.transformOptions)
        ? cloneSimple(source.transformOptions)
        : null;
      const record = {
        id: buildViewId(),
        kind: 'derived',
        title: normalizeTitle(source.title, nextDerivedTitle(views)),
        data: ownMatrix(data),
        sourceViewId,
        transformSpec,
        transformOptions,
        replayProof,
        replayable: source.replayable === true
          && !!transformOptions
          && Shared.dataViewPersistence?.isTransformSpecReplayable?.(transformSpec) === true,
        summary: source.summary ? cloneSimple(source.summary) : null,
        sourceDataStale: false,
        computationKey: String(source.computationKey || ''),
        sourceDatasetRevision: sourceView?.revision ?? null,
        revision: 0,
        shareExclusions,
        exclusions: shareExclusions
          ? (sharedExclusions ? cloneSimple(sharedExclusions) : null)
          : (source.exclusions ? cloneSimple(source.exclusions) : null),
        filters: source.filters ? cloneSimple(source.filters) : null,
        createdAt: nowMs()
      };
      views.push(record);
      renderTabs();
      if(source.activate !== false){
        activateView(record.id, { reason: source.reason || 'create-derived', userMutation: false });
      }
      notifyUserMutation('create-derived', source.userMutation !== false);
      return publicView(record);
    }

    // One owner-local publication path for component-generated result tables.
    // The component is responsible for calculating the values using its existing
    // statistical engine. DataViews owns only their identity, lineage, revision,
    // immutability, and invalidation of downstream calculations.
    // A completed unavailable computation supersedes only its own output.
    // The same source revision/lineage admission as publication is mandatory.
    function retireComputedView({computationKey,sourceViewId,expectedSourceRevision,transformType,reason}){
      const source=getView(sourceViewId);
      if(!source||!Number.isSafeInteger(expectedSourceRevision)||source.revision!==expectedSourceRevision
        ||Shared.dataViewPersistence?.isViewLineageCurrent?.(views,sourceViewId)!==true) return false;
      const outputs=views.filter(view=>view.kind==='derived'&&view.sourceViewId===sourceViewId
        &&view.transformSpec?.type===transformType
        &&(view.computationKey===computationKey||!view.computationKey));
      return outputs.length===1&&removeView(outputs[0].id,{reason:reason||'computed-result-unavailable',userMutation:false});
    }

    // Parameter edits invalidate the computation, not its source revision or
    // output identity. Keep the existing record for owner-local republication.
    function invalidateComputedViews(computationKeys){
      const keys = new Set(computationKeys || []);
      const outputs = views.filter(view => view.kind === 'derived'
        && view.transformSpec?.runtimeOnly === true && view.replayable !== true
        && keys.has(view.computationKey) && view.sourceDataStale !== true);
      for(const output of outputs){
        output.sourceDataStale = true;
        output.replayProof = null;
        refreshDerivedAfterChange(output.id);
      }
      return outputs.length;
    }

    function publishComputedView(params){
      const source = params && typeof params === 'object' ? params : {};
      const sourceViewId = String(source.sourceViewId || 'raw');
      const parent = getView(sourceViewId);
      if(!parent || !Array.isArray(source.data)
        || Shared.dataViewPersistence?.isViewLineageCurrent?.(views, sourceViewId) !== true){
        return null;
      }
      // A result calculated for an older input revision must not be accepted as
      // current, even when the output has a valid computation identity.
      if(!Number.isSafeInteger(source.expectedSourceRevision)
        || source.expectedSourceRevision !== parent.revision){
        return null;
      }
      const spec = source.transformSpec;
      const key = String(source.computationKey || spec?.type || '').trim();
      const transformOptions = source.transformOptions && typeof source.transformOptions === 'object'
        && !Array.isArray(source.transformOptions) ? cloneSimple(source.transformOptions) : {};
      const replayable = source.replayable === true
        && Shared.dataViewPersistence?.isTransformSpecReplayable?.(spec) === true;
      if(!key || !spec || typeof spec !== 'object' || !String(spec.type || '').trim()
        || source.replayable === true && !replayable){
        return null;
      }
      // Walk to the actual Raw ancestor before publishing. A dangling derived
      // parent or cyclic chain has no trustworthy source revision.
      const ancestorIds = new Set();
      let ancestor = parent;
      while(ancestor){
        if(ancestorIds.has(ancestor.id)) return null;
        ancestorIds.add(ancestor.id);
        if(ancestor.kind === 'raw') break;
        ancestor = getView(ancestor.sourceViewId || 'raw');
      }
      if(!ancestor || ancestor.kind !== 'raw') return null;
      const explicitId = source.viewId == null ? '' : String(source.viewId);
      let target = explicitId ? getView(explicitId) : null;
      if(explicitId && (!target || target.kind !== 'derived'
        || (target.computationKey && target.computationKey !== key)
        || (target.transformSpec?.type && target.transformSpec.type !== spec.type))){
        return null;
      }
      if(!target){
        // Computation identity is unique within an owner, independent of the
        // data view that happens to be selected at recalculation time. Only
        // truly unkeyed legacy records need the source/type fallback.
        const keyed = views.filter(view => view?.kind === 'derived' && view.computationKey === key);
        if(keyed.length > 1) return null;
        if(keyed.length === 1){
          target = keyed[0];
        }else{
          const legacy = views.filter(view => view?.kind === 'derived'
            && !view.computationKey
            && String(view.sourceViewId || 'raw') === sourceViewId
            && view.transformSpec?.type === spec.type);
          if(legacy.length > 1) return null;
          target = legacy[0] || null;
        }
      }
      if(target && target.transformSpec?.type !== spec.type){
        return null;
      }
      if(target){
        // Do not rebind an existing output to one of its own descendants.
        if(ancestorIds.has(target.id)) return null;
        const nextData = ownMatrix(source.data);
        const nextSpec = cloneSimple(spec);
        const nextTransformOptions = cloneSimple(transformOptions);
        const nextSummary = source.summary == null ? null : cloneSimple(source.summary);
        const changed = target.sourceDataStale === true || !matricesEqual(target.data, nextData)
          || target.sourceViewId !== sourceViewId
          || JSON.stringify(target.transformSpec) !== JSON.stringify(nextSpec)
          || JSON.stringify(target.transformOptions) !== JSON.stringify(nextTransformOptions)
          || target.replayable !== replayable
          || JSON.stringify(target.summary) !== JSON.stringify(nextSummary);
        target.sourceViewId = sourceViewId;
        target.computationKey = key;
        target.transformSpec = nextSpec;
        target.transformOptions = nextTransformOptions;
        target.replayable = replayable;
        // The result is supplied by a component, not by the replay engine;
        // a previous transform proof must never survive a new publication.
        target.replayProof = null;
        target.title = normalizeTitle(source.title, target.title);
        target.summary = nextSummary;
        target.data = nextData;
        target.sourceDatasetRevision = parent.revision ?? null;
        target.sourceDataStale = false;
        if(changed){
          target.revision = (Number.isSafeInteger(target.revision) ? target.revision : 0) + 1;
          refreshDerivedAfterChange(target.id);
        }
        const restoreSelection = computedSelection?.output === target
          && computedSelection.source === parent && activeViewId === parent.id;
        if(restoreSelection){
          activateView(target.id, { reason: 'computed-source-published', userMutation: false });
        }else{
          renderTabs();
        }
        notifyUserMutation('publish-computed', source.userMutation === true);
        return publicView(target);
      }
      return createDerivedView({
        ...source,
        computationKey: key,
        sourceViewId,
        transformSpec: cloneSimple(spec),
        transformOptions,
        replayable,
        summary: source.summary == null ? null : cloneSimple(source.summary),
        activate: source.activate === true,
        userMutation: source.userMutation === true,
        reason: source.reason || 'publish-computed'
      });
    }

    function describeTransformHistory(view,creating,previousActive,nextActive){
      if(!view||view.kind!=='derived'||view.computationKey||view.replayable!==true
        ||!view.replayProof||!Shared.dataViewPersistence.isTransformSpecReplayable(view.transformSpec)) return null;
      const {data:_data,...record}=toSerializableRecord(view);
      return {creating,record,index:findViewIndex(view.id),previousActive,nextActive};
    }

    function recordTransformHistory(command){
      if(command&&settings.ownerTable){
        Shared.hot?.recordOwnedDataViewHistory?.(settings.ownerTable,manager,command);
      }
    }

    function applyTransformHistory(command,direction){
      const restoring=command.creating===(direction==='redo');
      const selected=direction==='undo'?command.previousActive:command.nextActive;
      const saved=command.record;
      if(restoring){
        if(getView(saved.id)||!getView(saved.sourceViewId)
          ||!Shared.dataViewPersistence.isViewLineageCurrent(views,saved.sourceViewId)) return false;
        const parent=getView(saved.sourceViewId);
        // Replay against the current source, not a matrix captured at creation.
        const candidate={...saved,data:[],sourceDataStale:true,replayProof:null,
          sourceDatasetRevision:null,revision:saved.revision};
        const next=views.slice();
        next.splice(Math.min(command.index,next.length),0,candidate);
        const recomputed=Shared.dataViewPersistence.recomputeDependents(next,parent.id,{reuseCurrent:true,preserveMaterialized:true});
        const restored=recomputed.views.find(view=>view.id===saved.id);
        if(!restored||restored.sourceDataStale===true) return false;
        restored.data=freezeOwnedMatrix(restored.data);
        views.splice(Math.min(command.index,views.length),0,restored);
        // The restored id may be greater than the allocator in a rehydrated
        // manager; reserve it before another view can be created.
        const number=Number(saved.id.match(/^view-(\d+)$/)?.[1]);
        if(Number.isSafeInteger(number)) nextIdCounter=Math.max(nextIdCounter,number);
        if(viewSharesExclusions(restored)) restored.exclusions=sharedExclusions?cloneSimple(sharedExclusions):null;
        refreshDerivedAfterChange(saved.id);
        renderTabs();
        if(getView(selected)?.sourceDataStale!==true&&getView(selected)){
          activateView(selected,{reason:'transform-history',userMutation:false});
        }
      }else{
        const current=getView(saved.id);
        if(!current||current.sourceViewId!==saved.sourceViewId
          ||JSON.stringify(current.transformSpec)!==JSON.stringify(saved.transformSpec)
          ||JSON.stringify(current.transformOptions)!==JSON.stringify(saved.transformOptions)) return false;
        if(!removeView(saved.id,{reason:'transform-history',userMutation:false,fallbackViewId:selected})) return false;
      }
      notifyUserMutation('transform-history',true);
      return true;
    }

    function removeView(viewId, options){
      const index = findViewIndex(viewId);
      if(index < 0){
        return false;
      }
      const target = views[index];
      if(!target || target.kind === 'raw'){
        return false;
      }
      const wasActive = target.id === activeViewId;
      const previousActive=activeViewId;
      const command=options?.reason==='tab-close'&&options?.userMutation!==false
        ? describeTransformHistory(target,false,previousActive,wasActive?'raw':previousActive):null;
      if(computedSelection?.output === target || computedSelection?.source === target) computedSelection = null;
      views.splice(index, 1);
      if(wasActive){
        const fallback=getView(options?.fallbackViewId);
        activeViewId=fallback&&fallback.sourceDataStale!==true?fallback.id:'raw';
      }
      // Dependents cannot remain current once their source is removed.
      refreshDerivedAfterChange(target.id);
      renderTabs();
      if(wasActive && options?.silent !== true){
        emitActiveChanged(options?.reason || 'remove', target.id);
      }
      notifyUserMutation(options?.reason || 'remove', options?.silent !== true && options?.userMutation !== false);
      if(command){command.nextActive=activeViewId;recordTransformHistory(command);}
      return true;
    }

    function applyTransform(transformSpec, options){
      const previousActive=activeViewId;
      const sourceView = getView(options?.sourceViewId || activeViewId);
      if(!sourceView){
        return { ok: false, error: 'No source view selected.' };
      }
      if(Shared.dataViewPersistence?.isViewLineageCurrent?.(views, sourceView.id) !== true){
        return { ok: false, error: 'The source view is stale or has an invalid dependency.' };
      }
      const transformsApi = Shared.dataTransforms;
      if(!transformsApi || typeof transformsApi.applyTransform !== 'function'){
        return { ok: false, error: 'Shared.dataTransforms.applyTransform is unavailable.' };
      }
      const transformResult = transformsApi.applyTransform(
        sourceView.data,
        transformSpec,
        options?.transformOptions || {}
      );
      if(!transformResult?.ok){
        return { ok: false, error: transformResult?.error || 'Transform failed.', result: transformResult || null };
      }
      const title = describeTransformTitle(transformResult.spec, options);
      const replayProof = Shared.dataViewPersistence.createReplayProof(
        sourceView.data, transformResult.data, transformResult.spec, options?.transformOptions || {});
      const view = createDerivedView({
        title,
        data: transformResult.data,
        sourceViewId: sourceView.id,
        transformSpec: transformResult.spec,
        transformOptions: cloneSimple(options?.transformOptions || {}),
        replayable: true,
        computationKey: options?.computationKey || '',
        summary: transformResult.summary || null,
        shareExclusions: options?.shareExclusions,
        exclusions: options?.exclusions || null,
        filters: options?.filters || null,
        activate: options?.activate !== false,
        userMutation: options?.userMutation !== false,
        reason: options?.reason || 'transform'
      }, replayProof);
      if(view&&options?.userMutation!==false){
        recordTransformHistory(describeTransformHistory(getView(view.id),true,previousActive,activeViewId));
      }
      return {
        ok: !!view,
        view,
        result: transformResult
      };
    }

    function applyPipeline(transformSpecs, options){
      const previousActive=activeViewId;
      const sourceView = getView(options?.sourceViewId || activeViewId);
      if(!sourceView){
        return { ok: false, error: 'No source view selected.' };
      }
      if(Shared.dataViewPersistence?.isViewLineageCurrent?.(views, sourceView.id) !== true){
        return { ok: false, error: 'The source view is stale or has an invalid dependency.' };
      }
      const transformsApi = Shared.dataTransforms;
      if(!transformsApi || typeof transformsApi.applyPipeline !== 'function'){
        return { ok: false, error: 'Shared.dataTransforms.applyPipeline is unavailable.' };
      }
      const pipelineResult = transformsApi.applyPipeline(
        sourceView.data,
        Array.isArray(transformSpecs) ? transformSpecs : [],
        options?.transformOptions || {}
      );
      if(!pipelineResult?.ok){
        const failedStep = Array.isArray(pipelineResult?.steps) ? pipelineResult.steps.find(step => step && step.ok === false) : null;
        return {
          ok: false,
          error: failedStep?.error || 'Pipeline transform failed.',
          result: pipelineResult || null
        };
      }
      const steps = Array.isArray(pipelineResult.steps) ? pipelineResult.steps : [];
      const normalizedSpecs = steps.map(step => step?.spec).filter(Boolean);
      const finalStep = steps.length ? steps[steps.length - 1] : null;
      const title = describeTransformTitle({ type: 'pipeline', specs: normalizedSpecs }, options);
      const summary = {
        transform: 'pipeline',
        steps: normalizedSpecs.map(spec => defaultLabelForTransform(spec)),
        stepCount: normalizedSpecs.length,
        rows: shapeOfMatrix(pipelineResult.data).rows,
        cols: shapeOfMatrix(pipelineResult.data).cols,
        changedCells: Number(finalStep?.summary?.changedCells) || 0,
        numericCells: Number(finalStep?.summary?.numericCells) || 0,
        skippedCells: Number(finalStep?.summary?.skippedCells) || 0,
        warnings: steps.reduce((acc, step) => {
          if(Array.isArray(step?.warnings)){
            return acc.concat(step.warnings);
          }
          if(Array.isArray(step?.summary?.warnings)){
            return acc.concat(step.summary.warnings);
          }
          return acc;
        }, []).slice(0, 8)
      };
      const replaySpec = { type: 'pipeline', specs: normalizedSpecs };
      const replayProof = Shared.dataViewPersistence.createReplayProof(
        sourceView.data, pipelineResult.data, replaySpec, options?.transformOptions || {});
      const view = createDerivedView({
        title,
        data: pipelineResult.data,
        sourceViewId: sourceView.id,
        transformSpec: replaySpec,
        transformOptions: cloneSimple(options?.transformOptions || {}),
        replayable: true,
        summary,
        shareExclusions: options?.shareExclusions,
        exclusions: options?.exclusions || null,
        filters: options?.filters || null,
        activate: options?.activate !== false,
        userMutation: options?.userMutation !== false,
        reason: options?.reason || 'pipeline'
      }, replayProof);
      if(view&&options?.userMutation!==false){
        recordTransformHistory(describeTransformHistory(getView(view.id),true,previousActive,activeViewId));
      }
      return {
        ok: !!view,
        view,
        result: pipelineResult
      };
    }

    function serialize(options){
      const includeData = options?.includeData !== false;
      return {
        version: VERSION,
        activeViewId,
        sharedExclusions: sharedExclusions ? cloneSimple(sharedExclusions) : null,
        views: views.map(view => {
          const record = {
            id: view.id,
            kind: view.kind,
            readOnly: view.readOnly === true,
            title: view.title,
            sourceViewId: view.sourceViewId || null,
            transformSpec: view.transformSpec ? cloneSimple(view.transformSpec) : null,
            transformOptions: view.transformOptions ? cloneSimple(view.transformOptions) : null,
            replayable: view.kind === 'derived' ? view.replayable === true : false,
            replayProof: view.kind === 'derived' && view.replayProof ? cloneSimple(view.replayProof) : null,
            sourceDataStale: view.kind === 'derived' && view.sourceDataStale === true,
            computationKey: view.kind === 'derived' ? String(view.computationKey || '') : '',
            sourceDatasetRevision: view.kind === 'derived' ? view.sourceDatasetRevision ?? null : null,
            summary: view.summary ? cloneSimple(view.summary) : null,
            shareExclusions: viewSharesExclusions(view),
            exclusions: view.exclusions ? cloneSimple(view.exclusions) : null,
            filters: view.filters ? cloneSimple(view.filters) : null,
            createdAt: view.createdAt,
            revision: view.revision ?? 0
          };
          if(includeData){
            record.data = snapshotMatrix(view.data);
          }
          return record;
        })
      };
    }

    function deserialize(payload, options){
      const source = payload && typeof payload === 'object' ? payload : null;
      const incomingViews = Array.isArray(source?.views) ? source.views : [];
      const fallbackData = Array.isArray(options?.fallbackData) ? options.fallbackData : [];

      if(!incomingViews.length){
        initialize(fallbackData, { rawTitle: options?.rawTitle || 'Raw' });
        return false;
      }

      // Build and validate the entire replacement graph before committing it.
      // A malformed archive must never strand the current owner halfway
      // through hydration with new data and old selection/exclusion state.
      const normalized = normalizeRestoredViews(incomingViews, fallbackData);
      const restored = normalized.views;
      const restoredById = new Map(restored.map(view => [view.id, view]));
      const resolveRestored = id => restoredById.get(String(id || '').trim()) || null;
      restored.forEach(view => inferViewExclusionSharing(view, null, resolveRestored));
      const requestedActive = String(options?.activeViewId || source?.activeViewId || 'raw').trim();
      const selectedView = resolveRestored(requestedActive);
      let nextActiveViewId = selectedView && selectedView.sourceDataStale !== true ? requestedActive : 'raw';
      const hasSerializedSharedExclusions = !!source
        && Object.prototype.hasOwnProperty.call(source, 'sharedExclusions');
      const activeSharedView = resolveRestored(nextActiveViewId);
      const legacySharedView = (
        activeSharedView
        && viewSharesExclusions(activeSharedView)
        && activeSharedView.exclusions != null
          ? activeSharedView
          : restored.find(view => viewSharesExclusions(view) && view.exclusions != null)
            || restored.find(view => viewSharesExclusions(view))
            || null
      );
      const nextSharedExclusions = hasSerializedSharedExclusions
        ? (source.sharedExclusions ? cloneSimple(source.sharedExclusions) : null)
        : (legacySharedView?.exclusions ? cloneSimple(legacySharedView.exclusions) : null);
      syncSharedExclusionsToViews(restored, nextSharedExclusions);
      // Validate lineage on *every* reopen, including v4+ files whose stale
      // flags are absent or incorrect. A matching cached revision is only
      // sufficient when its source is current; the shared dependency engine
      // reuses certified matrices without re-running their transforms.
      const recomputed = Shared.dataViewPersistence?.recomputeDependents?.(restored, 'raw', {
        preserveMaterialized: true,
        reuseCurrent: (Number(source?.version) || 0) >= VERSION
      });
      const nextViews = recomputed ? recomputed.views : restored;
      if(nextViews.find(view => view.id === nextActiveViewId)?.sourceDataStale === true){
        nextActiveViewId = 'raw';
      }
      nextViews.forEach(view => { view.data = freezeOwnedMatrix(view.data); });
      views = nextViews;
      computedSelection = null;
      sharedExclusions = nextSharedExclusions;
      activeViewId = nextActiveViewId;
      nextIdCounter = normalized.nextIdCounter;
      renderTabs();
      if(options?.silent !== true && options?.activate !== false){
        emitActiveChanged('deserialize', null);
      }
      // A committed source projection (including linked history replay)
      // replaces the view graph rather than editing its current Raw record.
      // Dispatch the same invalidation event after the new graph is installed.
      // Ordinary archive hydration does not request new computations here.
      if(options?.sourceProjection === true && recomputed){
        notifyComputedInvalidation('raw', recomputed.unavailable);
      }
      return true;
    }

    function getViews(){
      return views.map(view => toSerializableRecord(view));
    }

    manager.mount = mount;
    manager.unmount = unmount;
    manager.closeTransientUi = options => {
      if(!mounted?.exportMenu || mounted.exportMenu.hasAttribute('hidden')){
        return false;
      }
      mounted.closeExportMenu?.(options || { reason: 'owner-deactivated' });
      return true;
    };
    manager.initialize = initialize;
    manager.ensureRawView = ensureRawView;
    manager.activateView = activateView;
    manager.selectComputedSource = selectComputedSource;
    manager.hasPendingComputedSelection = () => computedSelection !== null;
    manager.getActiveView = () => publicView(getView(activeViewId));
    manager.getActiveViewId = () => activeViewId;
    manager.getView = id => publicView(getView(id));
    manager.getViews = getViews;
    manager.getViewCount = () => views.length;
    manager.updateViewData = updateViewData;
    manager.updateActiveData = updateActiveData;
    manager.updateActiveExclusions = updateActiveExclusions;
    manager.updateSharedExclusions = updateSharedExclusions;
    manager.setViewExclusionSharing = setViewExclusionSharing;
    manager.getSharedExclusions = () => sharedExclusions ? cloneSimple(sharedExclusions) : null;
    manager.updateActiveFilters = updateActiveFilters;
    manager.createDerivedView = params => createDerivedView(params);
    manager.publishComputedView = publishComputedView;
    manager.retireComputedView = retireComputedView;
    manager.invalidateComputedViews = invalidateComputedViews;
    manager.removeView = removeView;
    manager.applyTransformHistory = applyTransformHistory;
    manager.applyTransform = applyTransform;
    manager.applyPipeline = applyPipeline;
    manager.serialize = serialize;
    manager.deserialize = deserialize;
    manager.defaultLabelForTransform = defaultLabelForTransform;
    manager.refresh = renderTabs;
    manager.destroy = function destroy(){
      manager.unmount();
      computedSelection = null;
      views = [];
      activeViewId = 'raw';
      sharedExclusions = null;
    };

    if(Array.isArray(settings.initialViews) && settings.initialViews.length){
      manager.deserialize({
        version: VERSION,
        activeViewId: settings.initialActiveViewId || 'raw',
        views: cloneSimple(settings.initialViews)
      }, {
        fallbackData: settings.fallbackData || [],
        silent: true,
        activate: false
      });
    }else{
      manager.initialize(Array.isArray(settings.initialData) ? settings.initialData : [], {
        rawTitle: settings.rawTitle || 'Raw'
      });
    }

    debugLog('manager created', { componentKey, views: views.length, maxViews });
    return manager;
  }

  // Resolve view lineage without allocating an analysis matrix. Only callers
  // that consume observations should read the source, not metadata-only work.
  dataViews.resolveAnalysisSourceContext = function resolveAnalysisSourceContext(hot, manager, isComputedView){
    const activeView = manager?.getActiveView?.() || null;
    let sourceView = activeView;
    let sourceViewId = String(activeView?.id || manager?.getActiveViewId?.() || 'raw');
    const visited = new Set();
    while(sourceView && isComputedView(sourceView) && !visited.has(sourceView.id)){
      visited.add(sourceView.id);
      const nextId = String(sourceView.sourceViewId || 'raw');
      const nextView = manager?.getView?.(nextId) || null;
      if(!nextView || nextView === sourceView){
        const rawFallback = manager?.getView?.('raw') || null;
        sourceView = rawFallback || nextView || sourceView;
        sourceViewId = String(sourceView?.id || nextId || 'raw');
        break;
      }
      sourceView = nextView;
      sourceViewId = String(nextView.id || nextId || 'raw');
    }
    if(!sourceView && manager){
      sourceView = manager.getView?.('raw') || activeView || null;
      sourceViewId = String(sourceView?.id || 'raw');
    }
    return {
      hot,
      manager,
      activeView,
      activeViewId: String(activeView?.id || manager?.getActiveViewId?.() || 'raw'),
      sourceView,
      sourceViewId,
      sourceRevision: sourceView?.revision ?? null
    };
  };

  dataViews.readAnalysisSourceMatrix = function readAnalysisSourceMatrix({ hot, activeView, sourceView }){
    if(hot && activeView && sourceView && activeView === sourceView){
      if(typeof hot.getIncludedDataMatrix === 'function'){
        return hot.getIncludedDataMatrix();
      }
      if(Shared.hot?.getIncludedDataMatrix){
        return Shared.hot.getIncludedDataMatrix(hot);
      }
    }
    const rawMatrix = Array.isArray(sourceView?.data)
      ? sourceView.data
      : (Array.isArray(hot?.getData?.()) ? hot.getData() : []);
    if(Shared.hot?.applyExclusionsToMatrix){
      return Shared.hot.applyExclusionsToMatrix(rawMatrix, sourceView?.exclusions || null);
    }
    return rawMatrix;
  };

  dataViews.createManager = createManager;
  dataViews.closeTransientUiForRoot = function closeTransientUiForRoot(root, options = {}){
    if(!root || typeof root.querySelectorAll !== 'function'){
      return 0;
    }
    const hosts = Array.from(root.querySelectorAll('.data-view-host'));
    if(root.matches?.('.data-view-host')){
      hosts.unshift(root);
    }
    let closed = 0;
    for(let i = 0; i < hosts.length; i += 1){
      const manager = hosts[i]?.__dataViewsOwner || null;
      if(manager?.closeTransientUi?.(options)){
        closed += 1;
      }
    }
    return closed;
  };
  dataViews.applyViewToTable = applyViewToTable;
  dataViews.isTableProjectionActive = isTableProjectionActive;
  dataViews.withTableProjection = withTableProjection;
  dataViews.resolveRawDataForPersistence = function resolveRawDataForPersistence(serializedDataViews, fallbackData){
    const resolver = Shared.dataViewPersistence?.resolveRawDataForPersistence;
    return typeof resolver === 'function' ? resolver(serializedDataViews, fallbackData) : fallbackData;
  };
  dataViews.describeTransformTitle = describeTransformTitle;
  dataViews.VERSION = VERSION;
})(window);
