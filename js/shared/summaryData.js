/* Raw and entered-summary interval semantics. No session state, grid dependency or synthetic observations. */
(function(global){
  'use strict';
  const Shared = global.Shared = global.Shared || {};
  const VERSION = 1;
  const FORMATS = Object.freeze({
    mean: Object.freeze(['sd', 'sem', 'limits']),
    median: Object.freeze(['sd', 'se-median', 'limits']),
    estimate: Object.freeze(['sd', 'se', 'limits'])
  });
  const LABELS = Object.freeze({ mean: 'Mean', median: 'Median', estimate: 'Estimate',
    sd: 'SD', sem: 'SEM', 'se-median': 'SE of median', se: 'SE',
    lower: 'Lower limit', upper: 'Upper limit', n: 'N' });
  const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
  // Numeric strings may use scientific notation. Check integrality of the
  // original decimal text too: Number() can round a fractional N to an integer.
  function isIntegralCountText(text){
    const [mantissa, exponent = '0'] = text.toLowerCase().split('e');
    const fractionLength = (mantissa.split('.')[1] || '').length;
    const digits = mantissa.replace(/[+.-]/g, '');
    const trailingZeros = digits.length - digits.replace(/0+$/, '').length;
    return Number(exponent) >= fractionLength - trailingZeros;
  }

  function describeFormat(descriptor){
    if(descriptor === undefined) return null; // Legacy raw input, never an invalid summary.
    if(!descriptor || typeof descriptor !== 'object' || Array.isArray(descriptor)
      || descriptor.version !== VERSION || descriptor.kind !== 'summary'
      || typeof descriptor.center !== 'string' || !Object.hasOwn(FORMATS, descriptor.center)
      || !FORMATS[descriptor.center].includes(descriptor.uncertainty)
      || typeof descriptor.sampleSize !== 'boolean'
      || Object.keys(descriptor).some(key => !['version', 'kind', 'center', 'uncertainty', 'sampleSize'].includes(key))){
      throw new TypeError('Unsupported or invalid summary-data descriptor.');
    }
    const { center, uncertainty, sampleSize } = descriptor;
    return Object.freeze({ version: VERSION, kind: 'summary', center, uncertainty, sampleSize });
  }

  function formatOptionLabel(value){
    return value === 'limits' ? 'Lower / upper limits' : LABELS[value];
  }

  // New-table drafts and statistic headers propose the same table-wide format.
  // Changing the estimate may require a different supported uncertainty role.
  function changeFormat(format, fields){
    const previous = describeFormat(format);
    const center = fields.center ?? previous.center;
    const allowed = FORMATS[center];
    if(!allowed) throw new TypeError('Unsupported summary estimate.');
    const uncertainty = fields.uncertainty ?? previous.uncertainty;
    return describeFormat({ ...previous, center,
      uncertainty: allowed.includes(uncertainty) ? uncertainty : allowed[0],
      sampleSize: fields.sampleSize ?? previous.sampleSize });
  }

  function statisticHeaderChoices(format, role){
    const current = describeFormat(format);
    const choices = [];
    const option = (field, value) => ({ label: formatOptionLabel(value),
      format: changeFormat(current, { [field]: value }), checked: current[field] === value });
    if(role === 'center') Object.keys(FORMATS).forEach(value => choices.push(option('center', value)));
    else if(['error', 'lower', 'upper'].includes(role)) FORMATS[current.center].forEach(value => choices.push(option('uncertainty', value)));
    else if(role !== 'n') return choices;
    // When N is absent, it can be added from either remaining statistic header.
    if(role === 'n' || !current.sampleSize){
      if(choices.length) choices.push('separator');
      choices.push({ label: current.sampleSize ? 'Remove sample size (N)' : 'Add sample size (N)',
        format: changeFormat(current, { sampleSize: !current.sampleSize }) });
    }
    return choices;
  }

  function roleDefinitions(schema){
    const roles = [{ key: 'center', label: LABELS[schema.center] }];
    if(schema.uncertainty === 'limits'){
      roles.push({ key: 'lower', label: LABELS.lower }, { key: 'upper', label: LABELS.upper });
    }else{
      roles.push({ key: 'error', label: LABELS[schema.uncertainty] });
    }
    if(schema.sampleSize) roles.push({ key: 'n', label: LABELS.n });
    return Object.freeze(roles.map(role => Object.freeze(role)));
  }

  function readCell(raw, role, row, column, excluded){
    const location = { row, column };
    if(excluded) return { ...location, status: 'excluded', value: null };
    if(raw == null || (typeof raw === 'string' && raw.trim() === '')){
      return { ...location, status: 'missing', value: null };
    }
    const numeric = typeof raw === 'number' ? raw
      : (typeof raw === 'string' && DECIMAL.test(raw.trim()) ? Number(raw) : NaN);
    if(!Number.isFinite(numeric)){
      return { ...location, status: 'invalid', value: null,
        reason: role === 'n' ? 'invalid-sample-size' : 'nonfinite-number' };
    }
    if(role === 'n' && (!Number.isSafeInteger(numeric) || numeric < 1
      || (typeof raw === 'string' && !isIntegralCountText(raw.trim())))){
      return { ...location, status: 'invalid', value: null, reason: 'invalid-sample-size' };
    }
    if(role === 'error' && numeric < 0){
      return { ...location, status: 'invalid', value: null, reason: 'negative-uncertainty' };
    }
    return { ...location, status: 'valid', value: numeric };
  }

  // A reader is local to a supplied schema. Its callers own the matrix, layout,
  // source identities and exclusion mapping; nothing here captures active DOM.
  function createReader(descriptor){
    const schema = describeFormat(descriptor);
    if(!schema) throw new TypeError('Summary reader requires an explicit summary descriptor.');
    const roles = roleDefinitions(schema);
    function blockStarts(width, prefixColumns = 0){
      if(!Number.isSafeInteger(width) || !Number.isSafeInteger(prefixColumns)
        || prefixColumns < 0 || width < prefixColumns || (width - prefixColumns) % roles.length !== 0){
        throw new RangeError('Summary data must contain complete role blocks.');
      }
      return Array.from({ length: (width - prefixColumns) / roles.length }, (_, i) => prefixColumns + i * roles.length);
    }
    function readRecord(matrix, row, firstColumn, isExcluded = () => false, coordinate = offset => ({ row, column: firstColumn + offset })){
      if(!Number.isSafeInteger(row) || row < 0 || !Array.isArray(matrix) || !Array.isArray(matrix[row])
        || !Number.isSafeInteger(firstColumn) || firstColumn < 0
        || firstColumn > Number.MAX_SAFE_INTEGER - roles.length){
        throw new RangeError('Invalid summary record coordinates.');
      }
      const cells = {};
      roles.forEach(({ key }, offset) => {
        const { row: physicalRow, column } = coordinate(offset);
        cells[key] = readCell(matrix[physicalRow]?.[column], key, physicalRow, column, isExcluded(physicalRow, column));
      });
      return { centerKind: schema.center, uncertaintyKind: schema.uncertainty, cells };
    }
    return Object.freeze({ schema, roles, blockStarts, readRecord });
  }

  // Canonical source geometry. Titles occupy existing header rows; uncertainty
  // roles are derived metadata, never additional cells. Dataset count is the
  // logical count, independent of AG Grid's spare capacity and sample size.
  const LAYOUTS = Object.freeze({
    column: Object.freeze({ headerRows: 1, prefixColumns: 0, categorical: true }),
    grouped: Object.freeze({ headerRows: 2, prefixColumns: 0, categorical: true }),
    xy: Object.freeze({ headerRows: 1, prefixColumns: 1, categorical: false, xColumn: 0 }),
    'xy-labelled': Object.freeze({ headerRows: 1, prefixColumns: 2, categorical: false, labelColumn: 0, xColumn: 1 })
  });
  function createSourceReader(source, expectedWidth){
    if(!source || typeof source !== 'object' || Array.isArray(source)
      || typeof source.layout !== 'string' || !Object.hasOwn(LAYOUTS, source.layout)
      || !Number.isSafeInteger(source.datasets) || source.datasets < 1
      || Object.keys(source).some(key => !['format', 'layout', 'datasets', 'conditionsPerGroup', 'orientation'].includes(key))){
      throw new TypeError('Invalid summary source layout.');
    }
    const reader = createReader(source.format);
    const geometry = LAYOUTS[source.layout];
    const grouped = source.layout === 'grouped';
    const rowOriented = source.orientation === 'rows';
    if(Object.hasOwn(source, 'orientation') && (!rowOriented || !geometry.categorical)) throw new RangeError('Unsupported summary source orientation.');
    const blockWidth = rowOriented ? 1 : reader.roles.length;
    const categoricalRows = rowOriented ? reader.roles.length : 1;
    const conditions = grouped ? source.conditionsPerGroup : 1;
    if(!Number.isSafeInteger(conditions) || conditions < 1 || source.datasets % conditions !== 0
      || (!grouped && Object.hasOwn(source, 'conditionsPerGroup'))){
      throw new RangeError('Summary source requires complete groups of conditions.');
    }
    const width = geometry.prefixColumns + source.datasets * blockWidth;
    if(!Number.isSafeInteger(width) || width > 0xffffffff) throw new RangeError('Invalid summary source width.');
    if(expectedWidth !== undefined && width !== expectedWidth) throw new RangeError('Summary source width does not match its data.');
    const schema = Object.freeze({ format: reader.schema, layout: source.layout, datasets: source.datasets,
      ...(grouped ? { conditionsPerGroup: conditions } : {}), ...(rowOriented ? { orientation: 'rows' } : {}) });
    const starts = Object.freeze(Array.from({ length: source.datasets }, (_, i) => geometry.prefixColumns + i * blockWidth));
    const blocks = Object.freeze(starts.map((firstColumn, dataset) => Object.freeze({ firstColumn, dataset,
      ...(grouped ? { group: Math.floor(dataset / conditions), condition: dataset % conditions } : {}) })));
    const columnGroups = Object.freeze(starts.filter((_col, dataset) => dataset % conditions === 0)
      .map(startCol => Object.freeze({ startCol, span: blockWidth * conditions })));
    const blank = value => value == null || (typeof value === 'string' && value.trim() === '');
    const datasetAnchors = new Set(starts);
    const groupAnchors = new Set(columnGroups.map(group => group.startCol));
    function validateMatrix(matrix){
      if(!Array.isArray(matrix) || matrix.length < geometry.headerRows
        || (geometry.categorical && matrix.length !== geometry.headerRows + categoricalRows)
        || !matrix.every(row => Array.isArray(row) && row.length === width)){
        throw new RangeError('Summary matrix does not match its canonical source layout.');
      }
      for(let row = 0; row < geometry.headerRows; row += 1){
        const anchors = grouped && row === 0 ? groupAnchors : datasetAnchors;
        for(let col = geometry.prefixColumns; col < width; col += 1){
          if(!anchors.has(col) && !blank(matrix[row][col])){
            throw new RangeError('Summary role columns cannot contain independent source titles.');
          }
        }
      }
      return true;
    }
    function roleCoordinate(row, firstColumn, offset){
      return rowOriented ? { row: row + offset, column: firstColumn } : { row, column: firstColumn + offset };
    }
    function* records(matrix, isExcluded){
      validateMatrix(matrix);
      const end = geometry.categorical ? geometry.headerRows + 1 : matrix.length;
      for(let row = geometry.headerRows; row < end; row += 1){
        for(const block of blocks){
          const { firstColumn, dataset } = block;
          yield { row, dataset, firstColumn,
            title: grouped && blank(matrix[geometry.headerRows - 1][firstColumn])
              ? matrix[geometry.headerRows - 1][blocks[block.condition].firstColumn]
              : matrix[geometry.headerRows - 1][firstColumn],
            ...(grouped ? { group: block.group, condition: block.condition,
              groupTitle: matrix[0][columnGroups[block.group].startCol] } : {}),
            ...(!geometry.categorical ? { x: matrix[row][geometry.xColumn],
              ...(geometry.labelColumn === undefined ? {} : { label: matrix[row][geometry.labelColumn] }) } : {}),
            record: reader.readRecord(matrix, row, firstColumn, isExcluded, offset => roleCoordinate(row, firstColumn, offset)) };
        }
      }
    }
    return Object.freeze({ schema, width, ...geometry, rowOriented, blockWidth, categoricalRows, roleCoordinate, roles: reader.roles, blocks, columnGroups, validateMatrix, records });
  }

  // Graph-local display choices are independent of the entered source format.
  // A schema can offer conversions even when some records lack N: those
  // intervals are omitted, not substituted with another uncertainty measure.
  function displayOptions(format){
    const schema = describeFormat(format);
    if(!schema) throw new TypeError('Summary display requires a source format.');
    const options = [{ value: 'entered', label: schema.uncertainty === 'limits'
      ? 'Entered limits' : `${LABELS[schema.uncertainty]} (entered)` }];
    if(schema.center === 'mean' && schema.sampleSize && ['sd', 'sem'].includes(schema.uncertainty)){
      const other = schema.uncertainty === 'sd' ? 'sem' : 'sd';
      options.push({ value: other, label: `${LABELS[other]} (calculated)` }, { value: 'ci', label: 'Confidence interval' });
    }
    options.push({ value: 'none', label: 'None' });
    return options;
  }

  function normalizeDisplaySettings(settings, format){
    if(settings === undefined) settings = { metric: 'entered', confidenceLevel: 0.95 };
    if(!settings || !['entered', 'none', 'sd', 'sem', 'ci'].includes(settings.metric)
      || !Number.isFinite(settings.confidenceLevel) || settings.confidenceLevel <= 0 || settings.confidenceLevel >= 1){
      throw new RangeError('Invalid summary display settings.');
    }
    if(format !== undefined && !displayOptions(format).some(option => option.value === settings.metric)){
      throw new RangeError('Displayed uncertainty is incompatible with the entered format.');
    }
    return { metric: settings.metric, confidenceLevel: settings.confidenceLevel };
  }

  function planXYEnteredUncertaintySettings(previous, patch, format){
    const display = patch.uncertaintyDisplay ?? previous.uncertaintyDisplay;
    if(!['bars','band','none'].includes(display)) return previous;
    const current = normalizeDisplaySettings(previous.summaryDisplay,format);
    const metric = patch.uncertaintyMetric ?? (display !== 'none' && current.metric === 'none' ? 'entered' : current.metric);
    const summaryDisplay = normalizeDisplaySettings({
      metric,confidenceLevel:patch.confidenceLevel ?? current.confidenceLevel
    },format);
    if(display === previous.uncertaintyDisplay && current.metric === summaryDisplay.metric
      && current.confidenceLevel === summaryDisplay.confidenceLevel) return previous;
    return {...previous,uncertaintyDisplay:display,summaryDisplay};
  }

  function valueOf(record, role){
    const cell = record.cells[role];
    return cell?.status === 'valid' ? cell.value : null;
  }

  function meanError(record, metric){
    if(record.centerKind !== 'mean' || !['sd', 'sem'].includes(record.uncertaintyKind)) return null;
    const error = valueOf(record, 'error');
    if(error === null) return null;
    if(metric === record.uncertaintyKind) return error;
    const n = valueOf(record, 'n');
    if(n === null || n < 2) return null;
    const converted = metric === 'sd' ? error * Math.sqrt(n) : error / Math.sqrt(n);
    return Number.isFinite(converted) && (converted !== 0 || error === 0) ? converted : null;
  }

  // Native sources store complete physical role blocks, including datasets
  // not selected by any graph. Convert each entered uncertainty once using
  // the existing moment reader. Owner-local exclusions do not alter source
  // values or eligibility for a source-wide conversion.
  function convertPhysicalMeanUncertainty(format, targetFormat, matrix, prefixColumns){
    const before = createReader(format), after = describeFormat(targetFormat);
    if(!after || before.schema.center !== 'mean' || !before.schema.sampleSize
      || before.schema.uncertainty === after.uncertainty || !canConvertInPlace(before.schema, after)){
      throw new RangeError('A source-wide SD/SEM conversion requires the same mean and N roles.');
    }
    if(!Array.isArray(matrix) || !matrix.length || !Array.isArray(matrix[0])
      || !matrix.every(row => Array.isArray(row) && row.length === matrix[0].length)){
      throw new RangeError('Invalid native summary source geometry.');
    }
    const starts = before.blockStarts(matrix[0].length, prefixColumns);
    if(!starts.length) throw new RangeError('A summary source requires at least one dataset.');
    const result = matrix.map(row => row.slice());
    const errorOffset = before.roles.findIndex(role => role.key === 'error');
    for(let row = 1; row < matrix.length; row++) for(const col of starts){
      const record = before.readRecord(matrix, row, col);
      if(record.cells.error.status === 'missing') continue;
      const converted = meanError(record, after.uncertainty);
      if(converted === null){
        throw new RangeError(`Cannot convert the uncertainty at source row ${row + 1}, column ${col + errorOffset + 1}: every entered SD or SEM needs valid N ≥ 2 and a finite representable result.`);
      }
      result[row][col + errorOffset] = converted;
    }
    return result;
  }

  // A conversion changes the stored unit, not the numerical quantity the
  // graph displays. Preserve the actual metric even when the previous
  // 'entered' choice becomes a calculated choice (and vice versa).
  function rebaseUncertaintyDisplay(settings, before, after){
    const display = normalizeDisplaySettings(settings, before);
    const metric = display.metric === 'entered' ? before.uncertainty : display.metric;
    const next = metric === after.uncertainty ? 'entered' : metric;
    return normalizeDisplaySettings({ ...display, metric: next }, after);
  }

  // Sufficient statistics are exposed only for arithmetic means with justified
  // sample variance. Independence and analysis admission are separate questions.
  function supportsMeanMoments(schema){
    return schema?.format?.center === 'mean' && schema.format.sampleSize === true
      && ['sd', 'sem'].includes(schema.format.uncertainty);
  }

  function supportsIndependentMeanInference(type, schema){
    return type === 'box' && ['column', 'grouped'].includes(schema?.layout)
      && schema.orientation === 'rows' && supportsMeanMoments(schema);
  }

  function supportsXYMeanRegression(type, schema){
    return supportsMeanMoments(schema) && (type === 'line' ? schema.layout === 'xy'
      : type === 'scatter' && ['xy', 'xy-labelled'].includes(schema.layout));
  }

  function meanMoments(record){
    const mean = valueOf(record, 'center');
    const n = valueOf(record, 'n');
    if(mean === null || n === null || n < 2) return null;
    const sd = meanError(record, 'sd');
    if(sd === null) return null;
    const scaled = sd * Math.sqrt(n - 1);
    const M2 = scaled * scaled;
    return Number.isFinite(M2) && (M2 !== 0 || sd === 0) ? { mean, n, M2 } : null;
  }

  // Source adapter for independent factorial inference. Statistic rows are
  // roles, never replicate observations. Preserve the full declared design,
  // including empty/excluded cells, so a missing cell cannot shrink a family.
  function groupedMeanInput(snapshot){
    const reader = createSourceReader(snapshot.schema);
    const { schema } = reader;
    if(schema.layout !== 'grouped' || !supportsIndependentMeanInference('box', schema)){
      throw new RangeError('Grouped independent mean summaries required.');
    }
    const groupsCount = schema.datasets / schema.conditionsPerGroup;
    const conditionsCount = schema.conditionsPerGroup;
    const groupLabels = Array(groupsCount), conditionLabels = Array(conditionsCount);
    const cellMoments = Array.from({length: groupsCount}, () => Array(conditionsCount).fill(null));
    let consistent = true;
    for(const item of reader.records(snapshot.matrix, snapshot.isExcluded)){
      const group = String(item.groupTitle ?? '').trim() || `Group ${item.group + 1}`;
      const condition = String(item.title ?? '').trim() || `Condition ${item.condition + 1}`;
      groupLabels[item.group] = group;
      if(item.group === 0) conditionLabels[item.condition] = condition;
      else if(conditionLabels[item.condition] !== condition) consistent = false;
      cellMoments[item.group][item.condition] = meanMoments(item.record);
    }
    const message = !consistent ? 'Condition labels must agree across groups at each condition position.'
      : new Set(groupLabels).size !== groupsCount || new Set(conditionLabels).size !== conditionsCount
        ? 'Factor level names must be unique within each factor.' : null;
    return { inputKind:'summary', ok:!message, message, groupsCount, conditionsCount,
      groupLabels, conditionLabels, cellMoments };
  }

  // Statistical XY input is projected directly from entered roles, never from
  // displayed error bars or replicate markers. Retain physical dataset/row
  // identities and report incomplete included records instead of dropping them.
  // A singleton contributes its one observed response, but no within-cell
  // residual variation. This regression-specific rule does not turn its
  // entered uncertainty into an estimable sample variance for other tests.
  function xyRegressionMoments(record){
    if(valueOf(record,'n')===1){
      const mean=valueOf(record,'center');
      return mean===null ? null : {mean,n:1,M2:0};
    }
    return meanMoments(record);
  }

  function xyMeanInput(snapshot, type){
    const reader = createSourceReader(snapshot.schema);
    if(!supportsXYMeanRegression(type, reader.schema)) throw new RangeError('Independent XY mean summaries required.');
    const { matrix, isExcluded = () => false, parseX, rowOrder, rowIds, columnIds } = snapshot;
    const binding = bindSource(reader.schema, matrix, {
      rowIds: rowIds || matrix.map((_row, index) => index),
      columnIds: columnIds || matrix[0].map((_cell, index) => index)
    });
    const included = rowOrder === undefined ? null : new Set(rowOrder);
    if(included && (included.size !== rowOrder.length || rowOrder.some(row => !Number.isInteger(row)
      || row < reader.headerRows || row >= matrix.length))) throw new RangeError('Invalid summary analysis row selection.');
    const series = binding.datasets.map(dataset => ({ id: dataset.id, datasetIndex: dataset.dataset,
      name: xyDatasetTitle(dataset.dataset, matrix[0][dataset.firstColumn]),
      points: [], invalidRows: [] }));
    for(const item of binding.records(isExcluded)){
      if((included && !included.has(item.row)) || isExcluded(item.row, reader.xColumn)) continue;
      const cells = item.record.cells;
      if(cells.center.status === 'excluded' || Object.values(cells).every(cell => cell.status === 'missing' || cell.status === 'excluded')) continue;
      const x = resolveRecordX(reader, item, isExcluded, parseX);
      const mean = valueOf(item.record,'center');
      const target = series[item.dataset];
      if(!Number.isFinite(x) || mean===null){
        target.invalidRows.push({sourceRowId:item.sourceRowId,sourceRow:item.row});
        continue;
      }
      // A valid entered mean is independent of the availability of its
      // within-cell moments. Individual-unit admission belongs to the fitter.
      const moments=xyRegressionMoments(item.record)||{mean,n:valueOf(item.record,'n'),M2:null};
      target.points.push({x,y:mean,moments,sourceRowId:item.sourceRowId,sourceRow:item.row,sourceColumn:item.firstColumn});
    }
    return {inputKind:'entered-summary-moments-v1',series};
  }

  // A single interval model for display, ranges and exports. Missing error/N
  // never removes a valid center or silently substitutes another error metric.
  // A confidence interval uses the same Student-t kernel as raw-data tests.
  // The confidence level is a fraction, not a percentage.
  function resolveUncertainty(record, display = 'entered', confidenceLevel = 0.95){
    if(!['entered', 'none', 'sd', 'sem', 'ci'].includes(display)){
      throw new RangeError('Uncertified summary uncertainty display.');
    }
    if(display === 'ci' && (!Number.isFinite(confidenceLevel) || confidenceLevel <= 0 || confidenceLevel >= 1)){
      throw new RangeError('Confidence level must be between zero and one.');
    }
    const center = valueOf(record, 'center');
    const metric = display === 'entered' ? record.uncertaintyKind : display;
    const unavailable = reason => ({ center, lower: null, upper: null, metric, status: 'unavailable', reason });
    if(center === null) return unavailable('center-unavailable');
    if(display === 'none') return { center, lower: null, upper: null, metric, status: 'hidden' };
    let lower, upper;
    if(metric === 'limits'){
      lower = valueOf(record, 'lower');
      upper = valueOf(record, 'upper');
      if(lower === null || upper === null) return unavailable('limits-unavailable');
      if(lower > upper) return unavailable('limits-out-of-order');
      if(lower > center || upper < center) return unavailable('limits-do-not-straddle-center');
    }else{
      let error;
      if(metric === 'ci'){
        const n = valueOf(record, 'n');
        const sem = meanError(record, 'sem');
        if(n === null || n < 2 || sem === null) return unavailable('uncertainty-unavailable');
        const interval = Shared.stats.meanConfidenceInterval(center, sem, n, confidenceLevel);
        if(!interval) return unavailable('nonfinite-bounds');
        return { center, lower: interval.low, upper: interval.high, metric, status: 'valid',
          provenance: 'converted', confidenceLevel };
      }else{
        error = display === 'entered' ? valueOf(record, 'error') : meanError(record, metric);
      }
      if(error === null) return unavailable('uncertainty-unavailable');
      lower = center - error;
      upper = center + error;
    }
    if(!Number.isFinite(lower) || !Number.isFinite(upper)) return unavailable('nonfinite-bounds');
    return { center, lower, upper, metric, status: 'valid',
      provenance: metric === record.uncertaintyKind ? 'entered' : 'converted',
      ...(metric === 'ci' ? { confidenceLevel } : {}) };
  }

  // A physical source may be padded by the grid, but padding is not an
  // input role. Never infer logical width from the last nonblank data cell.
  function sourceMatrix(source, matrix, { fixedRows } = {}){
    const reader = createSourceReader(source);
    const blank = value => value == null || (typeof value === 'string' && value.trim() === '');
    if(!Array.isArray(matrix) || !matrix.every(Array.isArray)) throw new TypeError('Summary data requires a matrix.');
    const rows = reader.categorical ? reader.headerRows + reader.categoricalRows : (fixedRows ?? matrix.length);
    if(fixedRows !== undefined && (!Number.isSafeInteger(fixedRows) || fixedRows !== rows || rows < reader.headerRows)){
      throw new RangeError('Invalid fixed summary source geometry.');
    }
    if(matrix.length < rows || matrix.length < reader.headerRows
      || matrix.some((row, index) => row.slice(index < rows ? reader.width : 0).some(value => !blank(value)))){
      throw new RangeError('Nonblank cells outside the summary source layout.');
    }
    const result = matrix.slice(0, rows).map(row => Array.from({length: reader.width}, (_, col) => col < row.length ? row[col] : ''));
    reader.validateMatrix(result);
    return result;
  }

  // A typed primary source cannot share the raw-replicate DataViews contract.
  // The role schema and rectangular matrix must be published together.
  function hasColumnFilters(filters){
    return Object.keys(filters?.columns || filters || {}).some(key => /^c\d+$/.test(key));
  }

  function withSourcePayload(payload, source, matrix){
    const reader = createSourceReader(source);
    const data = sourceMatrix(reader.schema, matrix);
    if(payload?.config?.summaryDisplay !== undefined) normalizeDisplaySettings(payload.config.summaryDisplay, reader.schema.format);
    if(reader.rowOriented && hasColumnFilters(payload?.filters)) throw new Error('Statistic rows cannot be filtered.');
    const existing = payload?.config?.inputData;
    if(existing !== undefined && JSON.stringify(createSourceReader(existing).schema) !== JSON.stringify(reader.schema)){
      throw new Error('Summary source and owner payload schemas disagree.');
    }
    if(payload?.dataViews != null || (payload?.activeDataViewId != null && payload.activeDataViewId !== 'raw')){
      throw new Error('Summary sources do not support derived data views.');
    }
    return { ...payload, data, config: { ...payload?.config, inputData: reader.schema } };
  }

  // Ordinary independent cell edits may promote spare capacity to complete
  // dataset blocks. A format/layout change must use the explicit owner command.
  function withEditorSourcePayload(payload, source, matrix){
    const before = createSourceReader(payload?.config?.inputData).schema;
    const after = createSourceReader(source).schema;
    const expected = {...before,datasets:after.datasets};
    if(JSON.stringify(expected) !== JSON.stringify(after)) throw new Error('Summary source structure requires an owner transaction.');
    return withSourcePayload({...payload, config:{...payload.config,inputData:source}},source,matrix);
  }

  // One migration at independent owner admission, before grid construction.
  // Old role columns are not equivalent to new dataset columns. Move every
  // scalar and exclusion by its role coordinate; preserve logical palettes.
  function migrateBoxOwner(options){
    const payload = options?.payload;
    const source = payload?.config?.inputData;
    if(options?.type !== 'box' || !source) return options;
    if(payload.config.graphType === 'strip'){
      const c = payload.config;
      const config = {...c,graphType:'point',pointPlot:{
        summary: c.individualSummary || 'mean-sd',
        center: c.summaryCenter === 'symbol' || c.summaryCenter === 'both' ? c.summaryCenter : 'line',
        observations:false,errorMode:'both'
      }};
      for(const field of ['borderWidths','traceShapeStylesByType','summaryStylesByType','traceShapeGlobalStylesByType','summaryGlobalStylesByType']){
        if(c[field] && Object.hasOwn(c[field],'strip') && !Object.hasOwn(c[field],'point')){
          config[field] = {...c[field],point:c[field].strip};
        }
      }
      options = {...options,payload:{...payload,config},payloadSignature:undefined,matrixSignatures:[],
        previewMarkup:null,previewSignature:null,previewMeta:null,archiveRenderCache:null,
        archiveRenderCacheSignature:null,archiveRenderCacheLayoutSignature:null};
      return migrateBoxOwner(options);
    }
    if(options.datasetId || options.linkedSourceSchema || options.prismBinding) return options;
    const old = createSourceReader(source);
    if(!old.categorical || old.rowOriented) return options;
    // Legacy filters operate on whole records, not statistic rows. Retain
    // their original representation rather than silently altering results.
    if(hasColumnFilters(payload.filters)) return options;
    const current = sourceMatrix(old.schema, payload.data);
    const next = createSourceReader({ ...old.schema, orientation: 'rows' });
    const data = emptySource(next.schema);
    const cells = [];
    const excluded = exclusionPredicate(payload.exclusions);
    const coordinateMap = new Map();
    const put = (row, col, newRow, newCol) => {
      data[newRow][newCol] = current[row][col];
      coordinateMap.set(`${row}:${col}`, { row: newRow, col: newCol });
      if(excluded(row, col)) cells.push([newRow, newCol]);
    };
    for(const block of old.blocks){
      for(let row = 0; row < old.headerRows; row++) put(row, block.firstColumn, row, block.dataset);
      old.roles.forEach((_role, offset) => put(old.headerRows, block.firstColumn + offset, next.headerRows + offset, block.dataset));
    }
    next.validateMatrix(data);
    cells.sort((a,b) => a[0] - b[0] || a[1] - b[1]);
    const index = value => Number.isInteger(value) && value >= 0 && value < old.width && value % old.blockWidth === 0 ? value / old.blockWidth : null;
    const indexed = value => value == null ? value : Object.fromEntries(Object.entries(value).flatMap(([key, item]) => {
      const col = index(Number(key));
      return col === null ? [] : [[col, item]];
    }));
    const config = { ...payload.config, inputData: next.schema,
      ...(next.schema.layout === 'grouped' ? { grouped: { ...payload.config.grouped, replicatesPerGroup: next.schema.conditionsPerGroup } } : {}) };
    for(const key of ['shapeStyles', 'pointStyles', 'summaryStyles']) if(Object.hasOwn(config, key)) config[key] = indexed(config[key]);
    for(const key of ['traceShapeStylesByType', 'summaryStylesByType']) if(config[key]) config[key] = Object.fromEntries(Object.entries(config[key]).map(([type, value]) => [type, indexed(value)]));
    // Migrate valid saved
    // selections in the same physical dataset index convention.
    if(config.stats){
      const stats = config.stats;
      config.stats = { ...stats,
        ...(Array.isArray(stats.selectedColumns) ? { selectedColumns: stats.selectedColumns.map(index).filter(i => i !== null) } : {}),
        ...(Number.isInteger(stats.referenceIndex) ? { referenceIndex: index(stats.referenceIndex) ?? 0 } : {}),
        ...(Array.isArray(stats.customPairs) ? { customPairs: stats.customPairs.flatMap(pair => {
          const ai = index(pair.ai), bi = index(pair.bi);
          return ai === null || bi === null ? [] : [{ ...pair, ai, bi }];
        }) } : {}) };
    }
    const table = options.uiState?.component?.table;
    let uiState = options.uiState;
    if(table){
      const widths = {};
      for(const block of old.blocks){
        const width = table.columnWidths?.[`c${block.firstColumn}`];
        if(Number.isFinite(width)) widths[`c${block.dataset}`] = width;
      }
      const from = table.selection?.from, to = table.selection?.to;
      const map = point => point ? coordinateMap.get(`${point.row}:${point.col}`) : null;
      // Only preserve a rectangle when its mapped cells exactly fill it.
      let selection = null;
      if(from && to){
        const points = [];
        for(let row = Math.max(0, Math.min(from.row, to.row)); row <= Math.min(current.length - 1, Math.max(from.row, to.row)); row++){
          for(let col = Math.max(0, Math.min(from.col, to.col)); col <= Math.min(old.width - 1, Math.max(from.col, to.col)); col++){
            const point = map({ row, col }); if(point) points.push(point);
          }
        }
        if(points.length){
          const r0 = Math.min(...points.map(p => p.row)), r1 = Math.max(...points.map(p => p.row));
          const c0 = Math.min(...points.map(p => p.col)), c1 = Math.max(...points.map(p => p.col));
          const anchor = map(from) || points[0];
          selection = points.length === (r1 - r0 + 1) * (c1 - c0 + 1)
            ? { from: {row:r0,col:c0}, to: {row:r1,col:c1} } : { from: anchor, to: anchor };
        }
      }
      uiState = { ...uiState, component: { ...uiState.component, table: { ...table, selection, columnWidths: widths, sort: [], firstDisplayedRow: 0, scrollTopPx: 0 } } };
    }
    return { ...options, payload: { ...payload, data, config, exclusions: { rows: [], cols: [], cells } }, uiState,
      // Layout-dependent matrix/DOM caches are no longer valid after a schema
      // migration; graph settings and geometry remain unchanged.
      payloadSignature: undefined, matrixSignatures: [], previewMarkup: null, previewSignature: null, previewMeta: null,
      archiveRenderCache: null, archiveRenderCacheSignature: null, archiveRenderCacheLayoutSignature: null };
  }

  // Shared allocation bounds for independent entry and native data copies.
  function validateIndependentDimensions(source, rows){
    if(!Number.isSafeInteger(source?.datasets) || source.datasets < 1 || source.datasets > 100
      || !Number.isSafeInteger(rows) || rows < 1 || rows > 100000){
      throw new RangeError('Choose 1–100 datasets and 1–100,000 data rows.');
    }
    const reader = createSourceReader(source);
    if(reader.width * ((reader.categorical ? reader.categoricalRows : rows) + reader.headerRows) > 1000000){
      throw new RangeError('Choose a smaller table (maximum one million cells including headers).');
    }
    if(reader.categorical && rows !== 1) throw new RangeError('Unsupported independent summary table.');
    return reader;
  }

  // Construct an independent, fixed-layout owner from pure component defaults.
  // A native data copy supplies a typed matrix; ordinary creation supplies no
  // matrix. Neither path reinterprets an existing observation table.
  function createIndependentPayload(defaults, source, { rows = 1, graphType = 'bar', matrix } = {}){
    // New categorical owners use rows. Legacy matrices remain decodable at
    // the source boundary, and migrate before a workspace owner is mounted.
    if(defaults?.type === 'box' && matrix === undefined && ['column', 'grouped'].includes(source?.layout)) source = { ...source, orientation: 'rows' };
    const reader = validateIndependentDimensions(source, rows);
    if(!supportsSummaryLayout(defaults?.type, reader.schema)
      || (defaults.type === 'box' && !['bar', 'point', 'strip'].includes(graphType))){
      throw new RangeError('Unsupported independent summary table.');
    }
    if(matrix === undefined){
      matrix = emptySource(reader.schema);
      for(let i = 1; i < rows; i++) matrix.push(Array(reader.width).fill(''));
    }else if(!Array.isArray(matrix) || matrix.length !== reader.headerRows + (reader.categorical ? reader.categoricalRows : rows)){
      throw new RangeError('Summary copy dimensions do not match its source.');
    }
    reader.validateMatrix(matrix);
    const config = { ...defaults.config, tableFormat: reader.schema.layout === 'grouped' ? 'grouped' : 'single' };
    if(defaults.type === 'box') Object.assign(config, { graphType:graphType === 'strip' ? 'point' : graphType, pointMode: 'none', groupLayout: 'interleaved',
      errorMode: 'both', connectPointsAcrossDatasets: false,
      ...(reader.schema.layout === 'grouped' ? { grouped: { replicatesPerGroup: reader.schema.conditionsPerGroup } } : {}) });
    else Object.assign(config, { viewMode: '2d', replicates: 1,
      ...(defaults.type === 'scatter' ? { graphType: 'scatter', showErrorBars: true, showGroupedReplicatePoints: false } : {}) });
    return withSourcePayload({ ...defaults, config }, reader.schema, matrix);
  }

  // A new input design has fresh source-dependent defaults. Preserve only
  // source-independent presentation; indexed styles and analysis state belong
  // to the old source and are retained in its undo snapshot.
  function createInputTransitionPayload(previous, defaults, source, settings){
    const next = source === undefined ? defaults : createIndependentPayload(defaults, source, settings);
    const common = ['notes','title','xLabel','yLabel','fontSize','fontStyles','colorScheme','colorSchemeUserOverride',
      'textColor','backgroundColor','showGrid','gridStyle','showFrame','axisPresentation2d','showLegend',
      'legendUserOverride','labelPositions','border','borderWidth','errorBarWidth','fill','pointSizing'];
    const categorical = ['colorMode','logScale','logBase','logDisplayPolicy','yMin','yMax','flipAxes',
      'shapeGlobalStyle','pointGlobalStyle','summaryGlobalStyle','showCaps'];
    const xy = ['logX','logY','logBaseX','logBaseY','logDisplayPolicy','xMin','xMax','yMin','yMax',
      'includeZeroX','includeZeroY','originMode','originX','originY','xColumnFormat','equalAxes','equalScaleAxes',
      'dotSize','dotSizeOverrideEnabled','dotSizeOverrideRaw','globalShape','alpha','markerFillAlpha','markerOutlineAlpha'];
    const config = previous.config || {};
    for(const key of [...common,...(previous.type === 'box' ? categorical : xy)]){
      if(Object.hasOwn(config,key)) next.config[key] = config[key];
    }
    if(config.axis){
      next.config.axis = {...config.axis};
      // Categorical X decorations can refer to a particular dataset ordering.
      if(previous.type === 'box'){
        if(config.axis.additionalTicks) next.config.axis.additionalTicks = {...config.axis.additionalTicks,x:[]};
        if(config.axis.categoricalSeparators) next.config.axis.categoricalSeparators = [];
      }
    }
    if(config.inputData && next.config.inputData && config.summaryDisplay){
      const display = normalizeDisplaySettings(config.summaryDisplay, config.inputData.format);
      if(displayOptions(next.config.inputData.format).some(option => option.value === display.metric)){
        next.config.summaryDisplay = display;
      }
    }
    if(previous.type === 'box' && source === undefined && ['bar','strip','point'].includes(config.graphType)){
      next.config.graphType = config.graphType;
      if(config.pointPlot) next.config.pointPlot = {...config.pointPlot};
    }
    return next;
  }

  function xyDatasetTitle(index, value){
    const title = String(value ?? '');
    return title.trim() ? title : datasetTitle(index);
  }

  function datasetTitle(index){
    let label = '';
    for(let n = index; n >= 0; n = Math.floor(n / 26) - 1) label = String.fromCharCode(65 + n % 26) + label;
    return `Dataset ${label}`;
  }

  function emptySource(source){
    const reader = createSourceReader(source);
    const matrix = Array.from({length: reader.headerRows + reader.categoricalRows}, () => Array(reader.width).fill(''));
    if(reader.xColumn !== undefined) matrix[0][reader.xColumn] = 'X';
    if(reader.labelColumn !== undefined) matrix[0][reader.labelColumn] = 'Label';
    for(const block of reader.blocks){
      if(reader.schema.layout === 'grouped'){
        if(block.condition === 0) matrix[0][block.firstColumn] = `Group ${block.group + 1}`;
        matrix[1][block.firstColumn] = `Condition ${block.condition + 1}`;
      }else matrix[0][block.firstColumn] = reader.categorical ? `Dataset ${block.dataset + 1}` : datasetTitle(block.dataset);
    }
    return matrix;
  }

  // The spreadsheet capacity is not the declared statistical design. Only
  // complete groups intersecting actual entered cells extend the source.
  function editorCapacity(source, matrix, minColumns, minRows = matrix.length){
    const reader = createSourceReader(source);
    const span = reader.blockWidth * (reader.schema.conditionsPerGroup || 1);
    const width = reader.prefixColumns + Math.max(reader.columnGroups.length,
      Math.ceil((minColumns - reader.prefixColumns) / span)) * span;
    const schema = createSourceReader({ ...reader.schema,
      datasets: (width - reader.prefixColumns) / reader.blockWidth }).schema;
    const rows = reader.categorical ? reader.headerRows + reader.categoricalRows : Math.max(matrix.length,minRows);
    return { schema, matrix: Array.from({length:rows}, (_,row) =>
      Array.from({length:width}, (_,col) => col < (matrix[row]?.length || 0) ? matrix[row][col] : '')) };
  }

  function projectEditorSource(declared, matrix){
    const reader = createSourceReader(declared);
    const span = reader.blockWidth * (reader.schema.conditionsPerGroup || 1);
    const populated = value => value != null && (typeof value !== 'string' || value.trim() !== '');
    let last = reader.width - 1;
    for(const row of matrix){
      for(let col = row.length - 1; col > last; col--){
        if(populated(row[col])){ last = col; break; }
      }
    }
    const width = reader.prefixColumns + Math.ceil((last + 1 - reader.prefixColumns) / span) * span;
    const schema = createSourceReader({ ...reader.schema,
      datasets: (width - reader.prefixColumns) / reader.blockWidth }).schema;
    return { schema, matrix: sourceMatrix(schema,matrix) };
  }

  // Reduce only the observations belonging to a single statistical record.
  function summarizeExampleObservations(observations, format){
    const values = observations.map(value => readCell(value, 'center', 0, 0, false))
      .filter(cell => cell.status === 'valid').map(cell => cell.value).sort((a,b) => a-b);
    const n = values.length;
    if(!n) return {center:'',error:'',lower:'',upper:'',n:''};
    const median = sorted => (sorted[Math.floor((sorted.length-1)/2)]+sorted[Math.floor(sorted.length/2)])/2;
    const mean = values.reduce((sum,value)=>sum+value,0)/n;
    const sd = n > 1 ? Math.sqrt(values.reduce((sum,value)=>sum+(value-mean)**2,0)/(n-1)) : '';
    let error = sd;
    if(['sem','se'].includes(format.uncertainty) && n > 1) error = sd/Math.sqrt(n);
    if(format.uncertainty === 'se-median' && n > 1){
      // Reproducible empirical bootstrap, using Welford variance accumulation.
      let seed = 0x6d2b79f5, average = 0, m2 = 0;
      const count = 4096;
      for(let i=1;i<=count;i++){
        const sample = Array.from({length:n}, () => {
          seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
          return values[Math.floor(seed/4294967296*n)];
        }).sort((a,b)=>a-b);
        const estimate = median(sample), delta = estimate-average;
        average += delta/i;
        m2 += delta*(estimate-average);
      }
      error = Math.sqrt(m2/(count-1));
    }
    return {center:format.center==='median'?median(values):mean,
      error,lower:values[0],upper:values[n-1],n};
  }

  // Categorical columns are observation groups. XY replicate blocks are
  // reduced separately at each original X, never pooled across X values.
  function projectExample(type, source, example){
    const target = createSourceReader(source);
    if(!supportsSummaryLayout(type,target.schema)) throw new RangeError('Unsupported summary example layout.');
    const {data,meta} = example;
    const categorical = target.categorical;
    const grouped = target.schema.layout === 'grouped';
    const replicates = categorical ? 1 : meta.replicates;
    const prefix = categorical ? 0 : type === 'scatter' ? 2 : 1;
    const headers = categorical && grouped ? 2 : 1;
    const datasets = categorical ? data[0].length : meta.groupLabels.length;
    const reader = createSourceReader({...target.schema,datasets,
      ...(grouped?{conditionsPerGroup:meta.replicatesPerGroup}:{})});
    if(!Number.isSafeInteger(replicates) || replicates < 1
      || data.some(row=>row.length !== prefix+datasets*replicates)){
      throw new RangeError('Example observation layout does not match its replicate metadata.');
    }
    const matrix = emptySource(reader.schema);
    const rows = categorical ? [headers] : data.slice(headers).map((_row,index)=>headers+index);
    if(!categorical){
      matrix[0][reader.xColumn] = data[0][prefix-1];
      if(reader.labelColumn !== undefined) matrix[0][reader.labelColumn] = data[0][0];
      rows.forEach((row,index)=>{
        if(index) matrix.push(Array(reader.width).fill(''));
        matrix[index+reader.headerRows][reader.xColumn] = data[row][prefix-1];
        if(reader.labelColumn !== undefined) matrix[index+reader.headerRows][reader.labelColumn] = data[row][0];
      });
    }
    for(const block of reader.blocks){
      const start = prefix+block.dataset*replicates;
      if(grouped){
        if(block.condition===0) matrix[0][block.firstColumn] = data[0][start];
        matrix[1][block.firstColumn] = data[1][start];
      }else matrix[0][block.firstColumn] = categorical ? data[0][start] : meta.groupLabels[block.dataset];
      rows.forEach((row,index)=>{
        const values = categorical ? data.slice(headers).map(record=>record[start])
          : data[row].slice(start,start+replicates);
        const record = summarizeExampleObservations(values,reader.schema.format);
        reader.roles.forEach((role,offset)=>{
          const {row:targetRow,column} = reader.roleCoordinate(reader.headerRows+index,block.firstColumn,offset);
          matrix[targetRow][column] = record[role.key];
        });
      });
    }
    reader.validateMatrix(matrix);
    return {schema:reader.schema,matrix};
  }

  function hasEnteredValues(source, matrix){
    const reader = createSourceReader(source);
    return Array.from(reader.records(sourceMatrix(source,matrix))).some(item =>
      Object.values(item.record.cells).some(cell => cell.status !== 'missing'));
  }

  function canConvertInPlace(before, after){
    before = describeFormat(before); after = describeFormat(after);
    return before.center === after.center && before.sampleSize === after.sampleSize
      && (before.uncertainty === after.uncertainty || (before.center === 'mean'
        && ['sd','sem'].includes(before.uncertainty) && ['sd','sem'].includes(after.uncertainty)));
  }

  // The editor's role band is a projection, not another numeric header row.
  // Physical header anchors remain editable in the normal grid. Spare capacity
  // and the non-anchor cells under merged titles are not source cells.
  function createEditorModel(source, matrix){
    const reader = createSourceReader(source);
    const canonical = sourceMatrix(reader.schema, matrix);
    const prefix = Array(reader.prefixColumns).fill('');
    // Titles are editable source cells. Project them from the current header
    // rows rather than retaining a second, independently mutable header model.
    function projectHeaders(currentMatrix){
      if(reader.rowOriented) return false;
      const titles = reader.blocks.map(block => {
        const title = currentMatrix[reader.headerRows - 1][block.firstColumn];
        return { label: reader.categorical ? String(title ?? '') : xyDatasetTitle(block.dataset,title),
          colspan: reader.roles.length };
      });
      const nested = [];
      if(reader.schema.layout === 'grouped') nested.push(reader.columnGroups.map(group => ({
        label: String(currentMatrix[0][group.startCol] ?? ''), colspan: group.span
      })));
      nested.push([...prefix, ...titles]);
      return nested;
    }
    const nestedHeaders = projectHeaders(canonical);
    const colHeaders = [...prefix];
    if(reader.xColumn !== undefined) colHeaders[reader.xColumn] = 'X';
    if(reader.labelColumn !== undefined) colHeaders[reader.labelColumn] = 'Label';
    reader.blocks.forEach(() => colHeaders.push(...(reader.rowOriented ? [''] : reader.roles.map(role => role.label))));
    const rowLabels = reader.rowOriented ? Object.freeze(reader.roles.map(role => role.label)) : null;
    const titleAnchors = new Set(reader.blocks.map(block => block.firstColumn));
    const groupAnchors = new Set(reader.columnGroups.map(group => group.startCol));
    function roleAt(row, col){
      if(!Number.isSafeInteger(row) || !Number.isSafeInteger(col) || row < 0 || col < 0 || col >= reader.width
        || (reader.categorical && row >= reader.headerRows + reader.categoricalRows)) return null;
      if(col < reader.prefixColumns) return row < reader.headerRows ? 'title' : col === reader.xColumn ? 'x' : 'label';
      if(row < reader.headerRows){
        const anchors = reader.schema.layout === 'grouped' && row === 0 ? groupAnchors : titleAnchors;
        return anchors.has(col) ? 'title' : null;
      }
      return reader.roles[reader.rowOriented ? row - reader.headerRows : (col - reader.prefixColumns) % reader.blockWidth].key;
    }
    return { schema: reader.schema, colHeaders, nestedHeaders, columnGroups: reader.columnGroups,
      headerRowCount: reader.headerRows, rowLabels, roleAt, projectHeaders,
      displayTitle(row, col, value){
        if(reader.categorical || row !== 0 || !titleAnchors.has(col)) return value;
        return xyDatasetTitle((col - reader.prefixColumns) / reader.blockWidth,value);
      },
      statisticHeaderRole(axis, index){
        if(!Number.isSafeInteger(index) || index < 0) return null;
        if(reader.rowOriented) return axis === 'row' ? reader.roles[index - reader.headerRows] || null : null;
        return axis === 'column' && index >= reader.prefixColumns && index < reader.width
          ? reader.roles[(index - reader.prefixColumns) % reader.blockWidth] : null;
      },
      validateCell(row, col, value){
        const role = roleAt(row, col);
        if(role === null) return { status: 'invalid', reason: 'outside-source-role' };
        if(role === 'title' || role === 'label') return value == null || ['string', 'number', 'boolean'].includes(typeof value)
          ? { status: 'valid', value } : { status: 'invalid', reason: 'invalid-label' };
        return readCell(value, role, row, col, false);
      } };
  }

  function exclusionPredicate(exclusions){
    const rows = new Set(exclusions?.rows || []), cols = new Set(exclusions?.cols || []);
    const cells = new Set((exclusions?.cells || []).map(cell => `${cell.row ?? cell[0]}:${cell.col ?? cell[1]}`));
    return (row, col) => rows.has(row) || cols.has(col) || cells.has(`${row}:${col}`);
  }

  function analysisSnapshot(schema, matrix, exclusions){
    return {schema,matrix,isExcluded:exclusionPredicate(exclusions)};
  }

  function resolveRecordX(reader, item, isExcluded, parseX){
    if(reader.categorical) return item.dataset;
    if(isExcluded(item.row, reader.xColumn)) return null;
    return typeof parseX === 'function' ? parseX(item.x) : readCell(item.x, 'x', item.row, reader.xColumn, false).value;
  }

  // Activation must not wait for SVG publication when a typed source contains
  // only N, uncertainty, labels or X values. Use the same center/X eligibility
  // as the renderer, rather than counting arbitrary numeric cells.
  function hasRenderablePayload(payload){
    const reader = createSourceReader(payload.config.inputData);
    const matrix = sourceMatrix(reader.schema, payload.data);
    const isExcluded = exclusionPredicate(payload.exclusions);
    const xFormat = Shared.columnFormats?.normalizeDurationFormat?.(payload.config.xColumnFormat);
    const parseX = xFormat ? value => Shared.dataTransforms.toFiniteNumber(Shared.columnFormats.project(value, xFormat)) : undefined;
    for(const item of reader.records(matrix, isExcluded)){
      if(valueOf(item.record, 'center') !== null && Number.isFinite(resolveRecordX(reader, item, isExcluded, parseX))) return true;
    }
    return false;
  }

  // A format change is a new independent source, not a reinterpretation of
  // the mounted grid. Copy by semantic role, not physical position. Only the
  // explicit correction policy may assign a different meaning to a number.
  function planFormatCopy(reader, current, next, { policy = 'convert', exclusions = {} } = {}){
    if(!['convert', 'relabel'].includes(policy)) throw new RangeError('Unknown summary format change policy.');
    const { format: before, ...geometry } = reader.schema;
    const { format: after, ...nextGeometry } = next.schema;
    if(JSON.stringify(geometry) !== JSON.stringify(nextGeometry)) throw new Error('A format change cannot change the table layout or dataset count.');
    // This edits an existing, validated source; creation-dialog limits must
    // not prevent format changes after ordinary grid growth.
    const matrix = emptySource(next.schema);
    if(!next.categorical) while(matrix.length < current.length) matrix.push(Array(next.width).fill(''));
    const excluded = exclusionPredicate(exclusions);
    const cells = [];
    const copy = (row, col, toRow, toCol) => {
      matrix[toRow][toCol] = current[row][col];
      if(excluded(row, col)) cells.push([toRow, toCol]);
    };
    for(let row = 0; row < current.length; row++){
      for(let col = 0; col < reader.prefixColumns; col++) copy(row, col, row, col);
    }
    for(const block of reader.blocks){
      const from = block.firstColumn, to = next.blocks[block.dataset].firstColumn;
      for(let row = 0; row < reader.headerRows; row++) copy(row, from, row, to);
    }
    const oldOffsets = new Map(reader.roles.map((role, i) => [role.key, i]));
    const sameCenter = before.center === after.center;
    const sameUncertainty = sameCenter && before.uncertainty === after.uncertainty;
    for(const item of reader.records(current, excluded)){
      const to = next.blocks[item.dataset].firstColumn;
      for(const [offset, role] of next.roles.entries()){
        const oldOffset = oldOffsets.get(role.key);
        if(oldOffset === undefined) continue;
        const src = reader.roleCoordinate(item.row, item.firstColumn, oldOffset);
        const dst = next.roleCoordinate(item.row, to, offset);
        const compatible = role.key === 'n' || (role.key === 'center' ? sameCenter : sameUncertainty);
        if(compatible || policy === 'relabel'){
          copy(src.row, src.column, dst.row, dst.column);
        }else if(role.key === 'error' && sameCenter && before.center === 'mean'
          && ['sd', 'sem'].includes(before.uncertainty) && ['sd', 'sem'].includes(after.uncertainty)){
          const error = meanError(item.record, after.uncertainty);
          if(error !== null) matrix[dst.row][dst.column] = error;
        }
      }
    }
    next.validateMatrix(matrix);
    cells.sort((a,b) => a[0]-b[0] || a[1]-b[1]);
    return { status: 'requires-owner-transaction', source: next.schema, matrix, exclusions: { rows: [], cols: [], cells } };
  }

  function buildFormatEditPayload(payload, targetFormat, policy, defaults){
    if(!payload?.config?.inputData || payload.type !== defaults?.type) throw new Error('An independent summary owner is required.');
    if(hasColumnFilters(payload.filters)) throw new Error('Clear table filters before changing the input format.');
    // Legacy categorical role-column owners can use the existing lossless
    // migration first. The original payload is never modified.
    const migrated = migrateBoxOwner({ type: payload.type, payload }).payload;
    const old = createSourceReader(migrated.config.inputData);
    const plan = planSourceEdit(old.schema, migrated.data, { kind: 'format',
      source: { ...old.schema, format: targetFormat }, policy, exclusions: migrated.exclusions });
    if(plan.status === 'unchanged') return null;
    const config = { ...migrated.config, inputData: plan.source };
    const display = normalizeDisplaySettings(config.summaryDisplay, old.schema.format);
    config.summaryDisplay = policy === 'convert' && old.schema.format.sampleSize
      && old.schema.format.center === 'mean' && canConvertInPlace(old.schema.format, targetFormat)
      ? rebaseUncertaintyDisplay(display, old.schema.format, targetFormat)
      : { ...display, metric: displayOptions(targetFormat).some(option => option.value === display.metric)
        ? display.metric : 'entered' };
    // Never carry stale computed
    // results or raw analysis context into an independently changed source.
    for(const key of ['stats', 'regression', 'advisorState', 'prismAnalyses', 'prismAnalysisSource', 'prismImportedAnalysisId', 'prismAnalysisBridge']){
      if(Object.hasOwn(config, key)){
        if(Object.hasOwn(defaults.config, key)) config[key] = defaults.config[key];
        else delete config[key];
      }
    }
    if(['line','scatter'].includes(payload.type)){
      const hadNativeAnalysis = !!(migrated.config.prismAnalysisBridges?.length || migrated.config.prismFitRecipe
        || migrated.config.nativeCurveOverlays?.length);
      config.prismAnalysisSource=null;
      config.prismAnalysisBridges=[];
      config.nativeCurveOverlays=[];
      if(payload.type==='scatter'){
        config.prismFitRecipe=null;
        if(hadNativeAnalysis) Object.assign(config,{showLine:false,showCI:false,showPI:false,showPlotStats:false});
      }else if(hadNativeAnalysis){
        Object.assign(config,{showTrendLine:false,showIntervals:false,showConfidenceIntervals:false,
          showPredictionIntervals:false,showPlotStats:false,
          regression:{mode:'linear',observationUnit:'mean',autoComputeImportedStats:false,seriesSummaries:[]}});
      }
    }
    return withSourcePayload({ ...migrated, config, exclusions: plan.exclusions }, plan.source, plan.matrix);
  }

  function createFormatEditPayload(payload, targetFormat, policy, defaults){
    const source = payload.config.inputData;
    const reader = createSourceReader(source);
    if(policy === 'convert' && hasEnteredValues(source,payload.data)){
      if(!canConvertInPlace(source.format,targetFormat)) throw new Error('These statistics cannot be converted from the entered values.');
      if(source.format.uncertainty !== targetFormat.uncertainty){
        const excluded = exclusionPredicate(payload.exclusions);
        for(const item of reader.records(sourceMatrix(source,payload.data),excluded)){
          const offset = reader.roles.findIndex(role => role.key === 'error');
          const {row,column} = reader.roleCoordinate(item.row,item.firstColumn,offset);
          const raw = payload.data[row][column];
          if(raw != null && String(raw).trim() !== '' && meanError(item.record,targetFormat.uncertainty) === null){
            throw new Error('Every entered SD or SEM needs valid, included N ≥ 2 for conversion.');
          }
        }
      }
    }
    return buildFormatEditPayload(payload,targetFormat,policy,defaults);
  }

  // An explicit editor command constructs a proposed source, without mutating
  // its owner or committing history. Dataset/group operations operate on whole
  // role blocks, and their physical splice is usable by the existing source
  // axis allocator. Graph-local presentation state is deliberately not here.
  function planSourceEdit(source, matrix, command){
    const reader = createSourceReader(source);
    const current = sourceMatrix(reader.schema, matrix);
    if(!command || typeof command !== 'object') throw new TypeError('An explicit summary edit is required.');
    if(command.kind === 'format'){
      const next = createSourceReader(command.source);
      if(JSON.stringify(next.schema) === JSON.stringify(reader.schema)) return { status: 'unchanged', source: reader.schema, matrix: current };
      return planFormatCopy(reader, current, next, command);
    }
    if(command.kind === 'insert-group' || command.kind === 'remove-group'){
      const groupCount = reader.columnGroups.length;
      const { index } = command;
      const inserting = command.kind === 'insert-group';
      if(!Number.isSafeInteger(index) || index < 0 || index > groupCount || (!inserting && (index === groupCount || groupCount === 1))){
        throw new RangeError('Invalid summary group edit.');
      }
      const conditions = reader.schema.conditionsPerGroup || 1;
      const span = conditions * reader.blockWidth;
      const start = reader.prefixColumns + index * span;
      const structure = { axis: 'column', kind: 'splice', beforeSize: reader.width, index: start,
        remove: inserting ? 0 : span, insert: inserting ? span : 0 };
      const nextSchema = { ...reader.schema, datasets: reader.schema.datasets + (inserting ? conditions : -conditions) };
      const next = createSourceReader(nextSchema);
      const defaults = inserting ? emptySource(next.schema) : null;
      if(inserting && reader.schema.layout === 'grouped'){
        // A new group uses the same condition names as the first existing group.
        for(let i = 0; i < conditions; i++){
          defaults[1][start + i * reader.blockWidth] = current[1][i * reader.blockWidth];
        }
      }
      const result = current.map((row, r) => [...row.slice(0, start),
        ...(inserting ? (defaults[r] || Array(next.width).fill('')).slice(start, start + span) : []),
        ...row.slice(start + structure.remove)]);
      next.validateMatrix(result);
      return { status: 'ready', source: next.schema, matrix: result, structure };
    }
    throw new RangeError('Unsupported summary source edit.');
  }

  // Bind logical dataset identities to existing stable source axes. Titles and
  // physical order are not identities, and N never controls allocation size.
  function bindSource(source, matrix, { rowIds, columnIds } = {}){
    const reader = createSourceReader(source);
    reader.validateMatrix(matrix);
    function validateIds(ids, count){
      if(!Array.isArray(ids) || ids.length !== count || new Set(ids).size !== count
        || Array.from(ids).some(id => !Number.isSafeInteger(id) || id < 0)) throw new RangeError('Invalid summary source identities.');
      return ids.slice();
    }
    const rows = validateIds(rowIds, matrix.length);
    const columns = validateIds(columnIds, reader.width);
    const datasets = reader.blocks.map(block => Object.freeze({ ...block, id: columns[block.firstColumn],
      ...(reader.rowOriented ? { roleAxis: 'row' } : {}),
      roleIds: Object.freeze(Object.fromEntries(reader.roles.map((role, i) => [role.key, reader.rowOriented ? rows[reader.headerRows + i] : columns[block.firstColumn + i]]))),
      ...(block.group === undefined ? {} : { groupId: columns[reader.columnGroups[block.group].startCol] }) }));
    return Object.freeze({ schema: reader.schema, datasets: Object.freeze(datasets),
      *records(isExcluded){
        for(const item of reader.records(matrix, isExcluded)){
          yield { ...item, datasetId: datasets[item.dataset].id, sourceRowId: rows[item.row],
            ...(item.group === undefined ? {} : { groupId: datasets[item.dataset].groupId }) };
        }
      } });
  }

  // One renderer-facing contract for categorical and XY graphs. Each dataset
  // keeps null entries for missing XY centers/X so lines and bands cannot bridge
  // gaps. No replicate array is supplied: all intervals are entered or justified
  // conversions, and inference must use a separate certified moments path.
  function projectDisplay(source, matrix, { rowIds, columnIds, isExcluded = () => false,
    display = 'entered', confidenceLevel = 0.95, parseX, rowOrder } = {}){
    const reader = createSourceReader(source);
    const binding = bindSource(reader.schema, matrix, { rowIds, columnIds });
    const series = binding.datasets.map(dataset => ({ ...dataset,
      name: reader.categorical ? String(matrix[reader.headerRows - 1][dataset.firstColumn] || (reader.schema.layout === 'grouped'
        ? matrix[reader.headerRows - 1][reader.blocks[dataset.condition].firstColumn] : '') || '')
        : xyDatasetTitle(dataset.dataset,matrix[0][dataset.firstColumn]), points: [] }));
    const range = { xMin: Infinity, xMax: -Infinity, yMin: Infinity, yMax: -Infinity };
    const order = rowOrder === undefined ? null : new Map(rowOrder.map((row, index) => [row, index]));
    if(order && (order.size !== rowOrder.length || rowOrder.some(row => !Number.isInteger(row)
      || row < reader.headerRows || row >= (reader.categorical ? reader.headerRows + 1 : matrix.length)))) throw new RangeError('Invalid summary display row order.');
    const appendPoint = (item, point) => {
      const points = series[item.dataset].points;
      if(order) points[order.get(item.row)] = point;
      else points.push(point);
    };
    let omittedIntervals = 0;
    for(const item of binding.records(isExcluded)){
      if(order && !order.has(item.row)) continue;
      const interval = resolveUncertainty(item.record, display, confidenceLevel);
      const x = resolveRecordX(reader, item, isExcluded, parseX);
      if(interval.center === null || !Number.isFinite(x)){
        appendPoint(item, null);
        continue;
      }
      const { center, lower, upper, metric, status } = interval;
      if(status === 'unavailable') omittedIntervals++;
      const point = { x, y: center, lower, upper, metric, uncertaintyStatus: status,
        centerKind: item.record.centerKind, n: valueOf(item.record, 'n'), datasetId: item.datasetId,
        sourceRowId: item.sourceRowId, sourceRow: item.row, sourceColumn: item.firstColumn,
        ...(item.group === undefined ? {} : { group: item.group, condition: item.condition, groupId: item.groupId, groupTitle: item.groupTitle }),
        ...(reader.labelColumn === undefined || isExcluded(item.row, reader.labelColumn) ? {} : { label: item.label }) };
      appendPoint(item, point);
      range.xMin = Math.min(range.xMin, x); range.xMax = Math.max(range.xMax, x);
      range.yMin = Math.min(range.yMin, center, lower ?? center);
      range.yMax = Math.max(range.yMax, center, upper ?? center);
    }
    return { series, range: Number.isFinite(range.xMin) ? range : null, omittedIntervals };
  }

  // A renderer's interval eligibility depends on actual bounds, not on the
  // number of physical data columns or an entered sample size.
  function resolveRawUncertainty(values, metric = 'sd', confidenceLevel = 0.95){
    if(!['sd','sem','ci','range','none'].includes(metric)) throw new RangeError('Unsupported raw uncertainty metric.');
    const momentsApi = Shared.numericMoments || (typeof require === 'function' ? require('./numericMoments.js') : null);
    if(!momentsApi) throw new Error('Numeric moments must load before raw uncertainty.');
    const moments = momentsApi.collect(values);
    const n = moments.count;
    const center = momentsApi.mean(moments);
    const stdev = n > 1 ? Math.sqrt(momentsApi.variance(moments, 1)) : 0;
    const result = { center, n, stdev, min: moments.min, max: moments.max,
      lower: null, upper: null, metric, status: 'unavailable', provenance: 'observed' };
    if(metric === 'none') return { ...result, status:'hidden' };
    if(n < 2 || !Number.isFinite(center) || !Number.isFinite(stdev)) return result;
    let lower, upper;
    if(metric === 'range'){
      lower = moments.min; upper = moments.max;
    }else if(metric === 'ci'){
      if(!(confidenceLevel > 0 && confidenceLevel < 1)) throw new RangeError('Invalid confidence level.');
      const sem = stdev / Math.sqrt(n);
      const interval = Shared.stats?.meanConfidenceInterval?.(center, sem, n, confidenceLevel);
      if(!interval) return result;
      lower = interval.low; upper = interval.high;
    }else{
      const margin = metric === 'sem' ? stdev / Math.sqrt(n) : stdev;
      lower = center - margin; upper = center + margin;
    }
    if(!Number.isFinite(lower) || !Number.isFinite(upper)) return result;
    return { ...result, lower, upper, status:'valid', ...(metric === 'ci' ? {confidenceLevel} : {}) };
  }

  function hasDisplayInterval(point){
    if(!point || !Number.isFinite(point.lower) || !Number.isFinite(point.upper) || point.upper < point.lower) return false;
    if(point.uncertaintyStatus !== undefined) return point.uncertaintyStatus === 'valid';
    const count = Number.isInteger(point.replicateCount) ? point.replicateCount
      : (Array.isArray(point.replicates) ? point.replicates.length : 0);
    return count > 1;
  }

  // A complete interval is drawable only when both bounds are in the same
  // coordinate domain as its estimate. Reuse this rule for axis extents and
  // rendered geometry, including log and log+1 axes.
  function projectDisplayInterval(point, project = value => value){
    if(!hasDisplayInterval(point)) return null;
    const lower = project(point.lower), upper = project(point.upper);
    return Number.isFinite(lower) && Number.isFinite(upper) ? { lower, upper } : null;
  }

  function supportsSummaryLayout(type, schema) {
    return type === 'box' ? ['column', 'grouped'].includes(schema.layout)
      : type === 'line' ? schema.layout === 'xy'
      : type === 'scatter' ? ['xy', 'xy-labelled'].includes(schema.layout) : false;
  }

  Shared.summaryData = Object.freeze({ projectExample, supportsSummaryLayout, supportsIndependentMeanInference, supportsXYMeanRegression, xyMeanInput, hasRenderablePayload, hasDisplayInterval, projectDisplayInterval, displayOptions, normalizeDisplaySettings, planXYEnteredUncertaintySettings, formats: FORMATS, labels: LABELS, formatOptionLabel, changeFormat, statisticHeaderChoices, describeFormat, createReader, createSourceReader, meanMoments, groupedMeanInput, analysisSnapshot, resolveUncertainty, resolveRawUncertainty,
    sourceMatrix, withSourcePayload, withEditorSourcePayload, migrateBoxOwner, validateIndependentDimensions, createIndependentPayload, createInputTransitionPayload, createFormatEditPayload, emptySource, editorCapacity, projectEditorSource, hasEnteredValues, canConvertInPlace, convertPhysicalMeanUncertainty, rebaseUncertaintyDisplay, createEditorModel, xyDatasetTitle, planSourceEdit, bindSource, projectDisplay });
  if(typeof module !== 'undefined' && module.exports) module.exports = Shared.summaryData;
})(typeof self !== 'undefined' ? self : (typeof window !== 'undefined' ? window : globalThis));
