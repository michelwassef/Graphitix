(function(global){
  'use strict';
  const Shared = global.Shared = global.Shared || {};
  const tableImport = Shared.tableImport = Shared.tableImport || {};
  const rawXYGroupedHeaders = (Shared.summaryData || (typeof require === 'function'
    ? require('./summaryData.js') : null)).rawXYGroupedHeaders;
  const projectNotes = Shared.projectNotes || (typeof require === 'function' ? require('./projectNotes.js') : null);
  const datasetPresentation = Shared.datasetPresentation || (typeof require === 'function'
    ? require('./datasetPresentation.js') : null);
  const prismCapabilities = Shared.prismCapabilities || (typeof require === 'function'
    ? require('./prismCapabilities.js') : null);
  const prismBinary = Shared.prismBinary || (typeof module !== 'undefined' && module.exports
    ? require('./prismBinary.js') : null);
  const prismDerivedHeatmap = Shared.prismDerivedHeatmap || (typeof module !== 'undefined' && module.exports
    ? require('./prismDerivedHeatmap.js') : null);
  const prismAnalyses = Shared.prismAnalyses || (typeof module !== 'undefined' && module.exports
    ? require('./prismAnalyses.js') : null);
  const prismSourceModel = Shared.prismSourceModel || (typeof module !== 'undefined' && module.exports
    ? require('./prismSourceModel.js') : null);
  const prismGraphSemantics = Shared.prismGraphSemantics || (typeof require === 'function'
    ? require('./prismGraphSemantics.js') : null);
  const prismSemanticProjection = Shared.prismSemanticProjection || (typeof require === 'function'
    ? require('./prismSemanticProjection.js') : null);
  if(!Shared.graphArchive?.readZipEntryLimitedBytes && typeof require === 'function'){
    require('./graphArchive.js');
  }
  const PRISM_GRAPH_MAX_DECOMPRESSED_BYTES = 32 * 1024 * 1024;
  let importOptionsPrompt = null;
  let prismBatchHandler = null;
  let prismImportResultHandler = null;
  let prismImportOwnerCapture = null;
  const prismSourceContexts = new WeakMap();
  let prismImportTraceEnabled = false;
  let prismImportTraceSink = null;
  let prismTraceSequence = 0;

  tableImport.setImportOptionsPrompt = function setImportOptionsPrompt(handler){
    importOptionsPrompt = typeof handler === 'function' ? handler : null;
  };

  tableImport.setPrismBatchHandler = function setPrismBatchHandler(handler){
    prismBatchHandler = typeof handler === 'function' ? handler : null;
  };

  tableImport.setPrismImportResultHandler = function setPrismImportResultHandler(handler, captureOwner){
    prismImportResultHandler = typeof handler === 'function' ? handler : null;
    prismImportOwnerCapture = typeof captureOwner === 'function' ? captureOwner : null;
  };

  tableImport.setPrismFileSourceContext = function setPrismFileSourceContext(file, context){
    if(!file || typeof file !== 'object') return false;
    prismSourceContexts.set(file, context && typeof context === 'object' ? { ...context } : {});
    return true;
  };

  tableImport.getPrismFileSourceContext = file => prismSourceContexts.get(file) || null;

  tableImport.setPrismImportTrace = function setPrismImportTrace(enabled){
    prismImportTraceEnabled = enabled === true;
    return prismImportTraceEnabled;
  };
  tableImport.isPrismImportTraceEnabled = function isPrismImportTraceEnabled(){
    return prismImportTraceEnabled;
  };
  tableImport.setPrismImportTraceSink = function setPrismImportTraceSink(handler){
    prismImportTraceSink = typeof handler === 'function' ? handler : null;
    return prismImportTraceSink;
  };

  function summarizePrismStyle(style){
    if(!style || typeof style !== 'object'){
      return null;
    }
    return {
      title: style.title || '',
      graphTitleVisible: style.graphTitleVisible,
      labels: { x: style.xLabel || '', y: style.yLabel || '' },
      graphType: style.graphType || '',
      axes: {
        ranges: style.axisRanges || null,
        scales: style.axisScales || null,
        numberFormats: style.axisNumberFormats || null,
        geometry: style.axisGeometry || null,
        thickness: style.axisThickness || null,
        tickLengths: style.axisTickLengths || null,
        text: style.axisTextStyles || null,
        frameGrid: style.axisFrameGrid || null
      },
      titleText: style.titleTextObjects || [],
      series: (Array.isArray(style.seriesStyles) ? style.seriesStyles : []).map(series => ({
        dataset: series.dataSetTitle || '',
        plotObjectId: series.plotObjectId,
        symbolSize: series.symbolSize,
        shape: series.shape || '',
        symbolColor: series.symbolColor?.hex || '',
        lineColor: series.lineColor?.hex || '',
        errorColor: series.errorColor?.hex || '',
        barBoxBorderColor: series.barBoxBorderColor?.hex || '',
        lineThickness: series.lineThickness?.points,
        errorBarThickness: series.errorBarThickness?.points,
        fillColor: series.fillColor?.hex || '',
        borderColor: series.borderColor?.hex || '',
        borderThickness: series.borderThickness?.points
      })),
      seriesPlotTypes: style.seriesPlotTypes || [],
      seriesLegendLabels: style.seriesLegendLabels || [],
      seriesConnections: style.seriesConnections || [],
      pieSlices: style.pieSlices || [],
      pieBorder: style.pieBorder || null,
      ...(style.pieStackWidthFraction!=null?{pieStackWidthFraction:style.pieStackWidthFraction}:{}),
      pieTotalVisible: style.pieTotalVisible
    };
  }

  function prismStyleGroups(style){
    if(!style || typeof style !== 'object'){
      return [];
    }
    const groups = [];
    if(style.title || style.xLabel || style.yLabel){ groups.push('labels'); }
    if(style.axisRanges){ groups.push('ranges'); }
    if(style.axisScales){ groups.push('scales'); }
    if(style.axisNumberFormats){ groups.push('numberFormats'); }
    if(style.axisGeometry){ groups.push('geometry'); }
    if(style.axisThickness){ groups.push('axisThickness'); }
    if(style.axisTickLengths){ groups.push('tickLengths'); }
    if(style.axisTextStyles || style.titleTextObjects?.length){ groups.push('fonts'); }
    if(style.axisFrameGrid){ groups.push('frameAndGrid'); }
    if(typeof style.legendVisible === 'boolean'){ groups.push('legend'); }
    if(style.seriesStyles?.length || style.nativePlotStyles?.length){ groups.push('seriesStyles'); }
    if(style.seriesStyles?.some(item => item?.filledBody)
      || style.nativePlotStyles?.some(item => item?.style?.filledBody)) groups.push('filledBody');
    if(style.seriesPlotTypes?.length){ groups.push('seriesPlotTypes'); }
    if(style.seriesConnections?.length){ groups.push('seriesConnections'); }
    if(style.pieSlices?.length){ groups.push('pieSlices'); }
    if(style.pieBorder){ groups.push('pieBorder'); }
    return groups;
  }

  const prismFidelityRoots = new Map([
    ['title', 'graph.title', 'config.title', 'labels'],
    ['graphTitleVisible', 'graph.graphTitleVisible', 'config.showTitle', 'labels'],
    ['xLabel', 'graph.axes.xLabel', 'config.xTitle', 'labels'],
    ['yLabel', 'graph.axes.yLabel', 'config.yTitle', 'labels'],
    ['axisRanges', 'graph.axes.ranges', 'config.axisRanges', 'ranges'],
    ['axisMajorTickSpacing', 'graph.axes.majorTickSpacing', null, 'ranges'],
    ['axisMinorTickDensity', 'graph.axes.minorTickDensity', null, 'ranges'],
    ['axisScales', 'graph.axes.scales', 'config.axisScales', 'scales'],
    ['axisNumberFormats', 'graph.axes.numberFormats', 'config.axisNumberFormats', 'numberFormats'],
    ['axisGeometry', 'graph.axes.geometry', 'config.axisGeometry', 'geometry'],
    ['axisTitlePositions', 'graph.axes.titlePositions', 'config.labelPositions', 'geometry'],
    ['axisThickness', 'graph.axes.thickness', 'config.axisThickness', 'axisThickness'],
    ['axisTickLengths', 'graph.axes.tickLengths', 'config.axisTickLengths', 'tickLengths'],
    ['calibratedXYTickPaint', 'graph.axes.calibratedTickPaint', 'config.axis', 'tickLengths'],
    ['axisTextStyles', 'graph.axes.text', 'config.axisTextStyles', 'fonts'],
    ['titleTextObjects', 'graph.text.titleObjects', 'config.titleTextObjects', 'fonts'],
    ['textObjects', 'graph.text.objects', 'config.textObjects', 'fonts'],
    ['axisFrameGrid', 'graph.axes.frameGrid', 'config.axisFrameGrid', 'frameAndGrid'],
    ['legendVisible', 'graph.legendVisible', 'config.showLegend', 'legend'],
    ['seriesStyles', 'graph.seriesStyles', 'config.seriesStyles', 'seriesStyles'],
    ['regressionTrendAppearance', 'graph.regressionTrendAppearance', 'config.overlayStyles.trend', 'regressionOverlay'],
    ['regressionConfidenceAppearance', 'graph.regressionConfidenceAppearance', 'config.overlayStyles.confidence', 'regressionOverlay'],
    ['regressionDisplaySupport', 'graph.regressionDisplaySupport', 'config.overlayStyles.displaySupport', 'regressionOverlay'],
    ['seriesPlotTypes', 'graph.seriesPlotTypes', 'config.seriesPlotTypes', 'seriesPlotTypes'],
    ['seriesConnections', 'graph.seriesConnections', 'config.seriesConnections', 'seriesConnections'],
    ['seriesLegendLabels', 'graph.seriesLegendLabels', 'config.seriesLegendLabels', 'labels'],
    ['pieSlices', 'graph.pieSlices', 'config.pieSlices', 'pieSlices'],
    ['pieBorder', 'graph.pieBorder', 'config.pieBorder', 'pieBorder'],
    ['axisOrigins', 'graph.axes.origins', null, 'placement'],
    ['graphFrameGeometry', 'graph.frameGeometry', null, 'geometry'],
    ['categoriesBottomUp', 'graph.categoriesBottomUp', null, 'placement'],
    ['barErrorMode', 'graph.barErrorMode', null, 'seriesPlotTypes'],
    ['rowLabelSourceIds', 'graph.rowLabelSourceIds', null, 'labels'],
    ['lineDisplayMode', 'graph.lineDisplayMode', 'config.displayMode', 'graphType'],
    ['stackOrder', 'graph.stackOrder', 'config.stackOrder', 'graphType'],
    ['graphType', 'graph.graphType', null, 'graphType']
  ].map(definition => [definition[0], definition]));

  function prismFidelityValue(value){
    if(value == null || typeof value !== 'object') return value;
    if(Array.isArray(value)) return value.map(item => prismFidelityValue(item));
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, prismFidelityValue(item)]));
  }

  function walkPrismFidelityFields(value, path, visit, context){
    if(value === undefined) return;
    if(value === null || typeof value !== 'object'){
      visit(path, value, context);
      return;
    }
    if(Array.isArray(value)){
      if(!value.length){ visit(path, value, context); return; }
      value.forEach((item, index) => walkPrismFidelityFields(item, `${path}[${index}]`, visit, context));
      return;
    }
    const entries = Object.entries(value);
    if(!entries.length){ visit(path, value, context); return; }
    entries.forEach(([key, item]) => walkPrismFidelityFields(item, `${path}.${key}`, visit, context));
  }

  function prismFidelityReceiptFields(receipt){
    const fields = Array.isArray(receipt?.fields) ? receipt.fields : [];
    const applied = Array.isArray(receipt?.applied)
      ? receipt.applied.map(field => ({ ...field, status: field?.status || 'applied' })) : [];
    const unsupported = Array.isArray(receipt?.unsupported)
      ? receipt.unsupported.map(field => ({ ...field, status: field?.status || 'unsupported' })) : [];
    const ambiguous = Array.isArray(receipt?.ambiguous)
      ? receipt.ambiguous.map(field => ({ ...field, status: field?.status || 'ambiguous' })) : [];
    return [...fields, ...applied, ...unsupported, ...ambiguous]
      .filter(field => field && typeof field === 'object');
  }

  function normalizePrismReceiptField(field, status){
    if(!field || typeof field !== 'object') return null;
    const sourcePath = String(field.sourcePath || field.nativePath || field.path || '').trim();
    if(!sourcePath) return null;
    return {
      sourcePath,
      targetPath: field.targetPath || field.GraphitixConfigPath || field.configPath || null,
      value: field.value === undefined ? (field.appliedValue ?? null) : field.value,
      evidence: field.evidence || field.rendererEvidence || null,
      status: field.status || status,
      ...(field.reason ? { reason: String(field.reason) } : {})
    };
  }

  // A Prism adapter produces a partial projection onto an existing Graphitix
  // owner. This is the sole merge semantics for both active and inactive tabs:
  // JSON data only, recursively merged objects, and atomic arrays. The
  // caller's owner payload has already been cloned by session.updateTabPayload.
  function isPrismOwnerRecord(value){
    return value !== null && typeof value === 'object'
      && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
  }

  function applyPrismOwnerPayloadPatch(target, patch){
    if(!isPrismOwnerRecord(target) || !isPrismOwnerRecord(patch)){
      throw new TypeError('Prism owner payload patches require plain records.');
    }
    for(const [key, value] of Object.entries(patch)){
      if(key === '__proto__' || key === 'prototype' || key === 'constructor'){
        throw new TypeError('Unsafe property in Prism owner payload patch.');
      }
      // Optional controls intentionally omitted by an adapter must not erase
      // another adapter's value or the owner's existing setting.
      if(value === undefined) continue;
      if(isPrismOwnerRecord(value)){
        target[key] = applyPrismOwnerPayloadPatch(isPrismOwnerRecord(target[key]) ? target[key] : {}, value);
      }else if(value === null || ['string', 'number', 'boolean'].includes(typeof value)
        || Array.isArray(value)){
        const serialized = JSON.stringify(value);
        if(serialized === undefined){
          throw new TypeError('Non-serializable value in Prism owner payload patch.');
        }
        target[key] = JSON.parse(serialized);
      }else{
        throw new TypeError('Non-serializable value in Prism owner payload patch.');
      }
    }
    return target;
  }
  tableImport.applyPrismOwnerPayloadPatch = applyPrismOwnerPayloadPatch;

  function matchesPrismOwnerPayloadPatch(payload, patch){
    if(!isPrismOwnerRecord(payload) || !isPrismOwnerRecord(patch)) return false;
    return Object.entries(patch).every(([key, value]) => {
      if(value === undefined) return true;
      if(isPrismOwnerRecord(value)) return matchesPrismOwnerPayloadPatch(payload[key], value);
      return JSON.stringify(payload[key]) === JSON.stringify(value);
    });
  }
  tableImport.matchesPrismOwnerPayloadPatch = matchesPrismOwnerPayloadPatch;

  function mergePrismOwnerPayloadPatches(...patches){
    const result = {};
    let hasPatch = false;
    for(const patch of patches){
      if(patch == null) continue;
      applyPrismOwnerPayloadPatch(result, patch);
      hasPatch = true;
    }
    return hasPatch ? result : null;
  }
  tableImport.mergePrismOwnerPayloadPatches = mergePrismOwnerPayloadPatches;

  tableImport.createPrismImportReceipt = function createPrismImportReceipt(options = {}){
    const mapFields = (fields, status) => (Array.isArray(fields) ? fields : [])
      .map(field => normalizePrismReceiptField(field, status)).filter(Boolean);
    return {
      ownerTabId: String(options.ownerTabId || '').trim(),
      applied: mapFields(options.applied, 'applied'),
      unsupported: mapFields(options.unsupported, 'unsupported'),
      ambiguous: mapFields(options.ambiguous, 'ambiguous'),
      ...(options.payloadPatch && typeof options.payloadPatch === 'object'
        ? { payloadPatch: options.payloadPatch } : {})
    };
  };

  function prismFidelityGroupForPath(nativePath){
    const definition = [...prismFidelityRoots.values()]
      .filter(([, sourcePath]) => String(nativePath || '') === sourcePath
        || String(nativePath || '').startsWith(`${sourcePath}.`)
        || String(nativePath || '').startsWith(`${sourcePath}[`))
      .sort((left, right) => right[1].length - left[1].length)[0];
    return definition?.[3] || '';
  }

  function buildPrismFieldFidelity(style, options = {}){
    const source = style && typeof style === 'object' ? style : {};
    const receipt = options.receipt;
    const receiptFields = prismFidelityReceiptFields(receipt);
    const receiptByPath = new Map();
    receiptFields.forEach(field => {
      const path = field.nativePath || field.sourcePath || field.path;
      if(path) receiptByPath.set(String(path).startsWith('graph.') ? String(path) : `graph.${path}`, field);
    });
    const receiptForPath = nativePath => {
      const exact = receiptByPath.get(nativePath);
      if(exact) return exact;
      let best = null;
      let bestLength = -1;
      receiptByPath.forEach((field, receiptPath) => {
        if((nativePath.startsWith(`${receiptPath}.`) || nativePath.startsWith(`${receiptPath}[`))
          && receiptPath.length > bestLength){
          best = field;
          bestLength = receiptPath.length;
        }
      });
      return best;
    };
    const rows = [];
    const addRow = (nativePath, decodedValue, context) => {
      const coverageStatus = source.coverage?.fields?.[context.coverageKey] || null;
      const fieldReceipt = receiptForPath(nativePath);
      const hasFieldReceipt = receiptFields.length > 0;
      let status = decodedValue == null ? 'missing' : 'decoded';
      let reason = coverageStatus === 'unsupported' ? 'native-field-unsupported' : '';
      if(coverageStatus === 'partial' && status === 'decoded') status = 'partial';
      if(fieldReceipt){
        status = fieldReceipt.status || (fieldReceipt.appliedValue !== undefined ? 'applied' : 'unverified');
        reason = fieldReceipt.reason || reason;
      }else if(receipt === false){
        status = 'rejected';
        reason = 'component-style-handler-rejected';
      }else if(hasFieldReceipt){
        status = 'unsupported';
        reason = 'component-receipt-omitted-field';
      }else if(receipt != null){
        status = 'unverified';
        reason = 'legacy-handler-receipt-without-fields';
      }else if(options.applicationStatus && options.applicationStatus !== 'decoded'){
        status = options.applicationStatus;
        reason = options.applicationReason || reason;
      }
      rows.push({
        sourceHash: options.sourceHash || '',
        transport: options.transport || '',
        serializerProfile: options.serializerProfile || '',
        nativeGraphId: options.nativeGraphId || '',
        nativeObjectId: context.nativeObjectId || options.nativeObjectId || null,
        plotObjectId: context.plotObjectId ?? options.plotObjectId ?? null,
        datasetUid: context.datasetUid || options.datasetUid || null,
        nativePath,
        rawValue: fieldReceipt?.rawValue ?? null,
        provenance: fieldReceipt?.provenance || { source: 'prismStyle', group: context.group },
        decodedValue: prismFidelityValue(decodedValue),
        targetOwnerTabId: options.targetOwnerTabId || null,
        GraphitixConfigPath: fieldReceipt?.GraphitixConfigPath || fieldReceipt?.targetPath
          || fieldReceipt?.configPath || (context.targetRoot
            ? `${context.targetRoot}${nativePath.slice(context.nativeRoot.length)}` : null),
        appliedValue: fieldReceipt?.appliedValue === undefined && fieldReceipt?.value === undefined
          ? null : prismFidelityValue(fieldReceipt?.appliedValue ?? fieldReceipt?.value),
        rendererEvidence: fieldReceipt?.rendererEvidence || fieldReceipt?.evidence || null,
        status,
        reason
      });
    };
    // A newly decoded property is included even before it has a mapper or an
    // editor. Only the source name and decoder coverage are bookkeeping.
    Object.entries(source).forEach(([key, value]) => {
      if(key === 'coverage' || key === 'sourceSheetName') return;
      const [, nativeRoot, targetRoot, group] = prismFidelityRoots.get(key) || [key, `graph.${key}`, null, key];
      walkPrismFidelityFields(value, nativeRoot, (path, field) => addRow(path, field, {
        group, coverageKey: key, nativeRoot, targetRoot
      }));
    });
    Object.entries(source.coverage?.fields || {}).forEach(([field, coverageStatus]) => {
      const definition = prismFidelityRoots.get(field);
      const nativePath = definition?.[1] || `graph.${field}`;
      if(rows.some(row => row.nativePath === nativePath || row.nativePath.startsWith(`${nativePath}.`)
        || row.nativePath.startsWith(`${nativePath}[`))) return;
      addRow(nativePath, null, {
        group: definition?.[3] || field, coverageKey: field,
        nativeRoot: nativePath, targetRoot: definition?.[2],
        nativeObjectId: null, plotObjectId: null, datasetUid: null
      });
      const row = rows.at(-1);
      row.status = coverageStatus === 'decoded' ? 'missing' : coverageStatus;
      row.reason = `native-coverage-${coverageStatus}`;
    });
    return rows;
  }

  tableImport.buildPrismFieldFidelity = buildPrismFieldFidelity;

  const prismThicknessToCssPixels = prismCapabilities.strokeWidthToCssPixels;

  function prismPlotLineThickness(code){
    const encodedValue = Number(code);
    if(!Number.isInteger(encodedValue) || encodedValue < 8 || encodedValue > 255){
      return null;
    }
    return encodedValue === 8
      ? { encodedValue, points: 0.5, mode: 'automatic' }
      : { encodedValue, points: encodedValue - 8, mode: 'explicit' };
  }

  tableImport.resolvePrismCommonFitThickness = function resolvePrismCommonFitThickness(styles){
    if(!Array.isArray(styles)||!styles.length) return null;
    const widths=styles.filter(style=>style.fitCurveVisible!==false).map(style=>style.nativeFitLineThickness?.cssPixels);
    return widths.length&&widths.every(width=>Number.isFinite(width)&&width>0&&width===widths[0])?widths[0]:null;
  };

  tableImport.normalizePrismMarkerShape = function normalizePrismMarkerShape(value){
    const shape = String(value || '').trim().toLowerCase();
    return shape === 'triangle-up' ? 'triangle' : shape;
  };

  function projectPrismMinorTicks(source, ranges, brokenAxis, minorDensityAxes) {
    return Object.fromEntries([['x', 'x'], ['y', 'primaryY']].flatMap(([axis, role]) => {
      const density = source.axisMinorTickDensity?.[role];
      if (minorDensityAxes.includes(axis) && ['automatic', 'explicit'].includes(density?.mode)
        && density.spacing === 'equal' && density.extent === 'full'
        && ranges[axis] && !brokenAxis[axis] && source.axisScales?.[role]?.type === 'linear') {
        const subdivisions = density.mode === 'automatic' ? 'auto' : density.subdivisions;
        return [[axis, { enabled: true, subdivisions, spacing: density.spacing, extent: density.extent }]];
      }
      const numeric = source.axisMinorTicks?.[role];
      return numeric ? [[axis, numeric]] : [];
    }));
  }

  tableImport.resolvePrismAxisStyle = function resolvePrismAxisStyle(style, coordinate, { spacingHintAxes = [], minorDensityAxes = [] } = {}){
    const input = style && typeof style === 'object' ? style : {};
    const source = input.axisScales && coordinate?.kind === 'elapsed-time' && ['numeric-hours', 'numeric-days'].includes(coordinate.viewStorage)
      ? { ...input, axisScales: { ...input.axisScales, x: { type: 'linear' } } } : input;
    const finiteOrNull = value => {
      if(value == null){ return null; }
      if(typeof value === 'string'){
        value = value.trim();
        if(!value){ return null; }
      }else if(typeof value !== 'number'){
        return null;
      }
      const numeric = Number(value);
      return Number.isFinite(numeric) ? numeric : null;
    };
    const points = Number(source.axisThickness?.points);
    const axisTarget = {
      x: Number(source.axisGeometry?.x?.cssPixelsAt96Dpi),
      y: Number(source.axisGeometry?.y?.cssPixelsAt96Dpi)
    };
    const tickLengths = {};
    // The decoder provides the exact represented length, including custom
    // codes. Carry that value into the owner session, not only two presets.
    ['x', 'y'].forEach(axis => {
      const length = Number(source.axisTickLengths?.[axis]?.lengthPx);
      if(source.axisTickLengths?.[axis] && Number.isFinite(length) && length > 0){
        tickLengths[axis] = length;
      }
    });
    const ranges = {};
    const brokenAxis = {};
    const labelAngles = {};
    const autoRanges = {};
    const tickIntervals = {};
    const axisFrameGrid = source.axisFrameGrid && typeof source.axisFrameGrid === 'object'
      ? source.axisFrameGrid : {};
    const decodedPresentation = source.cartesianAxisPresentation;
    const showFrame = decodedPresentation
      ? ['plain', 'mirrored', 'inward'].includes(decodedPresentation.frameStyle)
      : axisFrameGrid.showFrame;
    const presentationControls = typeof showFrame === 'boolean' ? {
      showFrame,
      axisPresentation2d: decodedPresentation
        ? (source.calibratedXYTickPaint && coordinate == null
          ? { ...decodedPresentation, scaleBars: { enabled: false, ...decodedPresentation.scaleBars, endCaps: false } }
          : decodedPresentation)
        : { frameStyle: showFrame ? 'plain' : 'none' }
    } : {};
    const gridAxes = axisFrameGrid.gridAxes && typeof axisFrameGrid.gridAxes === 'object'
      ? axisFrameGrid.gridAxes : null;
    let showGrid = null;
    if(gridAxes && typeof gridAxes.x === 'boolean' && typeof gridAxes.y === 'boolean'){
      if(gridAxes.x === gridAxes.y){
        // Other components expose one combined toggle. Do not turn an
        // asymmetric Prism grid into a visibly different two-axis grid.
        showGrid = gridAxes.x;
      }
    }
    [['x', 'x'], ['y', 'primaryY']].forEach(([axis, sourceAxis]) => {
      const discontinuity=source.axisDiscontinuities?.[sourceAxis];
      const saved = source.axisRanges?.[sourceAxis];
      if(discontinuity?.segments?.length===2 && source.axisScales?.[sourceAxis]?.type==='linear'){
        const segments=discontinuity.segments.map(segment=>({...segment}));
        brokenAxis[axis]={enabled:true,segments};
        if(Number.isFinite(discontinuity.labelAngle)) labelAngles[axis]=discontinuity.labelAngle;
        axisTarget[axis]=discontinuity.storedUnits*96/600;
        ranges[axis]={min:segments[0].start,max:segments[1].end,
          tickInterval:segments[0].tickInterval,tickStart:segments[0].tickStart};
        tickIntervals[axis]=segments[0].tickInterval;
        return;
      }
      const min = finiteOrNull(saved?.min);
      const max = finiteOrNull(saved?.max);
      const tickInterval = finiteOrNull(saved?.majorTickInterval);
      const tickStart = finiteOrNull(saved?.tickStart);
      if(tickInterval !== null && tickInterval > 0){
        tickIntervals[axis] = tickInterval;
      }
      if(min === null || max === null || min >= max){ return; }
      const scale = source.axisScales?.[sourceAxis];
      if(source.axisScales && !scale){ return; }
      // Native logarithmic bounds and tick origins are stored as exponents.
      // Component adapters consume data coordinates; convert once here while
      // keeping the tick interval in exponent units for logarithmic scales.
      const base = scale?.type === 'log' ? finiteOrNull(scale.base) : null;
      if(scale?.type === 'log' && (base === null || base <= 1)){ return; }
      const range = base === null
        ? { min, max, tickInterval, tickStart }
        : { min: Math.pow(base, min), max: Math.pow(base, max), tickInterval,
            tickStart: tickStart === null ? null : Math.pow(base, tickStart) };
      if(!Number.isFinite(range.min) || !Number.isFinite(range.max)
        || (range.tickStart !== null && !Number.isFinite(range.tickStart))
        || range.min >= range.max
        || (base !== null && (range.min <= 0
          || (range.tickStart !== null && range.tickStart <= 0)))){ return; }
      if(saved?.manual === true){
        const spacing = source.axisMajorTickSpacing?.[sourceAxis];
        const observation = spacing?.mode === 'automatic' ? spacing.observation : null;
        // Only ordinary axes that already support a spacing-only observation
        // may consume this verified native authority. Older, unqualified
        // component projections remain unchanged pending their own admission.
        if(spacingHintAxes.includes(axis) && scale?.type === 'linear'
          && Number.isFinite(observation?.tickInterval) && observation.tickInterval > 0
          && observation.tickStart === 0){
          ranges[axis] = { ...range, tickInterval: null, tickStart: null };
          tickIntervals[axis] = null;
          autoRanges[axis] = { min: null, max: null, logBase: 0,
            tickInterval: observation.tickInterval, tickStart: observation.tickStart };
        }else{
          ranges[axis] = range;
        }
      }else if(saved?.manual === false){
        autoRanges[axis] = range;
      }
    });
    return {
      color: typeof source.axisColor === 'string' ? source.axisColor.trim() : '',
      additionalTicks: Object.fromEntries([['x', 'x'], ['y', 'primaryY']].map(([axis, role]) => {
        const scale = source.axisScales?.[role];
        const toValue = value => scale?.type === 'log' ? scale.base ** value : value;
        const marks=source.axisDiscontinuities?.[role]?.customMarks??source.axisPresentation?.[role]?.marks??[];
        return [axis, marks.map(({ lineThicknessCode, ...mark }) => {
          const thickness = prismPlotLineThickness(lineThicknessCode);
          return {
            ...mark, value: toValue(mark.value),
            ...(mark.shadeEnd != null ? { shadeEnd: toValue(mark.shadeEnd) } : {}),
            ...(thickness ? { lineWidth: prismThicknessToCssPixels(thickness.points) } : {})
          };
        }).filter(mark => Number.isFinite(mark.value))];
      })),
      categoricalSeparators: source.categoricalSeparators || [],
      equationLines: (source.equationLines || []).map(prismCapabilities.projectIdentityReferenceLine).filter(Boolean),
      strokeWidth: Number.isFinite(points) && points > 0
        ? prismThicknessToCssPixels(points)
        : null,
      tickLengths,
      calibratedXYTickPaint: coordinate == null ? source.calibratedXYTickPaint || null : null,
      minorTicks: projectPrismMinorTicks(source, ranges, brokenAxis, minorDensityAxes),
      tickIntervals,
      ranges,
      brokenAxis,
      labelAngles,
      autoRanges,
      showFrame: presentationControls.showFrame ?? null,
      presentationControls,
      gridAxes,
      showGrid,
      scales: source.axisScales || null,
      numberFormats: source.axisNumberFormats || null,
      origins: source.axisOrigins || null,
      originPlacementOnly: source.axisOriginPlacementOnly === true,
      axisTargetPx: Number.isFinite(axisTarget.x) && axisTarget.x > 0
        && Number.isFinite(axisTarget.y) && axisTarget.y > 0
        ? axisTarget : null,
      graphFrame: source.graphFrameGeometry || null
    };
  };

  tableImport.resolvePrismFontStyles = function resolvePrismFontStyles(style){
    const source = style && typeof style === 'object' ? style : {};
    const fontStyles = {};
    const axisTextStyles = source.axisTextStyles && typeof source.axisTextStyles === 'object'
      ? source.axisTextStyles : {};
    [['x', 'xTick'], ['y', 'yTick']].forEach(([axis, role]) => {
      const axisStyle = axisTextStyles[axis];
      const axisFont = (Array.isArray(source.axisFontReferences) ? source.axisFontReferences : [])
        .find(item => item?.axis === (axis === 'y' ? 'primaryY' : axis));
      const sizePt = Number(axisStyle?.fontSizePt);
      if(Number.isFinite(sizePt) && sizePt > 0){
        fontStyles[role] = { fontSize: `${sizePt}pt` };
        if(typeof axisStyle.bold === 'boolean'){
          fontStyles[role].fontWeight = axisStyle.bold ? '700' : '400';
        }
        if(typeof axisStyle.italic === 'boolean'){
          fontStyles[role].fontStyle = axisStyle.italic ? 'italic' : 'normal';
        }
      }
      if(axisFont?.status === 'resolved-storage-reference' && typeof axisFont.family === 'string'){
        fontStyles[role] = { ...(fontStyles[role] || {}), fontFamily: axisFont.family };
      }
      const textColor = source.axisPresentation?.[axis === 'y' ? 'primaryY' : axis]?.textColor;
      if(textColor?.opacity === 1) fontStyles[role] = { ...fontStyles[role], fill: textColor.hex };
    });
    const titleTextObjects = Array.isArray(source.titleTextObjects) ? source.titleTextObjects : [];
    const roleAliases = { graphTitle: ['title'], xTitle: ['xLabel'], yTitle: ['yLabel'] };
    const sourceTextObjects = Array.isArray(source.textObjects) ? source.textObjects : [];
    const roleTextObjects = Object.fromEntries(Object.entries(roleAliases).map(([role, aliases]) => {
      const matches = sourceTextObjects.filter(item => aliases.includes(item?.role));
      return [role, matches.length === 1 ? matches[0] : null];
    }));
    const titleCandidates = {
      graphTitle: titleTextObjects.length === 3 ? titleTextObjects[0] : (titleTextObjects.length === 1 ? titleTextObjects[0] : null),
      xTitle: titleTextObjects.length === 3 ? titleTextObjects[1] : null,
      yTitle: titleTextObjects.length === 3 ? titleTextObjects[2] : null
    };
    const resolveTextStyle = (role, item) => {
      const textStyle = {};
      const sizePt = Number(item?.fontSize);
      if(Number.isFinite(sizePt) && sizePt > 0){
        textStyle.fontSize = `${sizePt}pt`;
      }
      if(typeof item?.bold === 'boolean'){
        textStyle.fontWeight = item.bold ? '700' : '400';
      }
      if(typeof item?.italic === 'boolean'){
        textStyle.fontStyle = item.italic ? 'italic' : 'normal';
      }
      if(role === 'graphTitle' && typeof source.graphTitleVisible === 'boolean'){
        // Parts-of-whole graphs store title visibility in their display flags;
        // the generic text-layout mirror can remain false after a title edit.
        textStyle.hidden = !source.graphTitleVisible;
      }else if(item?.visibilityOffsets && typeof item.visible === 'boolean'){
        textStyle.hidden = !item.visible;
      }
      const effectiveRuns = Array.isArray(item?.displayRuns) ? item.displayRuns
        : Array.isArray(item?.resolvedRuns) ? item.resolvedRuns
        : (Array.isArray(item?.effectiveRuns) ? item.effectiveRuns
          : (Array.isArray(item?.runs) && typeof prismBinary?.resolveTextFontReferences === 'function'
            ? prismBinary.resolveTextFontReferences([{ ...item, activeTextRunCount: item.activeTextRunCount }], [])[0]?.runs || []
            : []));
      const value = String(item?.displayValue ?? item?.value ?? '');
      const colorFill = color => {
        if(typeof color === 'string' && color.trim()){ return color.trim(); }
        const rgba = Array.isArray(color?.rgba) ? color.rgba : null;
        if(!rgba || rgba.length !== 4 || rgba.some(channel => !Number.isFinite(channel))){ return ''; }
        const hex = typeof color.hex === 'string' ? color.hex
          : `#${rgba.slice(0, 3).map(channel => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;
        const alpha = Number.isFinite(color.opacity) ? color.opacity : rgba[3] / 255;
        return alpha >= 1 ? hex : `rgba(${rgba.slice(0, 3).map(Math.round).join(', ')}, ${alpha})`;
      };
      const effectiveStyle = (run, { glyphSize = true } = {}) => {
        const result = {};
        if(run?.status === 'resolved-storage-reference' && typeof run.family === 'string'){
          result.fontFamily = run.family;
        }
        if(Number.isFinite(run?.fontSize) && run.fontSize > 0){
          const scripted = run.script === 'superscript' || run.script === 'subscript';
          result.fontSize = scripted && glyphSize
            ? `${run.fontSize * (96 / 72) * 0.75}px` : `${run.fontSize}pt`;
        }
        if(typeof run?.bold === 'boolean'){ result.fontWeight = run.bold ? '700' : '400'; }
        if(typeof run?.italic === 'boolean'){ result.fontStyle = run.italic ? 'italic' : 'normal'; }
        const fill = colorFill(run?.color);
        if(fill){ result.fill = fill; }
        if(run?.script === 'superscript'){ result.baselineShift = 'super'; }
        else if(run?.script === 'subscript'){ result.baselineShift = 'sub'; }
        else if(run?.script === 'normal'){ result.baselineShift = 'baseline'; }
        return result;
      };
      if(effectiveRuns.length){
        const firstStyle = effectiveStyle(effectiveRuns[0], { glyphSize: false });
        const allFamiliesResolved = effectiveRuns.every(run =>
          run?.status === 'resolved-storage-reference');
        const allColorsResolved = effectiveRuns.every(run => !!colorFill(run?.color));
        if(allFamiliesResolved && firstStyle.fontFamily !== undefined){ textStyle.fontFamily = firstStyle.fontFamily; }
        if(Number.isFinite(effectiveRuns[0]?.fontSize) && effectiveRuns[0].fontSize > 0){
          textStyle.fontSize = `${effectiveRuns[0].fontSize}pt`;
        }
        if(effectiveRuns.every(run => typeof run?.bold === 'boolean') && firstStyle.fontWeight !== undefined){
          textStyle.fontWeight = firstStyle.fontWeight;
        }
        if(effectiveRuns.every(run => typeof run?.italic === 'boolean') && firstStyle.fontStyle !== undefined){
          textStyle.fontStyle = firstStyle.fontStyle;
        }
        if(allColorsResolved && firstStyle.fill !== undefined){ textStyle.fill = firstStyle.fill; }
        if(effectiveRuns.length > 1 || effectiveRuns.some(run =>
          run?.script === 'superscript' || run?.script === 'subscript')){
          const segments = effectiveRuns.map((run, index) => ({
            start: run.start,
            end: effectiveRuns[index + 1]?.start ?? value.length,
            style: effectiveStyle(run)
          })).filter(segment => Number.isInteger(segment.start) && Number.isInteger(segment.end)
            && segment.start >= 0 && segment.start < segment.end && segment.end <= value.length);
          if(segments.length === effectiveRuns.length){ textStyle.inlineSegments = segments; }
        }
      }
      return textStyle;
    };
    [['graphTitle', roleTextObjects.graphTitle || titleCandidates.graphTitle],
      ['xTitle', roleTextObjects.xTitle || titleCandidates.xTitle],
      ['yTitle', roleTextObjects.yTitle || titleCandidates.yTitle]].forEach(([role, item]) => {
      const textStyle = resolveTextStyle(role, item);
      if(Object.keys(textStyle).length) fontStyles[role] = textStyle;
    });
    // The ordinary legend font toolbar applies one shared style. Only
    // identity-bound native legend objects participate, never free text
    // matched by label. Import consensus fields, not one arbitrary entry.
    const legendItems = sourceTextObjects.filter(item => item?.legendPlotObjectId != null);
    if(legendItems.length){
      const styles = legendItems.map(item => resolveTextStyle('legend', item));
      const uniform = {};
      if(styles.every(style => !style.inlineSegments)){
        for(const key of ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fill']){
          const value = styles[0][key];
          if(value !== undefined && styles.every(style => style[key] === value)) uniform[key] = value;
        }
      }
      if(Object.keys(uniform).length) fontStyles.__legend__ = uniform;
    }
    const fontFamily = source.fontFamily != null ? String(source.fontFamily).trim() : '';
    const fontColor = source.fontColor != null ? String(source.fontColor).trim() : '';
    if(fontFamily || fontColor){
      fontStyles.__graph__ = {
        ...(fontFamily ? { fontFamily } : {}),
        ...(fontColor ? { fill: fontColor } : {})
      };
    }
    return fontStyles;
  };

  const IMPORT_FORMAT_DEFINITIONS = Object.freeze({
    graph: Object.freeze({ extension: 'graph', label: 'Graphitix', dispatch: 'graph' }),
    json: Object.freeze({ extension: 'json', label: 'JSON', dispatch: 'session' }),
    prism: Object.freeze({ extension: 'prism', label: 'PRISM', dispatch: 'prism' }),
    pzfx: Object.freeze({ extension: 'pzfx', label: 'PZFX', dispatch: 'pzfx' }),
    csv: Object.freeze({ extension: 'csv', label: 'CSV', dispatch: 'tabular-text' }),
    tsv: Object.freeze({ extension: 'tsv', label: 'TSV', dispatch: 'tabular-text' }),
    txt: Object.freeze({ extension: 'txt', label: 'TXT', dispatch: 'tabular-text' }),
    xls: Object.freeze({ extension: 'xls', label: 'XLS', dispatch: 'spreadsheet' }),
    xlsx: Object.freeze({ extension: 'xlsx', label: 'XLSX', dispatch: 'spreadsheet' }),
    ods: Object.freeze({ extension: 'ods', label: 'ODS', dispatch: 'spreadsheet' })
  });
  const IMPORT_FORMAT_GROUPS = Object.freeze({
    table: Object.freeze(['csv', 'tsv', 'txt', 'xls', 'xlsx', 'ods', 'prism', 'pzfx']),
    'table-basic': Object.freeze(['csv', 'tsv', 'txt', 'xls', 'xlsx', 'ods']),
    graph: Object.freeze(['graph']),
    session: Object.freeze(['graph', 'json']),
    welcome: Object.freeze(['graph', 'prism', 'pzfx', 'csv', 'tsv', 'txt', 'xls', 'xlsx', 'ods'])
  });

  function normalizeFormatKey(value){
    return String(value == null ? '' : value).trim().toLowerCase().replace(/^\./, '');
  }

  function resolveFormatKeys(groupOrKeys = 'table'){
    if(Array.isArray(groupOrKeys)){
      return groupOrKeys.map(normalizeFormatKey).filter(key => IMPORT_FORMAT_DEFINITIONS[key]);
    }
    const groupKey = normalizeFormatKey(groupOrKeys) || 'table';
    if(IMPORT_FORMAT_GROUPS[groupKey]){
      return IMPORT_FORMAT_GROUPS[groupKey].slice();
    }
    return IMPORT_FORMAT_DEFINITIONS[groupKey] ? [groupKey] : [];
  }

  tableImport.getFormatDefinitions = function getFormatDefinitions(groupOrKeys = 'table'){
    return resolveFormatKeys(groupOrKeys).map(key => IMPORT_FORMAT_DEFINITIONS[key]);
  };

  tableImport.getAcceptedExtensions = function getAcceptedExtensions(groupOrKeys = 'table'){
    return tableImport.getFormatDefinitions(groupOrKeys).map(format => format.extension);
  };

  tableImport.getAcceptAttribute = function getAcceptAttribute(groupOrKeys = 'table'){
    return tableImport.getAcceptedExtensions(groupOrKeys).map(extension => `.${extension}`).join(',');
  };

  tableImport.getFormatLabel = function getFormatLabel(groupOrKeys = 'table', options = {}){
    const formats = tableImport.getFormatDefinitions(groupOrKeys);
    if(options.extensions === true){
      return formats.map(format => `.${format.extension}`).join(', ');
    }
    return formats.map(format => format.label).join(', ');
  };

  tableImport.getImportTooltip = function getImportTooltip(groupOrKeys = 'table'){
    const labels = tableImport.getFormatDefinitions(groupOrKeys).map(format => format.label);
    if(!labels.length){
      return 'Import data';
    }
    if(labels.length === 1){
      return `Import ${labels[0]} files`;
    }
    return `Import ${labels.slice(0, -1).join(', ')}, or ${labels[labels.length - 1]} files`;
  };

  tableImport.supportsExtension = function supportsExtension(extension, groupOrKeys = 'table'){
    return resolveFormatKeys(groupOrKeys).includes(normalizeFormatKey(extension));
  };

  tableImport.getDispatchKind = function getDispatchKind(extension){
    return IMPORT_FORMAT_DEFINITIONS[normalizeFormatKey(extension)]?.dispatch || null;
  };

  tableImport.applyFormatMetadata = function applyFormatMetadata(root = global.document){
    if(!root || typeof root.querySelectorAll !== 'function'){
      return 0;
    }
    let updated = 0;
    root.querySelectorAll('[data-file-formats]').forEach(input => {
      const accept = tableImport.getAcceptAttribute(input.dataset.fileFormats || 'table');
      if(accept && input.getAttribute('accept') !== accept){
        input.setAttribute('accept', accept);
      }
      updated += 1;
    });
    root.querySelectorAll('[data-file-formats-label]').forEach(label => {
      label.textContent = tableImport.getFormatLabel(label.dataset.fileFormatsLabel || 'table', { extensions: true });
      updated += 1;
    });
    return updated;
  };

  let xlsxLoaderPromise = null;
  let zipLoaderPromise = null;
  const DEFAULT_SNAPSHOT_CELL_THRESHOLD = 12000;
  tableImport.snapshotCellThreshold = DEFAULT_SNAPSHOT_CELL_THRESHOLD;

  function isDebugEnabled(){
    try{
      return typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled();
    }catch(err){
      return false;
    }
  }

  function tableImportDebug(message, payload){
    if(!isDebugEnabled()){
      return;
    }
    if(typeof payload === 'undefined'){
      console.debug(message);
    }else{
      console.debug(message, payload);
    }
  }

  function debugLog(step, detail, debugLabel){
    const payload = Object.assign({ debugLabel: debugLabel || 'tableImport' }, detail || {});
    tableImportDebug(`Debug: tableImport.${step}`, payload); // Debug: table import trace
  }

  const debugNow = () => (global.performance && typeof global.performance.now === 'function')
    ? global.performance.now()
    : Date.now();
  const debugElapsed = startedAt => Number(Math.max(0, debugNow() - startedAt).toFixed(3));

  function getImportFileBaseName(fileName){
    const raw = String(fileName || '').split(/[\\/]/).pop().trim();
    if(!raw){
      return '';
    }
    const withoutExtension = raw.replace(/\.[^.]*$/, '').trim();
    return withoutExtension || raw;
  }

  function renameActiveTabForImport(file, result, options = {}){
    if(!result || options.renameTab === false){
      return;
    }
    // Multiple Prism graphs can share one source table. Name their independent
    // workspaces after the native graphs, rather than giving each the source
    // filename and an opaque numeric suffix.
    const graphViews = (result?.prismImportViews || []).filter(view => view.graphId);
    const sourceOnly = options.prismTableOnly === true || result.prismMeta?.nativeGraphImported === false;
    const selectedGraphView = sourceOnly ? null : (result.prismGraphId
      ? graphViews.find(view => String(view.graphId) === String(result.prismGraphId))
      : (graphViews.length === 1 ? graphViews[0] : null));
    const nativeGraphTitle = normalizePrismString(selectedGraphView?.title || '');
    const importedTableTitle = Number(result?.prismTableCount || 0) > 1
      ? normalizePrismString(result?.prismTableTitle || '') : '';
    const sourceOnlyTitle = sourceOnly && graphViews.length
      ? `${normalizePrismString(result.prismTableTitle || '') || getImportFileBaseName(file?.name || '')} (data only)` : '';
    const nextTitleBase = sourceOnlyTitle || nativeGraphTitle || importedTableTitle
      || getImportFileBaseName(file?.name || '');
    if(!nextTitleBase){
      return;
    }
    const tabsApi = global.Main?.tabs || null;
    const session = global.Main?.session || null;
    const ownerTabId = String(
      options.importOwnerTabId
      || options.hot?.__workspaceTabId
      || options.hot?.__graphitixTabId
      || ''
    ).trim();
    const tabs = Array.isArray(session?.workspaceState?.tabs) ? session.workspaceState.tabs : [];
    const ownerTab = ownerTabId
      ? tabs.find(tab => String(tab?.id || '') === ownerTabId) || null
      : (session?.getActiveTab?.() || tabsApi?.getActiveTab?.() || null);
    if(!ownerTab || ownerTab.isWelcome || !ownerTab.id){
      return;
    }
    try{
      if(typeof tabsApi?.commitTabRename === 'function'){
        tabsApi.commitTabRename(ownerTab.id, nextTitleBase, { reason: 'table-import-file-name' });
      }else{
        const previousTitle = ownerTab.title || '';
        const nextTitle = typeof session?.generateUniqueTabTitle === 'function'
          ? session.generateUniqueTabTitle(nextTitleBase, { excludeTabId: ownerTab.id })
          : nextTitleBase;
        ownerTab.title = nextTitle;
        if(typeof tabsApi?.renderTabs === 'function'){
          tabsApi.renderTabs();
        }
        if(nextTitle !== previousTitle && typeof session?.markSessionDirty === 'function'){
          session.markSessionDirty('tab-title-updated-from-import', {
            tabId: ownerTab.id,
            previousTitle,
            nextTitle,
            origin: 'user',
            fileName: file?.name || ''
          });
        }
      }
      debugLog('openFile.tabRenamed', { tabId: ownerTab.id, title: nextTitleBase, fileName: file?.name || '' }, options.debugLabel || 'tableImport');
    }catch(err){
      debugLog('openFile.tabRenameError', { message: err?.message || String(err), fileName: file?.name || '' }, options.debugLabel || 'tableImport');
    }
  }

  function filterRows(rows){
    return (rows || []).filter(row => Array.isArray(row) && row.some(cell => String(cell ?? '').trim() !== ''));
  }

  function readBooleanOption(value, fallback){
    if(value === true || value === false){
      return value;
    }
    if(value == null || value === ''){
      return fallback;
    }
    return String(value).toLowerCase() !== 'false';
  }

  function shouldUseFirstRowAsTitles(inputEl, options){
    return readBooleanOption(
      options.firstRowIsTitles,
      readBooleanOption(inputEl?.dataset?.firstRowIsTitles, true)
    );
  }

  function prependSyntheticTitleRow(rows){
    const filtered = filterRows(rows);
    const colCount = filtered.reduce((max, row) => Math.max(max, Array.isArray(row) ? row.length : 0), 0);
    if(!colCount){
      return filtered;
    }
    return [Array.from({ length: colCount }, (_, idx) => `Column ${idx + 1}`), ...filtered];
  }

  function isPrismBlankCell(value){
    return String(value ?? '').trim() === '';
  }

  function detectDelimiter(text, fallback){
    if(typeof text !== 'string' || !text){
      return fallback || ',';
    }
    if(text.includes('\t')){
      return '\t';
    }
    const commaCount = (text.match(/,/g) || []).length;
    const semicolonCount = (text.match(/;/g) || []).length;
    if(commaCount === 0 && semicolonCount === 0){
      return fallback || ',';
    }
    if(commaCount >= semicolonCount && commaCount > 0){
      return ',';
    }
    if(semicolonCount > 0){
      return ';';
    }
    return fallback || ',';
  }

  function parseDelimitedText(text, delimiter, options = {}){
    if(typeof text !== 'string') return [];
    const sep = delimiter || ',';
    const quote = options.quoteChar === 'none' ? '' : '"';
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    for(let i = 0; i < text.length; i += 1){
      const ch = text[i];
      if(quoted){
        if(ch === quote){
          if(text[i + 1] === quote){
            cell += quote;
            i += 1;
          }else{
            quoted = false;
          }
        }else{
          cell += ch;
        }
      }else if(quote && ch === quote && cell === ''){
        quoted = true;
      }else if(ch === sep){
        row.push(cell);
        cell = '';
      }else if(ch === '\n' || ch === '\r'){
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
        if(ch === '\r' && text[i + 1] === '\n') i += 1;
      }else{
        cell += ch;
      }
    }
    if(cell !== '' || row.length || text.endsWith(sep)){
      row.push(cell);
      rows.push(row);
    }
    return rows;
  }

  function getFileExtension(file){
    return String(file?.name || '').split('.').pop().toLowerCase();
  }

  function readDatasetOption(inputEl, name, fallback){
    const value = inputEl?.dataset?.[name];
    return value == null || value === '' ? fallback : value;
  }

  function normalizeDelimiterChoice(value, fallback){
    const raw = value == null ? '' : String(value);
    const key = raw.toLowerCase();
    if(key === 'tab' || raw === '\\t' || raw === '\t') return '\t';
    if(key === 'comma' || raw === ',') return ',';
    if(key === 'semicolon' || raw === ';') return ';';
    if(key === 'space' || raw === ' ') return ' ';
    return fallback || ',';
  }

  function getTextDelimiter(ext, text, inputEl, options = {}){
    const defaultDelimiter = ext === 'tsv' ? '\t' : ext === 'csv' ? ',' : detectDelimiter(text, options.delimiter);
    const choice = options.delimiter ?? readDatasetOption(inputEl, 'importDelimiter', '');
    if(!choice){
      return defaultDelimiter;
    }
    if(String(choice).toLowerCase() === 'auto'){
      return detectDelimiter(text, defaultDelimiter);
    }
    return normalizeDelimiterChoice(choice, defaultDelimiter);
  }

  function getSourceStartIndex(inputEl, options = {}){
    const raw = options.sourceStartRow ?? readDatasetOption(inputEl, 'sourceStartRow', 1);
    const row = Number.parseInt(raw, 10);
    return Number.isFinite(row) && row > 1 ? row - 1 : 0;
  }

  function getSourceStartColumnIndex(inputEl, options = {}){
    const raw = options.sourceStartColumn ?? readDatasetOption(inputEl, 'sourceStartColumn', 1);
    const column = Number.parseInt(raw, 10);
    return Number.isFinite(column) && column > 1 ? column - 1 : 0;
  }

  function shouldTransposeData(inputEl, options = {}){
    return readBooleanOption(
      options.transposeData,
      readBooleanOption(inputEl?.dataset?.transposeData, false)
    );
  }

  function shouldTrimCells(inputEl, options = {}){
    return readBooleanOption(options.trimCells, readBooleanOption(inputEl?.dataset?.trimCells, false));
  }

  function getSelectedSheetName(inputEl, options = {}){
    return String((options.sheetName ?? readDatasetOption(inputEl, 'sheetName', '')) || '');
  }

  function trimRows(rows){
    return (rows || []).map(row => Array.isArray(row)
      ? row.map(cell => typeof cell === 'string' ? cell.trim() : cell)
      : row);
  }

  function transposeRows(rows){
    const safeRows = Array.isArray(rows) ? rows.filter(Array.isArray) : [];
    const columnCount = safeRows.reduce((max, row) => Math.max(max, row.length), 0);
    if(!safeRows.length || !columnCount){
      return [];
    }
    return Array.from({ length: columnCount }, (_, columnIndex) =>
      safeRows.map(row => row[columnIndex] == null ? '' : row[columnIndex])
    );
  }

  function prepareImportedRows(rows, inputEl, options = {}){
    const sourceStartRow = getSourceStartIndex(inputEl, options);
    const sourceStartColumn = getSourceStartColumnIndex(inputEl, options);
    const sliced = (rows || [])
      .slice(sourceStartRow)
      .map(row => Array.isArray(row) ? row.slice(sourceStartColumn) : []);
    const normalized = shouldTrimCells(inputEl, options) ? trimRows(sliced) : sliced;
    const oriented = shouldTransposeData(inputEl, options) ? transposeRows(normalized) : normalized;
    const filtered = filterRows(oriented);
    const firstRowIsTitles = shouldUseFirstRowAsTitles(inputEl, options);
    if(options.targetFirstRowIsHeader === false){
      return firstRowIsTitles ? filtered.slice(1) : filtered;
    }
    return firstRowIsTitles ? filtered : prependSyntheticTitleRow(filtered);
  }

  async function readTabularFileRows(file, inputEl, options = {}){
    const ext = getFileExtension(file);
    if(['csv','tsv','txt'].includes(ext)){
      const text = await readFileAsText(file);
      const delimiter = getTextDelimiter(ext, text, inputEl, options);
      return { ext, delimiter, rows: parseDelimitedText(text, delimiter) };
    }
    if(['xls','xlsx','ods'].includes(ext)){
      const buffer = await readFileAsArrayBuffer(file);
      const XLSX = await ensureXLSX();
      const workbook = XLSX.read(new Uint8Array(buffer), { type: 'array' });
      const sheetNames = Array.isArray(workbook.SheetNames) ? workbook.SheetNames : [];
      const requested = getSelectedSheetName(inputEl, options);
      const sheetName = sheetNames.includes(requested) ? requested : (sheetNames[0] || '');
      const sheet = sheetName ? workbook.Sheets[sheetName] : null;
      return { ext, delimiter: ',', sheetName, sheetNames, rows: sheet ? XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' }) : [] };
    }
    return null;
  }

  tableImport.previewFile = async function previewFile(file, options = {}){
    const parsed = await readTabularFileRows(file, null, options);
    if(!parsed){
      return null;
    }
    const rows = prepareImportedRows(parsed.rows, null, options);
    return Object.assign({}, parsed, { rows: rows.slice(0, options.limit || 20), totalRows: rows.length });
  };

  const COMPONENT_IMPORT_LAYOUTS = Object.freeze({
    box: 'Use one column per group (column title followed by numeric values).',
    scatter: 'Use a label column if needed, followed by at least two numeric variables (X and Y).',
    line: 'Use the first column for X/time and one or more following columns for numeric Y series.',
    hist: 'Use one or more numeric columns, with an optional title row.',
    heatmap: 'Use row labels in the first column, column labels in the first row, and a numeric matrix inside.',
    pca: 'Use samples/variables in a rectangular numeric matrix; one label column is allowed.',
    pie: 'Use categories in the first column and numeric counts/proportions in following columns.',
    roc: 'Use a binary class-label column first, followed by one or more numeric score columns.',
    survival: 'Use columns in this order: Group, Time, Event (1/0), optional Entry Time, then optional covariates.',
    surface: 'Use three numeric columns in this order: X, Y, Z.'
  });

  function isBlankImportCell(value){
    return value == null || String(value).trim() === '';
  }

  function isFiniteImportNumber(value){
    if(typeof value === 'number') return Number.isFinite(value);
    if(typeof value !== 'string') return false;
    const trimmed = value.trim();
    const parser = Shared.dataTransforms?.toFiniteNumber;
    const numeric = typeof parser === 'function' ? parser(trimmed) : Number(trimmed);
    return trimmed !== '' && Number.isFinite(numeric);
  }

  function columnValues(rows, columnIndex, startRow = 1){
    const values = [];
    for(let rowIndex = startRow; rowIndex < rows.length; rowIndex += 1){
      const value = rows[rowIndex]?.[columnIndex];
      if(!isBlankImportCell(value)) values.push(value);
    }
    return values;
  }

  function numericFraction(values){
    if(!values.length) return 0;
    return values.filter(isFiniteImportNumber).length / values.length;
  }

  function buildLayoutAssessment(rows, component, options = {}){
    const type = String(component || '').toLowerCase();
    const safeRows = filterRows(Array.isArray(rows) ? rows : []);
    const expected = COMPONENT_IMPORT_LAYOUTS[type] || 'Use a rectangular table matching the selected graph type.';
    if(!safeRows.length){
      return { status: 'warning', title: 'No importable data detected', message: expected, expected };
    }
    const columnCount = safeRows.reduce((max, row) => Math.max(max, row.length), 0);
    if(!columnCount){
      return { status: 'warning', title: 'No importable columns detected', message: expected, expected };
    }
    const dataStartRow = options.targetFirstRowIsHeader === false ? 0 : 1;
    const issues = [];
    const requireColumns = count => {
      if(columnCount < count) issues.push(`This graph type needs at least ${count} columns after the selected start position.`);
    };
    const requireNumericColumn = (index, label, threshold = 0.8) => {
      const values = columnValues(safeRows, index, dataStartRow);
      if(values.length && numericFraction(values) < threshold){
        issues.push(`${label} should contain numeric values.`);
      }
    };

    if(type === 'box' || type === 'hist'){
      const numericColumns = Array.from({ length: columnCount }, (_, index) => numericFraction(columnValues(safeRows, index, dataStartRow)));
      if(!numericColumns.some(fraction => fraction >= 0.8)){
        issues.push('No predominantly numeric data column was detected.');
      }
    }else if(type === 'scatter'){
      requireColumns(2);
      const numericColumns = Array.from({ length: columnCount }, (_, index) => numericFraction(columnValues(safeRows, index, dataStartRow)));
      if(numericColumns.filter(fraction => fraction >= 0.8).length < 2){
        issues.push('At least two predominantly numeric variable columns are expected for X and Y.');
      }
    }else if(type === 'line'){
      requireColumns(2);
      requireNumericColumn(0, 'The first (X/time) column');
      const yFractions = Array.from({ length: Math.max(0, columnCount - 1) }, (_, offset) => numericFraction(columnValues(safeRows, offset + 1, dataStartRow)));
      if(!yFractions.some(fraction => fraction >= 0.8)) issues.push('At least one numeric Y-series column is expected after the X/time column.');
    }else if(type === 'heatmap'){
      requireColumns(2);
      if(safeRows.length - dataStartRow < 2) issues.push('A heatmap normally needs at least two data rows.');
      const interior = [];
      for(let r = dataStartRow; r < safeRows.length; r += 1){
        for(let c = 1; c < columnCount; c += 1){
          const value = safeRows[r]?.[c];
          if(!isBlankImportCell(value)) interior.push(value);
        }
      }
      if(interior.length && numericFraction(interior) < 0.8) issues.push('Most cells inside the heatmap matrix should be numeric.');
    }else if(type === 'pca'){
      requireColumns(3);
      const numeric = [];
      for(let r = dataStartRow; r < safeRows.length; r += 1){
        for(let c = 0; c < columnCount; c += 1){
          const value = safeRows[r]?.[c];
          if(!isBlankImportCell(value)) numeric.push(value);
        }
      }
      if(numeric.length && numericFraction(numeric) < 0.6) issues.push('PCA input should be predominantly numeric after optional sample/variable labels.');
    }else if(type === 'pie'){
      requireColumns(2);
      requireNumericColumn(1, 'The second (count/proportion) column', 0.7);
    }else if(type === 'roc'){
      requireColumns(2);
      const labels = columnValues(safeRows, 0, dataStartRow).map(value => String(value).trim()).filter(Boolean);
      const classes = new Set(labels);
      if(labels.length && classes.size !== 2){
        issues.push(`The first column should contain exactly two outcome classes; ${classes.size || 'none'} were detected.`);
      }
      const scoreFractions = Array.from({ length: Math.max(0, columnCount - 1) }, (_, offset) => numericFraction(columnValues(safeRows, offset + 1, dataStartRow)));
      if(!scoreFractions.some(fraction => fraction >= 0.8)) issues.push('At least one numeric score column is expected after the class labels.');
    }else if(type === 'survival'){
      requireColumns(3);
      requireNumericColumn(1, 'Time', 0.8);
      const events = columnValues(safeRows, 2, dataStartRow).map(value => String(value).trim().toLowerCase());
      if(events.length && events.some(value => !['0', '1', 'true', 'false'].includes(value))){
        issues.push('Event should use 1/0 (event/censored).');
      }
    }else if(type === 'surface'){
      requireColumns(3);
      requireNumericColumn(0, 'X');
      requireNumericColumn(1, 'Y');
      requireNumericColumn(2, 'Z');
    }

    return issues.length
      ? { status: 'warning', title: 'Check data layout', message: `${issues.join(' ')} Expected: ${expected}`, expected, issues }
      : { status: 'ok', title: 'Data layout looks compatible', message: expected, expected, issues: [] };
  }

  tableImport.assessComponentLayout = buildLayoutAssessment;
  tableImport.prepareImportedRows = prepareImportedRows;

  function normalizeDecimalSeparators(rows, delimiter){
    if(!Array.isArray(rows)){
      return rows;
    }
    if(delimiter !== '\t' && delimiter !== ';'){
      return rows;
    }
    const regex = /^(\s*-?\d+),(\d+(?:[eE][+-]?\d+)?\s*)$/;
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
        }
      }
    }
    return rows;
  }

  tableImport.normalizeDecimalSeparators = normalizeDecimalSeparators;

  function looksLikeHtmlClipboard(text){
    return /^\s*<(?:!doctype\s+html|html|head|body|meta|table|tr|td|th)\b/i.test(String(text || ''));
  }

  function htmlClipboardToTsv(html){
    const raw = String(html || '');
    if(!raw.trim()){
      return '';
    }
    const doc = global.document || null;
    if(!doc || typeof doc.createElement !== 'function'){
      return raw;
    }
    const container = doc.createElement('div');
    container.innerHTML = raw;
    const table = container.querySelector?.('table') || null;
    if(table){
      const rows = Array.from(table.querySelectorAll('tr')).map(tr => {
        return Array.from(tr.querySelectorAll('th,td')).map(cell => {
          return String(cell.textContent || '')
            .replace(/\u00a0/g, ' ')
            .replace(/\r?\n+/g, ' ')
            .trim();
        });
      }).filter(row => row.length && row.some(cell => cell !== ''));
      if(rows.length){
        return rows.map(row => row.join('\t')).join('\n');
      }
    }
    return String(container.innerText || container.textContent || '')
      .replace(/\u00a0/g, ' ')
      .replace(/\r\n/g, '\n')
      .trim();
  }

  function isHtmlTableClipboard(text){
    return /<table\b/i.test(String(text || ''));
  }

  function chooseClipboardPayloadByType(entries){
    const list = Array.isArray(entries) ? entries.filter(entry => entry && entry.text) : [];
    if(!list.length){
      return null;
    }
    const plain = list.find(entry => /^(text\/plain|text|text\/unicode)$/i.test(entry.type || ''));
    const html = list.find(entry => /^text\/html$/i.test(entry.type || '') || looksLikeHtmlClipboard(entry.text));
    // Spreadsheet applications expose both representations. For a real
    // tabular clipboard the plain TSV is already the lossless, parse-ready
    // representation; parsing the parallel HTML table would only build a
    // second full DOM tree before the paste can start. Keep the HTML fallback
    // for ambiguous comma-separated clipboard text, where it preserves the
    // distinction between one cell containing a comma and two CSV columns.
    if(plain && /\t/.test(String(plain.text || '')) && !looksLikeHtmlClipboard(plain.text)){
      return { text: plain.text, delimiter: null, source: 'plain-text' };
    }
    if(html && isHtmlTableClipboard(html.text)){
      return {
        text: htmlClipboardToTsv(html.text),
        delimiter: '\t',
        source: 'html-table'
      };
    }
    if(plain && !looksLikeHtmlClipboard(plain.text)){
      return { text: plain.text, delimiter: null, source: 'plain-text' };
    }
    if(html){
      return { text: htmlClipboardToTsv(html.text), delimiter: null, source: 'html' };
    }
    const fallback = list[0];
    return { text: fallback.text, delimiter: null, source: fallback.type || 'unknown' };
  }

  async function getClipboardPayloadFromEvent(event){
    if(!event){
      return null;
    }
    try{
      const cd = event.clipboardData || event.originalEvent?.clipboardData || null;
      if(cd){
        // Clipboard formats are only guaranteed while the paste event is active.
        // Snapshot getData values and start every item read before the first await.
        const tryTypes = ['text/plain','text','Text','text/unicode','text/html'];
        const dataEntries = [];
        for(const type of tryTypes){
          try{
            const text = cd.getData(type);
            if(text){
              if(/^(text\/plain|text|text\/unicode)$/i.test(type)
                && /\t/.test(String(text))
                && !looksLikeHtmlClipboard(text)){
                return { text, delimiter: null, source: 'plain-text' };
              }
              dataEntries.push({ type, text });
            }
          }catch(e){/* ignore */}
        }
        const directPayload = chooseClipboardPayloadByType(dataEntries);
        let hasHtmlItem = false;
        if(cd.items && cd.items.length){
          for(let i = 0; i < cd.items.length; i++){
            if(/^text\/html$/i.test(cd.items[i]?.type || '')){
              hasHtmlItem = true;
              break;
            }
          }
        }
        // Plain clipboard text is already valid while the paste event is active.
        // Do not wait for asynchronous DataTransferItem callbacks unless an HTML
        // item still needs to be inspected for spreadsheet structure.
        if(directPayload && (!hasHtmlItem || dataEntries.some(entry => /^text\/html$/i.test(entry.type || '')))){
          return directPayload;
        }
        const itemReads = [];
        if(cd.items && cd.items.length){
          for(let i = 0; i < cd.items.length; i++){
            const item = cd.items[i];
            try{
              if(item && item.kind === 'string' && typeof item.getAsString === 'function'){
                const type = item.type || '';
                itemReads.push(new Promise(resolve => {
                  item.getAsString(text => {
                    resolve(text ? { type, text } : null);
                  });
                }));
              }
              if(item && item.kind === 'file' && typeof item.getAsFile === 'function'){
                const file = item.getAsFile();
                if(file){
                  itemReads.push(readFileAsText(file).then(text => text ? { type: file.type || 'file', text } : null));
                }
              }
            }catch(e){/* ignore individual item errors */}
          }
        }
        const itemEntries = itemReads.length
          ? (await Promise.all(itemReads.map(read => read.catch(() => null)))).filter(Boolean)
          : [];
        const chosen = chooseClipboardPayloadByType(itemEntries.concat(dataEntries));
        if(chosen) return chosen;
      }
    }catch(e){/* ignore */}
    // IE/old fallback
    try{
      if(global.window && typeof global.window.clipboardData === 'object' && typeof global.window.clipboardData.getData === 'function'){
        const v = global.window.clipboardData.getData('Text');
        if(v) return { text: v, delimiter: null, source: 'plain-text' };
      }
    }catch(e){/* ignore */}
    // Clipboard API: try read() to obtain ClipboardItems, then readText()
    try{
      const nav = global.navigator?.clipboard;
      if(nav){
        if(typeof nav.read === 'function'){
          const items = await nav.read();
          const itemEntries = [];
          for(const clipboardItem of items){
            for(const type of clipboardItem.types || []){
              try{
                if(type && type.startsWith('text')){
                  const blob = await clipboardItem.getType(type);
                  const s = await blob.text();
                  if(s) itemEntries.push({ type, text: s });
                }
              }catch(e){/* ignore per-type errors */}
            }
          }
          const chosen = chooseClipboardPayloadByType(itemEntries);
          if(chosen) return chosen;
        }
        if(typeof nav.readText === 'function'){
          const v = await nav.readText();
          if(v) return { text: v, delimiter: null, source: 'plain-text' };
        }
      }
    }catch(e){/* ignore */}
    return null;
  }

  async function getClipboardTextFromEvent(event){
    const payload = await getClipboardPayloadFromEvent(event);
    return payload?.text || '';
  }

  tableImport.getClipboardPayloadFromEvent = getClipboardPayloadFromEvent;
  tableImport.getClipboardTextFromEvent = getClipboardTextFromEvent;

  function readFileAsText(file){
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = ev => resolve(ev.target?.result || '');
      reader.onerror = err => reject(err);
      reader.readAsText(file);
    });
  }

  function readFileAsArrayBuffer(file){
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = ev => resolve(ev.target?.result || new ArrayBuffer(0));
      reader.onerror = err => reject(err);
      reader.readAsArrayBuffer(file);
    });
  }

  async function ensureXLSX(){
    if(global.XLSX){
      debugLog('xlsx.cacheHit', {}, 'xlsx'); // Debug: reuse existing XLSX
      return global.XLSX;
    }
    if(typeof Shared.lazyXlsx === 'function'){
      if(!xlsxLoaderPromise){
        debugLog('xlsx.lazyRequest', {}, 'xlsx'); // Debug: delegate to Shared.lazyXlsx
        xlsxLoaderPromise = Shared.lazyXlsx().then(lib => {
          debugLog('xlsx.loaded', { via: 'shared' }, 'xlsx');
          return lib;
        }).catch(err => {
          debugLog('xlsx.loadError', { message: err?.message || 'failed', via: 'shared' }, 'xlsx');
          xlsxLoaderPromise = null;
          throw err;
        });
      }
      return xlsxLoaderPromise;
    }
    if(xlsxLoaderPromise){
      return xlsxLoaderPromise;
    }
    if(!global.document){
      throw new Error('Document unavailable for XLSX loading');
    }
    xlsxLoaderPromise = new Promise((resolve, reject) => {
      const script = global.document.createElement('script');
      script.src = 'libs/xlsx.full.min.js';
      script.onload = () => {
        debugLog('xlsx.loaded', { via: 'fallback' }, 'xlsx');
        resolve(global.XLSX);
      };
      script.onerror = err => {
        debugLog('xlsx.loadError', { message: err?.message || 'failed', via: 'fallback' }, 'xlsx');
        reject(new Error('Failed to load XLSX script'));
      };
      global.document.head.appendChild(script);
    });
    return xlsxLoaderPromise;
  }

  async function ensureZip(){
    if(global.JSZip){
      return global.JSZip;
    }
    if(typeof Shared.lazyZip === 'function'){
      if(!zipLoaderPromise){
        zipLoaderPromise = Shared.lazyZip().catch(err => {
          zipLoaderPromise = null;
          throw err;
        });
      }
      return zipLoaderPromise;
    }
    if(zipLoaderPromise){
      return zipLoaderPromise;
    }
    if(!global.document){
      throw new Error('Document unavailable for ZIP loading');
    }
    zipLoaderPromise = new Promise((resolve, reject) => {
      const script = global.document.createElement('script');
      script.src = 'libs/jszip.min.js';
      script.onload = () => resolve(global.JSZip);
      script.onerror = () => reject(new Error('Failed to load ZIP script'));
      global.document.head.appendChild(script);
    });
    return zipLoaderPromise;
  }

  function prismDebug(message, payload){
    if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
      tableImportDebug('Debug: tableImport.prism ' + message, payload || {});
    }
  }

  function extractPrismText(value, depth = 0){
    if(typeof value === 'string'){
      return value;
    }
    if(typeof value === 'number' || typeof value === 'boolean'){
      return String(value);
    }
    if(!value || typeof value !== 'object' || depth > 4){
      return '';
    }
    if(Array.isArray(value)){
      for(const item of value){
        const found = extractPrismText(item, depth + 1);
        if(found){
          return found;
        }
      }
      return '';
    }
    const directKeys = ['string', 'text', 'value', 'title', 'label'];
    for(const key of directKeys){
      if(Object.prototype.hasOwnProperty.call(value, key)){
        const found = extractPrismText(value[key], depth + 1);
        if(found){
          return found;
        }
      }
    }
    for(const key of Object.keys(value)){
      const found = extractPrismText(value[key], depth + 1);
      if(found){
        return found;
      }
    }
    return '';
  }

  async function readZipText(zip, path){
    const entry = zip?.file ? zip.file(path) : null;
    if(!entry){
      return null;
    }
    return entry.async('string');
  }

  async function readZipBuffer(zip, path){
    const entry = zip?.file ? zip.file(path) : null;
    if(!entry){
      return null;
    }
    const readLimited = Shared.graphArchive?.readZipEntryLimitedBytes;
    if(typeof readLimited !== 'function'){
      throw new Error('Bounded ZIP entry reading is unavailable.');
    }
    return readLimited(entry, PRISM_GRAPH_MAX_DECOMPRESSED_BYTES);
  }

  function normalizePrismString(value) { return prismSourceModel.normalizeDisplayText(value); }

  // PCFFGRA4 graph settings are read from typed records, never from arbitrary
  // printable byte runs. A corrupted/unknown graph must not prevent its data
  // tables from being imported.
  async function inflatePrismBinary(bytes, maximum){
    if (!Shared.lazyPako && typeof require === 'function') require('./loaders.js');
    const pako = await Shared.lazyPako();
    if(typeof pako?.Inflate !== 'function'){
      throw new Error('Prism binary requires the pako streaming inflater');
    }
    const inflater = new pako.Inflate({ chunkSize: 65536 });
    const chunks = [];
    let bytesWritten = 0;
    inflater.onData = chunk => {
      bytesWritten += chunk.length;
      if(bytesWritten > maximum){
        throw new Error('Prism binary exceeds the declared decompressed size');
      }
      chunks.push(chunk.slice());
    };
    inflater.push(bytes, true);
    if(inflater.err || !inflater.ended){
      throw new Error(inflater.msg || 'Invalid Prism compressed binary');
    }
    const result = new Uint8Array(bytesWritten);
    let position = 0;
    for(const chunk of chunks){
      result.set(chunk, position);
      position += chunk.length;
    }
    return result;
  }

  async function inspectPrismGraphBinary(bytes, tables = [], fonts = null){
    if(!prismBinary || !bytes){
      return null;
    }
    try{
      return await prismBinary.inspect(bytes, inflatePrismBinary, tables, fonts);
    }catch(err){
      prismDebug('binary.invalidOrUnsupported', { message: err?.message || String(err) });
      return null;
    }
  }

  async function inspectPrismGraphBinaries(bytes, fonts = null){
    if(!prismBinary || !bytes){
      return [];
    }
    try{
      if(typeof prismBinary.inspectAll === 'function'){
        return await prismBinary.inspectAll(bytes, inflatePrismBinary, fonts);
      }
      const info = await inspectPrismGraphBinary(bytes);
      return info ? [info] : [];
    }catch(err){
      prismDebug('binary.bundle.invalidOrUnsupported', { message: err?.message || String(err) });
      return [];
    }
  }

  async function inspectPzfxBinaryTemplates(projectNode){
    const templates = prismXmlDescendants(projectNode, 'Template');
    if(!templates.length){
      return [];
    }
    const graphInfos = [];
    let totalEncodedChars = 0;
    let totalExpandedBytes = 0;
    try{
      for(const [templateIndex, template] of templates.entries()){
        const encoded = String(template.textContent || '').replace(/\s+/g, '');
        if(!encoded){
          continue;
        }
        totalEncodedChars += encoded.length;
        if(encoded.length > 8 * 1024 * 1024
          || totalEncodedChars > 8 * 1024 * 1024
          || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)){
          throw new Error('Invalid or oversized PZFX graph template');
        }
        const decoded = global.atob(encoded);
        const compressed = new Uint8Array(decoded.length);
        for(let i = 0; i < decoded.length; i += 1){
          compressed[i] = decoded.charCodeAt(i);
        }
        const remainingBytes = PRISM_GRAPH_MAX_DECOMPRESSED_BYTES - totalExpandedBytes;
        if(remainingBytes <= 0){
          throw new Error('PZFX graph templates exceed the decompressed-size limit');
        }
        const raw = await inflatePrismBinary(compressed, remainingBytes);
        totalExpandedBytes += raw.length;
        const outer = prismBinary?.parseOuter(raw);
        if(!outer){
          throw new Error('Invalid PZFX graph template framing');
        }
        const legacyAnalyses = prismBinary.extractLegacyOneWayAnalyses(outer);
        const legacyLineage = prismBinary.extractLegacyAnalysisLineage(outer);
        const templateGraphs = await inspectPrismGraphBinaries(raw);
        const graphSections = prismBinary.extractTemplateGraphs(raw);
        if(templateGraphs.length !== graphSections.length) throw new Error('PZFX graph template sections do not match.');
        templateGraphs.forEach((info, graphIndex) => {
          // PZFX embeds graphs without a project-wide graph ID. This locator
          // is stable for the unchanged source bytes and records its origin;
          // it is not presented as a native Prism object ID.
          info.sourceLocator = `pzfx-template:${templateIndex}:graph:${graphIndex}`;
          info.legacyAnalyses = legacyAnalyses;
          Object.defineProperty(info, 'legacyLineage', { value: legacyLineage, enumerable: false });
          Object.defineProperty(info, 'sourceBytes', { value: graphSections[graphIndex].bytes, enumerable: false });
        });
        graphInfos.push(...templateGraphs);
      }
      return graphInfos;
    }catch(err){
      // A partial graph list could make a duplicate title look unique. Keep
      // all table data importable, but apply no graph metadata from a partial
      // project template set.
      prismDebug('pzfx.template.invalidOrUnsupported', { message: err?.message || String(err) });
      return [];
    }
  }

  function verifiedPrismGraphLabels(parsed){
    const labels = parsed?.displayLabels || parsed?.labels || {};
    const clean = value => String(value || '').trim();
    return {
      title: clean(labels.title),
      xLabel: clean(labels.xLabel),
      yLabel: clean(labels.yLabel)
    };
  }

  function prismInputDataSetId(value){
    if(typeof value === 'string' || typeof value === 'number') return String(value);
    if(value && typeof value === 'object'){
      const id = value.uid ?? value.id ?? value.dataSetId ?? value.datasetId
        ?? value.datasetUid;
      return id == null ? '' : String(id);
    }
    return '';
  }

  function prismSeriesRecordMap(info, records, graphSheet, dataSetIds, dataSetTitles, allowPositional = false){
    const inputs = prismSourceModel.resolveGraphRecordInputs(info, graphSheet);
    if(!inputs) return null;
    const graphIds = inputs.map(input => input.id);
    const graphTitles = inputs.map(input => input.title);
    if(!Array.isArray(records) || !records.length || !graphIds.length || records.length > graphIds.length
      || graphIds.some(id => typeof id !== 'string' || !id)){
      return null;
    }
    const hasValidIndices = records.every(record => Number.isInteger(record?.dataSetIndex)
      && record.dataSetIndex >= 0 && record.dataSetIndex < graphIds.length)
      && new Set(records.map(record => record.dataSetIndex)).size === records.length;
    if(!hasValidIndices){
      return null;
    }
    // Native record indices are graph-occurrence indices, not table columns.
    const recordsByGraphIndex = new Map(records.map(record => [record.dataSetIndex, record]));
    const sourceTitles = dataSetIds.map((_, index) => normalizePrismString(dataSetTitles[index] || ''));
    const sourceTitleCounts = new Map();
    sourceTitles.forEach(title => {
      if(title){ sourceTitleCounts.set(title, (sourceTitleCounts.get(title) || 0) + 1); }
    });
    const graphIndexesById = new Map();
    graphIds.forEach((id, index) => {
      if(!graphIndexesById.has(id)) graphIndexesById.set(id, []);
      graphIndexesById.get(id).push(index);
    });
    const consumedGraphIndexes = new Map();
    const graphIndexForSource = dataSetIds.map((id, sourceIndex) => {
      const directIndexes = graphIndexesById.get(id) || [];
      const occurrence = consumedGraphIndexes.get(id) || 0;
      if(occurrence < directIndexes.length){
        consumedGraphIndexes.set(id, occurrence + 1);
        return directIndexes[occurrence];
      }
      const title = sourceTitles[sourceIndex];
      if(!title || sourceTitleCounts.get(title) !== 1 || graphTitles.length !== graphIds.length){ return -1; }
      const matches = [];
      graphTitles.forEach((graphTitle, graphIndex) => {
        if(graphTitle === title){ matches.push(graphIndex); }
      });
      return matches.length === 1 ? matches[0] : -1;
    });
    if(allowPositional && graphIndexForSource.every(index => index < 0)
      && dataSetIds.length === graphIds.length
      && sourceTitles.every(Boolean)
      && new Set(sourceTitles).size === sourceTitles.length){
      graphIndexForSource.forEach((_, index) => { graphIndexForSource[index] = index; });
    }
    const graphUseCounts = new Map();
    graphIndexForSource.forEach(index => {
      if(index >= 0) graphUseCounts.set(index, (graphUseCounts.get(index) || 0) + 1);
    });
    const mapped = graphIndexForSource.map((graphIndex, sourceIndex) => ({ graphIndex, sourceIndex,
      record: recordsByGraphIndex.get(graphIndex) }))
      .filter(item => item.graphIndex >= 0 && graphUseCounts.get(item.graphIndex) === 1 && item.record)
      .sort((left, right) => left.sourceIndex - right.sourceIndex);
    if(!mapped.length) return null;
    return mapped.map(({ graphIndex, sourceIndex, record }) => ({
      record,
      sourceIndex,
      graphIndex,
      dataSetId: dataSetIds[sourceIndex],
      dataSetTitle: dataSetTitles[sourceIndex] || ''
    }));
  }

  // This builds only a source-observation projection. It does not authorize
  // the graph; callers must also resolve one supported recomputation plan.
  function projectPrismMixedXYSourceObservations(table, graph, sourceIndex, binaryInfo = null){
    const tableUid = String(table?.uid || '');
    const sourceIds = Array.isArray(table?.dataSets) ? table.dataSets.map(prismInputDataSetId) : [];
    const graphIds = Array.isArray(graph?.inputDataSets) ? graph.inputDataSets.map(prismInputDataSetId) : [];
    if(normalizePrismString(table?.format).toLowerCase() !== 'xy'
      || !tableUid || !sourceIds.length || sourceIds.some(id => !id)
      || new Set(sourceIds).size !== sourceIds.length || !graphIds.length
      || graphIds.some(id => !id)) return null;
    const lineage = prismSourceModel?.resolveGraphLineage?.(sourceIndex, graph?.id);
    const occurrences = prismSourceModel?.resolveGraphPlotOccurrences?.(sourceIndex, graph?.id, binaryInfo);
    if(lineage?.status !== 'mixed-source-derived'
      || lineage.sourceTableOwners?.length !== 1 || lineage.sourceTableOwners[0] !== tableUid
      || occurrences?.status !== 'complete'
      || lineage.inputs?.length !== graphIds.length
      || occurrences.occurrences?.length !== graphIds.length) return null;
    const inputsByIndex = new Map(lineage.inputs.map(input => [input.index, input]));
    const plotsByIndex = new Map(occurrences.occurrences.map(plot => [plot.dataSetIndex, plot]));
    if(inputsByIndex.size !== graphIds.length || plotsByIndex.size !== graphIds.length) return null;
    const sourcePlots = new Map();
    const ignoredGraphIndexes = [];
    const omittedPlotIds = [];
    const omittedAnalysisIds = new Set();
    for(let graphIndex = 0; graphIndex < graphIds.length; graphIndex += 1){
      const input = inputsByIndex.get(graphIndex);
      const plot = plotsByIndex.get(graphIndex);
      if(!input || !plot || input.datasetUid !== graphIds[graphIndex]
        || plot.status !== 'native-id-verified' || plot.datasetUid !== input.datasetUid
        || plot.role !== 'dataset' || !Number.isInteger(plot.plotObjectId)) return null;
      if(input.kind === 'source'){
        if(input.sourceTableUids?.length !== 1 || input.sourceTableUids[0] !== tableUid
          || !sourceIds.includes(input.datasetUid) || sourcePlots.has(input.datasetUid)) return null;
        sourcePlots.set(input.datasetUid, { graphIndex, plotObjectId: plot.plotObjectId });
        continue;
      }
      if(input.kind !== 'derived' || input.sourceTableUids?.length !== 1
        || input.sourceTableUids[0] !== tableUid || !input.sourceDatasetUids?.length
        || input.sourceDatasetUids.some(id => !sourceIds.includes(id))
        || input.analysisUids?.length !== 1 || !input.derivedTableUids?.length) return null;
      ignoredGraphIndexes.push(graphIndex);
      omittedPlotIds.push(String(plot.plotObjectId));
      input.analysisUids.forEach(id => omittedAnalysisIds.add(String(id)));
    }
    if(!ignoredGraphIndexes.length || omittedAnalysisIds.size !== 1
      || sourcePlots.size !== sourceIds.length
      || sourceIds.some(id => !sourcePlots.has(id))) return null;
    const sourceIndexes = sourceIds.map((_, index) => index);
    const graphIndexes = sourceIds.map(id => sourcePlots.get(id).graphIndex);
    const observedPlotIds = sourceIds.map(id => String(sourcePlots.get(id).plotObjectId));
    return {
      projection: { datasetIds: sourceIds.slice(), sourceIndexes, graphIndexes,
        ignoredGraphIndexes },
      sourcePlotIds: observedPlotIds,
      plan: {
        observedSourceDatasetIds: sourceIds.slice(),
        observedResultDatasetIds: sourceIds.slice(),
        observedPlotIds,
        omittedPlotIds,
        omittedAnalysisIds: [...omittedAnalysisIds],
        projectNativeFitColors: false
      },
      sourceTableOwners: [tableUid]
    };
  }

  function associatePrismArchiveGraph(table, tableTitle, tableSummaries, graphs, otherDataSetIds,
    dataSetTitles = [], requestedId = '', sourceIndex = null){
    const candidates = requestedId
      ? (Array.isArray(graphs) ? graphs.filter(graph => graph?.id === requestedId) : [])
      : (Array.isArray(graphs) ? graphs : []);
    const nativeCandidates = sourceIndex && prismSourceModel?.resolveGraphInputs
      ? candidates.map(graph => {
        const resolution = prismSourceModel.resolveGraphInputs(sourceIndex, graph?.id);
        const tableUid = String(table?.uid || '');
        if(resolution?.unknownInputIndexes?.length || !tableUid
          || !Array.isArray(graph?.inputDataSets) || !graph.inputDataSets.length) return null;
        if(normalizePrismString(table?.format).toLowerCase() === 'survival'
          && resolution.inputs.some(input => input.role === 'derived')){
          const survivalGraphPlan = prismAnalyses?.planNativeSurvivalGraph?.(sourceIndex, graph?.id, tableUid) || null;
          return survivalGraphPlan ? { graph, resolution, survivalGraphPlan } : null;
        }
        if(normalizePrismString(table?.format).toLowerCase() === 'column'
          && resolution.inputs.some(input => input.role === 'derived')){
          const rocGraphPlan = prismAnalyses?.planNativeRocGraph?.(sourceIndex, graph?.id, tableUid) || null;
          if(rocGraphPlan) return { graph, resolution, rocGraphPlan };
        }
        if(!resolution.sourceTableOwners.includes(tableUid)) return null;
        const tableInputIds = new Set([ ...(Array.isArray(table?.dataSets) ? table.dataSets : []),
          table?.xDataSet, table?.rowTitlesDataSet ].filter(Boolean).map(String));
        const foreignNativeInput = resolution.inputs.some(input => {
          if(!input.datasetUid || tableInputIds.has(String(input.datasetUid))) return false;
          const dataset = sourceIndex.datasetsByUid?.get(String(input.datasetUid));
          return (dataset?.owners || []).some(owner => !owner.derived
            && String(owner.tableUid) !== tableUid);
        });
        // Keep a verified graph with raw inputs from multiple tables in the
        // navigator as explicitly unsupported. It must not be mistaken for a
        // safe projection onto just one of those tables.
        if(resolution.status === 'multi-source' && foreignNativeInput){
          return { graph, resolution, lineageProjection: null };
        }
        if(resolution.inputs.some(input => input.role === 'derived')){
          const lineageProjection = projectPrismMixedXYSourceObservations(table, graph, sourceIndex);
          return lineageProjection ? { graph, resolution, lineageProjection } : null;
        }
        if(resolution.inputs.some(input => input.role !== 'source'
          || String(input.tableUid || '') !== tableUid)) return null;
        return { graph, resolution, lineageProjection: null };
      }).filter(Boolean) : [];
    const exactByDatasetIds = prismBinary?.selectGraphForTable(table, candidates, requestedId);
    const nativeCandidate = nativeCandidates.length === 1 ? nativeCandidates[0] : null;
    const exact = exactByDatasetIds || nativeCandidate?.graph || null;
    if(exact){
      if(sourceIndex?.graphsByUidOrLocator?.get(exact.id)?.inputConflict){
        return { graph: exact, inputConflict: true, reason: 'The native graph has conflicting dataset references.' };
      }
      const sourceIds = Array.isArray(table?.dataSets) ? table.dataSets : [];
      const sourceTitles = Array.isArray(dataSetTitles) ? dataSetTitles : [];
      const graphIds = Array.isArray(exact.inputDataSets) ? exact.inputDataSets : [];
      const graphTitles = Array.isArray(exact.inputDataSetTitles) ? exact.inputDataSetTitles : [];
      const tableType = normalizePrismString(table?.format || '').toLowerCase();
      const tableInputs = new Set([table?.xDataSet, table?.rowTitlesDataSet].filter(Boolean).map(String));
      const selectedNative = nativeCandidate?.graph === exact ? nativeCandidate : null;
      const sourceLineage = selectedNative?.lineageProjection || null;
      const survivalGraphPlan = selectedNative?.survivalGraphPlan || null;
      const rocGraphPlan = selectedNative?.rocGraphPlan || null;
      const projection = (rocGraphPlan ? {
        datasetIds: rocGraphPlan.sourceDatasetIds.slice(),
        sourceIndexes: rocGraphPlan.sourceDatasetIds.map(id => sourceIds.indexOf(id)),
        graphIndexes: [], ignoredGraphIndexes: []
      } : null) || sourceLineage?.projection || (survivalGraphPlan ? {
        datasetIds: survivalGraphPlan.sourceDatasetIds.slice(),
        sourceIndexes: survivalGraphPlan.sourceIndexes.slice(),
        graphIndexes: survivalGraphPlan.graphIndexes.slice(),
        ignoredGraphIndexes: []
      } : null) || resolvePrismGraphSourceProjection(
        graphIds, sourceIds, graphTitles, sourceTitles, '', tableType,
        { allowUnmappedGraphDataSets: tableType === 'xy' });
      const sourceResolution = sourceIndex && prismSourceModel?.resolveGraphInputs
        ? prismSourceModel.resolveGraphInputs(sourceIndex, exact.id) : null;
      const tableInputIds = new Set([ ...sourceIds, table?.xDataSet, table?.rowTitlesDataSet ]
        .filter(Boolean).map(String));
      const foreignNativeInput = sourceResolution?.inputs?.some(input => {
        if(!input.datasetUid || tableInputIds.has(String(input.datasetUid))) return false;
        const dataset = sourceIndex?.datasetsByUid?.get(String(input.datasetUid));
        return (dataset?.owners || []).some(owner => !owner.derived
          && String(owner.tableUid) !== String(table?.uid || ''));
      });
      const multiSource = sourceResolution?.status === 'multi-source' && foreignNativeInput === true;
      return { graph: exact,
        method: multiSource ? 'native-multi-source'
          : survivalGraphPlan ? 'verified-native-survival-recomputed'
            : rocGraphPlan ? 'verified-native-roc-recomputed'
            : sourceLineage ? 'native-source-lineage' : 'dataset-ids',
        reason: multiSource ? 'unsupported-multi-source-projection' : '', projection: multiSource ? null : projection,
        sourceResolution, multiSource,
        sourceLineagePlan: sourceLineage?.plan || null,
        nativeSurvivalGraphPlan: survivalGraphPlan,
        nativeRocGraphPlan: rocGraphPlan,
        sourcePlotIds: survivalGraphPlan?.plotIds || rocGraphPlan?.plotIds || sourceLineage?.sourcePlotIds || [],
        ignoredDerivedDataSetIds: (projection?.ignoredGraphIndexes || [])
          .map(index => graphIds[index]).filter(id => !tableInputs.has(id)) };
    }
    if(requestedId){
      return { graph: null, method: '', reason: 'requested-graph-does-not-match-source-datasets' };
    }
    if(nativeCandidates.length > 1){
      return { graph: null, method: '', reason: 'native-source-graph-match-is-ambiguous' };
    }
    const format = normalizePrismString(table?.format || '').toLowerCase();
    const sourceIds = Array.isArray(table?.dataSets) ? table.dataSets : [];
    if(format === 'survival' && sourceIndex && prismSourceModel?.resolveGraphLineage){
      const unplannedDerivedGraph = candidates.some(graph => {
        const lineage = prismSourceModel.resolveGraphLineage(sourceIndex, graph?.id);
        return lineage?.sourceTableOwners?.length === 1
          && lineage.sourceTableOwners[0] === String(table?.uid || '')
          && ['analysis-derived', 'mixed-source-derived'].includes(lineage.status);
      });
      if(unplannedDerivedGraph){
        return { graph: null, method: '', reason: 'native-survival-lineage-not-recomputable' };
      }
    }
    const rocTitle = normalizePrismString(tableTitle);
    const matchingRocGraphs = candidates.filter(graph => {
      const title = normalizePrismString(graph?.title);
      const match = /^ROC\s+curve\s*:\s*ROC\s+of\s+(.+)$/i.exec(title);
      return format === 'column' && !!match && normalizePrismString(match[1]) === rocTitle;
    });
    if(matchingRocGraphs.length === 1
      && (Array.isArray(tableSummaries) ? tableSummaries.filter(item => normalizePrismString(item?.title) === rocTitle).length === 1 : true)){
      const graph = matchingRocGraphs[0];
      return {
        graph,
        method: 'roc-analysis-title',
        reason: '',
        rocAnalysis: true,
        projection: {
          datasetIds: sourceIds.slice(),
          sourceIndexes: sourceIds.map((_, index) => index),
          graphIndexes: [],
          ignoredGraphIndexes: []
        },
        ignoredDerivedDataSetIds: []
      };
    }
    if(normalizePrismString(table?.format).toLowerCase() === 'survival'
      && tableSummaries?.length === 1 && graphs?.length === 1){
      return { graph: graphs[0], method: 'single-table-single-graph', reason: '' };
    }
    const title = normalizePrismString(tableTitle);
    const matchingTables = (Array.isArray(tableSummaries) ? tableSummaries : [])
      .filter(item => normalizePrismString(item?.title) === title);
    const matchingGraphs = candidates
      .filter(item => normalizePrismString(item?.title) === title);
    if(!title || matchingTables.length !== 1 || matchingGraphs.length !== 1){
      return { graph: null, method: '', reason: 'graph-and-table-title-match-is-not-unique' };
    }
    const graph = matchingGraphs[0];
    const graphIds = Array.isArray(graph?.inputDataSets) ? graph.inputDataSets : [];
    const sourceTitles = sourceIds.map((_, index) => normalizePrismString(dataSetTitles[index] || ''));
    const graphTitles = Array.isArray(graph?.inputDataSetTitles)
      ? graph.inputDataSetTitles.map(normalizePrismString) : [];
    const uniqueSourceTitles = sourceTitles.length > 0
      && sourceTitles.every(Boolean)
      && new Set(sourceTitles).size === sourceTitles.length;
    const titleCoverage = uniqueSourceTitles && graphTitles.length === graphIds.length
      && sourceTitles.every(sourceTitle => graphTitles.includes(sourceTitle))
      && graphTitles.every(graphTitle => sourceTitles.includes(graphTitle));
    const tableInputs = new Set([table?.xDataSet, table?.rowTitlesDataSet].filter(Boolean).map(String));
    const referencesOtherTable = graphIds.some(id => otherDataSetIds?.has(id));
    const hasUnmappedXYInputs = format === 'xy' && graphIds.some(id => !sourceIds.includes(id)
      && !otherDataSetIds?.has(id));
    const projection = resolvePrismGraphSourceProjection(graphIds, sourceIds, graphTitles, sourceTitles,
      '', format, { allowUnmappedGraphDataSets: hasUnmappedXYInputs && !referencesOtherTable });
    const survivalTitleMapping = format === 'survival' && titleCoverage
      && graphTitles.length === sourceTitles.length
      && new Set(graphTitles).size === graphTitles.length;
    const xyDerivedMapping = format === 'xy' && !!projection
      && (titleCoverage || projection.sourceIndexes.length < sourceIds.length || projection.ignoredGraphIndexes?.length > 0);
    if(!sourceIds.length || !graphIds.length || referencesOtherTable
      || !(survivalTitleMapping || xyDerivedMapping)){
      return { graph: null, method: '', reason: 'derived-series-do-not-map-uniquely-to-source-table' };
    }
    return { graph, method: 'unique-title-and-series-titles', reason: '', projection,
      ignoredDerivedDataSetIds: (projection.ignoredGraphIndexes || []).map(index => graphIds[index])
        .filter(id => !tableInputs.has(id)) };
  }

  function prismGraphUsesCompleteDataSetSet(graphDataSetIds, sourceDataSetIds, associationMethod = '', tableType = ''){
    const graphIds = Array.isArray(graphDataSetIds) ? graphDataSetIds : [];
    const sourceIds = Array.isArray(sourceDataSetIds) ? sourceDataSetIds : [];
    // These association modes prove that every displayed source series has a
    // unique counterpart even when Prism uses derived IDs or repeats source
    // titles for calculated overlays.
    if(['unique-title-and-series-titles', 'derived-survival-title'].includes(associationMethod)){
      return true;
    }
    if(associationMethod === 'single-table-single-graph' && tableType === 'survival'
      && graphIds.length === sourceIds.length){
      return true;
    }
    return sourceIds.length > 0 && graphIds.length === sourceIds.length
      && new Set(graphIds).size === sourceIds.length
      && sourceIds.every(id => graphIds.includes(id));
  }

  function isPrismArchiveRocGraph(graph, binaryInfo = null){
    const title = normalizePrismString(graph?.title || binaryInfo?.labels?.title);
    if(/^ROC\s+curve\s*:/i.test(title)) return true;
    const xLabel = normalizePrismString(binaryInfo?.labels?.xLabel);
    const yLabel = normalizePrismString(binaryInfo?.labels?.yLabel);
    return /specificity/i.test(xLabel) && /sensitivity/i.test(yLabel);
  }

  function resolvePrismGraphSourceProjection(graphDataSetIds, sourceDataSetIds,
    graphDataSetTitles = [], sourceDataSetTitles = [], associationMethod = '', tableType = '', options = {}){
    const graphIds = Array.isArray(graphDataSetIds) ? graphDataSetIds.map(String) : [];
    const sourceIds = Array.isArray(sourceDataSetIds) ? sourceDataSetIds.map(String) : [];
    if(!sourceIds.length || sourceIds.some(id => !id) || new Set(sourceIds).size !== sourceIds.length){
      return null;
    }
    const completeFallback = () => {
      const sourceCoveredByRepeatedGraph = graphIds.length >= sourceIds.length
        && graphIds.every(id => sourceIds.includes(id))
        && sourceIds.every(id => graphIds.includes(id));
      if(!prismGraphUsesCompleteDataSetSet(graphIds, sourceIds, associationMethod, tableType)
        && !sourceCoveredByRepeatedGraph){
        return null;
      }
      const graphIndexes = sourceIds.map(sourceId => graphIds.indexOf(sourceId));
      return { datasetIds: sourceIds.slice(), sourceIndexes: sourceIds.map((_, index) => index),
        graphIndexes, ignoredGraphIndexes: [] };
    };
    if(!graphIds.length || graphIds.some(id => !id)){
      return completeFallback();
    }
    if(new Set(graphIds).size < graphIds.length && graphIds.every(id => sourceIds.includes(id))){
      const sourceIndexes = sourceIds.map((_, index) => index).filter(index => graphIds.includes(sourceIds[index]));
      return { datasetIds: sourceIndexes.map(index => sourceIds[index]), sourceIndexes,
        graphIndexes: sourceIndexes.map(index => graphIds.indexOf(sourceIds[index])), ignoredGraphIndexes: [] };
    }
    const graphTitles = Array.isArray(graphDataSetTitles) ? graphDataSetTitles.map(normalizePrismString) : [];
    const sourceTitles = Array.isArray(sourceDataSetTitles) ? sourceDataSetTitles.map(normalizePrismString) : [];
    const sourceTitleIndexes = new Map();
    sourceTitles.forEach((title, index) => {
      if(!title) return;
      const indexes = sourceTitleIndexes.get(title) || [];
      indexes.push(index);
      sourceTitleIndexes.set(title, indexes);
    });
    const indexes = [];
    const graphIndexes = [];
    const ignoredGraphIndexes = [];
    const directIndexes = graphIds.map(id => sourceIds.indexOf(id));
    const reservedSourceIndexes = new Set(directIndexes.filter(index => index >= 0));
    const mappedSourceIndexes = new Set();
    for(let graphIndex = 0; graphIndex < graphIds.length; graphIndex += 1){
      let sourceIndex = directIndexes[graphIndex];
      if(sourceIndex < 0){
        const title = graphTitles[graphIndex] || '';
        const matches = title ? sourceTitleIndexes.get(title) || [] : [];
        if(matches.length === 1 && !reservedSourceIndexes.has(matches[0])){
          sourceIndex = matches[0];
        }else{
          const allTitleMatchesAlreadyMapped = matches.length > 0
            && matches.every(index => reservedSourceIndexes.has(index) || mappedSourceIndexes.has(index));
          if(options.allowUnmappedGraphDataSets === true
            && (!matches.length || allTitleMatchesAlreadyMapped)){
            ignoredGraphIndexes.push(graphIndex);
            continue;
          }
          return completeFallback();
        }
      }
      indexes.push(sourceIndex);
      graphIndexes.push(graphIndex);
      mappedSourceIndexes.add(sourceIndex);
    }
    if(!indexes.length) return completeFallback();
    const unique = [];
    const seenSourceIndexes = new Set();
    indexes.forEach((sourceIndex, position) => {
      if(seenSourceIndexes.has(sourceIndex)){ return; }
      seenSourceIndexes.add(sourceIndex);
      unique.push({ sourceIndex, graphIndex: graphIndexes[position] });
    });
    if(!unique.length) return completeFallback();
    return { datasetIds: unique.map(item => sourceIds[item.sourceIndex]),
      sourceIndexes: unique.map(item => item.sourceIndex),
      graphIndexes: unique.map(item => item.graphIndex), ignoredGraphIndexes };
  }

  function prismSurvivalUsesBarBoxStroke(styles){
    if(!Array.isArray(styles) || styles.length < 2
      || styles.some(style => !style.lineColor?.hex || !style.barBoxBorderColor?.hex)){
      return false;
    }
    const lineColors = new Set(styles.map(style => style.lineColor.hex));
    const barBoxColors = new Set(styles.map(style => style.barBoxBorderColor.hex));
    // Some Prism Survival graphs store visible group strokes in
    // BarBoxBordercolor while connectlinecolor stays at its shared default.
    return lineColors.size === 1 && barBoxColors.size > 1;
  }

  function prismFilledBodyAppearance(style, graphType, source = {}){
    const nativePattern = style?.fillPattern && typeof style.fillPattern === 'object'
      ? style.fillPattern : null;
    if(!nativePattern) return null;
    const patternCode = Number(nativePattern.nativeCode);
    const isNativePattern = Number.isInteger(patternCode) && patternCode >= 1 && patternCode <= 19;
    const patternPreset = isNativePattern
      ? `prism-${String(patternCode).padStart(2, '0')}`
      : (patternCode === 20 ? 'solid' : null);
    const supportedActiveFamily = ['bar', 'box'].includes(normalizePrismString(graphType).toLowerCase());
    const background = style.fillColor?.rgba;
    const ink = style.patternColor?.rgba;
    // Native saves can retain a pattern code while both paints are the same
    // opaque color. Import the visible solid fill and retain the native code.
    const uniformPaint = isNativePattern && background?.[3] === 255 && ink?.[3] === 255
      && background.every((channel, index) => channel === ink[index]);
    return {
      version: 1,
      preset: patternPreset,
      activation: uniformPaint ? 'inactive' : isNativePattern ? (supportedActiveFamily ? 'active' : 'unverified')
        : (patternCode === 20 ? 'inactive' : 'unverified'),
      activationBasis: uniformPaint ? 'identical-opaque-paints'
        : isNativePattern && supportedActiveFamily ? 'bar-box-profile-evidence' : 'unverified',
      nativeCode: Number.isInteger(patternCode) ? patternCode : null,
      legacyCode: Number.isInteger(nativePattern.legacyCode) ? nativePattern.legacyCode : null,
      valueSource: nativePattern.valueSource || null,
      backgroundRGBA: Array.isArray(style?.fillColor?.rgba) ? style.fillColor.rgba.slice() : null,
      inkRGBA: Array.isArray(style?.patternColor?.rgba) ? style.patternColor.rgba.slice() : null,
      source: {
        plotObjectId: source.plotObjectId == null ? null : String(source.plotObjectId),
        dataSetId: source.dataSetId == null ? null : String(source.dataSetId)
      }
    };
  }

  // Native drawing-object order, not the plot-ID vector or source slot,
  // controls composition for the independently qualified two-series Area
  // profiles. Require a complete one-to-one projection and matching paint
  // mirrors. Do not assign a partial order to an ambiguous graph.
  function prismAreaPaintRanks(info, mapping, dataSetIds, format){
    if(format !== 'xy' || mapping.length !== 2 || dataSetIds.length !== 2
      || info.seriesStyles?.length !== 2 || info.seriesPlotModes?.length !== 2) return null;
    const modes=info.seriesPlotModes;
    const profile=modes[0].areaProfile;
    if(!['solid-fill-only','solid-fill-with-sd'].includes(profile)
      || !modes.every(mode=>mode.xyBody==='area'&&mode.areaProfile===profile)) return null;
    const objects=(info.graphObjectTree||[]).filter(object=>object.embeddedPlots?.length);
    if(objects.length!==2 || !objects.every(object=>object.kindCode===9
      && object.profile==='expanded-210' && object.childCount===1
      && object.embeddedPlots.length===1 && object.nativeReferences?.length===0
      && object.mirror?.stateMatch===true && object.mirror.coordinateMatch===true
      && object.diagnostics?.length===0 && object.graphOffset===objects[0].graphOffset)
      || objects[0].recordOffset>=objects[1].recordOffset) return null;
    const ids=objects.map(object=>object.embeddedPlots[0].nativePlotObjectId);
    if(new Set(ids).size!==2 || !mapping.every(({record,graphIndex})=>
      ids.includes(record.plotObjectId) && record.fillColorMirrorsAgree===true
      && modes.filter(mode=>mode.plotObjectId===record.plotObjectId
        && mode.dataSetIndex===graphIndex).length===1)) return null;
    if(new Set(mapping.map(({record})=>record.plotObjectId)).size!==2) return null;
    return new Map(ids.map((id,rank)=>[id,rank]));
  }

  function prismSeriesStyles(info, graphSheet, dataSetIds, dataSetTitles, tableFormat = '', graphType = ''){
    const styles = Array.isArray(info?.seriesStyles) ? info.seriesStyles : [];
    const format = normalizePrismString(tableFormat).toLowerCase();
    const mapping = prismSeriesRecordMap(info, styles, graphSheet, dataSetIds, dataSetTitles, format === 'survival');
    if(!mapping){
      return [];
    }
    const legendLabels = new Map((Array.isArray(info?.seriesLegendLabels) ? info.seriesLegendLabels : [])
      .filter(item => Number.isInteger(item?.dataSetIndex) && String(item?.label || '').trim())
      .map(item => [item.dataSetIndex, item]));
    const connectionsByIndex = new Map((Array.isArray(info.seriesConnections) ? info.seriesConnections : [])
      .filter(item => Number.isInteger(item?.dataSetIndex))
      .map(item => [item.dataSetIndex, item]));
    const pointVisibilityByIndex = ['column', 'grouped', 'xy'].includes(format) && ['box', 'violin'].includes(info.columnGraphType)
      ? new Map((Array.isArray(info.columnPointModes) ? info.columnPointModes : [])
          .filter(item => Number.isInteger(item?.dataSetIndex))
          .map(item => [item.dataSetIndex, item.pointsVisible]))
      : null;
    const survivalUsesBorderColor = format === 'survival' && prismSurvivalUsesBarBoxStroke(styles);
    const areaPaintRanks=prismAreaPaintRanks(info,mapping,dataSetIds,format);
    return mapping.map(({ record: style, dataSetId, dataSetTitle, sourceIndex, graphIndex }) => {
      const borderThickness = style.borderThickness && typeof style.borderThickness === 'object'
        ? {
            ...style.borderThickness,
            cssPixels: prismThicknessToCssPixels(style.borderThickness.points)
          }
        : style.borderThickness;
      const plotWidthCode = Number(style.plotLineThicknessCode);
      // The exact style float is authoritative for the recognized modern
      // plot profile. A -3 sentinel selects the compact preset instead.
      const connected = connectionsByIndex.get(style.dataSetIndex)?.connectLines === true;
      const plotLineThickness = (connected || format === 'survival')
        ? (style.plotLineThickness || prismPlotLineThickness(plotWidthCode)) : null;
      const rawLineThickness = plotLineThickness || style.lineThickness;
      const rawErrorBarThickness = style.errorBarThickness || prismPlotLineThickness(style.errorBarThicknessCode);
      const rawSummaryLineThickness = style.plotLineThickness || prismPlotLineThickness(plotWidthCode);
      const lineThickness = rawLineThickness && typeof rawLineThickness === 'object'
        ? {
            ...rawLineThickness,
            points: rawLineThickness.points == null && rawLineThickness.mode === 'automatic'
              ? 0.5 : rawLineThickness.points,
            cssPixels: prismThicknessToCssPixels(
              rawLineThickness.points == null && rawLineThickness.mode === 'automatic'
                ? 0.5 : rawLineThickness.points
            )
          }
        : rawLineThickness;
      const errorBarThickness = rawErrorBarThickness
        ? {
            ...rawErrorBarThickness,
            cssPixels: prismThicknessToCssPixels(rawErrorBarThickness.points)
          }
        : null;
      const summaryLineThickness = rawSummaryLineThickness
        ? { ...rawSummaryLineThickness, cssPixels: prismThicknessToCssPixels(rawSummaryLineThickness.points) }
        : null;
      const symbolBorderThickness = style.symbolBorderThickness?.points == null ? null : {
        ...style.symbolBorderThickness,
        cssPixels: prismThicknessToCssPixels(style.symbolBorderThickness.points)
      };
      const filledBody = prismFilledBodyAppearance(style, graphType, {
        plotObjectId: style.plotObjectId, dataSetId
      });
      const areaMode = format === 'xy' && (info.seriesPlotModes || []).find(mode =>
        mode.plotObjectId === style.plotObjectId && mode.dataSetIndex === style.dataSetIndex && mode.areaProfile);
      const legend = legendLabels.get(style.dataSetIndex);
      return {
        ...style,
        ...(areaMode && style.fillColorMirrorsAgree ? { areaFill: style.fillColor } : {}),
        ...(areaPaintRanks?.has(style.plotObjectId) ? { seriesPaintRank:areaPaintRanks.get(style.plotObjectId) } : {}),
        ...(filledBody ? { filledBody } : {}),
        dataSetIndex: sourceIndex,
        graphDataSetIndex: graphIndex,
        ...(legend && legend.labelIntent !== 'source' ? {
          legendLabel: String(legend.label).trim()
        } : {}),
        ...(pointVisibilityByIndex?.has(style.dataSetIndex)
          && typeof pointVisibilityByIndex.get(style.dataSetIndex) === 'boolean'
          ? { pointsVisible: pointVisibilityByIndex.get(style.dataSetIndex) } : {}),
        lineColor: survivalUsesBorderColor && style.barBoxBorderColor
          ? style.barBoxBorderColor : style.lineColor,
        borderThickness,
        lineThickness,
        errorBarThickness,
        summaryLineThickness,
        symbolBorderThickness,
        dataSetId,
        dataSetTitle
      };
    });
  }

  // Keep every native plot record, including repeated inputs of the same
  // dataset. The component-facing projection is intentionally separate: its
  // label/index maps cannot represent two native plot objects independently.
  function prismNativePlotStyles(info, graphSheet, graphType = ''){
    const styles = Array.isArray(info?.seriesStyles) ? info.seriesStyles : [];
    const inputs = prismSourceModel.resolveGraphRecordInputs(info, graphSheet) || [];
    return styles.map(style => {
      const graphDataSetIndex = Number.isInteger(style?.dataSetIndex) ? style.dataSetIndex : null;
      const graphDataSetId = graphDataSetIndex == null ? null
        : inputs[graphDataSetIndex]?.id || null;
      const filledBody = prismFilledBodyAppearance(style, graphType, {
        plotObjectId: style?.plotObjectId, dataSetId: graphDataSetId
      });
      return {
        plotObjectId: style?.plotObjectId ?? null,
        graphDataSetIndex,
        graphDataSetId,
        graphDataSetTitle: graphDataSetIndex == null ? '' : (inputs[graphDataSetIndex]?.title || ''),
        style: { ...style, ...(filledBody ? { filledBody } : {}) }
      };
    });
  }
  tableImport.projectPrismNativePlotStyles = prismNativePlotStyles;

  function prismSeriesPlotModes(info, graphSheet, dataSetIds, dataSetTitles, columnGraphType = ''){
    const modes = Array.isArray(info?.seriesPlotModes) ? info.seriesPlotModes : [];
    const mapping = prismSeriesRecordMap(info, modes, graphSheet, dataSetIds, dataSetTitles);
    if(!mapping){ return []; }
    return mapping.map(({ record: item, dataSetId, dataSetTitle, sourceIndex, graphIndex }) => ({
      ...item,
      dataSetIndex: sourceIndex,
      graphDataSetIndex: graphIndex,
      // Summary and replicate flags do not identify the graph family.
      // Only a decoded typed presentation establishes that family.
      graphType: columnGraphType || '',
      dataSetId,
      dataSetTitle
    }));
  }

  // A common fitted stroke needs no guessed pairing of curves to datasets.
  // The caller supplies verified native plot identities from its fit plan.
  function resolveNativeCommonFitStroke(info,observedIds,curveIds,allowSubset=false){
    if(!Array.isArray(observedIds)||!observedIds.length||!Array.isArray(curveIds)||!curveIds.length
      ||curveIds.length>observedIds.length||(!allowSubset&&curveIds.length!==observedIds.length)) return null;
    const observed=new Set(observedIds.map(String));
    const curves=curveIds.map(String);
    if(observed.size!==observedIds.length||new Set(curves).size!==curves.length
      ||curves.some(id=>observed.has(id))) return null;
    const styles=info?.seriesStyles||[];
    const connections=info?.seriesConnections||[];
    if(styles.length!==observedIds.length+curves.length) return null;
    const widths=curves.map(id=>{
      const matches=styles.filter(style=>String(style.plotObjectId)===id);
      if(matches.length!==1||matches[0].symbolVisible!==false
        ||connections.filter(connection=>String(connection.plotObjectId)===id
          &&connection.connectLines===true).length!==1) return null;
      return matches[0].plotLineThickness || prismPlotLineThickness(matches[0].plotLineThicknessCode);
    });
    return widths.every(width=>width&&width.points===widths[0]?.points)?widths[0]:null;
  }

  function projectNativeFitThickness(width){
    return width?{nativeFitLineThickness:{...width,cssPixels:prismThicknessToCssPixels(width.points)}}:{};
  }

  // An analysis-derived Prism plot refers to result-dataset UUIDs, not to
  // the original editable dataset UUIDs. Bind its *observed* plot occurrences
  // to the source datasets using the independently validated analysis plan.
  // Resolve only the requested plot identities. Individual receipts can be
  // used to build a source projection, but do not by themselves admit the
  // entire graph or authorize an omitted generated plot.
  function prismPlotModesForProjection(info, plotIds, allowIndividual = false){
    const modes = info?.seriesPlotModes || (allowIndividual ? info?.individuallyDecodedPlotModes : null);
    if(!Array.isArray(modes)) return null;
    if(!Array.isArray(plotIds)) return modes;
    const ids = new Set(plotIds.map(String));
    const selected = modes.filter(plot => ids.has(String(plot.plotObjectId)));
    return ids.size === plotIds.length && selected.length === ids.size
      && new Set(selected.map(plot => String(plot.plotObjectId))).size === ids.size ? selected : null;
  }

  // Never apply a saved fitted-curve series as an observation. This is the
  // same series projection as ordinary XY imports, with explicit lineage.
  function projectPrismDerivedXYSeries(info, graphSheet, plan, dataSetIds, dataSetTitles){
    const sourceIds = plan?.observedSourceDatasetIds;
    const resultIds = plan?.observedResultDatasetIds;
    const plotIds = plan?.observedPlotIds;
    const graphIds = Array.isArray(graphSheet?.inputDataSets)
      ? graphSheet.inputDataSets.map(prismInputDataSetId) : [];
    const styles = Array.isArray(info?.seriesStyles) ? info.seriesStyles : [];
    const modes = prismPlotModesForProjection(info, plotIds, true) || [];
    const connections = Array.isArray(info?.seriesConnections) ? info.seriesConnections : [];
    const count = Array.isArray(sourceIds) ? sourceIds.length : 0;
    if(!count || !Array.isArray(resultIds) || !Array.isArray(plotIds)
      || resultIds.length !== count || plotIds.length !== count
      || dataSetIds.length !== count || dataSetTitles.length !== count
      || graphIds.length < count
      || new Set(sourceIds).size !== count || new Set(resultIds).size !== count
      || new Set(plotIds.map(String)).size !== count
      || sourceIds.some((id, index) => id !== dataSetIds[index])) return null;
    // Source observations may follow fitted-result plots in the native graph.
    // Graph input order has no authority over source-column positions. Map
    // each independently verified native input ID, then renumber its
    // presentation only for the canonical editable source projection.
    const observedIndexes = resultIds.map(id => graphIds.indexOf(id));
    if(observedIndexes.some(index => index < 0)
      || new Set(observedIndexes).size !== count) return null;

    const observedPlotSet = new Set(plotIds.map(String));
    const indexed = records => {
      if(!records.length) return null;
      const map = new Map();
      for(const item of records){
        if(!Number.isInteger(item?.dataSetIndex) || item.dataSetIndex < 0
          || item.dataSetIndex >= graphIds.length) return null;
        const index = item.dataSetIndex;
        if(map.has(index)) return null;
        map.set(index, item);
      }
      const selected = [];
      for(let index = 0; index < count; index++){
        const item = map.get(observedIndexes[index]);
        if(!item || !observedPlotSet.has(String(item.plotObjectId))) return null;
        selected.push({ ...item, dataSetIndex: index });
      }
      return selected;
    };
    const observedStyles = indexed(styles);
    const observedModes = indexed(modes);
    const observedConnections = indexed(connections);
    if(!observedStyles || !observedModes || !observedConnections
      || new Set(observedStyles.map(style => String(style.plotObjectId))).size !== count) return null;
    // Reuse exactly the same normalizer as normal XY files; do not create a
    // second set of shape/color/width conversion rules for derived graphs.
    const sourceGraph = { inputDataSets: sourceIds, inputDataSetTitles: dataSetTitles };
    const observedInfo = { ...info, seriesStyles: observedStyles,
      seriesPlotModes: observedModes, seriesConnections: observedConnections };
    const projected = prismSeriesStyles(observedInfo, sourceGraph, sourceIds, dataSetTitles, 'xy');
    const plotModes = prismSeriesPlotModes(observedInfo, sourceGraph, sourceIds, dataSetTitles);
    const linked = prismSeriesConnections(observedInfo, sourceGraph, sourceIds, dataSetTitles, 'xy');
    if(projected.length !== count || plotModes.length !== count || linked.length !== count
      || projected.some((style, i) => !observedPlotSet.has(String(style.plotObjectId))
        || style.dataSetId !== sourceIds[i])) return null;

    // Native fitted curves have their own presentation. Reuse their line
    // colors only when native plot order and identities prove an exact pair;
    // these records supply *no* saved Prism fitted coordinates or statistics.
    const nativeCurves = plan?.projectNativeFitColors !== false
      && graphIds.length === count * 2
      && Array.isArray(plan.omittedPlotIds) && plan.omittedPlotIds.length === count
      ? indexedCurveStyles() : null;
    function indexedCurveStyles(){
      // The certified single-curve OLS plan has already linked its fitted
      // plot to the source dataset and analysis by native IDs. Titles and
      // graph order cannot override that identity.
      if(Array.isArray(plan.verifiedFitPlotIds)){
        const ids = plan.verifiedFitPlotIds.map(String);
        const omitted = new Set(plan.omittedPlotIds.map(String));
        if(ids.length !== count || new Set(ids).size !== count
          || ids.some(id => !omitted.has(id))) return null;
        const curves = ids.map(id => styles.filter(style => String(style.plotObjectId) === id));
        if(curves.some(matches => matches.length !== 1 || matches[0].symbolVisible !== false)
          || ids.some(id => connections.filter(connection =>
            String(connection.plotObjectId) === id && connection.connectLines === true).length !== 1)) return null;
        return curves.map(matches => matches[0]);
      }
      const titles = Array.isArray(graphSheet.inputDataSetTitles)
        ? graphSheet.inputDataSetTitles.map(normalizePrismString) : [];
      if(titles.length !== graphIds.length || dataSetTitles.some((title, index) =>
        !title || normalizePrismString(title) !== titles[index]
        || titles[index] !== titles[count + index])) return null;
      const byIndex = new Map(styles.map(style => [style.dataSetIndex, style]));
      const curves = [];
      const omitted = new Set(plan.omittedPlotIds.map(String));
      for(let index = 0; index < count; index++){
        const curve = byIndex.get(count + index);
        if(!curve || !omitted.has(String(curve.plotObjectId))
          || curve.symbolVisible !== false) return null;
        curves.push(curve);
      }
      return new Set(curves.map(curve => String(curve.plotObjectId))).size === count ? curves : null;
    }
    const commonWidth=resolveNativeCommonFitStroke(info,plotIds,plan.omittedPlotIds);
    // Source owns color; fit owns width.
    const fitOccurrence=count===1&&nativeCurves?.length===1
      ? (info.plotOccurrences||[]).find(plot=>String(plot.plotObjectId)===String(nativeCurves[0].plotObjectId))
      : null;
    const verifiedOlsPaint=plan.displaySupport?.mode==='fitted'
      && Array.isArray(plan.verifiedFitPlotIds)
      && fitOccurrence?.mode===0&&fitOccurrence.presentationCode===2
      && fitOccurrence.presentationFlags===2113&&fitOccurrence.errorCode===0
      && fitOccurrence.drawFlags===137
      && nativeCurves[0].plotLineThickness?.mode==='explicit'
      && /^#[0-9a-f]{6}$/i.test(projected[0].lineColor?.hex||'')
      && projected[0].lineColor.opacity===1;
    const seriesStyles = projected.map((style, index) => {
      const curve = nativeCurves?.[index];
      const width = verifiedOlsPaint ? curve.plotLineThickness : plan.verifiedFitPlotIds && curve
        ? prismPlotLineThickness(curve.plotLineThicknessCode) : commonWidth;
      const paint=verifiedOlsPaint?style.lineColor:curve?.lineColor;
      return {
        ...style,
        ...(paint?.hex ? { nativeFitLineColor: paint } : {}),
        ...projectNativeFitThickness(width)
      };
    });
    const curve=verifiedOlsPaint?nativeCurves[0]:null;
    const regressionConfidenceAppearance=curve?.errorBarThickness?.mode==='explicit'
      ? prismSemanticProjection.projectVerifiedOlsConfidenceAppearance(curve.errorColor,
        prismThicknessToCssPixels(curve.errorBarThickness.points)) : null;
    const trend=verifiedOlsPaint
      ? prismSemanticProjection.projectXYRegressionTrendAppearance(seriesStyles[0]) : null;
    // The four qualified 90/95 confidence references draw a solid fit and
    // open dotted bounds. Do not assign arbitrary pattern-code semantics.
    const regressionTrendAppearance=trend&&regressionConfidenceAppearance
      ? {...trend,pattern:'solid'} : trend;
    return {
      seriesStyles,
      seriesPlotTypes: plotModes,
      seriesConnections: linked,
      ...(plan.displaySupport?{regressionDisplaySupport:plan.displaySupport}:{}),
      ...(regressionTrendAppearance?{regressionTrendAppearance}:{}),
      ...(regressionConfidenceAppearance?{regressionConfidenceAppearance}:{}),
      datasetPresentation: buildPrismDatasetPresentation({
        seriesStyles, seriesPlotTypes: plotModes, seriesConnections: linked,
        observationPresentation: info.observationPresentation
      }, sourceIds, { family: 'xy' })
    };
  }
  tableImport.projectPrismDerivedXYSeries = projectPrismDerivedXYSeries;

  // Transport-neutral proof of the ordinary one-source/one-fit OLS graph.
  // Source ownership, plot identity, binary presentation and the ordinary
  // owner estimator must all agree. Neither transport provides fitted values.
  const NATIVE_OLS_REPORT_LIMITATION = 'Additional native regression reports (interpolation, inverse-X or prediction-at-X intervals) are retained but not recomputed.';

  function resolveNativeOlsGraphWitness(native, graph, sheetId, sourceTable, titles, definitions, bin, {allowConnected=false}={}){
    if(!prismAnalyses || !prismSourceModel
      || normalizePrismTableType(sourceTable?.format || '', sourceTable?.['@class'] || '') !== 'xy') return null;
    const witness = prismAnalyses.resolveNativeOlsPlotWitness(native,
      (graph.inputDataSets || []).map(prismInputDataSetId), sourceTable, bin);
    if(!witness || (witness.graphType==='line'&&!allowConnected)
      || !Array.isArray(titles) || titles.length !== sourceTable.dataSets.length) return null;
    const {observed, analysisId} = witness;
    const descriptor = definitions.filter(item => item.id === analysisId
      && item.analysisClass === 'SIMPLE_LINEAR_REGRESSION');
    if(descriptor.length !== 1) return null;
    const bridges = prismAnalyses.createNativeAnalysisBridges(descriptor, {
      analysisClasses: ['SIMPLE_LINEAR_REGRESSION'], sourceSheetId: sheetId,
      sourceDatasetIds: [observed[0].datasetUid]
    });
    if(bridges.length !== 1) return null;
    return {...witness, bridges};
  }

  function completeNativeOlsGraphPlan(witness, graph, sheetId, sourceTable, titles, bin, built,index=null){
    const {sourceIndex, observed, curves, analysisId, bridges,graphType} = witness;
    if(built.meta?.supported === false || !built.meta?.prismSourceMap) return null;
    const options = {
      component: graphType, predictionReportImport:true,
      sourceBinding: {
        dataSheetId: sheetId, xDatasetId: sourceTable.xDataSet,
        viewDatasetIds: [observed[0].datasetUid], tableType: 'xy',
        sourceCellMap: built.meta.prismSourceMap
      },
      rows: built.rows, exclusions: built.exclusions
    };
    const nativeFit = prismAnalyses.planNativeXYLinearRegression(bridges,options);
    if(!nativeFit || nativeFit.sourceDatasetId !== observed[0].datasetUid) return null;
    if(graphType==='line' && (nativeFit.observationUnit!=='individual'
      ||nativeFit.controls.showCI!==true||![90,95].includes(nativeFit.controls.curveConfidenceLevel)
      ||nativeFit.deferredNativeOutputs.length||nativeFit.predictionSettings)) return null;
    const displaySupport=prismAnalyses.planNativeOlsDisplaySupport(index,witness,sourceTable.uid,options);
    const plan = {
      graphId: graph.id, sourceSheetId: sheetId, analysisId,graphType,
      ...(displaySupport?{displaySupport}:{}),
      observedSourceDatasetIds: [observed[0].datasetUid],
      observedResultDatasetIds: [observed[0].datasetUid],
      observedPlotIds: [observed[0].plotObjectId],
      omittedPlotIds: [curves[0].plotObjectId],
      verifiedFitPlotIds: [curves[0].plotObjectId],
      deferredNativeOutputs: nativeFit.deferredNativeOutputs.slice()
    };
    // Require the normal source-style projection as well. Without
    // it the plot could be drawn with invented point semantics.
    return projectPrismDerivedXYSeries(bin, graph, plan,
      plan.observedSourceDatasetIds, [titles[sourceIndex]]) ? plan : null;
  }


  function prismBarPlotSummary(plot){
    if(plot.barSummary) return plot.barSummary;
    // A native non-arithmetic center selector must not fall through to a
    // mean bar when its exact profile has not been qualified.
    const alternateCenter = plot.mode === 1
      && ((plot.presentationFlags & 0x20) !== 0 || (plot.drawFlagsWord & 0x0400) !== 0);
    return [0, 1].includes(plot.mode) && plot.presentationCode === 3
      && plot.errorCode === 0 && !alternateCenter ? 'mean-point' : null;
  }

  // Prism grouped Y-single plots may summarize observations across the
  // *datasets* sharing a category. A per-dataset summary would display one
  // marker for each individual observation, not Prism's category mean bar.
  // Record the scope as owner-bound presentation semantics; do not transpose
  // or overwrite the editable observations, and do not infer this for grouped
  // replicate tables or other/unknown native signatures.
  function applyPrismCategoricalSummaryPresentation(meta, style){
    if(!meta || meta.supported === false || meta.component !== 'box') return;
    if(style?.graphType === 'bar' && ['y_single', 'y_replicates'].includes(meta.dataFormat)){
      // The ordinary Bar control currently owns one metric and one direction.
      // Keep unsupported heterogeneous/native profiles visible as limitations,
      // not falsely certified as a lossless statistical display.
      const plots = style.seriesPlotTypes || [];
      const limitations = [];
      if(!style.barSummary && plots.some(plot => plot.errorCode !== 0 || prismBarPlotSummary(plot) !== 'mean-point')){
        limitations.push('Native bar summaries differ between datasets or use an unverified profile; the ordinary Bar summary may not reproduce every native center or error bar.');
      }
      if(!style.barErrorMode && plots.some(plot => plot.errorCode !== 0 && plot.barSummary)){
        limitations.push('Native bar error directions differ between datasets or are not verified; the ordinary Bar direction may not reproduce every native error bar.');
      }
      if(limitations.length) meta.importLimitations = [...(meta.importLimitations || []), ...limitations];
    }
    if(meta.adapter !== 'box-grouped' || meta.tableFormat !== 'grouped'
      || meta.dataFormat !== 'y_single' || meta.graphType !== 'strip'
      || style?.graphType !== 'strip' || style?.columnSummary !== 'mean-point'
      || meta.prismGraphPresentation){
      return;
    }
    const plots = style.seriesPlotTypes;
    if(!Array.isArray(plots) || !plots.length
      || plots.some(plot => plot.groupedSummary !== 'mean-point'
        || plot.mode !== 0 || plot.presentationCode !== 3
        || plot.presentationFlags !== 0x0841)){
      return;
    }
    meta.prismGraphPresentation = {
      version: 1,
      kind: 'grouped-category-summary',
      summaryScope: 'category',
      nativeSummary: 'mean-point'
    };
  }

  function applyPrismXYPresentation(meta, summary, dataSetIds){
    if(!['scatter-grouped', 'xy-series'].includes(meta?.adapter)
      || !Array.isArray(dataSetIds) || !dataSetIds.length) return;
    const records = normalizePrismDatasetPresentation(meta.prismDatasetPresentation)
      || buildPrismDatasetPresentation(summary, dataSetIds);
    if(records){
      const modes = records.map(record => record.xyPresentation || null);
      const uncertaintyVisible = records.map(record => record.uncertaintyVisible ?? null);
      if(modes.some(Boolean)) meta.prismXYPresentation = modes;
      if(uncertaintyVisible.some(value => typeof value === 'boolean')){
        meta.prismXYUncertaintyVisible = uncertaintyVisible;
      }
      meta.prismDatasetPresentation = records;
    }
  }

  function normalizePrismDatasetPresentation(value){
    return datasetPresentation?.normalize?.(value, { role: 'dataset-series' }) || null;
  }

  function buildPrismDatasetPresentation(summary, dataSetIds = [], options = {}){
    if(!summary || !Array.isArray(dataSetIds) || !dataSetIds.length) return null;
    const plotTypes = Array.isArray(summary.seriesPlotTypes) ? summary.seriesPlotTypes : [];
    const connections = Array.isArray(summary.seriesConnections) ? summary.seriesConnections : [];
    const styles = Array.isArray(summary.seriesStyles) ? summary.seriesStyles : [];
    const nativeOccurrences = Array.isArray(summary.nativePlotStyles) ? summary.nativePlotStyles : [];
    const observationsFor = plotObjectId => (summary.observationPresentation || [])
      .find(item => String(item.plotObjectId) === String(plotObjectId))?.observations || null;
    const nativeCounts = new Map();
    nativeOccurrences.forEach(item => {
      const id = item?.graphDataSetId == null ? '' : String(item.graphDataSetId);
      if(id) nativeCounts.set(id, (nativeCounts.get(id) || 0) + 1);
    });
    if([...nativeCounts.values()].some(count => count > 1)){
      const selected = new Set(dataSetIds.map(id => String(id)));
      const repeatedIds = new Set([...nativeCounts].filter(([id, count]) => count > 1 && selected.has(id)).map(([id]) => id));
      if(!repeatedIds.size){
        // Repeated graph-only/derived inputs are outside the editable source
        // dataset projection; they do not alter selected dataset identities.
      }else{
      const selectedOccurrences = nativeOccurrences.filter(item => selected.has(String(item?.graphDataSetId)));
      const repeatedOccurrences = selectedOccurrences.filter(item => repeatedIds.has(String(item?.graphDataSetId)));
      const completeRepeatedIds = [...repeatedIds].every(id => selected.has(id)
        && repeatedOccurrences.filter(item => String(item.graphDataSetId) === id).length === nativeCounts.get(id)
        && repeatedOccurrences.filter(item => String(item.graphDataSetId) === id)
          .every(item => item?.plotObjectId != null && Number.isInteger(item?.graphDataSetIndex)));
      if(!completeRepeatedIds) return null;
      const plotModes = new Map((Array.isArray(summary.seriesPlotTypes) ? summary.seriesPlotTypes : [])
        .filter(item => Number.isInteger(item?.graphDataSetIndex)).map(item => [item.graphDataSetIndex, item]));
      const plotConnections = new Map(connections.filter(item => Number.isInteger(item?.graphDataSetIndex))
        .map(item => [item.graphDataSetIndex, item]));
      const records = selectedOccurrences.slice().sort((left, right) => left.graphDataSetIndex - right.graphDataSetIndex)
        .map(item => {
          const mode = plotModes.get(item.graphDataSetIndex) || {};
          const connection = plotConnections.get(item.graphDataSetIndex) || {};
          const style = item.style || {};
          return {
            version: 1,
            index: item.graphDataSetIndex,
            sourceId: String(item.graphDataSetId),
            dataSetId: String(item.graphDataSetId),
            plotObjectId: String(item.plotObjectId),
            observations: observationsFor(item.plotObjectId),
            connectLines: typeof connection.connectLines === 'boolean' ? connection.connectLines : null,
            xyPresentation: datasetPresentation?.XY_MODES?.has(String(mode.xyPresentation || '').toLowerCase())
              ? String(mode.xyPresentation).toLowerCase() : null,
            individualConnection: mode.xyIndividualConnection || null,
            uncertaintyVisible: typeof mode.xyUncertaintyVisible === 'boolean' ? mode.xyUncertaintyVisible : null,
            symbolsVisible: typeof style.symbolVisible === 'boolean' ? style.symbolVisible : null,
            pointsVisible: typeof style.pointsVisible === 'boolean' ? style.pointsVisible : null,
            ...(typeof style.legendLabel === 'string' ? { legendLabel: style.legendLabel } : {}),
            ...(style.filledBody ? { filledBody: style.filledBody } : {})
          };
        });
      return datasetPresentation?.normalize?.(records, {
        role: options.role || 'dataset-series', family: options.family || null
      }) || null;
      }
    }
    const pick = (records, dataSetId, dataSetIndex, occurrence) => {
      const indexed = records.find(item => item?.dataSetIndex === dataSetIndex);
      if(indexed) return indexed;
      const matches = records.filter(item => item?.dataSetId != null
        && String(item.dataSetId) === String(dataSetId));
      return matches[occurrence] || {};
    };
    const occurrences = new Map();
    const records = dataSetIds.map((rawId, index) => {
      const dataSetId = rawId == null ? null : String(rawId);
      const occurrence = occurrences.get(dataSetId) || 0;
      occurrences.set(dataSetId, occurrence + 1);
      const plot = pick(plotTypes, dataSetId, index, occurrence);
      const connection = pick(connections, dataSetId, index, occurrence);
      const style = pick(styles, dataSetId, index, occurrence);
      const plotObjectId = style.plotObjectId ?? plot.plotObjectId ?? connection.plotObjectId ?? null;
      return {
        version: 1,
        index,
        dataSetId,
        plotObjectId,
        observations: observationsFor(plotObjectId),
        connectLines: typeof connection.connectLines === 'boolean' ? connection.connectLines : null,
        xyPresentation: datasetPresentation?.XY_MODES?.has(String(plot.xyPresentation || '').toLowerCase())
          ? String(plot.xyPresentation).toLowerCase() : null,
        individualConnection: plot.xyIndividualConnection || null,
        uncertaintyVisible: typeof plot.xyUncertaintyVisible === 'boolean' ? plot.xyUncertaintyVisible : null,
        symbolsVisible: typeof style.symbolVisible === 'boolean' ? style.symbolVisible : null,
        pointsVisible: typeof style.pointsVisible === 'boolean' ? style.pointsVisible : null,
        ...(typeof style.legendLabel === 'string' ? { legendLabel: style.legendLabel } : {}),
        ...(style.filledBody ? { filledBody: style.filledBody } : {})
      };
    });
    return records.some(item => Object.entries(item).some(([key, value]) =>
      !['version', 'index', 'dataSetId'].includes(key) && value != null))
      ? (datasetPresentation?.normalize?.(records, {
          role: options.role || 'dataset-series',
          family: options.family || null
        }) || null) : null;
  }

  tableImport.normalizePrismDatasetPresentation = normalizePrismDatasetPresentation;
  tableImport.buildPrismDatasetPresentation = buildPrismDatasetPresentation;

  function prismSeriesConnections(info, graphSheet, dataSetIds, dataSetTitles = [], tableFormat = ''){
    const connections = Array.isArray(info?.seriesConnections) ? info.seriesConnections : [];
    const mapping = prismSeriesRecordMap(info, connections, graphSheet, dataSetIds, dataSetTitles,
      normalizePrismString(tableFormat).toLowerCase() === 'survival');
    if(!mapping){ return []; }
    return mapping.map(({ record: item, dataSetId, dataSetTitle, sourceIndex, graphIndex }) => ({
      ...item,
      dataSetIndex: sourceIndex,
      graphDataSetIndex: graphIndex,
      dataSetId,
      dataSetTitle
    }));
  }

  function prismRocSeriesStyles(info){
    const styles = Array.isArray(info?.seriesStyles) ? info.seriesStyles : [];
    const labels = new Map((Array.isArray(info?.seriesLegendLabels) ? info.seriesLegendLabels : [])
      .filter(item => Number.isInteger(item?.dataSetIndex) && String(item?.label || '').trim())
      .map(item => [item.dataSetIndex, String(item.label).trim()]));
    if(info?.sourceReferences?.datasets?.length === 1 && !labels.has(0) && info.labels?.yLabel){
      labels.set(0, normalizePrismString(info.labels.yLabel));
    }
    const count = styles.reduce((max, style) => Math.max(max, style.dataSetIndex + 1), 0);
    const ids = Array.from({ length: count }, (_, index) => `roc:${index}`);
    const titles = ids.map((_, index) => labels.get(index) || `ROC series ${index + 1}`);
    const normalized = prismSeriesStyles(info, { inputDataSets: ids, inputDataSetTitles: titles }, ids, titles, 'xy');
    return normalized.map(style => ({
      ...style,
      ...(labels.has(style.dataSetIndex) ? { legendLabel: labels.get(style.dataSetIndex) } : {}),
      role: info.referenceSeriesIndexes?.includes(style.dataSetIndex) ? 'reference' : 'data'
    }));
  }

  function projectPrismCategoricalSeparators(info,graphSheet,dataSetIds,tableFormat,seriesPlotTypes){
    // Only the verified one-plot-per-column source profile establishes an
    // unambiguous categorical ordinal. Grouped/sparse/row-category profiles
    // require their own source-qualified evidence rather than guessed indices.
    if(tableFormat !== 'column' || info.columnFlipAxes === true
      || info.columnRowsAsGroups) return [];
    const marks = info.axisPresentation?.x?.categoricalSeparatorMarks || [];
    const range = info.axisRanges?.x;
    const ids = (graphSheet?.inputDataSets || []).map(prismInputDataSetId);
    if(!marks.length || ids.length !== dataSetIds.length || !ids.length
      || ids.some((id,i) => !id || id !== dataSetIds[i])
      || new Set(ids).size !== ids.length
      || range?.min !== 1 || range?.max !== ids.length || range?.majorTickInterval !== 1
      || seriesPlotTypes.length !== ids.length
      || !seriesPlotTypes.every((plot,i) => plot.dataSetIndex === i)) return [];
    return marks.flatMap(({afterOrdinal,lineThicknessCode,...style}) => {
      const thickness = prismPlotLineThickness(lineThicknessCode);
      return thickness && afterOrdinal > 0 && afterOrdinal < ids.length
        ? [{...style,before:[afterOrdinal-1],after:[afterOrdinal],
          lineWidth:prismThicknessToCssPixels(thickness.points)}] : [];
    });
  }

  function prismGraphStyle(info, graphSheet, dataSetIds = [], dataSetTitles = [], tableFormat = '', columnGraphType = ''){
    if(!info){
      return null;
    }
    const labels = verifiedPrismGraphLabels(info);
    // Legacy PZFX templates do not carry the later property-tree color fields.
    // Prism's native default for graph text and axes is black; use it only when
    // the graph has a decoded presentation but the legacy color field is absent.
    const hasDecodedGraphPresentation = !!(info.axisGeometry || info.axisRanges
      || info.axisTextStyles || info.seriesStyles?.length || info.titleTextObjects?.length);
    const fontColor = info.colors?.fontColor || (hasDecodedGraphPresentation ? '#000000' : '');
    const axisColor = info.axisPresentation?.stroke || info.colors?.axisColor || (hasDecodedGraphPresentation ? '#000000' : '');
    const seriesStyles = columnGraphType === 'roc'
      ? prismRocSeriesStyles(info)
      : prismSeriesStyles(info, graphSheet, dataSetIds, dataSetTitles, tableFormat, columnGraphType);
    const nativePlotStyles = prismNativePlotStyles(info, graphSheet, columnGraphType);
    const pieSlices = Array.isArray(info.pieSlices) ? info.pieSlices : null;
    const seriesPlotTypes = prismSeriesPlotModes(info, graphSheet, dataSetIds, dataSetTitles, columnGraphType);
    // Horizontal Column plots store category centers in native coordinates
    // increasing upwards. Compare them in projected dataset order.
    const centers = ['column', 'grouped'].includes(tableFormat) && info.columnFlipAxes === true && !info.columnRowsAsGroups
      ? seriesPlotTypes.slice().sort((a, b) => a.dataSetIndex - b.dataSetIndex)
        .map(plot => plot.categoryPosition) : [];
    const categoriesBottomUp = centers.length > 1 && centers.length === dataSetIds.length
      && centers.every((center, i) => center > 0 && (i === 0 || (tableFormat === 'grouped'
        && ['stacked','superimposed'].includes(info.columnGroupLayout)
        ? center === centers[i - 1] : center > centers[i - 1])));
    const seriesConnections = prismSeriesConnections(info, graphSheet, dataSetIds, dataSetTitles, tableFormat);
    const whiskerRules = prismSeriesRecordMap(info, info.boxWhiskerRules || [], graphSheet, dataSetIds, dataSetTitles)
      ?.map(item => item.record.rule) || [];
    const whiskerRule = whiskerRules.length && whiskerRules[0]
      && whiskerRules.every(rule => rule === whiskerRules[0]) ? whiskerRules[0] : null;

    const graphSeriesCount = prismSourceModel.resolveGraphRecordInputs(info, graphSheet)?.length || 0;
    const graphType = (tableFormat === 'parts_of_whole' ? info.partsOfWholeGraphType : '') || columnGraphType || '';
    const commonPlotSetting = values => values.length === graphSeriesCount && values.length
      && values[0] && values.every(value => value === values[0]) ? values[0] : null;
    const columnSummaries = graphType === 'strip' && tableFormat === 'column'
      ? seriesPlotTypes.map(item => item.columnSummary) : graphType === 'strip' && tableFormat === 'grouped'
        ? seriesPlotTypes.map(item => info.nativeGraphPresentation === 'grouped-individual-values-with-mean-sd'
          ? 'mean-sd' : item.groupedSummary) : [];
    const columnSummary = commonPlotSetting(columnSummaries);
    const barSummary = info.nativeGraphPresentation === 'matched-column-rows-with-bars'
      ? 'mean-point' : graphType === 'bar' && ['column', 'grouped'].includes(tableFormat)
        ? commonPlotSetting(seriesPlotTypes.map(prismBarPlotSummary)) : null;
    // Error direction belongs to the native plot, independently of the
    // table layout and whether individual observations overlay its bar.
    const barErrorModes = graphType === 'bar' && ['column', 'grouped'].includes(tableFormat)
      ? seriesPlotTypes.map(item => item.mode === 1 && ([2, 5].includes(item.presentationCode)
        || (item.presentationCode === 3 && item.errorCode === 0 && item.barSummary))
        ? ({ 0: 'upper', 2: 'both' }[item.errorDirectionCode] || null) : null) : [];
    const barErrorMode = commonPlotSetting(barErrorModes);
    const axisGeometry = info.axisGeometry || null;
    const graphFrameGeometry = info.graphFrameGeometry || null;
    const axisRanges = info.axisRanges || null;
    const axisMajorTickSpacing = Object.fromEntries(Object.entries(info.axisSemantics || {})
      .filter(([, semantics]) => semantics.majorTickSpacing)
      .map(([axis, semantics]) => [axis, semantics.majorTickSpacing]));
    // The count observation stays in prismGraphBinary, not an ordinary
    // editable count. Carry only the decoded authoring authority into style.
    const axisMinorTickDensity = Object.fromEntries(Object.entries(info.axisSemantics || {})
      .filter(([, semantics]) => semantics.minorTickDensity)
      .map(([axis, { minorTickDensity: { mode, spacing, extent, subdivisions } }]) =>
        [axis, { mode, spacing, extent, ...(mode === 'explicit' ? { subdivisions } : {}) }]));
    const axisScales = info.axisScales || null;
    const axisNumberFormats = info.axisNumberFormats || null;
    const axisTickLengths = info.axisTickLengths || null;
    const axisThickness = info.axisThickness || null;
    const axisFrameGrid = info.axisFrameGrid || null;
    const axisTextStyles = info.axisTextStyles || null;
    const pieBorder = info.pieBorder ? {
      ...(info.pieBorder.inner ? {
        inner: {
          enabled: info.pieBorder.inner.enabled === true,
          color: info.pieBorder.inner.color,
          thickness: {
            ...info.pieBorder.inner.thickness,
            cssPixels: prismThicknessToCssPixels(info.pieBorder.inner.thickness?.points)
          }
        }
      } : {}),
      ...(info.pieBorder.outer ? {
        outer: {
          enabled: info.pieBorder.outer.enabled === true,
          color: info.pieBorder.outer.color,
          thickness: {
            ...info.pieBorder.outer.thickness,
            cssPixels: prismThicknessToCssPixels(info.pieBorder.outer.thickness?.points)
          }
        }
      } : {})
    } : null;
    const pieTotalVisible = typeof info.pieDisplayFlags?.totalVisible === 'boolean'
      ? info.pieDisplayFlags.totalVisible : null;
    if(!labels.title && !labels.xLabel && !labels.yLabel && !fontColor && !axisColor
      && !seriesStyles.length && !seriesPlotTypes.length && !axisGeometry && !axisTickLengths
      && !axisThickness && !axisFrameGrid && !axisTextStyles && !axisRanges && !info.titleTextObjects?.length && !pieSlices?.length
      && !axisScales && !axisNumberFormats && !pieBorder && pieTotalVisible == null
      && typeof info.legendVisible !== 'boolean'){
      return null;
    }
    return {
      sourceSheetName: normalizePrismString(info.sheetName || graphSheet?.title),
      groupLayout: info.columnGroupLayout || undefined,
      ...(tableFormat === 'xy' && seriesPlotTypes.length
        && seriesPlotTypes.every(plot => plot.xyBody === 'area') ? { lineDisplayMode: 'area' } : {}),
      columnSummary,
      ...(graphType==='strip' && info.nativeGraphPresentation==='grouped-superimposed-individual-values-with-medians'
        ? {summaryCenter:'line',stripObservations:true}:{}),
      ...(graphType==='point' && ['column-mean-sd-points','grouped-mean-sd-points'].includes(info.nativeGraphPresentation)
        ? {pointPlot:{summary:'mean-sd',center:'symbol',observations:false,errorMode:'both',
          ...(info.columnSummaryConnectionEnabled?{connectSummaries:true}:{}),
          ...(info.columnSummaryConnectionStyle?{connectionStyle:{
            color:info.columnSummaryConnectionStyle.color,
            thickness:prismThicknessToCssPixels(info.columnSummaryConnectionStyle.points),
            opacity:info.columnSummaryConnectionStyle.opacity,pattern:info.columnSummaryConnectionStyle.pattern
          }}:{})}} : {}),
      barSummary,
      barErrorMode,
      categoriesBottomUp,
      title: labels.title || (info.graphTitleVisible === false ? '' : normalizePrismString(graphSheet?.title || '')),
      graphTitleVisible: info.graphTitleVisible,
      xLabel: labels.xLabel, yLabel: labels.yLabel,
      // Individual text font sizes are retained in prismGraphBinary; there is
      // no validated single graph-wide size. Data-sheet font settings are not
      // necessarily graph settings.
      fontColor: fontColor || undefined,
      axisColor: axisColor || undefined,
      axisPresentation: info.axisPresentation || undefined,
      categoricalSeparators: projectPrismCategoricalSeparators(info,graphSheet,dataSetIds,tableFormat,seriesPlotTypes),
      equationLines: info.equationLines || [],
      axisGeometry,
      graphFrameGeometry,
      axisRanges,
      ...(Object.keys(axisMajorTickSpacing).length ? { axisMajorTickSpacing } : {}),
      ...(Object.keys(axisMinorTickDensity).length ? { axisMinorTickDensity } : {}),
      axisMinorTicks: info.axisMinorTicks || null,
      axisDiscontinuities: info.axisDiscontinuities || null,
      axisScales,
      axisNumberFormats,
      axisOrigins: info.axisOrigins || null,
      axisOriginPlacementOnly: info.axisOriginPlacementOnly === true,
      axisTickLengths,
      axisThickness,
      ...(tableFormat === 'xy' && info.calibratedXYTickPaint ? { calibratedXYTickPaint: info.calibratedXYTickPaint } : {}),
      ...(tableFormat === 'xy' && info.calibratedXYTickPaint && Object.keys(info.axisTitlePositions || {}).length
        ? { axisTitlePositions: info.axisTitlePositions } : {}),
      axisFrameGrid,
      ...(tableFormat === 'xy' && axisFrameGrid?.gridStyle
        ? { gridStyle: { ...axisFrameGrid.gridStyle } } : {}),
      cartesianAxisPresentation: info.cartesianAxisPresentation,
      axisTextStyles,
      axisFontReferences: Array.isArray(info.axisFontReferences) ? info.axisFontReferences : [],
      textObjects: Array.isArray(info.textObjects) ? info.textObjects : [],
      titleTextObjects: Array.isArray(info.titleTextObjects) ? info.titleTextObjects : [],
      seriesLegendLabels: Array.isArray(info.seriesLegendLabels) ? info.seriesLegendLabels : [],
      legendVisible: typeof info.legendVisible === 'boolean' ? info.legendVisible : null,
      coverage: info.coverage ? { ...info.coverage,
        seriesProjection: seriesStyles.length < (info.seriesStyles?.length || 0) ? 'source-only' : 'complete' } : null,
      seriesStyles,
      nativePlotStyles,
      rowLabelSourceIds: normalizePrismString(tableFormat).toLowerCase() === 'xy' ? [] : null,
      ...(graphType === 'stacked' && tableFormat === 'parts_of_whole' ? { stackOrder: 'top-down',
        ...(graphSeriesCount===1&&dataSetIds.length===1&&info.pieStackWidthFraction!=null
          ?{pieStackWidthFraction:info.pieStackWidthFraction}:{}) } : {}),
      pieSlices,
      pieBorder,
      pieTotalVisible,
      seriesPlotTypes,
      seriesConnections,
      whiskerRule,
      datasetPresentation: ['xy', 'survival', 'column', 'grouped'].includes(normalizePrismString(tableFormat).toLowerCase())
        ? buildPrismDatasetPresentation({
            seriesStyles,
            seriesPlotTypes,
            seriesConnections,
            nativePlotStyles,
            observationPresentation: info.observationPresentation
          }, dataSetIds, {
            role: normalizePrismString(tableFormat).toLowerCase() === 'survival'
              ? 'survival-curve' : 'dataset-series',
            family: normalizePrismString(tableFormat).toLowerCase()
          })
        : null,
      tableFormat: normalizePrismString(tableFormat).toLowerCase(),
      graphType: graphType || undefined,
      ...(typeof info.columnFlipAxes === 'boolean' ? { flipAxes: info.columnFlipAxes } : {}),
      columnRowsAsGroups: info.columnRowsAsGroups === true,
      categoricalRowsAsObservations: info.categoricalRowsAsObservations === true,
      connectRows: info.connectRows === true,
      connectionGroups: Array.isArray(info.columnConnectionGroups)
        ? info.columnConnectionGroups.map(group => group.slice()) : null
    };
  }

  function bindPrismObservationLabels(style, model){
    if(!style?.datasetPresentation || model?.tableType !== 'xy') return;
    const selectedSourceRows = new Set();
    const x = model.x?.subcolumns;
    const sourceRowCount = prismCanonicalRowCount(model);
    const unitPosition = (value, axis) => {
      if(value === '' || value == null || !Number.isFinite(Number(value))) return null;
      const range = style.axisRanges?.[axis];
      if(!range || !(range.max > range.min)) return null;
      const scale = style.axisScales?.[axis];
      let coordinate = Number(value);
      if(scale?.type === 'log'){
        if(coordinate <= 0 || !(scale.base > 1)) return null;
        coordinate = Math.log(coordinate) / Math.log(scale.base);
      }
      return (coordinate - range.min) / (range.max - range.min);
    };
    style.datasetPresentation = style.datasetPresentation.map(record => {
      const y = model.ySeries?.[record.index]?.subcolumns;
      if(!record.observations) return record;
      return { ...record, observations: record.observations.map(observation => {
        const sourceLabel = observation.label;
        const label = sourceLabel?.textSource === 'row-title'
          ? { ...sourceLabel, sourceColumn: model.rowTitles?.subcolumns?.length ? 0 : null } : sourceLabel;
        const boundObservation = label === sourceLabel ? observation : { ...observation, label };
        if(label?.sourceRowCount != null && label.sourceRowCount !== sourceRowCount){
          // Partial label lists have not established a source-row join. Keep
          // the native record opaque rather than attaching labels by position.
          const { label: unboundLabel, ...appearance } = observation;
          style.coverage = { ...style.coverage, observationLabels: 'source-only-unresolved-row-join' };
          return appearance;
        }
        if(label?.visible && label.sourceColumn != null){
          const title = prismCanonicalValue(model.rowTitles.subcolumns[0], observation.sourceRowId - 1);
          if(title != null && String(title).trim()) selectedSourceRows.add(observation.sourceRowId);
        }
        if(x?.length !== 1 || y?.length !== 1) return boundObservation;
        if(!label?.position) return boundObservation;
        const row = observation.sourceRowId - 1;
        const px = unitPosition(prismCanonicalValue(x[0], row), 'x');
        const py = unitPosition(prismCanonicalValue(y[0], row), 'primaryY');
        if(px === null || py === null) return boundObservation;
        const { position, ...appearance } = label;
        return { ...observation, label: { ...appearance,
          offset: { relX: position.relX - px, relY: position.relY - (1 - py) } } };
      }) };
    });
    style.rowLabelSourceIds = [...selectedSourceRows];
  }

  // SG04 inspection-only shadow comparison. This is deliberately not an E2
  // component receipt: no editable state, graph archive or native writer sees
  // this report. The hash helper is the same one used by native saveback.
  async function inspectPrismSemanticShadow({ sourceBytes, graphBytes, graphSheetId,
    binaryInfo, sourceIndex, document, style, meta, viewDatasetIds }){
    if(!graphSheetId || !graphBytes || !binaryInfo || !style){
      return { status: 'unavailable', reason: 'no-matched-native-graph' };
    }
    if(!prismGraphSemantics?.build || !prismSemanticProjection?.compare
      || typeof Shared.prismDocument?.sha256 !== 'function'){
      return { status: 'unavailable', reason: 'semantic-or-hash-capability-unavailable' };
    }
    try {
      const graphRecord = sourceIndex?.graphsByUidOrLocator?.get(graphSheetId);
      if(!graphRecord || graphRecord.locator !== graphSheetId){
        return { status: 'unavailable', reason: 'native-graph-identity-unresolved' };
      }
      const [sourceSha256, graphSha256] = await Promise.all([
        Shared.prismDocument.sha256(sourceBytes), Shared.prismDocument.sha256(graphBytes)
      ]);
      const view = prismGraphSemantics.build({
        source: { transport: 'prism', sourceSha256, serializer: 'pcffgra4',
          formatVersion: document.formatVersion,
          prismVersion: document.modifiedBy?.version || document.createdBy?.version,
          platform: document.modifiedBy?.platform || document.createdBy?.platform },
        graph: { uid: graphRecord.uid, locator: graphRecord.locator,
          sourceBinarySha256: graphSha256 },
        sourceIndex, binaryInfo
      });
      return prismSemanticProjection.compare({ view, graphId: graphRecord.uid,
        component: meta?.component, legacyStyle: style,
        datasetPresentation: meta?.prismDatasetPresentation, viewDatasetIds });
    } catch(error){
      // Import remains authoritative even when optional diagnostic evidence
      // is incomplete. Do not expose source observations or internal buffers.
      return { status: 'unavailable', reason: 'semantic-shadow-build-failed',
        code: typeof error?.code === 'string' ? error.code : null };
    }
  }

  function prismBinarySummary(info, graphSheet, dataSetIds = [], dataSetTitles = [], tableFormat = '', columnGraphType = ''){
    if(!info){
      return null;
    }
    return {
      versionedFormat: info.legacyUnclosed8003 ? 'legacy-pcff' : 'pcff',
      coverage: info.coverage || null,
      axesStored: info.axes, // Can be auto-scaled, default, or invisible: not forcibly applied.
      axisRanges: info.axisRanges,
      axisSemantics: info.axisSemantics || null,
      axisMinorTicks: info.axisMinorTicks || null,
      axisDiscontinuities: info.axisDiscontinuities || null,
      axisScales: info.axisScales,
      axisNumberFormats: info.axisNumberFormats,
      axisGeometry: info.axisGeometry,
      graphFrameGeometry: info.graphFrameGeometry || null,
      axisTickLengths: info.axisTickLengths,
      axisThickness: info.axisThickness,
      axisFrameGrid: info.axisFrameGrid,
      cartesianAxisPresentation: info.cartesianAxisPresentation,
      axisTextStyles: info.axisTextStyles,
      axisFontReferences: info.axisFontReferences,
      columnGraphType: columnGraphType || '',
      columnGroupLayout: info.columnGroupLayout || null,
      columnFlipAxes: typeof info.columnFlipAxes === 'boolean' ? info.columnFlipAxes : null,
      columnRowsAsGroups: info.columnRowsAsGroups === true,
      categoricalRowsAsObservations: info.categoricalRowsAsObservations === true,
      connectRows: info.connectRows === true,
      columnConnectionGroups: Array.isArray(info.columnConnectionGroups)
        ? info.columnConnectionGroups.map(group => group.slice()) : null,
      nativeGraphPresentation: info.nativeGraphPresentation || null,
      comparisonPresentation: info.comparisonPresentation || null,
      columnPointMode: info.columnPointMode || '',
      columnPointModes: Array.isArray(info.columnPointModes) ? info.columnPointModes : [],
      seriesStyles: columnGraphType === 'roc'
        ? prismRocSeriesStyles(info)
        : prismSeriesStyles(info, graphSheet, dataSetIds, dataSetTitles, tableFormat),
      nativePlotStyles: prismNativePlotStyles(info, graphSheet, columnGraphType),
      pieSlices: Array.isArray(info.pieSlices) ? info.pieSlices : null,
      pieBorder: info.pieBorder || null,
      seriesPlotTypes: prismSeriesPlotModes(info, graphSheet, dataSetIds, dataSetTitles, columnGraphType),
      seriesConnections: prismSeriesConnections(info, graphSheet, dataSetIds, dataSetTitles, tableFormat),
      textObjects: info.textObjects,
      titleTextObjects: info.titleTextObjects,
      recordCount: info.recordCount
    };
  }

  function hasUnresolvedPrismMatchedPresentation(info){
    const header = info?.graphFamilyEvidence?.evidence?.header;
    return !info?.columnGraphType && header?.familyCodes?.every(code => code === 8)
      && [4, 9].includes(header.presentationCode);
  }

  function prismSourceHasArea(info, plotIds){
    const modes = info?.seriesPlotModes || [];
    return plotIds.length > 0 && plotIds.every(id => {
      const matches = modes.filter(mode => String(mode.plotObjectId) === String(id));
      return matches.length === 1 && matches[0].xyBody === 'area';
    });
  }

  function inferPrismSourceXYGraphType(binaryInfo, sourcePlotIds){
    if(binaryInfo?.connectRows && binaryInfo.columnGraphType) return binaryInfo.columnGraphType;
    if(hasUnresolvedPrismMatchedPresentation(binaryInfo)) return '';
    const plotIds = Array.isArray(sourcePlotIds) ? sourcePlotIds.map(String) : [];
    if(!plotIds.length || new Set(plotIds).size !== plotIds.length) return '';
    const connections = Array.isArray(binaryInfo?.seriesConnections) ? binaryInfo.seriesConnections : [];
    const byPlotId = new Map(connections.map(item => [String(item.plotObjectId), item]));
    if(byPlotId.size !== connections.length || plotIds.some(id =>
      typeof byPlotId.get(id)?.connectLines !== 'boolean')) return '';
    return prismSourceHasArea(binaryInfo, plotIds) || plotIds.some(id => byPlotId.get(id).connectLines) ? 'line' : 'scatter';
  }

  function inferPrismPreferredGraphType(tableFormat, binaryInfo = null, graphSheet = null, dataSetIds = [], dataSetTitles = []){
    const format = normalizePrismString(tableFormat).toLowerCase();
    if(format === 'parts_of_whole') return binaryInfo?.partsOfWholeGraphType || '';
    if(format === 'xy'){
      // Storage is not presentation: Prism can plot an XY table as a
      // categorical distribution. Only its verified typed graph signature
      // establishes that case; replicate counts and connection flags do not.
      if(binaryInfo?.columnGraphType){ return binaryInfo.columnGraphType; }
      if(hasUnresolvedPrismMatchedPresentation(binaryInfo)) return '';
      const connections = prismSeriesConnections(binaryInfo, graphSheet, dataSetIds, dataSetTitles, tableFormat);
      const graphSeriesCount = prismSourceModel.resolveGraphRecordInputs(binaryInfo, graphSheet)?.length || 0;
      if(!graphSeriesCount || connections.length !== graphSeriesCount){
        return '';
      }
      return prismSourceHasArea(binaryInfo, connections.map(series => series.plotObjectId))
        || connections.some(series => series.connectLines) ? 'line' : 'scatter';
    }
    if(format === 'column'){
      if(binaryInfo?.graphFamilyEvidence?.family === 'heatmap'
        && binaryInfo.graphFamilyEvidence.evidence?.rawValueHeatmap) return 'heatmap';
      if(binaryInfo?.columnGraphType){ return binaryInfo.columnGraphType; }
      if(hasUnresolvedPrismMatchedPresentation(binaryInfo)) return '';
      const connections = prismSeriesConnections(binaryInfo, graphSheet, dataSetIds, dataSetTitles, tableFormat);
      const count = prismSourceModel.resolveGraphRecordInputs(binaryInfo, graphSheet)?.length || 0;
      if(count > 0 && connections.length === count && connections.every(series => series.connectLines)){
        return 'line';
      }
      // A Column sheet may be drawn against implicit numeric row positions.
      // This marker-only Cartesian representation uses the SAME source-preserving
      // projection as its connected counterpart; it is not a default Column
      // -> Box fallback. Require complete independent source, plot and axis
      // evidence, including the native row-index axis convention.
      const plots = Array.isArray(binaryInfo?.seriesPlotModes) ? binaryInfo.seriesPlotModes : [];
      const styles = prismSeriesStyles(binaryInfo, graphSheet, dataSetIds, dataSetTitles, 'column');
      const range = binaryInfo?.axisRanges?.x;
      const family = binaryInfo?.graphFamilyEvidence;
      // Two independently witnessed row-index presentations: categorical-width
      // framing, and a numeric automatic row-number axis. Keep the plot and
      // axis profiles coupled; neither flag word nor axis range alone is proof.
      const categoricalFrame = plots.every(item => item.drawFlagsWord === 14
        && (item.presentationFlags & ~0x0040) === 0)
        && range?.min === 0.5 && Number.isInteger(range?.max - 0.5)
        && range.max > range.min && range.tickStart === 1
        && range.majorTickInterval === 1;
      const axis = binaryInfo?.axisSemantics?.x;
      const header = family?.evidence?.header;
      const numericFrame = header?.familyCodes?.length === 2
        && header.familyCodes.every(code => code === 0)
        && header.presentationCode === 1 && header.flags === 0
        && plots.every(item => item.drawFlagsWord === 8
          && item.presentationFlags === 0x0840 && item.errorCode === 0
          && item.errorDirectionCode === 2)
        && axis?.scale?.type === 'linear' && axis.mode === 'automatic'
        && axis.dataExtent?.min === 1 && Number.isInteger(axis.dataExtent.max)
        && axis.dataExtent.max >= 1 && range?.min === 1
        && Number.isInteger(range.max) && range.max >= axis.dataExtent.max
        && range.tickStart === 0 && Number.isInteger(range.majorTickInterval)
        && range.majorTickInterval > 0;
      if(count > 0 && family?.family === 'series'
        && family.evidence?.plotCount === count
        && connections.length === count && plots.length === count && styles.length === count
        && connections.every(item => item.connectLines === false)
        && styles.every(item => item.symbolVisible === true)
        && plots.every(item => item.mode === 0 && item.presentationCode === 2
          && item.individualValues === false && item.xyUncertaintyVisible === false)
        && (categoricalFrame || numericFrame)){
        return 'line';
      }
      return '';
    }
    if(format === 'grouped'){ return binaryInfo?.columnGraphType || ''; }
    return '';
  }

  function describePrismTransformPresentation(graph, plan, info, format, titles){
    if(!graph || !plan || !info) return null;
    if(plan.omittedPlotIds.length){
      // A nonlinear fit is an independently validated overlay, not a series
      // of transformed observations. Preserve the existing fit presentation.
      return format === 'xy' ? { component: 'scatter', graphType: 'scatter', graph } : null;
    }
    const resultToSource = new Map(plan.observedResultDatasetIds.map((id,i) => [id,plan.observedSourceDatasetIds[i]]));
    const inputDataSets = (graph.inputDataSets || []).map(id => resultToSource.get(prismInputDataSetId(id)));
    if(inputDataSets.length !== resultToSource.size || inputDataSets.some(id => !id)
      || new Set(inputDataSets).size !== inputDataSets.length) return null;
    // The existing style adapter expects a source-ordered projection. Reject
    // incompatible order rather than relabel an unrelated physical plot.
    if(inputDataSets.some((id,i) => id !== plan.observedSourceDatasetIds[i])) return null;
    const sourceGraph = { ...graph, inputDataSets, inputDataSetTitles: titles };
    const graphType = inferPrismPreferredGraphType(format, info, sourceGraph, inputDataSets, titles);
    if(prismNativeGraphPresentationIssue(format, info, graphType, plan.observedPlotIds)) return null;
    const component = ['bar','strip','box','violin'].includes(graphType) ? 'box'
      : ['scatter','line'].includes(graphType) ? graphType : '';
    if(!component || (format === 'xy' && plan.transform.target !== 'y' && component === 'box')) return null;
    return { component, graphType, graph: sourceGraph };
  }

  function prismRawTransformComputation(built, plan){
    const sourceCells = built.sourceTable?.sourceCells;
    const headerRows = built.rows.length - (built.meta?.prismSourceMap?.dataRows?.length || 0);
    if(!Array.isArray(sourceCells) || headerRows < 1 || headerRows >= built.rows.length) return null;
    const dataCells = sourceCells.slice(headerRows);
    const roles = Array.from({length: built.rows[0].length}, (_, col) =>
      new Set(dataCells.map(row => row?.[col]?.role).filter(Boolean)));
    const operations = plan.transform.operations || [plan.transform];
    const stages = [];
    const titles = [];
    for(const {target, transformSpec} of operations){
      const cols = roles.flatMap((set,col) => set.size === 1 && set.has(target) ? [col] : []);
      if(!cols.length || roles.some(set => set.size > 1 && set.has(target))) return null;
      const startCol = cols[0], endCol = cols[cols.length-1];
      const protectedCols = Array.from({length:endCol-startCol+1},(_,i)=>startCol+i)
        .filter(col=>!cols.includes(col));
      const transformOptions = { headerRows, startCol, endCol, invalidNumeric: 'missing',
        targetScope: target, ...(protectedCols.length ? {protectedCols} : {}) };
      stages.push({ transformSpec, transformOptions });
      titles.push(transformSpec.type === 'log' && transformSpec.base === 10
        ? `log10(${target.toUpperCase()})` : `Transform ${target.toUpperCase()}`);
    }
    return Shared.linkedDatasets.createRawTransformComputation(stages, titles.join(' + '), plan.transformAnalysisId);
  }

  function prismGraphAppearanceLimitations(info, component, nativeRocGraphPlan=null){
    const limitations = [];
    if(component === 'roc' && info && nativeRocGraphPlan
      && typeof nativeRocGraphPlan.legendVisible !== 'boolean'){
      limitations.push('Native ROC legend visibility is unverified; this native analysis graph is not editable.');
    }else if(component === 'roc' && info && !nativeRocGraphPlan){
      limitations.push('Native ROC legend visibility is unverified; the ordinary legend default is used.');
    }
    if(['scatter', 'line'].includes(component)){
      if(info?.plotOccurrences?.some(plot => plot.role === 'reference'
        && info.identityReferencePlotId !== plot.plotObjectId)){
        limitations.push('Native reference curves are retained in the source file but are not rendered by the ordinary XY graph.');
      }
    }
    return limitations;
  }

  // A single Column dataset is normally summarized. Admit the row plot only
  // with an ordinal X coordinate for each occupied row and a matching bar
  // record, source reference and linear frame. Never infer it from the title.
  function prismRowBarPlan(index, graph, info, sheetId){
    const evidence = info?.graphFamilyEvidence?.evidence;
    const header = evidence?.header;
    const plot = info?.plotOccurrences?.[0];
    const x = info?.axisRanges?.x;
    const extent = info?.axisSemantics?.x?.dataExtent;
    if(header?.familyCodes?.join(',') !== '0,0' || header.presentationCode !== 1 || header.flags !== 4
      || info.columnGraphType || evidence.plotCount !== 1 || info.plotOccurrences?.length !== 1
      || plot?.role !== 'dataset' || plot.mode !== 0 || plot.presentationCode !== 2
      || plot.presentationFlags !== 0x800 || plot.errorCode !== 0 || plot.drawFlags !== 8
      || plot.symbolVisible !== false || plot.connectLines !== false || plot.dataSetIndex !== 0
      || info.axisScales?.x?.type !== 'linear' || info.axisScales?.primaryY?.type !== 'linear'
      || x?.manual !== false || x.min !== 0.5 || x.majorTickInterval !== 1 || x.tickStart !== 1
      || extent?.min !== 1 || extent.max < 2 || extent.max + 0.5 !== x.max) return null;
    const lineage = prismSourceModel.resolveGraphLineage(index,graph.id);
    if(lineage.status !== 'source' || lineage.sourceTableOwners.length !== 1 || lineage.inputs.length !== 1) return null;
    const table = index.tablesByUid.get(lineage.sourceTableOwners[0]);
    if(table?.kind !== 'source' || table.sheetUid !== sheetId || table.format !== 'column'
      || table.raw.dataFormat !== 'y_single' || table.datasetUids.length !== 1) return null;
    const id = table.datasetUids[0];
    const dataset = index.datasetsByUid.get(id);
    const rep = dataset?.metadata?.replicates?.[0];
    if(lineage.inputs[0].datasetUid !== id || dataset?.fenID !== plot.nativeDataSetId
      || dataset.metadata.replicates?.length !== 1 || rep?.valueType !== 'real'
      || rep.firstRow !== 0 || rep.lastRow + 1 !== extent.max) return null;
    const presentation = prismBarPresentation(info,graph,id,'rows');
    return presentation && { graphId:graph.id, sourceSheetId:sheetId, sourceTableUid:table.uid,
      sourceDatasetIds:[id], presentation };
  }

  function prismBarPresentation(info,graph,datasetId,basis){
    const plots = prismNativePlotStyles(info,graph);
    const plot = plots[0];
    const occurrence = info?.plotOccurrences?.[0];
    if(plots.length !== 1 || plot.graphDataSetId !== datasetId || info.plotOccurrences?.length !== 1
      || occurrence?.plotObjectId !== plot.plotObjectId || occurrence.connectLines !== false
      || !plot.style.fillColorMirrorsAgree || !plot.style.fillColor?.hex
      || typeof info.legendVisible !== 'boolean') return null;
    if(basis === 'centers' && (info.seriesBodyFamily !== 'bar' || occurrence.mode !== 0
      || occurrence.presentationCode !== 3 || occurrence.drawFlags !== 14 || occurrence.errorCode !== 0)) return null;
    const label = info.seriesLegendLabels?.find(item=>String(item.plotObjectId) === String(plot.plotObjectId));
    // The ordinal profile spans one full unit per observation (80% body).
    // Categorical result plots use the standard half-body gap at both ends.
    return { basis, gap:basis === 'rows' ? 25 : 50, ends:basis === 'rows' ? 12.5 : 50,
      legend:label?.label || plot.graphDataSetTitle, visible:info.legendVisible,
      fill:plot.style.fillColor.hex, opacity:plot.style.fillColor.opacity };
  }

  function prismNativeGraphPresentationIssue(tableFormat, binaryInfo, graphType = '', sourcePlotIds = null,
    recomputedPlotIds = [], nativeRocGraphPlan = null, sourceDataFormat = ''){
    // This is the one admission contract used by native graph inventory and
    // editable import. A readable source table is never proof of a graph.
    if(!binaryInfo?.graphFamilyEvidence?.evidence){
      return 'The native graph binary is missing or unreadable. Source observations remain available, but no Graphitix graph can be inferred from them.';
    }
    if(graphType === 'roc'){
      const rocLegendIssue = prismAnalyses?.nativeRocLegendControlIssue?.(nativeRocGraphPlan);
      if(rocLegendIssue) return rocLegendIssue;
    }
    const format = normalizePrismString(tableFormat).toLowerCase();
    // A Parts-of-Whole source table does NOT imply a pie chart: its native
    // 0x80D6 object must independently specify pie/donut/stacked geometry.
    if(format === 'parts_of_whole' && !binaryInfo.partsOfWholeGraphType){
      return 'This native Parts-of-Whole graph uses a presentation not supported by the Pie component (for example a percentage-dot matrix). Original source observations are preserved; a pie chart would change the graph meaning.';
    }
    const header = binaryInfo.graphFamilyEvidence?.evidence?.header;
    const projectedPlotIds = Array.isArray(sourcePlotIds) ? sourcePlotIds.map(String) : null;
    const sourcePlotSet = projectedPlotIds ? new Set(projectedPlotIds) : null;
    const nativePlots = binaryInfo.graphFamilyEvidence.evidence.plotCount;
    const recomputed = new Set(recomputedPlotIds.map(String));
    const occurrences = binaryInfo.plotOccurrences;
    if(format === 'column' && graphType === 'heatmap'){
      const heatmap = binaryInfo.graphFamilyEvidence.evidence.rawValueHeatmap;
      const references = binaryInfo.sourceReferences;
      const plots = Array.isArray(occurrences) ? occurrences : [];
      if(binaryInfo.graphFamilyEvidence.family !== 'heatmap' || !heatmap
        || sourceDataFormat !== 'y_single'
        || references?.status !== 'present'
        || !Array.isArray(references.ids) || references.ids.length !== heatmap.columns
        || references.ids.some((id, index) => id !== heatmap.sourceDataSetIds[index])
        || plots.length !== heatmap.columns
        || plots.some((plot, index) => String(plot.plotObjectId) !== String(heatmap.plotObjectIds[index])
          || plot.dataSetIndex !== index || plot.nativeDataSetId !== heatmap.sourceDataSetIds[index]
          || plot.role !== 'dataset')
        || (sourcePlotSet && (sourcePlotSet.size !== heatmap.columns
          || heatmap.plotObjectIds.some(id => !sourcePlotSet.has(String(id)))))){
        return 'The native raw Heatmap profile is incomplete or does not bind every matrix column to its source dataset.';
      }
      return 'Raw Heatmap column ticks, inward color bar ticks and native title placement require ordinary Heatmap support.';
    }
    // Partial decoding is admissible only when the independently verified
    // analysis plan accounts for every omitted plot, with no overlapping or
    // unbound identities. Do not treat a partially decoded ordinary graph
    // as a complete one or infer its presentation from its source table.
    const allowIndividual = !!sourcePlotSet && recomputed.size > 0
      && recomputed.size === recomputedPlotIds.length
      && Array.isArray(occurrences) && occurrences.length === nativePlots
      && new Set(occurrences.map(plot => String(plot.plotObjectId))).size === nativePlots
      && sourcePlotSet.size + recomputed.size === nativePlots
      && occurrences.every(plot => {
        const id = String(plot.plotObjectId);
        return plot.role === 'dataset' && (sourcePlotSet.has(id)
          ? !recomputed.has(id) : recomputed.has(id) && plot.generatedCurveBand === true);
      });
    const selectedModes = prismPlotModesForProjection(binaryInfo, projectedPlotIds, allowIndividual);
    const hasModeCollection = selectedModes !== null;
    const modes = selectedModes || [];
    const sourceBacked = ['xy', 'column', 'grouped', 'survival'].includes(format);
    if(sourceBacked){
      if(!Number.isInteger(nativePlots) || nativePlots < 1
        || !hasModeCollection || !modes.length){
        return 'The native graph has no verified source-backed plot records. Its data table is available, but a default graph presentation cannot replace missing or undecodable native plots.';
      }
      if(sourcePlotSet && (sourcePlotSet.size !== projectedPlotIds.length
        || modes.length !== sourcePlotSet.size)){
        return 'The native graph does not contain a complete, verified plot projection for its source observations.';
      }
      if(new Set(modes.map(plot => plot.plotObjectId)).size !== modes.length){
        return 'The native graph has ambiguous source-backed plot identities; no editable presentation can be authorized.';
      }
      if(['column', 'grouped'].includes(format)
        && (!Array.isArray(binaryInfo.seriesStyles) || !binaryInfo.seriesStyles.length)){
        return 'The native categorical plot styles could not be verified, so the graph family cannot be established from its source table.';
      }
    }
    if(['column', 'grouped'].includes(format) && modes.some(plot => plot.rangeBody === true)){
      return 'The native min-to-max floating body is not an ordinary quartile box. The source observations are retained; this range presentation is not supported.';
    }
    if(['column', 'grouped', 'xy'].includes(format) && binaryInfo.columnGraphType === 'box'){
      const rules = binaryInfo.boxWhiskerRules || [];
      const indices = new Set(rules.map(item => item.dataSetIndex));
      if(rules.length !== nativePlots || indices.size !== nativePlots
        || !modes.every(mode => indices.has(mode.dataSetIndex))
        || !rules.every(item => item.rule && item.rule === rules[0].rule
          && item.outliersOnly === rules[0].outliersOnly)
        || !binaryInfo.columnPointMode){
        return 'The native Box graph has mixed or unverified whisker rules or point display. A single graph-wide rule cannot preserve this presentation.';
      }
      if(binaryInfo.columnPointMode === 'outliers' && binaryInfo.coverage?.fields?.markerShapes !== 'decoded'){
        return 'The native Box graph uses unsupported outlier symbols. The source observations are retained.';
      }
    }
    if(format === 'column' && header?.familyCodes?.every(code => code === 7)
      && modes.every(plot => plot.mode === 1 && plot.presentationCode === 4)
      && !(graphType==='point' && binaryInfo.nativeGraphPresentation==='column-mean-sd-points')){
      return 'The native categorical mean/error presentation requires a source-preserving summary-only graph. Replicate-row Line tracks would misrepresent the categories.';
    }
    if(format === 'survival' && header?.familyCodes?.every(code => code === 0)){
      if([16, 17, 18, 19].includes(header.presentationCode)){
        return 'The native cumulative-event curve cannot be represented by the ordinary survival-probability curve. The event-time source is retained.';
      }
      if([12, 13, 14].includes(header.presentationCode)){
        return 'The native survival connection or event-marker presentation is not supported by the ordinary Kaplan-Meier staircase renderer.';
      }
    }
    if(format === 'xy' && modes.some(plot => plot.xyBody === 'spikes')){
      return 'The native XY spikes require an ordinary baseline-to-value stem presentation; error bars alone would change the graph meaning.';
    }
    if(format === 'xy' && modes.some(plot => plot.xyBody === 'area')
      && (!modes.every(plot => plot.xyBody === 'area') || graphType !== 'line')){
      return 'The native XY graph mixes filled and unfilled bodies that cannot be represented by the ordinary Line area mode.';
    }
    if(format === 'xy' && modes.some(plot => plot.xyBody === 'area')
      && !modes.every(plot => plot.areaProfile && (binaryInfo.seriesStyles || []).some(style =>
        style.plotObjectId === plot.plotObjectId && style.dataSetIndex === plot.dataSetIndex
        && style.fillColorMirrorsAgree === true && /^#[0-9a-f]{6}$/i.test(style.fillColor?.hex || '')
        && Number.isFinite(style.fillColor.opacity) && style.fillColor.opacity >= 0 && style.fillColor.opacity <= 1))){
      return 'The native Area graph uses unverified fill styling; the original source is preserved.';
    }
    if(format === 'grouped' && header?.familyCodes?.every(code => code === 1)
      && header.presentationCode === 3 && binaryInfo.columnGraphType === 'strip'
      && modes.some(plot => plot.presentationFlags === 0x0800)
      && modes.some(plot => plot.presentationFlags === 0)
      && modes.every(plot => plot.mode === 1 && plot.presentationCode === 3
        && plot.errorCode === 0 && [8, 10].includes(plot.drawFlags))){
      return 'The native grouped graph contains section-specific categorical plot arrangements that cannot be represented by an ordinary two-factor Strip layout.';
    }
    if(format === 'grouped' && !binaryInfo.columnGraphType){
      return 'The native Grouped graph presentation could not be verified from its plot family, drawing modes, and arrangement. Its source data remain available, but substituting default grouped points or bars would change the plot meaning.';
    }
    // The 0x0013 header is not sufficient to prove a Column mark family.
    // Graphs containing overlaid points legitimately use a Strip body for a
    // Bar presentation; all other tested categorical families agree exactly.
    if(['column', 'grouped'].includes(format) && binaryInfo.columnGraphType){
      const familyEvidence = binaryInfo.seriesBodyEvidence;
      const families = familyEvidence?.families || [];
      const expected = binaryInfo.columnGraphType;
      if(familyEvidence?.status === 'invalid' || (families.length
        && !families.every(family => expected === 'bar'
          ? ['bar', 'strip'].includes(family) : family === expected))){
        return 'The native categorical graph header and source-backed series bodies do not establish a compatible mark family. The original observations remain available.';
      }
    }
    // Each native XY plot must supply its own verified 0x8028 connection
    // state before Graphitix can choose Line versus Scatter. A malformed
    // connection record must not silently become an unconnected series.
    // Categorical plots already verified by the typed family decoder use
    // their own separate presentation contract.
    if(format === 'xy' && !binaryInfo.columnGraphType
      && binaryInfo.graphFamilyEvidence?.evidence?.plotCount > 0){
      const connections = Array.isArray(binaryInfo.seriesConnections)
        ? binaryInfo.seriesConnections.filter(connection => !sourcePlotSet
          || sourcePlotSet.has(String(connection.plotObjectId))) : [];
      const byPlotId = new Map(connections
        .map(connection => [connection.plotObjectId, connection]));
      if(byPlotId.size !== connections.length
        || new Set(modes.map(plot => plot.plotObjectId)).size !== modes.length
        || modes.some(plot => !byPlotId.has(plot.plotObjectId)
          || typeof byPlotId.get(plot.plotObjectId)?.connectLines !== 'boolean')){
        return 'The native XY graph has incomplete or contradictory per-series connection records. Its line-versus-points presentation cannot be verified; source observations are retained.';
      }
      // The same enabled native line can join individual replicate tracks or
      // the per-X means. Only that plot's validated 0x009c style establishes
      // the target; otherwise the legacy Line fallback would invent one.
      if(modes.some(plot => plot.mode === 0 && plot.presentationCode === 2
        && plot.individualValues === true
        && byPlotId.get(plot.plotObjectId).connectLines
        && !['means', 'replicates'].includes(plot.xyIndividualConnection))){
        return 'The native XY graph connects individual observations, but its per-series connection target could not be verified. Graphitix cannot determine whether Prism connects replicates or their means. The source observations remain available without an invented connection topology.';
      }
    }
    // This one-series native Column profile does not identify a bar, dot or
    // summary family. It has neither marker nor connection evidence. Falling
    // back to Box can silently replace a prebinned chart with a summary;
    // Histogram currently bins observations and cannot consume bin counts.
    // Reject the ambiguous presentation, preserving the original source table.
    const unresolvedOneSeries = format === 'column' && !binaryInfo.columnGraphType
      && header?.familyCodes?.length === 2
      && header.familyCodes[0] === 0 && header.familyCodes[1] === 0
      && header.flags === 4
      && binaryInfo.graphFamilyEvidence?.evidence?.plotCount === 1
      && modes.length === 1 && modes[0].mode === 0
      && modes[0].presentationCode === 2 && modes[0].drawFlags === 8
      && binaryInfo.seriesConnections?.length === 1
      && binaryInfo.seriesConnections[0].connectLines === false
      && binaryInfo.seriesStyles?.length === 1
      && binaryInfo.seriesStyles[0].symbolVisible === false;
    if(unresolvedOneSeries && graphType !== 'row-bars'){
      return 'This native Column graph has an unresolved one-series presentation. Box would substitute a summary for the native marks; Histogram requires individual observations rather than precomputed bin counts. The source table is preserved, but this graph cannot yet be rendered faithfully.';
    }
    // Some paired categorical graphs mix raw observations and mean/error
    // overlays. No existing Box connection or summary mode can reproduce that
    // combination with the correct subject and uncertainty identities.
    if(format === 'column' && header?.familyCodes?.[0] === 8
      && header.familyCodes[1] === 8 && !binaryInfo.columnGraphType
      && modes.some(item => item.xyUncertaintyVisible === true)){
      return 'This paired native graph mixes subject connections and uncertainty overlays. Its source table remains available, but the existing Box graph cannot reproduce these combined presentation semantics.';
    }
    if(format === 'xy' && !graphType){
      return 'The native XY graph has no verified connection or categorical presentation type. The source table cannot authorize a default Scatter or Line graph.';
    }
    if(format === 'column' && !graphType){
      return 'The native Column graph type could not be verified from its plot and presentation records. Source values cannot authorize an arbitrary Box or Bar graph.';
    }
    return '';
  }

  function resolvePrismGraphTypeSource(tableFormat, binaryInfo, graphType){
    if(!graphType){ return ''; }
    const format = normalizePrismString(tableFormat).toLowerCase();
    if(graphType === 'heatmap' && binaryInfo?.graphFamilyEvidence?.evidence?.rawValueHeatmap){
      return 'raw-heatmap-record-profile';
    }
    if(binaryInfo?.columnGraphType || (format === 'parts_of_whole' && binaryInfo?.partsOfWholeGraphType)){
      return 'pcff-record';
    }
    return format === 'xy' || format === 'column' ? 'series-connections' : '';
  }

  function inferPrismPreferredPointMode(tableFormat, binaryInfo = null){
    const format = normalizePrismString(tableFormat).toLowerCase();
    if(format !== 'column' && format !== 'grouped' && !(format === 'xy' && binaryInfo?.columnGraphType)){
      return '';
    }
    return binaryInfo?.columnPointMode || '';
  }


  function prismXmlLocalName(node){
    const rawName = node?.localName || node?.nodeName || '';
    const text = String(rawName || '');
    const colon = text.indexOf(':');
    return colon >= 0 ? text.slice(colon + 1) : text;
  }

  function prismXmlAttribute(node, name){
    if(!node || typeof node.getAttribute !== 'function' || !name){
      return '';
    }
    const direct = node.getAttribute(name);
    if(direct != null){
      return direct;
    }
    const target = String(name).toLowerCase();
    const attrs = node.attributes || [];
    for(let i = 0; i < attrs.length; i += 1){
      const attr = attrs[i];
      const attrName = prismXmlLocalName(attr).toLowerCase();
      if(attrName === target){
        return attr.value || '';
      }
    }
    return '';
  }

  function prismXmlChildren(node, localName){
    if(!node || !node.childNodes){
      return [];
    }
    const target = localName ? String(localName).toLowerCase() : '';
    const children = [];
    for(let i = 0; i < node.childNodes.length; i += 1){
      const child = node.childNodes[i];
      if(!child || child.nodeType !== 1){
        continue;
      }
      if(target && prismXmlLocalName(child).toLowerCase() !== target){
        continue;
      }
      children.push(child);
    }
    return children;
  }

  function prismXmlDescendants(node, localNames){
    if(!node || typeof node.getElementsByTagName !== 'function'){
      return [];
    }
    const names = Array.isArray(localNames) ? localNames : [localNames];
    const wanted = new Set(names.filter(Boolean).map(name => String(name).toLowerCase()));
    const matches = [];
    const all = node.getElementsByTagName('*');
    for(let i = 0; i < all.length; i += 1){
      const element = all[i];
      if(!wanted.size || wanted.has(prismXmlLocalName(element).toLowerCase())){
        matches.push(element);
      }
    }
    return matches;
  }

  function prismXmlFirstChild(node, localName){
    return prismXmlChildren(node, localName)[0] || null;
  }

  function prismXmlDirectText(node){
    if(!node){
      return '';
    }
    return normalizePrismString(node.textContent || '');
  }

  function prismXmlChildText(node, localName){
    return prismXmlDirectText(prismXmlFirstChild(node, localName));
  }

  function parsePrismXmlText(xmlText, sourceLabel){
    if(typeof global.DOMParser !== 'function'){
      throw new Error('XML parser unavailable in this environment');
    }
    const parser = new global.DOMParser();
    const doc = parser.parseFromString(String(xmlText || ''), 'application/xml');
    const parserErrors = prismXmlDescendants(doc, 'parsererror');
    if(parserErrors.length){
      const message = prismXmlDirectText(parserErrors[0]) || 'Invalid XML';
      throw new Error(`${sourceLabel || 'Prism XML'} parse error: ${message}`);
    }
    return doc;
  }

  function decodeUtf8Bytes(bytes){
    const source = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    if(typeof global.TextDecoder === 'function'){
      return new global.TextDecoder('utf-8').decode(source);
    }
    let text = '';
    for(let i = 0; i < source.length; i += 1){
      text += String.fromCharCode(source[i]);
    }
    return text;
  }

  function findPzfxXmlDocumentEnd(source){
    const isText = typeof source === 'string';
    const length = source?.length || 0;
    const codeAt = index => isText ? source.charCodeAt(index) : source[index];
    const startsWith = (index, value) => {
      if(index < 0 || index + value.length > length) return false;
      for(let offset = 0; offset < value.length; offset += 1){
        if(codeAt(index + offset) !== value.charCodeAt(offset)) return false;
      }
      return true;
    };
    const findSequence = (value, start) => {
      for(let index = start; index + value.length <= length; index += 1){
        if(startsWith(index, value)) return index;
      }
      return -1;
    };
    const isWhitespace = code => code === 0x20 || code === 0x09 || code === 0x0A || code === 0x0D;
    const findMarkupEnd = (start, declaration = false) => {
      let quote = 0;
      let subsetDepth = 0;
      for(let index = start; index < length; index += 1){
        const code = codeAt(index);
        if(quote){
          if(code === quote) quote = 0;
          continue;
        }
        if(declaration && startsWith(index, '<!--')){
          const commentEnd = findSequence('-->', index + 4);
          if(commentEnd < 0) return -1;
          index = commentEnd + 2;
          continue;
        }
        if(code === 0x22 || code === 0x27){
          quote = code;
        }else if(declaration && code === 0x5B){
          subsetDepth += 1;
        }else if(declaration && code === 0x5D && subsetDepth > 0){
          subsetDepth -= 1;
        }else if(code === 0x3E && subsetDepth === 0){
          return index + 1;
        }
      }
      return -1;
    };

    let cursor = 0;
    if(!isText && length >= 3 && codeAt(0) === 0xEF && codeAt(1) === 0xBB && codeAt(2) === 0xBF){
      cursor = 3;
    }else if(isText && codeAt(0) === 0xFEFF){
      cursor = 1;
    }
    const elements = [];
    let rootSeen = false;
    while(cursor < length){
      if(codeAt(cursor) !== 0x3C){
        if(!rootSeen && !isWhitespace(codeAt(cursor))) return -1;
        cursor += 1;
        continue;
      }
      if(startsWith(cursor, '<!--')){
        const end = findSequence('-->', cursor + 4);
        if(end < 0) return -1;
        cursor = end + 3;
        continue;
      }
      if(startsWith(cursor, '<?')){
        const end = findSequence('?>', cursor + 2);
        if(end < 0) return -1;
        cursor = end + 2;
        continue;
      }
      if(startsWith(cursor, '<![CDATA[')){
        if(!elements.length) return -1;
        const end = findSequence(']]>', cursor + 9);
        if(end < 0) return -1;
        cursor = end + 3;
        continue;
      }
      if(startsWith(cursor, '<!')){
        if(rootSeen) return -1;
        const end = findMarkupEnd(cursor + 2, true);
        if(end < 0) return -1;
        cursor = end;
        continue;
      }

      const closing = codeAt(cursor + 1) === 0x2F;
      const nameStart = cursor + (closing ? 2 : 1);
      let nameEnd = nameStart;
      while(nameEnd < length && !isWhitespace(codeAt(nameEnd))
        && codeAt(nameEnd) !== 0x2F && codeAt(nameEnd) !== 0x3E){
        nameEnd += 1;
      }
      if(nameEnd === nameStart) return -1;
      let name = '';
      for(let index = nameStart; index < nameEnd; index += 1){
        name += String.fromCharCode(codeAt(index));
      }
      const end = findMarkupEnd(nameEnd);
      if(end < 0) return -1;
      if(closing){
        if(elements.pop() !== name) return -1;
        cursor = end;
        if(rootSeen && !elements.length){
          while(cursor < length && isWhitespace(codeAt(cursor))) cursor += 1;
          return cursor;
        }
        continue;
      }

      if(!elements.length){
        if(rootSeen) return -1;
        rootSeen = true;
      }
      let last = end - 2;
      while(last >= nameEnd && isWhitespace(codeAt(last))) last -= 1;
      const selfClosing = codeAt(last) === 0x2F;
      if(!selfClosing){
        elements.push(name);
      }else if(elements.length === 0){
        let documentEnd = end;
        while(documentEnd < length && isWhitespace(codeAt(documentEnd))) documentEnd += 1;
        return documentEnd;
      }
      cursor = end;
    }
    return -1;
  }

  function extractPzfxXmlAndOpaquePayload(input){
    if(typeof input === 'string'){
      const xmlEnd = findPzfxXmlDocumentEnd(input);
      const xmlText = xmlEnd >= 0 ? input.slice(0, xmlEnd) : input;
      return {
        xmlText,
        opaqueBytes: new Uint8Array(0),
        xmlByteLength: xmlText.length,
        hasXmlDocument: xmlEnd >= 0,
        encoding: 'utf-8',
        encodeXmlText: value => new TextEncoder().encode(String(value ?? ''))
      };
    }
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input || []);
    const detectUtf16 = () => {
      if(bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return { littleEndian: true, bomBytes: 2 };
      if(bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return { littleEndian: false, bomBytes: 2 };
      if(bytes.length >= 4 && bytes[0] === 0x3c && bytes[1] === 0x00) return { littleEndian: true, bomBytes: 0 };
      if(bytes.length >= 4 && bytes[0] === 0x00 && bytes[1] === 0x3c) return { littleEndian: false, bomBytes: 0 };
      return null;
    };
    const utf16 = detectUtf16();
    if(utf16){
      const body = bytes.subarray(utf16.bomBytes);
      let text = '';
      for(let index = 0; index + 1 < body.length; index += 2){
        const code = utf16.littleEndian
          ? body[index] | (body[index + 1] << 8)
          : (body[index] << 8) | body[index + 1];
        text += String.fromCharCode(code);
      }
      const textEnd = findPzfxXmlDocumentEnd(text);
      const xmlText = textEnd >= 0 ? text.slice(0, textEnd) : text;
      const encodeXmlText = value => {
        const source = String(value ?? '');
        const result = new Uint8Array(utf16.bomBytes + source.length * 2);
        if(utf16.bomBytes){
          result[0] = utf16.littleEndian ? 0xff : 0xfe;
          result[1] = utf16.littleEndian ? 0xfe : 0xff;
        }
        for(let index = 0; index < source.length; index += 1){
          const code = source.charCodeAt(index);
          const offset = utf16.bomBytes + index * 2;
          if(utf16.littleEndian){ result[offset] = code & 0xff; result[offset + 1] = code >>> 8; }
          else { result[offset] = code >>> 8; result[offset + 1] = code & 0xff; }
        }
        return result;
      };
      const xmlBytes = encodeXmlText(xmlText);
      return {
        xmlText,
        opaqueBytes: xmlBytes.length < bytes.length ? bytes.subarray(xmlBytes.length) : new Uint8Array(0),
        xmlByteLength: xmlBytes.length,
        hasXmlDocument: textEnd >= 0,
        encoding: utf16.littleEndian ? 'utf-16le' : 'utf-16be',
        encodeXmlText
      };
    }
    const detectedEnd = findPzfxXmlDocumentEnd(bytes);
    const xmlEnd = detectedEnd >= 0 ? detectedEnd : bytes.length;
    const xmlBytes = bytes.subarray(0, xmlEnd);
    const opaqueBytes = xmlEnd < bytes.length ? bytes.subarray(xmlEnd) : new Uint8Array(0);
    return {
      xmlText: decodeUtf8Bytes(xmlBytes),
      opaqueBytes,
      xmlByteLength: xmlEnd,
      hasXmlDocument: detectedEnd >= 0,
      encoding: 'utf-8',
      encodeXmlText: value => new TextEncoder().encode(String(value ?? ''))
    };
  }
  tableImport.extractPzfxXmlAndOpaquePayload = extractPzfxXmlAndOpaquePayload;

  function isPzfxSummaryFormat(formatKey){
    return prismSourceModel.describeTableDataFormat(
      canonicalizePzfxDataFormat(formatKey)).requiresUnsupportedInputModel;
  }

  function prismSummarySubcolumnCount(dataFormat){
    const roles = prismSourceModel.describeTableDataFormat(dataFormat).columnRoles;
    return roles.length > 1 ? roles.length : 1;
  }

  function normalizePzfxFormat(value){
    return normalizePrismString(value);
  }

  function normalizePzfxDataValue(value){
    if(value == null){
      return '';
    }
    let text = normalizePrismString(value);
    if(!text){
      return '';
    }
    if(text.indexOf(',') !== -1 && text.indexOf('.') === -1){
      const decimalComma = /^([+-]?(?:\d+|\d{1,3}(?:\.\d{3})*)),(\d+(?:[eE][+-]?\d+)?)$/.exec(text);
      if(decimalComma){
        text = `${decimalComma[1].replace(/\./g, '')}.${decimalComma[2]}`;
      }
    }
    if(/^[+-]?(?:(?:\d+(?:\.\d*)?)|(?:\.\d+))(?:[eE][+-]?\d+)?$/.test(text)){
      const numeric = Number(text);
      if(Number.isFinite(numeric)){
        return String(numeric);
      }
    }
    return text;
  }
  tableImport.normalizePzfxDataValue = normalizePzfxDataValue;

  function resolvePzfxSubcolumnNames(baseName, count, format){
    const base = normalizePrismString(baseName) || 'Y';
    const n = Math.max(0, Number(count) || 0);
    if(n <= 0){
      return [];
    }
    if(n === 1){
      return [base];
    }
    const normalized = normalizePzfxFormat(format);
    const formatKey = normalized.toLowerCase();
    const fixed = {
      error: ['_X', '_ERROR'],
      sdn: ['_MEAN', '_SD', '_N'],
      sen: ['_MEAN', '_SEM', '_N'],
      cvn: ['_MEAN', '_CV', '_N'],
      sd: ['_MEAN', '_SD'],
      se: ['_MEAN', '_SE'],
      cv: ['_MEAN', '_CV'],
      'low-high': ['_MEAN', '_PLUSERROR', '_MINUSERROR'],
      'upper-lower-limits': ['_MEAN', '_UPPERLIMIT', '_LOWERLIMIT']
    };
    if(formatKey === 'replicates'){
      return Array.from({ length: n }, (_, index) => `${base}_${index + 1}`);
    }
    const suffixes = fixed[formatKey];
    if(Array.isArray(suffixes) && suffixes.length === n){
      return suffixes.map(suffix => `${base}${suffix}`);
    }
    prismDebug('pzfx.columnFormatFallback', { base, count: n, format: normalized || '' });
    return Array.from({ length: n }, (_, index) => `${base}_${index + 1}`);
  }

  function normalizePrismCellFlag(value){
    const raw = String(value ?? '').trim();
    const normalized = raw.toUpperCase();
    if(normalized === 'EXCLUDED') return 'EXCLUDED';
    if(normalized === 'CENSORED') return 'CENSORED';
    return raw;
  }

  function readPzfxSubcolumn(subcolumn){
    const values = [];
    const excluded = [];
    const flagsByRow = [];
    const valueNodes = prismXmlChildren(subcolumn);
    valueNodes.forEach((node, rowIndex) => {
      values.push(normalizePzfxDataValue(node.textContent || ''));
      const flags = [];
      Array.from(node.attributes || []).forEach(attribute => {
        const name = String(attribute.name || '').trim();
        const value = String(attribute.value || '').trim();
        if(!name || !value || value === '0' || value.toLowerCase() === 'false') return;
        const normalized = name.toUpperCase();
        flags.push(normalized === 'EXCLUDED' ? 'EXCLUDED'
          : (normalized === 'CENSORED' ? 'CENSORED' : normalized));
      });
      flagsByRow.push(flags);
      if(flags.includes('EXCLUDED')){
        excluded.push(rowIndex);
      }
    });
    return { values, excluded, flagsByRow };
  }

  // The native row-title column has no user-assigned title in the ordinary
  // Prism profile. Both transports use the same local column-heading default.
  const PRISM_DEFAULT_ROW_TITLE = 'Category';

  function readPzfxColumn(columnNode, options = {}){
    const requestedKind = options.kind || prismXmlLocalName(columnNode);
    const defaultName = options.defaultName || '';
    const format = options.format || '';
    // Keep an absent native Y title absent. The shared canonical graph
    // projection supplies the component-appropriate display label, just as
    // it does for modern Prism tables. Legacy flattened names are separate.
    const nativeTitle = prismXmlChildText(columnNode, 'Title');
    const displayName = nativeTitle || defaultName || requestedKind || 'Column';
    const title = requestedKind === 'y' ? nativeTitle : displayName;
    const subcolumnNodes = prismXmlChildren(columnNode, 'Subcolumn');
    const parsedSubcolumns = subcolumnNodes.map(readPzfxSubcolumn);
    const subcolumns = parsedSubcolumns.map(entry => entry.values);
    const excludedSubcolumns = parsedSubcolumns.map(entry => entry.excluded);
    const flagsBySubcolumn = parsedSubcolumns.map(entry => entry.flagsByRow);
    if(!subcolumns.length){
      return {
        kind: requestedKind,
        title,
        names: [],
        subcolumns: [],
        excludedSubcolumns: [],
        flagsBySubcolumn: [],
        rowCount: 0,
        format
      };
    }
    const names = resolvePzfxSubcolumnNames(displayName, subcolumns.length, format);
    const rowCount = subcolumns.reduce((max, values) => Math.max(max, values.length), 0);
    return {
      kind: requestedKind,
      title,
      names,
      subcolumns,
      excludedSubcolumns,
      flagsBySubcolumn,
      rowCount,
      format
    };
  }

  function pzfxColumnValue(column, subcolumnIndex, rowIndex){
    const subcolumn = column?.subcolumns?.[subcolumnIndex];
    if(!Array.isArray(subcolumn) || rowIndex < 0 || rowIndex >= subcolumn.length){
      return '';
    }
    return subcolumn[rowIndex] ?? '';
  }

  function pzfxModelRowCount(model, columns){
    const relevant = Array.isArray(columns) ? columns : [];
    return relevant.reduce((max, column) => Math.max(max, column?.rowCount || 0), 0);
  }

  function pzfxColumnsToRows(columns){
    const activeColumns = (columns || []).filter(column => column && Array.isArray(column.names) && column.names.length);
    if(!activeColumns.length){
      return [];
    }
    const header = [];
    activeColumns.forEach(column => {
      column.names.forEach(name => header.push(name));
    });
    const rowCount = pzfxModelRowCount(null, activeColumns);
    const rows = [header];
    for(let rowIndex = 0; rowIndex < rowCount; rowIndex += 1){
      const row = [];
      activeColumns.forEach(column => {
        for(let sub = 0; sub < column.names.length; sub += 1){
          row.push(pzfxColumnValue(column, sub, rowIndex));
        }
      });
      rows.push(row);
    }
    return rows;
  }

  function normalizePzfxTableFormat(tableType){
    const raw = normalizePrismString(tableType).toLowerCase().replace(/[_\s-]+/g, ' ');
    if(!raw){
      return '';
    }
    if(raw.includes('parts') || raw.includes('whole') || raw.includes('pie')){
      return 'parts_of_whole';
    }
    if(raw.includes('survival')){
      return 'survival';
    }
    if(raw.includes('column') || raw.includes('one way') || raw.includes('one_way') || raw.includes('oneway')){
      return 'column';
    }
    if(raw.includes('two way') || raw.includes('twoway') || raw.includes('grouped')){
      return 'grouped';
    }
    if(raw.includes('contingency')){
      return 'contingency';
    }
    if(raw === 'xy' || raw.includes('xy')){
      return 'xy';
    }
    return raw.replace(/\s+/g, '_');
  }

  function normalizePrismTableType(tableFormat, tableClass = ''){
    const raw = normalizePrismString(tableFormat).toLowerCase().replace(/[\s-]+/g, '_');
    const className = normalizePrismString(tableClass).toLowerCase();
    if(raw === 'parts_of_whole' || raw.includes('parts') || raw.includes('whole') || raw.includes('pie')){
      return 'parts_of_whole';
    }
    if(raw.includes('survival')){
      return 'survival';
    }
    if(raw.includes('contingency')){
      return 'contingency';
    }
    if(raw === 'multivariable' || (raw.includes('multiple') && raw.includes('variable'))){
      return 'multiple_variables';
    }
    if(raw.includes('nested')){
      return 'nested';
    }
    if(raw.includes('two_way') || raw.includes('twoway') || raw.includes('grouped')){
      return 'grouped';
    }
    if(raw.includes('column') || raw.includes('one_way') || raw.includes('oneway')){
      return 'column';
    }
    if(raw === 'xy' || raw.includes('xy') || className === 'xydatatable'){
      return 'xy';
    }
    return raw || 'unknown';
  }

  function isPrismArchiveSummaryFormat(dataFormat){
    return prismSummarySubcolumnCount(dataFormat) > 1;
  }

  function canonicalizePzfxDataFormat(yFormat, model = null){
    const key = normalizePzfxFormat(yFormat || '').toLowerCase();
    const mapping = {
      replicates: 'y_replicates',
      single: 'y_single',
      sdn: 'y_sd_n',
      sen: 'y_se_n',
      cvn: 'y_cv_n',
      sd: 'y_sd',
      se: 'y_se',
      cv: 'y_cv',
      'low-high': 'y_plus_minus',
      'upper-lower-limits': 'y_high_low',
      error: 'y_error'
    };
    if(key === 'replicates'){
      const hasMultipleReplicates = (model?.yColumns || []).some(column => (
        Array.isArray(column?.subcolumns) && column.subcolumns.length > 1
      ));
      return hasMultipleReplicates ? 'y_replicates' : 'y_single';
    }
    return mapping[key] || (key ? `y_${key}` : 'y_single');
  }

  function prismCanonicalSubcolumn(values, excludedRows = [], options = {}){
    const flagsByRow = Array.isArray(options.flagsByRow)
      ? options.flagsByRow.map(flags => Array.isArray(flags)
        ? flags.map(normalizePrismCellFlag).filter(Boolean) : []) : [];
    const excluded = Array.from(new Set([
      ...(Array.isArray(excludedRows) ? excludedRows : []),
      ...flagsByRow.flatMap((flags, row) => flags.includes('EXCLUDED') ? [row] : [])
    ])).sort((left, right) => left - right);
    return {
      values: Array.isArray(values) ? values.slice() : [],
      excludedRows: excluded,
      flagsByRow,
      source: options.source && typeof options.source === 'object'
        ? { ...options.source } : null
    };
  }

  function prismCanonicalSeries(title, subcolumns){
    return {
      title: normalizePrismString(title),
      subcolumns: Array.isArray(subcolumns) ? subcolumns : []
    };
  }

  function prismCanonicalValue(subcolumn, rowIndex){
    const values = subcolumn?.values;
    if(!Array.isArray(values) || rowIndex < 0 || rowIndex >= values.length){
      return '';
    }
    return values[rowIndex] ?? '';
  }

  function prismCanonicalExcluded(subcolumn, rowIndex){
    return Array.isArray(subcolumn?.excludedRows) && subcolumn.excludedRows.includes(rowIndex);
  }

  function prismCanonicalRowCount(model){
    let maxRows = 0;
    const scan = series => {
      (series?.subcolumns || []).forEach(subcolumn => {
        maxRows = Math.max(maxRows, Array.isArray(subcolumn?.values) ? subcolumn.values.length : 0);
      });
    };
    scan(model?.rowTitles);
    scan(model?.x);
    (model?.sourceYSeries || model?.ySeries || []).forEach(scan);
    return maxRows;
  }

  function prismCanonicalHasAnyExcludedValues(model){
    const scan = series => (series?.subcolumns || []).some(subcolumn => Array.isArray(subcolumn?.excludedRows) && subcolumn.excludedRows.length);
    return scan(model?.rowTitles) || scan(model?.x) || (model?.ySeries || []).some(scan);
  }

  // The editable matrix retains the original observations and replicates. The plot and
  // statistics consume this derived projection; no mean is written back as
  // an arbitrary replacement for its constituent replicate values.
  tableImport.projectPrismCategoricalAnalysis = function projectPrismCategoricalAnalysis(analysis, presentation){
    if(!presentation || presentation.version !== 1 || !['xy-row-means', 'categorical-row-means'].includes(presentation.kind)) return analysis;
    const columns = presentation.seriesColumns;
    if(!Array.isArray(columns) || !columns.length || columns.some(group => !Array.isArray(group) || !group.length
      || group.some(col => !Number.isInteger(col) || col < (presentation.kind === 'xy-row-means' ? presentation.xColumn + 1 : 0)))){
      throw new Error('Invalid Prism categorical projection.');
    }
    const raw = Array.isArray(analysis?.data) ? analysis.data : [];
    const excludedRows = new Set(analysis?.excluded?.rows || []);
    const excludedCols = new Set(analysis?.excluded?.cols || []);
    const excludedCells = new Set((analysis?.excluded?.cells || []).map(cell => {
      const row = Array.isArray(cell) ? cell[0] : cell?.row;
      const col = Array.isArray(cell) ? cell[1] : cell?.col;
      if(row == null || col == null) return null;
      const rowIndex = Number(row);
      const colIndex = Number(col);
      return Number.isInteger(rowIndex) && rowIndex >= 0 && Number.isInteger(colIndex) && colIndex >= 0
        ? `${rowIndex}:${colIndex}` : null;
    }).filter(Boolean));
    const data = [columns.map((group, index) => normalizePrismString(raw[0]?.[group[0]]) || `Series ${index + 1}`)];
    for(let row = 1; row < raw.length; row++){
      data.push(columns.map(group => {
        let total = 0;
        let count = 0;
        for(const col of group){
          if(excludedRows.has(row) || excludedCols.has(col) || excludedCells.has(`${row}:${col}`)
            || analysis.isRowExcluded?.(row) || analysis.isColumnExcluded?.(col) || analysis.isCellExcluded?.(row, col)) continue;
          const value = raw[row]?.[col];
          if(value == null || String(value).trim() === '') continue;
          const number = Number(value);
          if(Number.isFinite(number)){ total += number; count++; }
        }
        return count ? total / count : null;
      }));
    }
    return { ...analysis, data, rowCount: data.length, colCount: columns.length,
      isColumnExcluded: () => false, isCellExcluded: () => false,
      excluded: { rows: [], cols: [], cells: [] } };
  };

  function buildPrismUnsupportedMeta(model, reason){
    return {
      kind: 'unsupported',
      component: '',
      supported: false,
      unsupportedReason: String(reason || 'This Prism table cannot be represented faithfully in Graphitix.'),
      sourceFormat: model?.sourceFormat || '',
      tableType: model?.tableType || 'unknown',
      dataFormat: model?.dataFormat || '',
      tableClass: model?.tableClass || '',
      dataShape: prismSourceModel?.describeTableDataFormat?.(model?.dataFormat) || null
    };
  }

  function prismCanonicalSupportIssue(model){
    if(model?.nativePresentationIssue) return model.nativePresentationIssue;
    const tableType = model?.tableType || 'unknown';
    const dataShape = prismSourceModel?.describeTableDataFormat?.(model?.dataFormat);
    if(dataShape?.requiresUnsupportedInputModel){
      if(dataShape.kind === 'entered-limits'){
        return 'This Prism table contains externally entered estimates and upper/lower limits. Native linked graph import is unavailable for this input format; the native table is preserved read-only. These values must not be treated as replicates or recomputed error bars.';
      }
      return `This Prism table contains ${dataShape.kind.replace(/-/g, ' ')} rather than raw observations. Native linked graph import is unavailable for this input format; the original table is preserved read-only.`;
    }
    if(model?.summaryFormat === true){
      return 'Native linked graph import is unavailable for Prism entered summary/error data; the original values remain read-only.';
    }
    if(model?.xProjectionError){
      return `Prism X coordinates could not be interpreted safely: ${model.xProjectionError}. The original native table remains read-only.`;
    }
    if(tableType === 'contingency'){
      return 'Prism contingency tables do not yet have a lossless Graphitix component.';
    }
    if(tableType === 'multiple_variables'){
      return 'Prism multiple-variables tables do not yet have a lossless Graphitix component.';
    }
    if(tableType === 'nested'){
      return 'Prism nested tables do not yet have a lossless Graphitix component.';
    }
    if(!['xy', 'column', 'grouped', 'survival', 'parts_of_whole'].includes(tableType)){
      return `Prism table type "${tableType || 'unknown'}" is not supported.`;
    }
    const xSubcolumns = model?.x?.subcolumns || [];
    if(tableType === 'xy' && xSubcolumns.length > 1){
      return 'Prism XY tables with independent X-error subcolumns are not supported yet.';
    }
    return '';
  }

  function clonePrismNativeValue(value){
    if(value == null || typeof value !== 'object') return value;
    if(Array.isArray(value)) return value.map(clonePrismNativeValue);
    const copy = {};
    Object.entries(value).forEach(([key, entry]) => {
      copy[key] = clonePrismNativeValue(entry);
    });
    return copy;
  }

  function createPrismNativeTableView(options = {}){
    const tableInfo = options.tableInfo && typeof options.tableInfo === 'object' ? options.tableInfo : {};
    const model = options.model && typeof options.model === 'object' ? options.model : {};
    const rawRows = Array.isArray(options.rows) ? options.rows : [];
    const columns = [];
    const dataShape = prismSourceModel?.describeTableDataFormat?.(model.dataFormat) || null;
    const addColumns = (series, role) => {
      (series?.subcolumns || []).forEach((subcolumn, subcolumnIndex) => {
        const source = subcolumn?.source || {};
        columns.push({
          semanticRole: role === 'y' ? (dataShape?.columnRoles[subcolumnIndex] || null) : null,
          semanticLabel: role === 'y' ? (dataShape?.columnLabels[subcolumnIndex] || null) : null,
          physicalColumn: Number.isInteger(source.physicalColumn) ? source.physicalColumn : null,
          datasetId: source.datasetUid || null,
          role,
          title: normalizePrismString(series?.title || ''),
          subcolumnIndex,
          replicateIndex: Number.isInteger(source.replicateIndex) ? source.replicateIndex : subcolumnIndex,
          unit: source.unit ?? null,
          valueType: source.provenance?.valueType || null,
          commonFlags: Array.isArray(source.provenance?.commonFlags) ? source.provenance.commonFlags.slice() : [],
          flagsByRow: clonePrismNativeValue(subcolumn?.flagsByRow || []),
          excludedRows: Array.isArray(subcolumn?.excludedRows) ? subcolumn.excludedRows.slice() : [],
          provenance: clonePrismNativeValue(source.provenance || {})
        });
      });
    };
    addColumns(model.rowTitles, 'row-title');
    addColumns(model.x, 'x');
    const sourceYSeries = Array.isArray(model.sourceYSeries)
      ? model.sourceYSeries
      : (Array.isArray(model.ySeries) ? model.ySeries : []);
    sourceYSeries.forEach(series => addColumns(series, 'y'));
    if(model.tableType === 'multiple_variables'){
      const variableInfo = new Map((options.dataSetInfos || [])
        .filter(info => info?.['@class'] === 'VariableDataSet' && typeof info.uid === 'string')
        .map(info => [info.uid,info]));
      for(const column of columns){
        const info = variableInfo.get(column.datasetId);
        if(!info) continue;
        column.variableType = ['continuous','categorical','label'].includes(info.currentType)
          ? info.currentType : 'unknown';
      }
    }
    const estimateColumns = new Map(columns.filter(column => column.semanticRole === 'estimate')
      .map(column => [column.datasetId, column.physicalColumn]));
    columns.forEach(column => {
      if(column.semanticRole === 'upper-limit' || column.semanticRole === 'lower-limit'){
        column.estimatePhysicalColumn = estimateColumns.get(column.datasetId) ?? null;
      }
    });
    columns.sort((left, right) => {
      const leftColumn = Number.isInteger(left.physicalColumn) ? left.physicalColumn : Number.MAX_SAFE_INTEGER;
      const rightColumn = Number.isInteger(right.physicalColumn) ? right.physicalColumn : Number.MAX_SAFE_INTEGER;
      return leftColumn - rightColumn || left.role.localeCompare(right.role) || left.subcolumnIndex - right.subcolumnIndex;
    });
    const dataSets = Array.isArray(options.dataSetIds) ? options.dataSetIds : [];
    const dataSetInfos = Array.isArray(options.dataSetInfos) ? options.dataSetInfos : [];
    const dataSetTitles = Array.isArray(options.dataSetTitles) ? options.dataSetTitles : [];
    const xDatasetId = String(tableInfo.xDataSet || '');
    const rowTitlesDatasetId = String(tableInfo.rowTitlesDataSet || '');
    const sourceDatasetIds = [rowTitlesDatasetId, xDatasetId, ...dataSets.map(value => String(value))]
      .filter(Boolean)
      .filter((value, index, values) => values.indexOf(value) === index);
    const nativeDataSets = [];
    if(rowTitlesDatasetId){
      nativeDataSets.push({
        id: rowTitlesDatasetId,
        role: 'row-title',
        title: normalizePrismString(model.rowTitles?.title || options.rowTitleInfo?.title || ''),
        info: clonePrismNativeValue(options.rowTitleInfo || null)
      });
    }
    if(xDatasetId){
      nativeDataSets.push({
        id: xDatasetId,
        role: 'x',
        title: normalizePrismString(model.x?.title || options.xInfo?.title || ''),
        info: clonePrismNativeValue(options.xInfo || null)
      });
    }
    dataSets.forEach((id, index) => {
      nativeDataSets.push({
        id: String(id),
        role: 'y',
        title: normalizePrismString(dataSetTitles[index] || ''),
        info: clonePrismNativeValue(dataSetInfos[index] || null)
      });
    });
    return {
      version: 1,
      readOnly: true,
      source: 'native-prism-table',
      sourceFormat: model.sourceFormat || 'prism',
      sheetId: String(options.tableId || ''),
      tableUid: String(tableInfo.uid || ''),
      title: normalizePrismString(options.title || model.title || ''),
      supported: false,
      unsupportedReason: String(options.unsupportedReason || ''),
      tableType: String(model.tableType || tableInfo.format || 'unknown'),
      dataFormat: String(model.dataFormat || tableInfo.dataFormat || ''),
      tableClass: String(model.tableClass || tableInfo['@class'] || ''),
      summaryFormat: model.summaryFormat === true,
      dataShape,
      // Verified only on independently authored native Prism / 1-2-0.
      // Different native profiles remain raw/read-only until validated.
      nativeCsvIntervalEncoding: dataShape?.kind === 'entered-limits'
        && options.documentFormatVersion === '1-2-0'
        && /^10\.1\.2(?:\.|$)/.test(String(options.prismVersion || ''))
        ? 'offsets-from-estimate' : 'unverified',
      xFormat: String(model.xFormat || tableInfo.xFormat || ''),
      xCoordinate: clonePrismNativeValue(model.xCoordinate || null),
      xProjectionError: model.xProjectionError || null,
      sourceDatasetIds,
      xDatasetId,
      rowTitlesDatasetId,
      physicalRows: clonePrismNativeValue(rawRows),
      physicalColumns: columns,
      rowCount: rawRows.length,
      columnCount: rawRows.reduce((max, row) => Math.max(max, Array.isArray(row) ? row.length : 0), 0),
      nativeTable: clonePrismNativeValue(tableInfo),
      nativeDataSets,
      rowTitleInfo: clonePrismNativeValue(options.rowTitleInfo || null),
      xInfo: clonePrismNativeValue(options.xInfo || null),
      semantics: {
        flags: clonePrismNativeValue(model.prismFlagDiagnostics || []),
        categories: clonePrismNativeValue(tableInfo.categories || tableInfo.categoryLevels || null),
        hierarchies: clonePrismNativeValue(tableInfo.hierarchies || tableInfo.hierarchy || null),
        computed: clonePrismNativeValue(tableInfo.computed || tableInfo.formulas || tableInfo.formula || null)
      },
      canonicalModel: clonePrismNativeValue(model)
    };
  }

  tableImport.createPrismNativeTableView = createPrismNativeTableView;

  // A summary graph projection is not a receipt of full native styling or
  // write authority. Require
  // the normal graph-family evidence and a one-to-one source plot projection.
  // The callers independently establish native dataset/plot identity; neither
  // a table title nor a guessed component can authorize a graph copy.
  function summaryGraphDatasetIds(series){
    const ids = series.map(item => {
      const id = item.subcolumns?.[0]?.source?.datasetUid;
      return id && item.subcolumns.every(column => column.source?.datasetUid === id) ? id : '';
    });
    return ids.includes('') || new Set(ids).size !== ids.length ? null : ids;
  }

  function describeIndependentSummaryGraph(view, graphSheet, info, verifiedPlotIds, omittedPlotIds = []){
    const model = view?.canonicalModel;
    const roles = view?.dataShape?.columnRoles || [];
    if(view?.dataShape?.kind !== 'entered-summary' || !roles.some(role => role === 'sd' || role === 'sem')) return null;
    const format = model?.tableType;
    if(!['xy', 'column', 'grouped'].includes(format)) return null;
    const series = model.sourceYSeries || model.ySeries || [];
    const sourceIds = summaryGraphDatasetIds(series);
    const ids = (graphSheet?.inputDataSets || []).map(prismInputDataSetId);
    if(!graphSheet?.id || !ids.length || new Set(ids).size !== ids.length
      || !sourceIds
      || ids.some(id => !sourceIds.includes(id))) return null;
    const modes = info?.seriesPlotModes || [];
    const plots = modes.map(mode => String(mode.plotObjectId ?? ''));
    // Native grouped single-row SDN plots with the categorical observation
    // signature use a center line plus a symbol, not replicate observations.
    // Accept only the independently verified mark and source-row profile.
    const columns = series.flatMap(item => item.subcolumns || []);
    const rowTitles = model.rowTitles?.subcolumns || [];
    const oneUnnamedRow = rowTitles.every(column => (column.values || []).every(isPrismBlankCell))
      && columns.some(column => !isPrismBlankCell(prismCanonicalValue(column, 0)))
      && [...columns, ...rowTitles].every(column => (column.values || []).slice(1).every(isPrismBlankCell)
        && !(column.excludedRows || []).some(row => row > 0));
    const summarySymbolProfile = format === 'grouped' && model.dataFormat === 'y_sd_n'
      && oneUnnamedRow && info?.columnGraphType === 'strip'
      && info.categoricalRowsAsObservations === true
      && info.seriesBodyEvidence?.status === 'verified'
      && info.seriesBodyEvidence.families?.every(family => family === 'strip')
      && JSON.stringify(info.graphFamilyEvidence?.evidence?.columnPresentation?.signature) === '[3,3,3,1]'
      && modes.length > 0 && modes.every(mode => mode.mode === 1 && mode.presentationCode === 2
        && mode.errorCode === 1 && mode.errorDirectionCode === 2 && mode.categoryPosition === 0
        && [0,1,2049].includes(mode.presentationFlags) && [12,14].includes(mode.drawFlags))
      && info.seriesConnections?.length === modes.length
      && info.seriesConnections.every(connection => connection.connectLines === false)
      && info.seriesStyles?.length === modes.length
      && info.seriesStyles.every(item => item.symbolVisible === true);
    if(!Array.isArray(verifiedPlotIds) || verifiedPlotIds.length !== ids.length
      || modes.length !== ids.length || info?.graphFamilyEvidence?.evidence?.plotCount !== ids.length + omittedPlotIds.length
      || new Set(plots).size !== ids.length || plots.includes('')
      || verifiedPlotIds.some(id => !plots.includes(String(id)))
      || new Set(verifiedPlotIds.map(String)).size !== ids.length
      || modes.some(mode => mode.individualValues !== false)
      || info.connectRows || info.columnRowsAsGroups || (info.categoricalRowsAsObservations && !summarySymbolProfile)) return null;
    // A physical plot index and the corresponding independently bound plot ID
    // must agree. Never deduplicate plots by source name or dataset UUID.
    if(modes.some(mode => !Number.isInteger(mode.dataSetIndex)
      || String(verifiedPlotIds[mode.dataSetIndex]) !== String(mode.plotObjectId))) return null;
    const titles = ids.map(id => series[sourceIds.indexOf(id)].title || '');
    const graphType = inferPrismPreferredGraphType(format, info, graphSheet, ids, titles);
    if(prismNativeGraphPresentationIssue(format, info, graphType, omittedPlotIds.length ? verifiedPlotIds : null)) return null;
    const xy = format === 'xy';
    if(xy ? !['line', 'scatter'].includes(graphType) : !['bar', 'strip'].includes(graphType)) return null;
    if(xy && graphType === 'line' && model.rowTitles?.subcolumns?.length) return null;
    if(!xy && (info.columnGroupLayout === 'stacked' || info.columnPointMode === 'overlay')) return null;
    const style = prismGraphStyle(info, graphSheet, ids, titles, format, info.columnGraphType || '');
    if(!style || style.seriesStyles.some(series =>
      !Number.isInteger(series.dataSetIndex)
      || series.dataSetId !== ids[series.dataSetIndex]
      || String(series.plotObjectId) !== String(verifiedPlotIds[series.dataSetIndex]))) return null;
    if(summarySymbolProfile){
      style.summaryCenter = 'both';
      style.columnSummary = 'mean-sd';
    }
    const settings = {};
    const storedUncertainty = roles.includes('sd') ? 'sd' : 'sem';
    const formatForDisplay = { version: 1, kind: 'summary', center: 'mean', uncertainty: storedUncertainty,
      sampleSize: roles.includes('n') };
    const displayMetric = mode => {
      if(mode === 'mean' || mode === 'mean-point') return 'none';
      const metric = ({ 'mean-sd': 'sd', 'mean-sem': 'sem' })[mode];
      if(metric === storedUncertainty) return 'entered';
      return Shared.summaryData.displayOptions(formatForDisplay).some(option => option.value === metric) ? metric : null;
    };
    if(xy){
      // The existing typed layout has one uncertainty display for the table.
      // Do not invent mixed per-series visibility or a connection topology.
      const connections = style.seriesConnections;
      if(connections.length !== ids.length || connections.some(item => item.connectLines !== (graphType === 'line'))) return null;
      const visible = modes[0].xyUncertaintyVisible;
      if(typeof visible !== 'boolean' || modes.some(mode => mode.xyUncertaintyVisible !== visible)) return null;
      if(visible && modes.some(mode => mode.xyPresentation !== modes[0].xyPresentation)) return null;
      settings.metric = visible ? displayMetric(modes[0].xyPresentation) : 'none';
      if(settings.metric == null) return null;
    }else{
      if(format === 'grouped' && ['interleaved', 'separated'].includes(style.groupLayout)) settings.groupLayout = style.groupLayout;
      if(typeof style.flipAxes === 'boolean') settings.flipAxes = style.flipAxes;
      if(graphType === 'strip'){
        settings.metric = displayMetric(style.columnSummary);
        if(settings.metric == null) return null;
      }else if(modes.every(mode => [0, 1].includes(mode.mode) && mode.presentationCode === 3 && mode.errorCode === 0)){
        settings.metric = 'none';
      }else if(modes.every(mode => mode.mode === 1 && [2, 5].includes(mode.presentationCode)
        && mode.errorCode === modes[0].errorCode) && ['upper', 'both'].includes(style.barErrorMode)){
        settings.metric = displayMetric(style.barSummary || ({ 1: 'mean-sd', 2: 'mean-sem' })[modes[0].errorCode]);
        if(settings.metric == null) return null;
        settings.errorMode = style.barErrorMode;
      }else return null;
    }
    const importLimitations = [];
    if(omittedPlotIds.length){
      importLimitations.push('Native fitted curves and confidence bands were not imported; the entered source data and verified source graph styling were imported.');
    }
    if(summarySymbolProfile){
      if(style.seriesStyles.some(item => !item.shape)){
        importLimitations.push('An unsupported native summary-symbol shape uses the ordinary circle fallback.');
      }
      if(info.legendVisible && info.seriesLegendLabels?.length && info.seriesLegendLabels.length !== ids.length){
        importLimitations.push('The categorical summary legend displays all datasets; selective native legend membership is not supported.');
      }
    }
    return { id: String(graphSheet.id), title: normalizePrismString(graphSheet.title || style.title || graphSheet.id),
      component: xy ? graphType : 'box', graphType: !xy && graphType === 'strip' ? 'point' : graphType, datasetIds: ids, settings,
      presentation: style,
      plotIds: verifiedPlotIds.map(String),
      ...(importLimitations.length ? { importLimitations } : {}) };
  }

  // Project native mixed XY plots onto their verified original source datasets.
  // The graph-level presentation stays native; derived output is never a new
  // measurement. Unrecognized or missing source mode records still reject.
  function describeMixedSummaryXYGraph(view, graph, info, occurrences, computedPlan = null){
    if(view.canonicalModel?.tableType !== 'xy' || info?.graphFamilyEvidence?.family !== 'series'
      || occurrences?.status !== 'complete') return null;
    const inputs = (graph.inputDataSets || []).map(prismInputDataSetId);
    const plots = occurrences.occurrences;
    if(!Array.isArray(plots) || plots.length !== inputs.length || new Set(inputs).size !== inputs.length
      || info.graphFamilyEvidence.evidence.plotCount !== plots.length
      || new Set(plots.map(plot=>String(plot.plotObjectId ?? ''))).size !== plots.length
      || new Set(plots.map(plot=>plot.dataSetIndex)).size !== plots.length
      || plots.some(plot => plot.status !== 'native-id-verified' || !String(plot.plotObjectId ?? '')
        || !Number.isInteger(plot.dataSetIndex) || inputs[plot.dataSetIndex] !== plot.datasetUid)) return null;
    const source = plots.filter(plot => computedPlan
      ? computedPlan.plotIds.includes(String(plot.plotObjectId)) : plot.sourceRole === 'source').sort((a,b)=>a.dataSetIndex-b.dataSetIndex);
    const derived = plots.filter(plot => computedPlan
      ? computedPlan.curvePlotIds.includes(String(plot.plotObjectId)) : plot.sourceRole === 'derived');
    if(!source.length || !derived.length || source.length + derived.length !== plots.length) return null;
    const project = records => {
      if(!Array.isArray(records)) return null;
      const selected = source.map((plot,index) => {
        const matches = records.filter(record => record.dataSetIndex === plot.dataSetIndex && String(record.plotObjectId) === String(plot.plotObjectId));
        return matches.length === 1 ? {...matches[0],dataSetIndex:index} : null;
      });
      return selected.every(Boolean) ? selected : null;
    };
    const seriesStyles = project(info.seriesStyles);
    const seriesConnections = project(info.seriesConnections);
    const seriesPlotModes = project(info.seriesPlotModes || info.individuallyDecodedPlotModes);
    if(!seriesStyles || !seriesConnections || !seriesPlotModes || seriesStyles.some(style=>style.symbolVisible !== true)) return null;
    const sourceGraph = {...graph,inputDataSets:computedPlan?.sourceDatasetIds || source.map(plot=>plot.datasetUid),
      inputDataSetTitles:source.map(plot=>graph.inputDataSetTitles?.[plot.dataSetIndex] || '')};
    const seriesLegendLabels = (info.seriesLegendLabels || []).flatMap(label => {
      const index = source.findIndex(plot=>plot.dataSetIndex === label.dataSetIndex);
      return index < 0 ? [] : [{...label,dataSetIndex:index}];
    });
    const projected = describeIndependentSummaryGraph(view,sourceGraph,{...info,seriesStyles,seriesConnections,seriesPlotModes,seriesLegendLabels},
      source.map(plot=>plot.plotObjectId),derived.map(plot=>plot.plotObjectId));
    if (!projected) return null;
    if(computedPlan?.fit){
      const partial=derived.length<source.length;
      const width=resolveNativeCommonFitStroke(info,source.map(plot=>plot.plotObjectId),derived.map(plot=>plot.plotObjectId),partial);
      if(!partial){
        if(width) projected.presentation.seriesStyles=projected.presentation.seriesStyles.map(style=>({
          ...style,...projectNativeFitThickness(width)
        }));
      }else{
        // The analysis plan owns the exact result-to-input association.
        // Never pair curves by display order, label, or marker color.
        const bindings=computedPlan.fitCurveBindings;
        if(!Array.isArray(bindings)||bindings.length!==source.length||!width) return null;
        const bySource=new Map(bindings.map(binding=>[binding.sourcePlotId,binding.curvePlotId]));
        const boundCurves=bindings.map(binding=>binding.curvePlotId).filter(id=>id!==null);
        if(bySource.size!==source.length||source.some(plot=>!bySource.has(String(plot.plotObjectId)))
          ||boundCurves.length!==derived.length||new Set(boundCurves).size!==derived.length
          ||derived.some(plot=>!boundCurves.includes(String(plot.plotObjectId)))) return null;
        projected.presentation.seriesStyles=projected.presentation.seriesStyles.map(style=>{
          const curveId=bySource.get(String(style.plotObjectId));
          if(curveId===null) return {...style,fitCurveVisible:false};
          const curve=info.seriesStyles.find(record=>String(record.plotObjectId)===curveId);
          return {...style,...projectNativeFitThickness(width),
            ...(curve?.lineColor?.hex?{nativeFitLineColor:curve.lineColor}:{})};
        });
      }
    }
    return { ...projected, nativeGraphDatasetIds: inputs,
      nativeGraphPlotIds: plots.slice().sort((a,b)=>a.dataSetIndex-b.dataSetIndex).map(plot=>String(plot.plotObjectId)) };
  }
  tableImport.describeIndependentSummaryGraph = describeIndependentSummaryGraph;

  // An editable projection of an entered-summary table. Native graph
  // projection, shared-source editing and writeback are deliberately separate
  // contracts: never route these values through the raw grid importer.
  function planIndependentSummaryCopy(view, graphId = null, physicalSources = null){
    const model = view?.canonicalModel;
    if(view?.source !== 'native-prism-table' || !model || !['prism', 'pzfx'].includes(model.sourceFormat)){
      throw new Error('No decoded native table is available.');
    }
    const summary = Shared.summaryData;
    const shape = prismSourceModel.describeTableDataFormat(model.dataFormat);
    const nativeRoles = shape.columnRoles;
    const mean = shape.kind === 'entered-summary' && (nativeRoles.includes('sd') || nativeRoles.includes('sem'));
    const limits = shape.kind === 'entered-limits' && (model.sourceFormat === 'pzfx'
      || view.nativeCsvIntervalEncoding === 'offsets-from-estimate');
    const offsets = shape.kind === 'entered-offsets' && model.sourceFormat === 'pzfx';
    if(!mean && !limits && !offsets) throw new Error('This entered uncertainty format is not supported for an editable copy.');
    const temporalX = model.tableType === 'xy' && model.xFormat === 'time'
      && prismSourceModel.isProjectedTemporalX(model.xCoordinate);
    if(!['xy', 'grouped', 'column'].includes(model.tableType) || model.xProjectionError
      || (model.xCoordinate && !temporalX)
      || (!temporalX && model.xFormat && !['none', 'numbers', 'number', 'numeric', 'x_single'].includes(model.xFormat))){
      throw new Error('This table layout or X coordinate format is not supported for an editable copy.');
    }
    const allSeries = model.sourceYSeries || model.ySeries || [];
    let graph = null;
    let series = allSeries;
    if(graphId != null){
      const matches = (view.summaryGraphCopies || []).filter(item => item.id === graphId);
      if(matches.length !== 1) throw new Error('The selected native graph has no verified summary projection.');
      graph = matches[0];
      const ids = summaryGraphDatasetIds(allSeries);
      if(!ids || !Array.isArray(graph.datasetIds)
        || !graph.datasetIds.length || new Set(graph.datasetIds).size !== graph.datasetIds.length
        || graph.datasetIds.some(id => !ids.includes(id))) throw new Error('The native graph dataset identities are inconsistent.');
      series = graph.datasetIds.map(id => allSeries[ids.indexOf(id)]);
    }
    const xy = model.tableType === 'xy';
    const x = model.x?.subcolumns || [];
    const labels = model.rowTitles?.subcolumns || [];
    if(!series.length || allSeries.some(item => item.subcolumns?.length !== nativeRoles.length)
      || x.length !== (xy ? 1 : 0) || labels.length > 1){
      throw new Error('The native table does not contain complete summary role blocks.');
    }
    const columns = [...labels, ...x, ...allSeries.flatMap(item => item.subcolumns)];
    // Native numeric descriptors describe stored values, not missingness.
    // The typed cell validator below still validates the actual values. In
    // the verified modern numeric X transport, NOTCONV accompanies NUMERIC
    // on the unconverted coordinates (e.g. hours), not on Y observations.
    // Do not generalize that allowance to unknown flags or temporal X.
    const isNumericFormatting = (column, flags, flag) =>
      model.sourceFormat === 'prism' && !labels.includes(column)
      && ['real', 'int'].includes(column.source?.provenance?.valueType)
      && flags.includes('NUMERIC') && (['SCI_NOTATION', 'NOAUTODEC'].includes(flag)
        || (x.includes(column) && column.source.provenance.commonFlagProfile === 'legacy-numeric-x-mask'
          && column.source.provenance.commonFlags.includes(flag)));
    const isPreviouslyCertifiedFlag = (column, flags, flag) =>
      ['EXCLUDED', 'NUMERIC', 'INTEGER', 'POSITIVE'].includes(flag)
      || (flag === 'NOTCONV' && model.sourceFormat === 'prism' && x.includes(column)
        && flags.includes('NUMERIC') && column.source?.provenance?.valueType === 'real'
        && column.source.provenance.commonFlags?.includes('NOTCONV'));
    // Modern entered summaries can retain a common USER attribute on the
    // real-valued mean/uncertainty columns. Native plot extents establish
    // that this attribute does not exclude those observations. Do not extend
    // this receipt to cell-local USER bits, unknown flags or native writes.
    const userSummaryColumns = new Map(mean && model.sourceFormat === 'prism'
      ? allSeries.flatMap(item => item.subcolumns.map((column, index) => [column, nativeRoles[index]]))
      : []);
    const isVerifiedUserSummaryFlag = (column, flag) => {
      const role = userSummaryColumns.get(column);
      const provenance = column.source?.provenance;
      const common = provenance?.commonFlags;
      return flag === 'USER' && ['mean', 'sd', 'sem'].includes(role)
        && provenance?.valueType === 'real' && Array.isArray(common) && common.includes('USER')
        && prismSourceModel.isFixedMeanRoleMetadata(role, provenance.valueType, common.filter(value => value !== 'USER'));
    };
    const labelProvenance = labels[0]?.source?.provenance;
    const retainedLabelProfile = model.sourceFormat === 'prism'
      && !!view.rowTitlesDatasetId && prismSourceModel.isFixedSummaryRowLabelMetadata(
        model.dataFormat, labelProvenance?.valueType, labelProvenance?.commonFlags);
    const retainedXProfile = retainedLabelProfile
      || (!graph && x[0]?.source?.provenance?.fixedXFormatting === true);
    const hasUncertifiedWriteFlags = columns.some(column =>
      (column.flagsByRow || []).some(flags =>
        flags.some(flag => !isPreviouslyCertifiedFlag(column, flags, flag)
          && !(retainedXProfile && x.includes(column) && isNumericFormatting(column, flags, flag)
            && (flag === 'SCI_NOTATION' || column.source.provenance.commonFlagProfile === 'legacy-numeric-x-mask')))));
    // Formatting does not change observation eligibility. Keep the original
    // metadata in source provenance, and do not extend the native writer's
    // independently certified mutation profiles merely by admitting a table.
    if(model.prismFlagDiagnostics?.length || columns.some(column =>
      (column.flagsByRow || []).some(flags => flags.some(flag =>
        !isPreviouslyCertifiedFlag(column, flags, flag) && !isNumericFormatting(column, flags, flag)
           && !isVerifiedUserSummaryFlag(column, flag))))){
      throw new Error('This table contains native flags that cannot be preserved in a summary copy.');
    }
    const rowCount = prismCanonicalRowCount(model);
    const blank = isPrismBlankCell;
    const exclusionIndex = new Map(columns.map(column => [column, new Set(column.excludedRows || [])]));
    const isExcluded = (column, row) => exclusionIndex.get(column)?.has(row) === true;
    const active = row => columns.some(column => !blank(prismCanonicalValue(column, row)) || isExcluded(column, row));
    if(Array.isArray(view.physicalRows) && view.physicalRows.some(row => row.slice(columns.length).some(value => !blank(value)))){
      throw new Error('The native table contains unmapped physical columns.');
    }
    // Retain internal empty XY rows (line gaps), and every named or populated
    // condition. Only unused trailing capacity has no source record.
    let last = rowCount - 1;
    while(last >= 0 && !active(last)) last--;
    const sourceRows = [];
    for(let row = 0; row <= last; row++){
      if(xy || active(row)) sourceRows.push(row);
      // Stop scanning as soon as even the smallest possible layout exceeds
      // the shared row limit; no arrays proportional to N are constructed.
      if(sourceRows.length > 100000) throw new Error('This table exceeds the independent summary editor size limits.');
    }
    if(!sourceRows.length) throw new Error('The native table has no summary records.');
    if(!xy && labels.some(column => sourceRows.some(row => isExcluded(column, row)))){
      throw new Error('Excluded categorical row titles cannot be preserved.');
    }
    const namedCondition = !xy && labels.length && sourceRows.some(row => !blank(prismCanonicalValue(labels[0], row)));
    if(model.tableType === 'column' && sourceRows.length !== 1){
      throw new Error('Multiple summary records in a Column table cannot be mapped without changing its meaning.');
    }
    // An allocated but unused native row-title column is not an observation
    // label. Keep it in the canonical physical source, without inventing a
    // label column in the ordinary typed owner (legacy XML omits it).
    const hasXYLabels = xy && labels.some(column =>
      sourceRows.some(row => !blank(prismCanonicalValue(column, row)) || isExcluded(column, row)));
    const layout = xy ? (hasXYLabels ? 'xy-labelled' : 'xy')
      : (sourceRows.length > 1 || namedCondition ? 'grouped' : 'column');
    const grouped = layout === 'grouped';
    const datasets = series.length * (grouped ? sourceRows.length : 1);
    const format = { version: 1, kind: 'summary', center: mean ? 'mean' : 'estimate',
      uncertainty: mean ? (nativeRoles.includes('sd') ? 'sd' : 'sem') : 'limits', sampleSize: nativeRoles.includes('n') };
    const schema = { layout, datasets, format, ...(grouped ? { conditionsPerGroup: sourceRows.length } : {}), ...(xy ? {} : { orientation: 'rows' }) };
    const rows = xy ? sourceRows.length : 1;
    const reader = summary.validateIndependentDimensions(schema, rows);
    const matrix = summary.emptySource(schema);
    for(let row = 1; row < rows; row++) matrix.push(Array(reader.width).fill(''));
    const exclusions = { rows: [], cols: [], cells: [] };
    const editor = summary.createEditorModel(schema, matrix);
    const offsetEncoding = offsets || (limits && model.sourceFormat === 'prism');
    // Offset-to-limit conversion is not a scalar identity mapping. Keep
    // those explicit detached copies outside native source admission.
    let physical = null;
    if(mean && (graph || (physicalSources && view.sheetId && view.tableUid && summaryGraphDatasetIds(allSeries)))){
      physical = physicalSources?.get(view) || canonicalPrismPhysicalSource(model);
      physicalSources?.set(view, physical);
    }
    const mapping = physical ? createCanonicalPrismProjection(model, physical, matrix) : null;
    const mapValue = (row, col, sourceRow, sourceCol) => {
      if(!mapping) return;
      if(sourceCol == null || !Object.is(matrix[row][col], physical.data[sourceRow]?.[sourceCol])){
        throw new Error('The summary cell does not match its native physical coordinate.');
      }
      mapping.put(row, col, sourceRow, sourceCol);
    };
    const mapHeader = (row, col, sourceRow, sourceCol) => {
      if(mapping && sourceCol != null && !blank(physical.data[sourceRow]?.[sourceCol])){
        mapValue(row, col, sourceRow, sourceCol);
      }
    };
    const offsetReader = offsetEncoding ? summary.createReader({ version: 1, kind: 'summary', center: 'mean', uncertainty: 'sd', sampleSize: false }) : null;
    const roles = mean ? ['mean', format.uncertainty, ...(format.sampleSize ? ['n'] : [])]
      : ['estimate', offsets ? 'minus-error' : 'lower-limit', offsets ? 'plus-error' : 'upper-limit'];
    const put = (row, col, value, excluded) => {
      if(editor.validateCell(row, col, value).status === 'invalid'){
        throw new Error(`Invalid summary value at row ${row + 1}, column ${col + 1}.`);
      }
      matrix[row][col] = value;
      if(excluded) exclusions.cells.push({ row, col });
    };
    const valueAt = (column, row) => prismCanonicalValue(column, row);
    if(xy){
      matrix[0][reader.xColumn] = model.x.title || 'X';
      if(hasXYLabels) matrix[0][reader.labelColumn] = model.rowTitles.title || 'Label';
      mapHeader(0, reader.xColumn, 0, physical?.xs[0]);
      if(hasXYLabels) mapHeader(0, reader.labelColumn, 0, physical?.labels[0]);
      sourceRows.forEach((sourceRow, index) => {
        const row = index + reader.headerRows;
        put(row, reader.xColumn, valueAt(x[0], sourceRow), isExcluded(x[0], sourceRow));
        mapValue(row, reader.xColumn, sourceRow + 1, physical?.xs[0]);
        if(hasXYLabels){
          put(row, reader.labelColumn, valueAt(labels[0], sourceRow), isExcluded(labels[0], sourceRow));
          mapValue(row, reader.labelColumn, sourceRow + 1, physical?.labels[0]);
        }
      });
    }
    for(const block of reader.blocks){
      const item = series[grouped ? block.group : block.dataset];
      const first = block.firstColumn;
      const physicalColumns = physical?.ys.get(item);
      if(grouped){
        if(block.condition === 0){
          matrix[0][first] = item.title || `Group ${block.group + 1}`;
          mapHeader(0, first, 0, physicalColumns?.[0]);
        }
        const conditionRow = sourceRows[block.condition];
        const condition = valueAt(labels[0], conditionRow);
        matrix[1][first] = blank(condition) ? `Condition ${block.condition + 1}` : condition;
        mapHeader(1, first, conditionRow + 1, physical?.labels[0]);
      }else{
        matrix[0][first] = item.title || `Dataset ${block.dataset + 1}`;
        mapHeader(0, first, 0, physicalColumns?.[0]);
      }
      const recordRows = xy ? sourceRows : [sourceRows[grouped ? block.condition : 0]];
      recordRows.forEach((sourceRow, index) => {
        const row = reader.headerRows + index;
        const centerColumn = item.subcolumns[0];
        const center = valueAt(centerColumn, sourceRow);
        roles.forEach((role, roleIndex) => {
          const column = item.subcolumns[nativeRoles.indexOf(role)];
          let value = valueAt(column, sourceRow);
          const excluded = isExcluded(column, sourceRow);
          if(offsetEncoding && roleIndex > 0 && !blank(value)){
            // Only certified offset transport is converted. The original
            // native source remains untouched, and this copy cannot write back.
            if(blank(center) || editor.validateCell(row, first, center).status !== 'valid'
              || offsetReader.readRecord([[center, value]], 0, 0).cells.error.status !== 'valid'){
              throw new Error('An entered offset requires a numeric estimate and nonnegative error.');
            }
            value = Number(center) + (roleIndex === 1 ? -1 : 1) * Number(value);
          }
          const target = reader.roleCoordinate(row, first, roleIndex);
          put(target.row, target.column, value, excluded);
          mapValue(target.row, target.column, sourceRow + 1, physicalColumns?.[nativeRoles.indexOf(role)]);
        });
      });
    }
    reader.validateMatrix(matrix);
    const components = xy ? (hasXYLabels ? ['scatter'] : ['scatter', 'line']) : ['box'];
    if(graph && !components.includes(graph.component)) throw new Error('The native graph family is incompatible with this summary table.');
    const sourceIds = summaryGraphDatasetIds(series);
    const xDatasetId = xy ? model.x?.subcolumns?.[0]?.source?.datasetUid : null;
    const analysisSource = model.sourceFormat === 'prism' && sourceIds
      ? prismAnalyses.normalizeIndependentAnalysisSource({sheetId:view.sheetId,datasetIds:sourceIds,xDatasetId}) : null;
    // The complete canonical table (not the selected graph subset) determines
    // the layout above. Prism stores some single-condition entered-mean
    // tables physically as Grouped. Retain that native format and certify
    // the equivalent one-factor projection for the shared Column translator.
    const nativeDatasetIds = analysisSource && reader.schema.layout==='column' && model.tableType === 'grouped'
      ? summaryGraphDatasetIds(allSeries) : null;
    const definitions = nativeDatasetIds
      ? (view.prismAnalyses || []).map(definition => {
          const descriptor = definition.nativeDescriptor;
          const table = descriptor?.sourceTable;
          if(table?.sheetId !== analysisSource.sheetId || table.format !== 'grouped'
            || table.dataFormat !== model.dataFormat || !Array.isArray(table.datasetIds)
            || table.datasetIds.length !== nativeDatasetIds.length
            || table.datasetIds.some((id, index) => id !== nativeDatasetIds[index])) return definition;
          return { ...definition, nativeDescriptor: { ...descriptor,
            sourceTable: { ...table, summaryLayout: 'column' } } };
        }) : view.prismAnalyses;
    const analyses = analysisSource && definitions?.length
      ? prismAnalyses.forIndependentSummary(definitions, analysisSource, reader.schema) : null;
    const preferred = analyses && !xy ? prismAnalyses.eligibleBoxPreference(analyses,matrix,exclusions,
      summary.analysisSnapshot(reader.schema,matrix,exclusions)) : null;
    const sourceTable = mapping?.finish('entered-summary', { describeRows: false });
    const projectionApi = Shared.linkedDatasets || (typeof require === 'function' ? require('./linkedDatasets.js') : null);
    let projectedMatrix = sourceTable ? projectionApi.projectData(sourceTable.data, sourceTable.projection) : matrix;
    if(graph?.computed){
      if(!sourceTable) throw new Error('A derived summary graph requires its canonical source.');
      sourceTable.computed = graph.computed;
      projectedMatrix = projectionApi.computePrimaryData(projectedMatrix, graph.computed, reader.schema);
    }
    reader.validateMatrix(projectedMatrix);
    const datasetIds = summaryGraphDatasetIds(allSeries);
    // Both transports require complete dataset visibility and a verified graph
    // binary. Role metadata is transport-specific; the inverse stays shared.
    const xProvenance = x[0]?.source?.provenance;
    const writableFamily = !xy ? !graph||graph.component==='box'
      : (!labels.length || retainedLabelProfile) && (!graph||['scatter', 'line'].includes(graph.component))
        && (model.sourceFormat === 'prism'
          ? xProvenance?.valueType === 'real' && xProvenance.commonFlags?.includes('NUMERIC')
            && (xProvenance.commonFlags.every(flag => ['NUMERIC', 'NOTCONV'].includes(flag))
              || (retainedLabelProfile && xProvenance.commonFlagProfile === 'legacy-numeric-x-mask'))
          : model.xFormat === 'numbers' && xProvenance?.source === 'pzfx.xml');
    const fixedFormat=prismSourceModel.fixedMeanSummaryFormat(model.dataFormat);
    const writable = !!(!temporalX && !graph?.computed && !hasUncertifiedWriteFlags && sourceTable
      && (!graph||graph.graphBinaryBytes) && writableFamily
      && ['prism', 'pzfx'].includes(model.sourceFormat) && fixedFormat
      && datasetIds
      && allSeries.every(item => item.subcolumns.every((column, i) => {
        const provenance = column.source?.provenance;
        if (model.sourceFormat === 'pzfx') return provenance?.source === 'pzfx.xml' && provenance.yFormat === fixedFormat.xmlFormat;
        return prismSourceModel.isFixedMeanRoleMetadata(fixedFormat.columnRoles[i],provenance?.valueType,provenance?.commonFlags);
      })));
    // Native identities are independent of whether the editable projection
    // is linked, or whether the native graph was representable.
    const nativeBinding = view.sheetId && view.tableUid && datasetIds ? {
      sourceFormat: model.sourceFormat, dataSheetId: view.sheetId, tableId: view.tableUid,
      tableType: model.tableType, dataFormat: model.dataFormat,
      datasetIds, viewDatasetIds: graph?.datasetIds || datasetIds,
      xDatasetId: view.xDatasetId || '', rowTitlesDatasetId: view.rowTitlesDatasetId || '',
      graphId: graph?.id || '', graphDatasetIds: graph?.nativeGraphDatasetIds || graph?.datasetIds || [],
      graphPlotIds: graph?.nativeGraphPlotIds || graph?.plotIds || [], nativePlotStyles: graph?.presentation?.nativePlotStyles || [],
      ...(writable ? (!graph?{sourceTableOnly:true}:{})
        : graph?.graphBinaryBytes ? {tableRetentionOnly:true} : {retentionOnly:true})
    } : null;
    const graphDescriptor = graph ? { ...graph } : null;
    if (graphDescriptor) delete graphDescriptor.graphBinaryBytes;
    return { schema: reader.schema, matrix: projectedMatrix, exclusions,
      ...(temporalX ? { xCoordinate: clonePrismNativeValue(model.xCoordinate) } : {}),
      ...(graph?.graphBinaryBytes ? { nativeGraphBinaryBytes: graph.graphBinaryBytes } : {}),
      ...(nativeBinding ? { nativeBinding } : {}),
      ...(sourceTable ? { sourceTable } : {}),
      ...(analyses?.analyses.length || graph?.fit ? { analysisSource, prismAnalyses:analyses?.analyses || [], prismPreferredAnalysis:preferred } : {}),
      components: graph ? [graph.component] : components,
      ...(graphDescriptor ? { graph: clonePrismNativeValue(graphDescriptor) } : {}) };
  }

  tableImport.planIndependentSummaryCopy = planIndependentSummaryCopy;

  // Coverage is a workspace-view decision only. Do not remove columns from
  // the canonical source, renumber dataset identities, or grant write access.
  function isUnusedPrismDataset(series){
    return isPrismBlankCell(series.title)
      && Array.isArray(series.subcolumns) && series.subcolumns.length > 0
      && series.subcolumns.every(column =>
        Array.isArray(column.values) && column.values.every(isPrismBlankCell)
        && !(column.excludedRows || []).length
        && (column.flagsByRow || []).every(flags => Array.isArray(flags)
          && flags.every(flag => ['NUMERIC','POSITIVE','INTEGER'].includes(flag))));
  }

  function prismAnalysisReferencesValue(value, id){
    if(value === id) return true;
    if(!value || typeof value !== 'object') return false;
    return Object.values(value).some(item => prismAnalysisReferencesValue(item, id));
  }

  function hasIndependentPrismAnalysisReference(definition, native, id){
    const descriptor = definition.nativeDescriptor;
    const sheet = descriptor?.sheet;
    const ids = new Set([
      ...(definition.datasetIds || []), ...(descriptor?.inputDatasets || []),
      ...(sheet?.inputDataSets || []).map(prismInputDataSetId)
    ]);
    const sameSheet = (definition.sourceSheetIds || []).includes(native.sheetId)
      || (descriptor?.inputSheets || []).includes(native.sheetId);
    if(prismAnalysisReferencesValue(descriptor?.parameters || definition.settings, id)) return true;
    if(!ids.has(id) && !(sameSheet && !ids.size)) return false;
    // A verified, uncalculated all-data selection lists even unused capacity.
    // Unknown calculation/selection status or explicit parameter references
    // are not evidence of unused capacity.
    return !(sheet?.isAllDataAnalyzed === true && sheet?.isCalculated === false);
  }

  const prismDataOnlyLimitation = 'This data-only view does not reproduce an original Prism graph.';

  function markPrismDataOnly(meta){
    if(!meta || meta.supported === false) return meta;
    return { ...meta, nativeGraphImported: false, graphTypeSource: 'source-table-only',
      importLimitations: [...new Set([...(meta.importLimitations || []), prismDataOnlyLimitation])] };
  }

  // Independently qualify a raw table's ordinary component projection. Native
  // graph identity and style are deliberately absent from the source model.
  // A data-only owner must expose the actual observations, not substitute a
  // different graph or silently discard occupied physical source cells.
  function prepareRawPrismSource(native){
    const model = native?.canonicalModel;
    if(!model || !native.sheetId || !native.tableUid
      || !['raw-values', 'raw-replicates'].includes(native.dataShape?.kind)
      || !prismSourceModel.supportsEditableSourceFormat(model.tableType, model.dataFormat)) return null;
    // The retained native view is a serialized model: projected series and
    // physical source series are separate copies. Select the physical series
    // themselves, so the canonical projection can resolve their ownership.
    const built = buildCanonicalPrismImport({ ...model, ySeries: model.sourceYSeries });
    const source = built.sourceTable;
    if(built.meta?.supported !== true || !source || built.rows.length < 2
      || !Array.isArray(source.sourceColumns) || !Array.isArray(source.sourceCells)) return null;
    const ids = new Set(native.sourceDatasetIds || []);
    const columns = source.sourceColumns;
    if(!ids.size || !columns.length || columns.some((col, index) => !col
      || col.tableUid !== native.tableUid || col.physicalColumn !== index || !ids.has(col.datasetUid))
      || new Set(columns.map(col => col.datasetUid)).size !== ids.size) return null;
    const occupied = new Set(source.sourceCells.flat().filter(cell => cell && cell.physicalRow != null)
      .map(cell => `${cell.physicalRow}:${cell.physicalColumn}`));
    if(!source.data.slice(1).some(row => row.some(value => !isPrismBlankCell(value)))
      || source.data.slice(1).some((row, index) => row.some((value, col) =>
        !isPrismBlankCell(value) && !occupied.has(`${index}:${col}`)))) return null;
    return built;
  }

  function planRawPrismSourceView(native){
    const built = prepareRawPrismSource(native);
    if(!built) return null;
    return { id: `${native.sheetId}:raw-data-only`, tableId: native.sheetId, graphId: '',
      title: `${native.title || 'Prism table'} (data only)`,
      prismMeta: markPrismDataOnly(built.meta), graphDataSetIds: [], viewDataSetIds: [] };
  }

  function resolveNativeGroupedHeatmapFrame(info){
    const showFrame = info?.axisFrameGrid?.showFrame;
    const frameStyle = info?.cartesianAxisPresentation?.frameStyle;
    if(showFrame === true && frameStyle === 'plain'){
      return { supported: true, matrixBorder: true };
    }
    if(showFrame === false && frameStyle === 'none'){
      return { supported: true, matrixBorder: false };
    }
    return { supported: false,
      reason: 'The native grouped Heatmap frame style has no exact ordinary matrix-border mapping.' };
  }

  function resolveNativeRawHeatmapPresentation(info){
    const evidence = info?.graphFamilyEvidence?.evidence?.rawValueHeatmap;
    if(info?.graphFamilyEvidence?.family !== 'heatmap' || !evidence) return null;
    const styles = tableImport.resolvePrismFontStyles(info);
    const fontStyles = Object.fromEntries([
      ['graphTitle', styles.graphTitle],
      ['yTitle', styles.yTitle],
      ['__collection__:columnLabels', styles.xTick],
      ['__collection__:rowLabels', styles.yTick]
    ].filter(([, style]) => style && Object.keys(style).length));
    return {
      view: 'values',
      title: info.graphTitleVisible === false ? '' : normalizePrismString(info.labels?.title || ''),
      yLabel: normalizePrismString(info.labels?.yLabel || ''),
      showValues: false,
      showValuesUserOverride: true,
      matrixExtentPt: evidence.matrixExtentPt,
      colors: { negative: '#0000ff', zero: '#ffffff', positive: '#ff6304' },
      valueScale: { min: evidence.min, max: evidence.max },
      matrixAppearance: {
        colorBarWidthPx: evidence.colorBarWidthPx, colorBarGapPx: evidence.colorBarGapPx,
        squareFrame: true, rowLabels: 'hidden', columnLabels: 'bottom', columnRotation: 'horizontal',
        cellGrid: false, matrixBorder: true, colorBarTickCount: evidence.legendTickCount
      },
      clustering: {
        rows: { enabled: false, showDendrogram: false },
        columns: { enabled: false, showDendrogram: false },
        linkage: 'average'
      },
      clusterControlsTouched: true,
      ...(Object.keys(fontStyles).length ? { fontStyles } : {})
    };
  }

  function planGroupedHeatmapView(view, native, sourceView){
    const candidate = view.groupedReductionCandidate;
    const built = prepareRawPrismSource(native);
    if(!built || built.meta.tableFormat !== 'grouped' || !sourceView) return null;
    const {meta, sourceTable} = built;
    if(meta.conditionLabels.length !== candidate.rows || meta.groupLabels.length !== candidate.columns) return null;
    // The preflight uses physical source slots and the ordinary reducer; the
    // publication transaction will repeat admission with the live owner IDs.
    const rowIds = sourceTable.data.map((_,i)=>i);
    const columnIds = sourceTable.sourceColumns.map((_,i)=>i);
    const prepared = Shared.linkedDatasets.prepareGroupedReduction({
      cells:sourceTable.data,revision:0,rowIds,columnIds
    }, {type:'box',data:built.rows,exclusions:built.exclusions,config:{tableFormat:'grouped',grouped:{
      groups:meta.groupLabels,conditions:meta.conditionLabels,replicatesPerGroup:meta.conditionLabels.length
    }}}, 'native-heatmap-preflight', {...sourceTable.projection,sourceRowIds:rowIds,sourceColumnIds:columnIds}, candidate.recipe);
    if(!tableImport.matchesGroupedHeatmapDomain(prepared.data,candidate)) return null;
    const hasMissingCells=prepared.data.slice(1).some(row=>row.slice(1).some(value=>value==null));
    const domain=Shared.linkedDatasets.groupedReductionDomain(prepared.data);
    const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)
      &&Math.abs(a-b)<=1e-12*Math.max(1,Math.abs(a),Math.abs(b));
    const staleAutomaticRange=(candidate.range.autoMin&&!near(candidate.range.min,domain?.min))
      ||(candidate.range.autoMax&&!near(candidate.range.max,domain?.max));
    const effectiveRange={
      min:candidate.range.autoMin?domain?.min:candidate.range.min,
      max:candidate.range.autoMax?domain?.max:candidate.range.max
    };
    const tickStyle=Shared.quantitativeRamp.normalizeStyle({version:1,palette:candidate.palette,
      scale:{mode:'linear',min:null,max:null,interpolation:'toward-next',outOfRange:'missing'},missingColor:'#ffffff'});
    const automaticTickCount=Shared.heatmapScaleModel.createHeatmapValueRamp(effectiveRange,tickStyle).legendTicks().length;
    const colorBarTickCount=staleAutomaticRange||candidate.legendTickCount===automaticTickCount
      ? null:candidate.legendTickCount;
    const matrixAppearance={rowLabels:'left',columnLabels:'bottom',columnRotation:'horizontal',cellGrid:false,colorBarWidthPx:24.5,
      ...(hasMissingCells?{missingMarker:'cross'}:{}),
      ...(candidate.matrixBorder?{matrixBorder:true}:{}),
      ...(colorBarTickCount!==null?{colorBarTickCount}:{})};
    return { ...view, groupedReductionPlan:{...candidate,sourceViewId:sourceView.id,
      ...(Object.keys(matrixAppearance).length?{matrixAppearance}:{} )}, prismMeta:{
      ...view.prismMeta,supported:true,component:'heatmap',kind:'heatmap',graphType:'heatmap',
      adapter:'prism-grouped-reduction',unsupportedReason:'',
      importLimitations:['Grouped reduction and perceptual scale endpoints reconstructed. Native graph geometry and editable copy are not yet certified.']
    }};
  }

  tableImport.matchesGroupedHeatmapDomain = function matchesGroupedHeatmapDomain(data, candidate){
    if(data.length !== candidate.rows+1 || data.some(row=>row.length !== candidate.columns+1)) return false;
    const domain=Shared.linkedDatasets.groupedReductionDomain(data);
    if(!domain) return false;
    const {min,max}=domain;
    const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-12*Math.max(1,Math.abs(a),Math.abs(b));
    const range=candidate.range;
    return Number.isFinite(min) && Number.isFinite(max)
      && Number.isFinite(range?.min) && Number.isFinite(range?.max)
      && typeof range.autoMin==='boolean' && typeof range.autoMax==='boolean'
      && (range.autoMin && range.autoMax ? range.min<=range.max : range.min<range.max)
      && (!range.autoMin || near(min,range.min)) && (!range.autoMax || near(max,range.max));
  };

  // Workspace admission is separate from native source/writeback admission.
  // Summary owners use their typed role projection. Raw source-only owners
  // use the ordinary canonical table adapter; neither claims a native graph.
  tableImport.planPrismWorkspaceImport = function planPrismWorkspaceImport(result){
    const tables = Array.isArray(result?.prismTables) ? result.prismTables : [];
    const nativeTableViews = Array.isArray(result?.prismNativeTableViews) ? result.prismNativeTableViews : [];
    const views = result?.prismImportViews?.length ? result.prismImportViews : tables.map(table => ({
      id: table.id, tableId: table.id, graphId: '', title: table.title, prismMeta: table.prismMeta
    }));
    const admitted = new Map();
    const physicalSources = new Map();
    const projected = views.map(view => {
      if(!view.graphId || view.prismMeta?.supported !== false) return view;
      const matches = nativeTableViews.filter(native => native.sheetId === view.tableId
        && native.summaryGraphCopies?.some(graph => graph.id === view.graphId));
      if(matches.length !== 1 || views.filter(candidate => candidate.graphId === view.graphId).length !== 1) return view;
      try{
        const summaryPlan = planIndependentSummaryCopy(matches[0], view.graphId, physicalSources);
        const graph = summaryPlan.graph;
        if(!graph || !summaryPlan.components.includes(graph.component)) return view;
        let importLimitations = graph.importLimitations || [];
        if(!graph.fit && ['line','scatter'].includes(graph.component) && summaryPlan.prismAnalyses?.length){
          const {batch,bridges} = prismAnalyses.planXYOwnerImport({analysisSource:summaryPlan.analysisSource,
            prismAnalyses:summaryPlan.prismAnalyses,prismExclusions:summaryPlan.exclusions},graph.component,summaryPlan.matrix,
            Shared.summaryData.analysisSnapshot(summaryPlan.schema,summaryPlan.matrix,summaryPlan.exclusions));
          const regression = batch?.status==='supported' && (batch.regression || batch.datasets?.[0]);
          if(regression){
            const calculated = batch.analysisIds?.every(id=>bridges.some(bridge=>bridge.analysisId===id && prismAnalyses.isNativeAnalysisCalculated(bridge)));
            const modelLabel = regression.controls.regressionMode === 'doseResponse4pl' ? '4PL regression' : 'Linear regression';
            importLimitations = importLimitations.length ? [calculated
              ? `${modelLabel} and requested bands are recomputed from source data; native fitted-curve and band styling is not imported.`
              : `${modelLabel} parameters are configured; calculate to display the fit and requested bands. Native fitted-curve and band styling is not imported.`] : [];
            if(regression.deferredNativeOutputs?.length) importLimitations.push(NATIVE_OLS_REPORT_LIMITATION);
          }else if(bridges.length){
            importLimitations = [...importLimitations,'Native analysis definitions are retained; the requested model or options cannot be automatically executed.'];
          }
        }
        if(summaryPlan.xCoordinate) importLimitations = [...importLimitations,
          'Elapsed-time coordinates use their native units; native source-table writeback is not supported.'];
        admitted.set(view.graphId, graph.datasetIds);
        return { ...view, summaryPlan, prismMeta: { ...view.prismMeta,
          importLimitations,
          supported: true, component: graph.component, kind: graph.component,
          graphType: graph.graphType, adapter: 'prism-independent-summary', unsupportedReason: '' } };
      }catch(error){
        return { ...view, prismMeta: { ...view.prismMeta,
          unsupportedReason: `Summary graph unavailable: ${error.message}` } };
      }
    });
    // If an original graph cannot be reproduced, or the admitted graphs
    // omit meaningful datasets, expose the full typed source as a clearly
    // labelled data-only owner. Unnamed, empty, unreferenced capacity alone
    // does not warrant another workspace tab.
    const referencedDatasetIds = new Set([
      ...views.flatMap(view => view.graphId ? (view.graphDataSetIds || []) : []),
      ...(result?.prismNativeGraphInventory || []).flatMap(graph => [
        ...(graph.inputDatasetUids || []),
        ...(graph.plots || []).map(plot => plot.datasetUid)
      ])
    ]);
    const fullyAdmitted = new Set(nativeTableViews.filter(native => {
      const associated = views.filter(view => view.tableId === native.sheetId && view.graphId);
      if(!associated.length || !associated.every(view => admitted.has(view.graphId))) return false;
      const model = native.canonicalModel;
      const series = model.sourceYSeries || model.ySeries || [];
      const sourceIds = summaryGraphDatasetIds(series);
      const covered = new Set(associated.flatMap(view => admitted.get(view.graphId)));
      const nativeGraphInputs = new Set((native.summaryGraphCopies || [])
        .flatMap(graph => graph.nativeGraphDatasetIds || graph.datasetIds || []));
      const analyses = [...(native.prismAnalyses || []), ...(result?.prismNativeAnalysisDescriptors || [])];
      return sourceIds?.every((id,index) => covered.has(id) || (
        isUnusedPrismDataset(series[index])
        && !referencedDatasetIds.has(id) && !nativeGraphInputs.has(id)
        && !analyses.some(definition => hasIndependentPrismAnalysisReference(definition,native,id))
      )) === true;
    }).map(native => native.sheetId));
    for (const native of nativeTableViews) {
      const covered = fullyAdmitted.has(native.sheetId);
      const owners = projected.filter(view => view.tableId === native.sheetId);
      const onlyComputedGraphs = covered && owners.length > 0
        && owners.every(view => view.summaryPlan?.sourceTable?.computed);
      if ((covered && !onlyComputedGraphs) || !native.sheetId || !native.tableUid
        || nativeTableViews.filter(candidate => candidate.sheetId === native.sheetId).length !== 1
        || owners.some(view => !view.graphId && view.prismMeta?.supported !== false)) continue;
      if(['raw-values', 'raw-replicates'].includes(native.dataShape?.kind)){
        // A graph-backed owner already retains its full canonical source.
        // Do not add a duplicate data-only tab merely for an unsupported sibling graph.
        if(projected.some(view => view.tableId === native.sheetId && view.prismMeta?.supported === true)) continue;
        const sourceView = planRawPrismSourceView(native);
        if(sourceView){
          const existing = projected.findIndex(view => view.tableId === native.sheetId && !view.graphId);
          if(existing < 0) projected.push(sourceView);
          else projected[existing] = sourceView;
          fullyAdmitted.add(native.sheetId);
        }
        continue;
      }
      try {
        const summaryPlan = planIndependentSummaryCopy(native, null, physicalSources);
        if (!summaryPlan.nativeBinding || (onlyComputedGraphs && !summaryPlan.nativeBinding.sourceTableOnly)) continue;
        // A data-only view is not a claim about the original native graph.
        const component = summaryPlan.components[0];
        const title = `${native.title || 'Prism table'} (data only)`;
        const tableOnly = { id: `${native.sheetId}:summary-data-only`, tableId: native.sheetId,
          graphId: '', title, summaryPlan, prismMeta: { sourceFormat: native.sourceFormat || native.canonicalModel.sourceFormat,
            tableType: native.tableType || native.canonicalModel.tableType, dataFormat: native.dataFormat || native.canonicalModel.dataFormat,
            supported: true, component, kind: component, adapter: 'prism-independent-summary',
            importLimitations: ['Entered summary data imported; this view does not reproduce an original Prism graph.',
              ...(summaryPlan.xCoordinate ? ['Elapsed-time coordinates use their native units; native source-table writeback is not supported.'] : [])] } };
        const existing = projected.findIndex(view => view.tableId === native.sheetId && !view.graphId);
        if (existing < 0) projected.push(tableOnly);
        else projected[existing] = tableOnly;
        fullyAdmitted.add(native.sheetId);
      } catch (_error) {
        // The original unsupported inventory is the truthful result if the
        // typed table itself cannot be projected.
      }
    }
    for(const native of nativeTableViews){
      const candidates = projected.filter(view=>view.tableId===native.sheetId && view.groupedReductionCandidate);
      if(!candidates.length) continue;
      const rawView = planRawPrismSourceView(native);
      if(rawView?.prismMeta?.tableFormat !== 'grouped') continue;
      const sourceView = projected.find(view=>view.tableId===native.sheetId && view.prismMeta?.supported===true
        && view.prismMeta.component==='box' && view.prismMeta.tableFormat==='grouped'
        && (!view.graphId || JSON.stringify(view.viewDataSetIds)===JSON.stringify(candidates[0].groupedReductionCandidate.nativeBinding.viewDatasetIds))) || rawView;
      for(const view of candidates){
        try{
          const admittedView=planGroupedHeatmapView(view,native,sourceView);
          if(!admittedView) continue;
          if(!projected.includes(sourceView)) projected.push(sourceView);
          projected[projected.indexOf(view)]=admittedView;
        }catch(error){
          view.prismMeta={...view.prismMeta,unsupportedReason:`Grouped Heatmap source not admitted: ${error.message}`};
        }
      }
    }
    // P1: initialize Graph and Statistics off only for a positively
    // identified, admitted table-only view with no admitted analysis. Graph
    // views, grouped reductions, analysis sources and analysis owners keep
    // their ordinary initial presentation.
    const admittedGroupedSources = new Set(projected
      .filter(view => view?.groupedReductionPlan?.sourceViewId)
      .map(view => view.groupedReductionPlan.sourceViewId));
    const viewsWithDefaults = projected.map(view => {
      if (!view || view.prismMeta?.supported !== true) return view;
      if (view.graphId || view.groupedReductionPlan || admittedGroupedSources.has(view.id)) return view;
      if (view.summaryPlan){
        if (view.summaryPlan.graph || view.summaryPlan.prismAnalyses?.length) return view;
      }
      if (view.prismAnalyses?.length || view.analysisSource) return view;
      if (view.prismMeta?.nativeAnalysisUids?.length
        || view.prismMeta?.nativeLineageStatus === 'analysis-derived') return view;
      return { ...view, initialPanelVisibility: { graph: false, statistics: false } };
    });
    return { views: viewsWithDefaults,
      tables: tables.filter(table => !fullyAdmitted.has(table.id)),
      nativeTableViews: nativeTableViews.filter(native => !fullyAdmitted.has(native.sheetId)) };
  };

  function makePrismImportResult(rows, meta, exclusions = null){
    const cells = Array.isArray(exclusions?.cells) ? exclusions.cells : [];
    return {
      rows: Array.isArray(rows) ? rows : [],
      meta,
      exclusions: cells.length ? { rows: [], cols: [], cells } : null
    };
  }

  function canonicalPrismSourceMap(model, rows, meta){
    const tableType = String(model?.tableType || '').toLowerCase();
    const sourceRowCount = prismCanonicalRowCount(model);
    const headerRows = meta?.adapter === 'survival' ? 0
      : (['box-grouped', 'box-column-row-bars'].includes(meta?.adapter) ? 2 : 1);
    const dataRows = [];
    let conditionRows = [];
    if(meta?.adapter === 'box-column-row-bars'){
      conditionRows = meta.sourceRows.slice();
      dataRows.push({ sourceRow: null, replicateIndex: 0 });
    }else if(meta?.adapter === 'box-grouped' || (tableType === 'grouped' && meta?.adapter === 'box-single')){
      conditionRows = groupedPrismConditionRows(model);
      for(let replicateIndex = 0; replicateIndex < Math.max(0, rows.length - headerRows); replicateIndex += 1){
        dataRows.push({ sourceRow: null, replicateIndex });
      }
    }else if(tableType === 'column' && meta?.adapter === 'box-single' && String(model?.dataFormat || '').toLowerCase() === 'y_replicates'){
      for(let dataRow = 0; dataRow < Math.max(0, rows.length - headerRows); dataRow += 1){
        dataRows.push({ sourceRow: sourceRowCount ? dataRow % sourceRowCount : dataRow,
          replicateIndex: sourceRowCount ? Math.floor(dataRow / sourceRowCount) : 0 });
      }
    }else{
      for(let dataRow = 0; dataRow < Math.max(0, rows.length - headerRows); dataRow += 1){
        dataRows.push({ sourceRow: dataRow, replicateIndex: null });
      }
    }
    return { version: 1, dataRows, conditionRows };
  }

  function compactPrismImportResult(result, model){
    if(!result || result?.meta?.supported === false){
      return result;
    }
    const rows = Array.isArray(result.rows) ? result.rows : [];
    const adapter = String(result?.meta?.adapter || '');
    const headerRows = adapter === 'survival' ? 0
      : (['box-grouped', 'box-column-row-bars'].includes(adapter) ? 2 : 1);
    const rowMap = new Map();
    const compactRows = [];
    const compactSourceRows = [];
    const sourceMap = result?.meta?.prismSourceMap;
    rows.forEach((row, rowIndex) => {
      const keep = rowIndex < headerRows
        || (result.meta?.component === 'line' && result.meta?.tableType === 'column')
        || (Array.isArray(row) && row.some(cell => !isPrismBlankCell(cell)));
      if(!keep){
        return;
      }
      rowMap.set(rowIndex, compactRows.length);
      compactRows.push(row);
      if(rowIndex >= headerRows && sourceMap?.version === 1){
        compactSourceRows.push(sourceMap.dataRows?.[rowIndex - headerRows] || null);
      }
    });
    if(compactRows.length <= headerRows){
      return makePrismImportResult([], buildPrismUnsupportedMeta(model, 'Prism table contains no raw observations.'));
    }
    const compactCells = (result?.exclusions?.cells || []).flatMap(cell => {
      const mappedRow = rowMap.get(Number(cell?.row));
      const col = Number(cell?.col);
      return Number.isInteger(mappedRow) && Number.isInteger(col)
        ? [{ row: mappedRow, col }]
        : [];
    });
    const meta = sourceMap?.version === 1
      ? { ...result.meta, prismSourceMap: { ...sourceMap, dataRows: compactSourceRows } }
      : result.meta;
    return makePrismImportResult(compactRows, meta, { cells: compactCells });
  }

  function buildCanonicalPrismXYImport(model){
    const xSeries = model?.x;
    const ySeries = model?.ySeries || [];
    if(!xSeries?.subcolumns?.length || !ySeries.length){
      return makePrismImportResult([], buildPrismUnsupportedMeta(model, 'Prism XY table is missing X or Y data.'));
    }
    const xSubcolumn = xSeries.subcolumns[0];
    const replicateCount = Math.max(1, ...ySeries.map(series => Math.max(1, series?.subcolumns?.length || 0)));
    const groupedScatter = replicateCount > 1
      && !['line', 'strip', 'box', 'bar', 'violin'].includes(model.graphType);
    const groupLabels = ySeries.map((series, index) => normalizePrismString(series.title)
      || `${groupedScatter ? 'Group' : 'Series'} ${index + 1}`);
    const rowCount = prismCanonicalRowCount(model);
    const rowLabels = Array.from({ length: rowCount }, (_, rowIndex) => prismCanonicalValue(model?.rowTitles?.subcolumns?.[0], rowIndex));
    const xTitle = normalizePrismString(xSeries.title) || 'X';
    if(['strip', 'box', 'bar', 'violin'].includes(model.graphType)){
      const hasRowTitles = !!model.rowTitles;
      const prefix = hasRowTitles ? 2 : 1;
      const header = hasRowTitles ? [model.rowTitles.title || 'Row', xTitle] : [xTitle];
      const seriesColumns = ySeries.map((series, index) => {
        const columns = Array.from({ length: replicateCount }, (_, rep) => prefix + index * replicateCount + rep);
        for(let rep = 0; rep < replicateCount; rep++){
          header.push(rep === 0 ? groupLabels[index] : `${groupLabels[index]} Rep ${rep + 1}`);
        }
        return columns;
      });
      const rows = [header];
      const excludedCells = [];
      for(let sourceRow = 0; sourceRow < rowCount; sourceRow++){
        const row = hasRowTitles ? [rowLabels[sourceRow], prismCanonicalValue(xSubcolumn, sourceRow)]
          : [prismCanonicalValue(xSubcolumn, sourceRow)];
        const sources = hasRowTitles ? [model.rowTitles.subcolumns[0], xSubcolumn] : [xSubcolumn];
        ySeries.forEach(series => {
          for(let rep = 0; rep < replicateCount; rep++){
            row.push(prismCanonicalValue(series.subcolumns[rep], sourceRow));
            sources.push(series.subcolumns[rep]);
          }
        });
        sources.forEach((source, col) => {
          if(prismCanonicalExcluded(source, sourceRow)) excludedCells.push({ row: sourceRow + 1, col });
        });
        rows.push(row);
      }
      return makePrismImportResult(rows, {
        kind: 'column', component: 'box', adapter: 'box-xy-categorical', supported: true,
        sourceFormat: model.sourceFormat, tableType: 'xy', tableFormat: 'single',
        dataFormat: model.dataFormat, tableClass: model.tableClass,
        graphType: model.graphType, graphTypeSource: model.graphTypeSource,
        pointMode: model.pointMode || '',
        flipAxes: model.flipAxes === true,
        replicatesCount: replicateCount, seriesCount: ySeries.length, groupLabels, xTitle,
        prismGraphPresentation: { version: 1, kind: 'xy-row-means', xColumn: prefix - 1,
          rowTitleColumn: hasRowTitles ? 0 : null, seriesColumns }
      }, { cells: excludedCells });
    }
    const graphType = model.graphType === 'line' ? 'line' : 'scatter';
    const graphTypeSource = model.graphTypeSource || 'default';

    if(graphType === 'line' && replicateCount === 1){
      const rows = [[xTitle, ...groupLabels]];
      const excludedCells = [];
      for(let rowIndex = 0; rowIndex < rowCount; rowIndex += 1){
        const row = [prismCanonicalValue(xSubcolumn, rowIndex)];
        if(prismCanonicalExcluded(xSubcolumn, rowIndex)){
          excludedCells.push({ row: rowIndex + 1, col: 0 });
        }
        ySeries.forEach((series, seriesIndex) => {
          const subcolumn = series.subcolumns?.[0] || null;
          row.push(prismCanonicalValue(subcolumn, rowIndex));
          if(prismCanonicalExcluded(subcolumn, rowIndex)){
            excludedCells.push({ row: rowIndex + 1, col: seriesIndex + 1 });
          }
        });
        rows.push(row);
      }
      return makePrismImportResult(rows, {
        kind: 'line',
        component: 'line',
        adapter: 'xy-series',
        supported: true,
        sourceFormat: model.sourceFormat,
        tableType: 'xy',
        tableFormat: 'single',
        dataFormat: model.dataFormat,
        tableClass: model.tableClass,
        graphType,
        graphTypeSource,
        replicatesCount: 1,
        seriesCount: groupLabels.length,
        groupLabels,
        rowLabels,
        xTitle,
        dateX: model?.xFormat === 'date'
      }, { cells: excludedCells });
    }

    if(graphType === 'scatter' && replicateCount > 1){
      const header = rawXYGroupedHeaders.fromLabels('scatter', xTitle, groupLabels, replicateCount);
      const rows = [header];
      const excludedCells = [];
      for(let rowIndex = 0; rowIndex < rowCount; rowIndex += 1){
        const row = [rowLabels[rowIndex] || '', prismCanonicalValue(xSubcolumn, rowIndex)];
        if(prismCanonicalExcluded(xSubcolumn, rowIndex)){
          excludedCells.push({ row: rowIndex + 1, col: 1 });
        }
        ySeries.forEach((series, seriesIndex) => {
          for(let rep = 0; rep < replicateCount; rep += 1){
            const subcolumn = series.subcolumns?.[rep] || null;
            const col = 2 + seriesIndex * replicateCount + rep;
            row.push(prismCanonicalValue(subcolumn, rowIndex));
            if(prismCanonicalExcluded(subcolumn, rowIndex)){
              excludedCells.push({ row: rowIndex + 1, col });
            }
          }
        });
        rows.push(row);
      }
      return makePrismImportResult(rows, {
        kind: 'scatter',
        component: 'scatter',
        adapter: 'scatter-grouped',
        supported: true,
        sourceFormat: model.sourceFormat,
        tableType: 'xy',
        tableFormat: 'grouped',
        dataFormat: model.dataFormat,
        tableClass: model.tableClass,
        graphType,
        graphTypeSource,
        replicatesCount: replicateCount,
        seriesCount: groupLabels.length,
        groupLabels,
        rowLabels,
        xTitle,
        dateX: model?.xFormat === 'date'
      }, { cells: excludedCells });
    }

    if(replicateCount > 1){
      const header = rawXYGroupedHeaders.fromLabels('line', xTitle, groupLabels, replicateCount);
      const rows = [header];
      const excludedCells = [];
      for(let rowIndex = 0; rowIndex < rowCount; rowIndex += 1){
        const row = [prismCanonicalValue(xSubcolumn, rowIndex)];
        if(prismCanonicalExcluded(xSubcolumn, rowIndex)){
          excludedCells.push({ row: rowIndex + 1, col: 0 });
        }
        ySeries.forEach((series, seriesIndex) => {
          for(let rep = 0; rep < replicateCount; rep += 1){
            const subcolumn = series.subcolumns?.[rep] || null;
            const col = 1 + seriesIndex * replicateCount + rep;
            row.push(prismCanonicalValue(subcolumn, rowIndex));
            if(prismCanonicalExcluded(subcolumn, rowIndex)){
              excludedCells.push({ row: rowIndex + 1, col });
            }
          }
        });
        rows.push(row);
      }
      return makePrismImportResult(rows, {
        kind: 'line',
        component: 'line',
        adapter: 'xy-series',
        supported: true,
        sourceFormat: model.sourceFormat,
        tableType: 'xy',
        tableFormat: 'grouped',
        dataFormat: model.dataFormat,
        tableClass: model.tableClass,
        graphType,
        graphTypeSource,
        replicatesCount: replicateCount,
        seriesCount: groupLabels.length,
        groupLabels,
        rowLabels,
        xTitle,
        dateX: model?.xFormat === 'date'
      }, { cells: excludedCells });
    }

    if(ySeries.length > 1){
      const rows = [rawXYGroupedHeaders.fromLabels('scatter', xTitle, groupLabels, 1)];
      const excludedCells = [];
      for(let rowIndex = 0; rowIndex < rowCount; rowIndex += 1){
        const row = [rowLabels[rowIndex] || '', prismCanonicalValue(xSubcolumn, rowIndex)];
        if(prismCanonicalExcluded(xSubcolumn, rowIndex)){
          excludedCells.push({ row: rowIndex + 1, col: 1 });
        }
        ySeries.forEach((series, seriesIndex) => {
          const subcolumn = series.subcolumns?.[0] || null;
          row.push(prismCanonicalValue(subcolumn, rowIndex));
          if(prismCanonicalExcluded(subcolumn, rowIndex)){
            excludedCells.push({ row: rowIndex + 1, col: 2 + seriesIndex });
          }
        });
        rows.push(row);
      }
      return makePrismImportResult(rows, {
        kind: 'scatter',
        component: 'scatter',
        adapter: 'scatter-grouped',
        supported: true,
        sourceFormat: model.sourceFormat,
        tableType: 'xy',
        tableFormat: 'grouped',
        dataFormat: model.dataFormat,
        tableClass: model.tableClass,
        graphType,
        graphTypeSource,
        replicatesCount: 1,
        seriesCount: groupLabels.length,
        groupLabels,
        rowLabels,
        xTitle,
        dateX: model?.xFormat === 'date'
      }, { cells: excludedCells });
    }

    const ySeries0 = ySeries[0];
    const ySubcolumn = ySeries0.subcolumns?.[0] || null;
    const yTitle = normalizePrismString(ySeries0.title) || 'Y';
    const rows = [['Labels', xTitle, yTitle]];
    const excludedCells = [];
    for(let rowIndex = 0; rowIndex < rowCount; rowIndex += 1){
      rows.push([
        rowLabels[rowIndex] || '',
        prismCanonicalValue(xSubcolumn, rowIndex),
        prismCanonicalValue(ySubcolumn, rowIndex)
      ]);
      if(prismCanonicalExcluded(xSubcolumn, rowIndex)){
        excludedCells.push({ row: rowIndex + 1, col: 1 });
      }
      if(prismCanonicalExcluded(ySubcolumn, rowIndex)){
        excludedCells.push({ row: rowIndex + 1, col: 2 });
      }
    }
    return makePrismImportResult(rows, {
      kind: 'scatter',
      component: 'scatter',
      adapter: 'xy-single',
      supported: true,
      sourceFormat: model.sourceFormat,
      tableType: 'xy',
      tableFormat: 'single',
      dataFormat: model.dataFormat,
      tableClass: model.tableClass,
      graphType,
      graphTypeSource,
      replicatesCount: 1,
      seriesCount: 1,
      groupLabels,
      xTitle,
      yTitles: [yTitle],
      dateX: model?.xFormat === 'date'
    }, { cells: excludedCells });
  }

  function buildCanonicalPrismColumnImport(model){
    if(String(model?.graphType || '').toLowerCase() === 'roc'){
      return buildCanonicalPrismRocImport(model);
    }
    if(model?.graphType === 'line'){
      // Column tables have no stored X dataset. Keep its projection blank;
      // Line interprets an entirely empty X column as observation indices.
      const built = buildCanonicalPrismXYImport({ ...model, tableType: 'xy',
        x: prismCanonicalSeries('X', [prismCanonicalSubcolumn(
          Array(prismCanonicalRowCount(model)).fill(''), [])]) });
      built.meta.tableType = 'column';
      return built;
    }
    const ySeries = model?.ySeries || [];
    if(!ySeries.length){
      return makePrismImportResult([], buildPrismUnsupportedMeta(model, 'Prism Column table contains no Y datasets.'));
    }
    const groupLabels = ySeries.map((series, index) => normalizePrismString(series.title) || `Series ${index + 1}`);
    const flattened = ySeries.map(series => {
      const values = [];
      const excluded = [];
      (series.subcolumns || []).forEach(subcolumn => {
        (subcolumn?.values || []).forEach((value, rowIndex) => {
          const targetRow = values.length;
          values.push(value ?? '');
          if(prismCanonicalExcluded(subcolumn, rowIndex)){
            excluded.push(targetRow);
          }
        });
      });
      return { values, excluded };
    });
    const maxRows = Math.max(0, ...flattened.map(entry => entry.values.length));
    const rows = [groupLabels.slice()];
    const excludedCells = [];
    for(let rowIndex = 0; rowIndex < maxRows; rowIndex += 1){
      const row = [];
      flattened.forEach((entry, colIndex) => {
        row.push(entry.values[rowIndex] ?? '');
        if(entry.excluded.includes(rowIndex)){
          excludedCells.push({ row: rowIndex + 1, col: colIndex });
        }
      });
      rows.push(row);
    }
    return makePrismImportResult(rows, {
      kind: 'column',
      component: 'box',
      adapter: 'box-single',
      supported: true,
      sourceFormat: model.sourceFormat,
      tableType: 'column',
      tableFormat: 'single',
      dataFormat: model.dataFormat,
      tableClass: model.tableClass,
      seriesCount: groupLabels.length,
      groupLabels,
      graphType: model.graphType || '',
      groupLayout: model.groupLayout || undefined,
      graphTypeSource: model.graphTypeSource || '',
      graphMetadataType: model.graphMetadataType || '',
      pointMode: model.pointMode || '',
      flipAxes: model.flipAxes === true
    }, { cells: excludedCells });
  }

  // Prism stores ROC input as two independent OneWay columns (one column per
  // outcome class), while Graphitix stores ROC input row-wise as
  // [class, score]. Keep this conversion explicit: a normal OneWay table must
  // remain a Box import unless a ROC graph has actually been associated with it.
  function buildCanonicalPrismRocImport(model){
    const entries = Array.isArray(model?.rocSeries)
      ? model.rocSeries
      : [{ label: normalizePrismString(model?.title), title: normalizePrismString(model?.title), ySeries: model?.ySeries }];
    const primarySeries = Array.isArray(entries[0]?.ySeries) ? entries[0].ySeries : [];
    if(primarySeries.length !== 2){
      return makePrismImportResult([], buildPrismUnsupportedMeta(model,
        'Prism ROC input requires two outcome columns.'));
    }
    const classTitles = primarySeries.map((series, index) => normalizePrismString(series?.title) || `Class ${index + 1}`);
    const alignedSeries = entries.map(entry => {
      const series = Array.isArray(entry.ySeries) ? entry.ySeries : [];
      return classTitles.map(title => series.filter((item, index) => (normalizePrismString(item.title) || `Class ${index + 1}`) === title));
    });
    if(new Set(classTitles).size !== 2 || alignedSeries.some(classes => classes.some(matches => matches.length !== 1))){
      return makePrismImportResult([], buildPrismUnsupportedMeta(model,
        'ROC curves must use the same two uniquely named outcome classes.'));
    }
    const scoreTitles = entries.map((entry, index) => normalizePrismString(entry?.label)
      || normalizePrismString(entry?.title) || normalizePrismString(model?.title) || `Score ${index + 1}`);
    const rows = [['Class', ...scoreTitles]];
    const excludedCells = [];
    const valuesFor = (series, classIndex) => {
      const source = Array.isArray(series?.[classIndex]?.subcolumns) ? series[classIndex].subcolumns : [];
      const values = [];
      source.forEach(subcolumn => {
        const length = Array.isArray(subcolumn?.values) ? subcolumn.values.length : 0;
        for(let rowIndex = 0; rowIndex < length; rowIndex += 1){
          values.push({ value: prismCanonicalValue(subcolumn, rowIndex), excluded: prismCanonicalExcluded(subcolumn, rowIndex) });
        }
      });
      return values;
    };
    for(let classIndex = 0; classIndex < classTitles.length; classIndex += 1){
      const classValues = alignedSeries.map(classes => valuesFor(classes.map(matches => matches[0]), classIndex));
      const maxRows = Math.max(0, ...classValues.map(values => values.length));
      for(let rowIndex = 0; rowIndex < maxRows; rowIndex += 1){
        const row = [classTitles[classIndex]];
        const rowExclusions = [];
        let hasValue = false;
        classValues.forEach((values, scoreIndex) => {
          const item = values[rowIndex] || { value: '' };
          row.push(item.value);
          if(!isPrismBlankCell(item.value)) hasValue = true;
          if(item.excluded){ rowExclusions.push({ col: scoreIndex + 1 }); }
        });
        if(hasValue){
          rows.push(row);
          rowExclusions.forEach(item => excludedCells.push({ row: rows.length - 1, col: item.col }));
        }
      }
    }
    return makePrismImportResult(rows, {
      kind: 'roc',
      component: 'roc',
      adapter: 'roc',
      supported: true,
      sourceFormat: model.sourceFormat,
      tableType: 'column',
      tableFormat: 'roc',
      dataFormat: model.dataFormat,
      tableClass: model.tableClass,
      graphType: 'roc',
      graphTypeSource: model.graphTypeSource || 'pzfx-roc-analysis',
      scoreTitles,
      classLabels: classTitles
    }, { cells: excludedCells });
  }

  // Prism Column may plot each source row as a separate bar, without a
  // statistical summary. The display is transposed into Graphitix's grouped
  // view; the original Column table and native source-cell IDs stay intact.
  function buildCanonicalPrismColumnRowBarsImport(model){
    const series = model.ySeries || [];
    if(!series.length || series.some(item => item.subcolumns?.length !== 1)){
      return makePrismImportResult([], buildPrismUnsupportedMeta(model,
        'Native row-wise bars require one value subcolumn per source dataset.'));
    }
    const count = prismCanonicalRowCount(model);
    const activeRows = Array.from({ length: count }, (_, row) => row).filter(row =>
      series.some(item => !isPrismBlankCell(prismCanonicalValue(item.subcolumns[0], row))));
    if(!activeRows.length){
      return makePrismImportResult([], buildPrismUnsupportedMeta(model, 'Native row-wise bar graph has no observations.'));
    }
    const categoryLabels = series.map((item, index) => normalizePrismString(item.title) || `Series ${index + 1}`);
    const titleColumn = model.rowTitles?.subcolumns?.[0] || null;
    const groupLabels = activeRows.map((sourceRow, index) =>
      normalizePrismString(prismCanonicalValue(titleColumn, sourceRow)) || `Row ${index + 1}`);
    const rows = [[], []];
    const excludedCells = [];
    const values = [];
    activeRows.forEach((sourceRow, groupIndex) => {
      series.forEach((item, categoryIndex) => {
        const col = groupIndex * series.length + categoryIndex;
        rows[0].push(categoryIndex === 0 ? groupLabels[groupIndex] : '');
        rows[1].push(categoryLabels[categoryIndex]);
        const subcolumn = item.subcolumns[0];
        values.push(prismCanonicalValue(subcolumn, sourceRow));
        if(prismCanonicalExcluded(subcolumn, sourceRow)) excludedCells.push({ row: 2, col });
      });
    });
    rows.push(values);
    return makePrismImportResult(rows, {
      kind: 'column', component: 'box', adapter: 'box-column-row-bars',
      supported: true, sourceFormat: model.sourceFormat,
      tableType: 'column', tableFormat: 'grouped',
      dataFormat: model.dataFormat, tableClass: model.tableClass,
      graphType: model.graphType, graphTypeSource: model.graphTypeSource,
      groupLayout: model.groupLayout || undefined,
      graphMetadataType: model.graphMetadataType || '',
      flipAxes: model.flipAxes === true,
      seriesCount: series.length, replicatesCount: 1,
      groupedReplicatesPerGroup: categoryLabels.length,
      groupLabels, conditionLabels: categoryLabels,
      sourceRows: activeRows,
      prismGraphPresentation: { version: 1, kind: 'column-row-bars',
        nativeDataSetAxis: 'category', categoryCount: categoryLabels.length }
    }, { cells: excludedCells });
  }

  // Conditions are physical source rows, not a list of nonempty numerical
  // observations. Preserve empty positions inside the occupied condition
  // extent, including explicitly named or excluded conditions. Unused
  // trailing editor capacity is not a condition.
  function groupedPrismConditionRows(model){
    const series = [...(model.sourceYSeries || model.ySeries || []), model.rowTitles];
    const count = prismCanonicalRowCount(model);
    let last = -1;
    for(let row = 0; row < count; row++){
      if(series.some(item => (item?.subcolumns || []).some(subcolumn =>
        !isPrismBlankCell(prismCanonicalValue(subcolumn,row)) || prismCanonicalExcluded(subcolumn,row)))){
        last = row;
      }
    }
    return Array.from({length:last+1},(_,row)=>row);
  }

  function buildCanonicalPrismGroupedImport(model){
    const ySeries = model?.ySeries || [];
    const sourceYSeries = model?.sourceYSeries || ySeries;
    if(!ySeries.length){
      return makePrismImportResult([], buildPrismUnsupportedMeta(model, 'Prism Grouped table contains no Y datasets.'));
    }
    if(model.categoricalRowsAsObservations){
      const count = Math.max(1, ...ySeries.map(series => series.subcolumns?.length || 0));
      const seriesColumns = ySeries.map((_, index) => Array.from({ length: count }, (_value, rep) => index * count + rep));
      const labels = ySeries.map((series, index) => normalizePrismString(series.title) || `Group ${index + 1}`);
      const rows = [ySeries.flatMap((_series, index) => Array.from({ length: count }, (_value, rep) => rep ? `${labels[index]} Rep ${rep + 1}` : labels[index]))];
      const excludedCells = [];
      for(let row = 0; row < prismCanonicalRowCount(model); row++){
        rows.push(ySeries.flatMap(series => Array.from({ length: count }, (_value, rep) => prismCanonicalValue(series.subcolumns?.[rep], row))));
        ySeries.forEach((series, index) => {
          for(let rep = 0; rep < count; rep++){
            if(prismCanonicalExcluded(series.subcolumns?.[rep], row)) excludedCells.push({ row: row + 1, col: index * count + rep });
          }
        });
      }
      return makePrismImportResult(rows, {
        kind: 'column', component: 'box', adapter: 'box-categorical-rows', supported: true,
        sourceFormat: model.sourceFormat, tableType: model.tableType, tableFormat: 'single',
        dataFormat: model.dataFormat, tableClass: model.tableClass,
        replicatesCount: count, seriesCount: ySeries.length, groupLabels: labels,
        graphType: model.graphType, graphTypeSource: model.graphTypeSource,
        pointMode: model.pointMode || 'all', flipAxes: model.flipAxes === true,
        prismGraphPresentation: { version: 1, kind: 'categorical-row-means', seriesColumns }
      }, { cells: excludedCells });
    }
    const rowTitleSubcolumn = model?.rowTitles?.subcolumns?.[0] || null;
    const activeSourceRows = groupedPrismConditionRows(model);
    if(!activeSourceRows.some(row => sourceYSeries.some(series => (series.subcolumns || []).some(subcolumn =>
      !isPrismBlankCell(prismCanonicalValue(subcolumn,row)))))){
      return makePrismImportResult([], buildPrismUnsupportedMeta(model, 'Prism Grouped table contains no raw observations.'));
    }
    const groupLabels = ySeries.map((series, index) => normalizePrismString(series.title) || `Group ${index + 1}`);
    const conditionLabels = activeSourceRows.map((rowIndex, conditionIndex) => (
      rowTitleSubcolumn ? normalizePrismString(prismCanonicalValue(rowTitleSubcolumn, rowIndex)) : `Condition ${conditionIndex + 1}`
    ));
    const replicateCount = Math.max(1, ...sourceYSeries.map(series => Math.max(1, series?.subcolumns?.length || 0)));
    if(conditionLabels.length === 1){
      const sourceRowIndex = activeSourceRows[0];
      const rows = [groupLabels.slice()];
      const excludedCells = [];
      for(let rep = 0; rep < replicateCount; rep += 1){
        const row = [];
        ySeries.forEach((series, col) => {
          const subcolumn = series.subcolumns?.[rep] || null;
          row.push(prismCanonicalValue(subcolumn, sourceRowIndex));
          if(prismCanonicalExcluded(subcolumn, sourceRowIndex)){
            excludedCells.push({ row: 1 + rep, col });
          }
        });
        rows.push(row);
      }
      return makePrismImportResult(rows, {
        kind: 'column',
        component: 'box',
        adapter: 'box-single',
        supported: true,
        sourceFormat: model.sourceFormat,
        tableType: 'grouped',
        tableFormat: 'single',
        dataFormat: model.dataFormat,
        tableClass: model.tableClass,
        replicatesCount: replicateCount,
        seriesCount: groupLabels.length,
        groupLabels,
        conditionLabels,
        collapsedSingletonCondition: true,
        graphType: model.graphType || '',
        graphTypeSource: model.graphTypeSource || '',
        graphMetadataType: model.graphMetadataType || '',
        pointMode: model.pointMode || '',
        flipAxes: model.flipAxes === true
      }, { cells: excludedCells });
    }
    const headerGroups = [];
    const headerConditions = [];
    groupLabels.forEach(label => {
      conditionLabels.forEach((conditionLabel, conditionIndex) => {
        headerGroups.push(conditionIndex === 0 ? label : '');
        headerConditions.push(conditionLabel);
      });
    });
    const rows = [headerGroups, headerConditions];
    const excludedCells = [];
    for(let rep = 0; rep < replicateCount; rep += 1){
      const row = [];
      ySeries.forEach((series, groupIndex) => {
        const subcolumn = series.subcolumns?.[rep] || null;
        activeSourceRows.forEach((sourceRowIndex, conditionIndex) => {
          const col = groupIndex * conditionLabels.length + conditionIndex;
          row.push(prismCanonicalValue(subcolumn, sourceRowIndex));
          if(prismCanonicalExcluded(subcolumn, sourceRowIndex)){
            excludedCells.push({ row: 2 + rep, col });
          }
        });
      });
      rows.push(row);
    }
    return makePrismImportResult(rows, {
      kind: 'column',
      component: 'box',
      adapter: 'box-grouped',
      supported: true,
      sourceFormat: model.sourceFormat,
      tableType: 'grouped',
      tableFormat: 'grouped',
      dataFormat: model.dataFormat,
      tableClass: model.tableClass,
      replicatesCount: replicateCount,
      groupedReplicatesPerGroup: conditionLabels.length,
      seriesCount: groupLabels.length,
      groupLabels,
      conditionLabels,
      graphType: model.graphType || '',
      groupLayout: model.groupLayout || undefined,
      graphTypeSource: model.graphTypeSource || '',
      graphMetadataType: model.graphMetadataType || '',
      pointMode: model.pointMode || '',
      flipAxes: model.flipAxes === true
    }, { cells: excludedCells });
  }

  function buildCanonicalPrismSurvivalImport(model){
    const xSubcolumn = model?.x?.subcolumns?.[0] || model?.rowTitles?.subcolumns?.[0] || null;
    const ySeries = model?.ySeries || [];
    if(!xSubcolumn || !ySeries.length){
      return makePrismImportResult([], buildPrismUnsupportedMeta(model, 'Prism Survival table is missing time or event data.'));
    }
    const groupLabels = ySeries.map((series, index) => normalizePrismString(series.title) || `Group ${index + 1}`);
    const rowCount = prismCanonicalRowCount(model);
    const rows = [];
    const excludedCells = [];
    for(let rowIndex = 0; rowIndex < rowCount; rowIndex += 1){
      const timeValue = prismCanonicalValue(xSubcolumn, rowIndex);
      ySeries.forEach((series, seriesIndex) => {
        const eventSubcolumn = series.subcolumns?.[0] || null;
        const eventValue = prismCanonicalValue(eventSubcolumn, rowIndex);
        if(isPrismBlankCell(eventValue)){
          return;
        }
        const targetRow = rows.length;
        rows.push([groupLabels[seriesIndex], timeValue, eventValue, '', '', '', '']);
        if(prismCanonicalExcluded(xSubcolumn, rowIndex)){
          excludedCells.push({ row: targetRow, col: 1 });
        }
        if(prismCanonicalExcluded(eventSubcolumn, rowIndex)){
          excludedCells.push({ row: targetRow, col: 2 });
        }
      });
    }
    return makePrismImportResult(rows, {
      kind: 'survival',
      component: 'survival',
      adapter: 'survival',
      supported: true,
      sourceFormat: model.sourceFormat,
      tableType: 'survival',
      tableFormat: 'survival',
      dataFormat: model.dataFormat,
      tableClass: model.tableClass,
      seriesCount: groupLabels.length,
      groupLabels,
      xTitle: normalizePrismString(model?.x?.title) || 'Time'
    }, { cells: excludedCells });
  }

  function buildCanonicalPrismPieImport(model){
    const categorySubcolumn = model?.rowTitles?.subcolumns?.[0] || model?.x?.subcolumns?.[0] || null;
    const ySeries = model?.ySeries || [];
    if(!ySeries.length){
      return makePrismImportResult([], buildPrismUnsupportedMeta(model, 'Prism parts-of-whole table contains no values.'));
    }
    const firstY = ySeries[0];
    const secondY = ySeries[1] || null;
    const firstSubcolumn = firstY?.subcolumns?.[0] || null;
    const secondSubcolumn = secondY?.subcolumns?.[0] || null;
    const rows = [[
      normalizePrismString(model?.rowTitles?.title || model?.x?.title) || 'Category',
      normalizePrismString(firstY.title) || 'Value',
      secondY ? (normalizePrismString(secondY.title) || 'Expected') : 'Expected'
    ]];
    const excludedCells = [];
    const rowCount = prismCanonicalRowCount(model);
    for(let rowIndex = 0; rowIndex < rowCount; rowIndex += 1){
      rows.push([
        categorySubcolumn ? prismCanonicalValue(categorySubcolumn, rowIndex) : `Category ${rowIndex + 1}`,
        prismCanonicalValue(firstSubcolumn, rowIndex),
        prismCanonicalValue(secondSubcolumn, rowIndex)
      ]);
      if(prismCanonicalExcluded(firstSubcolumn, rowIndex)){
        excludedCells.push({ row: rowIndex + 1, col: 1 });
      }
      if(prismCanonicalExcluded(secondSubcolumn, rowIndex)){
        excludedCells.push({ row: rowIndex + 1, col: 2 });
      }
    }
    return makePrismImportResult(rows, {
      kind: 'pie',
      component: 'pie',
      adapter: 'pie',
      supported: true,
      sourceFormat: model.sourceFormat,
      tableType: 'parts_of_whole',
      tableFormat: 'parts_of_whole',
      dataFormat: model.dataFormat,
      tableClass: model.tableClass,
      graphType: model.graphType || '',
      graphTypeSource: model.graphTypeSource || '',
      seriesCount: ySeries.length,
      categoryTitle: rows[0][0],
      valueTitles: ySeries.map(series => normalizePrismString(series.title)).filter(Boolean)
    }, { cells: excludedCells });
  }

  function buildCanonicalPrismImport(model, componentKey = null){
    const supportIssue = prismCanonicalSupportIssue(model);
    if(supportIssue){
      return makePrismImportResult([], buildPrismUnsupportedMeta(model, supportIssue));
    }
    let built;
    switch(model?.tableType){
      // The user's selected component determines the *view* of the same Prism
      // XY observations. The native source model and source-cell UUIDs stay
      // unchanged, even when the original Prism graph was a Scatter plot.
      case 'xy': built = buildCanonicalPrismXYImport(componentKey === 'line'
        ? { ...model, graphType: 'line', graphTypeSource: 'component-projection' }
        : model); break;
      case 'column': built = model.columnRowsAsGroups === true
        ? buildCanonicalPrismColumnRowBarsImport(model) : buildCanonicalPrismColumnImport(model); break;
      case 'grouped': built = buildCanonicalPrismGroupedImport(model); break;
      case 'survival': built = buildCanonicalPrismSurvivalImport(model); break;
      case 'parts_of_whole': built = buildCanonicalPrismPieImport(model); break;
      default: built = makePrismImportResult([], buildPrismUnsupportedMeta(model)); break;
    }
    if(built?.meta?.supported !== false && model?.xCoordinate){
      // Source coordinate semantics are shared by Line, Scatter and other XY
      // projections; original archive text remains in the physical table.
      built.meta.prismXCoordinate = clonePrismNativeValue(model.xCoordinate);
    }
    if(built?.meta?.supported !== false && Array.isArray(built?.rows)){
      built.meta.prismSourceMap = canonicalPrismSourceMap(model, built.rows, built.meta);
    }
    const compact = compactPrismImportResult(built, model);
    if(compact.meta?.supported !== false){
      compact.sourceTable = canonicalPrismSourceTable(model, compact);
      if(compact.sourceTable?.sourceCells && compact.meta?.prismSourceMap){
        compact.meta.prismSourceMap = {
          ...compact.meta.prismSourceMap,
          sourceColumns: compact.sourceTable.sourceColumns,
          sourceCells: compact.sourceTable.sourceCells
        };
      }
    }
    return compact;
  }

  // Source coordinates describe the native table, independently of the shape
  // required by a graph. Never infer this relationship from equal cell values.
  function canonicalPrismPhysicalSource(model){
    const series = model.sourceYSeries || model.ySeries || [];
    const columns = [];
    const add = item => {
      const result = [];
      (item?.subcolumns || []).forEach(subcolumn => {
        result.push(columns.length);
        columns.push({ title: item.title || '', subcolumn,
          source: subcolumn?.source || null });
      });
      return result;
    };
    const labels = add(model.rowTitles);
    const xs = add(model.x);
    const ys = new Map(series.map(item => [item, add(item)]));
    const width = columns.length;
    const height = prismCanonicalRowCount(model);
    const data = [columns.map(item => item.title),
      ...Array.from({ length: height }, (_, row) => columns.map(item => prismCanonicalValue(item.subcolumn, row)))];
    return { columns, labels, xs, ys, width, height, data };
  }

  // Both raw and entered-summary adapters use the same physical cell
  // coordinates. The adapter supplies the layout; this builder owns mapping,
  // local placeholders, repeated-cell detection and native provenance.
  function createCanonicalPrismProjection(model, source, rows){
    const { columns, width, height, data, labels, xs } = source;
    const cells = rows.map(row => row.map(() => null));
    const put = (row, col, sourceRow, sourceCol) => {
      if(sourceCol == null || sourceRow == null || sourceRow < 0 || sourceRow > height
        || !cells[row] || col >= cells[row].length) return;
      cells[row][col] = sourceRow * width + sourceCol;
    };
    const finish = (adapter, { describeRows = true } = {}) => {
      const local = rows.map((row, r) => row.map((value, c) => cells[r][c] === null ? value : ''));
      const mapped = new Set();
      let hasRepeatedCells = false;
      for(const row of cells){
        for(const index of row){
          if(index === null) continue;
          if(mapped.has(index)) hasRepeatedCells = true;
          mapped.add(index);
        }
      }
      const projectionApi = Shared.linkedDatasets || (typeof require === 'function' ? require('./linkedDatasets.js') : null);
      const roles = adapter === 'entered-summary'
        ? prismSourceModel.describeTableDataFormat(model.dataFormat).columnRoles : null;
      const summaryRoles = roles?.includes('mean') && (roles.includes('sd') || roles.includes('sem'))
        ? columns.map((_column, index) => labels.includes(index) ? 'label' : xs.includes(index) ? 'x' : null) : null;
      if(summaryRoles) source.ys.forEach(indices => indices.forEach((column, i) => { summaryRoles[column] = roles[i]; }));
      const mapping = { version: 1, width, cells, local, hasRepeatedCells, ...(summaryRoles ? { summaryRoles } : {}) };
      const projection = describeRows ? projectionApi.describeRows(mapping, {
        tableType: model.tableType, adapter,
        generatedCategoryLabels: adapter === 'pie' && labels[0] == null && xs[0] == null
      }) : mapping;
      const semanticRoles = new Map();
      if(roles){
        source.ys.forEach(indices => indices.forEach((column, index) => semanticRoles.set(column, roles[index])));
      }
      const roleMetadata = column => semanticRoles.has(column) ? { summaryRole: semanticRoles.get(column) } : {};
      const sourceColumns = columns.map((column, sourceColumn) => column.source
        ? { ...column.source, sourceColumn, ...roleMetadata(sourceColumn) } : null);
      const sourceCells = cells.map((row, viewRow) => row.map((index, viewColumn) => {
        if(index == null) return null;
        const sourceRowWithHeader = Math.floor(index / width);
        const sourceColumn = index % width;
        const column = columns[sourceColumn];
        const source = column?.source;
        if(!source) return null;
        const nativeRow = sourceRowWithHeader > 0 ? sourceRowWithHeader - 1 : null;
        return (prismSourceModel?.createSourceCell
          ? prismSourceModel.createSourceCell({
            transport: source.transport || model.sourceFormat || 'prism',
            tableUid: source.tableUid,
            datasetUid: source.datasetUid,
            role: source.role,
            subcolumnIndex: source.subcolumnIndex,
            replicateIndex: source.replicateIndex,
            row: nativeRow,
            physicalColumn: source.physicalColumn,
            physicalRow: nativeRow,
            flags: column.subcolumn.flagsByRow?.[nativeRow] || [],
            unit: source.unit,
            provenance: { ...(source.provenance || {}), sourceCell: 'graph-projection', ...roleMetadata(sourceColumn) },
            viewRow, viewColumn
          })
          : { tableUid: source.tableUid, datasetUid: source.datasetUid, role: source.role,
            subcolumnIndex: source.subcolumnIndex, row: nativeRow,
            physicalColumn: source.physicalColumn, flags: column.subcolumn.flagsByRow?.[nativeRow] || [],
            unit: source.unit, viewRow, viewColumn });
      }));
      return { data, projection, sourceColumns, sourceCells };
    };
    return { put, finish };
  }

  function canonicalPrismSourceTable(model, built){
    const source = canonicalPrismPhysicalSource(model);
    const { labels, xs, ys, height, data } = source;
    const { put, finish } = createCanonicalPrismProjection(model, source, built.rows);
    const selected = model.ySeries || [];
    const adapter = built.meta.adapter;
    const sourceRows = built.meta.prismSourceMap?.dataRows || [];
    const conditions = built.meta.prismSourceMap?.conditionRows || [];
    const header = (col, sourceCol) => {
      // Replicate placeholders and generated display labels remain view-local.
      if(sourceCol != null && built.rows[0]?.[col] === data[0][sourceCol]) put(0, col, 0, sourceCol);
    };
    if(adapter === 'box-column-row-bars'){
      const nativeRows = built.meta.sourceRows || [];
      nativeRows.forEach((sourceRow, groupIndex) => {
        selected.forEach((item, categoryIndex) => {
          const col = groupIndex * selected.length + categoryIndex;
          const sourceCol = ys.get(item)?.[0];
          if(categoryIndex === 0) put(0, col, sourceRow + 1, labels[0]);
          put(1, col, 0, sourceCol);
          put(2, col, sourceRow + 1, sourceCol);
        });
      });
    }else if(adapter === 'box-single' || adapter === 'box-grouped'){
      const grouped = model.tableType === 'grouped';
      const count = adapter === 'box-grouped' ? conditions.length : 1;
      selected.forEach((item, index) => {
        const sourceCols = ys.get(item) || [];
        for(let condition = 0; condition < count; condition++){
          const col = index * count + condition;
          header(col, sourceCols[0]);
          if(adapter === 'box-grouped' && labels[0]!=null
            && built.rows[1]?.[col]===data[conditions[condition]+1]?.[labels[0]]){
            put(1, col, conditions[condition] + 1, labels[0]);
          }
          const offset = adapter === 'box-grouped' ? 2 : 1;
          sourceRows.forEach((entry, row) => {
            const sourceRow = grouped ? conditions[condition] : entry.sourceRow;
            const rep = grouped ? entry.replicateIndex : (entry.replicateIndex || 0);
            put(row + offset, col, sourceRow + 1, sourceCols[rep]);
          });
        }
      });
    }else if(adapter === 'box-categorical-rows'){
      const count = built.meta.replicatesCount;
      selected.forEach((item, index) => {
        for(let rep = 0; rep < count; rep++){
          const col = index * count + rep;
          const sourceCol = ys.get(item)?.[rep];
          header(col, sourceCol);
          sourceRows.forEach((entry, row) => put(row + 1, col, entry.sourceRow + 1, sourceCol));
        }
      });
    }else if(['xy-series', 'xy-single', 'scatter-grouped', 'box-xy-categorical'].includes(adapter)){
      const withLabels = adapter === 'xy-single' || adapter === 'scatter-grouped'
        || (adapter === 'box-xy-categorical' && built.meta.prismGraphPresentation?.rowTitleColumn === 0);
      const viewColumns = [...(withLabels ? [labels[0]] : []), xs[0]];
      const reps = built.meta.replicatesCount || 1;
      selected.forEach(item => {
        const sourceCols = ys.get(item) || [];
        for(let rep = 0; rep < reps; rep++) viewColumns.push(sourceCols[rep]);
      });
      const groupedXY = ['xy-series', 'scatter-grouped'].includes(adapter) && built.meta.tableFormat === 'grouped';
      const firstY = withLabels ? 2 : 1;
      viewColumns.forEach((sourceCol, col) => {
        // Follower headings are ordinary editor placeholders, never native titles.
        if(!groupedXY || col < firstY || (col - firstY) % reps === 0) header(col, sourceCol);
        sourceRows.forEach((entry, row) => put(row + 1, col, entry.sourceRow + 1, sourceCol));
      });
    }else if(adapter === 'survival'){
      let row = 0;
      for(let sourceRow = 0; sourceRow < height; sourceRow++){
        selected.forEach(item => {
          if(isPrismBlankCell(prismCanonicalValue(item.subcolumns?.[0], sourceRow))) return;
          put(row, 0, 0, ys.get(item)?.[0]);
          put(row, 1, sourceRow + 1, xs[0] ?? labels[0]);
          put(row++, 2, sourceRow + 1, ys.get(item)?.[0]);
        });
      }
    }else if(adapter === 'pie'){
      const viewColumns = [labels[0] ?? xs[0], ys.get(selected[0])?.[0], ys.get(selected[1])?.[0]];
      viewColumns.forEach((sourceCol, col) => {
        header(col, sourceCol);
        sourceRows.forEach((entry, row) => put(row + 1, col, entry.sourceRow + 1, sourceCol));
      });
    }else if(adapter === 'roc'){
      const entries = model.rocSeries || [{ ySeries: selected }];
      if(entries.some(entry => entry.ySeries.some(item => !ys.has(item)))) return null;
      let targetRow = 1;
      const classTitles = entries[0].ySeries.map(item => item.title);
      classTitles.forEach(classTitle => {
        const classes = entries.map(entry => entry.ySeries.find(item => item.title === classTitle));
        const observations = classes.map(item => (item.subcolumns || []).flatMap((subcolumn, rep) =>
          (subcolumn.values || []).map((value, row) => ({ value, row, col: ys.get(item)[rep] }))));
        const length = Math.max(0, ...observations.map(values => values.length));
        for(let index = 0; index < length; index++){
          if(!observations.some(values => !isPrismBlankCell(values[index]?.value))) continue;
          put(targetRow, 0, 0, ys.get(classes[0])[0]);
          observations.forEach((values, score) => {
            const cell = values[index];
            if(cell) put(targetRow, score + 1, cell.row + 1, cell.col);
          });
          targetRow++;
        }
      });
    }else{
      // Analysis graphs combining several native tables require multiple source
      // bindings. Do not misrepresent them as a projection of a single table.
      return null;
    }
    return finish(adapter);
  }

  function resolvePrismRocSources(models, primaryModel, info){
    const labels = new Map((info?.seriesLegendLabels || []).map(item => [item.dataSetIndex, item.label]));
    const references = info?.sourceReferences?.datasets || [];
    const sources = references.map((reference, dataSetIndex) => {
      // These are native analysis-output table names, obtained through the
      // dataset directory. Display titles and similar raw table names never
      // establish a source relationship.
      const match = /^ROC of (.+):ROC curve$/i.exec(reference.tableName || '');
      const title = match ? normalizePrismString(match[1]) : '';
      const candidates = title ? models.filter(model => normalizePrismString(model.title) === title) : [];
      return candidates.length === 1
        ? { model: candidates[0], title, label: normalizePrismString(labels.get(dataSetIndex)
            || (references.length === 1 ? info.labels?.yLabel : '') || title), dataSetIndex }
        : null;
    });
    if(sources.length && sources.every(Boolean)){
      return sources.sort((left, right) => {
        if(left.model === primaryModel) return -1;
        if(right.model === primaryModel) return 1;
        return right.dataSetIndex - left.dataSetIndex;
      });
    }
    if(references.length) return [];
    // An explicit ROC request can adapt a plain two-class table without an
    // analysis output. Never invent additional curves from sibling names.
    return [{ model: primaryModel, title: primaryModel.title, label: primaryModel.title }];
  }

  function canonicalizePzfxModel(model, graphMetadata = {}){
    const toSeries = column => column ? prismCanonicalSeries(column.title, (column.subcolumns || []).map((values, index) => (
      prismCanonicalSubcolumn(values, column.excludedSubcolumns?.[index] || [], {
        flagsByRow: column.flagsBySubcolumn?.[index] || [],
        source: column.sourceColumns?.[index] || null
      })
    ))) : null;
    const yFormatKey = normalizePzfxFormat(model?.yFormat || '').toLowerCase();
    const tableType = normalizePrismTableType(model?.tableFormat || model?.tableType || '', 'PZFXTable');
    const sourceYSeries = (model?.yColumns || []).map(toSeries).filter(Boolean);
    const ySeries = Array.isArray(graphMetadata.sourceDatasetIndexes)
      ? graphMetadata.sourceDatasetIndexes.map(index => sourceYSeries[index]).filter(Boolean)
      : sourceYSeries;
    return {
      sourceFormat: 'pzfx',
      title: model?.title || '',
      tableClass: 'PZFXTable',
      tableType,
      dataFormat: canonicalizePzfxDataFormat(yFormatKey, model),
      xFormat: normalizePzfxFormat(model?.xFormat || '').toLowerCase(),
      summaryFormat: isPzfxSummaryFormat(yFormatKey),
      rowTitles: toSeries(model?.rowTitleColumn),
      x: toSeries(model?.xColumn),
      xDisplay: toSeries(model?.xDisplayColumn),
      ySeries,
      sourceYSeries,
      graphType: graphMetadata.graphType || inferPzfxColumnGraphType(model, graphMetadata),
      graphTypeSource: graphMetadata.source || '',
      graphMetadataType: graphMetadata.graphMetadataType || '',
      nativePresentationIssue: graphMetadata.nativePresentationIssue || '',
      pointMode: graphMetadata.pointMode || '',
      flipAxes: graphMetadata.flipAxes === true,
      columnRowsAsGroups: graphMetadata.columnRowsAsGroups === true,
      categoricalRowsAsObservations: graphMetadata.categoricalRowsAsObservations === true,
      hasExcludedValues: false,
      rocSeries: Array.isArray(graphMetadata.rocSeries)
        ? graphMetadata.rocSeries.map(entry => ({
            label: normalizePrismString(entry?.label),
            title: normalizePrismString(entry?.title || entry?.model?.title),
            ySeries: (entry?.model?.yColumns || []).map(toSeries).filter(Boolean)
          })).filter(entry => entry.ySeries.length >= 2)
        : null
    };
  }

  const {parsePrismRowSelectors}=prismSourceModel;

  tableImport.parsePrismRowSelectors = parsePrismRowSelectors;

  function canonicalizePrismArchiveTable(options = {}){
    const tableInfo = options.tableInfo || {};
    const rows = Array.isArray(options.rows) ? options.rows : [];
    const rowTitlesId = tableInfo?.rowTitlesDataSet || '';
    const xDataSetId = tableInfo?.xDataSet || '';
    const dataSetIds = Array.isArray(tableInfo?.dataSets) ? tableInfo.dataSets : [];
    const dataSetTitles = Array.isArray(options.dataSetTitles) ? options.dataSetTitles : [];
    const dataSetInfos = Array.isArray(options.dataSetInfos) ? options.dataSetInfos : [];
    const tableUid = String(tableInfo?.uid || options.tableUid || '');
    const dataFormat = normalizePrismString(tableInfo?.dataFormat || '').toLowerCase() || 'y_single';
    const tableType = normalizePrismTableType(tableInfo?.format || '', tableInfo?.['@class'] || '');
    const hasRowTitles = !!rowTitlesId;
    const hasX = !!xDataSetId;
    const rowTitleIndex = hasRowTitles ? 0 : -1;
    const seriesStride = dataFormat === 'y_replicates'
      ? Math.max(1, Number(tableInfo?.replicatesCount) || 1)
      : prismSummarySubcolumnCount(dataFormat);
    const maxSourceCols = rows.reduce((max, row) => Math.max(max, Array.isArray(row) ? row.length : 0), 0);
    const yColumnCount = dataSetIds.length * seriesStride;
    const xColumnCount = hasX
      ? Math.max(1, maxSourceCols - (hasRowTitles ? 1 : 0) - yColumnCount)
      : 0;
    const xIndex = hasX ? (hasRowTitles ? 1 : 0) : -1;
    const yStart = (hasRowTitles ? 1 : 0) + xColumnCount;
    const columnValues = colIndex => rows.map(row => (Array.isArray(row) ? (row[colIndex] ?? '') : ''));
    const flagDiagnostics = [];
    const commonFlagsFor = (info, replicate) => (Array.isArray(replicate?.commonAttributes)
      ? replicate.commonAttributes : (Array.isArray(info?.commonAttributes) ? info.commonAttributes : []))
      .map(normalizePrismCellFlag).filter(Boolean);
    const flagsFor = (replicate, commonAttributes, rowCount, datasetUid, role, subcolumnIndex) => {
      const flags = Array.from({ length: rowCount }, () => commonAttributes.slice());
      (replicate?.cellAttributes || []).forEach(entry => {
        const attributes = Array.isArray(entry?.attributes)
          ? entry.attributes.map(normalizePrismCellFlag).filter(Boolean) : [];
        const parsed = parsePrismRowSelectors(entry?.rows || '', rowCount);
        parsed.invalid.forEach(item => flagDiagnostics.push({
          datasetUid: String(datasetUid || ''), role, subcolumnIndex,
          attributes, ...item
        }));
        parsed.rows.forEach(row => {
          attributes.forEach(attribute => {
            if(attribute && !flags[row].includes(attribute)) flags[row].push(attribute);
          });
        });
      });
      return flags;
    };
    // The audited legacy conversion can retain the complete status-bit
    // mask on a numeric X replicate. Native recomputation of the 1-2-0
    // transport established that these common bits do not exclude any X
    // observation in this exact profile. A partial mask or a row-specific
    // status is NOT equivalent. Preserve the original attributes verbatim
    // in the provenance; this read-only admission is not writer authority.
    const makeSubcolumn = (values, datasetUid, role, subcolumnIndex, physicalColumn, info, replicate) => {
      const commonFlags = commonFlagsFor(info, replicate);
      const flagsByRow = flagsFor(replicate, commonFlags, values.length, datasetUid, role, subcolumnIndex);
      return prismCanonicalSubcolumn(values, [], {
        flagsByRow,
        source: {
          transport: 'prism', tableUid, datasetUid: String(datasetUid || ''), role,
          subcolumnIndex, replicateIndex: subcolumnIndex, physicalColumn, physicalRow: null,
          unit: info?.unit ?? info?.units ?? info?.unitName ?? null,
          provenance: {
            source: 'modern.dataset', tableType, dataFormat,
            valueType: replicate?.valueType ?? info?.valueType ?? null,
            commonFlags,
            ...(role === 'x' && prismSourceModel.isLegacySummaryNumericXMask({
              values, table: tableInfo, dataset: info, replicate, commonFlags,
              documentFormatVersion: options.documentFormatVersion, prismVersion: options.prismVersion
            })
              ? { commonFlagProfile: 'legacy-numeric-x-mask' } : {}),
            ...(role === 'x' && prismSourceModel.isUnlabelledSummaryFormattedX({
              values, table: tableInfo, dataset: info, replicate,
              documentFormatVersion: options.documentFormatVersion, prismVersion: options.prismVersion
            }) ? { fixedXFormatting: true } : {})
          },
          flagsByRow
        }
      });
    };
    const rowTitles = hasRowTitles
      ? prismCanonicalSeries(options.rowTitleLabel || PRISM_DEFAULT_ROW_TITLE, [makeSubcolumn(
        columnValues(rowTitleIndex), rowTitlesId, 'row-title', 0, rowTitleIndex,
        options.rowTitleInfo, prismSourceModel.readReplicateMetadata(options.rowTitleInfo, 1)[0]
      )])
      : null;
    const nativeTemporalX = hasX && prismSourceModel?.projectNativeTemporalX
      ? prismSourceModel.projectNativeTemporalX({
          nativeFormat: tableInfo.xDataSetFormat,
          dateTimeConversion: options.dateTimeConversion,
          xDataset: options.xInfo,
          values: columnValues(xIndex),
          documentFormatVersion: options.documentFormatVersion,
          prismVersion: options.prismVersion
        }) : null;
    const xMetadata = hasX ? prismSourceModel.readReplicateMetadata(options.xInfo, xColumnCount) : [];
    const x = hasX
      ? prismCanonicalSeries(options.xTitle || 'X', Array.from({ length: xColumnCount }, (_, subcolumnIndex) => (
          makeSubcolumn(subcolumnIndex === 0 && nativeTemporalX?.status === 'projected'
            ? nativeTemporalX.values : columnValues(xIndex + subcolumnIndex),
          xDataSetId, 'x', subcolumnIndex, xIndex + subcolumnIndex, options.xInfo, xMetadata[subcolumnIndex])
        )))
      : null;
    const sourceYSeries = dataSetIds.map((_, seriesIndex) => {
      const info = dataSetInfos[seriesIndex];
      const metadata = prismSourceModel.readReplicateMetadata(info, seriesStride);
      const subcolumns = [];
      for(let sub = 0; sub < seriesStride; sub += 1){
        subcolumns.push(makeSubcolumn(
          columnValues(yStart + seriesIndex * seriesStride + sub),
          dataSetIds[seriesIndex], 'y', sub, yStart + seriesIndex * seriesStride + sub,
          info, metadata[sub]
        ));
      }
      return prismCanonicalSeries(dataSetTitles[seriesIndex] || '', subcolumns);
    });
    const sourceIndexes = Array.isArray(options.viewDataSetIndexes)
      ? options.viewDataSetIndexes : dataSetIds.map((_, index) => index);
    const ySeries = sourceIndexes.map(seriesIndex => sourceYSeries[seriesIndex]).filter(Boolean);
    return {
      sourceFormat: 'prism',
      title: options.title || '',
      tableClass: normalizePrismString(tableInfo?.['@class'] || ''),
      tableType,
      dataFormat,
      xFormat: nativeTemporalX?.status === 'projected' ? 'time'
        : normalizePrismString(tableInfo?.xFormat || '').toLowerCase(),
      xCoordinate: nativeTemporalX?.status === 'projected'
        ? nativeTemporalX.descriptor : null,
      xProjectionError: nativeTemporalX?.status === 'unsupported'
        ? nativeTemporalX.reason : null,
      summaryFormat: isPrismArchiveSummaryFormat(dataFormat),
      rowTitles,
      x,
      xDisplay: null,
      ySeries,
      sourceYSeries,
      graphType: options.graphType || '',
      groupLayout: options.groupLayout || '',
      graphTypeSource: options.graphTypeSource || (options.graphType ? 'series-connections' : ''),
      graphMetadataType: options.graphType || '',
      pointMode: options.pointMode || '',
      flipAxes: options.flipAxes === true,
      columnRowsAsGroups: options.columnRowsAsGroups === true,
      nativePresentationIssue: options.nativePresentationIssue || '',
      categoricalRowsAsObservations: options.categoricalRowsAsObservations === true,
      rocSeries: Array.isArray(options.rocSeries) ? options.rocSeries : null,
      hasExcludedValues: false,
      prismFlagDiagnostics: flagDiagnostics
    };
  }

  function listPzfxTables(xmlDoc, { allowEmpty = false } = {}){
    // Newer/large PZFX projects use Table1024 for the same row/column table
    // model. Treat it as a table here so selection, source mapping and parsing
    // stay on the shared path rather than special-casing its contents later.
    const tables = prismXmlDescendants(xmlDoc, ['Table', 'Table1024', 'HugeTable']);
    if(!tables.length && !allowEmpty){
      throw new Error('No Prism data tables found in PZFX file');
    }
    const sequence = prismXmlDescendants(xmlDoc, 'TableSequence')[0] || null;
    const refs = sequence ? prismXmlChildren(sequence, 'Ref') : [];
    const ordered = [];
    refs.forEach(ref => {
      const id = prismXmlAttribute(ref, 'ID');
      const table = id ? tables.find(candidate => prismXmlAttribute(candidate, 'ID') === id) : null;
      if(table && !ordered.includes(table)) ordered.push(table);
    });
    tables.forEach(table => {
      if(!ordered.includes(table)) ordered.push(table);
    });
    return prismSourceModel.requireUniqueSheetIdentities(ordered,
      (table, index) => [prismXmlAttribute(table, 'ID'), `pzfx:${index}`], 'data sheet');
  }
  tableImport.listPzfxTables = listPzfxTables;

  // An explicit selection is an identity constraint, not a preference.
  // Only an unspecified selection may fall back to the document default.
  function requirePrismSheetSelection(items, matches, description){
    const selected = prismSourceModel.resolveUniqueSheet(items, matches);
    if(selected == null){
      throw new Error(`The selected Prism ${description} is missing or ambiguous in this project.`);
    }
    return selected;
  }

  function selectPzfxTable(xmlDoc, tables, requestedId = ''){
    const wanted = normalizePrismString(requestedId);
    if(wanted){
      return requirePrismSheetSelection(tables, (table, index) => (
        prismXmlAttribute(table, 'ID') === wanted || `pzfx:${index}` === wanted
      ), 'data sheet');
    }
    const sequence = prismXmlDescendants(xmlDoc, 'TableSequence')[0] || null;
    const selectedRef = sequence
      ? prismXmlChildren(sequence, 'Ref').find(ref => prismXmlAttribute(ref, 'Selected') === '1')
      : null;
    const selectedId = selectedRef ? prismXmlAttribute(selectedRef, 'ID') : '';
    return tables.find(table => prismXmlAttribute(table, 'ID') === selectedId) || tables[0];
  }

  function buildPzfxModel(tableNode){
    const title = prismXmlChildText(tableNode, 'Title');
    const tableUid = prismXmlAttribute(tableNode, 'ID') || '';
    const tableType = prismXmlAttribute(tableNode, 'TableType');
    const tableFormat = normalizePzfxTableFormat(tableType);
    const xFormat = normalizePzfxFormat(prismXmlAttribute(tableNode, 'XFormat'));
    const yFormat = normalizePzfxFormat(prismXmlAttribute(tableNode, 'YFormat'));
    const childNodes = prismXmlChildren(tableNode);
    const rowTitleColumns = [];
    const xColumns = [];
    const xAdvancedColumns = [];
    const yColumns = [];
    childNodes.forEach(child => {
      const name = prismXmlLocalName(child);
      if(name === 'RowTitlesColumn'){
        rowTitleColumns.push(readPzfxColumn(child, {
          kind: 'rowTitles',
          defaultName: PRISM_DEFAULT_ROW_TITLE,
          format: ''
        }));
      }else if(name === 'XColumn'){
        xColumns.push(readPzfxColumn(child, { kind: 'x', defaultName: 'X', format: xFormat === 'date' ? '' : xFormat }));
      }else if(name === 'XAdvancedColumn'){
        xAdvancedColumns.push(readPzfxColumn(child, { kind: 'xAdvanced', defaultName: 'X', format: '' }));
      }else if(name === 'YColumn'){
        yColumns.push(readPzfxColumn(child, { kind: 'y', defaultName: `Y${yColumns.length + 1}`, format: yFormat }));
      }
    });
    // Plotting components require numeric X values. Prism date tables commonly carry
    // a numeric XColumn plus a formatted XAdvancedColumn; preserve both and keep
    // the numeric representation authoritative for graph import.
    const xColumn = xColumns.find(column => column.names.length)
      || xAdvancedColumns.find(column => column.names.length)
      || null;
    const matchingAdvanced = xAdvancedColumns.find(column => column.names.length
      && (!xColumns.length || column.rowCount === xColumns[0].rowCount));
    const xDisplayColumn = matchingAdvanced || null;
    const rowTitleColumn = rowTitleColumns.find(column => column.names.length) || null;
    let physicalColumn = 0;
    const decorate = (column, datasetUid, role) => {
      if(!column) return null;
      const sourceColumns = column.names.map((_, subcolumnIndex) => ({
        transport: 'pzfx', tableUid,
        datasetUid, role, subcolumnIndex,
        replicateIndex: subcolumnIndex,
        physicalColumn: physicalColumn++,
        physicalRow: null, unit: null,
        provenance: { source: 'pzfx.xml', tableType, yFormat },
        flagsByRow: column.flagsBySubcolumn?.[subcolumnIndex] || []
      }));
      return { ...column, sourceColumns };
    };
    const decoratedRowTitleColumn = decorate(rowTitleColumn, `${tableUid}:rowTitles`, 'row-title');
    const decoratedXColumn = decorate(xColumn, `${tableUid}:x`, 'x');
    const decoratedXDisplayColumn = xDisplayColumn
      ? { ...xDisplayColumn, sourceColumns: xDisplayColumn.names.map((_, subcolumnIndex) => ({
        transport: 'pzfx', tableUid, datasetUid: `${tableUid}:x`, role: 'x-display',
        subcolumnIndex, replicateIndex: subcolumnIndex, physicalColumn: null,
        physicalRow: null, unit: null,
        provenance: { source: 'pzfx.xml', tableType, yFormat, displayMirror: true },
        flagsByRow: xDisplayColumn.flagsBySubcolumn?.[subcolumnIndex] || []
      })) } : null;
    const decoratedYColumns = yColumns.filter(column => column.names.length)
      .map((column, index) => decorate(column, `${tableUid}:Y${index + 1}`, 'y'));
    const dataColumns = [];
    if(decoratedRowTitleColumn){
      dataColumns.push(decoratedRowTitleColumn);
    }
    if(decoratedXColumn){
      dataColumns.push(decoratedXColumn);
    }
    decoratedYColumns.forEach(column => dataColumns.push(column));
    return {
      title,
      tableType,
      tableFormat,
      xFormat,
      yFormat,
      rowTitleColumn: decoratedRowTitleColumn,
      xColumn: decoratedXColumn,
      xDisplayColumn: decoratedXDisplayColumn,
      yColumns: decoratedYColumns,
      rows: pzfxColumnsToRows(dataColumns)
    };
  }

  function inferPzfxColumnGraphType(model, options = {}){
    if((model?.tableFormat || '') !== 'column'){
      return '';
    }
    const graphMetadataType = normalizePrismString(options.graphMetadataType || '').toLowerCase();
    // A Column table describes its data layout, not the graph's display type.
    // Only an associated PCFF graph record can distinguish Strip, Box, Bar,
    // and Violin without guessing.
    return graphMetadataType;
  }

  function pzfxRocGraphTableTitle(info){
    const sheetName = normalizePrismString(info?.sheetName);
    const match = /^ROC\s+curve\s*:\s*ROC\s+of\s+(.+)$/i.exec(sheetName);
    if(match?.[1]) return normalizePrismString(match[1]);
    const title = normalizePrismString(info?.labels?.title);
    return /\bROC\b/i.test(sheetName) && title ? title : '';
  }

  function isPzfxRocGraph(info){
    if(!info || typeof info !== 'object') return false;
    const sheetName = normalizePrismString(info.sheetName);
    const values = Array.isArray(info.textObjects) ? info.textObjects.map(item => normalizePrismString(item?.value)) : [];
    return /^ROC\s+curve\s*:/i.test(sheetName)
      || values.includes('100% - Specificity%')
      || values.includes('Sensitivity%');
  }

  function associatePzfxTemplateGraph(tableNodes, templates, tableNode, model, graphInfos,
    requestedGraphId = '', sourceIndex = null){
    if(!templates.length || !Array.isArray(graphInfos) || !graphInfos.length){
      return null;
    }
    const tableFormat = normalizePrismString(model?.tableFormat || '').toLowerCase();
    if(!['column', 'grouped', 'xy', 'survival', 'parts_of_whole'].includes(tableFormat)){
      return null;
    }
    const columns = Array.isArray(model?.yColumns) ? model.yColumns : [];
    const count = columns.length;
    if(!count){
      return null;
    }
    const requestedGraph = requestedGraphId
      ? graphInfos.find(info => info?.sourceLocator === requestedGraphId) : null;
    if(requestedGraphId && !requestedGraph){ return null; }
    const graphCandidates = requestedGraph ? [requestedGraph] : graphInfos;
    const tableTitle = prismXmlChildText(tableNode, 'Title');
    const matchingTables = tableNodes.filter(node => prismXmlChildText(node, 'Title') === tableTitle);
    const tableId = prismXmlAttribute(tableNode, 'ID');
    const sourceDatasetIds = columns.map((column, index) => tableId
      ? column.sourceColumns[0].datasetUid
      : `pzfx:${tableNodes.indexOf(tableNode)}:Y${index + 1}`);
    const rocGraphCandidates = graphCandidates.filter(info => {
      if(!isPzfxRocGraph(info)) return false;
      const graphTableTitle = pzfxRocGraphTableTitle(info);
      return !!graphTableTitle && graphTableTitle === normalizePrismString(tableTitle);
    });
    if(rocGraphCandidates.length === 1 && requestedGraphId && matchingTables.length === 1){
      const binaryInfo = rocGraphCandidates[0];
      const dataSetIds = sourceDatasetIds;
      const dataSetTitles = columns.map(column => normalizePrismString(column.title));
      const graphSheet = {
        id: binaryInfo.sourceLocator || '',
        title: normalizePrismString(binaryInfo.sheetName || tableTitle || model?.title || ''),
        inputDataSets: dataSetIds,
        inputDataSetTitles: dataSetTitles
      };
      const sourceProjection = resolvePrismGraphSourceProjection(
        graphSheet.inputDataSets, dataSetIds, graphSheet.inputDataSetTitles, dataSetTitles
      );
      return {
        binaryInfo,
        graphSheet,
        dataSetIds,
        dataSetTitles,
        sourceProjection,
        tableFormat,
        columnGraphType: 'roc',
        graphType: 'roc',
        pointMode: '',
        associationMethod: 'roc-analysis-title',
        source: 'roc-analysis'
      };
    }
    const indexedReferencedGraphs = sourceIndex && prismSourceModel?.resolveGraphInputs
      ? graphCandidates.filter(info => {
        const resolution = prismSourceModel.resolveGraphInputs(sourceIndex, info.sourceLocator);
        return resolution?.unknownInputIndexes?.length === 0
          && resolution.sourceTableOwners.includes(String(tableId || ''));
      }) : [];
    let referencedGraphs = (indexedReferencedGraphs.length ? indexedReferencedGraphs : graphCandidates)
      .filter(info => info.sourceAssociation?.status === 'matched'
      && info.sourceAssociation.tableId === tableId);
    // Separate Template elements can reuse local Table0 IDs. A matching
    // source-table name disambiguates those independent directories; the
    // displayed graph title never participates in this identity check.
    if(referencedGraphs.length > 1){
      referencedGraphs = referencedGraphs.filter(info => info.sourceAssociation.tableName === tableTitle);
    }
    const xmlTableIds = new Set(tableNodes.map(node => prismXmlAttribute(node, 'ID')));
    // A unique sheet name can recover older files with unresolved references.
    // A graph title alone is weaker: analysis outputs often repeat a raw table
    // title, so that fallback is allowed only when the graph has no references.
    const fallbackGraphs = graphCandidates.filter(info => info.sourceAssociation?.status !== 'matched'
      && info.sourceReferences?.status === 'absent');
    const matchingSheetNames = fallbackGraphs.filter(info => normalizePrismString(info.sheetName) === tableTitle);
    const matchingGraphTitles = graphCandidates.filter(info =>
      normalizePrismString(info?.labels?.title) === tableTitle);
    const fallbackGraphTitles = matchingGraphTitles.filter(info => info.sourceAssociation?.status !== 'matched'
      && info.sourceReferences?.status === 'absent');
    const uniqueTableTitle = !!tableTitle && matchingTables.length === 1;
    const singletonPair = tableNodes.length === 1 && graphCandidates.length === 1;
    const titleMatchedGraphs = uniqueTableTitle && matchingGraphTitles.length === 1 ? matchingGraphTitles : [];
    const derivedSurvivalCandidates = titleMatchedGraphs.length ? titleMatchedGraphs : (singletonPair ? graphCandidates : []);
    const derivedSurvivalGraphs = tableFormat === 'survival'
      ? derivedSurvivalCandidates.filter(info => info.sourceAssociation?.status === 'matched'
        && !xmlTableIds.has(info.sourceAssociation.tableId)) : [];
    let candidates = [];
    let associationMethod = '';
    if(referencedGraphs.length === 1){
      candidates = referencedGraphs;
      associationMethod = 'dataset-references';
    }else if(referencedGraphs.length > 1){
      return null;
    }else if(derivedSurvivalGraphs.length === 1){
      candidates = derivedSurvivalGraphs;
      associationMethod = 'derived-survival-title';
    }else if(derivedSurvivalGraphs.length > 1){
      return null;
    }else if(uniqueTableTitle && matchingSheetNames.length === 1){
      candidates = matchingSheetNames;
      associationMethod = 'unique-sheet-name';
    }else if(uniqueTableTitle && fallbackGraphTitles.length === 1){
      candidates = fallbackGraphTitles;
      associationMethod = 'unique-title';
    }else if(tableNodes.length === 1 && graphCandidates.length === 1 && fallbackGraphs.length === 1
      && fallbackGraphs[0].sourceReferences?.status === 'absent'){
      candidates = fallbackGraphs;
      associationMethod = 'single-table-single-graph';
    }
    if(candidates.length !== 1){
      return null;
    }
    const binaryInfo = candidates[0];
    const dataSetIds = sourceDatasetIds;
    const dataSetTitles = columns.map(column => normalizePrismString(column.title));
    const columnIndices = binaryInfo.sourceAssociation?.tableId === tableId ? binaryInfo.sourceAssociation.columnIndices : null;
    if(columnIndices && (!columnIndices.length || new Set(columnIndices).size !== columnIndices.length
      || columnIndices.some(index => !Number.isInteger(index) || index < 0 || index >= count))){ return null; }
    const graphSheet = { id: binaryInfo.sourceLocator || '', title: normalizePrismString(binaryInfo.sheetName || model?.title || ''),
      inputDataSets: columnIndices ? columnIndices.map(index => dataSetIds[index]) : dataSetIds,
      inputDataSetTitles: columnIndices ? columnIndices.map(index => dataSetTitles[index]) : dataSetTitles };
    const sourceProjection = resolvePrismGraphSourceProjection(graphSheet.inputDataSets, dataSetIds,
      graphSheet.inputDataSetTitles, dataSetTitles);
    const columnGraphType = binaryInfo.columnGraphType || '';
    const graphType = tableFormat === 'survival' ? 'survival'
      : inferPrismPreferredGraphType(tableFormat, binaryInfo, graphSheet, dataSetIds, dataSetTitles);
    return {
      binaryInfo,
      graphSheet,
      dataSetIds,
      dataSetTitles,
      sourceProjection,
      tableFormat,
      columnGraphType,
      graphType,
      pointMode: inferPrismPreferredPointMode(tableFormat, binaryInfo),
      associationMethod,
      source: tableFormat === 'survival' ? 'series-styles'
        : resolvePrismGraphTypeSource(tableFormat, binaryInfo, graphType)
    };
  }

  // Legacy templates have directory-local dataset IDs, rather than modern
  // archive UUIDs. Establish the exact same plot/series identity contract at
  // the transport boundary; the summary presentation planner stays shared.
  function describePzfxSummaryGraph(nativeView, association){
    const { binaryInfo: info, graphSheet, sourceProjection } = association;
    const source = info?.sourceAssociation;
    const references = info?.sourceReferences;
    const plots = info?.plotOccurrences;
    const ids = summaryGraphDatasetIds(nativeView.canonicalModel.sourceYSeries);
    if(association.associationMethod !== 'dataset-references'
      || source?.status !== 'matched' || source.tableId !== nativeView.tableUid
      || normalizePrismString(source.tableName) !== normalizePrismString(nativeView.canonicalModel.title)
      || references?.status !== 'present' || !ids || !sourceProjection
      || !Array.isArray(plots) || !Array.isArray(source.columnIndices)
      || !Array.isArray(references.ids) || references.ids.length !== source.columnIndices.length
      || plots.length !== references.ids.length
      || new Set(references.ids).size !== references.ids.length
      || source.columnIndices.length !== graphSheet.inputDataSets.length
      || sourceProjection.ignoredGraphIndexes.length
      || source.columnIndices.some((index, i) => !ids[index] || sourceProjection.sourceIndexes[i] !== index
        || sourceProjection.graphIndexes[i] !== i)) return null;
    const verifiedPlotIds = references.ids.map((id, index) => {
      const matches = plots.filter(plot => plot.role === 'dataset' && plot.nativeDataSetId === id
        && plot.dataSetIndex === index);
      return matches.length === 1 ? matches[0].plotObjectId : null;
    });
    if(verifiedPlotIds.includes(null)) return null;
    const admitted = describeIndependentSummaryGraph(nativeView, {
      ...graphSheet, inputDataSets: source.columnIndices.map(index => ids[index])
    }, info, verifiedPlotIds);
    return admitted ? { ...admitted, graphBinaryBytes: info.sourceBytes } : null;
  }

  function pzfxSpearmanSourceTitle(info){
    const sheetName = normalizePrismString(info?.sheetName);
    const match = /^Spearman\s+r\s*:\s*Correlation\s+of\s+(.+)$/i.exec(sheetName);
    return match?.[1] ? normalizePrismString(match[1]) : '';
  }

  function associatePzfxDerivedHeatmapGraph(tableNodes, tableNode, model, graphInfos, requestedGraphId = ''){
    const sourceTitle = normalizePrismString(model?.title);
    if(!sourceTitle || !Array.isArray(model?.yColumns) || model.yColumns.length < 2){
      return null;
    }
    const candidates = (Array.isArray(graphInfos) ? graphInfos : []).filter(info => {
      if(requestedGraphId && info?.sourceLocator !== requestedGraphId){
        return false;
      }
      return pzfxSpearmanSourceTitle(info) === sourceTitle;
    });
    if(candidates.length !== 1){
      return null;
    }
    const info = candidates[0];
    const tableIndex = tableNodes.indexOf(tableNode);
    const tableId = prismXmlAttribute(tableNode, 'ID') || `pzfx:${tableIndex}`;
    const dataSetIds = model.yColumns.map((_, index) => `${tableId}:Y${index + 1}`);
    const dataSetTitles = model.yColumns.map(column => normalizePrismString(column.title));
    const graphSheet = {
      id: info.sourceLocator || '',
      title: normalizePrismString(info.sheetName || sourceTitle),
      inputDataSets: dataSetIds,
      inputDataSetTitles: dataSetTitles
    };
    const sourceProjection = resolvePrismGraphSourceProjection(
      dataSetIds, dataSetIds, dataSetTitles, dataSetTitles
    );
    return {
      binaryInfo: info,
      graphSheet,
      dataSetIds,
      dataSetTitles,
      sourceProjection,
      tableFormat: model.tableFormat,
      columnGraphType: '',
      graphType: 'heatmap',
      pointMode: '',
      associationMethod: 'pzfx-spearman-title',
      source: 'analysis-result-datasets',
      isDerivedHeatmap: true,
      sourceTitle
    };
  }

  function prismPzfxGraphFingerprint(info){
    if(!info || typeof info !== 'object'){ return ''; }
    const normalized = { ...info };
    delete normalized.sourceLocator;
    return JSON.stringify(normalized);
  }

  function buildPzfxImportRowsAndMeta(model, graphMetadata = {}){
    const canonical = canonicalizePzfxModel(model, graphMetadata);
    canonical.hasExcludedValues = prismCanonicalHasAnyExcludedValues(canonical);
    const built = buildCanonicalPrismImport(canonical);
    if(graphMetadata?.graphType === 'heatmap' && built.meta){
      built.meta = {
        ...built.meta,
        component: 'heatmap', kind: 'heatmap', supported: true,
        adapter: 'prism-spearman-source',
        graphType: 'heatmap', graphTypeSource: 'recomputed-analysis-source'
      };
    }
    prismDebug('pzfx.canonical', {
      tableType: canonical.tableType,
      dataFormat: canonical.dataFormat,
      component: built.meta?.component || '',
      adapter: built.meta?.adapter || '',
      supported: built.meta?.supported !== false,
      hasExcludedValues: canonical.hasExcludedValues === true,
      rows: Math.max(0, (built.rows?.length || 0) - (built.meta?.tableFormat === 'grouped' ? 2 : 1))
    });
    return built;
  }

  function unsupportedPrismGraphView(sourceFormat, graph, reason){
    return {
      id: `native:${graph.graphId}`, tableId: '', graphId: graph.graphId, title: graph.title,
      prismMeta: { sourceFormat, component: '', kind: 'unsupported', supported: false,
        unsupportedReason: reason, nativeLineageStatus: graph.sourceStatus || 'unresolved',
        nativeSourceTableOwners: graph.sourceTableOwners?.slice() || [],
        nativeAnalysisUids: graph.analysisUids?.slice() || [] },
      graphDataSetIds: graph.inputDatasetUids?.slice() || [],
      graphPlotIds: graph.plotIds?.slice() || [],
      sourceTableOwners: graph.sourceTableOwners?.slice() || []
    };
  }

  function inspectSourceFreePrismProject(sourceFormat, inventory, metadata = {}){
    const reason = 'This Prism project has no editable source data sheet. Native graphs and analyses cannot be imported as editable Graphitix views.';
    const prismMeta = { sourceFormat, component: '', kind: 'unsupported', supported: false, unsupportedReason: reason };
    const views = inventory.map(graph => unsupportedPrismGraphView(sourceFormat, graph, reason));
    return { ...metadata, prismMeta, prismNativeGraphInventory: inventory,
      prismTableId: '', prismGraphId: '', prismTableTitle: '',
      prismTables: [], prismNativeTableViews: [], prismTableCount: 0,
      prismImportViews: views.length ? views : [{ id: 'native:document', tableId: '', graphId: '',
        title: 'Prism document (no source data)', prismMeta }],
      prismGraphBinary: null, prismStyle: null,
      prismGraphAssociation: { status: 'unsupported', reason: 'no-source-data-table' }
    };
  }

  // The template sequence inventories physical graph sections independently
  // of whether the source-table adapter can admit them as editable views.
  function pzfxNativeGraphInventory(graphInfos, sourceIndex){
    return graphInfos.map(info => {
      const graphId = info.sourceLocator;
      const lineage = sourceIndex ? prismSourceModel.resolveGraphLineage(sourceIndex, graphId) : null;
      const record = sourceIndex?.graphsByUidOrLocator.get(graphId);
      const plots = sourceIndex ? prismSourceModel.resolveGraphPlotOccurrences(sourceIndex, graphId, info) : null;
      return {
        graphId, title: normalizePrismString(info.sheetName || info.labels?.title || graphId),
        sourceStatus: lineage?.status || 'unresolved',
        sourceTableOwners: lineage?.sourceTableOwners?.slice() || [],
        analysisUids: lineage?.analysisUids?.slice() || [],
        inputDatasetUids: record?.inputRefs?.map(ref => ref.uid) || [],
        plotIds: Array.isArray(info.plotOccurrences) ? info.plotOccurrences.map(plot => plot.plotObjectId) : [],
        plotBindingStatus: plots?.status || 'unavailable',
        plots: plots?.occurrences || [],
        nativeFamily: info.graphFamilyEvidence?.family || 'unknown',
        analysisResultsMode: 'native-reference-only'
      };
    });
  }

  // Adapt verified legacy analysis lineage to the ordinary parameter-only
  // descriptor. A primary XML table is authoritative for the physical
  // columns, while the template directory owns the analysis and result IDs.
  function pzfxOrdinaryOlsSource(model, tableId, sourceIndex){
    if(!tableId || !sourceIndex || !prismAnalyses || model.tableFormat !== 'xy') return null;
    const candidates = [...sourceIndex.analysesByUid.values()].filter(analysis =>
      analysis.analysisClass === 'SIMPLE_LINEAR_REGRESSION' && analysis.parameters
      && analysis.inputSheets.length === 1 && analysis.inputSheets[0] === tableId);
    if(!candidates.length) return null;
    const canonical = canonicalizePzfxModel(model);
    const id = series => series?.subcolumns?.[0]?.source?.datasetUid || '';
    const datasetIds = canonical.sourceYSeries.map(id);
    const xDataSet = id(canonical.x);
    const table = sourceIndex.tablesByUid.get(tableId);
    if(canonical.tableType !== 'xy' || !['y_single','y_replicates'].includes(canonical.dataFormat)
      || !xDataSet || datasetIds.length !== 1 || !datasetIds[0]
      || table?.kind !== 'source' || table.datasetUids.length !== 1
      || table.datasetUids[0] !== datasetIds[0]) return null;
    const sourceTable = {uid:tableId,format:canonical.tableType,dataSets:datasetIds,xDataSet};
    const titles = canonical.sourceYSeries.map(series => series.title);
    const definitions = candidates.filter(analysis =>
      analysis.raw?.olsSourceDataFormat === canonical.dataFormat
      && analysis.inputDatasetUids.length === 1 && analysis.inputDatasetUids[0] === datasetIds[0]
    ).map(analysis => prismAnalyses.parameterOnlyDefinition({id:analysis.uid,nativeDescriptor:{
      uid:analysis.uid,
      sheet:{analysisClass:analysis.analysisClass,title:analysis.title,
        inputSheets:analysis.inputSheets,inputDataSets:analysis.inputDatasetUids,isAllDataAnalyzed:true},
      parameters:analysis.parameters,inputSheets:analysis.inputSheets,inputDatasets:analysis.inputDatasetUids,
      sourceTable:{sheetId:tableId,format:canonical.tableType,dataFormat:canonical.dataFormat,datasetIds,xDataSet},
      resultViews:[]
    }})).filter(Boolean);
    return {sourceTable,titles,definitions};
  }

  function associatePzfxOrdinaryOlsGraph(model, tableId, info, native, source, sourceIndex){
    if(!source || native?.sourceStatus !== 'mixed-source-derived') return null;
    const {sourceTable,titles,definitions} = source;
    const graphSheet = {
      id:info.sourceLocator, title:normalizePrismString(info.sheetName || model.title),
      inputDataSets:native.inputDatasetUids.slice(),
      inputDataSetTitles:native.inputDatasetUids.map(uid => normalizePrismString(sourceIndex.datasetsByUid.get(uid)?.metadata?.title))
    };
    const mixed = projectPrismMixedXYSourceObservations(sourceTable, graphSheet, sourceIndex, info);
    if(!mixed) return null;
    const witness = resolveNativeOlsGraphWitness(native, graphSheet, tableId, sourceTable, titles, definitions, info);
    if(!witness) return null;
    const built = buildPzfxImportRowsAndMeta(model, {graphType:'scatter',sourceDatasetIndexes:mixed.projection.sourceIndexes});
    const plan = completeNativeOlsGraphPlan(witness, graphSheet, tableId, sourceTable, titles, info, built);
    if(!plan) return null;
    const sourceProjection = mixed.projection;
    const derivedSeries = projectPrismDerivedXYSeries(info, graphSheet, plan,
      sourceProjection.datasetIds, sourceProjection.sourceIndexes.map(index => titles[index]));
    if(!derivedSeries) return null;
    const sourceResolution = {inputs:graphSheet.inputDataSets.map(uid => ({
      plotId:native.plots.find(plot => plot.datasetUid === uid)?.plotObjectId ?? null
    }))};
    return {binaryInfo:info,graphSheet,dataSetIds:sourceTable.dataSets,dataSetTitles:titles,
      sourceProjection,sourceResolution,tableFormat:'xy',columnGraphType:'',graphType:'scatter',
      pointMode:'',associationMethod:'verified-native-ols-source-lineage',source:'verified-native-ols-source-lineage',
      nativeOlsPlan:plan,derivedSeries,
      analyses:definitions.filter(definition => definition.id === plan.analysisId)};
  }

  async function parsePzfxInput(input, requestedId = '', options = {}){
    const payload = extractPzfxXmlAndOpaquePayload(input);
    if(!payload.hasXmlDocument && !/^\uFEFF?\s*</.test(payload.xmlText)){
      throw new Error('This file is not a PZFX XML project.');
    }
    const doc = parsePrismXmlText(payload.xmlText, 'PZFX');
    const rootIsPrism = prismXmlLocalName(doc.documentElement).toLowerCase() === 'graphpadprismfile';
    const projectNode = rootIsPrism ? doc.documentElement : prismXmlDescendants(doc, 'GraphPadPrismFile')[0];
    if(!projectNode){
      throw new Error('The XML document does not contain a Prism project.');
    }
    const tableNodes = listPzfxTables(projectNode, { allowEmpty: true });
    const tableNode = selectPzfxTable(projectNode, tableNodes, requestedId);
    const templates = prismXmlDescendants(projectNode, 'Template');
    // PZFX stores the graph bundle at project level. Decode its graph sections
    // so a unique title/table match can be established before applying styles.
    const graphInfos = options.inspectPrismBinary === true || templates.length
      ? await inspectPzfxBinaryTemplates(projectNode) : [];
    if(options.prismGraphId){
      requirePrismSheetSelection(graphInfos, info => info.sourceLocator === options.prismGraphId, 'graph');
    }
    if(!tableNodes.length){
      if(options.inspectPrismOnly !== true) throw new Error('Prism data sheet not found');
      const inventory = pzfxNativeGraphInventory(graphInfos);
      return inspectSourceFreePrismProject('pzfx', inventory, { prismProjectNotes: projectNotes.readXml(doc) });
    }
    const model = buildPzfxModel(tableNode);
    const tableModels = tableNodes.map(node => node === tableNode ? model : buildPzfxModel(node));
    const pzfxSourceIndex = prismSourceModel?.buildPzfxIndex
      ? prismSourceModel.buildPzfxIndex({
        sourceHash: '',
        tableDescriptors: tableNodes.map((node, index) => {
          const tableModel = tableModels[index];
          const id = prismXmlAttribute(node, 'ID') || `pzfx:${index}`;
          return {
            id, title: tableModel?.title || '',
            dataSets: (tableModel?.yColumns || []).map((column, columnIndex) => ({
              uid: `${id}:Y${columnIndex + 1}`, title: normalizePrismString(column?.title)
            })),
            derived: tableModel?.tableFormat === 'view'
          };
        }),
        templateInfos: graphInfos
      }) : null;
    // A verified identity conflict prevents every graph association route.
    // Keep the original inventory so the rejected graph remains visible.
    const eligibleGraphInfos = graphInfos.filter(info =>
      !pzfxSourceIndex?.graphsByUidOrLocator.get(info.sourceLocator)?.inputConflict);
    const prismNativeGraphInventory = pzfxNativeGraphInventory(graphInfos, pzfxSourceIndex);
    const nativeGraphById = new Map(prismNativeGraphInventory.map(graph => [graph.graphId,graph]));
    const olsSources = new Map(tableNodes.map((node,index) => [node,
      pzfxOrdinaryOlsSource(tableModels[index],prismXmlAttribute(node,'ID'),pzfxSourceIndex)]));
    const nativeOlsDefinitions = [...olsSources.values()].flatMap(source => source?.definitions || []);
    const olsAssociations = new Map();
    const graphForTable = (node, tableModel, requestedGraphId = '') => {
      // Only verified mixed XY lineage can authorize a fitted graph. Do not
      // let the legacy title/association fallback drop its generated plot.
      const mixedXY = info => tableModel.tableFormat === 'xy'
        && nativeGraphById.get(info.sourceLocator)?.sourceStatus === 'mixed-source-derived';
      const ordinary = eligibleGraphInfos.filter(info => !mixedXY(info));
      const direct = associatePzfxTemplateGraph(
        tableNodes, templates, node, tableModel, ordinary, requestedGraphId, pzfxSourceIndex
      );
      if(direct) return direct;
      const tableId = prismXmlAttribute(node,'ID');
      const candidates = eligibleGraphInfos.filter(info => mixedXY(info)
        && nativeGraphById.get(info.sourceLocator).sourceTableOwners.includes(tableId)
        && (!requestedGraphId || requestedGraphId === info.sourceLocator));
      const verified = candidates.map(info => {
        const key = JSON.stringify([tableId,info.sourceLocator]);
        if(!olsAssociations.has(key)) olsAssociations.set(key, associatePzfxOrdinaryOlsGraph(
          tableModel,tableId,info,nativeGraphById.get(info.sourceLocator),olsSources.get(node),pzfxSourceIndex));
        return olsAssociations.get(key);
      }).filter(Boolean);
      if(verified.length) return verified.length === 1 ? verified[0] : null;
      return associatePzfxDerivedHeatmapGraph(
        tableNodes, node, tableModel, ordinary, requestedGraphId
      );
    };
    const makeGraphMetadata = (association, sourceModel = model) => association ? {
      graphMetadataType: association.columnGraphType || '',
      graphType: association.graphType || '',
      nativePresentationIssue: association.isDerivedHeatmap ? ''
        : prismNativeGraphPresentationIssue(association.tableFormat || sourceModel.tableFormat,
          association.binaryInfo, association.graphType, association.nativeOlsPlan?.observedPlotIds || null,
          [], association.nativeRocGraphPlan),
      pointMode: association.pointMode || '',
      flipAxes: association.binaryInfo?.columnFlipAxes === true,
      columnRowsAsGroups: association.binaryInfo?.columnRowsAsGroups === true,
      categoricalRowsAsObservations: association.binaryInfo?.categoricalRowsAsObservations === true,
      sourceDatasetIndexes: association.sourceProjection?.sourceIndexes || [],
      source: association.source,
      rocSeries: association.graphType === 'roc'
        ? resolvePrismRocSources(tableModels, sourceModel, association.binaryInfo)
        : null,
      stringCount: 0,
      inflated: true
    } : { graphMetadataType: '', source: 'none', stringCount: 0, inflated: graphInfos.length > 0 };
    const sourceOnly = options.prismTableOnly === true;
    let selectedGraphId = sourceOnly ? '' : options.prismGraphId || '';
    let association = sourceOnly ? null : graphForTable(tableNode, model, selectedGraphId);
    // Direct ROC imports must choose the analysis view rather than the first
    // raw OneWay/Box view in a multi-table PZFX project.
    if(!sourceOnly && !selectedGraphId && String(options.componentKey || '').toLowerCase() === 'roc'){
      for(const info of graphInfos){
        if(!isPzfxRocGraph(info)) continue;
        const candidate = graphForTable(tableNode, model, info.sourceLocator);
        if(candidate?.graphType === 'roc'){
          association = candidate;
          selectedGraphId = candidate.graphSheet?.id || '';
          break;
        }
      }
    }
    if(!sourceOnly && !selectedGraphId && !association){
      const candidates = graphInfos.map(info => graphForTable(tableNode, model, info.sourceLocator))
        .filter(candidate => candidate?.sourceProjection);
      const fingerprintCounts = new Map();
      candidates.forEach(candidate => {
        const fingerprint = prismPzfxGraphFingerprint(candidate.binaryInfo);
        fingerprintCounts.set(fingerprint, (fingerprintCounts.get(fingerprint) || 0) + 1);
      });
      association = candidates.find(candidate => fingerprintCounts.get(
        prismPzfxGraphFingerprint(candidate.binaryInfo)) === 1) || null;
      selectedGraphId = association?.graphSheet?.id || '';
    }
    const subsetGraphUnsupported = !!association && !association.sourceProjection;
    if(options.prismGraphId && (!association || subsetGraphUnsupported)){
      if(subsetGraphUnsupported){
        throw new Error('This Prism graph dataset selection cannot be mapped to its source table safely.');
      }
      throw new Error('The selected Prism graph could not be matched to this data table.');
    }
    if(subsetGraphUnsupported){
      association = null;
    }
    const graphMetadata = makeGraphMetadata(association);
    if(!sourceOnly && String(options.componentKey || '').toLowerCase() === 'roc'
      && model.tableFormat === 'column' && model.yColumns?.length >= 2
      && graphMetadata.graphType !== 'roc'){
      graphMetadata.graphType = 'roc';
      graphMetadata.source = graphMetadata.source === 'none' ? 'component-explicit' : graphMetadata.source;
    }
    const planComparison = (built, graph, sourceModel) => {
      const plan = prismAnalyses?.planLegacyComparisonImport(graph, sourceModel, built, options.prismAnalysisId || '');
      if(built.meta && graph?.binaryInfo?.comparisonPresentation && !plan?.comparison){
        built.meta.importLimitations = [...(built.meta.importLimitations || []),
          'Native significance annotations were not imported: PZFX analysis parameters or comparison identities are not verified.'];
      }
      if(built.meta && graph?.nativeOlsPlan?.deferredNativeOutputs.length){
        built.meta.importLimitations = [...(built.meta.importLimitations || []),
          NATIVE_OLS_REPORT_LIMITATION];
      }
      return plan;
    };
    const built = buildPzfxImportRowsAndMeta(model, graphMetadata);
    const comparisonPlan = planComparison(built, association, model);
    if(built.meta){
      built.meta.importLimitations = [...(built.meta.importLimitations || []),
        ...prismGraphAppearanceLimitations(association?.binaryInfo, built.meta.component,
          association?.nativeRocGraphPlan)];
    }
    const viewDataSetIds = association?.sourceProjection?.datasetIds || [];
    const viewDataSetIndexes = association?.sourceProjection?.sourceIndexes || [];
    const viewDataSetTitles = viewDataSetIndexes.map(index => association?.dataSetTitles?.[index] || '');
    const importNativeSpearman = !!association?.isDerivedHeatmap
      && (String(options.componentKey || '').toLowerCase() === 'heatmap'
        || options.inspectPrismOnly === true);
    let prismStyle = association && !importNativeSpearman
      ? prismGraphStyle(association.binaryInfo, association.graphSheet, viewDataSetIds,
        viewDataSetTitles, association.tableFormat, association.columnGraphType)
      : null;
    if(prismStyle && association?.derivedSeries) prismStyle = {...prismStyle,...association.derivedSeries};
    if(prismStyle && comparisonPlan?.comparison) prismStyle.comparisonPresentation = comparisonPlan.comparison;
    if(prismStyle?.datasetPresentation?.some(record => record.observations?.some(item => item.label))){
      bindPrismObservationLabels(prismStyle, canonicalizePzfxModel(model, graphMetadata));
    }
    if(prismStyle?.datasetPresentation && built.meta){
      built.meta.prismDatasetPresentation = normalizePrismDatasetPresentation(prismStyle.datasetPresentation);
    }
    let prismGraphBinary = association
      ? prismBinarySummary(association.binaryInfo, association.graphSheet, viewDataSetIds,
        viewDataSetTitles, association.tableFormat, association.columnGraphType)
      : null;
    if(prismGraphBinary && association?.derivedSeries){
      const {seriesStyles,seriesPlotTypes,seriesConnections} = association.derivedSeries;
      prismGraphBinary = {...prismGraphBinary,seriesStyles,seriesPlotTypes,seriesConnections};
    }
    if(association) applyPrismXYPresentation(built.meta, prismGraphBinary, viewDataSetIds);
    applyPrismCategoricalSummaryPresentation(built.meta, prismStyle);
    let prismMeta = sourceOnly ? markPrismDataOnly(built.meta) : built.meta || null;
    if(importNativeSpearman && prismMeta){
      prismMeta = {
        ...prismMeta,
        component: 'heatmap', kind: 'heatmap', supported: true,
        adapter: 'prism-spearman-source',
        graphType: 'heatmap', graphTypeSource: 'recomputed-analysis-source'
      };
    }
    const rows = Array.isArray(built.rows) ? built.rows : [];
    const heatmapTitle = importNativeSpearman
      ? normalizePrismString(association.binaryInfo.sheetName || `Spearman r: Correlation of ${model.title}`)
      : '';
    const prismHeatmapPresentation = importNativeSpearman ? {
      view: 'corr-columns', method: 'spearman', showValues: true,
      showValuesUserOverride: true, showSignificance: false, decimals: 2,
      colors: { negative: '#ff0000', zero: '#ffffff', positive: '#0000ff' },
      valueScale: { min: -1, max: 1 },
      clustering: { rows: { enabled: false, showDendrogram: false },
        columns: { enabled: false, showDendrogram: false }, linkage: 'average' },
      title: heatmapTitle
    } : null;
    const prismAnalysisProvenance = importNativeSpearman ? {
      sourceFormat: 'pzfx', mode: 'analysis-result-linked-source',
      resultViewId: association.graphSheet.id,
      sourceSheetId: prismXmlAttribute(tableNode, 'ID') || `pzfx:${tableNodes.indexOf(tableNode)}`,
      graphId: association.graphSheet.id, method: 'spearman',
      sourceContentSignature: Shared.hot?.computeSourceContentSignature?.(rows) || null,
      sourceRows: Math.max(0, rows.length - 1),
      sourceColumns: model.yColumns.length,
      rowLabels: association.dataSetTitles.slice(),
      columnLabels: association.dataSetTitles.slice(),
      matrix: null, observations: null
    } : null;
    const tables = tableNodes.map((node, index) => {
      const tableModel = node === tableNode ? model : tableModels[index];
      const tableAssociation = node === tableNode && !sourceOnly ? association : graphForTable(node, tableModel);
      const tableBuilt = node === tableNode && !sourceOnly ? built : buildPzfxImportRowsAndMeta(
        tableModel, makeGraphMetadata(tableAssociation, tableModel)
      );
      return {
        id: prismXmlAttribute(node, 'ID') || `pzfx:${index}`,
        title: tableModel.title || `Table ${index + 1}`,
          prismMeta: tableBuilt.meta || null
      };
    });
    const prismImportViews = [];
    const prismNativeTableViews = [];
    // Native template sequence is the source of graph ordering in PZFX.
    // Table iteration below is for association, not navigator order.
    const graphOrdinalByLocator = new Map(graphInfos.map((info, index) => [
      String(info.sourceLocator || ''), index
    ]));
    for(const [tableIndex, node] of tableNodes.entries()){
      const tableModel = node === tableNode ? model : tableModels[tableIndex];
      const tableId = prismXmlAttribute(node, 'ID') || `pzfx:${tableIndex}`;
      const tableSummary = tables[tableIndex];
      const associatedViews = graphInfos.map(info => graphForTable(node, tableModel, info.sourceLocator))
        .filter(view => view?.binaryInfo && view?.graphSheet?.id);
      const fingerprintCounts = new Map();
      associatedViews.forEach(view => {
        const fingerprint = prismPzfxGraphFingerprint(view.binaryInfo);
        fingerprintCounts.set(fingerprint, (fingerprintCounts.get(fingerprint) || 0) + 1);
      });
      let hasEditableGraph = false;
      let unsupportedReason = tableSummary.prismMeta?.unsupportedReason || '';
      if(associatedViews.length){
        for(const view of associatedViews){
          const viewBuilt = buildPzfxImportRowsAndMeta(tableModel, makeGraphMetadata(view, tableModel));
          planComparison(viewBuilt, view, tableModel);
          if(viewBuilt.meta){
            viewBuilt.meta.importLimitations = [...(viewBuilt.meta.importLimitations || []),
              ...prismGraphAppearanceLimitations(view.binaryInfo, viewBuilt.meta.component,
                view.nativeRocGraphPlan)];
          }
          const sourceProjection = view.sourceProjection;
          const duplicateTemplateGraph = fingerprintCounts.get(prismPzfxGraphFingerprint(view.binaryInfo)) > 1;
          const supported = viewBuilt.meta?.supported !== false && !!sourceProjection && !duplicateTemplateGraph;
          const graphIssue = duplicateTemplateGraph
            ? 'Multiple PZFX templates contain the same graph record, so this view is ambiguous.'
            : (sourceProjection ? viewBuilt.meta?.unsupportedReason
              : 'This graph dataset selection cannot be mapped to its source table safely.');
          hasEditableGraph ||= supported;
          if(!supported && !unsupportedReason) unsupportedReason = graphIssue;
          prismImportViews.push({
            id: `${tableId}:${view.graphSheet.id}`,
            tableId,
            graphId: view.graphSheet.id,
            prismGraphOrdinal: graphOrdinalByLocator.get(String(view.graphSheet.id)),
            title: normalizePrismString(view.isDerivedHeatmap
              ? view.binaryInfo.sheetName
              : (view.binaryInfo.labels?.title || view.binaryInfo.sheetName || tableModel.title)),
            prismMeta: supported ? viewBuilt.meta : {
              ...viewBuilt.meta,
              supported: false,
              unsupportedReason: graphIssue
            },
            graphDataSetIds: view.graphSheet.inputDataSets.slice(),
            graphPlotIds: view.sourceResolution?.inputs.map(input=>input.plotId)
              || prismSourceModel?.plotIdsFromBinaryInfo?.(view.binaryInfo,view.graphSheet.inputDataSets.length) || [],
            viewDataSetIds: sourceProjection?.datasetIds || []
          });
        }
      }
      if(!hasEditableGraph && unsupportedReason){
        const canonical = canonicalizePzfxModel(tableModel);
        const datasetId = series => series?.subcolumns[0]?.source?.datasetUid || '';
        const nativeView = createPrismNativeTableView({
          tableId, title: tableSummary.title, model: canonical, rows: tableModel.rows.slice(1),
          tableInfo: { uid: tableId, xDataSet: datasetId(canonical.x),
            rowTitlesDataSet: datasetId(canonical.rowTitles) },
          dataSetIds: canonical.sourceYSeries.map(datasetId),
          dataSetTitles: canonical.sourceYSeries.map(series => series.title),
          unsupportedReason
        });
        if(nativeView.dataShape?.kind === 'entered-summary'){
          nativeView.summaryGraphCopies = associatedViews
            .filter(view => fingerprintCounts.get(prismPzfxGraphFingerprint(view.binaryInfo)) === 1)
            .map(view => describePzfxSummaryGraph(nativeView, view)).filter(Boolean);
        }
        prismNativeTableViews.push(nativeView);
      }
      // A native template that cannot be admitted remains an unsupported
      // graph, not a table-only graph with invented Box/Scatter presentation.
      // A source table with *no* associated native template may still be
      // explicitly imported as a Graphitix data-only view.
      if(!associatedViews.length && tableSummary?.prismMeta?.supported !== false){
        prismImportViews.push({
          id: `${tableId}:table-only`, tableId, graphId: '',
          title: tableSummary?.title || `Table ${tableIndex + 1}`,
          prismMeta: graphInfos.length ? {
            ...tableSummary.prismMeta,
            importLimitations: [...(tableSummary.prismMeta?.importLimitations || []),
              'This data-only view does not reproduce an original Prism graph.']
          } : tableSummary?.prismMeta || null,
          graphDataSetIds: []
        });
      }
    }
    const representedGraphIds = new Set(prismImportViews.map(view => view.graphId).filter(Boolean));
    for(const graph of prismNativeGraphInventory){
      if(!representedGraphIds.has(graph.graphId)){
        const reason = graph.sourceStatus === 'multi-source'
          ? 'Native graph refers to multiple source tables; no single-table projection is safe.'
          : ['analysis-derived','mixed-source-derived'].includes(graph.sourceStatus)
            ? 'Native graph depends on Prism analysis-derived datasets. The analysis recipe and generated series have not been independently recomputed in Graphitix.'
            : 'This native graph cannot be safely matched to an editable source table.';
        prismImportViews.push(unsupportedPrismGraphView('pzfx', graph, reason));
      }
    }
    const dataOnlyModel=!association&&!selectedGraphId&&built.sourceTable&&prismMeta?.supported!==false
      ? canonicalizePzfxModel(model):null;
    const sourceOnlyBinding=dataOnlyModel&&prismSourceModel.supportsEditableSourceFormat(dataOnlyModel.tableType,dataOnlyModel.dataFormat)
      ? (() => {
          const id=series=>series?.subcolumns?.[0]?.source?.datasetUid||'';
          const tableId=prismXmlAttribute(tableNode,'ID');
          const datasetIds=dataOnlyModel.sourceYSeries.map(id);
          if(!tableId||!datasetIds.length||datasetIds.some(value=>!value)||new Set(datasetIds).size!==datasetIds.length) return null;
          return {sourceFormat:'pzfx',sourceTableOnly:true,dataSheetId:tableId,tableId,graphId:'',
            datasetIds,viewDatasetIds:datasetIds,graphDatasetIds:[],graphPlotIds:[],
            tableType:dataOnlyModel.tableType,dataFormat:dataOnlyModel.dataFormat,
            xDatasetId:id(dataOnlyModel.x),rowTitlesDatasetId:id(dataOnlyModel.rowTitles),
            sourceCellMap:built.meta?.prismSourceMap||null};
        })():null;
    return {
      rows,
      prismNativeGraphInventory,
      prismSourceTable: built.sourceTable,
      prismProjectNotes: projectNotes.readXml(doc),
      prismMeta,
      prismTableId: prismXmlAttribute(tableNode, 'ID') || `pzfx:${tableNodes.indexOf(tableNode)}`,
      prismGraphId: selectedGraphId || association?.graphSheet?.id || '',
      prismTables: tables,
      prismImportViews,
      prismNativeTableViews,
      tableTitle: model.title || '',
      tableFormat: model.tableFormat || '',
      yFormat: model.yFormat || '',
      opaqueBytes: payload.opaqueBytes?.length || 0,
      graphMetadata,
      prismGraphAssociation: {
        status: association ? 'matched' : 'unmatched',
        method: association?.associationMethod || '',
        graphSheetId: association?.graphSheet?.id || '',
        reason: association ? '' : (subsetGraphUnsupported ? 'graph-view-uses-unrepresentable-dataset-subset'
          : (graphInfos.length ? 'graph-and-table-title-match-is-not-unique' : 'no-graph-template-decoded'))
      },
      prismStyle,
      ...(association?.nativeOlsPlan ? {prismNativeOlsGraphPlan:clonePrismProjection(association.nativeOlsPlan)} : {}),
      prismAnalyses: [...(comparisonPlan?.analyses || []),...(association?.analyses || [])],
      prismPreferredAnalysis: comparisonPlan?.preferred || null,
      // Legacy native lineage can contain other unqualified recipe classes.
      // Report known definitions without claiming a complete recipe index.
      prismNativeAnalysisDescriptors: [...new Map([...(comparisonPlan?.analyses || []),...nativeOlsDefinitions]
        .map(definition=>[definition.id,definition])).values()],
      prismNativeAnalysisDescriptorsComplete: false,
      ...(importNativeSpearman ? { prismHeatmapPresentation, prismAnalysisProvenance } : {}),
      prismGraphBinaryBytes: association?.binaryInfo?.sourceBytes || null,
      prismSourceBinding: association ? {
        sourceFormat: 'pzfx', dataSheetId: prismXmlAttribute(tableNode, 'ID'),
        tableId: prismXmlAttribute(tableNode, 'ID'), graphId: association.graphSheet.id,
        datasetIds: association.dataSetIds, viewDatasetIds: association.sourceProjection?.datasetIds || [],
        graphDatasetIds: association.graphSheet.inputDataSets,
        graphPlotIds: association.sourceResolution?.inputs?.map(input => input.plotId ?? null)
          || prismSourceModel?.plotIdsFromBinaryInfo?.(association.binaryInfo,
            association.graphSheet.inputDataSets.length) || [],
        nativePlotStyles: prismStyle?.nativePlotStyles || [],
        tableType: association.tableFormat, dataFormat: built.meta?.dataFormat || '',
        sourceCellMap: built.meta?.prismSourceMap || null,
        rowTitlesDatasetId: model.rowTitleColumn?.sourceColumns?.[0]?.datasetUid || '',
        xDatasetId: model.xColumn?.sourceColumns?.[0]?.datasetUid || ''
      } : sourceOnlyBinding,
      prismGraphBinary,
      prismUnassociatedBinary: prismGraphBinary ? null : (graphInfos.length === 1
        ? prismBinarySummary(graphInfos[0])
        : graphInfos.map(info => prismBinarySummary(info))),
      prismExclusions: built.exclusions || null
    };
  }



  async function readZipJson(zip, path){
    const text = await readZipText(zip, path);
    if(!text){
      return null;
    }
    try{
      return JSON.parse(text);
    }catch(err){
      prismDebug('parseJsonError', { path, message: err?.message || String(err) });
      throw err;
    }
  }

  function notifyError(options, message, err){
    const errorObj = err instanceof Error ? err : (err ? new Error(String(err)) : new Error(message || 'table import error'));
    if(typeof options.onError === 'function'){
      options.onError(errorObj, message);
      return;
    }
    if(err){
      console.error('tableImport error', message, err);
    }else{
      console.error('tableImport error', message);
    }
    if(message && typeof global.alert === 'function'){
      const alertMsg = err ? `${message}: ${errorObj.message}` : message;
      global.alert(alertMsg);
    }
  }

  function cloneOptions(options, extra){
    const { onRows, selection, ...rest } = options || {};
    return Object.assign({}, rest, extra);
  }

  function normalizeArea(totalRows, totalCols, area){
    if(!Array.isArray(area) || area.length !== 4){
      return [0, 0, Math.max(0, totalRows - 1), Math.max(0, totalCols - 1)];
    }
    const [sr, sc, er, ec] = area;
    const startRow = Math.max(0, Math.min(totalRows - 1, typeof sr === 'number' ? sr : 0));
    const startCol = Math.max(0, Math.min(totalCols - 1, typeof sc === 'number' ? sc : 0));
    const endRow = Math.max(startRow, Math.min(totalRows - 1, typeof er === 'number' ? er : startRow));
    const endCol = Math.max(startCol, Math.min(totalCols - 1, typeof ec === 'number' ? ec : startCol));
    return [startRow, startCol, endRow, endCol];
  }

  tableImport.captureHotSnapshot = function captureHotSnapshot(hot, options = {}){
    const debugLabel = options.debugLabel || 'tableImport.snapshot';
    if(!hot){
      debugLog('snapshot.skip', { reason: 'noHot' }, debugLabel); // Debug: snapshot skipped - missing hot
      return null;
    }
    const countRows = typeof hot.countSourceRows === 'function'
      ? hot.countSourceRows()
      : (typeof hot.countRows === 'function' ? hot.countRows() : 0);
    const countCols = typeof hot.countSourceCols === 'function'
      ? hot.countSourceCols()
      : (typeof hot.countCols === 'function' ? hot.countCols() : 0);
    if(countRows === 0 || countCols === 0){
      debugLog('snapshot.skip', { reason: 'emptyTable', rows: countRows, cols: countCols }, debugLabel);
      return { kind: 'empty', rows: countRows, cols: countCols };
    }
    const limit = typeof options.maxCells === 'number'
      ? options.maxCells
      : (typeof tableImport.snapshotCellThreshold === 'number'
        ? tableImport.snapshotCellThreshold
        : DEFAULT_SNAPSHOT_CELL_THRESHOLD);
    const area = normalizeArea(countRows, countCols, options.area);
    const areaRows = area[2] >= area[0] ? (area[2] - area[0] + 1) : 0;
    const areaCols = area[3] >= area[1] ? (area[3] - area[1] + 1) : 0;
    const areaCells = areaRows * areaCols;
    if(limit && areaCells > limit){
      debugLog('snapshot.degraded', {
        rows: countRows,
        cols: countCols,
        area,
        areaRows,
        areaCols,
        areaCells,
        limit
      }, debugLabel); // Debug: snapshot downgraded due to size
      return {
        kind: 'degraded',
        rows: countRows,
        cols: countCols,
        area,
        areaCells,
        limit
      };
    }
    let data = null;
    if(typeof hot.getData === 'function'){
      const raw = hot.getData(area[0], area[1], area[2], area[3]);
      data = Array.isArray(raw) ? raw.map(row => Array.isArray(row) ? row.slice() : []) : null;
    }else if(typeof hot.getSourceData === 'function'){
      const source = hot.getSourceData();
      data = [];
      for(let r = area[0]; r <= area[2]; r += 1){
        const row = source && source[r] ? source[r] : [];
        data.push(row.slice(area[1], area[3] + 1));
      }
    }
    if(!Array.isArray(data)){
      debugLog('snapshot.skip', { reason: 'noDataAccessor', rows: countRows, cols: countCols }, debugLabel);
      return null;
    }
    debugLog('snapshot.captured', {
      rows: countRows,
      cols: countCols,
      area,
      cellsCaptured: areaCells
    }, debugLabel);
    return {
      kind: 'area',
      rows: countRows,
      cols: countCols,
      area: {
        startRow: area[0],
        startCol: area[1],
        endRow: area[2],
        endCol: area[3]
      },
      data
    };
  };

  tableImport.restoreHotSnapshot = function restoreHotSnapshot(hot, snapshot, options = {}){
    const debugLabel = options.debugLabel || 'tableImport.snapshot';
    if(!hot || !snapshot){
      debugLog('snapshot.restore.skip', { reason: 'missingHotOrSnapshot' }, debugLabel);
      return false;
    }
    if(snapshot.kind !== 'area'){
      debugLog('snapshot.restore.unavailable', { kind: snapshot.kind || 'unknown' }, debugLabel);
      return false;
    }
    const { area, data } = snapshot;
    if(!area || !Array.isArray(data)){
      debugLog('snapshot.restore.skip', { reason: 'invalidSnapshot' }, debugLabel);
      return false;
    }
    const applySnapshot = ()=>{
      if(typeof hot.populateFromArray === 'function'){
        hot.populateFromArray(
          area.startRow,
          area.startCol,
          data,
          area.endRow,
          area.endCol,
          'overwrite',
          'UndoRedo.tableImport.restoreHotSnapshot'
        );
        return true;
      }
      if(typeof hot.setDataAtCell === 'function'){
        const changeList = [];
        for(let r = 0; r < data.length; r += 1){
          const row = data[r] || [];
          for(let c = 0; c < row.length; c += 1){
            changeList.push([
              area.startRow + r,
              area.startCol + c,
              row[c]
            ]);
          }
        }
        if(changeList.length){
          hot.setDataAtCell(changeList, 'UndoRedo.tableImport.restoreHotSnapshot');
        }
        return true;
      }
      if(typeof hot.loadData === 'function'
        && area.startRow === 0
        && area.startCol === 0
        && area.endRow - area.startRow + 1 === data.length){
        hot.loadData(data, { source: 'UndoRedo.tableImport.restoreHotSnapshot' });
        return true;
      }
      return false;
    };
    let applied = false;
    if(typeof hot.batch === 'function'){
      hot.batch(()=>{
        applied = applySnapshot();
      });
    }else{
      applied = applySnapshot();
    }
    if(!applied){
      debugLog('snapshot.restore.failed', { reason: 'applyFailed' }, debugLabel);
      return false;
    }
    if(typeof options.minRows === 'number' || typeof options.minCols === 'number'){
      if(typeof hot.updateSettings === 'function'){
        const payload = {};
        if(typeof options.minRows === 'number') payload.minRows = options.minRows;
        if(typeof options.minCols === 'number') payload.minCols = options.minCols;
        hot.updateSettings(payload);
      }
    }
    if(typeof hot.render === 'function'){
      hot.render();
    }
    if(typeof options.scheduleDraw === 'function'){
      options.scheduleDraw();
    }
    debugLog('snapshot.restore.applied', { area }, debugLabel);
    return true;
  };

  function inferHotScope(hot, debugLabel){
    const root = hot?.rootElement || hot?.container || null;
    if(root && typeof root.closest === 'function'){
      const panel = root.closest('.panel');
      if(panel?.id) return panel.id;
      const svgbox = root.closest('.svgbox');
      if(svgbox?.id) return svgbox.id;
    }
    return root?.id || debugLabel;
  }

  function resolveRowAppendAction(currentRows){
    if(!(currentRows > 0)){
      return { action: 'insert_row_above', index: 0, removeIndex: 0 };
    }
    return { action: 'insert_row_below', index: currentRows - 1, removeIndex: currentRows };
  }

  function resolveColAppendAction(currentCols){
    if(!(currentCols > 0)){
      return { action: 'insert_col_start', index: 0, removeIndex: 0 };
    }
    return { action: 'insert_col_end', index: currentCols - 1, removeIndex: currentCols };
  }

  function resolveRowInsertFromMeta(meta){
    if(!meta){
      return null;
    }
    if(meta.action && typeof meta.index === 'number'){
      return { action: meta.action, index: meta.index };
    }
    const removeIndex = typeof meta.removeIndex === 'number'
      ? meta.removeIndex
      : (typeof meta.index === 'number' ? meta.index : null);
    if(removeIndex == null){
      return null;
    }
    if(removeIndex <= 0){
      return { action: 'insert_row_above', index: 0 };
    }
    return { action: 'insert_row_below', index: removeIndex - 1 };
  }

  function resolveColInsertFromMeta(meta){
    if(!meta){
      return null;
    }
    if(meta.action && typeof meta.index === 'number'){
      return { action: meta.action, index: meta.index };
    }
    const removeIndex = typeof meta.removeIndex === 'number'
      ? meta.removeIndex
      : (typeof meta.index === 'number' ? meta.index : null);
    if(removeIndex == null){
      return null;
    }
    if(removeIndex <= 0){
      return { action: 'insert_col_start', index: 0 };
    }
    return { action: 'insert_col_end', index: removeIndex - 1 };
  }

  tableImport.processRows = function processRows(rows, hot, options = {}){
    const debugLabel = options.debugLabel || 'tableImport';
    const startedAt = debugNow();
    if(!rows || !rows.length){
      debugLog('processRows.noRows', { inputRows: rows ? rows.length : 0 }, debugLabel);
      return null;
    }
    if(!hot){
      debugLog('processRows.noHot', { reason: 'missing hot instance' }, debugLabel);
      return null;
    }
    if(hot.getSummarySourceSchema?.()) throw new Error('Import into a raw table or paste into the existing summary roles.');
    const filteredRows = filterRows(rows);
    if(!filteredRows.length){
      debugLog('processRows.filteredEmpty', { inputRows: rows.length }, debugLabel);
      return null;
    }
    const rawStartRow = typeof options.startRow === 'number' ? options.startRow : 0;
    const rawStartCol = typeof options.startCol === 'number' ? options.startCol : 0;
    const startRow = rawStartRow < 0 ? 0 : rawStartRow;
    const startCol = rawStartCol < 0 ? 0 : rawStartCol;
    if(startRow !== rawStartRow || startCol !== rawStartCol){
      debugLog('processRows.startAdjusted', { rawStartRow, rawStartCol, startRow, startCol }, debugLabel); // Debug: clamp negative start positions
    }
    const incomingCols = filteredRows.reduce((max, row) => Math.max(max, row.length), 0);
    const incomingRows = filteredRows.length;
    const currentRows = typeof hot.countSourceRows === 'function'
      ? hot.countSourceRows()
      : (typeof hot.countRows === 'function' ? hot.countRows() : filteredRows.length);
    const currentCols = typeof hot.countSourceCols === 'function'
      ? hot.countSourceCols()
      : (typeof hot.countCols === 'function' ? hot.countCols() : incomingCols);
    const hotSettings = typeof hot.getSettings === 'function' ? hot.getSettings() : {};
    const previousMinRows = typeof hotSettings?.minRows === 'number' ? hotSettings.minRows : currentRows;
    const previousMinCols = typeof hotSettings?.minCols === 'number' ? hotSettings.minCols : currentCols;
    const minRows = options.minRows != null ? options.minRows : previousMinRows;
    const minCols = options.minCols != null ? options.minCols : previousMinCols;
    const fullReplace = startRow === 0
      && startCol === 0
      && !options.selection
      && options.preserveExisting !== true
      && (!options.onRows || options.onRows === tableImport.processRows);
    const allowShrink = options.allowShrink === true && fullReplace;
    const baseTargetRows = startRow + incomingRows;
    const baseTargetCols = startCol + incomingCols;
    const targetRows = allowShrink
      ? Math.max(minRows, baseTargetRows)
      : Math.max(minRows, currentRows, baseTargetRows);
    const targetCols = allowShrink
      ? Math.max(minCols, baseTargetCols)
      : Math.max(minCols, currentCols, baseTargetCols);
    const stats = {
      rowCount: incomingRows,
      colCount: incomingCols,
      startRow,
      startCol,
      targetRows,
      targetCols,
      delimiter: options.delimiter || null
    };
    debugLog('processRows.entry', stats, debugLabel);
    if(typeof options.onBeforeProcess === 'function'){
      options.onBeforeProcess(stats);
    }
    const resultMeta = {
      changes: [],
      insertedRows: null,
      insertedCols: null,
      previousMinRows,
      previousMinCols,
      nextMinRows: targetRows,
      nextMinCols: targetCols,
      fullReplace
    };
    let data;
    if(fullReplace){
      debugLog('processRows.fullReplace', { targetRows, targetCols, incomingRows }, debugLabel); // Debug: full replace branch
      data = new Array(targetRows);
      const padRow = (row)=>{
        const next = new Array(targetCols);
        const limit = Math.min(row.length, targetCols);
        for(let i = 0; i < limit; i++){
          next[i] = row[i];
        }
        for(let i = limit; i < targetCols; i++){
          next[i] = '';
        }
        return next;
      };
      for(let r = 0; r < incomingRows; r++){
        data[r] = padRow(filteredRows[r]);
      }
      for(let r = incomingRows; r < targetRows; r++){
        data[r] = new Array(targetCols).fill('');
      }
      debugLog('processRows.fullReplace.dataBuilt', {
        incomingRows,
        targetRows,
        targetCols,
        elapsedMs: debugElapsed(startedAt)
      }, debugLabel);
    }else{
      const extraRows = targetRows > currentRows ? targetRows - currentRows : 0;
      const extraCols = targetCols > currentCols ? targetCols - currentCols : 0;
      const hasAlter = typeof hot.alter === 'function';
      const batched = typeof hot.batch === 'function';
      const applyChanges = (changes, source)=>{
        if(!changes.length){
          return;
        }
        if(typeof hot.setDataAtCell === 'function'){
          hot.setDataAtCell(changes, source);
        }else if(typeof hot.populateFromArray === 'function'){
          const minRow = changes.reduce((min, entry)=>Math.min(min, entry[0]), Number.POSITIVE_INFINITY);
          const minCol = changes.reduce((min, entry)=>Math.min(min, entry[1]), Number.POSITIVE_INFINITY);
          const maxRow = changes.reduce((max, entry)=>Math.max(max, entry[0]), Number.NEGATIVE_INFINITY);
          const maxCol = changes.reduce((max, entry)=>Math.max(max, entry[1]), Number.NEGATIVE_INFINITY);
          const blockRows = maxRow - minRow + 1;
          const blockCols = maxCol - minCol + 1;
          const block = Array.from({ length: blockRows }, () => Array(blockCols).fill(''));
          changes.forEach(([rowIdx, colIdx, value]) => {
            const r = rowIdx - minRow;
            const c = colIdx - minCol;
            block[r][c] = value;
          });
          hot.populateFromArray(minRow, minCol, block, maxRow, maxCol, 'overwrite', source);
        }
      };
      const performUpdates = ()=>{
        if(hasAlter){
          if(extraRows > 0){
            const rowAction = resolveRowAppendAction(currentRows);
            debugLog('processRows.extendRows', { action: rowAction.action, index: rowAction.index, amount: extraRows }, debugLabel);
            hot.alter(rowAction.action, rowAction.index, extraRows, 'tableImport.processRows');
            resultMeta.insertedRows = {
              action: rowAction.action,
              index: rowAction.index,
              amount: extraRows,
              removeIndex: rowAction.removeIndex
            };
          }
          if(extraCols > 0){
            const colAction = resolveColAppendAction(currentCols);
            debugLog('processRows.extendCols', { action: colAction.action, index: colAction.index, amount: extraCols }, debugLabel);
            hot.alter(colAction.action, colAction.index, extraCols, 'tableImport.processRows');
            resultMeta.insertedCols = {
              action: colAction.action,
              index: colAction.index,
              amount: extraCols,
              removeIndex: colAction.removeIndex
            };
          }
        }
        const changeList = [];
        for(let r = 0; r < incomingRows; r++){
          const row = filteredRows[r];
          for(let c = 0; c < row.length; c++){
            const destRow = startRow + r;
            const destCol = startCol + c;
            if(destRow < 0 || destCol < 0){
              continue;
            }
            const incomingValue = row[c];
            const currentValue = typeof hot.getDataAtCell === 'function' ? hot.getDataAtCell(destRow, destCol) : null;
            const normalizedCurrent = currentValue != null ? currentValue : '';
            const normalizedIncoming = incomingValue != null ? incomingValue : '';
            if(options.preserveExisting === true && normalizedCurrent !== ''){
              continue;
            }
            if(normalizedCurrent === normalizedIncoming){
              continue;
            }
            resultMeta.changes.push({
              row: destRow,
              col: destCol,
              oldValue: normalizedCurrent,
              newValue: normalizedIncoming
            });
            changeList.push([destRow, destCol, normalizedIncoming]);
          }
        }
        applyChanges(changeList, 'tableImport.processRows');
      };
      if(batched){
        hot.batch(()=>{
          performUpdates();
        });
      }else{
        performUpdates();
      }
      if(typeof hot.render === 'function'){
        hot.render();
      }
    }
    // Full user imports are one owner-scoped data/history transaction.
    // An in-progress AG Grid clipboard paste instead uses updateSettings as
    // its intermediate projection; the paste owner publishes on completion.
    const transactionalReplace = fullReplace && typeof hot.loadData === 'function'
      && (options.recordUndo !== false || typeof hot.updateSettings !== 'function');
    if(transactionalReplace){
      // Source geometry is the imported matrix, not AG Grid's spare capacity.
      const linked = global.Main?.session?.isLinkedTableSource?.(hot);
      const loaded = hot.loadData(linked ? filteredRows : data, {
        source: 'tableImport.processRows',
        structureOperation: 'replace',
        recordUndo: options.recordUndo !== false,
        forceRowCount: targetRows,
        forceColCount: targetCols,
        suppressSchedule: typeof options.scheduleDraw === 'function'
      });
      if(loaded === false) return null;
    }else if(typeof hot.updateSettings === 'function'){
      debugLog('processRows.modelUpdate.start', {
        fullReplace,
        targetRows,
        targetCols,
        elapsedMs: debugElapsed(startedAt)
      }, debugLabel);
      if(fullReplace){
        hot.updateSettings({
          data,
          minRows: targetRows,
          minCols: targetCols,
          trimData: allowShrink,
          suppressSchedule: typeof options.scheduleDraw === 'function'
        });
      }else{
        hot.updateSettings({ minRows: targetRows, minCols: targetCols });
      }
      debugLog('processRows.modelUpdate.end', {
        fullReplace,
        targetRows,
        targetCols,
        elapsedMs: debugElapsed(startedAt)
      }, debugLabel);
    }
    if(typeof options.scheduleDraw === 'function'){
      options.scheduleDraw();
    }
    const result = Object.assign({ rows: targetRows, cols: targetCols }, stats, resultMeta);
    if(typeof options.onProcessed === 'function'){
      options.onProcessed(result);
    }
    try{
      if(startRow === 0 && Shared?.hot?.refreshHeaderWidths){
        const headerRow = filteredRows[0] || null;
        Shared.hot.refreshHeaderWidths(hot, { reason: 'tableImport', headerRow });
      }
    }catch(err){
      debugLog('processRows.headerWidthRefreshError', { error: err?.message || String(err) }, debugLabel);
    }
    debugLog('processRows.complete', {
      ...result,
      elapsedMs: debugElapsed(startedAt)
    }, debugLabel);
    return result;
  };

  // An immutable File is the unit of Prism project parsing. Inspection and
  // sibling graph imports share the expensive native directory/analysis scan,
  // while each tab still constructs and owns its own editable projection.
  // Weak keys release an imported project when its File is no longer retained.
  const prismProjectCache = new WeakMap();
  const clonePrismProjection = value => {
    if(value == null) return value;
    return typeof global.structuredClone === 'function'
      ? global.structuredClone(value)
      : JSON.parse(JSON.stringify(value));
  };
  async function readPrismProject(file){
    const cacheable = typeof global.Blob === 'function' && file instanceof global.Blob;
    if(cacheable && prismProjectCache.has(file)) return prismProjectCache.get(file);
    const decode = (async () => {
      const buffer = await readFileAsArrayBuffer(file);
      const JSZip = await ensureZip();
      prismDebug('zip.load', { name: file.name, size: file.size });
      const zip = await JSZip.loadAsync(buffer);
      const projectJson = new Map();
      const projectText = new Map();
      const readProjectJson = path => {
        if(!projectJson.has(path)) projectJson.set(path, readZipJson(zip, path));
        return projectJson.get(path);
      };
      const readProjectText = path => {
        if(!projectText.has(path)) projectText.set(path, readZipText(zip, path));
        return projectText.get(path);
      };
      const document = await readProjectJson('document.json');
      const prismProjectNotes = await projectNotes.readArchive(zip);
      if(!document){
        throw new Error('Prism document.json not found');
      }
      const nativeSheetTitle = (sheet, id) => prismSourceModel.sheetTitle(document, sheet, id);
      const dataSheetIds = prismSourceModel.declaredSheetIds(document, 'data');
      const graphSheetIds = prismSourceModel.declaredSheetIds(document, 'graphs');
      prismSourceModel.declaredSheetIds(document, 'analyses');
      const prismDocumentProfile = {
        formatVersion: String(document.formatVersion || ''),
        prismVersion: String(document.modifiedBy?.version || document.createdBy?.version || ''),
        prismPlatform: String(document.modifiedBy?.platform || document.createdBy?.platform || '')
      };
      const dataSheetsById = new Map(await Promise.all(dataSheetIds.map(async id => [
        id, await readProjectJson(`data/sheets/${id}/sheet.json`)
      ])));
      const datasetInfoCache = new Map();
      const readDataSetInfo = uid => {
        if(!uid) return Promise.resolve(null);
        if(!datasetInfoCache.has(uid)){
          datasetInfoCache.set(uid, readProjectJson(`data/sets/${uid}.json`));
        }
        return datasetInfoCache.get(uid);
      };
      const datasetTitleCache = new Map();
      const readDataSetTitle = async uid => {
        if(!uid){ return ''; }
        if(!datasetTitleCache.has(uid)){
          datasetTitleCache.set(uid, (async () => {
            const setInfo = await readDataSetInfo(uid);
            const rawTitle = setInfo?.title;
            const title = normalizePrismString(extractPrismText(rawTitle));
            prismDebug('dataset.title', { uid, rawType: typeof rawTitle, title });
            return title;
          })());
        }
        return datasetTitleCache.get(uid);
      };
      const graphSheets = await Promise.all(graphSheetIds.map(async id => {
        const graph = { ...(await readProjectJson(`graphs/${id}/sheet.json`) || {}), id };
        const graphDataSetIds = Array.isArray(graph.inputDataSets) ? graph.inputDataSets : [];
        graph.inputDataSetTitles = await Promise.all(graphDataSetIds.map(readDataSetTitle));
        return graph;
      }));
      const allSourceDataSetIds = new Set(Array.from(dataSheetsById.values()).flatMap(sheet =>
        Array.isArray(sheet?.table?.dataSets) ? sheet.table.dataSets : []));
      const tableTitleSummaries = dataSheetIds.map((id, index) => {
        const candidate = dataSheetsById.get(id);
        return {
          id,
          title: normalizePrismString(nativeSheetTitle(candidate, id))
        };
      });
      const graphBinaryCache = new Map();
      let binaryFontDirectory;
      const readBinaryFontDirectory = () => {
        if(!binaryFontDirectory){
          binaryFontDirectory = (async () => {
            const buffer = await readZipBuffer(zip, 'misc/used_fonts.bin');
            if(!buffer){ return []; }
            try{
              return prismBinary?.parseFontTable(buffer)?.fonts || [];
            }catch(error){
              prismDebug('fontTable.invalidOrUnsupported', { message: error?.message || String(error) });
              return [];
            }
          })();
        }
        return binaryFontDirectory;
      };
      // Native archives keep analysis output tables outside sheets.data.
      // Rebuild the same dataset directory embedded in PZFX templates, so
      // both transports resolve plots and derived views identically.
      let binaryTableDirectory;
      const readBinaryTableDirectory = () => {
        if(!binaryTableDirectory){
          binaryTableDirectory = Promise.all(Object.keys(zip.files)
            .filter(name => /^data\/sheets\/[^/]+\/sheet\.json$/.test(name))
            .map(async name => {
              const source = await readProjectJson(name);
              const sets = await Promise.all((source?.table?.dataSets || []).map(readDataSetInfo));
              return { id: source?.uid || '', name: normalizePrismString(source?.title),
                dataSets: sets.map(set => set?.fenID).filter(Number.isInteger) };
            }));
        }
        return binaryTableDirectory;
      };
      const readPrismArchiveGraphBinary = graphSheet => {
        const graphId = graphSheet?.id;
        if(!graphId){
          return Promise.resolve(null);
        }
        if(!graphBinaryCache.has(graphId)){
          graphBinaryCache.set(graphId, (async () => {
            const buffer = await readZipBuffer(zip, `graphs/${graphId}/data.bin`);
            if(!buffer){
              return null;
            }
            const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
            const [tables, fonts] = await Promise.all([
              readBinaryTableDirectory(), readBinaryFontDirectory()
            ]);
            const info = await inspectPrismGraphBinary(bytes, tables, fonts);
            const paint = document.formatVersion === '1-2-0'
              ? prismCapabilities.projectCalibratedXYTickPaint(info?.calibratedXYTickPaintProfile) : null;
            return { bytes, info: paint ? { ...info, calibratedXYTickPaint: paint } : info };
          })());
        }
        return graphBinaryCache.get(graphId);
      };
      const prismSourceIndex = prismSourceModel?.buildModernIndex
        ? await prismSourceModel.buildModernIndex({
          sourceHash: String(document.sourceHash || ''), document,
          dataSheets: dataSheetsById,
          graphs: graphSheets,
          datasetInfo: datasetInfoCache,
          additionalDataSheetIds: Object.keys(zip.files)
            .filter(name => /^data\/sheets\/[^/]+\/sheet\.json$/.test(name))
            .map(name => name.split('/')[2]),
          readJson: path => readProjectJson(path),
          readBinaryInfo: async graph => (await readPrismArchiveGraphBinary(graph))?.info || null
        }) : null;
      // One immutable, graph-UID-indexed inventory of every native graph,
      // including retained analysis-derived and unsupported views.  This
      // combines the existing binary decoder with native source ownership;
      // it contains no source cells or cached Prism statistical values.
      for(const [index, graph] of graphSheets.entries()){
        const resolved = prismSourceIndex?.graphsByUidOrLocator?.get(graph.id);
        if(!resolved?.binaryInputsRecovered) continue;
        const inputDataSets = resolved.inputRefs.map(ref => ref.uid);
        graphSheets[index] = { ...graph, inputDataSets,
          inputDataSetTitles: await Promise.all(inputDataSets.map(readDataSetTitle)) };
      }
      const prismNativeGraphInventory = graphSheets.map(graph => {
        const record = prismSourceIndex?.graphsByUidOrLocator?.get(String(graph.id));
        const lineage = prismSourceModel?.resolveGraphLineage?.(prismSourceIndex, graph.id);
        const plotOccurrences = prismSourceModel?.resolveGraphPlotOccurrences?.(prismSourceIndex, graph.id);
        return {
          graphId: String(graph.id), title: normalizePrismString(nativeSheetTitle(graph, graph.id)),
          sourceStatus: lineage?.status || 'unresolved',
          sourceTableOwners: lineage?.sourceTableOwners?.slice() || [],
          analysisUids: lineage?.analysisUids?.slice() || [],
          inputDatasetUids: record?.variableBinding
            ? [...new Set(record.variableBinding.references.map(ref => ref.uid))]
            : record?.inputRefs?.map(ref => ref.uid) || [],
          ...(record?.variableBinding ? { variableBinding: record.variableBinding } : {}),
          inputRoles: lineage?.inputs?.map(input => input.kind) || [],
          plotCount: Array.isArray(plotOccurrences?.occurrences) ? plotOccurrences.occurrences.length : null,
          plotIds: plotOccurrences?.occurrences?.map(item => item.plotObjectId) || [],
          plotBindingStatus: plotOccurrences?.status || 'unavailable',
          // Each plot is tied to its dataset through BOTH the native vector
          // input position and the independently serialized fenID.
          plots: plotOccurrences?.occurrences?.map(item => ({
            plotObjectId: item.plotObjectId, datasetUid: item.datasetUid,
            sourceRole: item.sourceRole, status: item.status,
            presentation: item.presentation,
            nativeDataSetId: item.nativeDataSetId,
            upstreamNativeAnalyses: item.upstreamNativeAnalyses
          })) || [],
          nativeFamily: record?.variableBinding ? 'multivariable' : (record?.binaryInfo?.graphFamilyEvidence?.family || 'unknown'),
          sourceDataShape: lineage?.sourceTableOwners?.length === 1
            ? prismSourceModel?.describeTableDataFormat?.(
              prismSourceIndex?.tablesByUid?.get(lineage.sourceTableOwners[0])?.raw?.dataFormat) || null
            : null,
          // A source UUID trace is not proof the dependent analysis can be
          // translated, recomputed, rendered or written natively.
          analysisResultsMode: 'native-reference-only'
        };
      });
      const prismAnalysisDefinitions = prismAnalyses
        ? await prismAnalyses.discover({
          document, sourceSheets: dataSheetsById, index: prismSourceIndex,
          readJson: path => readProjectJson(path),
          readText: path => readProjectText(path)
        }) : [];
      // A native analysis-derived graph can have multiple plot inputs: the
      // recomputed observation series and separate Prism-generated fit
      // curves. Recognize only plots whose recipe and UUID lineage are
      // independently verifiable. No saved analysis value is loaded.
      const prismTransformGraphs = new Map(graphSheets.map(graph => [graph.id,
        prismAnalyses?.planNativeXTransformGraph?.(prismSourceIndex, graph.id) || null
      ]).filter(([, plan]) => !!plan));
      const prismDecayGraphs = new Map(graphSheets.map(graph => [graph.id,
        prismAnalyses?.planNativeOnePhaseDecayGraph?.(prismSourceIndex, graph.id) || null
      ]).filter(([, plan]) => !!plan));
      const prismRawDoseResponseGraphs = new Map(graphSheets.map(graph => [graph.id,
        prismAnalyses?.planNativeRawDoseResponseGraph?.(prismSourceIndex, graph.id) || null
      ]).filter(([, plan]) => !!plan));
      const prismFrequencyGraphs = new Map();
      for(const graph of graphSheets){
        const plan = prismAnalyses?.planNativeFrequencyGraph?.(prismSourceIndex, graph.id);
        if(!plan) continue;
        // An invalidated result cannot certify the graph's last automatic
        // range. Never read calculated values from the native cache.
        const hasResults = !!zip.file('analyses/' + plan.analysisId + '/results.json');
        prismFrequencyGraphs.set(graph.id, { ...plan, hasResults });
      }
      const prismCorrelationHeatmaps = prismDerivedHeatmap
        ? await prismDerivedHeatmap.discover({
          document, graphs: graphSheets, sourceSheets: dataSheetsById, index: prismSourceIndex,
          readJson: path => readProjectJson(path),
          titleForSet: readDataSetTitle
        }) : [];
      return {
        buffer, document, prismProjectNotes, dataSheetIds, prismDocumentProfile,
        graphSheetIds, dataSheetsById, readDataSetInfo, readDataSetTitle,
        graphSheets, allSourceDataSetIds, tableTitleSummaries,
        readPrismArchiveGraphBinary, prismSourceIndex, prismNativeGraphInventory,
        prismAnalysisDefinitions, prismTransformGraphs, prismDecayGraphs, prismRawDoseResponseGraphs,
        prismFrequencyGraphs, prismCorrelationHeatmaps, readProjectText
      };
    })();
    if(cacheable) prismProjectCache.set(file, decode);
    try { return await decode; }
    catch(error){
      if(cacheable && prismProjectCache.get(file) === decode) prismProjectCache.delete(file);
      throw error;
    }
  }

  const openFileCore = async function openFileCore(inputEl, options = {}, startProgress){
    const debugLabel = options.debugLabel || inputEl?.id || 'tableImport';
    debugLog('openFile.entry', { inputId: inputEl?.id || null }, debugLabel);
    const file = inputEl?.files && inputEl.files[0];
    if(!file){
      debugLog('openFile.noFile', {}, debugLabel);
      return null;
    }
    options = Object.assign({
      delimiter: readDatasetOption(inputEl, 'importDelimiter', ''),
      sheetName: readDatasetOption(inputEl, 'sheetName', ''),
      sourceStartRow: readDatasetOption(inputEl, 'sourceStartRow', 1),
      sourceStartColumn: readDatasetOption(inputEl, 'sourceStartColumn', 1),
      firstRowIsTitles: readBooleanOption(inputEl?.dataset?.firstRowIsTitles, true),
      trimCells: readBooleanOption(inputEl?.dataset?.trimCells, false),
      transposeData: readBooleanOption(inputEl?.dataset?.transposeData, false)
    }, options);
    const ext = getFileExtension(file);
    debugLog('openFile.fileSelected', { name: file.name, size: file.size, ext }, debugLabel);
    const dispatchKind = tableImport.getDispatchKind(ext);
    const traceEnabled = prismImportTraceEnabled || options.prismImportTrace === true;
    const traceId = traceEnabled ? `prism-${Date.now()}-${++prismTraceSequence}` : '';
    const tracePrism = (event, detail = {}) => {
      if(traceEnabled){
        const record = { traceId, event, file: file.name, ...detail };
        try{ prismImportTraceSink?.(record); }catch(error){
          console.debug?.('[Graphitix Prism import trace sink]', error?.message || String(error));
        }
        console.info('[Graphitix Prism import trace]', record);
      }
    };
    if(traceEnabled && (dispatchKind === 'prism' || dispatchKind === 'pzfx')){
      tracePrism('started', { format: dispatchKind, requestedTableId: options.prismTableId || '' });
    }
    const needsImportOptions = dispatchKind === 'tabular-text' || dispatchKind === 'spreadsheet';
    const expectedOwnerTabId = needsImportOptions ? options.importOwnerTabId : null;
    const ownerTabs = () => global.Main?.session?.workspaceState?.tabs;
    const expectedOwner = expectedOwnerTabId
      ? ownerTabs()?.find(tab => String(tab.id) === expectedOwnerTabId) : null;
    const isExpectedOwnerCurrent = () => !expectedOwnerTabId || (
      !!expectedOwner && ownerTabs()?.includes(expectedOwner)
      && Shared.hot?.resolveTableTabId?.({ hotInstance: options.hot, allowMissingOwner: true }) === expectedOwnerTabId
    );
    if(needsImportOptions && options.hot?.__hotInstanceId && ownerTabs() && !expectedOwnerTabId){
      notifyError(options, 'Cannot import into a table without a workspace owner.');
      return null;
    }
    let importTransaction = null;
    let importCompletionAccepted = false;
    const beginImportTransaction = () => {
      if(importTransaction || typeof Shared?.hot?.beginOwnerProjectionTransaction !== 'function'){
        return importTransaction;
      }
      importTransaction = Shared.hot.beginOwnerProjectionTransaction({
        hotInstance: options.hot,
        ...(needsImportOptions ? { tabId: expectedOwnerTabId, deferDraw: false } : {}),
        reason: 'table-import'
      });
      if(importTransaction?.tabId){
        options.importOwnerTabId = importTransaction.tabId;
      }
      return importTransaction;
    };
    const cancelImportTransaction = () => {
      if(importTransaction){
        Shared.hot?.endOwnerProjectionTransaction?.(importTransaction);
        importTransaction = null;
      }
    };
    const isImportTransactionCurrent = transaction => isExpectedOwnerCurrent()
      && Shared.hot?.isOwnerProjectionTransactionCurrent?.(transaction) === true;
    // Claim the import at invocation, including the asynchronous options
    // dialog. Reading and choosing options must not defer ordinary draws.
    if(needsImportOptions){
      const transaction = beginImportTransaction();
      if(expectedOwnerTabId && !transaction){ return null; }
    }
    const importOptionsConfirmed = options.importOptionsConfirmed === true
      || inputEl?.dataset?.importOptionsConfirmed === 'true';
    try{
      if(needsImportOptions && !importOptionsConfirmed && importOptionsPrompt){
        const selectedOptions = await importOptionsPrompt(file, { inputEl, options, dispatchKind });
        if(!selectedOptions){
          cancelImportTransaction();
          debugLog('openFile.cancelled', { name: file.name, ext }, debugLabel);
          return null;
        }
        options = Object.assign({}, options, selectedOptions);
      }
    }catch(error){
      cancelImportTransaction();
      throw error;
    }
    if(!isExpectedOwnerCurrent() || (importTransaction && !isImportTransactionCurrent(importTransaction))){
      cancelImportTransaction();
      return null;
    }
    if(dispatchKind && options.inspectPrismOnly !== true){
      startProgress();
    }
    const defaultStartRow = options.startRow ?? 0;
    const defaultStartCol = options.startCol ?? 0;
    const allowShrink = options.allowShrink !== false;
    const prepareTabularRows = rows => prepareImportedRows(rows, inputEl, options);
    const applyRows = async (rows, meta = {}) => {
      const transaction = beginImportTransaction();
      const ownerActive = !transaction || Shared.hot?.isOwnerProjectionTransactionOwnerActive?.(transaction) === true;
      const deferredOptions = cloneOptions(options, Object.assign({
        startRow: defaultStartRow,
        startCol: defaultStartCol,
        allowShrink,
        scheduleDraw: transaction && typeof options.scheduleDraw === 'function' ? () => {} : options.scheduleDraw,
        onProcessed: ownerActive ? options.onProcessed : undefined
      }, meta));
      const handler = typeof options.onRows === 'function'
        ? options.onRows
        : (parsedRows, metaInfo) => tableImport.processRows(parsedRows, options.hot, cloneOptions(deferredOptions, metaInfo));
      const runMutation = Shared.hot?.runOwnerProjectionMutation;
      return typeof runMutation === 'function'
        ? runMutation(transaction, () => handler(rows, meta))
        : handler(rows, meta);
    };
    const finalizeImport = async result => {
      const transaction = importTransaction;
      if(result){
        result.prismImportAccepted = false;
        // Snapshot the decoded original before ANY component import callback.
        // Native writer provenance must never inherit later editor mutations.
        if(result.prismStyle && typeof result.prismStyle === 'object'){
          result.prismOriginalStyle = JSON.parse(JSON.stringify(result.prismStyle));
        }
      }
      if(result && transaction?.tabId){
        result.prismImportOwnerTabId = transaction.tabId;
      }
      if(result && options.importOwnerTabId){
        result.prismImportOwnerTabId = String(options.importOwnerTabId);
      }
      if(!transaction){
        importCompletionAccepted = true;
        if(result){ result.prismImportAccepted = true; }
        if(result?.prismStyle || result?.prismGraphAssociation){
          tracePrism('application', {
            tableId: result.prismTableId || '',
            tableTitle: result.prismTableTitle || '',
            component: options.componentKey || result.prismMeta?.component || '',
            association: result.prismGraphAssociation || null,
            status: 'not-applied',
            reason: 'owner-projection-transaction-unavailable',
            decodedGroups: prismStyleGroups(result.prismStyle),
            handlerAcceptedGroups: [],
            handlerAcceptedParameters: null,
            fieldFidelity: buildPrismFieldFidelity(result.prismStyle, {
              applicationStatus: 'not-applied', applicationReason: 'owner-projection-transaction-unavailable'
            }),
            ownerPersisted: false,
            ownerActive: null
          });
        }
        return result;
      }
      if(!isImportTransactionCurrent(transaction)){
        cancelImportTransaction();
        tracePrism('application', {
          tableId: result?.prismTableId || '',
          tableTitle: result?.prismTableTitle || '',
          component: options.componentKey || result?.prismMeta?.component || '',
          association: result?.prismGraphAssociation || null,
          status: 'not-applied',
          reason: 'owner-projection-transaction-stale',
          decodedGroups: prismStyleGroups(result?.prismStyle),
          handlerAcceptedGroups: [],
          handlerAcceptedParameters: null,
          fieldFidelity: buildPrismFieldFidelity(result?.prismStyle, {
            applicationStatus: 'not-applied', applicationReason: 'owner-projection-transaction-stale'
          }),
          ownerPersisted: false,
          ownerActive: null
        });
        return result;
      }
      if(!result){
        const ownerActive = Shared.hot?.isOwnerProjectionTransactionOwnerActive?.(transaction) === true;
        Shared.hot?.endOwnerProjectionTransaction?.(transaction, {
          projected: false,
          finalProjectionRequests: 0
        });
        importTransaction = null;
        importCompletionAccepted = true;
        if(!ownerActive && typeof options.onOwnerInactive === 'function'){
          options.onOwnerInactive(null, { tabId: transaction.tabId, source: 'table-import' });
        }
        return result;
      }
      if(Shared.hot?.isOwnerProjectionTransactionOwnerActive?.(transaction) === true
        && typeof options.onBeforeCompleted === 'function'){
        const runMutation = Shared.hot?.runOwnerProjectionMutation;
        const invokeBeforeCompleted = () => options.onBeforeCompleted(result, {
          tabId: transaction.tabId,
          source: 'table-import',
          ownerProjectionTransaction: transaction
        });
        await (typeof runMutation === 'function'
          ? runMutation(transaction, invokeBeforeCompleted)
          : invokeBeforeCompleted());
      }
      if(!isImportTransactionCurrent(transaction)){
        cancelImportTransaction();
        return result;
      }
      if(result?.prismExclusions && options.hot && typeof Shared.hot?.applyExclusions === 'function'){
        Shared.hot.applyExclusions(options.hot, result.prismExclusions, {
          silent: true,
          source: 'prism-import'
        });
      }
      const matrix = typeof options.hot?.getData === 'function' ? options.hot.getData() : null;
      if(Array.isArray(matrix)){
        if(result.prismSourceTable){
          global.Main?.session?.preparePrismSourceImport?.(transaction.tabId);
        }
        Shared.hot?.syncOwnerTabPayloadFullData?.(matrix, 'table-import', {
          hotInstance: options.hot,
          source: 'table-import',
          ownerProjectionTransaction: transaction
        });
      }
      await Shared.hot?.awaitOwnerProjectionPaint?.(transaction);
      if(!isImportTransactionCurrent(transaction)){
        cancelImportTransaction();
        return result;
      }
      const ownerActive = Shared.hot.isOwnerProjectionTransactionOwnerActive?.(transaction) === true;
      const meta = { tabId: transaction.tabId, ownerActive, source: 'table-import',
        prismMeta: result.prismMeta || null };
      const mutate = callback => Shared.hot.runOwnerProjectionMutation
        ? Shared.hot.runOwnerProjectionMutation(transaction, callback) : callback();
      // Translate the graph once for its owner. The inactive callback handles
      // table metadata and cleanup, using the same style receipt.
      const pendingStyle = result.prismStyle && typeof options.onPrismStyle === 'function'
        ? mutate(() => options.onPrismStyle(result.prismStyle, meta)) : null;
      const styleReceipt = await pendingStyle;
      if(!isImportTransactionCurrent(transaction)){
        cancelImportTransaction();
        return result;
      }
      const pendingInactive = !ownerActive && typeof options.onOwnerInactive === 'function'
        ? mutate(() => options.onOwnerInactive(result, meta)) : null;
      const inactiveReceipt = await pendingInactive;
      if(!isImportTransactionCurrent(transaction)){
        cancelImportTransaction();
        return result;
      }
      const applicationReceipt = styleReceipt == null ? inactiveReceipt : styleReceipt;
      if(styleReceipt?.ownerTabId != null
        && String(styleReceipt.ownerTabId) !== String(transaction.tabId)){
        throw new Error('Prism style receipt does not belong to the importing tab.');
      }
      const payloadPatch = mergePrismOwnerPayloadPatches(
        styleReceipt?.payloadPatch, inactiveReceipt?.payloadPatch
      );
      let prismApplicationStatus = result?.prismStyle ? 'not-applied' : 'no-style';
      let prismApplicationReason = '';
      let prismStylePersisted = false;
      let fieldFidelity = [];
      if(result.prismStyle && applicationReceipt != null && traceEnabled){
        fieldFidelity = buildPrismFieldFidelity(result.prismStyle, {
          receipt: applicationReceipt,
          targetOwnerTabId: transaction.tabId,
          nativeGraphId: result.prismGraphAssociation?.graphSheetId || result.prismGraphAssociation?.graphId || '',
          applicationStatus: applicationReceipt === false ? 'rejected' : 'unverified',
          applicationReason: applicationReceipt === false
            ? 'component-style-handler-rejected' : 'legacy-handler-receipt-without-fields'
        });
        const appliedFields = fieldFidelity.filter(field => field.status === 'applied');
        prismApplicationStatus = applicationReceipt === false
          ? 'rejected' : (appliedFields.length ? 'accepted' : 'unverified');
        if(applicationReceipt === false){
          prismApplicationReason = 'component-style-handler-rejected';
        }
      }else if(result?.prismStyle){
        prismApplicationReason = 'component-style-handler-unavailable';
      }
      if(result.prismStyle && applicationReceipt === false){
        throw new Error('The importing component rejected the native graph style projection.');
      }
      const publish = Shared.hot.isOwnerProjectionTransactionOwnerActive?.(transaction) === true;
      if(options.componentKey && (payloadPatch || (publish && styleReceipt?.ownerTabId))){
        prismStylePersisted = Shared.componentLifecycle?.persistOwnedUserState?.(options.componentKey, {
          tabId: transaction.tabId
        }, {
          tabId: transaction.tabId,
          reason: `${options.componentKey}-table-import-owner-write-through`,
          origin: 'import',
          payloadPatch
        });
        prismApplicationStatus = prismStylePersisted
          ? (publish
            ? (fieldFidelity.some(field => field.status === 'applied') ? 'accepted' : 'persisted-unverified')
            : 'persisted-for-inactive-owner')
          : 'owner-write-through-failed';
        if(!prismStylePersisted){
          throw new Error('Prism graph style could not be committed to its Graphitix owner.');
        }
      }
      Shared.hot.endOwnerProjectionTransaction(transaction, {
        accepted: true, projected: publish,
        finalProjectionRequests: publish && typeof options.scheduleDraw === 'function' ? 1 : 0
      });
      importTransaction = null;
      importCompletionAccepted = true;
      result.prismImportAccepted = true;
      if(publish && typeof options.scheduleDraw === 'function'){
        options.scheduleDraw({ tabId: transaction.tabId, reason: 'import-load',
          source: 'table-import', importTransactionFinal: true });
      }
      if(publish && typeof options.onCompleted === 'function'){
        options.onCompleted(result, meta);
      }
      if(result?.prismGraphAssociation || result?.prismStyle){
        tracePrism('application', {
          tableId: result.prismTableId || '',
          tableTitle: result.prismTableTitle || '',
          component: options.componentKey || result.prismMeta?.component || '',
          association: result.prismGraphAssociation || null,
          status: prismApplicationStatus,
          reason: prismApplicationReason,
          decodedGroups: prismStyleGroups(result.prismStyle),
          handlerAcceptedGroups: [...new Set(fieldFidelity.filter(field => field.status === 'applied')
            .map(field => prismFidelityGroupForPath(field.nativePath)).filter(Boolean))],
          handlerAcceptedParameters: fieldFidelity.some(field => field.status === 'applied')
            ? fieldFidelity.filter(field => field.status === 'applied') : null,
          fieldFidelity,
          targetOwnerTabId: transaction.tabId,
          ownerPersisted: prismStylePersisted,
          ownerActive: publish
        });
      }
      return result;
    };
    if(dispatchKind === 'pzfx'){
      try{
        const buffer = await readFileAsArrayBuffer(file);
        prismDebug('pzfx.load', { name: file.name, size: file.size });
        const parsed = await parsePzfxInput(buffer, options.prismTableId || '', options);
        tracePrism('decoded', {
          format: 'pzfx',
          tableId: parsed.prismTableId || '',
          tableTitle: parsed.tableTitle || '',
          component: parsed.prismMeta?.component || '',
          graphType: parsed.prismMeta?.graphType || '',
          association: parsed.prismGraphAssociation || null,
          decodedGroups: prismStyleGroups(parsed.prismStyle),
          parameters: summarizePrismStyle(parsed.prismStyle)
        });
        if(options.inspectPrismOnly === true){
          return {
            prismMeta: parsed.prismMeta || null,
            prismProjectNotes: parsed.prismProjectNotes || [],
            prismTableId: parsed.prismTableId || '',
            prismTableTitle: parsed.tableTitle || '',
            prismTables: parsed.prismTables || [],
            prismTableCount: Array.isArray(parsed.prismTables) ? parsed.prismTables.length : 0,
            prismGraphId: parsed.prismGraphId || '',
            prismImportViews: parsed.prismImportViews || [],
            prismNativeTableViews: parsed.prismNativeTableViews || [],
            prismNativeGraphInventory: parsed.prismNativeGraphInventory || [],
            prismStyle: parsed.prismStyle || null,
            prismAnalyses: parsed.prismAnalyses || [],
            ...(parsed.prismNativeOlsGraphPlan ? {prismNativeOlsGraphPlan:parsed.prismNativeOlsGraphPlan} : {}),
            prismPreferredAnalysis: parsed.prismPreferredAnalysis || null,
            prismNativeAnalysisDescriptors: parsed.prismNativeAnalysisDescriptors || [],
            prismNativeAnalysisDescriptorsComplete: false,
            prismGraphAssociation: parsed.prismGraphAssociation || null,
            ...(parsed.prismHeatmapPresentation ? { prismHeatmapPresentation: parsed.prismHeatmapPresentation } : {}),
            ...(parsed.prismAnalysisProvenance ? { prismAnalysisProvenance: parsed.prismAnalysisProvenance } : {}),
            prismGraphBinary: parsed.prismGraphBinary || null,
            prismUnassociatedBinary: parsed.prismUnassociatedBinary || null
          };
        }
        if(parsed.prismMeta?.supported === false){
          throw new Error(parsed.prismMeta.unsupportedReason || 'This Prism table is not supported by Graphitix.');
        }
        if(!parsed.rows.length){
          throw new Error('PZFX table contained no importable data');
        }
        const result = await applyRows(parsed.rows, { delimiter: '\t' });
        if(result && parsed.prismMeta){
          result.prismMeta = parsed.prismMeta;
          if(parsed.prismExclusions){
            result.prismExclusions = parsed.prismExclusions;
          }
        }
        if(result){
          result.prismStyle = parsed.prismStyle || undefined;
          result.prismAnalyses = parsed.prismAnalyses || [];
          if(parsed.prismNativeOlsGraphPlan) result.prismNativeOlsGraphPlan = parsed.prismNativeOlsGraphPlan;
          result.prismPreferredAnalysis = parsed.prismPreferredAnalysis || null;
          result.prismNativeAnalysisDescriptors = parsed.prismNativeAnalysisDescriptors || [];
          result.prismNativeAnalysisDescriptorsComplete = false;
          result.prismProjectNotes = parsed.prismProjectNotes || [];
          result.prismSourceTable = parsed.prismSourceTable;
          result.prismGraphBinary = parsed.prismGraphBinary || null;
          result.prismGraphBinaryBytes = parsed.prismGraphBinaryBytes || null;
          result.prismSourceBinding = parsed.prismSourceBinding || null;
          result.prismUnassociatedBinary = parsed.prismUnassociatedBinary || null;
          result.prismTableId = parsed.prismTableId || '';
          result.prismGraphId = parsed.prismGraphId || '';
          result.prismTableTitle = parsed.tableTitle || '';
          result.prismTables = parsed.prismTables || [];
          result.prismTableCount = result.prismTables.length;
          result.prismImportViews = parsed.prismImportViews || [];
          result.prismNativeGraphInventory = parsed.prismNativeGraphInventory || [];
          result.prismNativeTableViews = parsed.prismNativeTableViews || [];
          result.prismGraphAssociation = parsed.prismGraphAssociation || null;
          result.prismHeatmapPresentation = parsed.prismHeatmapPresentation || null;
          result.prismAnalysisProvenance = parsed.prismAnalysisProvenance || null;
        }
        await finalizeImport(result);
        if(importCompletionAccepted){
          renameActiveTabForImport(file, result, options);
        }
        prismDebug('pzfx.import.complete', {
          tableTitle: parsed.tableTitle || '',
          tableFormat: parsed.tableFormat || '',
          yFormat: parsed.yFormat || '',
          rows: result?.rows || 0,
          cols: result?.cols || 0,
          opaqueBytes: parsed.opaqueBytes || 0,
          graphMetadataType: parsed.graphMetadata?.graphMetadataType || '',
          graphMetadataSource: parsed.graphMetadata?.source || ''
        });
        return result;
      }catch(err){
        tracePrism('failed', { format: 'pzfx', message: err?.message || String(err) });
        cancelImportTransaction();
        notifyError(options, 'Failed to import PZFX Prism file', err);
        return null;
      }
    }
    if(dispatchKind === 'prism'){
      try{
        const project = await readPrismProject(file);
        const {
          buffer, document, dataSheetIds, graphSheetIds, dataSheetsById,
          readDataSetInfo, readDataSetTitle, graphSheets, allSourceDataSetIds,
          tableTitleSummaries, readPrismArchiveGraphBinary, prismSourceIndex,
          prismTransformGraphs, prismDecayGraphs, prismRawDoseResponseGraphs, prismFrequencyGraphs,
          prismCorrelationHeatmaps, readProjectText
        } = project;
        // Project-level directories are shared, but imported owners must not
        // receive mutable references to one another's metadata or graph bytes.
        const prismProjectNotes = clonePrismProjection(project.prismProjectNotes);
        const prismDocumentProfile = clonePrismProjection(project.prismDocumentProfile);
        const prismNativeGraphInventory = clonePrismProjection(project.prismNativeGraphInventory);
        const prismAnalysisDefinitions = clonePrismProjection(project.prismAnalysisDefinitions);
        const nativeSheetTitle = (sheet, id) => prismSourceModel.sheetTitle(document, sheet, id);
        const nativeGraphViewTitle = (graphId, fallback) => (
          typeof document?.sheetAttributesMap?.[graphId]?.title === 'string'
            ? nativeSheetTitle(prismSourceIndex?.graphsByUidOrLocator?.get(String(graphId))?.raw, graphId)
            : fallback
        );
        const requestedDataSheetId = options.prismTableId || '';
        if(requestedDataSheetId){
          requirePrismSheetSelection(dataSheetIds, id => id === requestedDataSheetId, 'data sheet');
        }
        if(options.prismGraphId){
          requirePrismSheetSelection(graphSheetIds, id => id === options.prismGraphId, 'graph');
        }
        let graphLinkedDataSheetId = '';
        const currentGraphId = document?.uiSettings?.currentSheets?.graph;
        let selectedGraphId = options.prismTableOnly === true ? '' : (options.prismGraphId
          || (!requestedDataSheetId && graphSheetIds.includes(currentGraphId) ? currentGraphId : '') || '');
        const requestedFrequencyPlan = selectedGraphId
          ? prismFrequencyGraphs.get(selectedGraphId) || null : null;
        if(!requestedDataSheetId && selectedGraphId && graphSheetIds.includes(selectedGraphId)
          && typeof prismBinary?.selectGraphForTable === 'function'){
          const selectedGraph = graphSheets.find(graph => graph.id === selectedGraphId) || null;
          if(selectedGraph){
            const linkedTables = (await Promise.all(dataSheetIds.map(async id => {
              const candidate = dataSheetsById.get(id);
              const table = candidate?.table || {};
              const candidateType = normalizePrismTableType(table.format || '', table['@class'] || '');
              const candidateModel = {
                sourceFormat: 'prism',
                tableType: candidateType,
                dataFormat: String(table.dataFormat || 'y_single').toLowerCase(),
                tableClass: String(table['@class'] || ''),
                summaryFormat: isPrismArchiveSummaryFormat(table.dataFormat || ''),
                x: table.xDataSet ? { subcolumns: [{}] } : null
              };
              if(prismCanonicalSupportIssue(candidateModel)){
                return '';
              }
              const sourceDataSetIds = Array.isArray(table.dataSets) ? table.dataSets : [];
              const sourceTitles = await Promise.all(sourceDataSetIds.map(readDataSetTitle));
              const currentDataSetIds = new Set([ ...sourceDataSetIds, table.xDataSet, table.rowTitlesDataSet ].filter(Boolean));
              const otherDataSetIds = new Set(Array.from(allSourceDataSetIds)
                .filter(dataSetId => !currentDataSetIds.has(dataSetId)));
              const association = associatePrismArchiveGraph(
                table,
                tableTitleSummaries.find(summary => summary.id === id)?.title || '',
                tableTitleSummaries,
                graphSheets,
                otherDataSetIds,
                sourceTitles,
                selectedGraphId,
                prismSourceIndex
              );
              return association.graph ? id : '';
            }))).filter(Boolean);
            if(linkedTables.length === 1){
              graphLinkedDataSheetId = linkedTables[0];
            }
          }
        }
        const dataSheetId = requestedDataSheetId
          || requestedFrequencyPlan?.sourceSheetId || graphLinkedDataSheetId
          || (document?.uiSettings?.currentSheets?.data && dataSheetIds.includes(document.uiSettings.currentSheets.data)
            ? document.uiSettings.currentSheets.data : '')
          || dataSheetIds[0]
          || null;
        if(!dataSheetId){
          if(options.inspectPrismOnly === true){
            return inspectSourceFreePrismProject('prism', prismNativeGraphInventory, {
              prismProjectNotes, prismNativeAnalysisDescriptors: prismAnalysisDefinitions, prismDocumentProfile
            });
          }
          throw new Error('Prism data sheet not found');
        }
        const sheet = dataSheetsById.get(dataSheetId);
        const tableId = sheet?.table?.uid || null;
        if(!tableId){
          throw new Error('Prism data table not found');
        }
        const dataCsv = await readProjectText(`data/tables/${tableId}/data.csv`);
        if(dataCsv == null){
          throw new Error('Prism data CSV not found');
        }
        const delimiter = ',';
        const rows = prismSourceModel.parseNativeCsvRows(dataCsv);
        // Preserve blank source rows here: imported Prism cell edits need the
        // original row index even when displayed rows are compacted later.
        const filtered = rows;
        const tableInfo = sheet?.table || {};
        const tableFormat = typeof tableInfo?.format === 'string' ? tableInfo.format : '';
        const rowTitlesId = tableInfo?.rowTitlesDataSet || '';
        const xDataSetId = tableInfo?.xDataSet || '';
        const dataSetIds = Array.isArray(tableInfo?.dataSets) ? tableInfo.dataSets : [];
        const prismTables = (await Promise.all(dataSheetIds.map(async (id, index) => {
          const candidate = dataSheetsById.get(id);
          const candidateTable = candidate?.table || {};
          const candidateFormat = String(candidateTable?.format || '').toLowerCase();
          const candidateClass = String(candidateTable?.['@class'] || '');
          const candidateDataFormat = String(candidateTable?.dataFormat || '').toLowerCase();
          const candidateTableType = normalizePrismTableType(candidateFormat, candidateClass);
          const candidateSummary = isPrismArchiveSummaryFormat(candidateDataFormat);
          const candidateReplicates = candidateDataFormat === 'y_replicates'
            ? Math.max(1, Number(candidateTable?.replicatesCount) || 1)
            : 1;
          let candidateXSubcolumnCount = candidateTable?.xDataSet ? 1 : 0;
          if(candidateTableType === 'xy' && candidateTable?.xDataSet && candidateTable?.uid && !candidateSummary){
            const candidateCsv = id === dataSheetId
              ? dataCsv
              : await readProjectText(`data/tables/${candidateTable.uid}/data.csv`);
            if(candidateCsv != null){
              const candidateRows = prismSourceModel.parseNativeCsvRows(candidateCsv);
              const candidateMaxCols = candidateRows.reduce((max, row) => Math.max(max, Array.isArray(row) ? row.length : 0), 0);
              const candidateStride = candidateDataFormat === 'y_replicates'
                ? candidateReplicates
                : prismSummarySubcolumnCount(candidateDataFormat);
              const candidateYCols = (Array.isArray(candidateTable?.dataSets) ? candidateTable.dataSets.length : 0) * candidateStride;
              candidateXSubcolumnCount = Math.max(1, candidateMaxCols - (candidateTable?.rowTitlesDataSet ? 1 : 0) - candidateYCols);
            }
          }
          const candidateModel = {
            sourceFormat: 'prism',
            tableClass: candidateClass,
            tableType: candidateTableType,
            dataFormat: candidateDataFormat || 'y_single',
            summaryFormat: candidateSummary,
            x: candidateTable?.xDataSet
              ? { subcolumns: Array.from({ length: candidateXSubcolumnCount }, () => ({})) }
              : null
          };
          let candidateComponent = '';
          let candidateKind = 'unsupported';
          let candidateGraphType = '';
          let candidateGraphTypeSource = '';
          const supportIssue = prismCanonicalSupportIssue(candidateModel);
          if(!supportIssue){
            if(candidateTableType === 'xy' || candidateTableType === 'grouped'){
              const requestedCandidateGraphId = id === dataSheetId ? options.prismGraphId || '' : '';
              const candidateDataSetIds = Array.isArray(candidateTable?.dataSets) ? candidateTable.dataSets : [];
              const candidateTitles = await Promise.all(candidateDataSetIds.map(readDataSetTitle));
              const currentCandidateIds = new Set([ ...candidateDataSetIds, candidateTable?.xDataSet, candidateTable?.rowTitlesDataSet ].filter(Boolean));
              const otherCandidateIds = new Set(Array.from(allSourceDataSetIds)
                .filter(dataSetId => !currentCandidateIds.has(dataSetId)));
              const candidateAssociation = associatePrismArchiveGraph(
                candidateTable,
                tableTitleSummaries.find(summary => summary.id === id)?.title || '',
                tableTitleSummaries,
                graphSheets,
                otherCandidateIds,
                candidateTitles,
                requestedCandidateGraphId,
                prismSourceIndex
              );
              const candidateGraph = candidateAssociation.graph;
              if(candidateGraph){
                const graphBinary = await readPrismArchiveGraphBinary(candidateGraph);
                candidateGraphType = isPrismArchiveRocGraph(candidateGraph, graphBinary?.info)
                  ? 'roc'
                  : (graphBinary?.info
                    ? inferPrismPreferredGraphType(candidateTableType, graphBinary.info,
                        candidateGraph, candidateDataSetIds, candidateTitles)
                    : '');
                candidateGraphTypeSource = resolvePrismGraphTypeSource(candidateTableType, graphBinary?.info, candidateGraphType);
              }
              if(candidateTableType === 'xy'){
                const categorical = ['strip', 'box', 'bar', 'violin'].includes(candidateGraphType);
                candidateComponent = categorical ? 'box' : (candidateGraphType || 'scatter');
                candidateKind = categorical ? 'column' : candidateComponent;
              }else if(candidateGraphType === 'roc'){
                candidateComponent = 'roc';
                candidateKind = 'roc';
              }else{
                candidateComponent = 'box';
                candidateKind = 'column';
              }
            }else if(candidateTableType === 'column'){
              candidateComponent = 'box';
              candidateKind = 'column';
            }else if(candidateTableType === 'survival'){
              candidateComponent = 'survival';
              candidateKind = 'survival';
            }else if(candidateTableType === 'parts_of_whole'){
              candidateComponent = 'pie';
              candidateKind = 'pie';
            }
          }
          return candidate?.table?.uid ? {
            id,
            title: normalizePrismString(nativeSheetTitle(candidate, id)),
            prismMeta: {
              kind: candidateKind,
              component: candidateComponent,
              supported: !supportIssue,
              unsupportedReason: supportIssue || '',
              sourceFormat: 'prism',
              tableType: candidateTableType,
              tableFormat: candidateGraphType === 'roc' ? 'roc'
                : (candidateTableType === 'grouped' ? 'grouped'
                  : (candidateTableType === 'column' || (candidateTableType === 'xy' && candidateComponent === 'box') ? 'single' : candidateTableType)),
              dataFormat: candidateDataFormat || 'y_single',
              dataShape: prismSourceModel?.describeTableDataFormat?.(candidateDataFormat || 'y_single') || null,
              tableClass: candidateClass,
              replicatesCount: candidateReplicates,
              ...(candidateTableType === 'xy' ? {
                graphType: candidateGraphType || candidateComponent,
                graphTypeSource: candidateGraphTypeSource || 'default'
              } : (candidateTableType === 'grouped' && candidateGraphType ? {
                graphType: candidateGraphType,
                graphTypeSource: candidateGraphTypeSource
              } : {}))
            }
          } : null;
        }))).filter(Boolean);
        const unsupportedNativeTableIds = new Set(prismTables
          .filter(table => table?.prismMeta?.supported === false)
          .map(table => String(table.id || '')));
        // One native-table reader serves intrinsically unsupported tables and
        // supported source tables whose native graph cannot be admitted. This
        // is read-only navigation, not a fabricated Box/Scatter graph.
        const nativeTableViewForId = async (id, unsupportedReason = '') => {

          const candidate = dataSheetsById.get(id);
          const candidateTable = candidate?.table || {};
          const candidateCsv = id === dataSheetId
            ? dataCsv
            : await readProjectText(`data/tables/${candidateTable.uid}/data.csv`);
          if(candidateCsv == null) return null;
          const candidateRows = prismSourceModel.parseNativeCsvRows(candidateCsv);
          const candidateDataSetIds = Array.isArray(candidateTable.dataSets) ? candidateTable.dataSets : [];
          const candidateTitles = await Promise.all(candidateDataSetIds.map(readDataSetTitle));
          const candidateInfos = await Promise.all(candidateDataSetIds.map(readDataSetInfo));
          const candidateModel = canonicalizePrismArchiveTable({
            title: normalizePrismString(nativeSheetTitle(candidate, id)),
            tableInfo: candidateTable,
            dateTimeConversion: candidate?.dateTimeConversion,
            documentFormatVersion: document?.formatVersion,
            prismVersion: document?.createdBy?.version,
            rows: candidateRows,
            dataSetTitles: candidateTitles,
            dataSetInfos: candidateInfos,
            rowTitleInfo: await readDataSetInfo(candidateTable.rowTitlesDataSet),
            xInfo: await readDataSetInfo(candidateTable.xDataSet),
            viewDataSetIndexes: candidateDataSetIds.map((_, index) => index),
            xTitle: await readDataSetTitle(candidateTable.xDataSet),
            rowTitleLabel: await readDataSetTitle(candidateTable.rowTitlesDataSet)
          });
          const tableMeta = prismTables.find(table => String(table.id || '') === id)?.prismMeta || {};
          const nativeView = createPrismNativeTableView({
            tableId: id,
            title: nativeSheetTitle(candidate, id),
            tableInfo: candidateTable,
            model: candidateModel,
            rows: candidateRows,
            dataSetIds: candidateDataSetIds,
            dataSetTitles: candidateTitles,
            dataSetInfos: candidateInfos,
            rowTitleInfo: await readDataSetInfo(candidateTable.rowTitlesDataSet),
            xInfo: await readDataSetInfo(candidateTable.xDataSet),
            unsupportedReason: unsupportedReason || tableMeta.unsupportedReason || '',
            documentFormatVersion: document?.formatVersion || '',
            prismVersion: document?.createdBy?.version || ''
          });
          if(nativeView.dataShape?.kind === 'entered-summary'){
            // The existing native discovery path has already validated the
            // source sheet and stripped result values from these definitions.
            nativeView.prismAnalyses = prismAnalysisDefinitions
              .filter(definition => definition.sourceSheetIds?.includes(id))
              .map(definition => prismAnalyses.parameterOnlyDefinition(definition)).filter(Boolean);
            const candidates = prismNativeGraphInventory.filter(graph => ['source','mixed-source-derived','analysis-derived'].includes(graph.sourceStatus)
              && graph.sourceTableOwners.length === 1 && graph.sourceTableOwners[0] === candidateTable.uid
              && graph.plotBindingStatus === 'complete');
            nativeView.summaryGraphCopies = (await Promise.all(candidates.map(async record => {
              const graph = graphSheets.find(item => item.id === record.graphId);
              if(!graph) return null;
              const ids = (graph.inputDataSets || []).map(prismInputDataSetId);
              const occurrences = prismSourceModel.resolveGraphPlotOccurrences(prismSourceIndex, graph.id);
              if(occurrences.occurrences.length !== ids.length || occurrences.status !== 'complete') return null;
              const binary = await readPrismArchiveGraphBinary(graph);
              if(record.sourceStatus === 'analysis-derived'){
                const plan = prismAnalyses.planNativeSummaryXGraph(prismSourceIndex, graph.id);
                if(!plan || plan.sourceSheetId !== id) return null;
                const admitted = plan.fit
                  ? describeMixedSummaryXYGraph(nativeView,{...graph,title:record.title},binary?.info,occurrences,plan)
                  : describeIndependentSummaryGraph(nativeView,
                    {...graph,title:record.title,inputDataSets:plan.sourceDatasetIds},binary?.info,plan.plotIds);
                if(!admitted || (plan.fit && admitted.component!=='scatter')) return null;
                const fitDefinition=plan.fit && prismAnalysisDefinitions.find(definition=>definition.id===plan.fit.analysisId);
                if(plan.fit&&!fitDefinition) return null;
                return {...admitted, nativeGraphDatasetIds:ids, graphBinaryBytes:binary.bytes,
                  computed:Shared.linkedDatasets.createSummaryTransformComputation(
                    plan.transform.operations || [plan.transform], record.title),
                  ...(plan.fit?{fit:plan.fit,fitDefinition:prismAnalyses.parameterOnlyDefinition(fitDefinition),
                    importLimitations:['The native fit is recomputed from entered source data. Native curve-specific appearance and sampling are not certified.']}: {})};
              }
              if(record.sourceStatus === 'mixed-source-derived') {
                const admitted=describeMixedSummaryXYGraph(nativeView,
                  {...graph,title:record.title},binary?.info,occurrences);
                return admitted ? {...admitted,graphBinaryBytes:binary.bytes} : null;
              }
              const plotIds = ids.map((datasetId, index) => {
                const matches = occurrences.occurrences.filter(plot => plot.dataSetIndex === index
                  && plot.status === 'native-id-verified' && plot.sourceRole === 'source' && plot.datasetUid === datasetId);
                return matches.length === 1 ? matches[0].plotObjectId : null;
              });
              if(plotIds.includes(null)) return null;
              const admitted = describeIndependentSummaryGraph(nativeView, { ...graph, title: record.title }, binary?.info, plotIds);
              return admitted ? { ...admitted, graphBinaryBytes: binary.bytes } : null;
            }))).filter(Boolean);
          }
          return nativeView;
        };
        const prismNativeTableViews = (await Promise.all(Array.from(unsupportedNativeTableIds)
          .map(id => nativeTableViewForId(id)))).filter(Boolean);
        // A native XY graph may contain both observed points and an OLS
        // result curve. Verify plot identities, fit recipe and original source
        // cells together before admitting it; neither the total plot count
        // nor the graph-header signature can establish an editable graph.
        // This is an import-scoped cache, never shared between graph owners.
        const nativeOlsGraphPlans = new Map();
        const nativeGraphById = new Map(prismNativeGraphInventory.map(graph => [graph.graphId, graph]));
        const validatedNativeOlsGraph = (graph, sheetId, sourceTable, titles) => {
          const cacheKey = `${sheetId}:${graph.id}`;
          if(!nativeOlsGraphPlans.has(cacheKey)){
            nativeOlsGraphPlans.set(cacheKey, (async () => {
              const bin = (await readPrismArchiveGraphBinary(graph))?.info;
              const witness = resolveNativeOlsGraphWitness(nativeGraphById.get(graph.id),
                graph, sheetId, sourceTable, titles, prismAnalysisDefinitions, bin,{allowConnected:true});
              if(!witness) return null;
              const {sourceIndex,graphType} = witness;
              const sourceIds = sourceTable.dataSets;
              const candidateSheet = dataSheetsById.get(sheetId);
              const csv = sheetId === dataSheetId ? dataCsv
                : await readProjectText(`data/tables/${sourceTable.uid}/data.csv`);
              if(csv == null) return null;
              const model = canonicalizePrismArchiveTable({
                title: normalizePrismString(nativeSheetTitle(candidateSheet, sheetId)),
                tableInfo: sourceTable, dateTimeConversion: candidateSheet?.dateTimeConversion,
                documentFormatVersion: document?.formatVersion,
                prismVersion: document?.createdBy?.version,
                rows: prismSourceModel.parseNativeCsvRows(csv),
                dataSetTitles: titles,
                dataSetInfos: await Promise.all(sourceIds.map(readDataSetInfo)),
                rowTitleInfo: await readDataSetInfo(sourceTable.rowTitlesDataSet),
                xInfo: await readDataSetInfo(sourceTable.xDataSet),
                viewDataSetIndexes: [sourceIndex],
                xTitle: await readDataSetTitle(sourceTable.xDataSet),
                rowTitleLabel: await readDataSetTitle(sourceTable.rowTitlesDataSet),
                graphType
              });
              const built = buildCanonicalPrismImport(model, graphType);
              return completeNativeOlsGraphPlan(witness, graph, sheetId, sourceTable, titles, bin, built,prismSourceIndex);
            })());
          }
          return nativeOlsGraphPlans.get(cacheKey);
        };
        const verifiedMixedGraphPlan = async (graph, sheetId, sourceTable, titles, viewIds) => {
          const dose = prismRawDoseResponseGraphs.get(graph?.id) || null;
          const decay = prismDecayGraphs.get(graph?.id) || null;
          const matchesSource = plan => plan?.sourceSheetId === sheetId
            && Array.isArray(plan.datasetIds)
            && plan.datasetIds.length === viewIds.length
            && plan.datasetIds.every((id, index) => id === viewIds[index]);
          const recomputed = [
            ...(matchesSource(dose) ? [{ kind: 'dose-response', plan: dose }] : []),
            ...(matchesSource(decay) ? [{ kind: 'decay', plan: decay }] : [])
          ];
          if(recomputed.length > 1) return null;
          if(recomputed.length === 1) return recomputed[0];
          const ols = await validatedNativeOlsGraph(graph, sheetId, sourceTable, titles);
          return ols ? { kind: 'ols', plan: ols } : null;
        };
        const prismImportViews = [];
        for(const table of prismTables){
          if(table.prismMeta?.supported === false){ continue; }
          const candidateSheet = dataSheetsById.get(table.id);
          const candidateTable = candidateSheet?.table || {};
          const candidateTableType = normalizePrismTableType(candidateTable?.format || '', candidateTable?.['@class'] || '');
          const candidateDataSetIds = Array.isArray(candidateTable?.dataSets) ? candidateTable.dataSets : [];
          const candidateTitles = await Promise.all(candidateDataSetIds.map(readDataSetTitle));
          const currentIds = new Set([ ...candidateDataSetIds, candidateTable?.xDataSet, candidateTable?.rowTitlesDataSet ].filter(Boolean));
          const otherIds = new Set(Array.from(allSourceDataSetIds).filter(id => !currentIds.has(id)));
          const title = tableTitleSummaries.find(item => item.id === table.id)?.title || table.title;
          // Multi-source graphs belong to the document inventory below, not to
          // each contributing table's editable graph views.
          const graphViews = graphSheets.map(graph => ({
            graph,
            association: associatePrismArchiveGraph(candidateTable, title, tableTitleSummaries,
              [graph], otherIds, candidateTitles, graph.id, prismSourceIndex)
          })).filter(view => view.association?.graph && !view.association.multiSource);
          let importableGraphViewCount = 0;
          if(graphViews.length){
            for(const { graph, association } of graphViews){
              const graphBinary = await readPrismArchiveGraphBinary(graph);
              const nativeSurvivalGraphPlan = association.nativeSurvivalGraphPlan || null;
              const nativeRocGraphPlan = association.nativeRocGraphPlan || null;
              const recomputedSourcePlan = nativeSurvivalGraphPlan || nativeRocGraphPlan;
              const mixedGraphPlan = association.sourceLineagePlan && graphBinary?.info
                ? await verifiedMixedGraphPlan(graph, table.id, candidateTable, candidateTitles,
                    association.projection?.datasetIds || candidateDataSetIds)
                : null;
              const nativeOls = mixedGraphPlan?.kind === 'ols' ? mixedGraphPlan.plan : null;
              const rowBars = prismRowBarPlan(prismSourceIndex,graph,graphBinary?.info,table.id);
              const graphType = rowBars ? 'row-bars' : nativeSurvivalGraphPlan ? 'survival' : nativeRocGraphPlan ? 'roc' : nativeOls ? nativeOls.graphType : mixedGraphPlan ? 'scatter' : (association.sourceLineagePlan
                ? inferPrismSourceXYGraphType(graphBinary?.info, association.sourcePlotIds)
                : (graphBinary?.info
                ? (isPrismArchiveRocGraph(graph, graphBinary.info)
                  ? 'roc'
                  : inferPrismPreferredGraphType(candidateTableType, graphBinary.info, graph,
                      candidateDataSetIds, candidateTitles))
                : (isPrismArchiveRocGraph(graph) ? 'roc' : '')));
              const graphTypeSource = nativeSurvivalGraphPlan ? 'verified-native-survival-recomputed'
                : nativeRocGraphPlan ? 'verified-native-roc-recomputed'
                : mixedGraphPlan?.kind === 'dose-response'
                ? 'verified-native-4pl-recomputed'
                : mixedGraphPlan?.kind === 'decay' ? 'verified-native-decay-recomputed'
                : nativeOls ? 'verified-native-ols-source-lineage'
                : association.sourceLineagePlan && graphType ? 'verified-native-source-lineage'
                  : resolvePrismGraphTypeSource(candidateTableType, graphBinary?.info, graphType);
              const categoricalXY = candidateTableType === 'xy' && ['strip', 'box', 'bar', 'violin'].includes(graphType);
              const component = rowBars ? 'hist' : graphType === 'heatmap' ? 'heatmap'
                : graphType === 'line' ? 'line' : graphType === 'roc' ? 'roc'
                : (categoricalXY ? 'box'
                  : (candidateTableType === 'xy' ? (graphType || 'scatter')
                    : (candidateTableType === 'survival' ? 'survival'
                      : (candidateTableType === 'parts_of_whole' ? 'pie' : 'box'))));
              const graphDataSetIds = (Array.isArray(graph.inputDataSets) ? graph.inputDataSets : []).slice();
              const sourceProjection = association.projection || resolvePrismGraphSourceProjection(
                graphDataSetIds, candidateDataSetIds, graph.inputDataSetTitles, candidateTitles,
                association.method, candidateTableType
              );
              const resolution = association.sourceResolution;
              const sourceLineageSeries = association.sourceLineagePlan && graphBinary?.info
                ? projectPrismDerivedXYSeries(graphBinary.info, graph,
                    association.sourceLineagePlan,
                    association.sourceLineagePlan.observedSourceDatasetIds, candidateTitles)
                : null;
              const sourceLineageProjectionIssue = association.sourceLineagePlan && !sourceLineageSeries
                ? 'The native source plots could not be projected completely onto the editable XY datasets.' : '';
              const mixedGraphPlanIssue = association.sourceLineagePlan && !mixedGraphPlan
                ? 'The native source and derived plots do not have a verified Graphitix recomputation plan.' : '';
              const evidence = graphBinary?.info?.graphFamilyEvidence?.evidence;
              const reduction = evidence?.heatmapReduction;
              const palette = evidence?.heatmapPreset?.preset;
              const groupedHeatmapFrame = candidateTableType === 'grouped' && reduction && palette
                ? resolveNativeGroupedHeatmapFrame(graphBinary?.info) : null;
              const nativePresentationIssue = prismNativeGraphPresentationIssue(candidateTableType,
                graphBinary?.info, graphType, association.sourceLineagePlan
                  ? association.sourcePlotIds : (nativeSurvivalGraphPlan?.plotIds || nativeRocGraphPlan?.plotIds || null),
                mixedGraphPlan?.plan?.recomputedPlotIds || [], nativeRocGraphPlan, candidateTable?.dataFormat || '')
                || groupedHeatmapFrame?.reason || '';
              const rawHeatmap = graphBinary?.info?.graphFamilyEvidence?.evidence?.rawValueHeatmap;
              const rawHeatmapSourceIssue = graphType === 'heatmap'
                && (!rawHeatmap || resolution?.status !== 'resolved'
                  || resolution.sourceTableOwners.length !== 1
                  || resolution.sourceTableOwners[0] !== candidateTable.uid
                  || JSON.stringify(resolution.orderedDatasetUids) !== JSON.stringify(candidateDataSetIds)
                  || resolution.inputs.length !== rawHeatmap.columns
                  || resolution.inputs.some((input, index) => input.role !== 'source'
                    || input.tableUid !== candidateTable.uid
                    || input.datasetUid !== candidateDataSetIds[index]
                    || String(input.plotId) !== String(rawHeatmap.plotObjectIds[index])))
                ? 'The native Heatmap columns do not map one-to-one, in order, to this source table.' : '';
              const supported = table.prismMeta?.supported !== false && !association.inputConflict && !!sourceProjection
                && !nativePresentationIssue && !rawHeatmapSourceIssue
                && !sourceLineageProjectionIssue && !mixedGraphPlanIssue;
              const heatmapShape = reduction && candidateTableType==='grouped' && document.formatVersion==='1-2-0'
                ? prismBinary.locateGroupedHeatmapShape(prismBinary.parseOuter(graphBinary.bytes)) : null;
              // Heatmap matrix labels are the native X/Y tick text collections,
              // not independent free-text objects. Reuse the common font
              // resolver, including unresolved-font handling, for both axes.
              const groupedHeatmapFonts = () => {
                const styles = tableImport.resolvePrismFontStyles(graphBinary.info);
                return Object.fromEntries([
                  ['__collection__:columnLabels', styles.xTick],
                  ['__collection__:rowLabels', styles.yTick]
                ].filter(([, style]) => style && Object.keys(style).length));
              };
              const groupedReductionCandidate = candidateTableType==='grouped' && reduction && palette
                && groupedHeatmapFrame?.supported === true
                && !association.inputConflict && resolution?.status==='resolved'
                && resolution.sourceTableOwners.length===1 && resolution.sourceTableOwners[0]===candidateTable.uid
                && JSON.stringify(resolution.orderedDatasetUids)===JSON.stringify(candidateDataSetIds)
                && resolution.inputs.every(input=>input.role==='source' && input.tableUid===candidateTable.uid)
                ? {
                  recipe:{method:reduction.method,rowLabelMode:reduction.rowLabelMode,columnLabelMode:reduction.columnLabelMode},
                  rows:reduction.rows,columns:reduction.columns,range:reduction.range,palette:`${palette}-256`,
                  matrixBorder:groupedHeatmapFrame.matrixBorder,
                  legendTickCount:reduction.legendTickCount,
                  ...(heatmapShape ? {matrixExtentPt:heatmapShape.extentPt} : {}),
                  title:graphBinary.info.graphTitleVisible===false?'':graphBinary.info.labels?.title || '',
                  fontStyles:groupedHeatmapFonts(),
                  graphBinaryBytes:graphBinary.bytes.slice(),
                  nativeBinding:{sourceFormat:'prism',dataSheetId:table.id,tableId:candidateTable.uid,
                    graphId:graph.id,datasetIds:candidateDataSetIds.slice(),viewDatasetIds:candidateDataSetIds.slice(),
                    graphDatasetIds:resolution.orderedDatasetUids.slice(),graphPlotIds:resolution.inputs.map(input=>input.plotId),
                    tableType:'grouped',dataFormat:table.prismMeta.dataFormat, rowTitlesDatasetId:candidateTable.rowTitlesDataSet || '',
                    ...(table.prismMeta.dataFormat==='y_replicates'?{tableRetentionOnly:true}:{retentionOnly:true})}
                } : null;
              // Retain decoded ordinary settings for inventory even when an
              // unrepresentable part of the native graph blocks admission.
              const rawValueHeatmapPresentation = graphType === 'heatmap' && !rawHeatmapSourceIssue
                ? resolveNativeRawHeatmapPresentation(graphBinary?.info) : null;
              if(supported) importableGraphViewCount += 1;
              prismImportViews.push({
                id: `${table.id}:${graph.id}`,
                tableId: table.id,
                graphId: graph.id,
                ...(groupedReductionCandidate ? {groupedReductionCandidate} : {}),
                ...(rawValueHeatmapPresentation ? {rawValueHeatmapPresentation} : {}),
                // Explicit native navigator names outrank the existing
                // display-label fallback; the plot's drawing text stays in
                // its separate native style/config projection.
                title: normalizePrismString(nativeGraphViewTitle(graph.id,
                  graphBinary?.info?.labels?.title || nativeSheetTitle(graph, graph.id) || table.title)),
                prismMeta: {
                  ...table.prismMeta,
                  component: supported ? component : '',
                  kind: supported ? (component === 'box' ? 'column' : component) : 'unsupported',
                  graphType: supported ? graphType : '',
                  groupLayout: graphBinary?.info?.columnGroupLayout || undefined,
                  importLimitations: [...(table.prismMeta?.importLimitations || []),
                    ...prismGraphAppearanceLimitations(graphBinary?.info, component,
                      nativeRocGraphPlan)],
                  graphTypeSource: supported ? graphTypeSource : '',
                  flipAxes: graphBinary?.info?.columnFlipAxes === true || table.prismMeta?.flipAxes === true,
                  ...(nativeSurvivalGraphPlan ? {
                    nativeLineageStatus: 'analysis-derived',
                    nativeSourceTableOwners: [nativeSurvivalGraphPlan.sourceTableUid],
                    nativeAnalysisUids: [nativeSurvivalGraphPlan.analysisId],
                    prismNativeSurvivalGraphPlan: {
                      analysisId: nativeSurvivalGraphPlan.analysisId,
                      resultSheetId: nativeSurvivalGraphPlan.resultSheetId,
                      sourceDatasetIds: nativeSurvivalGraphPlan.sourceDatasetIds.slice(),
                      resultDatasetIds: nativeSurvivalGraphPlan.resultDatasetIds.slice(),
                      plotIds: nativeSurvivalGraphPlan.plotIds.slice(),
                      settings: { ...nativeSurvivalGraphPlan.settings }
                    }
                  } : {}),
                  ...(nativeRocGraphPlan ? {
                    nativeLineageStatus: 'analysis-derived',
                    nativeSourceTableOwners: [nativeRocGraphPlan.sourceTableUid],
                    nativeAnalysisUids: [nativeRocGraphPlan.analysisId],
                    referenceLineVisible: nativeRocGraphPlan.referenceLineVisible
                  } : {}),
                  pointMode: supported ? inferPrismPreferredPointMode(candidateTableType, graphBinary?.info) : '',
                  tableFormat: graphType === 'roc' ? 'roc'
                    : (graphBinary?.info?.columnRowsAsGroups === true ? 'grouped'
                      : (categoricalXY || graphBinary?.info?.categoricalRowsAsObservations ? 'single' : (table.prismMeta?.tableFormat || candidateTableType))),
                  supported,
                  ...(association.sourceLineagePlan?.omittedPlotIds?.length && !mixedGraphPlan ? {
                    partialNativePresentation: true,
                    unsupportedOverlayReason: 'Prism analysis result plots remain in the native file and are not imported as Graphitix results.'
                  } : {}),
                  ...(!supported ? {
                    unsupportedReason: (association.multiSource || association.inputConflict ? association.reason : nativePresentationIssue)
                      || association.reason
                      || rawHeatmapSourceIssue
                      || mixedGraphPlanIssue
                      || sourceLineageProjectionIssue
                      || 'This graph dataset selection cannot be mapped to its source table safely.'
                  } : {}),
                  ...(association.sourceResolution ? {
                    sourceTableOwners: recomputedSourcePlan
                      ? [recomputedSourcePlan.sourceTableUid]
                      : association.sourceResolution.sourceTableOwners.slice(),
                    sourceSheetOwners: recomputedSourcePlan
                      ? [recomputedSourcePlan.sourceSheetId]
                      : association.sourceResolution.sourceSheetOwners.slice()
                  } : {})
                },
                graphDataSetIds,
                graphPlotIds: association.sourceResolution?.inputs?.map(input => input.plotId ?? null) || [],
                viewDataSetIds: sourceProjection?.datasetIds || [],
                ignoredDerivedDataSetIds: association.ignoredDerivedDataSetIds || [],
                sourceTableOwners: recomputedSourcePlan
                  ? [recomputedSourcePlan.sourceTableUid]
                  : association.sourceResolution?.sourceTableOwners?.slice() || []
              });
            }
          }
          if(graphViews.length && (!importableGraphViewCount || prismImportViews.some(view=>view.tableId===table.id && view.groupedReductionCandidate))
            && !prismNativeTableViews.some(view=>view.sheetId===table.id)){
            const firstUnsupported = prismImportViews.find(view => view.tableId === table.id
              && view.graphId && view.prismMeta?.supported === false);
            const nativeTableView = await nativeTableViewForId(table.id,
              firstUnsupported?.prismMeta?.unsupportedReason
                || 'The native graph presentation cannot be verified.');
            if(nativeTableView) prismNativeTableViews.push(nativeTableView);
          }
          if(!graphViews.length && table.prismMeta?.supported !== false){
            prismImportViews.push({
              id: `${table.id}:table-only`, tableId: table.id, graphId: '',
              title: table.title, prismMeta: table.prismMeta, graphDataSetIds: []
            });
          }
        }
        for(const plan of prismFrequencyGraphs.values()){
          const source = prismTables.find(table => table.id === plan.sourceSheetId);
          if(!source || source.prismMeta?.supported === false) continue;
          prismImportViews.push({
            id: `${plan.sourceSheetId}:${plan.graphId}`,
            tableId: plan.sourceSheetId, graphId: plan.graphId,
            title: nativeGraphViewTitle(plan.graphId, 'Frequency distribution'),
            prismMeta: { ...source.prismMeta,
              component: 'hist', kind: 'hist', supported: true,
              graphType: 'histogram', graphTypeSource: 'recomputed-frequency-analysis',
              adapter: 'prism-source-frequency' },
            graphDataSetIds: [plan.resultDatasetId],
            viewDataSetIds: plan.sourceDatasetIds.slice(),
            sourceTableOwners: [plan.sourceTableUid]
          });
        }
        for(const derived of prismCorrelationHeatmaps){
          const source = prismTables.find(table => table.id === derived.sourceSheetId);
          if(!source || source.prismMeta?.supported === false) continue;
          prismImportViews.push({
            id: `${derived.sourceSheetId}:${derived.graphId}`,
            tableId: derived.sourceSheetId,
            graphId: derived.graphId,
            title: nativeGraphViewTitle(derived.graphId, derived.graphTitle || `${derived.method === 'pearson' ? 'Pearson' : 'Spearman'} correlation of ${source.title}`),
            prismMeta: { component: 'heatmap', kind: 'heatmap', supported: true,
              sourceFormat: 'prism', tableType: 'analysis-result', tableFormat: 'heatmap',
              dataFormat: 'y_single', adapter: 'prism-correlation-recomputed',
              graphType: 'heatmap', graphTypeSource: 'recomputed-analysis-source' }
          });
        }
        // A derived graph with its full source table does not need a second
        // duplicate 'table-only' tab. This avoids loading 43k rows twice.
        const nativeResultSources = new Set(prismCorrelationHeatmaps.map(view => view.sourceSheetId));
        const nativeResultGraphs = new Set(prismCorrelationHeatmaps.map(view =>
          `${view.sourceSheetId}:${view.graphId}`));
        for(let index = prismImportViews.length - 1; index >= 0; index--){
          const view = prismImportViews[index];
          if((!view.graphId && nativeResultSources.has(view.tableId))
            || (view.graphId && nativeResultGraphs.has(`${view.tableId}:${view.graphId}`)
              && view.prismMeta?.adapter !== 'prism-correlation-recomputed')){
            // Keep the source observations in the one Heatmap owner, not in a
            // duplicate Box tab representing the same native result graph.
            prismImportViews.splice(index, 1);
          }
        }
        // A native graph must never disappear merely because its source is
        // analysis-derived or its presentation is not representable.  Add an
        // explicitly UNSUPPORTED inventory entry, with source UUID lineage,
        // to the same import plan used by the welcome screen and batch import.
        // It is not converted into a fake Box/Scatter graph and saved Prism
        // result observations are not installed as computed Graphitix results.
        const representedGraphIds = new Set(prismImportViews.filter(view => view.graphId)
          .map(view => String(view.graphId)));
        for(const graph of graphSheets){
          if(representedGraphIds.has(String(graph.id))) continue;
          const lineage = prismSourceModel?.resolveGraphLineage?.(prismSourceIndex, graph.id) || null;
          const ownerUid = lineage?.sourceTableOwners?.length === 1
            ? lineage.sourceTableOwners[0] : '';
          const sourceSheetUid = ownerUid
            ? String(prismSourceIndex?.tablesByUid?.get(ownerUid)?.sheetUid || '') : '';
          const sourceTable = prismTables.find(table => String(table.id) === sourceSheetUid);
          const verifiedTransform = prismTransformGraphs.get(graph.id) || null;
          const transformPresentation = verifiedTransform && sourceTable?.prismMeta?.supported !== false
            ? describePrismTransformPresentation(graph, verifiedTransform,
                (await readPrismArchiveGraphBinary(graph))?.info, sourceTable.prismMeta.tableType,
                await Promise.all(verifiedTransform.observedSourceDatasetIds.map(readDataSetTitle))) : null;
          if(transformPresentation){
            prismImportViews.push({
              id: `${sourceSheetUid}:${graph.id}`,
              tableId: sourceSheetUid,
              graphId: graph.id,
              title: normalizePrismString(nativeSheetTitle(graph, graph.id)),
              prismMeta: {
                ...sourceTable.prismMeta,
                component: transformPresentation.component,
                kind: transformPresentation.component === 'box' ? 'column' : transformPresentation.component,
                supported: true, graphType: transformPresentation.graphType,
                graphTypeSource: verifiedTransform.transform.target === 'x' ? 'recomputed-x-transform' : 'recomputed-transform',
                partialNativePresentation: verifiedTransform.omittedPlotIds.length > 0,
                unsupportedOverlayReason: verifiedTransform.omittedPlotIds.length
                  ? 'The native nonlinear fit overlays are not yet independently recomputed by Graphitix.' : '',
                nativeLineageStatus: lineage.status,
                nativeSourceTableOwners: lineage.sourceTableOwners.slice(),
                nativeAnalysisUids: lineage.analysisUids.slice()
              },
              graphDataSetIds: verifiedTransform.observedResultDatasetIds.slice(),
              graphPlotIds: verifiedTransform.observedPlotIds.slice(),
              viewDataSetIds: verifiedTransform.observedSourceDatasetIds.slice(),
              sourceTableOwners: [verifiedTransform.sourceTableUid]
            });
            continue;
          }
          const analysisDerived = lineage?.status === 'analysis-derived'
            || lineage?.status === 'mixed-source-derived';
          const reason = analysisDerived
            ? 'Native graph depends on Prism analysis-derived datasets. The analysis recipe and generated series have not been independently recomputed in Graphitix; saved Prism results are preserved but never imported as computed results.'
            : (lineage?.status === 'multi-source'
              ? 'Native graph refers to multiple source tables; no single-table projection is safe.'
              : (sourceTable?.prismMeta?.supported === false
                ? sourceTable.prismMeta.unsupportedReason
                : 'Native graph presentation or its source table is not yet representable by a supported Graphitix component.'));
          prismImportViews.push({
            id: `${sourceSheetUid || 'native'}:${graph.id}`,
            tableId: sourceSheetUid,
            graphId: graph.id,
            title: normalizePrismString(nativeSheetTitle(graph, graph.id)),
            prismMeta: {
              ...(sourceTable?.prismMeta || {}),
              component: '', kind: 'unsupported', supported: false,
              sourceFormat: 'prism', graphType: '', graphTypeSource: '',
              unsupportedReason: reason,
              nativeLineageStatus: lineage?.status || 'unresolved',
              nativeSourceTableOwners: lineage?.sourceTableOwners?.slice() || [],
              nativeAnalysisUids: lineage?.analysisUids?.slice() || []
            },
            graphDataSetIds: nativeGraphById.get(graph.id)?.variableBinding
              ? nativeGraphById.get(graph.id).inputDatasetUids
              : (Array.isArray(graph.inputDataSets) ? graph.inputDataSets.slice() : []),
            graphPlotIds: nativeGraphById.get(graph.id)?.variableBinding ? []
              : lineage?.inputs?.map(input => input.plotId ?? null) || [],
            sourceTableOwners: lineage?.sourceTableOwners?.slice() || []
          });
        }
        // Prefer an executable result graph only if the document's current
        // graph cannot be rendered. An explicit graph choice is never replaced.
        const selectedViewIsSupported = prismImportViews.some(view =>
          String(view.graphId || '') === String(selectedGraphId || '')
          && String(view.tableId || '') === String(dataSheetId)
          && view.prismMeta?.supported !== false);
        if(options.prismTableOnly !== true && !options.prismGraphId && !requestedDataSheetId && !selectedViewIsSupported){
          selectedGraphId = prismCorrelationHeatmaps.find(view =>
            String(view.sourceSheetId) === String(dataSheetId))?.graphId
            || prismImportViews.find(view => String(view.tableId) === String(dataSheetId)
              && view.graphId && view.prismMeta?.supported !== false)?.graphId || '';
        }
        const selectedDerivedHeatmap = prismCorrelationHeatmaps.find(derived =>
          derived.graphId === selectedGraphId && derived.sourceSheetId === dataSheetId) || null;
        let dataSetTitles = [];
        if(dataSetIds.length){
          const titles = await Promise.all(dataSetIds.map(readDataSetTitle));
          dataSetTitles = titles;
        }
        const xTitle = await readDataSetTitle(xDataSetId);
        const rowTitleLabel = await readDataSetTitle(rowTitlesId);
        let prismStyle = null;
        let prismGraphBinary = null;
        let prismGraphBinaryBytes = null;
        let selectedPrismBinaryInfo = null;
        let prismPreferredGraphType = '';
        let prismGraphTypeSource = '';
        let prismPreferredPointMode = '';
        const sheetTitle = normalizePrismString(sheet?.title || '');
        const currentDataSetIds = new Set([ ...dataSetIds, xDataSetId, rowTitlesId ].filter(Boolean));
        const otherSourceDataSetIds = new Set(Array.from(allSourceDataSetIds)
          .filter(id => !currentDataSetIds.has(id)));
        let graphAssociation = associatePrismArchiveGraph(
          tableInfo, sheetTitle, prismTables, graphSheets, otherSourceDataSetIds,
          dataSetTitles, selectedGraphId || '', prismSourceIndex
        );
        const selectedVerifiedTransform = selectedGraphId
          ? prismTransformGraphs.get(selectedGraphId) || null : null;
        const selectedFrequencyPlan = selectedGraphId
          ? prismFrequencyGraphs.get(selectedGraphId) || null : null;
        const selectedFrequencyGraph = selectedFrequencyPlan?.sourceSheetId === dataSheetId
          ? selectedFrequencyPlan : null;
        const selectedTransformGraph = selectedVerifiedTransform?.sourceSheetId === dataSheetId
          ? graphSheets.find(graph => graph.id === selectedGraphId) : null;
        if(selectedTransformGraph){
          const sourceIndexes = selectedVerifiedTransform.observedSourceDatasetIds
            .map(uid => dataSetIds.indexOf(uid));
          if(sourceIndexes.some(index => index < 0) || new Set(sourceIndexes).size !== sourceIndexes.length){
            throw new Error('Verified Prism transformation no longer matches the source dataset projection.');
          }
          graphAssociation = {
            graph: selectedTransformGraph,
            method: 'verified-native-recomputed-transform',
            projection: { datasetIds: selectedVerifiedTransform.observedSourceDatasetIds.slice(), sourceIndexes },
            sourceResolution: prismSourceModel.resolveGraphInputs(prismSourceIndex, selectedGraphId)
          };
        }
        let selectedSourceLineagePlan = graphAssociation.sourceLineagePlan || null;
        let selectedSourceLineageSeries = null;
        // The frequency graph points at a calculated result dataset. It must
        // never inherit the source graph's native plot/axis interpretation.
        const sourceOnlyPresentation = !!selectedFrequencyGraph || options.prismTableOnly === true;
        if(!sourceOnlyPresentation && graphAssociation.inputConflict && !options.inspectPrismOnly){
          throw new Error(graphAssociation.reason);
        }
        let chosenGraph = sourceOnlyPresentation || graphAssociation.inputConflict ? null : graphAssociation.graph;
        if(options.prismTableOnly === true){
          graphAssociation = { graph: null, method: 'explicit-source-table-only', reason: '' };
          selectedSourceLineagePlan = null;
        }
        const sourceProjection = chosenGraph
          ? (graphAssociation.projection || resolvePrismGraphSourceProjection(chosenGraph.inputDataSets,
            dataSetIds, chosenGraph.inputDataSetTitles, dataSetTitles, graphAssociation.method, tableFormat))
          : null;
        const subsetGraphUnsupported = !!chosenGraph && !sourceProjection;
        if(options.prismGraphId && (!chosenGraph || subsetGraphUnsupported)
          && !selectedFrequencyGraph && !selectedDerivedHeatmap && !selectedTransformGraph){
          throw new Error(subsetGraphUnsupported
            ? 'The selected Prism graph has no verifiable single-source dataset projection.'
            : 'The selected Prism graph does not belong to this source table.');
        }
        if(subsetGraphUnsupported){
          chosenGraph = null;
          graphAssociation = { ...graphAssociation, graph: null, reason: 'graph-view-dataset-map-is-ambiguous' };
        }
        if(selectedSourceLineagePlan && chosenGraph){
          const graphBinary = await readPrismArchiveGraphBinary(chosenGraph);
          selectedSourceLineageSeries = graphBinary?.info
            ? projectPrismDerivedXYSeries(graphBinary.info, chosenGraph, selectedSourceLineagePlan,
                selectedSourceLineagePlan.observedSourceDatasetIds, dataSetTitles)
            : null;
          if(!selectedSourceLineageSeries){
            const reason = 'The native source plots could not be projected completely onto the editable XY datasets.';
            if(options.prismGraphId && !options.inspectPrismOnly){
              throw new Error(reason);
            }
            chosenGraph = null;
            selectedSourceLineagePlan = null;
            graphAssociation = { ...graphAssociation, graph: null, sourceLineagePlan: null,
              sourcePlotIds: [], method: 'source-table-fallback', reason };
          }
        }
        const viewDataSetIds = sourceProjection?.datasetIds || dataSetIds.slice();
        const viewDataSetIndexes = sourceProjection?.sourceIndexes || dataSetIds.map((_, index) => index);
        const viewDataSetTitles = viewDataSetIndexes.map(index => dataSetTitles[index] || '');
        const graphSheetId = selectedFrequencyGraph?.graphId || chosenGraph?.id || null;
        const selectedNativeSurvivalGraphPlan = graphAssociation.nativeSurvivalGraphPlan || null;
        const selectedNativeRocGraphPlan = graphAssociation.nativeRocGraphPlan || null;
        // A frequency graph reads observations from the original source table,
        // but its *presentation* belongs to the native analysis-result graph.
        // Never use the result plot's datasets as source observations.
        const presentationGraph = selectedFrequencyGraph
          ? graphSheets.find(graph => graph.id === selectedFrequencyGraph.graphId) || null
          : chosenGraph;
        let sourceLineageProjectionIssue = '';
        let selectedMixedGraphPlan = null;
        let selectedTransformPresentation = null;
        let barPlan = null;
        let selectedNativeFitRecipe = null;
        if(graphSheetId){
          const graphBinary = presentationGraph
            ? await readPrismArchiveGraphBinary(presentationGraph) : null;
          if(graphBinary){
            const { info: binaryInfo } = graphBinary;
            selectedPrismBinaryInfo = binaryInfo;
            barPlan = selectedFrequencyGraph ? {
              ...selectedFrequencyGraph,
              presentation: prismBarPresentation(binaryInfo,presentationGraph,selectedFrequencyGraph.resultDatasetId,'centers')
            } : prismRowBarPlan(prismSourceIndex,presentationGraph,binaryInfo,dataSheetId);
            prismGraphBinaryBytes = graphBinary.bytes.slice();
            if(selectedTransformGraph){
              selectedTransformPresentation = describePrismTransformPresentation(chosenGraph,
                selectedVerifiedTransform, binaryInfo, tableFormat, viewDataSetTitles);
              if(!selectedTransformPresentation) throw new Error('The native transformed graph presentation is unsupported.');
            }
            selectedMixedGraphPlan = selectedSourceLineagePlan && chosenGraph
              ? await verifiedMixedGraphPlan(chosenGraph, dataSheetId, tableInfo, dataSetTitles,
                  viewDataSetIds)
              : null;
            if(selectedMixedGraphPlan?.kind === 'dose-response'
              || selectedMixedGraphPlan?.kind === 'decay'){
              selectedNativeFitRecipe = selectedMixedGraphPlan.plan;
            }
            if(selectedSourceLineagePlan && !selectedMixedGraphPlan){
              sourceLineageProjectionIssue = 'The native source and derived plots do not have a verified Graphitix recomputation plan.';
            }
            const selectedOlsPlan = selectedMixedGraphPlan?.kind === 'ols'
              ? selectedMixedGraphPlan.plan : null;
            const sourceLineageGraphType = selectedSourceLineagePlan
              ? inferPrismSourceXYGraphType(binaryInfo, graphAssociation.sourcePlotIds) : '';
            prismPreferredGraphType = selectedNativeSurvivalGraphPlan ? 'survival'
              : selectedNativeRocGraphPlan ? 'roc'
              : selectedTransformPresentation ? selectedTransformPresentation.graphType
              : selectedOlsPlan ? selectedOlsPlan.graphType
              : selectedMixedGraphPlan ? 'scatter'
              : selectedSourceLineagePlan ? sourceLineageGraphType
              : (isPrismArchiveRocGraph(chosenGraph, binaryInfo)
                ? 'roc'
                : (binaryInfo
                  ? inferPrismPreferredGraphType(tableFormat, binaryInfo, chosenGraph, dataSetIds, dataSetTitles) : ''));
            prismPreferredPointMode = binaryInfo
              ? inferPrismPreferredPointMode(tableFormat, binaryInfo) : '';
            const columnGraphType = prismPreferredGraphType === 'roc' || ['strip', 'box', 'bar', 'violin','point'].includes(prismPreferredGraphType)
              ? prismPreferredGraphType : '';
            prismGraphTypeSource = selectedNativeSurvivalGraphPlan ? 'verified-native-survival-recomputed'
              : selectedNativeRocGraphPlan ? 'verified-native-roc-recomputed'
              : selectedMixedGraphPlan?.kind === 'dose-response'
              ? 'verified-native-4pl-recomputed'
              : selectedMixedGraphPlan?.kind === 'decay' ? 'verified-native-decay-recomputed'
              : selectedOlsPlan ? 'verified-native-ols-source-lineage'
              : selectedSourceLineagePlan && prismPreferredGraphType ? 'verified-native-source-lineage'
                : resolvePrismGraphTypeSource(tableFormat, binaryInfo, prismPreferredGraphType);
            // Result plots own their own appearance. Never assign a result UUID to Raw.
            const presentationIds = selectedFrequencyGraph ? [selectedFrequencyGraph.resultDatasetId] : viewDataSetIds;
            const presentationTitles = selectedFrequencyGraph ? [barPlan.presentation?.legend || ''] : viewDataSetTitles;
            const styleGraph = selectedTransformPresentation?.graph || presentationGraph;
            prismGraphBinary = prismBinarySummary(binaryInfo, styleGraph,
              presentationIds, presentationTitles, tableFormat, columnGraphType);
            prismStyle = prismGraphStyle(binaryInfo, styleGraph,
              presentationIds, presentationTitles, tableFormat, columnGraphType);
            if(prismPreferredGraphType === 'roc'){
              prismStyle = { ...prismStyle,
                legendVisible: typeof selectedNativeRocGraphPlan?.legendVisible === 'boolean'
                  ? selectedNativeRocGraphPlan.legendVisible : null };
            }
            const markerProfile = binaryInfo?.calibratedXYMarkerProfile;
            // Only ordinary source-only y_single owners with an exact
            // occurrence mapping receive the physical radius projection.
            if(document.formatVersion === '1-2-0' && tableFormat === 'xy'
              && tableInfo.dataFormat === 'y_single' && markerProfile?.component === prismPreferredGraphType
              && !selectedTransformGraph && !selectedMixedGraphPlan && !selectedSourceLineagePlan
              && !selectedFrequencyGraph && prismStyle?.seriesStyles?.length === markerProfile.series.length){
              const converted = prismStyle.seriesStyles.map(series=>{
                const match = markerProfile.series.find(item=>item.dataSetIndex === series.graphDataSetIndex
                  && String(item.plotObjectId) === String(series.plotObjectId) && item.nominal === series.symbolSize);
                const radius = prismCapabilities.projectCalibratedXYMarkerRadius(match?.nominal);
                return radius === null ? null : {...series,physicalMarkerRadius:radius};
              });
              if(converted.every(Boolean)){
                const legendObjects = binaryInfo.seriesLegendObjects;
                const completeLegend = markerProfile.component === 'line'
                  && legendObjects?.length === markerProfile.series.length
                  && markerProfile.series.every(series=>legendObjects.filter(item=>
                    item.dataSetIndex === series.dataSetIndex && String(item.plotObjectId) === String(series.plotObjectId)).length === 1);
                prismStyle = {...prismStyle,markerSizePolicy:'fixed',seriesStyles:converted,
                  ...(completeLegend ? {nativeLegendOccurrences:legendObjects} : {}),
                  ...(markerProfile.component === 'line' && binaryInfo.legendVisible === true
                    ? {legendLayout:completeLegend ? prismCapabilities.projectCalibratedXYLegendSample(binaryInfo.calibratedXYLegendGeometry?.rowPitchPx) : {matchMarkers:true}} : {})};
                const sampleOrigin=completeLegend && binaryInfo.calibratedXYLegendGeometry?.sampleOrigin;
                const frame=prismStyle.graphFrameGeometry;
                const plot=binaryInfo.graphObjectTree?.find(object=>object.kindCode===10)?.geometry?.rectTuple?.[2];
                if(sampleOrigin && frame?.legend && plot){
                  const x=(sampleOrigin[0]-plot[0])*frame.nativeScale.x;
                  const y=(sampleOrigin[1]-plot[1])*frame.nativeScale.y;
                  prismStyle={...prismStyle,graphFrameGeometry:{...frame,legend:{...frame.legend,
                    sampleAnchor:{gapX:Number((x-frame.plot.width).toFixed(4)),offsetY:Number(y.toFixed(4))}}}};
                }
              }
            }
            if((selectedTransformGraph && selectedVerifiedTransform.omittedPlotIds.length) || selectedMixedGraphPlan || selectedSourceLineagePlan){
              const derivedSeries = selectedOlsPlan
                ? projectPrismDerivedXYSeries(binaryInfo, chosenGraph, selectedOlsPlan,
                    viewDataSetIds, viewDataSetTitles)
                : selectedSourceLineagePlan ? selectedSourceLineageSeries
                  : projectPrismDerivedXYSeries(binaryInfo, chosenGraph,
                      selectedVerifiedTransform, viewDataSetIds, viewDataSetTitles);
              if(derivedSeries){
                prismStyle = { ...prismStyle, ...derivedSeries };
                prismGraphBinary = { ...prismGraphBinary,
                  seriesStyles: derivedSeries.seriesStyles,
                  seriesPlotTypes: derivedSeries.seriesPlotTypes,
                  seriesConnections: derivedSeries.seriesConnections };
              }else if(selectedSourceLineagePlan){
                sourceLineageProjectionIssue = 'The native source plots could not be projected completely onto the editable XY datasets.';
              }
            }
            prismDebug('graph.binary', {
              graphSheetId,
              associationMethod: graphAssociation.method,
              recordCount: binaryInfo?.recordCount || 0,
              decodedAxes: !!binaryInfo?.axes,
              identifiedStyle: !!prismStyle,
              preferredGraphType: prismPreferredGraphType || ''
            });
          }
        }
        let rocSeries = null;
        if(graphAssociation.rocAnalysis && chosenGraph){
          const rocCandidates = (await Promise.all(dataSheetIds.map(async (candidateId, index) => {
            const candidateSheet = dataSheetsById.get(candidateId);
            const candidateTable = candidateSheet?.table || {};
            const candidateTitle = normalizePrismString(tableTitleSummaries[index]?.title || candidateSheet?.title || '');
            const candidateType = normalizePrismTableType(candidateTable?.format || '', candidateTable?.['@class'] || '');
            if(candidateType !== 'column' || !candidateTitle) return null;
            const candidateCsv = candidateId === dataSheetId
              ? dataCsv
              : await readProjectText(`data/tables/${candidateTable.uid}/data.csv`);
            if(candidateCsv == null) return null;
            const candidateRows = prismSourceModel.parseNativeCsvRows(candidateCsv);
            const candidateIds = Array.isArray(candidateTable.dataSets) ? candidateTable.dataSets : [];
            const candidateTitles = await Promise.all(candidateIds.map(readDataSetTitle));
            const candidateModel = canonicalizePrismArchiveTable({
              title: candidateTitle,
              tableInfo: candidateTable,
              rows: candidateRows,
              dataSetTitles: candidateTitles,
              dataSetInfos: await Promise.all(candidateIds.map(readDataSetInfo)),
              rowTitleInfo: await readDataSetInfo(candidateTable?.rowTitlesDataSet),
              xInfo: await readDataSetInfo(candidateTable?.xDataSet),
              viewDataSetIndexes: candidateIds.map((_, dataSetIndex) => dataSetIndex),
              xTitle: '',
              rowTitleLabel: ''
            });
            if(!Array.isArray(candidateModel.ySeries) || candidateModel.ySeries.length < 2) return null;
            return { candidateId, model: candidateModel };
          }))).filter(Boolean);
          const graphBinary = await readPrismArchiveGraphBinary(chosenGraph);
          const primaryModel = rocCandidates.find(entry => entry.candidateId === dataSheetId)?.model;
          rocSeries = resolvePrismRocSources(rocCandidates.map(entry => entry.model), primaryModel, graphBinary?.info).map(entry => ({
            label: entry.label,
            title: entry.title,
            ySeries: entry.model.ySeries
          }));
        }
        const canonicalModel = canonicalizePrismArchiveTable({
          title: sheetTitle,
          tableInfo,
          dateTimeConversion: sheet?.dateTimeConversion,
          documentFormatVersion: document?.formatVersion,
          prismVersion: document?.createdBy?.version,
          rows: filtered,
          dataSetTitles,
          dataSetInfos: await Promise.all(dataSetIds.map(readDataSetInfo)),
          rowTitleInfo: await readDataSetInfo(rowTitlesId),
          xInfo: await readDataSetInfo(xDataSetId),
          viewDataSetIndexes,
          xTitle,
          rowTitleLabel,
          graphType: prismPreferredGraphType || '',
          groupLayout: prismGraphBinary?.columnGroupLayout || '',
          graphTypeSource: prismGraphTypeSource,
          pointMode: prismPreferredPointMode || '',
          flipAxes: prismStyle?.flipAxes === true,
          columnRowsAsGroups: prismGraphBinary?.columnRowsAsGroups === true,
          nativePresentationIssue: chosenGraph && !selectedTransformGraph
            ? (sourceLineageProjectionIssue || prismNativeGraphPresentationIssue(
                tableFormat, selectedPrismBinaryInfo, barPlan?.presentation?.basis === 'rows' ? 'row-bars' : prismPreferredGraphType,
                selectedSourceLineagePlan ? graphAssociation.sourcePlotIds : (selectedNativeRocGraphPlan?.plotIds || null),
                selectedMixedGraphPlan?.plan?.recomputedPlotIds || [], selectedNativeRocGraphPlan,
                tableInfo?.dataFormat || '')) : '',
          categoricalRowsAsObservations: prismGraphBinary?.categoricalRowsAsObservations === true,
          rocSeries
        });
        const canonicalBuilt = buildCanonicalPrismImport(canonicalModel, options.componentKey);
        const selectedTransformComputation = selectedTransformGraph && canonicalBuilt.meta?.supported !== false
          ? prismRawTransformComputation(canonicalBuilt, selectedVerifiedTransform) : null;
        const selectedTransformPlan = selectedTransformComputation
          ? { ...selectedVerifiedTransform, computation: selectedTransformComputation } : null;
        if(selectedTransformGraph && !selectedTransformPlan) throw new Error('The native transform cannot be mapped to its numeric source roles.');
        bindPrismObservationLabels(prismStyle, canonicalModel);
        const boundAnalyses = prismAnalyses?.forTable(
          prismAnalysisDefinitions, dataSheetId, viewDataSetIds,
          options.prismAnalysisId || '',
          canonicalBuilt.meta?.tableFormat === 'single' && chosenGraph
            ? { presentation: selectedPrismBinaryInfo?.comparisonPresentation, graph: chosenGraph }
            : null
        ) || { analyses: [], preferred: null };
        const excludedForAnalysis = canonicalBuilt?.exclusions || null;
        // Eligibility is evaluated against the actual imported source matrix,
        // not just a parameter-only native analysis. A grouped Row Statistics
        // recipe uses the UUID/row source-cell map; single-column recipes keep
        // their existing Box and descriptive validation paths.
        const candidate = boundAnalyses.preferred;
        const importedTableFormat = canonicalBuilt.meta?.tableFormat;
        let preferredAnalysis = null;
        if(candidate && canonicalBuilt.meta?.component === 'box'){
          const recipeType = candidate.settings?.type;
          if(recipeType === 'rowStatistics' && importedTableFormat === 'grouped'){
            if(prismAnalyses.bindRowStatisticsSource(candidate, {
              dataSheetId, datasetIds: dataSetIds,
              sourceCellMap: canonicalBuilt.meta?.prismSourceMap
            }, canonicalBuilt.rows)) preferredAnalysis = candidate;
          }else if(candidate.engine === 'box' && (importedTableFormat === 'single'
            || (importedTableFormat === 'grouped' && candidate.analysisClass === 'TWO_WAY_ANOVA'))){
            preferredAnalysis = prismAnalyses.eligibleBoxPreference(boundAnalyses,canonicalBuilt.rows,excludedForAnalysis,null,
              {groupedConditions:canonicalBuilt.meta?.groupedReplicatesPerGroup});
          }else if(importedTableFormat === 'single'){
            if(candidate.engine === 'dataViews'
              && ['descriptiveStatistics','columnStatistics'].includes(recipeType)
              && Shared.dataTransforms?.applyTransform?.(canonicalBuilt.rows,
                candidate.settings, { sourceExclusions: excludedForAnalysis })?.ok === true){
              preferredAnalysis = candidate;
            }
          }
        }
        let prismMeta = options.prismTableOnly === true ? markPrismDataOnly(canonicalBuilt.meta) : canonicalBuilt.meta || null;
        if(barPlan && prismMeta?.supported !== false){
          prismMeta = { ...prismMeta,
            component: 'hist', kind: 'hist', supported: true,
            graphType: selectedFrequencyGraph ? 'histogram' : 'row-bars',
            graphTypeSource: selectedFrequencyGraph ? 'recomputed-frequency-analysis' : 'ordinal-source-bars',
            adapter: selectedFrequencyGraph ? 'prism-source-frequency' : 'prism-source-row-bars'
          };
        }
        if(selectedTransformGraph && prismMeta){
          prismMeta = { ...prismMeta,
            component: selectedTransformPresentation.component,
            kind: selectedTransformPresentation.component === 'box' ? 'column' : selectedTransformPresentation.component,
            graphType: selectedTransformPresentation.graphType,
            graphTypeSource: selectedVerifiedTransform.transform.target === 'x' ? 'recomputed-x-transform' : 'recomputed-transform',
            partialNativePresentation: selectedVerifiedTransform.omittedPlotIds.length > 0,
            unsupportedOverlayReason: selectedVerifiedTransform.omittedPlotIds.length
              ? 'Prism nonlinear fit curves are retained but not imported as computed Graphitix results.' : ''
          };
        }else if(selectedSourceLineagePlan && prismMeta){
          prismMeta = { ...prismMeta,
            partialNativePresentation: selectedSourceLineagePlan.omittedPlotIds.length > 0 && !selectedMixedGraphPlan,
            unsupportedOverlayReason: selectedSourceLineagePlan.omittedPlotIds.length && !selectedMixedGraphPlan
              ? 'Prism analysis result plots remain in the native file because no verified Graphitix recomputation plan is available.' : ''
          };
        }
        if(selectedMixedGraphPlan?.kind === 'ols' && selectedMixedGraphPlan.plan.deferredNativeOutputs.length && prismMeta){
          prismMeta = { ...prismMeta, importLimitations: [...(prismMeta.importLimitations || []), NATIVE_OLS_REPORT_LIMITATION] };
        }
        if(selectedNativeSurvivalGraphPlan && prismMeta){
          prismMeta = { ...prismMeta,
            component: 'survival', kind: 'survival', supported: true,
            graphType: 'survival', graphTypeSource: 'verified-native-survival-recomputed',
            prismNativeSurvivalGraphPlan: {
              analysisId: selectedNativeSurvivalGraphPlan.analysisId,
              resultSheetId: selectedNativeSurvivalGraphPlan.resultSheetId,
              sourceDatasetIds: selectedNativeSurvivalGraphPlan.sourceDatasetIds.slice(),
              resultDatasetIds: selectedNativeSurvivalGraphPlan.resultDatasetIds.slice(),
              plotIds: selectedNativeSurvivalGraphPlan.plotIds.slice(),
              settings: { ...selectedNativeSurvivalGraphPlan.settings }
            }
          };
        }
        if(selectedNativeRocGraphPlan && prismMeta){
          prismMeta = { ...prismMeta,
            nativeLineageStatus: 'analysis-derived',
            nativeSourceTableOwners: [selectedNativeRocGraphPlan.sourceTableUid],
            nativeAnalysisUids: [selectedNativeRocGraphPlan.analysisId],
            referenceLineVisible: selectedNativeRocGraphPlan.referenceLineVisible
          };
        }
        const importNativeCorrelation = !!selectedDerivedHeatmap
          && (options.componentKey === 'heatmap' || options.inspectPrismOnly === true);
        // The native graph identity is independent of the source projection
        // and of whether its drawing records have an ordinary style adapter.
        // Retain the actual result graph for analysis-derived views, not an
        // empty association or a graph whose inputs are the raw observations.
        const nativeGraphSheetId = importNativeCorrelation ? selectedDerivedHeatmap.graphId : graphSheetId;
        const nativeGraph = nativeGraphSheetId
          ? graphSheets.find(graph => graph.id === nativeGraphSheetId) || null : null;
        const nativeGraphResolution = nativeGraph && prismSourceIndex && prismSourceModel?.resolveGraphInputs
          ? prismSourceModel.resolveGraphInputs(prismSourceIndex, nativeGraph.id) : null;
        const graphDatasetIds = Array.isArray(nativeGraphResolution?.orderedDatasetUids)
          ? nativeGraphResolution.orderedDatasetUids.slice()
          : (Array.isArray(nativeGraph?.inputDataSets)
            ? nativeGraph.inputDataSets.map(prismInputDataSetId) : []);
        if(importNativeCorrelation && nativeGraph){
          const graphBinary = await readPrismArchiveGraphBinary(nativeGraph);
          if(graphBinary) prismGraphBinaryBytes = graphBinary.bytes.slice();
        }
        // Import ALL original observations; the Prism result is a linked graph view,
        // never a replacement for the 43k-row editable source dataset.
        if(importNativeCorrelation){
          prismMeta = {
            ...prismMeta,
            component: 'heatmap', kind: 'heatmap', supported: true,
            adapter: `prism-${selectedDerivedHeatmap.method}-source`,
            graphType: 'heatmap', graphTypeSource: 'recomputed-analysis-source'
          };
        }
        if(prismMeta){
          prismMeta.importLimitations = [...(prismMeta.importLimitations || []),
            ...prismGraphAppearanceLimitations(selectedPrismBinaryInfo, prismMeta.component,
              selectedNativeRocGraphPlan)];
          if(prismStyle?.datasetPresentation){
            prismMeta.prismDatasetPresentation = normalizePrismDatasetPresentation(prismStyle.datasetPresentation);
          }
        }
        applyPrismXYPresentation(prismMeta, prismGraphBinary, viewDataSetIds);
        if(selectedNativeFitRecipe?.modelId === 'onePhaseDecay'
          && selectedNativeFitRecipe.datasetIds.length === viewDataSetIds.length
          && selectedNativeFitRecipe.datasetIds.every((id, i) => id === viewDataSetIds[i])
          && prismMeta?.adapter === 'scatter-grouped'){
          // A native point plot over three replicate columns must not become
          // a summary of means merely because another plot is a fitted curve.
          const presentation = prismMeta.prismDatasetPresentation;
          if(Array.isArray(presentation) && presentation.length === 1){
            prismMeta.prismDatasetPresentation = presentation.map(item => ({
              ...item, xyPresentation: 'individual'
            }));
            prismMeta.prismXYPresentation = ['individual'];
          }
        }
        if(prismStyle && canonicalBuilt.meta?.tableFormat === 'single'){
          const comparison = prismAnalyses?.projectComparisonPresentation(
            selectedPrismBinaryInfo?.comparisonPresentation, chosenGraph, preferredAnalysis);
          if(comparison) prismStyle.comparisonPresentation = comparison;
        }
        applyPrismCategoricalSummaryPresentation(prismMeta, prismStyle);
        const prismSemanticShadow = options.inspectPrismOnly === true
          && options.prismSemanticShadow === true
          ? await inspectPrismSemanticShadow({ sourceBytes: buffer,
            graphBytes: prismGraphBinaryBytes, graphSheetId: nativeGraphSheetId,
            binaryInfo: selectedPrismBinaryInfo, sourceIndex: prismSourceIndex,
            document, style: prismStyle, meta: prismMeta, viewDatasetIds: viewDataSetIds })
          : null;
        let importRows = canonicalBuilt.rows || [];
        const prismExclusions = canonicalBuilt.exclusions || null;
        prismDebug('archive.canonical', {
          tableType: canonicalModel.tableType,
          dataFormat: canonicalModel.dataFormat,
          component: prismMeta?.component || '',
          adapter: prismMeta?.adapter || '',
          supported: prismMeta?.supported !== false,
          rows: importRows.length
        });
        const prismGraphAssociation = selectedFrequencyGraph ? {
          status: 'matched', method: 'analysis-result-dataset-uuid',
          graphSheetId: selectedFrequencyGraph.graphId,
          analysisId: selectedFrequencyGraph.analysisId,
          sourceSheetId: dataSheetId
        } : importNativeCorrelation ? {
          status: 'matched', method: 'analysis-result-dataset-uuid',
          graphSheetId: selectedDerivedHeatmap.graphId,
          analysisId: selectedDerivedHeatmap.analysisId,
          resultSheetId: selectedDerivedHeatmap.resultSheetId
        } : {
          status: chosenGraph ? 'matched' : 'unmatched',
          method: graphAssociation.method,
          reason: graphAssociation.reason || (subsetGraphUnsupported ? 'graph-view-uses-unrepresentable-dataset-subset' : ''),
          ignoredDerivedDataSetIds: graphAssociation.ignoredDerivedDataSetIds || [],
          graphSheetId
        };
        const prismHeatmapPresentation = importNativeCorrelation ? {
          view: 'corr-columns', method: selectedDerivedHeatmap.method, showValues: true,
          // Compute native hypothesis reports without adding significance symbols
          // to a graph whose Prism appearance does not request them.
          computeInference: true, showValuesUserOverride: true,
          showSignificance: false, significanceCorrection: 'none',
          correlationConfidenceLevel: selectedDerivedHeatmap.confidenceLevel,
          excludeIncompleteRows: selectedDerivedHeatmap.excludeIncompleteRows,
          decimals: 2,
          colors: { negative: '#ff0000', zero: '#ffffff', positive: '#0000ff' },
          valueScale: { min: -1, max: 1 },
          clustering: { rows: { enabled: false, showDendrogram: false },
            columns: { enabled: false, showDendrogram: false }, linkage: 'average' },
          title: selectedDerivedHeatmap.graphTitle || `${selectedDerivedHeatmap.method === 'pearson' ? 'Pearson' : 'Spearman'} correlation`
        } : null;
        const prismAnalysisProvenance = importNativeCorrelation ? {
          sourceFormat: 'prism', mode: 'analysis-result-linked-source',
          analysisId: selectedDerivedHeatmap.analysisId,
          resultViewId: selectedDerivedHeatmap.resultViewId,
          resultSheetId: selectedDerivedHeatmap.resultSheetId,
          resultTableId: selectedDerivedHeatmap.resultTableId,
          sourceSheetId: dataSheetId, graphId: selectedDerivedHeatmap.graphId,
          method: selectedDerivedHeatmap.method,
          correlationConfidenceLevel: selectedDerivedHeatmap.confidenceLevel,
          excludeIncompleteRows: selectedDerivedHeatmap.excludeIncompleteRows,
          computation: 'graphitix-from-original-observations',
          // Persist the source content identity rather than a temporary AG Grid stamp.
          // This also supports imports completed for inactive owner tabs.
          sourceContentSignature: Shared.hot?.computeSourceContentSignature?.(importRows) || null,
          sourceRows: importRows.length - 1,
          sourceColumns: selectedDerivedHeatmap.columnLabels.length,
          rowLabels: selectedDerivedHeatmap.rowLabels.slice(),
          columnLabels: selectedDerivedHeatmap.columnLabels.slice(),
          // Deliberately no Prism result matrix: Heatmap computes correlations
          // from the original imported observations and saved parameters.
        } : null;
        tracePrism('decoded', {
          format: 'prism',
          tableId: dataSheetId,
          tableTitle: sheetTitle,
          component: prismMeta?.component || '',
          graphType: prismMeta?.graphType || prismPreferredGraphType || '',
          association: prismGraphAssociation,
          decodedGroups: prismStyleGroups(prismStyle),
          parameters: summarizePrismStyle(prismStyle)
        });
        if(!prismMeta){
          prismMeta = prismTables.find(table => table.id === dataSheetId)?.prismMeta || null;
        }
        if(options.inspectPrismOnly === true){
          return {
            prismMeta,
            prismProjectNotes,
            prismAnalyses: boundAnalyses.analyses,
            prismNativeAnalysisDescriptors: prismAnalysisDefinitions,
            prismPreferredAnalysis: preferredAnalysis,
            prismTableId: dataSheetId,
            prismGraphId: nativeGraphSheetId || '',
            prismTableTitle: sheetTitle || '',
            prismTables,
            prismNativeTableViews,
            prismNativeGraphInventory,
            prismImportViews,
            ...(selectedTransformPlan ? { prismDerivedGraphPlan: clonePrismProjection(selectedTransformPlan) } : {}),
            ...(barPlan ? { prismHistogramPlan: clonePrismProjection(barPlan) } : {}),
            ...(selectedNativeFitRecipe ? { prismNativeFitRecipe: clonePrismProjection(selectedNativeFitRecipe) } : {}),
            ...(selectedMixedGraphPlan?.kind === 'ols' ? {prismNativeOlsGraphPlan:clonePrismProjection(selectedMixedGraphPlan.plan)} : {}),
            prismTableCount: prismTables.length,
            prismGraphBinary,
            prismDocumentProfile,
            prismStyle,
            prismGraphAssociation,
            ...(prismSemanticShadow ? { prismSemanticShadow } : {}),
            ...(importNativeCorrelation ? { prismHeatmapPresentation, prismAnalysisProvenance } : {})
          };
        }
        if(prismMeta?.supported === false){
          throw new Error(prismMeta.unsupportedReason || 'This Prism table is not supported by Graphitix.');
        }
        if(!importRows.length){
          throw new Error('Prism table contained no importable data');
        }
        const result = await applyRows(importRows, { delimiter });
        if(result && prismMeta){
          result.prismMeta = prismMeta;
          if(prismExclusions){
            result.prismExclusions = prismExclusions;
          }
        }
        if(result){
          result.prismAnalyses = boundAnalyses.analyses;
          result.prismNativeAnalysisDescriptors = prismAnalysisDefinitions;
          result.prismProjectNotes = prismProjectNotes;
          result.prismPreferredAnalysis = preferredAnalysis;
          result.prismTableId = dataSheetId;
          result.prismGraphId = nativeGraphSheetId || '';
          result.prismTableTitle = sheetTitle || '';
          result.prismTables = prismTables;
          result.prismNativeTableViews = prismNativeTableViews;
          result.prismNativeGraphInventory = prismNativeGraphInventory;
          result.prismTableCount = prismTables.length;
          result.prismImportViews = prismImportViews;
          if(selectedTransformPlan) result.prismDerivedGraphPlan = clonePrismProjection(selectedTransformPlan);
          if(barPlan) result.prismHistogramPlan = clonePrismProjection(barPlan);
          if(selectedNativeFitRecipe) result.prismNativeFitRecipe = clonePrismProjection(selectedNativeFitRecipe);
          if(selectedMixedGraphPlan?.kind === 'ols') result.prismNativeOlsGraphPlan = clonePrismProjection(selectedMixedGraphPlan.plan);
          result.prismGraphAssociation = prismGraphAssociation;
          result.prismDocumentProfile = prismDocumentProfile;
          result.prismGraphBinaryBytes = prismGraphBinaryBytes;
          result.prismSourceBinding = {
            sourceFormat: 'prism',
            ...(!nativeGraphSheetId&&canonicalBuilt.sourceTable&&prismSourceModel.supportsEditableSourceFormat(tableFormat,String(tableInfo?.dataFormat||''))
              && !selectedFrequencyGraph&&!selectedTransformGraph&&!importNativeCorrelation ? {sourceTableOnly:true}:{}),
            ...(selectedFrequencyGraph ? { derivedFrequency: {
              analysisId: selectedFrequencyGraph.analysisId,
              graphId: selectedFrequencyGraph.graphId,
              sourceDatasetIds: selectedFrequencyGraph.sourceDatasetIds.slice(),
              resultDatasetId: selectedFrequencyGraph.resultDatasetId
            } } : {}),
            ...(selectedTransformGraph ? { derivedTransform: {
              analysisId: selectedVerifiedTransform.transformAnalysisId,
              graphId: selectedVerifiedTransform.graphId,
              omittedPlotIds: selectedVerifiedTransform.omittedPlotIds.slice()
            } } : {}),
            dataSheetId,
            tableId,
            sourceContentSignature: Shared.hot?.computeSourceContentSignature?.(importRows) || null,
            datasetIds: dataSetIds.slice(),
            viewDatasetIds: viewDataSetIds.slice(),
            xDatasetId: xDataSetId,
            rowTitlesDatasetId: rowTitlesId,
            graphId: nativeGraphSheetId || '',
            graphDatasetIds: graphDatasetIds.slice(),
            graphPlotIds: nativeGraphResolution?.inputs?.map(input => input.plotId ?? null) || [],
            nativePlotStyles: prismStyle?.nativePlotStyles || [],
            sourceCellMap: prismMeta?.prismSourceMap || null,
            tableType: tableFormat,
            dataFormat: String(tableInfo?.dataFormat || '')
          };
          result.prismSourceTable = canonicalBuilt.sourceTable;
          result.prismSourceBytes = buffer;
        }
        if(result){
          if(importNativeCorrelation){
            result.prismHeatmapPresentation = prismHeatmapPresentation;
            result.prismAnalysisProvenance = prismAnalysisProvenance;
          }
          result.prismGraphBinary = prismGraphBinary;
        }
        if(result && prismStyle){
          result.prismStyle = prismStyle;
        }
        await finalizeImport(result);
        if(importCompletionAccepted){
          renameActiveTabForImport(file, result, options);
        }
        prismDebug('import.complete', { rows: result?.rows || 0, cols: result?.cols || 0 });
        return result;
      }catch(err){
        tracePrism('failed', { format: 'prism', message: err?.message || String(err) });
        cancelImportTransaction();
        notifyError(options, 'Failed to import Prism file', err);
        return null;
      }
    }
    if(dispatchKind === 'tabular-text' || dispatchKind === 'spreadsheet'){
      try{
        const transaction = importTransaction;
        const isCurrent = () => transaction ? isImportTransactionCurrent(transaction) : isExpectedOwnerCurrent();
        const parsed = await readTabularFileRows(file, inputEl, options);
        if(!isCurrent()){
          cancelImportTransaction();
          return null;
        }
        const filtered = prepareTabularRows(parsed?.rows || []);
        debugLog('openFile.rows', {
          rows: filtered.length,
          cols: filtered[0]?.length || 0,
          delimiter: parsed?.delimiter || '',
          sheetName: parsed?.sheetName || ''
        }, debugLabel);
        const result = await applyRows(filtered, { delimiter: parsed?.delimiter || ',', sheetName: parsed?.sheetName || '' });
        await finalizeImport(result);
        if(!importCompletionAccepted){ return null; }
        renameActiveTabForImport(file, result, options);
        debugLog('openFile.complete', { rows: result?.rows || 0, cols: result?.cols || 0 }, debugLabel);
        return result;
      }catch(err){
        const stale = !isExpectedOwnerCurrent() || (importTransaction
          && Shared.hot?.isOwnerProjectionTransactionCurrent?.(importTransaction) !== true);
        cancelImportTransaction();
        if(stale){ return null; }
        notifyError(options, dispatchKind === 'spreadsheet' ? 'Failed to import spreadsheet' : 'Failed to import text file', err);
        return null;
      }
    }
    notifyError(options, `Unsupported file format: ${ext}`);
    return null;
  };

  // A programmatic Welcome dispatch must resolve the import it actually
  // started, not the next completion event emitted by a reused input.
  const dispatchedImports = new WeakMap();
  tableImport.dispatchSelectedFile = async function dispatchSelectedFile(inputEl, ownerTabId){
    if(dispatchedImports.has(inputEl)) throw new Error('An import dispatch is already in progress.');
    const request = { ownerTabId, completion: null };
    dispatchedImports.set(inputEl, request);
    try {
      inputEl.dispatchEvent(new Event('change', { bubbles: true }));
      if(!request.completion) throw new Error('The component did not accept the selected file.');
      return request.completion;
    } finally {
      dispatchedImports.delete(inputEl);
    }
  };

  tableImport.openFile = function openFile(inputEl, options = {}){
    const request = dispatchedImports.get(inputEl);
    if(!request) return runFileImport(inputEl, options);
    if(!request.completion){
      const ownerTabId = Shared.hot?.resolveTableTabId?.({ hotInstance: options.hot, allowMissingOwner: true });
      request.completion = ownerTabId === request.ownerTabId
        ? runFileImport(inputEl, options)
        : Promise.reject(new Error('The import editor no longer belongs to the selected workspace.'));
    }
    return request.completion;
  };

  async function runFileImport(inputEl, options = {}){
    // The input element is shared UI projection and can be reused by another
    // tab while this import awaits FileReader/ZIP decoding. Snapshot its
    // transaction-specific selection synchronously, before the first await.
    const file = inputEl?.files?.[0] || null;
    const importOptions = {
      ...options,
      prismTableId: options.prismTableId ?? inputEl?.dataset?.prismTableId ?? '',
      prismGraphId: options.prismGraphId ?? inputEl?.dataset?.prismGraphId ?? '',
      prismAnalysisId: options.prismAnalysisId ?? inputEl?.dataset?.prismAnalysisId ?? '',
      prismBatchRoot: options.prismBatchRoot === true || inputEl?.dataset?.prismBatchRoot === 'true',
      suppressPrismBatch: options.suppressPrismBatch === true || inputEl?.dataset?.suppressPrismBatch === 'true',
      prismTableOnly: options.prismTableOnly === true || inputEl?.dataset?.prismTableOnly === 'true'
    };
    const dispatchKind = tableImport.getDispatchKind(getFileExtension(file));
    if((dispatchKind === 'prism' || dispatchKind === 'pzfx') && importOptions.prismTableOnly && importOptions.prismGraphId){
      throw new Error('A Prism source-table-only selection cannot also select a native graph.');
    }
    const ownerTabId = Shared.hot?.resolveTableTabId?.({ hotInstance: importOptions.hot, allowMissingOwner: true });
    if((dispatchKind === 'tabular-text' || dispatchKind === 'spreadsheet') && ownerTabId){
      importOptions.importOwnerTabId = ownerTabId;
    }
    const ownerToken = ['prism', 'pzfx'].includes(getFileExtension(file)) && importOptions.inspectPrismOnly !== true
      ? prismImportOwnerCapture?.(importOptions) || null
      : null;
    // Own the complete import promise, including source retention and every
    // dependent view. Welcome imports already hold this same barrier before
    // their first owner is created; direct component imports acquire it here.
    const prismDocuments = global.Main?.prismDocuments;
    const activePrismImport = global.Main?.session?.workspaceState?.prismImportOperation;
    const importOperation = ownerToken && !activePrismImport
      ? prismDocuments?.beginImportOperation?.(file) || null : null;
    let result = null;
    let progressHandle = null;
    try{
      result = await openFileCore(inputEl, importOptions, () => {
        progressHandle = Shared.loadingOverlay?.beginTableImportProgress?.(importOptions.hot, ownerTabId) || null;
      });
      const hasPrismWorkspaceCandidates = result?.prismNativeTableViews?.length
        || result?.prismImportViews?.length
        || result?.prismTables?.length;
      if(hasPrismWorkspaceCandidates){
        result.prismWorkspaceImport = tableImport.planPrismWorkspaceImport(result);
      }
      if(result && ['prism', 'pzfx'].includes(getFileExtension(file)) && prismImportResultHandler){
        try{
          const retention = await prismImportResultHandler(file, result, {
            inputEl,
            options: importOptions,
            ownerToken,
            sourceContext: prismSourceContexts.get(file) || null,
            sourceBytes: result.prismSourceBytes || null
          });
          if(retention){ result.prismSourceRetention = retention; }
          if(retention && (prismImportTraceEnabled || importOptions.prismImportTrace === true)){
            console.info('[Graphitix Prism import trace]', { event: 'source-retention', file: file.name, ...retention });
          }
        }catch(handlerError){
          // Source retention is an additional editing capability; failure to
          // retain it must not turn a successful data import into a failure.
          console.warn('Prism source binding was not retained.', {
            code: handlerError?.code || '',
            message: handlerError?.message || String(handlerError)
          });
        }
      }
      if(result){
        delete result.prismSourceBytes;
        delete result.prismGraphBinaryBytes;
        delete result.prismOriginalStyle; // native copy is now source-owned
      }
      const tables = Array.isArray(result?.prismTables) ? result.prismTables : [];
      const views = Array.isArray(result?.prismImportViews) ? result.prismImportViews : [];
      const requestedId = importOptions.prismTableId;
      if(result && result.prismImportAccepted !== false
        && result.prismSourceRetention?.reason !== 'import-owner-changed'
        && (views.length > 1 || tables.length > 1)
        && (!requestedId || importOptions.prismBatchRoot)
        && importOptions.suppressPrismBatch !== true && prismBatchHandler){
        const batch = await prismBatchHandler(file, result, { inputEl, options: importOptions });
        if(batch?.status === 'cancelled'){
          prismDocuments?.abortImportOperation?.(importOperation || activePrismImport);
          result = null;
          return null;
        }
        if (batch?.status !== 'completed') {
          throw new Error('Prism import batch did not complete.');
        }
      }
      return result;
    }catch(err){
      if (importOperation) prismDocuments.abortImportOperation(importOperation);
      throw err;
    }finally{
      if(progressHandle){ Shared.loadingOverlay?.hide?.(progressHandle); }
      if (importOperation) prismDocuments.endImportOperation(importOperation);
    }
  }

  if(global.document){
    if(global.document.readyState === 'loading'){
      global.document.addEventListener('DOMContentLoaded', () => tableImport.applyFormatMetadata(global.document), { once: true });
    }else{
      tableImport.applyFormatMetadata(global.document);
    }
  }

  tableImport.handlePaste = async function handlePaste(event, hot, options = {}){
    const debugLabel = options.debugLabel || 'tableImport';
    if(!event){
      return null;
    }
    event.preventDefault();
    event.stopPropagation();
    const clipboardOutlineToken = Shared.hot?.captureClipboardOutlineToken?.() || null;
    let clearedHighlight = false;
    const clearCopyHighlight = (stage)=>{
      if(clearedHighlight){
        return;
      }
      const reason = stage || 'tableImport.handlePaste';
      if(Shared.hot && typeof Shared.hot.clearClipboardOutline === 'function'){
        Shared.hot.clearClipboardOutline(hot, reason, clipboardOutlineToken);
      }else if(Shared.hot && typeof Shared.hot.clearCopyHighlight === 'function'){
        Shared.hot.clearCopyHighlight(hot, reason, clipboardOutlineToken);
      }else if(hot && typeof hot.__hotClearClipboardOutline === 'function'){
        hot.__hotClearClipboardOutline(reason);
      }else if(hot && typeof hot.__hotClearCopyHighlight === 'function'){
        hot.__hotClearCopyHighlight(reason);
      }
      clearedHighlight = true;
    };
    try{
      const clipboardPayload = await getClipboardPayloadFromEvent(event);
      const text = clipboardPayload?.text || '';
      if(!text){
        return null;
      }
      const delimiter = clipboardPayload?.delimiter || detectDelimiter(text, options.delimiter);
      const rows = normalizeDecimalSeparators(parseDelimitedText(text, delimiter), delimiter);
      const filtered = filterRows(rows);
      if(!filtered.length){
        return null;
      }
      const selection = options.selection || (hot && typeof hot.getSelectedLast === 'function' ? hot.getSelectedLast() : null);
      const startRow = options.startRow ?? (selection ? selection[0] : 0);
      const startCol = options.startCol ?? (selection ? selection[1] : 0);
      const shouldPreserveExisting = options.preserveExisting === true;
      const processOptions = cloneOptions(options, { startRow, startCol, delimiter });
      if(shouldPreserveExisting){
        processOptions.preserveExisting = true;
      }
      const undoManager = Shared.undoManager;
      const snapshotThreshold = typeof options.snapshotCellThreshold === 'number'
        ? options.snapshotCellThreshold
        : (typeof tableImport.snapshotCellThreshold === 'number'
          ? tableImport.snapshotCellThreshold
          : DEFAULT_SNAPSHOT_CELL_THRESHOLD);
      const expectFullReplace = startRow === 0
        && startCol === 0
        && processOptions.preserveExisting !== true
        && !options.selection
        && (!options.onRows || options.onRows === tableImport.processRows);
      // The shared full-table transaction already owns its Undo/Redo entry.
      // Only capture an independent clipboard snapshot for legacy adapters that
      // do not implement transactional loadData. A second entry would cause
      // duplicate Undo steps and mismatched owner data on replay.
      const usesFullTableTransaction = expectFullReplace && typeof hot?.loadData === 'function'
        && processOptions.recordUndo !== false;
      let snapshotBefore = null;
      if(expectFullReplace && hot && !usesFullTableTransaction){
        const totalRows = typeof hot.countSourceRows === 'function'
          ? hot.countSourceRows()
          : (typeof hot.countRows === 'function' ? hot.countRows() : filtered.length);
        const totalCols = typeof hot.countSourceCols === 'function'
          ? hot.countSourceCols()
          : (typeof hot.countCols === 'function' ? hot.countCols() : (filtered[0]?.length || 0));
        if(totalRows > 0 && totalCols > 0){
          const area = [0, 0, totalRows - 1, totalCols - 1];
          const captured = tableImport.captureHotSnapshot(hot, {
            area,
            maxCells: snapshotThreshold,
            debugLabel: `${debugLabel}.snapshotBefore`
          });
          if(captured && captured.kind === 'area'){
            snapshotBefore = captured;
          }
        }
      }
      const result = tableImport.processRows(filtered, hot, processOptions);
      const changeSet = Array.isArray(result?.changes) ? result.changes : [];
      const isFullReplace = result?.fullReplace === true;
      const hasStructureChange = !isFullReplace && !!(result?.insertedRows || result?.insertedCols || (typeof result?.previousMinRows === 'number' && typeof result?.nextMinRows === 'number' && result.previousMinRows !== result.nextMinRows) || (typeof result?.previousMinCols === 'number' && typeof result?.nextMinCols === 'number' && result.previousMinCols !== result.nextMinCols));
      if(!isFullReplace && (changeSet.length || hasStructureChange) && undoManager && typeof undoManager.record === 'function'){
        const scope = options.scope || inferHotScope(hot, debugLabel);
        const label = `tableImport:${debugLabel}:paste`;
        undoManager.record({
          label,
          scope,
          sourceHistory: true,
          undo(){
            if(!hot){
              return false;
            }
            const revertChanges = changeSet.map(cell => [cell.row, cell.col, cell.oldValue != null ? cell.oldValue : '']);
            const rowsInserted = result?.insertedRows;
            const colsInserted = result?.insertedCols;
            const previousMinRows = result?.previousMinRows;
            const previousMinCols = result?.previousMinCols;
            const canAlter = typeof hot.alter === 'function';
            if(typeof hot.batch === 'function'){
              hot.batch(()=>{
                if(revertChanges.length && typeof hot.setDataAtCell === 'function'){
                  hot.setDataAtCell(revertChanges, 'UndoRedo.tableImport.handlePaste.undo');
                }
                if(rowsInserted?.amount && canAlter){
                  const removeIndex = typeof rowsInserted.removeIndex === 'number'
                    ? rowsInserted.removeIndex
                    : rowsInserted.index;
                  if(typeof removeIndex === 'number'){
                    hot.alter('remove_row', removeIndex, rowsInserted.amount, 'UndoRedo.tableImport.handlePaste.undo');
                  }
                }
                if(colsInserted?.amount && canAlter){
                  const removeIndex = typeof colsInserted.removeIndex === 'number'
                    ? colsInserted.removeIndex
                    : colsInserted.index;
                  if(typeof removeIndex === 'number'){
                    hot.alter('remove_col', removeIndex, colsInserted.amount, 'UndoRedo.tableImport.handlePaste.undo');
                  }
                }
              });
            }else{
              if(revertChanges.length && typeof hot.setDataAtCell === 'function'){
                hot.setDataAtCell(revertChanges, 'UndoRedo.tableImport.handlePaste.undo');
              }
              if(rowsInserted?.amount && canAlter){
                const removeIndex = typeof rowsInserted.removeIndex === 'number'
                  ? rowsInserted.removeIndex
                  : rowsInserted.index;
                if(typeof removeIndex === 'number'){
                  hot.alter('remove_row', removeIndex, rowsInserted.amount, 'UndoRedo.tableImport.handlePaste.undo');
                }
              }
              if(colsInserted?.amount && canAlter){
                const removeIndex = typeof colsInserted.removeIndex === 'number'
                  ? colsInserted.removeIndex
                  : colsInserted.index;
                if(typeof removeIndex === 'number'){
                  hot.alter('remove_col', removeIndex, colsInserted.amount, 'UndoRedo.tableImport.handlePaste.undo');
                }
              }
            }
            if((typeof previousMinRows === 'number' || typeof previousMinCols === 'number') && typeof hot.updateSettings === 'function'){
              const settingsPayload = {};
              if(typeof previousMinRows === 'number') settingsPayload.minRows = previousMinRows;
              if(typeof previousMinCols === 'number') settingsPayload.minCols = previousMinCols;
              hot.updateSettings(settingsPayload);
            }
            if(typeof hot.render === 'function'){
              hot.render();
            }
            if(typeof options.scheduleDraw === 'function'){
              options.scheduleDraw();
            }
            return true;
          },
          redo(){
            if(!hot){
              return false;
            }
            const applyChanges = changeSet.map(cell => [cell.row, cell.col, cell.newValue != null ? cell.newValue : '']);
            const rowsInserted = result?.insertedRows;
            const colsInserted = result?.insertedCols;
            const nextMinRows = result?.nextMinRows;
            const nextMinCols = result?.nextMinCols;
            const canAlter = typeof hot.alter === 'function';
            if(typeof hot.batch === 'function'){
              hot.batch(()=>{
                if(rowsInserted?.amount && canAlter){
                  const action = resolveRowInsertFromMeta(rowsInserted);
                  if(action){
                    hot.alter(action.action, action.index, rowsInserted.amount, 'UndoRedo.tableImport.handlePaste.redo');
                  }
                }
                if(colsInserted?.amount && canAlter){
                  const action = resolveColInsertFromMeta(colsInserted);
                  if(action){
                    hot.alter(action.action, action.index, colsInserted.amount, 'UndoRedo.tableImport.handlePaste.redo');
                  }
                }
                if(applyChanges.length && typeof hot.setDataAtCell === 'function'){
                  hot.setDataAtCell(applyChanges, 'UndoRedo.tableImport.handlePaste.redo');
                }
              });
            }else{
              if(rowsInserted?.amount && canAlter){
                const action = resolveRowInsertFromMeta(rowsInserted);
                if(action){
                  hot.alter(action.action, action.index, rowsInserted.amount, 'UndoRedo.tableImport.handlePaste.redo');
                }
              }
              if(colsInserted?.amount && canAlter){
                const action = resolveColInsertFromMeta(colsInserted);
                if(action){
                  hot.alter(action.action, action.index, colsInserted.amount, 'UndoRedo.tableImport.handlePaste.redo');
                }
              }
              if(applyChanges.length && typeof hot.setDataAtCell === 'function'){
                hot.setDataAtCell(applyChanges, 'UndoRedo.tableImport.handlePaste.redo');
              }
            }
            if((typeof nextMinRows === 'number' || typeof nextMinCols === 'number') && typeof hot.updateSettings === 'function'){
              const settingsPayload = {};
              if(typeof nextMinRows === 'number') settingsPayload.minRows = nextMinRows;
              if(typeof nextMinCols === 'number') settingsPayload.minCols = nextMinCols;
              hot.updateSettings(settingsPayload);
            }
            if(typeof hot.render === 'function'){
              hot.render();
            }
            if(typeof options.scheduleDraw === 'function'){
              options.scheduleDraw();
            }
            return true;
          }
        });
      }else if(isFullReplace && !usesFullTableTransaction && undoManager && typeof undoManager.record === 'function'){
        const totalRowsAfter = typeof hot?.countSourceRows === 'function'
          ? hot.countSourceRows()
          : (typeof hot?.countRows === 'function' ? hot.countRows() : (result?.nextMinRows || filtered.length));
        const totalColsAfter = typeof hot?.countSourceCols === 'function'
          ? hot.countSourceCols()
          : (typeof hot?.countCols === 'function' ? hot.countCols() : (filtered[0]?.length || 0));
        let snapshotAfter = null;
        if(totalRowsAfter > 0 && totalColsAfter > 0){
          const afterArea = [0, 0, totalRowsAfter - 1, totalColsAfter - 1];
          const capturedAfter = tableImport.captureHotSnapshot(hot, {
            area: afterArea,
            maxCells: snapshotThreshold,
            debugLabel: `${debugLabel}.snapshotAfter`
          });
          if(capturedAfter && capturedAfter.kind === 'area'){
            snapshotAfter = capturedAfter;
          }
        }
        if(snapshotBefore && snapshotAfter){
          const scope = options.scope || inferHotScope(hot, debugLabel);
          const label = `tableImport:${debugLabel}:pasteSnapshot`;
          undoManager.record({
            label,
            scope,
            sourceHistory: true,
            undo(){
              return tableImport.restoreHotSnapshot(hot, snapshotBefore, {
                debugLabel: `${debugLabel}.undoSnapshot`,
                minRows: result?.previousMinRows,
                minCols: result?.previousMinCols,
                scheduleDraw: options.scheduleDraw
              });
            },
            redo(){
              return tableImport.restoreHotSnapshot(hot, snapshotAfter, {
                debugLabel: `${debugLabel}.redoSnapshot`,
                minRows: result?.nextMinRows,
                minCols: result?.nextMinCols,
                scheduleDraw: options.scheduleDraw
              });
            }
          });
        }
      }
      return result;
    }finally{
      clearCopyHighlight('tableImport.handlePaste.finally');
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);

if(typeof module !== 'undefined' && module.exports){
  module.exports = (globalThis.Shared && globalThis.Shared.tableImport) || {};
}
