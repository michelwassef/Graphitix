(function(global) {
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  const api = Shared.prismCodec = Shared.prismCodec || {};
  const BINARY_LIMIT = 32 * 1024 * 1024;
  const capabilityContract = Shared.prismCapabilities?.contract;
  if (!capabilityContract) throw new Error('Prism capability registry must load before prismCodec.js.');
  const { profile, axisThickness } = capabilityContract;
  const strokeWidthToCssPixels = Shared.prismCapabilities.strokeWidthToCssPixels;
  const MIN_AXIS_THICKNESS_POINTS = axisThickness.pointRange.min;
  const MAX_AXIS_THICKNESS_POINTS = axisThickness.pointRange.max;

  // A fixed-width write has one range and one byte authority, regardless
  // of whether its destination is a native record or an expanded property
  // tree. Check the complete range and conflicts before changing the copy.
  function writeNativeBytes(buffer, offset, bytes, registry, { compose = false } = {}) {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset + bytes.length > buffer.length) {
      throw new Error('Prism field exceeds its record.');
    }
    for (let i = 0; i < bytes.length; i += 1) {
      const position = offset + i;
      if (!compose && registry.has(position) && registry.get(position) !== bytes[i]) {
        throw new Error(`Conflicting controls target one Prism field at byte ${position}.`);
      }
    }
    for (let i = 0; i < bytes.length; i += 1) registry.set(offset + i, bytes[i]);
    buffer.set(bytes, offset);
    return { offset, length: bytes.length };
  }

  function writeLocatedScalar(reader, buffer, field, value, registry, ranges, options) {
    if (!field) throw new Error('Prism numeric field has an invalid value.');
    const encoded = reader.encodeNativeScalar(field.type, value);
    ranges.push(writeNativeBytes(buffer, field.offset, encoded, registry, options));
    if (field.mirrorOffset != null) {
      ranges.push(writeNativeBytes(buffer, field.mirrorOffset, encoded, registry, options));
    }
  }

  function ordinaryCategoricalSummary(values, mode){
    const model = Shared.boxStatsModel || (typeof require === 'function' ? require('./boxStatsModel.js') : null);
    if(!model?.resolveTraceSummary) throw new Error('The ordinary categorical summary model is unavailable.');
    const summary = model.resolveTraceSummary(values, { mode, confidenceLevel: 0.95, quartileMethod: 'prism' });
    if(summary.reason === 'nonpositive-geometric-observation') throw new Error('Geometric summaries require positive observations.');
    if(!summary.valid) throw new Error('The Prism summary bounds cannot be represented: ' + summary.reason);
    return summary;
  }

  const verifiedBarMetrics = Object.freeze(['mean-sd', 'mean-sem', 'mean-ci', 'mean-range']);

  function nativeBarExtent(values, metric, direction, { includeObservations = false, includeZero = false, grouped = false } = {}){
    const summary = ordinaryCategoricalSummary(values, metric);
    const interval = Shared.boxStatsModel.resolveDisplayedBarErrorInterval(summary.centerValue,
      summary.lowValue, summary.highValue, direction);
    let low = Math.min(interval.startValue, interval.endValue);
    let high = Math.max(interval.startValue, interval.endValue);
    // Native Grouped plots retain the endpoint toward zero for negative
    // centers even when the displayed error bar is one-sided.
    if(grouped && direction === 'upper' && summary.centerValue < 0) high = Math.max(high, summary.highValue);
    if(includeZero){ low = Math.min(0, low); high = Math.max(0, high); }
    if(includeObservations){
      for(const value of values){ low = Math.min(low, value); high = Math.max(high, value); }
    }
    return { low, high };
  }

  function columnIndividualExtent(values, mode) {
    const summary = ordinaryCategoricalSummary(values, mode);
    // Native Strip bounds include the observations as well as the summary.
    // The verified range-cache format requires both even for hidden summaries.
    let low = summary.lowValue, high = summary.highValue;
    for(const value of values){
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
    return { low, high };
  }

  function prismLogValueToDomain(exponent, base = 10){
    const value = Math.pow(Number(base) === 2 ? 2 : 10, Number(exponent));
    return Number.isFinite(value) && value > 0 ? value : null;
  }

  function prismDomainValueToLog(value, base = 10){
    const numeric = Number(value);
    if(!Number.isFinite(numeric) || numeric <= 0) return null;
    const exponent = Math.log(numeric) / Math.log(Number(base) === 2 ? 2 : 10);
    return Number.isFinite(exponent) ? exponent : null;
  }

  function readAxisThickness(binary) {
    const reader = Shared.prismBinary;
    const parsed = reader?.parseOuter?.(binary);
    const thickness = parsed && reader.extractAxisThickness(parsed);
    if (!thickness || (thickness.points !== 0 && thickness.points < MIN_AXIS_THICKNESS_POINTS)
      || thickness.points > MAX_AXIS_THICKNESS_POINTS) return null;
    return thickness;
  }

  function prismPointsFromPixels(pixels, minimum = 0, maximum = 128) {
    const value = Number(pixels);
    if (!Number.isFinite(value) || value <= 0) return null;
    // Import calibration measured from Prism-authored thickness variants.
    const points = (value - axisThickness.importCalibration.intercept) / axisThickness.importCalibration.slope;
    if (!Number.isFinite(points)) return null;
    // Inversion of an exactly representable boundary can differ by one ULP.
    const normalized = Math.abs(points - minimum) <= Number.EPSILON * Math.max(1, Math.abs(minimum)) * 4
      ? minimum : Math.abs(points - maximum) <= Number.EPSILON * Math.max(1, Math.abs(maximum)) * 4
        ? maximum : points;
    if (normalized < minimum || normalized > maximum) return null;
    const nearestWholePoint = Math.round(normalized);
    return Math.abs(normalized - nearestWholePoint) < 1e-9 ? nearestWholePoint : normalized;
  }

  function pointsForGraphitixPixels(pixels) {
    return prismPointsFromPixels(pixels, MIN_AXIS_THICKNESS_POINTS, MAX_AXIS_THICKNESS_POINTS);
  }

  api.capabilities = Object.freeze({
    profile,
    axisThickness,
    fields: capabilityContract.fields,
    stateChangeReasons: capabilityContract.stateChangeReasons
  });

  api.readAxisThickness = readAxisThickness;
  api.pointsForGraphitixPixels = pointsForGraphitixPixels;
  api.prismWidthPointsFromPixels = pointsForGraphitixPixels;
  api.encodeAxisLengthPixels = function encodeAxisLengthPixels(pixels) {
    const value = Number(pixels);
    if(!Number.isFinite(value) || value <= 0) return null;
    const storedUnits = Math.round(value * 600 / 96);
    if(!Number.isInteger(storedUnits) || storedUnits < 1 || storedUnits > 65535) return null;
    return Object.freeze({ pixels: value, storedUnits, decodedPixels: storedUnits * 96 / 600 });
  };
  api.encodeAxisTickLengthPixels = function encodeAxisTickLengthPixels(pixels) {
    const value = Number(pixels);
    if(!Number.isFinite(value) || value < 0) return null;
    const code = Math.round((value - 2) / 2);
    // Unlike axis lengths, tick length is stored as a discrete two-pixel
    // value. Do not silently turn a requested 9 px into 10 px.
    if(!Number.isInteger(code) || code < 0 || code > 65535
      || Math.abs(code * 2 + 2 - value) > 1e-7) return null;
    return Object.freeze({ pixels: value, code, storedValue: Math.fround(code), decodedPixels: code * 2 + 2 });
  };
  api.encodeAxisRangeValue = function encodeAxisRangeValue(value) {
    if (value == null || value === '') return null;
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : null;
  };
  api.encodeAxisFontSizePoints = function encodeAxisFontSizePoints(value) {
    const numeric = Number(value);
    if(!Number.isInteger(numeric) || numeric <= 0 || numeric > 128) return null;
    return numeric;
  };
  api.encodeAxisThickness = function encodeAxisThickness(points) {
    const value = Number(points);
    if (!Number.isFinite(value) || value < MIN_AXIS_THICKNESS_POINTS
      || value > MAX_AXIS_THICKNESS_POINTS) return null;
    const storedValue = Math.fround((value + 1) * 6);
    // The integer discriminator follows the actual stored float, including
    // values that land on a half-point boundary after float32 rounding.
    const mirroredCode = Math.round(storedValue / 6 - 1) + 8;
    return Object.freeze({
      points: value,
      code: mirroredCode,
      mirroredCode,
      storedValue,
      automaticModeMask: 0x00000002
    });
  };
  const CARTESIAN_VISIBILITY_CODES = Object.freeze({ both: 0, x: 0x10, y: 0x08, neither: 0x18 });
  const SCALE_BAR_PATH = '/payload/config/axisPresentation2d/scaleBars/enabled';
  const SCALE_BAR_AXES_PATH = '/payload/config/axisPresentation2d/scaleBars/axes';
  const OFFSET_GAP_PATH = '/payload/config/axisPresentation2d/offset/gapPx';

  function cartesianHeader(outer) {
    const headers = outer.records.filter(record => record.type === 0x0013 && record.depth === 2 && record.size === 48);
    return headers.length === 1 ? headers[0] : null;
  }

  function supportsIndependentScaleBars(outer, component) {
    return ['line', 'scatter'].includes(component)
      && !!Shared.prismBinary.extractCalibratedXYTickPaintProfile(outer);
  }

  function readCartesianScaleBars(outer, header, presentation, component) {
    if (!header || !presentation) return null;
    const flags = outer.bytes[header.start + 29];
    const enabled = flags & 0x60;
    if (enabled === 0) return { enabled: false, axes: null };
    const hiddenAxes = CARTESIAN_VISIBILITY_CODES[presentation.axisVisibility];
    if (enabled === (hiddenAxes << 2)) return { enabled: true, axes: null };
    if (hiddenAxes !== 0x18 || ![0x20, 0x40].includes(enabled)
      || !supportsIndependentScaleBars(outer, component)) return null;
    return { enabled: true, axes: enabled === 0x20 ? 'x' : 'y' };
  }

  api.readAxisNumericBaseline = function readAxisNumericBaseline(binary, path, options = {}) {
    const reader = Shared.prismBinary;
    const outer = reader?.parseOuter?.(binary);
    if (!outer) return { found: false };
    const component = String(options.component || 'box');
    let match;
    const minorPath = Shared.prismCapabilities.parseMinorTickPath(path);
    if(minorPath){
      const role = minorPath.axis === 'x' ? 'x' : 'primaryY';
      const native = reader.extractAxisMinorTicks(outer)?.[role];
      if(!native) return {found:false};
      const value = minorPath.field === 'minorTicks' ? native.enabled
        : minorPath.field === 'minorTickSubdivisions' ? native.subdivisions ?? null : native.spacing ?? null;
      return {found:true, value};
    }
    if (path === '/payload/config/axis/strokeWidth') {
      const value = reader.extractAxisThickness(outer);
      return value ? { found: true, value: value.points === 0 ? 1 : strokeWidthToCssPixels(value.points) } : { found: false };
    }
    if ((match = /^\/payload\/config\/axis\/prismAxisTargetPx\/(x|y)$/.exec(path))
      || (match = /^\/layout\/svgBox\/dataset\/cartesianAxisLength([XY])$/.exec(path))) {
      const axis = path.startsWith('/layout/') ? match[1].toLowerCase() : match[1];
      const value = reader.extractAxisGeometry(outer)?.[axis]?.cssPixelsAt96Dpi;
      return Number.isFinite(value) ? { found: true, value } : { found: false };
    }
    if ((match = /^\/payload\/config\/axis\/(tickInterval|tickStart|majorTickLength)(?:\/(x|y)|([XY]))$/.exec(path))) {
      const field = match[1], axis = match[2] || match[3].toLowerCase();
      if (field === 'majorTickLength') {
        const value = reader.extractAxisTickLengths(outer)?.[axis]?.lengthPx;
        if(value!=null) return {found:true,value};
        // A verified zero is an inactive length; an absent or unknown
        // native layout is not a decoded null baseline.
        const fields = reader.locateAxisNumericFields(outer)?.[axis]?.tickLength;
        return fields?.code.value===0 ? {found:true,value:null} : {found:false};
      }
      const range = reader.extractAxisRanges(outer)?.[axis === 'x' ? 'x' : 'primaryY'];
      if (!range) return { found: false };
      if(axis === 'y' && range.manual
        && reader.extractAxisSemantics(outer)?.primaryY?.majorTickSpacing?.mode === 'automatic'){
        return { found: true, value: null };
      }
      if(field === 'tickInterval') return { found: true, value: range.majorTickInterval };
      const scale = reader.extractAxisScales(outer)?.[axis === 'x' ? 'x' : 'primaryY'];
      const value = scale?.type === 'log' ? prismLogValueToDomain(range.tickStart, scale.base) : range.tickStart;
      return { found: true, value };
    }
    if ((match = /^\/payload\/config\/fontStyles\/(xTick|yTick)\/(fontSize|fontWeight|fontStyle)$/.exec(path))) {
      const axis = match[1] === 'xTick' ? 'x' : 'y';
      const style = reader.extractAxisTextStyles(outer)?.[axis];
      if (!style) return { found: false };
      if (match[2] === 'fontSize' && !Number.isFinite(style.fontSizePt)) return { found: false };
      if (match[2] === 'fontWeight') return { found: true, value: style.bold ? '700' : '400' };
      if (match[2] === 'fontStyle') return { found: true, value: style.italic ? 'italic' : 'normal' };
      return { found: true, value: `${style.fontSizePt}pt` };
    }
    if ((match = /^\/payload\/config\/fontStyles\/(xTick|yTick)\/fontFamily$/.exec(path))) {
      const axis = match[1] === 'xTick' ? 'x' : 'y';
      const fonts = options.fontTable?.fonts;
      const nativeAxis = axis === 'x' ? 'x' : 'primaryY';
      const reference = reader.extractAxisFontReferences(outer, fonts || []).find(item => item.axis === nativeAxis);
      if (!reference || !Array.isArray(fonts)) return { found: false };
      const matches = fonts.filter(font => font.id === reference.fontId && font.usableFamilyName);
      return matches.length === 1 ? { found: true, value: matches[0].name } : { found: false };
    }
    if ((match = /^\/payload\/config\/axis\/notation\/(x|y)$/.exec(path))) {
      const value = reader.extractAxisNumberFormats(outer)?.[match[1] === 'x' ? 'x' : 'primaryY']?.notation;
      return value ? { found: true, value } : { found: false };
    }
    if (path === '/payload/config/showFrame') {
      const value = reader.extractAxisFrameGrid(outer)?.showFrame;
      return typeof value === 'boolean' ? { found: true, value } : { found: false };
    }
    if ((match = /^\/payload\/config\/axis\/gridAxes\/(x|y)$/.exec(path))) {
      const grid = reader.extractAxisFrameGrid(outer)?.gridAxes;
      const location = reader.locateAxisNumericFields(outer)?.grid?.[match[1]];
      return ['line', 'scatter'].includes(component) && location && typeof grid?.[match[1]] === 'boolean'
        ? { found: true, value: grid[match[1]] } : { found: false };
    }
    if (path === '/payload/config/showGrid') {
      const grid = reader.extractAxisFrameGrid(outer)?.gridAxes;
      if (!grid || (component !== 'box' && grid.x !== grid.y)) return { found: false };
      return { found: true, value: component === 'box' ? grid.y : grid.x };
    }
    if ((match = /^\/payload\/config\/axisPresentation2d\/(axisVisibility|frameStyle)$/.exec(path))) {
      const presentation = reader.extractCartesianAxisPresentation(outer);
      if (match[1] === 'frameStyle' && presentation?.axisVisibility !== 'both') return { found: false };
      const value = presentation?.[match[1]];
      return value != null ? { found: true, value } : { found: false };
    }
    if (path === OFFSET_GAP_PATH) {
      const presentation = reader.extractCartesianAxisPresentation(outer);
      if (!presentation || presentation.axisVisibility !== 'both') return { found: false };
      if (presentation.frameStyle !== 'offset') return { found: true, value: null };
      const value = presentation.offset?.gapPx;
      return Number.isFinite(value) ? { found: true, value } : { found: false };
    }
    if (path === SCALE_BAR_PATH || path === SCALE_BAR_AXES_PATH) {
      const state = readCartesianScaleBars(outer, cartesianHeader(outer), reader.extractCartesianAxisPresentation(outer), component);
      if (!state || (path === SCALE_BAR_AXES_PATH && !supportsIndependentScaleBars(outer, component))) return { found: false };
      return { found: true, value: path === SCALE_BAR_PATH ? state.enabled : state.axes };
    }
    if (path === '/payload/config/logScale' || path === '/payload/config/logBase') {
      const scale = reader.extractAxisScales(outer)?.primaryY;
      if (!scale) return { found: false };
      return { found: true, value: path.endsWith('/logScale') ? scale.type === 'log' : String(scale.base || 10) };
    }
    if ((match = /^\/payload\/config\/log([XY])$/.exec(path))) {
      const scale = reader.extractAxisScales(outer)?.[match[1] === 'X' ? 'x' : 'primaryY'];
      return scale ? { found: true, value: scale.type === 'log' } : { found: false };
    }
    if ((match = /^\/payload\/config\/logBase([XY])$/.exec(path))) {
      const scale = reader.extractAxisScales(outer)?.[match[1] === 'X' ? 'x' : 'primaryY'];
      return scale ? { found: true, value: String(scale.base || 10) } : { found: false };
    }
    if ((match = /^\/payload\/config\/(?:axis\/)?([xy])(Min|Max)$/.exec(path))) {
      const range = reader.extractAxisRanges(outer)?.[match[1] === 'x' ? 'x' : 'primaryY'];
      if (!range) return { found: false };
      if(!range.manual) return { found: true, value: null };
      const scale = reader.extractAxisScales(outer)?.[match[1] === 'x' ? 'x' : 'primaryY'];
      const encoded = range[match[2].toLowerCase()];
      const value = scale?.type === 'log' ? prismLogValueToDomain(encoded, scale.base) : encoded;
      return { found: true, value };
    }
    return { found: false };
  };
  function storedNumericPath(path) {
    if (path === '/payload/config/timeMax') return '/payload/config/xMax';
    return path.replace(/\/axis\/notation([XY])$/, (_match, axis) => `/axis/notation/${axis.toLowerCase()}`);
  }
  function survivalYUnitPath(path) {
    return /^\/payload\/config\/(?:axis\/)?y(?:Min|Max)$/.test(path)
      || /^\/payload\/config\/axis\/(?:tickInterval|tickStart)(?:\/y|Y)$/.test(path);
  }
  const readStoredAxisNumericBaseline = api.readAxisNumericBaseline;
  api.readAxisNumericBaseline = function readAxisNumericBaseline(binary, path, options = {}) {
    const storedPath = storedNumericPath(path);
    const result = readStoredAxisNumericBaseline(binary, storedPath, options);
    if (result.found && typeof result.value === 'number' && options.component === 'survival' && survivalYUnitPath(storedPath)) {
      return { found: true, value: result.value / 100 };
    }
    return result;
  };

  api.locateAxisThickness = function locateAxisThickness(binary, component = 'box') {
    const reader = Shared.prismBinary;
    if (!reader || !(binary instanceof Uint8Array) || binary.byteLength > BINARY_LIMIT) return null;
    const parsed = reader.parseOuter(binary);
    const inherited=parsed&&['scatter','line'].includes(component)&&reader.locateInheritedAxisThicknessRecords(parsed);
    if(inherited&&readAxisThickness(binary)) return {...inherited,modeRecords:[]};
    const location = parsed && reader.locateAxisThicknessRecords(parsed);
    const modeRecords = parsed && reader.locateAxisThicknessModeRecords(parsed);
    // Legacy 18-byte stroke records expose an imported width but have no
    // independent float field to preserve fractional edits. Keep them
    // readable, but do not advertise an unsafe writer path.
    const writable = location?.records?.every(record => record.valueOffset != null);
    // The Survival profile has native paired width records without mode
    // mirrors. Other graph profiles require the recognized mode pair; a
    // malformed or unknown pair must stay fail-closed.
    return location && writable && (modeRecords || component === 'survival') && readAxisThickness(binary)
      ? { ...location, modeRecords: modeRecords || [] } : null;
  };

  // The ordinary scale and density compilers are the only count authority.
  // Native encoding owns just the independently verified cached scalar.
  function compileIndependentMinorDensity(range, step, axisLengthPx) {
    if (!Shared.chartStyle && typeof require === 'function') require('./chartStyle.js');
    const chart = Shared.chartStyle;
    if (!chart?.axisTicks?.buildAnchoredMajorTicks || !chart.resolveMinorTickCount
      || !Number.isFinite(axisLengthPx) || axisLengthPx <= 0) {
      throw new Error('Prism automatic minor tick density compiler is unavailable.');
    }
    const majorTicks = chart.axisTicks.buildAnchoredMajorTicks(range.min, range.max, step, range.tickStart);
    return chart.resolveMinorTickCount({ subdivisions: 'auto', spacing: 'equal', extent: 'full',
      scale: 'linear', notation: 'decimal', min: range.min, max: range.max,
      majorStep: step, majorOrigin: range.tickStart, majorTicks, axisLengthPx });
  }

  // A field is writable only when its Graphitix projection maps to an
  // independently located Prism record. Decoding a field does not by itself
  // establish that changing it is safe. No guessed ranges or preset lists.
  function planAxisNumericFields(binary, edits, options = {}, scaleBarCreation = null) {
    const reader = Shared.prismBinary;
    const before = binary instanceof Uint8Array ? binary : new Uint8Array(binary);
    const original = reader?.parseOuter?.(before);
    const component = String(options.component || 'box');
    const locations = original && reader.locateAxisNumericFields(original);
    const independentlyLocated = Array.isArray(edits) && edits.length > 0
      && edits.every(edit => Shared.prismCapabilities.parseMinorTickPath(edit.path)
        || /^\/payload\/config\/fontStyles\/(xTick|yTick)\/(fontSize|fontWeight|fontStyle|fontFamily)$/.test(edit.path)
        || (edit.path === '/payload/config/axis/strokeWidth'
          && original && api.locateAxisThickness(before, component)));
    if (!original || (!locations && !independentlyLocated)) throw new Error('Prism axis numeric record layout is not recognized.');
    const after = new Uint8Array(before);
    const view = new DataView(after.buffer, after.byteOffset, after.byteLength);
    const ranges = [];
    const expectedBytes = new Map();
    const originalRanges = reader.extractAxisRanges(original);
    const originalAxisSemantics = reader.extractAxisSemantics(original);
    const originalYSemantics = originalAxisSemantics?.primaryY;
    const majorSpacing = originalYSemantics?.majorTickSpacing;
    const automaticMajorSpacing = originalRanges?.primaryY?.manual === true && majorSpacing?.mode === 'automatic';
    const originalGeometry = reader.extractAxisGeometry(original);
    const originalFonts = reader.extractAxisTextStyles(original);
    const fontLocations = Object.fromEntries(['x','y'].map(axis=>[axis,reader.locateAxisTextStyleFields(original,axis)]));
    const originalFontReferences = reader.extractAxisFontReferences(original, options.fontTable?.fonts || []);
    const originalTickLengths = reader.extractAxisTickLengths(original);
    const originalThickness = reader.extractAxisThickness(original);
    const sourceXYScales = reader.extractAxisScales(original) || {};
    const explicitScaleBars = reader.extractGraphObjectTree(original).objects.some(object =>
      object.kindCode === 3 && (object.flags & 0x3000) !== 0);
    const sourceBars = explicitScaleBars || scaleBarCreation
      ? resolveNativeFieldContract(original,SCALE_BAR_PLACEMENT_PATH,reader,options)?.native : null;
    if(explicitScaleBars && !sourceBars) throw new Error('Prism explicit scale-bar ownership is not verified.');
    if(scaleBarCreation && (!sourceBars || !sameNativeValue(sourceBars.manualBars,scaleBarCreation.baseline))) {
      throw new Error('Prism scale-bar placement baseline differs from its owned source.');
    }

    function write(record, value) {
      // Axis mode transitions deliberately compose successive masked writes
      // on the staged copy. The final axis semantic checks verify the result.
      writeLocatedScalar(reader, after, record, value, expectedBytes, ranges, { compose: true });
    }
    // A Graphitix projection can be lossy. Before writing, confirm that the
    // imported baseline describes this exact Prism field, not merely a graph
    // with the same ID. Absent/automatic bounds are handled explicitly.
    function sameBaseline(raw, expected, tolerance = 1e-7) {
      const text = String(raw ?? '').trim();
      const parsed = /^(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s*(pt|px)$/i.exec(text);
      const numeric = parsed ? Number(parsed[1]) * (parsed[2].toLowerCase() === 'px' ? 0.75 : 1) : Number(raw);
      return raw !== null && raw !== undefined && text !== ''
        && Number.isFinite(numeric) && Math.abs(numeric - expected) <= tolerance;
    }
    function verifyBaseline(edit, expected, tolerance = 1e-7, automatic = false) {
      if (!Object.prototype.hasOwnProperty.call(edit, 'baseline')) return;
      if (automatic && (edit.baseline === null || edit.baseline === undefined || edit.baseline === '')) return;
      if (!sameBaseline(edit.baseline, expected, tolerance)) {
        throw new Error(`The imported Graphitix baseline differs from Prism: ${edit.path}.`);
      }
    }
    function verifyEnumBaseline(edit, expected) {
      if (Object.prototype.hasOwnProperty.call(edit, 'baseline') && edit.baseline !== expected) {
        throw new Error(`The imported Graphitix baseline differs from Prism: ${edit.path}.`);
      }
    }
    const geometry = { x: locations?.x?.geometry, y: locations?.y?.geometry };
    const requestedLengths = new Map();
    const requestedGridAxes = new Map();
    const plan = (Array.isArray(edits) ? edits : []).map(edit => {
      const path = storedNumericPath(edit.path);
      const scale = options.component === 'survival' && survivalYUnitPath(path) ? 100 : 1;
      const scaled = value => scale !== 1 && value !== null && value !== undefined && value !== '' ? Number(value) * scale : value;
      return { ...edit, path, value: scaled(edit.value),
        ...(Object.prototype.hasOwnProperty.call(edit, 'baseline') ? { baseline: scaled(edit.baseline) } : {}) };
    });
    if (!plan.length) throw new Error('No Prism axis edits were requested.');
    const touched = new Set();
    let requestedThickness = null;
    const manualRangeAxes = new Set();
    let independentMajorInterval = null;
    let independentMinorCount = null;
    const prismYScale = reader.extractAxisScales(original)?.primaryY || null;
    const newYScale = prismYScale ? { enabled: prismYScale.type === 'log', base: prismYScale.base || 10 } : null;
    let changedYScale = false;
    const newXYScales = {
      x: sourceXYScales.x ? { enabled: sourceXYScales.x.type === 'log', base: sourceXYScales.x.base || 10 } : null,
      y: sourceXYScales.primaryY ? { enabled: sourceXYScales.primaryY.type === 'log', base: sourceXYScales.primaryY.base || 10 } : null
    };
    const changedXYScales = new Set();
    const rangeFieldEdits = { x: {}, y: {} };
    const notationEdits = new Map();
    const minorTickEdits = new Map();
    const requestedFontSizes = new Map();
    const requestedFontStyles = new Map();
    const labelEdits=new Map();
    function planLabelProperty(axis,property,baseline,value){
      for(const item of fontLocations[axis]?.labelStyles||[]){
        const run=item.effectiveRuns?.[0];
        const actual=property===9?run?.fontSize:property===2?run?.weightCode:run?.fontId;
        if(!run||run.script!=='normal'||!Number.isFinite(actual)
          ||Math.abs(actual-baseline)>(property===9?0.0005:0)){
          throw new Error('Prism split-axis custom label typography differs from its owned axis baseline.');
        }
        if(actual===value) continue;
        let entry=labelEdits.get(item.styleOffset);
        if(!entry){
          const record=original.records.find(record=>record.offset===item.styleOffset);
          const style=record&&reader.parseTextStyle(before,record);
          if(!style||style.runs.length!==1) throw new Error('Prism split-axis custom label style is not uniquely editable.');
          entry={record,style,axis,objectId:item.objectId,text:item.value,expected:{}};
          labelEdits.set(item.styleOffset,entry);
        }
        if(entry.axis!==axis) throw new Error('Prism custom tick text object is shared by multiple axes.');
        const properties=entry.style.runs[0].properties;
        if(property===9){properties.set(1,value);properties.set(9,value*1000);}
        else properties.set(property,value);
        entry.expected[property]=value;
      }
    }
    const sourceScaleForAxis = axis => component === 'box' && axis === 'y'
      ? prismYScale
      : sourceXYScales[axis === 'x' ? 'x' : 'primaryY'];
    const finalScaleForAxis = axis => component === 'box' && axis === 'y'
      ? newYScale
      : newXYScales[axis];
    const sourceDomainValue = (axis, field) => {
      const range = originalRanges?.[axis === 'x' ? 'x' : 'primaryY'];
      if(!range || !Number.isFinite(Number(range[field]))) return null;
      const sourceScale = sourceScaleForAxis(axis);
      return sourceScale?.type === 'log'
        ? prismLogValueToDomain(range[field], sourceScale.base)
        : Number(range[field]);
    };
    const scaleSemanticsChanged = axis => {
      const sourceScale = sourceScaleForAxis(axis);
      const finalScale = finalScaleForAxis(axis);
      if (!sourceScale || !finalScale) return false;
      const sourceEnabled = sourceScale.type === 'log';
      return sourceEnabled !== finalScale.enabled
        || (sourceEnabled && finalScale.enabled && Number(sourceScale.base || 10) !== Number(finalScale.base || 10));
    };
    const encodeFinalDomainValue = (axis, value) => {
      const finalScale = finalScaleForAxis(axis);
      if(finalScale?.enabled){
        return prismDomainValueToLog(value, finalScale.base);
      }
      return Number.isFinite(Number(value)) ? Number(value) : null;
    };
    const requestedXYScales = new Map();
    for (const edit of plan) {
      const match = /^\/payload\/config\/log(Base)?([XY])$/.exec(edit.path);
      if (!match) continue;
      const axis = match[2].toLowerCase();
      const sourceScale = sourceXYScales[axis === 'x' ? 'x' : 'primaryY'];
      const requested = requestedXYScales.get(axis) || (sourceScale
        ? { enabled: sourceScale.type === 'log', base: sourceScale.base || 10 }
        : null);
      if (!requested || !locations[axis].scale) throw new Error('Prism axis scale is not decoded.');
      if (match[1]) {
        const base = Number(edit.value);
        if (![2, 10].includes(base)) throw new Error('Prism axis log base is not decoded.');
        verifyBaseline(edit, String(sourceScale.base || 10));
        requested.base = base;
      } else {
        if (typeof edit.value !== 'boolean') throw new Error('Prism axis scale must be a boolean.');
        verifyBaseline(edit, sourceScale.type === 'log');
        requested.enabled = edit.value;
      }
      requestedXYScales.set(axis, requested);
    }
    for (const [axis, requested] of requestedXYScales) {
      const sourceScale = sourceXYScales[axis === 'x' ? 'x' : 'primaryY'];
      const sourceBase = sourceScale.base || 10;
      if (!requested.enabled && requested.base !== sourceBase) {
        throw new Error('Prism only stores a log base while its axis uses a logarithmic scale.');
      }
      newXYScales[axis] = requested;
      if (requested.enabled !== (sourceScale.type === 'log')
        || (requested.enabled && requested.base !== sourceBase)) changedXYScales.add(axis);
    }

    const axisVisibilityEdit = plan.find(edit => edit.path === '/payload/config/axisPresentation2d/axisVisibility');
    const scaleBarEdit = plan.find(edit => edit.path === SCALE_BAR_PATH);
    const scaleBarAxesEdit = plan.find(edit => edit.path === SCALE_BAR_AXES_PATH);
    const frameStyleEdit = plan.find(edit => edit.path === '/payload/config/axisPresentation2d/frameStyle');
    const showFrameEdit = plan.find(edit => edit.path === '/payload/config/showFrame');
    const offsetGapEdit = plan.find(edit => edit.path === OFFSET_GAP_PATH);
    const originalPresentation = reader.extractCartesianAxisPresentation(original);
    const axisHeader = cartesianHeader(original);
    const nativeFrameRecords = original.records.filter(record => record.type === 0x00A3
      && record.depth === 2 && record.size === 10);
    const frameCodes = { none: 0, offset: 0, plain: 1, mirrored: 2, inward: 2 };
    const finalVisibility = axisVisibilityEdit?.value ?? originalPresentation?.axisVisibility;
    const originalScaleBars = readCartesianScaleBars(original, axisHeader, originalPresentation, component);
    const finalScaleBars = scaleBarEdit ? scaleBarEdit.value : originalScaleBars?.enabled;
    const finalScaleBarAxes = scaleBarAxesEdit ? scaleBarAxesEdit.value ?? null
      : (finalScaleBars && finalVisibility === 'neither' ? originalScaleBars?.axes ?? null : null);
    let frameStyleWritten = false;
    const finalFrameStyle = frameStyleEdit?.value ?? (showFrameEdit
      ? (showFrameEdit.value && finalVisibility === 'both' ? 'plain' : 'none')
      : originalPresentation?.frameStyle);
    const sourceOffset = originalPresentation?.frameStyle === 'offset';
    const targetOffset = finalFrameStyle === 'offset';
    const offsetRelated = sourceOffset || targetOffset;
    let offsetGeometry = null;
    let requestedGap = 0;
    if (offsetRelated && finalVisibility !== 'both') {
      throw new Error('Prism offset axes with hidden axes are not certified.');
    }
    if (offsetGapEdit && !targetOffset) throw new Error('An axis gap requires offset axes.');
    if (offsetRelated && (frameStyleEdit || showFrameEdit || offsetGapEdit)) {
      // Numeric XY profiles only: categorical coordinate scales use a
      // different relationship. Do not infer their native inverse.
      offsetGeometry = reader.locateCartesianOffsetFields(original);
      if (!['line', 'scatter'].includes(component) || !offsetGeometry
        || originalPresentation?.axisVisibility !== 'both'
        || (sourceOffset ? offsetGeometry.gap <= 0 : offsetGeometry.gap !== 0)
        || !['x', 'primaryY', 'secondaryY'].every(axis => sourceXYScales[axis]?.type === 'linear')) {
        throw new Error('Prism offset geometry is unsupported for this axis profile.');
      }
      if (offsetGapEdit) {
        if (sourceOffset) verifyBaseline(offsetGapEdit, offsetGeometry.gapPx);
        else verifyEnumBaseline(offsetGapEdit, null);
        const encoded = api.encodeAxisLengthPixels(offsetGapEdit.value);
        if (!encoded || encoded.decodedPixels > 48
          || offsetGeometry.fields.some(field => encoded.storedUnits > field.length / 4)) {
          throw new Error('Prism offset gap is outside the verified geometry range.');
        }
        requestedGap = encoded.storedUnits;
      } else if (targetOffset) {
        if (!sourceOffset) throw new Error('Prism offset axes require an explicit resolved gap.');
        requestedGap = offsetGeometry.gap;
      }
    }
    // Offset transitions retain native nominal lengths. Changing the data
    // span/axis length together needs an effective-length layout contract.
    if (offsetRelated && plan.some(edit => /^\/layout\/svgBox\/dataset\/cartesianAxisLength[XY]$|^\/payload\/config\/(?:axis\/)?(?:prismAxisTargetPx\/[xy]|[xy](?:Min|Max))$|^\/payload\/config\/(?:log[XY]|logBase[XY]|logScale|logBase)$/.test(edit.path))) {
      throw new Error('Prism offset axis resizing or range changes require verified effective-length geometry.');
    }
    if (axisVisibilityEdit || scaleBarEdit || scaleBarAxesEdit) {
      if (!originalPresentation || !axisHeader || !Object.hasOwn(CARTESIAN_VISIBILITY_CODES, finalVisibility)
        || originalScaleBars === null || typeof finalScaleBars !== 'boolean'
        || (finalScaleBars && finalVisibility === 'both')
        || ((finalScaleBars || finalVisibility === 'neither')
          && (frameStyleEdit?.value ?? originalPresentation.frameStyle) !== 'none')) {
        throw new Error('Prism Cartesian axis visibility is not recognized for this graph.');
      }
      if ((scaleBarAxesEdit || finalScaleBarAxes !== null || originalScaleBars.axes !== null)
        && (options.sourceFormat !== 'prism' || !supportsIndependentScaleBars(original, component)
          || ![null, 'x', 'y'].includes(finalScaleBarAxes)
          || (finalScaleBarAxes !== null && (!finalScaleBars || finalVisibility !== 'neither')))) {
        throw new Error('Prism independent scale bars require a qualified continuous XY presentation.');
      }
      if (axisVisibilityEdit) verifyEnumBaseline(axisVisibilityEdit, originalPresentation.axisVisibility);
      if (scaleBarEdit) verifyEnumBaseline(scaleBarEdit, originalScaleBars.enabled);
      if (scaleBarAxesEdit) verifyEnumBaseline(scaleBarAxesEdit, originalScaleBars.axes);
      const offset = axisHeader.start + 29;
      const hiddenAxes = CARTESIAN_VISIBILITY_CODES[finalVisibility];
      const barBits = !finalScaleBars ? 0 : finalScaleBarAxes === 'x' ? 0x20
        : finalScaleBarAxes === 'y' ? 0x40 : hiddenAxes << 2;
      write({ offset, type: 'uint8' }, (original.bytes[offset] & ~0x78) | hiddenAxes | barBits);
    }
    if (frameStyleEdit || showFrameEdit) {
      const canWriteFrameMirror = originalPresentation?.axisVisibility === 'both'
        && axisHeader && nativeFrameRecords.length === 1;
      if (frameStyleEdit && (!canWriteFrameMirror || !Object.hasOwn(frameCodes, originalPresentation.frameStyle)
        || !Object.hasOwn(frameCodes, frameStyleEdit.value)
        || (finalVisibility !== 'both' && frameStyleEdit.value !== 'none'))) {
        throw new Error('Prism frame mode is unsupported for this axis presentation.');
      }
      if (frameStyleEdit) verifyEnumBaseline(frameStyleEdit, originalPresentation.frameStyle);
      if (showFrameEdit) {
        if (typeof showFrameEdit.value !== 'boolean') throw new Error('Frame visibility must be a boolean.');
        verifyEnumBaseline(showFrameEdit, reader.extractAxisFrameGrid(original)?.showFrame);
      }
      if (frameStyleEdit && showFrameEdit && showFrameEdit.value !== ['plain', 'mirrored', 'inward'].includes(frameStyleEdit.value)) {
        throw new Error('Prism frame-style and legacy visibility edits conflict.');
      }
      if (canWriteFrameMirror && (frameStyleEdit || showFrameEdit)) {
        const frameStyle = finalFrameStyle;
        if (showFrameEdit?.value === true && frameStyle === 'none') throw new Error('Prism frames require visible axes.');
        const code = frameCodes[frameStyle];
        write({ offset: axisHeader.start + 30, type: 'uint16' }, code);
        write({ offset: nativeFrameRecords[0].start + 8, type: 'uint16' }, code);
        write({ offset: axisHeader.start + 28, type: 'uint8' },
          (original.bytes[axisHeader.start + 28] & ~0x02) | (frameStyle === 'offset' ? 0x02 : 0));
        write({ offset: axisHeader.start + 47, type: 'uint8' },
          (original.bytes[axisHeader.start + 47] & ~0x08) | (frameStyle === 'inward' ? 0x08 : 0));
        frameStyleWritten = true;
      } else if (frameStyleEdit) {
        throw new Error('Prism frame mode does not have matching header and frame records.');
      }
    }

    for (const edit of plan) {
      const path = String(edit?.path || '');
      if (touched.has(path)) throw new Error('Duplicate Prism numeric edit.');
      touched.add(path);
      const raw = edit?.value;
      let match;
      if (path === '/payload/config/axisPresentation2d/axisVisibility'
        || path === '/payload/config/axisPresentation2d/frameStyle' || path === SCALE_BAR_PATH || path === SCALE_BAR_AXES_PATH
        || path === OFFSET_GAP_PATH) continue;
      const minorPath = Shared.prismCapabilities.parseMinorTickPath(path);
      if(minorPath){
        const {axis, field} = minorPath;
        const role = axis === 'x' ? 'x' : 'primaryY';
        if (edit.minorDensityAuthority === 'full') {
          const density = originalAxisSemantics?.[role]?.minorTickDensity;
          const components = axis === 'x' ? ['scatter', 'line'] : ['scatter', 'line', 'box'];
          if (field !== 'minorTickSubdivisions' || !components.includes(component) || (axis === 'x' && raw === 'auto')
            || !density || (axis === 'x' && density.mode === 'automatic')
            || minorTickEdits.has(axis)) throw new Error('Prism full-edge minor policy is not qualified.');
          const baseline = density.mode === 'automatic' ? 'auto' : density.subdivisions;
          verifyEnumBaseline(edit, baseline);
          if (density.mode === 'automatic' && compileIndependentMinorDensity(originalRanges[role],
            originalRanges[role].majorTickInterval, originalGeometry?.[axis]?.cssPixelsAt96Dpi) !== density.storedSubdivisions) {
            throw new Error('Prism stale automatic minor tick cache requires an independently qualified inverse.');
          }
          minorTickEdits.set(axis, { enabled: true, subdivisions: raw, spacing: 'equal', fullPolicy: true });
          continue;
        }
        const source = reader.extractAxisMinorTicks(original)?.[role];
        if(!source || minorTickEdits.get(axis)?.fullPolicy) throw new Error('Prism minor-tick baseline is not decoded.');
        const baseline = field === 'minorTicks' ? source.enabled
          : field === 'minorTickSubdivisions' ? source.subdivisions ?? null : source.spacing ?? null;
        verifyEnumBaseline(edit, baseline);
        const requested = minorTickEdits.get(axis) || {
          enabled:source.enabled, subdivisions:source.subdivisions, spacing:source.spacing
        };
        if(field === 'minorTicks') requested.enabled = raw;
        else if(field === 'minorTickSubdivisions') requested.subdivisions = raw;
        else requested.spacing = raw;
        minorTickEdits.set(axis, requested);
        continue;
      }
      if (path === '/payload/config/axis/strokeWidth') {
        const points = pointsForGraphitixPixels(raw);
        if (points == null) {
          const minimumPx = strokeWidthToCssPixels(MIN_AXIS_THICKNESS_POINTS);
          throw new Error(`Prism axis thickness must be at least ${minimumPx.toFixed(4)} px (${MIN_AXIS_THICKNESS_POINTS} pt).`);
        }
        if (!originalThickness) throw new Error('The source Prism axis thickness is not recognized.');
        verifyBaseline(edit, originalThickness.points === 0 ? 1 : strokeWidthToCssPixels(originalThickness.points), 0.002);
        const located = api.locateAxisThickness(before, options.component);
        const encoded = api.encodeAxisThickness(points);
        if (!located || !encoded) throw new Error('Prism axis thickness mirror records are not recognized.');
        const strokeLocations = [...located.records,...Object.values(sourceBars?.owners || {}).map(owner=>owner.strokeLocation)];
        for (const record of strokeLocations) {
          write({ offset: record.codeOffset, type: 'uint16' }, encoded.code);
          write({ offset: record.mirroredCodeOffset, type: 'uint16' }, encoded.mirroredCode);
          write({ offset: record.valueOffset, type: 'float32' }, encoded.storedValue);
        }
        for (const record of located.modeRecords) {
          write({ offset: record.offset, type: 'uint32' }, record.flags & ~encoded.automaticModeMask);
        }
        requestedThickness = points;
      } else if ((match = /^\/payload\/config\/axis\/prismAxisTargetPx\/(x|y)$/.exec(path))
        || (match = /^\/layout\/svgBox\/dataset\/cartesianAxisLength([XY])$/.exec(path))) {
        const layoutAxisLength = path.startsWith('/layout/');
        const axis = layoutAxisLength ? match[1].toLowerCase() : match[1];
        const encoded = api.encodeAxisLengthPixels(raw);
        if (!encoded) throw new Error('Prism axis length is outside its native numeric range.');
        if (!originalGeometry?.[axis] || locations[axis].geometry.value !== originalGeometry[axis].storedUnits) {
          throw new Error('Prism axis geometry baseline is inconsistent.');
        }
        if (!layoutAxisLength) verifyBaseline(edit, originalGeometry[axis].cssPixelsAt96Dpi, 0.001);
        if (axis === 'y' && locations.secondaryY?.geometry?.value !== locations.y.geometry.value) {
          throw new Error('Prism secondary Y-axis geometry is not paired with the primary Y-axis.');
        }
        if (requestedLengths.has(axis) && requestedLengths.get(axis) !== encoded.storedUnits) {
          throw new Error('Conflicting Prism axis length requests.');
        }
        requestedLengths.set(axis, encoded.storedUnits);
        write(geometry[axis], encoded.storedUnits);
        if (axis === 'y') write(locations.secondaryY.geometry, encoded.storedUnits);
      } else if ((match = /^\/payload\/config\/axis\/(tickInterval|tickStart|majorTickLength)(?:\/(x|y)|([XY]))$/.exec(path))) {
        const name = match[1];
        const axis = match[2] || match[3].toLowerCase();
        const records = locations[axis];
        if (name === 'majorTickLength') {
          const encoded = api.encodeAxisTickLengthPixels(raw);
          if (!encoded) throw new Error('Invalid Prism tick length.');
          // The field is discretized by the Prism format itself, not by a
          // Graphitix list of allowed reference values.
          if (encoded.code === 0 || !records?.tickLength) {
            throw new Error('Prism has no verified visible tick-length record for this value.');
          }
          verifyBaseline(edit, originalTickLengths?.[axis]?.lengthPx, 1e-7, !originalTickLengths?.[axis]);
          write(records.tickLength.code, encoded.code);
          write(records.tickLength.mirror, encoded.code);
          write(records.tickLength.stored, encoded.storedValue);
        } else {
          const value = api.encodeAxisRangeValue(raw);
          if (value === null || (name === 'tickInterval' && value <= 0)
            || !originalRanges?.[axis === 'x' ? 'x' : 'primaryY']) {
            throw new Error('Invalid Prism axis tick interval/start or baseline.');
          }
          const sourceRange = originalRanges[axis === 'x' ? 'x' : 'primaryY'];
          const baseline = name === 'tickInterval' ? sourceRange.majorTickInterval : sourceDomainValue(axis, 'tickStart');
          const independentSpacing = axis === 'y' && name === 'tickInterval' &&
            (automaticMajorSpacing || (records.range.settingsFlags?.value === 1
              && sourceRange.manual && sourceRange.tickStart === sourceRange.min
              && majorSpacing?.mode === 'explicit'));
          if(independentSpacing){
            // Qualified by independent native interval edits: both bounds
            // remain manual; only major-spacing authority becomes explicit.
            // The ordinary default anchor is the manual minimum. Admit only
            // zero-lattice-aligned minima where the native automatic origin
            // and that ordinary anchor yield the same ticks.
            const quotient = sourceRange.min / value;
            const divisions = (sourceRange.max - sourceRange.min) / value;
            if(!['line', 'scatter', 'box', 'survival'].includes(component)
              || ![0, 1].includes(records.range.settingsFlags?.value)
              || !Number.isSafeInteger(Math.round(quotient))
              || Math.abs(quotient - Math.round(quotient)) > 1e-10
              || divisions > 8190
              || (automaticMajorSpacing && edit.baseline !== null)){
              throw new Error('Prism automatic major tick spacing requires an independently qualified axis inverse.');
            }
            // Native automatic minor subdivisions depend on the effective
            // major lattice. Independent interval sweeps across XY/Column
            // frames confirm the bounded dense-lattice case: more than
            // three divisions keeps disabled automatic minors disabled.
            // Active automatic minors and sparse lattices need an ordinary
            // independent minor-count authority before they can be saved.
            const minor = reader.locateAxisMinorTickFields(original, 'primaryY');
            if (edit.minorDensityAuthority === 'automatic') {
              const density = originalYSemantics?.minorTickDensity;
              if (!minor || !['scatter', 'line', 'box'].includes(component)
                || density?.mode !== 'automatic' || sourceRange.tickStart !== sourceRange.min
                || compileIndependentMinorDensity(sourceRange, sourceRange.majorTickInterval, originalGeometry?.y?.cssPixelsAt96Dpi) !== density.storedSubdivisions) {
                throw new Error('Prism automatic minor tick subdivisions require an independently qualified axis inverse.');
              }
              independentMinorCount = compileIndependentMinorDensity(sourceRange, value, originalGeometry?.y?.cssPixelsAt96Dpi);
              if (![0, 4, 9].includes(independentMinorCount)) {
                throw new Error('Prism automatic minor tick density is not representable.');
              }
              write({ offset: minor.countOffset, type: 'uint16' }, independentMinorCount ? independentMinorCount + 1 : 0);
            } else if (!minor || ((minor.modeFlags & 1) !== 0 && (minor.decoded.enabled || divisions <= 3))) {
              throw new Error('Prism automatic minor tick subdivisions require an independently qualified axis inverse.');
            }
            if(!automaticMajorSpacing) verifyBaseline(edit, baseline);
            independentMajorInterval = value;
            write(records.range.interval, value);
            write(records.range.tickStart, sourceRange.min);
            write(records.range.settingsFlags, 1);
            continue;
          }
          verifyBaseline(edit, baseline, 1e-7, !sourceRange.manual || (axis === 'y' && automaticMajorSpacing));
          if(name === 'tickInterval'){
            write(records.range.interval, value);
          }else{
            rangeFieldEdits[axis].tickStart = { edit, value };
          }
          manualRangeAxes.add(axis);
        }
      } else if ((match = /^\/payload\/config\/fontStyles\/(xTick|yTick)\/(fontSize|fontWeight|fontStyle|fontFamily)$/.exec(path))) {
        const axis = match[1] === 'xTick' ? 'x' : 'y';
        if (match[2] === 'fontFamily') {
          const fonts = options.fontTable?.fonts;
          const current = originalFontReferences.find(item => item.axis === (axis === 'x' ? 'x' : 'primaryY'))?.fontId;
          const baseline = String(edit.baseline ?? '').trim();
          const requested = String(raw ?? '').trim();
          const currentMatches = Array.isArray(fonts) ? fonts.filter(font => font.id === current && font.usableFamilyName) : [];
          const requestedMatches = Array.isArray(fonts) ? fonts.filter(font => font.id > 0 && font.name === requested && font.usableFamilyName) : [];
          if (!fontLocations[axis]?.fontFamily || currentMatches.length !== 1
            || currentMatches[0].name !== baseline || requestedMatches.length !== 1) {
            throw new Error('Prism tick-label font family is unresolved or does not match its imported baseline.');
          }
          planLabelProperty(axis,0,current,requestedMatches[0].id);
          for (const field of fontLocations[axis].fontFamily) write(field,requestedMatches[0].id);
          continue;
        }
        if (match[2] === 'fontWeight') {
          if (!originalFonts?.[axis]) throw new Error('Prism tick-label weight record is not decoded.');
          const weight = Number(raw);
          const bold = raw === 'bold' || weight >= 600 ? true : (raw === 'normal' || weight <= 500 ? false : null);
          if (bold === null) throw new Error('Font weight must be bold or regular.');
          verifyBaseline(edit, originalFonts[axis].bold ? 700 : 400);
          const style = requestedFontStyles.get(axis) || { bold: originalFonts[axis].bold, italic: originalFonts[axis].italic };
          style.bold = bold;
          requestedFontStyles.set(axis, style);
          continue;
        }
        if (match[2] === 'fontStyle') {
          if (!originalFonts?.[axis]) throw new Error('Prism tick-label style record is not decoded.');
          const italic = /^italic$/i.test(String(raw).trim()) ? true
            : (/^(?:normal|roman)$/i.test(String(raw).trim()) ? false : null);
          if (italic === null) throw new Error('Tick-label font style must be normal or italic.');
          verifyEnumBaseline(edit, originalFonts[axis].italic ? 'italic' : 'normal');
          const style = requestedFontStyles.get(axis) || { bold: originalFonts[axis].bold, italic: originalFonts[axis].italic };
          style.italic = italic;
          requestedFontStyles.set(axis, style);
          continue;
        }
        const text = String(raw).trim();
        const parsed = /^(\d+(?:\.\d+)?)\s*(pt|px)$/i.exec(text);
        const points = parsed ? Number(parsed[1]) * (parsed[2].toLowerCase() === 'px' ? 0.75 : 1) : Number(raw);
        if (api.encodeAxisFontSizePoints(points) == null || !originalFonts?.[axis]) {
          throw new Error('Prism tick-font size must be a whole number of points (1–128).');
        }
        if (!fontLocations[axis]?.fontSizeSetting) {
          throw new Error('Prism tick-label font-size authority is not verified for this graph.');
        }
        verifyBaseline(edit, originalFonts[axis].fontSizePt);
        planLabelProperty(axis,9,originalFonts[axis].fontSizePt,points);
        for (const field of [...fontLocations[axis].fontSize,...fontLocations[axis].fontSizeSetting]) write(field,points);
        requestedFontSizes.set(axis, points);
      } else if ((match = /^\/payload\/config\/axis\/notation\/(x|y)$/.exec(path))) {
        const axis = match[1];
        const sourceNotation = reader.extractAxisNumberFormats(original)?.[axis === 'x' ? 'x' : 'primaryY']?.notation;
        if (!sourceNotation) throw new Error('Prism axis notation record is not decoded.');
        const value = String(raw).toLowerCase();
        // Native numbering codes are separate from the axis scale.
        // Unknown and automatic encodings remain unsupported.
        const codes = { decimal: 0, scientific: 1, power10: 2, logarithm: 3 };
        if (!(value in codes)) throw new Error('Unsupported Prism axis number notation.');
        notationEdits.set(axis, { value, code: codes[value] });
      } else if (path === '/payload/config/showFrame') {
        if (frameStyleWritten) continue;
        if (reader.extractAxisFrameGrid(original)?.showFrame == null || !locations.frame)
          throw new Error('Prism frame-visibility record is not decoded.');
        if (typeof raw !== 'boolean') throw new Error('Frame visibility must be a boolean.');
        write(locations.frame, raw ? 1 : 0);
      } else if ((match = /^\/payload\/config\/axis\/gridAxes\/(x|y)$/.exec(path))) {
        const axis = match[1];
        const grid = reader.extractAxisFrameGrid(original)?.gridAxes;
        if (!['line', 'scatter'].includes(component) || typeof grid?.[axis] !== 'boolean'
          || !locations?.grid?.[axis] || typeof raw !== 'boolean'
          || plan.some(item => item.path === '/payload/config/showGrid')) {
          throw new Error('Prism XY grid requires an independently verified axis visibility edit.');
        }
        verifyEnumBaseline(edit, grid[axis]);
        write(locations.grid[axis], raw ? 1 : 0);
        requestedGridAxes.set(axis, raw);
      } else if (path === '/payload/config/showGrid') {
        const grid = reader.extractAxisFrameGrid(original)?.gridAxes;
        if (!grid || !locations.grid?.y) throw new Error('Prism grid-visibility records are not decoded.');
        // Box displays only horizontal (Y-axis) grid lines. Line, Scatter
        // and Survival use one toggle for both axes. Preserve that component
        // distinction rather than changing hidden Prism axis settings.
        if (typeof raw !== 'boolean') throw new Error('Grid visibility must be a boolean.');
        const component = String(options.component || 'box');
        if (!['box', 'line', 'scatter', 'survival'].includes(component)) {
          throw new Error('Grid behavior is undefined for this graph component.');
        }
        if (component !== 'box') {
          if (!locations.grid.x || grid.x !== grid.y) {
            throw new Error('Prism asymmetric grid cannot be controlled by a combined Graphitix toggle.');
          }
          write(locations.grid.x, raw ? 1 : 0);
        }
        write(locations.grid.y, raw ? 1 : 0);
      } else if (/^\/payload\/config\/log(?:[XY]|Base[XY])$/.test(path)) {
        continue;
      } else if (path === '/payload/config/logScale' || path === '/payload/config/logBase') {
        if (!newYScale || !locations.y.scale) throw new Error('Prism Y-axis scale record is not decoded.');
        if (path.endsWith('/logScale')) {
          if (typeof raw !== 'boolean') throw new Error('Prism log-scale flag must be a boolean.');
          newYScale.enabled = raw;
        } else {
          const base = Number(raw);
          if (base !== 2 && base !== 10) throw new Error('Prism log base must be 2 or 10.');
          newYScale.base = base;
        }
        changedYScale = true;
      } else if ((match = /^\/payload\/config\/(?:axis\/)?([xy])(Min|Max)$/.exec(path))) {
        const axis = match[1], field = match[2].toLowerCase();
        const value = api.encodeAxisRangeValue(raw);
        if (value === null || !originalRanges?.[axis === 'x' ? 'x' : 'primaryY']) {
          throw new Error('Invalid Prism axis limit or baseline.');
        }
        const sourceRange = originalRanges[axis === 'x' ? 'x' : 'primaryY'];
        verifyBaseline(edit, sourceDomainValue(axis, field), 1e-7, !sourceRange.manual);
        rangeFieldEdits[axis][field] = { edit, value };
        manualRangeAxes.add(axis);
      } else {
        throw new Error(`Prism does not yet have a verified writer for ${path}.`);
      }
    }
    for (const [axis, { value, code }] of notationEdits) {
      const finalScale = finalScaleForAxis(axis);
      if (value === 'power10' && finalScale?.enabled !== false) {
        throw new Error('Power-of-ten numbering requires a linear native axis.');
      }
      if (value === 'logarithm' && finalScale?.enabled !== true) {
        throw new Error('Logarithm numbering requires a logarithmic native axis.');
      }
      write(locations[axis].numberFormat, code);
    }
    // The historical inverse activates both bounds, the major interval and
    // the tick origin together. It cannot safely encode a change to this
    // independently automatic spacing profile. Keep unrelated writers and
    // explicitly certified legacy profiles unchanged pending native S5.
    if((automaticMajorSpacing || independentMajorInterval !== null)
      && (manualRangeAxes.has('y') || scaleSemanticsChanged('y')
        || (independentMinorCount !== null && (minorTickEdits.has('y') || notationEdits.has('y'))))){
      throw new Error('Prism automatic major tick spacing requires an independently qualified axis inverse.');
    }
    const axesToEncodeRanges = new Set([
      ...Object.keys(rangeFieldEdits).filter(axis => Object.keys(rangeFieldEdits[axis]).length),
      ...changedXYScales,
      ...(changedYScale && component === 'box' ? ['y'] : [])
    ]);
    for (const axis of axesToEncodeRanges) {
      const sourceRange = originalRanges?.[axis === 'x' ? 'x' : 'primaryY'];
      if(!sourceRange || !locations[axis]?.range) throw new Error('Prism axis range records are not decoded.');
      // Re-encode bounds only when the scale's meaning changes. Rewriting
      // already-logarithmic float32 exponents via domain values introduces
      // rounding drift and makes a no-op readback non-idempotent.
      const scaleChanged = scaleSemanticsChanged(axis);
      // An ordinary origin edit must not implicitly activate native bounds
      // and spacing. Retain the existing compound scale-conversion path.
      if(rangeFieldEdits[axis].tickStart && !scaleChanged){
        throw new Error('Prism independent tick origin requires an independently qualified axis inverse.');
      }
      // Prism recomputes automatic bounds when opening a graph. Graphitix
      // also uses the saved bounds as a display hint, so those bounds must
      // use the same coordinates as the newly written scale.
      let autoLogMinimum = null;
      if (scaleChanged && !sourceRange.manual && finalScaleForAxis(axis)?.enabled) {
        const upper = encodeFinalDomainValue(axis, sourceDomainValue(axis, 'max'));
        if (upper != null) autoLogMinimum = Math.min(0, Math.ceil(upper) - 1);
        if (!plan.some(({ path }) => path === `/payload/config/axis/tickInterval/${axis}`
          || path === `/payload/config/axis/tickInterval${axis.toUpperCase()}`)) {
          write(locations[axis].range.interval, 1);
        }
      }
      for (const field of ['min', 'max', 'tickStart']) {
        const request = rangeFieldEdits[axis][field];
        const domainValue = request?.value ?? (scaleChanged ? sourceDomainValue(axis, field) : null);
        if(domainValue == null) continue;
        let encoded = encodeFinalDomainValue(axis, domainValue);
        if (encoded == null && !request && !sourceRange.manual) {
          if (field === 'max' || autoLogMinimum == null) continue;
          encoded = autoLogMinimum;
        }
        if(encoded == null) throw new Error('Prism logarithmic range value must be positive and representable.');
        write(locations[axis].range[field], encoded);
      }
    }
    for (const axis of manualRangeAxes) {
      write(locations[axis].range.mode, locations[axis].range.mode.value | 12);
      const range = locations[axis].range;
      if (!range.settingsMode || !range.settingsFlags) throw new Error('Prism automatic-range settings are not located.');
      write(range.settingsMode, range.settingsMode.value | 12);
      write(range.settingsFlags, range.settingsFlags.value | 9);
    }
    for (const [axis, style] of requestedFontStyles) {
      const fields = fontLocations[axis]?.fontWeight;
      if (!fields) throw new Error('Prism tick-label emphasis is not uniform across the active native segments.');
      const bits=Number(style.bold)|(Number(style.italic)<<1);
      const sourceBits=Number(originalFonts[axis].bold)|(Number(originalFonts[axis].italic)<<1);
      planLabelProperty(axis,2,sourceBits,bits);
      for (const field of fields) write(field,bits);
    }
    // Paired Prism saves show both polarities for this flag. Preserve the
    // source profile's polarity when changing scale; the mirrored base codes
    // are the independently decoded scale identity.
    const scaleFlagFor = (axis, scaleCode) => {
      const source = sourceScaleForAxis(axis);
      const field = locations[axis]?.scale?.enabled;
      const flag = field ? before[field.offset] : -1;
      if (!source || ![0, 1].includes(flag)) throw new Error('Prism scale flag is not recognized.');
      const inverted = flag !== (source.type === 'log' ? 1 : 0);
      return (scaleCode ? 1 : 0) ^ Number(inverted);
    };
    if (changedYScale) {
      const scaleCode = newYScale.enabled ? (newYScale.base === 10 ? 1 : 2) : 0;
      write(locations.y.scale.enabled, scaleFlagFor('y', scaleCode));
      write(locations.y.scale.code, scaleCode);
      write(locations.y.scale.mirror, scaleCode);
    }
    for (const axis of changedXYScales) {
      const scale = newXYScales[axis];
      const scaleCode = scale.enabled ? (scale.base === 2 ? 2 : 1) : 0;
      write(locations[axis].scale.enabled, scaleFlagFor(axis, scaleCode));
      write(locations[axis].scale.code, scaleCode);
      write(locations[axis].scale.mirror, scaleCode);
    }
    if (offsetGeometry) {
      for (const field of offsetGeometry.fields) {
        write({ offset: field.gapOffset, type: 'uint16' }, requestedGap);
        write({ offset: field.scaleOffset, type: 'float64' }, field.span / (field.length - requestedGap));
      }
    }
    // A native axis has one coupled interval-count/spacing setting. The
    // number of interior marks is one less than the native interval count.
    // Write only the admitted numeric segment, preserving every other bit.
    for(const [axis, requested] of minorTickEdits){
      if(typeof requested.enabled !== 'boolean') throw new Error('Invalid Prism minor-tick visibility.');
      const role = axis === 'x' ? 'x' : 'primaryY';
      const native = reader.locateAxisMinorTickFields(original, role);
      if(!native) throw new Error('Prism numeric minor-tick segment is not writable.');
      if (requested.fullPolicy) {
        if (manualRangeAxes.has(axis) || (axis === 'y' && independentMajorInterval !== null)
          || scaleSemanticsChanged(axis) || notationEdits.has(axis)) {
          throw new Error('Prism full-edge minor policy cannot compose with an unqualified axis lattice change.');
        }
        const automatic = requested.subdivisions === 'auto';
        const count = automatic ? compileIndependentMinorDensity(originalRanges[role], originalRanges[role].majorTickInterval, originalGeometry?.[axis]?.cssPixelsAt96Dpi)
          : requested.subdivisions;
        if (automatic ? ![0, 4, 9].includes(count) : !reader.isFullMinorTickCount(count)) {
          throw new Error('Prism minor ticks require a representable count and spacing.');
        }
        const mode = view.getUint32(native.modeOffset, true);
        write({ offset: native.modeOffset, type: 'uint32' }, automatic ? mode | 1 : mode & ~1);
        write({ offset: native.countOffset, type: 'uint16' }, count ? count + 1 : 0);
        requested.expectedDensity = automatic
          ? { mode: 'automatic', spacing: 'equal', extent: 'full', storedSubdivisions: count }
          : { mode: 'explicit', spacing: 'equal', extent: 'full', subdivisions: count };
        continue;
      }
      if(requested.enabled && (!Number.isInteger(requested.subdivisions) || requested.subdivisions < 1
        || requested.subdivisions > 12 || !['equal','logarithmic'].includes(requested.spacing))){
        throw new Error('Prism minor ticks require a representable count and spacing.');
      }
      const flags = (native.flags & ~0x20) | (requested.enabled && requested.spacing === 'logarithmic' ? 0x20 : 0);
      // The segment count is overridden by the native automatic setting.
      // Read the candidate mode word to preserve any simultaneous thickness edit.
      write({offset:native.modeOffset, type:'uint32'}, view.getUint32(native.modeOffset, true) & ~1);
      write({offset:native.flagOffset, type:'uint16'}, flags);
      write({offset:native.countOffset, type:'uint16'}, requested.enabled ? requested.subdivisions + 1 : 0);
    }
    // The compact and expanded frame rectangles are saved projection
    // geometry, not independent user settings. Native Prism renders from
    // axis length but does not refresh these rectangles on Save As.
    // Preserve the frame's start and insets; advance its far edges by
    // the same native-unit delta as the axis.
    let expectedFrame = null;
    const sourceFrame = requestedLengths.size ? reader.locateCartesianFrameResize(original) : null;
    if (sourceFrame) {
      const units = ['x','y'].map((axis,index) => requestedLengths.get(axis) ?? sourceFrame.units[index]);
      const deltas = units.map((value,index) => value - sourceFrame.units[index]);
      expectedFrame = resizedFrameRectangles(sourceFrame, units);
      for (const coordinate of sourceFrame.coordinates) {
        if (coordinate.edge !== 'end' || deltas[coordinate.axis] === 0) continue;
        for (const field of coordinate.fields) write(field, coordinate.value + deltas[coordinate.axis]);
      }
      if(sourceBars && deltas[1] !== 0){
        // Both the native bottom origin and the automatic corner advance
        // with the Y far edge. Preserve physical offsets and stale length
        // caches; the rendered lengths still belong to the axis intervals.
        const base = [sourceBars.base[0],sourceBars.base[1]+deltas[1]];
        for(const owner of Object.values(sourceBars.owners)){
          const target = [owner.anchor[0],owner.anchor[1]+deltas[1]];
          for(const [field,value] of planScaleBarOwnerPlacement(reader,owner,target,base,owner.manual)) write(field,value);
        }
      }
    }
    // Assert the requested settings survive an independent decode of the
    // candidate record layout; source-preservation is checked by the caller.
    const parsed = reader.parseOuter(after);
    const decoded = reader.locateAxisNumericFields(parsed);
    if(sourceBars){
      const finalBars = resolveNativeFieldContract(parsed,SCALE_BAR_PLACEMENT_PATH,reader,options)?.native;
      if(!finalBars || !sameNativeValue(finalBars.manualBars,sourceBars.manualBars)){
        throw new Error('Prism axis edits failed coherent scale-bar geometry readback.');
      }
    }
    for (const [axis, units] of requestedLengths) {
      const role = axis === 'x' ? 'x' : 'primaryY';
      if (units !== originalGeometry?.[axis]?.storedUnits
        && (originalAxisSemantics?.[role]?.minorTickDensity?.mode === 'automatic'
          || minorTickEdits.get(axis)?.subdivisions === 'auto')) {
        // The calibrated hidden-axis profile has independent automatic
        // density authority. Admit a resize only if both lattices compile
        // to the very same stored count, leaving the automatic mode and
        // its cache untouched. Other profiles retain the existing gate.
        const density = originalAxisSemantics?.[role]?.minorTickDensity;
        const finalDensity = reader.extractAxisSemantics(parsed)?.[role]?.minorTickDensity;
        const finalRange = reader.extractAxisRanges(parsed)?.[role];
        if(!sourceBars || minorTickEdits.has(axis) || density?.mode !== 'automatic'
          || !sameNativeValue(density,finalDensity) || !finalRange
          || compileIndependentMinorDensity(originalRanges[role],originalRanges[role].majorTickInterval,
            originalGeometry[axis].cssPixelsAt96Dpi) !== density.storedSubdivisions
          || compileIndependentMinorDensity(finalRange,finalRange.majorTickInterval,
            reader.extractAxisGeometry(parsed)?.[axis]?.cssPixelsAt96Dpi) !== density.storedSubdivisions){
          throw new Error('Prism automatic minor tick density requires a qualified final-geometry transaction.');
        }
      }
    }
    const decodedXYScales = reader.extractAxisScales(parsed) || {};
    const finalAxisSemantics = (independentMajorInterval !== null || minorTickEdits.size || requestedThickness != null)
      ? reader.extractAxisSemantics(parsed) : null;
    if(independentMajorInterval !== null){
      const actual = finalAxisSemantics?.primaryY;
      const range = reader.extractAxisRanges(parsed)?.primaryY;
      if(actual?.majorTickSpacing?.mode !== 'explicit'
        || range?.majorTickInterval !== independentMajorInterval
        || range.min !== originalRanges.primaryY.min || range.max !== originalRanges.primaryY.max
        || range.tickStart !== originalRanges.primaryY.min){
        throw new Error('Prism independent major spacing failed semantic readback.');
      }
      if (independentMinorCount !== null && !sameNativeValue(actual.minorTickDensity, {
        ...originalYSemantics.minorTickDensity, storedSubdivisions: independentMinorCount
      })) {
        throw new Error('Prism dependent automatic minor density failed semantic readback.');
      }
    }
    if (!parsed || (!independentlyLocated && (!decoded || !reader.extractAxisRanges(parsed) || !reader.extractAxisGeometry(parsed)))) {
      throw new Error('Prism numeric settings failed structural readback.');
    }
    if (requestedGridAxes.size) {
      const grid = reader.extractAxisFrameGrid(parsed)?.gridAxes;
      for (const [axis, expected] of requestedGridAxes) {
        if (grid?.[axis] !== expected) throw new Error('Prism XY grid visibility failed semantic readback.');
      }
    }
    const finalGeometry = reader.extractAxisGeometry(parsed);
    for (const [axis, units] of requestedLengths) {
      if (finalGeometry?.[axis === 'x' ? 'x' : 'y']?.storedUnits !== units) {
        throw new Error('Prism axis length failed semantic readback: ' + axis);
      }
    }
    if (expectedFrame && !sameNativeValue(reader.locateCartesianFrameResize(parsed)?.rectTuple, expectedFrame)) {
      throw new Error('Prism frame resize failed coherent geometry readback.');
    }
    for(const [axis, expected] of minorTickEdits){
      const role = axis === 'x' ? 'x' : 'primaryY';
      if (expected.fullPolicy) {
        if (!sameNativeValue(finalAxisSemantics?.[role]?.minorTickDensity, expected.expectedDensity)) {
          throw new Error('Prism full-edge minor policy failed semantic readback.');
        }
        continue;
      }
      const density = finalAxisSemantics?.[role]?.minorTickDensity;
      if (density?.mode === 'explicit' && density.storedSubdivisions !== undefined) {
        throw new Error('Prism minor tick count is not visually representable in this native profile.');
      }
      const actual = reader.extractAxisMinorTicks(parsed)?.[role];
      const mode = reader.locateAxisMinorTickFields(parsed, role);
      if(!mode || (mode.modeFlags & 1) !== 0 || actual?.enabled !== expected.enabled || (expected.enabled &&
        (actual.subdivisions !== expected.subdivisions || actual.spacing !== expected.spacing))){
        throw new Error('Prism minor-tick settings failed semantic readback.');
      }
    }
    if (axisVisibilityEdit || frameStyleEdit || scaleBarEdit || scaleBarAxesEdit) {
      const presentation = reader.extractCartesianAxisPresentation(parsed);
      const barsChanged = axisVisibilityEdit || scaleBarEdit || scaleBarAxesEdit;
      const bars = barsChanged ? readCartesianScaleBars(parsed, cartesianHeader(parsed), presentation, component) : null;
      if (presentation?.axisVisibility !== finalVisibility
        || (frameStyleEdit && presentation.frameStyle !== frameStyleEdit.value)
        || (barsChanged && (bars?.enabled !== finalScaleBars || bars?.axes !== finalScaleBarAxes))) {
        throw new Error('Prism Cartesian axis presentation failed semantic readback.');
      }
    }
    if (offsetGeometry && reader.locateCartesianOffsetFields(parsed)?.gap !== requestedGap) {
      throw new Error('Prism offset geometry failed semantic readback.');
    }
    if (requestedFontSizes.size) {
      const styles = reader.extractAxisTextStyles(parsed);
      for (const [axis, expected] of requestedFontSizes) {
        const fields = reader.locateAxisTextStyleFields(parsed,axis);
        if (styles?.[axis]?.fontSizePt !== expected || !fields?.fontSizeSetting
          || [...fields.fontSize,...fields.fontSizeSetting].some(field=>field.value!==expected)) {
          throw new Error(`Prism ${axis.toUpperCase()} tick-font size failed semantic readback.`);
        }
      }
    }
    if (requestedFontStyles.size) {
      const styles = reader.extractAxisTextStyles(parsed);
      for (const [axis, expected] of requestedFontStyles) {
        const fields = reader.locateAxisTextStyleFields(parsed,axis)?.fontWeight;
        if (styles?.[axis]?.bold !== expected.bold || styles?.[axis]?.italic !== expected.italic
          || !fields || fields.some(field=>field.value!==(Number(expected.bold)|(Number(expected.italic)<<1)))) {
          throw new Error(`Prism ${axis.toUpperCase()} tick-font style failed semantic readback.`);
        }
      }
    }
    const afterFonts = reader.extractAxisFontReferences(parsed, options.fontTable?.fonts || []);
    for (const edit of plan) {
      const familyMatch = /^\/payload\/config\/fontStyles\/(xTick|yTick)\/fontFamily$/.exec(String(edit?.path || ''));
      if (!familyMatch) continue;
      const axis = familyMatch[1] === 'xTick' ? 'x' : 'y';
      const fontId = afterFonts.find(item => item.axis === (axis === 'x' ? 'x' : 'primaryY'))?.fontId;
      const matches = options.fontTable?.fonts?.filter(font => font.id === fontId && font.usableFamilyName) || [];
      const fields = reader.locateAxisTextStyleFields(parsed,axis)?.fontFamily;
      if (matches.length !== 1 || matches[0].name !== String(edit.value ?? '').trim()
        || !fields || fields.some(field=>field.value!==fontId)) {
        throw new Error('Prism tick-label font family failed binary readback.');
      }
    }
    for (const axis of changedXYScales) {
      const expected = newXYScales[axis];
      const actual = decodedXYScales[axis === 'x' ? 'x' : 'primaryY'];
      if (!actual || (expected.enabled && (actual.type !== 'log' || actual.base !== expected.base))
        || (!expected.enabled && actual.type !== 'linear')) {
        throw new Error(`Prism ${axis.toUpperCase()} log scale failed semantic readback (expected ${expected.enabled ? `base-${expected.base}` : 'linear'}, read ${actual ? `${actual.type}${actual.base ? ` base-${actual.base}` : ''}` : 'unknown'}, raw ${after[locations[axis].scale.enabled.offset]}/${view.getUint16(locations[axis].scale.code.offset, true)}/${view.getUint16(locations[axis].scale.mirror.offset, true)}).`);
      }
    }
    for (const [offset, expected] of expectedBytes) {
      if (after[offset] !== expected) {
        throw new Error('Prism numeric setting failed binary readback.');
      }
    }
    if (requestedThickness != null) {
      const value = reader.extractAxisThickness(parsed);
      const mode = reader.locateAxisThicknessModeRecords(parsed);
      if (!value || Math.abs(value.points - requestedThickness) > 0.0001
        || mode?.some(item => item.flags & 2)) {
        throw new Error('Prism axis thickness failed readback.');
      }
      // Independent width edits must preserve automatic minor authority and
      // its effective count, including when combined with other appearance
      // edits. Intentional minor/lattice edits have their own field contract.
      for (const [axis, role] of [['x', 'x'], ['y', 'primaryY']]) {
        const baseline = originalAxisSemantics?.[role]?.minorTickDensity;
        const changed = minorTickEdits.has(axis) || manualRangeAxes.has(axis) || notationEdits.has(axis)
          || changedXYScales.has(axis) || (axis === 'y' && (changedYScale || independentMinorCount !== null));
        if (baseline && !changed && !sameNativeValue(finalAxisSemantics?.[role]?.minorTickDensity, baseline)) {
          throw new Error('Prism axis thickness changed minor tick authority.');
        }
      }
    }
    return {after,ranges,points:reader.extractAxisThickness(parsed)?.points??null,
      labelEdits:[...labelEdits.values()]};
  }

  function finishAxisNumericPatch(patch){
    const {labelEdits=[],nativeSpans=[],...result}=patch;
    if(!labelEdits.length&&!nativeSpans.length) return result;
    const reader=Shared.prismBinary;
    const spans=[...nativeSpans,...labelEdits.map(({record,style})=>({
      offset:record.offset,beforeLength:record.size+6,
      replacement:encodeNativeRecord(record.type,reader.serializeTextStyle(style))
    }))];
    const replacement=applyNativeSpans(result.after,spans);
    const parsed=reader.parseOuter(replacement.after);
    if(!parsed) throw new Error('Prism geometry replacement failed structural readback.');
    const labels=reader.extractTexts(parsed).texts;
    for(const entry of labelEdits){
      const matches=labels.filter(item=>item.objectId===entry.objectId&&item.role==='');
      const item=matches[0],run=item?.effectiveRuns?.[0];
      if(matches.length!==1||item.value!==entry.text||item.activeTextRunCount!==1
        ||!run||Object.entries(entry.expected).some(([property,value])=>
          (property==='9'?run.fontSize:property==='2'?run.weightCode:run.fontId)!==value)){
        throw new Error('Prism split-axis label replacement failed semantic readback.');
      }
    }
    return {...result,after:replacement.after,ranges:[...result.ranges,...replacement.ranges]};
  }

  api.patchAxisNumericFields=function(binary,edits,options={}){
    return finishAxisNumericPatch(planAxisNumericFields(binary,edits,options));
  };

  // Field contracts own native location, semantic inversion and validation.
  // The compiler is independent of graph component and never bypasses the
  // outer saveback transaction, owner fingerprint or range checks.
  function sameNativeValue(left, right) {
    if (Object.is(left, right)) return true;
    if (!left || !right || typeof left !== 'object' || typeof right !== 'object'
      || Array.isArray(left) !== Array.isArray(right)) return false;
    const keys = Object.keys(left);
    return keys.length === Object.keys(right).length
      && keys.every(key => Object.hasOwn(right,key) && sameNativeValue(left[key],right[key]));
  }

  function scaleBarAnchorUnits(bar, native) {
    if(bar === undefined) return native.base.slice();
    if(!bar || Object.keys(bar).length!==1 || !bar.anchor
      || Object.keys(bar.anchor).length!==2 || !Number.isFinite(bar.anchor.xPx) || !Number.isFinite(bar.anchor.yPx)) {
      throw new Error('Prism scale-bar lengths are owned by the major intervals; only independent anchors are representable.');
    }
    const units=[bar.anchor.xPx/0.16,bar.anchor.yPx/0.16];
    if(units.some(value=>Math.abs(value-Math.round(value))>1e-6)) {
      throw new Error('Prism scale-bar anchors require native 0.16 px increments.');
    }
    return units.map((value,i)=>native.origin[i]+Math.round(value));
  }

  const SCALE_BAR_PLACEMENT_PATH = '/payload/config/axisPresentation2d/scaleBars/bars';

  function planScaleBarOwnerPlacement(reader,owner,target,base,manual){
    const writes=[];
    const field=(record,offset,type,value)=>writes.push([reader.nativeScalarField(record,offset,type),value]);
    const shift=target.map((value,i)=>value-owner.anchor[i]);
    const translation=target.map((value,i)=>value-base[i]);
    const rectangles=owner.object.rectTuple.flat().map((value,i)=>value+shift[i%2]);
    if(rectangles.some(value=>!Number.isInteger(value)||value<-32768||value>32767)){
      throw new Error('Prism scale-bar placement exceeds its native coordinate range.');
    }
    rectangles.forEach((value,i)=>{
      field(owner.parent,2+i*2,'int16',value);
      field(owner.layout,162+i*4,'int32',value);
    });
    const rect=rectangles.slice(8);
    for(const [index,vertex] of owner.vertices.entries()){
      field(vertex,4,'int32',rect[index*2]);
      field(vertex,8,'int32',rect[index*2+1]);
    }
    for(const offset of owner.offsets){
      translation.forEach((value,i)=>field(owner.layout,offset+i*4,'int32',value));
    }
    // A manual corner cache may predate the current major interval.
    // Translate it without replacing its independent cached extent.
    const [x0,y0,x1,y1]=rect;
    const corners=!manual?Array(8).fill(0):owner.manual
      ? owner.corners.map((value,i)=>value+shift[i%2])
      : [x0,y0,x1,y0,x1,y1,x0,y1];
    corners.forEach((value,i)=>field(owner.layout,72+i*4,'int32',value));
    return writes;
  }

  // The implicit-to-explicit transition is a drawing collection operation,
  // not a pair of free line insertions. Construct the independently observed
  // record schema with source-owned stroke and authoritative axis intervals.
  function planExplicitScaleBars(native, requested) {
    const {outer,tree,reader}=native;
    const axes=reader.extractAxisRanges(outer);
    const strokes=native.spines.map(spine=>outer.nodes.get(spine.recordOffset)?.children.filter(record=>record.type===0x23&&record.size===26));
    if(!axes || strokes.some(records=>records?.length!==1)) throw new Error('Prism scale-bar source stroke or intervals are unavailable.');
    const strokeBytes=strokes.map(([record])=>outer.bytes.slice(record.start,record.start+record.size));
    if(!strokeBytes[0].every((value,i)=>value===strokeBytes[1][i]) || strokeBytes[0][12]!==0
      || [4,5,6].some(i=>strokeBytes[0][i]!==0)) throw new Error('Prism scale-bar creation requires the verified shared black spine stroke.');
    const payload=(size,fill)=>{const bytes=new Uint8Array(size);fill(new DataView(bytes.buffer),bytes);return bytes;};
    const close=type=>payload(2,data=>data.setUint16(0,type,true));
    const record=(type,size,fill)=>encodeNativeRecord(type,payload(size,fill));
    const parts=[], writes=[], propertyRows=[];
    const field=(owner,offset,type,value)=>writes.push([reader.nativeScalarField(owner,offset,type),value]);
    for(const [index,axis] of ['x','y'].entries()){
      const range=axes[index?'primaryY':'x'];
      const extent=Math.floor(native.frame.units[index]*range.majorTickInterval/(range.max-range.min));
      if(!Number.isSafeInteger(extent)||extent<1) throw new Error('Prism scale-bar interval extent is not representable.');
      const manual=Object.hasOwn(requested,axis);
      const anchor=scaleBarAnchorUnits(requested[axis],native);
      const delta=anchor.map((value,i)=>value-native.base[i]);
      const rect=index?[anchor[0],anchor[1]-extent,anchor[0],anchor[1]]:[anchor[0],anchor[1],anchor[0]+extent,anchor[1]];
      const rectangles=[...rect.map((value,i)=>value+(i<2?-72:72)),...rect,...rect];
      if(rectangles.some(value=>!Number.isInteger(value)||value<-32768||value>32767)) throw new Error('Prism scale-bar placement exceeds its native coordinate range.');
      const flags=index?0x2000:0x1000;
      const [x0,y0,x1,y1]=rect;
      const corners=manual?[x0,y0,x1,y0,x1,y1,x0,y1]:Array(8).fill(0);
      parts.push(record(0x8020,30,data=>{
        data.setUint16(0,3,true);rectangles.forEach((value,i)=>data.setInt16(2+i*2,value,true));
        data.setUint16(26,index*2,true);data.setUint16(28,flags,true);
      }),record(0x84,2,()=>{}),record(0xDB,210,(data,bytes)=>{
        data.setUint32(0,11,true);data.setUint32(4,index,true);data.setUint32(12,0xffffffff,true);
        for(const offset of [16,20,24,28,32])data.setUint32(offset,1,true);
        data.setUint16(36,flags,true);
        for(const offset of [40,48,56,64,104,112,120,128])delta.forEach((value,i)=>data.setInt32(offset+i*4,value,true));
        corners.forEach((value,i)=>data.setInt32(72+i*4,value,true));
        bytes.fill(255,138,146);bytes.fill(255,158,162);
        rectangles.forEach((value,i)=>data.setInt32(162+i*4,value,true));
      }));
      const stroke=strokeBytes[index].slice();stroke[12]=3;
      parts.push(encodeNativeRecord(0x23,stroke),record(0x80D8,32,data=>{
        data.setUint32(0,2,true);data.setUint32(4,index,true);data.setUint32(24,2,true);
      }));
      for(let i=0;i<2;i++)parts.push(record(0xD9,20,data=>{
        data.setUint32(0,2,true);data.setInt32(4,rect[i*2],true);data.setInt32(8,rect[i*2+1],true);data.setUint32(16,0x400+i,true);
      }));
      parts.push(close(0x40D8),record(0x78,24,()=>{}),record(0xA9,44,data=>{
        data.setUint32(0,4,true);data.setUint32(4,0xffffffff,true);data.setUint32(16,1,true);data.setUint32(20,1,true);
      }),close(0x4020));
      const rgba=new Map();
      for(const [key,channel] of [['PCFF_BorderStyle::bordercolor',0],['PCFF_FillStyle::fillcolor',0],
        ['PCFF_FillStyle::patterncolor',index?0:255],['PCFF_FillStyle::symbolcolor',0],['PCFF_LineStyle::linecolor',0]]) {
        rgba.set(key,{type:1,bytes:Uint8Array.of(channel,channel,channel,255)});
      }
      propertyRows.push(rgba);
    }
    for(const spine of native.spines){
      field(native.records.get(spine.recordOffset),28,'uint16',0x0830);
      field(native.records.get(spine.child.recordOffset),36,'uint16',0x0830);
    }
    field(native.collection,4,'uint32',native.properties.length+2);
    const replacementTree=new Map(tree);
    replacementTree.set('SEDObject_Array',[...native.properties,...propertyRows]);
    const propertyPatch=api.replacePropertyTree(outer.bytes,replacementTree);
    const propertyRange=propertyPatch.ranges[0];
    return {writes,spans:[{offset:native.close.offset,beforeLength:0,replacement:concatenateNativeRecords(parts)},
      {offset:propertyRange.offset,beforeLength:propertyRange.beforeLength,
        replacement:propertyPatch.after.slice(propertyRange.offset,propertyRange.offset+propertyRange.afterLength)}],expected:requested};
  }

  const nativeFieldContracts = Object.freeze({
    'scale-bar-placement': Object.freeze({
      resolve(outer,reader,options){
        if(options.sourceFormat !== 'prism' || options.formatVersion !== '1-2-0'
          || !['line','scatter'].includes(options.component)) return null;
        const presentation=reader.extractCartesianAxisPresentation(outer);
        if(presentation?.axisVisibility!=='neither'||!presentation.scaleBars?.enabled||presentation.scaleBars.axes) return null;
        const context=graphStyleContext(outer.bytes);
        const located=reader.locateCartesianScaleBarPlacement(outer,context.tree);
        return located ? {...located,outer,tree:context.tree,reader} : null;
      },
      read: native=>native.manualBars,
      plan(native,requested){
        if(!requested||typeof requested!=='object'||Array.isArray(requested)
          || Object.keys(requested).some(axis=>!['x','y'].includes(axis))) {
          throw new Error('Prism scale-bar placement requires the complete independent anchor collection.');
        }
        if(!native.owners.x&&!native.owners.y){
          return Object.keys(requested).length ? planExplicitScaleBars(native,requested) : {writes:[],expected:requested};
        }
        const reader=Shared.prismBinary, writes=[];
        for(const axis of ['x','y']){
          const owner=native.owners[axis], bar=requested[axis];
          const manual=Object.hasOwn(requested,axis);
          const target=scaleBarAnchorUnits(bar,native);
          if(sameNativeValue(bar,native.manualBars[axis])) continue;
          writes.push(...planScaleBarOwnerPlacement(reader,owner,target,native.base,manual));
        }
        return {writes,expected:requested};
      }
    }),
    'axis-title-distance': Object.freeze({
      resolve(outer, reader, options, path){
        if(options.sourceFormat !== 'prism' || options.formatVersion !== '1-2-0' || !['line', 'scatter'].includes(options.component)) return null;
        return reader.locateAxisTitleDistance(outer, path.endsWith('/xLabel') ? 'xLabel' : 'yLabel');
      },
      read: native => native.value,
      plan(native, requested){
        const units = requested?.distancePx / native.unit * native.sign;
        const stored = Math.round(units);
        if(requested?.mode !== 'distance' || requested.reference !== native.value.reference
          || Object.keys(requested).length !== 3 || !Number.isFinite(units)
          || Math.abs(units - stored) > 1e-6 || stored < -32768 || stored > 32767){
          throw new Error('Prism axis-title placement requires the verified physical reference and native 0.16 px increments.');
        }
        return { writes: [[native.field, stored]], expected: {
          ...native.value, distancePx: Number((native.sign * stored * native.unit).toFixed(4))
        } };
      }
    }),
    'legend-placement': Object.freeze({
      resolve(outer,reader,options){
        return ['box','line','scatter','survival'].includes(options.component)
          ? reader.locateLegendPlacement(outer) : null;
      },
      read: native => native.value,
      plan(native,requested){
        if (!requested || !['offsetX','offsetY','plotWidth','plotHeight'].every(key => Number.isFinite(requested[key]))
          || requested.anchor!==native.value.anchor
          || Math.abs(requested.plotWidth - native.value.plotWidth) > 2
          || Math.abs(requested.plotHeight - native.value.plotHeight) > 2) {
          throw new Error('Prism legend placement requires an unchanged, verified native plot frame.');
        }
        const target = [requested.offsetX,requested.offsetY].map(value => Math.round(value / native.unit));
        const delta = target.map((value,index) => value - native.origin[index]);
        const writes = native.fields.flatMap(({axis,value,fields}) =>
          fields.map(field => [field,value + delta[axis]]));
        if(native.value.anchor==='sample-start'&&delta.some(Boolean)){
          if(!native.manualTranslation) throw new Error('Prism connected legend has no verified shared manual placement profile.');
          for(const row of native.manualTranslation){
            for(const field of row.modeFields) writes.push([field,0]);
            for(const {axis,field} of row.displacementFields) writes.push([field,row.translation[axis]+delta[axis]]);
            for(const {axis,value,field} of row.cornerFields) writes.push([field,value+delta[axis]]);
          }
        }
        const expected = { ...native.value,
          offsetX: Number((target[0] * native.unit).toFixed(4)),
          offsetY: Number((target[1] * native.unit).toFixed(4))
        };
        return {writes,expected};
      }
    }),
    'identity-reference-line': Object.freeze({
      resolve(outer,reader,options){
        return ['scatter','line'].includes(options.component)?reader.locateIdentityReferenceFields(outer):null;
      },
      read: native=>native.enabled?[Shared.prismCapabilities.projectIdentityReferenceLine(native.value)]:[],
      plan(native,requested){
        if(!Array.isArray(requested)||requested.length>1){
          throw new Error('Prism supports one existing native identity line, not arbitrary equations.');
        }
        const {fields}=native;
        if(!requested.length) return {writes:[[fields.enabled,0]],expected:[]};
        const entry=requested[0];
        const keys=['slope','intercept','lineColor','lineWidth','linePattern','lineTransparency'];
        if(!entry||Object.keys(entry).length!==keys.length||keys.some(key=>!Object.hasOwn(entry,key))
          ||entry.slope!==1||entry.intercept!==0){
          throw new Error('Prism supports the existing Y=X identity line only.');
        }
        const reader=Shared.prismBinary;
        const points=prismPointsFromPixels(entry.lineWidth,0.25,128);
        const width=reader.nativeStrokePreset(points);
        const pattern=reader.identityPatterns.indexOf(entry.linePattern);
        const rgba=colorBytes(entry.lineColor);
        const transparency=entry.lineTransparency;
        if(!width||pattern<0||!rgba||rgba[3]!==255||!Number.isFinite(transparency)||transparency<0||transparency>100){
          throw new Error('Prism identity-line appearance requires a native stroke preset, RGB color, supported pattern and opacity.');
        }
        const alpha=Math.round((1-transparency/100)*255);
        const packed=(rgba[0]+rgba[1]*256+rgba[2]*65536+alpha*16777216)>>>0;
        const value={slope:1,intercept:0,
          lineColor:'#'+rgba.slice(0,3).map(v=>v.toString(16).padStart(2,'0')).join(''),
          lineThicknessPoints:width.points,linePattern:entry.linePattern,
          lineTransparency:(1-Number((alpha/255).toFixed(4)))*100};
        return {writes:[[fields.enabled,1],[fields.width,width.storedValue],[fields.pattern,pattern],[fields.rgba,packed]],
          expected:[Shared.prismCapabilities.projectIdentityReferenceLine(value)]};
      }
    }),
    'segmented-axis': Object.freeze({
      // Same native geometry equation for X and Y. Tick authority and
      // endpoint admission remain role/profile-specific: custom marks can
      // override regular ticks and Prism may normalize dormant intervals.
      resolve(outer, reader, options, path) {
        const role=path.endsWith('/x/segments')?'x':'primaryY';
        if (!['box','line','scatter'].includes(options.component)
          || (role==='x'&&options.component==='box')) return null;
        const axis=reader.locateAxisDiscontinuityFields(outer)?.[role];
        if(axis?.recordSize!==134 || (role==='primaryY'&&axis.hasAdditionalMarks)) return null;
        return {...axis,role};
      },
      read: axis => axis.value.segments,
      plan(axis, requested) {
        const original = axis.value.segments;
        if (!Array.isArray(requested) || requested.length !== 2
          || requested.some(segment=>!segment || typeof segment !== 'object' || Array.isArray(segment))) {
          throw new Error('Prism requires the existing two-segment axis structure.');
        }
        const editable = [
          ['lengthWeight','gapAfterPx'], ['lengthWeight']
        ];
        if(axis.role==='primaryY'){
          editable[0].push('end','tickInterval');
          editable[1].push('start','tickInterval');
        }
        for (let index=0; index<2; index+=1) {
          const fixed = segment=>Object.fromEntries(Object.entries(segment).filter(([key])=>!editable[index].includes(key)));
          if (!sameNativeValue(fixed(requested[index]),fixed(original[index]))) {
            throw new Error('Prism cannot write this segmented-axis structural or tick-mode change.');
          }
        }
        const [lower,upper]=requested;
        if(![lower.start,lower.end,upper.start,upper.end].every(Number.isFinite)
          || !(lower.start<lower.end&&lower.end<upper.start&&upper.start<upper.end)){
          throw new Error('Prism requires two nonoverlapping increasing segment domains.');
        }
        const weights = requested.map(segment=>segment.lengthWeight);
        const gapPx = requested[0].gapAfterPx;
        const intervals=requested.map(segment=>segment.tickInterval);
        if (weights.some(value=>!Number.isFinite(value)||value<=0)
          || !Number.isFinite(gapPx) || gapPx<=0 || intervals.some(value=>!Number.isFinite(value)||value<=0)) {
          throw new Error('Prism requires explicit positive segment weights, gap and tick interval.');
        }
        const gap = api.encodeAxisLengthPixels(gapPx);
        const available = gap && axis.value.storedUnits-gap.storedUnits;
        const weightTotal=weights[0]+weights[1];
        const first=available && Math.round(available*(weights[0]/weightTotal));
        if (!Number.isFinite(weightTotal) || !Number.isInteger(first) || first<=0 || first>=available) {
          throw new Error('Prism segmented-axis geometry is not representable at native resolution.');
        }
        // The second stored segment length includes the preceding gap.
        // Preserve the authoritative total physical axis length, quantizing
        // relative weights once to native integer graphics units.
        const second=axis.value.storedUnits-first;
        const [a,b]=axis.fields;
        const writes=[[a.storedLength,first],[b.storedLength,second],
          [b.precedingGap,gap.storedUnits]];
        if(axis.role==='primaryY'){
          writes.push([a.end,lower.end],[b.start,upper.start],
            [a.tickInterval,intervals[0]],[b.tickInterval,intervals[1]]);
        }
        return {writes,expected:[
          {...lower,lengthWeight:first,gapAfterPx:gap.decodedPixels},
          {...upper,lengthWeight:second-gap.storedUnits}
        ]};
      }
    })
  });

  function resolveNativeFieldContract(outer,path,reader,options) {
    const capability=Shared.prismCapabilities.classifyPath(path);
    const contract=capability?.writer==='patchNativeFieldContracts' ? nativeFieldContracts[capability.id] : null;
    const native=contract?.resolve(outer,reader,options,path);
    return native?{contract,native}:null;
  }

  api.readNativeFieldBaseline = function readNativeFieldBaseline(binary,path,options={}) {
    const reader=Shared.prismBinary;
    const outer=reader?.parseOuter(binary);
    const target=outer&&resolveNativeFieldContract(outer,path,reader,options);
    return target?{found:true,value:target.contract.read(target.native)}:{found:false};
  };

  function planNativeFieldContracts(binary,edits,options={}) {
    const reader=Shared.prismBinary;
    const before=binary instanceof Uint8Array?binary:new Uint8Array(binary);
    const outer=reader?.parseOuter(before);
    if(!outer||!Array.isArray(edits)||!edits.length) throw new Error('Prism native field transaction is unavailable.');
    const after=new Uint8Array(before);
    const writes=new Map(),paths=new Set(),verification=[],ranges=[],nativeSpans=[];
    for(const edit of edits){
      const target=resolveNativeFieldContract(outer,edit.path,reader,options);
      if(!target||paths.has(edit.path)) throw new Error('Prism native field owner or profile is not recognized: ' + edit.path);
      paths.add(edit.path);
      const {contract,native}=target;
      if(Object.hasOwn(edit,'baseline')&&!sameNativeValue(contract.read(native),edit.baseline)){
        throw new Error('Prism native field baseline differs from the source.');
      }
      const plan=contract.plan(native,edit.value);
      for(const [field,value] of plan.writes){
        writeLocatedScalar(reader,after,field,value,writes,ranges);
      }
      nativeSpans.push(...(plan.spans||[]));
      verification.push({path:edit.path,expected:plan.expected});
    }
    return {after,ranges,nativeSpans,verification};
  }

  function verifyNativeFieldContracts(after,verification,options){
    const reader=Shared.prismBinary;
    const parsed=reader.parseOuter(after);
    if(!parsed) throw new Error('Prism native field transaction failed structural readback.');
    for(const {path,expected} of verification){
      const target=resolveNativeFieldContract(parsed,path,reader,options);
      if(!target||!sameNativeValue(target.contract.read(target.native),expected)){
        throw new Error('Prism native field transaction failed semantic readback.');
      }
    }
  }

  api.patchNativeFieldContracts = function patchNativeFieldContracts(binary,edits,options={}) {
    const {verification,...plan}=planNativeFieldContracts(binary,edits,options);
    const result=finishAxisNumericPatch(plan);
    verifyNativeFieldContracts(result.after,verification,options);
    return result;
  };

  const LEGEND_PLACEMENT_PATH = '/payload/config/labelPositions/legend';

  function resizedFrameRectangles(frame, units) {
    return frame.rectTuple.map(rect => rect.map((value,index) =>
      value + (index >= 2 ? units[index % 2] - frame.units[index % 2] : 0)));
  }

  api.patchGraphGeometryFields = function patchGraphGeometryFields(binary, axisEdits, fieldEdits, options = {}) {
    const reader = Shared.prismBinary;
    const legend = fieldEdits.find(edit => edit.path === LEGEND_PLACEMENT_PATH);
    const source = legend ? api.readNativeFieldBaseline(binary, legend.path, options) : null;
    if (legend && (!source.found || (Object.hasOwn(legend,'baseline')
      && !sameNativeValue(source.value, legend.baseline)))) {
      throw new Error('Prism legend placement baseline differs from its owned source: ' + legend.path);
    }
    const scaleBarEdit = fieldEdits.find(edit => edit.path === SCALE_BAR_PLACEMENT_PATH);
    // Implicit bars have the same interval authority as explicit bars. Only
    // grant the combined geometry path when this transaction actually creates
    // positioned bars from a verified empty placement baseline.
    const scaleBarCreation = scaleBarEdit && sameNativeValue(scaleBarEdit.baseline,{})
      && scaleBarEdit.value && Object.keys(scaleBarEdit.value).length ? scaleBarEdit : null;
    const axisPatch = axisEdits.length ? planAxisNumericFields(binary,axisEdits,options,scaleBarCreation)
      : {after:binary,ranges:[],points:null,labelEdits:[]};
    if (!fieldEdits.length) return finishAxisNumericPatch(axisPatch);
    let nativeEdits = fieldEdits;
    if (legend && axisEdits.length) {
      const final = api.readNativeFieldBaseline(axisPatch.after, legend.path, options);
      const oldFrame = reader.locateCartesianFrameResize(reader.parseOuter(binary));
      const newFrame = reader.locateCartesianFrameResize(reader.parseOuter(axisPatch.after));
      if (!final.found || !oldFrame || !newFrame
        || final.value.anchor !== source.value.anchor
        || final.value.offsetX !== source.value.offsetX || final.value.offsetY !== source.value.offsetY
        || !sameNativeValue(newFrame.rectTuple, resizedFrameRectangles(oldFrame, newFrame.units))) {
        throw new Error('Prism legend placement cannot compose with the requested axis geometry: ' + legend.path);
      }
      nativeEdits = fieldEdits.map(edit => edit === legend ? {...edit,baseline:final.value} : edit);
    }
    const {verification,...patch} = planNativeFieldContracts(axisPatch.after, nativeEdits, options);
    const result=finishAxisNumericPatch({...axisPatch,after:patch.after,nativeSpans:patch.nativeSpans,
      ranges:[...axisPatch.ranges,...patch.ranges]});
    verifyNativeFieldContracts(result.after,verification,options);
    return result;
  };

  function singleTitleRun(item) {
    return item?.activeTextRunCount === 1 && item.runs?.length === 1 ? item.runs[0].properties : null;
  }

  function titleColorBaseline(item) {
    const properties = singleTitleRun(item);
    if (!properties) return undefined;
    if (!Object.hasOwn(properties, 4) && !Object.hasOwn(properties, 8)) return null;
    const color = item.effectiveRuns?.[0]?.color;
    return color?.opacity === 1 ? color.hex : undefined;
  }

  function titleFamilyBaseline(item, fonts) {
    const properties = singleTitleRun(item);
    if (!properties || !Array.isArray(fonts)) return undefined;
    if (!Object.hasOwn(properties, 0)) return null;
    const matches = fonts.filter(font => font.id === properties[0] && font.usableFamilyName);
    return matches.length === 1 ? matches[0].name : undefined;
  }

  function resolvedTitleRuns(reader, item, fonts) {
    if (!item || !Array.isArray(item.runs) || !Array.isArray(fonts)) return [];
    const resolved = reader.resolveTextFontReferences([item], fonts)[0]?.runs || [];
    if (resolved.length !== item.activeTextRunCount || resolved.length !== item.runs.length) return [];
    if (item.codePage === 1252) return resolved;
    if (item.codePage != null && item.codePage !== 65001) return [];
    const byteToString = new Map([[0, 0]]);
    const encoder = new TextEncoder();
    let byteOffset = 0, stringOffset = 0;
    for (const character of item.value) {
      byteOffset += encoder.encode(character).length;
      stringOffset += character.length;
      byteToString.set(byteOffset, stringOffset);
    }
    if (byteOffset !== item.recordSize || resolved.some(run => !byteToString.has(run.start))) return [];
    return resolved.map(run => ({ ...run, start: byteToString.get(run.start) }));
  }

  const CATEGORICAL_SEPARATOR_PATH = '/payload/config/axis/categoricalSeparators';

  function categoricalSeparatorContext(binary,options){
    const context=graphStyleContext(binary,options);
    const {reader,outer,tree}=context;
    const family=reader.extractColumnGraphPresentation(outer);
    const ids=options.sourceDatasetIds, graphIds=options.graphDatasetIds, indices=options.seriesIndices;
    const modes=reader.extractSeriesPlotModes(outer);
    const config=options.columnPresentation?.config;
    const located=reader.locateCategoricalSeparatorAxis(outer,tree,0);
    if(options.component!=='box'||options.tableFormat!=='column'||!family
      ||family.flipAxes||family.rowsAsGroups||family.connectRows
      ||config?.flipAxes===true||config?.tableFormat==='grouped'||!located
      ||!Array.isArray(ids)||!Array.isArray(graphIds)||!Array.isArray(indices)
      ||ids.length!==located.count||graphIds.length!==ids.length||indices.length!==ids.length
      ||new Set(ids).size!==ids.length||ids.some((id,i)=>!id||id!==graphIds[i]||indices[i]!==i)
      ||modes?.length!==ids.length||!modes.every((mode,i)=>mode.dataSetIndex===i)){
      throw new Error('Prism categorical separator writeback requires a verified, non-flipped Column graph with one visible category per source dataset.');
    }
    return {...context,located};
  }

  function categoricalSeparatorValue(located){
    return located.records.map(item=>({before:[item.afterOrdinal-1],after:[item.afterOrdinal],
      lineColor:item.lineColor,lineWidth:boxBorderPixels(item.lineThicknessCode-8),
      linePattern:item.linePattern,lineTransparency:item.lineTransparency}));
  }

  api.readCategoricalSeparatorsBaseline = function(binary,path,options={}){
    if(path!==CATEGORICAL_SEPARATOR_PATH)return {found:false};
    try{return {found:true,value:categoricalSeparatorValue(categoricalSeparatorContext(binary,options).located)};}
    catch(_error){return {found:false};}
  };

  function categoricalSeparatorRequest(entries,context){
    if(!Array.isArray(entries))throw new Error('Prism categorical separators must be an ordered collection.');
    const seen=new Set(), {located,reader,options}=context;
    return entries.map(entry=>{
      const a=entry?.before,b=entry?.after;
      const ordinal=Array.isArray(a)&&a.length===1&&Array.isArray(b)&&b.length===1
        && Number.isSafeInteger(a[0])&&Number.isSafeInteger(b[0])&&Math.abs(a[0]-b[0])===1
        ? Math.max(a[0],b[0]) : null;
      if(ordinal===null||ordinal<1||ordinal>=located.count||seen.has(ordinal))
        throw new Error('Prism categorical separators must identify distinct adjacent visible source datasets.');
      seen.add(ordinal);
      const color=String(entry.lineColor||options.columnPresentation?.config?.axis?.color||'#000000').toLowerCase();
      const width=reader.categoricalSeparatorWidths.find(code=>Math.abs(boxBorderPixels(code-8)-Number(entry.lineWidth))<0.001);
      if(color!=='#000000'||entry.linePattern!=='dashed'||Number(entry.lineTransparency)!==0||!width)
        throw new Error('Verified Prism categorical separators are opaque black dashed lines, at 1.9168 or 3.832 px. Save other styles in a Graphitix .graph file.');
      return {ordinal,width};
    });
  }

  function encodeNativeRecord(type,payload){
    const result=new Uint8Array(6+payload.length), data=new DataView(result.buffer);
    data.setUint16(0,type,true);data.setUint32(2,payload.length,true);result.set(payload,6);
    return result;
  }

  function concatenateNativeRecords(parts){
    const result=new Uint8Array(parts.reduce((size,part)=>size+part.length,0));
    let offset=0;
    for(const part of parts){result.set(part,offset);offset+=part.length;}
    return result;
  }

  // Apply exact, nonoverlapping replacements in original coordinates. This
  // is the same variable-size patch contract checked by prismWriter.
  function applyNativeSpans(before,spans){
    const ordered=spans.slice().sort((a,b)=>a.offset-b.offset);
    const parts=[],ranges=[];
    let cursor=0;
    for(const {offset,beforeLength,replacement} of ordered){
      if(offset<cursor||offset+beforeLength>before.length)throw new Error('Overlapping Prism native record spans.');
      parts.push(before.subarray(cursor,offset),replacement);
      ranges.push({offset,beforeLength,afterLength:replacement.length});
      cursor=offset+beforeLength;
    }
    parts.push(before.subarray(cursor));
    return {after:concatenateNativeRecords(parts),ranges};
  }

  api.patchCategoricalSeparators = function(binary,edits,options={}){
    if(edits?.length!==1||edits[0].path!==CATEGORICAL_SEPARATOR_PATH)
      throw new Error('Prism categorical separator writes must target the complete collection.');
    const context=categoricalSeparatorContext(binary,options), {located,reader,bytes:before}=context;
    const edit=edits[0], baseline=categoricalSeparatorValue(located);
    if(Object.hasOwn(edit,'baseline')&&!axisTickValueEqual(edit.baseline,baseline))
      throw new Error('Prism categorical separator baseline is stale.');
    const request=categoricalSeparatorRequest(edit.value,context);
    const expected=request.map(({ordinal,width})=>({before:[ordinal-1],after:[ordinal],
      lineColor:'#000000',lineWidth:boxBorderPixels(width-8),linePattern:'dashed',lineTransparency:0}));
    if(axisTickValueEqual(expected,baseline))return {after:before,ranges:[]};
    const types=[0xf1,0xfc,0xf2,0xa8,0xa8,0xa9,0xa9];
    const existing=new Map(located.records.map(record=>[record.afterOrdinal,record]));
    const sourceView=new DataView(before.buffer,before.byteOffset,before.byteLength);
    const payloads=request.map(({ordinal,width})=>{
      const previous=existing.get(ordinal);
      const cached=previous ? sourceView.getFloat64(previous.layout.start+102,true)
        : 1+(located.centers[ordinal]+located.offsetCorrection)*(located.count-1)/located.axisLength;
      return reader.categoricalSeparatorRecordPayloads(ordinal,width,cached)
        .map((payload,i)=>encodeNativeRecord(types[i],payload));
    });
    const first=located.records[0], last=located.records.at(-1);
    // An unmarked categorical axis has the same ordered record schema,
    // with empty mark/layout collections. Insert at their structural boundaries.
    const editableStart=first?.mark.offset??located.ticks[0].offset;
    const editableEnd=last ? last.flag.start+last.flag.size : editableStart;
    const layoutStart=first?.layout.offset??located.close.offset;
    const lastCompanion=last?.companions.at(-1);
    const layoutEnd=lastCompanion ? lastCompanion.start+lastCompanion.size : layoutStart;
    const spans=[
      {offset:editableStart,beforeLength:editableEnd-editableStart,
        replacement:concatenateNativeRecords(payloads.flatMap(parts=>parts.slice(0,2)))},
      {offset:layoutStart,beforeLength:layoutEnd-layoutStart,
        replacement:concatenateNativeRecords(payloads.flatMap(parts=>parts.slice(2)))}
    ];
    const mode=request.length?20:0;
    if(mode!==located.mode){
      const replacement=new Uint8Array(2);
      new DataView(replacement.buffer).setUint16(0,mode,true);
      spans.push({offset:located.segment.start+88,beforeLength:2,replacement});
    }
    // All supported marks have the same appearance properties. Avoid rewriting
    // the compressed property frame when only coordinates or widths change.
    if(request.length!==located.records.length){
      const propertyKey='IPGAxSeg::addticks';
      if(!request.length){
        located.properties.delete(propertyKey);
      }else{
        const makeAppearance=()=>new Map(['fillcolor','fillcolor_p6','gridcolor','patterncolor']
          .map(key=>['PCFF_ATick::'+key,{type:1,bytes:Uint8Array.of(0,0,0,key==='gridcolor'?16:0)}]));
        const appearances=request.map(makeAppearance);
        if(located.properties.has(propertyKey)){
          located.properties.set(propertyKey,appearances);
        }else{
          const otherProperties=[...located.properties];
          located.properties.clear();
          located.properties.set(propertyKey,appearances);
          otherProperties.forEach(([key,value])=>located.properties.set(key,value));
        }
      }
      const propertyPatch=api.replacePropertyTree(before,context.tree);
      const propertyRange=propertyPatch.ranges[0];
      spans.push({...propertyRange,replacement:propertyPatch.after.subarray(propertyRange.offset,propertyRange.offset+propertyRange.afterLength)});
    }
    const patched=applyNativeSpans(before,spans);
    const verified=api.readCategoricalSeparatorsBaseline(patched.after,edit.path,options);
    if(!verified.found||!axisTickValueEqual(verified.value,expected))
      throw new Error('Prism categorical separator structural edit failed semantic readback.');
    return patched;
  };

  const AXIS_TICK_STYLE_DEFAULTS = Object.freeze({
    lineWidth: 1,
    linePattern: 'dotted',
    lineTransparency: 0,
    shadeToNext: false,
    shadeColor: '#82c8b6',
    shadeOpacity: 25
  });

  function canonicalAxisTick(entry) {
    const value = Number(entry?.value ?? entry?.at ?? entry?.position ?? entry?.y ?? entry?.x);
    if (!Number.isFinite(value)) throw new Error('Prism additional tick position must be finite.');
    const lineWidth = Number(entry?.lineWidth ?? AXIS_TICK_STYLE_DEFAULTS.lineWidth);
    const lineTransparency = Number(entry?.lineTransparency ?? AXIS_TICK_STYLE_DEFAULTS.lineTransparency);
    const shadeOpacity = Number(entry?.shadeOpacity ?? AXIS_TICK_STYLE_DEFAULTS.shadeOpacity);
    if (![lineWidth, lineTransparency, shadeOpacity].every(Number.isFinite)) {
      throw new Error('Prism additional tick appearance is invalid.');
    }
    const label = String(entry?.label ?? entry?.text ?? '');
    const lineColor = typeof entry?.lineColor === 'string' && entry.lineColor.trim()
      ? entry.lineColor.trim().toLowerCase() : null;
    const linePattern = ['solid', 'dashed', 'dotted'].includes(String(entry?.linePattern || '').toLowerCase())
      ? String(entry.linePattern).toLowerCase() : AXIS_TICK_STYLE_DEFAULTS.linePattern;
    const shadeColor = /^#[\da-f]{6}$/i.test(String(entry?.shadeColor || ''))
      ? String(entry.shadeColor).toLowerCase() : AXIS_TICK_STYLE_DEFAULTS.shadeColor;
    const result = {
      value,
      showTick: entry?.showTick !== undefined ? !!entry.showTick : !!label,
      showLine: entry?.showLine !== undefined ? !!entry.showLine : true,
      label,
      lineColor,
      lineWidth,
      linePattern,
      lineTransparency: Math.min(100, Math.max(0, lineTransparency)),
      shadeToNext: entry?.shadeToNext === true,
      shadeColor,
      shadeOpacity: Math.min(100, Math.max(0, shadeOpacity))
    };
    const shadeEnd = entry?.shadeEnd == null || entry.shadeEnd === '' ? null : Number(entry.shadeEnd);
    if (shadeEnd !== null) {
      if (!Number.isFinite(shadeEnd)) throw new Error('Prism additional tick shade endpoint must be finite.');
      result.shadeEnd = shadeEnd;
    }
    if (typeof entry?.source === 'string' && entry.source.trim()) result.source = entry.source.trim();
    return result;
  }

  function axisAdditionalTicksFromContext(context) {
    if (!['line', 'scatter'].includes(context.options.component)) {
      throw new Error('Prism additional ticks are only supported on Line and Scatter graphs.');
    }
    const presentation = context.reader.extractAxisPresentation(context.outer, context.tree);
    const scales = context.reader.extractAxisScales(context.outer) || {};
    const origins = context.reader.extractAxisOrigins(context.outer) || {};
    const thickness = context.reader.extractAxisThickness(context.outer);
    const strokeWidth = thickness
      ? strokeWidthToCssPixels(thickness.points)
      : 1;
    const output = {};
    for (const [axis, role] of [['x', 'x'], ['y', 'primaryY']]) {
      const scale = scales[role];
      const scaleRecord = context.outer.records.filter(record => record.type === 0x00a5)[axis === 'x' ? 0 : 1];
      // Elapsed-time coordinates use ordinary linear data units, but a
      // distinct native format code. Never alter its formatting mode.
      const elapsedTime = scaleRecord?.size === 68
        && context.view.getUint16(scaleRecord.start + 64, true) === 5
        && context.view.getUint16(scaleRecord.start + 66, true) === 5;
      if (!scale && !elapsedTime) throw new Error('Prism XY axis scale is not decoded.');
      const toDomain = value => scale?.type === 'log' ? Number(scale.base || 10) ** value : value;
      output[axis] = (presentation?.[role]?.marks || []).map(mark => canonicalAxisTick({
        ...mark,
        ...(Number.isInteger(mark.lineThicknessCode) && mark.lineThicknessCode >= 8
          ? { lineWidth: strokeWidthToCssPixels(mark.lineThicknessCode === 8 ? 0.5 : mark.lineThicknessCode - 8) } : {}),
        value: toDomain(mark.value),
        ...(mark.shadeEnd != null ? { shadeEnd: toDomain(mark.shadeEnd) } : {})
      }));
      if (origins[role] === 'minimum' && scale?.type !== 'log') {
        output[axis].push(canonicalAxisTick({
          value: 0, showTick: false, showLine: true, label: '',
          linePattern: 'dotted', lineColor: presentation?.stroke || '#000000',
          lineWidth: strokeWidth, lineTransparency: 0, source: 'native-auto-zero'
        }));
      }
    }
    return output;
  }

  api.readAxisAdditionalTicksBaseline = function readAxisAdditionalTicksBaseline(binary, path, options = {}) {
    if (path !== '/payload/config/axis/additionalTicks') return { found: false };
    try {
      const context = graphStyleContext(binary, options);
      return { found: true, value: axisAdditionalTicksFromContext(context) };
    } catch (_error) {
      return { found: false };
    }
  };

  function axisTickValueEqual(left, right, path = '') {
    if (Object.is(left, right)) return true;
    if (typeof left === 'number' && typeof right === 'number') {
      const tolerance = /(?:lineTransparency|shadeOpacity)$/.test(path) ? 0.21 : 0.001;
      return Math.abs(left - right) <= tolerance;
    }
    if (Array.isArray(left) || Array.isArray(right)) {
      return Array.isArray(left) && Array.isArray(right) && left.length === right.length
        && left.every((item, index) => axisTickValueEqual(item, right[index], `${path}/${index}`));
    }
    if (left && right && typeof left === 'object' && typeof right === 'object') {
      const leftKeys = Object.keys(left).sort(), rightKeys = Object.keys(right).sort();
      return leftKeys.length === rightKeys.length
        && leftKeys.every((key, index) => key === rightKeys[index]
          && axisTickValueEqual(left[key], right[key], `${path}/${key}`));
    }
    return false;
  }

  const WINDOWS_1252_EXTENDED_BYTES = new Map([
    ['€', 0x80], ['‚', 0x82], ['ƒ', 0x83], ['„', 0x84], ['…', 0x85], ['†', 0x86],
    ['‡', 0x87], ['ˆ', 0x88], ['‰', 0x89], ['Š', 0x8a], ['‹', 0x8b], ['Œ', 0x8c],
    ['Ž', 0x8e], ['‘', 0x91], ['’', 0x92], ['“', 0x93], ['”', 0x94], ['•', 0x95],
    ['–', 0x96], ['—', 0x97], ['˜', 0x98], ['™', 0x99], ['š', 0x9a], ['›', 0x9b],
    ['œ', 0x9c], ['ž', 0x9e], ['Ÿ', 0x9f]
  ]);

  function encodeWindows1252Label(value) {
    const label = String(value);
    const bytes = [];
    for (const character of label) {
      const code = character.codePointAt(0);
      if (code >= 32 && code <= 126 || code >= 160 && code <= 255) bytes.push(code);
      else {
        const encoded = WINDOWS_1252_EXTENDED_BYTES.get(character);
        if (encoded == null) throw new Error('Prism additional tick labels must use printable Windows-1252 characters.');
        bytes.push(encoded);
      }
    }
    if (bytes.length > 16) throw new Error('Prism additional tick labels are limited to 16 Windows-1252 bytes.');
    const result = new Uint8Array(16);
    result.set(bytes);
    return result;
  }

  function axisTickRgb(value) {
    const match = /^#([\da-f]{6})$/i.exec(String(value || ''));
    if (!match) throw new Error('Prism additional tick line color must be an opaque RGB color.');
    return [0, 2, 4].map(index => Number.parseInt(match[1].slice(index, index + 2), 16));
  }

  api.patchAxisAdditionalTicks = function patchAxisAdditionalTicks(binary, edits, options = {}) {
    if (!Array.isArray(edits) || edits.length !== 1
      || edits[0]?.path !== '/payload/config/axis/additionalTicks') {
      throw new Error('Prism additional tick edits must target the shared XY axis mark collection.');
    }
    const before = binary instanceof Uint8Array ? binary : new Uint8Array(binary);
    const context = graphStyleContext(before, options);
    if(context.reader.hasSegmentedAxes(context.outer)) throw new Error('Prism segmented-axis mark writeback requires a verified multi-segment codec.');
    const source = axisAdditionalTicksFromContext(context);
    const edit = edits[0];
    if (Object.hasOwn(edit, 'baseline') && !axisTickValueEqual(edit.baseline, source)) {
      throw new Error('The imported Prism additional tick baseline no longer matches its graph.');
    }
    if (!edit.value || !Array.isArray(edit.value.x) || !Array.isArray(edit.value.y)) {
      throw new Error('Prism XY additional ticks must contain X and Y arrays.');
    }
    const requested = {
      x: edit.value.x.map(canonicalAxisTick),
      y: edit.value.y.map(canonicalAxisTick)
    };
    const originalTicks = {
      x: source.x.filter(item => item.source !== 'native-auto-zero'),
      y: source.y.filter(item => item.source !== 'native-auto-zero')
    };
    const requestedTicks = {
      x: requested.x.filter(item => item.source !== 'native-auto-zero'),
      y: requested.y.filter(item => item.source !== 'native-auto-zero')
    };
    for (const axis of ['x', 'y']) {
      const beforeDerived = source[axis].filter(item => item.source === 'native-auto-zero');
      const afterDerived = requested[axis].filter(item => item.source === 'native-auto-zero');
      if (!axisTickValueEqual(beforeDerived, afterDerived)) {
        throw new Error('Prism automatic zero-origin marks are derived from the axis origin and cannot be edited as native marks.');
      }
      if (requestedTicks[axis].length !== originalTicks[axis].length) {
        throw new Error('Prism additional tick insertion and removal require a native structural template that this graph does not provide.');
      }
    }

    const segments = context.reader.axisSegmentsByRole(context.outer);
    const presentation = context.reader.extractAxisPresentation(context.outer, context.tree) || {};
    const axisIndexes = { x: 0, y: 1 };
    const axisSegmentIndexes = { x: 0, y: 3 };
    const after = new Uint8Array(before);
    const view = new DataView(after.buffer, after.byteOffset, after.byteLength);
    const ranges = [];
    const propertyAxes = context.tree?.get('IPGAxis_Array');
    let propertiesChanged = false;
    const addRange = (offset, length) => {
      if (!ranges.some(range => range.offset === offset && range.length === length)) ranges.push({ offset, length });
    };
    const putText = (offset, bytes) => { after.set(bytes, offset); addRange(offset, bytes.length); };
    for (const axis of ['x', 'y']) {
      const axisSegment = segments?.get(axisSegmentIndexes[axis]);
      const records = axisSegment && context.outer.nodes.get(axisSegment.offset)?.children || [];
      const markRecords = records.filter(record => record.type === 0x0026 && record.size === 34);
      const layouts = records.filter(record => record.type === 0x00a2 && record.size === 110);
      const propertyArray = propertyAxes?.[axisIndexes[axis]]?.[0]?.get('IPGAxSeg::addticks') || [];
      const editableRecords = markRecords.map((mark, index) => ({
        mark, layout: layouts[index], propertyIndex: index,
        mode: context.view.getUint16(mark.start + 8, true)
      })).filter(item => item.mode === 1 || item.mode === 3);
      const decodedMarks = presentation[axis === 'x' ? 'x' : 'primaryY']?.marks || [];
      if (layouts.length !== markRecords.length || editableRecords.length !== decodedMarks.length
        || editableRecords.length !== originalTicks[axis].length
        || (editableRecords.length && (!Array.isArray(propertyArray)
          || propertyArray.length !== markRecords.length
          || propertyArray.some(item => !(item instanceof Map))))) {
        throw new Error(`Prism ${axis.toUpperCase()} additional tick records and style properties do not match.`);
      }
      const noShadePartner = 0xffffffff;
      const sourcePartners = layouts.map((layout, index) => {
        const partner = view.getUint32(layout.start + 36, true);
        if (partner !== view.getUint32(layout.start + 74, true)
          || (partner !== noShadePartner && (partner >= layouts.length || partner === index))) {
          throw new Error('Prism additional tick shade links have an unsupported native layout.');
        }
        return partner;
      });
      for (let index = 0; index < sourcePartners.length; index += 1) {
        const partner = sourcePartners[index];
        if (partner !== noShadePartner && sourcePartners[partner] !== index) {
          throw new Error('Prism additional tick shade links are not mutually paired.');
        }
      }
      const shadeChanged = requestedTicks[axis].some((tick, index) => tick.shadeToNext !== originalTicks[axis][index]?.shadeToNext
        || !axisTickValueEqual(tick.shadeEnd, originalTicks[axis][index]?.shadeEnd));
      if (shadeChanged && editableRecords.length !== markRecords.length) {
        throw new Error('Prism shaded spans cannot be changed while the axis contains unsupported native marks.');
      }
      if (editableRecords.length === markRecords.length) {
        const requestedPartners = sourcePartners.slice();
        for (let index = 0; index < originalTicks[axis].length; index += 1) {
          if (!originalTicks[axis][index]?.shadeToNext) continue;
          const partner = sourcePartners[index];
          if (partner === noShadePartner || sourcePartners[partner] !== index) {
            throw new Error('Prism decoded shading does not match its paired native layout records.');
          }
          requestedPartners[index] = noShadePartner;
          requestedPartners[partner] = noShadePartner;
        }
        for (let index = 0; index < requestedTicks[axis].length; index += 1) {
          const tick = requestedTicks[axis][index];
          if (!tick.shadeToNext) continue;
          let endValue = tick.shadeEnd;
          if (endValue == null) endValue = requestedTicks[axis][index + 1]?.value;
          if (!Number.isFinite(endValue) || endValue <= tick.value) {
            throw new Error('Prism shading must end at a later existing axis mark.');
          }
          const endpoints = requestedTicks[axis].flatMap((candidate, candidateIndex) =>
            Math.abs(candidate.value - endValue) <= 0.001 ? [candidateIndex] : []);
          const partner = endpoints[0];
          if (endpoints.length !== 1 || partner <= index || requestedPartners[index] !== noShadePartner
            || requestedPartners[partner] !== noShadePartner) {
            throw new Error('Prism shaded spans must pair existing axis marks without reusing a boundary mark.');
          }
          requestedPartners[index] = partner;
          requestedPartners[partner] = index;
        }
        for (let index = 0; index < requestedPartners.length; index += 1) {
          if (sourcePartners[index] === requestedPartners[index]) continue;
          const layout = layouts[index];
          view.setUint32(layout.start + 36, requestedPartners[index], true);
          view.setUint32(layout.start + 74, requestedPartners[index], true);
          addRange(layout.start + 36, 4);
          addRange(layout.start + 74, 4);
        }
      }
      const scale = context.reader.extractAxisScales(context.outer)?.[axis === 'x' ? 'x' : 'primaryY'];
      for (let index = 0; index < editableRecords.length; index += 1) {
        const requestedTick = requestedTicks[axis][index];
        const baselineTick = originalTicks[axis][index];
        const { mark, layout, propertyIndex } = editableRecords[index];
        const appearance = propertyArray[propertyIndex];
        const sourceWidth = context.view.getUint16(layout.start + 28, true);
        const sourceGrid = appearance.get('PCFF_ATick::gridcolor');
        const nativeDashed = baselineTick.showLine && baselineTick.linePattern === 'dashed'
          && sourceWidth >= 8 && sourceWidth <= 136
          && context.view.getUint32(layout.start + 70, true) === sourceWidth
          && context.view.getFloat32(layout.start + 90, true) === -3
          && context.view.getFloat32(layout.start + 94, true) === (sourceWidth - 7) * 6
          && sourceGrid?.type === 1 && sourceGrid.bytes?.length === 4
          && sourceGrid.bytes.slice(0, 3).every((channel, i) => context.bytes[layout.start + 30 + i] === channel);
        const widthChanged = !axisTickValueEqual(requestedTick.lineWidth, baselineTick.lineWidth);
        if (requestedTick.showLine && baselineTick.showLine && widthChanged) {
          const points = prismPointsFromPixels(requestedTick.lineWidth, 0.5, 128);
          const preset = context.reader.nativeStrokePreset(points);
          if (!nativeDashed || requestedTick.linePattern !== 'dashed' || !preset || preset.code < 8) {
            throw new Error('Prism additional tick line width requires a verified dashed native stroke preset.');
          }
          view.setUint16(layout.start + 28, preset.code, true);
          view.setUint32(layout.start + 70, preset.code, true);
          view.setFloat32(layout.start + 94, preset.storedValue, true);
          addRange(layout.start + 28, 2); addRange(layout.start + 70, 4); addRange(layout.start + 94, 4);
        }
        const shadeColorChanged = requestedTick.shadeColor !== baselineTick.shadeColor
          || requestedTick.shadeOpacity !== baselineTick.shadeOpacity;
        if (requestedTick.shadeToNext && (!baselineTick.shadeToNext || shadeColorChanged)) {
          const fill = appearance.get('PCFF_ATick::fillcolor');
          const fillP6 = appearance.get('PCFF_ATick::fillcolor_p6');
          if (!fill || fill.type !== 1 || fill.bytes?.length !== 4
            || !fillP6 || fillP6.type !== 1 || fillP6.bytes?.length !== 4
            || !fill.bytes.every((byte, index) => byte === fillP6.bytes[index])) {
            throw new Error('Prism shading color mirrors are not represented by matching native properties.');
          }
          const shadeRgb = axisTickRgb(requestedTick.shadeColor);
          const shadeAlpha = Math.round(requestedTick.shadeOpacity * 255 / 100);
          const representedOpacity = shadeAlpha * 100 / 255;
          if (Math.abs(representedOpacity - requestedTick.shadeOpacity) > 0.21) {
            throw new Error('Prism shading opacity exceeds its native 8-bit precision.');
          }
          const rgba = [...shadeRgb, shadeAlpha];
          const partner = view.getUint32(layout.start + 36, true);
          const partnerAppearance = propertyArray[partner];
          const partnerFill = partnerAppearance?.get('PCFF_ATick::fillcolor');
          const partnerFillP6 = partnerAppearance?.get('PCFF_ATick::fillcolor_p6');
          if (!layouts[partner] || partnerFill?.type !== 1 || partnerFill.bytes?.length !== 4
            || partnerFillP6?.type !== 1 || partnerFillP6.bytes?.length !== 4
            || !partnerFill.bytes.every((byte, i) => byte === partnerFillP6.bytes[i])) {
            throw new Error('Prism shading endpoint appearance is not verified.');
          }
          for (const leaf of [fill, fillP6, partnerFill, partnerFillP6]) leaf.bytes.set(rgba);
          for (const endpoint of [layout, layouts[partner]]) {
            putText(endpoint.start + 40, shadeRgb);
            putText(endpoint.start + 78, shadeRgb);
          }
          propertiesChanged = true;
        }
        if (requestedTick.showTick !== (requestedTick.label.length > 0)) {
          throw new Error('Prism additional tick labels cannot be visible without text, or hidden while text remains.');
        }
        const labelObjectId = context.view.getUint16(layout.start + 12, true);
        if (labelObjectId !== 0xffff && baselineTick.label
          && (requestedTick.label !== baselineTick.label || !axisTickValueEqual(requestedTick.value, baselineTick.value))) {
          const generated = context.reader.extractTexts(context.outer).texts.some(item =>
            item.objectId === labelObjectId && item.role === '');
          if (generated) throw new Error('Prism generated tick-label text or position needs its native drawing-object inverse.');
        }
        if (requestedTick.label !== baselineTick.label) putText(mark.start + 10, encodeWindows1252Label(requestedTick.label));
        const numericValue = requestedTick.value;
        const nativeValue = scale?.type === 'log'
          ? Math.log(numericValue) / Math.log(Number(scale.base || 10)) : numericValue;
        if (!Number.isFinite(nativeValue) || (scale?.type === 'log' && numericValue <= 0)) {
          throw new Error('Prism logarithmic additional tick positions must be positive and finite.');
        }
        if (!axisTickValueEqual(requestedTick.value, baselineTick.value)) {
          if (context.view.getFloat64(mark.start, true) !== Number.MAX_VALUE) {
            view.setFloat64(mark.start, nativeValue, true);
            addRange(mark.start, 8);
          }
          view.setFloat64(layout.start + 2, nativeValue, true);
          addRange(layout.start + 2, 8);
        }
        const mode = view.getUint16(mark.start + 8, true);
        if (![1, 3].includes(mode)) throw new Error('Prism additional tick mode is not recognized.');
        const desiredMode = requestedTick.showLine ? 1 : 3;
        if (mode !== desiredMode) {
          view.setUint16(mark.start + 8, desiredMode, true);
          view.setUint16(layout.start + 28, requestedTick.showLine ? 8 : 0, true);
          view.setUint32(layout.start + 70, requestedTick.showLine ? 8 : 0, true);
          addRange(mark.start + 8, 2); addRange(layout.start + 28, 2); addRange(layout.start + 70, 4);
          if (!requestedTick.showLine) {
            view.setFloat32(layout.start + 94, 0, true);
            addRange(layout.start + 94, 4);
          }
        }
        if (requestedTick.showLine) {
          if (!['solid', 'dashed'].includes(requestedTick.linePattern)) {
            throw new Error('Prism additional tick supports verified solid and dashed lines; dotted lines are not yet encoded.');
          }
          if (requestedTick.linePattern !== baselineTick.linePattern) {
            view.setFloat32(layout.start + 90, requestedTick.linePattern === 'dashed' ? -3 : 0, true);
            view.setFloat32(layout.start + 94, requestedTick.linePattern === 'dashed' ? 6 : 0, true);
            addRange(layout.start + 90, 8);
          }
        }
        const colorChanged = requestedTick.lineColor !== baselineTick.lineColor
          || !axisTickValueEqual(requestedTick.lineTransparency, baselineTick.lineTransparency, 'lineTransparency');
        if (colorChanged && requestedTick.showLine) {
          const grid = appearance.get('PCFF_ATick::gridcolor');
          if (!grid || grid.type !== 1 || grid.bytes?.length !== 4) {
            throw new Error('Prism additional tick line color is not represented by its native style property.');
          }
          const rgb = axisTickRgb(requestedTick.lineColor);
          const requestedAlpha = Math.round((100 - requestedTick.lineTransparency) * 255 / 100);
          const alpha = nativeDashed && requestedTick.lineTransparency === 0 ? 16 : requestedAlpha;
          const representedTransparency = nativeDashed && alpha === 16 ? 0 : (1 - alpha / 255) * 100;
          if (Math.abs(representedTransparency - requestedTick.lineTransparency) > 0.21) {
            throw new Error('Prism additional tick transparency must match its native 8-bit opacity steps.');
          }
          grid.bytes.set([...rgb, alpha]);
          if (nativeDashed && requestedTick.showLine) putText(layout.start + 30, rgb);
          propertiesChanged = true;
        }
      }
    }
    let patched = after;
    if (propertiesChanged) {
      const propertyPatch = api.replacePropertyTree(after, context.tree);
      patched = propertyPatch.after;
      ranges.push(...propertyPatch.ranges);
    }
    const verified = api.readAxisAdditionalTicksBaseline(patched, edit.path, options);
    const expected = {
      x: requested.x.map(item => ({ ...item })),
      y: requested.y.map(item => ({ ...item }))
    };
    for (const axis of ['x', 'y']) {
      for (let index = 0; index < expected[axis].length; index += 1) {
        const tick = expected[axis][index];
        if (!tick.shadeToNext) {
          delete tick.shadeEnd;
          tick.shadeColor = AXIS_TICK_STYLE_DEFAULTS.shadeColor;
          tick.shadeOpacity = AXIS_TICK_STYLE_DEFAULTS.shadeOpacity;
          continue;
        }
        if (tick.shadeEnd == null) tick.shadeEnd = expected[axis][index + 1]?.value;
      }
    }
    const effectiveMarks = collection => Object.fromEntries(['x', 'y'].map(axis => [
      axis, collection[axis].map(mark => {
        if (mark.showLine) return mark;
        const {lineWidth, linePattern, lineTransparency, lineColor, ...effective} = mark;
        return effective;
      })
    ]));
    if (!verified.found || !axisTickValueEqual(effectiveMarks(verified.value), effectiveMarks(expected))) {
      throw new Error('Prism additional tick edits failed their semantic readback.');
    }
    return { after: patched, ranges };
  };

  // A global legend control is representable only when every native
  // legend entry has the same effective field. Resolve by drawing/plot
  // identity, never by the label string or positional dataset order.
  function legendTextTargets(reader, outer, texts) {
    const entries = reader.extractSeriesLegendObjects(outer);
    if (!entries?.length || new Set(entries.map(entry => entry.plotObjectId)).size !== entries.length) return [];
    const items = entries.map(entry => texts.texts.find(item =>
      item.ownerDrawingRecordOffset === entry.recordOffset));
    // Both text-owner variants are independently witnessed in native
    // kind-12 legends. The drawing/plot identity and uniform effective
    // style, rather than a title-specific mode bit, authorize these edits.
    return items.every(item => singleTitleRun(item) && [0, 0x8000].includes(item.objectFlags)
      && [null, 1252, 65001].includes(item.codePage)) ? items : [];
  }

  function uniformTextStyleValue(items, field, fonts) {
    const values = items.map(item => {
      if (field === 'fontSize') return Number.isFinite(item.fontSize) && item.fontSize > 0
        ? `${item.fontSize}pt` : undefined;
      if (field === 'fontWeight') return typeof item.bold === 'boolean' ? item.bold ? '700' : '400' : undefined;
      if (field === 'fontStyle') return typeof item.italic === 'boolean' ? item.italic ? 'italic' : 'normal' : undefined;
      if (field === 'fill') return titleColorBaseline(item);
      if (field === 'fontFamily') return titleFamilyBaseline(item, fonts);
      return undefined;
    });
    return values.length && values[0] !== undefined && values.every(value => value === values[0])
      ? { found: true, value: values[0] } : { found: false };
  }

  function replaceTextRecords(current,replacements,ranges){
    replacements.sort((left,right) => right.record.offset - left.record.offset);
    for (const {record,replacement,titleLayout} of replacements) {
      const layoutRecord = titleLayout?.record;
      const delta = replacement.length - record.size;
      const next = new Uint8Array(current.length + delta);
      next.set(current.subarray(0,record.start));
      next.set(replacement,record.start);
      next.set(current.subarray(record.start + record.size),record.start + replacement.length);
      const nextView = new DataView(next.buffer,next.byteOffset,next.byteLength);
      nextView.setUint32(record.offset + 2,replacement.length,true);
      const offset = layoutRecord ? layoutRecord.start + 6 : record.offset;
      if (layoutRecord) {
        nextView.setUint16(offset,replacement.byteLength,true);
        nextView.setUint16(offset + 2,titleLayout.customFlags,true);
      }
      ranges.push({offset,beforeLength:record.start + record.size - offset,
        afterLength:record.start + replacement.length - offset});
      current = next;
    }
    return current;
  }

  function patchSeriesLegendLabels(binary,edits,labelIntent){
    const reader = Shared.prismBinary;
    const before = binary instanceof Uint8Array ? binary : new Uint8Array(binary);
    const outer = reader.parseOuter(before);
    const ranges = [], seen = new Set();
    const replacements = edits.map(edit => {
      const layout = reader.locateSeriesLegendTextLayout(outer,edit,labelIntent);
      const item = layout?.text;
      if (!item || seen.has(item.recordOffset) || item.value !== edit.baseline
        || item.runs?.length !== 1 || item.codePage !== 1252
        || typeof edit.value !== 'string' || !/^[\x20-\x7e]+$/.test(edit.value)
        || edit.value.trim() !== edit.value || edit.value.length > 0xffff) {
        throw new Error('Prism legend text does not match the qualified physical record and provenance.');
      }
      seen.add(item.recordOffset);
      return {record:{start:item.recordStart,size:item.recordSize,offset:item.recordOffset},
        replacement:encodePrismText(edit.value,item.codePage),titleLayout:layout};
    });
    const after = replaceTextRecords(before,replacements,ranges);
    const verified = reader.parseOuter(after);
    for (const edit of edits) {
      const layout = reader.locateSeriesLegendTextLayout(verified,edit,labelIntent);
      if (layout?.text.value !== edit.value) throw new Error('Prism legend text failed readback.');
    }
    return {after,ranges};
  }

  api.patchSourceLegendLabels = function patchSourceLegendLabels(binary,edits){
    return patchSeriesLegendLabels(binary,edits,'source');
  };

  function customLegendTextTarget(path,options){
    const match = /^\/payload\/config\/legendText\/([^/]+)$/.exec(path);
    if (!match || options.sourceFormat !== 'prism' || options.component !== 'scatter'
      || options.tableFormat !== 'xy' || options.dataFormat !== 'y_sd_n') return null;
    return options.legendTextTargets?.[match[1].replace(/~1/g,'/').replace(/~0/g,'~')] || null;
  }

  api.readLegendTextBaseline = function readLegendTextBaseline(binary,path,options = {}){
    const target = customLegendTextTarget(path,options);
    const reader = Shared.prismBinary;
    const layout = target && reader.locateSeriesLegendTextLayout(reader.parseOuter(binary),target,'custom');
    return layout ? {found:true,value:{mode:'custom',text:layout.text.value}} : {found:false};
  };

  api.patchLegendTextFields = function patchLegendTextFields(binary,edits,options = {}){
    const nativeEdits = edits.map(edit => {
      const target = customLegendTextTarget(edit.path,options);
      if (!target || edit.baseline?.mode !== 'custom' || edit.value?.mode !== 'custom') {
        throw new Error('Prism legend text requires an existing qualified custom occurrence; mode conversion is not supported.');
      }
      return {...target,baseline:edit.baseline.text,value:edit.value.text};
    });
    return patchSeriesLegendLabels(binary,nativeEdits,'custom');
  };

  api.patchTextFields = function patchTextFields(binary, edits, options = {}) {
    const reader = Shared.prismBinary;
    const before = binary instanceof Uint8Array ? binary : new Uint8Array(binary);
    const outer = reader?.parseOuter?.(before);
    const textInfo = outer && reader.extractTexts(outer);
    const originalTitles = textInfo?.titleTextObjects;
    const legends = outer ? legendTextTargets(reader, outer, textInfo) : [];
    const titleSlots = Math.max(3, originalTitles?.length || 0);
    const originalTexts = originalTitles && [...Array.from({ length: titleSlots }, (_, index) => originalTitles[index]), ...legends];
    if (!originalTitles?.length) {
      throw new Error('Prism graph title records are not recognized.');
    }
    let current = new Uint8Array(before);
    const roles = { graphTitle: 0, xTitle: 1, yTitle: 2 };
    const textEdits = [];
    const styleEdits = [];
    const inlineStyleEdits = [];
    const visibilityEdits = [];
    const ranges = [];
    for (const edit of Array.isArray(edits) ? edits : []) {
      const path = String(edit?.path || '');
      let match = /^\/payload\/config\/(title|xLabel|yLabel)$/.exec(path);
      if (match) {
        const role = { title: 'graphTitle', xLabel: 'xTitle', yLabel: 'yTitle' }[match[1]];
        textEdits.push({ ...edit, index: roles[role] });
        continue;
      }
      match = /^\/payload\/config\/fontStyles\/__legend__\/(fontSize|fontWeight|fontStyle|fill|fontFamily)$/.exec(path);
      if (match) {
        const baseline = uniformTextStyleValue(legends, match[1], options.fontTable?.fonts);
        if (!baseline.found) throw new Error('Prism legend entries do not have one verified style.');
        if (match[1] === 'fontFamily' && (typeof baseline.value !== 'string'
          || /^(?:symbol|wingdings|webdings)/i.test(baseline.value)
          || /^(?:symbol|wingdings|webdings)/i.test(String(edit.value ?? '')))) {
          throw new Error('Prism legend font must preserve ordinary text glyphs.');
        }
        legends.forEach((_, index) => styleEdits.push({
          ...edit, index: titleSlots + index, field: match[1], legend: true
        }));
        continue;
      }
      match = /^\/payload\/config\/fontStyles\/(graphTitle|xTitle|yTitle)\/(fontSize|fontWeight|hidden|fontStyle|fill|fontFamily)$/.exec(path);
      if (match) {
        (match[2] === 'hidden' ? visibilityEdits : styleEdits)
          .push({ ...edit, index: roles[match[1]], field: match[2] });
        continue;
      }
      match = /^\/payload\/config\/fontStyles\/(graphTitle|xTitle|yTitle)\/inlineSegments\/(\d+)\/style\/(fontWeight|fontStyle|fontSize|fill|fontFamily|baselineShift)$/.exec(path);
      if (match) {
        inlineStyleEdits.push({ ...edit, index: roles[match[1]], runIndex: Number(match[2]), field: match[3] });
        continue;
      }
      throw new Error(`Prism has no verified graph text writer for ${path}.`);
    }

    const initial = originalTexts;
    const styleView = new DataView(current.buffer, current.byteOffset, current.byteLength);
    const titleStyleBits = new Map();
    const insertedProperties = new Map();
    const setTitleProperty = (index, property, value) => {
      const item = initial[index];
      const props = singleTitleRun(item);
      if (!props) throw new Error('Prism title style run is not recognized.');
      if (Object.hasOwn(props, property)) {
        if (props[property] !== value) ranges.push(...writeTextStyleProperty(styleView, item, property, value));
        return;
      }
      const insertions = insertedProperties.get(index) || new Map();
      insertions.set(property, value);
      insertedProperties.set(index, insertions);
    };
    for (const edit of visibilityEdits) {
      const item = initial[edit.index];
      if (!item?.visibilityOffsets || item.visible !== (edit.baseline !== true)
        || ![true, false, null, undefined].includes(edit.value)) {
        throw new Error('Prism title visibility is not recognized or does not match its baseline.');
      }
      if (item.nativeDefaultAxisTitle && edit.value !== true
        && !textEdits.some(text => text.index === edit.index
          && String(text.value ?? '').trim() && String(text.value) !== item.value)) {
        throw new Error('An automatic Prism axis-title placeholder is not a displayed title. Enter actual title text before showing it.');
      }
      for (const offset of item.visibilityOffsets) {
        const flags = styleView.getUint16(offset, true);
        styleView.setUint16(offset, edit.value === true ? flags | 0x0202 : flags & ~0x0202, true);
        ranges.push({ offset, length: 2 });
      }
    }
    const pieTitleEdit = textEdits.find(edit => edit.index === 0);
    const pieRecords = outer.records.filter(record => record.type === 0x80D6);
    if (pieTitleEdit && pieRecords.length === 1) {
      const offset = pieRecords[0].start + 16;
      const flags = styleView.getUint32(offset, true);
      if ((flags & ~15) !== 0) throw new Error('Prism pie display flags are not recognized.');
      styleView.setUint32(offset, String(pieTitleEdit.value ?? '').trim() ? flags | 4 : flags & ~4, true);
      ranges.push({ offset, length: 4 });
    }
    const textEditedIndexes = new Set(textEdits.map(edit => edit.index));
    const titleLayouts = new Map();
    const titleLayoutEdits = [...textEdits,...styleEdits.filter(edit => !edit.legend)];
    for (const index of new Set(titleLayoutEdits.map(edit => edit.index))) {
      const layout = reader.locateTitleTextLayout(outer, initial[index]);
      if (!layout) {
        const error = new Error('Prism title text layout record is not recognized.');
        error.nativePaths = titleLayoutEdits.filter(edit => edit.index === index).map(edit => edit.path);
        throw error;
      }
      titleLayouts.set(index,layout);
    }
    for (const edit of styleEdits) {
      const item = initial[edit.index];
      if (!item || item.styleStart == null) throw new Error('Prism text style record is not located.');
      if (item.runs?.length > 1) throw new Error('Editing mixed Prism title formatting is not supported.');
      const baselineText = String(edit.baseline ?? '').trim();
      const baseline = prismFontSizePoints(baselineText);
      if (edit.field === 'fontSize') {
        const requested = prismFontSizePoints(edit.value);
        if (baseline == null || baseline !== item.fontSize || requested == null) {
          throw new Error('Prism title font size does not match its imported Prism baseline.');
        }
        const millipoints = Math.round(requested * 1000);
        if(requested < 1 || requested > 128 || Math.abs(millipoints - requested * 1000) > 1e-8){
          throw new Error('Prism text size must be between 1 and 128 points with millipoint precision.');
        }
        const pointSize = millipoints / 1000;
        if (pointSize !== item.fontSize) {
          setTitleProperty(edit.index, 1, Math.round(pointSize));
          setTitleProperty(edit.index, 9, millipoints);
        }
      } else if (edit.field === 'fill') {
        const baselineColor = edit.baseline === null ? null : String(edit.baseline ?? '').trim().toLowerCase();
        const requested = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(String(edit.value ?? '').trim());
        if (baselineColor !== titleColorBaseline(item) || !requested || (requested[2] && requested[2].toLowerCase() !== 'ff')) {
          throw new Error('Prism title color is unsupported or does not match its imported baseline.');
        }
        const rgb = requested[1].match(/../g).map(value => parseInt(value, 16));
        const packed = (0xff000000 | (rgb[2] << 16) | (rgb[1] << 8) | rgb[0]) >>> 0;
        setTitleProperty(edit.index, 8, packed);
      } else if (edit.field === 'fontFamily') {
        const requested = String(edit.value ?? '').trim();
        const baseline = edit.baseline === null ? null : String(edit.baseline ?? '').trim();
        const fonts = options.fontTable?.fonts;
        const exactMatches = fonts?.filter(font => font.id > 0 && font.name === requested && font.usableFamilyName) || [];
        if (!requested || baseline !== titleFamilyBaseline(item, fonts) || exactMatches.length !== 1) {
          throw new Error('Prism title font family is unresolved or does not match its imported baseline.');
        }
        setTitleProperty(edit.index, 0, exactMatches[0].id);
      } else if (edit.field === 'fontWeight' || edit.field === 'fontStyle') {
        if (!singleTitleRun(item) || typeof item.bold !== 'boolean' || typeof item.italic !== 'boolean') {
          throw new Error('Prism title emphasis is not recognized.');
        }
        const baselineBold = /^(?:700|bold)$/i.test(baselineText);
        let bits = titleStyleBits.get(edit.index);
        if (bits == null) bits = (item.bold ? 1 : 0) | (item.italic ? 2 : 0);
        if (edit.field === 'fontWeight') {
          const requested = String(edit.value ?? '').trim().toLowerCase();
          const requestedBold = requested === '700' || requested === 'bold';
          if (!/^(?:400|700|normal|bold)$/i.test(String(edit.value ?? '').trim())
            || baselineBold !== item.bold) throw new Error('Prism title boldness baseline does not match.');
          bits = (bits & 2) | (requestedBold ? 1 : 0);
        } else {
          const baselineItalic = /^italic$/i.test(baselineText);
          const requested = String(edit.value ?? '').trim().toLowerCase();
          if (!/^(?:normal|italic)$/i.test(String(edit.value ?? '').trim())
            || baselineItalic !== item.italic) throw new Error('Prism title italic baseline does not match.');
          bits = (bits & 1) | (requested === 'italic' ? 2 : 0);
        }
        titleStyleBits.set(edit.index, bits);
      }
    }
    const inlineStyleRecords = new Map();
    const inlineRunBits = new Map();
    const inlineProperty = {fontFamily:0,fontSize:9,fontWeight:2,fontStyle:2,fill:8,baselineShift:7};
    const requestedInlineProperties = new Set(inlineStyleEdits.map(edit=>
      `${edit.index}:${edit.runIndex}:${inlineProperty[edit.field]}`));
    for (const edit of inlineStyleEdits) {
      const item = initial[edit.index];
      const runs = resolvedTitleRuns(reader, item, options.fontTable?.fonts);
      const run = runs?.[edit.runIndex];
      if (!item || !run || runs.length < 2 || item.activeTextRunCount !== item.runs?.length
        || runs.length !== item.activeTextRunCount || ![null, 1252, 65001].includes(item.codePage)
        || runs.some(value => String(value.family || '').trim().toLowerCase() === 'symbol')) {
        throw new Error('Prism mixed title runs are not an unambiguous editable profile.');
      }
      const baseline = edit.baseline;
      let property, value;
      if (edit.field === 'fontWeight' || edit.field === 'fontStyle') {
        const isBold = edit.field === 'fontWeight';
        const current = isBold ? run.bold : run.italic;
        const expected = isBold ? (/^(?:700|bold)$/i.test(String(baseline)))
          : /^italic$/i.test(String(baseline));
        const requestedText = String(edit.value ?? '').trim();
        if (typeof current !== 'boolean' || current !== expected
          || (isBold ? !/^(?:400|700|normal|bold)$/i.test(requestedText)
            : !/^(?:normal|italic)$/i.test(requestedText))) {
          throw new Error('Prism mixed title emphasis does not match its baseline.');
        }
        const bitKey = `${edit.index}:${edit.runIndex}`;
        const oldBits = inlineRunBits.get(bitKey) ?? ((run.bold ? 1 : 0) | (run.italic ? 2 : 0));
        const requested = isBold ? (/^(?:700|bold)$/i.test(requestedText) ? 1 : 0)
          : (/^italic$/i.test(requestedText) ? 2 : 0);
        property = 2; value = isBold ? ((oldBits & 2) | requested) : ((oldBits & 1) | requested);
        inlineRunBits.set(bitKey, value);
      } else if (edit.field === 'fontFamily') {
        const requested = String(edit.value ?? '').trim();
        const exactMatches = options.fontTable?.fonts?.filter(font => font.id > 0 && font.name === requested && font.usableFamilyName) || [];
        if (edit.runIndex < 1 || !requested || !Number.isInteger(run.fontId) || run.fontId <= 0
          || run.status !== 'resolved-storage-reference' || baseline !== run.family
          || exactMatches.length !== 1 || exactMatches[0].id <= 0) {
          throw new Error('Prism mixed title font family is unresolved or does not match its baseline.');
        }
        property = 0; value = exactMatches[0].id;
      } else if (edit.field === 'fontSize') {
        const points = prismFontSizePoints(edit.value);
        if (run.script !== 'normal' || prismFontSizePoints(baseline) !== run.fontSize
          || !Number.isFinite(run.fontSize) || !Number.isInteger(points) || points < 1 || points > 128) {
          throw new Error('Prism mixed title font size is unsupported or does not match its baseline.');
        }
        property = 9;
        value = Math.round(points * 1000);
      } else if (edit.field === 'fill') {
        const current = run.color?.opacity === 1 ? run.color.hex?.toLowerCase() : undefined;
        const requested = String(edit.value ?? '').trim().toLowerCase();
        const missingSourceColor = run.color == null && baseline == null
          && !Object.hasOwn(item.runs[edit.runIndex]?.properties || {}, 4)
          && !Object.hasOwn(item.runs[edit.runIndex]?.properties || {}, 8);
        if ((!missingSourceColor && (!current || current !== String(baseline ?? '').trim().toLowerCase()))
          || !/^#[\da-f]{6}$/.test(requested)) {
          throw new Error('Prism mixed title color is unresolved or not opaque.');
        }
        const rgb = [1, 3, 5].map(offset => parseInt(requested.slice(offset, offset + 2), 16));
        property = 8; value = (0xff000000 | (rgb[2] << 16) | (rgb[1] << 8) | rgb[0]) >>> 0;
      } else {
        const scripts = { baseline: 0, super: 1, sub: 0xffffffff };
        const scriptBaseline = run.script === 'normal' ? 'baseline'
          : run.script === 'superscript' ? 'super' : run.script === 'subscript' ? 'sub' : null;
        if (scriptBaseline == null || baseline !== scriptBaseline || !Object.hasOwn(scripts, String(edit.value))) {
          throw new Error('Prism mixed title script is unresolved or does not match its baseline.');
        }
        property = 7; value = scripts[String(edit.value)];
      }
      let entry = inlineStyleRecords.get(edit.index);
      if (!entry) {
        const record = outer.records.find(record => record.offset === item.styleOffset);
        const style = record && reader.parseTextStyle(current, record);
        if (!style || style.runs.length !== runs.length
          || style.runs.some((nativeRun, index) => nativeRun.start !== item.runs[index].start)) {
          throw new Error('Prism mixed title run boundaries do not match native text.');
        }
        entry = { record, style };
        inlineStyleRecords.set(edit.index, entry);
      }
      entry.style.runs[edit.runIndex].properties.set(property, value);
      const following = requestedInlineProperties.has(`${edit.index}:${edit.runIndex+1}:${property}`)
        ? null : entry.style.runs[edit.runIndex + 1]?.properties;
      const followingSource = runs[edit.runIndex + 1];
      if (edit.field === 'fontSize') {
        entry.style.runs[edit.runIndex].properties.set(1, Math.round(value / 1000));
        if (following && !following.has(1) && !following.has(9)) {
          const sourceSize = followingSource.fontSize;
          if (!Number.isFinite(sourceSize)) throw new Error('Prism mixed title font size inheritance is unresolved.');
          following.set(1, Math.round(sourceSize));
          following.set(9, Math.round(sourceSize * 1000));
        }
      }
      if (edit.field === 'fontFamily' && following && !following.has(0)) {
        if (!Number.isInteger(followingSource.fontId) || followingSource.fontId <= 0) {
          throw new Error('Prism mixed title family inheritance cannot be preserved safely.');
        }
        following.set(0, followingSource.fontId);
      }
      if (edit.field === 'baselineShift' && following && !following.has(7)) {
        if (![0, 1, 0xffffffff].includes(followingSource.scriptCode)) {
          throw new Error('Prism mixed title script inheritance is unresolved.');
        }
        following.set(7, followingSource.scriptCode);
      }
      if (property === 2 && following && !following.has(2)) {
        if (![0, 1, 2, 3].includes(followingSource.weightCode)) {
          throw new Error('Prism mixed title emphasis inheritance is unresolved.');
        }
        following.set(2, followingSource.weightCode);
      }
      if (edit.field === 'fill' && following && !following.has(4) && !following.has(8)) {
        const rgba = followingSource.color?.rgba;
        if (!rgba) throw new Error('Prism mixed title inherits an unresolved color in the following run.');
        const [red, green, blue, alpha] = rgba;
        following.set(8, ((alpha << 24) | (blue << 16) | (green << 8) | red) >>> 0);
      }
    }
    for (const [index, bits] of titleStyleBits) setTitleProperty(index, 2, bits);
    // A title can be edited by formatting alone. It still needs Prism's
    // custom-text marker; otherwise Prism can keep rendering the generated
    // title even though the associated style record changed successfully.
    for (const index of new Set(styleEdits.filter(edit => !edit.legend).map(edit => edit.index))) {
      if (textEditedIndexes.has(index)) continue;
      const {record:layoutRecord,customFlags} = titleLayouts.get(index);
      const currentView = new DataView(current.buffer, current.byteOffset, current.byteLength);
      currentView.setUint16(layoutRecord.start + 8, customFlags, true);
      ranges.push({ offset: layoutRecord.start + 8, length: 2 });
    }

    // Text and style replacements share one set of source coordinates.
    // Prepare both from the fixed-width edit stage before resizing anything.
    const replacements = textEdits.map(edit => {
      const item = initial[edit.index];
      if (!item) throw new Error('Prism title text record is not located.');
      const value = String(edit.value ?? '');
      if (item.runs?.length > 1) throw new Error('Editing mixed-format Prism title text is not supported.');
      if (String(edit.baseline ?? '') !== item.value) {
        throw new Error('Prism graph title baseline does not match its source record.');
      }
      let codePage = item.codePage;
      let replacement;
      if (codePage === 1252) {
        try {
          replacement = encodePrismText(value, codePage);
        } catch (error) {
          if (error?.message !== 'This title contains a character that Prism Windows text cannot encode.') throw error;
          codePage = 65001;
          replacement = encodePrismText(value, codePage);
          setTitleProperty(edit.index, 10, codePage);
        }
      } else {
        replacement = encodePrismText(value, codePage);
      }
      if (replacement.byteLength > 0xffff) {
        throw new Error('Prism graph title exceeds its supported text-length field.');
      }
      return { record: { start: item.recordStart, size: item.recordSize, offset: item.recordOffset },
        replacement, titleLayout: titleLayouts.get(edit.index) };
    });
    for (const { record, style } of inlineStyleRecords.values()) {
      replacements.push({ record, replacement: reader.serializeTextStyle(style) });
    }
    for (const [index, insertions] of insertedProperties) {
      const record = outer.records.find(item => item.offset === initial[index].styleOffset);
      const owner = record && outer.nodes.get(record.offset)?.parent;
      const style = record && reader.parseTextStyle(current, record);
      if (!style || style.runs.length !== 1 || !owner || ![0x802b, 0x902b].includes(owner.type) || owner.size !== 18
        || styleView.getUint16(owner.start + 2, true) !== style.runs.length) {
        throw new Error('Prism text style owner is not recognized for property insertion.');
      }
      for (const [property, value] of insertions) style.runs[0].properties.set(property, value);
      replacements.push({ record, replacement: reader.serializeTextStyle(style) });
    }
    current = replaceTextRecords(current,replacements,ranges);
    const verified = reader.parseOuter(current);
    const labels = reader.extractTexts(verified).labels;
    const verifiedInfo = reader.extractTexts(verified);
    const verifiedLegends = legendTextTargets(reader, verified, verifiedInfo);
    if (styleEdits.some(edit => edit.legend)) {
      const identity = graph => reader.extractSeriesLegendObjects(graph)?.map(entry => [entry.plotObjectId, entry.label, entry.visible]);
      if (JSON.stringify(identity(outer)) !== JSON.stringify(identity(verified))
        || verifiedLegends.length !== legends.length) throw new Error('Prism legend identity changed during style write.');
    }
    const verifiedTexts = [...Array.from({ length: titleSlots }, (_, index) => verifiedInfo.titleTextObjects[index]), ...verifiedLegends];
    for (const edit of visibilityEdits) {
      if (verifiedTexts[edit.index]?.visible !== (edit.value !== true)) {
        throw new Error('Prism title visibility failed binary readback.');
      }
    }
    for (const edit of textEdits) {
      const label = ['title', 'xLabel', 'yLabel'][edit.index];
      if (labels[label] !== String(edit.value ?? '')) throw new Error('Prism graph title failed binary readback.');
    }
    for (const edit of styleEdits) {
      const item = verifiedTexts[edit.index];
      if (edit.field === 'fontSize' && item.fontSize !== prismFontSizePoints(edit.value)) {
        throw new Error('Prism title font size failed binary readback.');
      }
      if (edit.field === 'fontFamily') {
        const fontId = item.effectiveRuns?.[0]?.fontId;
        const matches = options.fontTable?.fonts?.filter(font => font.id === fontId && font.usableFamilyName) || [];
        if (matches.length !== 1 || matches[0].name !== String(edit.value ?? '').trim()) {
          throw new Error('Prism title font family failed binary readback.');
        }
      }
      if (edit.field === 'fill' && titleColorBaseline(item) !== String(edit.value).trim().slice(0, 7).toLowerCase()) {
        throw new Error('Prism title color failed binary readback.');
      }
      if (edit.field === 'fontWeight' && item.bold !== (/^(?:700|bold)$/i.test(String(edit.value).trim()))) {
        throw new Error('Prism title boldness failed binary readback.');
      }
      if (edit.field === 'fontStyle' && item.italic !== (/^italic$/i.test(String(edit.value).trim()))) {
        throw new Error('Prism title italic failed binary readback.');
      }
    }
    for (const edit of inlineStyleEdits) {
      const run = resolvedTitleRuns(reader, verifiedTexts[edit.index], options.fontTable?.fonts)[edit.runIndex];
      if (!run) throw new Error('Prism mixed title style failed run readback.');
      const actual = edit.field === 'fontFamily' ? run.family
        : edit.field === 'fontWeight' ? (run.bold ? '700' : '400')
          : edit.field === 'fontStyle' ? (run.italic ? 'italic' : 'normal')
            : edit.field === 'fontSize' ? `${run.fontSize}pt`
            : edit.field === 'fill' ? run.color?.opacity === 1 ? run.color.hex.toLowerCase() : null
              : run.script === 'normal' ? 'baseline'
                : run.script === 'superscript' ? 'super' : run.script === 'subscript' ? 'sub' : run.script;
      const expected = edit.field === 'fontWeight' ? (/^(?:700|bold)$/i.test(String(edit.value)))
        ? '700' : '400'
        : edit.field === 'fontFamily' ? String(edit.value).trim()
          : edit.field === 'fontSize' ? `${prismFontSizePoints(edit.value)}pt`
          : edit.field === 'fill' ? String(edit.value).trim().toLowerCase()
            : String(edit.value).trim().toLowerCase();
      if (String(actual).toLowerCase() !== String(expected).toLowerCase()) {
        throw new Error(`Prism mixed title ${edit.field} failed run readback (${String(actual)} != ${String(expected)}).`);
      }
    }
    for (const [index, sourceLayout] of titleLayouts) {
      const layout = reader.locateTitleTextLayout(verified, verifiedTexts[index]);
      if (!layout || layout.flags !== sourceLayout.customFlags) {
        const error = new Error('Prism title layout mode or length mirror failed binary readback.');
        error.nativePaths = titleLayoutEdits.filter(edit => edit.index === index).map(edit => edit.path);
        throw error;
      }
    }
    return { after: current, ranges, lengthChanged: current.length !== before.length };
  };

  api.readTextBaseline = function readTextBaseline(binary, path, options = {}) {
    const reader = Shared.prismBinary;
    const outer = reader?.parseOuter?.(binary);
    const textInfo = outer && reader.extractTexts(outer);
    const legend = /^\/payload\/config\/fontStyles\/__legend__\/(fontSize|fontWeight|fontStyle|fill|fontFamily)$/.exec(String(path || ''));
    if (legend) return outer
      ? uniformTextStyleValue(legendTextTargets(reader, outer, textInfo), legend[1], options.fontTable?.fonts)
      : { found: false };
    const texts = textInfo?.titleTextObjects;
    if (!Array.isArray(texts) || !texts.length) return { found: false };
    const roles = { title: 0, xLabel: 1, yLabel: 2, graphTitle: 0, xTitle: 1, yTitle: 2 };
    let match;
    match = /^\/payload\/config\/fontStyles\/(graphTitle|xTitle|yTitle)\/inlineSegments\/(\d+)\/style\/(fontWeight|fontStyle|fontSize|fill|fontFamily|baselineShift)$/.exec(String(path || ''));
    if (match) {
      const item = texts[roles[match[1]]];
      const runs = resolvedTitleRuns(reader, item, options.fontTable?.fonts);
      const run = runs?.[Number(match[2])];
      if (!run || runs.length < 2 || item.activeTextRunCount !== item.runs?.length
        || runs.length !== item.activeTextRunCount || ![null, 1252, 65001].includes(item.codePage)
        || runs.some(value => String(value.family || '').trim().toLowerCase() === 'symbol')) return { found: false };
      if (match[3] === 'fontFamily') return Number(match[2]) > 0
        && Number.isInteger(run.fontId) && run.fontId > 0
        && run.status === 'resolved-storage-reference' && typeof run.family === 'string'
        ? { found: true, value: run.family } : { found: false };
      if (match[3] === 'fontWeight') return typeof run.bold === 'boolean'
        ? { found: true, value: run.bold ? '700' : '400' } : { found: false };
      if (match[3] === 'fontStyle') return typeof run.italic === 'boolean'
        ? { found: true, value: run.italic ? 'italic' : 'normal' } : { found: false };
      if (match[3] === 'fontSize') return run.script === 'normal' && Number.isFinite(run.fontSize)
        ? { found: true, value: `${run.fontSize}pt` } : { found: false };
      if (match[3] === 'fill') return run.color?.opacity === 1
        ? { found: true, value: run.color.hex.toLowerCase() }
        : run.color == null && !Object.hasOwn(item.runs[Number(match[2])]?.properties || {}, 4)
          && !Object.hasOwn(item.runs[Number(match[2])]?.properties || {}, 8)
          ? { found: true, value: null } : { found: false };
      return ['normal', 'superscript', 'subscript'].includes(run.script)
        ? { found: true, value: run.script === 'superscript' ? 'super'
          : run.script === 'subscript' ? 'sub' : 'baseline' } : { found: false };
    }
    match = /^\/payload\/config\/(title|xLabel|yLabel)$/.exec(String(path || ''));
    if (match) {
      const value = texts[roles[match[1]]]?.value;
      return typeof value === 'string' ? { found: true, value } : { found: false };
    }
    match = /^\/payload\/config\/fontStyles\/(graphTitle|xTitle|yTitle)\/(fontSize|fontWeight|hidden|fontStyle|fill|fontFamily)$/.exec(String(path || ''));
    if (!match) return { found: false };
    const text = texts[roles[match[1]]];
    if (!text) return { found: false };
    if (match[2] === 'hidden') {
      return text.visibilityOffsets ? { found: true, value: !text.visible } : { found: false };
    }
    return uniformTextStyleValue([text], match[2], options.fontTable?.fonts);
  };

  function writeTextStyleProperty(view, item, property, value) {
    const count = view.getUint16(item.styleStart + 2, true);
    const ranges = [];
    for (let index = 0; index < count; index += 1) {
      const offset = item.styleStart + 8 + index * 6;
      if (view.getUint16(offset, true) !== property) continue;
      view.setUint32(offset + 2, value, true);
      ranges.push({ offset: offset + 2, length: 4 });
    }
    if (!ranges.length) throw new Error(`Prism text style property ${property} is not present.`);
    return ranges;
  }

  function prismFontSizePoints(value) {
    const match = /^(\d+(?:\.\d+)?)\s*(pt|px)?$/i.exec(String(value ?? '').trim());
    if (!match) return null;
    const size = Number(match[1]);
    if (!(size > 0) || !Number.isFinite(size)) return null;
    const points = match[2]?.toLowerCase() === 'px' ? size * 72 / 96 : size;
    const millipoints = Math.round(points * 1000);
    // Remove only arithmetic noise from px/pt conversion, never a user value
    // requiring finer precision than the native millipoint representation.
    return Math.abs(millipoints - points * 1000) <= 1e-8 ? millipoints / 1000 : points;
  }

  function encodePrismText(value, codePage) {
    if (codePage == null || codePage === 65001) {
      const encoded = new TextEncoder().encode(value);
      if (new TextDecoder('utf-8').decode(encoded) !== value) {
        throw new Error('Prism graph title contains invalid Unicode text.');
      }
      return encoded;
    }
    if (codePage !== 1252) throw new Error(`Prism text code page ${codePage} is not supported for writing.`);
    const special = new Map([[0x20AC,0x80],[0x201A,0x82],[0x0192,0x83],[0x201E,0x84],[0x2026,0x85],
      [0x2020,0x86],[0x2021,0x87],[0x02C6,0x88],[0x2030,0x89],[0x0160,0x8A],[0x2039,0x8B],[0x0152,0x8C],
      [0x017D,0x8E],[0x2018,0x91],[0x2019,0x92],[0x201C,0x93],[0x201D,0x94],[0x2022,0x95],[0x2013,0x96],
      [0x2014,0x97],[0x02DC,0x98],[0x2122,0x99],[0x0161,0x9A],[0x203A,0x9B],[0x0153,0x9C],[0x017E,0x9E],[0x0178,0x9F]]);
    const output = [];
    for (const character of value) {
      const code = character.codePointAt(0);
      const byte = code <= 0x7F || (code >= 0xA0 && code <= 0xFF) ? code : special.get(code);
      if (byte == null) throw new Error('This title contains a character that Prism Windows text cannot encode.');
      output.push(byte);
    }
    return Uint8Array.from(output);
  }

  function colorBytes(value) {
    const rgba = Array.isArray(value) ? value
      : (value && typeof value === 'object' && Array.isArray(value.rgba) ? value.rgba : null);
    if (rgba) {
      const bytes = rgba.map(Number);
      return bytes.length === 4 && bytes.every(item => Number.isInteger(item) && item >= 0 && item <= 255)
        ? bytes : null;
    }
    const text = String(value ?? '').trim().toLowerCase();
    const named = { black: '#000000', white: '#ffffff', red: '#ff0000', blue: '#0000ff',
      green: '#008000', gray: '#808080', grey: '#808080', transparent: '#00000000' };
    const normalized = named[text] || text;
    let match = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(normalized);
    if (match) {
      let digits = match[1];
      if (digits.length <= 4) digits = [...digits].map(character => character + character).join('');
      if (digits.length === 6) digits += 'ff';
      return [0, 2, 4, 6].map(index => parseInt(digits.slice(index, index + 2), 16));
    }
    match = /^rgba?\(\s*([^)]*)\s*\)$/.exec(normalized);
    if (!match) return null;
    const channels = match[1].replace(/\s*\/\s*/g, ',').split(/[\s,]+/).filter(Boolean);
    if (channels.length < 3 || channels.length > 4) return null;
    const rgb = channels.slice(0, 3).map(channel => {
      const percent = channel.endsWith('%');
      const numeric = Number(percent ? channel.slice(0, -1) : channel);
      return Number.isFinite(numeric) ? Math.round(percent ? numeric * 2.55 : numeric) : NaN;
    });
    const alphaToken = channels[3] ?? '1';
    const alphaPercent = alphaToken.endsWith('%');
    const alphaValue = Number(alphaPercent ? alphaToken.slice(0, -1) : alphaToken);
    const alpha = Math.round((alphaPercent ? alphaValue / 100 : alphaValue) * 255);
    const bytes = [...rgb, alpha];
    return bytes.every(item => Number.isInteger(item) && item >= 0 && item <= 255) ? bytes : null;
  }

  function sameColor(left, right) {
    const a = colorBytes(left), b = colorBytes(right);
    return Boolean(a && b && a.every((value, index) => value === b[index]));
  }
  api.sameColor = sameColor;

  function encodeSeriesFillPattern(nativeCode) {
    if (!Number.isInteger(nativeCode) || nativeCode < 1 || nativeCode > 20) {
      throw new Error('Prism fill pattern is not recognized.');
    }
    const modern = new Uint8Array(2), legacy = new Uint8Array(2);
    new DataView(modern.buffer).setUint16(0, nativeCode, true);
    new DataView(legacy.buffer).setUint16(0, Math.min(nativeCode, 16), true);
    return { modern, legacy };
  }

  const boxBorderPixels = strokeWidthToCssPixels;

  // Graphitix labels are UI keys. Resolve them only against the retained
  // source's dataset IDs/titles, never the currently visible chart order.
  function graphStyleContext(binary, options = {}) {
    const reader = Shared.prismBinary;
    const bytes = binary instanceof Uint8Array ? binary : new Uint8Array(binary);
    const outer = reader.parseOuter(bytes);
    const frame = outer && reader.extractZvalFrame(outer);
    if (!outer) throw new Error('Prism graph records are not recognized.');
    if (!frame && outer.records.some(record => record.type === 0x0852)) {
      throw new Error('Prism graph properties are not recognized.');
    }
    const pako = global.pako || globalThis.pako;
    const properties = new Uint8Array(frame?.expanded || 0);
    let position = 0;
    const inflater = frame ? new pako.Inflate() : null;
    if (inflater) {
      inflater.onData = chunk => {
        if (chunk.length > properties.length - position) throw new Error('Prism graph properties exceed their declared size.');
        properties.set(chunk, position);
        position += chunk.length;
      };
      inflater.push(frame.payload, true);
      if (inflater.err || position !== frame.expanded) throw new Error('Prism graph properties have an invalid size.');
    }
    const tree = frame ? reader.parsePropertyTree(properties) : null;
    const objects = tree instanceof Map ? tree.get('SEDObject_Array') : null;
    const plots = (Array.isArray(objects) ? objects : []).filter(item => item instanceof Map
      && item.get('XYPlot_Map') instanceof Map).map(item => item.get('XYPlot_Map'));
    const raw = reader.locateSeriesStyleFields(outer);
    const physicalMarkerProfile = options.physicalMarkerSize
      ? reader.extractCalibratedXYMarkerProfile(outer) : null;
    if(options.physicalMarkerSize && physicalMarkerProfile?.component !== options.component){
      throw new Error('Prism physical marker source profile is not verified.');
    }
    const fields = frame ? reader.locateSeriesPlotColorFields(outer, tree, properties) : null;
    const labels = Array.isArray(options.seriesLabels) ? options.seriesLabels : [];
    const slices = plots.map(plot => plot.get('PCFF_PieSlice_Array')).filter(Array.isArray);
    return { bytes, outer, properties, tree, plots, raw, fields, labels, slices, physicalMarkerProfile,
      options, reader, view: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength) };
  }

  function xyConnectLinesTarget(context, index) {
    if (context.options.component !== 'line' || !['prism', 'pzfx'].includes(context.options.sourceFormat)
      || context.options.tableFormat !== 'xy' || context.options.dataFormat !== 'y_replicates'
      || !Number.isInteger(index) || index < 0) {
      throw new Error('Prism XY connection visibility is not supported for this graph.');
    }
    const modes = context.reader.extractSeriesPlotModes(context.outer) || [];
    const connections = context.reader.extractSeriesConnections(context.outer) || [];
    const mode = modes.find(item => item.dataSetIndex === index);
    const connection = connections.find(item => item.dataSetIndex === index);
    const raw = context.raw?.[index];
    const plotRecords = context.outer.records.filter(record => record.type === 0x8028
      && context.view.getUint16(record.start, true) === mode?.plotObjectId);
    if (!mode || !connection || !raw || String(mode.plotObjectId) !== String(connection.plotObjectId)
      || mode.mode !== 0 || mode.presentationCode !== 2 || !mode.individualValues
      || !['means', 'replicates'].includes(mode.xyIndividualConnection)
      || plotRecords.length !== 1 || plotRecords[0].size !== 144
      || ![0, 1].includes(context.view.getUint8(plotRecords[0].start + 64))
      || context.view.getUint32(raw.styleRecordStart + 8, true) !== Number(connection.connectLines)
      || context.view.getUint8(plotRecords[0].start + 64) !== Number(connection.connectLines)) {
      throw new Error('Prism XY connection visibility has no verified per-plot target.');
    }
    return { kind: 'xyConnectLines', index, offset: plotRecords[0].start + 64,
      activeOffset: raw.styleRecordStart + 8 };
  }

  function xyErrorWidthTargets(context) {
    if (!['line', 'scatter'].includes(context.options.component)
      || context.options.tableFormat !== 'xy' || !['prism', 'pzfx'].includes(context.options.sourceFormat)) {
      throw new Error('Prism XY uncertainty width has no verified source profile.');
    }
    const modes = context.reader.extractSeriesPlotModes(context.outer) || [];
    const visible = modes.filter(mode => mode.xyUncertaintyVisible === true);
    if (!visible.length || modes.some(mode => typeof mode.xyUncertaintyVisible !== 'boolean')
      || visible.some(mode => mode.mode !== 1 || mode.presentationCode !== 4
        || ![1, 2, 3, 4].includes(mode.errorCode) || mode.xyBody)) {
      throw new Error('Prism uncertainty width requires ordinary visible XY error bars.');
    }
    const targets = visible.map(mode => {
      const index = mode.dataSetIndex, raw = context.raw?.[index];
      const code = raw?.errorBarThicknessCode?.value;
      if (!raw || context.view.getUint16(raw.plotRecordStart, true) !== mode.plotObjectId || !Number.isInteger(code) || code < 8
        || context.view.getUint8(raw.styleRecordStart + 153) !== code) {
        throw new Error('Prism XY error-bar width mirrors do not identify one plot.');
      }
      const width = context.reader.locateSeriesStrokeWidth(context.outer, index, 'error');
      if (!width) throw new Error('Prism XY error-bar width representation is not recognized.');
      return { kind: 'errorWidth', index, raw, width };
    });
    if (new Set(targets.map(target => target.index)).size !== targets.length
      || targets.some(target => target.width.points !== targets[0].width.points)) {
      throw new Error('Prism XY error-bar widths are not uniform.');
    }
    return targets;
  }

  // The graph-wide ordinary summary connection control has one value, but
  // Prism stores it on every physical plot. Admit only the complete witnessed
  // uniform active or dormant Point profile, and reuse the per-plot style encoder.
  function summaryConnectionStyleTargets(context, attribute) {
    const {options,reader,outer,tree,raw,fields,view}=context;
    const profile=reader.extractColumnGraphPresentation(outer,tree);
    const style=profile?.summaryConnectionStyle;
    const indices=options.seriesIndices;
    const modes=reader.extractSeriesPlotModes(outer) || [];
    if(options.sourceFormat!=='prism' || options.component!=='box'
      || options.tableFormat!=='grouped' || options.graphType!=='point'
      || profile?.presentation!=='grouped-mean-sd-points'
      || profile.groupLayout!=='superimposed' || !style
      || !reader.locateSummaryConnectionVisibility(outer,tree)
      || !Array.isArray(indices) || indices.length!==modes.length
      || !indices.length || new Set(indices).size!==indices.length
      || !Array.isArray(options.graphDatasetIds) || options.graphDatasetIds.length!==modes.length) {
      throw new Error('Prism summary connections require the complete uniform superimposed Point profile.');
    }
    return modes.map(mode=>{
      const index=mode.dataSetIndex, record=raw?.[index], properties=fields?.[index];
      const width=reader.locateSeriesStrokeWidth(outer,index,'line');
      if(!indices.includes(index) || !record || !properties
        || view.getUint16(record.plotRecordStart,true)!==mode.plotObjectId
        || width?.mode!=='explicit' || width.points!==style.points
        || properties.colors.connectlinecolor?.color?.hex!==style.color
        || properties.colors.connectlinecolor?.color?.opacity!==1) {
        throw new Error('Prism summary connection style has no verified physical plot target.');
      }
      return attribute==='color'
        ? {kind:'color',index,raw:record,fields:properties,color:'connectlinecolor',opaqueOnly:true}
        : {kind:'lineWidth',index,raw:record,fields:properties};
    });
  }

  function graphStyleTarget(context, path) {
    if(context.options.component==='heatmap' && (/^\/payload\/config\/colors\/(?:palette|scale\/(?:min|max))$/.test(path)
      || path==='/payload/config/matrixAppearance/colorBarTickCount'
      || path==='/payload/config/matrixExtentPt'
      || /^\/dataBindings\/0\/computed\/(?:method|rowLabelMode|columnLabelMode|conditionCount)$/.test(path))){
      const {options,reader,outer}=context;
      const evidence=reader.extractGraphFamilyEvidence(outer)?.evidence;
      if(options.sourceFormat!=='prism'||options.tableFormat!=='grouped'||options.dataFormat!=='y_replicates'
        || !evidence?.heatmapReduction || !evidence.heatmapPreset){
        throw new Error('Prism grouped Heatmap quantitative style has no verified native owner.');
      }
      if(path.endsWith('/palette')) return {kind:'heatmapPreset',...evidence.heatmapPreset};
      if(path.endsWith('/colorBarTickCount')) return {kind:'heatmapTickCount',legendTickCount:evidence.heatmapReduction.legendTickCount};
      if(path.endsWith('/conditionCount')||path==='/payload/config/matrixExtentPt'){
        const shape=reader.locateGroupedHeatmapShape(outer);
        if(!shape) throw new Error('Prism grouped Heatmap has no verified condition geometry.');
        return {kind:'heatmapShape',key:path.endsWith('/conditionCount')?'rows':'extentPt',...shape};
      }
      if(path.startsWith('/dataBindings/')) return {kind:'heatmapRecipe',key:path.split('/').pop(),...evidence.heatmapReduction};
      return {kind:'heatmapRangeEndpoint',endpoint:path.endsWith('/min')?'min':'max',...evidence.heatmapReduction};
    }
    if(path==='/payload/config/pointPlot/connectSummaries'){
      const targets=summaryConnectionStyleTargets(context,'color');
      const visibility=context.reader.locateSummaryConnectionVisibility(context.outer,context.tree);
      if(!visibility||visibility.plots.length!==targets.length
        ||!visibility.plots.every(plot=>targets.some(target=>target.index===plot.dataSetIndex
          &&context.view.getUint16(target.raw.plotRecordStart,true)===plot.plotObjectId))){
        throw new Error('Prism summary connection visibility requires every physical plot.');
      }
      return {kind:'summaryConnectionVisibility',...visibility};
    }
    const connectionStyle=/^\/payload\/config\/pointPlot\/connectionStyle\/(color|thickness)$/.exec(path);
    if(connectionStyle) {
      return {kind:'summaryConnectionStyle',targets:summaryConnectionStyleTargets(context,connectionStyle[1])};
    }
    if (path === '/payload/config/errorBarWidth') {
      return { kind: 'xyErrorWidth', targets: xyErrorWidthTargets(context) };
    }
    const legendOccurrence=/^\/payload\/config\/legendMembership\/([^/]+)$/.exec(path);
    if(legendOccurrence){
      const {options,reader,outer}=context;
      const id=legendOccurrence[1].replace(/~1/g,'/').replace(/~0/g,'~');
      const identity=options.legendOccurrenceTargets?.[id];
      if(options.sourceFormat!=='prism' || options.component!=='line' || !identity){
        throw new Error('Prism legend occurrence has no verified source identity.');
      }
      const entries=reader.extractSeriesLegendObjects(outer)?.filter(entry=>
        entry.dataSetIndex===identity.dataSetIndex && entry.plotObjectId===identity.plotObjectId);
      if(entries?.length!==1) throw new Error('Prism legend occurrence has no unique native visibility mirror.');
      return {kind:'legendVisibility',visible:entries[0].visible,entries};
    }
    if (path === '/payload/config/showLegend') {
      const { options, reader, outer } = context;
      if (!['prism', 'pzfx'].includes(options.sourceFormat)
        || !['box', 'line', 'scatter', 'survival'].includes(options.component)) {
        throw new Error('Prism legend visibility is not mapped for this graph.');
      }
      const visible = reader.extractSeriesLegendVisibility(outer);
      const entries = reader.extractSeriesLegendObjects(outer);
      if (typeof visible !== 'boolean' || !entries) {
        throw new Error('Prism legend objects do not have one validated visibility state.');
      }
      return { kind: 'legendVisibility', visible, entries };
    }
    if (path === '/payload/config/groupLayout') {
      const { options, reader, outer } = context;
      const styleFields = ['prism', 'pzfx'].includes(options.sourceFormat) && options.component === 'box'
        && options.tableFormat === 'grouped' && reader.locateGroupedLayoutStyleFields(outer);
      if (!styleFields || !['interleaved', 'separated', 'stacked'].includes(styleFields.groupLayout)) {
        throw new Error('Prism grouped arrangement is not recognized for this graph.');
      }
      return { kind: 'groupedLayout', groupLayout: styleFields.groupLayout,
        styleFields: styleFields.styleFields, flipAxes: styleFields.flipAxes, family: styleFields.family };
    }
    const tickText = /^\/payload\/config\/fontStyles\/(x|y)Tick\/fill$/.exec(path);
    if (tickText) {
      const target = ['prism', 'pzfx'].includes(context.options.sourceFormat)
        && context.reader.locateAxisTickTextColors(context.outer, context.tree)
          ?.[tickText[1] === 'x' ? 'x' : 'primaryY'];
      if (!target) throw new Error('Prism axis tick label color is not verified for this graph.');
      return { kind: 'axisTickTextColor', ...target };
    }
    if (path === '/payload/config/axis/color') {
      const mirrors = ['prism', 'pzfx'].includes(context.options.sourceFormat)
        && context.reader.locateAxisStrokeColorMirrors(context.outer, context.tree);
      if (!mirrors) throw new Error('Prism axis stroke color mirrors are not verified for this graph.');
      return { kind: 'axisColor', mirrors };
    }
    if (/^\/payload\/config\/gridStyle\/(?:color|transparency)$/.test(path)) {
      const { options, reader, outer, tree } = context;
      const mirrors = ['prism', 'pzfx'].includes(options.sourceFormat)
        && ['line', 'scatter'].includes(options.component)
        && options.tableFormat === 'xy' && reader.locateAxisGridColorMirrors(outer, tree);
      if (!mirrors) throw new Error('Prism grid color requires matching X/Y colors on a supported XY graph.');
      return { kind: 'axisGridColor', attribute: path.endsWith('/transparency') ? 'transparency' : 'color', mirrors };
    }
    if (path === '/payload/config/barSummary') {
      const { reader, outer, options, view } = context;
      const column = options.tableFormat === 'column';
      const grouped = options.tableFormat === 'grouped';
      const graph = reader.extractColumnGraphPresentation(outer);
      const points = reader.extractColumnPointMode(outer);
      const plots = outer.records.filter(record => record.type === 0x8028);
      const modes = reader.extractSeriesPlotModes(outer);
      const metric = modes?.[0]?.barSummary;
      const direction = { 0: 'upper', 2: 'both' }[modes?.[0]?.errorDirectionCode];
      const presentations = outer.records.filter(record => record.type === 0x009e && record.depth === 2 && record.size === 142);
      const selector = presentations[0];
      // Only raw replicate Bar profiles independently rendered and recalculated
      // by native Prism. The per-plot metric and graph selector must agree.
      if (!['prism','pzfx'].includes(options.sourceFormat) || options.component !== 'box'
        || !(column && options.dataFormat === 'y_single' || grouped && options.dataFormat === 'y_replicates')
        || graph?.graphType !== 'bar' || typeof graph.flipAxes !== 'boolean'
        || reader.extractAxisScales(outer)?.[graph.flipAxes ? 'x' : 'primaryY']?.type !== 'linear'
        || !verifiedBarMetrics.includes(metric) || !direction
        || !plots.length || modes.length !== plots.length || plots.some(record => record.size !== 144)
        || presentations.length !== 1
        || view.getUint8(selector.start + 12) !== reader.columnIndividualSummaries[metric].presentationCode
        || (column && !(points === 'none' && direction === 'upper' || points === 'overlay' && direction === 'both'))
        || (grouped && (points !== 'none' || !['interleaved','separated','stacked'].includes(graph.groupLayout)
          || ((graph.flipAxes || graph.groupLayout === 'stacked') && direction !== 'upper')))
        || modes.some(mode => mode.mode !== 1 || mode.barSummary !== metric
          || mode.errorDirectionCode !== modes[0].errorDirectionCode
          || mode.presentationCode !== (column && points === 'overlay' ? 2 : 5)
          || mode.drawFlagsWord !== ((grouped ? 14 : 12) | (graph.flipAxes ? 0x8000 : 0))
          || (column ? mode.presentationFlags !== 2048 : ![0,2048].includes(mode.presentationFlags)))) {
        throw new Error('This Prism raw Bar metric profile is not verified.');
      }
      return { kind: 'barSummary', metric, direction, plots, selector, column, points,
        groupLayout: graph.groupLayout, flipped: graph.flipAxes };
    }
    if (path === '/payload/config/individualSummary') {
      const { reader, outer, options, view } = context;
      const flipped = reader.extractColumnFlipAxes(outer);
      const valueAxis = flipped ? 'x' : 'y';
      const scale = reader.extractAxisScales(outer)?.[flipped ? 'x' : 'primaryY'];
      const supportedScale = scale?.type === 'linear'
        || (flipped === false && scale?.type === 'log' && [2, 10].includes(scale.base));
      if (!['prism', 'pzfx'].includes(options.sourceFormat) || options.component !== 'box' || options.tableFormat !== 'column'
        || options.dataFormat !== 'y_single' || reader.extractColumnGraphType(outer) !== 'strip'
        || typeof flipped !== 'boolean' || !supportedScale) {
        throw new Error('This Prism individual-value graph layout is not supported.');
      }
      const plots = outer.records.filter(record => record.type === 0x8028);
      const modes = reader.extractSeriesPlotModes(outer);
      const graph = outer.records.filter(record => record.type === 0x0013 && record.depth === 2 && record.size === 48);
      const presentation = outer.records.filter(record => record.type === 0x009e && record.depth === 2 && record.size === 142);
      const summary = modes?.[0]?.columnSummary;
      const profile = reader.columnIndividualSummaries[summary];
      const alternateFlag = modes?.[0]?.presentationFlags & 1;
      const presentationCode = presentation.length === 1 ? view.getUint8(presentation[0].start + 12) : null;
      // The paired native atlas graphs retain older presentation defaults
      // until their summary is edited. Their plot records still agree on
      // geometric-mean CI. Admit the exact observed contextual selectors,
      // not arbitrary disagreement between plot and presentation records.
      const legacyGeometricCI = !flipped && summary === 'geo-mean-ci'
        && ((scale.code === 0 && !alternateFlag && presentationCode === 132)
          || (scale.code === 1 && alternateFlag === 1 && presentationCode === 134));
      if (!profile || modes.length !== plots.length || modes.some(mode => mode.columnSummary !== summary
        || mode.errorDirectionCode !== 2 || (mode.presentationFlags & 1) !== alternateFlag)
        || (alternateFlag && (flipped || !reader.columnIndividualSummarySupportsAlternateFlag(summary, scale)))
        || modes.some(mode => Boolean(mode.drawFlagsWord & 0x8000) !== flipped)
        || graph.length !== 1 || presentation.length !== 1
        || (presentationCode !== profile.presentationCode && !legacyGeometricCI)) {
        throw new Error('The native individual-value summary records disagree.');
      }
      return { kind: 'columnIndividualSummary', summary, plots, presentation: presentation[0],
        alternateFlag, scale, valueAxis, flipped };
    }
    if (String(path || '') === '/payload/config/chartType' && context.options.component === 'pie') {
      const records = context.outer.records.filter(record => record.type === 0x80D6 && record.size === 612);
      if (records.length !== 1 || !context.reader.extractPartsOfWholeGraphType(context.outer)) {
        throw new Error('Prism proportion graph type is not recognized.');
      }
      return { kind: 'pieGraphType', offset: records[0].start + 20 };
    }
    if (String(path || '') === '/payload/config/graphType') {
      if (context.options.component !== 'box') throw new Error('This Prism graph type cannot be changed yet.');
      return { kind: 'graphType' };
    }
    if (String(path || '') === '/payload/config/errorMode' && context.options.component === 'box'
      && context.options.tableFormat === 'grouped') {
      return { kind: 'groupedBarErrorMode' };
    }
    if (String(path || '') === '/payload/config/errorMode' && context.options.component === 'box'
      && context.options.tableFormat === 'column') {
      const nativeType = context.reader.extractColumnGraphType(context.outer);
      const targetType = String(context.options.columnPresentation?.config?.graphType || nativeType).toLowerCase();
      if (context.options.sourceFormat !== 'pzfx' && (nativeType === 'bar' || targetType === 'bar')) {
        return { kind: 'columnBarErrorMode' };
      }
    }
    if (String(path || '') === '/payload/config/flipAxes') {
      if (context.options.component !== 'box' || context.options.tableFormat !== 'column') {
        throw new Error('Prism axis orientation is only mapped for Column graphs.');
      }
      const graphType = context.reader.extractColumnGraphType(context.outer);
      if (!['strip', 'bar', 'box', 'violin'].includes(graphType)
        || typeof context.reader.extractColumnFlipAxes(context.outer) !== 'boolean') {
        throw new Error('Prism Column graph orientation is not recognized.');
      }
      return { kind: 'columnFlipAxes', graphType };
    }
    if (String(path || '') === '/payload/config/pointMode') {
      const nativeType = context.reader.extractColumnGraphType(context.outer);
      const targetType = String(context.options.columnPresentation?.config?.graphType || nativeType).toLowerCase();
      if (context.options.component !== 'box' || context.options.tableFormat !== 'column'
        || !['box', 'bar'].includes(nativeType) && !['box', 'bar'].includes(targetType)
        || (context.options.sourceFormat === 'pzfx' && targetType === 'bar')) {
        throw new Error('Prism point display is not mapped for this graph.');
      }
      return { kind: 'columnPointMode' };
    }
    const parts = String(path || '').split('/').slice(3)
      .map(value => value.replace(/~1/g, '/').replace(/~0/g, '~'));
    let [collection, key, attribute] = parts;
    const component = context.options.component;
    if (collection === 'prismDatasetPresentation' && attribute === 'connectLines') {
      return xyConnectLinesTarget(context, context.options.seriesIndices?.[Number(key)]);
    }
    if (collection === 'prismDatasetPresentation' && attribute === 'individualConnection') {
      const index = context.options.seriesIndices?.[Number(key)];
      if (component !== 'line' || !['prism', 'pzfx'].includes(context.options.sourceFormat)
        || context.options.tableFormat !== 'xy' || context.options.dataFormat !== 'y_replicates'
        || !Number.isInteger(index) || index < 0) {
        throw new Error('Prism individual connection target is not supported for this graph.');
      }
      const modes = context.reader.extractSeriesPlotModes(context.outer) || [];
      const connections = context.reader.extractSeriesConnections(context.outer) || [];
      const mode = modes.find(item => item.dataSetIndex === index);
      const connection = connections.find(item => item.dataSetIndex === index);
      const raw = context.raw?.[index];
      if (!mode || !connection || !raw || String(mode.plotObjectId) !== String(connection.plotObjectId)
        || connection.connectLines !== true) {
        throw new Error('Prism connected individual observations have no verified per-plot target.');
      }
      const active = mode.individualValues && mode.mode === 0 && mode.presentationCode === 2
        && ['means', 'replicates'].includes(mode.xyIndividualConnection);
      // A witnessed connected mean+SD plot has a dormant selector. It can
      // become active only as part of the same observation-mode transaction.
      // The semantic baseline is absent, not the dormant byte's value.
      const style = context.outer.records.find(record => record.start === raw.styleRecordStart);
      const activating = mode.mode === 1
        && mode.presentationCode === 4 && mode.errorCode === 1 && mode.xyPresentation === 'mean-sd'
        && mode.xyUncertaintyVisible === true && !mode.xyBody && !mode.individualValues
        && mode.drawFlagsWord === 14 && mode.presentationFlags === 0
        && style?.type === 0x009c && style.size === 313
        && [67, 113, 193, 297].every(offset => context.bytes[raw.styleRecordStart + offset] === 0)
        && context.view.getUint16(raw.plotRecordStart, true) === mode.plotObjectId
        && context.view.getUint8(raw.plotRecordStart + 64) === 1
        && context.view.getUint32(raw.styleRecordStart + 8, true) === 1
        && context.bytes[raw.styleRecordStart + 71] === 1
        && context.bytes[raw.styleRecordStart + 12] === 0;
      if (!active && !activating) {
        throw new Error('Prism connected individual observations have no verified per-plot target.');
      }
      return { kind: 'xyIndividualConnection', index, raw, valueOffset: raw.styleRecordStart + 12,
        active, value: active ? mode.xyIndividualConnection : null };
    }
    if (collection === 'prismDatasetPresentation' && attribute === 'uncertaintyVisible') {
      const index = context.options.seriesIndices?.[Number(key)];
      if (!['line', 'scatter'].includes(component) || !['prism', 'pzfx'].includes(context.options.sourceFormat)
        || context.options.tableFormat !== 'xy' || !Number.isInteger(index) || index < 0) {
        throw new Error('Prism XY uncertainty visibility is not supported for this graph.');
      }
      const mode = context.reader.extractSeriesPlotModes(context.outer)
        ?.find(item => item.dataSetIndex === index);
      const raw = context.raw?.[index];
      const styleOffset = raw?.styleRecordStart + 71;
      const legacy = context.options.sourceFormat === 'pzfx';
      const retained = legacy && mode?.retainedXYUncertainty === true;
      if (legacy && (component !== 'scatter' || mode?.verifiedXYUncertaintyProfile !== true)) {
        throw new Error('Prism legacy XY uncertainty visibility has no verified source profile.');
      }
      if (!mode || !raw || (!retained && (mode.mode !== 1 || mode.presentationCode !== 4)) || ![1, 2, 3, 4].includes(mode.errorCode)
        || ![0, 1].includes(context.bytes[styleOffset])
        || typeof mode.xyUncertaintyVisible !== 'boolean') {
        throw new Error('Prism XY uncertainty visibility has no verified per-plot target.');
      }
      return { kind: 'xyUncertaintyVisibility', index, raw, styleOffset, offset: raw.plotRecordStart + 112, retained };
    }
    if (component === 'pie') {
      if (collection === 'colors' && key != null) {
        const matches = (context.options.sliceLabels || []).filter(item => item.label === key);
        if (matches.length !== 1 || context.slices.length !== 1) throw new Error('Prism slice identity is ambiguous.');
        return { kind: 'color', leaf: context.slices[0][matches[0].index]?.get('PCFF_PieSlice::fillcolor') };
      }
      const piePlots = context.plots.filter(plot => Array.isArray(plot.get('PCFF_PieSlice_Array')));
      const records = context.outer.records.filter(record => record.type === 0x80D6);
      if (piePlots.length !== 1 || records.length !== 1 || records[0].size < 44) throw new Error('Prism pie perimeter is not located.');
      // The ordinary Graphitix border strokes the complete slice path.
      // A native internal-divider setting alone is not equivalent to it.
      if (collection === 'borderColor' || collection === 'borderWidth') {
        throw new Error('The combined Graphitix border has no verified native field mapping.');
      }
      if (collection === 'outerBorderColor') return { kind: 'color', leaf: piePlots[0].get('PCFF_PiePlotData::clOuterBorderColor') };
      if (collection === 'outerBorderWidth') {
        const fields = context.reader.locatePieBorderFields(context.outer);
        if (!fields) throw new Error('Prism pie width settings are not located.');
        return { kind: 'pieWidth', offset: fields.outer.presetOffset, storedOffset: fields.outer.storedOffset,
          modeOffset: fields.modeOffset, automaticMask: fields.outer.mask };
      }
      if (collection === 'outerBorderEnabled') return { kind: 'enabled', offset: records[0].start + 16 };
      throw new Error(`Prism has no pie style field for ${path}.`);
    }
    let index;
    let explicitPlotIndex = null;
    const plotStylePath = /^plot:(.+)$/.exec(String(collection === 'plotStyles' ? key : ''));
    if (collection === 'plotStyles') {
      if (component !== 'box' || !plotStylePath || parts.length !== 4) {
        throw new Error('Prism plot style identity is not recognized.');
      }
      const plotObjectId = plotStylePath[1];
      const recordType = parts[2];
      const fieldRecord = context.reader.locateSeriesFillPatternFields(context.outer)
        ?.filter(item => String(item.plotObjectId) === plotObjectId);
      if (!fieldRecord || fieldRecord.length !== 1) throw new Error('Prism plot occurrence is missing or ambiguous.');
      explicitPlotIndex = fieldRecord[0].dataSetIndex;
      const occurrences = (Array.isArray(context.options.plotOccurrences) ? context.options.plotOccurrences : [])
        .filter(item => String(item?.plotObjectId ?? '') === plotObjectId);
      const record = context.options.plotStyles?.[`plot:${plotObjectId}`]
        || (occurrences.length === 1 ? {
          plotObjectId, sourceId: occurrences[0].sourceId ?? occurrences[0].dataSetId,
          dataSetId: occurrences[0].dataSetId ?? occurrences[0].sourceId
        } : null);
      const expectedSourceId = context.options.graphDatasetIds?.[explicitPlotIndex];
      const sourceOccurrenceCount = (context.options.graphDatasetIds || [])
        .filter(id => String(id) === String(expectedSourceId)).length;
      const occurrenceIndex = occurrences[0]?.index;
      const occurrenceSourceIndexMatches = sourceOccurrenceCount > 1
        ? occurrenceIndex === explicitPlotIndex
        : String(context.options.sourceDatasetIds?.[occurrenceIndex] ?? '') === String(expectedSourceId)
          && context.options.seriesIndices?.[occurrenceIndex] === explicitPlotIndex;
      if (occurrences.length > 1 || (occurrences.length === 1
        && (!Number.isInteger(occurrenceIndex) || occurrenceIndex < 0
          || occurrenceIndex >= (sourceOccurrenceCount > 1
            ? (context.options.graphDatasetIds || []).length
            : (context.options.sourceDatasetIds || []).length)
          || !occurrenceSourceIndexMatches))) {
        throw new Error('Prism retained source occurrence is ambiguous.');
      }
      const declaredSourceId = record?.sourceId ?? record?.dataSetId;
      const occurrenceSourceId = occurrences[0]?.sourceId ?? occurrences[0]?.dataSetId;
      const ownerIndex = occurrences[0]?.index ?? explicitPlotIndex;
      // Older grouped imports persisted the last expanded condition index
      // instead of the source occurrence index. Accept that exact historical
      // projection only after the independently matched plot and source IDs.
      const conditions = Number(context.options.groupedConditionCount);
      const legacyGroupedIndex = context.options.tableFormat === 'grouped'
        && sourceOccurrenceCount === 1 && occurrences.length === 1
        && Number.isSafeInteger(conditions) && conditions > 1
        && record?.dataSetIndex === (ownerIndex + 1) * conditions - 1;
      if (!record || String(record.plotObjectId ?? '') !== plotObjectId
        || (record.dataSetIndex != null && (!Number.isInteger(record.dataSetIndex)
          || (record.dataSetIndex !== ownerIndex && !legacyGroupedIndex)))
        || !expectedSourceId || String(declaredSourceId ?? '') !== String(expectedSourceId)
        || (occurrences.length === 1 && (String(occurrenceSourceId ?? '') !== String(expectedSourceId)
          || !context.options.sourceDatasetIds?.map(String).includes(String(occurrenceSourceId))))
        || !context.options.sourceDatasetIds?.map(String).includes(String(declaredSourceId))) {
        throw new Error('Prism plot style does not match its retained source identity.');
      }
      const property = { traceShapeStyle: 'shapeStyles', pointStyle: 'pointStyles', summaryStyle: 'summaryStyles' }[recordType];
      if (!property) throw new Error('Prism plot style section is not supported.');
      collection = property;
      key = String(explicitPlotIndex);
      attribute = parts[3];
    }
    if (component === 'box' || collection === 'groupShapes' || collection === 'prismXYPresentation') {
      const styleIndex = Number(key);
      if (!Number.isInteger(styleIndex) || styleIndex < 0) throw new Error('Prism dataset style index is invalid.');
      const conditions = Math.max(1, Number(context.options.groupedConditionCount) || 1);
      const sourceIndex = explicitPlotIndex != null ? explicitPlotIndex : component === 'box' && !['colors', 'borderColors'].includes(collection)
        ? Math.floor(styleIndex / conditions) : styleIndex;
      index = explicitPlotIndex != null ? explicitPlotIndex : (context.options.seriesIndices?.[sourceIndex] ?? sourceIndex);
    } else if (/^plot:[^|]+$/.test(key) && ((component === 'line' && collection === 'seriesStyles')
      || (component === 'scatter' && collection === 'labelStyles'))) {
      const plotId = key.slice('plot:'.length);
      const records = context.reader.locateSeriesFillPatternFields(context.outer)
        ?.filter(record => String(record.plotObjectId) === plotId) || [];
      const occurrences = (context.options.plotOccurrences || [])
        .filter(record => String(record.plotObjectId) === plotId);
      const occurrence = occurrences[0];
      const sourceIndex = occurrence?.index;
      const sourceId = occurrence?.sourceId ?? occurrence?.dataSetId;
      index = records[0]?.dataSetIndex;
      if (records.length !== 1 || occurrences.length !== 1 || sourceId == null
        || !Number.isInteger(sourceIndex) || !Number.isInteger(index)
        || String(context.options.sourceDatasetIds?.[sourceIndex]) !== String(sourceId)
        || context.options.seriesIndices?.[sourceIndex] !== index) {
        throw new Error('Prism dataset style does not match its retained plot identity.');
      }
    } else if (Array.isArray(context.options.xyGroupTargets) && /^group:\d+$/.test(key)
      && ((component==='line'&&['seriesStyles','labelColors'].includes(collection))
        || (component==='scatter'&&['labelStyles','labelColors','labelShapes','labelStrokeWidth','labelOpacity'].includes(collection)))) {
      const groupIndex=Number(key.slice('group:'.length));
      const targets=context.options.xyGroupTargets.filter(target=>target.groupIndex===groupIndex);
      if(targets.length!==1) throw new Error('Prism raw XY group slot is not bound to a native dataset.');
      const target=targets[0],sourceIndex=target.sourceIndex,nativeIndex=target.nativeIndex;
      const occurrences=(context.options.plotOccurrences||[]).filter(record=>
        String(record?.plotObjectId??'')===String(target.plotObjectId));
      const occurrence=occurrences[0];
      const occurrenceIndex=occurrence?.index??occurrence?.order;
      const sourceId=context.options.sourceDatasetIds?.[sourceIndex];
      const graphId=context.options.graphDatasetIds?.[nativeIndex];
      const records=context.reader.locateSeriesFillPatternFields(context.outer)
        ?.filter(record=>String(record.plotObjectId)===String(target.plotObjectId))||[];
      if(!Number.isInteger(sourceIndex)||sourceIndex<0
        ||String(sourceId??'')!==String(target.sourceId??'')
        ||context.options.seriesIndices?.[sourceIndex]!==nativeIndex
        ||String(graphId??'')!==String(sourceId??'')
        ||occurrences.length!==1||occurrenceIndex!==groupIndex
        ||String(occurrence.sourceId??occurrence.dataSetId??'')!==String(sourceId??'')
        ||records.length!==1||records[0].dataSetIndex!==nativeIndex){
        throw new Error('Prism raw XY group slot does not match its retained plot identity.');
      }
      index=nativeIndex;
    } else if (context.options.summaryGroupIndices && /^group:\d+$/.test(key)
      && ((component==='line'&&['seriesStyles','labelColors'].includes(collection))
        || (component==='scatter'&&['labelStyles','labelColors','labelShapes','labelStrokeWidth','labelOpacity'].includes(collection)))) {
      index=context.options.summaryGroupIndices[Number(key.slice('group:'.length))];
      if(!Number.isInteger(index)||index<0) throw new Error('Prism summary series block is not bound to a native dataset.');
    } else {
      const matches = context.labels.filter(item => item.label === key);
      if (matches.length !== 1) throw new Error(`Prism dataset identity is ambiguous for ${key}.`);
      index = matches[0].index;
    }
    if (collection === 'seriesStyles' && attribute === 'connectLines') return xyConnectLinesTarget(context, index);
    const raw = context.raw?.[index];
    const fields = context.fields?.[index];
    if (!raw || !fields) throw new Error('Prism dataset style is not located.');
    const base = { index, raw, fields, rgbOnly: collection === 'pointStyles' };
    if (component === 'line' && collection === 'seriesStyles'
      && ['areaFillColor', 'areaFillOpacity'].includes(attribute)) {
      const mode = context.reader.extractSeriesPlotModes(context.outer)?.find(item => item.dataSetIndex === index);
      const style = context.reader.extractSeriesStyles(context.outer, context.tree)?.find(item => item.dataSetIndex === index);
      if (context.options.sourceFormat !== 'prism' || context.options.tableFormat !== 'xy'
        || !['solid-fill-only', 'solid-fill-with-sd'].includes(mode?.areaProfile)
        || style?.plotObjectId !== mode.plotObjectId
        || context.view.getUint16(raw.plotRecordStart, true) !== mode.plotObjectId
        || style.fillColorMirrorsAgree !== true || !fields.colors.fillcolor) {
        throw new Error('Prism Area paint requires a verified native body and concordant fill mirrors.');
      }
      return { ...base, kind: attribute === 'areaFillColor' ? 'color' : 'opacity',
        color: 'fillcolor', rgbOnly: true, areaFill: true };
    }
    if (component === 'box' && collection === 'pointStyles' && attribute === 'visible') {
      if (context.options.tableFormat !== 'column'
        || context.reader.extractColumnGraphType(context.outer) !== 'box') {
        throw new Error('Prism per-dataset point visibility is not mapped for this graph.');
      }
      return { ...base, kind: 'columnPointVisibility' };
    }
    if (['scatter', 'line'].includes(component) && collection === 'prismXYPresentation') {
      return { ...base, kind: 'xyPresentation' };
    }
    if ((collection === 'pointStyles' && ['borderWidth', 'strokeWidth'].includes(attribute))
      || (component === 'line' && collection === 'seriesStyles' && attribute === 'markerStrokeWidth')
      || (component === 'scatter' && collection === 'labelStyles' && attribute === 'borderWidth')) {
      return { ...base, kind: 'symbolBorderWidth' };
    }
    if (['pointStyles','labelStyles','seriesStyles'].includes(collection)
      && ['markerFillAlpha','markerOutlineAlpha'].includes(attribute)) {
      return {...base,kind:'opacity',transparency:true,independentMarkerAlpha:true,
        color:attribute === 'markerFillAlpha' ? 'symbolcolor' : 'symbolBorderColor'};
    }
    if (collection === 'pointStyles' && ['stroke', 'borderColor'].includes(attribute)) {
      return { ...base, kind: 'color', color: 'symbolBorderColor' };
    }
    if (component === 'line' && ['markerStroke', 'stroke', 'borderColor'].includes(attribute)) {
      return { ...base, kind: 'color', color: 'symbolBorderColor' };
    }
    if (component === 'scatter' && collection === 'labelStyles'
      && ['stroke', 'borderColor'].includes(attribute)) {
      return { ...base, kind: 'color', color: 'symbolBorderColor' };
    }
    if(component === 'box' && collection === 'shapeStyles' && ['fillPattern', 'fillPatternColor'].includes(attribute)){
      const nativeType = context.reader.extractColumnGraphType(context.outer);
      if(context.options.tableFormat !== 'column' || !['bar', 'box'].includes(nativeType) || nativeType !== context.options.graphType){
        throw new Error('Native filled-body editing is not mapped for this graph family.');
      }
      const patternFields = context.reader.locateSeriesFillPatternFields(context.outer)
        ?.filter(item => item.dataSetIndex === index);
      if (!patternFields || patternFields.length !== 1) throw new Error('Native fill pattern identity is missing or ambiguous.');
      if (attribute === 'fillPattern') return { ...base, kind: 'fillPattern', patternFields: patternFields[0] };
      const patternCode = patternFields[0].modern.value;
      if(patternCode < 1 || patternCode > 20){
        throw new Error('Native pattern ink editing requires a known preset.');
      }
      return { ...base, kind: 'color', color: 'patterncolor' };
    }
    if (component === 'box' && collection !== 'pointStyles') {
      if (collection === 'summaryStyles' && context.options.graphType === 'strip') {
        if (attribute === 'color') return { ...base, kind: 'color', color: 'connectlinecolor' };
        if (attribute === 'thickness') return { ...base, kind: 'lineWidth' };
      }
      const nativePointIntervals = context.options.graphType === 'point'
        && ['column-mean-sd-points','grouped-mean-sd-points'].includes(
          context.reader.extractColumnGraphPresentation(context.outer)?.presentation);
      if (collection === 'summaryStyles' && !nativePointIntervals
        && !['bar', 'box', 'violin'].includes(context.options.graphType)) {
        throw new Error('Independent summary styling is not yet mapped for this Prism graph.');
      }
      if (collection === 'colors' || attribute === 'fill') return { ...base, kind: 'color', color: 'fillcolor' };
      const error = collection === 'summaryStyles' && (context.options.graphType === 'bar' || nativePointIntervals);
      if (attribute === 'thickness') return { ...base, kind: error ? 'errorWidth' : 'borderWidth' };
      if (collection === 'borderColors' || attribute === 'borderColor' || attribute === 'color') {
        return { ...base, kind: 'color', color: error ? 'errorcolor' : 'BarBoxBordercolor' };
      }
    }
    const marker = component === 'scatter' || collection === 'pointStyles' || attribute?.startsWith('marker')
      || (component === 'line' && ['fill', 'stroke', 'borderColor'].includes(attribute));
    const sourceSeries = context.reader.extractSeriesStyles(context.outer, context.tree) || [];
    const borderStroke = context.options.survivalStrokeProperty === 'BarBoxBordercolor'
      || (component === 'survival' && !context.options.survivalStrokeProperty && sourceSeries.length > 1
      && new Set(sourceSeries.map(item => item.lineColor?.hex)).size === 1
      && new Set(sourceSeries.map(item => item.barBoxBorderColor?.hex)).size > 1);
    const color = marker ? 'symbolcolor' : (borderStroke ? 'BarBoxBordercolor' : 'connectlinecolor');
    if (collection === 'labelShapes' || collection === 'groupShapes' || attribute === 'shape') return { ...base, kind: 'shape' };
    if (attribute === 'size' || attribute === 'dotSize') return { ...base, kind: 'size' };
    if (collection === 'labelStrokeWidth' || attribute === 'lineStrokeWidth') return { ...base, kind: 'lineWidth' };
    if (collection === 'labelOpacity' || ['alpha', 'opacity', 'lineAlpha', 'markerAlpha'].includes(attribute)) {
      return { ...base, kind: 'opacity', color, transparency: collection !== 'labelOpacity' && attribute !== 'opacity' };
    }
    if (collection === 'labelColors' || ['fill', 'stroke', 'borderColor', 'lineStroke', 'markerFill', 'markerStroke'].includes(attribute)) {
      return { ...base, kind: 'color', color };
    }
    throw new Error(`Prism has no dataset style field for ${path}.`);
  }

  function readGraphStyleTarget(context, target) {
    if (target.targets) return readGraphStyleTarget(context, target.targets[0]);
    if (target.kind === 'heatmapPreset') return target.preset+'-256';
    if (target.kind === 'heatmapRecipe') return target[target.key];
    if (target.kind === 'heatmapShape') return target[target.key];
    if (target.kind === 'heatmapRangeEndpoint') return target.range[target.endpoint==='min'?'autoMin':'autoMax']?null:target.range[target.endpoint];
    if (target.kind === 'heatmapTickCount') return target.legendTickCount;
    if (target.kind === 'legendVisibility') return target.visible;
    if (target.kind === 'summaryConnectionVisibility') return target.enabled;
    if (target.kind === 'groupedLayout') return target.groupLayout;
    if (target.kind === 'axisTickTextColor') return target.color.hex;
    if (target.kind === 'axisColor') return target.mirrors[0].color.hex;
    if (target.kind === 'axisGridColor') return target.attribute === 'transparency'
      ? Number(((1 - target.mirrors[0].color.opacity) * 100).toFixed(2))
      : target.mirrors[0].color.hex;
    if (target.kind === 'columnIndividualSummary') return target.summary;
    if (target.kind === 'barSummary') return target.metric;
    if (target.kind === 'xyIndividualConnection') return target.value;
    if (target.kind === 'xyUncertaintyVisibility') {
      const mode = context.reader.extractSeriesPlotModes(context.outer)
        ?.find(item => item.dataSetIndex === target.index);
      if (typeof mode?.xyUncertaintyVisible !== 'boolean') {
        throw new Error('Prism XY uncertainty visibility is not recognized.');
      }
      return mode.xyUncertaintyVisible;
    }
    if (target.kind === 'xyConnectLines') {
      const connection = context.reader.extractSeriesConnections(context.outer)
        ?.find(item => item.dataSetIndex === target.index);
      if (typeof connection?.connectLines !== 'boolean') {
        throw new Error('Prism XY connection visibility is not recognized.');
      }
      return connection.connectLines;
    }
    if (target.kind === 'pieGraphType') return context.reader.extractPartsOfWholeGraphType(context.outer);
    if (target.kind === 'graphType') {
      const value = context.reader.extractColumnGraphType(context.outer);
      if (!value) throw new Error('Prism graph type is not recognized.');
      return value;
    }
    if (target.kind === 'fillPattern') {
      const code = target.patternFields.modern.value;
      if (code === 20) return 'solid';
      if (code < 1 || code > 19) throw new Error('Prism fill preset is unknown.');
      return `prism-${String(code).padStart(2, '0')}`;
    }
    if (target.kind === 'columnFlipAxes') {
      const value = context.reader.extractColumnFlipAxes(context.outer);
      if (typeof value !== 'boolean') throw new Error('Prism graph orientation is not recognized.');
      return value;
    }
    if (target.kind === 'columnPointMode') {
      const value = context.reader.extractColumnPointMode(context.outer);
      if (!['overlay', 'none'].includes(value)) throw new Error('Prism point display is not recognized.');
      return value;
    }
    if (target.kind === 'groupedBarErrorMode') {
      const type = context.reader.extractColumnGraphType(context.outer);
      if (type === 'strip') return 'individual';
      const modes = context.reader.extractSeriesPlotModes(context.outer) || [];
      if (type === 'bar' && context.options.dataFormat === 'y_single' && modes.length
        && modes.every(item => item.mode === 0 && item.presentationCode === 3)) return 'upper';
      if (type !== 'bar' || !modes.length || !modes.every(item => item.mode === 1
        && item.presentationCode === 5 && item.errorDirectionCode === modes[0].errorDirectionCode)) {
        throw new Error('Prism grouped error-bar direction is not recognized.');
      }
      const mode = { 0: 'upper', 2: 'both' }[modes[0].errorDirectionCode];
      if (!mode) throw new Error('Prism grouped error-bar direction is not supported.');
      return mode;
    }
    if (target.kind === 'columnBarErrorMode') {
      const nativeType = context.reader.extractColumnGraphType(context.outer);
      if (nativeType !== 'bar') return '';
      const modes = context.reader.extractSeriesPlotModes(context.outer) || [];
      if (!modes.length || modes.some(item => item.mode !== 1 || ![2, 5].includes(item.presentationCode)
        || item.errorCode !== 1) || !modes.every(item => item.errorDirectionCode === modes[0].errorDirectionCode)) {
        throw new Error('Prism Column Bar error direction is not recognized.');
      }
      const mode = { 0: 'upper', 2: 'both' }[modes[0].errorDirectionCode];
      if (!mode) throw new Error('Prism Column Bar error direction is not supported.');
      return mode;
    }
    if (target.kind === 'columnPointVisibility') {
      const modes = context.reader.extractColumnPointModes(context.outer);
      const mode = modes.find(item => item.dataSetIndex === target.index);
      if (typeof mode?.pointsVisible !== 'boolean') throw new Error('Prism per-dataset point visibility is not recognized.');
      return mode.pointsVisible;
    }
    if (target.kind === 'color' || target.kind === 'opacity') {
      const bytes = target.leaf?.bytes || target.fields?.colors?.[target.color]?.color?.rgba;
      if (!bytes || bytes.length !== 4) throw new Error('Prism color property is not located.');
      if (target.kind === 'opacity') {
        if (!target.independentMarkerAlpha && target.color === 'symbolcolor' && [6, 7, 8, 9, 10].includes(target.raw?.shape?.code)) {
          const outline = target.fields.colors.symbolBorderColor?.color?.rgba;
          // One ordinary Graphitix opacity control cannot represent two
          // independent native channels. Do not authorize a lossy edit.
          if (!outline || bytes[3] !== outline[3]) {
            throw new Error('Prism marker fill and outline opacity differ; the shared marker opacity cannot preserve both.');
          }
        }
        const value = target.transparency ? 1 - bytes[3] / 255 : bytes[3] / 255;
        return value;
      }
      if (target.rgbOnly || bytes[3] === 255 || ['line', 'scatter', 'survival'].includes(context.options.component)) {
        return `#${Array.from(bytes).slice(0, 3).map(value => value.toString(16).padStart(2, '0')).join('')}`;
      }
      return `rgba(${bytes[0]},${bytes[1]},${bytes[2]},${bytes[3] / 255})`;
    }
    if (target.kind === 'shape') {
      const style = context.reader.extractSeriesStyles(context.outer, context.tree)?.find(item => item.dataSetIndex === target.index);
      return style?.shape === 'triangle-up' ? 'triangle' : style?.shape;
    }
    if (target.kind === 'size') {
      const nominal = target.raw.effectiveSymbolSize?.value ?? target.raw.symbolSize.value;
      return context.physicalMarkerProfile ? Shared.prismCapabilities.projectCalibratedXYMarkerRadius(nominal) : nominal;
    }
    if (target.kind === 'xyPresentation') {
      return context.reader.extractSeriesPlotModes(context.outer)?.find(item => item.dataSetIndex === target.index)?.xyPresentation;
    }
    if (target.kind === 'symbolBorderWidth') {
      const style = context.reader.extractSeriesStyles(context.outer, context.tree)?.find(item => item.dataSetIndex === target.index);
      if (style?.symbolBorderThickness?.points == null) throw new Error('Prism marker outline width is not recognized.');
      return boxBorderPixels(style.symbolBorderThickness.points);
    }
    if (target.kind === 'borderWidth') return boxBorderPixels(target.raw.borderThickness.points);
    if (['lineWidth', 'errorWidth'].includes(target.kind)) {
      const width = context.reader.locateSeriesStrokeWidth(context.outer, target.index,
        target.kind === 'lineWidth' ? 'line' : 'error');
      if (width) return boxBorderPixels(width.points);
    }
    const offset = target.offset ?? (target.kind === 'lineWidth'
      ? target.raw.lineThicknessCode.offset : target.raw.errorBarThicknessCode.offset);
    const code = target.kind === 'pieWidth' || target.kind === 'enabled'
      ? context.view.getUint32(offset, true) : context.view.getUint8(offset);
    if (target.kind === 'enabled') return (code & 1) !== 0;
    return boxBorderPixels(code === 8 ? 0.5 : code - 8);
  }

  function columnOrientationProfile(graphType, flipped, sourceFormat = 'prism', pointMode = 'none') {
    const profiles = {
      strip: {
        normal: { signature: [3, 3, 3, 1], geometry: [146, 9, 160, 80], header: [2, 4, 1], presentation: [1, 100, 1, 0, 0, 1, 1, 84], plot: [0, 0, 4, 3, 160, 80, 240, 0], style: [3, 3, 64, 84], typeCode: 3 },
        flipped: { signature: [3, 3, 3, 6], geometry: [122, 13, 240, 120], header: [4, 128, 6], presentation: [6, 110, 6, 240, 63, 6, 6, 94], plot: [2, 1, 132, 4, 240, 120, 104, 1], style: [4, 4, 128, 94], typeCode: 3 }
      },
      bar: {
        normal: { signature: [5, 5, 5, 3], geometry: [146, 9, 160, 80], header: [4, 4, 3], presentation: [3, 100, 3, 0, 0, 3, 3, 84], plot: [2, 1, 0, 3, 160, 80, 240, 0], style: [3, 3, 64, 84], typeCode: 5 },
        flipped: { signature: [6, 6, 6, 8], geometry: [122, 13, 240, 120], header: [6, 128, 8], presentation: [8, 110, 8, 0, 0, 8, 8, 94], plot: [2, 1, 128, 4, 240, 120, 104, 1], style: [4, 4, 128, 94], typeCode: 6 }
      },
      box: {
        normal: { signature: [4, 4, 4, 2], geometry: [146, 9, 160, 80], header: [5, 4, 2], presentation: [2, 100, 2, 0, 0, 2, 2, 84], plot: [2, 1, 0, 3, 160, 80, 240, 0], style: [3, 3, 64, 84], typeCode: 4 },
        flipped: { signature: [4, 4, 4, 7], geometry: [122, 13, 240, 120], header: [7, 128, 7], presentation: [7, 110, 7, 240, 63, 7, 7, 94], plot: [2, 1, 132, 4, 240, 120, 104, 1], style: [4, 4, 128, 94], typeCode: 4 }
      },
      violin: {
        normal: { signature: [11, 11, 11, 17], geometry: [146, 9, 160, 80], header: [6, 4, 17], presentation: [2, 100, 2, 0, 0, 2, 17, 84], plot: [2, 1, 0, 3, 160, 80, 240, 0], style: [3, 3, 64, 84], typeCode: 11 },
        flipped: { signature: [11, 11, 11, 18], geometry: [122, 13, 240, 120], header: [8, 128, 18], presentation: [7, 110, 7, 240, 63, 7, 18, 94], plot: [2, 1, 132, 4, 240, 120, 104, 1], style: [4, 4, 128, 94], typeCode: 11 }
      }
    };
    let profile = profiles[graphType]?.[flipped ? 'flipped' : 'normal'];
    if (!profile) return null;
    if (graphType === 'bar' && pointMode === 'overlay') {
      if (String(sourceFormat || '').toLowerCase() === 'pzfx') return null;
      // Prism stores a Bar with individual values as a combined Column
      // presentation. Its graph discriminator differs from plain Bar while
      // its plot and style records retain the ordinary Bar layout.
      const marker = flipped ? 14 : 13;
      profile = {
        ...profile,
        signature: [3, 3, 3, marker],
        header: [profile.header[0] + 2, profile.header[1], marker],
        presentation: [marker, profile.presentation[1], marker, profile.presentation[3],
          profile.presentation[4], marker, marker, profile.presentation[7]],
        typeCode: 3
      };
    }
    if (String(sourceFormat || '').toLowerCase() !== 'pzfx') return profile;
    // PZFX graph templates retain the same orientation model but use a
    // template-specific graph-header discriminator. Strip templates also
    // retain the native marker flags used by the other Column templates.
    return {
      ...profile,
      header: [profile.header[0] + 1, ...profile.header.slice(1)],
      plot: graphType === 'strip' && !flipped
        ? [2, 1, ...profile.plot.slice(2)]
        : profile.plot
    };
  }

  const columnGraphTypeStyleProfile = Object.freeze({
    strip: Object.freeze({
      errorDirection: Object.freeze({ normal: 2, flipped: 2 }), plotMode: 1, error: 0, drawFlags: 12, errorBarStyle: 9,
      presentation: 2, graphPresentationMarker: 140, styleFillMode: 0, styleBodyMode: 1, styleLineWidth: 9,
      stylePattern: Object.freeze([64, 65])
    }),
    box: Object.freeze({
      errorDirection: Object.freeze({ normal: 0, flipped: 2 }), plotMode: 0, error: 0, drawFlags: 8, errorBarStyle: 8,
      presentation: 2, graphPresentationMarker: 255, styleFillMode: 255, styleBodyMode: 0, styleLineWidth: 8,
      stylePattern: Object.freeze([192, 64])
    }),
    bar: Object.freeze({
      errorDirection: Object.freeze({ normal: 0, flipped: 0 }), plotMode: 1, error: 1, drawFlags: 12, errorBarStyle: 9,
      presentation: 5, graphPresentationMarker: 133, styleFillMode: 255, styleBodyMode: 1, styleLineWidth: 9,
      stylePattern: Object.freeze([64, 65])
    }),
    barWithPoints: Object.freeze({
      errorDirection: Object.freeze({ normal: 2, flipped: 2 }), plotMode: 1, error: 1, drawFlags: 12, errorBarStyle: 9,
      presentation: 2, graphPresentationMarker: 133, styleFillMode: 0, styleBodyMode: 1, styleLineWidth: 9,
      stylePattern: Object.freeze([64, 65])
    }),
    violin: Object.freeze({
      errorDirection: Object.freeze({ normal: 0, flipped: 2 }), plotMode: 0, error: 0, drawFlags: 8, errorBarStyle: 8,
      presentation: 3, graphPresentationMarker: 255, styleFillMode: 255, styleBodyMode: 0, styleLineWidth: 8,
      stylePattern: Object.freeze([192, 64])
    })
  });

  function columnTypeStyleProfile(graphType, pointMode, errorMode) {
    if (graphType !== 'bar') return columnGraphTypeStyleProfile[graphType];
    const profile = pointMode === 'overlay'
      ? columnGraphTypeStyleProfile.barWithPoints : columnGraphTypeStyleProfile.bar;
    const direction = errorMode === 'both' ? 2 : 0;
    return { ...profile, errorDirection: { normal: direction, flipped: direction } };
  }

  api.readGraphStyleBaseline = function readGraphStyleBaseline(binary, path, options = {}) {
    try {
      const context = graphStyleContext(binary, options);
      const target = graphStyleTarget(context, path);
      return { found: true, value: readGraphStyleTarget(context, target) };
    } catch (_error) {
      return { found: false };
    }
  };

  api.patchGraphStyleFields = function patchGraphStyleFields(binary, edits, options = {}) {
    if (!edits.length) return { after: binary, ranges: [] };
    const context = graphStyleContext(binary, options);
    const after = new Uint8Array(context.bytes);
    const properties = new Uint8Array(context.properties);
    const ranges = [];
    const writes = new Map();
    const propertyWrites = new Map();
    const recordReplacements = [];
    function put(buffer, offset, bytes, registry) {
      const range = writeNativeBytes(buffer, offset, bytes, registry);
      if (buffer === after) ranges.push(range);
    }
    function number(offset, value, width) {
      if (!Number.isFinite(value) || value < 0 || (width !== 4 && value > 255)) throw new Error('Invalid Prism style number.');
      // Existing style callers already supply integer codes; preserve the
      // historical integer conversion while using the shared scalar codec.
      put(after, offset, context.reader.encodeNativeScalar(width===1?'uint8':'uint32',Math.trunc(value)), writes);
    }
    function uint16(offset, value) {
      if (!Number.isInteger(value) || value < 0 || value > 0xffff) throw new Error('Invalid Prism style number.');
      put(after, offset, context.reader.encodeNativeScalar('uint16',value), writes);
    }
    function leaf(field, rgba) {
      if (field?.type !== 1 || field.bytes?.length !== 4) throw new Error('Prism color property is missing.');
      const offset = field.bytes.byteOffset - context.properties.byteOffset;
      put(properties, offset, rgba, propertyWrites);
    }
    function seriesColor(target, key, rgba) {
      const field = target.fields.colors[key];
      if (!field) throw new Error(`Prism color mirror ${key} is not located.`);
      put(properties, field.offset, rgba, propertyWrites);
      const mirrors = context.reader.seriesColorMirrors[key];
      if (!mirrors) return;
      const { styleOffset, plotOffset: storedPlotOffset } = mirrors;
      // On Box and Bar graphs with outlined symbols, the plot color slot
      // belongs to the symbol outline. The body border keeps its own property
      // and RGBA, so both controls can retain different colors.
      const separateOutlinedSymbol = options.component === 'box'
        && ['bar', 'box'].includes(options.graphType) && symbolOutlineActive(target);
      const plotOffset = key === 'BarBoxBordercolor' && separateOutlinedSymbol ? null : storedPlotOffset;
      put(after, target.raw.styleRecordStart + styleOffset, rgba, writes);
      if (plotOffset != null) put(after, target.raw.plotRecordStart + plotOffset, [...rgba.slice(0, 3), 0], writes);
      if (key === 'symbolBorderColor') {
        const border = target.fields.colors.bordercolor;
        if (!border) throw new Error('Prism marker border color is missing.');
        const colorRef = [...rgba.slice(0, 3), 0];
        put(after, target.raw.styleRecordStart + 173, colorRef, writes);
        put(after, target.raw.plotRecordStart + 76, colorRef, writes);
        put(properties, border.offset, [...rgba.slice(0, 3), border.color.rgba[3]], propertyWrites);
      }
    }
    function knownSolidFill(target) {
      const offset = target?.raw?.styleRecordStart;
      return Number.isInteger(offset) && offset >= 0 && offset + 87 <= after.length
        && context.view.getUint16(offset + 85, true) === 20;
    }
    // Resolve every edit against the unchanged source before writing. This
    // avoids order-dependent color/alpha composition and identity changes.
    const resolved = edits.flatMap(edit => {
      const target = graphStyleTarget(context, edit.path);
      return (target.targets || [target]).map(item => ({ edit, target: item }));
    });
    const heatmapRangeEdits=resolved.filter(item=>item.target.kind==='heatmapRangeEndpoint');
    const heatmapRecipeEdits=resolved.filter(item=>item.target.kind==='heatmapRecipe');
    const heatmapShapeEdits=resolved.filter(item=>item.target.kind==='heatmapShape');
    const heatmapTickCountEdits=resolved.filter(item=>item.target.kind==='heatmapTickCount');
    for(const {edit,target} of heatmapTickCountEdits){
      if(!Number.isInteger(edit.value)||edit.value<2||edit.value>10
        ||edit.baseline!==target.legendTickCount||edit.value!==target.legendTickCount){
        throw new Error('Prism grouped Heatmap can preserve only its existing color-bar tick count.');
      }
    }
    let plannedHeatmapShape=null;
    if(heatmapShapeEdits.length){
      const {target}=heatmapShapeEdits[0];
      const {rows,columns,extent,extentPt,frame}=target;
      const requested={rows,extentPt};
      const seen=new Set();
      for(const item of heatmapShapeEdits){
        const key=item.target.key;
        if(seen.has(key)||item.edit.baseline!==requested[key]){
          throw new Error('Conflicting Prism Heatmap geometry or baseline.');
        }
        seen.add(key);
        requested[key]=item.edit.value;
      }
      const nextRows=requested.rows;
      const nextExtent=seen.has('extentPt')?Math.round(requested.extentPt*600/72):extent;
      const size=nextExtent/Math.max(nextRows,columns);
      if(!Number.isSafeInteger(nextRows)||nextRows<2
        ||!Number.isFinite(requested.extentPt)||requested.extentPt<1
        ||!Number.isSafeInteger(nextExtent)||requested.extentPt!==nextExtent*72/600
        ||!Number.isSafeInteger(size)||size<=0) throw new Error('Prism Heatmap condition geometry is not representable.');
      plannedHeatmapShape={rows:nextRows,columns,extent:nextExtent,size};
      const units=[size*columns,size*nextRows];
      const write=(field,value)=>writeLocatedScalar(context.reader,after,field,value,writes,ranges);
      write(target.rowCountField,nextRows);
      write(target.rowRangeField,nextRows);
      for(const field of target.cellFields) write(field,size);
      target.lengthFields.forEach((fields,i)=>fields.forEach(field=>write(field,units[Math.min(i,1)])));
      target.ends.forEach((field,i)=>write(field,target.origin[i]+units[i]));
      for(const coordinate of frame.coordinates){
        if(coordinate.edge!=='end') continue;
        const value=coordinate.value+units[coordinate.axis]-frame.units[coordinate.axis];
        for(const field of coordinate.fields) write(field,value);
      }
    }
    const methodEdit=heatmapRecipeEdits.find(item=>item.target.key==='method');
    const recipeKeys=new Set();
    for(const {edit,target} of heatmapRecipeEdits){
      const {key}=target;
      const methods=['mean','median','geomean','sd','sem','cv'];
      const value=key==='method'?methods.indexOf(edit.value)
        : ['source','ordinal'].includes(edit.value)?(key==='rowLabelMode'?(edit.value==='source'?0x300:0x100):(edit.value==='source'?8:0)):-1;
      if(recipeKeys.has(key)||readGraphStyleTarget(context,target)!==edit.baseline||value<0){
        throw new Error('Prism grouped Heatmap recipe or its baseline is invalid.');
      }
      recipeKeys.add(key);
      const field=key==='method'?target.methodField:target.labelFields[key];
      put(after,field.offset,context.reader.encodeNativeScalar(field.type,value),writes);
    }
    let plannedHeatmapRange=null;
    let plannedHeatmapTickInterval=null;
    if(heatmapRangeEdits.length||methodEdit){
      const {range,rangeFields,rangeFlags}=(heatmapRangeEdits[0]||methodEdit).target;
      const domain=context.options.groupedReductionDomain;
      if(!Number.isFinite(domain?.min)||!Number.isFinite(domain?.max)||domain.min>domain.max){
        throw new Error('Prism Heatmap range requires a verified finite reduction domain.');
      }
      const next={...range};
      if(methodEdit){
        if(next.autoMin) next.min=domain.min;
        if(next.autoMax) next.max=domain.max;
      }
      let flags=rangeFlags;
      const seen=new Set();
      for(const {edit,target} of heatmapRangeEdits){
        const key=target.endpoint, auto=key==='min'?'autoMin':'autoMax', bit=key==='min'?0x40:0x80;
        if(seen.has(key)||readGraphStyleTarget(context,target)!==edit.baseline
          || (edit.value!==null&&!Number.isFinite(edit.value))){
          throw new Error('Prism Heatmap range endpoint or its baseline is invalid.');
        }
        seen.add(key);
        next[auto]=edit.value===null;
        next[key]=next[auto]?domain[key]:edit.value;
        flags=next[auto]?flags|bit:flags&~bit;
      }
      if(!(next.min<next.max)) throw new Error('Prism Heatmap range must be strictly increasing.');
      plannedHeatmapRange=next;
      const fixedTickCount=context.options.heatmapTickCount;
      if(Number.isInteger(fixedTickCount)){
        const tickTarget=(heatmapRangeEdits[0]||methodEdit).target;
        if(fixedTickCount!==3||tickTarget.legendTickCount!==3||!tickTarget.majorTickIntervalSupported){
          throw new Error('Prism grouped Heatmap range can retain only the verified three-label interval profile.');
        }
        const interval=(next.max-next.min)/(fixedTickCount-1);
        if(!Number.isFinite(interval)||interval<=0){
          throw new Error('Prism grouped Heatmap range has no representable three-label interval.');
        }
        put(after,tickTarget.majorTickModeField.offset,context.reader.encodeNativeScalar('uint32',35),writes);
        put(after,tickTarget.majorTickIntervalField.offset,context.reader.encodeNativeScalar('float64',interval),writes);
        plannedHeatmapTickInterval={mode:35,interval};
      }
      // Prism regenerates label identities and drawing caches from the owning
      // interval on load; only the range and interval owners are written here.
      for(const [field,value] of [[rangeFields.flags,flags],[rangeFields.min,next.min],[rangeFields.max,next.max]]){
        put(after,field.offset,context.reader.encodeNativeScalar(field.type,value),writes);
      }
    }
    for (const { edit, target } of resolved) {
      if (target.kind !== 'xyIndividualConnection') continue;
      const modeEdit = resolved.find(item => item.target.kind === 'xyPresentation'
        && item.target.index === target.index)?.edit;
      if (edit.baseline !== target.value || (modeEdit && modeEdit.value !== 'individual')
        || (!target.active && (!modeEdit || modeEdit.baseline !== 'mean-sd'))) {
        throw new Error('Prism individual connection requires its verified active observation mode.');
      }
    }
    const patternCode = value => {
      const text = String(value || '').toLowerCase();
      if (text === 'solid') return 20;
      const match = /^prism-(\d{2})$/.exec(text);
      const code = match ? Number(match[1]) : NaN;
      if (!Number.isInteger(code) || code < 1 || code > 19) throw new Error('Prism fill preset is not supported.');
      return code;
    };
    const requestedPatterns = new Map();
    for (const { edit, target } of resolved) {
      if (target.kind !== 'fillPattern') continue;
      const code = patternCode(edit.value);
      if (requestedPatterns.has(target.index) && requestedPatterns.get(target.index) !== code) {
        throw new Error('Conflicting aliases request different Prism fill presets.');
      }
      requestedPatterns.set(target.index, code);
    }
    for (const { target } of resolved) {
      if (target.kind !== 'color' || target.color !== 'patterncolor') continue;
      const nativeCode = requestedPatterns.get(target.index)
        ?? context.view.getUint16(target.raw.styleRecordStart + 85, true);
      if (nativeCode < 1 || nativeCode > 19) {
        throw new Error('Native pattern ink requires an active known preset in the complete edit.');
      }
    }
    function putFloat(offset, value) {
      const encoded = new Uint8Array(8);
      new DataView(encoded.buffer).setFloat64(0, value, true);
      put(after, offset, encoded, writes);
    }
    function resizeRecord(record, type, size, suffix = []) {
      if (!record || !Number.isInteger(type) || type < 0 || type > 0xffff
        || !Number.isInteger(size) || size < 0
        || (size > record.size && (!Array.isArray(suffix) || suffix.length !== size - record.size
          || suffix.some(value => !Number.isInteger(value) || value < 0 || value > 255)))
        || recordReplacements.some(item => item.record.offset === record.offset)) {
        throw new Error('The Prism graph record cannot be transformed safely.');
      }
      recordReplacements.push({ record, type, size, suffix: Array.from(suffix) });
    }
    function applyRecordReplacements(binary) {
      return applyNativeSpans(binary, recordReplacements.map(({record, type, size, suffix, payload}) => {
        const replacement = payload || new Uint8Array(size);
        if (!payload) {
          replacement.set(binary.subarray(record.start, record.start + Math.min(size, record.size)));
          if (size > record.size) replacement.set(suffix, record.size);
        }
        return {offset:record.offset, beforeLength:record.size + 6,
          replacement:encodeNativeRecord(type, replacement)};
      }));
    }
    function seriesObservations(model, conditions, firstRow = 2) {
      const excluded = model.exclusions || {};
      const rows = new Set(excluded.rows || []), cols = new Set(excluded.cols || []);
      const cells = new Set((excluded.cells || []).map(cell => Array.isArray(cell)
        ? `${cell[0]}:${cell[1]}` : `${cell.row}:${cell.col}`));
      return (group, condition) => {
        const col = group * conditions + condition, values = [];
        for (let row = firstRow; row < model.data.length; row += 1) {
          const value = model.data[row]?.[col];
          if (value == null || String(value).trim() === '' || rows.has(row) || cols.has(col) || cells.has(`${row}:${col}`)) continue;
          const numeric = Number(value);
          if (!Number.isFinite(numeric)) throw new Error('Prism summary writing requires numeric observations.');
          values.push(numeric);
        }
        return values;
      };
    }
    function groupedPlotRecords(plots, indices) {
      const modes = context.reader.extractSeriesPlotModes(context.outer);
      if (!modes || modes.length !== plots.length) throw new Error('Prism grouped series identities are incomplete.');
      const records = new Map(modes.map((mode, index) => [mode.dataSetIndex, plots[index]]));
      if (records.size !== plots.length || indices.some(index => !records.has(index))) {
        throw new Error('Prism grouped series identities are ambiguous.');
      }
      return records;
    }
    function patchDistributionAxisBounds(bounds, { axis = 'y', nativeAutoRange = false } = {}) {
      const role = axis === 'x' ? 'x' : 'primaryY';
      const ranges = context.reader.extractAxisRanges(context.outer);
      const scale = context.reader.extractAxisScales(context.outer)?.[role];
      const locations = context.reader.locateAxisNumericFields(context.outer);
      const summaries = context.outer.records.filter(record => record.type === 0x0017 && record.size === 60);
      const range = ranges?.[role], location = locations?.[axis]?.range;
      const logarithmic = scale?.type === 'log';
      if (!range || !location || summaries.length !== 3
        || (scale?.type !== 'linear' && !(nativeAutoRange && logarithmic && [2, 10].includes(scale.base)))) {
        throw new Error('This Prism distribution axis layout is not supported.');
      }
      const low = Math.min(...bounds.map(item => item.low)), high = Math.max(...bounds.map(item => item.high));
      if (!Number.isFinite(low) || !Number.isFinite(high) || low > high) {
        throw new Error('Prism distribution bounds are invalid.');
      }
      // The extent record is in data units, even for logarithmic axes.
      const summary = summaries[axis === 'x' ? 0 : 1];
      putFloat(summary.start, low);
      putFloat(summary.start + 8, high);
      // Column individual-value native experiments prove that Prism
      // computes automatic bounds from these extents on rendering. The
      // saved axis-domain and tick fields are only a cache; neither
      // rounding their old step nor converting a negative CI endpoint to
      // a logarithm reproduces the automatic range. Manual controls must
      // likewise remain untouched. Other distribution conversions retain
      // their existing, separately certified range-update contract.
      if (range.manual || nativeAutoRange) return;
      const minimum = Math.min(range.min, Math.floor(Math.min(0, low) / range.majorTickInterval) * range.majorTickInterval);
      const maximum = Math.max(range.max, Math.ceil(Math.max(0, high) / range.majorTickInterval) * range.majorTickInterval);
      if (minimum !== range.min || maximum !== range.max) {
        if (!(locations[axis].geometry.value > 0)) throw new Error('Prism distribution axis length is not recognized.');
        putFloat(location.min.offset, minimum); putFloat(location.min.mirrorOffset, minimum);
        putFloat(location.max.offset, maximum); putFloat(location.max.mirrorOffset, maximum);
        putFloat(location.tickStart.offset, minimum); putFloat(location.tickStart.offset + 8, minimum);
        putFloat(summary.start + 32, minimum);
        putFloat(location.min.offset + 16, (maximum - minimum) / locations[axis].geometry.value);
      }
    }
    function patchBarSummary(edit, target) {
      const metric = edit.value;
      const model = target.column ? options.columnPresentation : options.groupedPresentation;
      const config = model?.config || {};
      const indices = options.seriesIndices;
      const conditions = target.column ? 1 : Number(options.groupedConditionCount);
      // Type, orientation, marker presence and stacking change the meaning
      // of the native extent record; do not compose unverified conversions.
      if (!verifiedBarMetrics.includes(metric) || edit.baseline !== target.metric
        || config.graphType !== 'bar' || config.inputData != null
        || config.barSummary !== metric || !Array.isArray(model?.data)
        || (config.errorMode != null && config.errorMode !== target.direction)
        || (config.pointMode != null && config.pointMode !== target.points)
        || (config.flipAxes != null && config.flipAxes !== target.flipped)
        || (!target.column && config.groupLayout != null && config.groupLayout !== target.groupLayout)
        || (metric === 'mean-ci' && Number(config.stats?.ciLevel ?? 0.95) !== 0.95)
        || !Array.isArray(indices) || indices.length !== target.plots.length
        || new Set(indices).size !== indices.length || !Number.isInteger(conditions) || conditions < 1
        || resolved.some(({target: other}) => ['graphType','columnFlipAxes','columnPointMode',
          'columnPointVisibility','columnBarErrorMode','groupedBarErrorMode','groupedLayout'].includes(other.kind))) {
        throw new Error('This Prism Bar uncertainty edit is not representable in the verified raw profile.');
      }
      const records = groupedPlotRecords(target.plots, indices);
      const observations = seriesObservations(model, conditions, target.column ? 1 : 2);
      const profile = context.reader.columnIndividualSummaries[metric];
      const bounds = indices.map((index, group) => {
        let low = Infinity, high = -Infinity;
        for(let condition = 0; condition < conditions; condition++){
          const values = observations(group, condition);
          if(!values.length) continue;
          const extent = nativeBarExtent(values, metric, target.direction, {
            includeObservations: target.points === 'overlay',
            includeZero: target.column && target.points === 'none', grouped: !target.column
          });
          low = Math.min(low, extent.low); high = Math.max(high, extent.high);
        }
        if(!Number.isFinite(low) || !Number.isFinite(high)) throw new Error('An empty Prism Bar series cannot be written safely.');
        const plot = records.get(index);
        // Prism retains the dormant orthogonal extent pair when flipped.
        const extentOffset = target.flipped ? 26 : 42;
        putFloat(plot.start + extentOffset, low);
        putFloat(plot.start + extentOffset + 8, high);
        uint16(plot.start + 12, profile.errorCode);
        return { low, high };
      });
      number(target.selector.start + 12, profile.presentationCode, 1);
      // The native stacked-axis cache is conservative: sum positive series
      // maxima even when they occur at different categories. PZFX also
      // sums negative minima; modern Prism retains the smallest minimum.
      // These are native cache semantics, not ordinary stacked geometry.
      const axisBounds = target.groupLayout === 'stacked'
        ? [{ low: options.sourceFormat === 'pzfx' && bounds.some(bound => bound.low < 0)
            ? bounds.reduce((sum, bound) => sum + Math.min(0, bound.low), 0)
            : Math.min(...bounds.map(bound => bound.low)),
          high: bounds.some(bound => bound.high > 0)
            ? bounds.reduce((sum, bound) => sum + Math.max(0, bound.high), 0)
            : Math.max(...bounds.map(bound => bound.high)) }]
        : bounds;
      patchDistributionAxisBounds(axisBounds, { axis: target.flipped ? 'x' : 'y', nativeAutoRange: true });
    }

    function patchColumnIndividualSummary(edit, target) {
      const mode = context.reader.columnIndividualSummaries[edit.value];
      const indices = options.seriesIndices;
      const model = options.columnPresentation;
      const ci = Number(model?.config?.stats?.ciLevel ?? 0.95);
      if (!mode || target.summary !== edit.baseline || options.graphType !== 'strip' || !Array.isArray(model?.data)
        || model.config?.tableFormat === 'grouped' || !Array.isArray(indices)
        || indices.length !== target.plots.length || new Set(indices).size !== indices.length
        || (edit.value.endsWith('-ci') && ci !== 0.95)) {
        throw new Error('The individual-value summary edit does not match the verified Prism layout.');
      }
      // Preserve the contextual flag where its target profile is verified.
      // Independent native bit-isolation probes also establish the ordinary
      // zero-bit encoding for these source profiles; use that canonical form
      // for targets without a verified alternate flag.
      const alternateFlag = target.alternateFlag
        && context.reader.columnIndividualSummarySupportsAlternateFlag(edit.value, target.scale) ? 1 : 0;
      const records = groupedPlotRecords(target.plots, indices);
      const observations = seriesObservations(model, 1, 1);
      const bounds = indices.map((index, column) => {
        const plot = records.get(index);
        const values = observations(column, 0);
        const extent = columnIndividualExtent(values, edit.value);
        const offset = plot.start;
        putFloat(offset + 42, extent.low);
        putFloat(offset + 50, extent.high);
        number(offset + 12, mode.errorCode, 1);
        number(offset + 14, 2, 1);
        number(offset + 19, 1, 1);
        number(offset + 58, mode.drawFlags, 1);
        number(offset + 59, mode.centerFlags | (target.flipped ? 0x80 : 0), 1);
        number(offset + 112, mode.flags | alternateFlag, 1);
        return extent;
      });
      number(target.presentation.start + 12, mode.presentationCode, 1);
      patchDistributionAxisBounds(bounds, { axis: target.valueAxis, nativeAutoRange: true });
    }
    function patchGroupedBodyStyle(group, conditions, index, raw, fields, config) {
      const baseFill = config.colorMode === 'unified' ? config.fill : (config.colors?.[group] || config.fill);
      const baseBorder = config.colorMode === 'unified' ? config.border : (config.borderColors?.[group] || config.border);
      const effective = Array.from({ length: conditions }, (_, condition) => {
        const style = config.shapeStyles?.[group * conditions + condition] || config.shapeGlobalStyle || {};
        return { fill: style.fill || baseFill, border: style.borderColor || baseBorder,
          width: style.thickness ?? config.borderWidth };
      });
      if (!effective.every(style => sameColor(style.fill, effective[0].fill)
        && sameColor(style.border, effective[0].border) && Number(style.width) === Number(effective[0].width))) {
        throw new Error('Prism grouped graphs require one shared body style per group.');
      }
      const fill = colorBytes(effective[0].fill), border = colorBytes(effective[0].border);
      if (!fill || !border) throw new Error('Prism grouped body colors are not representable.');
      const width = Number(effective[0].width);
      const points = width === 0 ? 0 : prismPointsFromPixels(width, 0, 128);
      if (!Number.isFinite(points) || points < 0) throw new Error('Prism grouped body border is not representable.');
      if (['box', 'violin'].includes(config.graphType)) {
        if (width === 0) throw new Error('This Prism distribution presentation requires a visible shared body/summary border.');
        for (let condition = 0; condition < conditions; condition += 1) {
          const summary = config.summaryStyles?.[group * conditions + condition] || config.summaryGlobalStyle || {};
          if ((summary.color && !sameColor(summary.color, effective[0].border))
            || (summary.thickness != null && Number(summary.thickness) !== width)) {
            throw new Error('Prism distribution bodies and summaries require the same color and width.');
          }
        }
      }
      const target = { index, raw, fields };
      seriesColor(target, 'fillcolor', fill);
      if (knownSolidFill(target) && !requestedPatterns.has(target.index)) seriesColor(target, 'patterncolor', fill);
      seriesColor(target, 'BarBoxBordercolor', border);
      seriesColor(target, 'bordercolor', border);
      put(after, raw.styleRecordStart + 63, fill, writes);
      const encoded = new Uint8Array(4);
      new DataView(encoded.buffer).setFloat32(0, points === 0 ? 0 : (points + 1) * 6, true);
      put(after, raw.borderThickness.offset, encoded, writes);
    }
    function patchGroupedDistributionPresentation() {
      const typeEdit = resolved.find(item => item.target.kind === 'graphType');
      const targetType = typeEdit?.edit.value;
      if (!typeEdit || options.component !== 'box' || options.tableFormat !== 'grouped'
        || options.dataFormat !== 'y_replicates' || !['box', 'violin'].includes(targetType)) return false;
      const sourceType = context.reader.extractColumnGraphType(context.outer);
      if (!['bar', 'strip', 'box', 'violin'].includes(sourceType) || typeEdit.edit.baseline !== sourceType) return false;
      const model = options.groupedPresentation, config = model?.config || {};
      const conditions = Number(options.groupedConditionCount), indices = options.seriesIndices;
      const plots = context.outer.records.filter(record => record.type === 0x8028);
      const settings = context.outer.records.filter(record => record.type === 0x009e && record.size === 142);
      const headers = context.outer.records.filter(record => record.type === 0x0013 && record.size === 48);
      const rule = config.whisker?.rule || 'iqr15';
      if (config.tableFormat !== 'grouped' || !Array.isArray(model?.data)
        || !Number.isInteger(conditions) || conditions < 1 || !Array.isArray(indices)
        || indices.length !== plots.length || new Set(indices).size !== plots.length
        || plots.some(record => record.size !== 144) || settings.length !== 1 || headers.length !== 1
        || !['iqr15', 'range'].includes(rule) || config.pointMode !== 'none' || config.flipAxes === true
        || config.showCaps === false) {
        throw new Error('This grouped distribution presentation is not supported by the verified Prism writer.');
      }
      const observations = seriesObservations(model, conditions);
      const seriesRecords = groupedPlotRecords(plots, indices);
      const bounds = [];
      const violin = targetType === 'violin';
      number(headers[0].start + 26, violin ? 4 : 3, 1);
      number(headers[0].start + 42, violin ? 59 : 1, 1);
      const p = settings[0].start;
      number(p + 12, 0xffffffff, 4);
      [22, 50, 74, 124].forEach(offset => number(p + offset, violin && offset === 124 ? 59 : 33, 1));
      for (let group = 0; group < indices.length; group += 1) {
        const index = indices[group], plot = seriesRecords.get(index);
        const raw = context.raw?.[index], fields = context.fields?.[index];
        if (!raw || !fields) throw new Error('This Prism distribution style layout is not supported.');
        let low = Infinity, high = -Infinity;
        for (let condition = 0; condition < conditions; condition += 1) {
          for (const value of observations(group, condition)) {
            low = Math.min(low, value); high = Math.max(high, value);
          }
        }
        if (!Number.isFinite(low) || !Number.isFinite(high)) throw new Error('An empty grouped series cannot be written safely.');
        bounds.push({ low, high });
        putFloat(plot.start + 42, low); putFloat(plot.start + 50, high);
        number(plot.start + 10, 0, 1); number(plot.start + 12, 0, 1);
        number(plot.start + 14, 2, 1); number(plot.start + 19, 1, 1);
        number(plot.start + 58, context.bytes[plot.start + 58] & ~4, 1);
        number(plot.start + 59, context.bytes[plot.start + 59] | 4, 1);
        number(plot.start + 66, violin ? 1 : 0, 1); number(plot.start + 110, 3, 1);
        const s = raw.styleRecordStart;
        number(s + 71, 0, 1);
        [67, 133, 181, 297].forEach(offset => number(s + offset, violin && [67, 297].includes(offset) ? 11 : 4, 1));
        [24, 105].forEach(offset => number(s + offset, rule === 'iqr15' ? 1 : 0, 1));
        number(s + 125, 0, 1);
        number(s + 301, violin ? 2 : 255, 1); number(s + 302, violin ? 0 : 255, 1);
        patchGroupedBodyStyle(group, conditions, index, raw, fields, config);
      }
      patchDistributionAxisBounds(bounds);
      return true;
    }
    function patchGroupedIndividualPresentation() {
      const typeEdit = resolved.find(item => item.target.kind === 'graphType');
      if (!typeEdit || options.component !== 'box' || options.tableFormat !== 'grouped'
        || options.dataFormat !== 'y_replicates' || typeEdit.edit.value !== 'strip') return false;
      if (context.reader.extractColumnGraphType(context.outer) !== 'bar' || typeEdit.edit.baseline !== 'bar') return false;
      const model = options.groupedPresentation, config = model?.config || {};
      const summary = config.individualSummary || 'median-point';
      const plots = context.outer.records.filter(record => record.type === 0x8028);
      const presentation = context.outer.records.filter(record => record.type === 0x009e && [52, 142].includes(record.size));
      const conditions = Number(options.groupedConditionCount), indices = options.seriesIndices, rows = model?.data;
      if (config.tableFormat !== 'grouped' || !['median-point', 'none'].includes(summary)
        || !Array.isArray(rows) || !Number.isInteger(conditions) || conditions < 1
        || !Array.isArray(indices) || indices.length !== plots.length || new Set(indices).size !== plots.length
        || plots.some(record => record.size !== 144) || presentation.length !== 1) {
        throw new Error('This grouped individual-value presentation is not supported by the verified Prism writer.');
      }
      const observations = seriesObservations(model, conditions);
      const seriesRecords = groupedPlotRecords(plots, indices);
      const p = presentation[0].start;
      const presentationOffsets = presentation[0].size === 52 ? [22, 50] : [22, 50, 74, 124];
      if (context.bytes[p + 12] !== 133 || presentationOffsets.some(offset => context.view.getUint16(p + offset, true) !== 1)) {
        throw new Error('Prism grouped bar settings do not match the verified layout.');
      }
      number(p + 12, summary === 'none' ? 144 : 140, 1);
      presentationOffsets.forEach(offset => number(p + offset, 37, 1));
      const bounds = [];
      for (let group = 0; group < indices.length; group += 1) {
        const plot = seriesRecords.get(indices[group]);
        const styles = plot ? (context.outer.nodes.get(plot.offset)?.children || [])
          .filter(record => record.type === 0x009c && record.size !== 4) : [];
        const style = styles.length === 1 ? styles[0] : null;
        if (!plot || !style || ![177, 305, 313, 317, 321].includes(style.size) || context.view.getUint16(plot.start + 10, true) !== 1
          || context.view.getUint16(plot.start + 110, true) !== 5) throw new Error('Prism grouped bar series is not recognized.');
        let low = Infinity, high = -Infinity;
        for (let condition = 0; condition < conditions; condition += 1) {
          for (const value of observations(group, condition)) {
            low = Math.min(low, value);
            high = Math.max(high, value);
          }
        }
        if (!Number.isFinite(low) || !Number.isFinite(high)) throw new Error('An empty grouped series cannot be written safely.');
        bounds.push({ low, high });
        putFloat(plot.start + 42, low); putFloat(plot.start + 50, high);
        number(plot.start + 8, 0, 1); number(plot.start + 12, 0, 1);
        number(plot.start + 14, summary === 'none' ? 2 : 0, 1);
        number(plot.start + 19, summary === 'none' ? 1 : 0, 1);
        number(plot.start + 58, summary === 'none' ? context.bytes[plot.start + 58] & ~4 : context.bytes[plot.start + 58] | 4, 1);
        number(plot.start + 59, summary === 'none' ? context.bytes[plot.start + 59] & ~4 : context.bytes[plot.start + 59] | 4, 1);
        number(plot.start + 110, 3, 1);
        [67, 133, ...(style.size > 297 ? [181, 297] : [])].forEach(offset => number(style.start + offset, 3, 1));
      }
      patchDistributionAxisBounds(bounds);
      return true;
    }
    function patchGroupedBarPresentation() {
      const typeEdit = resolved.find(item => item.target.kind === 'graphType');
      const errorEdit = resolved.find(item => item.target.kind === 'groupedBarErrorMode');
      if (!typeEdit && !errorEdit) return false;
      const sourceType = context.reader.extractColumnGraphType(context.outer);
      const targetType = typeEdit ? String(typeEdit.edit.value || '') : sourceType;
      const single = options.dataFormat === 'y_single';
      if (options.component !== 'box' || options.tableFormat !== 'grouped'
        || !['y_single', 'y_replicates'].includes(options.dataFormat) || !['strip', 'bar'].includes(sourceType)
        || targetType !== 'bar' || (typeEdit && typeEdit.edit.baseline !== sourceType)) return false;
      const model = options.groupedPresentation;
      const config = model?.config || {};
      const mode = config.errorMode;
      const rows = model?.data;
      const conditions = Number(options.groupedConditionCount);
      const indices = options.seriesIndices;
      const plots = context.outer.records.filter(record => record.type === 0x8028);
      const presentation = context.outer.records.filter(record => record.type === 0x009e && record.size === 142);
      if (config.tableFormat !== 'grouped' || !['upper', 'both'].includes(mode)
        || (single && mode !== 'upper') || config.barSummary !== 'mean-sd'
        || config.pointMode !== 'none' || !Array.isArray(rows) || !Number.isInteger(conditions) || conditions < 1
        || !Array.isArray(indices) || indices.length !== plots.length || new Set(indices).size !== plots.length
        || plots.some(record => record.size !== 144) || presentation.length !== 1) {
        throw new Error('This grouped bar presentation is not supported by the verified Prism writer.');
      }
      if (errorEdit && (errorEdit.edit.baseline !== readGraphStyleTarget(context, errorEdit.target)
        || errorEdit.edit.value !== mode)) throw new Error('Prism grouped error-bar baseline does not match.');
      const observations = seriesObservations(model, conditions);
      const seriesRecords = groupedPlotRecords(plots, indices);
      const groups = [];
      for (let group = 0; group < indices.length; group += 1) {
        const plot = seriesRecords.get(indices[group]);
        const raw = context.raw?.[indices[group]], fields = context.fields?.[indices[group]];
        if (!plot || !raw || !fields || context.view.getUint16(plot.start + 10, true) !== (single ? 0 : 1)
          || context.view.getUint16(plot.start + 110, true) !== (single || sourceType === 'strip' ? 3 : 5)) {
          throw new Error('Prism grouped series records are not in the verified layout.');
        }
        let low = Infinity, high = -Infinity;
        for (let condition = 0; condition < conditions; condition += 1) {
          const values = observations(group, condition);
          if (!values.length) continue;
          const extent = nativeBarExtent(values, config.barSummary, mode, { grouped: true });
          low = Math.min(low, extent.low);
          high = Math.max(high, extent.high);
        }
        if (!Number.isFinite(low) || !Number.isFinite(high)) throw new Error('An empty grouped series cannot be written safely.');
        groups.push({ group, plot, raw, fields, low, high });
      }
      const p = presentation[0].start;
      if (sourceType === 'strip') {
        if (context.bytes[p + 12] !== (single ? 132 : 140)
          || [22, 50, 74, 124].some(offset => context.view.getUint16(p + offset, true) !== 37)) {
          throw new Error('Prism grouped graph settings do not match the verified individual-value layout.');
        }
        number(p + 12, single ? 0xffffffff : 133, single ? 4 : 1);
        [22, 50, 74, 124].forEach(offset => number(p + offset, 1, 1));
        if (single) {
          const graph = context.outer.records.filter(record => record.type === 0x0013 && record.size === 48);
          if (graph.length !== 1) throw new Error('Prism grouped graph header is not recognized.');
          number(graph[0].start + 26, options.sourceFormat === 'pzfx' ? 3 : 2, 1);
          number(graph[0].start + 29, 0, 1);
        }
      }
      for (const item of groups) {
        const { group, plot, raw, fields } = item;
        putFloat(plot.start + 42, item.low);
        putFloat(plot.start + 50, item.high);
        number(plot.start + 8, mode === 'upper' ? 0 : 2, 1);
        number(plot.start + 12, single ? 0 : 1, 1);
        if (sourceType === 'strip') {
          if (single) {
            number(plot.start + 58, context.bytes[plot.start + 58] & ~4, 1);
            number(plot.start + 94, 0, 1);
            number(plot.start + 112, 64, 1);
            number(raw.styleRecordStart + 149, 0, 1);
            number(raw.styleRecordStart + 301, 0, 1);
            number(raw.styleRecordStart + 302, 0, 1);
          } else {
            number(plot.start + 59, context.bytes[plot.start + 59] & ~4, 1);
            number(plot.start + 110, 5, 1);
          }
          [67, 133, 181, 297].forEach(offset => number(raw.styleRecordStart + offset, 1, 1));
          patchGroupedBodyStyle(group, conditions, indices[group], raw, fields, config);
        }
      }
      patchDistributionAxisBounds(groups);
      return true;
    }
    function patchXYBoxType(edit) {
      const from = context.reader.extractColumnGraphType(context.outer);
      const to = String(edit.value || '').toLowerCase();
      if (from !== edit.baseline) throw new Error('Prism graph type baseline does not match its source.');
      if (from === to) return;
      if (options.tableFormat !== 'xy' || options.dataFormat !== 'y_replicates'
        || !['strip', 'box'].includes(from) || !['strip', 'box'].includes(to)) {
        throw new Error('This Prism graph type change is not yet supported.');
      }
      const records = type => context.outer.records.filter(record => record.type === type);
      const graph = records(0x0013);
      const presentation = records(0x009e);
      const plots = records(0x8028);
      const styles = records(0x009c).filter(record => record.size === 313);
      const sourceCode = from === 'strip' ? 3 : 4;
      const targetCode = to === 'strip' ? 3 : 4;
      const sourceMode = from === 'strip' ? 1 : 2;
      const targetMode = to === 'strip' ? 1 : 2;
      if (graph.length !== 1 || graph[0].size !== 48 || presentation.length !== 1 || presentation[0].size !== 142
        || context.bytes[graph[0].start + 26] !== (from === 'strip' ? 13 : 15)
        || !plots.length || plots.some(record => record.size !== 144 || context.bytes[record.start + 126] !== sourceCode)
        || styles.length !== plots.length || styles.some(record => context.bytes[record.start + 67] !== sourceCode)) {
        throw new Error('The Prism XY graph records do not match the verified type layout.');
      }
      const p = presentation[0].start;
      const expectedHeader = from === 'strip' ? [140, 8, 0, 0] : [255, 255, 255, 255];
      if (!expectedHeader.every((value, index) => context.bytes[p + 12 + index] === value)
        || [20, 44, 48, 68, 72, 118, 122].some(offset => context.bytes[p + offset] !== sourceCode)
        || [22, 50, 74, 124].some(offset => context.bytes[p + offset] !== sourceMode)
        || styles.some(record => [129, 133, 177, 181, 293, 297].some(offset => context.bytes[record.start + offset] !== sourceCode))) {
        throw new Error('The Prism XY type settings have an unverified form.');
      }
      const numberOverrides = new Set(resolved.filter(item => item.target.kind === 'lineWidth')
        .map(item => item.target.raw.plotRecordStart));
      const bodyOverrides = new Set(resolved.filter(item => item.target.kind === 'borderWidth')
        .map(item => item.target.raw.styleRecordStart));
      [14, 38, 40].forEach(offset => number(graph[0].start + offset, targetCode, 1));
      number(graph[0].start + 26, to === 'strip' ? 13 : 15, 1);
      number(graph[0].start + 42, targetMode, 1);
      put(after, p + 12, to === 'strip' ? [140, 8, 0, 0] : [255, 255, 255, 255], writes);
      [20, 44, 48, 68, 72, 118, 122].forEach(offset => number(p + offset, targetCode, 1));
      [22, 50, 74, 124].forEach(offset => number(p + offset, targetMode, 1));
      for (const plot of plots) {
        number(plot.start + 10, to === 'strip' ? 1 : 0, 1);
        number(plot.start + 58, to === 'strip' ? context.bytes[plot.start + 58] | 4 : context.bytes[plot.start + 58] & ~4, 1);
        number(plot.start + 94, to === 'strip' ? 0 : 10, 1);
        number(plot.start + 126, targetCode, 1);
        if (to === 'strip' && !numberOverrides.has(plot.start)) number(plot.start + 92, 9, 1);
      }
      for (const style of styles) {
        number(style.start + 66, to === 'strip' ? 0 : 255, 1);
        number(style.start + 67, targetCode, 1);
        number(style.start + 71, to === 'strip' ? 1 : 0, 1);
        [129, 133, 177, 181, 293, 297].forEach(offset => number(style.start + offset, targetCode, 1));
        number(style.start + 149, to === 'strip' ? 0 : 10, 1);
        put(after, style.start + 255, to === 'strip' ? [64, 65] : [192, 64], writes);
        if (!bodyOverrides.has(style.start)) {
          const width = new Uint8Array(4);
          new DataView(width.buffer).setFloat32(0, to === 'strip' ? 0 : 18, true);
          put(after, style.start + 265, width, writes);
        }
        const plot = context.raw && Object.values(context.raw).find(item => item.styleRecordStart === style.start);
        if (to === 'strip' && plot && !numberOverrides.has(plot.plotRecordStart)) number(style.start + 145, 9, 1);
      }
    }
    function patchColumnGraphProfile(typeEdit, flipEdit, pointModeEdit, errorModeEdit) {
      const fromType = context.reader.extractColumnGraphType(context.outer);
      const fromFlip = context.reader.extractColumnFlipAxes(context.outer);
      const toType = typeEdit ? String(typeEdit.edit.value || '').toLowerCase() : fromType;
      const toFlip = flipEdit ? flipEdit.edit.value : fromFlip;
      const sourcePointMode = ['bar', 'box'].includes(fromType)
        ? context.reader.extractColumnPointMode(context.outer) : '';
      const sourcePlotModes = context.reader.extractSeriesPlotModes(context.outer) || [];
      const sourceErrorMode = fromType === 'bar' && sourcePlotModes.length
        && sourcePlotModes.every(mode => mode.errorDirectionCode === sourcePlotModes[0].errorDirectionCode)
        ? ({ 0: 'upper', 2: 'both' }[sourcePlotModes[0].errorDirectionCode] || '') : '';
      const requestedPointMode = pointModeEdit
        ? String(pointModeEdit.edit.value || '').toLowerCase()
        : toType === 'bar'
          ? (fromType === 'bar' ? sourcePointMode
            : String(options.columnPresentation?.config?.pointMode || 'overlay').toLowerCase())
          : (fromType === toType ? sourcePointMode
            : String(options.columnPresentation?.config?.pointMode || 'overlay').toLowerCase());
      const requestedErrorMode = errorModeEdit
        ? String(errorModeEdit.edit.value || '').toLowerCase()
        : toType === 'bar'
          ? (fromType === 'bar' ? sourceErrorMode
            : String(options.columnPresentation?.config?.errorMode || 'upper').toLowerCase()) : 'upper';
      const writableColumnTypes = ['strip', 'bar', 'box', 'violin'];
      if (!['strip', 'bar', 'box', 'violin'].includes(fromType)
        || (typeEdit && typeEdit.edit.baseline !== fromType)
        || typeof fromFlip !== 'boolean' || (flipEdit && (flipEdit.edit.baseline !== fromFlip || typeof toFlip !== 'boolean'))
        || (pointModeEdit && pointModeEdit.edit.baseline !== sourcePointMode)
        || (errorModeEdit && errorModeEdit.edit.baseline !== sourceErrorMode)
        || (fromType === 'bar' && !['overlay', 'none'].includes(sourcePointMode))) {
        throw new Error('The Prism Column graph profile does not match its save baseline.');
      }
      if (fromType === toType && fromFlip === toFlip
        && (fromType !== 'bar' || (sourcePointMode === requestedPointMode && sourceErrorMode === requestedErrorMode))) return true;
      if (fromType !== toType && (!writableColumnTypes.includes(fromType) || !writableColumnTypes.includes(toType))) {
        throw new Error('This Prism Column graph type conversion is not yet supported.');
      }
      const source = columnOrientationProfile(fromType, fromFlip, options.sourceFormat, sourcePointMode);
      const target = columnOrientationProfile(toType, toFlip, options.sourceFormat, requestedPointMode);
      const graph = context.outer.records.filter(record => record.type === 0x0013 && record.size === 48);
      const presentation = context.outer.records.filter(record => record.type === 0x009e && record.size === 142);
      const plots = context.outer.records.filter(record => record.type === 0x8028 && record.size === 144);
      const styles = context.outer.records.filter(record => record.type === 0x009c && record.size === 313);
      if (!source || !target || graph.length !== 1 || presentation.length !== 1
        || plots.length < 1 || plots.length !== styles.length) {
        throw new Error('The Prism Column graph profile has an unsupported record layout.');
      }
      const graphStart = graph[0].start;
      const graphSignature = [14, 38, 40, 42].map(offset => context.view.getUint16(graphStart + offset, true));
      // Byte 26 varies within a fixed typed Column signature (it changes with
      // native axis/range profiles), so it cannot establish the source graph
      // type. The typed signature and the independent orientation flags do.
      if (!graphSignature.every((value, index) => value === source.signature[index])
        || ![4, 5, 16, 20].every((offset, index) => context.bytes[graphStart + offset] === source.geometry[index])
        || ![29, 42].every((offset, index) => context.bytes[graphStart + offset] === source.header[index + 1])) {
        throw new Error('The Prism Column graph header is not in the verified source profile.');
      }
      const p = presentation[0].start;
      const presentationOffsets = [22, 38, 50, 58, 59, 74, 124, 136];
      if (!presentationOffsets.every((offset, index) => context.bytes[p + offset] === source.presentation[index])) {
        throw new Error('The Prism Column presentation is not in the verified source profile.');
      }
      const plotOffsets = [14, 19, 59, 62, 98, 100, 106, 107];
      const plotsMatchSourceProfile = plots.every(plot => {
        const standard = plotOffsets.every((offset, index) => context.bytes[plot.start + offset] === source.plot[index]);
        const individualValues = fromType === 'strip' && !fromFlip
          && context.bytes[plot.start + 14] === 2 && context.bytes[plot.start + 19] === 1
          && plotOffsets.slice(2).every((offset, index) => context.bytes[plot.start + offset] === source.plot[index + 2]);
        return standard || individualValues;
      });
      if (!plotsMatchSourceProfile
        || styles.some(style => ![28, 81, 259, 311].every((offset, index) => context.bytes[style.start + offset] === source.style[index]))) {
        throw new Error('The Prism Column series are not in the verified source profile.');
      }
      if (options.sourceFormat === 'prism') {
        const profileChanged = fromType !== toType || fromFlip !== toFlip
          || (fromType === 'bar' && (sourcePointMode !== requestedPointMode || sourceErrorMode !== requestedErrorMode));
        if (profileChanged) {
          const expectedLabels = {
            strip: { normal: [42, 0, 66, 0, 108, 0, 97, 0, 99, 0, 107, 0, 32, 0, 97, 0, 110],
              flipped: [42, 0, 66, 0, 108, 0, 97, 0, 99, 0] },
            bar: { normal: [42, 0, 66, 0, 108, 0, 97, 0, 99, 0], flipped: [42, 0, 66, 0, 108, 0] },
            box: { normal: [42, 0, 66, 0, 108, 0, 97, 0, 99, 0], flipped: [42, 0, 66, 0, 108, 0] },
            violin: { normal: [42, 0, 66, 0, 108, 0, 97, 0, 99, 0], flipped: [42, 0, 66, 0, 108, 0] }
          };
          const barOverlayLabel = [42, 0, 66, 0, 108, 0];
          const sourceOrientation = fromFlip ? 'flipped' : 'normal';
          const targetOrientation = toFlip ? 'flipped' : 'normal';
          const targetOverlayHeader = fromType === 'strip' && !fromFlip && toType === 'bar'
            && requestedPointMode === 'overlay';
          const sourceLabel = fromType === 'bar' && sourcePointMode === 'overlay'
            ? barOverlayLabel : expectedLabels[fromType][sourceOrientation];
          const targetLabel = toType === 'bar' && requestedPointMode === 'overlay'
            ? barOverlayLabel : expectedLabels[toType][targetOrientation];
          const sourceNameType = fromType === 'strip' && !fromFlip ? 0x1009 : 0x0009;
          const targetNameType = toType === 'strip' && !toFlip ? 0x1009 : 0x0009;
          let typeRecord = context.outer.records.filter(record => record.type === sourceNameType);
          const labelRecord = context.outer.records.filter(record => record.type === 0x0081);
          const targetLabelAlreadyPresent = targetOverlayHeader && labelRecord.length === 1
            && labelRecord[0].size === targetLabel.length
            && targetLabel.every((value, index) => context.bytes[labelRecord[0].start + index] === value);
          if (!typeRecord.length && targetLabelAlreadyPresent) {
            typeRecord = context.outer.records.filter(record => record.type === targetNameType
              && record.size === 29 && context.outer.nodes.get(record.offset)?.parent?.type === 0x8012);
          }
          if (labelRecord.length !== 1 || typeRecord.length !== 1
            || context.outer.nodes.get(labelRecord[0].offset)?.parent?.type !== 0x8080
            || context.outer.nodes.get(typeRecord[0].offset)?.parent?.type !== 0x8012
            || (!targetLabelAlreadyPresent && (labelRecord[0].size !== sourceLabel.length
              || !sourceLabel.every((value, index) => context.bytes[labelRecord[0].start + index] === value)))
            || typeRecord[0].size !== 29) {
            throw new Error('The Prism Column graph-type records are not in the verified source profile.');
          }
          if (!targetLabelAlreadyPresent) {
            const suffix = targetLabel.slice(sourceLabel.length);
            if (labelRecord[0].size !== targetLabel.length) {
              resizeRecord(labelRecord[0], labelRecord[0].type, targetLabel.length, suffix);
            }
          }
          put(after, typeRecord[0].offset, [0x09, targetNameType === 0x1009 ? 0x10 : 0x00], writes);

          const graphPresentation = context.outer.records.filter(record => record.type === 0x000a);
          const sourceHasStripDefaults = fromType === 'strip' && !fromFlip;
          const targetHasStripDefaults = toType === 'strip' && !toFlip;
          const sourceSize = sourceHasStripDefaults ? 301 : 300;
          const targetSize = targetHasStripDefaults ? 301 : 300;
          const sourceSettings = [[24, 2], [28, 84], [29, 40], [32, 2], [33, 2], [36, 102],
            [38, 114], [80, 70], [82, 82], [287, 0], [292, 1]];
          const targetSettings = [[24, 0], [28, 0], [29, 0], [32, 0], [33, 0], [36, 0],
            [38, 0], [80, 0], [82, 0], [287, 255], [292, 0]];
          const expected = sourceHasStripDefaults ? sourceSettings : targetSettings;
          const requested = targetHasStripDefaults ? sourceSettings : targetSettings;
          const sourceSettingsMatch = graphPresentation.length === 1 && graphPresentation[0].size === sourceSize
            && context.outer.nodes.get(graphPresentation[0].offset)?.parent?.type === 0x8012
            && expected.every(([offset, value]) => context.bytes[graphPresentation[0].start + offset] === value);
          const alreadyTargetSettingsMatch = targetOverlayHeader && graphPresentation.length === 1
            && graphPresentation[0].size === targetSize
            && context.outer.nodes.get(graphPresentation[0].offset)?.parent?.type === 0x8012
            && requested.every(([offset, value]) => context.bytes[graphPresentation[0].start + offset] === value);
          if (!sourceSettingsMatch && !alreadyTargetSettingsMatch) {
            throw new Error('The Prism Column graph settings do not match the verified source profile.');
          }
          requested.forEach(([offset, value]) => number(graphPresentation[0].start + offset, value, 1));
          if (graphPresentation[0].size !== targetSize) {
            resizeRecord(graphPresentation[0], graphPresentation[0].type, targetSize,
              targetSize > graphPresentation[0].size ? [0] : []);
          }
        }
      }
      const barPresentationChanged = fromType === 'bar' && toType === 'bar'
        && (sourcePointMode !== requestedPointMode || sourceErrorMode !== requestedErrorMode);
      if (fromType !== toType || barPresentationChanged) {
        const config = options.columnPresentation?.config || {};
        const model = options.columnPresentation;
        const indices = options.seriesIndices;
        const modes = context.reader.extractSeriesPlotModes(context.outer);
        const sourceTypeStyle = columnTypeStyleProfile(fromType, sourcePointMode, sourceErrorMode);
        const targetTypeStyle = columnTypeStyleProfile(toType, requestedPointMode, requestedErrorMode);
        const sourceErrorDirection = sourceTypeStyle?.errorDirection[fromFlip ? 'flipped' : 'normal'];
        const targetErrorDirection = targetTypeStyle?.errorDirection[toFlip ? 'flipped' : 'normal'];
        const targetIndividualSummary = config.individualSummary || 'median-point';
        const sourceBoxPointModes = fromType === 'box' ? context.reader.extractColumnPointModes(context.outer) : null;
        const modesMatchSource = modes && modes.length === plots.length && modes.every(mode =>
          mode.presentationCode === sourceTypeStyle.presentation
          && mode.errorCode === sourceTypeStyle.error
          && mode.errorDirectionCode === sourceErrorDirection
          && (fromType !== 'strip' || fromFlip || mode.columnSummary === 'median-point'));
        const targetBoxPointModeValid = toType !== 'box' || ['overlay', 'none'].includes(requestedPointMode);
        const targetBarPointModeValid = toType !== 'bar' || ['overlay', 'none'].includes(requestedPointMode);
        if (options.component !== 'box' || options.tableFormat !== 'column' || options.dataFormat !== 'y_single'
          || options.sourceFormat !== 'prism' || (toType === 'bar' && ((config.barSummary || 'mean-sd') !== 'mean-sd'
            || !['upper', 'both'].includes(requestedErrorMode)))
          || (toType !== 'bar' && targetIndividualSummary !== 'median-point')
          || !targetBoxPointModeValid || !targetBarPointModeValid
          || !Array.isArray(model?.data) || !Array.isArray(indices) || indices.length !== plots.length
          || new Set(indices).size !== indices.length || !modesMatchSource
          || (fromType === 'box' && (!Array.isArray(sourceBoxPointModes)
            || sourceBoxPointModes.length !== plots.length
            || sourceBoxPointModes.some(mode => typeof mode.pointsVisible !== 'boolean')))) {
          throw new Error('This Prism Column Strip/Bar/Box/Violin conversion does not match the verified display settings.');
        }
        const series = groupedPlotRecords(plots, indices);
        const observations = seriesObservations(model, 1, 1);
        const bounds = [];
        for (let dataset = 0; dataset < indices.length; dataset += 1) {
          const plot = series.get(indices[dataset]);
          const values = observations(dataset, 0);
          if (!plot || !values.length || (toType === 'bar' && values.some(value => value <= 0))) {
            throw new Error('The verified Prism Column conversion requires non-empty series and positive Bar observations.');
          }
          const summary = toType === 'bar'
            ? ordinaryCategoricalSummary(values, config.barSummary || 'mean-sd') : null;
          const extent = toType === 'bar' ? { low: 0, high: summary.highValue }
            : columnIndividualExtent(values, 'median-point');
          const { low, high } = extent;
          if (!Number.isFinite(high)) throw new Error('Prism Column summary bounds cannot be represented.');
          if (toType === 'bar') {
            putFloat(plot.start + 42, low);
            putFloat(plot.start + 50, high);
            // Strip graphs have dormant native bar colors. When activating
            // bars, seed their fill from the current graph's body style.
            const index = indices[dataset];
            if (fromType !== 'bar' && !resolved.some(({ target }) =>
              target.index === index && target.color === 'fillcolor')) {
              const id = context.view.getUint16(plot.start, true);
              const style = { ...config.shapeGlobalStyle, ...config.shapeStyles?.[dataset],
                ...config.plotStyles?.[`plot:${id}`]?.traceShapeStyle };
              const fill = style.fill || style.color
                || (config.colorMode === 'individual' ? config.colors?.[dataset] : null)
                || config.fill;
              if (fill != null) {
                const rgba = colorBytes(fill);
                const target = { index, raw: context.raw?.[index], fields: context.fields?.[index] };
                if (!rgba || !target.raw || !target.fields) {
                  throw new Error('The Graphitix bar fill cannot be represented in this Prism graph.');
                }
                seriesColor(target, 'fillcolor', rgba);
                if (knownSolidFill(target) && !requestedPatterns.has(index)) {
                  seriesColor(target, 'patterncolor', rgba);
                }
              }
            }
          }
          number(plot.start + 8, targetErrorDirection, 1);
          number(plot.start + 10, targetTypeStyle.plotMode, 1);
          number(plot.start + 12, targetTypeStyle.error, 1);
          number(plot.start + 58, targetTypeStyle.drawFlags, 1);
          number(plot.start + 92, targetTypeStyle.errorBarStyle, 1);
          number(plot.start + 110, targetTypeStyle.presentation, 1);
          number(plot.start + 126, target.typeCode, 1);
          bounds.push({ low, high });
        }
        number(p + 12, targetTypeStyle.graphPresentationMarker, 1);
        [20, 44, 48, 68, 72, 118, 122].forEach(offset => number(p + offset, target.typeCode, 1));
        const styleTypeOffsets = [129, 133, 177, 181, 293, 297];
        styles.forEach(style => {
          // Prism needs the bar body enabled separately for bars with points.
          if (toType === 'bar' || fromType === 'bar') {
            const flags = context.bytes[style.start + 15];
            const barWithPoints = toType === 'bar' && requestedPointMode === 'overlay';
            number(style.start + 15, barWithPoints ? flags | 0x10 : flags & ~0x10, 1);
          }
          number(style.start + 66, targetTypeStyle.styleFillMode, 1);
          number(style.start + 67, target.typeCode, 1);
          number(style.start + 71, targetTypeStyle.styleBodyMode, 1);
          number(style.start + 145, targetTypeStyle.styleLineWidth, 1);
          number(style.start + 149, 10, 1);
          put(after, style.start + 255, targetTypeStyle.stylePattern, writes);
          const bodyWidthEdit = resolved.some(item => item.target.kind === 'borderWidth'
            && item.target.raw.styleRecordStart === style.start);
          if (!bodyWidthEdit) {
            const width = new Uint8Array(4);
            new DataView(width.buffer).setFloat32(0, 18, true);
            put(after, style.start + 265, width, writes);
          }
          styleTypeOffsets.forEach(offset => number(style.start + offset, target.typeCode, 1));
        });
        if (toType !== 'box') {
          styles.forEach(style => number(style.start + 125, 0, 1));
        }
        patchDistributionAxisBounds(bounds);
      }
      if (fromFlip !== toFlip) {
        [4, 5, 16, 20].forEach((offset, index) => number(graphStart + offset, target.geometry[index], 1));
      }
      [14, 38, 40, 42].forEach((offset, index) => number(graphStart + offset, target.signature[index], 1));
      [29, 42].forEach((offset, index) => number(graphStart + offset, target.header[index + 1], 1));
      if (toType !== 'box') number(graphStart + 26, target.header[0], 1);
      presentationOffsets.forEach((offset, index) => number(p + offset, target.presentation[index], 1));
      plots.forEach(plot => plotOffsets.forEach((offset, index) => {
        if (fromFlip === toFlip && ![14, 19, 59].includes(offset)) return;
        const symbolSizeEdit = offset === 62 && resolved.some(item => item.target.kind === 'size'
          && item.target.raw.plotRecordStart === plot.start);
        if (!symbolSizeEdit) number(plot.start + offset, target.plot[index], 1);
      }));
      styles.forEach(style => {
        if (fromFlip !== toFlip) {
          [28, 81, 259, 311].forEach((offset, index) => {
            const symbolSizeEdit = resolved.some(item => item.target.kind === 'size'
              && item.target.raw.styleRecordStart === style.start && item.target.raw.symbolSize.offset === style.start + offset);
            if (!symbolSizeEdit) number(style.start + offset, target.style[index], 1);
          });
        }
        number(style.start + 67, target.typeCode, 1);
      });
      return true;
    }
    const groupedPresentationPatched = options.tableFormat === 'grouped'
      && (patchGroupedDistributionPresentation() || patchGroupedIndividualPresentation() || patchGroupedBarPresentation());
    const columnTypeEdit = resolved.find(item => item.target.kind === 'graphType');
    const columnFlipEdit = resolved.find(item => item.target.kind === 'columnFlipAxes');
    const columnPointModeEdit = resolved.find(item => item.target.kind === 'columnPointMode');
    const columnErrorModeEdit = resolved.find(item => item.target.kind === 'columnBarErrorMode');
    const columnProfilePatched = options.component === 'box' && options.tableFormat === 'column'
      && Boolean(columnTypeEdit || columnFlipEdit
        || (columnPointModeEdit && context.reader.extractColumnGraphType(context.outer) === 'bar')
        || (columnErrorModeEdit && context.reader.extractColumnGraphType(context.outer) === 'bar'))
      ? patchColumnGraphProfile(columnTypeEdit, columnFlipEdit, columnPointModeEdit, columnErrorModeEdit) : false;
    for (const { edit, target } of resolved) {
      if (target.kind === 'graphType' && !groupedPresentationPatched && !columnProfilePatched) patchXYBoxType(edit);
      if (target.kind === 'columnFlipAxes' && !columnProfilePatched) {
        throw new Error('The Prism Column graph orientation is not supported for this table profile.');
      }
      if (target.kind === 'pieGraphType') {
        const code = { pie: 1, donut: 2, stacked: 4 }[String(edit.value || '').toLowerCase()];
        if (!code) throw new Error('Prism proportion graph type is not supported.');
        number(target.offset, code, 4);
      }
    }
    function patchColumnPointVisibility() {
      const visibilityEdits = resolved.filter(item => item.target.kind === 'columnPointVisibility');
      const graph = context.outer.records.filter(record => record.type === 0x0013 && record.size === 48);
      const plots = context.outer.records.filter(record => record.type === 0x8028 && record.size === 144);
      const fromType = context.reader.extractColumnGraphType(context.outer);
      const fromFlip = context.reader.extractColumnFlipAxes(context.outer);
      const toType = columnTypeEdit ? String(columnTypeEdit.edit.value || '').toLowerCase() : fromType;
      const toFlip = columnFlipEdit ? columnFlipEdit.edit.value : fromFlip;
      const modeEdits = toType === 'box'
        ? resolved.filter(item => item.target.kind === 'columnPointMode') : [];
      const targetBoxProfileChange = columnProfilePatched && toType === 'box'
        && (fromType !== 'box' || fromFlip !== toFlip);
      if (!modeEdits.length && !visibilityEdits.length && !targetBoxProfileChange) return;
      if (options.component !== 'box' || options.tableFormat !== 'column' || toType !== 'box') {
        throw new Error('Prism per-dataset point visibility is only supported for verified Column Box graphs.');
      }
      const target = columnOrientationProfile('box', toFlip, options.sourceFormat);
      const sourcePointMode = fromType === 'bar' ? context.reader.extractColumnPointMode(context.outer) : 'none';
      const source = columnOrientationProfile(fromType, fromFlip, options.sourceFormat, sourcePointMode);
      if (!target || !source || graph.length !== 1 || plots.length < 1
        || ![14, 38, 40, 42].every((offset, index) => context.view.getUint16(graph[0].start + offset, true) === source.signature[index])) {
        throw new Error('Prism Column Box graph header is not in the verified point-visibility layout.');
      }
      const modes = fromType === 'box' ? context.reader.extractColumnPointModes(context.outer) : [];
      const indices = Array.isArray(options.seriesIndices) ? options.seriesIndices : [];
      const dataSetIndices = fromType === 'box'
        ? modes.map(item => item.dataSetIndex) : indices;
      if (dataSetIndices.length !== plots.length || new Set(dataSetIndices).size !== dataSetIndices.length
        || (fromType === 'box' && modes.some(item => typeof item.pointsVisible !== 'boolean'))) {
        throw new Error('Prism point visibility contains an unsupported dataset encoding.');
      }
      const defaultVisible = fromType === 'box'
        ? null : String(options.columnPresentation?.config?.pointMode || 'overlay').toLowerCase() === 'overlay';
      const requested = new Map(dataSetIndices.map((index, position) => [index,
        fromType === 'box' ? modes[position].pointsVisible : defaultVisible]));
      for (const { edit } of modeEdits) {
        if (!['overlay', 'none'].includes(String(edit.value || '').toLowerCase())) {
          throw new Error('Prism supports only all-points or no-points display for this control.');
        }
        const visible = String(edit.value).toLowerCase() === 'overlay';
        requested.forEach((_value, index) => requested.set(index, visible));
      }
      for (const { edit, target } of visibilityEdits) {
        if (typeof edit.value !== 'boolean' || !requested.has(target.index)) {
          throw new Error('Prism point visibility must identify a mapped dataset and use a Boolean value.');
        }
        requested.set(target.index, edit.value);
      }
      const nextHidden = Array.from(requested.values()).filter(visible => !visible).length;
      const graphModeOffset = graph[0].start + 26;
      const nextGraphMode = target.header[0] - plots.length + nextHidden;
      if (!Number.isInteger(nextGraphMode) || nextGraphMode < 0 || nextGraphMode > 255) {
        throw new Error('Prism point-visibility count is outside the supported graph record range.');
      }
      dataSetIndices.forEach((dataSetIndex, position) => {
        const targetValue = requested.get(dataSetIndex);
        const originalValue = fromType === 'box' ? modes[position].pointsVisible : null;
        if (targetValue !== originalValue) {
          const raw = context.raw?.[dataSetIndex];
          if (!raw || raw.styleRecordStart == null) throw new Error('Prism point-visibility style record is not located.');
          number(raw.styleRecordStart + 125, targetValue ? 6 : 0, 1);
        }
      });
      if (nextGraphMode !== context.bytes[graphModeOffset]) number(graphModeOffset, nextGraphMode, 1);
    }
    patchColumnPointVisibility();
    function isOutlinedSymbol(code){ return code >= 6 && code <= 10; }
    function symbolOutlineActive(target) {
      const width = resolved.find(item => item.target.kind === 'symbolBorderWidth' && item.target.index === target.index);
      return width ? Number(width.edit.value) > 0 : isOutlinedSymbol(target.raw.shape.code);
    }
    const symbolCodes = { circle: 5, square: 1, triangle: 2, 'triangle-up': 2, 'triangle-down': 3, diamond: 4, star: 22 };
    function writeSymbolShape(target) {
      const sourceCode = target.raw.shape.code;
      const sourceOutlined = isOutlinedSymbol(sourceCode);
      const shapeEdit = resolved.find(item => item.target.kind === 'shape' && item.target.index === target.index);
      const base = shapeEdit ? symbolCodes[shapeEdit.edit.value] : (sourceOutlined ? sourceCode - 5 : sourceCode);
      const outlined = symbolOutlineActive(target);
      const nativeStyleSource = ['prism', 'pzfx'].includes(context.options.sourceFormat);
      const nativeXY = nativeStyleSource && context.options.tableFormat === 'xy';
      const columnTypeEdit = resolved.find(item => item.target.kind === 'graphType');
      const sourceColumnType = context.reader.extractColumnGraphType(context.outer);
      const targetColumnType = String(columnTypeEdit?.edit.value || context.options.graphType || '').toLowerCase();
      const conversionMatchesSource = columnTypeEdit
        && columnTypeEdit.edit.baseline === sourceColumnType
        && String(columnTypeEdit.edit.value || '').toLowerCase() === targetColumnType;
      if (base === 4 && (!nativeXY || !['scatter', 'line'].includes(context.options.component))) {
        throw new Error('Prism diamond marker writes require a native XY graph.');
      }
      if (base === 22) {
        const nativeColumnPointGraph = nativeStyleSource
          && context.options.component === 'box'
          && context.options.tableFormat === 'column'
          && ['bar', 'box', 'strip', 'violin'].includes(sourceColumnType)
          && ['bar', 'box', 'strip', 'violin'].includes(targetColumnType)
          && (sourceColumnType === targetColumnType || conversionMatchesSource);
        if (!(nativeXY && context.options.component === 'scatter') && !nativeColumnPointGraph) {
          throw new Error('Prism star marker writes require a native XY Scatter or Column Box-family graph.');
        }
        if (outlined) throw new Error('Prism star markers do not have a verified outline variant.');
      } else if (![1, 2, 3, 4, 5].includes(base)) {
        throw new Error('This marker shape has no decoded Prism outline variant.');
      }
      const code = base === 22 ? 22 : base + (outlined ? 5 : 0);
      number(target.raw.shape.firstOffset, code, 1);
      number(target.raw.shape.secondOffset, code, 1);
      number(target.raw.plotRecordStart + 60, code, 1);
    }
    const colorChanges = new Map();
    const axisGridChanges = new Map();
    for (const { edit, target } of resolved) {
        if(target.kind==='heatmapRangeEndpoint'||target.kind==='heatmapRecipe'||target.kind==='heatmapShape'
          ||target.kind==='heatmapTickCount') continue;
        if (target.kind === 'cartesianAxisVisibility') {
          const codes = { both: 0, x: 0x10, y: 0x08, neither: 0x18 };
          if (!Object.hasOwn(codes, edit.value)) throw new Error('Prism axis visibility must be x, y, both, or neither.');
          const offset = target.header.start + 29;
          const current = context.view.getUint8(offset);
          number(offset, (current & ~0x18) | codes[edit.value], 1);
          continue;
        }
        if (target.kind === 'cartesianFrameStyle') {
          if (!['none', 'plain'].includes(edit.value)) {
            throw new Error('Prism frame mode writes are verified only for none and plain.');
          }
          const enabled = edit.value === 'plain';
          uint16(target.header.start + 30, enabled ? 1 : 0);
          uint16(target.frame.start + 8, enabled ? 1 : 0);
          const offsetFlags = context.view.getUint8(target.header.start + 28);
          number(target.header.start + 28, offsetFlags & ~0x02, 1);
          const inwardFlags = context.view.getUint8(target.header.start + 47);
          number(target.header.start + 47, inwardFlags & ~0x08, 1);
          continue;
        }
        if (target.kind === 'groupedLayout') {
          if (!['interleaved', 'separated', 'stacked'].includes(edit.value)
            || (edit.value === 'stacked' && target.family !== 'bar')) {
            throw new Error('Prism grouped arrangement is not verified for this mark family.');
          }
          const followerCode = { separated: 0, interleaved: 1, stacked: 2 }[edit.value];
          for (const field of target.styleFields) {
            number(field.offset, field.dataSetIndex === 0 ? 0 : followerCode, 1);
          }
          continue;
        }
        if (target.kind === 'barSummary') {
          patchBarSummary(edit, target);
          continue;
        }
        if (target.kind === 'columnIndividualSummary') {
          patchColumnIndividualSummary(edit, target);
          continue;
        }
        if (target.kind === 'graphType' || target.kind === 'columnFlipAxes' || target.kind === 'pieGraphType'
        || (target.kind === 'groupedBarErrorMode' && groupedPresentationPatched)) continue;
      const baseline = readGraphStyleTarget(context, target);
      if (target.kind === 'color' || target.kind === 'axisColor' || target.kind === 'axisTickTextColor'
        || (target.kind === 'axisGridColor' && target.attribute === 'color')) {
        if (!sameColor(baseline, edit.baseline)) throw new Error('Prism color baseline does not match its source.');
      } else if (target.kind === 'axisGridColor' && target.attribute === 'transparency') {
        if (Math.abs(Number(edit.baseline) - Number(baseline)) > 0.01) throw new Error('Prism transparency baseline does not match its source.');
      } else if (typeof baseline === 'number') {
        const tolerance = target.kind === 'opacity' ? 0.004 : 0.01;
        if (!Number.isFinite(Number(edit.baseline)) || Math.abs(Number(edit.baseline) - baseline) > tolerance) throw new Error('Prism style baseline does not match its source.');
      } else if (baseline !== edit.baseline) throw new Error('Prism style baseline does not match its source.');
      if(target.kind==='heatmapPreset'){
        const code=({'magma-256':5,'inferno-256':6,'plasma-256':7,'viridis-256':8})[edit.value];
        if(!Number.isInteger(code)) throw new Error('Prism Heatmap requires a verified native perceptual preset.');
        put(after,target.field.offset,context.reader.encodeNativeScalar(target.field.type,code),writes);
        continue;
      }
      if (target.kind === 'axisTickTextColor') {
        const rgba = colorBytes(edit.value);
        if (!rgba || rgba[3] !== 255) throw new Error('Prism tick label color must be opaque RGB.');
        for(const mirror of target.mirrors){
          leaf(mirror.leaf,rgba);
          put(after,mirror.offset,rgba.slice(0,3),writes);
        }
        const packed = (0xff000000 | (rgba[2] << 16) | (rgba[1] << 8) | rgba[0]) >>> 0;
        for (const item of target.labelStyles) {
          const record = context.outer.records.find(entry => entry.offset === item.styleOffset);
          const style = record && context.reader.parseTextStyle(context.bytes, record);
          if (!style || style.runs.length !== 1 || recordReplacements.some(entry => entry.record.offset === record.offset)) {
            throw new Error('Prism generated tick-label style is not uniquely editable.');
          }
          const properties = style.runs[0].properties;
          if (properties.get(8) === packed || (target.color.hex === '#000000'
            && rgba.slice(0, 3).every(channel => channel === 0) && !properties.has(8) && !properties.has(4))) continue;
          properties.set(8, packed);
          if (properties.has(4)) properties.set(4, packed & 0x00ffffff);
          const payload = context.reader.serializeTextStyle(style);
          recordReplacements.push({record, type:record.type, size:payload.length, payload});
        }
        continue;
      }
      if (target.kind === 'axisColor') {
        const rgba = colorBytes(edit.value);
        if (!rgba || rgba[3] !== 255) throw new Error('Prism axis stroke color must be opaque RGB.');
        for (const offset of new Set(target.mirrors.map(mirror => mirror.offset))) {
          put(after, offset, rgba.slice(0, 3), writes);
        }
        for (const mirror of target.mirrors) {
          leaf(mirror.leaf, rgba);
          leaf(mirror.frameLeaf, rgba);
        }
        continue;
      }
      if (target.kind === 'axisGridColor') {
        const key = target.mirrors[0].leaf.bytes.byteOffset;
        const current = axisGridChanges.get(key) || {
          target, rgba: target.mirrors[0].color.rgba.slice()
        };
        if (target.attribute === 'color') {
          const rgba = colorBytes(edit.value);
          if (!rgba || rgba[3] !== 255) throw new Error('Prism grid color must be opaque RGB.');
          current.rgba.splice(0, 3, ...rgba.slice(0, 3));
        } else {
          const transparency = Number(edit.value);
          if (!Number.isFinite(transparency) || transparency < 0 || transparency > 100) {
            throw new Error('Prism grid transparency must be from 0 to 100.');
          }
          current.rgba[3] = Math.round((1 - transparency / 100) * 255);
        }
        axisGridChanges.set(key, current);
        continue;
      }
      if (target.kind === 'xyIndividualConnection') {
        if (!['means', 'replicates'].includes(edit.value)) {
          throw new Error('Prism individual connection target must be means or replicates.');
        }
        number(target.valueOffset, edit.value === 'means' ? 0 : 1, 1);
        continue;
      }
      if (target.kind === 'xyUncertaintyVisibility') {
        if (typeof edit.value !== 'boolean') throw new Error('Prism XY uncertainty visibility must be a Boolean.');
        const current = context.view.getUint16(target.offset, true);
        if (target.retained && edit.value) {
          uint16(target.raw.plotRecordStart + 10, 1);
          uint16(target.raw.plotRecordStart + 110, 4);
        }
        uint16(target.offset, edit.value ? current & ~0x4000 : current | 0x4000);
        number(target.styleOffset, edit.value ? 1 : 0, 1);
        continue;
      }
      if (target.kind === 'summaryConnectionVisibility') {
        if(typeof edit.value!=='boolean') throw new Error('Prism summary connection visibility must be Boolean.');
        const subtype=(target.flipAxes?48:47)+(edit.value?2:0);
        for(const offset of target.subtypeOffsets) uint16(offset,subtype);
        for(const plot of target.plots){
          number(plot.plotOffset,Number(edit.value),1);
          number(plot.styleOffset,Number(edit.value),4);
        }
        continue;
      }
      if (target.kind === 'xyConnectLines') {
        if (typeof edit.value !== 'boolean') {
          throw new Error('Prism XY connection visibility must be on or off.');
        }
        number(target.offset, edit.value ? 1 : 0, 1);
        number(target.activeOffset, edit.value ? 1 : 0, 4);
        continue;
      }
      if (['columnPointMode', 'columnPointVisibility', 'columnBarErrorMode'].includes(target.kind)) continue;
      if (target.kind === 'color' || target.kind === 'opacity') {
        const key = target.leaf ? `leaf:${target.leaf.bytes.byteOffset}` : `${target.index}:${target.color}`;
        const current = colorChanges.get(key) || { target, rgba: colorBytes(readGraphStyleTarget(context, { ...target, kind: 'color' })) };
        if (target.kind === 'color') {
          const rgba = colorBytes(edit.value);
          if (!rgba) throw new Error('Prism requires a concrete RGB/RGBA color.');
          if (target.areaFill && !/^#[0-9a-f]{6}$/i.test(String(edit.value))) {
            throw new Error('Prism Area fill RGB and opacity must be edited independently.');
          }
          if (target.opaqueOnly && rgba[3]!==255) throw new Error('Prism summary connections require an opaque color.');
          if (current.color && !sameColor(current.color, rgba)) throw new Error('Conflicting Prism series colors.');
          current.color = rgba;
          current.rgba = rgba.slice();
          if ((target.rgbOnly || ['line', 'scatter', 'survival'].includes(options.component)) && /^#/.test(String(edit.value))) {
            current.rgba[3] = target.fields.colors[target.color].color.rgba[3];
          }
        } else {
          const value = Number(edit.value);
          const opacity = target.transparency ? 1 - value : value;
          if (!Number.isFinite(opacity) || opacity < 0 || opacity > 1) throw new Error('Invalid Prism opacity.');
          const alpha = Math.round(opacity * 255);
          if(current.alpha != null && (current.alpha !== alpha
            || current.independentMarkerAlpha !== !!target.independentMarkerAlpha)){
            throw new Error('Conflicting Prism marker opacity edits.');
          }
          current.alpha = alpha;
          current.independentMarkerAlpha = !!target.independentMarkerAlpha;
        }
        colorChanges.set(key, current);
      } else if (target.kind === 'fillPattern') {
        const code = patternCode(edit.value);
        const fields = target.patternFields;
        if (context.reader.locateSeriesFillPatternFields(context.outer)
          ?.filter(item => item.plotObjectId === fields.plotObjectId).length !== 1) {
          throw new Error('Prism fill preset plot occurrence is ambiguous.');
        }
        const encoded = encodeSeriesFillPattern(code);
        put(after, fields.modern.offset, encoded.modern, writes);
        put(after, fields.legacy.offset, encoded.legacy, writes);
      } else if (target.kind === 'size') {
        const size = context.physicalMarkerProfile
          ? Shared.prismCapabilities.invertCalibratedXYMarkerRadius(Number(edit.value)) : Number(edit.value);
        if(context.physicalMarkerProfile && (size === null || edit.baseline !== readGraphStyleTarget(context,target))){
          throw new Error('Prism physical marker size must match a calibrated nominal choice and baseline.');
        }
        if (!Number.isInteger(size) || size < 1 || size > 32) throw new Error('Prism marker size must be an integer from 1 to 32.');
        number(target.raw.symbolSize.offset, size, 1);
        number(target.raw.plotRecordStart + 62, size, 1);
        // The byte fields cache the resolved size. The signed float stores
        // the user choice; a negative value asks Prism to recalculate Auto.
        const explicitSize = new Uint8Array(4);
        new DataView(explicitSize.buffer).setFloat32(0, size, true);
        put(after, target.raw.explicitSymbolSize.offset, explicitSize, writes);
      } else if (target.kind === 'xyPresentation') {
        const settings = {
          individual: [0, 0, 2, 0, 0], mean: [0, 0, 2, 64, 0],
          'mean-sd': [1, 1, 4, 0, 1], 'mean-sem': [1, 2, 4, 0, 1],
          'mean-ci': [1, 3, 4, 0, 1], 'mean-range': [1, 4, 4, 0, 1]
        }[edit.value];
        if (!settings) throw new Error('This Prism XY presentation is not yet encoded.');
        [10, 12, 110, 112].forEach((offset, index) => {
          const encoded = new Uint8Array(2);
          new DataView(encoded.buffer).setUint16(0, settings[index], true);
          put(after, target.raw.plotRecordStart + offset, encoded, writes);
        });
        const markerFlags = context.view.getUint16(target.raw.plotRecordStart + 58, true);
        const flags = new Uint8Array(2);
        new DataView(flags.buffer).setUint16(0, edit.value === 'individual' ? markerFlags | 0x10 : markerFlags & ~0x10, true);
        put(after, target.raw.plotRecordStart + 58, flags, writes);
        number(target.raw.styleRecordStart + 71, settings[4], 1);
      } else if (target.kind === 'shape') {
        writeSymbolShape(target);
      } else if (target.kind === 'symbolBorderWidth') {
        const width = Number(edit.value);
        const points = width === 0 ? 0 : prismPointsFromPixels(width, 0, 128);
        if (!Number.isFinite(points) || points < 0 || points > 128) throw new Error('Invalid Prism marker outline width.');
        writeSymbolShape(target);
        if (width !== 0) {
          const preset=context.reader.nativeStrokePreset(points);
          if(!preset) throw new Error('Prism marker outlines require a supported native width preset.');
          number(target.raw.styleRecordStart + 157, preset.code, 1);
          number(target.raw.plotRecordStart + 124, preset.code===7?8:preset.code, 1);
          put(after, target.raw.styleRecordStart + 273,
            context.reader.encodeNativeScalar('float32',preset.storedValue), writes);
        }
      } else if (target.kind === 'enabled') {
        const flags = context.view.getUint32(target.offset, true);
        number(target.offset, edit.value === true ? flags | 1 : flags & ~1, 4);
      } else if (target.kind === 'legendVisibility') {
        if (typeof edit.value !== 'boolean' || edit.baseline !== target.visible) {
          throw new Error('Prism legend visibility does not match its native baseline.');
        }
        if (!target.entries.length && edit.value) {
          throw new Error('Showing a Prism legend requires existing native legend objects.');
        }
        for (const entry of target.entries) {
          const flags = context.view.getUint16(entry.flagsOffset, true);
          const mirror = context.view.getUint16(entry.mirrorOffset, true);
          if (flags !== entry.flags || mirror !== entry.flags || flags !== mirror) {
            throw new Error('Prism legend visibility mirrors changed before writing.');
          }
          const next = edit.value ? (flags & ~0x0200) : (flags | 0x0200);
          uint16(entry.flagsOffset, next);
          uint16(entry.mirrorOffset, next);
        }
      } else if (target.kind === 'borderWidth') {
        const points = Number(edit.value) === 0 ? 0 : prismPointsFromPixels(edit.value, 0, 128);
        if (!Number.isFinite(points) || points < 0 || !Number.isFinite(Math.fround((points + 1) * 6))) throw new Error('Invalid Prism border width.');
        const encoded = new Uint8Array(4);
        new DataView(encoded.buffer).setFloat32(0, points === 0 ? 0 : (points + 1) * 6, true);
        put(after, target.raw.borderThickness.offset, encoded, writes);
      } else {
        const points = Number(edit.value) === 0 ? 0 : prismPointsFromPixels(edit.value, 0, 128);
        if (!Number.isFinite(points) || points < 0 || points > 128) throw new Error('Invalid Prism stroke width.');
        const seriesStroke = ['lineWidth', 'errorWidth'].includes(target.kind);
        const strokeKind = target.kind === 'lineWidth' ? 'line' : 'error';
        const sourceWidth = seriesStroke
          ? context.reader.locateSeriesStrokeWidth(context.outer, target.index, strokeKind) : null;
        const exactSeries = Boolean(sourceWidth);
        if (exactSeries && Math.abs(boxBorderPixels(sourceWidth.points) - Number(edit.value)) <= 1e-6) continue;
        const code = Math.abs(points - 0.5) < 0.001 ? 8 : Math.round(points) + 8;
        const representedPoints = code === 8 ? 0.5 : code - 8;
        if ((!exactSeries || points < 0.25) && Math.abs(representedPoints - points) > 0.001) {
          throw new Error(target.kind === 'pieWidth'
            ? 'Prism pie perimeter widths require half-point or whole-point presets; use border visibility to hide the perimeter.'
            : 'Prism line and error-bar widths require half-point or whole-point presets (or Auto for lines).');
        }
        const offset = target.offset ?? (target.kind === 'lineWidth' ? target.raw.lineThicknessCode.offset : target.raw.errorBarThicknessCode.offset);
        number(offset, code, target.kind === 'pieWidth' ? 4 : 1);
        if (target.kind === 'pieWidth') {
          // The stored width is ignored while its native automatic bit is set.
          // Preserve the internal-border mode and every unrelated flag.
          number(target.modeOffset, context.view.getUint32(target.modeOffset, true) & ~target.automaticMask, 4);
          const encoded = new Uint8Array(4);
          new DataView(encoded.buffer).setFloat32(0, (code - 7) * 6, true);
          put(after, target.storedOffset, encoded, writes);
        }
        if (target.kind === 'lineWidth' || target.kind === 'errorWidth') {
          // Prism's editable settings and its plotted snapshot both retain the
          // width. Updating the snapshot alone survives our reader but Prism
          // restores the old settings when it opens the project.
          const line = target.kind === 'lineWidth';
          number(target.raw.styleRecordStart + (line ? 145 : 153), code, 1);
          const encoded = new Uint8Array(4);
          new DataView(encoded.buffer).setFloat32(0, exactSeries && Math.abs(points - representedPoints) > 0.001
            ? (points + 1) * 6 : code === 8 ? -3 : (code - 7) * 6, true);
          put(after, target.raw.styleRecordStart + (line ? 261 : 269), encoded, writes);
        }
      }
    }
    // Only the historical coupled opacity field updates both channels.
    // Explicit independent paint edits must preserve the other channel.
    for (const change of Array.from(colorChanges.values())) {
      if (change.independentMarkerAlpha || change.target.color !== 'symbolcolor' || change.alpha == null || !symbolOutlineActive(change.target)) continue;
      const key = `${change.target.index}:symbolBorderColor`;
      const border = colorChanges.get(key) || {
        target: { ...change.target, kind: 'color', color: 'symbolBorderColor' },
        rgba: change.target.fields.colors.symbolBorderColor?.color?.rgba?.slice()
      };
      if (!border.rgba) throw new Error('Prism marker outline opacity is not located.');
      if(border.independentMarkerAlpha) throw new Error('Conflicting coupled and independent marker opacity edits.');
      border.alpha = change.alpha;
      colorChanges.set(key, border);
    }
    for (const { target, rgba, alpha } of colorChanges.values()) {
      if (alpha != null) rgba[3] = alpha;
      if (target.leaf) {
        leaf(target.leaf, rgba);
        (target.mirrors || []).forEach(mirror => leaf(mirror, rgba));
      }
      else {
        seriesColor(target, target.color, rgba);
        const outlined = symbolOutlineActive(target);
        if (target.color === 'fillcolor' && !target.areaFill && knownSolidFill(target) && !requestedPatterns.has(target.index)) {
          seriesColor(target, 'patterncolor', rgba);
        }
        if (target.color === 'symbolcolor' && !(options.component === 'box' && options.graphType === 'bar')
          && !colorChanges.has(`${target.index}:errorcolor`) && !outlined) {
          const error = target.fields.colors.errorcolor?.color?.rgba;
          if (!error) throw new Error('Prism error color is not located.');
          seriesColor(target, 'errorcolor', [...rgba.slice(0, 3), error[3]]);
        }
        if (target.color === 'symbolBorderColor' && outlined
          && !(options.component === 'box' && ['bar', 'box'].includes(options.graphType))
          && !colorChanges.has(`${target.index}:errorcolor`)) {
          const error = target.fields.colors.errorcolor?.color?.rgba;
          const outline = target.fields.colors.symbolBorderColor?.color?.rgba;
          if (error && outline && error.every((value, index) => value === outline[index])) {
            seriesColor(target, 'errorcolor', [...rgba.slice(0, 3), error[3]]);
          }
        }
        if (target.color === 'BarBoxBordercolor') {
          if (!(options.component === 'box' && ['bar', 'box'].includes(options.graphType) && outlined)) {
            const border = target.fields.colors.bordercolor.color.rgba;
            seriesColor(target, 'bordercolor', [...rgba.slice(0, 3), border[3]]);
          }
          if (options.component === 'box' && options.graphType !== 'bar') seriesColor(target, 'errorcolor', rgba);
        }
      }
    }
    for (const { target, rgba } of axisGridChanges.values()) {
      for (const mirror of target.mirrors) {
        put(after, mirror.colorOffset, rgba.slice(0, 3), writes);
        leaf(mirror.leaf, rgba);
      }
    }
    const recordPatch = applyRecordReplacements(after);
    const propertyPatch = propertyWrites.size ? rewritePropertyFrame(recordPatch.after, properties)
      : { after: recordPatch.after, ranges: [] };
    const originalPropertyFrame = context.outer.records.find(record => record.type === 0x0852);
    const precedingRecordDelta = originalPropertyFrame
      ? recordReplacements.filter(item => item.record.offset < originalPropertyFrame.offset)
        .reduce((delta, item) => delta + item.size - item.record.size, 0)
      : 0;
    const propertyRanges = propertyPatch.ranges.map(range => ({ ...range,
      offset: range.offset - precedingRecordDelta,
      beforeLength: originalPropertyFrame ? originalPropertyFrame.size + 6 : range.beforeLength
    }));
    const patch = { after: propertyPatch.after, ranges: [...recordPatch.ranges, ...propertyRanges] };
    const verified = graphStyleContext(patch.after, options);
    for (const { edit, target } of resolved) {
      if (target.kind === 'graphType') {
        if (readGraphStyleTarget(verified, graphStyleTarget(verified, edit.path)) !== edit.value) {
          throw new Error('Prism graph type failed readback.');
        }
        continue;
      }
      if (target.kind === 'columnFlipAxes') {
        if (readGraphStyleTarget(verified, graphStyleTarget(verified, edit.path)) !== edit.value) {
          throw new Error('Prism graph orientation failed readback.');
        }
        continue;
      }
      const verifiedGroup = graphStyleTarget(verified, edit.path);
      const physicalTarget = verifiedGroup.targets
        ? verifiedGroup.targets.find(item=>item.index===target.index && item.kind===target.kind)
        : verifiedGroup;
      if (!physicalTarget) throw new Error('Prism graph style lost a physical target during readback.');
      const actual = readGraphStyleTarget(verified, physicalTarget);
      const tickIntervalMatches=!plannedHeatmapTickInterval
        ||(physicalTarget.majorTickMode===plannedHeatmapTickInterval.mode
          &&physicalTarget.majorTickInterval===plannedHeatmapTickInterval.interval
          &&physicalTarget.legendTickCount===3);
      if(target.kind==='heatmapShape'){
        if(actual!==edit.value||Object.keys(plannedHeatmapShape).some(key=>physicalTarget[key]!==plannedHeatmapShape[key])){
          throw new Error('Prism Heatmap shape failed exact geometry readback.');
        }
      } else if(target.kind==='heatmapRangeEndpoint'||target.kind==='heatmapRecipe'){
        if(actual!==edit.value||(plannedHeatmapRange&&Object.keys(plannedHeatmapRange).some(key=>
          plannedHeatmapRange[key]!==physicalTarget.range[key]))||!tickIntervalMatches){
          throw new Error('Prism Heatmap recipe, range or tick interval failed exact semantic readback.');
        }
      } else if(target.kind==='heatmapTickCount'){
        if(actual!==edit.value) throw new Error('Prism Heatmap tick count failed exact readback.');
      } else if (target.kind === 'color') {
        const planned = colorChanges.get(target.leaf ? `leaf:${target.leaf.bytes.byteOffset}` : `${target.index}:${target.color}`).rgba;
        const verifiedTarget = physicalTarget;
        const actualColor = verifiedTarget.leaf?.bytes
          || verifiedTarget.fields.colors[verifiedTarget.color].color.rgba;
        if (!sameColor(Array.from(actualColor), planned)) throw new Error('Prism graph color failed property readback.');
        for (const mirror of verifiedTarget.mirrors || []) {
          if (!mirror?.bytes || !sameColor(Array.from(mirror.bytes), planned)) throw new Error('Prism graph color mirror failed readback.');
        }
      } else if (target.kind === 'opacity') {
        if (Math.abs(Number(actual) - Number(edit.value)) > 0.5 / 255 + 1e-9) {
          throw new Error('Prism opacity failed quantized semantic readback.');
        }
      } else if (target.kind === 'axisColor') {
        const verifiedTarget = graphStyleTarget(verified, edit.path);
        const planned = colorBytes(edit.value);
        if (!sameColor(actual, edit.value) || verifiedTarget.mirrors.some(mirror =>
          !sameColor(Array.from(mirror.frameLeaf.bytes), planned))) {
          throw new Error('Prism axis/frame color failed readback.');
        }
      } else if (target.kind === 'axisGridColor') {
        const verifiedTarget = graphStyleTarget(verified, edit.path);
        const planned = axisGridChanges.get(target.mirrors[0].leaf.bytes.byteOffset)?.rgba;
        if (!planned || verifiedTarget.mirrors.some(mirror => !mirror.color.rgba.every((value, index) => value === planned[index]))) {
          throw new Error('Prism grid color failed property readback.');
        }
        if (target.attribute === 'color' && !sameColor(actual, edit.value)) throw new Error('Prism grid color failed semantic readback.');
        if (target.attribute === 'transparency' && Math.abs(Number(actual) - Number(edit.value)) > 0.21) {
          throw new Error('Prism grid transparency failed semantic readback.');
        }
      } else if (target.kind === 'pieWidth') {
        const fields = verified.reader.locatePieBorderFields(verified.outer);
        if (!fields || fields.outer.automatic || Math.abs(Number(actual) - Number(edit.value)) > 0.002) {
          throw new Error('Prism perimeter width or manual mode failed readback.');
        }
      } else if (['borderWidth', 'symbolBorderWidth', 'lineWidth', 'errorWidth'].includes(target.kind)) {
        if (!Number.isFinite(Number(actual)) || Math.abs(Number(actual) - Number(edit.value)) > 0.002) {
          throw new Error('Prism stroke width failed semantic readback.');
        }
        if (['lineWidth', 'errorWidth'].includes(target.kind)) {
          const raw = verified.raw?.[target.index];
          const line = target.kind === 'lineWidth';
          const code = (line ? raw?.lineThicknessCode : raw?.errorBarThicknessCode)?.value;
          const width = verified.reader.locateSeriesStrokeWidth(verified.outer, target.index, line ? 'line' : 'error');
          const stored = verified.view.getFloat32(raw.styleRecordStart + (line ? 261 : 269), true);
          if (!Number.isInteger(code) || verified.view.getUint8(raw.styleRecordStart + (line ? 145 : 153)) !== code
            || (width ? Math.abs(boxBorderPixels(width.points) - Number(edit.value)) > 0.002
              : stored !== (code === 8 ? -3 : (code - 7) * 6))) {
            throw new Error('Prism stroke width mirrors failed readback.');
          }
        }
      } else if (actual !== edit.value && Number(actual) !== Number(edit.value)) throw new Error('Prism graph style failed readback.');
    }
    return { after: patch.after, ranges: [...ranges, ...patch.ranges] };
  };

  api.patchSeriesFillPattern = function patchSeriesFillPattern(binary, plotObjectId, nativeCode) {
    const reader = Shared.prismBinary;
    const before = binary instanceof Uint8Array ? binary : new Uint8Array(binary);
    const outer = reader.parseOuter(before);
    const fields = reader.locateSeriesFillPatternFields(outer)?.filter(field => field.plotObjectId === plotObjectId);
    if(!fields || fields.length !== 1
      || fields[0].modern.value < 1 || fields[0].modern.value > 20){
      throw new Error('Prism fill pattern or native plot identity is not recognized.');
    }
    const after = new Uint8Array(before);
    const encoded = encodeSeriesFillPattern(nativeCode);
    after.set(encoded.modern, fields[0].modern.offset);
    after.set(encoded.legacy, fields[0].legacy.offset);
    return {after,ranges:[fields[0].modern,fields[0].legacy].map(field=>({offset:field.offset,length:2}))};
  };

  api.replaceTextStyle = function replaceTextStyle(binary, recordOffset, style) {
    const reader = Shared.prismBinary;
    const before = binary instanceof Uint8Array ? binary : new Uint8Array(binary);
    const outer = reader.parseOuter(before);
    const record = outer.records.find(item => item.offset === recordOffset);
    const original = record && reader.parseTextStyle(before, record);
    if(!original) throw new Error('Prism text style record is not recognized.');
    const owner = outer.nodes.get(record.offset)?.parent;
    if(!owner || ![0x802b, 0x902b].includes(owner.type) || owner.size !== 18
      || new DataView(before.buffer, before.byteOffset, before.byteLength).getUint16(owner.start + 2, true) !== original.runs.length){
      throw new Error('Prism text run-count owner is not recognized.');
    }
    const replacement = reader.serializeTextStyle(style);
    const after = new Uint8Array(before.length - record.size + replacement.length);
    after.set(before.subarray(0, record.start)); after.set(replacement, record.start);
    after.set(before.subarray(record.start + record.size), record.start + replacement.length);
    new DataView(after.buffer).setUint32(record.offset + 2, replacement.length, true);
    new DataView(after.buffer).setUint16(owner.start + 2, style.runs.length, true);
    const verified = reader.parseOuter(after).records.find(item => item.offset === recordOffset);
    if(!verified || !reader.parseTextStyle(after, verified)) throw new Error('Prism text style failed structural readback.');
    return { after, ranges: [{ offset: record.offset, beforeLength: record.size + 6, afterLength: replacement.length + 6 }] };
  };

  function rewritePropertyFrame(before, properties) {
    const reader = Shared.prismBinary;
    const outer = reader.parseOuter(before);
    const frames = outer.records.filter(record => record.type === 0x0852);
    if (frames.length !== 1) throw new Error("Prism graph must contain one property frame.");
    const frameRecord = frames[0];
    const pako = global.pako || globalThis.pako;
    const compressed = pako.deflate(properties);
    if (!(compressed instanceof Uint8Array) || compressed.length > 8 * 1024 * 1024) {
      throw new Error('Prism box fill color properties exceed the supported size.');
    }
    const replacementRecordSize = compressed.length + 16;
    const oldRecordEnd = frameRecord.offset + 6 + frameRecord.size;
    const after = new Uint8Array(before.length - frameRecord.size + replacementRecordSize);
    after.set(before.subarray(0, frameRecord.offset), 0);
    const outputView = new DataView(after.buffer, after.byteOffset, after.byteLength);
    outputView.setUint16(frameRecord.offset, frameRecord.type, true);
    outputView.setUint32(frameRecord.offset + 2, replacementRecordSize, true);
    const frameStart = frameRecord.offset + 6;
    after.set([0x5a, 0x76, 0x61, 0x6c], frameStart);
    outputView.setUint32(frameStart + 4, compressed.length, true);
    outputView.setUint32(frameStart + 8, properties.length, true);
    after.set(compressed, frameStart + 12);
    after.set([0x5a, 0x65, 0x6e, 0x64], frameStart + 12 + compressed.length);
    after.set(before.subarray(oldRecordEnd), frameStart + replacementRecordSize);

    return { after, ranges: [{ offset: frameRecord.offset, beforeLength: 6 + frameRecord.size,
      afterLength: 6 + replacementRecordSize }] };
  }

  // Storage-level inverse for research/import tooling. Public source saveback
  // still requires the existing per-field capability and ownership contracts.
  api.replacePropertyTree = function replacePropertyTree(binary, tree) {
    const reader = Shared.prismBinary;
    const before = binary instanceof Uint8Array ? binary : new Uint8Array(binary);
    const outer = reader.parseOuter(before);
    if(!outer || !reader.extractZvalFrame(outer)) throw new Error('Prism property frame is unavailable.');
    const properties = reader.serializePropertyTree(tree);
    reader.parsePropertyTree(properties);
    const patch = rewritePropertyFrame(before, properties);
    const verified = reader.parseOuter(patch.after);
    if(!verified || !reader.extractZvalFrame(verified)) throw new Error('Prism property frame inverse failed.');
    return patch;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof self !== 'undefined' ? self : globalThis));
