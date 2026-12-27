(function initRenderCacheSchema(global){
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  // Rebuild scenes that deducted tick cap clearance from the data rectangle.
  const SCHEMA_VERSION = 8;
  const MINOR_DENSITY_GEOMETRY_VERSION = 1;
  const XY_OFFSET_GEOMETRY_VERSION = 1;
  const NUMERIC_AXIS_COMPONENTS = new Set(['box', 'line', 'scatter', 'hist', 'roc', 'survival', 'pca', 'pie']);

  // A published scene can require more than pixels to reproduce its exports.
  // Capability data belongs to the exact scene layer, never to the mounted
  // component or active tab. The existing cache envelope authenticates the
  // owner, payload and layout; these records authenticate layer completeness.
  const sceneCapabilityAttribute = 'data-render-cache-capability';
  const sceneCapabilityDefinitions = new Map([
    ['marker-vector-geometry',{version:1,validateData:validateMarkerVectorGeometry}]
  ]);
  const sceneCapabilityRecords = new WeakMap();

  // Definitions are available before lazy component loading and archive
  // materialization. Indexed coordinates may contain unused (clipped) values;
  // every claimed observation must nevertheless have finite geometry.
  function validateMarkerVectorGeometry(data){
    if(!['indexed','buckets'].includes(data?.mode) || !(data.buckets instanceof Map)
      || !data.buckets.size) return false;
    const indexed = data.mode === 'indexed';
    const {cxValues,cyValues} = data;
    if(indexed && (!(cxValues instanceof Float64Array) || !(cyValues instanceof Float64Array)
      || cxValues.length !== cyValues.length)) return false;
    const nonnegative = v=>Number.isFinite(v) && v >= 0;
    const opacity = v=>nonnegative(v) && v <= 1;
    const claimed = indexed ? new Uint8Array(cxValues.length) : null;
    for(const bucket of data.buckets.values()){
      if(typeof bucket?.shape !== 'string' || !bucket.shape || typeof bucket.fill !== 'string'
        || typeof bucket.stroke !== 'string' || typeof bucket.fixedSize !== 'boolean'
        || !nonnegative(bucket.radius) || !nonnegative(bucket.strokeWidth)
        || !opacity(bucket.fillOpacity) || !opacity(bucket.strokeOpacity)) return false;
      if(indexed){
        if(!Array.isArray(bucket.indices) || !bucket.indices.length) return false;
        for(const i of bucket.indices){
          if(!Number.isSafeInteger(i) || i < 0 || i >= cxValues.length || claimed[i]
            || !Number.isFinite(cxValues[i]) || !Number.isFinite(cyValues[i])) return false;
          claimed[i] = 1;
        }
      }else if(!Array.isArray(bucket.points) || !bucket.points.length
        || !bucket.points.every(p=>Number.isFinite(p?.x) && Number.isFinite(p.y) && nonnegative(p.r))) return false;
    }
    return true;
  }

  function validSceneCapability(record){
    const definition = sceneCapabilityDefinitions.get(record?.kind);
    return typeof record?.id === 'string' && !!record.id && !!definition
      && record.version === definition.version && definition.validateData(record.data) === true;
  }

  function attachSceneCapability(layer, id, kind, data){
    const record = {id,kind,version:sceneCapabilityDefinitions.get(kind)?.version,data};
    if(!layer?.setAttribute || !validSceneCapability(record)) return false;
    layer.setAttribute(sceneCapabilityAttribute,id);
    sceneCapabilityRecords.set(layer,record);
    return true;
  }

  function sceneCapabilityLayers(root){
    const selector = '['+sceneCapabilityAttribute+']';
    return [...(root?.matches?.(selector) ? [root] : []),...Array.from(root?.querySelectorAll?.(selector) || [])];
  }

  function collectSceneCapabilities(root){
    const records = [];
    const ids = new Set();
    for(const layer of sceneCapabilityLayers(root)){
      const record = sceneCapabilityRecords.get(layer);
      if(!validSceneCapability(record) || record.id !== layer.getAttribute(sceneCapabilityAttribute)
        || ids.has(record.id)) return null;
      ids.add(record.id);
      records.push(record);
    }
    return records;
  }

  function hydrateSceneCapabilities(root, records = []){
    if(!Array.isArray(records)) return false;
    const layers = sceneCapabilityLayers(root);
    const byId = new Map(records.map(record=>[record?.id,record]));
    if(byId.size !== records.length || layers.length !== records.length) return false;
    const attachments = [];
    for(const layer of layers){
      const id = layer.getAttribute(sceneCapabilityAttribute);
      const record = byId.get(id);
      if(!validSceneCapability(record)) return false;
      byId.delete(id);
      attachments.push([layer,record]);
    }
    if(byId.size) return false;
    for(const [layer,record] of attachments) sceneCapabilityRecords.set(layer,record);
    return true;
  }

  function copySceneCapabilities(source, target){
    const records = collectSceneCapabilities(source);
    return records !== null && hydrateSceneCapabilities(target,records);
  }

  function readSceneCapability(layer, kind){
    const record = sceneCapabilityRecords.get(layer);
    return record?.kind === kind && record.id === layer?.getAttribute(sceneCapabilityAttribute)
      ? record.data : null;
  }

  // An old automatic scene may have either missing or extra marks. Inspect
  // the owner preference, not the presence of marks in cached graphics.
  function isMinorDensityGeometryCurrent(metadata, component, payload){
    if(metadata?.minorDensityGeometryVersion === MINOR_DENSITY_GEOMETRY_VERSION
      || !NUMERIC_AXIS_COMPONENTS.has(component)) return true;
    const settings = payload?.config?.axis;
    if(!settings) return true;
    return !['x', 'y'].some(axis => {
      const suffix = axis.toUpperCase();
      const enabled = component === 'box' ? settings.minorTicks?.[axis]
        : (settings['minorTicks' + suffix] ?? settings[axis]?.minorTicks);
      if(!enabled) return false;
      const count = component === 'box'
        ? (settings.minorTickSubdivisions?.[axis] ?? settings['minorTickSubdivisions' + suffix]
          ?? settings['minorSubdivisions' + suffix] ?? settings.minorTickSubdivisions)
        : (settings['minorTickSubdivisions' + suffix] ?? settings['minorSubdivisions' + suffix]
          ?? settings[axis]?.minorTickSubdivisions ?? settings[axis]?.minorSubdivisions);
      return count === 'auto';
    });
  }

  function normalizeText(value){
    const text = String(value == null ? '' : value).trim();
    return text || null;
  }

  function safeRead(object, key){
    try {
      return object?.[key];
    } catch (_err) {
      return undefined;
    }
  }

  function getMetadata(cache){
    const metadata = safeRead(cache, '__graphitixRenderCache');
    return metadata && typeof metadata === 'object' ? metadata : null;
  }

  function uniqueNormalized(values){
    return Array.from(new Set(values.map(normalizeText).filter(Boolean)));
  }

  function inspect(cache){
    const metadata = getMetadata(cache);
    const ownerValues = cache && typeof cache === 'object'
      ? uniqueNormalized([safeRead(metadata, 'tabId'), safeRead(cache, 'tabId')])
      : [];
    const componentValues = cache && typeof cache === 'object'
      ? uniqueNormalized([
          safeRead(metadata, 'component'),
          safeRead(metadata, 'type')
        ])
      : [];
    const numericVersion = Number(safeRead(metadata, 'version'));
    return Object.freeze({
      metadata,
      version: Number.isFinite(numericVersion) ? numericVersion : null,
      complete: safeRead(metadata, 'complete') === true,
      ownerTabId: ownerValues[0] || null,
      componentType: componentValues[0] || null,
      ownerValues: Object.freeze(ownerValues),
      componentValues: Object.freeze(componentValues),
      ownerConflict: ownerValues.length > 1,
      componentConflict: componentValues.length > 1
    });
  }

  function validate(cache, expected = {}, options = {}){
    const info = inspect(cache);
    const expectedOwnerTabId = normalizeText(expected.tabId || expected.ownerTabId);
    const expectedComponentType = normalizeText(expected.component || expected.type || expected.componentType);
    const errors = [];
    if(!cache || typeof cache !== 'object'){
      errors.push('missing-cache-object');
    }
    if(!info.metadata){
      errors.push('missing-metadata');
    }
    if(info.ownerConflict){
      errors.push('owner-alias-conflict');
    }
    if(info.componentConflict){
      errors.push('component-alias-conflict');
    }
    if(options.requireVersion === true && info.version !== SCHEMA_VERSION){
      errors.push(info.version == null ? 'version-missing' : 'version-mismatch');
    }
    if(options.requireVersion === true && !isMinorDensityGeometryCurrent(info.metadata, expectedComponentType, expected.payload)){
      errors.push('minor-density-geometry-version-mismatch');
    }
    if(options.requireVersion === true && ['line', 'scatter'].includes(expectedComponentType)
      && expected.payload?.config?.axisPresentation2d?.frameStyle === 'offset'
      && info.metadata?.xyOffsetGeometryVersion !== XY_OFFSET_GEOMETRY_VERSION){
      errors.push('xy-offset-geometry-version-mismatch');
    }
    if(options.requireComplete === true && info.complete !== true){
      errors.push('incomplete-cache');
    }
    if(expectedOwnerTabId){
      if(!info.ownerTabId){
        errors.push('owner-missing');
      }else if(info.ownerTabId !== expectedOwnerTabId){
        errors.push('owner-mismatch');
      }
    }
    if(expectedComponentType){
      if(!info.componentType){
        errors.push('component-missing');
      }else if(info.componentType !== expectedComponentType){
        errors.push('component-mismatch');
      }
    }
    return Object.freeze({
      ok: errors.length === 0,
      errors: Object.freeze(errors),
      ...info,
      expectedOwnerTabId,
      expectedComponentType
    });
  }

  function createMetadata(input = {}){
    const component = normalizeText(input.component || input.type || input.componentType);
    const tabId = normalizeText(input.tabId || input.ownerTabId);
    const extra = input.extra && typeof input.extra === 'object' ? input.extra : {};
    return {
      ...extra,
      version: SCHEMA_VERSION,
      minorDensityGeometryVersion: MINOR_DENSITY_GEOMETRY_VERSION,
      xyOffsetGeometryVersion: XY_OFFSET_GEOMETRY_VERSION,
      component,
      type: component,
      tabId,
      complete: input.complete === true
    };
  }

  function withPresentationMetadata(cache, input = {}){
    if(!cache || typeof cache !== 'object'){
      return cache || null;
    }
    const previous = getMetadata(cache);
    if(!previous){
      return null;
    }
    const graphicKey = normalizeText(input.graphicKey) || normalizeText(previous.graphicKey);
    const previewKey = normalizeText(input.previewKey) || graphicKey || normalizeText(previous.previewKey);
    const nextMetadata = {
      ...previous,
      ...(graphicKey ? { graphicKey } : {}),
      ...(previewKey ? { previewKey } : {}),
      normalizedAt: Number(input.normalizedAt) || Date.now(),
      reason: normalizeText(input.reason) || normalizeText(previous.reason) || 'render-cache-normalize'
    };
    const next = {
      ...cache,
      __graphitixRenderCache: nextMetadata
    };
    if(graphicKey && !next.graphicKey){
      next.graphicKey = graphicKey;
    }
    return next;
  }

  function createRollbackView(cache, expected = {}){
    if(!cache || typeof cache !== 'object'){
      return cache || null;
    }
    try {
      const previous = getMetadata(cache) || {};
      const component = normalizeText(expected.component || expected.type || expected.componentType);
      const tabId = normalizeText(expected.tabId || expected.ownerTabId);
      const metadata = createMetadata({
        component,
        tabId,
        complete: true,
        extra: {
          ...previous,
          rollbackOnly: true,
          reason: normalizeText(expected.reason) || 'render-cache-capture-rollback'
        }
      });
      // A rollback view repairs ownership only, never rendering provenance.
      metadata.minorDensityGeometryVersion = previous.minorDensityGeometryVersion;
      metadata.xyOffsetGeometryVersion = previous.xyOffsetGeometryVersion;
      return { ...cache, __graphitixRenderCache: metadata };
    } catch (_err) {
      return cache;
    }
  }

  Shared.renderCacheSchema = Object.freeze({
    SCHEMA_VERSION,
    MINOR_DENSITY_GEOMETRY_VERSION,
    isMinorDensityGeometryCurrent,
    normalizeText,
    getMetadata,
    inspect,
    validate,
    createMetadata,
    withPresentationMetadata,
    createRollbackView,
    attachSceneCapability,
    collectSceneCapabilities,
    hydrateSceneCapabilities,
    copySceneCapabilities,
    readSceneCapability,
    getOwnerTabId: cache => inspect(cache).ownerTabId,
    getComponentType: cache => inspect(cache).componentType,
    matches: (cache, expected = {}, options = {}) => validate(cache, expected, options).ok
  });
})(window);
