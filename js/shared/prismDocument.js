(function(global) {
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  const api = Shared.prismDocument = Shared.prismDocument || {};
  const getDatasetPresentation = () => Shared.datasetPresentation || (typeof require === 'function' ? require('./datasetPresentation.js') : null);
  const MAX_SOURCE_BYTES = 512 * 1024 * 1024;
  const prismCapabilities = Shared.prismCapabilities;
  if (!prismCapabilities?.contract) throw new Error('Prism capability registry must load before prismDocument.js.');
  const arrayBufferByteLength = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength').get;

  function toBytes(value) {
    if (ArrayBuffer.isView(value)) {
      return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    }
    try {
      // Use the native brand check so buffers from another realm also work.
      return new Uint8Array(value, 0, arrayBufferByteLength.call(value));
    } catch (_error) {
      throw new TypeError('Prism source bytes must be an ArrayBuffer or a binary view.');
    }
  }

  function resolveSubtleCrypto() {
    if (global.crypto?.subtle) return global.crypto.subtle;
    if (typeof require === 'function') {
      try {
        return require('crypto').webcrypto?.subtle || null;
      } catch (_error) {
        return null;
      }
    }
    return null;
  }

  function toHex(bytes) {
    return Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
  }

  function canonicalJsonValue(value, ancestors = new Set()) {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (value === undefined || typeof value === 'function' || typeof value === 'symbol') return undefined;
    if (typeof value !== 'object') throw new TypeError('Prism saveback state is not JSON serializable.');
    if (ancestors.has(value)) throw new TypeError('Prism saveback state contains a cycle.');
    ancestors.add(value);
    let result;
    if (Array.isArray(value)) {
      result = value.map(item => {
        const normalized = canonicalJsonValue(item, ancestors);
        return normalized === undefined ? null : normalized;
      });
    } else {
      const prototype = Object.getPrototypeOf(value);
      if (prototype !== Object.prototype && prototype !== null) {
        ancestors.delete(value);
        throw new TypeError('Prism saveback state contains a non-plain object.');
      }
      result = {};
      Object.keys(value).sort().forEach(key => {
        const normalized = canonicalJsonValue(value[key], ancestors);
        if (normalized !== undefined) result[key] = normalized;
      });
    }
    ancestors.delete(value);
    return result;
  }

  function pathFingerprint(value, path, output, ancestors = new Set()) {
    // Axis marks are one native ordered collection. Their baseline, insertion
    // and removal semantics belong to one codec; leaf-level paths would lose
    // that collection identity and bypass its saveback contract.
    if ((path === '/payload/config/axis/additionalTicks' || path === '/payload/config/axis/categoricalSeparators'
      || path === '/payload/config/labelPositions/legend'
      || path === '/payload/config/axisPresentation2d/scaleBars/bars'
      || /^\/payload\/config\/legendText\/[^/]+$/.test(path)
      || (value?.mode === 'distance' && /^\/payload\/config\/labelPositions\/(?:xLabel|yLabel)$/.test(path)))
      && value && typeof value === 'object') {
      output[path] = lightweightDigest(JSON.stringify(canonicalJsonValue(value)));
      return;
    }
    if (Array.isArray(value)
      && /^\/payload\/config\/fontStyles\/(?:graphTitle|xTitle|yTitle)\/inlineSegments$/.test(path)) {
      if (ancestors.has(value)) throw new TypeError('Prism saveback state contains a cycle.');
      ancestors.add(value);
      if (!value.length) output[path] = lightweightDigest('[]');
      else value.forEach((item, index) => pathFingerprint(item, `${path}/${index}`, output, ancestors));
      ancestors.delete(value);
      return;
    }
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      if (ancestors.has(value)) throw new TypeError('Prism saveback state contains a cycle.');
      ancestors.add(value);
      Object.keys(value).sort().forEach(key => {
        const escaped = key.replace(/~/g, '~0').replace(/\//g, '~1');
        pathFingerprint(value[key], `${path}/${escaped}`, output, ancestors);
      });
      ancestors.delete(value);
      if (!Object.keys(value).length) output[path || '/'] = lightweightDigest('{}');
      return;
    }
    const serialized = JSON.stringify(canonicalJsonValue(value));
    output[path || '/'] = lightweightDigest(serialized === undefined ? 'undefined' : serialized);
  }

  function lightweightDigest(text) {
    // Diagnostic only. Save authorization uses the SHA-256 invariant digest below.
    let first = 0x811c9dc5;
    let second = 0x9e3779b9;
    for (let index = 0; index < text.length; index += 1) {
      const code = text.charCodeAt(index);
      first = Math.imul(first ^ code, 0x01000193) >>> 0;
      second = Math.imul(second ^ (code + index), 0x85ebca6b) >>> 0;
    }
    return `${first.toString(16).padStart(8, '0')}${second.toString(16).padStart(8, '0')}`;
  }

  const BOX_AXIS_THICKNESS_PATH = '/payload/config/axis/strokeWidth';
  function prismWriteField(path) {
    return prismCapabilities.classifyPath(path);
  }

  function isPrismNumericStylePath(path) {
    return prismWriteField(path)?.kind === 'numeric';
  }

  function isPrismAnalysisPath(path, component) {
    return prismCapabilities.classifyPath(path, component)?.kind === 'analysis';
  }

  function isPrismSeriesStylePath(path) {
    return prismWriteField(path)?.kind === 'style';
  }

  function isPrismTextPath(path) {
    return prismWriteField(path)?.kind === 'text';
  }

  function prismSaveDisposition(path, component = null) {
    return prismCapabilities.classifySavePath(path, component);
  }

  function isPrismIgnoredLayoutPath(path) {
    const kind = prismSaveDisposition(path)?.kind;
    return kind === 'graphitix-local' || kind === 'derived-transient';
  }

  function readJsonPointer(root, path) {
    return String(path || '').split('/').slice(1).reduce((value, token) => {
      const key = token.replace(/~1/g, '/').replace(/~0/g, '~');
      return value == null ? undefined : value[key];
    }, root);
  }

  function readSavebackNumericValue(root, path){
    const value = readJsonPointer(root, path);
    if(path === '/payload/config/axisPresentation2d/scaleBars/axes') return value ?? null;
    if(path === '/payload/config/axisPresentation2d/scaleBars/bars') return value ?? {};
    const axis = /^\/layout\/svgBox\/dataset\/cartesianAxisLength([XY])$/.exec(path)?.[1];
    const presentation = root?.payload?.config?.axisPresentation2d;
    const dataset = root?.layout?.svgBox?.dataset;
    if(!axis || !['line', 'scatter'].includes(root?.payload?.type)
      || presentation?.frameStyle !== 'offset' || dataset?.cartesianAxisInsetGap == null) return value;
    const gap = Number(dataset.cartesianAxisInsetGap);
    const nominalX = Number(dataset.cartesianUserWidth) - Number(dataset.cartesianLockInsetHorizontal);
    const nominalY = Number(dataset.cartesianUserHeight) - Number(dataset.cartesianLockInsetVertical);
    const nominal = axis === 'X' ? nominalX : nominalY;
    const effective = Number(value);
    const resolved = Shared.cartesianAxisPresentation?.resolveInsetGeometry(presentation,
      { x: 0, y: 0, width: nominalX, height: nominalY });
    const equal = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-6;
    if(!(gap > 0) || !resolved || !equal(resolved.gapPx, gap) || !equal(effective + gap, nominal)
      || !equal(effective, Number(dataset[axis === 'X' ? 'cartesianPlotWidth' : 'cartesianPlotHeight']))) return value;
    const canonical = Number(nominal.toFixed(6));
    return typeof value === 'string' ? String(canonical) : canonical;
  }

  function replaceBoxAxisThicknessWithSentinel(payload, layout, metadata = {}) {
    const normalizedPayload = canonicalJsonValue(payload);
    const normalizedLayout = canonicalJsonValue(layout);
    const normalizedMetadata = canonicalJsonValue(metadata);
    if (!normalizedPayload || normalizedPayload.type !== 'box'
      || (normalizedMetadata?.type && normalizedMetadata.type !== 'box')
      || !normalizedPayload.config?.axis) return null;
    const payloadWidth = Number(normalizedPayload.config.axis.strokeWidth);
    if (!Number.isFinite(payloadWidth) || payloadWidth <= 0) return null;
    normalizedPayload.config.axis.strokeWidth = '__PRISM_AXIS_THICKNESS__';
    return {
      projection: { payload: normalizedPayload, layout: normalizedLayout, metadata: normalizedMetadata },
      payloadWidth
    };
  }

  function isLegacyBoxAxisThicknessProof(proof, payload) {
    return [3, 4].includes(proof?.schemaVersion)
      && proof.axisThicknessSupported === false
      && Object.prototype.hasOwnProperty.call(proof.fingerprints || {}, BOX_AXIS_THICKNESS_PATH)
      && payload?.type === 'box'
      && Number.isFinite(Number(payload?.config?.axis?.strokeWidth))
      && Number(payload.config.axis.strokeWidth) > 0;
  }

  function normalizeSavebackOwnership(projection) {
    // These fields identify Graphitix's mounted owner and are rehomed on
    // archive reopen. They are not Prism edits. Do not normalize table values,
    // titles, filters, or arbitrary strings that happen to contain an owner ID.
    for (const node of Object.values(projection.layout || {})) {
      if (!node || typeof node !== 'object' || !node.dataset) continue;
      for (const key of ['workspaceTabId', 'tabId']) {
        if (/^workspace-\d+$/.test(String(node.dataset[key] || ''))) node.dataset[key] = '__PRISM_GRAPH_OWNER__';
      }
      const scope = node.dataset.resizerProportionalFontResizeScope;
      if (typeof scope === 'string') {
        node.dataset.resizerProportionalFontResizeScope = scope.replace(/::@tab:workspace-\d+/g, '::@tab:__PRISM_GRAPH_OWNER__');
      }
    }
    return projection;
  }

  function normalizePrismPresentationAliases(projection) {
    const config = projection?.payload?.config;
    if (!config || !Array.isArray(config.prismDatasetPresentation)) return projection;
    // Scatter keeps legacy per-series aliases for payload compatibility. The
    // dataset records are the canonical saveback representation; aliases are
    // derived mirrors and must not make an otherwise unchanged graph appear
    // unsupported during the save proof comparison.
    delete config.prismXYPresentation;
    delete config.prismXYUncertaintyVisible;
    const component = projection.payload.type;
    const model = getDatasetPresentation();
    if(['line','scatter'].includes(component) && !config.inputData && model){
      const expected = model.xyUncertaintyFromRecords(config,component);
      const dormant = ['none','individual','individual-means'].includes(expected.uncertaintyDisplay);
      if(config.uncertaintyDisplay === expected.uncertaintyDisplay
        && (config.uncertaintyMetric === expected.uncertaintyMetric || (dormant && ['sd','sem','ci','range'].includes(config.uncertaintyMetric)))){
        delete config.uncertaintyMetric;
        if(component === 'scatter') delete config.uncertaintyDisplay;
      }
    }
    return projection;
  }

  function trimPrismPadding(data) {
    if (!Array.isArray(data) || !data.every(row => Array.isArray(row))) return data;
    const empty = value => value === '' || value === null || value === undefined;
    let rowCount = data.length;
    while (rowCount > 0 && data[rowCount - 1].every(empty)) rowCount -= 1;
    const rows = data.slice(0, rowCount);
    let width = rows.reduce((maximum, row) => Math.max(maximum, row.length), 0);
    while (width > 0 && rows.every(row => empty(row[width - 1]))) width -= 1;
    return rows.map(row => row.slice(0, width));
  }

  function normalizeSavebackProjection(projection, schemaVersion) {
    // Style addressing is a Graphitix schema marker, not a native graph edit.
    if(projection.payload?.type === 'box' && projection.payload.config){
      const config = projection.payload.config;
      delete config.styleIndexing;
      if(config.prismAnalysisEdit == null) delete config.prismAnalysisEdit;
      if(config.groupSpacing == null) delete config.groupSpacing;
      // An older typed Strip graph and its migrated Point plot have the
      // same native meaning only when the migrated controls agree exactly
      // with the historical presentation. Never alias raw Point plots or
      // edited active controls: those require a certified native encoder.
      const point = config.pointPlot;
      if(config.inputData && config.graphType === 'point' && point
        && Object.keys(point).length === 4
        && point.center === (config.summaryCenter ?? 'line')
        && point.summary === (config.individualSummary || 'mean-sd')
        && point.observations === false && point.errorMode === 'both'){
        config.graphType = 'strip';
        delete config.pointPlot;
        for(const field of ['borderWidths','traceShapeStylesByType','summaryStylesByType','traceShapeGlobalStylesByType','summaryGlobalStylesByType']){
          const map = config[field];
          if(map && Object.hasOwn(map,'strip') && Object.hasOwn(map,'point')
            && JSON.stringify(map.point) === JSON.stringify(map.strip)){
            delete map.point;
          }
        }
      }
      // The newly introduced inactive defaults are not edits to an older
      // native graph. Preserve non-default settings and active changes.
      if(config.graphType !== 'point'){
        const point = config.pointPlot;
        if(point && Object.keys(point).length === 4 && point.summary === 'mean-sd'
          && point.center === 'symbol' && point.observations === false && point.errorMode === 'both'){
          delete config.pointPlot;
        }
        if(config.borderWidths?.point === '1') delete config.borderWidths.point;
      }
    }
    // Normalize only equivalent legacy representations. Edited settings still
    // produce changed paths and require independently qualified write authority.
    if(projection.payload?.type === 'box' && projection.payload.config){
      const config = projection.payload.config;
      const legacy = config.prismGraphPresentation;
      const legacyCategory = legacy?.kind === 'grouped-category-summary' && legacy.summaryScope === 'category';
      const category = config.summaryScope === 'category' || (config.summaryScope !== 'series' && legacyCategory);
      if(category || legacyCategory) config.summaryScope = category ? 'category' : 'series';
      else delete config.summaryScope;
    }
    if(projection.payload?.type === 'pie' && projection.payload.config){
      const config = projection.payload.config;
      if(config.stackOrder === 'bottom-up') delete config.stackOrder;
      const visible = typeof config.showTotal === 'boolean' ? config.showTotal : config.prismTotalVisible === true;
      delete config.prismTotalVisible;
      if(visible) config.showTotal = true;
      else delete config.showTotal;
    }
    // A table selection, scroll position, or auto-sized column is local
    // Graphitix UI state. Prism Save intentionally drops these values.
    if (schemaVersion < 6 && projection.metadata && typeof projection.metadata === 'object') {
      delete projection.metadata.uiState;
    }
    // The grid materializes absent cells as empty strings on capture. Normalize
    // only that representation difference; actual cell values remain protected.
    const rawData = projection.payload?.data;
    if (schemaVersion >= 6 && Array.isArray(rawData) && rawData.every(row => Array.isArray(row))) {
      const width = rawData.reduce((maximum, row) => Math.max(maximum, row.length), 0);
      for (const row of rawData) {
        while (row.length < width) row.push('');
        for (let index = 0; index < row.length; index += 1) {
          if (row[index] == null || row[index] === '') row[index] = '';
        }
      }
      // Graphitix grids pad imported Prism tables for editing. Prism stores
      // only the used source rectangle, so padding must not look like a data
      // edit when a layout/style action causes a fresh payload capture.
      projection.payload.data = trimPrismPadding(rawData);
    }
    if (schemaVersion >= 3) normalizeSavebackOwnership(projection);
    if (schemaVersion >= 6) {
      normalizePrismPresentationAliases(projection);
      const dataset = projection.layout?.svgBox?.dataset;
      if(dataset){
        for(const axis of ['X', 'Y']){
          const key = 'cartesianAxisLength' + axis;
          if(Object.hasOwn(dataset, key)) dataset[key] = readSavebackNumericValue(projection, '/layout/svgBox/dataset/' + key);
        }
      }
    }
    if(projection.payload?.type==='roc'&&projection.payload.stats){
      // These are computed from the owner scores and interval settings, not
      // independent native options. Never suppress the interval or test inputs.
      for(const field of Object.keys(projection.payload.stats)){
        if(prismCapabilities.isAnalysisComputedPath('/payload/stats/'+field,'roc')){
          delete projection.payload.stats[field];
        }
      }
    }
    if (schemaVersion >= 5) {
      // This is a draw publication counter, not graph geometry or user state.
      for (const node of Object.values(projection.layout || {})) {
        if (node && typeof node === 'object' && node.dataset) {
          delete node.dataset.cartesianPublicationGeneration;
        }
      }
    }
    return projection;
  }

  function samePrimaryViewMatrix(raw, payload){
    if (!Array.isArray(raw?.data) || !Array.isArray(payload?.data)) return false;
    const normalize = matrix => trimPrismPadding(matrix.map(row =>
      Array.isArray(row) ? row.map(cell => String(cell ?? '')) : row));
    return sameCanonicalValue(normalize(raw.data),normalize(payload.data));
  }

  // Verify a replayable ordinary result, not a saved native result or a
  // revision stamp in isolation. The writer also supplies the recipe bound
  // to the actual retained native source, independently of saved metadata.
  api.verifySavedColumnStatisticsViews = function verifySavedColumnStatisticsViews(payload, metadata, nativeRecipe = null){
    const views = payload?.dataViews?.views, config = payload?.config;
    const persistence = Shared.dataViewPersistence;
    const hasExclusions = value => ['rows','cols','cells'].some(key=>value?.[key]?.length);
    if(payload?.type !== 'box' || config?.tableFormat !== 'single' || config.inputData?.format?.kind === 'summary'
      || !Array.isArray(views) || !persistence?.replayTransform
      || (payload.activeDataViewId != null && payload.activeDataViewId !== 'raw')
      || (payload.dataViews.activeViewId != null && payload.dataViews.activeViewId !== 'raw')
      || Object.keys(payload.filters?.columns || {}).length || hasExclusions(payload.exclusions)
      || (metadata?.uiState?.table?.sort != null && (!Array.isArray(metadata.uiState.table.sort)
        || metadata.uiState.table.sort.length))) return [];
    const raw = views.filter(view=>view?.id === 'raw' && view.kind === 'raw');
    const outputs = views.filter(view=>view?.transformSpec?.type === 'columnStatistics'
      || String(view?.computationKey || '').startsWith('prism:column-statistics:'));
    if(raw.length !== 1 || raw[0].readOnly === true || hasExclusions(raw[0].exclusions)
      || Object.keys(raw[0].filters?.columns || {}).length || outputs.length !== 1
      || !samePrimaryViewMatrix(raw[0],payload)) return [];
    const validMatrix = matrix=>matrix.every(row=>Array.isArray(row)
      && row.every(cell=>typeof cell !== 'string' || !cell.trimStart().startsWith('=')));
    if(!validMatrix(raw[0].data) || !validMatrix(payload.data)) return [];
    const view=outputs[0], spec=view.transformSpec;
    const definitions=(Array.isArray(config.prismAnalyses)?config.prismAnalyses:[])
      .map(item=>Shared.prismAnalyses?.parameterOnlyDefinition(item))
      .filter(item=>item?.id === spec?.analysisId && item.status === 'supported'
        && item.analysisClass === 'COLUMN_STATISTICS' && item.engine === 'dataViews');
    if(definitions.length !== 1 || !Array.isArray(spec?.sourceColumnIndexes)
      || !sameCanonicalValue(view.transformOptions,{}) || view.shareExclusions !== false) return [];
    const definition=definitions[0];
    const expectedRecipe={...definition.settings,sourceColumnIndexes:spec.sourceColumnIndexes};
    if(!sameCanonicalValue(spec,expectedRecipe)
      || (nativeRecipe && !sameCanonicalValue(nativeRecipe,expectedRecipe))) return [];
    const result=persistence.replayTransform(raw[0].data,view,raw[0]);
    if(result?.ok !== true || !persistence.verifyComputedViewOutput(views,view,{
      computationKey:'prism:column-statistics:'+definition.id,transformType:'columnStatistics',
      replayable:true,data:result.data
    })) return [];
    // Component publication carries revision/owner diagnostics which the
    // ordinary replay replaces with the calculation summary. Verify the
    // complete scientific summary in either already-existing representation.
    if(!sameCanonicalValue(view.summary,result.summary)){
      const {sourceRevision,inputSignature,settingsSignature,ownerTabId,ownerGeneration,...summary}=view.summary || {};
      let settings;
      try{settings=JSON.parse(settingsSignature);}catch(_error){return [];}
      if(!sameCanonicalValue(summary,result.summary) || sourceRevision !== raw[0].revision
        || !inputSignature || inputSignature !== Shared.hot?.computeSourceContentSignature?.(raw[0].data)
        || !sameCanonicalValue(settings,{parameters:definition.nativeDescriptor.parameters,
          datasetIds:spec.datasetIds,sourceColumnIndexes:spec.sourceColumnIndexes})
        || typeof ownerTabId !== 'string' || !ownerTabId
        || !Number.isSafeInteger(ownerGeneration) || ownerGeneration < 0) return [];
    }
    return [view.id];
  };

  // Protect all view definitions, including user-facing titles, options and
  // exclusions. The primary matrix duplicates owner data, irrespective of
  // whether it is editable. Computed-primary owners also have runtime-only
  // results whose data is derived by the ordinary DataViews manager.
  async function primaryViewDefinitionHash(payload, verifiedViewIds = null, verifiedSummaryViewIds = null) {
    const views = payload?.dataViews?.views;
    if (!Array.isArray(views) || !views.length) return null;
    const raw = views.filter(view => view?.id === 'raw' && view.kind === 'raw');
    if (raw.length !== 1 || !samePrimaryViewMatrix(raw[0],payload)) return null;
    const definitions = views.map(view => {
      if (view === raw[0]) {
        const { data: _data, revision: _revision, ...definition } = view;
        return definition;
      }
      const runtimeResult = view?.transformSpec?.runtimeOnly === true && view.replayable === false;
      const verifiedOutput = verifiedViewIds?.has(view.id);
      if (view?.kind !== 'derived' || view.sourceViewId !== raw[0].id
        || !(runtimeResult || verifiedOutput) || !view.computationKey || view.replayProof != null) return view;
      const { data: _data, revision: _revision, sourceDatasetRevision: _sourceRevision,
        sourceDataStale: _stale, summary: _summary, ...definition } = view;
      // A reopened owner may mark runtime results stale before recomputation.
      // That lifecycle bookkeeping is not an edit. For editable primaries,
      // omit result values only for views independently verified by the owner.
      // Keep summaries unless the same independent computation also
      // verifies the complete summary record (not just the output matrix).
      if (raw[0].readOnly === true) return definition;
      if (verifiedViewIds?.has(view.id)) return verifiedSummaryViewIds?.has(view.id)
        ? definition : { ...definition, summary: _summary };
      return { ...definition, data: _data, summary: _summary };
    });
    return sha256(new TextEncoder().encode(JSON.stringify(canonicalJsonValue(verifiedViewIds ? [[...verifiedViewIds].sort(), definitions] : definitions))));
  }

  function xyPredictionView(payload){
    if(!['scatter','line'].includes(payload?.type)||payload.config?.inputData) return null;
    const views=payload.dataViews?.views;
    if(!Array.isArray(views)) return null;
    const matches=views.filter(view=>view.computationKey===payload.type+':predictions');
    if(matches.length!==1) return null;
    const view=matches[0],persistence=Shared.dataViewPersistence,report=view.summary?.report;
    if(report?.status!=='ok'||!Array.isArray(report.outcomes)||!report.outcomes.length
      ||new Set(report.outcomes.map(row=>row.datasetId)).size!==1
      ||!persistence?.verifyXYPredictionArchiveReceipt(view)||view.sourceDataStale===true
      ||!persistence.verifyComputedViewOutput(views,view,{computationKey:payload.type+':predictions',
        transformType:'xy-predictions',data:Shared.regressionTools.projectXYPredictionMatrix(report,
          [{datasetId:report.outcomes[0].datasetId,label:view.data[1]?.[0]}])})) return null;
    return view;
  }

  async function xyPredictionDefinitionHash(payload,projection){
    const view=xyPredictionView(payload);
    return view?primaryViewDefinitionHash(projection.payload,new Set([view.id]),new Set([view.id])):null;
  }

  // A verified terminal presentation may be selected without changing
  // the primary scientific input. Admit this contextual local preference
  // only after the caller has proved the complete original view definitions
  // and independently admitted each eligible output. Do not globally
  // classify active DataViews selection as local: a derived input can
  // genuinely change the analysis.
  function verifiedPrimaryPresentationNavigation(proof,payload,verifiedIds,changedPaths){
    const paths=['/payload/activeDataViewId','/payload/dataViews/activeViewId'];
    const changed=paths.filter(path=>changedPaths.includes(path));
    if(!changed.length) return [];
    const views=payload.dataViews?.views,selected=payload.activeDataViewId;
    if(!Array.isArray(views)||selected!==payload.dataViews.activeViewId) return null;
    const persistence=Shared.dataViewPersistence;
    const eligible=['raw',...verifiedIds].filter(id=>{
      const view=views.find(item=>item.id===id);
      return !!view&&(id==='raw'||persistence.isPresentationView(view))
        &&persistence.resolveAnalysisViewId(views,id)==='raw';
    });
    if(!eligible.includes(selected)) return null;
    const original=eligible.filter(id=>paths.every(path=>
      proof.fingerprints?.[path]===lightweightDigest(JSON.stringify(id))));
    if(original.length!==1||original[0]===selected||changed.length!==paths.length) return null;
    return changed;
  }

  // Protect all other views, their contents and every view definition.
  // Source/recipe and numerical authority remain in the native transaction.
  api.verifyXYPredictionRecipeTransition=async (proof,payload,layout,metadata,origin,comparison)=>{
    if(proof?.schemaVersion!==7||!isSha256(proof.xyPredictionDefinitionHash)) return null;
    const field=payload?.type==='scatter'?'stats':payload?.type==='line'?'regression':null;
    if(!field||!origin?.enabled) return null;
    const path='/payload/config/'+field+'/predictionSettings';
    const expected={};
    pathFingerprint(origin,path,expected);
    const baseline=Object.keys(proof.fingerprints||{}).filter(key=>key===path||key.startsWith(path+'/'));
    if(baseline.length!==Object.keys(expected).length
      ||baseline.some(key=>proof.fingerprints[key]!==expected[key])) return null;
    const view=xyPredictionView(payload);
    if(!view||!comparison.changedPaths?.some(key=>key===path||key.startsWith(path+'/'))) return null;
    const projection=normalizeSavebackProjection({payload:canonicalJsonValue(payload),
      layout:canonicalJsonValue(layout),metadata:canonicalJsonValue(metadata)},6);
    if(await xyPredictionDefinitionHash(payload,projection)!==proof.xyPredictionDefinitionHash) return null;
    const navigation=verifiedPrimaryPresentationNavigation(proof,payload,[view.id],comparison.changedPaths);
    if(!navigation||comparison.changedPaths.some(key=>key!=='/payload/dataViews/views'
      &&key!==path&&!key.startsWith(path+'/')&&!navigation.includes(key))) return null;
    return {path,view,settings:payload.config[field].predictionSettings,
      localPaths:[...new Set([...comparison.localPaths,...navigation])]};
  };

  // The ordinary curve confidence preference is authoritative. Scatter's
  // two persisted fit-spec mirrors must express that exact same edit.
  // All other owner fields and scientific inputs remain protected.
  api.verifyXYCurveConfidenceRecipeTransition=(proof,payload,origin,comparison)=>{
    if(proof?.schemaVersion!==7||![90,95].includes(origin)
      ||!['scatter','line'].includes(payload?.type)||payload.config?.inputData
      ||payload.activeDataViewId!=='raw'||payload.dataViews?.activeViewId!=='raw') return null;
    const path='/payload/config/regression/curveConfidenceLevel';
    const paths=payload.type==='scatter'?[path,
      '/payload/config/regression/fitSpec/curveConfidenceLevel',
      '/payload/config/stats/fitSpec/curveConfidenceLevel']:[path];
    const target=payload.config.regression?.curveConfidenceLevel;
    if(![90,95].includes(target)||target===origin
      ||comparison.changedPaths?.length!==paths.length
      ||!paths.every(key=>comparison.changedPaths.includes(key)
        &&proof.fingerprints?.[key]===lightweightDigest(JSON.stringify(origin))
        &&readJsonPointer({payload},key)===target)) return null;
    return {path,settings:target,localPaths:comparison.localPaths};
  };

  function verifiedPrimaryViewDefinitionHash(payload, metadata) {
    if (!Array.isArray(payload?.dataViews?.views)) return null;
    if (payload.type === 'hist') {
      const ids = Shared.histFrequencyModel?.verifySavedRawFrequencyViews(payload,metadata?.uiState?.table);
      return ids?.length ? primaryViewDefinitionHash(payload,new Set(ids),new Set(ids)) : null;
    }
    if (payload.type === 'box') {
      const ids = api.verifySavedColumnStatisticsViews(payload,metadata);
      return ids.length ? primaryViewDefinitionHash(payload,new Set(ids),new Set(ids)) : null;
    }
    if (payload.type === 'heatmap') {
      const ids=global.Components?.heatmap?.verifySavedRawCorrelationViews?.(payload,metadata?.uiState?.table);
      return ids?.length ? primaryViewDefinitionHash(payload,new Set(ids),new Set(ids)) : null;
    }
    if (!['line','scatter'].includes(payload.type) || !payload.dataViews.views.some(view =>
      view?.computationKey === `${payload.type}:residuals` || view?.computationKey === `${payload.type}:residual-qq`)) return null;
    const ids = global.Components?.[payload.type]?.verifySavedRawRegressionViews?.(payload, metadata?.uiState?.table);
    return ids?.length ? primaryViewDefinitionHash(payload, new Set(ids)) : null;
  }

  // Save proofs have two independent authorities. Prism controls the native
  // state; Graphitix alone controls local preferences. A native commit must
  // never advance the local baseline, including when a property is deleted.
  function partitionSavebackState(projection) {
    const fingerprints = {};
    pathFingerprint(projection.payload, '/payload', fingerprints);
    pathFingerprint(projection.layout, '/layout', fingerprints);
    pathFingerprint(projection.metadata, '/metadata', fingerprints);
    const nativeValues = {};
    const localValues = {};
    for (const path of Object.keys(fingerprints)) {
      const serialized = JSON.stringify(readJsonPointer(projection, path));
      const value = serialized === undefined ? 'undefined' : serialized;
      const kind = prismSaveDisposition(path,projection.payload?.type)?.kind;
      if (kind === 'graphitix-local') localValues[path] = value;
      else if (kind !== 'derived-transient') nativeValues[path] = value;
    }
    return { fingerprints, nativeValues, localValues };
  }

  async function hashCanonicalPartition(values) {
    return sha256(new TextEncoder().encode(JSON.stringify(values)));
  }

  async function joinedDomainHash(nativeInvariantHash, localInvariantHash) {
    return sha256(new TextEncoder().encode(JSON.stringify([nativeInvariantHash, localInvariantHash])));
  }

  const isSha256 = value => /^[a-f0-9]{64}$/i.test(String(value || ''));

  api.createSavebackProof = async function createSavebackProof(payload, layout, metadata = {}) {
    const projection = normalizeSavebackProjection({
      payload: canonicalJsonValue(payload),
      layout: canonicalJsonValue(layout),
      metadata: canonicalJsonValue(metadata)
    }, 6);
    const { fingerprints, nativeValues, localValues } = partitionSavebackState(projection);
    const nativeInvariantHash = await hashCanonicalPartition(nativeValues);
    const localInvariantHash = await hashCanonicalPartition(localValues);
    const invariantHash = await joinedDomainHash(nativeInvariantHash, localInvariantHash);
    const axisWidth = Number(projection.payload?.config?.axis?.strokeWidth);
    const axisThicknessSupported = Number.isFinite(axisWidth) && axisWidth > 0
      && ['box', 'line', 'scatter', 'survival'].includes(String(projection.payload?.type || metadata?.type || ''));
    const numericFields = {}, analysisFields={};
    for(const path of Object.keys(fingerprints)){
      if(prismCapabilities.isAnalysisBaselinePath(path, projection.payload?.type)) analysisFields[path]=readJsonPointer(projection,path);
      if(isPrismNumericStylePath(path)) numericFields[path] = readJsonPointer(projection, path);
    }
    const styleFields = {};
    for (const path of Object.keys(fingerprints)) {
      if (isPrismSeriesStylePath(path)) styleFields[path] = readJsonPointer(projection, path);
    }
    const textFields = {};
    for (const path of Object.keys(fingerprints)) {
      if (isPrismTextPath(path)) textFields[path] = readJsonPointer(projection, path);
    }
    return {
      schemaVersion: 7,
      primaryViewDefinitionHash: await primaryViewDefinitionHash(projection.payload),
      verifiedPrimaryViewDefinitionHash: await verifiedPrimaryViewDefinitionHash(projection.payload, projection.metadata),
      xyPredictionDefinitionHash: await xyPredictionDefinitionHash(payload,projection),
      nativeInvariantHash,
      localInvariantHash,
      axisThicknessSupported,
      invariantHash,
      axisThicknessPx: axisThicknessSupported ? axisWidth : null,
      numericFields,
      analysisFields,
      styleFields,
      textFields,
      fingerprints
    };
  };

  api.promoteNativeSavebackProof = async function promoteNativeSavebackProof(proof, payload, layout, metadata = {}) {
    if (!proof || ![6, 7].includes(proof.schemaVersion)) {
      throw new Error('Cannot promote a Prism baseline without a current source proof.');
    }
    const previous = await api.compareSavebackProof(proof, payload, layout, metadata);
    if (!previous.valid) throw new Error('Cannot promote an unsupported or incomplete Prism owner state.');
    if (proof.schemaVersion === 6 && previous.localPaths.length) {
      throw new Error('Legacy Prism proof cannot promote mixed native and Graphitix-local changes.');
    }
    const next = await api.createSavebackProof(payload, layout, metadata);
    if (proof.schemaVersion === 6) return next; // Safe: no local edits to preserve.

    // Keep original local leaf identities (including removed/empty objects)
    // and their SHA-256 authority. Only the independently hashed native domain
    // may advance following verified native readback.
    for (const path of Object.keys(next.fingerprints)) {
      if (prismSaveDisposition(path)?.kind === 'graphitix-local') delete next.fingerprints[path];
    }
    for (const [path, fingerprint] of Object.entries(proof.fingerprints || {})) {
      if (prismSaveDisposition(path)?.kind === 'graphitix-local') next.fingerprints[path] = fingerprint;
    }
    next.localInvariantHash = proof.localInvariantHash;
    next.invariantHash = await joinedDomainHash(next.nativeInvariantHash, next.localInvariantHash);
    return next;
  };

  api.compareSavebackProof = async function compareSavebackProof(proof, payload, layout, metadata = {}, {groupedConditionTransform = null} = {}) {
    if (!proof || ![1, 2, 3, 4, 5, 6, 7].includes(proof.schemaVersion) || !isSha256(proof.invariantHash)) {
      return { valid: false, reason: 'missing-baseline-proof', changedPaths: [] };
    }
    if (proof.schemaVersion === 6 || proof.schemaVersion === 7) {
      if (proof.schemaVersion === 7 && (!isSha256(proof.nativeInvariantHash)
        || !isSha256(proof.localInvariantHash)
        || proof.invariantHash !== await joinedDomainHash(proof.nativeInvariantHash, proof.localInvariantHash))) {
        return { valid: false, reason: 'invalid-dual-baseline-proof', changedPaths: [] };
      }
      const projection = normalizeSavebackProjection({
        payload: canonicalJsonValue(payload),
        layout: canonicalJsonValue(layout),
        metadata: canonicalJsonValue(metadata)
      }, 6);
      const { fingerprints, nativeValues, localValues } = partitionSavebackState(projection);
      const invariantHash = proof.schemaVersion === 7
        ? await joinedDomainHash(await hashCanonicalPartition(nativeValues), await hashCanonicalPartition(localValues))
        : await sha256(new TextEncoder().encode(JSON.stringify(projection)));
      // The writer supplies this transform only after verifying the complete
      // native source/graph closure. Compare in the target condition address
      // space; do not mutate or promote the original saved proof. New slots
      // have no baseline, and non-condition fields retain their original
      // identity. Genuine edits on surviving slots still reach the codecs.
      const styleModel = groupedConditionTransform && projection.payload?.type === 'box'
        ? global.Components?.__models?.boxIndexedStyles
          || (typeof require === 'function' ? require('../components/boxIndexedStylesModel.js') : null)
        : null;
      if (groupedConditionTransform && !styleModel) {
        return {valid:false,reason:'missing-structural-style-model',changedPaths:[]};
      }
      const projectFields = fields => {
        if (!styleModel) return fields || {};
        const result = {};
        for (const [path,value] of Object.entries(fields || {})) {
          const target = styleModel.projectConditionStylePath(path, groupedConditionTransform);
          if (target === null) continue;
          if (Object.hasOwn(result,target)) throw new Error('Ambiguous structural style baseline.');
          result[target] = value;
        }
        return result;
      };
      const before = projectFields(proof.fingerprints);
      const legacyInlineArrays = Object.keys(before).filter(path =>
        /^\/payload\/config\/fontStyles\/(?:graphTitle|xTitle|yTitle)\/inlineSegments$/.test(path)
        && fingerprints[path] === undefined);
      const ignoredLegacyInlinePaths = new Set();
      for (const path of legacyInlineArrays) {
        const currentArray = readJsonPointer(projection, path);
        const serialized = JSON.stringify(canonicalJsonValue(currentArray));
        const digest = lightweightDigest(serialized === undefined ? 'undefined' : serialized);
        if (before[path] === digest) {
          ignoredLegacyInlinePaths.add(path);
          for (const candidate of Object.keys(fingerprints)) {
            if (candidate.startsWith(`${path}/`)) ignoredLegacyInlinePaths.add(candidate);
          }
        }
      }
      const paths = new Set([...Object.keys(before), ...Object.keys(fingerprints)]);
      const emptyObject = lightweightDigest('{}');
      const parents = new Set();
      for (const path of paths) {
        let end = path.lastIndexOf('/');
        while (end > 0) {
          parents.add(path.slice(0, end));
          end = path.lastIndexOf('/', end - 1);
        }
      }
      const lineConfig = projection.payload?.type === 'line' ? projection.payload.config : null;
      const displayPath = '/payload/config/uncertaintyDisplay';
      const metricPath = '/payload/config/uncertaintyMetric';
      const legacyLineDisplay = proof.styleFields?.[displayPath];
      const legacyRecords = proof.styleFields?.['/payload/config/prismDatasetPresentation'];
      const legacyModes = proof.styleFields?.['/payload/config/prismXYPresentation'];
      const legacyLineSettings = lineConfig && !lineConfig.inputData && before[metricPath] === undefined
        ? (legacyLineDisplay === 'source'
          ? getDatasetPresentation()?.xyUncertaintyFromRecords({prismDatasetPresentation:legacyRecords,prismXYPresentation:legacyModes})
          : !legacyRecords?.length && !legacyModes?.length
            ? {uncertaintyDisplay:legacyLineDisplay,uncertaintyMetric:'sd'} : null) : null;
      // Existing archives predate these ordinary control names.
      // Only semantically unchanged historical settings are equivalent.
      const legacyTotalPath = '/payload/config/prismTotalVisible';
      const totalPath = '/payload/config/showTotal';
      const oldTotal = before[legacyTotalPath];
      const sameLegacyTotal = projection.payload?.type === 'pie' && before[totalPath] === undefined
        && oldTotal !== undefined && (
          (oldTotal === lightweightDigest('true') && projection.payload.config?.showTotal === true)
          || ([lightweightDigest('null'),lightweightDigest('false')].includes(oldTotal)
            && projection.payload.config?.showTotal !== true));
      const scopePath = '/payload/config/summaryScope';
      const sameLegacyCategory = projection.payload?.type === 'box' && before[scopePath] === undefined
        && before['/payload/config/prismGraphPresentation/kind'] === lightweightDigest('"grouped-category-summary"')
        && before['/payload/config/prismGraphPresentation/summaryScope'] === lightweightDigest('"category"')
        && projection.payload.config?.summaryScope === 'category';
      const changed = [...paths].filter(path => {
        if(sameLegacyTotal && (path === legacyTotalPath || path === totalPath)) return false;
        if(sameLegacyCategory && path === scopePath) return false;
        if (legacyLineSettings && legacyLineDisplay !== 'source' && path === metricPath
          && lineConfig.uncertaintyMetric === legacyLineSettings.uncertaintyMetric) return false;
        if (legacyLineSettings && legacyLineDisplay === 'source' && path === displayPath
          && lineConfig.uncertaintyDisplay === legacyLineSettings.uncertaintyDisplay) return false;
        if (ignoredLegacyInlinePaths.has(path) || prismCapabilities.isAnalysisComputedPath(path, projection.payload?.type)) return false;
        if (before[path] === fingerprints[path]) return false;
        // ROC archives created before an explicit AUC variance selector used
        // DeLong. Restoring that implicit default is the same computation.
        // An empirical-Q selection (or a change from it) remains a genuine
        // native-meaningful difference and is not authorized by this migration.
        if(projection.payload?.type === 'roc' && path === '/payload/stats/intervalSettings/aucVarianceMethod'){
          const legacyDefault = digest => digest === undefined || digest === lightweightDigest('"delong"');
          if(legacyDefault(before[path]) && legacyDefault(fingerprints[path])) return false;
        }
        // An unset policy already hides nonpositive values on a log axis.
        // The Log control can make that default explicit. Offset is a real
        // transform and must still be rejected by native saveback.
        if (/^\/payload\/config\/logDisplayPolicy\/[xy]$/.test(path)) {
          const isDefault = digest => digest === undefined || digest === lightweightDigest('null')
            || digest === lightweightDigest('"hide"');
          if (isDefault(before[path]) && isDefault(fingerprints[path])) return false;
        }
        // These newly introduced defaults are semantically absent in older
        // payloads. Nonempty equation lists or explicit paint values are real edits.
        if(path === '/payload/config/axis/equationLines'||path==='/payload/config/axis/categoricalSeparators'){
          const empty = digest => digest === undefined || digest === lightweightDigest('[]');
          if(empty(before[path]) && empty(fingerprints[path])) return false;
        }
        if(/^\/payload\/config\/(?:markerFillAlpha|markerOutlineAlpha)$/.test(path)){
          const unset = digest => digest === undefined || digest === lightweightDigest('null');
          if(unset(before[path]) && unset(fingerprints[path])) return false;
        }
        // Empty object fingerprints describe the container, not an extra
        // change when its first child is added or its last child is removed.
        const emptyTransition = (before[path] === emptyObject && fingerprints[path] === undefined)
          || (fingerprints[path] === emptyObject && before[path] === undefined);
        return !emptyTransition || !parents.has(path);
      });
      // Older schema-7 proofs stored this hash only for read-only primaries.
      // Their definitions hash identically under the extended contract.
      const primaryHash = proof.primaryViewDefinitionHash ?? proof.computedPrimaryViewDefinitionHash;
      const primaryDefinitionUnchanged = isSha256(primaryHash)
        && primaryHash === await primaryViewDefinitionHash(projection.payload);
      // Frequency source admission already requires the independent
      // definition even when the ordinary definition is unchanged. Produce
      // that evidence once on the same canonical projection, not by
      // normalizing and recomputing it again in the source owner planner.
      const verifiedPrimaryViewUnchanged = changed.includes('/payload/data')
        && isSha256(proof.verifiedPrimaryViewDefinitionHash)
        && (!primaryDefinitionUnchanged || projection.payload?.type === 'hist')
        && proof.verifiedPrimaryViewDefinitionHash === await verifiedPrimaryViewDefinitionHash(projection.payload, projection.metadata);
      const primaryViewUnchanged = primaryDefinitionUnchanged || verifiedPrimaryViewUnchanged;
      const pathDispositions = changed.map(path => path === '/payload/dataViews/views' && primaryViewUnchanged
        ? { path, kind: 'derived-transient', reason: 'Unchanged primary view definition; its redundant matrix is verified against owner data.' }
        : { path, ...prismSaveDisposition(path, projection.payload?.type) });
      const localPaths = pathDispositions.filter(item => item.kind === 'graphitix-local').map(item => item.path);
      const derivedPaths = pathDispositions.filter(item => item.kind === 'derived-transient').map(item => item.path);
      const changedPaths = pathDispositions
        .filter(item => item.kind !== 'graphitix-local' && item.kind !== 'derived-transient')
        .map(item => item.path);
      const dataPaths = changedPaths.filter(path => path === '/payload/data');
      const unrelatedPaths = changedPaths.filter(path => !isPrismNumericStylePath(path)
        && !isPrismSeriesStylePath(path)
        && !isPrismTextPath(path)
        && !isPrismAnalysisPath(path, projection.payload?.type)
        && !(path === '/payload/data' && ['box', 'line', 'scatter', 'pie', 'survival'].includes(projection.payload?.type)));
      const axisThicknessPx = Number(projection.payload?.config?.axis?.strokeWidth);
      const savePolicy = unrelatedPaths.length
        ? 'blocked-unsupported'
        : localPaths.length
          ? (changedPaths.length ? 'native-save-with-local-differences' : 'no-native-change-with-local-differences')
          : 'exact-native-save';
      return {
        valid: unrelatedPaths.length === 0,
        invariantHash,
        axisThicknessPx: Number.isFinite(axisThicknessPx) ? axisThicknessPx : null,
        allChangedPaths: changed,
        primaryViewUnchanged,
        verifiedPrimaryViewUnchanged,
        changedPaths,
        localPaths,
        derivedPaths,
        pathDispositions,
        numericPaths: changedPaths.filter(isPrismNumericStylePath),
        stylePaths: changedPaths.filter(isPrismSeriesStylePath),
        textPaths: changedPaths.filter(isPrismTextPath),
        analysisPaths: changedPaths.filter(path => isPrismAnalysisPath(path, projection.payload?.type)),
        dataPaths,
        baselineNumericFields: proof.numericFields || {},
        baselineStyleFields: projectFields(proof.styleFields),
        unrelatedPaths,
        savePolicy,
        reason: unrelatedPaths.length ? 'unsupported-source-state-changed' : null
      };
    }
    const axisThicknessSupported = proof.schemaVersion === 1
      || ([3, 4, 5].includes(proof.schemaVersion) && proof.axisThicknessSupported === true);
    const normalized = axisThicknessSupported
      ? replaceBoxAxisThicknessWithSentinel(payload, layout, metadata)
      : { projection: { payload: canonicalJsonValue(payload), layout: canonicalJsonValue(layout), metadata: canonicalJsonValue(metadata) }, payloadWidth: null };
    if (!normalized) return { valid: false, reason: 'axis-thickness-state-inconsistent', changedPaths: [] };
    normalizeSavebackProjection(normalized.projection, proof.schemaVersion);
    const invariantHash = await sha256(new TextEncoder().encode(JSON.stringify(normalized.projection)));
    const fingerprints = {};
    pathFingerprint(normalized.projection.payload, '/payload', fingerprints);
    pathFingerprint(normalized.projection.layout, '/layout', fingerprints);
    if (proof.schemaVersion >= 2) pathFingerprint(normalized.projection.metadata, '/metadata', fingerprints);
    const before = proof.fingerprints || {};
    const paths = new Set([...Object.keys(before), ...Object.keys(fingerprints)]);
    const changedPaths = [...paths].filter(path => before[path] !== fingerprints[path]);
    const legacyAxisProof = !axisThicknessSupported
      && isLegacyBoxAxisThicknessProof(proof, payload);
    if (legacyAxisProof) {
      // Older proof builders fingerprinted the real Box config but did not
      // recognize it as the writable thickness field. Accept only an otherwise
      // byte-for-byte-equivalent projection; retained Prism bytes supply the
      // original point value during writer preflight.
      const currentProjection = normalizeSavebackOwnership({
        payload: canonicalJsonValue(payload),
        layout: canonicalJsonValue(layout),
        metadata: canonicalJsonValue(metadata)
      });
      const currentFingerprints = {};
      pathFingerprint(currentProjection.payload, '/payload', currentFingerprints);
      pathFingerprint(currentProjection.layout, '/layout', currentFingerprints);
      pathFingerprint(currentProjection.metadata, '/metadata', currentFingerprints);
      const legacyPaths = new Set([
        ...Object.keys(before),
        ...Object.keys(currentFingerprints)
      ]);
      const legacyChangedPaths = [...legacyPaths].filter(path => before[path] !== currentFingerprints[path]);
      const changedSourcePaths = legacyChangedPaths.filter(path => !isPrismIgnoredLayoutPath(path));
      const unrelatedLegacyPaths = changedSourcePaths.filter(path => path !== BOX_AXIS_THICKNESS_PATH);
      return {
        valid: unrelatedLegacyPaths.length === 0,
        invariantHash,
        axisThicknessPx: Number(payload.config.axis.strokeWidth),
        changedPaths: changedSourcePaths,
        unrelatedPaths: unrelatedLegacyPaths,
        legacyAxisThicknessBaseline: unrelatedLegacyPaths.length === 0,
        reason: unrelatedLegacyPaths.length === 0 ? null : 'unsupported-source-state-changed'
      };
    }
    const permitted = new Set([BOX_AXIS_THICKNESS_PATH]);
    const changedSourcePaths = changedPaths.filter(path => !isPrismIgnoredLayoutPath(path));
    const unrelatedPaths = changedSourcePaths.filter(path => !permitted.has(path));
    return {
      valid: unrelatedPaths.length === 0,
      invariantHash,
      axisThicknessPx: normalized.payloadWidth,
      changedPaths: changedSourcePaths,
      unrelatedPaths,
      reason: unrelatedPaths.length ? 'unsupported-source-state-changed' : null
    };
  };

  api.hasLegacyBoxAxisThicknessProof = isLegacyBoxAxisThicknessProof;
  api.writeContract = prismCapabilities.contract;
  api.classifyPrismWritePath = prismWriteField;
  api.isPrismNumericStylePath = isPrismNumericStylePath;
  api.isPrismSeriesStylePath = isPrismSeriesStylePath;
  api.isPrismTextPath = isPrismTextPath;
  api.classifyPrismSavePath = prismSaveDisposition;
  api.isPrismIgnoredLayoutPath = isPrismIgnoredLayoutPath;
  api.readJsonPointer = readJsonPointer;
  api.readSavebackNumericValue = readSavebackNumericValue;
  // Exact leaf evidence is a consistency check, not independent authority.
  api.matchesSavebackFingerprint = function matchesSavebackFingerprint(proof, path, value) {
    const serialized = JSON.stringify(canonicalJsonValue(value));
    return proof?.fingerprints?.[path] === lightweightDigest(serialized === undefined ? 'undefined' : serialized);
  };

  // Physical replicates share one native dataset title. The canonical matrix
  // repeats that title to retain its rectangular physical column coordinates.
  // Expand authored header changes at the source commit boundary, not during
  // export or graph rendering. Dataset identity, never equal text, owns aliases.
  api.expandSourceTitleWrites = function expandSourceTitleWrites(binding, record, writes) {
    const columns=binding?.sourceCellMap?.sourceColumns;
    if(!Array.isArray(columns)||!writes.some(write=>write.row===0)) return writes;
    const width=record.cells[0].length;
    if(columns.length!==width||columns.some((column,i)=>!column||column.sourceColumn!==i
      ||column.tableUid!==binding.tableId||!column.datasetUid)) return null;
    const groups=new Map();
    columns.forEach((column,i)=>{
      const key=column.datasetUid;
      if(!groups.has(key)) groups.set(key,[]);
      groups.get(key).push(i);
    });
    const result=new Map(writes.map(write=>[write.row*width+write.col,write]));
    for(const write of writes){
      if(write.row!==0) continue;
      const group=groups.get(columns[write.col]?.datasetUid);
      if(!group) return null;
      for(const col of group){
        if(result.has(col)&&!Object.is(result.get(col).value,write.value)) return null;
        result.set(col,{row:0,col,value:write.value});
      }
    }
    return [...result.values()];
  };
  api.matchesAnalysisBaseline = function matchesAnalysisBaseline(proof,path,value,component) {
    if(!prismCapabilities.isAnalysisBaselinePath(path,component)||proof?.schemaVersion!==7) return false;
    if(proof.analysisFields&&Object.hasOwn(proof.analysisFields,path)){
      return Object.is(proof.analysisFields[path],value);
    }
    // Older schema-7 owners retain the exact source archive/graph SHA-256
    // authority but no separate analysisFields values. Use the existing
    // path fingerprint only as an additional baseline consistency check.
    return api.matchesSavebackFingerprint(proof, path, value);
  };
  api.canonicalJsonValue = canonicalJsonValue;

  async function sha256(bytes) {
    const subtle = resolveSubtleCrypto();
    if (!subtle || typeof subtle.digest !== 'function') {
      throw Object.assign(new Error('SHA-256 is unavailable in this environment.'), {
        code: 'PRISM_SOURCE_HASH_UNAVAILABLE'
      });
    }
    const digest = await subtle.digest('SHA-256', bytes);
    return toHex(new Uint8Array(digest));
  }

  api.sha256 = async function hashPrismBytes(bytes) {
    const value = toBytes(bytes);
    return sha256(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
  };

  api.validateDescriptor = function validateDescriptor(descriptor) {
    const sourceId = descriptor?.sourceId;
    if (typeof sourceId !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(sourceId)
      || descriptor.schemaVersion !== 1 || !['prism', 'pzfx'].includes(descriptor.sourceFormat)
      || !Number.isSafeInteger(descriptor.baselineByteLength)
      || descriptor.baselineByteLength <= 0 || descriptor.baselineByteLength > MAX_SOURCE_BYTES
      || typeof descriptor.baselineHash !== 'string' || !/^[a-f0-9]{64}$/i.test(descriptor.baselineHash)) {
      throw new Error('Invalid Prism source descriptor or unsupported source schema.');
    }
    sourceTableProofIndex(descriptor);
    return descriptor;
  };

  // Canonical source authority is document/table scoped, not graph scoped.
  // The graph proof remains an independent owner-specific state baseline.
  function sourceTableIdentity(binding, transport){
    const identity = {tableId:binding.tableId,dataSheetId:binding.dataSheetId,tableType:binding.tableType,
      dataFormat:binding.dataFormat,datasetIds:binding.datasetIds,
      xDatasetId:binding.xDatasetId||'',rowTitlesDatasetId:binding.rowTitlesDatasetId||''};
    if(transport !== 'pzfx') return identity;
    // Previously saved graph owners may use the exact legacy graph-only
    // spelling. Compare physical table identity without mutating persisted
    // owner state, plot identities, source maps or proof signatures.
    const canonical = (id, role) => {
      const expected = `${identity.tableId}:${role}`;
      return id === `pzfx:${expected}` ? expected : id;
    };
    return {...identity,
      datasetIds:identity.datasetIds?.map((id,index)=>canonical(id,`Y${index+1}`)),
      xDatasetId:canonical(identity.xDatasetId,'x'),
      rowTitlesDatasetId:canonical(identity.rowTitlesDatasetId,'rowTitles')};
  }
  function sourceTableProofIndex(descriptor) {
    const proofs = descriptor?.sourceTableProofs;
    const index = new Map(), sheets = new Set(), datasets = new Set();
    if (proofs === undefined) return index;
    if (!Array.isArray(proofs)) throw new Error('Invalid native source-table proof collection.');
    const identity = value => typeof value === 'string' && value.length > 0;
    for (const proof of proofs) {
      if (!proof || proof.version !== 1 || !identity(proof.tableId) || !identity(proof.dataSheetId)
        || !identity(proof.tableType) || !identity(proof.dataFormat)
        || !Array.isArray(proof.datasetIds) || !proof.datasetIds.length
        || !proof.datasetIds.every(identity)
        || typeof proof.xDatasetId !== 'string' || typeof proof.rowTitlesDatasetId !== 'string'
        || !Number.isSafeInteger(proof.width) || proof.width < 1
        || !Number.isSafeInteger(proof.rowCount) || proof.rowCount < 1
        || !isSha256(proof.sourceHash) || proof.sourceHash !== descriptor.baselineHash
        || !isSha256(proof.matrixHash) || index.has(proof.tableId) || sheets.has(proof.dataSheetId)) {
        throw new Error('Invalid or inconsistent native source-table proof.');
      }
      const physical = sourceTableIdentity(proof,descriptor.sourceFormat);
      const ids = [...physical.datasetIds, physical.xDatasetId, physical.rowTitlesDatasetId].filter(Boolean);
      if (new Set(ids).size !== ids.length || ids.some(id => datasets.has(id)) || proof.width < ids.length) {
        throw new Error('Native source-table proof contains ambiguous physical dataset identities.');
      }
      index.set(proof.tableId, proof);
      sheets.add(proof.dataSheetId);
      ids.forEach(id => datasets.add(id));
    }
    return index;
  }

  function sameCanonicalValue(a, b) {
    return JSON.stringify(canonicalJsonValue(a)) === JSON.stringify(canonicalJsonValue(b));
  }

  function sameSourceProjection(a,b) {
    // Linked row-plan materialization represents the absence of detached
    // local rows either by an omitted property or by an empty map.
    const semantic = projection => ({...projection,detachedLocalRows:projection.detachedLocalRows ?? {}});
    return sameCanonicalValue(semantic(a),semantic(b));
  }

  api.sourceMatrixHash=async function sourceMatrixHash(matrix){
    if(!Array.isArray(matrix)||!matrix.length||!Array.isArray(matrix[0])||!matrix[0].length
      ||matrix.some(row=>!Array.isArray(row)||row.length!==matrix[0].length
        ||row.some(value=>value!=null&&!['string','number','boolean'].includes(typeof value)))) {
      throw new Error('Invalid canonical native source matrix.');
    }
    return sha256(new TextEncoder().encode(JSON.stringify(matrix.map(row=>row.map(value=>String(value??''))))));
  };
  api.createSourceTableProof=async function createSourceTableProof(descriptor,binding,matrix){
    if(!isSha256(descriptor?.baselineHash)||!binding?.tableId||!binding.dataSheetId
      ||!Array.isArray(binding.datasetIds)||!binding.datasetIds.length) throw new Error('Incomplete native source identity.');
    const matrixHash=await api.sourceMatrixHash(matrix);
    const proof = {version:1,sourceHash:descriptor.baselineHash,...sourceTableIdentity(binding,descriptor.sourceFormat),
      width:matrix[0].length,rowCount:matrix.length,matrixHash};
    sourceTableProofIndex({...descriptor,sourceTableProofs:[proof]});
    return proof;
  };
  api.registerSourceTableProof = function registerSourceTableProof(descriptor, proof) {
    const index = sourceTableProofIndex(descriptor);
    const existing = index.get(proof.tableId);
    if (existing) {
      const physicalProof = value => ({...value,...sourceTableIdentity(value,descriptor.sourceFormat)});
      if (!sameCanonicalValue(physicalProof(existing),physicalProof(proof))) throw new Error('Conflicting native source-table baselines.');
      return existing;
    }
    const next = [...index.values(),proof];
    sourceTableProofIndex({...descriptor,sourceTableProofs:next});
    descriptor.sourceTableProofs = next;
    return proof;
  };

  api.getSourceTableProof=function getSourceTableProof(descriptor,binding){
    const proof = sourceTableProofIndex(descriptor).get(binding?.tableId);
    return proof && sameCanonicalValue(sourceTableIdentity(proof,descriptor.sourceFormat),sourceTableIdentity(binding,descriptor.sourceFormat)) ? proof : null;
  };

  // Validate persisted proof references independently of the current render.
  api.validateSourceBindingProof = function validateSourceBindingProof(descriptor, binding) {
    const index = sourceTableProofIndex(descriptor);
    const proof = index.get(binding?.tableId);
    if (binding?.retentionProof && binding.retentionProof.sourceHash !== descriptor?.baselineHash) {
      throw new Error('Retained native object baseline does not belong to this source.');
    }
    if ((proof || binding?.sourceTableOnly) && (!proof || !sameCanonicalValue(sourceTableIdentity(proof,descriptor.sourceFormat),sourceTableIdentity(binding,descriptor.sourceFormat)))) {
      throw new Error('Missing or inconsistent native source-table proof.');
    }
    return proof || null;
  };

  // Graph-local cells cannot be written into the native physical matrix.
  // This is a view invariant, so check it for each owner, not just for
  // whichever owner supplies the one physical source write.
  api.validateSourceViewCells = function validateSourceViewCells(binding, tab) {
    const baseline = binding.sourceProjection;
    const projection = tab.dataBindings?.[0]?.projection || baseline;
    if (!baseline || !projection) throw new Error('Native source projection is missing.');
    for (const [row, cells] of projection.cells.entries()) {
      for (const [col, index] of cells.entries()) {
        if (index !== null) continue;
        const key = projection.rowPlan?.keys?.[row - projection.rowPlan.headerRows];
        const block = key ? baseline.rowPlan?.blocks?.[Number(key.split(':')[0])] : null;
        const expected = block ? block.local[col] : baseline.local[row]?.[col];
        if (String(tab.payload?.data?.[row]?.[col] ?? '') !== String(expected ?? '')) {
          throw new Error('A graph-local cell has no corresponding native Prism dataset.');
        }
      }
    }
  };

  // Primary source data and native graph ancestry are independent roles.
  // A frequency graph uses original observations as its editable local input;
  // its generated native result remains an unqualified write dependency.
  function isFrequencySourceBinding(binding) {
    const relation = binding?.derivedFrequency;
    const id = value => typeof value === 'string' && value.length > 0;
    return !!relation && Object.keys(relation).sort().join(',') === 'analysisId,graphId,resultDatasetId,sourceDatasetIds'
      && binding.sourceFormat === 'prism' && binding.component === 'hist'
      && binding.tableType === 'column' && binding.dataFormat === 'y_single'
      && !!binding.sourceProjection && !binding.sourceTableOnly && !binding.sourceComputation && !binding.derivedTransform
      && id(relation.analysisId) && id(relation.graphId) && relation.graphId === binding.graphId
      && id(relation.resultDatasetId) && Array.isArray(relation.sourceDatasetIds)
      && relation.sourceDatasetIds.length === 1 && id(relation.sourceDatasetIds[0])
      && relation.resultDatasetId !== relation.sourceDatasetIds[0]
      && sameCanonicalValue(relation.sourceDatasetIds,binding.datasetIds)
      && sameCanonicalValue([relation.resultDatasetId],binding.graphDatasetIds);
  }

  // Eligibility for preparing a copy is not authority to write a graph.
  // The retained native cache planner must still validate the complete
  // dependency closure and original/current observation proofs.
  api.isFrequencySourceCopyCandidate = function isFrequencySourceCopyCandidate(binding, view) {
    const proof = binding?.savebackProof;
    return isFrequencySourceBinding(binding) && !!view && !view.computed
      && binding.prismProfile?.formatVersion === '1-2-0'
      && !binding.retentionOnly && !binding.tableRetentionOnly
      && proof?.schemaVersion === 7 && isSha256(proof.prismGraphBinaryHash)
      && isSha256(proof.verifiedPrimaryViewDefinitionHash);
  };

  api.nativeSourceRole = function nativeSourceRole(binding, view) {
    if (binding?.derivedFrequency != null) {
      if (!isFrequencySourceBinding(binding) || view?.computed) {
        throw new Error('Invalid native frequency source/result relationship.');
      }
      return 'dependent-raw';
    }
    return view?.computed || binding?.sourceComputation || binding?.derivedTransform
      ? 'computed-primary' : 'raw-primary';
  };

  // This is a candidate source owner, not native cache authority. Only
  // a complete original/current independent frequency proof, unchanged
  // view definition and fixed physical source mapping may enter the native
  // dependency planner. That planner still has to resolve the retained ZIP.
  // Geometry is a separate graph edit. Keep it in the full proof for
  // the numeric writer, outside the source and analysis transition.
  api.isAxisLengthPath = path => /^\/layout\/svgBox\/dataset\/cartesianAxisLength[XY]$|^\/payload\/config\/axis\/prismAxisTargetPx\/[xy]$/.test(path);

  async function verifyFrequencySourceEdit(entry, group, projection, frequencyOriginFor) {
    const {binding,tab} = entry;
    const proof = binding.savebackProof;
    if (!api.isFrequencySourceCopyCandidate(binding,tab.dataBindings?.[0])
      || tab.type !== 'hist' || tab.payload?.type !== 'hist'
      || tab.linkedSourceData.length !== group.proof.rowCount
      || !sameCanonicalValue(tab.linkedSourceData[0],binding.sourceHeader)
      || !sameSourceProjection(binding.sourceProjection,projection)) return null;
    const metadata={title:tab.title,type:tab.type,uiState:tab.uiState};
    const comparison=await api.compareSavebackProof(proof,tab.payload,tab.layout,metadata);
    if(!comparison.changedPaths?.includes('/payload/data')) return null;
    if(comparison.changedPaths.every(path=>path==='/payload/data'||api.isAxisLengthPath(path))
      && comparison.derivedPaths?.includes('/payload/dataViews/views')
      && comparison.verifiedPrimaryViewUnchanged===true) return {transition:null};
    const origin=frequencyOriginFor?.(binding);
    if(!origin) return null;
    const transition=await api.verifyFrequencyRecipeTransition(proof,tab.payload,tab.layout,metadata,
      origin.frequencySettings,{sourceChanged:true});
    return transition?{transition}:null;
  }

  // Exclusions are owner-local in Graphitix but physical observation
  // attributes in Prism. A source inverse must establish both masks and
  // the exact physical mapping; it must never propagate a tab's mask.
  api.verifySingleColumnExclusionOwner=async function(entry,group,originRows){
    const {binding,tab}=entry, payload=tab.payload;
    const proof=binding.savebackProof,view=tab.dataBindings?.[0];
    const count=group.proof.rowCount;
    if(group.changed||group.proof.width!==1||binding.datasetIds?.length!==1
      ||!api.isFrequencySourceCopyCandidate(binding,view)
      ||tab.type!=='hist'||payload?.type!=='hist'
      ||tab.linkedSourceData.length!==count
      ||!sameSourceProjection(binding.sourceProjection,view.projection)
      ||!sameCanonicalValue(view.projection.cells,Array.from({length:count},(_,i)=>[i]))
      ||!sameCanonicalValue(tab.linkedSourceData[0],binding.sourceHeader)) return null;
    const cells=binding.sourceCellMap?.sourceCells;
    if(!Array.isArray(cells)||cells.length!==count||cells.some((row,i)=>{
      const c=row?.[0];
      return row?.length!==1||c?.datasetUid!==binding.datasetIds[0]
        ||c.tableUid!==binding.tableId||c.role!=='y'||c.subcolumnIndex!==0
        ||c.replicateIndex!==0||c.physicalColumn!==0||c.viewRow!==i
        ||c.viewColumn!==0||c.physicalRow!==(i===0?null:i-1);
    })) return null;
    const mask=payload.exclusions;
    const targetRows=mask?.cells?.map(cell=>Array.isArray(cell)&&cell.length===2
      &&Number.isSafeInteger(cell[0])&&cell[0]>0&&cell[0]<count&&cell[1]===0
      ?cells[cell[0]][0].physicalRow:null);
    if(!Array.isArray(targetRows)||targetRows.length>1||targetRows.includes(null)
      ||targetRows.length===originRows.length) return null;
    const toMask=rows=>({rows:[],cols:[],cells:rows.map(row=>[row+1,0])});
    const origin=toMask(originRows),target=toMask(targetRows);
    const raw=payload.dataViews?.views?.find(v=>v.id==='raw'&&v.kind==='raw');
    if(!raw?.shareExclusions||!sameCanonicalValue(mask,target)
      ||!sameCanonicalValue(raw.exclusions,target)
      ||!sameCanonicalValue(payload.dataViews.sharedExclusions,target)) return null;
    const expected={};
    pathFingerprint(origin,'/payload/exclusions',expected);
    pathFingerprint(origin,'/payload/dataViews/sharedExclusions',expected);
    if(Object.entries(expected).some(([path,digest])=>proof.fingerprints?.[path]!==digest)) return null;
    const metadata={title:tab.title,type:tab.type,uiState:tab.uiState};
    const comparison=await api.compareSavebackProof(proof,payload,tab.layout,metadata);
    const paths=['/payload/exclusions/cells','/payload/dataViews/sharedExclusions/cells','/payload/dataViews/views'];
    if(!sameCanonicalValue(comparison.changedPaths?.slice().sort(),paths.slice().sort())) return null;
    const projection=normalizeSavebackProjection({payload:canonicalJsonValue(payload),
      layout:canonicalJsonValue(tab.layout),metadata:canonicalJsonValue(metadata)},6);
    const ids=Shared.histFrequencyModel.verifySavedRawFrequencyViews(projection.payload,projection.metadata?.uiState?.table);
    if(ids.length!==1) return null;
    projection.payload.dataViews.views.find(v=>v.id==='raw').exclusions=origin;
    if(await primaryViewDefinitionHash(projection.payload,new Set(ids),new Set(ids))
      !==proof.verifiedPrimaryViewDefinitionHash) return null;
    return targetRows;
  };

  // An editable calculation recipe may change its generated view title and
  // transform spec. Verify its current output against the ordinary engine,
  // then restore ONLY those generated definition fields for the original
  // SHA-256 comparison. Do not ignore other view metadata or stale outputs.
  api.verifyFrequencyRecipeTransition = async function verifyFrequencyRecipeTransition(
    proof,payload,layout,metadata,originSettings,{sourceChanged=false}={}
  ){
    const model=Shared.histFrequencyModel;
    const owner=prismCapabilities.getAnalysisOwnerContract('hist');
    if(proof?.schemaVersion!==7 || !isSha256(proof.verifiedPrimaryViewDefinitionHash)
      || !owner || !model || payload?.type!=='hist'||(sourceChanged&&!owner.allowSourceEdits)) return null;
    const origin=model.effectiveFrequencyRecipe(originSettings);
    const target=model.effectiveFrequencyRecipe(payload.config?.frequency);
    if(!origin||!target) return null;
    const expected={};
    pathFingerprint(origin,'/payload/config/frequency',expected);
    if(Object.entries(expected).some(([path,digest])=>proof.fingerprints?.[path]!==digest)) return null;
    const projection=normalizeSavebackProjection({payload:canonicalJsonValue(payload),
      layout:canonicalJsonValue(layout),metadata:canonicalJsonValue(metadata)},6);
    const ids=model.verifySavedRawFrequencyViews(projection.payload,projection.metadata?.uiState?.table);
    if(ids.length!==1) return null;
    const view=projection.payload.dataViews.views.find(item=>item.id===ids[0]);
    if(view.title!==model.buildHistFrequencyTableViewTitle(target)) return null;
    const sourceRecipe={...projection.payload.config,frequency:origin};
    const included=Shared.hot.applyExclusionsToMatrix(projection.payload.data,projection.payload.exclusions);
    const domain=model.describeAutoFrequencyDomain(included);
    if(!domain||!model.buildFullDomainFrequencyView(included,sourceRecipe)) return null;
    view.title=model.buildHistFrequencyTableViewTitle(origin);
    view.transformSpec=model.buildHistFrequencyTransformSpec(origin);
    const originalDefinition=await primaryViewDefinitionHash(projection.payload,new Set(ids),new Set(ids));
    if(originalDefinition!==proof.verifiedPrimaryViewDefinitionHash) return null;
    const comparison=await api.compareSavebackProof(proof,payload,layout,metadata);
    if(!comparison.allChangedPaths||comparison.changedPaths.includes('/payload/data')!==sourceChanged
      ||comparison.changedPaths.some(path=>path!=='/payload/dataViews/views'
        &&!api.isAxisLengthPath(path)
        &&!(sourceChanged&&path==='/payload/data')
        &&!owner.transitionPathsByClass.FREQUENCY_DISTRIBUTION.includes(path))) return null;
    // Inactive manual preferences remain in the Graphitix owner. They
    // are not native parameter edits, even when observations also change.
    // The verified origin fingerprint and the complete generated-view
    // proof above remain necessary for this classification.
    const localPaths=comparison.localPaths.slice();
    const dormantPaths=['firstCenter','lastCenter','manualBinWidth']
      .filter(key=>target[key]===null&&payload.config.frequency[key]!==null
        &&comparison.changedPaths.includes('/payload/config/frequency/'+key))
      .map(key=>'/payload/config/frequency/'+key);
    const edits=Object.keys(target).filter(key=>!Object.is(origin[key],target[key])).map(key=>({
      path:'/payload/config/frequency/'+key,value:target[key],baseline:origin[key]
    }));
    // No-op recipe verification is useful only for an actual dormant
    // preference difference. An unchanged recipe alone grants nothing.
    if(!edits.length&&!dormantPaths.length) return null;
    return {target,domain,edits,localPaths:[...new Set([...localPaths,...dormantPaths])]};
  };

  // Group the actual canonical source owners once. Computed views and
  // unqualified dependent raw owners never authorize an independent native write.
  api.validateSourceTableOwners=async function validateSourceTableOwners(descriptor,bindings,{frequencyOriginFor=null,allowGroupedStructural=false}={}){
    const index = sourceTableProofIndex(descriptor);
    const groups = new Map(), datasetOwners = new Map();
    const textRows = rows => {
      const values = rows.map(row => row.map(value => String(value ?? '')));
      while (values.length > 1 && values.at(-1).every(value => !value)) values.pop();
      return values;
    };
    for (const entry of bindings) {
      const {binding,tab} = entry;
      const proof = index.get(binding?.tableId);
      if (!proof || !sameCanonicalValue(sourceTableIdentity(proof,descriptor.sourceFormat),sourceTableIdentity(binding,descriptor.sourceFormat))) {
        if (proof || binding?.sourceTableOnly) throw new Error('Missing or inconsistent native source-table proof.');
        continue;
      }
      if (!binding.sourceProjection) {
        if (binding.sourceTableOnly) throw new Error('Native source projection is missing.');
        continue;
      }
      const data = tab.linkedSourceData, view = tab.dataBindings?.[0];
      const grouped = binding.sourceComputation?.kind==='grouped-cell-reduction';
      const projection = grouped ? view?.computed?.sourceProjection : view?.projection;
      if (!tab.datasetId || view?.datasetId !== tab.datasetId || !projection || projection.width !== proof.width
        || !Array.isArray(data) || data[0]?.length !== proof.width) {
        throw new Error('The native source owner is no longer linked to its canonical table.');
      }
      const previousTable = datasetOwners.get(tab.datasetId);
      if (previousTable && previousTable !== proof.tableId) {
        throw new Error('One canonical dataset cannot own multiple native source tables.');
      }
      datasetOwners.set(tab.datasetId,proof.tableId);
      const rowIds = projection.sourceRowIds ?? projection.rowPlan?.sourceRowIds ?? null;
      const baseline = binding.sourceProjection;
      const baselineRows = baseline.sourceRowIds ?? baseline.rowPlan?.sourceRowIds ?? binding.sourceRowIds ?? null;
      // This is a candidate for the modern archive dependency planner, not
      // write authority. The planner must authenticate the retained physical
      // rows, all replicate metadata and every affected graph before writing.
      const structuralRows=!!(allowGroupedStructural&&descriptor.sourceFormat==='prism'
        &&binding.tableType==='grouped'&&binding.dataFormat==='y_replicates'
        &&!binding.retentionOnly&&(!binding.tableRetentionOnly||grouped)&&!binding.sourceTableOnly
        &&(grouped||(tab.payload?.type==='box'&&view?.groupedReductionOwnerKey))
        &&baselineRows&&rowIds&&!sameCanonicalValue(baselineRows,rowIds));
      const validIds = (ids, length) => Array.isArray(ids) && ids.length === length
        && ids.every(id=>Number.isSafeInteger(id)&&id>=0) && new Set(ids).size === ids.length;
      if (baselineRows || rowIds) {
        if (!validIds(rowIds,data.length)
          || (baselineRows && (!validIds(baselineRows,proof.rowCount)
            || [baseline.sourceRowIds,baseline.rowPlan?.sourceRowIds,binding.sourceRowIds]
              .some(ids=>ids!=null&&!sameCanonicalValue(ids,baselineRows))))
          || (projection.rowPlan?.sourceRowIds && !sameCanonicalValue(rowIds,projection.rowPlan.sourceRowIds))
          || (tab.linkedSourceRows?.ids && !sameCanonicalValue(rowIds,tab.linkedSourceRows.ids))) {
          throw new Error('Native source observation identities are inconsistent.');
        }
        // Physical row attributes remain addressed by the original row
        // position in the current inverse. A value hash cannot prove order
        // (identical observations may swap without changing the matrix).
        // Keep existing append candidates, but require every original row
        // identity to remain at its original physical position.
        if (!structuralRows && baselineRows && (rowIds.length < baselineRows.length
          || baselineRows.some((id,i)=>rowIds[i]!==id))) {
          throw new Error('Native source structural row changes are not yet certified.');
        }
      }
      const baselineColumns = baseline.sourceColumnIds;
      if (baselineColumns != null && (!validIds(baselineColumns,proof.width)
        || !sameCanonicalValue(baselineColumns,projection.sourceColumnIds)
        || (tab.linkedSourceColumns?.ids && !sameCanonicalValue(baselineColumns,tab.linkedSourceColumns.ids)))) {
        throw new Error('Native source dataset identities are inconsistent.');
      }
      const hash = await api.sourceMatrixHash(data);
      let group = groups.get(proof.tableId);
      if (group && (group.datasetId !== tab.datasetId || group.hash !== hash
        || group.structuralRows!==structuralRows
        || !sameCanonicalValue(group.rowIds,rowIds) || !sameCanonicalValue(group.sourceHeader,binding.sourceHeader))) {
        throw new Error('Independent owners contain conflicting versions of the same native source table.');
      }
      if (!group) {
        group = {datasetId:tab.datasetId,hash,proof,rowIds,sourceHeader:binding.sourceHeader,
          structuralRows,changed:hash !== proof.matrixHash||structuralRows,entries:[],editableEntries:[],verifiedDerivedEntries:[],verifiedFrequencyEntries:[],frequencyRecipeTransitions:new Map()};
        groups.set(proof.tableId,group);
      }
      group.entries.push(entry);
      const sourceRole = api.nativeSourceRole(binding,view);
      const computed = sourceRole === 'computed-primary';
      if (binding.sourceTableOnly && computed) throw new Error('A computed table cannot acquire native source write authority.');
      if (binding.sourceTableOnly && (data.length !== proof.rowCount
        || (baselineRows && !sameCanonicalValue(baselineRows,rowIds)))) {
        throw new Error('Source-only structural row changes are not yet certified.');
      }
      if (computed) {
        // Only a captured imported recipe, with an unchanged projection,
        // authorizes a newly recomputed primary matrix. Legacy recipes
        // remain bounded by the existing graph diff and dependency gates.
        if(grouped){
          const owners=bindings.filter(other=>other.tab.datasetId===tab.datasetId
            &&other.tab.dataBindings?.[0]?.groupedReductionOwnerKey===view.computed.sourceOwnerKey);
          if(view.computed.version!==5 || view.computed.kind!=='grouped-cell-reduction'
            || !Number.isSafeInteger(tab.linkedSourceRevision) || tab.linkedSourceRevision<0
            || view.projection || owners.length!==1 || owners[0]===entry
            || owners[0].binding?.sourceId!==binding.sourceId
            || owners[0].tab.linkedSourceRevision!==tab.linkedSourceRevision
            || !sameCanonicalValue(sourceTableIdentity(owners[0].binding,descriptor.sourceFormat),sourceTableIdentity(binding,descriptor.sourceFormat))
            || binding.sourceComputation.sourceOwnerKey!==view.computed.sourceOwnerKey
            || !owners[0].tab.dataBindings[0].projection
            || !sameSourceProjection(owners[0].tab.dataBindings[0].projection,projection)){
            throw new Error('Grouped native result has no unique canonical source owner.');
          }
          Shared.linkedDatasets.validateGroupedReductionOwners([owners[0].tab,tab],owner=>({
            cells:owner.linkedSourceData,rowIds:owner.linkedSourceRows?.ids,columnIds:owner.linkedSourceColumns?.ids,
            revision:owner.linkedSourceRevision,schema:owner.linkedSourceSchema
          }));
          group.verifiedDerivedEntries.push(entry);
        } else if (binding.sourceComputation) {
          if (!sameCanonicalValue(binding.sourceComputation,view.computed)
            || !sameSourceProjection(binding.sourceProjection,projection)
            || !Shared.linkedDatasets.matchesProjectedData(data,projection,tab.payload.data,
              view.computed,tab.payload.config?.inputData)) {
            throw new Error('Computed native data or its recipe does not match the canonical source.');
          }
          group.verifiedDerivedEntries.push(entry);
        }
      } else {
        if (structuralRows) {
          const layout=Shared.linkedDatasets.describeProjectedGroupedConditions(tab.payload,view,{
            cells:data,rowIds,columnIds:tab.linkedSourceColumns?.ids,schema:tab.linkedSourceSchema
          });
          if(!layout) throw new Error('Native grouped structural source has no complete condition projection.');
        } else if (!sameCanonicalValue(baseline.cells,projection.cells)) {
          if (!baseline.rowPlan || !projection.rowPlan || !rowIds
            || (!baseline.rowPlan.keys && !sameCanonicalValue(binding.sourceRowIds,rowIds))) {
            throw new Error('Native source projection mapping has changed without a verified row plan.');
          }
          const expected = Shared.linkedDatasets.projectBinding(tab.payload,{projection:baseline},{
            cells:data,rowIds,columnIds:projection.sourceColumnIds
          }).binding.projection;
          if (!sameCanonicalValue(expected.cells,projection.cells)) {
            throw new Error('Native source projection mapping differs from its owned row plan.');
          }
        }
        if (JSON.stringify(textRows(Shared.linkedDatasets.projectData(data,projection)))
          !== JSON.stringify(textRows(tab.payload.data))) {
          throw new Error('The editable view does not match its canonical native source.');
        }
        if (sourceRole === 'raw-primary' && !binding.retentionOnly && !binding.tableRetentionOnly) group.editableEntries.push(entry);
        if(sourceRole==='dependent-raw'&&group.changed){
          const verified=await verifyFrequencySourceEdit(entry,group,projection,frequencyOriginFor);
          if(verified){
            group.verifiedFrequencyEntries.push(entry);
            group.editableEntries.push(entry);
            if(verified.transition) group.frequencyRecipeTransitions.set(entry,verified.transition);
          }
        }
      }
    }
    for (const group of groups.values()) {
      if (group.changed && !group.editableEntries.length) {
        throw new Error('Changed native source has no editable source-table owner.');
      }
    }
    return groups;
  };

  // Table provenance and permission to mutate native table members are
  // separate. Session restoration must accept all valid imported summary
  // owners, including graph-writable / table-retained owners.
  api.isSummarySourceBinding = function isSummarySourceBinding(binding) {
    const sourceModel=Shared.prismSourceModel || (typeof require==='function'?require('./prismSourceModel.js'):null);
    const entered = sourceModel?.describeTableDataFormat(binding?.dataFormat)?.valueOrigin === 'externally-provided';
    const retained = (binding?.retentionOnly === true && binding.savebackProof == null)
      || (binding?.tableRetentionOnly === true && !binding.retentionOnly
        && !binding.sourceTableOnly && !!binding.graphId
        && isSha256(binding.savebackProof?.prismGraphBinaryHash));
    return (entered && retained) || api.isSummaryWritebackBinding(binding);
  };

  api.isSummaryWritebackBinding = function isSummaryWritebackBinding(binding) {
    const sourceModel=Shared.prismSourceModel || (typeof require==='function'?require('./prismSourceModel.js'):null);
    return binding?.retentionOnly !== true && binding?.tableRetentionOnly !== true
      && ['prism', 'pzfx'].includes(binding?.sourceFormat)
      && !!sourceModel?.fixedMeanSummaryFormat(binding.dataFormat)
      && ((binding.component === 'box' && ['column', 'grouped'].includes(binding.tableType))
        || (['scatter', 'line'].includes(binding.component) && binding.tableType === 'xy'
          && !!binding.xDatasetId && (!binding.rowTitlesDatasetId
            || (binding.sourceFormat === 'prism' && binding.dataFormat === 'y_sd_n'
              && binding.sourceProjection?.summaryRoles?.[0] === 'label'))))
      && Array.isArray(binding.sourceProjection?.summaryRoles)
      && Array.isArray(binding.sourceProjection.sourceRowIds)
      && Array.isArray(binding.sourceProjection.sourceColumnIds)
      && (binding.sourceTableOnly === true && !binding.graphId
        || binding.savebackProof?.schemaVersion === 7 && !!binding.graphId
          && isSha256(binding.savebackProof.prismGraphBinaryHash));
  };

  // Both transports validate the same fixed-format owner/physical projection
  // before performing their existing source-preserving inverse operations.
  api.validateFixedSummaryWriteback = function validateFixedSummaryWriteback(binding, tab, roles, originalRows) {
    const source = tab.linkedSourceData;
    const projection = tab.dataBindings?.[0]?.projection;
    const baseline = binding.sourceProjection;
    if (!api.isSummaryWritebackBinding(binding) || !Array.isArray(source)
      || source.length !== originalRows + 1 || !projection || projection.width !== roles.length
      || !['summaryRoles', 'cells', 'sourceRowIds', 'sourceColumnIds'].every(key =>
        JSON.stringify(projection[key]) === JSON.stringify(baseline[key]))
      || JSON.stringify(projection.summaryRoles) !== JSON.stringify(roles)
      || !Array.isArray(binding.viewDatasetIds)||!binding.viewDatasetIds.length
      || new Set(binding.viewDatasetIds).size!==binding.viewDatasetIds.length
      || binding.viewDatasetIds.some(id=>!binding.datasetIds.includes(id))) {
      throw new Error('Entered-summary writeback requires unchanged native axes and statistic roles.');
    }
    const checked = Shared.linkedDatasets.validateSummaryProjection(tab.payload, source, projection);
    const textMatrix = matrix => JSON.stringify(matrix.map(row => row.map(value => String(value ?? ''))));
    if (textMatrix(checked.matrix) !== textMatrix(tab.payload.data)) {
      throw new Error('The entered-summary owner does not match its canonical source.');
    }
  };

  // Retained native objects do not need an inverse codec to remain
  // unchanged. Their baseline is evidence for preservation only, never
  // authority to write a graph or table.
  api.matchesGroupedReductionRecipe = function matchesGroupedReductionRecipe(binding,tab){
    if(binding.sourceComputation?.kind!=='grouped-cell-reduction') return false;
    const baselineRecipe={...binding.sourceComputation};
    const currentRecipe={...tab.dataBindings?.[0]?.computed};
    delete baselineRecipe.sourceRevision;
    delete currentRecipe.sourceRevision;
    return sameCanonicalValue(baselineRecipe,currentRecipe);
  };

  // Called only after validateSourceTableOwners has independently verified
  // the current result against its canonical raw owner. A recipe edit may
  // change generated values and the Raw view title, never source ownership,
  // observation identities, masks, dimensions or unrelated view definitions.
  api.verifyGroupedReductionRecipeTransition = async function verifyGroupedReductionRecipeTransition(binding,tab,nativeRecipe,sourceEffect=null){
    const model=Shared.linkedDatasets,proof=binding.savebackProof;
    const origin=binding.sourceComputation,current=tab.dataBindings?.[0]?.computed;
    if(proof?.schemaVersion!==7||!isSha256(proof.primaryViewDefinitionHash)
      ||origin?.version!==5||current?.version!==5||tab.payload?.type!=='heatmap'
      ||origin.kind!=='grouped-cell-reduction'||current.kind!==origin.kind
      ||!Array.isArray(tab.linkedSourceData)) return null;
    const before=model.groupedReductionEndpoint(origin),after=model.groupedReductionEndpoint(current);
    const keys=['method','rowLabelMode','columnLabelMode'];
    const value=(recipe,key)=>recipe[key]??'source';
    if(keys.some(key=>nativeRecipe?.[key]!==value(before,key))) return null;
    const edits=keys.filter(key=>value(before,key)!==value(after,key)).map(key=>({
      path:'/dataBindings/0/computed/'+key,baseline:value(before,key),value:value(after,key)
    }));
    const targetFields=Object.fromEntries(keys.map(key=>[key,value(after,key)]));
    if((!edits.length&&!sourceEffect)||!sameCanonicalValue(model.editGroupedReductionEndpoint(before,targetFields),after)) return null;
    // Historical undefined singleton dispersion has no native equivalent.
    if([before,after].some(recipe=>['sd','sem','cv'].includes(recipe.method)&&recipe.singletonPolicy!=='zero')) return null;
    const sourceProof=recipe=>{
      const {method,title,rowLabelMode,columnLabelMode,singletonPolicy,sourceRevision,...source}=recipe;
      return source;
    };
    const originSource=sourceProof(origin),currentSource=sourceProof(current);
    if(sourceEffect?.sourceTransition){
      for(const key of ['groups','conditions','mask',...(sourceEffect.structural
        ?['sourceRowIds','sourceProjection','resultAxes']:[])]){
        if(!sameCanonicalValue(originSource[key],sourceEffect.sourceTransition.origin[key])
          ||!sameCanonicalValue(currentSource[key],sourceEffect.sourceTransition.target[key])) return null;
        delete originSource[key];
        delete currentSource[key];
      }
    }
    if(!sameCanonicalValue(originSource,currentSource)) return null;
    const originalData=normalizeSavebackProjection({payload:{type:'heatmap',
      data:model.computePrimaryData(sourceEffect?.originalData??tab.linkedSourceData,origin)}},6).payload.data;
    const projection=normalizeSavebackProjection({payload:canonicalJsonValue(tab.payload),
      layout:canonicalJsonValue(tab.layout),metadata:canonicalJsonValue({title:tab.title,type:tab.type,uiState:tab.uiState})},6);
    const raw=projection.payload.dataViews?.views?.find(view=>view.id==='raw'&&view.kind==='raw');
    if(!raw||raw.readOnly!==true||raw.title!==after.title||!samePrimaryViewMatrix(raw,projection.payload)) return null;
    if(!api.matchesSavebackFingerprint(proof,'/payload/data',originalData)) return null;
    raw.title=before.title;
    if(await primaryViewDefinitionHash(projection.payload)!==proof.primaryViewDefinitionHash) return null;
    return {edits};
  };

  api.compareRetentionProof = async function compareRetentionProof(descriptor,binding,tab) {
    const retained = binding?.retentionProof;
    if (!binding?.retentionOnly || retained?.sourceHash !== descriptor?.baselineHash
      || retained?.state?.schemaVersion !== 7) {
      return {valid:false,reason:'missing-preservation-baseline',changedPaths:[]};
    }
    const result = await api.compareSavebackProof(retained.state,tab.payload,tab.layout,
      {title:tab.title,type:tab.type,uiState:tab.uiState});
    if(binding.sourceComputation?.kind==='grouped-cell-reduction' && !api.matchesGroupedReductionRecipe(binding,tab)){
      return {...result,valid:false,
        reason:'unsupported-source-state-changed',changedPaths:[...(result.changedPaths||[]),'/dataBindings/0/computed']};
    }
    return {...result,valid:result.valid && result.changedPaths.length===0};
  };

  api.bindingSignature = function bindingSignature(binding, payload) {
    const sourceCellMap = binding?.sourceCellMap;
    const validCellMap = sourceCellMap == null || (sourceCellMap.version === 1
      && Array.isArray(sourceCellMap.dataRows)
      && sourceCellMap.dataRows.every(row => row == null || (typeof row === 'object'
        && (row.sourceRow == null || (Number.isSafeInteger(row.sourceRow) && row.sourceRow >= 0))
        && (row.replicateIndex == null || (Number.isSafeInteger(row.replicateIndex) && row.replicateIndex >= 0))))
      && (sourceCellMap.conditionRows == null || (Array.isArray(sourceCellMap.conditionRows)
        && sourceCellMap.conditionRows.every(row => Number.isSafeInteger(row) && row >= 0))));
    if (!binding || binding.schemaVersion !== 1
      || typeof binding.sourceId !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(binding.sourceId)
      || typeof binding.dataSheetId !== 'string' || !binding.dataSheetId
      || typeof binding.tableId !== 'string' || !binding.tableId
      || !Array.isArray(binding.datasetIds)
      || binding.datasetIds.some(id => typeof id !== 'string' || !id)
      || (binding.viewDatasetIds != null && (!Array.isArray(binding.viewDatasetIds)
        || binding.viewDatasetIds.some(id => typeof id !== 'string' || !id
          || !binding.datasetIds.includes(id))
        || new Set(binding.viewDatasetIds).size !== binding.viewDatasetIds.length))
      || !validCellMap
      || (binding.retentionOnly != null && (binding.retentionOnly !== true || binding.savebackProof != null))
      || (binding.tableRetentionOnly != null && (binding.tableRetentionOnly !== true
        || binding.retentionOnly || binding.sourceTableOnly || !binding.graphId
        || !isSha256(binding.savebackProof?.prismGraphBinaryHash)))
      || (binding.retainedSourceMatrixHash != null && (!binding.sourceProjection
        || !(binding.retentionOnly || binding.tableRetentionOnly) || !isSha256(binding.retainedSourceMatrixHash)))
      || (binding.retentionProof != null && (binding.retentionOnly !== true
        || !isSha256(binding.retentionProof.sourceHash)
        || binding.retentionProof.state?.schemaVersion !== 7
        || !isSha256(binding.retentionProof.state.invariantHash)))
      || (binding.derivedFrequency != null && !isFrequencySourceBinding(binding))
      || (binding.sourceComputation != null && (!binding.sourceProjection || binding.sourceTableOnly
        || typeof binding.sourceComputation !== 'object' || Array.isArray(binding.sourceComputation)))
      || (binding.sourceTableOnly != null && (binding.sourceTableOnly !== true || binding.graphId
        || binding.retentionOnly || binding.savebackProof != null || !binding.sourceProjection))
      || (binding.sourceRowIds != null && (!Array.isArray(binding.sourceRowIds) || !binding.sourceRowIds.length
        || binding.sourceRowIds.some(id => !Number.isSafeInteger(id) || id < 0)
        || new Set(binding.sourceRowIds).size !== binding.sourceRowIds.length))
      || (binding.originalGraphSettingsRef != null
        && (binding.originalGraphSettingsRef.version !== 1
          || typeof binding.originalGraphSettingsRef.graphId !== 'string'
          || !binding.originalGraphSettingsRef.graphId
          || binding.originalGraphSettingsRef.graphId !== binding.graphId
          || !/^[a-f0-9]{64}$/i.test(binding.originalGraphSettingsRef.sourceHash)))
      || (binding.sourceFormat != null && !['prism', 'pzfx'].includes(binding.sourceFormat))) {
      throw new Error('Invalid Prism tab binding or unsupported binding schema.');
    }
    if (payload !== undefined && (payload?.config?.inputData !== undefined)
      !== api.isSummarySourceBinding(binding)) {
      throw new Error('Prism summary provenance does not match the owner input schema.');
    }
    const canonical = value => {
      if (Array.isArray(value)) return value.map(canonical);
      if (value && typeof value === 'object') {
        return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
      }
      return value;
    };
    return JSON.stringify(canonical(binding));
  };

  // Original decoded settings are indexed under their source generation;
  // they are never a fallback for a live Graphitix control or paint property.
  // Return a detached copy so callers cannot mutate the preserved baseline.
  api.readOriginalGraphSettings = function readOriginalGraphSettings(descriptor, binding) {
    const ref = binding?.originalGraphSettingsRef;
    if(ref == null) return null; // Older archives retain authoritative source bytes.
    api.validateDescriptor(descriptor);
    api.bindingSignature(binding);
    if(binding.sourceId !== descriptor.sourceId) {
      throw new Error('Prism original graph settings source identity mismatch.');
    }
    const record = descriptor.originalGraphSettings?.[`${ref.sourceHash}:${ref.graphId}`];
    if(record?.version !== 1 || record.graphId !== ref.graphId
      || record.sourceHash !== ref.sourceHash
      || !record.settings || typeof record.settings !== 'object') {
      throw new Error('Prism original graph settings are missing or inconsistent.');
    }
    return JSON.parse(JSON.stringify(record));
  };

  api.prepareArchiveSources = async function prepareArchiveSources(documents, assets, tabs) {
    for (const tab of Array.isArray(tabs) ? tabs : []) {
      if (tab?.prismBinding != null) api.bindingSignature(tab.prismBinding, tab.payload);
    }
    const references = new Set((Array.isArray(tabs) ? tabs : [])
      .map(tab => String(tab?.prismBinding?.sourceId || '')).filter(Boolean));
    if (!references.size) return [];
    const descriptors = new Map();
    for (const descriptor of Array.isArray(documents) ? documents : []) {
      const sourceId = String(descriptor?.sourceId || '');
      if (descriptors.has(sourceId)) throw new Error('Duplicate Prism source descriptor.');
      descriptors.set(sourceId, descriptor);
    }
    for (const tab of Array.isArray(tabs) ? tabs : []) {
      const binding = tab?.prismBinding;
      if (binding) {
        const descriptor = descriptors.get(binding.sourceId);
        if (descriptor?.sourceFormat !== (binding.sourceFormat || 'prism')) {
          throw new Error('Prism source format does not match its tab binding.');
        }
        api.validateSourceBindingProof(descriptor,binding);
      }
    }
    const sourceAssets = new Map();
    for (const asset of Array.isArray(assets) ? assets : []) {
      const sourceId = String(asset?.sourceId || '');
      if (sourceAssets.has(sourceId)) throw new Error('Duplicate Prism source asset.');
      sourceAssets.set(sourceId, asset?.bytes);
    }
    const prepared = [];
    let totalBytes = 0;
    for (const sourceId of references) {
      const descriptor = api.validateDescriptor(descriptors.get(sourceId));
      const bytes = toBytes(sourceAssets.get(sourceId));
      totalBytes += bytes.byteLength;
      if (totalBytes > MAX_SOURCE_BYTES || bytes.byteLength !== descriptor.baselineByteLength
        || await api.sha256(bytes) !== descriptor.baselineHash.toLowerCase()) {
        throw new Error(`Prism source asset integrity check failed for ${sourceId}.`);
      }
      const metadata = JSON.parse(JSON.stringify({ ...descriptor, baselineAssetId: sourceId,
        previousBaselineAssetId: null }));
      // Only the baseline bytes are embedded in this archive. Hash/proof
      // recovery evidence is portable; another process's storage IDs are not.
      if (metadata.pendingSave) metadata.pendingSave.candidateAssetId = null;
      prepared.push({
        metadata,
        path: `sources/${sourceId}/baseline.prism`,
        bytes
      });
    }
    return prepared;
  };

  api.inspectBytes = async function inspectBytes(nameValue, sourceBytes) {
    const name = String(nameValue || '').trim();
    if (!/\.(prism|pzfx)$/i.test(name)) {
      throw Object.assign(new Error('Only Prism projects can be linked for source saving.'), {
        code: 'PRISM_SOURCE_FORMAT_UNSUPPORTED'
      });
    }
    const bytes = new Uint8Array(toBytes(sourceBytes));
    const byteLength = bytes.byteLength;
    if (!Number.isSafeInteger(byteLength) || byteLength <= 0 || byteLength > MAX_SOURCE_BYTES) {
      throw Object.assign(new Error('The Prism project is empty or exceeds the source retention limit.'), {
        code: 'PRISM_SOURCE_SIZE_UNSUPPORTED',
        byteLength
      });
    }
    return Object.freeze({
      name,
      byteLength,
      sha256: await sha256(bytes),
      bytes
    });
  };

  api.inspectSource = async function inspectSource(file) {
    if (!file || typeof file.arrayBuffer !== 'function') {
      throw new TypeError('A readable Prism file is required.');
    }
    const name = String(file.name || '').trim();
    const byteLength = Number(file.size);
    if (!Number.isSafeInteger(byteLength) || byteLength <= 0 || byteLength > MAX_SOURCE_BYTES) {
      throw Object.assign(new Error('The Prism project is empty or exceeds the source retention limit.'), {
        code: 'PRISM_SOURCE_SIZE_UNSUPPORTED', byteLength
      });
    }
    const bytes = await file.arrayBuffer();
    if (toBytes(bytes).byteLength !== byteLength) {
      throw Object.assign(new Error('The Prism project changed while it was being read.'), {
        code: 'PRISM_SOURCE_READ_MISMATCH'
      });
    }
    return api.inspectBytes(name, bytes);
  };

  api.constants = Object.freeze({ maxSourceBytes: MAX_SOURCE_BYTES });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : (typeof self !== 'undefined' ? self : globalThis));
