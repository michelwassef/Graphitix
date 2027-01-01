(function(global){
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  const persistence = Shared.dataViewPersistence = Shared.dataViewPersistence || {};

  function isObject(value){
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  const REPLAYABLE_TRANSFORM_TYPES = new Set([
    'identity',
    'scale',
    'multiply',
    'divide',
    'add',
    'subtract',
    'log',
    'log2',
    'log10',
    'custom',
    'formula',
    'cpm',
    'centerrows',
    'centercolumns',
    'normalizerows',
    'normalizecolumns',
    'rnaseqnormalizedlog',
    'rna-seq-normalized-log',
    'descriptivestatistics',
    'columnstatistics',
    'rowstatistics'
  ]);

  function isTransformSpecReplayable(transformSpec){
    if(!isObject(transformSpec) || transformSpec.runtimeOnly === true || transformSpec.presentationOnly === true){
      return false;
    }
    const type = String(transformSpec.type || '').trim().toLowerCase();
    if(type === 'pipeline'){
      const specs = Array.isArray(transformSpec.specs) ? transformSpec.specs : [];
      return specs.every(isTransformSpecReplayable);
    }
    return REPLAYABLE_TRANSFORM_TYPES.has(type);
  }

  function isViewReplayable(view){
    if(!isObject(view)){
      return false;
    }
    const kind = String(view.kind || '').trim().toLowerCase();
    const id = String(view.id || '').trim().toLowerCase();
    if(kind === 'raw' || id === 'raw' || view.replayable !== true || !isObject(view.transformOptions)){
      return false;
    }
    // A persisted replayability stamp is advisory only. The current archive
    // loader must still understand the transform spec and have the exact
    // execution options that produced the matrix; otherwise stripping it
    // would make reopen lossy.
    return isTransformSpecReplayable(view.transformSpec);
  }

  // A "replayable" flag only describes the recipe, not the provenance of a
  // particular saved matrix. Only the manager's actual transform execution
  // produces a replay proof. An archive may omit a matrix only while its
  // source, recipe and result still match that proof. This is a full-content,
  // non-cryptographic integrity check; it is not an authentication mechanism.
  const PROOF_VERSION = 1;
  const PROVEN_GENERIC_TYPES = new Set([
    'identity', 'scale', 'multiply', 'divide', 'add', 'subtract', 'log',
    'log2', 'log10', 'custom', 'formula', 'cpm', 'centerrows', 'centercolumns',
    'normalizerows', 'normalizecolumns', 'rnaseqnormalizedlog', 'rna-seq-normalized-log'
  ]);

  function isProvenGenericRecipe(spec){
    if(!isTransformSpecReplayable(spec)) return false;
    const type = String(spec.type || '').trim().toLowerCase();
    return type === 'pipeline'
      ? Array.isArray(spec.specs) && spec.specs.length > 0
        && spec.specs.every(isProvenGenericRecipe)
      : PROVEN_GENERIC_TYPES.has(type);
  }

  function fingerprint(value){
    // 128-bit full-content checksum. Numeric cells are mixed as IEEE-754
    // words rather than repeatedly allocating decimal strings. Empty/typed
    // cells, row lengths and column order all contribute to the digest.
    // Structured cells cannot be certified for compact replay by this codec.
    if(!Array.isArray(value)) return null;
    let a = 2166136261, b = 2246822519, c = 3266489917, d = 668265263;
    const numberBits = new DataView(new ArrayBuffer(8));
    const mix = code => {
      a = Math.imul(a ^ code, 16777619);
      b = Math.imul(b ^ code, 2246822519);
      c = Math.imul(c ^ code, 3266489917);
      d = Math.imul(d ^ code, 668265263);
    };
    const put = cell => {
      if(cell === null){ mix(0); return true; }
      if(cell === undefined){ mix(1); return true; }
      if(typeof cell === 'number'){
        mix(2);
        numberBits.setFloat64(0, cell, true);
        mix(numberBits.getUint32(0, true));
        mix(numberBits.getUint32(4, true));
        return true;
      }
      if(typeof cell === 'string'){
        mix(3); mix(cell.length);
        for(let i = 0; i < cell.length; i += 1) mix(cell.charCodeAt(i));
        return true;
      }
      if(typeof cell === 'boolean'){ mix(cell ? 4 : 5); return true; }
      return false;
    };
    mix(0x44565031); // 'DVP1': this checksum is not HOT's display signature.
    mix(value.length);
    for(const row of value){
      if(!Array.isArray(row)) return null;
      mix(row.length);
      for(let j = 0; j < row.length; j += 1){
        if(!Object.prototype.hasOwnProperty.call(row, j) || !put(row[j])) return null;
      }
    }
    return [a, b, c, d].map(n => (n >>> 0).toString(16).padStart(8, '0')).join('');
  }

  function recipeFingerprint(spec, options){
    if(!isProvenGenericRecipe(spec) || !isObject(options)) return null;
    try{
      // Transform specs/options are already normalized JSON descriptors at
      // the manager boundary; JSON equality is stable across .graph reopen.
      return JSON.stringify([spec, options]);
    }catch(_err){ return null; }
  }

  function createReplayProof(sourceData, resultData, spec, options){
    const recipe = recipeFingerprint(spec, options);
    if(!recipe) return null;
    const source = fingerprint(sourceData);
    const output = fingerprint(resultData);
    if(!source || !output) return null;
    return { version: PROOF_VERSION, source, output, recipe };
  }

  function verifyReplayProof(sourceData, view){
    const proof = view?.replayProof;
    if(!proof || proof.version !== PROOF_VERSION || !isViewReplayable(view)) return false;
    const recipe = recipeFingerprint(view.transformSpec, view.transformOptions);
    if(!recipe || recipe !== proof.recipe) return false;
    return fingerprint(sourceData) === proof.source
      && fingerprint(view.data) === proof.output;
  }

  // Bind the numerical artifact to the current ordinary result/context.
  // This is an integrity receipt, not authentication.
  function createOrdinaryXYFitArchiveReceipt({archiveFits,fitContextSignature,summaries}){
    if(archiveFits?.version!==1||typeof fitContextSignature!=='string'||!fitContextSignature
      ||!Array.isArray(summaries)||!summaries.length) return null;
    const digest=fingerprint([[JSON.stringify(archiveFits),fitContextSignature,JSON.stringify(summaries)]]);
    return digest?{version:1,fitContextSignature,archiveFits,digest}:null;
  }

  function verifyOrdinaryXYFitArchiveReceipt({receipt,fitContextSignature,summaries}){
    if(receipt?.version!==1||receipt.fitContextSignature!==fitContextSignature) return false;
    const expected=createOrdinaryXYFitArchiveReceipt({archiveFits:receipt.archiveFits,fitContextSignature,summaries});
    return !!expected&&expected.digest===receipt.digest;
  }

  // An XY result is materialized, not a generic replayable transform.
  // This integrity receipt binds the complete fitted-cache artifact, request
  // outcomes, ordinary context and table bytes. It is not authentication;
  // the component must still admit the fit against its current owner inputs.
  function createXYPredictionArchiveReceipt({report,archiveFits,fitContextSignature,data}){
    if(report?.version!==1||archiveFits?.version!==1||typeof fitContextSignature!=='string'
      ||!fitContextSignature||!Array.isArray(data)) return null;
    const digest=fingerprint([[JSON.stringify(report),JSON.stringify(archiveFits),
      fitContextSignature,JSON.stringify(data)]]);
    return digest?{version:1,fitContextSignature,archiveFits,digest}:null;
  }

  function verifyXYPredictionArchiveReceipt(view){
    const receipt=view?.summary?.archiveReceipt;
    if(view?.transformSpec?.type!=='xy-predictions'||view.transformSpec.numericalVersion!==1
      ||receipt?.version!==1) return false;
    const expected=createXYPredictionArchiveReceipt({report:view.summary.report,
      archiveFits:receipt.archiveFits,fitContextSignature:receipt.fitContextSignature,data:view.data});
    return !!expected&&expected.digest===receipt.digest;
  }

  // One deterministic recomputation contract for active DataViews, inactive
  // linked workspace payloads, and .graph archive hydration. No UI or tab
  // owner lives here: callers supply the changed source and keep ownership.
  function replayTransform(sourceData, view, sourceView = null){
    const transforms = Shared.dataTransforms;
    if(!transforms || !isViewReplayable(view) || !Array.isArray(sourceData)){
      return null;
    }
    const spec = view.transformSpec;
    const options = { ...view.transformOptions,
      sourceExclusions: sourceView?.exclusions ? { ...sourceView.exclusions } : null };
    const type = String(spec.type || '').trim().toLowerCase();
    if(type === 'pipeline'){
      return typeof transforms.applyPipeline === 'function'
        ? transforms.applyPipeline(sourceData, spec.specs, options) : null;
    }
    return typeof transforms.applyTransform === 'function'
      ? transforms.applyTransform(sourceData, spec, options) : null;
  }

  // Keep the historical matrix for recovery, but do not certify obsolete
  // Heatmap numerical results as current merely because revisions agree.
  const HEATMAP_NUMERICAL_VERSION = 2;
  persistence.HEATMAP_NUMERICAL_VERSION = HEATMAP_NUMERICAL_VERSION;
  const REGRESSION_RESIDUAL_VERSION=1;
  persistence.REGRESSION_RESIDUAL_VERSION=REGRESSION_RESIDUAL_VERSION;

  // Explicit terminal result role. Legacy derived views remain analysis inputs.
  function isPresentationView(view){
    return view?.kind === 'derived' && view.transformSpec?.presentationOnly === true;
  }

  function hasCurrentNumericalContract(view){
    const spec = view?.transformSpec;
    if(!spec) return true;
    if(spec.presentationOnly === true && (!isPresentationView(view)
      || spec.runtimeOnly !== true || view.replayable === true
      || typeof view.computationKey !== 'string' || !view.computationKey.trim()
      || !Number.isSafeInteger(view.sourceDatasetRevision))) return false;
    if(spec.runtimeOnly===true&&['residuals','qq-residuals'].includes(spec.type)){
      return spec.numericalVersion===REGRESSION_RESIDUAL_VERSION;
    }
    if(spec.type === 'heatmapCorrelationMatrix'){
      return spec.method==='spearman' || spec.numericalVersion === HEATMAP_NUMERICAL_VERSION;
    }
    if(spec.type !== 'heatmapMaterialized') return true;
    if(spec.numericalVersion === HEATMAP_NUMERICAL_VERSION) return true;
    const state = spec.dataTransformState;
    if(!state) return false;
    const adjust = state.adjust || {};
    return !state.filters?.sdEnabled && !adjust.normalizeRows && !adjust.normalizeColumns
      && !(adjust.centerRowsMode || adjust.centerRows || adjust.centerColumnsMode || adjust.centerColumns);
  }

  function recomputeDependents(sourceViews, changedViewId, options = {}){
    if(!Array.isArray(sourceViews)){
      return { views: [], refreshed: [], unavailable: [] };
    }
    // Work on records, never on another tab's in-memory view objects.
    const views = sourceViews.map(view => isObject(view) ? { ...view } : view);
    const byId = new Map();
    views.forEach(view => {
      if(isObject(view) && typeof view.id === 'string' && view.id){
        if(byId.has(view.id)) throw new Error('Duplicate data view identity.');
        byId.set(view.id, view);
      }
    });
    const rawView = findRawView({ views });
    // Older archives may identify Raw by its position or kind rather than
    // the literal id. Resolve the canonical 'raw' reference without changing
    // the archived record or confusing it with a derived dependency.
    if(rawView && !byId.has('raw')) byId.set('raw', rawView);
    const sourceIds = new Set((Array.isArray(changedViewId) ? changedViewId : [changedViewId || 'raw']).map(String));
    const refreshed = [];
    const unavailable = [];
    const resolved = new Set();
    const resolving = new Set();
    const visiting = new Set();
    const lineage = new Map();
    const affected = new Set();

    // Validate the whole owner-local dependency graph, not just paths that
    // happen to lead to the edited source. A deleted source or cycle must
    // never authorize a previously cached value after archive restoration.
    // Keep invalid records (and their matrices) for recovery; only mark their
    // computed state stale. Unrelated, healthy branches remain untouched.
    function inspect(view){
      if(!view) return { valid: false, affected: false };
      if(view === rawView) return { valid: true, affected: false };
      if(lineage.has(view.id)) return lineage.get(view.id);
      if(visiting.has(view.id)) return { valid: false, affected: false };
      visiting.add(view.id);
      const parentId = String(view.sourceViewId || 'raw');
      const parent = byId.get(parentId);
      const upstream = inspect(parent);
      visiting.delete(view.id);
      const status = {
        valid: upstream.valid && !isPresentationView(parent),
        affected: sourceIds.has(parentId) || upstream.affected || !upstream.valid || isPresentationView(parent) || !hasCurrentNumericalContract(view)
      };
      lineage.set(view.id, status);
      if(status.affected) affected.add(view.id);
      return status;
    }
    views.forEach(view => { if(isObject(view)) inspect(view); });

    function resolve(id){
      if(resolved.has(id) || resolving.has(id)) return;
      const view = byId.get(id);
      if(!view) return;
      resolving.add(id);
      const parentId = String(view.sourceViewId || 'raw');
      if(affected.has(parentId)) resolve(parentId);
      const source = byId.get(parentId);
      const sourceData = lineage.get(id)?.valid === true
        && source && source.sourceDataStale !== true && Array.isArray(source.data)
        ? source.data : null;
      let result = null;
      const replayable = isViewReplayable(view);
      // A matching revision number does not certify a child of a stale or
      // missing source. In particular, a restored archive can contain a
      // previously valid child whose parent analysis was invalidated later.
      const sourceIsCurrent = sourceData !== null;
      const cacheCurrent = sourceIsCurrent && options.reuseCurrent === true
        && replayable && view.sourceDataStale !== true
        // A signed cache cannot be trusted merely because revisions match:
        // imported or edited archives may contain different source bytes.
        && (!view.replayProof || verifyReplayProof(sourceData, view))
        && Array.isArray(view.data)
        && Number.isSafeInteger(source?.revision)
        && view.sourceDatasetRevision === source.revision;
      // Materialized analyses cannot be replayed here. Preserve their bytes
      // only when the parent is still valid and any recorded parent revision
      // agrees. Older archives without a revision stamp retain their data;
      // a known mismatch is never silently treated as a current result.
      const materializedRevisionMatches = !Number.isSafeInteger(view.sourceDatasetRevision)
        || (Number.isSafeInteger(source?.revision) && view.sourceDatasetRevision === source.revision);
      const preservedMaterialized = sourceIsCurrent && materializedRevisionMatches
        && options.preserveMaterialized === true && !replayable && hasCurrentNumericalContract(view)
        && (view.transformSpec?.type!=='xy-predictions'||verifyXYPredictionArchiveReceipt(view))
        && view.sourceDataStale !== true && Array.isArray(view.data);
      if(cacheCurrent || preservedMaterialized){
        resolving.delete(id);
        resolved.add(id);
        return;
      }
      if(sourceData && replayable){
        try{ result = replayTransform(sourceData, view, source); }catch(_err){ result = null; }
      }
      if(result?.ok === true && Array.isArray(result.data)){
        // A compact archive deliberately omits certified matrices. Rebuild
        // their bytes, but retain the admitted revision only when the actual
        // replay proves the same source, recipe and output. A changed input,
        // stale result or incompatible recipe remains a new computation.
        const restoredOmission = options.reuseCurrent === true
          && !Array.isArray(view.data) && view.sourceDataStale !== true
          && Number.isSafeInteger(view.revision)
          && Number.isSafeInteger(source.revision)
          && view.sourceDatasetRevision === source.revision
          && verifyReplayProof(sourceData, { ...view, data: result.data });
        view.data = result.data;
        view.replayProof = createReplayProof(sourceData, result.data, view.transformSpec, view.transformOptions);
        view.summary = result.summary || view.summary || null;
        view.sourceDataStale = false;
        view.sourceDatasetRevision = Number.isSafeInteger(source?.revision) ? source.revision : null;
        if(!restoredOmission){
          view.revision = (Number.isSafeInteger(view.revision) ? view.revision : 0) + 1;
        }
        refreshed.push(id);
      }else{
        // An unsupported analysis is *not* a transform. It cannot be
        // certified by retaining Prism's or Graphitix's previous result.
        view.sourceDataStale = true;
        view.replayProof = null;
        unavailable.push(id);
      }
      resolving.delete(id);
      resolved.add(id);
    }
    views.forEach(view => {
      if(isObject(view) && affected.has(view.id)) resolve(view.id);
    });
    return { views, refreshed, unavailable };
  }

  // Validate the actual owner-local source chain before a derived result is
  // published or its matrix is omitted from a lightweight archive. A stale
  // flag on only the immediate parent is insufficient: the parent may itself
  // reference a stale, replaced, or missing upstream computation.
  function isViewLineageCurrent(sourceViews, viewId){
    if(!Array.isArray(sourceViews)) return false;
    const rawView = findRawView({ views: sourceViews });
    if(!rawView) return false;
    const byId = new Map();
    for(const view of sourceViews){
      if(!isObject(view)) continue;
      const id = String(view.id || '').trim();
      if(!id) continue;
      if(byId.has(id)) return false;
      byId.set(id, view);
    }
    if(!byId.has('raw')) byId.set('raw', rawView);
    let current = byId.get(String(viewId || 'raw'));
    const seen = new Set();
    while(current){
      if(seen.has(current) || current.sourceDataStale === true || !Array.isArray(current.data) || !hasCurrentNumericalContract(current)){
        return false;
      }
      if(current === rawView) return true;
      seen.add(current);
      const parent = byId.get(String(current.sourceViewId || 'raw'));
      if(!parent || isPresentationView(parent)) return false;
      if(Number.isSafeInteger(current.sourceDatasetRevision)
        && (!Number.isSafeInteger(parent.revision)
          || current.sourceDatasetRevision !== parent.revision)){
        return false;
      }
      current = parent;
    }
    return false;
  }

  // Resolve the scientific projection without substituting a result matrix.
  // Never guess a parent for a malformed or stale terminal result.
  function resolveAnalysisViewId(views, selectedId){
    if(!Array.isArray(views)) return null;
    const selected=views.find(view=>view?.id===selectedId);
    if(!selected || !isViewLineageCurrent(views,selected.id)) return null;
    if(!isPresentationView(selected)) return selected.id;
    const parent=views.find(view=>view?.id===selected.sourceViewId);
    return parent&&!isPresentationView(parent)?parent.id:null;
  }

  // A workspace payload stores canonical Raw separately from the selected
  // scientific input. Resolve the same lineage as the live view manager;
  // never turn a missing or stale selection into an apparently current Raw.
  function resolveSavedAnalysisSource(payload){
    const graph = payload?.dataViews;
    const selectedViewId = payload?.activeDataViewId ?? graph?.activeViewId ?? 'raw';
    if(!graph){
      return selectedViewId === 'raw' && Array.isArray(payload?.data)
        ? { selectedViewId, viewId: 'raw', data: payload.data,
          exclusions: payload.exclusions ?? null, filters: payload.filters ?? null }
        : null;
    }
    if(graph.activeViewId != null && graph.activeViewId !== selectedViewId) return null;
    const viewId = resolveAnalysisViewId(graph.views, selectedViewId);
    if(!viewId) return null;
    const view = graph.views.find(entry => entry.id === viewId);
    const selectedIsSource = selectedViewId === viewId;
    return { selectedViewId, viewId, data: view.data,
      exclusions: (selectedIsSource ? payload.exclusions : null) ?? view.exclusions ?? null,
      filters: (selectedIsSource ? payload.filters : null) ?? view.filters ?? null };
  }

  function verifyComputedViewOutput(views, view, expected){
    const source = findRawView({ views });
    const replayable = expected?.replayable === true;
    if(!source || source.readOnly === true || !expected || view?.kind !== 'derived' || view.readOnly !== false
      || view.replayable !== replayable || view.replayProof != null
      || view.sourceViewId !== source.id || view.computationKey !== expected.computationKey
      || view.transformSpec?.type !== expected.transformType
      // Legacy component-generated views need not carry the runtimeOnly
      // stamp. They are still non-replayable, and must be independently
      // verified by an explicit caller-supplied computation contract.
      || (replayable ? !isViewReplayable(view) : expected.runtimeOnly === false
        ? view.transformSpec.runtimeOnly === true || isTransformSpecReplayable(view.transformSpec)
        : view.transformSpec.runtimeOnly !== true)
      || !Number.isSafeInteger(view.sourceDatasetRevision)
      || !isViewLineageCurrent(views, view.id) || !views.includes(view)) return false;
    const data = expected.data;
    return Array.isArray(data) && data.length > 1 && data.length === view.data.length
      && data.every((row, index) => Array.isArray(row) && Array.isArray(view.data[index])
        && row.length === view.data[index].length
        && Array.from(row).every((cell, column) => Object.hasOwn(row, column)
          && Object.hasOwn(view.data[index], column) && cell === view.data[index][column]));
  }

  function resolveRawViewIndex(views){
    let rawIndex = -1;
    for(let index = 0; index < views.length; index += 1){
      const view = views[index];
      if(!isObject(view)){
        continue;
      }
      const kind = String(view.kind || '').trim().toLowerCase();
      const id = String(view.id || '').trim().toLowerCase();
      if(kind === 'raw' || id === 'raw'){
        if(rawIndex >= 0) throw new Error('Duplicate Raw data view identity.');
        rawIndex = index;
      }
    }
    if(rawIndex >= 0) return rawIndex;
    // Only an unstamped legacy source may use positional identity. A known
    // computation is never Raw, even when its actual source is missing.
    const index = views.findIndex(isObject);
    if(index < 0) return -1;
    const first = views[index];
    const kind = String(first.kind || '').trim().toLowerCase();
    return !kind && !first.sourceViewId && !first.transformSpec
      && !first.computationKey && first.sourceDatasetRevision == null
      ? index : -1;
  }

  function createReplayContext(serializedDataViews){
    const views = Array.isArray(serializedDataViews?.views) ? serializedDataViews.views : [];
    const byId = new Map();
    for(let index = 0; index < views.length; index += 1){
      const view = views[index];
      if(!isObject(view)){
        continue;
      }
      const id = String(view.id || '').trim();
      if(id){
        byId.set(id, index);
      }
    }
    return {
      views,
      byId,
      rawIndex: resolveRawViewIndex(views),
      memo: new Map()
    };
  }

  function canReplayViewFromArchive(context, index, visiting){
    const view = context.views[index];
    if(!isObject(view)){
      return false;
    }
    if(index === context.rawIndex){
      return true;
    }
    if(context.memo.has(index)){
      return context.memo.get(index);
    }
    if(visiting.has(index)){
      context.memo.set(index, false);
      return false;
    }
    // An unnamed derived record has no stable identity for replay; the
    // archive must retain its bytes for possible recovery after hydration.
    if(typeof view.id !== 'string' || !view.id.trim()
      || !isViewLineageCurrent(context.views, view.id)){
      context.memo.set(index, false);
      return false;
    }
    if(!isViewReplayable(view)){
      const retained = Array.isArray(view.data);
      context.memo.set(index, retained);
      return retained;
    }
    const parentIndex = context.byId.get(String(view.sourceViewId || 'raw'));
    const parent = parentIndex == null ? null : context.views[parentIndex];
    if(!parent || !verifyReplayProof(parent.data, view)){
      context.memo.set(index, false);
      return false;
    }

    visiting.add(index);
    const sourceViewId = String(view.sourceViewId || 'raw').trim() || 'raw';
    let sourceIndex = context.byId.get(sourceViewId);
    if(sourceIndex == null && sourceViewId.toLowerCase() === 'raw'){
      sourceIndex = context.rawIndex >= 0 ? context.rawIndex : null;
    }
    const replayable = sourceIndex != null
      && canReplayViewFromArchive(context, sourceIndex, visiting);
    visiting.delete(index);
    context.memo.set(index, replayable);
    return replayable;
  }

  function shouldRetainDataInLiteArchive(view, index, serializedDataViews, replayContext){
    if(!isObject(view)){
      return false;
    }
    const context = replayContext || createReplayContext(serializedDataViews);
    if(Number(index) === context.rawIndex || (!context.views.length && Number(index) === 0)){
      return false;
    }
    if(!isViewReplayable(view)){
      return true;
    }
    if(!context.views.length){
      return false;
    }
    return !canReplayViewFromArchive(context, Number(index), new Set());
  }

  function sanitizeDataViewsForArchive(dataViewsValue, options){
    if(!isObject(dataViewsValue) || !Array.isArray(dataViewsValue.views)){
      return dataViewsValue;
    }
    const retainNonReplayable = options?.retainNonReplayable === true;
    const sourceViews = dataViewsValue.views;
    const nextViews = new Array(sourceViews.length);
    const replayContext = retainNonReplayable ? createReplayContext(dataViewsValue) : null;
    let changed = false;
    for(let index = 0; index < sourceViews.length; index += 1){
      const view = sourceViews[index];
      if(!isObject(view) || !Object.prototype.hasOwnProperty.call(view, 'data')){
        nextViews[index] = view;
        continue;
      }
      if(retainNonReplayable && shouldRetainDataInLiteArchive(view, index, dataViewsValue, replayContext)){
        nextViews[index] = view;
        continue;
      }
      const nextView = { ...view };
      delete nextView.data;
      nextViews[index] = nextView;
      changed = true;
    }
    if(!changed){
      return dataViewsValue;
    }
    return {
      ...dataViewsValue,
      views: nextViews
    };
  }

  function prepareDataViewsForLiteArchive(dataViewsValue){
    return sanitizeDataViewsForArchive(dataViewsValue, { retainNonReplayable: true });
  }

  function stripAllDataViewMatrices(dataViewsValue){
    return sanitizeDataViewsForArchive(dataViewsValue, { retainNonReplayable: false });
  }

  function findRawView(serializedDataViews){
    const views = Array.isArray(serializedDataViews?.views) ? serializedDataViews.views : [];
    const index = resolveRawViewIndex(views);
    return index >= 0 ? views[index] : null;
  }

  // An ordinary Raw-only table can use the compact matrix payload. A
  // computed primary must retain its read-only identity even without any
  // secondary analysis views.
  function shouldPersistDataViews(serializedDataViews){
    const views = serializedDataViews?.views;
    return Array.isArray(views) && (views.length > 1 || views[0]?.readOnly === true);
  }


  const sameRawMatrix = (left,right) => Array.isArray(left) && Array.isArray(right)
    && left.length===right.length && left.every((row,r)=>Array.isArray(row)
      && Array.isArray(right[r]) && row.length===right[r].length
      && row.every((cell,c)=>Object.is(cell,right[r][c])));
  const blankSourceCell = value => value==null || value==='';
  function sameRawValues(left,right){
    if(!Array.isArray(left)||!Array.isArray(right)) return false;
    for(let r=0;r<Math.max(left.length,right.length);r++){
      const a=left[r]||[],b=right[r]||[];
      for(let c=0;c<Math.max(a.length,b.length);c++){
        if(!Object.is(a[c],b[c])&&!(blankSourceCell(a[c])&&blankSourceCell(b[c]))) return false;
      }
    }
    return true;
  }

  // Admit one declared computed-output family without granting authority over
  // the source graph. The caller supplies its pre-computation source receipt;
  // the graph itself must come from the current owner's DataViews manager.
  function reconcileComputedOutputGraph(payload, graph, contract, source){
    if(!Array.isArray(graph?.views) || !contract || !source) return null;
    const matches = view => view?.kind === 'derived'
      && view.transformSpec?.type === contract.transformType
      && (view.computationKey === contract.computationKey || !view.computationKey);
    const previous = payload.dataViews;
    const before = previous?.views || [];
    const after = graph.views;
    const oldOutputs = before.filter(matches);
    const newOutputs = after.filter(matches);
    if(oldOutputs.length > 1 || newOutputs.length > 1) return null;
    const ids = new Set(after.map(view => view.id));
    if(ids.size !== after.length || !ids.has(graph.activeViewId)) return null;
    const raw = findRawView(graph);
    if(!raw || !sameRawValues(raw.data, payload.data)) return null;
    const retained = views => views.filter(view => !matches(view));
    const sameRecord = (a,b) => {
      if(!a || !b) return false;
      const {data:ad,...am} = a;
      const {data:bd,...bm} = b;
      // Compact Raw records (including newly linked owners) omit these
      // defaults. Hydration expands them and assigns a runtime creation time.
      // Only accept that expansion, not a different source, filter or revision.
      if(a.kind === 'raw' && b.kind === 'raw'){
        const defaults = {sourceViewId:null, transformSpec:null, transformOptions:null,
          replayable:false, replayProof:null, sourceDataStale:false, computationKey:'',
          sourceDatasetRevision:null, summary:null, filters:{version:1,columns:{}}};
        for(const [key,value] of Object.entries(defaults)){
          if(!Object.hasOwn(am,key) && JSON.stringify(bm[key]) === JSON.stringify(value)) delete bm[key];
        }
        if(!Object.hasOwn(am,'createdAt')) delete bm.createdAt;
      }
      const keys = Object.keys(am);
      return keys.length === Object.keys(bm).length
        && keys.every(key => Object.hasOwn(bm,key) && JSON.stringify(am[key]) === JSON.stringify(bm[key]))
        && sameRawMatrix(ad,bd);
    };
    const emptyExclusions = { rows: [], cols: [], cells: [] };
    const emptyFilters = { version: 1, columns: {} };
    const sameExclusions = (a,b) => JSON.stringify(a || emptyExclusions) === JSON.stringify(b || emptyExclusions);
    const sameFilters = (a,b) => JSON.stringify(a || emptyFilters) === JSON.stringify(b || emptyFilters);
    if(previous){
      const oldRetained = retained(before), newRetained = retained(after);
      if(oldRetained.length !== newRetained.length
        || !oldRetained.every((view,i) => sameRecord(view,newRetained[i]))
        || !sameExclusions(previous.sharedExclusions,graph.sharedExclusions)) return null;
    }else if(retained(after).length !== 1 || raw.id !== 'raw' || raw.readOnly
      || !sameExclusions(payload.exclusions,raw.exclusions)
      || !sameExclusions(payload.exclusions,graph.sharedExclusions)
      || !sameFilters(payload.filters,raw.filters)) return null;
    const parent = after.find(view => view.id === source.viewId);
    if(!parent || matches(parent) || isPresentationView(parent)
      || parent.revision !== source.revision
      || !isViewLineageCurrent(after,parent.id)) return null;
    const output = newOutputs[0];
    if(output && (output.computationKey !== contract.computationKey
      || output.readOnly !== false || output.replayable !== false || output.replayProof != null
      || output.transformSpec.runtimeOnly === true || isPresentationView(output)
      || output.shareExclusions !== false || output.sourceViewId !== parent.id
      || output.sourceDatasetRevision !== parent.revision
      || !isViewLineageCurrent(after,output.id))) return null;
    if(Boolean(output) !== contract.expectOutput) return null;
    const oldActive = payload.activeDataViewId ?? previous?.activeViewId ?? 'raw';
    if(previous?.activeViewId != null && previous.activeViewId !== oldActive) return null;
    const oldOutput = oldOutputs[0];
    const oldSource = oldActive === oldOutput?.id ? oldOutput.sourceViewId : oldActive;
    if(oldSource !== parent.id) return null;
    const selected = after.find(view => view.id === graph.activeViewId);
    if(selected !== parent && selected !== output) return null;
    if(oldActive !== graph.activeViewId && oldActive !== oldOutput?.id && selected !== output) return null;
    // A computed result can be selected in the editor; its top-level masks
    // describe that selection, not the scientific source. Restore the source
    // masks only on a validated selection transition.
    const oldSelected = before.find(view => view.id === oldActive) || (!previous ? raw : null);
    if(!oldSelected || !sameExclusions(payload.exclusions,oldSelected.exclusions)
      || !sameFilters(payload.filters,oldSelected.filters)) return null;
    if(oldActive === graph.activeViewId
      && (!sameExclusions(oldSelected.exclusions,selected.exclusions)
        || !sameFilters(oldSelected.filters,selected.filters))) return null;
    return {
      dataViews: shouldPersistDataViews(graph) ? graph : undefined,
      activeDataViewId: shouldPersistDataViews(graph) ? graph.activeViewId : undefined,
      exclusions: oldActive === graph.activeViewId ? payload.exclusions : selected.exclusions || emptyExclusions,
      filters: oldActive === graph.activeViewId ? payload.filters : selected.filters || emptyFilters
    };
  }

  // The axis transaction admits the physical source geometry. Bind the
  // serialized Raw view to that same matrix before publishing the owner.
  // Never reinterpret changed observations as harmless editor padding.
  function bindCanonicalRawMatrix(payload){
    const graph=payload?.dataViews;
    if(!graph||!Array.isArray(graph.views)) return payload;
    const raw=findRawView(graph);
    if(!raw||!Array.isArray(payload.data)||!sameRawValues(raw.data,payload.data)){
      throw new Error('DataViews Raw observations disagree with the canonical source.');
    }
    if(sameRawMatrix(raw.data,payload.data)) return payload;
    const views=graph.views.map(view=>view===raw?{...view,data:payload.data,
      revision:(Number.isSafeInteger(view.revision)?view.revision:0)+1}:view);
    const result=recomputeDependents(views,raw.id||'raw');
    const active=graph.activeViewId||payload.activeDataViewId||'raw';
    const selected=result.views.find(view=>view.id===active);
    const activeViewId=selected&&!selected.sourceDataStale?active:
      isPresentationView(selected)&&isViewLineageCurrent(result.views,selected.sourceViewId)
        ?selected.sourceViewId:raw.id||'raw';
    return {...payload,activeDataViewId:activeViewId,dataViews:{...graph,views:result.views,activeViewId}};
  }

  // Typed sources admit only their exact primary matrix and terminal result
  // projections. No derived observation matrix may reinterpret statistic roles.
  function validateTerminalSourceGraph(graph, data, activeId, {allowOmittedRaw=false}={}){
    const fail=()=>{throw new Error('Summary sources do not support derived data views other than terminal results.');};
    if(!graph||!Array.isArray(graph.views)||!graph.views.length) return fail();
    const raw=findRawView(graph);
    if(!raw||raw.id!=='raw'||raw.kind!=='raw'||raw.sourceViewId||raw.transformSpec
      ||(!allowOmittedRaw||Array.isArray(raw.data))&&!sameRawMatrix(raw.data,data)) return fail();
    const ids=new Set(['raw']),keys=new Set();
    for(const view of graph.views){
      if(view===raw) continue;
      if(!isPresentationView(view)||view.sourceViewId!=='raw'||!hasCurrentNumericalContract(view)
        ||view.replayable===true||view.replayProof!=null||view.shareExclusions===true||view.exclusions||view.filters
        ||typeof view.id!=='string'||!view.id.trim()||ids.has(view.id)||keys.has(view.computationKey)
        ||!Array.isArray(view.data)||!view.data.every(Array.isArray)) return fail();
      ids.add(view.id);keys.add(view.computationKey);
    }
    const selected=graph.activeViewId||'raw';
    if(!ids.has(selected)||(activeId!=null&&activeId!==selected)) return fail();
    return true;
  }

  function replaceTerminalSourceMatrix(payload,data){
    const graph=payload?.dataViews;
    if(!graph) return {...payload,data};
    validateTerminalSourceGraph(graph,payload.data,payload.activeDataViewId);
    const raw=findRawView(graph);
    if(sameRawMatrix(raw.data,data)) return {...payload,data};
    const views=graph.views.map(view=>view===raw?{...view,data,
      revision:(Number.isSafeInteger(view.revision)?view.revision:0)+1}:view);
    return {...payload,data,activeDataViewId:'raw',dataViews:{...graph,activeViewId:'raw',
      views:recomputeDependents(views,'raw').views}};
  }

  function resolveRawDataForPersistence(serializedDataViews, fallbackData, sourceAxes){
    const rawView = findRawView(serializedDataViews);
    if(sourceAxes!=null){
      if(Array.isArray(rawView?.data)&&!sameRawMatrix(rawView.data,fallbackData)){
        throw new Error('DataViews Raw geometry disagrees with the canonical source axes.');
      }
      return fallbackData;
    }
    return Array.isArray(rawView?.data) ? rawView.data : fallbackData;
  }

  persistence.createOrdinaryXYFitArchiveReceipt = createOrdinaryXYFitArchiveReceipt;
  persistence.verifyOrdinaryXYFitArchiveReceipt = verifyOrdinaryXYFitArchiveReceipt;
  persistence.createXYPredictionArchiveReceipt = createXYPredictionArchiveReceipt;
  persistence.verifyXYPredictionArchiveReceipt = verifyXYPredictionArchiveReceipt;
  persistence.createReplayProof = createReplayProof;
  persistence.verifyReplayProof = verifyReplayProof;
  persistence.isViewLineageCurrent = isViewLineageCurrent;
  persistence.isPresentationView = isPresentationView;
  persistence.resolveAnalysisViewId = resolveAnalysisViewId;
  persistence.resolveSavedAnalysisSource = resolveSavedAnalysisSource;
  persistence.verifyComputedViewOutput = verifyComputedViewOutput;
  persistence.replayTransform = replayTransform;
  persistence.recomputeDependents = recomputeDependents;
  persistence.findRawView = findRawView;
  persistence.resolveRawViewIndex = resolveRawViewIndex;
  persistence.isTransformSpecReplayable = isTransformSpecReplayable;
  persistence.isViewReplayable = isViewReplayable;
  persistence.shouldRetainDataInLiteArchive = shouldRetainDataInLiteArchive;
  persistence.prepareDataViewsForLiteArchive = prepareDataViewsForLiteArchive;
  persistence.stripAllDataViewMatrices = stripAllDataViewMatrices;
  persistence.shouldPersistDataViews = shouldPersistDataViews;
  persistence.resolveRawDataForPersistence = resolveRawDataForPersistence;
  persistence.reconcileComputedOutputGraph = reconcileComputedOutputGraph;
  persistence.bindCanonicalRawMatrix = bindCanonicalRawMatrix;
  persistence.sameRawMatrix = sameRawMatrix;
  persistence.sameRawValues = sameRawValues;
  persistence.validateTerminalSourceGraph = validateTerminalSourceGraph;
  persistence.replaceTerminalSourceMatrix = replaceTerminalSourceMatrix;

  if(typeof module !== 'undefined' && module.exports){
    module.exports = persistence;
  }
})(typeof window !== 'undefined' ? window : (typeof self !== 'undefined' ? self : globalThis));
