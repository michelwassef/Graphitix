(function(global){
  'use strict';
  const Shared = global.Shared = global.Shared || {};
  const undoNamespace = Shared.undoManager = Shared.undoManager || {};
  if(undoNamespace.__installed){
    undoDebug('Debug: Shared.undoManager already installed');
    return;
  }
  undoNamespace.__installed = true;

  function undoDebug(message, payload){
    try{
      if(typeof Shared.isDebugEnabled === 'function' && !Shared.isDebugEnabled()){
        return;
      }
    }catch(err){
      // ignore toggle errors and log by default
    }
    if(arguments.length === 1){
      console.debug(message);
    }else{
      console.debug(message, payload);
    }
  }

  // A shared transaction may be temporarily incompatible with a newly
  // linked projection. Unlike a failed action, its history must not be skipped.
  const BLOCKED = undoNamespace.BLOCKED = Symbol('undo-blocked');
  const STACK_LIMIT = 120;
  const GLOBAL_KEY = '__global__';
  const histories = new Map();
  const sharedScopes = new Map();
  let historySequence = 0;
  let applying = false;
  let pendingReplay = null;
  const listeners = new Set();
  const handledKeyEvents = new WeakSet();
  const pendingTransactionSources = new Set();
  const transactionStack = [];
  const lastStates = new WeakMap();
  let lastFocusedElement = null;
  let transactionSequence = 0;

  const TEXT_INPUT_TYPES = new Set(['text','search','email','url','tel','password']);

  function normalizeTabId(value){
    const text = typeof value === 'string'
      ? value.trim()
      : String(value || '').trim();
    return text || '';
  }

  function resolveSession(){
    return global.Main?.session || null;
  }

  function resolveWorkspaceTabs(){
    return Shared.workspaceTabs || null;
  }

  function resolveActiveTab(){
    try{
      return resolveSession()?.getActiveTab?.() || null;
    }catch(err){
      console.error('Shared.undoManager resolveActiveTab error', err);
      return null;
    }
  }

  function resolveActiveTabId(){
    return normalizeTabId(resolveActiveTab()?.id || '');
  }

  function resolveTabFromValue(value){
    if(!value){
      return resolveActiveTab();
    }
    if(typeof value === 'object' && value.id != null){
      return value;
    }
    const tabId = normalizeTabId(value);
    if(!tabId){
      return resolveActiveTab();
    }
    try{
      const resolver = resolveWorkspaceTabs()?.resolveTab;
      if(typeof resolver === 'function'){
        return resolver(tabId) || null;
      }
      const tabs = resolveSession()?.workspaceState?.tabs;
      if(Array.isArray(tabs)){
        return tabs.find(tab => normalizeTabId(tab?.id) === tabId) || null;
      }
    }catch(err){
      console.error('Shared.undoManager resolveTabFromValue error', err);
    }
    return null;
  }

  function resolveElementTabId(el){
    let node = el && el.nodeType === 3 ? (el.parentElement || el.parentNode || null) : el;
    while(node && node !== global.document){
      const dataset = node.dataset || null;
      const tabId = normalizeTabId(
        dataset?.workspaceTabId
        || dataset?.tabId
        || node.getAttribute?.('data-workspace-tab-id')
        || node.getAttribute?.('data-tab-id')
        || ''
      );
      if(tabId){
        return tabId;
      }
      node = node.parentElement || node.parentNode || null;
    }
    return '';
  }

  function inferScope(el){
    if(!el) return null;
    if(typeof el.getAttribute === 'function'){
      const explicit = el.getAttribute('data-undo-scope');
      if(explicit) return explicit;
    }
    const panel = el.closest ? el.closest('.panel') : null;
    if(panel && panel.id) return panel.id;
    const svgBox = el.closest ? el.closest('.svgbox') : null;
    if(svgBox && svgBox.id) return svgBox.id;
    return null;
  }

  function resolveRequestedTabId(input, options = {}){
    if(typeof input === 'object' && input && !Array.isArray(input) && !('nodeType' in input) && !('id' in input)){
      const explicitTabId = normalizeTabId(input.tabId || input.workspaceTabId || input.historyTabId || '');
      if(explicitTabId){
        return explicitTabId;
      }
      if(input.target){
        const fromTarget = resolveElementTabId(input.target);
        if(fromTarget){
          return fromTarget;
        }
      }
      if(input.element){
        const fromElement = resolveElementTabId(input.element);
        if(fromElement){
          return fromElement;
        }
      }
      if(input.allowGlobal === true){
        return '';
      }
    }
    if(input && input.nodeType === 1){
      const fromElement = resolveElementTabId(input);
      if(fromElement){
        return fromElement;
      }
    }
    if(input && typeof input === 'object' && input.id != null){
      return normalizeTabId(input.id);
    }
    const directTabId = (typeof input === 'string' || typeof input === 'number')
      ? normalizeTabId(input)
      : '';
    if(directTabId){
      return directTabId;
    }
    if(options.allowGlobal === true){
      return '';
    }
    const activeTabId = resolveActiveTabId();
    if(activeTabId){
      return activeTabId;
    }
    return '';
  }

  function getHistoryKey(tabId){
    return normalizeTabId(tabId) || GLOBAL_KEY;
  }

  function getHistoryBucket(tabId, createIfMissing){
    const key = getHistoryKey(tabId);
    let bucket = histories.get(key);
    if(!bucket && createIfMissing){
      bucket = {
        key,
        tabId: key === GLOBAL_KEY ? '' : key,
        stack: [],
        pointer: -1,
        updatedAt: Date.now()
      };
      histories.set(key, bucket);
    }
    return bucket || null;
  }

  function getPointerSnapshot(tabId){
    const buckets = historyBucketsForTab(tabId);
    return {
      stackLength: buckets.reduce((count, bucket) => count + bucket.stack.length, 0),
      pointer: buckets.reduce((count, bucket) => count + bucket.pointer + 1, 0) - 1
    };
  }

  function canUndoForTab(tabId){
    return !pendingReplay && !!selectHistoryEntry(tabId, 'undo');
  }

  function canRedoForTab(tabId){
    return !pendingReplay && !!selectHistoryEntry(tabId, 'redo');
  }

  function historyBucketsForTab(tabId){
    const tabs = resolveSession()?.workspaceState?.tabs;
    if(tabId && Array.isArray(tabs) && !tabs.some(tab => tab.id === tabId)
      && Array.from(histories.values()).some(bucket => bucket.stack.some(entry => entry.ownerIds?.includes(tabId)))) return [];
    const buckets = [getHistoryBucket(tabId, false)].filter(Boolean);
    for(const [key, scope] of sharedScopes){
      if(scope.owners().includes(tabId)){
        const bucket = histories.get(key);
        if(bucket) buckets.push(bucket);
      }
    }
    return buckets;
  }

  function selectHistoryEntry(tabId, direction){
    let selected = null;
    for(const bucket of historyBucketsForTab(tabId)){
      const index = direction === 'undo' ? bucket.pointer : bucket.pointer + 1;
      const entry = bucket.stack[index];
      if(!entry) continue;
      if(!selected || (direction === 'undo'
        ? entry.sequence > selected.entry.sequence : entry.sequence < selected.entry.sequence)){
        selected = { bucket, entry };
      }
    }
    return selected;
  }

  // A topology entry may own a retired graph. Remove entries from all
  // buckets before releasing resources, since disposal can clear history.
  function releaseEntries(entries){
    for(const entry of entries){
      try{ entry.onDiscard?.(); }
      catch(error){ console.error('Shared.undoManager history resource disposal error', error); }
    }
  }

  function discardMatchingEntries(predicate){
    const removed = [];
    for(const bucket of histories.values()){
      const retained = [];
      let pointer = -1;
      bucket.stack.forEach((entry,index)=>{
        if(predicate(entry)) removed.push(entry);
        else {
          retained.push(entry);
          if(index <= bucket.pointer) pointer++;
        }
      });
      bucket.stack = retained;
      bucket.pointer = pointer;
    }
    releaseEntries(removed);
    return removed.length;
  }

  undoNamespace.registerSharedScope = function registerSharedScope(id, owners){
    if(!id || typeof owners !== 'function') throw new TypeError('Shared history requires an identity and owner resolver.');
    const key = `shared:${id}`;
    if(sharedScopes.has(key)) throw new Error('Shared history scope already exists.');
    const scope = { owners };
    sharedScopes.set(key, scope);
    return () => {
      if(sharedScopes.get(key) !== scope) return;
      sharedScopes.delete(key);
      const entries = histories.get(key)?.stack || [];
      histories.delete(key);
      releaseEntries(entries);
      notifyChange('shared-scope-removed', { viewTabId: resolveActiveTabId() || '' });
    };
  };

  function readState(el){
    if(!el) return null;
    if(el.type === 'checkbox' || el.type === 'radio'){
      return { kind: 'checked', value: !!el.checked };
    }
    if(el.tagName === 'SELECT'){
      if(el.multiple){
        const selected = Array.from(el.options).filter(opt => opt.selected).map(opt => opt.value);
        return { kind: 'options', value: selected };
      }
      return { kind: 'value', value: el.value };
    }
    return { kind: 'value', value: el.value };
  }

  function statesEqual(a,b){
    if(a === b) return true;
    if(!a || !b) return false;
    if(a.kind !== b.kind) return false;
    if(a.kind === 'checked'){
      return !!a.value === !!b.value;
    }
    if(a.kind === 'options'){
      if(!Array.isArray(a.value) || !Array.isArray(b.value)) return false;
      if(a.value.length !== b.value.length) return false;
      for(let i=0;i<a.value.length;i+=1){
        if(a.value[i] !== b.value[i]) return false;
      }
      return true;
    }
    return String(a.value) === String(b.value);
  }

  function describeElement(el){
    if(!el) return 'unknown-element';
    const explicit = el.getAttribute && el.getAttribute('data-undo-label');
    if(explicit) return explicit;
    if(el.id) return `#${el.id}`;
    if(el.name) return `${el.tagName.toLowerCase()}[name="${el.name}"]`;
    if(el.classList && el.classList.length){
      return `${el.tagName.toLowerCase()}.${Array.from(el.classList).join('.')}`;
    }
    return el.tagName ? el.tagName.toLowerCase() : el.nodeName || 'node';
  }

  function dispatchSyntheticEvent(el){
    if(!el) return;
    const type = (el.type === 'checkbox' || el.type === 'radio' || el.tagName === 'SELECT') ? 'change' : 'input';
    const evt = new Event(type, { bubbles: true });
    evt.__undoGenerated = true;
    el.dispatchEvent(evt);
  }

  function applyState(el, state, reason){
    if(!el || !state) return;
    applying = true;
    try{
      if(state.kind === 'checked'){
        el.checked = !!state.value;
      }else if(state.kind === 'options' && el.tagName === 'SELECT' && el.options){
        const values = Array.isArray(state.value) ? state.value : [];
        Array.from(el.options).forEach(opt => {
          opt.selected = values.includes(opt.value);
        });
      }else{
        el.value = state.value != null ? state.value : '';
      }
      undoDebug('Debug: undo applyState', { label: describeElement(el), reason, state });
      dispatchSyntheticEvent(el);
    }catch(err){
      console.error('Shared.undoManager applyState error', err);
    }finally{
      lastStates.set(el, readState(el));
      applying = false;
    }
  }

  function cloneValue(value){
    if(value == null){
      return value;
    }
    const session = resolveSession();
    try{
      if(session && typeof session.fastClonePayload === 'function'){
        return session.fastClonePayload(value);
      }
    }catch(err){
      console.error('Shared.undoManager fastClonePayload error', err);
    }
    try{
      if(session && typeof session.clonePayload === 'function'){
        return session.clonePayload(value);
      }
    }catch(err){
      console.error('Shared.undoManager clonePayload error', err);
    }
    if(typeof global.structuredClone === 'function'){
      try{
        return global.structuredClone(value);
      }catch(err){
        // fall through to JSON clone
      }
    }
    try{
      return JSON.parse(JSON.stringify(value));
    }catch(err){
      return value;
    }
  }

  function serializeComparable(value){
    if(value === undefined){
      return '__undefined__';
    }
    const session = resolveSession();
    if(session && typeof session.serializePayloadSignature === 'function'){
      try{
        return session.serializePayloadSignature(value);
      }catch(err){
        console.error('Shared.undoManager serializePayloadSignature error', err);
      }
    }
    try{
      return JSON.stringify(value);
    }catch(err){
      return String(value);
    }
  }

  function getStateSnapshot(meta = {}){
    const requestedTabId = normalizeTabId(meta.tabId || meta.viewTabId || resolveActiveTabId() || '');
    const fallbackGlobal = requestedTabId ? false : true;
    const { stackLength, pointer } = getPointerSnapshot(requestedTabId);
    const activeTabId = resolveActiveTabId();
    const canUndo = requestedTabId
      ? canUndoForTab(requestedTabId)
      : (fallbackGlobal ? canUndoForTab('') : false);
    const canRedo = requestedTabId
      ? canRedoForTab(requestedTabId)
      : (fallbackGlobal ? canRedoForTab('') : false);
    return {
      canUndo,
      canRedo,
      reason: meta.reason || 'state',
      tabId: requestedTabId || null,
      activeTabId: activeTabId || null,
      affectedTabId: normalizeTabId(meta.affectedTabId || '') || null,
      stackLength,
      pointer
    };
  }

  function notifyChange(reason, meta = {}){
    if(!listeners.size){
      return;
    }
    const snapshot = getStateSnapshot({
      reason: reason || 'state',
      tabId: meta.viewTabId || resolveActiveTabId() || meta.tabId || '',
      affectedTabId: meta.tabId || meta.affectedTabId || ''
    });
    listeners.forEach(listener => {
      try {
        listener(snapshot);
      } catch(err){
        console.error('Shared.undoManager listener error', err);
      }
    });
  }

  function resolveEntryTabId(entry){
    if(!entry || typeof entry !== 'object'){
      return '';
    }
    const explicit = normalizeTabId(entry.tabId || entry.workspaceTabId || entry.historyTabId || '');
    if(explicit){
      return explicit;
    }
    if(entry.element){
      const fromElement = resolveElementTabId(entry.element);
      if(fromElement){
        return fromElement;
      }
    }
    if(entry.target){
      const fromTarget = resolveElementTabId(entry.target);
      if(fromTarget){
        return fromTarget;
      }
    }
    if(entry.scope){
      const scopeTabId = normalizeTabId(entry.scope);
      const tab = resolveTabFromValue(scopeTabId);
      if(tab){
        return normalizeTabId(tab.id);
      }
    }
    return '';
  }

  function pushEntryToBucket(entry, {deferNotification} = {}){
    const tabId = normalizeTabId(entry.tabId || '');
    const key = entry.sharedScope ? `shared:${entry.sharedScope}` : tabId;
    if(entry.sharedScope && !sharedScopes.has(key)) throw new Error('Shared history scope is not registered.');
    const bucket = getHistoryBucket(key, true);
    const owners = entry.sharedScope ? sharedScopes.get(key).owners() : [tabId];
    const affected = new Set([bucket, ...owners.flatMap(historyBucketsForTab)]);
    // A new data branch invalidates redo for every owner. Independent graph
    // edits remain in each tab's own chronological history.
    const discarded = [];
    affected.forEach(item => { discarded.push(...item.stack.splice(item.pointer + 1)); });
    entry.sequence = ++historySequence;
    bucket.stack.push(entry);
    bucket.pointer = bucket.stack.length - 1;
    bucket.updatedAt = Date.now();
    if(STACK_LIMIT > 0 && bucket.stack.length > STACK_LIMIT){
      const removeCount = bucket.stack.length - STACK_LIMIT;
      discarded.push(...bucket.stack.splice(0, removeCount));
      bucket.pointer = Math.max(-1, bucket.pointer - removeCount);
    }
    undoDebug('Debug: undo stack record', {
      label: entry.label,
      scope: entry.scope || null,
      tabId: tabId || null,
      length: bucket.stack.length,
      pointer: bucket.pointer
    });
    const notify = () => {
      releaseEntries(discarded);
      notifyChange('record', { tabId });
    };
    if(deferNotification) deferNotification(notify);
    else notify();
    return true;
  }

  function markSessionMutationForEntry(entry){
    if(!entry || entry.sessionCommit !== true){
      return;
    }
    const session = resolveSession();
    if(!session){
      return;
    }
    const reason = String(entry.sessionReason || entry.label || 'undo-state-change').trim() || 'undo-state-change';
    const affectsPayload = entry.affectsPayload !== false;
    try{
      if(entry.tabId && typeof session.markTabUserModified === 'function'){
        session.markTabUserModified(entry.tabId, reason, {
          origin: 'user',
          source: 'undo-manager',
          affectsPayload
        });
        return;
      }
      if(typeof session.markActiveTabUserModified === 'function'){
        session.markActiveTabUserModified(reason, {
          origin: 'user',
          source: 'undo-manager',
          affectsPayload
        });
      }
    }catch(err){
      console.error('Shared.undoManager session mutation mark error', err);
    }
  }

  function normalizeUndoEntry(input, mode){
    if(!input){
      return null;
    }
    if(mode === 'state-change'){
      const apply = typeof input.apply === 'function' ? input.apply : null;
      if(!apply){
        return null;
      }
      const equals = typeof input.equals === 'function' ? input.equals : ((a, b) => a === b);
      const before = input.from;
      const after = input.to;
      if(equals(before, after)){
        return null;
      }
      const element = input.element || input.target || null;
      const tabId = normalizeTabId(input.tabId || resolveElementTabId(element) || resolveActiveTabId());
      return {
        label: input.label || (element ? `state:${describeElement(element)}` : 'state-change'),
        scope: input.scope || (element ? inferScope(element) : null),
        tabId,
        sourceHistory: input.sourceHistory === true,
        sessionCommit: input.sessionCommit !== false,
        sessionReason: input.sessionReason || input.label || null,
        affectsPayload: input.affectsPayload !== false,
        undo: () => apply(before, 'undo'),
        redo: () => apply(after, 'redo')
      };
    }
    if(typeof input.undo !== 'function'){
      return null;
    }
    const tabId = normalizeTabId(resolveEntryTabId(input) || resolveActiveTabId());
    return {
      label: input.label || 'action',
      sharedScope: input.sharedScope || null,
      sourceComposition: input.sourceComposition || null,
      sourceStructureHistory: input.sourceStructureHistory || null,
      prepareSourceRebase: input.prepareSourceRebase || null,
      async: input.async === true,
      onDiscard: typeof input.onDiscard === 'function' ? input.onDiscard : undefined,
      ownerIds: Array.isArray(input.ownerIds) ? input.ownerIds.map(normalizeTabId) : [],
      sourceHistory: input.sourceHistory === true,
      scope: input.scope || null,
      tabId,
      sessionCommit: input.sessionCommit === true,
      sessionReason: input.sessionReason || input.label || null,
      affectsPayload: input.affectsPayload !== false,
      undo: input.undo,
      redo: typeof input.redo === 'function' ? input.redo : undefined
    };
  }

  function getMatchingTransaction(entry){
    if(!transactionStack.length){
      return null;
    }
    for(let i = transactionStack.length - 1; i >= 0; i -= 1){
      const tx = transactionStack[i];
      if(tx.closed){
        continue;
      }
      if(normalizeTabId(tx.tabId) === normalizeTabId(entry.tabId)){
        return tx;
      }
    }
    return null;
  }

  function recordAction(entry, options){
    if(!entry || typeof entry.undo !== 'function'){
      return false;
    }
    const tx = entry.sharedScope ? null : getMatchingTransaction(entry);
    // Asynchronous owner transactions must be standalone; the existing
    // synchronous compound entry contract cannot await a child operation.
    if((entry.async || entry.onDiscard) && tx) throw new Error('Async/resource history cannot join a synchronous transaction.');
    if(tx){
      tx.entries.push(entry);
      markSessionMutationForEntry(entry);
      undoDebug('Debug: undo transaction buffered entry', {
        transactionId: tx.id,
        tabId: tx.tabId || null,
        label: entry.label,
        bufferedEntries: tx.entries.length
      });
      return true;
    }
    const recorded = pushEntryToBucket(entry, options);
    if(recorded){
      markSessionMutationForEntry(entry);
    }
    return recorded;
  }

  function flushPendingTransactions(reason, meta = {}){
    let flushed = false;
    let pass = 0;
    let passFlushed = false;
    do{
      pass += 1;
      passFlushed = false;
      const sources = Array.from(pendingTransactionSources);
      for(let i = 0; i < sources.length; i += 1){
        const source = sources[i];
        const flush = typeof source === 'function'
          ? source
          : (typeof source?.flushPendingTransactions === 'function' ? source.flushPendingTransactions.bind(source) : null);
        if(typeof flush !== 'function'){
          pendingTransactionSources.delete(source);
          continue;
        }
        try{
          const sourceFlushed = flush(reason || 'flush', meta || {}) === true;
          flushed = sourceFlushed || flushed;
          passFlushed = sourceFlushed || passFlushed;
        }catch(err){
          console.error('Shared.undoManager pending transaction flush error', err);
        }
      }
    }while(passFlushed && pass < 4);
    if(flushed){
      undoDebug('Debug: undo pending transactions flushed', {
        reason: reason || 'flush',
        tabId: normalizeTabId(meta?.tabId || '') || null,
        sourceCount: pendingTransactionSources.size,
        passes: pass
      });
    }
    return flushed;
  }

  function buildTransactionEntry(tx){
    if(!tx || !Array.isArray(tx.entries) || !tx.entries.length){
      return null;
    }
    if(tx.entries.length === 1){
      const single = tx.entries[0];
      return {
        label: tx.label || single.label || 'transaction',
        scope: tx.scope || single.scope || null,
        tabId: tx.tabId || single.tabId || '',
        sourceHistory: single.sourceHistory === true,
        undo: single.undo,
        redo: typeof single.redo === 'function' ? single.redo : undefined
      };
    }
    const entries = tx.entries.slice();
    return {
      label: tx.label || 'transaction',
      scope: tx.scope || null,
      tabId: tx.tabId || '',
      sourceHistory: entries.some(entry => entry.sourceHistory === true),
      undo: () => {
        for(let i = entries.length - 1; i >= 0; i -= 1){
          const entry = entries[i];
          const result = entry.undo();
          if(result === false){
            return false;
          }
        }
        return true;
      },
      redo: () => {
        for(let i = 0; i < entries.length; i += 1){
          const entry = entries[i];
          if(typeof entry.redo === 'function'){
            const result = entry.redo();
            if(result === false){
              return false;
            }
          }else if(typeof entry.undo === 'function'){
            const fallback = entry.undo();
            if(fallback === false){
              return false;
            }
          }
        }
        return true;
      }
    };
  }

  undoNamespace.record = function record(entry, options){
    return recordAction(normalizeUndoEntry(entry, 'action'),options);
  };

  // Compose two already accepted source endpoints, never two replay callbacks.
  // The cut must still be the current shared command for every affected owner.
  undoNamespace.replaceCurrentSharedSource = function replaceCurrentSharedSource(token, input){
    const entry = normalizeUndoEntry(input, 'action');
    if(!token || !entry?.sharedScope || entry.async || entry.onDiscard || pendingReplay) return false;
    const key = `shared:${entry.sharedScope}`;
    const bucket = histories.get(key);
    const previous = bucket?.stack[bucket.pointer];
    const owners = sharedScopes.get(key)?.owners();
    if(!owners?.length || previous?.sourceComposition !== token || previous.tabId !== entry.tabId
      || owners.some(id => selectHistoryEntry(id,'undo')?.entry !== previous
        || !!getMatchingTransaction({tabId:id})
        || historyBucketsForTab(id).some(item => item.pointer !== item.stack.length-1))) return false;
    entry.sequence = ++historySequence;
    bucket.stack[bucket.pointer] = entry;
    bucket.updatedAt = Date.now();
    notifyChange('record', { tabId:entry.tabId });
    return true;
  };

  undoNamespace.recordStateChange = function recordStateChange(opts){
    return recordAction(normalizeUndoEntry(opts, 'state-change'));
  };

  undoNamespace.beginTransaction = function beginTransaction(options = {}){
    const tx = {
      id: `undo-tx-${++transactionSequence}`,
      label: options.label || 'transaction',
      scope: options.scope || null,
      tabId: normalizeTabId(resolveRequestedTabId(options, { allowGlobal: true })),
      entries: [],
      closed: false,
      createdAt: Date.now()
    };
    transactionStack.push(tx);
    undoDebug('Debug: undo transaction opened', {
      transactionId: tx.id,
      tabId: tx.tabId || null,
      label: tx.label
    });
    return tx.id;
  };

  undoNamespace.commitTransaction = function commitTransaction(transactionId, options = {}){
    if(!transactionStack.length){
      return false;
    }
    let index = -1;
    if(transactionId){
      index = transactionStack.findIndex(tx => tx.id === transactionId);
    }else{
      index = transactionStack.length - 1;
    }
    if(index < 0){
      return false;
    }
    const [tx] = transactionStack.splice(index, 1);
    tx.closed = true;
    if(options.label){
      tx.label = options.label;
    }
    const entry = buildTransactionEntry(tx);
    if(!entry){
      undoDebug('Debug: undo transaction commit skipped (empty)', {
        transactionId: tx.id,
        tabId: tx.tabId || null
      });
      return false;
    }
    undoDebug('Debug: undo transaction committed', {
      transactionId: tx.id,
      tabId: tx.tabId || null,
      entryCount: tx.entries.length,
      label: entry.label
    });
    return pushEntryToBucket(entry);
  };

  undoNamespace.rollbackTransaction = function rollbackTransaction(transactionId){
    if(!transactionStack.length){
      return false;
    }
    let index = -1;
    if(transactionId){
      index = transactionStack.findIndex(tx => tx.id === transactionId);
    }else{
      index = transactionStack.length - 1;
    }
    if(index < 0){
      return false;
    }
    const [tx] = transactionStack.splice(index, 1);
    tx.closed = true;
    undoDebug('Debug: undo transaction rolled back', {
      transactionId: tx.id,
      tabId: tx.tabId || null,
      discardedEntries: tx.entries.length
    });
    return true;
  };

  undoNamespace.registerPendingTransactionSource = function registerPendingTransactionSource(source){
    if(!source){
      return function noop(){};
    }
    const flush = typeof source === 'function'
      ? source
      : (typeof source.flushPendingTransactions === 'function' ? source.flushPendingTransactions : null);
    if(typeof flush !== 'function'){
      return function noop(){};
    }
    pendingTransactionSources.add(source);
    return function unregisterPendingTransactionSource(){
      pendingTransactionSources.delete(source);
    };
  };

  undoNamespace.flushPendingTransactions = function(reason, meta){
    return flushPendingTransactions(reason, meta || {});
  };

  function performUndoCommand(command, options = {}){
    const normalized = String(command || '').trim().toLowerCase();
    if(normalized === 'undo'){
      return undoNamespace.undo(options);
    }
    if(normalized === 'redo'){
      return undoNamespace.redo(options);
    }
    return false;
  }

  function performHistoryCommand(command, options = {}){
    const normalized = String(command || '').trim().toLowerCase();
    if(normalized !== 'undo' && normalized !== 'redo'){
      return false;
    }
    if(pendingReplay) return true; // Consume repeated UI shortcuts while a replay is reserved.
    const target = options?.target || null;
    const tabId = normalizeTabId(options?.tabId || resolveElementTabId(target) || resolveActiveTabId() || '');
    if(options.preferBridge !== false){
      const undoBridge = findUndoKeydownBridge(target);
      if(undoBridge){
        try{
          const bridgeEvent = {
            key: normalized === 'redo' ? 'y' : 'z',
            ctrlKey: true,
            metaKey: false,
            altKey: false,
            shiftKey: normalized === 'redo' && options?.redoUsesShiftZ === true,
            target,
            defaultPrevented: false,
            preventDefault(){ this.defaultPrevented = true; },
            stopPropagation(){},
            stopImmediatePropagation(){}
          };
          const bridgeResult = undoBridge(bridgeEvent);
          if(bridgeResult === 'native'){
            undoDebug('Debug: undo command delegated to native editor history', {
              command: normalized,
              tabId: tabId || null,
              targetTag: target?.tagName || null
            });
            return false;
          }
          const bridged = bridgeResult === true;
          if(bridged){
            undoDebug('Debug: undo command handled by bridge', {
              command: normalized,
              tabId: tabId || null,
              targetTag: target?.tagName || null
            });
            return true;
          }
        }catch(err){
          console.error('Shared.undoManager performHistoryCommand bridge error', err);
        }
      }
    }
    return performUndoCommand(normalized, {
      ...options,
      tabId,
      target
    });
  }

  undoNamespace.performCommand = function performCommand(command, options = {}){
    return performHistoryCommand(command, options || {});
  };

  // Apply only leaves changed by the compiler. Historical values outside
  // that change (including other properties of a styled dataset) have no
  // authority over the current owner.
  function sameOwnerFields(a,b){
    if(Object.is(a,b)) return true;
    if(a instanceof Map || b instanceof Map){
      return a instanceof Map && b instanceof Map && a.size === b.size
        && [...a].every(([key,value])=>b.has(key) && sameOwnerFields(value,b.get(key)));
    }
    if(!a || !b || typeof a !== 'object' || typeof b !== 'object'
      || Array.isArray(a) !== Array.isArray(b)) return false;
    if(Array.isArray(a)){
      // Canonical arrays are sequences, not bags of runtime properties.
      // Compare every authored index, including sparse-array presence;
      // matrix acceleration metadata is not part of an archived endpoint.
      if(a.length!==b.length) return false;
      for(let index=0;index<a.length;index++){
        if(Object.hasOwn(a,index)!==Object.hasOwn(b,index)||!sameOwnerFields(a[index],b[index])) return false;
      }
      return true;
    }
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length
      && keys.every(key => Object.hasOwn(b,key) && sameOwnerFields(a[key],b[key]));
  }

  function replayAppearanceChange(current, from, to, accepted){
    // When recording, the compiler defines ownership; the accepted value
    // defines representation (including absent fields). Replay uses to itself.
    if(arguments.length === 3) accepted = to;
    if(sameOwnerFields(from,to)) return current;
    if(from instanceof Map || to instanceof Map){
      const entries = new Map(current instanceof Map ? current : []);
      const keys = new Set([...(from instanceof Map ? from.keys() : []), ...(to instanceof Map ? to.keys() : [])]);
      for(const key of keys){
        const value = replayAppearanceChange(entries.get(key), from?.get(key), to?.get(key), accepted?.get(key));
        if(value === undefined) entries.delete(key);
        else entries.set(key,value);
      }
      return entries.size || accepted !== undefined ? entries : undefined;
    }
    const container = value => value !== null && typeof value === 'object';
    if((container(from) || from === undefined) && (container(to) || to === undefined)
      && (from === undefined || to === undefined || Array.isArray(from) === Array.isArray(to))){
      const array = Array.isArray(from) || Array.isArray(to);
      const base = container(current) && Array.isArray(current) === array ? current : (array ? [] : {});
      const keys = new Set([...Object.keys(from || {}), ...Object.keys(to || {})]);
      const entries = new Map(Object.entries(base));
      for(const key of keys){
        const value = replayAppearanceChange(entries.get(key), from?.[key], to?.[key], accepted?.[key]);
        if(value === undefined) entries.delete(key);
        else entries.set(key, value);
      }
      if(!entries.size && accepted === undefined) return undefined;
      return array ? Object.assign([], Object.fromEntries(entries)) : Object.fromEntries(entries);
    }
    return cloneValue(accepted);
  }

  function appearanceSnapshot(payload){
    return { config: cloneValue(payload.config || {}), style: cloneValue(payload.style) };
  }

  // Source history and presentation history can advance independently on
  // linked tabs. Rebase both ends of a presentation change through the same
  // physical-column planner used by the source transaction, never by label.
  function rebaseAppearanceHistory(tab, original, snapshot, current){
    const { record, binding, payload } = original;
    if(!record || !current || record.id !== current.id) return null;
    const api = Shared.linkedDatasets;
    const columnChange = api.sourceAxisChanged(record, current, 'column');
    const summary = api.isSummaryProjection(binding?.projection);
    const rowChange = summary && api.sourceAxisChanged(record, current, 'row');
    const source = { ...payload, ...snapshot };
    let roleChange = null;
    if(!summary && tab.type === 'box'){
      const currentPayload=tab.payload;
      const from=api.describeGroupedSourceRoles(source,record);
      const to=api.describeGroupedSourceRoles(currentPayload,current);
      if(from || to){
        if(!from || !to) return null;
        if(from.span!==to.span || from.count!==to.count){
          roleChange={from,to,before:record,after:current};
        }
      }
    }
    if(!columnChange && !rowChange && !roleChange) return snapshot;
    const component = global.Components?.[tab.type];
    if(typeof component?.planLinkedColumnTransform !== 'function') return null;
    if(summary){
      const layouts = api.describeSummaryAxisOwners([tab], current, columnChange ? 'dataset' : 'condition');
      const groups = layouts?.get(tab.id)?.groups.map(group => group.id);
      if(!groups) return null;
      const projected = api.projectSummaryAxes(source, binding, record, current, new Map(), groups);
      if(!projected) return null;
      const planned = component.planLinkedColumnTransform(source, projected.transform,
        projected.payload.data, projected.transform.exclusions(source.exclusions), projected);
      return planned && appearanceSnapshot(planned);
    }
    if(binding?.projection || binding?.computed) return null;
    const transform = api.columnIdentityTransform(record.columnIds, current.columnIds);
    const planned = component.planLinkedColumnTransform({ ...source, data: record.cells }, transform,
      current.cells, transform.exclusions(source.exclusions),null,roleChange);
    return planned && appearanceSnapshot(planned);
  }



  function capturePresentationOwner(tab){
    const session = resolveSession(), document = session?.workspaceState;
    if(!document?.tabs?.includes(tab)) return null;
    const datasetId = tab.datasetId || null;
    const datasetRevision = datasetId ? session.linkedDatasetStore?.get(datasetId)?.revision : null;
    if(datasetId && !Number.isSafeInteger(datasetRevision)) return null;
    return {
      tab, session, document, tabs: document.tabs, generation: document.documentGeneration,
      type: tab.type, payload: tab.payload, layout: tab.layoutState, revision: presentationWorkRevision(tab),
      datasetId, datasetRevision
    };
  }

  // A visibility-only preference edit advances save coverage without retiring
  // pending presentation work. Real data and layout edits still retire it.
  function presentationWorkRevision(tab){
    const session = resolveSession();
    return typeof session?.getComponentWorkRevision === 'function'
      ? session.getComponentWorkRevision(tab)
      : (Number(tab?.userRevision) || 0);
  }

  function isPresentationOwnerCurrent(receipt){
    if(!receipt) return false;
    const {tab, session, document, tabs, datasetId, datasetRevision} = receipt;
    return resolveSession() === session && session.workspaceState === document
      && document.tabs === tabs && tabs.includes(tab)
      && document.documentGeneration === receipt.generation && tab.type === receipt.type
      && tab.payload === receipt.payload && tab.layoutState === receipt.layout
      && presentationWorkRevision(tab) === receipt.revision && !tab.linkedDatasetProjectionPending
      && (tab.datasetId || null) === datasetId
      && (!datasetId || session.linkedDatasetStore.get(datasetId)?.revision === datasetRevision);
  }

  // Project presentation provisionally under the existing owner restore
  // transaction. Durable state and history change only after acceptance.
  async function commitPresentation(tab, payload, layout, options = {}){
    const receipt = options.receipt || capturePresentationOwner(tab);
    if(receipt?.tab !== tab) return false;
    const {session} = receipt;
    const active = resolveActiveTab() === tab;
    const controls = global.Main.domControls;
    const token = controls.getActivationSequence?.();
    const ownerActive = () => resolveActiveTab() === tab && controls.isActivationCurrent?.(token) !== false;
    const ownerCurrent = () => isPresentationOwnerCurrent(receipt) && (!active || ownerActive());
    const isCurrent = () => ownerCurrent() && options.isCurrent?.() !== false;
    const payloadChanged = payload !== undefined
      && serializeComparable(payload) !== serializeComparable(receipt.payload);
    const layoutChanged = layout !== undefined
      && serializeComparable(layout) !== serializeComparable(receipt.layout);
    const sizingChanged = payloadChanged
      && serializeComparable(payload?.meta?.graphSizing) !== serializeComparable(receipt.payload?.meta?.graphSizing);
    const reason = options.reason || 'presentation-change';
    const workspace = global.Main?.components?.registry?.[tab.type];
    const meta = {
      tab, tabId: tab.id, type: tab.type, reason, styleOnly: true,
      skipDataLoad: true, viewOnly: true, skipDraw: true, skipSchedule: true,
      canCommit: isCurrent, workspaceActivationToken: token,
      sessionGeneration: Shared.workspaceTabs?.getSessionRecord?.(tab, tab.type)?.generation || 0,
      skipPayloadSizing: layoutChanged || !sizingChanged
    };
    const fontState=Shared.workspaceTabs;
    const fontsChanged=payloadChanged && fontState?.readPayloadFontStyles
      && !sameOwnerFields(fontState.readPayloadFontStyles(tab,receipt.payload),fontState.readPayloadFontStyles(tab,payload));
    const projectAcceptedOwner=fontsChanged ? ()=>{
      fontState.projectAcceptedFontStyles(tab,fontState.readPayloadFontStyles(tab,tab.payload));
    } : undefined;
    const commit = () => payloadChanged
      ? session.commitTabPayload(tab, payload, {
        reason, origin: 'user', installAcceptedOwner:options.installAcceptedOwner,projectAcceptedOwner,
        ...(layoutChanged ? {presentationLayout:layout} : {})
      }) === true
      : session.commitTabLayout(tab, layout, {reason,installAcceptedOwner:options.installAcceptedOwner}) === true;
    if(!isCurrent()) return false;
    if(!payloadChanged && !layoutChanged){
      options.installAcceptedOwner?.();
      return true;
    }
    if(!active){
      if(!commit()) return false;
      global.Main?.previews?.syncTabPreviewIndicator?.(tab);
      return true;
    }
    if(!workspace || tab.activationError) return false;
    const end = Shared.componentLifecycle.beginRestoreTransaction(tab.type, {
      ...meta, passiveControls: true, suppressDraw: true
    });
    let payloadAttempted = false, layoutAttempted = false, accepted = false;
    const applyLayout = (value, projectionMeta) => workspace.applyLayoutState(cloneValue(value), {
      ...projectionMeta, resetStyles: true, resetDataset: true
    });
    try{
      if(payloadChanged){
        payloadAttempted = true;
        const result = controls.applyWorkspacePayload(workspace, cloneValue(payload), meta);
        if((result?.then ? await result : result) === false || !isCurrent()) return false;
      }
      if(layoutChanged){
        layoutAttempted = true;
        const result = applyLayout(layout, meta);
        if((result?.then ? await result : result) === false || !isCurrent()) return false;
      }
      accepted = commit();
    }catch(error){
      console.error('Presentation projection failed', error);
    }finally{
      try{
        if(!accepted && ownerCurrent()){
          // A refused second stage must not leave the first stage installed.
          // Reproject only the pre-edit presentation of this still-current owner.
          const rollbackMeta = {...meta, reason: reason + ':rollback', skipPayloadSizing: true, canCommit: ownerCurrent};
          if(payloadAttempted){
            const result = controls.applyWorkspacePayload(workspace, cloneValue(receipt.payload), rollbackMeta);
            if((result?.then ? await result : result) === false) console.error('Presentation rollback refused payload');
          }
          if(ownerCurrent() && (layoutAttempted || sizingChanged)){
            const result = applyLayout(receipt.layout, rollbackMeta);
            if((result?.then ? await result : result) === false) console.error('Presentation rollback refused layout');
          }
        }
      }finally{
        end({reason});
      }
    }
    // Rendering follows the accepted canonical edit; it is not history authority.
    if(accepted && ownerActive()){
      try{
        const result = workspace.draw?.({
          tab, tabId: tab.id, type: tab.type, reason, sessionGeneration: meta.sessionGeneration,
          viewOnly: true, renderImpact: layoutChanged || sizingChanged ? 'layout' : 'paint'
        });
        result?.catch?.(error => console.error('Presentation redraw failed', error));
      }catch(error){
        console.error('Presentation redraw failed', error);
      }
    }
    if(accepted) global.Main?.previews?.syncTabPreviewIndicator?.(tab);
    return accepted;
  }

  // History endpoints contain presentation only. The original source witness
  // is retained solely to rebase series identities, never to restore data.
  function presentationEndpoint(payload, layout){
    return {
      appearance: payload ? appearanceSnapshot(payload) : undefined,
      sizing: payload ? cloneValue(payload.meta?.graphSizing) : undefined,
      layout: cloneValue(layout)
    };
  }

  function recordPresentationChange({tab, beforePayload, afterPayload, beforeLayout, afterLayout, label, undoReason, redoReason, sourceHistory=false, apply, deferNotification}){
    const session = resolveSession();
    if(!session?.workspaceState?.tabs?.includes(tab)) return false;
    let from = presentationEndpoint(beforePayload, beforeLayout);
    const planned = presentationEndpoint(afterPayload, afterLayout);
    const actual = presentationEndpoint(afterPayload ? tab.payload : undefined, afterLayout);
    let to = replayAppearanceChange(from, from, planned, actual);
    if(serializeComparable(from) === serializeComparable(to)) return false;
    const sourceId = tab.datasetId || null;
    const retired = new WeakMap();
    // Transport the command through the actual accepted structural planner.
    // Detached variants are keyed by that source command, not by an endpoint
    // layout that could have been reached through an unrelated transition.
    const prepareSourceRebase = (history, current, project) => {
      if(!from.appearance && !to.appearance) return ()=>{};
      if(sourceId !== tab.datasetId) return ()=>{};
      const saved = retired.get(history);
      const base = history.columns.get(tab.id);
      const endpoint = (start,end,variant,other) => {
        const appearance = replayAppearanceChange(appearanceSnapshot(current),start.appearance,end.appearance);
        const detached = saved ? replayAppearanceChange(base,other,variant) : base;
        const result = project({...current,...appearance},detached);
        return result && {appearance:appearanceSnapshot(result.payload),detached:result.detached};
      };
      const first = endpoint(to,from,saved?.from,saved?.to);
      const last = endpoint(from,to,saved?.to,saved?.from);
      if(!first || !last) return null;
      return ()=>{
        from = {...from,appearance:first.appearance};
        to = {...to,appearance:last.appearance};
        retired.set(history,{from:first.detached,to:last.detached});
      };
    };
    const replay = (start, end, reason, context = {isCurrent:()=>true}) => {
      const refused = apply ? BLOCKED : false;
      if(!session.workspaceState.tabs.includes(tab) || !context.isCurrent()) return refused;
      if(tab.linkedDatasetProjectionPending){
        if(resolveActiveTab() === tab) return refused;
        session.projectLinkedDatasetTab(tab);
      }
      let payload;
      if(start.appearance || end.appearance){
        const first = start.appearance, last = end.appearance;
        if(sourceId !== (tab.datasetId || null)) return refused;
        payload = {...tab.payload, config: replayAppearanceChange(tab.payload.config, first.config, last.config)};
        if(first.style !== undefined || last.style !== undefined){
          const style = replayAppearanceChange(tab.payload.style, first.style, last.style);
          if(style === undefined) delete payload.style;
          else payload.style = style;
        }
        if(serializeComparable(start.sizing) !== serializeComparable(end.sizing)){
          payload.meta = {...payload.meta};
          const sizing = replayAppearanceChange(payload.meta.graphSizing, start.sizing, end.sizing);
          if(sizing === undefined) delete payload.meta.graphSizing;
          else payload.meta.graphSizing = sizing;
        }
      }
      const layout = serializeComparable(start.layout) !== serializeComparable(end.layout)
        ? replayAppearanceChange(tab.layoutState, start.layout, end.layout)
        : undefined;
      const detachedEdits = [];
      for(const entry of histories.get(`shared:${sourceId}`)?.stack || []){
        const history = entry.sourceStructureHistory;
        const saved = history && retired.get(history);
        if(!saved) continue;
        const current = history.columns.get(tab.id);
        const next = replayAppearanceChange(current,
          start === from ? saved.from : saved.to, end === from ? saved.from : saved.to);
        if(!sameOwnerFields(current,next)) detachedEdits.push([history,next]);
      }
      const options = {reason, isCurrent: context.isCurrent,
        installAcceptedOwner:detachedEdits.length ? ()=>{
          for(const [history,next] of detachedEdits) history.columns.set(tab.id,next);
        } : undefined};
      if(apply){
        if(sameOwnerFields(payload,tab.payload) && layout === undefined){
          options.installAcceptedOwner?.();
          return true;
        }
        return apply(payload,layout,options) === true ? true : BLOCKED;
      }
      return commitPresentation(tab, payload, layout, options);
    };
    return recordAction(normalizeUndoEntry({
      tabId: tab.id, scope: tab.type, label, async: !apply, sourceHistory,prepareSourceRebase,
      undo: context => replay(to, from, undoReason || 'undo-presentation', context),
      redo: context => replay(from, to, redoReason || 'redo-presentation', context)
    }, 'action'), {deferNotification});
  }

  // Small synchronous owner edits share presentation ownership and leaf
  // replay, without the full payload/layout restore needed by Match Styles.
  // Selectors contain only canonical payload fields owned by this edit.
  // Prepare from the admitted owner, install history and project on acceptance,
  // then notify observers of the completed command.
  function commitOwnedConfigFields({tab, isLive, label, scope, reason,
    read, next, selectConfig, configChange, selectStyle, styleChange, captureInitialPayload, project, afterCommit,
    selectMeta, metaChange, selectStats, statsChange, selectAnalysis, analysisChange,
    prepareCommit, scientificSettings=false, sourceHistory=false,
    rebaseLinkedAppearance=false, history=true, xyPredictionPreferences=false, xyOverlayPreferences=false}){
    if(!isLive() || resolveActiveTab() !== tab) return false;
    const receipt = capturePresentationOwner(tab);
    if(!isPresentationOwnerCurrent(receipt)) return false;
    const before = cloneValue(read());
    const after = cloneValue(next);
    // Field-local endpoints are plain records. Leaf replay can insert a new
    // optional field after an existing one; insertion order is not authority.
    const equal = sameOwnerFields;
    if(equal(before,after)) return false;
    const baseline = receipt.payload ?? captureInitialPayload?.();
    if(baseline?.type !== tab.type || !baseline.config || !isPresentationOwnerCurrent(receipt)
      || !isLive() || !equal(read(),before)) return false;
    const fields = [['config',selectConfig,configChange],
      ...(selectStyle?[['style',selectStyle,styleChange]]:[]),
      ...(selectMeta?[['meta',selectMeta,metaChange]]:[]),
      ...(selectStats?[['stats',selectStats,statsChange]]:[]),
      ...(selectAnalysis?[['analysis',selectAnalysis,analysisChange]]:[])];
    const from = {state:before,...Object.fromEntries(fields.map(([key,select])=>
      [key,cloneValue(select(baseline[key]||{}))]))};
    const to = {state:after,...Object.fromEntries(fields.map(([key,,change])=>
      [key,cloneValue(change)]))};
    if(fields.every(([key])=>equal(from[key],to[key]))) return false;

    const matchesEndpoint = (payload,endpoint) => fields.every(([key,select])=>
      equal(select(payload[key]||{}),endpoint[key]));

    const recordHistory = (candidate, deferNotification) => {
      if(rebaseLinkedAppearance && receipt.datasetId){
        return recordPresentationChange({
          tab, beforePayload: baseline, afterPayload: candidate, label,
          undoReason: 'undo-' + reason, redoReason: 'redo-' + reason,
          sourceHistory, deferNotification
        });
      }
      return recordAction(normalizeUndoEntry({
        tabId: tab.id, scope, label, from, to, sessionCommit: false, sourceHistory,
        apply(endpoint, phase){
          const current = capturePresentationOwner(tab);
          return apply(phase === 'undo' ? to : from, endpoint, current, current?.payload, phase);
        }
      }, 'state-change'), {deferNotification});
    };

    const apply = (expected, endpoint, ownerReceipt, payload, phase) => {
      if(!isLive() || !isPresentationOwnerCurrent(ownerReceipt)
        || payload?.type !== tab.type || !payload.config
        || !equal(read(),expected.state)
        || !matchesEndpoint(payload,expected)) return BLOCKED;
      const candidate = {...payload};
      for(const [key] of fields){
        const value = replayAppearanceChange(payload[key],expected[key],endpoint[key]);
        if(value===undefined) delete candidate[key];
        else candidate[key]=value;
      }
      if(!matchesEndpoint(candidate,endpoint)) return BLOCKED;
      const prepared = prepareCommit?.(candidate,cloneValue(endpoint.state),phase);
      if(prepareCommit && (!prepared || prepared.payload?.type !== tab.type
        || !matchesEndpoint(prepared.payload,endpoint)
        || prepared.isCurrent?.() === false || !isPresentationOwnerCurrent(ownerReceipt))) return BLOCKED;
      // The canonical commit is the acceptance authority. In particular,
      // false is not success, and no runtime or history change follows refusal.
      let recorded = phase !== 'commit' || !history;
      let notifyHistory;
      const projectAcceptedOwner = () => {
        if(phase === 'commit' && history){
          // Install the pointer before any projection or document observer
          // samples the accepted fields. History listeners and disposal of
          // discarded redo resources wait until projection has completed.
          recorded = recordHistory(candidate, notify => { notifyHistory = notify; });
        }
        project(cloneValue(endpoint.state),phase,prepared);
        Shared.workspaceTabs.captureRuntimeState(tab,tab.type,global.Main.components.registry[tab.type],{
          reason,source:'owner-session-write-through'
        });
      };
      if(ownerReceipt.session.commitTabPayload(tab,prepared?.payload || candidate,{
        reason,origin:'user',installAcceptedOwner:prepared?.install,projectAcceptedOwner,scientificSettings,
        xyPredictionPreferences,xyOverlayPreferences,renderEquivalent:prepared?.renderEquivalent===true
      }) !== true) return BLOCKED;
      notifyHistory?.();
      prepared?.notify?.();
      afterCommit?.(phase);
      return recorded ? true : BLOCKED;
    };
    return apply(from,to,receipt,baseline,'commit') === true;
  }

  undoNamespace.presentation = Object.freeze({
    snapshot: appearanceSnapshot, rebase: rebaseAppearanceHistory,
    replayFields: replayAppearanceChange, sameFields: sameOwnerFields, commit: commitPresentation,
    captureOwner: capturePresentationOwner, current: isPresentationOwnerCurrent,
    record: recordPresentationChange,
    prepareSourceRebase(tab,history,payload,project){
      const prepared = [];
      for(const entry of getHistoryBucket(tab.id,false)?.stack || []){
        if(!entry.prepareSourceRebase) continue;
        const install = entry.prepareSourceRebase(history,payload,project);
        if(!install) return null;
        prepared.push(install);
      }
      return ()=>prepared.forEach(install=>install());
    },
    commitOwnedConfigFields
  });

  // Unlike synchronous edits, an owner lifecycle operation may await a
  // component load or activation. Reserve its exact history entry without
  // publishing a pointer change. The callback owns its rollback and must use
  // isCurrent() at every asynchronous publication boundary.
  function replayAsyncEntry(selected, direction, tabId){
    const { bucket, entry } = selected;
    const pointer = bucket.pointer;
    const index = direction === 'undo' ? pointer : pointer + 1;
    const document = resolveSession()?.workspaceState;
    const tabs = document?.tabs;
    const generation = document?.documentGeneration;
    const sequence = historySequence;
    const token = {};
    const isCurrent = () => pendingReplay === token
      && resolveSession()?.workspaceState === document
      && document?.tabs === tabs && document?.documentGeneration === generation
      && histories.get(bucket.key) === bucket && bucket.pointer === pointer
      && bucket.stack[index] === entry && historySequence === sequence;
    pendingReplay = token;
    notifyChange('history-pending', { tabId });
    return (async () => {
      let committed = false;
      try{
        if(!isCurrent()) return false;
        const execute = direction === 'undo' ? entry.undo : (entry.redo || entry.undo);
        const result = await execute({ isCurrent, direction, tabId });
        if(result !== true || !isCurrent()) return false;
        bucket.pointer += direction === 'undo' ? -1 : 1;
        bucket.updatedAt = Date.now();
        committed = true;
        return true;
      }catch(error){
        console.error('Shared.undoManager asynchronous replay error', error);
        return false;
      }finally{
        if(pendingReplay === token){
          pendingReplay = null;
          notifyChange(committed ? direction : 'history-blocked', { tabId });
        }
      }
    })();
  }

  undoNamespace.undo = function undo(options = {}){
    if(pendingReplay) return false;
    const tabId = normalizeTabId(resolveRequestedTabId(options, { allowGlobal: false }));
    try{
      flushPendingTransactions('undo', { tabId });
    }catch(err){
      console.error('Shared.undoManager pending-undo-state flush error', err);
    }
    let selected = selectHistoryEntry(tabId, 'undo');
    if(!selected){
      undoDebug('Debug: undo stack empty on undo', { tabId: tabId || null });
      return false;
    }
    while(selected){
      const { bucket, entry } = selected;
      if(entry.async) return replayAsyncEntry(selected, 'undo', tabId);
      bucket.pointer -= 1;
      let result = true;
      try{
        undoDebug('Debug: undo executing', { label: entry.label, tabId: tabId || null, pointer: bucket.pointer });
        result = entry.undo();
      }catch(err){
        console.error('Shared.undoManager undo error', err);
        result = false;
      }
      if(result === BLOCKED){
        bucket.pointer += 1;
        return false;
      }
      if(result === false){
        undoDebug('Debug: undo entry reported failure and was skipped', { label: entry.label, tabId: tabId || null, pointer: bucket.pointer });
        selected = selectHistoryEntry(tabId, 'undo');
        continue;
      }
      bucket.updatedAt = Date.now();
      notifyChange('undo', { tabId, viewTabId: tabId });
      return true;
    }
    undoDebug('Debug: undo stack exhausted after skipping failed entries', { tabId: tabId || null });
    return false;
  };

  undoNamespace.redo = function redo(options = {}){
    if(pendingReplay) return false;
    const tabId = normalizeTabId(resolveRequestedTabId(options, { allowGlobal: false }));
    try{
      flushPendingTransactions('redo', { tabId });
    }catch(err){
      console.error('Shared.undoManager pending-redo-state flush error', err);
    }
    let selected = selectHistoryEntry(tabId, 'redo');
    if(!selected){
      undoDebug('Debug: undo stack empty on redo', { tabId: tabId || null });
      return false;
    }
    while(selected){
      const { bucket, entry } = selected;
      if(entry.async) return replayAsyncEntry(selected, 'redo', tabId);
      bucket.pointer += 1;
      let result = true;
      try{
        if(typeof entry.redo === 'function'){
          undoDebug('Debug: undo executing redo', { label: entry.label, tabId: tabId || null, pointer: bucket.pointer });
          result = entry.redo();
        }else if(typeof entry.undo === 'function'){
          undoDebug('Debug: undo fallback redo using undo()', { label: entry.label, tabId: tabId || null, pointer: bucket.pointer });
          result = entry.undo();
        }
      }catch(err){
        console.error('Shared.undoManager redo error', err);
        result = false;
      }
      if(result === BLOCKED){
        bucket.pointer -= 1;
        return false;
      }
      if(result === false){
        undoDebug('Debug: redo entry reported failure and was skipped', { label: entry.label, tabId: tabId || null, pointer: bucket.pointer });
        selected = selectHistoryEntry(tabId, 'redo');
        continue;
      }
      bucket.updatedAt = Date.now();
      notifyChange('redo', { tabId, viewTabId: tabId });
      return true;
    }
    undoDebug('Debug: redo stack exhausted after skipping failed entries', { tabId: tabId || null });
    return false;
  };

  function clearAllHistories(reason){
    pendingReplay = null;
    const entries = Array.from(histories.values()).flatMap(bucket => bucket.stack);
    histories.clear();
    releaseEntries(entries);
    transactionStack.length = 0;
    undoDebug('Debug: undo stack cleared (all tabs)', { reason: reason || 'clear-all' });
    notifyChange('clear-all', { tabId: '', viewTabId: resolveActiveTabId() || '' });
    return true;
  }

  undoNamespace.clearAll = function clearAll(options = {}){
    return clearAllHistories(options.reason || 'clear-all');
  };

  undoNamespace.clear = function clear(options = {}){
    const isObjectArg = typeof options === 'object' && options && !Array.isArray(options) && !('nodeType' in options) && !('id' in options);
    const explicitTabId = isObjectArg
      ? normalizeTabId(options.tabId || options.workspaceTabId || options.historyTabId || '')
      : normalizeTabId(typeof options === 'string' ? options : '');
    if(explicitTabId){
      return undoNamespace.clearTab(explicitTabId, options || {});
    }
    if(!isObjectArg && options){
      return undoNamespace.clearTab(options, {});
    }
    if(isObjectArg && options.all === false){
      const currentTabId = resolveActiveTabId();
      if(currentTabId){
        return undoNamespace.clearTab(currentTabId, options || {});
      }
    }
    return clearAllHistories(options.reason || 'clear');
  };

  // Explicit detachment starts a new source lifetime. Retire its old
  // topology and owner-local source commands, including whole atomic compound
  // commands. Shared data history still belongs to the remaining linked owners;
  // unrelated owner-local graph edits are not part of this retirement.
  undoNamespace.discardOwnerTopology = function discardOwnerTopology(tabId){
    const id = normalizeTabId(tabId);
    if(!id) return 0;
    const discarded = discardMatchingEntries(entry => entry.ownerIds?.includes(id)
      || (entry.tabId === id && entry.sourceHistory === true && !entry.sharedScope));
    if(discarded) notifyChange('discard-owner-topology', { tabId: id });
    return discarded;
  };

  undoNamespace.clearTab = function clearTab(tabLike, options = {}){
    const tabId = normalizeTabId(resolveRequestedTabId(tabLike || options, { allowGlobal: true }));
    const key = getHistoryKey(tabId);
    const entries = histories.get(key)?.stack || [];
    const existed = histories.delete(key);
    // Deliberate disposal invalidates commands naming the closed owner.
    const discarded = discardMatchingEntries(entry => entry.ownerIds?.includes(tabId));
    releaseEntries(entries);
    for(let i = transactionStack.length - 1; i >= 0; i -= 1){
      if(normalizeTabId(transactionStack[i]?.tabId || '') === tabId){
        transactionStack.splice(i, 1);
      }
    }
    if(existed || discarded){
      undoDebug('Debug: undo stack cleared for tab', { tabId: tabId || null, reason: options.reason || 'clear-tab' });
      notifyChange('clear-tab', { tabId, viewTabId: resolveActiveTabId() || tabId || '' });
    }
    return existed || discarded > 0;
  };

  undoNamespace.pruneMissingTabs = function pruneMissingTabs(){
    const tabs = resolveSession()?.workspaceState?.tabs;
    if(!Array.isArray(tabs)){
      return 0;
    }
    const validIds = new Set(tabs.map(tab => normalizeTabId(tab?.id)).filter(Boolean));
    for(const bucket of histories.values()){
      for(const entry of bucket.stack) for(const ownerId of entry.ownerIds || []) validIds.add(ownerId);
    }
    const discarded = [];
    let removed = 0;
    Array.from(histories.keys()).forEach(key => {
      if(key === GLOBAL_KEY){
        return;
      }
      const sharedScope = sharedScopes.get(key);
      if(sharedScope && sharedScope.owners().some(id => validIds.has(id))) return;
      if(!validIds.has(key)){
        discarded.push(...(histories.get(key)?.stack || []));
        histories.delete(key);
        removed += 1;
      }
    });
    releaseEntries(discarded);
    if(removed > 0){
      undoDebug('Debug: undo histories pruned', { removed, validCount: validIds.size });
      notifyChange('prune-missing-tabs', { viewTabId: resolveActiveTabId() || '' });
    }
    return removed;
  };

  function shouldTrackElement(el){
    if(!el || el.nodeType !== 1) return false;
    const tag = el.tagName;
    if(tag !== 'INPUT' && tag !== 'SELECT' && tag !== 'TEXTAREA') return false;
    if(el.type === 'file') return false;
    if(el.closest && el.closest('.handsontable')) return false;
    if(el.hasAttribute && el.hasAttribute('data-undo-ignore')) return false;
    return true;
  }

  function storeInitialState(el){
    if(!shouldTrackElement(el)) return;
    const state = readState(el);
    lastStates.set(el, state);
    undoDebug('Debug: undo stored initial state', { label: describeElement(el), state });
  }

  function onFocusIn(event){
    lastFocusedElement = event?.target || null;
    storeInitialState(event.target);
  }

  function recordElementStateChange(el, source){
    if(applying) return false;
    if(!shouldTrackElement(el)) return false;
    const prevState = lastStates.has(el) ? lastStates.get(el) : readState(el);
    const nextState = readState(el);
    if(statesEqual(prevState, nextState)){
      lastStates.set(el, nextState);
      return false;
    }
    const label = describeElement(el);
    const scope = inferScope(el);
    const tabId = resolveElementTabId(el) || resolveActiveTabId();
    const undoState = prevState;
    const redoState = nextState;
    const result = recordAction({
      label: `${source || 'input'}:${label}`,
      scope,
      tabId,
      undo: () => applyState(el, undoState, 'undo'),
      redo: () => applyState(el, redoState, 'redo')
    });
    lastStates.set(el, nextState);
    undoDebug('Debug: undo tracked element mutation', {
      label,
      source: source || 'input',
      scope: scope || null,
      tabId: tabId || null,
      recorded: result === true
    });
    return result === true;
  }

  function shouldTrackImmediateInput(el){
    if(!shouldTrackElement(el)) return false;
    if(el.tagName === 'TEXTAREA') return false;
    if(el.tagName === 'INPUT'){
      const type = String(el.type || '').toLowerCase();
      if(TEXT_INPUT_TYPES.has(type)) return false;
      if(type === 'checkbox' || type === 'radio' || type === 'file') return false;
    }
    return true;
  }

  function handleInput(event){
    if(applying) return;
    const el = event?.target;
    if(!shouldTrackImmediateInput(el)) return;
    if(event.__undoGenerated) return;
    recordElementStateChange(el, 'input');
  }

  function handleChange(event){
    if(applying) return;
    const el = event?.target;
    if(!shouldTrackElement(el)) return;
    if(event.__undoGenerated) return;
    recordElementStateChange(el, 'change');
  }

  function allowNativeUndo(target){
    if(!target) return true;
    if(target.isContentEditable) return true;
    if(target.tagName === 'TEXTAREA') return true;
    if(target.tagName === 'INPUT'){
      if(TEXT_INPUT_TYPES.has(target.type || '')) return true;
    }
    return false;
  }

  function resolveUndoBridgeTarget(target){
    if(!target){
      return null;
    }
    if(target.nodeType === 1){
      return target;
    }
    if(target.nodeType === 3){
      return target.parentElement || target.parentNode || null;
    }
    return null;
  }

  function findUndoKeydownBridge(target){
    let node = resolveUndoBridgeTarget(target);
    while(node && node !== global.document){
      if(typeof node.__undoManagerHandleKeydown === 'function'){
        return node.__undoManagerHandleKeydown;
      }
      node = node.parentElement || node.parentNode || null;
    }
    return null;
  }

  function handleKeydown(event){
    if(!event){
      return;
    }
    if(global.Main?.tabs?.isGraphInteractionAvailable?.(event.target) === false) return;
    if(handledKeyEvents.has(event)){
      return;
    }
    handledKeyEvents.add(event);
    const isModifier = event.ctrlKey || event.metaKey;
    if(!isModifier || event.altKey) return;
    const key = event.key ? event.key.toLowerCase() : '';
    undoDebug('Debug: undo keydown received', {
      key,
      ctrlKey: !!event.ctrlKey,
      metaKey: !!event.metaKey,
      shiftKey: !!event.shiftKey,
      defaultPrevented: !!event.defaultPrevented,
      targetTag: event?.target?.tagName || null,
      targetClass: event?.target?.className || null
    });
    if(key !== 'z' && key !== 'y'){
      if(event.defaultPrevented){
        undoDebug('Debug: undo keydown ignored (non-undo key, defaultPrevented)', { key });
        return;
      }
      return;
    }
    const commandOptions = {
      tabId: resolveElementTabId(event.target) || resolveActiveTabId() || '',
      target: event.target || null,
      preferBridge: true,
      redoUsesShiftZ: !!event.shiftKey
    };
    let handled = false;
    if(key === 'z'){
      handled = performHistoryCommand(event.shiftKey ? 'redo' : 'undo', commandOptions);
    }else if(key === 'y'){
      handled = performHistoryCommand('redo', commandOptions);
    }
    if(handled){
      const pointerSnapshot = getPointerSnapshot(commandOptions.tabId);
      undoDebug('Debug: undo keydown handled', {
        key,
        tabId: commandOptions.tabId || null,
        pointer: pointerSnapshot.pointer,
        stackLength: pointerSnapshot.stackLength
      });
      event.preventDefault();
    }else if(key === 'z' && allowNativeUndo(event.target)){
      undoDebug('Debug: native undo allowed to proceed');
    }else{
      const pointerSnapshot = getPointerSnapshot(commandOptions.tabId);
      undoDebug('Debug: undo keydown not handled by undo manager', {
        key,
        tabId: commandOptions.tabId || null,
        pointer: pointerSnapshot.pointer,
        stackLength: pointerSnapshot.stackLength
      });
    }
  }

  if(global.document){
    const doc = global.document;
    if(typeof global.addEventListener === 'function'){
      global.addEventListener('keydown', handleKeydown, true);
    }
    doc.addEventListener('focusin', onFocusIn, true);
    doc.addEventListener('input', handleInput, true);
    doc.addEventListener('change', handleChange, true);
    doc.addEventListener('keydown', handleKeydown, true);
    undoNamespace.__globalKeydownAttached = true;
    undoDebug('Debug: Shared.undoManager listeners attached');
  }

  undoNamespace.canUndo = function canUndo(options = {}){
    const tabId = normalizeTabId(resolveRequestedTabId(options, { allowGlobal: false }));
    if(tabId){
      return canUndoForTab(tabId);
    }
    return canUndoForTab('');
  };

  undoNamespace.canRedo = function canRedo(options = {}){
    const tabId = normalizeTabId(resolveRequestedTabId(options, { allowGlobal: false }));
    if(tabId){
      return canRedoForTab(tabId);
    }
    return canRedoForTab('');
  };

  undoNamespace.getActiveTabId = function getActiveHistoryTabId(){
    return resolveActiveTabId() || null;
  };

  undoNamespace.getSnapshot = function getSnapshot(options = {}){
    return getStateSnapshot(options || {});
  };

  undoNamespace.getTabHistoryInfo = function getTabHistoryInfo(tabLike){
    const tabId = normalizeTabId(resolveRequestedTabId(tabLike || {}, { allowGlobal: true }));
    const buckets = historyBucketsForTab(tabId);
    const entries = buckets.flatMap(bucket => bucket.stack).sort((a, b) => a.sequence - b.sequence);
    return {
      tabId: tabId || null,
      stackLength: entries.length,
      pointer: buckets.reduce((count, bucket) => count + bucket.pointer + 1, 0) - 1,
      canUndo: canUndoForTab(tabId),
      canRedo: canRedoForTab(tabId),
      labels: entries.map(entry => entry.label || 'action')
    };
  };

  undoNamespace.getAllHistoryInfo = function getAllHistoryInfo(){
    return Array.from(histories.values())
      .map(bucket => ({
        tabId: bucket.tabId || null,
        stackLength: bucket.stack.length,
        pointer: bucket.pointer,
        canUndo: bucket.pointer >= 0,
        canRedo: bucket.pointer + 1 < bucket.stack.length,
        labels: bucket.stack.map(entry => entry?.label || 'action')
      }))
      .sort((a, b) => String(a.tabId || '').localeCompare(String(b.tabId || '')));
  };

  undoNamespace.refreshState = function refreshState(tabLike, reason){
    const tabId = normalizeTabId(resolveRequestedTabId(tabLike || {}, { allowGlobal: true }));
    notifyChange(reason || 'refresh', { viewTabId: tabId || resolveActiveTabId() || '', tabId });
    return true;
  };

  undoNamespace.getLastFocusedElement = function getLastFocusedElement(){
    return lastFocusedElement || null;
  };

  undoNamespace.onChange = function onChange(listener){
    if(typeof listener !== 'function'){
      return function noop(){ };
    }
    listeners.add(listener);
    try {
      listener(getStateSnapshot({ reason: 'subscribe' }));
    } catch(err){
      console.error('Shared.undoManager listener error', err);
    }
    return function unsubscribe(){
      listeners.delete(listener);
    };
  };

})(typeof window !== 'undefined' ? window : globalThis);
