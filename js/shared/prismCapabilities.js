(function (global) {
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  const api = Shared.prismCapabilities = Shared.prismCapabilities || {};

  // A native analysis field has meaning only within its ordinary component
  // owner. Qualification of another recipe adds a profile, not global paths.
  const analysisOwners = Object.freeze({
    box: Object.freeze({
      id: 'box-analysis-transition',
      formatVersion: '1-2-0',
      allowSourceEdits: true,
      requireUnchangedCanonicalSource: false,
      fields: Object.freeze({}),
      transitionPathsByClass: Object.freeze({
        T_TESTS_AND_NONPARAMETRIC: Object.freeze([
        '/payload/config/prismAnalysisEdit/analysisId',
        '/payload/config/prismAnalysisEdit/schemaVersion',
        '/payload/config/stats/test',
        '/payload/config/stats/selectedColumns',
        '/payload/config/stats/contrastColumns',
        '/payload/config/stats/resamplingMode',
        '/payload/config/stats/paired',
        '/payload/config/stats/parametricVariant',
        '/payload/config/stats/pairwiseParametricVariant'
        ]),
        ONE_WAY_ANOVA: Object.freeze([
          '/payload/config/stats/selectedColumns',
          '/payload/config/stats/nonParametricVariant',
          '/payload/config/prismAnalysisEdit/analysisId',
          '/payload/config/prismAnalysisEdit/schemaVersion',
          '/payload/config/stats/referenceIndex',
          '/payload/config/stats/mode',
          '/payload/config/stats/postHoc',
          '/payload/config/stats/correction'
        ])
      }),
      sourceIdentity: 'exact native analysis UUID, verified canonical source and retained graph; only qualified source edits',
      representability: 'qualified two-sided two-sample input/method/source transitions and private one-way ANOVA comparison-parameter transitions',
      nativeEvidence: 'ordinary native open, Save As and reopen for bounded input, method and canonical source transitions'
    }),
    hist: Object.freeze({
      id:'hist-frequency-transition',
      formatVersion:'1-2-0',
      allowSourceEdits:true,
      requireUnchangedCanonicalSource:false,
      fields:Object.freeze({}),
      transitionPathsByClass:Object.freeze({
        FREQUENCY_DISTRIBUTION:Object.freeze(['createMode','tabulateMode','binningMode','manualBinWidth','firstCenterAuto','firstCenter','lastCenterAuto','lastCenter']
          .map(field=>'/payload/config/frequency/'+field))
      }),
      sourceIdentity:'exact native frequency source/result identities and independently verified owner recipe',
      representability:'automatic-width count/fraction/percentage and custom-width or exact count distribution on verified native lattices, or automatic-center cumulative frequency',
      nativeEvidence:'ordinary native Save As/reopen after owned parameter and materialized-cache invalidation'
    }),
    roc: Object.freeze({
      id: 'roc-interval-parameters',
      analysisClass: 'ROC_CURVE',
      formatVersion: '1-2-0',
      graphInputCount: () => 1,
      allowSourceEdits: true,
      computedPaths: Object.freeze(['analysisSignature','statsPanelSignature','resultsModel','reportModel',
        'compareResult','singleCurveInference','curveEstimates'].map(field => '/payload/stats/'+field)),
      fields: Object.freeze({
        confidenceLevel: '/payload/stats/intervalSettings/confidenceLevel',
        rateCiMethod: '/payload/stats/intervalSettings/rateCiMethod'
      }),
      fixedControls: Object.freeze({
        '/payload/stats/intervalSettings/aucCiMethod': 'normal'
      }),
      sourceIdentity: 'resolved native ROC analysis UUID and exact graph/source hash',
      units: 'confidence fraction and diagnostic-rate interval method',
      representability: 'verified existing ROC recipe; normal AUC interval; unchanged observations or independently qualified canonical same-shape numeric source edits',
      nativeEvidence: 'native ROC parameter and owned result-cache invalidation probes'
    }),
    survival: Object.freeze({
      id: 'survival-source-cache',
      analysisClass: 'SURVIVAL',
      formatVersion: '1-2-0',
      allowSourceEdits: true,
      // Only generated results and report models; never the analysis inputs,
      // inference controls, native recipe, or appearance.
      computedPaths: Object.freeze([
        '/payload/config/statsPanels',
        ...['groups','logRank','logRankWilcoxon','logRankTrend','pairwiseComparisons',
          'medianRatios','hazardRatios','coxModel','analysisSignature','statsPanels',
          'flags/statisticsCalculated'].map(field=>'/payload/stats/'+field)
      ]),
      fields: Object.freeze({})
    }),
    heatmap: Object.freeze({
      id: 'correlation-confidence-parameters',
      analysisClass: 'CORRELATION',
      formatVersion: '1-2-0',
      graphInputCount: count => count,
      allowSourceEdits: true,
      requireCanonicalSource: true,
      fields: Object.freeze({
        confidenceLevel: '/payload/config/correlationConfidenceLevel',
        method: '/payload/config/method'
      }),
      writableFields: Object.freeze(['confidenceLevel']),
      valueScales: Object.freeze({confidenceLevel: 100}),
      computedPaths: Object.freeze([
        '/payload/config/statsPanelModel',
        '/payload/stats/statsPanelModel',
        '/payload/stats/correlationConfidenceLevel',
        '/payload/stats/inferenceLevel',
        ...['strongest','mostNegative','pairCount','testedPairCount','inferencePairCount',
          'unavailablePValueCount','pairResults'].map(field=>'/payload/stats/'+field),
        '/payload/renderModelCache/dataSignature',
        '/payload/renderModelCache/model',
        '/payload/renderModelCache/settingsSignature',
        '/payload/renderModelCache/viewOptions/correlationConfidenceLevel',
        '/payload/renderModelCache/viewOptions/inferenceLevel'
      ]),
      fixedControls: Object.freeze({
        '/payload/config/view': 'corr-columns',
        '/payload/config/computeInference': true,
        '/payload/config/excludeIncompleteRows': false,
        '/payload/config/significanceCorrection': 'none',
        '/payload/config/showSignificance': false,
        '/payload/config/useAbsolute': false
      }),
      sourceIdentity: 'exact native correlation graph, single canonical source and complete method-specific result-view closure',
      units: 'ordinary confidence percent; native codec confidence fraction',
      representability: 'verified pairwise-complete two-tailed Pearson or Spearman confidence change with unchanged method and drawing; bounded combined canonical source edits from 95% to 90/99%',
      nativeEvidence: 'native Pearson and Spearman 90/99% parameter/cache invalidation and combined source/confidence witnesses (#1482)'
    })
  });
  api.getAnalysisOwnerContract = component => Object.hasOwn(analysisOwners, component)
    ? analysisOwners[component] : null;
  api.isAnalysisBaselinePath = (path, component) =>
    Object.values(api.getAnalysisOwnerContract(component)?.fields || {}).includes(path);
  api.isAnalysisComputedPath = (path, component) =>
    (api.getAnalysisOwnerContract(component)?.computedPaths || [])
      .some(prefix => path === prefix || path.startsWith(prefix+'/'));
  api.analysisValueForOwner = (owner, field, value) =>
    owner.valueScales?.[field] ? value * owner.valueScales[field] : value;
  api.analysisValueForCodec = (owner, field, value) => {
    const scale=owner.valueScales?.[field];
    if(!scale) return value;
    return typeof value==='number' && Number.isFinite(value) ? value/scale : null;
  };
  const profile = Object.freeze({
    id: 'prism-win-format-1-2-0-numeric-graph-fields',
    certificationId: 'prism-win-write-profile-v1',
    status: 'experimental-writeback',
    writeEnabled: true,
    profilePolicy: 'container-format plus validated structural records; Prism version/platform are provenance',
    prismFormatVersions: Object.freeze(['1-2-0', '1-3-0', '1-4-1', '1-5-1']),
    // Full existing table profiles, plus the independently witnessed raw
    // storage layouts in the additional containers. Summary admission is unchanged.
    tableFormatVersions: Object.freeze(['1-2-0', '1-5-1']),
    additionalRawTableProfiles: Object.freeze({
      '1-3-0': Object.freeze(['column/y_single', 'grouped/y_replicates']),
      '1-4-1': Object.freeze(['column/y_single', 'grouped/y_single', 'grouped/y_replicates', 'xy/y_single'])
    }),
    prismPlatform: 'Win',
    components: Object.freeze(['box', 'line', 'scatter', 'survival', 'pie']),
    analysisComponents: Object.freeze(Object.keys(analysisOwners))
  });

  const axisThickness = Object.freeze({
    id: 'prism.axis-thickness.pcffgra4-box.v1',
    status: profile.status,
    writeEnabled: true,
    profileId: profile.id,
    prismFormatVersion: '1-2-0',
    prismFormatVersions: profile.prismFormatVersions,
    prismPlatform: profile.prismPlatform,
    components: profile.components,
    source: 'PCFFGRA4 axis code, mirrored value, and automatic-width flags',
    units: Object.freeze({ graphitix: 'css-px', prism: 'pt' }),
    binaryHeader: 'PCFFGRA4',
    pointRange: Object.freeze({ min: 0.25, max: 65527 }),
    // The empirical exported width is in typographic points. Convert once
    // to the CSS-pixel units of the ordinary Graphitix graph model.
    importCalibration: Object.freeze({ slope: 0.9576, intercept: 0.9592 }),
    encoding: Object.freeze({
      codeOffset: 8,
      codeRounding: 'nearest-integer',
      storedValueMultiplier: 6,
      storedValueOffset: 1
    }),
    applicationValidation: Object.freeze({
      status: 'validated-reference-values',
      date: '2026-10-28',
      prismPlatform: 'Win',
      openSaveReopenPoints: Object.freeze([2, 3]),
      reverseOpenPoints: Object.freeze([1])
    }),
    evidence: Object.freeze([
      'Prism matched axis records: mirrored codes 9/10/11 and float32 values 12/18/24 for 1/2/3 pt',
      'Controlled G/H probes isolate the primary X/Y AD flags at payload +29: clearing automatic-width bit 1 makes the edited drawing width effective',
      'Prism-authored 2 pt and 3 pt candidates retain their values after Save As, close, and reopen without warnings',
      'Exact failed candidate and user Prism-edited copy are retained under fixtures/prism-binary/v10/saveback'
    ])
  });

  function strokeWidthToCssPixels(points) {
    if (points == null) return null;
    const value = Number(points);
    if (!Number.isFinite(value) || value < 0) return null;
    if (value === 0) return 0;
    const { slope, intercept } = axisThickness.importCalibration;
    return value * slope + intercept;
  }

  api.strokeWidthToCssPixels = strokeWidthToCssPixels;

  // Desktop vectors establish physical units for the continuous XY profile;
  // the historical empirical width/nominal length conversions remain intact.
  const calibratedXYStrokeUnits = Object.freeze([12, 18, 24]);
  api.projectCalibratedXYTickPaint = function projectCalibratedXYTickPaint(profile) {
    if(!calibratedXYStrokeUnits.includes(profile?.strokeUnits)) return null;
    const result = {strokeWidth: profile.strokeUnits * 96 / 600};
    for(const axis of ['x', 'y']){
      const code = profile.codes?.[axis];
      if(![2, 3, 4, 5].includes(code)) return null;
      const extension = 15 * code;
      result[axis] = {
        majorTickLength: extension * 96 / 600,
        minorTickLengthPercent: 100 * Math.floor(extension / 2) / extension,
        minorTickStroke: 'axis',
        tickLengthReference: 'edge'
      };
    }
    return result;
  };

  api.invertCalibratedXYStrokeWidth = function invertCalibratedXYStrokeWidth(pixels) {
    if(!Number.isFinite(pixels)) return null;
    const units = calibratedXYStrokeUnits.find(value => Math.abs(value * 96 / 600 - pixels) < 1e-8);
    return units === undefined ? null : units / 6 - 1;
  };

  // Only the three explicitly measured nominal choices are admitted.
  // Native drawing units are 600/in; the ordinary value is a half-size.
  const calibratedMarkerChoices = Object.freeze([3,6,10]);
  api.projectCalibratedXYMarkerRadius = nominal =>
    calibratedMarkerChoices.includes(nominal) ? nominal * 6 * 96 / 600 : null;
  api.invertCalibratedXYMarkerRadius = radius => {
    if(!Number.isFinite(radius)) return null;
    return calibratedMarkerChoices.find(value=>Math.abs(api.projectCalibratedXYMarkerRadius(value)-radius)<1e-8) ?? null;
  };

  // The calibrated connected XY profile has a fixed 128-unit connection
  // sample and 72-unit gap to the text origin in native desktop vectors,
  // independent of the witnessed marker sizes. Only the complete visible
  // legend occurrence profile is admitted by the importer. These are ordinary
  // editable layout values, not authority to write arbitrary native spacing.
  api.projectCalibratedXYLegendSample = pitch => ({
    matchMarkers:true, sampleWidthPx:128 * 96 / 600, sampleGapPx:72 * 96 / 600,
    ...(Number.isFinite(pitch) && pitch>0 ? {rowPitchPx:pitch} : {})
  });

  // One projection is used by import and writeback readback. Native object
  // identifiers remain in exchange metadata, not ordinary graph controls.
  api.projectIdentityReferenceLine = function projectIdentityReferenceLine(line) {
    if(!line||!Number.isFinite(line.lineThicknessPoints)||line.lineThicknessPoints<=0) return null;
    return {slope:line.slope,intercept:line.intercept,lineColor:line.lineColor,
      lineWidth:strokeWidthToCssPixels(line.lineThicknessPoints),linePattern:line.linePattern,
      lineTransparency:line.lineTransparency};
  };


  function paths(id, kind, baselineReader, writer, patterns, options = {}) {
    return Object.freeze({
      id,
      kind,
      scope: options.scope || 'graph',
      baselineReader,
      writer,
      sourceIdentity: options.sourceIdentity || 'associated graph binary hash',
      units: options.units || 'component payload values; adapter performs native conversion',
      representability: options.representability || 'validated by the source-specific binary adapter',
      nativeEvidence: options.nativeEvidence || 'selected Prism-authored fixtures; not exhaustive across all graph layouts',
      patterns: Object.freeze(patterns.map(pattern => new RegExp(pattern)))
    });
  }

  api.parseMinorTickPath = function parseMinorTickPath(path) {
    const match = /^\/payload\/config\/axis\/(minorTicks|minorTickSubdivisions|minorTickSpacing)(?:\/(x|y)|([XY]))$/.exec(path);
    return match ? {field: match[1], axis: match[2] || match[3].toLowerCase()} : null;
  };

  const fields = Object.freeze([
    Object.freeze({
      ...paths('axis-numeric', 'numeric', 'readAxisNumericBaseline', 'patchAxisNumericFields', [
        '^/payload/config/axis/strokeWidth$',
        '^/payload/config/axis/(?:tickInterval|tickStart|majorTickLength)/(?:x|y)$',
        '^/payload/config/axis/(?:tickInterval|tickStart|majorTickLength)(?:X|Y)$',
        '^/payload/config/axis/(?:minorTicks|minorTickSubdivisions|minorTickSpacing)(?:/(?:x|y)|[XY])$',
        '^/payload/config/axis/(?:xMin|xMax|yMin|yMax)$',
        '^/payload/config/(?:xMin|xMax|yMin|yMax)$',
        '^/payload/config/timeMax$',
        '^/payload/config/axis/prismAxisTargetPx/(?:x|y)$',
        '^/payload/config/fontStyles/(?:xTick|yTick)/(?:fontSize|fontWeight|fontStyle|fontFamily)$',
        '^/payload/config/(?:showFrame|showGrid|logScale|logBase)$',
        '^/payload/config/axis/gridAxes(?:/[xy])?$',
        '^/payload/config/axisPresentation2d/(?:axisVisibility|frameStyle|scaleBars/(?:enabled|axes)|offset/gapPx)$',
        '^/payload/config/log[XY]$',
        '^/payload/config/logBase[XY]$',
        '^/payload/config/axis/notation/(?:x|y)$',
        '^/payload/config/axis/notation[XY]$',
        '^/layout/svgBox/dataset/cartesianAxisLength[XY]$'
      ], { units: 'axis values in payload units; native adapter handles log bases and component scaling' })
    }),
    ...Object.values(analysisOwners).filter(owner=>Object.keys(owner.fields).length).map(owner =>
      paths(owner.id, 'analysis', 'readAnalysisParameterFields', 'planAnalysisParameterFields',
        Object.entries(owner.fields).filter(([field]) => !owner.writableFields || owner.writableFields.includes(field))
          .map(([,path]) => '^'+path+'$'), {...owner, scope:'analysis'})),
    paths('legend-placement', 'numeric', 'readNativeFieldBaseline', 'patchNativeFieldContracts', [
      '^/payload/config/labelPositions/legend$'
    ], { units: 'CSS-pixel placement relative to the owned Cartesian plot',
      representability: 'existing visible plot-bound legend entries and cross-referenced unchanged plot frame; rigid translation',
      nativeEvidence: 'native expanded drawing-coordinate authority; paired compact/expanded translation' }),
    paths('axis-title-distance', 'numeric', 'readNativeFieldBaseline', 'patchNativeFieldContracts', [
      '^/payload/config/labelPositions/(?:xLabel|yLabel)$'
    ], { units: 'CSS-pixel text-box distance from the plot or outer stroke',
      representability: 'existing standard single-line axis titles in calibrated continuous XY profile; signed native unit lattice',
      nativeEvidence: 'role-owned signed 0x002F; independent X and Y displacement and held-out desktop Save As' }),
    paths('scale-bar-placement', 'numeric', 'readNativeFieldBaseline', 'patchNativeFieldContracts', [
      '^/payload/config/axisPresentation2d/scaleBars/bars$'
    ], { units: 'CSS-pixel anchors relative to the owned Cartesian plot',
      representability: 'paired XY drawing objects and verified implicit-to-explicit transition; independent anchors on the native lattice; lengths remain major intervals',
      nativeEvidence: 'independent X and Y native translations and interval-change witnesses' }),
    paths('identity-reference-line', 'numeric', 'readNativeFieldBaseline', 'patchNativeFieldContracts', [
      '^/payload/config/axis/equationLines$'
    ], { units: 'existing identity line, CSS-pixel stroke, RGBA and native pattern',
      representability: 'existing generated XY identity object, graph-level 142-byte profile; no structural creation or arbitrary equation',
      nativeEvidence: 'native width, visibility, color and pattern interventions; two native projects' }),
    paths('segmented-axis', 'numeric', 'readNativeFieldBaseline', 'patchNativeFieldContracts', [
      '^/payload/config/axis/brokenAxis/[xy]/segments$'
    ], { units: 'relative segment lengths, CSS-pixel gap, data-coordinate interval',
      representability: 'existing linear two-segment 134-byte profile; X geometry with retained marks, Y geometry, internal break endpoints and intervals without custom marks',
      nativeEvidence: 'two independent native projects; Save As, reopen and decoder readback' }),
    Object.freeze({
      ...paths('axis-additional-ticks', 'numeric', 'readAxisAdditionalTicksBaseline', 'patchAxisAdditionalTicks', [
        '^/payload/config/axis/additionalTicks$'
      ], { units: 'XY axis mark values in data coordinates; text and appearance retain their Graphitix field units' })
    }),
    Object.freeze({
      ...paths('categorical-separators','numeric','readCategoricalSeparatorsBaseline','patchCategoricalSeparators',[
        '^/payload/config/axis/categoricalSeparators$'
      ],{units:'source category identities and Graphitix stroke units',representability:'verified native black dashed separator record profile; application certification outstanding'})
    }),
    paths('legend-text','style','readLegendTextBaseline','patchLegendTextFields',[
      '^/payload/config/legendText/[^/]+$'
    ],{units:'ordinary per-occurrence mode and text',representability:'existing custom plain ASCII legend text on a verified entered-summary XY Scatter plot; no mode conversion'}),
    Object.freeze({
      ...paths('graph-style', 'style', 'readGraphStyleBaseline', 'patchGraphStyleFields', [
        '^/payload/config/graphType$',
        '^/payload/config/groupLayout$',
        '^/payload/config/pointPlot/connectionStyle/(?:color|thickness)$',
        '^/payload/config/pointPlot/connectSummaries$',
        '^/payload/config/axis/color$',
        '^/payload/config/errorBarWidth$',
        '^/payload/config/gridStyle/(?:color|transparency)$',
        '^/payload/config/fontStyles/(?:xTick|yTick)/fill$',
        '^/payload/config/individualSummary$',
        '^/payload/config/barSummary$',
        '^/payload/config/errorMode$',
        '^/payload/config/flipAxes$',
        '^/payload/config/chartType$',
        '^/payload/config/stackOrder$',
        '^/payload/config/pointMode$',
        '^/payload/config/prismDatasetPresentation(?:/\\d+/(?:connectLines|xyPresentation|individualConnection|uncertaintyVisible|symbolsVisible|pointsVisible))?$',
        '^/payload/config/prismXYPresentation(?:/\\d+)?$',
        '^/payload/config/uncertaintyDisplay$',
        '^/payload/config/(?:showErrorBars|showGroupedReplicatePoints)$',
        '^/payload/config/showLegend$',
        '^/payload/config/legendMembership/[^/]+$',
        '^/payload/config/(?:dotSize|alpha|markerFillAlpha|markerOutlineAlpha|fill|border|borderWidth)$',
        '^/payload/config/dotSizeOverrideRaw$',
        '^/payload/config/borderColor$',
        '^/payload/config/(?:colors|borderColors|groupShapes)$',
        '^/payload/config/(?:shapeStyles|summaryStyles)/\\d+/(?:fill|borderColor|thickness|color)$',
        '^/payload/config/shapeStyles/\\d+/(?:fillPattern|fillPatternColor)$',
        '^/payload/config/plotStyles/plot:[^/]+/(?:traceShapeStyle/(?:fill|borderColor|thickness|fillPattern|fillPatternColor)|pointStyle/(?:fill|stroke|borderColor|borderWidth|strokeWidth|opacity|markerFillAlpha|markerOutlineAlpha|size|shape|visible)|summaryStyle/(?:color|thickness))$',
        '^/payload/config/(?:shapeGlobalStyle|summaryGlobalStyle)(?:/(?:fill|borderColor|thickness|color))?$',
        '^/payload/config/shapeGlobalStyle/(?:fillPattern|fillPatternColor)$',
        '^/payload/config/pointGlobalStyle/(?:markerFillAlpha|markerOutlineAlpha)$',
        '^/payload/config/pointStyles/\\d+/(?:fill|stroke|borderColor|borderWidth|strokeWidth|opacity|markerFillAlpha|markerOutlineAlpha|size|shape|visible)$',
        '^/payload/config/(?:colors|borderColors|groupShapes|labelColors|labelShapes|labelStrokeWidth|labelOpacity)/[^/]+$',
        '^/payload/config/colors/scale/(?:min|max)$',
        '^/payload/config/matrixAppearance/colorBarTickCount$',
        '^/payload/config/matrixExtentPt$',
        '^/dataBindings/0/computed/(?:method|rowLabelMode|columnLabelMode|conditionCount)$',
        '^/payload/config/labelStyles/[^/]+/(?:fill|borderColor|borderWidth|alpha|markerFillAlpha|markerOutlineAlpha|size|shape)$',
        '^/payload/config/seriesStyles/[^/]+/(?:lineStroke|lineAlpha|lineStrokeWidth|areaFillColor|areaFillOpacity|markerFill|markerStroke|markerStrokeWidth|markerAlpha|markerFillAlpha|markerOutlineAlpha|dotSize|fill|stroke|borderColor|connectLines)$',
        '^/payload/config/(?:outerBorderEnabled|outerBorderColor|outerBorderWidth)$'
      ], { units: 'component style values; coupled Prism records are written by the style adapter' })
    }),
    Object.freeze({
      ...paths('graph-text', 'text', 'readTextBaseline', 'patchTextFields', [
        '^/payload/config/(?:title|xLabel|yLabel)$',
        '^/payload/config/fontStyles/(?:graphTitle|xTitle|yTitle)/(?:fontSize|fontWeight|hidden|fill|fontFamily|fontStyle)$',
        '^/payload/config/fontStyles/__legend__/(?:fontSize|fontWeight|fontStyle|fill|fontFamily)$',
        '^/payload/config/fontStyles/(?:graphTitle|xTitle|yTitle)/inlineSegments/\\d+/style/(?:fontWeight|fontStyle|fontSize|fill|fontFamily|baselineShift)$'
      ], { units: 'text and font sizes in Graphitix payload units' })
    }),
    Object.freeze({
      ...paths('table-data', 'data', 'readTableDataBaseline', 'tableData', [
        '^/payload/data$'
      ], {
        scope: 'table', sourceIdentity: 'associated table and source-cell mapping',
        units: 'raw table cell values',
        nativeEvidence: 'native source-cell and dataset-title round trips'
      })
    })
  ]);

  const stateChangeReasons = Object.freeze({
    writable: Object.freeze(['axis-thickness', 'axis-numeric', 'decoded-fields', 'table-data','analysis-parameters','analysis-transition']),
    graph: Object.freeze(['axis-thickness', 'axis-numeric', 'decoded-fields']),
    table: Object.freeze(['table-data']),
    analysis: Object.freeze(['analysis-parameters','analysis-transition'])
  });

  const savePathDispositions = Object.freeze([
    Object.freeze({
      id:'derived-heatmap-quantitative-style',kind:'derived-transient',
      components:Object.freeze(['heatmap']),
      patterns:Object.freeze([
        /^\/payload\/renderModelCache\/viewOptions\/(?:colors|palette)(?:\/|$)/,
        /^\/payload\/renderModelCache\/viewOptions\/valueScale(?:\/(?:min|max))?$/,
        /^\/payload\/renderModelCache\/viewOptions\/matrixAppearance(?:\/|$)/,
        /^\/payload\/renderModelCache\/viewOptions\/matrixExtentPt$/,
        /^\/payload\/stats\/(?:scaleMin|scaleMax|scaleCustomized)$/
      ]),
      reason:'Cached quantitative style inputs and resolved scale reporting duplicate the ordinary owner color configuration and computed domain. Native authority remains with payload.config.colors and independently verified source data.'
    }),
    Object.freeze({
      id:'derived-heatmap-value-statistics',kind:'derived-transient',
      components:Object.freeze(['heatmap']),
      patterns:Object.freeze([/^\/payload\/stats\/(?:min|max|mean|finiteCount)$/]),
      reason:'These values are computed summaries of the rendered matrix, never independent scientific settings.'
    }),
    Object.freeze({
      id: 'derived-line-statistics-results', kind: 'derived-transient',
      components: Object.freeze(['line']),
      patterns: Object.freeze([
        /^\/payload\/config\/regression\/seriesSummaries(?:\/|$)/,
        /^\/payload\/config\/stats\/panelModel(?:\/|$)/
      ]),
      reason: 'Line fit summaries and statistics panel snapshots are computed outputs, not native analysis settings. Parameter transitions still require independent numerical verification.'
    }),
    Object.freeze({
      id: 'editor-navigation', kind: 'derived-transient',
      patterns: Object.freeze([
        /^\/metadata\/uiState\/(?:toolbarActiveSection|toolbarManualSection)$/,
        /^\/metadata\/uiState\/component\/table\/selection(?:\/|$)/,
        /^\/metadata\/uiState\/component\/table\/tabId$/
      ]),
      reason: 'Toolbar navigation, grid focus and runtime owner IDs do not change source graph or data.'
    }),
    Object.freeze({
      id: 'metadata-ui-state', kind: 'graphitix-local',
      patterns: Object.freeze([/^\/metadata\/uiState(?:\/|$)/]),
      reason: 'Workspace UI state is retained only by Graphitix.'
    }),
    Object.freeze({
      id: 'local-report-pvalue-format', kind: 'graphitix-local',
      patterns: Object.freeze([/^\/payload\/meta\/statsReporting\/pValueScientific$/]),
      reason: 'Graphitix report number formatting is local; it does not edit the native analysis output p-value style.'
    }),
    Object.freeze({
      id:'xy-prediction-disclosure',kind:'graphitix-local',
      patterns:Object.freeze([/^\/payload\/config\/(?:stats|regression)\/predictionExpanded$/]),
      reason:'Prediction control disclosure is local presentation, not an analysis setting.'
    }),
    Object.freeze({
      id: 'notes-panel-open', kind: 'graphitix-local',
      patterns: Object.freeze([/^\/payload\/config\/notes\/open$/]),
      reason: 'The notes panel state is local UI state.'
    }),
    Object.freeze({
      id:'grouped-result-role-identity',kind:'graphitix-local',
      patterns:Object.freeze([/^\/payload\/config\/groupedRoleIdentity(?:\/|$)/]),
      reason:'Ordinary result-role lifetime metadata is local. Source closure and authored typography remain independently validated.'
    }),
    Object.freeze({
      id: 'viewport-layout', kind: 'graphitix-local',
      patterns: Object.freeze([
        /^\/layout$/,
        /^\/layout\/graphView\/(?:mode|zoomLevel)$/,
        /^\/layout\/workspace\/tableFraction$/,
        /^\/layout\/svgBox\/dataset\/(?:resizerAspectLocked|userPreferredAspectRatio)$/
      ]),
      reason: 'Workspace viewport preferences are local Graphitix state.'
    }),
    Object.freeze({
      id: 'rendered-theme-marker', kind: 'derived-transient',
      patterns: Object.freeze([/^\/layout\/svgBox\/dataset\/colorScheme$/]),
      reason: 'Legacy layout snapshots may retain the rendered theme marker; the owner payload remains authoritative.'
    }),
    Object.freeze({
      id: 'rendered-viewport', kind: 'derived-transient',
      patterns: Object.freeze([
        /^\/layout\/svgBox\/dataset\/resizer(?:Unlocked|Locked)StyleScaleBase$/,
        /^\/layout\/svgBox\/style\/(?:width|height|aspectRatio|minWidth|minHeight|maxWidth|maxHeight)$/,
        /^\/layout\/svgBox\/dataset\/cartesian[A-Z]\w*$/,
        /^\/layout\/svgBox\/dataset\/(?:graphAspectRatio|graphDefault(?:Width|Height))$/,
        /^\/layout\/svgBox\/dataset\/resizerAxisViewportLock(?:Axis|Until)$/,
        /^\/layout\/svgBox\/dataset\/resizerZoom(?:Level)?$/,
        /^\/layout\/svgBox\/dataset\/graphViewportStable(?:MinX|MinY|Width|Height|RenderedWidth|RenderedHeight|Reason)$/,
        /^\/layout\/svgBox\/dataset\/(?:graph(?:Width|Height)Px|svg(?:Width|Height)|resizer(?:AspectRatio|BaseWidth|BaseHeight|LastAxis|RenderedRawStyleScale|Width|Height|Cartesian[A-Z]\w*))$/
      ]),
      reason: 'Renderer geometry is projected from the owner graph and viewport.'
    }),
    Object.freeze({
      id: 'derived-auto-range', kind: 'derived-transient',
      patterns: Object.freeze([/^\/payload\/config\/axis\/autoRangeHint(?:[XY])?(?:\/|$)/]),
      reason: 'Automatic range hints are derived from source data.'
    }),
    Object.freeze({
      id: 'derived-statistics-context', kind: 'derived-transient',
      patterns: Object.freeze([/^\/payload\/config\/stats\/(?:contextSignature|contextVersion|signature|version)$/]),
      reason: 'Statistics context identifiers are derived from source data.'
    }),
    Object.freeze({
      id: 'derived-statistics-results', kind: 'derived-transient',
      patterns: Object.freeze([
        /^\/payload\/config\/stats\/(?:annotationModel|assumptions|lastRunVersion|report|reportModel|resultsModel|tableModel|precomputedStats|precomputedSignature|ordinaryFitArchive|deferredModel|deferredContextSignature|deferredContextVersion|deferredAutoShowSignificance)(?:\/|$)/
      ]),
      reason: 'Graphitix statistics results are recomputed and do not modify the native analysis.'
    }),
    Object.freeze({
      id: 'local-point-size-mode', kind: 'graphitix-local',
      patterns: Object.freeze([/^\/payload\/config\/pointStyles\/\d+\/sizeMode$/]),
      reason: 'Point-size mode is a Graphitix presentation preference.'
    }),
    Object.freeze({
      id: 'derived-violin-sampling',
      kind: 'derived-transient',
      patterns: Object.freeze([/^\/payload\/config\/violin\/lastUsedBandwidth$/]),
      reason: 'The last applied kernel bandwidth is computed during graph rendering.'
    }),
    Object.freeze({
      id: 'local-inactive-style-history', kind: 'graphitix-local',
      patterns: Object.freeze([/^\/payload\/config\/(?:traceShapeStylesByType|summaryStylesByType|traceShapeGlobalStylesByType|summaryGlobalStylesByType)(?:\/|$)/]),
      reason: 'Inactive graph-type styles are Graphitix style history.'
    }),
    Object.freeze({
      id: 'local-axis-gap-mode', kind: 'graphitix-local',
      patterns: Object.freeze([/^\/payload\/config\/axisPresentation2d\/offset\/mode$/]),
      reason: 'Prism stores a numeric offset, not the Graphitix automatic-gap preference.'
    }),
    Object.freeze({
      id: 'local-distribution-border-mode', kind: 'graphitix-local',
      patterns: Object.freeze([/^\/payload\/config\/distributionBorderMode$/]),
      reason: 'Distribution border mode is a Graphitix presentation preference.'
    }),
    Object.freeze({
      id: 'derived-font-resize-reference', kind: 'derived-transient',
      patterns: Object.freeze([
        /^\/payload\/config\/fontStyles\/(?:graphTitle|[xy](?:Title|Tick)|__legend__)\/fontSize(?:Resize|DisplayScale)Reference$/,
        /^\/layout\/svgBox\/dataset\/resizerFontResizeBase(?:Width|Height)$/
      ]),
      reason: 'Responsive font resize references are derived layout state.'
    }),
    Object.freeze({
      id: 'derived-point-sizing-reference', kind: 'derived-transient',
      patterns: Object.freeze([
        /^\/payload\/config\/pointSizing\/base(?:Category|Value)SpanPx$/,
        /^\/payload\/layout\/boxGeometry\/graphGeometry\/pointSizing\/base(?:Category|Value)SpanPx$/
      ]),
      reason: 'The Box renderer updates point-sizing references after a graph resize.'
    }),
    Object.freeze({
      id: 'local-stacked-aspect-lock', kind: 'graphitix-local',
      patterns: Object.freeze([/^\/payload\/config\/stackedAspectLocked$/]),
      reason: 'Stacked-chart aspect locking is a Graphitix layout preference.'
    }),
    Object.freeze({
      id: 'derived-imported-plot-minimum', kind: 'derived-transient',
      patterns: Object.freeze([/^\/payload\/config\/axis\/importedMinimumPlotPx(?:\/|$)/]),
      reason: 'Imported plot minima are a Graphitix readability rule.'
    }),
    Object.freeze({
      id: 'local-cartesian-frame-layout', kind: 'graphitix-local',
      patterns: Object.freeze([
        /^\/payload\/config\/axis\/(?:cartesianFrameLayout|prismFrameGeometry)(?:\/|$)/,
        /^\/payload\/layout\/boxGeometry\/graphGeometry\/plot\/(?:cartesianFrameLayout|prismFrameGeometry)(?:\/|$)/
      ]),
      reason: 'Cartesian frame insets are Graphitix renderer geometry, not an independent native editable property.'
    }),
    Object.freeze({
      id: 'derived-axis-target', kind: 'derived-transient',
      patterns: Object.freeze([/^\/payload\/config\/axis\/prismAxisTargetPx$/]),
      reason: 'The Prism axis target is consumed during layout projection.'
    })
  ]);

  api.contract = Object.freeze({ schemaVersion: 1, profile, axisThickness, fields, analysisOwners,
    stateChangeReasons, savePathDispositions });
  api.classifyPath = function classifyPrismPath(path, component = null) {
    const value = String(path || '');
    const owner = api.getAnalysisOwnerContract(component);
    return fields.find(field => (field.kind !== 'analysis' || field.id === owner?.id)
      && field.patterns.some(pattern => pattern.test(value))) || null;
  };
  api.classifySavePath = function classifySavePath(path, component = null) {
    const value = String(path || '');
    if(api.isAnalysisComputedPath(value,component)){
      return {kind:'derived-transient',id:'owner-analysis-results',
        reason:'Recomputed owner results are not independent native analysis settings.'};
    }
    const field = api.classifyPath(value, component);
    if (field) return { kind: 'native-candidate', id: field.id, field, reason: 'Requires source-specific codec validation and candidate readback.' };
    const disposition = savePathDispositions.find(item => (!item.components || item.components.includes(component))
      && item.patterns.some(pattern => pattern.test(value)));
    if (disposition) return { kind: disposition.kind, id: disposition.id, reason: disposition.reason };
    return {
      kind: 'native-meaningful-unwritable',
      id: 'unclassified-native-state',
      reason: 'No certified Prism encoder owns this changed path.'
    };
  };
  api.isSupportedProfile = function isSupportedPrismProfile(candidate) {
    return Boolean(candidate)
      && profile.prismFormatVersions.includes(String(candidate.formatVersion || ''))
      && Boolean(String(candidate.prismVersion || '').trim())
      && Boolean(String(candidate.prismPlatform || '').trim());
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof self !== 'undefined' ? self : globalThis));
