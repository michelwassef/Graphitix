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
    if (!Array.isArray(data) || !data.every(Array.isArray)) {
      throw new TypeError('A linked dataset must be a matrix represented by row arrays.');
    }
    return data.map(row => {
      row.forEach(assertScalar);
      return row.slice();
    });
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
    Shared.summaryData.withSourcePayload(payload, schema, matrix);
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
    return { schema, matrix, editor, mapped };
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
      if (tab.dataBindings[0].computed) computePrimaryData(matrix, tab.dataBindings[0].computed, schema);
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
  function normalizeAxis(length, ids, nextId, axis) {
    const values = ids ?? Array.from({ length }, (_, index) => index);
    if (!Array.isArray(values) || values.length !== length) throw new TypeError(`Invalid source ${axis} identities.`);
    const seen = new Set();
    let minimumNext = 0;
    for (const value of values) {
      if (!Number.isSafeInteger(value) || value < 0 || value === Number.MAX_SAFE_INTEGER || seen.has(value)) {
        throw new TypeError(`Invalid source ${axis} identities.`);
      }
      seen.add(value);
      minimumNext = Math.max(minimumNext, value + 1);
    }
    if (nextId != null && (!Number.isSafeInteger(nextId) || nextId < minimumNext)) {
      throw new TypeError(`Invalid source ${axis} sequence.`);
    }
    return { ids: Object.isFrozen(values) ? values : Object.freeze(values.slice()), nextId: nextId ?? minimumNext };
  }
  function immutableRecord(datasetId, revision, cells, rowIds, nextRowId, columnIds, nextColumnId, schema = null) {
    const rows = normalizeAxis(cells.length, rowIds, nextRowId, 'row');
    const columns = normalizeAxis(matrixWidth(cells), columnIds, nextColumnId, 'column');
    return Object.freeze({ id: datasetId, revision, cells,
      rowIds: rows.ids, nextRowId: rows.nextId, columnIds: columns.ids, nextColumnId: columns.nextId,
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
      const condition = block.condition;
      if (deleting && layout.conditionIds.length === 1) return null;
      const index = layout.sourceRows[condition] + (after ? 1 : 0);
      const plan = planDirectRowSplice(record, { index, remove: deleting ? 1 : 0, insert: deleting ? 0 : 1 });
      if (!deleting) plan.data[index][0] = nextSourceTitle(record.cells.slice(1).map(row => row[0]), 'Condition', condition + 1 + Number(after));
      return plan;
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

  function nextSourceTitle(titles, prefix, start) {
    const used = new Set(titles.map(String));
    let suffix = start;
    while (used.has(`${prefix} ${suffix}`)) suffix++;
    return `${prefix} ${suffix}`;
  }

  function projectSummaryDatasetSelection(layout, before, after, selectedGroups) {
    const { reader, groups, prefix } = layout;
    const span = reader.roles.length;
    const physical = columnIdentityTransform(before.columnIds, after.columnIds);
    if (!physical.blocks(span, prefix)) return null;
    const previousGroups = groups.map(group => group.id), groupIds = selectedGroups || previousGroups;
    const afterColumns = new Map(after.columnIds.map((id, col) => [id, col]));
    const previousColumns = new Set(before.columnIds);
    const surviving = previousGroups.filter(id => afterColumns.has(id));
    if (!Array.isArray(groupIds) || !groupIds.length || new Set(groupIds).size !== groupIds.length
      || !sameValues(surviving, groupIds.filter(id => previousColumns.has(id)))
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

  function projectXYDatasetAxes(payload, binding, before, after, history, selectedGroups) {
    const layout = describeXYDatasetAxes(payload, binding, before);
    if (!layout || !sameValues(before.rowIds, after.rowIds) || !Array.isArray(selectedGroups)) return null;
    const selection = projectSummaryDatasetSelection(layout, before, after, selectedGroups);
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

  function projectSummaryAxes(payload, binding, before, after, history = new Map(), selectedGroups = null) {
    return ['xy', 'xy-labelled'].includes(payload?.config?.inputData?.layout)
      ? projectXYDatasetAxes(payload, binding, before, after, history, selectedGroups)
      : projectCategoricalAxes(payload, binding, before, after, history, selectedGroups);
  }

  // XY owner metadata follows logical dataset blocks, not statistic columns.
  // Native analysis definitions and observation-specific presentation need
  // their own source-coordinate remapping before those profiles are admitted.
  function supportsXYOwnerColumns(payload) {
    const c = payload?.config;
    return !!c && !c.prismAnalysisSource && !c.prismAnalysisBridges?.length
      && !c.prismFitRecipe && !c.nativeCurveOverlays?.length
      && (c.prismDatasetPresentation == null || (Array.isArray(c.prismDatasetPresentation)
        && !c.prismDatasetPresentation.some(record => record?.observations?.length)));
  }

  function planXYOwnerSeriesMetadata(payload, projected) {
    if (!supportsXYOwnerColumns(payload) || !projected?.groups || !payload.config.inputData) return null;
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
    // Only an explicit insertion beyond the source end allocates the intervening
    // rows. Deleting spare capacity does not delete a canonical observation.
    const beforeSize = insert ? Math.max(index, data.length) : data.length;
    const at = Math.min(index, beforeSize);
    const removed = Math.min(remove, beforeSize - at);
    while (data.length < beforeSize) data.push(blank());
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
    if (record.schema) {
      if (binding?.projection || binding?.computed) throw new Error('Invalid typed source projection.');
      const local = payload?.config?.inputData;
      if (local !== undefined && !sameSchema(normalizeSourceSchema(local), record.schema)) {
        throw new Error('Linked source schema conflicts with its owner projection.');
      }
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
    if (!previous?.rowPlan) return { payload, binding };
    if (isSummaryProjection(previous) && previous.rowPlan.sourceRowIds === record.rowIds) return { payload, binding };
    let projection = projectRows(previous, record);
    const moved = previous.rowPlan.keys.length !== projection.rowPlan.keys.length
      || previous.rowPlan.keys.some((key, index) => projection.rowPlan.keys[index] !== key);
    if (moved && (payload.exclusions || previous.detachedExclusions)) {
      const remapped = projectRowExclusions(payload.exclusions, previous, projection);
      projection = remapped.projection;
      payload = withOwnerSourceMetadata(payload, remapped.exclusions);
    }
    return { payload, binding: { ...binding, projection: freezeSummaryProjection(projection) } };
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

  function computePrimaryData(sourceData, computation, schema) {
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
    const rawData = preserveShape && includeData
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
    return { ...payload, data: rawData, ...(nextViews ? { dataViews: nextViews } : {}),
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
      const datasetId = tab.datasetId || id();
      if (datasets.has(datasetId)) throw new Error('Duplicate dataset ID on creation.');
      const record = immutableRecord(datasetId, 0, immutableMatrix(tab.payload.data), undefined, undefined, undefined, undefined, schema);
      datasets.set(datasetId, record);
      tab.datasetId = datasetId;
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
      return snapshot(record.id);
    };
    const importView = (tab, { sourceKey, data, projection, computed }) => {
      if (!workspaceState.tabs.includes(tab) || typeof sourceKey !== 'string' || !sourceKey) {
        throw new Error('Imported source views require a live owner and source identity.');
      }
      const typed = isSummaryProjection(projection);
      if (computed && !typed) throw new Error('A typed projection is required for this computation.');
      if (!typed || !admitProjectedSummarySource) assertRawSourceAdmission(tab.payload);
      if (typed && !admitProjectedSummarySource) throw new Error('Typed summary sources require a certified linked projection.');
      if (tab.linkedSourceSchema != null) throw new Error('Typed summary sources require a certified native projection.');
      const existing = workspaceState.tabs.find(other => other !== tab
        && other.dataBindings?.[0]?.sourceKey === sourceKey && datasets.has(other.datasetId));
      const datasetId = existing?.datasetId || id();
      const groupId = existing?.linkGroupId || id();
      const record = existing ? datasets.get(datasetId) : immutableRecord(datasetId, 0, immutableMatrix(data));
      if (record.schema) throw new Error('Typed summary sources require a certified native projection.');
      if (existing && isSummaryProjection(existing.dataBindings[0].projection) !== typed) throw new Error('Native source projections disagree on input kind.');
      if (typed) {
        const validated = validateSummaryProjection(tab.payload, record.cells, projection);
        validateSummarySourceIdentities(projection, record.rowIds, record.columnIds);
        if (existing && (!sameSchema(existing.dataBindings[0].projection.summaryRoles, projection.summaryRoles)
          || !sameMatrix(record.cells, data))) throw new Error('Conflicting native summary source.');
        const primary = computed ? computePrimaryData(validated.matrix, computed, validated.schema) : validated.matrix;
        if (!sameMatrix(primary, tab.payload.data)) throw new Error('Native summary owner differs from its source projection.');
      }
      projectData(record.cells, projection); // Validate before publishing the binding.
      const ownedProjection = projection ? bindRowPlan(JSON.parse(JSON.stringify(projection)), record, tab.payload.config?.inputData) : null;
      if (!existing) datasets.set(datasetId, record);
      tab.datasetId = datasetId;
      tab.linkGroupId = groupId;
      tab.dataBindings = [{ role: 'primary', datasetId, sourceKey, projection: ownedProjection,
        ...(computed ? {computed: JSON.parse(JSON.stringify(computed))} : {}) }];
      tab.linkedDatasetRevision = record.revision;
      tab.savedDatasetRevision = record.revision;
      if (existing) {
        const index = workspaceState.tabs.indexOf(tab);
        workspaceState.tabs.splice(index, 1);
        const last = workspaceState.tabs.findLastIndex(item => item.datasetId === datasetId);
        workspaceState.tabs.splice(last + 1, 0, tab);
      }
      return record;
    };
    const unlink = tab => {
      if (!tab?.datasetId) return false;
      tab.datasetId = null;
      tab.linkGroupId = null;
      tab.dataBindings = [];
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
      const formatChange = summaryFormat !== undefined;
      if (formatChange && (!typedProjection || structure || rowIds != null || nextRowId != null || datasetSelections)) {
        throw new Error('A linked summary format change cannot also change physical source structure.');
      }
      if (record.schema || (typedProjection && !typedColumns && !formatChange && (rowIds == null || structure
        || (!origin.dataBindings[0].projection.rowPlan && !describeCategoricalAxes(origin.payload, origin.dataBindings[0], record)?.conditionsEditable)))) {
        throw new Error('Linked summary replacement requires a certified structural transaction.');
      }
      if (structure && (!['row', 'column'].includes(structure.axis)
        || (structure.axis === 'row' && structure.kind !== 'splice')
        || (structure.axis === 'row' && rowIds != null))) throw new TypeError('Invalid source structural mutation.');
      const rows = rowIds != null
        ? normalizeAxis(data.length, rowIds, nextRowId ?? record.nextRowId, 'row')
        : planAxisMutation(record.rowIds, record.nextRowId, data.length, structure?.axis === 'row' ? structure : null, 'row');
      const columns = planAxisMutation(record.columnIds, record.nextColumnId, matrixWidth(data),
        structure?.axis === 'column' ? structure : null, 'column');
      if (!formatChange && sameValues(rows.ids, record.rowIds) && sameValues(columns.ids, record.columnIds)
        && rows.nextId === record.nextRowId && columns.nextId === record.nextColumnId
        && sameMatrix(record.cells, data)) {
        return { changed: false, revision: record.revision };
      }
      const revision = record.revision + 1;
      const next = immutableRecord(datasetId, revision, immutableMatrix(data), rows.ids, rows.nextId, columns.ids, columns.nextId);
      if (formatChange) {
        const owners = members(datasetId), plan = planNativeSummaryFormat(owners, record, summaryFormat);
        if (!plan || !sameMatrix(plan.data, data) || !sameValues(record.rowIds, next.rowIds)
          || !sameValues(record.columnIds, next.columnIds)) throw new Error('Invalid canonical summary format conversion.');
        for (const owner of owners) projectNativeSummaryFormat(owner.payload, owner.dataBindings[0], next, plan.summaryFormat);
      } else if (typedColumns) validateSummaryColumnChange(record, next, datasetSelections, originTabId);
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
      const next = immutableRecord(datasetId, record.revision + 1, cells, rowIds,
        (rowIds || []).reduce((nextId, value) => Math.max(nextId, value + 1), record.nextRowId),
        columnIds, (columnIds || []).reduce((nextId, value) => Math.max(nextId, value + 1), record.nextColumnId), record.schema);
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
          validateSummaryColumnChange(record, next, datasetSelections);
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
        if ((roles || computed?.version === 3) && !sameMatrix(primary, tab.payload.data)) throw new Error('Computed owner differs from its source projection.');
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
      }
      // Resolve metadata after inspecting *all* members. A legacy first tab
      // may lack row IDs even though a sibling has the canonical identities.
      // Validation is complete before publishing any dataset to the store.
      for (const [datasetId, current] of prepared) {
        const rows = rowIdentities.get(datasetId), columns = columnIdentities.get(datasetId);
        prepared.set(datasetId, immutableRecord(datasetId, 0, current.cells,
          rows?.ids, rows?.nextId, columns?.ids, columns?.nextId, current.schema));
      }
      for (const tab of tabs) {
        const projection = tab?.dataBindings?.[0]?.projection;
        if (isSummaryProjection(projection)) {
          const record = prepared.get(tab.datasetId);
          validateSummarySourceIdentities(projection, record.rowIds, record.columnIds);
        }
      }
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
        delete tab.linkedSourceData; delete tab.linkedSourceRows; delete tab.linkedSourceColumns; delete tab.linkedSourceSchema;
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
    const restoreDetachedRecord = record => {
      if (!record || datasets.has(record.id) || !Object.isFrozen(record)
        || !Object.isFrozen(record.cells) || !record.cells.every(Object.isFrozen)
        || !/^[A-Za-z0-9_-]{1,160}$/.test(record.id)) throw new Error('Invalid retired dataset record.');
      datasets.set(record.id, record);
    };
    const prune = () => {
      for (const datasetId of datasets.keys()) if (!members(datasetId).length) datasets.delete(datasetId);
    };
    return Object.freeze({ ensure, makeLink, importView, unlink, snapshot, commit, replace, restore, members, findTab, validateTabs, rebuildFromTabs, captureState, restoreState, restoreDetachedRecord, prune,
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
  api.prepareLinkedTargetPayload = prepareLinkedTargetPayload;
  api.copyMatrix = copyMatrix;
  api.projectData = projectData;
  api.projectRows = projectRows;
  api.describeRows = describeRows;
  api.appendedRows = appendedRows;
  api.localRowKey = localRowKey;
  api.projectionRowKeys = projectionRowKeys;
  api.applyLocalChanges = applyLocalChanges;
  api.projectRowExclusions = projectRowExclusions;
  api.withOwnerSourceMetadata = withOwnerSourceMetadata;
  api.remapRowValues = remapRowValues;
  api.remapRowExclusions = remapRowExclusions;
  api.planDirectRowSplice = planDirectRowSplice;
  api.describeSummaryAxisOwners = describeSummaryAxisOwners;
  api.summaryBlockAt = summaryBlockAt;
  api.planSummarySplice = planSummarySplice;
  api.projectSummaryAxes = projectSummaryAxes;
  api.supportsXYOwnerColumns = supportsXYOwnerColumns;
  api.planXYOwnerSeriesMetadata = planXYOwnerSeriesMetadata;
  api.planNativeSummaryFormat = planNativeSummaryFormat;
  api.projectNativeSummaryFormat = projectNativeSummaryFormat;
  api.summaryXComputation = summaryXComputation;
  api.createSummaryTransformComputation = createSummaryTransformComputation;
  api.buildRawTransformComputation = buildRawTransformComputation;
  api.createRawTransformComputation = createRawTransformComputation;
  api.summaryIdentityProjection = summaryIdentityProjection;
  api.matchesProjectedData = (data, projection, matrix, computed, schema) => {
    const projected = projectData(data, projection);
    return sameMatrix(computed ? computePrimaryData(projected, computed, schema) : projected, matrix);
  };
  api.validateSummarySourceIdentities = validateSummarySourceIdentities;
  api.planDirectCellEdits = planDirectCellEdits;
  api.planExpandedCellEdits = planExpandedCellEdits;
  api.sourceAxisChanged = sourceAxisChanged;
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
