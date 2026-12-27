/* Read-only native Prism graph semantics. The parser, source index, and writer remain authoritative. */
(function installPrismGraphSemantics(global){
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  const SCHEMA_VERSION = 1;
  const MAX_DRAWING_OBJECTS = 25000;
  const SHA256 = /^[a-f\d]{64}$/i;
  const ROLES = new Set(['container', 'axis', 'plot', 'legend', 'text', 'annotation', 'drawing', 'unresolved']);
  const MODES = new Set(['explicit', 'automatic', 'inherited', 'remembered', 'disabled', 'unresolved']);
  const STATUSES = new Set(['decoded', 'partial', 'unresolved', 'unsupported']);
  const AUTHORITIES = new Set(['verified', 'hypothesis', 'conflicted', 'unknown']);
  const AXES = Object.freeze(['x', 'primaryY', 'secondaryY']);
  const SOURCE_WIDTHS = Object.freeze({ 'u8-le': 1, 'u16-le': 2, 'u32-le': 4,
    'f32-le': 4, 'f64-le': 8, 'rect3x4-i16-le': 24, 'rect3x4-i32-le': 48 });
  const validSourceSpan = site => Boolean(site
    && /^0x[0-9a-f]{4}$/i.test(site.recordType || '')
    && Number.isSafeInteger(site.recordOffset) && site.recordOffset >= 0
    && Number.isSafeInteger(site.recordSize) && site.recordSize >= 1
    && Number.isSafeInteger(site.payloadOffset) && site.payloadOffset >= site.recordOffset + 6
    && Number.isSafeInteger(site.byteWidth) && site.byteWidth > 0 && site.byteWidth <= 8192
    && site.payloadOffset + site.byteWidth <= site.recordOffset + 6 + site.recordSize
    && (site.encoding === 'record-opaque' || SOURCE_WIDTHS[site.encoding] === site.byteWidth)
    && (site.encoding === 'record-opaque' || site.encoding.startsWith('rect3x4-')
      ? site.observedValue === null : Number.isFinite(site.observedValue)));
  const SEMANTIC_ROLES = new Set(['graph-frame', 'plot-drawing', 'graph-title',
    'axis-title', 'legend-entry', 'axis-style-drawing', 'unclassified-text']);

  const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const sha = (value, name) => {
    if(typeof value !== 'string' || !SHA256.test(value)){
      throw new TypeError(`${name} must be a SHA-256 hex digest`);
    }
    return value.toLowerCase();
  };
  const id = (scope, parts) => `${scope}:${JSON.stringify(parts)}`;
  const plain = value => {
    if(Array.isArray(value)) return value.map(plain);
    if(isObject(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, plain(item)]));
    return value;
  };
  const freeze = value => {
    if(value && typeof value === 'object'){
      Object.values(value).forEach(freeze);
      Object.freeze(value);
    }
    return value;
  };
  const diagnostic = (code, scopeId, details = null) => ({ code, scopeId, details });
  const evidence = (kind, evidenceId, profileId = null) => ({ kind, evidenceId, profileId, status: 'observed' });
  const numbers = values => Array.isArray(values) && values.length === 3
    && values.every(rect => Array.isArray(rect) && rect.length === 4 && rect.every(Number.isSafeInteger));
  const anchor = (memberPath, memberSha256, type, offset, byteWidth, profile) =>
    memberPath && Number.isSafeInteger(offset) && offset >= 0
      ? { memberPath, memberSha256, recordType: type, recordOffset: offset,
        payloadOffset: null, byteWidth, interpretationProfile: profile } : null;

  function getGraphRecord(index, uid, locator){
    if(!(index?.graphsByUidOrLocator instanceof Map)){
      throw new TypeError('An existing Prism source index is required');
    }
    const byUid = index.graphsByUidOrLocator.get(uid);
    const byLocator = index.graphsByUidOrLocator.get(locator);
    if(byUid && byLocator && byUid !== byLocator){
      throw new Error('Graph UID and locator resolve to different native graphs');
    }
    const record = byUid || byLocator;
    if(!record || String(record.uid) !== uid || String(record.locator) !== locator){
      throw new Error('Graph identity is absent or inconsistent in the Prism source index');
    }
    return record;
  }

  function build(input){
    if(!isObject(input?.source) || !isObject(input?.graph) || !isObject(input?.binaryInfo)){
      throw new TypeError('Source, graph, and decoded binary info are required');
    }
    const source = input.source;
    const graph = input.graph;
    const sourceSha256 = sha(source.sourceSha256, 'Source hash');
    const memberSha256 = sha(graph.sourceBinarySha256, 'Graph binary hash');
    const transport = String(source.transport || '').toLowerCase();
    if(!['prism', 'pzfx'].includes(transport)) throw new Error('Unsupported native graph transport');
    if(input.sourceIndex?.sourceHash && input.sourceIndex.sourceHash.toLowerCase() !== sourceSha256){
      throw new Error('Prism source index belongs to a different document');
    }
    if(input.sourceIndex?.transport && input.sourceIndex.transport !== transport){
      throw new Error('Prism source index transport differs from the source');
    }
    const graphUid = String(graph.uid || '');
    const locator = String(graph.locator || '');
    if(!graphUid || !locator) throw new Error('Graph UID and original locator are required');
    const graphRecord = getGraphRecord(input.sourceIndex, graphUid, locator);
    const memberPath = typeof graph.memberPath === 'string' && graph.memberPath
      ? graph.memberPath : (transport === 'prism' ? `graphs/${locator}/data.bin` : null);
    const binaryInfo = input.binaryInfo;
    const nativeObjects = binaryInfo.graphObjectTree;
    if(!Array.isArray(nativeObjects) || nativeObjects.length > MAX_DRAWING_OBJECTS){
      throw new TypeError('Decoded graph-object collection is missing or too large');
    }

    const scope = [sourceSha256, graphUid, memberSha256];
    const graphId = id('graph', scope);
    const objects = [];
    const edges = [];
    const fields = [];
    const diagnostics = [];
    const familyInput = binaryInfo.graphFamilyEvidence;
    const candidates = Array.isArray(familyInput?.candidates)
      ? [...new Set(familyInput.candidates.filter(value => typeof value === 'string'))] : [];
    const family = {
      value: familyInput?.confidence === 'compositional' && candidates.length === 1
        && familyInput.family === candidates[0] ? candidates[0] : null,
      candidates, evidence: familyInput ? [evidence('structural-invariant', id('family', scope))] : []
    };
    if(!family.value) diagnostics.push(diagnostic('graph-family-unresolved', graphId));
    const nodes = new Set();
    const pushNode = node => {
      if(nodes.has(node.id)) throw new Error('Duplicate semantic graph identity');
      nodes.add(node.id);
      objects.push(node);
    };
    const link = (from, to, relation, proof) => edges.push({ from, to, relation, evidence: [proof] });
    const recordProof = (offset, type) => evidence('native-record',
      id('record-evidence', [...scope, offset, type]), String(source.serializer || 'pcffgra4'));
    const indexProof = (key) => evidence('identity-index', id('identity-evidence', [...scope, key]));

    // SG03 provenance is a read-only reference into the parser's validated
    // record spans, not a native write capability. Both archive and member
    // fingerprints travel with each origin to prevent cross-tab/source reuse.
    const provenanceOf = (property, candidate, relationship = 'primary') => {
      if(!memberPath || !validSourceSpan(candidate)) return null;
      return { property, relationship, memberPath, memberSha256, recordType: candidate.recordType,
        recordOffset: candidate.recordOffset, recordSize: candidate.recordSize,
        payloadOffset: candidate.payloadOffset,
        byteWidth: candidate.byteWidth, encoding: candidate.encoding,
        observedValue: candidate.observedValue };
    };
    // Value checks are a fail-closed join between *independent parser outputs*.
    // Mirror mismatches are diagnostic evidence, never grounds to choose a
    // winning representation or to promote that field to verified authority.
    const fieldOrigins = (ownerId, fieldRole, specifications) => {
      const locations = [];
      let complete = true;
      for(const { property, source, expected, decode = value => value } of specifications){
        const primary = source?.primary;
        if(!primary || !Object.is(decode(primary.observedValue), expected)){
          complete = false;
          diagnostics.push(diagnostic('native-field-origin-mismatch', ownerId,
            { fieldRole, property, relationship: 'primary' }));
          continue;
        }
        const anchored = provenanceOf(property, primary);
        if(!anchored){
          complete = false;
          diagnostics.push(diagnostic('native-field-anchor-unavailable', ownerId,
            { fieldRole, property }));
          continue;
        }
        locations.push(anchored);
        if(source.mirror){
          const mirror = source.mirror;
          if(!Object.is(mirror.observedValue, primary.observedValue)){
            complete = false;
            diagnostics.push(diagnostic('conflicting-native-field-mirror', ownerId,
              { fieldRole, property }));
            continue;
          }
          const mirrored = provenanceOf(property, mirror, 'mirror');
          if(mirrored) locations.push(mirrored);
          else complete = false;
        }
      }
      return { provenance: locations, complete };
    };

  
    pushNode({ id: graphId, nativeRole: 'container', roleEvidence: [indexProof('graph')],
      sourceAnchor: null, originalKindCode: null, serializerProfile: String(source.serializer || 'pcffgra4'),
      linkedNativePlotId: null, linkedDatasetUid: null, childRecordSignature: [], geometry: null });

    const refs = Array.isArray(graphRecord.inputRefs) ? graphRecord.inputRefs : [];
    const seenPlotIds = new Set();
    const plotNodesByNativeId = new Map();
    const plotPositionsByNativeId = new Map();
    const nativePlotIdCounts = new Map();
    for(const ref of refs){
      const key = ref?.plotId == null ? '' : String(ref.plotId);
      if(key) nativePlotIdCounts.set(key, (nativePlotIdCounts.get(key) || 0) + 1);
    }
    const datasetUids = input.sourceIndex.datasetsByUid;
    for(let position = 0; position < refs.length; position += 1){
      const ref = refs[position];
      const plotId = id('plot-instance', [...scope, position]);
      const nativePlotId = ref?.plotId == null || ref.plotId === '' ? null : String(ref.plotId);
      const datasetUid = ref?.uid == null || ref.uid === '' ? null : String(ref.uid);
      const uniqueNativePlot = nativePlotId && nativePlotIdCounts.get(nativePlotId) === 1;
      pushNode({ id: plotId, nativeRole: uniqueNativePlot ? 'plot' : 'unresolved',
        roleEvidence: [indexProof(`plot-reference:${position}`)],
        sourceAnchor: null, originalKindCode: null, serializerProfile: 'source-index',
        linkedNativePlotId: nativePlotId, linkedDatasetUid: datasetUid,
        childRecordSignature: [], geometry: null });
      link(graphId, plotId, 'contains', indexProof(`plot-reference:${position}`));
      if(uniqueNativePlot){
        plotNodesByNativeId.set(nativePlotId, plotId);
        plotPositionsByNativeId.set(nativePlotId, position);
      }
      if(!nativePlotId){
        diagnostics.push(diagnostic('unresolved-native-plot-id', plotId));
      }else if(seenPlotIds.has(nativePlotId)){
        diagnostics.push(diagnostic('duplicate-native-plot-id', plotId, { nativePlotId }));
      }else seenPlotIds.add(nativePlotId);
      const dataset = datasetUid && datasetUids instanceof Map ? datasetUids.get(datasetUid) : null;
      if(dataset?.metadata != null){
        link(plotId, id('external-dataset', [sourceSha256, datasetUid]),
          uniqueNativePlot ? 'plots-dataset' : 'references',
          indexProof(`dataset:${datasetUid}`));
      }else{
        diagnostics.push(diagnostic('unresolved-source-dataset', plotId, { datasetUid }));
      }
    }

    const drawingNodesByOffset = new Map();
    const drawingNodesById = new Map();
    const nativeObjectsByOffset = new Map();
    const embeddedPlotCounts = new Map();
    for(const nativeObject of nativeObjects){
      for(const plot of Array.isArray(nativeObject?.embeddedPlots) ? nativeObject.embeddedPlots : []){
        const key = String(plot.nativePlotObjectId);
        embeddedPlotCounts.set(key, (embeddedPlotCounts.get(key) || 0) + 1);
      }
    }
    for(const nativeObject of nativeObjects){
      const offset = nativeObject?.recordOffset;
      if(!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(nativeObject?.graphOffset)
        || nativeObject.graphOffset < 0){
        throw new Error('Graph drawing record has no verified native offset');
      }
      const objectId = id('drawing', [...scope, nativeObject.graphOffset, offset]);
      const profile = String(nativeObject.profile || 'unknown');
      const mirror = nativeObject.mirror;
      const nativeTuple = numbers(nativeObject.rectTuple) ? nativeObject.rectTuple.map(rect => [...rect]) : null;
      const mirrorTuple = numbers(mirror?.rectTuple) ? mirror.rectTuple.map(rect => [...rect]) : null;
      const tuplesEqual = nativeTuple && mirrorTuple && nativeTuple.every((rect, rectIndex) =>
        rect.every((value, valueIndex) => value === mirrorTuple[rectIndex][valueIndex]));
      const flagsAgree = Number.isInteger(nativeObject.flags) && Number.isInteger(mirror?.flags)
        && nativeObject.flags === mirror.flags;
      const mirrorStatus = nativeTuple && mirrorTuple
        ? (tuplesEqual && flagsAgree && mirror.coordinateMatch === true
          && mirror.stateMatch === true ? 'matched' : 'mismatched')
        : (profile.startsWith('short-') ? 'not-applicable' : 'unknown');
      const child = nativeObject.child;
      const signature = child ? [`0x00DB:${child.size}`] : [];
      const recordAnchor = anchor(memberPath, memberSha256, '0x8020', offset, 30, profile);
      const proof = recordProof(offset, '0x8020');
      const geometryProvenance = mirrorStatus === 'matched' && child && memberPath ? [
        provenanceOf('nativeTuples', { recordType: '0x8020', recordOffset: offset,
          recordSize: 30, payloadOffset: offset + 8, byteWidth: 24,
          encoding: 'rect3x4-i16-le',
          observedValue: null }),
        provenanceOf('mirroredTuples', { recordType: '0x00db', recordOffset: child.recordOffset,
          recordSize: child.size, payloadOffset: child.recordOffset + 168, byteWidth: 48,
          encoding: 'rect3x4-i32-le', observedValue: null }, 'mirror')
      ].filter(Boolean) : [];

      const drawing = { id: objectId, nativeRole: 'drawing', roleEvidence: [proof],
        semanticRole: null, semanticRoleEvidence: [],
        sourceAnchor: recordAnchor,
        childSourceAnchor: child ? anchor(memberPath, memberSha256, '0x00DB',
          child.recordOffset, Number.isSafeInteger(child.size) ? child.size : null, profile) : null,
        originalKindCode: Number.isInteger(nativeObject.kindCode)
          ? nativeObject.kindCode : null, serializerProfile: profile,
        linkedNativePlotId: null, linkedDatasetUid: null, childRecordSignature: signature,
        geometry: nativeTuple ? { nativeTuples: nativeTuple, mirroredTuples: mirrorTuple,
          mirrorStatus, coordinateSpace: 'unknown', units: 'unknown',
          provenance: geometryProvenance } : null };
      pushNode(drawing);
      drawingNodesByOffset.set(offset, drawing);
      drawingNodesById.set(objectId, drawing);
      nativeObjectsByOffset.set(offset, nativeObject);
      link(graphId, objectId, 'contains', proof);
      if(!recordAnchor) diagnostics.push(diagnostic('unresolved-record-member', objectId));
      for(const entry of Array.isArray(nativeObject.diagnostics) ? nativeObject.diagnostics : []){
        diagnostics.push(diagnostic(String(entry.code || 'unknown-native-object-issue'), objectId,
          Object.fromEntries(Object.entries(entry).filter(([key, value]) => key !== 'code'
            && (value === null || ['string', 'boolean', 'number'].includes(typeof value))))));
      }
      // The 0x00DB record is storage for this drawing object, not a second
      // semantic object. Keep its exact anchor without duplicating the tree.
      if(child && (!Number.isSafeInteger(child.recordOffset) || child.recordOffset < 0)){
        throw new Error('Graph child record has no verified native offset');
      }
      if(mirrorStatus === 'mismatched'){
        diagnostics.push(diagnostic('conflicting-native-geometry-mirror', objectId));
      }
    }

    for(const axis of AXES){
      const range = binaryInfo.axisRanges?.[axis];
      if(!isObject(range)) continue;
      const axisId = id('axis', [...scope, axis]);
      pushNode({ id: axisId, nativeRole: 'axis',
        roleEvidence: [evidence('structural-invariant', id('decoded-axis', [...scope, axis]))],
        sourceAnchor: null, originalKindCode: null, serializerProfile: 'decoded-axis-segment',
        linkedNativePlotId: null, linkedDatasetUid: null, childRecordSignature: [], geometry: null });
      link(graphId, axisId, 'contains', indexProof(`decoded-axis:${axis}`));
      const manual = typeof range.manual === 'boolean' ? range.manual : null;
      const stored = { min: Number.isFinite(range.min) ? range.min : null,
        max: Number.isFinite(range.max) ? range.max : null,
        majorTickInterval: Number.isFinite(range.majorTickInterval) ? range.majorTickInterval : null,
        tickStart: Number.isFinite(range.tickStart) ? range.tickStart : null };
      const origins = binaryInfo.fieldOrigins?.axes?.[axis] || {};
      const spacing = binaryInfo.axisSemantics?.[axis]?.majorTickSpacing;
      const rangeSources = fieldOrigins(axisId, `${axis}.range`, [
        { property: 'mode', source: origins.range?.mode, expected: manual,
          decode: value => (value & 12) === 12 },
        ...['min', 'max', 'majorTickInterval', 'tickStart'].map(property => ({
          property, source: origins.range?.[property], expected: stored[property]
        }))
      ]);
      fields.push({ id: id('axis-range', [...scope, axis]), ownerObjectId: axisId,
        role: `${axis}.range`, nativeStoredValue: stored,
        effectiveValue: manual === true
          ? (spacing ? { min: stored.min, max: stored.max } : plain(stored)) : null,
        valueMode: manual === true ? 'explicit' : manual === false ? 'automatic' : 'unresolved',
        units: 'data', coordinateSpace: 'data', provenance: rangeSources.provenance,
        authority: 'unknown',
        evidence: [evidence('native-record', id('decoded-axis-range', [...scope, axis]))],
        dependencies: [], readStatus: manual !== null && rangeSources.complete ? 'decoded' : 'partial' });
      if(spacing){
        const role = `${axis}.majorTickSpacing`;
        const located = fieldOrigins(axisId, role, [
          { property: 'mode', source: origins.majorTickSpacing?.mode, expected: spacing.mode,
            decode: value => value === 1 ? 'explicit' : [0, 16].includes(value) ? 'automatic' : null },
          { property: 'tickInterval', source: origins.range?.majorTickInterval, expected: stored.majorTickInterval },
          { property: 'tickStart', source: origins.range?.tickStart, expected: stored.tickStart }
        ]);
        fields.push({ id: id('axis-major-tick-spacing', [...scope, axis]), ownerObjectId: axisId,
          role, nativeStoredValue: { tickInterval: stored.majorTickInterval, tickStart: stored.tickStart },
          effectiveValue: spacing.mode === 'explicit' && located.complete
            ? { tickInterval: stored.majorTickInterval } : null,
          ...(spacing.mode === 'automatic' && located.complete
            ? { displayObservation: plain(spacing.observation) } : {}),
          valueMode: located.complete ? spacing.mode : 'unresolved',
          units: 'data', coordinateSpace: 'data', provenance: located.provenance,
          authority: located.complete ? 'verified' : 'unknown',
          evidence: [evidence('native-render', id('continuous-linear-major-spacing', [...scope, axis]),
            'modern-primary-y-fixed-bounds')],
          dependencies: [id('axis-range', [...scope, axis])],
          readStatus: located.complete ? 'decoded' : 'partial' });
      }
      const scale = binaryInfo.axisScales?.[axis];
      if(scale){
        const scales = fieldOrigins(axisId, `${axis}.scale`, [{ property: 'code',
          source: origins.scale?.code, expected: scale.code }]);
        fields.push({ id: id('axis-scale', [...scope, axis]), ownerObjectId: axisId,
          role: `${axis}.scale`, nativeStoredValue: { ...scale }, effectiveValue: null,
          valueMode: 'unresolved', units: 'none', coordinateSpace: 'data',
          provenance: scales.provenance, authority: 'unknown',
          evidence: [evidence('native-record', id('decoded-axis-scale', [...scope, axis]))],
          dependencies: [], readStatus: scales.complete ? 'decoded' : 'partial' });
      }
      const numberFormat = binaryInfo.axisNumberFormats?.[axis];
      if(numberFormat){
        const located = fieldOrigins(axisId, `${axis}.numberFormat`, [{ property: 'code',
          source: origins.numberFormat?.code, expected: numberFormat.code }]);
        fields.push({ id: id('axis-number-format', [...scope, axis]), ownerObjectId: axisId,
          role: `${axis}.numberFormat`, nativeStoredValue: { ...numberFormat }, effectiveValue: null,
          valueMode: 'unresolved', units: 'none', coordinateSpace: 'data',
          provenance: located.provenance, authority: 'unknown',
          evidence: [evidence('native-record', id('decoded-axis-format', [...scope, axis]))],
          dependencies: [], readStatus: located.complete ? 'decoded' : 'partial' });
      }
      const length = binaryInfo.axisGeometry?.[axis === 'primaryY' ? 'y' : axis]?.storedUnits;
      if(Number.isFinite(length)){
        const located = fieldOrigins(axisId, `${axis}.nativeLength`, [{
          property: 'storedUnits', source: origins.geometry?.storedUnits, expected: length
        }]);
        fields.push({ id: id('axis-native-length', [...scope, axis]), ownerObjectId: axisId,
          role: `${axis}.nativeLength`, nativeStoredValue: length, effectiveValue: null,
          valueMode: 'unresolved', units: 'native-graphics-unit', coordinateSpace: 'native-graph',
          provenance: located.provenance, authority: 'unknown',
          evidence: [evidence('native-record', id('decoded-axis-length', [...scope, axis]))],
          dependencies: [], readStatus: located.complete ? 'decoded' : 'partial' });
      }
      const gridAxis = axis === 'primaryY' ? 'y' : axis;
      const showGrid = binaryInfo.axisFrameGrid?.gridAxes?.[gridAxis];
      if(typeof showGrid === 'boolean'){
        const located = fieldOrigins(axisId, `${axis}.gridEnabled`, [{
          property: 'enabled', source: binaryInfo.fieldOrigins?.frameGrid?.gridAxes?.[gridAxis],
          expected: showGrid, decode: value => value === 1
        }]);
        fields.push({ id: id('axis-grid', [...scope, axis]), ownerObjectId: axisId,
          role: `${axis}.gridEnabled`, nativeStoredValue: showGrid, effectiveValue: null,
          valueMode: 'unresolved', units: 'none', coordinateSpace: 'data',
          provenance: located.provenance, authority: 'unknown',
          evidence: [evidence('native-record', id('decoded-axis-grid', [...scope, axis]))],
          dependencies: [], readStatus: located.complete ? 'decoded' : 'partial' });
      }
      const font = binaryInfo.axisTextStyles?.[axis === 'primaryY' ? 'y' : axis];
      if(font){
        const located = fieldOrigins(axisId, `${axis}.tickTypography`, [
          { property: 'fontSizePt', source: origins.tickTypography?.fontSizePt,
            expected: font.fontSizePt },
          { property: 'bold', source: origins.tickTypography?.bold, expected: font.bold,
            decode: value => (value & 1) !== 0 },
          { property: 'italic', source: origins.tickTypography?.italic, expected: font.italic,
            decode: value => (value & 2) !== 0 }
        ]);
        fields.push({ id: id('axis-tick-type', [...scope, axis]), ownerObjectId: axisId,
          role: `${axis}.tickTypography`, nativeStoredValue: { ...font }, effectiveValue: null,
          valueMode: 'unresolved', units: 'pt', coordinateSpace: 'text',
          provenance: located.provenance, authority: 'unknown',
          evidence: [evidence('native-record', id('decoded-axis-typography', [...scope, axis]))],
          dependencies: [], readStatus: located.complete ? 'decoded' : 'partial' });
      }
    }

    if(typeof binaryInfo.axisFrameGrid?.showFrame === 'boolean'){
      const showFrame = binaryInfo.axisFrameGrid.showFrame;
      const located = fieldOrigins(graphId, 'graph.frameVisible', [{
        property: 'enabled', source: binaryInfo.fieldOrigins?.frameGrid?.showFrame,
        expected: showFrame, decode: value => value === 1
      }]);
      fields.push({ id: id('native-graph-frame-visibility', scope), ownerObjectId: graphId,
        role: 'graph.frameVisible', nativeStoredValue: showFrame, effectiveValue: null,
        valueMode: 'unresolved', units: 'none', coordinateSpace: 'native-graph',
        provenance: located.provenance, authority: 'unknown',
        evidence: [evidence('native-record', id('decoded-frame', scope))],
        dependencies: [], readStatus: located.complete ? 'decoded' : 'partial' });
    }

    // SG02: join native relationships through *direct record ownership*.
    // A kind number or matching rectangle, without the corroborating records,
    // is not evidence of a semantic role. No role here enables native edits.
    const pendingRoles = new Map();
    const claimRole = (drawing, role, proofs, relation, target) => {
      const claims = pendingRoles.get(drawing.id) || [];
      claims.push({ role, proofs, relation, target });
      pendingRoles.set(drawing.id, claims);
    };

    // The legacy PCFF axis drawing is established by an explicit 0x002A
    // reference AND its independently validated stroke/tick child records.
    // The same sections occur in Pie/Donut documents where the axes may not
    // be visible. Name this relationship "styles-axis", NOT "draws-axis".
    for(const owner of Array.isArray(binaryInfo.axisStyleOwners)
      ? binaryInfo.axisStyleOwners : []){
      const drawing = drawingNodesByOffset.get(owner.drawingRecordOffset);
      const target = id('axis', [...scope, owner.axis]);
      if(!drawing || !nodes.has(target) || !Number.isSafeInteger(owner.referenceRecordOffset)){
        diagnostics.push(diagnostic('unresolved-axis-style-owner', graphId,
          { axis: String(owner.axis || '') }));
        continue;
      }
      claimRole(drawing, 'axis-style-drawing', [recordProof(owner.referenceRecordOffset, '0x002a')],
        'styles-axis', target);
    }

    const plotStyles = Array.isArray(binaryInfo.seriesStyles) ? binaryInfo.seriesStyles : [];
    const styleIndexesByNativeId = new Map();
    for(const style of plotStyles){
      if(style?.plotObjectId == null || !Number.isInteger(style.dataSetIndex)) continue;
      const key = String(style.plotObjectId);
      const indexes = styleIndexesByNativeId.get(key) || new Set();
      indexes.add(style.dataSetIndex);
      styleIndexesByNativeId.set(key, indexes);
    }
    for(const object of nativeObjects){
      const drawing = drawingNodesByOffset.get(object.recordOffset);
      const embedded = Array.isArray(object.embeddedPlots) ? object.embeddedPlots : [];
      if(embedded.length === 0) continue;
      if(embedded.length !== 1 || object.kindCode !== 9){
        diagnostics.push(diagnostic('ambiguous-embedded-plot-ownership', drawing.id,
          { count: embedded.length }));
        continue;
      }
      const embeddedPlot = embedded[0];
      if(!Number.isSafeInteger(embeddedPlot.recordOffset) || embeddedPlot.recordOffset < 0
        || !Number.isInteger(embeddedPlot.nativePlotObjectId)
        || embeddedPlot.nativePlotObjectId < 0 || embeddedPlot.nativePlotObjectId > 65535){
        diagnostics.push(diagnostic('invalid-embedded-plot-record', drawing.id));
        continue;
      }
      const nativeId = String(embeddedPlot.nativePlotObjectId);
      const plotNodeId = plotNodesByNativeId.get(nativeId);
      if(!plotNodeId || embeddedPlotCounts.get(nativeId) !== 1){
        diagnostics.push(diagnostic('unresolved-embedded-plot-identity', drawing.id,
          { nativePlotObjectId: nativeId }));
        continue;
      }
      // The source-index occurrence and the nested native record must agree.
      // Disagreeing style indices are evidence of an unsafe association, not
      // grounds to select whichever reference appears first.
      const occurrence = plotPositionsByNativeId.get(nativeId);
      const conflictingStyle = [...(styleIndexesByNativeId.get(nativeId) || [])]
        .some(index => index !== occurrence);
      if(conflictingStyle){
        diagnostics.push(diagnostic('conflicting-embedded-plot-style-index', drawing.id,
          { nativePlotObjectId: nativeId }));
        continue;
      }
      const proof = recordProof(embeddedPlot.recordOffset, '0x8028');
      claimRole(drawing, 'plot-drawing', [proof, indexProof(`plot-reference:${occurrence}`)],
        'renders-plot', plotNodeId);
    }

    const frameGeometry = binaryInfo.graphFrameGeometry;
    const nativeAxisGeometry = binaryInfo.axisGeometry;
    const matchesFrame = object => {
      if(object.kindCode !== 10) return false;
      const drawing = drawingNodesByOffset.get(object.recordOffset);
      if(drawing.geometry?.mirrorStatus !== 'matched') return false;
      const plot = drawing.geometry.nativeTuples[2];
      const x = nativeAxisGeometry?.x?.storedUnits;
      const y = nativeAxisGeometry?.y?.storedUnits;
      const scaleX = frameGeometry?.nativeScale?.x;
      const scaleY = frameGeometry?.nativeScale?.y;
      // Reapply the parser's independent axis-length cross-check, in its
      // decoded display-space tolerance. Native plot rectangles can include
      // a few stored units of frame thickness beyond the nominal axis length.
      return Number.isFinite(x) && x > 0 && Number.isFinite(y) && y > 0
        && Number.isFinite(scaleX) && scaleX > 0
        && Number.isFinite(scaleY) && scaleY > 0
        && Math.abs((plot[2] - plot[0] - x) * scaleX) <= 2
        && Math.abs((plot[3] - plot[1] - y) * scaleY) <= 2;
    };
    if(frameGeometry?.confidence === 'axis-cross-referenced'){
      const candidates = nativeObjects.filter(matchesFrame);
      if(candidates.length === 1){
        const drawing = drawingNodesByOffset.get(candidates[0].recordOffset);
        const proof = recordProof(candidates[0].recordOffset, '0x8020');
        claimRole(drawing, 'graph-frame', [proof,
          evidence('axis-length-cross-check', id('frame-axis-evidence', scope))],
          'defines-plot-frame', graphId);
      }else{
        diagnostics.push(diagnostic('ambiguous-native-graph-frame', graphId,
          { matchingCandidates: candidates.length }));
      }
    }

    const textByDrawing = new Map();
    for(const text of Array.isArray(binaryInfo.textObjects) ? binaryInfo.textObjects : []){
      if(!Number.isSafeInteger(text?.ownerDrawingRecordOffset)){
        diagnostics.push(diagnostic('unresolved-native-text-owner', graphId));
        continue;
      }
      const owner = drawingNodesByOffset.get(text.ownerDrawingRecordOffset);
      if(!owner){
        diagnostics.push(diagnostic('unknown-native-text-owner', graphId,
          { recordOffset: text.ownerDrawingRecordOffset }));
        continue;
      }
      const entries = textByDrawing.get(owner.id) || [];
      entries.push(text);
      textByDrawing.set(owner.id, entries);
    }
    for(const [drawingId, textEntries] of textByDrawing){
      const drawing = drawingNodesById.get(drawingId);
      if(textEntries.length !== 1){
        diagnostics.push(diagnostic('ambiguous-native-text-owner', drawingId,
          { textCount: textEntries.length }));
        continue;
      }
      const entry = textEntries[0];
      if(!Number.isSafeInteger(entry.recordOffset) || entry.recordOffset < 0){
        diagnostics.push(diagnostic('invalid-native-text-record-offset', drawingId));
        continue;
      }
      const textProof = recordProof(entry.recordOffset, 'native-text');
      let titleTarget = null;
      if(entry.role === 'title'){
        titleTarget = graphId;
      }else if(entry.role === 'xLabel'){
        titleTarget = id('axis', [...scope, 'x']);
      }else if(entry.role === 'yLabel'){
        titleTarget = id('axis', [...scope, 'primaryY']);
      }else if(entry.role === 'secondaryY'){
        titleTarget = id('axis', [...scope, 'secondaryY']);
      }
      if(titleTarget && nodes.has(titleTarget)){
        const role = entry.role === 'title' ? 'graph-title' : 'axis-title';
        claimRole(drawing, role, [textProof],
          role === 'graph-title' ? 'titles-graph' : 'titles-axis', titleTarget);
        continue;
      }
      // Radial legends refer to slices, not necessarily native plot objects.
      // Even a two-byte radial reference can repeat the same plot ID for every slice.
      const original = nativeObjectsByOffset.get(drawing.sourceAnchor?.recordOffset);
      const references = Array.isArray(original?.nativeReferences) ? original.nativeReferences : [];
      const radialFamily = ['pie', 'donut'].includes(family.value);
      const cartesianFamily = family.value !== null && !radialFamily;
      const supported = references.filter(ref => !radialFamily && (ref.size === 2
        || (cartesianFamily && ref.size === 6 && Array.isArray(ref.words) && ref.words.length === 3
          && ref.words[0] === ref.words[1] && ref.words[2] === 0)));
      const unknownProfiles = references.filter(ref => !supported.includes(ref));
      if(original?.kindCode === 12 && unknownProfiles.length){
        diagnostics.push(diagnostic('unsupported-legend-reference-profile', drawingId,
          { recordSizes: unknownProfiles.map(ref => ref.size) }));
      }
      if(original?.kindCode === 12 && supported.length === 1 && unknownProfiles.length === 0){
        const reference = supported[0];
        const targetNativeObjectId = reference.size === 2
          ? reference.targetNativeObjectId : reference.words[0];
        if(!Number.isSafeInteger(reference.recordOffset) || reference.recordOffset < 0
          || !Number.isInteger(targetNativeObjectId)
          || targetNativeObjectId < 0 || targetNativeObjectId > 65535){
          diagnostics.push(diagnostic('invalid-native-legend-reference', drawingId));
          claimRole(drawing, 'unclassified-text', [textProof], null, null);
          continue;
        }
        const nativeId = String(targetNativeObjectId);
        const target = plotNodesByNativeId.get(nativeId);
        if(target && embeddedPlotCounts.get(nativeId) === 1){
          const referenceProof = recordProof(supported[0].recordOffset,
            reference.size === 2 ? '0x002F' : '0x002F-cartesian-plot-link');
          claimRole(drawing, 'legend-entry', [textProof, referenceProof],
            'labels-plot', target);
          continue;
        }
        diagnostics.push(diagnostic('unresolved-native-legend-target', drawingId,
          { nativePlotObjectId: nativeId }));
      }
      // Unclassified text is not automatically an annotation or legend.
      claimRole(drawing, 'unclassified-text', [textProof], null, null);
    }
    // Commit only *unique* cross-referenced interpretations. If a drawing
    // acquires contradictory claims, retain its structural identity without
    // publishing any of the competing semantic edges.
    for(const [drawingId, claims] of pendingRoles){
      if(claims.length !== 1){
        diagnostics.push(diagnostic('conflicting-drawing-role', drawingId,
          { candidateRoles: [...new Set(claims.map(claim => claim.role))] }));
        continue;
      }
      const drawing = drawingNodesById.get(drawingId);
      const claim = claims[0];
      drawing.semanticRole = claim.role;
      drawing.semanticRoleEvidence.push(...claim.proofs);
      if(claim.relation) link(drawingId, claim.target, claim.relation, claim.proofs[0]);
    }

    // Read-only native typography observations are attached to their actual
    // drawing owners, not text IDs (which are not globally stable). The source
    // is an entire validated style run record, not a made-up byte offset for a
    // particular font property. Text content and per-character runs stay in
    // the authoritative native decoder; no text payload is copied here.
    for(const [drawingId, textEntries] of textByDrawing){
      if(textEntries.length !== 1) continue;
      const entry = textEntries[0];
      if(!Number.isSafeInteger(entry.styleOffset) || !Number.isSafeInteger(entry.styleStart)
        || !Number.isSafeInteger(entry.styleSize) || entry.styleSize < 8) continue;
      const originalStyle = { fontSize: Number.isFinite(entry.fontSize) ? entry.fontSize : null,
        bold: typeof entry.bold === 'boolean' ? entry.bold : null,
        italic: typeof entry.italic === 'boolean' ? entry.italic : null,
        rotation: Number.isFinite(entry.rotation) ? entry.rotation : null,
        runCount: Array.isArray(entry.runs) ? entry.runs.length : null,
        textMode: typeof entry.textMode === 'string' ? entry.textMode : null };
      const source = provenanceOf('styleRecord', {
        recordType: Number.isInteger(entry.styleRecordType)
          ? '0x' + entry.styleRecordType.toString(16).padStart(4, '0') : null,
        recordOffset: entry.styleOffset, recordSize: entry.styleSize,
        payloadOffset: entry.styleStart,
        byteWidth: entry.styleSize, encoding: 'record-opaque', observedValue: null
      });
      fields.push({ id: id('native-text-typography', [...scope, drawingId]),
        ownerObjectId: drawingId, role: 'text.typography', nativeStoredValue: originalStyle,
        effectiveValue: null, valueMode: entry.textMode === 'automatic' ? 'automatic' : 'unresolved',
        units: 'pt', coordinateSpace: 'text', provenance: source ? [source] : [],
        authority: 'unknown', evidence: [recordProof(entry.styleOffset, 'native-text-style')],
        dependencies: [], readStatus: 'partial' });
    }

    // Link E1 style observations only when the source-index occurrence and native plot ID agree.
    const seenStyledIndexes = new Set();
    const styles = Array.isArray(binaryInfo.seriesStyles) ? binaryInfo.seriesStyles : [];
    const styleCountByIndex = new Map();
    for(const style of styles){
      if(Number.isInteger(style?.dataSetIndex)){
        const index = style.dataSetIndex;
        styleCountByIndex.set(index, (styleCountByIndex.get(index) || 0) + 1);
      }
    }
    for(const style of styles){
      const index = style?.dataSetIndex;
      if(!Number.isInteger(index) || index < 0 || index >= refs.length){
        diagnostics.push(diagnostic('unbound-native-style', graphId));
        continue;
      }
      if(styleCountByIndex.get(index) !== 1 || seenStyledIndexes.has(index)){
        if(!seenStyledIndexes.has(index)) diagnostics.push(diagnostic('ambiguous-native-style-occurrence',
          graphId, { index }));
        seenStyledIndexes.add(index);
        continue;
      }
      seenStyledIndexes.add(index);
      const ref = refs[index];
      const plotId = ref?.plotId == null ? null : String(ref.plotId);
      if(plotId === null || nativePlotIdCounts.get(plotId) !== 1
        || style.plotObjectId == null || String(style.plotObjectId) !== plotId){
        diagnostics.push(diagnostic('style-plot-identity-unresolved', graphId, { index }));
        continue;
      }
      const plotObjectId = id('plot-instance', [...scope, index]);
      const stored = {
        shape: typeof style.shape === 'string' ? style.shape : null,
        symbolVisible: typeof style.symbolVisible === 'boolean' ? style.symbolVisible : null,
        symbolSize: Number.isFinite(style.symbolSize) ? style.symbolSize : null,
        symbolColor: typeof style.symbolColor?.hex === 'string' ? style.symbolColor.hex : null,
        lineColor: typeof style.lineColor?.hex === 'string' ? style.lineColor.hex : null
      };
      const sourceStyles = (binaryInfo.fieldOrigins?.seriesStyles || []).filter(item =>
        item.dataSetIndex === index && String(item.plotObjectId) === plotId);
      const located = sourceStyles.length === 1 ? fieldOrigins(plotObjectId, 'plot.style', [
        { property: 'shapeCode', source: sourceStyles[0].shapeCode, expected: style.shapeCode },
        { property: 'symbolSize', source: sourceStyles[0].symbolSize, expected: style.symbolSize }
      ]) : { provenance: [], complete: false };
      if(sourceStyles.length !== 1){
        diagnostics.push(diagnostic('ambiguous-native-style-record-origin', plotObjectId,
          { sourceCount: sourceStyles.length }));
      }
      fields.push({ id: id('plot-style', [...scope, index]), ownerObjectId: plotObjectId,
        role: 'plot.style', nativeStoredValue: stored, effectiveValue: null,
        valueMode: 'unresolved', units: 'unknown', coordinateSpace: 'unknown',
        provenance: located.provenance, authority: 'unknown',
        evidence: [indexProof(`plot-style:${index}`)],
        // Rich color/style values can be overridden by compressed Zval keys.
        // Shape and marker size are directly anchored; the aggregate field is
        // still partial and cannot authorize edits or renderer projection.
        dependencies: [], readStatus: 'partial' });
      if(!located.complete) diagnostics.push(diagnostic('plot-style-field-origin-incomplete', plotObjectId));
    }

    const result = {
      version: SCHEMA_VERSION,
      source: { transport, sourceSha256, serializer: String(source.serializer || 'pcffgra4'),
        formatVersion: source.formatVersion == null ? null : String(source.formatVersion),
        prismVersion: source.prismVersion == null ? null : String(source.prismVersion),
        platform: source.platform == null ? null : String(source.platform) },
      graph: { uid: graphUid, locator, sourceBinarySha256: memberSha256, memberPath, id: graphId },
      family, objects, edges, fields, diagnostics,
      coverage: { stage: 'read-only-observation', objectCount: objects.length,
        drawingCount: nativeObjects.length, plotReferenceCount: refs.length,
        resolvedDrawingRoles: objects.filter(item => item.nativeRole === 'drawing'
          && item.semanticRole != null).length,
        graphObjectRelations: edges.filter(item => !['contains', 'plots-dataset', 'references'].includes(item.relation)).length,
        decodedFieldCount: fields.filter(field => field.readStatus === 'decoded').length,
        unresolvedDiagnosticCount: diagnostics.length,
        projectedFieldCount: 0, nativeWriteEnabled: false }
    };
    const check = validate(result);
    if(!check.ok) throw new Error(`Invalid semantic graph view: ${check.diagnostics.join('; ')}`);
    return freeze(result);
  }

  function validate(view){
    const failures = [];
    if(!isObject(view) || view.version !== SCHEMA_VERSION
      || !SHA256.test(view.source?.sourceSha256 || '')
      || !SHA256.test(view.graph?.sourceBinarySha256 || '')){
      return freeze({ ok: false, diagnostics: ['invalid-semantic-view-envelope'] });
    }
    const objects = Array.isArray(view.objects) ? view.objects : [];
    const fields = Array.isArray(view.fields) ? view.fields : [];
    const edges = Array.isArray(view.edges) ? view.edges : [];
    const ids = new Set();
    const objectsById = new Map();
    for(const object of objects){
      objectsById.set(object.id, object);
      if(typeof object?.id !== 'string' || ids.has(object.id)) failures.push('duplicate-or-invalid-object-id');
      ids.add(object.id);
      if(!ROLES.has(object.nativeRole)) failures.push('invalid-native-role');
      if(object.semanticRole != null && (object.nativeRole !== 'drawing'
        || !SEMANTIC_ROLES.has(object.semanticRole)
        || !Array.isArray(object.semanticRoleEvidence) || !object.semanticRoleEvidence.length)){
        failures.push('invalid-drawing-role-evidence');
      }
      if(object.sourceAnchor?.recordOffset != null && (!Number.isSafeInteger(object.sourceAnchor.recordOffset)
        || object.sourceAnchor.recordOffset < 0)) failures.push('invalid-record-anchor');
      const geometry = object.geometry;
      if(Array.isArray(geometry?.provenance) && geometry.provenance.some(item =>
        item.memberSha256 !== view.graph.sourceBinarySha256
        || item.memberPath !== view.graph.memberPath
        || !validSourceSpan(item)
        || !['rect3x4-i16-le', 'rect3x4-i32-le'].includes(item.encoding))){
        failures.push('invalid-native-geometry-provenance');
      }

      if(geometry && (!numbers(geometry.nativeTuples)
        || (geometry.mirroredTuples !== null && !numbers(geometry.mirroredTuples))
        || geometry.units !== 'unknown' || geometry.coordinateSpace !== 'unknown')){
        failures.push('invalid-or-unverified-native-geometry');
      }
    }
    const fieldIds = new Set();
    for(const field of fields){
      if(typeof field?.id !== 'string' || fieldIds.has(field.id)) failures.push('duplicate-field-id');
      fieldIds.add(field.id);
      if(!ids.has(field.ownerObjectId) || !STATUSES.has(field.readStatus)
        || !MODES.has(field.valueMode) || !AUTHORITIES.has(field.authority)){
        failures.push('invalid-semantic-field');
      }
      if(!Array.isArray(field.provenance) || field.provenance.some(site =>
        !site || site.memberSha256 !== view.graph.sourceBinarySha256
        || site.memberPath !== view.graph.memberPath
        || !validSourceSpan(site) || typeof site.property !== 'string'
        || !['primary', 'mirror'].includes(site.relationship))){
        failures.push('invalid-field-provenance');
      }
      if(field.valueMode === 'automatic' && field.effectiveValue !== null){
        failures.push('automatic-axis-hint-is-active');
      }
      if(field.displayObservation !== undefined && (field.role !== 'primaryY.majorTickSpacing'
        || field.valueMode !== 'automatic' || field.authority !== 'verified'
        || !Number.isFinite(field.displayObservation?.tickInterval)
        || field.displayObservation.tickInterval <= 0 || field.displayObservation.tickStart !== 0)){
        failures.push('invalid-automatic-spacing-observation');
      }
    }
    const semanticRelations = {
      'defines-plot-frame': ['graph-frame', 'container'],
      'renders-plot': ['plot-drawing', 'plot'],
      'titles-graph': ['graph-title', 'container'],
      'titles-axis': ['axis-title', 'axis'],
      'labels-plot': ['legend-entry', 'plot'],
      'styles-axis': ['axis-style-drawing', 'axis']
    };
    const semanticEdgeCountByDrawing = new Map();
    for(const edge of edges){
      if(Object.prototype.hasOwnProperty.call(semanticRelations, edge.relation)){
        semanticEdgeCountByDrawing.set(edge.from,
          (semanticEdgeCountByDrawing.get(edge.from) || 0) + 1);
      }
      if(!ids.has(edge.from) || (!ids.has(edge.to)
        && !(['plots-dataset', 'references'].includes(edge.relation)
          && String(edge.to).startsWith('external-dataset:')))){
        failures.push('dangling-semantic-edge');
      }
      if(Object.prototype.hasOwnProperty.call(semanticRelations, edge.relation)){
        const [fromRole, toRole] = semanticRelations[edge.relation];
        if(objectsById.get(edge.from)?.semanticRole !== fromRole
          || objectsById.get(edge.to)?.nativeRole !== toRole
          || !Array.isArray(edge.evidence) || !edge.evidence.length){
          failures.push('unproven-semantic-relationship');
        }
      }
    }
    for(const object of objects){
      if(object.nativeRole !== 'drawing') continue;
      const required = object.semanticRole && object.semanticRole !== 'unclassified-text' ? 1 : 0;
      if((semanticEdgeCountByDrawing.get(object.id) || 0) !== required){
        failures.push('missing-or-ambiguous-role-relationship');
      }
    }
    if(view.coverage?.nativeWriteEnabled !== false || view.coverage?.projectedFieldCount !== 0){
      failures.push('read-only-evidence-overclaimed');
    }
    return freeze({ ok: failures.length === 0, diagnostics: [...new Set(failures)] });
  }

  // SG01 has no E2 projection contract. Do not publish E1 fields as editable or applied.
  function projectableFields(view){
    const status = validate(view);
    if(!status.ok) throw new Error('Cannot project an invalid native graph view');
    return Object.freeze([]);
  }

  const api = Object.freeze({ build, validate, projectableFields, SCHEMA_VERSION });
  Shared.prismGraphSemantics = api;
  if(typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
