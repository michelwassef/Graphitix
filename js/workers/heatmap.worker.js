/* Heatmap clustering worker */
(function(){
  'use strict';

  const ctx = typeof self !== 'undefined' ? self : this;
  const Shared = ctx.Shared = ctx.Shared || {};
  if(!Shared.numericMoments){
    if(typeof require === 'function') Shared.numericMoments = require('../shared/numericMoments.js');
    else ctx.importScripts('../shared/numericMoments.js');
  }
  const momentsApi = Shared.numericMoments;

  if(!Shared.heatmapClustering){
    if(typeof require==='function') Shared.heatmapClustering=require('../shared/heatmapClustering.js');
    else ctx.importScripts('../shared/heatmapClustering.js');
  }
  const {hierarchicalCluster}=Shared.heatmapClustering;

  if(!Shared.dataTransforms){
    if(typeof require==='function') require('../shared/dataTransforms.js');
    else ctx.importScripts('../shared/dataTransforms.js');
  }
  if(!Shared.heatmapInputModel){
    if(typeof require==='function') Shared.heatmapInputModel=require('../shared/heatmapInputModel.js');
    else ctx.importScripts('../shared/heatmapInputModel.js');
  }

  function normalizeMode(value){
    const mode = String(value || '').trim().toLowerCase();
    return mode === 'mean' || mode === 'median' ? mode : null;
  }

  function transformRows(parsed, settings){
    const filters = settings?.filters || {};
    const adjust = settings?.adjust || {};
    const logTransform = !!adjust.logTransform;
    const logPlusOne = !!adjust.logPlusOne;
    const presentThreshold = Number(filters.presentThreshold);
    const sdThreshold = Number(filters.sdThreshold);
    const absValue = Number(filters.absValue);
    const absCount = Number(filters.absCount);
    const rangeThreshold = Number(filters.rangeThreshold);
    const matrix = [];
    const rowLabels = [];
    let filteredRows = 0;
    let logApplied = 0;

    for(let rowIndex = 0; rowIndex < parsed.matrix.length; rowIndex += 1){
      const source = parsed.matrix[rowIndex];
      const row = new Array(source.length);
      let count = 0;
      let min = Infinity;
      let max = -Infinity;
      let absoluteMatches = 0;
      for(let column = 0; column < source.length; column += 1){
        let value = source[column];
        if(Number.isFinite(value) && logTransform){
          value = logPlusOne && value >= 0
            ? Math.log2(value + 1)
            : (!logPlusOne && value > 0 ? Math.log2(value) : NaN);
          if(Number.isFinite(value)){ logApplied += 1; }
        }
        row[column] = value;
        if(!Number.isFinite(value)){ continue; }
        count += 1;
        if(value < min){ min = value; }
        if(value > max){ max = value; }
        if(Number.isFinite(absValue) && Math.abs(value) >= absValue){ absoluteMatches += 1; }
      }
      const percentPresent = source.length ? (count / source.length) * 100 : 0;
      const standardDeviation=filters.sdEnabled?momentsApi.standardDeviation(row.length,i=>row[i]):NaN;
      const passes = (!filters.presentEnabled || !Number.isFinite(presentThreshold) || percentPresent >= presentThreshold)
        && (!filters.sdEnabled || !Number.isFinite(sdThreshold) || (Number.isFinite(standardDeviation) && standardDeviation >= sdThreshold))
        && (!filters.absEnabled || !Number.isFinite(absValue) || !Number.isFinite(absCount) || absoluteMatches >= absCount)
        && (!filters.rangeEnabled || !Number.isFinite(rangeThreshold) || (count > 0 && max - min >= rangeThreshold));
      if(!passes){
        filteredRows += 1;
        continue;
      }
      matrix.push(row);
      rowLabels.push(parsed.rowLabels[rowIndex]);
    }
    return { matrix, rowLabels, filteredRows, logApplied };
  }

  function adjustMatrix(matrix, adjust){
    const rowMode = normalizeMode(adjust?.centerRowsMode ?? adjust?.centerRows);
    const columnMode = normalizeMode(adjust?.centerColumnsMode ?? adjust?.centerColumns);
    const rowCount = matrix.length;
    const columnCount = matrix[0]?.length || 0;
    function adjustVector(length, read, write, mode, normalize){
      if(mode) momentsApi.centerVector(length, read, write, mode);
      if(normalize) momentsApi.normalize(length, read, write);
    }
    for(const row of matrix){
      adjustVector(columnCount, i => row[i], (i, value) => { row[i] = value; },
        rowMode, !!adjust?.normalizeRows);
    }
    for(let column = 0; column < columnCount; column++){
      adjustVector(rowCount, i => matrix[i][column], (i, value) => { matrix[i][column] = value; },
        columnMode, !!adjust?.normalizeColumns);
    }
  }

  function materializeDataTransform(payload){
    const parsed=Shared.heatmapInputModel.parse(payload?.data,payload?.inputRoles);
    if(!parsed) return {ok:false,reason:'no-data'};
    const initialColumns=parsed.columnLabels.length+parsed.removedEmptyColumns;
    const prune=(matrix,labels,meta)=>Shared.heatmapInputModel.pruneColumns(matrix,labels,meta,parsed.preserveEmptyAxes);
    const transformed = transformRows(parsed, payload?.settings || {});
    if(!transformed.matrix.length){ return { ok: false, reason: 'filtered-out' }; }
    let pruned = prune(transformed.matrix,parsed.columnLabels,parsed.columnMeta);
    if(!pruned.matrix.length || !pruned.columnLabels.length){
      return { ok: false, reason: 'adjustment-empty' };
    }
    adjustMatrix(pruned.matrix, payload?.settings?.adjust || {});
    pruned = prune(pruned.matrix,pruned.columnLabels,pruned.columnMeta);
    if(!pruned.columnLabels.length){ return { ok: false, reason: 'adjustment-empty' }; }
    let finiteCount = 0;
    for(let rowIndex = 0; rowIndex < pruned.matrix.length; rowIndex += 1){
      for(let column = 0; column < pruned.matrix[rowIndex].length; column += 1){
        if(Number.isFinite(pruned.matrix[rowIndex][column])){ finiteCount += 1; }
      }
    }
    const data = [[parsed.rowHeaderLabel, ...pruned.columnLabels]];
    for(let rowIndex = 0; rowIndex < pruned.matrix.length; rowIndex += 1){
      data.push([
        transformed.rowLabels[rowIndex],
        ...pruned.matrix[rowIndex].map(value => Number.isFinite(value) ? value : '')
      ]);
    }
    return {
      ok: true,
      data,
      summary: {
        rows: pruned.matrix.length,
        cols: pruned.columnLabels.length,
        finiteCount,
        rowsFiltered: transformed.filteredRows,
        columnsRemoved: initialColumns - pruned.columnLabels.length,
        skippedRows: parsed.skippedRows,
        logApplied: transformed.logApplied
      }
    };
  }

  function handleMessage(event){
    const data = event?.data || {};
    const id = data.id;
    const action = data.action;
    try{
      if(action === 'hierarchicalCluster'){
        const payload = data.payload || {};
        const items = Array.isArray(payload.items) ? payload.items : [];
        const metric = payload.metric || 'pearson';
        const linkage = payload.linkage || 'average';
        const result = hierarchicalCluster(items, metric, linkage);
        ctx.postMessage({ id, ok: true, result });
        return;
      }
      if(action === 'materializeDataTransform'){
        const result = materializeDataTransform(data.payload || {});
        ctx.postMessage({ id, ok: true, result });
        return;
      }
      ctx.postMessage({ id, ok: false, error: 'Unknown action' });
    }catch(err){
      ctx.postMessage({ id, ok: false, error: err?.message || String(err) });
    }
  }

  ctx.onmessage = handleMessage;
})();
