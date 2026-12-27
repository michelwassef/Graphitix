(function (global) {
  'use strict';
  const Shared = global.Shared = global.Shared || {};
  const api = Shared.linkedDatasets = Shared.linkedDatasets || {};

  // Dataset objects live on the *workspace*, never at module scope. The module
  // contains only pure algorithms. Raw data must not be aliased between tabs.
  const assertScalar = cell => {
    if (cell != null && typeof cell !== 'string' && typeof cell !== 'number' && typeof cell !== 'boolean') {
      throw new TypeError('Linked source cells must be plain scalar values.');
    }
  };
  const isMeaningfulCell = value => value != null && !(typeof value === 'string' && value.trim() === '');
  const copyMatrix = data => {
    if (!Array.isArray(data)) {
      throw new TypeError('A linked dataset must be a matrix represented by row arrays.');
    }
    // Frozen canonical rows make generic slice/forEach needlessly expensive.
    // Copy and validate in one pass, preserving sparse slots and never sharing
    // mutable row storage between owners.
    const result = new Array(data.length);
    for (let r = 0; r < data.length; r++) {
      if (!(r in data)) continue;
      const row = data[r];
      if (!Array.isArray(row)) throw new TypeError('A linked dataset must be a matrix represented by row arrays.');
      const copy = new Array(row.length);
      for (let c = 0; c < row.length; c++) {
        if (!(c in row)) continue;
        const cell = row[c];
        assertScalar(cell);
        copy[c] = cell;
      }
      result[r] = copy;
    }
    return result;
  };
  // Input interpretation is part of linking, not a graph style. Existing raw
  // owners may link only through the currently supported layout mappings.
  // Typed sources require explicit consumer admission and a role-qualified projection.
  const hasTypedInput = payload => payload?.config?.inputData !== undefined;
  function normalizeSourceSchema(schema, data) {
    if (schema == null) return null;
    if (!Shared.summaryData && typeof require === 'function') require('./summaryData.js');
    const reader = Shared.summaryData.createSourceReader(schema, data === undefined ? undefined : data[0]?.length ?? 0);
    if (data !== undefined) reader.validateMatrix(data);
    return reader.schema;
  }
  // Native physical tables are not editor matrices. Their typed contract
  // belongs to the coordinate projection, not the direct-source schema.
  const isSummaryProjection = projection => Array.isArray(projection?.summaryRoles);
  function validateSummarySourceIdentities(projection, rowIds, columnIds) {
    if (!isSummaryProjection(projection)) return;
    if ((projection.rowPlan || projection.sourceRowIds) && !sameValues(rowIds, projection.sourceRowIds)) {
      throw new Error('Native summary observation identities disagree with the canonical source.');
    }
    if (projection.sourceColumnIds && !sameValues(columnIds, projection.sourceColumnIds)) {
      throw new Error('Native summary dataset identities disagree with the canonical source.');
    }
  }
  function validateSummaryProjection(payload, data, projection) {
    if (!isSummaryProjection(projection)) throw new Error('Invalid native summary projection.');
    if (!Shared.summaryData && typeof require === 'function') require('./summaryData.js');
    const roles = projection.summaryRoles;
    if (roles.length !== projection.width || !roles.every(role => ['label', 'x', 'mean', 'sd', 'sem', 'n'].includes(role))
      || !Array.isArray(data) || !data.length || !data.every(row => Array.isArray(row) && row.length === roles.length)) {
      throw new Error('Invalid native summary physical roles.');
    }
    const matrix = projectData(data, projection);
    const schema = normalizeSourceSchema(payload?.config?.inputData, matrix);
    if (!schema || !Shared.summaryData.supportsSummaryLayout(payload.type, schema)
      || schema.format.center !== 'mean' || !['sd', 'sem'].includes(schema.format.uncertainty)) {
      throw new Error('Invalid native summary owner schema.');
    }
    const roleName = role => role === 'center' ? schema.format.center : role === 'error' ? schema.format.uncertainty : role;
    const reader = Shared.summaryData.createSourceReader(schema);
    const blockRoles = reader.roles.map(role => roleName(role.key));
    const prefix = roles[0] === 'label' ? 1 : 0;
    const start = prefix + (reader.categorical ? 0 : 1);
    // An unused physical row-title column is retained in the source;
    // an unlabelled XY editor maps X and the complete Y role blocks only.
    const labelled = schema.layout === 'xy-labelled';
    const unusedLabel = !labelled && prefix === 1 && data.slice(1).every(row => !isMeaningfulCell(row[0]));
    if ((!reader.categorical && (roles[prefix] !== 'x'
      || (labelled ? prefix !== 1 : prefix !== 0 && !unusedLabel)))
      || roles.length <= start || (roles.length - start) % blockRoles.length
      || roles.slice(start).some((role, i) => role !== blockRoles[i % blockRoles.length])) {
      throw new Error('Invalid native summary physical role blocks.');
    }
    // Validate the canonical source roles here, not the owner's terminal
    // graph. Archive hydration and computed-primary projection may not
    // have supplied that owner's actual Raw matrix yet.
    Shared.summaryData.validateSourceMatrixPayload(payload, schema, matrix);
    const editor = Shared.summaryData.createEditorModel(schema, matrix);
    const mapped = new Map();
    let repeated = false;
    projection.cells.forEach((row, r) => row.forEach((index, c) => {
      const role = editor.roleAt(r, c);
      if (index === null) {
        if (role !== null && role !== 'title') throw new Error('Unmapped native summary value role.');
        return;
      }
      const sourceRow = Math.floor(index / projection.width);
      const sourceRole = roles[index % projection.width];
      const expected = roleName(role);
      const matches = role === 'title' ? (sourceRow === 0 && ['label', 'x', 'mean'].includes(sourceRole)) || (sourceRow > 0 && sourceRole === 'label')
        : sourceRow > 0 && sourceRole === expected;
      if (!matches || editor.validateCell(r, c, matrix[r][c]).status === 'invalid') {
        throw new Error('Invalid native summary role mapping or value.');
      }
      if (mapped.has(index)) repeated = true;
      mapped.set(index, { row: r, col: c });
    }));
    if (Boolean(projection.hasRepeatedCells) !== repeated) throw new Error('Invalid repeated summary cell mapping.');
    validateSummaryRoleBlocks(reader, projection, start, blockRoles.length);
    if (projection.rowPlan) {
      const expected = describeSummaryRows(projection, data, schema);
      if (!expected || !sameSchema(expected, projection.rowPlan)) throw new Error('Invalid native summary observation-row plan.');
    }
    return { schema, matrix, editor, mapped, datasetRoleWidth: blockRoles.length };
  }
  // Scalar role checks alone cannot detect an SD or N mapped from a different
  // native dataset or condition. Validate complete records against physical
  // blocks, using the same role-coordinate reader as the ordinary editor.
  function validateSummaryRoleBlocks(reader, projection, start, blockWidth) {
    const { cells, width } = projection;
    const columns = new Map(), rows = new Map();
    const requireMapping = (identities, key, value) => {
      if (identities.has(key) && identities.get(key) !== value) throw new Error('Inconsistent native summary record mapping.');
      identities.set(key, value);
    };
    const requireHeader = (row, col, expected) => {
      const index = cells[row][col];
      if (index !== null && index !== expected) throw new Error('Inconsistent native summary header mapping.');
    };
    const end = reader.categorical ? reader.headerRows + 1 : cells.length;
    for (let row = reader.headerRows; row < end; row++) {
      for (const block of reader.blocks) {
        const indices = reader.roles.map((_role, offset) => {
          const coordinate = reader.roleCoordinate(row, block.firstColumn, offset);
          return cells[coordinate.row][coordinate.column];
        });
        const first = indices[0], column = first % width, sourceRow = Math.floor(first / width);
        if (column < start || (column - start) % blockWidth || indices.some((index, offset) => index !== first + offset)) {
          throw new Error('Inconsistent native summary record mapping.');
        }
        requireMapping(columns, block.group ?? block.dataset, column);
        requireMapping(rows, reader.categorical ? block.condition ?? 0 : row, sourceRow);
        if (block.condition === undefined || block.condition === 0) requireHeader(0, block.firstColumn, column);
        if (block.condition !== undefined) requireHeader(1, block.firstColumn, sourceRow * width);
        if (!reader.categorical) {
          const prefixOffset = start - reader.prefixColumns;
          for (let col = 0; col < reader.prefixColumns; col++) {
            const physicalColumn = col + prefixOffset;
            if (cells[row][col] !== sourceRow * width + physicalColumn) throw new Error('Inconsistent native summary XY coordinate mapping.');
            requireHeader(0, col, physicalColumn);
          }
        }
      }
    }
    if (new Set(columns.values()).size !== columns.size || new Set(rows.values()).size !== rows.size) {
      throw new Error('Repeated native summary dataset or observation identity.');
    }
  }
  function sourceSchemaOf(tab) {
    const projection = tab?.dataBindings?.[0]?.projection;
    if (isSummaryProjection(projection)) {
      if (tab.linkedSourceSchema != null || !tab.linkedSourceData) {
        throw new Error('Invalid native summary source binding.');
      }
      const {matrix, schema} = validateSummaryProjection(tab.payload, tab.linkedSourceData, projection);
      const computed = tab.dataBindings[0].computed;
      const primary = computed ? computePrimaryData(matrix, computed, schema) : matrix;
      Shared.summaryData.withSourcePayload(tab.payload, schema, primary);
      return null;
    }
    const data = tab?.linkedSourceData || tab?.payload?.data;
    const canonical = normalizeSourceSchema(tab?.linkedSourceSchema, data);
    const projected = tab?.payload?.config?.inputData;
    const local = projected === undefined ? null : normalizeSourceSchema(projected, data);
    if (projected !== undefined && !local) throw new Error('Invalid typed source descriptor.');
    if (canonical && local && JSON.stringify(canonical) !== JSON.stringify(local)) {
      throw new Error('Linked summary schema conflicts with its owner projection.');
    }
    return canonical || local;
  }
  function sameSchema(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function sameValues(a, b) {
    return Array.isArray(b) && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  }
  function sameMatrix(a, b) {
    return Array.isArray(b) && a.length === b.length && a.every((row, r) => sameValues(row, b[r]));
  }
  function assertRawSourceAdmission(payload) {
    if (hasTypedInput(payload)) throw new Error('Typed summary sources require a certified linked projection.');
  }
  const rawOwnerTypes = Object.freeze(['box', 'heatmap', 'pca', 'scatter', 'line', 'hist', 'surface']);

  function canLinkPayload(source, targetType) {
    if (!source || hasTypedInput(source)) return false;
    const type = source.type;
    if (!rawOwnerTypes.includes(type)) return false;
    if (type === targetType) return true;
    if (type === 'box' && targetType === 'heatmap') return source.config?.tableFormat !== 'grouped';
    return type === 'heatmap' && targetType === 'box';
  }

  // Editable typed siblings reuse the certified summary projection. Keep
  // raw admission raw-only and computed primaries read-only.
  function canLinkEditableSummaryOwner(source, targetType) {
    if (!source || source.isWelcome || source.type !== targetType
      || !['scatter', 'line'].includes(targetType) || source.payload?.type !== targetType
      || source.prismBinding || !hasTypedInput(source.payload) || source.payload.config.xColumnFormat) return false;
    if (!Shared.summaryData?.supportsXYMeanRegression(targetType, source.payload.config.inputData)) return false;
    const binding = source.dataBindings?.[0];
    return source.datasetId
      ? binding?.role === 'primary' && binding.datasetId === source.datasetId
        && typeof binding.sourceKey === 'string' && !!binding.sourceKey
        && isSummaryProjection(binding.projection) && !binding.projection.hasRepeatedCells && !binding.computed
      : !source.dataBindings?.length && !!source.payload.sourceAxes?.sourceId;
  }

  function prepareLinkedSummaryTargetPayload(source, defaults, matrix = source?.data) {
    if (!source || !defaults || source.type !== defaults.type || !Array.isArray(matrix)
      || !Shared.summaryData?.supportsXYMeanRegression(source.type, source.config?.inputData)) {
      throw new Error('The linked summary input layout is not compatible with the target.');
    }
    const reader = Shared.summaryData.createSourceReader(source.config.inputData);
    return Shared.summaryData.createIndependentPayload(defaults, reader.schema, {
      rows: matrix.length - reader.headerRows, matrix
    });
  }

  function prepareLinkedTargetPayload(source, defaults) {
    if (!Array.isArray(source?.data) || !canLinkPayload(source, defaults?.type)) {
      throw new Error('The linked source input layout is not compatible with the target.');
    }
    const config = { ...defaults.config };
    const input = source.config || {};
    if (source.type === defaults.type) {
      // Use only fields read by the ordinary component's source-layout
      // hydration. Never copy colors, result caches, analysis or graph styles.
      const fields = source.type === 'box' ? ['tableFormat']
        : source.type === 'scatter' ? ['graphType', 'viewMode', 'tableFormat', 'replicates', 'xReplicates', 'groupLabels', 'xColumnFormat']
        : source.type === 'line' ? ['viewMode', 'tableFormat', 'replicates', 'groupLabels', 'xColumnFormat']
        : source.type === 'pca' ? ['tableFormat']
        : source.type === 'surface' ? ['axisMap'] : [];
      for (const field of fields) {
        if (input[field] !== undefined) config[field] = JSON.parse(JSON.stringify(input[field]));
      }
      if (source.type === 'box' || source.type === 'pca') {
        if (input.grouped && typeof input.grouped === 'object') {
          const keys = source.type === 'box' ? ['replicatesPerGroup', 'groups', 'conditions']
            : ['replicatesPerGroup', 'names', 'sampleLabels'];
          config.grouped = Object.fromEntries(keys.filter(key => input.grouped[key] !== undefined)
            .map(key => [key, JSON.parse(JSON.stringify(input.grouped[key]))]));
        }
      }
    }
    const payload = { ...defaults, config, data: copyMatrix(source.data) };
    delete payload.dataViews;
    delete payload.activeDataViewId;
    return payload;
  }

  // No external component may mutate the canonical dataset through get().
  // Freeze rows once; cell edits structurally share unchanged frozen rows.
  const immutableMatrix = data => Object.freeze(copyMatrix(data).map(row => Object.freeze(row)));
  // Reconcile optional identity evidence from several tabs of one source.
  // Missing metadata is not a vote for sequential IDs: a later sibling may
  // carry the authoritative observation identities. Normalize only after all
  // evidence is merged, so inferred values never overwrite explicit ones.
  function reconcileAxisMetadata(previous, incoming, axis) {
    const read = value => {
      if (value == null) return null;
      if (typeof value !== 'object' || Array.isArray(value)
        || (value.ids != null && !Array.isArray(value.ids))) {
        throw new TypeError(`Invalid linked source ${axis} identities.`);
      }
      return { ids: value.ids ?? null, nextId: value.nextId ?? null };
    };
    const left = read(previous), right = read(incoming);
    const ids = left?.ids ?? right?.ids ?? null;
    const nextId = left?.nextId ?? right?.nextId ?? null;
    if (left?.ids && right?.ids && (left.ids.length !== right.ids.length
      || left.ids.some((value, index) => value !== right.ids[index]))) {
      throw new Error(`Linked tabs contain conflicting source ${axis} identities.`);
    }
    if (left?.nextId != null && right?.nextId != null && left.nextId !== right.nextId) {
      throw new Error(`Linked tabs contain conflicting source ${axis} identities.`);
    }
    return ids || nextId != null ? {
      ...(ids ? { ids: ids.slice() } : {}),
      ...(nextId != null ? { nextId } : {})
    } : null;
  }

  const reconcileSourceRowMetadata = (previous, incoming) => reconcileAxisMetadata(previous, incoming, 'row');
  const reconcileSourceColumnMetadata = (previous, incoming) => reconcileAxisMetadata(previous, incoming, 'column');
  const matrixWidth = cells => cells.reduce((width, row) => Math.max(width, row.length), 0);
  const validatedSourceAxes = new WeakMap();
  function normalizeAxis(length, ids, nextId, axis) {
    const values = ids ?? Array.from({ length }, (_, index) => index);
    if (!Array.isArray(values) || values.length !== length) throw new TypeError(`Invalid source ${axis} identities.`);
    let minimumNext = validatedSourceAxes.get(values);
    if (minimumNext === undefined) {
      const seen = new Set();
      minimumNext = 0;
      for (const value of values) {
        if (!Number.isSafeInteger(value) || value < 0 || value === Number.MAX_SAFE_INTEGER || seen.has(value)) {
          throw new TypeError(`Invalid source ${axis} identities.`);
        }
        seen.add(value);
        minimumNext = Math.max(minimumNext, value + 1);
      }
    }
    if (nextId != null && (!Number.isSafeInteger(nextId) || nextId < minimumNext)) {
      throw new TypeError(`Invalid source ${axis} sequence.`);
    }
    const immutable = Object.isFrozen(values) ? values : Object.freeze(values.slice());
    validatedSourceAxes.set(immutable, minimumNext);
    return { ids: immutable, nextId: nextId ?? minimumNext };
  }
  // A physical source axis is independent of whether the source has one
  // owner or several. Linked records and ordinary owner transactions must
  // use the same allocation, retirement and history rules.
  function normalizeSourceAxes(data, metadata = {}) {
    const rows = normalizeAxis(data.length, metadata.rowIds, metadata.nextRowId, 'row');
    const columns = normalizeAxis(matrixWidth(data), metadata.columnIds, metadata.nextColumnId, 'column');
    return Object.freeze({ rowIds: rows.ids, nextRowId: rows.nextId,
      columnIds: columns.ids, nextColumnId: columns.nextId });
  }

  function validateSourceRevision(revision) {
    if (!Number.isSafeInteger(revision) || revision < 0) throw new TypeError('Invalid linked source revision.');
    return revision;
  }

  function reconcileSourceRevision(previous, incoming) {
    if (incoming == null) return previous ?? null;
    validateSourceRevision(incoming);
    if (previous != null && previous !== incoming) throw new Error('Linked tabs contain conflicting source revisions.');
    return incoming;
  }

  function immutableRecord(datasetId, revision, cells, rowIds, nextRowId, columnIds, nextColumnId, schema = null) {
    return Object.freeze({ id: datasetId, revision: validateSourceRevision(revision), cells,
      ...normalizeSourceAxes(cells, { rowIds, nextRowId, columnIds, nextColumnId }),
      ...(schema ? { schema: normalizeSourceSchema(schema, cells) } : {}) });
  }

  // Structural intent is supplied by the grid, never inferred from values or
  // editable titles. Positions are physical, including spare grid capacity.
  // A removed slot is retired; padding introduced by the editor gets new IDs.
  function planAxisMutation(ids, nextId, length, operation, axis) {
    if (!operation && length === ids.length) return { ids, nextId };
    let result = ids.slice();
    const allocate = count => Array.from({ length: count }, () => {
      if (nextId >= Number.MAX_SAFE_INTEGER) throw new RangeError('Source identity sequence exhausted.');
      return nextId++;
    });
    const grow = size => { if (size > result.length) result = result.concat(allocate(size - result.length)); };
    if (operation) {
      if (!Number.isSafeInteger(operation.beforeSize) || operation.beforeSize < 0) {
        throw new TypeError('Source mutation requires its physical pre-edit size.');
      }
      if (operation.kind === 'permutation') {
        const order = operation.oldByNew;
        if (!Array.isArray(order) || !order.length || new Set(order).size !== order.length
          || Array.from(order).some(index => !Number.isSafeInteger(index) || index < 0 || index >= order.length)) {
          throw new TypeError('Invalid source column permutation.');
        }
        if (order.length !== operation.beforeSize || order.length !== length) {
          throw new RangeError('Source permutation must cover its physical column axis.');
        }
        grow(order.length);
        result = order.map(index => result[index]);
      } else if (operation.kind === 'splice') {
        const { index, remove, insert } = operation;
        if (![index, remove, insert].every(value => Number.isSafeInteger(value) && value >= 0)
          || index > operation.beforeSize || remove > operation.beforeSize - index
          || operation.beforeSize - remove + insert > length) {
          throw new TypeError('Invalid source axis splice.');
        }
        result = result.slice(0, operation.beforeSize);
        grow(operation.beforeSize);
        result = result.slice(0, index).concat(allocate(insert), result.slice(index + remove));
      } else throw new TypeError('Unknown source axis mutation.');
    }
    grow(length);
    return normalizeAxis(length, result.slice(0, length), nextId, axis);
  }

  function planSourceAxes(previous, data, structure = null, rowOverride = {}) {
    const { rowIds, nextRowId } = rowOverride;
    if (structure && (!['row', 'column'].includes(structure.axis)
      || (structure.axis === 'row' && structure.kind !== 'splice')
      || (structure.axis === 'row' && rowIds != null))) {
      throw new TypeError('Invalid source structural mutation.');
    }
    if (rowIds != null && nextRowId != null && nextRowId < previous.nextRowId) {
      throw new RangeError('Source row identity sequence cannot move backwards.');
    }
    const rows = rowIds != null
      ? normalizeAxis(data.length, rowIds, nextRowId ?? previous.nextRowId, 'row')
      : planAxisMutation(previous.rowIds, previous.nextRowId, data.length,
        structure?.axis === 'row' ? structure : null, 'row');
    const columns = planAxisMutation(previous.columnIds, previous.nextColumnId, matrixWidth(data),
      structure?.axis === 'column' ? structure : null, 'column');
    return Object.freeze({ rowIds: rows.ids, nextRowId: rows.nextId,
      columnIds: columns.ids, nextColumnId: columns.nextId });
  }

  // Undo restores the original identities, not freshly allocated substitutes.
  // The sequence is a high-water mark, so a later branch of history cannot
  // accidentally allocate an identity belonging to an abandoned redo.
  function restoreSourceAxes(previous, data, { rowIds, columnIds }) {
    return normalizeSourceAxes(data, { rowIds, columnIds,
      nextRowId: (rowIds || []).reduce((next, id) => Math.max(next, id + 1), previous.nextRowId),
      nextColumnId: (columnIds || []).reduce((next, id) => Math.max(next, id + 1), previous.nextColumnId) });
  }

  // Independent sources keep their physical axes beside the canonical matrix
  // in the owner payload. The grid is a projection; visual positions and
  // spare capacity are never persisted as a separate identity registry.
  function readIndependentSourceAxes(payload) {
    const metadata = payload?.sourceAxes;
    if (metadata == null) return null;
    if (!Array.isArray(payload.data) || metadata.version !== 1
      || !Array.isArray(metadata.rowIds) || !Array.isArray(metadata.columnIds)
      || !Number.isSafeInteger(metadata.nextRowId) || !Number.isSafeInteger(metadata.nextColumnId)) {
      throw new TypeError('Invalid independent source axes.');
    }
    const hasSource = Object.hasOwn(metadata, 'sourceId') || Object.hasOwn(metadata, 'revision');
    if (hasSource && (typeof metadata.sourceId !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(metadata.sourceId)
      || !Number.isSafeInteger(metadata.revision) || metadata.revision < 0)) {
      throw new TypeError('Invalid independent source revision or identity.');
    }
    return Object.freeze({ version: 1, ...normalizeSourceAxes(payload.data, metadata),
      ...(hasSource ? { sourceId: metadata.sourceId, revision: metadata.revision } : {}) });
  }

  // ROC graph roles belong to the imported graph's owner matrix. A linked
  // projection can combine several physical source columns into one graph
  // column, so keep that owner axis beside the binding while physical source
  // evidence remains on the canonical linked record.
  function normalizeOwnerRoleAxes(payload, metadata) {
    if (metadata == null) return null;
    if (payload?.type !== 'roc' || !Array.isArray(payload.data) || metadata.version !== 1
      || typeof metadata.sourceIdentity !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(metadata.sourceIdentity)
      || !Number.isSafeInteger(metadata.sourceRevision) || metadata.sourceRevision < 0) {
      throw new TypeError('Invalid linked ROC owner role axes.');
    }
    const columns = normalizeAxis(matrixWidth(payload.data), metadata.columnIds,
      metadata.nextColumnId, 'ROC owner role column');
    return Object.freeze({ version: 1, sourceIdentity: metadata.sourceIdentity,
      sourceRevision: metadata.sourceRevision, columnIds: columns.ids, nextColumnId: columns.nextId });
  }

  function captureOwnerRoleAxes(payload, primary) {
    if (payload?.type !== 'roc' || !sameOwnerSourceValues(primary, payload.data)
      || primary.length !== payload.data.length) return null;
    const axes = readIndependentSourceAxes(payload);
    if (!axes?.sourceId) return null;
    const roleSourceIdentity = payload.config?.rocAnalysisRoles?.sourceIdentity;
    if (roleSourceIdentity && roleSourceIdentity !== axes.sourceId) return null;
    const width = matrixWidth(primary);
    if (width > axes.columnIds.length) return null;
    const columnIds = axes.columnIds.slice(0, width);
    return normalizeOwnerRoleAxes({ ...payload, data: primary }, { version: 1, sourceIdentity: axes.sourceId,
      sourceRevision: axes.revision, columnIds, nextColumnId: axes.nextColumnId });
  }

  function readBoundOwnerRoleAxes(payload, binding) {
    return normalizeOwnerRoleAxes(payload, binding?.ownerRoleAxes);
  }

  function validateBoundOwnerRoleAxes(payload, binding, record) {
    if (!binding?.ownerRoleAxes) return;
    const projected = projectData(record.cells, binding.projection);
    const primary = binding.computed
      ? computePrimaryData(projected, binding.computed, payload.config?.inputData) : projected;
    normalizeOwnerRoleAxes({ ...payload, data: primary }, binding.ownerRoleAxes);
  }

  // Physical source identities are independent of the graph's numerical
  // interpretation. ROC shares the source-axis lifetime with XY owners, but
  // does not acquire XY summary, prediction or legend-role semantics.
  function supportsIndependentSourceAxes(type, payload) {
    return type === 'scatter' || type === 'line' || type === 'roc'
      || (type === 'heatmap' && payload?.config?.matrixInputRoles === 'labelled');
  }

  function withoutIndependentSourceAxes(payload) {
    if (!payload || !Object.hasOwn(payload, 'sourceAxes')) return payload;
    const result = { ...payload };
    delete result.sourceAxes;
    return result;
  }

  // A mounted editor may materialize empty cells for scrolling, column
  // movement or minimum dimensions. Only an explicit source operation
  // changes canonical geometry. Never infer identity from that capacity.
  const sourceCellPresent = value => value !== '' && value != null;

  function occupiedSourceShape(matrix) {
    let rows = 0, cols = 0;
    for (let r = 0; r < matrix.length; r++) {
      const row = matrix[r];
      for (let c = row.length - 1; c >= 0; c--) {
        if (sourceCellPresent(row[c])) {
          rows = r + 1;
          cols = Math.max(cols, c + 1);
          break;
        }
      }
    }
    return { rows, cols };
  }

  function projectSourceHistoryMatrix(matrix, rowLengths) {
    if (!Array.isArray(rowLengths) || rowLengths.some(width => !Number.isSafeInteger(width) || width < 0)) {
      throw new TypeError('Invalid source history geometry.');
    }
    for (let r = 0; r < matrix.length; r++) {
      if (matrix[r].slice(rowLengths[r] ?? 0).some(sourceCellPresent)) {
        throw new Error('Source history projection would discard an entered value.');
      }
    }
    return rowLengths.map((width, r) => Array.from({length: width}, (_, c) =>
      c < (matrix[r]?.length || 0) ? matrix[r][c] : ''));
  }

  // Preserve the exact admitted row shapes during ordinary capture. The
  // owner can still admit meaningful newly entered cells beyond that shape.
  // Explicit blank source slots are retained; purely visual padding is not.
  function projectIndependentCapture(previous, matrix) {
    const axes = readIndependentSourceAxes(previous);
    if (!axes) return matrix;
    return projectSourceCapture(previous.data, matrix);
  }

  // The admitted matrix can be an explicit replacement rather than an
  // existing axis-bearing owner. Preserve its exact row geometry, admitting
  // actual source values supplied by the component's header normalization.
  function projectSourceCapture(source, matrix) {
    const occupied = occupiedSourceShape(matrix);
    const rows = Math.max(source.length, occupied.rows);
    const result = Array.from({length: rows}, (_, r) => {
      const row = matrix[r] || [], prior = source[r] || [];
      let width = prior.length;
      for (let c = row.length - 1; c >= width; c--) {
        if (sourceCellPresent(row[c])) { width = c + 1; break; }
      }
      return Array.from({length: width}, (_, c) => {
        if (c >= row.length) {
          if (sourceCellPresent(prior[c])) throw new Error('Canonical source capture omitted an entered cell.');
          return c < prior.length ? prior[c] : '';
        }
        // Padding can materialize a previously absent/empty cell without a
        // source edit. Explicit cell commits remain responsible for its type.
        return !sourceCellPresent(row[c]) && c < prior.length && !sourceCellPresent(prior[c])
          ? prior[c] : row[c];
      });
    });
    return sameMatrix(source, result) ? source : result;
  }

  // Physical source geometry does not require persistent occurrence IDs.
  // Apply the editor command to the admitted source, not its padded grid.
  // Preserve ragged rows and explicit blank slots; only newly inserted slots
  // acquire blank values. The same geometry is supplied to Raw DataViews.
  function projectOrdinaryEditorStructure(source, matrix, structure) {
    const {axis, kind, beforeSize} = structure;
    const width = source.reduce((max,row)=>Math.max(max,row.length),0);
    const size = axis === 'row' ? source.length : width;
    if (!['row','column'].includes(axis) || !Number.isSafeInteger(beforeSize)
      || beforeSize < size) throw new RangeError('Invalid ordinary source structure.');
    let expected;
    if (kind === 'splice') {
      const {index, remove, insert} = structure;
      if (![index,remove,insert].every(value=>Number.isSafeInteger(value)&&value>=0)
        || index > beforeSize || remove > beforeSize-index) throw new TypeError('Invalid source splice.');
      if (axis === 'row') {
        expected = source.slice();
        if (insert) while (expected.length < index) expected.push([]);
        expected.splice(index,remove,...Array.from({length:insert},()=>Array(width).fill('')));
      } else {
        expected = source.map(row=>{
          const next = row.slice();
          // Insertion beyond an admitted row does not widen unrelated ragged
          // rows. The longest rows own an explicitly extended column extent.
          if (insert && row.length === width) while (next.length < index) next.push('');
          if (index <= next.length) next.splice(index,remove,...Array(insert).fill(''));
          return next;
        });
      }
    } else if (axis === 'column' && kind === 'permutation') {
      const order = structure.oldByNew;
      if (!Array.isArray(order) || order.length !== beforeSize || new Set(order).size !== beforeSize
        || order.some(value=>!Number.isSafeInteger(value)||value<0||value>=beforeSize)) {
        throw new TypeError('Invalid source column permutation.');
      }
      expected = source.map(row=>{
        const extent = order.reduce((last,old,index)=>old<row.length?index+1:last,0);
        return order.slice(0,extent).map(old=>old<row.length?row[old]:'');
      });
    } else throw new TypeError('Unknown ordinary source structure.');
    // Validate the physical endpoint before projecting; a capacity-only cell
    // must never hide an entered observation outside the planned geometry.
    projectSourceHistoryMatrix(matrix,expected.map(row=>row.length));
    return projectSourceCapture(expected,matrix);
  }

  // Translate a physical editor splice/permutation to its admitted source
  // extent. This invokes the same axis planner as linked records; no spare
  // capacity is allocated or persisted merely because the grid is wider.
  function planIndependentEditorStructure(before, matrix, structure) {
    const occupied = occupiedSourceShape(matrix);
    const axis = structure.axis;
    const oldSize = before[`${axis}Ids`]?.length;
    if (!Number.isSafeInteger(oldSize) || !Number.isSafeInteger(structure.beforeSize)
      || structure.beforeSize < oldSize) throw new RangeError('Invalid independent physical source structure.');
    let size, operation;
    if (structure.kind === 'splice') {
      const {index, remove, insert} = structure;
      if (![index, remove, insert].every(value => Number.isSafeInteger(value) && value >= 0)
        || index > structure.beforeSize || remove > structure.beforeSize - index) throw new TypeError('Invalid source axis splice.');
      const at = Math.min(index, oldSize);
      const removed = Math.min(remove, oldSize - at);
      const inserted = insert ? insert + Math.max(0, index - oldSize) : 0;
      size = oldSize - removed + inserted;
      operation = {axis,kind:'splice',beforeSize:oldSize,index:at,remove:removed,insert:inserted};
    } else if (axis === 'column' && structure.kind === 'permutation') {
      const order = structure.oldByNew;
      if (!Array.isArray(order) || order.length !== structure.beforeSize
        || new Set(order).size !== order.length || order.some(value => !Number.isSafeInteger(value) || value < 0 || value >= order.length)) {
        throw new TypeError('Invalid independent column permutation.');
      }
      size = order.reduce((last, value, index) => value < oldSize ? index + 1 : last, 0);
      size = Math.max(size, occupied.cols);
      if (size > order.length) throw new RangeError('Source permutation omitted entered columns.');
      let spare = oldSize;
      operation = size ? {axis,kind:'permutation',beforeSize:size,
        oldByNew:order.slice(0,size).map(value=>value<oldSize?value:spare++)} : null;
    } else throw new TypeError('Unknown independent source structure.');
    const rows = Math.max(occupied.rows, axis === 'row' ? size : before.rowIds.length);
    const cols = Math.max(occupied.cols, axis === 'column' ? size : before.columnIds.length);
    const data = projectSourceHistoryMatrix(matrix, Array(rows).fill(cols));
    return { data, axes: planSourceAxes(before,data,operation) };
  }

  function bindIndependentRawView(payload){
    if(!payload?.dataViews) return payload;
    if(!Shared.dataViewPersistence&&typeof require==='function') require('./dataViewPersistence.js');
    return Shared.dataViewPersistence.bindCanonicalRawMatrix(payload);
  }

  // A source-lifetime transfer preserves user intent, not the numerical
  // authority of a result generated for another source. Dataset tokens name
  // physical role IDs, never headers, display indices or fitted values.
  // A missing physical role is intentionally left unavailable.
  function parseXYSourceDatasetId(value) {
    let token;
    try { token = JSON.parse(value); } catch { return null; }
    if (!Array.isArray(token) || token.length !== 4
      || token[0] !== 'xy-source-dataset-v1' || typeof token[1] !== 'string' || !token[1]
      || !['raw','summary'].includes(token[2]) || !Array.isArray(token[3])
      || !token[3].length || token[3].some(id => !Number.isSafeInteger(id) || id < 0)
      || new Set(token[3]).size !== token[3].length || JSON.stringify(token) !== value
      || (token[2] === 'raw' && token[3].some((id,index) => index > 0 && id <= token[3][index-1]))) return null;
    return token;
  }

  function remapXYSourceDatasetId(value, previousId, nextId, columnMap = null) {
    const token = parseXYSourceDatasetId(value);
    if (!token || token[1] !== previousId) return value;
    const roles = columnMap ? token[3].map(id => columnMap.get(id)) : token[3].slice();
    if (roles.some(id => !Number.isSafeInteger(id) || id < 0)
      || new Set(roles).size !== roles.length) return value;
    if (token[2] === 'raw') roles.sort((a,b) => a-b);
    return JSON.stringify([token[0],nextId,token[2],roles]);
  }

  function transferXYSourcePreferences(payload, previousId, nextId, columnMap = null) {
    if (!['scatter','line'].includes(payload?.type) || !previousId || previousId === nextId) return payload;
    const field = payload.type === 'scatter' ? 'stats' : 'regression';
    const preferences = payload.config?.[field];
    const settings = preferences?.predictionSettings;
    let next = payload;
    if (Array.isArray(settings?.datasetIds)) {
      const datasetIds = settings.datasetIds.map(value => remapXYSourceDatasetId(value, previousId, nextId, columnMap));
      // A malformed mixed-source selection must not silently collapse two
      // distinct requests into one. Keep the unproven selection unavailable.
      if (new Set(datasetIds).size !== datasetIds.length) throw new Error('Ambiguous XY prediction selection during source transfer.');
      if (datasetIds.some((value,index) => value !== settings.datasetIds[index])) {
        next = { ...next, config:{...next.config,[field]:{...preferences,
          predictionSettings:{...settings,datasetIds}}} };
      }
    }
    if (next.config?.legendMembership) {
      const membership = Shared.datasetPresentation.legendOccurrences.transfer(
        next.config.legendMembership, previousId, nextId, columnMap);
      next = { ...next, config: { ...next.config, legendMembership: membership } };
    }
    if (next.config?.legendText) {
      const legendText = Shared.datasetPresentation.legendOccurrences.transferText(
        next.config.legendText, previousId, nextId, columnMap);
      next = { ...next, config: { ...next.config, legendText } };
    }
    const legend = Shared.datasetPresentation?.legendOccurrences;
    if (legend?.hasFonts(next.config?.fontStyles)) {
      const fontStyles = legend.transferFonts(next.config.fontStyles, previousId, nextId, columnMap);
      next = { ...next, config: { ...next.config, fontStyles } };
    }
    if (next.config?.prismDatasetPresentation?.some(record=>record.sourceDatasetId)) {
      const records = next.config.prismDatasetPresentation.map(record=>record.sourceDatasetId
        ? {...record,sourceDatasetId:remapXYSourceDatasetId(record.sourceDatasetId,previousId,nextId,columnMap)} : record);
      next = {...next,config:{...next.config,prismDatasetPresentation:records}};
    }
    const graph = next.dataViews;
    if (!Array.isArray(graph?.views)) return next;
    const key = payload.type + ':predictions';
    let changed = false;
    const views = graph.views.map(view => {
      if (view.kind !== 'derived' || view.computationKey !== key
        || view.transformSpec?.type !== 'xy-predictions' || view.sourceDataStale === true) return view;
      changed = true;
      return {...view,sourceDataStale:true};
    });
    if (!changed) return next;
    const active = next.activeDataViewId || graph.activeViewId;
    const staleActive = views.some(view => view.id === active && view.sourceDataStale === true);
    return {...next,dataViews:{...graph,views,...(staleActive?{activeViewId:'raw'}:{})},
      ...(staleActive?{activeDataViewId:'raw'}:{})};
  }

  function transferSourcePreferences(payload, previousId, nextId, columnMap = null) {
    if (payload?.type !== 'roc') return transferXYSourcePreferences(payload, previousId, nextId, columnMap);
    const roles = payload.config?.rocAnalysisRoles;
    if (!roles || roles.sourceIdentity !== previousId || previousId === nextId) return payload;
    const map = id => columnMap ? columnMap.get(id) : id;
    const outcome = map(roles.outcomeColumnId);
    if (roles.comparisonColumnIds != null && (!Array.isArray(roles.comparisonColumnIds)
      || roles.comparisonColumnIds.length !== 2)) return payload;
    const comparison = roles.comparisonColumnIds?.map(map) ?? null;
    const valid = id => Number.isSafeInteger(id) && id >= 0;
    if (!valid(outcome) || (comparison && (!comparison.every(valid)
      || new Set([outcome, ...comparison]).size !== 3))) return payload;
    return { ...payload, config: { ...payload.config, rocAnalysisRoles: {
      sourceIdentity: nextId, outcomeColumnId: outcome, comparisonColumnIds: comparison
    } } };
  }

  function withIndependentSourceAxes(previous, payload, mutation = null) {
    if (!Array.isArray(payload?.data)) return withoutIndependentSourceAxes(payload);
    // The topology transaction has already proved and prepared the exact
    // canonical source record. This is a transfer, not a cell edit.
    if (mutation?.kind === 'ownership') {
      const axes = readIndependentSourceAxes(payload);
      return axes ? bindIndependentRawView({ ...payload, sourceAxes: axes }) : withoutIndependentSourceAxes(payload);
    }
    // Independent duplication preserves the source's physical axis shape
    // and allocator history, but begins a distinct source lifetime. Do not
    // confuse a copied matrix with the explicitly shared linked-source store.
    if (mutation?.kind === 'fork') {
      const axes = readIndependentSourceAxes(payload) || normalizeSourceAxes(payload.data);
      const sourceId = id();
      return bindIndependentRawView({ ...transferSourcePreferences(payload,axes.sourceId,sourceId),
        sourceAxes: Object.freeze({ version: 1,
          ...normalizeSourceAxes(payload.data, axes), sourceId, revision: 0 }) });
    }
    const existing = previous?.type === payload.type ? readIndependentSourceAxes(previous) : null;
    if (!existing && !mutation) {
      // Legacy documents remain unchanged until an explicit source edit.
      const incoming = readIndependentSourceAxes(payload);
      return incoming ? bindIndependentRawView({ ...payload, sourceAxes: incoming }) : payload;
    }
    const before = existing || normalizeSourceAxes(Array.isArray(previous?.data) && previous.type === payload.type
      ? previous.data : payload.data);
    let next, restored = null;
    switch (mutation?.kind || 'edit') {
      case 'edit':
        if (mutation?.structure) {
          const planned = planIndependentEditorStructure(before,payload.data,mutation.structure);
          payload = { ...payload, data: planned.data };
          next = planned.axes;
        } else {
          if (!mutation && existing) payload = { ...payload, data: projectIndependentCapture(previous,payload.data) };
          next = planSourceAxes(before, payload.data);
        }
        break;
      case 'replace':
        // A whole-source replacement retires all prior identities, even if
        // its values happen to be identical. History can restore them.
        next = planSourceAxes({ rowIds: [], columnIds: [],
          nextRowId: before.nextRowId, nextColumnId: before.nextColumnId }, payload.data);
        break;
      case 'restore': {
        if (mutation.rowLengths) {
          payload = { ...payload, data: projectSourceHistoryMatrix(payload.data, mutation.rowLengths) };
        }
        restored = readIndependentSourceAxes({ data: payload.data, sourceAxes: mutation.axes });
        if (!restored) throw new TypeError('Source history requires explicit axes.');
        next = restoreSourceAxes({ ...before,
          nextRowId: Math.max(before.nextRowId, restored.nextRowId),
          nextColumnId: Math.max(before.nextColumnId, restored.nextColumnId) }, payload.data, restored);
        break;
      }
      default: throw new TypeError('Unknown independent source mutation.');
    }
    // A source revision is evidence of canonical input, not a render or
    // calculation generation. Capture of identical data must not advance it.
    const changed = !existing || mutation?.kind === 'replace' || mutation?.kind === 'restore'
      || sourceAxisChanged(before, next, 'row') || sourceAxisChanged(before, next, 'column')
      || before.nextRowId !== next.nextRowId || before.nextColumnId !== next.nextColumnId
      || (previous.data !== payload.data && !sameMatrix(previous.data, payload.data));
    const sourceId = mutation?.kind === 'replace' ? id()
      : restored ? (restored.sourceId || id()) : (existing?.sourceId || (mutation ? id() : null));
    const revision = Math.max(existing?.revision ?? -1, restored?.revision ?? -1) + (changed ? 1 : 0);
    return bindIndependentRawView({ ...payload, sourceAxes: Object.freeze({ version: 1, ...next,
      ...(sourceId ? { sourceId, revision: Math.max(0, revision) } : {}) }) });
  }

  // Canonical source values are independent of spare editor capacity and
  // the representation of an unentered cell. This is the same proof at
  // both linked owner admission and live grid projection. Entered values
  // (including zero, false and whitespace) remain exactly typed.
  function sameOwnerSourceValues(left,right) {
    if(!Array.isArray(left)||!left.every(Array.isArray)
      ||!Array.isArray(right)||!right.every(Array.isArray)) return false;
    if(left===right) return true;
    for(let r=0;r<Math.max(left.length,right.length);r++){
      const before=left[r]||[],after=right[r]||[];
      for(let c=0;c<Math.max(before.length,after.length);c++){
        const a=before[c],b=after[c];
        if(!Object.is(a,b)&&(sourceCellPresent(a)||sourceCellPresent(b))) return false;
      }
    }
    return true;
  }

  // Resolve only actual canonical coordinates. A native projection can
  // contain local labels, padding or several physical sources in one editor
  // column. Such coordinates have no unambiguous single-axis identity.
  // Never manufacture an ID from their position or from editable labels.
  function resolveOwnerSourceAxes(payload, binding = null, record = null) {
    if (!Array.isArray(payload?.data)) return null;
    if (!binding && !record) {
      const axes = readIndependentSourceAxes(payload);
      if (!axes?.sourceId) return null;
      return Object.freeze({ sourceIdentity: axes.sourceId, sourceRevision: axes.revision,
        rowIds: axes.rowIds, columnIds: axes.columnIds });
    }
    if (!record || binding?.datasetId !== record.id || binding.role !== 'primary') return null;
    // Reduction rows/columns are many-to-one role sets, not physical source
    // coordinates. The generic one-to-one projection cannot describe them.
    if (binding.computed?.version === 5) return null;
    const projection = binding.projection;
    if (projection && ((projection.sourceRowIds && !sameValues(projection.sourceRowIds, record.rowIds))
      || (projection.sourceColumnIds && !sameValues(projection.sourceColumnIds, record.columnIds)))) return null;
    const projected = projectData(record.cells, projection);
    const primary = binding.computed ? computePrimaryData(projected, binding.computed, payload.config?.inputData) : projected;
    const rawXY=['scatter','line'].includes(payload.type)&&!hasTypedInput(payload)&&!binding.computed;
    // Raw XY owners may capture the allocated grid width while an
    // analysis view is present. That does not change scientific geometry.
    // Keep every committed observation row; extra empty cells have no
    // physical identity. Typed/computed projections retain their existing
    // exact schema and matrix proof.
    if(rawXY
      ? primary.length>payload.data.length||!sameOwnerSourceValues(primary,payload.data)
      : !sameMatrix(preserveViewDataShape(primary,payload.data),payload.data)) return null;
    const rows = payload.data.length, cols = matrixWidth(payload.data);
    const rowIds = [], columnIds = [];
    if (!projection) {
      for (let r = 0; r < rows; r++) rowIds.push(record.rowIds[r] ?? null);
      for (let c = 0; c < cols; c++) columnIds.push(record.columnIds[c] ?? null);
    } else {
      const width = projection.width;
      const one = indices => indices.size === 1 ? indices.values().next().value : null;
      const headerRows = projection.rowPlan?.headerRows ?? 1;
      for (let r = 0; r < rows; r++) {
        const candidates = new Set((projection.cells[r] || []).filter(index => index !== null)
          .map(index => record.rowIds[Math.floor(index / width)]));
        rowIds.push(one(candidates));
      }
      for (let c = 0; c < cols; c++) {
        const candidates = new Set();
        for (let r = headerRows; r < projection.cells.length; r++) {
          const index = projection.cells[r]?.[c];
          if (index != null) candidates.add(record.columnIds[index % width]);
        }
        // An empty source with no admitted observation cannot supply a
        // scientific dataset identity merely through a visible title.
        columnIds.push(one(candidates));
      }
    }
    // A repeated physical identity is not a one-to-one projection. Refuse
    // both aliases rather than letting an observation or dataset claim it.
    const uniqueAxis = ids => {
      const counts = new Map();
      for (const id of ids) if (id != null) counts.set(id, (counts.get(id) || 0) + 1);
      return Object.freeze(ids.map(id => counts.get(id) === 1 ? id : null));
    };
    const evidence = Object.freeze({ sourceIdentity: record.id, sourceRevision: record.revision,
      rowIds: uniqueAxis(rowIds), columnIds: uniqueAxis(columnIds) });
    const ownerRoles = readBoundOwnerRoleAxes(payload, binding);
    return ownerRoles ? Object.freeze({ ...evidence, roleIdentity: ownerRoles.sourceIdentity,
      roleRevision: ownerRoles.sourceRevision, roleColumnIds: ownerRoles.columnIds }) : evidence;
  }

  // A grid snapshot can expose canonical source axes only when its physical
  // values still represent the committed owner source. Empty editor capacity
  // is not a source coordinate; a changed or omitted entered cell is stale.
  function resolveOwnerProjectionAxes(payload, matrix, binding = null, record = null) {
    const evidence = resolveOwnerSourceAxes(payload, binding, record);
    return evidence&&sameOwnerSourceValues(payload.data,matrix)?evidence:null;
  }

  function sourceAxisChanged(before, after, axis) {
    const previous = before[`${axis}Ids`], next = after[`${axis}Ids`];
    return previous !== next && (previous.length !== next.length || previous.some((id, i) => id !== next[i]));
  }

  // A cell edit may grow the canonical source, but untouched spreadsheet
  // capacity is not part of that edit. This is only used when a new physical
  // column is needed; normal edits retain the sparse commit path.
  function planExpandedCellEdits(record, current, changes) {
    let rows = record.rowIds.length, cols = record.columnIds.length;
    for (const { row, col } of changes) {
      if (!Number.isSafeInteger(row) || !Number.isSafeInteger(col) || row < 0 || col < 0
        || !Array.isArray(current[row]) || col >= current[row].length) {
        throw new RangeError('Cannot map linked grid edit to physical source coordinates.');
      }
      const value = current[row][col];
      assertScalar(value);
      if (isMeaningfulCell(value)) {
        rows = Math.max(rows, row + 1);
        cols = Math.max(cols, col + 1);
      }
    }
    const data = Array.from({ length: rows }, (_, row) =>
      Array.from({ length: cols }, (_, col) => col < (record.cells[row]?.length || 0) ? record.cells[row][col] : ''));
    for (const { row, col } of changes) {
      if (row < rows && col < cols) data[row][col] = current[row][col];
    }
    return data;
  }

  // A view row is identified by its source observation and projection block,
  // never by its current screen index. Removed local rows remain available to
  // source undo/redo and to independent graph-local history.
  function defaultLocalRow(block, rowId) {
    return block.local.map((value, col) => block.generators?.[col] ? `${block.generators[col]}${rowId}` : value);
  }

  function projectRows(projection, record) {
    if (!projection?.rowPlan) return projection;
    const plan = projection.rowPlan;
    const oldKeys = plan.keys || [];
    const locals = { ...(projection.detachedLocalRows || {}) };
    oldKeys.forEach((key, index) => { locals[key] = projection.local[plan.headerRows + index]; });
    const cells = projection.cells.slice(0, plan.headerRows).map(row => row.slice());
    const local = projection.local.slice(0, plan.headerRows).map(row => row.slice());
    const keys = [];
    const rows = [];
    plan.blocks.forEach((block, blockIndex) => {
      const hidden = new Set(block.hidden);
      for (let sourceRow = 1; sourceRow < record.cells.length; sourceRow++) {
        const rowId = record.rowIds[sourceRow];
        if (hidden.has(rowId) && !(block.visibilityColumns || block.columns).some(column => Number.isInteger(column)
          && record.cells[sourceRow][column] != null && record.cells[sourceRow][column] !== '')) continue;
        rows.push({ sourceRow, rowId, block, blockIndex });
      }
    });
    if (plan.order === 'source') rows.sort((left, right) => left.sourceRow - right.sourceRow || left.blockIndex - right.blockIndex);
    for (const { sourceRow, rowId, block, blockIndex } of rows) {
      const key = `${blockIndex}:${rowId}`;
      keys.push(key);
      cells.push(block.columns.map(column => column === null ? null
        : (typeof column === 'object' ? column.header * projection.width + column.col : sourceRow * projection.width + column)));
      local.push(locals[key] ? locals[key].slice() : defaultLocalRow(block, rowId));
      delete locals[key];
    }
    for (const [key, values] of Object.entries(locals)) {
      const [blockIndex, rowId] = key.split(':').map(Number), block = plan.blocks[blockIndex];
      const defaults = defaultLocalRow(block, rowId);
      if (values.every((value, col) => Object.is(value, defaults[col]))) delete locals[key];
    }
    return { ...projection, cells, local, detachedLocalRows: locals, rowPlan: { ...plan, keys, sourceRowIds: record.rowIds } };
  }

  // XY summary rows have the same physical observation identity as raw XY
  // rows. Categorical summary editors transpose the statistic roles and cannot
  // use a row splice. Admit only complete, unambiguous XY row projections.
  function describeSummaryRows(projection, data, schema) {
    if (!['xy', 'xy-labelled'].includes(schema?.layout) || projection.cells.length < 2) return null;
    const sourceRowIds = projection.sourceRowIds;
    if (!Array.isArray(sourceRowIds) || sourceRowIds.length !== data.length) return null;
    normalizeAxis(data.length, sourceRowIds, undefined, 'row');
    const { width, cells } = projection;
    const columns = cells[1].map(index => index === null ? null : index % width);
    if (columns.some(col => col === null) || new Set(columns).size !== columns.length) return null;
    let previous = 0;
    const visible = new Set();
    for (const row of cells.slice(1)) {
      const sourceRow = Math.floor(row[0] / width);
      if (sourceRow <= previous || sourceRow >= data.length || row.length !== columns.length
        || row.some((index, col) => index !== sourceRow * width + columns[col])) return null;
      previous = sourceRow;
      visible.add(sourceRow);
    }
    // Any omitted observation must be unused physical capacity, not data
    // hidden by a graph-specific selection. The shared plan preserves it.
    if (data.some((row, index) => index > 0 && !visible.has(index)
      && row.some(value => value != null && value !== ''))) return null;
    const described = describeRows({ ...projection, rowPlan: undefined }, { tableType: 'xy' });
    if (described.rowPlan?.blocks.length !== 1 || described.rowPlan.headerRows !== 1) return null;
    return bindDescribedRowPlan(described.rowPlan, sourceRowIds);
  }

  // A categorical editor column is a native dataset/condition pair. The
  // canonical axes remain physical statistic blocks and observation rows.
  // Only fully mapped, source-ordered condition labels can be spliced.
  function describeCategoricalAxes(payload, binding, record) {
    const projection = binding?.projection;
    if (!isSummaryProjection(projection) || projection.rowPlan || payload?.type !== 'box'
      || !sameValues(record.rowIds, projection.sourceRowIds)
      || (projection.sourceColumnIds && !sameValues(record.columnIds, projection.sourceColumnIds))) return null;
    const reader = Shared.summaryData.createSourceReader(payload.config.inputData);
    if (!reader.categorical || !reader.rowOriented) return null;
    const grouped = reader.schema.layout === 'grouped';
    const { width, cells } = projection;
    const conditions = reader.schema.conditionsPerGroup || 1;
    const sourceRows = reader.blocks.slice(0, conditions).map(block =>
      Math.floor(cells[reader.headerRows][block.firstColumn] / width));
    if (sourceRows.some((row, i) => row < 1 || row >= record.rowIds.length
      || (i > 0 && row <= sourceRows[i - 1]))) return null;
    const groups = reader.columnGroups.map(group => {
      const column = cells[reader.headerRows][group.startCol] % width;
      return { column, id: record.columnIds[column], header: cells[0][group.startCol], local: projection.local[0][group.startCol] };
    });
    const nativeConditions = grouped && projection.summaryRoles[0] === 'label'
      && reader.blocks.every(block => cells[1][block.firstColumn] === sourceRows[block.condition] * width);
    if (reader.blocks.some(block => cells[reader.headerRows][block.firstColumn]
      !== sourceRows[block.condition ?? 0] * width + groups[block.group ?? block.dataset].column)) return null;
    return { reader, grouped, groups, sourceRows, prefix: projection.summaryRoles[0] === 'label' ? 1 : 0,
      conditionIds: sourceRows.map(row => record.rowIds[row]),
      conditionsEditable: nativeConditions,
      datasetsEditable: (!grouped || nativeConditions) && groups.every(group => group.header === group.column) };
  }

  // XY editors retain physical observation rows. Their columns are complete
  // native role blocks, not one dataset/condition pair per column.
  function describeXYDatasetAxes(payload, binding, record) {
    const projection = binding?.projection;
    if (!isSummaryProjection(projection) || !projection.rowPlan
      || !['scatter', 'line'].includes(payload?.type)
      || !sameValues(record.rowIds, projection.sourceRowIds)
      || !sameValues(record.columnIds, projection.sourceColumnIds)) return null;
    // Detached observation metadata is indexed in the previous editor geometry.
    // Until row/column history composition supports it, do not discard it.
    if (Object.keys(projection.detachedLocalRows || {}).length
      || Object.keys(projection.detachedExclusions || {}).length) return null;
    const reader = Shared.summaryData.createSourceReader(payload.config.inputData);
    if (reader.categorical || projection.rowPlan.blocks.length !== 1) return null;
    const columns = projection.rowPlan.blocks[0].columns;
    const groups = reader.blocks.map(block => {
      const column = columns[block.firstColumn];
      return { column, id: record.columnIds[column], header: projection.cells[0][block.firstColumn] };
    });
    const prefix = projection.summaryRoles.indexOf('mean'), span = reader.roles.length;
    const editorPrefix = reader.prefixColumns, prefixOffset = prefix - editorPrefix;
    if (prefixOffset < 0 || columns.slice(0, editorPrefix).some((col, i) => col !== i + prefixOffset)
      || groups.some(group => !Number.isSafeInteger(group.column) || group.column < prefix
        || (group.column - prefix) % span || group.column + span > record.columnIds.length
        || group.header !== group.column)
      || reader.blocks.some((block, i) => reader.roles.some((_role, offset) =>
        columns[block.firstColumn + offset] !== groups[i].column + offset))) return null;
    return { reader, groups, prefix, datasetsEditable: true, conditionsEditable: false };
  }

  function describeSummaryAxisOwners(owners, record, axis) {
    if (!['condition', 'dataset'].includes(axis) || !owners.length) return null;
    const layouts = new Map();
    let first;
    for (const member of owners) {
      if (member.dataBindings?.[0]?.computed) return null;
      const layout = describeCategoricalAxes(member.payload, member.dataBindings[0], record)
        || (axis === 'dataset' ? describeXYDatasetAxes(member.payload, member.dataBindings[0], record) : null);
      if (!layout || !(axis === 'condition' ? layout.conditionsEditable : layout.datasetsEditable)
        || (first && (first.reader.categorical !== layout.reader.categorical || first.prefix !== layout.prefix
          || !sameSchema(first.reader.schema.format, layout.reader.schema.format)
          || (layout.reader.categorical && !sameValues(first.conditionIds, layout.conditionIds))))) return null;
      first ||= layout;
      layouts.set(member.id, layout);
    }
    return layouts;
  }

  function summaryBlockAt(layout, column) {
    const reader = layout?.reader;
    if (!reader || !Number.isSafeInteger(column) || column < reader.prefixColumns || column >= reader.width) return null;
    return reader.blocks[Math.floor((column - reader.prefixColumns) / reader.blockWidth)] || null;
  }

  function planSummarySplice(layout, record, { column, axis, action }) {
    const block = summaryBlockAt(layout, column);
    if (!block || !['before', 'after', 'delete'].includes(action)) return null;
    const deleting = action === 'delete', after = action === 'after';
    if (axis === 'condition' && layout.conditionsEditable) {
      return planConditionSplice(record, layout.sourceRows, block.condition, action);
    }
    if (axis !== 'dataset' || !layout.datasetsEditable || (deleting && layout.groups.length === 1)) return null;
    const group = layout.groups[block.group ?? block.dataset], span = layout.reader.roles.length;
    const index = group.column + (after ? span : 0);
    const plan = planDirectColumnSplice(record, { index, remove: deleting ? span : 0, insert: deleting ? 0 : span });
    if (!deleting) {
      const title = nextSourceTitle(record.cells[0], layout.grouped ? 'Group' : 'Dataset', 1);
      plan.data[0].fill(title, index, index + span);
    }
    return plan;
  }

  function planConditionSplice(record, sourceRows, condition, action) {
    if (!['before', 'after', 'delete'].includes(action) || !Number.isSafeInteger(condition)
      || condition < 0 || condition >= sourceRows.length
      || (action === 'delete' && sourceRows.length === 1)) return null;
    const deleting = action === 'delete', after = action === 'after';
    const index = sourceRows[condition] + Number(after);
    const plan = planDirectRowSplice(record, { index, remove: Number(deleting), insert: Number(!deleting) });
    if (!deleting) plan.data[index][0] = nextSourceTitle(record.cells.slice(1).map(row => row[0]), 'Condition', condition + 1 + Number(after));
    return plan;
  }

  // A raw transposed grouped editor owns one logical column per
  // (physical dataset block, physical condition row). Replicates occupy
  // logical observation rows. Admit only complete rectangular mappings:
  // neither label equality nor the current display index establishes a role.
  function describeProjectedGroupedConditions(payload, binding, record) {
    const grouped = payload?.config?.grouped, projection = binding?.projection;
    const span = grouped?.replicatesPerGroup, count = grouped?.groups?.length;
    if (payload?.type !== 'box' || payload.config.tableFormat !== 'grouped'
      || payload.config.inputData || !record || record.schema || binding?.computed
      || projection?.version !== 1 || projection.rowPlan || projection.summaryRoles
      || !Number.isSafeInteger(span) || span < 1 || !Number.isSafeInteger(count) || count < 2
      || grouped.conditions?.length !== span || span >= record.rowIds.length
      || record.cells.length !== record.rowIds.length
      || projection.width !== record.columnIds.length
      || !sameValues(projection.sourceRowIds, record.rowIds)
      || (projection.sourceColumnIds && !sameValues(projection.sourceColumnIds, record.columnIds))) return null;
    const {cells, local, width} = projection;
    if (!Array.isArray(cells) || cells.length < 3 || !Array.isArray(local)
      || cells.length !== local.length
      || cells.some((row,r) => !Array.isArray(row) || row.length !== span * count
        || !Array.isArray(local[r]) || local[r].length !== row.length
        || local[r].some(isMeaningfulCell))) return null;
    const sourceRows = cells[1].slice(0,span).map(index => index / width);
    if (sourceRows.some((row,i) => !Number.isSafeInteger(row) || row !== i+1)) return null;
    // Imported tables can retain physical blank capacity beyond the last
    // occupied condition. The projected prefix, not the physical matrix
    // length, defines condition roles. Unprojected populated rows cannot be
    // treated as capacity, even if a particular graph does not display them.
    const spareRowIds = record.rowIds.slice(span+1);
    if (record.cells.slice(span+1).some(row=>!Array.isArray(row)
      || row.length!==width || row.some(isMeaningfulCell))) return null;
    const replicates = cells.length - 2;
    const groups = [], used = new Set();
    for (let g = 0; g < count; g++) {
      const start = g*span, column = cells[0][start];
      if (!Number.isSafeInteger(column) || column < 1 || column+replicates > width
        || cells[0].slice(start+1,start+span).some(index=>index!==null)) return null;
      const columns = Array.from({length:replicates},(_,r)=>column+r);
      if (columns.some(col=>used.has(col))) return null;
      columns.forEach(col=>used.add(col));
      for (let c=0;c<span;c++) {
        const row = sourceRows[c], editor = start+c;
        if (cells[1][editor]!==row*width
          || columns.some((col,r)=>cells[r+2][editor]!==row*width+col)) return null;
      }
      groups.push({column,id:record.columnIds[column],columns});
    }
    if (!sameOwnerSourceValues(projectData(record.cells,projection),payload.data)) return null;
    return {span,count,groups,sourceRows,conditionIds:sourceRows.map(row=>record.rowIds[row]),spareRowIds};
  }

  function projectGroupedConditions(payload,binding,before,after,history=new Map()) {
    const layout = describeProjectedGroupedConditions(payload,binding,before);
    if (!layout || !sameValues(before.columnIds,after.columnIds)
      || before.rowIds[0]!==after.rowIds[0] || after.cells.length!==after.rowIds.length) return null;
    const occupiedEnd = after.rowIds.length-layout.spareRowIds.length;
    if (occupiedEnd<2 || !sameValues(after.rowIds.slice(occupiedEnd),layout.spareRowIds)) return null;
    const oldRows = new Map(before.rowIds.map((id,row)=>[id,row]));
    // Structural publication must preserve each surviving physical row,
    // including the source header. A new condition is a new row identity.
    if (after.rowIds.some((id,row)=>oldRows.has(id)
      && !sameValues(before.cells[oldRows.get(id)],after.cells[row]))) return null;
    const conditions = after.rowIds.slice(1,occupiedEnd), span = conditions.length;
    const {groups,count} = layout;
    const width = after.columnIds.length;
    const keys = rows => groups.flatMap(group=>rows.map(row=>`${group.id}:${row}`));
    const transform = identityTransform(keys(layout.conditionIds),keys(conditions),history,
      key=>typeof key==='string' && /^\d+:\d+$/.test(key));
    const groupIds = groups.map(group=>group.id);
    const groupTransform = columnIdentityTransform(groupIds,groupIds,transform.detached.get('categorical:groups'));
    transform.detached.set('categorical:groups',groupTransform.detached);
    const cells = Array.from({length:binding.projection.cells.length},(_,r)=>groups.flatMap(group=>
      conditions.map((_id,c)=>r===0?(c===0?group.column:null)
        :(c+1)*width+(r===1?0:group.columns[r-2]))));
    const projection = {...binding.projection,cells,local:cells.map(row=>row.map(()=>'')),
      sourceRowIds:after.rowIds,sourceColumnIds:after.columnIds};
    return {binding:{...binding,projection},payload:{...payload,data:projectData(after.cells,projection)},
      transform,groups:groupTransform,groupedDimensions:{span,count}};
  }

  function nextSourceTitle(titles, prefix, start) {
    const used = new Set(titles.map(String));
    let suffix = start;
    while (used.has(`${prefix} ${suffix}`)) suffix++;
    return `${prefix} ${suffix}`;
  }

  function projectSummaryDatasetSelection(layout, before, after, selectedGroups, { allowReorder = false } = {}) {
    const { reader, groups, prefix } = layout;
    const span = reader.roles.length;
    const physical = columnIdentityTransform(before.columnIds, after.columnIds);
    if (!physical.blocks(span, prefix)) return null;
    const previousGroups = groups.map(group => group.id), groupIds = selectedGroups || previousGroups;
    const afterColumns = new Map(after.columnIds.map((id, col) => [id, col]));
    const previousColumns = new Set(before.columnIds);
    const surviving = previousGroups.filter(id => afterColumns.has(id));
    if (!Array.isArray(groupIds) || !groupIds.length || new Set(groupIds).size !== groupIds.length) return null;
    const retained = groupIds.filter(id => previousColumns.has(id));
    const retainedMatch = allowReorder
      ? retained.length === surviving.length && surviving.every(id => retained.includes(id))
      : sameValues(surviving, retained);
    if (!retainedMatch
      || groupIds.some(id => !afterColumns.has(id) || afterColumns.get(id) < prefix
        || (afterColumns.get(id) - prefix) % span)) return null;
    const columns = groupIds.map(id => afterColumns.get(id));
    return { previousGroups, groupIds, columns };
  }

  // Both axes use the existing identity transform for owner metadata. Only
  // the coordinate projection is transposed. A selection change may include
  // new physical datasets, but cannot hide/reorder retained ones.
  function projectCategoricalAxes(payload, binding, before, after, history = new Map(), selectedGroups = null) {
    const layout = describeCategoricalAxes(payload, binding, before);
    if (!layout) return null;
    const { reader, grouped, groups, conditionIds } = layout;
    const columnChange = !sameValues(before.columnIds, after.columnIds);
    const rowChange = !sameValues(before.rowIds, after.rowIds);
    if ((rowChange && (columnChange || !layout.conditionsEditable))
      || (columnChange && (!layout.datasetsEditable || !Array.isArray(selectedGroups)))) return null;
    const span = reader.roles.length, prefix = layout.prefix;
    const selection = projectSummaryDatasetSelection(layout, before, after, selectedGroups);
    if (!selection) return null;
    const visible = new Set(conditionIds), oldRows = new Set(before.rowIds);
    const sourceRows = after.rowIds.flatMap((id, row) => row > 0 && (visible.has(id) || !oldRows.has(id)) ? [row] : []);
    const retained = new Set(after.rowIds);
    if (!sourceRows.length || before.rowIds.some(id => !retained.has(id) && !visible.has(id))) return null;
    const { previousGroups, groupIds, columns } = selection;
    const previousById = new Map(groups.map(group => [group.id, group]));
    const nextGroups = groupIds.map((id, index) => {
      const column = columns[index];
      const old = previousById.get(id);
      return { column, header: old?.header === null ? null : column, local: old?.local ?? '' };
    });
    const next = Shared.summaryData.validateIndependentDimensions({ ...reader.schema,
      datasets: groupIds.length * sourceRows.length, ...(grouped ? { conditionsPerGroup: sourceRows.length } : {}) }, 1);
    const cells = Array.from({ length: next.headerRows + next.categoricalRows }, () => Array(next.width).fill(null));
    const local = cells.map(row => row.map(() => ''));
    const width = after.columnIds.length;
    for (const block of next.blocks) {
      const group = nextGroups[block.group ?? block.dataset], col = block.firstColumn, row = sourceRows[block.condition ?? 0];
      if (!grouped || block.condition === 0) {
        cells[0][col] = group.header;
        local[0][col] = group.local;
      }
      if (grouped) cells[1][col] = row * width;
      next.roles.forEach((_role, offset) => { cells[next.headerRows + offset][col] = row * width + group.column + offset; });
    }
    const summaryRoles = projectSummaryRoles(binding.projection.summaryRoles, width, span, prefix);
    const projection = freezeSummaryProjection({ ...binding.projection, width, cells, local, summaryRoles,
      hasRepeatedCells: grouped && groupIds.length > 1, sourceRowIds: after.rowIds, sourceColumnIds: after.columnIds });
    const data = projectData(after.cells, projection);
    const nextPayload = { ...payload, data, config: { ...payload.config, inputData: next.schema } };
    validateSummaryProjection(nextPayload, after.cells, projection);
    const keys = (datasets, conditions) => datasets.flatMap(id => conditions.map(row => `${id}:${row}`));
    const transform = identityTransform(keys(previousGroups, conditionIds), keys(groupIds, sourceRows.map(row => after.rowIds[row])), history,
      id => typeof id === 'string' && /^\d+:\d+$/.test(id));
    const groupTransform = columnIdentityTransform(previousGroups, groupIds, transform.detached.get('categorical:groups'));
    transform.detached.set('categorical:groups', groupTransform.detached);
    return { binding: { ...binding, projection }, payload: nextPayload, transform, groups: groupTransform };
  }

  function projectSummaryRoles(roles, width, span, prefix) {
    return width === roles.length ? roles : [...roles.slice(0, prefix),
      ...Array.from({ length: (width - prefix) / span }, () => roles.slice(prefix, prefix + span)).flat()];
  }

  function projectXYDatasetAxes(payload, binding, before, after, history, selectedGroups, { allowReorder = false } = {}) {
    const layout = describeXYDatasetAxes(payload, binding, before);
    if (!layout || !sameValues(before.rowIds, after.rowIds) || !Array.isArray(selectedGroups)) return null;
    const selection = projectSummaryDatasetSelection(layout, before, after, selectedGroups, { allowReorder });
    if (!selection) return null;
    const { reader, prefix } = layout, span = reader.roles.length;
    const editorPrefix = reader.prefixColumns;
    const previous = binding.projection, width = after.columnIds.length;
    const oldColumns = previous.rowPlan.blocks[0].columns;
    const columns = [...oldColumns.slice(0, editorPrefix), ...selection.columns.flatMap(col =>
      Array.from({ length: span }, (_, offset) => col + offset))];
    const transform = columnIdentityTransform(oldColumns.map(col => before.columnIds[col]),
      columns.map(col => after.columnIds[col]), history);
    const groups = transform.blocks(span, editorPrefix);
    if (!groups) return null;
    const next = Shared.summaryData.validateIndependentDimensions({ ...reader.schema,
      datasets: selection.groupIds.length }, previous.cells.length - 1);
    const cells = previous.cells.map((row, r) => {
      if (r > 0) {
        const sourceRow = Math.floor(row[0] / previous.width);
        return columns.map(col => sourceRow * width + col);
      }
      return columns.map((col, index) => {
        const old = transform.oldByNew[index];
        return old === null ? ((index - editorPrefix) % span === 0 ? col : null) : row[old] === null ? null : col;
      });
    });
    const local = previous.local.map(row => transform.oldByNew.map(index => index === null ? '' : row[index]));
    const projection = bindRowPlan({ ...previous, width, cells, local, rowPlan: undefined,
      summaryRoles: projectSummaryRoles(previous.summaryRoles, width, span, prefix),
      hasRepeatedCells: false, sourceRowIds: after.rowIds, sourceColumnIds: after.columnIds }, after, next.schema);
    if (!projection.rowPlan) return null;
    const data = projectData(after.cells, projection);
    const nextPayload = { ...payload, data, config: { ...payload.config, inputData: next.schema } };
    validateSummaryProjection(nextPayload, after.cells, projection);
    return { binding: { ...binding, projection }, payload: nextPayload, transform, groups };
  }

  function projectXYSeriesColumnReorder(payload, binding, before, after, history = new Map()) {
    const layout = describeXYDatasetAxes(payload, binding, before);
    if (!layout || !sameValues(before.rowIds, after.rowIds)
      || !sameValues(binding.projection.rowPlan.sourceRowIds, before.rowIds)) return null;
    const physical = columnIdentityTransform(before.columnIds, after.columnIds);
    const sourceGroups = physical.blocks(layout.reader.roles.length, layout.prefix);
    if (!sourceGroups || sourceGroups.beforeSize !== sourceGroups.oldByNew.length
      || sourceGroups.oldByNew.some(index => index == null)
      || new Set(sourceGroups.oldByNew).size !== sourceGroups.beforeSize) return null;
    const afterColumns = new Map(after.columnIds.map((id, column) => [id, column]));
    if (layout.groups.some(group => !afterColumns.has(group.id))) return null;
    const groups = layout.groups.slice().sort((left, right) => afterColumns.get(left.id) - afterColumns.get(right.id));
    if (groups.length !== sourceGroups.beforeSize) return null;
    const projected = projectXYDatasetAxes(payload, binding, before, after, history,
      groups.map(group => group.id), { allowReorder: true });
    const nextProjection = projected?.binding.projection;
    if (!nextProjection?.rowPlan || !sameValues(nextProjection.rowPlan.sourceRowIds, after.rowIds)
      || !sameValues(nextProjection.rowPlan.keys, binding.projection.rowPlan.keys)) return null;
    return { ...projected, preservesObservationRows: true };
  }

  function projectRawXYColumnReorder(payload, binding, before, after, history = new Map()) {
    const projection = binding?.projection, width = before.columnIds.length;
    const block = projection?.rowPlan?.blocks?.[0];
    const editorWidth = projection?.cells?.[0]?.length;
    const displayOffset = editorWidth - width;
    if (!['line', 'scatter'].includes(payload?.type) || payload.config?.inputData
      || isSummaryProjection(projection) || !sameValues(before.rowIds, after.rowIds)
      || !isColumnPermutation(before.columnIds, after.columnIds)
      || !Number.isSafeInteger(displayOffset) || displayOffset < 0 || displayOffset > 1
      || projection?.width !== width || projection.rowPlan?.headerRows !== 1
      || projection.rowPlan?.order !== 'blocks' || !Array.isArray(projection?.rowPlan?.blocks)
      || projection.rowPlan.blocks.length !== 1
      || projection.rowPlan.sourceRowIds == null || !sameValues(projection.rowPlan.sourceRowIds, before.rowIds)
      || !sameValues(projection.sourceRowIds, before.rowIds)
      || (projection.sourceColumnIds && !sameValues(projection.sourceColumnIds, before.columnIds))
      || !Array.isArray(block?.columns) || block.columns.length !== editorWidth
      || !sameValues(block.columns, [...(displayOffset ? [null] : []),
        ...Array.from({ length: width }, (_unused, column) => column)])
      || !Array.isArray(projection.cells) || projection.cells.length !== projection.local?.length
      || projection.cells.length !== projection.rowPlan.keys?.length + 1
      || projection.cells.some(row => !Array.isArray(row) || row.length !== editorWidth
        || (displayOffset === 1 && row[0] !== null))
      || !Array.isArray(projection.local) || projection.local.some(row => !Array.isArray(row) || row.length !== editorWidth)
      || !Array.isArray(block.local) || block.local.length !== editorWidth
      || Object.keys(projection.detachedLocalRows || {}).length || Object.keys(projection.detachedExclusions || {}).length) return null;
    if (!sameMatrix(projectData(before.cells, projection), payload.data)) return null;
    for (let viewRow = 1; viewRow < projection.cells.length; viewRow++) {
      const sourceColumns = projection.cells[viewRow].slice(displayOffset);
      const sourceRow = Math.floor(sourceColumns[0] / width);
      const key = projection.rowPlan.keys[viewRow - 1];
      const [blockIndex, rowId] = String(key).split(':');
      if (blockIndex !== '0' || String(projection.sourceRowIds[sourceRow]) !== rowId
        || sourceColumns.some((index, column) => index !== sourceRow * width + column)) return null;
    }
    if (before.cells.length !== after.cells.length || before.cells.some((row, rowIndex) =>
      after.columnIds.some((id, nextColumn) => {
        const oldColumn = before.columnIds.indexOf(id);
        return !Object.is(row[oldColumn] ?? '', after.cells[rowIndex][nextColumn] ?? '');
      }))) return null;
    const transform = columnIdentityTransform(before.columnIds, after.columnIds, history);
    if (transform.oldByNew.some(column => column == null)) return null;
    const ownerTransform = { blocks: (span, prefix) => prefix > displayOffset
      ? transform.blocks(span, prefix - displayOffset) : null };
    const headerCells = transform.oldByNew.map((oldColumn, newColumn) => {
      const previous = projection.cells[0][oldColumn + displayOffset];
      return previous === null ? null : previous === oldColumn ? newColumn : undefined;
    });
    if (headerCells.some(index => index === undefined)) return null;
    const cells = projection.cells.map((row, viewRow) => {
      const physicalCells = viewRow === 0 ? headerCells
        : Array.from({ length: width }, (_unused, column) =>
          Math.floor(row[displayOffset] / width) * width + column);
      return displayOffset ? [null, ...physicalCells] : physicalCells;
    });
    const local = projection.local.map(row => [...(displayOffset ? [row[0]] : []),
      ...transform.oldByNew.map(oldColumn => row[oldColumn + displayOffset])]);
    const rowPlan = { ...projection.rowPlan, sourceRowIds: after.rowIds,
      blocks: projection.rowPlan.blocks.map(item => ({ ...item,
        columns: [...(displayOffset ? [null] : []), ...Array.from({ length: width }, (_unused, column) => column)],
        local: [...(displayOffset ? [item.local[0]] : []),
          ...transform.oldByNew.map(oldColumn => item.local[oldColumn + displayOffset])] })) };
    const nextProjection = { ...projection, width, cells, local, rowPlan,
      sourceRowIds: after.rowIds, sourceColumnIds: after.columnIds };
    const nextPayload = { ...payload, data: projectData(after.cells, nextProjection) };
    return { binding: { ...binding, projection: nextProjection }, payload: nextPayload, transform,
      ownerTransform, preservesObservationRows: true, rawXYColumnReorder: true };
  }

  function projectSummaryAxes(payload, binding, before, after, history = new Map(), selectedGroups = null) {
    return ['xy', 'xy-labelled'].includes(payload?.config?.inputData?.layout)
      ? projectXYDatasetAxes(payload, binding, before, after, history, selectedGroups)
      : projectCategoricalAxes(payload, binding, before, after, history, selectedGroups);
  }

  function isColumnPermutation(before, after) {
    if (!Array.isArray(before) || !Array.isArray(after) || before.length !== after.length) return false;
    const transform = columnIdentityTransform(before, after);
    return transform.oldByNew.length === transform.beforeSize
      && transform.oldByNew.every(Number.isSafeInteger)
      && new Set(transform.oldByNew).size === transform.beforeSize;
  }

  // XY owner metadata follows logical dataset blocks, not statistic columns.
  // Typed views and native analysis definitions need explicit source-coordinate
  // remapping; row observations are safe only when raw row identity is unchanged.
  function supportsXYOwnerColumns(payload, { preserveObservationRows = false } = {}) {
    const c = payload?.config;
    const hasObservations = Array.isArray(c?.prismDatasetPresentation)
      && c.prismDatasetPresentation.some(record => record?.observations?.length);
    return !!c && !Shared.datasetPresentation?.legendOccurrences?.hasUnboundXYFonts(payload)
      && !c.prismAnalysisSource && !c.prismAnalysisBridges?.length
      && !c.prismFitRecipe && !c.nativeCurveOverlays?.length
      && (c.prismDatasetPresentation == null || Array.isArray(c.prismDatasetPresentation))
      && (!hasObservations || preserveObservationRows);
  }

  function preservesRawXYObservationRows(before, after, series, span, prefix) {
    if (!Array.isArray(before) || !Array.isArray(after) || before.length !== after.length
      || before.some(row => !Array.isArray(row)) || after.some(row => !Array.isArray(row))) return false;
    const valueAt = (row, column) => column < row.length ? row[column] : '';
    for (let rowIndex = 0; rowIndex < before.length; rowIndex++) {
      const oldRow = before[rowIndex], nextRow = after[rowIndex];
      for (let column = 0; column < prefix; column++) {
        if (!Object.is(valueAt(oldRow, column), valueAt(nextRow, column))) return false;
      }
      for (let nextSeries = 0; nextSeries < series.oldByNew.length; nextSeries++) {
        const oldSeries = series.oldByNew[nextSeries];
        for (let offset = 0; offset < span; offset++) {
          const nextValue = valueAt(nextRow, prefix + nextSeries * span + offset);
          if (oldSeries == null) {
            if (rowIndex > 0 && isMeaningfulCell(nextValue)) return false;
          } else if (!Object.is(valueAt(oldRow, prefix + oldSeries * span + offset), nextValue)) return false;
        }
      }
    }
    return true;
  }

  // Raw grouped XY uses whole physical response blocks, with an immutable
  // coordinate prefix. Legacy label-keyed paint is admitted only when the
  // old and new names identify exactly one proven block.
  function planRawXYOwnerSeriesMetadata(payload, transform, nextData, { span, prefix, describeLabels }) {
    const c = payload.config;
    // Row-keyed observations stay attached to canonical rows during a raw
    // column-only reorder. Typed views use projected row identities, so they
    // remain gated until that separate remap has a complete source proof.
    if (!supportsXYOwnerColumns(payload, { preserveObservationRows: true }) || c.inputData) return null;
    const series = transform.blocks(span, prefix);
    if (!series) return null;
    const hasObservationStyles = Object.keys(c.labelStyles || {}).some(key => key.includes('|source-row:'));
    if ((c.prismDatasetPresentation?.some(record => record?.observations?.length) || hasObservationStyles)
      && !preservesRawXYObservationRows(payload.data, nextData, series, span, prefix)) return null;
    const fields = ['prismDatasetIds', 'prismXYPresentation', 'prismXYSourcePresentation', 'prismXYUncertaintyVisible'];
    if (fields.some(field => c[field] != null
      && (!Array.isArray(c[field]) || c[field].length !== series.beforeSize))) return null;
    const presentation = Array.isArray(c.prismDatasetPresentation)
      ? c.prismDatasetPresentation.map((record, index) => record == null ? null
        : Shared.datasetPresentation.normalizeRecord(record, index)) : null;
    if (c.prismDatasetPresentation != null && (!presentation || presentation.length !== series.beforeSize)) return null;
    if (presentation && presentation.some((record, index) => record && (record.order !== index
      || (record.role != null && record.role !== 'dataset-series')))) return null;
    const ids = c.prismDatasetIds;
    if (ids && new Set(ids.filter(id => id != null).map(String)).size !== ids.filter(id => id != null).length) return null;
    if (presentation && ids && presentation.some((record, index) => record
      && record.sourceId != null && String(record.sourceId) !== String(ids[index]))) return null;
    if (presentation) {
      const plotIds = presentation.map(record => record?.plotObjectId).filter(id => id != null);
      if (new Set(plotIds).size !== plotIds.length) return null;
      if (c.prismXYPresentation && presentation.some((record, index) => record?.xyPresentation != null
        && c.prismXYPresentation[index] != null && record.xyPresentation !== c.prismXYPresentation[index])) return null;
      if (c.prismXYUncertaintyVisible && presentation.some((record, index) => record?.uncertaintyVisible != null
        && c.prismXYUncertaintyVisible[index] != null
        && record.uncertaintyVisible !== c.prismXYUncertaintyVisible[index])) return null;
    }
    const oldLabels = describeLabels(payload.data[0], series.beforeSize, c.groupLabels);
    const retainedLabels = series.indexed(oldLabels, 'xy.rawGroupLabels');
    const groupLabels = describeLabels(nextData[0], series.oldByNew.length, retainedLabels);
    const keys = labels => labels.map((label, index) => ({ group: `group:${index}`, label }));
    const beforeKeys = keys(oldLabels), afterKeys = keys(groupLabels);
    const dense = (values, field) => {
      if (values == null) return values;
      const mapped = series.indexed(values, `xy.raw.${field}`);
      return Array.from({ length: series.oldByNew.length }, (_unused, index) => mapped[index] ?? null);
    };
    const patch = {};
    for (const field of fields) if (c[field] != null) patch[field] = dense(c[field], field);
    if (presentation) patch.prismDatasetPresentation = dense(presentation, 'prismDatasetPresentation')
      .map((record, index) => record == null ? null
        : Shared.datasetPresentation.normalizeRecord({ ...record, order: index, index }, index));
    return { series, groupLabels, config: { ...c, ...patch },
      remap: (values, field) => series.keyed(values, field, beforeKeys, afterKeys) };
  }

  function planXYOwnerSeriesMetadata(payload, projected) {
    if (!supportsXYOwnerColumns(payload, { preserveObservationRows: projected?.preservesObservationRows === true })
      || !projected?.groups || !payload.config.inputData) return null;
    const { groups: series } = projected;
    const c = payload.config, next = projected.payload.config;
    const reader = Shared.summaryData.createSourceReader(c.inputData);
    const nextReader = Shared.summaryData.createSourceReader(next.inputData);
    if (reader.categorical || nextReader.categorical || reader.blocks.length !== series.beforeSize
      || nextReader.blocks.length !== series.oldByNew.length) return null;
    const labels = (source, matrix) => source.blocks.map(block =>
      Shared.summaryData.xyDatasetTitle(block.dataset, matrix[0][block.firstColumn]).trim());
    const oldLabels = labels(reader, payload.data), groupLabels = labels(nextReader, projected.payload.data);
    const fields = ['prismDatasetIds', 'prismXYPresentation', 'prismXYSourcePresentation', 'prismXYUncertaintyVisible'];
    const presentation = c.prismDatasetPresentation;
    if (fields.some(field => c[field] != null && (!Array.isArray(c[field]) || c[field].length !== series.beforeSize))
      || (presentation != null && (!Array.isArray(presentation) || presentation.length !== series.beforeSize))) return null;
    const records = presentation && Shared.datasetPresentation.normalize(presentation);
    if (records?.some((record, i) => record.order !== i || record.role !== 'dataset-series'
      || (c.prismDatasetIds && record.sourceId !== c.prismDatasetIds[i])
      || (c.prismXYPresentation && record.xyPresentation !== c.prismXYPresentation[i])
      || (c.prismXYUncertaintyVisible && record.uncertaintyVisible !== c.prismXYUncertaintyVisible[i]))) return null;
    const distinct = values => {
      const ids = values.filter(Boolean);
      return ids.length === new Set(ids).size;
    };
    if (records && (!distinct(records.map(record => record.sourceId))
      || !distinct(records.map(record => record.plotObjectId)))) return null;
    if (c.prismDatasetIds && !distinct(c.prismDatasetIds)) return null;
    const dense = (values, field) => {
      const mapped = series.indexed(values, `xy.${field}`);
      return Array.from({ length: series.oldByNew.length }, (_, i) => mapped[i] ?? null);
    };
    const patch = {};
    for (const field of fields) if (c[field] != null) patch[field] = dense(c[field], field);
    if (records) patch.prismDatasetPresentation = dense(records, 'prismDatasetPresentation').map((record, i) =>
      Shared.datasetPresentation.normalizeRecord({ ...record, order: i, index: i }, i));
    const keys = (names, items) => names.map((label, i) => ({ group: `group:${i}`, label,
      ...(items?.[i]?.plotObjectId ? { plot: `plot:${items[i].plotObjectId}` } : {}) }));
    const beforeKeys = keys(oldLabels, records), afterKeys = keys(groupLabels, patch.prismDatasetPresentation);
    return { series, groupLabels, config: { ...next, ...patch },
      remap: (values, field) => series.keyed(values, field, beforeKeys, afterKeys) };
  }

  // A scalar title edit does not move an observation or retire a dataset.
  // Match the complete physical response roles on both admitted endpoints
  // before migrating any legacy label-keyed presentation. Native plot text
  // and explicit occurrence preferences are independent of source titles.
  function planXYOwnerSourceLabels(previous, next, beforeBinding, afterBinding, before, after, describeRaw) {
    const schema = previous.config?.inputData;
    if (beforeBinding.computed || afterBinding.computed || (schema && !['xy', 'xy-labelled'].includes(schema.layout))) return null;
    const reader = schema && Shared.summaryData.createSourceReader(schema);
    const describe = (payload, binding, record) => {
      const evidence = resolveOwnerSourceAxes(payload, binding, record);
      if (!reader) return describeRaw?.(payload,evidence);
      return {
        labels: reader.blocks.map(block => Shared.summaryData.xyDatasetTitle(block.dataset, payload.data[0][block.firstColumn]).trim()),
        datasets: Shared.summaryData.bindXYSummarySourceDatasets(evidence,reader)
      };
    };
    const old = describe(previous,beforeBinding,before), current = describe(next,afterBinding,after);
    if (!old || !current) return null;
    const { labels:oldLabels } = old, { labels:groupLabels } = current;
    if (sameValues(oldLabels, groupLabels)) return null;
    const oldIds = old.datasets.map(dataset => dataset?.datasetId);
    const newIds = current.datasets.map(dataset => dataset?.datasetId);
    if (!oldIds.every(Boolean) || !sameValues(oldIds, newIds)) throw new Error('Unproven XY source-label identity.');
    const series = identityTransform(oldIds, newIds, new Map(), id => typeof id === 'string' && !!id);
    const records = Shared.datasetPresentation.normalize(previous.config.prismDatasetPresentation) || [];
    const keys = names => names.map((label, i) => {
      const plots = records.filter(record => record.sourceDatasetId === oldIds[i] && record.plotObjectId);
      return { group: `group:${i}`, label,
        ...(plots.length === 1 ? { plot: `plot:${plots[0].plotObjectId}` } : {}) };
    });
    const beforeKeys = keys(oldLabels), afterKeys = keys(groupLabels);
    const remap = (values, field) => {
      if (values == null) return values;
      const mapped = series.keyed(values, field, beforeKeys, afterKeys);
      if (!mapped) throw new Error('Ambiguous XY source-label presentation: ' + field);
      return mapped;
    };
    // Typed Line can derive its titles directly from the reader without
    // materializing the optional raw/grouped label cache. Preserve absence.
    const config = { ...next.config,
      ...(!schema || previous.config.groupLabels?.length ? { groupLabels } : {}) };
    const fields = previous.type === 'line' ? ['labelColors', 'seriesStyles'] : ['labelColors', 'labelShapes', 'labelStyles'];
    for (const field of fields) if (Object.hasOwn(config, field)) config[field] = remap(config[field], field);
    if (config.overlayStyles?.bySeries) config.overlayStyles = {
      ...config.overlayStyles, bySeries: remap(config.overlayStyles.bySeries, 'overlayStyles.bySeries')
    };
    return { ...next, config };
  }

  function describeNativeSummaryFormat(owners, record) {
    if (!owners.length || record.schema) throw new Error('A native linked summary source is required.');
    let source;
    for (const owner of owners) {
      const binding = owner.dataBindings?.[0], projection = binding?.projection;
      if (!isSummaryProjection(projection) || binding.computed || owner.prismBinding) {
        throw new Error('Every linked owner must have a certified summary projection.');
      }
      validateSummarySourceIdentities(projection, record.rowIds, record.columnIds);
      const { schema } = validateSummaryProjection(owner.payload, record.cells, projection);
      if (source && (!sameSchema(schema.format, source.format) || !sameValues(projection.summaryRoles, source.roles))) {
        throw new Error('Conflicting linked summary source formats.');
      }
      const roles = projection.summaryRoles;
      source ||= { format: schema.format, roles, prefix: roles.indexOf('mean') };
    }
    return source;
  }

  function planNativeSummaryFormat(owners, record, targetFormat) {
    const { format, prefix } = describeNativeSummaryFormat(owners, record);
    const next = Shared.summaryData.describeFormat(targetFormat);
    if (sameSchema(format, next)) return null;
    return { data: Shared.summaryData.convertPhysicalMeanUncertainty(format, next, record.cells, prefix), summaryFormat: next };
  }

  // The format transaction leaves all physical axes and owner coordinates
  // intact. Only semantic roles, values and display interpretation change.
  function projectNativeSummaryFormat(payload, binding, record, targetFormat) {
    const before = payload.config.inputData;
    const projection = binding.projection;
    const format = Shared.summaryData.describeFormat(targetFormat);
    if (!format || !isSummaryProjection(projection) || !before.format.sampleSize
      || before.format.center !== 'mean' || !Shared.summaryData.canConvertInPlace(before.format, format)
      || sameSchema(before.format, format)) throw new Error('Unsupported linked summary format change.');
    const schema = { ...before, format };
    const nextProjection = freezeSummaryProjection({ ...projection,
      summaryRoles: projection.summaryRoles.map(role => role === before.format.uncertainty ? format.uncertainty : role) });
    validateSummarySourceIdentities(nextProjection, record.rowIds, record.columnIds);
    const data = projectData(record.cells, nextProjection);
    const nextPayload = { ...payload, data, config: { ...payload.config, inputData: schema,
      summaryDisplay: Shared.summaryData.rebaseUncertaintyDisplay(payload.config.summaryDisplay, before.format, format) } };
    validateSummaryProjection(nextPayload, record.cells, nextProjection);
    return { payload: nextPayload, binding: { ...binding, projection: nextProjection } };
  }

  function freezeSummaryProjection(projection) {
    if (!isSummaryProjection(projection) || Object.isFrozen(projection)) return projection;
    for (const matrix of [projection.cells, projection.local]) {
      matrix.forEach(Object.freeze);
      Object.freeze(matrix);
    }
    Object.freeze(projection.summaryRoles);
    if (projection.sourceRowIds) Object.freeze(projection.sourceRowIds);
    if (projection.sourceColumnIds) Object.freeze(projection.sourceColumnIds);
    if (projection.detachedLocalRows) {
      Object.values(projection.detachedLocalRows).forEach(Object.freeze);
      Object.freeze(projection.detachedLocalRows);
    }
    if (projection.rowPlan) {
      for (const block of projection.rowPlan.blocks) {
        Object.freeze(block.columns); Object.freeze(block.local); Object.freeze(block.hidden);
        Object.freeze(block);
      }
      Object.freeze(projection.rowPlan.blocks);
      Object.freeze(projection.rowPlan.keys);
      Object.freeze(projection.rowPlan.sourceRowIds);
      Object.freeze(projection.rowPlan);
    }
    return Object.freeze(projection);
  }

  function bindDescribedRowPlan(plan, rowIds) {
    const blocks = plan.blocks.map(({ rows, ...block }) => {
      const visible = new Set(rows);
      return { ...block, hidden: rowIds.slice(1).filter((_id, index) => !visible.has(index + 1)) };
    });
    const keys = plan.rows.map(row => `${row.block}:${rowIds[row.sourceRow]}`);
    return { headerRows: plan.headerRows, order: plan.order, blocks, keys, sourceRowIds: rowIds };
  }

  function bindRowPlan(projection, record, schema) {
    if (isSummaryProjection(projection)) {
      if (projection.sourceRowIds === record.rowIds && projection.sourceColumnIds === record.columnIds && Object.isFrozen(projection)) return projection;
      const next = { ...projection, sourceRowIds: record.rowIds, sourceColumnIds: record.columnIds };
      if (!next.rowPlan && schema) {
        const plan = describeSummaryRows(next, record.cells, schema);
        if (plan) next.rowPlan = plan;
      } else if (next.rowPlan && sameValues(record.rowIds, next.rowPlan.sourceRowIds)) {
        next.rowPlan = { ...next.rowPlan, sourceRowIds: record.rowIds };
      }
      return freezeSummaryProjection(next);
    }
    if (projection) projection = { ...projection, sourceRowIds: record.rowIds };
    if (!projection?.rowPlan || projection.rowPlan.keys) return projection;
    return { ...projection, rowPlan: bindDescribedRowPlan(projection.rowPlan, record.rowIds) };
  }

  function describeRows(projection, { tableType, adapter, generatedCategoryLabels = false } = {}) {
    if (projection.rowPlan || tableType === 'grouped') return projection;
    const { cells, local, width } = projection;
    const headerRows = adapter === 'survival' || cells[0]?.some(index => index !== null && index >= width) ? 0 : 1;
    const blocks = [], rows = [], signatures = new Map();
    for (let row = headerRows; row < cells.length; row++) {
      const source = new Set(cells[row].filter(index => index !== null)
        .map(index => Math.floor(index / width)).filter(index => index > 0));
      if (source.size !== 1) return projection;
      const sourceRow = source.values().next().value;
      const columns = cells[row].map(index => index === null ? null
        : (Math.floor(index / width) === 0 ? { header: 0, col: index % width } : index % width));
      const signature = JSON.stringify(columns);
      if (!signatures.has(signature)) {
        signatures.set(signature, blocks.length);
        blocks.push({ columns, local: local[row].slice(), rows: [],
          ...(adapter === 'survival' ? { visibilityColumns: [columns[2]] } : {}),
          ...(generatedCategoryLabels ? { generators: { 0: 'Category ' } } : {}) });
      }
      const block = signatures.get(signature);
      blocks[block].rows.push(sourceRow);
      rows.push({ block, sourceRow });
    }
    return blocks.length ? { ...projection, rowPlan: { headerRows, order: adapter === 'survival' ? 'source' : 'blocks', blocks, rows } } : projection;
  }

  function appendedRows(record, count) {
    if (!Number.isSafeInteger(count) || count < 0) throw new TypeError('Invalid source row growth.');
    return { ...record, cells: [...record.cells, ...Array.from({ length: count }, () => Array(record.columnIds.length).fill(''))],
      rowIds: [...record.rowIds, ...Array.from({ length: count }, (_unused, index) => record.nextRowId + index)],
      nextRowId: record.nextRowId + count };
  }

  function localRowKey(projection, row) {
    return projection.rowPlan && row >= projection.rowPlan.headerRows
      ? projection.rowPlan.keys[row - projection.rowPlan.headerRows] : `header:${row}`;
  }

  function applyLocalChanges(projection, changes, direction) {
    const local = projection.local.slice();
    const detachedLocalRows = { ...(projection.detachedLocalRows || {}) };
    for (const change of changes) {
      assertScalar(change[direction]);
      const row = change.key.startsWith('header:') ? Number(change.key.slice(7))
        : (projection.rowPlan?.keys.indexOf(change.key) ?? -1);
      const viewRow = change.key.startsWith('header:') ? row
        : (row < 0 ? -1 : row + projection.rowPlan.headerRows);
      if (viewRow >= 0) {
        local[viewRow] = local[viewRow].slice();
        local[viewRow][change.col] = change[direction];
      } else {
        const [blockIndex, rowId] = change.key.split(':').map(Number);
        const block = projection.rowPlan.blocks[blockIndex];
        const values = detachedLocalRows[change.key]?.slice() || defaultLocalRow(block, rowId);
        values[change.col] = change[direction];
        detachedLocalRows[change.key] = values;
      }
    }
    return freezeSummaryProjection({ ...projection, local, detachedLocalRows });
  }

  // Both edits have already been accepted against the same source/projection.
  // Preserve the first before value and last after value of each local cell;
  // a discontinuous endpoint cannot be represented by one history entry.
  function composeLocalChanges(first, second) {
    const cells = new Map();
    for (const change of [...first, ...second]) {
      const key = JSON.stringify([change.key, change.col]);
      const previous = cells.get(key);
      if (previous && !Object.is(previous.after, change.before)) return null;
      cells.set(key, previous ? { ...previous, after: change.after } : { ...change });
    }
    return [...cells.values()].filter(change => !Object.is(change.before, change.after));
  }

  // Sparse physical-row metadata follows the canonical observation keys.
  // Only detached observations retain history; current surviving values win.
  function remapRowValues(values, previousKeys, nextKeys, detached = {}) {
    const saved = { ...detached };
    for (let row = 0; row < previousKeys.length; row++) {
      const key = previousKeys[row];
      if (Object.hasOwn(values, row)) saved[key] = values[row];
      else delete saved[key];
    }
    const mapped = {};
    for (let row = 0; row < nextKeys.length; row++) {
      const key = nextKeys[row];
      if (Object.hasOwn(saved, key)) mapped[row] = saved[key];
      delete saved[key];
    }
    return { values: mapped, detached: saved };
  }

  // Shared observation-identity remapping for direct and mapped projections.
  function remapRowExclusions(exclusions, previousKeys, nextKeys, detached = {}) {
    const excludedRows = new Set(exclusions?.rows || []);
    const cellsByRow = new Map();
    for (const cell of exclusions?.cells || []) {
      const row = cell.row ?? cell[0], col = cell.col ?? cell[1];
      if (!cellsByRow.has(row)) cellsByRow.set(row, []);
      cellsByRow.get(row).push(col);
    }
    const values = {};
    for (const row of new Set([...excludedRows, ...cellsByRow.keys()])) {
      values[row] = { excluded: excludedRows.has(row), cells: cellsByRow.get(row) || [] };
    }
    const mapped = remapRowValues(values, previousKeys, nextKeys, detached);
    const rows = [], cells = [];
    for (const [key, state] of Object.entries(mapped.values)) {
      const row = Number(key);
      if (state.excluded) rows.push(row);
      state.cells.forEach(col => cells.push([row, col]));
    }
    return { detached: mapped.detached, exclusions: { ...exclusions, rows, cols: exclusions?.cols || [], cells } };
  }

  function projectionRowKeys(projection) {
    return projection.cells.map((_row, index) => localRowKey(projection, index));
  }

  function projectRowExclusions(exclusions, previous, projection) {
    const result = remapRowExclusions(exclusions, projectionRowKeys(previous), projectionRowKeys(projection), previous.detachedExclusions);
    return { projection: { ...projection, detachedExclusions: result.detached }, exclusions: result.exclusions };
  }

  // Direct row operations use the canonical matrix and source identity sequence.
  // AG Grid's minimum/spare rows are capacity, not existing observations.
  function planDirectRowSplice(record, { index, remove, insert, physicalRows = record.cells.length }) {
    if (![index, remove, insert, physicalRows].every(value => Number.isSafeInteger(value) && value >= 0)
      || index > physicalRows || remove > physicalRows - index) {
      throw new TypeError('Invalid direct row splice.');
    }
    const width = record.columnIds.length;
    const blank = () => Array(width).fill('');
    const data = record.cells.slice();
    // Spare editor capacity has no source identities. Like mapped observation
    // insertion, an insertion there appends only the explicitly requested rows.
    // A deletion crossing the source end removes only existing observations.
    const beforeSize = data.length;
    const at = Math.min(index, beforeSize);
    const removed = Math.min(remove, beforeSize - at);
    data.splice(at, removed, ...Array.from({ length: insert }, blank));
    const axis = planAxisMutation(record.rowIds, record.nextRowId, data.length,
      { kind: 'splice', beforeSize, index: at, remove: removed, insert }, 'row');
    return { data, rowIds: axis.ids, nextRowId: axis.nextId };
  }

  // Ordinary cell edits are not whole-table replacements. Ignore untouched
  // grid padding and allocate only rows actually reached by nonempty edits.
  // A new column identity requires the structural caller; a short row does not.
  function planDirectCellEdits(record, current, changes) {
    const cells = [];
    let lastRow = record.cells.length - 1;
    for (const { row, col } of changes) {
      if (!Number.isSafeInteger(row) || !Number.isSafeInteger(col) || row < 0 || col < 0
        || !Array.isArray(current[row]) || col >= current[row].length) {
        throw new RangeError('Cannot map linked grid edit to physical source coordinates.');
      }
      const value = current[row][col];
      assertScalar(value);
      const previous = record.cells[row]?.[col];
      if (Object.is(previous, value)) continue;
      if (row >= record.cells.length || col >= record.cells[row].length) {
        if (!isMeaningfulCell(value)) continue;
        if (col >= record.columnIds.length) return null;
        lastRow = Math.max(lastRow, row);
      }
      cells.push({ row, col, value });
    }
    return { cells, appendRows: Math.max(0, lastRow + 1 - record.cells.length) };
  }

  // DataViews.deserialize treats sharedExclusions as authoritative. Update
  // it and its projections together, not just the raw view's local field.
  function withOwnerSourceMetadata(payload, exclusions, filters = payload.filters) {
    const views = payload.dataViews;
    const dataViews = Array.isArray(views?.views) ? { ...views, sharedExclusions: exclusions,
      views: views.views.map(view => {
        const raw = view.id === 'raw' || view.kind === 'raw';
        return raw || view.shareExclusions === true ? { ...view, exclusions,
          ...(raw ? { filters } : {}) } : view;
      }) } : views;
    return { ...payload, exclusions, filters, ...(dataViews ? { dataViews } : {}) };
  }

  function projectBinding(payload, binding, record) {
    if (binding?.computed?.version === 5) {
      const proof = binding.computed;
      if (binding.projection || record.schema || proof.sourceRevision !== record.revision
        || !sameValues(proof.sourceRowIds, record.rowIds)
        || !sameValues(proof.sourceColumnIds, record.columnIds)) {
        throw new Error('Grouped reduction requires current source-owner admission.');
      }
      validateBoundOwnerRoleAxes(payload, binding, record);
      return { payload, binding };
    }
    if (record.schema) {
      if (binding?.projection || binding?.computed) throw new Error('Invalid typed source projection.');
      const local = payload?.config?.inputData;
      if (local !== undefined && !sameSchema(normalizeSourceSchema(local), record.schema)) {
        throw new Error('Linked source schema conflicts with its owner projection.');
      }
      validateBoundOwnerRoleAxes(payload, binding, record);
      return { payload: { ...payload, config: { ...payload.config, inputData: record.schema } }, binding };
    }
    if (isSummaryProjection(binding?.projection) && ((binding.projection.sourceColumnIds
      && !sameValues(binding.projection.sourceColumnIds, record.columnIds)) || (!binding.projection.rowPlan
      && binding.projection.sourceRowIds && !sameValues(binding.projection.sourceRowIds, record.rowIds)))) {
      throw new Error('Native summary geometry requires a coordinated owner transaction.');
    }
    // Every projection exposes canonical observation identities, including
    // wide/grouped views that deliberately have no movable row plan.
    binding = { ...binding, projection: bindRowPlan(binding.projection, record) };
    const previous = binding?.projection;
    if (!previous?.rowPlan) {
      validateBoundOwnerRoleAxes(payload, binding, record);
      return { payload, binding };
    }
    if (isSummaryProjection(previous) && previous.rowPlan.sourceRowIds === record.rowIds) {
      validateBoundOwnerRoleAxes(payload, binding, record);
      return { payload, binding };
    }
    let projection = projectRows(previous, record);
    const moved = previous.rowPlan.keys.length !== projection.rowPlan.keys.length
      || previous.rowPlan.keys.some((key, index) => projection.rowPlan.keys[index] !== key);
    if (moved && (payload.exclusions || previous.detachedExclusions)) {
      const remapped = projectRowExclusions(payload.exclusions, previous, projection);
      projection = remapped.projection;
      payload = withOwnerSourceMetadata(payload, remapped.exclusions);
    }
    const nextBinding = { ...binding, projection: freezeSummaryProjection(projection) };
    validateBoundOwnerRoleAxes(payload, nextBinding, record);
    return { payload, binding: nextBinding };
  }
  function projectData(data, projection) {
    if (!projection) return copyMatrix(data);
    if (projection.version !== 1 || !Number.isSafeInteger(projection.width) || projection.width < 1
      || !Array.isArray(projection.cells) || projection.cells.length !== projection.local?.length) {
      throw new TypeError('Invalid source projection.');
    }
    if (!projection.cells.every((row, r) => Array.isArray(row) && Array.isArray(projection.local[r])
      && row.length === projection.local[r].length)) throw new TypeError('Invalid projection row shape.');
    return projection.cells.map((row, r) => row.map((index, c) => {
      if (index === null) {
        const value = projection.local[r]?.[c];
        assertScalar(value);
        return value;
      }
      const sourceRow = Math.floor(index / projection.width), sourceCol = index % projection.width;
      if (!Number.isSafeInteger(index) || index < 0 || sourceCol >= (data[sourceRow]?.length || 0)) {
        throw new RangeError('Source projection refers to a missing cell.');
      }
      return data[sourceRow][sourceCol];
    }));
  }

  // Preflight one complete grid mutation before publishing any local cells.
  // Repeated coordinates (e.g. grouped condition headers) must request the
  // same value, even when one occurrence would otherwise be a no-op.
  function createProjectionEditValidator(projection, canEdit) {
    const requested = new Map();
    return (row, col, value) => {
      if (!projection) return true;
      if (!canEdit(row, col)) return false;
      const index = projection.cells[row]?.[col];
      if (index == null) return true;
      if (requested.has(index) && !Object.is(requested.get(index), value)) return false;
      requested.set(index, value);
      return true;
    };
  }

  // A derived workspace binds to a *computed primary dataset*, not to an AG Grid
  // transformation tab. The canonical source stays in the linked dataset store.
  // Only the existing transformation engine evaluates recipes; saved output
  // matrices never become independent editable source data.
  function summaryXComputation() {
    return { version: 2, kind: 'transform', source: 'canonical', target: 'x',
      title: 'log10(X)', transformSpec: { type: 'log', base: 10, pseudoCount: 0 } };
  }

  function summaryXYReader(schema, data) {
    if (!Shared.summaryData && typeof require === 'function') require('./summaryData.js');
    const reader = Shared.summaryData.createSourceReader(schema);
    if (reader.categorical || reader.schema.format.center !== 'mean'
      || !['sd', 'sem'].includes(reader.schema.format.uncertainty)) {
      throw new Error('An XY mean summary source is required.');
    }
    reader.validateMatrix(data);
    return reader;
  }

  function summaryIdentityProjection(payload) {
    const data = payload.data;
    const reader = summaryXYReader(payload.config.inputData, data);
    Shared.summaryData.withSourcePayload(payload, reader.schema, data);
    const editor = Shared.summaryData.createEditorModel(reader.schema, data);
    const summaryRoles = Array.from({length: reader.width}, (_, col) => {
      const role = editor.roleAt(reader.headerRows, col);
      return role === 'center' ? 'mean' : role === 'error' ? reader.schema.format.uncertainty : role;
    });
    const projection = {version: 1, width: reader.width, summaryRoles, hasRepeatedCells: false,
      cells: data.map((row, r) => row.map((_value, c) => editor.roleAt(r,c) === null ? null : r * reader.width + c)),
      local: data.map(row => row.map(() => ''))};
    validateSummaryProjection(payload, data, projection);
    return projection;
  }

  // Linked computations use the same normalized recipes as ordinary
  // DataViews. Only shape-preserving numeric transforms are admitted here:
  // their row/column identities belong to the canonical source.
  const rawLinkedTransformTypes = new Set([
    'identity', 'scale', 'divide', 'add', 'subtract', 'log', 'custom',
    'cpm', 'centerRows', 'centerColumns', 'normalizeRows', 'normalizeColumns'
  ]);
  const rawLinkedIndexOptions = new Set(['headerRows', 'startRow', 'endRow', 'startCol', 'endCol']);

  function normalizeRawLinkedStage(spec, options) {
    const normalize = Shared.dataTransforms?.normalizeTransformSpec;
    if (!normalize || !spec || typeof spec !== 'object' || Array.isArray(spec)
      || spec.runtimeOnly || !options || typeof options !== 'object' || Array.isArray(options)) {
      throw new Error('Unsupported linked transformation recipe.');
    }
    const normalizeStep = step => {
      if (!step || typeof step !== 'object' || step.runtimeOnly || !step.type) throw new Error('Invalid linked transformation step.');
      const normalized = normalize(step);
      if (!rawLinkedTransformTypes.has(normalized.type)) throw new Error('The transformation changes or depends on source structure.');
      return normalized;
    };
    const transformSpec = spec.type === 'pipeline'
      ? { type: 'pipeline', specs: Array.isArray(spec.specs) ? spec.specs.map(normalizeStep) : [] }
      : normalizeStep(spec);
    if (transformSpec.type === 'pipeline' && !transformSpec.specs.length) throw new Error('Empty linked transformation pipeline.');
    const transformOptions = {};
    for (const [key, value] of Object.entries(options)) {
      if (rawLinkedIndexOptions.has(key) && Number.isSafeInteger(value) && value >= 0) transformOptions[key] = value;
      else if (key === 'protectedCols' && Array.isArray(value) && value.every(index => Number.isSafeInteger(index) && index >= 0)) transformOptions[key] = value.slice();
      else if (key === 'invalidNumeric' && value === 'missing') transformOptions[key] = value;
      else if (key === 'targetScope' && ['x','y','xy'].includes(value)) transformOptions[key] = value;
      else throw new Error('Unsupported linked transformation option: ' + key);
    }
    return { transformSpec, transformOptions };
  }

  function buildRawTransformComputation(payload, binding, sourceViewId, spec, options, title) {
    if (hasTypedInput(payload) || !canLinkPayload(payload, payload.type)) throw new Error('This input layout does not support linked transformations.');
    const persistence = Shared.dataViewPersistence;
    const lineage = [];
    const views = payload.dataViews?.views;
    let currentId = String(sourceViewId || 'raw');
    if (currentId !== 'raw') {
      if (!persistence?.isViewLineageCurrent(views, currentId)) throw new Error('The selected source data view is not current.');
      const byId = new Map(views.map(view => [view.id, view]));
      while (currentId !== 'raw') {
        const view = byId.get(currentId);
        const parent = byId.get(view.sourceViewId || 'raw');
        if (!parent || !persistence.verifyReplayProof(parent.data, view)) {
          throw new Error('This source data view does not have a reproducible transformation recipe.');
        }
        lineage.unshift(normalizeRawLinkedStage(view.transformSpec, view.transformOptions));
        currentId = parent.id;
      }
    }
    const upstream = binding?.computed;
    let stages = [];
    if (upstream?.version === 3) stages = upstream.stages.map(stage => normalizeRawLinkedStage(stage.transformSpec, stage.transformOptions));
    else if (upstream?.version === 1) stages = [normalizeRawLinkedStage(upstream.transformSpec, upstream.transformOptions)];
    else if (upstream) throw new Error('This computed source does not support raw transformations.');
    return createRawTransformComputation([...stages, ...lineage, { transformSpec: spec, transformOptions: options }], title);
  }

  // Native import and ordinary linked creation use the same validated recipe.
  // Optional analysis identity is provenance for a dependent fit, not a second
  // computation engine. A subsequent user transform gets a new identity.
  function createRawTransformComputation(stages, title, analysisId){
    if (!Array.isArray(stages) || !stages.length || typeof title !== 'string' || !title.trim()
      || (analysisId !== undefined && !/^[A-Za-z0-9:_-]{1,160}$/.test(analysisId))) {
      throw new Error('Invalid linked transformation binding.');
    }
    return { version: 3, kind: 'transform', source: 'canonical', title,
      stages: stages.map(stage => normalizeRawLinkedStage(stage.transformSpec, stage.transformOptions)),
      ...(analysisId !== undefined ? { analysisId } : {}) };
  }

  function computeRawLinkedData(sourceData, computation) {
    if (computation.kind !== 'transform' || computation.source !== 'canonical'
      || typeof computation.title !== 'string' || !computation.title.trim()
      || Object.keys(computation).some(key => !['kind','source','stages','title','version','analysisId'].includes(key))
      || (Object.hasOwn(computation,'analysisId') && !/^[A-Za-z0-9:_-]{1,160}$/.test(computation.analysisId || ''))
      || !Array.isArray(computation.stages) || !computation.stages.length) {
      throw new Error('Invalid linked raw transformation binding.');
    }
    let data = sourceData;
    for (const stage of computation.stages) {
      if (!stage || Object.keys(stage).sort().join(',') !== 'transformOptions,transformSpec') throw new Error('Invalid linked transformation stage.');
      const { transformSpec, transformOptions } = normalizeRawLinkedStage(stage.transformSpec, stage.transformOptions);
      const engine = Shared.dataTransforms;
      const result = transformSpec.type === 'pipeline'
        ? engine.applyPipeline(data, transformSpec.specs, transformOptions)
        : engine.applyTransform(data, transformSpec, transformOptions);
      if (result?.ok !== true || !Array.isArray(result.data) || result.data.length !== data.length
        || result.data.some((row, index) => !Array.isArray(row) || row.length !== data[index].length)) {
        throw new Error('A linked transformation must preserve the canonical source layout.');
      }
      data = result.data;
    }
    return data;
  }

  // Typed computations preserve summary roles. Only affine Y functions
  // have exact mean and dispersion propagation without original observations.
  function summaryAffineSlope(spec) {
    switch (spec.type) {
      case 'identity': case 'add': case 'subtract': return 1;
      case 'scale': return spec.factor;
      case 'divide': return spec.divisor !== 0 ? 1 / spec.divisor : NaN;
      default: return NaN;
    }
  }

  function createSummaryTransformComputation(operations, title) {
    if (!Array.isArray(operations) || !operations.length || typeof title !== 'string' || !title.trim()) {
      throw new Error('Invalid summary transformation binding.');
    }
    const normalized = operations.map(operation => {
      if (!operation || !['x', 'y'].includes(operation.target)) throw new Error('Invalid summary transform target.');
      const { transformSpec } = normalizeRawLinkedStage(operation.transformSpec, {});
      if (!['identity', 'scale', 'divide', 'add', 'subtract', 'log', 'custom'].includes(transformSpec.type)
        || (transformSpec.type === 'divide' && transformSpec.divisor === 0)
        || (operation.target === 'y' && !Number.isFinite(summaryAffineSlope(transformSpec)))) {
        throw new Error('Summary transformation cannot preserve its uncertainty roles.');
      }
      return { target: operation.target, transformSpec };
    });
    if (normalized.length === 1 && normalized[0].target === 'x'
      && sameSchema(normalized[0].transformSpec, summaryXComputation().transformSpec)) return summaryXComputation();
    return { version: 4, kind: 'transform', source: 'canonical', title, operations: normalized };
  }

  function computeSummaryLinkedData(sourceData, computation, schema) {
    if (computation.kind !== 'transform' || computation.source !== 'canonical'
      || Object.keys(computation).sort().join(',') !== 'kind,operations,source,title,version') {
      throw new Error('Invalid summary transformation binding.');
    }
    const recipe = createSummaryTransformComputation(computation.operations, computation.title);
    if (!sameSchema(recipe, computation)) throw new Error('Invalid summary transformation recipe.');
    if (!Shared.summaryData && typeof require === 'function') require('./summaryData.js');
    const reader = Shared.summaryData.createSourceReader(schema);
    if (reader.schema.format.center !== 'mean' || !['sd', 'sem'].includes(reader.schema.format.uncertainty)) {
      throw new Error('A mean/SD or mean/SEM summary source is required.');
    }
    reader.validateMatrix(sourceData);
    let data = sourceData;
    for (const {target, transformSpec} of recipe.operations) {
      const engine = Shared.dataTransforms;
      if (target === 'x') {
        if (reader.categorical) throw new Error('Categorical summary tables have no numeric X coordinate.');
        const result = engine.applyTransform(data, transformSpec, {
          headerRows: reader.headerRows, startCol: reader.xColumn, endCol: reader.xColumn, invalidNumeric: 'missing'
        });
        if (result?.ok !== true) throw new Error('Summary X transformation failed.');
        data = result.data;
      } else {
        const slope = Math.abs(summaryAffineSlope(transformSpec));
        const next = data.map(row => row.slice());
        for (const { record } of reader.records(data)) {
          const { center, error } = record.cells;
          if (center.status === 'valid') {
            const result = engine.applyTransform([[center.value]], transformSpec, {headerRows: 0, invalidNumeric: 'missing'});
            if (result?.ok !== true) throw new Error('Summary Y transformation failed.');
            next[center.row][center.column] = result.data[0][0];
          }
          if (error.status === 'valid') {
            const value = slope * error.value;
            next[error.row][error.column] = Number.isFinite(value) ? value : '';
          }
        }
        data = next;
      }
    }
    return data;
  }

  // A projected grouped editor may transpose observations (e.g. physical
  // conditions in rows and replicates in columns). Each result cell owns
  // the complete set of mapped physical observation identities, not a
  // generated logical column index or a copied median.
  function groupedProjectedAxes(projection, rowIds, columnIds, span, count) {
    if (projection?.version !== 1 || projection.rowPlan || projection.summaryRoles
      || projection.width !== columnIds.length || !sameValues(projection.sourceRowIds, rowIds)
      || !Array.isArray(projection.cells) || projection.cells.length < 3) return null;
    const width = span * count;
    const rows = Array.from({ length: span }, () => []);
    const columns = Array.from({ length: count }, () => []);
    const seen = new Set();
    for (const row of projection.cells.slice(2)) {
      if (!Array.isArray(row) || row.length !== width) return null;
      for (let c = 0; c < width; c++) {
        const index = row[c];
        if (!Number.isSafeInteger(index) || index < projection.width || seen.has(index)) return null;
        const r = Math.floor(index / projection.width), col = index % projection.width;
        if (r >= rowIds.length || col >= columnIds.length) return null;
        seen.add(index);
        const identity = `r:${rowIds[r]}/c:${columnIds[col]}`;
        rows[c % span].push(identity);
        columns[Math.floor(c / span)].push(identity);
      }
    }
    const axes = { rows, columns };
    return validGroupedResultAxes(axes) ? axes : null;
  }

  // A grouped reduction is a source-owner computation, not a cell transform.
  // Direct sources own physical columns; projected sources own physical cells.
  const groupedReductionMethods = Object.freeze({
    median: 'Grouped medians', mean: 'Grouped means',
    geomean: 'Grouped geometric means', sd: 'Grouped SD',
    sem: 'Grouped SEM', cv: 'Grouped CV'
  });

  function groupedReductionRecipe(recipe = {}) {
    const { method = 'median', rowLabelMode = 'source', columnLabelMode = 'source' } = recipe;
    if (!Object.hasOwn(groupedReductionMethods, method)
      || !['source','ordinal'].includes(rowLabelMode)
      || !['source','ordinal'].includes(columnLabelMode)) {
      throw new Error('Invalid grouped reduction recipe.');
    }
    return { method, title: groupedReductionMethods[method],
      ...(rowLabelMode === 'ordinal' ? { rowLabelMode } : {}),
      ...(columnLabelMode === 'ordinal' ? { columnLabelMode } : {}) };
  }

  // Version 5 originally treated singleton dispersion as undefined. Retain
  // that numerical contract for existing proofs, including history replay.
  // Newly authored reductions use zero; the explicit proof field prevents
  // accepting a legacy saved matrix under changed scientific semantics.
  function groupedSingletonPolicy(recipe, method) {
    const dispersion = ['sd', 'sem', 'cv'].includes(method);
    if (Object.hasOwn(recipe, 'singletonPolicy')
      && (!dispersion || recipe.singletonPolicy !== 'zero')) {
      throw new Error('Invalid grouped reduction singleton policy.');
    }
    return dispersion && (recipe.version !== 5 || recipe.singletonPolicy === 'zero')
      ? { singletonPolicy: 'zero' } : {};
  }

  // History stores only the authored recipe, never a stale source proof or
  // result matrix. Replaying a recipe always uses the current physical source.
  function groupedReductionEndpoint(computation) {
    const recipe = groupedReductionRecipe(computation);
    return { version:5, ...recipe, ...groupedSingletonPolicy(computation,recipe.method) };
  }

  function editGroupedReductionEndpoint(computation, changes) {
    const before = groupedReductionEndpoint(computation);
    const recipe = groupedReductionRecipe({...before,...changes});
    // A label-only edit must preserve the historical numerical contract.
    // Explicitly changing the statistic authors a new numerical contract.
    return { version:5, ...recipe, ...groupedSingletonPolicy(
      recipe.method === before.method ? before : recipe,recipe.method) };
  }

  function describeGroupedReduction(record, payload, ownerKey, projection = null, recipe = {}) {
    const reduction = groupedReductionRecipe(recipe);
    const singletonPolicy = groupedSingletonPolicy(recipe, reduction.method);
    const grouped = payload?.config?.grouped;
    const span = grouped?.replicatesPerGroup;
    const groups = grouped?.groups;
    const conditions = grouped?.conditions;
    if (payload?.type !== 'box' || payload.config.tableFormat !== 'grouped'
      || hasTypedInput(payload) || record.schema || typeof ownerKey !== 'string' || !ownerKey
      || !Number.isSafeInteger(span) || span < 1 || !Array.isArray(groups) || !groups.length
      || !Array.isArray(conditions) || conditions.length !== span
      || groups.some(label => typeof label !== 'string') || conditions.some(label => typeof label !== 'string')
      || record.cells.length < 2) {
      throw new Error('Grouped reduction requires an admitted raw Grouped Box source.');
    }
    const width = groups.length * span;
    const logical = projection ? projectData(record.cells, projection) : record.cells;
    if (!sameOwnerSourceValues(logical, payload.data) || logical[0]?.length < width
      || logical.some(row => row.slice(width).some(isMeaningfulCell))
      || logical.slice(2).some(row => row.some(value => typeof value === 'string' && value.trimStart().startsWith('=')))) {
      throw new Error('Grouped reduction source roles or formula observations are unresolved.');
    }
    const exclusions = Shared.hot.normalizeOwnerExclusionState(payload.exclusions);
    const rows = record.rowIds, columns = record.columnIds;
    let mask = {
      rows: exclusions.rows.filter(r => r >= 2 && r < rows.length).map(r => rows[r]),
      cols: exclusions.cols.filter(c => c < width).map(c => columns[c]),
      cells: exclusions.cells.filter(([r,c]) => r >= 2 && r < rows.length && c < width)
        .map(([r,c]) => [rows[r], columns[c]])
    };
    const resultAxes = projection ? groupedProjectedAxes(projection, rows, columns, span, groups.length)
      : groupedPhysicalAxes(columns,span,groups.length);
    if(!resultAxes) throw new Error('Invalid grouped reduction role proof.');
    if (projection) {
      const excludedRows = new Set(exclusions.rows), excludedCols = new Set(exclusions.cols);
      const excludedCells = new Set(exclusions.cells.map(([r,c]) => `${r}:${c}`));
      const cells = [];
      for (let r = 2; r < projection.cells.length; r++) {
        for (let c = 0; c < width; c++) {
          if (!excludedRows.has(r) && !excludedCols.has(c) && !excludedCells.has(`${r}:${c}`)) continue;
          const index = projection.cells[r][c];
          cells.push([rows[Math.floor(index / projection.width)], columns[index % projection.width]]);
        }
      }
      mask = { rows: [], cols: [], cells };
    }
    return {
      version: 5, kind: 'grouped-cell-reduction', ...reduction, ...singletonPolicy,
      sourceOwnerKey: ownerKey, sourceRevision: record.revision,
      sourceRowIds: rows.slice(), sourceColumnIds: columns.slice(), mask,
      groups: groups.slice(), conditions: conditions.slice(),
      resultAxes, ...(projection ? { sourceProjection: projection } : {})
    };
  }

  function prepareGroupedReduction(record, payload, ownerKey, projection = null, recipe = {}) {
    const computation = describeGroupedReduction(record,payload,ownerKey,projection,recipe);
    return { computation, data: computeGroupedReduction(record.cells, computation) };
  }

  // Result roles are partitions of physical source columns. A surviving role
  // must have a unique reciprocal overlap; disjoint roles are insertions or
  // removals, not positional replacements. A split or merge retires every
  // non-reciprocal role; its metadata stays in the existing detached history
  // rather than being assigned to an arbitrary child or parent. Union keys
  // for surviving roles are symmetric on history replay.
  function groupedResultAxisKeys(before, after, prefix) {
    const index = roles => {
      const byId = new Map();
      for (const [i, role] of roles.entries()) {
        if (!role.length) return null;
        for (const id of role) {
          if (byId.has(id)) return null;
          byId.set(id,i);
        }
      }
      return byId;
    };
    const oldIndex = index(before), newIndex = index(after);
    if (!oldIndex || !newIndex) return null;
    const matches = (roles, other) => roles.map(role =>
      new Set(role.filter(id => other.has(id)).map(id => other.get(id))));
    const forward = matches(before,newIndex), reverse = matches(after,oldIndex);
    const reciprocal = (matches, other, i) => {
      if(matches[i].size !== 1) return null;
      const j = matches[i].values().next().value;
      return other[j].size === 1 && other[j].has(i) ? j : null;
    };
    const key = ids => prefix + JSON.stringify([...new Set(ids)].sort((a,b)=>
      typeof a === 'number' && typeof b === 'number' ? a-b : String(a).localeCompare(String(b), 'en')));
    const oldKeys = before.map((role,i) => {
      const j = reciprocal(forward,reverse,i);
      return key(j === null ? role : role.concat(after[j]));
    });
    const newKeys = after.map((role,i) => {
      const j = reciprocal(reverse,forward,i);
      return j === null ? key(role) : oldKeys[j];
    });
    return { before:[prefix+'header',...oldKeys], after:[prefix+'header',...newKeys] };
  }

  function groupedPhysicalAxes(ids, span, count) {
    if(!Array.isArray(ids) || !Number.isSafeInteger(span) || span < 1
      || !Number.isSafeInteger(count) || count < 1 || span * count > ids.length) return null;
    const columns = Array.from({length:count}, (_, index) => ids.slice(index*span,(index+1)*span));
    const rows = Array.from({length:span}, (_, index) => columns.map(block=>block[index]));
    const axes = {rows,columns};
    return validGroupedResultAxes(axes) ? axes : null;
  }

  function describeGroupedSourceRoles(payload, record) {
    const config=payload?.config;
    if(payload?.type!=='box' || config?.tableFormat!=='grouped' || config.inputData) return null;
    const grouped=config.grouped;
    const span=grouped?.replicatesPerGroup,count=grouped?.groups?.length;
    if(grouped?.conditions?.length!==span || count<2
      || !groupedPhysicalAxes(record?.columnIds,span,count)) return null;
    return {span,count};
  }

  // Source group palettes and result axes use the same reciprocal physical
  // overlap rule. Unlike result grids, source palette arrays have no header.
  function groupedRoleIdentityTransform(before, after, history = new Map()) {
    const keys = groupedResultAxisKeys(before,after,'group:');
    return keys && identityTransform(keys.before.slice(1),keys.after.slice(1),history,
      key=>typeof key==='string');
  }

  function planGroupedRoleRepartition(record, from, span, maxSpan) {
    if(!Array.isArray(record?.columnIds) || !from
      || !Number.isSafeInteger(maxSpan) || maxSpan < 1
      || !Number.isSafeInteger(span) || span < 1 || span > maxSpan || span === from.span
      || !Number.isSafeInteger(record.nextColumnId) || record.nextColumnId < 0) return null;
    const before = groupedPhysicalAxes(record.columnIds, from.span, from.count);
    if(!before) return null;
    const count = Math.max(2, Math.ceil(from.span * from.count / span));
    const width = Math.max(record.columnIds.length, span * count);
    const columns = planAxisMutation(record.columnIds, record.nextColumnId, width, null, 'column');
    const after = groupedPhysicalAxes(columns.ids, span, count);
    return after && {before, after, width, groupedRoles:{before:from, after:{span,count}}};
  }

  function validGroupedResultAxes(axes) {
    const { rows, columns } = axes || {};
    if(!Array.isArray(rows) || !rows.length || !Array.isArray(columns) || !columns.length) return false;
    if(rows.some(role=>!Array.isArray(role) || role.length < columns.length)
      || columns.some(role=>!Array.isArray(role) || role.length < rows.length)) return false;
    const physicalCell = id => typeof id === 'string' && /^r:\d+\/c:\d+$/.test(id);
    const projected = physicalCell(rows[0][0]);
    const rowById = new Map();
    for(const [index,role] of rows.entries()) for(const id of role){
      if((projected ? !physicalCell(id) : !Number.isSafeInteger(id) || id < 0) || rowById.has(id)) return false;
      rowById.set(id,index);
    }
    const seen = new Set();
    for(const role of columns){
      const rowIndices = new Set();
      for(const id of role){
        const row = rowById.get(id);
        if(row === undefined || seen.has(id) || (!projected && rowIndices.has(row))) return false;
        seen.add(id);
        rowIndices.add(row);
      }
      if(rowIndices.size !== rows.length) return false;
    }
    return seen.size === rowById.size;
  }

  // Result-role identity is scoped to the computed owner. The physical
  // partition supplies the initial identity; a surviving reciprocal role
  // keeps that identity even when its membership changes. Newly introduced
  // roles get a fresh lifetime, including after an earlier split/merge.
  const groupedRoleFontPrefix = 'heatmap-role-v1:';
  const groupedRolePartition = role => JSON.stringify(role.slice().sort((a,b)=>
    typeof a === 'number' && typeof b === 'number' ? a-b : String(a).localeCompare(String(b),'en')));
  const isGroupedRoleFontKey = key => typeof key === 'string' && key.startsWith(groupedRoleFontPrefix);
  // Correlation projects one source role onto two independent display axes.
  // Those occurrences share the physical lifetime but not their typography.
  const groupedCorrelationFontKey = (role,axis) => `${role}:corr-${axis}`;
  const groupedRoleFontOccurrences = role => ({font:role,
    correlationRow:groupedCorrelationFontKey(role,'row'),
    correlationColumn:groupedCorrelationFontKey(role,'column')});
  const groupedRoleFontKeys = roles => roles.rows.concat(roles.columns).filter(Boolean)
    .flatMap(role=>Object.values(groupedRoleFontOccurrences(role)));
  function groupedRoleFontCollection(key){
    if(!isGroupedRoleFontKey(key)) return null;
    if(key.endsWith(':corr-row')) return 'rowLabels';
    if(key.endsWith(':corr-column')) return 'columnLabels';
    return key.startsWith(groupedRoleFontPrefix+'row:')?'rowLabels'
      :key.startsWith(groupedRoleFontPrefix+'column:')?'columnLabels':null;
  }
  function groupedRoleIdentity(config, axes){
    if(!validGroupedResultAxes(axes)) return null;
    const saved = config?.groupedRoleIdentity;
    if(saved && (!Number.isSafeInteger(saved.nextId) || saved.nextId < 0)) return null;
    const result = {nextId:saved?.nextId ?? 0};
    const used = new Set();
    for(const [field,axis] of [['rows','row'],['columns','column']]){
      const partitions = axes[field].map(groupedRolePartition);
      const map = saved?.[field];
      if(saved && (!map || Object.keys(map).length !== partitions.length)) return null;
      const keys = partitions.map(partition => saved ? map[partition]
        : groupedRoleFontPrefix+axis+':p:'+partition);
      const prefix = groupedRoleFontPrefix+axis+':';
      for(const key of keys){
        if(typeof key !== 'string' || !key.startsWith(prefix) || used.has(key)) return null;
        const suffix=key.slice(prefix.length);
        if(suffix.startsWith('g:')){
          const n=Number(suffix.slice(2));
          if(!/^g:\d+$/.test(suffix)||!Number.isSafeInteger(n)||n>=result.nextId) return null;
        }else{
          if(!suffix.startsWith('p:')) return null;
          let partition;
          try{partition=JSON.parse(suffix.slice(2));}catch{return null;}
          if(!Array.isArray(partition)||!partition.length||new Set(partition).size!==partition.length
            || !partition.every(id=>Number.isSafeInteger(id)&&id>=0 || typeof id==='string'&&/^r:\d+\/c:\d+$/.test(id))
            || groupedRolePartition(partition)!==suffix.slice(2)) return null;
        }
        used.add(key);
      }
      result[field] = keys;
    }
    return result;
  }

  // A detached reduction owns an ordinary labelled matrix. Its physical
  // roles are the canonical source-axis IDs, not the former source partition
  // and not the current display index. IDs are local to the owner font map.
  function matrixRoleIdentity(axes){
    if(!axes || !axes.rowIds.length || !axes.columnIds.length) return null;
    const key=(axis,value)=>value==null?null:groupedRoleFontPrefix+axis+':i:'+value;
    return {rows:axes.rowIds.slice(1).map(value=>key('row',value)),
      columns:axes.columnIds.slice(1).map(value=>key('column',value))};
  }

  function heatmapRoleIdentity(owner, record=null){
    const binding=owner?.dataBindings?.[0];
    if(binding?.computed?.kind==='grouped-cell-reduction'){
      return groupedRoleIdentity(owner.payload.config,binding.computed.resultAxes);
    }
    if(owner?.payload?.config?.matrixInputRoles!=='labelled') return null;
    return matrixRoleIdentity(resolveOwnerSourceAxes(owner.payload,owner.datasetId?binding:null,record));
  }

  function transferGroupedMatrixRoles(payload, computation, axes){
    const prior=groupedRoleIdentity(payload.config,computation.resultAxes);
    const next=matrixRoleIdentity(axes);
    if(!prior||!next||prior.rows.length!==next.rows.length||prior.columns.length!==next.columns.length){
      throw new Error('Independent matrix axes do not match the admitted reduction roles.');
    }
    const map=new Map();
    for(const axis of ['rows','columns']) for(const [index,role] of prior[axis].entries()){
      const before=groupedRoleFontOccurrences(role),after=groupedRoleFontOccurrences(next[axis][index]);
      Object.keys(before).forEach(key=>map.set(before[key],after[key]));
    }
    const admitted=readGroupedRoleTypography(payload,computation.resultAxes,prior);
    if(!admitted) throw new Error('Unproven reduction typography transfer.');
    const fontStyles={};
    for(const [key,value] of Object.entries(admitted)){
      const target=isGroupedRoleFontKey(key)?map.get(key):key;
      if(!target||Object.hasOwn(fontStyles,target)) throw new Error('Unproven reduction typography transfer.');
      fontStyles[target]=value;
    }
    const config={...payload.config,matrixInputRoles:'labelled'};
    delete config.groupedRoleIdentity;
    if(Object.keys(fontStyles).length) config.fontStyles=fontStyles;
    else delete config.fontStyles;
    const result={...payload,config};
    // Cached role keys describe the old computation, not this new owner.
    delete result.renderModelCache;
    return result;
  }

  function readGroupedRoleTypography(payload,before,old){
    const config=payload.config||{};
    if(!old) return null;
    const fonts={...config.fontStyles};
    const legacy=Object.keys(fonts).filter(key=>/^(row|column)-label-\d+$/.test(key));
    if(legacy.length){
      // Old keys owned display slots, not source roles. Translate only when
      // the current saved display order is provably the raw physical order.
      // Clustered, filtered or transformed views have no such proof.
      if(config.view!=='values'||config.clustering?.rows?.enabled!==false
        ||config.clustering?.columns?.enabled!==false
        ||Object.entries(config.filters||{}).some(([key,value])=>key.endsWith('Enabled')&&value)
        ||(payload.activeDataViewId&&payload.activeDataViewId!=='raw')
        ||(payload.dataViews?.activeViewId&&payload.dataViews.activeViewId!=='raw')
        ||payload.data?.length!==before.rows.length+1
        ||payload.data.some(row=>row.length!==before.columns.length+1)) return null;
      for(const key of legacy){
        const [,axis,index]=/^(row|column)-label-(\d+)$/.exec(key);
        const target=old[axis==='row'?'rows':'columns'][Number(index)];
        if(!target||Object.hasOwn(fonts,target)) return null;
        fonts[target]=fonts[key];
        delete fonts[key];
      }
    }
    const known=new Set(groupedRoleFontKeys(old));
    if(Object.keys(fonts).some(key=>isGroupedRoleFontKey(key)&&!known.has(key))) return null;
    return fonts;
  }

  function planGroupedRoleTypography(payload,before,after,joint){
    const config=payload.config||{};
    const old=groupedRoleIdentity(config,before);
    const fonts=readGroupedRoleTypography(payload,before,old);
    if(!fonts) return null;
    const oldKeys=[{},...old.rows.map(groupedRoleFontOccurrences),{},...old.columns.map(groupedRoleFontOccurrences)];
    const indexed=Object.fromEntries(oldKeys.flatMap((entry,index)=>entry.font?[[index,entry.font]]:[]));
    const retained=joint.indexed(indexed,'result.roleIdentity');
    let nextId=old.nextId;
    const nextKeys=[{}];
    const identity={rows:{},columns:{},nextId};
    const used=new Set();
    for(const [field,axis] of [['rows','row'],['columns','column']]){
      if(field==='columns') nextKeys.push({});
      for(const role of after[field]){
        const font=retained[nextKeys.length] ?? groupedRoleFontPrefix+axis+':g:'+nextId++;
        if(used.has(font)) return null;
        used.add(font);
        identity[field][groupedRolePartition(role)]=font;
        nextKeys.push(groupedRoleFontOccurrences(font));
      }
    }
    identity.nextId=nextId;
    const fontStyles=joint.keyed(fonts,'result.roleTypography',oldKeys,nextKeys);
    if(!fontStyles || !groupedRoleIdentity({groupedRoleIdentity:identity},after)) return null;
    const next={...config,groupedRoleIdentity:identity};
    if(Object.keys(fontStyles).length) next.fontStyles=fontStyles;
    else delete next.fontStyles;
    return next;
  }

  function planGroupedResultRoleChange(payload, before, after, tableUi, history = {}) {
    if(!validGroupedResultAxes(before) || !validGroupedResultAxes(after)) return null;
    // The ordinary correlation result has no independent coordinate metadata;
    // its source revision is invalidated by the existing dependency pipeline.
    // Other descendants and unproven legacy display-order fonts require
    // identity adapters. Never interpret a displayed index as a source role.
    const admitsView = view => view.id === 'raw' || view.kind === 'raw'
      || (view.kind === 'derived' && view.sourceViewId === 'raw'
        && view.computationKey === 'heatmap:correlation-matrix'
        && view.transformSpec?.type === 'heatmapCorrelationMatrix'
        && view.transformSpec.numericalVersion === Shared.dataViewPersistence.HEATMAP_NUMERICAL_VERSION
        && view.shareExclusions === false
        && !view.exclusions && !view.filters);
    if (payload.dataViews?.views?.some(view=>!admitsView(view))) return null;
    const rows = groupedResultAxisKeys(before.rows,after.rows,'row:');
    const columns = groupedResultAxisKeys(before.columns,after.columns,'column:');
    if (!rows || !columns) return null;
    const validKey = key => typeof key === 'string';
    const joint = identityTransform(rows.before.concat(columns.before), rows.after.concat(columns.after),
      history.joint, validKey);
    const column = identityTransform(columns.before,columns.after,history.columns,validKey);
    const config=planGroupedRoleTypography(payload,before,after,joint);
    if(!config) return null;
    const mask = Shared.hot.normalizeOwnerExclusionState(payload.exclusions);
    const inRows = r => r >= 0 && r < rows.before.length;
    const inColumns = c => c >= 0 && c < columns.before.length;
    // Spare editor capacity is not a result role and must not acquire one.
    if (!mask.rows.every(inRows) || !mask.cols.every(inColumns)
      || !mask.cells.every(([r,c])=>inRows(r)&&inColumns(c))) return null;
    const previousOffset = rows.before.length, nextOffset = rows.after.length;
    const exclusions = Shared.hot.normalizeOwnerExclusionState({
      rows:joint.references(mask.rows,'result.rows',r=>[r],(_,[r])=>r),
      cols:joint.references(mask.cols,'result.cols',c=>[previousOffset+c],(_,[c])=>c-nextOffset),
      cells:joint.references(mask.cells,'result.cells',([r,c])=>[r,previousOffset+c],(_,[r,c])=>[r,c-nextOffset])
    });
    let nextUi = column.table(tableUi);
    // A result selection belongs to both physical axes. Retain the entire
    // rectangle in the same detached history as cell exclusions; independent
    // row/column projection cannot restore a retired corner on undo.
    const selection = tableUi?.selection;
    if (nextUi && (selection || joint.detached.has('result.selection'))) {
      const positions = (first,last) => Array.from({length:Math.abs(last-first)+1},(_,i)=>first+i*Math.sign(last-first));
      const admitted = selection?.from && selection?.to
        && [selection.from.row,selection.to.row].every(r=>Number.isSafeInteger(r)&&inRows(r))
        && [selection.from.col,selection.to.col].every(c=>Number.isSafeInteger(c)&&inColumns(c));
      const restored = joint.references(admitted?[selection]:[],'result.selection',value=>[
        ...positions(value.from.row,value.to.row),...positions(value.from.col,value.to.col).map(c=>previousOffset+c)
      ],(value,mapped)=>{
        const rowCount=Math.abs(value.to.row-value.from.row)+1;
        const rs=mapped.slice(0,rowCount),cs=mapped.slice(rowCount).map(c=>c-nextOffset);
        if(Math.max(...rs)-Math.min(...rs)!==rs.length-1 || Math.max(...cs)-Math.min(...cs)!==cs.length-1) return null;
        const ends=(values,forward)=>forward?[Math.min(...values),Math.max(...values)]:[Math.max(...values),Math.min(...values)];
        const [r1,r2]=ends(rs,value.from.row<=value.to.row),[c1,c2]=ends(cs,value.from.col<=value.to.col);
        return {...value,from:{...value.from,row:r1,col:c1},to:{...value.to,row:r2,col:c2}};
      },{single:true});
      nextUi={...nextUi,selection:restored[0]||null};
    }
    return { payload:withOwnerSourceMetadata({...payload,config},exclusions,column.filters(payload.filters)),tableUi:nextUi,
      detached:{joint:joint.detached,columns:column.detached} };
  }

  function computeGroupedReduction(sourceData, computation) {
    const recipe = groupedReductionRecipe(computation);
    const singletonPolicy = groupedSingletonPolicy(computation, recipe.method);
    const { sourceOwnerKey, sourceRevision, sourceRowIds, sourceColumnIds, mask,
      groups, conditions, resultAxes, sourceProjection } = computation;
    const validIds = ids => Array.isArray(ids) && new Set(ids).size === ids.length
      && ids.every(value => Number.isSafeInteger(value) && value >= 0);
    const span = conditions?.length;
    if (computation.kind !== 'grouped-cell-reduction' || computation.method !== recipe.method
      || computation.title !== recipe.title
      || typeof sourceOwnerKey !== 'string' || !sourceOwnerKey
      || !Number.isSafeInteger(sourceRevision) || sourceRevision < 0
      || !validIds(sourceRowIds) || !validIds(sourceColumnIds)
      || sourceRowIds.length !== sourceData.length || sourceColumnIds.length !== matrixWidth(sourceData)
      || sourceData.length < 2 || !Array.isArray(groups) || !groups.length || !Array.isArray(conditions) || !span
      || groups.some(label => typeof label !== 'string') || conditions.some(label => typeof label !== 'string')) {
      throw new Error('Invalid grouped reduction source proof.');
    }
    const width = groups.length * span;
    const expectedAxes = sourceProjection
      ? groupedProjectedAxes(sourceProjection, sourceRowIds, sourceColumnIds, span, groups.length)
      : groupedPhysicalAxes(sourceColumnIds,span,groups.length);
    const logical = sourceProjection ? projectData(sourceData, sourceProjection) : sourceData;
    if (!expectedAxes || JSON.stringify(resultAxes?.columns) !== JSON.stringify(expectedAxes.columns)
      || JSON.stringify(resultAxes?.rows) !== JSON.stringify(expectedAxes.rows)
      || logical.some(row => row.slice(width).some(isMeaningfulCell))
      || logical.slice(2).some(row => row.some(value => typeof value === 'string' && value.trimStart().startsWith('=')))) {
      throw new Error('Invalid grouped reduction role proof.');
    }
    const rowIndex = new Map(sourceRowIds.map((value,index) => [value,index]));
    const colIndex = new Map((sourceProjection ? sourceColumnIds : sourceColumnIds.slice(0,width))
      .map((value,index) => [value,index]));
    const rowAllowed = value => rowIndex.has(value) && rowIndex.get(value) >= (sourceProjection ? 1 : 2);
    const mapped = sourceProjection ? new Set(expectedAxes.rows.flat()) : null;
    if (!validIds(mask?.rows) || !validIds(mask?.cols) || !Array.isArray(mask?.cells)
      || !mask.rows.every(rowAllowed) || !mask.cols.every(value => colIndex.has(value))
      || (sourceProjection && (mask.rows.length || mask.cols.length))
      || mask.cells.some(pair => !Array.isArray(pair) || pair.length !== 2
        || !rowAllowed(pair[0]) || !colIndex.has(pair[1])
        || (mapped && !mapped.has(`r:${pair[0]}/c:${pair[1]}`)))) {
      throw new Error('Invalid grouped reduction exclusion proof.');
    }
    const included = Shared.hot.applyExclusionsToMatrix(sourceData, {
      rows: mask.rows.map(value => rowIndex.get(value)),
      cols: mask.cols.map(value => colIndex.get(value)),
      cells: mask.cells.map(([r,c]) => [rowIndex.get(r),colIndex.get(c)])
    });
    const observed = Shared.boxStatsModel.collectGroupedObservations(
      sourceProjection ? projectData(included, sourceProjection) : included, {
      groupsCount: groups.length, conditionsCount: span, headerRows: 2,
      parseValue: Shared.numericMoments.observation
    }).observedCellData;
    const reduce = values => {
      if (!values.length) return null;
      if (values.length === 1 && singletonPolicy.singletonPolicy === 'zero') return 0;
      const distribution = Shared.boxStatsModel.computeTraceSummary(values, { assumeFiniteValues: true });
      let value;
      switch (recipe.method) {
        case 'mean': value = distribution.mean; break;
        case 'median': value = distribution.median; break;
        case 'geomean': value = Shared.boxStatsModel.resolveTraceSummary(values,{mode:'geo-mean',distribution}).centerValue; break;
        case 'sd': value = distribution.count > 1 ? distribution.sd : NaN; break;
        case 'sem': value = distribution.count > 1 ? distribution.sd / Math.sqrt(distribution.count) : NaN; break;
        case 'cv': value = distribution.count > 1 && distribution.mean !== 0 ? distribution.sd / Math.abs(distribution.mean) : NaN; break;
      }
      return Number.isFinite(value) ? value : null;
    };
    const columnTitle = index => {
      let label = '';
      for (let n=index; n>=0; n=Math.floor(n/26)-1) label=String.fromCharCode(65+n%26)+label;
      return label;
    };
    return [['', ...groups.map((label,g)=>recipe.columnLabelMode === 'ordinal' ? columnTitle(g) : label)],
      ...conditions.map((label,c) => [recipe.rowLabelMode === 'ordinal' ? String(c+1) : label, ...groups.map((_,g) => {
      const values = observed[g][c];
      return reduce(values);
    })])];
  }

  // Result axes are headers, never observations (even when labels are numeric).
  function groupedReductionDomain(data) {
    let min=Infinity, max=-Infinity;
    for (const row of data.slice(1)) for (const value of row.slice(1)) {
      if (!Number.isFinite(value)) continue;
      min=Math.min(min,value);
      max=Math.max(max,value);
    }
    return Number.isFinite(min) && Number.isFinite(max) ? {min,max} : null;
  }

  function validateGroupedReductionOwners(tabs, resolveRecord) {
    for (const tab of tabs) {
      const binding = tab?.dataBindings?.[0];
      const computed = binding?.computed;
      if (computed?.version !== 5) continue;
      const record = resolveRecord(tab);
      const owners = tabs.filter(owner => owner.datasetId === tab.datasetId
        && owner.dataBindings?.[0]?.groupedReductionOwnerKey === computed.sourceOwnerKey);
      if (!record || tab.type !== 'heatmap' || binding.projection || owners.length !== 1 || owners[0] === tab
        || owners[0].dataBindings[0].computed) {
        throw new Error('Grouped reduction source owner is missing or ambiguous. Save its source with the result.');
      }
      const expected = prepareGroupedReduction(record, owners[0].payload, computed.sourceOwnerKey,
        owners[0].dataBindings[0].projection, computed);
      if (JSON.stringify(expected.computation) !== JSON.stringify(computed)
        || !sameMatrix(expected.data, tab.payload.data)) {
        throw new Error('Grouped reduction differs from its committed source owner.');
      }
      const roles=groupedRoleIdentity(tab.payload.config,computed.resultAxes);
      if(!roles || Object.keys(tab.payload.config?.fontStyles||{}).some(key=>
        isGroupedRoleFontKey(key)&&!groupedRoleFontKeys(roles).includes(key))){
        throw new Error('Grouped result typography does not belong to its physical roles.');
      }
    }
  }

  function computePrimaryData(sourceData, computation, schema) {
    if (computation?.version === 5) {
      if (schema != null) throw new Error('Grouped reduction cannot consume typed summary data.');
      return computeGroupedReduction(sourceData, computation);
    }
    if (computation?.version === 4) return computeSummaryLinkedData(sourceData, computation, schema);
    if (computation?.version === 3) {
      if (schema != null) throw new Error('Raw computation cannot consume typed summary data.');
      return computeRawLinkedData(sourceData, computation);
    }
    if (computation?.version === 2) {
      const expected = summaryXComputation();
      if (Object.keys(computation).sort().join(',') !== Object.keys(expected).sort().join(',')
        || Object.keys(expected).some(key => key !== 'transformSpec' && computation[key] !== expected[key])
        || !computation.transformSpec
        || Object.keys(computation.transformSpec).sort().join(',') !== 'base,pseudoCount,type'
        || Object.keys(expected.transformSpec).some(key => computation.transformSpec[key] !== expected.transformSpec[key])) {
        throw new Error('Unsupported summary computation binding.');
      }
      const reader = summaryXYReader(schema, sourceData);
      const result = Shared.dataTransforms?.applyTransform(sourceData, expected.transformSpec, {
        headerRows: reader.headerRows, startCol: reader.xColumn, endCol: reader.xColumn, invalidNumeric: 'missing'
      });
      if (result?.ok !== true) throw new Error('Summary X transformation failed.');
      return result.data;
    }
    if (schema != null) throw new Error('Raw computation cannot consume typed summary data.');
    if (!computation || computation.version !== 1 || computation.kind !== 'transform'
      || computation.source !== 'canonical' || !/^[A-Za-z0-9:_-]{1,160}$/.test(computation.analysisId || '')
      || computation.transformSpec?.type !== 'log'
      || computation.transformSpec?.base !== 10
      || computation.transformSpec?.pseudoCount !== 0
      || computation.transformOptions?.headerRows !== 1
      || computation.transformOptions?.startCol !== 1
      || computation.transformOptions?.endCol !== 1
      || Object.keys(computation.transformSpec).sort().join(',') !== 'base,pseudoCount,type'
      || Object.keys(computation.transformOptions).sort().join(',') !== 'endCol,headerRows,startCol') {
      throw new Error('Unsupported computed primary dataset binding.');
    }
    const apply = Shared.dataTransforms?.applyTransform;
    if (typeof apply !== 'function') {
      throw new Error('The shared transformation engine is unavailable.');
    }
    const result = apply(sourceData, computation.transformSpec, computation.transformOptions);
    if (result?.ok !== true || !Array.isArray(result.data)) {
      throw new Error(`The computed primary dataset is invalid: ${result?.error || 'transformation failed'}`);
    }
    return result.data;
  }

  function preserveViewDataShape(projected, payloadData) {
    if (!Array.isArray(projected) || !projected.every(Array.isArray)
      || !Array.isArray(payloadData) || !payloadData.every(Array.isArray)) {
      return projected;
    }
    const viewWidth = payloadData.reduce((width, row) => Math.max(width, row.length), 0);
    if (!viewWidth) return projected;
    // Native source tables can expose physical helper columns that are not part
    // of the component view (for example Survival's sparse group columns). A
    // linked projection must restore the view schema, not leak those empty
    // storage columns into the component payload. Never discard a meaningful
    // value: a real structural source edit remains visible and is handled by
    // the source adapter instead of being silently truncated.
    const hasMeaningfulOverflow = projected.some(row => row.slice(viewWidth).some(isMeaningfulCell));
    const shaped = hasMeaningfulOverflow
      ? projected
      : projected.map(row => row.slice(0, viewWidth));
    if (shaped.length >= payloadData.length) return shaped;
    const width = Math.max(viewWidth, ...shaped.map(row => row.length));
    return shaped.concat(Array.from({ length: payloadData.length - shaped.length }, () => new Array(width).fill('')));
  }

  function projectPayload(payload, data, { stale = false, includeData = true, binding, preserveShape = false } = {}) {
    if (!payload || !Array.isArray(data)) throw new TypeError('A source payload and matrix are required.');
    const views = payload.dataViews;
    const sourceProjection = includeData ? projectData(data, binding?.projection) : null;
    const primaryData = includeData
      ? (binding?.computed ? computePrimaryData(sourceProjection, binding.computed, payload.config?.inputData) : sourceProjection)
      : null;
    const rawData = preserveShape && includeData && binding?.computed?.version !== 5
      ? preserveViewDataShape(primaryData, payload.data) : primaryData;
    const nextViews = views && Array.isArray(views.views) ? {
      ...views,
      views: views.views.map(view => {
        if (view.kind === 'raw' || view.id === 'raw') return {
          ...view, data: rawData,
          ...(binding?.computed ? { title: binding.computed.title || 'Computed data', readOnly: true } : {}),
          revision: (Number.isSafeInteger(view.revision) ? view.revision : 0) + (stale ? 1 : 0)
        };
        return view;
      })
    } : views;
    if(stale && nextViews){
      const recompute = Shared.dataViewPersistence?.recomputeDependents;
      if(typeof recompute === 'function'){
        nextViews.views = recompute(nextViews.views, 'raw').views;
      }else{
        nextViews.views = nextViews.views.map(view => view.kind === 'derived'
          ? { ...view, replayable: false, sourceDataStale: true } : view);
      }
    }
    const staleActive = nextViews?.views?.some(view => view.sourceDataStale === true
      && view.id === (payload.activeDataViewId || views?.activeViewId));
    if (staleActive) nextViews.activeViewId = 'raw';
    return { ...withoutIndependentSourceAxes(payload), data: rawData, ...(nextViews ? { dataViews: nextViews } : {}),
      ...(staleActive ? { activeDataViewId: 'raw' } : {}) };
  }
  const id = () => {
    if (global.crypto?.randomUUID) return global.crypto.randomUUID();
    // Use a cryptographically random identifier when supported; never derive
    // dataset identities from timestamps, tab titles or dataset contents.
    if (!global.crypto?.getRandomValues) throw new Error('Secure dataset IDs require crypto.getRandomValues.');
    const bytes = new Uint8Array(16);
    global.crypto.getRandomValues(bytes);
    return Array.from(bytes, x => x.toString(16).padStart(2, '0')).join('');
  };
  // A promotion preserves the independent source's lifetime and allocator.
  // A demotion on history replay must be the same physical matrix, not an
  // arbitrary owner projection that happens to contain equal observations.
  function independentFromLinked(payload, binding, record, { fork = false } = {}) {
    if (!record || binding?.datasetId !== record.id || binding.role !== 'primary') {
      throw new Error('Missing canonical source for independent ownership transfer.');
    }
    const ownerRoleAxes = readBoundOwnerRoleAxes(payload, binding);
    let projected = projectPayload(payload, record.cells, { binding });
    if (fork && binding.computed && projected.dataViews) {
      // The copied primary matrix is now ordinary entered data. Only its
      // Raw descriptor changes authority; existing derived views stay read-only.
      projected = { ...projected, dataViews: { ...projected.dataViews,
        views: projected.dataViews.views.map(view => view.kind === 'raw' || view.id === 'raw'
          ? { ...view, title: 'Raw', readOnly: false } : view) } };
    }
    const grouped= binding.computed?.kind==='grouped-cell-reduction';
    if (!supportsIndependentSourceAxes(payload.type, payload) && !(fork && grouped)) return projected;
    const projection = binding.projection;
    const direct = !binding.computed && sameMatrix(record.cells, projected.data)
      && (!projection || (projection.width === record.columnIds.length
        && projection.cells.length === record.cells.length
        && projection.cells.every((row, r) => row.length === record.cells[r].length
          && row.every((cell, c) => cell === r * projection.width + c || cell === null))));
    if (!fork && !direct) throw new Error('Ownership replay requires the original direct source projection.');
    const evidence = direct ? record : resolveOwnerSourceAxes(projected, binding, record);
    const complete = evidence && !evidence.rowIds.includes(null) && !evidence.columnIds.includes(null);
    const preserveOwnerColumns = ownerRoleAxes
      && ownerRoleAxes.columnIds.length === matrixWidth(projected.data);
    const axes = normalizeSourceAxes(projected.data, preserveOwnerColumns
      ? { columnIds: ownerRoleAxes.columnIds, nextColumnId: ownerRoleAxes.nextColumnId,
        ...(complete ? { rowIds: evidence.rowIds, nextRowId: record.nextRowId } : {}) }
      : complete ? { rowIds: evidence.rowIds, columnIds: evidence.columnIds,
        nextRowId: record.nextRowId, nextColumnId: record.nextColumnId } : {});
    const sourceId = ownerRoleAxes && !fork ? ownerRoleAxes.sourceIdentity : fork ? id() : record.id;
    if(fork && grouped) projected=transferGroupedMatrixRoles(projected,binding.computed,axes);
    if (fork) {
      // The exact canonical projection proves which physical roles survive
      // the copy. A computed primary is a new interpretation, so it cannot
      // transfer selections from the original observations.
      const columns = new Map();
      if (ownerRoleAxes && preserveOwnerColumns) ownerRoleAxes.columnIds.forEach((column,index) => {
        columns.set(column, axes.columnIds[index]);
      });
      else if (!binding.computed && evidence) evidence.columnIds.forEach((column,index) => {
        if (column != null) columns.set(column,axes.columnIds[index]);
      });
      projected = transferSourcePreferences(projected,ownerRoleAxes?.sourceIdentity || record.id,sourceId,columns);
    }
    return { ...projected, sourceAxes: Object.freeze({ version: 1, ...axes,
      sourceId, revision: fork ? 0 : Math.max(ownerRoleAxes?.sourceRevision ?? -1, record.revision) }) };
  }

  // Independent XY sources and linked datasets occupy one scientific
  // identity namespace. A linked group is one source; each independent
  // owner is a separate source even when its archive was appended twice.
  function namespaceArchiveSources(existingTabs, incomingTabs) {
    const sourceIdOf = tab => {
      const axes = readIndependentSourceAxes(tab?.payload);
      if (tab?.datasetId) {
        if (axes) throw new Error('A linked owner cannot carry independent source axes.');
        if (typeof tab.datasetId !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(tab.datasetId)) {
          throw new Error('Invalid linked dataset ID.');
        }
        return tab.datasetId;
      }
      return axes?.sourceId || null;
    };
    const occupied = new Set(existingTabs.map(sourceIdOf).filter(Boolean));
    const reserved = new Set([...occupied, ...incomingTabs.map(sourceIdOf).filter(Boolean)]);
    const claim = value => {
      let next = value;
      if (occupied.has(next)) {
        do { next = id(); } while (reserved.has(next) || occupied.has(next));
      }
      occupied.add(next);
      return next;
    };
    // Reserve linked groups first, so legacy independent collisions cannot
    // rewrite an otherwise valid shared source or split its owners.
    const linked = new Map();
    for (const tab of incomingTabs) {
      if (tab?.datasetId && !linked.has(tab.datasetId)) {
        linked.set(tab.datasetId, claim(tab.datasetId));
      }
    }
    return incomingTabs.map(tab => {
      if (tab?.datasetId) {
        const datasetId = linked.get(tab.datasetId);
        if (datasetId === tab.datasetId) return tab;
        return { ...tab, datasetId, payload:transferSourcePreferences(tab.payload,tab.datasetId,datasetId),
          dataBindings: (tab.dataBindings || []).map(binding => ({
            ...binding, datasetId
          })) };
      }
      const axes = readIndependentSourceAxes(tab?.payload);
      if (!axes?.sourceId) return tab;
      const sourceId = claim(axes.sourceId);
      if (sourceId === axes.sourceId) return tab;
      // This is a new independent lifetime, not a source edit or a
      // reassignment of stored observations. Numerical proofs must be
      // revalidated by their ordinary consumers against the new identity.
      return { ...tab, payload: { ...transferSourcePreferences(tab.payload,axes.sourceId,sourceId),
        sourceAxes: Object.freeze({ ...axes, sourceId, revision: 0 }) } };
    });
  }

  // Consumer admission is a workspace/session concern, not a source
  // validation rule. The store never guesses the input semantics from layout.
  function createStore(workspaceState, { admitSummarySource, admitProjectedSummarySource = false } = {}) {
    if (!workspaceState || !Array.isArray(workspaceState.tabs)) throw new TypeError('Workspace state is required.');
    const datasets = new Map();
    const summaryValidators = new WeakMap();
    function summaryValidator(payload, record, projection) {
      const schemaKey = JSON.stringify(payload.config?.inputData);
      const cached = summaryValidators.get(projection);
      if (cached?.schemaKey === schemaKey && cached.type === payload.type
        && cached.rowIds === record.rowIds && cached.columnIds === record.columnIds) return cached.validator;
      const validator = validateSummaryProjection(payload, record.cells, projection);
      // Only store-owned immutable projections have a reusable validation identity.
      if (Object.isFrozen(projection)) summaryValidators.set(projection, {
        schemaKey, type: payload.type, rowIds: record.rowIds, columnIds: record.columnIds, validator
      });
      return validator;
    }
    function admit(tab) {
      if (isSummaryProjection(tab?.dataBindings?.[0]?.projection)) {
        if (!admitProjectedSummarySource) throw new Error('Typed summary sources require a certified linked projection.');
        return sourceSchemaOf(tab);
      }
      if (typeof admitSummarySource !== 'function') {
        assertRawSourceAdmission(tab?.payload);
        if (tab?.linkedSourceSchema != null) throw new Error('Typed summary sources require a certified linked projection.');
        return null;
      }
      const schema = sourceSchemaOf(tab);
      if (schema && (!Shared.summaryData.supportsSummaryLayout(tab.type, schema) || tab.dataBindings?.[0]?.projection
        || tab.dataBindings?.[0]?.computed || admitSummarySource(tab, schema) !== true)) {
        throw new Error('Typed summary sources require a certified linked projection.');
      }
      return schema;
    }
    const findTab = tabId => workspaceState.tabs.find(tab => tab.id === tabId) || null;
    const members = datasetId => workspaceState.tabs.filter(tab => tab.datasetId === datasetId && !tab.isWelcome);
    function createPromotedRecord(tab, data, schema = null) {
      if (!sameMatrix(tab.payload.data, data)) throw new Error('Promotion requires the committed independent matrix.');
      const axes = readIndependentSourceAxes(tab.payload) || {};
      const datasetId = axes.sourceId || tab.datasetId || id();
      if (datasets.has(datasetId) || workspaceState.tabs.some(other => other !== tab && !other.datasetId
        && other.payload?.sourceAxes?.sourceId === datasetId)) {
        throw new Error('Scientific source identity belongs to another owner.');
      }
      return immutableRecord(datasetId, axes.revision ?? 0, immutableMatrix(data),
        axes.rowIds, axes.nextRowId, axes.columnIds, axes.nextColumnId, schema);
    }
    const ensure = tab => {
      if (!tab || tab.isWelcome || !tab.type || !Array.isArray(tab.payload?.data)) {
        throw new Error('Cannot link a tab without a committed raw-data payload.');
      }
      const schema = admit(tab);
      if (tab.datasetId && datasets.has(tab.datasetId)) {
        const record = datasets.get(tab.datasetId);
        if (!sameSchema(record.schema || null, schema)) throw new Error('Linked source schema conflicts with its owner.');
        return record;
      }
      const record = createPromotedRecord(tab, tab.payload.data, schema);
      datasets.set(record.id, record);
      tab.datasetId = record.id;
      return record;
    };
    const attach = (tab, record, groupId) => {
      if (!tab || !record || !datasets.has(record.id)) throw new Error('Cannot attach missing tab or dataset.');
      tab.datasetId = record.id;
      tab.linkGroupId = groupId;
      tab.dataBindings = [{ role: 'primary', datasetId: record.id }];
    };
    const snapshot = datasetId => {
      const record = datasets.get(datasetId);
      if (!record) throw new Error('Linked dataset is missing.');
      return { id: record.id, revision: record.revision, data: copyMatrix(record.cells), rowIds: record.rowIds, nextRowId: record.nextRowId, columnIds: record.columnIds, nextColumnId: record.nextColumnId, ...(record.schema ? { schema: record.schema } : {}) };
    };
    const makeLink = (sourceTab, targetTab) => {
      if (isSummaryProjection(sourceTab?.dataBindings?.[0]?.projection) || isSummaryProjection(targetTab?.dataBindings?.[0]?.projection)) {
        throw new Error('Duplicating a native summary projection requires a certified owner transaction.');
      }
      const sourceSchema = admit(sourceTab), targetSchema = admit(targetTab);
      if (!sameSchema(sourceSchema, targetSchema)) throw new Error('Linked source and target schemas differ.');
      if (sourceSchema) normalizeSourceSchema(targetSchema, targetTab.payload.data);
      const record = ensure(sourceTab);
      const groupId = sourceTab.linkGroupId || id();
      sourceTab.linkGroupId = groupId;
      sourceTab.dataBindings = [{ ...sourceTab.dataBindings?.[0], role: 'primary', datasetId: record.id }];
      attach(targetTab, record, groupId);
      targetTab.dataBindings = JSON.parse(JSON.stringify(sourceTab.dataBindings));
      delete targetTab.dataBindings[0].groupedReductionOwnerKey;
      return snapshot(record.id);
    };
    const makeGroupedReductionLink = (source, target, recipe = {}, validatePrepared = null) => {
      if (source === target || !workspaceState.tabs.includes(source) || !workspaceState.tabs.includes(target)
        || target.type !== 'heatmap' || target.datasetId || source.dataBindings?.[0]?.computed
        || (source.prismBinding && !source.dataBindings?.[0]?.projection)) {
        throw new Error('Grouped reduction requires an admitted raw source owner and a new Heatmap.');
      }
      const record = source.datasetId ? datasets.get(source.datasetId) : createPromotedRecord(source, source.payload.data);
      if (!record) throw new Error('Grouped reduction source is unavailable.');
      const sourceBinding = source.dataBindings?.[0];
      const ownerKey = sourceBinding?.groupedReductionOwnerKey || id();
      const prepared = prepareGroupedReduction(record, source.payload, ownerKey, sourceBinding?.projection, recipe);
      if(validatePrepared && !validatePrepared(prepared)) throw new Error('Grouped reduction does not match the admitted source contract.');
      const groupId = source.linkGroupId || id();
      if (!source.datasetId) datasets.set(record.id, record);
      source.datasetId = record.id;
      source.linkGroupId = groupId;
      source.dataBindings = [{ ...sourceBinding, role: 'primary', datasetId: record.id, groupedReductionOwnerKey: ownerKey }];
      attach(target, record, groupId);
      target.dataBindings[0].computed = prepared.computation;
      return prepared;
    };
    // Native imports discover other views by their import key. Ordinary
    // computed owners bind directly to the chosen live source instead.
    const prepareViewBinding = (tab, { sourceKey, data, projection, computed }, { sourceOwner, promotion = false } = {}) => {
      if (!workspaceState.tabs.includes(tab) || typeof sourceKey !== 'string' || !sourceKey) {
        throw new Error('Imported source views require a live owner and source identity.');
      }
      const typed = isSummaryProjection(projection);
      if (computed && !typed) throw new Error('A typed projection is required for this computation.');
      if (!typed || !admitProjectedSummarySource) assertRawSourceAdmission(tab.payload);
      if (typed && !admitProjectedSummarySource) throw new Error('Typed summary sources require a certified linked projection.');
      if (tab.linkedSourceSchema != null) throw new Error('Typed summary sources require a certified native projection.');
      if (sourceOwner && (sourceOwner === tab || !workspaceState.tabs.includes(sourceOwner)
        || !datasets.has(sourceOwner.datasetId) || sourceOwner.dataBindings?.[0]?.sourceKey !== sourceKey)) {
        throw new Error('The requested linked source owner is unavailable.');
      }
      const existing = sourceOwner || (!promotion && workspaceState.tabs.find(other => other !== tab
        && other.dataBindings?.[0]?.sourceKey === sourceKey && datasets.has(other.datasetId)));
      if (promotion && (tab.datasetId || tab.prismBinding || !typed || computed || existing)) {
        throw new Error('Invalid independent typed source promotion.');
      }
      const record = existing ? datasets.get(existing.datasetId) : promotion
        ? createPromotedRecord(tab, data) : immutableRecord(id(), 0, immutableMatrix(data));
      const datasetId = record.id;
      const groupId = existing?.linkGroupId || id();
      if (record.schema) throw new Error('Typed summary sources require a certified native projection.');
      if (existing && isSummaryProjection(existing.dataBindings[0].projection) !== typed) throw new Error('Native source projections disagree on input kind.');
      if (typed) {
        const validated = validateSummaryProjection(tab.payload, record.cells, projection);
        validateSummarySourceIdentities(projection, record.rowIds, record.columnIds);
        if (existing && (!sameSchema(existing.dataBindings[0].projection.summaryRoles, projection.summaryRoles)
          || !sameMatrix(record.cells, data))) throw new Error('Conflicting native summary source.');
        const primary = computed ? computePrimaryData(validated.matrix, computed, validated.schema) : validated.matrix;
        if (!sameMatrix(primary, tab.payload.data)) throw new Error('Native summary owner differs from its source projection.');
        Shared.summaryData.withSourcePayload(tab.payload, validated.schema, primary);
      }
      const primary = projectData(record.cells, projection); // Validate before publishing the binding.
      if (!typed && projection && ['line', 'scatter'].includes(tab.type)
        && !sameOwnerSourceValues(primary, tab.payload.data)) {
        throw new Error('Native XY owner differs from its source projection.');
      }
      const ownedProjection = projection ? bindRowPlan(JSON.parse(JSON.stringify(projection)), record, tab.payload.config?.inputData) : null;
      const boundPrimary = projectData(record.cells, ownedProjection);
      const ownerRoleAxes = captureOwnerRoleAxes(tab.payload, boundPrimary);
      if (tab.type === 'roc' && tab.payload.config?.rocAnalysisRoles && !ownerRoleAxes) {
        throw new Error('Linked ROC source has no unique semantic role-axis mapping.');
      }
      const binding = { role: 'primary', datasetId, sourceKey, projection: ownedProjection,
        ...(ownerRoleAxes ? { ownerRoleAxes } : {}),
        ...(computed ? {computed: JSON.parse(JSON.stringify(computed))} : {}) };
      return {
        record,
        primary: boundPrimary,
        publish(){
          if (!existing) datasets.set(datasetId, record);
          tab.datasetId = datasetId;
          tab.linkGroupId = groupId;
          tab.dataBindings = [binding];
          tab.linkedDatasetRevision = record.revision;
          tab.savedDatasetRevision = record.revision;
          if (existing) {
            const index = workspaceState.tabs.indexOf(tab);
            workspaceState.tabs.splice(index, 1);
            const last = workspaceState.tabs.findLastIndex(item => item.datasetId === datasetId);
            workspaceState.tabs.splice(last + 1, 0, tab);
          }
          return record;
        }
      };
    };
    const bindView = (tab, spec, options) => prepareViewBinding(tab, spec, options).publish();
    const prepareImportView = (tab, spec) => prepareViewBinding(tab, spec);
    const importView = (tab, spec) => bindView(tab, spec);
    const makeSummaryLink = (source, target, computed) => {
      if (!workspaceState.tabs.includes(source) || !workspaceState.tabs.includes(target)
        || source === target || target.datasetId) {
        throw new Error('A summary link requires two live compatible owners.');
      }
      if (computed == null) {
        // Validate the editable destination before promoting an independent
        // source. Never expand native or computed-source edit authority.
        if (!canLinkEditableSummaryOwner(source, target.type)
          || target.payload?.type !== target.type
          || !sameSchema(normalizeSourceSchema(source.payload.config.inputData, source.payload.data),
            normalizeSourceSchema(target.payload.config?.inputData, target.payload.data))
          || !sameMatrix(source.payload.data, target.payload.data)) {
          throw new Error('The editable summary owner differs from its admitted source.');
        }
      }
      if (!source.datasetId) {
        bindView(source, { sourceKey: 'summary:' + id(), data: source.payload.data,
          projection: summaryIdentityProjection(source.payload) }, { promotion: true });
      }
      const binding = source.dataBindings?.[0], record = datasets.get(source.datasetId);
      if (!record || !isSummaryProjection(binding?.projection) || binding.computed) {
        throw new Error('A summary link requires a canonical typed source owner.');
      }
      return bindView(target, { sourceKey: binding.sourceKey, data: record.cells,
        projection: binding.projection, computed }, { sourceOwner: source });
    };
    const unlink = tab => {
      if (!tab?.datasetId) return false;
      tab.datasetId = null;
      tab.linkGroupId = null;
      tab.dataBindings = [];
      tab.linkedDatasetRevision = tab.savedDatasetRevision = null;
      tab.linkedDatasetProjectionPending = false;
      return true;
    };
    // A structural caller must be able to plan its owners against the exact
    // immutable candidate before the canonical revision becomes visible.
    // The store stays independent of components; rejecting the candidate has
    // no effect on source data, revision or identity allocation.
    const publish = (record, next, prepare) => {
      if (prepare && prepare(record, next) === false) return { changed: false, blocked: true, revision: record.revision };
      if (datasets.get(record.id) !== record) throw new Error('Source changed during transaction preparation.');
      datasets.set(record.id, next);
      return { changed: true, revision: next.revision, before: record, after: next,
        members: members(record.id).map(tab => tab.id) };
    };
    const commit = ({ datasetId, expectedRevision, originTabId, changes, appendRows = 0, prepare }) => {
      const record = datasets.get(datasetId);
      if (!record) throw new Error('Dataset not found.');
      if (record.revision !== expectedRevision) throw new Error('Stale dataset revision; edit must be retried.');
      const origin = members(datasetId).find(tab => tab.id === originTabId);
      if (!origin) throw new Error('Origin tab is not bound to this dataset.');
      if (origin.dataBindings?.[0]?.computed) {
        throw new Error('A computed primary workspace cannot edit canonical source data.');
      }
      if (!Number.isSafeInteger(appendRows) || appendRows < 0) throw new TypeError('Invalid source row growth.');
      if (record.schema && !sameSchema(admit(origin), record.schema)) throw new Error('Linked source schema conflicts with its owner.');
      const projection = origin.dataBindings?.[0]?.projection;
      const typedProjection = isSummaryProjection(projection);
      if (typedProjection && appendRows) throw new Error('Linked summary structure changes are not certified.');
      const nativeEditor = typedProjection ? summaryValidator(origin.payload, record, projection) : null;
      if (record.schema && appendRows) throw new Error('Linked summary structure changes are not certified.');
      const editor = record.schema ? Shared.summaryData.createEditorModel(record.schema, record.cells) : null;
      if (!Array.isArray(changes) || (!changes.length && !appendRows)) return { changed: false, revision: record.revision };
      const newRows = record.cells.slice();
      const rowIds = appendRows ? record.rowIds.slice() : record.rowIds;
      for (let index = 0; index < appendRows; index++) {
        newRows.push(Object.freeze(Array(record.columnIds.length).fill('')));
        rowIds.push(record.nextRowId + index);
      }
      const touchedRows = new Map();
      let modified = appendRows > 0;
      const requested = new Map();
      for (const change of changes) {
        assertScalar(change?.value);
        const row = change?.row, col = change?.col;
        if (!Number.isSafeInteger(row) || !Number.isSafeInteger(col)
          || row < 0 || row >= newRows.length || col < 0 || col >= record.columnIds.length) {
          throw new RangeError('Linked edit is outside the canonical source dataset.');
        }
        if (nativeEditor) {
          const index = row * projection.width + col;
          const local = nativeEditor.mapped.get(index);
          if (!local) throw new RangeError('Edit is outside the native summary projection.');
          if (nativeEditor.editor.validateCell(local.row, local.col, change.value).status === 'invalid') {
            throw new RangeError('Invalid native summary role mapping or value.');
          }
          if (requested.has(index) && !Object.is(requested.get(index), change.value)) throw new Error('Conflicting edits of one native summary cell.');
          requested.set(index, change.value);
        }
        if (editor && editor.validateCell(row, col, change.value).status === 'invalid') {
          throw new RangeError('Invalid edit of a linked summary source role.');
        }
        if (!touchedRows.has(row)) touchedRows.set(row, newRows[row].slice());
        const mutableRow = touchedRows.get(row);
        const previousValue = mutableRow[col];
        if ('previous' in change && !Object.is(previousValue, change.previous)) {
          throw new Error('Linked edit was based on stale source data.');
        }
        if (!Object.is(previousValue, change.value)) {
          // A mapped mean-role header owns the logical dataset title. The
          // validated physical block may repeat that title in its statistic
          // headers; blank headers are a distinct, ordinary representation.
          if (nativeEditor && row === 0 && projection.summaryRoles[col] === 'mean') {
            for (let follower = col + 1; follower < col + nativeEditor.datasetRoleWidth; follower++) {
              const title = mutableRow[follower];
              if (!isMeaningfulCell(title)) continue;
              if (!Object.is(title, previousValue)) {
                throw new Error('Conflicting native summary dataset role titles.');
              }
              mutableRow[follower] = change.value;
            }
          }
          while (mutableRow.length <= col) mutableRow.push('');
          mutableRow[col] = change.value;
          modified = true;
        }
      }
      if (!modified) return { changed: false, revision: record.revision };
      touchedRows.forEach((row, index) => { newRows[index] = Object.freeze(row); });
      const revision = record.revision + 1;
      // Every admitted owner agrees on the canonical physical roles. Only
      // the origin's touched role values need validation; inactive owners
      // remain lazily projected by the existing workspace lifecycle.
      return publish(record, immutableRecord(datasetId, revision, Object.freeze(newRows), rowIds,
        record.nextRowId + appendRows, record.columnIds, record.nextColumnId, record.schema), prepare);
    };
    function validateSummaryRowChange(record, next, { splice = false } = {}) {
      const owners = members(record.id);
      const categorical = describeSummaryAxisOwners(owners, record, 'condition');
      if (!sameValues(record.columnIds, next.columnIds) || next.rowIds[0] !== record.rowIds[0]) {
        throw new Error('Linked summary history cannot change physical source identities outside observation rows.');
      }
      const previous = new Map(record.rowIds.map((id, row) => [id, row]));
      let last = -1;
      for (const [row, id] of next.rowIds.entries()) {
        const old = previous.get(id);
        if (old !== undefined) {
          if (old <= last || !sameValues(record.cells[old], next.cells[row])) {
            throw new Error('Linked summary row change cannot reorder or overwrite existing source identities.');
          }
          last = old;
        } else if (splice && (id < record.nextRowId || (categorical && (typeof next.cells[row][0] !== 'string' || !next.cells[row][0].trim()))
          || next.cells[row].some((value, col) => isMeaningfulCell(value) && !(categorical && col === 0)))) {
          throw new Error('Linked summary row insertion requires new blank source identities (apart from native condition labels).');
        }
      }
      for (const member of owners) {
        if (categorical) {
          if (!projectCategoricalAxes(member.payload, member.dataBindings[0], record, next)) {
            throw new Error('Linked summary condition change has an incompatible owner projection.');
          }
          continue;
        }
        const projection = member.dataBindings?.[0]?.projection;
        if (!isSummaryProjection(projection) || !projection.rowPlan) throw new Error('Linked summary structure changes are not certified for this projection.');
        const projected = projectBinding(member.payload, member.dataBindings[0], next);
        const validated = validateSummaryProjection(projected.payload, next.cells, projected.binding.projection);
        Shared.summaryData.validateIndependentDimensions(validated.schema, validated.matrix.length - 1);
      }
    }
    function validateSummaryColumnChange(record, next, selections, originTabId = null) {
      const owners = members(record.id), layouts = describeSummaryAxisOwners(owners, record, 'dataset');
      if (!layouts || !(selections instanceof Map) || !sameValues(record.rowIds, next.rowIds)) {
        throw new Error('Linked summary dataset changes require compatible complete owner blocks.');
      }
      const old = new Map(record.columnIds.map((id, col) => [id, col]));
      let last = -1;
      for (const [col, id] of next.columnIds.entries()) {
        const previous = old.get(id);
        if (previous !== undefined) {
          if (previous <= last || record.cells.some((row, r) => !Object.is(row[previous], next.cells[r][col]))) {
            throw new Error('Linked summary dataset change cannot reorder or overwrite existing source identities.');
          }
          last = previous;
        } else if (originTabId && (id < record.nextColumnId || next.cells.slice(1).some(row => isMeaningfulCell(row[col]))
          || typeof next.cells[0][col] !== 'string' || !next.cells[0][col].trim())) {
          throw new Error('Linked summary dataset insertion requires new blank statistic cells and source titles.');
        }
      }
      const layout = layouts.values().next().value, span = layout.reader.roles.length;
      const prefix = layout.prefix;
      const physical = columnIdentityTransform(record.columnIds, next.columnIds);
      if (!physical.blocks(span, prefix)) throw new Error('Linked summary dataset change must preserve complete native role blocks.');
      const anchors = ids => ids.filter((_id, col) => col >= prefix && (col - prefix) % span === 0);
      const previousAnchors = anchors(record.columnIds), nextAnchors = anchors(next.columnIds);
      const added = nextAnchors.filter(id => !old.has(id));
      const retained = new Set(nextAnchors), removed = previousAnchors.filter(id => !retained.has(id));
      if (originTabId) {
        if (added.length + removed.length !== 1 || removed.some(id => !layouts.get(originTabId)?.groups.some(group => group.id === id))) {
          throw new Error('A linked summary dataset splice must insert or delete one visible source block.');
        }
        if (added.length) {
          const col = next.columnIds.indexOf(added[0]), title = next.cells[0][col];
          if (next.cells[0].slice(col, col + span).some(value => value !== title)) {
            throw new Error('A new native summary role block requires one source title.');
          }
        }
      }
      for (const member of owners) {
        const selected = selections.get(member.id), expectedAdded = member.id === originTabId ? added : [];
        if (!Array.isArray(selected) || (originTabId && !sameValues(expectedAdded, selected.filter(id => !old.has(id)))) || !projectSummaryAxes(member.payload, member.dataBindings[0], record, next,
          new Map(), selected)) throw new Error('Linked summary dataset change has an incompatible owner projection.');
      }
    }
    function validateSummaryColumnPermutation(record, next, prepare, datasetSelections = null) {
      const oldColumns = new Map(record.columnIds.map((id, column) => [id, column]));
      if (typeof prepare !== 'function' || datasetSelections != null
        || !sameValues(record.rowIds, next.rowIds) || !isColumnPermutation(record.columnIds, next.columnIds)
        || record.cells.length !== next.cells.length
        || record.cells.some((row, rowIndex) => next.columnIds.some((id, nextColumn) =>
          !Object.is(row[oldColumns.get(id)], next.cells[rowIndex][nextColumn])))) {
        throw new Error('Linked summary column reorder requires an exact owner transaction and physical permutation.');
      }
    }
    const replace = ({ datasetId, expectedRevision, originTabId, data, rowIds, nextRowId, structure, datasetSelections, summaryFormat, prepare }) => {
      const record = datasets.get(datasetId);
      if (!record || record.revision !== expectedRevision) {
        throw new Error('Stale or unauthorized linked dataset replacement.');
      }
      const origin = members(datasetId).find(tab => tab.id === originTabId);
      if (!origin) throw new Error('Stale or unauthorized linked dataset replacement.');
      if (origin.dataBindings?.[0]?.computed) {
        throw new Error('Cannot replace read-only computed primary data.');
      }
      if (!Array.isArray(data) || !data.every(Array.isArray)) throw new TypeError('A linked dataset must be a matrix represented by row arrays.');
      const typedProjection = isSummaryProjection(origin.dataBindings?.[0]?.projection);
      const typedColumns = typedProjection && structure?.axis === 'column' && structure.kind === 'splice';
      const typedColumnPermutation = typedProjection && structure?.axis === 'column' && structure.kind === 'permutation';
      const formatChange = summaryFormat !== undefined;
      if (formatChange && (!typedProjection || structure || rowIds != null || nextRowId != null || datasetSelections)) {
        throw new Error('A linked summary format change cannot also change physical source structure.');
      }
      if (record.schema || (typedProjection && !typedColumns && !typedColumnPermutation && !formatChange && (rowIds == null || structure
        || (!origin.dataBindings[0].projection.rowPlan && !describeCategoricalAxes(origin.payload, origin.dataBindings[0], record)?.conditionsEditable)))) {
        throw new Error('Linked summary replacement requires a certified structural transaction.');
      }
      const axes = planSourceAxes(record, data, structure, { rowIds, nextRowId });
      if (!formatChange && sameValues(axes.rowIds, record.rowIds) && sameValues(axes.columnIds, record.columnIds)
        && axes.nextRowId === record.nextRowId && axes.nextColumnId === record.nextColumnId
        && sameMatrix(record.cells, data)) {
        return { changed: false, revision: record.revision };
      }
      const revision = record.revision + 1;
      const next = immutableRecord(datasetId, revision, immutableMatrix(data),
        axes.rowIds, axes.nextRowId, axes.columnIds, axes.nextColumnId);
      if (formatChange) {
        const owners = members(datasetId), plan = planNativeSummaryFormat(owners, record, summaryFormat);
        if (!plan || !sameMatrix(plan.data, data) || !sameValues(record.rowIds, next.rowIds)
          || !sameValues(record.columnIds, next.columnIds)) throw new Error('Invalid canonical summary format conversion.');
        for (const owner of owners) projectNativeSummaryFormat(owner.payload, owner.dataBindings[0], next, plan.summaryFormat);
      } else if (typedColumns) validateSummaryColumnChange(record, next, datasetSelections, originTabId);
      else if (typedColumnPermutation) validateSummaryColumnPermutation(record, next, prepare, datasetSelections);
      else if (typedProjection) validateSummaryRowChange(record, next, { splice: true });
      return publish(record, next, prepare);
    };
    const restore = ({ datasetId, expectedCells, cells, rowIds, columnIds, datasetSelections, summaryFormat, prepare }) => {
      const record = datasets.get(datasetId);
      if (!record || record.cells !== expectedCells) throw new Error('Dataset history no longer matches its source.');
      if (!Object.isFrozen(cells) || !cells.every(Object.isFrozen)) throw new TypeError('History requires immutable source cells.');
      cells.forEach(row => row.forEach(assertScalar));
      const typedMembers = members(datasetId).filter(member => isSummaryProjection(member.dataBindings?.[0]?.projection));
      if (typedMembers.length && (!Array.isArray(rowIds) || !Array.isArray(columnIds))) {
        throw new Error('Linked summary history requires explicit physical source identities.');
      }
      const axes = restoreSourceAxes(record, cells, { rowIds, columnIds });
      const next = immutableRecord(datasetId, record.revision + 1, cells,
        axes.rowIds, axes.nextRowId, axes.columnIds, axes.nextColumnId, record.schema);
      if (summaryFormat !== undefined) {
        const owners = members(datasetId), source = describeNativeSummaryFormat(owners, record);
        const target = Shared.summaryData.describeFormat(summaryFormat);
        if (sameSchema(source.format, target) || datasetSelections || !sameValues(record.rowIds, next.rowIds)
          || !sameValues(record.columnIds, next.columnIds)) throw new Error('Invalid linked summary format history.');
        // Replay the exact immutable source snapshot, not an inverse floating
        // point conversion. One direction must match the original conversion.
        const convert = Shared.summaryData.convertPhysicalMeanUncertainty;
        let matches = false;
        try { matches = sameMatrix(convert(source.format, target, record.cells, source.prefix), cells); }
        catch (error) { if (!(error instanceof RangeError)) throw error; }
        if (!matches) matches = sameMatrix(convert(target, source.format, cells, source.prefix), record.cells);
        if (!matches) throw new Error('Linked summary format history does not match the canonical conversion.');
        for (const owner of owners) projectNativeSummaryFormat(owner.payload, owner.dataBindings[0], next, target);
      } else if (typedMembers.length) {
        if (!sameValues(record.columnIds, next.columnIds)) {
          if (isColumnPermutation(record.columnIds,next.columnIds)) validateSummaryColumnPermutation(record,next,prepare,datasetSelections);
          else validateSummaryColumnChange(record, next, datasetSelections);
        } else if (!sameValues(record.rowIds, next.rowIds)) {
          validateSummaryRowChange(record, next);
        } else {
          for (const member of typedMembers) validateSummaryProjection(member.payload, cells, member.dataBindings[0].projection);
        }
      }
      return publish(record, next, prepare);
    };
    function collectFromTabs(tabs) {
      if (!Array.isArray(tabs)) throw new TypeError('Expected workspace tab list.');
      const prepared = new Map();
      const groups = new Map();
      const sourceGroups = new Map();
      const rowIdentities = new Map();
      const columnIdentities = new Map();
      const sourceRevisions = new Map();
      const completedGroups = new Set();
      const projectionKinds = new Map();
      let precedingGroup = null;
      for (const tab of tabs) {
        const currentGroup = tab && !tab.isWelcome ? (tab.linkGroupId || null) : null;
        if (currentGroup !== precedingGroup) {
          if (precedingGroup) completedGroups.add(precedingGroup);
          if (currentGroup && completedGroups.has(currentGroup)) {
            throw new Error('Linked tabs must form a contiguous group.');
          }
          precedingGroup = currentGroup;
        }
        if (!tab || tab.isWelcome || !tab.datasetId) continue;
        const schema = admit(tab);
        if (!/^[A-Za-z0-9_-]{1,160}$/.test(tab.datasetId)
          || !/^[A-Za-z0-9_-]{1,160}$/.test(tab.linkGroupId || '')
          || !Array.isArray(tab.payload?.data)
          || tab.dataBindings?.[0]?.datasetId !== tab.datasetId) {
          throw new Error('Invalid linked tab dataset/group binding.');
        }
        const oldGroup = groups.get(tab.linkGroupId);
        if (oldGroup && oldGroup !== tab.datasetId) throw new Error('Group contains multiple source datasets.');
        groups.set(tab.linkGroupId, tab.datasetId);
        if (sourceGroups.has(tab.datasetId) && sourceGroups.get(tab.datasetId) !== tab.linkGroupId) {
          throw new Error('A linked source cannot belong to multiple visual groups.');
        }
        sourceGroups.set(tab.datasetId, tab.linkGroupId);
        const matrix = copyMatrix(tab.linkedSourceData || tab.payload.data);
        if (tab.dataBindings[0].projection && !tab.linkedSourceData) {
          throw new Error('A projected tab requires its canonical source during hydration.');
        }
        const projection = tab.dataBindings[0].projection;
        const roles = isSummaryProjection(projection) ? projection.summaryRoles : null;
        if (projectionKinds.has(tab.datasetId) && !sameSchema(projectionKinds.get(tab.datasetId), roles)) {
          throw new Error('Conflicting native summary source projections.');
        }
        projectionKinds.set(tab.datasetId, roles);
        const projected = projectData(matrix, projection);
        const computed = tab.dataBindings[0].computed;
        const primary = computed ? computePrimaryData(projected, computed, tab.payload.config?.inputData) : projected;
        if (tab.dataBindings[0].ownerRoleAxes) {
          normalizeOwnerRoleAxes({ ...tab.payload, data: primary }, tab.dataBindings[0].ownerRoleAxes);
        }
        if ((roles || computed?.version === 3 || computed?.version === 5) && !sameMatrix(primary, tab.payload.data)) throw new Error('Computed owner differs from its source projection.');
        const existing = prepared.get(tab.datasetId);
        if (!existing) prepared.set(tab.datasetId, immutableRecord(tab.datasetId, 0, immutableMatrix(matrix), undefined, undefined, undefined, undefined, schema));
        else if (!sameSchema(existing.schema || null, schema)) throw new Error('Linked dataset contains conflicting source schemas.');
        else if (matrix.length !== existing.cells.length || matrix.some((row, i) =>
          row.length !== existing.cells[i].length || row.some((value, j) => !Object.is(value, existing.cells[i][j])))) {
          throw new Error(`Linked dataset ${tab.datasetId} contains conflicting source matrices.`);
        }
        const mergedRows = reconcileSourceRowMetadata(
          rowIdentities.get(tab.datasetId), tab.linkedSourceRows);
        if (mergedRows) rowIdentities.set(tab.datasetId, mergedRows);
        const mergedColumns = reconcileSourceColumnMetadata(columnIdentities.get(tab.datasetId), tab.linkedSourceColumns);
        if (mergedColumns) columnIdentities.set(tab.datasetId, mergedColumns);
        const revision = reconcileSourceRevision(sourceRevisions.get(tab.datasetId), tab.linkedSourceRevision);
        if (revision != null) sourceRevisions.set(tab.datasetId, revision);
      }
      // Resolve metadata after inspecting *all* members. A legacy first tab
      // may lack row IDs even though a sibling has the canonical identities.
      // Validation is complete before publishing any dataset to the store.
      for (const [datasetId, current] of prepared) {
        const rows = rowIdentities.get(datasetId), columns = columnIdentities.get(datasetId);
        prepared.set(datasetId, immutableRecord(datasetId, sourceRevisions.get(datasetId) ?? 0, current.cells,
          rows?.ids, rows?.nextId, columns?.ids, columns?.nextId, current.schema));
      }
      for (const tab of tabs) {
        const projection = tab?.dataBindings?.[0]?.projection;
        if (isSummaryProjection(projection)) {
          const record = prepared.get(tab.datasetId);
          validateSummarySourceIdentities(projection, record.rowIds, record.columnIds);
        }
      }
      validateGroupedReductionOwners(tabs,tab=>prepared.get(tab.datasetId));
      return prepared;
    }
    const validateTabs = tabs => { collectFromTabs(tabs); return true; };
    const rebuildFromTabs = (tabs = workspaceState.tabs) => {
      const prepared = collectFromTabs(tabs); // Fail atomically.
      datasets.clear();
      prepared.forEach((value, key) => datasets.set(key, value));
      for (const tab of tabs) if (tab?.datasetId && tab.prismBinding && tab.dataBindings[0]?.projection
        && !isSummaryProjection(tab.dataBindings[0].projection)) {
        const projection = describeRows(tab.dataBindings[0].projection, { tableType: tab.prismBinding.tableType,
          adapter: tab.prismBinding.component === 'survival' ? 'survival' : tab.prismBinding.component,
          generatedCategoryLabels: tab.prismBinding.component === 'pie' && !tab.prismBinding.rowTitlesDatasetId && !tab.prismBinding.xDatasetId });
        tab.dataBindings[0].projection = bindRowPlan(projection, datasets.get(tab.datasetId));
      }
      // The store takes ownership at hydration; tabs retain only their bindings.
      for (const tab of tabs) if (tab?.datasetId) {
        const record = datasets.get(tab.datasetId);
        if (isSummaryProjection(tab.dataBindings[0]?.projection)) {
          tab.dataBindings[0].projection = bindRowPlan(tab.dataBindings[0].projection, record, tab.payload.config?.inputData);
        }
        if (record?.schema) tab.payload = { ...tab.payload, config: { ...tab.payload.config, inputData: record.schema } };
        tab.linkedDatasetRevision = tab.savedDatasetRevision = record.revision;
        delete tab.linkedSourceData; delete tab.linkedSourceRows; delete tab.linkedSourceColumns; delete tab.linkedSourceSchema;
        delete tab.linkedSourceRevision;
      }
    };
    // Runtime rollback checkpoints retain immutable source identities so that
    // existing history entries remain valid after a failed document restore.
    const captureState = () => Array.from(datasets.values());
    const restoreState = checkpoint => {
      if (!Array.isArray(checkpoint)) throw new TypeError('Invalid dataset checkpoint.');
      const prepared = new Map();
      for (const item of checkpoint) {
        if (!/^[A-Za-z0-9_-]{1,160}$/.test(item?.id || '')
          || !Number.isSafeInteger(item.revision) || item.revision < 0 || prepared.has(item.id)) {
          throw new Error('Invalid dataset checkpoint.');
        }
        if (item.schema && typeof admitSummarySource !== 'function') throw new Error('Typed summary sources require a certified linked projection.');
        const copied = copyMatrix(item.cells);
        const cells = Object.isFrozen(item.cells) && item.cells.every(Object.isFrozen)
          ? item.cells : Object.freeze(copied.map(Object.freeze));
        prepared.set(item.id, immutableRecord(item.id, item.revision, cells, item.rowIds, item.nextRowId, item.columnIds, item.nextColumnId, item.schema));
      }
      datasets.clear();
      prepared.forEach((value, key) => datasets.set(key, value));
    };
    // Restore only the affected immutable canonical record.
    const restoreDetachedRecord = (record, payload) => {
      if (!record || datasets.has(record.id) || !Object.isFrozen(record)
        || !Object.isFrozen(record.cells) || !record.cells.every(Object.isFrozen)
        || !/^[A-Za-z0-9_-]{1,160}$/.test(record.id)) throw new Error('Invalid retired dataset record.');
      if (!payload || !sameMatrix(payload.data, record.cells)) return null;
      let next = record;
      if (supportsIndependentSourceAxes(payload.type, payload)) {
        const axes = readIndependentSourceAxes(payload);
        if (!axes || axes.sourceId !== record.id || !sameValues(axes.rowIds, record.rowIds)
          || !sameValues(axes.columnIds, record.columnIds)) return null;
        // Earlier independent undo/redo may have advanced the revision and
        // allocator while returning to the same observations. Never rewind.
        // Keep the exact immutable matrix reference used by linked history.
        next = immutableRecord(record.id, Math.max(record.revision, axes.revision), record.cells,
          record.rowIds, Math.max(record.nextRowId, axes.nextRowId),
          record.columnIds, Math.max(record.nextColumnId, axes.nextColumnId), record.schema);
      }
      datasets.set(next.id, next);
      return next;
    };
    const prune = () => {
      for (const datasetId of datasets.keys()) if (!members(datasetId).length) datasets.delete(datasetId);
    };
    return Object.freeze({ ensure, makeLink, makeGroupedReductionLink, makeSummaryLink, importView, prepareImportView, unlink, snapshot, commit, replace, restore, members, findTab, validateTabs, rebuildFromTabs, captureState, restoreState, restoreDetachedRecord, prune,
      get: datasetId => datasets.get(datasetId) || null,
      datasetCount: () => datasets.size });
  }
  api.createProjectionEditValidator = createProjectionEditValidator;
  api.isSummaryProjection = isSummaryProjection;
  api.validateSummaryProjection = validateSummaryProjection;
  api.normalizeSourceSchema = normalizeSourceSchema;
  api.sourceSchemaOf = sourceSchemaOf;
  api.rawOwnerTypes = rawOwnerTypes;
  api.canLinkPayload = canLinkPayload;
  api.canLinkEditableSummaryOwner = canLinkEditableSummaryOwner;
  api.prepareLinkedSummaryTargetPayload = prepareLinkedSummaryTargetPayload;
  api.prepareLinkedTargetPayload = prepareLinkedTargetPayload;
  api.copyMatrix = copyMatrix;
  api.projectData = projectData;
  api.projectRows = projectRows;
  api.describeRows = describeRows;
  api.appendedRows = appendedRows;
  api.localRowKey = localRowKey;
  api.projectionRowKeys = projectionRowKeys;
  api.applyLocalChanges = applyLocalChanges;
  api.composeLocalChanges = composeLocalChanges;
  api.projectRowExclusions = projectRowExclusions;
  api.withOwnerSourceMetadata = withOwnerSourceMetadata;
  api.remapRowValues = remapRowValues;
  api.remapRowExclusions = remapRowExclusions;
  api.planDirectRowSplice = planDirectRowSplice;
  api.describeSummaryAxisOwners = describeSummaryAxisOwners;
  api.summaryBlockAt = summaryBlockAt;
  api.planSummarySplice = planSummarySplice;
  api.projectSummaryAxes = projectSummaryAxes;
  api.projectXYSeriesColumnReorder = projectXYSeriesColumnReorder;
  api.projectRawXYColumnReorder = projectRawXYColumnReorder;
  api.planConditionSplice = planConditionSplice;
  api.describeProjectedGroupedConditions = describeProjectedGroupedConditions;
  api.projectGroupedConditions = projectGroupedConditions;
  api.supportsXYOwnerColumns = supportsXYOwnerColumns;
  api.planRawXYOwnerSeriesMetadata = planRawXYOwnerSeriesMetadata;
  api.planXYOwnerSeriesMetadata = planXYOwnerSeriesMetadata;
  api.planXYOwnerSourceLabels = planXYOwnerSourceLabels;
  api.planNativeSummaryFormat = planNativeSummaryFormat;
  api.projectNativeSummaryFormat = projectNativeSummaryFormat;
  api.summaryXComputation = summaryXComputation;
  api.createSummaryTransformComputation = createSummaryTransformComputation;
  api.buildRawTransformComputation = buildRawTransformComputation;
  api.createRawTransformComputation = createRawTransformComputation;
  api.prepareGroupedReduction = prepareGroupedReduction;
  api.groupedReductionDomain = groupedReductionDomain;
  api.groupedReductionRecipe = groupedReductionRecipe;
  api.groupedReductionEndpoint = groupedReductionEndpoint;
  api.editGroupedReductionEndpoint = editGroupedReductionEndpoint;
  api.groupedReductionMethods = groupedReductionMethods;
  api.planGroupedResultRoleChange = planGroupedResultRoleChange;
  api.groupedRoleIdentity = groupedRoleIdentity;
  api.heatmapRoleIdentity = heatmapRoleIdentity;
  api.canTransferGroupedMatrixRoles = (payload,computation) => !!readGroupedRoleTypography(payload,
    computation.resultAxes,groupedRoleIdentity(payload.config,computation.resultAxes));
  api.isGroupedRoleFontKey = isGroupedRoleFontKey;
  api.groupedRoleFontKeys = groupedRoleFontKeys;
  api.groupedRoleFontCollection = groupedRoleFontCollection;
  api.groupedCorrelationFontKey = groupedCorrelationFontKey;
  api.groupedPhysicalAxes = groupedPhysicalAxes;
  api.describeGroupedSourceRoles = describeGroupedSourceRoles;
  api.groupedRoleIdentityTransform = groupedRoleIdentityTransform;
  api.planGroupedRoleRepartition = planGroupedRoleRepartition;
  api.describeGroupedReduction = describeGroupedReduction;
  api.validateGroupedReductionOwners = validateGroupedReductionOwners;
  api.summaryIdentityProjection = summaryIdentityProjection;
  api.matchesProjectedData = (data, projection, matrix, computed, schema) => {
    const projected = projectData(data, projection);
    return sameMatrix(computed ? computePrimaryData(projected, computed, schema) : projected, matrix);
  };
  api.validateSummarySourceIdentities = validateSummarySourceIdentities;
  api.planDirectCellEdits = planDirectCellEdits;
  api.planExpandedCellEdits = planExpandedCellEdits;
  api.sourceAxes = Object.freeze({ normalize: normalizeSourceAxes, plan: planSourceAxes, restore: restoreSourceAxes,
    supportsIndependent: supportsIndependentSourceAxes,
    readIndependent: readIndependentSourceAxes, withIndependent: withIndependentSourceAxes,
    withoutIndependent: withoutIndependentSourceAxes, resolveOwner: resolveOwnerSourceAxes,
    projectHistory: projectSourceHistoryMatrix, projectCapture: projectIndependentCapture,
    projectSourceCapture, resolveProjection: resolveOwnerProjectionAxes,
    fromLinked: independentFromLinked });
  api.sourceGeometry = Object.freeze({ projectStructure: projectOrdinaryEditorStructure,
    projectHistory: projectSourceHistoryMatrix, projectCapture: projectSourceCapture });
  api.parseXYSourceDatasetId = parseXYSourceDatasetId;
  api.remapXYSourceDatasetId = remapXYSourceDatasetId;
  api.namespaceArchiveSources = namespaceArchiveSources;
  api.validateSourceRevision = validateSourceRevision;
  api.reconcileSourceRevision = reconcileSourceRevision;
  api.sourceAxisChanged = sourceAxisChanged;
  api.isColumnPermutation = isColumnPermutation;
  api.projectBinding = projectBinding;
  api.reconcileSourceRowMetadata = reconcileSourceRowMetadata;
  api.normalizeSourceRows = (data, metadata = {}) => {
    return normalizeAxis(data.length, metadata?.ids, metadata?.nextId, 'row');
  };
  api.reconcileSourceColumnMetadata = reconcileSourceColumnMetadata;
  api.normalizeSourceColumns = (data, metadata = {}) => {
    const normalized = reconcileSourceColumnMetadata(null, metadata);
    return normalizeAxis(matrixWidth(data), normalized?.ids, normalized?.nextId, 'column');
  };
  // The same identity transform handles moves, insertions and deletions.
  // Detached history contains only fields referring to removed columns, not
  // an owner's historical graph configuration. Planning never mutates it.
  function columnIdentityTransform(before, after, history = new Map()) {
    return identityTransform(before, after, history, id => Number.isSafeInteger(id) && id >= 0);
  }

  function identityTransform(before, after, history, validId) {
    const valid = ids => Array.isArray(ids) && new Set(ids).size === ids.length
      && Array.from(ids).every(validId);
    if (!valid(before) || !valid(after)) throw new TypeError('Invalid source column identities.');
    before = Object.freeze(before.slice());
    after = Object.freeze(after.slice());
    const previous = new Map(before.map((id, index) => [id, index]));
    const next = new Map(after.map((id, index) => [id, index]));
    const detached = new Map(history);
    // Spare editor capacity has no source identity. Retain its positional
    // metadata only while the slot remains spare; it must not drift into a
    // new dataset or create ever more phantom columns on undo/redo.
    const index = old => Number.isSafeInteger(old) && old >= 0
      ? (old >= before.length ? (old >= after.length ? old : null) : next.get(before[old]) ?? null) : null;
    const oldByNew = after.map(id => previous.get(id) ?? null);
    const removed = before.filter(id => !next.has(id));
    // Index-keyed maps/arrays (including physical grid IDs and XY offsets).
    function indexed(values, field, { offset = 0, prefix = '' } = {}) {
      const array = Array.isArray(values);
      const result = array ? [] : {};
      const saved = new Map(detached.get(field) || []);
      const source = values || {};
      const keyOf = col => `${prefix}${col - offset}`;
      for (const id of removed) {
        const key = keyOf(previous.get(id));
        if (Object.hasOwn(source, key)) saved.set(id, source[key]);
        else saved.delete(id);
      }
      for (const [key, value] of Object.entries(source)) {
        const raw = prefix && !key.startsWith(prefix) ? '' : key.slice(prefix.length);
        if (!/^\d+$/.test(raw)) { result[key] = value; continue; }
        const mapped = index(Number(raw) + offset);
        if (mapped != null && mapped >= offset) result[keyOf(mapped)] = value;
      }
      for (const [id, value] of saved) {
        if (next.has(id) && !previous.has(id)) {
          const col = next.get(id);
          if (col >= offset) result[keyOf(col)] = value;
          saved.delete(id);
        }
      }
      if (saved.size) detached.set(field, saved); else detached.delete(field);
      return result;
    }
    // Series paint/overlay maps can use several key namespaces (the legacy
    // display label, the logical group slot, or a native plot identity). Move
    // the values through the same identity history as indexed metadata. Never
    // guess which series owns an ambiguous label or revive an unrelated key.
    function keyed(values, field, beforeKeys, afterKeys) {
      if (!Array.isArray(beforeKeys) || beforeKeys.length !== before.length
        || !Array.isArray(afterKeys) || afterKeys.length !== after.length) return null;
      const lookup = entries => {
        const keys = new Map();
        entries.forEach((entry, col) => Object.entries(entry).forEach(([kind, key]) => {
          if (typeof key !== 'string' || !key) return;
          keys.set(key, keys.has(key) ? null : { col, kind });
        }));
        return keys;
      };
      const oldKeys = lookup(beforeKeys), newKeys = lookup(afterKeys);
      const byIndex = {}, result = new Map();
      for (const [key, value] of Object.entries(values || {})) {
        if (!oldKeys.has(key)) {
          if (newKeys.has(key)) return null;
          result.set(key, value);
          continue;
        }
        const source = oldKeys.get(key);
        if (!source) return null;
        (byIndex[source.col] ||= {})[source.kind] = value;
      }
      const mapped = indexed(byIndex, field);
      for (const [col, entry] of Object.entries(mapped)) {
        for (const [kind, value] of Object.entries(entry)) {
          const key = afterKeys[col]?.[kind];
          const target = newKeys.get(key);
          if (!target || target.col !== Number(col) || target.kind !== kind || result.has(key)) return null;
          result.set(key, value);
        }
      }
      return Object.fromEntries(result);
    }
    // Lists can refer to multiple columns (e.g. statistical comparisons).
    // Retain removed entries by identity and restore only reintroduced ones.
    function references(values, field, getCols, withCols, { fallback, single = false } = {}) {
      const saved = (detached.get(field) || []).slice();
      const result = [];
      const fallbackKey = `${field}:fallback`;
      const restoring = item => item.ids.every(id => next.has(id)) && item.ids.some(id => !previous.has(id));
      const restores = saved.some(restoring);
      const fallbackIds = detached.get(fallbackKey);
      const currentIds = (values || []).map(value => getCols(value).map(col => before[col]));
      // An automatic replacement selection is not a user change. If it is
      // still present when its deleted source returns, restore the old choice.
      const sameFallback = restores && fallbackIds && JSON.stringify(currentIds) === JSON.stringify(fallbackIds);
      if (restores) detached.delete(fallbackKey);
      (sameFallback ? [] : values || []).forEach((value, position) => {
        const cols = getCols(value);
        const mapped = cols.map(index);
        if (mapped.every(Number.isInteger)) result.push(withCols(value, mapped));
        else if (cols.every(col => Number.isSafeInteger(col) && col >= 0 && col < before.length)) {
          saved.push({ value, ids: cols.map(col => before[col]), position });
        }
      });
      const remaining = [];
      for (const item of saved) {
        if (restoring(item)) {
          if (!single || !result.length) result.splice(Math.min(item.position, result.length), 0, withCols(item.value, item.ids.map(id => next.get(id))));
        } else remaining.push(item);
      }
      if (remaining.length) detached.set(field, remaining); else detached.delete(field);
      if (!result.length && remaining.length && fallback) {
        result.push(...fallback());
        detached.set(fallbackKey, result.map(value => getCols(value).map(col => after[col])));
      }
      return result;
    }
    const exclusions = value => !value || Array.isArray(value) ? value : {
      ...value,
      cols: references(value.cols, 'exclusions.cols', col => [col], (_col, [mapped]) => mapped),
      cells: references(value.cells, 'exclusions.cells', cell => [Array.isArray(cell) ? cell[1] : cell.col],
        (cell, [col]) => Array.isArray(cell) ? [cell[0], col] : { ...cell, col })
    };
    const filters = value => value && (value.columns
      ? { ...value, columns: indexed(value.columns, 'filters', { prefix: 'c' }) }
      : indexed(value, 'filters', { prefix: 'c' }));
    const table = value => {
      if (!value) return value;
      const selection = value.selection;
      let nextSelection = null;
      if (selection?.from && selection?.to) {
        const first = selection.from.col, last = selection.to.col;
        if (Number.isSafeInteger(first) && Number.isSafeInteger(last) && first >= 0 && last >= 0) {
          const start = Math.min(first, last), end = Math.max(first, last);
          let minimum = Infinity, maximum = -Infinity, count = 0;
          for (let col = start; col <= end; col++) {
            const mapped = index(col);
            if (mapped == null) continue;
            minimum = Math.min(minimum, mapped);
            maximum = Math.max(maximum, mapped);
            count++;
          }
          // Do not select unrelated columns if the previous range splits.
          if (count && maximum - minimum === count - 1) nextSelection = {
            from: { ...selection.from, col: first <= last ? minimum : maximum },
            to: { ...selection.to, col: first <= last ? maximum : minimum }
          };
        }
      }
      return { ...value,
        ...(value.columnWidths || detached.has('widths') ? { columnWidths: indexed(value.columnWidths, 'widths', { prefix: 'c' }) } : {}),
        ...(value.sort || detached.has('sort') ? { sort: references(value.sort, 'sort', entry => [Number(entry.colId.slice(1))],
          (entry, [col]) => ({ ...entry, colId: `c${col}` })) } : {}),
        ...(selection ? { selection: nextSelection } : {}) };
    };
    // A logical block is identified by its first source column, but only
    // after proving that all its roles survive in the same order. Never
    // treat a split, merged or partially deleted block as a whole dataset.
    function blocks(span, prefix = 0) {
      if (!Number.isSafeInteger(span) || span < 1 || !Number.isSafeInteger(prefix) || prefix < 0
        || before.length <= prefix || after.length <= prefix
        || (before.length - prefix) % span || (after.length - prefix) % span
        || before.slice(0, prefix).some((id, i) => after[i] !== id)) return null;
      const collect = ids => Array.from({ length: (ids.length - prefix) / span }, (_, i) =>
        ids.slice(prefix + i * span, prefix + (i + 1) * span));
      const oldBlocks = collect(before), newBlocks = collect(after);
      const oldAnchors = new Map(oldBlocks.map(block => [block[0], block]));
      for (const block of newBlocks) {
        const old = oldAnchors.get(block[0]);
        if (old ? block.some((id, i) => id !== old[i]) : block.some(id => previous.has(id))) return null;
      }
      // A retired block must not have donated a follower to any surviving block.
      const newAnchors = new Set(newBlocks.map(block => block[0]));
      if (oldBlocks.some(block => !newAnchors.has(block[0]) && block.some(id => next.has(id)))) return null;
      const key = `blocks:${prefix}:${span}`;
      const logical = identityTransform(oldBlocks.map(block => block[0]), newBlocks.map(block => block[0]), detached.get(key), validId);
      detached.set(key, logical.detached);
      return logical;
    }
    return Object.freeze({ oldByNew: Object.freeze(oldByNew), beforeSize: before.length, index, indexed, keyed, references, exclusions, filters, table, blocks, detached });
  }
  function columnPermutation(oldByNew) {
    if (!Array.isArray(oldByNew) || !oldByNew.length
      || new Set(oldByNew).size !== oldByNew.length
      || Array.from(oldByNew).some(i => !Number.isSafeInteger(i) || i < 0 || i >= oldByNew.length)) {
      throw new TypeError('Invalid linked column permutation.');
    }
    const order = Object.freeze(oldByNew.slice());
    const before = order.map((_, index) => index);
    const transform = columnIdentityTransform(before, order);
    return Object.freeze({ ...transform, inverse: Object.freeze(before.map(transform.index)),
      matrix: data => data.map(row => order.map(i => i < row.length ? row[i] : '').concat(row.slice(order.length))) });
  }
  // A grid permutation includes spare physical capacity. Only canonical
  // columns participate in the source transaction; moving one through spare
  // capacity needs a separate structural insertion operation.
  function canonicalColumnPermutation(order, width) {
    if (!Number.isSafeInteger(width) || width < 1 || !Array.isArray(order) || order.length < width) return null;
    const prefix = Array.from(order.slice(0, width));
    if (new Set(prefix).size !== width || prefix.some(i => !Number.isSafeInteger(i) || i < 0 || i >= width)) return null;
    if (prefix.every((i, col) => i === col)) return null;
    return columnPermutation(prefix);
  }

  function planDirectColumnSplice(record, { index, remove, insert }) {
    const width = record.columnIds.length;
    if (![index, remove, insert].every(value => Number.isSafeInteger(value) && value >= 0)
      || index > width || remove > width - index || width - remove + insert < 1) {
      throw new TypeError('Invalid direct column splice.');
    }
    const structure = { axis: 'column', kind: 'splice', beforeSize: width, index, remove, insert };
    const axis = planAxisMutation(record.columnIds, record.nextColumnId, width - remove + insert, structure, 'column');
    const data = record.cells.map(row => {
      const next = Array.from({ length: width }, (_, col) => col < row.length ? row[col] : '');
      next.splice(index, remove, ...Array(insert).fill(''));
      return next;
    });
    return { data, structure, columnIds: axis.ids };
  }
  // Populate the new source header cells before publication. Otherwise a
  // component's normal header normalization changes only the mounted editor,
  // leaving canonical cells and replay history with different titles/roles.
  function initializeInsertedBlockHeaders(plan, { span, prefix = 0, labels, conditions }) {
    const { index, remove, insert, beforeSize } = plan.structure;
    if (!insert) return plan;
    if (!Number.isSafeInteger(span) || span < 1 || index < prefix || (index - prefix) % span
      || remove || insert % span || (beforeSize - prefix) % span
      || !Array.isArray(labels) || labels.length !== (beforeSize - prefix) / span
      || !plan.data[0] || (conditions && (!plan.data[1] || conditions.length !== span))) return null;
    const used = new Set(labels);
    for (let col = index; col < index + insert; col += span) {
      let number = (col - prefix) / span + 1;
      while (used.has(`Group ${number}`)) number++;
      const label = `Group ${number}`;
      used.add(label);
      plan.data[0][col] = label;
      if (conditions) conditions.forEach((value, role) => { plan.data[1][col + role] = value; });
    }
    return plan;
  }
  api.initializeInsertedBlockHeaders = initializeInsertedBlockHeaders;
  api.columnIdentityTransform = columnIdentityTransform;
  api.columnPermutation = columnPermutation;
  api.canonicalColumnPermutation = canonicalColumnPermutation;
  api.planDirectColumnSplice = planDirectColumnSplice;
  api.projectPayload = projectPayload;
  api.computePrimaryData = computePrimaryData;
  api.createStore = createStore;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
