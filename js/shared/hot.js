// Shared helpers for grid setup (AG Grid-backed) and wrapper sizing
// Exposes Shared.ensureHotWrapperStyles(wrapper) and Shared.createEmptyData(rows, cols)
(function(global){
  'use strict';
  const Shared = global.Shared = global.Shared || {};
  if(!Shared.editableCombobox && typeof require === 'function'){
    try{ require('./editableCombobox.js'); }catch(_err){}
  }
  const hotNS = Shared.hot = Shared.hot || {};
  // A physical permutation is also a semantic transaction when a table opts
  // into atomic column groups. Ungrouped columns (X, labels, spare columns)
  // retain their slots; each group can only occupy an equally sized group slot
  // with its original internal order. An empty group list permits no moves.
  // Short historical permutations retain identity for later capacity columns.
  hotNS.isColumnPermutationAllowed = function isColumnPermutationAllowed(permutation, colCount, groups = null){
    if(!Number.isSafeInteger(colCount) || colCount < 0 || !Array.isArray(permutation)
      || !permutation.length || permutation.length > colCount
      || new Set(permutation).size !== permutation.length){
      return false;
    }
    for(let index = 0; index < permutation.length; index++){
      const oldIndex = permutation[index];
      if(!Number.isInteger(oldIndex) || oldIndex < 0 || oldIndex >= permutation.length) return false;
    }
    if(groups === null) return true;
    if(!Array.isArray(groups)) return false;
    const slots = new Map();
    const occupied = new Set();
    for(const group of groups){
      const { startCol, span } = group || {};
      if(!Number.isSafeInteger(startCol) || !Number.isSafeInteger(span)
        || startCol < 0 || span < 1 || span > colCount - startCol){
        return false;
      }
      slots.set(startCol, span);
      for(let col = startCol; col < startCol + span; col++){
        if(occupied.has(col)) return false;
        occupied.add(col);
      }
    }
    const oldAt = col => col < permutation.length ? permutation[col] : col;
    for(let col = 0; col < colCount; col++){
      if(!occupied.has(col) && oldAt(col) !== col) return false;
    }
    for(const [start, span] of slots){
      const oldStart = oldAt(start);
      if(slots.get(oldStart) !== span) return false;
      for(let offset = 1; offset < span; offset++){
        if(oldAt(start + offset) !== oldStart + offset) return false;
      }
    }
    return true;
  };

  const hotFilterModel = Shared.hotFilterModel = Shared.hotFilterModel || {};
  if(typeof hotFilterModel.cloneFilterState !== 'function' && typeof require === 'function'){
    try{
      require('./hotFilterModel.js');
    }catch(_err){
      // Browser builds load hotFilterModel.js before hot.js.
    }
  }
  const FILTER_VERSION = hotFilterModel.FILTER_VERSION || 1;
  const FILTER_KIND_SET = hotFilterModel.FILTER_KIND_SET || 'set';
  const FILTER_KIND_CONDITION = hotFilterModel.FILTER_KIND_CONDITION || 'condition';
  const EMPTY_FILTER_STATE = hotFilterModel.EMPTY_FILTER_STATE || Object.freeze({
    version: FILTER_VERSION,
    columns: Object.freeze({})
  });
  const normalizeFilterOperator = (...args) => hotFilterModel.normalizeFilterOperator(...args);
  const normalizeFilterSelectionValues = (...args) => hotFilterModel.normalizeFilterSelectionValues(...args);
  const cloneFilterModel = (...args) => hotFilterModel.cloneFilterModel(...args);
  const cloneFilterState = (...args) => hotFilterModel.cloneFilterState(...args);
  const areFilterStatesEqual = (...args) => hotFilterModel.areFilterStatesEqual(...args);
  if(!Shared.dataViewPersistence && typeof require === 'function'){
    try{
      require('./dataViewPersistence.js');
    }catch(_err){
      // Browser builds load dataViewPersistence.js before hot.js.
    }
  }
  const hotUiStateNamespace = Shared.hotUiStateAdapter = Shared.hotUiStateAdapter || {};
  if(typeof hotUiStateNamespace.createHotUiStateAdapter !== 'function' && typeof require === 'function'){
    try{
      require('./hotUiStateAdapter.js');
    }catch(_err){
      // Browser builds load hotUiStateAdapter.js before hot.js.
    }
  }
  if(typeof hotUiStateNamespace.createHotUiStateAdapter !== 'function'){
    throw new Error('Shared.hot requires js/shared/hotUiStateAdapter.js');
  }
  // Matrix fingerprints are content-based and stable across JSON-based
  // save/reopen. HOT's __graphitixMatrixSignature remains a *runtime* change
  // stamp; it must never be treated as proof of persistent input equality.
  // Cache identities are checksums, not cryptographic authentication tokens.
  const computeMatrixContentSignature = (matrix, trimGridPadding) => {
    if(!Array.isArray(matrix)) return null;
    const isBlank = value => value == null || value === '';
    let rows = matrix.length;
    let cols = 0;
    for(let r = 0; r < rows; r += 1){
      const row = matrix[r];
      if(!Array.isArray(row)) return null;
      if(trimGridPadding){
        for(let c = row.length - 1; c >= 0; c -= 1){
          if(!isBlank(row[c])){
            cols = Math.max(cols, c + 1);
            break;
          }
        }
      }else{
        cols = Math.max(cols, row.length);
      }
    }
    if(trimGridPadding){
      while(rows > 0 && matrix[rows - 1].every(isBlank)) rows -= 1;
    }
    // Full-content, order-sensitive, length-framed 128-bit rolling checksum.
    // No sampling: edits to any observation or any exact-matrix dimension
    // affect the signature. Include source padding only in the exact mode.
    let a = 2166136261, b = 2246822519, c = 3266489917, d = 668265263;
    const feed = text => {
      for(let i = 0; i < text.length; i += 1){
        const code = text.charCodeAt(i);
        a = Math.imul(a ^ code, 16777619);
        b = Math.imul(b ^ code, 2246822519);
        c = Math.imul(c ^ code, 3266489917);
        d = Math.imul(d ^ code, 668265263);
      }
    };
    feed(`matrix-content-v1:${trimGridPadding ? 'source' : 'exact'}:${rows}:${cols}:`);
    for(let r = 0; r < rows; r += 1){
      const row = matrix[r];
      if(!trimGridPadding) feed(`row-size:${row.length}:`);
      for(let col = 0; col < (trimGridPadding ? cols : row.length); col += 1){
        const value = col < row.length ? row[col] : null;
        // JSON's finite-number and boolean encodings are their ordinary
        // string representations. Avoid a JSON serializer call per numeric
        // observation without changing the persisted v1 checksum format.
        const encoded = typeof value === 'number' && Number.isFinite(value) ? String(value)
          : typeof value === 'boolean' ? String(value)
          : JSON.stringify(value === undefined || (trimGridPadding && value === '') ? null : value);
        if(typeof encoded !== 'string') return null;
        feed(`${encoded.length}:`);
        feed(encoded);
      }
    }
    return `matrix-${trimGridPadding ? 'source' : 'exact'}-v1:${rows}x${cols}:`
      + [a,b,c,d].map(n => (n >>> 0).toString(16).padStart(8,'0')).join('');
  };
  hotNS.computeSourceContentSignature = matrix => computeMatrixContentSignature(matrix, true);
  hotNS.computeExactMatrixContentSignature = matrix => computeMatrixContentSignature(matrix, false);

  const MIN_INPUT_COLS = 12;
  const COMPACT_PASTE_HISTORY_CELL_THRESHOLD = 2048;
  const resolveGridOverlayStrokeWidth = (pixelRatio, requestedWidth = 1)=>{
    const ratio = Number.isFinite(Number(pixelRatio)) && Number(pixelRatio) > 0 ? Number(pixelRatio) : 1;
    const width = Number.isFinite(Number(requestedWidth)) && Number(requestedWidth) > 0 ? Number(requestedWidth) : 1;
    return Math.max(1, Math.round(width * ratio)) / ratio;
  };
  let filterPopupIdCounter = 0;
  const tabTablePools = hotNS.__tabTablePools = hotNS.__tabTablePools || {};
  const resolveActiveTabId = () => {
    try{
      const tab = global.Main?.session?.getActiveTab?.();
      return tab?.id || null;
    }catch(err){
      return null;
    }
  };
  hotNS.resolveActiveTabId = resolveActiveTabId;

  const resolveActiveSessionAndTab = () => {
    try {
      const session = global.Main?.session || null;
      const tab = session?.getActiveTab?.() || null;
      return { session, tab };
    } catch (err) {
      return { session: null, tab: null };
    }
  };

  const normalizeOwnerTabId = value => {
    const text = String(value || '').trim();
    return text || null;
  };

  const resolveTabById = tabId => {
    const id = normalizeOwnerTabId(tabId);
    if(!id){
      return null;
    }
    try{
      const session = global.Main?.session || null;
      const tabs = Array.isArray(session?.workspaceState?.tabs) ? session.workspaceState.tabs : [];
      return tabs.find(tab => tab && String(tab.id || '') === id) || null;
    }catch(err){
      console.error('Shared.hot resolve tab by id error', { tabId: id, err });
      return null;
    }
  };

  // A workspace history entry addresses a source, not a retired editor.
  // Standalone (non-workspace) tables intentionally retain their own lifetime.
  const tableHistoryExecutors = new WeakMap();
  const sourceIdentities = new WeakMap();
  hotNS.getSourceIdentity = function getSourceIdentity(owner){
    if(!sourceIdentities.has(owner)) sourceIdentities.set(owner, Symbol('input-source'));
    return sourceIdentities.get(owner);
  };
  hotNS.setSourceIdentity = function setSourceIdentity(owner, identity){
    if(resolveTabById(owner?.id) !== owner || typeof identity !== 'symbol') throw new Error('Invalid source identity.');
    sourceIdentities.set(owner, identity);
  };
  // Resolve only the exact registered workspace owner, never an active mirror.
  hotNS.getOwnedTable = function getOwnedTable(owner){
    if(!owner || resolveTabById(owner.id) !== owner) return null;
    const entry = tabTablePools[owner.type]?.byTab?.[owner.id];
    const table = entry?.instance;
    return !entry?.creating && table && !table.__destroyed && !table.destroyed ? table : null;
  };
  const attachedDataViewsManager = table => Object.keys(table || {}).map(key =>
    /DataViewsManager$/.test(key) ? table[key] : null).find(manager =>
      manager && typeof manager.serialize === 'function') || null;
  hotNS.getAttachedDataViewsManager = attachedDataViewsManager;
  // Resolve the current linked Raw matrix without treating allocated blank
  // cells as source geometry. Explicit Raw captures can use this even while
  // a derived view is selected; grid reads must check that selection first.
  hotNS.resolveLinkedRawPayloadMatrix = function resolveLinkedRawPayloadMatrix(table, matrix){
    const owner = resolveTabById(table?.__workspaceTabId);
    if(!owner?.datasetId || hotNS.getOwnedTable(owner) !== table || owner.linkedDatasetProjectionPending) return null;
    const binding = owner.dataBindings?.[0];
    const record = global.Main?.session?.linkedDatasetStore?.get(owner.datasetId);
    if(!record || binding?.role !== 'primary' || binding.datasetId !== record.id
      || binding.computed || Shared.linkedDatasets.isSummaryProjection(binding.projection)
      || owner.linkedDatasetRevision !== record.revision) return null;
    const persistence = Shared.dataViewPersistence;
    const primary = binding.projection
      ? Shared.linkedDatasets.projectData(record.cells, binding.projection) : record.cells;
    if(!persistence?.sameRawValues(primary, matrix)) return null;
    return persistence.sameRawMatrix(owner.payload?.data, primary)
      ? owner.payload.data : Shared.linkedDatasets.copyMatrix(primary);
  };

  // The committed Raw source owns its extent even for components whose
  // independent tables do not yet need persistent physical axis IDs.
  hotNS.resolveCommittedRawPayloadMatrix = function resolveCommittedRawPayloadMatrix(table, matrix){
    const owner = resolveTabById(table?.__workspaceTabId);
    if(!owner || hotNS.getOwnedTable(owner) !== table) return null;
    if(owner.datasetId) return hotNS.resolveLinkedRawPayloadMatrix(table, matrix);
    return Shared.dataViewPersistence?.sameRawValues(owner.payload?.data, matrix)
      ? owner.payload.data : null;
  };

  // Uncommitted data remains the responsibility of the table transaction.
  hotNS.readDataViewsInputMatrix = function readDataViewsInputMatrix(table, fallback){
    const typed=table?.getSummarySourcePayload?.();
    const matrix=typed?.matrix||table?.getSourceData?.()||table?.getData?.()||[];
    const owner=resolveTabById(table?.__workspaceTabId);
    const manager=attachedDataViewsManager(table);
    // The source store and the independent axis transaction are the same
    // scientific authority. Editor capacity is not source geometry. For a
    // direct linked owner, the store already contains the accepted edit
    // even before the enclosing grid transaction publishes its payload.
    if(owner&&hotNS.getOwnedTable(owner)===table
      &&(!manager||manager.getAnalysisViewId()==='raw')
      &&(!typed||JSON.stringify(owner.payload?.config?.inputData)===JSON.stringify(typed.schema))){
      const persistence=Shared.dataViewPersistence;
      if(owner.datasetId && !typed && !table.__dataViewsReadOnly){
        const canonical = hotNS.resolveLinkedRawPayloadMatrix(table, matrix);
        if(canonical) return canonical;
      }else if(!owner.datasetId && persistence.sameRawValues(owner.payload?.data,matrix)){
        return owner.payload.data;
      }
    }
    return typed?matrix:typeof fallback==='function'?fallback(matrix):matrix;
  };
  // DataViews is an owner-local source graph, not merely a grid decoration.
  // Never publish a detached manager or resolve through the active tab.
  hotNS.markOwnedDataViewsMutation = function markOwnedDataViewsMutation(table, manager, reason){
    const owner = resolveTabById(table?.__workspaceTabId);
    if(!owner || hotNS.getOwnedTable(owner) !== table || attachedDataViewsManager(table) !== manager) return false;
    return global.Main.session.markTabUserModified(owner, `${owner.type}-data-view-${reason || 'change'}`, {
      origin:'user', source:'data-view', affectsPayload:true
    });
  };
  // History is addressed to the live owner and logical source, not a grid
  // instance or a manager captured before a subsequent hydration.
  hotNS.recordOwnedDataViewHistory = function recordOwnedDataViewHistory(table, manager, command){
    const owner=resolveTabById(table?.__workspaceTabId);
    if(!owner||hotNS.getOwnedTable(owner)!==table||attachedDataViewsManager(table)!==manager) return false;
    const history=Shared.undoManager;
    if(!history?.record) return false;
    const identity=hotNS.getSourceIdentity(owner),datasetId=owner.datasetId||null;
    const apply=direction=>{
      if(resolveTabById(owner.id)!==owner||hotNS.getSourceIdentity(owner)!==identity
        ||(owner.datasetId||null)!==datasetId||global.Main.session.getActiveTab()!==owner) return history.BLOCKED;
      const current=attachedDataViewsManager(hotNS.getOwnedTable(owner));
      return current?.applyTransformHistory?.(command,direction)===true?true:history.BLOCKED;
    };
    return history.record({tabId:owner.id,sourceHistory:true,label:command.creating?'Transform data':'Remove transformed data view',
      undo:()=>apply('undo'),redo:()=>apply('redo')});
  };

  hotNS.isEmptyIndependentInput = function isEmptyIndependentInput(table){
    return !!table && !table.__destroyed && !table.__dataViewsReadOnly
      && !(attachedDataViewsManager(table)?.getViewCount?.() > 1)
      && table.hasEnteredInput?.() === false;
  };
  const tableHistorySchema = table => {
    const schema = table.getSummarySourceSchema?.();
    if(schema){
      // Dataset capacity can grow during a cell edit. It is not a change of
      // interpretation; layout, roles and statistic meaning are.
      const { datasets, ...interpretation } = schema;
      return JSON.stringify(interpretation);
    }
    return 'raw:' + (attachedDataViewsManager(table)?.getAnalysisViewId?.() || 'raw');
  };
  const tableHistoryTarget = table => {
    const owner = resolveTabById(table.__workspaceTabId);
    const pooled = owner && tabTablePools[owner.type]?.byTab?.[owner.id]?.instance === table;
    return { owner: pooled ? owner : null, standalone: pooled ? null : table,
      datasetId: owner?.datasetId || null, identity: pooled ? hotNS.getSourceIdentity(owner) : null,
      schema: tableHistorySchema(table) };
  };
  const resolveHistoryEditor = target => {
    const owner = target.owner;
    if(owner && (resolveTabById(owner.id) !== owner || (owner.datasetId || null) !== target.datasetId
      || hotNS.getSourceIdentity(owner) !== target.identity)) return null;
    const table = owner ? hotNS.getOwnedTable(owner) : target.standalone;
    if(!table || table.__destroyed || table.destroyed || tableHistorySchema(table) !== target.schema) return null;
    return table.__dataViewsReadOnly === true ? null : table;
  };
  function recordSourceHistory(manager, metadata, target, command){
    const replay = direction => {
      const table = resolveHistoryEditor(target);
      const execute = table && tableHistoryExecutors.get(table);
      if(!execute || (command.policy?.delta
        && !global.Main.session.canReplaySourcePolicy(target.owner, command.policy.delta, direction))) return manager.BLOCKED;
      return execute(command, direction) === false ? manager.BLOCKED : true;
    };
    return manager.record({ ...metadata, sourceHistory: true, undo: () => replay('undo'), redo: () => replay('redo') });
  }

  // The owner payload selects the grid's interpretation at construction time.
  // A schema change cannot be performed by replacing the cells of a raw grid.
  hotNS.resolveOwnerSummaryTableOptions = function resolveOwnerSummaryTableOptions(type, tabId){
    const tab = resolveTabById(tabId);
    if(!tab || tab.payload?.config?.inputData === undefined) return null;
    const schema = Shared.summaryData.createSourceReader(tab.payload.config.inputData).schema;
    if(tab.type !== type || (tab.datasetId && !Shared.linkedDatasets?.isSummaryProjection?.(tab.dataBindings?.[0]?.projection)) || !Shared.summaryData.supportsSummaryLayout(type,schema)){
      throw new Error('Unsupported summary table owner.');
    }
    const source = Shared.summaryData.withSourcePayload(tab.payload, tab.payload.config.inputData, tab.payload.data);
    const allowSummaryGroupReorder = !!tab.datasetId && ['line','scatter'].includes(type)
      && Shared.linkedDatasets.isSummaryProjection(tab.dataBindings?.[0]?.projection)
      && schema.layout === 'xy';
    return { data: source.data, summarySource: source.config.inputData, lockSummaryStructure: true,
      allowSummaryGroupReorder };
  };

  hotNS.validateOwnerSourcePayload = function validateOwnerSourcePayload(instance, payload, type){
    let mountedSchema = instance?.getSummarySourceSchema?.() || null;
    const schema = payload?.config?.inputData;
    if(schema === undefined && !mountedSchema) return null;
    if(schema === undefined || !mountedSchema || !Shared.summaryData.supportsSummaryLayout(type, mountedSchema)){
      throw new Error('Owner payload and mounted table input modes disagree.');
    }
    if(JSON.stringify(Shared.summaryData.createSourceReader(schema).schema) !== JSON.stringify(mountedSchema)
      && Shared.linkedDatasets?.isSummaryProjection?.(global.Main?.session?.getLinkedSourceProjection?.(instance))){
      if(!instance.replaceSummarySourceProjection(schema, payload.data)) throw new Error('Linked summary schema projection was not admitted.');
      mountedSchema = instance.getSummarySourceSchema();
    }
    const source = Shared.summaryData.withSourcePayload(payload, mountedSchema, payload.data);
    return source.config.inputData;
  };

  const resolveTabIdFromNode = node => {
    let cursor = node || null;
    while(cursor && cursor !== global.document){
      const dataset = cursor.dataset || null;
      const candidate = normalizeOwnerTabId(dataset?.workspaceTabId || dataset?.tabId);
      if(candidate){
        return candidate;
      }
      if(typeof cursor.getAttribute === 'function'){
        const attrCandidate = normalizeOwnerTabId(
          cursor.getAttribute('data-workspace-tab-id')
          || cursor.getAttribute('data-tab-id')
        );
        if(attrCandidate){
          return attrCandidate;
        }
      }
      cursor = cursor.parentElement || cursor.parentNode || null;
    }
    return null;
  };

  const strictTableOwnership = (meta = {}) => !!(
    meta.strictTableOwnership === true
    || hotNS.__strictTableOwnership === true
    || Shared.componentLifecycle?.__strictRuntimeOwnership === true
    || (typeof process !== 'undefined' && process?.env?.NODE_ENV === 'test')
    || (typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled())
  );

  const reportMissingTableOwner = (payload = {}, meta = {}) => {
    const details = {
      type: payload.type || meta.type || meta.componentType || null,
      reason: payload.reason || meta.reason || meta.source || 'table-owner',
      hasWrapper: !!payload.hasWrapper,
      hasContainer: !!payload.hasContainer
    };
    if(strictTableOwnership(meta)){
      throw new Error(`Shared.hot requires explicit tab ownership for tab-scoped table: ${JSON.stringify(details)}`);
    }
    console.warn('Shared.hot missing tab ownership for tab-scoped table', details);
    return null;
  };

  hotNS.resolveTableTabId = function resolveTableTabId(meta = {}){
    const explicit = normalizeOwnerTabId(
      meta.tabId
      || meta.workspaceTabId
      || meta.tab?.id
      || meta.component?.__boundTabId
      || meta.hotInstance?.__workspaceTabId
      || meta.hotInstance?.__graphitixTabId
      || meta.hotInstance?.__hotWorkspaceTabId
    );
    if(explicit){
      return explicit;
    }
    const inferred = normalizeOwnerTabId(
      resolveTabIdFromNode(meta.wrapper || null)
      || resolveTabIdFromNode(meta.container || null)
      || resolveTabIdFromNode(meta.hotInstance?.rootElement || null)
      || resolveTabIdFromNode(meta.hotInstance?.__hotWrapper || meta.hotInstance?.wrapper || null)
    );
    if(inferred){
      return inferred;
    }
    if(meta.allowActiveFallback === true){
      const active = normalizeOwnerTabId(resolveActiveTabId());
      if(active){
        return active;
      }
    }
    // Optional ownership discovery (e.g. import inspection without a grid)
    // is not a request to create or mutate an owner-scoped table.
    if(meta.allowMissingOwner === true){ return null; }
    return reportMissingTableOwner({
      type: meta.type || meta.componentType || null,
      reason: meta.reason || meta.source || 'resolve-table-tab-id',
      hasWrapper: !!meta.wrapper,
      hasContainer: !!meta.container
    }, meta);
  };

  const inferTableOwnerFromNodes = (meta = {}) => {
    const container = meta.container || null;
    const wrapper = meta.wrapper || null;
    const instance = meta.instance || null;
    const tabId = normalizeOwnerTabId(
      meta.tabId
      || meta.workspaceTabId
      || instance?.__workspaceTabId
      || instance?.__graphitixTabId
      || container?.__workspaceTabId
      || wrapper?.__workspaceTabId
      || container?.dataset?.workspaceTabId
      || wrapper?.dataset?.workspaceTabId
      || resolveTabIdFromNode(container)
      || resolveTabIdFromNode(wrapper)
      || resolveTabIdFromNode(instance?.rootElement || null)
    );
    const type = String(
      meta.type
      || meta.componentType
      || instance?.__componentType
      || instance?.__graphitixComponentType
      || container?.__componentType
      || wrapper?.__componentType
      || container?.dataset?.componentType
      || wrapper?.dataset?.componentType
      || ''
    ).trim() || null;
    return { tabId, type };
  };

  const stampTableOwner = (instance, meta = {}) => {
    const inferred = inferTableOwnerFromNodes({ ...meta, instance });
    const tabId = normalizeOwnerTabId(meta.tabId || meta.workspaceTabId || inferred.tabId);
    const type = String(meta.type || meta.componentType || inferred.type || '').trim() || null;
    const nodes = [meta.container, instance?.rootElement, meta.wrapper].filter(Boolean);
    nodes.forEach(node => {
      try{
        if(node?.dataset){
          if(tabId){
            node.dataset.workspaceTabId = tabId;
          }
          if(type){
            node.dataset.componentType = type;
          }
        }
        if(node && tabId){
          node.__workspaceTabId = tabId;
        }
        if(node && type){
          node.__componentType = type;
        }
      }catch(err){
        console.debug('Debug: Shared.hot table owner node stamp skipped', { tabId, type, message: err?.message || String(err) });
      }
    });
    if(instance && typeof instance === 'object'){
      try{
        if(tabId){
          instance.__workspaceTabId = tabId;
          instance.__graphitixTabId = tabId;
          instance.__hotWorkspaceTabId = tabId;
        }
        if(type){
          instance.__componentType = type;
          instance.__graphitixComponentType = type;
          instance.__hotComponentType = type;
        }
      }catch(err){
        console.debug('Debug: Shared.hot table owner instance stamp skipped', { tabId, type, message: err?.message || String(err) });
      }
    }
    return instance || null;
  };

  const TABLE_HOST_SELECTOR = [
    '[data-graphitix-hot-container]',
    '.graphitix-hot-container',
    '#hot',
    '[id$="Hot"]'
  ].join(',');

  const TABLE_RUNTIME_SELECTOR = [
    '.ag-root-wrapper',
    '.ag-root',
    '.ag-center-cols-container',
    '.ag-body-viewport',
    '.ht_master',
    '.handsontable'
  ].join(',');

  const nodeContains = (root, node) => {
    if(!root || !node){
      return false;
    }
    if(root === node){
      return true;
    }
    try{
      return typeof root.contains === 'function' ? root.contains(node) : false;
    }catch(_err){
      return false;
    }
  };

  const isConnectedNode = node => {
    if(!node){
      return false;
    }
    if(node.isConnected === true){
      return true;
    }
    const doc = global.document || null;
    return !!(doc?.documentElement && nodeContains(doc.documentElement, node));
  };

  const hasInitializedTableDom = root => {
    if(!root || typeof root.querySelector !== 'function'){
      return false;
    }
    return !!root.querySelector(TABLE_RUNTIME_SELECTOR);
  };

  hotNS.rootHasTableHost = function rootHasTableHost(root){
    if(!root || typeof root.querySelector !== 'function'){
      return false;
    }
    return !!root.querySelector(TABLE_HOST_SELECTOR);
  };

  hotNS.hasInitializedTableDom = function hasInitializedTableDomPublic(root){
    return hasInitializedTableDom(root);
  };

  const isUsableTableInstance = instance => {
    if(!instance || typeof instance !== 'object'){
      return false;
    }
    if(instance.destroyed === true || instance.__destroyed === true){
      return false;
    }
    if(typeof instance.isDestroyed === 'function'){
      try{
        if(instance.isDestroyed()){
          return false;
        }
      }catch(_err){}
    }
    if(typeof instance.countCols === 'function' && typeof instance.getData === 'function'){
      return true;
    }
    if(instance.gridApi || instance.api){
      return true;
    }
    if(instance.rootElement && hasInitializedTableDom(instance.rootElement)){
      return true;
    }
    return false;
  };

  hotNS.hasUsableTableForTab = function hasUsableTableForTab(type, tabId, options = {}){
    const normalizedType = String(type || options.type || '').trim();
    const normalizedTabId = normalizeOwnerTabId(tabId || options.tabId || options.workspaceTabId);
    const root = options.root || null;
    if(!normalizedType || !normalizedTabId){
      return false;
    }
    const pool = tabTablePools[normalizedType] || null;
    const entry = pool?.byTab?.[normalizedTabId] || null;
    if(entry && !entry.creating){
      const container = entry.container || entry.instance?.rootElement || null;
      const containerInRoot = !root || !container || nodeContains(root, container);
      const containerConnected = !container || isConnectedNode(container);
      if(containerInRoot && containerConnected && (isUsableTableInstance(entry.instance) || hasInitializedTableDom(container))){
        return true;
      }
    }
    return !!(root && hotNS.rootHasTableHost(root) && hasInitializedTableDom(root));
  };

  hotNS.hasRequiredTableForRoot = function hasRequiredTableForRoot(type, tabId, root, options = {}){
    if(!root || !hotNS.rootHasTableHost(root)){
      return true;
    }
    return hotNS.hasUsableTableForTab(type, tabId, { ...(options || {}), root });
  };

  const resolveTableOwnerSessionAndTab = (meta = {}) => {
    const { session, tab: activeTab } = resolveActiveSessionAndTab();
    const hotInstance = meta.hotInstance || meta.instance || null;
    const candidates = [
      meta.tabId,
      meta.workspaceTabId,
      hotInstance?.__workspaceTabId,
      hotInstance?.__graphitixTabId,
      hotInstance?.__hotWorkspaceTabId,
      resolveTabIdFromNode(hotInstance?.rootElement || null),
      resolveTabIdFromNode(meta.container || null),
      resolveTabIdFromNode(meta.wrapper || null)
    ].map(normalizeOwnerTabId).filter(Boolean);
    let ownerTab = null;
    let ownerTabId = null;
    for(let i = 0; i < candidates.length; i += 1){
      const candidate = candidates[i];
      ownerTab = resolveTabById(candidate);
      if(ownerTab){
        ownerTabId = candidate;
        break;
      }
    }
    if(!ownerTab && candidates.length){
      console.warn('Shared.hot table owner candidates did not match an open tab; skipping active-tab fallback', {
        reason: meta.reason || meta.source || 'table-data-change',
        activeTabId: activeTab?.id || null,
        candidateTabIds: candidates
      });
    }else if(!ownerTab && activeTab){
      ownerTab = activeTab;
      ownerTabId = activeTab.id || null;
      console.debug('Debug: Shared.hot table owner fallback to active tab', {
        reason: meta.reason || meta.source || 'table-data-change',
        activeTabId: activeTab.id || null,
        candidateTabIds: candidates
      });
    }else if(ownerTab && activeTab && ownerTab.id !== activeTab.id){
      console.debug('Debug: Shared.hot table owner differs from active tab', {
        ownerTabId: ownerTab.id,
        activeTabId: activeTab.id,
        reason: meta.reason || meta.source || 'table-data-change'
      });
    }
    stampTableOwner(hotInstance, {
      tabId: ownerTabId,
      type: ownerTab?.type || meta.type || null,
      container: meta.container || hotInstance?.rootElement || null,
      wrapper: meta.wrapper || null
    });
    return { session, tab: ownerTab };
  };

  const ownerProjectionTransactions = new Map();
  const lastOwnerProjectionTransactions = new Map();
  let ownerProjectionTransactionSequence = 0;

  const resolveOwnerTabId = owner => normalizeOwnerTabId(
    typeof owner === 'string'
      ? owner
      : (owner?.tabId
        || owner?.id
        || owner?.workspaceTabId
        || owner?.__workspaceTabId
        || owner?.__graphitixTabId)
  );

  hotNS.beginOwnerProjectionTransaction = function beginOwnerProjectionTransaction(meta = {}){
    const hotInstance = meta.hotInstance || meta.instance || null;
    const { tab } = resolveTableOwnerSessionAndTab({ ...meta, hotInstance });
    const tabId = normalizeOwnerTabId(tab?.id);
    if(!tabId){
      return null;
    }
    const transaction = {
      token: `table-projection-${++ownerProjectionTransactionSequence}`,
      tabId,
      type: String(tab.type || meta.type || '').trim() || null,
      reason: meta.reason || 'table-import',
      hotInstance,
      mutationDepth: 0,
      deferDraw: meta.deferDraw !== false,
      deferredDrawCount: 0,
      paintCompletedAt: null,
      startedAt: global.performance?.now?.() ?? Date.now()
    };
    ownerProjectionTransactions.set(tabId, transaction);
    return transaction;
  };

  hotNS.isOwnerProjectionTransactionCurrent = function isOwnerProjectionTransactionCurrent(transaction){
    const tabId = resolveOwnerTabId(transaction);
    return !!(tabId && transaction?.token && ownerProjectionTransactions.get(tabId)?.token === transaction.token);
  };

  hotNS.shouldDeferOwnerProjectionDraw = function shouldDeferOwnerProjectionDraw(owner, options = {}){
    if(options?.importTransactionFinal === true){
      return false;
    }
    const tabId = resolveOwnerTabId(owner) || resolveOwnerTabId(options);
    const transaction = tabId ? ownerProjectionTransactions.get(tabId) : null;
    if(transaction?.deferDraw){
      transaction.deferredDrawCount += 1;
      return true;
    }
    return false;
  };

  const getOwnerProjectionTransaction = owner => {
    const tabId = resolveOwnerTabId(owner);
    return tabId ? (ownerProjectionTransactions.get(tabId) || null) : null;
  };

  const isOwnerProjectionMutationActive = (transaction, hotInstance = null) => !!(
    transaction
    && hotNS.isOwnerProjectionTransactionCurrent(transaction)
    && Number(transaction.mutationDepth) > 0
    && (!hotInstance || !transaction.hotInstance || transaction.hotInstance === hotInstance)
  );

  // Scope only the synchronous table mutation owned by a projection transaction.
  // Awaited work must open a new explicit scope so a real user edit can supersede
  // the transaction while asynchronous import finalization is still pending.
  hotNS.runOwnerProjectionMutation = function runOwnerProjectionMutation(transaction, callback){
    if(typeof callback !== 'function'){
      return undefined;
    }
    if(!hotNS.isOwnerProjectionTransactionCurrent(transaction)){
      return callback();
    }
    // Reading a file owns its generation but must not suppress ordinary
    // graph draws until it actually starts replacing the editor projection.
    transaction.deferDraw = true;
    transaction.mutationDepth = Math.max(0, Number(transaction.mutationDepth) || 0) + 1;
    try{
      return callback();
    }finally{
      transaction.mutationDepth = Math.max(0, (Number(transaction.mutationDepth) || 1) - 1);
    }
  };

  const getSuppliedOwnerProjectionTransaction = (meta = {}) => (
    meta.ownerProjectionTransaction || meta.projectionTransaction || null
  );

  const isMatchingOwnerProjectionCommit = (transaction, meta = {}) => {
    const supplied = getSuppliedOwnerProjectionTransaction(meta);
    return !!(
      transaction
      && supplied
      && supplied.token
      && transaction.token === supplied.token
      && hotNS.isOwnerProjectionTransactionCurrent(transaction)
    );
  };

  const interruptOwnerProjectionTransactionForUserMutation = (owner, meta = {}) => {
    const transaction = getOwnerProjectionTransaction(owner) || getOwnerProjectionTransaction(meta);
    if(!transaction){
      return false;
    }
    ownerProjectionTransactions.delete(transaction.tabId);
    const endedAt = global.performance?.now?.() ?? Date.now();
    lastOwnerProjectionTransactions.set(transaction.tabId, {
      token: transaction.token,
      tabId: transaction.tabId,
      type: transaction.type,
      reason: transaction.reason,
      deferredDrawCount: transaction.deferredDrawCount,
      paintWaitMs: transaction.paintCompletedAt == null ? null : transaction.paintCompletedAt - transaction.startedAt,
      totalMs: endedAt - transaction.startedAt,
      projected: false,
      finalProjectionRequests: 0,
      interruptedByUserMutation: true,
      interruptionReason: meta.reason || meta.source || 'table-user-mutation'
    });
    hotDebug('Debug: Shared.hot owner projection interrupted by user table mutation', {
      tabId: transaction.tabId,
      transactionReason: transaction.reason || null,
      mutationReason: meta.reason || meta.source || null
    });
    return true;
  };

  hotNS.interruptOwnerProjectionTransactionForUserMutation = interruptOwnerProjectionTransactionForUserMutation;

  hotNS.isOwnerProjectionTransactionOwnerActive = function isOwnerProjectionTransactionOwnerActive(transaction){
    if(!hotNS.isOwnerProjectionTransactionCurrent(transaction)){
      return false;
    }
    const activeTab = global.Main?.session?.getActiveTab?.() || null;
    return !!(activeTab
      && String(activeTab.id || '') === transaction.tabId
      && (!transaction.type || String(activeTab.type || '') === transaction.type));
  };

  hotNS.endOwnerProjectionTransaction = function endOwnerProjectionTransaction(transaction, meta = {}){
    if(!hotNS.isOwnerProjectionTransactionCurrent(transaction)){
      return false;
    }
    ownerProjectionTransactions.delete(transaction.tabId);
    const load = transaction.pendingLoad;
    delete transaction.pendingLoad;
    if(meta.accepted && load?.target && resolveHistoryEditor(load.target) === transaction.hotInstance){
      recordSourceHistory(Shared.undoManager, { tabId: transaction.tabId, scope: load.scope, label: load.label },
        load.target, load.command);
    }
    const endedAt = global.performance?.now?.() ?? Date.now();
    lastOwnerProjectionTransactions.set(transaction.tabId, {
      token: transaction.token,
      tabId: transaction.tabId,
      type: transaction.type,
      reason: transaction.reason,
      deferredDrawCount: transaction.deferredDrawCount,
      paintWaitMs: transaction.paintCompletedAt == null ? null : transaction.paintCompletedAt - transaction.startedAt,
      totalMs: endedAt - transaction.startedAt,
      projected: meta.projected === true,
      finalProjectionRequests: Number(meta.finalProjectionRequests) || 0
    });
    return true;
  };

  hotNS.getLastOwnerProjectionTransaction = owner => {
    const tabId = resolveOwnerTabId(owner);
    const transaction = tabId ? lastOwnerProjectionTransactions.get(tabId) : null;
    return transaction ? { ...transaction } : null;
  };

  hotNS.awaitOwnerProjectionPaint = async function awaitOwnerProjectionPaint(transaction){
    const waitFrame = () => new Promise(resolve => {
      if(typeof global.requestAnimationFrame === 'function'){
        global.requestAnimationFrame(() => resolve());
      }else{
        global.setTimeout(resolve, 0);
      }
    });
    await waitFrame();
    await waitFrame();
    if(hotNS.isOwnerProjectionTransactionCurrent(transaction)){
      transaction.paintCompletedAt = global.performance?.now?.() ?? Date.now();
    }
    return hotNS.isOwnerProjectionTransactionCurrent(transaction);
  };

  const markTabUserModifiedForOwner = (tab, reason, meta = {}) => {
    try {
      const session = global.Main?.session || null;
      if (!tab || typeof session?.markTabUserModified !== 'function') {
        return false;
      }
      return session.markTabUserModified(tab, reason || 'table-edit', {
        origin: 'user',
        affectsPayload: meta.affectsPayload !== false,
        source: meta.source || null,
        captureCanonical: meta.captureCanonical
      });
    } catch (err) {
      console.error('Shared.hot mark owner tab modified error', { tabId: tab?.id || null, err });
      return false;
    }
  };

  const captureOwnerTableUiState = (tab, hotInstance) => {
    if(!tab || tab.isWelcome || !hotInstance){
      return false;
    }
    const tableState = captureHotUiState(hotInstance);
    if(!tableState || tableState.tabId !== String(tab.id)){
      return false;
    }
    if(JSON.stringify(tab.uiState?.component?.table) === JSON.stringify(tableState)) return false;
    tab.uiState = tab.uiState && typeof tab.uiState === 'object' ? tab.uiState : {};
    tab.uiState.component = tab.uiState.component && typeof tab.uiState.component === 'object'
      ? tab.uiState.component
      : {};
    tab.uiState.component.table = tableState;
    return true;
  };

  const syncOwnerTabTableUiState = (hotInstance, reason) => {
    // UI-only user actions require an already stamped table owner. Unlike
    // initial table construction, they must never guess the active tab.
    if(!hotInstance || isSessionPayloadSyncSuppressedInstance({ hotInstance })) return false;
    const ownerId = resolveTableUiStateOwnerTabId(hotInstance);
    const tab = ownerId && resolveTabById(ownerId);
    if(isOwnerProjectionMutationActive(getOwnerProjectionTransaction(tab), hotInstance)
      || !captureOwnerTableUiState(tab, hotInstance)) return false;
    markTabUserModifiedForOwner(tab, reason || 'table-ui-state-change', {
      affectsPayload: false,
      source: 'table-ui',
      captureCanonical: false
    });
    return true;
  };



  // A genuine user table mutation makes a restored render stale. Lift the
  // post-render-cache-restore draw suppression (and any deferred component-layout
  // schedules) for the owning tab so the component's data-change redraw is not
  // swallowed right after a file reopen. This mirrors the global user-input
  // listener, but keys off the reliably resolved owner tab instead of DOM event
  // targets — AG grid cell commits do not always surface a change/click the global
  // listener can attribute to the workspace tab. The session render cache itself is
  // invalidated separately by the payload update (assignTabPayload).
  const releaseOwnerTabRestoreSuppression = (tab, reason) => {
    try {
      const tabId = String(tab?.id || '').trim();
      const componentKey = String(tab?.type || '').trim();
      if (!tabId || !componentKey) {
        return;
      }
      const releaseMeta = { tabId, reason: `table-${reason || 'edit'}` };
      Shared.componentLifecycle?.clearPostRestoreDrawSuppression?.(componentKey, releaseMeta);
      Shared.componentLayout?.releaseSuppressedSchedulesFor?.(componentKey, releaseMeta);
    } catch (err) {
      console.error('Shared.hot release owner-tab restore suppression error', { tabId: tab?.id || null, err });
    }
  };

  const resolveComponentForTab = tab => {
    const type = String(tab?.type || '').trim();
    const registryComponent = type ? global.Main?.components?.registry?.[type] : null;
    const namespaceComponent = type ? global.Components?.[type] : null;
    if (registryComponent && namespaceComponent) {
      return { ...registryComponent, ...namespaceComponent };
    }
    return registryComponent || namespaceComponent || null;
  };

  const createPayloadForTab = tab => {
    const type = String(tab?.type || '').trim();
    const component = resolveComponentForTab(tab);
    if (typeof component?.createEmptyPayload === 'function') {
      try {
        const payload = component.createEmptyPayload();
        if (payload && typeof payload === 'object') {
          return payload;
        }
      } catch (err) {
        console.error('Shared.hot create empty payload for direct update failed', { type, err });
      }
    }
    return type ? { type, data: [] } : { data: [] };
  };

  const captureAttachedDataViewsPayload = (hotInstance, meta = {}) => {
    if (!hotInstance || typeof hotInstance !== 'object') {
      return { checked: false, payload: null };
    }
    if (Shared.dataViews?.isTableProjectionActive?.(hotInstance)) {
      return { checked: true, payload: null };
    }
    const manager = attachedDataViewsManager(hotInstance);
    if(!manager) return { checked:false, payload:null };
    try {
      if(typeof manager.updateActiveData === 'function' && typeof hotInstance.getData === 'function'){
        // The enclosing HOT transaction commits this source and its descendants.
        // Do not schedule a second user checkpoint for the same edit.
        manager.updateActiveData(meta.sourceMatrix ?? hotNS.readDataViewsInputMatrix(hotInstance));
      }
      const updateExclusions = manager.updateActiveExclusions || manager.updateSharedExclusions;
      if (typeof updateExclusions === 'function') {
        const exclusions = Object.prototype.hasOwnProperty.call(meta, 'exclusions')
          ? meta.exclusions
          : hotInstance.exportExclusions?.();
        updateExclusions.call(manager, exclusions || null);
      }
      if (typeof manager.updateActiveFilters === 'function') {
        const filters = Object.prototype.hasOwnProperty.call(meta, 'filters')
          ? meta.filters
          : hotInstance.exportFilters?.();
        manager.updateActiveFilters(filters || null);
      }
      if (typeof manager.getViewCount === 'function' && manager.getViewCount() <= 1
        && manager.getView?.('raw')?.readOnly !== true) {
        return { checked: true, payload: null };
      }
      const payload = manager.serialize({ includeData: true }) || null;
      return { checked: true, payload };
    } catch (err) {
      console.error('Shared.hot data views payload capture failed', err);
      return { checked: true, payload: null };
    }
  };

  const mergeCapturedDataViewsIntoPayload = (nextPayload, dataViewsCapture) => {
    if(!nextPayload || typeof nextPayload !== 'object' || !dataViewsCapture?.checked){
      return nextPayload;
    }
    const dataViewsPayload = dataViewsCapture.payload;
    const includeDataViews = !!(dataViewsPayload
      && Array.isArray(dataViewsPayload.views)
      && (dataViewsPayload.views.length > 1 || dataViewsPayload.views.some(view=>view.id==='raw' && view.readOnly===true)));
    if(!includeDataViews){
      delete nextPayload.dataViews;
      delete nextPayload.activeDataViewId;
      return nextPayload;
    }
    nextPayload.dataViews = dataViewsPayload;
    nextPayload.activeDataViewId = dataViewsPayload.activeViewId || null;
    const rawData = Shared.dataViewPersistence?.resolveRawDataForPersistence?.(dataViewsPayload, nextPayload.data);
    if(Array.isArray(rawData)){
      nextPayload.data = rawData.map(row => Array.isArray(row) ? row.slice() : []);
    }
    return nextPayload;
  };

  // Component bootstrap seeds (header defaults) are system-originated table mutations.
  // They must never patch persisted tab payloads, especially during duplicate/rebind flows.
  const SESSION_PAYLOAD_SYNC_SUPPRESSED_SOURCES = new Set([
    'linked-dataset-history',
    'box-default-header-seed',
    'heatmap-default-header-seed',
    'hist-default-header-seed',
    'pca-init',
    'pca-empty-defaults',
    'pca-label-row',
    'pca-loadData',
    'pie-default-header-seed',
    'roc-default-header-seed',
    'scatter-header-init',
    'venn-default-header-seed'
  ]);

  const SYSTEM_TABLE_MUTATION_SOURCE_RE = /(^|[-_])(grouped-header-(load|normalize)|header-(init|load|normalize)|3d-header-normalize|default-header-seed|empty-defaults|label-row|metadata|payload-load|workspace-baseline-reset|payload-grouped-(names|sample-labels)-restore)([-_]|$)/i;
  const TITLE_AXIS_INLINE_SOURCE_RE = /(^|[-_])axis-inline(?:-(draft|edit|cancel))?($|[-_])/i;

  const isSessionPayloadSyncSuppressedSource = (source) => {
    const normalized = typeof source === 'string' ? source.trim() : '';
    return !!normalized && (
      SESSION_PAYLOAD_SYNC_SUPPRESSED_SOURCES.has(normalized)
      || SYSTEM_TABLE_MUTATION_SOURCE_RE.test(normalized)
    );
  };

  const isSessionPayloadSyncSuppressedInstance = (meta = {}) => {
    const instance = meta?.hotInstance || meta?.instance || null;
    const flag = instance?.__graphitixSuppressPayloadSync;
    return flag === true || (Number.isFinite(Number(flag)) && Number(flag) > 0);
  };

  const setTablePayloadSyncSuppressed = (instance, enabled) => {
    if(!instance || typeof instance !== 'object'){
      return false;
    }
    const current = Number(instance.__graphitixSuppressPayloadSync) || 0;
    if(enabled){
      instance.__graphitixSuppressPayloadSync = current + 1;
      return true;
    }
    if(current > 1){
      instance.__graphitixSuppressPayloadSync = current - 1;
      return true;
    }
    delete instance.__graphitixSuppressPayloadSync;
    return current > 0;
  };

  const normalizeSuppressionTargets = (targets) => {
    if(!targets){
      return [];
    }
    const list = Array.isArray(targets) ? targets : [targets];
    const seen = new Set();
    return list.filter(target => {
      if(!target || typeof target !== 'object' || seen.has(target)){
        return false;
      }
      seen.add(target);
      return true;
    });
  };

  const withTablePayloadSyncSuppressed = (targets, callback) => {
    const instances = normalizeSuppressionTargets(targets);
    instances.forEach(instance => setTablePayloadSyncSuppressed(instance, true));
    try{
      return typeof callback === 'function' ? callback() : undefined;
    }finally{
      instances.forEach(instance => setTablePayloadSyncSuppressed(instance, false));
    }
  };

  const isUndoSuppressedSource = (source) => {
    const normalized = typeof source === 'string' ? source.trim() : '';
    return !!normalized && (
      isSessionPayloadSyncSuppressedSource(normalized)
      || normalized === 'loadData'
      || TITLE_AXIS_INLINE_SOURCE_RE.test(normalized)
    );
  };

  const payloadDataMatchesChanges = (payload, changes) => {
    if (!payload || !Array.isArray(payload.data) || !Array.isArray(changes)) {
      return false;
    }
    return changes.every(change => {
      const row = payload.data[change.row];
      return Array.isArray(row) && row[change.col] === change.value;
    });
  };

  // Source geometry and identities belong to the same committed owner.
  // Never publish them from a detached editor or an active derived view.
  const independentRawOwner = (tab, table) => {
    if (!tab || tab.datasetId || !table || hotNS.getOwnedTable(tab) !== table
      || table.__dataViewsReadOnly) return false;
    const manager = attachedDataViewsManager(table);
    return (manager ? manager.getAnalysisViewId() : (tab.payload?.activeDataViewId || 'raw')) === 'raw';
  };
  const independentSourceOwner = (tab, table) => independentRawOwner(tab,table)
    && Shared.linkedDatasets?.sourceAxes?.supportsIndependent(tab.type,tab.payload);

  // Resolve the registered owner, never the active tab or grid positions.
  // Linked computed primary views may prove their source mapping; unrelated
  // derived views and detached or not-yet-committed editors may not.
  const readTableSourceEvidence = (table, matrix, schema = null) => {
    const owner = resolveTabById(table?.__workspaceTabId);
    const axes = Shared.linkedDatasets?.sourceAxes;
    if (!axes?.supportsIndependent(owner?.type, owner?.payload)
      || hotNS.getOwnedTable(owner) !== table || !owner.payload
      || isOwnerProjectionMutationActive(getOwnerProjectionTransaction(owner), table)) return null;
    const manager = attachedDataViewsManager(table);
    if ((manager ? manager.getAnalysisViewId() : (owner.payload.activeDataViewId || 'raw')) !== 'raw') return null;
    const binding = owner.datasetId ? owner.dataBindings?.[0] : null;
    const record = owner.datasetId ? global.Main.session.linkedDatasetStore?.get(owner.datasetId) : null;
    if (owner.datasetId && (!binding || !record)) return null;
    if (table.__dataViewsReadOnly && !binding?.computed) return null;
    if (schema) {
      const declared = owner.payload.config?.inputData;
      if (!declared || JSON.stringify(Shared.summaryData.createSourceReader(declared).schema)
        !== JSON.stringify(schema)) return null;
    }
    return axes.resolveProjection(owner.payload, matrix, binding, record);
  };

  const sourceMutationForTable = (tab, meta) => {
    if (!independentSourceOwner(tab, meta.hotInstance)) return null;
    if (meta.sourceAxesRestore) return { kind: 'restore', ...meta.sourceAxesRestore };
    if (meta.replaceSource === true) return { kind: 'replace' };
    return { kind: 'edit', structure: meta.sourceStructure };
  };

  const captureSourceHistoryGeometry = table => {
    const owner = resolveTabById(table?.__workspaceTabId);
    if (!Array.isArray(owner?.payload?.data)) return null;
    // A raw source can own exact row widths without XY axis identities.
    // Editor capacity is independent of the matrix accepted by the owner.
    if (!independentSourceOwner(owner, table)) {
      if (!independentRawOwner(owner,table) || table.getSummarySourceSchema?.()) return null;
      return { rowLengths: owner.payload.data.map(row => row.length) };
    }
    const axes = Shared.linkedDatasets.sourceAxes;
    return Object.freeze({
      axes: axes.readIndependent(owner.payload) || Object.freeze({ version: 1, ...axes.normalize(owner.payload.data) }),
      rowLengths: Object.freeze(owner.payload.data.map(row=>row.length))
    });
  };

  // The direct publisher and component-adapter fallback have the same
  // source-cell semantics. Only addressed rows are copied and extended.
  const patchCanonicalSourceCells = (matrix, changes) => {
    const data = Array.isArray(matrix) ? matrix.slice() : [];
    const clonedRows = new Set();
    for(const {row, col, value} of changes){
      while(data.length <= row) data.push([]);
      if(!clonedRows.has(row)){
        data[row] = Array.isArray(data[row]) ? data[row].slice() : [];
        clonedRows.add(row);
      }
      while(data[row].length <= col) data[row].push('');
      data[row][col] = value;
    }
    return data;
  };

  // Source and editor extents are independent. Retain the accepted sparse
  // source transition, including actual cell types and changed physical axes.
  const captureCanonicalCellHistory = (before, after, changes, range, includeGeometry = false) => {
    if(!Array.isArray(before?.data) || !Array.isArray(after?.data)) return null;
    const rows = new Map();
    if(range){
      // Rectangular clipboard history retains row slices, not one object per
      // cell. The same replay validator handles both forms of the receipt.
      const {startRow,startCol,rowCount,columnCount} = range;
      for(let row=startRow; row<startRow+rowCount; row++){
        const oldRow = before.data[row] || [], newRow = after.data[row] || [];
        rows.set(row,{row,before:oldRow.length,after:newRow.length,
          range:{startCol,before:oldRow.slice(startCol,startCol+columnCount),
            after:newRow.slice(startCol,startCol+columnCount)}});
      }
    }else for(const {row,col} of changes){
      let entry = rows.get(row);
      if(!entry){
        entry = {row,before:before.data[row]?.length || 0,
          after:after.data[row]?.length || 0,cells:new Map()};
        rows.set(row,entry);
      }
      entry.cells.set(col,{col,before:before.data[row]?.[col],after:after.data[row]?.[col]});
    }
    if(includeGeometry){
      for(let row=0; row<Math.max(before.data.length,after.data.length); row++){
        const previous = before.data[row]?.length || 0, next = after.data[row]?.length || 0;
        if(previous !== next && !rows.has(row)) rows.set(row,{row,before:previous,after:next,cells:new Map()});
      }
    }
    const axesApi = Shared.linkedDatasets?.sourceAxes;
    const afterAxes = after.sourceAxes;
    const beforeAxes = before.sourceAxes || (afterAxes && axesApi
      ? {version:1,...axesApi.normalize(before.data),sourceId:afterAxes.sourceId,revision:afterAxes.revision}
      : null);
    const axesChanged = beforeAxes && afterAxes && (
      Shared.linkedDatasets.sourceAxisChanged(beforeAxes,afterAxes,'row')
      || Shared.linkedDatasets.sourceAxisChanged(beforeAxes,afterAxes,'column'));
    return {beforeCount:before.data.length,afterCount:after.data.length,rows,
      ...(axesChanged ? {beforeAxes,afterAxes} : {})};
  };
  const sameCanonicalCell = (left,right) => Object.is(left,right)
    || (left !== null && right !== null && typeof left === 'object' && typeof right === 'object'
      && JSON.stringify(left) === JSON.stringify(right));
  const historyCellCount = range => Math.max(range.before.length,range.after.length);
  function* canonicalHistoryCells(entry){
    if(entry.cells){ yield* entry.cells.values(); return; }
    const range = entry.range;
    for(let i=0; i<historyCellCount(range); i++){
      yield {col:range.startCol+i,before:range.before[i],after:range.after[i]};
    }
  }
  const canonicalHistoryHasCell = (entry,col) => entry.cells ? entry.cells.has(col)
    : col >= entry.range.startCol && col < entry.range.startCol+historyCellCount(entry.range);
  const prepareCanonicalCellReplay = (payload, receipt, direction) => {
    if(!receipt || !Array.isArray(payload?.data)) return null;
    const undo = direction === 'undo';
    const from = undo ? 'after' : 'before';
    const to = undo ? 'before' : 'after';
    const data = payload.data;
    const expectedCount = undo ? receipt.afterCount : receipt.beforeCount;
    const count = undo ? receipt.beforeCount : receipt.afterCount;
    if(data.length !== expectedCount) return null;
    const expectedAxes = undo ? receipt.afterAxes : receipt.beforeAxes;
    const axes = undo ? receipt.beforeAxes : receipt.afterAxes;
    if(expectedAxes && (!payload.sourceAxes || payload.sourceAxes.sourceId !== expectedAxes.sourceId
      || Shared.linkedDatasets.sourceAxisChanged(payload.sourceAxes,expectedAxes,'row')
      || Shared.linkedDatasets.sourceAxisChanged(payload.sourceAxes,expectedAxes,'column'))) return null;
    // Refuse conflicting endpoints before any live editor mutation.
    const next = data.slice(0,count);
    while(next.length < count) next.push([]);
    for(const entry of receipt.rows.values()){
      const current = data[entry.row] || [];
      if(current.length !== entry[from]) return null;
      for(const cell of canonicalHistoryCells(entry)){
        if(!sameCanonicalCell(current[cell.col],cell[from])) return null;
      }
      for(let col=entry[to]; col<current.length; col++){
        if(!canonicalHistoryHasCell(entry,col) && current[col] !== '') return null;
      }
      if(entry.row >= count) continue;
      const row = current.slice(0,entry[to]);
      while(row.length < entry[to]) row.push('');
      for(const cell of canonicalHistoryCells(entry)){
        if(cell.col < entry[to]) row[cell.col] = cell[to];
      }
      next[entry.row] = row;
    }
    for(let row=count; row<data.length; row++){
      if(!receipt.rows.has(row) && data[row].some(value=>value !== '')) return null;
    }
    return {matrix:next,axes};
  };
  const mergeCanonicalCellHistory = (first,second) => {
    if(!first || !second) return null;
    const rows = new Map(first.rows);
    for(const [row,entry] of second.rows){
      const prior = rows.get(row);
      if(!prior){ rows.set(row,entry); continue; }
      const cells = new Map(prior.cells);
      for(const [col,cell] of entry.cells){
        const previous = cells.get(col);
        cells.set(col,previous ? {...previous,after:cell.after} : cell);
      }
      rows.set(row,{row,before:prior.before,after:entry.after,cells});
    }
    return {beforeCount:first.beforeCount,afterCount:second.afterCount,rows,
      beforeAxes:first.beforeAxes || second.beforeAxes,afterAxes:second.afterAxes || first.afterAxes};
  };
  const composeEditorExtents = (first,second) => {
    if(!first || !second) return first || second || null;
    const rows = new Map(first.rows.map(entry=>[entry.row,entry]));
    for(const entry of second.rows){
      const previous = rows.get(entry.row);
      rows.set(entry.row,previous ? {row:entry.row,before:previous.before,after:entry.after} : entry);
    }
    return {before:first.before,after:second.after,rows:[...rows.values()].filter(entry=>entry.before!==entry.after)};
  };

  const prepareLinkedEditorPublication = (owner, table, editor, payload, meta = {}) => {
    if(!editor?.isCurrent()) return null;
    const manager = attachedDataViewsManager(table);
    const fields = {data:payload.data,exclusions:payload.exclusions || null,filters:payload.filters || null};
    if(meta.sourceProjection && payload.dataViews){
      const raw=payload.dataViews.views.find(view=>view.id==='raw');
      if(raw?.readOnly===true) fields.title=raw.title;
    }
    const views = manager && (meta.sourceProjection
      ? manager.prepareLinkedPrimaryUpdate(fields,{invalidateDescendants:meta.computationChanged===true})
      : manager.prepareActiveSourceUpdate(fields));
    if(manager && (!views || !views.isCurrent())) return null;
    const graph = views?.serialize({includeData:true});
    const analysisId = graph && Shared.dataViewPersistence.resolveAnalysisViewId(graph.views,graph.activeViewId);
    const analysis = analysisId && graph.views.find(view=>view.id===analysisId);
    const editorPayload = analysis && analysis.id !== 'raw' ? {...payload,data:analysis.data} : payload;
    if(!editor.admitLinkedSource(editorPayload,meta.sourceProjection || meta.restoreMetadata)) return null;
    return {
      payload:views ? mergeCapturedDataViewsIntoPayload(payload,{checked:true,payload:graph}) : payload,
      isCurrent:()=>editor.isCurrent() && (!views || views.isCurrent()),
      installViews(){
        return !views || views.publish({deferNotifications:true});
      },
      publish(){
        if(getOwnerProjectionTransaction(owner)) interruptOwnerProjectionTransactionForUserMutation(owner, {
          reason:meta.reason,source:meta.source || null
        });
        if(meta.affectsAnalysis !== false) releaseOwnerTabRestoreSuppression(owner,meta.reason);
        withTablePayloadSyncSuppressed(table,()=>{
          editor.publish();
          if(meta.restoreMetadata){
            table.applyExclusions?.(analysis?.exclusions ?? payload.exclusions,{silent:true,source:'linked-dataset-history'});
            table.applyFilters?.(analysis?.filters ?? payload.filters,{schedule:false,reason:'linked-dataset-history'});
            if(meta.tableUi) hotNS.applyHotUiState(table,meta.tableUi,{tabId:owner.id,reason:'linked-dataset-history'});
          }
        });
      },
      notify(){
        withTablePayloadSyncSuppressed(table,()=>views?.notify());
      }
    };
  };

  const syncOwnerTabPayloadDataChanges = (changes, reason, meta = {}) => {
    if(meta.hotInstance?.__destroyed === true) return false;
    const normalizedChanges = Array.isArray(changes)
      ? changes.filter(change => change
          && Number.isInteger(change.row)
          && Number.isInteger(change.col)
          && change.row >= 0
          && change.col >= 0)
      : [];
    if (!normalizedChanges.length) {
      return false;
    }
    const effectiveReason = reason || 'table-data-change';
    if (isSessionPayloadSyncSuppressedSource(meta.source) || isSessionPayloadSyncSuppressedInstance(meta)) {
      hotDebug('Debug: Shared.hot owner-tab payload sync suppressed for system table mutation', {
        reason: effectiveReason,
        source: meta.source || null,
        changeCount: normalizedChanges.length,
        instanceTabId: meta?.hotInstance?.__workspaceTabId || meta?.hotInstance?.__graphitixTabId || null,
        instanceSuppressed: isSessionPayloadSyncSuppressedInstance(meta)
      });
      return false;
    }
    const { session, tab } = resolveTableOwnerSessionAndTab({ ...meta, reason: effectiveReason });
    if (!tab || !tab.type) {
      hotDebug('Debug: Shared.hot owner-tab payload sync skipped', {
        reason: effectiveReason,
        source: meta.source || null,
        hasTab: !!tab,
        changeCount: normalizedChanges.length
      });
      return false;
    }
    const suppliedOwnerProjectionTransaction = getSuppliedOwnerProjectionTransaction(meta);
    if(suppliedOwnerProjectionTransaction
      && !hotNS.isOwnerProjectionTransactionCurrent(suppliedOwnerProjectionTransaction)){
      return false;
    }
    const preparedEditor = meta.preparedEditor;
    if(preparedEditor && (hotNS.getOwnedTable(tab) !== meta.hotInstance
      || !preparedEditor.isCurrent())) return false;
    if(tab.datasetId && !preparedEditor && session.isLinkedTableSource?.(meta.hotInstance)) return false;
    const ownerProjectionTransaction = getOwnerProjectionTransaction(tab);
    if(ownerProjectionTransaction){
      if(isOwnerProjectionMutationActive(ownerProjectionTransaction, meta.hotInstance || null)
        || isMatchingOwnerProjectionCommit(ownerProjectionTransaction, meta)){
        return false;
      }
      // The visible table is a projection, but a live user mutation is canonical.
      // It supersedes the still-pending import/projection transaction so the edit is
      // committed immediately and its graph draw is not deferred behind stale work.
      if(!preparedEditor) interruptOwnerProjectionTransactionForUserMutation(tab, {
        reason: effectiveReason,
        source: meta.source || null
      });
    }
    // Only graph-relevant edits release restore suppression. Title-only edits in
    // data-empty columns remain durable table changes without invalidating the plot.
    if(!preparedEditor && meta.affectsAnalysis !== false){
      releaseOwnerTabRestoreSuppression(tab, effectiveReason);
    }
    if (typeof session?.updateTabPayload !== 'function') {
      return markTabUserModifiedForOwner(tab, effectiveReason, {
        source: meta.source || null,
        affectsPayload: true
      });
    }
    if(preparedEditor && tab.datasetId){
      const result = session.commitLinkedSourceMutation(meta.hotInstance, {
        changes:normalizedChanges, source:meta.source, matrix:preparedEditor.matrix,
        clipboardCut:meta.policy?.clipboardCut,
        prepareOrigin:(payload,context)=>prepareLinkedEditorPublication(tab,meta.hotInstance,preparedEditor,payload,{
          reason:effectiveReason,source:meta.source,affectsAnalysis:meta.affectsAnalysis,...context
        })
      });
      if(result?.clipboardCut && meta.policy) meta.policy.linkedCut = result.clipboardCut;
      return result === true || result?.changed === true;
    }
    if(!preparedEditor && meta.hotInstance?.getSummarySourceSchema?.()){
      return syncOwnerTabPayloadFullData(meta.hotInstance.getSourceData(), effectiveReason, { ...meta, summaryChanges: normalizedChanges });
    }
    const component = resolveComponentForTab(tab);
    const previousPayload = tab.payload;
    const replay = meta.policy?.cellReplay;
    const rawOwner = independentRawOwner(tab,meta.hotInstance)
      && tableHistorySchema(meta.hotInstance) === 'raw:raw';
    const captureHistory = (rawOwner || preparedEditor?.typed) && meta.policy && !meta.policy.direction
      && meta.policy.captureCellHistory !== false;
    const dataViewsCapture = preparedEditor ? null : captureAttachedDataViewsPayload(meta.hotInstance || null,
      replay ? {sourceMatrix:replay.matrix} : {});
    let preparedViews = null;
    const finishPayload = payload => {
      if(replay) payload.data = replay.matrix;
      if(preparedEditor){
        const manager = attachedDataViewsManager(meta.hotInstance);
        if(!manager) return payload;
        const matrix = preparedEditor.typed ? payload.data : replay?.matrix ?? (rawOwner
          && Shared.dataViewPersistence.sameRawValues(payload.data, preparedEditor.matrix)
          ? payload.data : preparedEditor.matrix);
        preparedViews = manager.prepareActiveSourceUpdate({
          data: matrix, exclusions: meta.hotInstance.exportExclusions?.() || null,
          filters: meta.hotInstance.exportFilters?.() || null
        });
        if(!preparedViews || !preparedViews.isCurrent()) throw new Error('Cannot prepare current Raw DataViews source.');
        return mergeCapturedDataViewsIntoPayload(payload, {checked:true,payload:preparedViews.serialize({includeData:true})});
      }
      return mergeCapturedDataViewsIntoPayload(payload,dataViewsCapture);
    };
    const installAcceptedOwner = preparedEditor ? () => {
      preparedViews?.publish({deferNotifications:true});
    } : undefined;
    const projectAcceptedOwner = preparedEditor ? () => {
      if(ownerProjectionTransaction) interruptOwnerProjectionTransactionForUserMutation(tab, {
        reason: effectiveReason, source: meta.source || null
      });
      if(meta.affectsAnalysis !== false) releaseOwnerTabRestoreSuppression(tab, effectiveReason);
      preparedEditor.publish();
    } : undefined;
    const sourceMutation = sourceMutationForTable(tab,replay?.axes
      ? {...meta,sourceAxesRestore:{axes:replay.axes}} : meta);
    const captureAccepted = changed => {
      if(changed && captureHistory){
        meta.policy.cellHistory = captureCanonicalCellHistory(previousPayload,tab.payload,normalizedChanges,
          meta.policy.compactRange,preparedEditor?.typed);
        if(!meta.policy.compactRange) meta.policy.editorExtent = preparedEditor?.captureExtent() || null;
      }
      if(changed) preparedViews?.notify();
      return changed;
    };
    if(preparedEditor?.typed){
      let candidate;
      try {
        const {schema,matrix} = preparedEditor.summarySource(replay?.matrix.length);
        if(replay && !Shared.dataViewPersistence.sameRawMatrix(replay.matrix,matrix)) return false;
        candidate = finishPayload(Shared.summaryData.withEditorSourcePayload(previousPayload,schema,matrix));
      }catch(error){ console.error('Shared.hot typed source preparation failed',error); return false; }
      return captureAccepted(session.commitTabPayload(tab,candidate,{
        reason:effectiveReason,origin:'user',renderEquivalent:meta.affectsAnalysis === false,
        statsSourceChanged:meta.affectsAnalysis !== false,sourceMutation,installAcceptedOwner,projectAcceptedOwner,
        tableSource:{table:meta.hotInstance,source:meta.source,policy:meta.policy}
      }));
    }
    if (typeof component?.applyTablePayloadChanges !== 'function' && typeof session?.commitTabPayload === 'function') {
      const currentPayload = tab.payload && typeof tab.payload === 'object'
        ? tab.payload
        : createPayloadForTab(tab);
      const nextPayload = {
        ...(currentPayload || {}),
        data: patchCanonicalSourceCells(currentPayload?.data, normalizedChanges)
      };
      let candidate;
      try { candidate = finishPayload(nextPayload); }
      catch(error){ console.error('Shared.hot source preparation failed', error); return false; }
      return captureAccepted(session.commitTabPayload(tab, candidate, {
        reason: effectiveReason,
        origin: 'user',
        renderEquivalent: meta.affectsAnalysis === false,
        statsSourceChanged: meta.affectsAnalysis !== false,
        sourceMutation, installAcceptedOwner, projectAcceptedOwner,
        tableSource: { table: meta.hotInstance, source: meta.source, policy: meta.policy }
      }));
    }
    const updated = session.updateTabPayload(tab, draft => {
      const nextPayload = draft && typeof draft === 'object'
        ? draft
        : createPayloadForTab(tab);
      if (typeof component?.applyTablePayloadChanges === 'function') {
        try {
          const result = component.applyTablePayloadChanges(nextPayload, normalizedChanges, {
            tab,
            reason: effectiveReason,
            hotInstance: meta.hotInstance || null,
            source: meta.source || null
          });
          if (result && typeof result === 'object') {
            return finishPayload(result);
          }
        } catch (err) {
          if(preparedEditor) throw err;
          console.error('Shared.hot component table payload hook failed', {
            tabId: tab.id || null,
            type: tab.type || null,
            reason: effectiveReason,
            err
          });
        }
      }
      nextPayload.data = patchCanonicalSourceCells(nextPayload.data, normalizedChanges);
      return finishPayload(nextPayload);
    }, {
      reason: effectiveReason,
      origin: 'user',
      renderEquivalent: meta.affectsAnalysis === false,
      statsSourceChanged: meta.affectsAnalysis !== false,
      sourceMutation, installAcceptedOwner, projectAcceptedOwner,
      tableSource: { table: meta.hotInstance, source: meta.source, policy: meta.policy }
    });
    if (!updated) {
      if(preparedEditor) return false;
      if (payloadDataMatchesChanges(tab.payload, normalizedChanges)) {
        return markTabUserModifiedForOwner(tab, effectiveReason, {
          source: meta.source || null,
          affectsPayload: false
        });
      }
      return markTabUserModifiedForOwner(tab, effectiveReason, {
        source: meta.source || null,
        affectsPayload: true
      });
    }
    return captureAccepted(true);
  };

  const syncOwnerTabPayloadFullData = (matrix, reason, meta = {}) => {
    if(meta.hotInstance?.__destroyed === true || !Array.isArray(matrix) || isSessionPayloadSyncSuppressedSource(meta.source) || isSessionPayloadSyncSuppressedInstance(meta)){
      return false;
    }
    const effectiveReason = reason || 'table-data-replace';
    const { session, tab } = resolveTableOwnerSessionAndTab({ ...meta, reason: effectiveReason });
    if(!tab?.type || typeof session?.commitTabPayload !== 'function'){
      return false;
    }
    if(tab.datasetId && session.isLinkedTableSource?.(meta.hotInstance)) return false;
    const suppliedOwnerProjectionTransaction = getSuppliedOwnerProjectionTransaction(meta);
    if(suppliedOwnerProjectionTransaction
      && !hotNS.isOwnerProjectionTransactionCurrent(suppliedOwnerProjectionTransaction)){
      return false;
    }
    const ownerProjectionTransaction = getOwnerProjectionTransaction(tab);
    if(ownerProjectionTransaction){
      if(isOwnerProjectionMutationActive(ownerProjectionTransaction, meta.hotInstance || null)){
        return false;
      }
      if(!isMatchingOwnerProjectionCommit(ownerProjectionTransaction, meta)){
        interruptOwnerProjectionTransactionForUserMutation(tab, {
          reason: effectiveReason,
          source: meta.source || null
        });
      }
    }
    if(meta.affectsAnalysis !== false){
      releaseOwnerTabRestoreSuppression(tab, effectiveReason);
    }
    const component = resolveComponentForTab(tab);
    const summarySchema = meta.hotInstance?.getSummarySourceSchema?.();
    const projection = isMatchingOwnerProjectionCommit(ownerProjectionTransaction, meta)
      ? ownerProjectionTransaction : null;
    const pendingLoad = projection?.pendingLoad;
    const replacementSource = meta.replacementSource || pendingLoad?.replacementSource;
    const restoreGeometry = meta.sourceAxesRestore;
    const currentPayload = tab.payload && typeof tab.payload === 'object'
      ? tab.payload
      : createPayloadForTab(tab);
    let nextPayload = summarySchema
      ? Shared.summaryData.withEditorSourcePayload(currentPayload,
        summarySchema, meta.hotInstance.getSummarySourcePayload().matrix)
      : { ...(currentPayload || {}), data: matrix.map(row => Array.isArray(row) ? row.slice() : []) };
    const ordinaryStructure = !summarySchema && meta.sourceStructure
      && independentRawOwner(tab,meta.hotInstance) && !independentSourceOwner(tab,meta.hotInstance);
    if(!summarySchema && independentRawOwner(tab,meta.hotInstance) && Array.isArray(currentPayload?.data)){
      const geometry = Shared.linkedDatasets.sourceGeometry;
      if(restoreGeometry?.rowLengths){
        nextPayload.data = geometry.projectHistory(nextPayload.data, restoreGeometry.rowLengths);
      }else if(Array.isArray(replacementSource)){
        nextPayload.data = geometry.projectCapture(replacementSource, nextPayload.data);
      }else if(ordinaryStructure){
        nextPayload.data = geometry.projectStructure(currentPayload.data, nextPayload.data, meta.sourceStructure);
      }
    }
    if(!summarySchema && typeof component?.applyTablePayloadData === 'function'){
      const applied = component.applyTablePayloadData(nextPayload, nextPayload.data, {
        tab,
        reason: effectiveReason,
        hotInstance: meta.hotInstance || null,
        source: meta.source || null
      });
      if(applied && typeof applied === 'object'){
        nextPayload = applied;
      }
    }
    const dataViewsCapture = captureAttachedDataViewsPayload(meta.hotInstance || null,
      !summarySchema && (restoreGeometry?.rowLengths || replacementSource || ordinaryStructure)
        ? {sourceMatrix:nextPayload.data} : {});
    mergeCapturedDataViewsIntoPayload(nextPayload, dataViewsCapture);
    const liveExclusions = meta.hotInstance?.exportExclusions?.();
    if(liveExclusions && typeof liveExclusions === 'object'){
      nextPayload.exclusions = liveExclusions;
    }
    const liveFilters = meta.hotInstance?.exportFilters?.();
    if(liveFilters && typeof liveFilters === 'object'){
      nextPayload.filters = liveFilters;
    }
    if(typeof meta.updatePayload === 'function'){
      nextPayload = meta.updatePayload(nextPayload, tab) || nextPayload;
    }
    // Structural reorder publication includes the final grid UI snapshot
    // before notifying dirty-state observers. Other callers retain their
    // existing capture policy.
    const uiChanged = meta.captureTableUi === true && captureOwnerTableUiState(tab, meta.hotInstance);
    const changed = session.commitTabPayload(tab, nextPayload, {
      reason: effectiveReason,
      origin: 'user',
      statsSourceChanged: meta.affectsAnalysis !== false,
      sourceMutation: sourceMutationForTable(tab, pendingLoad ? { ...meta, replaceSource: true } : meta),
      tableSource: { table: meta.hotInstance, source: meta.source, policy: pendingLoad?.command.policy || meta.policy }
    });
    if(pendingLoad && changed && !tab.datasetId && ownerProjectionTransaction.hotInstance === meta.hotInstance){
      pendingLoad.target = tableHistoryTarget(meta.hotInstance);
      pendingLoad.command.axesAfter = captureSourceHistoryGeometry(meta.hotInstance);
    }
    if(uiChanged && !changed){
      markTabUserModifiedForOwner(tab, effectiveReason, {
        affectsPayload: false, source: meta.source, captureCanonical: false
      });
    }
    return changed || uiChanged;
  };

  const syncActiveTabPayloadDataChanges = (changes, reason, meta = {}) => {
    hotDebug('Debug: Shared.hot active-table payload sync routed to owner tab', {
      reason: reason || 'table-data-change',
      source: meta?.source || null,
      explicitTabId: meta?.tabId || meta?.workspaceTabId || null,
      instanceTabId: meta?.hotInstance?.__workspaceTabId || meta?.hotInstance?.__graphitixTabId || null
    });
    return syncOwnerTabPayloadDataChanges(changes, reason, meta);
  };

  const normalizeOwnerExclusionState = state => {
    const rows = Array.isArray(state?.rows) ? state.rows : [];
    const cols = Array.isArray(state?.cols) ? state.cols : [];
    const cells = Array.isArray(state?.cells) ? state.cells : [];
    const normalizeIndex = value => {
      const number = Number(value);
      return Number.isInteger(number) && number >= 0 ? number : null;
    };
    return {
      rows: Array.from(new Set(rows.map(normalizeIndex).filter(value => value !== null))).sort((a, b) => a - b),
      cols: Array.from(new Set(cols.map(normalizeIndex).filter(value => value !== null))).sort((a, b) => a - b),
      cells: Array.from(new Set(cells.map(pair => {
        const row = normalizeIndex(pair?.row ?? pair?.[0]);
        const col = normalizeIndex(pair?.col ?? pair?.[1]);
        return row === null || col === null ? null : `${row}:${col}`;
      }).filter(Boolean))).map(key => key.split(':').map(Number)).sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]))
    };
  };

  // A raw exclusion edit changes scientific input even without a matrix
  // edit. Prepare the owner-local DataViews endpoint before the controller
  // changes its mask. Non-Raw views retain their existing view-local path.
  const admitRawOwnerExclusions = (hotInstance, exclusions, install, scope, source) => {
    if(isSessionPayloadSyncSuppressedSource(source) || isSessionPayloadSyncSuppressedInstance({hotInstance})) return null;
    const reason = 'table-exclusions-' + scope;
    const {session,tab} = resolveTableOwnerSessionAndTab({hotInstance,reason,source});
    if(!tab || !session?.commitTabPayload) return null;
    const manager = attachedDataViewsManager(hotInstance);
    if(manager?.getAnalysisViewId?.() !== 'raw' || !manager.prepareActiveSourceUpdate || getOwnerProjectionTransaction(tab)){
      return session.hasGroupedReductionDependents?.(tab) ? false : null;
    }
    const normalized = normalizeOwnerExclusionState(exclusions);
    const views = manager.prepareActiveSourceUpdate({exclusions:normalized});
    if(!views?.isCurrent()) return false;
    const graph = views.serialize({includeData:true});
    const candidate = mergeCapturedDataViewsIntoPayload({...tab.payload,exclusions:normalized},
      {checked:true,payload:graph});
    const accepted = session.commitTabPayload(tab,candidate,{
      reason,origin:'user',statsSourceChanged:true,scientificSettings:true,
      installAcceptedOwner(){
        views.publish({deferNotifications:true});
        install();
      }
    });
    if(accepted){
      releaseOwnerTabRestoreSuppression(tab,reason);
      withTablePayloadSyncSuppressed(hotInstance,()=>views.notify());
    }
    return accepted;
  };

  const syncOwnerTabPayloadExclusions = (hotInstance, exclusions, reason, meta = {}) => {
    if (isSessionPayloadSyncSuppressedSource(meta.source) || isSessionPayloadSyncSuppressedInstance({ hotInstance })) {
      return false;
    }
    const effectiveReason = reason || 'table-exclusions-change';
    const normalized = normalizeOwnerExclusionState(exclusions);
    const { session, tab } = resolveTableOwnerSessionAndTab({
      ...meta,
      hotInstance,
      reason: effectiveReason
    });
    if (!tab || !tab.type || typeof session?.updateTabPayload !== 'function') {
      return false;
    }
    const ownerProjectionTransaction = getOwnerProjectionTransaction(tab);
    if(ownerProjectionTransaction){
      if(isOwnerProjectionMutationActive(ownerProjectionTransaction, hotInstance)){
        return false;
      }
      interruptOwnerProjectionTransactionForUserMutation(tab, {
        reason: effectiveReason,
        source: meta.source || null
      });
    }
    releaseOwnerTabRestoreSuppression(tab, effectiveReason);
    return session.updateTabPayload(tab, draft => {
      const nextPayload = draft && typeof draft === 'object'
        ? draft
        : createPayloadForTab(tab);
      nextPayload.exclusions = normalized;
      const dataViewsCapture = captureAttachedDataViewsPayload(hotInstance, { exclusions: normalized });
      mergeCapturedDataViewsIntoPayload(nextPayload, dataViewsCapture);
      return nextPayload;
    }, {
      reason: effectiveReason,
      origin: 'user',
      statsSourceChanged: true
    });
  };

  const EXCLUSION_SCOPES = Object.freeze({
    CELL: 'cell',
    ROW: 'row',
    COLUMN: 'column'
  });

  const noop = ()=>{};
  const isSharedDebugEnabled = ()=>{
    try{
      return typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled();
    }catch(err){
      return false;
    }
  };
  const hotDebug = (message, payload)=>{
    if(!isSharedDebugEnabled()){
      return;
    }
    if(typeof payload === 'undefined'){
      console.debug(message);
    }else{
      console.debug(message, payload);
    }
  };
  // Paste tracing is deliberately transient. It records phase timings, not
  // clipboard contents, DOM nodes, sessions, or AG Grid objects. It is opt-in
  // so diagnostics never add work or console noise to the normal paste path.
  const pasteTraceHistory = hotNS.__pasteTraceHistory = Array.isArray(hotNS.__pasteTraceHistory)
    ? hotNS.__pasteTraceHistory
    : [];
  hotNS.__pasteTraceEnabled = hotNS.__pasteTraceEnabled === true;
  const isPasteTraceEnabled = () => hotNS.__pasteTraceEnabled === true;
  hotNS.isPasteTraceEnabled = isPasteTraceEnabled;
  hotNS.setPasteTraceEnabled = enabled => {
    hotNS.__pasteTraceEnabled = enabled === true;
    if(!hotNS.__pasteTraceEnabled){
      pasteTraceHistory.length = 0;
    }
    return hotNS.__pasteTraceEnabled;
  };
  hotNS.__pasteTraceSeq = Number.isInteger(hotNS.__pasteTraceSeq) ? hotNS.__pasteTraceSeq : 0;
  const pasteTraceNow = () => (global.performance && typeof global.performance.now === 'function')
    ? global.performance.now()
    : Date.now();
  const pasteTraceNumber = value => Number(Number(value || 0).toFixed(3));
  const pasteTraceComponent = instance => String(
    instance?.__componentType
    || instance?.__graphitixComponentType
    || instance?.__hotComponentType
    || ''
  ).trim() || null;
  const pasteTraceTabId = instance => normalizeOwnerTabId(
    instance?.__workspaceTabId
    || instance?.__graphitixTabId
    || instance?.__hotWorkspaceTabId
    || resolveTabIdFromNode(instance?.rootElement || null)
  );
  const getPasteTraceGridSnapshot = instance => {
    const root = instance?.rootElement;
    const api = instance?.gridApi;
    const centerRows = root?.querySelectorAll?.('.ag-center-cols-container .ag-row')?.length;
    const allRows = root?.querySelectorAll?.('.ag-row')?.length;
    const viewport = root?.querySelector?.('.ag-body-viewport');
    return {
      displayedRows: Number(api?.getDisplayedRowCount?.()) || 0,
      renderedRows: Number(api?.getRenderedNodes?.()?.length) || Number(centerRows) || 0,
      domRows: Number(centerRows) || 0,
      allDomRows: Number(allRows) || 0,
      viewportClientHeight: Number(viewport?.clientHeight) || 0,
      viewportScrollHeight: Number(viewport?.scrollHeight) || 0
    };
  };
  const pasteTraceIsActive = trace => !!(trace && !trace.completedAt);
  const markPasteTrace = (trace, phase, details = {}) => {
    if(!pasteTraceIsActive(trace) || typeof phase !== 'string' || !phase){
      return null;
    }
    const at = pasteTraceNow();
    const event = {
      phase,
      elapsedMs: pasteTraceNumber(at - trace.startedAt),
      sincePreviousMs: pasteTraceNumber(at - trace.lastAt),
      ...details
    };
    trace.lastAt = at;
    trace.events.push(event);
    return event;
  };
  const getPasteTraceGaps = trace => trace.events.slice(1).flatMap((event, index) => {
    const previous = trace.events[index];
    if(!previous || event.sincePreviousMs < 50){
      return [];
    }
    const startMs = previous.elapsedMs;
    const endMs = event.elapsedMs;
    return [{
      from: previous.phase,
      to: event.phase,
      startMs,
      endMs,
      durationMs: event.sincePreviousMs,
      longTasks: trace.longTasks.filter(task => (
        task.startMs < endMs && task.startMs + task.durationMs > startMs
      )),
      longAnimationFrames: trace.longAnimationFrames.filter(frame => (
        frame.startMs < endMs && frame.startMs + frame.durationMs > startMs
      ))
    }];
  });
  const finishPasteTrace = (trace, phase = 'trace-complete', details = {}) => {
    if(!pasteTraceIsActive(trace)){
      return trace || null;
    }
    markPasteTrace(trace, phase, details);
    trace.completedAt = pasteTraceNow();
    trace.totalMs = pasteTraceNumber(trace.completedAt - trace.startedAt);
    trace.performanceObservers.forEach(observer => {
      try{ observer.disconnect(); }catch(_err){}
    });
    trace.performanceObservers.length = 0;
    return trace;
  };
  const installPasteTracePerformanceObservers = trace => {
    const Observer = global.PerformanceObserver;
    if(typeof Observer !== 'function'){
      trace.longTaskObservation = 'unsupported';
      trace.longAnimationFrameObservation = 'unsupported';
      return;
    }
    const observe = (type, callback, onActive, onFailure) => {
      try{
        const observer = new Observer(callback);
        observer.observe({ type, buffered: false });
        trace.performanceObservers.push(observer);
        onActive();
      }catch(err){
        onFailure(err);
      }
    };
    observe('longtask', list => {
      if(!pasteTraceIsActive(trace)) return;
      list.getEntries().forEach(entry => {
        const record = {
          startMs: pasteTraceNumber(entry.startTime - trace.startedAt),
          startedBeforeTrace: entry.startTime < trace.startedAt,
          durationMs: pasteTraceNumber(entry.duration),
          name: String(entry.name || ''),
          attribution: Array.from(entry.attribution || []).slice(0, 4).map(item => ({
            name: String(item?.name || ''),
            entryType: String(item?.entryType || ''),
            containerType: String(item?.containerType || ''),
            containerName: String(item?.containerName || ''),
            containerSrc: String(item?.containerSrc || '')
          }))
        };
        trace.longTasks.push(record);
        if(trace.longTasks.length > 64) trace.longTasks.shift();
      });
    }, () => { trace.longTaskObservation = 'active'; }, err => {
      trace.longTaskObservation = `failed:${err?.message || String(err)}`;
    });
    observe('long-animation-frame', list => {
      if(!pasteTraceIsActive(trace)) return;
      list.getEntries().forEach(entry => {
        const relative = value => {
          const numeric = Number(value);
          return Number.isFinite(numeric) && numeric > 0
            ? pasteTraceNumber(numeric - trace.startedAt)
            : null;
        };
        const record = {
          startMs: relative(entry.startTime),
          startedBeforeTrace: Number(entry.startTime) < trace.startedAt,
          durationMs: pasteTraceNumber(entry.duration),
          blockingDurationMs: pasteTraceNumber(entry.blockingDuration),
          renderStartMs: relative(entry.renderStart),
          styleAndLayoutStartMs: relative(entry.styleAndLayoutStart),
          scripts: Array.from(entry.scripts || []).slice(0, 16).map(script => ({
            startMs: relative(script?.startTime),
            durationMs: pasteTraceNumber(script?.duration),
            forcedStyleAndLayoutDurationMs: pasteTraceNumber(script?.forcedStyleAndLayoutDuration),
            invoker: String(script?.invoker || ''),
            sourceURL: String(script?.sourceURL || ''),
            sourceFunctionName: String(script?.sourceFunctionName || '')
          }))
        };
        trace.longAnimationFrames.push(record);
        if(trace.longAnimationFrames.length > 32) trace.longAnimationFrames.shift();
      });
    }, () => { trace.longAnimationFrameObservation = 'active'; }, err => {
      trace.longAnimationFrameObservation = `failed:${err?.message || String(err)}`;
    });
  };
  const beginPasteTrace = (instance, details = {}) => {
    if(!instance || !isPasteTraceEnabled()){
      return null;
    }
    const pasteEventAt = pasteTraceNow();
    const keyboardStartedAt = Number(instance.__clipboardPasteKeydownAt);
    const startedAt = Number.isFinite(keyboardStartedAt)
      && keyboardStartedAt > 0 && pasteEventAt - keyboardStartedAt < 10000
      ? keyboardStartedAt
      : pasteEventAt;
    instance.__clipboardPasteKeydownAt = null;
    const trace = {
      traceId: `paste-${++hotNS.__pasteTraceSeq}`,
      component: pasteTraceComponent(instance),
      tabId: pasteTraceTabId(instance),
      hotInstanceId: instance.__hotInstanceId || null,
      sequenceOnInstance: (Number(instance.__pasteTraceCount) || 0) + 1,
      startedAt,
      lastAt: startedAt,
      completedAt: null,
      totalMs: null,
      tableReadyMs: null,
      longTasks: [],
      longTaskObservation: 'pending',
      longAnimationFrames: [],
      longAnimationFrameObservation: 'pending',
      performanceObservers: [],
      events: []
    };
    instance.__pasteTraceCount = trace.sequenceOnInstance;
    instance.__graphitixPasteTrace = trace;
    pasteTraceHistory.push(trace);
    while(pasteTraceHistory.length > 40){
      pasteTraceHistory.shift();
    }
    markPasteTrace(trace, 'paste-start', {
      source: details.source || 'clipboard',
      eventDeliveryMs: pasteTraceNumber(pasteEventAt - startedAt),
      selection: details.selection || null,
      firstForInstance: trace.sequenceOnInstance === 1
    });
    installPasteTracePerformanceObservers(trace);
    return trace;
  };
  const getPasteTrace = instance => instance?.__graphitixPasteTrace || null;
  const markPasteTraceForOwner = (tabId, phase, details = {}) => {
    const ownerTabId = normalizeOwnerTabId(tabId);
    const component = String(details.componentKey || details.component || '').trim() || null;
    for(let index = pasteTraceHistory.length - 1; index >= 0; index -= 1){
      const trace = pasteTraceHistory[index];
      if(!pasteTraceIsActive(trace)
        || (ownerTabId && trace.tabId !== ownerTabId)
        || (component && trace.component && trace.component !== component)){
        continue;
      }
      const event = markPasteTrace(trace, phase, details);
      if(phase === 'component-draw-end'){
        finishPasteTrace(trace, 'trace-complete', {
          componentDrawDurationMs: event?.drawDurationMs ?? null
        });
      }
      return event;
    }
    return null;
  };
  hotNS.beginPasteTrace = beginPasteTrace;
  hotNS.markPasteTrace = markPasteTraceForOwner;
  hotNS.getPasteTraceReport = (options = {}) => {
    const requestedTabId = normalizeOwnerTabId(options.tabId || options.workspaceTabId);
    const requestedComponent = String(options.component || options.componentKey || '').trim() || null;
    const limit = Math.max(1, Math.min(40, Number(options.limit) || 10));
    return pasteTraceHistory
      .filter(trace => (!requestedTabId || trace.tabId === requestedTabId)
        && (!requestedComponent || trace.component === requestedComponent))
      .slice(-limit)
      .map(trace => ({
        traceId: trace.traceId,
        component: trace.component,
        tabId: trace.tabId,
        hotInstanceId: trace.hotInstanceId,
        sequenceOnInstance: trace.sequenceOnInstance,
        totalMs: trace.totalMs,
        tableReadyMs: trace.tableReadyMs,
        completed: !!trace.completedAt,
        longTaskObservation: trace.longTaskObservation || 'none',
        longTasks: trace.longTasks.map(task => ({
          startMs: task.startMs,
          startedBeforeTrace: task.startedBeforeTrace === true,
          durationMs: task.durationMs,
          name: task.name,
          attribution: task.attribution
        })),
        longAnimationFrameObservation: trace.longAnimationFrameObservation || 'none',
        longAnimationFrames: trace.longAnimationFrames.map(frame => ({
          startMs: frame.startMs,
          startedBeforeTrace: frame.startedBeforeTrace === true,
          durationMs: frame.durationMs,
          blockingDurationMs: frame.blockingDurationMs,
          renderStartMs: frame.renderStartMs,
          styleAndLayoutStartMs: frame.styleAndLayoutStartMs,
          scripts: frame.scripts
        })),
        gaps: getPasteTraceGaps(trace),
        events: trace.events.map(event => ({ ...event }))
      }));
  };
  hotNS.clearPasteTraceReport = () => {
    pasteTraceHistory.length = 0;
  };
  const FILTER_MENU_MAX_VISIBLE_VALUES = 400;
  hotNS.__instanceSeq = Number.isInteger(hotNS.__instanceSeq) ? hotNS.__instanceSeq : 0;
  hotNS.__activeClipboardSelectionOwner = hotNS.__activeClipboardSelectionOwner || null;
  hotNS.__clipboardOutlineRevision = Number.isSafeInteger(hotNS.__clipboardOutlineRevision)
    ? hotNS.__clipboardOutlineRevision
    : 0;
  let clipboardWriteGeneration = 0;
  const advanceClipboardOutlineRevision = ()=>{
    hotNS.__clipboardOutlineRevision += 1;
    return hotNS.__clipboardOutlineRevision;
  };
  hotNS.flushPendingUndoState = function flushPendingUndoState(){
    try{
      return Shared.undoManager?.flushPendingTransactions?.('Shared.hot.flushPendingUndoState') === true;
    }catch(err){
      console.error('Shared.hot flushPendingUndoState error', err);
      return false;
    }
  };

  const clearActiveClipboardSelectionOwner = (reason)=>{
    const owner = hotNS.__activeClipboardSelectionOwner;
    if(owner && typeof owner.__hotSetClipboardOutlineState === 'function'){
      owner.__hotSetClipboardOutlineState(null, reason || 'Shared.hot.clearActiveClipboardSelectionOwner', {
        skipGlobal: true
      });
    }
    if(hotNS.__activeClipboardSelectionOwner === owner){
      hotNS.__activeClipboardSelectionOwner = null;
      advanceClipboardOutlineRevision();
    }
    return !!owner;
  };

  // Clipboard routing is intentionally shared and transient. AG Grid may move
  // DOM focus while the logical selection remains owned by this adapter. The
  // document router resolves the visible table owned by the active workspace
  // tab; the owning instance remains the source of selection and data state.
  const hotKeyboardShortcutRouters = hotNS.__keyboardShortcutRouters instanceof WeakMap
    ? hotNS.__keyboardShortcutRouters
    : new WeakMap();
  hotNS.__keyboardShortcutRouters = hotKeyboardShortcutRouters;

  const resolveKeyboardEventElement = target => {
    if(target && target.nodeType === 1){
      return target;
    }
    if(target && target.nodeType === 3){
      const parent = target.parentElement || target.parentNode;
      return parent && parent.nodeType === 1 ? parent : null;
    }
    return null;
  };

  const isKeyboardOwnerContainerVisible = container => {
    if(!container || !isConnectedNode(container)){
      return false;
    }
    const doc = container.ownerDocument || global.document || null;
    const win = doc?.defaultView || global;
    let node = container;
    while(node && node.nodeType === 1){
      if(node.hidden === true || node.getAttribute?.('aria-hidden') === 'true'){
        return false;
      }
      const inlineDisplay = String(node.style?.display || '').trim().toLowerCase();
      const inlineVisibility = String(node.style?.visibility || '').trim().toLowerCase();
      if(inlineDisplay === 'none' || inlineVisibility === 'hidden' || inlineVisibility === 'collapse'){
        return false;
      }
      try{
        const computed = typeof win?.getComputedStyle === 'function' ? win.getComputedStyle(node) : null;
        if(computed && (computed.display === 'none' || computed.visibility === 'hidden' || computed.visibility === 'collapse')){
          return false;
        }
      }catch(err){
        // Visibility probing is best-effort; ownership checks still apply.
      }
      if(node === doc?.documentElement){
        break;
      }
      node = node.parentElement || null;
    }
    return true;
  };

  const isKeyboardShortcutEntryEligible = (entry, options = {}) => {
    if(!entry || entry.destroyed === true || typeof entry.handleShortcut !== 'function'){
      return false;
    }
    const instance = entry.instance || null;
    if(instance?.destroyed === true || instance?.__destroyed === true){
      return false;
    }
    if(!isKeyboardOwnerContainerVisible(entry.container)){
      return false;
    }
    const ownerTabId = normalizeOwnerTabId(
      instance?.__workspaceTabId
      || instance?.__graphitixTabId
      || entry.container?.dataset?.workspaceTabId
      || entry.container?.__workspaceTabId
    );
    const activeTabId = normalizeOwnerTabId(resolveActiveTabId());
    if(ownerTabId && activeTabId && ownerTabId !== activeTabId){
      return false;
    }
    if(options.requireSelection !== false && typeof entry.hasSelection === 'function' && !entry.hasSelection()){
      return false;
    }
    return true;
  };

  const findKeyboardShortcutEntryForNode = (router, node) => {
    const element = resolveKeyboardEventElement(node);
    if(!router || !element){
      return null;
    }
    const entries = Array.from(router.entries || []);
    for(let index = entries.length - 1; index >= 0; index -= 1){
      const entry = entries[index];
      if(isKeyboardShortcutEntryEligible(entry, { requireSelection: false })
        && nodeContains(entry.container, element)){
        return entry;
      }
    }
    return null;
  };

  const isDocumentPasteTargetEditable = target => {
    const element = resolveKeyboardEventElement(target);
    if(!element){
      return false;
    }
    if(element.isContentEditable){
      return true;
    }
    if(typeof element.closest !== 'function'){
      return false;
    }
    return !!element.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],.ag-cell-inline-editing,.ag-popup-editor,.ag-cell-editor,.ag-input-field-input');
  };

  // Logical grid selection survives moving focus to workspace tabs or buttons.
  // Resolve that owner identically before Ctrl+V's native default action and
  // when receiving native paste, rather than relying on the last focused grid.
  const resolveDocumentPasteEntry = (router, event) => {
    if(!event || event.defaultPrevented || isDocumentPasteTargetEditable(event.target)){
      return null;
    }
    const candidates = Array.from(router.entries || [])
      .filter(entry => isKeyboardShortcutEntryEligible(entry)
        && typeof entry.handlePaste === 'function'
        && (typeof entry.canHandlePaste !== 'function' || entry.canHandlePaste(event) === true));
    const directEntry = findKeyboardShortcutEntryForNode(router, event.target)
      || findKeyboardShortcutEntryForNode(router, router.doc.activeElement);
    if(candidates.includes(directEntry)){
      return directEntry;
    }
    if(candidates.includes(router.activeEntry)){
      return router.activeEntry;
    }
    return candidates.length === 1 ? candidates[0] : null;
  };

  const ensureHotKeyboardShortcutRouter = doc => {
    if(!doc || typeof doc.addEventListener !== 'function'){
      return null;
    }
    const existing = hotKeyboardShortcutRouters.get(doc);
    if(existing){
      return existing;
    }
    const router = {
      doc,
      entries: new Set(),
      activeEntry: null,
      destroyed: false,
      handlePointerDown: null,
      handleFocusIn: null,
      handleKeyDown: null,
      handlePaste: null
    };
    router.handlePointerDown = event => {
      const directEntry = findKeyboardShortcutEntryForNode(router, event?.target || null);
      router.activeEntry = directEntry || null;
    };
    router.handleFocusIn = event => {
      const directEntry = findKeyboardShortcutEntryForNode(router, event?.target || null);
      if(directEntry){
        router.activeEntry = directEntry;
        return;
      }
      const target = resolveKeyboardEventElement(event?.target || null);
      if(target && target !== doc.body && target !== doc.documentElement){
        router.activeEntry = null;
      }
    };
    router.handleKeyDown = event => {
      if(!event || event.defaultPrevented || event.altKey || event.shiftKey || event.isComposing
        || !(event.ctrlKey || event.metaKey)){
        return;
      }
      const key = String(event.key || '').toLowerCase();
      if(key !== 'c' && key !== 'x' && key !== 'v'){
        return;
      }
      if(key === 'v'){
        const entry = resolveDocumentPasteEntry(router, event);
        if(entry){
          if(isPasteTraceEnabled()){
            entry.instance.__clipboardPasteKeydownAt = pasteTraceNow();
          }
          if(typeof entry.handlePasteShortcut === 'function'){
            let handled = false;
            try{
              handled = entry.handlePasteShortcut(event, key) === true;
            }catch(err){
              console.error('Shared.hot paste shortcut routing failed', {
                message: err?.message || String(err)
              });
            }
            if(handled){
              router.activeEntry = entry;
            }
          }
        }
        return;
      }
      const directEntry = findKeyboardShortcutEntryForNode(router, event.target)
        || findKeyboardShortcutEntryForNode(router, doc.activeElement);
      const entry = directEntry || router.activeEntry;
      if(!isKeyboardShortcutEntryEligible(entry)){
        if(router.activeEntry === entry){
          router.activeEntry = null;
        }
        return;
      }
      const handled = entry.handleShortcut(event, key) === true;
      if(handled){
        router.activeEntry = entry;
      }
    };
    router.handlePaste = event => {
      if(!event || event.defaultPrevented || isDocumentPasteTargetEditable(event.target)){
        return;
      }
      const directEntry = findKeyboardShortcutEntryForNode(router, event.target);
      if(directEntry){
        return;
      }
      const entry = resolveDocumentPasteEntry(router, event);
      if(!entry){
        return;
      }
      try{
        Promise.resolve(entry.handlePaste(event)).catch(err=>{
          console.error('Shared.hot document paste routing failed', {
            message: err?.message || String(err)
          });
        });
      }catch(err){
        console.error('Shared.hot document paste routing failed', {
          message: err?.message || String(err)
        });
      }
    };
    doc.addEventListener('pointerdown', router.handlePointerDown, true);
    doc.addEventListener('mousedown', router.handlePointerDown, true);
    doc.addEventListener('focusin', router.handleFocusIn, true);
    doc.addEventListener('keydown', router.handleKeyDown, true);
    doc.addEventListener('paste', router.handlePaste, true);
    hotKeyboardShortcutRouters.set(doc, router);
    return router;
  };

  const registerHotKeyboardShortcutOwner = options => {
    const instance = options?.instance || null;
    const container = options?.container || null;
    const doc = options?.document || container?.ownerDocument || global.document || null;
    const router = ensureHotKeyboardShortcutRouter(doc);
    if(!router || !instance || !container || typeof options?.handleShortcut !== 'function'){
      return null;
    }
    const entry = {
      instance,
      container,
      handleShortcut: options.handleShortcut,
      handlePasteShortcut: typeof options.handlePasteShortcut === 'function' ? options.handlePasteShortcut : null,
      handlePaste: typeof options.handlePaste === 'function' ? options.handlePaste : null,
      canHandlePaste: typeof options.canHandlePaste === 'function' ? options.canHandlePaste : null,
      hasSelection: typeof options.hasSelection === 'function' ? options.hasSelection : null,
      destroyed: false
    };
    router.entries.add(entry);
    return {
      activate(){
        if(isKeyboardShortcutEntryEligible(entry, { requireSelection: false })){
          router.activeEntry = entry;
          return true;
        }
        return false;
      },
      unregister(){
        if(entry.destroyed){
          return;
        }
        entry.destroyed = true;
        router.entries.delete(entry);
        if(router.activeEntry === entry){
          router.activeEntry = null;
        }
        if(router.entries.size || router.destroyed){
          return;
        }
        router.destroyed = true;
        try{ doc.removeEventListener('pointerdown', router.handlePointerDown, true); }catch(err){}
        try{ doc.removeEventListener('mousedown', router.handlePointerDown, true); }catch(err){}
        try{ doc.removeEventListener('focusin', router.handleFocusIn, true); }catch(err){}
        try{ doc.removeEventListener('keydown', router.handleKeyDown, true); }catch(err){}
        try{ doc.removeEventListener('paste', router.handlePaste, true); }catch(err){}
        hotKeyboardShortcutRouters.delete(doc);
      }
    };
  };

  const toNumber = (value)=>{
    const num = Number(value);
    return Number.isFinite(num) ? num : 0;
  };

  const toExcelColumnLabel = (colIndex)=>{
    let n = Number(colIndex);
    if(!Number.isInteger(n) || n < 0){
      return 'A';
    }
    let out = '';
    while(n >= 0){
      out = String.fromCharCode((n % 26) + 65) + out;
      n = Math.floor(n / 26) - 1;
    }
    return out;
  };

  const buildExcelColHeaders = (count)=>{
    const safeCount = Math.max(0, Number(count) || 0);
    return Array.from({ length: safeCount }, (_, idx)=>toExcelColumnLabel(idx));
  };

  const parseCellKey = (key)=>{
    if(typeof key !== 'string'){
      return { row: null, col: null };
    }
    const parts = key.split(':');
    if(parts.length !== 2){
      return { row: null, col: null };
    }
    return { row: Number(parts[0]), col: Number(parts[1]) };
  };

  function createExclusionController(instanceAccessor, debugLabel, scheduleChange, admitChange){
    const rows = new Set();
    const cols = new Set();
    const cells = new Set();

    const getInstance = ()=>{
      const inst = typeof instanceAccessor === 'function' ? instanceAccessor() : null;
      return inst || null;
    };

    const schedule = (scope, payload)=>{
      if(typeof scheduleChange === 'function'){
        try{
          scheduleChange(scope, payload || {});
        }catch(err){
          console.error('Shared.hot exclusion schedule error', err);
        }
      }
    };

    const render = ()=>{
      const inst = getInstance();
      if(inst && typeof inst.render === 'function'){
        try{
          inst.render();
        }catch(err){
          console.error('Shared.hot exclusion render error', err);
        }
      }
    };

    const cellKey = (row, col)=>`${row}:${col}`;

    const normalizeIndex = (index)=>{
      const value = Number(index);
      return Number.isInteger(value) && value >= 0 ? value : null;
    };

    const exportCells = (source = cells)=>Array.from(source).map(key=>{
      const { row, col } = parseCellKey(key);
      return [row, col];
    }).filter(pair=>pair.every(num=>Number.isInteger(num) && num >= 0));

    const updateSetBulk = (set, indices, exclude)=>{
      let changed = false;
      indices.forEach(idx=>{
        const normalized = normalizeIndex(idx);
        if(normalized === null){
          return;
        }
        if(exclude){
          if(!set.has(normalized)){
            set.add(normalized);
            changed = true;
          }
        }else if(set.delete(normalized)){
          changed = true;
        }
      });
      return changed;
    };

    const updateCellsBulk = (pairs, exclude, target = cells)=>{
      let changed = false;
      pairs.forEach(pair=>{
        if(!pair){
          return;
        }
        const row = normalizeIndex(pair.row ?? pair[0]);
        const col = normalizeIndex(pair.col ?? pair[1]);
        if(row === null || col === null){
          return;
        }
        const key = cellKey(row, col);
        if(exclude){
          if(!target.has(key)){
            target.add(key);
            changed = true;
          }
        }else if(target.delete(key)){
          changed = true;
        }
      });
      return changed;
    };

    const shiftSetForInsert = (set, index, amount)=>{
      if(!set.size || amount <= 0){
        return false;
      }
      const updated = new Set();
      let changed = false;
      set.forEach(value=>{
        if(value >= index){
          updated.add(value + amount);
          if(value + amount !== value){
            changed = true;
          }
        }else{
          updated.add(value);
        }
      });
      if(changed){
        set.clear();
        updated.forEach(v=>set.add(v));
      }
      return changed;
    };

    const shiftSetForRemoval = (set, removedIndices)=>{
      if(!set.size || !Array.isArray(removedIndices) || !removedIndices.length){
        return false;
      }
      const sorted = removedIndices.slice().map(toNumber).filter(num=>Number.isInteger(num) && num >= 0).sort((a,b)=>a-b);
      if(!sorted.length){
        return false;
      }
      const updated = new Set();
      let changed = false;
      set.forEach(value=>{
        let removed = false;
        let shift = 0;
        for(let i = 0; i < sorted.length; i++){
          const removedIdx = sorted[i];
          if(removedIdx === value){
            removed = true;
            changed = true;
            break;
          }
          if(removedIdx < value){
            shift += 1;
          }
        }
        if(!removed){
          const newValue = value - shift;
          if(newValue !== value){
            changed = true;
          }
          updated.add(newValue);
        }
      });
      if(changed){
        set.clear();
        updated.forEach(v=>set.add(v));
      }
      return changed;
    };

    const shiftCellsForInsert = (index, amount, axis)=>{
      if(!cells.size || amount <= 0){
        return false;
      }
      const updated = new Set();
      let changed = false;
      cells.forEach(key=>{
        const { row, col } = parseCellKey(key);
        if(!Number.isInteger(row) || !Number.isInteger(col)){
          return;
        }
        let nextRow = row;
        let nextCol = col;
        if(axis === 'row' && row >= index){
          nextRow = row + amount;
        }
        if(axis === 'col' && col >= index){
          nextCol = col + amount;
        }
        if(nextRow !== row || nextCol !== col){
          changed = true;
        }
        updated.add(cellKey(nextRow, nextCol));
      });
      if(changed){
        cells.clear();
        updated.forEach(key=>cells.add(key));
      }
      return changed;
    };

    const shiftCellsForRemoval = (removedIndices, axis)=>{
      if(!cells.size || !Array.isArray(removedIndices) || !removedIndices.length){
        return false;
      }
      const sorted = removedIndices.slice().map(toNumber).filter(num=>Number.isInteger(num) && num >= 0).sort((a,b)=>a-b);
      if(!sorted.length){
        return false;
      }
      const updated = new Set();
      let changed = false;
      cells.forEach(key=>{
        const { row, col } = parseCellKey(key);
        if(!Number.isInteger(row) || !Number.isInteger(col)){
          return;
        }
        let nextRow = row;
        let nextCol = col;
        let removed = false;
        if(axis === 'row'){
          let shift = 0;
          for(let i = 0; i < sorted.length; i++){
            const removedIdx = sorted[i];
            if(removedIdx === row){
              removed = true;
              changed = true;
              break;
            }
            if(removedIdx < row){
              shift += 1;
            }
          }
          if(!removed){
            nextRow = row - shift;
            if(nextRow !== row){
              changed = true;
            }
          }
        }else if(axis === 'col'){
          let shift = 0;
          for(let i = 0; i < sorted.length; i++){
            const removedIdx = sorted[i];
            if(removedIdx === col){
              removed = true;
              changed = true;
              break;
            }
            if(removedIdx < col){
              shift += 1;
            }
          }
          if(!removed){
            nextCol = col - shift;
            if(nextCol !== col){
              changed = true;
            }
          }
        }
        if(!removed){
          updated.add(cellKey(nextRow, nextCol));
        }
      });
      if(changed){
        cells.clear();
        updated.forEach(key=>cells.add(key));
      }
      return changed;
    };

    const publishMask = (nextRows,nextCols,nextCells,scope,detail={},silent=false) => {
      const next = {rows:[...nextRows],cols:[...nextCols],cells:exportCells(nextCells)};
      const install = () => {
        rows.clear(); nextRows.forEach(value=>rows.add(value));
        cols.clear(); nextCols.forEach(value=>cols.add(value));
        cells.clear(); nextCells.forEach(value=>cells.add(value));
      };
      const admitted = silent ? null : admitChange?.(next,install,scope,detail.source || null);
      if(admitted === false) return false;
      if(admitted == null) install();
      render();
      if(!silent) schedule(scope,{...detail,admitted:admitted===true});
      return true;
    };
    const controller = {
      markRows(indices, exclude){
        const next = new Set(rows);
        return !updateSetBulk(next,indices,exclude) || publishMask(next,new Set(cols),new Set(cells),
          EXCLUSION_SCOPES.ROW,{exclude,indices:Array.from(indices || [])});
      },
      markColumns(indices, exclude){
        const next = new Set(cols);
        return !updateSetBulk(next,indices,exclude) || publishMask(new Set(rows),next,new Set(cells),
          EXCLUSION_SCOPES.COLUMN,{exclude,indices:Array.from(indices || [])});
      },
      markCells(pairs, exclude){
        const next = new Set(cells);
        return !updateCellsBulk(pairs,exclude,next) || publishMask(new Set(rows),new Set(cols),next,
          EXCLUSION_SCOPES.CELL,{exclude,pairs:exportCells(next)});
      },
      isRowExcluded(physicalRow){
        const idx = normalizeIndex(physicalRow);
        return idx !== null && rows.has(idx);
      },
      isColumnExcluded(physicalCol){
        const idx = normalizeIndex(physicalCol);
        return idx !== null && cols.has(idx);
      },
      isCellExcluded(physicalRow, physicalCol){
        const rowIdx = normalizeIndex(physicalRow);
        const colIdx = normalizeIndex(physicalCol);
        if(rowIdx === null || colIdx === null){
          return false;
        }
        if(rows.has(rowIdx) || cols.has(colIdx)){
          return true;
        }
        return cells.has(cellKey(rowIdx, colIdx));
      },
      resolveCellState(physicalRow, physicalCol){
        const rowIdx = normalizeIndex(physicalRow);
        const colIdx = normalizeIndex(physicalCol);
        const fromRow = rowIdx !== null && rows.has(rowIdx);
        const fromCol = colIdx !== null && cols.has(colIdx);
        const fromCell = rowIdx !== null && colIdx !== null && cells.has(cellKey(rowIdx, colIdx));
        return { excluded: fromRow || fromCol || fromCell, fromRow, fromCol, fromCell };
      },
      clearAll(silent){
        const had = rows.size || cols.size || cells.size;
        return !had || publishMask(new Set(),new Set(),new Set(),'clear',{},silent);
      },
      exportState(){
        return {
          rows: Array.from(rows),
          cols: Array.from(cols),
          cells: exportCells()
        };
      },
      importState(payload, options = {}){
        const nextRows = new Set(),nextCols = new Set(),nextCells = new Set();
        updateSetBulk(nextRows,Array.isArray(payload?.rows)?payload.rows:[],true);
        updateSetBulk(nextCols,Array.isArray(payload?.cols)?payload.cols:[],true);
        updateCellsBulk(Array.isArray(payload?.cells)?payload.cells:[],true,nextCells);
        return publishMask(nextRows,nextCols,nextCells,'import',{source:options.source || null},options.silent===true);
      },
      shiftRowsForInsert(index, amount){
        const changedRows = shiftSetForInsert(rows, index, amount);
        const changedCells = shiftCellsForInsert(index, amount, 'row');
        if(changedRows || changedCells){
          hotDebug('Debug: hot exclusion rows shifted for insert', { debugLabel, index, amount, rows: Array.from(rows) });
          render();
          schedule(EXCLUSION_SCOPES.ROW, {
            source: 'structure-shift',
            action: 'insert',
            index,
            amount,
            syncOnly: true
          });
        }
      },
      shiftRowsForRemoval(physicalRows){
        const changedRows = shiftSetForRemoval(rows, physicalRows);
        const changedCells = shiftCellsForRemoval(physicalRows, 'row');
        if(changedRows || changedCells){
          hotDebug('Debug: hot exclusion rows shifted for removal', { debugLabel, physicalRows, rows: Array.from(rows) });
          render();
          schedule(EXCLUSION_SCOPES.ROW, {
            source: 'structure-shift',
            action: 'remove',
            indices: Array.from(physicalRows || []),
            syncOnly: true
          });
        }
      },
      shiftColsForInsert(index, amount){
        const changedCols = shiftSetForInsert(cols, index, amount);
        const changedCells = shiftCellsForInsert(index, amount, 'col');
        if(changedCols || changedCells){
          hotDebug('Debug: hot exclusion cols shifted for insert', { debugLabel, index, amount, cols: Array.from(cols) });
          render();
          schedule(EXCLUSION_SCOPES.COLUMN, {
            source: 'structure-shift',
            action: 'insert',
            index,
            amount,
            syncOnly: true
          });
        }
      },
      shiftColsForRemoval(physicalCols){
        const changedCols = shiftSetForRemoval(cols, physicalCols);
        const changedCells = shiftCellsForRemoval(physicalCols, 'col');
        if(changedCols || changedCells){
          hotDebug('Debug: hot exclusion cols shifted for removal', { debugLabel, physicalCols, cols: Array.from(cols) });
          render();
          schedule(EXCLUSION_SCOPES.COLUMN, {
            source: 'structure-shift',
            action: 'remove',
            indices: Array.from(physicalCols || []),
            syncOnly: true
          });
        }
      }
    };

    return controller;
  }

  function ensureHotWrapperStyles(wrapper){
    if(!wrapper){
      hotDebug('Debug: ensureHotWrapperStyles skipped - no wrapper');
      return;
    }
    wrapper.style.overflow = 'hidden';
    wrapper.style.overflowX = 'hidden';
    wrapper.style.overflowY = 'hidden';
    wrapper.style.width = '100%';
    wrapper.style.maxWidth = '100%';
    wrapper.style.minWidth = '0';
    wrapper.style.height = '100%';
    wrapper.style.flex = '1 1 auto';
    wrapper.style.flexShrink = '1';
    wrapper.style.minHeight = '0';
    wrapper.style.boxSizing = 'border-box';
    hotDebug('Debug: hotWrapper style updated', wrapper.id || '', wrapper.style.cssText); // Debug: wrapper style
  }

  function createEmptyData(rows, cols){
    const targetRows = Math.max(0, rows | 0);
    const enforcedCols = Math.max(MIN_INPUT_COLS, cols | 0);
    hotDebug('Debug: createEmptyData enforcing minimum columns', { requestedRows: rows, requestedCols: cols, targetRows, enforcedCols }); // Debug: verify min column enforcement
    return Array.from({length: targetRows}, () => Array.from({length: enforcedCols}, () => ''));
  }

  hotNS.mountTableForTab = function mountTableForTab(options){
    const {
      type,
      tabId,
      wrapper,
      templateContainer,
      createInstance
    } = options || {};
    if(!type || !tabId || !wrapper){
      hotDebug('Debug: hot mountTableForTab skipped', {
        type,
        tabId,
        hasWrapper: !!wrapper
      });
      return null;
    }
    const pool = tabTablePools[type] = tabTablePools[type] || {
      byTab: {},
      currentTabId: null,
      template: null,
      initialClaimed: false
    };
    if(!pool.template && templateContainer){
      try{
        pool.template = templateContainer.cloneNode(false);
      }catch(err){
        console.error('hot mountTableForTab template clone error', err);
      }
    }
    if(pool.currentTabId && pool.currentTabId !== tabId){
      const currentEntry = pool.byTab[pool.currentTabId];
      if(currentEntry?.instance && typeof currentEntry.instance.suspendRender === 'function'){
        try{
          currentEntry.instance.suspendRender();
        }catch(err){
          console.error('hot mountTableForTab suspendRender error', { type, tabId: pool.currentTabId, err });
        }
      }
      if(currentEntry && currentEntry.container && currentEntry.container.parentNode === wrapper){
        wrapper.removeChild(currentEntry.container);
      }
    }
    let entry = pool.byTab[tabId];
    if(entry && entry.container){
      const needsResume = pool.currentTabId !== tabId || entry.container.parentNode !== wrapper;
      stampTableOwner(entry.instance, { tabId, type, container: entry.container, wrapper });
      if(entry.container.parentNode !== wrapper){
        // detach from previous parent before reattaching
        if(entry.container.parentNode){
          entry.container.parentNode.removeChild(entry.container);
        }
        wrapper.appendChild(entry.container);
      }
      pool.currentTabId = tabId;
      // Repeated owner lookups (including graph-only draws) are not table
      // activations. Repainting an already mounted grid discards its DOM work.
      if(needsResume && entry.instance && !entry.creating){
        const resume = entry.instance.resumeRender || entry.instance.render;
        if(typeof resume === 'function'){
          const schedule = global.requestAnimationFrame || global.setTimeout;
          schedule(() => {
            if(pool.currentTabId !== tabId || pool.byTab[tabId] !== entry
              || entry.container.parentNode !== wrapper){ return; }
            try{
              resume.call(entry.instance);
            }catch(err){
              console.error('hot mountTableForTab resumeRender error', { type, tabId, err });
            }
          }, 0);
        }
      }
      return entry;
    }
    let container = null;
    const templateContainerOwned = !!(templateContainer && Object.keys(pool.byTab).some(key => {
      const ownedEntry = pool.byTab[key];
      return ownedEntry && ownedEntry.container === templateContainer;
    }));
    if(templateContainer && templateContainer.parentNode === wrapper && !templateContainerOwned){
      container = templateContainer;
      pool.initialClaimed = true;
    }else if(pool.template){
      try{
        container = pool.template.cloneNode(false);
      }catch(err){
        console.error('hot mountTableForTab clone error', err);
      }
    }
    if(!container){
      container = document.createElement('div');
    }
    const normalizeContainerForMount = (target, baseline)=>{
      if(!target){
        return;
      }
      const safeBaseline = baseline && baseline !== target ? baseline : null;
      if(safeBaseline && typeof safeBaseline.className === 'string'){
        target.className = safeBaseline.className;
      }
      // Strip runtime inline sizing/offset mutations copied from duplicated tab roots.
      if(target.hasAttribute('style')){
        target.removeAttribute('style');
      }
      // Ensure a fresh host for AG Grid when the source tab DOM was duplicated.
      while(target.firstChild){
        target.removeChild(target.firstChild);
      }
      if(typeof target.scrollTop === 'number'){
        target.scrollTop = 0;
      }
      if(typeof target.scrollLeft === 'number'){
        target.scrollLeft = 0;
      }
    };
    normalizeContainerForMount(container, pool.template || templateContainer || null);
    if(!container.id && templateContainer?.id){
      container.id = templateContainer.id;
    }
    if(container.parentNode !== wrapper){
      if(container.parentNode){
        container.parentNode.removeChild(container);
      }
      // avoid appending a parent into its own descendant
      if(container !== wrapper && !wrapper.contains(container)){
        wrapper.appendChild(container);
      }
    }
    // mark entry before instantiation to guard against re-entrant calls
    entry = pool.byTab[tabId] = { container, instance: null, creating: true };
    pool.currentTabId = tabId;
    stampTableOwner(null, { tabId, type, container, wrapper });
    const instance = typeof createInstance === 'function' ? createInstance(container, { tabId, type, wrapper, reason: 'mount-table-for-tab' }) : null;
    stampTableOwner(instance, { tabId, type, container, wrapper });
    entry.instance = instance;
    if(instance && typeof instance.resumeRender === 'function'){
      try{
        instance.resumeRender();
      }catch(err){
        console.error('hot mountTableForTab resumeRender error', { type, tabId, err });
      }
    }
    delete entry.creating;
    return entry;
  };


  hotNS.disposeTableForTab = function disposeTableForTab(type, tabId, meta = {}){
    const normalizedType = String(type || '').trim();
    const normalizedTabId = normalizeOwnerTabId(tabId);
    if(!normalizedType || !normalizedTabId){
      hotDebug('Debug: Shared.hot.disposeTableForTab skipped', { type: normalizedType || null, tabId: normalizedTabId || null });
      return false;
    }
    ownerProjectionTransactions.delete(normalizedTabId);
    lastOwnerProjectionTransactions.delete(normalizedTabId);
    const pool = tabTablePools[normalizedType];
    const entry = pool?.byTab?.[normalizedTabId] || null;
    if(!entry){
      hotDebug('Debug: Shared.hot.disposeTableForTab no entry', { type: normalizedType, tabId: normalizedTabId });
      return false;
    }
    let destroyed = false;
    const instance = entry.instance || null;
    try{
      if(instance && typeof instance.destroy === 'function'){
        instance.destroy();
        destroyed = true;
      }else if(instance?.gridApi && typeof instance.gridApi.destroy === 'function'){
        instance.gridApi.destroy();
        destroyed = true;
      }
    }catch(err){
      console.error('Shared.hot.disposeTableForTab destroy error', {
        type: normalizedType,
        tabId: normalizedTabId,
        reason: meta.reason || 'dispose-table-for-tab',
        err
      });
    }
    try{
      if(entry.container?.parentNode && meta.preserveContainer !== true){
        entry.container.parentNode.removeChild(entry.container);
      }
      if(entry.container){
        while(entry.container.firstChild){
          entry.container.removeChild(entry.container.firstChild);
        }
      }
    }catch(err){
      console.error('Shared.hot.disposeTableForTab container cleanup error', {
        type: normalizedType,
        tabId: normalizedTabId,
        reason: meta.reason || 'dispose-table-for-tab',
        err
      });
    }
    delete pool.byTab[normalizedTabId];
    if(pool.currentTabId === normalizedTabId){
      pool.currentTabId = null;
    }
    hotDebug('Debug: Shared.hot.disposeTableForTab complete', {
      type: normalizedType,
      tabId: normalizedTabId,
      destroyed,
      reason: meta.reason || 'dispose-table-for-tab'
    });
    return true;
  };

  // Replace only the editor projection. Its tab, component session, layout and
  // history remain alive; the normal payload hydrator constructs the next grid.
  hotNS.isInputEditorReady = owner => !!hotNS.getOwnedTable(owner) && !getOwnerProjectionTransaction(owner);

  hotNS.retireInputEditor = function retireInputEditor(owner, component){
    const pool = tabTablePools[owner?.type];
    const entry = pool?.byTab?.[owner?.id];
    if(resolveTabById(owner?.id) !== owner || resolveActiveTabId() !== owner.id
      || !hotNS.isInputEditorReady(owner) || !entry.container?.parentNode) return false;
    const manager = attachedDataViewsManager(entry.instance);
    if(component.detachInputEditor?.(owner.id, entry.instance) !== true) return false;
    manager?.destroy?.();
    // Keep the host itself: it is also the component's DOM-binding sentinel
    // and is referenced by the owner layout manager. Only its grid is retired.
    return hotNS.disposeTableForTab(owner.type, owner.id, {
      reason:'input-editor-replacement', preserveContainer:true
    });
  };

  hotNS.disposeTab = function disposeTab(tabLike, meta = {}){
    const tabId = normalizeOwnerTabId(tabLike?.id || tabLike?.tabId || tabLike || meta.tabId || meta.workspaceTabId);
    const preferredType = String(tabLike?.type || meta.type || meta.componentType || '').trim();
    if(!tabId){
      hotDebug('Debug: Shared.hot.disposeTab skipped - missing tab id', { reason: meta.reason || 'dispose-tab' });
      return 0;
    }
    let disposed = 0;
    Object.keys(tabTablePools).forEach(type => {
      if(preferredType && type !== preferredType){
        return;
      }
      if(hotNS.disposeTableForTab(type, tabId, meta)){
        disposed += 1;
      }
    });
    hotDebug('Debug: Shared.hot.disposeTab complete', {
      tabId,
      preferredType: preferredType || null,
      disposed,
      reason: meta.reason || 'dispose-tab'
    });
    return disposed;
  };

  hotNS.closeContextMenusForTab = function closeContextMenusForTab(tabLike, meta = {}){
    const tabId = normalizeOwnerTabId(tabLike?.id || tabLike?.tabId || tabLike || meta.tabId || meta.workspaceTabId);
    if(!tabId){
      return 0;
    }
    let closed = 0;
    Object.keys(tabTablePools).forEach(type=>{
      const instance = tabTablePools[type]?.byTab?.[tabId]?.instance || null;
      if(instance?.__hotCloseContextMenuForTab?.(tabId, meta.reason || 'owner-changed')){
        closed += 1;
      }
    });
    return closed;
  };

  hotNS.ensureTableForTab = function ensureTableForTab(options){
    const {
      type,
      tabId: explicitTabId,
      wrapper,
      container,
      createInstance
    } = options || {};

    let resolvedWrapper = wrapper || null;
    let resolvedContainer = container || null;
    let tabId = explicitTabId || null;
    if(!tabId && (resolvedWrapper || resolvedContainer)){
      tabId = hotNS.resolveTableTabId({
        type,
        wrapper: resolvedWrapper,
        container: resolvedContainer,
        reason: 'ensure-table-for-tab'
      });
    }
    const mountedRoot = tabId
      ? (Shared.workspaceTabs?.getMountedRoot?.(tabId, type || null) || null)
      : null;
    if(mountedRoot && typeof mountedRoot.querySelector === 'function'){
      const wrapperId = resolvedWrapper?.id || null;
      const containerId = resolvedContainer?.id || null;
      const wrapperInRoot = !!(resolvedWrapper && typeof mountedRoot.contains === 'function' && mountedRoot.contains(resolvedWrapper));
      const containerInRoot = !!(resolvedContainer && typeof mountedRoot.contains === 'function' && mountedRoot.contains(resolvedContainer));
      if(!wrapperInRoot && wrapperId){
        const scopedWrapper = mountedRoot.querySelector(`#${wrapperId}`);
        if(scopedWrapper){
          resolvedWrapper = scopedWrapper;
        }
      }
      if(!containerInRoot && containerId){
        const scopedContainer = mountedRoot.querySelector(`#${containerId}`);
        if(scopedContainer){
          resolvedContainer = scopedContainer;
        }
      }
      if(!resolvedWrapper && wrapperId){
        resolvedWrapper = mountedRoot.querySelector(`#${wrapperId}`) || null;
      }
      if(!resolvedContainer && containerId){
        resolvedContainer = mountedRoot.querySelector(`#${containerId}`) || null;
      }
    }
    if(typeof hotNS.mountTableForTab !== 'function' || !resolvedWrapper || !tabId){
      const instance = typeof createInstance === 'function' ? createInstance(resolvedContainer, { tabId, type: type || null, wrapper: resolvedWrapper, reason: 'ensure-table-for-tab-fallback' }) : null;
      stampTableOwner(instance, {
        tabId,
        type: type || null,
        container: resolvedContainer,
        wrapper: resolvedWrapper
      });
      return { instance, container: resolvedContainer, tabId };
    }
    const entry = hotNS.mountTableForTab({
      type: type || 'hot',
      tabId,
      wrapper: resolvedWrapper,
      templateContainer: resolvedContainer,
      createInstance
    });
    return entry || { instance: null, container: resolvedContainer, tabId };
  };

  hotNS.ensureStandardTableForTab = function ensureStandardTableForTab(options){
    const {
      type,
      tabId,
      wrapper,
      container,
      dimensions,
      scheduleDraw,
      overrides
    } = options || {};
    const createInstance = targetContainer => hotNS.createStandardTable(targetContainer, dimensions, scheduleDraw, overrides);
    return hotNS.ensureTableForTab({
      type,
      tabId,
      wrapper,
      container,
      createInstance
    });
  };

  function createStandardTableAgGrid(container, dimensions, scheduleDraw, overrides){
    // An opted-in owner supplies its typed source, not arbitrary role headers.
    // Independent summary owners have a canonical source and a separate
    // capacity projection. Raw owners retain their ordinary growth path.
    const summarySource = overrides?.summarySource;
    let declaredSummarySchema = summarySource === undefined ? null : Shared.summaryData.createSourceReader(summarySource).schema;
    let summaryEditor = null;
    let declaredSummaryRows = null;
    if(declaredSummarySchema){
      const canonical = Shared.summaryData.sourceMatrix(declaredSummarySchema, overrides.data);
      declaredSummaryRows = canonical.length;
      const capacity = Shared.summaryData.editorCapacity(declaredSummarySchema, canonical,
        Math.max(MIN_INPUT_COLS, dimensions?.cols || 0));
      const matrix = capacity.matrix;
      summaryEditor = Shared.summaryData.createEditorModel(capacity.schema, matrix);
      dimensions = { ...dimensions, cols: matrix[0].length, rows: matrix.length };
      overrides = { ...overrides, data: matrix, headerRowCount: summaryEditor.headerRowCount,
        firstRowIsHeader: true, headerRowIndex: 0, pinFirstRow: summaryEditor.headerRowCount,
        enableFormulaEvaluation: false, enableFormulaReferenceSelection: false, shrinkOnLoadData: false,
        autoGrowth: { ...overrides.autoGrowth }, columnGroups: summaryEditor.columnGroups,
        hotOptions: { ...overrides.hotOptions, colHeaders: summaryEditor.colHeaders,
          nestedHeaders: summaryEditor.nestedHeaders, atomicColumnMoves: true,
          ...(summaryEditor.rowLabels ? { rowHeaders: true } : {}),
          ...(overrides.lockSummaryStructure ? { manualColumnMove: false } : {}) } };
    }
    const debugLabel = overrides?.debugLabel || container?.id || 'hot-ag';
    const gridCalls = global.__GRID_CALLS__ = global.__GRID_CALLS__ || [];
    const recordCall = (type, payload)=>{
      try{
        gridCalls.push(Object.assign({ type }, payload || {}));
      }catch(err){
        // best-effort only
      }
    };
    const trimRow = (row)=>{
      if(!Array.isArray(row)){
        return row;
      }
      let end = row.length;
      while(end > 0 && (row[end - 1] === '' || typeof row[end - 1] === 'undefined' || row[end - 1] === null)){
        end -= 1;
      }
      return row.slice(0, end);
    };
    if(!container){
      console.warn('Shared.hot.createStandardTable (ag-grid) missing container', { debugLabel });
      return null;
    }
    const agNS = Shared.agGrid || {};
    agNS.ensureTheme?.(container);
    const hasAgGrid = !!(global.agGrid && (typeof global.agGrid.createGrid === 'function' || typeof global.agGrid.Grid === 'function'));
    const scheduleFn = typeof scheduleDraw === 'function' ? scheduleDraw : null;
    let rowCount = Math.max(0, Number(dimensions?.rows ?? 0));
    const requestedColCount = Math.max(0, Number(dimensions?.cols ?? 0));
    const minimumInputColumns = summaryEditor ? 1 : MIN_INPUT_COLS;
    let colCount = Math.max(minimumInputColumns, requestedColCount);
    const scheduleOnLoadData = overrides?.scheduleOnLoadData ?? true;
    const treatFirstRowAsHeader = overrides?.firstRowIsHeader !== false;
    let headerRowIndex = treatFirstRowAsHeader
      ? (Number.isInteger(overrides?.headerRowIndex) ? Math.max(0, overrides.headerRowIndex) : 0)
      : null;
    let headerRowCount = treatFirstRowAsHeader
      ? (Number.isInteger(overrides?.headerRowCount) ? Math.max(1, overrides.headerRowCount) : 1)
      : 0;
    const isHeaderRow = (physicalRow)=>(
      treatFirstRowAsHeader
      && Number.isInteger(physicalRow)
      && physicalRow >= headerRowIndex
      && physicalRow < headerRowIndex + headerRowCount
    );
    const firstRowClassName = overrides?.firstRowClassName || 'hot-header-row';
    const preserveExclusionsOnLoad = overrides?.preserveExclusionsOnLoad === true;
    const preserveFiltersOnLoad = overrides?.preserveFiltersOnLoad === true;
    const shrinkOnLoadData = overrides?.shrinkOnLoadData !== false;
    // A component may reuse its starter matrix while creating tables for
    // multiple workspace tabs. Each table must own its live matrix; otherwise
    // one tab's first large paste expands the starter matrix for every later
    // tab and leaks both data shape and cell values across owners.
    const baseData = Array.isArray(overrides?.data) ? overrides.data : null;
    const hotOptions = overrides?.hotOptions || {};
    const hotMatrixSignatureId = `${debugLabel || 'grid'}:${Date.now().toString(36)}:${Math.random().toString(36).slice(2)}`;
    let dataRevision = 0;
    // A public HOT read must never expose editable owner storage. Cache one
    // detached, immutable matrix per revision (and invalidate on spare-capacity
    // growth). Repeated reads do not copy large tables.
    let publicMatrixSnapshot = null;
    const invalidatePublicMatrixSnapshot = ()=>{ publicMatrixSnapshot = null; };
    const stampMatrixSignature = (matrix, reason)=>{
      if(!Array.isArray(matrix)){
        return null;
      }
      const signature = `hot-matrix:${hotMatrixSignatureId}:r${dataRevision}:rows${matrix.length}:cols${colCount}`;
      try{
        Object.defineProperty(matrix, '__graphitixMatrixSignature', {
          value: signature,
          configurable: true,
          enumerable: false,
          writable: true
        });
        Object.defineProperty(matrix, '__graphitixMatrixRevision', {
          value: dataRevision,
          configurable: true,
          enumerable: false,
          writable: true
        });
      }catch(err){
        if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
          console.debug('Debug: Shared.hot matrix signature stamp skipped', {
            debugLabel,
            reason: reason || null,
            message: err?.message || String(err)
          });
        }
      }
      return signature;
    };
    const markDataRevision = (reason)=>{
      dataRevision += 1;
      invalidatePublicMatrixSnapshot();
      stampMatrixSignature(dataHandle?.current, reason);
      return dataRevision;
    };
    const markCapacityChange = (reason)=>{
      invalidatePublicMatrixSnapshot();
      stampMatrixSignature(dataHandle?.current, reason);
    };
    const singleClickEdit = typeof hotOptions.singleClickEdit === 'boolean'
      ? hotOptions.singleClickEdit
      : false;
    const explicitDisableFormulaReferenceSelection = overrides?.enableFormulaReferenceSelection === false
      || hotOptions?.enableFormulaReferenceSelection === false;
    const enableFormulaReferenceSelection = !explicitDisableFormulaReferenceSelection;
    const explicitDisableFormulaReferenceOverlay = overrides?.enableFormulaReferenceOverlay === false
      || hotOptions?.enableFormulaReferenceOverlay === false;
    const explicitEnableFormulaReferenceOverlay = overrides?.enableFormulaReferenceOverlay === true
      || hotOptions?.enableFormulaReferenceOverlay === true;
    const enableFormulaReferenceOverlay = explicitDisableFormulaReferenceOverlay
      ? false
      : (explicitEnableFormulaReferenceOverlay || enableFormulaReferenceSelection);
    const explicitDisableFormulaEvaluation = overrides?.enableFormulaEvaluation === false
      || hotOptions?.enableFormulaEvaluation === false;
    const enableFormulaEvaluation = !explicitDisableFormulaEvaluation;
    const resolveFormulaReferenceInput = typeof overrides?.resolveFormulaReferenceInput === 'function'
      ? overrides.resolveFormulaReferenceInput
      : (typeof hotOptions?.resolveFormulaReferenceInput === 'function' ? hotOptions.resolveFormulaReferenceInput : null);
    const getFormulaA1RowOffset = ()=>{
      const overrideOffset = Number(overrides?.formulaA1RowOffset);
      if(Number.isInteger(overrideOffset) && overrideOffset >= 0){
        return overrideOffset;
      }
      const optionOffset = Number(hotOptions?.formulaA1RowOffset);
      if(Number.isInteger(optionOffset) && optionOffset >= 0){
        return optionOffset;
      }
      return Math.max(0, Number(headerRowCount) || 0);
    };
    const DEFAULT_FORMULA_REFERENCE_OVERLAY_COLORS = Object.freeze([
      '#1a73e8',
      '#d93025',
      '#188038',
      '#9334e6',
      '#e37400',
      '#00897b'
    ]);
    const resolveFormulaReferenceOverlayColors = ()=>{
      const optionColors = Array.isArray(overrides?.formulaReferenceOverlayColors)
        ? overrides.formulaReferenceOverlayColors
        : (Array.isArray(hotOptions?.formulaReferenceOverlayColors) ? hotOptions.formulaReferenceOverlayColors : null);
      if(!optionColors || !optionColors.length){
        return DEFAULT_FORMULA_REFERENCE_OVERLAY_COLORS.slice();
      }
      const sanitized = optionColors
        .map(value => typeof value === 'string' ? value.trim() : '')
        .filter(Boolean);
      return sanitized.length ? sanitized : DEFAULT_FORMULA_REFERENCE_OVERLAY_COLORS.slice();
    };
    const formulaReferenceOverlayColors = resolveFormulaReferenceOverlayColors();
    const formulaReferenceOverlayMaxCells = Number.isFinite(Number(overrides?.formulaReferenceOverlayMaxCells))
      ? Math.max(1, Math.floor(Number(overrides.formulaReferenceOverlayMaxCells)))
      : (Number.isFinite(Number(hotOptions?.formulaReferenceOverlayMaxCells))
        ? Math.max(1, Math.floor(Number(hotOptions.formulaReferenceOverlayMaxCells)))
        : 2048);
    const themeStyle = container.ownerDocument?.defaultView?.getComputedStyle?.(container);
    const configuredRowHeight = Number.parseFloat(themeStyle?.getPropertyValue('--graphitix-ag-row-height') || '');
    const DEFAULT_GRID_ROW_HEIGHT = Number.isFinite(configuredRowHeight) && configuredRowHeight > 0
      ? configuredRowHeight
      : 24;
    const configuredHeaderHeight = Number.parseFloat(themeStyle?.getPropertyValue('--graphitix-ag-header-row-height') || '');
    const DEFAULT_GRID_HEADER_HEIGHT = Number.isFinite(configuredHeaderHeight) && configuredHeaderHeight > 0
      ? configuredHeaderHeight
      : DEFAULT_GRID_ROW_HEIGHT;
    const DEFAULT_DATA_COLUMN_WIDTH = 80;
    const SPREADSHEET_NUMERIC_VALUE_RE = /^[+-]?(?:(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?)|\.\d+)(?:[eE][+-]?\d+)?%?$/;
    const colDefEnhancer = typeof overrides?.colDefEnhancer === 'function' ? overrides.colDefEnhancer : null;
    const suppressScheduleForSource = typeof overrides?.suppressScheduleForSource === 'function'
      ? overrides.suppressScheduleForSource
      : (typeof hotOptions.suppressScheduleForSource === 'function' ? hotOptions.suppressScheduleForSource : null);
    let instance;
    const allowCustomPasteBypass = overrides?.allowCustomPasteBypass === true || hotOptions.allowCustomPasteBypass === true;
    const disableBuiltInPaste = allowCustomPasteBypass === true && (overrides?.disablePaste === true || hotOptions.disablePaste === true);
    const userAfterChange = hotOptions.afterChange;
    const userAfterLoadData = hotOptions.afterLoadData;
    const userAfterSelectionEnd = hotOptions.afterSelectionEnd;
    const userAfterPaste = hotOptions.afterPaste;
    const userAfterCopy = hotOptions.afterCopy;
    const userAfterCreateRow = hotOptions.afterCreateRow;
    const userAfterCreateCol = hotOptions.afterCreateCol;
    const userAfterAutoGrowCol = hotOptions.afterAutoGrowCol;
    const userAfterRemoveRow = hotOptions.afterRemoveRow;
    const userAfterRemoveCol = hotOptions.afterRemoveCol;
    const userAfterColumnMove = hotOptions.afterColumnMove;
    const userBeforeKeyDown = hotOptions.beforeKeyDown;
    // Structural column edits also shift header labels. They must belong to
    // this table, not to a caller's (possibly frozen or shared) settings.
    const ownColumnHeaders = headers => Array.isArray(headers) ? headers.slice() : headers;
    let colHeadersSetting = ownColumnHeaders(hotOptions.colHeaders);
    let rowHeadersSetting = hotOptions.rowHeaders;
    let nestedHeadersSetting = hotOptions.nestedHeaders;
    let summaryHeaderRevision = -1;
    const refreshSummaryHeaderProjection = ()=>{
      if(!summaryEditor || summaryHeaderRevision === dataRevision) return false;
      const next = summaryEditor.projectHeaders(dataHandle.current);
      summaryHeaderRevision = dataRevision;
      if(JSON.stringify(next) === JSON.stringify(nestedHeadersSetting)) return false;
      nestedHeadersSetting = next;
      instance.__agNestedHeaders = next;
      return true;
    };
    let columnGroupsSetting = Object.prototype.hasOwnProperty.call(overrides || {}, 'columnGroups')
      ? overrides.columnGroups
      : hotOptions.columnGroups;
    // The owner projects the same logical groups used by headers and drag
    // handles. Raw tables retain their existing physical-column behavior.
    let atomicColumnMoves = hotOptions.atomicColumnMoves === true;
    const isSummaryColumnOrderLocked = () => overrides?.lockSummaryStructure === true
      && !(overrides?.allowSummaryGroupReorder === true && atomicColumnMoves);
    const acceptsSourceCell = (row, col, value) => !summaryEditor || summaryEditor.validateCell(row, col, value).status !== 'invalid';
    const headerWidthManager = { invalidateColumns: noop, reset: noop }; // placeholder for compat
    const detectedEnterpriseModules = global.agGrid?.ModuleRegistry?.registeredModules || [];
    if (detectedEnterpriseModules.some(mod => /Enterprise/i.test(mod?.moduleName || ''))) {
      console.error('AG Grid enterprise modules detected. This application is community-only and enterprise support is disabled. Remove ag-grid-enterprise from the dependency tree.');
    }
    const hasEnterprise = false;

    // Structured cells are uncommon, but must be detached as thoroughly as
    // numeric rows: a caller retaining { nested: ... } must not modify the
    // owner's data through a nested reference.
    const cloneCellObject = (value, seen = new WeakMap())=>{
      if(!value || typeof value !== 'object') return value;
      if(seen.has(value)) return seen.get(value);
      if(value instanceof Date) return new Date(value.getTime());
      if(value instanceof RegExp) return new RegExp(value.source, value.flags);
      if(Array.isArray(value)){
        const copy = new Array(value.length);
        seen.set(value, copy);
        for(let i = 0; i < value.length; i++) if(i in value) copy[i] = cloneCellObject(value[i], seen);
        return copy;
      }
      const prototype = Object.getPrototypeOf(value);
      if(prototype === Object.prototype || prototype === null){
        const copy = Object.create(prototype);
        seen.set(value, copy);
        const descriptors = Object.getOwnPropertyDescriptors(value);
        for(const key of Reflect.ownKeys(descriptors)){
          const descriptor = descriptors[key];
          // An accessor is not an ownership-safe data property. Materialize
          // its current value into the detached cell instead of retaining a
          // getter that could observe or mutate another owner's state.
          const cell = Object.prototype.hasOwnProperty.call(descriptor, 'value')
            ? descriptor.value : value[key];
          Object.defineProperty(copy, key, {
            value: cloneCellObject(cell, seen), enumerable: descriptor.enumerable,
            configurable: true, writable: true
          });
        }
        return copy;
      }
      if(typeof global.structuredClone === 'function') return global.structuredClone(value);
      throw new TypeError('HOT cannot adopt a mutable unsupported cell object without structuredClone');
    };
    const isImmutableCell = (value, seen)=>{
      if(!value || typeof value !== 'object') return true;
      if(value instanceof Date || value instanceof Map || value instanceof Set || ArrayBuffer.isView(value)) return false;
      if(!Object.isFrozen(value)) return false;
      const visited = seen || new WeakSet();
      if(visited.has(value)) return true;
      visited.add(value);
      if(!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype
        && Object.getPrototypeOf(value) !== null) return false;
      const descriptors = Object.getOwnPropertyDescriptors(value);
      return Reflect.ownKeys(descriptors).every(key=>{
        const descriptor = descriptors[key];
        return Object.prototype.hasOwnProperty.call(descriptor, 'value')
          && isImmutableCell(descriptor.value, visited);
      });
    };
    const ownCell = value => (!value || typeof value !== 'object')
      ? value
      : (isImmutableCell(value) ? value : cloneCellObject(value));
    const freezeDetachedCell = (value, seen = new WeakSet())=>{
      if(!value || typeof value !== 'object' || seen.has(value)) return value;
      seen.add(value);
      if(Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype
        || Object.getPrototypeOf(value) === null){
        Reflect.ownKeys(value).forEach(key => freezeDetachedCell(value[key], seen));
        Object.freeze(value);
      }
      return value;
    };
    const readCell = value => (value && typeof value === 'object')
      ? freezeDetachedCell(cloneCellObject(value))
      : value;
    const sharedLoadRows = new WeakSet();
    const claimMutableRowAt = (matrix, rowIndex)=>{
      if(!Array.isArray(matrix)){
        return null;
      }
      const r = Number(rowIndex);
      if(!Number.isInteger(r) || r < 0){
        return null;
      }
      while(matrix.length <= r){
        matrix.push([]);
      }
      let row = Array.isArray(matrix[r]) ? matrix[r] : [];
      // A borrowed row can occur at multiple indices (or in a second load).
      // Keep its WeakSet membership: copying one reference does not transfer
      // ownership of any other reference to the same source row.
      if(sharedLoadRows.has(row) || !Object.isExtensible(row)){
        row = row.slice();
        matrix[r] = row;
      }else if(matrix[r] !== row){
        matrix[r] = row;
      }
      return row;
    };
    const ensureMutableRowAt = (matrix, rowIndex, minCols = 0)=>{
      const row = claimMutableRowAt(matrix, rowIndex);
      if(!row) return null;
      const targetCols = Math.max(0, Number(minCols) || 0);
      if(row.length < targetCols){
        row.length = targetCols;
      }
      for(let c = 0; c < row.length; c++){
        if(typeof row[c] === 'undefined'){
          row[c] = '';
        }
      }
      return row;
    };
    const ensureDims = (matrix, targetRows, targetCols)=>{
      // Spare-capacity growth is not a user edit, but both public snapshots
      // and the matrix shape stamp must reflect the additional capacity.
      invalidatePublicMatrixSnapshot();
      const previousRows = matrix.length;
      const previousCols = colCount;
      const totalRows = Math.max(targetRows, matrix.length);
      let maxCols = Math.max(targetCols, minimumInputColumns);
      for(let r = 0; r < matrix.length; r++){
        const row = Array.isArray(matrix[r]) ? matrix[r] : [];
        maxCols = Math.max(maxCols, row.length);
      }
      for(let r = 0; r < totalRows; r++){
        ensureMutableRowAt(matrix, r, maxCols);
      }
      colCount = Math.max(colCount, maxCols);
      if(matrix.length !== previousRows || colCount !== previousCols){
        stampMatrixSignature(matrix, 'ensureDims:capacity');
      }
      return matrix;
    };
    // Ordinary cell writes need editor coordinates, not a rectangular
    // source. Capacity allocation never fills untouched source columns.
    const ensureCellEditCapacity = (matrix, targetRows, targetCols)=>{
      const previousRows = matrix.length;
      const previousCols = colCount;
      while(matrix.length < targetRows) matrix.push([]);
      colCount = Math.max(colCount, minimumInputColumns, targetCols);
      if(matrix.length !== previousRows || colCount !== previousCols){
        invalidatePublicMatrixSnapshot();
        stampMatrixSignature(matrix, 'cell-edit:capacity');
      }
    };
    const readEditableCell = (matrix, row, col)=>{
      const value = matrix[row]?.[col];
      return value === undefined ? '' : value;
    };
    const writeSourceCell = (matrix, rowIndex, col, value)=>{
      const row = claimMutableRowAt(matrix, rowIndex);
      const rowLengthBefore = row.length;
      while(row.length <= col) row.push('');
      row[col] = ownCell(value);
      return {rowLengthBefore, rowLengthAfter:row.length};
    };
    // Prepare ordinary independent source edits on private addressed rows. The
    // owner commit is the only authority that may publish editor geometry.
    const createCellProjection = (source,{sourceProjection=false}={})=>{
      const owner = resolveTabById(instance.__workspaceTabId);
      if(!owner || !Array.isArray(owner.payload?.data)
        || (owner.datasetId && ((!sourceProjection && !global.Main?.session?.isLinkedTableSource?.(instance))
          || global.Main.session.getActiveTab() !== owner || owner.linkedDatasetProjectionPending))
        || hotNS.getOwnedTable(owner) !== instance
        || (!sourceProjection && ((attachedDataViewsManager(instance)?.getAnalysisViewId?.() || 'raw') !== 'raw'
          || instance.__dataViewsReadOnly))
        || isSessionPayloadSyncSuppressedSource(source)
        || isSessionPayloadSyncSuppressedInstance({hotInstance:instance})) return null;
      const original = dataHandle.current;
      const originalCols = colCount;
      const originalRowSetting = rowCount;
      const previousPayload = owner.payload;
      const originalSummary = summaryEditor;
      const originalDeclared = declaredSummarySchema;
      const originalSourceRows = declaredSummaryRows;
      let matrix = original.slice();
      const touched = new Set();
      let nextCols = originalCols;
      let nextRowSetting = originalRowSetting;
      let nextSummary = originalSummary;
      let nextDeclared = originalDeclared;
      let nextSourceRows = originalSourceRows;
      let linkedReprojection = false;
      let published = false;
      const privateRow = row=>{
        if(!touched.has(row)){
          while(matrix.length <= row) matrix.push([]);
          matrix[row] = (matrix[row] || []).slice();
          touched.add(row);
        }
        return matrix[row];
      };
      return {
        typed:!!originalSummary,
        get matrix(){ return matrix; },
        get cols(){ return nextCols; },
        get rowSetting(){ return nextRowSetting; },
        isCurrent:()=>!published && resolveTabById(owner.id) === owner
          && owner.payload === previousPayload && dataHandle.current === original && colCount === originalCols
          && rowCount === originalRowSetting && summaryEditor === originalSummary
          && declaredSummarySchema === originalDeclared && declaredSummaryRows === originalSourceRows,
        ensureCapacity(rows, cols){
          if(nextSummary && cols > nextCols){
            const capacity = Shared.summaryData.editorCapacity(nextSummary.schema,matrix,cols,Math.max(matrix.length,rows));
            matrix.length = capacity.matrix.length;
            for(let row=0; row<matrix.length; row++) matrix[row] = capacity.matrix[row];
            nextCols = matrix[0].length;
            nextRowSetting = capacity.matrix.length;
            nextSummary = Shared.summaryData.createEditorModel(capacity.schema,matrix);
            touched.clear();
            return;
          }
          while(matrix.length < rows) matrix.push([]);
          if(nextSummary) nextRowSetting = Math.max(nextRowSetting,matrix.length);
          nextCols = Math.max(nextCols, minimumInputColumns, cols);
        },
        acceptsCell(row,col,value){ return !nextSummary || nextSummary.validateCell(row,col,value).status !== 'invalid'; },
        summarySource(sourceRows=nextSourceRows){
          const source = Shared.summaryData.projectEditorSource(originalDeclared,matrix,{minimumRows:sourceRows});
          nextSourceRows = source.matrix.length;
          return source;
        },
        write(row,col,value){
          privateRow(row);
          return writeSourceCell(matrix,row,col,value);
        },
        resizeRow(row,length){ privateRow(row).length = length; },
        replace(next,rows,cols){
          matrix = next;
          nextRowSetting = rows;
          nextCols = cols;
          if(nextSummary && cols !== nextSummary.colHeaders.length){
            const capacity = Shared.summaryData.editorCapacity(originalDeclared,next,cols,rows);
            nextSummary = Shared.summaryData.createEditorModel(capacity.schema,capacity.matrix);
          }
          touched.clear();
        },
        admitLinkedSource(payload,forceProjection=false){
          const canonical = payload.data;
          const schema = payload.config?.inputData;
          if(!Array.isArray(canonical) || !!schema !== !!originalSummary) return false;
          if(originalSummary){
            const reader = Shared.summaryData.createSourceReader(schema);
            Shared.summaryData.sourceMatrix(reader.schema,canonical,{fixedRows:canonical.length});
            if(reader.schema.layout !== originalDeclared.layout || reader.schema.orientation !== originalDeclared.orientation) return false;
            nextDeclared = reader.schema;
            nextSourceRows = canonical.length;
            if(forceProjection || JSON.stringify(nextDeclared) !== JSON.stringify(originalDeclared)
              || !Shared.dataViewPersistence.sameRawValues(matrix,canonical)){
              const capacity = Shared.summaryData.editorCapacity(nextDeclared,canonical,nextCols,Math.max(nextRowSetting,matrix.length));
              matrix = capacity.matrix;
              nextCols = matrix[0].length;
              nextRowSetting = matrix.length;
              nextSummary = Shared.summaryData.createEditorModel(capacity.schema,matrix);
              linkedReprojection = true;
            }
          }else if(forceProjection || !Shared.dataViewPersistence.sameRawValues(matrix,canonical)){
            const rows = Math.max(matrix.length,canonical.length);
            matrix = Array.from({length:rows},(_,row)=>(canonical[row] || []).slice());
            nextCols = canonical.reduce((width,row)=>Math.max(width,row.length),nextCols);
            nextRowSetting = Math.max(nextRowSetting,rows);
            linkedReprojection = true;
          }
          return true;
        },
        captureHistory(range){ return captureCanonicalCellHistory({data:original},{data:matrix},[],range,!!originalSummary); },
        captureExtent(){
          if(original.length === matrix.length && originalCols === nextCols && originalRowSetting === nextRowSetting) return null;
          const rows = [];
          for(let row=0; row<Math.max(original.length,matrix.length); row++){
            const before = original[row]?.length || 0, after = matrix[row]?.length || 0;
            if(before !== after) rows.push({row,before,after});
          }
          return {
            before:{dataRows:original.length,cols:originalCols,rowSetting:originalRowSetting},
            after:{dataRows:matrix.length,cols:nextCols,rowSetting:nextRowSetting}, rows
          };
        },
        publish(){
          published = true;
          data = dataHandle.current = matrix;
          colCount = nextCols;
          rowCount = nextRowSetting;
          declaredSummarySchema = nextDeclared;
          declaredSummaryRows = nextSourceRows;
          if(nextSummary !== originalSummary) setSummaryEditor(nextSummary.schema,matrix);
          if(linkedReprojection){
            markDataRevision('linked-source-accepted');
            syncFormulaModelActivityFromMatrix('linked-source-accepted');
            colHeaders = resolveColHeaders(colCount);
            syncRowData(instance.gridApi);
            rebuildColumns(instance.gridApi);
          }else this.afterPublish?.();
        }
      };
    };
    const prepareCellProjection = source => pasteTransaction ? pasteTransaction.preparedEditor
      : createCellProjection(source);
    const requiresLinkedCellPreparation = source => global.Main?.session?.isLinkedTableSource?.(instance)
      && !isSessionPayloadSyncSuppressedSource(source)
      && !isSessionPayloadSyncSuppressedInstance({hotInstance:instance});
    const refuseCellMutation = ()=>{
      if(pasteTransaction) pasteTransaction.refused = true;
      return false;
    };
    const adoptMatrixForLoad = (matrix, targetRows, targetCols)=>{
      const source = Array.isArray(matrix) ? matrix : [];
      const totalRows = Math.max(Math.max(0, Number(targetRows) || 0), source.length);
      const adopted = new Array(totalRows);
      let maxCols = Math.max(Math.max(0, Number(targetCols) || 0), minimumInputColumns);
      for(let r = 0; r < totalRows; r++){
        const row = Array.isArray(source[r]) ? source[r] : [];
        // Only demonstrably immutable DataViews rows may be borrowed. All
        // mutable caller rows are copied on adoption, not on each read.
        const borrowed = Object.isFrozen(row)
          && row.every(value => isImmutableCell(value));
        adopted[r] = borrowed ? row : row.map(ownCell);
        if(borrowed) sharedLoadRows.add(row);
        if(row.length > maxCols) maxCols = row.length;
      }
      colCount = Math.max(colCount, maxCols);
      return adopted;
    };

    const getMatrixShape = (matrix)=>{
      if(!Array.isArray(matrix)){
        return { rows: 0, cols: 0 };
      }
      let maxCols = 0;
      for(let r = 0; r < matrix.length; r++){
        const row = Array.isArray(matrix[r]) ? matrix[r] : [];
        if(row.length > maxCols){
          maxCols = row.length;
        }
      }
      return { rows: matrix.length, cols: maxCols };
    };
    const isMeaningfulValue = (value)=>{
      if(value === null || value === undefined){
        return false;
      }
      if(typeof value === 'number'){
        return Number.isFinite(value);
      }
      if(typeof value === 'string'){
        return value.trim().length > 0;
      }
      return true;
    };
    const normalizeValueForComparison = (value)=>{
      if(value === null || value === undefined){
        return { type: 'empty', value: '' };
      }
      if(typeof value === 'number'){
        return Number.isFinite(value)
          ? { type: 'number', value }
          : { type: 'other', value: String(value) };
      }
      if(typeof value === 'string'){
        const trimmed = value.trim();
        if(!trimmed){
          return { type: 'empty', value: '' };
        }
        const parser = Shared.dataTransforms?.toFiniteNumber;
        const num = typeof parser === 'function' ? parser(trimmed) : Number(trimmed);
        if(Number.isFinite(num)){
          return { type: 'number', value: num };
        }
        return { type: 'string', value: trimmed };
      }
      if(typeof value === 'boolean'){
        return { type: 'string', value: value ? 'true' : 'false' };
      }
      return { type: 'other', value: String(value) };
    };
    const valuesMatchForChange = (prevValue, nextValue)=>{
      const prev = normalizeValueForComparison(prevValue);
      const next = normalizeValueForComparison(nextValue);
      if(prev.type !== next.type){
        return false;
      }
      if(prev.type === 'number'){
        return Object.is(prev.value, next.value);
      }
      return prev.value === next.value;
    };
    const getMatrixFilledShape = (matrix)=>{
      if(!Array.isArray(matrix) || !matrix.length){
        return { rows: 0, cols: 0 };
      }
      let lastRow = -1;
      let lastCol = -1;
      for(let r = matrix.length - 1; r >= 0; r -= 1){
        const row = Array.isArray(matrix[r]) ? matrix[r] : [];
        let rowHasData = false;
        for(let c = row.length - 1; c >= 0; c -= 1){
          if(isMeaningfulValue(row[c])){
            rowHasData = true;
            if(c > lastCol){
              lastCol = c;
            }
          }
        }
        if(lastRow < 0 && rowHasData){
          lastRow = r;
        }
      }
      return { rows: Math.max(0, lastRow + 1), cols: Math.max(0, lastCol + 1) };
    };
    const trimMatrixToShape = (matrix, shape)=>{
      if(!Array.isArray(matrix)){
        return [];
      }
      const rows = Math.max(0, Number(shape?.rows) || 0);
      const cols = Math.max(0, Number(shape?.cols) || 0);
      if(rows === 0){
        return [];
      }
      const trimmed = [];
      for(let r = 0; r < rows; r++){
        const row = Array.isArray(matrix[r]) ? matrix[r] : [];
        trimmed.push(cols > 0 ? row.slice(0, cols) : []);
      }
      return trimmed;
    };

    let data = baseData ? ensureDims(adoptMatrixForLoad(baseData, rowCount, colCount), rowCount, colCount)
      : createEmptyData(rowCount, colCount);
    const baseRowCount = rowCount;
    const baseColCount = colCount;
    const dataHandle = {
      current: data,
      ensureMutableRow(rowIndex, minCols){
        return ensureMutableRowAt(dataHandle.current, rowIndex, minCols);
      },
      markDataChanged(reason){
        return markDataRevision(reason || 'dataHandle');
      },
      adoptCell(value){ return ownCell(value); },
      readCell(value){ return readCell(value); }
    };
    const resolveCurrentRawCellValue = (physicalRow, physicalCol)=>{
      const row = Number(physicalRow);
      const col = Number(physicalCol);
      if(!Number.isInteger(row) || row < 0 || !Number.isInteger(col) || col < 0){
        return undefined;
      }
      const rowValues = Array.isArray(dataHandle.current?.[row]) ? dataHandle.current[row] : null;
      return rowValues ? rowValues[col] : undefined;
    };
    stampMatrixSignature(data, 'initial');
    const getPublicMatrix = ()=>{
      if(publicMatrixSnapshot) return publicMatrixSnapshot;
      const current = dataHandle.current;
      const snapshot = current.map(row=>{
        if(Object.isFrozen(row) && row.every(value=>isImmutableCell(value))) return row;
        const copy = row.map(readCell);
        return Object.freeze(copy);
      });
      Object.defineProperties(snapshot, {
        __graphitixMatrixSignature: { value: current.__graphitixMatrixSignature, enumerable: false },
        __graphitixMatrixRevision: { value: dataRevision, enumerable: false }
      });
      publicMatrixSnapshot = Object.freeze(snapshot);
      return publicMatrixSnapshot;
    };
    const formulaEvaluationState = {
      enabled: !!enableFormulaEvaluation,
      model: null,
      dirty: false,
      active: false,
      headerRows: Math.max(0, Number(headerRowCount) || 0),
      a1RowOffset: Math.max(0, Number(getFormulaA1RowOffset()) || 0),
      unavailableLogged: false,
      createdLogged: false
    };
    const isFormulaLikeValue = value => {
      if(typeof value !== 'string'){
        return false;
      }
      return value.trim().startsWith('=');
    };
    const matrixContainsFormulaValue = matrix => {
      if(!Array.isArray(matrix)){
        return false;
      }
      const startRow = Math.max(0, Number(headerRowCount) || 0);
      for(let row = startRow; row < matrix.length; row += 1){
        const rowData = Array.isArray(matrix[row]) ? matrix[row] : [];
        for(let col = 0; col < rowData.length; col += 1){
          if(isFormulaLikeValue(rowData[col])){
            return true;
          }
        }
      }
      return false;
    };
    const isFormulaEvaluationDebugEnabled = ()=>(
      typeof Shared.isDebugEnabled === 'function'
      && Shared.isDebugEnabled()
    );
    const logFormulaEvaluationDebug = (message, payload)=>{
      if(!isFormulaEvaluationDebugEnabled()){
        return;
      }
      try{
        hotDebug(message, payload || {});
      }catch(err){
        // ignore debug logging failures
      }
    };
    const markFormulaModelDirty = (reason)=>{
      if(!formulaEvaluationState.enabled || !formulaEvaluationState.active){
        return;
      }
      formulaEvaluationState.dirty = true;
      if(isFormulaEvaluationDebugEnabled()){
        logFormulaEvaluationDebug('Debug: Shared.hot formula model marked dirty', {
          debugLabel,
          reason: reason || 'unspecified'
        });
      }
    };
    const ensureFormulaModel = (reason)=>{
      if(!formulaEvaluationState.enabled){
        return null;
      }
      const formulaNS = Shared.formulaEngine || {};
      if(typeof formulaNS.createModel !== 'function'){
        if(!formulaEvaluationState.unavailableLogged){
          formulaEvaluationState.unavailableLogged = true;
          console.warn('Shared.hot formula evaluation requested but Shared.formulaEngine.createModel is unavailable', { debugLabel });
        }
        return null;
      }
      const nextHeaderRows = Math.max(0, Number(headerRowCount) || 0);
      const nextA1RowOffset = Math.max(0, Number(getFormulaA1RowOffset()) || 0);
      const shouldRecreate = !formulaEvaluationState.model
        || formulaEvaluationState.headerRows !== nextHeaderRows
        || formulaEvaluationState.a1RowOffset !== nextA1RowOffset;
      if(!shouldRecreate){
        return formulaEvaluationState.model;
      }
      formulaEvaluationState.headerRows = nextHeaderRows;
      formulaEvaluationState.a1RowOffset = nextA1RowOffset;
      formulaEvaluationState.model = formulaNS.createModel({
        headerRows: nextHeaderRows,
        a1RowOffset: nextA1RowOffset,
        debugLog: (msg, details)=>{
          if(!isFormulaEvaluationDebugEnabled()){
            return;
          }
          hotDebug('Debug: Shared.hot formula model', {
            debugLabel,
            reason: reason || 'ensure',
            message: msg,
            details: details || null
          });
        }
      });
      formulaEvaluationState.dirty = true;
      if(!formulaEvaluationState.createdLogged || isFormulaEvaluationDebugEnabled()){
        formulaEvaluationState.createdLogged = true;
        logFormulaEvaluationDebug('Debug: Shared.hot formula model created', {
          debugLabel,
          reason: reason || 'ensure',
          headerRows: nextHeaderRows,
          a1RowOffset: nextA1RowOffset
        });
      }
      return formulaEvaluationState.model;
    };
    const deactivateFormulaModel = reason => {
      formulaEvaluationState.active = false;
      formulaEvaluationState.dirty = false;
      logFormulaEvaluationDebug('Debug: Shared.hot formula model deactivated', {
        debugLabel,
        reason: reason || 'formula-none'
      });
    };
    const activateFormulaModel = reason => {
      if(!formulaEvaluationState.enabled){
        return false;
      }
      formulaEvaluationState.active = true;
      formulaEvaluationState.dirty = true;
      logFormulaEvaluationDebug('Debug: Shared.hot formula model activated', {
        debugLabel,
        reason: reason || 'formula-detected'
      });
      return true;
    };
    const syncFormulaModelActivityFromMatrix = reason => {
      if(!formulaEvaluationState.enabled){
        return false;
      }
      if(!matrixContainsFormulaValue(dataHandle.current || [])){
        deactivateFormulaModel(reason || 'matrix-without-formulas');
        return false;
      }
      formulaEvaluationState.active = true;
      formulaEvaluationState.dirty = true;
      rebuildFormulaModelFromMatrix(reason || 'matrix-sync');
      return true;
    };
    const rebuildFormulaModelFromMatrix = (reason)=>{
      const model = ensureFormulaModel(reason || 'rebuild');
      if(!model){
        return false;
      }
      try{
        model.rebuildFromMatrix(dataHandle.current || []);
        formulaEvaluationState.dirty = false;
        logFormulaEvaluationDebug('Debug: Shared.hot formula model rebuilt', {
          debugLabel,
          reason: reason || 'rebuild',
          rows: Array.isArray(dataHandle.current) ? dataHandle.current.length : 0,
          cols: colCount
        });
        return true;
      }catch(err){
        formulaEvaluationState.dirty = true;
        console.error('Shared.hot formula model rebuild failed', {
          debugLabel,
          reason: reason || 'rebuild',
          message: err?.message || String(err)
        });
        return false;
      }
    };
    const ensureFormulaModelCurrent = (reason)=>{
      if(!formulaEvaluationState.enabled){
        return null;
      }
      const model = ensureFormulaModel(reason || 'ensure-current');
      if(!model){
        return null;
      }
      if(formulaEvaluationState.dirty){
        rebuildFormulaModelFromMatrix(reason || 'ensure-current');
      }
      return formulaEvaluationState.model;
    };
    const setFormulaModelRawCell = (physicalRow, physicalCol, value, reason)=>{
      if(!formulaEvaluationState.enabled){
        return false;
      }
      const row = Number(physicalRow);
      const col = Number(physicalCol);
      if(!Number.isInteger(row) || row < 0 || !Number.isInteger(col) || col < 0){
        return false;
      }
      if(!formulaEvaluationState.active){
        if(!isFormulaLikeValue(value)){
          return false;
        }
        formulaEvaluationState.active = true;
        formulaEvaluationState.dirty = true;
        return rebuildFormulaModelFromMatrix(reason || 'set-cell-first-formula');
      }
      const model = ensureFormulaModel(reason || 'set-cell');
      if(!model){
        return false;
      }
      if(formulaEvaluationState.dirty){
        return false;
      }
      try{
        model.setCellRaw(row, col, value);
        formulaEvaluationState.active = typeof model.hasFormulas === 'function'
          ? model.hasFormulas()
          : true;
        formulaEvaluationState.dirty = false;
        return true;
      }catch(err){
        console.error('Shared.hot formula model setCellRaw failed', {
          debugLabel,
          reason: reason || 'set-cell',
          row,
          col,
          message: err?.message || String(err)
        });
        formulaEvaluationState.dirty = true;
        return false;
      }
    };
    const resolveFormulaDisplayValue = (physicalRow, physicalCol, fallbackValue)=>{
      if(!formulaEvaluationState.enabled){
        return fallbackValue;
      }
      const row = Number(physicalRow);
      const col = Number(physicalCol);
      if(!Number.isInteger(row) || row < 0 || !Number.isInteger(col) || col < 0){
        return fallbackValue;
      }
      if(isHeaderRow(row)){
        return fallbackValue;
      }
      if(!formulaEvaluationState.active && !isFormulaLikeValue(fallbackValue)){
        return fallbackValue;
      }
      if(!formulaEvaluationState.active){
        activateFormulaModel('resolve-display-formula');
      }
      const model = ensureFormulaModelCurrent('resolve-display');
      if(!model){
        return fallbackValue;
      }
      return model.getResolvedAt(row, col);
    };
    recordCall('construct', { containerId: container?.id || null, rows: data.length, cols: colCount });
    const resolveColHeaders = (count)=>{
      if(Array.isArray(colHeadersSetting)){
        return colHeadersSetting.slice(0, count).concat(Array.from({ length: Math.max(0, count - colHeadersSetting.length) }, (_, idx)=>toExcelColumnLabel(colHeadersSetting.length + idx)));
      }
      if(typeof colHeadersSetting === 'function'){
        return Array.from({ length: count }, (_, idx)=>{
          try{
            const label = colHeadersSetting(idx);
            return label == null ? '' : String(label);
          }catch(err){
            return toExcelColumnLabel(idx);
          }
        });
      }
      if(colHeadersSetting === false){
        return null;
      }
      return buildExcelColHeaders(count);
    };
    let colHeaders = resolveColHeaders(colCount);
    let colHeadersEnabled = colHeadersSetting !== false;
    let rowHeadersEnabled = rowHeadersSetting !== false;

    const exclusionController = createExclusionController(()=>instance, debugLabel, (scope, detail = {})=>{
      const normalizedScope = scope || 'change';
      if(!detail.admitted) syncOwnerTabPayloadExclusions(instance, exclusionController.exportState(), `table-exclusions-${normalizedScope}`, {
        source: detail.source || null,
        scope: normalizedScope
      });
      if(detail.syncOnly !== true){
        triggerSchedule('exclusion-change', { ...detail, scope: normalizedScope });
      }
    },(next,install,scope,source)=>admitRawOwnerExclusions(instance,next,install,scope,source));
    const FILTER_STATE_EVENT = 'hot:filter-state-changed';
    let activeColumnFilters = new Map();
    let compiledColumnFilters = new Map();
    let fallbackDisplayedPhysicalRows = null;
    let pendingFilterChangeMeta = null;

    const isBlankFilterValue = (value)=>{
      if(value == null){
        return true;
      }
      return typeof value === 'string' && value.trim() === '';
    };

    const serializeFilterCellValue = (value)=>{
      if(isBlankFilterValue(value)){
        return '__blank__';
      }
      if(typeof value === 'number' && Number.isFinite(value)){
        return `n:${String(value)}`;
      }
      if(typeof value === 'boolean'){
        return `b:${value ? '1' : '0'}`;
      }
      return `s:${String(value)}`;
    };

    const formatFilterCellValue = (value)=>{
      if(isBlankFilterValue(value)){
        return '(Blanks)';
      }
      return String(value);
    };

    const coerceFilterNumber = (value)=>{
      if(typeof value === 'number'){
        return Number.isFinite(value) ? value : null;
      }
      if(typeof value === 'string'){
        const trimmed = value.trim();
        if(!trimmed){
          return null;
        }
        const parser = Shared.dataTransforms?.toFiniteNumber;
        const num = typeof parser === 'function' ? parser(trimmed) : Number(trimmed.replace(',', '.'));
        return Number.isFinite(num) ? num : null;
      }
      return null;
    };

    const getFilterCellDisplayValue = (physicalRow, physicalCol)=>{
      const rawValue = Array.isArray(dataHandle.current?.[physicalRow])
        ? dataHandle.current[physicalRow][physicalCol]
        : '';
      return resolveFormulaDisplayValue(physicalRow, physicalCol, rawValue);
    };

    const buildColumnFilterContext = (physicalCol)=>{
      const rowTotal = Array.isArray(dataHandle.current) ? dataHandle.current.length : 0;
      const uniqueMap = new Map();
      const numericValues = [];
      let numericCount = 0;
      let textCount = 0;
      for(let physicalRow = 0; physicalRow < rowTotal; physicalRow += 1){
        if(isHeaderRow(physicalRow)){
          continue;
        }
        const value = getFilterCellDisplayValue(physicalRow, physicalCol);
        const key = serializeFilterCellValue(value);
        const existing = uniqueMap.get(key);
        if(existing){
          existing.count += 1;
        }else{
          uniqueMap.set(key, {
            key,
            value,
            label: formatFilterCellValue(value),
            count: 1,
            blank: isBlankFilterValue(value)
          });
        }
        if(isBlankFilterValue(value)){
          continue;
        }
        const numericValue = coerceFilterNumber(value);
        if(numericValue !== null){
          numericValues.push(numericValue);
          numericCount += 1;
        }else{
          textCount += 1;
        }
      }
      const uniqueOptions = Array.from(uniqueMap.values()).sort((left, right)=>{
        if(left.blank && !right.blank){
          return 1;
        }
        if(!left.blank && right.blank){
          return -1;
        }
        const leftNumber = coerceFilterNumber(left.value);
        const rightNumber = coerceFilterNumber(right.value);
        if(leftNumber !== null && rightNumber !== null){
          return leftNumber - rightNumber;
        }
        return String(left.label).localeCompare(String(right.label), undefined, { sensitivity: 'base', numeric: true });
      });
      const columnType = numericCount > 0 && textCount === 0
        ? 'numeric'
        : (numericCount === 0 ? 'text' : 'mixed');
      return {
        physicalCol,
        uniqueOptions,
        numericValues,
        numericCount,
        textCount,
        columnType
      };
    };

    const exportActiveFilterState = ()=>{
      if(!activeColumnFilters.size){
        return EMPTY_FILTER_STATE;
      }
      const columns = {};
      activeColumnFilters.forEach((model, colId)=>{
        const cloned = cloneFilterModel(model);
        if(cloned){
          columns[colId] = cloned;
        }
      });
      if(!Object.keys(columns).length){
        return EMPTY_FILTER_STATE;
      }
      return {
        version: FILTER_VERSION,
        columns
      };
    };

    const dispatchFilterStateChanged = (reason)=>{
      const docLocal = container?.ownerDocument || document;
      const winLocal = docLocal?.defaultView || global;
      if(typeof winLocal?.CustomEvent !== 'function' || typeof container?.dispatchEvent !== 'function'){
        return;
      }
      try{
        container.dispatchEvent(new winLocal.CustomEvent(FILTER_STATE_EVENT, {
          detail: {
            reason: reason || 'filter',
            state: exportActiveFilterState()
          }
        }));
      }catch(err){
        // ignore event dispatch failures
      }
    };

    const buildCompiledColumnFilter = (colId, model)=>{
      const physicalCol = Number(colId.slice(1));
      if(!Number.isInteger(physicalCol) || physicalCol < 0 || physicalCol >= colCount){
        return null;
      }
      const clonedModel = cloneFilterModel(model);
      if(!clonedModel){
        return null;
      }
      const context = buildColumnFilterContext(physicalCol);
      if(clonedModel.kind === FILTER_KIND_SET){
        const selected = normalizeFilterSelectionValues(clonedModel.selected);
        const availableKeys = context.uniqueOptions.map(option => option.key);
        const allSelected = availableKeys.length > 0
          && availableKeys.every(key => selected.indexOf(key) !== -1);
        if(allSelected){
          return null;
        }
        const selectedSet = new Set(selected);
        return {
          colId,
          physicalCol,
          model: {
            kind: FILTER_KIND_SET,
            selected
          },
          context,
          evaluator(physicalRow){
            if(isHeaderRow(physicalRow)){
              return true;
            }
            const value = getFilterCellDisplayValue(physicalRow, physicalCol);
            return selectedSet.has(serializeFilterCellValue(value));
          }
        };
      }
      const operator = normalizeFilterOperator(clonedModel.operator);
      if(!operator){
        return null;
      }
      const textValue = String(clonedModel.value == null ? '' : clonedModel.value).trim();
      const textValueLower = textValue.toLowerCase();


      const numericValue = coerceFilterNumber(clonedModel.value);
      const numericValueTo = coerceFilterNumber(clonedModel.valueTo);
      let threshold = null;
      let average = null;
      if(operator === 'topN'){
        const count = Math.max(1, Math.floor(coerceFilterNumber(clonedModel.value) || 10));
        const sortedDescending = context.numericValues.slice().sort((a, b)=>b - a);
        if(!sortedDescending.length){
          return null;
        }
        threshold = sortedDescending[Math.min(sortedDescending.length - 1, count - 1)];
      }
      if(operator === 'aboveAverage' || operator === 'belowAverage'){
        if(!context.numericValues.length){
          return null;
        }
        average = context.numericValues.reduce((sum, value)=>sum + value, 0) / context.numericValues.length;
      }
      if((operator === 'greaterThan'
        || operator === 'greaterThanOrEqual'
        || operator === 'lessThan'
        || operator === 'lessThanOrEqual'
        || operator === 'between')
        && numericValue === null){
        return null;
      }
      if(operator === 'between' && numericValueTo === null){
        return null;
      }
      if((operator === 'contains'
        || operator === 'notContains'
        || operator === 'startsWith'
        || operator === 'endsWith'
        || operator === 'equals'
        || operator === 'notEqual')
        && !textValue
        && numericValue === null
        && operator !== 'equals'
        && operator !== 'notEqual'){
        return null;
      }
      const evaluator = (physicalRow)=>{
        if(isHeaderRow(physicalRow)){
          return true;
        }
        const value = getFilterCellDisplayValue(physicalRow, physicalCol);
        const blank = isBlankFilterValue(value);
        if(operator === 'isBlank'){
          return blank;
        }
        if(operator === 'isNotBlank'){
          return !blank;
        }
        if(blank){
          return false;
        }
        const cellNumber = coerceFilterNumber(value);
        const cellText = String(value).trim();
        const cellTextLower = cellText.toLowerCase();
        switch(operator){
          case 'equals':
            if(numericValue !== null && cellNumber !== null){
              return cellNumber === numericValue;
            }
            return cellTextLower === (numericValue !== null ? String(numericValue).toLowerCase() : textValueLower);
          case 'notEqual':
            if(numericValue !== null && cellNumber !== null){
              return cellNumber !== numericValue;
            }
            return cellTextLower !== (numericValue !== null ? String(numericValue).toLowerCase() : textValueLower);
          case 'contains':
            return textValueLower ? cellTextLower.includes(textValueLower) : true;
          case 'notContains':
            return textValueLower ? !cellTextLower.includes(textValueLower) : true;
          case 'startsWith':
            return textValueLower ? cellTextLower.startsWith(textValueLower) : true;
          case 'endsWith':
            return textValueLower ? cellTextLower.endsWith(textValueLower) : true;
          case 'greaterThan':
            return cellNumber !== null && cellNumber > numericValue;
          case 'greaterThanOrEqual':
            return cellNumber !== null && cellNumber >= numericValue;
          case 'lessThan':
            return cellNumber !== null && cellNumber < numericValue;
          case 'lessThanOrEqual':
            return cellNumber !== null && cellNumber <= numericValue;
          case 'between': {
            if(cellNumber === null){
              return false;
            }
            const min = Math.min(numericValue, numericValueTo);
            const max = Math.max(numericValue, numericValueTo);
            return cellNumber >= min && cellNumber <= max;
          }
          case 'topN':
            return cellNumber !== null && threshold !== null && cellNumber >= threshold;
          case 'aboveAverage':
            return cellNumber !== null && average !== null && cellNumber > average;
          case 'belowAverage':
            return cellNumber !== null && average !== null && cellNumber < average;
          default:
            return true;
        }
      };
      return {
        colId,
        physicalCol,
        model: clonedModel,
        context,
        evaluator
      };
    };

    const rebuildCompiledColumnFilters = ()=>{
      const nextCompiled = new Map();
      activeColumnFilters.forEach((model, colId)=>{
        const compiled = buildCompiledColumnFilter(colId, model);
        if(compiled){
          nextCompiled.set(colId, compiled);
        }
      });
      compiledColumnFilters = nextCompiled;
      if(!compiledColumnFilters.size){
        fallbackDisplayedPhysicalRows = null;
        return;
      }
      const nextRows = [];
      const totalRows = Array.isArray(dataHandle.current) ? dataHandle.current.length : 0;
      for(let physicalRow = 0; physicalRow < totalRows; physicalRow += 1){
        if(isPinnedPhysicalRow(physicalRow)){
          nextRows.push(physicalRow);
          continue;
        }
        let include = true;
        compiledColumnFilters.forEach(compiled=>{
          if(include && !compiled.evaluator(physicalRow)){
            include = false;
          }
        });
        if(include){
          nextRows.push(physicalRow);
        }
      }
      fallbackDisplayedPhysicalRows = nextRows;
    };

    const pruneActiveColumnFilters = ()=>{
      if(!activeColumnFilters.size){
        return false;
      }
      const nextFilters = new Map();
      let changed = false;
      activeColumnFilters.forEach((model, colId)=>{
        const physicalCol = Number(colId.slice(1));
        if(!Number.isInteger(physicalCol) || physicalCol < 0 || physicalCol >= colCount){
          changed = true;
          return;
        }
        const cloned = cloneFilterModel(model);
        if(!cloned){
          changed = true;
          return;
        }
        nextFilters.set(colId, cloned);
      });
      if(!changed && nextFilters.size === activeColumnFilters.size){
        return false;
      }
      activeColumnFilters = nextFilters;
      return true;
    };

    const syncSelectionToFilteredRows = ()=>{
      const visibleRows = Math.max(0, getVisualRowCount());
      if(visibleRows <= 0){
        lastRange = null;
        normalizedSelectionRange = null;
        clearSelectionRangeOverride();
        setClipboardOutlineState(null, 'filter-empty', { render: false });
        clearSelectedHeaderColumns();
        return;
      }
      const normalized = getEffectiveSelectionRange();
      if(!normalized){
        return;
      }
      const lastVisibleRow = visibleRows - 1;
      const clamped = {
        from: {
          row: Math.max(0, Math.min(lastVisibleRow, normalized.from.row)),
          col: normalized.from.col
        },
        to: {
          row: Math.max(0, Math.min(lastVisibleRow, normalized.to.row)),
          col: normalized.to.col
        }
      };
      setLastRange(clamped);
      if(selectionRangeOverride){
        setSelectionRangeOverride(clamped);
      }
    };

    const applyColumnFilterRefreshLocally = (reason, options = {})=>{
      syncSelectionToFilteredRows();
      renderAg(instance?.gridApi || null);
      if(options.schedule !== false){
        triggerSchedule('filter-change', { source: reason || 'filter-change' });
      }
    };

    const notifyColumnFiltersChanged = (reason, options = {})=>{
      if(instance?.__destroyed){
        return;
      }
      pruneActiveColumnFilters();
      rebuildCompiledColumnFilters();
      dispatchFilterStateChanged(reason);
      const apiRef = instance?.gridApi || null;
      const columnStateApi = instance?.columnApi || apiRef?.columnApi || null;
      if(typeof columnStateApi?.refreshHeader === 'function'){
        try{
          columnStateApi.refreshHeader();
        }catch(err){
          // ignore header refresh failures
        }
      }else if(typeof apiRef?.refreshHeader === 'function'){
        try{
          apiRef.refreshHeader();
        }catch(err){
          // ignore header refresh failures
        }
      }
      pendingFilterChangeMeta = {
        reason: reason || 'filter-change',
        schedule: options.schedule !== false
      };
      if(apiRef && typeof apiRef.onFilterChanged === 'function'){
        try{
          apiRef.onFilterChanged();
          return;
        }catch(err){
          // fall through to local refresh path
        }
      }
      applyColumnFilterRefreshLocally(reason, options);
      pendingFilterChangeMeta = null;
    };
    const refreshColumnFiltersForDataMutation = (reason)=>{
      if(!activeColumnFilters.size && !compiledColumnFilters.size){
        return;
      }
      notifyColumnFiltersChanged(reason, { schedule: false });
    };

    const hooks = {
      afterChange: [],
      afterLoadData: [],
      afterSelectionEnd: [],
      afterPaste: [],
      afterCopy: [],
      afterCreateRow: [],
      afterCreateCol: [],
      afterAutoGrowCol: [],
      afterRemoveRow: [],
      afterRemoveCol: [],
      afterColumnMove: [],
      beforeKeyDown: []
    };
    const addHook = (name, fn)=>{
      if(!fn || typeof fn !== 'function' || !hooks[name]){
        return;
      }
      hooks[name].push(fn);
    };
    const fireHook = (name, ...args)=>{
      if(!hooks[name]){
        return;
      }
      for(let i = 0; i < hooks[name].length; i++){
        try{
          hooks[name][i](...args);
        }catch(err){
          console.error(`Shared.hot AG hook error (${name})`, err);
        }
      }
    };

    addHook('afterChange', userAfterChange);
    addHook('afterLoadData', userAfterLoadData);
    addHook('afterSelectionEnd', userAfterSelectionEnd);
    addHook('afterPaste', userAfterPaste);
    addHook('afterCopy', userAfterCopy);
    addHook('afterCreateRow', userAfterCreateRow);
    addHook('afterCreateCol', userAfterCreateCol);
    addHook('afterAutoGrowCol', userAfterAutoGrowCol);
    addHook('afterRemoveRow', userAfterRemoveRow);
    addHook('afterRemoveCol', userAfterRemoveCol);
    addHook('afterColumnMove', userAfterColumnMove);
    addHook('beforeKeyDown', userBeforeKeyDown);

    const hotInstanceId = `hot-${++hotNS.__instanceSeq}`;
    let lastRange = null;
    let normalizedSelectionRange = null;
    let selectedHeaderColumns = new Set();
    let selectedHeaderPhysicalRows = new Set();
    let keyboardShortcutRegistration = null;
    let asyncClipboardPasteToken = null;
    let nativeClipboardPasteCatcher = null;
    let nativeClipboardPasteToken = null;
    let clipboardPermissionStatus = null;
    let clipboardPermissionChangeHandler = null;
    let clipboardPermissionGeneration = 0;
    let clipboardOutlineState = null;
    let normalizedClipboardOutlineRanges = [];
    const selectionOutlines = [];
    const clipboardOutlines = [];
    let fillHandle = null;
    let selectionDecorationFrameId = null;
    let nativeSelectionObserver = null;
    const nativeSelectionLayers = new Map();
    let isFillHandleDragging = false;
    let fillDragStartSelection = null;
    let fillDragDirection = null;
    let fillDragStartPoint = null;
    let fillPreviewRange = null;
    let normalizedFillPreviewRange = null;
    let fillDragRafPending = false;
    let pendingFillTarget = null;
    let fillDragButtonsSeen = false;
    let fillDragLastPointer = null;
    let fillAutoScrollRafId = null;
    let selectionDragLastPointer = null;
    let selectionAutoScrollRafId = null;
    let selectionRangeOverride = null;
    let pasteSelectionLockRange = null;
    let pendingSelectionReassertRange = null;
    let pendingSelectionReassertReason = null;
    let selectionReassertScheduled = false;

    const normalizeRange = (range)=>{
      if(!range || !range.from || !range.to){
        return null;
      }
      const fromRow = Number(range.from.row);
      const fromCol = Number(range.from.col);
      const toRow = Number(range.to.row);
      const toCol = Number(range.to.col);
      if(!Number.isInteger(fromRow) || !Number.isInteger(fromCol) || !Number.isInteger(toRow) || !Number.isInteger(toCol)){
        return null;
      }
      return {
        from: { row: Math.min(fromRow, toRow), col: Math.min(fromCol, toCol) },
        to: { row: Math.max(fromRow, toRow), col: Math.max(fromCol, toCol) }
      };
    };

    const setLastRange = (range)=>{
      lastRange = range || null;
      normalizedSelectionRange = normalizeRange(lastRange);
      scheduleSelectionDecorationRender();
    };

    const setSelectionRangeOverride = (range)=>{
      const normalized = normalizeRange(range);
      selectionRangeOverride = normalized
        ? {
            from: { row: normalized.from.row, col: normalized.from.col },
            to: { row: normalized.to.row, col: normalized.to.col }
          }
        : null;
      scheduleSelectionDecorationRender();
    };

    const clearSelectionRangeOverride = ()=>{
      if(!selectionRangeOverride){
        return;
      }
      selectionRangeOverride = null;
      scheduleSelectionDecorationRender();
    };

    const getEffectiveSelectionRange = ()=>{
      return selectionRangeOverride || normalizedSelectionRange || normalizeRange(lastRange);
    };

    const syncGridApiSelectionToRange = (api, range, options = {})=>{
      const normalized = normalizeRange(range);
      if(!api || !normalized){
        return false;
      }
      const anchorColId = `c${normalized.from.col}`;
      let synced = false;
      if(hasEnterprise){
        try{
          if(typeof api.clearRangeSelection === 'function'){
            api.clearRangeSelection();
            synced = true;
          }
        }catch(err){
          // best-effort only
        }
        try{
          if(typeof api.addCellRange === 'function'){
            const pinnedOffset = usePinnedRows ? pinRowCount : 0;
            if(normalized.from.row >= pinnedOffset){
              api.addCellRange({
                rowStartIndex: normalized.from.row - pinnedOffset,
                rowEndIndex: normalized.to.row - pinnedOffset,
                columnStart: `c${normalized.from.col}`,
                columnEnd: `c${normalized.to.col}`
              });
              synced = true;
            }
          }
        }catch(err){
          // best-effort only
        }
      }
      try{
        if(typeof api.setFocusedCell === 'function'){
          focusVisualCell(api, normalized.from.row, anchorColId);
          synced = true;
        }
      }catch(err){
        // best-effort only
      }
      if(options.redraw !== false){
        try{
          if(typeof api.redrawRows === 'function'){
            api.redrawRows();
          }
        }catch(err){
          // best-effort only
        }
      }
      return synced;
    };

    const applyProgrammaticSelectionRange = (range, options = {})=>{
      const normalized = normalizeRange(range);
      if(!normalized){
        return false;
      }
      const api = options.api || instance?.gridApi || null;
      if(options.preservePasteSelectionLock !== true){
        clearPasteDrivenSelectionState();
      }
      clearSelectedHeaderColumns();
      clearSelectedHeaderRows();
      setLastRange(normalized);
      if(options.syncGridApi !== false){
        syncGridApiSelectionToRange(api, normalized, {
          redraw: options.render !== false
        });
      }
      if(options.render !== false){
        renderAg(api);
      }
      if(options.fireHook){
        fireHook('afterSelectionEnd', normalized.from.row, normalized.from.col, normalized.to.row, normalized.to.col);
      }
      return true;
    };

    const scheduleSelectionReassert = (range, reason)=>{
      const normalized = normalizeRange(range);
      if(!normalized || !container){
        return;
      }
      pendingSelectionReassertRange = normalized;
      pendingSelectionReassertReason = reason || null;
      if(selectionReassertScheduled){
        return;
      }
      selectionReassertScheduled = true;
      const doc = container.ownerDocument || document;
      const win = doc.defaultView || global;
      const rafLocal = typeof win?.requestAnimationFrame === 'function'
        ? win.requestAnimationFrame.bind(win)
        : (fn)=>win.setTimeout(fn, 16);
      const run = ()=>{
        selectionReassertScheduled = false;
        const nextRange = pendingSelectionReassertRange;
        const nextReason = pendingSelectionReassertReason;
        pendingSelectionReassertRange = null;
        pendingSelectionReassertReason = null;
        if(!nextRange){
          return;
        }
        applyProgrammaticSelectionRange(nextRange, {
          api: instance?.gridApi || null,
          render: false,
          syncGridApi: true,
          fireHook: false,
          preservePasteSelectionLock: true
        });
        if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
          hotDebug('Debug: Shared.hot selection reasserted', {
            debugLabel,
            reason: nextReason,
            range: nextRange
          });
        }
      };
      rafLocal(run);
    };

    const clearSelectedHeaderColumns = ()=>{
      if(selectedHeaderColumns.size){
        selectedHeaderColumns = new Set();
      }
    };

    const clearSelectedHeaderRows = ()=>{
      if(selectedHeaderPhysicalRows.size){
        selectedHeaderPhysicalRows = new Set();
      }
    };

    const clearGridCellFocus = (api)=>{
      const gridApi = api || instance?.gridApi || null;
      try{
        if(gridApi && typeof gridApi.clearFocusedCell === 'function'){
          gridApi.clearFocusedCell();
        }
      }catch(err){
        hotDebug('Debug: Shared.hot clearFocusedCell unavailable', { debugLabel, err });
      }
      const doc = container?.ownerDocument || document;
      const activeEl = doc?.activeElement && doc.activeElement.nodeType === 1 ? doc.activeElement : null;
      if(activeEl && container?.contains?.(activeEl) && typeof activeEl.closest === 'function' && activeEl.closest('.ag-cell')){
        try{
          activeEl.blur?.();
        }catch(err){
          // ignore blur failures
        }
      }
    };

    const focusGridContainer = ()=>{
      keyboardShortcutRegistration?.activate?.();
      if(!container || typeof container.focus !== 'function'){
        return;
      }
      try{
        if(typeof container.getAttribute === 'function' && !container.getAttribute('tabindex')){
          container.setAttribute('tabindex', '-1');
        }
        container.focus({ preventScroll: true });
      }catch(err){
        try{
          container.focus();
        }catch(focusErr){
          // ignore focus failures
        }
      }
    };

    const normalizeRangeList = (ranges)=>{
      const source = Array.isArray(ranges)
        ? ranges
        : (ranges ? [ranges] : []);
      const normalized = [];
      for(let i = 0; i < source.length; i += 1){
        const entry = normalizeRange(source[i]);
        if(entry){
          normalized.push(entry);
        }
      }
      return normalized;
    };

    const hasClipboardOutline = ()=>normalizedClipboardOutlineRanges.length > 0;

    const areNormalizedRangesEqual = (leftRange, rightRange)=>{
      const left = normalizeRange(leftRange);
      const right = normalizeRange(rightRange);
      if(!left || !right){
        return false;
      }
      return left.from.row === right.from.row
        && left.from.col === right.from.col
        && left.to.row === right.to.row
        && left.to.col === right.to.col;
    };

    const cloneNormalizedRange = (range)=>{
      const normalized = normalizeRange(range);
      if(!normalized){
        return null;
      }
      return {
        from: { row: normalized.from.row, col: normalized.from.col },
        to: { row: normalized.to.row, col: normalized.to.col }
      };
    };

    const rangeContainsRange = (outerRange, innerRange)=>{
      const outer = normalizeRange(outerRange);
      const inner = normalizeRange(innerRange);
      if(!outer || !inner){
        return false;
      }
      return inner.from.row >= outer.from.row
        && inner.from.col >= outer.from.col
        && inner.to.row <= outer.to.row
        && inner.to.col <= outer.to.col;
    };

    const armPasteSelectionLock = (range)=>{
      pasteSelectionLockRange = cloneNormalizedRange(range);
    };

    const clearPasteSelectionLock = ()=>{
      pasteSelectionLockRange = null;
    };

    const clearPasteDrivenSelectionState = ()=>{
      clearPasteSelectionLock();
      clearSelectionRangeOverride();
    };

    const shouldIgnoreApiSelectionRange = (range)=>{
      const nextRange = normalizeRange(range);
      if(!pasteSelectionLockRange || !nextRange){
        return false;
      }
      if(areNormalizedRangesEqual(pasteSelectionLockRange, nextRange)){
        return false;
      }
      return rangeContainsRange(pasteSelectionLockRange, nextRange);
    };

    const shouldSuppressLiveSelectionChrome = ()=>{
      const activeSelection = getEffectiveSelectionRange();
      if(!activeSelection || !hasClipboardOutline()){
        return false;
      }
      for(let i = 0; i < normalizedClipboardOutlineRanges.length; i += 1){
        if(areNormalizedRangesEqual(activeSelection, normalizedClipboardOutlineRanges[i])){
          return true;
        }
      }
      return false;
    };

    const setClipboardOutlineState = (payload, reason, options = {})=>{
      const normalizedRanges = payload ? normalizeRangeList(payload.ranges) : [];
      const nextState = normalizedRanges.length
        ? {
            mode: payload?.mode === 'cut' ? 'cut' : 'copy',
            ranges: normalizedRanges,
            clipboardText: typeof payload?.clipboardText === 'string' ? payload.clipboardText : ''
          }
        : null;
      if(!options.skipGlobal){
        if(nextState){
          const activeOwner = hotNS.__activeClipboardSelectionOwner;
          if(activeOwner && activeOwner !== instance && typeof activeOwner.__hotSetClipboardOutlineState === 'function'){
            activeOwner.__hotSetClipboardOutlineState(null, reason || 'clipboard-replaced', { skipGlobal: true });
          }
          if(instance){
            hotNS.__activeClipboardSelectionOwner = instance;
            advanceClipboardOutlineRevision();
          }
        }else if(hotNS.__activeClipboardSelectionOwner === instance){
          hotNS.__activeClipboardSelectionOwner = null;
          advanceClipboardOutlineRevision();
        }
      }
      clipboardOutlineState = nextState;
      normalizedClipboardOutlineRanges = nextState ? nextState.ranges.slice() : [];
      if(options.render === 'decorations'){
        renderSelectionDecorations();
      }else if(options.render !== false){
        renderAg(instance?.gridApi || null);
      }
      return nextState;
    };

    const setFillPreviewRange = (range, options)=>{
      fillPreviewRange = range || null;
      normalizedFillPreviewRange = normalizeRange(fillPreviewRange);
      if(options?.render !== false){
        renderAg(instance.gridApi);
      }
    };

    const cleanupFns = [];
    const runCleanup = ()=>{
      while(cleanupFns.length){
        const fn = cleanupFns.pop();
        try{
          fn?.();
        }catch(err){
          // best-effort cleanup
        }
      }
    };

    const formulaReferenceOverlayState = {
      formulaText: '',
      ranges: [],
      frameId: null,
      frameKind: null
    };
    const formulaReferenceOutlines = [];

    const cancelFormulaReferenceOverlayFrame = ()=>{
      if(formulaReferenceOverlayState.frameId == null){
        return;
      }
      if(formulaReferenceOverlayState.frameKind === 'raf' && typeof global.cancelAnimationFrame === 'function'){
        global.cancelAnimationFrame(formulaReferenceOverlayState.frameId);
      }else{
        global.clearTimeout?.(formulaReferenceOverlayState.frameId);
      }
      formulaReferenceOverlayState.frameId = null;
      formulaReferenceOverlayState.frameKind = null;
    };

    const clearFormulaReferenceOverlayLayer = ()=>{
      formulaReferenceOutlines.forEach(outline=>outline.remove());
      formulaReferenceOutlines.length = 0;
    };

    const parseFormulaReferenceOverlayA1 = (refText, a1RowOffset)=>{
      const formulaNS = Shared.formulaEngine || {};
      const parseA1 = typeof formulaNS.parseA1 === 'function' ? formulaNS.parseA1 : null;
      if(!parseA1){
        return null;
      }
      const normalizedRef = String(refText || '').replace(/\$/g, '');
      const parsed = parseA1(normalizedRef);
      if(!parsed){
        return null;
      }
      const offset = Math.max(0, Number(a1RowOffset) || 0);
      return {
        row: parsed.row + offset,
        col: parsed.col
      };
    };

    const extractFormulaReferenceOverlayRanges = (rawFormula, a1RowOffset)=>{
      const source = typeof rawFormula === 'string' ? rawFormula.trim() : '';
      if(!source || source[0] !== '='){
        return [];
      }
      const offset = Math.max(0, Number(a1RowOffset) || 0);
      const formulaNS = Shared.formulaEngine || {};
      const parsedRanges = typeof formulaNS.extractReferences === 'function'
        ? formulaNS.extractReferences(source, { a1RowOffset: offset })
        : [];
      const fallbackMatches = Array.from(source.toUpperCase().matchAll(/(\$?[A-Z]+\$?[1-9]\d*)(\s*:\s*(\$?[A-Z]+\$?[1-9]\d*))?/g));
      const fallbackRanges = fallbackMatches.map(match => ({
        start: parseFormulaReferenceOverlayA1(match[1], offset),
        end: parseFormulaReferenceOverlayA1(match[3] || match[1], offset)
      }));
      const sourceRanges = Array.isArray(parsedRanges) && parsedRanges.length ? parsedRanges : fallbackRanges;
      const ranges = [];
      let tokenIndex = 0;
      for(const entry of sourceRanges){
        const start = entry?.start || null;
        const end = entry?.end || start;
        if(!start || !end){
          tokenIndex += 1;
          continue;
        }
        const startRow = Number(start.row);
        const startCol = Number(start.col);
        const endRow = Number(end.row);
        const endCol = Number(end.col);
        if(!Number.isInteger(startRow) || !Number.isInteger(startCol) || !Number.isInteger(endRow) || !Number.isInteger(endCol)){
          tokenIndex += 1;
          continue;
        }
        if(startRow < 0 || startCol < 0 || endRow < 0 || endCol < 0){
          tokenIndex += 1;
          continue;
        }
        ranges.push({
          start: { row: startRow, col: startCol },
          end: { row: endRow, col: endCol },
          colorIndex: tokenIndex % formulaReferenceOverlayColors.length
        });
        tokenIndex += 1;
      }
      return ranges;
    };

    const expandFormulaReferenceOverlayCells = (ranges)=>{
      const uniqueCells = new Map();
      let traversed = 0;
      for(const range of ranges){
        const minRow = Math.min(range.start.row, range.end.row);
        const maxRow = Math.max(range.start.row, range.end.row);
        const minCol = Math.min(range.start.col, range.end.col);
        const maxCol = Math.max(range.start.col, range.end.col);
        for(let row = minRow; row <= maxRow; row += 1){
          for(let col = minCol; col <= maxCol; col += 1){
            if(traversed >= formulaReferenceOverlayMaxCells){
              break;
            }
            traversed += 1;
            const key = `${row}:${col}`;
            if(!uniqueCells.has(key)){
              uniqueCells.set(key, { row, col, colorIndex: range.colorIndex });
            }
          }
          if(traversed >= formulaReferenceOverlayMaxCells){
            break;
          }
        }
        if(traversed >= formulaReferenceOverlayMaxCells){
          break;
        }
      }
      return Array.from(uniqueCells.values());
    };

    const renderFormulaReferenceOverlay = ()=>{
      const ranges = Array.isArray(formulaReferenceOverlayState.ranges)
        ? formulaReferenceOverlayState.ranges
        : [];
      if(!ranges.length){
        clearFormulaReferenceOverlayLayer();
        return;
      }
      const cells = expandFormulaReferenceOverlayCells(ranges);
      if(!cells.length){
        clearFormulaReferenceOverlayLayer();
        return;
      }
      const cellByCoordinate = new Map(cells.map(cell=>[`${cell.row}:${cell.col}`, cell]));
      const paneOrigins = new Map();
      const renderedCells = container.querySelectorAll('.ag-row .ag-cell[col-id^="c"]');
      const win = container.ownerDocument.defaultView;
      const pixelRatio = win.devicePixelRatio || 1;
      const snap = value=>Math.round(value * pixelRatio) / pixelRatio;
      const renderedThickness = resolveGridOverlayStrokeWidth(pixelRatio);
      let drawn = 0;
      for(let i = 0; i < renderedCells.length; i += 1){
        const cellEl = renderedCells[i];
        const colId = cellEl.getAttribute('col-id') || '';
        const col = Number(colId.slice(1));
        if(!Number.isInteger(col) || col < 0){
          continue;
        }
        const rowAttr = cellEl.getAttribute('row-index') ?? cellEl.closest('.ag-row')?.getAttribute('row-index');
        const row = parseVisualRowIndex(rowAttr, cellEl);
        const formulaCell = cellByCoordinate.get(`${row}:${col}`);
        if(!formulaCell){
          continue;
        }
        const pane = cellEl.closest('.ag-row')?.parentElement;
        if(!pane){
          continue;
        }
        const rect = cellEl.getBoundingClientRect();
        if(rect.width <= 2 || rect.height <= 2){
          continue;
        }
        let origin = paneOrigins.get(pane);
        if(!origin){
          const paneRect = pane.getBoundingClientRect();
          origin = { left: paneRect.left + pane.clientLeft, top: paneRect.top + pane.clientTop };
          paneOrigins.set(pane, origin);
        }
        const left = snap(rect.left - origin.left + 1);
        const top = snap(rect.top - origin.top + 1);
        const width = snap(rect.width - 2);
        const height = snap(rect.height - 2);
        if(width <= 0 || height <= 0){
          continue;
        }
        const outline = ensureNativeFormulaReferenceOutline(drawn, pane);
        outline.dataset.row = String(formulaCell.row);
        outline.dataset.col = String(formulaCell.col);
        outline.dataset.colorIndex = String(formulaCell.colorIndex);
        outline.style.left = `${left}px`;
        outline.style.top = `${top}px`;
        outline.style.width = `${width}px`;
        outline.style.height = `${height}px`;
        outline.style.zIndex = '7';
        outline.style.setProperty('--hot-formula-ref-outline-rendered-thickness', `${renderedThickness}px`);
        outline.style.borderColor = formulaReferenceOverlayColors[formulaCell.colorIndex % formulaReferenceOverlayColors.length];
        outline.style.display = 'block';
        drawn += 1;
      }
      for(let i = drawn; i < formulaReferenceOutlines.length; i += 1){
        formulaReferenceOutlines[i].remove();
      }
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        hotDebug('Debug: Shared.hot formula overlay rendered', {
          debugLabel,
          formula: formulaReferenceOverlayState.formulaText,
          ranges: ranges.length,
          cells: cells.length,
          drawn
        });
      }
    };

    const scheduleFormulaReferenceOverlayRender = (reason)=>{
      if(!formulaReferenceOverlayState.ranges.length){
        return;
      }
      cancelFormulaReferenceOverlayFrame();
      const run = ()=>{
        formulaReferenceOverlayState.frameId = null;
        formulaReferenceOverlayState.frameKind = null;
        renderFormulaReferenceOverlay();
      };
      if(typeof global.requestAnimationFrame === 'function'){
        formulaReferenceOverlayState.frameKind = 'raf';
        formulaReferenceOverlayState.frameId = global.requestAnimationFrame(run);
      }else{
        formulaReferenceOverlayState.frameKind = 'timeout';
        formulaReferenceOverlayState.frameId = global.setTimeout(run, 0);
      }
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        hotDebug('Debug: Shared.hot formula overlay scheduled', {
          debugLabel,
          reason: reason || 'unknown'
        });
      }
    };

    const clearFormulaReferenceOverlay = ()=>{
      formulaReferenceOverlayState.formulaText = '';
      formulaReferenceOverlayState.ranges = [];
      cancelFormulaReferenceOverlayFrame();
      clearFormulaReferenceOverlayLayer();
    };

    const setFormulaReferenceOverlay = (rawFormula, options = {})=>{
      const source = typeof rawFormula === 'string' ? rawFormula.trim() : '';
      const a1RowOffset = Number.isInteger(Number(options.a1RowOffset))
        ? Math.max(0, Number(options.a1RowOffset))
        : getFormulaA1RowOffset();
      const ranges = extractFormulaReferenceOverlayRanges(source, a1RowOffset);
      if(!ranges.length){
        clearFormulaReferenceOverlay();
        return false;
      }
      formulaReferenceOverlayState.formulaText = source;
      formulaReferenceOverlayState.ranges = ranges;
      scheduleFormulaReferenceOverlayRender('formula-input');
      return true;
    };

    const refreshFormulaReferenceOverlay = (reason)=>{
      if(!formulaReferenceOverlayState.ranges.length){
        return false;
      }
      scheduleFormulaReferenceOverlayRender(reason || 'refresh');
      return true;
    };

    cleanupFns.push(()=>clearFormulaReferenceOverlay());

    // Decorations share the exact scrolling ancestry of the cells they mark.
    // No scroll event or animation-frame position update is involved in movement.
    const ensureNativeSelectionLayer = (pane)=>{
      let layer = nativeSelectionLayers.get(pane);
      if(!layer){
        layer = container.ownerDocument.createElement('div');
        layer.className = 'hot-grid-selection-layer';
        layer.setAttribute('aria-hidden', 'true');
        pane.appendChild(layer);
        nativeSelectionLayers.set(pane, layer);
      }
      return layer;
    };

    const ensureNativeFormulaReferenceOutline = (index, pane)=>{
      let outline = formulaReferenceOutlines[index];
      if(!outline){
        outline = container.ownerDocument.createElement('div');
        outline.className = 'hot-formula-ref-outline';
        outline.setAttribute('aria-hidden', 'true');
        outline.style.display = 'none';
        formulaReferenceOutlines[index] = outline;
      }
      const layer = ensureNativeSelectionLayer(pane);
      if(outline.parentNode !== layer){
        layer.appendChild(outline);
      }
      return outline;
    };

    const ensureNativeRangeOutline = (outlines, index, pane, className)=>{
      let outline = outlines[index];
      if(!outline){
        outline = container.ownerDocument.createElement('div');
        outline.className = className;
        outline.setAttribute('aria-hidden', 'true');
        outline.style.display = 'none';
        ['top', 'right', 'bottom', 'left'].forEach(edge=>{
          const element = container.ownerDocument.createElement('div');
          element.className = className + '-edge';
          element.dataset.edge = edge;
          outline.appendChild(element);
        });
        outlines[index] = outline;
      }
      const layer = ensureNativeSelectionLayer(pane);
      if(outline.parentNode !== layer){
        layer.appendChild(outline);
      }
      return outline;
    };

    const hideRangeOutlines = (outlines, from = 0)=>{
      for(let i = from; i < outlines.length; i++){
        if(outlines[i].style.display !== 'none'){
          outlines[i].style.display = 'none';
        }
        outlines[i].remove();
      }
    };

    const hideSelectionOutline = ()=>hideRangeOutlines(selectionOutlines);
    const hideClipboardOutlines = ()=>hideRangeOutlines(clipboardOutlines);

    const cancelSelectionDecorationRender = ()=>{
      const win = container.ownerDocument.defaultView;
      if(selectionDecorationFrameId != null){
        if(typeof win.cancelAnimationFrame === 'function'){
          win.cancelAnimationFrame(selectionDecorationFrameId);
        }else{
          win.clearTimeout(selectionDecorationFrameId);
        }
        selectionDecorationFrameId = null;
      }
    };

    cleanupFns.push(()=>{
      nativeSelectionObserver?.disconnect();
      nativeSelectionObserver = null;
      cancelSelectionDecorationRender();
      nativeSelectionLayers.forEach(layer=>layer.remove());
      nativeSelectionLayers.clear();
      selectionOutlines.length = 0;
      clipboardOutlines.length = 0;
    });

    const ensureFillHandle = ()=>{
      if(fillHandle){
        return fillHandle;
      }
      if(!container || typeof container.appendChild !== 'function'){
        return null;
      }
      const doc = container.ownerDocument || document;
      const handle = doc.createElement('div');
      handle.className = 'hot-fill-handle';
      handle.setAttribute('aria-hidden', 'true');
      handle.tabIndex = -1;
      const stopEvent = (event)=>{
        if(event?.type === 'pointerdown' || event?.type === 'mousedown'){
          startFillHandleDrag(event);
        }
        event?.preventDefault?.();
        event?.stopPropagation?.();
        event?.stopImmediatePropagation?.();
        if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
          hotDebug('Debug: Shared.hot fill handle pointerdown', { debugLabel });
        }
      };
      const handleDoubleClick = (event)=>{
        const applied = applyFillHandleDoubleClickAutoFill();
        event?.preventDefault?.();
        event?.stopPropagation?.();
        event?.stopImmediatePropagation?.();
        if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
          hotDebug('Debug: Shared.hot fill handle double-click', { debugLabel, applied });
        }
      };
      handle.addEventListener('pointerdown', stopEvent);
      handle.addEventListener('mousedown', stopEvent);
      handle.addEventListener('dblclick', handleDoubleClick);

      fillHandle = handle;
      cleanupFns.push(()=>{
        handle.removeEventListener('pointerdown', stopEvent);
        handle.removeEventListener('mousedown', stopEvent);
        handle.removeEventListener('dblclick', handleDoubleClick);
        if(handle.parentNode){
          handle.parentNode.removeChild(handle);
        }
        if(fillHandle === handle){
          fillHandle = null;
        }
      });
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        hotDebug('Debug: Shared.hot fill handle created', { debugLabel });
      }
      return handle;
    };

    const parseVisualRowIndex = (value, rowElement)=>{
      if(Number.isInteger(value) && value >= 0){
        return value;
      }
      if(typeof value !== 'string'){
        return null;
      }
      const trimmed = value.trim();
      if(!trimmed){
        return null;
      }
      if(/^\d+$/.test(trimmed)){
        const direct = Number(trimmed);
        if(!Number.isInteger(direct) || direct < 0){
          return null;
        }
        const pinned = !!rowElement?.closest?.('.ag-pinned-top, .ag-floating-top, .ag-pinned-top-viewport, .ag-floating-top-viewport');
        return usePinnedRows && !pinned ? direct + pinRowCount : direct;
      }
      const prefixedMatch = trimmed.match(/^[A-Za-z][A-Za-z0-9_-]*-(\d+)$/);
      if(prefixedMatch){
        const parsed = Number(prefixedMatch[1]);
        if(Number.isInteger(parsed) && parsed >= 0){
          return parsed;
        }
      }
      const suffixedMatch = trimmed.match(/^[A-Za-z][A-Za-z0-9_-]*(\d+)$/);
      if(suffixedMatch){
        const parsed = Number(suffixedMatch[1]);
        if(Number.isInteger(parsed) && parsed >= 0){
          const pinned = !!rowElement?.closest?.('.ag-pinned-top, .ag-floating-top, .ag-pinned-top-viewport, .ag-floating-top-viewport');
          return usePinnedRows && !pinned ? parsed + pinRowCount : parsed;
        }
      }
      return null;
    };

    const resolveVisualRowIndex = (params)=>{
      const direct = params?.node?.rowIndex ?? params?.rowIndex;
      const rowPinned = params?.node?.rowPinned ?? params?.rowPinned;
      if(Number.isInteger(direct) && direct >= 0){
        return usePinnedRows && !rowPinned ? direct + pinRowCount : direct;
      }
      const physical = params?.data?.__rowIndex ?? params?.node?.data?.__rowIndex;
      if(rowPinned && Number.isInteger(physical) && physical >= 0){
        return physical;
      }
      return null;
    };

    const focusVisualCell = (api, visualRow, colId, ensureVisible = false)=>{
      if(!api || typeof api.setFocusedCell !== 'function'){
        return false;
      }
      const row = Number(visualRow);
      if(!Number.isInteger(row) || row < 0){
        return false;
      }
      if(usePinnedRows && row < pinRowCount){
        api.setFocusedCell(row, colId, 'top');
        return true;
      }
      const bodyRow = usePinnedRows ? row - pinRowCount : row;
      api.setFocusedCell(bodyRow, colId);
      if(ensureVisible && typeof api.ensureIndexVisible === 'function'){
        api.ensureIndexVisible(bodyRow);
      }
      return true;
    };

    const resolveCellCoordsFromNode = (node)=>{
      const target = node && node.nodeType === 1 ? node : null;
      if(!target || typeof target.closest !== 'function'){
        return null;
      }
      const cell = target.closest('.ag-cell');
      if(!cell){
        return null;
      }
      if(cell.getAttribute('col-id') === '__rowHeader'){
        return null;
      }
      const rowAttr = cell.getAttribute('row-index') ?? cell.closest('.ag-row')?.getAttribute?.('row-index');
      const colAttr = cell.getAttribute('col-id');
      if(rowAttr == null || colAttr == null){
        return null;
      }
      const row = parseVisualRowIndex(rowAttr, cell);
      const col = colIdToIndex(colAttr);
      if(!Number.isInteger(row) || row < 0){
        return null;
      }
      if(!Number.isInteger(col) || col < 0){
        return null;
      }
      return { row, col };
    };

    const resolveActiveEditOverflowCell = ()=>{
      if(!container || typeof container.querySelector !== 'function'){
        return null;
      }
      return container.querySelector('.ag-cell.ag-cell-inline-editing.hot-cell-edit-overflow');
    };

    const selectionMatchesActiveEditOverflow = (selection)=>{
      const normalized = normalizeRange(selection);
      if(!normalized
        || normalized.from.row !== normalized.to.row
        || normalized.from.col !== normalized.to.col){
        return false;
      }
      const editCell = resolveActiveEditOverflowCell();
      const coords = resolveCellCoordsFromNode(editCell);
      return !!(coords
        && coords.row === normalized.from.row
        && coords.col === normalized.from.col);
    };

    const resolveFillHandleCell = (row, col)=>{
      if(!container || !Number.isInteger(row) || !Number.isInteger(col)){
        return null;
      }
      const colId = `c${col}`;
      const preferPinnedTopCell = !!(usePinnedRows && Number.isInteger(row) && row >= 0 && row < pinRowCount);
      const isRenderableCell = (candidate)=>{
        if(!candidate || typeof candidate.getBoundingClientRect !== 'function'){
          return false;
        }
        try{
          const rect = candidate.getBoundingClientRect();
          return !!(rect && rect.width > 0 && rect.height > 0);
        }catch(err){
          return false;
        }
      };
      const isPinnedTopCell = (candidate)=>{
        if(!candidate || typeof candidate.closest !== 'function'){
          return false;
        }
        return !!candidate.closest('.ag-pinned-top, .ag-floating-top, .ag-pinned-top-viewport, .ag-floating-top-viewport');
      };
      const candidateMatchesRow = (candidate)=>{
        if(!candidate){
          return false;
        }
        const rowAttr = candidate.getAttribute?.('row-index') ?? candidate.closest?.('.ag-row')?.getAttribute?.('row-index');
        const parsed = parseVisualRowIndex(rowAttr, candidate);
        if(Number.isInteger(parsed)){
          return parsed === row;
        }
        return false;
      };
      const chooseBestCell = (nodes)=>{
        if(!nodes || !nodes.length){
          return null;
        }
        let best = null;
        let bestScore = Number.NEGATIVE_INFINITY;
        for(let i = 0; i < nodes.length; i++){
          const candidate = nodes[i];
          if(!candidate){
            continue;
          }
          const renderable = isRenderableCell(candidate);
          const pinnedTop = isPinnedTopCell(candidate);
          const selected = !!candidate.classList?.contains?.('hot-selected-cell');
          let score = renderable ? 100 : 0;
          score += 20;
          if(preferPinnedTopCell){
            score += pinnedTop ? 40 : -10;
          }else if(pinnedTop){
            score -= 5;
          }
          if(selected){
            score += 5;
          }
          if(score > bestScore){
            best = candidate;
            bestScore = score;
          }
        }
        return best || nodes[0];
      };
      const resolvePinnedTopCellFallback = ()=>{
        if(!preferPinnedTopCell || typeof container.querySelectorAll !== 'function'){
          return null;
        }
        const fallbackScopes = [
          '.ag-floating-top',
          '.ag-pinned-top',
          '.ag-floating-top-viewport',
          '.ag-pinned-top-viewport'
        ];
        for(let i = 0; i < fallbackScopes.length; i++){
          const scopeSelector = fallbackScopes[i];
          const scopedCandidates = Array.from(container.querySelectorAll(`${scopeSelector} .ag-cell[col-id="${colId}"]`));
          if(!scopedCandidates.length){
            continue;
          }
          const rowMatched = scopedCandidates.filter(candidateMatchesRow);
          const candidate = chooseBestCell(rowMatched.length ? rowMatched : scopedCandidates);
          if(candidate){
            if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
              hotDebug('Debug: Shared.hot fill handle pinned row fallback', {
                debugLabel,
                row,
                col,
                scopeSelector,
                usedRowMatch: rowMatched.length > 0
              });
            }
            return candidate;
          }
        }
        const pinnedRows = Array.from(container.querySelectorAll('.ag-floating-top .ag-row, .ag-pinned-top .ag-row'));
        if(!pinnedRows.length){
          return null;
        }
        const targetRow = pinnedRows[Math.min(Math.max(0, row), pinnedRows.length - 1)];
        if(!targetRow || typeof targetRow.querySelector !== 'function'){
          return null;
        }
        const cell = targetRow.querySelector(`.ag-cell[col-id="${colId}"]`);
        if(cell){
          if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
            hotDebug('Debug: Shared.hot fill handle pinned row fallback by order', {
              debugLabel,
              row,
              col,
              pinnedRowCount: pinnedRows.length
            });
          }
          return cell;
        }
        return null;
      };
      const pinnedTopFallback = resolvePinnedTopCellFallback();
      if(pinnedTopFallback){
        return pinnedTopFallback;
      }
      const selectors = [
        `.ag-cell[row-index="t-${row}"][col-id="${colId}"]`,
        `.ag-row[row-index="t-${row}"] .ag-cell[col-id="${colId}"]`,
        `.ag-cell[row-index="${usePinnedRows ? row - pinRowCount : row}"][col-id="${colId}"]`,
        `.ag-row[row-index="${usePinnedRows ? row - pinRowCount : row}"] .ag-cell[col-id="${colId}"]`
      ];
      for(let i = 0; i < selectors.length; i++){
        const nodeList = container.querySelectorAll(selectors[i]);
        const candidate = chooseBestCell(nodeList);
        if(candidate){
          return candidate;
        }
      }
      const candidates = container.querySelectorAll(`.ag-cell[col-id="${colId}"]`);
      const matched = [];
      for(let i = 0; i < candidates.length; i++){
        const candidate = candidates[i];
        const rowAttr = candidate.getAttribute('row-index') ?? candidate.closest('.ag-row')?.getAttribute?.('row-index');
        const parsed = parseVisualRowIndex(rowAttr, candidate);
        if(parsed === row){
          matched.push(candidate);
        }
      }
      return chooseBestCell(matched);
    };

    const hideFillHandle = ()=>{
      if(fillHandle && fillHandle.style.display !== 'none'){
        fillHandle.style.display = 'none';
      }
    };

    const forEachRenderedCellInRange = (range, visitor)=>{
      const normalized = normalizeRange(range);
      if(!normalized || !container || typeof container.querySelectorAll !== 'function' || typeof visitor !== 'function'){
        return 0;
      }
      const resolveRenderedCellCoords = cell=>{
        if(!cell || typeof cell.getBoundingClientRect !== 'function'){
          return null;
        }
        const colId = cell.getAttribute?.('col-id');
        if(typeof colId !== 'string' || !colId.startsWith('c')){
          return null;
        }
        const col = Number(colId.slice(1));
        if(!Number.isInteger(col)){
          return null;
        }
        const rowAttr = cell.getAttribute('row-index') ?? cell.closest?.('.ag-row')?.getAttribute?.('row-index');
        let row = parseVisualRowIndex(rowAttr, cell);
        if(row == null && cell.closest('.ag-floating-top, .ag-pinned-top')){
          const rowElement = cell.closest('.ag-row');
          const pinnedRows = Array.from(rowElement?.parentElement?.children || []).filter(node=>node.matches('.ag-row'));
          const pinnedIndex = pinnedRows.indexOf(rowElement);
          if(pinnedIndex >= 0 && pinnedIndex < pinRowCount){
            row = pinnedIndex;
          }
        }
        return Number.isInteger(row) ? { row, col } : null;
      };
      const singleCell = normalized.from.row === normalized.to.row
        && normalized.from.col === normalized.to.col;
      const fullColumns = normalized.from.row === 0
        && normalized.to.row === Math.max(0, getVisualRowCount() - 1);
      if(singleCell && !fullColumns){
        const cell = resolveFillHandleCell(normalized.from.row, normalized.from.col);
        const coords = resolveRenderedCellCoords(cell);
        if(coords?.row === normalized.from.row && coords?.col === normalized.from.col){
          visitor(cell, coords.row, coords.col);
          return 1;
        }
      }
      const cells = container.querySelectorAll('.ag-cell');
      let count = 0;
      for(let i = 0; i < cells.length; i += 1){
        const cell = cells[i];
        const coords = resolveRenderedCellCoords(cell);
        if(!coords || coords.col < normalized.from.col || coords.col > normalized.to.col
          || coords.row < normalized.from.row || coords.row > normalized.to.row){
          continue;
        }
        count += 1;
        visitor(cell, coords.row, coords.col);
      }
      return count;
    };

    const resolveNativeRangeFragments = (range)=>{
      const normalized = normalizeRange(range);
      const fragments = new Map();
      if(!normalized){
        return [];
      }
      const fullColumns = normalized.from.row === 0 && normalized.to.row === Math.max(0, getVisualRowCount() - 1);
      const bodyColumnBounds = new Map();
      const paneRegion = pane=>pane.matches('.ag-pinned-left-cols-container, .ag-pinned-left-floating-top')
        ? 'left'
        : (pane.matches('.ag-pinned-right-cols-container, .ag-pinned-right-floating-top') ? 'right' : 'center');
      if(fullColumns){
        forEachRenderedCellInRange(normalized, (cell, _row, col)=>{
          if(!cell.closest('.ag-floating-top, .ag-pinned-top')){
            const rect = cell.getBoundingClientRect();
            const pane = cell.closest('.ag-row')?.parentElement;
            if(pane && rect.width > 0 && rect.height > 0){
              const origin = pane.getBoundingClientRect().left + pane.clientLeft;
              bodyColumnBounds.set(col, { left: rect.left - origin, right: rect.right - origin, region: paneRegion(pane) });
            }
          }
        });
      }
      forEachRenderedCellInRange(normalized, (cell, row, col)=>{
        const pane = cell.closest('.ag-row')?.parentElement;
        const rect = cell.getBoundingClientRect();
        if(!pane || rect.width <= 0 || rect.height <= 0){
          return;
        }
        const pinnedTop = !!cell.closest('.ag-floating-top, .ag-pinned-top');
        let fragment = fragments.get(pane);
        if(!fragment){
          fragment = {
            pane,
            left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom,
            minRow: row, maxRow: row, minCol: col, maxCol: col,
            pinnedTop,
            region: paneRegion(pane),
            pinnedLeft: !!cell.closest('.ag-pinned-left-cols-container, .ag-pinned-left-floating-top')
          };
          fragments.set(pane, fragment);
        }else{
          fragment.left = Math.min(fragment.left, rect.left);
          fragment.top = Math.min(fragment.top, rect.top);
          fragment.right = Math.max(fragment.right, rect.right);
          fragment.bottom = Math.max(fragment.bottom, rect.bottom);
          fragment.minRow = Math.min(fragment.minRow, row);
          fragment.maxRow = Math.max(fragment.maxRow, row);
          fragment.minCol = Math.min(fragment.minCol, col);
          fragment.maxCol = Math.max(fragment.maxCol, col);
        }
      });
      // Merged headers may omit child cells entirely. Whole-column borders
      // still use all selected data-column boundaries in the matching pane.
      // Transfer local coordinates so header/body scroll timing is irrelevant.
      if(fullColumns){
        for(const fragment of fragments.values()){
          if(!fragment.pinnedTop){
            continue;
          }
          const columns = Array.from(bodyColumnBounds).filter(([, bounds])=>bounds.region === fragment.region);
          if(columns.length){
            const origin = fragment.pane.getBoundingClientRect().left + fragment.pane.clientLeft;
            fragment.left = origin + Math.min(...columns.map(([, bounds])=>bounds.left));
            fragment.right = origin + Math.max(...columns.map(([, bounds])=>bounds.right));
            fragment.minCol = Math.min(...columns.map(([col])=>col));
            fragment.maxCol = Math.max(...columns.map(([col])=>col));
          }
        }
      }
      return Array.from(fragments.values());
    };

    const placeNativeRangeOutline = (outline, fragment, range, clipboard = false)=>{
      const pane = fragment.pane;
      const paneRect = pane.getBoundingClientRect();
      const win = container.ownerDocument.defaultView;
      const pixelRatio = win.devicePixelRatio || 1;
      const snap = value=>Math.round(value * pixelRatio) / pixelRatio;
      const originLeft = paneRect.left + pane.clientLeft;
      const originTop = paneRect.top + pane.clientTop;
      const firstBodyRow = usePinnedRows ? pinRowCount : 0;
      const insetLeft = fragment.pinnedLeft || (pinFirstDataColumn && range.from.col === 0);
      const insetTop = fragment.pinnedTop || range.from.row === firstBodyRow;
      // Keep the existing one-pixel perimeter expansion, except at native pane
      // boundaries. Pane clipping replaces all viewport-dependent JS clipping.
      // Snap in content coordinates, not viewport coordinates: fractional
      // scrolling must never change a decoration's offset relative to a cell.
      const left = Math.max(0, snap(fragment.left - originLeft - (insetLeft ? 0 : 1)));
      const top = Math.max(0, snap(fragment.top - originTop - (insetTop ? 0 : 1)));
      const paneWidth = pane.clientWidth || paneRect.width;
      const paneHeight = pane.clientHeight || paneRect.height;
      const right = Math.min(paneWidth, snap(fragment.right - originLeft + (fragment.pinnedLeft ? 0 : 1)));
      const bottom = Math.min(paneHeight, snap(fragment.bottom - originTop + (fragment.pinnedTop ? 0 : 1)));
      const fullColumns = range.from.row === 0 && range.to.row === Math.max(0, getVisualRowCount() - 1);
      const fullTable = fullColumns && range.from.col === 0 && range.to.col === Math.max(0, colCount - 1);
      const visible = {
        left: fragment.minCol === range.from.col,
        right: fragment.maxCol === range.to.col,
        top: fragment.minRow === range.from.row && (clipboard || !fullColumns || fullTable),
        bottom: fragment.maxRow === range.to.row
      };
      if(!clipboard && selectionMatchesActiveEditOverflow(range)){
        visible.right = false;
      }
      if(!clipboard){
        const thickness = parseFloat(win.getComputedStyle(outline).getPropertyValue('--hot-selection-outline-thickness'));
        const renderedThickness = resolveGridOverlayStrokeWidth(pixelRatio, thickness);
        outline.style.setProperty('--hot-selection-outline-rendered-thickness', renderedThickness + 'px');
      }
      outline.style.left = left + 'px';
      outline.style.top = top + 'px';
      outline.style.width = Math.max(0, right - left) + 'px';
      outline.style.height = Math.max(0, bottom - top) + 'px';
      outline.style.zIndex = clipboard ? '8' : '5';
      outline.style.display = right > left && bottom > top ? 'block' : 'none';
      const edges = outline.children;
      for(let i = 0; i < edges.length; i++){
        edges[i].style.display = visible[edges[i].dataset.edge] ? 'block' : 'none';
      }
    };

    const renderSelectionOutlines = ()=>{
      const selection = getEffectiveSelectionRange();
      if(!selection || shouldSuppressLiveSelectionChrome()){
        hideSelectionOutline();
        return;
      }
      const fragments = resolveNativeRangeFragments(selection);
      for(let i = 0; i < fragments.length; i++){
        const outline = ensureNativeRangeOutline(selectionOutlines, i, fragments[i].pane, 'hot-selection-outline');
        placeNativeRangeOutline(outline, fragments[i], selection);
      }
      hideRangeOutlines(selectionOutlines, fragments.length);
    };

    const renderClipboardOutlines = ()=>{
      if(!hasClipboardOutline()){
        hideClipboardOutlines();
        return;
      }
      let index = 0;
      for(const range of normalizedClipboardOutlineRanges){
        for(const fragment of resolveNativeRangeFragments(range)){
          const outline = ensureNativeRangeOutline(clipboardOutlines, index++, fragment.pane, 'hot-clipboard-outline');
          outline.dataset.mode = clipboardOutlineState.mode === 'cut' ? 'cut' : 'copy';
          placeNativeRangeOutline(outline, fragment, range, true);
        }
      }
      hideRangeOutlines(clipboardOutlines, index);
    };

    const renderSelectionDecorations = ()=>{
      if(instance?.__destroyed){
        return;
      }
      // A synchronous render or DOM projection also consumes any pending
      // selection/layout render; do not remeasure unchanged cells next frame.
      cancelSelectionDecorationRender();
      for(const [pane, layer] of nativeSelectionLayers){
        if(!container.contains(pane)){
          layer.remove();
          nativeSelectionLayers.delete(pane);
        }
      }
      renderClipboardOutlines();
      renderSelectionOutlines();
      renderFormulaReferenceOverlay();
      const selection = getEffectiveSelectionRange();
      if(!selection || shouldSuppressLiveSelectionChrome() || selectionMatchesActiveEditOverflow(selection)){
        hideFillHandle();
        return;
      }
      const cell = resolveFillHandleCell(selection.to.row, selection.to.col);
      const pane = cell?.closest('.ag-row')?.parentElement;
      const rect = cell?.getBoundingClientRect();
      if(!pane || !rect || rect.width <= 0 || rect.height <= 0){
        hideFillHandle();
        return;
      }
      const handle = ensureFillHandle();
      const layer = ensureNativeSelectionLayer(pane);
      if(handle.parentNode !== layer){
        layer.appendChild(handle);
      }
      const paneRect = pane.getBoundingClientRect();
      const pixelRatio = container.ownerDocument.defaultView.devicePixelRatio || 1;
      const snap = value=>Math.round(value * pixelRatio) / pixelRatio;
      handle.style.left = snap(rect.right - paneRect.left - pane.clientLeft) + 'px';
      handle.style.top = snap(rect.bottom - paneRect.top - pane.clientTop) + 'px';
      handle.style.zIndex = '9';
      handle.style.display = 'block';
      if(usePinnedRows && selection.to.row < pinRowCount){
        handle.dataset.pinnedSelection = '1';
      }else{
        delete handle.dataset.pinnedSelection;
      }
      if(cell.closest('.ag-pinned-left-cols-container, .ag-pinned-left-floating-top')){
        handle.dataset.pinnedLeftSelection = '1';
      }else{
        delete handle.dataset.pinnedLeftSelection;
      }
    };

    const scheduleSelectionDecorationRender = ()=>{
      if(selectionDecorationFrameId != null || !container || instance?.__destroyed){
        return;
      }
      const win = container.ownerDocument.defaultView;
      const raf = typeof win.requestAnimationFrame === 'function'
        ? win.requestAnimationFrame.bind(win)
        : callback=>win.setTimeout(callback, 16);
      selectionDecorationFrameId = raf(()=>{
        selectionDecorationFrameId = null;
        renderSelectionDecorations();
      });
    };

    const ensureNativeSelectionObserver = ()=>{
      if(nativeSelectionObserver){
        return;
      }
      const win = container.ownerDocument.defaultView;
      nativeSelectionObserver = new win.MutationObserver(records=>{
        const changed = records.some(record=>{
          const target = record.target;
          if(target.nodeType !== 1 || target.closest('.hot-grid-selection-layer')){
            return false;
          }
          if(record.type === 'attributes'){
            return target.matches('.ag-cell, .ag-row');
          }
          return [...record.addedNodes, ...record.removedNodes].some(node=>
            node.nodeType === 1
            && !node.matches('.hot-grid-selection-layer')
            && (node.matches('.ag-row, .ag-cell') || node.querySelector('.ag-row, .ag-cell'))
          );
        });
        if(changed){
          // Mutation observers run before painting: newly virtualized/recycled
          // cells receive the same native decorations before they are shown.
          renderSelectionDecorations();
        }
      });
      nativeSelectionObserver.observe(container, {
        subtree: true, childList: true, attributes: true,
        attributeFilter: ['class', 'style', 'row-index', 'col-id']
      });
    };

    const FILL_DRAG_THRESHOLD = 4;

    const normalizeFillValue = (value)=>{
      if(value === null || typeof value === 'undefined'){
        return '';
      }
      return value;
    };

    const coerceNumber = (value)=>{
      if(typeof value === 'number'){
        return Number.isFinite(value) ? value : null;
      }
      if(typeof value === 'string'){
        const trimmed = value.trim();
        if(trimmed === ''){
          return null;
        }
        const parser = Shared.dataTransforms?.toFiniteNumber;
        const num = typeof parser === 'function' ? parser(trimmed) : Number(trimmed);
        return Number.isFinite(num) ? num : null;
      }
      return null;
    };

    const isEmptySeedValue = (value)=>{
      if(value === null || typeof value === 'undefined'){
        return true;
      }
      if(typeof value === 'string'){
        return value.trim() === '';
      }
      return false;
    };

    const classifySeedValue = (value)=>{
      if(isEmptySeedValue(value)){
        return { type: 'EMPTY', raw: '' };
      }
      const numeric = coerceNumber(value);
      if(numeric !== null){
        return { type: 'NUMBER', raw: value, numeric };
      }
      return { type: 'TEXT', raw: value };
    };

    const parseTextNumericSuffix = (value)=>{
      if(typeof value !== 'string'){
        return null;
      }
      const match = value.match(/^(.*?)(-?\d+(?:\.\d+)?)$/);
      if(!match){
        return null;
      }
      return { prefix: match[1], numberText: match[2] };
    };

    const countDecimalPlaces = (value)=>{
      const str = String(value);
      const dot = str.indexOf('.');
      if(dot === -1){
        return 0;
      }
      return str.length - dot - 1;
    };

    const formatNumericSuffix = (value, decimals)=>{
      if(decimals > 0){
        return Number(value).toFixed(decimals);
      }
      const num = Number(value);
      return Number.isFinite(num) && Math.floor(num) === num ? String(num) : String(value);
    };

    const computeTextNumberSeries = (typed, direction, count)=>{
      const entries = typed.filter(entry => entry.type === 'TEXT');
      if(entries.length < 2){
        return null;
      }
      const parsed = entries.map(entry => {
        const raw = String(entry.raw ?? '');
        const info = parseTextNumericSuffix(raw);
        return info ? { raw, prefix: info.prefix, numberText: info.numberText } : null;
      });
      if(parsed.some(item => !item)){
        return null;
      }
      const prefix = parsed[0].prefix;
      if(!parsed.every(item => item.prefix === prefix)){
        return null;
      }
      const numericValues = parsed.map(item => Number(item.numberText)).filter(num => Number.isFinite(num));
      if(numericValues.length < 2){
        return null;
      }
      const decimals = Math.max(...parsed.map(item => countDecimalPlaces(item.numberText)));
      const isForward = direction === 'down' || direction === 'right';
      const step = numericValues[numericValues.length - 1] - numericValues[numericValues.length - 2];
      const anchor = isForward ? numericValues[numericValues.length - 1] : numericValues[0];
      const signedStep = isForward ? step : -step;
      const results = [];
      for(let i = 0; i < count; i++){
        const nextValue = anchor + signedStep * (i + 1);
        results.push(`${prefix}${formatNumericSuffix(nextValue, decimals)}`);
      }
      return results;
    };

    const resolveSeedPatternIndex = (direction, sequenceLength, outputIndex)=>{
      const len = Math.max(0, Number(sequenceLength) || 0);
      const idx = Math.max(0, Number(outputIndex) || 0);
      if(len <= 0){
        return 0;
      }
      if(direction === 'up' || direction === 'left'){
        return (len - 1 - (idx % len) + len) % len;
      }
      return idx % len;
    };

    const shiftFormulaForFill = (value, rowDelta, colDelta)=>{
      if(!isFormulaLikeValue(value)){
        return normalizeFillValue(value);
      }
      const formulaNS = Shared.formulaEngine || {};
      if(typeof formulaNS.shiftFormulaReferences === 'function'){
        try{
          const shifted = formulaNS.shiftFormulaReferences(value, { rowDelta, colDelta });
          if(typeof shifted === 'string' && shifted.trim().startsWith('=')){
            return shifted;
          }
        }catch(err){
          if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
            hotDebug('Debug: Shared.hot formula fill shift failed', {
              debugLabel,
              rowDelta,
              colDelta,
              message: err?.message || String(err)
            });
          }
        }
      }
      return normalizeFillValue(value);
    };

    const computeFillValues = (seedSequence, direction, count)=>{
      const results = [];
      const total = Math.max(0, Number(count) || 0);
      if(!seedSequence || seedSequence.length === 0 || total === 0){
        return results;
      }
      const typed = seedSequence.map(classifySeedValue);
      const hasNumber = typed.some(entry => entry.type === 'NUMBER');
      const hasText = typed.some(entry => entry.type === 'TEXT');
      const hasEmpty = typed.some(entry => entry.type === 'EMPTY');
      const isForward = direction === 'down' || direction === 'right';

      if(hasNumber && hasText){
        const pattern = seedSequence.map(normalizeFillValue);
        const len = pattern.length;
        for(let i = 0; i < total; i++){
          const idx = isForward ? (i % len) : ((len - 1 - (i % len) + len) % len);
          results.push(pattern[idx]);
        }
        return results;
      }

      if(hasNumber){
        const numericValues = typed.filter(entry => entry.type === 'NUMBER').map(entry => entry.numeric);
        if(numericValues.length === 0){
          for(let i = 0; i < total; i++){
            results.push('');
          }
          return results;
        }
        if(numericValues.length === 1){
          const val = numericValues[0];
          for(let i = 0; i < total; i++){
            results.push(val);
          }
          return results;
        }
        const step = numericValues[numericValues.length - 1] - numericValues[numericValues.length - 2];
        const anchor = isForward ? numericValues[numericValues.length - 1] : numericValues[0];
        const signedStep = isForward ? step : -step;
        for(let i = 0; i < total; i++){
          results.push(anchor + signedStep * (i + 1));
        }
        return results;
      }

      const textValues = typed.filter(entry => entry.type === 'TEXT').map(entry => entry.raw);
      if(textValues.length === 0){
        for(let i = 0; i < total; i++){
          results.push('');
        }
        return results;
      }
      if(!hasEmpty){
        const series = computeTextNumberSeries(typed, direction, total);
        if(series){
          return series;
        }
      }
      const allSameText = textValues.every(value => value === textValues[0]);
      if(!hasEmpty && allSameText){
        for(let i = 0; i < total; i++){
          results.push(textValues[0]);
        }
        return results;
      }
      const pattern = seedSequence.map(normalizeFillValue);
      const len = pattern.length;
      for(let i = 0; i < total; i++){
        const idx = isForward ? (i % len) : ((len - 1 - (i % len) + len) % len);
        results.push(pattern[idx]);
      }
      return results;
    };

    const getSeedSequenceForColumn = (selection, col)=>{
      if(!selection){
        return [];
      }
      const values = [];
      for(let r = selection.from.row; r <= selection.to.row; r++){
        values.push(instance.getDataAtCell(r, col));
      }
      return values;
    };

    const getSeedSequenceForRow = (selection, row)=>{
      if(!selection){
        return [];
      }
      const values = [];
      for(let c = selection.from.col; c <= selection.to.col; c++){
        values.push(instance.getDataAtCell(row, c));
      }
      return values;
    };

    const ensureRowsForTarget = (targetRow)=>{
      if(summaryEditor && ['column','grouped'].includes(summaryEditor.schema.layout)) return;
      if(!Number.isInteger(targetRow) || targetRow < 0){
        return;
      }
      const currentRows = dataHandle.current.length;
      const rowCap = autoGrowthConfig.rowCap || currentRows;
      if(targetRow < currentRows || currentRows >= rowCap){
        return;
      }
      const needed = targetRow + 1 - currentRows;
      const allowed = Math.max(0, rowCap - currentRows);
      const amount = Math.min(needed, allowed);
      if(amount > 0){
        appendRows(amount);
      }
    };

    const ensureColsForTarget = (targetCol)=>{
      if(!Number.isInteger(targetCol) || targetCol < 0){
        return;
      }
      const colCap = autoGrowthConfig.colCap || colCount;
      if(targetCol < colCount || colCount >= colCap){
        return;
      }
      const needed = targetCol + 1 - colCount;
      const allowed = Math.max(0, colCap - colCount);
      const amount = Math.min(needed, allowed);
      if(amount > 0){
        if(summaryEditor) growSummaryColumns(colCount + amount);
        else instance.alter('insert_col_end', Math.max(0, colCount - 1), amount, 'fillGrow');
      }
    };

    const resolveFillDirection = (target)=>{
      if(fillDragDirection){
        return fillDragDirection;
      }
      const start = fillDragStartPoint;
      if(!start || typeof target?.clientX !== 'number' || typeof target?.clientY !== 'number'){
        return null;
      }
      const dx = target.clientX - start.x;
      const dy = target.clientY - start.y;
      if(Math.abs(dx) < FILL_DRAG_THRESHOLD && Math.abs(dy) < FILL_DRAG_THRESHOLD){
        return null;
      }
      if(Math.abs(dx) >= Math.abs(dy)){
        return dx >= 0 ? 'right' : 'left';
      }
      return dy >= 0 ? 'down' : 'up';
    };

    const buildFillPreviewRange = (selection, direction, target)=>{
      if(!selection || !direction){
        return null;
      }
      if(direction === 'down'){
        const targetRow = Number(target);
        if(!Number.isInteger(targetRow) || targetRow <= selection.to.row){
          return null;
        }
        return {
          from: { row: selection.to.row + 1, col: selection.from.col },
          to: { row: targetRow, col: selection.to.col }
        };
      }
      if(direction === 'up'){
        const targetRow = Number(target);
        if(!Number.isInteger(targetRow) || targetRow >= selection.from.row){
          return null;
        }
        return {
          from: { row: targetRow, col: selection.from.col },
          to: { row: selection.from.row - 1, col: selection.to.col }
        };
      }
      if(direction === 'right'){
        const targetCol = Number(target);
        if(!Number.isInteger(targetCol) || targetCol <= selection.to.col){
          return null;
        }
        return {
          from: { row: selection.from.row, col: selection.to.col + 1 },
          to: { row: selection.to.row, col: targetCol }
        };
      }
      if(direction === 'left'){
        const targetCol = Number(target);
        if(!Number.isInteger(targetCol) || targetCol >= selection.from.col){
          return null;
        }
        return {
          from: { row: selection.from.row, col: targetCol },
          to: { row: selection.to.row, col: selection.from.col - 1 }
        };
      }
      return null;
    };

    const applyFillDragPreview = ()=>{
      const selection = fillDragStartSelection;
      const direction = fillDragDirection;
      const preview = normalizedFillPreviewRange;
      if(!selection || !direction || !preview){
        return false;
      }
      const changes = [];
      if(direction === 'down' || direction === 'up'){
        const targetRows = [];
        if(direction === 'down'){
          for(let r = preview.from.row; r <= preview.to.row; r++){
            targetRows.push(r);
          }
        }else{
          for(let r = preview.to.row; r >= preview.from.row; r--){
            targetRows.push(r);
          }
        }
        if(!targetRows.length){
          return false;
        }
        for(let c = selection.from.col; c <= selection.to.col; c++){
          const seedSequence = getSeedSequenceForColumn(selection, c);
          const fillValues = computeFillValues(seedSequence, direction, targetRows.length);
          const hasFormulaSeed = seedSequence.some(isFormulaLikeValue);
          const seedLength = seedSequence.length;
          for(let i = 0; i < targetRows.length; i++){
            let nextValue = fillValues[i];
            if(hasFormulaSeed && seedLength > 0){
              const seedIndex = resolveSeedPatternIndex(direction, seedLength, i);
              const sourceRow = selection.from.row + seedIndex;
              const sourceValue = seedSequence[seedIndex];
              if(isFormulaLikeValue(sourceValue)){
                nextValue = shiftFormulaForFill(sourceValue, targetRows[i] - sourceRow, 0);
              }
            }
            changes.push([targetRows[i], c, nextValue]);
          }
        }
      }else{
        const targetCols = [];
        if(direction === 'right'){
          for(let c = preview.from.col; c <= preview.to.col; c++){
            targetCols.push(c);
          }
        }else{
          for(let c = preview.to.col; c >= preview.from.col; c--){
            targetCols.push(c);
          }
        }
        if(!targetCols.length){
          return false;
        }
        for(let r = selection.from.row; r <= selection.to.row; r++){
          const seedSequence = getSeedSequenceForRow(selection, r);
          const fillValues = computeFillValues(seedSequence, direction, targetCols.length);
          const hasFormulaSeed = seedSequence.some(isFormulaLikeValue);
          const seedLength = seedSequence.length;
          for(let i = 0; i < targetCols.length; i++){
            let nextValue = fillValues[i];
            if(hasFormulaSeed && seedLength > 0){
              const seedIndex = resolveSeedPatternIndex(direction, seedLength, i);
              const sourceCol = selection.from.col + seedIndex;
              const sourceValue = seedSequence[seedIndex];
              if(isFormulaLikeValue(sourceValue)){
                nextValue = shiftFormulaForFill(sourceValue, 0, targetCols[i] - sourceCol);
              }
            }
            changes.push([r, targetCols[i], nextValue]);
          }
        }
      }
      if(changes.length){
        if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
          hotDebug('Debug: Shared.hot fill applied', {
            debugLabel,
            direction,
            cells: changes.length
          });
        }
        instance.setDataAtCell(changes, 'fill');
        return true;
      }
      return false;
    };

    const collectFillDownChangesForRows = (selection, targetRows)=>{
      if(!selection || !Array.isArray(targetRows) || !targetRows.length){
        return [];
      }
      const changes = [];
      for(let c = selection.from.col; c <= selection.to.col; c++){
        const seedSequence = getSeedSequenceForColumn(selection, c);
        const fillValues = computeFillValues(seedSequence, 'down', targetRows.length);
        const hasFormulaSeed = seedSequence.some(isFormulaLikeValue);
        const seedLength = seedSequence.length;
        for(let i = 0; i < targetRows.length; i++){
          let nextValue = fillValues[i];
          if(hasFormulaSeed && seedLength > 0){
            const seedIndex = resolveSeedPatternIndex('down', seedLength, i);
            const sourceRow = selection.from.row + seedIndex;
            const sourceValue = seedSequence[seedIndex];
            if(isFormulaLikeValue(sourceValue)){
              nextValue = shiftFormulaForFill(sourceValue, targetRows[i] - sourceRow, 0);
            }
          }
          changes.push([targetRows[i], c, nextValue]);
        }
      }
      return changes;
    };

    const parseA1LooseForAutoFill = (token, a1RowOffset)=>{
      const normalized = String(token == null ? '' : token).trim().toUpperCase().replace(/\$/g, '');
      const match = normalized.match(/^([A-Z]+)(\d+)$/);
      if(!match){
        return null;
      }
      const letters = match[1];
      let col = 0;
      for(let i = 0; i < letters.length; i += 1){
        col = (col * 26) + (letters.charCodeAt(i) - 64);
      }
      col -= 1;
      const row = Number(match[2]) - 1 + a1RowOffset;
      if(!Number.isInteger(row) || row < 0 || !Number.isInteger(col) || col < 0){
        return null;
      }
      return { row, col };
    };

    const extractFormulaReferenceRangesForAutoFill = (formulaValue, cache)=>{
      const key = String(formulaValue == null ? '' : formulaValue);
      const memo = cache instanceof Map ? cache : null;
      if(memo && memo.has(key)){
        return memo.get(key);
      }
      const formulaNS = Shared.formulaEngine || {};
      const a1RowOffset = Math.max(0, Number(getFormulaA1RowOffset()) || 0);
      let ranges = [];
      if(typeof formulaNS.extractReferences === 'function'){
        try{
          const extracted = formulaNS.extractReferences(key, { a1RowOffset });
          if(Array.isArray(extracted) && extracted.length){
            ranges = extracted
              .map(item => ({
                start: item?.start || null,
                end: item?.end || null
              }))
              .filter(item => item.start && item.end);
          }
        }catch(err){
          ranges = [];
        }
      }
      if(!ranges.length){
        const tokenRe = /\$?[A-Za-z]+\$?\d+(?::\$?[A-Za-z]+\$?\d+)?/g;
        const fallback = [];
        let match;
        while((match = tokenRe.exec(key)) !== null){
          const token = String(match[0] || '');
          if(!token){
            continue;
          }
          const parts = token.split(':');
          const start = parseA1LooseForAutoFill(parts[0], a1RowOffset);
          const end = parseA1LooseForAutoFill(parts[1] || parts[0], a1RowOffset);
          if(start && end){
            fallback.push({ start, end });
          }
        }
        ranges = fallback;
      }
      if(memo){
        memo.set(key, ranges);
      }
      return ranges;
    };

    const isFormulaReferenceRangePopulatedForAutoFill = (range)=>{
      if(!range?.start || !range?.end){
        return false;
      }
      const minRow = Math.min(range.start.row, range.end.row);
      const maxRow = Math.max(range.start.row, range.end.row);
      const minCol = Math.min(range.start.col, range.end.col);
      const maxCol = Math.max(range.start.col, range.end.col);
      for(let row = minRow; row <= maxRow; row += 1){
        for(let col = minCol; col <= maxCol; col += 1){
          const value = typeof instance.__hotGetDisplayDataAtCell === 'function'
            ? instance.__hotGetDisplayDataAtCell(row, col)
            : instance.getDataAtCell(row, col);
          if(!isMeaningfulValue(value)){
            return false;
          }
        }
      }
      return true;
    };

    const resolveFillHandleAutoFillDownTargetRow = (selection)=>{
      if(!selection){
        return null;
      }
      const visualRowCount = Math.max(0, Number(getVisualRowCount()) || 0);
      if(visualRowCount <= 0 || selection.to.row >= (visualRowCount - 1)){
        return null;
      }
      const formulaRangeCache = new Map();
      let hasReferenceDrivenFormula = false;
      for(let c = selection.from.col; c <= selection.to.col; c += 1){
        const seedSequence = getSeedSequenceForColumn(selection, c);
        for(let i = 0; i < seedSequence.length; i += 1){
          const seedValue = seedSequence[i];
          if(!isFormulaLikeValue(seedValue)){
            continue;
          }
          const ranges = extractFormulaReferenceRangesForAutoFill(seedValue, formulaRangeCache);
          if(Array.isArray(ranges) && ranges.length){
            hasReferenceDrivenFormula = true;
            break;
          }
        }
        if(hasReferenceDrivenFormula){
          break;
        }
      }
      if(!hasReferenceDrivenFormula){
        return null;
      }
      let targetEndRow = selection.to.row;
      for(let targetRow = selection.to.row + 1; targetRow < visualRowCount; targetRow += 1){
        const targetOffset = targetRow - (selection.to.row + 1);
        let canFillRow = true;
        for(let c = selection.from.col; c <= selection.to.col; c += 1){
          const seedSequence = getSeedSequenceForColumn(selection, c);
          const seedLength = seedSequence.length;
          if(seedLength <= 0){
            continue;
          }
          const hasFormulaSeed = seedSequence.some(isFormulaLikeValue);
          if(!hasFormulaSeed){
            continue;
          }
          const seedIndex = resolveSeedPatternIndex('down', seedLength, targetOffset);
          const sourceRow = selection.from.row + seedIndex;
          const sourceValue = seedSequence[seedIndex];
          if(!isFormulaLikeValue(sourceValue)){
            continue;
          }
          const shiftedFormula = shiftFormulaForFill(sourceValue, targetRow - sourceRow, 0);
          const ranges = extractFormulaReferenceRangesForAutoFill(shiftedFormula, formulaRangeCache);
          for(let i = 0; i < ranges.length; i += 1){
            if(!isFormulaReferenceRangePopulatedForAutoFill(ranges[i])){
              canFillRow = false;
              break;
            }
          }
          if(!canFillRow){
            break;
          }
        }
        if(!canFillRow){
          break;
        }
        targetEndRow = targetRow;
      }
      return targetEndRow > selection.to.row ? targetEndRow : null;
    };

    const applyFillHandleDoubleClickAutoFill = ()=>{
      const selection = getEffectiveSelectionRange();
      if(!selection){
        return false;
      }
      const targetEndRow = resolveFillHandleAutoFillDownTargetRow(selection);
      if(!Number.isInteger(targetEndRow) || targetEndRow <= selection.to.row){
        return false;
      }
      const targetRows = [];
      for(let row = selection.to.row + 1; row <= targetEndRow; row += 1){
        targetRows.push(row);
      }
      const changes = collectFillDownChangesForRows(selection, targetRows);
      if(!changes.length){
        return false;
      }
      instance.setDataAtCell(changes, 'fill:auto');
      const nextSelection = {
        from: { row: selection.from.row, col: selection.from.col },
        to: { row: targetEndRow, col: selection.to.col }
      };
      setLastRange(nextSelection);
      renderAg(instance.gridApi);
      fireHook('afterSelectionEnd', nextSelection.from.row, nextSelection.from.col, nextSelection.to.row, nextSelection.to.col);
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        hotDebug('Debug: Shared.hot fill handle auto-fill applied', {
          debugLabel,
          rowsFilled: targetRows.length,
          fromRow: selection.to.row + 1,
          toRow: targetEndRow
        });
      }
      return true;
    };

    const resetFillHandleDrag = (reason)=>{
      isFillHandleDragging = false;
      fillDragStartSelection = null;
      fillDragDirection = null;
      fillDragStartPoint = null;
      fillDragRafPending = false;
      pendingFillTarget = null;
      fillDragButtonsSeen = false;
      fillDragLastPointer = null;
      fillAutoScrollRafId = null;
      if(normalizedFillPreviewRange){
        setFillPreviewRange(null);
      }
    };

    const resetSelectionAutoScroll = ()=>{
      selectionDragLastPointer = null;
      selectionAutoScrollRafId = null;
    };

    function startFillHandleDrag(event){
      if(isFillHandleDragging){
        return;
      }
      const selection = getEffectiveSelectionRange();
      if(!selection){
        return;
      }
      isFillHandleDragging = true;
      fillDragStartSelection = {
        from: { row: selection.from.row, col: selection.from.col },
        to: { row: selection.to.row, col: selection.to.col }
      };
      fillDragDirection = null;
      fillDragStartPoint = {
        x: typeof event?.clientX === 'number' ? event.clientX : 0,
        y: typeof event?.clientY === 'number' ? event.clientY : 0
      };
      pendingFillTarget = null;
      fillDragButtonsSeen = false;
      fillDragLastPointer = {
        x: typeof event?.clientX === 'number' ? event.clientX : null,
        y: typeof event?.clientY === 'number' ? event.clientY : null
      };
      if(normalizedFillPreviewRange){
        setFillPreviewRange(null);
      }
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        hotDebug('Debug: Shared.hot fill handle drag start', { debugLabel, selection: fillDragStartSelection });
      }
    }

    let isDragSelecting = false;
    let dragAnchor = null;
    let suppressNextCellClick = false;
    let formulaReferenceDragState = null;
    let formulaReferenceDragLastPointer = null;
    let formulaReferenceAutoScrollRafId = null;
    let pendingDragCell = null;
    let dragRafPending = false;
    let enterPressedDuringEdit = false;
    let pendingHeaderSortSuppression = null;
    let isHeaderDragSelecting = false;
    let headerDragScope = null; // 'row' | 'column'
    let headerDragAnchor = null;
    let pendingHeaderDragIndex = null;
    let headerDragRafPending = false;
    let headerDragMouseDown = false;
    let headerDragColId = null;
    let headerDragStartPointer = null;
    let suppressNextHeaderLabelClickSelection = false;
    let headerSelectionHandledOnMouseDownColId = null;
    let isColumnHandleDragging = false;
    let columnHandleDragColIds = null;
    let columnHandleLastTargetIndex = null;
    let pendingColumnHandleMoveIndex = null;
    let columnHandleMoveRafPending = false;
    let pendingDeferredColumnMoveCommitId = null;
    let pendingDeferredColumnMoveCommitRunner = null;
    const MAX_DEFERRED_COLUMN_MOVE_COMMIT_ATTEMPTS = 8;
    let suppressColumnMoveCommitDepth = 0;
    let clearSortSelectionGuard = ()=>{};
    let armSortSelectionSnapshot = ()=>{};
    let restoreSortSelectionSnapshot = ()=>{};
    let pendingSortSelectionSnapshot = null;
    let suppressApiSelectionSyncForSort = false;
    let sortSelectionGuardTimerId = null;
    let isApplyingSortSelectionSnapshot = false;

    const MAX_CLIPBOARD_CELLS = 200000;

    const normalizeClipboardText = (text)=>{
      if(typeof text !== 'string'){
        return '';
      }
      return text.replace(/\r\n?/g, '\n').trimEnd();
    };

    // --- Undo/redo support for AG Grid path (Community) ---
    if(!Shared.undoManager && typeof require === 'function'){
      try{
        require('./undo.js');
      }catch(_err){
        // Runtime builds load undo.js before hot.js; CommonJS tests may load hot.js directly.
      }
    }
    const undoManager = Shared.undoManager || null;
    const resolveUndoTabId = ()=>hotNS.resolveTableTabId({
      hotInstance: instance, container, allowMissingOwner: true
    }) || '';
    const resolveUndoTarget = ()=>({ tabId: resolveUndoTabId(), allowGlobal: true });
    const undoScope = (()=>{
      if(container?.closest){
        const panel = container.closest('.panel');
        if(panel?.id){
          return panel.id;
        }
        const svgBox = container.closest('.svgbox');
        if(svgBox?.id){
          return svgBox.id;
        }
      }
      return container?.id || debugLabel;
    })();
    if(!undoManager || typeof undoManager.record !== 'function' || typeof undoManager.undo !== 'function' || typeof undoManager.redo !== 'function'){
      throw new Error(`Shared.hot.createStandardTable requires Shared.undoManager for ${debugLabel}`);
    }
    const pendingStructuralTransactions = new Map();
    const DEFAULT_LOAD_DATA_UNDO_MAX_CELLS = 12000;
    const loadDataUndoMaxCells = Number.isFinite(overrides?.loadDataUndoMaxCells)
      ? Math.max(0, Number(overrides.loadDataUndoMaxCells))
      : DEFAULT_LOAD_DATA_UNDO_MAX_CELLS;
    let undoLockDepth = 0;
    let undoStepSeq = 0;

    let lockedMutationChangeCapture = null;
    if(!Object.prototype.hasOwnProperty.call(hotNS, '__pendingClipboardMove')){
      hotNS.__pendingClipboardMove = null;
    }

    const syncStructuralUndoTransaction = (key, active, transactionFactory)=>{
      if(!key){
        return;
      }
      if(!active){
        pendingStructuralTransactions.delete(key);
        return;
      }
      if(typeof transactionFactory !== 'function'){
        return;
      }
      pendingStructuralTransactions.set(key, transactionFactory());
    };

    let refreshPendingStructuralTransactions = noop;
    const flushPendingStructuralTransactions = (reason)=>{
      refreshPendingStructuralTransactions(reason || 'flush');
      let flushed = false;
      const entries = Array.from(pendingStructuralTransactions.entries());
      for(let i = 0; i < entries.length; i += 1){
        const transaction = entries[i]?.[1];
        if(typeof transaction?.flush !== 'function'){
          continue;
        }
        try{
          flushed = transaction.flush(reason || 'flush') === true || flushed;
        }catch(err){
          console.error('Shared.hot structural transaction flush error', {
            debugLabel,
            key: entries[i]?.[0] || null,
            err
          });
        }
      }
      return flushed;
    };

    const unregisterPendingUndoTransactionSource = typeof undoManager?.registerPendingTransactionSource === 'function'
      ? undoManager.registerPendingTransactionSource({
        label: `table:${debugLabel}:pending-structural-transactions`,
        scope: undoScope,
        flushPendingTransactions: (reason)=>flushPendingStructuralTransactions(reason || 'undo-manager')
      })
      : noop;

    const withUndoLock = (phase, fn)=>{
      undoLockDepth += 1;
      try{
        return typeof fn === 'function' ? fn() : undefined;
      }finally{
        undoLockDepth = Math.max(0, undoLockDepth - 1);
      }
    };

    const cloneMatrix = (matrix)=>{
      if(!Array.isArray(matrix)){
        return [];
      }
      const cloned = new Array(matrix.length);
      for(let r = 0; r < matrix.length; r++){
        const row = Array.isArray(matrix[r]) ? matrix[r] : [];
        cloned[r] = row.slice();
      }
      return cloned;
    };

    const normalizeExclusionIndices = (indices)=>{
      if(!Array.isArray(indices)){
        return [];
      }
      return indices
        .map(value => Number(value))
        .filter(value => Number.isInteger(value) && value >= 0)
        .sort((a, b)=>a - b);
    };

    const normalizeExclusionCells = (cells)=>{
      if(!Array.isArray(cells)){
        return [];
      }
      const normalized = [];
      for(let i = 0; i < cells.length; i++){
        const cell = cells[i];
        const row = Number(cell?.row ?? cell?.[0]);
        const col = Number(cell?.col ?? cell?.[1]);
        if(!Number.isInteger(row) || !Number.isInteger(col) || row < 0 || col < 0){
          continue;
        }
        normalized.push({ row, col });
      }
      normalized.sort((a, b)=>{
        if(a.row !== b.row){
          return a.row - b.row;
        }
        return a.col - b.col;
      });
      return normalized;
    };

    const cloneExclusionState = (state)=>{
      const normalized = state && typeof state === 'object' ? state : {};
      return {
        rows: normalizeExclusionIndices(normalized.rows),
        cols: normalizeExclusionIndices(normalized.cols),
        cells: normalizeExclusionCells(normalized.cells)
      };
    };

    const normalizeLoadDataOptions = (options)=>{
      const normalized = {
        source: 'loadData',
        structureOperation: 'replace',
        recordUndo: false,
        skipUndo: false,
        suppressSchedule: false,
        undoLabel: null,
        maxUndoCells: loadDataUndoMaxCells,
        forceRowCount: null,
        forceColCount: null
      };
      if(typeof options === 'string' && options.trim()){
        normalized.source = options.trim();
        return normalized;
      }
      if(!options || typeof options !== 'object'){
        return normalized;
      }
      if(typeof options.source === 'string' && options.source.trim()){
        normalized.source = options.source.trim();
      }
      if(['replace', 'hydrate', 'import', 'view-projection', 'restore'].includes(options.structureOperation)){
        normalized.structureOperation = options.structureOperation;
      }
      if(options.recordUndo === true){
        normalized.recordUndo = true;
      }
      if(options.skipUndo === true){
        normalized.skipUndo = true;
      }
      if(options.suppressSchedule === true){
        normalized.suppressSchedule = true;
      }
      if(typeof options.undoLabel === 'string' && options.undoLabel.trim()){
        normalized.undoLabel = options.undoLabel.trim();
      }
      if(Number.isFinite(options.maxUndoCells)){
        normalized.maxUndoCells = Math.max(0, Number(options.maxUndoCells));
      }
      if(Number.isInteger(options.forceRowCount) && options.forceRowCount >= 0){
        normalized.forceRowCount = options.forceRowCount;
      }
      if(Number.isInteger(options.forceColCount) && options.forceColCount >= 0){
        normalized.forceColCount = options.forceColCount;
      }
      return normalized;
    };

    // Cell edits only extend addressed rows. The sparse geometry receipt is
    // independent of cell-value coalescing (e.g. cut followed by paste).
    const mergeCellHistoryGeometry = (before, after)=>{
      const byRow = new Map();
      for(const entry of [...before,...after]){
        const previous = byRow.get(entry.row);
        byRow.set(entry.row, previous
          ? {row:entry.row,before:Math.min(previous.before,entry.before),after:Math.max(previous.after,entry.after)}
          : entry);
      }
      return Array.from(byRow.values());
    };
    const captureCellHistoryGeometry = changes=>{
      const extensions = [];
      for(const change of changes){
        if(Number.isInteger(change.rowLengthBefore) && Number.isInteger(change.rowLengthAfter)
          && change.rowLengthAfter > change.rowLengthBefore){
          extensions.push({row:change.row,before:change.rowLengthBefore,after:change.rowLengthAfter});
        }
      }
      return mergeCellHistoryGeometry([],extensions);
    };
    const composePhysicalChanges = (changeGroups)=>{
      const composed = new Map();
      const groups = Array.isArray(changeGroups) ? changeGroups : [changeGroups];
      for(let groupIndex = 0; groupIndex < groups.length; groupIndex += 1){
        const group = Array.isArray(groups[groupIndex]) ? groups[groupIndex] : [];
        for(let changeIndex = 0; changeIndex < group.length; changeIndex += 1){
          const change = group[changeIndex];
          if(!change){
            continue;
          }
          const row = Number(change.row);
          const col = Number(change.col);
          if(!Number.isInteger(row) || row < 0 || !Number.isInteger(col) || col < 0){
            continue;
          }
          const key = `${row}:${col}`;
          const prev = change.prev;
          const next = change.next;
          if(!composed.has(key)){
            if(valuesMatchForChange(prev, next)){
              continue;
            }
            composed.set(key, { row, col, prev, next });
            continue;
          }
          const existing = composed.get(key);
          existing.next = next;
          if(valuesMatchForChange(existing.prev, existing.next)){
            composed.delete(key);
          }
        }
      }
      return Array.from(composed.values());
    };

    const captureLockedMutationChanges = changes => {
      if(!lockedMutationChangeCapture) return;
      for(const change of changes) lockedMutationChangeCapture.changes.push({...change});
    };

    const captureLockedMutationChangesDuring = (fn, policy = {})=>{
      const previousCapture = lockedMutationChangeCapture;
      const captured = [];
      lockedMutationChangeCapture = { changes: captured, policy };
      try{
        if(typeof fn === 'function'){
          fn();
        }
      }finally{
        lockedMutationChangeCapture = previousCapture;
      }
      return captured;
    };

    const areMatricesEqual = (left, right)=>{
      if(left === right){
        return true;
      }
      if(!Array.isArray(left) || !Array.isArray(right)){
        return false;
      }
      if(left.length !== right.length){
        return false;
      }
      for(let r = 0; r < left.length; r++){
        const leftRow = Array.isArray(left[r]) ? left[r] : [];
        const rightRow = Array.isArray(right[r]) ? right[r] : [];
        if(leftRow.length !== rightRow.length){
          return false;
        }
        for(let c = 0; c < leftRow.length; c++){
          if(!valuesMatchForChange(leftRow[c], rightRow[c])){
            return false;
          }
        }
      }
      return true;
    };

    const areExclusionStatesEqual = (left, right)=>{
      const a = cloneExclusionState(left);
      const b = cloneExclusionState(right);
      if(a.rows.length !== b.rows.length || a.cols.length !== b.cols.length || a.cells.length !== b.cells.length){
        return false;
      }
      for(let i = 0; i < a.rows.length; i++){
        if(a.rows[i] !== b.rows[i]){
          return false;
        }
      }
      for(let i = 0; i < a.cols.length; i++){
        if(a.cols[i] !== b.cols[i]){
          return false;
        }
      }
      for(let i = 0; i < a.cells.length; i++){
        if(a.cells[i].row !== b.cells[i].row || a.cells[i].col !== b.cells[i].col){
          return false;
        }
      }
      return true;
    };

    const areLoadDataSnapshotsEqual = (beforeSnapshot, afterSnapshot)=>{
      if(!beforeSnapshot || !afterSnapshot){
        return false;
      }
      if(beforeSnapshot.kind !== 'full' || afterSnapshot.kind !== 'full'){
        return false;
      }
      if(beforeSnapshot.rowCount !== afterSnapshot.rowCount || beforeSnapshot.colCount !== afterSnapshot.colCount){
        return false;
      }
      if(!areMatricesEqual(beforeSnapshot.data, afterSnapshot.data)){
        return false;
      }
      if(!areExclusionStatesEqual(beforeSnapshot.exclusions, afterSnapshot.exclusions)){
        return false;
      }
      return areFilterStatesEqual(beforeSnapshot.filters, afterSnapshot.filters);
    };

    const captureLoadDataUndoSnapshot = (maxCells)=>{
      const snapshotLimit = Number.isFinite(maxCells)
        ? Math.max(0, Number(maxCells))
        : loadDataUndoMaxCells;
      const matrix = dataHandle.current;
      const shape = getMatrixShape(matrix);
      const totalCells = Math.max(0, shape.rows * Math.max(shape.cols, colCount));
      if(snapshotLimit > 0 && totalCells > snapshotLimit){
        return {
          kind: 'degraded',
          rowCount,
          colCount,
          rows: shape.rows,
          cols: Math.max(shape.cols, colCount),
          totalCells,
          maxCells: snapshotLimit
        };
      }
      return {
        kind: 'full',
        rowCount,
        colCount,
        data: cloneMatrix(matrix),
        exclusions: cloneExclusionState(exclusionController.exportState()),
        filters: cloneFilterState(exportActiveFilterState())
      };
    };

    // Independent typed editor capacity can grow without a source revision.
    // Rebase the recorded editor extent over that spare capacity only after the
    // exact current source and the canonical history receipt have been proved.
    const rebaseTypedEditorExtent = (editor, from, to, policy)=>{
      const spareRows = editor?.matrix.length - from.dataRows;
      if(!editor?.typed || !policy?.cellReplay || colCount < from.cols || spareRows < 0
        || rowCount - from.rowSetting !== spareRows
        || editor.matrix.slice(from.dataRows).some(row=>row.some(value=>value !== '' && value != null))
        || editor.matrix.some(row=>row.slice(from.cols).some(value=>value !== ''))) return false;
      const owner = resolveTabById(instance.__workspaceTabId);
      const source = editor.summarySource();
      if(JSON.stringify(source.schema) !== JSON.stringify(owner.payload.config.inputData)
        || !Shared.dataViewPersistence.sameRawMatrix(source.matrix,owner.payload.data)) return false;
      const width = to.cols + colCount - from.cols;
      const rows = to.dataRows + spareRows;
      const capacity = Shared.summaryData.editorCapacity(declaredSummarySchema,policy.cellReplay.matrix,width,rows);
      if(capacity.matrix.length !== rows || capacity.matrix[0]?.length !== width) return false;
      editor.replace(capacity.matrix,to.rowSetting+spareRows,width);
      return true;
    };

    const applyPhysicalChanges = (physicalChanges, direction, changeSource, policy, geometry)=>{
      const source = changeSource || `UndoRedo.${direction}`;
      const preparedEditor = prepareCellProjection(source);
      if(!preparedEditor && requiresLinkedCellPreparation(source)) return refuseCellMutation();
      const matrix = preparedEditor?.matrix || dataHandle.current;
      const list = Array.isArray(physicalChanges) ? physicalChanges : [];
      if(!list.length){
        return;
      }
      let maxRow = -1;
      let maxCol = -1;
      for(let i = 0; i < list.length; i++){
        const { row, col } = list[i] || {};
        if(Number.isInteger(row) && row >= 0){
          maxRow = Math.max(maxRow, row);
        }
        if(Number.isInteger(col) && col >= 0){
          maxCol = Math.max(maxCol, col);
        }
      }
      if(maxRow < 0 || maxCol < 0){
        return;
      }
      const undo = direction === 'undo';
      const sourceWidth = undo ? 'after' : 'before';
      const targetWidth = undo ? 'before' : 'after';
      const extent = policy?.editorExtent;
      let rebased = false;
      if(extent){
        const from = extent[sourceWidth];
        if(!preparedEditor) return false;
        if(matrix.length !== from.dataRows || colCount !== from.cols || rowCount !== from.rowSetting){
          rebased = rebaseTypedEditorExtent(preparedEditor,from,extent[targetWidth],policy);
          if(!rebased) return false;
        }
        geometry = extent.rows;
      }
      // Refuse conflicting row geometry before touching cells. A recorded
      // extension may only remove the source cells it actually materialized.
      if(!rebased && geometry.some(entry => (matrix[entry.row]?.length || 0) !== entry[sourceWidth])) return false;
      const prevRows = matrix.length;
      const prevCols = colCount;
      if(preparedEditor){
        if(!rebased) preparedEditor.ensureCapacity(Math.max(maxRow + 1, rowCount), maxCol + 1);
      }
      else ensureCellEditCapacity(matrix, Math.max(maxRow + 1, rowCount), maxCol + 1);
      const payloadChanges = [];
      const validChanges = [];
      for(let i = 0; i < list.length; i++){
        const change = list[i];
        if(!change){
          continue;
        }
        const row = change.row;
        const col = change.col;
        if(!Number.isInteger(row) || !Number.isInteger(col) || row < 0 || col < 0){
          continue;
        }
        const value = direction === 'undo' ? change.prev : change.next;
        if(preparedEditor){
          if(!rebased) preparedEditor.write(row,col,value);
        }
        else writeSourceCell(matrix, row, col, value);
        payloadChanges.push({ row, col, value });
        validChanges.push(change);
      }
      if(!validChanges.length){
        return;
      }
      for(const entry of rebased ? [] : geometry){
        if(preparedEditor) preparedEditor.resizeRow(entry.row,entry[targetWidth]);
        else claimMutableRowAt(matrix,entry.row).length = entry[targetWidth];
      }
      if(extent && !rebased){
        const target = extent[targetWidth];
        preparedEditor.replace(matrix.slice(0,target.dataRows),target.rowSetting,target.cols);
      }
      const publish = ()=>{
        if(!preparedEditor) dataHandle.current = matrix;
        markDataRevision(`history-${direction}`);
        let formulaSynchronized = false;
        if(formulaEvaluationState.enabled){
          const model = ensureFormulaModelCurrent('apply-physical-changes');
          if(model){
            try{
              for(let i = 0; i < list.length; i += 1){
                const change = list[i];
                if(!change){
                  continue;
                }
                const row = Number(change.row);
                const col = Number(change.col);
                if(!Number.isInteger(row) || row < 0 || !Number.isInteger(col) || col < 0){
                  continue;
                }
                model.setCellRaw(row, col, direction === 'undo' ? change.prev : change.next);
              }
              formulaEvaluationState.dirty = false;
              formulaSynchronized = true;
            }catch(err){
              formulaSynchronized = false;
            }
          }
          if(!formulaSynchronized){
            markFormulaModelDirty('apply-physical-changes');
          }
        }
        if(dataHandle.current.length !== prevRows){
          syncRowData(instance.gridApi);
        }
        if(colCount !== prevCols){
          colHeaders = resolveColHeaders(colCount);
          rebuildColumns(instance.gridApi);
        }
      };
      if(preparedEditor) preparedEditor.afterPublish = publish;
      else publish();
      if(!preparedEditor) refreshColumnFiltersForDataMutation(`history-${direction}`);
      const accepted = syncOwnerTabPayloadDataChanges(payloadChanges, `table-history-${direction}`, {
        policy,
        source,
        hotInstance: instance,
        affectsAnalysis: validChanges.some(change => physicalChangeAffectsAnalysis(change, direction)),
        preparedEditor
      });
      if(preparedEditor && !accepted) return false;
      if(preparedEditor) refreshColumnFiltersForDataMutation(`history-${direction}`);
      // Undo/redo is a data mutation, not merely a grid repaint. Components
      // (including DataViews) observe the same afterChange contract as edits.
      // Resolve visual rows once; filtering may hide a physical row, but its
      // owner payload must still be updated above.
      const visualRows = new Map();
      const api = instance?.gridApi;
      if(api && typeof api.getDisplayedRowCount === 'function' && typeof api.getDisplayedRowAtIndex === 'function'){
        const displayedCount = api.getDisplayedRowCount();
        for(let visualRow = 0; visualRow < displayedCount; visualRow += 1){
          const physicalRow = Number(api.getDisplayedRowAtIndex(visualRow)?.data?.__rowIndex);
          if(Number.isInteger(physicalRow) && physicalRow >= 0){
            visualRows.set(physicalRow, visualRow + (usePinnedRows ? pinRowCount : 0));
          }
        }
      }
      const visualChanges = validChanges.flatMap(change => {
        const row = change.row;
        const visualRow = usePinnedRows && row < pinRowCount
          ? row
          : (visualRows.size ? visualRows.get(row) : toVisualRowIndex(row));
        if(!Number.isInteger(visualRow)){
          return [];
        }
        return [[visualRow, change.col,
          direction === 'undo' ? change.next : change.prev,
          direction === 'undo' ? change.prev : change.next]];
      });
      if(visualChanges.length){
        fireHook('afterChange', visualChanges, source);
      }
      triggerSchedule('afterChange', {
        source,
        physicalChanges: validChanges,
        direction
      });
      renderAg(instance.gridApi);
    };

    // Large clipboard pastes are one rectangular operation. Storing one
    // object per changed cell makes both recording and undo unnecessarily
    // expensive, and the cell-only form cannot restore rows created by the
    // paste. Keep a compact before/after rectangle plus the exact dimensions.
    const applyCompactPasteHistory = (patch, direction, changeSource, policy)=>{
      if(!patch || !Array.isArray(dataHandle.current)){
        return false;
      }
      const currentMatrix = dataHandle.current;
      const undo = direction === 'undo';
      const targetRows = direction === 'undo' ? patch.previousDataRows : patch.nextDataRows;
      const targetCols = direction === 'undo' ? patch.previousColCount : patch.nextColCount;
      const targetRowSetting = direction === 'undo' ? patch.previousRowSetting : patch.nextRowSetting;
      const targetValues = direction === 'undo' ? patch.oldRows : patch.newRows;
      if(!Number.isInteger(targetRows) || targetRows < 0
        || !Number.isInteger(targetCols) || targetCols < minimumInputColumns
        || (!patch.editorHistory && !Array.isArray(targetValues))){
        return false;
      }
      const physicalChanges = [];
      if(patch.editorHistory){
        for(const entry of patch.editorHistory.rows.values()){
          for(const cell of canonicalHistoryCells(entry)){
            if(!sameCanonicalCell(cell.before,cell.after)) physicalChanges.push({row:entry.row,col:cell.col,
              prev:cell.before,next:cell.after});
          }
        }
      }else{
        const oldRows = patch.oldRows, newRows = patch.newRows;
        for(let r=0; r<Math.max(oldRows.length,newRows.length); r++){
          const before = oldRows[r] || [], after = newRows[r] || [];
          for(let c=0; c<Math.max(before.length,after.length); c++){
            if(!valuesMatchForChange(before[c],after[c])) physicalChanges.push({row:patch.startRow+r,col:patch.startCol+c,
              prev:before[c],next:after[c]});
          }
        }
      }
      const preparedEditor = patch.editorHistory ? createCellProjection(changeSource) : null;
      let matrix = currentMatrix;
      if(patch.editorHistory){
        if(!preparedEditor || !policy.cellReplay) return false;
        const expectedRows = undo ? patch.editorHistory.afterCount : patch.editorHistory.beforeCount;
        const from = {dataRows:expectedRows,cols:undo?patch.nextColCount:patch.previousColCount,
          rowSetting:undo?patch.nextRowSetting:patch.previousRowSetting};
        if(preparedEditor.typed && (colCount !== from.cols || currentMatrix.length !== from.dataRows || rowCount !== from.rowSetting)){
          if(!rebaseTypedEditorExtent(preparedEditor,from,
            {dataRows:targetRows,cols:targetCols,rowSetting:targetRowSetting},policy)) return false;
          matrix = preparedEditor.matrix;
        }else{
          // Navigation may have allocated additional empty rows since the
          // command. They are spare editor capacity, never new source cells.
          if(currentMatrix.slice(expectedRows).some(row=>row.some(value=>value !== '' && value != null))) return false;
          const replay = prepareCanonicalCellReplay({data:currentMatrix.slice(0,expectedRows)},patch.editorHistory,direction);
          if(!replay) return false;
          matrix = replay.matrix;
          preparedEditor.replace(matrix,targetRowSetting,targetCols);
        }
      }
      const previousDataRows = currentMatrix.length;
      const previousColCount = colCount;
      if(!preparedEditor){
        matrix.length = targetRows;
        for(let rowIndex = 0; rowIndex < targetRows; rowIndex += 1){
          const row = ensureMutableRowAt(matrix, rowIndex, targetCols);
          if(row && row.length > targetCols){
            row.length = targetCols;
          }
        }
        for(let rowOffset = 0; rowOffset < targetValues.length; rowOffset += 1){
          const rowIndex = patch.startRow + rowOffset;
          if(rowIndex < 0 || rowIndex >= targetRows){
            continue;
          }
          const values = Array.isArray(targetValues[rowOffset]) ? targetValues[rowOffset] : [];
          const row = ensureMutableRowAt(matrix, rowIndex, targetCols);
          for(let colOffset = 0; colOffset < values.length; colOffset += 1){
            const colIndex = patch.startCol + colOffset;
            if(colIndex >= 0 && colIndex < targetCols){
              row[colIndex] = ownCell(values[colOffset]);
            }
          }
        }
        data = dataHandle.current = matrix;
        rowCount = targetRowSetting;
        colCount = targetCols;
      }
      const publish = ()=>{
        markDataRevision(`paste-history-${direction}`);
        if(formulaEvaluationState.enabled) markFormulaModelDirty(`paste-history-${direction}`);
        colHeaders = resolveColHeaders(colCount);
        if(matrix.length !== previousDataRows) syncRowData(instance.gridApi);
        if(colCount !== previousColCount) rebuildColumns(instance.gridApi);
      };
      if(preparedEditor){
        preparedEditor.afterPublish = publish;
        const accepted = syncOwnerTabPayloadDataChanges(physicalChanges.map(change=>({row:change.row,col:change.col,
          value:undo?change.prev:change.next})),`table-paste-history-${direction}`,{
          policy,source:changeSource,hotInstance:instance,affectsAnalysis:true,preparedEditor
        });
        if(!accepted) return false;
      }else publish();

      const savedSelection = direction === 'undo'
        ? patch.selectionBefore
        : patch.selectionAfter;
      if(savedSelection){
        const maxRow = Math.max(0, targetRows - 1);
        const maxCol = Math.max(0, targetCols - 1);
        const selection = {
          from: {
            row: Math.min(maxRow, Math.max(0, savedSelection.from.row)),
            col: Math.min(maxCol, Math.max(0, savedSelection.from.col))
          },
          to: {
            row: Math.min(maxRow, Math.max(0, savedSelection.to.row)),
            col: Math.min(maxCol, Math.max(0, savedSelection.to.col))
          }
        };
        setLastRange(selection);
        setSelectionRangeOverride(selection);
        applyProgrammaticSelectionRange(selection, {
          api: instance.gridApi,
          render: false,
          syncGridApi: true,
          fireHook: false
        });
      }

      refreshColumnFiltersForDataMutation(`paste-history-${direction}`);
      if(!preparedEditor) syncOwnerTabPayloadFullData(matrix, `table-paste-history-${direction}`, {
        policy,
        source: changeSource || `UndoRedo.${direction}.paste`,
        hotInstance: instance,
        affectsAnalysis: true,
        sourceAxesRestore: direction === 'undo' ? patch.axesBefore : patch.axesAfter
      });
      triggerSchedule('afterChange', {
        source: changeSource || `UndoRedo.${direction}.paste`,
        physicalChanges,
        direction
      });
      renderAg(instance.gridApi);
      return true;
    };

    const invalidatePendingClipboardMove = (reason, matcher)=>{
      const pending = hotNS.__pendingClipboardMove;
      if(!pending){
        return false;
      }
      if(typeof matcher === 'function' && !matcher(pending)){
        return false;
      }
      hotNS.__pendingClipboardMove = null;
      if(pending.step && pending.step.pendingClipboardMove){
        pending.step.pendingClipboardMove = false;
      }
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        hotDebug('Debug: Shared.hot pending clipboard move invalidated', {
          debugLabel,
          reason: reason || null
        });
      }
      return true;
    };

    const applyRecordedUndoStep = (step, direction, policy)=>{
      if(!step) return false;
      invalidatePendingClipboardMove(`${direction}:${step.label}`, pending => pending?.step === step);
      const changes = composePhysicalChanges([step.changes]);
      if(changes.length && applyPhysicalChanges(changes, direction, `UndoRedo.${direction}`, policy,step.editorGeometry) === false) return false;
      return changes.length > 0 || step.clipboardMoveMerged === true;
    };

    const pushUndoStep = (label, physicalChanges, options = {})=>{
      if(global.Main?.session?.isLinkedTableSource?.(instance)) return;
      const safeChanges = composePhysicalChanges([physicalChanges]);
      if(!safeChanges.length) return;
      if(options.preservePendingClipboardMove !== true){
        invalidatePendingClipboardMove(options.invalidateReason || label || 'pushUndoStep');
      }
      const step = {
        id: ++undoStepSeq,
        label: label || `table:${debugLabel}:change`,
        changes: safeChanges,
        editorGeometry:captureCellHistoryGeometry(physicalChanges)
      };
      if(options.pendingClipboardMove === true){
        step.pendingClipboardMove = true;
      }
      return recordEditorCommand(step.label, { kind: 'cells', step, policy: options.policy }) ? step : null;
    };

    const registerPendingClipboardMove = (clipboardText, sourceChanges, policy)=>{
      const safeSourceChanges = composePhysicalChanges([sourceChanges]);
      if(!safeSourceChanges.length || !clipboardText){
        hotNS.__pendingClipboardMove = null;
        return null;
      }
      const linkedCut = policy.linkedCut;
      const step = linkedCut ? null : pushUndoStep(`table:${debugLabel}:cut`, sourceChanges, {
        preservePendingClipboardMove: true,
        pendingClipboardMove: true, policy
      });
      if(!step && !linkedCut){
        hotNS.__pendingClipboardMove = null;
        return null;
      }
      const pending = {
        step, policy, linkedCut,
        clipboardText,
        sourceChanges: safeSourceChanges,
        sourceInstance: instance,
        sourceDebugLabel: debugLabel
      };
      hotNS.__pendingClipboardMove = pending;
      return pending;
    };

    const getPendingClipboardMoveForPaste = (clipboardText)=>{
      const pending = hotNS.__pendingClipboardMove;
      if(!pending || (!pending.linkedCut && pending.step?.pendingClipboardMove !== true)){
        return null;
      }
      // A move within one source is one history entry. Cross-owner cut and
      // paste are independent mutations of their respective sources.
      if(pending.sourceInstance !== instance || !clipboardText || clipboardText !== pending.clipboardText){
        return null;
      }
      return pending;
    };

    const upgradePendingClipboardMoveForPaste = (pending, pastePhysicalChanges)=>{
      if(pending?.linkedCut && pending.sourceInstance === instance){
        hotNS.__pendingClipboardMove = null;
        return true;
      }
      if(!pending?.step || pending.sourceInstance !== instance) return false;
      const step = pending.step;
      step.label = `table:${pending.sourceDebugLabel}:move`;
      step.pendingClipboardMove = false;
      step.clipboardMoveMerged = true;
      step.changes = composePhysicalChanges([pending.sourceChanges, pastePhysicalChanges]);
      step.editorGeometry = mergeCellHistoryGeometry(step.editorGeometry,captureCellHistoryGeometry(pastePhysicalChanges));
      hotNS.__pendingClipboardMove = null;
      return true;
    };

    const buildPhysicalChangeListFromVisualChanges = (changesForHook)=>{
      const list = [];
      if(!Array.isArray(changesForHook)){
        return list;
      }
      for(let i = 0; i < changesForHook.length; i++){
        const entry = changesForHook[i];
        if(!Array.isArray(entry) || entry.length < 4){
          continue;
        }
        const visualRow = Number(entry[0]);
        const visualCol = Number(entry[1]);
        if(!Number.isInteger(visualRow) || !Number.isInteger(visualCol) || visualRow < 0 || visualCol < 0){
          continue;
        }
        const physicalRow = toPhysicalRowIndex(visualRow);
        const physicalCol = toPhysicalColIndex(visualCol);
        if(!Number.isInteger(physicalRow) || !Number.isInteger(physicalCol) || physicalRow < 0 || physicalCol < 0){
          continue;
        }
        list.push({ row: physicalRow, col: physicalCol, prev: entry[2], next: entry[3] });
      }
      return list;
    };

    const recordUndoFromPhysicalChanges = (changeLabel, physical, source, policy)=>{
      if(undoLockDepth > 0){
        return;
      }
      if(typeof source === 'string' && source.startsWith('UndoRedo.')){
        return;
      }
      if(isUndoSuppressedSource(source)){
        return;
      }
      if(!physical.length){
        return;
      }
      pushUndoStep(`table:${debugLabel}:${changeLabel || (source || 'change')}`, physical, { policy });
    };

    const recordEditorCommand = (label, command) => !instance.__destroyed && recordSourceHistory(undoManager,
      { label, scope: undoScope, tabId: resolveUndoTabId() }, tableHistoryTarget(instance), command);

    // Source-specific state belongs to the same undo entry as its table mutation.
    const captureTableSourceState = () => hotOptions.captureSourceStructureState?.() ?? null;
    const recordSpliceHistory = (axis, at, count, inserting, before, after, removed, headers, sourceBefore, axesBefore, policy) => {
      if(global.Main?.session?.isLinkedTableSource?.(instance)) return false;
      const label = `table:${debugLabel}:${inserting ? 'insert' : 'delete'}-${axis === 'row' ? 'rows' : 'cols'}`;
      return recordEditorCommand(label, { kind: 'splice', policy, axis, at, count, inserting,
        before, after, removed, headers, sourceBefore, sourceAfter: axis === 'column' ? captureTableSourceState() : null,
        axesBefore, axesAfter: captureSourceHistoryGeometry(instance) });
    };

    const applySpliceHistory = (command, direction, policy) => {
      const {axis, at, count, inserting, removed, headers} = command;
      const undo = direction === 'undo';
      const insert = undo ? !inserting : inserting;
      const source = `${direction}:${inserting ? 'insert' : 'delete'}-${axis === 'row' ? 'rows' : 'cols'}`;
      // Use ordinary structural hooks to remap the owner's indexed metadata.
      // Publish only the final restored cells, not the intermediate blank splice.
      const applied = withTablePayloadSyncSuppressed(instance, () => {
        if(instance.alter(insert ? (axis === 'row' ? 'insert_row_above' : 'insert_col_left')
          : (axis === 'row' ? 'remove_row' : 'remove_col'), at, count, source) === false) return false;
        if(insert && removed){
          const matrix = dataHandle.current;
          if(axis === 'row'){
            for(let r=0; r<count; r++) matrix[at+r] = removed[r].map(ownCell);
            ensureDims(matrix, matrix.length, colCount);
          }else{
            for(let r=0; r<matrix.length; r++){
              const row = ensureMutableRowAt(matrix, r);
              for(let c=0; c<count; c++) row[at+c] = ownCell(removed[r]?.[c] ?? '');
            }
            if(Array.isArray(colHeadersSetting) && Array.isArray(headers)){
              colHeadersSetting.splice(at,count,...headers);
              colHeaders = resolveColHeaders(colCount);
            }
          }
          markDataRevision('history-splice-restore');
          markFormulaModelDirty('history-splice-restore');
          syncRowData(instance.gridApi);
          if(axis === 'column') rebuildColumns(instance.gridApi);
        }
        exclusionController.importState(undo ? command.before : command.after);
        if(command.sourceBefore != null || command.sourceAfter != null){
          hotOptions.restoreSourceStructureState?.(undo ? command.sourceBefore : command.sourceAfter);
        }
        return true;
      });
      if(!applied) return false;
      refreshColumnFiltersForDataMutation('history-splice-restore');
      syncOwnerTabPayloadFullData(dataHandle.current, 'table-history-splice', {
        policy,
        source, hotInstance: instance, affectsAnalysis: true, captureTableUi: true,
        sourceAxesRestore: undo ? command.axesBefore : command.axesAfter
      });
      triggerSchedule('afterChange',{source});
      renderAg(instance.gridApi);
      return true;
    };

    const recordCompactPasteHistory = (patch, label, policy)=>{
      if(!patch || !Number.isInteger(patch.changedCells) || patch.changedCells <= 0 || undoLockDepth > 0){
        return false;
      }
      invalidatePendingClipboardMove(label || 'compact-paste-history');
      const historyLabel = label || `table:${debugLabel}:paste`;
      if(global.Main?.session?.isLinkedTableSource?.(instance)) return false;
      return recordEditorCommand(historyLabel, { kind: 'compact-paste', policy,
        patch: { ...patch, axesAfter: captureSourceHistoryGeometry(instance) } });
    };

    const readRestoringEditorColumnCapacity = ()=>{
      if(summaryEditor) return null;
      const tabId = hotNS.resolveTableTabId({ hotInstance: instance, allowMissingOwner: true });
      const tab = resolveTabById(tabId);
      if(!tab?.type) return null;
      const lifecycle = Shared.componentLifecycle;
      const owner = { tabId };
      // The archive cache path and the ordinary redraw path both hydrate
      // the same owner table. Neither may bypass its saved editor extent.
      if(!lifecycle?.isRestoreTransactionActive?.(tab.type, owner)
        && !lifecycle?.getRenderCacheRestoreTransaction?.(tab.type, owner)) return null;
      const tableUi = tab.uiState?.component?.table;
      if(!tableUi || String(tableUi.tabId || '') !== tabId) return null;
      const columns = tableUi.editorColumnCapacity;
      return Number.isSafeInteger(columns) && columns >= minimumInputColumns ? columns : null;
    };

    const applyLoadDataMatrix = (nextData, options = {})=>{
      insideLoadDataMatrix = true;
      try{
      return _applyLoadDataMatrix(nextData, options);
      }finally{
        insideLoadDataMatrix = false;
      }
    };
    const _applyLoadDataMatrix = (nextData, options = {})=>{
      if(summaryEditor){
        const canonical = Shared.summaryData.projectEditorSource(declaredSummarySchema,nextData);
        declaredSummaryRows = canonical.matrix.length;
        const capacity = Shared.summaryData.editorCapacity(canonical.schema,canonical.matrix,
          Math.max(colCount,MIN_INPUT_COLS), rowCount);
        setSummaryEditor(capacity.schema, capacity.matrix);
        nextData = capacity.matrix;
        options = { ...options, forceRowCount: nextData.length, forceColCount: nextData[0].length };
      }
      const source = typeof options.source === 'string' && options.source ? options.source : 'loadData';
      const hasForcedRows = Number.isFinite(options.forceRowCount);
      const hasForcedCols = Number.isFinite(options.forceColCount);
      const hasForcedDims = hasForcedRows || hasForcedCols;
      const explicitExclusions = options.exclusionsState;
      const explicitFilters = options.filtersState;
      const existingExclusions = explicitExclusions
        ? null
        : (preserveExclusionsOnLoad ? exclusionController.exportState() : null);
      const existingFilters = explicitFilters
        ? EMPTY_FILTER_STATE
        : (preserveFiltersOnLoad ? cloneFilterState(exportActiveFilterState()) : EMPTY_FILTER_STATE);
      let incoming = Array.isArray(nextData) ? nextData : null;
      if(incoming && shrinkOnLoadData && !hasForcedDims){
        const debugEnabled = typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled();
        const shape = getMatrixShape(incoming);
        // Hydration and view switching project an existing owner matrix.
        // Only replacement/import may discard its trailing blank capacity.
        const projectsOwnerMatrix = options.structureOperation === 'hydrate'
          || options.structureOperation === 'view-projection';
        const trimmedShape = projectsOwnerMatrix ? shape : getMatrixFilledShape(incoming);
        if(trimmedShape.rows < shape.rows || trimmedShape.cols < shape.cols){
          incoming = trimMatrixToShape(incoming, trimmedShape);
          if(debugEnabled){
            hotDebug('Debug: Shared.hot loadData trimmed', {
              debugLabel,
              previousRows: shape.rows,
              previousCols: shape.cols,
              trimmedRows: trimmedShape.rows,
              trimmedCols: trimmedShape.cols
            });
          }
        }
        const nextRows = Math.max(baseRowCount, trimmedShape.rows);
        const nextCols = Math.max(baseColCount, trimmedShape.cols, minimumInputColumns);
        if(nextRows !== rowCount || nextCols !== colCount){
          if(debugEnabled){
            hotDebug('Debug: Shared.hot loadData resized', {
              debugLabel,
              previousRows: rowCount,
              previousCols: colCount,
              nextRows,
              nextCols,
              incomingRows: shape.rows,
              incomingCols: shape.cols,
              trimmedRows: trimmedShape.rows,
              trimmedCols: trimmedShape.cols
            });
          }
          rowCount = nextRows;
          colCount = nextCols;
        }
      }
      // Apply the saved ordinary editor extent before mounting columns or
      // invoking component header hooks. Spare columns are not source cells.
      // Explicit forced dimensions and typed summary capacity retain their
      // own authorities. Linked source geometry is independent of this
      // owner-local editor extent, just as for independent Raw sources.
      if(incoming && options.structureOperation === 'hydrate' && !hasForcedCols){
        const savedColumns = readRestoringEditorColumnCapacity();
        const sourceColumns = getMatrixShape(incoming).cols;
        // Bound untrusted capacity-only metadata without restricting real source data.
        if(savedColumns !== null && savedColumns >= sourceColumns
          && savedColumns <= Math.max(minimumInputColumns, sourceColumns) + 16384){
          colCount = savedColumns;
          autoGrowthState.preserveRestoredColumns = true;
          if(autoGrowthState.columnGrowFrameId != null){
            autoGrowthWindow.cancelAnimationFrame(autoGrowthState.columnGrowFrameId);
            autoGrowthState.columnGrowFrameId = null;
          }
        }
      }
      if(hasForcedRows){
        rowCount = Math.max(0, Number(options.forceRowCount) || 0);
      }
      if(hasForcedCols){
        colCount = Math.max(minimumInputColumns, Number(options.forceColCount) || minimumInputColumns);
      }
      if(incoming){
        rowCount = Math.max(rowCount, incoming.length);
      }
      data = incoming ? adoptMatrixForLoad(incoming, rowCount, colCount) : createEmptyData(rowCount, colCount);
      dataHandle.current = data;
      markDataRevision('loadData');
      syncFormulaModelActivityFromMatrix('load-data');
      colHeaders = resolveColHeaders(colCount);
      if(explicitExclusions && typeof explicitExclusions === 'object'){
        exclusionController.importState(cloneExclusionState(explicitExclusions), { silent: true, source: 'load-data-explicit' });
      }else if(existingExclusions){
        exclusionController.importState(existingExclusions, { silent: true, source: 'load-data-preserve' });
      }else{
        exclusionController.clearAll(true);
      }
      if(explicitFilters && typeof explicitFilters === 'object'){
        activeColumnFilters = new Map(Object.entries(cloneFilterState(explicitFilters).columns || {}));
      }else if(existingFilters && existingFilters !== EMPTY_FILTER_STATE){
        activeColumnFilters = new Map(Object.entries(existingFilters.columns || {}));
      }else{
        activeColumnFilters = new Map();
      }
      pruneActiveColumnFilters();
      rebuildCompiledColumnFilters();
      syncRowData(instance.gridApi);
      rebuildColumns(instance.gridApi);
      if(activeColumnFilters.size || compiledColumnFilters.size){
        notifyColumnFiltersChanged(source, { schedule: false });
      }else{
        dispatchFilterStateChanged(source);
      }
      recordCall('loadData', {
        containerId: container?.id || null,
        source,
        rows: data.length,
        firstRow: trimRow(Array.isArray(data[0]) ? data[0] : null)
      });
      fireHook('afterLoadData', {
        source,
        structureOperation: options.structureOperation || 'replace',
        rowCount,
        columnCount: colCount
      });
      if(scheduleOnLoadData && options.suppressSchedule !== true){
        triggerSchedule('afterLoadData', { source });
      }
      pendingViewportRestore = null;
      scrollViewportToTop();
      pendingViewportRestore = null;
      clearSelectedHeaderColumns();
      clearSelectedHeaderRows();
      setLastRange({ from: { row: 0, col: 0 }, to: { row: 0, col: 0 } });
      renderAg(instance.gridApi);
      return true;
    };

    // Full-table edits and their undo/redo snapshots must publish through the
    // same owner-aware path as individual cell edits. Never infer ownership from
    // the currently visible table: history can target an inactive tab.
    const publishLoadDataMutation = (source, reason, sourceAxesRestore, policy, replacementSource)=>
      syncOwnerTabPayloadFullData(dataHandle.current, reason, {
        hotInstance: instance,
        source,
        affectsAnalysis: true,
        policy, replaceSource: !sourceAxesRestore,
        sourceAxesRestore, replacementSource
      });

    const completeLoadDataMutation = (source, reason, schedule = true, sourceAxesRestore = null, policy, replacementSource)=>{
      const published = publishLoadDataMutation(source, reason, sourceAxesRestore, policy, replacementSource);
      if(schedule && scheduleOnLoadData){
        triggerSchedule('afterLoadData', { source });
      }
      return published;
    };

    const applyLoadDataUndoSnapshot = (snapshot, source)=>{
      if(!snapshot || snapshot.kind !== 'full'){
        return false;
      }
      return withUndoLock('loadDataSnapshot', ()=>applyLoadDataMatrix(
        cloneMatrix(snapshot.data),
        {
          source: typeof source === 'string' && source ? source : 'UndoRedo.loadData',
          structureOperation: 'restore',
          forceRowCount: snapshot.rowCount,
          forceColCount: snapshot.colCount,
          exclusionsState: snapshot.exclusions,
          filtersState: snapshot.filters,
          // History publication follows source-structure restoration, not the
          // intermediate AG Grid projection.
          suppressSchedule: true
        }
      )) !== false;
    };

    const buildClipboardTextFromRange = (range)=>{
      const normalized = normalizeRange(range);
      if(!normalized){
        return null;
      }
      const rowCountLocal = normalized.to.row - normalized.from.row + 1;
      const colCountLocal = normalized.to.col - normalized.from.col + 1;
      if(rowCountLocal <= 0 || colCountLocal <= 0){
        return '';
      }
      const totalCells = rowCountLocal * colCountLocal;
      if(totalCells > MAX_CLIPBOARD_CELLS){
        console.warn('Shared.hot AG clipboard export skipped: selection too large', { debugLabel, totalCells, limit: MAX_CLIPBOARD_CELLS });
        return null;
      }
      const matrix = dataHandle.current;
      const lines = [];
      for(let visualRow = normalized.from.row; visualRow <= normalized.to.row; visualRow++){
        const physicalRow = toPhysicalRowIndex(visualRow);
        const row = Number.isInteger(physicalRow) && Array.isArray(matrix[physicalRow]) ? matrix[physicalRow] : [];
        const values = [];
        for(let visualCol = normalized.from.col; visualCol <= normalized.to.col; visualCol++){
          const physicalCol = toPhysicalColIndex(visualCol);
          const value = Number.isInteger(physicalCol) ? row[physicalCol] : null;
          values.push(value == null ? '' : String(value));
        }
        lines.push(values.join('\t'));
      }
      return lines.join('\n');
    };

    const getSelectedHeaderColumnsSorted = ()=>{
      const explicitColumns = Array.from(selectedHeaderColumns)
        .map(col => Number(col))
        .filter(col => Number.isInteger(col) && col >= 0 && col < colCount)
        .sort((a, b)=>a - b);
      if(explicitColumns.length){
        return explicitColumns;
      }
      return getFullColumnSelectionColumns();
    };

    const resolveRowSpanForSelection = ()=>{
      const normalized = getEffectiveSelectionRange();
      if(normalized){
        return {
          startRow: normalized.from.row,
          endRow: normalized.to.row
        };
      }
      const lastRow = Math.max(0, getVisualRowCount() - 1);
      return { startRow: 0, endRow: lastRow };
    };

    const buildClipboardTextFromColumns = (columns, rowStart, rowEnd)=>{
      const sortedColumns = Array.isArray(columns)
        ? columns.filter(col => Number.isInteger(col) && col >= 0 && col < colCount).slice().sort((a, b)=>a - b)
        : [];
      if(!sortedColumns.length){
        return '';
      }
      const startRow = Number.isInteger(rowStart) ? Math.max(0, rowStart) : 0;
      const endRowResolved = Number.isInteger(rowEnd) ? Math.max(startRow, rowEnd) : startRow;
      const totalCells = (endRowResolved - startRow + 1) * sortedColumns.length;
      if(totalCells > MAX_CLIPBOARD_CELLS){
        console.warn('Shared.hot AG clipboard export skipped: selection too large', { debugLabel, totalCells, limit: MAX_CLIPBOARD_CELLS });
        return null;
      }
      const matrix = dataHandle.current;
      const lines = [];
      for(let visualRow = startRow; visualRow <= endRowResolved; visualRow += 1){
        const physicalRow = toPhysicalRowIndex(visualRow);
        const row = Number.isInteger(physicalRow) && Array.isArray(matrix[physicalRow]) ? matrix[physicalRow] : [];
        const values = sortedColumns.map(visualCol => {
          const physicalCol = toPhysicalColIndex(visualCol);
          const value = Number.isInteger(physicalCol) ? row[physicalCol] : null;
          return value == null ? '' : String(value);
        });
        lines.push(values.join('\t'));
      }
      return lines.join('\n');
    };



    const groupContiguousVisualIndexes = indexes => {
      const sorted = Array.from(new Set((Array.isArray(indexes) ? indexes : [])
        .filter(index => Number.isInteger(index) && index >= 0)))
        .sort((a, b) => a - b);
      const groups = [];
      for(let i = 0; i < sorted.length; i += 1){
        const value = sorted[i];
        const previous = groups[groups.length - 1];
        if(previous && value === previous.end + 1){
          previous.end = value;
        }else{
          groups.push({ start: value, end: value });
        }
      }
      return groups;
    };

    const buildSelectionRangesFromColumns = (columns, rowStart, rowEnd)=>groupContiguousVisualIndexes(columns).map(group => ({
      from: { row: rowStart, col: group.start },
      to: { row: rowEnd, col: group.end }
    }));

    const buildVisualClearChangesForColumns = (columns, rowStart, rowEnd)=>{
      if(!Array.isArray(columns) || !columns.length){
        return [];
      }
      const startRowResolved = Number.isInteger(rowStart) ? rowStart : 0;
      const endRowResolved = Number.isInteger(rowEnd) ? Math.max(startRowResolved, rowEnd) : startRowResolved;
      const changes = [];
      for(let r = startRowResolved; r <= endRowResolved; r += 1){
        for(let i = 0; i < columns.length; i += 1){
          changes.push([r, columns[i], '']);
        }
      }
      return changes;
    };

    const writeClipboardText = async (text)=>{
      if(typeof text !== 'string'){
        return false;
      }
      try{
        if(typeof navigator?.clipboard?.writeText === 'function'){
          await navigator.clipboard.writeText(text);
          return true;
        }
      }catch(err){
        // fallback below
      }
      try{
        const doc = container?.ownerDocument || document;
        const textarea = doc.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', 'readonly');
        textarea.style.position = 'fixed';
        textarea.style.left = '-9999px';
        textarea.style.top = '0';
        textarea.style.opacity = '0';
        doc.body.appendChild(textarea);
        textarea.select();
        textarea.setSelectionRange(0, textarea.value.length);
        const ok = typeof doc.execCommand === 'function' ? doc.execCommand('copy') : false;
        doc.body.removeChild(textarea);
        return !!ok;
      }catch(err){
        return false;
      }
    };

    const fireAfterCopy = (normalizedOrRanges)=>{
      if(Array.isArray(normalizedOrRanges)){
        if(normalizedOrRanges.length){
          fireHook('afterCopy', null, normalizedOrRanges);
        }
        return;
      }
      const normalized = normalizeRange(normalizedOrRanges);
      if(!normalized){
        return;
      }
      fireHook('afterCopy', null, [{
        startRow: normalized.from.row,
        startCol: normalized.from.col,
        endRow: normalized.to.row,
        endCol: normalized.to.col
      }]);
    };

    const getSelectedVisualRowsSorted = ()=>{
      if(selectedHeaderPhysicalRows.size){
        const selectedPhysicalRows = new Set(
          Array.from(selectedHeaderPhysicalRows)
            .map(Number)
            .filter(row => Number.isInteger(row) && row >= 0)
        );
        const explicitRows = [];
        const api = instance?.gridApi || null;
        if(api && typeof api.getDisplayedRowCount === 'function' && typeof api.getDisplayedRowAtIndex === 'function'){
          try{
            const displayedCount = api.getDisplayedRowCount();
            for(let visualRow = 0; visualRow < displayedCount; visualRow += 1){
              const physicalRow = Number(api.getDisplayedRowAtIndex(visualRow)?.data?.__rowIndex);
              if(selectedPhysicalRows.has(physicalRow)){
                explicitRows.push(visualRow + (usePinnedRows ? pinRowCount : 0));
              }
            }
          }catch(err){
            explicitRows.length = 0;
          }
        }else if(Array.isArray(fallbackDisplayedPhysicalRows)){
          fallbackDisplayedPhysicalRows.forEach((physicalRow, visualRow)=>{
            if(selectedPhysicalRows.has(Number(physicalRow))){
              explicitRows.push(visualRow);
            }
          });
        }else{
          selectedPhysicalRows.forEach(physicalRow=>{
            if(physicalRow < dataHandle.current.length){
              explicitRows.push(physicalRow);
            }
          });
          explicitRows.sort((a, b)=>a - b);
        }
        if(explicitRows.length){
          return explicitRows;
        }
      }
      const rangeRows = getFullRowSelectionRows();
      if(rangeRows.length){
        return rangeRows;
      }
      if(overrides?.rowSelectionAffectsClipboard === false){
        return [];
      }
      const api = instance?.gridApi;
      if(!api || typeof api.getSelectedNodes !== 'function'){
        return [];
      }
      const rows = api.getSelectedNodes()
        .map(node => {
          const physicalRow = Number(node?.data?.__rowIndex);
          if(!Number.isInteger(physicalRow) || physicalRow < 0){
            return null;
          }
          const visualRow = toVisualRowIndex(physicalRow);
          return Number.isInteger(visualRow) && visualRow >= 0 ? visualRow : null;
        })
        .filter(row => row !== null);
      return Array.from(new Set(rows)).sort((a, b)=>a - b);
    };

    const buildClipboardTextFromRows = (rows)=>{
      if(!Array.isArray(rows) || !rows.length){
        return '';
      }
      const totalCells = rows.length * colCount;
      if(totalCells > MAX_CLIPBOARD_CELLS){
        console.warn('Shared.hot AG clipboard export skipped: selection too large', { debugLabel, totalCells, limit: MAX_CLIPBOARD_CELLS });
        return null;
      }
      const matrix = dataHandle.current;
      return rows.map(visualRow => {
        const physicalRow = toPhysicalRowIndex(visualRow);
        const row = Number.isInteger(physicalRow) && Array.isArray(matrix[physicalRow]) ? matrix[physicalRow] : [];
        return Array.from({ length: colCount }, (_, visualCol)=>{
          const physicalCol = toPhysicalColIndex(visualCol);
          const value = Number.isInteger(physicalCol) ? row[physicalCol] : null;
          return value == null ? '' : String(value);
        }).join('\t');
      }).join('\n');
    };

    const buildSelectionRangesFromRows = rows => groupContiguousVisualIndexes(rows).map(group => ({
      from: { row: group.start, col: 0 },
      to: { row: group.end, col: Math.max(0, colCount - 1) }
    }));

    const buildVisualClearChangesForRows = (rows)=>{
      const changes = [];
      rows.forEach(row => {
        for(let col = 0; col < colCount; col += 1){
          changes.push([row, col, '']);
        }
      });
      return changes;
    };

    const resolveClipboardSelectionSnapshot = ()=>{
      const normalized = getEffectiveSelectionRange();
      const selectedRows = getSelectedVisualRowsSorted();
      const selectedColumns = getSelectedHeaderColumnsSorted();
      const useSelectedRows = selectedRows.length > 0;
      const useSelectedColumns = !useSelectedRows && selectedColumns.length > 0;
      const rowSpan = useSelectedColumns ? resolveRowSpanForSelection() : null;
      const text = useSelectedRows
        ? buildClipboardTextFromRows(selectedRows)
        : (useSelectedColumns
          ? buildClipboardTextFromColumns(selectedColumns, rowSpan.startRow, rowSpan.endRow)
          : buildClipboardTextFromRange(normalized));
      const ranges = useSelectedRows
        ? buildSelectionRangesFromRows(selectedRows)
        : (useSelectedColumns
          ? buildSelectionRangesFromColumns(selectedColumns, rowSpan.startRow, rowSpan.endRow)
          : (normalized ? [normalized] : []));
      return {
        normalized,
        selectedRows,
        selectedColumns,
        useSelectedRows,
        useSelectedColumns,
        rowSpan,
        text,
        ranges,
        kind: useSelectedRows ? 'rows' : (useSelectedColumns ? 'columns' : 'range')
      };
    };

    const hasClipboardSelection = ()=>{
      if(selectedHeaderPhysicalRows.size || selectedHeaderColumns.size || getEffectiveSelectionRange()){
        return true;
      }
      const api = instance?.gridApi || null;
      if(!api || typeof api.getSelectedNodes !== 'function'){
        return false;
      }
      try{
        return api.getSelectedNodes().length > 0;
      }catch(err){
        return false;
      }
    };

    // Capture visual-to-physical addressing before yielding to the OS.
    // Sorting/filtering can change it without changing the source matrix.
    const captureClipboardSelectionMapping = ranges => {
      const rows = new Map(), cols = new Map();
      for(const range of ranges){
        for(let row=range.from.row; row<=range.to.row; row++){
          if(!rows.has(row)) rows.set(row, toPhysicalRowIndex(row));
        }
        for(let col=range.from.col; col<=range.to.col; col++){
          if(!cols.has(col)) cols.set(col, toPhysicalColIndex(col));
        }
      }
      return { rows, cols };
    };
    const isCurrentClipboardSelectionMapping = ({rows,cols}) =>
      [...rows].every(([visual,physical]) => Number.isInteger(physical)
        && physical >= 0 && physical < dataHandle.current.length && toPhysicalRowIndex(visual) === physical)
      && [...cols].every(([visual,physical]) => Number.isInteger(physical)
        && physical >= 0 && physical < colCount && toPhysicalColIndex(visual) === physical);

    const writeClipboardSelection = async (snapshotOverride, mode)=>{
      const cut = mode === 'cut';
      if(cut && instance.__dataViewsReadOnly === true) return false;
      const snapshot = snapshotOverride || resolveClipboardSelectionSnapshot();
      if(snapshot.text == null || !snapshot.ranges.length) return false;
      const owner = captureClipboardOwner(instance, container);
      const mapping = captureClipboardSelectionMapping(snapshot.ranges);
      if(!isCurrentClipboardOwner(instance, container, owner)
        || !isCurrentClipboardSelectionMapping(mapping)) return false;
      const generation = ++clipboardWriteGeneration;
      // A newer intent must never merge with an earlier cut history entry.
      invalidatePendingClipboardMove(mode);
      const ok = await writeClipboardText(snapshot.text);
      if(!ok || generation !== clipboardWriteGeneration
        || !isCurrentClipboardOwner(instance, container, owner)
        || !isCurrentClipboardSelectionMapping(mapping)) return false;
      const normalizedClipboard = normalizeClipboardText(snapshot.text);
      if(cut){
        if(instance.__dataViewsReadOnly === true) return false;
        const changes = snapshot.ranges.flatMap(range =>
          buildVisualClearChangesForColumns(
            Array.from({length:range.to.col-range.from.col+1},(_,i)=>range.from.col+i),
            range.from.row,range.to.row));
        // Capture at the actual physical mutation, not by resolving the same
        // visual addresses again after a filter refresh or a change hook.
        let accepted;
        const policy = {};
        const cutPhysicalChanges = withUndoLock('clipboard-cut-clear', ()=>
          captureLockedMutationChangesDuring(()=>{ accepted=instance.setDataAtCell(changes,'cut'); }, policy));
        if(accepted === false) return false;
        registerPendingClipboardMove(normalizedClipboard, cutPhysicalChanges, policy);
      }
      if(isCurrentClipboardSelectionMapping(mapping)){
        setClipboardOutlineState({mode,ranges:snapshot.ranges,clipboardText:normalizedClipboard},mode);
      }
      fireAfterCopy((snapshot.useSelectedRows || snapshot.useSelectedColumns)
        ? snapshot.ranges : snapshot.normalized);
      return true;
    };
    const copySelectionToClipboard = snapshot => writeClipboardSelection(snapshot,'copy');
    const cutSelectionToClipboard = snapshot => writeClipboardSelection(snapshot,'cut');

    const pinFirstRow = overrides?.pinFirstRow;
    let pinRowCount = Number.isInteger(pinFirstRow)
      ? Math.max(0, pinFirstRow)
      : (pinFirstRow === true ? 1 : 0);
    const shouldPinRows = pinRowCount > 0;
    const virtualizationConfig = (() => {
      const raw = Object.assign({}, hotOptions.virtualization || {}, overrides?.virtualization || {});
      const enabled = raw.enabled !== false;
      const thresholds = {
        rows: Number.isFinite(raw.thresholds?.rows) ? raw.thresholds.rows : 2000,
        cols: Number.isFinite(raw.thresholds?.cols) ? raw.thresholds.cols : 200,
        cells: Number.isFinite(raw.thresholds?.cells) ? raw.thresholds.cells : 200000
      };
      const rowBuffer = Number.isFinite(raw.rowBuffer) ? raw.rowBuffer : null;
      const rowBufferLarge = Number.isFinite(raw.rowBufferLarge)
        ? raw.rowBufferLarge
        : (Number.isFinite(raw.rowBuffer) ? raw.rowBuffer : 6);
      // Use the large-table buffer from the start. Switching rowBuffer while
      // replacing rowData makes AG Grid perform another layout exactly when a
      // paste first crosses the large-data threshold.
      const stableRowBuffer = Number.isFinite(raw.rowBuffer)
        ? raw.rowBuffer
        : rowBufferLarge;
      const suppressColumnVirtualisation = typeof raw.suppressColumnVirtualisation === 'boolean'
        ? raw.suppressColumnVirtualisation
        : null;
      return {
        enabled,
        thresholds,
        rowBuffer,
        rowBufferLarge,
        stableRowBuffer,
        suppressColumnVirtualisation
      };
    })();
    // Editable table header rows are rendered through AG Grid's native pinned-top
    // row layer. Horizontal wheel/trackpad deltas are relayed to AG Grid's real
    // bottom horizontal scrollbar below, so pinned rows, column headers, and body
    // rows all follow the same internal scroll path as dragging the scrollbar.
    let usePinnedRows = shouldPinRows;
    if(shouldPinRows && typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
      hotDebug('Debug: Shared.hot pinFirstRow render mode resolved', {
        debugLabel,
        mode: 'ag-pinned-top-rows'
      });
    }
    const isPinnedPhysicalRow = (physicalRow)=>(
      pinRowCount > 0
      && Number.isInteger(physicalRow)
      && physicalRow >= 0
      && physicalRow < pinRowCount
    );
    const isPinnedOrHeaderRow = (physicalRow)=>(
      isHeaderRow(physicalRow)
      || isPinnedPhysicalRow(physicalRow)
    );

    const resolveVirtualizationState = (shape)=>{
      const rows = Math.max(0, Number(shape?.rows) || 0);
      const cols = Math.max(0, Number(shape?.cols) || 0);
      const cells = rows * cols;
      if(!virtualizationConfig.enabled){
        return {
          enabled: false,
          rows,
          cols,
          cells,
          isLarge: false,
          rowBuffer: null,
          suppressColumnVirtualisation: virtualizationConfig.suppressColumnVirtualisation
        };
      }
      const isLarge = rows >= virtualizationConfig.thresholds.rows
        || cols >= virtualizationConfig.thresholds.cols
        || cells >= virtualizationConfig.thresholds.cells;
      return {
        enabled: true,
        rows,
        cols,
        cells,
        isLarge,
        rowBuffer: isLarge ? virtualizationConfig.rowBufferLarge : virtualizationConfig.stableRowBuffer,
        suppressColumnVirtualisation: virtualizationConfig.suppressColumnVirtualisation
      };
    };

    const getDataShape = ()=>({
      rows: Array.isArray(dataHandle.current) ? dataHandle.current.length : 0,
      cols: colCount
    });

    const virtualizationStateMatches = (prev, next)=>(
      !!prev
      && prev.enabled === next.enabled
      && prev.rowBuffer === next.rowBuffer
      && prev.suppressColumnVirtualisation === next.suppressColumnVirtualisation
    );

    let virtualizationState = resolveVirtualizationState(getDataShape());
    if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
      hotDebug('Debug: Shared.hot virtualization initialized', Object.assign({ debugLabel }, virtualizationState));
    }

    const buildRowData = ()=>Shared.agGrid?.buildRowData
      ? Shared.agGrid.buildRowData(dataHandle.current)
      : Array.from({ length: dataHandle.current.length }, (_, idx)=>({ __rowIndex: idx }));
    let rowData = buildRowData();
    if(shouldPinRows && typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
      hotDebug('Debug: Shared.hot pinFirstRow enabled', {
        debugLabel,
        count: pinRowCount,
        mode: 'ag-pinned-top-rows'
      });
    }
    const getPinnedTopRowData = ()=>{
      if(!usePinnedRows || !Array.isArray(rowData) || !rowData.length){
        return [];
      }
      return rowData.slice(0, Math.min(pinRowCount, rowData.length));
    };
    const getBodyRowData = (rows = rowData)=>{
      if(!Array.isArray(rows) || !rows.length){
        return [];
      }
      return usePinnedRows
        ? rows.slice(Math.min(pinRowCount, rows.length))
        : rows;
    };

    const exposeGridScrollRowgroup = (viewport, containerClass, label)=>{
      const rows = Array.from(viewport.children).find(node => node.classList.contains(containerClass));
      if(rows?.getAttribute('role') !== 'rowgroup'){
        return viewport.getAttribute('role') === 'rowgroup' && rows?.getAttribute('role') === 'presentation';
      }
      // Move the existing rowgroup role to its focusable scroll viewport.
      // A named group surrounding a rowgroup interrupts the grid's row hierarchy.
      rows.setAttribute('role', 'presentation');
      viewport.setAttribute('role', 'rowgroup');
      viewport.setAttribute('aria-label', label);
      return true;
    };

    const ensurePinnedTopScrollAccessibility = ()=>{
      const viewport = container.querySelector(
        '.ag-floating-top .ag-center-cols-viewport, .ag-floating-top-viewport, .ag-pinned-top .ag-center-cols-viewport, .ag-pinned-top-viewport'
      );
      if(!viewport){
        return;
      }
      if(!exposeGridScrollRowgroup(viewport, 'ag-floating-top-container',
        `${String(overrides?.ariaLabel || 'Data table').trim() || 'Data table'} pinned rows horizontal scroll area`)) return;
      viewport.tabIndex = 0;
      viewport.classList.add('hot-pinned-row-scroll-region');
    };

    const applyPinnedTopRowData = (api)=>{
      if(!api){
        return;
      }
      const pinned = getPinnedTopRowData();
      try{
        let updated = false;
        if(typeof api.setPinnedTopRowData === 'function'){
          api.setPinnedTopRowData(pinned);
          updated = true;
        }else if(typeof api.setGridOption === 'function'){
          api.setGridOption('pinnedTopRowData', pinned);
          updated = true;
        }
        if(updated && typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
          hotDebug('Debug: Shared.hot AG pinned top row data updated', { debugLabel, count: pinned.length });
        }
      }catch(err){
        console.error('Shared.hot AG pinned top row update error', err);
      }
    };

    const refreshPinnedRowLayout = (api, reason)=>{
      if(!api){
        return;
      }
      const refresh = (phase)=>{
        try{
          if(typeof api.resetRowHeights === 'function'){
            api.resetRowHeights();
          }
          if(typeof api.onRowHeightChanged === 'function'){
            api.onRowHeightChanged();
          }
          if(typeof api.redrawRows === 'function'){
            api.redrawRows();
          }else if(typeof api.refreshCells === 'function'){
            api.refreshCells({ force: true });
          }
          if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
            hotDebug('Debug: Shared.hot pinFirstRow layout refreshed', { debugLabel, reason, phase, pinRowCount });
          }
        }catch(err){
          console.error('Shared.hot pinFirstRow layout refresh error', {
            debugLabel,
            reason,
            phase,
            message: err?.message || String(err)
          });
        }
      };
      refresh('immediate');
      const doc = container?.ownerDocument || document;
      const win = doc?.defaultView || global;
      const raf = typeof win?.requestAnimationFrame === 'function'
        ? win.requestAnimationFrame.bind(win)
        : (fn)=>win.setTimeout(fn, 16);
      raf(()=>refresh('raf'));
    };

    let horizontalWheelRedirectHandler = null;
    let horizontalWheelRedirectAttached = false;
    let horizontalScrollAuthority = null;

    const resolveAgHorizontalScrollbarViewport = ()=>{
      if(horizontalScrollAuthority && horizontalScrollAuthority.isConnected){
        return horizontalScrollAuthority;
      }
      if(!container || typeof container.querySelector !== 'function'){
        horizontalScrollAuthority = null;
        return null;
      }
      const viewport = container.querySelector('.ag-body-horizontal-scroll-viewport');
      horizontalScrollAuthority = viewport && typeof viewport.scrollLeft === 'number' ? viewport : null;
      return horizontalScrollAuthority;
    };

    const getAgHorizontalScrollAuthority = ()=>{
      const scrollbarViewport = resolveAgHorizontalScrollbarViewport();
      if(scrollbarViewport){
        return scrollbarViewport;
      }
      if(!container || typeof container.querySelector !== 'function'){
        return null;
      }
      const fallback = container.querySelector('.ag-center-cols-viewport')
        || container.querySelector('.ag-body-viewport');
      return fallback && typeof fallback.scrollLeft === 'number' ? fallback : null;
    };

    const getAgHorizontalScrollLimit = (el)=>{
      const scrollWidth = Number(el?.scrollWidth);
      const clientWidth = Number(el?.clientWidth);
      return Number.isFinite(scrollWidth) && Number.isFinite(clientWidth)
        ? Math.max(0, scrollWidth - clientWidth)
        : 0;
    };

    const clampHorizontalScrollLeft = (value, authority)=>{
      const raw = Number(value);
      if(!Number.isFinite(raw) || raw <= 0){
        return 0;
      }
      const max = getAgHorizontalScrollLimit(authority);
      return max > 0 ? Math.min(raw, max) : raw;
    };

    const dispatchNativeScrollEvent = (el)=>{
      if(!el || typeof el.dispatchEvent !== 'function'){
        return;
      }
      const doc = el.ownerDocument || container?.ownerDocument || document;
      const win = doc?.defaultView || global;
      const EventCtor = typeof win?.Event === 'function' ? win.Event : Event;
      try{
        el.dispatchEvent(new EventCtor('scroll', { bubbles: true }));
      }catch(_err){
        try{
          const evt = doc.createEvent('Event');
          evt.initEvent('scroll', true, false);
          el.dispatchEvent(evt);
        }catch(_err2){}
      }
    };

    const setAgHorizontalScrollAuthorityLeft = (value, reason, authorityOverride)=>{
      const authority = authorityOverride || getAgHorizontalScrollAuthority();
      if(!authority){
        return 0;
      }
      const nextLeft = clampHorizontalScrollLeft(value, authority);
      const prevLeft = Number(authority.scrollLeft) || 0;
      if(Math.abs(prevLeft - nextLeft) <= 0.25){
        return nextLeft;
      }
      authority.scrollLeft = nextLeft;
      // Match the browser path used by dragging AG Grid's bottom horizontal
      // scrollbar. This keeps AG Grid's own header/body/pinned-row sync in charge
      // instead of maintaining a parallel transform mirror in Graphitix.
      dispatchNativeScrollEvent(authority);
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        hotDebug('Debug: Shared.hot AG horizontal scroll authority set', {
          debugLabel,
          reason,
          prevLeft,
          nextLeft,
          maxLeft: getAgHorizontalScrollLimit(authority),
          authorityClass: authority.className
        });
      }
      return nextLeft;
    };

    const normalizeWheelDeltaX = (event)=>{
      if(!event){
        return 0;
      }
      let delta = Number(event.deltaX);
      if(!Number.isFinite(delta)){
        delta = 0;
      }
      const vertical = Number(event.deltaY);
      if(Math.abs(delta) < 0.5 && event.shiftKey && Number.isFinite(vertical)){
        delta = vertical;
      }
      if(Math.abs(delta) < 0.5){
        return 0;
      }
      const mode = Number(event.deltaMode);
      if(mode === 1){
        delta *= 40;
      }else if(mode === 2){
        const authority = getAgHorizontalScrollAuthority();
        delta *= Number(authority?.clientWidth) || 400;
      }
      return delta;
    };

    const resolveHorizontalWheelRelay = (event)=>{
      if(!event || event.defaultPrevented || event.ctrlKey){
        return null;
      }
      const target = event.target;
      if(!target || typeof target.closest !== 'function'){
        return null;
      }
      if(!target.closest('.ag-root, .ag-root-wrapper, .ag-body, .ag-header, .ag-body-viewport, .ag-center-cols-viewport, .ag-floating-top, .ag-pinned-top, .ag-body-horizontal-scroll')){
        return null;
      }
      if(target.closest('input, textarea, select, option, button, [contenteditable="true"]')){
        return null;
      }
      const delta = normalizeWheelDeltaX(event);
      if(!Number.isFinite(delta) || Math.abs(delta) < 0.5){
        return null;
      }
      const authority = getAgHorizontalScrollAuthority();
      if(!authority || getAgHorizontalScrollLimit(authority) <= 0){
        return null;
      }
      return { delta, authority };
    };

    const relayHorizontalWheelToAgScrollbar = (event)=>{
      const relay = resolveHorizontalWheelRelay(event);
      if(!relay){
        return;
      }
      const current = Number(relay.authority.scrollLeft) || 0;
      const nextLeft = clampHorizontalScrollLeft(current + relay.delta, relay.authority);
      if(Math.abs(nextLeft - current) <= 0.25){
        return;
      }
      if(typeof event.preventDefault === 'function' && event.cancelable !== false){
        event.preventDefault();
      }
      if(typeof event.stopPropagation === 'function'){
        event.stopPropagation();
      }
      setAgHorizontalScrollAuthorityLeft(nextLeft, 'wheel-to-horizontal-scrollbar', relay.authority);
    };

    const ensureAgHorizontalWheelRedirectHandler = ()=>{
      if(!container || horizontalWheelRedirectAttached){
        return;
      }
      horizontalWheelRedirectHandler = relayHorizontalWheelToAgScrollbar;
      container.addEventListener('wheel', horizontalWheelRedirectHandler, { capture: true, passive: false });
      horizontalWheelRedirectAttached = true;
      cleanupFns.push(()=>{
        try{
          container.removeEventListener('wheel', horizontalWheelRedirectHandler, true);
        }catch(_err){}
        horizontalWheelRedirectHandler = null;
        horizontalWheelRedirectAttached = false;
        horizontalScrollAuthority = null;
      });
    };

    const ROW_HEADER_MIN_WIDTH = 24;
    const ROW_HEADER_MAX_WIDTH = summaryEditor?.rowLabels ? 160 : 96;
    const ROW_HEADER_HORIZONTAL_PAD = summaryEditor?.rowLabels ? 30 : 14;
    const ROW_HEADER_DIGIT_WIDTH = 8;
    let rowHeaderWidth = summaryEditor?.rowLabels ? estimateStatisticRowHeaderWidth() : 30;
    function estimateStatisticRowHeaderWidth(){
      return Math.min(ROW_HEADER_MAX_WIDTH, Math.max(ROW_HEADER_MIN_WIDTH,
        Math.max(...summaryEditor.rowLabels.map(label => label.length)) * ROW_HEADER_DIGIT_WIDTH + ROW_HEADER_HORIZONTAL_PAD));
    }
    let rowHeaderWidthUpdatePending = false;

    const estimateRowHeaderWidthForLabels = labels=>{
      const maxLen = labels.reduce((max, label)=>Math.max(max, String(label || '').length), 0);
      return summaryEditor?.rowLabels ? estimateStatisticRowHeaderWidth() : Math.max(
        ROW_HEADER_MIN_WIDTH,
        Math.min(ROW_HEADER_MAX_WIDTH, Math.ceil((maxLen * ROW_HEADER_DIGIT_WIDTH) + ROW_HEADER_HORIZONTAL_PAD))
      );
    };

    const collectVisibleRowHeaderLabels = ()=>{
      if(!container || typeof container.querySelectorAll !== 'function'){
        return [];
      }
      return Array.from(container.querySelectorAll('.ag-cell[col-id="__rowHeader"]'))
        .filter(cell => !cell.closest('.ag-floating-top,.ag-pinned-top,.ag-floating-top-viewport,.ag-pinned-top-viewport'))
        .map(cell => String(cell.textContent || '').trim())
        .filter(Boolean);
    };

    const applyRowHeaderWidth = (width, reason)=>{
      if(!rowHeadersEnabled || !Number.isFinite(width) || width <= 0 || width === rowHeaderWidth){
        return;
      }
      rowHeaderWidth = width;
      const api = instance?.gridApi;
      const pasteTrace = getPasteTrace(instance);
      if(pasteTrace){
        markPasteTrace(pasteTrace, 'row-header-width-update-start', {
          width,
          reason,
          ...getPasteTraceGridSnapshot(instance)
        });
      }
      const columnStateApi = resolveColumnStateApi(api);
      try{
        if(columnStateApi && typeof columnStateApi.applyColumnState === 'function'){
          columnStateApi.applyColumnState({
            state: [{ colId: '__rowHeader', width }],
            applyOrder: false
          });
        }else if(api && typeof api.setGridOption === 'function'){
          api.setGridOption('columnDefs', buildColumnDefs());
        }
        if(pasteTrace){
          markPasteTrace(pasteTrace, 'row-header-width-update-end', {
            width,
            reason,
            ...getPasteTraceGridSnapshot(instance)
          });
        }
      }catch(err){
        console.error('Shared.hot row header width update error', { debugLabel, reason, err });
        if(pasteTrace){
          markPasteTrace(pasteTrace, 'row-header-width-update-error', {
            width,
            reason,
            message: err?.message || String(err)
          });
        }
      }
    };

    const updateVisibleRowHeaderWidth = reason=>{
      if(rowHeaderWidthUpdatePending){
        return;
      }
      rowHeaderWidthUpdatePending = true;
      const doc = container?.ownerDocument || document;
      const win = doc?.defaultView || global;
      const raf = typeof win?.requestAnimationFrame === 'function'
        ? win.requestAnimationFrame.bind(win)
        : (fn)=>win.setTimeout(fn, 16);
      const pasteTrace = getPasteTrace(instance);
      if(pasteTrace){
        markPasteTrace(pasteTrace, 'row-header-width-raf-requested', {
          reason,
          ...getPasteTraceGridSnapshot(instance)
        });
      }
      raf(()=>{
        rowHeaderWidthUpdatePending = false;
        const rafTrace = getPasteTrace(instance);
        if(rafTrace){
          markPasteTrace(rafTrace, 'row-header-width-raf-start', {
            reason,
            ...getPasteTraceGridSnapshot(instance)
          });
        }
        const labels = collectVisibleRowHeaderLabels();
        if(!labels.length){
          if(rafTrace){
            markPasteTrace(rafTrace, 'row-header-width-raf-end', {
              reason,
              labels: 0,
              ...getPasteTraceGridSnapshot(instance)
            });
          }
          return;
        }
        applyRowHeaderWidth(estimateRowHeaderWidthForLabels(labels), reason || 'visible-row-headers');
        if(rafTrace){
          markPasteTrace(rafTrace, 'row-header-width-raf-end', {
            reason,
            labels: labels.length,
            ...getPasteTraceGridSnapshot(instance)
          });
        }
      });
    };

    const bindRowHeaderWidthEvents = api=>{
      if(!api || typeof api.addEventListener !== 'function'){
        return;
      }
      const handler = event=>{
        const eventType = event?.type || 'grid-event';
        updateVisibleRowHeaderWidth(eventType);
        const pasteTrace = getPasteTrace(instance);
        if(!pasteTrace){
          return;
        }
        if(eventType === 'modelUpdated' || eventType === 'firstDataRendered' || eventType === 'rowDataUpdated'){
          pasteTrace.agGridModelUpdated = true;
          if(eventType === 'modelUpdated'){
            markPasteTrace(pasteTrace, 'ag-grid-model-updated', {
              event: eventType,
              ...getPasteTraceGridSnapshot(instance)
            });
          }else{
            markPasteTrace(pasteTrace, `ag-grid-${eventType}`, {
              event: eventType,
              ...getPasteTraceGridSnapshot(instance)
            });
          }
        }
      };
      ['bodyScroll', 'bodyScrollEnd', 'viewportChanged', 'modelUpdated', 'firstDataRendered', 'rowDataUpdated'].forEach(eventName=>{
        try{
          api.addEventListener(eventName, handler);
          cleanupFns.push(()=>{ try{ api.removeEventListener?.(eventName, handler); }catch(_err){} });
        }catch(_err){}
      });
    };

    function createStatisticHeaderButton(role){
      const doc = container?.ownerDocument || document;
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'hot-statistic-header';
      button.dataset.statisticRole = role.key;
      button.dataset.sessionIgnoreDirty = '1';
      button.textContent = role.label;
      button.title = `Change ${role.label} input format for the entire table`;
      button.setAttribute('aria-label', `Change ${role.label} input format`);
      button.setAttribute('aria-haspopup', 'menu');
      button.setAttribute('aria-expanded', 'false');
      button.addEventListener('click', event => {
        event.preventDefault(); event.stopPropagation();
        const tabId = getColumnFormatTableOwner(instance);
        if(!tabId || tabId !== resolveActiveTabId() || !button.isConnected) return;
        if(customContextMenu?.__hotMenuAnchor === button){
          closeCustomMenu({ reason: 'toggle', restoreFocus: true });
          return;
        }
        const items = Shared.summaryData.statisticHeaderChoices(summaryEditor.schema.format, role.key).map(choice =>
          choice === 'separator' ? choice : { ...choice, action: () => {
            if(!button.isConnected || getColumnFormatTableOwner(instance) !== tabId || resolveActiveTabId() !== tabId) return;
            Shared.workspaceToolbar.requestSummaryFormatChange(tabId, choice.format);
          } });
        openCustomMenu(event, items, button, { anchor: button, label: `${role.label} input format (entire table)` });
      });
      return button;
    }

    class StatisticRowHeader {
      init(params){
        const role = summaryEditor.statisticHeaderRole('row', params?.data?.__rowIndex);
        this.role = role?.key ?? null;
        this.roleLabel = role?.label ?? null;
        this.gui = role ? createStatisticHeaderButton(role) : (container?.ownerDocument || document).createElement('span');
      }
      refresh(params){
        // Preserve a live menu trigger on ordinary refresh, but rebuild it
        // when an in-place schema edit changes the displayed statistic.
        const role = summaryEditor.statisticHeaderRole('row', params?.data?.__rowIndex);
        return this.role === (role?.key ?? null) && this.roleLabel === (role?.label ?? null);
      }
      getGui(){ return this.gui; }
      destroy(){
        if(customContextMenu?.__hotMenuAnchor === this.gui) closeCustomMenu({ reason: 'header-disposed' });
      }
    }

    const buildRowHeaderColDef = ()=>{
      if(!rowHeadersEnabled){
        return null;
      }
      return {
        headerName: '',
        colId: '__rowHeader',
        pinned: 'left',
        lockPinned: true,
        suppressMovable: true,
        suppressNavigable: true,
        editable: false,
        resizable: false,
        minWidth: ROW_HEADER_MIN_WIDTH,
        width: rowHeaderWidth,
        valueGetter(params){
          const node = params?.node;
          const isPinnedTop = !!(node && node.rowPinned === 'top');

          const physicalRow = params?.data?.__rowIndex ?? node?.data?.__rowIndex ?? 0;

          // Start numbering at the first NON pinned row (the first row below pinned rows)
          const offset = (usePinnedRows && Number.isInteger(pinRowCount) && pinRowCount > 0) ? pinRowCount : 0;
          const logicalRowIndex = physicalRow - offset;

          // Do not show a number on pinned rows (these are "header like" rows)
          if(isPinnedTop){
            if(typeof Shared !== 'undefined' && Shared && typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
              hotDebug('Debug: Shared.hot rowHeader pinned row number suppressed', { debugLabel, physicalRow, offset });
            }
            return '';
          }

          if(summaryEditor?.rowLabels) return summaryEditor.rowLabels[physicalRow - summaryEditor.headerRowCount] || '';
          if(typeof rowHeadersSetting === 'function'){
            try{
              // Pass logical index so numbering aligns with "first row below pinned rows"
              const label = rowHeadersSetting(logicalRowIndex);
              return label == null ? '' : String(label);
            }catch(err){
              console.error('Shared.hot rowHeader rowHeadersSetting error', {
                debugLabel,
                message: err?.message || String(err),
                physicalRow,
                logicalRowIndex,
                offset
              });
              return String(logicalRowIndex + 1);
            }
          }

          return String(logicalRowIndex + 1);
        },
        ...(summaryEditor?.rowLabels ? { cellRenderer: StatisticRowHeader } : {}),
        cellClass: 'hot-row-header',
        headerClass: 'hot-row-header'
      };
    };

    const applyNestedHeadersToDefs = (defs)=>{
      const nested = nestedHeadersSetting;
      if(!nested || nested === false){
        return defs;
      }
      if(!Array.isArray(nested) || !Array.isArray(nested[0])){
        return defs;
      }

      const normalizeEntry = (entry)=>{
        if(typeof entry === 'string'){
          return { label: entry, colspan: 1 };
        }
        if(!entry || typeof entry !== 'object'){
          return null;
        }
        const label = entry.label != null ? String(entry.label) : '';
        const colspan = Math.max(1, Number(entry.colspan) || 1);
        return { label, colspan };
      };

      const leafCount = (def)=>{
        if(def && typeof def === 'object' && Array.isArray(def.children)){
          return def.children.reduce((acc, child)=>acc + leafCount(child), 0);
        }
        return 1;
      };

      const groupRow = (currentDefs, rowEntries)=>{
        if(!Array.isArray(currentDefs) || !currentDefs.length){
          return currentDefs;
        }
        const normalizedRow = (Array.isArray(rowEntries) ? rowEntries : []).map(normalizeEntry).filter(Boolean);
        if(!normalizedRow.length){
          return currentDefs;
        }
        let cursor = 0;
        const nextDefs = [];
        for(let i = 0; i < normalizedRow.length && cursor < currentDefs.length; i++){
          const entry = normalizedRow[i];
          const span = entry.colspan;
          const headerName = entry.label;

          let remaining = span;
          const children = [];
          while(remaining > 0 && cursor < currentDefs.length){
            const candidate = currentDefs[cursor];
            const candidateLeafCount = leafCount(candidate);
            if(candidateLeafCount > remaining){
              return currentDefs;
            }
            children.push(candidate);
            cursor += 1;
            remaining -= candidateLeafCount;
          }
          if(!children.length){
            continue;
          }
          if(span === 1 && (!headerName || headerName.trim() === '')){
            nextDefs.push(children[0]);
            continue;
          }
          nextDefs.push({ headerName: headerName || '', children,
            ...(summaryEditor ? { headerClass: 'hot-summary-dataset-header' } : {}) });
        }
        while(cursor < currentDefs.length){
          nextDefs.push(currentDefs[cursor]);
          cursor += 1;
        }
        return nextDefs;
      };

      const rows = nested.filter(Array.isArray);
      if(!rows.length){
        return defs;
      }
      let result = defs;
      for(let rowIndex = rows.length - 1; rowIndex >= 0; rowIndex--){
        result = groupRow(result, rows[rowIndex]);
      }
      return result;
    };

    const fixedDataColWidth = Math.round(Number.isFinite(overrides?.fixedColumnWidth) && overrides.fixedColumnWidth > 0
      ? overrides.fixedColumnWidth
      : DEFAULT_DATA_COLUMN_WIDTH);
    let pinFirstDataColumn = overrides?.pinFirstColumn === true;
    let managesFirstColumnPinning = Object.hasOwn(overrides || {},'pinFirstColumn');
    const rowSelectionConfig = Object.prototype.hasOwnProperty.call(overrides || {}, 'rowSelection')
      ? overrides.rowSelection
      : null;
    const columnWidthOverrides = new Map();
    let uniformColumnGroupResizeGesture = null;

    const valueComparator = (a, b, _nodeA, _nodeB, isDescending)=>{
      const isEmpty = (v)=>v === null || v === undefined || v === '';
      const aEmpty = isEmpty(a);
      const bEmpty = isEmpty(b);
      if(aEmpty && bEmpty){
        return 0;
      }
      if(aEmpty){
        // In descending, AG inverts comparator; return -1 so inversion pushes empty to bottom.
        return isDescending ? -1 : 1;
      }
      if(bEmpty){
        return isDescending ? 1 : -1;
      }
      const toNumber = (v)=>{
        if(typeof v === 'number'){
          return Number.isFinite(v) ? v : null;
        }
        if(typeof v === 'string'){
          const trimmed = v.trim();
          if(trimmed === ''){
            return null;
          }
          const n = Number(trimmed);
          return Number.isFinite(n) ? n : null;
        }
        return null;
      };
      const aNum = toNumber(a);
      const bNum = toNumber(b);
      if(aNum !== null && bNum !== null){
        if(aNum === bNum){
          return 0;
        }
        return aNum < bNum ? -1 : 1;
      }
      const aStr = String(a).toLowerCase();
      const bStr = String(b).toLowerCase();
      const cmp = aStr.localeCompare(bStr, undefined, { numeric: true, sensitivity: 'base' });
      if(cmp !== 0){
        return cmp;
      }
      return 0;
    };
    const FORMULA_FUNCTION_SPECS = Object.freeze([
      Object.freeze({
        name: 'SUM',
        args: Object.freeze(['number1', '[number2]', '...']),
        description: 'Adds numbers or cell ranges.'
      }),
      Object.freeze({
        name: 'AVERAGE',
        args: Object.freeze(['number1', '[number2]', '...']),
        description: 'Returns the arithmetic mean of numbers or ranges.'
      }),
      Object.freeze({
        name: 'AVG',
        args: Object.freeze(['number1', '[number2]', '...']),
        description: 'Alias of AVERAGE.'
      }),
      Object.freeze({
        name: 'MIN',
        args: Object.freeze(['number1', '[number2]', '...']),
        description: 'Returns the smallest numeric value.'
      }),
      Object.freeze({
        name: 'MAX',
        args: Object.freeze(['number1', '[number2]', '...']),
        description: 'Returns the largest numeric value.'
      }),
      Object.freeze({
        name: 'COUNT',
        args: Object.freeze(['value1', '[value2]', '...']),
        description: 'Counts numeric values in the provided arguments.'
      })
    ]);
    const FORMULA_FUNCTION_SPECS_BY_NAME = new Map(FORMULA_FUNCTION_SPECS.map(spec => [spec.name, spec]));
    const FORMULA_FUNCTION_SUGGESTION_LIMIT = 8;
    const escapeFormulaAssistHtml = (value)=>String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
    const resolveFormulaFunctionPrefixContext = (value, caretPos)=>{
      const source = String(value ?? '');
      const caret = Number.isFinite(Number(caretPos))
        ? Math.max(0, Math.min(source.length, Math.floor(Number(caretPos))))
        : source.length;
      const before = source.slice(0, caret);
      const afterChar = source[caret] || '';
      if(/[A-Za-z0-9_]/.test(afterChar)){
        return null;
      }
      const trimmedLeading = before.trimStart();
      if(!trimmedLeading.startsWith('=')){
        return null;
      }
      const match = before.match(/(?:^|[=+\-*/,(;])\s*([A-Za-z][A-Za-z0-9_]*)$/);
      if(!match || !match[1]){
        return null;
      }
      const rawPrefix = String(match[1] || '');
      const start = caret - rawPrefix.length;
      if(start < 0){
        return null;
      }
      return {
        prefix: rawPrefix.toUpperCase(),
        start,
        end: caret
      };
    };
    const resolveFormulaFunctionCallContext = (value, caretPos)=>{
      const source = String(value ?? '');
      const caret = Number.isFinite(Number(caretPos))
        ? Math.max(0, Math.min(source.length, Math.floor(Number(caretPos))))
        : source.length;
      const before = source.slice(0, caret);
      if(!before.trimStart().startsWith('=')){
        return null;
      }
      const stack = [];
      let token = '';
      let pendingIdentifier = null;
      const flushToken = ()=>{
        if(token){
          pendingIdentifier = token.toUpperCase();
          token = '';
        }
      };
      for(let i = 0; i < before.length; i += 1){
        const ch = before[i];
        if(/[A-Za-z0-9_]/.test(ch)){
          token += ch;
          continue;
        }
        flushToken();
        if(ch === '('){
          const spec = pendingIdentifier ? FORMULA_FUNCTION_SPECS_BY_NAME.get(pendingIdentifier) : null;
          if(spec){
            stack.push({ type: 'function', name: spec.name, argIndex: 0 });
          }else{
            stack.push({ type: 'group' });
          }
          pendingIdentifier = null;
          continue;
        }
        if(ch === ')'){
          if(stack.length){
            stack.pop();
          }
          pendingIdentifier = null;
          continue;
        }
        if(ch === ',' || ch === ';'){
          const top = stack[stack.length - 1];
          if(top && top.type === 'function'){
            top.argIndex += 1;
          }
          pendingIdentifier = null;
          continue;
        }
        if(/\s/.test(ch)){
          continue;
        }
        pendingIdentifier = null;
      }
      flushToken();
      for(let i = stack.length - 1; i >= 0; i -= 1){
        const entry = stack[i];
        if(!entry || entry.type !== 'function'){
          continue;
        }
        const spec = FORMULA_FUNCTION_SPECS_BY_NAME.get(entry.name);
        if(!spec){
          continue;
        }
        return {
          spec,
          argIndex: Math.max(0, Number(entry.argIndex) || 0)
        };
      }
      return null;
    };
    const buildFormulaFunctionSignatureHtml = (spec, argIndex)=>{
      if(!spec){
        return '';
      }
      const args = Array.isArray(spec.args) ? spec.args : [];
      const maxArgIndex = args.length > 0 ? args.length - 1 : 0;
      const activeArg = Math.max(0, Math.min(maxArgIndex, Number(argIndex) || 0));
      const argsHtml = args.map((arg, index)=>{
        const cls = index === activeArg ? 'hot-formula-fn-arg is-active' : 'hot-formula-fn-arg';
        return `<span class="${cls}">${escapeFormulaAssistHtml(arg)}</span>`;
      }).join(', ');
      return `<span class="hot-formula-fn-name">${escapeFormulaAssistHtml(spec.name)}</span>(${argsHtml})`;
    };
    const autoCloseFormulaParentheses = (value)=>{
      const source = String(value ?? '');
      const trimmedLeading = source.trimStart();
      if(!trimmedLeading.startsWith('=')){
        return source;
      }
      const trailingWhitespace = source.match(/\s*$/)?.[0] || '';
      const coreLength = Math.max(0, source.length - trailingWhitespace.length);
      const core = source.slice(0, coreLength);
      let depth = 0;
      let inString = false;
      for(let i = 0; i < core.length; i += 1){
        const ch = core[i];
        if(ch === '"'){
          if(inString && core[i + 1] === '"'){
            i += 1;
            continue;
          }
          inString = !inString;
          continue;
        }
        if(inString){
          continue;
        }
        if(ch === '('){
          depth += 1;
          continue;
        }
        if(ch === ')' && depth > 0){
          depth -= 1;
        }
      }
      if(depth <= 0){
        return source;
      }
      return `${core}${')'.repeat(depth)}${trailingWhitespace}`;
    };

    // Both the global dirty listener and generic control history must leave
    // transient cell drafts to the accepted source transaction. Vendor editor
    // GUIs can contain controls; undo's marker belongs on the input itself.
    const markCellEditDraft = gui=>{
      if(!gui) return;
      gui.setAttribute('data-session-ignore-dirty', '1');
      const controls = 'input,textarea,select';
      if(gui.matches(controls)) gui.setAttribute('data-undo-ignore', '1');
      for(const control of gui.querySelectorAll(controls)) control.setAttribute('data-undo-ignore', '1');
    };
    const SharedFormulaCellEditor = function SharedFormulaCellEditor() {};
    SharedFormulaCellEditor.prototype.init = function init(params){
      const doc = container?.ownerDocument || document;
      const win = doc?.defaultView || global;
      const input = doc.createElement('input');
      const assistToken = typeof win?.crypto?.randomUUID === 'function'
        ? win.crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
      const assistInputId = `hot-formula-editor-${assistToken}`;
      input.id = assistInputId;
      input.type = 'text';
      input.className = 'ag-input-field-input ag-text-field-input';
      markCellEditDraft(input);
      input.spellcheck = false;
      input.autocapitalize = 'off';
      input.autocomplete = 'off';
      input.autocorrect = 'off';
      const physicalRow = Number(params?.data?.__rowIndex ?? params?.node?.data?.__rowIndex ?? params?.node?.rowIndex);
      const colId = params?.column?.getColId?.() || params?.colDef?.colId || '';
      const colDef = params?.column?.getColDef?.() || params?.colDef || {};
      const columnLabel = typeof colDef.headerName === 'string' && colDef.headerName.trim()
        ? colDef.headerName.trim()
        : (typeof colDef.field === 'string' && colDef.field.trim() ? colDef.field.trim() : colId);
      const displayedRow = Number(params?.node?.rowIndex);
      const cellLabel = columnLabel
        ? `${columnLabel}${Number.isInteger(displayedRow) && displayedRow >= 0 ? `, row ${displayedRow + 1}` : ''} cell editor`
        : 'Table cell editor';
      input.setAttribute('aria-label', cellLabel);
      input.setAttribute('role', 'combobox');
      input.setAttribute('aria-autocomplete', 'list');
      input.setAttribute('aria-haspopup', 'listbox');
      input.setAttribute('aria-expanded', 'false');
      const physicalCol = typeof colId === 'string' && colId.startsWith('c') ? Number(colId.slice(1)) : null;
      const canonicalRawValue = (Number.isInteger(physicalRow) && physicalRow >= 0 && Number.isInteger(physicalCol) && physicalCol >= 0)
        ? resolveCurrentRawCellValue(physicalRow, physicalCol)
        : undefined;
      const rawCellValue = typeof canonicalRawValue === 'undefined'
        ? (params?.value ?? '')
        : canonicalRawValue;
      const typedChar = typeof params?.charPress === 'string' && params.charPress.length === 1
        ? params.charPress
        : '';
      const eventKey = typeof params?.eventKey === 'string' ? params.eventKey : '';
      const hasModifier = !!(params?.event && (params.event.ctrlKey || params.event.metaKey || params.event.altKey));
      const inferredTypedKey = !typedChar && !hasModifier && eventKey.length === 1
        ? eventKey
        : '';
      const clearOnEditStart = eventKey === 'Backspace' || eventKey === 'Delete';
      const initialTypedValue = typedChar || inferredTypedKey;
      this._startedWithTyping = !!initialTypedValue;
      input.value = initialTypedValue || (clearOnEditStart ? '' : (rawCellValue == null ? '' : String(rawCellValue)));
      this.eInput = input;
      this.editOverflowCell = null;
      this.editOverflowViewport = null;
      this.editOverflowMeasureContext = null;
      this.editOverflowMeasureMetrics = null;
      this.editOverflowBaseWidth = null;
      this.editOverflowCellWidth = null;
      this.editOverflowRafId = null;
      const editOverflowViewportSelector = [
        '.ag-center-cols-viewport',
        '.ag-pinned-left-cols-viewport',
        '.ag-pinned-right-cols-viewport',
        '.ag-floating-top-viewport',
        '.ag-pinned-top-viewport',
        '.ag-body-viewport'
      ].join(',');
      const editOverflowTouchEpsilon = 0.5;
      this.handleEditOverflowViewportScroll = ()=>{
        this.scheduleEditOverflowSync?.('grid-scroll');
      };
      this.bindEditOverflowViewport = viewport=>{
        if(this.editOverflowViewport === viewport){
          return;
        }
        if(this.editOverflowViewport && this.handleEditOverflowViewportScroll){
          this.editOverflowViewport.removeEventListener?.('scroll', this.handleEditOverflowViewportScroll);
        }
        this.editOverflowViewport = viewport || null;
        if(this.editOverflowViewport && this.handleEditOverflowViewportScroll){
          this.editOverflowViewport.addEventListener?.('scroll', this.handleEditOverflowViewportScroll, { passive: true });
        }
      };
      this.resolveEditOverflowViewport = cell=>{
        if(!cell || typeof cell.closest !== 'function'){
          return null;
        }
        return cell.closest(editOverflowViewportSelector);
      };
      this.resolveEditOverflowPaintRight = (cell, viewport, contentRight, clipRight)=>{
        if(!cell || !Number.isFinite(contentRight)){
          return contentRight;
        }
        const row = cell.closest?.('.ag-row') || null;
        if(!row || typeof row.querySelectorAll !== 'function'){
          return Number.isFinite(clipRight) ? Math.min(contentRight, clipRight) : contentRight;
        }
        let sourceRect = null;
        try{
          sourceRect = cell.getBoundingClientRect?.() || null;
        }catch(err){
          sourceRect = null;
        }
        if(!sourceRect || !Number.isFinite(sourceRect.right)){
          return Number.isFinite(clipRight) ? Math.min(contentRight, clipRight) : contentRight;
        }

        // Spreadsheet editors hide the complete contents of every neighbour that
        // the edited text reaches. Snap the opaque editor surface to the far edge
        // of each touched cell instead of stopping midway through that cell.
        const sourceRight = Number(sourceRect.right);
        let snappedPaintRight = null;
        const candidates = Array.from(row.querySelectorAll('.ag-cell'));
        for(let i = 0; i < candidates.length; i += 1){
          const candidate = candidates[i];
          if(!candidate || candidate === cell){
            continue;
          }
          if(viewport && candidate.closest?.(editOverflowViewportSelector) !== viewport){
            continue;
          }
          let rect = null;
          try{
            rect = candidate.getBoundingClientRect?.() || null;
          }catch(err){
            rect = null;
          }
          if(!rect || !(rect.width > 0) || !Number.isFinite(rect.left) || !Number.isFinite(rect.right)){
            continue;
          }
          if(rect.right <= sourceRight + editOverflowTouchEpsilon){
            continue;
          }
          if(rect.left >= contentRight - editOverflowTouchEpsilon){
            continue;
          }

          // getBoundingClientRect() includes the cell's right border. Painting
          // through rect.right therefore covers the gridline shared with the
          // following cell. Excel-style overflow stops at the inner edge of
          // that border, leaving the untouched cell boundary visible.
          let borderRightWidth = 0;
          try{
            const candidateStyle = typeof win?.getComputedStyle === 'function'
              ? win.getComputedStyle(candidate)
              : null;
            const parsedBorderRightWidth = Number.parseFloat(candidateStyle?.borderRightWidth);
            if(Number.isFinite(parsedBorderRightWidth) && parsedBorderRightWidth > 0){
              borderRightWidth = Math.min(parsedBorderRightWidth, Number(rect.width));
            }
          }catch(err){
            borderRightWidth = 0;
          }
          const candidatePaintRight = Number(rect.right) - borderRightWidth;
          snappedPaintRight = Number.isFinite(snappedPaintRight)
            ? Math.max(snappedPaintRight, candidatePaintRight)
            : candidatePaintRight;
        }

        // Once text reaches a neighbour, the editor surface belongs to whole
        // cells rather than to the raw text extent. In particular, text may
        // extend into the covered cell's own right-border strip without
        // reaching the following cell. Keeping contentRight as a lower bound
        // would then repaint that preserved gridline. Snap back to the inner
        // edge of the furthest genuinely touched cell instead.
        const paintRight = Number.isFinite(snappedPaintRight)
          ? snappedPaintRight
          : contentRight;
        return Number.isFinite(clipRight) ? Math.min(paintRight, clipRight) : paintRight;
      };
      this.resolveEditOverflowMeasureMetrics = ()=>{
        if(this.editOverflowMeasureMetrics){
          return this.editOverflowMeasureMetrics;
        }
        let style = null;
        try{
          style = typeof win?.getComputedStyle === 'function' ? win.getComputedStyle(input) : null;
        }catch(err){
          style = null;
        }
        const fontSize = Number.parseFloat(style?.fontSize) || 12;
        const fontFamily = style?.fontFamily || 'sans-serif';
        const fontStyle = style?.fontStyle || 'normal';
        const fontVariant = style?.fontVariant || 'normal';
        const fontWeight = style?.fontWeight || '400';
        const letterSpacingRaw = Number.parseFloat(style?.letterSpacing);
        const letterSpacing = Number.isFinite(letterSpacingRaw) ? letterSpacingRaw : 0;
        const paddingLeft = Number.parseFloat(style?.paddingLeft) || 0;
        let context = null;
        try{
          const canvas = doc.createElement('canvas');
          context = canvas.getContext?.('2d') || null;
        }catch(err){
          context = null;
        }
        if(context){
          context.font = `${fontStyle} ${fontVariant} ${fontWeight} ${fontSize}px ${fontFamily}`;
        }
        this.editOverflowMeasureContext = context;
        this.editOverflowMeasureMetrics = {
          fontSize,
          letterSpacing,
          paddingLeft
        };
        return this.editOverflowMeasureMetrics;
      };
      this.measureEditOverflowTextRightOffset = ()=>{
        const value = String(this.eInput?.value ?? '');
        const metrics = this.resolveEditOverflowMeasureMetrics();
        const context = this.editOverflowMeasureContext;
        let textWidth = 0;
        if(context && typeof context.measureText === 'function'){
          try{
            textWidth = Number(context.measureText(value).width) || 0;
          }catch(err){
            textWidth = 0;
          }
        }
        if(!(textWidth > 0) && value){
          textWidth = value.length * metrics.fontSize * 0.6;
        }
        if(metrics.letterSpacing && value.length > 1){
          textWidth += metrics.letterSpacing * (value.length - 1);
        }
        // Cell coverage is driven by the rendered text edge only. Padding to the
        // right of the text is empty editor chrome and must never make an
        // untouched neighbouring cell disappear.
        return Math.max(0, textWidth + metrics.paddingLeft);
      };
      this.syncEditOverflowWidth = reason=>{
        if(!this.eInput || !container){
          return false;
        }
        const cell = this.eInput.closest?.('.ag-cell.ag-cell-inline-editing') || null;
        if(!cell || typeof cell.getBoundingClientRect !== 'function'){
          return false;
        }
        if(this.editOverflowCell && this.editOverflowCell !== cell){
          this.editOverflowCell.classList?.remove('hot-cell-edit-overflow');
        }
        this.editOverflowCell = cell;
        const viewport = this.resolveEditOverflowViewport(cell);
        this.bindEditOverflowViewport(viewport);
        const cellRect = cell.getBoundingClientRect();
        if(!cellRect || !(cellRect.width > 0)){
          return false;
        }
        const inputRect = this.eInput.getBoundingClientRect?.() || null;
        const wasExpanded = cell.classList?.contains('hot-cell-edit-overflow') === true;
        const renderedInputWidth = Number(inputRect?.width);
        if(!wasExpanded && renderedInputWidth > 0){
          this.editOverflowBaseWidth = renderedInputWidth;
        }else if(Number.isFinite(this.editOverflowBaseWidth)
          && Number.isFinite(this.editOverflowCellWidth)
          && Math.abs(Number(cellRect.width) - this.editOverflowCellWidth) > 0.5){
          this.editOverflowBaseWidth = Math.max(
            1,
            this.editOverflowBaseWidth + Number(cellRect.width) - this.editOverflowCellWidth
          );
        }
        this.editOverflowCellWidth = Number(cellRect.width);
        const clipRect = viewport?.getBoundingClientRect?.() || container.getBoundingClientRect?.() || null;
        const baseWidth = Number.isFinite(this.editOverflowBaseWidth) && this.editOverflowBaseWidth > 0
          ? this.editOverflowBaseWidth
          : Number(cellRect.width);
        const clipRight = Number(clipRect?.right);
        const inputLeft = Number(inputRect?.left);
        const editorLeft = Number.isFinite(inputLeft) && renderedInputWidth > 0
          ? inputLeft
          : Number(cellRect.left || 0);
        const textRight = editorLeft + this.measureEditOverflowTextRightOffset();
        const shouldOverflowCell = textRight > Number(cellRect.right) + editOverflowTouchEpsilon;
        const paintRight = shouldOverflowCell
          ? this.resolveEditOverflowPaintRight(cell, viewport, textRight, clipRight)
          : textRight;
        const availableWidth = Number.isFinite(clipRight)
          ? Math.max(baseWidth, clipRight - editorLeft)
          : Math.max(baseWidth, paintRight - editorLeft);
        const paintedWidth = Math.max(baseWidth, paintRight - editorLeft);
        const appliedWidth = Math.max(baseWidth, Math.min(paintedWidth, availableWidth));
        const shouldExpand = shouldOverflowCell && appliedWidth > baseWidth + 1;
        if(shouldExpand){
          // Preserve the exact sub-pixel cell boundary. Rounding the snapped
          // width upward can paint into the following, untouched cell.
          this.eInput.style.setProperty('--hot-cell-edit-overflow-width', `${appliedWidth}px`);
          cell.classList?.add('hot-cell-edit-overflow');
        }else{
          cell.classList?.remove('hot-cell-edit-overflow');
          this.eInput.style.removeProperty('--hot-cell-edit-overflow-width');
        }
        if(wasExpanded !== shouldExpand){
          scheduleSelectionDecorationRender();
        }
        this.positionFunctionAssist?.();
        return shouldExpand;
      };
      this.scheduleEditOverflowSync = reason=>{
        if(this.editOverflowRafId != null){
          return;
        }
        const raf = typeof win?.requestAnimationFrame === 'function'
          ? win.requestAnimationFrame.bind(win)
          : (fn)=>win.setTimeout(fn, 16);
        this.editOverflowRafId = raf(()=>{
          this.editOverflowRafId = null;
          this.syncEditOverflowWidth?.(reason || 'scheduled');
        });
      };
      this.clearEditOverflow = reason=>{
        const cell = this.editOverflowCell || this.eInput?.closest?.('.ag-cell.ag-cell-inline-editing') || null;
        const wasExpanded = cell?.classList?.contains('hot-cell-edit-overflow') === true;
        cell?.classList?.remove('hot-cell-edit-overflow');
        this.eInput?.style?.removeProperty?.('--hot-cell-edit-overflow-width');
        this.bindEditOverflowViewport?.(null);
        this.editOverflowCell = null;
        this.editOverflowBaseWidth = null;
        this.editOverflowCellWidth = null;
        if(wasExpanded){
          scheduleSelectionDecorationRender();
        }
      };
      this.fnSuggestions = [];
      this.fnSuggestionIndex = 0;
      this.fnPrefixContext = null;
      this.fnSuggestRoot = doc.createElement('div');
      this.fnSuggestRoot.className = 'hot-formula-fn-suggest';
      this.fnSuggestRoot.id = `${assistInputId}-suggestions`;
      this.fnSuggestRoot.setAttribute('hidden', 'hidden');
      this.fnSuggestRoot.setAttribute('role', 'listbox');
      this.fnSuggestRoot.setAttribute('aria-label', 'Formula function suggestions');
      input.setAttribute('aria-controls', this.fnSuggestRoot.id);
      this.fnTooltipRoot = doc.createElement('div');
      this.fnTooltipRoot.className = 'hot-formula-fn-tooltip';
      this.fnTooltipRoot.id = `${assistInputId}-tooltip`;
      this.fnTooltipRoot.setAttribute('role', 'tooltip');
      this.fnTooltipRoot.setAttribute('hidden', 'hidden');
      this.fnTooltipRoot.setAttribute('aria-hidden', 'true');
      doc.body?.appendChild?.(this.fnSuggestRoot);
      doc.body?.appendChild?.(this.fnTooltipRoot);
      this.syncFunctionTooltipDescription = visible=>{
        const inputEl = this.eInput;
        const tooltipId = this.fnTooltipRoot?.id;
        if(!inputEl || !tooltipId){
          return;
        }
        const descriptions = String(inputEl.getAttribute('aria-describedby') || '')
          .split(/\s+/)
          .filter(Boolean);
        const nextDescriptions = visible
          ? Array.from(new Set([...descriptions, tooltipId]))
          : descriptions.filter(id => id !== tooltipId);
        if(nextDescriptions.length){
          inputEl.setAttribute('aria-describedby', nextDescriptions.join(' '));
        }else{
          inputEl.removeAttribute('aria-describedby');
        }
      };
      this.getEditorRect = ()=>{
        const rect = this.eInput?.getBoundingClientRect?.();
        if(!rect || !Number.isFinite(rect.left) || !Number.isFinite(rect.top)){
          return null;
        }
        return rect;
      };
      this.hideFunctionSuggestions = ()=>{
        this.fnSuggestions = [];
        this.fnSuggestionIndex = 0;
        if(this.fnSuggestRoot){
          Shared.editableCombobox?.setActive(this.eInput, this.fnSuggestRoot, null, { expanded: false });
          this.fnSuggestRoot.setAttribute('hidden', 'hidden');
          this.fnSuggestRoot.innerHTML = '';
        }else{
          this.eInput?.setAttribute('aria-expanded', 'false');
          this.eInput?.removeAttribute('aria-activedescendant');
        }
      };
      this.hideFunctionTooltip = ()=>{
        if(this.fnTooltipRoot){
          this.fnTooltipRoot.setAttribute('hidden', 'hidden');
          this.fnTooltipRoot.setAttribute('aria-hidden', 'true');
          this.fnTooltipRoot.innerHTML = '';
        }
        this.syncFunctionTooltipDescription?.(false);
      };
      this.hideFunctionAssist = ()=>{
        this.hideFunctionSuggestions();
        this.hideFunctionTooltip();
      };
      this.positionFunctionAssist = ()=>{
        const rect = this.getEditorRect?.();
        if(!rect){
          return;
        }
        const viewportWidth = Number(win?.innerWidth) || 1024;
        const viewportHeight = Number(win?.innerHeight) || 768;
        const clampLeft = (desired, width)=>{
          if(!Number.isFinite(desired)){
            return 4;
          }
          if(!Number.isFinite(width)){
            return Math.max(4, desired);
          }
          return Math.min(Math.max(4, desired), Math.max(4, viewportWidth - width - 4));
        };
        let suggestionsBottom = rect.bottom + 4;
        if(this.fnSuggestRoot && !this.fnSuggestRoot.hasAttribute('hidden')){
          const desiredWidth = Math.max(220, Math.min(420, Math.round(rect.width + 120)));
          this.fnSuggestRoot.style.minWidth = `${Math.max(220, Math.round(rect.width))}px`;
          this.fnSuggestRoot.style.maxWidth = '440px';
          const menuWidth = Math.min(desiredWidth, viewportWidth - 8);
          const left = clampLeft(rect.left, menuWidth);
          this.fnSuggestRoot.style.left = `${left}px`;
          this.fnSuggestRoot.style.width = `${menuWidth}px`;
          const menuHeight = this.fnSuggestRoot.offsetHeight || 0;
          let top = rect.bottom + 4;
          if(menuHeight > 0 && top + menuHeight > viewportHeight - 4){
            top = Math.max(4, rect.top - menuHeight - 4);
          }
          this.fnSuggestRoot.style.top = `${top}px`;
          suggestionsBottom = top + menuHeight + 2;
        }
        if(this.fnTooltipRoot && !this.fnTooltipRoot.hasAttribute('hidden')){
          const tooltipWidth = Math.min(Math.max(220, Math.round(rect.width + 80)), viewportWidth - 8);
          const left = clampLeft(rect.left, tooltipWidth);
          this.fnTooltipRoot.style.maxWidth = `${tooltipWidth}px`;
          this.fnTooltipRoot.style.left = `${left}px`;
          const tooltipHeight = this.fnTooltipRoot.offsetHeight || 0;
          let top = suggestionsBottom;
          if(top + tooltipHeight > viewportHeight - 4){
            top = Math.max(4, rect.top - tooltipHeight - 4);
          }
          this.fnTooltipRoot.style.top = `${top}px`;
        }
      };
      this.renderFunctionSuggestions = ()=>{
        if(!this.fnSuggestRoot){
          return;
        }
        const suggestions = Array.isArray(this.fnSuggestions) ? this.fnSuggestions : [];
        if(!suggestions.length){
          this.hideFunctionSuggestions();
          return;
        }
        this.fnSuggestionIndex = Math.max(0, Math.min(suggestions.length - 1, Number(this.fnSuggestionIndex) || 0));
        this.fnSuggestRoot.innerHTML = suggestions.map((spec, idx)=>{
          const active = idx === this.fnSuggestionIndex;
          const cls = active ? 'hot-formula-fn-item is-active' : 'hot-formula-fn-item';
          return `<button id="${this.fnSuggestRoot.id}-option-${idx}" type="button" class="${cls}" data-index="${idx}" role="option" aria-selected="${active ? 'true' : 'false'}" tabindex="-1"><span class="hot-formula-fn-item-name">${escapeFormulaAssistHtml(spec.name)}</span><span class="hot-formula-fn-item-desc">${escapeFormulaAssistHtml(spec.description)}</span></button>`;
        }).join('');
        this.fnSuggestRoot.removeAttribute('hidden');
        const options = Shared.editableCombobox?.getOptions(this.fnSuggestRoot) || [];
        Shared.editableCombobox?.setActive(this.eInput, options, options[this.fnSuggestionIndex], {
          expanded: true,
          activeClass: 'is-active',
          scroll: false
        });
      };
      this.renderFunctionTooltip = ()=>{
        if(!this.fnTooltipRoot || !this.eInput){
          return;
        }
        const value = String(this.eInput.value ?? '');
        const caret = Number.isInteger(this.eInput.selectionStart) ? this.eInput.selectionStart : value.length;
        const context = resolveFormulaFunctionCallContext(value, caret);
        if(!context || !context.spec){
          this.hideFunctionTooltip();
          return;
        }
        this.fnTooltipRoot.innerHTML = `<div class="hot-formula-fn-tooltip-signature">${buildFormulaFunctionSignatureHtml(context.spec, context.argIndex)}</div><div class="hot-formula-fn-tooltip-desc">${escapeFormulaAssistHtml(context.spec.description)}</div>`;
        this.fnTooltipRoot.setAttribute('aria-hidden', 'false');
        this.fnTooltipRoot.removeAttribute('hidden');
        this.syncFunctionTooltipDescription?.(true);
      };
      this.updateFunctionAssist = ()=>{
        if(!this.eInput){
          this.hideFunctionAssist();
          return;
        }
        const value = String(this.eInput.value ?? '');
        const caret = Number.isInteger(this.eInput.selectionStart) ? this.eInput.selectionStart : value.length;
        const context = resolveFormulaFunctionPrefixContext(value, caret);
        this.fnPrefixContext = context;
        if(context && context.prefix){
          const prefix = context.prefix;
          const suggestions = FORMULA_FUNCTION_SPECS
            .filter(spec => spec.name.startsWith(prefix))
            .slice(0, FORMULA_FUNCTION_SUGGESTION_LIMIT);
          if(suggestions.length){
            const selectedName = this.fnSuggestions[this.fnSuggestionIndex]?.name || null;
            this.fnSuggestions = suggestions;
            const selectedIndex = selectedName
              ? suggestions.findIndex(spec => spec.name === selectedName)
              : 0;
            this.fnSuggestionIndex = selectedIndex >= 0 ? selectedIndex : 0;
            this.renderFunctionSuggestions();
          }else{
            this.hideFunctionSuggestions();
          }
        }else{
          this.hideFunctionSuggestions();
        }
        this.renderFunctionTooltip();
        this.positionFunctionAssist();
      };
      this.applyFunctionSuggestion = (index)=>{
        if(!this.eInput || !this.fnPrefixContext){
          return false;
        }
        const suggestions = Array.isArray(this.fnSuggestions) ? this.fnSuggestions : [];
        const nextIndex = Number(index);
        if(!Number.isInteger(nextIndex) || nextIndex < 0 || nextIndex >= suggestions.length){
          return false;
        }
        const spec = suggestions[nextIndex];
        if(!spec || !spec.name){
          return false;
        }
        const value = String(this.eInput.value ?? '');
        const start = Math.max(0, Number(this.fnPrefixContext.start) || 0);
        const end = Math.max(start, Number(this.fnPrefixContext.end) || start);
        const nextValue = `${value.slice(0, start)}${spec.name}(${value.slice(end)}`;
        this.eInput.value = nextValue;
        const nextCaret = start + spec.name.length + 1;
        try{
          this.eInput.setSelectionRange(nextCaret, nextCaret);
        }catch(err){
          // caret placement is best-effort only
        }
        this.hideFunctionSuggestions();
        this.updateFunctionAssist();
        this.handleInput();
        return true;
      };
      this.handleSuggestMouseDown = event=>{
        const target = event?.target && event.target.nodeType === 1 ? event.target : null;
        const option = target && typeof target.closest === 'function'
          ? target.closest('.hot-formula-fn-item')
          : null;
        if(!option){
          return;
        }
        event.preventDefault?.();
        event.stopPropagation?.();
        const idx = Number(option.getAttribute('data-index'));
        this.applyFunctionSuggestion(idx);
      };
      this.handleInput = ()=>{
        this.scheduleEditOverflowSync?.('input');
        try{
          if(enableFormulaReferenceOverlay){
            setFormulaReferenceOverlay(this.eInput?.value || '', {
              a1RowOffset: getFormulaA1RowOffset()
            });
          }
          syncFormulaReferenceOutlines('shared-formula-editor-input');
        }catch(err){
          // ignore overlay update failures
        }
        this.updateFunctionAssist();
      };
      this.maybeAutoCloseFormulaParenthesesOnCommit = ()=>{
        if(!this.eInput){
          return false;
        }
        const shouldAutoClose = this.eInput.__hotFormulaAutoCloseParensOnCommit === true;
        if(!shouldAutoClose){
          return false;
        }
        const current = String(this.eInput.value ?? '');
        const next = autoCloseFormulaParentheses(current);
        this.eInput.__hotFormulaAutoCloseParensOnCommit = false;
        if(next === current){
          return false;
        }
        this.eInput.value = next;
        try{
          const caret = next.length;
          this.eInput.setSelectionRange?.(caret, caret);
        }catch(err){
          // best-effort caret placement
        }
        this.handleInput();
        return true;
      };
      this.handleFocus = ()=>{
        try{
          syncFormulaReferenceOutlines('shared-formula-editor-focus');
        }catch(err){
          // ignore overlay update failures
        }
        this.updateFunctionAssist();
      };
      this.handleBlur = ()=>{
        win?.setTimeout?.(()=>{
          if(!this.eInput){
            return;
          }
          const active = doc?.activeElement && doc.activeElement.nodeType === 1 ? doc.activeElement : null;
          if(active === this.eInput){
            return;
          }
          this.hideFunctionAssist();
        }, 0);
      };
      this.handleKeyDown = event=>{
        if(!event){
          return;
        }
        const hasSuggestions = Array.isArray(this.fnSuggestions)
          && this.fnSuggestions.length > 0
          && this.fnSuggestRoot
          && !this.fnSuggestRoot.hasAttribute('hidden');
        if(hasSuggestions){
          if(event.key === 'ArrowDown'){
            const options = Shared.editableCombobox?.getOptions(this.fnSuggestRoot) || [];
            const next = Shared.editableCombobox?.moveActive(options, options[this.fnSuggestionIndex], 1);
            this.fnSuggestionIndex = Math.max(0, options.indexOf(next));
            this.renderFunctionSuggestions();
            this.positionFunctionAssist();
            event.preventDefault?.();
            event.stopPropagation?.();
            return;
          }
          if(event.key === 'ArrowUp'){
            const options = Shared.editableCombobox?.getOptions(this.fnSuggestRoot) || [];
            const next = Shared.editableCombobox?.moveActive(options, options[this.fnSuggestionIndex], -1);
            this.fnSuggestionIndex = Math.max(0, options.indexOf(next));
            this.renderFunctionSuggestions();
            this.positionFunctionAssist();
            event.preventDefault?.();
            event.stopPropagation?.();
            return;
          }
          if((event.key === 'Enter' || event.key === 'Tab') && this.applyFunctionSuggestion(this.fnSuggestionIndex)){
            event.preventDefault?.();
            event.stopPropagation?.();
            return;
          }
          if(event.key === 'Escape'){
            this.hideFunctionSuggestions();
            this.positionFunctionAssist();
            event.preventDefault?.();
            event.stopPropagation?.();
            return;
          }
        }
        if(event.key === 'Enter' || event.key === 'NumpadEnter'){
          this.maybeAutoCloseFormulaParenthesesOnCommit();
        }
        if(event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'Home' || event.key === 'End'){
          win?.setTimeout?.(()=>{
            this.updateFunctionAssist();
          }, 0);
        }
      };
      this.handleCaretChange = event=>{
        if(event?.type === 'keyup' && event.key === 'Escape'){
          return;
        }
        this.updateFunctionAssist();
      };
      this.handleViewportChange = ()=>{
        this.positionFunctionAssist();
        this.scheduleEditOverflowSync?.('viewport-change');
      };
      this.fnSuggestRoot.addEventListener('mousedown', this.handleSuggestMouseDown, true);
      input.addEventListener('input', this.handleInput);
      input.addEventListener('focus', this.handleFocus);
      input.addEventListener('blur', this.handleBlur);
      input.addEventListener('keydown', this.handleKeyDown);
      input.addEventListener('keyup', this.handleCaretChange);
      input.addEventListener('click', this.handleCaretChange);
      input.addEventListener('mouseup', this.handleCaretChange);
      win?.addEventListener?.('resize', this.handleViewportChange, true);
      win?.addEventListener?.('scroll', this.handleViewportChange, true);
    };
    SharedFormulaCellEditor.prototype.getGui = function getGui(){ return this.eInput; };
    SharedFormulaCellEditor.prototype.afterGuiAttached = function afterGuiAttached(){
      this.eInput?.focus?.();
      const placeCaretAtEnd = ()=>{
        const valueLength = this.eInput?.value?.length || 0;
        try{
          this.eInput?.setSelectionRange?.(valueLength, valueLength);
        }catch(err){
          // caret placement is best-effort only
        }
      };
      placeCaretAtEnd();
      if(typeof global.requestAnimationFrame === 'function'){
        global.requestAnimationFrame(placeCaretAtEnd);
      }
      try{
        syncFormulaReferenceOutlines('shared-formula-editor-attached');
      }catch(err){
        // ignore overlay update failures
      }
      this.syncEditOverflowWidth?.('attached');
      this.scheduleEditOverflowSync?.('attached-frame');
      this.updateFunctionAssist?.();
    };
    SharedFormulaCellEditor.prototype.getValue = function getValue(){
      if(typeof this.maybeAutoCloseFormulaParenthesesOnCommit === 'function'){
        try{
          this.maybeAutoCloseFormulaParenthesesOnCommit();
        }catch(err){
          // best-effort normalization only
        }
      }
      return this.eInput?.value ?? '';
    };
    SharedFormulaCellEditor.prototype.destroy = function destroy(){
      clearFormulaReferenceOverlay();
      const doc = container?.ownerDocument || document;
      const win = doc?.defaultView || global;
      this.hideFunctionTooltip?.();
      if(this.editOverflowRafId != null){
        try{
          win?.cancelAnimationFrame?.(this.editOverflowRafId);
        }catch(err){
          // fall through to timeout cancellation
        }
        win?.clearTimeout?.(this.editOverflowRafId);
        this.editOverflowRafId = null;
      }
      this.clearEditOverflow?.('destroy');
      if(this.eInput){
        if(this.handleInput){
          this.eInput.removeEventListener('input', this.handleInput);
        }
        if(this.handleFocus){
          this.eInput.removeEventListener('focus', this.handleFocus);
        }
        if(this.handleBlur){
          this.eInput.removeEventListener('blur', this.handleBlur);
        }
        if(this.handleKeyDown){
          this.eInput.removeEventListener('keydown', this.handleKeyDown);
        }
        if(this.handleCaretChange){
          this.eInput.removeEventListener('keyup', this.handleCaretChange);
          this.eInput.removeEventListener('click', this.handleCaretChange);
          this.eInput.removeEventListener('mouseup', this.handleCaretChange);
        }
      }
      if(this.handleViewportChange){
        win?.removeEventListener?.('resize', this.handleViewportChange, true);
        win?.removeEventListener?.('scroll', this.handleViewportChange, true);
      }
      if(this.fnSuggestRoot){
        if(this.handleSuggestMouseDown){
          this.fnSuggestRoot.removeEventListener('mousedown', this.handleSuggestMouseDown, true);
        }
        this.fnSuggestRoot.remove?.();
      }
      if(this.fnTooltipRoot){
        this.fnTooltipRoot.remove?.();
      }
      this.handleInput = null;
      this.maybeAutoCloseFormulaParenthesesOnCommit = null;
      this.handleFocus = null;
      this.handleBlur = null;
      this.handleKeyDown = null;
      this.handleCaretChange = null;
      this.handleViewportChange = null;
      this.handleSuggestMouseDown = null;
      this.handleEditOverflowViewportScroll = null;
      this.bindEditOverflowViewport = null;
      this.resolveEditOverflowViewport = null;
      this.resolveEditOverflowPaintRight = null;
      this.resolveEditOverflowMeasureMetrics = null;
      this.measureEditOverflowTextRightOffset = null;
      this.syncEditOverflowWidth = null;
      this.scheduleEditOverflowSync = null;
      this.clearEditOverflow = null;
      this.editOverflowCell = null;
      this.editOverflowViewport = null;
      this.editOverflowMeasureContext = null;
      this.editOverflowMeasureMetrics = null;
      this.editOverflowBaseWidth = null;
      this.editOverflowCellWidth = null;
      this.fnSuggestions = [];
      this.fnSuggestionIndex = 0;
      this.fnPrefixContext = null;
      this.fnSuggestRoot = null;
      this.fnTooltipRoot = null;
      this.eInput = null;
      this._startedWithTyping = false;
    };

    const normalizeColumnGroupEntry = (entry)=>{
      if(!entry || typeof entry !== 'object'){
        return null;
      }
      // Atomic groups must be exact owner projections, not the permissive
      // aliases/clipping accepted for visual-only legacy groups.
      if(atomicColumnMoves && (!Number.isSafeInteger(entry.startCol)
        || !Number.isSafeInteger(entry.span) || entry.startCol < 0 || entry.span < 1
        || entry.span > colCount - entry.startCol
        || (entry.endCol != null && entry.endCol !== entry.startCol + entry.span - 1)
        || (entry.columns != null && (!Array.isArray(entry.columns) || entry.columns.length !== entry.span
          || entry.columns.some((col, offset) => col !== entry.startCol + offset))))){
        return null;
      }
      let startRaw = entry.startCol ?? entry.start ?? entry.col ?? entry.column ?? entry.anchorCol ?? entry.anchor;
      let spanRaw = entry.span ?? entry.count ?? entry.colspan ?? entry.width;
      let endRaw = entry.endCol ?? entry.end;
      if(Array.isArray(entry.columns) && entry.columns.length){
        const cols = entry.columns
          .map(col => Number(col))
          .filter(col => Number.isInteger(col) && col >= 0 && col < colCount)
          .sort((a, b)=>a - b);
        if(cols.length){
          startRaw = cols[0];
          endRaw = cols[cols.length - 1];
          spanRaw = endRaw - startRaw + 1;
        }
      }
      const start = Number(startRaw);
      if(!Number.isInteger(start) || start < 0 || start >= colCount){
        return null;
      }
      let span = Number(spanRaw);
      const end = Number(endRaw);
      if((!Number.isFinite(span) || span < 1) && Number.isInteger(end) && end >= start){
        span = end - start + 1;
      }
      if(!Number.isFinite(span) || span < 1){
        span = 1;
      }
      const safeSpan = Math.max(1, Math.min(colCount - start, Math.floor(span)));
      const endCol = start + safeSpan - 1;
      return {
        startCol: start,
        endCol,
        span: safeSpan,
        columns: Array.from({ length: safeSpan }, (_, offset)=>start + offset),
        colIds: Array.from({ length: safeSpan }, (_, offset)=>`c${start + offset}`),
        selectionMode: entry.selectionMode === 'column' ? 'column' : 'progressive',
        resizeMode: entry.resizeMode === 'column' ? 'column' : 'uniform'
      };
    };

    const resolveColumnGroups = ()=>{
      let source = columnGroupsSetting;
      if(typeof source === 'function'){
        try{
          source = source({
            colCount,
            instance,
            data: dataHandle.current
          });
        }catch(err){
          console.error('Shared.hot columnGroups resolver error', err);
          return [];
        }
      }
      const entries = Array.isArray(source) ? source : (source ? [source] : []);
      const normalized = [];
      for(let i = 0; i < entries.length; i += 1){
        const group = normalizeColumnGroupEntry(entries[i]);
        if(group){
          normalized.push(group);
        }else if(atomicColumnMoves){
          return []; // A malformed owner projection must not authorize a partial move.
        }
      }
      normalized.sort((a, b)=>a.startCol - b.startCol || b.span - a.span);
      if(atomicColumnMoves && normalized.some((group, index) => index > 0
        && normalized[index - 1].endCol >= group.startCol)) return [];
      return normalized;
    };

    const hasUnboundLegendTypography = () => Shared.datasetPresentation?.legendOccurrences?.hasUnboundXYFonts(
      resolveTabById(instance.__workspaceTabId)?.payload);
    const isColumnPermutationAllowed = permutation => ((!isSummaryColumnOrderLocked() && !hasUnboundLegendTypography())
      || permutation.every((oldIndex, newIndex) => oldIndex === newIndex)) && hotNS.isColumnPermutationAllowed(
      permutation, colCount, atomicColumnMoves ? resolveColumnGroups() : null);

    const resolveColumnGroupForColumn = (colIndex)=>{
      const col = Number(colIndex);
      if(!Number.isInteger(col) || col < 0){
        return null;
      }
      const groups = resolveColumnGroups();
      for(let i = 0; i < groups.length; i += 1){
        const group = groups[i];
        if(col >= group.startCol && col <= group.endCol){
          return Object.assign({}, group, {
            anchorCol: group.startCol,
            isAnchor: col === group.startCol
          });
        }
      }
      return null;
    };

    const normalizeSpreadsheetEditValue = value=>{
      if(typeof value !== 'string'){
        return value;
      }
      const text = value.trim();
      if(!/^[+-]?\d+$/.test(text)){
        return value;
      }
      const sign = text.startsWith('-') || text.startsWith('+') ? text.charAt(0) : '';
      const digits = sign ? text.slice(1) : text;
      const normalizedDigits = digits.replace(/^0+(?=\d)/, '');
      return sign === '-' ? `-${normalizedDigits || '0'}` : (normalizedDigits || '0');
    };
    const buildColumnDefs = ()=>{
      const appendClassResult = (classes, classSource, params)=>{
        let result = classSource;
        if(typeof classSource === 'function'){
          result = classSource(params);
        }
        if(Array.isArray(result)){
          classes.push(...result.filter(Boolean));
        }else if(typeof result === 'string' && result.trim()){
          classes.push(result.trim());
        }
      };
      const isSpreadsheetNumericValue = value=>{
        if(value == null || value === '' || typeof value === 'boolean'){
          return false;
        }
        if(typeof value === 'number'){
          return Number.isFinite(value);
        }
        const text = String(value).trim();
        if(!text || text.startsWith("'") || text.startsWith('=')){
          return false;
        }
        const parser = Shared.dataTransforms?.toFiniteNumber;
        if(typeof parser === 'function' && Number.isFinite(parser(text))){
          return true;
        }
        return SPREADSHEET_NUMERIC_VALUE_RE.test(text);
      };
      const formatSpreadsheetDisplayValue = (value, params)=>{
        const physicalRow = Number(params?.data?.__rowIndex ?? params?.node?.data?.__rowIndex ?? params?.node?.rowIndex);
        if(Number.isInteger(physicalRow) && isHeaderRow(physicalRow)){
          return value;
        }
        if(typeof value !== 'string'){
          return value == null ? '' : value;
        }
        const text = value.trim();
        if(!/^[+-]?\d+$/.test(text)){
          return value;
        }
        const sign = text.startsWith('-') || text.startsWith('+') ? text.charAt(0) : '';
        const digits = sign ? text.slice(1) : text;
        const normalizedDigits = digits.replace(/^0+(?=\d)/, '');
        return `${sign}${normalizedDigits || '0'}`;
      };
      const resolveSpreadsheetAlignmentClass = params=>{
        const physicalRow = Number(params?.data?.__rowIndex ?? params?.node?.data?.__rowIndex ?? params?.node?.rowIndex);
        if(Number.isInteger(physicalRow) && isHeaderRow(physicalRow)){
          return 'hot-cell-text';
        }
        return isSpreadsheetNumericValue(params?.value) ? 'hot-cell-numeric' : 'hot-cell-text';
      };
      const dataColumnDefs = Shared.agGrid?.createColumnDefs
        ? Shared.agGrid.createColumnDefs(colCount, { dataHandle, colHeaders })
        : Array.from({ length: colCount }, (_, col)=>{
          const headerName = colHeaders && colHeaders[col] ? colHeaders[col] : toExcelColumnLabel(col);
          return {
            headerName,
            colId: `c${col}`,
            field: `c${col}`,
            editable: true,
            resizable: true,
            comparator: valueComparator,
            cellClass: params => {
              const physicalRow = params?.data?.__rowIndex ?? params?.node?.rowIndex ?? 0;
              return isHeaderRow(physicalRow) ? firstRowClassName : null;
            }
          };
        });

      dataColumnDefs.forEach(definition => {
        definition.editable = params => {
          if(instance?.__dataViewsReadOnly === true) return false;
          const projection = global.Main?.session?.getLinkedSourceProjection?.(instance);
          if(!projection && !summaryEditor) return true;
          const row = params?.data?.__rowIndex ?? params?.node?.data?.__rowIndex;
          const col = Number(String(params?.column?.getColId?.() || '').slice(1));
          return Number.isInteger(row) && Number.isInteger(col)
            && (!summaryEditor || summaryEditor.roleAt(row, col) !== null)
            && (!projection || global.Main.session.canEditLinkedSourceCell(instance, row, col));
        };
      });

      class HotAgColumnHeader{
        init(params){
          this.params = params;
          const doc = container?.ownerDocument || document;
          const root = doc.createElement('div');
          root.className = 'hot-ag-header';
          const colId = params?.column?.getColId?.() || '';
          const colIndex = typeof colId === 'string' && colId.startsWith('c')
            ? Number(colId.slice(1))
            : null;
          const columnGroup = Number.isInteger(colIndex)
            ? resolveColumnGroupForColumn(colIndex)
            : null;
          const groupedColumn = !!(columnGroup && columnGroup.span > 1);
          const groupAnchor = groupedColumn && columnGroup.isAnchor;

          const handle = doc.createElement('span');
          handle.className = 'hot-col-drag-handle';
          if(isSummaryColumnOrderLocked() || (atomicColumnMoves && !columnGroup) || (groupedColumn && !groupAnchor)){
            handle.classList.add('hot-col-drag-handle--hidden');
            handle.setAttribute('aria-hidden', 'true');
          }else{
            const dragLabel = groupAnchor
              ? 'Drag to reorder column group'
              : 'Drag to reorder columns';
            handle.setAttribute('title', dragLabel);
            handle.setAttribute('aria-hidden', 'true');
            if(groupAnchor){
              handle.classList.add('hot-col-drag-handle--group-anchor');
              root.classList.add('hot-ag-header--group-anchor');
            }
          }
          handle.tabIndex = -1;

          const statisticRole = summaryEditor?.statisticHeaderRole('column', colIndex);
          this.statisticRole = statisticRole?.key ?? null;
          this.statisticLabel = statisticRole?.label ?? null;
          const label = statisticRole ? createStatisticHeaderButton(statisticRole) : doc.createElement('span');
          label.classList.add('hot-ag-header-label');
          if(!statisticRole) label.textContent = params?.displayName ?? params?.column?.getColDef?.()?.headerName ?? '';

          const actionButton = doc.createElement('button');
          actionButton.type = 'button';
          actionButton.className = 'hot-header-action hot-filter-indicator';
          if(statisticRole) actionButton.classList.add('hot-statistic-filter');
          actionButton.setAttribute('aria-label', 'Open column filter');
          actionButton.setAttribute('aria-haspopup', 'dialog');
          actionButton.setAttribute('aria-expanded', 'false');
          actionButton.setAttribute('title', 'Open column filter');
          if(summaryEditor?.rowLabels) actionButton.hidden = true;
          const sortBadge = doc.createElement('span');
          sortBadge.className = 'hot-header-action__sort-badge';
          sortBadge.setAttribute('aria-hidden', 'true');
          sortBadge.hidden = true;
          actionButton.appendChild(sortBadge);

          this.updateActionState = ()=>{
            const colId = params?.column?.getColId?.() || '';
            const sort = params?.column?.getSort?.() || '';
            const filtered = compiledColumnFilters.has(colId);
            actionButton.classList.toggle('is-filtered', filtered);
            actionButton.classList.toggle('is-sorted', sort === 'asc' || sort === 'desc');
            actionButton.classList.toggle('is-sorted-asc', sort === 'asc');
            actionButton.classList.toggle('is-sorted-desc', sort === 'desc');
            const openFilterPopup = customContextMenu?.dataset?.menuType === 'filter'
              && customContextMenu.dataset.colId === colId
              ? customContextMenu
              : null;
            actionButton.setAttribute('aria-expanded', openFilterPopup ? 'true' : 'false');
            if(openFilterPopup?.id){
              actionButton.setAttribute('aria-controls', openFilterPopup.id);
            }else{
              actionButton.removeAttribute('aria-controls');
            }
            sortBadge.textContent = '';
            sortBadge.hidden = !(sort === 'asc' || sort === 'desc');
            const titleParts = ['Open column filter'];
            if(filtered){
              titleParts.push('Filter active');
            }
            if(sort === 'asc'){
              titleParts.push('Sorted ascending');
            }else if(sort === 'desc'){
              titleParts.push('Sorted descending');
            }
            actionButton.setAttribute('title', titleParts.join('\n'));
          };

          this.headerStateListener = ()=>{
            this.updateActionState?.();
          };

          if(params?.api?.addEventListener){
            params.api.addEventListener('sortChanged', this.headerStateListener);
          }
          if(typeof container?.addEventListener === 'function'){
            container.addEventListener(FILTER_STATE_EVENT, this.headerStateListener);
          }

          root.addEventListener('click', (event)=>{
            if(event?.defaultPrevented){
              return;
            }
            const target = event?.target && event.target.nodeType === 1 ? event.target : null;
            if(!target || typeof target.closest !== 'function'){
              return;
            }
            if(target.closest('.hot-col-drag-handle')){
              return;
            }
            if(!target.closest('.hot-header-action')){
              return;
            }
            const colId = params?.column?.getColId?.();
            const colIndex = typeof colId === 'string' && colId.startsWith('c')
              ? Number(colId.slice(1))
              : null;
            if(Number.isInteger(colIndex) && colIndex >= 0){
              event.preventDefault?.();
              event.stopPropagation?.();
              event.stopImmediatePropagation?.();
              openColumnFilterMenu(actionButton, colIndex);
            }
          });

          root.appendChild(handle);
          root.appendChild(label);
          root.appendChild(actionButton);
          this.eGui = root;
          this.updateActionState();
        }
        getGui(){
          return this.eGui;
        }
        refresh(params){
          const colId = params?.column?.getColId?.();
          const role = summaryEditor?.statisticHeaderRole('column', Number(String(colId || '').slice(1)));
          if(!this.statisticRole || role?.key !== this.statisticRole || role?.label !== this.statisticLabel || params.column !== this.params?.column) return false;
          this.updateActionState();
          return true;
        }
        destroy(){
          if(this.eGui?.contains(customContextMenu?.__hotMenuAnchor || null)) closeCustomMenu({ reason: 'header-disposed' });
          if(this.params?.api?.removeEventListener && this.headerStateListener){
            this.params.api.removeEventListener('sortChanged', this.headerStateListener);
          }
          if(typeof container?.removeEventListener === 'function' && this.headerStateListener){
            container.removeEventListener(FILTER_STATE_EVENT, this.headerStateListener);
          }
          this.eGui = null;
          this.params = null;
        }
      }

      const enhancedDataColumnDefs = dataColumnDefs.map((def, colIndex)=>{
        let colDef = def;
        if(colDefEnhancer && colDef && typeof colDef === 'object'){
          try{
            colDef = colDefEnhancer(colDef, { colIndex, colId: colDef.colId, isRowHeader: false }) || colDef;
          }catch(err){
            console.error('Shared.hot column def enhancer error', err);
          }
        }
        if(!colDef || typeof colDef !== 'object'){
          return colDef;
        }
        const colId = colDef.colId ?? null;
        const isDataColumn = typeof colId === 'string' && colId.startsWith('c');
        if(isDataColumn){
          if(summaryEditor){
            colDef.colSpan = params => {
              const row = params?.data?.__rowIndex;
              const group = resolveColumnGroupForColumn(colIndex);
              return row === 0 && group?.isAnchor ? group.span : 1;
            };
            const previousStyle = colDef.cellStyle;
            colDef.cellStyle = params => {
              const style = typeof previousStyle === 'function' ? previousStyle(params) : previousStyle;
              return params?.data?.__rowIndex === 0 && resolveColumnGroupForColumn(colIndex)?.isAnchor
                ? { ...style, textAlign:'center', justifyContent:'center', fontWeight:'600' } : style;
            };
          }
          if(colDef.colSpan){
            colDef.cellClassRules = Object.assign({}, colDef.cellClassRules, {
              'hot-spanned-cell': params => Number(typeof colDef.colSpan === 'function'
                ? colDef.colSpan(params)
                : colDef.colSpan) > 1
            });
          }
          const existingCellClass = colDef.cellClass;
          colDef.cellClass = params=>{
            const classes = [];
            appendClassResult(classes, existingCellClass, params);
            classes.push(resolveSpreadsheetAlignmentClass(params));
            if(summaryEditor && isHeaderRow(params?.data?.__rowIndex)){
              classes.push('hot-summary-title-cell');
              if(!summaryEditor.rowLabels && resolveColumnGroupForColumn(colIndex)?.isAnchor) classes.push('hot-summary-dataset-title');
            }
            return classes.length ? classes.join(' ') : null;
          };
          const existingValueFormatter = colDef.valueFormatter;
          colDef.valueFormatter = params=>{
            const value = typeof existingValueFormatter === 'function'
              ? existingValueFormatter(params)
              : params?.value;
            if(!params?.node?.rowPinned && colIndex < 2){
              const format = getTableDurationColumns(instance)?.[colIndex];
              if(format) return Shared.columnFormats.display(value, format);
            }
            const displayed = summaryEditor ? summaryEditor.displayTitle(params?.data?.__rowIndex, colIndex, value) : value;
            return formatSpreadsheetDisplayValue(displayed, params);
          };
          const existingValueSetter = colDef.valueSetter;
          if(typeof existingValueSetter === 'function'){
            colDef.valueSetter = params=>{
              if(params && Object.prototype.hasOwnProperty.call(params, 'newValue')){
                if(summaryEditor){
                  const row = params?.data?.__rowIndex ?? params?.node?.data?.__rowIndex;
                  if(!acceptsSourceCell(row, colIndex, params.newValue)) return false;
                }else params.newValue = normalizeSpreadsheetEditValue(params.newValue);
              }
              return existingValueSetter(params);
            };
          }
          const existingHeaderClass = colDef.headerClass;
          colDef.headerClass = params=>{
            const classes = [];
            if(typeof existingHeaderClass === 'function'){
              const result = existingHeaderClass(params);
              if(Array.isArray(result)){
                classes.push(...result.filter(Boolean));
              }else if(typeof result === 'string' && result.trim()){
                classes.push(result.trim());
              }
            }else if(Array.isArray(existingHeaderClass)){
              classes.push(...existingHeaderClass.filter(Boolean));
            }else if(typeof existingHeaderClass === 'string' && existingHeaderClass.trim()){
              classes.push(existingHeaderClass.trim());
            }
            const headerColId = params?.column?.getColId?.() ?? colDef.colId;
            const headerCol = typeof headerColId === 'string' && headerColId.startsWith('c')
              ? Number(headerColId.slice(1))
              : null;
            if(Number.isInteger(headerCol) && isHeaderColumnSelected(headerCol)){
              classes.push('hot-selected-column-header');
            }
            if(Number.isInteger(headerCol) && headerCol >= 0){
              const headerNameRaw = params?.column?.getColDef?.()?.headerName;
              const headerName = headerNameRaw == null ? '' : String(headerNameRaw).trim();
              if(headerName && headerName === toExcelColumnLabel(headerCol)){
                classes.push('hot-excel-colheader');
              }
            }
            return classes.length ? classes.join(' ') : null;
          };
          const widthOverride = columnWidthOverrides.get(colId);
          colDef.width = Number.isFinite(widthOverride) && widthOverride > 0
            ? widthOverride
            : fixedDataColWidth;
          const columnGroup = resolveColumnGroupForColumn(colIndex);
          if(columnGroup
            && columnGroup.span > 1
            && columnGroup.resizeMode === 'uniform'
            && colIndex !== columnGroup.endCol){
            colDef.resizable = false;
          }
          if(managesFirstColumnPinning && colId === 'c0'){
            colDef.pinned = pinFirstDataColumn ? 'left' : null;
            colDef.lockPinned = pinFirstDataColumn;
          }
          colDef.suppressMovable = true;
          if(summaryEditor?.rowLabels) colDef.sortable = false;
          else if(typeof colDef.sortable === 'undefined') colDef.sortable = true;
          if(!colDef.headerComponent){
            colDef.headerComponent = HotAgColumnHeader;
          }
          if(enableFormulaEvaluation){
            const formulaColIndex = Number(colId.slice(1));
            if(Number.isInteger(formulaColIndex) && formulaColIndex >= 0){
              const existingValueGetter = colDef.valueGetter;
              const existingValueSetter = colDef.valueSetter;
              colDef.valueGetter = params=>{
                const fallbackValue = typeof existingValueGetter === 'function'
                  ? existingValueGetter(params)
                  : (() => {
                    const physicalRow = Number(params?.data?.__rowIndex ?? params?.node?.data?.__rowIndex ?? params?.node?.rowIndex);
                    if(!Number.isInteger(physicalRow) || physicalRow < 0){
                      return '';
                    }
                    const rowValues = Array.isArray(dataHandle.current?.[physicalRow]) ? dataHandle.current[physicalRow] : [];
                    const value = rowValues[formulaColIndex];
                    return typeof value === 'undefined' ? '' : readCell(value);
                  })();
                const physicalRow = Number(params?.data?.__rowIndex ?? params?.node?.data?.__rowIndex ?? params?.node?.rowIndex);
                if(!Number.isInteger(physicalRow) || physicalRow < 0){
                  return fallbackValue;
                }
                return resolveFormulaDisplayValue(physicalRow, formulaColIndex, fallbackValue);
              };
              colDef.valueSetter = params=>{
                let wrote = true;
                if(typeof existingValueSetter === 'function'){
                  wrote = existingValueSetter(params);
                }else{
                  const matrix = dataHandle.current;
                  const physicalRow = Number(params?.data?.__rowIndex ?? params?.node?.data?.__rowIndex ?? params?.node?.rowIndex);
                  if(!Number.isInteger(physicalRow) || physicalRow < 0){
                    wrote = false;
                  }else{
                    ensureCellEditCapacity(matrix, Math.max(physicalRow + 1, rowCount), formulaColIndex + 1);
                    writeSourceCell(matrix, physicalRow, formulaColIndex, params?.newValue);
                    dataHandle.current = matrix;
                    markDataRevision('formula:value-setter');
                    wrote = true;
                  }
                }
                if(wrote === false){
                  return false;
                }
                const physicalRow = Number(params?.data?.__rowIndex ?? params?.node?.data?.__rowIndex ?? params?.node?.rowIndex);
                const synchronized = Number.isInteger(physicalRow) && physicalRow >= 0
                  ? setFormulaModelRawCell(physicalRow, formulaColIndex, params?.newValue, 'value-setter')
                  : false;
                if(!synchronized){
                  markFormulaModelDirty('value-setter-fallback');
                }
                return true;
              };
              if(!colDef.cellEditor && !colDef.cellEditorSelector){
                colDef.cellEditor = SharedFormulaCellEditor;
              }
            }
          }
        }
        const existing = colDef.cellClassRules && typeof colDef.cellClassRules === 'object'
          ? Object.assign({}, colDef.cellClassRules)
          : {};
        existing['hot-selected-cell'] = params=>{
          const activeSelection = getEffectiveSelectionRange();
          const rowIndex = resolveVisualRowIndex(params);
          const colId = params?.column?.getColId?.() ?? params?.colDef?.colId;
          if(!Number.isInteger(rowIndex)){
            return false;
          }
          const col = typeof colId === 'string' && colId.startsWith('c') ? Number(colId.slice(1)) : null;
          if(!Number.isInteger(col)){
            return false;
          }
          if(selectedHeaderColumns.size && selectedHeaderColumns.has(col)){
            return true;
          }
          if(selectedHeaderPhysicalRows.size){
            const physicalRow = Number(params?.data?.__rowIndex ?? params?.node?.data?.__rowIndex);
            const resolvedPhysicalRow = Number.isInteger(physicalRow) ? physicalRow : toPhysicalRowIndex(rowIndex);
            return Number.isInteger(resolvedPhysicalRow) && selectedHeaderPhysicalRows.has(resolvedPhysicalRow);
          }
          if(!activeSelection){
            return false;
          }
          return rowIndex >= activeSelection.from.row
            && rowIndex <= activeSelection.to.row
            && col >= activeSelection.from.col
            && col <= activeSelection.to.col;
        };
        existing['hot-selected-range-fill'] = params=>{
          const activeSelection = getEffectiveSelectionRange();
          if(selectedHeaderColumns.size || selectedHeaderPhysicalRows.size){
            return false;
          }
          if(!activeSelection){
            return false;
          }
          const rangeRows = activeSelection.to.row - activeSelection.from.row + 1;
          const rangeCols = activeSelection.to.col - activeSelection.from.col + 1;
          if(rangeRows <= 1 && rangeCols <= 1){
            return false;
          }
          const rowIndex = resolveVisualRowIndex(params);
          const colId = params?.column?.getColId?.() ?? params?.colDef?.colId;
          if(!Number.isInteger(rowIndex)){
            return false;
          }
          const col = typeof colId === 'string' && colId.startsWith('c') ? Number(colId.slice(1)) : null;
          if(!Number.isInteger(col)){
            return false;
          }
          const inRange = rowIndex >= activeSelection.from.row
            && rowIndex <= activeSelection.to.row
            && col >= activeSelection.from.col
            && col <= activeSelection.to.col;
          if(!inRange){
            return false;
          }
          const anchor = lastRange?.from;
          const anchorRow = Number(anchor?.row);
          const anchorCol = Number(anchor?.col);
          if(Number.isInteger(anchorRow) && Number.isInteger(anchorCol) && rowIndex === anchorRow && col === anchorCol){
            return false;
          }
          return true;
        };
        existing['hot-selected-anchor'] = params=>{
          const activeSelection = getEffectiveSelectionRange();
          if(selectedHeaderColumns.size || selectedHeaderPhysicalRows.size){
            return false;
          }
          if(!activeSelection){
            return false;
          }
          const rowIndex = resolveVisualRowIndex(params);
          const colId = params?.column?.getColId?.() ?? params?.colDef?.colId;
          if(!Number.isInteger(rowIndex)){
            return false;
          }
          const col = typeof colId === 'string' && colId.startsWith('c') ? Number(colId.slice(1)) : null;
          if(!Number.isInteger(col)){
            return false;
          }
          const inRange = rowIndex >= activeSelection.from.row
            && rowIndex <= activeSelection.to.row
            && col >= activeSelection.from.col
            && col <= activeSelection.to.col;
          if(!inRange){
            return false;
          }
          const anchor = lastRange?.from;
          const anchorRow = Number(anchor?.row);
          const anchorCol = Number(anchor?.col);
          if(Number.isInteger(anchorRow) && Number.isInteger(anchorCol)){
            return rowIndex === anchorRow && col === anchorCol;
          }
          return rowIndex === activeSelection.from.row && col === activeSelection.from.col;
        };
        existing['hot-fill-preview-cell'] = params=>{
          const activeSelection = getEffectiveSelectionRange();
          if(!normalizedFillPreviewRange){
            return false;
          }
          const rowIndex = resolveVisualRowIndex(params);
          const colId = params?.column?.getColId?.() ?? params?.colDef?.colId;
          if(!Number.isInteger(rowIndex)){
            return false;
          }
          const col = typeof colId === 'string' && colId.startsWith('c') ? Number(colId.slice(1)) : null;
          if(!Number.isInteger(col)){
            return false;
          }
          if(activeSelection
            && rowIndex >= activeSelection.from.row
            && rowIndex <= activeSelection.to.row
            && col >= activeSelection.from.col
            && col <= activeSelection.to.col){
            return false;
          }
          return rowIndex >= normalizedFillPreviewRange.from.row
            && rowIndex <= normalizedFillPreviewRange.to.row
            && col >= normalizedFillPreviewRange.from.col
            && col <= normalizedFillPreviewRange.to.col;
        };
        existing['hot-cell-excluded'] = params=>{
          const physicalRow = params?.data?.__rowIndex;
          if(!Number.isInteger(physicalRow) || physicalRow < 0){
            return false;
          }
          if(isPinnedOrHeaderRow(physicalRow)){
            return false;
          }
          const colId = params?.column?.getColId?.() ?? params?.colDef?.colId;
          const physicalCol = typeof colId === 'string' && colId.startsWith('c') ? Number(colId.slice(1)) : null;
          if(!Number.isInteger(physicalCol) || physicalCol < 0){
            return false;
          }
          const state = exclusionController.resolveCellState(physicalRow, physicalCol);
          return state.fromCell || state.fromRow || state.fromCol;
        };
        existing['hot-cell-excluded-row'] = params=>{
          const physicalRow = params?.data?.__rowIndex;
          if(!Number.isInteger(physicalRow) || physicalRow < 0){
            return false;
          }
          if(isPinnedOrHeaderRow(physicalRow)){
            return false;
          }
          const colId = params?.column?.getColId?.() ?? params?.colDef?.colId;
          const physicalCol = typeof colId === 'string' && colId.startsWith('c') ? Number(colId.slice(1)) : null;
          if(!Number.isInteger(physicalCol) || physicalCol < 0){
            return false;
          }
          return exclusionController.resolveCellState(physicalRow, physicalCol).fromRow;
        };
        existing['hot-cell-excluded-column'] = params=>{
          const physicalRow = params?.data?.__rowIndex;
          if(!Number.isInteger(physicalRow) || physicalRow < 0){
            return false;
          }
          if(isPinnedOrHeaderRow(physicalRow)){
            return false;
          }
          const colId = params?.column?.getColId?.() ?? params?.colDef?.colId;
          const physicalCol = typeof colId === 'string' && colId.startsWith('c') ? Number(colId.slice(1)) : null;
          if(!Number.isInteger(physicalCol) || physicalCol < 0){
            return false;
          }
          return exclusionController.resolveCellState(physicalRow, physicalCol).fromCol;
        };
        existing['hot-cell-excluded-cell'] = params=>{
          const physicalRow = params?.data?.__rowIndex;
          if(!Number.isInteger(physicalRow) || physicalRow < 0){
            return false;
          }
          if(isPinnedOrHeaderRow(physicalRow)){
            return false;
          }
          const colId = params?.column?.getColId?.() ?? params?.colDef?.colId;
          const physicalCol = typeof colId === 'string' && colId.startsWith('c') ? Number(colId.slice(1)) : null;
          if(!Number.isInteger(physicalCol) || physicalCol < 0){
            return false;
          }
          return exclusionController.resolveCellState(physicalRow, physicalCol).fromCell;
        };
        colDef.cellClassRules = existing;
        return colDef;
      });
      const rowHeaderCol = buildRowHeaderColDef();
      const withNested = applyNestedHeadersToDefs(enhancedDataColumnDefs);
      return rowHeaderCol ? [rowHeaderCol, ...withNested] : withNested;
    };
    if(formulaEvaluationState.enabled){
      syncFormulaModelActivityFromMatrix('initial');
    }
    let columnDefs = buildColumnDefs();

    const colIdToIndex = (id)=>{
      if(id === '__rowHeader'){
        return 0;
      }
      if(typeof id === 'string' && id.startsWith('c')){
        const num = Number(id.slice(1));
        return Number.isFinite(num) ? num : 0;
      }
      return 0;
    };

    const toPhysicalRowIndex = (visualRow)=>{
      const row = Number(visualRow);
      if(!Number.isInteger(row) || row < 0){
        return null;
      }
      if(usePinnedRows && row < pinRowCount){
        return row < dataHandle.current.length ? row : null;
      }
      const api = instance?.gridApi;
      if(api && typeof api.getDisplayedRowAtIndex === 'function'){
        try{
          const bodyRow = usePinnedRows ? row - pinRowCount : row;
          const node = api.getDisplayedRowAtIndex(bodyRow);
          const physical = node?.data?.__rowIndex;
          if(Number.isInteger(physical) && physical >= 0){
            return physical;
          }
        }catch(err){
          // ignore mapping failures
        }
      }
      if(Array.isArray(fallbackDisplayedPhysicalRows)){
        const physical = fallbackDisplayedPhysicalRows[row];
        return Number.isInteger(physical) && physical >= 0 ? physical : null;
      }
      return row;
    };

    const toVisualRowIndex = (physicalRow)=>{
      const row = Number(physicalRow);
      if(!Number.isInteger(row) || row < 0){
        return null;
      }
      if(usePinnedRows && row < pinRowCount){
        return row < dataHandle.current.length ? row : null;
      }
      const api = instance?.gridApi;
      if(api && typeof api.getDisplayedRowCount === 'function' && typeof api.getDisplayedRowAtIndex === 'function'){
        try{
          const displayedCount = api.getDisplayedRowCount();
          for(let visualRow = 0; visualRow < displayedCount; visualRow += 1){
            const node = api.getDisplayedRowAtIndex(visualRow);
            if(Number(node?.data?.__rowIndex) === row){
              return visualRow + (usePinnedRows ? pinRowCount : 0);
            }
          }
          return null;
        }catch(err){
          // Fall through to the local filtered-row projection.
        }
      }
      if(Array.isArray(fallbackDisplayedPhysicalRows)){
        const visualRow = fallbackDisplayedPhysicalRows.indexOf(row);
        return visualRow >= 0 ? visualRow : null;
      }
      return row < dataHandle.current.length ? row : null;
    };

    const toPhysicalColIndex = (visualCol)=>{
      const col = Number(visualCol);
      if(!Number.isInteger(col) || col < 0){
        return null;
      }
      return col;
    };
    const syncFormulaModelForVisualChanges = (changesForHook, reason)=>{
      if(!formulaEvaluationState.enabled){
        return;
      }
      const list = Array.isArray(changesForHook) ? changesForHook : [];
      if(!list.length){
        return;
      }
      if(!formulaEvaluationState.active){
        const introducesFormula = list.some(entry => Array.isArray(entry) && entry.length >= 4 && isFormulaLikeValue(entry[3]));
        if(!introducesFormula){
          return;
        }
        formulaEvaluationState.active = true;
        formulaEvaluationState.dirty = true;
      }
      const model = ensureFormulaModelCurrent(reason || 'sync-visual-changes');
      if(!model){
        return;
      }
      const updates = [];
      for(let i = 0; i < list.length; i += 1){
        const entry = list[i];
        if(!Array.isArray(entry) || entry.length < 4){
          continue;
        }
        const visualRow = Number(entry[0]);
        const visualCol = Number(entry[1]);
        if(!Number.isInteger(visualRow) || visualRow < 0 || !Number.isInteger(visualCol) || visualCol < 0){
          continue;
        }
        const physicalRow = toPhysicalRowIndex(visualRow);
        const physicalCol = toPhysicalColIndex(visualCol);
        if(!Number.isInteger(physicalRow) || physicalRow < 0 || !Number.isInteger(physicalCol) || physicalCol < 0){
          continue;
        }
        updates.push({ row: physicalRow, col: physicalCol, value: entry[3] });
      }
      if(updates.length === 0){
        return;
      }
      try{
        if(typeof model.setCellsRaw === 'function'){
          model.setCellsRaw(updates);
        }else{
          for(let i = 0; i < updates.length; i += 1){
            const update = updates[i];
            model.setCellRaw(update.row, update.col, update.value);
          }
        }
      }catch(err){
        markFormulaModelDirty(reason || 'sync-visual-changes-error');
        return;
      }
      formulaEvaluationState.dirty = false;
      formulaEvaluationState.active = typeof model.hasFormulas === 'function'
        ? model.hasFormulas()
        : true;
      logFormulaEvaluationDebug('Debug: Shared.hot formula model synchronized from visual changes', {
        debugLabel,
        reason: reason || 'sync-visual-changes',
        synchronized: updates.length,
        batched: typeof model.setCellsRaw === 'function'
      });
    };

    const resolveSelectedColumnSpanForHeader = (colIdx)=>{
      const idx = Number(colIdx);
      if(!Number.isInteger(idx) || idx < 0){
        return { start: 0, count: 0 };
      }
      const headerSelection = resolveHeaderColumnSelectionInfo(idx);
      if(headerSelection.count){
        if(headerSelection.contiguous){
          return { start: headerSelection.start, count: headerSelection.count };
        }
        return { start: idx, count: 1 };
      }
      const normalized = getEffectiveSelectionRange();
      const lastRow = Math.max(0, getVisualRowCount() - 1);
      const isFullColumnSelection = normalized
        && normalized.from.row === 0
        && normalized.to.row === lastRow
        && idx >= normalized.from.col
        && idx <= normalized.to.col;
      if(isFullColumnSelection){
        const start = normalized.from.col;
        const count = normalized.to.col - normalized.from.col + 1;
        return { start, count };
      }
      return { start: idx, count: 1 };
    };

    const resolveSelectedRowSpanForHeader = (rowIdx)=>{
      const idx = Number(rowIdx);
      if(!Number.isInteger(idx) || idx < 0){
        return { start: 0, count: 0 };
      }
      const normalized = getEffectiveSelectionRange();
      const isFullRowSelection = normalized
        && normalized.from.col === 0
        && normalized.to.col === Math.max(0, colCount - 1)
        && idx >= normalized.from.row
        && idx <= normalized.to.row;
      if(isFullRowSelection){
        const start = normalized.from.row;
        const count = normalized.to.row - normalized.from.row + 1;
        return { start, count };
      }
      return { start: idx, count: 1 };
    };

    const getVisualRowCount = ()=>{
      const api = instance?.gridApi;
      if(api && typeof api.getDisplayedRowCount === 'function'){
        try{
          const count = api.getDisplayedRowCount();
          return Number.isInteger(count) && count >= 0
            ? count + (usePinnedRows ? Math.min(pinRowCount, dataHandle.current.length) : 0)
            : dataHandle.current.length;
        }catch(err){
          // ignore
        }
      }
      if(Array.isArray(fallbackDisplayedPhysicalRows)){
        return fallbackDisplayedPhysicalRows.length;
      }
      return dataHandle.current.length;
    };
    const commitApiSelectionRange = (api, range, hookCoordinates)=>{
      const normalized = normalizeRange(range);
      if(!api || !normalized || shouldIgnoreApiSelectionRange(normalized)){
        return false;
      }
      // The adapter owns the visible cell selection. AG Grid focus/range events
      // are projections that must be committed back into that one selection
      // state before the custom selection chrome is redrawn.
      clearSelectedHeaderColumns();
      clearSelectedHeaderRows();
      clearPasteDrivenSelectionState();
      setLastRange(normalized);
      renderAg(api);
      fireHook('afterSelectionEnd', ...hookCoordinates);
      return true;
    };

    const updateSelectionFromApi = (api)=>{
      if(!api || pendingSelectionReassertRange || selectionRangeOverride){
        return false;
      }
      if(hasEnterprise && typeof api.getCellRanges === 'function'){
        try{
          const ranges = api.getCellRanges();
          if(Array.isArray(ranges) && ranges.length){
            const range = ranges[ranges.length - 1];
            const startRawRow = range.startRow?.rowIndex ?? 0;
            const endRawRow = range.endRow?.rowIndex ?? startRawRow;
            const startRow = usePinnedRows && !range.startRow?.rowPinned ? startRawRow + pinRowCount : startRawRow;
            const endRow = usePinnedRows && !range.endRow?.rowPinned ? endRawRow + pinRowCount : endRawRow;
            const startColId = range.startColumn?.getColId?.() ?? range.columns?.[0]?.getColId?.();
            const endColId = range.endColumn?.getColId?.() ?? startColId;
            const startCol = colIdToIndex(startColId);
            const endCol = colIdToIndex(endColId);
            if(commitApiSelectionRange(api, {
              from: { row: startRow, col: startCol },
              to: { row: endRow, col: endCol }
            }, [startRow, startCol, endRow, endCol])){
              return true;
            }
          }
        }catch(err){
          hotDebug('Debug: ag selection range not available', err);
        }
      }
      if(typeof api.getFocusedCell !== 'function'){
        return false;
      }
      try{
        const focused = api.getFocusedCell();
        if(!focused || !Number.isInteger(focused.rowIndex)){
          return false;
        }
        const row = usePinnedRows && !focused.rowPinned
          ? focused.rowIndex + pinRowCount
          : focused.rowIndex;
        const col = colIdToIndex(focused.column?.getColId?.());
        return commitApiSelectionRange(
          api,
          { from: { row, col }, to: { row, col } },
          [row, col, row, col]
        );
      }catch(err){
        hotDebug('Debug: ag focused cell not available', err);
      }
      return false;
    };

    const updateSelectionFromFocusedCellEvent = (params)=>{
      if(pendingSelectionReassertRange || selectionRangeOverride){
        return false;
      }
      const api = params?.api || instance?.gridApi || null;
      const row = resolveVisualRowIndex(params);
      const colId = params?.column?.getColId?.() ?? params?.colId ?? null;
      if(!api || !Number.isInteger(row) || row < 0 || typeof colId !== 'string' || !colId.startsWith('c')){
        return false;
      }
      const col = Number(colId.slice(1));
      if(!Number.isInteger(col) || col < 0){
        return false;
      }
      const nextRange = { from: { row, col }, to: { row, col } };
      if(areNormalizedRangesEqual(getEffectiveSelectionRange(), nextRange)){
        return false;
      }
      return commitApiSelectionRange(
        api,
        nextRange,
        [row, col, row, col]
      );
    };

    const resolveViewport = ()=>{
      if(!container || typeof container.querySelector !== 'function'){
        return null;
      }
      return container.querySelector('.ag-body-viewport');
    };

    const scrollViewportToTop = ()=>{
      const viewport = resolveViewport();
      if(!viewport){
        return;
      }
      try{
        viewport.scrollTop = 0;
        viewport.scrollLeft = 0;
        setAgHorizontalScrollAuthorityLeft(0, 'scroll-top');
      }catch(err){
        // best effort
      }
    };

    const captureViewportScroll = ()=>{
      const viewport = resolveViewport();
      if(!viewport){
        return null;
      }
      return {
        top: viewport.scrollTop,
        left: getAgHorizontalScrollAuthority()?.scrollLeft || 0,
        scrollHeight: viewport.scrollHeight,
        clientHeight: viewport.clientHeight,
        capturedAt: Date.now()
      };
    };

    let pendingViewportRestore = null;
    let insideLoadDataMatrix = false;
    const restoreViewportScroll = ()=>{
      if(!pendingViewportRestore){
        return;
      }
      const snapshot = pendingViewportRestore;
      pendingViewportRestore = null;
      const viewport = resolveViewport();
      if(!viewport){
        return;
      }
      const doc = viewport.ownerDocument || document;
      const win = doc.defaultView || global;
      const rafLocal = typeof win?.requestAnimationFrame === 'function'
        ? win.requestAnimationFrame.bind(win)
        : (fn)=>win.setTimeout(fn, 16);
      rafLocal(()=>{
        const prevHeight = snapshot.scrollHeight || 0;
        const newHeight = viewport.scrollHeight || prevHeight;
        const deltaHeight = newHeight - prevHeight;
        const prevTop = snapshot.top || 0;
        const prevClient = snapshot.clientHeight || viewport.clientHeight || 0;
        const prevRemaining = Math.max(0, (prevHeight - prevClient) - prevTop);
        const nearBottom = prevRemaining <= (autoGrowthConfig.rowThresholdPx * 2);
        let targetTop;
        if(nearBottom){
          targetTop = Math.max(0, newHeight - viewport.clientHeight);
        }else{
          targetTop = Math.max(0, prevTop + deltaHeight);
        }
        viewport.scrollTop = targetTop;
        setAgHorizontalScrollAuthorityLeft(snapshot.left || 0, 'restore');
      });
    };

    const autoGrowthDefaults = {
      enabled: true,
      rowThresholdPx: 200,
      colThresholdPx: 200,
      rowBatchSize: 50,
      colBatchSize: 30,
      colBufferSize: 30,
      rowCap: Math.max(rowCount, 50000),
      colCap: Infinity,
      selectionThreshold: 2,
      scrollIdleDelayMs: 180
    };
    const autoGrowthConfig = Object.assign({}, autoGrowthDefaults, overrides?.autoGrowth || {});
    autoGrowthConfig.rowBatchSize = Math.max(1, autoGrowthConfig.rowBatchSize | 0);
    autoGrowthConfig.colBatchSize = Math.max(1, autoGrowthConfig.colBatchSize | 0);
    autoGrowthConfig.colBufferSize = Math.max(0, autoGrowthConfig.colBufferSize | 0);
    autoGrowthConfig.rowCap = Math.max(rowCount, autoGrowthConfig.rowCap | 0 || rowCount);
    const configuredColCap = Number(autoGrowthConfig.colCap);
    autoGrowthConfig.colCap = Number.isFinite(configuredColCap)
      ? Math.max(colCount, Math.trunc(configuredColCap))
      : Infinity;
    autoGrowthConfig.selectionThreshold = Math.max(0, autoGrowthConfig.selectionThreshold | 0);

    const isAutomaticCapacityGrowth = (source)=>source === 'autoGrow';

    const autoGrowthState = {
      autoGrowTimerId: null,
      columnGrowFrameId: null,
      preserveRestoredColumns: false
    };
    const autoGrowthWindow = container.ownerDocument.defaultView;
    cleanupFns.push(()=>{
      if(autoGrowthState.columnGrowFrameId != null){
        autoGrowthWindow.cancelAnimationFrame(autoGrowthState.columnGrowFrameId);
        autoGrowthState.columnGrowFrameId = null;
      }
      if(autoGrowthState.autoGrowTimerId != null){
        autoGrowthWindow.clearTimeout(autoGrowthState.autoGrowTimerId);
        autoGrowthState.autoGrowTimerId = null;
      }
    });

    const setSummaryEditor = (schema, matrix) => {
      summaryEditor = Shared.summaryData.createEditorModel(schema,matrix);
      colHeadersSetting = summaryEditor.colHeaders.slice();
      nestedHeadersSetting = summaryEditor.nestedHeaders;
      columnGroupsSetting = summaryEditor.columnGroups;
      summaryHeaderRevision = -1;
      if(summaryEditor.rowLabels) rowHeaderWidth = estimateStatisticRowHeaderWidth();
    };
    const growSummaryColumns = targetWidth => {
      if(!summaryEditor || targetWidth <= colCount) return false;
      const capacity = Shared.summaryData.editorCapacity(summaryEditor.schema, getPublicMatrix(), targetWidth);
      setSummaryEditor(capacity.schema, capacity.matrix);
      colCount = capacity.matrix[0].length;
      ensureDims(dataHandle.current, dataHandle.current.length, colCount);
      markCapacityChange('summary-column-capacity');
      colHeaders = resolveColHeaders(colCount);
      rebuildColumns(instance.gridApi);
      renderAg(instance.gridApi);
      return true;
    };

    const hasActiveGridCellEditor = ()=>!!instance?.gridApi?.getEditingCells?.()?.length;

    const shouldGrowRows = reason=>{
      if(hasActiveGridCellEditor() || pasteRenderSuppressed || undoLockDepth > 0) return false;
      if((summaryEditor && (['column','grouped'].includes(summaryEditor.schema.layout)
        || Shared.linkedDatasets?.isSummaryProjection?.(global.Main?.session?.getLinkedSourceProjection?.(instance))))
        || instance?.__dataViewsReadOnly === true) return false;
      if(!autoGrowthConfig.enabled){
        return false;
      }
      const totalRows = dataHandle.current.length;
      if(totalRows >= autoGrowthConfig.rowCap){
        return false;
      }
      const selection = getEffectiveSelectionRange();
      let nearSelection = false;
      if(selection && Number.isInteger(selection.to?.row)){
        nearSelection = (totalRows - 1 - selection.to.row) <= autoGrowthConfig.selectionThreshold;
      }
      let nearScroll = false;
      const viewport = resolveViewport();
      if(viewport && reason !== 'focus' && reason !== 'selection'){
        const remaining = viewport.scrollHeight - (viewport.scrollTop + viewport.clientHeight);
        nearScroll = remaining <= autoGrowthConfig.rowThresholdPx;
      }
      return nearSelection || nearScroll;
    };

    const resolveHorizontalGrowthViewport = ()=>{
      if(!container || typeof container.querySelector !== 'function'){
        return null;
      }
      const scrollbar = getAgHorizontalScrollAuthority();
      // AG Grid hides the scrollbar when the columns fit. The body viewport
      // still has a measurable width and can request more spare columns.
      return scrollbar?.clientWidth > 0
        ? scrollbar
        : container.querySelector('.ag-body-viewport .ag-center-cols-viewport');
    };

    // A saved editor extent is authoritative until this editor receives
    // fresh user input. Grid focus, resize and scroll notifications emitted
    // by hydration are presentation effects, not a request for new columns.
    // The policy belongs to this editor instance, not the active tab globally.
    const canAutoGrowColumns = ()=>!autoGrowthState.preserveRestoredColumns
      && readRestoringEditorColumnCapacity() === null;

    const shouldGrowCols = reason=>{
      if(hasActiveGridCellEditor() || pasteRenderSuppressed || undoLockDepth > 0) return false;
      if(!canAutoGrowColumns() || instance?.__dataViewsReadOnly === true) return false;
      if(!autoGrowthConfig.enabled){
        return false;
      }
      // A mapped source table has a fixed set of dataset columns. Merely
      // selecting or scrolling the grid must not alter that source schema.
      if(global.Main?.session?.getLinkedSourceProjection?.(instance)){
        return false;
      }
      if(colCount >= autoGrowthConfig.colCap){
        return false;
      }
      const selection = getEffectiveSelectionRange();
      let nearSelection = false;
      if(selection && Number.isInteger(selection.to?.col)){
        nearSelection = (colCount - 1 - selection.to.col) <= autoGrowthConfig.selectionThreshold;
      }
      let nearScroll = false;
      const viewport = resolveHorizontalGrowthViewport();
      // Focus/selection can be projected by the grid without any viewport
      // navigation (including when starting or stopping cell editing).
      // Only a selection approaching the physical edge demands capacity here.
      if(viewport && viewport.clientWidth > 0 && reason !== 'focus' && reason !== 'selection'){
        const bufferSize = autoGrowthConfig.colBufferSize;
        let bufferWidth = bufferSize * fixedDataColWidth;
        const columns = instance.gridApi?.getDisplayedCenterColumns?.();
        if(bufferSize > 0 && Array.isArray(columns)){
          const tail = columns.slice(-bufferSize);
          bufferWidth = tail.reduce((sum, column)=>sum + column.getActualWidth(), 0)
            + Math.max(0, bufferSize - tail.length) * fixedDataColWidth;
        }
        const remaining = viewport.scrollWidth - (viewport.scrollLeft + viewport.clientWidth);
        nearScroll = remaining <= Math.max(autoGrowthConfig.colThresholdPx, bufferWidth);
      }
      return nearSelection || nearScroll;
    };

    const maybeGrowRows = (reason)=>{
      if(!shouldGrowRows(reason)){
        return;
      }
      const pasteTrace = getPasteTrace(instance);
      if(pasteTrace){
        markPasteTrace(pasteTrace, 'ag-row-growth-start', {
          reason,
          rowsBefore: dataHandle.current.length,
          ...getPasteTraceGridSnapshot(instance)
        });
      }
      const prevScroll = captureViewportScroll();
      const totalRows = dataHandle.current.length;
      const amount = Math.min(autoGrowthConfig.rowBatchSize, autoGrowthConfig.rowCap - totalRows);
      if(amount <= 0){
        return;
      }
      appendRows(amount);
      if(prevScroll){
        pendingViewportRestore = prevScroll;
      }
      if(pasteTrace){
        markPasteTrace(pasteTrace, 'ag-row-growth-end', {
          reason,
          rowsAfter: dataHandle.current.length,
          ...getPasteTraceGridSnapshot(instance)
        });
      }
    };

    const maybeGrowCols = (reason)=>{
      if(!shouldGrowCols(reason)){
        return false;
      }
      const pasteTrace = getPasteTrace(instance);
      if(pasteTrace){
        markPasteTrace(pasteTrace, 'ag-column-growth-start', {
          reason,
          colsBefore: colCount,
          ...getPasteTraceGridSnapshot(instance)
        });
      }
      const insertAt = Math.max(0, colCount - 1);
      const amount = Math.min(autoGrowthConfig.colBatchSize, autoGrowthConfig.colCap - colCount);
      if(amount <= 0){
        return false;
      }
      // Appending leaves existing columns in place. Let AG Grid retain the
      // live horizontal position instead of restoring an older snapshot.
      if(summaryEditor) growSummaryColumns(colCount + amount);
      else instance.alter('insert_col_end', insertAt, amount, 'autoGrow');
      if(pasteTrace){
        markPasteTrace(pasteTrace, 'ag-column-growth-end', {
          reason,
          colsAfter: colCount,
          amount,
          ...getPasteTraceGridSnapshot(instance)
        });
      }
      return true;
    };

    const scheduleColumnGrowthCheck = (reason = 'scroll')=>{
      if(autoGrowthState.columnGrowFrameId != null || !autoGrowthConfig.enabled || colCount >= autoGrowthConfig.colCap
        || !canAutoGrowColumns()){
        return;
      }
      const pasteTrace = getPasteTrace(instance);
      if(pasteTrace){
        markPasteTrace(pasteTrace, 'ag-column-growth-raf-requested', {
          cols: colCount,
          ...getPasteTraceGridSnapshot(instance)
        });
      }
      autoGrowthState.columnGrowFrameId = autoGrowthWindow.requestAnimationFrame(()=>{
        autoGrowthState.columnGrowFrameId = null;
        const ownerTabId = hotNS.resolveTableTabId({ hotInstance: instance, container, allowMissingOwner: true });
        if(instance.__destroyed || !isConnectedNode(container)
          || (ownerTabId && ownerTabId !== normalizeOwnerTabId(resolveActiveTabId()))
          || !resolveHorizontalGrowthViewport()?.clientWidth
          || !canAutoGrowColumns()){
          return;
        }
        const rafTrace = getPasteTrace(instance);
        if(rafTrace){
          markPasteTrace(rafTrace, 'ag-column-growth-raf-start', {
            cols: colCount,
            ...getPasteTraceGridSnapshot(instance)
          });
        }
        if(maybeGrowCols(reason) && autoGrowthConfig.colBufferSize > 0){
          // Recheck after layout so even a wide viewport starts with a full
          // buffer, without rebuilding columns repeatedly in one frame.
          scheduleColumnGrowthCheck(reason);
        }
        if(rafTrace){
          markPasteTrace(rafTrace, 'ag-column-growth-raf-end', {
            cols: colCount,
            ...getPasteTraceGridSnapshot(instance)
          });
        }
      });
    };

    // Only navigation releases restored horizontal capacity. Source editing
    // keystrokes and paste are not navigation: a refused source edit must
    // not grow the editor through a subsequent vendor focus callback.
    const resumeColumnGrowthOnInput = event =>{
      if(!event.isTrusted || !autoGrowthState.preserveRestoredColumns
        || readRestoringEditorColumnCapacity() !== null || hasActiveGridCellEditor()) return;
      const ownerTabId = hotNS.resolveTableTabId({ hotInstance: instance, container, allowMissingOwner: true });
      if(ownerTabId && ownerTabId !== normalizeOwnerTabId(resolveActiveTabId())) return;
      autoGrowthState.preserveRestoredColumns = false;
      scheduleColumnGrowthCheck('user-input');
    };
    const columnGrowthInputEvents = ['pointerdown', 'keydown', 'wheel'];
    for(const eventName of columnGrowthInputEvents){
      container.addEventListener(eventName, resumeColumnGrowthOnInput, { capture: true, passive: true });
    }
    autoGrowthWindow.addEventListener('resize', resumeColumnGrowthOnInput);
    cleanupFns.push(()=>{
      for(const eventName of columnGrowthInputEvents){
        container.removeEventListener(eventName, resumeColumnGrowthOnInput, true);
      }
      autoGrowthWindow.removeEventListener('resize', resumeColumnGrowthOnInput);
    });

    const scheduleRowGrowthCheck = (reason)=>{
      if(autoGrowthState.autoGrowTimerId != null){
        autoGrowthWindow.clearTimeout(autoGrowthState.autoGrowTimerId);
      }
      const delay = Math.max(50, Number(autoGrowthConfig.scrollIdleDelayMs) || 180);
      autoGrowthState.autoGrowTimerId = autoGrowthWindow.setTimeout(()=>{
        autoGrowthState.autoGrowTimerId = null;
        maybeGrowRows(reason || 'scroll');
      }, delay);
    };

    const captureExclusionState = ()=>exclusionController.exportState();
    const recordExclusionUndo = (label, prevState, nextState)=>{
      const before = prevState || captureExclusionState();
      const after = nextState || captureExclusionState();
      if(JSON.stringify(before) === JSON.stringify(after)){
        return;
      }
      recordEditorCommand(label || `table:${debugLabel}:exclusion`, { kind: 'exclusions', before, after });
    };

    const applyExclusionChange = (label, fn)=>{
      const prev = captureExclusionState();
      if(fn() === false) return false;
      const next = captureExclusionState();
      recordExclusionUndo(label, prev, next);
      return true;
    };
    const captureFilterState = ()=>cloneFilterState(exportActiveFilterState());
    const applyCapturedFilterState = (state, reason, options = {})=>{
      const normalized = cloneFilterState(state);
      const previous = captureFilterState();
      if(areFilterStatesEqual(previous, normalized)){
        return previous;
      }
      activeColumnFilters = new Map(Object.entries(normalized.columns || {}));
      notifyColumnFiltersChanged(reason || 'filter-change', {
        schedule: options.schedule !== false
      });
      return captureFilterState();
    };
    const recordFilterUndo = (label, prevState, nextState)=>{
      const before = cloneFilterState(prevState || captureFilterState());
      const after = cloneFilterState(nextState || captureFilterState());
      if(undoLockDepth > 0 || areFilterStatesEqual(before, after)){
        return false;
      }
      recordEditorCommand(label || `table:${debugLabel}:filter`, { kind: 'filters', before, after });
      return true;
    };

    let batchDepth = 0;
    let pendingRender = false;
    let pendingRebuildColumns = false;
    let pendingSyncRowData = false;
    let pendingSchedulePayload = null;
    let pasteTransaction = null;
    let pasteRenderSuppressed = false;

    const beginPasteTransaction = (source = 'paste')=>{
      const normalizedSource = String(source || 'paste');
      let pasteTrace = getPasteTrace(instance);
      if(!pasteTrace && normalizedSource === 'paste'){
        pasteTrace = beginPasteTrace(instance, { source: normalizedSource });
      }
      if(pasteTrace){
        markPasteTrace(pasteTrace, 'paste-transaction-start', {
          source: normalizedSource,
          rowsBefore: Array.isArray(dataHandle.current) ? dataHandle.current.length : null,
          colsBefore: colCount
        });
      }
      const preparedEditor = createCellProjection(normalizedSource);
      const refused = !preparedEditor && requiresLinkedCellPreparation(normalizedSource);
      if(!preparedEditor && !refused) interruptOwnerProjectionTransactionForUserMutation({
        tabId: instance?.__workspaceTabId || instance?.__graphitixTabId || resolveUndoTabId()
      }, {
        reason: 'table-paste-start',
        source
      });
      pasteTransaction = {
        source: normalizedSource,
        preparedEditor,
        refused: !!refused,
        visualChanges: [],
        physicalChanges: [],
        affectsAnalysis: false,
        compactHistoryEligible: false,
        compactPatch: null
      };
      pasteRenderSuppressed = true;
      return pasteTransaction;
    };

    const appendPasteChanges = (visualChanges, physicalChanges)=>{
      const transaction = pasteTransaction;
      const visual = Array.isArray(visualChanges) ? visualChanges : [];
      const physical = Array.isArray(physicalChanges) ? physicalChanges : [];
      visual.forEach(change=>{
        if(!Array.isArray(change) || change.length < 4){
          return;
        }
        const visualRow = Number(change[0]);
        const visualCol = Number(change[1]);
        if(!Number.isInteger(visualRow) || visualRow < 0 || !Number.isInteger(visualCol) || visualCol < 0){
          return;
        }
        transaction.visualChanges.push([visualRow, visualCol, change[2], change[3]]);
        transaction.affectsAnalysis = transaction.affectsAnalysis || visualChangeAffectsAnalysis(change);
      });
      if(transaction.compactPatch){
        return transaction;
      }
      physical.forEach(change=>{
        const physicalRow = Number(change?.row);
        const physicalCol = Number(change?.col);
        if(!Number.isInteger(physicalRow) || physicalRow < 0 || !Number.isInteger(physicalCol) || physicalCol < 0){
          return;
        }
        transaction.physicalChanges.push({
          row: physicalRow,
          col: physicalCol,
          prev: change.prev,
          next: change.next,
          rowLengthBefore:change.rowLengthBefore,
          rowLengthAfter:change.rowLengthAfter
        });
      });
      return transaction;
    };

    const applyBulkPasteReplacement = (selection, block, transaction)=>{
      if(summaryEditor || !transaction || !Array.isArray(block) || !block.length
        || !Array.isArray(block[0]) || !block[0].length
        || selection?.from?.row !== 0 || selection?.from?.col !== 0
        || global.Main?.session?.getLinkedSourceProjection?.(instance)){
        return false;
      }
      const dataRows = block.length;
      const dataCols = block[0].length;
      if(dataRows * dataCols < COMPACT_PASTE_HISTORY_CELL_THRESHOLD
        || dataRows < dataHandle.current.length){
        return false;
      }
      const physicalRows = Array.from({ length: dataRows }, (_, index)=>toPhysicalRowIndex(index));
      const physicalCols = Array.from({ length: dataCols }, (_, index)=>toPhysicalColIndex(index));
      if(!physicalRows.every((row, index)=>row === index)
        || !physicalCols.every((col, index)=>col === index)){
        return false;
      }

      const previousDataRows = dataHandle.current.length;
      const previousColCount = colCount;
      const targetRows = Math.max(previousDataRows, rowCount, dataRows);
      const targetCols = Math.max(minimumInputColumns, previousColCount, dataCols);
      const oldRows = block.map((row, rowIndex)=>{
        const sourceRow = dataHandle.current[rowIndex] || [];
        return row.map((_, colIndex)=>sourceRow[colIndex] ?? '');
      });
      const newRows = block.map(row=>row.slice());
      let changedCells = 0;
      transaction.payloadChanges = [];
      for(let rowIndex = 0; rowIndex < dataRows; rowIndex += 1){
        for(let colIndex = 0; colIndex < dataCols; colIndex += 1){
          if(!valuesMatchForChange(oldRows[rowIndex][colIndex], newRows[rowIndex][colIndex])){
            changedCells += 1;
            transaction.payloadChanges.push({
              row: rowIndex,
              col: colIndex,
              value: newRows[rowIndex][colIndex]
            });
          }
        }
      }

      transaction.bulkReplace = true;
      transaction.compactPatch = {
        axesBefore: captureSourceHistoryGeometry(instance),
        startRow: 0,
        startCol: 0,
        oldRows,
        newRows,
        previousDataRows,
        nextDataRows: targetRows,
        previousColCount,
        nextColCount: targetCols,
        previousRowSetting: rowCount,
        nextRowSetting: targetRows,
        selectionBefore: transaction.compactSelectionBefore || null,
        selectionAfter: transaction.compactSelectionAfter || null,
        changedCells
      };
      if(transaction.preparedEditor){
        // A clipboard rectangle is an edit, not a source replacement. Keep
        // the bulk fast path without materializing untouched spare cells.
        const editor = transaction.preparedEditor;
        editor.ensureCapacity(targetRows,targetCols);
        for(const {row,col,value} of transaction.payloadChanges) editor.write(row,col,value);
        editor.replace(editor.matrix,targetRows,targetCols);
        return true;
      }
      const hasExistingDataOutsidePaste = dataHandle.current.some((sourceRow, rowIndex)=>{
        if(rowIndex >= dataRows || !Array.isArray(sourceRow)){
          return false;
        }
        for(let colIndex = dataCols; colIndex < sourceRow.length; colIndex += 1){
          if(String(sourceRow[colIndex] ?? '').trim() !== ''){
            return true;
          }
        }
        return false;
      });
      const canUseSharedImportPath = typeof Shared.tableImport?.processRows === 'function'
        && !hasExistingDataOutsidePaste
        && block.every(row => row.some(cell => String(cell ?? '').trim() !== ''));
      if(canUseSharedImportPath){
        const result = Shared.tableImport.processRows(block, instance, {
          debugLabel: `${debugLabel}.clipboard`,
          startRow: 0,
          startCol: 0,
          // This is part of an AG Grid paste transaction. Its compact history
          // step and owner-payload publication happen at paste completion.
          recordUndo: false,
          scheduleDraw: () => {}
        });
        transaction.compactPatch.nextDataRows = Number.isInteger(result?.rows) ? result.rows : targetRows;
        transaction.compactPatch.nextColCount = Number.isInteger(result?.cols) ? result.cols : targetCols;
        transaction.compactPatch.nextRowSetting = transaction.compactPatch.nextDataRows;
      }else{
        const replacement = new Array(targetRows);
        for(let rowIndex = 0; rowIndex < targetRows; rowIndex += 1){
          const sourceRow = Array.isArray(dataHandle.current[rowIndex])
            ? dataHandle.current[rowIndex]
            : [];
          const nextRow = new Array(targetCols).fill('');
          for(let colIndex = 0; colIndex < Math.min(sourceRow.length, targetCols); colIndex += 1){
            nextRow[colIndex] = sourceRow[colIndex] ?? '';
          }
          if(rowIndex < dataRows){
            const pastedRow = Array.isArray(block[rowIndex]) ? block[rowIndex] : [];
            for(let colIndex = 0; colIndex < Math.min(pastedRow.length, targetCols); colIndex += 1){
              nextRow[colIndex] = pastedRow[colIndex] ?? '';
            }
          }
          replacement[rowIndex] = nextRow;
        }
        instance.updateSettings({
          data: replacement,
          minRows: targetRows,
          minCols: targetCols,
          trimData: false,
          suppressSchedule: true
        });
      }
      return true;
    };

    const completePasteTransaction = (event = null, move = null)=>{
      const transaction = pasteTransaction;
      pasteTransaction = null;
      if(!transaction){
        return [];
      }
      const pasteTrace = getPasteTrace(instance);
      if(transaction.refused){
        if(pasteTrace) finishPasteTrace(pasteTrace,'trace-aborted',{reason:'source-cell-refused'});
        return false;
      }
      const preparedEditor = transaction.preparedEditor;
      const patch = transaction.compactPatch;
      const policy = {captureCellHistory:!patch || !!preparedEditor,clipboardCut:move?.linkedCut};
      if(preparedEditor && patch){
        policy.compactRange = {startRow:patch.startRow,startCol:patch.startCol,
          rowCount:patch.newRows.length,columnCount:patch.newRows[0].length};
        patch.nextDataRows = preparedEditor.matrix.length;
        patch.nextColCount = preparedEditor.cols;
        patch.nextRowSetting = preparedEditor.rowSetting;
      }
      const changes = transaction.visualChanges;
      const physicalChanges = transaction.compactPatch && !transaction.bulkReplace
        ? buildPhysicalChangeListFromVisualChanges(changes)
        : transaction.physicalChanges;
      const changedCellCount = physicalChanges.length
        || Number(transaction.compactPatch?.changedCells)
        || 0;
      if(preparedEditor){
        const previousRows = dataHandle.current.length, previousCols = colCount;
        preparedEditor.afterPublish = ()=>{
          markDataRevision('paste');
          if(transaction.bulkReplace) markFormulaModelDirty('paste');
          else syncFormulaModelForVisualChanges(changes,'paste');
          if(data.length !== previousRows) syncAppendedRowData(instance.gridApi,previousRows);
          if(colCount !== previousCols){
            colHeaders = resolveColHeaders(colCount);
            rebuildColumns(instance.gridApi);
          }
        };
      }
      let accepted;
      if(transaction.bulkReplace){
        if(pasteTrace){
          markPasteTrace(pasteTrace, 'payload-sync-start', {
            changedCells: changedCellCount,
            affectsAnalysis: true,
            mode: 'bulk-replace'
          });
        }
        accepted = syncActiveTabPayloadDataChanges(transaction.payloadChanges || [], 'table-paste', {
          source: transaction.source, policy,
          hotInstance: instance,
          affectsAnalysis: true, preparedEditor
        });
        if(pasteTrace){
          markPasteTrace(pasteTrace, 'payload-sync-end', {
            changedCells: changedCellCount,
            mode: 'bulk-replace'
          });
        }
      }else if(physicalChanges.length){
        if(pasteTrace){
          markPasteTrace(pasteTrace, 'payload-sync-start', {
            changedCells: changedCellCount,
            affectsAnalysis: transaction.affectsAnalysis,
            mode: transaction.compactPatch ? 'compact-paste' : 'changed-cells'
          });
        }
        accepted = syncActiveTabPayloadDataChanges(physicalChanges.map(change=>({
          row: change.row,
          col: change.col,
          value: change.next
        })), 'table-paste', {
          source: transaction.source, policy,
          hotInstance: instance,
          affectsAnalysis: transaction.affectsAnalysis, preparedEditor
        });
        if(pasteTrace){
          markPasteTrace(pasteTrace, 'payload-sync-end', {
            changedCells: changedCellCount,
            mode: transaction.compactPatch ? 'compact-paste' : 'changed-cells'
          });
        }
      }
      if(preparedEditor && changedCellCount && !accepted){
        if(pasteTrace) finishPasteTrace(pasteTrace,'trace-aborted',{reason:'source-publication-refused'});
        return false;
      }
      if(preparedEditor && accepted && patch){
        patch.editorHistory = preparedEditor.captureHistory(policy.compactRange);
        // Both actual endpoints are in the compact owner/editor receipts.
        // Do not keep a second copy of the provisional input rectangle.
        delete patch.oldRows;
        delete patch.newRows;
      }
      if(move){
        move.policy.cellHistory = mergeCanonicalCellHistory(move.policy.cellHistory,policy.cellHistory);
        move.policy.editorExtent = composeEditorExtents(move.policy.editorExtent,policy.editorExtent);
        if(policy.delta){
          move.policy.delta = { before: move.policy.delta?.before || policy.delta.before, after: policy.delta.after };
        }
      }else if(undoLockDepth === 0 && changedCellCount > 0){
        if(pasteTrace){
          markPasteTrace(pasteTrace, 'undo-record-start', {
            changedCells: changedCellCount
          });
        }
        if(transaction.compactPatch){
          transaction.compactPatch.changedCells = changedCellCount;
          recordCompactPasteHistory(transaction.compactPatch, `table:${debugLabel}:paste`, policy);
        }else{
          pushUndoStep(`table:${debugLabel}:paste`, physicalChanges, { policy });
        }
        if(pasteTrace){
          markPasteTrace(pasteTrace, 'undo-record-end', {
            changedCells: changedCellCount
          });
        }
      }
      if(preparedEditor && accepted && transaction.bulkReplace) refreshColumnFiltersForDataMutation('ag-paste');
      if(changes.length && !transaction.bulkReplace){
        if(pasteTrace){
          markPasteTrace(pasteTrace, 'filter-refresh-start', {
            changedCells: changes.length
          });
        }
        refreshColumnFiltersForDataMutation('ag-paste');
        if(pasteTrace){
          markPasteTrace(pasteTrace, 'filter-refresh-end', {
            changedCells: changes.length
          });
        }
        if(pasteTrace){
          markPasteTrace(pasteTrace, 'after-change-hooks-start', {
            changedCells: changes.length
          });
        }
        fireHook('afterChange', changes, transaction.source);
        if(pasteTrace){
          markPasteTrace(pasteTrace, 'after-change-hooks-end', {
            changedCells: changes.length
          });
        }
      }
      if(formulaEvaluationState.enabled && !transaction.bulkReplace){
        renderAg(event?.api || instance?.gridApi);
      }
      if(pasteTrace){
        markPasteTrace(pasteTrace, 'paste-transaction-end', {
          changedCells: changes.length,
          physicalChangedCells: changedCellCount
        });
      }
      return changes;
    };

    const applyColumnDefs = (api, defs)=>{
      if(!api || !Array.isArray(defs)){
        return;
      }
      try{
        if(typeof api.setGridOption === 'function'){
          api.setGridOption('columnDefs', defs);
          return;
        }
        if(typeof api.setColumnDefs === 'function'){
          api.setColumnDefs(defs);
        }
      }catch(err){
        console.error('Shared.hot AG applyColumnDefs error', err);
      }
    };

    const resolveColumnStateApi = (api)=>{
      const candidates = [
        api?.columnApi,
        instance?.columnApi,
        api,
        instance?.gridApi
      ];
      for(let i = 0; i < candidates.length; i++){
        const candidate = candidates[i];
        if(candidate && typeof candidate.getColumnState === 'function'){
          return candidate;
        }
      }
      return null;
    };

    const captureColumnWidths = (api)=>{
      const columnStateApi = resolveColumnStateApi(api);
      if(!columnStateApi){
        return null;
      }
      try{
        const state = columnStateApi.getColumnState() || [];
        const widths = new Map();
        state.forEach(entry=>{
          if(entry?.colId && Number.isFinite(entry.width) && entry.width > 0){
            widths.set(entry.colId, entry.width);
          }
        });
        return widths.size ? widths : null;
      }catch(err){
        return null;
      }
    };

    const applyCapturedColumnWidths = (api, widths)=>{
      if(!api || !widths || !widths.size){
        return;
      }
      const columnStateApi = resolveColumnStateApi(api);
      if(!columnStateApi || typeof columnStateApi.applyColumnState !== 'function'){
        return;
      }
      try{
        const state = Array.from(widths.entries()).map(([colId, width])=>({ colId, width }));
        columnStateApi.applyColumnState({ state, applyOrder: false });
      }catch(err){
        // best-effort only
      }
    };

    const persistColumnWidthOverrides = (api, reason)=>{
      const widths = captureColumnWidths(api);
      if(!widths || !widths.size){
        return;
      }
      widths.forEach((width, colId)=>{
        if(typeof colId !== 'string' || !colId.startsWith('c')){
          return;
        }
        if(Number.isFinite(width) && width > 0){
          columnWidthOverrides.set(colId, width);
        }
      });
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        hotDebug('Debug: Shared.hot persisted column width overrides', {
          debugLabel,
          reason,
          count: columnWidthOverrides.size
        });
      }
    };

    const beginUniformColumnGroupResize = (colIndex, api, clientX)=>{
      const group = resolveColumnGroupForColumn(colIndex);
      if(!group
        || group.span <= 1
        || group.resizeMode !== 'uniform'
        || colIndex !== group.endCol){
        uniformColumnGroupResizeGesture = null;
        return null;
      }
      const widths = captureColumnWidths(api);
      const entries = group.colIds
        .map(colId => ({ colId, width: Number(widths?.get(colId)) }))
        .filter(entry => Number.isFinite(entry.width) && entry.width > 0);
      if(entries.length !== group.colIds.length){
        uniformColumnGroupResizeGesture = null;
        return null;
      }
      const resizedColId = `c${colIndex}`;
      uniformColumnGroupResizeGesture = {
        startCol: group.startCol,
        endCol: group.endCol,
        colIds: group.colIds.slice(),
        resizedColId,
        api,
        startClientX: Number(clientX) || 0,
        initialWidths: entries,
        changed: false
      };
      return uniformColumnGroupResizeGesture;
    };

    const updateUniformColumnGroupResize = event=>{
      const gesture = uniformColumnGroupResizeGesture;
      if(!gesture){
        return false;
      }
      const clientX = Number(event?.clientX);
      if(!Number.isFinite(clientX)){
        return false;
      }
      const columnStateApi = resolveColumnStateApi(gesture.api);
      if(!columnStateApi || typeof columnStateApi.applyColumnState !== 'function'){
        return false;
      }
      const widthDelta = (clientX - gesture.startClientX) / gesture.colIds.length;
      const state = gesture.initialWidths.map(entry => ({
        colId: entry.colId,
        width: Math.max(20, Math.round(entry.width + widthDelta))
      }));
      columnStateApi.applyColumnState({ state, applyOrder: false });
      state.forEach(entry => columnWidthOverrides.set(entry.colId, entry.width));
      gesture.changed = true;
      return true;
    };

    const finishUniformColumnGroupResize = ()=>{
      const gesture = uniformColumnGroupResizeGesture;
      uniformColumnGroupResizeGesture = null;
      if(!gesture?.changed){
        return false;
      }
      persistColumnWidthOverrides(gesture.api, 'group-column-resized');
      syncOwnerTabTableUiState(instance, 'table-column-width-changed');
      scheduleSelectionDecorationRender();
      if(formulaReferenceOverlayState.ranges.length){
        scheduleFormulaReferenceOverlayRender('group-column-resize-finished');
      }
      return true;
    };

    const exportColumnWidths = api => {
      const widths = captureColumnWidths(api);
      if(!widths){
        return null;
      }
      const exported = {};
      widths.forEach((width, colId)=>{
        // Default-width spare columns are capacity, not user preferences.
        // Persist only effective width overrides.
        if(typeof colId === 'string' && /^c\d+$/.test(colId) && Number.isFinite(width)
          && width > 0 && Math.round(width) !== fixedDataColWidth){
          exported[colId] = Math.round(width);
        }
      });
      return exported;
    };

    const importColumnWidths = (api, rawWidths)=>{
      if(!rawWidths || typeof rawWidths !== 'object' || Array.isArray(rawWidths)){
        return false;
      }
      const widths = new Map();
      Object.entries(rawWidths).forEach(([colId, rawWidth])=>{
        const col = /^c(\d+)$/.exec(colId);
        const width = Number(rawWidth);
        if(col && Number(col[1]) < colCount && Number.isFinite(width) && width > 0){
          widths.set(colId, Math.round(width));
        }
      });
      // A width snapshot is complete: omitted data columns use the default.
      // Also accepts older dense snapshots without changing their widths.
      columnWidthOverrides.clear();
      for(let index = 0; index < colCount; index++){
        const colId = `c${index}`;
        const width = widths.get(colId) ?? fixedDataColWidth;
        if(width !== fixedDataColWidth) columnWidthOverrides.set(colId, width);
        widths.set(colId, width);
      }
      applyCapturedColumnWidths(api, widths);
      return true;
    };

    const applyRowData = (api, rows)=>{
      if(!api || !Array.isArray(rows)){
        return;
      }
      const bodyRows = getBodyRowData(rows);
      const pasteTrace = getPasteTrace(instance);
      if(pasteTrace){
        markPasteTrace(pasteTrace, 'ag-row-data-update-start', {
          rows: rows.length,
          bodyRows: bodyRows.length,
          ...getPasteTraceGridSnapshot(instance)
        });
      }
      try{
        if(typeof api.setGridOption === 'function'){
          api.setGridOption('rowData', bodyRows);
          applyPinnedTopRowData(api);
          if(pasteTrace){
            markPasteTrace(pasteTrace, 'ag-row-data-update-end', {
              rows: rows.length,
              mode: 'setGridOption',
              ...getPasteTraceGridSnapshot(instance)
            });
          }
          return;
        }
        if(typeof api.setRowData === 'function'){
          api.setRowData(bodyRows);
        }
        applyPinnedTopRowData(api);
        if(pasteTrace){
          markPasteTrace(pasteTrace, 'ag-row-data-update-end', {
            rows: rows.length,
            mode: 'setRowData',
            ...getPasteTraceGridSnapshot(instance)
          });
        }
      }catch(err){
        console.error('Shared.hot AG applyRowData error', err);
        if(pasteTrace){
          markPasteTrace(pasteTrace, 'ag-row-data-update-error', {
            message: err?.message || String(err)
          });
        }
      }
    };

    const applyHeaderHeight = (api, height)=>{
      if(!api){
        return;
      }
      try{
        if(typeof api.setHeaderHeight === 'function'){
          api.setHeaderHeight(height);
          return;
        }
        if(typeof api.setGridOption === 'function'){
          api.setGridOption('headerHeight', height);
        }
      }catch(err){
        console.error('Shared.hot AG headerHeight update error', err);
      }
    };

    const applyVirtualizationState = (api, nextState, reason)=>{
      if(!nextState || !nextState.enabled){
        virtualizationState = nextState || virtualizationState;
        return;
      }
      const updates = {};
      if(Number.isFinite(nextState.rowBuffer) && nextState.rowBuffer >= 0){
        updates.rowBuffer = nextState.rowBuffer;
      }
      if(typeof nextState.suppressColumnVirtualisation === 'boolean'){
        updates.suppressColumnVirtualisation = nextState.suppressColumnVirtualisation;
      }
      const hasUpdates = Object.keys(updates).length > 0;
      const previousVirtualizationState = virtualizationState;
      virtualizationState = nextState;
      if(!api || !hasUpdates){
        return;
      }
      const pasteTrace = getPasteTrace(instance);
      if(pasteTrace){
        markPasteTrace(pasteTrace, 'ag-virtualization-update-start', {
          reason,
          updates,
          previous: previousVirtualizationState,
          next: nextState
        });
      }
      try{
        if(typeof api.setGridOption === 'function'){
          Object.keys(updates).forEach((key)=>{
            api.setGridOption(key, updates[key]);
          });
        }else{
          Object.assign(api, updates);
        }
        if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
          hotDebug('Debug: Shared.hot virtualization updated', Object.assign({ debugLabel, reason }, updates));
        }
        if(pasteTrace){
          markPasteTrace(pasteTrace, 'ag-virtualization-update-end', {
            reason,
            updates,
            ...getPasteTraceGridSnapshot(instance)
          });
        }
      }catch(err){
        console.error('Shared.hot AG virtualization update error', err);
        if(pasteTrace){
          markPasteTrace(pasteTrace, 'ag-virtualization-update-error', {
            reason,
            message: err?.message || String(err)
          });
        }
      }
    };

    const updateVirtualizationState = (reason)=>{
      const nextState = resolveVirtualizationState(getDataShape());
      if(virtualizationStateMatches(virtualizationState, nextState)){
        return;
      }
      applyVirtualizationState(instance?.gridApi, nextState, reason || 'update');
    };

    const mergeScheduleInvalidation = (prevValue, nextValue)=>{
      const prev = typeof prevValue === 'string' ? prevValue : '';
      const next = typeof nextValue === 'string' ? nextValue : '';
      if(prev === 'data' || next === 'data'){
        return 'data';
      }
      if(prev === 'layout' || next === 'layout'){
        return 'layout';
      }
      if(prev === 'style' || next === 'style'){
        return 'style';
      }
      return next || prev || null;
    };
    const classifyScheduleInvalidation = (reason, payload)=>{
      const currentReason = typeof reason === 'string' ? reason : '';
      const source = typeof payload?.source === 'string' ? payload.source : '';
      if(
        currentReason === 'afterChange'
        || currentReason === 'afterPaste'
        || currentReason === 'afterLoadData'
        || currentReason === 'afterCreateRow'
        || currentReason === 'afterRemoveRow'
        || currentReason === 'afterCreateCol'
        || currentReason === 'afterRemoveCol'
        || currentReason === 'exclusion-change'
        || currentReason === 'autoGrowRows'
        || currentReason === 'autoGrowCols'
      ){
        return 'data';
      }
      if(currentReason === 'afterColumnMove'){
        return 'data';
      }
      if(currentReason === 'updateSettings'){
        if(source === 'columnMove' || source === 'afterColumnMove'){
          return 'layout';
        }
        return 'data';
      }
      return null;
    };
    // Genuine user table mutations (typing, paste, fill, undo/redo, structural
    // edits, exclusion/filter/column-move) must redraw the graph even right after a
    // file reopen, when the post-render-cache-restore draw suppression is still
    // active. Flagging them userInitiated lets them bypass that guard the same way
    // line/scatter/pca view refreshes do. Programmatic loads (loadData →
    // afterLoadData), auto-growth and restore-time per-cell normalizations carry
    // bespoke sources and stay non-user so reopen/restore remains invisible.
    const USER_TABLE_EDIT_SOURCE_RE = /^(edit|paste|fill|copypaste|copy-paste|autofill|undoredo|insert_|remove_|alter)/i;
    const classifyScheduleUserInitiated = (reason, payload)=>{
      const currentReason = typeof reason === 'string' ? reason : '';
      const source = typeof payload?.source === 'string' ? payload.source.trim() : '';
      switch(currentReason){
        case 'exclusion-change':
        case 'filter-change':
        case 'afterColumnMove':
          // These only originate from user toolbar/drag interactions.
          return true;
        case 'afterChange':
        case 'afterPaste':
        case 'afterCreateRow':
        case 'afterRemoveRow':
        case 'afterCreateCol':
        case 'afterRemoveCol':
          // Empty/edit/paste/fill/undo/alter sources are user edits; bespoke
          // component sources (loadData, label-row, empty-defaults, header-normalize,
          // autoGrow) are programmatic and intentionally excluded.
          return source === '' || USER_TABLE_EDIT_SOURCE_RE.test(source);
        default:
          // afterLoadData, autoGrowRows/Cols, updateSettings, render, etc.
          return false;
      }
    };
    // On a genuine user table edit, lift the post-render-cache-restore draw
    // suppression for the owning tab — the same release the global user-input
    // listener performs for control change/click. Component schedule proxies are
    // not uniform (several drop the schedule payload and call their scheduler with
    // no args), so propagating a userInitiated flag alone is not enough to cover
    // every component; clearing the guard here fixes the data-edit-after-reopen
    // case for all of them. Programmatic loads/normalizations are never user-
    // initiated, so the guard stays intact through restore.
    const releaseRestoreSuppressionForUserEdit = (reason)=>{
      try{
        const lifecycle = Shared.componentLifecycle;
        const layout = Shared.componentLayout;
        if(!lifecycle && !layout){
          return;
        }
        const tabId = (typeof resolveUndoTabId === 'function' ? resolveUndoTabId() : '') || '';
        if(!tabId){
          return;
        }
        const releaseMeta = { tabId, reason: `table-${reason || 'edit'}` };
        lifecycle?.clearPostRestoreDrawSuppression?.(debugLabel, releaseMeta);
        layout?.releaseSuppressedSchedulesFor?.(debugLabel, releaseMeta);
      }catch(err){
        console.error('Shared.hot release restore suppression error', err);
      }
    };
    const columnHasAnalysisData = visualCol => {
      const physicalCol = toPhysicalColIndex(visualCol);
      if(!Number.isInteger(physicalCol) || physicalCol < 0){
        return false;
      }
      const matrix = dataHandle.current;
      for(let physicalRow = pinRowCount; physicalRow < matrix.length; physicalRow += 1){
        if(exclusionController.isCellExcluded(physicalRow, physicalCol)){
          continue;
        }
        const rawValue = matrix?.[physicalRow]?.[physicalCol];
        const value = isFormulaLikeValue(rawValue)
          ? resolveFormulaDisplayValue(physicalRow, physicalCol, rawValue)
          : rawValue;
        if(hasAnalysisValue(value)){
          return true;
        }
      }
      return false;
    };

    const rowHasAnalysisData = physicalRow => {
      const row = Number(physicalRow);
      if(!Number.isInteger(row) || row < pinRowCount || row >= dataHandle.current.length){
        return false;
      }
      for(let physicalCol = 0; physicalCol < colCount; physicalCol += 1){
        if(exclusionController.isCellExcluded(row, physicalCol)){
          continue;
        }
        const rawValue = dataHandle.current?.[row]?.[physicalCol];
        const value = isFormulaLikeValue(rawValue)
          ? resolveFormulaDisplayValue(row, physicalCol, rawValue)
          : rawValue;
        if(hasAnalysisValue(value)){
          return true;
        }
      }
      return false;
    };

    const blankRowInsertionAffectsAnalysis = insertAt => {
      const row = Math.max(0, Number(insertAt) || 0);
      if(row < pinRowCount){
        return true;
      }
      for(let physicalRow = row; physicalRow < dataHandle.current.length; physicalRow += 1){
        if(rowHasAnalysisData(physicalRow)){
          return true;
        }
      }
      return false;
    };

    const blankColumnInsertionAffectsAnalysis = insertAt => {
      const col = Math.max(0, Number(insertAt) || 0);
      for(let visualCol = col; visualCol < colCount; visualCol += 1){
        if(columnHasAnalysisData(visualCol)){
          return true;
        }
      }
      return false;
    };

    const visualChangeAffectsAnalysis = change => {
      if(!Array.isArray(change) || change.length < 4){
        return true;
      }
      const visualRow = Number(change[0]);
      const visualCol = Number(change[1]);
      if(!Number.isInteger(visualRow) || !Number.isInteger(visualCol)){
        return true;
      }
      if(visualRow >= pinRowCount){
        const physicalRow = toPhysicalRowIndex(visualRow);
        const physicalCol = toPhysicalColIndex(visualCol);
        const formulaChanged = isFormulaLikeValue(change[2]) || isFormulaLikeValue(change[3]);
        if(!formulaChanged && Number.isInteger(physicalRow) && Number.isInteger(physicalCol)
          && exclusionController.isCellExcluded(physicalRow, physicalCol)){
          return false;
        }
        return hasAnalysisValue(change[2]) || hasAnalysisValue(change[3]);
      }
      return columnHasAnalysisData(visualCol);
    };

    const physicalChangeAffectsAnalysis = (change, direction = 'redo') => {
      if(!change || typeof change !== 'object'){
        return true;
      }
      const physicalRow = Number(change.row);
      const physicalCol = Number(change.col);
      if(!Number.isInteger(physicalRow) || !Number.isInteger(physicalCol)){
        return true;
      }
      if(physicalRow >= pinRowCount){
        const previousValue = direction === 'undo' ? change.next : change.prev;
        const nextValue = direction === 'undo' ? change.prev : change.next;
        return hasAnalysisValue(previousValue) || hasAnalysisValue(nextValue);
      }
      const visualCol = typeof instance?.toVisualColumn === 'function'
        ? instance.toVisualColumn(physicalCol)
        : physicalCol;
      return Number.isInteger(visualCol) ? columnHasAnalysisData(visualCol) : true;
    };

    const changesAffectAnalysis = payload => {
      if(typeof payload?.affectsAnalysis === 'boolean'){
        return payload.affectsAnalysis;
      }
      if(Array.isArray(payload?.changes)){
        return payload.changes.some(visualChangeAffectsAnalysis);
      }
      if(Array.isArray(payload?.physicalChanges)){
        const direction = payload.direction === 'undo' ? 'undo' : 'redo';
        return payload.physicalChanges.some(change => physicalChangeAffectsAnalysis(change, direction));
      }
      return true;
    };

    const shouldScheduleAnalysisMutation = (reason, payload) => {
      if(reason === 'afterCreateRow' || reason === 'afterCreateCol'){
        return payload?.affectsAnalysis !== false;
      }
      if(reason !== 'afterChange' && reason !== 'afterPaste'){
        return true;
      }
      return changesAffectAnalysis(payload);
    };

    const HEAVY_TABLE_OVERLAY_CELL_THRESHOLD = 5000;
    const HEAVY_PASTE_OVERLAY_CHANGE_THRESHOLD = 1000;
    const shouldForceOverlayForTableMutation = (reason, payload = {}) => {
      if(reason !== 'afterPaste'){
        return false;
      }
      const bodyRows = Math.max(0, rowCount - pinRowCount);
      const bodyCells = bodyRows * Math.max(0, colCount);
      const changedCells = Array.isArray(payload.changes) ? payload.changes.length : 0;
      return bodyCells >= HEAVY_TABLE_OVERLAY_CELL_THRESHOLD
        || changedCells >= HEAVY_PASTE_OVERLAY_CHANGE_THRESHOLD;
    };

    const triggerSchedule = (reason, meta)=>{
      if(!scheduleFn){
        return;
      }
      const payload = Object.assign({ reason }, meta || {});
      if(!Object.prototype.hasOwnProperty.call(payload, 'forceOverlay')
        && shouldForceOverlayForTableMutation(reason, payload)){
        payload.forceOverlay = true;
        payload.heavy = true;
      }
      if(!shouldScheduleAnalysisMutation(reason, payload)){
        hotDebug('Debug: Shared.hot graph schedule skipped for analysis-inert table change', {
          debugLabel,
          reason,
          source: payload.source || null
        });
        return;
      }
      if(suppressScheduleForSource && suppressScheduleForSource(payload.source, payload, reason) === true){
        return;
      }
      if(!payload.invalidate){
        const inferredInvalidate = classifyScheduleInvalidation(reason, payload);
        if(inferredInvalidate){
          payload.invalidate = inferredInvalidate;
        }
      }
      if(!Object.prototype.hasOwnProperty.call(payload, 'userInitiated')
        && classifyScheduleUserInitiated(reason, payload)){
        payload.userInitiated = true;
      }
      if(payload.userInitiated === true){
        releaseRestoreSuppressionForUserEdit(reason);
      }
      if(batchDepth > 0){
        if(pendingSchedulePayload && typeof pendingSchedulePayload === 'object'){
          pendingSchedulePayload = Object.assign({}, pendingSchedulePayload, payload, {
            invalidate: mergeScheduleInvalidation(pendingSchedulePayload.invalidate, payload.invalidate)
          });
        }else{
          pendingSchedulePayload = payload;
        }
        return;
      }
      try{
        scheduleFn(payload);
      }catch(err){
        console.error('Shared.hot AG schedule error', err);
      }
    };

    // AG Grid must get one browser paint before the component starts its
    // analysis/render pass. Keep the delayed callback tied to this table's
    // owner so a tab switch cannot redirect the paste into another tab.
    const scheduleAfterTablePaint = (reason, meta = {})=>{
      const ownerTabId = normalizeOwnerTabId(
        instance?.__workspaceTabId
        || instance?.__graphitixTabId
        || instance?.__hotWorkspaceTabId
        || container?.dataset?.workspaceTabId
      );
      const doc = container?.ownerDocument || global.document;
      const win = doc?.defaultView || global;
      const rafLocal = typeof win?.requestAnimationFrame === 'function'
        ? win.requestAnimationFrame.bind(win)
        : (fn)=>win.setTimeout(fn, 16);
      const run = ()=>{
        if(instance?.__destroyed){
          return;
        }
        const activeTabId = normalizeOwnerTabId(resolveActiveTabId());
        if(ownerTabId && activeTabId && ownerTabId !== activeTabId){
          return;
        }
        const pasteTrace = getPasteTrace(instance);
        if(pasteTrace){
          markPasteTrace(pasteTrace, 'post-paste-paint-raf-2', {
            reason,
            activeTabId,
            ...getPasteTraceGridSnapshot(instance)
          });
          if(!pasteTrace.inputTableReadyAt){
            pasteTrace.inputTableReadyAt = pasteTraceNow();
            pasteTrace.tableReadyMs = pasteTraceNumber(pasteTrace.inputTableReadyAt - pasteTrace.startedAt);
            markPasteTrace(pasteTrace, 'input-table-ready', {
              reason,
              tableReadyMs: pasteTrace.tableReadyMs
            });
          }
          markPasteTrace(pasteTrace, 'chart-schedule-start', {
            reason,
            source: meta?.source || null
          });
        }
        triggerSchedule(reason, {
          ...(meta || {}),
          ...(ownerTabId ? { tabId: ownerTabId } : {})
        });
        if(pasteTrace){
          markPasteTrace(pasteTrace, 'chart-schedule-end', {
            reason,
            source: meta?.source || null
          });
        }
      };
      const pasteTrace = getPasteTrace(instance);
      if(pasteTrace){
        markPasteTrace(pasteTrace, 'post-paste-paint-raf-1-requested', {
          reason,
          ...getPasteTraceGridSnapshot(instance)
        });
      }
      rafLocal(()=>{
        const pasteTrace = getPasteTrace(instance);
        if(pasteTrace){
          markPasteTrace(pasteTrace, 'post-paste-paint-raf-1', {
            reason,
            ...getPasteTraceGridSnapshot(instance)
          });
          markPasteTrace(pasteTrace, 'post-paste-paint-raf-2-requested', {
            reason,
            ...getPasteTraceGridSnapshot(instance)
          });
        }
        rafLocal(run);
      });
    };

    const renderAg = (api)=>{
      if(instance?.__destroyed){
        return;
      }
      if(pasteRenderSuppressed){
        return;
      }
      if(batchDepth > 0){
        pendingRender = true;
        return;
      }
      if(refreshSummaryHeaderProjection()) rebuildColumns(api);
      if(formulaEvaluationState.enabled && formulaEvaluationState.active){
        ensureFormulaModelCurrent('render');
      }
      const pasteTrace = getPasteTrace(instance);
      if(pasteTrace && !pasteTrace.gridRefreshStarted){
        pasteTrace.gridRefreshStarted = true;
        markPasteTrace(pasteTrace, 'grid-refresh-start', {
          rows: dataHandle.current.length,
          cols: colCount
        });
      }
      // Typed header geometry is projected above and rebuilt only when its
      // titles change. Sort/filter badges have their own state listeners.
      // AG Grid refreshHeader destroys header components, so a routine
      // selection or value repaint must not request a structural rebuild.
      if(!summaryEditor && api && typeof api.refreshHeader === 'function'){
        try{
          api.refreshHeader();
        }catch(err){
          console.error('Shared.hot AG refreshHeader error', err);
        }
      }
      if(api && typeof api.refreshCells === 'function'){
        try{
          api.refreshCells({ force: true });
        }catch(err){
          console.error('Shared.hot AG refreshCells error', err);
        }
      }
      renderSelectionDecorations();
      if(formulaReferenceOverlayState.ranges.length){
        scheduleFormulaReferenceOverlayRender('render');
      }
      if(pasteTrace){
        markPasteTrace(pasteTrace, 'grid-refresh-end', {
          rows: dataHandle.current.length,
          cols: colCount
        });
      }
    };




    const pruneColumnWidthOverrides = ()=>{
      if(!columnWidthOverrides.size){
        return;
      }
      const validIds = new Set(Array.from({ length: Math.max(0, colCount) }, (_, idx)=>`c${idx}`));
      Array.from(columnWidthOverrides.keys()).forEach(colId=>{
        if(!validIds.has(colId)){
          columnWidthOverrides.delete(colId);
        }
      });
    };

    const rebuildColumns = (api, widths = undefined)=>{
      if(batchDepth > 0){
        pendingRebuildColumns = true;
        return;
      }
      refreshSummaryHeaderProjection();
      updateVirtualizationState('rebuildColumns');
      const preservedWidths = widths === undefined ? captureColumnWidths(api) : widths;
      if(preservedWidths?.size){
        preservedWidths.forEach((width, colId)=>{
          if(typeof colId === 'string' && colId.startsWith('c') && Number.isFinite(width) && width > 0){
            columnWidthOverrides.set(colId, width);
          }
        });
      }
      pruneColumnWidthOverrides();
      columnDefs = buildColumnDefs();
      applyColumnDefs(api, columnDefs);
      applyHeaderHeight(api, colHeadersEnabled ? DEFAULT_GRID_HEADER_HEIGHT : 0);
      applyCapturedColumnWidths(api, preservedWidths);
    };

    const syncRowData = (api)=>{
      rowData = buildRowData();
      if(batchDepth > 0){
        pendingSyncRowData = true;
        return;
      }
      updateVirtualizationState('syncRowData');
      applyRowData(api, rowData);
      if(!insideLoadDataMatrix){
        restoreViewportScroll();
      }
    };

    // A paste that only grows the table must not discard every existing AG
    // Grid row node. The physical __rowIndex stays stable for all old rows.
    // The existing appendRows path and clipboard paste share this one fast path.
    const syncAppendedRowData = (api, previousRowCount)=>{
      const currentCount = dataHandle.current.length;
      const pasteTrace = getPasteTrace(instance);
      if(!Number.isInteger(previousRowCount) || previousRowCount < 0
        || rowData.length !== previousRowCount || currentCount < previousRowCount
        || batchDepth > 0 || (usePinnedRows && previousRowCount < pinRowCount)){
        if(pasteTrace){
          markPasteTrace(pasteTrace, 'ag-row-growth-fallback-start', {
            rowsBefore: previousRowCount,
            rowsAfter: currentCount,
            reason: 'transaction-not-applicable'
          });
        }
        syncRowData(api);
        if(pasteTrace){
          markPasteTrace(pasteTrace, 'ag-row-growth-fallback-end', {
            rowsAfter: currentCount
          });
        }
        return;
      }
      if(currentCount === previousRowCount){
        return;
      }
      const added = Array.from({ length: currentCount - previousRowCount }, (_, index)=>({
        __rowIndex: previousRowCount + index
      }));
      for(const entry of added){
        rowData.push(entry);
      }
      updateVirtualizationState('append-row-data');
      if(api && typeof api.applyTransaction === 'function'){
        if(pasteTrace){
          markPasteTrace(pasteTrace, 'ag-row-transaction-start', {
            rowsBefore: previousRowCount,
            rowsAfter: currentCount,
            addedRows: added.length
          });
        }
        try{
          const transaction = api.applyTransaction({ add: added });
          // A rejected or incomplete transaction must not leave the visual
          // row model behind the authoritative matrix.
          if(transaction && Array.isArray(transaction.add) && transaction.add.length === added.length){
            if(pasteTrace){
              markPasteTrace(pasteTrace, 'ag-row-transaction-end', {
                addedRows: added.length,
                acceptedRows: transaction.add.length,
                mode: 'applyTransaction'
              });
            }
            return;
          }
        }catch(err){
          hotDebug('Debug: AG append transaction failed; rebuilding row data', { debugLabel, err });
        }
        if(pasteTrace){
          markPasteTrace(pasteTrace, 'ag-row-transaction-rejected', {
            addedRows: added.length,
            mode: 'setRowData-fallback'
          });
        }
      }
      applyRowData(api, rowData);
      restoreViewportScroll();
      if(pasteTrace){
        markPasteTrace(pasteTrace, 'ag-row-growth-fallback-end', {
          rowsAfter: currentCount,
          addedRows: added.length
        });
      }
    };

    const appendRows = (count)=>{
      const amount = Math.max(0, Number(count) || 0);
      if(amount <= 0){
        return;
      }
      const startIndex = dataHandle.current.length;
      const cols = Math.max(colCount, minimumInputColumns);
      for(let i = 0; i < amount; i++){
        const row = Array.from({ length: cols }, ()=>'');
        dataHandle.current.push(row);
      }
      rowCount = dataHandle.current.length;
      colCount = cols;
      markCapacityChange('append-rows');
      markFormulaModelDirty('append-rows');
      syncAppendedRowData(instance.gridApi, startIndex);
      refreshColumnFiltersForDataMutation('append-rows');
    };

    const flushBatch = ()=>{
      if(batchDepth > 0){
        return;
      }
      const api = instance.gridApi;
      if(pendingSyncRowData){
        pendingSyncRowData = false;
        updateVirtualizationState('flushBatch');
        applyRowData(api, rowData);
        restoreViewportScroll();
      }
      if(pendingRebuildColumns){
        pendingRebuildColumns = false;
        updateVirtualizationState('flushBatch-columns');
        applyColumnDefs(api, columnDefs);
        applyHeaderHeight(api, colHeadersEnabled ? DEFAULT_GRID_HEADER_HEIGHT : 0);
      }
      if(pendingRender){
        pendingRender = false;
        renderAg(api);
      }
      if(pendingSchedulePayload){
        const payload = pendingSchedulePayload;
        pendingSchedulePayload = null;
        try{
          scheduleFn(payload);
        }catch(err){
          console.error('Shared.hot AG schedule flush error', err);
        }
      }
    };

    const getHeaderLabel = (col)=>{
      if(!colHeaders){
        return null;
      }
      if(typeof col === 'number'){
        return colHeaders[col];
      }
      return colHeaders.slice();
    };

    let summaryProjectionCache = null;
    let dataViewReadOnly = false;
    instance = {
      get __dataViewsReadOnly() {
        return dataViewReadOnly || !!resolveTabById(hotNS.resolveTableTabId({hotInstance: instance}))?.dataBindings?.[0]?.computed;
      },
      set __dataViewsReadOnly(value) { dataViewReadOnly = value === true; },
      rootElement: container,
      __hotInstanceId: hotInstanceId,
      __hotDebugLabel: debugLabel,
      __hotExclusionController: exclusionController,
      __hotSetClipboardOutlineState(payload, reason, options){
        return setClipboardOutlineState(payload, reason, options);
      },
      __hotClearClipboardOutline(reason, options){
        setClipboardOutlineState(null, reason || 'instance-clear-clipboard-outline', options || {});
      },
      __hotClearCopyHighlight(reason){
        return this.__hotClearClipboardOutline(reason);
      },
      __hotRefreshHeaderWidths: noop,
      __hotHeaderWidthManager: headerWidthManager,
      setFormulaReferenceOverlay(rawFormula, options){
        return setFormulaReferenceOverlay(rawFormula, options);
      },
      clearFormulaReferenceOverlay(options){
        clearFormulaReferenceOverlay(options);
      },
      refreshFormulaReferenceOverlay(reason){
        return refreshFormulaReferenceOverlay(reason);
      },
      getFormulaModel(reason){
        return ensureFormulaModelCurrent(reason || 'instance-get-formula-model');
      },
      __hotFlushPendingUndoState(){
        return flushPendingStructuralTransactions('hot-instance');
      },
      getSettings(){
        return {
          minRows: rowCount,
          minCols: colCount,
          fixedRowsTop: pinRowCount
        };
      },
      getColumnWidths(){
        return exportColumnWidths(instance.gridApi);
      },
      applyColumnWidths(widths){
        return importColumnWidths(instance.gridApi, widths);
      },
      changesAffectAnalysis(changes){
        return Array.isArray(changes) ? changes.some(visualChangeAffectsAnalysis) : true;
      },
      updateSettings(opts){
        data = dataHandle.current;
        if(!opts || typeof opts !== 'object'){
          return;
        }
        let needsSync = false;
        let needsRebuild = false;
        let needsSchedule = false;
        let pinConfigChanged = false;
        let formulaSettingsChanged = false;
        const hasIncomingData = Object.prototype.hasOwnProperty.call(opts, 'data') && Array.isArray(opts.data);
        if(summaryEditor){
          const incoming = hasIncomingData ? Shared.summaryData.projectEditorSource(declaredSummarySchema, opts.data) : null;
          const fixed = {
            atomicColumnMoves: true, columnGroups: summaryEditor.columnGroups,
            nestedHeaders: summaryEditor.projectHeaders(dataHandle.current), colHeaders: summaryEditor.colHeaders,
            headerRowIndex: 0, headerRowCount: summaryEditor.headerRowCount, pinFirstRow: summaryEditor.headerRowCount
          };
          if(Object.entries(fixed).some(([key, value]) => Object.hasOwn(opts, key)
            && JSON.stringify(opts[key]) !== JSON.stringify(value))
            || opts.trimData === true || opts.allowShrink === true
            || Number.isFinite(opts.minRows) && opts.minRows < summaryEditor.headerRowCount + 1
            || Number.isFinite(opts.minCols) && opts.minCols < summaryEditor.colHeaders.length
            || summaryEditor.rowLabels && (Object.hasOwn(opts, 'rowHeaders')
              || Number.isFinite(opts.minRows) && opts.minRows !== summaryEditor.headerRowCount + summaryEditor.rowLabels.length
              || Number.isFinite(opts.minCols) && opts.minCols !== summaryEditor.colHeaders.length)){
            throw new Error('Summary source structure requires an owner transaction.');
          }
          if(incoming) declaredSummaryRows = incoming.matrix.length;
        }
        const existingExclusions = hasIncomingData && preserveExclusionsOnLoad ? exclusionController.exportState() : null;
        if(summaryEditor?.rowLabels && hasIncomingData) opts = { ...opts, data: Shared.summaryData.projectEditorSource(declaredSummarySchema,opts.data).matrix };
        const hasMinRows = Number.isFinite(opts.minRows);
        const hasMinCols = Number.isFinite(opts.minCols);
        const trimIncoming = hasIncomingData && (opts.trimData === true || opts.allowShrink === true);
        const debugEnabled = typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled();
        const prevColCount = colCount;

        if(treatFirstRowAsHeader){
          if(Object.prototype.hasOwnProperty.call(opts, 'headerRowIndex')){
            const nextHeaderRowIndex = Number.isInteger(opts.headerRowIndex)
              ? Math.max(0, opts.headerRowIndex)
              : headerRowIndex;
            if(nextHeaderRowIndex !== headerRowIndex){
              headerRowIndex = nextHeaderRowIndex;
              formulaSettingsChanged = true;
            }
          }
          if(Object.prototype.hasOwnProperty.call(opts, 'headerRowCount')){
            const nextHeaderRowCount = Number.isInteger(opts.headerRowCount)
              ? Math.max(1, opts.headerRowCount)
              : headerRowCount;
            if(nextHeaderRowCount !== headerRowCount){
              headerRowCount = nextHeaderRowCount;
              formulaSettingsChanged = true;
            }
          }
        }
        if(shouldPinRows && Object.prototype.hasOwnProperty.call(opts, 'pinFirstRow')){
          const rawPinFirstRow = opts.pinFirstRow;
          const nextPinRowCount = Number.isInteger(rawPinFirstRow)
            ? Math.max(0, rawPinFirstRow)
            : (rawPinFirstRow === true ? 1 : 0);
          if(nextPinRowCount !== pinRowCount){
            pinRowCount = nextPinRowCount;
            usePinnedRows = pinRowCount > 0;
            pinConfigChanged = true;
          }
        }

        if(Object.hasOwn(opts,'pinFirstColumn')){
          const next = opts.pinFirstColumn === true;
          if(!managesFirstColumnPinning || next !== pinFirstDataColumn){
            managesFirstColumnPinning = true;
            pinFirstDataColumn = next;
            needsRebuild = true;
          }
        }
        if(Object.prototype.hasOwnProperty.call(opts, 'rowHeaders')){
          rowHeadersSetting = opts.rowHeaders;
          rowHeadersEnabled = rowHeadersSetting !== false;
          needsRebuild = true;
        }
        if(Object.prototype.hasOwnProperty.call(opts, 'colHeaders')){
          colHeadersSetting = ownColumnHeaders(opts.colHeaders);
          colHeadersEnabled = colHeadersSetting !== false;
          needsRebuild = true;
        }
        if(hasIncomingData){
          let incomingData = opts.data;
          let nextRows = trimIncoming ? 0 : rowCount;
          let nextCols = trimIncoming ? minimumInputColumns : colCount;
          if(trimIncoming){
            const shape = getMatrixShape(incomingData);
            const filledShape = getMatrixFilledShape(incomingData);
            const trimmedShape = {
              rows: Math.max(0, Math.min(shape.rows, filledShape.rows)),
              cols: Math.max(0, Math.min(shape.cols, filledShape.cols))
            };
            if(trimmedShape.rows < shape.rows || trimmedShape.cols < shape.cols){
              incomingData = trimMatrixToShape(incomingData, trimmedShape);
              if(debugEnabled){
                hotDebug('Debug: Shared.hot updateSettings trimmed', {
                  debugLabel,
                  previousRows: shape.rows,
                  previousCols: shape.cols,
                  trimmedRows: trimmedShape.rows,
                  trimmedCols: trimmedShape.cols
                });
              }
            }
            nextRows = trimmedShape.rows;
            nextCols = Math.max(trimmedShape.cols, minimumInputColumns);
          }
          if(hasMinRows){
            nextRows = Math.max(nextRows, Math.max(0, Number(opts.minRows)));
          }
          if(hasMinCols){
            nextCols = Math.max(nextCols, Math.max(minimumInputColumns, Number(opts.minCols)));
          }
          rowCount = Number.isFinite(nextRows) ? Math.max(0, nextRows) : rowCount;
          colCount = Number.isFinite(nextCols) ? Math.max(minimumInputColumns, nextCols) : colCount;
          if(incomingData){
            rowCount = Math.max(rowCount, incomingData.length);
          }
          data = adoptMatrixForLoad(incomingData, rowCount, colCount);
          dataHandle.current = data;
          markDataRevision('updateSettings:data');
          syncFormulaModelActivityFromMatrix('updateSettings:data');
          needsSync = true;
          needsSchedule = true;
          if(colCount !== prevColCount){
            needsRebuild = true;
          }
          if(existingExclusions){
            exclusionController.importState(existingExclusions, {
              silent: true,
              source: 'update-settings-preserve'
            });
          }else{
            exclusionController.clearAll(true);
          }
          pendingViewportRestore = null;
        }
        if(!hasIncomingData && hasMinRows){
          const previousRows = data.length;
          rowCount = Math.max(0, Number(opts.minRows));
          ensureDims(data, rowCount, colCount);
          dataHandle.current = data;
          if(data.length !== previousRows) markCapacityChange('updateSettings:minRows');
          needsSync = true;
          needsSchedule = true;
        }
        if(!hasIncomingData && hasMinCols){
          const previousCols = colCount;
          colCount = Math.max(minimumInputColumns, Number(opts.minCols));
          ensureDims(data, rowCount, colCount);
          dataHandle.current = data;
          if(colCount !== previousCols) markCapacityChange('updateSettings:minCols');
          needsSync = true;
          needsRebuild = true;
          needsSchedule = true;
        }
        if(Object.prototype.hasOwnProperty.call(opts, 'nestedHeaders')){
          nestedHeadersSetting = opts.nestedHeaders;
          instance.__agNestedHeaders = opts.nestedHeaders;
          needsRebuild = true;
        }
        if(Object.prototype.hasOwnProperty.call(opts, 'columnGroups')){
          columnGroupsSetting = opts.columnGroups;
          needsRebuild = true;
        }
        if(Object.prototype.hasOwnProperty.call(opts, 'atomicColumnMoves')){
          atomicColumnMoves = opts.atomicColumnMoves === true;
          needsRebuild = true;
        }

        if(needsRebuild){
          colHeaders = resolveColHeaders(colCount);
        }
        if(formulaEvaluationState.enabled && !hasIncomingData && (formulaSettingsChanged || needsSync || needsRebuild)){
          markFormulaModelDirty('update-settings');
        }
        if(needsSync){
          syncRowData(instance.gridApi);
        }
        if(needsRebuild){
          rebuildColumns(instance.gridApi);
        }
        if(needsSync || needsRebuild){
          refreshColumnFiltersForDataMutation('update-settings');
        }
        if(pinConfigChanged){
          applyRowData(instance.gridApi, rowData);
          refreshPinnedRowLayout(instance.gridApi, 'pinFirstRow-update');
        }
        if(needsSchedule){
          if(hasIncomingData){
            fireHook('afterLoadData');
            if(opts.suppressSchedule !== true){
              triggerSchedule('afterLoadData', { source: 'updateSettings' });
            }
          }else{
            if(opts.suppressSchedule !== true){
              triggerSchedule('updateSettings', { source: 'updateSettings' });
            }
          }
        }
        renderAg(instance.gridApi);
      },
      countRows(){ return getVisualRowCount(); },
      countCols(){ return colCount; },
      applyColumnOrder(permutationOldByNew, options = {}){
        return applyDataColumnOrder(permutationOldByNew, options);
      },
      countSourceRows(){ return dataHandle.current.length; },
      countSourceCols(){ return colCount; },
      getSourceData(){ return getPublicMatrix(); },
      prepareLinkedSourcePublication(payload,meta={}){
        const owner = resolveTabById(instance.__workspaceTabId);
        const editor = createCellProjection('linked-source-command',{sourceProjection:true});
        if(!owner?.datasetId || !editor) return null;
        const receipt = prepareLinkedEditorPublication(owner,instance,editor,payload,{
          ...meta,sourceProjection:true,restoreMetadata:true
        });
        if(!receipt) return null;
        return {...receipt,notify(){
          receipt.notify();
          fireHook('afterLoadData',{source:'linked-dataset-history',structureOperation:'view-projection',rowCount,columnCount:colCount});
          triggerSchedule('afterLoadData',{source:'linked-dataset-history'});
          renderAg(instance.gridApi);
        }};
      },
      hasEnteredInput(){
        const matrix = instance.getSummarySourcePayload()?.matrix || getPublicMatrix();
        // Header labels describe the layout, not observations. All physical
        // body cells count, including excluded cells, labels, X, zero and formulas.
        return matrix.some((row,index) => !isHeaderRow(index) && row.some(value =>
          value != null && (typeof value !== 'string' || value.trim() !== '')));
      },
      getSummarySourceSchema(){
        if(!summaryEditor) return null;
        const binding = global.Main?.session?.getLinkedSourceProjection?.(instance);
        // Fixed native roles are declared independently of the current grid
        // matrix, which may await hydration after a sibling's row transaction.
        return Shared.linkedDatasets?.isSummaryProjection?.(binding)
          ? declaredSummarySchema : instance.getSummarySourcePayload().schema;
      },
      getSummarySourcePayload(){
        if(!summaryEditor) return null;
        const matrix = getPublicMatrix();
        const binding = global.Main?.session?.getLinkedSourceProjection?.(instance);
        const fixed = Shared.linkedDatasets?.isSummaryProjection?.(binding) ? binding.cells.length : null;
        if(summaryProjectionCache?.matrix !== matrix || summaryProjectionCache?.declared !== declaredSummarySchema
          || summaryProjectionCache?.fixed !== fixed || summaryProjectionCache?.rows !== declaredSummaryRows){
          const source = fixed === null ? Shared.summaryData.projectEditorSource(declaredSummarySchema,matrix,{minimumRows:declaredSummaryRows})
            : { schema: declaredSummarySchema, matrix: Shared.summaryData.sourceMatrix(declaredSummarySchema, matrix, { fixedRows: fixed }) };
          summaryProjectionCache = { matrix, declared:declaredSummarySchema, fixed, rows:declaredSummaryRows, source };
        }
        return summaryProjectionCache.source;
      },
      getEditorColumnCapacity(){
        return summaryEditor ? null : colCount;
      },
      getSummaryCapacity(){ return summaryEditor ? {cols:colCount, rows:rowCount, declaredDatasets:declaredSummarySchema.datasets} : null; },
      restoreSummaryCapacity(capacity){
        if(!summaryEditor || !capacity) return false;
        if(Number.isSafeInteger(capacity.cols) && capacity.cols > colCount) growSummaryColumns(capacity.cols);
        if(!Shared.linkedDatasets?.isSummaryProjection?.(global.Main?.session?.getLinkedSourceProjection?.(instance))
          && Number.isSafeInteger(capacity.declaredDatasets) && capacity.declaredDatasets > 0 && capacity.declaredDatasets <= declaredSummarySchema.datasets
          && capacity.declaredDatasets % (declaredSummarySchema.conditionsPerGroup || 1) === 0){
          const floor = Shared.summaryData.createSourceReader({...declaredSummarySchema,datasets:capacity.declaredDatasets}).schema;
          if(Shared.summaryData.projectEditorSource(floor,getPublicMatrix()).schema.datasets === instance.getSummarySourceSchema().datasets) declaredSummarySchema = floor;
        }
        if(!['column','grouped'].includes(summaryEditor.schema.layout) && Number.isSafeInteger(capacity.rows) && capacity.rows > rowCount) appendRows(capacity.rows-rowCount);
        return true;
      },
      replaceSummarySourceProjection(source, matrix, {replaceDimensions=false}={}){
        if(!summaryEditor) return false;
        const session = global.Main?.session;
        const binding = session?.getLinkedSourceProjection?.(instance);
        const linked = Shared.linkedDatasets?.isSummaryProjection?.(binding);
        // The linked grid may only project the already committed owner/source
        // contract. This API never grants a grid authority to change it.
        if(linked){
          const owner = resolveTabById(hotNS.resolveTableTabId({hotInstance:instance}));
          const record = owner && session.linkedDatasetStore.get(owner.datasetId);
          if(!record || JSON.stringify(owner.payload.config.inputData) !== JSON.stringify(source)
            || !Shared.linkedDatasets.matchesProjectedData(record.cells,binding,matrix,owner.dataBindings[0].computed,source)) return false;
        }
        const canonical = Shared.summaryData.sourceMatrix(source,matrix);
        const schema = Shared.summaryData.createSourceReader(source).schema;
        if(schema.layout !== declaredSummarySchema.layout || schema.orientation !== declaredSummarySchema.orientation) return false;
        declaredSummarySchema = linked || replaceDimensions ? schema : Shared.summaryData.createSourceReader({...schema,datasets:Math.min(declaredSummarySchema.datasets,schema.datasets)}).schema;
        const capacity = Shared.summaryData.editorCapacity(schema,canonical,Math.max(colCount,MIN_INPUT_COLS));
        setSummaryEditor(capacity.schema, capacity.matrix);
        return withTablePayloadSyncSuppressed(instance, () => applyLoadDataMatrix(canonical, {
          source:'summary-schema-projection', forceRowCount:canonical.length, forceColCount:capacity.matrix[0].length,
          suppressSchedule:true, structureOperation:'projection'
        }));
      },
      getSummarySourceSnapshot(){
        const input = instance.getSummarySourcePayload();
        if(!input) return null;
        const { schema, matrix } = input;
        const reader = Shared.summaryData.createSourceReader(schema);
        const rowOrder = reader.rowOriented ? [reader.headerRows] : Array.from({length: getVisualRowCount()}, (_, row) => toPhysicalRowIndex(row))
          .filter(row => Number.isInteger(row) && row >= reader.headerRows && row < matrix.length);
        const xFormat = reader.xColumn === undefined ? null : getTableDurationColumns(instance)?.[reader.xColumn];
        // Keep legacy coordinate fields for existing summary consumers. The
        // separately verified source evidence is the scientific identity, and
        // may be unavailable for an ambiguous or uncommitted projection.
        const sourceEvidence = ['xy','xy-labelled'].includes(reader.schema.layout)
          ? readTableSourceEvidence(instance, matrix, schema) : null;
        return { schema, matrix, rowOrder, ...(sourceEvidence ? { sourceEvidence } : {}),
          rowIds: matrix.map((_row, index) => index),
          columnIds: matrix[0].map((_value, index) => index),
          isExcluded: (row, col) => exclusionController.isRowExcluded(row)
            || exclusionController.isColumnExcluded(col) || exclusionController.isCellExcluded(row, col),
          ...(xFormat ? { parseX: value => Shared.dataTransforms.toFiniteNumber(Shared.columnFormats.project(value, xFormat)) } : {})
        };
      },
      getData(rowStart, colStart, rowEnd, colEnd){
        if([rowStart, colStart, rowEnd, colEnd].every(v => typeof v === 'undefined')){
          return getPublicMatrix();
        }
        const rs = Math.max(0, rowStart || 0);
        const cs = Math.max(0, colStart || 0);
        const matrix = dataHandle.current;
        const visualRowCount = getVisualRowCount();
        const re = Math.min(Math.max(0, visualRowCount - 1), typeof rowEnd === 'number' ? rowEnd : (visualRowCount - 1));
        const ce = Math.min(colCount - 1, typeof colEnd === 'number' ? colEnd : colCount - 1);
        const slice = [];
        for(let visualRow = rs; visualRow <= re; visualRow++){
          const physicalRow = toPhysicalRowIndex(visualRow);
          const row = Number.isInteger(physicalRow) ? (matrix[physicalRow] || []) : [];
          slice.push(row.slice(cs, ce + 1).map(readCell));
        }
        return slice;
      },
      getColHeader(col){
        return getHeaderLabel(col);
      },
      toPhysicalRow(row){ return toPhysicalRowIndex(row); },
      toVisualRow(row){ return toVisualRowIndex(row); },
      toPhysicalColumn(col){ return toPhysicalColIndex(col); },
      getSelectedLast(){
        const selection = getEffectiveSelectionRange();
        if(!selection){
          return null;
        }
        return [
          selection.from.row,
          selection.from.col,
          selection.to.row,
          selection.to.col
        ];
      },
      getSelectedRangeLast(){
        const selection = getEffectiveSelectionRange();
        return selection ? Object.assign({}, selection) : null;
      },
      selectCell(row, col, endRow, endCol){
        clearPasteDrivenSelectionState();
        clearSelectedHeaderColumns();
        clearSelectedHeaderRows();
        const r1 = Number(row);
        const c1 = Number(col);
        const r2 = Number.isFinite(endRow) ? Number(endRow) : r1;
        const c2 = Number.isFinite(endCol) ? Number(endCol) : c1;
        setLastRange({ from: { row: r1, col: c1 }, to: { row: r2, col: c2 } });
        renderAg(instance.gridApi);
        const normalized = getEffectiveSelectionRange() || { from: { row: r1, col: c1 }, to: { row: r2, col: c2 } };
        fireHook('afterSelectionEnd', normalized.from.row, normalized.from.col, normalized.to.row, normalized.to.col);
      },
      getDataAtCell(row, col){
        const matrix = dataHandle.current;
        const r = Number(row);
        const c = Number(col);
        if(!Number.isInteger(r) || !Number.isInteger(c) || r < 0 || c < 0){
          return null;
        }
        const physicalRow = toPhysicalRowIndex(r);
        const physicalCol = toPhysicalColIndex(c);
        if(!Number.isInteger(physicalRow) || !Number.isInteger(physicalCol) || physicalRow < 0 || physicalCol < 0){
          return null;
        }
        if(exclusionController.isCellExcluded(physicalRow, physicalCol)){
          return null;
        }
        return readCell(matrix[physicalRow]?.[physicalCol]);
      },
      __hotGetDisplayDataAtCell(row, col){
        const matrix = dataHandle.current;
        const r = Number(row);
        const c = Number(col);
        if(!Number.isInteger(r) || !Number.isInteger(c) || r < 0 || c < 0){
          return null;
        }
        const physicalRow = toPhysicalRowIndex(r);
        const physicalCol = toPhysicalColIndex(c);
        if(!Number.isInteger(physicalRow) || !Number.isInteger(physicalCol) || physicalRow < 0 || physicalCol < 0){
          return null;
        }
        if(exclusionController.isCellExcluded(physicalRow, physicalCol)){
          return null;
        }
        const rawValue = matrix[physicalRow]?.[physicalCol];
        return readCell(resolveFormulaDisplayValue(physicalRow, physicalCol, rawValue));
      },
      getDataAtRow(row){
        const matrix = dataHandle.current;
        const r = Number(row);
        if(!Number.isInteger(r) || r < 0){
          return [];
        }
        const physicalRow = toPhysicalRowIndex(r);
        if(!Number.isInteger(physicalRow) || physicalRow < 0 || physicalRow >= matrix.length){
          return [];
        }
        const values = [];
        for(let visualCol = 0; visualCol < colCount; visualCol++){
          const physicalCol = toPhysicalColIndex(visualCol);
          if(!Number.isInteger(physicalCol) || physicalCol < 0){
            values.push(null);
            continue;
          }
          const excluded = exclusionController.isCellExcluded(physicalRow, physicalCol);
          values.push(excluded ? null : readCell(matrix[physicalRow][physicalCol]));
        }
        return values;
      },
      getDataAtCol(col){
        const matrix = dataHandle.current;
        const c = Number(col);
        if(!Number.isInteger(c) || c < 0){
          return [];
        }
        const physicalCol = toPhysicalColIndex(c);
        if(!Number.isInteger(physicalCol) || physicalCol < 0 || physicalCol >= colCount){
          return [];
        }
        const values = [];
        const visualRowCount = getVisualRowCount();
        for(let visualRow = 0; visualRow < visualRowCount; visualRow++){
          const physicalRow = toPhysicalRowIndex(visualRow);
          if(!Number.isInteger(physicalRow) || physicalRow < 0){
            values.push(null);
            continue;
          }
          const excluded = exclusionController.isCellExcluded(physicalRow, physicalCol);
          values.push(excluded ? null : readCell(matrix[physicalRow]?.[physicalCol]));
        }
        return values;
      },
      setDataAtCell(rowOrChanges, colOrSource, value, source){
        const policy = lockedMutationChangeCapture?.policy || {};
        if(instance.__dataViewsReadOnly === true) return false;
        data = dataHandle.current;
        const projection = global.Main?.session?.getLinkedSourceProjection?.(instance);
        const acceptsProjectedEdit = projection
          ? Shared.linkedDatasets.createProjectionEditValidator(projection, (row, col) => global.Main.session.canEditLinkedSourceCell(instance, row, col))
          : () => true;
        if(Array.isArray(rowOrChanges)){
          const entries = rowOrChanges;
          const changeSource = typeof colOrSource === 'string'
            ? colOrSource
            : (typeof source === 'string' ? source : 'edit');
          if(!entries.length){
            return;
          }
          let maxPhysicalRow = -1;
          let maxPhysicalCol = -1;
          let requiresMutation = false;
          for(let i = 0; i < entries.length; i++){
            const entry = entries[i];
            if(!Array.isArray(entry) || entry.length < 3){
              continue;
            }
            const r = Number(entry[0]);
            const c = Number(entry[1]);
            if(!Number.isInteger(r) || !Number.isInteger(c) || r < 0 || c < 0){
              continue;
            }
            const physicalRow = toPhysicalRowIndex(r);
            const physicalCol = toPhysicalColIndex(c);
            if(!Number.isInteger(physicalRow) || !Number.isInteger(physicalCol) || physicalRow < 0 || physicalCol < 0){
              continue;
            }
            const requested = entry.length >= 4 ? entry[3] : entry[2];
            if(!acceptsProjectedEdit(physicalRow, physicalCol, requested) || !acceptsSourceCell(physicalRow, physicalCol, requested)) return refuseCellMutation();
            const row = (pasteTransaction?.preparedEditor?.matrix || data)[physicalRow];
            const previous = entry.length >= 4 ? entry[2] : row?.[physicalCol];
            if(physicalRow >= rowCount || physicalCol >= colCount
              || !Array.isArray(row) || physicalCol >= row.length || previous !== requested){
              requiresMutation = true;
            }
            maxPhysicalRow = Math.max(maxPhysicalRow, physicalRow);
            maxPhysicalCol = Math.max(maxPhysicalCol, physicalCol);
          }
          // Reapplying an already hydrated header must not materialize spare
          // cells in unrelated ragged source rows or invalidate their snapshot.
          if(!requiresMutation || maxPhysicalRow < 0 || maxPhysicalCol < 0){
            return;
          }
          const prevRows = data.length;
          const prevCols = colCount;
          const preparedEditor = prepareCellProjection(changeSource);
          if(!preparedEditor && requiresLinkedCellPreparation(changeSource)) return refuseCellMutation();
          const matrix = preparedEditor?.matrix || data;
          if(preparedEditor) preparedEditor.ensureCapacity(Math.max(maxPhysicalRow + 1, rowCount), maxPhysicalCol + 1);
          else ensureCellEditCapacity(matrix, Math.max(maxPhysicalRow + 1, rowCount), maxPhysicalCol + 1);
          const changesForHook = [];
          const payloadChanges = [];
          const physicalChanges = [];
          for(let i = 0; i < entries.length; i++){
            const entry = entries[i];
            if(!Array.isArray(entry) || entry.length < 3){
              continue;
            }
            const r = Number(entry[0]);
            const c = Number(entry[1]);
            if(!Number.isInteger(r) || !Number.isInteger(c) || r < 0 || c < 0){
              continue;
            }
            const physicalRow = toPhysicalRowIndex(r);
            const physicalCol = toPhysicalColIndex(c);
            if(!Number.isInteger(physicalRow) || !Number.isInteger(physicalCol) || physicalRow < 0 || physicalCol < 0){
              continue;
            }
            const hasOldAndNew = entry.length >= 4;
            const prev = hasOldAndNew ? entry[2] : readEditableCell(matrix, physicalRow, physicalCol);
            const next = hasOldAndNew ? entry[3] : entry[2];
            if(prev === next){
              continue;
            }
            const geometry = preparedEditor ? preparedEditor.write(physicalRow,physicalCol,next)
              : writeSourceCell(matrix, physicalRow, physicalCol, next);
            changesForHook.push([r, c, prev, next]);
            payloadChanges.push({ row: physicalRow, col: physicalCol, value: next });
            physicalChanges.push({ row: physicalRow, col: physicalCol, prev, next, ...geometry });
          }
          if(!changesForHook.length){
            return;
          }
          const publish = ()=>{
            dataHandle.current = data;
            markDataRevision('setDataAtCell:batch');
            syncFormulaModelForVisualChanges(changesForHook, 'set-data-at-cell:batch');
            if(data.length !== prevRows) syncRowData(instance.gridApi);
            if(colCount !== prevCols){
              colHeaders = resolveColHeaders(colCount);
              rebuildColumns(instance.gridApi);
            }
          };
          if(preparedEditor) preparedEditor.afterPublish = publish;
          else publish();
          if(!preparedEditor) captureLockedMutationChanges(physicalChanges);
          const isPasteMutation = pasteTransaction !== null;
          if(isPasteMutation){
            appendPasteChanges(changesForHook, physicalChanges);
          }else{
            if(!preparedEditor) refreshColumnFiltersForDataMutation('set-data-at-cell:batch');
            const affectsAnalysis = changesForHook.some(visualChangeAffectsAnalysis);
            const accepted = syncActiveTabPayloadDataChanges(payloadChanges, 'table-data-change', {
              source: changeSource, policy,
              hotInstance: instance,
              affectsAnalysis, preparedEditor
            });
            if(preparedEditor && !accepted) return false;
            if(preparedEditor){
              captureLockedMutationChanges(physicalChanges);
              refreshColumnFiltersForDataMutation('set-data-at-cell:batch');
            }
            recordUndoFromPhysicalChanges(changeSource, physicalChanges, changeSource, policy);
            fireHook('afterChange', changesForHook, changeSource);
            triggerSchedule('afterChange', { source: changeSource, changes: changesForHook });
          }
          renderAg(instance.gridApi);
          return;
        }
        const r = Number(rowOrChanges);
        const c = Number(colOrSource);
        const changeSource = typeof source === 'string' ? source : 'edit';
        if(!Number.isInteger(r) || !Number.isInteger(c) || r < 0 || c < 0){
          return;
        }
        const physicalRow = toPhysicalRowIndex(r);
        const physicalCol = toPhysicalColIndex(c);
        if(!Number.isInteger(physicalRow) || !Number.isInteger(physicalCol) || physicalRow < 0 || physicalCol < 0){
          return;
        }
        if(!acceptsProjectedEdit(physicalRow, physicalCol, value) || !acceptsSourceCell(physicalRow, physicalCol, value)) return refuseCellMutation();
        const currentMatrix = pasteTransaction?.preparedEditor?.matrix || data;
        const sourceRow = currentMatrix[physicalRow];
        if(physicalRow < rowCount && physicalCol < colCount
          && Array.isArray(sourceRow) && physicalCol < sourceRow.length
          && sourceRow[physicalCol] === value) return;
        const prev = readEditableCell(currentMatrix, physicalRow, physicalCol);
        if(prev === value) return;
        const prevRows = data.length;
        const prevCols = colCount;
        const preparedEditor = prepareCellProjection(changeSource);
        if(!preparedEditor && requiresLinkedCellPreparation(changeSource)) return refuseCellMutation();
        const matrix = preparedEditor?.matrix || data;
        if(preparedEditor) preparedEditor.ensureCapacity(Math.max(physicalRow + 1, rowCount), physicalCol + 1);
        else ensureCellEditCapacity(matrix, Math.max(physicalRow + 1, rowCount), physicalCol + 1);
        const geometry = preparedEditor ? preparedEditor.write(physicalRow,physicalCol,value)
          : writeSourceCell(matrix, physicalRow, physicalCol, value);
        const publish = ()=>{
          dataHandle.current = data;
          markDataRevision('setDataAtCell:single');
          const synchronized = setFormulaModelRawCell(physicalRow, physicalCol, value, 'set-data-at-cell:single');
          if(formulaEvaluationState.enabled && !synchronized) markFormulaModelDirty('set-data-at-cell:single');
          if(data.length !== prevRows) syncRowData(instance.gridApi);
          if(colCount !== prevCols){
            colHeaders = resolveColHeaders(colCount);
            rebuildColumns(instance.gridApi);
          }
        };
        if(preparedEditor) preparedEditor.afterPublish = publish;
        else publish();
        const visualChanges = [[r, c, prev, value]];
        const physicalChanges = [{ row: physicalRow, col: physicalCol, prev, next: value, ...geometry }];
        if(!preparedEditor) captureLockedMutationChanges(physicalChanges);
        const isPasteMutation = pasteTransaction !== null;
        if(isPasteMutation){
          appendPasteChanges(visualChanges, physicalChanges);
        }else{
          if(!preparedEditor) refreshColumnFiltersForDataMutation('set-data-at-cell:single');
          const affectsAnalysis = visualChanges.some(visualChangeAffectsAnalysis);
          const accepted = syncActiveTabPayloadDataChanges([{ row: physicalRow, col: physicalCol, value }], 'table-data-change', {
            source: changeSource, policy,
            hotInstance: instance,
            affectsAnalysis, preparedEditor
          });
          if(preparedEditor && !accepted) return false;
          if(preparedEditor){
            captureLockedMutationChanges(physicalChanges);
            refreshColumnFiltersForDataMutation('set-data-at-cell:single');
          }
          recordUndoFromPhysicalChanges(changeSource, physicalChanges, changeSource, policy);
          fireHook('afterChange', visualChanges, changeSource);
          triggerSchedule('afterChange', { source: changeSource, changes: visualChanges });
        }
        renderAg(instance.gridApi);
      },
      loadData(nextData, loadOptions){
        const options = normalizeLoadDataOptions(loadOptions);
        const isUndoSource = typeof options.source === 'string' && options.source.startsWith('UndoRedo.');
        const shouldRecordUndo = !!(
          options.recordUndo
          && !options.skipUndo
          && !isUndoSource
          && undoLockDepth === 0
          && !global.Main?.session?.isLinkedTableSource?.(instance)
        );
        let beforeSnapshot = null;
        if(shouldRecordUndo){
          beforeSnapshot = captureLoadDataUndoSnapshot(options.maxUndoCells);
          if(beforeSnapshot.kind !== 'full' && typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
            hotDebug('Debug: Shared.hot loadData undo snapshot skipped (before)', {
              debugLabel,
              source: options.source,
              kind: beforeSnapshot.kind || 'unknown',
              totalCells: beforeSnapshot.totalCells || null,
              maxCells: beforeSnapshot.maxCells || null
            });
          }
        }

        const projection = getOwnerProjectionTransaction(instance);
        const provisional = isOwnerProjectionMutationActive(projection, instance);
        const policy = {};
        const sourceStateBefore = shouldRecordUndo ? captureTableSourceState() : null;
        const axesBefore = shouldRecordUndo ? captureSourceHistoryGeometry(instance) : null;
        // A direct load into the registered Raw editor replaces its source,
        // whether or not the caller requests a history entry. Named legacy
        // operations retain their existing admission until explicitly migrated.
        const owner = resolveTabById(instance.__workspaceTabId);
        const directReplacement = options.source === 'loadData'
          && options.structureOperation === 'replace'
          && hotNS.getOwnedTable(owner) === instance && !instance.__dataViewsReadOnly
          && (attachedDataViewsManager(instance)?.getAnalysisViewId() || owner.payload?.activeDataViewId || 'raw') === 'raw';
        const userReplacement = (directReplacement || (options.recordUndo && !options.skipUndo)) && !isUndoSource
          && !isSessionPayloadSyncSuppressedSource(options.source)
          && !isSessionPayloadSyncSuppressedInstance({ hotInstance: instance });
        const publishReplacement = userReplacement && !provisional;
        if(userReplacement && Shared.linkedDatasets?.isSummaryProjection?.(global.Main?.session?.getLinkedSourceProjection?.(instance))) {
          return false; // Fixed native summary owners accept cell edits, not whole-table replacement.
        }
        const deferScheduleUntilCommitted = publishReplacement && !options.suppressSchedule;
        const linkedSession = global.Main?.session;
        const linkedReplacement = userReplacement && linkedSession?.isLinkedTableSource?.(instance);
        if(linkedReplacement){
          if(provisional || !Array.isArray(nextData)) return false;
          const result = linkedSession.commitLinkedSourceMutation(instance, { replace: true, source: options.source, matrix: nextData });
          return !!result && !result.blocked;
        }
        // An explicit replacement begins a new editor interaction; unlike
        // hydration it is not constrained by a previously saved extent.
        if(publishReplacement) autoGrowthState.preserveRestoredColumns = false;
        applyLoadDataMatrix(nextData, {
          source: options.source,
          structureOperation: options.structureOperation,
          forceRowCount: options.forceRowCount,
          forceColCount: options.forceColCount,
          suppressSchedule: options.suppressSchedule || deferScheduleUntilCommitted
        });
        // Payload restore uses loadData directly rather than activating an AG Grid
        // DataView. Restore the computed/read-only contract from its owner view;
        // otherwise a reopened derived table becomes editable until first switch.
        const viewManager = attachedDataViewsManager(instance);
        const restoredSourceView = viewManager?.getAnalysisView?.();
        if(restoredSourceView){
          instance.__dataViewsReadOnly = restoredSourceView.kind === 'derived' || restoredSourceView.readOnly === true;
        }
        if(publishReplacement){
          completeLoadDataMutation(options.source, 'table-data-replace', deferScheduleUntilCommitted, null, policy, nextData);
        }

        if(!shouldRecordUndo || !beforeSnapshot || beforeSnapshot.kind !== 'full'){
          return;
        }

        const afterSnapshot = captureLoadDataUndoSnapshot(options.maxUndoCells);
        if(afterSnapshot.kind !== 'full'){
          if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
            hotDebug('Debug: Shared.hot loadData undo snapshot skipped (after)', {
              debugLabel,
              source: options.source,
              kind: afterSnapshot.kind || 'unknown',
              totalCells: afterSnapshot.totalCells || null,
              maxCells: afterSnapshot.maxCells || null
            });
          }
          return;
        }
        const axesAfter = captureSourceHistoryGeometry(instance);
        if(!policy.delta && areLoadDataSnapshotsEqual(beforeSnapshot, afterSnapshot)
          && JSON.stringify(axesBefore) === JSON.stringify(axesAfter)
          && JSON.stringify(sourceStateBefore) === JSON.stringify(captureTableSourceState())){
          if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
            hotDebug('Debug: Shared.hot loadData undo skipped (no changes)', {
              debugLabel,
              source: options.source
            });
          }
          return;
        }

        const label = options.undoLabel || `table:${debugLabel}:${options.source || 'loadData'}`;
        const command = {
          kind: 'load', policy, before: beforeSnapshot, after: afterSnapshot,
          sourceBefore: sourceStateBefore, sourceAfter: captureTableSourceState(), axesBefore, axesAfter
        };
        if(provisional){
          projection.pendingLoad = { label, command, scope: undoScope,
            replacementSource: Array.isArray(nextData) ? cloneMatrix(nextData) : null };
        }else{
          recordEditorCommand(label, command);
        }

        if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
          hotDebug('Debug: Shared.hot loadData undo recorded', {
            debugLabel,
            source: options.source,
            rowCount: afterSnapshot.rowCount,
            colCount: afterSnapshot.colCount
          });
        }
      },
      spliceSourceColumns(at, count, inserting){
        if(!Number.isInteger(at) || !Number.isInteger(count) || count <= 0 || at < 0
          || (inserting ? at > colCount : at+count > colCount) || summaryEditor || instance.__dataViewsReadOnly) return false;
        const sourceBefore = captureTableSourceState();
        const axesBefore = captureSourceHistoryGeometry(instance);
        const before = exclusionController.exportState();
        const headers = !inserting && Array.isArray(colHeadersSetting) ? colHeadersSetting.slice(at,at+count) : null;
        const removed = inserting ? null : dataHandle.current.map(row =>
          Array.from({length:count},(_,offset)=>row?.[at+offset] ?? ''));
        const policy = {};
        if(instance.alter(inserting ? 'insert_col_left' : 'remove_col',at,count,'header-menu', policy) === false) return false;
        recordSpliceHistory('column',at,count,inserting,before,exclusionController.exportState(),removed,headers,sourceBefore,axesBefore,policy);
        return true;
      },
      alter(action, index, amount, source, policy){
        if(instance.__dataViewsReadOnly === true) return false;
        if(/^(insert_col(?:_right|_left|_start|_end)?|remove_col)$/.test(action)
          && !isAutomaticCapacityGrowth(source) && hasUnboundLegendTypography()){
          global.alert?.('Column editing requires occurrence-bound legend typography. Reset legacy individual legend styles before changing the dataset layout.');
          return false;
        }
        const linkedSession = global.Main?.session;
        if(summaryEditor && !linkedSession?.canAlterLinkedSummaryRows?.(instance)) return false;
        if(linkedSession?.getLinkedSourceProjection?.(instance)){
          if(linkedSession.alterLinkedSourceRows(instance, action, Number(index), Number(amount), source)) return true;
          global.alert('This operation changes source columns or replicate roles and needs a source-schema adapter.');
          return false;
        }
        if(linkedSession?.isLinkedTableSource?.(instance) && /^(insert_row(?:_above|_below)?|remove_row)$/.test(action)
          && !isAutomaticCapacityGrowth(source)){
          return linkedSession.alterLinkedSourceRows(instance, action, Number(index), Number(amount), source);
        }
        if(linkedSession?.isLinkedTableSource?.(instance) && /^(insert_col(?:_right|_left|_start|_end)?|remove_col)$/.test(action)
          && !isAutomaticCapacityGrowth(source)){
          if(linkedSession.alterLinkedSourceColumns(instance, action, Number(index), Number(amount), source)) return true;
          global.alert?.('This linked table layout or column selection does not support coordinated column editing.');
          return false;
        }
        data = dataHandle.current;
        const safeAmount = Math.max(0, Number(amount) || 0);
        const at = Math.max(0, Number(index) || 0);
        const changeSource = typeof source === 'string' ? source : action;
        if(safeAmount === 0){
          return;
        }
        if(action === 'insert_row_above' || action === 'insert_row_below' || action === 'insert_row'){
          const previousRowCount = data.length;
          const insertAt = Math.min(previousRowCount, action === 'insert_row_above' ? at : at + (action === 'insert_row_below' ? 1 : 0));
          const affectsAnalysis = blankRowInsertionAffectsAnalysis(insertAt);
          exclusionController.shiftRowsForInsert(insertAt, safeAmount);
          const rows = Array.from({ length: safeAmount }, ()=>Array.from({ length: colCount }, ()=>''));
          data.splice(insertAt, 0, ...rows);
          ensureDims(data, data.length, colCount);
          dataHandle.current = data;
          markDataRevision('alter:insert-row');
          markFormulaModelDirty('alter:insert-row');
          syncRowData(instance.gridApi);
          refreshColumnFiltersForDataMutation('alter:insert-row');
          if(!isAutomaticCapacityGrowth(changeSource)){
            fireHook('afterCreateRow', insertAt, safeAmount, changeSource);
            syncOwnerTabPayloadFullData(dataHandle.current, 'table-row-insert', { policy,
              sourceStructure: { axis: 'row', kind: 'splice', beforeSize: previousRowCount, index: insertAt, remove: 0, insert: safeAmount },
              source: changeSource,
              hotInstance: instance,
              affectsAnalysis
            });
            triggerSchedule('afterCreateRow', { source: changeSource, affectsAnalysis });
          }
        }else if(action === 'remove_row'){
          const previousRowCount = data.length;
          const removed = data.splice(at, safeAmount);
          exclusionController.shiftRowsForRemoval(Array.from({ length: safeAmount }, (_, idx)=>at + idx));
          ensureDims(data, rowCount, colCount);
          dataHandle.current = data;
          markDataRevision('alter:remove-row');
          markFormulaModelDirty('alter:remove-row');
          syncRowData(instance.gridApi);
          refreshColumnFiltersForDataMutation('alter:remove-row');
          fireHook('afterRemoveRow', at, safeAmount, Array.isArray(removed) ? removed.map((_, idx)=>at + idx) : null, changeSource);
          syncOwnerTabPayloadFullData(dataHandle.current, 'table-row-remove', { policy,
            sourceStructure: { axis: 'row', kind: 'splice', beforeSize: previousRowCount, index: Math.min(at, previousRowCount), remove: removed.length, insert: 0 },
            source: changeSource,
            hotInstance: instance,
            affectsAnalysis: true
          });
          triggerSchedule('afterRemoveRow', { source: changeSource });
        }else if(action === 'insert_col' || action === 'insert_col_right' || action === 'insert_col_left' || action === 'insert_col_start' || action === 'insert_col_end'){
          const previousColumnCount = colCount;
          const insertAt = Math.min(previousColumnCount, action === 'insert_col_start'
            ? 0
            : (action === 'insert_col_left'
              ? at
              : at + (action === 'insert_col_right' || action === 'insert_col_end' ? 1 : 0)));
          const capacityOnly = isAutomaticCapacityGrowth(changeSource);
          // Editor growth appends available columns, not source columns.
          // It must not materialize cells, shift identities or alter headers.
          if(capacityOnly && insertAt !== previousColumnCount) return false;
          const affectsAnalysis = !capacityOnly && blankColumnInsertionAffectsAnalysis(insertAt);
          if(!capacityOnly){
            exclusionController.shiftColsForInsert(insertAt, safeAmount);
            const emptyCols = Array.from({ length: safeAmount }, ()=>'');
            for(let r = 0; r < data.length; r++){
              // Loaded rows are borrowed from the owning DataView. Structural
              // edits must materialize a private row before shifting cells.
              ensureMutableRowAt(data, r).splice(insertAt, 0, ...emptyCols);
            }
            dataHandle.current = data;
            if(Array.isArray(colHeadersSetting)){
              colHeadersSetting.splice(insertAt, 0, ...Array.from({ length: safeAmount }, ()=>''));
            }
          }
          colCount = Math.max(colCount + safeAmount, minimumInputColumns);
          if(capacityOnly){
            markCapacityChange('alter:auto-grow-col');
          }else{
            ensureDims(data, data.length, colCount);
            markDataRevision('alter:insert-col');
          }
          markFormulaModelDirty('alter:insert-col');
          colHeaders = resolveColHeaders(colCount);
          rebuildColumns(instance.gridApi);
          if(capacityOnly){
            fireHook('afterAutoGrowCol', insertAt, safeAmount, changeSource);
          }
          refreshColumnFiltersForDataMutation('alter:insert-col');
          renderAg(instance.gridApi);
          if(!capacityOnly){
            fireHook('afterCreateCol', insertAt, safeAmount, changeSource);
            syncOwnerTabPayloadFullData(dataHandle.current, 'table-column-insert', { policy,
              sourceStructure: { axis: 'column', kind: 'splice', beforeSize: previousColumnCount, index: insertAt, remove: 0, insert: safeAmount },
              source: changeSource,
              hotInstance: instance,
              affectsAnalysis
            });
            triggerSchedule('afterCreateCol', { source: changeSource, affectsAnalysis });
          }
        }else if(action === 'remove_col'){
          const previousColumnCount = colCount;
          const removedCols = [];
          for(let r = 0; r < data.length; r++){
            const row = ensureMutableRowAt(data, r);
            for(let k = 0; k < safeAmount; k++){
              row.splice(at, 1);
            }
          }
          for(let k = 0; k < safeAmount; k++){
            removedCols.push(at + k);
          }
          if(Array.isArray(colHeadersSetting)){
            colHeadersSetting.splice(at, safeAmount);
          }
          exclusionController.shiftColsForRemoval(removedCols);
          dataHandle.current = data;
          markFormulaModelDirty('alter:remove-col');
          colCount = Math.max(minimumInputColumns, colCount - safeAmount);
          ensureDims(data, data.length, colCount);
          markDataRevision('alter:remove-col');
          colHeaders = resolveColHeaders(colCount);
          rebuildColumns(instance.gridApi);
          refreshColumnFiltersForDataMutation('alter:remove-col');
          renderAg(instance.gridApi);
          fireHook('afterRemoveCol', at, safeAmount, removedCols, changeSource);
          syncOwnerTabPayloadFullData(dataHandle.current, 'table-column-remove', { policy,
            sourceStructure: { axis: 'column', kind: 'splice', beforeSize: previousColumnCount, index: Math.min(at, previousColumnCount), remove: Math.min(safeAmount, Math.max(0, previousColumnCount - at)), insert: 0 },
            source: changeSource,
            hotInstance: instance,
            affectsAnalysis: true
          });
          triggerSchedule('afterRemoveCol', { source: changeSource });
        }
      },
      populateFromArray(startRow, startCol, block, endRow, endCol, _method, source){
        if(instance.__dataViewsReadOnly === true) return false;
        data = dataHandle.current;
        if(!Array.isArray(block)){
          return;
        }
        const pasteTrace = getPasteTrace(instance);
        if(pasteTrace && !pasteTrace.matrixWriteStarted){
          pasteTrace.matrixWriteStarted = true;
          markPasteTrace(pasteTrace, 'matrix-write-start', {
            rowsBefore: data.length,
            colsBefore: colCount,
            blockRows: block.length,
            blockCols: Array.isArray(block[0]) ? block[0].length : 0
          });
        }
        const sr = Math.max(0, Number(startRow) || 0);
        const sc = Math.max(0, Number(startCol) || 0);
        const dataRows = block.length;
        const dataCols = dataRows > 0 && Array.isArray(block[0]) ? block[0].length : 0;
        const er = Math.max(sr + dataRows - 1, Number(endRow) || (sr + dataRows - 1));
        const ec = Math.max(sc + dataCols - 1, Number(endCol) || (sc + dataCols - 1));
        const physicalRows = Array.from({ length: dataRows }, (_, idx)=>{
          const physical = toPhysicalRowIndex(sr + idx);
          return Number.isInteger(physical) && physical >= 0 ? physical : null;
        });
        const physicalCols = Array.from({ length: dataCols }, (_, idx)=>{
          const physical = toPhysicalColIndex(sc + idx);
          return Number.isInteger(physical) && physical >= 0 ? physical : null;
        });
        const projection = global.Main?.session?.getLinkedSourceProjection?.(instance);
        if(projection){
          const acceptsProjectedEdit = Shared.linkedDatasets.createProjectionEditValidator(projection,
            (row, col) => global.Main.session.canEditLinkedSourceCell(instance, row, col));
          if(physicalRows.some((row, r) => row !== null && physicalCols.some((col, c) => col !== null
            && !acceptsProjectedEdit(row, col, block[r]?.[c])))) return refuseCellMutation();
        }
        const sourceLabel = typeof source === 'string' ? source : 'populateFromArray';
        const preparedEditor = prepareCellProjection(sourceLabel);
        if(!preparedEditor && requiresLinkedCellPreparation(sourceLabel)) return refuseCellMutation();
        const previousRowCount = data.length;
        const previousColCount = colCount;
        if(summaryEditor){
          const lastColumn = Math.max(...physicalCols.filter(Number.isInteger));
          if(!projection && lastColumn >= colCount){
            if(preparedEditor) preparedEditor.ensureCapacity(data.length,lastColumn+1);
            else growSummaryColumns(lastColumn + 1);
          }
          if(physicalRows.some((row, r) => row === null || physicalCols.some((col, c) => col === null
            || !(preparedEditor ? preparedEditor.acceptsCell(row,col,block[r]?.[c])
              : acceptsSourceCell(row, col, block[r]?.[c]))))) return refuseCellMutation();
        }
        const maxPhysicalRow = physicalRows.reduce((acc, value)=>value == null ? acc : Math.max(acc, value), -1);
        const maxPhysicalCol = physicalCols.reduce((acc, value)=>value == null ? acc : Math.max(acc, value), -1);
        const matrix = preparedEditor?.matrix || data;
        const compactHistoryEligible = pasteTransaction?.compactHistoryEligible === true
          && dataRows > 0
          && dataCols > 0
          && dataRows * dataCols >= COMPACT_PASTE_HISTORY_CELL_THRESHOLD
          && physicalRows.every((row, index)=>row === sr + index)
          && physicalCols.every((col, index)=>col === sc + index);
        if(compactHistoryEligible){
          pasteTransaction.compactPatch = {
            axesBefore: captureSourceHistoryGeometry(instance),
            startRow: sr,
            startCol: sc,
            oldRows: block.map((row, rowOffset)=>{
              const sourceRow = data[physicalRows[rowOffset]] || [];
              return row.map((_, colOffset)=>sourceRow[physicalCols[colOffset]] ?? '');
            }),
            newRows: block.map(row=>Array.isArray(row) ? row.slice() : []),
            previousDataRows: previousRowCount,
            nextDataRows: previousRowCount,
            previousColCount,
            nextColCount: previousColCount,
            previousRowSetting: rowCount,
            nextRowSetting: rowCount,
            selectionBefore: pasteTransaction.compactSelectionBefore || null,
            selectionAfter: pasteTransaction.compactSelectionAfter || null,
            changedCells: 0
          };
        }
        if(maxPhysicalRow >= 0 && maxPhysicalCol >= 0){
          if(preparedEditor) preparedEditor.ensureCapacity(Math.max(maxPhysicalRow + 1, rowCount), maxPhysicalCol + 1);
          else ensureCellEditCapacity(matrix, Math.max(maxPhysicalRow + 1, rowCount), maxPhysicalCol + 1);
        }
        if(pasteTransaction?.compactPatch){
          pasteTransaction.compactPatch.nextDataRows = data.length;
          pasteTransaction.compactPatch.nextColCount = colCount;
          pasteTransaction.compactPatch.nextRowSetting = rowCount;
        }
        const changes = [];
        const physicalChanges = [];
        for(let r = 0; r < dataRows; r++){
          const physicalRow = physicalRows[r];
          if(physicalRow == null){
            continue;
          }
          for(let c = 0; c < dataCols; c++){
            const targetRow = sr + r;
            const targetCol = sc + c;
            const physicalCol = physicalCols[c];
            if(physicalCol == null){
              continue;
            }
            const prev = readEditableCell(matrix, physicalRow, physicalCol);
            const next = block[r][c];
            if(prev === next){
              continue;
            }
            const geometry = preparedEditor ? preparedEditor.write(physicalRow,physicalCol,next)
              : writeSourceCell(matrix, physicalRow, physicalCol, next);
            changes.push([targetRow, targetCol, prev, next]);
            if(!pasteTransaction?.compactPatch){
              physicalChanges.push({ row: physicalRow, col: physicalCol, prev, next, ...geometry });
            }
          }
        }
        const publish = ()=>{
          dataHandle.current = data;
          if(changes.length) markDataRevision('populateFromArray');
          syncFormulaModelForVisualChanges(changes, 'populate-from-array');
          if(data.length !== previousRowCount) syncAppendedRowData(instance.gridApi, previousRowCount);
          if(colCount !== previousColCount){
            colHeaders = resolveColHeaders(colCount);
            rebuildColumns(instance.gridApi);
          }
        };
        if(preparedEditor) preparedEditor.afterPublish = publish;
        else publish();
        if(pasteTrace){
          markPasteTrace(pasteTrace, 'matrix-write-end', {
            changedCells: changes.length,
            rowsBefore: previousRowCount,
            rowsAfter: data.length,
            colsBefore: previousColCount,
            colsAfter: colCount
          });
        }
        const isPasteMutation = pasteTransaction !== null;
        if(changes.length){
          if(!preparedEditor) captureLockedMutationChanges(physicalChanges);
          if(isPasteMutation){
            appendPasteChanges(changes, physicalChanges);
          }else{
            const payloadChanges = physicalChanges.map(({row,col,next})=>({row,col,value:next}));
            const affectsAnalysis = changes.some(visualChangeAffectsAnalysis);
            const policy = {};
            const accepted = syncActiveTabPayloadDataChanges(payloadChanges, 'table-data-change', {
              source: sourceLabel, policy,
              hotInstance: instance,
              affectsAnalysis, preparedEditor
            });
            if(preparedEditor && !accepted) return false;
            if(preparedEditor) captureLockedMutationChanges(physicalChanges);
            recordUndoFromPhysicalChanges(sourceLabel, physicalChanges, sourceLabel, policy);
            refreshColumnFiltersForDataMutation('populate-from-array');
            fireHook('afterChange', changes, sourceLabel);
          }
        }
        if(!isPasteMutation){
          fireHook('afterPaste', block, [{ startRow: sr, startCol: sc, endRow: er, endCol: ec }]);
          triggerSchedule('afterPaste', { source: sourceLabel, changes });
        }
        renderAg(instance.gridApi);
      },
      render(){
        renderAg(instance.gridApi);
      },
      refreshHeaderWidths(){
        renderAg(instance.gridApi);
      },
      addHook(name, fn){
        addHook(name, fn);
      },
      isUndoAvailable(){
        return !!undoManager.canUndo(resolveUndoTarget());
      },
      isRedoAvailable(){
        return !!undoManager.canRedo(resolveUndoTarget());
      },
      undo(){
        if(instance.__dataViewsReadOnly === true) return false;
        flushPendingStructuralTransactions('instance.undo');
        return !!undoManager.undo(resolveUndoTarget());
      },
      redo(){
        if(instance.__dataViewsReadOnly === true) return false;
        flushPendingStructuralTransactions('instance.redo');
        return !!undoManager.redo(resolveUndoTarget());
      },
      destroy(){
        instance.__destroyed = true;
        tableHistoryExecutors.delete(instance);
        closeCustomMenu({ reason: 'owner-destroyed' });
        invalidatePendingClipboardMove('destroy', pending => pending?.sourceInstance === instance);
        if(hotNS.__activeClipboardSelectionOwner === instance){
          hotNS.__activeClipboardSelectionOwner = null;
          advanceClipboardOutlineRevision();
        }
        try{
          unregisterPendingUndoTransactionSource();
        }catch(err){
          console.error('Shared.hot pending transaction unregister failed', { debugLabel, err });
        }
        runCleanup();
        const gridApi = instance.gridApi || null;
        instance.gridApi = null;
        instance.columnApi = null;
        if(gridApi && typeof gridApi.destroy === 'function'){
          gridApi.destroy();
        }
      }
      ,
      batch(fn){
        if(typeof fn !== 'function'){
          return;
        }
        batchDepth += 1;
        try{
          fn();
        }finally{
          batchDepth = Math.max(0, batchDepth - 1);
          if(batchDepth === 0){
            flushBatch();
          }
        }
      }
    };
    tableHistoryExecutors.set(instance, (command, direction) => {
      const policy = { direction, delta: command.policy?.delta, editorExtent: command.policy?.editorExtent };
      if((command.kind === 'cells' || command.kind === 'compact-paste') && command.policy?.cellHistory){
        const owner = resolveTabById(instance.__workspaceTabId);
        policy.cellReplay = prepareCanonicalCellReplay(owner?.payload,command.policy.cellHistory,direction);
        if(!policy.cellReplay) return false;
      }
      const state = direction === 'undo' ? command.before : command.after;
      return withUndoLock(direction, () => {
        switch(command.kind){
          case 'cells': return applyRecordedUndoStep(command.step, direction, policy);
          case 'compact-paste': return applyCompactPasteHistory(command.patch, direction, `UndoRedo.${direction}.paste`, policy);
          case 'exclusions': return exclusionController.importState(state);
          case 'filters': applyCapturedFilterState(state, `UndoRedo.${direction}.filter`, { schedule: true }); return true;
          case 'splice': return applySpliceHistory(command,direction, policy);
          case 'permutation': {
            if(!applyColumnPermutation(state,{reason:`${direction}:reorder-columns`,skipSelection:true})) return false;
            const onReplay = direction === 'undo' ? command.onUndo : command.onRedo;
            onReplay?.(state.slice());
            hotOptions.restoreSourceStructureState?.(direction === 'undo' ? command.sourceBefore : command.sourceAfter);
            publishColumnPermutation(`${direction}:reorder-columns`,state,command.updatePayload,
              direction === 'undo' ? command.axesBefore : command.axesAfter, policy);
            return true;
          }
          case 'load':
            if(!applyLoadDataUndoSnapshot(state, `UndoRedo.${direction}.loadData`)) return false;
            hotOptions.restoreSourceStructureState?.(direction === 'undo' ? command.sourceBefore : command.sourceAfter);
            completeLoadDataMutation(`UndoRedo.${direction}.loadData`, `table-history-${direction}`, true,
              direction === 'undo' ? command.axesBefore : command.axesAfter, policy);
            return true;
          default: throw new Error('Unsupported table history command.');
        }
      });
    });
    stampTableOwner(instance, inferTableOwnerFromNodes({
      container,
      wrapper: container?.parentElement || null,
      instance
    }));
    Object.defineProperty(instance, '_data', {
      get(){ return getPublicMatrix(); },
      set(value){
        if(Array.isArray(value)){
          // Preserve the same borrowed-input contract as loadData and
          // updateSettings; never resize or edit a caller-owned matrix.
          data = ensureDims(adoptMatrixForLoad(value, rowCount, colCount), rowCount, colCount);
          dataHandle.current = data;
          markDataRevision('_data-setter');
          markFormulaModelDirty('_data-setter');
          syncRowData(instance.gridApi);
          rebuildColumns(instance.gridApi);
          renderAg(instance.gridApi);
        }
      }
    });
    Object.defineProperty(instance, '_settings', {
      get(){ return { minRows: rowCount, minCols: colCount }; },
      set(value){
        if(!value || typeof value !== 'object'){
          return;
        }
        if(Number.isFinite(value.minRows)){
          rowCount = Math.max(0, Number(value.minRows));
        }
        if(Number.isFinite(value.minCols)){
          colCount = Math.max(minimumInputColumns, Number(value.minCols));
        }
        data = dataHandle.current;
        ensureDims(data, rowCount, colCount);
        dataHandle.current = data;
        markDataRevision('_settings-setter');
        markFormulaModelDirty('_settings-setter');
        syncRowData(instance.gridApi);
        rebuildColumns(instance.gridApi);
        renderAg(instance.gridApi);
      }
    });

    let customContextMenu = null;
    let customContextMenuCleanup = null;
    let customContextMenuKeyboard = null;
    const releaseCustomMenu = menu=>{
      if(!menu || customContextMenu !== menu){
        return false;
      }
      if(menu.dataset?.menuType === 'filter'){
        const trigger = menu.__hotFilterTriggerEl || null;
        trigger?.setAttribute?.('aria-expanded', 'false');
        trigger?.removeAttribute?.('aria-controls');
        const colId = menu.dataset.colId || '';
        if(colId && container?.querySelectorAll){
          const selector = `.ag-header-cell[col-id="${colId}"] .hot-filter-indicator`;
          container.querySelectorAll(selector).forEach(currentTrigger=>{
            currentTrigger.setAttribute('aria-expanded', 'false');
            currentTrigger.removeAttribute('aria-controls');
          });
        }
      }
      if(typeof customContextMenuCleanup === 'function'){
        try{
          customContextMenuCleanup();
        }catch(err){
          // ignore popup cleanup failures
        }
      }
      customContextMenuCleanup = null;
      const keyboard = customContextMenuKeyboard;
      customContextMenuKeyboard = null;
      customContextMenu = null;
      if(menu.parentNode){
        menu.parentNode.removeChild(menu);
      }
      keyboard?.destroy?.();
      return true;
    };
    const closeCustomMenu = (options = {})=>{
      const menu = customContextMenu;
      if(!menu){
        return false;
      }
      const keyboard = customContextMenuKeyboard;
      if(keyboard && !menu.hidden){
        keyboard.close({
          reason: options.reason || 'close',
          restoreFocus: options.restoreFocus === true
        });
      }
      return releaseCustomMenu(menu);
    };
    instance.__hotCloseContextMenuForTab = (tabId, reason = 'owner-changed')=>{
      const ownerTabId = normalizeOwnerTabId(
        instance.__workspaceTabId || instance.__graphitixTabId || instance.__hotWorkspaceTabId
      );
      if(!ownerTabId || ownerTabId !== normalizeOwnerTabId(tabId)){
        return false;
      }
      return closeCustomMenu({ reason });
    };
    const positionCustomPopup = (popup, options = {})=>{
      const doc = container?.ownerDocument || document;
      const win = doc?.defaultView || global;
      const viewportWidth = Number(win?.innerWidth || doc?.documentElement?.clientWidth || 0);
      const viewportHeight = Number(win?.innerHeight || doc?.documentElement?.clientHeight || 0);
      const anchorRect = options.anchorRect || null;
      let left = Number(options.left);
      let top = Number(options.top);
      if(!Number.isFinite(left)){
        left = anchorRect ? anchorRect.left : 4;
      }
      if(!Number.isFinite(top)){
        top = anchorRect ? anchorRect.bottom + 4 : 4;
      }
      const width = popup.offsetWidth || Number(options.width) || 0;
      const height = popup.offsetHeight || Number(options.height) || 0;
      if(viewportWidth > 0 && width > 0){
        left = Math.min(Math.max(4, left), Math.max(4, viewportWidth - width - 4));
      }else{
        left = Math.max(4, left);
      }
      if(viewportHeight > 0 && height > 0){
        const preferredAbove = anchorRect ? (anchorRect.top - height - 4) : null;
        if(anchorRect && top + height > viewportHeight - 4 && Number.isFinite(preferredAbove) && preferredAbove >= 4){
          top = preferredAbove;
        }else{
          top = Math.min(Math.max(4, top), Math.max(4, viewportHeight - height - 4));
        }
      }else{
        top = Math.max(4, top);
      }
      popup.style.left = `${left}px`;
      popup.style.top = `${top}px`;
    };
    const attachPopupDismissHandlers = (popup, options = {})=>{
      const doc = container?.ownerDocument || document;
      const win = doc?.defaultView || global;
      const anchor = options.anchor || null;
      const isWithinPopupOrAnchor = (target)=>{
        if(!target || target.nodeType !== 1){
          return false;
        }
        return popup.contains(target) || !!(anchor && anchor.contains?.(target));
      };
      const handlePointerDown = (event)=>{
        const target = event?.target && event.target.nodeType === 1 ? event.target : null;
        if(!target){
          return;
        }
        if(isWithinPopupOrAnchor(target)){
          return;
        }
        closeCustomMenu({ reason: 'outside-pointer' });
      };
      const handleKeyDown = (event)=>{
        if((event?.key || '') === 'Escape'){
          event.preventDefault?.();
          closeCustomMenu({ reason: 'escape', restoreFocus: !!popup.__hotMenuAnchor });
        }
      };
      const handleViewportChange = (event)=>{
        const target = event?.target && event.target.nodeType === 1 ? event.target : null;
        if(isWithinPopupOrAnchor(target)){
          return;
        }
        const rect = anchor?.isConnected ? anchor.getBoundingClientRect?.() : null;
        const viewportWidth = Number(win?.innerWidth || doc?.documentElement?.clientWidth || 0);
        const viewportHeight = Number(win?.innerHeight || doc?.documentElement?.clientHeight || 0);
        const anchorVisible = rect
          && rect.right > 0
          && rect.left < viewportWidth
          && rect.bottom > 0
          && rect.top < viewportHeight;
        if(anchorVisible){
          // Focus can queue a window scroll; keep the popup attached to its visible trigger.
          positionCustomPopup(popup, {
            anchorRect: rect,
            left: rect.left,
            top: rect.bottom
          });
          return;
        }
        closeCustomMenu({ reason: 'anchor-left-viewport' });
      };
      const handleNestedScroll = event=>{
        if(event?.target === doc){
          return;
        }
        handleViewportChange(event);
      };
      doc.addEventListener('mousedown', handlePointerDown, true);
      doc.addEventListener('keydown', handleKeyDown, true);
      doc.addEventListener('scroll', handleNestedScroll, true);
      win?.addEventListener?.('resize', handleViewportChange, true);
      win?.addEventListener?.('scroll', handleViewportChange, true);
      return ()=>{
        doc.removeEventListener('mousedown', handlePointerDown, true);
        doc.removeEventListener('keydown', handleKeyDown, true);
        doc.removeEventListener('scroll', handleNestedScroll, true);
        win?.removeEventListener?.('resize', handleViewportChange, true);
        win?.removeEventListener?.('scroll', handleViewportChange, true);
      };
    };
    const openCustomMenu = (event, items, preferredFocusTarget = null, options = {})=>{
      closeCustomMenu();
      const doc = container?.ownerDocument || document;
      const focusWindow = doc?.defaultView || global;
      const menu = doc.createElement('div');
      menu.className = 'ag-hot-menu';
      menu.setAttribute('role', 'menu');
      menu.setAttribute('aria-label', options.label || 'Table actions');
      menu.style.position = 'fixed';
      menu.style.zIndex = '9999';
      menu.style.background = '#fff';
      menu.style.border = '1px solid #ccc';
      menu.style.boxShadow = '0 2px 8px rgba(0,0,0,0.15)';
      menu.style.fontSize = '13px';
      menu.style.minWidth = '180px';
      items.forEach(item=>{
        if(item === 'separator'){
          const sep = doc.createElement('div');
          sep.className = 'ag-hot-menu__separator';
          sep.setAttribute('role', 'separator');
          sep.style.borderTop = '1px solid #eee';
          menu.appendChild(sep);
          return;
        }
        const entry = doc.createElement('button');
        entry.type = 'button';
        entry.className = 'ag-hot-menu__item';
        entry.setAttribute('role', typeof item.checked === 'boolean' ? 'menuitemradio' : 'menuitem');
        if(typeof item.checked === 'boolean'){
          entry.setAttribute('aria-checked', String(item.checked));
          entry.setAttribute('aria-label', item.label);
        }
        entry.tabIndex = -1;
        entry.textContent = item.label;
        entry.disabled = item.disabled === true;
        entry.addEventListener('click', ()=>{
          if(item.disabled){ return; }
          // Anchored statistic menus open a modal. Close the menu first so
          // deferred focus restoration cannot steal focus from the dialog.
          if(options.anchor) closeCustomMenu({ reason: 'before-action', restoreFocus: item.checked === true });
          item.action?.();
          if(!options.anchor) closeCustomMenu({ reason: 'action', restoreFocus: true });
        });
        menu.appendChild(entry);
      });
      doc.body.appendChild(menu);
      const anchorRect = options.anchor?.getBoundingClientRect();
      const x = anchorRect?.left ?? event?.clientX ?? 0;
      const y = anchorRect?.bottom ?? event?.clientY ?? 0;
      menu.style.left = `${x}px`;
      menu.style.top = `${y}px`;
      positionCustomPopup(menu, { left: x, top: y, anchorRect });
      customContextMenu = menu;
      if(options.anchor){
        menu.__hotMenuAnchor = options.anchor;
        options.anchor.setAttribute('aria-expanded', 'true');
      }
      const eventTarget = event?.target?.nodeType === 1 ? event.target : null;
      const resolvePreferredFocusTarget = ()=>typeof preferredFocusTarget === 'function'
        ? preferredFocusTarget()
        : preferredFocusTarget;
      const focusTarget = resolvePreferredFocusTarget()
        || eventTarget?.closest?.('.ag-cell, .ag-header-cell, [role="gridcell"], [role="columnheader"]')
        || (container.contains(doc.activeElement) ? doc.activeElement : eventTarget);
      const resolveFocusTarget = ()=>{
        const preferred = resolvePreferredFocusTarget();
        if(preferred?.isConnected){
          return preferred;
        }
        const eventFocusTarget = eventTarget?.closest?.('.ag-cell, .ag-header-cell, [role="gridcell"], [role="columnheader"]');
        if(eventFocusTarget?.isConnected){
          return eventFocusTarget;
        }
        if(focusTarget?.isConnected){
          return focusTarget;
        }
        return container.querySelector('.ag-header-cell[tabindex], .ag-cell[tabindex]');
      };
      let keyboard = null;
      if(typeof Shared.menuKeyboard?.attach === 'function'){
        keyboard = Shared.menuKeyboard.attach(menu, {
          manageTriggerState: false,
          getFocusTarget: resolveFocusTarget,
          onClose: ({ menu: closedMenu, reason })=>{
            releaseCustomMenu(closedMenu);
            if(reason === 'escape' || reason === 'tab' || reason === 'action'){
              const restoreFocus = ()=>{
                const target = resolveFocusTarget();
                if(target?.isConnected && !target.disabled){
                  target.focus?.({ preventScroll: true });
                }
              };
              restoreFocus();
              focusWindow?.requestAnimationFrame?.(restoreFocus);
            }
          }
        });
      }
      customContextMenuKeyboard = keyboard;
      if(options.anchor){
        const detach = attachPopupDismissHandlers(menu, { anchor: options.anchor });
        customContextMenuCleanup = () => { detach(); options.anchor.setAttribute('aria-expanded', 'false'); };
      }else{
        const handleAutoClose = ()=>closeCustomMenu();
        doc.addEventListener('click', handleAutoClose, { once: true });
        customContextMenuCleanup = ()=>doc.removeEventListener('click', handleAutoClose);
      }
      if(focusTarget?.isConnected){
        focusTarget.focus?.({ preventScroll: true });
      }
      if(keyboard){
        keyboard.open(focusTarget);
      }else{
        menu.querySelector('[role="menuitem"]:not(:disabled)')?.focus?.();
      }
    };

    const applyColumnSortState = (colId, nextSort, multiSort)=>{
      const apiRef = instance?.gridApi || null;
      const columnStateApi = instance?.columnApi || apiRef?.columnApi || null;
      const applyColumnState = (apiRef && typeof apiRef.applyColumnState === 'function')
        ? apiRef.applyColumnState.bind(apiRef)
        : (columnStateApi && typeof columnStateApi.applyColumnState === 'function')
          ? columnStateApi.applyColumnState.bind(columnStateApi)
          : null;
      if(!applyColumnState || typeof colId !== 'string' || !colId){
        return false;
      }
      try{
        const payload = {
          state: [{ colId, sort: nextSort || null }]
        };
        if(!multiSort){
          payload.defaultState = { sort: null };
        }
        applyColumnState(payload);
        return true;
      }catch(sortErr){
        if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
          hotDebug('Debug: Shared.hot applyColumnSortState failed', {
            debugLabel,
            colId,
            sort: nextSort || null,
            error: sortErr?.message || String(sortErr)
          });
        }
        return false;
      }
    };
    const getColumnSortState = (colId)=>{
      const apiRef = instance?.gridApi || null;
      const columnStateApi = resolveColumnStateApi(apiRef);
      if(!columnStateApi || typeof columnStateApi.getColumnState !== 'function'){
        return '';
      }
      try{
        const state = columnStateApi.getColumnState() || [];
        const entry = Array.isArray(state) ? state.find(item => item?.colId === colId) : null;
        return entry?.sort === 'asc' || entry?.sort === 'desc' ? entry.sort : '';
      }catch(err){
        return '';
      }
    };

    const openColumnFilterMenu = (anchorEl, colIdx)=>{
      const idx = Number(colIdx);
      if(!Number.isInteger(idx) || idx < 0 || idx >= colCount){
        return;
      }
      const existingColId = customContextMenu?.getAttribute?.('data-col-id') || null;
      const isSameFilterMenu = customContextMenu?.getAttribute?.('data-menu-type') === 'filter'
        && existingColId === `c${idx}`;
      if(isSameFilterMenu){
        closeCustomMenu();
        return;
      }
      closeCustomMenu();
      const doc = container?.ownerDocument || document;
      const colId = `c${idx}`;
      const context = buildColumnFilterContext(idx);
      const currentModel = cloneFilterModel(activeColumnFilters.get(colId));
      const currentSort = getColumnSortState(colId);
      const popup = doc.createElement('div');
      popup.className = 'ag-hot-menu ag-hot-filter-menu';
      popup.setAttribute('data-menu-type', 'filter');
      popup.id = `ag-hot-filter-menu-${++filterPopupIdCounter}`;
      popup.setAttribute('data-col-id', colId);
      popup.setAttribute('role', 'dialog');
      popup.setAttribute('aria-label', `Filter ${colHeaders?.[idx] || toExcelColumnLabel(idx)}`);
      popup.__hotFilterTriggerEl = anchorEl || null;
      anchorEl?.setAttribute?.('aria-controls', popup.id);
      anchorEl?.setAttribute?.('aria-expanded', 'true');
      popup.style.position = 'fixed';
      popup.style.zIndex = '10020';
      popup.style.minWidth = '260px';
      popup.style.maxWidth = '320px';

      const sortSection = doc.createElement('div');
      sortSection.className = 'ag-hot-filter-menu__sort';
      const buildSortButton = (label, sortValue)=>{
        const button = doc.createElement('button');
        button.type = 'button';
        button.className = 'ag-hot-filter-menu__sort-button';
        button.textContent = label;
        const isActive = (sortValue || '') === currentSort;
        button.disabled = sortValue === null ? !currentSort : isActive;
        button.classList.toggle('is-active', isActive);
        button.addEventListener('click', ()=>{
          armSortSelectionSnapshot();
          if(applyColumnSortState(colId, sortValue, false)){
            syncOwnerTabTableUiState(instance, 'table-sort-changed');
            closeCustomMenu();
          }
        });
        return button;
      };
      if(context.columnType === 'numeric'){
        sortSection.appendChild(buildSortButton('Sort smallest to largest', 'asc'));
        sortSection.appendChild(buildSortButton('Sort largest to smallest', 'desc'));
      }else{
        sortSection.appendChild(buildSortButton('Sort A to Z', 'asc'));
        sortSection.appendChild(buildSortButton('Sort Z to A', 'desc'));
      }
      sortSection.appendChild(buildSortButton('Clear sort', null));
      popup.appendChild(sortSection);

      const modeLabel = doc.createElement('label');
      modeLabel.className = 'ag-hot-filter-menu__label';
      modeLabel.textContent = 'Filter';
      popup.appendChild(modeLabel);

      const modeSelect = doc.createElement('select');
      modeSelect.className = 'ag-hot-filter-menu__select';
      const modeOptions = [{ value: FILTER_KIND_SET, label: 'Selected values' }];
      modeOptions.push({ value: 'isBlank', label: 'Is blank' });
      modeOptions.push({ value: 'isNotBlank', label: 'Is not blank' });
      modeOptions.push({ value: 'equals', label: 'Equals' });
      modeOptions.push({ value: 'notEqual', label: 'Does not equal' });
      if(context.columnType !== 'numeric'){
        modeOptions.push({ value: 'contains', label: 'Contains' });
        modeOptions.push({ value: 'notContains', label: 'Does not contain' });
        modeOptions.push({ value: 'startsWith', label: 'Starts with' });
        modeOptions.push({ value: 'endsWith', label: 'Ends with' });
      }
      if(context.columnType !== 'text'){
        modeOptions.push({ value: 'greaterThan', label: 'Greater than' });
        modeOptions.push({ value: 'greaterThanOrEqual', label: 'Greater than or equal' });
        modeOptions.push({ value: 'lessThan', label: 'Less than' });
        modeOptions.push({ value: 'lessThanOrEqual', label: 'Less than or equal' });
        modeOptions.push({ value: 'between', label: 'Between' });
        modeOptions.push({ value: 'topN', label: 'Top N' });
        modeOptions.push({ value: 'aboveAverage', label: 'Above average' });
        modeOptions.push({ value: 'belowAverage', label: 'Below average' });
      }
      modeOptions.forEach(option=>{
        const entry = doc.createElement('option');
        entry.value = option.value;
        entry.textContent = option.label;
        modeSelect.appendChild(entry);
      });
      popup.appendChild(modeSelect);

      const searchInput = doc.createElement('input');
      searchInput.type = 'search';
      searchInput.className = 'ag-hot-filter-menu__search';
      searchInput.placeholder = 'Search values';

      const valueSelectRow = doc.createElement('label');
      valueSelectRow.className = 'ag-hot-filter-menu__check';
      const valueSelectAll = doc.createElement('input');
      valueSelectAll.type = 'checkbox';
      const valueSelectAllText = doc.createElement('span');
      valueSelectAllText.textContent = '(Select all shown)';
      valueSelectRow.appendChild(valueSelectAll);
      valueSelectRow.appendChild(valueSelectAllText);

      const valueSummary = doc.createElement('div');
      valueSummary.className = 'ag-hot-filter-menu__summary';

      const valueList = doc.createElement('div');
      valueList.className = 'ag-hot-filter-menu__values';
      valueList.style.maxHeight = '108px';

      const hint = doc.createElement('div');
      hint.className = 'ag-hot-filter-menu__hint';

      const inputWrap = doc.createElement('div');
      inputWrap.className = 'ag-hot-filter-menu__inputs';
      const valueInput = doc.createElement('input');
      valueInput.type = 'text';
      valueInput.className = 'ag-hot-filter-menu__input';
      valueInput.placeholder = 'Value';
      const valueToInput = doc.createElement('input');
      valueToInput.type = 'text';
      valueToInput.className = 'ag-hot-filter-menu__input';
      valueToInput.placeholder = 'And';
      inputWrap.appendChild(valueInput);
      inputWrap.appendChild(valueToInput);

      popup.appendChild(searchInput);
      popup.appendChild(valueSelectRow);
      popup.appendChild(valueSummary);
      popup.appendChild(valueList);
      popup.appendChild(hint);
      popup.appendChild(inputWrap);

      const footer = doc.createElement('div');
      footer.className = 'ag-hot-filter-menu__footer';
      const applyButton = doc.createElement('button');
      applyButton.type = 'button';
      applyButton.className = 'ag-hot-filter-menu__button';
      applyButton.textContent = 'OK';
      const clearButton = doc.createElement('button');
      clearButton.type = 'button';
      clearButton.className = 'ag-hot-filter-menu__button';
      clearButton.textContent = 'Clear';
      const cancelButton = doc.createElement('button');
      cancelButton.type = 'button';
      cancelButton.className = 'ag-hot-filter-menu__button';
      cancelButton.textContent = 'Cancel';
      footer.appendChild(applyButton);
      footer.appendChild(clearButton);
      footer.appendChild(cancelButton);
      popup.appendChild(footer);

      const focusPreferredField = ()=>{
        const mode = modeSelect.value || FILTER_KIND_SET;
        if(mode === FILTER_KIND_SET && !searchInput.hidden && !searchInput.disabled){
          searchInput.focus?.({ preventScroll: true });
          return;
        }
        if(!inputWrap.hidden && !valueInput.hidden && !valueInput.disabled){
          valueInput.focus?.({ preventScroll: true });
          if(typeof valueInput.setSelectionRange === 'function'){
            valueInput.setSelectionRange(0, valueInput.value.length);
          }
          return;
        }
        modeSelect.focus?.({ preventScroll: true });
      };
      const setPopupSectionVisible = (element, visible)=>{
        if(!element){
          return;
        }
        element.hidden = !visible;
        if(visible){
          element.style.removeProperty('display');
        }else{
          element.style.display = 'none';
        }
      };

      let selectedKeys = new Set(
        currentModel?.kind === FILTER_KIND_SET
          ? normalizeFilterSelectionValues(currentModel.selected)
          : context.uniqueOptions.map(option => option.key)
      );
      const getCurrentSearchNeedle = ()=>String(searchInput.value || '').trim().toLowerCase();
      const getMatchingOptions = ()=>{
        const needle = getCurrentSearchNeedle();
        return context.uniqueOptions.filter(option=>{
          if(!needle){
            return true;
          }
          return option.label.toLowerCase().includes(needle);
        });
      };

      const renderValueList = ()=>{
        const needle = getCurrentSearchNeedle();
        const matching = getMatchingOptions();
        const visible = matching.slice(0, FILTER_MENU_MAX_VISIBLE_VALUES);
        const selectedMatchingCount = matching.filter(option => selectedKeys.has(option.key)).length;
        valueSummary.textContent = needle
          ? `${selectedMatchingCount} of ${matching.length} matching values selected`
          : `${selectedKeys.size} of ${context.uniqueOptions.length} values selected`;
        const allShownSelected = matching.length > 0 && matching.every(option => selectedKeys.has(option.key));
        valueSelectAll.checked = allShownSelected;
        valueSelectAll.indeterminate = !allShownSelected && matching.some(option => selectedKeys.has(option.key));
        valueSelectAll.disabled = matching.length === 0;
        valueSelectAllText.textContent = needle ? '(Select all matching)' : '(Select all)';
        valueList.innerHTML = '';
        visible.forEach(option=>{
          const row = doc.createElement('label');
          row.className = 'ag-hot-filter-menu__check';
          const checkbox = doc.createElement('input');
          checkbox.type = 'checkbox';
          checkbox.checked = selectedKeys.has(option.key);
          checkbox.addEventListener('change', ()=>{
            if(checkbox.checked){
              selectedKeys.add(option.key);
            }else{
              selectedKeys.delete(option.key);
            }
            renderValueList();
          });
          const text = doc.createElement('span');
          text.textContent = option.count > 1 ? `${option.label} (${option.count})` : option.label;
          row.appendChild(checkbox);
          row.appendChild(text);
          valueList.appendChild(row);
        });
        if(matching.length > visible.length){
          hint.classList.remove('is-error');
          hint.textContent = `Showing ${visible.length} of ${matching.length} matching values. Refine the search to narrow the list.`;
        }else if(!matching.length){
          hint.classList.remove('is-error');
          hint.textContent = 'No matching values.';
        }else{
          hint.textContent = '';
          hint.classList.remove('is-error');
        }
      };

      valueSelectAll.addEventListener('change', ()=>{
        getMatchingOptions().forEach(option=>{
          if(valueSelectAll.checked){
            selectedKeys.add(option.key);
          }else{
            selectedKeys.delete(option.key);
          }
        });
        renderValueList();
      });
      searchInput.addEventListener('input', renderValueList);

      const syncModeUi = ()=>{
        const mode = modeSelect.value || FILTER_KIND_SET;
        const isValueMode = mode === FILTER_KIND_SET;
        const isInputlessCondition = mode === 'isBlank'
          || mode === 'isNotBlank'
          || mode === 'aboveAverage'
          || mode === 'belowAverage';
        const useNumericInput = context.columnType === 'numeric'
          && mode !== FILTER_KIND_SET
          && mode !== 'contains'
          && mode !== 'notContains'
          && mode !== 'startsWith'
          && mode !== 'endsWith'
          && !isInputlessCondition;
        const showConditionInputs = !isValueMode && !isInputlessCondition;
        setPopupSectionVisible(searchInput, isValueMode);
        setPopupSectionVisible(valueSummary, isValueMode);
        setPopupSectionVisible(valueSelectRow, isValueMode);
        setPopupSectionVisible(valueList, isValueMode);
        setPopupSectionVisible(inputWrap, showConditionInputs);
        valueInput.type = 'text';
        valueToInput.type = 'text';
        valueInput.inputMode = useNumericInput ? 'decimal' : 'text';
        valueToInput.inputMode = useNumericInput ? 'decimal' : 'text';
        if(useNumericInput){
          valueInput.setAttribute('data-filter-input-mode', 'numeric');
          valueToInput.setAttribute('data-filter-input-mode', 'numeric');
        }else{
          valueInput.removeAttribute('data-filter-input-mode');
          valueToInput.removeAttribute('data-filter-input-mode');
        }
        if(mode === 'topN'){
          valueInput.placeholder = '10';
        }else if(mode === 'between'){
          valueInput.placeholder = 'Minimum';
          valueToInput.placeholder = 'Maximum';
        }else{
          valueInput.placeholder = 'Value';
        }
        setPopupSectionVisible(valueInput, showConditionInputs);
        setPopupSectionVisible(valueToInput, showConditionInputs && mode === 'between');
        if(!isValueMode){
          if(mode === 'topN'){
            hint.textContent = 'Keeps the highest numeric values in this column.';
          }else if((mode === 'aboveAverage' || mode === 'belowAverage') && context.numericValues.length){
            const average = context.numericValues.reduce((sum, value)=>sum + value, 0) / context.numericValues.length;
            hint.textContent = `Column average: ${formatFilterCellValue(average)}`;
          }else{
            hint.textContent = '';
          }
          hint.classList.remove('is-error');
        }
      };

      const currentMode = currentModel?.kind === FILTER_KIND_CONDITION
        ? currentModel.operator
        : FILTER_KIND_SET;
      if(Array.from(modeSelect.options).some(option => option.value === currentMode)){
        modeSelect.value = currentMode;
      }else{
        modeSelect.value = FILTER_KIND_SET;
      }
      valueInput.value = currentModel?.kind === FILTER_KIND_CONDITION ? String(currentModel.value ?? '') : '';
      valueToInput.value = currentModel?.kind === FILTER_KIND_CONDITION ? String(currentModel.valueTo ?? '') : '';
      modeSelect.addEventListener('change', ()=>{
        syncModeUi();
        focusPreferredField();
      });
      syncModeUi();
      renderValueList();

      const applyCurrentFilter = ()=>{
        const mode = modeSelect.value || FILTER_KIND_SET;
        const previousState = captureFilterState();
        let nextModel = null;
        if(mode === FILTER_KIND_SET){
          const availableKeys = context.uniqueOptions.map(option => option.key);
          const needle = getCurrentSearchNeedle();
          const selected = normalizeFilterSelectionValues(
            needle
              ? getMatchingOptions()
                  .filter(option => selectedKeys.has(option.key))
                  .map(option => option.key)
              : Array.from(selectedKeys)
          );
          const allSelected = availableKeys.length > 0 && availableKeys.every(key => selected.indexOf(key) !== -1);
          if(!allSelected){
            nextModel = {
              kind: FILTER_KIND_SET,
              selected
            };
          }
        }else{
          nextModel = cloneFilterModel({
            kind: FILTER_KIND_CONDITION,
            operator: mode,
            value: valueInput.value,
            valueTo: valueToInput.value,
            columnType: context.columnType
          });
          const compiled = nextModel ? buildCompiledColumnFilter(colId, nextModel) : null;
          if(!compiled && nextModel){
            hint.classList.add('is-error');
            hint.textContent = 'Enter a valid filter value.';
            focusPreferredField();
            return;
          }
        }
        if(nextModel){
          activeColumnFilters.set(colId, nextModel);
        }else{
          activeColumnFilters.delete(colId);
        }
        const nextState = captureFilterState();
        if(!areFilterStatesEqual(previousState, nextState)){
          notifyColumnFiltersChanged(`filter:${colId}`);
          recordFilterUndo(`table:${debugLabel}:filter:${colId}`, previousState, captureFilterState());
        }
        closeCustomMenu();
      };

      applyButton.addEventListener('click', applyCurrentFilter);
      clearButton.addEventListener('click', ()=>{
        const previousState = captureFilterState();
        if(activeColumnFilters.has(colId)){
          activeColumnFilters.delete(colId);
          notifyColumnFiltersChanged(`filter-clear:${colId}`);
          recordFilterUndo(`table:${debugLabel}:filter-clear:${colId}`, previousState, captureFilterState());
        }
        closeCustomMenu();
      });
      cancelButton.addEventListener('click', ()=>closeCustomMenu());
      popup.addEventListener('keydown', (event)=>{
        if((event?.key || '') === 'Enter' && !(event.target instanceof HTMLTextAreaElement)){
          event.preventDefault?.();
          applyCurrentFilter();
        }
      });

      const positionAtFilterTrigger = ()=>{
        const anchorRect = anchorEl?.getBoundingClientRect?.() || null;
        positionCustomPopup(popup, {
          anchorRect,
          left: anchorRect?.left,
          top: anchorRect?.bottom
        });
      };
      doc.body.appendChild(popup);
      positionAtFilterTrigger();
      customContextMenu = popup;
      clearButton.disabled = !activeColumnFilters.has(colId);
      focusPreferredField();
      positionAtFilterTrigger();
      customContextMenuCleanup = attachPopupDismissHandlers(popup, { anchor: anchorEl });
    };

    const getDisplayedDataColumnPositions = ()=>{
      const api = instance.gridApi || null;
      const columnApi = instance.columnApi || api?.columnApi || null;
      const getAllDisplayedColumns = (columnApi && typeof columnApi.getAllDisplayedColumns === 'function')
        ? columnApi.getAllDisplayedColumns.bind(columnApi)
        : (api && typeof api.getAllDisplayedColumns === 'function')
          ? api.getAllDisplayedColumns.bind(api)
          : null;
      if(!getAllDisplayedColumns){
        return null;
      }
      try{
        const displayed = getAllDisplayedColumns();
        if(!Array.isArray(displayed) || !displayed.length){
          return null;
        }
        const dataPositions = [];
        const idAt = (col)=>{
          try{
            return typeof col?.getColId === 'function' ? col.getColId() : (col?.colId ?? null);
          }catch(err){
            return null;
          }
        };
        for(let i = 0; i < displayed.length; i++){
          const colId = idAt(displayed[i]);
          if(typeof colId === 'string' && colId.startsWith('c')){
            dataPositions.push({ index: i, colId });
          }
        }
        return dataPositions.length ? dataPositions : null;
      }catch(err){
        return null;
      }
    };

    const getAllDisplayedColumnIds = ()=>{
      const api = instance.gridApi || null;
      const columnApi = instance.columnApi || api?.columnApi || null;
      const getAllDisplayedColumns = (columnApi && typeof columnApi.getAllDisplayedColumns === 'function')
        ? columnApi.getAllDisplayedColumns.bind(columnApi)
        : (api && typeof api.getAllDisplayedColumns === 'function')
          ? api.getAllDisplayedColumns.bind(api)
          : null;
      if(!getAllDisplayedColumns){
        return null;
      }
      try{
        const displayed = getAllDisplayedColumns();
        if(!Array.isArray(displayed) || !displayed.length){
          return null;
        }
        const out = [];
        for(let i = 0; i < displayed.length; i += 1){
          const col = displayed[i];
          const colId = (typeof col?.getColId === 'function') ? col.getColId() : (col?.colId ?? null);
          if(typeof colId === 'string' && colId){
            out.push(colId);
          }
        }
        return out.length ? out : null;
      }catch(err){
        return null;
      }
    };

    const applyDisplayedColumnOrder = (orderedColIds)=>{
      const order = Array.isArray(orderedColIds)
        ? orderedColIds.filter(id => typeof id === 'string' && id)
        : [];
      if(!order.length){
        return false;
      }
      const api = instance.gridApi || null;
      const columnApi = instance.columnApi || api?.columnApi || null;
      const applyColumnState = (columnApi && typeof columnApi.applyColumnState === 'function')
        ? columnApi.applyColumnState.bind(columnApi)
        : (api && typeof api.applyColumnState === 'function')
          ? api.applyColumnState.bind(api)
          : null;
      if(!applyColumnState){
        return false;
      }
      try{
        const state = order.map((colId, index)=>({ colId, order: index }));
        const applied = applyColumnState({ state, applyOrder: true });
        return applied !== false;
      }catch(err){
        return false;
      }
    };

    const hasActiveSorts = ()=>{
      const api = instance.gridApi || null;
      const columnApi = instance.columnApi || api?.columnApi || null;
      const getColumnState = (columnApi && typeof columnApi.getColumnState === 'function')
        ? columnApi.getColumnState.bind(columnApi)
        : (api && typeof api.getColumnState === 'function')
          ? api.getColumnState.bind(api)
          : null;
      if(!getColumnState){
        return false;
      }
      try{
        const state = getColumnState();
        return Array.isArray(state) && state.some(entry => entry?.sort === 'asc' || entry?.sort === 'desc');
      }catch(err){
        return false;
      }
    };

    const hasVisualRowTransforms = ()=>compiledColumnFilters.size > 0 || hasActiveSorts();

    const getMoveColumnState = (colIdx)=>{
      if(isSummaryColumnOrderLocked()) return { canMoveLeft: false, canMoveRight: false };
      if(atomicColumnMoves){
        const groups = resolveColumnGroups();
        const index = groups.findIndex(group => colIdx >= group.startCol && colIdx <= group.endCol);
        const group = groups[index];
        const swap = neighbor => {
          if(!group || !neighbor || neighbor.span !== group.span) return null;
          const order = Array.from({ length: colCount }, (_, col) => col);
          for(let offset = 0; offset < group.span; offset++){
            order[group.startCol + offset] = neighbor.startCol + offset;
            order[neighbor.startCol + offset] = group.startCol + offset;
          }
          return order;
        };
        const leftOrder = swap(groups[index - 1]);
        const rightOrder = swap(groups[index + 1]);
        return { canMoveLeft: !!leftOrder, canMoveRight: !!rightOrder, leftOrder, rightOrder,
          movedColIds: group?.colIds };
      }
      const positions = getDisplayedDataColumnPositions();
      const colId = `c${colIdx}`;
      if(!positions){
        return { colId, canMoveLeft: false, canMoveRight: false, targetIndexLeft: null, targetIndexRight: null };
      }
      const currentDataIdx = positions.findIndex(entry => entry.colId === colId);
      if(currentDataIdx < 0){
        return { colId, canMoveLeft: false, canMoveRight: false, targetIndexLeft: null, targetIndexRight: null };
      }
      const canMoveLeft = currentDataIdx > 0;
      const canMoveRight = currentDataIdx < positions.length - 1;
      return {
        colId,
        canMoveLeft,
        canMoveRight,
        targetIndexLeft: canMoveLeft ? positions[currentDataIdx - 1].index : null,
        targetIndexRight: canMoveRight ? positions[currentDataIdx + 1].index : null
      };
    };

    const moveDisplayedColumnTo = (colId, targetIndex)=>{
      const api = instance.gridApi || null;
      const columnApi = instance.columnApi || api?.columnApi || null;
      const toIndex = Number(targetIndex);
      if(!Number.isInteger(toIndex) || toIndex < 0){
        return false;
      }
      try{
        const moved = (()=>{
          if(columnApi && typeof columnApi.moveColumns === 'function'){
            columnApi.moveColumns([colId], toIndex);
            return true;
          }
          if(columnApi && typeof columnApi.moveColumn === 'function'){
            columnApi.moveColumn(colId, toIndex); // deprecated in AG Grid >=31.1, retained as fallback
            return true;
          }
          if(api && typeof api.moveColumns === 'function'){
            api.moveColumns([colId], toIndex);
            return true;
          }
          if(api && typeof api.moveColumn === 'function'){
            api.moveColumn(colId, toIndex); // deprecated in AG Grid >=31.1, retained as fallback
            return true;
          }
          const ordered = getAllDisplayedColumnIds();
          if(Array.isArray(ordered) && ordered.length){
            const currentIndex = ordered.indexOf(colId);
            if(currentIndex >= 0){
              ordered.splice(currentIndex, 1);
              const insertIndex = Math.max(0, Math.min(toIndex, ordered.length));
              ordered.splice(insertIndex, 0, colId);
              return applyDisplayedColumnOrder(ordered);
            }
          }
          return false;
        })();
        if(!moved){
          return false;
        }
        if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
          hotDebug('Debug: Shared.hot moved displayed column', { debugLabel, colId, toIndex });
        }
        return true;
      }catch(err){
        return false;
      }
    };

    const getFullColumnSelectionColumns = ()=>{
      const normalized = getEffectiveSelectionRange();
      if(!normalized){
        return [];
      }
      const lastRow = Math.max(0, getVisualRowCount() - 1);
      const isFullColumnSelection = normalized.from.row === 0 && normalized.to.row === lastRow;
      if(!isFullColumnSelection){
        return [];
      }
      const cols = [];
      for(let c = normalized.from.col; c <= normalized.to.col; c += 1){
        cols.push(c);
      }
      return cols;
    };

    const getFullRowSelectionRows = ()=>{
      const normalized = getEffectiveSelectionRange();
      if(!normalized){
        return [];
      }
      const lastCol = Math.max(0, colCount - 1);
      const isFullRowSelection = normalized.from.col === 0 && normalized.to.col === lastCol;
      if(!isFullRowSelection){
        return [];
      }
      const rows = [];
      for(let row = normalized.from.row; row <= normalized.to.row; row += 1){
        rows.push(row);
      }
      return rows;
    };

    const isHeaderColumnSelected = (colIdx)=>{
      const idx = Number(colIdx);
      if(!Number.isInteger(idx) || idx < 0){
        return false;
      }
      if(selectedHeaderColumns.has(idx)){
        return true;
      }
      return getFullColumnSelectionColumns().indexOf(idx) !== -1;
    };

    const resolveSelectedColumnGroup = (colIdx)=>{
      const idx = Number(colIdx);
      if(!Number.isInteger(idx) || idx < 0){
        return null;
      }
      if(selectedHeaderColumns.size){
        const selected = Array.from(selectedHeaderColumns)
          .filter(col => Number.isInteger(col) && col >= 0)
          .sort((a, b)=>a - b);
        if(selected.indexOf(idx) !== -1){
          return selected.length ? selected : [idx];
        }
      }
      const rangeCols = getFullColumnSelectionColumns();
      if(!rangeCols.length || idx < rangeCols[0] || idx > rangeCols[rangeCols.length - 1]){
        return [idx];
      }
      return rangeCols;
    };

    const isExactColumnGroupSelected = (group)=>{
      const groupColumns = Array.isArray(group?.columns) ? group.columns : [];
      if(groupColumns.length <= 1){
        return false;
      }
      const selected = selectedHeaderColumns.size
        ? Array.from(selectedHeaderColumns)
        : getFullColumnSelectionColumns();
      if(selected.length !== groupColumns.length){
        return false;
      }
      const selectedSet = new Set(selected);
      return groupColumns.every(col => selectedSet.has(col));
    };

    const resolveHeaderClickColumns = (colIdx, options = {})=>{
      const col = Number(colIdx);
      if(!Number.isInteger(col) || col < 0 || col >= colCount){
        return [];
      }
      const group = resolveColumnGroupForColumn(col);
      if(!group || group.span <= 1 || group.selectionMode !== 'progressive'){
        return [col];
      }
      if(options.extend || options.additive){
        return group.columns.slice();
      }
      return isExactColumnGroupSelected(group) ? [col] : group.columns.slice();
    };

    const resolveHeaderColumnSelectionInfo = (colIdx)=>{
      const selected = resolveSelectedColumnGroup(colIdx) || [];
      const sorted = selected
        .filter(col => Number.isInteger(col) && col >= 0)
        .sort((a, b)=>a - b);
      const count = sorted.length;
      if(!count){
        return { columns: [], contiguous: false, start: 0, count: 0 };
      }
      let contiguous = true;
      for(let i = 1; i < sorted.length; i += 1){
        if(sorted[i] !== sorted[i - 1] + 1){
          contiguous = false;
          break;
        }
      }
      return {
        columns: sorted,
        contiguous,
        start: sorted[0],
        count
      };
    };

    const normalizeSelectedColumnsForMenu = (cols, fallbackColIdx)=>{
      const normalized = Array.isArray(cols)
        ? cols.filter(col => Number.isInteger(col) && col >= 0 && col < colCount)
        : [];
      if(!normalized.length && Number.isInteger(fallbackColIdx) && fallbackColIdx >= 0 && fallbackColIdx < colCount){
        normalized.push(fallbackColIdx);
      }
      return Array.from(new Set(normalized)).sort((a, b)=>a - b);
    };

    const primeHeaderColumnSelectionForMenu = (cols, fallbackColIdx)=>{
      const selectedCols = normalizeSelectedColumnsForMenu(cols, fallbackColIdx);
      if(!selectedCols.length){
        return [];
      }
      const firstCol = selectedCols[0];
      const lastCol = selectedCols[selectedCols.length - 1];
      const lastRow = Math.max(0, getVisualRowCount() - 1);
      clearGridCellFocus(instance.gridApi);
      focusGridContainer();
      clearSelectedHeaderRows();
      selectedHeaderColumns = new Set(selectedCols);
      setLastRange({ from: { row: 0, col: firstCol }, to: { row: lastRow, col: lastCol } });
      renderAg(instance.gridApi);
      fireHook('afterSelectionEnd', 0, firstCol, lastRow, lastCol);
      return selectedCols;
    };
    const primeCellSelectionForMenu = (range, fallbackCell)=>{
      const normalized = normalizeRange(range)
        || (fallbackCell && Number.isInteger(fallbackCell.row) && Number.isInteger(fallbackCell.col)
          ? normalizeRange({ from: fallbackCell, to: fallbackCell })
          : null);
      if(!normalized){
        return null;
      }
      clearGridCellFocus(instance.gridApi);
      focusGridContainer();
      clearSelectedHeaderColumns();
      clearSelectedHeaderRows();
      setLastRange(normalized);
      renderAg(instance.gridApi);
      fireHook('afterSelectionEnd', normalized.from.row, normalized.from.col, normalized.to.row, normalized.to.col);
      return normalized;
    };

    // Menu paste and the keyboard shortcut must enter the same transaction.
    // This bridge is assigned when the table-local paste handler is created.
    // The clipboard has already been read as plain text at this point.
    let pasteTextTransaction = null;
    const dispatchPasteWithText = (text, options = {})=>{
      if(typeof text !== 'string' || !text || typeof pasteTextTransaction !== 'function'){
        return false;
      }
      pasteTextTransaction(text, options);
      return true;
    };

    const linkedSummaryAxisMenuItems = col => {
      const session = global.Main?.session, items = [];
      for(const axis of ['condition','dataset']){
        if(!session?.canAlterLinkedSummaryAxis?.(instance,col,axis)) continue;
        const alter = action => () => {
          if(!session.alterLinkedSummaryAxis(instance,col,axis,action)) global.alert?.(`This linked ${axis} edit is not available.`);
        };
        const scope = axis === 'condition' ? 'all linked graphs' : 'select in this graph';
        items.push({label:`Insert ${axis} before (${scope})`,action:alter('before')},
          {label:`Insert ${axis} after (${scope})`,action:alter('after')},
          {label:`Delete ${axis} from linked source`,disabled:!session.canAlterLinkedSummaryAxis(instance,col,axis,'delete'),action:alter('delete')}, 'separator');
      }
      return items;
    };

    const openColumnHeaderMenu = (event, colIdx)=>{
      const idx = Number(colIdx);
      if(!Number.isInteger(idx) || idx < 0){
        return;
      }
      const moveState = getMoveColumnState(idx);
      const headerSelection = resolveHeaderColumnSelectionInfo(idx);
      const selectedCols = normalizeSelectedColumnsForMenu(headerSelection.columns, idx);
      const selectionSpan = resolveSelectedColumnSpanForHeader(idx);
      const canDelete = selectionSpan.count > 0;
      const insertLabelCount = selectionSpan.count || 1;
      const selectionStart = selectionSpan.start;
      const selectionEnd = selectionSpan.start + selectionSpan.count - 1;
      const canExclude = selectedCols.some(col => !exclusionController.isColumnExcluded(col));
      const canInclude = selectedCols.some(col => exclusionController.isColumnExcluded(col));
      const canPaste = !!(navigator?.clipboard && typeof navigator.clipboard.readText === 'function');
      const pluralSuffix = selectedCols.length === 1 ? '' : 's';
      const items = [
        {
          label: `Insert ${insertLabelCount} column(s) before`,
          disabled: !!summaryEditor || selectionSpan.count <= 0,
          action: ()=>{
            instance.spliceSourceColumns(selectionStart,insertLabelCount,true);
          }
        },
        {
          label: `Insert ${insertLabelCount} column(s) after`,
          disabled: !!summaryEditor || selectionSpan.count <= 0,
          action: ()=>{
            instance.spliceSourceColumns(selectionEnd+1,insertLabelCount,true);
          }
        },
        {
          label: `Delete ${selectionSpan.count || 1} column(s)`,
          disabled: !!summaryEditor || !canDelete,
          action: ()=>{
            instance.spliceSourceColumns(selectionStart,selectionSpan.count || 1,false);
          }
        },
        'separator',
        {
          label: atomicColumnMoves ? 'Move column group left' : 'Move column left',
          disabled: !moveState.canMoveLeft,
          action: ()=>{
            if(atomicColumnMoves){
              if(moveState.leftOrder) applyDataColumnOrder(moveState.leftOrder, { reason: 'columnMenuMove', movedColIds: moveState.movedColIds });
            }else if(moveDisplayedColumnTo(moveState.colId, moveState.targetIndexLeft)){
              commitDisplayedColumnOrderToData('columnMenuMove', [moveState.colId]);
            }
          }
        },
        {
          label: atomicColumnMoves ? 'Move column group right' : 'Move column right',
          disabled: !moveState.canMoveRight,
          action: ()=>{
            if(atomicColumnMoves){
              if(moveState.rightOrder) applyDataColumnOrder(moveState.rightOrder, { reason: 'columnMenuMove', movedColIds: moveState.movedColIds });
            }else if(moveDisplayedColumnTo(moveState.colId, moveState.targetIndexRight)){
              commitDisplayedColumnOrderToData('columnMenuMove', [moveState.colId]);
            }
          }
        },
        'separator',
        {
          label: `Copy column${pluralSuffix}`,
          disabled: !selectedCols.length,
          action: ()=>{
            primeHeaderColumnSelectionForMenu(selectedCols, idx);
            copySelectionToClipboard();
          }
        },
        {
          label: `Cut column${pluralSuffix}`,
          disabled: !selectedCols.length,
          action: ()=>{
            primeHeaderColumnSelectionForMenu(selectedCols, idx);
            cutSelectionToClipboard();
          }
        },
        {
          label: `Paste into column${pluralSuffix}`,
          disabled: !selectedCols.length || !canPaste,
          action: async ()=>{
            const colsToUse = primeHeaderColumnSelectionForMenu(selectedCols, idx);
            if(!colsToUse.length){
              return;
            }
            const ownership = captureClipboardOwner(instance, container);
            const selectionSnapshot = normalizeRange(getEffectiveSelectionRange());
            let text = '';
            try{
              text = await navigator.clipboard.readText();
            }catch(err){
              console.error('Shared.hot AG header menu paste read failed', err);
              return;
            }
            if(!text || !isCurrentClipboardOwner(instance, container, ownership,
              { requireActiveTab: false, allowDisconnectedOwner: true, allowGenerationAdvance: true })){
              return;
            }
            dispatchPasteWithText(text, {
              asyncClipboard: true,
              clipboardText: text,
              clipboardSource: 'navigator.clipboard.readText',
              selectionSnapshot,
              selectedColumnsSnapshot: colsToUse,
              pasteOwner: ownership,
              requireActiveTab: false,
              allowGenerationAdvance: true,
              source: 'clipboard'
            });
          }
        },
        'separator',
        {
          label: `Exclude column${pluralSuffix} from analysis`,
          disabled: !canExclude,
          action: ()=>{
            return applyExclusionChange(`table:${debugLabel}:exclude-col`, ()=>exclusionController.markColumns(selectedCols, true));
          }
        }
      ];
      items.unshift(...linkedSummaryAxisMenuItems(idx));
      if(canInclude){
        items.push({
          label: `Include column${pluralSuffix} in analysis`,
          disabled: false,
          action: ()=>{
            return applyExclusionChange(`table:${debugLabel}:include-col`, ()=>exclusionController.markColumns(selectedCols, false));
          }
        });
      }
      const headerFocusTarget = ()=>container.querySelector(`.ag-header-cell[col-id="c${idx}"] .hot-header-action`)
        || container.querySelector(`.ag-header-cell[col-id="c${idx}"]`);
      openCustomMenu(event, items, headerFocusTarget);
    };

    const startColumnHandleDrag = (colIds)=>{
      if(isSummaryColumnOrderLocked()) return;
      const list = Array.isArray(colIds) ? colIds.filter(id => typeof id === 'string' && id.startsWith('c')) : [];
      if(!list.length){
        return;
      }
      isColumnHandleDragging = true;
      columnHandleDragColIds = Array.from(new Set(list));
      columnHandleLastTargetIndex = null;
      pendingColumnHandleMoveIndex = null;
      columnHandleMoveRafPending = false;
      syncPendingColumnReorderTransaction();
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        hotDebug('Debug: Shared.hot column handle drag start', { debugLabel, colIds: columnHandleDragColIds.slice() });
      }
    };

    const stopColumnHandleDrag = ()=>{
      if(!isColumnHandleDragging){
        return;
      }
      const movedCols = Array.isArray(columnHandleDragColIds) ? columnHandleDragColIds.slice() : null;
      isColumnHandleDragging = false;
      columnHandleDragColIds = null;
      columnHandleLastTargetIndex = null;
      pendingColumnHandleMoveIndex = null;
      columnHandleMoveRafPending = false;
      syncPendingColumnReorderTransaction();
      const committed = commitDisplayedColumnOrderToData('columnHandleDrag', movedCols);
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        hotDebug('Debug: Shared.hot column handle drag end', {
          debugLabel,
          colIds: movedCols || null,
          committed
        });
      }
    };

    const moveDisplayedColumnsTo = (colIds, targetIndex)=>{
      const ids = Array.isArray(colIds) ? colIds.filter(id => typeof id === 'string' && id.startsWith('c')) : [];
      if(!ids.length){
        return false;
      }
      const api = instance.gridApi || null;
      const columnApi = instance.columnApi || api?.columnApi || null;
      const toIndex = Number(targetIndex);
      if(!Number.isInteger(toIndex) || toIndex < 0){
        return false;
      }
      if(atomicColumnMoves){
        const displayed = getAllDisplayedColumnIds();
        if(!Array.isArray(displayed)) return false;
        const moving = new Set(ids);
        const remaining = displayed.filter(colId => !moving.has(colId));
        const next = remaining.slice(0, toIndex).concat(ids, remaining.slice(toIndex));
        const order = next.filter(colId => /^c\d+$/.test(colId)).map(colId => Number(colId.slice(1)));
        if(order.length !== colCount || !isColumnPermutationAllowed(order)) return false;
      }
      try{
        const moved = (()=>{
          if(columnApi && typeof columnApi.moveColumns === 'function'){
            columnApi.moveColumns(ids, toIndex);
            return true;
          }
          if(api && typeof api.moveColumns === 'function'){
            api.moveColumns(ids, toIndex);
            return true;
          }
          const ordered = getAllDisplayedColumnIds();
          if(Array.isArray(ordered) && ordered.length){
            const idSet = new Set(ids);
            const moving = ordered.filter(colId => idSet.has(colId));
            if(moving.length){
              const remaining = ordered.filter(colId => !idSet.has(colId));
              const insertIndex = Math.max(0, Math.min(toIndex, remaining.length));
              const nextOrder = remaining.slice(0, insertIndex).concat(moving).concat(remaining.slice(insertIndex));
              return applyDisplayedColumnOrder(nextOrder);
            }
          }
          if(ids.length === 1){
            return moveDisplayedColumnTo(ids[0], toIndex);
          }
          return false;
        })();
        if(!moved){
          return false;
        }
        if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
          hotDebug('Debug: Shared.hot moved displayed columns', { debugLabel, colIds: ids.slice(), toIndex });
        }
        return true;
      }catch(err){
        return false;
      }
    };

    const snapColumnHandleTargetBeforeToGroupBoundary = (targetBefore, hoverColId, positions, movingColIds)=>{
      const target = Number(targetBefore);
      if(!Number.isInteger(target) || !Array.isArray(positions) || !positions.length){
        return targetBefore;
      }
      const movingSet = new Set(Array.isArray(movingColIds) ? movingColIds : []);
      const groups = resolveColumnGroups();
      if(!groups.length){
        return targetBefore;
      }
      const positionsById = new Map();
      positions.forEach(entry => {
        if(entry?.colId && Number.isInteger(entry.index)){
          positionsById.set(entry.colId, entry);
        }
      });
      const resolveDisplayedGroup = (group)=>{
        const groupColIds = Array.isArray(group?.colIds)
          ? group.colIds
          : (Array.isArray(group?.columns) ? group.columns.map(col => `c${col}`) : []);
        const entries = groupColIds
          .filter(colId => !movingSet.has(colId))
          .map(colId => positionsById.get(colId))
          .filter(entry => entry && Number.isInteger(entry.index))
          .sort((a, b)=>a.index - b.index);
        if(entries.length <= 1){
          return null;
        }
        return {
          minIndex: entries[0].index,
          maxIndex: entries[entries.length - 1].index,
          colIds: entries.map(entry => entry.colId)
        };
      };

      if(typeof hoverColId === 'string' && hoverColId.startsWith('c') && !movingSet.has(hoverColId)){
        const hoverCol = Number(hoverColId.slice(1));
        const hoverGroup = resolveColumnGroupForColumn(hoverCol);
        const displayedGroup = resolveDisplayedGroup(hoverGroup);
        const hoverEntry = positionsById.get(hoverColId);
        if(displayedGroup && hoverEntry){
          return target > hoverEntry.index
            ? displayedGroup.maxIndex + 1
            : displayedGroup.minIndex;
        }
      }

      for(let i = 0; i < groups.length; i += 1){
        const displayedGroup = resolveDisplayedGroup(groups[i]);
        if(!displayedGroup){
          continue;
        }
        const beforeGroup = displayedGroup.minIndex;
        const afterGroup = displayedGroup.maxIndex + 1;
        if(target > beforeGroup && target < afterGroup){
          const midpoint = beforeGroup + ((afterGroup - beforeGroup) / 2);
          return target <= midpoint ? beforeGroup : afterGroup;
        }
      }
      return targetBefore;
    };

    const getDisplayedDataColumnOrder = ()=>{
      let stateOrder = null;
      const columnStateApi = resolveColumnStateApi(instance.gridApi || null);
      if(columnStateApi && typeof columnStateApi.getColumnState === 'function'){
        try{
          const state = columnStateApi.getColumnState() || [];
          stateOrder = state
            .map(entry => entry?.colId)
            .filter(id => typeof id === 'string' && id.startsWith('c'));
          if(stateOrder.length !== colCount){
            stateOrder = null;
          }
        }catch(err){
          stateOrder = null;
        }
      }
      const positions = getDisplayedDataColumnPositions();
      if(!positions){
        return stateOrder;
      }
      const positionOrder = positions.map(entry => entry.colId).filter(id => typeof id === 'string' && id.startsWith('c'));
      const isIdentityOrder = (order)=>Array.isArray(order) && order.length === colCount && order.every((colId, idx)=>colId === `c${idx}`);
      if(stateOrder && !isIdentityOrder(stateOrder)){
        return stateOrder;
      }
      if(positionOrder.length){
        return positionOrder;
      }
      return stateOrder;
    };

    const clearDeferredColumnMoveCommit = ()=>{
      if(pendingDeferredColumnMoveCommitId == null){
        pendingDeferredColumnMoveCommitRunner = null;
        return;
      }
      const docLocal = container?.ownerDocument || document;
      const winLocal = docLocal?.defaultView || global;
      try{
        if(typeof winLocal?.cancelAnimationFrame === 'function'){
          winLocal.cancelAnimationFrame(pendingDeferredColumnMoveCommitId);
        }else{
          winLocal?.clearTimeout?.(pendingDeferredColumnMoveCommitId);
        }
      }catch(err){
        // ignore cleanup failures
      }
      pendingDeferredColumnMoveCommitId = null;
      pendingDeferredColumnMoveCommitRunner = null;
    };
    const hasDisplayedColumnOrderPendingCommit = ()=>{
      if(suppressColumnMoveCommitDepth !== 0){
        return false;
      }
      const currentOrder = getDisplayedDataColumnOrder();
      if(!Array.isArray(currentOrder) || currentOrder.length !== colCount){
        return false;
      }
      for(let idx = 0; idx < currentOrder.length; idx += 1){
        if(currentOrder[idx] !== `c${idx}`){
          return true;
        }
      }
      return false;
    };
    const syncPendingColumnReorderTransaction = ()=>{
      syncStructuralUndoTransaction('column-reorder', isColumnHandleDragging || pendingDeferredColumnMoveCommitId != null || hasDisplayedColumnOrderPendingCommit(), ()=>({
        label: `table:${debugLabel}:pending-column-reorder`,
        flush: ()=>{
          if(isColumnHandleDragging){
            stopColumnHandleDrag();
            return true;
          }
          if(hasDisplayedColumnOrderPendingCommit()){
            return commitDisplayedColumnOrderToData('pending-column-reorder-flush');
          }
          return flushDeferredColumnMoveCommit();
        }
      }));
    };
    const flushDeferredColumnMoveCommit = ()=>{
      if(pendingDeferredColumnMoveCommitId == null || typeof pendingDeferredColumnMoveCommitRunner !== 'function'){
        return false;
      }
      const runner = pendingDeferredColumnMoveCommitRunner;
      clearDeferredColumnMoveCommit();
      syncPendingColumnReorderTransaction();
      runner();
      return true;
    };

    const scheduleDeferredColumnMoveCommit = (reason, movedColIds, attempt = 0)=>{
      if(pendingDeferredColumnMoveCommitId != null){
        if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
          hotDebug('Debug: Shared.hot deferred column move commit already scheduled', {
            debugLabel,
            reason: reason || null,
            movedColIds: Array.isArray(movedColIds) ? movedColIds.slice() : null,
            attempt
          });
        }
        return;
      }
      const docLocal = container?.ownerDocument || document;
      const winLocal = docLocal?.defaultView || global;
      const run = ()=>{
        pendingDeferredColumnMoveCommitId = null;
        pendingDeferredColumnMoveCommitRunner = null;
        syncPendingColumnReorderTransaction();
        if(isColumnHandleDragging || suppressColumnMoveCommitDepth !== 0){
          if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
            hotDebug('Debug: Shared.hot deferred column move commit skipped (guard)', {
              debugLabel,
              reason: reason || null,
              isColumnHandleDragging,
              suppressColumnMoveCommitDepth,
              attempt
            });
          }
          return;
        }
        const displayedOrder = getDisplayedDataColumnOrder();
        const orderReady = !!(displayedOrder && displayedOrder.length === colCount);
        if(!orderReady && attempt < (MAX_DEFERRED_COLUMN_MOVE_COMMIT_ATTEMPTS - 1)){
          if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
            hotDebug('Debug: Shared.hot deferred column move commit postponed (displayed order not ready)', {
              debugLabel,
              reason: reason || null,
              attempt,
              displayedOrderLength: Array.isArray(displayedOrder) ? displayedOrder.length : null,
              colCount
            });
          }
          scheduleDeferredColumnMoveCommit(reason, movedColIds, attempt + 1);
          return;
        }
        const committed = commitDisplayedColumnOrderToData(reason || 'ag-column-moved:deferred', movedColIds);
        if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
          hotDebug('Debug: Shared.hot deferred column move commit result', {
            debugLabel,
            reason: reason || null,
            committed,
            movedColIds: Array.isArray(movedColIds) ? movedColIds.slice() : null,
            attempt,
            orderReady
          });
        }
        // A rejected or identity permutation has no data change to publish.
      };
      pendingDeferredColumnMoveCommitRunner = run;
      if(typeof winLocal?.requestAnimationFrame === 'function'){
        pendingDeferredColumnMoveCommitId = winLocal.requestAnimationFrame(run);
      }else{
        pendingDeferredColumnMoveCommitId = winLocal?.setTimeout?.(run, 0) || null;
      }
      syncPendingColumnReorderTransaction();
    };
    refreshPendingStructuralTransactions = ()=>{
      syncPendingColumnReorderTransaction();
    };

    const applyColumnPermutationToData = (permutationOldByNew)=>{
      if(!Array.isArray(permutationOldByNew) || permutationOldByNew.length === 0){
        return false;
      }
      const permutationLength = permutationOldByNew.length;
      // Allow replaying historical column permutations even if the table has
      // grown since the permutation was recorded (extra trailing columns keep
      // identity mapping). Shrink is not replay-safe.
      if(permutationLength > colCount){
        return false;
      }
      const permutation = Array.from(permutationOldByNew, Number);
      if(!isColumnPermutationAllowed(permutation)) return false;

      const columnStateApi = resolveColumnStateApi(instance.gridApi);
      const columnState = columnStateApi?.getColumnState?.() || [];
      const preservedWidths = captureColumnWidths(instance.gridApi);
      const matrix = dataHandle.current;
      for(let r = 0; r < matrix.length; r++){
        const row = Array.isArray(matrix[r]) ? matrix[r] : [];
        const nextRow = new Array(Math.max(row.length, colCount));
        for(let c = 0; c < nextRow.length; c++){
          const oldIndex = c < permutationLength ? permutation[c] : c;
          nextRow[c] = (oldIndex < row.length) ? row[oldIndex] : '';
        }
        matrix[r] = nextRow;
      }
      dataHandle.current = matrix;
      markDataRevision('column-permutation');
      markFormulaModelDirty('column-permutation');

      if(Array.isArray(colHeadersSetting)){
        try{
          const nextHeaders = new Array(colHeadersSetting.length);
          for(let c = 0; c < colHeadersSetting.length; c++){
            const oldIndex = c < permutationLength ? permutation[c] : c;
            nextHeaders[c] = (oldIndex < colHeadersSetting.length) ? colHeadersSetting[oldIndex] : toExcelColumnLabel(c);
          }
          colHeadersSetting = nextHeaders;
        }catch(err){
          // ignore
        }
      }
      colHeaders = resolveColHeaders(colCount);

      const exclusionState = exclusionController.exportState();
      const oldToNew = new Map();
      for(let newIdx = 0; newIdx < permutationLength; newIdx++){
        oldToNew.set(permutation[newIdx], newIdx);
      }
      for(let idx = permutationLength; idx < colCount; idx++){
        oldToNew.set(idx, idx);
      }
      // Physical cN IDs are regenerated after the matrix moves. Metadata
      // belonging to a column must follow the same old-to-new mapping.
      const remapColId = colId => {
        if(!/^c\d+$/.test(colId)) return colId;
        const newIndex = oldToNew.get(Number(colId.slice(1)));
        return Number.isInteger(newIndex) ? `c${newIndex}` : colId;
      };
      const remapColumnMap = map => new Map(Array.from(map, ([id, value]) => [remapColId(id), value]));
      const nextWidths = preservedWidths ? remapColumnMap(preservedWidths) : null;
      const nextSort = columnState.filter(entry => /^c\d+$/.test(entry.colId))
        .map(entry => ({ colId: remapColId(entry.colId), sort: entry.sort ?? null, sortIndex: entry.sortIndex ?? null }));
      const hasSort = nextSort.some(entry => entry.sort != null);
      activeColumnFilters = remapColumnMap(activeColumnFilters);
      const nextExcludedCols = (Array.isArray(exclusionState?.cols) ? exclusionState.cols : [])
        .map(oldIdx => oldToNew.get(oldIdx))
        .filter(idx => Number.isInteger(idx) && idx >= 0);
      const nextExcludedCells = (Array.isArray(exclusionState?.cells) ? exclusionState.cells : [])
        .map(cell => ({ row: cell?.row ?? cell?.[0], col: oldToNew.get(cell?.col ?? cell?.[1]) }))
        .filter(cell => Number.isInteger(cell.row) && cell.row >= 0 && Number.isInteger(cell.col) && cell.col >= 0);
      exclusionController.importState({
        rows: Array.isArray(exclusionState?.rows) ? exclusionState.rows : [],
        cols: nextExcludedCols,
        cells: nextExcludedCells
      }, {
        silent: true,
        source: 'column-permutation'
      });

      // Reset column state to default c0.. ordering (data has been permuted to match the requested order).
      // Guard against recursive reorder commits from AG Grid move events fired by internal updates.
      suppressColumnMoveCommitDepth += 1;
      try{
        rebuildColumns(instance.gridApi, nextWidths);
        if(hasSort) columnStateApi.applyColumnState({ state: nextSort, applyOrder: false });
        refreshColumnFiltersForDataMutation('column-permutation');
        renderAg(instance.gridApi);
      }finally{
        suppressColumnMoveCommitDepth = Math.max(0, suppressColumnMoveCommitDepth - 1);
      }
      return true;
    };

    const applyColumnPermutation = (permutationOldByNew, options)=>{
      const reason = options?.reason || null;
      const movedColIds = Array.isArray(options?.movedColIds) ? options.movedColIds : null;
      const skipSelection = options?.skipSelection === true;

      const applied = applyColumnPermutationToData(permutationOldByNew);
      if(!applied){
        return false;
      }

      if(!skipSelection && Array.isArray(movedColIds) && movedColIds.length){
        const permutation = permutationOldByNew.map(idx => Number(idx));
        const oldToNew = new Map();
        for(let newIdx = 0; newIdx < permutation.length; newIdx++){
          oldToNew.set(permutation[newIdx], newIdx);
        }
        const movedOld = movedColIds
          .map(id => Number(String(id).slice(1)))
          .filter(idx => Number.isInteger(idx) && idx >= 0);
        const movedNew = movedOld.map(oldIdx => oldToNew.get(oldIdx)).filter(idx => Number.isInteger(idx) && idx >= 0);
        if(movedNew.length){
          const minNew = Math.min(...movedNew);
          const maxNew = Math.max(...movedNew);
          const lastRow = Math.max(0, getVisualRowCount() - 1);
          setLastRange({ from: { row: 0, col: minNew }, to: { row: lastRow, col: maxNew } });
          renderAg(instance.gridApi);
        }
      }

      fireHook('afterColumnMove', null, null, null, true, true, permutationOldByNew.slice(), reason || 'columnPermutation');
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        hotDebug('Debug: Shared.hot applied column permutation', { debugLabel, reason: reason || null });
      }
      return true;
    };

    const publishColumnPermutation = (source, permutation, updatePayload, sourceAxesRestore, policy) => {
      syncOwnerTabPayloadFullData(dataHandle.current, 'table-column-reorder', {
        source, hotInstance: instance, affectsAnalysis: true, captureTableUi: true,
        sourceStructure: { axis: 'column', kind: 'permutation', beforeSize: permutation.length, oldByNew: permutation },
        policy, sourceAxesRestore, updatePayload
      });
      triggerSchedule('afterColumnMove', { source });
    };

    const commitDisplayedColumnOrderToData = (reason, movedColIds, transactionOptions = {})=>{
      const currentOrder = getDisplayedDataColumnOrder();
      if(!currentOrder || currentOrder.length !== colCount){
        if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
          hotDebug('Debug: Shared.hot column order commit skipped (invalid displayed order)', {
            debugLabel,
            reason: reason || null,
            hasOrder: !!currentOrder,
            displayedOrderLength: Array.isArray(currentOrder) ? currentOrder.length : null,
            colCount
          });
        }
        return false;
      }
      const permutationOldByNew = currentOrder.map(id => Number(id.slice(1)));
      if(!isColumnPermutationAllowed(permutationOldByNew)){
        // A drag may have already moved the vendor's display columns. Reject
        // before touching the source or history, and restore its projection.
        suppressColumnMoveCommitDepth += 1;
        try{
          applyDisplayedColumnOrder(Array.from({ length: colCount }, (_, col) => `c${col}`));
        }finally{
          suppressColumnMoveCommitDepth -= 1;
        }
        if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
          hotDebug('Debug: Shared.hot column order commit skipped (invalid permutation)', {
            debugLabel,
            reason: reason || null,
            currentOrder: currentOrder.slice(),
            permutationOldByNew: permutationOldByNew.slice()
          });
        }
        return false;
      }
      const isIdentity = permutationOldByNew.every((oldIdx, newIdx)=>oldIdx === newIdx);
      if(isIdentity){
        if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
          hotDebug('Debug: Shared.hot column order commit skipped (identity)', {
            debugLabel,
            reason: reason || null,
            currentOrder: currentOrder.slice()
          });
        }
        return false;
      }

      const session = global.Main?.session;
      if(session?.isLinkedTableSource?.(instance)){
        // The AG Grid move was a preview. Put physical IDs back before the
        // session captures its owner-local metadata and commits the source.
        suppressColumnMoveCommitDepth += 1;
        try{
          applyDisplayedColumnOrder(Array.from({length: colCount}, (_, col) => `c${col}`));
        }finally{
          suppressColumnMoveCommitDepth -= 1;
        }
        if(!session.reorderLinkedSourceColumns(instance, permutationOldByNew, reason || 'column-order')){
          global.alert?.('This linked table layout does not yet support coordinated column reordering. Detach the table to reorder independently.');
          return false;
        }
        triggerSchedule('afterColumnMove', { source: reason || 'column-order' });
        return true;
      }

      const inverse = new Array(permutationOldByNew.length);
      for(let newIdx = 0; newIdx < permutationOldByNew.length; newIdx++){
        inverse[permutationOldByNew[newIdx]] = newIdx;
      }

      const sourceStateBefore = captureTableSourceState();
      const axesBefore = captureSourceHistoryGeometry(instance);
      const applied = applyColumnPermutation(permutationOldByNew, { reason: reason || 'columnOrderCommit', movedColIds });
      if(!applied){
        if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
          hotDebug('Debug: Shared.hot column order commit failed (apply permutation failed)', {
            debugLabel,
            reason: reason || null,
            permutationOldByNew: permutationOldByNew.slice()
          });
        }
        return false;
      }
      transactionOptions.onApplied?.(permutationOldByNew.slice());
      const policy = {};
      publishColumnPermutation(reason || 'column-order',permutationOldByNew,transactionOptions.updatePayload, null, policy);

      const undoLabel = `table:${debugLabel}:reorder-columns`;
      recordEditorCommand(undoLabel, { kind: 'permutation', policy, before: inverse, after: permutationOldByNew,
        sourceBefore: sourceStateBefore, sourceAfter: captureTableSourceState(),
        axesBefore, axesAfter: captureSourceHistoryGeometry(instance),
        updatePayload: transactionOptions.updatePayload, onUndo: transactionOptions.onUndo, onRedo: transactionOptions.onRedo });
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        hotDebug('Debug: Shared.hot reorder undo record created', {
          debugLabel,
          reason: reason || null,
          label: undoLabel,
          movedColIds: Array.isArray(movedColIds) ? movedColIds.slice() : null,
          permutationOldByNew: permutationOldByNew.slice()
        });
      }

      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        hotDebug('Debug: Shared.hot committed column order to data', {
          debugLabel,
          reason: reason || null,
          movedColIds: Array.isArray(movedColIds) ? movedColIds.slice() : null,
          permutationOldByNew: permutationOldByNew.slice()
        });
      }
      return true;
    };

    const applyDataColumnOrder = (permutationOldByNew, options = {})=>{
      const permutation = Array.isArray(permutationOldByNew)
        ? Array.from(permutationOldByNew, Number)
        : [];
      if(permutation.length !== colCount || !isColumnPermutationAllowed(permutation)) return false;
      if(permutation.every((oldIndex, newIndex)=>oldIndex === newIndex)){
        return false;
      }
      const orderedColIds = permutation.map(oldIndex => `c${oldIndex}`);
      if(!applyDisplayedColumnOrder(orderedColIds)){
        return false;
      }
      return commitDisplayedColumnOrderToData(
        options.reason || 'programmatic-column-order',
        Array.isArray(options.movedColIds) ? options.movedColIds : null,
        options
      );
    };

    const resolveMovedDataColumnIdsFromEvent = (params)=>{
      const candidates = [];
      if(Array.isArray(params?.columns)){
        candidates.push(...params.columns);
      }else if(params?.column){
        candidates.push(params.column);
      }
      const out = [];
      for(let i = 0; i < candidates.length; i += 1){
        const col = candidates[i];
        const colId = (typeof col?.getColId === 'function') ? col.getColId() : col?.colId;
        if(typeof colId === 'string' && colId.startsWith('c')){
          out.push(colId);
        }
      }
      return out;
    };

    const initialRowBuffer = Number.isFinite(virtualizationState.rowBuffer) ? virtualizationState.rowBuffer : undefined;
    const initialSuppressColumnVirtualisation = typeof virtualizationState.suppressColumnVirtualisation === 'boolean'
      ? virtualizationState.suppressColumnVirtualisation
      : undefined;
    let syncFormulaReferenceOutlines = ()=>{};
    const resolveEventFormulaCellContext = (event)=>{
      const colId = event?.column?.getColId?.() ?? event?.colId ?? '';
      const col = typeof colId === 'string' && colId.startsWith('c') ? Number(colId.slice(1)) : null;
      if(!Number.isInteger(col) || col < 0){
        return null;
      }
      const visualRow = resolveVisualRowIndex(event);
      let physicalRow = Number(event?.node?.data?.__rowIndex ?? event?.data?.__rowIndex);
      if(!Number.isInteger(physicalRow) || physicalRow < 0){
        const mapped = toPhysicalRowIndex(visualRow);
        physicalRow = Number.isInteger(mapped) ? mapped : null;
      }
      if(!Number.isInteger(physicalRow) || physicalRow < 0){
        return {
          visualRow: Number.isInteger(visualRow) ? visualRow : 0,
          physicalRow: null,
          col,
          colId
        };
      }
      return {
        visualRow: Number.isInteger(visualRow) ? visualRow : 0,
        physicalRow,
        col,
        colId
      };
    };
    const captureClipboardOwner = (tableInstance, tableContainer)=>{
      const ownerTabId = normalizeOwnerTabId(
        tableInstance?.__workspaceTabId
        || tableInstance?.__graphitixTabId
        || tableContainer?.dataset?.workspaceTabId
        || tableContainer?.__workspaceTabId
        || resolveTabIdFromNode(tableContainer)
      );
      const componentType = String(
        tableInstance?.__componentType
        || tableInstance?.__graphitixComponentType
        || tableContainer?.dataset?.componentType
        || tableContainer?.__componentType
        || ''
      ).trim() || null;
      let ownerGeneration = 0;
      if(ownerTabId && componentType && typeof Shared.workspaceTabs?.getSessionRecord === 'function'){
        try{
          ownerGeneration = Number(Shared.workspaceTabs.getSessionRecord(ownerTabId, componentType, {
            strictTabOwnership: false,
            allowMissingTabId: true,
            reason: 'clipboard-owner-capture'
          })?.generation) || 0;
        }catch(err){
          ownerGeneration = 0;
        }
      }
      const ownerTab = ownerTabId ? resolveTabById(ownerTabId) : null;
      return {
        instance: tableInstance,
        ownerTabId,
        ownerTab,
        ownerGeneration,
        gridGeneration: tableInstance?.__hotInstanceId || null,
        dataRevision,
        datasetId: ownerTab?.datasetId || null,
        datasetRevision: ownerTab?.linkedDatasetRevision ?? null
      };
    };

    const isCurrentClipboardOwner = (tableInstance, tableContainer, token, options = {}) => {
      if(!token || token.instance !== tableInstance){
        return false;
      }
      if(tableInstance?.__destroyed === true || tableInstance?.destroyed === true
        || (options.allowDisconnectedOwner !== true && !isConnectedNode(tableContainer))){
        return false;
      }
      const current = captureClipboardOwner(tableInstance, tableContainer);
      if(token.ownerTabId){
        if(current.ownerTabId !== token.ownerTabId
          || (options.requireActiveTab !== false
            && normalizeOwnerTabId(resolveActiveTabId()) !== token.ownerTabId)){
          return false;
        }
      }else if(current.ownerTabId){
        return false;
      }
      if(token.ownerTab && current.ownerTab !== token.ownerTab){
        return false;
      }
      // A delayed read targets the captured source revision, not just its grid.
      // Shared-source edits may advance while this owner's projection is lazy.
      if(options.allowSourceChange !== true && (current.dataRevision !== token.dataRevision
        || current.datasetId !== token.datasetId
        || current.datasetRevision !== token.datasetRevision)){
        return false;
      }
      if(token.ownerGeneration > 0
        && current.ownerGeneration !== token.ownerGeneration
        && !(options.allowGenerationAdvance === true
          && current.ownerGeneration > token.ownerGeneration)){
        return false;
      }
      return !token.gridGeneration || token.gridGeneration === current.gridGeneration;
    };

    // Keep row numbers pinned; AG Grid's default overflow order removes the
    // leftmost pinned column first when preserving its 50px center viewport.
    const MIN_CENTER_VIEWPORT_WIDTH_PX = 50;
    const processUnpinnedColumns = params => {
      const candidates = Array.isArray(params?.columns) ? params.columns : [];
      if(!pinFirstDataColumn || !candidates.some(column => column?.getColId?.() === '__rowHeader')){
        return candidates;
      }
      const firstPinnedDataColumn = params?.api?.getDisplayedLeftColumns?.()
        ?.find(column => column?.getColId?.() === 'c0') || null;
      if(!firstPinnedDataColumn){
        return candidates;
      }
      const toUnpin = new Set(candidates.filter(column => column?.getColId?.() !== '__rowHeader'));
      toUnpin.add(firstPinnedDataColumn);
      return Array.from(toUnpin);
    };

    const restorePinnedColumns = api => {
      if(!api || typeof api.getColumn !== 'function' || typeof api.setColumnsPinned !== 'function'){
        return;
      }
      const viewportWidth = container.querySelector('.ag-body-viewport')?.clientWidth || 0;
      if(viewportWidth <= MIN_CENTER_VIEWPORT_WIDTH_PX){
        return;
      }
      const getPinnedWidth = () => [
        ...(api.getDisplayedLeftColumns?.() || []),
        ...(api.getDisplayedRightColumns?.() || [])
      ]
        .reduce((width, column) => width + (Number(column.getActualWidth?.()) || 0), 0);
      const rowHeader = api.getColumn('__rowHeader');
      if(rowHeader && rowHeader.getPinned?.() !== 'left'
        && getPinnedWidth() + (Number(rowHeader.getActualWidth?.()) || 0) <= viewportWidth - MIN_CENTER_VIEWPORT_WIDTH_PX){
        api.setColumnsPinned(['__rowHeader'], 'left');
      }
      const firstDataColumn = pinFirstDataColumn ? api.getColumn('c0') : null;
      if(firstDataColumn && firstDataColumn.getPinned?.() !== 'left'
        && getPinnedWidth() + (Number(firstDataColumn.getActualWidth?.()) || 0) <= viewportWidth - MIN_CENTER_VIEWPORT_WIDTH_PX){
        api.setColumnsPinned(['c0'], 'left');
      }
    };

    const gridOptions = {
      readOnlyEdit: true,
      rowData: getBodyRowData(),
      pinnedTopRowData: usePinnedRows ? getPinnedTopRowData() : null,
      rowHeight: DEFAULT_GRID_ROW_HEIGHT,

      columnDefs,
      processUnpinnedColumns,
      rowBuffer: initialRowBuffer,
      suppressColumnVirtualisation: initialSuppressColumnVirtualisation,
      defaultColDef: {
        editable: true,
        resizable: true,
        minWidth: 40,
        width: fixedDataColWidth,
        suppressHeaderMenuButton: true,
        comparator: valueComparator
      },
      // Row identity is stable because the source matrix owns the physical
      // row index. AG Grid can therefore resolve transaction rows directly,
      // without falling back to object identity or positional matching.
      getRowId(params){
        const rowIndex = params?.data?.__rowIndex;
        return Number.isInteger(rowIndex) && rowIndex >= 0 ? String(rowIndex) : '';
      },
      singleClickEdit,
      rowSelection: rowSelectionConfig || undefined,
      selectionColumnDef: rowSelectionConfig ? overrides?.selectionColumnDef : undefined,
        suppressRowHoverHighlight: true,
        suppressMenuHide: true,
        ensureDomOrder: true,
        alwaysShowHorizontalScroll: true,
        headerHeight: colHeadersEnabled ? DEFAULT_GRID_HEADER_HEIGHT : 0,
      isExternalFilterPresent(){
        return compiledColumnFilters.size > 0;
      },
      doesExternalFilterPass(params){
        if(!compiledColumnFilters.size){
          return true;
        }
        const physicalRow = params?.data?.__rowIndex ?? params?.node?.data?.__rowIndex ?? params?.node?.rowIndex;
        if(!Number.isInteger(physicalRow) || physicalRow < 0){
          return true;
        }
        let include = true;
        compiledColumnFilters.forEach(compiled=>{
          if(include && !compiled.evaluator(physicalRow)){
            include = false;
          }
        });
        return include;
      },
      postSortRows: function(params){
        try{
          const nodes = params?.nodes;
          if(!Array.isArray(nodes) || nodes.length < 2){
            return;
          }
          if(summaryEditor?.rowLabels){
            nodes.sort((a,b) => a.data.__rowIndex - b.data.__rowIndex);
            return;
          }
          const sortModel = params?.api?.getSortModel?.();
          let hasSort = Array.isArray(sortModel) && sortModel.length > 0;
          if(!hasSort){
            const columnState = params?.columnApi?.getColumnState?.();
            hasSort = Array.isArray(columnState) && columnState.some(state => state?.sort === 'asc' || state?.sort === 'desc');
          }
          if(!hasSort){
            const bodyContainsSpecialRows = !usePinnedRows
              || headerRowIndex === null
              || headerRowIndex + headerRowCount > pinRowCount;
            if(!bodyContainsSpecialRows){
              return;
            }
          }
          const pinnedNodes = [];
          const headerNodes = [];
          const dataNodes = [];
          const resolvePhysicalRow = (node)=>node?.data?.__rowIndex ?? node?.rowIndex ?? null;
          for(let i = 0; i < nodes.length; i++){
            const node = nodes[i];
            const physicalRow = resolvePhysicalRow(node);
            if(isPinnedPhysicalRow(physicalRow)){
              pinnedNodes.push(node);
            }else if(isHeaderRow(physicalRow)){
              headerNodes.push(node);
            }else{
              dataNodes.push(node);
            }
          }
          if(!hasSort){
            if(!pinnedNodes.length && !headerNodes.length){
              return;
            }
            nodes.length = 0;
            pinnedNodes.forEach(node => nodes.push(node));
            headerNodes.forEach(node => nodes.push(node));
            dataNodes.forEach(node => nodes.push(node));
            return;
          }
          const pinnedNodesHavePhysical = pinnedNodes.length > 1
            && pinnedNodes.every(node => Number.isInteger(resolvePhysicalRow(node)));
          if(pinnedNodesHavePhysical){
            pinnedNodes.sort((a, b)=>resolvePhysicalRow(a) - resolvePhysicalRow(b));
          }
          const headerNodesHavePhysical = headerNodes.length > 1
            && headerNodes.every(node => Number.isInteger(resolvePhysicalRow(node)));
          if(headerNodesHavePhysical){
            headerNodes.sort((a, b)=>resolvePhysicalRow(a) - resolvePhysicalRow(b));
          }
          const matrix = dataHandle.current;
          const isValueEmpty = (value)=>{
            if(value == null){
              return true;
            }
            if(typeof value === 'string'){
              return value.trim() === '';
            }
            return false;
          };
          const isPhysicalRowAllEmpty = (physicalRow)=>{
            if(!Number.isInteger(physicalRow) || physicalRow < 0){
              return false;
            }
            const rowValues = Array.isArray(matrix?.[physicalRow]) ? matrix[physicalRow] : [];
            for(let c = 0; c < colCount; c++){
              if(!isValueEmpty(rowValues[c])){
                return false;
              }
            }
            return true;
          };

          const nonEmptyNodes = [];
          const emptyNodes = [];
          for(let i = 0; i < dataNodes.length; i++){
            const node = dataNodes[i];
            const physicalRow = node?.data?.__rowIndex ?? node?.rowIndex;
            if(isPhysicalRowAllEmpty(physicalRow)){
              emptyNodes.push(node);
            }else{
              nonEmptyNodes.push(node);
            }
          }

          const emptyNodesHavePhysical = emptyNodes.every(node => Number.isInteger(node?.data?.__rowIndex ?? node?.rowIndex));
          if(emptyNodesHavePhysical){
            emptyNodes.sort((a, b)=>{
              const aRow = a?.data?.__rowIndex ?? a?.rowIndex ?? 0;
              const bRow = b?.data?.__rowIndex ?? b?.rowIndex ?? 0;
              return aRow - bRow;
            });
          }

          nodes.length = 0;
          pinnedNodes.forEach(node => nodes.push(node));
          headerNodes.forEach(node => nodes.push(node));
          nonEmptyNodes.forEach(node => nodes.push(node));
          emptyNodes.forEach(node => nodes.push(node));
        }catch(err){
          hotDebug('Debug: Shared.hot AG postSortRows error', { debugLabel, err });
        }
      },
      onGridReady(params){
        instance.gridApi = params.api;
        ensureNativeSelectionObserver();
        instance.columnApi = params.columnApi;
        const gridRoot = container.querySelector('.ag-root');
        if(gridRoot?.getAttribute('role') === 'treegrid'){
          gridRoot.setAttribute('role', 'grid');
        }
        const accessibleName = String(overrides?.ariaLabel || 'Data table').trim() || 'Data table';
        if(gridRoot){
          gridRoot.setAttribute('aria-label', accessibleName);
        }
        const bodyCenterViewport = container.querySelector('.ag-body-viewport .ag-center-cols-viewport');
        if(bodyCenterViewport && exposeGridScrollRowgroup(bodyCenterViewport, 'ag-center-cols-container',
          `${accessibleName} horizontal scroll area`)){
          bodyCenterViewport.tabIndex = 0;
          bodyCenterViewport.classList.add('hot-grid-scroll-region');
          const focusFirstGridCell = () => {
            if(typeof params.api.getFocusedCell === 'function' && params.api.getFocusedCell()){
              return;
            }
            const firstColumn = params.api.getAllDisplayedColumns?.()?.[0];
            const rowCount = Number(params.api.getDisplayedRowCount?.()) || 0;
            const firstColumnId = firstColumn?.getColId?.() || '';
            if(rowCount > 0 && firstColumnId && typeof params.api.setFocusedCell === 'function'){
              params.api.setFocusedCell(0, firstColumnId);
            }
          };
          instance.__keyboardEntryTarget = bodyCenterViewport;
          instance.__keyboardEntryHandler = focusFirstGridCell;
          bodyCenterViewport.addEventListener('focus', focusFirstGridCell);
        }
        ensurePinnedTopScrollAccessibility();
        updateSelectionFromApi(params.api);
        ensureAgHorizontalWheelRedirectHandler();
        bindRowHeaderWidthEvents(params.api);
        maybeGrowRows('gridReady');
        scheduleColumnGrowthCheck();
        updateVisibleRowHeaderWidth('gridReady');
      },
      onGridPreDestroyed(){
        instance.__destroyed = true;
        if(instance.__keyboardEntryTarget && instance.__keyboardEntryHandler){
          instance.__keyboardEntryTarget.removeEventListener('focus', instance.__keyboardEntryHandler);
          instance.__keyboardEntryTarget = null;
          instance.__keyboardEntryHandler = null;
        }
        instance.gridApi = null;
        instance.columnApi = null;
        runCleanup();
      },
      onFirstDataRendered(){
        ensurePinnedTopScrollAccessibility();
        ensureAgHorizontalWheelRedirectHandler();
        updateVisibleRowHeaderWidth('firstDataRendered');
        scheduleColumnGrowthCheck();
      },
      onGridSizeChanged(){
        scheduleColumnGrowthCheck('gridSizeChanged');
        restorePinnedColumns(instance.gridApi);
      },
      onBodyScroll(event){
        // Refill horizontal capacity during scrolling, after AG Grid has
        // synchronized its header, body and pinned row positions.
        if(event.direction === 'horizontal'){
          scheduleColumnGrowthCheck();
        }else{
          scheduleRowGrowthCheck('scroll');
        }
        // Selection decorations move natively with their content panes.
      },
      onSortChanged(params){
        if(params?.source === 'uiColumnSorted' && suppressColumnMoveCommitDepth === 0){
          syncOwnerTabTableUiState(instance, 'table-sort-changed');
        }
        const apiRef = params?.api || instance?.gridApi;
        const docLocal = container?.ownerDocument || document;
        const winLocal = docLocal?.defaultView || global;
        const rafLocal = typeof winLocal?.requestAnimationFrame === 'function'
          ? winLocal.requestAnimationFrame.bind(winLocal)
          : (fn)=>winLocal.setTimeout(fn, 16);
        rafLocal(()=>{
          if(isApplyingSortSelectionSnapshot){
            return;
          }
          restoreSortSelectionSnapshot(apiRef);
        });
      },
        onFilterChanged(params){
          const meta = pendingFilterChangeMeta || { reason: 'filter-change', schedule: true };
          pendingFilterChangeMeta = null;
          syncSelectionToFilteredRows();
          renderAg(params?.api || instance?.gridApi);
          if(meta.schedule !== false){
            triggerSchedule('filter-change', { source: meta.reason || 'filter-change' });
          }
        },
        onColumnResized(params){
          const apiRef = params?.api || instance?.gridApi;
          const isFinalResizeEvent = params?.finished !== false;
          if(isFinalResizeEvent){
            persistColumnWidthOverrides(apiRef, 'column-resized');
            if(params?.source === 'uiColumnResized'){
              syncOwnerTabTableUiState(instance, 'table-column-width-changed');
            }
          }
          scheduleSelectionDecorationRender();
          if(formulaReferenceOverlayState.ranges.length){
            scheduleFormulaReferenceOverlayRender(isFinalResizeEvent ? 'column-resize-finished' : 'column-resize-live');
          }
        },
      onCellEditRequest(event){
        if(instance.__dataViewsReadOnly === true) return;
        const context = resolveEventFormulaCellContext(event);
        if(!context || !Number.isInteger(context.physicalRow)
          || toPhysicalRowIndex(context.visualRow) !== context.physicalRow
          || toPhysicalColIndex(context.col) !== context.col) return;
        const value = summaryEditor ? event.newValue : normalizeSpreadsheetEditValue(event.newValue);
        const previous = readEditableCell(dataHandle.current, context.physicalRow, context.col);
        if(valuesMatchForChange(previous,value)) return;
        // The external source owns the data. AG Grid requests an edit rather
        // than writing first; publication/history use the same cell facade.
        instance.setDataAtCell(context.visualRow,context.col,value,event.source || 'edit');
      },
      onCellEditingStarted(event){
        // Vendor editors have the same draft authority as the ordinary
        // formula editor. Mark the editor GUI, not the entire grid: table
        // controls and explicit accepted source commits remain tracked.
        const editors = event.api?.getCellEditorInstances?.({rowNodes:[event.node],columns:[event.column]}) || [];
        for(const editor of editors) markCellEditDraft(editor.getGui?.());
        try{
          syncFormulaReferenceOutlines('cell-editing-started');
        }catch(err){
          // ignore overlay lifecycle errors
        }
      },
      onCellEditingStopped(event){
        try{
          syncFormulaReferenceOutlines('cell-editing-stopped');
        }catch(err){
          // ignore overlay lifecycle errors
        }
        try{
          if(!enterPressedDuringEdit){
            return;
          }
          enterPressedDuringEdit = false;
          const api = instance.gridApi;
          const rowIndex = resolveVisualRowIndex(event) ?? 0;
          const colId = event?.column?.getColId?.() ?? event?.colId;
          const col = typeof colId === 'string' && colId.startsWith('c') ? Number(colId.slice(1)) : 0;
          const nextRow = Number.isInteger(rowIndex) ? (rowIndex + 1) : null;
          if(nextRow == null){
            return;
          }
          // If moving past the last row, append one row so selection can move.
          if(nextRow >= getVisualRowCount()){
            try{ appendRows(1); }catch(err){}
          }
          setLastRange({ from: { row: nextRow, col }, to: { row: nextRow, col } });
          renderAg(api);
          try{
            if(api && typeof api.setFocusedCell === 'function'){
              focusVisualCell(api, nextRow, colId, true);
            }
          }catch(err){
            // best-effort focus move
          }
        }catch(err){
          // swallow handler errors
        }
      },
      onPasteStart(event){
        beginPasteTransaction(event?.source || 'paste');
        const pasteTrace = getPasteTrace(instance);
        if(pasteTrace){
          markPasteTrace(pasteTrace, 'ag-grid-paste-start', {
            source: event?.source || 'paste'
          });
        }
      },
      onPasteEnd(event){
        try{
          const changes = completePasteTransaction(event);
          pasteRenderSuppressed = false;
          if(changes === false) return;
          const pasteTrace = getPasteTrace(instance);
          if(pasteTrace){
            markPasteTrace(pasteTrace, 'ag-grid-paste-end', {
              changedCells: changes.length
            });
          }
          const dataBlocks = event?.data || [];
          const selection = event?.source === 'clipboard' ? instance.getSelectedLast() : null;
          const ranges = Array.isArray(selection) && selection.length === 4
            ? [{ startRow: selection[0], startCol: selection[1], endRow: selection[2], endCol: selection[3] }]
            : [];
          fireHook('afterPaste', dataBlocks, ranges);
          maybeGrowRows('paste');
          maybeGrowCols('paste');
          renderAg(event?.api || instance?.gridApi);
          scheduleAfterTablePaint('afterPaste', { source: 'paste', changes });
        }catch(err){
          pasteTransaction = null;
          pasteRenderSuppressed = false;
          console.error('Shared.hot AG paste handler error', err);
        }
      },
      onSelectionChanged(params){
        if(isDragSelecting || suppressApiSelectionSyncForSort || isApplyingSortSelectionSnapshot){
          return;
        }
        if(selectedHeaderColumns.size || selectedHeaderPhysicalRows.size){
          return;
        }
        const activeSelection = getEffectiveSelectionRange();
        if(activeSelection && (activeSelection.from.row !== activeSelection.to.row || activeSelection.from.col !== activeSelection.to.col)){
          return;
        }
        updateSelectionFromApi(params.api);
        maybeGrowRows('selection');
        maybeGrowCols('selection');
      },
      onCellFocused(params){
        if(isDragSelecting || suppressApiSelectionSyncForSort || isApplyingSortSelectionSnapshot){
          return;
        }
        if(selectedHeaderColumns.size || selectedHeaderPhysicalRows.size){
          return;
        }
        const activeSelection = getEffectiveSelectionRange();
        if(activeSelection && (activeSelection.from.row !== activeSelection.to.row || activeSelection.from.col !== activeSelection.to.col)){
          return;
        }
        const changed = updateSelectionFromFocusedCellEvent(params);
        if(changed){
          maybeGrowRows('focus');
          maybeGrowCols('focus');
        }
      },
      onCellClicked(params){
        if(suppressNextCellClick){
          suppressNextCellClick = false;
          return;
        }
        if(isDragSelecting){
          return;
        }
        clearPasteDrivenSelectionState();
        clearSelectedHeaderColumns();
        const row = resolveVisualRowIndex(params) ?? 0;
        const colId = params?.column?.getColId?.();
        if(colId === '__rowHeader'){
          return;
        }
        const col = colIdToIndex(colId);
        setLastRange({ from: { row, col }, to: { row, col } });
        renderAg(params?.api || instance.gridApi);
        fireHook('afterSelectionEnd', row, col, row, col);
        maybeGrowRows('click');
        maybeGrowCols('click');
      },
      onColumnMoved(params){
        const source = typeof params?.source === 'string' ? params.source : '';
        const finished = params?.finished;
        const movedColIds = resolveMovedDataColumnIdsFromEvent(params);
        const isApiMove = source === 'api';
        const canCommitFromEvent = !isApiMove
          && finished !== false
          && !isColumnHandleDragging
          && suppressColumnMoveCommitDepth === 0;
        if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
          hotDebug('Debug: Shared.hot onColumnMoved event', {
            debugLabel,
            source,
            finished,
            movedColIds: movedColIds.slice(),
            isApiMove,
            isColumnHandleDragging,
            suppressColumnMoveCommitDepth,
            canCommitFromEvent
          });
        }
        if(canCommitFromEvent){
          const committed = commitDisplayedColumnOrderToData('ag-column-moved', movedColIds);
          if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
            hotDebug('Debug: Shared.hot onColumnMoved commit attempt result', {
              debugLabel,
              source,
              finished,
              committed,
              movedColIds: movedColIds.slice()
            });
          }
          if(committed){
            return;
          }
          scheduleDeferredColumnMoveCommit('ag-column-moved', movedColIds);
          return;
        }
        // Vendor preview, rollback and internal projection events do not
        // change the source. Only the committed matrix transaction publishes
        // hooks and schedules analysis for both raw and atomic-column tables.
      },
      onColumnHeaderContextMenu(params){
        if(hasEnterprise){
          return;
        }
        const event = params?.event;
        if(event){
          event.preventDefault?.();
          event.stopPropagation?.();
        }
        const colIdRaw = params?.column?.getColId?.();
        const colIdx = typeof colIdRaw === 'string' && colIdRaw.startsWith('c') ? Number(colIdRaw.slice(1)) : null;
        if(!Number.isInteger(colIdx) || colIdx < 0){
          return;
        }
        openColumnHeaderMenu(event, colIdx);
      },
      getRowClass(params){
        const physicalRow = params?.data?.__rowIndex ?? params?.node?.rowIndex ?? 0;
        const classes = [];
        if(isHeaderRow(physicalRow) && firstRowClassName){
          classes.push(firstRowClassName);
        }
        return classes.length ? classes.join(' ') : null;
      },
      onCellContextMenu(params){
        if(hasEnterprise){
          return;
        }
        const event = params?.event;
        if(event){
          event.preventDefault?.();
          event.stopPropagation?.();
        }
        const colIdRaw = params?.column?.getColId?.();
        if(colIdRaw === '__rowHeader'){
          const visualRow = resolveVisualRowIndex(params) ?? 0;
          const physicalRow = params?.node?.data?.__rowIndex ?? visualRow;
          if(!Number.isInteger(physicalRow) || physicalRow < 0 || isPinnedOrHeaderRow(physicalRow)){
            return;
          }
          const selectionSpan = resolveSelectedRowSpanForHeader(visualRow);
          const visualStart = selectionSpan.start;
          const visualEnd = selectionSpan.start + selectionSpan.count - 1;
          const rowCountToAct = Math.max(1, selectionSpan.count || 1);
          const rowStart = Math.max(0, visualStart);
          const rowEnd = rowStart + rowCountToAct - 1;
          const rowList = [];
          for(let r = visualStart; r <= visualEnd; r++){
            const pr = toPhysicalRowIndex(r);
            if(!Number.isInteger(pr) || pr < 0){
              continue;
            }
            if(isPinnedOrHeaderRow(pr)){
              continue;
            }
            rowList.push(pr);
          }
          const uniqueRowList = Array.from(new Set(rowList));
          const canExcludeRow = uniqueRowList.some(row => !exclusionController.isRowExcluded(row));
          const canIncludeRow = uniqueRowList.some(row => exclusionController.isRowExcluded(row));
          const visualTransformLocked = hasVisualRowTransforms();
          const summaryRowsLocked = !!summaryEditor && !global.Main?.session?.canAlterLinkedSummaryRows?.(instance);
          const items = [
            {
              label: `Insert ${rowCountToAct} row(s) above`,
              disabled: summaryRowsLocked || rowCountToAct <= 0 || visualTransformLocked,
              action: ()=>{
                const beforeExclusions = exclusionController.exportState();
                const axesBefore = captureSourceHistoryGeometry(instance);
                const policy = {};
                if(instance.alter('insert_row_above', rowStart, rowCountToAct, 'row-header-menu', policy) === false) return;
                const afterExclusions = exclusionController.exportState();
                recordSpliceHistory('row',rowStart,rowCountToAct,true,beforeExclusions,afterExclusions,null,null,null,axesBefore,policy);
              }
            },
            {
              label: `Insert ${rowCountToAct} row(s) below`,
              disabled: summaryRowsLocked || rowCountToAct <= 0 || visualTransformLocked,
              action: ()=>{
                const beforeExclusions = exclusionController.exportState();
                const axesBefore = captureSourceHistoryGeometry(instance);
                const policy = {};
                if(instance.alter('insert_row_below', rowEnd, rowCountToAct, 'row-header-menu', policy) === false) return;
                const afterExclusions = exclusionController.exportState();
                const insertAt = rowEnd + 1;
                recordSpliceHistory('row',insertAt,rowCountToAct,true,beforeExclusions,afterExclusions,null,null,null,axesBefore,policy);
              }
            },
            {
              label: `Delete ${rowCountToAct} row(s)`,
              disabled: summaryRowsLocked || rowCountToAct <= 0 || visualTransformLocked,
              action: ()=>{
                const at = rowStart;
                const count = rowCountToAct;
                const beforeExclusions = exclusionController.exportState();
                const beforeData = dataHandle.current.slice(at, at + count).map(row => Array.isArray(row) ? row.slice() : []);
                const axesBefore = captureSourceHistoryGeometry(instance);
                const policy = {};
                if(instance.alter('remove_row', at, count, 'row-header-menu', policy) === false) return;
                const afterExclusions = exclusionController.exportState();
                recordSpliceHistory('row',at,count,false,beforeExclusions,afterExclusions,beforeData,null,null,axesBefore,policy);
              }
            },
            'separator',
            {
              label: 'Exclude row(s) from analysis',
              disabled: !canExcludeRow,
              action: ()=>{
                return applyExclusionChange(`table:${debugLabel}:exclude-rows`, ()=>exclusionController.markRows(uniqueRowList, true));
              }
            }
          ];
          if(canIncludeRow){
            items.push({
              label: 'Include row(s) in analysis',
              action: ()=>{
                return applyExclusionChange(`table:${debugLabel}:include-rows`, ()=>exclusionController.markRows(uniqueRowList, false));
              }
            });
          }
          openCustomMenu(event, items);
          return;
        }
        const colIdx = typeof colIdRaw === 'string' && colIdRaw.startsWith('c') ? Number(colIdRaw.slice(1)) : 0;
        const clickedRange = {
          from: { row: resolveVisualRowIndex(params) ?? 0, col: colIdx },
          to: { row: resolveVisualRowIndex(params) ?? 0, col: colIdx }
        };
        const activeSelection = getEffectiveSelectionRange();
        const sel = rangeContainsRange(activeSelection, clickedRange) ? activeSelection : clickedRange;
        const pairs = [];
        const physicalRows = new Set();
        const physicalCols = new Set();
        for(let r = sel.from.row; r <= sel.to.row; r++){
          for(let c = sel.from.col; c <= sel.to.col; c++){
            const physicalRow = toPhysicalRowIndex(r);
            const physicalCol = toPhysicalColIndex(c);
            if(!Number.isInteger(physicalRow) || !Number.isInteger(physicalCol) || physicalRow < 0 || physicalCol < 0){
              continue;
            }
            if(isPinnedOrHeaderRow(physicalRow)){
              continue;
            }
            pairs.push({ row: physicalRow, col: physicalCol });
            physicalRows.add(physicalRow);
            physicalCols.add(physicalCol);
          }
        }
        const rowList = Array.from(physicalRows);
        const colList = Array.from(physicalCols);
        const canExcludeRows = rowList.some(row => !exclusionController.isRowExcluded(row));
        const canIncludeRows = rowList.some(row => exclusionController.isRowExcluded(row));
        const canExcludeCols = colList.some(col => !exclusionController.isColumnExcluded(col));
        const canIncludeCols = colList.some(col => exclusionController.isColumnExcluded(col));
        const canExcludeCells = pairs.some(pair => !exclusionController.isCellExcluded(pair.row, pair.col));
        const canIncludeCells = pairs.some(pair => exclusionController.isCellExcluded(pair.row, pair.col));
        const canPaste = !!(navigator?.clipboard && typeof navigator.clipboard.readText === 'function');
        const items = [
          {
            label: 'Copy',
            disabled: !pairs.length,
            action: ()=>{
              if(!primeCellSelectionForMenu(sel, clickedRange.from)){
                return;
              }
              copySelectionToClipboard();
            }
          },
          {
            label: 'Cut',
            disabled: !pairs.length,
            action: ()=>{
              if(!primeCellSelectionForMenu(sel, clickedRange.from)){
                return;
              }
              cutSelectionToClipboard();
            }
          },
          {
            label: 'Paste',
            disabled: !canPaste,
            action: async ()=>{
              const ownership = captureClipboardOwner(instance, container);
              const selectionSnapshot = normalizeRange(sel);
              let text = '';
              try{
                text = await navigator.clipboard.readText();
              }catch(err){
                console.error('Shared.hot AG body menu paste read failed', err);
                return;
              }
              if(!text || !isCurrentClipboardOwner(instance, container, ownership,
                { requireActiveTab: false, allowDisconnectedOwner: true, allowGenerationAdvance: true })){
                return;
              }
              if(!primeCellSelectionForMenu(sel, clickedRange.from)){
                return;
              }
              dispatchPasteWithText(text, {
                asyncClipboard: true,
                clipboardText: text,
                clipboardSource: 'navigator.clipboard.readText',
                selectionSnapshot,
                pasteOwner: ownership,
                requireActiveTab: false,
                allowGenerationAdvance: true,
                source: 'clipboard'
              });
            }
          },
          'separator',
          {
            label: 'Paste -> Transposed',
            disabled: false,
            action: async ()=>{
              const ownership = captureClipboardOwner(instance, container);
              let text = '';
              if(typeof navigator?.clipboard?.readText === 'function'){
                try{
                  text = await navigator.clipboard.readText();
                }catch(err){
                  console.error('Shared.hot AG clipboard read failed', err);
                }
              }
              if(!text){
                return;
              }
              if(!isCurrentClipboardOwner(instance, container, ownership,
                { requireActiveTab: false, allowDisconnectedOwner: true, allowGenerationAdvance: true })){
                return;
              }
              const rows = text.split(/\r?\n/).filter(line=>line.length).map(line=>line.split(/\t/));
              const transposed = rows[0]?.map((_, colIndex)=>rows.map(row=>row[colIndex] ?? '')) || [];
              instance.populateFromArray(sel.from.row, sel.from.col, transposed, sel.from.row + transposed.length - 1, sel.from.col + (transposed[0]?.length || 1) - 1, 'transpose', 'transpose');
            }
          },
          'separator',
          {
            label: 'Exclude selection from analysis',
            disabled: !canExcludeCells,
            action: ()=>{
              return applyExclusionChange(`table:${debugLabel}:exclude-cells`, ()=>exclusionController.markCells(pairs, true));
            }
          },
          {
            label: 'Exclude row(s) from analysis',
            disabled: !canExcludeRows,
            action: ()=>{
              return applyExclusionChange(`table:${debugLabel}:exclude-rows`, ()=>exclusionController.markRows(rowList, true));
            }
          },
          {
            label: 'Exclude column(s) from analysis',
            disabled: !canExcludeCols,
            action: ()=>{
              return applyExclusionChange(`table:${debugLabel}:exclude-cols`, ()=>exclusionController.markColumns(colList, true));
            }
          }
        ];
        // Categorical titles are pinned cells, not AG Grid header labels.
        // Expose the same structural commands at their visible header surface.
        const physicalRow = params?.node?.data?.__rowIndex ?? toPhysicalRowIndex(clickedRange.from.row);
        if(isHeaderRow(physicalRow)) items.unshift(...linkedSummaryAxisMenuItems(colIdx));
        if(canIncludeCells){
          items.push({
            label: 'Include selection in analysis',
            action: ()=>{
              return applyExclusionChange(`table:${debugLabel}:include-cells`, ()=>exclusionController.markCells(pairs, false));
            }
          });
        }
        if(canIncludeRows){
          items.push({
            label: 'Include row(s) in analysis',
            action: ()=>{
              return applyExclusionChange(`table:${debugLabel}:include-rows`, ()=>exclusionController.markRows(rowList, false));
            }
          });
        }
        if(canIncludeCols){
          items.push({
            label: 'Include column(s) in analysis',
            action: ()=>{
              return applyExclusionChange(`table:${debugLabel}:include-cols`, ()=>exclusionController.markColumns(colList, false));
            }
          });
        }
        openCustomMenu(event, items);
      },
      getContextMenuItems: hasEnterprise ? undefined : null
    };

    if(hasAgGrid){
      try{
        const createGridFn = global.agGrid?.createGrid;
        if(typeof createGridFn === 'function'){
          instance.gridApi = createGridFn(container, gridOptions);
        }else{
          instance.gridApi = new global.agGrid.Grid(container, gridOptions);
        }
      }catch(err){
        console.error('Shared.hot createStandardTable (ag-grid) init error', err);
      }
    }else{
      instance.gridApi = null;
      instance.columnApi = null;
    }

    if(container && typeof container.addEventListener === 'function'){
      const doc = container.ownerDocument || document;
      const win = doc.defaultView || global;
      const raf = typeof win?.requestAnimationFrame === 'function'
        ? win.requestAnimationFrame.bind(win)
        : (fn)=>win.setTimeout(fn, 16);

      const resolveTargetElement = (target)=>{
        if(target && target.nodeType === 1){
          return target;
        }
        if(target && target.nodeType === 3){
          const parent = target.parentElement || target.parentNode;
          return parent && parent.nodeType === 1 ? parent : null;
        }
        return null;
      };

      const isEditableTarget = (target)=>{
        const node = resolveTargetElement(target);
        if(!node){
          return false;
        }
        if(node.isContentEditable){
          return true;
        }
        const tag = node.tagName;
        if(tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'){
          return true;
        }
        if(typeof node.closest === 'function'){
          return !!node.closest('input,textarea,select,[contenteditable]:not([contenteditable=\"false\"]),[role=\"textbox\"],.ag-cell-inline-editing,.ag-popup-editor,.ag-cell-editor,.ag-input-field-input');
        }
        return false;
      };

      const isInlineEditorActive = ()=>{
        const api = instance?.gridApi;
        if(api && typeof api.getEditingCells === 'function'){
          try{
            const editing = api.getEditingCells();
            if(Array.isArray(editing) && editing.length){
              return true;
            }
          }catch(err){
            // ignore editor state probe errors
          }
        }
        const activeEl = doc?.activeElement && doc.activeElement.nodeType === 1 ? doc.activeElement : null;
        if(activeEl){
          if(isEditableTarget(activeEl)){
            return true;
          }
          if(typeof activeEl.closest === 'function' && activeEl.closest('.ag-cell-inline-editing,.ag-popup-editor,.ag-cell-editor')){
            return true;
          }
        }
        if(container && typeof container.querySelector === 'function'){
          if(container.querySelector('.ag-cell-inline-editing .ag-input-field-input,.ag-cell-inline-editing [contenteditable],.ag-cell-inline-editing input,.ag-cell-inline-editing textarea')){
            return true;
          }
        }
        return false;
      };

      const resolvePasteOwnership = ()=>captureClipboardOwner(instance, container);

      const isCurrentPasteOwnership = (token, options = {}) => {
        return isCurrentClipboardOwner(instance, container, token, options);
      };

      const handleClipboardShortcutKeyDown = (event, keyOverride, options = {})=>{
        if(!event || event.defaultPrevented || event.altKey || event.shiftKey || event.isComposing
          || !(event.ctrlKey || event.metaKey)){
          return false;
        }
        if(options.fireBeforeKeyDown === true){
          fireHook('beforeKeyDown', event);
          if(event.defaultPrevented){
            return false;
          }
        }
        const key = String(keyOverride || event.key || '').toLowerCase();
        if((key !== 'c' && key !== 'x') || isEditableTarget(event.target) || isInlineEditorActive()){
          return false;
        }
        const selection = resolveClipboardSelectionSnapshot();
        if(selection.text == null || !selection.ranges.length){
          return false;
        }
        event.preventDefault?.();
        event.stopPropagation?.();
        event.stopImmediatePropagation?.();
        const operation = key === 'x' ? cutSelectionToClipboard : copySelectionToClipboard;
        const mode = key === 'x' ? 'cut' : 'copy';
        hotDebug('Debug: Shared.hot clipboard shortcut routed', {
          debugLabel,
          mode,
          selectionKind: selection.kind,
          selectedRows: selection.selectedRows.length,
          selectedColumns: selection.selectedColumns.length,
          rangeCount: selection.ranges.length
        });
        let operationResult;
        try{
          // Start Clipboard API access during the trusted keydown event. Deferring
          // this call to a microtask can lose browser user activation.
          operationResult = operation(selection);
        }catch(err){
          console.error('Shared.hot clipboard shortcut failed', {
            debugLabel,
            mode,
            message: err?.message || String(err)
          });
          return true;
        }
        Promise.resolve(operationResult)
          .then(ok=>{
            hotDebug('Debug: Shared.hot clipboard shortcut completed', {
              debugLabel,
              mode,
              ok: ok === true
            });
          })
          .catch(err=>{
            console.error('Shared.hot clipboard shortcut failed', {
              debugLabel,
              mode,
              message: err?.message || String(err)
            });
          });
        return true;
      };

      const resolveCellCoords = (event)=>{
        const target = event?.target && event.target.nodeType === 1 ? event.target : null;
        return resolveCellCoordsFromNode(target);
      };

      const colToA1LabelFallback = (col)=>{
        return toExcelColumnLabel(col);
      };

      const resolveFormulaEditingContext = ()=>{
        if(!enableFormulaReferenceSelection){
          return null;
        }
        let input = null;
        let editingRow = null;
        let editingCol = null;
        let allowExternalInput = false;
        if(resolveFormulaReferenceInput){
          try{
            const resolved = resolveFormulaReferenceInput({
              instance,
              container,
              headerRowCount,
              getFormulaA1RowOffset
            });
            if(resolved && typeof resolved === 'object'){
              input = resolved.input || null;
              editingRow = Number(resolved.editingRow);
              editingCol = Number(resolved.editingCol);
              allowExternalInput = resolved.allowExternalInput === true;
            }else if(resolved && resolved.nodeType === 1){
              input = resolved;
            }
          }catch(err){
            if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
              hotDebug('Debug: Shared.hot resolveFormulaReferenceInput failed', {
                debugLabel,
                message: err?.message || String(err)
              });
            }
          }
        }
        if(!input){
          const active = doc?.activeElement && doc.activeElement.nodeType === 1 ? doc.activeElement : null;
          if(active && isEditableTarget(active)){
            input = active;
          }
        }
        if(!input){
          return null;
        }
        if(!allowExternalInput && !container.contains(input)){
          return null;
        }
        const textValue = String(input.value ?? '');
        if(!textValue.trim().startsWith('=')){
          return null;
        }
        if(!(Number.isInteger(editingRow) && editingRow >= 0 && Number.isInteger(editingCol) && editingCol >= 0)){
          const api = instance?.gridApi;
          if(api && typeof api.getEditingCells === 'function'){
            try{
              const editingCells = api.getEditingCells();
              const candidate = Array.isArray(editingCells)
                ? editingCells.find(item => {
                  const colId = item?.column?.getColId?.() || item?.colId || '';
                  return typeof colId === 'string' && colId.startsWith('c');
                })
                : null;
              if(candidate){
                editingRow = Number(candidate.rowIndex);
                const colId = candidate.column?.getColId?.() || candidate.colId || '';
                editingCol = typeof colId === 'string' && colId.startsWith('c') ? Number(colId.slice(1)) : null;
              }
            }catch(err){
              // ignore editing probe errors
            }
          }
        }
        if(!Number.isInteger(editingRow) || editingRow < 0 || !Number.isInteger(editingCol) || editingCol < 0){
          return null;
        }
        return { input, editingRow, editingCol };
      };

      const resolveA1ReferenceForVisualCell = (row, col)=>{
        const visualRow = Number(row);
        const visualCol = Number(col);
        if(!Number.isInteger(visualRow) || visualRow < 0 || !Number.isInteger(visualCol) || visualCol < 0){
          return null;
        }
        const formulaNS = Shared.formulaEngine || {};
        const rowOffset = getFormulaA1RowOffset();
        if(typeof formulaNS.toA1 === 'function'){
          const ref = formulaNS.toA1(visualRow, visualCol, { a1RowOffset: rowOffset });
          if(typeof ref === 'string' && ref){
            return ref;
          }
          return null;
        }
        const a1Row = visualRow - rowOffset + 1;
        if(!Number.isInteger(a1Row) || a1Row < 1){
          return null;
        }
        const label = typeof formulaNS.colToLabel === 'function'
          ? formulaNS.colToLabel(visualCol)
          : colToA1LabelFallback(visualCol);
        return `${label}${a1Row}`;
      };

      const resolveA1ReferenceRangeForVisualCells = (start, end)=>{
        if(!start || !end){
          return null;
        }
        const startRef = resolveA1ReferenceForVisualCell(start.row, start.col);
        if(!startRef){
          return null;
        }
        const endRef = resolveA1ReferenceForVisualCell(end.row, end.col);
        if(!endRef){
          return null;
        }
        if(start.row === end.row && start.col === end.col){
          return startRef;
        }
        return `${startRef}:${endRef}`;
      };

      const insertReferenceIntoFormulaInput = (input, reference, options = {})=>{
        if(!input || typeof reference !== 'string' || !reference){
          return null;
        }
        const current = String(input.value ?? '');
        if(!current.trim().startsWith('=')){
          return null;
        }
        const length = current.length;
        const rawStart = Number(input.selectionStart);
        const rawEnd = Number(input.selectionEnd);
        const defaultCaret = length;
        let start = Number.isInteger(rawStart) ? Math.max(0, Math.min(length, rawStart)) : defaultCaret;
        let end = Number.isInteger(rawEnd) ? Math.max(0, Math.min(length, rawEnd)) : start;
        if(start > end){
          const temp = start;
          start = end;
          end = temp;
        }
        let replaceStart = Number.isInteger(Number(options.replaceStart))
          ? Math.max(0, Math.min(length, Number(options.replaceStart)))
          : start;
        let replaceEnd = Number.isInteger(Number(options.replaceEnd))
          ? Math.max(0, Math.min(length, Number(options.replaceEnd)))
          : end;
        if(replaceStart > replaceEnd){
          const temp = replaceStart;
          replaceStart = replaceEnd;
          replaceEnd = temp;
        }
        const shouldProbeToken = options.probeToken !== false;
        if(shouldProbeToken && replaceStart === replaceEnd){
          let left = replaceStart;
          let right = replaceEnd;
          const tokenChar = ch => /[A-Za-z0-9$:]/.test(ch || '');
          while(left > 0 && tokenChar(current[left - 1])){
            left -= 1;
          }
          while(right < current.length && tokenChar(current[right])){
            right += 1;
          }
          const token = current.slice(left, right);
          if(/^\$?[A-Za-z]+\$?\d+(?::\$?[A-Za-z]+\$?\d+)?$/.test(token)){
            replaceStart = left;
            replaceEnd = right;
          }
        }
        const nextValue = `${current.slice(0, replaceStart)}${reference}${current.slice(replaceEnd)}`;
        const nextCaret = replaceStart + reference.length;
        input.value = nextValue;
        if(options.markAutoCloseOnCommit === true){
          try{
            input.__hotFormulaAutoCloseParensOnCommit = true;
          }catch(err){
            // non-critical metadata write
          }
        }
        try{
          input.setSelectionRange?.(nextCaret, nextCaret);
        }catch(err){
          // best-effort caret placement
        }
        input.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
        input.focus?.();
        return {
          applied: true,
          replaceStart,
          replaceEnd: replaceStart + reference.length,
          nextCaret,
          value: nextValue
        };
      };

      const resolveFormulaReferenceCoordsFromPointer = (event, options = {})=>{
        const fallbackCol = Number(options?.fallbackCol);
        const target = event?.target && event.target.nodeType === 1 ? event.target : null;
        let coords = null;
        const directCell = target && typeof target.closest === 'function'
          ? target.closest('.ag-cell[col-id^="c"]')
          : null;
        if(directCell){
          const colId = directCell.getAttribute?.('col-id') || '';
          const col = typeof colId === 'string' && colId.startsWith('c') ? Number(colId.slice(1)) : null;
          const rowAttr = directCell.closest?.('.ag-row')?.getAttribute?.('row-index') || '';
          const row = parseVisualRowIndex(rowAttr, directCell);
          if(Number.isInteger(row) && row >= 0 && Number.isInteger(col) && col >= 0){
            coords = { row, col };
          }
        }
        if(!coords){
          coords = resolveCellCoords(event);
        }
        if(!coords){
          const x = typeof event?.clientX === 'number' ? event.clientX : null;
          const y = typeof event?.clientY === 'number' ? event.clientY : null;
          if(x != null && y != null){
            coords = resolveCellCoordsFromPoint(x, y);
            if(!coords){
              const row = estimateRowIndexFromPointer(y);
              let col = resolveColIndexFromEvent(event);
              if(!Number.isInteger(col) && Number.isInteger(fallbackCol) && fallbackCol >= 0){
                col = fallbackCol;
              }
              if(Number.isInteger(row) && row >= 0 && Number.isInteger(col) && col >= 0){
                coords = { row, col };
              }
            }
          }
        }
        if(!coords){
          const colId = directCell?.getAttribute?.('col-id') || '';
          const col = typeof colId === 'string' && colId.startsWith('c') ? Number(colId.slice(1)) : null;
          const row = resolveRowIndexFromEvent(event);
          if(Number.isInteger(row) && row >= 0 && Number.isInteger(col) && col >= 0){
            coords = { row, col };
          }
        }
        return coords;
      };

      const stopFormulaReferenceDrag = (reason)=>{
        if(formulaReferenceAutoScrollRafId != null){
          try{
            if(typeof win?.cancelAnimationFrame === 'function'){
              win.cancelAnimationFrame(formulaReferenceAutoScrollRafId);
            }else{
              win?.clearTimeout?.(formulaReferenceAutoScrollRafId);
            }
          }catch(err){
            // ignore cancellation errors
          }
          formulaReferenceAutoScrollRafId = null;
        }
        formulaReferenceDragLastPointer = null;
        if(!formulaReferenceDragState){
          return false;
        }
        formulaReferenceDragState = null;
        suppressNextCellClick = true;
        win?.setTimeout?.(()=>{ suppressNextCellClick = false; }, 80);
        if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
          hotDebug('Debug: Shared.hot formula reference drag end', { debugLabel, reason: reason || 'unknown' });
        }
        return true;
      };

      const updateFormulaReferenceDragFromPointer = (event, options = {})=>{
        const state = formulaReferenceDragState;
        if(!state?.input || !state?.anchor){
          return false;
        }
        const fallbackCol = Number.isInteger(Number(options?.fallbackCol))
          ? Number(options.fallbackCol)
          : (state.current?.col ?? state.anchor.col);
        const coords = resolveFormulaReferenceCoordsFromPointer(event, { fallbackCol });
        if(!coords){
          return false;
        }
        const prev = state.current;
        if(prev && prev.row === coords.row && prev.col === coords.col){
          return true;
        }
        const reference = resolveA1ReferenceRangeForVisualCells(state.anchor, coords);
        if(!reference){
          return false;
        }
        const inserted = insertReferenceIntoFormulaInput(state.input, reference, {
          replaceStart: state.replaceStart,
          replaceEnd: state.replaceEnd,
          probeToken: false,
          markAutoCloseOnCommit: true
        });
        if(!inserted || inserted.applied !== true){
          return false;
        }
        state.current = coords;
        state.replaceStart = inserted.replaceStart;
        state.replaceEnd = inserted.replaceEnd;
        if(enableFormulaReferenceOverlay){
          setFormulaReferenceOverlay(state.input.value || '', {
            a1RowOffset: getFormulaA1RowOffset()
          });
          syncFormulaReferenceOutlines('pointer-range-drag');
        }
        return true;
      };

      const scheduleFormulaReferenceAutoScroll = ()=>{
        if(formulaReferenceAutoScrollRafId != null){
          return;
        }
        formulaReferenceAutoScrollRafId = raf(()=>{
          formulaReferenceAutoScrollRafId = null;
          if(!formulaReferenceDragState){
            return;
          }
          const didScroll = maybeAutoScrollPointer(formulaReferenceDragLastPointer);
          if(didScroll && formulaReferenceDragLastPointer){
            updateFormulaReferenceDragFromPointer({
              clientX: formulaReferenceDragLastPointer.x,
              clientY: formulaReferenceDragLastPointer.y,
              target: null
            }, {
              fallbackCol: formulaReferenceDragState.current?.col ?? formulaReferenceDragState.anchor?.col
            });
          }
          scheduleFormulaReferenceAutoScroll();
        });
      };

      const startFormulaReferenceDragFromPointer = (event)=>{
        const context = resolveFormulaEditingContext();
        if(!context){
          return false;
        }
        const target = event?.target && event.target.nodeType === 1 ? event.target : null;
        if(target && (target === context.input || context.input.contains?.(target))){
          return false;
        }
        const anchorCoords = resolveFormulaReferenceCoordsFromPointer(event);
        if(!anchorCoords){
          return false;
        }
        const reference = resolveA1ReferenceRangeForVisualCells(anchorCoords, anchorCoords);
        if(!reference){
          return false;
        }
        const inserted = insertReferenceIntoFormulaInput(context.input, reference, {
          markAutoCloseOnCommit: true
        });
        if(!inserted || inserted.applied !== true){
          return false;
        }
        formulaReferenceDragState = {
          input: context.input,
          anchor: anchorCoords,
          current: anchorCoords,
          replaceStart: inserted.replaceStart,
          replaceEnd: inserted.replaceEnd
        };
        formulaReferenceDragLastPointer = {
          x: typeof event?.clientX === 'number' ? event.clientX : null,
          y: typeof event?.clientY === 'number' ? event.clientY : null
        };
        if(enableFormulaReferenceOverlay){
          setFormulaReferenceOverlay(context.input.value || '', {
            a1RowOffset: getFormulaA1RowOffset()
          });
          syncFormulaReferenceOutlines('pointer-range-start');
        }
        if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
          hotDebug('Debug: Shared.hot formula reference drag start', {
            debugLabel,
            anchor: anchorCoords
          });
        }
        event.preventDefault?.();
        event.stopPropagation?.();
        event.stopImmediatePropagation?.();
        return true;
      };

      const hasEditingCellsForCurrentGrid = ()=>{
        const api = instance?.gridApi;
        if(!api || typeof api.getEditingCells !== 'function'){
          return false;
        }
        try{
          const editing = api.getEditingCells();
          return Array.isArray(editing) && editing.some(item => {
            const colId = item?.column?.getColId?.() || item?.colId || '';
            return typeof colId === 'string' && colId.startsWith('c');
          });
        }catch(err){
          return false;
        }
      };

      const resolveActiveFormulaOverlayInput = ()=>{
        let input = null;
        let allowExternalInput = false;
        if(resolveFormulaReferenceInput){
          try{
            const resolved = resolveFormulaReferenceInput({
              instance,
              container,
              headerRowCount,
              getFormulaA1RowOffset
            });
            if(resolved && typeof resolved === 'object' && resolved.nodeType !== 1){
              input = resolved.input || null;
              allowExternalInput = resolved.allowExternalInput === true;
            }else if(resolved && resolved.nodeType === 1){
              input = resolved;
            }
          }catch(err){
            if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
              hotDebug('Debug: Shared.hot resolveActiveFormulaOverlayInput resolver failed', {
                debugLabel,
                message: err?.message || String(err)
              });
            }
          }
        }
        if(!input){
          const active = doc?.activeElement && doc.activeElement.nodeType === 1 ? doc.activeElement : null;
          if(active && isEditableTarget(active)){
            input = active;
          }
        }
        if(!input && typeof container?.querySelector === 'function'){
          input = container.querySelector('.ag-cell-inline-editing .ag-input-field-input,.ag-cell-inline-editing input,.ag-cell-inline-editing textarea,.ag-cell-inline-editing [contenteditable],.ag-cell-editor .ag-input-field-input,.ag-cell-editor input,.ag-cell-editor textarea,.ag-cell-editor [contenteditable]');
        }
        if(!input && hasEditingCellsForCurrentGrid()){
          const active = doc?.activeElement && doc.activeElement.nodeType === 1 ? doc.activeElement : null;
          if(active && isEditableTarget(active) && typeof active.closest === 'function' && active.closest('.ag-popup-editor,.ag-cell-editor')){
            input = active;
          }else{
            input = doc?.querySelector?.('.ag-popup-editor .ag-input-field-input,.ag-popup-editor input,.ag-popup-editor textarea,.ag-popup-editor [contenteditable]') || null;
          }
        }
        if(!input || !isEditableTarget(input)){
          return null;
        }
        if(container.contains(input) || allowExternalInput){
          return input;
        }
        const isPopupEditorInput = typeof input.closest === 'function' && !!input.closest('.ag-popup-editor,.ag-cell-editor');
        if(isPopupEditorInput && hasEditingCellsForCurrentGrid()){
          return input;
        }
        return null;
      };

      const updateFormulaReferenceOverlayFromInput = (input, options = {})=>{
        if(!enableFormulaReferenceOverlay || !input){
          return false;
        }
        const rawValue = String(input.value ?? '');
        if(rawValue.trim().startsWith('=')){
          return setFormulaReferenceOverlay(rawValue, {
            a1RowOffset: Number.isInteger(Number(options.a1RowOffset))
              ? Math.max(0, Number(options.a1RowOffset))
              : getFormulaA1RowOffset()
          });
        }
        return false;
      };

      syncFormulaReferenceOutlines = ()=>{
        if(!enableFormulaReferenceOverlay){
          clearFormulaReferenceOverlay();
          return;
        }
        const input = resolveActiveFormulaOverlayInput();
        const updated = input
          ? updateFormulaReferenceOverlayFromInput(input, { a1RowOffset: getFormulaA1RowOffset() })
          : false;
        if(!updated){
          clearFormulaReferenceOverlay();
        }
      };

      const handleFormulaReferenceOverlayInput = ()=>{
        syncFormulaReferenceOutlines('input');
      };

      const handleFormulaReferenceOverlayFocusIn = ()=>{
        syncFormulaReferenceOutlines('focusin');
      };

      const handleFormulaReferenceOverlayFocusOut = ()=>{
        syncFormulaReferenceOutlines('focusout');
      };

      const selectRowByHeader = (row, extend, additive)=>{
        const visualRow = Number(row);
        if(!Number.isInteger(visualRow) || visualRow < 0){
          return;
        }
        clearGridCellFocus(instance.gridApi);
        focusGridContainer();
        clearSelectedHeaderColumns();
        const fromCol = 0;
        const toCol = Math.max(0, colCount - 1);
        if(additive){
          const physicalRow = toPhysicalRowIndex(visualRow);
          if(!Number.isInteger(physicalRow) || physicalRow < 0){
            return;
          }
          const seed = selectedHeaderPhysicalRows.size
            ? Array.from(selectedHeaderPhysicalRows)
            : getFullRowSelectionRows()
              .map(rowIndex => toPhysicalRowIndex(rowIndex))
              .filter(rowIndex => Number.isInteger(rowIndex) && rowIndex >= 0);
          const next = new Set(seed);
          if(next.has(physicalRow)){
            next.delete(physicalRow);
          }else{
            next.add(physicalRow);
          }
          selectedHeaderPhysicalRows = next;
          setLastRange(next.size
            ? { from: { row: visualRow, col: fromCol }, to: { row: visualRow, col: toCol } }
            : null);
          renderAg(instance.gridApi);
          if(next.size){
            fireHook('afterSelectionEnd', visualRow, fromCol, visualRow, toCol);
          }
          return;
        }
        clearSelectedHeaderRows();
        let fromRow = visualRow;
        let toRow = visualRow;
        if(extend && normalizedSelectionRange){
          fromRow = Math.min(normalizedSelectionRange.from.row, visualRow);
          toRow = Math.max(normalizedSelectionRange.to.row, visualRow);
        }
        setLastRange({ from: { row: fromRow, col: fromCol }, to: { row: toRow, col: toCol } });
        renderAg(instance.gridApi);
        fireHook('afterSelectionEnd', fromRow, fromCol, toRow, toCol);
      };

      const selectColumnsByHeader = (columns, extend, additive, options)=>{
        const targetColumns = Array.from(new Set((Array.isArray(columns) ? columns : [columns])
          .map(col => Number(col))
          .filter(col => Number.isInteger(col) && col >= 0 && col < colCount)))
          .sort((a, b)=>a - b);
        if(!targetColumns.length){
          return;
        }
        const firstTargetCol = targetColumns[0];
        const lastTargetCol = targetColumns[targetColumns.length - 1];
        const shouldRender = options?.render !== false;
        const deferRender = !!options?.deferRender;
        const renderSelection = ()=>{
          if(!shouldRender){
            return;
          }
          if(deferRender){
            return;
          }
          renderAg(instance.gridApi);
        };
        clearGridCellFocus(instance.gridApi);
        focusGridContainer();
        clearSelectedHeaderRows();
        const lastRow = Math.max(0, getVisualRowCount() - 1);
        if(additive){
          const seed = selectedHeaderColumns.size
            ? Array.from(selectedHeaderColumns)
            : getFullColumnSelectionColumns();
          const next = new Set(seed);
          const allTargetsSelected = targetColumns.every(col => next.has(col));
          if(allTargetsSelected){
            targetColumns.forEach(col => next.delete(col));
          }else{
            targetColumns.forEach(col => next.add(col));
          }
          selectedHeaderColumns = next;
          setLastRange(next.size
            ? { from: { row: 0, col: firstTargetCol }, to: { row: lastRow, col: lastTargetCol } }
            : null);
          renderSelection();
          if(next.size){
            fireHook('afterSelectionEnd', 0, firstTargetCol, lastRow, lastTargetCol);
          }
          return;
        }
        clearSelectedHeaderColumns();
        let fromCol = firstTargetCol;
        let toCol = lastTargetCol;
        if(extend && normalizedSelectionRange){
          fromCol = Math.min(normalizedSelectionRange.from.col, firstTargetCol);
          toCol = Math.max(normalizedSelectionRange.to.col, lastTargetCol);
        }
        setLastRange({ from: { row: 0, col: fromCol }, to: { row: lastRow, col: toCol } });
        renderSelection();
        fireHook('afterSelectionEnd', 0, fromCol, lastRow, toCol);
      };

      const rangesEqual = (rangeA, rangeB)=>{
        if(!rangeA || !rangeB){
          return !rangeA && !rangeB;
        }
        return rangeA.from.row === rangeB.from.row
          && rangeA.from.col === rangeB.from.col
          && rangeA.to.row === rangeB.to.row
          && rangeA.to.col === rangeB.to.col;
      };

      const cloneRange = (range)=>{
        const normalized = normalizeRange(range);
        if(!normalized){
          return null;
        }
        return {
          from: { row: normalized.from.row, col: normalized.from.col },
          to: { row: normalized.to.row, col: normalized.to.col }
        };
      };

      clearSortSelectionGuard = ()=>{
        const docLocal = container?.ownerDocument || document;
        const winLocal = docLocal?.defaultView || global;
        if(sortSelectionGuardTimerId != null){
          try{
            winLocal?.clearTimeout?.(sortSelectionGuardTimerId);
          }catch(err){
            // ignore
          }
        }
        sortSelectionGuardTimerId = null;
        suppressApiSelectionSyncForSort = false;
      };

      const armSortSelectionGuard = ()=>{
        const docLocal = container?.ownerDocument || document;
        const winLocal = docLocal?.defaultView || global;
        if(sortSelectionGuardTimerId != null){
          try{
            winLocal?.clearTimeout?.(sortSelectionGuardTimerId);
          }catch(err){
            // ignore
          }
          sortSelectionGuardTimerId = null;
        }
        sortSelectionGuardTimerId = winLocal?.setTimeout?.(()=>{
          pendingSortSelectionSnapshot = null;
          clearSortSelectionGuard();
        }, 1200) || null;
      };

      armSortSelectionSnapshot = ()=>{
        const rangeSnapshot = cloneRange(normalizedSelectionRange || lastRange);
        const headerCols = selectedHeaderColumns.size
          ? Array.from(selectedHeaderColumns).filter(idx => Number.isInteger(idx) && idx >= 0)
          : [];
        const headerRows = selectedHeaderPhysicalRows.size
          ? Array.from(selectedHeaderPhysicalRows).filter(idx => Number.isInteger(idx) && idx >= 0)
          : [];
        if(!rangeSnapshot && !headerCols.length && !headerRows.length){
          pendingSortSelectionSnapshot = null;
          return;
        }
        const anchorRow = Number(lastRange?.from?.row);
        const anchorCol = Number(lastRange?.from?.col);
        pendingSortSelectionSnapshot = {
          range: rangeSnapshot,
          headerCols,
          headerRows,
          anchor: (Number.isInteger(anchorRow) && Number.isInteger(anchorCol))
            ? { row: anchorRow, col: anchorCol }
            : null
        };
        suppressApiSelectionSyncForSort = true;
        armSortSelectionGuard();
      };

      restoreSortSelectionSnapshot = (api)=>{
        const snapshot = pendingSortSelectionSnapshot;
        pendingSortSelectionSnapshot = null;
        if(!snapshot){
          clearSortSelectionGuard();
          scheduleSelectionDecorationRender();
          if(formulaReferenceOverlayState.ranges.length){
            scheduleFormulaReferenceOverlayRender('sort-changed');
          }
          return;
        }
        isApplyingSortSelectionSnapshot = true;
        try{
          if(Array.isArray(snapshot.headerCols) && snapshot.headerCols.length){
            selectedHeaderColumns = new Set(snapshot.headerCols);
          }else{
            clearSelectedHeaderColumns();
          }
          if(Array.isArray(snapshot.headerRows) && snapshot.headerRows.length){
            selectedHeaderPhysicalRows = new Set(snapshot.headerRows);
          }else{
            clearSelectedHeaderRows();
          }
          if(snapshot.range){
            const restoredRange = cloneRange(snapshot.range);
            if(restoredRange){
              setLastRange(restoredRange);
              const anchor = snapshot.anchor;
              if(anchor
                && restoredRange.from.row === restoredRange.to.row
                && restoredRange.from.col === restoredRange.to.col
                && Number.isInteger(anchor.row)
                && Number.isInteger(anchor.col)){
                const colId = `c${anchor.col}`;
                try{
                  if(typeof api?.setFocusedCell === 'function'){
                    focusVisualCell(api, anchor.row, colId);
                  }
                }catch(err){
                  // ignore focus restore failures
                }
              }
              fireHook('afterSelectionEnd', restoredRange.from.row, restoredRange.from.col, restoredRange.to.row, restoredRange.to.col);
            }
          }
          renderAg(api || instance.gridApi);
        }finally{
          isApplyingSortSelectionSnapshot = false;
          clearSortSelectionGuard();
        }
      };

      const clearHeaderSortSuppression = ()=>{
        pendingHeaderSortSuppression = null;
      };

      const armHeaderSortSuppression = (colId, options)=>{
        if(typeof colId !== 'string' || !colId){
          return;
        }
        clearHeaderSortSuppression();
        pendingHeaderSortSuppression = { colId, any: !!options?.any };
      };

      const handleRowHeaderMouseDown = (event)=>{
        if(event?.button !== 0){
          return;
        }
        clearPasteDrivenSelectionState();
        const target = event?.target && event.target.nodeType === 1 ? event.target : null;
        if(!target || typeof target.closest !== 'function'){
          return;
        }
        if(target.closest('.hot-statistic-header')) return;
        const cell = target.closest('.ag-cell[col-id="__rowHeader"]');
        if(!cell){
          return;
        }
        const rowAttr = cell.closest('.ag-row')?.getAttribute?.('row-index');
        const row = parseVisualRowIndex(rowAttr, cell);
        if(!Number.isInteger(row) || row < 0){
          return;
        }
        isDragSelecting = false;
        dragAnchor = null;
        pendingDragCell = null;
        const additive = !!(event.ctrlKey || event.metaKey);
        isHeaderDragSelecting = !additive;
        headerDragScope = 'row';
        headerDragAnchor = { row: (event.shiftKey && normalizedSelectionRange) ? normalizedSelectionRange.from.row : row };
        pendingHeaderDragIndex = row;
        headerDragRafPending = false;
        if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
          hotDebug('Debug: Shared.hot header drag selection start', { debugLabel, scope: 'row', row });
        }
        selectRowByHeader(row, !!event.shiftKey, additive);
      };

      const handleColumnHeaderMouseDown = (event)=>{
        if(event?.button !== 0){
          return;
        }
        clearPasteDrivenSelectionState();
        const target = event?.target && event.target.nodeType === 1 ? event.target : null;
        if(!target || typeof target.closest !== 'function'){
          return;
        }
        if(target.closest('.hot-col-drag-handle')){
          const headerCell = target.closest('.ag-header-cell');
          const colId = headerCell?.getAttribute?.('col-id');
          if(typeof colId === 'string' && colId.startsWith('c')){
            event.preventDefault?.();
            event.stopPropagation?.();
            event.stopImmediatePropagation?.();
            isDragSelecting = false;
            isHeaderDragSelecting = false;
            headerDragMouseDown = false;
            headerDragScope = null;
            headerDragAnchor = null;
            pendingHeaderDragIndex = null;
            headerDragRafPending = false;
            headerDragStartPointer = null;
            const colIdx = Number(colId.slice(1));
            const dragGroup = resolveColumnGroupForColumn(colIdx);
            if((atomicColumnMoves && !dragGroup) || (dragGroup && !dragGroup.isAnchor)){
              return;
            }
            const selectedCols = dragGroup
              ? dragGroup.columns
              : (resolveSelectedColumnGroup(colIdx) || [colIdx]);
            const dragColIds = selectedCols.map(idx => `c${idx}`);
            startColumnHandleDrag(dragColIds);
          }
          return;
        }
        if(target.closest('.hot-header-action, .hot-statistic-header')){
          // A header action opens a menu; do not
          // rewrite selection on mousedown.
          isHeaderDragSelecting = false;
          headerDragScope = null;
          headerDragAnchor = null;
          pendingHeaderDragIndex = null;
          headerDragRafPending = false;
          headerDragMouseDown = false;
          headerDragColId = null;
          headerDragStartPointer = null;
          return;
        }
        if(target.closest('.ag-header-cell-resize')){
          const resizeHeaderCell = target.closest('.ag-header-cell');
          const resizeColId = resizeHeaderCell?.getAttribute?.('col-id');
          const resizeCol = typeof resizeColId === 'string' && resizeColId.startsWith('c')
            ? Number(resizeColId.slice(1))
            : null;
          if(Number.isInteger(resizeCol)){
            const gesture = beginUniformColumnGroupResize(
              resizeCol,
              instance?.gridApi || null,
              event.clientX
            );
            if(gesture){
              event.preventDefault?.();
              event.stopPropagation?.();
              event.stopImmediatePropagation?.();
            }
          }
          return;
        }
        if(target.closest('.ag-header-icon') || target.closest('.ag-header-cell-menu-button')){
          return;
        }
        const headerCell = target.closest('.ag-header-cell');
        if(!headerCell){
          return;
        }
        const colId = headerCell.getAttribute('col-id');
        if(typeof colId !== 'string' || !colId.startsWith('c')){
          return;
        }
        const col = Number(colId.slice(1));
        if(!Number.isInteger(col) || col < 0){
          return;
        }
        if(event.altKey){
          return;
        }
        const additiveSelection = !!(event.ctrlKey || event.metaKey);
        const selectionIntent = !!(event.shiftKey || additiveSelection);
        headerSelectionHandledOnMouseDownColId = null;
        isDragSelecting = false;
        dragAnchor = null;
        pendingDragCell = null;
        isHeaderDragSelecting = false;
        headerDragScope = 'column';
        headerDragAnchor = { col: (event.shiftKey && normalizedSelectionRange) ? normalizedSelectionRange.from.col : col };
        pendingHeaderDragIndex = col;
        headerDragRafPending = false;
        headerDragMouseDown = true;
        headerDragColId = colId;
        headerDragStartPointer = {
          x: typeof event?.clientX === 'number' ? event.clientX : null,
          y: typeof event?.clientY === 'number' ? event.clientY : null
        };
        if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
          hotDebug('Debug: Shared.hot header drag selection armed', { debugLabel, scope: 'column', col });
        }
        // Keep plain header clicks non-destructive: do not replace the active
        // cell selection unless the user is explicitly extending/toggling a
        // header selection with Shift/Ctrl/Cmd.
        if(!selectionIntent){
          focusGridContainer();
        }
        if(selectionIntent){
          const targetColumns = resolveHeaderClickColumns(col, {
            extend: !!event.shiftKey,
            additive: additiveSelection
          });
          selectColumnsByHeader(targetColumns, !!event.shiftKey, additiveSelection, {
            deferRender: false
          });
          headerSelectionHandledOnMouseDownColId = colId;
        }
        // Keep sort active on plain header clicks; only suppress sorting when
        // the intent is multi-select/extend selection.
        if(event.shiftKey || additiveSelection){
          armHeaderSortSuppression(colId);
        }
      };

      let pendingColumnAutosizeFrame = null;
      let columnAutosizeGeneration = 0;
      const cancelPendingColumnAutosize = ()=>{
        const pending = pendingColumnAutosizeFrame;
        pendingColumnAutosizeFrame = null;
        columnAutosizeGeneration += 1;
        if(!pending){
          return;
        }
        if(pending.kind === 'raf' && typeof pending.win?.cancelAnimationFrame === 'function'){
          pending.win.cancelAnimationFrame(pending.id);
        }else{
          pending.win?.clearTimeout?.(pending.id);
        }
        pending.resolve?.(false);
      };

      const waitForColumnAutosizeFrame = (generation, winLocal)=>new Promise(resolve=>{
        const finish = ()=>{
          pendingColumnAutosizeFrame = null;
          resolve(!instance?.__destroyed && generation === columnAutosizeGeneration);
        };
        if(typeof winLocal?.requestAnimationFrame === 'function'){
          pendingColumnAutosizeFrame = {
            kind: 'raf',
            id: winLocal.requestAnimationFrame(finish),
            win: winLocal,
            resolve
          };
          return;
        }
        pendingColumnAutosizeFrame = {
          kind: 'timeout',
          id: winLocal?.setTimeout?.(finish, 0),
          win: winLocal,
          resolve
        };
      });

      const collectRenderedAutosizeColumns = pendingIds=>{
        if(!container || typeof container.querySelectorAll !== 'function'){
          return [];
        }
        const rendered = new Set(Array.from(container.querySelectorAll(
          '.ag-cell[col-id], .ag-header-cell[col-id]'
        )).map(cell=>cell.getAttribute('col-id')).filter(Boolean));
        return Array.from(pendingIds).filter(colId=>rendered.has(colId));
      };

      const handleColumnResizeDoubleClick = (event)=>{
        const target = event?.target && event.target.nodeType === 1 ? event.target : null;
        if(!target || typeof target.closest !== 'function' || !target.closest('.ag-header-cell-resize')){
          return;
        }
        const selectedColumns = new Set(getSelectedHeaderColumnsSorted());
        const titleRow = Number.isInteger(headerRowIndex) && Array.isArray(dataHandle.current?.[headerRowIndex])
          ? dataHandle.current[headerRowIndex]
          : [];
        const titledColumns = Array.from({ length: colCount }, (_, col)=>col)
          .filter(col=>String(titleRow[col] ?? '').trim() !== '');
        const allTitledColumnsSelected = titledColumns.length > 1
          && titledColumns.every(col=>selectedColumns.has(col));
        if(!allTitledColumnsSelected){
          return;
        }
        const api = instance?.gridApi || null;
        if(typeof api?.autoSizeColumns !== 'function'){
          return;
        }
        event.preventDefault?.();
        event.stopPropagation?.();
        event.stopImmediatePropagation?.();
        const docLocal = container?.ownerDocument || document;
        const winLocal = docLocal?.defaultView || global;
        cancelPendingColumnAutosize();
        const generation = columnAutosizeGeneration;
        const authority = getAgHorizontalScrollAuthority();
        const originalScrollLeft = Number(authority?.scrollLeft) || 0;
        const pendingIds = new Set(titledColumns.map(col=>`c${col}`));
        const autosizeRendered = fallbackColId=>{
          const renderedIds = collectRenderedAutosizeColumns(pendingIds);
          const batch = renderedIds.length
            ? renderedIds
            : (fallbackColId && pendingIds.has(fallbackColId) ? [fallbackColId] : []);
          if(!batch.length){
            return false;
          }
          api.autoSizeColumns(batch, false);
          batch.forEach(colId=>pendingIds.delete(colId));
          return true;
        };
        void (async ()=>{
          autosizeRendered(null);
          while(pendingIds.size && generation === columnAutosizeGeneration && !instance?.__destroyed){
            const nextColId = pendingIds.values().next().value;
            if(typeof api.ensureColumnVisible !== 'function'){
              api.autoSizeColumns(Array.from(pendingIds), false);
              pendingIds.clear();
              break;
            }
            api.ensureColumnVisible(nextColId, 'middle');
            if(!await waitForColumnAutosizeFrame(generation, winLocal)
              || !await waitForColumnAutosizeFrame(generation, winLocal)){
              return;
            }
            autosizeRendered(nextColId);
          }
          if(generation !== columnAutosizeGeneration || instance?.__destroyed){
            return;
          }
          setAgHorizontalScrollAuthorityLeft(originalScrollLeft, 'column-autosize-restore', authority);
          persistColumnWidthOverrides(api, 'selected-columns-autosize');
          syncOwnerTabTableUiState(instance, 'table-column-widths-autosized');
        })();
      };

      const handleColumnHeaderMouseUp = (event)=>{
        if(!pendingHeaderSortSuppression){
          return;
        }
        // If a click isn't emitted (drag/move/resize), don't let the suppression linger.
        // setTimeout(0) runs after the click event dispatch in browsers.
        win?.setTimeout?.(()=>clearHeaderSortSuppression(), 0);
      };

      const handleColumnHeaderClick = (event)=>{
        const target = event?.target && event.target.nodeType === 1 ? event.target : null;
        if(!target || typeof target.closest !== 'function'){
          return;
        }
        if(!container?.contains?.(target)){
          return;
        }
        const headerCell = target.closest('.ag-header-cell');
        if(!headerCell){
          return;
        }
        const colId = headerCell.getAttribute('col-id');
        const isDataColumn = typeof colId === 'string' && colId.startsWith('c');
        if(!isDataColumn){
          const suppressionNonData = pendingHeaderSortSuppression;
          if(suppressionNonData){
            clearHeaderSortSuppression();
          }
          return;
        }
        if(target.closest('.hot-statistic-header')) return;
        const onSortIndicator = !!target.closest('.hot-header-action');
        const onDragHandle = !!target.closest('.hot-col-drag-handle');
        const onResizeHandle = !!target.closest('.ag-header-cell-resize');
        const onMenuButton = !!target.closest('.ag-header-cell-menu-button');
        const onHeaderIcon = !!target.closest('.ag-header-icon');
        const col = Number(colId.slice(1));
        const isValidCol = Number.isInteger(col) && col >= 0;
        if(!onSortIndicator && !onDragHandle && !onResizeHandle && !onMenuButton && !onHeaderIcon){
          if(suppressNextHeaderLabelClickSelection){
            suppressNextHeaderLabelClickSelection = false;
            event.preventDefault?.();
            event.stopPropagation?.();
            event.stopImmediatePropagation?.();
            return;
          }
          if(headerSelectionHandledOnMouseDownColId === colId){
            headerSelectionHandledOnMouseDownColId = null;
            event.preventDefault?.();
            event.stopPropagation?.();
            event.stopImmediatePropagation?.();
            return;
          }
          if(isValidCol){
            const additiveSelection = !!(event.ctrlKey || event.metaKey);
            const extendSelection = !!event.shiftKey;
            const targetColumns = resolveHeaderClickColumns(col, {
              extend: extendSelection,
              additive: additiveSelection
            });
            selectColumnsByHeader(targetColumns, extendSelection, additiveSelection, {
              deferRender: false
            });
          }
          event.preventDefault?.();
          event.stopPropagation?.();
          event.stopImmediatePropagation?.();
          return;
        }
        const suppression = pendingHeaderSortSuppression;
        if(!suppression){
          return;
        }
        if(!suppression.any && colId !== suppression.colId){
          clearHeaderSortSuppression();
          return;
        }
        clearHeaderSortSuppression();
        event.preventDefault?.();
        event.stopPropagation?.();
        event.stopImmediatePropagation?.();
      };

      const resolveRowIndexFromEvent = (event)=>{
        const target = event?.target && event.target.nodeType === 1 ? event.target : null;
        if(!target || typeof target.closest !== 'function'){
          const x = typeof event?.clientX === 'number' ? event.clientX : null;
          const y = typeof event?.clientY === 'number' ? event.clientY : null;
          if(x != null && y != null){
            try{
              const doc = container?.ownerDocument || document;
              const hit = doc.elementFromPoint?.(x, y);
              const coords = resolveCellCoordsFromNode(hit);
              if(coords){
                return coords.row;
              }
            }catch(err){
              // ignore
            }
            const estimated = estimateRowIndexFromPointer(y);
            if(estimated != null){
              return estimated;
            }
          }
          return null;
        }
        const rowNode = target.closest('.ag-row');
        const rowAttr = rowNode?.getAttribute?.('row-index');
        const row = parseVisualRowIndex(rowAttr, rowNode);
        if(Number.isInteger(row) && row >= 0){
          return row;
        }
        const coords = resolveCellCoords(event);
        if(coords){
          return coords.row;
        }
        const x = typeof event?.clientX === 'number' ? event.clientX : null;
        const y = typeof event?.clientY === 'number' ? event.clientY : null;
        if(x != null && y != null){
          try{
            const doc = container?.ownerDocument || document;
            const hit = doc.elementFromPoint?.(x, y);
            const coordsFromPoint = resolveCellCoordsFromNode(hit);
            if(coordsFromPoint){
              return coordsFromPoint.row;
            }
          }catch(err){
            // ignore
          }
          const estimated = estimateRowIndexFromPointer(y);
          if(estimated != null){
            return estimated;
          }
        }
        return null;
      };

      const resolveColIndexFromEvent = (event)=>{
        const resolveFromNode = (node)=>{
          if(!node || typeof node.closest !== 'function'){
            return null;
          }
          const headerCell = node.closest('.ag-header-cell');
          if(headerCell){
            const colId = headerCell.getAttribute('col-id');
            if(typeof colId === 'string' && colId.startsWith('c')){
              const col = Number(colId.slice(1));
              if(Number.isInteger(col) && col >= 0){
                return col;
              }
            }
          }
          const cell = node.closest('.ag-cell');
          if(cell){
            const colId = cell.getAttribute('col-id');
            if(typeof colId === 'string' && colId.startsWith('c')){
              const col = Number(colId.slice(1));
              if(Number.isInteger(col) && col >= 0){
                return col;
              }
            }
          }
          return null;
        };

        const target = event?.target && event.target.nodeType === 1 ? event.target : null;
        const fromTarget = resolveFromNode(target);
        if(fromTarget != null){
          return fromTarget;
        }

        const x = typeof event?.clientX === 'number' ? event.clientX : null;
        const y = typeof event?.clientY === 'number' ? event.clientY : null;
        if(x != null && y != null){
          try{
            const doc = container?.ownerDocument || document;
            const hit = doc.elementFromPoint?.(x, y);
            const fromPoint = resolveFromNode(hit);
            if(fromPoint != null){
              return fromPoint;
            }
          }catch(err){
            // ignore
          }
        }
        const coords = resolveCellCoords(event);
        return coords ? coords.col : null;
      };

      const resolveCellCoordsFromPoint = (x, y)=>{
        if(x == null || y == null){
          return null;
        }
        try{
          const doc = container?.ownerDocument || document;
          const hit = doc.elementFromPoint?.(x, y);
          return resolveCellCoordsFromNode(hit);
        }catch(err){
          return null;
        }
      };

      const queueFillDragPreviewUpdate = (target)=>{
        pendingFillTarget = target;
        if(fillDragRafPending){
          return;
        }
        fillDragRafPending = true;
        raf(()=>{
          fillDragRafPending = false;
          const activeTarget = pendingFillTarget;
          pendingFillTarget = null;
          if(!isFillHandleDragging || !activeTarget){
            return;
          }
          const selection = fillDragStartSelection;
          if(!selection){
            return;
          }
          const direction = resolveFillDirection(activeTarget);
          if(direction){
            fillDragDirection = direction;
          }
          const activeDirection = fillDragDirection;
          if(!activeDirection){
            if(normalizedFillPreviewRange){
              setFillPreviewRange(null);
            }
            return;
          }
          if(activeDirection === 'down' || activeDirection === 'up'){
            let row = activeTarget.row;
            if(!Number.isInteger(row)){
              row = estimateRowIndexFromPointer(activeTarget.clientY);
            }
            if(!Number.isInteger(row)){
              return;
            }
            const cappedRow = Math.max(0, Math.min(row, Math.max(0, autoGrowthConfig.rowCap - 1)));
            ensureRowsForTarget(cappedRow);
            const preview = buildFillPreviewRange(selection, activeDirection, cappedRow);
            if(!rangesEqual(preview, normalizedFillPreviewRange)){
              setFillPreviewRange(preview);
            }
            return;
          }
          const col = activeTarget.col;
          if(!Number.isInteger(col)){
            return;
          }
          const cappedCol = Math.max(0, Math.min(col, Math.max(0, autoGrowthConfig.colCap - 1)));
          ensureColsForTarget(cappedCol);
          const preview = buildFillPreviewRange(selection, activeDirection, cappedCol);
          if(!rangesEqual(preview, normalizedFillPreviewRange)){
            setFillPreviewRange(preview);
          }
        });
      };

      const AUTO_SCROLL_THRESHOLD = 24;
      const AUTO_SCROLL_MAX_STEP = 28;
      const computeAutoScrollStep = (distance)=>{
        const ratio = Math.min(1, Math.max(0, distance / AUTO_SCROLL_THRESHOLD));
        return Math.max(4, Math.round(AUTO_SCROLL_MAX_STEP * ratio));
      };

      const resolveVerticalScrollTargets = ()=>{
        const candidates = [
          resolveViewport(),
          container?.querySelector?.('.ag-body-viewport'),
          container?.querySelector?.('.ag-center-cols-viewport'),
          container?.querySelector?.('.ag-body-vertical-scroll-viewport'),
          container?.querySelector?.('.ag-body-vertical-scroll')
        ];
        const unique = [];
        candidates.forEach(el=>{
          if(el && unique.indexOf(el) === -1){
            unique.push(el);
          }
        });
        return unique;
      };

      const resolveHorizontalScrollTargets = ()=>{
        const candidates = [
          container?.querySelector?.('.ag-center-cols-viewport'),
          container?.querySelector?.('.ag-body-horizontal-scroll-viewport'),
          container?.querySelector?.('.ag-body-horizontal-scroll'),
          resolveViewport()
        ];
        const unique = [];
        candidates.forEach(el=>{
          if(el && unique.indexOf(el) === -1){
            unique.push(el);
          }
        });
        return unique;
      };

      const applyScrollDelta = (targets, prop, delta)=>{
        let moved = false;
        (targets || []).forEach(el=>{
          if(!el || typeof el[prop] !== 'number'){
            return;
          }
          const prev = el[prop];
          el[prop] = prev + delta;
          if(el[prop] !== prev){
            moved = true;
          }
        });
        return moved;
      };

      const resolveEffectiveVerticalRect = (baseRect)=>{
        if(!baseRect){
          return null;
        }
        let bottom = baseRect.bottom;
        const doc = container?.ownerDocument || document;
        const dock = doc.getElementById('workspaceTabsDock') || doc.querySelector('.workspace-tabs-dock');
        if(dock && typeof dock.getBoundingClientRect === 'function'){
          const dockRect = dock.getBoundingClientRect();
          if(dockRect.top < bottom && dockRect.bottom > baseRect.top){
            bottom = Math.min(bottom, dockRect.top);
          }
        }
        const win = doc.defaultView || global;
        if(container && typeof doc.elementFromPoint === 'function' && win){
          const maxX = Number.isFinite(win.innerWidth) ? win.innerWidth : baseRect.right;
          const maxY = Number.isFinite(win.innerHeight) ? win.innerHeight : baseRect.bottom;
          const sampleX = Math.min(Math.max(baseRect.left + 4, 0), Math.max(0, maxX - 1));
          const sampleY = Math.min(Math.max(baseRect.bottom - 1, 0), Math.max(0, maxY - 1));
          try{
            const hit = doc.elementFromPoint(sampleX, sampleY);
            if(hit && !container.contains(hit) && typeof hit.getBoundingClientRect === 'function'){
              const hitRect = hit.getBoundingClientRect();
              if(hitRect.top < bottom && hitRect.bottom > baseRect.top){
                bottom = Math.min(bottom, hitRect.top);
              }
            }
          }catch(err){
            // ignore overlay hit-test failures
          }
        }
        return {
          top: baseRect.top,
          bottom,
          left: baseRect.left,
          right: baseRect.right
        };
      };

      const getGridRowHeight = ()=>{
        const style = container ? (container.ownerDocument || document).defaultView?.getComputedStyle(container) : null;
        if(style && typeof style.getPropertyValue === 'function'){
          const raw = style.getPropertyValue('--graphitix-ag-row-height') || style.getPropertyValue('--ag-row-height') || '';
          const parsed = Number.parseFloat(raw);
          if(Number.isFinite(parsed) && parsed > 0){
            return parsed;
          }
        }
        return DEFAULT_GRID_ROW_HEIGHT;
      };

      const getDisplayedRowRange = (api)=>{
        const count = typeof api?.getDisplayedRowCount === 'function' ? api.getDisplayedRowCount() : dataHandle.current.length;
        const total = Math.max(0, Number(count) || 0);
        let first = typeof api?.getFirstDisplayedRowIndex === 'function'
          ? api.getFirstDisplayedRowIndex()
          : (typeof api?.getFirstDisplayedRow === 'function' ? api.getFirstDisplayedRow() : 0);
        let last = typeof api?.getLastDisplayedRowIndex === 'function'
          ? api.getLastDisplayedRowIndex()
          : (typeof api?.getLastDisplayedRow === 'function' ? api.getLastDisplayedRow() : (total > 0 ? total - 1 : 0));
        if(!Number.isInteger(first) || first < 0){
          first = 0;
        }
        if(!Number.isInteger(last) || last < 0){
          last = total > 0 ? total - 1 : 0;
        }
        return { first, last, count: total };
      };

      const estimateRowIndexFromPointer = (pointerY)=>{
        const api = instance?.gridApi;
        if(!api || pointerY == null){
          return null;
        }
        const viewport = resolveViewport()
          || container?.querySelector?.('.ag-body-viewport')
          || container?.querySelector?.('.ag-center-cols-viewport')
          || container?.querySelector?.('.ag-body-vertical-scroll-viewport');
        if(!viewport || typeof viewport.getBoundingClientRect !== 'function'){
          return null;
        }
        const rect = resolveEffectiveVerticalRect(viewport.getBoundingClientRect());
        const rectHeight = rect ? (rect.bottom - rect.top) : 0;
        if(!rect || rectHeight <= 0){
          return null;
        }
        const rowHeight = getGridRowHeight();
        let first = typeof api.getFirstDisplayedRowIndex === 'function'
          ? api.getFirstDisplayedRowIndex()
          : (typeof api.getFirstDisplayedRow === 'function' ? api.getFirstDisplayedRow() : 0);
        if(!Number.isInteger(first) || first < 0){
          first = 0;
        }
        const count = typeof api.getDisplayedRowCount === 'function' ? api.getDisplayedRowCount() : dataHandle.current.length;
        const maxIndex = Math.max(0, (Number(count) || 0) - 1);
        const offset = pointerY - rect.top;
        const delta = Math.floor(offset / Math.max(1, rowHeight));
        let index = first + delta;
        if(!Number.isFinite(index)){
          return null;
        }
        index = Math.max(0, Math.min(maxIndex, Math.round(index)));
        return index + (usePinnedRows ? pinRowCount : 0);
      };

      const scrollGridVerticallyByRows = (direction, distance)=>{
        const api = instance?.gridApi;
        if(!api || typeof api.ensureIndexVisible !== 'function'){
          return false;
        }
        if(typeof api.getVerticalPixelRange === 'function' && typeof api.setVerticalScrollPosition === 'function'){
          try{
            const range = api.getVerticalPixelRange();
            const delta = computeAutoScrollStep(distance) * (direction === 'up' ? -1 : 1);
            api.setVerticalScrollPosition((range?.top || 0) + delta);
            return true;
          }catch(err){
            // fall back to row-based scroll
          }
        }
        const range = getDisplayedRowRange(api);
        if(range.count <= 0){
          return false;
        }
        const rowHeight = getGridRowHeight();
        const stepRows = Math.max(1, Math.round(computeAutoScrollStep(distance) / Math.max(1, rowHeight)));
        if(direction === 'up'){
          const target = Math.max(0, range.first - stepRows);
          try{
            api.ensureIndexVisible(target, 'top');
          }catch(err){
            api.ensureIndexVisible(target);
          }
          return true;
        }
        if(direction === 'down'){
          const maxIndex = Math.max(0, range.count - 1);
          const target = Math.min(maxIndex, range.last + stepRows);
          try{
            api.ensureIndexVisible(target, 'bottom');
          }catch(err){
            api.ensureIndexVisible(target);
          }
          return true;
        }
        return false;
      };

      const maybeAutoScrollPointer = (pointer)=>{
        if(!pointer){
          return false;
        }
        const pointerX = pointer.x;
        const pointerY = pointer.y;
        if(pointerX == null && pointerY == null){
          return false;
        }
        const verticalViewport = resolveViewport()
          || container?.querySelector?.('.ag-body-viewport')
          || container?.querySelector?.('.ag-center-cols-viewport')
          || container?.querySelector?.('.ag-body-vertical-scroll-viewport')
          || container;
        const verticalRect = resolveEffectiveVerticalRect(verticalViewport?.getBoundingClientRect?.());
        let scrolled = false;
        if(verticalRect && pointerY != null){
          const distTop = (verticalRect.top + AUTO_SCROLL_THRESHOLD) - pointerY;
          const distBottom = pointerY - (verticalRect.bottom - AUTO_SCROLL_THRESHOLD);
          if(distTop > 0){
            const delta = -computeAutoScrollStep(distTop);
            const moved = applyScrollDelta(resolveVerticalScrollTargets(), 'scrollTop', delta);
            scrolled = moved || scrolled;
            if(!moved){
              scrolled = scrollGridVerticallyByRows('up', distTop) || scrolled;
            }
          }else if(distBottom > 0){
            const delta = computeAutoScrollStep(distBottom);
            const moved = applyScrollDelta(resolveVerticalScrollTargets(), 'scrollTop', delta);
            scrolled = moved || scrolled;
            if(!moved){
              scrolled = scrollGridVerticallyByRows('down', distBottom) || scrolled;
            }
          }
        }

        const horizontalViewport = container?.querySelector?.('.ag-body-horizontal-scroll-viewport')
          || container?.querySelector?.('.ag-body-horizontal-scroll')
          || verticalViewport;
        const horizontalRect = horizontalViewport?.getBoundingClientRect?.();
        if(horizontalRect && pointerX != null){
          const distLeft = (horizontalRect.left + AUTO_SCROLL_THRESHOLD) - pointerX;
          const distRight = pointerX - (horizontalRect.right - AUTO_SCROLL_THRESHOLD);
          if(distLeft > 0){
            scrolled = applyScrollDelta(resolveHorizontalScrollTargets(), 'scrollLeft', -computeAutoScrollStep(distLeft)) || scrolled;
          }else if(distRight > 0){
            scrolled = applyScrollDelta(resolveHorizontalScrollTargets(), 'scrollLeft', computeAutoScrollStep(distRight)) || scrolled;
          }
        }
        return scrolled;
      };

      const scheduleFillAutoScroll = ()=>{
        if(fillAutoScrollRafId != null){
          return;
        }
        fillAutoScrollRafId = raf(()=>{
          fillAutoScrollRafId = null;
          if(!isFillHandleDragging){
            return;
          }
          const didScroll = maybeAutoScrollPointer(fillDragLastPointer);
          if(didScroll && fillDragLastPointer){
            const proxyEvent = { clientX: fillDragLastPointer.x, clientY: fillDragLastPointer.y, target: null };
            const nextTarget = {
              row: resolveRowIndexFromEvent(proxyEvent),
              col: resolveColIndexFromEvent(proxyEvent),
              clientX: fillDragLastPointer.x,
              clientY: fillDragLastPointer.y
            };
            queueFillDragPreviewUpdate(nextTarget);
          }
          scheduleFillAutoScroll();
        });
      };

      const queueSelectionDragUpdate = (coords)=>{
        if(!coords){
          return;
        }
        pendingDragCell = coords;
        if(dragRafPending){
          return;
        }
        dragRafPending = true;
        raf(()=>{
          dragRafPending = false;
          if(!isDragSelecting || !pendingDragCell){
            return;
          }
          const anchor = dragAnchor || pendingDragCell;
          setLastRange({ from: anchor, to: pendingDragCell });
          renderAg(instance.gridApi);
        });
      };

      const scheduleSelectionAutoScroll = ()=>{
        if(selectionAutoScrollRafId != null){
          return;
        }
        selectionAutoScrollRafId = raf(()=>{
          selectionAutoScrollRafId = null;
          if(!isDragSelecting){
            return;
          }
          const didScroll = maybeAutoScrollPointer(selectionDragLastPointer);
          if(didScroll && selectionDragLastPointer){
            let coords = resolveCellCoordsFromPoint(selectionDragLastPointer.x, selectionDragLastPointer.y);
            if(!coords){
              const row = estimateRowIndexFromPointer(selectionDragLastPointer.y);
              let col = resolveColIndexFromEvent({ clientX: selectionDragLastPointer.x, clientY: selectionDragLastPointer.y, target: null });
              if(Number.isInteger(row)){
                if(!Number.isInteger(col)){
                  col = pendingDragCell?.col ?? dragAnchor?.col ?? normalizedSelectionRange?.to?.col ?? null;
                }
                if(Number.isInteger(col)){
                  coords = { row, col };
                }
              }
            }
            if(coords){
              queueSelectionDragUpdate(coords);
            }
          }
          scheduleSelectionAutoScroll();
        });
      };

      const handleMouseDown = (event)=>{
        if(event?.button !== 0){
          return;
        }
        clearPasteDrivenSelectionState();
        if(startFormulaReferenceDragFromPointer(event)){
          return;
        }
        let coords = resolveCellCoords(event);
        if(!coords){
          const target = event?.target && event.target.nodeType === 1 ? event.target : null;
          const cell = target && typeof target.closest === 'function' ? target.closest('.ag-cell') : null;
          const colId = cell?.getAttribute?.('col-id') || null;
          if(cell && typeof colId === 'string' && colId.startsWith('c')){
            const row = resolveRowIndexFromEvent(event);
            const col = colIdToIndex(colId);
            if(Number.isInteger(row) && row >= 0 && Number.isInteger(col) && col >= 0){
              coords = { row, col };
            }
          }
        }
        if(!coords){
          return;
        }
        clearSelectedHeaderColumns();
        clearSelectedHeaderRows();
        isDragSelecting = true;
        selectionDragLastPointer = {
          x: typeof event?.clientX === 'number' ? event.clientX : null,
          y: typeof event?.clientY === 'number' ? event.clientY : null
        };
        pendingDragCell = coords;
        isHeaderDragSelecting = false;
        headerDragScope = null;
        headerDragAnchor = null;
        pendingHeaderDragIndex = null;
        headerDragRafPending = false;
        headerDragMouseDown = false;
        headerDragColId = null;
        dragAnchor = (event.shiftKey && normalizedSelectionRange) ? normalizedSelectionRange.from : coords;
        setLastRange({ from: dragAnchor, to: coords });
        renderAg(instance.gridApi);
      };

      const handleMouseMove = (event)=>{
        if(uniformColumnGroupResizeGesture){
          const buttons = typeof event?.buttons === 'number' ? event.buttons : null;
          if(buttons !== null && (buttons & 1) !== 1){
            finishUniformColumnGroupResize();
            return;
          }
          updateUniformColumnGroupResize(event);
          event.preventDefault?.();
          event.stopPropagation?.();
          event.stopImmediatePropagation?.();
          return;
        }
        if(isFillHandleDragging){
          const buttons = typeof event?.buttons === 'number' ? event.buttons : null;
          if(buttons !== null){
            if((buttons & 1) === 1){
              fillDragButtonsSeen = true;
            }else if(fillDragButtonsSeen){
              resetFillHandleDrag('button-up');
              return;
            }
          }
          const clientX = typeof event?.clientX === 'number' ? event.clientX : null;
          const clientY = typeof event?.clientY === 'number' ? event.clientY : null;
          fillDragLastPointer = { x: clientX, y: clientY };
          const target = {
            row: resolveRowIndexFromEvent(event),
            col: resolveColIndexFromEvent(event),
            clientX,
            clientY
          };
          queueFillDragPreviewUpdate(target);
          scheduleFillAutoScroll();
          event.preventDefault?.();
          event.stopPropagation?.();
          event.stopImmediatePropagation?.();
          return;
        }
        if(formulaReferenceDragState){
          const buttons = typeof event?.buttons === 'number' ? event.buttons : null;
          if(buttons !== null && (buttons & 1) !== 1){
            stopFormulaReferenceDrag('button-up');
            return;
          }
          const clientX = typeof event?.clientX === 'number' ? event.clientX : null;
          const clientY = typeof event?.clientY === 'number' ? event.clientY : null;
          formulaReferenceDragLastPointer = { x: clientX, y: clientY };
          updateFormulaReferenceDragFromPointer(event);
          scheduleFormulaReferenceAutoScroll();
          event.preventDefault?.();
          event.stopPropagation?.();
          event.stopImmediatePropagation?.();
          return;
        }
        if(isColumnHandleDragging){
          const buttons = typeof event?.buttons === 'number' ? event.buttons : null;
          const leftDown = buttons !== null ? ((buttons & 1) === 1) : true;
          if(!leftDown){
            stopColumnHandleDrag();
            return;
          }
          const positions = getDisplayedDataColumnPositions();
          if(!positions || !Array.isArray(columnHandleDragColIds) || !columnHandleDragColIds.length){
            return;
          }

          const draggedEntries = positions
            .filter(entry => columnHandleDragColIds.includes(entry.colId))
            .sort((a, b)=>a.index - b.index);
          if(!draggedEntries.length){
            return;
          }
          const draggedColIdsOrdered = draggedEntries.map(entry => entry.colId);
          const movingIndices = draggedEntries.map(entry => entry.index);
          const minMovingIndex = movingIndices[0];
          const maxMovingIndex = movingIndices[movingIndices.length - 1];
          const movingCount = movingIndices.length;

          const minIndex = positions[0].index;
          const maxIndex = positions[positions.length - 1].index;
          let targetBefore = null;
          let targetHoverColId = null;

          const x = typeof event?.clientX === 'number' ? event.clientX : null;
          const y = typeof event?.clientY === 'number' ? event.clientY : null;
          const docLocal = container?.ownerDocument || document;
          if(x != null && y != null && typeof docLocal?.elementFromPoint === 'function'){
            try{
              const hit = docLocal.elementFromPoint(x, y);
              const headerCell = hit?.closest?.('.ag-header-cell') || null;
              const hitColId = headerCell?.getAttribute?.('col-id') || null;
              const hoverEntry = positions.find(entry => entry.colId === hitColId) || null;
              if(hoverEntry && !columnHandleDragColIds.includes(hitColId)){
                targetHoverColId = hitColId;
                const rect = headerCell.getBoundingClientRect?.();
                const rectWidth = Number(rect?.width);
                const rectLeft = Number(rect?.left);
                const placeAfter = Number.isFinite(rectWidth) && rectWidth > 0 && Number.isFinite(rectLeft)
                  ? ((x - rectLeft) / rectWidth) >= 0.5
                  : false;
                targetBefore = hoverEntry.index + (placeAfter ? 1 : 0);
              }
            }catch(err){
              // ignore hit-test failures; fall back to coarse targeting
            }
          }

          if(targetBefore == null){
            const overColIdx = resolveColIndexFromEvent(event);
            if(overColIdx == null){
              return;
            }
            const overColId = `c${overColIdx}`;
            const hoverEntry = positions.find(entry => entry.colId === overColId) || null;
            if(!hoverEntry || columnHandleDragColIds.includes(overColId)){
              return;
            }
            targetHoverColId = overColId;
            targetBefore = hoverEntry.index;
          }

          targetBefore = snapColumnHandleTargetBeforeToGroupBoundary(
            targetBefore,
            targetHoverColId,
            positions,
            columnHandleDragColIds
          );
          targetBefore = Math.min(maxIndex + 1, Math.max(minIndex, targetBefore));
          if(targetBefore >= minMovingIndex && targetBefore <= (maxMovingIndex + 1)){
            return;
          }

          const countMovingBefore = movingIndices.filter(idx => idx < targetBefore).length;
          let effectiveToIndex = targetBefore - countMovingBefore;
          effectiveToIndex = Math.max(0, effectiveToIndex);

          if(targetBefore > maxMovingIndex){
            effectiveToIndex = Math.max(0, Math.min(effectiveToIndex, (maxIndex + 1) - movingCount));
          }
          pendingColumnHandleMoveIndex = effectiveToIndex;
          if(!columnHandleMoveRafPending){
            columnHandleMoveRafPending = true;
            raf(()=>{
              columnHandleMoveRafPending = false;
              if(!isColumnHandleDragging || !Array.isArray(columnHandleDragColIds) || !columnHandleDragColIds.length || pendingColumnHandleMoveIndex == null){
                return;
              }
              const nextTarget = pendingColumnHandleMoveIndex;
              pendingColumnHandleMoveIndex = null;
              if(columnHandleLastTargetIndex === nextTarget){
                return;
              }
              if(moveDisplayedColumnsTo(draggedColIdsOrdered, nextTarget)) columnHandleLastTargetIndex = nextTarget;
            });
          }
          event.preventDefault?.();
          event.stopPropagation?.();
          event.stopImmediatePropagation?.();
          return;
        }
        if(headerDragMouseDown && headerDragScope === 'column' && !isHeaderDragSelecting){
          const buttons = typeof event?.buttons === 'number' ? event.buttons : null;
          const leftDown = buttons !== null ? ((buttons & 1) === 1) : !!(event?.which === 1);
          if(leftDown){
            const dragThreshold = 3;
            const startX = Number(headerDragStartPointer?.x);
            const startY = Number(headerDragStartPointer?.y);
            const nextX = typeof event?.clientX === 'number' ? event.clientX : null;
            const nextY = typeof event?.clientY === 'number' ? event.clientY : null;
            if(Number.isFinite(startX) && Number.isFinite(startY) && Number.isFinite(nextX) && Number.isFinite(nextY)){
              const movedX = Math.abs(nextX - startX);
              const movedY = Math.abs(nextY - startY);
              if(Math.max(movedX, movedY) < dragThreshold){
                const anchorCol = (typeof headerDragColId === 'string' && headerDragColId.startsWith('c'))
                  ? Number(headerDragColId.slice(1))
                  : null;
                const hoverCol = resolveColIndexFromEvent(event);
                if(!Number.isInteger(anchorCol) || !Number.isInteger(hoverCol) || hoverCol === anchorCol){
                  return;
                }
              }
            }
            isHeaderDragSelecting = true;
            event.preventDefault?.();
            event.stopPropagation?.();
            event.stopImmediatePropagation?.();
            if(headerDragColId){
              armHeaderSortSuppression(headerDragColId, { any: true });
            }
            if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
              hotDebug('Debug: Shared.hot header drag selection start', { debugLabel, scope: 'column' });
            }
          }
        }
        if(isHeaderDragSelecting){
          const scope = headerDragScope;
          const anchor = headerDragAnchor;
          if(!scope || !anchor){
            return;
          }
          const nextIndex = scope === 'row' ? resolveRowIndexFromEvent(event) : resolveColIndexFromEvent(event);
          if(nextIndex == null){
            return;
          }
          pendingHeaderDragIndex = nextIndex;
          if(headerDragRafPending){
            return;
          }
          headerDragRafPending = true;
          raf(()=>{
            headerDragRafPending = false;
            if(!isHeaderDragSelecting || pendingHeaderDragIndex == null || !headerDragAnchor){
              return;
            }
            if(headerDragScope === 'row'){
              const nextRow = pendingHeaderDragIndex;
              const anchorRow = Number(headerDragAnchor.row ?? nextRow);
              const fromRow = Math.min(anchorRow, nextRow);
              const toRow = Math.max(anchorRow, nextRow);
              const fromCol = 0;
              const toCol = Math.max(0, colCount - 1);
              clearGridCellFocus(instance.gridApi);
              setLastRange({ from: { row: fromRow, col: fromCol }, to: { row: toRow, col: toCol } });
              renderAg(instance.gridApi);
              return;
            }
            const nextCol = pendingHeaderDragIndex;
            const anchorCol = Number(headerDragAnchor.col ?? nextCol);
            const lastRow = Math.max(0, getVisualRowCount() - 1);
            const fromCol = Math.min(anchorCol, nextCol);
            const toCol = Math.max(anchorCol, nextCol);
            clearGridCellFocus(instance.gridApi);
            setLastRange({ from: { row: 0, col: fromCol }, to: { row: lastRow, col: toCol } });
            renderAg(instance.gridApi);
          });
          return;
        }
        if(!isDragSelecting){
          return;
        }
        const clientX = typeof event?.clientX === 'number' ? event.clientX : null;
        const clientY = typeof event?.clientY === 'number' ? event.clientY : null;
        let coords = resolveCellCoords(event);
        if(!coords && clientX != null && clientY != null){
          coords = resolveCellCoordsFromPoint(clientX, clientY);
          if(!coords){
            const row = estimateRowIndexFromPointer(clientY);
            let col = resolveColIndexFromEvent({ clientX, clientY, target: null });
            if(Number.isInteger(row)){
              if(!Number.isInteger(col)){
                col = pendingDragCell?.col ?? dragAnchor?.col ?? normalizedSelectionRange?.to?.col ?? null;
              }
              if(Number.isInteger(col)){
                coords = { row, col };
              }
            }
          }
        }
        selectionDragLastPointer = { x: clientX, y: clientY };
        if(coords){
          queueSelectionDragUpdate(coords);
        }
        scheduleSelectionAutoScroll();
      };

      const handleMouseUp = ()=>{
        if(uniformColumnGroupResizeGesture){
          finishUniformColumnGroupResize();
          return;
        }
        if(formulaReferenceDragState){
          stopFormulaReferenceDrag('mouseup');
          return;
        }
        if(isFillHandleDragging){
          const selection = fillDragStartSelection;
          const preview = normalizedFillPreviewRange;
          const applied = applyFillDragPreview();
          if(selection){
            if(preview){
              const nextSelection = {
                from: {
                  row: Math.min(selection.from.row, preview.from.row),
                  col: Math.min(selection.from.col, preview.from.col)
                },
                to: {
                  row: Math.max(selection.to.row, preview.to.row),
                  col: Math.max(selection.to.col, preview.to.col)
                }
              };
              setLastRange(nextSelection);
              renderAg(instance.gridApi);
              fireHook('afterSelectionEnd', nextSelection.from.row, nextSelection.from.col, nextSelection.to.row, nextSelection.to.col);
            }else if(applied){
              fireHook('afterSelectionEnd', selection.from.row, selection.from.col, selection.to.row, selection.to.col);
            }
          }
          resetFillHandleDrag('mouseup');
          return;
        }
        if(isHeaderDragSelecting){
          isHeaderDragSelecting = false;
          suppressNextHeaderLabelClickSelection = true;
          win?.setTimeout?.(()=>{ suppressNextHeaderLabelClickSelection = false; }, 80);
          headerDragScope = null;
          headerDragAnchor = null;
          pendingHeaderDragIndex = null;
          headerDragRafPending = false;
          headerDragMouseDown = false;
          headerDragColId = null;
          headerDragStartPointer = null;
          const normalized = getEffectiveSelectionRange();
          if(normalized){
            fireHook('afterSelectionEnd', normalized.from.row, normalized.from.col, normalized.to.row, normalized.to.col);
            if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
              hotDebug('Debug: Shared.hot header drag selection end', { debugLabel, selection: normalized });
            }
          }
          return;
        }
        if(isColumnHandleDragging){
          stopColumnHandleDrag();
          return;
        }
        if(headerDragMouseDown){
          headerDragMouseDown = false;
          headerDragColId = null;
          headerDragScope = null;
          headerDragAnchor = null;
          pendingHeaderDragIndex = null;
          headerDragRafPending = false;
          headerDragStartPointer = null;
        }
        if(!isDragSelecting){
          return;
        }
        isDragSelecting = false;
        dragRafPending = false;
        resetSelectionAutoScroll();
        const normalized = getEffectiveSelectionRange();
        if(normalized && (normalized.from.row !== normalized.to.row || normalized.from.col !== normalized.to.col)){
          suppressNextCellClick = true;
          win?.setTimeout?.(()=>{ suppressNextCellClick = false; }, 50);
        }
        if(normalized){
          fireHook('afterSelectionEnd', normalized.from.row, normalized.from.col, normalized.to.row, normalized.to.col);
        }
        dragAnchor = null;
        pendingDragCell = null;
      };

      const handleKeyDown = (event)=>{
        if(!event){
          return;
        }
        if(event.target?.closest?.('.hot-statistic-header')) return;
        fireHook('beforeKeyDown', event);
        const key = event.key || '';
        const keyCode = typeof event.keyCode === 'number' ? event.keyCode : null;
        const isContextMenuKey = key === 'ContextMenu'
          || keyCode === 93
          || ((key === 'F10' || keyCode === 121) && event.shiftKey === true);
        if(isContextMenuKey && !event.defaultPrevented && !isEditableTarget(event.target)){
          const target = event.target?.nodeType === 1 ? event.target : null;
          const contextTarget = target?.closest?.('.ag-header-cell, .ag-cell');
          if(contextTarget){
            const rect = contextTarget.getBoundingClientRect?.();
            const x = Number(rect?.left) + (Number(rect?.width) || 0) / 2;
            const y = Number(rect?.top) + (Number(rect?.height) || 0) / 2;
            const ContextMenuEvent = win?.MouseEvent || global.MouseEvent;
            if(typeof ContextMenuEvent === 'function'){
              event.preventDefault?.();
              event.stopPropagation?.();
              event.stopImmediatePropagation?.();
              contextTarget.dispatchEvent(new ContextMenuEvent('contextmenu', {
                bubbles: true,
                cancelable: true,
                button: 2,
                clientX: Number.isFinite(x) ? x : 0,
                clientY: Number.isFinite(y) ? y : 0
              }));
              return;
            }
          }
        }
        const normalizedKey = typeof key === 'string' ? key.toLowerCase() : '';
        const isCmd = !!(event.ctrlKey || event.metaKey);
        const isSelectionNavigationKey = key === 'ArrowLeft'
          || key === 'ArrowRight'
          || key === 'ArrowUp'
          || key === 'ArrowDown'
          || key === 'Tab'
          || key === 'Home'
          || key === 'End'
          || key === 'PageUp'
          || key === 'PageDown';
        if(!isCmd && (isSelectionNavigationKey || key === 'Enter' || key === 'NumpadEnter')){
          clearPasteDrivenSelectionState();
        }
        const isEscape = key === 'Escape' || keyCode === 27;
        if(isEscape && isFillHandleDragging){
          resetFillHandleDrag('escape');
          return;
        }
        if(isEscape && hasClipboardOutline()){
          setClipboardOutlineState(null, 'escape');
        }
        const isEnter = key === 'Enter' || key === 'NumpadEnter' || keyCode === 13;
        if(isEnter && hasClipboardOutline()){
          setClipboardOutlineState(null, 'enter');
        }
        if(isEnter && !isEditableTarget(event.target)){
          const selection = getEffectiveSelectionRange();
          if(selection
            && selection.from.row === selection.to.row
            && selection.from.col === selection.to.col){
            event.preventDefault?.();
            event.stopPropagation?.();
            event.stopImmediatePropagation?.();
            const nextRow = selection.to.row + 1;
            if(nextRow >= getVisualRowCount()){
              try{ appendRows(1); }catch(err){}
            }
            setLastRange({ from: { row: nextRow, col: selection.to.col }, to: { row: nextRow, col: selection.to.col } });
            renderAg(instance.gridApi);
            try{
              const api = instance.gridApi;
              if(api && typeof api.setFocusedCell === 'function'){
                const colId = `c${selection.to.col}`;
                focusVisualCell(api, nextRow, colId, true);
              }
            }catch(err){
              // best-effort focus move
            }
            return;
          }
        }
        // If Enter was pressed while editing an input (editable target), mark it
        // so we can move the selection down after editing finishes.
        if(isEnter && isEditableTarget(event.target)){
          enterPressedDuringEdit = true;
        }
        const isDelete = key === 'Delete' || keyCode === 46;
        const isBackspace = key === 'Backspace' || keyCode === 8;
        if((isDelete || isBackspace) && !isEditableTarget(event.target)){
          const selectedRows = getSelectedVisualRowsSorted();
          const selectedColumns = getSelectedHeaderColumnsSorted();
          const useSelectedRows = selectedRows.length > 0;
          const useSelectedColumns = !useSelectedRows && selectedColumns.length > 0;
          const selection = getEffectiveSelectionRange();
          if(selection || useSelectedRows || useSelectedColumns){
            event.preventDefault?.();
            event.stopPropagation?.();
            const rowSpan = useSelectedColumns ? resolveRowSpanForSelection() : null;
            const changes = useSelectedRows
              ? buildVisualClearChangesForRows(selectedRows)
              : (useSelectedColumns
                ? buildVisualClearChangesForColumns(selectedColumns, rowSpan.startRow, rowSpan.endRow)
                : buildVisualClearChangesForColumns(
                  Array.from({ length: Math.max(0, selection.to.col - selection.from.col + 1) }, (_, offset)=>selection.from.col + offset),
                  selection.from.row,
                  selection.to.row
                ));
            if(changes.length){
              instance.setDataAtCell(changes, 'delete');
              setClipboardOutlineState(null, 'delete');
            }
          }
          return;
        }
        if(!isCmd || isEditableTarget(event.target)){
          return;
        }
        if((normalizedKey === 'z' || normalizedKey === 'y') && event.defaultPrevented){
          return;
        }
        if((normalizedKey === 'z' || normalizedKey === 'y') && Shared.undoManager?.__globalKeydownAttached){
          return;
        }
        if(normalizedKey === 'z'){
          const handled = event.shiftKey ? instance.redo() : instance.undo();
          if(handled){
            event.preventDefault?.();
            event.stopPropagation?.();
            event.stopImmediatePropagation?.();
          }
          return;
        }
        if(normalizedKey === 'y'){
          const handled = instance.redo();
          if(handled){
            event.preventDefault?.();
            event.stopPropagation?.();
            event.stopImmediatePropagation?.();
          }
          return;
        }
        if(normalizedKey === 'a'){
          event.preventDefault?.();
          event.stopPropagation?.();
          event.stopImmediatePropagation?.();
          clearPasteDrivenSelectionState();
          clearSelectedHeaderColumns();
          clearSelectedHeaderRows();
          const lastRow = Math.max(0, getVisualRowCount() - 1);
          const lastCol = Math.max(0, colCount - 1);
          setLastRange({ from: { row: 0, col: 0 }, to: { row: lastRow, col: lastCol } });
          renderAg(instance.gridApi);
          fireHook('afterSelectionEnd', 0, 0, lastRow, lastCol);
          return;
        }
        if(normalizedKey === 'c' || normalizedKey === 'x'){
          handleClipboardShortcutKeyDown(event, normalizedKey);
        }
      };

      const normalizeDecimalSeparators = (rows, delimiter)=>{
        if(!Array.isArray(rows)){
          return rows;
        }
        if(delimiter !== '\t' && delimiter !== ';'){
          return rows;
        }
        const regex = /^(\s*-?\d+),(\d+(?:[eE][+-]?\d+)?\s*)$/;
        let changed = 0;
        for(let r = 0; r < rows.length; r++){
          const row = rows[r];
          if(!Array.isArray(row)){
            continue;
          }
          for(let c = 0; c < row.length; c++){
            const cell = row[c];
            if(typeof cell !== 'string' || cell.indexOf(',') === -1 || cell.indexOf('.') !== -1){
              continue;
            }
            const match = cell.match(regex);
            if(match){
              row[c] = `${match[1]}.${match[2]}`;
              changed += 1;
            }
          }
        }
        if(changed && typeof Shared?.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
          hotDebug('Debug: hot.normalizeDecimalSeparators', { delimiter, changed, debugLabel });
        }
        return rows;
      };

      const parsePastedText = (text, delimiterHint)=>{
        if(typeof text !== 'string' || !text){
          return [];
        }
        const sanitized = text.replace(/\r\n?/g, '\n');
        const lines = sanitized.split('\n');
        if(lines.length && lines[lines.length - 1] === ''){
          lines.pop();
        }
        if(!lines.length){
          return [];
        }
        let delimiter = delimiterHint || null;
        if(!delimiter && sanitized.indexOf('\t') !== -1){
          delimiter = '\t';
        }else if(!delimiter){
          const commaCount = (sanitized.match(/,/g) || []).length;
          const semicolonCount = (sanitized.match(/;/g) || []).length;
          if(commaCount || semicolonCount){
            delimiter = commaCount >= semicolonCount ? ',' : ';';
          }
        }
        const rows = lines.map(line => {
          if(delimiter){
            return line.split(delimiter);
          }
          return [line];
        }).filter(row => Array.isArray(row) && row.some(cell => String(cell ?? '').trim() !== ''));
        return normalizeDecimalSeparators(rows, delimiter);
      };

      const handlePaste = async (event, options = {})=>{
        const isAsyncClipboardPaste = options.asyncClipboard === true;
        const isAuthorizedNativeCatcher = options.nativePasteCatcher === true
          && event?.target === nativeClipboardPasteCatcher
          && nativeClipboardPasteToken?.instance === instance;
        if((!event && !isAsyncClipboardPaste) || (event && event.defaultPrevented)){
          return;
        }
        if(!isAsyncClipboardPaste && !isAuthorizedNativeCatcher
          && (isEditableTarget(event.target) || isInlineEditorActive())){
          if(typeof Shared?.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
            hotDebug('Debug: hot.handlePaste ignored (inline editing active)', {
              debugLabel,
              targetTag: resolveTargetElement(event.target)?.tagName || null
            });
          }
          return;
        }
        const ownership = options.pasteOwner || resolvePasteOwnership();
        // Native events and menu commands have already targeted a table and
        // may finish on that unchanged owner after a tab switch. A pending
        // shortcut read retains its existing active-owner requirement.
        const ownershipPolicy = options.pasteOwner && options.requireActiveTab !== false
          ? {}
          : { requireActiveTab: false, allowDisconnectedOwner: true, allowGenerationAdvance: true };
        if(!isCurrentPasteOwnership(ownership, ownershipPolicy)){
          return;
        }
        const targetNode = event?.target && event.target.nodeType === 1 ? event.target : null;
        if(targetNode && !container.contains(targetNode)){
          const activeEl = doc?.activeElement && doc.activeElement.nodeType === 1 ? doc.activeElement : null;
          if(options.documentRouted !== true && (!activeEl || !container.contains(activeEl))){
            if(typeof Shared?.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
              hotDebug('Debug: hot.handlePaste ignored (outside container)', {
                debugLabel,
                target: targetNode?.tagName || null,
                activeTag: activeEl?.tagName || null
              });
            }
            return;
          }
        }
        let selection = normalizeRange(options.selectionSnapshot) || getEffectiveSelectionRange();
        if(!selection){
          const coords = resolveCellCoords(event);
          if(coords){
            setLastRange({ from: coords, to: coords });
            selection = normalizeRange({ from: coords, to: coords });
          }
        }
        const selectedColumns = Array.isArray(options.selectedColumnsSnapshot)
          ? options.selectedColumnsSnapshot.slice()
          : getSelectedHeaderColumnsSorted();
        const useSelectedColumns = selectedColumns.length > 0;
        if(!selection && useSelectedColumns){
          const lastRow = Math.max(0, getVisualRowCount() - 1);
          selection = {
            from: { row: 0, col: selectedColumns[0] },
            to: { row: lastRow, col: selectedColumns[selectedColumns.length - 1] }
          };
        }
        if(!selection){
          return;
        }
        const pasteTrace = beginPasteTrace(instance, {
          source: options.source || 'clipboard',
          selection: {
            from: { row: selection.from.row, col: selection.from.col },
            to: { row: selection.to.row, col: selection.to.col }
          }
        });
        if(pasteTrace){
          markPasteTrace(pasteTrace, 'clipboard-read-start');
        }
        const clipboardOutlineToken = hotNS.captureClipboardOutlineToken();
        let plain = '';
        let clipboardDelimiter = null;
        let clipboardSource = null;
        // Native event handling must prevent the browser's default insertion
        // before any clipboard item read can yield.
        if(event){
          try{ event.preventDefault?.(); event.stopImmediatePropagation?.(); event.stopPropagation?.(); }catch(e){}
        }

        // Try shared tableImport helper first (centralized, robust logic)
        if(isAsyncClipboardPaste){
          plain = typeof options.clipboardText === 'string' ? options.clipboardText : '';
          clipboardDelimiter = typeof options.clipboardDelimiter === 'string'
            ? options.clipboardDelimiter
            : null;
          clipboardSource = options.clipboardSource || 'navigator.clipboard.readText';
          if(pasteTrace){
            markPasteTrace(pasteTrace, 'clipboard-read-end', {
              textLength: plain.length,
              clipboardSource,
              delimiter: clipboardDelimiter
            });
          }
        }else try{
          if(typeof Shared?.tableImport?.getClipboardPayloadFromEvent === 'function'){
            const clipboardRead = Shared.tableImport.getClipboardPayloadFromEvent(event);
            const clipboardPayload = await clipboardRead;
            markPasteTrace(pasteTrace, 'clipboard-snapshot-end');
            plain = clipboardPayload?.text || '';
            clipboardDelimiter = clipboardPayload?.delimiter || null;
            clipboardSource = clipboardPayload?.source || null;
          }else if(typeof Shared?.tableImport?.getClipboardTextFromEvent === 'function'){
            plain = await Shared.tableImport.getClipboardTextFromEvent(event);
            clipboardSource = 'text-helper';
          }else{
            // The shared reader owns native format access. Reading text here
            // as well repeats the native read before any table update.
            plain = event.clipboardData?.getData?.('text/plain') || event.clipboardData?.getData?.('text') || '';
            clipboardSource = 'event-clipboardData';
          }
        }catch(e){
          if(pasteTrace){
            markPasteTrace(pasteTrace, 'clipboard-read-error', {
              message: e?.message || String(e)
            });
          }
        }

        // Fallback: if helper didn't return anything, keep the previous local fallbacks
        if(!isAsyncClipboardPaste && !plain){
          try{
            const items = event.clipboardData?.items;
            if(items && items.length){
              for(let i = 0; i < items.length; i++){
                const item = items[i];
                try{
                  if(item && item.kind === 'string' && typeof item.getAsString === 'function'){
                    plain = await new Promise(resolve => {
                      item.getAsString(resolve);
                    });
                    if(plain){
                      clipboardSource = item.type || 'clipboard-item';
                      break;
                    }
                  }
                  if(item && item.kind === 'file' && typeof item.getAsFile === 'function'){
                    const file = item.getAsFile();
                    if(file){
                      plain = await new Promise(res => {
                        const reader = new FileReader();
                        reader.onload = e => res(e.target?.result || '');
                        reader.onerror = () => res('');
                        reader.readAsText(file);
                      });
                      if(plain){
                        clipboardSource = file.type || 'clipboard-file';
                        break;
                      }
                    }
                  }
                }catch(e){/* ignore item errors */}
              }
            }
          }catch(e){/* ignore */}
        }
        if(!isAsyncClipboardPaste && !plain){
          try{
            const nav = globalThis.navigator?.clipboard;
            if(nav && typeof nav.readText === 'function'){
              plain = await nav.readText();
              clipboardSource = 'navigator.clipboard.readText';
            }
          }catch(e){/* ignore */}
        }
        if(!isAsyncClipboardPaste && pasteTrace){
          markPasteTrace(pasteTrace, 'clipboard-read-end', {
            textLength: (plain || '').length,
            clipboardSource: clipboardSource || (plain ? 'event-clipboardData' : null),
            delimiter: clipboardDelimiter || null
          });
        }
        if(!isCurrentPasteOwnership(ownership, ownershipPolicy)){
          if(pasteTrace){
            finishPasteTrace(pasteTrace, 'trace-aborted', { reason: 'stale-paste-owner' });
          }
          return;
        }
        const normalizedClipboardText = normalizeClipboardText(plain);
        const pendingClipboardMove = getPendingClipboardMoveForPaste(normalizedClipboardText);
        if(pasteTrace){
          markPasteTrace(pasteTrace, 'text-parse-start', {
            textLength: plain.length,
            delimiter: clipboardDelimiter || null
          });
        }
        const rows = parsePastedText(plain, clipboardDelimiter);
        if(pasteTrace){
          markPasteTrace(pasteTrace, 'text-parse-end', {
            rows: rows.length,
            cols: rows.reduce((max, row) => Math.max(max, Array.isArray(row) ? row.length : 0), 0)
          });
        }
        if(!rows.length){
          if(pasteTrace){
            finishPasteTrace(pasteTrace, 'trace-aborted', { reason: 'empty-clipboard' });
          }
          return;
        }
        const selRowCount = selection.to.row - selection.from.row + 1;
        const selColCount = useSelectedColumns
          ? selectedColumns.length
          : (selection.to.col - selection.from.col + 1);
        let block = rows;
        if((selRowCount > 1 || selColCount > 1) && rows.length === 1 && rows[0].length === 1){
          const value = rows[0][0];
          block = Array.from({ length: selRowCount }, ()=>Array.from({ length: selColCount }, ()=>value));
        }
        const endRow = selection.from.row + block.length - 1;
        const endCol = useSelectedColumns
          ? selectedColumns[selectedColumns.length - 1]
          : (selection.from.col + (block[0]?.length || 1) - 1);
        const pasteState = beginPasteTransaction('paste');
        pasteState.compactSelectionBefore = normalizeRange(selection);
        pasteState.compactSelectionAfter = normalizeRange({
          from: {
            row: selection.from.row,
            col: useSelectedColumns ? selectedColumns[0] : selection.from.col
          },
          to: { row: endRow, col: endCol }
        });
        pasteState.compactHistoryEligible = !pendingClipboardMove
          && !useSelectedColumns
          && !global.Main?.session?.getLinkedSourceProjection?.(instance)
          && block.length > 0
          && Array.isArray(block[0])
          && block.length * block[0].length >= COMPACT_PASTE_HISTORY_CELL_THRESHOLD;
        try{
          let capturedPasteChanges = [];
          const applyPasteMutation = ()=>{
            if(useSelectedColumns){
              const sourceColCount = block.reduce((max, row)=>Math.max(max, Array.isArray(row) ? row.length : 0), 0);
              const changes = [];
              for(let r = 0; r < block.length; r += 1){
                const sourceRow = Array.isArray(block[r]) ? block[r] : [block[r]];
                for(let c = 0; c < selectedColumns.length; c += 1){
                  const visualCol = selectedColumns[c];
                  let sourceColIndex = 0;
                  if(sourceColCount > 1){
                    if(sourceColCount >= selectedColumns.length){
                      sourceColIndex = c;
                    }else{
                      sourceColIndex = c % sourceColCount;
                    }
                  }
                  const value = sourceRow[sourceColIndex];
                  changes.push([selection.from.row + r, visualCol, value == null ? '' : value]);
                }
              }
              if(changes.length){
                instance.setDataAtCell(changes, 'paste');
              }
              return;
            }
            if(pasteState.compactHistoryEligible
              && applyBulkPasteReplacement(selection, block, pasteState)){
              return;
            }
            instance.populateFromArray(selection.from.row, selection.from.col, block, endRow, endCol, 'clipboard', 'paste');
          };

          if(pendingClipboardMove){
            const mutationStartedAt = pasteTrace ? pasteTraceNow() : 0;
            if(pasteTrace){
              markPasteTrace(pasteTrace, 'grid-mutation-start', {
                mode: 'clipboard-move'
              });
            }
            try{
              capturedPasteChanges = withUndoLock('clipboard-move-paste', ()=>captureLockedMutationChangesDuring(()=>{
                applyPasteMutation();
              })) || [];
            }finally{
              if(pasteTrace){
                markPasteTrace(pasteTrace, 'grid-mutation-end', {
                  mode: 'clipboard-move',
                  durationMs: pasteTraceNumber(pasteTraceNow() - mutationStartedAt),
                  changedCells: capturedPasteChanges.length
                });
              }
            }
          }else{
            const mutationStartedAt = pasteTrace ? pasteTraceNow() : 0;
            if(pasteTrace){
              markPasteTrace(pasteTrace, 'grid-mutation-start', {
                mode: useSelectedColumns
                  ? 'selected-columns'
                  : (pasteState.bulkReplace ? 'bulk-replace' : 'matrix')
              });
            }
            try{
              applyPasteMutation();
            }finally{
              if(pasteTrace){
                markPasteTrace(pasteTrace, 'grid-mutation-end', {
                  mode: useSelectedColumns
                    ? 'selected-columns'
                    : (pasteState.bulkReplace ? 'bulk-replace' : 'matrix'),
                  durationMs: pasteTraceNumber(pasteTraceNow() - mutationStartedAt)
                });
              }
            }
          }
          const committedChanges = completePasteTransaction({ api: instance.gridApi }, pendingClipboardMove);
          if(committedChanges === false){
            pasteRenderSuppressed = false;
            return false;
          }
          if(pendingClipboardMove){
            upgradePendingClipboardMoveForPaste(pendingClipboardMove,
              pasteState.preparedEditor ? pasteState.physicalChanges : capturedPasteChanges);
          }else if(hotNS.__pendingClipboardMove){
            invalidatePendingClipboardMove('paste-mismatch');
          }
          if(pasteTrace){
            markPasteTrace(pasteTrace, 'after-paste-hook-start', {
              changedCells: committedChanges.length
            });
          }
          fireHook('afterPaste', block, [{
            startRow: selection.from.row,
            startCol: useSelectedColumns ? selectedColumns[0] : selection.from.col,
            endRow,
            endCol
          }]);
          if(pasteTrace){
            markPasteTrace(pasteTrace, 'after-paste-hook-end', {
              changedCells: committedChanges.length
            });
          }
          const pastedSelectionRange = {
            from: { row: selection.from.row, col: useSelectedColumns ? selectedColumns[0] : selection.from.col },
            to: { row: endRow, col: endCol }
          };
          armPasteSelectionLock(pastedSelectionRange);
          setSelectionRangeOverride(pastedSelectionRange);
          applyProgrammaticSelectionRange(pastedSelectionRange, {
            api: instance.gridApi,
            render: false,
            syncGridApi: true,
            fireHook: false,
            preservePasteSelectionLock: true
          });
          hotNS.clearClipboardOutline(instance, 'paste', clipboardOutlineToken, { render: 'decorations' });
          pasteRenderSuppressed = false;
          if(!pasteState.bulkReplace || pasteState.preparedEditor){
            renderAg(instance.gridApi);
          }
          if(pasteTrace){
            markPasteTrace(pasteTrace, 'after-selection-hook-start');
          }
          fireHook('afterSelectionEnd', pastedSelectionRange.from.row, pastedSelectionRange.from.col, pastedSelectionRange.to.row, pastedSelectionRange.to.col);
          if(pasteTrace){
            markPasteTrace(pasteTrace, 'after-selection-hook-end');
          }
          if(!pasteState.bulkReplace || pasteState.preparedEditor){
            scheduleSelectionReassert(pastedSelectionRange, 'paste');
            scheduleAfterTablePaint('afterPaste', { source: 'paste', changes: committedChanges,
              ...(pasteState.bulkReplace ? {affectsAnalysis:pasteState.payloadChanges.length > 0} : {}) });
          }else{
            scheduleAfterTablePaint('import-load', {
              source: 'table-import',
              changes: [],
              affectsAnalysis: true,
              forceOverlay: false,
              heavy: false,
              importTransactionFinal: true
            });
          }
        }catch(err){
          pasteTransaction = null;
          pasteRenderSuppressed = false;
          if(pasteTrace){
            finishPasteTrace(pasteTrace, 'trace-error', {
              message: err?.message || String(err)
            });
          }
          console.error('Shared.hot AG paste handler failed', { debugLabel, err });
        }
      };

      pasteTextTransaction = (text, options = {}) => handlePaste(null, {
        ...options,
        asyncClipboard: true,
        clipboardText: text
      });

      const ASYNC_CLIPBOARD_NATIVE_SUPPRESSION_MS = 10000;
      const primeClipboardReadPermission = ()=>{
        const permissions = global.navigator?.permissions;
        if(!permissions || typeof permissions.query !== 'function'){
          return;
        }
        const generation = ++clipboardPermissionGeneration;
        try{
          Promise.resolve(permissions.query({ name: 'clipboard-read' }))
            .then(status => {
              if(generation !== clipboardPermissionGeneration || instance?.__destroyed){
                return;
              }
              if(status?.state === 'denied'){
                instance.__asyncClipboardPastePermission = 'denied';
              }else if(status?.state === 'granted'){
                instance.__asyncClipboardPastePermission = 'granted';
              }
              clipboardPermissionStatus = status || null;
              clipboardPermissionChangeHandler = ()=>{
                instance.__asyncClipboardPastePermission = status.state || 'unknown';
              };
              status?.addEventListener?.('change', clipboardPermissionChangeHandler);
            })
            .catch(()=>{});
        }catch(err){}
      };
      const releaseClipboardReadPermission = ()=>{
        clipboardPermissionGeneration += 1;
        if(clipboardPermissionStatus && clipboardPermissionChangeHandler){
          try{
            clipboardPermissionStatus.removeEventListener?.('change', clipboardPermissionChangeHandler);
          }catch(err){}
        }
        clipboardPermissionStatus = null;
        clipboardPermissionChangeHandler = null;
      };

      const resolvePasteShortcutIntent = ()=>{
        const ownership = resolvePasteOwnership();
        const selection = normalizeRange(getEffectiveSelectionRange());
        const selectedColumns = getSelectedHeaderColumnsSorted();
        if(!ownership.ownerTabId || (!selection && !selectedColumns.length)){
          return null;
        }
        return {
          ...ownership,
          selection,
          selectedColumns: selectedColumns.slice()
        };
      };

      const restoreNativeClipboardFocus = token => {
        const previous = token?.previousActiveElement;
        const activeTabId = normalizeOwnerTabId(resolveActiveTabId());
        if(token?.ownerTabId && activeTabId && activeTabId !== token.ownerTabId){
          return;
        }
        if(!previous || previous === nativeClipboardPasteCatcher || !isConnectedNode(previous)){
          return;
        }
        try{
          previous.focus?.({ preventScroll: true });
        }catch(err){
          try{ previous.focus?.(); }catch(focusError){}
        }
      };

      const ensureNativeClipboardPasteCatcher = ()=>{
        if(nativeClipboardPasteCatcher && isConnectedNode(nativeClipboardPasteCatcher)){
          return nativeClipboardPasteCatcher;
        }
        const ownerDocument = container?.ownerDocument || global.document || null;
        const body = ownerDocument?.body;
        if(!body || typeof ownerDocument.createElement !== 'function'){
          return null;
        }
        const catcher = ownerDocument.createElement('textarea');
        catcher.className = 'graphitix-clipboard-paste-catcher';
        catcher.setAttribute('aria-hidden', 'true');
        catcher.setAttribute('autocomplete', 'off');
        catcher.setAttribute('spellcheck', 'false');
        catcher.tabIndex = -1;
        catcher.style.cssText = 'position:fixed;left:-10000px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;border:0;padding:0;';
        catcher.addEventListener('paste', event => {
          const token = nativeClipboardPasteToken;
          if(!token || token.catcher !== catcher){
            event.preventDefault?.();
            return;
          }
          if(!isCurrentPasteOwnership(token)){
            nativeClipboardPasteToken = null;
            event.preventDefault?.();
            restoreNativeClipboardFocus(token);
            return;
          }
          token.status = 'committed';
          event.stopImmediatePropagation?.();
          event.stopPropagation?.();
          const pasteResult = handlePaste(event, {
            documentRouted: true,
            nativePasteCatcher: true,
            selectionSnapshot: token.selection,
            selectedColumnsSnapshot: token.selectedColumns,
            pasteOwner: token,
            requireActiveTab: false,
            source: 'native-clipboard-catcher'
          });
          Promise.resolve(pasteResult).catch(err=>{
            console.error('Shared.hot native clipboard catcher failed', {
              debugLabel,
              message: err?.message || String(err)
            });
          }).finally(()=>{
            if(nativeClipboardPasteToken === token){
              nativeClipboardPasteToken = null;
            }
            restoreNativeClipboardFocus(token);
          });
        }, true);
        body.appendChild(catcher);
        nativeClipboardPasteCatcher = catcher;
        return catcher;
      };

      const armNativeClipboardPasteFallback = ()=>{
        const intent = resolvePasteShortcutIntent();
        if(!intent){
          return false;
        }
        const catcher = ensureNativeClipboardPasteCatcher();
        if(!catcher){
          return false;
        }
        const previousActiveElement = doc?.activeElement && doc.activeElement.nodeType === 1
          ? doc.activeElement
          : null;
        nativeClipboardPasteToken = {
          catcher,
          ...intent,
          previousActiveElement,
          status: 'pending'
        };
        catcher.value = '';
        try{
          catcher.focus({ preventScroll: true });
          catcher.select();
        }catch(err){
          nativeClipboardPasteToken = null;
          restoreNativeClipboardFocus({ previousActiveElement });
          return false;
        }
        return true;
      };

      const handleAsyncClipboardPasteShortcutKeyDown = (event, keyOverride)=>{
        if(!event || event.defaultPrevented || event.altKey || event.shiftKey || event.isComposing
          || !(event.ctrlKey || event.metaKey)){
          return false;
        }
        const key = String(keyOverride || event.key || '').toLowerCase();
        if(key !== 'v' || isEditableTarget(event.target) || isInlineEditorActive()){
          return false;
        }
        if(instance.__asyncClipboardPastePermission === 'denied'){
          return armNativeClipboardPasteFallback();
        }
        const clipboard = global.navigator?.clipboard;
        if(!clipboard || typeof clipboard.readText !== 'function'){
          return armNativeClipboardPasteFallback();
        }
        fireHook('beforeKeyDown', event);
        if(event.defaultPrevented){
          return false;
        }
        const intent = resolvePasteShortcutIntent();
        if(!intent){
          return false;
        }
        let readResult;
        try{
          // Start the read in the trusted keydown turn. Do not use a later
          // task: Chromium may reject clipboard access after user activation
          // has expired.
          readResult = clipboard.readText();
        }catch(err){
          instance.__asyncClipboardPastePermission = 'denied';
          return armNativeClipboardPasteFallback();
        }
        const token = {
          ...intent,
          status: 'pending',
          expiryId: null
        };
        asyncClipboardPasteToken = token;
        event.preventDefault?.();
        event.stopPropagation?.();
        event.stopImmediatePropagation?.();
        Promise.resolve(readResult).then(text => {
          if(asyncClipboardPasteToken !== token || token.status !== 'pending'){
            return;
          }
          if(!isCurrentPasteOwnership(token)){
            asyncClipboardPasteToken = null;
            return;
          }
          if(typeof text !== 'string' || !text){
            asyncClipboardPasteToken = null;
            return;
          }
          token.status = 'committed';
          const pasteResult = pasteTextTransaction(text, {
            asyncClipboard: true,
            clipboardText: text,
            clipboardSource: 'navigator.clipboard.readText',
            selectionSnapshot: token.selection,
            selectedColumnsSnapshot: token.selectedColumns,
            pasteOwner: token,
            source: 'clipboard'
          });
          Promise.resolve(pasteResult).catch(err=>{
            console.error('Shared.hot async clipboard paste transaction failed', {
              debugLabel,
              message: err?.message || String(err)
            });
          });
          token.expiryId = win?.setTimeout?.(()=>{
            if(asyncClipboardPasteToken === token){
              asyncClipboardPasteToken = null;
            }
          }, ASYNC_CLIPBOARD_NATIVE_SUPPRESSION_MS) || null;
        }).catch(err => {
          if(asyncClipboardPasteToken !== token){
            return;
          }
          asyncClipboardPasteToken = null;
          instance.__asyncClipboardPastePermission = 'denied';
          console.warn('Shared.hot async clipboard paste unavailable; native clipboard catcher will be used next', {
            debugLabel,
            message: err?.message || String(err)
          });
        });
        return true;
      };

      const handleContainerPaste = event => {
        const token = asyncClipboardPasteToken;
        if(token && isCurrentPasteOwnership(token, { allowSourceChange: token.status === 'committed' })){
          if(token.status === 'committed'){
            asyncClipboardPasteToken = null;
            event.preventDefault?.();
            event.stopImmediatePropagation?.();
            event.stopPropagation?.();
            return;
          }
          if(token.status === 'pending'){
            asyncClipboardPasteToken = null;
          }
        }
        return handlePaste(event, { documentRouted: true });
      };

      container.__undoManagerHandleKeydown = (event)=>{
        return false;
      };

      const handleContextMenu = (event)=>{
        if(!event || event.defaultPrevented){
          return;
        }
        if(isEditableTarget(event.target)){
          return;
        }
        event.preventDefault?.();
      };

      const handleWindowBlur = ()=>{
        finishUniformColumnGroupResize();
        if(isColumnHandleDragging){
          stopColumnHandleDrag();
        }
      };

      let touchPointerTapState = null;
      let pendingTouchEditTap = null;
      const TOUCH_TAP_MAX_DELAY_MS = 420;
      const TOUCH_TAP_MAX_DIST_SQ = 18 * 18;
      const TOUCH_EDIT_REPEAT_WINDOW_MS = 1200;
      const resolveEditableCellTap = (event)=>{
        const target = resolveTargetElement(event?.target);
        const cell = target?.closest?.('.ag-cell[col-id^="c"]');
        if(!cell){
          return null;
        }
        const coords = resolveCellCoordsFromNode(cell);
        if(!coords){
          return null;
        }
        if(coords.col >= colCount){
          return null;
        }
        return coords;
      };
      const handleTouchPointerDown = (event)=>{
        if(singleClickEdit || event?.pointerType !== 'touch'){
          return;
        }
        const coords = resolveEditableCellTap(event);
        if(!coords){
          touchPointerTapState = null;
          pendingTouchEditTap = null;
          return;
        }
        touchPointerTapState = {
          pointerId: typeof event.pointerId === 'number' ? event.pointerId : null,
          row: coords.row,
          col: coords.col,
          startX: Number(event.clientX) || 0,
          startY: Number(event.clientY) || 0,
          startTs: Date.now()
        };
      };
      const handleTouchPointerUp = (event)=>{
        if(singleClickEdit || event?.pointerType !== 'touch' || !touchPointerTapState){
          return;
        }
        const state = touchPointerTapState;
        touchPointerTapState = null;
        if(state.pointerId != null && typeof event.pointerId === 'number' && event.pointerId !== state.pointerId){
          return;
        }
        const elapsed = Date.now() - state.startTs;
        const dx = (Number(event.clientX) || 0) - state.startX;
        const dy = (Number(event.clientY) || 0) - state.startY;
        if(elapsed > TOUCH_TAP_MAX_DELAY_MS || ((dx * dx) + (dy * dy)) > TOUCH_TAP_MAX_DIST_SQ){
          return;
        }
        const coords = resolveEditableCellTap(event) || { row: state.row, col: state.col };
        if(!Number.isInteger(coords.row) || coords.row < 0 || !Number.isInteger(coords.col) || coords.col < 0){
          pendingTouchEditTap = null;
          return;
        }
        const now = Date.now();
        const isRepeatTouchEditTap = !!(
          pendingTouchEditTap
          && pendingTouchEditTap.row === coords.row
          && pendingTouchEditTap.col === coords.col
          && (now - pendingTouchEditTap.ts) <= TOUCH_EDIT_REPEAT_WINDOW_MS
        );
        pendingTouchEditTap = {
          row: coords.row,
          col: coords.col,
          ts: now
        };
        if(!isRepeatTouchEditTap){
          if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
            hotDebug('Debug: Shared.hot touch edit tap armed', {
              debugLabel,
              row: coords.row,
              col: coords.col
            });
          }
          return;
        }
        pendingTouchEditTap = null;
        if(isInlineEditorActive()){
          return;
        }
        const api = instance?.gridApi;
        if(!api || typeof api.startEditingCell !== 'function'){
          return;
        }
        const colKey = `c${coords.col}`;
        try{
          const pinnedEdit = usePinnedRows && coords.row < pinRowCount;
          api.startEditingCell({
            rowIndex: pinnedEdit ? coords.row : (usePinnedRows ? coords.row - pinRowCount : coords.row),
            colKey,
            rowPinned: pinnedEdit ? 'top' : null
          });
          if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
            hotDebug('Debug: Shared.hot touch edit tap start', {
              debugLabel,
              row: coords.row,
              col: coords.col
            });
          }
          event.preventDefault?.();
        }catch(err){
          if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
            hotDebug('Debug: Shared.hot touch tap edit failed', {
              debugLabel,
              row: coords.row,
              col: coords.col,
              message: err?.message || String(err)
            });
          }
        }
      };
      const handleTouchPointerCancel = ()=>{
        touchPointerTapState = null;
        pendingTouchEditTap = null;
      };

      const handleHeaderContextMenuProxy = (event)=>{
        const target = event?.target && event.target.nodeType === 1 ? event.target : null;
        if(!target || typeof target.closest !== 'function'){
          return;
        }
        const headerCell = target.closest('.ag-header-cell');
        if(!headerCell){
          return;
        }
        const colIdAttr = headerCell.getAttribute('col-id');
        if(!colIdAttr || colIdAttr === '__rowHeader'){
          return;
        }
        event.preventDefault?.();
        event.stopPropagation?.();
        const colIdx = colIdToIndex(colIdAttr);
        if(!Number.isInteger(colIdx) || colIdx < 0){
          return;
        }
        openColumnHeaderMenu(event, colIdx);
      };

      keyboardShortcutRegistration = registerHotKeyboardShortcutOwner({
        document: doc,
        instance,
        container,
        handleShortcut: (event, key)=>handleClipboardShortcutKeyDown(event, key, {
          fireBeforeKeyDown: true
        }),
        handlePasteShortcut: (event, key)=>handleAsyncClipboardPasteShortcutKeyDown(event, key),
        handlePaste: event=>handlePaste(event, { documentRouted: true }),
        canHandlePaste: event=>!isEditableTarget(event?.target) && !isInlineEditorActive(),
        hasSelection: hasClipboardSelection
      });
      primeClipboardReadPermission();

      container.addEventListener('mousedown', handleRowHeaderMouseDown, true);
      container.addEventListener('mousedown', handleColumnHeaderMouseDown, true);
      container.addEventListener('dblclick', handleColumnResizeDoubleClick, true);
      container.addEventListener('mousedown', handleMouseDown, true);
      container.addEventListener('pointerdown', handleTouchPointerDown, true);
      container.addEventListener('pointerup', handleTouchPointerUp, true);
      container.addEventListener('pointercancel', handleTouchPointerCancel, true);
      container.addEventListener('input', handleFormulaReferenceOverlayInput, true);
      container.addEventListener('focusin', handleFormulaReferenceOverlayFocusIn, true);
      container.addEventListener('focusout', handleFormulaReferenceOverlayFocusOut, true);
      win?.addEventListener?.('mousemove', handleMouseMove, true);
      win?.addEventListener?.('pointermove', handleMouseMove, true);
      win?.addEventListener?.('mouseup', handleMouseUp, true);
      win?.addEventListener?.('pointerup', handleMouseUp, true);
      win?.addEventListener?.('pointercancel', handleMouseUp, true);
      win?.addEventListener?.('blur', handleWindowBlur, true);
      win?.addEventListener?.('mouseup', handleColumnHeaderMouseUp, true);
      doc.addEventListener('click', handleColumnHeaderClick, true);
      container.addEventListener('keydown', handleKeyDown, true);
      container.addEventListener('contextmenu', handleContextMenu, true);
      container.addEventListener('contextmenu', handleHeaderContextMenuProxy, true);
      if(!disableBuiltInPaste){
        container.addEventListener('paste', handleContainerPaste, true);
      }else{
        const handleDocumentPasteRelay = (event)=>{
          if(!event || event.defaultPrevented){
            return;
          }
          const targetNode = resolveTargetElement(event.target);
          if(targetNode && container.contains(targetNode)){
            return;
          }
          const activeEl = doc?.activeElement && doc.activeElement.nodeType === 1 ? doc.activeElement : null;
          if(!activeEl || !container.contains(activeEl)){
            return;
          }
          if(isEditableTarget(activeEl) || isInlineEditorActive()){
            return;
          }
          let relayed = null;
          try{
            relayed = new Event('paste', { bubbles: true, cancelable: true });
            Object.defineProperty(relayed, 'clipboardData', {
              value: event.clipboardData || event.originalEvent?.clipboardData || null
            });
          }catch(err){
            relayed = null;
          }
          if(!relayed){
            return;
          }
          container.dispatchEvent(relayed);
          if(relayed.defaultPrevented){
            try{
              event.preventDefault?.();
              event.stopImmediatePropagation?.();
              event.stopPropagation?.();
            }catch(err){}
          }
        };
        try{
          doc.addEventListener('paste', handleDocumentPasteRelay, true);
          cleanupFns.push(()=>{ try{ doc.removeEventListener('paste', handleDocumentPasteRelay, true); }catch(e){}; });
          if(typeof Shared?.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
            hotDebug('Debug: hot.js registered document paste relay (disablePaste)', { containerId: container?.id || null, debugLabel });
          }
        }catch(e){
          if(typeof Shared?.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
            hotDebug('Debug: hot.js failed to register document paste relay (disablePaste)', { message: e?.message || String(e), debugLabel });
          }
        }
      }
      cleanupFns.push(()=>{
        keyboardShortcutRegistration?.unregister?.();
        keyboardShortcutRegistration = null;
        cancelPendingColumnAutosize();
        clearDeferredColumnMoveCommit();
        stopFormulaReferenceDrag('cleanup');
        pendingSortSelectionSnapshot = null;
        clearSortSelectionGuard();
        container.removeEventListener('mousedown', handleRowHeaderMouseDown, true);
        container.removeEventListener('mousedown', handleColumnHeaderMouseDown, true);
        container.removeEventListener('dblclick', handleColumnResizeDoubleClick, true);
        container.removeEventListener('mousedown', handleMouseDown, true);
        container.removeEventListener('pointerdown', handleTouchPointerDown, true);
        container.removeEventListener('pointerup', handleTouchPointerUp, true);
        container.removeEventListener('pointercancel', handleTouchPointerCancel, true);
        container.removeEventListener('input', handleFormulaReferenceOverlayInput, true);
        container.removeEventListener('focusin', handleFormulaReferenceOverlayFocusIn, true);
        container.removeEventListener('focusout', handleFormulaReferenceOverlayFocusOut, true);
        win?.removeEventListener?.('mousemove', handleMouseMove, true);
        win?.removeEventListener?.('pointermove', handleMouseMove, true);
        win?.removeEventListener?.('mouseup', handleMouseUp, true);
        win?.removeEventListener?.('pointerup', handleMouseUp, true);
        win?.removeEventListener?.('pointercancel', handleMouseUp, true);
        win?.removeEventListener?.('blur', handleWindowBlur, true);
        win?.removeEventListener?.('mouseup', handleColumnHeaderMouseUp, true);
        doc.removeEventListener('click', handleColumnHeaderClick, true);
        clearHeaderSortSuppression();
        container.removeEventListener('keydown', handleKeyDown, true);
        container.removeEventListener('contextmenu', handleContextMenu, true);
        container.removeEventListener('contextmenu', handleHeaderContextMenuProxy, true);
        if(container.__undoManagerHandleKeydown){
          try{
            delete container.__undoManagerHandleKeydown;
          }catch(err){
            container.__undoManagerHandleKeydown = null;
          }
        }
        if(!disableBuiltInPaste){
          container.removeEventListener('paste', handleContainerPaste, true);
        }
        if(asyncClipboardPasteToken?.expiryId){
          try{ win?.clearTimeout?.(asyncClipboardPasteToken.expiryId); }catch(err){}
        }
        asyncClipboardPasteToken = null;
        const pendingNativeClipboardPaste = nativeClipboardPasteToken;
        nativeClipboardPasteToken = null;
        if(pendingNativeClipboardPaste){
          restoreNativeClipboardFocus(pendingNativeClipboardPaste);
        }
        releaseClipboardReadPermission();
        if(nativeClipboardPasteCatcher){
          try{ nativeClipboardPasteCatcher.remove(); }catch(err){
            try{ nativeClipboardPasteCatcher.parentNode?.removeChild(nativeClipboardPasteCatcher); }catch(removeError){}
          }
        }
        nativeClipboardPasteCatcher = null;
      });
    }

    instance.__hotExportFilters = function(){
      return exportActiveFilterState();
    };
    instance.__hotApplyFilters = function(payload, options = {}){
      const normalized = cloneFilterState(payload);
      if(summaryEditor?.rowLabels && Object.keys(normalized.columns).length) throw new Error('Statistic rows cannot be filtered.');
      const previous = exportActiveFilterState();
      if(areFilterStatesEqual(previous, normalized)){
        return previous;
      }
      const next = applyCapturedFilterState(normalized, options.reason || 'apply-filters', {
        schedule: options.schedule !== false
      });
      if(options.recordUndo === true){
        recordFilterUndo(options.undoLabel || `table:${debugLabel}:apply-filters`, previous, next);
      }
      return next;
    };
    instance.__hotClearFilters = function(options = {}){
      const previous = exportActiveFilterState();
      if(previous === EMPTY_FILTER_STATE || !Object.keys(previous.columns || {}).length){
        return previous;
      }
      const next = applyCapturedFilterState(EMPTY_FILTER_STATE, options.reason || 'clear-filters', {
        schedule: options.schedule !== false
      });
      if(options.recordUndo === true){
        recordFilterUndo(options.undoLabel || `table:${debugLabel}:clear-filters`, previous, next);
      }
      return next;
    };

    instance.exportExclusions = function(){
      return hotNS.exportExclusions(instance);
    };
    instance.applyExclusions = function(payload, options){
      return hotNS.applyExclusions(instance, payload, options);
    };
    instance.clearExclusions = function(){
      return hotNS.clearExclusions(instance);
    };
    instance.exportFilters = function(){
      return hotNS.exportFilters(instance);
    };
    instance.applyFilters = function(payload, options){
      return hotNS.applyFilters(instance, payload, options);
    };
    instance.clearFilters = function(options){
      return hotNS.clearFilters(instance, options);
    };
    instance.getAnalysisData = function(options){
      return hotNS.getAnalysisData(instance, options);
    };
    instance.getIncludedDataMatrix = function(options){
      return hotNS.getIncludedDataMatrix(instance, options);
    };
    instance.getIncludedDataSnapshot = function(options){
      return hotNS.getIncludedDataSnapshot(instance, options);
    };
    if(overrides?.exclusions){
      exclusionController.importState(overrides.exclusions, { silent: true, source: 'table-create' });
    }
    if(overrides?.filters){
      instance.applyFilters(overrides.filters, { schedule: false });
    }
    if(typeof overrides?.onCreate === 'function'){
      try{
        overrides.onCreate(instance);
      }catch(err){
        console.error('Shared.hot.createStandardTable (ag-grid) onCreate error', err);
      }
    }
    return instance;
  }

  function createStandardTable(container, dimensions, scheduleDraw, overrides){
    return createStandardTableAgGrid(container, dimensions, scheduleDraw, overrides);
  }

  const resolveInstance = (instance)=>{
    if(instance && typeof instance.countRows === 'function' && typeof instance.countCols === 'function'){
      return instance;
    }
    return null;
  };

  const getInstanceDebugLabel = (instance)=>{
    if(!instance){
      return 'hot';
    }
    return instance.__hotDebugLabel || instance.rootElement?.id || 'hot';
  };

  const getControllerFromInstance = (instance)=>{
    const inst = resolveInstance(instance);
    if(!inst){
      return null;
    }
    const controller = inst.__hotExclusionController || null;
    if(!controller){
      hotDebug('Debug: Shared.hot controller missing', { debugLabel: getInstanceDebugLabel(inst) });
    }
    return controller;
  };

  const normalizeSelectionIndex = (value)=>{
    const num = Number(value);
    return Number.isInteger(num) && num >= 0 ? num : null;
  };

  const toPhysicalRow = (instance, visualRow)=>{
    const inst = resolveInstance(instance);
    if(!inst){
      return null;
    }
    if(typeof inst.toPhysicalRow === 'function'){
      const physical = inst.toPhysicalRow(visualRow);
      if(Number.isInteger(physical) && physical >= 0){
        return physical;
      }
    }
    return normalizeSelectionIndex(visualRow);
  };

  const toPhysicalColumn = (instance, visualCol)=>{
    const inst = resolveInstance(instance);
    if(!inst){
      return null;
    }
    if(typeof inst.toPhysicalColumn === 'function'){
      const physical = inst.toPhysicalColumn(visualCol);
      if(Number.isInteger(physical) && physical >= 0){
        return physical;
      }
    }
    return normalizeSelectionIndex(visualCol);
  };

  const EMPTY_EXCLUSION_STATE = Object.freeze({ rows: [], cols: [], cells: [] });

  function exportExclusions(instance){
    const inst = resolveInstance(instance);
    const controller = getControllerFromInstance(inst);
    if(!controller){
      return EMPTY_EXCLUSION_STATE;
    }
    const state = controller.exportState();
    hotDebug('Debug: Shared.hot exportExclusions', { debugLabel: getInstanceDebugLabel(inst), state });
    return state;
  }

  function applyExclusions(instance, payload, options = {}){
    const inst = resolveInstance(instance);
    const controller = getControllerFromInstance(inst);
    if(!controller){
      return EMPTY_EXCLUSION_STATE;
    }
    controller.importState(payload || {}, {
      silent: options.silent !== false,
      source: options.source || 'apply-exclusions'
    });
    return controller.exportState();
  }

  function clearExclusions(instance){
    const inst = resolveInstance(instance);
    const controller = getControllerFromInstance(inst);
    if(!controller){
      return false;
    }
    return controller.clearAll();
  }

  function exportFilters(instance){
    const inst = resolveInstance(instance);
    if(!inst || typeof inst.__hotExportFilters !== 'function'){
      return EMPTY_FILTER_STATE;
    }
    return cloneFilterState(inst.__hotExportFilters());
  }

  function applyFilters(instance, payload, options){
    const inst = resolveInstance(instance);
    if(!inst || typeof inst.__hotApplyFilters !== 'function'){
      return EMPTY_FILTER_STATE;
    }
    return cloneFilterState(inst.__hotApplyFilters(payload, options || {}));
  }

  function clearFilters(instance, options){
    const inst = resolveInstance(instance);
    if(!inst || typeof inst.__hotClearFilters !== 'function'){
      return EMPTY_FILTER_STATE;
    }
    return cloneFilterState(inst.__hotClearFilters(options || {}));
  }

  function isRowExcluded(instance, row, options){
    const inst = resolveInstance(instance);
    const controller = getControllerFromInstance(inst);
    if(!controller){
      return false;
    }
    const usePhysical = options?.mode === 'physical';
    const physicalRow = usePhysical ? normalizeSelectionIndex(row) : toPhysicalRow(inst, row);
    return physicalRow !== null ? controller.isRowExcluded(physicalRow) : false;
  }

  function isColumnExcluded(instance, col, options){
    const inst = resolveInstance(instance);
    const controller = getControllerFromInstance(inst);
    if(!controller){
      return false;
    }
    const usePhysical = options?.mode === 'physical';
    const physicalCol = usePhysical ? normalizeSelectionIndex(col) : toPhysicalColumn(inst, col);
    return physicalCol !== null ? controller.isColumnExcluded(physicalCol) : false;
  }

  function isCellExcluded(instance, row, col, options){
    const inst = resolveInstance(instance);
    const controller = getControllerFromInstance(inst);
    if(!controller){
      return false;
    }
    const usePhysical = options?.mode === 'physical';
    const physicalRow = usePhysical ? normalizeSelectionIndex(row) : toPhysicalRow(inst, row);
    const physicalCol = usePhysical ? normalizeSelectionIndex(col) : toPhysicalColumn(inst, col);
    if(physicalRow === null || physicalCol === null){
      return false;
    }
    return controller.isCellExcluded(physicalRow, physicalCol);
  }

  function resolveAnalysisPinnedRowCount(instance, options){
    if(Number.isInteger(options?.pinnedRowCount)){
      return Math.max(0, Number(options.pinnedRowCount));
    }
    try{
      const settings = typeof instance?.getSettings === 'function' ? instance.getSettings() : null;
      const configured = Number(settings?.fixedRowsTop);
      return Number.isInteger(configured) ? Math.max(0, configured) : 0;
    }catch(err){
      return 0;
    }
  }

  function hasAnalysisValue(value){
    if(value == null){
      return false;
    }
    return typeof value !== 'string' || value.trim() !== '';
  }

  function getColumnFormatTableOwner(instance){
    if(!instance || instance.__dataViewsReadOnly) return null;
    const tabId = instance.__workspaceTabId;
    if(!tabId) return null;
    const root = instance.rootElement;
    if(root?.isConnected){
      const workspaceRoot = root.closest('.workspace-page');
      if(workspaceRoot?.dataset.workspaceTabId !== tabId) return null;
    }
    return tabId;
  }

  function getTableDurationColumns(instance){
    const component = global.Components?.[instance?.__componentType];
    if(!component?.getDurationColumns) return null;
    const tabId = getColumnFormatTableOwner(instance);
    return tabId ? component.getDurationColumns(tabId) : null;
  }

  function getAnalysisData(instance, options){
    const inst = resolveInstance(instance);
    if(!inst){
      return {
        data: [],
        rowCount: 0,
        colCount: 0,
        excluded: EMPTY_EXCLUSION_STATE,
        isRowExcluded: ()=>false,
        isColumnExcluded: ()=>false,
        isCellExcluded: ()=>false,
        getColumnValues: ()=>[],
        getRowValues: ()=>[],
        toPhysicalRow: ()=>null,
        toPhysicalColumn: ()=>null
      };
    }
    const controller = getControllerFromInstance(inst);
    const rowCount = inst.countRows();
    const colCount = inst.countCols();
    const visualToPhysicalRow = Array.from({ length: rowCount }, (_, row)=>toPhysicalRow(inst, row));
    const visualToPhysicalCol = Array.from({ length: colCount }, (_, col)=>toPhysicalColumn(inst, col));
    const sourceData = typeof inst.getSourceData === 'function' ? inst.getSourceData() : null;
    const canReadSourceDirectly = Array.isArray(sourceData);
    const pinnedRowCount = Math.min(rowCount, resolveAnalysisPinnedRowCount(inst, options));
    const durationColumns = getTableDurationColumns(inst);
    const readDisplayCellValue = (visualRow, visualCol, physicalRow, physicalCol)=>{
      if(!Number.isInteger(physicalRow) || physicalRow < 0 || !Number.isInteger(physicalCol) || physicalCol < 0){
        return null;
      }
      const rawValue = canReadSourceDirectly
        ? sourceData?.[physicalRow]?.[physicalCol]
        : undefined;
      const isFormula = typeof rawValue === 'string' && rawValue.trimStart().startsWith('=');
      if(canReadSourceDirectly && !isFormula){
        return rawValue;
      }
      if(typeof inst.__hotGetDisplayDataAtCell === 'function'){
        return inst.__hotGetDisplayDataAtCell(visualRow, visualCol);
      }
      return inst.getDataAtCell(visualRow, visualCol);
    };
    const analysis = projectAnalysisData({
      visualToPhysicalRow, visualToPhysicalCol, pinnedRowCount, durationColumns,
      exclusionState: controller?.exportState(), readDisplayCellValue,
      sourceEvidence: readTableSourceEvidence(inst, sourceData),sourceMatrix:sourceData,
      sourceRoleType: resolveTabById(inst.__workspaceTabId)?.type
    });
    hotDebug('Debug: Shared.hot getAnalysisData complete', { debugLabel: getInstanceDebugLabel(inst), rowCount, colCount });
    return analysis;
  }

  function projectAnalysisData({
    visualToPhysicalRow, visualToPhysicalCol, pinnedRowCount, durationColumns, exclusionState, readDisplayCellValue,
    sourceEvidence = null,sourceMatrix = null,sourceRoleType = null
  }){
    // Capture the same physical exclusion revision as the numerical matrix.
    // Inactive/empty analysis columns are not explicitly excluded source cells.
    const exclusions = projectExclusionState(exclusionState);
    const rowCount = visualToPhysicalRow.length;
    const colCount = visualToPhysicalCol.length;
    const readAnalysisCellValue = (visualRow, visualCol, physicalRow, physicalCol)=>{
      if(exclusions?.isCellExcluded(physicalRow, physicalCol)){
        return null;
      }
      const value = readDisplayCellValue(visualRow, visualCol, physicalRow, physicalCol);
      const format = visualRow >= pinnedRowCount ? durationColumns?.[physicalCol] : null;
      return format ? Shared.columnFormats.project(value, format) : value;
    };
    const analysisColumnHasBodyData = Array.from({ length: colCount }, (_, visualCol)=>{
      const physicalCol = visualToPhysicalCol[visualCol];
      if(!Number.isInteger(physicalCol) || physicalCol < 0){
        return false;
      }
      for(let visualRow = pinnedRowCount; visualRow < rowCount; visualRow += 1){
        const physicalRow = visualToPhysicalRow[visualRow];
        try{
          if(hasAnalysisValue(readDisplayCellValue(visualRow, visualCol, physicalRow, physicalCol))){
            return true;
          }
        }catch(err){
          console.error('Shared.hot getAnalysisData body column scan error', err);
        }
      }
      return false;
    });
    const analysisColumnHasIncludedData = Array.from({ length: colCount }, (_, visualCol)=>{
      if(analysisColumnHasBodyData[visualCol] === false){
        return false;
      }
      const physicalCol = visualToPhysicalCol[visualCol];
      for(let visualRow = pinnedRowCount; visualRow < rowCount; visualRow += 1){
        const physicalRow = visualToPhysicalRow[visualRow];
        let value = null;
        try{
          value = readAnalysisCellValue(visualRow, visualCol, physicalRow, physicalCol);
        }catch(err){
          console.error('Shared.hot getAnalysisData column scan error', err);
        }
        if(hasAnalysisValue(value)){
          return true;
        }
      }
      return false;
    });
    const data = [];
    for(let row = 0; row < rowCount; row++){
      const rowValues = [];
      for(let col = 0; col < colCount; col++){
        const physicalRow = visualToPhysicalRow[row];
        const physicalCol = visualToPhysicalCol[col];
        if(analysisColumnHasIncludedData[col] === false){
          rowValues.push(null);
          continue;
        }
        try{
          rowValues.push(readAnalysisCellValue(row, col, physicalRow, physicalCol));
        }catch(err){
          console.error('Shared.hot getAnalysisData cell read error', err);
          rowValues.push(null);
        }
      }
      data.push(rowValues);
    }
    const sourceRoleColumns=sourceEvidence&&pinnedRowCount===1&&['scatter','line'].includes(sourceRoleType)
      ? Shared.summaryData.describeRawXYSourceColumns(sourceMatrix,sourceEvidence,visualToPhysicalCol) : null;
    const analysis = {
      data,
      rowCount,
      colCount,
      pinnedRowCount,
      ...(sourceEvidence ? { sourceEvidence } : {}),
      ...(sourceRoleColumns ? { sourceRoleColumns } : {}),
      excluded: exclusions?.exportState() ?? EMPTY_EXCLUSION_STATE,
      ignoredEmptyColumns: analysisColumnHasBodyData
        .map((hasData, index)=>hasData ? null : index)
        .filter(index => index !== null),
      inactiveAnalysisColumns: analysisColumnHasIncludedData
        .map((hasData, index)=>hasData ? null : index)
        .filter(index => index !== null),
      isRowExcluded(visualRow){
        const physicalRow = visualToPhysicalRow[visualRow];
        return physicalRow != null && exclusions ? exclusions.isRowExcluded(physicalRow) : false;
      },
      isColumnExcluded(visualCol){
        if(analysisColumnHasIncludedData[visualCol] === false){
          return true;
        }
        const physicalCol = visualToPhysicalCol[visualCol];
        return physicalCol != null && exclusions ? exclusions.isColumnExcluded(physicalCol) : false;
      },
      isSourceCellExcluded(visualRow, visualCol){
        const physicalRow = visualToPhysicalRow[visualRow];
        const physicalCol = visualToPhysicalCol[visualCol];
        return physicalRow != null && physicalCol != null
          && exclusions.isCellExcluded(physicalRow, physicalCol);
      },
      isCellExcluded(visualRow, visualCol){
        return analysisColumnHasIncludedData[visualCol] === false
          || analysis.isSourceCellExcluded(visualRow, visualCol);
      },
      getColumnValues(visualCol, opts){
        const optionsLocal = opts || {};
        const skipHeader = optionsLocal.skipHeader === true;
        const includeEmpty = optionsLocal.includeEmpty === true;
        const values = [];
        for(let row = 0; row < data.length; row++){
          if(skipHeader && row < pinnedRowCount){
            continue;
          }
          const value = data[row][visualCol];
          if(value === null){
            continue;
          }
          if(!includeEmpty && (value === '' || typeof value === 'undefined')){
            continue;
          }
          values.push(value);
        }
        return values;
      },
      getRowValues(visualRow, opts){
        const optionsLocal = opts || {};
        if(optionsLocal.skipHeader === true && visualRow < pinnedRowCount){
          return [];
        }
        const includeEmpty = optionsLocal.includeEmpty === true;
        const rowData = data[visualRow] || [];
        const values = [];
        for(let col = 0; col < rowData.length; col++){
          const value = rowData[col];
          if(value === null){
            continue;
          }
          if(!includeEmpty && (value === '' || typeof value === 'undefined')){
            continue;
          }
          values.push(value);
        }
        return values;
      },
      toPhysicalRow(visualRow){
        return visualToPhysicalRow[visualRow] ?? null;
      },
      toPhysicalColumn(visualCol){
        return visualToPhysicalCol[visualCol] ?? null;
      }
    };
    return analysis;
  }

  function projectExclusionState(exclusions){
    const rowSet = new Set(Array.isArray(exclusions?.rows) ? exclusions.rows.map(normalizeSelectionIndex).filter(idx => idx !== null) : []);
    const colSet = new Set(Array.isArray(exclusions?.cols) ? exclusions.cols.map(normalizeSelectionIndex).filter(idx => idx !== null) : []);
    const cellSet = new Set(
      Array.isArray(exclusions?.cells)
        ? exclusions.cells
            .map(cell => {
              if(Array.isArray(cell) && cell.length >= 2){
                const row = normalizeSelectionIndex(cell[0]);
                const col = normalizeSelectionIndex(cell[1]);
                return row !== null && col !== null ? `${row}:${col}` : null;
              }
              if(cell && typeof cell === 'object'){
                const row = normalizeSelectionIndex(cell.row);
                const col = normalizeSelectionIndex(cell.col);
                return row !== null && col !== null ? `${row}:${col}` : null;
              }
              return null;
            })
            .filter(Boolean)
        : []
    );
    return {
      exportState: () => exclusions ?? EMPTY_EXCLUSION_STATE,
      isRowExcluded: row => rowSet.has(row),
      isColumnExcluded: col => colSet.has(col),
      isCellExcluded: (row, col) => rowSet.has(row) || colSet.has(col) || cellSet.has(`${row}:${col}`)
    };
  }

  function applyExclusionsToMatrix(matrix, exclusions){
    const sourceMatrix = Array.isArray(matrix) ? matrix : [];
    const projected = projectExclusionState(exclusions);
    return sourceMatrix.map((row, rowIndex)=>{
      const sourceRow = Array.isArray(row) ? row : [];
      return sourceRow.map((value, colIndex)=>{
        if(projected.isCellExcluded(rowIndex, colIndex)){
          return null;
        }
        return value;
      });
    });
  }

  // The caller supplies the saved physical mappings and duration formats.
  // Formulas require their ordinary evaluator before analysis can be replayed.
  function projectSavedAnalysisData(matrix, { exclusions, ownerPayload, ...projection }){
    if(!Array.isArray(matrix)
      || matrix.some(row => !Array.isArray(row)
        || row.some(cell => typeof cell === 'string' && cell.trimStart().startsWith('=')))) return null;
    return projectAnalysisData({
      ...projection,
      exclusionState: exclusions,
      sourceEvidence: ownerPayload ? Shared.linkedDatasets?.sourceAxes.resolveProjection(ownerPayload, matrix) : null,
      sourceMatrix:matrix,
      sourceRoleType:ownerPayload?.type,
      readDisplayCellValue: (_row, _col, physicalRow, physicalCol) => matrix[physicalRow]?.[physicalCol]
    });
  }

  // Replay only a proved identity grid projection. Formula evaluation,
  // sorting and filtering require the existing owner's grid evaluator.
  // Both live and replayed inputs use projectAnalysisData.
  function projectSavedAnalysisView(payload, tableUiState, options){
    return projectResolvedAnalysisSource(Shared.dataViewPersistence.resolveSavedAnalysisSource(payload),
      payload, tableUiState, options);
  }

  function projectResolvedAnalysisSource(source, payload, tableUiState, options){
    if(!source || Object.keys(source.filters?.columns || {}).length
      || (tableUiState?.sort != null && (!Array.isArray(tableUiState.sort) || tableUiState.sort.length))) return null;
    const matrix = source.data;
    const columnCount = matrix.reduce((count,row) => Array.isArray(row) ? Math.max(count,row.length) : count, 0);
    return projectSavedAnalysisData(matrix, {
      visualToPhysicalRow: matrix.map((_row,index) => index),
      visualToPhysicalCol: Array.from({length:columnCount}, (_column,index) => index),
      pinnedRowCount: Math.min(matrix.length, options.pinnedRowCount),
      durationColumns: options.durationColumns || null,
      ownerPayload: source.viewId === 'raw' ? payload : null,
      exclusions: source.exclusions
    });
  }

  // A retained table is usable only if it still projects the exact committed
  // scientific source. The registry, not component-local session stamps,
  // authorizes reading it. Otherwise replay the admitted saved source.
  function readSavedOwnerAnalysis(owner, options){
    if(!owner || resolveTabById(owner.id) !== owner || owner.linkedDatasetProjectionPending
      || isOwnerProjectionMutationActive(getOwnerProjectionTransaction(owner))) return null;
    const payload = owner.payload;
    const source = Shared.dataViewPersistence.resolveSavedAnalysisSource(payload);
    if(!source) return null;
    const table = hotNS.getOwnedTable(owner);
    const tableUiState = owner.uiState?.component?.table;
    const manager = table && attachedDataViewsManager(table);
    const isProjectedSource = source.selectedViewId === source.viewId && (manager
      ? manager.getActiveViewId() === source.selectedViewId && manager.getAnalysisViewId() === source.viewId
      : source.viewId === 'raw');
    if(table && isProjectedSource
      && Shared.dataViewPersistence.sameRawValues(table.getSourceData?.(), source.data)
      && JSON.stringify(exportExclusions(table)) === JSON.stringify(source.exclusions || EMPTY_EXCLUSION_STATE)
      && JSON.stringify(exportFilters(table).columns || {}) === JSON.stringify(source.filters?.columns || {})
      && JSON.stringify(captureHotUiState(table)?.sort || []) === JSON.stringify(tableUiState?.sort ?? [])){
      return getAnalysisData(table, {pinnedRowCount:options.pinnedRowCount});
    }
    return projectResolvedAnalysisSource(source, payload, tableUiState, options);
  }

  function getIncludedDataSnapshot(instance, options){
    const analysis = getAnalysisData(instance, options);
    const snapshot = projectIncludedDataSnapshot(analysis);
    hotDebug('Debug: Shared.hot getIncludedDataMatrix complete', {
      debugLabel: getInstanceDebugLabel(resolveInstance(instance)),
      rowCount: snapshot.matrix.length,
      colCount: snapshot.columnIds.length,
      ignoredEmptyColumnCount: Array.isArray(analysis?.ignoredEmptyColumns) ? analysis.ignoredEmptyColumns.length : 0,
      inactiveColumnCount: Array.isArray(analysis?.inactiveAnalysisColumns) ? analysis.inactiveAnalysisColumns.length : 0
    });
    return snapshot;
  }

  function projectIncludedDataSnapshot(analysis){
    const rowCount = Number(analysis?.rowCount) || (Array.isArray(analysis?.data) ? analysis.data.length : 0);
    const colCount = Number(analysis?.colCount) || (Array.isArray(analysis?.data?.[0]) ? analysis.data[0].length : 0);
    const matrix = [];
    for(let row = 0; row < rowCount; row += 1){
      const rowValues = [];
      const rowExcluded = !!analysis.isRowExcluded?.(row);
      for(let col = 0; col < colCount; col += 1){
        const colExcluded = !!analysis.isColumnExcluded?.(col);
        const cellExcluded = !!analysis.isCellExcluded?.(row, col);
        if(rowExcluded || colExcluded || cellExcluded){
          rowValues.push(null);
        }else{
          rowValues.push(analysis?.data?.[row]?.[col] ?? null);
        }
      }
      matrix.push(rowValues);
    }
    return { matrix, sourceExclusions: analysis.excluded,
      ...(analysis.sourceEvidence ? { sourceEvidence: analysis.sourceEvidence } : {}),
      ...(analysis.sourceRoleColumns ? { sourceRoleColumns: analysis.sourceRoleColumns } : {}),
      rowIds: Array.from({ length: rowCount }, (_, index) => analysis.toPhysicalRow(index)),
      columnIds: Array.from({ length: colCount }, (_, index) => analysis.toPhysicalColumn(index)) };
  }

  function getIncludedDataMatrix(instance, options){
    return getIncludedDataSnapshot(instance, options).matrix;
  }

  function getIncludedColumn(instance, visualCol, options){
    const analysis = getAnalysisData(instance, options);
    return analysis.getColumnValues(visualCol, options);
  }

  function getIncludedRow(instance, visualRow, options){
    const analysis = getAnalysisData(instance, options);
    return analysis.getRowValues(visualRow, options);
  }

  function setFormulaReferenceOverlayForInstance(instance, rawFormula, options){
    const inst = resolveInstance(instance);
    if(!inst || typeof inst.setFormulaReferenceOverlay !== 'function'){
      return false;
    }
    return inst.setFormulaReferenceOverlay(rawFormula, options);
  }

  function clearFormulaReferenceOverlayForInstance(instance, options){
    const inst = resolveInstance(instance);
    if(!inst || typeof inst.clearFormulaReferenceOverlay !== 'function'){
      return false;
    }
    inst.clearFormulaReferenceOverlay(options);
    return true;
  }

  function refreshFormulaReferenceOverlayForInstance(instance, reason){
    const inst = resolveInstance(instance);
    if(!inst || typeof inst.refreshFormulaReferenceOverlay !== 'function'){
      return false;
    }
    return inst.refreshFormulaReferenceOverlay(reason);
  }

  function refreshHeaderWidths(instance, options){
    const inst = resolveInstance(instance);
    if(!inst){
      return false;
    }
    if(typeof inst.__hotRefreshHeaderWidths === 'function'){
      try{
        inst.__hotRefreshHeaderWidths(options?.reason, options?.headerRow);
        hotDebug('Debug: Shared.hot.refreshHeaderWidths invoked', { debugLabel: getInstanceDebugLabel(inst), reason: options?.reason || 'external' });
        return true;
      }catch(err){
        console.error('Shared.hot.refreshHeaderWidths error', err);
      }
    }else{
      hotDebug('Debug: Shared.hot.refreshHeaderWidths skipped - handler missing', { debugLabel: getInstanceDebugLabel(inst) });
    }
    return false;
  }

  hotNS.captureClipboardOutlineToken = function captureClipboardOutlineToken(){
    return {
      owner: hotNS.__activeClipboardSelectionOwner,
      revision: hotNS.__clipboardOutlineRevision
    };
  };
  hotNS.clearClipboardOutline = function(instance, reason, expectedToken, options = {}){
    const inst = resolveInstance(instance);
    const label = reason || 'Shared.hot.clearClipboardOutline';
    if(expectedToken && typeof expectedToken === 'object'){
      const currentOwner = hotNS.__activeClipboardSelectionOwner;
      if(expectedToken.owner !== currentOwner || expectedToken.revision !== hotNS.__clipboardOutlineRevision){
        hotDebug('Debug: Shared.hot.clearClipboardOutline skipped - clipboard selection changed', {
          debugLabel: getInstanceDebugLabel(inst),
          reason: label
        });
        return false;
      }
      const target = expectedToken.owner || inst;
      if(target && typeof target.__hotClearClipboardOutline === 'function'){
        target.__hotClearClipboardOutline(label, options);
        hotDebug('Debug: Shared.hot.clearClipboardOutline invoked for captured selection', {
          debugLabel: getInstanceDebugLabel(target),
          reason: label
        });
        return true;
      }
      return false;
    }
    const activeOwner = hotNS.__activeClipboardSelectionOwner;
    const target = activeOwner && typeof activeOwner.__hotClearClipboardOutline === 'function'
      ? activeOwner
      : inst;
    const debugLabel = getInstanceDebugLabel(target);
    if(target && typeof target.__hotClearClipboardOutline === 'function'){
      target.__hotClearClipboardOutline(label, options);
      hotDebug('Debug: Shared.hot.clearClipboardOutline invoked', { debugLabel, reason: label });
      return true;
    }
    if(clearActiveClipboardSelectionOwner(label)){
      hotDebug('Debug: Shared.hot.clearClipboardOutline invoked via active-owner fallback', { reason: label });
      return true;
    }
    hotDebug('Debug: Shared.hot.clearClipboardOutline skipped', {
      debugLabel,
      reason: label,
      hasHandler: !!(inst && inst.__hotClearClipboardOutline)
    });
    return false;
  };
  hotNS.clearCopyHighlight = function(instance, reason){
    return hotNS.clearClipboardOutline(instance, reason || 'Shared.hot.clearCopyHighlight');
  };

  Shared.ensureHotWrapperStyles = ensureHotWrapperStyles;
  Shared.createEmptyData = createEmptyData;
  hotNS.ensureHotWrapperStyles = ensureHotWrapperStyles;
  hotNS.createEmptyData = createEmptyData;
  hotNS.resolveTableOwnerSessionAndTab = resolveTableOwnerSessionAndTab;
  hotNS.syncOwnerTabPayloadDataChanges = syncOwnerTabPayloadDataChanges;
  hotNS.syncOwnerTabPayloadFullData = syncOwnerTabPayloadFullData;
  hotNS.stampTableOwner = stampTableOwner;
  hotNS.setPayloadSyncSuppressed = setTablePayloadSyncSuppressed;
  hotNS.withPayloadSyncSuppressed = withTablePayloadSyncSuppressed;
  hotNS.isSystemTableMutationSource = isSessionPayloadSyncSuppressedSource;
  hotNS.createStandardTable = createStandardTable;
  hotNS.exportExclusions = exportExclusions;
  hotNS.applyExclusions = applyExclusions;
  hotNS.clearExclusions = clearExclusions;
  // Capture/apply the table UI state persisted by every component.
  const hotUiStateAdapter = hotUiStateNamespace.createHotUiStateAdapter({
    reportError(message, err, context){
      if(context){
        console.error(message, { ...context, err });
      }else{
        console.error(message, err);
      }
    },
    debug: hotDebug
  });
  const resolveTableUiStateOwnerTabId = (instance, preferredTabId = null) => normalizeOwnerTabId(
    preferredTabId
    || instance.__workspaceTabId
    || instance.__graphitixTabId
    || instance.__hotWorkspaceTabId
    || resolveTabIdFromNode(instance.rootElement || null)
    || resolveTabIdFromNode(instance.__hotWrapper || instance.wrapper || null)
  );

  function captureHotUiState(instance){
    if(!instance){ return null; }
    const captured = hotUiStateAdapter.capture(instance);
    try{
      const ownerTabId = resolveTableUiStateOwnerTabId(instance);
      if(ownerTabId){
        captured.tabId = ownerTabId;
      }
      hotDebug('Debug: Shared.hot.captureHotUiState owner resolved', {
        ownerTabId,
        activeTabId: resolveActiveTabId(),
        hasInstance: !!instance,
        reason: 'capture-hot-ui-state'
      });
    }catch(err){
      console.error('Shared.hot.captureHotUiState owner stamp error', err);
    }
    return Object.keys(captured).length ? captured : null;
  }

  function applyHotUiState(instance, state, options = {}){
    if(!instance || !state || typeof state !== 'object'){ return false; }
    const actualOwner = resolveTableUiStateOwnerTabId(instance);
    const requestedOwner = normalizeOwnerTabId(options.tabId);
    if(actualOwner && requestedOwner && actualOwner !== requestedOwner) return false;
    const ownerTabId = actualOwner || requestedOwner;
    const reason = options.reason || 'apply-hot-uiState';
    return hotUiStateAdapter.apply(instance, state, { ownerTabId, reason });
  }

  // Component-facing factory: every workspace component owns a Shared.hot instance and
  // exposes the same capture/apply uiState contract. This produces the standard
  // implementation given a getter for the active hot instance + a label used for log
  // messages and the apply reason. Components should prefer this over hand-rolling the
  // captureUiState / applyUiState methods.
  function makeTableUiStateHooks(getHot, label){
    return hotUiStateAdapter.makeTableUiStateHooks(getHot, label, {
      capture: captureHotUiState,
      apply: applyHotUiState
    });
  }

  hotNS.captureHotUiState = captureHotUiState;
  hotNS.applyHotUiState = applyHotUiState;
  hotNS.makeTableUiStateHooks = makeTableUiStateHooks;
  hotNS.exportFilters = exportFilters;
  hotNS.applyFilters = applyFilters;
  hotNS.clearFilters = clearFilters;
  hotNS.applyExclusionsToMatrix = applyExclusionsToMatrix;
  hotNS.normalizeOwnerExclusionState = normalizeOwnerExclusionState;
  hotNS.isRowExcluded = isRowExcluded;
  hotNS.isColumnExcluded = isColumnExcluded;
  hotNS.isCellExcluded = isCellExcluded;
  hotNS.getAnalysisData = getAnalysisData;
  hotNS.projectSavedAnalysisData = projectSavedAnalysisData;
  hotNS.projectSavedAnalysisView = projectSavedAnalysisView;
  hotNS.readSavedOwnerAnalysis = readSavedOwnerAnalysis;
  hotNS.getIncludedDataMatrix = getIncludedDataMatrix;
  hotNS.getIncludedDataSnapshot = getIncludedDataSnapshot;
  hotNS.projectIncludedDataSnapshot = projectIncludedDataSnapshot;
  hotNS.refreshColumnFormat = (instance, tabId) => {
    if(tabId && getColumnFormatTableOwner(instance) === tabId){
      instance.gridApi?.refreshCells?.({ force: true });
    }
  };
  hotNS.getIncludedColumn = getIncludedColumn;
  hotNS.getIncludedRow = getIncludedRow;
  hotNS.toExcelColumnLabel = toExcelColumnLabel;
  hotNS.buildExcelColHeaders = buildExcelColHeaders;
  hotNS.setFormulaReferenceOverlay = setFormulaReferenceOverlayForInstance;
  hotNS.clearFormulaReferenceOverlay = clearFormulaReferenceOverlayForInstance;
  hotNS.refreshFormulaReferenceOverlay = refreshFormulaReferenceOverlayForInstance;
  hotNS.refreshHeaderWidths = refreshHeaderWidths;

  const isMeaningfulCell = (value) => {
    if(value === null || value === undefined){
      return false;
    }
    if(typeof value === 'number'){
      return Number.isFinite(value);
    }
    if(typeof value === 'string'){
      return value.trim().length > 0;
    }
    return true;
  };

  const estimateFilledShape = (hot) => {
    try{
      const source = typeof hot?.getSourceData === 'function' ? hot.getSourceData() : null;
      if(!Array.isArray(source)){
        return { rows: 0, cols: 0 };
      }
      let lastRow = -1;
      let lastCol = -1;
      for(let r = source.length - 1; r >= 0; r -= 1){
        const row = Array.isArray(source[r]) ? source[r] : [];
        let rowHasData = false;
        for(let c = row.length - 1; c >= 0; c -= 1){
          if(!rowHasData && isMeaningfulCell(row[c])){
            rowHasData = true;
          }
          if(isMeaningfulCell(row[c]) && c > lastCol){
            lastCol = c;
          }
        }
        if(rowHasData && lastRow < 0){
          lastRow = r;
          if(lastCol >= 0){
            break;
          }
        }
      }
      return {
        rows: Math.max(0, lastRow + 1),
        cols: Math.max(0, lastCol + 1)
      };
    }catch(err){
      hotDebug('Debug: Shared.hot estimateFilledShape error', { message: err?.message || String(err) });
      return { rows: 0, cols: 0 };
    }
  };

  hotNS.estimateFilledShape = estimateFilledShape;

  function trimTrailingEmptyCols(data) {
    if (!Array.isArray(data) || data.length === 0) return data;
    let maxUsedCol = -1;
    for (const row of data) {
      if (!Array.isArray(row)) continue;
      for (let c = row.length - 1; c >= 0; c--) {
        if (isMeaningfulCell(row[c])) {
          if (c > maxUsedCol) maxUsedCol = c;
          break;
        }
      }
    }
    const rawColCount = Array.isArray(data[0]) ? data[0].length : 0;
    if (maxUsedCol < 0 || maxUsedCol >= rawColCount - 1) return data;
    const trimWidth = maxUsedCol + 1;
    return data.map(row => Array.isArray(row) ? row.slice(0, trimWidth) : row);
  }
  hotNS.trimTrailingEmptyCols = trimTrailingEmptyCols;
  const resolveAutoDrawElement = (value) => {
    if(typeof value === 'function'){
      try{
        return value();
      }catch(err){
        console.error('Shared.hot autoDraw element resolver error', err);
        return null;
      }
    }
    return value || null;
  };
  const normalizeAutoDrawOptions = (options) => {
    if(!options){
      return {};
    }
    if(typeof options === 'string'){
      return { reason: options };
    }
    if(typeof options === 'object'){
      return options;
    }
    return {};
  };
  const nowMs = () => (global.performance && typeof global.performance.now === 'function')
    ? global.performance.now()
    : Date.now();

  const ensureAutoDrawStateDefaults = (state) => {
    const target = state && typeof state === 'object' ? state : {};
    if(typeof target.autoDrawEnabled !== 'boolean'){
      target.autoDrawEnabled = true;
    }
    if(target.autoDrawReason === undefined){
      target.autoDrawReason = null;
    }
    if(typeof target.autoDrawLockedByThreshold !== 'boolean'){
      target.autoDrawLockedByThreshold = false;
    }
    if(typeof target.drawPending !== 'boolean'){
      target.drawPending = false;
    }
    if(!target.lastDataShape || typeof target.lastDataShape !== 'object'){
      target.lastDataShape = { rows: 0, cols: 0 };
    }else{
      target.lastDataShape.rows = Number(target.lastDataShape.rows) || 0;
      target.lastDataShape.cols = Number(target.lastDataShape.cols) || 0;
    }
    if(target.lastAutoDrawEvaluation === undefined){
      target.lastAutoDrawEvaluation = null;
    }
    return target;
  };

  hotNS.createAutoDrawManager = function createAutoDrawManager(config = {}){
    const component = config.component || 'component';
    const getHot = typeof config.getHot === 'function' ? config.getHot : () => null;
    const debugLog = typeof config.debugLog === 'function'
      ? config.debugLog
      : (label, payload) => {
        try{
          if(typeof Shared.isDebugEnabled === 'function' && !Shared.isDebugEnabled()){
            return;
          }
        }catch(err){
          // ignore toggle failures
        }
        if(typeof console?.debug === 'function'){
          hotDebug(label, payload);
        }
      };
    const state = ensureAutoDrawStateDefaults(config.state);
    const thresholds = {
      rows: Number.isFinite(config.thresholds?.rows) ? config.thresholds.rows : 5000,
      cols: Number.isFinite(config.thresholds?.cols) ? config.thresholds.cols : 5000,
      cells: Number.isFinite(config.thresholds?.cells) ? config.thresholds.cells : 50000
    };
    const resolveElements = () => ({
      renderRow: resolveAutoDrawElement(config.elements?.renderRow ?? config.renderRow),
      renderButton: resolveAutoDrawElement(config.elements?.renderButton ?? config.renderButton),
      notice: resolveAutoDrawElement(config.elements?.notice ?? config.notice)
    });
    let elementConfig = resolveElements();
    let scheduleRaw = typeof config.scheduleRaw === 'function' ? config.scheduleRaw : () => {};

    const setElements = (elements) => {
      if(!elements || typeof elements !== 'object'){
        return;
      }
      config.elements = {
        renderRow: elements.renderRow ?? config.elements?.renderRow,
        renderButton: elements.renderButton ?? config.elements?.renderButton,
        notice: elements.notice ?? config.elements?.notice
      };
      elementConfig = resolveElements();
    };

    const setScheduleRaw = (fn) => {
      scheduleRaw = typeof fn === 'function' ? fn : () => {};
    };

    const setEnabled = (enabled, meta = {}) => {
      const nextEnabled = !!enabled;
      const previousEnabled = !!state.autoDrawEnabled;
      let disabledNow = false;
      state.autoDrawEnabled = nextEnabled;
      if(!nextEnabled){
        if(previousEnabled && meta.renderImmediate !== false){
          disabledNow = true;
        }
        if(meta.reason === 'threshold'){
          const rows = Number(meta.rows ?? meta.totalRows);
          const cols = Number(meta.cols ?? meta.totalCols);
          state.autoDrawReason = {
            type: 'threshold',
            rows: Number.isFinite(rows) ? rows : null,
            cols: Number.isFinite(cols) ? cols : null
          };
        }else if(meta.reason){
          state.autoDrawReason = { type: meta.reason };
        }else if(!state.autoDrawReason){
          state.autoDrawReason = { type: 'manual' };
        }
      }else if(meta.reason === 'threshold-cleared' || !meta.preserveReason){
        state.autoDrawReason = null;
      }
      if(nextEnabled){
        state.drawPending = false;
      }
      updateUi(meta);
      if(previousEnabled !== nextEnabled){
        debugLog(`Debug: ${component} autoDraw toggled`, {
          enabled: nextEnabled,
          reason: meta.reason || null
        });
      }
      return { changed: previousEnabled !== nextEnabled, disabledNow };
    };

    function updateDataShape(shape){
      if(!shape || typeof shape !== 'object'){
        return;
      }
      const rows = Number(shape.rows);
      const cols = Number(shape.cols);
      const normalizedRows = Number.isFinite(rows) ? rows : state.lastDataShape.rows;
      const normalizedCols = Number.isFinite(cols) ? cols : state.lastDataShape.cols;
      if(normalizedRows === state.lastDataShape.rows && normalizedCols === state.lastDataShape.cols){
        return;
      }
      state.lastDataShape = { rows: normalizedRows, cols: normalizedCols };
      debugLog(`Debug: ${component} data shape updated`, { rows: normalizedRows, cols: normalizedCols });
    }

    function updateUi(meta = {}){
      elementConfig = resolveElements();
      const renderRow = elementConfig.renderRow;
      const renderButton = elementConfig.renderButton;
      const notice = elementConfig.notice;
      const manualMode = !state.autoDrawEnabled;
      const pendingWhileAuto = !manualMode && !!state.drawPending;
      const shouldShowRenderRow = manualMode || pendingWhileAuto;
      if(renderRow && renderRow.hidden === shouldShowRenderRow){
        renderRow.hidden = !shouldShowRenderRow;
      }
      if(renderButton){
        const shouldDisable = !manualMode && !state.drawPending;
        if(renderButton.disabled !== shouldDisable){
          renderButton.disabled = shouldDisable;
        }
        if(renderButton.hidden === shouldShowRenderRow){
          renderButton.hidden = !shouldShowRenderRow;
        }
      }
      if(notice){
        let text = '';
        let hidden = !shouldShowRenderRow;
        if(!hidden && manualMode){
          const reason = state.autoDrawReason?.type || 'manual';
          if(reason === 'threshold'){
            const rows = state.autoDrawReason?.rows;
            const summary = Number.isFinite(rows) ? ` (${rows.toLocaleString()} rows)` : '';
            text = `Live updates are paused for large datasets${summary}. Use Update Plot after making changes.`;
          }else{
            text = 'Live updates are disabled. Use Update Plot after making changes.';
          }
          if(state.drawPending){
            text += ' Changes are waiting to be rendered.';
          }
        }else if(!hidden && pendingWhileAuto){
          hidden = false;
          text = 'Changes are waiting to be rendered. Use Update Plot to redraw immediately.';
        }
        if(!hidden && notice.textContent !== text){
          notice.textContent = text;
        }
        notice.hidden = hidden || !text;
      }
    }

    function evaluateThresholds(meta = {}){
      const hot = getHot();
      const perfStart = nowMs();
      if(!hot){
        return { autoDrawEnabled: state.autoDrawEnabled, disabledNow: false, reason: null };
      }
      let totalRows = Number(meta?.shape?.rows);
      let totalCols = Number(meta?.shape?.cols);
      if(!Number.isFinite(totalRows) || totalRows < 0){
        if(typeof hot.countSourceRows === 'function'){
          totalRows = hot.countSourceRows();
        }else if(typeof hot.getSourceData === 'function'){
          const source = hot.getSourceData();
          totalRows = Array.isArray(source) ? source.length : 0;
        }else if(typeof hot.countRows === 'function'){
          totalRows = hot.countRows();
        }else{
          totalRows = state.lastDataShape.rows;
        }
      }
      if(!Number.isFinite(totalCols) || totalCols < 0){
        if(typeof hot.countSourceCols === 'function'){
          totalCols = hot.countSourceCols();
        }else if(typeof hot.getSourceData === 'function'){
          const source = hot.getSourceData();
          const firstRow = Array.isArray(source) && source.length ? source[0] : null;
          totalCols = Array.isArray(firstRow) ? firstRow.length : 0;
        }else if(typeof hot.countCols === 'function'){
          totalCols = hot.countCols();
        }else{
          totalCols = state.lastDataShape.cols;
        }
      }
      // Re-evaluate shape using filled cells to avoid stale counts after large->small dataset swaps
      if(typeof hotNS.estimateFilledShape === 'function'){
        const filled = hotNS.estimateFilledShape(hot);
        if(Number.isFinite(filled?.rows) && filled.rows >= 0 && filled.rows < totalRows){
          totalRows = filled.rows;
        }
        if(Number.isFinite(filled?.cols) && filled.cols >= 0 && filled.cols < totalCols){
          totalCols = filled.cols;
        }
      }
      const cellEstimate = Math.max(0, totalRows) * Math.max(1, totalCols);
      const thresholdExceeded = totalRows >= thresholds.rows
        || totalCols >= thresholds.cols
        || cellEstimate >= thresholds.cells;
      state.lastAutoDrawEvaluation = {
        totalRows,
        totalCols,
        cellEstimate,
        thresholdExceeded,
        totalMs: nowMs() - perfStart
      };
      updateDataShape({ rows: totalRows, cols: totalCols });
      debugLog(`Debug: ${component} autoDraw evaluation`, state.lastAutoDrawEvaluation);
      if(thresholdExceeded){
        state.autoDrawLockedByThreshold = true;
        const toggleResult = setEnabled(false, {
          reason: 'threshold',
          rows: totalRows,
          cols: totalCols,
          preserveReason: true
        });
        return {
          autoDrawEnabled: state.autoDrawEnabled,
          disabledNow: !!toggleResult?.disabledNow,
          reason: 'threshold'
        };
      }
      const needsUnlock = !thresholdExceeded
        && state.autoDrawReason?.type === 'threshold'
        && !state.autoDrawEnabled;
      const previouslyLocked = !!state.autoDrawLockedByThreshold;
      state.autoDrawLockedByThreshold = false;
      if(previouslyLocked || needsUnlock){
        setEnabled(true, { reason: 'threshold-cleared', preserveReason: false });
      }
      return { autoDrawEnabled: state.autoDrawEnabled, disabledNow: false, reason: null };
    }

    function schedule(options){
      const opts = normalizeAutoDrawOptions(options);
      debugLog(`Debug: ${component} autoDraw schedule request`, {
        hasForce: !!opts.force,
        reason: opts.reason || null,
        viewOnly: !!opts.viewOnly,
        skipThresholdEvaluation: !!opts.skipThresholdEvaluation
      });
      if(opts.viewOnly){
        scheduleRaw(opts);
        debugLog(`Debug: ${component} autoDraw view-only dispatched`, {
          reason: opts.reason || null
        });
        return;
      }
      if(opts.force){
        if(!opts.skipThresholdEvaluation){
          evaluateThresholds();
        }
        state.drawPending = false;
        updateUi(opts);
        scheduleRaw(opts);
        debugLog(`Debug: ${component} autoDraw force dispatched`, {
          reason: opts.reason || null
        });
        return;
      }
      const evalResult = evaluateThresholds({ markPending: true });
      if(evalResult?.disabledNow){
        state.drawPending = false;
        updateUi({ reason: evalResult.reason || opts.reason });
        scheduleRaw(opts);
        debugLog(`Debug: ${component} autoDraw dispatched after threshold disable`, {
          evalReason: evalResult.reason || null,
          requestReason: opts.reason || null
        });
        return;
      }
      if(!state.autoDrawEnabled){
        state.drawPending = true;
        updateUi(opts);
        debugLog(`Debug: ${component} draw suppressed`, { reason: opts.reason || 'auto-draw-disabled' });
        return;
      }
      state.drawPending = false;
      updateUi(opts);
      scheduleRaw(opts);
      debugLog(`Debug: ${component} autoDraw dispatched`, {
        reason: opts.reason || null,
        viewOnly: !!opts.viewOnly
      });
    }

    updateUi();

    return {
      setScheduleRaw,
      schedule,
      evaluateThresholds,
      updateUi,
      setEnabled,
      setElements
    };
  };
})(window);
