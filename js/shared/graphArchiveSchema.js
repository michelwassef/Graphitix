(function(global) {
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  if(!Shared.delimitedText && typeof require === 'function') Shared.delimitedText = require('./delimitedText.js');
  const schema = Shared.graphArchiveSchema = Shared.graphArchiveSchema || {};

  const TAB_FILE_NAMES = Object.freeze({
    tab: 'tab.json',
    payload: 'payload.json',
    rawCsv: 'raw/data.csv',
    rawCellTypes: 'raw/cell-types.json',
    config: 'graph-config.json',
    layout: 'layout.json',
    exclusions: 'raw/exclusions.json',
    preview: 'preview.json',
    renderCache: 'render-cache.json',
    uiState: 'ui-state.json'
  });

  const README_CONTENT_LINES = Object.freeze([
    '- manifest.json: archive index (version, tabs, active tab).',
    '- tabs/<Tab Name>/raw/data.csv: raw input for independent v4/v5 tabs.',
    '- tabs/<Tab Name>/raw/cell-types.json: optional v4/v5 typed-cell and row-shape information.',
    '- datasets/<datasetId>/data.csv: one canonical CSV for every linked source in v5.',
    '- datasets/<datasetId>/cell-types.json: optional typed-cell metadata for linked sources.',
    '- tabs/<Tab Name>/graph-config.json: graph/stat settings.',
    '- tabs/<Tab Name>/payload.json: payload snapshot (may omit raw data in lite mode).',
    '- tabs/<Tab Name>/layout.json: absolute graph-frame geometry and viewport-relative workspace split.',
    '- tabs/<Tab Name>/preview.json: cached tab preview markup (when available).',
    '- tabs/<Tab Name>/render-cache.json: serialized one-shot render snapshot for redraw-free restore (when available).',
    '- tabs/<Tab Name>/ui-state.json: toolbar, table viewport, and component UI state (when available).',
    '- sources/<Source ID>/baseline.prism: retained original Prism project for linked imported tabs (when available).'
  ]);

  function joinArchivePath(folderPath, fileName) {
    return `${folderPath}/${fileName}`;
  }

  schema.buildTabFileMap = function buildTabFileMap(folderPath, flags = {}) {
    return {
      tab: joinArchivePath(folderPath, TAB_FILE_NAMES.tab),
      payload: joinArchivePath(folderPath, TAB_FILE_NAMES.payload),
      rawCsv: joinArchivePath(folderPath, TAB_FILE_NAMES.rawCsv),
      rawCellTypes: flags.rawCellTypes ? joinArchivePath(folderPath, TAB_FILE_NAMES.rawCellTypes) : null,
      config: joinArchivePath(folderPath, TAB_FILE_NAMES.config),
      layout: joinArchivePath(folderPath, TAB_FILE_NAMES.layout),
      exclusions: joinArchivePath(folderPath, TAB_FILE_NAMES.exclusions),
      preview: flags.preview ? joinArchivePath(folderPath, TAB_FILE_NAMES.preview) : null,
      renderCache: flags.renderCache ? joinArchivePath(folderPath, TAB_FILE_NAMES.renderCache) : null,
      uiState: flags.uiState ? joinArchivePath(folderPath, TAB_FILE_NAMES.uiState) : null
    };
  };


  // Both writers use the same durable tab metadata. Only source storage
  // selection and file content construction differ between execution paths.
  schema.buildTabRecords = function buildTabRecords(tab, payload, {
    index, datasetId = null, linkGroupId = null, dataBindings = [],
    title, folder, runtimeTabId, rawDataMode, payloadMode, files, encodedPayload = payload
  }) {
    const binding = tab?.prismBinding;
    const metadata = {
      datasetId,
      linkGroupId,
      dataBindings,
      title,
      type: typeof tab?.type === 'string' ? tab.type : (typeof payload?.type === 'string' ? payload.type : null),
      runtimeTabId: runtimeTabId || null,
      rawDataMode,
      payloadMode,
      files,
      prismImportName: typeof tab?.prismImportName === 'string' ? tab.prismImportName : '',
      prismBinding: binding && typeof binding === 'object' && !Array.isArray(binding) ? binding : null
    };
    return {
      manifest: { index, folder, ...metadata },
      record: { ...metadata, matrixSignatures: Array.isArray(tab?.matrixSignatures) ? tab.matrixSignatures : [],
        ...(encodedPayload !== payload ? { payloadPropertyOrder: schema.capturePayloadPropertyOrder(payload) } : {}) }
    };
  };

  // Lite payloads externalize matrices and exclusions. Retain the original
  // property slots in the tab record so the decoder reconstructs the same
  // object, including its traversal order. Do not duplicate source matrices.
  schema.capturePayloadPropertyOrder = function capturePayloadPropertyOrder(payload) {
    return {
      keys: Object.keys(payload || {}),
      views: (payload?.dataViews?.views || []).filter(view => typeof view?.id === 'string')
        .map(view => ({ id: view.id, keys: Object.keys(view) }))
    };
  };

  schema.restorePayloadPropertyOrder = function restorePayloadPropertyOrder(payload, order) {
    if (!order || !payload) return payload;
    const reorder = (object, keys) => {
      if (!object || !Array.isArray(keys) || keys.some(key => typeof key !== 'string')
        || new Set(keys).size !== keys.length) throw new Error('Invalid archive payload property order.');
      const entries = keys.filter(key => Object.hasOwn(object, key)).map(key => [key, object[key]]);
      const listed = new Set(keys);
      for (const key of Object.keys(object)) if (!listed.has(key)) entries.push([key, object[key]]);
      return Object.fromEntries(entries);
    };
    if (!Array.isArray(order.views)) throw new Error('Invalid archive DataView property order.');
    const byId = new Map(order.views.map(view => [view.id, view.keys]));
    if (byId.size !== order.views.length) throw new Error('Duplicate archive DataView property order.');
    if (Array.isArray(payload.dataViews?.views)) {
      payload = { ...payload, dataViews: { ...payload.dataViews, views: payload.dataViews.views.map(view =>
        byId.has(view?.id) ? reorder(view, byId.get(view.id)) : view) } };
    }
    return reorder(payload, order.keys);
  };

  // Verify structured cells before JSON encoding: JSON.stringify silently
  // drops undefined object properties and rewrites NaN/Infinity to null.
  // Do not claim an archive can faithfully reopen a value it cannot encode.
  function isJsonStableCell(value, visited = new WeakSet()) {
    if(value === null || typeof value === 'string' || typeof value === 'boolean') return true;
    if(typeof value === 'number') return Number.isFinite(value) && !Object.is(value, -0);
    if(typeof value !== 'object' || visited.has(value)) return false;
    const proto = Object.getPrototypeOf(value);
    if(!Array.isArray(value) && proto !== Object.prototype) return false;
    visited.add(value);
    if(Array.isArray(value)){
      return value.every((item, index) => Object.prototype.hasOwnProperty.call(value, index)
        && isJsonStableCell(item, visited)) && Object.keys(value).length === value.length;
    }
    return Object.entries(value).every(([, item]) => isJsonStableCell(item, visited));
  }

  schema.assertJsonStableRawData = function assertJsonStableRawData(value) {
    if(value !== undefined && !isJsonStableCell(value)){
      throw new Error('Non-matrix raw data cannot be saved losslessly as JSON.');
    }
  };

  schema.buildRawDataExport = function buildRawDataExport(data) {
    if (Array.isArray(data)) {
      const isMatrix = data.length === 0 || data.every(item => Array.isArray(item));
      if (isMatrix) {
        return {
          mode: 'matrix',
          csvText: Shared.delimitedText.serialize(data)
        };
      }
      const lines = new Array(data.length);
      for (let i = 0; i < data.length; i += 1) {
        lines[i] = Shared.delimitedText.escapeCell(data[i]);
      }
      return {
        mode: 'vector',
        csvText: lines.join('\r\n')
      };
    }
    if (data && typeof data === 'object') {
      const keys = Object.keys(data);
      const rows = new Array(keys.length + 1);
      rows[0] = ['field', 'value'];
      for (let i = 0; i < keys.length; i += 1) {
        const key = keys[i];
        const raw = data[key];
        const value = (raw !== null && typeof raw === 'object')
          ? JSON.stringify(raw)
          : String(raw == null ? '' : raw);
        rows[i + 1] = [key, value];
      }
      return {
        mode: 'object',
        csvText: Shared.delimitedText.serialize(rows)
      };
    }
    if (data === undefined) {
      return { mode: 'none', csvText: '' };
    }
    return {
      mode: 'value',
      csvText: Shared.delimitedText.escapeCell(String(data))
    };
  };

  // CSV remains an inspectable interchange representation. It cannot, by
  // itself, distinguish 12 from "12", null from "", or an empty row from a
  // single empty cell. Keep those identities in a compact, opt-in sidecar;
  // older archives without this sidecar retain their legacy CSV semantics.
  schema.encodeMatrixCellTypes = function encodeMatrixCellTypes(matrix){
    if(!Array.isArray(matrix) || !matrix.every(Array.isArray)){
      throw new Error('Typed archive data must be a matrix.');
    }
    const rows = new Array(matrix.length);
    const objects = [];
    for(let i = 0; i < matrix.length; i += 1){
      const row = matrix[i];
      const types = new Array(row.length);
      for(let j = 0; j < row.length; j += 1){
        const value = row[j];
        if(typeof value === 'string') types[j] = 's';
        else if(value === null) types[j] = '0';
        else if(value === undefined) types[j] = 'u';
        else if(typeof value === 'boolean') types[j] = 'b';
        else if(typeof value === 'number'){
          types[j] = Number.isNaN(value) ? 'N'
            : value === Infinity ? 'P' : value === -Infinity ? 'M'
            : Object.is(value, -0) ? 'z' : 'n';
        }else if(typeof value === 'object'){
          // JSON is the existing .graph snapshot contract for structured
          // cells. An unserializable value cannot be saved losslessly.
          // Only JSON-round-trippable objects and arrays can be represented
          // by this archive codec. Reject non-JSON host objects rather than
          // silently saving their .toString() or losing their prototype.
          if(!isJsonStableCell(value)) throw new Error('Unserializable archive matrix cell.');
          const json = JSON.stringify(value);
          const parsed = JSON.parse(json);
          if(!parsed || typeof parsed !== 'object'){
            throw new Error('Unsupported structured archive matrix cell.');
          }
          objects.push([i, j, parsed]);
          types[j] = 'j';
        }else{
          throw new Error('Unsupported archive matrix cell type.');
        }
      }
      rows[i] = types.join('');
    }
    return { version: 1, rows, objects };
  };

  schema.restoreTypedMatrix = function restoreTypedMatrix(csvRows, metadata){
    if(metadata == null) return csvRows;
    if(!metadata || metadata.version !== 1 || !Array.isArray(metadata.rows)
      || !Array.isArray(metadata.objects) || metadata.rows.length > 1000000){
      throw new Error('Invalid archive matrix type metadata.');
    }
    const values = new Map();
    for(const entry of metadata.objects){
      if(!Array.isArray(entry) || entry.length !== 3
        || !Number.isSafeInteger(entry[0]) || !Number.isSafeInteger(entry[1])
        || entry[0] < 0 || entry[1] < 0 || entry[0] >= metadata.rows.length
        || !entry[2] || typeof entry[2] !== 'object'){
        throw new Error('Invalid structured archive matrix cell.');
      }
      const key = `${entry[0]}:${entry[1]}`;
      if(values.has(key)) throw new Error('Duplicate structured archive matrix cell.');
      values.set(key, entry[2]);
    }
    let cellCount = 0;
    const restored = metadata.rows.map((codes, rowIndex) => {
      if(typeof codes !== 'string' || !/^[sn0ubjNPMz]*$/.test(codes)){
        throw new Error('Invalid archive matrix type codes.');
      }
      cellCount += codes.length;
      if(cellCount > 25000000) throw new Error('Archive matrix exceeds the supported cell limit.');
      const source = csvRows[rowIndex] || [];
      const row = new Array(codes.length);
      for(let col = 0; col < codes.length; col += 1){
        const code = codes[col];
        const value = source[col] == null ? '' : source[col];
        if(code === 's') row[col] = value;
        else if(code === '0') row[col] = null;
        else if(code === 'u') row[col] = undefined;
        else if(code === 'b'){
          if(value !== 'true' && value !== 'false') throw new Error('Invalid Boolean archive matrix cell.');
          row[col] = value === 'true';
        }else if(code === 'n'){
          const numeric = Number(value);
          if(!Number.isFinite(numeric) || String(numeric) !== value){
            throw new Error('Invalid numeric archive matrix cell.');
          }
          row[col] = numeric;
        }else if(code === 'z') row[col] = -0;
        else if(code === 'N') row[col] = NaN;
        else if(code === 'P') row[col] = Infinity;
        else if(code === 'M') row[col] = -Infinity;
        else if(code === 'j'){
          const key = `${rowIndex}:${col}`;
          if(!values.has(key)) throw new Error('Missing structured archive matrix cell.');
          // Decoding into multiple owners must never share a mutable object
          // from the parsed sidecar, even if they reuse that sidecar object.
          row[col] = JSON.parse(JSON.stringify(values.get(key)));
          values.delete(key);
        }
      }
      return row;
    });
    if(values.size) throw new Error('Unused structured archive matrix cells.');
    return restored;
  };

  schema.buildArchiveReadme = function buildArchiveReadme(manifest) {
    const lines = [
      'Graph Archive (.graph)',
      '======================',
      '',
      'This .graph file is a ZIP archive designed for transparent scientific workflows.',
      '',
      'Contents:',
      ...README_CONTENT_LINES,
      '',
      `Archive format: ${manifest.format}`,
      `Archive version: ${manifest.version}`,
      `Scope: ${manifest.scope || 'unknown'}`,
      `Saved at: ${manifest.createdAt}`,
      `Tab count: ${manifest.tabCount}`
    ];
    return lines.join('\r\n');
  };

  schema.TAB_FILE_NAMES = TAB_FILE_NAMES;
  schema.README_CONTENT_LINES = README_CONTENT_LINES;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = schema;
  }
})(typeof self !== 'undefined' ? self : (typeof window !== 'undefined' ? window : globalThis));
