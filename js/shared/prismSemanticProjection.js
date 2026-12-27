/* SG04: immutable native/legacy comparison and pure XY owner-state projection. */
(function installPrismSemanticProjection(global){
  'use strict';
  const Shared = global.Shared = global.Shared || {};
  const semantics = Shared.prismGraphSemantics || (typeof require === 'function'
    ? require('./prismGraphSemantics.js') : null);
  const VERSION = 1;
  const XY_COMPONENTS = new Set(['scatter', 'line']);
  const AXES = Object.freeze(['x', 'primaryY', 'secondaryY']);
  const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const freeze = value => {
    if(value && typeof value === 'object'){
      Object.values(value).forEach(freeze);
      Object.freeze(value);
    }
    return value;
  };
  const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object || {}, key);
  const normalizeId = value => value == null ? '' : String(value);
  // A native X-grid draws lines at X ticks (vertical); a native Y-grid
  // draws lines at Y ticks (horizontal). Keep explicit asymmetric modes
  // separate from the combined Graphitix checkbox.
  const normalizeXYGridAxes = value => isObject(value)
    && typeof value.x === 'boolean' && typeof value.y === 'boolean'
    ? freeze({ x: value.x, y: value.y }) : null;
  function resolveXYGridAxes({ showGrid, gridAxes } = {}){
    if(showGrid !== true) return freeze({ x: false, y: false });
    return normalizeXYGridAxes(gridAxes) || freeze({ x: true, y: true });
  }
  const equal = (left, right) => {
    if(Object.is(left, right)) return true;
    if(!isObject(left) || !isObject(right)) return false;
    const keys = Object.keys(left);
    return keys.length === Object.keys(right).length
      && keys.every(key => hasOwn(right, key) && Object.is(left[key], right[key]));
  };
  const sourceRecord = field => field.provenance.map(site => ({
    recordType: site.recordType,
    recordOffset: site.recordOffset,
    recordSize: site.recordSize,
    payloadOffset: site.payloadOffset,
    byteWidth: site.byteWidth,
    relationship: site.relationship
  }));

  function compare({ view, graphId, component, legacyStyle, datasetPresentation, viewDatasetIds } = {}){
    if(!semantics?.validate?.(view)?.ok) throw new TypeError('A valid native semantic graph view is required');
    if(normalizeId(graphId) !== view.graph.uid) throw new Error('Native graph identity mismatch');
    const target = String(component || '').toLowerCase();
    const supported = view.family.value === 'series' && XY_COMPONENTS.has(target);
    const report = {
      version: VERSION, mode: 'shadow-read-only',
      sourceSha256: view.source.sourceSha256,
      nativeGraphUid: view.graph.uid,
      graphBinarySha256: view.graph.sourceBinarySha256,
      component: target, family: view.family.value,
      status: supported ? 'compared' : 'unsupported-family',
      comparisons: [], diagnostics: [],
      coverage: { equal: 0, divergent: 0, missing: 0, unverified: 0, outOfScope: 0, unresolvedPlotOccurrences: 0,
        examined: 0, applied: 0, rendered: 0, writable: 0 }
    };
    if(!supported) return freeze(report);
    if(viewDatasetIds !== undefined){
      if(!Array.isArray(viewDatasetIds) || !viewDatasetIds.length
        || viewDatasetIds.some(value => !normalizeId(value))
        || new Set(viewDatasetIds.map(normalizeId)).size !== viewDatasetIds.length){
        throw new TypeError('Selected native dataset identities must be a nonempty unique list');
      }
    }
    if(!isObject(legacyStyle)) throw new TypeError('The authoritative legacy graph presentation is required');
    const add = (field, property, legacyPath, actual, available, expected, provenance = sourceRecord(field)) => {
      let status = !available ? 'missing' : equal(expected, actual) ? 'equal' : 'divergent';
      // A structurally matching value with partial native provenance is evidence
      // of projection agreement, but is NOT an independently verified mapping.
      if(status === 'equal' && field.readStatus !== 'decoded') status = 'unverified';
      report.comparisons.push({ semanticFieldId: field.id, ownerObjectId: field.ownerObjectId,
        role: field.role, property, legacyPath, expected: expected ?? null,
        actual: available ? actual ?? null : null, status, nativeReadStatus: field.readStatus,
        provenance });
      report.coverage[status]++;
    };

    const axisKey = axis => axis === 'primaryY' ? 'y' : axis;
    for(const field of view.fields){
      const [axis, kind] = String(field.role).split('.');
      if(AXES.includes(axis)){
        let targetValue = null;
        let prefix = '';
        if(kind === 'range'){
          targetValue = legacyStyle.axisRanges?.[axis];
          prefix = `axisRanges.${axis}`;
          add(field, 'manual', `${prefix}.manual`, targetValue?.manual,
            typeof targetValue?.manual === 'boolean', field.valueMode === 'explicit');
          for(const key of ['min', 'max', 'majorTickInterval', 'tickStart']){
            add(field, key, `${prefix}.${key}`, targetValue?.[key],
              Number.isFinite(targetValue?.[key]), field.nativeStoredValue?.[key]);
          }
          continue;
        }
        if(kind === 'scale'){
          targetValue = legacyStyle.axisScales?.[axis];
          prefix = `axisScales.${axis}`;
          for(const key of ['code', 'type']){
            add(field, key, `${prefix}.${key}`, targetValue?.[key],
              targetValue != null && hasOwn(targetValue, key), field.nativeStoredValue?.[key]);
          }
          continue;
        }
        if(kind === 'majorTickSpacing'){
          const spacing = legacyStyle.axisMajorTickSpacing?.[axis];
          prefix = `axisMajorTickSpacing.${axis}`;
          add(field, 'mode', `${prefix}.mode`, spacing?.mode,
            typeof spacing?.mode === 'string', field.valueMode);
          if(field.displayObservation){
            for(const property of ['tickInterval', 'tickStart']){
              add(field, property, `${prefix}.observation.${property}`, spacing?.observation?.[property],
                Number.isFinite(spacing?.observation?.[property]), field.displayObservation[property]);
            }
          }
          continue;
        }
        if(kind === 'numberFormat'){
          targetValue = legacyStyle.axisNumberFormats?.[axis];
          prefix = `axisNumberFormats.${axis}`;
          for(const key of ['code', 'notation']){
            add(field, key, `${prefix}.${key}`, targetValue?.[key],
              targetValue != null && hasOwn(targetValue, key), field.nativeStoredValue?.[key]);
          }
          continue;
        }
        if(kind === 'nativeLength'){
          const key = axisKey(axis);
          add(field, 'storedUnits', `axisGeometry.${key}.storedUnits`,
            legacyStyle.axisGeometry?.[key]?.storedUnits,
            Number.isFinite(legacyStyle.axisGeometry?.[key]?.storedUnits), field.nativeStoredValue);
          continue;
        }
        if(kind === 'gridEnabled'){
          const key = axisKey(axis);
          add(field, 'enabled', `axisFrameGrid.gridAxes.${key}`,
            legacyStyle.axisFrameGrid?.gridAxes?.[key],
            typeof legacyStyle.axisFrameGrid?.gridAxes?.[key] === 'boolean', field.nativeStoredValue);
          continue;
        }
        if(kind === 'tickTypography'){
          const key = axisKey(axis);
          for(const property of ['fontSizePt', 'bold', 'italic']){
            add(field, property, `axisTextStyles.${key}.${property}`,
              legacyStyle.axisTextStyles?.[key]?.[property],
              legacyStyle.axisTextStyles?.[key] != null
                && hasOwn(legacyStyle.axisTextStyles[key], property),
              field.nativeStoredValue?.[property]);
          }
          continue;
        }
      }
      if(field.role === 'graph.frameVisible'){
        add(field, 'enabled', 'axisFrameGrid.showFrame', legacyStyle.axisFrameGrid?.showFrame,
          typeof legacyStyle.axisFrameGrid?.showFrame === 'boolean', field.nativeStoredValue);
      }
    }

    // Both native plot occurrence AND dataset identity must match. Display
    // labels and dataset order are not sufficient to identify a Prism plot.
    const records = Array.isArray(datasetPresentation) ? datasetPresentation : [];
    // Native graphs may also reference datasets outside the selected table.
    // Those are not a failed projection of the selected editable dataset set.
    const selected = Array.isArray(viewDatasetIds)
      ? new Set(viewDatasetIds.map(normalizeId)) : null;
    const mapped = Array.isArray(legacyStyle.seriesStyles) ? legacyStyle.seriesStyles : [];
    const plotNodes = view.objects.filter(node => node.nativeRole === 'plot');
    for(const node of view.objects){
      if(node.nativeRole !== 'unresolved' || !String(node.id).startsWith('plot-instance:')) continue;
      report.coverage.unresolvedPlotOccurrences++;
      report.diagnostics.push({ code: 'unresolved-native-plot-identity',
        ownerObjectId: node.id, nativePlotId: node.linkedNativePlotId });
    }
    const identityField = node => ({ id: node.id, ownerObjectId: node.id,
      role: 'plot.identity', readStatus: 'decoded', provenance: [] });
    for(const node of plotNodes){
      const nativeId = node.linkedNativePlotId;
      const datasetId = node.linkedDatasetUid;
      if(selected && !selected.has(datasetId)){
        report.coverage.outOfScope++;
        continue;
      }
      const matches = records.filter(record => normalizeId(record.plotObjectId) === nativeId);
      const sourceMatches = matches.filter(record => normalizeId(record.sourceId) === datasetId);
      const record = sourceMatches.length === 1 && matches.length === 1 ? sourceMatches[0] : null;
      add(identityField(node), 'sourceId', 'prismDatasetPresentation[plotObjectId].sourceId',
        record?.sourceId, !!record, datasetId);
      if(!record){
        report.diagnostics.push({ code: 'unresolved-plot-occurrence-projection',
          ownerObjectId: node.id, nativePlotId: nativeId,
          samePlotIdMatches: matches.length, exactMatches: sourceMatches.length });
        continue;
      }
      const styleRecords = mapped.filter(style => normalizeId(style.plotObjectId) === nativeId
        && normalizeId(style.dataSetId) === datasetId);
      const style = styleRecords.length === 1 ? styleRecords[0] : null;
      const field = view.fields.find(item => item.role === 'plot.style'
        && item.ownerObjectId === node.id);
      if(!field) continue;
      if(styleRecords.length !== 1){
        report.diagnostics.push({ code: 'unresolved-plot-style-projection',
          ownerObjectId: node.id, nativePlotId: nativeId, candidateCount: styleRecords.length });
      }
      for(const property of ['shape', 'symbolVisible', 'symbolSize']){
        add(field, property, `seriesStyles[plotObjectId=${nativeId}].${property}`,
          style?.[property], style != null && hasOwn(style, property),
          field.nativeStoredValue?.[property]);
      }
    }
    report.coverage.examined = report.comparisons.length;
    if(report.coverage.divergent) report.status = 'discrepancies';
    else if(report.coverage.missing || report.coverage.unverified
      || report.coverage.unresolvedPlotOccurrences) report.status = 'partial-agreement';
    return freeze(report);
  }

  const clonePlain = value => Array.isArray(value) ? value.map(clonePlain)
    : isObject(value) ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clonePlain(item)]))
      : value;

  // SG04: one pure owner-state projection for the common XY axis fields.
  // The legacy Prism decoder remains authoritative for the decoded values;
  // this function does not parse PCFF or touch component/session globals.
  function projectXYAxisSettings({ component, currentSettings, axisStyle,
    normalizeLogBase, normalizeAutoRangeHint } = {}){
    if(!XY_COMPONENTS.has(component)) throw new TypeError('Line or Scatter component required');
    if(!isObject(currentSettings) || !isObject(currentSettings.x) || !isObject(currentSettings.y)){
      throw new TypeError('Owning XY axis settings are required');
    }
    if(!isObject(axisStyle)) throw new TypeError('Decoded Prism XY axis style required');
    if(typeof normalizeLogBase !== 'function') throw new TypeError('Log-base normalizer required');
    if(typeof normalizeAutoRangeHint !== 'function') throw new TypeError('Auto-range normalizer required');
    const next = clonePlain(currentSettings);
    if(component === 'scatter' && axisStyle.origins){
      next.origin = projectXYOriginControls(axisStyle);
    }
    // A new Prism import must not inherit a former source's per-axis grid
    // override when its native grid pair is absent or unsupported.
    next.gridAxes = normalizeXYGridAxes(axisStyle.gridAxes);
    next.equationLines = clonePlain(axisStyle.equationLines || []);
    for(const axis of ['x', 'y']){
      const destination = next[axis];
      const sourceAxis = axis === 'x' ? 'x' : 'primaryY';
      const scale = axisStyle.scales?.[sourceAxis];
      destination.brokenAxis=clonePlain(axisStyle.brokenAxis?.[axis]||{enabled:false,segments:[]});
      if(axis==='x'&&Number.isFinite(axisStyle.labelAngles?.x)) destination.labelAngle=axisStyle.labelAngles.x;
      if(axisStyle.additionalTicks) destination.additionalTicks = clonePlain(axisStyle.additionalTicks[axis]);
      if(axisStyle.origins?.[sourceAxis]){
        const source = 'native-auto-zero';
        destination.additionalTicks = (destination.additionalTicks || []).filter(entry => entry.source !== source);
        // The offset-frame origin flag locates the spines. It does not
        // request an additional zero reference line. Explicit native marks
        // remain independently mapped above.
        if(!axisStyle.originPlacementOnly && axisStyle.presentationControls?.axisPresentation2d?.frameStyle !== 'offset'
          && axisStyle.origins[sourceAxis] === 'minimum' && scale?.type !== 'log'){
          destination.additionalTicks.push({ value: 0, showTick: false, showLine: true, label: '',
            linePattern: 'dotted', lineColor: axisStyle.color || '#000000',
            lineWidth: axisStyle.strokeWidth || 1, lineTransparency: 0, source });
        }
      }
      if(scale) destination.logBase = normalizeLogBase(scale.base);
      const autoRange = axisStyle.autoRanges?.[axis];
      const hint = normalizeAutoRangeHint(autoRange);
      destination.autoRangeHint = hint && typeof hint === 'object' ? { ...hint } : null;
      const notation = axisStyle.numberFormats?.[sourceAxis]?.notation;
      if(notation) destination.notation = notation;
      projectMinorTickSettings(destination, axisStyle.minorTicks?.[axis]);
      const range = axisStyle.ranges?.[axis] || autoRange;
      destination.tickStart = Number.isFinite(range?.tickStart) ? range.tickStart : null;
      const interval = axisStyle.tickIntervals?.[axis];
      if(interval === null || (Number.isFinite(interval) && interval > 0)) destination.tickInterval = interval;
      const paint = axisStyle.calibratedXYTickPaint?.[axis];
      const length = paint?.majorTickLength ?? axisStyle.tickLengths?.[axis];
      if(Number.isFinite(length) && length > 0) destination.majorTickLength = length;
      for(const field of ['minorTickLengthPercent', 'minorTickStroke', 'tickLengthReference']){
        if(paint) destination[field] = paint[field];
        else delete destination[field];
      }
      if(component === 'scatter'){
        // An automatic Prism range must never become an observation filter.
        const manualRange = axisStyle.ranges?.[axis];
        destination.manualMin = Number.isFinite(manualRange?.min) ? manualRange.min : null;
        destination.manualMax = Number.isFinite(manualRange?.max) ? manualRange.max : null;
        if(scale) destination.logEnabled = scale.type === 'log';
      }
    }
    if(axisStyle.color) next.color = axisStyle.color;
    const strokeWidth = axisStyle.calibratedXYTickPaint?.strokeWidth ?? axisStyle.strokeWidth;
    if(strokeWidth != null) next.strokeWidth = strokeWidth;
    if(axisStyle.axisTargetPx){
      next.prismAxisTargetPx = { x: axisStyle.axisTargetPx.x, y: axisStyle.axisTargetPx.y };
    }
    if(axisStyle.graphFrame){
      const frameLayout = Shared.cartesianLayout?.resolveEditableFrameLayout?.(axisStyle.graphFrame);
      if(frameLayout) next.cartesianFrameLayout = frameLayout;
    }
    return next;
  }

  // Persist the same translated axis state for raw import receipts and
  // newly created independent typed owners. No session or DOM is consulted.
  function serializeXYAxisSettings(component, axisSettings){
    if(!XY_COMPONENTS.has(component)) throw new TypeError('Line or Scatter component required');
    const result = {
      ...Shared.chartStyle.serializeAxisTickAppearance(axisSettings),
      strokeWidth: axisSettings.strokeWidth, color: axisSettings.color,
      prismAxisTargetPx: axisSettings.prismAxisTargetPx || null,
      cartesianFrameLayout: axisSettings.cartesianFrameLayout || null,
      gridAxes: axisSettings.gridAxes || null,
      equationLines: clonePlain(axisSettings.equationLines || [])
    };
    for(const axis of ['x', 'y']){
      const suffix = axis.toUpperCase();
      const state = axisSettings[axis];
      if(state.brokenAxis?.enabled || state.brokenAxis?.segments?.length) (result.brokenAxis ||= {})[axis]=clonePlain(state.brokenAxis);
      for(const field of ['tickInterval', 'tickStart', 'autoRangeHint', 'majorTickLength']){
        result[field + suffix] = state[field] ?? null;
      }
      result[`notation${suffix}`] = state.notation ?? 'auto';
      result['minorTicks'+suffix]=state.minorTicks===true;
      result['minorTickSubdivisions'+suffix]=state.minorTickSubdivisions??null;
      result['minorTickSpacing'+suffix]=state.minorTickSpacing??null;
      if (state.minorTickExtent === 'full') result['minorTickExtent' + suffix] = 'full';
      if(axis==='x'&&Number.isFinite(state.labelAngle)) result.xLabelAngle=state.labelAngle;
      result[`logBase${suffix}`] = state.logBase;
      if(component === 'scatter'){
        result[`logEnabled${suffix}`] = state.logEnabled === true;
        result[`manualMin${suffix}`] = state.manualMin ?? null;
        result[`manualMax${suffix}`] = state.manualMax ?? null;
        result[`additionalTicks${suffix}`] = state.additionalTicks || [];
      }else{
        (result.additionalTicks ||= {})[axis] = state.additionalTicks || [];
      }
    }
    return clonePlain(result);
  }

  function projectXYRangeControls(component, axisStyle){
    if(!XY_COMPONENTS.has(component)) throw new TypeError('Line or Scatter component required');
    const controls = {};
    for(const [axis, nativeAxis] of [['x', 'x'], ['y', 'primaryY']]){
      const range = axisStyle.ranges?.[axis];
      for(const field of ['min', 'max']){
        controls[axis + (field === 'min' ? 'Min' : 'Max')] = range
          ? (component === 'line' ? String(range[field]) : range[field]) : '';
      }
      const scale = axisStyle.scales?.[nativeAxis];
      if(scale) controls[`log${axis.toUpperCase()}`] = scale.type === 'log';
    }
    return controls;
  }

  // Pure creation boundary: translate admitted numeric axes to existing
  // Graphitix configuration fields, without a raw-grid import transaction.
  function projectXYOriginControls(axisStyle){
    const origins = axisStyle?.origins;
    if(!origins?.x || !origins?.primaryY) return {};
    const xZero = origins.x === 'zero' && axisStyle.scales?.x?.type !== 'log';
    const yZero = origins.primaryY === 'zero' && axisStyle.scales?.primaryY?.type !== 'log';
    return { originMode: xZero && yZero ? 'zero' : !xZero && !yZero ? 'lower' : 'custom',
      originX: xZero ? '0' : '', originY: yZero ? '0' : '',
      includeZeroX: false, includeZeroY: false };
  }

  function resolveXYReferenceTicks(entries, { min, max, log, originMode, origin } = {}){
    const ticks = Array.isArray(entries) ? entries : [];
    const manualZero = ticks.some(entry => entry.source !== 'native-auto-zero' && entry.value === 0 && entry.showLine);
    const atMinimum = originMode === 'lower' || (originMode === 'custom'
      && (origin == null || origin === '' || !Number.isFinite(Number(origin))));
    return ticks.filter(entry => entry.source !== 'native-auto-zero'
      || (!manualZero && atMinimum && !log && min < 0 && max > 0));
  }

  // Read the same independent ordinary spacing fields for every owner.
  // The raw native interval/anchor is provenance, not an applied field.
  function readMajorTickSpacingOwner({ sourceAxis, state, hint, paths, divisor = 1 }){
    const result = { applied: [], ambiguous: [] };
    if(hint?.min !== null || hint.max !== null || hint.logBase !== 0
      || !Number.isFinite(hint.tickInterval) || !state) return result;
    const prefix = 'graph.axes.majorTickSpacing.' + sourceAxis;
    const actualHint = state.autoRangeHint;
    const automatic = state.tickInterval === null && state.tickStart === null
      && actualHint?.min === null && actualHint.max === null && actualHint.logBase === 0;
    const record = (property, targetPath, actual, matches) => {
      result[matches ? 'applied' : 'ambiguous'].push({
        sourcePath: prefix + '.' + property, targetPath, value: actual ?? null,
        evidence: { kind: 'owner-state-readback' },
        ...(!matches ? { reason: 'owner-state-mismatch' } : {})
      });
    };
    record('mode', paths.tickInterval, automatic ? 'automatic' : null, automatic);
    for(const key of ['tickInterval', 'tickStart']){
      const expected = hint[key] / divisor;
      const actual = actualHint?.[key];
      record('observation.' + key, paths.hint + '.' + key, actual,
        automatic && Number.isFinite(actual)
          && Math.abs(actual - expected) <= 1e-10 * Math.max(1, Math.abs(expected)));
    }
    return result;
  }

  // E2 evidence must be a readback from the *actual owning session*, never a
  // copy of the intended patch. E3 (SVG) and E4 (.graph reopen) are separate.
  function readXYAxisOwner({ component, style, axisStyle, axisSettings, controls } = {}){
    if(!XY_COMPONENTS.has(component)) throw new TypeError('Line or Scatter component required');
    if(!isObject(style) || !isObject(axisStyle) || !isObject(axisSettings)){
      throw new TypeError('Decoded style and owning axis state required');
    }
    if(component === 'line' && !isObject(controls)){
      throw new TypeError('Line owner controls required to verify native ranges');
    }
    const result = { applied: [], ambiguous: [] };
    const equalValue = (actual, expected) => {
      if(typeof actual === 'boolean' || typeof expected === 'boolean') return actual === expected;
      if(expected !== null && Number.isFinite(expected)){
        if(actual == null || actual === '' || !Number.isFinite(Number(actual))) return false;
        return Math.abs(Number(actual) - expected) <= 1e-10 * Math.max(1, Math.abs(expected));
      }
      return Object.is(actual, expected);
    };
    const check = (sourcePath, targetPath, actual, expected) => {
      if(expected === undefined || expected === null) return;
      const equalToSource = equalValue(actual, expected);
      result[equalToSource ? 'applied' : 'ambiguous'].push({
        sourcePath, targetPath, value: actual ?? null,
        evidence: { kind: 'owner-state-readback' },
        ...(!equalToSource ? { reason: 'owner-state-mismatch' } : {})
      });
    };
    for(const [axis, sourceAxis] of [['x','x'],['y','primaryY']]){
      const state = axisSettings[axis];
      if(!isObject(state)) continue;
      const path = `graph.axes.ranges.${sourceAxis}`;
      const sourceRange = style.axisRanges?.[sourceAxis];
      const manual = axisStyle.ranges?.[axis];
      const automatic = axisStyle.autoRanges?.[axis];
      const spacing = readMajorTickSpacingOwner({
        sourceAxis, state, hint: automatic,
        paths: { tickInterval: `session.state.axisSettings.${axis}.tickInterval`,
          hint: `session.state.axisSettings.${axis}.autoRangeHint` }
      });
      result.applied.push(...spacing.applied);
      result.ambiguous.push(...spacing.ambiguous);
      const minor = readMinorTickDensityOwner({ sourceAxis, state, minor: axisStyle.minorTicks?.[axis],
        pathFor: field => `session.state.axisSettings.${axis}.${field}` });
      result.applied.push(...minor.applied);
      result.ambiguous.push(...minor.ambiguous);
      if(sourceRange?.manual === true && manual){
        const valueOf = prop => component === 'scatter'
          ? state[`manual${prop}`] : controls[`${axis}${prop}`];
        check(`${path}.min`, component === 'scatter'
          ? `session.state.axisSettings.${axis}.manualMin` : `session.controls.${axis}Min`,
          valueOf('Min'), manual.min);
        check(`${path}.max`, component === 'scatter'
          ? `session.state.axisSettings.${axis}.manualMax` : `session.controls.${axis}Max`,
          valueOf('Max'), manual.max);
      }else if(sourceRange?.manual === false && automatic){
        check(`${path}.min`, `session.state.axisSettings.${axis}.autoRangeHint.min`,
          state.autoRangeHint?.min, automatic.min);
        check(`${path}.max`, `session.state.axisSettings.${axis}.autoRangeHint.max`,
          state.autoRangeHint?.max, automatic.max);
      }
      if(Number.isFinite(axisStyle.tickIntervals?.[axis])){
        check(`${path}.majorTickInterval`, `session.state.axisSettings.${axis}.tickInterval`,
          state.tickInterval, axisStyle.tickIntervals[axis]);
      }
      const tickRange = manual || automatic;
      if(Number.isFinite(tickRange?.tickStart)){
        check(`${path}.tickStart`, `session.state.axisSettings.${axis}.tickStart`,
          state.tickStart, tickRange.tickStart);
      }
      const scale = axisStyle.scales?.[sourceAxis];
      if(scale){
        const flag = component === 'scatter'
          ? state.logEnabled : controls[axis === 'x' ? 'logX' : 'logY'];
        check(`graph.axes.scales.${sourceAxis}.type`, component === 'scatter'
          ? `session.state.axisSettings.${axis}.logEnabled`
          : `session.controls.log${axis.toUpperCase()}`, flag, scale.type === 'log');
        // When supported, the decoded numeric base is already normalized by
        // the owning component; its readback is informative independently.
        if(Number.isFinite(scale.base) && scale.base > 1){
          check(`graph.axes.scales.${sourceAxis}.base`,
            `session.state.axisSettings.${axis}.logBase`, state.logBase, scale.base);
        }
      }
      const paint = axisStyle.calibratedXYTickPaint?.[axis];
      if(paint){
        for(const [field, value] of Object.entries(paint)){
          check(`graph.axes.calibratedTickPaint.${axis}.${field}`,
            `session.state.axisSettings.${axis}.${field}`, state[field], value);
        }
      }else if(Number.isFinite(axisStyle.tickLengths?.[axis])){
        check(`graph.axes.tickLengths.${axis}.lengthPx`,
          `session.state.axisSettings.${axis}.majorTickLength`,
          state.majorTickLength, axisStyle.tickLengths[axis]);
      }
    }
    if(axisStyle.calibratedXYTickPaint){
      check('graph.axes.calibratedTickPaint.strokeWidth', 'session.state.axisSettings.strokeWidth',
        axisSettings.strokeWidth, axisStyle.calibratedXYTickPaint.strokeWidth);
    }
    if(axisStyle.axisTargetPx){
      for(const axis of ['x','y']){
        check(`graph.axes.geometry.${axis}.cssPixelsAt96Dpi`,
          `session.state.axisSettings.prismAxisTargetPx.${axis}`,
          axisSettings.prismAxisTargetPx?.[axis], axisStyle.axisTargetPx[axis]);
      }
    }
    return freeze(result);
  }


  // A combined checkbox remains the user control; the per-axis visibility
  // is retained in each component's canonical axis settings and used by 2D
  // drawing until the user explicitly changes the combined checkbox.
  function projectXYGraphVisibility({ style, axisStyle } = {}){
    if(!isObject(style) || !isObject(axisStyle)){
      throw new TypeError('Decoded Prism graph and axis styles required');
    }
    const patch = {};
    const axes = normalizeXYGridAxes(axisStyle.gridAxes);
    if(axes){
      patch.showGrid = axes.x || axes.y;
      patch.gridAxes = axes;
    }else if(typeof axisStyle.showGrid === 'boolean'){
      patch.showGrid = axisStyle.showGrid;
    }
    if(typeof axisStyle.showFrame === 'boolean') patch.showFrame = axisStyle.showFrame;
    if(typeof style.legendVisible === 'boolean') patch.showLegend = style.legendVisible;
    return freeze(patch);
  }

  // E2 requires a readback of both the combined checkbox and independently
  // persisted X/Y grid visibility. A matching checkbox alone is insufficient.
  function readXYGraphVisibilityOwner({ style, axisStyle, ownerControls, axisSettings } = {}){
    const visibility = projectXYGraphVisibility({ style, axisStyle });
    if(!isObject(ownerControls)) throw new TypeError('XY graph owner controls required');
    const result = { applied: [], ambiguous: [] };
    const targetPaths = {
      showGrid: 'config.showGrid',
      showFrame: 'config.showFrame',
      showLegend: 'config.showLegend'
    };
    const nativePaths = {
      showGrid: 'graph.axes.frameGrid.gridAxes',
      showFrame: 'graph.axes.frameGrid.showFrame',
      showLegend: 'graph.legendVisible'
    };
    for(const [key, expected] of Object.entries(visibility)){
      if(key === 'gridAxes') continue;
      const actual = ownerControls[key];
      const matched = actual === expected;
      result[matched ? 'applied' : 'ambiguous'].push({
        sourcePath: nativePaths[key], targetPath: targetPaths[key],
        value: actual ?? null, evidence: { kind: 'owner-state-readback' },
        ...(!matched ? { reason: 'owner-state-mismatch' } : {})
      });
    }
    const nativeAxes = normalizeXYGridAxes(axisStyle.gridAxes);
    if(nativeAxes){
      for(const axis of ['x', 'y']){
        const actual = axisSettings?.gridAxes?.[axis];
        const matched = actual === nativeAxes[axis];
        result[matched ? 'applied' : 'ambiguous'].push({
          sourcePath: `graph.axes.frameGrid.gridAxes.${axis}`,
          targetPath: `session.state.axisSettings.gridAxes.${axis}`,
          value: typeof actual === 'boolean' ? actual : null,
          evidence: { kind: 'owner-state-readback' },
          ...(!matched ? { reason: 'owner-state-mismatch' } : {})
        });
      }
    }
    return freeze(result);
  }

  // Decode the shared plot appearance once. The two components retain their
  // own owner state and renderer-specific names; only the source conversion
  // is shared. Preserve the existing importers' decoded-opacity conversion;
  // native Prism visual authority for other opacity profiles is not assumed.
  function projectXYSeriesAppearance({ series, normalizeMarkerShape } = {}){
    if(!isObject(series)) throw new TypeError('Decoded Prism series required');
    if(typeof normalizeMarkerShape !== 'function'){
      throw new TypeError('Prism marker normalizer required');
    }
    const validColor = color => typeof color?.hex === 'string' && color.hex
      ? color.hex : null;
    const alpha = color => {
      if(!validColor(color)) return null;
      const opacity = Number(color.opacity);
      return Number.isFinite(opacity) ? Math.max(0, Math.min(1, 1 - opacity)) : null;
    };
    const thickness = object => Number.isFinite(object?.cssPixels) && object.cssPixels >= 0
      ? object.cssPixels : null;
    const symbolSize = Number(series.physicalMarkerRadius ?? series.symbolSize);
    const symbolColor = validColor(series.symbolColor);
    const symbolBorderColor = validColor(series.symbolBorderColor) || symbolColor;
    const lineColor = validColor(series.lineColor);
    // Line's established codec also accepts numeric-string widths. Keep
    // that behavior without broadening the marker-border width contract.
    const lineWidth = Number(series.lineThickness?.cssPixels);
    return freeze({
      legendLabel: typeof series.legendLabel === 'string' ? series.legendLabel.trim() : '',
      shape: normalizeMarkerShape(series.shape),
      symbolSize: Number.isFinite(symbolSize) && symbolSize >= 0
        ? (series.symbolVisible === false ? 0 : symbolSize) : null,
      markerFill: symbolColor,
      markerAlpha: alpha(series.symbolColor),
      markerOutlineAlpha: alpha(series.symbolBorderColor),
      markerStroke: symbolBorderColor,
      markerStrokeWidth: thickness(series.symbolBorderThickness),
      ...(validColor(series.areaFill) && Number.isFinite(series.areaFill.opacity) ? {
        areaFill: { color: series.areaFill.hex, opacity: series.areaFill.opacity }
      } : {}),
      lineStroke: lineColor,
      lineAlpha: alpha(series.lineColor),
      lineStrokeWidth: Number.isFinite(lineWidth) && lineWidth >= 0 ? lineWidth : null
    });
  }
  function projectXYRegressionTrendAppearance(series){
    const paint=series?.nativeFitLineColor;
    const thickness=series?.nativeFitLineThickness?.cssPixels;
    if(!/^#[0-9a-f]{6}$/i.test(paint?.hex||'')||paint.opacity!==1
      ||!Number.isFinite(thickness)||thickness<=0) return null;
    return freeze({color:paint.hex,thickness,transparency:0,colorIntent:'explicit'});
  }

  // The caller supplies the bounded, visually witnessed modern OLS profile.
  // This is not a decoder for arbitrary native stroke-pattern selectors.
  function projectVerifiedOlsConfidenceAppearance(paint,thickness){
    if(!/^#[0-9a-f]{6}$/i.test(paint?.hex||'')||paint.opacity!==1
      ||!Number.isFinite(thickness)||thickness<=0) return null;
    return freeze({boundaryMode:'curves',boundaryColor:paint.hex,
      boundaryTransparency:0,boundaryVisible:true,fillVisible:false,thickness,pattern:'dotted'});
  }

  // Assemble only the decoded edits in the existing ordinary owner map.
  // Legacy Scatter fit paint takes precedence over a common width, but never
  // over an explicit decoded trend appearance.
  function projectXYRegressionOverlayStyles({
    style, currentStyles, commonFitThickness = null, legacyTrendAppearance,
    normalizeStyles, normalizeEntry
  }){
    const trend = style.regressionTrendAppearance || legacyTrendAppearance
      || (commonFitThickness !== null ? { thickness: commonFitThickness } : null);
    const confidence = style.regressionConfidenceAppearance;
    const support = Shared.chartStyle.normalizeXYRegressionDisplaySupport(style.regressionDisplaySupport);
    if(!trend && !confidence && !support) return null;
    const overlays = normalizeStyles(currentStyles);
    if(trend){
      overlays.trend = normalizeEntry({ ...overlays.trend, ...trend }, 'trend');
    }
    if(confidence){
      overlays.confidence = normalizeEntry({ ...overlays.confidence, ...confidence }, 'confidence');
    }
    if(support) overlays.displaySupport = support;
    return overlays;
  }

  // Verify decoded fields against the actual ordinary owner, not the
  // requested patch or the currently visible controls. Never acknowledge
  // absent, unknown or mismatched fields as applied.
  function readXYRegressionOverlayOwner({ style, overlayStyles } = {}){
    if(!isObject(style)){
      throw new TypeError('Decoded XY style required');
    }
    const result = { applied: [], ambiguous: [] };
    const fields = [
      ['regressionTrendAppearance', 'trend', ['color', 'thickness', 'transparency', 'colorIntent', 'pattern']],
      ['regressionConfidenceAppearance', 'confidence', ['boundaryMode', 'boundaryColor',
        'boundaryTransparency', 'boundaryVisible', 'fillVisible', 'thickness', 'pattern']],
      ['regressionDisplaySupport', 'displaySupport', ['mode', 'minX', 'maxX']]
    ];
    for(const [sourceKey, role, keys] of fields){
      const expected = style[sourceKey];
      if(!isObject(expected)) continue;
      const owner = overlayStyles?.[role];
      for(const key of keys){
        if(!hasOwn(expected, key) || expected[key] === undefined) continue;
        const actual = owner?.[key];
        const matched = hasOwn(owner, key) && Object.is(actual, expected[key]);
        result[matched ? 'applied' : 'ambiguous'].push({
          sourcePath: 'graph.' + sourceKey + '.' + key,
          targetPath: 'config.overlayStyles.' + role + '.' + key,
          value: actual ?? null,
          evidence: { kind: 'owner-state-readback' },
          ...(!matched ? { reason: 'owner-state-mismatch' } : {})
        });
      }
    }
    return result;
  }

  // Both ordinary XY renderers expose a single error-bar width. Project it
  // only when every visible native uncertainty plot has the same width.
  function projectXYErrorBarWidth(style){
    const modes = style?.seriesPlotTypes;
    const series = style?.seriesStyles;
    if(!Array.isArray(modes) || !Array.isArray(series) || !modes.length
      || modes.some(mode => typeof mode.xyUncertaintyVisible !== 'boolean')) return null;
    const visible = modes.filter(mode => mode.xyUncertaintyVisible);
    if(!visible.length) return null;
    const widths = visible.map(mode => {
      const matches = series.filter(item => mode.plotObjectId != null
        && String(item.plotObjectId) === String(mode.plotObjectId));
      return matches.length === 1 ? matches[0].errorBarThickness?.cssPixels : null;
    });
    const width = widths[0];
    return Number.isFinite(width) && width >= 0 && width <= 10
      && widths.every(value => value === width) ? String(width) : null;
  }

  function markerOpacityLimitations(nativePlotStyles, component){
    if(!['box', 'line', 'scatter'].includes(component)) return [];
    const divergent = (nativePlotStyles || []).some(({ style }) => style?.symbolVisible === true
      && style.symbolOutlined === true && Number.isFinite(style.symbolColor?.opacity)
      && Number.isFinite(style.symbolBorderColor?.opacity)
      && style.symbolColor.opacity !== style.symbolBorderColor.opacity);
    return divergent ? ['Prism marker fill and outline have different opacities; Graphitix uses one shared marker opacity. The independent native values are retained in the source.'] : [];
  }
  function graphPresentationLimitations(nativePlotStyles, component, graphType){
    const limitations = markerOpacityLimitations(nativePlotStyles, component);
    if(component === 'box' && String(graphType).toLowerCase() === 'violin'){
      limitations.push('Graphitix uses an inset-box violin summary; native median/quartile-line geometry and independent styling are not reproduced. The original settings remain in the retained source.');
    }
    return limitations;
  }
  function projectMinorTickSettings(destination, minor){
    if(!destination || !minor) return;
    destination.minorTicks = minor.enabled === true;
    if (minor.extent === 'full' || hasOwn(destination, 'minorTickExtent')) {
      destination.minorTickExtent = minor.extent === 'full' ? 'full' : null;
    }
    if(minor.enabled){
      destination.minorTickSubdivisions = minor.subdivisions;
      destination.minorTickSpacing = minor.spacing;
    }
  }

  // Verify the ordinary owner fields, rather than reporting the cached
  // native count as an applied control or a verified rendered observation.
  function readMinorTickDensityOwner({ sourceAxis, state, minor, pathFor }) {
    const result = { applied: [], ambiguous: [] };
    if (!state || minor?.extent !== 'full') return result;
    const automatic = minor.subdivisions === 'auto';
    const ownedCount = state.minorTicks === true ? state.minorTickSubdivisions : null;
    const fields = [
      ['mode', 'minorTickSubdivisions', automatic ? ownedCount : Number.isInteger(ownedCount) ? 'explicit' : null, automatic ? 'auto' : 'explicit'],
      ['spacing', 'minorTickSpacing', state.minorTickSpacing, minor.spacing],
      ['extent', 'minorTickExtent', state.minorTickExtent, minor.extent]
    ];
    if (!automatic) fields.push(['subdivisions', 'minorTickSubdivisions', ownedCount, minor.subdivisions]);
    for (const [property, field, actual, expected] of fields) {
      const match = actual === expected;
      result[match ? 'applied' : 'ambiguous'].push({
        sourcePath: `graph.axes.minorTickDensity.${sourceAxis}.${property}`,
        targetPath: pathFor(field), value: actual ?? null,
        evidence: { kind: 'owner-state-readback' },
        ...(!match ? { reason: 'owner-state-mismatch' } : {})
      });
    }
    return result;
  }

  function readXYTitlePositionOwner({ style, positions }) {
    const result = { applied: [], ambiguous: [] };
    for (const [role, expected] of Object.entries(style.axisTitlePositions || {})) {
      for (const field of ['mode', 'reference', 'distancePx']) {
        const actual = positions?.[role]?.[field];
        const match = Object.is(actual, expected[field]);
        result[match ? 'applied' : 'ambiguous'].push({
          sourcePath: `graph.axes.titlePositions.${role}.${field}`,
          targetPath: `config.labelPositions.${role}.${field}`, value: actual ?? null,
          evidence: { kind: 'owner-state-readback' },
          ...(!match ? { reason: 'owner-state-mismatch' } : {})
        });
      }
    }
    return result;
  }

  const api = Object.freeze({ projectMinorTickSettings, readMinorTickDensityOwner, markerOpacityLimitations, graphPresentationLimitations, compare, projectXYAxisSettings, projectXYOriginControls, resolveXYReferenceTicks, readXYAxisOwner, readMajorTickSpacingOwner, readXYTitlePositionOwner,
    projectXYGraphVisibility, readXYGraphVisibilityOwner, serializeXYAxisSettings, projectXYRangeControls,
    normalizeXYGridAxes, resolveXYGridAxes, projectXYSeriesAppearance, projectXYRegressionTrendAppearance, projectVerifiedOlsConfidenceAppearance, projectXYRegressionOverlayStyles, readXYRegressionOverlayOwner, projectXYErrorBarWidth, VERSION });
  Shared.prismSemanticProjection = api;
  if(typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
