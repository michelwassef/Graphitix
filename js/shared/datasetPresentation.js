(function(global){
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  const api = Shared.datasetPresentation = Shared.datasetPresentation || {};
  const getLinkedDatasets = () => Shared.linkedDatasets || (typeof require === 'function' ? require('./linkedDatasets.js') : null);

  const XY_MODES = new Set([
    'individual', 'mean', 'mean-sd', 'mean-sem', 'mean-ci', 'mean-range'
  ]);
  const ROLES = new Set(['dataset-series', 'derived-curve', 'slice', 'survival-curve']);

  function xyModeHasUncertainty(mode){
    return XY_MODES.has(mode) && mode !== 'mean' && mode !== 'individual';
  }

  function asSourceId(value){
    return value == null || value === '' ? null : String(value);
  }

  function asBooleanOrNull(value){
    return typeof value === 'boolean' ? value : null;
  }

  function asOrder(value, fallback){
    const number = Number(value);
    return Number.isInteger(number) && number >= 0 ? number : fallback;
  }

  function normalizeRGBA(value){
    if(!Array.isArray(value) || value.length !== 4
      || value.some(channel => !Number.isInteger(channel) || channel < 0 || channel > 255)) return null;
    return value.slice();
  }

  function normalizeFilledBody(value){
    if(!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const activation = ['active', 'inactive', 'unverified', 'unknown'].includes(value.activation)
      ? value.activation : 'unknown';
    const nativeCode = Number.isInteger(value.nativeCode) && value.nativeCode >= 0 && value.nativeCode <= 0xffff
      ? value.nativeCode : null;
    const legacyCode = Number.isInteger(value.legacyCode) && value.legacyCode >= 0 && value.legacyCode <= 0xffff
      ? value.legacyCode : null;
    const backgroundRGBA = normalizeRGBA(value.backgroundRGBA);
    const inkRGBA = normalizeRGBA(value.inkRGBA);
    const preset = value.preset == null ? null : String(value.preset).trim() || null;
    const valueSource = value.valueSource == null ? null : String(value.valueSource).trim() || null;
    if(!preset && nativeCode == null && !backgroundRGBA && !inkRGBA) return null;
    const activationBasis = value.activationBasis == null ? null
      : String(value.activationBasis).trim() || null;
    return { version: 1, preset, activation, activationBasis, nativeCode, legacyCode, valueSource,
      backgroundRGBA, inkRGBA };
  }

  function normalizeRole(value, fallback = 'dataset-series'){
    const role = String(value || '').trim().toLowerCase();
    return ROLES.has(role) ? role : fallback;
  }

  function normalizeXYMode(value){
    const mode = String(value || '').trim().toLowerCase();
    return XY_MODES.has(mode) ? mode : null;
  }

  // Observation identities belong to the canonical source table, including its
  // header row. They never refer to a filtered view index or displayed label.
  function normalizeObservations(value){
    if(!Array.isArray(value)) return null;
    const seen = new Set();
    const result = [];
    for(const item of value){
      const sourceRowId = item?.sourceRowId;
      if(!Number.isSafeInteger(sourceRowId) || sourceRowId < 0 || seen.has(sourceRowId)) continue;
      const markerRGBA = normalizeRGBA(item.markerRGBA);
      const label = typeof item.label?.visible === 'boolean' ? { visible: item.label.visible } : null;
      if(label && item.label.textSource === 'row-title') label.textSource = 'row-title';
      if(label && Number.isSafeInteger(item.label.sourceColumn) && item.label.sourceColumn >= 0){
        label.sourceColumn = item.label.sourceColumn;
      }
      if(label && Number.isSafeInteger(item.label.sourceRowCount) && item.label.sourceRowCount >= 0){
        label.sourceRowCount = item.label.sourceRowCount;
      }
      if(label && Number.isFinite(item.label.fontSizePt) && item.label.fontSizePt > 0){
        label.fontSizePt = item.label.fontSizePt;
      }
      if(label && Number.isFinite(item.label.relX) && Number.isFinite(item.label.relY)){
        label.position = { relX: item.label.relX, relY: item.label.relY, anchor: 'start' };
      }else if(label && Number.isFinite(item.label.position?.relX) && Number.isFinite(item.label.position?.relY)){
        label.position = { relX: item.label.position.relX, relY: item.label.position.relY, anchor: 'start' };
      }
      if(label && Number.isFinite(item.label.offset?.relX) && Number.isFinite(item.label.offset?.relY)){
        label.offset = { relX: item.label.offset.relX, relY: item.label.offset.relY };
      }
      if(!markerRGBA && !label) continue;
      seen.add(sourceRowId);
      result.push({ sourceRowId, ...(markerRGBA ? { markerRGBA } : {}), ...(label ? { label } : {}) });
    }
    return result.length ? result : null;
  }

  function createObservationResolver(value, projection, { sourceRecord } = {}){
    const records = normalize(value) || [];
    const byPlot = new Map();
    for(const record of records){
      const id = record.plotObjectId;
      if(id == null) continue;
      byPlot.set(id, byPlot.has(id) ? null : new Map((record.observations || [])
        .map(item => [item.sourceRowId, item])));
    }
    const plan = projection?.rowPlan;
    const sourceRowIndex = Array.isArray(sourceRecord?.rowIds)
      ? new Map(sourceRecord.rowIds.map((id, index) => [id, index])) : null;
    const rowIds = new Map();
    const titles = new Map();
    const project = observation => {
      if(observation?.label?.textSource !== 'row-title') return observation || null;
      const id = observation.sourceRowId;
      if(!titles.has(id)){
        const index = sourceRowIndex?.get(id);
        const column = observation.label.sourceColumn;
        const value = Number.isInteger(column) && index >= 0
          ? sourceRecord.cells[index]?.[column] : '';
        titles.set(id, value == null ? '' : String(value).trim());
      }
      const text = titles.get(id);
      return { ...observation, label: { ...observation.label, text,
        visible: observation.label.visible && text.length > 0 } };
    };
    return point => {
      // Unbound/local tables have no stable source identity. Never guess from
      // their current row order; preserve metadata without guessing its display.
      if(!Number.isInteger(point?.rowIndex)) return null;
      const rows = byPlot.get(asSourceId(point.plotObjectId));
      if(!rows?.size) return null;
      if(rowIds.has(point.rowIndex)) return project(rows.get(rowIds.get(point.rowIndex)));
      const key = plan?.keys?.[point.rowIndex - plan.headerRows];
      const match = typeof key === 'string' ? /^\d+:(\d+)$/.exec(key) : null;
      let rowId = match ? Number(match[1]) : null;
      if(!plan && projection?.sourceRowIds && projection.width > 0){
        const sources = new Set((projection.cells?.[point.rowIndex] || [])
          .filter(Number.isSafeInteger).map(cell => Math.floor(cell / projection.width)).filter(row => row > 0));
        if(sources.size === 1) rowId = projection.sourceRowIds[[...sources][0]];
      }
      if(!Number.isSafeInteger(rowId) || rowId <= 0
        || (sourceRowIndex && !sourceRowIndex.has(rowId))) return null;
      rowIds.set(point.rowIndex, rowId);
      return project(rows.get(rowId));
    };
  }

  function projectLabelPosition(label, plot, point){
    if(label?.offset && plot && point){
      return { x: point.x + label.offset.relX * plot.width,
        y: point.y + label.offset.relY * plot.height, anchor: 'start' };
    }
    const position = label?.position;
    if(!position || !plot) return null;
    return { x: plot.left + position.relX * plot.width,
      y: plot.top + position.relY * plot.height, anchor: position.anchor };
  }

  function normalizeRecord(value, index, options = {}){
    const source = value && typeof value === 'object' ? value : {};
    const sourceId = asSourceId(source.sourceId ?? source.dataSetId ?? source.datasetId);
    const plotObjectId = asSourceId(source.plotObjectId ?? source.plotId ?? source.objectId);
    const explicitId = asSourceId(source.id ?? plotObjectId);
    const role = normalizeRole(source.role, normalizeRole(options.role));
    const order = asOrder(source.order ?? source.index, index);
    const id = explicitId || (sourceId == null ? null : `${role}:${sourceId}`);
    const familyValue = source.family == null ? options.family : source.family;
    const family = familyValue == null
      ? null : String(familyValue).trim().toLowerCase() || null;
    const record = {
      version: 2,
      id,
      sourceId,
      plotObjectId,
      // dataSetId remains a read-only migration alias for old payloads/codecs.
      dataSetId: sourceId,
      role,
      family,
      order,
      index: order,
      connectLines: asBooleanOrNull(source.connectLines),
      xyPresentation: normalizeXYMode(source.xyPresentation),
      ...(['replicates', 'means'].includes(source.individualConnection)
        ? { individualConnection: source.individualConnection } : {}),
      ...(['bars','band'].includes(source.uncertaintyGeometry)
        ? { uncertaintyGeometry: source.uncertaintyGeometry } : {}),
      uncertaintyVisible: asBooleanOrNull(source.uncertaintyVisible),
      symbolsVisible: asBooleanOrNull(source.symbolsVisible),
      pointsVisible: asBooleanOrNull(source.pointsVisible),
      visible: asBooleanOrNull(source.visible)
    };
    const legendLabel = typeof source.legendLabel === 'string' ? source.legendLabel.trim() : '';
    if(legendLabel) record.legendLabel = legendLabel;
    if(sourceId && plotObjectId && getLinkedDatasets()?.parseXYSourceDatasetId(source.sourceDatasetId)) {
      record.sourceDatasetId = source.sourceDatasetId;
    }
    const filledBody = normalizeFilledBody(source.filledBody);
    if(filledBody) record.filledBody = filledBody;
    const observations = normalizeObservations(source.observations);
    if(observations) record.observations = observations;
    return record;
  }

  function normalize(value, options = {}){
    if(!Array.isArray(value)) return null;
    const normalized = value.map((item, index) => normalizeRecord(item, index, options));
    return normalized.length ? normalized : null;
  }

  function keyFor(value, fallback = null){
    const source = value && typeof value === 'object' ? value : {};
    const plotObjectId = asSourceId(source.plotObjectId ?? source.plotId ?? source.objectId);
    if(plotObjectId) return `plot:${plotObjectId}`;
    const sourceId = asSourceId(source.sourceId ?? source.dataSetId ?? source.datasetId);
    if(sourceId){
      const order = asOrder(source.order ?? source.index, null);
      return order == null ? `dataset:${sourceId}` : `dataset:${sourceId}:${order}`;
    }
    const explicitId = asSourceId(source.id);
    return explicitId ? `record:${explicitId}` : (fallback == null ? null : String(fallback));
  }

  function fromLegacy(options = {}){
    const presentations = Array.isArray(options.presentations) ? options.presentations : [];
    const uncertainty = Array.isArray(options.uncertaintyVisible) ? options.uncertaintyVisible : [];
    const connections = Array.isArray(options.connectLines) ? options.connectLines : [];
    const symbols = Array.isArray(options.symbolsVisible) ? options.symbolsVisible : [];
    const points = Array.isArray(options.pointsVisible) ? options.pointsVisible : [];
    const sourceIds = Array.isArray(options.sourceIds) ? options.sourceIds : [];
    const count = Math.max(presentations.length, uncertainty.length, connections.length,
      symbols.length, points.length, sourceIds.length);
    if(!count) return null;
    return normalize(Array.from({ length: count }, (_unused, index) => ({
      sourceId: sourceIds[index],
      xyPresentation: presentations[index],
      uncertaintyVisible: uncertainty[index],
      connectLines: connections[index],
      symbolsVisible: symbols[index],
      pointsVisible: points[index]
    })), options);
  }

  // One lookup contract for reads and mutations. Explicit identities may
  // never fall through to a different source or occurrence.
  function resolveRecordIndex(records, target, options){
    const object = target && typeof target === 'object' ? target : {};
    const plotId = asSourceId(object.plotObjectId ?? object.plotId ?? object.objectId);
    const id = asSourceId(object.id ?? (typeof target === 'string' ? target : null));
    const sourceId = asSourceId(object.sourceId ?? object.dataSetId ?? object.datasetId);
    const rawIndex = typeof target === 'number' ? target : object.order ?? object.index;
    const index = rawIndex == null ? NaN : Number(rawIndex);
    const validIndex = Number.isInteger(index) && index >= 0;
    const matching = predicate => records.flatMap((record, i) => predicate(record) ? [i] : []);
    const unique = matches => matches.length === 1 ? matches[0] : -1;
    const sourceMatches = record => sourceId == null || record.sourceId === sourceId;
    if(plotId != null){
      const match = unique(matching(record => record.plotObjectId === plotId));
      return match >= 0 && sourceMatches(records[match]) ? match : -1;
    }
    if(id != null){
      const ids = matching(record => record.id === id && sourceMatches(record));
      if(ids.length || typeof target !== 'string') return unique(ids);
      return unique(matching(record => record.sourceId === id));
    }
    if(sourceId != null){
      const matches = matching(sourceMatches);
      if(matches.length === 1) return matches[0];
      if(matches.length > 1) return validIndex
        ? unique(matches.filter(i => records[i].order === index)) : -1;
      // Only genuinely identity-free legacy records can be migrated by slot.
      if(records.some(record => record.sourceId != null || record.plotObjectId != null || record.id != null)) return -1;
    }
    return options.allowIndex !== false && validIndex
      ? unique(matching(record => record.order === index)) : -1;
  }

  function resolve(value, target = {}, options = {}){
    const records = normalize(value, options) || [];
    const index = resolveRecordIndex(records, target, options);
    return index < 0 ? null : records[index];
  }

  function patch(value, target, fields = {}, options = {}){
    const records = normalize(value, options);
    if(!records) return null;
    const index = resolveRecordIndex(records, target, options);
    return index < 0 ? records : records.map((item, i) => i === index
      ? normalizeRecord({ ...item, ...fields }, item.order, options) : item);
  }

  function toLegacy(value, field, options = {}){
    const records = normalize(value, options) || [];
    const key = String(field || '').trim();
    return records.map(item => Object.prototype.hasOwnProperty.call(item, key) ? item[key] : null);
  }

  // Ordinary per-series state always addresses physical group slots. Native
  // plot identities belong to the adapter association and never select an
  // ordinary style record.
  function usesLineGroupSlots(){
    return true;
  }

  function groupKey(index){
    return 'group:' + index;
  }

  // The key selected by the series projection is an ordinary style address,
  // not native provenance. Keep it through legends, marks and controls.
  // Unprojected legacy/raw entries retain their existing key precedence.
  function xySeriesStyleKey(source = {}){
    if(typeof source.styleKey === 'string' && source.styleKey) return source.styleKey;
    if(Number.isSafeInteger(source.datasetIndex) && source.datasetIndex >= 0){
      return groupKey(source.datasetIndex);
    }
    return source.seriesId != null ? String(source.seriesId) : (source.name ?? null);
  }

  function mergeSeriesStyleValues(left,right){
    if(Object.is(left,right)) return {ok:true,value:left};
    const plain=value=>!!value&&typeof value==='object'&&!Array.isArray(value)
      &&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);
    if(plain(left)&&plain(right)){
      const merged={...left};
      for(const [key,value] of Object.entries(right)){
        if(!Object.hasOwn(left,key)){ merged[key]=value; continue; }
        const nested=mergeSeriesStyleValues(left[key],value);
        if(!nested.ok) return nested;
        merged[key]=nested.value;
      }
      return {ok:true,value:merged};
    }
    if(left&&right&&typeof left==='object'&&typeof right==='object'){
      if(JSON.stringify(left)===JSON.stringify(right)) return {ok:true,value:left};
    }
    return {ok:false,value:null};
  }

  // Older imported owners stored ordinary series styles under native plot
  // IDs. Move only a uniquely owned plot entry to its physical group slot;
  // observation records remain keyed by their separate row identity.
  function migratePlotSeriesStyles(values, presentation){
    if(!values || typeof values !== 'object' || Array.isArray(values)) return values;
    const records = normalize(presentation) || [];
    if(!records.length) return values;
    const byPlot = new Map();
    const datasets = records.filter(record => record.role === 'dataset-series');
    const byOrder = new Map();
    for(const record of datasets){
      const order = record.order;
      if(byOrder.has(order)) byOrder.set(order, null);
      else byOrder.set(order, record);
    }
    for(const record of records){
      if(record.plotObjectId == null) continue;
      if(byPlot.has(record.plotObjectId)) byPlot.set(record.plotObjectId, null);
      else byPlot.set(record.plotObjectId, { record });
    }
    let result = values;
    for(const [key, style] of Object.entries(values)){
      const match = /^plot:([^|]+)$/.exec(key);
      if(!match || !byPlot.has(match[1])) continue;
      const owner = byPlot.get(match[1]);
      if(owner == null) return null;
      if(owner.record.role !== 'dataset-series') continue;
      const order = owner.record.order;
      if(!Number.isSafeInteger(order) || order < 0 || order >= datasets.length
        || byOrder.get(order) !== owner.record) return null;
      if(result === values) result = { ...values };
      const target = groupKey(order);
      if(Object.hasOwn(result, target)){
        const merged=mergeSeriesStyleValues(result[target],style);
        if(!merged.ok) return null;
        result[target]=merged.value;
      }else result[target] = style;
      delete result[key];
    }
    return result;
  }

  function migrateLineGroupStyles(config, labels){
    const presentation = config.prismDatasetPresentation || fromLegacy({
      presentations:config.prismXYPresentation,
      uncertaintyVisible:config.prismXYUncertaintyVisible,
      sourceIds:config.prismDatasetIds
    });
    if(config.linePresentationIdentity === 2){
      const migrate = values => {
        const native=migratePlotSeriesStyles(values,presentation);
        if(native===null||!native||typeof native!=='object'||Array.isArray(native)) return native;
        let result=native;
        const retiredLabels=new Set();
        for(let index=0;index<labels.length;index+=1){
          const label=String(labels[index]??'').trim();
          if(!label) continue;
          const target=groupKey(index);
          if(!Object.hasOwn(native,label)||label===target) continue;
          if(result===native) result={...native};
          if(Object.hasOwn(native,target)){
            const merged=mergeSeriesStyleValues(native[target],native[label]);
            if(!merged.ok) return null;
            result[target]=merged.value;
          }else result[target]=native[label];
          retiredLabels.add(label);
        }
        retiredLabels.forEach(label=>delete result[label]);
        return result;
      };
      const labelColors=migrate(config.labelColors);
      const seriesStyles=migrate(config.seriesStyles);
      const bySeries=migrate(config.overlayStyles?.bySeries);
      if(labelColors===null||seriesStyles===null||bySeries===null) return null;
      if(labelColors===config.labelColors&&seriesStyles===config.seriesStyles&&bySeries===config.overlayStyles?.bySeries) return config;
      return { ...config, labelColors, seriesStyles,
        overlayStyles: { ...config.overlayStyles, bySeries } };
    }
    const alreadyGrouped = config.linePresentationIdentity === 1;
    const map = values => {
      const migrated = migratePlotSeriesStyles(values, presentation);
      if(migrated === null) return null;
      return Object.fromEntries(labels.flatMap((label, index) => {
      const key = groupKey(index);
      if(Object.hasOwn(migrated || {}, key)) return [[key, migrated[key]]];
      if(alreadyGrouped) return [];
      return Object.hasOwn(migrated || {}, label) ? [[key, migrated[label]]] : [];
      }));
    };
    const labelColors=map(config.labelColors),seriesStyles=map(config.seriesStyles);
    const bySeries=map(config.overlayStyles?.bySeries);
    if(!labelColors||!seriesStyles||!bySeries) return null;
    return { ...config, linePresentationIdentity: 2,
      labelColors,seriesStyles,
      overlayStyles: { ...config.overlayStyles, bySeries } };
  }

  // Paint rank is an ordinary style override, never a source/legend slot.
  // Missing ranks retain source order; new datasets are appended after ranked
  // datasets. A deleted dataset carries its rank away with its style record.
  function seriesPaintPlan(keys, styles = {}){
    const source = keys.slice();
    const editable = source.every(key => typeof key === 'string' && key.length > 0)
      && new Set(source).size === source.length;
    const rank = key => Object.hasOwn(styles, key) && Number.isSafeInteger(styles[key]?.seriesPaintRank)
      && styles[key].seriesPaintRank >= 0 ? styles[key].seriesPaintRank : Infinity;
    if(!editable || !source.some(key => rank(key) !== Infinity)){
      return { mode:'roles', keys:source, editable };
    }
    const ordered = source.map((key,index)=>({key,index,rank:rank(key)}))
      .sort((a,b)=>a.rank === b.rank ? a.index-b.index : a.rank-b.rank)
      .map(entry=>entry.key);
    return { mode:'series', keys:ordered, editable };
  }

  function planSeriesPaintChange(keys, styles, change){
    const current = seriesPaintPlan(keys,styles);
    if(!current.editable) return {};
    if(change.mode === 'roles'){
      return Object.fromEntries(Object.entries(styles).filter(([,style])=>Object.hasOwn(style || {},'seriesPaintRank'))
        .map(([key])=>[key,{seriesPaintRank:undefined}]));
    }
    const ordered = current.keys.slice();
    if(change.mode !== 'series'){
      const from = ordered.indexOf(change.key);
      if(current.mode !== 'series' || from < 0 || !Number.isInteger(change.position)
        || change.position < 0 || change.position >= ordered.length || change.position === from) return {};
      ordered.splice(from,1);
      ordered.splice(change.position,0,change.key);
    }else if(current.mode === 'series') return {};
    return Object.fromEntries(ordered.flatMap((key,rank)=>Object.hasOwn(styles,key)
      && styles[key]?.seriesPaintRank === rank ? [] : [[key,{seriesPaintRank:rank}]]));
  }

  api.seriesPaintPlan = seriesPaintPlan;
  api.planSeriesPaintChange = planSeriesPaintChange;

  // Fit visibility is a presentation override, never a statistical filter.
  // Absence means visible, including archives created before this field existed.
  function isFitCurveVisible(styles, key){
    return !key || !Object.hasOwn(styles || {},key) || styles[key]?.fitCurveVisible !== false;
  }

  function withFitCurveVisibility(styles, key, visible){
    if(typeof key !== 'string' || !key || typeof visible !== 'boolean') {
      throw new TypeError('An exact series key and boolean visibility are required.');
    }
    const style = Object.hasOwn(styles || {},key) ? {...styles[key]} : {};
    if(visible) delete style.fitCurveVisible;
    else style.fitCurveVisible = false;
    const next = {...styles,[key]:style};
    if(!Object.keys(style).length) delete next[key];
    return next;
  }

  const XY_UNCERTAINTY_METRICS = Object.freeze(['sd', 'sem', 'ci', 'range', 'mixed']);
  const XY_UNCERTAINTY_OPTIONS = Object.freeze([
    Object.freeze({value:'sd',label:'SD'}), Object.freeze({value:'sem',label:'SEM'}),
    Object.freeze({value:'ci',label:'95% CI'}), Object.freeze({value:'range',label:'Range'}),
    Object.freeze({value:'mixed',label:'Mixed (per series)'})
  ]);

  function normalizeXYUncertaintyMetric(value){
    return XY_UNCERTAINTY_METRICS.includes(value) ? value : 'sd';
  }

  function xyUncertaintyMetricForRecord(record){
    const metric = record?.xyPresentation?.slice(5);
    return ['sd', 'sem', 'ci', 'range'].includes(metric) ? metric : 'sd';
  }

  function legacyXYUncertaintyGeometry(record, component){
    return component === 'line' && record?.xyPresentation === 'mean-ci' ? 'band' : 'bars';
  }

  function xyUncertaintyGeometryForRecord(record, component){
    if(component === 'line' && ['bars','band'].includes(record?.uncertaintyGeometry)){
      return record.uncertaintyGeometry;
    }
    return legacyXYUncertaintyGeometry(record,component);
  }

  // Preserve old record shape for the implicit historical geometry. A
  // non-default geometry is ordinary editable presentation, not a metric.
  function withXYUncertaintyGeometry(record, geometry, component){
    const next = {...record};
    if(component === 'line' && geometry !== legacyXYUncertaintyGeometry(next,component)){
      next.uncertaintyGeometry = geometry;
    }else{
      delete next.uncertaintyGeometry;
    }
    return next;
  }

  function xyUncertaintyDisplayForRecord(record, component){
    if(record?.xyPresentation === 'individual'){
      return component === 'line' && record.individualConnection === 'means' ? 'individual-means' : 'individual';
    }
    if(record?.uncertaintyVisible === false || record?.xyPresentation === 'mean') return 'none';
    return xyUncertaintyGeometryForRecord(record,component);
  }

  function xyUncertaintyFromRecords(config = {}, component = 'line'){
    const records = normalize(config.prismDatasetPresentation)
      || fromLegacy({ presentations: config.prismXYPresentation,
        uncertaintyVisible: config.prismXYUncertaintyVisible });
    const ids = Array.isArray(config.prismDatasetIds) ? config.prismDatasetIds : [];
    const count = Math.max(records?.length || 0, ids.length);
    const entries = Array.from({ length: count }, (_unused, index) =>
      resolve(records, { sourceId: ids[index], index }));
    const displays = entries.map(record => xyUncertaintyDisplayForRecord(record, component));
    const visibleMetrics = entries.filter(record => ['bars', 'band'].includes(xyUncertaintyDisplayForRecord(record, component)))
      .map(xyUncertaintyMetricForRecord);
    // Hidden uncertainty retains its native metric. Do not infer an SD
    // default when all known uncertainty modes are merely hidden.
    const metrics = visibleMetrics.length ? visibleMetrics : entries
      .filter(record => xyModeHasUncertainty(record?.xyPresentation)).map(xyUncertaintyMetricForRecord);
    const uniform = (values, fallback) => {
      const distinct = new Set(values);
      return distinct.size > 1 ? 'mixed' : (values[0] || fallback);
    };
    return { uncertaintyDisplay: uniform(displays, 'bars'), uncertaintyMetric: uniform(metrics, 'sd') };
  }

  // Per-dataset edits live on ordinary series style records. Native plot
  // identities remain in their separate association records; these values
  // are copied through the ordinary group-slot remapper with the series.
  function normalizeXYSeriesUncertaintyOverride(value, component = 'line'){
    const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    const displays = component === 'line'
      ? ['bars','band','none','individual','individual-means']
      : ['bars','none','individual'];
    const result = {};
    if(displays.includes(source.xyUncertaintyDisplay)) result.xyUncertaintyDisplay = source.xyUncertaintyDisplay;
    if(['entered','sd','sem','ci','range'].includes(source.xyUncertaintyMetric)){
      result.xyUncertaintyMetric = source.xyUncertaintyMetric;
    }
    const confidenceLevel = Number(source.xyUncertaintyConfidenceLevel);
    if(Number.isFinite(confidenceLevel) && confidenceLevel > 0 && confidenceLevel < 1){
      result.xyUncertaintyConfidenceLevel = confidenceLevel;
    }
    return result;
  }

  function resolveXYSeriesUncertaintySettings(record,component,{
    schema=null,display='bars',metric='sd',confidenceLevel=0.95,override={},metricOptions=[]
  }={}){
    const sourceBound=['source','mixed'].includes(display);
    const nativeDisplay=record?xyUncertaintyDisplayForRecord(record,component):null;
    const sourceDisplay=schema&&metric==='none'?'none'
      :sourceBound?(nativeDisplay||'bars'):display;
    let sourceMetric=schema?(metric==='none'?'entered':metric):metric;
    if(sourceBound&&record&&xyModeHasUncertainty(record.xyPresentation)){
      const nativeMetric=xyUncertaintyMetricForRecord(record);
      if(!schema) sourceMetric=nativeMetric;
      else if(nativeMetric==='range'&&schema.format?.uncertainty==='limits') sourceMetric='entered';
      else if(nativeMetric===schema.format?.uncertainty) sourceMetric='entered';
      else if(metricOptions.some(option=>option.value===nativeMetric)) sourceMetric=nativeMetric;
    }else if(sourceBound&&record){
      sourceMetric=schema?'entered':(metric==='mixed'||metric==='none'?'sd':metric);
    }
    const normalized=normalizeXYSeriesUncertaintyOverride(override,component);
    if(schema&&normalized.xyUncertaintyDisplay
      && !['bars','band','none'].includes(normalized.xyUncertaintyDisplay)){
      delete normalized.xyUncertaintyDisplay;
    }
    if(metricOptions.length&&normalized.xyUncertaintyMetric
      && !metricOptions.some(option=>option.value===normalized.xyUncertaintyMetric)){
      delete normalized.xyUncertaintyMetric;
    }
    return {sourceDisplay,sourceMetric,
      display:normalized.xyUncertaintyDisplay??sourceDisplay,
      metric:normalized.xyUncertaintyMetric??sourceMetric,
      confidenceLevel:normalized.xyUncertaintyConfidenceLevel??confidenceLevel,
      displayOverride:normalized.xyUncertaintyDisplay??null,
      metricOverride:normalized.xyUncertaintyMetric??null,
      confidenceOverride:normalized.xyUncertaintyConfidenceLevel??null};
  }

  function normalizeXYUncertaintySettings(config = {}, component = 'line'){
    const supported = component === 'line'
      ? ['bars','band','none','individual','individual-means','mixed'] : ['bars','none','individual','mixed'];
    if(config.uncertaintyDisplay === 'source' || (!supported.includes(config.uncertaintyDisplay)
      && component === 'scatter' && (config.prismDatasetPresentation?.length || config.prismXYPresentation?.length))){
      return xyUncertaintyFromRecords(config,component);
    }
    const fallback = component === 'line' ? 'bars' : config.showGroupedReplicatePoints !== false
      ? 'individual' : config.showErrorBars === true ? 'bars' : 'none';
    return { uncertaintyDisplay: supported.includes(config.uncertaintyDisplay) ? config.uncertaintyDisplay : fallback,
      uncertaintyMetric: normalizeXYUncertaintyMetric(config.uncertaintyMetric) };
  }

  function xySummaryMode(display, metric){
    if(['source','mixed'].includes(display)) return null;
    if(display === 'none') return 'mean';
    if(['individual','individual-means'].includes(display)) return 'individual';
    const selected = normalizeXYUncertaintyMetric(metric);
    return selected === 'mixed' ? null : `mean-${selected}`;
  }

  // Both XY components edit one atomic snapshot of display defaults and the
  // source-identified dataset records. The legacy arrays are derived mirrors.
  function planXYUncertaintySettings(previous, patch, component = 'line'){
    const display = patch.uncertaintyDisplay ?? previous.uncertaintyDisplay;
    let metric = patch.uncertaintyMetric ?? previous.uncertaintyMetric;
    if(display === previous.uncertaintyDisplay && metric === previous.uncertaintyMetric) return previous;
    // A metric-only edit in a mixed graph changes the active intervals,
    // never the individual/mean-only series or their display geometry.
    if(display === 'mixed'){
      if(patch.uncertaintyDisplay !== undefined || !['sd','sem','ci','range'].includes(patch.uncertaintyMetric)
        || !previous.prismDatasetPresentation?.length) return previous;
      const records = normalize(previous.prismDatasetPresentation.map(record => {
        const geometry = xyUncertaintyDisplayForRecord(record,component);
        if(!['bars','band'].includes(geometry) || !xyModeHasUncertainty(record.xyPresentation)) return record;
        return withXYUncertaintyGeometry({...record,xyPresentation:`mean-${metric}`},geometry,component);
      }));
      const settings = xyUncertaintyFromRecords({...previous,prismDatasetPresentation:records},component);
      if(JSON.stringify(records) === JSON.stringify(previous.prismDatasetPresentation)) return previous;
      return {...previous,...settings,prismDatasetPresentation:records,
        prismXYPresentation:records.map(record=>record.xyPresentation)};
    }
    if(metric === 'mixed' && ['individual','individual-means'].includes(display)) metric = 'sd';
    const nextRecords = previous.prismDatasetPresentation?.map(record => {
      // A single default cannot restore heterogeneous metrics. Preserve the
      // source-identified modes when hiding them, using the existing visibility flag.
      const presentation = display === 'none' && metric === 'mixed' && xyModeHasUncertainty(record.xyPresentation)
        ? record.xyPresentation : xySummaryMode(display,
          metric === 'mixed' ? xyUncertaintyMetricForRecord(record) : metric);
      const next = { ...record, xyPresentation: presentation,
        individualConnection: component === 'line'
          ? (display === 'individual-means' ? 'means' : display === 'individual' ? 'replicates' : record.individualConnection)
          : record.individualConnection,
        uncertaintyVisible: ['bars','band'].includes(display) };
      return next.uncertaintyVisible
        ? withXYUncertaintyGeometry(next,display,component) : next;
    });
    const normalized = normalize(nextRecords);
    return { uncertaintyDisplay: display, uncertaintyMetric: metric,
      prismDatasetPresentation: normalized,
      prismXYPresentation: normalized ? normalized.map(record => record.xyPresentation) : previous.prismXYPresentation };
  }

  // Legend membership is owner-local scientific presentation, not a series
  // paint attribute. Tokens name physical response roles and, where known,
  // the exact native plot occurrence. Neither labels nor slot indices identify it.
  const LEGEND_STATES = new Set(['visible', 'hidden', 'absent', 'unresolved']);

  function parseLegendOccurrenceId(value) {
    let token;
    try { token = JSON.parse(value); } catch { return null; }
    const validNativeId = id => typeof id === 'string' && id.length > 0;
    if (!Array.isArray(token) || token.length !== 4 || token[0] !== 'legend-occurrence-v1'
      || typeof token[1] !== 'string' || !getLinkedDatasets()?.parseXYSourceDatasetId(token[1])
      || !((token[2] === null && token[3] === null)
        || (validNativeId(token[2]) && validNativeId(token[3])))
      || JSON.stringify(token) !== value) return null;
    return token;
  }

  function legendOccurrenceId(dataset, {sourceId = null, plotObjectId = null} = {}) {
    if (typeof dataset?.datasetId !== 'string') return null;
    const value = JSON.stringify(['legend-occurrence-v1', dataset?.datasetId,
      asSourceId(sourceId), asSourceId(plotObjectId)]);
    return parseLegendOccurrenceId(value) ? value : null;
  }

  // A native plot reference is only an identity claim once the imported
  // record has been bound to the canonical physical response block. The
  // legacy presentation index is not evidence after a structural edit.
  function legendOccurrenceForDataset(dataset, records) {
    if (!dataset) return null;
    const matches = (records || []).filter(record => record.sourceDatasetId === dataset.datasetId);
    if (matches.length > 1) return null;
    return legendOccurrenceId(dataset, matches[0]);
  }

  function normalizeLegendMembership(value) {
    if (value == null) return null;
    if (typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Invalid legend membership.');
    const entries = Object.entries(value);
    if (entries.some(([id, state]) => !parseLegendOccurrenceId(id) || !LEGEND_STATES.has(state))) {
      throw new TypeError('Invalid legend occurrence membership.');
    }
    return entries.length ? Object.fromEntries(entries) : null;
  }

  function withLegendMembership(value, id, state) {
    if (!parseLegendOccurrenceId(id) || (state !== null && !LEGEND_STATES.has(state))) return value;
    const next = { ...normalizeLegendMembership(value) };
    if (state === null) delete next[id];
    else next[id] = state;
    return normalizeLegendMembership(next);
  }

  // Absence retains historical rendering (including imported text whose
  // provenance is unknown). An authored source/custom choice is semantic
  // intent, not an equality test against the current dataset title.
  function normalizeLegendText(value) {
    if(value == null) return null;
    if(typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Invalid legend text preferences.');
    const entries = Object.entries(value).map(([id, intent]) => {
      if(!parseLegendOccurrenceId(id) || !intent || typeof intent !== 'object' || Array.isArray(intent)) {
        throw new TypeError('Invalid legend text occurrence.');
      }
      if(intent.mode === 'source' && Object.keys(intent).length === 1) return [id,{mode:'source'}];
      if(intent.mode === 'custom' && typeof intent.text === 'string' && Object.keys(intent).length === 2) {
        return [id,{mode:'custom',text:intent.text}];
      }
      throw new TypeError('Invalid legend text intent.');
    });
    return entries.length ? Object.fromEntries(entries) : null;
  }

  function withLegendText(value,id,intent) {
    if(!parseLegendOccurrenceId(id)) return value;
    const next = {...normalizeLegendText(value)};
    if(intent === null) delete next[id];
    else next[id] = intent;
    return normalizeLegendText(next);
  }

  function planLegendOccurrences(entries, membership) {
    const counts = new Map();
    const plotCounts = new Map();
    for (const {occurrenceId} of entries) {
      const token = parseLegendOccurrenceId(occurrenceId);
      if (!token) continue;
      counts.set(occurrenceId, (counts.get(occurrenceId) || 0) + 1);
      if (token[3] !== null) plotCounts.set(token[3], (plotCounts.get(token[3]) || 0) + 1);
    }
    const saved = normalizeLegendMembership(membership);
    return entries.map((entry, slot) => {
      const token = parseLegendOccurrenceId(entry.occurrenceId);
      const id = counts.get(entry.occurrenceId) === 1
        && (token[3] === null || plotCounts.get(token[3]) === 1) ? entry.occurrenceId : null;
      const explicitMembership = id ? saved?.[id] ?? null : null;
      const state = id ? explicitMembership ?? 'visible' : 'unresolved';
      return { ...entry, occurrenceId: id, membership: state, legendSlot: slot,
        explicitMembership, membershipEditable: id !== null && state !== 'unresolved' };
    });
  }

  function transferLegendPreferences(value, previousId, nextId, columnMap, normalize) {
    const entries = Object.entries(normalize(value) || {}).map(([id, state]) => {
      const token = parseLegendOccurrenceId(id);
      token[1] = Shared.linkedDatasets.remapXYSourceDatasetId(token[1], previousId, nextId, columnMap);
      return [JSON.stringify(token), state];
    });
    if (new Set(entries.map(([id]) => id)).size !== entries.length) throw new Error('Ambiguous legend occurrence source transfer.');
    return normalize(Object.fromEntries(entries));
  }

  function transferLegendMembership(value,previousId,nextId,columnMap) {
    return transferLegendPreferences(value,previousId,nextId,columnMap,normalizeLegendMembership);
  }

  function transferLegendText(value,previousId,nextId,columnMap) {
    return transferLegendPreferences(value,previousId,nextId,columnMap,normalizeLegendText);
  }

  // Font selections use the ordinary owner font store. Encode the entire
  // occurrence token because its source/native IDs may contain the store's
  // scope separator. Never derive a physical key from a label or slot.
  const LEGEND_FONT_PREFIX = 'legend-occurrence:';

  function legendFontKey(id) {
    return parseLegendOccurrenceId(id) ? LEGEND_FONT_PREFIX + encodeURIComponent(id) : null;
  }

  function parseLegendFontKey(key) {
    if(typeof key !== 'string' || !key.startsWith(LEGEND_FONT_PREFIX)) return null;
    try {
      const id = decodeURIComponent(key.slice(LEGEND_FONT_PREFIX.length));
      return legendFontKey(id) === key ? id : null;
    } catch { return null; }
  }

  function resolveLegendFontKey(entry, index, styles) {
    const legacy = 'legend-' + index;
    const key = entry?.membershipEditable === true ? legendFontKey(entry.occurrenceId) : null;
    // Historical slot styles have no occurrence provenance. Preserve their
    // existing representation and painting, rather than silently migrate
    // them to whichever physical series happens to occupy a slot today.
    if(!key || (!Object.hasOwn(styles || {}, key) && Object.hasOwn(styles || {}, legacy))) return legacy;
    return key;
  }

  function hasLegendOccurrenceFonts(styles) {
    return Object.keys(styles || {}).some(key => parseLegendFontKey(key) !== null);
  }

  function isLegacyLegendFontKey(key) {
    return typeof key === 'string' && /^legend-\d+$/.test(key);
  }

  function hasUnboundXYLegendFonts(payload) {
    return ['line','scatter'].includes(payload?.type) && payload.config?.viewMode !== '3d'
      && Object.keys(payload.config?.fontStyles || {}).some(isLegacyLegendFontKey);
  }

  function transferLegendFonts(styles, previousId, nextId, columnMap) {
    const entries = Object.entries(styles || {}).map(([key, style]) => {
      const id = parseLegendFontKey(key);
      if(!id) return [key, style];
      const token = parseLegendOccurrenceId(id);
      token[1] = getLinkedDatasets().remapXYSourceDatasetId(token[1], previousId, nextId, columnMap);
      return [legendFontKey(JSON.stringify(token)), style];
    });
    if(new Set(entries.map(([key]) => key)).size !== entries.length) {
      throw new Error('Ambiguous legend occurrence font source transfer.');
    }
    return Object.fromEntries(entries);
  }

  // Use the canonical owner, including a linked primary's proven projection,
  // to make the controls available even before any SVG has been restored.
  function legendOwnerSource(tab) {
    const payload = tab?.payload;
    if (!Array.isArray(payload?.data) || !payload.data.length) return null;
    const binding = tab.datasetId ? tab.dataBindings?.[0] : null;
    const record = tab.datasetId ? global.Main?.session?.linkedDatasetStore?.get(tab.datasetId) : null;
    const evidence = tab.datasetId && (!binding || !record) ? null
      : Shared.linkedDatasets.sourceAxes.resolveOwner(payload,binding,record);
    const columnIds = Array.from({length:Math.max(payload.data[0]?.length || 0,evidence?.columnIds.length || 0)},(_,i)=>i);
    return {matrix:payload.data,sourceEvidence:evidence,columnIds,
      sourceRoleColumns:Shared.summaryData.describeRawXYSourceColumns(payload.data,evidence,columnIds)};
  }

  // Prove membership against the full source occurrence list, not just the
  // currently drawable subset. A clipped or empty alias cannot make another
  // occurrence uniquely editable. Preserve legacy painting for unresolved
  // entries without claiming native visibility authority.
  function projectLegendOccurrences(entries, candidates, membership, textPreferences = null) {
    const admitted = new Map(planLegendOccurrences(candidates,membership)
      .filter(entry=>entry.occurrenceId).map(entry=>[entry.occurrenceId,entry]));
    const text = normalizeLegendText(textPreferences);
    return planLegendOccurrences(entries,membership).map(entry=>{
      const source = admitted.get(entry.occurrenceId);
      if(!source) return {...entry,occurrenceId:null,membership:'unresolved',
        explicitMembership:null,membershipEditable:false};
      const intent = text?.[entry.occurrenceId];
      const sourceLabel = source.label ?? source.name;
      const label = intent?.mode === 'custom' ? intent.text
        : intent?.mode === 'source' && typeof sourceLabel === 'string' ? sourceLabel : entry.label;
      return {...entry,label,membership:source.membership,explicitMembership:source.explicitMembership,
        membershipEditable:source.membershipEditable};
    });
  }

  api.legendOccurrences = Object.freeze({ key: legendOccurrenceId, forDataset:legendOccurrenceForDataset, parse: parseLegendOccurrenceId,
    normalize: normalizeLegendMembership, withState: withLegendMembership,
    plan: planLegendOccurrences, transfer: transferLegendMembership,
    ownerSource:legendOwnerSource, project:projectLegendOccurrences,
    normalizeText:normalizeLegendText, withText:withLegendText, transferText:transferLegendText,
    fontKey:legendFontKey, parseFontKey:parseLegendFontKey, resolveFontKey:resolveLegendFontKey,
    hasFonts:hasLegendOccurrenceFonts, transferFonts:transferLegendFonts,
    isLegacyFontKey:isLegacyLegendFontKey, hasUnboundXYFonts:hasUnboundXYLegendFonts });

  api.XY_UNCERTAINTY_OPTIONS = XY_UNCERTAINTY_OPTIONS;
  api.normalizeXYUncertaintyMetric = normalizeXYUncertaintyMetric;
  api.xyUncertaintyMetricForRecord = xyUncertaintyMetricForRecord;
  api.xyUncertaintyDisplayForRecord = xyUncertaintyDisplayForRecord;
  api.xyUncertaintyFromRecords = xyUncertaintyFromRecords;
  api.normalizeXYSeriesUncertaintyOverride = normalizeXYSeriesUncertaintyOverride;
  api.resolveXYSeriesUncertaintySettings = resolveXYSeriesUncertaintySettings;
  api.normalizeXYUncertaintySettings = normalizeXYUncertaintySettings;
  api.xySummaryMode = xySummaryMode;
  api.planXYUncertaintySettings = planXYUncertaintySettings;

  api.isFitCurveVisible = isFitCurveVisible;
  api.withFitCurveVisibility = withFitCurveVisibility;
  api.usesLineGroupSlots = usesLineGroupSlots;
  api.groupKey = groupKey;
  api.xySeriesStyleKey = xySeriesStyleKey;
  api.migratePlotSeriesStyles = migratePlotSeriesStyles;
  api.migrateLineGroupStyles = migrateLineGroupStyles;
  api.XY_MODES = XY_MODES;
  api.xyModeHasUncertainty = xyModeHasUncertainty;
  api.ROLES = ROLES;
  api.normalize = normalize;
  api.normalizeRecord = normalizeRecord;
  api.keyFor = keyFor;
  api.fromLegacy = fromLegacy;
  api.resolve = resolve;
  api.patch = patch;
  api.toLegacy = toLegacy;
  api.normalizeObservations = normalizeObservations;
  api.createObservationResolver = createObservationResolver;
  api.projectLabelPosition = projectLabelPosition;

  if(typeof module !== 'undefined' && module.exports){
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
