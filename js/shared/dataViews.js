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
    const onPresentationViewChanged = typeof settings.onPresentationViewChanged === 'function'
      ? settings.onPresentationViewChanged : null;
    const presentationTable=settings.presentationTable===true;
    const terminalSource=settings.terminalSource===true;
    const acceptsPresentation=!!onPresentationViewChanged||presentationTable;
    if(presentationTable&&typeof Shared.agGrid?.createResultProjection!=='function'){
      throw new Error('DataViews presentation table requires the shared result grid.');
    }
    const isPresentationView = Shared.dataViewPersistence.isPresentationView;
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
    const predictionPresentation=settings.predictionPresentation||null;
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

    // Selection describes the visible view; its source describes the actual
    // scientific grid. A terminal result can never itself supply observations.
    function getAnalysisView(){
      return getView(Shared.dataViewPersistence.resolveAnalysisViewId(views,activeViewId) || '');
    }

    function captureSelection(){
      const selected=getView(activeViewId);
      const presentation=isPresentationView(selected);
      // This is the previous selection witness, not a fresh lineage admission.
      // The parent revision may already have advanced when invalidation runs.
      return {id:activeViewId,analysisId:presentation?selected.sourceViewId:selected?.id||null,presentation};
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
      if(isPresentationView(view)){
        view.shareExclusions=false;
        return false;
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

    function emitActiveChanged(reason, previous){
      if(inActiveCallback) return;
      const active=getView(activeViewId),analysis=getAnalysisView();
      if(!active || !analysis) return;
      const presentation=isPresentationView(active);
      const meta={reason:reason||'activate',previousViewId:previous?.id||null,
        analysisViewId:analysis.id,previousAnalysisViewId:previous?.analysisId||null,
        componentKey};
      inActiveCallback=true;
      try{
        // A scientific projection changes only when its input changes (or
        // is actually refreshed). A presentation selection never loads its
        // result matrix into the input editor.
        if(!previous || previous.analysisId!==analysis.id
          || (!presentation && !previous.presentation)
          || reason==='analysis-source-recomputed'){
          onActiveViewChanged?.(publicView(analysis),meta);
        }
        if(presentation || previous?.presentation || !previous){
          onPresentationViewChanged?.(presentation?publicView(active):null,meta);
        }
      }catch(err){
        debugLog('active view callback failed', { message: err?.message || String(err) });
      }finally{
        inActiveCallback=false;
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

    function renderPresentation(){
      if(!mounted?.resultProjection) return;
      const view=getView(activeViewId);
      const present=isPresentationView(view)&&!!getAnalysisView();
      mounted.wrapper.classList.toggle('data-view-host--presentation',present);
      mounted.resultHost.hidden=!present;
      const prediction=present&&view.transformSpec?.type==='xy-predictions';
      mounted.resultOptions.hidden=!prediction||!predictionPresentation;
      const showPredictionIdentities=predictionPresentation?.read()===true;
      mounted.identityToggle.checked=showPredictionIdentities;
      const columns=prediction
        ? Shared.regressionTools.predictionColumnPresentation(view.data[0]||[],{includeTechnical:showPredictionIdentities}) : null;
      mounted.resultProjection.project(present?publicView(view):null,columns);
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
      renderPresentation();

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
      let resultHost=null,resultProjection=null,resultOptions=null,identityToggle=null;
      if(presentationTable){
        resultHost=doc.createElement('div');
        resultHost.className='data-view-host__table data-view-host__result';
        resultHost.hidden=true;
        resultProjection=Shared.agGrid.createResultProjection(resultHost);
        wrapper.insertBefore(resultHost,tableContainer.nextSibling);
        resultOptions=doc.createElement('label');
        resultOptions.className='data-view-host__result-options';
        resultOptions.hidden=true;
        identityToggle=doc.createElement('input');
        identityToggle.type='checkbox';
        identityToggle.dataset.undoIgnore='1';
        identityToggle.dataset.sessionIgnoreDirty='1';
        identityToggle.addEventListener('change',()=>{
          if(mounted?.identityToggle!==identityToggle) return;
          predictionPresentation?.write(identityToggle.checked);
          renderPresentation();
        });
        resultOptions.append(identityToggle,doc.createTextNode(' Show dataset and target identities'));
        wrapper.insertBefore(resultOptions,resultHost);
      }
      wrapper.appendChild(exportMenu);
      wrapper.classList.add('data-view-host');
      tableContainer.classList.add('data-view-host__table');
      wrapper.__dataViewsOwner = manager;
      mounted = {
        wrapper,
        tableContainer,
        resultHost,
        resultProjection,
        resultOptions,
        identityToggle,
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
        const active = getAnalysisView();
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
      mounted.resultProjection?.destroy();
      mounted.resultHost?.remove();
      mounted.resultOptions?.remove();
      wrapper?.classList?.remove('data-view-host','data-view-host--presentation');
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
      if(!next || (next.kind === 'derived' && next.sourceDataStale === true)
        || (isPresentationView(next) && (!acceptsPresentation
          || !Shared.dataViewPersistence.resolveAnalysisViewId(views,next.id)))){
        return null;
      }
      computedSelection = null;
      const previous = captureSelection();
      activeViewId = next.id;
      renderTabs();
      if(options?.silent !== true && previous.id !== activeViewId){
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
        || !output.computationKey || !source || isPresentationView(source)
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

    function prepareDerivedRefresh(sourceViews, sourceViewId){
      const recompute = Shared.dataViewPersistence?.recomputeDependents;
      if(typeof recompute !== 'function'){
        throw new Error('Shared.dataViewPersistence.recomputeDependents is required.');
      }
      const result = recompute(sourceViews, sourceViewId);
      const originals = new Map(views.map(view => [view.id, view]));
      // All input view matrices are already owned and immutable, including
      // a newly prepared source candidate. Only freeze recomputed matrices.
      const ownedMatrices = new Set(sourceViews.map(view => view.data));
      for(const view of result.views){
        if(!ownedMatrices.has(view.data)){
          view.data = freezeOwnedMatrix(view.data);
        }
      }
      const previous = captureSelection();
      const previousActive = getView(activeViewId);
      const selection = { activeViewId, computedSelection, reason: null, invalidated: false };
      if(result.views.find(view => view.id === activeViewId)?.sourceDataStale === true){
        const source = previous.presentation ? result.views.find(view => view.id === previous.analysisId) : null;
        const canReturn = source && Shared.dataViewPersistence.isViewLineageCurrent(result.views, source.id);
        selection.computedSelection = canReturn ? { output: previousActive, source: originals.get(source.id) } : null;
        selection.activeViewId = canReturn ? source.id : 'raw';
        selection.reason = result.refreshed.includes(selection.activeViewId) ? 'analysis-source-recomputed' : 'source-invalidated';
        selection.invalidated = true;
      }else if(previousActive?.kind === 'derived' && result.refreshed.includes(activeViewId)){
        selection.reason = 'source-recomputed';
      }
      return { result, originals, sourceViewId, selection, previous };
    }

    function installDerivedRefresh(prepared){
      const { result, originals, selection } = prepared;
      views = result.views.map(view => {
        const original = originals.get(view.id);
        if(!original) return view;
        Object.assign(original, view);
        return original;
      });
      activeViewId = selection.activeViewId;
      computedSelection = selection.computedSelection;
    }

    function reconcileRemovedComputedSelection(prepared, removed){
      const {selection,previous,result}=prepared;
      if(!result.views.some(view=>view.id===selection.activeViewId)){
        const parent=previous.presentation&&result.views.find(view=>view.id===previous.analysisId);
        selection.activeViewId=parent&&Shared.dataViewPersistence.isViewLineageCurrent(result.views,parent.id)?parent.id:'raw';
        selection.computedSelection=null;
        selection.reason='computed-result-unavailable';
      }
      if(selection.computedSelection&&removed.some(view=>view===selection.computedSelection.output
        ||view===selection.computedSelection.source)) selection.computedSelection=null;
    }

    function notifyDerivedRefresh(prepared, options){
      const { result, sourceViewId, selection, previous } = prepared;
      if(selection.invalidated) renderTabs();
      if(selection.reason) emitActiveChanged(selection.reason, previous);
      renderTabs();
      // Source synchronization is not a user command. In particular, mounting
      // a fresh grid before archive hydration must not checkpoint its defaults.
      notifyUserMutation('source-recomputed', options?.userMutation === true);
      notifyComputedInvalidation(sourceViewId, result.unavailable);
      return result;
    }

    function publishDerivedRefresh(prepared, options){
      installDerivedRefresh(prepared);
      return notifyDerivedRefresh(prepared, options);
    }

    function refreshDerivedAfterChange(sourceViewId, options){
      return publishDerivedRefresh(prepareDerivedRefresh(views, sourceViewId), options);
    }

    function prepareViewRefresh(view, fields){
      const candidate = { ...view, ...fields,
        revision: (Number.isSafeInteger(view.revision) ? view.revision : 0) + 1 };
      return prepareDerivedRefresh(views.map(record => record === view ? candidate : record), view.id);
    }

    // The enclosing owner commit must admit this manager-local candidate
    // before publication. No callbacks or live descriptor writes occur here.
    function captureGraphReceipt(){
      const expectedViews = views.map(record => ({ record, fields: { ...record } }));
      const expectedActive = activeViewId;
      const expectedSelection = computedSelection;
      const expectedExclusions = sharedExclusions;
      return () => activeViewId === expectedActive
        && computedSelection === expectedSelection && sharedExclusions === expectedExclusions
        && views.length === expectedViews.length && expectedViews.every(({record,fields: snapshot},index) =>
          views[index] === record && Object.keys(record).length === Object.keys(snapshot).length
          && Object.keys(snapshot).every(key => Object.is(snapshot[key], record[key])));
    }

    function prepareRawSourceUpdate(raw, fields, options){
      const current = captureGraphReceipt();
      let consumed = false;
      let pendingNotification = false;
      const isCurrent = () => !consumed && current();
      const next = { ...raw };
      if (Object.hasOwn(fields,'title')) next.title = fields.title;
      const titleChanged = next.title !== raw.title;
      const nextData = Array.isArray(fields.data) ? fields.data : [];
      const dataChanged = Object.hasOwn(fields, 'data') && (!matricesEqual(raw.data, nextData)
        || raw.sourceDataStale === true || options?.invalidateDescendants === true);
      if(dataChanged){
        next.data = ownMatrix(nextData);
        if(Object.hasOwn(options || {}, 'summary')) next.summary = options.summary || null;
      }
      const nextExclusions = Object.hasOwn(fields, 'exclusions')
        ? (fields.exclusions ? cloneSimple(fields.exclusions) : null) : sharedExclusions;
      const exclusionsChanged = JSON.stringify(nextExclusions) !== JSON.stringify(sharedExclusions);
      const nextFilters = Object.hasOwn(fields, 'filters')
        ? (fields.filters ? cloneSimple(fields.filters) : null) : raw.filters;
      const filtersChanged = JSON.stringify(nextFilters) !== JSON.stringify(raw.filters);
      if(filtersChanged) next.filters = nextFilters;
      const sourceChanged = dataChanged || exclusionsChanged || titleChanged;
      if(sourceChanged) next.revision = (Number.isSafeInteger(raw.revision) ? raw.revision : 0) + 1;
      const sourceViews = views.map(view => view === raw ? next : { ...view });
      if(exclusionsChanged) syncSharedExclusionsToViews(sourceViews, nextExclusions);
      const prepared = sourceChanged ? prepareDerivedRefresh(sourceViews, raw.id) : null;
      const candidateViews = prepared?.result.views || sourceViews;
      const candidateActive = prepared?.selection.activeViewId ?? activeViewId;
      return Object.freeze({
        changed: sourceChanged || filtersChanged,
        isCurrent,
        serialize: options => serializeGraph(candidateViews, candidateActive, nextExclusions, options),
        publish({deferNotifications=false}={}){
          if(!isCurrent()) return false;
          consumed = true;
          if(prepared){
            sharedExclusions = nextExclusions;
            installDerivedRefresh(prepared);
            if(deferNotifications) pendingNotification = true;
            else notifyDerivedRefresh(prepared, options);
          }else if(filtersChanged){
            raw.filters = nextFilters;
          }
          return true;
        },
        notify(){
          if(!pendingNotification) return false;
          pendingNotification = false;
          notifyDerivedRefresh(prepared, options);
          return true;
        }
      });
    }

    function prepareActiveSourceUpdate(fields){
      const raw = getAnalysisView();
      const metadataOnly = fields && Object.keys(fields).every(key => key === 'exclusions' || key === 'filters');
      return raw?.kind === 'raw' && (raw.readOnly !== true || metadataOnly) && fields && typeof fields === 'object'
        ? prepareRawSourceUpdate(raw, fields) : null;
    }

    function prepareRawDataUpdate(data){
      const raw = getView('raw');
      return raw && raw.readOnly !== true && Array.isArray(data)
        ? prepareRawSourceUpdate(raw, { data }) : null;
    }

    // Linked projection is admission of the computed primary as well as
    // editable Raw. It does not grant editing authority to a computed view.
    function prepareLinkedPrimaryUpdate(fields, options){
      const raw = getView('raw');
      return raw?.kind === 'raw' && Array.isArray(fields?.data)
        ? prepareRawSourceUpdate(raw, fields, options) : null;
    }

    function updateViewData(viewId, data, options){
      const view = getView(viewId);
      if(!view || isPresentationView(view) || (view.readOnly === true && options?.sourceRecomputed !== true)
        || (view.kind !== 'raw' && options?.sourceRecomputed !== true)){
        return false;
      }
      if(view.kind === 'raw') return prepareRawSourceUpdate(view, { data }, options).publish();
      const nextData = Array.isArray(data) ? data : [];
      if(matricesEqual(view.data, nextData) && view.sourceDataStale !== true
        && options?.invalidateDescendants !== true){
        return true;
      }
      const fields = { data: ownMatrix(nextData) };
      if(view.kind === 'derived'){
        fields.sourceDataStale = false;
        fields.sourceDatasetRevision = Number.isSafeInteger(options?.sourceDatasetRevision)
          ? options.sourceDatasetRevision : null;
      }
      if(options && Object.prototype.hasOwnProperty.call(options, 'summary')){
        fields.summary = options.summary || null;
      }
      publishDerivedRefresh(prepareViewRefresh(view, fields), options);
      return true;
    }

    function updateActiveData(data, options){
      const source=getAnalysisView();
      return source?updateViewData(source.id,data,options):false;
    }

    function updateSharedExclusions(exclusions, options){
      const raw = getView('raw');
      return raw ? prepareRawSourceUpdate(raw, { exclusions }, options).publish() : false;
    }

    function updateActiveExclusions(exclusions, options){
      const active = getAnalysisView();
      if(!active){
        return false;
      }
      if(viewSharesExclusions(active)){
        return updateSharedExclusions(exclusions, options);
      }
      const next = exclusions ? cloneSimple(exclusions) : null;
      if(JSON.stringify(active.exclusions) === JSON.stringify(next)) return true;
      publishDerivedRefresh(prepareViewRefresh(active, { exclusions: next }), options);
      return true;
    }

    function setViewExclusionSharing(viewId, shouldShare, options){
      const view = getView(viewId);
      if(!view || isPresentationView(view)){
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
      // Exclusion ownership and the source revision change together.
      publishDerivedRefresh(prepareViewRefresh(view, { shareExclusions: share, exclusions }),
        { userMutation: options?.userMutation !== false });
      return true;
    }

    function updateActiveFilters(filters){
      const active = getAnalysisView();
      if(!active){
        return false;
      }
      if(active.kind === 'raw') return prepareRawSourceUpdate(active, { filters }).publish();
      active.filters = filters ? cloneSimple(filters) : null;
      return true;
    }

    function createDerivedView(params, replayProof = null){
      const source = params && typeof params === 'object' ? params : {};
      const sourceViewId = source.sourceViewId == null ? activeViewId : String(source.sourceViewId);
      const sourceView = getView(sourceViewId);
      const presentation=source.transformSpec?.presentationOnly===true;
      if(!sourceView || isPresentationView(sourceView)
        || (terminalSource && (!presentation||sourceViewId!=='raw'))
        || Shared.dataViewPersistence?.isViewLineageCurrent?.(views, sourceViewId) !== true
        || (source.expectedSourceRevision != null
          && source.expectedSourceRevision !== sourceView.revision)
        || (presentation && (!acceptsPresentation || source.transformSpec.runtimeOnly!==true
          || source.replayable===true || !String(source.computationKey||'').trim()
          || source.expectedSourceRevision!==sourceView.revision))){
        return null;
      }
      const record = buildDerivedRecord(source,sourceView,buildViewId(),replayProof);
      views.push(record);
      renderTabs();
      if(source.activate !== false){
        activateView(record.id, { reason: source.reason || 'create-derived', userMutation: false });
      }
      notifyUserMutation('create-derived', source.userMutation !== false);
      return publicView(record);
    }

    function buildDerivedRecord(source, sourceView, id, replayProof = null){
      const data = Array.isArray(source.data) ? source.data : [];
      const presentation = source.transformSpec?.presentationOnly === true;
      const shareExclusions = presentation?false:typeof source.shareExclusions === 'boolean'
        ? source.shareExclusions
        : !!sourceView && viewSharesExclusions(sourceView) && matrixShapesMatch(data, sourceView.data);
      const transformSpec = source.transformSpec ? cloneSimple(source.transformSpec) : null;
      const transformOptions = source.transformOptions
        && typeof source.transformOptions === 'object'
        && !Array.isArray(source.transformOptions)
        ? cloneSimple(source.transformOptions)
        : null;
      return {
        id,
        kind: 'derived',
        title: normalizeTitle(source.title, nextDerivedTitle(views)),
        data: ownMatrix(data),
        sourceViewId: sourceView.id,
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
          : (!presentation && source.exclusions ? cloneSimple(source.exclusions) : null),
        filters: !presentation && source.filters ? cloneSimple(source.filters) : null,
        createdAt: nowMs()
      };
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
    function prepareComputedInvalidation(computationKeys,{selectViewId,retireKeys=[]}={}){
      const keys = new Set(computationKeys || []);
      const retirement = new Set(retireKeys);
      if([...retirement].some(key=>!keys.has(key))) return null;
      const isOwnedOutput=view=>view.kind==='derived'
        && view.transformSpec?.runtimeOnly===true && view.replayable!==true;
      const outputs = views.filter(view => view.kind === 'derived'
        && view.transformSpec?.runtimeOnly === true && view.replayable !== true
        && keys.has(view.computationKey) && view.sourceDataStale !== true);
      const retired=views.filter(view=>isOwnedOutput(view)&&retirement.has(view.computationKey));
      const current = captureGraphReceipt();
      const ids = new Set(outputs.map(output => output.id));
      const retiredIds=new Set(retired.map(view=>view.id));
      const changedIds=new Set([...ids,...retiredIds]);
      let prepared = changedIds.size ? prepareDerivedRefresh(views.filter(view=>!retiredIds.has(view.id)).map(view => ids.has(view.id)
        ? {...view,sourceDataStale:true,replayProof:null} : view), [...changedIds]) : null;
      if(prepared) reconcileRemovedComputedSelection(prepared,retired);
      if(selectViewId!==undefined){
        const proposedViews=prepared?.result.views||views;
        const next=proposedViews.find(view=>view.id===selectViewId);
        if(!next || !Shared.dataViewPersistence.isViewLineageCurrent(proposedViews,next.id)
          || (isPresentationView(next)&&(!acceptsPresentation
            || !Shared.dataViewPersistence.resolveAnalysisViewId(proposedViews,next.id)))) return null;
        if((prepared?.selection.activeViewId??activeViewId)!==next.id){
          if(!prepared) prepared={result:{views,refreshed:[],unavailable:[]},
            originals:new Map(views.map(view=>[view.id,view])),sourceViewId:[],previous:captureSelection(),selection:{}};
          prepared.selection={activeViewId:next.id,computedSelection:null,reason:'analysis-source-selection',invalidated:false};
        }
      }
      let consumed = false, notificationPending = false;
      const isCurrent = () => !consumed && current();
      return Object.freeze({
        count:ids.size,outputIds:Object.freeze([...ids]),retiredIds:Object.freeze([...retiredIds]),isCurrent,
        selectionChanged:!!prepared&&prepared.selection.activeViewId!==activeViewId,
        serialize:options=>serializeGraph(prepared?.result.views || views,
          prepared?.selection.activeViewId ?? activeViewId,sharedExclusions,options),
        publish({deferNotifications=false}={}){
          if(!isCurrent()) return false;
          consumed = true;
          if(prepared){
            installDerivedRefresh(prepared);
            if(deferNotifications) notificationPending = true;
            else notifyDerivedRefresh(prepared);
          }
          return true;
        },
        notify(){
          if(!notificationPending) return false;
          notificationPending = false;
          notifyDerivedRefresh(prepared);
          return true;
        }
      });
    }

    function invalidateComputedViews(computationKeys, {deferNotification} = {}){
      const prepared = prepareComputedInvalidation(computationKeys);
      if(!prepared.publish({deferNotifications:!!deferNotification})) return 0;
      if(deferNotification && prepared.count) deferNotification(prepared.notify);
      return prepared.count;
    }

    function planComputedView(params){
      const source = params && typeof params === 'object' ? params : {};
      const sourceViewId = String(source.sourceViewId || 'raw');
      const parent = getView(sourceViewId);
      if(!parent || isPresentationView(parent) || !Array.isArray(source.data)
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
      const presentation=spec?.presentationOnly===true;
      if(!key || !spec || typeof spec !== 'object' || !String(spec.type || '').trim()
        || source.replayable === true && !replayable
        || (terminalSource && (!presentation||sourceViewId!=='raw'))
        || (presentation && (!acceptsPresentation || spec.runtimeOnly!==true || source.replayable===true))){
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
      if(target && (target.transformSpec?.type !== spec.type || isPresentationView(target)!==presentation
        || (presentation && target.id===activeViewId && target.sourceViewId!==sourceViewId))){
        return null;
      }
      if(target){
        // Do not rebind an existing output to one of its own descendants.
        if(ancestorIds.has(target.id)) return null;
        const nextData = ownMatrix(source.data);
        const nextSpec = cloneSimple(spec);
        const nextTransformOptions = cloneSimple(transformOptions);
        const nextSummary = source.summary == null ? null : cloneSimple(source.summary);
        // A runtime result with an explicitly independent, empty mask must
        // detach from legacy shared exclusions in the same publication.
        const detach = spec.runtimeOnly === true && source.shareExclusions === false
          && source.exclusions === null && (target.shareExclusions !== false || target.exclusions != null);
        const changed = detach || target.sourceDataStale === true || !matricesEqual(target.data, nextData)
          || target.sourceViewId !== sourceViewId
          || target.sourceDatasetRevision !== parent.revision
          || JSON.stringify(target.transformSpec) !== JSON.stringify(nextSpec)
          || JSON.stringify(target.transformOptions) !== JSON.stringify(nextTransformOptions)
          || target.replayable !== replayable
          || JSON.stringify(target.summary) !== JSON.stringify(nextSummary);
        // The result is supplied by a component, not by the replay engine;
        // a previous transform proof must never survive a new publication.
        const record = {...target,sourceViewId,computationKey:key,transformSpec:nextSpec,
          ...(detach ? { shareExclusions: false, exclusions: null } : {}),
          transformOptions:nextTransformOptions,replayable,replayProof:null,
          title:normalizeTitle(source.title,target.title),summary:nextSummary,data:nextData,
          sourceDatasetRevision:parent.revision,sourceDataStale:false,
          revision:changed ? (Number.isSafeInteger(target.revision) ? target.revision : 0)+1 : target.revision};
        return {key,parent,target,record,changed,presentation,source};
      }
      return {key,parent,target:null,changed:true,presentation,source:{
        ...source,computationKey:key,sourceViewId,transformSpec:spec,transformOptions,replayable
      }};
    }

    // Prepare the complete computed endpoint without writing a live view,
    // advancing its allocator, changing selection or notifying observers.
    // The same planner serves single-view and guarded multi-output callers.
    const preparedComputedPublications = new WeakSet();
    function prepareComputedPublication(operations){
      if(!Array.isArray(operations)||!operations.length) return null;
      const current = captureGraphReceipt();
      const plans = [];
      const keys = new Set(), targets = new Set();
      let allocator = nextIdCounter;
      for(const operation of operations){
        let plan;
        if(operation?.retire === true){
          const parent = getView(operation.sourceViewId);
          const key = String(operation.computationKey || '');
          if(!key || !parent || isPresentationView(parent)
            || parent.revision !== operation.expectedSourceRevision
            || !Shared.dataViewPersistence.isViewLineageCurrent(views,parent.id)) return null;
          const matches = views.filter(view=>view.kind==='derived'
            && view.transformSpec?.type===operation.transformType
            && (view.computationKey===key || (!view.computationKey&&view.sourceViewId===parent.id)));
          if(matches.length>1) return null;
          plan={key,parent,target:matches[0]||null,record:null,changed:!!matches.length,source:operation};
        }else{
          plan=planComputedView(operation);
          if(!plan) return null;
          if(!plan.target) plan.record=buildDerivedRecord(plan.source,plan.parent,`view-${++allocator}`);
        }
        if(keys.has(plan.key)||(plan.target&&targets.has(plan.target.id))) return null;
        keys.add(plan.key);
        if(plan.target) targets.add(plan.target.id);
        plans.push(plan);
      }
      if(plans.some(plan=>targets.has(plan.parent.id))) return null;
      const changedIds=plans.filter(plan=>plan.target&&plan.changed).map(plan=>plan.target.id);
      const replacements=new Map(plans.filter(plan=>plan.target).map(plan=>[plan.target.id,plan.record]));
      const candidate=views.flatMap(view=>replacements.has(view.id)
        ? (replacements.get(view.id)?[replacements.get(view.id)]:[]) : [view]);
      candidate.push(...plans.filter(plan=>!plan.target&&plan.record).map(plan=>plan.record));
      const prepared=changedIds.length ? prepareDerivedRefresh(candidate,changedIds)
        : {result:{views:candidate,refreshed:[],unavailable:[]},
          originals:new Map(views.map(view=>[view.id,view])),sourceViewId:changedIds,
          previous:captureSelection(),selection:{activeViewId,computedSelection,reason:null,invalidated:false}};
      const selection=prepared.selection;
      const choose=(id,reason)=>{
        selection.activeViewId=id; selection.computedSelection=null; selection.reason=reason;
      };
      reconcileRemovedComputedSelection(prepared,plans.filter(plan=>!plan.record&&plan.target).map(plan=>plan.target));
      for(const plan of plans){
        if(!plan.record) continue;
        if(computedSelection?.output===plan.target&&computedSelection?.source===plan.parent
          && selection.activeViewId===plan.parent.id){
          choose(plan.record.id,'computed-source-published');
        }else if(!plan.target&&plan.source.activate===true){
          choose(plan.record.id,plan.source.reason||'publish-computed');
        }else if(plan.presentation&&plan.changed&&selection.activeViewId===plan.record.id){
          selection.reason='presentation-recomputed';
        }
      }
      let consumed=false, notificationPending=false;
      const transaction=Object.freeze({
        operations:Object.freeze(plans.map(plan=>Object.freeze({
          computationKey:plan.key,sourceViewId:plan.parent.id,sourceRevision:plan.parent.revision,
          transformType:plan.record?.transformSpec?.type||plan.source.transformType,
          resultId:plan.record?.id||null
        }))),
        isCurrent:()=>!consumed&&current(),
        serialize:options=>serializeGraph(prepared.result.views,selection.activeViewId,sharedExclusions,options),
        publish({deferNotifications=false}={}){
          if(!transaction.isCurrent()) return false;
          consumed=true;
          nextIdCounter=allocator;
          installDerivedRefresh(prepared);
          notificationPending=true;
          if(!deferNotifications) transaction.notify();
          return true;
        },
        notify(){
          if(!notificationPending) return false;
          notificationPending=false;
          notifyDerivedRefresh(prepared,{userMutation:plans.some(plan=>plan.source.userMutation===true)});
          return true;
        },
        getResult(key){
          const plan=plans.find(item=>item.key===key);
          return consumed&&plan?.record?publicView(getView(plan.record.id)):null;
        }
      });
      preparedComputedPublications.add(transaction);
      return transaction;
    }

    function publishComputedView(params){
      const prepared=prepareComputedPublication([params]);
      if(!prepared?.publish()) return null;
      return prepared.getResult(prepared.operations[0].computationKey);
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
      if(terminalSource) return false;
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
      const previous=captureSelection();
      const previousActive=activeViewId;
      const command=options?.reason==='tab-close'&&options?.userMutation!==false
        ? describeTransformHistory(target,false,previousActive,wasActive?'raw':previousActive):null;
      if(computedSelection?.output === target || computedSelection?.source === target) computedSelection = null;
      views.splice(index, 1);
      if(wasActive){
        const fallback=getView(options?.fallbackViewId || (previous.presentation?previous.analysisId:'raw'));
        activeViewId=fallback&&fallback.sourceDataStale!==true?fallback.id:'raw';
      }
      // Dependents cannot remain current once their source is removed.
      refreshDerivedAfterChange(target.id);
      renderTabs();
      if(wasActive && options?.silent !== true){
        emitActiveChanged(options?.reason || 'remove', previous);
      }
      notifyUserMutation(options?.reason || 'remove', options?.silent !== true && options?.userMutation !== false);
      if(command){command.nextActive=activeViewId;recordTransformHistory(command);}
      return true;
    }

    function applyTransform(transformSpec, options){
      if(terminalSource) return {ok:false,error:'Typed summary source roles cannot be transformed by this command.'};
      const previousActive=activeViewId;
      const sourceView = getView(options?.sourceViewId || activeViewId);
      if(!sourceView || isPresentationView(sourceView)){
        return { ok: false, error: 'Select an analysis input view, not a result table.' };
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
      if(terminalSource) return {ok:false,error:'Typed summary source roles cannot be transformed by this command.'};
      const previousActive=activeViewId;
      const sourceView = getView(options?.sourceViewId || activeViewId);
      if(!sourceView || isPresentationView(sourceView)){
        return { ok: false, error: 'Select an analysis input view, not a result table.' };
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

    function serializeGraph(records, selectedId, exclusions, options){
      const includeData = options?.includeData !== false;
      return {
        version: VERSION,
        activeViewId: selectedId,
        sharedExclusions: exclusions ? cloneSimple(exclusions) : null,
        views: records.map(view => {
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

    function serialize(options){
      return serializeGraph(views, activeViewId, sharedExclusions, options);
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
      if(terminalSource){
        Shared.dataViewPersistence.validateTerminalSourceGraph(source,
          options?.fallbackData??Shared.dataViewPersistence.findRawView(source)?.data,
          options?.activeViewId,{allowOmittedRaw:true});
      }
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
      const selected=nextViews.find(view=>view.id===requestedActive);
      if(isPresentationView(selected)){
        const source=nextViews.find(view=>view.id===selected.sourceViewId);
        const admitted=acceptsPresentation
          && Shared.dataViewPersistence.resolveAnalysisViewId(nextViews,selected.id);
        nextActiveViewId=admitted?selected.id:source&&!isPresentationView(source)
          && Shared.dataViewPersistence.isViewLineageCurrent(nextViews,source.id)?source.id:'raw';
      }else if(nextViews.find(view=>view.id===nextActiveViewId)?.sourceDataStale===true){
        nextActiveViewId='raw';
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
    manager.getAnalysisView = () => publicView(getAnalysisView());
    manager.getAnalysisViewId = () => getAnalysisView()?.id||null;
    manager.getView = id => publicView(getView(id));
    manager.getViews = getViews;
    manager.getViewCount = () => views.length;
    manager.updateViewData = updateViewData;
    manager.updateActiveData = updateActiveData;
    manager.prepareActiveSourceUpdate = prepareActiveSourceUpdate;
    manager.prepareRawDataUpdate = prepareRawDataUpdate;
    manager.prepareLinkedPrimaryUpdate = prepareLinkedPrimaryUpdate;
    manager.updateActiveExclusions = updateActiveExclusions;
    manager.updateSharedExclusions = updateSharedExclusions;
    manager.setViewExclusionSharing = setViewExclusionSharing;
    manager.getSharedExclusions = () => sharedExclusions ? cloneSimple(sharedExclusions) : null;
    manager.updateActiveFilters = updateActiveFilters;
    manager.createDerivedView = params => createDerivedView(params);
    manager.publishComputedView = publishComputedView;
    manager.prepareComputedPublication = prepareComputedPublication;
    manager.ownsPreparedComputedPublication = prepared=>preparedComputedPublications.has(prepared)&&prepared.isCurrent();
    manager.retireComputedView = retireComputedView;
    manager.invalidateComputedViews = invalidateComputedViews;
    manager.prepareComputedInvalidation = prepareComputedInvalidation;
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
