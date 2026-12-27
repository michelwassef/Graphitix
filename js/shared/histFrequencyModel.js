(function(global){
  'use strict';
  const Shared = global.Shared = global.Shared || {};

  // Ordinary frequency calculation from plain observations and settings.
  const HIST_FREQUENCY_TABLE_TRANSFORM = 'histFrequencyTable';
  const HIST_FREQUENCY_CREATE_MODE = Object.freeze({
    frequency: 'frequency',
    cumulative: 'cumulative'
  });
  const HIST_FREQUENCY_TABULATE_MODE = Object.freeze({
    count: 'count',
    fraction: 'fraction',
    percent: 'percent'
  });
  const HIST_BINNING_MODE = Object.freeze({
    count: 'count',
    auto: 'auto',
    width: 'width',
    exact: 'exact'
  });

  function sanitizeHistFrequencyCreateMode(value){
    const normalized = String(value || '').trim().toLowerCase();
    return normalized === HIST_FREQUENCY_CREATE_MODE.cumulative
      ? HIST_FREQUENCY_CREATE_MODE.cumulative
      : HIST_FREQUENCY_CREATE_MODE.frequency;
  }

  function sanitizeHistFrequencyTabulateMode(value){
    const normalized = String(value || '').trim().toLowerCase();
    if(normalized === HIST_FREQUENCY_TABULATE_MODE.fraction){
      return HIST_FREQUENCY_TABULATE_MODE.fraction;
    }
    if(normalized === HIST_FREQUENCY_TABULATE_MODE.percent){
      return HIST_FREQUENCY_TABULATE_MODE.percent;
    }
    return HIST_FREQUENCY_TABULATE_MODE.count;
  }

  function sanitizeHistBinningMode(value){
    const normalized = String(value || '').trim().toLowerCase();
    if(normalized === HIST_BINNING_MODE.auto){
      return HIST_BINNING_MODE.auto;
    }
    if(normalized === HIST_BINNING_MODE.width){
      return HIST_BINNING_MODE.width;
    }
    if(normalized === HIST_BINNING_MODE.exact){
      return HIST_BINNING_MODE.exact;
    }
    return HIST_BINNING_MODE.count;
  }

  function sanitizeOptionalFinite(value){
    // An absent optional center is not the numeric center zero. Keep this
    // distinction through import, control projection and archive hydration.
    if(value == null || (typeof value === 'string' && value.trim() === '')){
      return null;
    }
    const num = Number(value);
    return Number.isFinite(num) ? num : null;
  }

  function sanitizePositiveFinite(value){
    const num = Number(value);
    return Number.isFinite(num) && num > 0 ? num : null;
  }

  function createDefaultHistFrequencySettings(){
    return {
      createMode: HIST_FREQUENCY_CREATE_MODE.frequency,
      tabulateMode: HIST_FREQUENCY_TABULATE_MODE.count,
      binningMode: HIST_BINNING_MODE.auto,
      manualBinWidth: null,
      firstCenterAuto: true,
      firstCenter: null,
      lastCenterAuto: true,
      lastCenter: null
    };
  }

  function sanitizeHistFrequencySettings(source){
    const defaults = createDefaultHistFrequencySettings();
    const candidate = source && typeof source === 'object' ? source : {};
    return {
      createMode: sanitizeHistFrequencyCreateMode(candidate.createMode ?? candidate.mode),
      tabulateMode: sanitizeHistFrequencyTabulateMode(candidate.tabulateMode ?? candidate.tabulate),
      binningMode: sanitizeHistBinningMode(candidate.binningMode ?? candidate.binning),
      manualBinWidth: sanitizePositiveFinite(candidate.manualBinWidth ?? candidate.binWidth),
      firstCenterAuto: candidate.firstCenterAuto !== undefined ? !!candidate.firstCenterAuto : defaults.firstCenterAuto,
      firstCenter: sanitizeOptionalFinite(candidate.firstCenter),
      lastCenterAuto: candidate.lastCenterAuto !== undefined ? !!candidate.lastCenterAuto : defaults.lastCenterAuto,
      lastCenter: sanitizeOptionalFinite(candidate.lastCenter)
    };
  }

  function getHistFrequencyMetricLabel(settings){
    const safe = sanitizeHistFrequencySettings(settings);
    const cumulative = safe.createMode === HIST_FREQUENCY_CREATE_MODE.cumulative;
    if(safe.tabulateMode === HIST_FREQUENCY_TABULATE_MODE.fraction){
      return cumulative ? 'Cumulative fraction' : 'Relative frequency';
    }
    if(safe.tabulateMode === HIST_FREQUENCY_TABULATE_MODE.percent){
      return cumulative ? 'Cumulative frequency (%)' : 'Relative frequency (%)';
    }
    return cumulative ? 'Cumulative count' : 'Count';
  }

  function convertHistCountToDisplay(rawCount, sampleCount, settings){
    const safe = sanitizeHistFrequencySettings(settings);
    const raw = Number(rawCount);
    if(!Number.isFinite(raw)){
      return NaN;
    }
    if(safe.tabulateMode === HIST_FREQUENCY_TABULATE_MODE.fraction){
      return sampleCount > 0 ? raw / sampleCount : 0;
    }
    if(safe.tabulateMode === HIST_FREQUENCY_TABULATE_MODE.percent){
      return sampleCount > 0 ? (raw * 100) / sampleCount : 0;
    }
    return raw;
  }

  function isHistIntegerLike(value){
    const numeric = Number(value);
    if(!Number.isFinite(numeric)){
      return false;
    }
    const rounded = Math.round(numeric);
    const tolerance = 1e-10 * Math.max(1, Math.abs(numeric));
    return Math.abs(numeric - rounded) <= tolerance;
  }

  function roundDownToHistNice125(value){
    const numeric = Number(value);
    if(!Number.isFinite(numeric) || numeric <= 0){
      return null;
    }
    const exponent = Math.floor(Math.log10(numeric));
    if(!Number.isFinite(exponent)){
      return null;
    }
    const scale = 10 ** exponent;
    if(!Number.isFinite(scale) || scale <= 0){
      return null;
    }
    const normalized = numeric / scale;
    let mantissa = 1;
    if(normalized >= 5){
      mantissa = 5;
    }else if(normalized >= 2){
      mantissa = 2;
    }
    const rounded = mantissa * scale;
    return Number.isFinite(rounded) && rounded > 0 ? rounded : null;
  }

  function normalizeHistBinNumber(value){
    const numeric = Number(value);
    if(!Number.isFinite(numeric)){
      return numeric;
    }
    const normalized = Number(numeric.toPrecision(12));
    return Object.is(normalized, -0) ? 0 : normalized;
  }

  function computeHistAutoBinWidth(seriesEntries, options = {}){
    const safeEntries = Array.isArray(seriesEntries) ? seriesEntries : [];
    const lower = Number(options.min);
    const upper = Number(options.max);
    const hasLower = Number.isFinite(lower);
    const hasUpper = Number.isFinite(upper);
    const datasetWidths = [];
    const pooledValues = [];
    safeEntries.forEach(entry => {
      const rawValues = Array.isArray(entry?.values) ? entry.values : [];
      let localMin = Infinity;
      let localMax = -Infinity;
      let localCount = 0;
      rawValues.forEach(value => {
        const numeric = Number(value);
        if(!Number.isFinite(numeric)){
          return;
        }
        if(hasLower && numeric < lower){
          return;
        }
        if(hasUpper && numeric > upper){
          return;
        }
        pooledValues.push(numeric);
        localCount += 1;
        if(numeric < localMin){
          localMin = numeric;
        }
        if(numeric > localMax){
          localMax = numeric;
        }
      });
      if(localCount < 2){
        return;
      }
      const range = localMax - localMin;
      if(!(range > 0)){
        return;
      }
      const datasetBinCount = 1 + Math.log2(localCount);
      const width = range / datasetBinCount;
      if(Number.isFinite(width) && width > 0){
        datasetWidths.push(width);
      }
    });

    if(!datasetWidths.length){
      if(pooledValues.length < 2){
        return null;
      }
      let pooledMin = Infinity;
      let pooledMax = -Infinity;
      pooledValues.forEach(value => {
        if(value < pooledMin){
          pooledMin = value;
        }
        if(value > pooledMax){
          pooledMax = value;
        }
      });
      const pooledRange = pooledMax - pooledMin;
      if(!(pooledRange > 0)){
        return null;
      }
      const pooledBinCount = 1 + Math.log2(pooledValues.length);
      const pooledWidth = pooledRange / pooledBinCount;
      if(Number.isFinite(pooledWidth) && pooledWidth > 0){
        datasetWidths.push(pooledWidth);
      }
    }

    if(!datasetWidths.length){
      return null;
    }
    const averageWidth = datasetWidths.reduce((sum, width) => sum + width, 0) / datasetWidths.length;
    let width = roundDownToHistNice125(averageWidth);
    if(!(Number.isFinite(width) && width > 0)){
      return null;
    }
    const allInteger = pooledValues.length > 0 && pooledValues.every(isHistIntegerLike);
    if(allInteger){
      width = Math.floor(width);
      if(width <= 0){
        width = 1;
      }
    }
    return width;
  }

  function clampHistogramBinCount(value){
    const numeric = Number(value);
    if(!Number.isFinite(numeric)){
      return 1;
    }
    return Math.max(1, Math.min(2000, Math.round(numeric)));
  }

  function buildUniformEdgesFromCount(min, max, count){
    const binCount = clampHistogramBinCount(count);
    const span = max - min;
    const width = span > 0 ? span / binCount : 1;
    return Array.from({ length: binCount + 1 }, (_, index) => min + index * width);
  }

  function buildUniformEdgesFromWidth(min, max, width, settings){
    const safeWidth = Number(width);
    if(!Number.isFinite(safeWidth) || safeWidth <= 0){
      return null;
    }
    const coverageMin = Number(min);
    const coverageMax = Number(max);
    if(!Number.isFinite(coverageMin) || !Number.isFinite(coverageMax) || coverageMax < coverageMin){
      return null;
    }
    const safeSettings = sanitizeHistFrequencySettings(settings);
    const half = safeWidth / 2;
    let firstCenter = safeSettings.firstCenterAuto ? null : sanitizeOptionalFinite(safeSettings.firstCenter);
    let lastCenter = safeSettings.lastCenterAuto ? null : sanitizeOptionalFinite(safeSettings.lastCenter);
    if(firstCenter == null && lastCenter == null){
      // Uniform width bins are half-open [left,right). At an exact
      // boundary the observation belongs to the next bin, including at
      // either automatic endpoint.
      firstCenter = normalizeHistBinNumber(Math.floor((coverageMin + half) / safeWidth) * safeWidth);
      lastCenter = normalizeHistBinNumber(Math.floor((coverageMax + half) / safeWidth) * safeWidth);
    }else if(firstCenter != null && lastCenter == null){
      const needed = Math.max(0, Math.floor((coverageMax + half - firstCenter) / safeWidth));
      lastCenter = normalizeHistBinNumber(firstCenter + (needed * safeWidth));
    }else if(firstCenter == null && lastCenter != null){
      const needed = Math.max(0, Math.ceil((lastCenter - half - coverageMin) / safeWidth));
      firstCenter = normalizeHistBinNumber(lastCenter - (needed * safeWidth));
    }
    if(!Number.isFinite(firstCenter) || !Number.isFinite(lastCenter)){
      return null;
    }
    if(lastCenter < firstCenter){
      const swap = firstCenter;
      firstCenter = lastCenter;
      lastCenter = swap;
    }
    const stepCount = clampHistogramBinCount(Math.floor(((lastCenter - firstCenter) / safeWidth) + 1e-9) + 1);
    const centers = Array.from({ length: stepCount }, (_, index) => normalizeHistBinNumber(firstCenter + (index * safeWidth)));
    const startEdge = normalizeHistBinNumber(centers[0] - half);
    const edges = [startEdge];
    centers.forEach(center => edges.push(normalizeHistBinNumber(center + half)));
    return edges;
  }

  function buildExactFrequencyBins(valuesInRange, min, max){
    const centers = Array.from(new Set(
      (Array.isArray(valuesInRange) ? valuesInRange : [])
        .map(Number)
        .filter(Number.isFinite)
    )).sort((a, b) => a - b);
    if(!centers.length){
      return null;
    }
    if(centers.length === 1){
      const center = centers[0];
      const span = Math.max(Math.abs(max - min), Math.abs(center) * 0.1, 1);
      const half = span / 2;
      return {centers,edges:[center - half, center + half]};
    }
    const edges = new Array(centers.length + 1);
    edges[0] = centers[0] - ((centers[1] - centers[0]) / 2);
    for(let index = 1; index < centers.length; index += 1){
      edges[index] = (centers[index - 1] + centers[index]) / 2;
    }
    const lastIndex = centers.length - 1;
    edges[lastIndex + 1] = centers[lastIndex] + ((centers[lastIndex] - centers[lastIndex - 1]) / 2);
    return {centers,edges};
  }

  function resolveHistogramBinIndex(value, edges, includeUpper = true){
    if(!Array.isArray(edges) || edges.length < 2){
      return -1;
    }
    const min = edges[0];
    const max = edges[edges.length - 1];
    if(!Number.isFinite(value) || value < min || value > max){
      return -1;
    }
    if(value === max){
      return includeUpper ? edges.length - 2 : -1;
    }
    let low = 0;
    let high = edges.length - 2;
    while(low <= high){
      const mid = (low + high) >> 1;
      const left = edges[mid];
      const right = edges[mid + 1];
      if(value >= left && value < right){
        return mid;
      }
      if(value < left){
        high = mid - 1;
      }else{
        low = mid + 1;
      }
    }
    return -1;
  }

  // Both ordinary rendering and independent replay consume the same
  // included observation matrix. Cooperative execution changes scheduling,
  // never parsing, series identity or numerical input.
  function* collectHistSeriesSteps(matrix){
    if(!Array.isArray(matrix) || !matrix.length) return [];
    let columnCount = 0;
    for(let rowIndex = 0; rowIndex < matrix.length; rowIndex += 1){
      const row = matrix[rowIndex];
      if(Array.isArray(row) && row.length > columnCount) columnCount = row.length;
      if(rowIndex > 0 && rowIndex % 1024 === 0) yield;
    }
    const labelCounts = new Map();
    const series = [];
    for(let colIndex = 0; colIndex < columnCount; colIndex += 1){
      const headerRaw = Array.isArray(matrix[0]) ? matrix[0][colIndex] : '';
      const headerText = headerRaw == null ? '' : String(headerRaw).trim();
      const baseLabel = headerText || `Column ${colIndex + 1}`;
      const values = [];
      for(let rowIndex = 1; rowIndex < matrix.length; rowIndex += 1){
        const row = Array.isArray(matrix[rowIndex]) ? matrix[rowIndex] : [];
        const numeric = Shared.dataTransforms.toFiniteNumber(row[colIndex]);
        if(Number.isFinite(numeric)) values.push(numeric);
        if(rowIndex % 1024 === 0) yield;
      }
      if(!values.length) continue;
      const seenCount = labelCounts.get(baseLabel) || 0;
      labelCounts.set(baseLabel, seenCount + 1);
      series.push({
        key: `col-${colIndex}`,
        label: seenCount > 0 ? `${baseLabel} (${seenCount + 1})` : baseLabel,
        baseLabel,
        colIndex,
        values
      });
    }
    return series;
  }

  function collectHistSeries(matrix){
    const steps = collectHistSeriesSteps(matrix);
    let step = steps.next();
    while(!step.done) step = steps.next();
    return step.value;
  }

  async function collectHistSeriesCooperatively(matrix, checkpoint){
    if(typeof checkpoint !== 'function') return collectHistSeries(matrix);
    const steps = collectHistSeriesSteps(matrix);
    let step = steps.next();
    while(!step.done){
      if(!(await checkpoint())) return null;
      step = steps.next();
    }
    return step.value;
  }

  function getHistObservationExtent(seriesEntries){
    let min = Infinity, max = -Infinity, count = 0;
    for(const entry of seriesEntries){
      for(const value of entry.values){
        if(!Number.isFinite(value)) continue;
        count += 1;
        if(value < min) min = value;
        if(value > max) max = value;
      }
    }
    return {min,max,count};
  }

  function buildHistFrequencyModel(seriesEntries, options = {}){
    const settings = sanitizeHistFrequencySettings(options.settings);
    const safeEntries = Array.isArray(seriesEntries) ? seriesEntries : [];
    const lower = Number(options.min);
    const upper = Number(options.max);
    if(!Number.isFinite(lower) || !Number.isFinite(upper) || !(upper > lower) || !safeEntries.length){
      return null;
    }
    const allValuesInRange = [];
    let dataMin = Infinity, dataMax = -Infinity;
    safeEntries.forEach(entry => {
      const values = Array.isArray(entry?.values) ? entry.values : [];
      values.forEach(value => {
        const num = Number(value);
        if(Number.isFinite(num) && num >= lower && num <= upper){
          allValuesInRange.push(num);
          if(num < dataMin) dataMin = num;
          if(num > dataMax) dataMax = num;
        }
      });
    });
    if(!allValuesInRange.length){
      return null;
    }
    const binRangeMin = dataMax > dataMin ? dataMin : lower;
    const binRangeMax = dataMax > dataMin ? dataMax : upper;
    const requestedCount = clampHistogramBinCount(options.countInputValue);
    let edges = null, exactCenters = null, uniformWidthBins = false;
    if(settings.binningMode === HIST_BINNING_MODE.exact){
      const exact=buildExactFrequencyBins(allValuesInRange, binRangeMin, binRangeMax);
      edges=exact?.edges;
      exactCenters=exact?.centers;
    }else if(settings.binningMode === HIST_BINNING_MODE.width){
      const manualWidth = sanitizePositiveFinite(settings.manualBinWidth);
      edges = buildUniformEdgesFromWidth(binRangeMin, binRangeMax, manualWidth, settings);
      uniformWidthBins = !!edges;
      if(!edges){
        edges = buildUniformEdgesFromCount(binRangeMin, binRangeMax, requestedCount);
      }
    }else if(settings.binningMode === HIST_BINNING_MODE.auto){
      const autoWidth = computeHistAutoBinWidth(safeEntries, { min: lower, max: upper });
      // Width selection and center selection are independent. Automatic
      // width uses the same ordinary center contract as manual width.
      edges = buildUniformEdgesFromWidth(binRangeMin, binRangeMax, autoWidth, settings);
      uniformWidthBins = !!edges;
      if(!edges){
        edges = buildUniformEdgesFromCount(binRangeMin, binRangeMax, requestedCount);
      }
    }else{
      edges = buildUniformEdgesFromCount(binRangeMin, binRangeMax, requestedCount);
    }
    if(!Array.isArray(edges) || edges.length < 2){
      return null;
    }
    const binCount = edges.length - 1;
    // Exact frequencies are keyed by distinct observed values. Midpoint
    // edges define their visual intervals, not a new numerical X coordinate.
    const centers = exactCenters || Array.from({ length: binCount }, (_, index) => (edges[index] + edges[index + 1]) / 2);
    const cumulative = settings.createMode === HIST_FREQUENCY_CREATE_MODE.cumulative;
    let yMax = 0;
    let minPositive = Infinity;
    const series = safeEntries.map(entry => {
      const raw = new Array(binCount).fill(0);
      const values = Array.isArray(entry?.values) ? entry.values : [];
      values.forEach(value => {
        const num = Number(value);
        if(!Number.isFinite(num) || num < lower || num > upper){
          return;
        }
        const idx = resolveHistogramBinIndex(num, edges, !uniformWidthBins);
        if(idx >= 0){
          raw[idx] += 1;
        }
      });
      const inRangeCount = raw.reduce((sum, count) => sum + count, 0);
      if(cumulative){
        for(let index = 1; index < raw.length; index += 1){
          raw[index] += raw[index - 1];
        }
      }
      const display = raw.map(value => convertHistCountToDisplay(value, Math.max(inRangeCount, 1), settings));
      display.forEach(value => {
        if(Number.isFinite(value)){
          if(value > yMax){
            yMax = value;
          }
          if(value > 0 && value < minPositive){
            minPositive = value;
          }
        }
      });
      return {
        key: entry.key,
        label: entry.label,
        colIndex: entry.colIndex,
        values: display,
        rawValues: raw,
        inRangeCount
      };
    });
    const averageBinWidth = binCount > 0
      ? edges.slice(1).reduce((sum, edge, index) => sum + Math.max(0, edge - edges[index]), 0) / binCount
      : 1;
    return {
      type: 'frequency',
      mode: settings.binningMode,
      settings,
      edges,
      centers,
      binCount,
      binWidth: averageBinWidth > 0 ? averageBinWidth : 1,
      metricLabel: getHistFrequencyMetricLabel(settings),
      series,
      yMax,
      minPositive: Number.isFinite(minPositive) ? minPositive : null
    };
  }


  function buildHistFrequencyTableViewData(model){
    if(!model || model.type !== 'frequency'){
      return null;
    }
    const series = Array.isArray(model.series) ? model.series : [];
    if(!series.length){
      return null;
    }
    const metricLabel = model.metricLabel || 'Value';
    if(model.mode === HIST_BINNING_MODE.exact){
      const header = ['Bin center'].concat(series.map(entry => `${entry.label || 'Series'} (${metricLabel})`));
      const rows = (model.centers || []).map((center, index) => [
        center,
        ...series.map(entry => entry.values?.[index] ?? '')
      ]);
      return [header, ...rows];
    }
    const header = ['Bin center'].concat(series.map(entry => `${entry.label || 'Series'} (${metricLabel})`));
    const centers = Array.isArray(model.centers) ? model.centers : [];
    const rows = centers.map((center, index) => [
      center,
      ...series.map(entry => entry.values?.[index] ?? '')
    ]);
    return [header, ...rows];
  }

  function buildHistFrequencyTableSummary(model, settings){
    const safe = sanitizeHistFrequencySettings(settings);
    return {
      transform: 'frequency-table',
      createMode: safe.createMode,
      tabulateMode: safe.tabulateMode,
      binningMode: safe.binningMode,
      bins: Number(model?.binCount) || 0,
      metricLabel: model?.metricLabel || 'Value'
    };
  }

  function buildHistFrequencyTransformSpec(settings){
    const safe = sanitizeHistFrequencySettings(settings);
    return {type:HIST_FREQUENCY_TABLE_TRANSFORM,runtimeOnly:true,
      createMode:safe.createMode,tabulateMode:safe.tabulateMode,binningMode:safe.binningMode};
  }

  function buildHistFrequencyTableViewTitle(settings){
    return sanitizeHistFrequencySettings(settings).createMode === HIST_FREQUENCY_CREATE_MODE.cumulative
      ? 'Cumulative frequency table' : 'Frequency table';
  }

  // Strict scientific recipe admission, distinct from permissive UI
  // sanitization. An automatic center's dormant manual preference is not
  // a calculation input. Preserve that preference in ordinary owner state.
  function effectiveFrequencyRecipe(settings){
    const defaults = createDefaultHistFrequencySettings();
    if(!settings || Object.keys(settings).length !== Object.keys(defaults).length
      || !Object.keys(defaults).every(key => Object.hasOwn(settings,key))
      || !Object.values(HIST_FREQUENCY_CREATE_MODE).includes(settings.createMode)
      || !Object.values(HIST_FREQUENCY_TABULATE_MODE).includes(settings.tabulateMode)
      || ![HIST_BINNING_MODE.auto,HIST_BINNING_MODE.width,HIST_BINNING_MODE.exact].includes(settings.binningMode)
      || (settings.manualBinWidth!==null&&!(Number.isFinite(settings.manualBinWidth)&&settings.manualBinWidth>0))
      || (settings.binningMode===HIST_BINNING_MODE.width&&settings.manualBinWidth===null)
      || typeof settings.firstCenterAuto !== 'boolean' || typeof settings.lastCenterAuto !== 'boolean'
      || (settings.firstCenterAuto ? settings.firstCenter !== null && !Number.isFinite(settings.firstCenter) : !Number.isFinite(settings.firstCenter))
      || (settings.lastCenterAuto ? settings.lastCenter !== null && !Number.isFinite(settings.lastCenter) : !Number.isFinite(settings.lastCenter))
      || (!settings.firstCenterAuto && !settings.lastCenterAuto && settings.lastCenter < settings.firstCenter)
      || ((settings.createMode === HIST_FREQUENCY_CREATE_MODE.cumulative || settings.binningMode===HIST_BINNING_MODE.exact)
        && (!settings.firstCenterAuto || !settings.lastCenterAuto))
      || (settings.binningMode!==HIST_BINNING_MODE.auto
        &&(settings.createMode!==HIST_FREQUENCY_CREATE_MODE.frequency||settings.tabulateMode!==HIST_FREQUENCY_TABULATE_MODE.count))) return null;
    return {...settings,manualBinWidth:settings.binningMode===HIST_BINNING_MODE.width?settings.manualBinWidth:null,
      firstCenter:settings.firstCenterAuto?null:settings.firstCenter,
      lastCenter:settings.lastCenterAuto?null:settings.lastCenter};
  }

  // Independently replay the ordinary qualified frequency profiles.
  // The axis must contain the complete observation domain; explicit bin
  // centers, unlike an axis clip, may intentionally omit observations.
  // This is a local result proof, not a native parameter-write grant.
  function buildFullDomainFrequencyView(matrix, config){
    const settings = effectiveFrequencyRecipe(config?.frequency);
    if(config?.plotMode !== 'histogram' || !settings
      || !Array.isArray(matrix) || matrix.some(row => !Array.isArray(row)
        || row.some(cell => typeof cell === 'string' && cell.trimStart().startsWith('=')))) return null;
    const series = collectHistSeries(matrix);
    if(series.length !== 1 || series[0].colIndex !== 0) return null;
    const {min,max,count} = getHistObservationExtent(series);
    const limits = config.axisLimits;
    if(!limits || !(max > min)
      || (limits.xMin != null && (!Number.isFinite(limits.xMin) || limits.xMin > min))
      || (limits.xMax != null && (!Number.isFinite(limits.xMax) || limits.xMax < max))) return null;
    if(settings.binningMode!==HIST_BINNING_MODE.exact){
      const width=settings.manualBinWidth??computeHistAutoBinWidth(series,{min,max});
      if(!describeFrequencyLattice({min,max},width)) return null;
    }
    const model = buildHistFrequencyModel(series,{min,max,settings,countInputValue:config.bins});
    if(!model || model.mode !== settings.binningMode
      || (settings.firstCenterAuto && settings.lastCenterAuto && model.series[0].inRangeCount !== count)) return null;
    return {data:buildHistFrequencyTableViewData(model),summary:buildHistFrequencyTableSummary(model,settings),
      transformSpec:buildHistFrequencyTransformSpec(settings)};
  }

  function sameScalarRecord(a,b){
    return !!a && !!b && Object.keys(a).length === Object.keys(b).length
      && Object.entries(a).every(([key,value]) => Object.hasOwn(b,key) && b[key] === value);
  }

  // Native automatic-bin metadata is not reliably refreshed on a
  // source-range change, even when Prism recomputes the result tables.
  // Source-only transactions therefore require an unchanged numerical
  // domain and integer-width policy until a parameter-cache inverse exists.
  function describeFrequencyLattice(extent,width){
    if(!extent||!(extent.max>extent.min)||!(Number.isFinite(width)&&width>0)) return null;
    const edges=buildUniformEdgesFromWidth(extent.min,extent.max,width,createDefaultHistFrequencySettings());
    if(!edges||edges.length<2||edges[0]>extent.min||edges.at(-1)<=extent.max) return null;
    return {width,firstCenter:normalizeHistBinNumber((edges[0]+edges[1])/2),
      lastCenter:normalizeHistBinNumber((edges.at(-2)+edges.at(-1))/2)};
  }

  function describeAutoFrequencyDomain(matrix){
    const series = collectHistSeries(matrix);
    if(series.length !== 1 || series[0].colIndex !== 0) return null;
    const extent = getHistObservationExtent(series);
    const lattice=describeFrequencyLattice(extent,computeHistAutoBinWidth(series,extent));
    return lattice?{...extent,...lattice,integer:series[0].values.every(isHistIntegerLike)}:null;
  }

  function matchesAutoFrequencyDomain(domain,nativeDomain){
    return !!domain&&!!nativeDomain&&['width','firstCenter','lastCenter'].every(key=>
      Number.isFinite(domain[key])&&domain[key]===nativeDomain[key]);
  }

  function preservesAutoFrequencyDomain(before, after, nativeDomain = null){
    const origin=describeAutoFrequencyDomain(before);
    return sameScalarRecord(origin,describeAutoFrequencyDomain(after))
      && (nativeDomain===null||matchesAutoFrequencyDomain(origin,nativeDomain));
  }

  // An unchanged automatic domain is necessary even for custom/exact
  // recipes: native parameters retain the inactive automatic width.
  function preservesFrequencySourceDomain(before,after,plan,{observationCountDelta=0}={}){
    const origin=describeAutoFrequencyDomain(before),target=describeAutoFrequencyDomain(after);
    if(!origin||!target||origin.width!==plan?.nativeAutoWidth) return false;
    // Qualified count-changing effects retain the complete automatic
    // lattice and ordinary count recipe, regardless of physical encoding.
    if(![-1,0,1].includes(observationCountDelta)) return false;
    if(observationCountDelta!==0){
      if(!sameScalarRecord(plan.frequencySettings,createDefaultHistFrequencySettings())
        ||target.count!==origin.count+observationCountDelta
        ||!sameScalarRecord({...origin,count:target.count},target)) return false;
    }else if(!sameScalarRecord(origin,target)) return false;
    const lattice=describeFrequencyLattice(origin,plan.frequencySettings.manualBinWidth??origin.width);
    return matchesAutoFrequencyDomain(lattice,plan.nativeLattice);
  }

  // Independent saved-owner verification, not a component/DOM capture.
  // Validate both saved Raw representations through the ordinary exclusions
  // and frequency engines before trusting the generated table and summary.
  function verifySavedRawFrequencyViews(payload, tableUiState){
    const views = payload?.dataViews?.views;
    if(payload?.type !== 'hist' || !Array.isArray(views)
      || (payload.activeDataViewId != null && payload.activeDataViewId !== 'raw')
      || (payload.dataViews.activeViewId != null && payload.dataViews.activeViewId !== 'raw')
      || Object.keys(payload.filters?.columns || {}).length
      || (tableUiState?.sort != null && (!Array.isArray(tableUiState.sort) || tableUiState.sort.length))
      || !Shared.hot?.applyExclusionsToMatrix || !Shared.dataViewPersistence?.verifyComputedViewOutput) return [];
    const raw = views.filter(view => view?.kind === 'raw' && view.id === 'raw');
    const outputs = views.filter(view => view?.computationKey === 'hist:frequency-table');
    if(raw.length !== 1 || raw[0].readOnly === true || outputs.length !== 1
      || !Array.isArray(raw[0].data) || !Array.isArray(payload.data)
      || Object.keys(raw[0].filters?.columns || {}).length) return [];
    const validMatrix = matrix => matrix.every(row => Array.isArray(row)
      && row.every(cell => typeof cell !== 'string' || !cell.trimStart().startsWith('=')));
    if(!validMatrix(raw[0].data) || !validMatrix(payload.data)) return [];
    const included = Shared.hot.applyExclusionsToMatrix(payload.data,payload.exclusions);
    const rawIncluded = Shared.hot.applyExclusionsToMatrix(raw[0].data,raw[0].exclusions);
    if(JSON.stringify(collectHistSeries(included)) !== JSON.stringify(collectHistSeries(rawIncluded))) return [];
    const expected = buildFullDomainFrequencyView(included,payload.config);
    const view = outputs[0];
    if(!expected || !sameScalarRecord(expected.transformSpec,view.transformSpec)
      || !sameScalarRecord(expected.summary,view.summary)
      || !Shared.dataViewPersistence.verifyComputedViewOutput(views,view,{
        computationKey:'hist:frequency-table',transformType:HIST_FREQUENCY_TABLE_TRANSFORM,data:expected.data
      })) return [];
    return [view.id];
  }

  const api = Object.freeze({
    HIST_FREQUENCY_TABLE_TRANSFORM,
    HIST_FREQUENCY_CREATE_MODE,
    HIST_FREQUENCY_TABULATE_MODE,
    HIST_BINNING_MODE,
    sanitizeHistFrequencyCreateMode,
    sanitizeHistFrequencyTabulateMode,
    sanitizeHistBinningMode,
    sanitizeOptionalFinite,
    sanitizePositiveFinite,
    createDefaultHistFrequencySettings,
    sanitizeHistFrequencySettings,
    getHistFrequencyMetricLabel,
    convertHistCountToDisplay,
    computeHistAutoBinWidth,
    collectHistSeries,
    collectHistSeriesCooperatively,
    getHistObservationExtent,
    buildHistFrequencyModel,
    buildHistFrequencyTableViewData,
    buildHistFrequencyTableSummary,
    buildHistFrequencyTransformSpec,
    buildHistFrequencyTableViewTitle,
    effectiveFrequencyRecipe,
    buildFullDomainFrequencyView,
    describeFrequencyLattice,
    describeAutoFrequencyDomain,
    matchesAutoFrequencyDomain,
    preservesAutoFrequencyDomain,
    preservesFrequencySourceDomain,
    verifySavedRawFrequencyViews
  });
  Shared.histFrequencyModel = api;
  if(typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
