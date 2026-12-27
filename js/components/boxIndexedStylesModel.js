(function attachBoxIndexedStylesModel(global) {
  'use strict';

  const indexedStyleFields = Object.freeze([
    'fillColors',
    'borderColors',
    'traceShapeStyles',
    'pointStyles',
    'summaryStyles'
  ]);
  const typeStyleFields = Object.freeze(['traceShapeStylesByType', 'summaryStylesByType']);
  // Payload maps whose keys are physical group/condition columns. Palettes
  // and plot records have different owners and must not be remapped here.
  const conditionStyleFields = Object.freeze(['shapeStyles', 'pointStyles', 'summaryStyles']);

  function projectConditionStylePath(path, transform) {
    const parts = path.split('/');
    if (parts[1] !== 'payload' || parts[2] !== 'config') return path;
    const slot = conditionStyleFields.includes(parts[3]) ? 4
      : typeStyleFields.includes(parts[3]) ? 5 : -1;
    if (slot < 0 || !/^\d+$/.test(parts[slot] || '')) return path;
    const index = transform.index(Number(parts[slot]));
    if (index == null) return null;
    parts[slot] = String(index);
    return parts.join('/');
  }

  function clonePlainValue(value) {
    if (value == null || typeof value !== 'object') return value;
    return JSON.parse(JSON.stringify(value));
  }

  function normalizeIndex(value) {
    return Math.max(0, Math.floor(Number(value) || 0));
  }

  function reorderValues(source, permutationOldByNew) {
    const permutation = Array.isArray(permutationOldByNew) ? permutationOldByNew : [];
    if (Array.isArray(source)) {
      const output = [];
      permutation.forEach((oldIndex, newIndex) => {
        if (oldIndex < source.length) output[newIndex] = source[oldIndex];
      });
      return output;
    }
    const input = source && typeof source === 'object' ? source : {};
    const output = {};
    Object.keys(input).forEach(key => {
      if (!Number.isInteger(Number(key)) || Number(key) < 0) output[key] = input[key];
    });
    permutation.forEach((oldIndex, newIndex) => {
      if (Object.prototype.hasOwnProperty.call(input, oldIndex)) output[newIndex] = input[oldIndex];
    });
    return output;
  }

  function spliceValues(source, startIndex, deleteCount, insertCount) {
    const start = normalizeIndex(startIndex);
    const removeCount = normalizeIndex(deleteCount);
    const addCount = normalizeIndex(insertCount);
    if (Array.isArray(source)) {
      const output = source.slice();
      while (output.length < start) output.push('');
      output.splice(start, removeCount, ...Array.from({ length: addCount }, () => ''));
      return output;
    }
    const input = source && typeof source === 'object' ? source : {};
    const output = {};
    Object.keys(input).forEach(key => {
      const numericKey = Number(key);
      if (!Number.isInteger(numericKey) || numericKey < 0) {
        output[key] = input[key];
      } else if (numericKey < start) {
        output[numericKey] = input[key];
      } else if (numericKey >= start + removeCount) {
        output[numericKey - removeCount + addCount] = input[key];
      }
    });
    return output;
  }

  function captureValuesSlice(source, startIndex, count) {
    const start = normalizeIndex(startIndex);
    const length = normalizeIndex(count);
    if (Array.isArray(source)) return source.slice(start, start + length);
    const input = source && typeof source === 'object' ? source : {};
    const output = {};
    Object.keys(input).forEach(key => {
      const numericKey = Number(key);
      if (Number.isInteger(numericKey) && numericKey >= start && numericKey < start + length) {
        output[numericKey - start] = clonePlainValue(input[key]);
      }
    });
    return output;
  }

  function restoreValuesSlice(source, startIndex, snapshot) {
    const start = normalizeIndex(startIndex);
    if (Array.isArray(source)) {
      const output = source.slice();
      const values = Array.isArray(snapshot) ? snapshot : [];
      values.forEach((value, offset) => { output[start + offset] = value; });
      return output;
    }
    const output = source && typeof source === 'object' ? { ...source } : {};
    const values = snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot) ? snapshot : {};
    Object.keys(values).forEach(key => {
      const offset = Number(key);
      if (Number.isInteger(offset) && offset >= 0) output[start + offset] = clonePlainValue(values[key]);
    });
    return output;
  }

  function mapBundle(bundle, transform, args) {
    const source = bundle && typeof bundle === 'object' ? bundle : {};
    const result = {};
    indexedStyleFields.forEach(field => {
      const value = source[field];
      const normalized = field === 'fillColors' || field === 'borderColors'
        ? (Array.isArray(value) ? value : [])
        : (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
      result[field] = transform(normalized, ...args);
    });
    typeStyleFields.forEach(field => {
      if (!source[field] || typeof source[field] !== 'object' || Array.isArray(source[field])) return;
      result[field] = Object.fromEntries(Object.entries(source[field]).map(([type, values]) => [
        type, transform(values && typeof values === 'object' && !Array.isArray(values) ? values : {}, ...args)
      ]));
    });
    return result;
  }

  // Styles belong to table columns (group/condition pairs), never to a draw's
  // compacted or reordered trace list. Palettes remain indexed by group.
  function groupedColumnIndex(groupIndex, conditionIndex, conditionCount) {
    return groupIndex * conditionCount + conditionIndex;
  }

  function normalizePayloadConfig(config, data, exclusions = {}) {
    const source = config || {};
    if (source.styleIndexing === 'column-v1' || source.tableFormat !== 'grouped') return source;
    const count = Math.max(1, Number(source.grouped?.replicatesPerGroup) || 3);
    const width = Math.max(0, ...(data || []).map(row => Array.isArray(row) ? row.length : 0));
    const excludedCols = new Set(exclusions.cols || []);
    const excludedRows = new Set(exclusions.rows || []);
    const excludedCells = new Set((exclusions.cells || []).map(cell => `${cell.row}:${cell.col}`));
    const columns = Array.from({ length: width }, (_, col) => col).filter(col => (
      !excludedCols.has(col) && (data || []).some((row, index) => index >= 2
        && !excludedRows.has(index) && !excludedCells.has(`${index}:${col}`)
        && row?.[col] != null && String(row[col]).trim() !== '' && Number.isFinite(Number(row[col])))
    ));
    if (source.groupLayout !== 'separated') columns.sort((a, b) => (a % count) - (b % count) || a - b);
    const migrate = values => {
      const result = {};
      Object.entries(values || {}).forEach(([key, value]) => {
        const column = columns[Number(key)];
        if (column != null) result[column] = clonePlainValue(value);
      });
      return result;
    };
    const result = { ...source, styleIndexing: 'column-v1' };
    ['shapeStyles', 'pointStyles', 'summaryStyles'].forEach(field => { result[field] = migrate(source[field]); });
    typeStyleFields.forEach(field => {
      if (source[field]) result[field] = Object.fromEntries(Object.entries(source[field])
        .map(([type, values]) => [type, migrate(values)]));
    });
    return result;
  }

  function projectPrismSeries(styles, metadata) {
    if (metadata?.adapter === 'box-column-row-bars') {
      const categories = metadata.groupedReplicatesPerGroup;
      const groups = metadata.groupLabels?.length || 0;
      if (!Number.isSafeInteger(categories) || categories < 1 || !Number.isSafeInteger(groups) || groups < 1) return [];
      return styles.filter(style => Number.isInteger(style?.dataSetIndex)
        && style.dataSetIndex >= 0 && style.dataSetIndex < categories)
        .flatMap(style => Array.from({ length: groups }, (_, row) => ({
          ...style,
          groupIndex: row,
          sourceDataSetIndex: style.dataSetIndex,
          dataSetIndex: groupedColumnIndex(row, style.dataSetIndex, categories)
        })));
    }
    if (metadata?.tableFormat !== 'grouped') return styles;
    const count = metadata.groupedReplicatesPerGroup;
    return styles.flatMap(style => Array.from({ length: count }, (_, condition) => ({
      ...style,
      groupIndex: style.dataSetIndex,
      sourceDataSetIndex: style.dataSetIndex,
      dataSetIndex: groupedColumnIndex(style.dataSetIndex, condition, count)
    })));
  }

  function createCoupledDistributionPresets(records, { sourceType, defaultThickness = 1 } = {}) {
    const result = { traceShapeStylesByType: {}, summaryStylesByType: {}, borderWidths: {} };
    if (!Array.isArray(records) || !records.length || records.some(record =>
      !Number.isInteger(record.index) || record.index < 0 || !record.fill || !record.borderColor)) return result;
    for (const type of ['box', 'violin']) {
      if (type === sourceType) continue;
      const shapes = {}, summaries = {};
      for (const record of records) {
        const sourceWidth = ['box', 'violin'].includes(sourceType) ? record.bodyWidth : record.summaryWidth;
        // These are defaults for a new type, never a clamp on an edited style.
        // Native distribution bodies and their summaries share one border.
        const thickness = Number.isFinite(sourceWidth) && sourceWidth > 0 ? sourceWidth : defaultThickness;
        shapes[record.index] = { fill: record.fill, borderColor: record.borderColor, thickness };
        summaries[record.index] = { color: record.borderColor, thickness };
      }
      result.traceShapeStylesByType[type] = shapes;
      result.summaryStylesByType[type] = summaries;
      const widths = Object.values(shapes).map(style => style.thickness);
      result.borderWidths[type] = String(widths.every(width => width === widths[0]) ? widths[0] : defaultThickness);
    }
    return result;
  }

  function patchDistributionStyles(source, mapKey, indices, patch, { graphType, borderMode, global = false } = {}) {
    const result = {
      traceShapeStyles: clonePlainValue(source.traceShapeStyles || {}),
      summaryStyles: clonePlainValue(source.summaryStyles || {}),
      traceShapeGlobalStyle: clonePlainValue(source.traceShapeGlobalStyle || null),
      summaryGlobalStyle: clonePlainValue(source.summaryGlobalStyle || null)
    };
    if (!['traceShapeStyles', 'summaryStyles'].includes(mapKey)) throw new Error('Unknown distribution style role.');
    const shape = mapKey === 'traceShapeStyles';
    const counterpartKey = shape ? 'summaryStyles' : 'traceShapeStyles';
    const counterpart = {};
    if (borderMode === 'coupled' && ['box', 'violin'].includes(graphType)) {
      if (patch.thickness != null) counterpart.thickness = patch.thickness;
      const color = shape ? patch.borderColor : patch.color;
      if (color != null) counterpart[shape ? 'color' : 'borderColor'] = color;
    }
    const targets = global ? [...new Set([...Object.keys(result.traceShapeStyles), ...Object.keys(result.summaryStyles)])] : indices;
    for (const index of targets) {
      result[mapKey][index] = { ...result[mapKey][index], ...patch };
      if (Object.keys(counterpart).length) result[counterpartKey][index] = { ...result[counterpartKey][index], ...counterpart };
    }
    if (global) {
      const globalKey = shape ? 'traceShapeGlobalStyle' : 'summaryGlobalStyle';
      const counterpartGlobal = shape ? 'summaryGlobalStyle' : 'traceShapeGlobalStyle';
      result[globalKey] = { ...result[globalKey], ...patch };
      if (Object.keys(counterpart).length) result[counterpartGlobal] = { ...result[counterpartGlobal], ...counterpart };
    }
    return result;
  }

  const model = Object.freeze({
    fields: indexedStyleFields,
    conditionStyleFields,
    typeStyleFields,
    projectConditionStylePath,
    groupedColumnIndex,
    normalizePayloadConfig,
    projectPrismSeries,
    createCoupledDistributionPresets,
    patchDistributionStyles,
    reorderValues,
    spliceValues,
    captureValuesSlice,
    restoreValuesSlice,
    reorder(bundle, permutationOldByNew) {
      return mapBundle(bundle, reorderValues, [permutationOldByNew]);
    },
    splice(bundle, startIndex, deleteCount, insertCount) {
      return mapBundle(bundle, spliceValues, [startIndex, deleteCount, insertCount]);
    },
    captureSlice(bundle, startIndex, count) {
      return mapBundle(bundle, captureValuesSlice, [startIndex, count]);
    },
    restoreSlice(bundle, startIndex, snapshot) {
      const source = bundle && typeof bundle === 'object' ? bundle : {};
      const saved = snapshot && typeof snapshot === 'object' ? snapshot : {};
      const result = {};
      indexedStyleFields.forEach(field => {
        const value = source[field];
        const normalized = field === 'fillColors' || field === 'borderColors'
          ? (Array.isArray(value) ? value : [])
          : (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
        result[field] = restoreValuesSlice(normalized, startIndex, saved[field]);
      });
      typeStyleFields.forEach(field => {
        if (!source[field] && !saved[field]) return;
        const current = source[field] && typeof source[field] === 'object' ? source[field] : {};
        const slices = saved[field] && typeof saved[field] === 'object' ? saved[field] : {};
        result[field] = Object.fromEntries([...new Set([...Object.keys(current), ...Object.keys(slices)])]
          .map(type => [type, restoreValuesSlice(current[type], startIndex, slices[type])]));
      });
      return result;
    }
  });

  const Components = global.Components = global.Components || {};
  let models = Components.__models;
  if (!models) {
    models = {};
    Object.defineProperty(Components, '__models', {
      configurable: false,
      enumerable: false,
      writable: false,
      value: models
    });
  }
  models.boxIndexedStyles = model;

  if (typeof module === 'object' && module.exports) module.exports = model;
})(typeof window === 'object' ? window : globalThis);
