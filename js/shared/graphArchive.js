(function(global) {
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  const graphArchive = Shared.graphArchive = Shared.graphArchive || {};
  if (!Shared.linkedDatasets && typeof require === 'function') require('./linkedDatasets.js');
  if(!Shared.dataViewPersistence && typeof require === 'function'){
    try{
      require('./dataViewPersistence.js');
    }catch(_err){
      // Browser builds load dataViewPersistence.js before graphArchive.js.
    }
  }

  const ARCHIVE_FORMAT = 'venn-graph-archive';
  const ARCHIVE_VERSION = 5;
  const LEGACY_ARCHIVE_VERSION = 4;
  const PRE_SOURCE_ARCHIVE_VERSION = 3;
  // Version 6 is emitted only for typed summary sources. Older Graphitix
  // versions must reject these archives before exposing SD/N as observations.
  const SUMMARY_ARCHIVE_VERSION = 6;
  const hasSummaryInput = tab => tab?.payload?.config?.inputData !== undefined || tab?.linkedSourceSchema != null;
  const DEFAULT_TAB_TITLE = 'Workspace';
  const ZIP_SCRIPT_URL = 'libs/jszip.min.js';
  const GRAPH_ARCHIVE_WORKER_URL = 'js/workers/graphArchive.worker.js';
  const ADAPTIVE_COMPRESS_THRESHOLD_BYTES = 1024 * 1024;
  const ADAPTIVE_COMPRESS_LEVEL = 1;
  const ADAPTIVE_PAYLOAD_LITE_THRESHOLD_BYTES = 1024 * 1024;
  const WORKER_TIMEOUT_MS = 120000;
  const SCATTER_DEFAULT_LABEL_COLORS = Object.freeze([
    '#0000ff', '#ff0000', '#00aa00', '#ff8c00', '#800080',
    '#00a6d6', '#8b4513', '#ff1493', '#666666'
  ]);
  const SCATTER_DEFAULT_LABEL_SHAPES = Object.freeze([
    'circle', 'triangle', 'square', 'diamond', 'cross', 'plus', 'star'
  ]);
  let zipLoaderPromise = null;

  function ensureArchiveSchema() {
    if (Shared.graphArchiveSchema) {
      return Shared.graphArchiveSchema;
    }
    if (typeof require === 'function') {
      try {
        require('./graphArchiveSchema.js');
      } catch (err) {
        debugLog('schema.requireFailed', { error: err?.message || String(err) });
      }
    }
    if (!Shared.graphArchiveSchema) {
      throw new Error('Shared.graphArchiveSchema is unavailable.');
    }
    return Shared.graphArchiveSchema;
  }

  function isDebugEnabled() {
    return typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled();
  }

  function debugLog(message, payload) {
    if (!isDebugEnabled()) {
      return;
    }
    if (typeof console !== 'undefined' && typeof console.debug === 'function') {
      console.debug('Debug: graphArchive.' + message, payload || {});
    }
  }

  function cloneValue(value) {
    if (value === null || value === undefined) {
      return value;
    }
    if (typeof global.structuredClone === 'function') {
      try {
        return global.structuredClone(value);
      } catch (err) {
        debugLog('clone.structuredCloneFallback', { error: err?.message || String(err) });
      }
    }
    try {
      return JSON.parse(JSON.stringify(value));
    } catch (err) {
      debugLog('clone.jsonFallback', { error: err?.message || String(err) });
      return value;
    }
  }

  async function prepareSourceArchive(documents, assets, tabs) {
    return { documents: await ensurePrismDocument().prepareArchiveSources(documents, assets, tabs) };
  }

  function ensurePrismDocument() {
    if (!Shared.prismCapabilities?.contract && typeof require === 'function') {
      require('./prismCapabilities.js');
    }
    if (!Shared.prismDocument?.prepareArchiveSources && typeof require === 'function') {
      require('./prismDocument.js');
    }
    if (!Shared.prismDocument?.prepareArchiveSources) {
      throw new Error('Prism source validation is unavailable.');
    }
    return Shared.prismDocument;
  }


  function collectRuntimeWorkspaceIds(value, out = new Set(), seen = new WeakSet()) {
    if (value === null || value === undefined) {
      return out;
    }
    if (typeof value === 'string') {
      const matches = value.match(/workspace-\d+/g);
      if (matches) {
        matches.forEach(id => out.add(id));
      }
      return out;
    }
    if (typeof value !== 'object' || seen.has(value)) {
      return out;
    }
    seen.add(value);
    if (Array.isArray(value)) {
      value.forEach(item => collectRuntimeWorkspaceIds(item, out, seen));
      return out;
    }
    Object.entries(value).forEach(([key, child]) => {
      collectRuntimeWorkspaceIds(key, out, seen);
      collectRuntimeWorkspaceIds(child, out, seen);
    });
    return out;
  }

  function remapRuntimeWorkspaceString(value, targetTabId) {
    const target = String(targetTabId || '').trim();
    if (!target || typeof value !== 'string') {
      return value;
    }
    return value.replace(/workspace-\d+/g, target);
  }

  function rehomeTabScopedArchiveState(value, targetTabId, seen = new WeakSet()) {
    const target = String(targetTabId || '').trim();
    if (!target || value === null || value === undefined) {
      return value;
    }
    if (typeof value === 'string') {
      return remapRuntimeWorkspaceString(value, target);
    }
    if (typeof value !== 'object' || seen.has(value)) {
      return value;
    }
    seen.add(value);
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i += 1) {
        value[i] = rehomeTabScopedArchiveState(value[i], target, seen);
      }
      return value;
    }
    Object.keys(value).forEach(key => {
      const nextKey = remapRuntimeWorkspaceString(key, target);
      const nextValue = rehomeTabScopedArchiveState(value[key], target, seen);
      if (nextKey !== key) {
        delete value[key];
      }
      value[nextKey] = nextValue;
    });
    return value;
  }

  function cloneAndRehomeTabScopedArchiveState(value, targetTabId) {
    if (value === null || value === undefined) {
      return value;
    }
    return rehomeTabScopedArchiveState(cloneValue(value), targetTabId);
  }

  function restorePayloadMatrixSignatures(payload, signatures){
    if(!payload || typeof payload !== 'object' || !Array.isArray(signatures)){
      return;
    }
    signatures.forEach(entry => {
      if(!Array.isArray(entry?.path) || !entry.path.length){ return; }
      let matrix = payload;
      for(const part of entry.path){
        matrix = matrix?.[part];
        if(matrix == null){ return; }
      }
      const signature = String(entry.signature || '').trim();
      if(!Array.isArray(matrix) || !signature){ return; }
      try{
        Object.defineProperty(matrix, '__graphitixMatrixSignature', {
          value: signature,
          configurable: true,
          enumerable: false,
          writable: true
        });
      }catch(_err){}
    });
  }

  function sanitizeSegment(value, fallback) {
    const base = String(value || '').trim();
    const fallbackValue = String(fallback || 'workspace').trim() || 'workspace';
    const source = base || fallbackValue;
    const sanitized = source
      .replace(/[\\/:*?"<>|]+/g, '-')
      .replace(/[\u0000-\u001f\u007f]+/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!sanitized) {
      return fallbackValue;
    }
    return sanitized;
  }

  function ensureGraphExtension(name, fallback) {
    const base = String(name || '').trim() || String(fallback || '').trim() || 'workspace.graph';
    return /\.graph$/i.test(base) ? base : (base + '.graph');
  }

  function makeUniqueFolderName(baseName, seen) {
    let next = baseName || 'workspace';
    let suffix = 2;
    while (seen.has(next.toLowerCase())) {
      next = `${baseName} (${suffix++})`;
    }
    seen.add(next.toLowerCase());
    return next;
  }

  function ensureZipLibrary() {
    if (global.JSZip) {
      return Promise.resolve(global.JSZip);
    }
    if (typeof Shared.lazyZip === 'function') {
      return Shared.lazyZip();
    }
    if (zipLoaderPromise) {
      return zipLoaderPromise;
    }
    if (!global.document || !global.document.createElement) {
      return Promise.reject(new Error('JSZip unavailable and no document to load it.'));
    }
    zipLoaderPromise = new Promise((resolve, reject) => {
      const script = global.document.createElement('script');
      script.src = ZIP_SCRIPT_URL;
      script.async = true;
      script.onload = () => {
        if (global.JSZip) {
          resolve(global.JSZip);
        } else {
          reject(new Error('JSZip script loaded but global.JSZip is missing.'));
        }
      };
      script.onerror = () => {
        zipLoaderPromise = null;
        reject(new Error('Failed to load JSZip script.'));
      };
      global.document.head.appendChild(script);
    });
    return zipLoaderPromise;
  }

  function estimateUtf8Bytes(text) {
    const source = String(text || '');
    if (!source) {
      return 0;
    }
    if (typeof global.TextEncoder === 'function') {
      try {
        return new global.TextEncoder().encode(source).byteLength;
      } catch (err) {
        debugLog('estimateUtf8Bytes.textEncoderFallback', { error: err?.message || String(err) });
      }
    }
    let bytes = 0;
    for (let i = 0; i < source.length; i += 1) {
      const code = source.charCodeAt(i);
      if (code < 0x80) {
        bytes += 1;
      } else if (code < 0x800) {
        bytes += 2;
      } else if (code >= 0xd800 && code <= 0xdbff) {
        i += 1;
        bytes += 4;
      } else {
        bytes += 3;
      }
    }
    return bytes;
  }

  function resolveAdaptiveCompressionPolicy(options = {}) {
    const mode = options.compressionMode || 'adaptive';
    const thresholdBytes = Number.isFinite(options.compressThresholdBytes) ? options.compressThresholdBytes : ADAPTIVE_COMPRESS_THRESHOLD_BYTES;
    const level = Number.isFinite(options.adaptiveCompressionLevel) ? options.adaptiveCompressionLevel : ADAPTIVE_COMPRESS_LEVEL;
    if (mode !== 'adaptive') {
      return {
        mode,
        enabled: false,
        thresholdBytes,
        level
      };
    }
    return {
      mode,
      enabled: true,
      thresholdBytes,
      level
    };
  }

  function resolvePayloadStoragePolicy(options = {}) {
    const mode = options.payloadMode || 'full';
    const thresholdBytes = Number.isFinite(options.payloadLiteThresholdBytes)
      ? options.payloadLiteThresholdBytes
      : ADAPTIVE_PAYLOAD_LITE_THRESHOLD_BYTES;
    if (mode === 'full' || mode === 'lite') {
      return {
        mode,
        thresholdBytes
      };
    }
    return {
      mode: 'adaptive',
      thresholdBytes
    };
  }

  function resolvePayloadModeFromByteLength(byteLength, policy) {
    if (!policy || policy.mode === 'full') {
      return 'full';
    }
    if (policy.mode === 'lite') {
      return 'lite';
    }
    return byteLength >= policy.thresholdBytes ? 'lite' : 'full';
  }

  function parseCsv(text) {
    const source = String(text || '');
    if (!source) {
      return [];
    }
    const rows = [];
    let row = [];
    let cell = '';
    let i = 0;
    let inQuotes = false;
    while (i < source.length) {
      const ch = source[i];
      if (inQuotes) {
        if (ch === '"') {
          if (source[i + 1] === '"') {
            cell += '"';
            i += 2;
            continue;
          }
          inQuotes = false;
          i += 1;
          continue;
        }
        cell += ch;
        i += 1;
        continue;
      }
      if (ch === '"') {
        inQuotes = true;
        i += 1;
        continue;
      }
      if (ch === ',') {
        row.push(cell);
        cell = '';
        i += 1;
        continue;
      }
      if (ch === '\n') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
        i += 1;
        continue;
      }
      if (ch === '\r') {
        i += 1;
        continue;
      }
      cell += ch;
      i += 1;
    }
    row.push(cell);
    rows.push(row);
    if (rows.length === 1 && rows[0].length === 1 && rows[0][0] === '') {
      return [];
    }
    return rows;
  }

  function looksLikeJson(value) {
    if (typeof value !== 'string') {
      return false;
    }
    const trimmed = value.trim();
    if (!trimmed) {
      return false;
    }
    return (trimmed.startsWith('{') && trimmed.endsWith('}'))
      || (trimmed.startsWith('[') && trimmed.endsWith(']'))
      || trimmed === 'null'
      || trimmed === 'true'
      || trimmed === 'false'
      || /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(trimmed);
  }

  function parseMaybeJson(value) {
    if (!looksLikeJson(value)) {
      return value;
    }
    try {
      return JSON.parse(value);
    } catch (err) {
      return value;
    }
  }

  function restoreDataFromRows(rows, mode) {
    if (!Array.isArray(rows)) {
      return null;
    }
    if (mode === 'matrix') {
      return rows.map(row => Array.isArray(row) ? row.slice() : [row]);
    }
    if (mode === 'vector') {
      return rows.map(row => Array.isArray(row) ? row[0] : row);
    }
    if (mode === 'object') {
      const result = {};
      const start = rows.length && Array.isArray(rows[0]) && rows[0][0] === 'field' ? 1 : 0;
      for (let i = start; i < rows.length; i += 1) {
        const row = Array.isArray(rows[i]) ? rows[i] : [];
        const key = row[0];
        if (!key) {
          continue;
        }
        result[key] = parseMaybeJson(row[1] == null ? '' : String(row[1]));
      }
      return result;
    }
    if (mode === 'value') {
      const firstRow = rows[0] || [];
      return firstRow[0] == null ? '' : firstRow[0];
    }
    if (mode === 'none') {
      return null;
    }
    return rows;
  }

  function stripRawDataFromPayload(payload) {
    if (!payload || typeof payload !== 'object') {
      return payload;
    }
    const config = {};
    const keys = Object.keys(payload);
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      if (key === 'data' || key === 'exclusions') {
        continue;
      }
      if (key === 'dataViews') {
        config[key] = sanitizeDataViewsForArchive(payload[key], 'config');
        continue;
      }
      config[key] = payload[key];
    }
    return config;
  }

  function isPlainObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function sanitizeDataViewsForArchive(dataViewsValue, mode) {
    const persistence = Shared.dataViewPersistence;
    if (mode === 'lite') {
      const prepareLite = persistence?.prepareDataViewsForLiteArchive;
      return typeof prepareLite === 'function' ? prepareLite(dataViewsValue) : dataViewsValue;
    }
    const stripAll = persistence?.stripAllDataViewMatrices;
    return typeof stripAll === 'function' ? stripAll(dataViewsValue) : dataViewsValue;
  }

  function buildLitePayload(rawPayload) {
    if (!isPlainObject(rawPayload)) {
      return rawPayload;
    }
    const lite = {};
    const keys = Object.keys(rawPayload);
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      if (key === 'data' || key === 'exclusions') {
        continue;
      }
      if (key === 'dataViews') {
        lite[key] = sanitizeDataViewsForArchive(rawPayload[key], 'lite');
        continue;
      }
      lite[key] = rawPayload[key];
    }
    return lite;
  }

  function matchesScatterDefaultValue(value, index, defaults) {
    const currentDefault = defaults[index % defaults.length];
    if (value === currentDefault) {
      return true;
    }
    return false;
  }

  function compactScatterCategoricalMap(mapValue, defaults) {
    if (!isPlainObject(mapValue) || !Array.isArray(defaults) || !defaults.length) {
      return mapValue;
    }
    const keys = Object.keys(mapValue);
    if (!keys.length) {
      return mapValue;
    }
    // Run compaction only on large dictionaries where archive bloat is material.
    if (keys.length < 1000) {
      return mapValue;
    }
    const compact = {};
    let prunedCount = 0;
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      const value = mapValue[key];

      if (matchesScatterDefaultValue(value, i, defaults)) {
        prunedCount += 1;
      } else {
        compact[key] = value;
      }
    }
    if (!prunedCount) {
      return mapValue;
    }
    debugLog('scatterMap.compacted', {
      total: keys.length,
      pruned: prunedCount,
      kept: keys.length - prunedCount
    });
    return compact;
  }

  function optimizePayloadForArchive(rawPayload) {
    if (!isPlainObject(rawPayload)) {
      return rawPayload;
    }
    if (rawPayload.type !== 'scatter' || !isPlainObject(rawPayload.config)) {
      return rawPayload;
    }
    const config = rawPayload.config;
    const nextLabelColors = compactScatterCategoricalMap(config.labelColors, SCATTER_DEFAULT_LABEL_COLORS);
    const nextLabelShapes = compactScatterCategoricalMap(config.labelShapes, SCATTER_DEFAULT_LABEL_SHAPES);
    const changed = nextLabelColors !== config.labelColors || nextLabelShapes !== config.labelShapes;
    if (!changed) {
      return rawPayload;
    }
    return {
      ...rawPayload,
      config: {
        ...config,
        labelColors: nextLabelColors,
        labelShapes: nextLabelShapes
      }
    };
  }

  function decodeBufferToText(buffer) {
    const decoder = typeof global.TextDecoder === 'function'
      ? new global.TextDecoder('utf-8')
      : null;
    if (decoder) {
      return decoder.decode(buffer);
    }
    const bytes = new Uint8Array(buffer);
    let result = '';
    for (let i = 0; i < bytes.length; i += 1) {
      result += String.fromCharCode(bytes[i]);
    }
    return result;
  }

  function isZipBuffer(buffer) {
    if (!buffer || buffer.byteLength < 4) {
      return false;
    }
    const bytes = new Uint8Array(buffer);
    return bytes[0] === 0x50 && bytes[1] === 0x4b;
  }

  function resolveActiveIndex(activeIndex, tabCount) {
    if (!Number.isFinite(activeIndex)) {
      return tabCount > 0 ? 0 : -1;
    }
    if (activeIndex < 0 || activeIndex >= tabCount) {
      return tabCount > 0 ? 0 : -1;
    }
    return activeIndex;
  }

  function normalizeScope(scope, tabCount) {
    if (scope === 'tab' || scope === 'workspace') {
      return scope;
    }
    if (tabCount > 1) {
      return 'workspace';
    }
    if (tabCount === 1) {
      return 'tab';
    }
    return null;
  }

  function buildArchiveReadme(manifest) {
    return ensureArchiveSchema().buildArchiveReadme(manifest);
  }

  async function readJsonFileFromZip(zip, path) {
    if (!path) {
      return null;
    }
    const entry = zip.file(path);
    if (!entry) {
      return null;
    }
    const text = await entry.async('string');
    if (!text) {
      return null;
    }
    return JSON.parse(text);
  }

  async function readTextFileFromZip(zip, path) {
    if (!path) {
      return null;
    }
    const entry = zip.file(path);
    if (!entry) {
      return null;
    }
    return entry.async('string');
  }

  function isMatrixLike(value) {
    return Array.isArray(value);
  }

  function hydratePayloadDataViews(payload) {
    if (!isPlainObject(payload) || !isPlainObject(payload.dataViews) || !Array.isArray(payload.dataViews.views)) {
      return payload;
    }
    const rawData = isMatrixLike(payload.data) ? payload.data : [];
    const sourceViews = payload.dataViews.views;
    const nextViews = new Array(sourceViews.length);
    let changed = false;
    let hasRawView = false;

    for (let i = 0; i < sourceViews.length; i += 1) {
      const sourceView = sourceViews[i];
      if (!isPlainObject(sourceView)) {
        nextViews[i] = sourceView;
        continue;
      }
      const nextView = { ...sourceView };
      const id = String(nextView.id || '').trim().toLowerCase();
      const kind = String(nextView.kind || '').trim().toLowerCase();
      const isRaw = kind === 'raw' || (!hasRawView && (id === 'raw' || i === 0));
      if (isRaw) {
        hasRawView = true;
        if (!Array.isArray(nextView.data) || nextView.data.length === 0) {
          nextView.data = rawData;
          changed = true;
        }
        if (!nextView.id) {
          nextView.id = 'raw';
          changed = true;
        }
      }
      nextViews[i] = nextView;
    }

    if (!hasRawView) {
      nextViews.unshift({
        id: 'raw',
        kind: 'raw',
        title: 'Raw',
        data: rawData,
        sourceViewId: null,
        transformSpec: null,
        summary: null,
        exclusions: null,
        createdAt: Date.now()
      });
      changed = true;
    }

    const recompute = Shared.dataViewPersistence?.recomputeDependents;
    if(typeof recompute === 'function'){
      const refreshed = recompute(nextViews, 'raw', { reuseCurrent: (Number(payload.dataViews.version) || 0) >= 4, preserveMaterialized: true });
      for(let index = 0; index < nextViews.length; index += 1){
        if(refreshed.views[index] !== nextViews[index]) changed = true;
        nextViews[index] = refreshed.views[index];
      }
    }

    const canonicalRawData = Shared.dataViewPersistence?.resolveRawDataForPersistence?.(
      { ...payload.dataViews, views: nextViews },
      payload.data,
      payload.sourceAxes
    );
    const shouldCanonicalizeTopLevelData = Array.isArray(canonicalRawData) && canonicalRawData !== payload.data;
    if (shouldCanonicalizeTopLevelData) {
      changed = true;
    }

    if (!changed) {
      return payload;
    }
    return {
      ...payload,
      ...(shouldCanonicalizeTopLevelData ? { data: canonicalRawData } : {}),
      dataViews: {
        ...payload.dataViews,
        views: nextViews
      }
    };
  }

  function buildSingleTabLegacySession(payload, fileName) {
    const inferredType = typeof payload?.type === 'string' ? payload.type : null;
    const fallbackTitle = sanitizeSegment(String(fileName || '').replace(/\.[^/.]+$/, ''), DEFAULT_TAB_TITLE);
    return {
      version: 1,
      scope: 'tab',
      savedAt: new Date().toISOString(),
      activeIndex: 0,
      tabs: [{
        title: fallbackTitle,
        type: inferredType,
        payload: cloneValue(payload),
        layout: null
      }]
    };
  }

  graphArchive.ensureGraphFileName = function ensureGraphFileName(name, fallback) {
    return ensureGraphExtension(name, fallback);
  };

  async function buildArchiveBlobInMainThread(options = {}) {
    const tabs = Array.isArray(options.tabs) ? options.tabs : [];
    Shared.linkedDatasets?.validateGroupedReductionOwners?.(tabs,tab=>({
      cells:tab.linkedSourceData, rowIds:tab.linkedSourceRows?.ids, columnIds:tab.linkedSourceColumns?.ids,
      revision:tab.linkedSourceRevision,schema:tab.linkedSourceSchema
    }));
    const containsLinkedData = tabs.some(tab => !!tab?.datasetId);
    const containsSummaryData = tabs.some(hasSummaryInput);
    const datasetsInArchive = new Map();
    const activeIndex = resolveActiveIndex(Number(options.activeIndex), tabs.length);
    const scope = normalizeScope(options.scope, tabs.length);
    const compressionPolicy = resolveAdaptiveCompressionPolicy(options);
    const payloadPolicy = resolvePayloadStoragePolicy(options);
    const archiveName = ensureGraphExtension(options.fileName || '', 'workspace.graph');
    const JSZip = await ensureZipLibrary();
    const zip = new JSZip();
    const seenFolders = new Set();
    const manifest = {
      format: ARCHIVE_FORMAT,
      version: containsSummaryData ? SUMMARY_ARCHIVE_VERSION : (containsLinkedData ? ARCHIVE_VERSION : LEGACY_ARCHIVE_VERSION),
      ...(containsLinkedData || containsSummaryData ? { datasets: [] } : {}),
      scope,
      createdAt: new Date().toISOString(),
      fileName: archiveName,
      activeIndex,
      tabCount: tabs.length,
      projectDetails: cloneValue(options.projectDetails || []),
      tabs: []
    };
    const sourceArchive = await prepareSourceArchive(options.sourceDocuments, options.sourceAssets, tabs);
    if (sourceArchive.documents.length) {
      manifest.sourceSchemaVersion = 1;
      manifest.sourceDocuments = sourceArchive.documents.map(document => ({
        ...document.metadata,
        assetPath: document.path
      }));
      sourceArchive.documents.forEach(document => {
        zip.file(document.path, document.bytes);
      });
    }
    const startedAt = typeof global.performance !== 'undefined' && typeof global.performance.now === 'function'
      ? global.performance.now()
      : Date.now();
    let compressedCsvCount = 0;
    for (let index = 0; index < tabs.length; index += 1) {
      const tab = tabs[index];
      const tabTitle = String(tab?.title || `${DEFAULT_TAB_TITLE} ${index + 1}`).trim() || `${DEFAULT_TAB_TITLE} ${index + 1}`;
      const safeSegment = sanitizeSegment(tabTitle, `${DEFAULT_TAB_TITLE}-${index + 1}`);
      const uniqueSegment = makeUniqueFolderName(safeSegment, seenFolders);
      const folderPath = `tabs/${uniqueSegment}`;
      const runtimeTabId = typeof tab?.runtimeTabId === 'string'
        ? tab.runtimeTabId
        : (typeof tab?.id === 'string' ? tab.id : null);
      const rehomeForRuntimeTab = value => runtimeTabId ? cloneAndRehomeTabScopedArchiveState(value, runtimeTabId) : value;
      const payload = optimizePayloadForArchive(rehomeForRuntimeTab(tab?.payload || null));
      const rawPayload = isPlainObject(payload) ? payload : null;
      const summaryProjection = Shared.linkedDatasets.isSummaryProjection(tab?.dataBindings?.[0]?.projection);
      if(hasSummaryInput(tab) && !summaryProjection){
        const schema = Shared.linkedDatasets.sourceSchemaOf({ ...tab, payload: rawPayload });
        if(!schema || !Shared.summaryData.supportsSummaryLayout(tab.type, schema)){
          throw new Error('Invalid summary archive owner layout.');
        }
        Shared.summaryData.withSourcePayload(rawPayload, schema, rawPayload.data);
      }
      if(summaryProjection && !tab.datasetId) throw new Error('A native summary projection requires its canonical source.');
      const layout = tab?.layout || null;
      const rawDataResolver = Shared.dataViewPersistence?.resolveRawDataForPersistence;
      const archiveRawData = typeof rawDataResolver === 'function'
        ? rawDataResolver(rawPayload?.dataViews || null, rawPayload ? rawPayload.data : null,rawPayload?.sourceAxes)
        : (rawPayload ? rawPayload.data : null);
      let payloadWithCanonicalRawData = rawPayload && Array.isArray(archiveRawData)
        ? { ...payload, data: archiveRawData }
        : payload;
      const rawData = ensureArchiveSchema().buildRawDataExport(tab?.linkedSourceData || archiveRawData);
      const rawCsvText = rawData.csvText || '';
      const rawCellTypes = rawData.mode === 'matrix'
        ? ensureArchiveSchema().encodeMatrixCellTypes(tab?.linkedSourceData || archiveRawData)
        : null;
      const rawCellTypesText = rawCellTypes ? JSON.stringify(rawCellTypes) : null;
      const rawCsvByteLength = estimateUtf8Bytes(rawCsvText);
      // CSV compaction has a lossless typed codec only for matrices. Other
      // payload shapes must retain their JSON snapshot rather than reopening
      // numeric/vector/object values as CSV strings.
      const payloadMode = rawData.mode === 'matrix'
        ? resolvePayloadModeFromByteLength(rawCsvByteLength, payloadPolicy) : 'full';
      if(rawData.mode !== 'matrix'){
        ensureArchiveSchema().assertJsonStableRawData(archiveRawData);
      }
      const datasetId = typeof tab?.datasetId === 'string' ? tab.datasetId : null;
      if (datasetId && !/^[A-Za-z0-9_-]{1,160}$/.test(datasetId)) {
        throw new Error('Unsafe linked dataset ID in workspace archive.');
      }
      if (datasetId) {
        if (rawData.mode !== 'matrix') throw new Error('Linked data must use a source matrix.');
        // The linked dataset store accepts only scalar source cells. Validate
        // before publishing an archive, not later during project reopening.
        Shared.linkedDatasets.copyMatrix(tab?.linkedSourceData || archiveRawData);
        if (tab?.dataBindings?.[0]?.projection?.rowPlan && (!tab.linkedSourceData || !tab.linkedSourceRows)) {
          throw new Error('Projected source archives require the canonical matrix and row identities.');
        }
        const schema = Shared.linkedDatasets.sourceSchemaOf(tab);
        if (schema) {
          Shared.linkedDatasets.normalizeSourceSchema(schema, tab?.linkedSourceData || archiveRawData);
          if (tab.dataBindings?.[0]?.projection || tab.dataBindings?.[0]?.computed) {
            throw new Error('Summary archives require a direct typed source projection.');
          }
          // Persist the descriptor exactly once, in the canonical dataset
          // manifest. Retain a discriminator in each owner config so older
          // raw-only readers also fail closed rather than treating SD/N as observations.
          payloadWithCanonicalRawData = { ...payloadWithCanonicalRawData,
            config: { ...payloadWithCanonicalRawData.config, inputData: { kind: 'linked-summary', version: 1 } } };
        }
        const projectionRoles = summaryProjection ? tab.dataBindings[0].projection.summaryRoles : null;
        const previous = datasetsInArchive.get(datasetId);
        if (previous && JSON.stringify(previous.projectionRoles) !== JSON.stringify(projectionRoles)) {
          throw new Error('Linked tabs contain contradictory source projection roles.');
        }
        if (previous && JSON.stringify(previous.schema) !== JSON.stringify(schema)) {
          throw new Error('Linked tabs contain contradictory source schemas; refusing to save.');
        }
        if (previous && (previous.csvText !== rawCsvText
          || previous.cellTypesText !== rawCellTypesText)) {
          throw new Error('Linked tabs contain contradictory source data; refusing to save.');
        }
        const revision = Shared.linkedDatasets.reconcileSourceRevision(previous?.revision, tab.linkedSourceRevision);
        const rowMetadata = Shared.linkedDatasets.reconcileSourceRowMetadata(
          previous?.rowMetadata || null, tab?.linkedSourceRows || null);
        const sourceRows = rowMetadata || summaryProjection
          ? Shared.linkedDatasets.normalizeSourceRows(tab?.linkedSourceData || archiveRawData, rowMetadata)
          : null;
        const columnMetadata = Shared.linkedDatasets.reconcileSourceColumnMetadata(
          previous?.columnMetadata || null, tab?.linkedSourceColumns || null);
        const sourceColumns = columnMetadata || summaryProjection
          ? Shared.linkedDatasets.normalizeSourceColumns(tab?.linkedSourceData || archiveRawData, columnMetadata) : null;
        if (previous) {
          previous.revision = revision;
          if (revision != null) previous.manifestEntry.revision = revision;
          previous.columnMetadata = columnMetadata;
          if (sourceColumns) previous.manifestEntry.columns = sourceColumns;
          previous.rowMetadata = rowMetadata;
          previous.rows = sourceRows;
          if (sourceRows) previous.manifestEntry.rows = sourceRows;
        } else {
          const path = `datasets/${datasetId}/data.csv`;
          const cellTypesFile = `datasets/${datasetId}/cell-types.json`;
          const manifestEntry = { id: datasetId, dataFile: path, rawDataMode: rawData.mode,
            cellTypesFile,
            ...(revision != null ? { revision } : {}),
            ...(sourceRows ? { rows: sourceRows } : {}),
            ...(sourceColumns ? { columns: sourceColumns } : {}),
            ...(schema ? { schema } : {}) };
          datasetsInArchive.set(datasetId, {
            csvText: rawCsvText, cellTypesText: rawCellTypesText,
            mode: rawData.mode, path, rowMetadata, rows: sourceRows, columnMetadata, revision, schema, projectionRoles, manifestEntry
          });
          manifest.datasets.push(manifestEntry);
          const useCompression = compressionPolicy?.enabled && rawCsvByteLength >= compressionPolicy.thresholdBytes;
          zip.file(path, rawCsvText, useCompression ? {
            compression: 'DEFLATE', compressionOptions: { level: compressionPolicy.level }
          } : undefined);
          zip.file(cellTypesFile, rawCellTypesText, {
            compression: 'DEFLATE', compressionOptions: { level: 1 }
          });
        }
      }
      const payloadForArchive = datasetId ? buildLitePayload(payloadWithCanonicalRawData)
        : (payloadMode === 'lite' ? buildLitePayload(payloadWithCanonicalRawData) : payloadWithCanonicalRawData);
      const config = stripRawDataFromPayload(payloadWithCanonicalRawData);
      const exclusions = rawPayload && Object.prototype.hasOwnProperty.call(rawPayload, 'exclusions')
        ? payload.exclusions
        : undefined;
      const hasPreview = typeof tab?.previewMarkup === 'string' && tab.previewMarkup.trim().length > 0;
      const hasArchiveRenderCache = !!(tab?.archiveRenderCache && typeof tab.archiveRenderCache === 'object');
      const hasUiState = !!(tab?.uiState && typeof tab.uiState === 'object' && Object.keys(tab.uiState).length > 0);

      const tabFiles = ensureArchiveSchema().buildTabFileMap(folderPath, {
        rawCellTypes: !datasetId && rawData.mode === 'matrix',
        preview: hasPreview,
        renderCache: hasArchiveRenderCache,
        uiState: hasUiState
      });
      if (datasetId) tabFiles.rawCsv = null;
      const { manifest: tabManifest, record: tabRecord } = ensureArchiveSchema().buildTabRecords(tab, payloadWithCanonicalRawData, {
        index,
        datasetId,
        linkGroupId: datasetId ? (tab?.linkGroupId || null) : null,
        dataBindings: datasetId ? cloneValue(tab?.dataBindings || [{ role: 'primary', datasetId }]) : [],
        title: tabTitle,
        folder: folderPath,
        runtimeTabId,
        rawDataMode: rawData.mode,
        payloadMode,
        files: tabFiles,
        encodedPayload: payloadForArchive
      });
      zip.file(tabManifest.files.tab, JSON.stringify(tabRecord));
      zip.file(tabManifest.files.payload, JSON.stringify(payloadForArchive));
      if(tabManifest.files.rawCellTypes){
        zip.file(tabManifest.files.rawCellTypes, rawCellTypesText, {
          compression: 'DEFLATE', compressionOptions: { level: 1 }
        });
      }
      const rawCsvOptions = compressionPolicy?.enabled && rawCsvByteLength >= compressionPolicy.thresholdBytes
        ? {
          compression: 'DEFLATE',
          compressionOptions: { level: compressionPolicy.level },
          __debug: {
            byteLength: rawCsvByteLength,
            thresholdBytes: compressionPolicy.thresholdBytes,
            level: compressionPolicy.level
          }
        }
        : null;
      if (rawCsvOptions) {
        compressedCsvCount += 1;
      }
      if (!datasetId) zip.file(tabManifest.files.rawCsv, rawCsvText, rawCsvOptions || undefined);
      zip.file(tabManifest.files.config, JSON.stringify(config));
      zip.file(tabManifest.files.layout, JSON.stringify(rehomeForRuntimeTab(layout)));
      if (typeof exclusions !== 'undefined') {
        zip.file(tabManifest.files.exclusions, JSON.stringify(exclusions));
      }
      if (hasPreview && tabManifest.files.preview) {
        const previewPayload = {
          markup: runtimeTabId ? remapRuntimeWorkspaceString(tab.previewMarkup, runtimeTabId) : tab.previewMarkup,
          signature: tab.previewSignature || null,
          meta: rehomeForRuntimeTab(tab.previewMeta || null)
        };
        zip.file(tabManifest.files.preview, JSON.stringify(previewPayload), {
          compression: 'DEFLATE',
          compressionOptions: { level: 1 }
        });
      }
      if (hasArchiveRenderCache && tabManifest.files.renderCache) {
        const renderCachePayload = {
          cache: rehomeForRuntimeTab(tab.archiveRenderCache),
          payloadSignature: tab.archiveRenderCacheSignature || null,
          layoutSignature: tab.archiveRenderCacheLayoutSignature || null
        };
        zip.file(tabManifest.files.renderCache, JSON.stringify(renderCachePayload), {
          compression: 'DEFLATE',
          compressionOptions: { level: 1 }
        });
      }
      if (hasUiState && tabManifest.files.uiState) {
        zip.file(tabManifest.files.uiState, JSON.stringify(rehomeForRuntimeTab(tab.uiState)));
      }
      manifest.tabs.push(tabManifest);
    }

    // Validate all typed owner identities against the final reconciled source
    // metadata, rather than treating an earlier owner as the axis authority.
    for (const tab of manifest.tabs) {
      const projection = tab.dataBindings?.[0]?.projection;
      if (!Shared.linkedDatasets.isSummaryProjection(projection)) continue;
      const source = datasetsInArchive.get(tab.datasetId).manifestEntry;
      Shared.linkedDatasets.validateSummarySourceIdentities(projection, source.rows.ids, source.columns.ids);
    }
    zip.file('manifest.json', JSON.stringify(manifest));
    zip.file('README.txt', buildArchiveReadme(manifest));

    debugLog('build.start', {
      scope,
      tabCount: tabs.length,
      activeIndex,
      fileName: archiveName,
      compressionMode: compressionPolicy.mode,
      thresholdBytes: compressionPolicy.thresholdBytes
    });
    const blob = await zip.generateAsync({
      type: 'blob',
      compression: options.compression === 'DEFLATE' ? 'DEFLATE' : 'STORE',
      compressionOptions: options.compression === 'DEFLATE' ? { level: 1 } : undefined,
      streamFiles: true
    });
    debugLog('build.complete', {
      tabCount: tabs.length,
      bytes: blob?.size || 0,
      compressedCsvCount,
      elapsedMs: Math.round(((typeof global.performance !== 'undefined' && typeof global.performance.now === 'function'
        ? global.performance.now()
        : Date.now()) - startedAt) * 10) / 10
    });
    return blob;
  }

  async function buildArchiveBlobWithWorker(options = {}) {
    const tabs = Array.isArray(options.tabs) ? options.tabs : [];
    const SharedWorkers = Shared?.Workers;
    if (!SharedWorkers || typeof SharedWorkers.runTask !== 'function') {
      return buildArchiveBlobInMainThread(options);
    }
    const timeoutMs = Number.isFinite(options.workerTimeoutMs) ? options.workerTimeoutMs : WORKER_TIMEOUT_MS;
    const startedAt = typeof global.performance !== 'undefined' && typeof global.performance.now === 'function'
      ? global.performance.now()
      : Date.now();
    try {
      const transferStartedAt = typeof global.performance !== 'undefined' && typeof global.performance.now === 'function'
        ? global.performance.now()
        : Date.now();
      const task = SharedWorkers.runTask({
        name: 'graph-archive',
        url: GRAPH_ARCHIVE_WORKER_URL,
        action: 'build-archive',
        payload: {
          tabs,
          activeIndex: Number(options.activeIndex),
          scope: options.scope,
          fileName: options.fileName,
          compression: options.compression,
          compressionMode: options.compressionMode || 'adaptive',
          compressThresholdBytes: Number.isFinite(options.compressThresholdBytes) ? options.compressThresholdBytes : ADAPTIVE_COMPRESS_THRESHOLD_BYTES,
          adaptiveCompressionLevel: Number.isFinite(options.adaptiveCompressionLevel) ? options.adaptiveCompressionLevel : ADAPTIVE_COMPRESS_LEVEL,
          payloadMode: options.payloadMode || 'full',
          payloadLiteThresholdBytes: Number.isFinite(options.payloadLiteThresholdBytes)
            ? options.payloadLiteThresholdBytes
            : ADAPTIVE_PAYLOAD_LITE_THRESHOLD_BYTES,
          sourceDocuments: options.sourceDocuments || [],
          sourceAssets: options.sourceAssets || [],
          projectDetails: options.projectDetails || []
        },
        timeoutMs,
        fallback: () => buildArchiveBlobInMainThread(options)
      });
      const transferFinishedAt = typeof global.performance !== 'undefined' && typeof global.performance.now === 'function'
        ? global.performance.now()
        : Date.now();
      options.onPhase?.({ phase: 'worker-transfer', ms: transferFinishedAt - transferStartedAt });
      const result = await task;
      if (!result || !(result.buffer instanceof ArrayBuffer)) {
        return buildArchiveBlobInMainThread(options);
      }
      const blob = new global.Blob([result.buffer], { type: 'application/zip' });
      debugLog('build.worker.complete', {
        tabCount: tabs.length,
        bytes: blob.size,
        compressedCsvCount: result.compressedCsvCount || 0,
        elapsedMs: Math.round(((typeof global.performance !== 'undefined' && typeof global.performance.now === 'function'
          ? global.performance.now()
          : Date.now()) - startedAt) * 10) / 10
      });
      options.onPhase?.({
        phase: 'worker-build',
        ms: (typeof global.performance !== 'undefined' && typeof global.performance.now === 'function'
          ? global.performance.now()
          : Date.now()) - transferFinishedAt
      });
      return blob;
    } catch (err) {
      debugLog('build.worker.fallback', { error: err?.message || String(err) });
      return buildArchiveBlobInMainThread(options);
    }
  }

  graphArchive.buildArchiveBlob = async function buildArchiveBlob(options = {}) {
    const wantsWorker = options.useWorker !== false
      && !(Array.isArray(options.tabs) && options.tabs.some(tab => tab?.datasetId || hasSummaryInput(tab)));
    if (wantsWorker) {
      return buildArchiveBlobWithWorker(options);
    }
    return buildArchiveBlobInMainThread(options);
  };

  graphArchive.parseArchiveBuffer = async function parseArchiveBuffer(buffer, options = {}) {
    if (!buffer) {
      throw new Error('Missing archive buffer.');
    }
    if (!isZipBuffer(buffer)) {
      const text = decodeBufferToText(buffer);
      const parsed = JSON.parse(text);
      if (parsed && Array.isArray(parsed.tabs)) {
        throw new Error('Unsupported JSON workspace format. Open a .graph archive instead.');
      }
      return {
        source: 'legacy-graph-json',
        manifest: null,
        session: buildSingleTabLegacySession(parsed, options.fileName || 'workspace.graph')
      };
    }

    const JSZip = await ensureZipLibrary();
    const zip = await JSZip.loadAsync(buffer);
    const manifest = await readJsonFileFromZip(zip, 'manifest.json');
    if (!manifest || !Array.isArray(manifest.tabs)) {
      throw new Error('Invalid .graph archive: missing manifest.json tabs array.');
    }

    const restoreArchiveMatrix = async (csvText, typePath, expectedPath) => {
      const sourceRows = parseCsv(csvText || '');
      if(typePath == null) return restoreDataFromRows(sourceRows, 'matrix');
      if(typePath !== expectedPath || !zip.file(typePath)){
        throw new Error('Invalid or missing archive matrix type metadata.');
      }
      const metadata = await readJsonFileFromZip(zip, typePath);
      const restored = ensureArchiveSchema().restoreTypedMatrix(sourceRows, metadata);
      if(ensureArchiveSchema().buildRawDataExport(restored).csvText !== csvText){
        throw new Error('Archive matrix type metadata conflicts with its CSV.');
      }
      return restored;
    };

    const archiveDatasets = new Map();
    const archiveSourceRows = new Map();
    const archiveSourceRevisions = new Map();
    const archiveSourceColumns = new Map();
    const archiveSourceSchemas = new Map();
    const archiveProjectionRoles = new Map();
    if (manifest.version === ARCHIVE_VERSION || manifest.version === SUMMARY_ARCHIVE_VERSION) {
      if (!Array.isArray(manifest.datasets)) throw new Error(`Version ${manifest.version} .graph is missing its dataset manifest.`);
      for (const item of manifest.datasets) {
        const datasetId = String(item?.id || '');
        if (!/^[A-Za-z0-9_-]{1,160}$/.test(datasetId) || archiveDatasets.has(datasetId)
          || item.dataFile !== `datasets/${datasetId}/data.csv` || item.rawDataMode !== 'matrix') {
          throw new Error('Invalid linked dataset descriptor.');
        }
        if (!zip.file(item.dataFile)) throw new Error(`Missing linked dataset CSV: ${datasetId}`);
        const csvText = await readTextFileFromZip(zip, item.dataFile);
        archiveDatasets.set(datasetId, await restoreArchiveMatrix(csvText || '',
          item.cellTypesFile, `datasets/${datasetId}/cell-types.json`));
        archiveSourceRevisions.set(datasetId, Object.hasOwn(item, 'revision')
          ? Shared.linkedDatasets.validateSourceRevision(item.revision) : 0);
        archiveSourceRows.set(datasetId, Shared.linkedDatasets.normalizeSourceRows(archiveDatasets.get(datasetId), item.rows));
        archiveSourceColumns.set(datasetId, Shared.linkedDatasets.normalizeSourceColumns(archiveDatasets.get(datasetId), item.columns));
        archiveSourceSchemas.set(datasetId, Shared.linkedDatasets.normalizeSourceSchema(item.schema, archiveDatasets.get(datasetId)));
      }
    } else if (manifest.version !== LEGACY_ARCHIVE_VERSION && manifest.version !== PRE_SOURCE_ARCHIVE_VERSION) {
      throw new Error(`Unsupported .graph archive version: ${manifest.version}`);
    }
    const sessionTabs = [];
    for (let i = 0; i < manifest.tabs.length; i += 1) {
      const entry = manifest.tabs[i] || {};
      const files = entry.files || {};
      const payloadMode = entry.payloadMode === 'lite' ? 'lite' : 'full';
      let payload = await readJsonFileFromZip(zip, files.payload);
      if (!isPlainObject(payload)) {
        payload = null;
      }
      const shouldHydrateData = payloadMode === 'lite'
        || (entry.rawDataMode === 'matrix' && files.rawCellTypes != null)
        || !payload
        || !Object.prototype.hasOwnProperty.call(payload, 'data');
      // v4+ writers require a lossless JSON payload for non-matrix data.
      // Legacy v3 recovery remains readable, but newer archives must not infer types.
      if(manifest.version >= LEGACY_ARCHIVE_VERSION && ['object', 'vector', 'value'].includes(entry.rawDataMode)){
        if(shouldHydrateData || ensureArchiveSchema().buildRawDataExport(payload.data).mode !== entry.rawDataMode){
          throw new Error('Missing or invalid authoritative non-matrix archive payload.');
        }
        ensureArchiveSchema().assertJsonStableRawData(payload.data);
      }
      const shouldHydrateExclusions = payloadMode === 'lite'
        || !payload
        || !Object.prototype.hasOwnProperty.call(payload, 'exclusions');
      if (!payload) {
        payload = await readJsonFileFromZip(zip, files.config);
        if (!isPlainObject(payload)) {
          payload = {};
        }
      }
      if(files.rawCellTypes != null && (entry.rawDataMode !== 'matrix'
        || files.rawCellTypes !== `${entry.folder}/raw/cell-types.json`
        || !zip.file(files.rawCellTypes))){
        throw new Error('Invalid or missing archive matrix type metadata.');
      }
      const datasetId = typeof entry.datasetId === 'string' ? entry.datasetId : null;
      if (datasetId) {
        if (!archiveDatasets.has(datasetId) || files.rawCsv != null || entry.rawDataMode !== 'matrix') {
          throw new Error('Invalid or missing shared dataset for archived tab.');
        }
        const binding = entry.dataBindings?.[0];
        const schema = archiveSourceSchemas.get(datasetId);
        const summaryProjection = Shared.linkedDatasets.isSummaryProjection(binding?.projection);
        const roles = summaryProjection ? binding.projection.summaryRoles : null;
        if (archiveProjectionRoles.has(datasetId) && JSON.stringify(archiveProjectionRoles.get(datasetId)) !== JSON.stringify(roles)) {
          throw new Error('Archive owners disagree on native summary projection roles.');
        }
        archiveProjectionRoles.set(datasetId, roles);
        if (summaryProjection) {
          if (manifest.version !== SUMMARY_ARCHIVE_VERSION || schema) throw new Error('Invalid native summary archive binding.');
          Shared.linkedDatasets.validateSummaryProjection(payload, archiveDatasets.get(datasetId), binding.projection);
          Shared.linkedDatasets.validateSummarySourceIdentities(binding.projection,
            archiveSourceRows.get(datasetId).ids, archiveSourceColumns.get(datasetId).ids);
        } else if (schema) {
          if (binding?.projection || binding?.computed) throw new Error('Invalid typed summary source projection.');
          const projectedSchema = payload.config?.inputData;
          const isSourceReference = projectedSchema?.kind === 'linked-summary' && projectedSchema.version === 1
            && Object.keys(projectedSchema).length === 2;
          if (!isSourceReference && (projectedSchema === undefined
            || JSON.stringify(Shared.linkedDatasets.normalizeSourceSchema(projectedSchema, archiveDatasets.get(datasetId))) !== JSON.stringify(schema))) {
            throw new Error('Archive owner schema conflicts with its canonical source.');
          }
          payload.config = { ...payload.config, inputData: schema };
        } else if (payload.config?.inputData !== undefined) {
          throw new Error('Missing canonical typed source schema.');
        }
        const projectedSource = Shared.linkedDatasets.projectData(archiveDatasets.get(datasetId), binding?.projection);
        payload.data = binding?.computed
          ? Shared.linkedDatasets.computePrimaryData(projectedSource, binding.computed, payload.config?.inputData)
          : projectedSource;
      } else if (shouldHydrateData) {
        const csvText = await readTextFileFromZip(zip, files.rawCsv);
        if(files.rawCellTypes != null && entry.rawDataMode !== 'matrix'){
          throw new Error('Invalid type metadata for non-matrix archive data.');
        }
        const data = entry.rawDataMode === 'matrix' && files.rawCellTypes
          ? await restoreArchiveMatrix(csvText || '', files.rawCellTypes,
            `${entry.folder}/raw/cell-types.json`)
          : restoreDataFromRows(parseCsv(csvText || ''), entry.rawDataMode || 'matrix');
        payload.data = data;
      }
      if (shouldHydrateExclusions) {
        const exclusions = await readJsonFileFromZip(zip, files.exclusions);
        if (exclusions !== null && typeof exclusions !== 'undefined') {
          payload.exclusions = exclusions;
        }
      }
      if(payload.config?.inputData !== undefined){
        // Validate the typed matrix before generic DataViews hydration can
        // ever select a derived observation matrix. Lite raw bytes are shared.
        if(payload.dataViews!=null){
          Shared.dataViewPersistence.validateTerminalSourceGraph(payload.dataViews,payload.data,
            payload.activeDataViewId,{allowOmittedRaw:true});
          payload=hydratePayloadDataViews(payload);
        }
        const schema = Shared.linkedDatasets.normalizeSourceSchema(payload.config.inputData, payload.data);
        if(!schema || !Shared.summaryData.supportsSummaryLayout(entry.type || payload.type, schema)){
          throw new Error('Invalid summary archive owner layout.');
        }
        payload = Shared.summaryData.withSourcePayload(payload, schema, payload.data);
      }else{
        payload = hydratePayloadDataViews(payload);
      }
      const tabInfo = await readJsonFileFromZip(zip, files.tab);
      payload = ensureArchiveSchema().restorePayloadPropertyOrder(payload, tabInfo?.payloadPropertyOrder);
      if (entry.prismBinding != null || tabInfo?.prismBinding != null) {
        const sourceApi = ensurePrismDocument();
        if (sourceApi.bindingSignature(entry.prismBinding, payload)
          !== sourceApi.bindingSignature(tabInfo?.prismBinding, payload)) {
          throw new Error('Invalid .graph archive: Prism tab binding metadata disagrees.');
        }
      }
      if (payload?.sourceAxes != null) {
        if (datasetId || !Shared.linkedDatasets.sourceAxes.supportsIndependent(payload.type, payload)) {
          throw new Error('Invalid .graph archive: independent axes do not belong to this source.');
        }
        Shared.linkedDatasets.sourceAxes.readIndependent(payload);
      }
      restorePayloadMatrixSignatures(payload, tabInfo?.matrixSignatures);
      if ((tabInfo?.datasetId || null) !== (datasetId || null)
        || (datasetId && (tabInfo.linkGroupId !== (entry.linkGroupId || null)
          || JSON.stringify(tabInfo.dataBindings) !== JSON.stringify(entry.dataBindings)))) {
        throw new Error('Linked dataset metadata differs between manifest and tab record.');
      }
      const layout = await readJsonFileFromZip(zip, files.layout);
      const previewData = files.preview ? await readJsonFileFromZip(zip, files.preview) : null;
      const renderCacheData = files.renderCache ? await readJsonFileFromZip(zip, files.renderCache) : null;
      const uiStateData = files.uiState ? await readJsonFileFromZip(zip, files.uiState) : null;
      const embeddedRuntimeIds = Array.from(collectRuntimeWorkspaceIds({ layout, previewData, renderCacheData, uiStateData }));
      const decodedTab = {
        title: entry.title || tabInfo?.title || `${DEFAULT_TAB_TITLE} ${i + 1}`,
        type: entry.type || tabInfo?.type || payload?.type || null,
        datasetId,
        linkGroupId: datasetId ? (entry.linkGroupId || null) : null,
        dataBindings: datasetId ? cloneValue(entry.dataBindings || [{ role: 'primary', datasetId }]) : [],
        linkedSourceData: datasetId ? archiveDatasets.get(datasetId) : null,
        linkedSourceRows: datasetId ? archiveSourceRows.get(datasetId) : null,
        linkedSourceRevision: datasetId ? archiveSourceRevisions.get(datasetId) : null,
        linkedSourceColumns: datasetId ? archiveSourceColumns.get(datasetId) : null,
        linkedSourceSchema: datasetId ? archiveSourceSchemas.get(datasetId) : null,
        archiveRuntimeTabId: entry.runtimeTabId || tabInfo?.runtimeTabId || embeddedRuntimeIds[embeddedRuntimeIds.length - 1] || null,
        archiveRuntimeTabIds: embeddedRuntimeIds,
        matrixSignatures: Array.isArray(tabInfo?.matrixSignatures) ? tabInfo.matrixSignatures : [],
        payload: payload || null,
        layout: layout || null,
        previewMarkup: typeof previewData?.markup === 'string' ? previewData.markup : null,
        previewSignature: previewData?.signature || null,
        previewMeta: previewData?.meta && typeof previewData.meta === 'object' ? previewData.meta : null,
        archiveRenderCache: renderCacheData?.cache && typeof renderCacheData.cache === 'object' ? renderCacheData.cache : null,
        archiveRenderCacheSignature: renderCacheData?.payloadSignature || null,
        archiveRenderCacheLayoutSignature: renderCacheData?.layoutSignature || null,
        uiState: uiStateData && typeof uiStateData === 'object' ? uiStateData : null,
        prismImportName: typeof tabInfo?.prismImportName === 'string' ? tabInfo.prismImportName : '',
        prismBinding: tabInfo?.prismBinding && typeof tabInfo.prismBinding === 'object'
          ? tabInfo.prismBinding
          : null
      };
      sessionTabs.push(Shared.summaryData?.migrateBoxOwner(decodedTab) || decodedTab);
    }
    Shared.linkedDatasets.validateGroupedReductionOwners(sessionTabs,tab=>({
      cells:tab.linkedSourceData,rowIds:tab.linkedSourceRows?.ids,columnIds:tab.linkedSourceColumns?.ids,
      revision:tab.linkedSourceRevision,schema:tab.linkedSourceSchema
    }));

    const sourceDocuments = [];
    const sourceAssets = [];
    if (Object.prototype.hasOwnProperty.call(manifest, 'sourceDocuments')) {
      if (manifest.sourceSchemaVersion !== 1 || !Array.isArray(manifest.sourceDocuments)) {
        throw new Error('Invalid .graph archive: unsupported Prism source section.');
      }
      const seenSourceIds = new Set();
      let totalSourceBytes = 0;
      for (const rawDescriptor of manifest.sourceDocuments) {
        ensurePrismDocument().validateDescriptor(rawDescriptor);
        const sourceId = String(rawDescriptor?.sourceId || '');
        if (!/^[A-Za-z0-9_-]{1,160}$/.test(sourceId) || seenSourceIds.has(sourceId)) {
          throw new Error('Invalid .graph archive: Prism source IDs must be unique and safe.');
        }
        seenSourceIds.add(sourceId);
        const assetPath = `sources/${sourceId}/baseline.prism`;
        if (rawDescriptor.assetPath !== assetPath) {
          throw new Error(`Invalid .graph archive: unexpected Prism asset path for ${sourceId}.`);
        }
        const entry = zip.file(assetPath);
        if (!entry) throw new Error(`Invalid .graph archive: Prism source asset is missing for ${sourceId}.`);
        const maximumBytes = Number(Shared?.prismDocument?.constants?.maxSourceBytes) || (512 * 1024 * 1024);
        const bytes = await graphArchive.readZipEntryLimitedBytes(entry, maximumBytes);
        totalSourceBytes += bytes.byteLength;
        if (totalSourceBytes > maximumBytes) {
          throw new Error('Invalid .graph archive: Prism source assets exceed the archive limit.');
        }
        const expectedLength = Number(rawDescriptor.baselineByteLength);
        const expectedHash = String(rawDescriptor.baselineHash || '').toLowerCase();
        const actualHash = await Shared?.prismDocument?.sha256?.(bytes);
        if (!Number.isSafeInteger(expectedLength) || bytes.byteLength !== expectedLength
          || !/^[a-f0-9]{64}$/.test(expectedHash) || actualHash !== expectedHash) {
          throw new Error(`Invalid .graph archive: Prism source asset integrity check failed for ${sourceId}.`);
        }
        const descriptor = { ...rawDescriptor };
        delete descriptor.assetPath;
        descriptor.baselineAssetId = sourceId;
        descriptor.assetStatus = 'available';
        sourceDocuments.push(descriptor);
        sourceAssets.push({ sourceId, bytes });
      }
      const sourceIds = new Set(sourceDocuments.map(document => String(document.sourceId)));
      for (const tab of sessionTabs) {
        const boundSourceId = String(tab?.prismBinding?.sourceId || '');
        if (boundSourceId && !sourceIds.has(boundSourceId)) {
          throw new Error(`Invalid .graph archive: tab references missing Prism source ${boundSourceId}.`);
        }
        if (boundSourceId) ensurePrismDocument().validateSourceBindingProof(
          sourceDocuments.find(document => document.sourceId === boundSourceId),tab.prismBinding);
      }
    } else if (sessionTabs.some(tab => tab?.prismBinding?.sourceId)) {
      throw new Error('Invalid .graph archive: Prism tab bindings have no source section.');
    }

    const activeIndex = resolveActiveIndex(Number(manifest.activeIndex), sessionTabs.length);
    const scope = normalizeScope(manifest.scope, sessionTabs.length);
    return {
      source: 'graph-archive',
      manifest,
      session: {
        version: 1,
        scope,
        savedAt: manifest.createdAt || new Date().toISOString(),
        activeIndex,
        sourceDocuments,
        projectDetails: cloneValue(manifest.projectDetails || []),
        tabs: sessionTabs
      },
      sourceAssets
    };
  };

  graphArchive.parseFile = async function parseFile(file, options = {}) {
    if (!file || typeof file.arrayBuffer !== 'function') {
      throw new Error('Invalid file input.');
    }
    const buffer = await file.arrayBuffer();
    return graphArchive.parseArchiveBuffer(buffer, {
      fileName: options.fileName || file.name || ''
    });
  };

  graphArchive.preload = function preload() {
    return ensureZipLibrary().then(() => true).catch(() => false);
  };

  graphArchive.readZipEntryLimitedBytes = function readZipEntryLimitedBytes(entry, maximumBytes) {
    const limit = Number(maximumBytes);
    if(!entry || typeof entry.internalStream !== 'function'){
      return Promise.reject(new TypeError('ZIP entry does not support streaming reads.'));
    }
    if(!Number.isSafeInteger(limit) || limit < 0){
      return Promise.reject(new RangeError('ZIP entry byte limit must be a non-negative safe integer.'));
    }
    let stream;
    try{
      stream = entry.internalStream('uint8array');
    }catch(err){
      return Promise.reject(err);
    }
    if(!stream || typeof stream.on !== 'function' || typeof stream.resume !== 'function'
      || typeof stream.pause !== 'function'){
      return Promise.reject(new TypeError('ZIP entry returned an unsupported stream.'));
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      let size = 0;
      const chunks = [];
      stream
        .on('data', function onData(chunk){
          const bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
          if(bytes.byteLength > limit - size){
            settled = true;
            chunks.length = 0;
            this.pause();
            reject(new RangeError(`ZIP entry exceeds the ${limit}-byte extraction limit.`));
            return;
          }
          chunks.push(bytes);
          size += bytes.byteLength;
        })
        .on('error', err => {
          if(!settled){
            settled = true;
            reject(err);
          }
        })
        .on('end', () => {
          if(settled){
            return;
          }
          settled = true;
          const result = new Uint8Array(size);
          let offset = 0;
          chunks.forEach(chunk => {
            result.set(chunk, offset);
            offset += chunk.byteLength;
          });
          resolve(result);
        })
        .resume();
    });
  };

  graphArchive.constants = Object.freeze({
    format: ARCHIVE_FORMAT,
    version: ARCHIVE_VERSION,
    summaryVersion: SUMMARY_ARCHIVE_VERSION,
    adaptiveCompressThresholdBytes: ADAPTIVE_COMPRESS_THRESHOLD_BYTES,
    adaptivePayloadLiteThresholdBytes: ADAPTIVE_PAYLOAD_LITE_THRESHOLD_BYTES
  });
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
