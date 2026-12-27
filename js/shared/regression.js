(function(global){
  'use strict';
  const Shared = global.Shared = global.Shared || {};
  if(!Shared.numericMoments){
    if(typeof require === 'function') Shared.numericMoments = require('./numericMoments.js');
    else if(typeof global.importScripts === 'function') global.importScripts('../shared/numericMoments.js');
  }
  if(!Shared.stats?.gaussianRegressionCriteria){
    if(typeof require==='function') require('./stats.js');
    else if(typeof global.importScripts==='function') global.importScripts('../shared/stats.js');
  }
  const regressionTools = Shared.regressionTools = Shared.regressionTools || {};

  regressionTools.resolveXYSourceRow = function(analysis, row){
    const physical = analysis?.toPhysicalRow?.(row);
    return Number.isInteger(physical) && physical >= 0 ? physical : row;
  };

  regressionTools.readXYObservationRow = function(analysis, layout, columns, series, row, options={}){
    const values = analysis.data?.[row] || [];
    const label = values[layout.labelCol] ? String(values[layout.labelCol]).trim() : '';
    const sourceRow = regressionTools.resolveXYSourceRow(analysis, row);
    const missing = value => value == null || value === '';
    const sourceExcluded=col=>analysis.isSourceCellExcluded?.(row,col)===true;
    if(options.includeUnknowns&&typeof analysis.isSourceCellExcluded!=='function'){
      throw new Error('Prediction requires explicit physical source exclusions.');
    }
    const read=indices=>Shared.summaryData.readRawXYCoordinate(values,indices,sourceExcluded);
    const physical=cols=>cols.map(col=>analysis.toPhysicalColumn?.(col)??col);
    const source = (datasetIndex, sourceColumns, xColumns) => Shared.summaryData.bindXYSourceRecord(
      analysis.sourceEvidence, columns.sourceDatasets?.[datasetIndex], sourceRow, sourceColumns, xColumns);
    const committed=indices=>analysis.sourceEvidence
      ? indices.filter(col=>Number.isSafeInteger(analysis.sourceEvidence.columnIds[analysis.toPhysicalColumn?.(col)??col]))
      : indices;
    const unknowns=(x,y,datasetIndex,slotColumns)=>Shared.summaryData.rawXYUnknownTargets(x,y,{
      ...options,sourceRow,datasetIndex,sourceColumns:cols=>physical(cols.length?cols:slotColumns)
    }).map(target => ({...target,...source(datasetIndex,target.sourceColumns,physical(x.entries.map(entry=>entry.col)))}));
    if(!layout.grouped){
      const xRecord=read([layout.xCol]),yRecord=read([layout.yCol]);
      const x=xRecord.entries[0]?.value,y=yRecord.entries[0]?.value;
      const reason = missing(values[layout.xCol]) ? 'scatter:missingX'
        : !Number.isFinite(x) ? 'scatter:nonNumericX'
        : missing(values[layout.yCol]) ? 'scatter:missingY'
        : !Number.isFinite(y) ? 'scatter:nonNumericY' : null;
      return { reason, observations: reason ? [] : [{
        x, y, label, pointName: label, plotObjectId: series.plotObjectIdAt(0),
        sourceRow, sourceColumn: analysis.toPhysicalColumn?.(layout.yCol) ?? layout.yCol,
        ...source(0,physical([layout.yCol]),physical([layout.xCol]))
      }], ...(options.includeUnknowns?{predictionTargets:unknowns(xRecord,yRecord,0,[layout.yCol])}:{}) };
    }
    const xRecord=read(columns.x);
    const xReplicates = xRecord.entries.map(entry=>entry.value);
    if(!options.includeUnknowns&&!xReplicates.length) return {reason:'scatter-grouped:missingXReplicates',observations:[]};
    const x = xReplicates.reduce((sum, value) => sum + value, 0) / xReplicates.length;
    const observations = [], predictionTargets=[];
    if(options.includeUnknowns){
      // Analysis-inactive columns include empty columns. They are not
      // excluded source roles. Inspect all committed physical roles for
      // unknowns, even in a dataset with no included standards.
      const predictionX=read(committed(layout.xCols||columns.x));
      for(const group of layout.groups||columns.groups){
        const full=group.endCol==null?group.columns
          :Array.from({length:group.endCol-group.startCol+1},(_,i)=>group.startCol+i);
        const roles=committed(full);
        if(roles.length) predictionTargets.push(...unknowns(predictionX,read(roles),group.index,roles));
      }
    }
    for(const group of columns.groups){
      const yRecord=read(group.columns);
      const entries=yRecord.entries;
      if(!xReplicates.length||!entries.length) continue;
      const groupLabel = (group.label && String(group.label).trim()) || `Series ${group.index + 1}`;
      observations.push({
        seriesId: `group:${group.index}`, datasetIndex: group.index,
        plotObjectId: series.plotObjectIdAt(group.index), nativeDatasetId: series.nativeDatasetIdAt(group.index),
        label: groupLabel, series: groupLabel, pointName: label || groupLabel,
        x, sourceRow, xReplicates: xReplicates.slice(),
        replicates: entries.map(entry => entry.value),
        replicateIndices: entries.map(entry => entry.col - group.startCol),
        sourceColumns: physical(entries.map(entry=>entry.col)),
        ...source(group.index,physical(entries.map(entry=>entry.col)),physical(xRecord.entries.map(entry=>entry.col)))
      });
    }
    const reason=!xReplicates.length?'scatter-grouped:missingXReplicates':observations.length?null:'scatter-grouped:noReplicates';
    return { reason, observations, ...(options.includeUnknowns?{predictionTargets}:{}) };
  };

  // Exact ordered observation identity, shared by the XY result consumers.
  // No rounding, aggregation, delimiter concatenation or presentation fields.
  // Retain the existing raw tuple so valid Scatter v3 archives remain readable.
  // A row carries original coordinates and its actual replicate slots. The
  // analysis unit is independent of the graph's marker and axis presentation.
  regressionTools.projectXYObservationRows = function(rows, unit){
    if(unit !== 'mean' && unit !== 'individual') throw new RangeError('Unsupported XY observation unit');
    const finite = value => value == null || typeof value === 'boolean'
      || (typeof value === 'string' && !value.trim()) ? NaN : Number(value);
    return (rows || []).flatMap((row, index) => {
      if(!row) return [];
      const x = finite(row.x);
      if(!Number.isFinite(x)) return [];
      const sourceRow = row.sourceRow ?? row.rowIndex ?? index + 1;
      if(!Array.isArray(row.replicates)){
        const y = finite(row.y);
        return Number.isFinite(y) ? [{ ...row, x, y, sourceRow }] : [];
      }
      const slots = row.replicates.flatMap((value, i) => {
        const y = finite(value);
        return Number.isFinite(y) ? [{ y, replicateIndex: row.replicateIndices?.[i] ?? i,
          sourceColumn: row.sourceColumns?.[i] ?? null,
          ...(row.sourceBinding ? {sourceBinding:{...row.sourceBinding,columnIds:[row.sourceBinding.columnIds[i]]}} : {})
        }] : [];
      });
      if(!slots.length) return [];
      if(unit === 'mean'){
        return [{ ...row, x, sourceRow, y: slots.reduce((sum, slot) => sum + slot.y, 0) / slots.length,
          replicates: slots.map(slot => slot.y), replicateIndices: slots.map(slot => slot.replicateIndex),
          sourceColumns: slots.map(slot => slot.sourceColumn),
          ...(row.sourceBinding ? {sourceBinding:{...row.sourceBinding,
            columnIds:slots.map(slot=>slot.sourceBinding.columnIds[0])}} : {}) }];
      }
      const { replicates, replicateIndices, sourceColumns, ...metadata } = row;
      return slots.map(slot => ({ ...metadata, x, sourceRow, ...slot }));
    });
  };

  regressionTools.xyObservationIdentity = function xyObservationIdentity(point){
    if(!point) return null;
    const key = [point.x, point.y, point.sourceRow ?? null, point.sourceColumn ?? null,
      point.replicateIndex ?? null, point.xReplicates ?? null];
    if(Array.isArray(point.replicates)) key.push([point.replicates, point.replicateIndices ?? null, point.sourceColumns ?? null]);
    if(point.moments){
      key.push('entered-summary-moments-v1', point.moments.n, point.moments.mean,
        point.moments.M2, point.sourceRowId ?? null);
    }
    return key;
  };

  // One label per R² definition, so no consumer can present McFadden's
  // likelihood-based pseudo-R² as variance explained.
  regressionTools.r2Label = function r2Label(metrics, options = {}){
    const kind = typeof metrics?.r2Kind === 'string' ? metrics.r2Kind : null;
    if(kind === 'mcfadden'){
      return options.short === true ? 'pseudo-R²' : 'McFadden pseudo-R²';
    }
    if(kind === 'uncentered'){
      return options.short === true ? 'uncentered R²' : 'Uncentered R²';
    }
    if(kind === 'pseudo'){
      return options.short === true ? 'pseudo-R²' : 'Pseudo-R²';
    }
    return 'R²';
  };
  const jStatLib = global.jStat;
  const debugNs = 'shared-regression';
  const regressionDebugEnabled = () => (typeof Shared.isDebugEnabled === 'function' ? !!Shared.isDebugEnabled() : true);
  const regressionDebug = (...args) => {
    if(!regressionDebugEnabled()){
      return;
    }
    console.debug('Debug:', debugNs, ...args);
  };

  const toNumericPValue = value => {
    if(typeof Shared.pValueFormatter?.toNumericValue === 'function'){
      return Shared.pValueFormatter.toNumericValue(value);
    }
    if(value === null || value === undefined || typeof value === 'boolean' || typeof value === 'symbol'){
      return NaN;
    }
    if(typeof value !== 'number' && typeof value !== 'string' && !(value instanceof Number)){
      return NaN;
    }
    if(typeof value === 'string' && value.trim() === ''){
      return NaN;
    }
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : NaN;
  };

  const ensurePValue = value => {
    const numeric = toNumericPValue(value);
    return Number.isFinite(numeric) && numeric >= 0 && numeric <= 1 ? numeric : NaN;
  };

  const toTailNumber = value => (
    value === Number.POSITIVE_INFINITY || value === Number.NEGATIVE_INFINITY
      ? value
      : toNumericPValue(value)
  );

  const ensureFiniteNumber = (value) => (Number.isFinite(value) ? value : NaN);
  regressionTools.ensureFiniteNumber = ensureFiniteNumber;
  const POLYNOMIAL_POWER_LABELS = Object.freeze({ 1: 'x', 2: 'x²', 3: 'x³' });
  const EQUATION_SUPERSCRIPT_DIGITS = Object.freeze({ '0':'⁰','1':'¹','2':'²','3':'³','4':'⁴','5':'⁵','6':'⁶','7':'⁷','8':'⁸','9':'⁹' });
  const formatEquationNumber = value => Number(value).toFixed(4).replace(/^-0\.0000$/, '0.0000');
  const formatPolynomialPowerLabel = power => {
    if(POLYNOMIAL_POWER_LABELS[power]){ return POLYNOMIAL_POWER_LABELS[power]; }
    const exponent = String(Math.max(0, Math.round(Number(power) || 0))).split('').map(char => EQUATION_SUPERSCRIPT_DIGITS[char] || char).join('');
    return `x${exponent}`;
  };
  const formatSignedEquationTerm = (coefficient, factor = '') => {
    const numeric = Number(coefficient);
    const magnitude = formatEquationNumber(Math.abs(numeric));
    return `${numeric < 0 ? '−' : '+'} ${magnitude}${factor}`;
  };
  const formatLinearEquation = (intercept, slope, response = 'y', predictor = 'x') => (
    `${response} = ${formatEquationNumber(intercept)} ${formatSignedEquationTerm(slope, predictor)}`
  );
  const formatPolynomialEquation = coefficients => {
    const values = Array.isArray(coefficients) ? coefficients : [];
    if(!values.length){ return ''; }
    let equation = `y = ${formatEquationNumber(values[0])}`;
    for(let power = 1; power < values.length; power += 1){
      equation += ` ${formatSignedEquationTerm(values[power], formatPolynomialPowerLabel(power))}`;
    }
    return equation;
  };



  const hasFiniteVector = (vector) => (
    Array.isArray(vector) && vector.length > 0 && vector.every(value => Number.isFinite(value))
  );

  const hasFiniteMatrix = (matrix) => (
    Array.isArray(matrix)
    && matrix.length > 0
    && matrix.every(row => Array.isArray(row) && row.length > 0 && row.every(value => Number.isFinite(value)))
  );


  const resolvePValue = (value) => {
    const resolver = Shared.stats?.finiteProbabilityOrFallback;
    if(typeof resolver === 'function'){
      return resolver(value, NaN);
    }
    const num = toNumericPValue(value);
    return Number.isFinite(num) && num >= 0 && num <= 1 ? num : NaN;
  };

  const chiSquareUpperTailPValue = (statistic, df) => {
    const helper = Shared.stats?.chiSquareUpperTail;
    if(typeof helper === 'function'){
      return resolvePValue(helper(statistic, df));
    }
    const value = toTailNumber(statistic);
    const degrees = toTailNumber(df);
    if(value === Number.POSITIVE_INFINITY){
      return 0;
    }
    return jStatLib?.chisquare && typeof jStatLib.chisquare.cdf === 'function'
      && Number.isFinite(value) && Number.isFinite(degrees)
      ? resolvePValue(1 - jStatLib.chisquare.cdf(value, degrees))
      : NaN;
  };

  const normalTwoSidedPValue = (z) => {
    const helper = Shared.stats?.normalTwoSidedPValue;
    if(typeof helper === 'function'){
      return resolvePValue(helper(z));
    }
    const value = toTailNumber(z);
    if(value === Number.POSITIVE_INFINITY || value === Number.NEGATIVE_INFINITY){
      return 0;
    }
    return jStatLib?.normal && typeof jStatLib.normal.cdf === 'function'
      && Number.isFinite(value)
      ? resolvePValue(2 * (1 - jStatLib.normal.cdf(Math.abs(value), 0, 1)))
      : NaN;
  };

  const fUpperTailPValue = (statistic, df1, df2) => {
    const helper = Shared.stats?.fUpperTail;
    if(typeof helper === 'function'){
      return resolvePValue(helper(statistic, df1, df2));
    }
    const value = toTailNumber(statistic);
    const firstDf = toTailNumber(df1);
    const secondDf = toTailNumber(df2);
    if(value === Number.POSITIVE_INFINITY){
      return 0;
    }
    return jStatLib?.centralF && typeof jStatLib.centralF.cdf === 'function'
      && Number.isFinite(value) && Number.isFinite(firstDf) && Number.isFinite(secondDf)
      ? resolvePValue(1 - jStatLib.centralF.cdf(value, firstDf, secondDf))
      : NaN;
  };


  const studentTTwoSidedPValue = (statistic, df) => {
    const helper = Shared.stats?.studentTTwoSidedPValue;
    if(typeof helper === 'function'){
      return resolvePValue(helper(statistic, df));
    }
    const value = toTailNumber(statistic);
    const degrees = toTailNumber(df);
    if(value === Number.POSITIVE_INFINITY || value === Number.NEGATIVE_INFINITY){
      return 0;
    }
    return jStatLib?.studentt && typeof jStatLib.studentt.cdf === 'function'
      && Number.isFinite(value) && Number.isFinite(degrees)
      ? resolvePValue(2 * (1 - jStatLib.studentt.cdf(Math.abs(value), degrees)))
      : NaN;
  };

  const summarizeResiduals = (residuals) => {
    const moments=Shared.numericMoments.collect(residuals);
    return {mean:Shared.numericMoments.mean(moments),
      sd:moments.count===1?0:Math.sqrt(Shared.numericMoments.variance(moments)),
      min:moments.count?moments.min:NaN,max:moments.count?moments.max:NaN};
  };

  // Population central moments define the Jarque-Bera statistic.
  // Excess kurtosis is used consistently across model and report paths.
  const computeResidualDiagnostics = (residuals, gaussian) => {
    const n=residuals.length;
    const shape=n>=3?Shared.numericMoments.shape(residuals):null;
    const skewness=shape?.skewness??NaN;
    const kurtosis=shape?shape.kurtosis-3:NaN;
    const jarqueBera=gaussian&&shape?n/6*(skewness**2+kurtosis**2/4):NaN;
    return {skewness,kurtosis,jarqueBera,
      jarqueBeraP:Number.isFinite(jarqueBera)?chiSquareUpperTailPValue(jarqueBera,2):NaN};
  };

  const computeRunsTestFromResiduals = (residuals) => {
    if(!Array.isArray(residuals) || residuals.length < 3){
      return {
        available: false,
        runs: NaN,
        expectedRuns: NaN,
        variance: NaN,
        z: NaN,
        pValue: NaN,
        nPositive: 0,
        nNegative: 0,
        message: 'Need at least three residuals for a runs test.'
      };
    }
    const signs = residuals
      .map(value => (value > 0 ? 1 : (value < 0 ? -1 : 0)))
      .filter(value => value !== 0);
    if(signs.length < 3){
      return {
        available: false,
        runs: NaN,
        expectedRuns: NaN,
        variance: NaN,
        z: NaN,
        pValue: NaN,
        nPositive: signs.filter(value => value > 0).length,
        nNegative: signs.filter(value => value < 0).length,
        message: 'Runs test needs at least three non-zero residual signs.'
      };
    }
    const nPositive = signs.filter(value => value > 0).length;
    const nNegative = signs.length - nPositive;
    if(nPositive === 0 || nNegative === 0){
      return {
        available: false,
        runs: 1,
        expectedRuns: NaN,
        variance: NaN,
        z: NaN,
        pValue: NaN,
        nPositive,
        nNegative,
        message: 'Runs test requires both positive and negative residuals.'
      };
    }
    let runs = 1;
    for(let i = 1; i < signs.length; i += 1){
      if(signs[i] !== signs[i - 1]){
        runs += 1;
      }
    }
    const n = nPositive + nNegative;
    const expectedRuns = 1 + (2 * nPositive * nNegative / n);
    const numerator = 2 * nPositive * nNegative * ((2 * nPositive * nNegative) - nPositive - nNegative);
    const denominator = Math.pow(n, 2) * Math.max(n - 1, 1);
    const variance = denominator > 0 ? numerator / denominator : NaN;
    const z = Number.isFinite(variance) && variance > 0
      ? (runs - expectedRuns) / Math.sqrt(variance)
      : NaN;
    const pValue = Number.isFinite(z) ? normalTwoSidedPValue(z) : NaN;
    return {
      available: Number.isFinite(z) && Number.isFinite(pValue),
      runs,
      expectedRuns,
      variance,
      z,
      pValue,
      nPositive,
      nNegative,
      message: null
    };
  };

  regressionTools.computeRunsTestFromResiduals = computeRunsTestFromResiduals;

  // The within-X and between-X sums of squares are orthogonal. Computing
  // both directly on the fitted response avoids subtractive cancellation.
  const computeLackOfFitTest = (rows, parameterCount) => {
    const groups=new Map();
    for(const row of rows){
      if(!groups.has(row.x)) groups.set(row.x,Shared.numericMoments.create());
      Shared.numericMoments.add(groups.get(row.x),row.residual);
    }
    const dfPureError=rows.length-groups.size,dfLackOfFit=groups.size-parameterCount;
    const result={available:false,hasReplicates:dfPureError>0,dfPureError,dfLackOfFit,
      ssPureError:NaN,ssLackOfFit:NaN,fStatistic:NaN,pValue:NaN,message:null};
    if(!(dfPureError>0)||!(dfLackOfFit>0)){
      result.message=dfPureError<=0?'Lack-of-fit requires replicated X values.':'Insufficient degrees of freedom for lack-of-fit testing.';
      return result;
    }
    let ssPureError=0,ssLackOfFit=0;
    for(const group of groups.values()){
      ssPureError+=group.M2;
      ssLackOfFit+=group.count*Shared.numericMoments.mean(group)**2;
    }
    Object.assign(result,{ssPureError,ssLackOfFit});
    if(!(ssPureError>0)||!Number.isFinite(ssPureError)||!Number.isFinite(ssLackOfFit)){
      result.message='Lack-of-fit requires positive, estimable pure-error variance.';
      return result;
    }
    const fStatistic=(ssLackOfFit/dfLackOfFit)/(ssPureError/dfPureError);
    const pValue=fUpperTailPValue(fStatistic,dfLackOfFit,dfPureError);
    return {...result,fStatistic,pValue,available:Number.isFinite(fStatistic)&&Number.isFinite(pValue)};
  };

  // Koenker's studentized Breusch-Pagan statistic uses an intercept and
  // one fitted-response regressor. Normalize before squaring residuals.
  const computeHeteroscedasticity=(rows)=>{
    if(rows.length<4) return null;
    const origin=rows[0].fitted;
    let scale=0,fitScale=0;
    for(const row of rows){
      scale=Math.max(scale,Math.abs(row.residual));
      fitScale=Math.max(fitScale,Math.abs(row.fitted-origin));
    }
    if(!(scale>0)||!(fitScale>0)) return null;
    const moments=Shared.numericMoments.createPair();
    for(const row of rows) Shared.numericMoments.addPair(moments,(row.fitted-origin)/fitScale,(row.residual/scale)**2);
    const r=Shared.numericMoments.correlation(moments);
    if(!Number.isFinite(r)) return null;
    const statistic=rows.length*r*r;
    return {statistic,pValue:chiSquareUpperTailPValue(statistic,1),df:1,method:'koenker'};
  };

  // Straight-line OLS only: use normalized design/residual coordinates
  // and do not substitute internal residuals for unavailable deleted ones.
  const computeLinearInfluence=(rows,throughOrigin)=>{
    const n=rows.length,p=throughOrigin?1:2;
    if(n<=p+1) return null;
    const origin=throughOrigin?0:rows[0].x;
    let xScale=0,rScale=0;
    for(const row of rows){
      xScale=Math.max(xScale,Math.abs(row.x-origin));
      rScale=Math.max(rScale,Math.abs(row.residual));
    }
    if(!(xScale>0)||!Number.isFinite(xScale)||!(rScale>0)||!Number.isFinite(rScale)) return null;
    const xs=rows.map(row=>(row.x-origin)/xScale);
    const rs=rows.map(row=>row.residual/rScale);
    const moments=Shared.numericMoments.collect(xs);
    const center=throughOrigin?0:Shared.numericMoments.mean(moments);
    const xx=throughOrigin?xs.reduce((sum,x)=>sum+x*x,0):moments.M2;
    const sse=rs.reduce((sum,r)=>sum+r*r,0);
    if(!(xx>0)||!(sse>0)) return null;
    const mse=sse/(n-p);
    const leverageThreshold=2*p/n,cooksThreshold=4/n,dffitsThreshold=2*Math.sqrt(p/n);
    let maxLeverage=0,maxCooksDistance=NaN,maxAbsStudentized=NaN,maxDffits=NaN,influentialCount=0;
    const maxFinite=(a,b)=>Number.isFinite(b)?(Number.isFinite(a)?Math.max(a,b):b):a;
    for(let i=0;i<n;i++){
      const h=(throughOrigin?0:1/n)+(xs[i]-center)**2/xx;
      maxLeverage=Math.max(maxLeverage,h);
      if(!(h>=0&&h<1)){ if(h>=leverageThreshold) influentialCount++;continue; }
      const remaining=1-h,r=rs[i];
      const cook=r*r*h/(p*mse*remaining**2);
      const deleted=(sse-r*r/remaining)/(n-p-1);
      const external=deleted>0?r/Math.sqrt(deleted*remaining):NaN;
      const dffits=external*Math.sqrt(h/remaining);
      maxCooksDistance=maxFinite(maxCooksDistance,cook);
      maxAbsStudentized=maxFinite(maxAbsStudentized,Math.abs(external));
      maxDffits=maxFinite(maxDffits,Math.abs(dffits));
      if(h>leverageThreshold||cook>cooksThreshold||Math.abs(external)>3||Math.abs(dffits)>dffitsThreshold) influentialCount++;
    }
    return {leverageThreshold,cooksThreshold,dffitsThreshold,maxLeverage,maxCooksDistance,
      maxAbsStudentized,maxDffits,influentialCount};
  };

  const responseInDomain=(mode,point)=> mode==='exponential'?point.y>0:
    mode==='power'?point.x>0&&point.y>0:
    mode==='logistic'?point.y===0||point.y===1:true;
  const pointInFitRange=(point,range)=>Number.isFinite(point?.x)&&Number.isFinite(point?.y)
    &&(!Number.isFinite(range?.minX)||point.x>=range.minX)
    &&(!Number.isFinite(range?.maxX)||point.x<=range.maxX);
  const isLogResponse=mode=>mode==='exponential'||mode==='power';
  const logResponsePrediction=(basis,x)=>basis.logIntercept+basis.slope*(basis.logX?Math.log(x):x);
  const exactFittedRow=(rows,x)=>{
    let low=0,high=rows.length-1;
    while(low<=high){
      const mid=(low+high)>>>1,row=rows[mid];
      if(row.x===x) return row;
      if(row.x<x) low=mid+1;else high=mid-1;
    }
    return null;
  };

  // A residual is a projection of the fitted observations, never a new
  // fit or extrapolated curve sample. The compact contract is part of the
  // owner-local fitted result and travels through worker/archive transport.
  regressionTools.projectResidualObservation = (model,point)=>{
    const contract=model?.residualContract;
    if(!contract||model.ok===false||!pointInFitRange(point,contract.range)
      ||!responseInDomain(model.mode,point)) return null;
    const {x,y}=point;
    const basis=model.predictionBasis;
    let observed=y,fitted,residual;
    if(contract.scale==='log Y'){
      if(basis?.kind!=='log-response') return null;
      observed=Math.log(y);fitted=logResponsePrediction(basis,x);
      residual=observed-fitted;
    }else if(contract.fittedAtX){
      const row=exactFittedRow(contract.fittedAtX,x);
      if(!row) return null;
      fitted=row.fitted;
      residual=row.observed===y&&Number.isFinite(row.residual)?row.residual:y-fitted;
    }else if(basis){
      fitted=predictFromBasis(basis,x);
      if(basis.kind==='scaled-linear'){
        residual=((y-basis.yOrigin)/basis.yScale-basis.yCenter
          -basis.slope*((x-basis.xOrigin)/basis.xScale-basis.xCenter))*basis.yScale;
      }else if(basis.kind==='centered-linear'){
        residual=((y-basis.yOrigin)-basis.yCenter)-basis.slope*((x-basis.xOrigin)-basis.xCenter);
      }else residual=y-fitted;
    }else return null;
    return [observed,fitted,residual].every(Number.isFinite)?{x,observed,fitted,residual}:null;
  };
  regressionTools.residualColumnLabel=model=>model?.residualContract?.scale==='log Y'?'Log-Y residual':'Residual';

  const computeResidualQqSeries = (points, regressionModel) => {
    const finitePoints = Array.isArray(points) ? points.filter(pt => Number.isFinite(pt?.x) && Number.isFinite(pt?.y)) : [];
    if(!finitePoints.length || !regressionModel?.residualContract?.normalQQ){
      return [];
    }
    const sortedResiduals = finitePoints.map((pt, index) => ({
      label: pt.label != null ? String(pt.label) : `Point ${index + 1}`,
      residual: regressionTools.projectResidualObservation(regressionModel,pt)?.residual
    })).filter(entry => Number.isFinite(entry.residual)).sort((a, b) => a.residual - b.residual);
    const jStatApi = jStatLib;
    return sortedResiduals.map((entry, index) => {
      const prob = (index + 0.375) / (sortedResiduals.length + 0.25);
      const theoretical = (jStatApi?.normal && typeof jStatApi.normal.inv === 'function')
        ? jStatApi.normal.inv(prob, 0, 1)
        : NaN;
      return {
        label: entry.label,
        theoretical,
        residual: entry.residual
      };
    });
  };

  regressionTools.buildResidualsMatrix = (points, regressionModel) => {
    points = Array.isArray(points) ? points : [];
    if(!points.length || !regressionModel){
      return [];
    }
    const rows = [['Label','X',regressionTools.residualColumnLabel(regressionModel)]];
    points.forEach((point, index) => {
      const x = Number(point?.x);
      const y = Number(point?.y);
      if(!Number.isFinite(x) || !Number.isFinite(y)){
        return;
      }
      const projected=regressionTools.projectResidualObservation(regressionModel,point);
      if(!projected) return;
      const residual=projected.residual;
      const label = point?.label != null && String(point.label).trim() !== ''
        ? String(point.label)
        : `Point ${index + 1}`;
      rows.push([label, x, residual]);
    });
    return rows;
  };

  regressionTools.buildGroupedResidualsMatrix = (points, groupedSeriesStats) => {
    points = Array.isArray(points) ? points : [];
    const seriesStats = Array.isArray(groupedSeriesStats) ? groupedSeriesStats : [];
    if(!points.length || !seriesStats.length){
      return [];
    }
    const modelsById = new Map();
    seriesStats.forEach(entry => {
      const regressionModel = entry?.stats?.regression;
      if(regressionModel && entry?.id != null){
        modelsById.set(String(entry.id), regressionModel);
      }
    });
    if(!modelsById.size){
      return [];
    }
    const labels=new Set([...modelsById.values()].map(regressionTools.residualColumnLabel));
    if(labels.size!==1) return [];
    const rows = [['Label','X',[...labels][0],'Group','Dataset ID']];
    points.forEach((point, index) => {
      const x = Number(point?.x);
      const y = Number(point?.y);
      if(!Number.isFinite(x) || !Number.isFinite(y)){
        return;
      }
      const groupLabel = (point?.series != null && String(point.series).trim() !== '')
        ? String(point.series).trim()
        : ((point?.label != null && String(point.label).trim() !== '')
          ? String(point.label).trim()
          : '');
      const model = modelsById.get(String(point?.seriesId ?? ''));
      if(!model){
        return;
      }
      const projected=regressionTools.projectResidualObservation(model,point);
      if(!projected) return;
      const residual=projected.residual;
      const label = point?.pointName != null && String(point.pointName).trim() !== ''
        ? String(point.pointName).trim()
        : `Point ${index + 1}`;
      rows.push([label, x, residual, groupLabel || `Series ${index + 1}`, point.seriesId]);
    });
    return rows;
  };

  regressionTools.buildResidualQqMatrix = (points, regressionModel) => {
    if(!regressionModel) return [];
    const qqSeries = computeResidualQqSeries(points, regressionModel);
    if(!qqSeries.length) return [];
    const rows = [['Label','Theoretical quantile',regressionTools.residualColumnLabel(regressionModel)]];
    qqSeries.forEach(entry => {
      rows.push([entry.label, entry.theoretical, entry.residual]);
    });
    return rows;
  };

  regressionTools.buildGroupedResidualQqMatrix = (groupedSeriesStats) => {
    const models=(Array.isArray(groupedSeriesStats)?groupedSeriesStats:[]).map(entry=>entry?.stats?.regression);
    const labels=new Set(models.map(regressionTools.residualColumnLabel));
    if(labels.size!==1||models.some(model=>!model?.residualContract?.normalQQ)){
      return [];
    }
    const rows = [['Label','Theoretical quantile',[...labels][0],'Group','Dataset ID']];
    (Array.isArray(groupedSeriesStats) ? groupedSeriesStats : []).forEach((entry, index) => {
      const label = (entry?.label != null && String(entry.label).trim() !== '')
        ? String(entry.label).trim()
        : `Series ${index + 1}`;
      const model = entry?.stats?.regression || null;
      const qqSeries = computeResidualQqSeries(entry?.points, model);
      qqSeries.forEach(item => {
        rows.push([item.label, item.theoretical, item.residual, label, entry?.id ?? null]);
      });
    });
    return rows;
  };

  const attachResidualContract=(model,points,range)=>{
    const log=isLogResponse(model.mode),forecast=regressionTools.isForecastModel(model.mode);
    let gaussian=regressionTools.usesOrdinaryResidualInference(model);
    const family=log?'lognormal':model.mode==='logistic'?'bernoulli':forecast?'forecast':
      gaussianMeanModels.has(model.mode)&&model.fitMethod==='ols'?'gaussian':'descriptive';
    const contract={scale:log?'log Y':'original Y',family,normalQQ:gaussian,
      range:{minX:range?.minX??null,maxX:range?.maxX??null},
      curveTarget:log?'conditional median':model.mode==='logistic'?'event probability':forecast?'forecast':'fitted response',
      diagnosticReason:gaussian?null:'Ordinary Gaussian regression diagnostics are not validated for this fitted model.'};
    const admitted=points.filter(point=>pointInFitRange(point,range)&&responseInDomain(model.mode,point));
    // For non-serializable predictors keep only exact fitted X values,
    // not a second fit or approximate curve interpolation.
    if(forecast) contract.fittedAtX=model.inSampleResidualRows;
    else if(!model.predictionBasis){
      const unique=new Map();
      for(const point of admitted){
        if(!unique.has(point.x)) unique.set(point.x,{x:point.x,fitted:model.predict(point.x)});
      }
      contract.fittedAtX=[...unique.values()].sort((a,b)=>a.x-b.x);
    }
    model.residualContract=contract;
    delete model.inSampleResidualRows;
    const rows=admitted.map(point=>regressionTools.projectResidualObservation(model,point)).filter(Boolean);
    const residuals=rows.map(row=>row.residual);
    contract.sampleSize=rows.length;
    if(gaussian&&rows.length!==model.metrics.sampleSize){
      gaussian=false;
      contract.normalQQ=false;
      contract.diagnosticReason="Fitted residual observations are incomplete.";
    }
    const existing=model.diagnostics||{};
    const diagnostics={...existing,...computeResidualDiagnostics(residuals,gaussian),
      residualScale:contract.scale,normalQQ:gaussian,reason:contract.diagnosticReason,
      runsTest:null,lackOfFit:null,heteroscedasticity:null,reset:null,influence:null};
    if(gaussian){
      const ordered=rows.slice().sort((a,b)=>a.x-b.x);
      diagnostics.runsTest=computeRunsTestFromResiduals(ordered.map(row=>row.residual));
      diagnostics.lackOfFit=computeLackOfFitTest(rows,resolveModelParameterCount(model));
      diagnostics.heteroscedasticity=computeHeteroscedasticity(rows);
      diagnostics.reset=model.mode==='linear'?regressionTools.computeLinearReset(admitted):null;
      if(model.mode==='linear'||model.mode==='linearThroughOrigin'){
        diagnostics.influence=computeLinearInfluence(rows,model.mode==='linearThroughOrigin');
      }
      diagnostics.note='Jarque-Bera and Koenker tests are asymptotic; runs use increasing X order. Nonlinear lack-of-fit inference is approximate. Interpret with residual plots and model assumptions.';
    }
    model.diagnostics=diagnostics;
    // Original-scale SSE/RMSE remain descriptive. The residual summary
    // uses the fitted response scale.
    if(log) model.residuals=summarizeResiduals(residuals);
    if(model.intervals&&log) model.intervals.kind='conditional-median-confidence';
  };

  const clampPositiveInt = (value, { min = 1, max = 120, fallback = 1 } = {}) => {
    const numeric = Number(value);
    if(!Number.isFinite(numeric)){
      return fallback;
    }
    const rounded = Math.round(numeric);
    const bounded = Math.max(min, Math.min(max, rounded));
    console.debug('Debug:', debugNs, 'clampPositiveInt', { value, numeric, rounded, bounded, min, max, fallback });
    return bounded;
  };

  const differenceSeries = (values, order = 0) => {
    let current = Array.isArray(values) ? values.slice() : [];
    const history = [];
    const stages = [];
    for(let d = 0; d < order; d++){
      if(current.length < 2){
        return { series: current.slice(), order: d, history, stages };
      }
      const next = [];
      for(let i = 1; i < current.length; i++){
        next.push(current[i] - current[i - 1]);
      }
      history.push(current[0]);
      stages.push(current.slice());
      current = next;
    }
    stages.push(current.slice());
    console.debug('Debug:', debugNs, 'differenceSeries', { requestedOrder: order, appliedOrder: stages.length - 1, length: current.length });
    return { series: current.slice(), order: stages.length - 1, history, stages };
  };



  const computeArImpulseResponse = (phiCoefficients, horizon) => {
    const phi = Array.isArray(phiCoefficients) ? phiCoefficients.map(Number) : [];
    const response = new Array(Math.max(1, horizon)).fill(0);
    response[0] = 1;
    for(let step = 1; step < response.length; step += 1){
      let value = 0;
      for(let lag = 1; lag <= Math.min(step, phi.length); lag += 1){
        value += (phi[lag - 1] || 0) * response[step - lag];
      }
      response[step] = value;
    }
    return response;
  };

  const computeIntegrationImpulseResponse = (order, horizon) => {
    const response = new Array(Math.max(1, horizon)).fill(0);
    if(order <= 0){
      response[0] = 1;
      return response;
    }
    for(let step = 0; step < response.length; step += 1){
      response[step] = binomialCoefficient(order + step - 1, step);
    }
    return response;
  };

  const computeForecastVariance = (phiCoefficients, differencingOrder, horizon, sigmaSq) => {
    const boundedHorizon = Math.max(0, Math.round(Number(horizon) || 0));
    if(!boundedHorizon){
      return [];
    }
    const arResponse = computeArImpulseResponse(phiCoefficients, boundedHorizon);
    const integrationResponse = computeIntegrationImpulseResponse(Math.max(0, Math.round(Number(differencingOrder) || 0)), boundedHorizon);
    const combinedResponse = new Array(boundedHorizon).fill(0);
    for(let step = 0; step < boundedHorizon; step += 1){
      let value = 0;
      for(let index = 0; index <= step; index += 1){
        value += integrationResponse[index] * arResponse[step - index];
      }
      combinedResponse[step] = value;
    }
    const variances = [];
    let accumulated = 0;
    for(let step = 0; step < boundedHorizon; step += 1){
      accumulated += combinedResponse[step] * combinedResponse[step];
      variances.push(Math.max(0, Number(sigmaSq) * accumulated));
    }
    regressionDebug('computeForecastVariance', {
      differencingOrder,
      horizon: boundedHorizon,
      sigmaSq,
      combinedResponse,
      variances
    });
    return variances;
  };

  const computeMeanAbsolutePercentageError = (actual, predicted) => {
    if(!Array.isArray(actual) || !Array.isArray(predicted) || !actual.length){
      return NaN;
    }
    let total = 0;
    let count = 0;
    for(let i = 0; i < actual.length; i++){
      const a = actual[i];
      const p = predicted[i];
      if(Number.isFinite(a) && Number.isFinite(p) && a !== 0){
        total += Math.abs((a - p) / a);
        count++;
      }
    }
    return count ? total / count : NaN;
  };

  const computeSymmetricMAPE = (actual, predicted) => {
    if(!Array.isArray(actual) || !Array.isArray(predicted) || !actual.length){
      return NaN;
    }
    let total = 0;
    let count = 0;
    for(let i = 0; i < actual.length; i++){
      const a = actual[i];
      const p = predicted[i];
      if(Number.isFinite(a) && Number.isFinite(p)){
        const denom = Math.abs(a) + Math.abs(p);
        if(denom === 0) continue;
        total += (2 * Math.abs(a - p)) / denom;
        count++;
      }
    }
    return count ? total / count : NaN;
  };

  // Time-series models operate on one observation per equally spaced step.
  // Sort a detached view; never aggregate replicates or fill missing steps.
  regressionTools.inspectForecastTimeAxis = function(points){
    const fail = reason => ({ ok: false, reason });
    if(!Array.isArray(points) || points.length < 3){
      return fail('Forecasting requires regularly spaced time points.');
    }
    if(points.some(point => !Number.isFinite(point?.x) || !Number.isFinite(point?.y))){
      return fail('Forecasting requires finite X and Y values.');
    }
    const sorted = points.slice().sort((a,b) => a.x - b.x);
    if(sorted.some((point,index) => index > 0 && point.x === sorted[index-1].x)){
      return fail('Forecast unavailable: repeated X values. Use one observation per time point (mean per row if appropriate), or choose a different model.');
    }
    const first = sorted[0].x;
    const last = sorted[sorted.length-1].x;
    const step = (last-first)/(sorted.length-1);
    // Relative tolerance with a small allowance for representational error.
    // Cap the latter so a missing step cannot be accepted at large offsets.
    const tolerance = Math.min(step*0.01, Math.max(step*1e-7,
      Number.EPSILON*Math.max(Math.abs(first),Math.abs(last),step)*8));
    if(!Number.isFinite(step) || !(step>0) || sorted.slice(1).some((point,index) =>
      Math.abs(point.x-sorted[index].x-step)>tolerance)){
      return fail('Forecast unavailable: X values must be regularly spaced. Check missing or excluded time points and the time axis.');
    }
    return { ok: true, points: sorted, step };
  };

  const linearInterpolateSamples = (samples, x) => {
    if(!Array.isArray(samples) || samples.length === 0){
      return NaN;
    }
    const sorted = samples.slice().sort((a,b)=> (a?.x ?? 0) - (b?.x ?? 0));
    if(x <= sorted[0].x){
      return sorted[0].y;
    }
    if(x >= sorted[sorted.length - 1].x){
      return sorted[sorted.length - 1].y;
    }
    for(let i = 1; i < sorted.length; i++){
      const prev = sorted[i - 1];
      const next = sorted[i];
      if(x >= prev.x && x <= next.x){
        const span = next.x - prev.x;
        if(span === 0){ return prev.y; }
        const ratio = (x - prev.x) / span;
        return prev.y + ratio * (next.y - prev.y);
      }
    }
    return NaN;
  };

  const residualSumSquares = residuals => ({
    n: residuals.length,
    sse: residuals.reduce((sum, value) => sum + value * value, 0)
  });

  const buildCoefficientStats = ({ coefficients, xtxInv, residuals, residualMoments, alpha, termLabels, degreesOfFreedom }) => {
    if(!coefficients || !xtxInv || (!residuals && !residualMoments)){
      return [];
    }
    const coeffCount = coefficients.length;
    const moments = residualMoments || residualSumSquares(residuals);
    const variance = moments.n > coeffCount ? moments.sse / (moments.n - coeffCount) : NaN;
    if(!Number.isFinite(variance)){
      return [];
    }
    const se = coefficients.map((_, idx) => {
      const diag = xtxInv?.[idx]?.[idx];
      return Number.isFinite(diag) && diag >= 0 ? Math.sqrt(diag * variance) : NaN;
    });
    const tDist = jStatLib?.studentt;
    const alphaHalf = alpha/2;
    const tCritical = (tDist && typeof tDist.inv === 'function' && degreesOfFreedom > 0)
      ? tDist.inv(1 - alphaHalf, degreesOfFreedom)
      : NaN;
    const stats = coefficients.map((estimate, idx) => {
      const standardError = se[idx];
      const tStatistic = Number.isFinite(standardError) && standardError !== 0
        ? estimate / standardError
        : NaN;
      const pValue = (Number.isFinite(tStatistic) && degreesOfFreedom > 0)
        ? studentTTwoSidedPValue(tStatistic, degreesOfFreedom)
        : NaN;
      const ciHalfWidth = Number.isFinite(tCritical) && Number.isFinite(standardError)
        ? tCritical * standardError
        : NaN;
      const ciLow = Number.isFinite(ciHalfWidth) ? estimate - ciHalfWidth : NaN;
      const ciHigh = Number.isFinite(ciHalfWidth) ? estimate + ciHalfWidth : NaN;
      const term = termLabels?.[idx] || `β${idx}`;
      const entry = { term, estimate, standardError, tStatistic, pValue, ciLow, ciHigh };
      console.debug('Debug:', debugNs, 'coefficient stats', entry);
      return entry;
    });
    return stats;
  };

  const buildCoefficientCovariance = ({ xtxInv, residuals, residualMoments, coefficientCount }) => {
    if(!Array.isArray(xtxInv) || (!Array.isArray(residuals) && !residualMoments)){
      return null;
    }
    const paramCount = Number.isFinite(coefficientCount) ? Math.max(1, Math.round(coefficientCount)) : xtxInv.length;
    const moments = residualMoments || residualSumSquares(residuals);
    const dof = moments.n - paramCount;
    if(!(dof > 0)){
      return null;
    }
    const variance = moments.sse / dof;
    if(!Number.isFinite(variance)){
      return null;
    }
    const matrix = xtxInv.map((row, rowIndex) => (
      Array.isArray(row)
        ? row.map((entry, colIndex) => {
            if(rowIndex >= paramCount || colIndex >= paramCount){
              return NaN;
            }
            return Number.isFinite(entry) ? entry * variance : NaN;
          })
        : []
    ));
    return matrix;
  };

  // A pointwise design variance is independent of the display sampling grid.
  const designQuadraticForm = (basis, inverse) => {
    const product = basis.map((_, row) =>
      inverse[row]?.reduce((sum, value, col) => sum + value * basis[col], 0));
    return product.reduce((sum, value, i) => sum + basis[i] * value, 0);
  };

  const buildIntervalSamples = ({
    xtxInv,
    coefficients,
    residuals,
    residualMoments,
    domain,
    alpha,
    basisBuilder,
    transform,
    sampleCount = 120
  }) => {
    if(!xtxInv || !coefficients || (!residuals && !residualMoments) || !domain){
      return { samples: [], summary: null, degreesOfFreedom: NaN, tCritical: NaN };
    }
    const moments = residualMoments || residualSumSquares(residuals);
    const dof = moments.n - coefficients.length;
    if(dof <= 0){
      return { samples: [], summary: null, degreesOfFreedom: dof, tCritical: NaN };
    }
    const tDist = jStatLib?.studentt;
    const tCritical = (tDist && typeof tDist.inv === 'function')
      ? tDist.inv(1 - alpha/2, dof)
      : NaN;
    const sigmaSq = moments.sse / dof;
    if(!Number.isFinite(sigmaSq) || !Number.isFinite(tCritical)){
      return { samples: [], summary: null, degreesOfFreedom: dof, tCritical };
    }
    const minX = Number.isFinite(domain.minX) ? domain.minX : null;
    const maxX = Number.isFinite(domain.maxX) ? domain.maxX : null;
    if(minX === null || maxX === null || minX === maxX){
      return { samples: [], summary: null, degreesOfFreedom: dof, tCritical };
    }
    const step = (maxX - minX) / (sampleCount - 1);
    const samples = [];
    let ciMin = Infinity, ciMax = -Infinity, piMin = Infinity, piMax = -Infinity;
    for(let i=0;i<sampleCount;i++){
      const x = i === sampleCount - 1 ? maxX : (minX + step * i);
      const basis = basisBuilder ? basisBuilder(x) : coefficients.map((_, idx) => Math.pow(x, idx));
      const linearEstimate = basis.reduce((sum, coeff, idx) => sum + coeff * coefficients[idx], 0);
      const varHat = designQuadraticForm(basis, xtxInv);
      const stdErr = Number.isFinite(varHat) && varHat >= 0 ? Math.sqrt(sigmaSq * varHat) : NaN;
      const ciHalf = Number.isFinite(stdErr) ? tCritical * stdErr : NaN;
      const predStdErr = Number.isFinite(stdErr) ? Math.sqrt(stdErr*stdErr + sigmaSq) : NaN;
      let ciLow = Number.isFinite(ciHalf) ? linearEstimate - ciHalf : NaN;
      let ciHigh = Number.isFinite(ciHalf) ? linearEstimate + ciHalf : NaN;
      let piLow = Number.isFinite(predStdErr) ? linearEstimate - tCritical * predStdErr : NaN;
      let piHigh = Number.isFinite(predStdErr) ? linearEstimate + tCritical * predStdErr : NaN;
      let y = linearEstimate;
      if(transform && typeof transform === 'object'){
        if(typeof transform.toOutput === 'function'){
          y = transform.toOutput({ mean: linearEstimate, x });
        }
        if(typeof transform.intervalToOutput === 'function'){
          const converted = transform.intervalToOutput({
            mean: linearEstimate,
            ciLow,
            ciHigh,
            piLow,
            piHigh,
            x
          });
          if(converted){
            y = Number.isFinite(converted.mean) ? converted.mean : y;
            ciLow = Number.isFinite(converted.ciLow) ? converted.ciLow : ciLow;
            ciHigh = Number.isFinite(converted.ciHigh) ? converted.ciHigh : ciHigh;
            piLow = Number.isFinite(converted.piLow) ? converted.piLow : piLow;
            piHigh = Number.isFinite(converted.piHigh) ? converted.piHigh : piHigh;
          }
        }
      }
      if(Number.isFinite(ciLow) && ciLow < ciMin) ciMin = ciLow;
      if(Number.isFinite(ciHigh) && ciHigh > ciMax) ciMax = ciHigh;
      if(Number.isFinite(piLow) && piLow < piMin) piMin = piLow;
      if(Number.isFinite(piHigh) && piHigh > piMax) piMax = piHigh;
      samples.push({ x, y, ciLow, ciHigh, piLow, piHigh });
    }
    const summary = {
      ciMin: Number.isFinite(ciMin) ? ciMin : NaN,
      ciMax: Number.isFinite(ciMax) ? ciMax : NaN,
      piMin: Number.isFinite(piMin) ? piMin : NaN,
      piMax: Number.isFinite(piMax) ? piMax : NaN
    };
    console.debug('Debug:', debugNs, 'interval samples generated', {
      sampleCount: samples.length,
      summary
    });
    return { samples, summary, degreesOfFreedom: dof, tCritical };
  };

  const evaluatePolynomial = (coeffs, x) => coeffs.reduce((sum, coeff, idx) => sum + coeff * Math.pow(x, idx), 0);

  const stableHypot = (values) => {
    let scale = 0;
    let sumSquares = 1;
    let hasValue = false;
    (Array.isArray(values) ? values : []).forEach(value => {
      const abs = Math.abs(Number(value));
      if(!Number.isFinite(abs) || abs === 0){
        return;
      }
      hasValue = true;
      if(scale < abs){
        const ratio = scale / abs;
        sumSquares = 1 + sumSquares * ratio * ratio;
        scale = abs;
      }else{
        const ratio = abs / scale;
        sumSquares += ratio * ratio;
      }
    });
    return hasValue ? scale * Math.sqrt(sumSquares) : 0;
  };

  const solveUpperTriangular = (upper, rhs, tolerance) => {
    const n = Array.isArray(upper) ? upper.length : 0;
    if(!n || !Array.isArray(rhs) || rhs.length < n){
      return null;
    }
    const result = new Array(n).fill(0);
    for(let row = n - 1; row >= 0; row -= 1){
      const diagonal = Number(upper[row]?.[row]);
      if(!Number.isFinite(diagonal) || Math.abs(diagonal) <= tolerance){
        return null;
      }
      let value = Number(rhs[row]);
      if(!Number.isFinite(value)){
        return null;
      }
      for(let col = row + 1; col < n; col += 1){
        value -= (Number(upper[row]?.[col]) || 0) * result[col];
      }
      result[row] = value / diagonal;
    }
    return result;
  };

  const invertUpperTriangular = (upper, tolerance) => {
    const n = Array.isArray(upper) ? upper.length : 0;
    if(!n){
      return null;
    }
    const inverse = Array.from({ length: n }, () => new Array(n).fill(0));
    for(let col = 0; col < n; col += 1){
      const rhs = new Array(n).fill(0);
      rhs[col] = 1;
      const solution = solveUpperTriangular(upper, rhs, tolerance);
      if(!solution){
        return null;
      }
      for(let row = 0; row < n; row += 1){
        inverse[row][col] = solution[row];
      }
    }
    return inverse;
  };

  const multiplyPlainMatrices = (left, right) => {
    const rows = Array.isArray(left) ? left.length : 0;
    const shared = rows && Array.isArray(left[0]) ? left[0].length : 0;
    const cols = Array.isArray(right?.[0]) ? right[0].length : 0;
    if(!rows || !shared || !Array.isArray(right) || right.length !== shared || !cols){
      return null;
    }
    const result = Array.from({ length: rows }, () => new Array(cols).fill(0));
    for(let row = 0; row < rows; row += 1){
      for(let mid = 0; mid < shared; mid += 1){
        const leftValue = Number(left[row]?.[mid]);
        if(!Number.isFinite(leftValue) || leftValue === 0){
          continue;
        }
        for(let col = 0; col < cols; col += 1){
          const rightValue = Number(right[mid]?.[col]);
          if(Number.isFinite(rightValue)){
            result[row][col] += leftValue * rightValue;
          }
        }
      }
    }
    return result;
  };

  const transposePlainMatrix = (matrix) => {
    const rows = Array.isArray(matrix) ? matrix.length : 0;
    const cols = rows && Array.isArray(matrix[0]) ? matrix[0].length : 0;
    if(!rows || !cols){
      return null;
    }
    return Array.from({ length: cols }, (_, col) => Array.from({ length: rows }, (_, row) => Number(matrix[row]?.[col]) || 0));
  };

  const transformCovariance = (covariance, transform) => {
    const transformT = transposePlainMatrix(transform);
    const left = multiplyPlainMatrices(transform, covariance);
    return left && transformT ? multiplyPlainMatrices(left, transformT) : null;
  };

  const solveLeastSquares = (design, yVector, options = {}) => {
    const rowCount = Array.isArray(design) ? design.length : 0;
    const columnCount = rowCount && Array.isArray(design[0]) ? design[0].length : 0;
    if(!rowCount || !columnCount || rowCount < columnCount || !Array.isArray(yVector) || yVector.length !== rowCount){
      return { coefficients: null, xtxInv: null, rank: 0, conditionNumber: Infinity, method: 'qr-pivoted' };
    }
    const target = yVector.map(value => Number(Array.isArray(value) ? value[0] : value));
    if(target.some(value => !Number.isFinite(value)) || design.some(row => !Array.isArray(row) || row.length !== columnCount || row.some(value => !Number.isFinite(Number(value))))){
      return { coefficients: null, xtxInv: null, rank: 0, conditionNumber: Infinity, method: 'qr-pivoted' };
    }

    const columnScales = new Array(columnCount).fill(1);
    for(let col = 0; col < columnCount; col += 1){
      const norm = stableHypot(design.map(row => Number(row[col])));
      columnScales[col] = norm > 0 ? norm : 1;
    }
    const matrix = design.map(row => row.map((value, col) => Number(value) / columnScales[col]));
    const transformedTarget = target.slice();
    const permutation = Array.from({ length: columnCount }, (_, index) => index);
    const diagonal = new Array(columnCount).fill(0);

    for(let pivotIndex = 0; pivotIndex < columnCount; pivotIndex += 1){
      let bestColumn = pivotIndex;
      let bestNorm = -1;
      for(let col = pivotIndex; col < columnCount; col += 1){
        const norm = stableHypot(matrix.slice(pivotIndex).map(row => row[col]));
        if(norm > bestNorm){
          bestNorm = norm;
          bestColumn = col;
        }
      }
      if(bestColumn !== pivotIndex){
        for(let row = 0; row < rowCount; row += 1){
          const temporary = matrix[row][pivotIndex];
          matrix[row][pivotIndex] = matrix[row][bestColumn];
          matrix[row][bestColumn] = temporary;
        }
        const permutationValue = permutation[pivotIndex];
        permutation[pivotIndex] = permutation[bestColumn];
        permutation[bestColumn] = permutationValue;
      }

      const columnVector = matrix.slice(pivotIndex).map(row => row[pivotIndex]);
      const norm = stableHypot(columnVector);
      if(!(norm > 0)){
        diagonal[pivotIndex] = 0;
        continue;
      }
      const first = columnVector[0];
      const alpha = first >= 0 ? -norm : norm;
      const reflector = columnVector.slice();
      reflector[0] -= alpha;
      const reflectorNormSq = reflector.reduce((sum, value) => sum + value * value, 0);
      if(!(reflectorNormSq > 0)){
        diagonal[pivotIndex] = alpha;
        matrix[pivotIndex][pivotIndex] = alpha;
        continue;
      }
      const factor = 2 / reflectorNormSq;
      for(let col = pivotIndex; col < columnCount; col += 1){
        let projection = 0;
        for(let offset = 0; offset < reflector.length; offset += 1){
          projection += reflector[offset] * matrix[pivotIndex + offset][col];
        }
        projection *= factor;
        for(let offset = 0; offset < reflector.length; offset += 1){
          matrix[pivotIndex + offset][col] -= projection * reflector[offset];
        }
      }
      let targetProjection = 0;
      for(let offset = 0; offset < reflector.length; offset += 1){
        targetProjection += reflector[offset] * transformedTarget[pivotIndex + offset];
      }
      targetProjection *= factor;
      for(let offset = 0; offset < reflector.length; offset += 1){
        transformedTarget[pivotIndex + offset] -= targetProjection * reflector[offset];
      }
      matrix[pivotIndex][pivotIndex] = alpha;
      for(let row = pivotIndex + 1; row < rowCount; row += 1){
        matrix[row][pivotIndex] = 0;
      }
      diagonal[pivotIndex] = alpha;
    }

    const maxDiagonal = Math.max(...diagonal.map(value => Math.abs(value)), 0);
    const rankTolerance = Number.isFinite(Number(options.rankTolerance))
      ? Math.max(Number(options.rankTolerance), 0)
      : Math.max(rowCount, columnCount) * Number.EPSILON * Math.max(maxDiagonal, 1) * 32;
    const rank = diagonal.reduce((count, value) => count + (Math.abs(value) > rankTolerance ? 1 : 0), 0);
    const finiteDiagonals = diagonal.map(value => Math.abs(value)).filter(value => value > rankTolerance);
    const conditionNumber = finiteDiagonals.length
      ? Math.max(...finiteDiagonals) / Math.min(...finiteDiagonals)
      : Infinity;
    if(rank < columnCount){
      regressionDebug('least squares rejected rank-deficient design', { rowCount, columnCount, rank, rankTolerance, conditionNumber });
      return { coefficients: null, xtxInv: null, rank, conditionNumber, method: 'qr-pivoted', permutation };
    }

    const upper = Array.from({ length: columnCount }, (_, row) => Array.from({ length: columnCount }, (_, col) => col < row ? 0 : matrix[row][col]));
    const pivotedCoefficients = solveUpperTriangular(upper, transformedTarget.slice(0, columnCount), rankTolerance);
    const inverseUpper = invertUpperTriangular(upper, rankTolerance);
    if(!pivotedCoefficients || !inverseUpper){
      return { coefficients: null, xtxInv: null, rank, conditionNumber, method: 'qr-pivoted', permutation };
    }
    const covariancePivotedScaled = multiplyPlainMatrices(inverseUpper, transposePlainMatrix(inverseUpper));
    if(!covariancePivotedScaled){
      return { coefficients: null, xtxInv: null, rank, conditionNumber, method: 'qr-pivoted', permutation };
    }

    const coefficients = new Array(columnCount).fill(0);
    const xtxInv = Array.from({ length: columnCount }, () => new Array(columnCount).fill(0));
    for(let pivoted = 0; pivoted < columnCount; pivoted += 1){
      const original = permutation[pivoted];
      coefficients[original] = pivotedCoefficients[pivoted] / columnScales[original];
    }
    for(let pivotedRow = 0; pivotedRow < columnCount; pivotedRow += 1){
      const originalRow = permutation[pivotedRow];
      for(let pivotedCol = 0; pivotedCol < columnCount; pivotedCol += 1){
        const originalCol = permutation[pivotedCol];
        xtxInv[originalRow][originalCol] = covariancePivotedScaled[pivotedRow][pivotedCol]
          / (columnScales[originalRow] * columnScales[originalCol]);
      }
    }
    if(!hasFiniteVector(coefficients) || !hasFiniteMatrix(xtxInv)){
      return { coefficients: null, xtxInv: null, rank, conditionNumber, method: 'qr-pivoted', permutation };
    }
    return { coefficients, xtxInv, rank, conditionNumber, method: 'qr-pivoted', permutation };
  };

  const solveFrequencyLeastSquares = (design, yVals, frequencies = null) => {
    if(!frequencies) return solveLeastSquares(design, yVals.map(value => [value]));
    const roots = frequencies.map(Math.sqrt);
    return solveLeastSquares(design.map((row, index) => row.map(value => value * roots[index])),
      yVals.map((value, index) => [value * roots[index]]));
  };

  const LINEAR_WEIGHT_METHODS = Object.freeze({
    wls:'1/y^2', wls_y:'1/y', wls_y2:'1/y^2', wls_x:'1/x', wls_x2:'1/x^2'
  });
  const fitRelativeRegressionWeights = (points, method) => {
    const key = LINEAR_WEIGHT_METHODS[method];
    if(!key) return points.map(()=>1);
    const axis = key.includes('x') ? 'x' : 'y';
    const magnitudes = points.map(point=>Math.abs(point[axis]));
    let minimum = Infinity;
    for(const value of magnitudes){
      if(!(value > 0) || !Number.isFinite(value)) return null;
      minimum = Math.min(minimum,value);
    }
    const weights = magnitudes.map(value => (minimum/value)**(key.endsWith('^2') ? 2 : 1));
    return weights.every(value => Number.isFinite(value) && value > 0) ? weights : null;
  };

  const huberResidualWeights=(residuals,k=1.345)=>{
    const n=residuals.length;
    if(!n||!residuals.every(Number.isFinite)||!(k>0)||!Number.isFinite(k)) return null;
    const ordered=residuals.map(Math.abs).sort((a,b)=>a-b);
    const middle=Math.floor(n/2);
    const scale=(n%2?ordered[middle]:ordered[middle-1]/2+ordered[middle]/2)/0.6744897501960817;
    if(!Number.isFinite(scale)) return null;
    if(scale===0) return ordered[n-1]===0?residuals.map(()=>1):null;
    return residuals.map(value=>value===0?1:Math.min(1,k*scale/Math.abs(value)));
  };

  // All raw straight-line fits use one conditioned design, including the
  // through-origin model. Relative weights are normalized before accumulation.
  // This compact, serializable numerical basis is the prediction authority
  // for both live and rehydrated fits. Raw coefficients remain for reporting.
  const predictFromBasis=(basis,x)=>{
    if(!basis||!Number.isFinite(x)) return NaN;
    switch(basis.kind){
    case 'scaled-linear': return basis.yOrigin+basis.yScale*(basis.yCenter+basis.slope*((x-basis.xOrigin)/basis.xScale-basis.xCenter));
    case 'centered-linear': return basis.yOrigin+(basis.yCenter+basis.slope*((x-basis.xOrigin)-basis.xCenter));
    case 'scaled-polynomial': return evaluatePolynomial(basis.coefficients,(x-basis.center)/basis.scale);
    case 'lowess': return Shared.scatterLowessModel?.predictFromSamples(basis.samples,x)??NaN;
    case 'log-response': return !basis.logX||x>0?Math.exp(logResponsePrediction(basis,x)):NaN;
    case 'dose-response-4pl':
      return ['log10','raw-concentration'].includes(basis.xScale)
        && Array.isArray(basis.coefficients) && basis.coefficients.length===4
        && basis.coefficients.every(Number.isFinite)
        ? evaluateDoseResponse4PL(fromDoseResponseParamVector(basis.coefficients),transformDoseResponseX(x,basis.xScale))
        : NaN;
    case 'dose-response-5pl':
      return basis.xScale==='log10' && Array.isArray(basis.coefficients)
        && basis.coefficients.length===5 && basis.coefficients.every(Number.isFinite)
        ? evaluateDoseResponse5PL(basis.coefficients,x) : NaN;
    default: return NaN;
    }
  };
  regressionTools.predictFromBasis=predictFromBasis;

  // Preserve the actual admitted design coordinates, not graph extents or
  // raw-scale covariance reconstructed from printed coefficients. The fitted
  // predictionBasis and metrics remain the authorities for mean and SSE/df.
  const LINEAR_PREDICTION_VERSION = 1;
  regressionTools.linearPredictionContractVersion = LINEAR_PREDICTION_VERSION;
  const predictionSupport = points => points.reduce((range, point) => ({
    minX: Math.min(range.minX, point.x), maxX: Math.max(range.maxX, point.x)
  }), {minX: Infinity, maxX: -Infinity});
  const validPredictionGeometry = (geometry,version) =>
    geometry?.version===version
    && Number.isFinite(geometry.support?.minX)&&Number.isFinite(geometry.support?.maxX)
    && geometry.support.minX<geometry.support.maxX
    && Number.isFinite(geometry.alpha)&&geometry.alpha>0&&geometry.alpha<1;
  // Retain the historical linear field and byte-compatible record shape.
  const linearPredictionGeometry = (points, designInverse, alpha) =>
    ({version:LINEAR_PREDICTION_VERSION,support:predictionSupport(points),designInverse,alpha});

  const DOSE_RESPONSE_PREDICTION_VERSION=1;
  const doseResponsePredictionGeometry=(points,alpha)=>({
    kind:'dose-response',version:DOSE_RESPONSE_PREDICTION_VERSION,support:predictionSupport(points),alpha
  });

  const readLinearPrediction = model => {
    const geometry = model?.linearPredictionGeometry;
    const basis = model?.predictionBasis;
    if(model?.ok === false || model?.mode !== 'linear' || model.fitMethod !== 'ols'
      || !validPredictionGeometry(geometry,LINEAR_PREDICTION_VERSION) || basis?.kind !== 'scaled-linear'
      || !['xOrigin','xScale','xCenter','yOrigin','yScale','yCenter','slope'].every(key => Number.isFinite(basis[key]))
      || !(basis.xScale > 0) || !(basis.yScale > 0)) return null;
    return {basis, geometry};
  };

  const readDoseResponsePrediction=model=>{
    const kind=model?.mode==='doseResponse4pl'?'dose-response-4pl'
      :model?.mode==='doseResponse5pl'?'dose-response-5pl':null;
    const basis=model?.predictionBasis,geometry=model?.predictionGeometry;
    if(!kind||model.ok===false||model.diagnosticOnly===true||model.fitMethod!=='ols'
      ||model.metrics?.converged!==true||geometry?.kind!=='dose-response'
      ||!validPredictionGeometry(geometry,DOSE_RESPONSE_PREDICTION_VERSION)
      ||basis?.kind!==kind||!Array.isArray(basis.coefficients)
      ||basis.coefficients.length!==(kind==='dose-response-4pl'?4:5)
      ||!basis.coefficients.every(Number.isFinite)
      ||!Array.isArray(model.coefficients)||model.coefficients.length!==basis.coefficients.length
      ||!model.coefficients.every((value,i)=>value===basis.coefficients[i])
      ||!Number.isFinite(basis.coefficients[1]-basis.coefficients[0])) return null;
    if(kind==='dose-response-4pl'){
      if(!['log10','raw-concentration'].includes(basis.xScale)
        ||(basis.xScale==='raw-concentration'&&geometry.support.minX<0)) return null;
    }else if(basis.xScale!=='log10'||!(basis.coefficients[4]>0)) return null;
    const identification=model.diagnostics?.parameterIdentification;
    if(!['locally-identified','rank-deficient','ill-conditioned','boundary-limited'].includes(identification)) return null;
    const estimateReason=identification!=='locally-identified'?identification
      :model.coefficientStats?.some(row=>!row.derived&&row.estimateStatus==='representative')
        ?'parameter-profile-incomplete':null;
    return {basis,geometry,estimateReason};
  };

  // log(numerator / denominator), with a stable near-equality path and
  // without overflowing or underflowing the quotient of distant plateaus.
  const logPositiveRatio=(numerator,denominator)=>{
    const relative=(numerator-denominator)/denominator;
    return Number.isFinite(relative)&&relative>-1
      ? Math.log1p(relative) : Math.log(numerator)-Math.log(denominator);
  };

  const inverseDoseResponsePoint=(basis,target)=>{
    const [bottom,top,location,hill,asymmetry=1]=basis.coefficients;
    const rawDose=basis.xScale==='raw-concentration';
    if(bottom===top||hill===0){
      const constant=predictFromBasis(basis,rawDose?0:location);
      return {reason:target===constant?'no-unique-inverse':'outside-response-range'};
    }
    if(target<Math.min(bottom,top)||target>Math.max(bottom,top)) return {reason:'outside-response-range'};
    // Zero is a genuine physical concentration, unlike either infinite
    // endpoint on a log10 X axis.
    if(rawDose&&target===(hill>0?bottom:top)) return {x:0};
    if(target===bottom||target===top) return {reason:'asymptote-no-finite-inverse'};

    // q=(Y-Bottom)/(Top-Bottom); log((1-q)/q) avoids loss of
    // precision when q is close to either plateau.
    const logOdds4=logPositiveRatio(Math.abs(top-target),Math.abs(target-bottom));
    let shift;
    if(asymmetry===1) shift=(logOdds4/Math.LN10)/hill;
    else{
      // 5PL: z=-log(q)/asymmetry, log(10^((L-x)h))=log(expm1(z)).
      // softplus(logOdds4)=-log(q). Work in log(z) when z itself
      // is outside the representable range; never clamp the dose.
      const negativeLogQ=softplus(logOdds4);
      const logZ=(negativeLogQ>0?Math.log(negativeLogQ):logOdds4)-Math.log(asymmetry);
      const z=Math.exp(logZ);
      if(Number.isFinite(z)){
        const logOdds=z===0?logZ:z+Math.log(-Math.expm1(-z));
        shift=(logOdds/Math.LN10)/hill;
      }else{
        shift=Math.sign(hill)*Math.exp(logZ-Math.log(Math.LN10)-Math.log(Math.abs(hill)));
      }
    }
    const logX=location-shift;
    return {x:rawDose?concentrationFromLog10(logX):logX};
  };

  // Solve the quadratic inequality A*z²+B*z+C <= 0. Infinity is explicit
  // in the JSON-safe endpoint contract, never a non-finite numeric value.
  const linearConfidenceSet = (a, b, c, toX) => {
    const interval = (lower, upper) => ({
      lower: lower === -Infinity ? '-infinity' : toX(lower),
      upper: upper === Infinity ? '+infinity' : toX(upper)
    });
    const output = (kind, bounds) => {
      const intervals = bounds.map(([lower,upper]) => interval(lower,upper));
      return intervals.every(({lower,upper}) =>
        (lower === '-infinity' || Number.isFinite(lower))
        && (upper === '+infinity' || Number.isFinite(upper)))
        ? {kind,intervals} : {kind:'unavailable',reason:'unrepresentable-confidence-bound',intervals:[]};
    };
    if(![a,b,c].every(Number.isFinite)) return {kind:'unavailable',reason:'nonfinite-confidence-polynomial',intervals:[]};
    const scale = Math.max(Math.abs(a),Math.abs(b),Math.abs(c));
    if(scale === 0) return output('all-real',[[-Infinity,Infinity]]);
    a /= scale; b /= scale; c /= scale;
    if(a === 0){
      if(b === 0) return c <= 0 ? output('all-real',[[-Infinity,Infinity]]) : output('empty',[]);
      const root = -c/b;
      if(!Number.isFinite(root)) return {kind:'unavailable',reason:'unrepresentable-confidence-bound',intervals:[]};
      return output('one-sided',b > 0 ? [[-Infinity,root]] : [[root,Infinity]]);
    }
    const discriminant = b*b - 4*a*c;
    if(discriminant < 0) return a < 0 ? output('all-real',[[-Infinity,Infinity]]) : output('empty',[]);
    if(discriminant === 0){
      if(a < 0) return output('all-real',[[-Infinity,Infinity]]);
      const root = -b/(2*a);
      if(!Number.isFinite(root)) return {kind:'unavailable',reason:'unrepresentable-confidence-bound',intervals:[]};
      return output('bounded',[[root,root]]);
    }
    // Avoid catastrophic cancellation in the small root.
    const q = -0.5*(b + (b < 0 ? -1 : 1)*Math.sqrt(discriminant));
    const roots = [q/a,c/q].sort((x,y)=>x-y);
    if(!roots.every(Number.isFinite)) return {kind:'unavailable',reason:'unrepresentable-confidence-bound',intervals:[]};
    return a > 0 ? output('bounded',[roots]) : output('disjoint',[[-Infinity,roots[0]],[roots[1],Infinity]]);
  };

  // Requests refer to the fitted response unit. A new-observation count is
  // never inferred from standards N or the displayed error bars. Callers
  // must establish independent new observations of that same response unit.
  // This numerical API consumes a verified fit; owner/signature admission
  // belongs to the existing calculation lifecycle, not this pure evaluator.
  const unavailablePrediction=reason=>({status:'unavailable',reason,estimate:null,confidenceSet:null});
  const readPredictionRequest=request=>{
    const direction=request?.direction,target=request?.target,kind=request?.interval??'none';
    if(!['forward','inverse'].includes(direction)||!Number.isFinite(target)
      ||!['none','mean','prediction'].includes(kind)) return {error:'invalid-request'};
    // Only absence means a single new observation. Explicit null represents
    // an unknown count (for example an entered mean with no N).
    const count=Object.hasOwn(request,'newObservationCount')?request.newObservationCount:1;
    if(kind==='prediction'&&count!==null&&(!Number.isSafeInteger(count)||count<1)) return {error:'invalid-observation-count'};
    return {direction,target,kind,count};
  };
  const predictionPointResult=(x,estimate,geometry,request)=>{
    if(!Number.isFinite(x)||!Number.isFinite(estimate)) return unavailablePrediction('unrepresentable-estimate');
    const extrapolated=x<geometry.support.minX||x>geometry.support.maxX;
    if(extrapolated&&request.allowExtrapolation!==true) return unavailablePrediction('outside-fit-support');
    return {status:'ok',estimate,extrapolated,confidenceSet:null,intervalStatus:'not-requested'};
  };
  const predictionWithoutInterval=(result,reason)=>({...result,intervalStatus:'unavailable',intervalReason:reason});

  // Use the ordinary high-precision Student-t kernel. The historical
  // jStat quantile is admitted only during exact pre-fix archive replay.
  const predictionTQuantile=(probability,df)=>Shared.stats.studentTQuantile(probability,df);
  const legacyPredictionTQuantile=(probability,df)=>jStatLib?.studentt?.inv(probability,df);
  const evaluateLinearPrediction = (model, request, quantile) => {
    const {direction,target,kind,count,error:requestError}=readPredictionRequest(request);
    const unavailable=unavailablePrediction;
    if(requestError) return unavailable(requestError);
    const fit = readLinearPrediction(model);
    if(!fit) return unavailable('unsupported-or-unverified-fit');
    const {basis,geometry} = fit;
    const toX = z => basis.xOrigin + basis.xScale*(basis.xCenter+z);
    const toZ = x => (x-basis.xOrigin)/basis.xScale-basis.xCenter;
    const delta = ((target-basis.yOrigin)/basis.yScale)-basis.yCenter;
    if(direction === 'inverse' && basis.slope === 0) return unavailable('no-unique-inverse');
    const x = direction === 'forward' ? target : toX(delta/basis.slope);
    const estimate = direction === 'forward' ? predictFromBasis(basis,x) : x;
    const result=predictionPointResult(x,estimate,geometry,request);
    if(result.status!=='ok'||kind==='none') return result;
    const withoutInterval=reason=>predictionWithoutInterval(result,reason);
    if(kind === 'prediction' && count === null) return withoutInterval('unknown-observation-count');
    const level = request.confidenceLevel ?? (1-geometry.alpha)*100;
    if(!Number.isFinite(level) || !(level > 0 && level < 100)) return unavailable('invalid-confidence-level');
    const df = model.metrics?.residualDf ?? model.metrics?.degreesOfFreedom;
    const sse = model.metrics?.sse;
    const inverse = geometry.designInverse;
    if(model.metrics?.inferenceAvailable !== true || !Number.isSafeInteger(df) || df <= 0
      || !Number.isFinite(sse) || !(sse > 0)
      || !Array.isArray(inverse) || inverse.length !== 2
      || !inverse.every(row=>Array.isArray(row)&&row.length===2&&row.every(Number.isFinite))
      || !(inverse[0][0] > 0) || !(inverse[1][1] > 0)
      || inverse[0][1] !== inverse[1][0]
      || !(Math.abs(inverse[0][1])/Math.sqrt(inverse[0][0])/Math.sqrt(inverse[1][1]) < 1)){
      return withoutInterval('inference-unavailable');
    }
    const critical = quantile(0.5+level/200,df);
    const sigma = Math.sqrt(sse/df);
    if(!Number.isFinite(critical) || !(critical > 0) || !Number.isFinite(sigma) || !(sigma > 0))
      return withoutInterval('inference-unavailable');
    const noise = kind === 'prediction' ? 1/count : 0;
    let confidenceSet;
    if(direction === 'forward'){
      const leverage = designQuadraticForm([1,toZ(x)],inverse);
      const half = critical*sigma*Math.sqrt(leverage+noise);
      const lower = estimate-half, upper = estimate+half;
      if(!(leverage >= 0) || ![lower,upper].every(Number.isFinite)) return withoutInterval('unrepresentable-confidence-bound');
      confidenceSet = {kind:'bounded',intervals:[{lower,upper}]};
    }else{
      // Invert the mean or independent-new-observation interval, not the
      // slope CI. Work in scaled X and Y coordinates, before squaring.
      const error = critical*(sigma/basis.yScale);
      const scale = Math.max(Math.abs(delta),Math.abs(basis.slope),Math.abs(error));
      if(!Number.isFinite(scale) || !(scale > 0)) return withoutInterval('nonfinite-confidence-polynomial');
      const d = delta/scale, slope = basis.slope/scale, variance = (error/scale)**2;
      confidenceSet = linearConfidenceSet(
        slope*slope-variance*inverse[1][1],
        -2*(d*slope+variance*inverse[0][1]),
        d*d-variance*(inverse[0][0]+noise),toX);
      if(confidenceSet.kind === 'unavailable') return withoutInterval(confidenceSet.reason);
    }
    return {...result,intervalStatus:'available',confidenceSet,confidenceLevel:level,
      intervalKind:kind,...(kind==='prediction'?{newObservationCount:count}:{})};
  };
  regressionTools.evaluateLinearPrediction=(model,request)=>evaluateLinearPrediction(model,request,predictionTQuantile);

  // Display sampling is independent of the model's scientific/report domain.
  // An explicit fitted policy uses the admitted observations' actual support,
  // not the range of all raw observations or the interval report's lattice.
  // Only the verified ordinary linear OLS predictor is admitted here.
  regressionTools.sampleLinearDisplaySupport=(model,{mode,axisDomain,customDomain,sampleCount=120}={})=>{
    const fit=readLinearPrediction(model);
    if(!fit||!Number.isSafeInteger(sampleCount)||sampleCount<2||sampleCount>2000) return null;
    const domain=mode==='fitted'?fit.geometry.support
      :mode==='axis'?axisDomain:mode==='custom'?customDomain:null;
    const minX=domain?.minX,maxX=domain?.maxX;
    if(!Number.isFinite(minX)||!Number.isFinite(maxX)||!(minX<maxX)
      ||!Number.isFinite(maxX-minX)) return null;
    const alpha=model.intervals?.alpha;
    const hasIntervals=Number.isFinite(alpha)&&alpha>0&&alpha<1;
    const confidenceLevel=hasIntervals?(1-alpha)*100:null;
    // All samples of this model use the same critical value. Reuse the
    // existing evaluator, with its quantile computed at most once.
    let critical;
    const quantile=(probability,df)=>critical??=predictionTQuantile(probability,df);
    const samples=[];
    for(let i=0;i<sampleCount;i++){
      const x=i===sampleCount-1?maxX:minX+(maxX-minX)*(i/(sampleCount-1));
      const y=predictFromBasis(fit.basis,x);
      const sample={x,y};
      if(hasIntervals){
        const request={direction:'forward',target:x,confidenceLevel,allowExtrapolation:mode!=='fitted'};
        for(const [interval,low,high] of [['mean','ciLow','ciHigh'],['prediction','piLow','piHigh']]){
          const result=evaluateLinearPrediction(model,{...request,interval,
            ...(interval==='prediction'?{newObservationCount:1}:{})},quantile);
          const bounds=result.intervalStatus==='available'&&result.confidenceSet?.kind==='bounded'
            ?result.confidenceSet.intervals[0]:null;
          if(bounds){sample[low]=bounds.lower;sample[high]=bounds.upper;}
        }
      }
      samples.push(sample);
    }
    return {domain:{minX,maxX},samples};
  };

  // The actual fitted covariance is in physical coefficient coordinates.
  // Factor the free-parameter correlation matrix, not the differently scaled
  // raw covariance, to verify positive definiteness and compute g'Cov g
  // without cancellation. Explicitly fixed coordinates have exact zero rows.
  const factorDoseResponseCovariance=(covariance,size,freeCount=null)=>{
    if(!Array.isArray(covariance)||covariance.length!==size
      ||!covariance.every(row=>Array.isArray(row)&&row.length===size&&row.every(Number.isFinite))) return null;
    const free=[],scales=[];
    for(let i=0;i<size;i++){
      const variance=covariance[i][i];
      if(variance<0) return null;
      if(variance===0){
        if(covariance[i].some(value=>value!==0)||covariance.some(row=>row[i]!==0)) return null;
      }else{free.push(i);scales.push(Math.sqrt(variance));}
    }
    if(freeCount!==null&&free.length!==freeCount) return null;
    const lower=free.map(()=>Array(free.length).fill(0));
    for(let i=0;i<free.length;i++){
      for(let j=0;j<=i;j++){
        const a=covariance[free[i]][free[j]]/scales[i]/scales[j];
        const b=covariance[free[j]][free[i]]/scales[i]/scales[j];
        if(!Number.isFinite(a)||!Number.isFinite(b)||Math.abs(a-b)>64*Number.EPSILON*Math.max(1,Math.abs(a),Math.abs(b))) return null;
        let v=i===j?1:(a+b)/2;
        for(let k=0;k<j;k++) v-=lower[i][k]*lower[j][k];
        if(i===j){
          if(!(v>0)) return null;
          lower[i][j]=Math.sqrt(v);
        }else lower[i][j]=v/lower[j][j];
      }
    }
    const standardError=gradient=>{
      if(!Array.isArray(gradient)||gradient.length!==size||!gradient.every(Number.isFinite)) return NaN;
      const scaled=free.map((index,i)=>gradient[index]*scales[i]);
      const projected=free.map((_,j)=>scaled.reduce((sum,value,i)=>sum+value*lower[i][j],0));
      return Math.hypot(...projected);
    };
    return {standardError,free,scales,lower};
  };

  const readDoseResponseLocalInference=(model,fit)=>{
    const metrics=model.metrics;
    const {sampleSize,parameterCount,sse}=metrics;
    if(fit.estimateReason||metrics.inferenceAvailable!==true
      ||!Number.isSafeInteger(sampleSize)||!Number.isSafeInteger(parameterCount)||parameterCount<1
      ||parameterCount>fit.basis.coefficients.length||!(sampleSize>parameterCount)
      ||!Number.isFinite(sse)||!(sse>0)) return null;
    const df=sampleSize-parameterCount;
    if((metrics.residualDf!=null&&metrics.residualDf!==df)
      ||(metrics.degreesOfFreedom!=null&&metrics.degreesOfFreedom!==df)
      ||model.diagnostics?.jacobianRank!==parameterCount) return null;
    const factor=factorDoseResponseCovariance(model.coefficientCovariance,fit.basis.coefficients.length,parameterCount);
    const sigma=Math.sqrt(sse/df);
    return factor&&Number.isFinite(sigma)&&sigma>0?{df,sigma,...factor}:null;
  };

  // Invert the entire local-Jacobian t band, not a local inverse
  // derivative or a finite X grid. The fitted response fraction q is a
  // bijective coordinate on the monotone curve, compactifying both tails.
  // Bounds below are conservative floating-point range enclosures; a
  // subdivision is accepted only with definite sign or monotonicity.
  // Tangencies, unresolved endpoint equalities and nonrepresentable bounds
  // remain explicitly unavailable rather than becoming false finite CIs.
  const invertDoseResponseInterval=(basis,target,inference,critical,noise)=>{
    const unavailable=reason=>({kind:'unavailable',reason,intervals:[]});
    const unresolved=()=>unavailable('nonlinear-confidence-set-unresolved');
    const [bottom,top,location,hill,asymmetry=1]=basis.coefficients;
    const span=top-bottom,scale=Math.max(Math.abs(span),Math.abs(target-bottom),noise);
    if(!(scale>0)||!Number.isFinite(scale)||hill===0||!(asymmetry>0)) return unresolved();
    const k=1/asymmetry,s=span/scale,d=(target-bottom)/scale,invScale=1/scale;
    const cLocation=-s*asymmetry*hill*Math.LN10,cHill=-s*asymmetry/hill,cAsym=s*k;
    const error=critical*(noise/scale);
    if(![k,s,d,invScale,cLocation,cHill,cAsym,error].every(Number.isFinite)||!(k>0)) return unresolved();
    const {free,scales,lower}=inference;
    const entire=[-Infinity,Infinity],zero=[0,0],point=value=>[value,value];
    const valid=range=>range.every(Number.isFinite)&&range[0]<=range[1];
    const bound=(a,b)=>{
      if(!Number.isFinite(a)||!Number.isFinite(b)||a>b) return entire;
      const padding=16*Number.EPSILON*Math.max(Math.abs(a),Math.abs(b))+Number.MIN_VALUE;
      return [a-padding,b+padding];
    };
    const add=(a,b)=>bound(a[0]+b[0],a[1]+b[1]);
    const mul=(a,b)=>{
      if((a[0]===0&&a[1]===0)||(b[0]===0&&b[1]===0)) return zero;
      const v=[a[0]*b[0],a[0]*b[1],a[1]*b[0],a[1]*b[1]];
      return bound(Math.min(...v),Math.max(...v));
    };
    const times=(a,c)=>c===0?zero:mul(a,point(c));
    const sub=(a,b)=>add(a,times(b,-1));
    const square=a=>{
      const lo=a[0]<=0&&a[1]>=0?0:Math.min(a[0]**2,a[1]**2);
      const hi=Math.max(a[0]**2,a[1]**2);
      const r=bound(lo,hi);return [Math.max(0,r[0]),r[1]];
    };
    const unit=r=>[Math.max(0,r[0]),Math.min(1,r[1])];
    const log=r=>r[0]>0?bound(Math.log(r[0]),Math.log(r[1])):entire;
    const xlogx=x=>x===0?0:x*Math.log(x);
    const xlogxRange=r=>{
      const a=xlogx(r[0]),b=xlogx(r[1]),m=1/Math.E;
      return bound(r[0]<=m&&r[1]>=m?-m:Math.min(a,b),Math.max(a,b));
    };
    const sum=values=>values.reduce(add,zero);
    // u is the underlying logistic fraction; q=u^a. The physical gradient
    // uses q(1-u), q(1-u) log((1-u)/u), and q log(q)/a. x log x
    // has a finite known extremum and limit, including at both tails.
    const logistic=q=>{
      const logU=q===0?-Infinity:k*Math.log(q);
      return [Math.exp(logU),-Math.expm1(logU)];
    };
    const enclose=(a,b,derivative=false)=>{
      const q=[a,b],left=logistic(a),right=logistic(b);
      const u=unit(bound(left[0],right[0])),v=unit(bound(right[1],left[1]));
      const p=mul(q,v),qlog=xlogxRange(q),vlog=xlogxRange(v);
      const gradient=[times(sub(point(1),q),invScale),times(q,invScale),times(p,cLocation),
        times(sub(mul(q,vlog),times(mul(v,qlog),k)),cHill)];
      if(basis.coefficients.length===5) gradient.push(times(qlog,cAsym));
      const project=g=>free.map((_,j)=>times(sum(free.map((index,i)=>
        times(times(g[index],scales[i]),lower[i][j]))),critical));
      const projected=project(gradient),residual=sub(point(d),times(q,s));
      if(!valid(residual)||!projected.every(valid)) return entire;
      if(!derivative) return sub(sub(square(residual),sum(projected.map(square))),square(point(error)));
      if(!(a>0&&b<1&&v[0]>0)) return entire;
      // p'=v-u/a and (log((1-u)/u))'=-1/(a*p). The product
      // derivative is p'*log((1-u)/u)-1/a, without a singular division.
      const pPrime=sub(v,times(u,k)),logOdds=sub(log(v),times(log(q),k));
      const gradientPrime=[point(-invScale),point(invScale),times(pPrime,cLocation),
        times(sub(mul(pPrime,logOdds),point(k)),cHill)];
      if(gradient.length===5) gradientPrime.push(times(add(log(q),point(1)),cAsym));
      const prime=project(gradientPrime);
      if(!prime.every(valid)) return entire;
      return sub(times(residual,-s),sum(projected.map((r,j)=>mul(r,prime[j]))));
    };
    const sign=r=>valid(r)?r[0]>0?1:r[1]<0?-1:0:0;
    const at=q=>sign(enclose(q,q));
    const first=at(0),last=at(1);
    if(!first||!last) return unresolved();
    const toLogX=q=>{
      if(q===0) return hill>0?-Infinity:Infinity;
      if(q===1) return hill>0?Infinity:-Infinity;
      const l=k*Math.log(q),logOdds=Math.log(-Math.expm1(l))-l;
      return location-(logOdds/Math.LN10)/hill;
    };
    // Retain a sign-changing bracket. A numerical equality does not prove
    // a root; try alternative interior probes rather than discarding it.
    const split=(a,b)=>{
      for(const ratio of [.5,.375,.625,.25,.75]){
        const q=a+(b-a)*ratio;
        if(!(q>a&&q<b)) continue;
        const value=at(q);
        if(value) return {q,sign:value};
      }
      return null;
    };
    const refine=(a,b,leftSign)=>{
      for(let iteration=0;iteration<160;iteration++){
        const l=toLogX(a),r=toLogX(b);
        if(a>0&&b<1&&Number.isFinite(l)&&Number.isFinite(r)
          &&Math.abs(l-r)<=1e-10*Math.max(1,Math.abs(l),Math.abs(r))){
          return {q:a+(b-a)/2,logX:l/2+r/2};
        }
        const middle=split(a,b);
        if(!middle) return null;
        if(middle.sign===leftSign) a=middle.q;else b=middle.q;
      }
      return null;
    };
    const pending=[{a:0,b:1,left:first,right:last,depth:0}],roots=[];
    let examined=0;
    while(pending.length){
      if(++examined>16384) return unresolved();
      const {a,b,left,right,depth}=pending.pop();
      const enclosed=sign(enclose(a,b));
      if(enclosed){
        if(left!==enclosed||right!==enclosed) return unresolved();
        continue;
      }
      if(sign(enclose(a,b,true))){
        if(left!==right){
          const root=refine(a,b,left);
          if(!root) return unresolved();
          roots.push(root);
        }
        continue;
      }
      if(depth>=100) return unresolved();
      const middle=split(a,b);
      if(!middle) return unresolved();
      pending.push({a:middle.q,b,left:middle.sign,right,depth:depth+1},
        {a,b:middle.q,left,right:middle.sign,depth:depth+1});
    }
    roots.sort((a,b)=>a.q-b.q);
    const intervals=[],ends=[{q:0,logX:toLogX(0)},...roots,{q:1,logX:toLogX(1)}];
    const raw=basis.xScale==='raw-concentration';
    const physical=logX=>logX===-Infinity?(raw?0:'-infinity'):logX===Infinity?'+infinity'
      :raw?concentrationFromLog10(logX):logX;
    let state=first;
    for(let i=0;i<ends.length-1;i++){
      if(state<0){
        const [l,r]=hill>0?[ends[i],ends[i+1]]:[ends[i+1],ends[i]];
        const lowerBound=physical(l.logX),upperBound=physical(r.logX);
        if(!(lowerBound==='-infinity'||Number.isFinite(lowerBound))
          ||!(upperBound==='+infinity'||Number.isFinite(upperBound))
          ||(Number.isFinite(lowerBound)&&Number.isFinite(upperBound)&&!(upperBound>lowerBound)))
          return unavailable('unrepresentable-confidence-bound');
        intervals.push({lower:lowerBound,upper:upperBound});
      }
      if(i<roots.length) state=-state;
    }
    if(state!==last) return unresolved();
    if(hill<0) intervals.reverse();
    const kind=intervals.length===0?'empty':intervals.length>1?'disjoint'
      :!roots.length?(raw?'all-domain':'all-real')
        :intervals[0].lower==='-infinity'||intervals[0].upper==='+infinity'?'one-sided':'bounded';
    return {kind,intervals};
  };

  const evaluateDoseResponsePrediction=(model,request)=>{
    const {direction,target,kind,count,error}=readPredictionRequest(request);
    if(error) return unavailablePrediction(error);
    const fit=readDoseResponsePrediction(model);
    if(!fit) return unavailablePrediction('unsupported-or-unverified-fit');
    const {basis,geometry,estimateReason}=fit;
    let x=target;
    if(direction==='inverse'){
      const inverse=inverseDoseResponsePoint(basis,target);
      if(inverse.reason) return unavailablePrediction(inverse.reason);
      x=inverse.x;
    }else if(basis.xScale==='raw-concentration'&&x<0) return unavailablePrediction('outside-model-domain');
    const point=predictionPointResult(x,direction==='forward'?predictFromBasis(basis,x):x,geometry,request);
    if(point.status!=='ok') return point;
    const result=estimateReason?{...point,estimateStatus:'representative',estimateReason}:point;
    if(kind==='none') return result;
    if(kind==='prediction'&&count===null) return predictionWithoutInterval(result,'unknown-observation-count');
    const level=request.confidenceLevel??(1-geometry.alpha)*100;
    if(!Number.isFinite(level)||!(level>0&&level<100)) return unavailablePrediction('invalid-confidence-level');
    const inference=readDoseResponseLocalInference(model,fit);
    if(!inference) return predictionWithoutInterval(result,'inference-unavailable');
    const critical=jStatLib?.studentt?.inv(0.5+level/200,inference.df);
    const noise=kind==='prediction'?inference.sigma/Math.sqrt(count):0;
    if(!Number.isFinite(critical)||!(critical>0))
      return predictionWithoutInterval(result,'inference-unavailable');
    let confidenceSet,intervalMethod;
    if(direction==='inverse'){
      confidenceSet=invertDoseResponseInterval(basis,target,inference,critical,noise);
      if(confidenceSet.kind==='unavailable') return predictionWithoutInterval(result,confidenceSet.reason);
      intervalMethod='local-jacobian-t-inversion';
    }else{
      const gradient=doseResponseParameterGradient(basis.coefficients,transformDoseResponseX(x,basis.xScale));
      const half=critical*Math.hypot(inference.standardError(gradient),noise);
      const lower=result.estimate-half,upper=result.estimate+half;
      if(![lower,upper].every(Number.isFinite))
        return predictionWithoutInterval(result,'unrepresentable-confidence-bound');
      confidenceSet={kind:'bounded',intervals:[{lower,upper}]};
      intervalMethod='local-jacobian-t';
    }
    return {...result,intervalStatus:'available',confidenceSet,
      confidenceLevel:level,intervalKind:kind,intervalMethod,
      ...(kind==='prediction'?{newObservationCount:count}:{})};
  };

  regressionTools.evaluateXYPrediction=(model,request)=>
    ['doseResponse4pl','doseResponse5pl'].includes(model?.mode)
      ? evaluateDoseResponsePrediction(model,request)
      : regressionTools.evaluateLinearPrediction(model,request);

  // A prediction fit key uses physical source identities, not the ordinary
  // report's captions, positional series indices or graph presentation.
  // The caller supplies the actual admitted observation collection and
  // effective estimator options. Source revision is a separate witness.
  const xyPhysicalId = id => Number.isSafeInteger(id) && id >= 0;
  const xyUniqueIds = ids => Array.isArray(ids) && ids.length > 0
    && ids.every(xyPhysicalId) && new Set(ids).size === ids.length;
  const sameXYIds = (left,right) => left.length===right.length && left.every((id,i)=>id===right[i]);
  const xyDatasetRoles = (dataset, kind) => {
    if(!dataset || typeof dataset.sourceIdentity!=='string' || !dataset.sourceIdentity
      || !Number.isSafeInteger(dataset.sourceRevision) || dataset.sourceRevision<0
      || !xyUniqueIds(dataset.columnIds) || !xyUniqueIds(dataset.xColumnIds)
      || dataset.columnIds.some(id=>dataset.xColumnIds.includes(id))) return null;
    const ids=kind==='raw'?dataset.columnIds.slice().sort((a,b)=>a-b):dataset.columnIds;
    return dataset.datasetId===JSON.stringify(['xy-source-dataset-v1',dataset.sourceIdentity,kind,ids])
      ? ids : null;
  };
  // The reference descriptor has already been validated at the series
  // boundary. Live observations normally share that immutable descriptor.
  const sameXYDataset = (left,right,kind) => left===right || (!!xyDatasetRoles(left,kind)
    && left.datasetId===right.datasetId && left.sourceIdentity===right.sourceIdentity
    && left.sourceRevision===right.sourceRevision
    && sameXYIds(left.columnIds,right.columnIds) && sameXYIds(left.xColumnIds,right.xColumnIds));
  const xyPhysicalBinding = (binding,dataset,{allowMissingX=false}={}) => {
    if(!binding || !xyPhysicalId(binding.rowId) || !xyUniqueIds(binding.columnIds)
      || !binding.columnIds.every(id=>dataset.columnIds.includes(id))
      || !Array.isArray(binding.xColumnIds)
      || (!binding.xColumnIds.length ? !allowMissingX : !xyUniqueIds(binding.xColumnIds))
      || !binding.xColumnIds.every(id=>dataset.xColumnIds.includes(id))) return null;
    return [binding.rowId,binding.xColumnIds,binding.columnIds];
  };

  const isDoseResponseFit=mode=>['doseResponse4pl','doseResponse5pl'].includes(mode);
  const supportsXYFitIdentityMode=mode=>mode==='linear'||isDoseResponseFit(mode);
  const supportsOrdinaryDoseResponseFitOptions=(fitSpec,options)=>
    (!fitSpec.globalFit||fitSpec.globalFit.enabled===false)
    &&!['maxIterations','tolerance','lambda','weights'].some(key=>options[key]!=null)
    &&options.skipInference!==true;
  // Actual ordinary failed or descriptive-only nonlinear outcomes are
  // explicit unavailable estimates. Successful results still require the
  // exact estimator-issued fit proof; absence of a proof is never failure.
  const estimatedXYPredictionModel=(model,mode)=>{
    if(!model||model.ok===false) return null;
    if(isDoseResponseFit(mode)&&model.mode===mode&&model.fitMethod==='ols'
      &&(model.diagnosticOnly===true||model.available===false||model.metrics?.converged===false)) return null;
    return model;
  };
  const readAdmittedXYFit=(model,admission)=>model?.mode===admission?.mode
    && (admission.inputKind==='entered-summary-moments-v1')===(model.inputKind==='entered-summary-moments-v1')
    && (isDoseResponseFit(model.mode)?readDoseResponsePrediction(model):readLinearPrediction(model));

  regressionTools.buildXYFitIdentity = ({dataset,points,inputKind='raw',observationUnit,
    mode,method,alpha,curveAlpha,range=null,estimatorIdentity=null}) => {
    const kind=inputKind==='entered-summary-moments-v1'?'summary':inputKind==='raw'?'raw':null;
    const roles=kind&&xyDatasetRoles(dataset,kind);
    if(!roles || !supportsXYFitIdentityMode(mode) || method!=='ols'
      || (mode!=='linear'&&(typeof estimatorIdentity!=='string'||!estimatorIdentity))
      || !['individual','mean'].includes(observationUnit)
      || !Number.isFinite(alpha) || alpha<=0 || alpha>=1
      || !Number.isFinite(curveAlpha) || curveAlpha<=0 || curveAlpha>=1
      || !Array.isArray(points) || !points.length) return null;
    const min=range?.minX??null,max=range?.maxX??null;
    if((min!==null&&!Number.isFinite(min))||(max!==null&&!Number.isFinite(max))
      ||(min!==null&&max!==null&&min>max)) return null;
    const rows=[],seen=new Set();
    for(const point of points){
      if(!point || !sameXYDataset(point.sourceDataset,dataset,kind)
        || !Number.isFinite(point.x) || !Number.isFinite(point.y)
        || (min!==null&&point.x<min) || (max!==null&&point.x>max)) return null;
      const identity=xyPhysicalBinding(point.sourceBinding,dataset);
      if(!identity) return null;
      // A mean/summary contributes once per physical row. Individual
      // responses contribute once per row and response slot, regardless of
      // whether a conflicting caller supplied different X-role metadata.
      const key=JSON.stringify(kind==='summary'||observationUnit==='mean'
        ? [identity[0]] : [identity[0],identity[2][0]]);
      if(seen.has(key)) return null;
      seen.add(key);
      if(kind==='summary'){
        const moments=point.moments;
        if(!moments || moments.mean!==point.y || !sameXYIds(identity[2],roles)
          || (observationUnit==='individual'&&(!Number.isSafeInteger(moments.n)||moments.n<1
            ||!Number.isFinite(moments.M2)||moments.M2<0||(moments.n===1&&moments.M2!==0)))) return null;
        rows.push([...identity,point.x,point.y,...(observationUnit==='individual'?[moments.n,moments.M2]:[])]);
      }else{
        if(observationUnit==='individual'&&identity[2].length!==1) return null;
        rows.push([...identity,point.x,point.y]);
      }
    }
    // Retain the exact established linear signature for existing archives.
    const version=mode==='linear'?['xy-linear-fit-v1',LINEAR_PREDICTION_VERSION]
      :['xy-dose-response-fit-v1',DOSE_RESPONSE_PREDICTION_VERSION];
    const fitSignature=JSON.stringify([...version,
      regressionTools.resultContractVersion(mode),dataset.datasetId,dataset.xColumnIds,
      inputKind,observationUnit,mode,method,alpha,curveAlpha,min,max,
      ...(mode==='linear'?[]:[estimatorIdentity]),rows]);
    return {datasetId:dataset.datasetId,sourceIdentity:dataset.sourceIdentity,
      sourceRevision:dataset.sourceRevision,fitSignature};
  };

  // Bind the numerical proof at the estimator's actual admission boundary.
  // The fit identity is scientific; the runtime reuse key also accounts for
  // returned presentation/domain metadata and range-filtering warnings.
  function prepareXYFit(points, {inputKind='raw',observationUnit,mode,method,
    alpha,curveAlpha,fitSpec,domain,totalCount,estimatorOptions={},migrated=false}){
    if(!supportsXYFitIdentityMode(mode)||method!=='ols'||!['individual','mean'].includes(observationUnit)) return null;
    let estimatorIdentity=null;
    if(isDoseResponseFit(mode)){
      // The independent ordinary OLS fit owns this cache. Shared-parameter
      // or explicitly tuned optimizers need their own scientific admission
      // contract, not an alias of the ordinary fit.
      if(!supportsOrdinaryDoseResponseFitOptions(fitSpec.raw,estimatorOptions)) return null;
      estimatorIdentity=encodeXYFitData({spec:fitSpec.raw,xScale:fitSpec.xScale});
    }
    const identity=regressionTools.buildXYFitIdentity({dataset:points[0]?.sourceDataset,
      points,inputKind,observationUnit,mode,method,alpha,curveAlpha,estimatorIdentity,range:{
        minX:Number.isFinite(fitSpec.range?.minX)?fitSpec.range.minX:null,
        maxX:Number.isFinite(fitSpec.range?.maxX)?fitSpec.range.maxX:null
      }});
    const key=mode==='linear'?JSON.stringify([domain,totalCount,fitSpec.raw])
      :JSON.stringify([domain,totalCount,estimatorIdentity,migrated===true]);
    return identity ? {identity,key,points,mode,inputKind} : null;
  }

  // This is a bounded, owner-local estimator cache, not a result scheduler.
  // Only verified fitted numerical results are retained. The stored model
  // is never handed out directly, and no closure over a previous owner or
  // observation matrix survives in its canonical snapshot.
  function copyXYFitData(value){
    if(Array.isArray(value)) return value.map(copyXYFitData);
    if(value!==null&&typeof value==='object'){
      return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,copyXYFitData(item)]));
    }
    if(typeof value==='function') throw new TypeError('Unexpected function in XY fit data.');
    return value;
  }

  const xyFitCacheStores=new WeakMap();
  const xyFitCacheCapacity=32;

  function createXYFitCache(seed){
    const entries=new Map(seed);
    let hits=0,misses=0,revision=0;
    function store(admission,data){
      const id=admission.identity.datasetId;
      entries.delete(id);
      entries.set(id,{key:admission.key,fitSignature:admission.identity.fitSignature,model:copyXYFitData(data)});
      while(entries.size>xyFitCacheCapacity) entries.delete(entries.keys().next().value);
      revision++;
    }
    const matches=(admission,entry)=>!!admission&&!!entry&&entry.key===admission.key
      &&entry.fitSignature===admission.identity.fitSignature;
    const cache=Object.freeze({
      lookup(admission){
        if(!admission) return null;
        const id=admission.identity.datasetId;
        const entry=entries.get(id);
        if(!matches(admission,entry)||!readAdmittedXYFit(entry.model,admission)){misses++;return null;}
        hits++;
        entries.delete(id);entries.set(id,entry);
        const model=copyXYFitData(entry.model);
        model.xyFitIdentity={...admission.identity};
        const basis=copyXYFitData(model.predictionBasis);
        model.predict=x=>predictFromBasis(basis,x);
        // Only raw linear predictions have the established exact sequence
        // reconstruction contract. Preserve the actual nonlinear estimator
        // vector (4PL can order its observations by concentration).
        if(model.mode==='linear'&&admission.inputKind==='raw') model.predictions=admission.points.map(p=>model.predict(p.x));
        return model;
      },
      remember(admission,model){
        if(!admission||!readAdmittedXYFit(model,admission)) return;
        const {predict:_predict,xyFitIdentity:_identity,...data}=model;
        if(model.mode==='linear'&&admission.inputKind==='raw') delete data.predictions;
        store(admission,data);
      },
      // Live worker transport only. This is not an archive admission API:
      // call only with a result produced by the trusted current worker job.
      exportLiveTransfer(admission){
        const entry=admission&&entries.get(admission.identity.datasetId);
        return matches(admission,entry)?{key:entry.key,identity:{...admission.identity},
          model:copyXYFitData(entry.model)}:null;
      },
      acceptLiveTransfer(admission,transfer){
        if(!admission||!transfer||transfer.key!==admission.key
          ||transfer.identity?.datasetId!==admission.identity.datasetId
          ||transfer.identity.sourceIdentity!==admission.identity.sourceIdentity
          ||transfer.identity.sourceRevision!==admission.identity.sourceRevision
          ||transfer.identity.fitSignature!==admission.identity.fitSignature
          ||admission.inputKind!=='raw'||!readAdmittedXYFit(transfer.model,admission)) return false;
        store(admission,transfer.model);
        return true;
      },
      revision:()=>revision,
      stats:()=>({hits,misses,size:entries.size}),
      preparePublication(){
        // Numerical entries are privately owned, immutable snapshots. Share
        // them with a calculation-local working cache, not with another owner.
        const baseline=new Map(entries);
        const working=createXYFitCache(baseline);
        let consumed=false;
        return Object.freeze({
          cache:working,
          isCurrent:()=>!consumed,
          install(){
            if(consumed) return false;
            consumed=true;
            const staged=xyFitCacheSnapshots.get(working)();
            for(const [id,entry] of staged){
              if(baseline.get(id)===entry) continue;
              entries.delete(id);entries.set(id,entry);revision++;
            }
            while(entries.size>xyFitCacheCapacity) entries.delete(entries.keys().next().value);
            const counters=working.stats();
            hits+=counters.hits;misses+=counters.misses;
            return true;
          }
        });
      }
    });
    xyFitCacheStores.set(cache,store);
    xyFitCacheSnapshots.set(cache,()=>new Map(entries));
    return cache;
  }
  const xyFitCacheSnapshots=new WeakMap();
  regressionTools.createXYFitCache = () => createXYFitCache();

  regressionTools.ownerXYFitCache = owner => {
    if(!owner?.tabId||!owner.cache) return null;
    return owner.cache.xyFit ||= regressionTools.createXYFitCache();
  };

  const ownerFitPublications=new WeakMap();
  regressionTools.prepareOwnerXYFitPublication = owner => {
    const base=regressionTools.ownerXYFitCache(owner);
    if(!base) return null;
    const prepared=base.preparePublication();
    const publication=Object.freeze({
      cache:prepared.cache,
      isCurrent:()=>owner.cache.xyFit===base&&prepared.isCurrent(),
      install(){
        return publication.isCurrent()&&prepared.install();
      }
    });
    ownerFitPublications.set(publication,owner);
    return publication;
  };
  regressionTools.getOwnerXYFitPublicationCache = (owner,publication) =>
    publication==null ? owner?.cache?.xyFit
      : ownerFitPublications.get(publication)===owner&&publication.isCurrent()?publication.cache:null;

  function completeXYFit(model,admission,cache){
    if(admission&&readAdmittedXYFit(model,admission)){
      model.xyFitIdentity={...admission.identity};
      cache?.remember(admission,model);
    }
    return model;
  }

  // One pure request/result contract for ordinary XY regression consumers.
  // Owners supply already admitted fit signatures, source revision witnesses
  // and exact dataset identities. This layer neither fits nor resolves tabs.
  const XY_PREDICTION_REPORT_VERSION = 1;
  regressionTools.xyPredictionReportVersion = XY_PREDICTION_REPORT_VERSION;
  const validPredictionId = id => (typeof id==='string' && id.length>0 && id.trim()===id)
    || (Number.isSafeInteger(id) && id>=0);
  const predictionIntervals = ['none','mean','prediction'];
  const predictionDirections = ['forward','inverse'];
  const predictionRecord = value => value && typeof value==='object' && !Array.isArray(value);
  const validPredictionCount = value => value===null || (Number.isSafeInteger(value)&&value>0);
  const predictionBoolean = (source,key) => {
    if(!Object.hasOwn(source,key)) return false;
    if(typeof source[key]!=='boolean') throw new TypeError('Invalid prediction setting: '+key);
    return source[key];
  };

  regressionTools.normalizeXYPredictionSettings = value => {
    const source = value===undefined ? {} : value;
    if(!predictionRecord(source) || (Object.hasOwn(source,'version')&&source.version!==XY_PREDICTION_REPORT_VERSION))
      throw new TypeError('Unsupported XY prediction settings.');
    const interval = key => {
      const kind=Object.hasOwn(source,key)?source[key]:'none';
      if(!predictionIntervals.includes(kind)) throw new TypeError('Invalid prediction interval: '+key);
      return kind;
    };
    // Omit inherited overrides from the canonical settings and signature.
    // Historical archives therefore retain their exact prediction identity.
    const unknownInterval = key => {
      if(!Object.hasOwn(source,key)||source[key]===null) return null;
      return interval(key);
    };
    const unknownForwardInterval=unknownInterval('unknownForwardInterval');
    const unknownInverseInterval=unknownInterval('unknownInverseInterval');
    const datasetIds=Object.hasOwn(source,'datasetIds')?source.datasetIds:null;
    if(datasetIds!==null&&(!Array.isArray(datasetIds)||!datasetIds.every(validPredictionId)
      ||new Set(datasetIds).size!==datasetIds.length)) throw new TypeError('Invalid prediction dataset selection.');
    const targets=Object.hasOwn(source,'targets')?source.targets:[];
    if(!Array.isArray(targets)) throw new TypeError('Invalid prediction targets.');
    const ids=new Set();
    const normalizedTargets=targets.map(target=>{
      if(!predictionRecord(target)||!validPredictionId(target.id)||ids.has(target.id)
        ||!predictionDirections.includes(target.direction)||!Number.isFinite(target.target))
        throw new TypeError('Invalid or duplicate prediction target.');
      ids.add(target.id);
      const count=Object.hasOwn(target,'newObservationCount')?target.newObservationCount:1;
      if(!validPredictionCount(count)) throw new TypeError('Invalid prediction observation count.');
      return {id:target.id,direction:target.direction,target:target.target,newObservationCount:count};
    });
    const level=Object.hasOwn(source,'confidenceLevel')?source.confidenceLevel:null;
    if(level!==null&&(!Number.isFinite(level)||!(level>0&&level<100))) throw new TypeError('Invalid prediction confidence level.');
    return {version:XY_PREDICTION_REPORT_VERSION,enabled:predictionBoolean(source,'enabled'),
      includeUnknowns:predictionBoolean(source,'includeUnknowns'),datasetIds:datasetIds===null?null:datasetIds.slice(),
      targets:normalizedTargets,forwardInterval:interval('forwardInterval'),inverseInterval:interval('inverseInterval'),
      confidenceLevel:level,allowExtrapolation:predictionBoolean(source,'allowExtrapolation'),
      ...(unknownForwardInterval===null?{}:{unknownForwardInterval}),
      ...(unknownInverseInterval===null?{}:{unknownInverseInterval})};
  };

  // Preferences belong to one graph owner. Normalize at hydration and copy
  // nested requests so duplicate/sibling owners never share mutable settings.
  regressionTools.normalizeXYPredictionPreferences = source => ({
    predictionSettings:regressionTools.normalizeXYPredictionSettings(source?.predictionSettings),
    predictionExpanded:source?.predictionExpanded===true,
    predictionShowIdentities:source?.predictionShowIdentities===true
  });

  // A disclosure is presentation state. Request settings only affect the
  // report unless they change admission of unknown samples to the analysis.
  regressionTools.classifyXYPredictionPreferenceChange = (previous,next) => {
    const before=regressionTools.normalizeXYPredictionPreferences(previous);
    const after=regressionTools.normalizeXYPredictionPreferences(next);
    if(JSON.stringify(before)===JSON.stringify(after)) return 'none';
    const a=before.predictionSettings,b=after.predictionSettings;
    if(JSON.stringify(a)===JSON.stringify(b)) return 'presentation';
    return (a.enabled&&a.includeUnknowns)!==(b.enabled&&b.includeUnknowns)?'scientific':'report';
  };

  // Canonical XY mutation domains. These are payload semantics, not widget
  // names or caller-supplied exemptions. Unknown fields remain scientific.
  // In particular log policy, source identities, grouping, thresholds,
  // observation settings, inference and forecast remain in the fit dependency.
  const xyAppearanceFields = Object.freeze([
    'title','xLabel','yLabel','zLabel','axisLabelInference','axisLabelModes','rotation',
    'dotSize','dotSizeOverrideEnabled','dotSizeOverrideRaw','markerSizePolicy',
    'fill','border','borderWidth','alpha','markerFillAlpha','markerOutlineAlpha',
    'globalShape','groupShapes','labelColors','labelShapes','labelStyles','seriesStyles',
    'overlayStyles','colorScheme','colorSchemeUserOverride','textColor','backgroundColor',
    'colorMode','densityPalette','legendLabel','legendLayout','legendMembership','legendText',
    'showLegend','legendUserOverride','legendAutoHidden','fontSize','fontStyles','labelPositions',
    'showGrid','gridStyle','showFrame','axisPresentation2d','equalAxes','equalScaleAxes',
    'axesVarianceScaled','includeZeroX','includeZeroY','xMin','xMax','yMin','yMax',
    'originMode','originX','originY','logBaseX','logBaseY','displayMode','errorBarWidth',
    'uncertaintyDisplay','uncertaintyMetric','uncertaintyBandTransparency','summaryDisplay',
    'showErrorBars','showGroupedReplicatePoints','showSignificantLabels','selectedRows','notes','advisorState',
    'showTrendLine','showLine','showIntervals','showConfidenceIntervals','showPredictionIntervals',
    'showCI','showPI','showPlotStats','showDiagnostics'
  ]);
  const xyAxisAppearanceFields = Object.freeze([
    'strokeWidth','color','prismAxisTargetPx','cartesianFrameLayout','gridAxes',
    'manualMinX','manualMaxX','manualMinY','manualMaxY','tickIntervalX','tickIntervalY',
    'tickStartX','tickStartY','autoRangeHintX','autoRangeHintY','majorTickLengthX','majorTickLengthY',
    'xLabelAngle','minorTicksX','minorTicksY','minorTickSubdivisionsX','minorTickSubdivisionsY',
    'minorTickSpacingX','minorTickSpacingY','notationX','notationY','equationLines','additionalTicks','brokenAxis',
    ...['X','Y'].flatMap(axis=>['minorTickExtent','minorTickLengthPercent','minorTickStroke',
      'tickLengthReference','tickOriginPolicy'].map(key=>key+axis))
  ]);
  const xyPredictionPreferenceFields=['predictionSettings','predictionExpanded','predictionShowIdentities'];
  regressionTools.selectXYAxisAppearance = axis => Object.fromEntries(
    xyAxisAppearanceFields.filter(key=>Object.hasOwn(axis||{},key)).map(key=>[key,axis[key]]));
  function withoutFields(record, fields){
    const result={...record};
    fields.forEach(key=>delete result[key]);
    return result;
  }
  function replaceNonempty(record,key,value){
    if(Object.keys(value).length) record[key]=value;
    else delete record[key];
  }
  function xyFitDependency(component,payload){
    const result=withoutFields(payload,['style']);
    const config=withoutFields(payload.config,xyAppearanceFields);
    replaceNonempty(config,'axis',withoutFields(config.axis,xyAxisAppearanceFields));
    const section=component==='line'?'regression':'stats';
    const preferences=regressionTools.normalizeXYPredictionPreferences(config[section]);
    replaceNonempty(config,section,withoutFields(config[section],xyPredictionPreferenceFields));
    const stats=withoutFields(config.stats,['showCI','showPI','showDiagnostics','advisor']);
    replaceNonempty(stats,'statsOptions',withoutFields(stats.statsOptions,
      ['showIntervals','showConfidenceIntervals','showPredictionIntervals','showPlotStats','showDiagnostics']));
    replaceNonempty(config,'stats',stats);
    result.config=config;
    const meta=withoutFields(result.meta,['graphSizing']);
    replaceNonempty(meta,'statsReporting',withoutFields(meta.statsReporting,['pValueScientific','figureSummaryEnabled']));
    replaceNonempty(result,'meta',meta);
    return {payload:result,unknownAdmission:preferences.predictionSettings.enabled&&preferences.predictionSettings.includeUnknowns};
  }

  // A report transition can retire or stale only its own computed view. Use
  // actual source lineage, not display selection or the presence of a title.
  function isXYReportView(view,component){
    return view.kind==='derived'&&view.transformSpec?.runtimeOnly===true
      &&view.transformSpec?.presentationOnly===true&&view.replayable!==true
      &&view.computationKey===component+':predictions'&&view.transformSpec.type==='xy-predictions';
  }
  function xyReportSource(payload,component){
    const graph=payload.dataViews;
    if(!graph) return {source:'raw',views:[]};
    const persistence=Shared.dataViewPersistence;
    const selected=persistence?.resolveSavedAnalysisSource(payload);
    const raw=persistence?.findRawView(graph);
    if(!selected||!raw) return null;
    return {source:selected.viewId,data:selected.data,exclusions:selected.exclusions,filters:selected.filters,
      graph:withoutFields(graph,['views','activeViewId']),views:graph.views.filter(view=>!isXYReportView(view,component))};
  }

  // Only selection of an already accepted terminal result or its exact
  // invalidation/retirement can preserve the fit dependency. New numerical
  // output must pass the separate guarded publication transaction.
  regressionTools.isXYReportViewTransition = (component,previous,next,impact) => {
    const equal=Shared.undoManager.presentation.sameFields;
    const oldGraph=previous.dataViews,newGraph=next.dataViews;
    if(equal(oldGraph,newGraph)&&previous.activeDataViewId===next.activeDataViewId) return true;
    if(!oldGraph||!newGraph) return false;
    const sourceBefore=xyReportSource(previous,component),sourceAfter=xyReportSource(next,component);
    if(!sourceBefore||!sourceAfter||!equal(sourceBefore,sourceAfter)) return false;
    const oldOutputs=oldGraph.views.filter(view=>isXYReportView(view,component));
    const newOutputs=newGraph.views.filter(view=>isXYReportView(view,component));
    if(equal(oldOutputs,newOutputs)) return true;
    if(impact!=='report') return false;
    const section=component==='line'?'regression':'stats';
    const enabled=regressionTools.normalizeXYPredictionPreferences(next.config?.[section]).predictionSettings.enabled;
    return enabled?equal(newOutputs,oldOutputs.map(view=>({...view,sourceDataStale:true,replayProof:null})))
      :newOutputs.length===0;
  };

  regressionTools.classifyXYOwnerMutation = (component,previous,next) => {
    if(!['line','scatter'].includes(component)||previous?.type!==component||next?.type!==component) return 'scientific';
    const equal=Shared.undoManager?.presentation?.sameFields;
    if(!equal) return 'scientific';
    if(equal(previous,next)) return 'none';
    const section=component==='line'?'regression':'stats';
    const preferenceImpact=regressionTools.classifyXYPredictionPreferenceChange(previous.config?.[section],next.config?.[section]);
    const before=xyFitDependency(component,previous),after=xyFitDependency(component,next);
    if(!equal(previous.dataViews,next.dataViews)||previous.activeDataViewId!==next.activeDataViewId){
      if(!regressionTools.isXYReportViewTransition(component,previous,next,preferenceImpact)) return 'scientific';
      delete before.payload.dataViews; delete after.payload.dataViews;
      delete before.payload.activeDataViewId; delete after.payload.activeDataViewId;
    }
    if(!equal(before,after)) return 'scientific';
    return preferenceImpact==='report'?'report':'presentation';
  };

  // Preserve the established payload shape for owners without this feature.
  // Disabled but configured requests are still preferences and must survive.
  regressionTools.serializeXYPredictionPreferences = source => {
    const preferences=regressionTools.normalizeXYPredictionPreferences(source);
    const defaults=regressionTools.normalizeXYPredictionSettings();
    return {
      ...(JSON.stringify(preferences.predictionSettings)===JSON.stringify(defaults)
        ?{}:{predictionSettings:preferences.predictionSettings}),
      ...(preferences.predictionExpanded?{predictionExpanded:true}:{}),
      ...(preferences.predictionShowIdentities?{predictionShowIdentities:true}:{})
    };
  };

  // The shared XY scientific fields have one normalization contract.
  // Component adapters retain their historical observation-unit defaults and
  // estimator availability; they do not supply a second confidence policy.
  regressionTools.normalizeXYCommonAnalysisSettings = (source={},componentKey) => {
    const observationKey=componentKey==='line'?'regressionObservationUnit':'observationUnit';
    const defaultUnit=componentKey==='line'?'mean':'individual';
    const unit=source[observationKey];
    return {
      [observationKey]:['individual','mean'].includes(unit)?unit:defaultUnit,
      summaryObservationUnit:source.summaryObservationUnit==='mean'?'mean':'individual',
      parameterConfidenceMethod:regressionTools.normalizeParameterConfidencePreference(source.parameterConfidenceMethod),
      comparisonIntent:regressionTools.normalizeXYComparisonIntent(source.comparisonIntent),
      ...regressionTools.normalizeXYPredictionPreferences(source),
      confidenceLevel:regressionTools.normalizeCurveConfidenceLevel(source.confidenceLevel)??95,
      curveConfidenceLevel:regressionTools.normalizeCurveConfidenceLevel(source.curveConfidenceLevel)
    };
  };

  // Ordinary overlay visibility is an appearance endpoint, not a fit setting.
  // Retain the established component payload vocabulary for older archives.
  const xyOverlayKeys = Object.freeze({
    line: Object.freeze(['showTrendLine','showIntervals','showPredictionIntervals','showPlotStats']),
    scatter: Object.freeze(['showLine','showCI','showPI','showPlotStats'])
  });
  const pickOwn = (source,keys) => Object.fromEntries(keys.filter(key=>Object.hasOwn(source||{},key)).map(key=>[key,source[key]]));
  regressionTools.xyOverlay = Object.freeze({
    keys: component => xyOverlayKeys[component],
    read(component,source){
      return Object.fromEntries(xyOverlayKeys[component].map(key=>[key,source?.[key]===true]));
    },
    edit(component,source,key,value){
      const keys=xyOverlayKeys[component];
      if(!keys.includes(key)||typeof value!=='boolean') return null;
      const next={...this.read(component,source),[key]:value};
      if(!next[keys[0]]){
        if(value&&(key===keys[1]||key===keys[2])) return null;
        next[keys[1]]=false;
        next[keys[2]]=false;
      }
      return next;
    },
    serialize(component,state){
      if(component==='scatter') return {...state,stats:{showCI:state.showCI,showPI:state.showPI}};
      const options={showIntervals:state.showIntervals||state.showPredictionIntervals,
        showConfidenceIntervals:state.showIntervals,showPredictionIntervals:state.showPredictionIntervals,
        showPlotStats:state.showPlotStats};
      return {showTrendLine:state.showTrendLine,...options,stats:{statsOptions:options}};
    },
    select(component,config){
      if(component==='scatter') return {...pickOwn(config,xyOverlayKeys.scatter),stats:pickOwn(config.stats,['showCI','showPI'])};
      const options=['showIntervals','showConfidenceIntervals','showPredictionIntervals','showPlotStats'];
      return {...pickOwn(config,['showTrendLine',...options]),stats:{statsOptions:pickOwn(config.stats?.statsOptions,options)}};
    }
  });

  const normalizePredictionSourceTarget = (target,dataset,kind) => {
    if(!predictionRecord(target)||!predictionDirections.includes(target.direction)||!Number.isFinite(target.target)
      ||!validPredictionCount(target.newObservationCount)||!sameXYDataset(target.sourceDataset,dataset,kind))
      throw new TypeError('Invalid table prediction target source.');
    const binding=xyPhysicalBinding(target.sourceBinding,dataset,{allowMissingX:target.direction==='inverse'});
    if(!binding) throw new TypeError('Invalid table prediction target binding.');
    const [rowId,xColumnIds,columnIds]=binding;
    // The absent predictor role is still part of the target identity. A
    // missing X value cannot make the source X column disappear.
    return {identity:{kind:'table',rowId,xColumnIds:xColumnIds.length?xColumnIds.slice():dataset.xColumnIds.slice(),
      columnIds:columnIds.slice(),direction:target.direction},direction:target.direction,
      target:target.target,newObservationCount:target.newObservationCount};
  };

  const predictionSeriesById = series => {
    if(!Array.isArray(series)) throw new TypeError('Prediction requires an identified dataset collection.');
    const byId=new Map();
    for(const entry of series){
      if(!predictionRecord(entry)||!validPredictionId(entry.datasetId)||byId.has(entry.datasetId))
        throw new TypeError('Invalid or ambiguous prediction dataset identity.');
      byId.set(entry.datasetId,entry);
    }
    return byId;
  };

  regressionTools.planXYPredictionReport = ({settings,series,fitSignature,sourceIdentity,sourceRevision,modelMode}) => {
    const options=regressionTools.normalizeXYPredictionSettings(settings);
    if(!options.enabled) return null;
    if(typeof fitSignature!=='string'||!fitSignature.length||!validPredictionId(sourceIdentity)
      ||!Number.isSafeInteger(sourceRevision)||sourceRevision<0) throw new TypeError('Prediction requires a signed fit and source revision.');
    if(modelMode!==undefined&&!isDoseResponseFit(modelMode)) throw new TypeError('Invalid prediction model profile.');
    const byId=predictionSeriesById(series);
    for(const entry of byId.values()){
      if(entry.model&&((modelMode!==undefined&&entry.model.mode!==modelMode)
        ||(isDoseResponseFit(entry.model.mode)&&modelMode!==entry.model.mode)))
        throw new TypeError('Prediction model differs from its report profile.');
      const dataset=entry.sourceDataset;
      const kind=xyDatasetRoles(dataset,'raw')?'raw':xyDatasetRoles(dataset,'summary')?'summary':null;
      if(!kind || dataset.datasetId!==entry.datasetId || dataset.sourceIdentity!==sourceIdentity
        || dataset.sourceRevision!==sourceRevision) throw new TypeError('Prediction requires current physical dataset evidence.');
    }
    const selected=options.datasetIds===null?[...byId.keys()]:options.datasetIds;
    const missingDatasetIds=selected.filter(id=>!byId.has(id));
    const requests=[];
    const append=(datasetId,identity,target)=>{
      const forward=target.direction==='forward';
      const inherited=forward?options.forwardInterval:options.inverseInterval;
      const override=forward?options.unknownForwardInterval:options.unknownInverseInterval;
      requests.push({datasetId,identity,direction:target.direction,target:target.target,
        newObservationCount:target.newObservationCount,
        interval:identity.kind==='table'?(override??inherited):inherited,
        confidenceLevel:options.confidenceLevel,allowExtrapolation:options.allowExtrapolation});
    };
    for(const id of selected){
      for(const target of options.targets) append(id,{kind:'explicit',id:target.id},target);
      const entry=byId.get(id);
      if(!options.includeUnknowns||!entry) continue;
      if(!Array.isArray(entry.predictionTargets)) throw new TypeError('Missing opted-in table prediction targets.');
      const seen=new Set();
      for(const record of entry.predictionTargets){
        const dataset=entry.sourceDataset;
        const kind=xyDatasetRoles(dataset,'raw')?'raw':'summary';
        const target=normalizePredictionSourceTarget(record,dataset,kind);
        const identity=target.identity;
        const key=JSON.stringify(identity);
        if(seen.has(key)) throw new TypeError('Duplicate table prediction target identity.');
        seen.add(key);
        append(id,identity,target);
      }
    }
    // Revision is a separate publication witness: a target-only edit can
    // change the source revision without changing the admitted fit identity.
    // Labels and graph/view presentation are never part of these requests.
    const signature=JSON.stringify([XY_PREDICTION_REPORT_VERSION,modelMode===undefined?LINEAR_PREDICTION_VERSION:DOSE_RESPONSE_PREDICTION_VERSION,
      sourceIdentity,fitSignature,options,selected,missingDatasetIds,requests,...(modelMode===undefined?[]:[modelMode])]);
    return {version:XY_PREDICTION_REPORT_VERSION,fitSignature,sourceIdentity,sourceRevision,
      ...(modelMode===undefined?{}:{modelMode}),signature,missingDatasetIds,requests};
  };

  const buildXYPredictionReport = (input, linearQuantile) => {
    const plan=regressionTools.planXYPredictionReport(input);
    if(!plan) return null;
    const byId=predictionSeriesById(input.series);
    const outcomes=plan.requests.map(request=>{
      const entry=byId.get(request.datasetId);
      const result=!entry?{status:'unavailable',reason:'dataset-unavailable',estimate:null,confidenceSet:null}
        : ['doseResponse4pl','doseResponse5pl'].includes(entry.model?.mode)
          ? evaluateDoseResponsePrediction(entry.model,request)
          : evaluateLinearPrediction(entry.model,request,linearQuantile);
      return {datasetId:request.datasetId,identity:request.identity,direction:request.direction,
        target:request.target,interval:request.interval,newObservationCount:request.newObservationCount,
        requestedConfidenceLevel:request.confidenceLevel,...result};
    });
    const complete=outcomes.filter(row=>row.status==='ok'&&row.estimateStatus!=='representative'&&row.intervalStatus!=='unavailable').length;
    const status=!outcomes.length ? (plan.missingDatasetIds.length?'unavailable':'empty')
      : complete===outcomes.length&&!plan.missingDatasetIds.length?'ok'
        : outcomes.some(row=>row.status==='ok')?'partial':'unavailable';
    return {version:plan.version,fitSignature:plan.fitSignature,sourceIdentity:plan.sourceIdentity,
      sourceRevision:plan.sourceRevision,...(plan.modelMode===undefined?{}:{modelMode:plan.modelMode}),
      signature:plan.signature,status,missingDatasetIds:plan.missingDatasetIds,outcomes};
  };

  regressionTools.buildXYPredictionReport=input=>buildXYPredictionReport(input,predictionTQuantile);

  regressionTools.supportsLiveXYPredictionFit = ({mode,method='ols',fitSpec={},...options}) =>
    supportsXYFitIdentityMode(mode)&&method==='ols'&&(!fitSpec.globalFit||fitSpec.globalFit.enabled===false)
    &&(!isDoseResponseFit(mode)||supportsOrdinaryDoseResponseFitOptions(fitSpec,options));
  regressionTools.xyPredictionEligibilityReason='Predictions require a two-dimensional independent ordinary least-squares linear, 4PL or 5PL fit to the original input table.';

  // Resolve the scientific role policy once, before projecting observations
  // or unknown samples. Draw, explicit calculation and replay must agree;
  // an inactive preference must not alter an incompatible fit's inputs.
  regressionTools.isLiveXYPredictionEligible = ({rawSource,eligible=true,...fitOptions}) =>
    eligible&&rawSource===true&&regressionTools.supportsLiveXYPredictionFit(fitOptions);

  regressionTools.resolveLiveXYPredictionSettings = ({settings,...eligibility}) => {
    if(!settings?.enabled||!regressionTools.isLiveXYPredictionEligible(eligibility)) return undefined;
    return regressionTools.normalizeXYPredictionSettings(settings);
  };

  // Join actual ordinary fit outcomes to report datasets by physical
  // identity, never position or display label. Unknown-only datasets need
  // not have an ordinary fit outcome.
  regressionTools.bindXYPredictionFitOutcomes = (series,outcomes,inputKind='raw') => {
    const kind=inputKind==='raw'?'raw':inputKind==='entered-summary-moments-v1'?'summary':null;
    if(!kind||!Array.isArray(series)||!Array.isArray(outcomes))
      throw new TypeError('Invalid prediction fit outcome collection.');
    const byId=new Map();
    for(const entry of series){
      const dataset=entry.sourceDataset;
      if(!xyDatasetRoles(dataset,kind)||byId.has(dataset.datasetId)||!Array.isArray(entry.points))
        throw new TypeError('Invalid or ambiguous prediction dataset identity.');
      byId.set(dataset.datasetId,entry);
    }
    const fitted=new Map();
    for(const outcome of outcomes){
      const dataset=outcome?.sourceDataset;
      const entry=byId.get(dataset?.datasetId);
      if(!entry||!sameXYDataset(dataset,entry.sourceDataset,kind)
        ||fitted.has(dataset.datasetId)||!Object.hasOwn(outcome,'model'))
        throw new TypeError('Invalid or ambiguous ordinary fit outcome identity.');
      fitted.set(dataset.datasetId,outcome.model);
    }
    return series.map(entry=>{
      const id=entry.sourceDataset.datasetId;
      if(!fitted.has(id)&&entry.points.length)
        throw new TypeError('Missing ordinary fit outcome for an observed dataset.');
      return {...entry,model:fitted.has(id)?fitted.get(id):null};
    });
  };

  // The same admission planner authorizes both a live estimator result and
  // a report-only lookup. A cache miss is not evidence of an unavailable fit.
  function planXYPredictionSeriesFit(entry,inputKind,observationUnit,fitOptions){
    const options={...fitOptions,observationUnit,invalidRows:entry.invalidRows};
    if(inputKind==='entered-summary-moments-v1'){
      return regressionTools.planSummaryXYFit(entry.points,{
        ...options,fitSpec:{...options.fitSpec,observationUnit}
      });
    }
    return regressionTools.planRawXYFit(entry.points,options);
  }

  regressionTools.readCachedXYPredictionFitOutcomes = ({series,inputKind='raw',
    observationUnit,fitOptions,cache}) => {
    if(!cache||!fitOptions||!regressionTools.supportsLiveXYPredictionFit(fitOptions)
      ||!['raw','entered-summary-moments-v1'].includes(inputKind)
      ||!['individual','mean'].includes(observationUnit)||!Array.isArray(series)||!series.length) return null;
    const outcomes=[];
    for(const entry of series){
      if(!entry.sourceDataset||!Array.isArray(entry.points)) return null;
      if(!entry.points.length){
        // No standards: this dataset can have targets, but no ordinary fit.
        outcomes.push({sourceDataset:entry.sourceDataset,model:null});
        continue;
      }
      const admission=planXYPredictionSeriesFit(entry,inputKind,observationUnit,fitOptions);
      const model=admission&&cache.lookup(admission);
      if(!model) return null;
      outcomes.push({sourceDataset:entry.sourceDataset,model});
    }
    return outcomes;
  };

  // The fit cache is plain numerical data apart from its reconstructed
  // predictor. Preserve unavailable metrics and signed zero across JSON
  // rather than coercing NaN/Infinity to null in an otherwise valid fit.
  const archiveScalarTag='$graphitixXYFitScalar';
  const encodeXYFitData=model=>JSON.stringify(model,(_key,value)=>{
    if(value&&typeof value==='object'&&Object.hasOwn(value,archiveScalarTag)){
      throw new TypeError('Reserved scalar tag in XY fit model.');
    }
    const token=value===undefined?'undefined':typeof value==='number'
      ? Number.isNaN(value)?'nan':value===Infinity?'positive-infinity'
        :value===-Infinity?'negative-infinity':Object.is(value,-0)?'negative-zero':null
      :null;
    return token===null?value:{[archiveScalarTag]:token};
  });
  const decodeXYFitValue=value=>{
    if(!value||typeof value!=='object') return value;
    if(Object.hasOwn(value,archiveScalarTag)){
      if(Object.keys(value).length!==1) throw new TypeError('Invalid XY fit scalar.');
      switch(value[archiveScalarTag]){
        case 'undefined':return undefined;
        case 'nan':return NaN;
        case 'positive-infinity':return Infinity;
        case 'negative-infinity':return -Infinity;
        case 'negative-zero':return -0;
        default:throw new TypeError('Unknown XY fit scalar.');
      }
    }
    return Array.isArray(value)?value.map(decodeXYFitValue)
      :Object.fromEntries(Object.entries(value).map(([key,item])=>[key,decodeXYFitValue(item)]));
  };

  // Capture the existing estimator cache, not a second fit or a summary
  // reconstructed from rounded coefficients. The report's physical fit
  // identity is checked again by the ordinary admission planner on restore.
  regressionTools.captureXYPredictionArchiveFits=({series,inputKind='raw',observationUnit,fitOptions,cache})=>{
    if(!xyFitCacheStores.has(cache)||!Array.isArray(series)) return null;
    const entries=[];
    for(const entry of series){
      const admission=planXYPredictionSeriesFit(entry,inputKind,observationUnit,fitOptions);
      const estimated=estimatedXYPredictionModel(entry.model,fitOptions.mode);
      const transfer=estimated?cache.exportLiveTransfer(admission):null;
      if(estimated&&!transfer) return null;
      entries.push({datasetId:entry.sourceDataset.datasetId,identity:admission?.identity??null,
        key:admission?.key??null,model:transfer?encodeXYFitData(transfer.model):null});
    }
    return {version:1,entries};
  };

  // Decode and stage exact physical fit identities without mutating any
  // owner cache. Scientific output verification belongs to the caller.
  // This private transaction is not an independent archive admission API.
  function stageXYArchiveFits({archiveFits,series,inputKind,observationUnit,fitOptions}){
    if(archiveFits?.version!==1||!Array.isArray(archiveFits.entries)||!Array.isArray(series)
      ||archiveFits.entries.length!==series.length) return null;
    const entries=new Map(archiveFits.entries.map(entry=>[entry?.datasetId,entry]));
    if(entries.size!==series.length) return null;
    const pending=[],bound=[];
    try{
      for(const entry of series){
        const saved=entries.get(entry.sourceDataset?.datasetId);
        if(!saved||!Object.hasOwn(saved,'model')) return null;
        const admission=planXYPredictionSeriesFit(entry,inputKind,observationUnit,fitOptions);
        if(JSON.stringify(saved.identity)!==JSON.stringify(admission?.identity??null)
          ||saved.key!==(admission?.key??null)) return null;
        let model=null;
        if(saved.model!==null){
          if(!admission||typeof saved.model!=='string') return null;
          const data=decodeXYFitValue(JSON.parse(saved.model));
          if(!readAdmittedXYFit(data,admission)) return null;
          model={...data,xyFitIdentity:{...admission.identity}};
          pending.push({admission,data});
        }
        bound.push({...entry,model});
      }
      return {bound,adopt(cache){
        const store=xyFitCacheStores.get(cache);
        if(!store) return false;
        for(const {admission,data} of pending) store(admission,data);
        return true;
      }};
    }catch(error){
      if(error instanceof TypeError||error instanceof SyntaxError) return null;
      throw error;
    }
  }

  // No archive data enters the owner cache until all scientific signatures
  // and the regenerated report agree. The caller also checks the materialized
  // projection and archive integrity receipt before adopting this transaction.
  regressionTools.prepareXYPredictionArchiveRestore=({archiveFits,report,settings,series,sourceEvidence,
    inputKind='raw',observationUnit,fitOptions})=>{
    const staged=stageXYArchiveFits({archiveFits,series,inputKind,observationUnit,fitOptions});
    if(!staged) return null;
    try{
      const input=regressionTools.prepareLiveXYPredictionInput({settings,series:staged.bound,sourceEvidence,
        inputKind,observationUnit,fitOptions});
      if(!input||!regressionTools.verifyXYPredictionReport(report,input)) return null;
      return Object.freeze({input,adopt:staged.adopt});
    }catch(error){
      if(error instanceof TypeError||error instanceof SyntaxError) return null;
      throw error;
    }
  };

  // Stage ordinary fits against the already admitted scientific result,
  // independently of optional Predictions views. Only complete linear OLS
  // collections are qualified; no partial cache adoption is allowed.
  function stageOrdinaryXYArchive({archiveFits,series,summaries,inputKind='raw',observationUnit,fitOptions,projectSummary=regressionTools.createSummary}){
    if(fitOptions?.mode!=='linear'||fitOptions.method!=='ols'||!Array.isArray(series)||!series.length
      ||series.length>xyFitCacheCapacity||!Array.isArray(summaries)||summaries.length!==series.length) return null;
    const byId=new Map(summaries.map(summary=>[summary?.xyFitIdentity?.datasetId,summary]));
    if(byId.has(undefined)||byId.size!==series.length
      ||new Set(series.map(entry=>entry.sourceDataset?.datasetId)).size!==series.length) return null;
    const staged=stageXYArchiveFits({archiveFits,series,inputKind,observationUnit,fitOptions});
    if(!staged) return null;
    for(const entry of staged.bound){
      const summary=byId.get(entry.sourceDataset?.datasetId);
      if(!entry.model||!summary||JSON.stringify(projectSummary(entry.model))!==JSON.stringify(summary)) return null;
    }
    return staged;
  }

  regressionTools.captureOrdinaryXYFitArchive=({series,summaries,fitContextSignature,inputKind='raw',observationUnit,fitOptions,cache,projectSummary})=>{
    if(fitOptions?.mode!=='linear'||fitOptions.method!=='ols'||!Array.isArray(series)||!Array.isArray(summaries)
      ||!series.length||series.length!==summaries.length||!series.every(entry=>entry.sourceDataset)) return null;
    const byId=new Map(summaries.map(summary=>[summary?.xyFitIdentity?.datasetId,summary]));
    if(byId.has(undefined)||byId.size!==series.length) return null;
    const bound=series.map(entry=>({...entry,model:byId.get(entry.sourceDataset.datasetId)}));
    if(bound.some(entry=>!entry.model)) return null;
    const archiveFits=regressionTools.captureXYPredictionArchiveFits({series:bound,inputKind,observationUnit,fitOptions,cache});
    if(!stageOrdinaryXYArchive({archiveFits,series,summaries,inputKind,observationUnit,fitOptions,projectSummary})) return null;
    return Shared.dataViewPersistence.createOrdinaryXYFitArchiveReceipt({archiveFits,fitContextSignature,summaries});
  };

  regressionTools.prepareOrdinaryXYFitArchiveRestore=({receipt,series,summaries,fitContextSignature,inputKind='raw',observationUnit,fitOptions,projectSummary})=>{
    if(!Shared.dataViewPersistence.verifyOrdinaryXYFitArchiveReceipt({receipt,fitContextSignature,summaries})) return null;
    const staged=stageOrdinaryXYArchive({archiveFits:receipt.archiveFits,series,summaries,inputKind,observationUnit,fitOptions,projectSummary});
    return staged?Object.freeze({adopt:staged.adopt}):null;
  };

  // Admission is memoized only for this exact cache, receipt and current
  // physical fit inputs. A receipt digest alone is not a cache-liveness proof.
  const ordinaryXYArchiveAdmissions=new WeakMap();
  regressionTools.admitOrdinaryXYFitArchive=({cache,receipt,...input})=>{
    if(!xyFitCacheStores.has(cache)||!receipt||receipt.fitContextSignature!==input.fitContextSignature
      ||!Array.isArray(input.series)||!input.series.length||input.series.length>xyFitCacheCapacity
      ||!Array.isArray(input.summaries)) return false;
    const admissions=input.series.map(entry=>planXYPredictionSeriesFit(entry,input.inputKind||'raw',
      input.observationUnit,input.fitOptions));
    if(admissions.some(admission=>!admission)) return false;
    const signature=JSON.stringify([admissions.map(({key,identity})=>[key,identity]),input.summaries]);
    const prior=ordinaryXYArchiveAdmissions.get(cache);
    if(prior?.receipt===receipt&&prior.digest===receipt.digest
      &&prior.revision===cache.revision()&&prior.signature===signature) return true;
    const staged=regressionTools.prepareOrdinaryXYFitArchiveRestore({...input,receipt});
    if(!staged||!staged.adopt(cache)) return false;
    ordinaryXYArchiveAdmissions.set(cache,{receipt,digest:receipt.digest,revision:cache.revision(),signature});
    return true;
  };

  // Assemble a report only from the actual current owner source and live
  // estimator outcomes. The caller must pass each dataset's ordinary
  // outcome, including an explicit null/failed fit. No positional or label
  // lookup is allowed. This is not a saved numerical model admission path.
  regressionTools.prepareLiveXYPredictionInput = ({settings,series,sourceEvidence,inputKind='raw',
    observationUnit,fitOptions}) => {
    const normalized=regressionTools.normalizeXYPredictionSettings(settings);
    if(!normalized.enabled) return null;
    if(!fitOptions||!regressionTools.supportsLiveXYPredictionFit(fitOptions)
      ||!['raw','entered-summary-moments-v1'].includes(inputKind)
      ||!['individual','mean'].includes(observationUnit)){
      throw new TypeError('Prediction requires an eligible independent ordinary OLS fit.');
    }
    const sourceIdentity=sourceEvidence?.sourceIdentity,sourceRevision=sourceEvidence?.sourceRevision;
    if(typeof sourceIdentity!=='string'||!sourceIdentity||!Number.isSafeInteger(sourceRevision)||sourceRevision<0
      ||!Array.isArray(series)||!series.length) throw new TypeError('Prediction requires an identified current source.');
    const kind=inputKind==='raw'?'raw':'summary';
    const identities=[];
    const bound=series.map(entry=>{
      const dataset=entry.sourceDataset;
      if(!xyDatasetRoles(dataset,kind)||dataset.sourceIdentity!==sourceIdentity||dataset.sourceRevision!==sourceRevision
        ||!Array.isArray(entry.points)||!Object.hasOwn(entry,'model')){
        throw new TypeError('Prediction requires current physical datasets and explicit ordinary fit outcomes.');
      }
      const admission=planXYPredictionSeriesFit(entry,inputKind,observationUnit,fitOptions);
      const identity=admission?.identity;
      let model=estimatedXYPredictionModel(entry.model,fitOptions.mode);
      if(model){
        const proof=model.xyFitIdentity;
        if(!identity||identity.datasetId!==dataset.datasetId||proof?.datasetId!==identity.datasetId
          ||proof.sourceIdentity!==sourceIdentity||proof.fitSignature!==identity.fitSignature
          ||!Number.isSafeInteger(proof.sourceRevision)||proof.sourceRevision<0||proof.sourceRevision>sourceRevision
          ||!readAdmittedXYFit(model,admission)){
          throw new Error('Unverified or stale ordinary prediction fit.');
        }
        // A new unknown value changes the source revision, not the fit.
        // Rebind only after exact estimator-input proof.
        if(proof.sourceRevision!==sourceRevision) model={...model,xyFitIdentity:{...identity}};
      }else model=null;
      identities.push([dataset.datasetId,identity?.fitSignature??null,model?'estimated':'unavailable']);
      return {datasetId:dataset.datasetId,sourceDataset:dataset,model,
        ...(normalized.includeUnknowns?{predictionTargets:entry.predictionTargets}:{})};
    });
    predictionSeriesById(bound);
    identities.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
    const nonlinear=isDoseResponseFit(fitOptions.mode);
    const input={settings:normalized,series:bound,
      ...(nonlinear?{modelMode:fitOptions.mode}:{}),
      fitSignature:JSON.stringify(nonlinear
        ?['owner-dose-response-prediction-fit-v1',fitOptions.mode,regressionTools.resultContractVersion(fitOptions.mode),identities]
        :['owner-linear-prediction-fit-v1',identities]),sourceIdentity,sourceRevision};
    // Validate every physical target before any evaluation/publication.
    regressionTools.planXYPredictionReport(input);
    return input;
  };

  // Collect raw report inputs by actual scientific dataset identity. A
  // dataset with unknowns but no standards remains visible as a candidate;
  // missing physical proof is an explicit refusal, not an ordinal fallback.
  regressionTools.collectRawXYPredictionSeries = ({datasets,points,targets=[]}) => {
    if(!Array.isArray(datasets)||!Array.isArray(points)||!Array.isArray(targets)){
      throw new TypeError('Invalid raw XY prediction projection.');
    }
    const series=datasets.filter(entry=>entry.sourceDataset).map(entry=>({
      ...entry,datasetId:entry.sourceDataset.datasetId,points:[],predictionTargets:[]
    }));
    const byId=predictionSeriesById(series);
    for(const [records,key] of [[points,'points'],[targets,'predictionTargets']]){
      for(const record of records){
        const entry=byId.get(record?.sourceDataset?.datasetId);
        if(!entry||!sameXYDataset(entry.sourceDataset,record.sourceDataset,'raw')||!record.sourceBinding){
          throw new Error('Raw prediction source lacks a verified physical observation or target.');
        }
        entry[key].push(record);
      }
    }
    return series;
  };

  // Archive admission is not a schema/version assertion. The caller must
  // first verify the owning fit and canonical source; this then verifies
  // all report semantics, including actual numerical outcomes.
  regressionTools.verifyXYPredictionReport = (report,input) => {
    // Invalid/stale source identity is an admission refusal, not a
    // calculation error. Reject it before invoking the strict planner.
    if(!report || report.sourceIdentity!==input?.sourceIdentity
      || report.sourceRevision!==input?.sourceRevision
      || report.fitSignature!==input?.fitSignature) return false;
    const expected=regressionTools.buildXYPredictionReport(input);
    if(!expected) return false;
    const saved=JSON.stringify(report);
    if(saved===JSON.stringify(expected)) return true;
    // Existing linear reports retain their exact materialized results and
    // admitted fits. No numerical tolerance or partial-field comparison:
    // replay precisely the historical quantile, and only for this format.
    return report.modelMode===undefined
      && saved===JSON.stringify(buildXYPredictionReport(input,legacyPredictionTQuantile));
  };

  // Pure projection for the report and materialized view. The canonical
  // outcome remains the only source of numbers and confidence set topology.
  regressionTools.projectXYPredictionRows = report => {
    if(!report||report.version!==XY_PREDICTION_REPORT_VERSION||!Array.isArray(report.outcomes)) return [];
    return report.outcomes.map(row=>{
      const intervals=row.confidenceSet?.intervals;
      const bound=value=>value==='-infinity'?'-∞':value==='+infinity'?'+∞':String(value);
      const confidenceSet=intervals ? intervals.length
        ? intervals.map(({lower,upper})=>`${lower==='-infinity'?'(':'['}${bound(lower)}, ${bound(upper)}${upper==='+infinity'?')':']'}`).join(' ∪ ')
        : '∅' : '';
      return {datasetId:row.datasetId,identity:row.identity,direction:row.direction,target:row.target,
        estimate:row.estimate,interval:row.interval,confidenceLevel:row.confidenceLevel??null,
        newObservationCount:row.interval==='prediction'?row.newObservationCount:null,
        lower:row.confidenceSet?.kind==='bounded'?intervals[0].lower:null,
        upper:row.confidenceSet?.kind==='bounded'?intervals[0].upper:null,
        confidenceSet,extrapolated:row.extrapolated===true,status:row.estimateStatus??row.status,
        intervalStatus:row.intervalStatus??'unavailable',
        requestedConfidenceLevel:row.requestedConfidenceLevel,
        reason:row.reason??row.intervalReason??null,
        ...(isDoseResponseFit(report.modelMode)?{intervalMethod:row.intervalMethod??null,
          estimateReason:row.estimateReason??null}:{})};
    });
  };

  // A single tabular projection for the report and the terminal DataView.
  // Labels are presentation only: retain physical dataset and request
  // identities even for duplicate labels, duplicate values or missing fits.
  const predictionPrimaryColumns=Object.freeze({
    'Dataset':130,'Direction':76,'Known value':94,'Estimate':94,'Estimate status':120,
    'Reason':220,'Lower bound':100,'Upper bound':100,'Interval':130,'Interval status':120
  });
  const predictionTechnicalColumns=Object.freeze(['Dataset identity','Target identity']);
  regressionTools.predictionColumnPresentation = (headers, {includeTechnical=true} = {}) => {
    // Historical matrices keep their archive order and digest. The read-only
    // projection can still present them in the current result-first order.
    const primary=Object.keys(predictionPrimaryColumns);
    const order=[...primary,...headers.filter(name=>!primary.includes(name)&&!predictionTechnicalColumns.includes(name)),
      ...(includeTechnical ? predictionTechnicalColumns : [])];
    return order.filter(name=>headers.includes(name)).map(name=>({
      index:headers.indexOf(name),width:predictionPrimaryColumns[name]||
        (predictionTechnicalColumns.includes(name)?220:145)
    }));
  };
  regressionTools.projectXYPredictionMatrix = (report, series = [], {legacyOrder=false} = {}) => {
    const labels=new Map(series.map(entry=>[entry.datasetId,entry.label??entry.name??'']));
    const header=['Dataset','Dataset identity','Target identity','Direction','Known value',
      'Estimate','Interval','Requested confidence (%)','Confidence (%)','Sample count',
      'Lower bound','Upper bound','Confidence set','Extrapolated','Estimate status',
      'Interval status','Reason'];
    const nonlinear=isDoseResponseFit(report?.modelMode);
    if(nonlinear) header.push('Interval method','Estimate qualification');
    const matrix = [header,...regressionTools.projectXYPredictionRows(report).map(row=>[
      labels.get(row.datasetId)||String(row.datasetId),String(row.datasetId),
      JSON.stringify(row.identity),row.direction,row.target,row.estimate,row.interval,
      row.requestedConfidenceLevel,row.confidenceLevel,row.newObservationCount,
      row.lower,row.upper,row.confidenceSet,row.extrapolated?'Yes':'No',row.status,
      row.intervalStatus,row.reason,
      ...(nonlinear?[row.intervalMethod==='local-jacobian-t'?'Local Jacobian / t approximation'
        :row.intervalMethod==='local-jacobian-t-inversion'?'Inverted local Jacobian / t band':null,
        row.estimateReason]:[])
    ])];
    // Keep every identity and diagnostic in the terminal table and its
    // exports, but lead with the scientific result rather than JSON keys.
    // Legacy ordering is read only when admitting an existing archive.
    if(legacyOrder) return matrix;
    const order = regressionTools.predictionColumnPresentation(header).map(column=>column.index);
    return matrix.map(row=>order.map(index=>row[index]));
  };

  // The null and fitted sums of squares must use the same response scale.
  const gaussianModelTest = (nullSse, residualSse, df1, df2, responseScale='Y') => {
    const test=computeGroupedExtraSumSquaresF(nullSse,df1+df2,residualSse,df2);
    return test ? {modelF:test.fStatistic,modelP:test.pValue,modelDf1:test.df1,
      modelDf2:test.df2,modelTestScale:responseScale} : {};
  };

  const computeLinearModel = ({points, alpha, curveAlpha=alpha, domain, method='ols', mode='linear'}) => {
    const throughOrigin = mode === 'linearThroughOrigin';
    const n = points.length, k = throughOrigin ? 1 : 2;
    if(n < Math.max(2,k)) return null;
    const baseWeights = fitRelativeRegressionWeights(points,method);
    if(!baseWeights) return null;
    const xOrigin = throughOrigin ? 0 : points[0].x;
    const yOrigin = throughOrigin ? 0 : points[0].y;
    let xScale = 0, yScale = 0;
    for(const point of points){
      xScale = Math.max(xScale,Math.abs(point.x-xOrigin));
      yScale = Math.max(yScale,Math.abs(point.y-yOrigin));
    }
    if(!(xScale > 0) || !Number.isFinite(xScale) || !Number.isFinite(yScale)) return null;
    if(yScale === 0) yScale=1;
    const xs=points.map(point=>(point.x-xOrigin)/xScale);
    const ys=points.map(point=>(point.y-yOrigin)/yScale);
    const solve = weights => {
      if(throughOrigin){
        let xx=0, xy=0;
        for(let i=0;i<n;i++){ xx+=weights[i]*xs[i]*xs[i]; xy+=weights[i]*xs[i]*ys[i]; }
        return xx>0 ? {xCenter:0,yCenter:0,slope:xy/xx,inverse:[[1/xx]]} : null;
      }
      const m=Shared.numericMoments.createPair();
      for(let i=0;i<n;i++) Shared.numericMoments.addPair(m,xs[i],ys[i],weights[i]);
      if(!(m.M2X>0) || !(m.weight>0)) return null;
      return {xCenter:m.originX+m.centerX,yCenter:m.originY+m.centerY,
        slope:m.C/m.M2X,inverse:[[1/m.weight,0],[0,1/m.M2X]]};
    };
    const residualFor = (fit,i) => (ys[i]-fit.yCenter)-fit.slope*(xs[i]-fit.xCenter);
    let weights=baseWeights, fit=solve(weights);
    if(!fit) return null;
    const warnings=[];
    if(method==='huber'){
      // Standard Huber T IRLS with MAD about zero for the residual scale.
      // Convergence is measured in dimensionless fitted-response units.
      let converged=false;
      for(let iteration=0;iteration<200;iteration++){
        const residuals=xs.map((_,i)=>residualFor(fit,i));
        weights=huberResidualWeights(residuals);
        if(!weights) return null;
        if(residuals.every(value=>value===0)){converged=true;break;}
        const next=solve(weights);
        if(!next) return null;
        let delta=0;
        for(const x of xs){
          delta=Math.max(delta,Math.abs((next.yCenter+next.slope*(x-next.xCenter))-
            (fit.yCenter+fit.slope*(x-fit.xCenter))));
        }
        fit=next;
        if(delta<=1e-10){converged=true;break;}
      }
      if(!converged) return null;
      warnings.push('Huber M-estimate; conventional OLS uncertainty, information criteria and significance tests are not reported.');
    }
    const slope=fit.slope*(yScale/xScale);
    const centerX=xOrigin+fit.xCenter*xScale;
    const centerY=yOrigin+fit.yCenter*yScale;
    const intercept=throughOrigin?0:centerY-slope*centerX;
    if(!Number.isFinite(slope)||!Number.isFinite(intercept)) return null;
    const basis=x=>((x-xOrigin)/xScale)-fit.xCenter;
    const predictionBasis={kind:"scaled-linear",xOrigin,yOrigin,xScale,yScale,xCenter:fit.xCenter,yCenter:fit.yCenter,slope:fit.slope};
    const predict=x=>predictFromBasis(predictionBasis,x);
    const residuals=xs.map((_,i)=>residualFor(fit,i)*yScale);
    const predictions=points.map(point=>predict(point.x));
    if(predictions.some(value=>!Number.isFinite(value))) return null;
    const sse=residuals.reduce((sum,value)=>sum+value*value,0);
    const weightedSSE=residuals.reduce((sum,value,i)=>sum+weights[i]*value*value,0);
    const sst=throughOrigin ? points.reduce((sum,point)=>sum+point.y*point.y,0)
      : Shared.numericMoments.collect(points,point=>point.y).M2;
    const r2=sst>0&&Number.isFinite(sst)&&Number.isFinite(sse)?1-sse/sst:NaN;
    const df=n-k;
    const coefficients=throughOrigin?[slope]:[intercept,slope];
    const labels=throughOrigin?['Slope']:['Intercept','Slope'];
    const predictorWeights=method==='wls_x'||method==='wls_x2';
    const inferenceAvailable=(method==='ols'||predictorWeights)&&df>0&&weightedSSE>0&&Number.isFinite(weightedSSE);
    if(LINEAR_WEIGHT_METHODS[method]){
      warnings.push('Relative inverse variance weighting ('+LINEAR_WEIGHT_METHODS[method]+'); weights are normalized by their maximum.');
      if(!predictorWeights) warnings.push('Response-dependent weights: conventional fixed-weight coefficient inference is not validated.');
      else warnings.push('Coefficient inference assumes the selected relative weights are the true inverse error variances. Prediction bands and ordinary OLS diagnostics are not reported.');
    }
    if(method==='ols'&&!inferenceAvailable) warnings.push('Coefficient inference requires positive estimated residual variance and residual degrees of freedom.');
    const slopeInverse=fit.inverse[k-1][k-1];
    const rawInverse=throughOrigin ? [[slopeInverse/xScale/xScale]] : [
      [fit.inverse[0][0]+(centerX/xScale)**2*slopeInverse,-(centerX/xScale)*slopeInverse/xScale],
      [-(centerX/xScale)*slopeInverse/xScale,slopeInverse/xScale/xScale]
    ];
    const residualMoments={n,sse:weightedSSE};
    const coefficientStats=inferenceAvailable?buildCoefficientStats({
      coefficients,xtxInv:rawInverse,residualMoments,alpha,termLabels:labels,degreesOfFreedom:df
    }):coefficients.map((estimate,i)=>({term:labels[i],estimate,standardError:NaN,tStatistic:NaN,pValue:NaN,ciLow:NaN,ciHigh:NaN}));
    const coefficientCovariance=inferenceAvailable?buildCoefficientCovariance({
      xtxInv:rawInverse,residualMoments,coefficientCount:k
    }):null;
    const intervals=method==='ols'&&inferenceAvailable?buildIntervalSamples({
      xtxInv:fit.inverse,coefficients:throughOrigin?[fit.slope*yScale]:[centerY,fit.slope*yScale],
      residualMoments,domain,alpha:curveAlpha,basisBuilder:x=>throughOrigin?[basis(x)]:[1,basis(x)]
    }):null;
    const summary={intercept,slope,equation:throughOrigin?'y = '+formatEquationNumber(slope)+'x':formatLinearEquation(intercept,slope),
      parameters:throughOrigin?{Slope:slope,Intercept:0}:{Intercept:intercept,Slope:slope},
      primaryParameter:{label:'Slope',value:slope}};
    return {mode,fitMethod:method,coefficients,predict,predictionBasis,predictions,domain,summary,coefficientStats,coefficientCovariance,warnings,
      ...(mode==='linear'&&method==='ols'?{
        linearPredictionGeometry:linearPredictionGeometry(points,inferenceAvailable?fit.inverse:null,alpha)
      }:{}),
      metrics:{sampleSize:n,predictors:1,parameterCount:k,residualDf:df,degreesOfFreedom:df,
        sse,weightedSSE,syx:method==='ols'&&df>0?Math.sqrt(sse/df):NaN,
        sst,r2,r2Kind:throughOrigin?'uncentered':null,
        ...(method==='ols'&&inferenceAvailable?gaussianModelTest(sst,sse,1,df):{}),
        adjR2:method==='ols'&&df>0&&Number.isFinite(r2)?1-(1-r2)*(throughOrigin?n:n-1)/df:NaN,
        rmse:Math.sqrt(sse/n),mae:residuals.reduce((sum,value)=>sum+Math.abs(value),0)/n,
        inferenceAvailable,aic:NaN,aicc:NaN,bic:NaN},
      residuals:summarizeResiduals(residuals),
      intervals:intervals?.summary?{...intervals,alpha:curveAlpha,confidenceLevel:(1-curveAlpha)*100}:null,
      derived:{xIntercept:slope!==0?-intercept/slope:NaN}};
  };

  const binomialCoefficient = (n, k) => {
    if(k < 0 || k > n){
      return 0;
    }
    const reduced = Math.min(k, n - k);
    let value = 1;
    for(let index = 1; index <= reduced; index += 1){
      value *= (n - reduced + index) / index;
    }
    return value;
  };

  const buildPolynomialTransform = (degree, center, scale) => {
    const transform = Array.from({ length: degree + 1 }, () => new Array(degree + 1).fill(0));
    for(let normalizedPower = 0; normalizedPower <= degree; normalizedPower += 1){
      const scalePower = Math.pow(scale, normalizedPower);
      for(let rawPower = 0; rawPower <= normalizedPower; rawPower += 1){
        transform[rawPower][normalizedPower] = binomialCoefficient(normalizedPower, rawPower)
          * Math.pow(-center, normalizedPower - rawPower)
          / scalePower;
      }
    }
    return transform;
  };

  const computePolynomialModel = ({ points, degree, alpha, curveAlpha=alpha, domain, xVals, yVals, sst }) => {
    try{
      const center = xVals.reduce((sum, value) => sum + value, 0) / Math.max(xVals.length, 1);
      const scale = Math.max(...xVals.map(value => Math.abs(value - center)), 0);
      if(!(scale > 0)){
        return null;
      }
      const normalizeX = x => (x - center) / scale;
      const normalizedDesign = points.map(pt => {
        const normalizedX = normalizeX(pt.x);
        return Array.from({ length: degree + 1 }, (_, power) => Math.pow(normalizedX, power));
      });
      const solved = solveFrequencyLeastSquares(normalizedDesign, yVals);
      if(!solved.coefficients || !solved.xtxInv){
        return null;
      }
      const normalizedCoefficients = solved.coefficients;
      const transform = buildPolynomialTransform(degree, center, scale);
      const coefficientsMatrix = multiplyPlainMatrices(transform, normalizedCoefficients.map(value => [value]));
      const covarianceRawBase = transformCovariance(solved.xtxInv, transform);
      if(!coefficientsMatrix || !covarianceRawBase){
        return null;
      }
      const coefficients = coefficientsMatrix.map(row => row[0]);
      const predictionBasis={kind:"scaled-polynomial",center,scale,coefficients:normalizedCoefficients};
      const predictNormalized = x => predictFromBasis(predictionBasis,x);
      const predictions = xVals.map(predictNormalized);
      const residuals = predictions.map((pred, idx) => yVals[idx] - pred);
      const sse = residuals.reduce((sum,val)=>sum+val*val,0);
      const r2 = sst === 0 ? 1 : 1 - (sse / sst);
      const termLabels = coefficients.map((_, idx) => idx === 0 ? 'Intercept' : formatPolynomialPowerLabel(idx));
      const coefficientStats = buildCoefficientStats({
        coefficients,
        xtxInv: covarianceRawBase,
        residuals,
        alpha,
        termLabels,
        degreesOfFreedom: points.length - coefficients.length
      });
      const coefficientCovariance = buildCoefficientCovariance({
        xtxInv: covarianceRawBase,
        residuals,
        coefficientCount: coefficients.length
      });
      const intervalInfo = buildIntervalSamples({
        xtxInv: solved.xtxInv,
        coefficients: normalizedCoefficients,
        residuals,
        domain,
        alpha:curveAlpha,
        sampleCount: 160,
        basisBuilder: x => {
          const normalizedX = normalizeX(x);
          return normalizedCoefficients.map((_, power) => Math.pow(normalizedX, power));
        }
      });
      const summary = {
        intercept: coefficients[0],
        slope: coefficients[1],
        equation: formatPolynomialEquation(coefficients),
        parameters: coefficients.reduce((acc, coeff, idx) => {
          const label = idx === 0 ? 'Intercept' : `Coefficient ${formatPolynomialPowerLabel(idx)}`;
          acc[label] = coeff;
          return acc;
        }, {}),
        primaryParameter: {
          label: degree === 2 ? 'Quadratic coefficient' : 'Cubic coefficient',
          value: coefficients.length > degree ? coefficients[degree] : coefficients[coefficients.length - 1]
        },
        numericalBasis: {
          kind: 'centered-scaled-polynomial',
          center,
          scale,
          conditionNumber: solved.conditionNumber
        }
      };
      if(!Number.isFinite(summary.primaryParameter.value)){
        summary.primaryParameter = {
          label: 'Slope',
          value: coefficients[1]
        };
      }
      return {
        coefficients,
        normalizedCoefficients,predictionBasis,
        metrics: {
          sampleSize: points.length,
          predictors: degree,
          ...gaussianModelTest(sst,sse,degree,points.length-degree-1),
          sse,
          sst,
          r2,
          adjR2: points.length > (degree + 1) ? 1 - (1 - r2) * ((points.length - 1) / (points.length - degree - 1)) : r2,
          rmse: Math.sqrt(sse / points.length),
          mae: residuals.reduce((sum,val)=>sum+Math.abs(val),0)/points.length,
          conditionNumber: solved.conditionNumber
        },
        residuals: summarizeResiduals(residuals),
        predictions,
        predict: predictNormalized,

        coefficientStats,
        coefficientCovariance,
        intervals: intervalInfo.summary ? {
          alpha:curveAlpha,
          tCritical: intervalInfo.tCritical,
          degreesOfFreedom: intervalInfo.degreesOfFreedom,
          samples: intervalInfo.samples,
          summary: intervalInfo.summary
        } : null,
        summary
      };
    }catch(err){
      console.error('Polynomial regression failure', err);
      return null;
    }
  };

  // Unlike the stabilized sigmoid evaluator, an actual concentration or its
  // confidence limit must not be clamped to a different numeric value.
  const concentrationFromLog10 = value => {
    const result = Math.pow(10, value);
    return Number.isFinite(value) && Number.isFinite(result) && result > 0 ? result : NaN;
  };

  // A concentration is a monotone transformation of the fitted log
  // coordinate, not a second fitted parameter. Preserve its identification
  // status and distinguish a mathematical limit from numeric overflow.
  const deriveConcentrationRow = source => {
    const estimate=concentrationFromLog10(source.estimate);
    const ciLow=concentrationFromLog10(source.ciLow);
    const ciHigh=concentrationFromLog10(source.ciHigh);
    const se=Math.LN10*estimate*source.standardError;
    let confidenceStatus=source.confidenceStatus;
    if(source.confidenceMethod==='profile-likelihood'&&!source.fixed){
      const statuses=String(confidenceStatus||'').split('/');
      const transformStatus=(status,value,side)=>{
        if(status==='ok'&&!Number.isFinite(value)) return 'not-representable';
        if(status==='unbounded'&&side==='lower') return 'zero-limit';
        return status||'unavailable';
      };
      confidenceStatus=[
        transformStatus(statuses[0],ciLow,'lower'),
        transformStatus(statuses[1],ciHigh,'upper')
      ].join('/');
    }else if(!source.fixed&&Number.isFinite(source.ciLow)&&Number.isFinite(source.ciHigh)
      &&(!Number.isFinite(ciLow)||!Number.isFinite(ciHigh))){
      confidenceStatus='not-representable';
    }
    return {term:'IC50',derived:true,estimate,
      standardError:Number.isFinite(se)?se:NaN,tStatistic:NaN,pValue:NaN,
      ciLow,ciHigh,confidenceMethod:source.confidenceMethod,confidenceStatus,
      ...(source.fixed?{fixed:true}:{}),
      ...(source.estimateStatus?{estimateStatus:source.estimateStatus}:{})};
  };

  const appendConcentrationProfile = (profile,row) => {
    if(!profile) return;
    profile.derived=Number.isFinite(row.ciLow)&&Number.isFinite(row.ciHigh)
      ? [{term:row.term,estimate:row.estimate,lower:row.ciLow,upper:row.ciHigh}]:[];
  };

  const isLikelyBinaryResponse = (points) => {
    if(!Array.isArray(points) || !points.length){
      return false;
    }
    let withinUnit = true;
    let boundaryCount = 0;
    const rounded = new Set();
    points.forEach(pt => {
      const yVal = Number(pt?.y);
      if(!Number.isFinite(yVal)){
        return;
      }
      if(yVal < 0 || yVal > 1){
        withinUnit = false;
      }else{
        if(Math.abs(yVal) <= 1e-6 || Math.abs(yVal - 1) <= 1e-6){
          boundaryCount += 1;
        }
        rounded.add(Math.round(yVal * 1000) / 1000);
      }
    });
    if(!withinUnit){
      return false;
    }
    if(rounded.size <= 2){
      return true;
    }
    const boundaryRatio = boundaryCount / Math.max(points.length, 1);
    return rounded.size <= 4 && boundaryRatio >= 0.8;
  };

  const normalizeDoseResponseXScale = value => {
    const normalized = String(value || '').trim().toLowerCase();
    return normalized === 'raw-concentration' || normalized === 'concentration'
      ? 'raw-concentration'
      : 'log10';
  };

  const buildDoseResponseInitialVector = initialValues => {
    if(!initialValues || typeof initialValues !== 'object') return null;
    const source = Array.isArray(initialValues)
      ? {
          bottom: initialValues[0],
          top: initialValues[1],
          logIC50: initialValues[2],
          hillSlope: initialValues[3]
        }
      : initialValues;
    const bottom = Number(source.bottom ?? source.Bottom);
    const top = Number(source.top ?? source.Top);
    const ic50 = Number(source.IC50 ?? source.ic50);
    const logIC50 = Number(source.logIC50 ?? source.LogIC50);
    const hillSlope = Number(source.hillSlope ?? source.HillSlope);
    const resolvedLogIC50 = Number.isFinite(logIC50)
      ? logIC50
      : (Number.isFinite(ic50) && ic50 > 0 ? Math.log10(ic50) : NaN);
    if(!Number.isFinite(bottom) || !Number.isFinite(top)
      || !Number.isFinite(resolvedLogIC50) || !Number.isFinite(hillSlope)
      || top <= bottom){
      return null;
    }
    return [bottom,top,resolvedLogIC50,hillSlope];
  };

  const transformDoseResponseX = (x, xScale = 'log10') => {
    const numeric = Number(x);
    if(!Number.isFinite(numeric)) return NaN;
    if(normalizeDoseResponseXScale(xScale) !== 'raw-concentration') return numeric;
    // Zero is the exact limiting log coordinate, not a small positive dose.
    return numeric > 0 ? Math.log10(numeric) : (numeric === 0 ? -Infinity : NaN);
  };

  const evaluateDoseResponse4PL = (params, x) => {
    if(!params || (!Number.isFinite(x) && x !== -Infinity)){
      return NaN;
    }
    const bottom = Number(params.bottom);
    const top = Number(params.top);
    const logIC50 = Number(params.logIC50);
    const hillSlope = Number(params.hillSlope);
    if(!Number.isFinite(bottom) || !Number.isFinite(top) || !Number.isFinite(logIC50) || !Number.isFinite(hillSlope)){
      return NaN;
    }
    const span = top - bottom;
    if(!Number.isFinite(span)){
      return NaN;
    }
    if(x === -Infinity){
      return hillSlope > 0 ? bottom : hillSlope < 0 ? top : bottom + span / 2;
    }
    if(hillSlope===0) return bottom+span/2;
    const exponent=(logIC50-x)*hillSlope*Math.LN10;
    const e=Math.exp(-Math.abs(exponent));
    const fraction=exponent>=0?e/(1+e):1/(1+e);
    return bottom+span*fraction;
  };

  const fromDoseResponseParamVector = (vector) => ({
    bottom: Number(vector?.[0]),
    top: Number(vector?.[1]),
    logIC50: Number(vector?.[2]),
    hillSlope: Number(vector?.[3])
  });

  // Analytic derivatives in physical bottom/top/log-concentration/hill
  // coordinates; exact zero concentration has its limiting derivative.
  // Derivatives in the estimator's physical parameter coordinates.
  // Compute both sigmoid tails without 1-q cancellation or exponent clipping.
  // Location is LogIC50 for 4PL, LogLocation for asymmetric 5PL.
  const doseResponseParameterGradient=(coefficients,logX)=>{
    const [bottom,top,location,hill,asymmetry=1]=coefficients;
    const span=top-bottom, size=coefficients.length;
    const unavailable=()=>Array(size).fill(NaN);
    if(!Number.isFinite(span)||!(asymmetry>0)) return unavailable();
    if(logX===-Infinity){
      if(hill===0) return unavailable();
      return hill>0?[1,0,0,0]:[0,1,0,0];
    }
    const delta=location-logX;
    if(!Number.isFinite(delta)) return unavailable();
    const z=hill===0?0:delta*hill*Math.LN10;
    const logDenominator=softplus(z);
    const logQ=-asymmetry*logDenominator;
    const q=Math.exp(logQ);
    // Multiply by the derivative coordinate in log magnitude, preserving
    // representable tails even when q or its complement alone underflows.
    const logCommon=Math.log(Math.abs(span))+Math.log(asymmetry)+logQ
      -softplus(-z)+Math.log(Math.LN10);
    const derivative=value=>value===0||span===0?0
      :-Math.sign(span)*Math.sign(value)*Math.exp(logCommon+Math.log(Math.abs(value)));
    const g=[-Math.expm1(logQ),q,derivative(hill),derivative(delta)];
    if(size===5){
      const asymDerivative=span===0||logDenominator===0||logDenominator===Infinity?0
        :-Math.sign(span)*Math.exp(Math.log(Math.abs(span))+logQ+Math.log(logDenominator));
      g.push(asymDerivative);
    }
    return g;
  };

  const buildDoseResponseIntervals = ({ params, covariance, sigmaSq, tCritical, domain, includeZero = false, sampleCount = 200 }) => {
    const standardError=factorDoseResponseCovariance(covariance,4)?.standardError;
    if(!standardError || !Number.isFinite(sigmaSq) || sigmaSq<0 || !Number.isFinite(tCritical)){
      return { samples: [], summary: null };
    }
    const minX = Number.isFinite(domain?.minX) ? domain.minX : NaN;
    const maxX = Number.isFinite(domain?.maxX) ? domain.maxX : NaN;
    if(!Number.isFinite(minX) || !Number.isFinite(maxX) || minX === maxX){
      return { samples: [], summary: null };
    }
    const positiveCount = sampleCount - Number(includeZero);
    const step = (maxX - minX) / Math.max(positiveCount - 1, 1);
    const samples = [];
    let ciMin = Infinity;
    let ciMax = -Infinity;
    let piMin = Infinity;
    let piMax = -Infinity;
    for(let idx = 0; idx < sampleCount; idx++){
      const positiveIndex = idx - Number(includeZero);
      const x = positiveIndex < 0 ? -Infinity
        : idx === sampleCount - 1 ? maxX : minX + step * positiveIndex;
      const y = evaluateDoseResponse4PL(params, x);
      if(!Number.isFinite(y)){
        continue;
      }
      const gradient=doseResponseParameterGradient([params.bottom,params.top,params.logIC50,params.hillSlope],x);
      const meanSe=standardError(gradient);
      const ciHalf = Number.isFinite(meanSe) ? tCritical * meanSe : NaN;
      const predictionSe = Math.hypot(meanSe,Math.sqrt(sigmaSq));
      const piHalf = Number.isFinite(predictionSe) ? tCritical * predictionSe : NaN;
      const ciLow = Number.isFinite(ciHalf) ? y - ciHalf : NaN;
      const ciHigh = Number.isFinite(ciHalf) ? y + ciHalf : NaN;
      const piLow = Number.isFinite(piHalf) ? y - piHalf : NaN;
      const piHigh = Number.isFinite(piHalf) ? y + piHalf : NaN;
      if(Number.isFinite(ciLow) && ciLow < ciMin){ ciMin = ciLow; }
      if(Number.isFinite(ciHigh) && ciHigh > ciMax){ ciMax = ciHigh; }
      if(Number.isFinite(piLow) && piLow < piMin){ piMin = piLow; }
      if(Number.isFinite(piHigh) && piHigh > piMax){ piMax = piHigh; }
      samples.push({ x, y, ciLow, ciHigh, piLow, piHigh });
    }
    const summary = samples.length
      ? {
          ciMin: Number.isFinite(ciMin) ? ciMin : NaN,
          ciMax: Number.isFinite(ciMax) ? ciMax : NaN,
          piMin: Number.isFinite(piMin) ? piMin : NaN,
          piMax: Number.isFinite(piMax) ? piMax : NaN
        }
      : null;
    return { samples, summary };
  };

  const doseResponseSlopeTailObjective = (points,params,fixedCenter,frequencySample,direction) => {
    const [bottom,top,center]=params;
    const left=direction<0?top:bottom;
    const right=direction<0?bottom:top;
    const weight=i=>frequencySample?.frequencies[i]??1;
    const error=(point,i,prediction)=>weight(i)*(point.y-prediction)**2;
    if(fixedCenter){
      return points.reduce((sum,point,i)=>sum+error(point,i,point.x<center?left:
        point.x>center?right:bottom+(top-bottom)/2),0);
    }
    // With a free center, it can approach any observed finite X at rate
    // O(1/|slope|), giving any intermediate response at that X in the limit.
    // Plateau endpoints are also attainable as limits of such sequences.
    // Group exact duplicate X values before selecting the middle response.
    const groups=[];
    points.forEach((point,i)=>{
      let group=groups.at(-1);
      if(!group||group.x!==point.x){
        group={x:point.x,observations:[],weight:0,sum:0,leftSS:0,rightSS:0};
        groups.push(group);
      }
      group.observations.push([point,i]);
      group.weight+=weight(i);
      group.sum+=weight(i)*point.y;
      group.leftSS+=error(point,i,left);
      group.rightSS+=error(point,i,right);
    });
    const suffix=new Array(groups.length+1).fill(0);
    for(let i=groups.length-1;i>=0;i--) suffix[i]=suffix[i+1]+groups[i].rightSS;
    let prefix=0,best=Infinity;
    for(let i=0;i<groups.length;i++){
      const group=groups[i];
      if(Number.isFinite(group.x)){
        const middle=Math.max(bottom,Math.min(top,group.sum/group.weight));
        const middleSS=group.observations.reduce((sum,[point,j])=>sum+error(point,j,middle),0);
        best=Math.min(best,prefix+middleSS+suffix[i+1]);
      }
      prefix+=group.leftSS;
    }
    return best;
  };

  const computeDoseResponse4PLModel = ({ points, alpha, domain, xScale = 'log10', initialValues = null,
    parameterConfidenceMethod = 'wald', method = 'ols', frequencySample, parameters = {} }) => {
    const fixedValues = doseResponseFixedValues(parameters);
    if(!fixedValues) return null;
    const fixedMask = fixedValues.map(Number.isFinite);
    const parameterCount = fixedMask.filter(fixed => !fixed).length;
    if(!Array.isArray(points) || points.length < Math.max(2, parameterCount) || !parameterCount){
      return null;
    }
    const normalizedXScale = normalizeDoseResponseXScale(xScale);
    const modelPoints = points.map(point => ({
      ...point,
      x: transformDoseResponseX(point.x, normalizedXScale)
    }));
    if(modelPoints.some(point => Number.isNaN(point.x))){
      return null;
    }
    const sortedByX = modelPoints.slice().sort((a,b) => a.x - b.x);
    const sortedFrequencySample = frequencySample ? { ...frequencySample,
      frequencies: sortedByX.map(point => point.moments.n) } : undefined;
    const finitePoints = sortedByX.filter(point => Number.isFinite(point.x));
    if(new Set(finitePoints.map(point => point.x)).size < 2) return null;
    const xVals = finitePoints.map(pt => pt.x);
    const yVals = sortedByX.map(pt => pt.y);
    const yMin = Math.min(...yVals);
    const yMax = Math.max(...yVals);
    const responseScale=nonlinearResponseScale(sortedByX);
    const spanGuess=Math.max(yMax-yMin,responseScale*1e-6);
    const yMid = yMin + (spanGuess / 2);
    const xNearMid = finitePoints.reduce((best, point) => {
      const distance = Math.abs(point.y - yMid);
      if(!best || distance < best.distance){
        return { x: point.x, distance };
      }
      return best;
    }, null);
    const sortedXOnly = xVals.slice().sort((a,b) => a - b);
    const medianX = sortedXOnly.length % 2 === 0
      ? (sortedXOnly[(sortedXOnly.length / 2) - 1] + sortedXOnly[sortedXOnly.length / 2]) / 2
      : sortedXOnly[Math.floor(sortedXOnly.length / 2)];
    const meanX = jStatLib.mean(xVals);
    const meanY = jStatLib.mean(yVals);
    const finiteMeanY = jStatLib.mean(finitePoints.map(point => point.y));
    const slopeNumerator = xVals.reduce((sum, value, idx) => sum + ((value - meanX) * (finitePoints[idx].y - finiteMeanY)), 0);
    const slopeDenominator = xVals.reduce((sum, value) => sum + Math.pow(value - meanX, 2), 0);
    const linearSlope = slopeDenominator !== 0 ? slopeNumerator / slopeDenominator : 0;
    const hillSeed = linearSlope <= 0 ? -1 : 1;
    const seedCenter = Number.isFinite(xNearMid?.x) ? xNearMid.x : (Number.isFinite(medianX) ? medianX : meanX);
    const initialVectors = [
      [yMin,yMin+spanGuess,seedCenter,hillSeed],
      [yMin-0.1*spanGuess,yMin+1.1*spanGuess,seedCenter,hillSeed],
      [yMin,yMin+spanGuess,medianX,hillSeed*0.5],
      [yMin,yMin+spanGuess,meanX,hillSeed],
      [yMin,yMin+spanGuess,seedCenter,-hillSeed]
    ].filter(vector => vector.every(value => Number.isFinite(value)));
    const nativeInitial = buildDoseResponseInitialVector(initialValues);
    if(nativeInitial){
      initialVectors.unshift(nativeInitial);
    }
    if(!initialVectors.length){
      initialVectors.push([yMin,yMin+spanGuess,0,hillSeed]);
    }
    // Within-cell SS is constant during optimization. Compare the variable
    // part directly so very large within-cell variation cannot change the
    // selected solution through floating-point cancellation.
    const objective = candidate => sortedFrequencySample ? candidate.objectiveSse : candidate.sse;
    let bestFit = null;
    initialVectors.forEach(initial=>{
      const fit=fitDoseResponseWithSharedOptimizer({points:sortedByX,starting:initial,
        frequencySample:sortedFrequencySample, fixedValues});
      if(fit&&(!bestFit||objective(fit)<objective(bestFit))) bestFit=fit;
    });
    if(!bestFit||!Number.isFinite(bestFit.sse)) return null;
    const profileRequested=parameterConfidenceMethod==='profile-likelihood';
    const profileEligible=profileRequested&&String(method).toLowerCase()==='ols';
    const refinementVerified=bestFit.converged;
    const params=fromDoseResponseParamVector(bestFit.params);
    const coefficients=[params.bottom,params.top,params.logIC50,params.hillSlope];
    // Physical optimizer coordinates and actual input scale are the exact
    // predictor, not the derived IC50 or graph sampling coordinates.
    const predictionBasis={kind:'dose-response-4pl',xScale:normalizedXScale,coefficients};
    const predictions = Array.isArray(bestFit.predictions) ? bestFit.predictions : sortedByX.map(pt => evaluateDoseResponse4PL(params, pt.x));
    const residuals = predictions.map((prediction, idx) => sortedByX[idx].y - prediction);
    const observationCount = sortedFrequencySample?.n ?? sortedByX.length;
    const sse = sortedFrequencySample ? bestFit.sse : residuals.reduce((sum, value) => sum + (value * value), 0);
    const sst = sortedFrequencySample ? sortedFrequencySample.sst : yVals.reduce((sum, value) => sum + Math.pow(value - meanY, 2), 0);
    const rmse = Math.sqrt(sse / observationCount);
    const mae = sortedFrequencySample ? NaN : residuals.reduce((sum, value) => sum + Math.abs(value), 0) / sortedByX.length;
    const r2 = sst === 0 ? 1 : 1 - (sse / sst);
    const adjR2 = observationCount > parameterCount
      ? 1 - ((1 - r2) * ((observationCount - 1) / (observationCount - parameterCount)))
      : r2;
    // The shared constrained optimizer operates in bottom/log-span/center/hill
    // coordinates. Transform its inferential covariance to physical plateaus.
    const inference=bestFit.inference;
    const physicalCovariance=inference?.available?inference.covariance:null;
    const covarianceInfo={
      covariance:physicalCovariance,
      standardErrors:physicalCovariance?.map((row,i)=>Math.sqrt(row[i])),
      sigmaSq:inference?.sigmaSq??NaN,degreesOfFreedom:inference?.dof??observationCount-parameterCount,
      tCritical:inference?.available?jStatLib.studentt.inv(1-alpha/2,inference.dof):NaN
    };
    const standardErrors = covarianceInfo.standardErrors || [NaN, NaN, NaN, NaN];
    const tCritical = covarianceInfo.tCritical;
    const degreesOfFreedom = covarianceInfo.degreesOfFreedom;
    const terms = ['Bottom','Top','LogIC50','HillSlope'];
    const estimates = [params.bottom, params.top, params.logIC50, params.hillSlope];
    const coefficientStats = terms.map((term, idx) => {
      const estimate = estimates[idx];
      const fixed = fixedMask[idx];
      const standardError = fixed ? NaN : standardErrors[idx];
      const ciHalfWidth = Number.isFinite(tCritical) && Number.isFinite(standardError)
        ? tCritical * standardError
        : NaN;
      return {
        term,
        estimate,
        fixed,
        standardError,
        tStatistic:NaN,
        pValue:NaN,
        confidenceMethod:'wald',
        confidenceStatus:fixed?'fixed':Number.isFinite(standardError)?'approximate':'unavailable',
        ciLow: Number.isFinite(ciHalfWidth) ? estimate - ciHalfWidth : NaN,
        ciHigh: Number.isFinite(ciHalfWidth) ? estimate + ciHalfWidth : NaN
      };
    });
    const profileLikelihood = profileRequested
      ? (profileEligible && refinementVerified && bestFit.converged
        ? computeNonlinearProfileLikelihood({
            points: sortedByX,
            fit: { params: estimates, sse, objectiveSse: sortedFrequencySample ? bestFit.objectiveSse : sse,
              converged:true,parameterScales:nonlinearParameterScales(sortedByX,terms),inference: {
              dof: degreesOfFreedom,
              available: !!covarianceInfo.covariance,
              parameterIdentification:inference?.parameterIdentification,
              covariance: covarianceInfo.covariance
            } },
            alpha, labels: terms, frequencySample: sortedFrequencySample, fixedMask,
            refitAt: ({ index, value, starting, retry }) => {
              const constrained=fixedValues.map((fixed,i)=>i===index?value:fixed);
              const seeds=retry?[starting,...initialVectors.map(vector=>vector.map((v,i)=>i===index?value:v))]:[starting];
              let best=null;
              for(const seed of seeds){
                const candidate=fitDoseResponseWithSharedOptimizer({points:sortedByX,starting:seed,
                  fixedValues:constrained,frequencySample:sortedFrequencySample,skipInference:true});
                if(candidate&&(!best||objective(candidate)<objective(best))) best=candidate;
              }
              return best;
            },
            unboundedTailObjective: (index,direction)=>index===3
              ? doseResponseSlopeTailObjective(sortedByX,estimates,fixedMask[2],sortedFrequencySample,direction)
              : null
          })
        : { method: 'extra-sum-of-squares-F', available: false, status:'unavailable',
            confidenceLevel: (1 - alpha) * 100, parameters: [],
            reason: profileEligible
              ? 'The 4PL optimum could not be verified by the shared constrained optimizer.'
              : 'Profile-likelihood intervals require ordinary least squares.' })
      : null;
    if(profileRequested){
      coefficientStats.forEach((row, index) => {
        const entry = profileLikelihood?.parameters?.[index];
        row.ciLow = entry?.lowerStatus === 'ok' ? entry.lower : NaN;
        row.ciHigh = entry?.upperStatus === 'ok' ? entry.upper : NaN;
        row.confidenceMethod = 'profile-likelihood';
        row.confidenceStatus = entry ? `${entry.lowerStatus}/${entry.upperStatus}` : 'unavailable';
        if(!row.fixed && row.confidenceStatus!=='ok/ok'){
          row.estimateStatus='representative';
          row.standardError=NaN;
        }
      });
    }
    if(!profileRequested&&!covarianceInfo.covariance){
      coefficientStats.forEach(row=>{if(!row.fixed) row.estimateStatus='representative';});
    }
    const logIC50Stat = coefficientStats.find(entry => entry.term === 'LogIC50');
    const ic50Stat=deriveConcentrationRow(logIC50Stat);
    const ic50Value=ic50Stat.estimate;
    coefficientStats.push(ic50Stat);
    appendConcentrationProfile(profileLikelihood,ic50Stat);
    const includeZero = normalizedXScale === 'raw-concentration'
      && (domain ? domain.minX === 0 : sortedByX[0].x === -Infinity);
    const modelDomain = domain && normalizedXScale === 'raw-concentration'
      ? {
          minX: includeZero ? Math.min(...xVals) : transformDoseResponseX(domain.minX, normalizedXScale),
          maxX: transformDoseResponseX(domain.maxX, normalizedXScale)
        }
      : domain;
    const intervals = buildDoseResponseIntervals({
      params,
      covariance: covarianceInfo.covariance,
      sigmaSq: covarianceInfo.sigmaSq,
      tCritical,
      domain: modelDomain || { minX: Math.min(...xVals), maxX: Math.max(...xVals) },
      includeZero
    });
    const displayIntervals = normalizedXScale === 'raw-concentration' && intervals?.samples?.length
      ? {
          ...intervals,
          samples: intervals.samples.map(sample => ({
            ...sample,
            x: sample.x === -Infinity ? 0 : Math.pow(10, sample.x)
          }))
        }
      : intervals;
    const warnings = [];
    if(!Number.isFinite(ic50Value)){
      warnings.push('Derived IC50 is outside the representable numeric range; use the fitted LogIC50.');
    }else if(logIC50Stat && Number.isFinite(logIC50Stat.ciLow) && Number.isFinite(logIC50Stat.ciHigh)
      && !(Number.isFinite(ic50Stat.ciLow) && Number.isFinite(ic50Stat.ciHigh))){
      warnings.push('Derived IC50 confidence limits are outside the representable numeric range; use the LogIC50 limits.');
    }
    if(!bestFit.converged){
      warnings.push('Dose-response optimization did not fully converge; interpret IC50 with caution.');
    }
    if(!covarianceInfo.covariance){
      warnings.push('Local covariance-based uncertainty is unavailable: '+(inference?.reason||'The covariance matrix could not be estimated.'));
    }
    if(coefficientStats.some(row=>row.estimateStatus==='representative')){
      warnings.push('Representative fitted values describe the curve but are not established inferential estimates. Incomplete profile limits are not replaced with Wald limits.');
    }
    if(!profileRequested) warnings.push('Wald intervals are local approximations; they do not establish global parameter identifiability.');
    if(profileRequested && profileLikelihood?.status !== 'complete'){
      warnings.push(`4PL profile-likelihood intervals ${profileLikelihood?.status || 'unavailable'}: ${profileLikelihood?.reason || 'One or more confidence limits are not established.'}`);
    }
    regressionDebug('dose-response 4PL fit', {
      sampleSize: sortedByX.length,
      iterations: bestFit.iterations,
      sse,
      r2,
      ic50: ic50Value,
      logIC50: params.logIC50,
      hillSlope: params.hillSlope
    });
    return {
      mode: 'doseResponse4pl',
      coefficients,
      predictionBasis,
      predictionGeometry:doseResponsePredictionGeometry(points,alpha),
      metrics: {
        sampleSize: observationCount,
        parameterCount, degreesOfFreedom, converged:bestFit.converged===true,
        inferenceAvailable:!!covarianceInfo.covariance,
        predictors: NaN,
        syx:degreesOfFreedom>0?Math.sqrt(sse/degreesOfFreedom):NaN,
        ...(sortedFrequencySample ? { summaryPointCount: sortedByX.length,
          distinctXCount: sortedFrequencySample.distinctX, parameterCount, degreesOfFreedom,
          conditionNumber: inference?.conditionNumber } : {}),
        sse,
        sst,
        r2,
        adjR2: sortedFrequencySample ? NaN : adjR2,
        rmse,
        mae,
        iterations: bestFit.iterations
      },
      residuals: sortedFrequencySample ? summarizeFrequencyResiduals(sortedByX, predictions, observationCount)
        : summarizeResiduals(residuals),
      predictions: sortedFrequencySample ? modelPoints.map(point => evaluateDoseResponse4PL(params, point.x)) : predictions,
      predict: x => predictFromBasis(predictionBasis,x),
      xScale: normalizedXScale,
      diagnostics:{inferenceAvailable:!!covarianceInfo.covariance,
        inferenceReason:inference?.reason||null, parameterIdentification:inference?.parameterIdentification||'not-assessed',
        jacobianRank:inference?.rank,
        conditionNumber:inference?.conditionNumber},
      coefficientStats,
      coefficientCovariance: covarianceInfo.covariance || null,
      ...(profileRequested ? {profileLikelihood} : {}),
      intervals: displayIntervals.summary && (!profileRequested||profileLikelihood?.status==='complete') ? {
        alpha,
        tCritical,
        degreesOfFreedom,
        samples: displayIntervals.samples,
        summary: displayIntervals.summary
      } : null,
      summary: {
        intercept: params.bottom,
        slope: params.hillSlope,
        equation: normalizedXScale === 'raw-concentration'
          ? `y = ${formatEquationNumber(params.bottom)} + ${formatEquationNumber(params.top - params.bottom)}/[1 + (${formatEquationNumber(ic50Value)}/x)^${formatEquationNumber(params.hillSlope)}]`
          : `y = ${formatEquationNumber(params.bottom)} + ${formatEquationNumber(params.top - params.bottom)}/[1 + exp(ln(10) × (${formatEquationNumber(params.logIC50)} − x) × ${formatEquationNumber(params.hillSlope)})]`,
        parameters: {
          Bottom: params.bottom,
          Top: params.top,
          LogIC50: params.logIC50,
          HillSlope: params.hillSlope,
          IC50: ic50Value,
          Span: params.top - params.bottom
        },
        primaryParameter: ic50Stat.estimateStatus==='representative'||!Number.isFinite(ic50Value)?null:{
          label: 'IC50',
          value: ic50Value
        }
      },
      domain: domain || { minX: Math.min(...xVals), maxX: Math.max(...xVals) },
      warnings
    };
  };

  const computeLogisticModel = ({ points, alpha, domain }) => {
    const warnings = [];
    const logisticPoints = (Array.isArray(points) ? points : []).map(pt=>({x:Number(pt.x),y:Number(pt.y)}));
    if(logisticPoints.some(pt=>!Number.isFinite(pt.x) || !(pt.y===0 || pt.y===1))){
      return {
        coefficients:[NaN,NaN], metrics:{sampleSize:0}, residuals:{mean:NaN,sd:NaN,min:NaN,max:NaN},
        warnings:['Binary logistic regression requires finite X values and Y encoded exactly as 0 or 1. Invalid values were not clamped.'],
        available:false
      };
    }
    const n=logisticPoints.length;
    const eventCount=logisticPoints.reduce((sum,pt)=>sum+pt.y,0);
    if(n<3 || eventCount===0 || eventCount===n){
      return {coefficients:[NaN,NaN],metrics:{sampleSize:n},residuals:{mean:NaN,sd:NaN,min:NaN,max:NaN},warnings:['Logistic regression requires at least one event and one non-event.'],available:false};
    }
    let meanX=logisticPoints[0].x;
    for(let i=1;i<n;i++){
      meanX += (logisticPoints[i].x-meanX)/(i+1);
    }
    const centeredX=logisticPoints.map(pt=>pt.x-meanX);
    const scaleX=stableHypot(centeredX)/Math.sqrt(Math.max(n-1,1));
    if(!(scaleX>0)){
      return {coefficients:[NaN,NaN],metrics:{sampleSize:n},residuals:{mean:NaN,sd:NaN,min:NaN,max:NaN},warnings:['Logistic regression requires variation in X.'],available:false};
    }
    const xs=logisticPoints.map(pt=>(pt.x-meanX)/scaleX);
    const ys=logisticPoints.map(pt=>pt.y);
    const sigmoid=z=>z>=0 ? 1/(1+Math.exp(-Math.min(z,40))) : Math.exp(Math.max(z,-40))/(1+Math.exp(Math.max(z,-40)));
    // Reuse the shared QR factorization for the Fisher system; logistic inference
    // remains model-specific because its Bernoulli likelihood is not least squares.
    const solveFisherSystem = (weights, targetResiduals = null) => {
      const weightedDesign = [];
      const weightedTarget = [];
      for(let i=0;i<n;i++){
        const weight = Math.max(Number(weights?.[i]) || 0, 0);
        const rootWeight = Math.sqrt(weight);
        weightedDesign.push([rootWeight, rootWeight * xs[i]]);
        if(targetResiduals){
          weightedTarget.push([rootWeight > 0 ? targetResiduals[i] / rootWeight : 0]);
        }
      }
      return solveLeastSquares(
        weightedDesign,
        targetResiduals ? weightedTarget : weightedDesign.map(() => [0])
      );
    };
    const logLikelihood=(b0,b1)=>ys.reduce((sum,y,i)=>{
      const p=Math.max(1e-15,Math.min(1-1e-15,sigmoid(b0+b1*xs[i])));
      return sum+y*Math.log(p)+(1-y)*Math.log(1-p);
    },0);
    let b0=Math.log(eventCount/(n-eventCount));
    let b1=0;
    let converged=false;
    let iteration=0;
    let currentLl=logLikelihood(b0,b1);
    for(;iteration<100;iteration++){
      const weights = [];
      const scoreResiduals = [];
      for(let i=0;i<n;i++){
        const p=sigmoid(b0+b1*xs[i]);
        const w=Math.max(p*(1-p),1e-12);
        weights.push(w);
        scoreResiduals.push(ys[i]-p);
      }
      const fisher = solveFisherSystem(weights, scoreResiduals);
      if(!fisher?.coefficients || !fisher.xtxInv || fisher.rank < 2){
        warnings.push('The Fisher information matrix is singular; complete or quasi-complete separation is likely.');
        break;
      }
      const [step0,step1] = fisher.coefficients;
      let factor=1;
      let accepted=false;
      while(factor>=1/1024){
        const candidate0=b0+factor*step0;
        const candidate1=b1+factor*step1;
        const candidateLl=logLikelihood(candidate0,candidate1);
        if(Number.isFinite(candidateLl) && candidateLl>=currentLl-1e-10){
          b0=candidate0; b1=candidate1; currentLl=candidateLl; accepted=true; break;
        }
        factor/=2;
      }
      if(!accepted){ warnings.push('Logistic maximum-likelihood optimization could not find an improving Newton step.'); break; }
      if(Math.max(Math.abs(factor*step0),Math.abs(factor*step1))<1e-9){ converged=true; break; }
      if(Math.abs(b0)>30 || Math.abs(b1)>30){ warnings.push('Very large coefficients indicate complete or quasi-complete separation; Wald inference is unreliable.'); break; }
    }
    if(!converged) warnings.push('Logistic maximum-likelihood fit did not fully converge.');
    const beta1=b1/scaleX;
    const beta0=b0-beta1*meanX;
    const predict=x=>sigmoid(b0+b1*((Number(x)-meanX)/scaleX));
    const predictions=logisticPoints.map(pt=>predict(pt.x));
    const residuals=predictions.map((p,i)=>ys[i]-p);
    const sse=residuals.reduce((sum,value)=>sum+(value*value),0);
    const rmse=Math.sqrt(sse/n);
    const mae=residuals.reduce((sum,value)=>sum+Math.abs(value),0)/n;
    const eps=1e-15;
    const ll=logisticPoints.reduce((sum,pt,i)=>{const p=Math.max(eps,Math.min(1-eps,predictions[i]));return sum+pt.y*Math.log(p)+(1-pt.y)*Math.log(1-p);},0);
    const meanY=eventCount/n;
    const nullLl=ys.reduce((sum,y)=>sum+y*Math.log(meanY)+(1-y)*Math.log(1-meanY),0);
    const pseudoR2=1-(ll/nullLl);
    let covariance=null;
    let covarianceStandardized=null;
    {
      const finalWeights = logisticPoints.map((_,i)=>{
        const p=sigmoid(b0+b1*xs[i]);
        return p*(1-p);
      });
      const fisher = solveFisherSystem(finalWeights);
      if(fisher?.xtxInv && fisher.rank >= 2){
        covarianceStandardized=fisher.xtxInv;
        const transform=[[1,-meanX/scaleX],[0,1/scaleX]];
        covariance=transformCovariance(covarianceStandardized, transform);
      }
    }
    const normal=jStatLib?.normal;
    const zCritical=normal?.inv ? normal.inv(1-alpha/2,0,1) : 1.959963984540054;
    const normalP = z => normalTwoSidedPValue(z);
    const coefficients=[beta0,beta1];
    const inferenceAvailable=converged && covariance && coefficients.every(Number.isFinite);
    const coefficientStats=inferenceAvailable ? coefficients.map((estimate,index)=>{
      const standardError=Math.sqrt(Math.max(0,covariance[index][index]));
      const zStatistic=standardError>0 ? estimate/standardError : NaN;
      return {
        term:index===0?'Intercept':'Slope',
        estimate,
        standardError,
        statistic:zStatistic,
        zStatistic,
        tStatistic:zStatistic,
        pValue:normalP(zStatistic),
        ciLow:estimate-zCritical*standardError,
        ciHigh:estimate+zCritical*standardError,
        distribution:'normal',
        statisticLabel:'z'
      };
    }) : [];
    if(covariance && !converged){
      warnings.push('Coefficient standard errors, confidence intervals, and p-values were suppressed because the logistic fit did not converge.');
    }
    const minX=Number.isFinite(domain?.minX)?domain.minX:Math.min(...logisticPoints.map(pt=>pt.x));
    const maxX=Number.isFinite(domain?.maxX)?domain.maxX:Math.max(...logisticPoints.map(pt=>pt.x));
    const intervalSamples=[];
    if(inferenceAvailable && covariance && covarianceStandardized && maxX>minX){
      for(let i=0;i<160;i++){
        const x=i===159?maxX:minX+(maxX-minX)*i/159;
        const standardizedX=(x-meanX)/scaleX;
        const eta=b0+b1*standardizedX;
        const variance=Math.max(0,
          covarianceStandardized[0][0]
          +2*standardizedX*covarianceStandardized[0][1]
          +standardizedX*standardizedX*covarianceStandardized[1][1]
        );
        const half=zCritical*Math.sqrt(variance);
        intervalSamples.push({x,y:predict(x),ciLow:sigmoid(eta-half),ciHigh:sigmoid(eta+half),piLow:NaN,piHigh:NaN});
      }
    }
    const diagnosticOnly = !inferenceAvailable;
    const publicCoefficients = diagnosticOnly ? [NaN, NaN] : coefficients;
    const summary = diagnosticOnly
      ? {
          intercept: NaN,
          slope: NaN,
          equation: 'Diagnostic probability curve only; ordinary logistic maximum-likelihood estimates are unavailable.',
          parameters: {},
          primaryParameter: { label: 'Odds ratio per unit X', value: NaN },
          oddsRatioConfidenceInterval: null,
          inferenceAvailable: false
        }
      : {
          intercept: beta0,
          slope: beta1,
          equation: formatLinearEquation(beta0, beta1, 'logit(p)', 'x'),
          parameters: { Intercept: beta0, Slope: beta1, OddsRatioPerUnitX: Math.exp(beta1) },
          primaryParameter: { label: 'Odds ratio per unit X', value: Math.exp(beta1) },
          oddsRatioConfidenceInterval: coefficientStats[1] ? { low: Math.exp(coefficientStats[1].ciLow), high: Math.exp(coefficientStats[1].ciHigh) } : null,
          inferenceAvailable: true
        };
    const diagnosticMetrics = {
      sampleSize:n,
      predictors:1,
      sse,
      rmse,
      mae,
      logLikelihood:ll,
      deviance:-2*ll,
      nullDeviance:-2*nullLl,
      r2:pseudoR2,
      // McFadden's pseudo-R² is not the proportion of variance explained by a
      // linear fit; label it for what it is wherever it is displayed.
      r2Kind:'mcfadden',
      adjR2:NaN,
      logLoss:-ll/n,
      iterations:iteration+1,
      converged,
      inferenceAvailable:!!inferenceAvailable,
      ...Shared.stats.informationCriteria({family:'bernoulli',sampleSize:n,meanParameterCount:2,
        nuisanceParameterCount:0,logLikelihood:inferenceAvailable?ll:NaN,aiccSupported:false})
    };
    const publicMetrics = diagnosticOnly
      ? {
          ...diagnosticMetrics,
          logLikelihood:NaN,
          deviance:NaN,
          nullDeviance:NaN,
          r2:NaN,
          adjR2:NaN,
          aic:NaN,aicc:NaN,
          bic:NaN
        }
      : diagnosticMetrics;
    return {
      available: !!inferenceAvailable,
      diagnosticOnly,
      coefficients: publicCoefficients,
      diagnosticCoefficients: diagnosticOnly ? coefficients.slice() : null,
      diagnosticMetrics: diagnosticOnly ? diagnosticMetrics : null,
      metrics:publicMetrics,
      residuals:summarizeResiduals(residuals), predictions, predict,
      diagnostics:{
        inferenceAvailable: !!inferenceAvailable,
        inferenceReason: inferenceAvailable ? null : 'Ordinary logistic maximum-likelihood inference is unavailable because the fit did not converge or separation was detected.'
      },
      coefficientStats,
      coefficientCovariance: inferenceAvailable ? covariance : null,
      intervals:intervalSamples.length?{alpha,zCritical,samples:intervalSamples,summary:null,kind:'mean-probability-confidence'}:null,
      summary,
      warnings
    };
  };

  const computeExponentialModel = ({ points, alpha, domain }) => {
    const filtered = points.filter(pt => responseInDomain('exponential',pt));
    const warnings = [];
    if(filtered.length < points.length){
      warnings.push('Exponential regression discards non-positive Y values for log transform.');
    }
    if(filtered.length < 2){
      return null;
    }
    const xVals = filtered.map(pt => pt.x);
    const logY = filtered.map(pt => Math.log(pt.y));
    const filteredY = filtered.map(pt => pt.y);
    const domainEffective = {
      minX: Number.isFinite(domain?.minX) ? domain.minX : Math.min(...xVals),
      maxX: Number.isFinite(domain?.maxX) ? domain.maxX : Math.max(...xVals)
    };
    const design = filtered.map(pt => [1, pt.x]);
    const solved = solveLeastSquares(design, logY.map(val => [val]));
    if(!solved.coefficients||solved.rank!==2){
      return null;
    }
    const [logA, b] = solved.coefficients;
    const predictionsLog = filtered.map(pt => logA + b * pt.x);
    const predictions = predictionsLog.map(val => Math.exp(val));
    const residualsOriginal = predictions.map((pred, idx) => filtered[idx].y - pred);
    const residualsLog = predictionsLog.map((pred, idx) => logY[idx] - pred);
    const meanY = jStatLib.mean(filteredY);
    const sst = filteredY.reduce((sum, val) => sum + Math.pow(val - meanY, 2), 0);
    const sse = residualsOriginal.reduce((sum,val)=>sum+val*val,0);
    const r2 = sst === 0 ? 1 : 1 - (sse / sst);
    const coefficientStatsLog = buildCoefficientStats({
      coefficients: solved.coefficients,
      xtxInv: solved.xtxInv,
      residuals: residualsLog,
      alpha,
      termLabels: ['ln(a)','b'],
      degreesOfFreedom: filtered.length - solved.coefficients.length
    });
    const coefficientCovarianceLog = buildCoefficientCovariance({
      xtxInv: solved.xtxInv,
      residuals: residualsLog,
      coefficientCount: solved.coefficients.length
    });
    const intervalInfo = buildIntervalSamples({
      xtxInv: solved.xtxInv,
      coefficients: solved.coefficients,
      residuals: residualsLog,
      domain: domainEffective,
      alpha,
      transform: {
        toOutput: ({ mean }) => Math.exp(mean),
        intervalToOutput: ({ mean, ciLow, ciHigh, piLow, piHigh }) => ({
          mean: Math.exp(mean),
          ciLow: Number.isFinite(ciLow) ? Math.exp(ciLow) : NaN,
          ciHigh: Number.isFinite(ciHigh) ? Math.exp(ciHigh) : NaN,
          piLow: Number.isFinite(piLow) ? Math.exp(piLow) : NaN,
          piHigh: Number.isFinite(piHigh) ? Math.exp(piHigh) : NaN
        })
      }
    });
    const a = Math.exp(logA);
    const predictExp = (x) => Math.exp(logA + b * x);
    return {
      coefficients: [a, b],
      predictionBasis:{kind:"log-response",logIntercept:logA,slope:b,logX:false},
      domain: domainEffective,
      metrics: {
        sampleSize: filtered.length,
        parameterCount:2,predictors: 1,
        ...Shared.stats.gaussianRegressionCriteria({family:'lognormal-regression',sampleSize:filtered.length,
          meanParameterCount:2,sse:residualsLog.reduce((sum,value)=>sum+value*value,0),
          logJacobian:-logY.reduce((sum,value)=>sum+value,0)}),
        ...gaussianModelTest(Shared.numericMoments.collect(logY).M2,
          residualsLog.reduce((sum,value)=>sum+value*value,0),1,filtered.length-2,'log Y'),
        sse,
        sst,
        r2,
        adjR2: filtered.length > 2 ? 1 - (1 - r2) * ((filtered.length - 1) / (filtered.length - 2)) : r2,
        rmse: Math.sqrt(sse / filtered.length),
        mae: residualsOriginal.reduce((sum,val)=>sum+Math.abs(val),0)/filtered.length
      },
      residuals: summarizeResiduals(residualsOriginal),
      predictions,
      predict: predictExp,

      coefficientStats: coefficientStatsLog,
      coefficientCovariance: coefficientCovarianceLog,
      intervals: intervalInfo.summary ? {
        alpha,
        tCritical: intervalInfo.tCritical,
        degreesOfFreedom: intervalInfo.degreesOfFreedom,
        samples: intervalInfo.samples,
        summary: intervalInfo.summary
      } : null,
      summary: {
        intercept: logA,
        slope: b,
        equation: `y = ${formatEquationNumber(a)} exp(${formatEquationNumber(b)}x)`,
        parameters: {
          Amplitude: a,
          Rate: b
        },
        primaryParameter: {
          label: 'Rate',
          value: b
        }
      },
      warnings
    };
  };

  const computePowerModel = ({ points, alpha, domain }) => {
    const filtered = points.filter(pt => responseInDomain('power',pt));
    const warnings = [];
    if(filtered.length < points.length){
      warnings.push('Power regression discards non-positive X or Y values for log transform.');
    }
    if(filtered.length < 2){
      return null;
    }
    const filteredX = filtered.map(pt => pt.x);
    const filteredY = filtered.map(pt => pt.y);
    const positiveMin = filteredX.reduce((acc, val) => (val > 0 && (acc === null || val < acc)) ? val : acc, null);
    let minDomainX = Number.isFinite(domain?.minX) ? Math.max(domain.minX, positiveMin || 0) : (positiveMin || Math.min(...filteredX));
    if(!Number.isFinite(minDomainX) || minDomainX <= 0){
      minDomainX = positiveMin || Math.min(...filteredX);
    }
    const maxDomainX = Number.isFinite(domain?.maxX) ? Math.max(domain.maxX, Math.max(...filteredX)) : Math.max(...filteredX);
    const domainEffective = { minX: minDomainX, maxX: maxDomainX };

    const logY = filteredY.map(val => Math.log(val));
    const design = filtered.map(pt => [1, Math.log(pt.x)]);
    const solved = solveLeastSquares(design, logY.map(val => [val]));
    if(!solved.coefficients||solved.rank!==2){
      return null;
    }
    const [logA, b] = solved.coefficients;
    const predictionsLog = filtered.map(pt => logA + b * Math.log(pt.x));
    const predictions = predictionsLog.map(val => Math.exp(val));
    const residualsOriginal = predictions.map((pred, idx) => filtered[idx].y - pred);
    const residualsLog = predictionsLog.map((pred, idx) => logY[idx] - pred);
    const meanY = jStatLib.mean(filteredY);
    const sst = filteredY.reduce((sum, val) => sum + Math.pow(val - meanY, 2), 0);
    const sse = residualsOriginal.reduce((sum,val)=>sum+val*val,0);
    const r2 = sst === 0 ? 1 : 1 - (sse / sst);
    const coefficientStatsLog = buildCoefficientStats({
      coefficients: solved.coefficients,
      xtxInv: solved.xtxInv,
      residuals: residualsLog,
      alpha,
      termLabels: ['ln(a)','b'],
      degreesOfFreedom: filtered.length - solved.coefficients.length
    });
    const coefficientCovarianceLog = buildCoefficientCovariance({
      xtxInv: solved.xtxInv,
      residuals: residualsLog,
      coefficientCount: solved.coefficients.length
    });
    const intervalInfo = buildIntervalSamples({
      xtxInv: solved.xtxInv,
      coefficients: solved.coefficients,
      residuals: residualsLog,
      domain: domainEffective,
      alpha,
      basisBuilder: (x) => [1, Math.log(x)],
      transform: {
        toOutput: ({ mean }) => Math.exp(mean),
        intervalToOutput: ({ mean, ciLow, ciHigh, piLow, piHigh }) => ({
          mean: Math.exp(mean),
          ciLow: Number.isFinite(ciLow) ? Math.exp(ciLow) : NaN,
          ciHigh: Number.isFinite(ciHigh) ? Math.exp(ciHigh) : NaN,
          piLow: Number.isFinite(piLow) ? Math.exp(piLow) : NaN,
          piHigh: Number.isFinite(piHigh) ? Math.exp(piHigh) : NaN
        })
      }
    });
    const a = Math.exp(logA);
    const predictPower = (x) => (x > 0 ? Math.exp(logA+b*Math.log(x)) : NaN);
    return {
      coefficients: [a, b],
      predictionBasis:{kind:"log-response",logIntercept:logA,slope:b,logX:true},
      domain: domainEffective,
      metrics: {
        sampleSize: filtered.length,
        parameterCount:2,predictors: 1,
        ...Shared.stats.gaussianRegressionCriteria({family:'lognormal-regression',sampleSize:filtered.length,
          meanParameterCount:2,sse:residualsLog.reduce((sum,value)=>sum+value*value,0),
          logJacobian:-logY.reduce((sum,value)=>sum+value,0)}),
        ...gaussianModelTest(Shared.numericMoments.collect(logY).M2,
          residualsLog.reduce((sum,value)=>sum+value*value,0),1,filtered.length-2,'log Y'),
        sse,
        sst,
        r2,
        adjR2: filtered.length > 2 ? 1 - (1 - r2) * ((filtered.length - 1) / (filtered.length - 2)) : r2,
        rmse: Math.sqrt(sse / filtered.length),
        mae: residualsOriginal.reduce((sum,val)=>sum+Math.abs(val),0)/filtered.length
      },
      residuals: summarizeResiduals(residualsOriginal),
      predictions,
      predict: predictPower,

      coefficientStats: coefficientStatsLog,
      coefficientCovariance: coefficientCovarianceLog,
      intervals: intervalInfo.summary ? {
        alpha,
        tCritical: intervalInfo.tCritical,
        degreesOfFreedom: intervalInfo.degreesOfFreedom,
        samples: intervalInfo.samples,
        summary: intervalInfo.summary
      } : null,
      summary: {
        intercept: logA,
        slope: b,
        equation: `y = ${formatEquationNumber(a)} exp[${formatEquationNumber(b)} ln(x)]`,
        parameters: {
          Scale: a,
          Exponent: b
        },
        primaryParameter: {
          label: 'Exponent',
          value: b
        }
      },
      warnings
    };
  };

  const fitAutoregressiveSeries = (values, order, holdBack = order) => {
    const p = Math.max(0, Math.round(Number(order) || 0));
    const start=Math.max(p,holdBack);
    if(!Array.isArray(values) || !Number.isSafeInteger(start) || values.length-start<=p+1){
      return null;
    }
    const design = [];
    const target = [];
    for(let time = start; time < values.length; time += 1){
      const row = [1];
      for(let lag = 1; lag <= p; lag += 1){
        row.push(values[time - lag]);
      }
      design.push(row);
      target.push([values[time]]);
    }
    const solved = solveLeastSquares(design, target);
    if(!solved.coefficients || solved.rank!==p+1){
      return null;
    }
    const coefficients = solved.coefficients;
    const residuals = [];
    const predictions = [];
    for(let time = start; time < values.length; time += 1){
      let prediction = coefficients[0];
      for(let lag = 1; lag <= p; lag += 1){
        prediction += coefficients[lag] * values[time - lag];
      }
      predictions[time] = prediction;
      residuals.push(values[time] - prediction);
    }
    return { p, coefficients, residuals, predictions, solved };
  };

  const reconstructIntegratedValue = (highestDifference, levelHistory, differencingOrder) => {
    const d = Math.max(0, Math.round(Number(differencingOrder) || 0));
    if(d === 0){
      return highestDifference;
    }
    const length = Array.isArray(levelHistory) ? levelHistory.length : 0;
    if(length < d){
      return NaN;
    }
    let value = highestDifference;
    for(let lag = 1; lag <= d; lag += 1){
      const previousLevel = Number(levelHistory[length - lag]);
      if(!Number.isFinite(previousLevel)){
        return NaN;
      }
      const sign = lag % 2 === 1 ? 1 : -1;
      value += sign * binomialCoefficient(d, lag) * previousLevel;
    }
    return value;
  };

  const autoSelectArimaOrder = (series, options = {}) => {
    const maxP=Number.isSafeInteger(options.maxP)?Math.max(0,Math.min(options.maxP,5)):2;
    const maxD=Number.isSafeInteger(options.maxD)?Math.max(0,Math.min(options.maxD,2)):2;
    const criterion=options.criterion==='aic'?'aic':'bic';
    const holdBack=maxP+maxD;
    if(series.length-holdBack<3) return null;
    let best=null;
    // Condition on the SAME initial original observations for every (p,d).
    // Differencing at each retained time is a translation of Y_t given its
    // history (unit Jacobian); this is a conditional, not exact ARIMA likelihood.
    for(let d=0;d<=maxD;d++){
      const values=differenceSeries(series,d).series;
      for(let p=0;p<=maxP;p++){
        const fit=fitAutoregressiveSeries(values,p,holdBack-d);
        if(!fit) continue;
        const sse=fit.residuals.reduce((sum,value)=>sum+value*value,0);
        const info=Shared.stats.gaussianRegressionCriteria({family:'conditional-gaussian-ar',sse,
          sampleSize:fit.residuals.length,meanParameterCount:fit.coefficients.length});
        const score=info[criterion];
        if(Number.isFinite(score)&&(!best||score<best.score)) best={p,d,holdBack,score,criterion};
      }
    }
    return best;
  };

  const computeArimaModel = ({ timeAxis, alpha, domain, forecast }) => {
    const { points: sorted, step: spacing } = timeAxis;
    if(sorted.length < 4){
      return null;
    }
    const warnings = [];
    const yVals = sorted.map(pt => pt.y);
    const xVals = sorted.map(pt => pt.x);
    const forecastOptions = forecast || {};
    const horizon = clampPositiveInt(forecastOptions.horizon, { min: 1, max: 120, fallback: Math.max(1, Math.round(sorted.length * 0.25)) });
    const autoTune = !!forecastOptions.autoTune;
    const selection = autoTune ? autoSelectArimaOrder(yVals, forecastOptions) : null;
    if(autoTune){
      if(selection){
        warnings.push('Auto-selected conditional AR order (p) = '+selection.p+', differencing (d) = '+selection.d+' using '+selection.criterion.toUpperCase()+' on identical original time points (holdback = '+selection.holdBack+').');
      }else{
        warnings.push('Automatic autoregressive order search retained manual order.');
      }
    }
    const pRaw = Number.isInteger(forecastOptions.p) ? forecastOptions.p : 1;
    const dRaw = Number.isInteger(forecastOptions.d) ? forecastOptions.d : 0;
    const p = selection ? selection.p : Math.max(0, Math.min(pRaw, forecastOptions.maxP || 5));
    const d = selection ? selection.d : Math.max(0, Math.min(dRaw, forecastOptions.maxD || 2));
    const diffSeries = differenceSeries(yVals, d).series;
    const holdBack=selection?.holdBack??(p+d);
    const start=holdBack-d;
    const autoregression = fitAutoregressiveSeries(diffSeries,p,start);
    if(!autoregression){
      return null;
    }
    const coefficients = autoregression.coefficients;
    const intercept = coefficients[0];
    const phi = coefficients.slice(1);
    const fitted = [];
    const residuals = [];
    const actualForResiduals = [];
    const inSampleResidualRows=[];
    for(let time = start; time < diffSeries.length; time += 1){
      const actualIndex = time + d;
      const predictedDifference = autoregression.predictions[time];
      const predictedActual = reconstructIntegratedValue(predictedDifference, yVals.slice(0, actualIndex), d);
      if(!Number.isFinite(predictedActual) || !Number.isFinite(yVals[actualIndex])){
        continue;
      }
      fitted[actualIndex] = predictedActual;
      residuals.push(diffSeries[time]-predictedDifference);
      actualForResiduals.push(yVals[actualIndex]);
      inSampleResidualRows.push({x:xVals[actualIndex],observed:yVals[actualIndex],fitted:predictedActual,residual:diffSeries[time]-predictedDifference});
    }
    const nEff = residuals.length;
    if(!nEff){
      return null;
    }
    const sse = residuals.reduce((sum,val)=>sum+val*val,0);
    const sigmaSq = sse / nEff;
    const sigma = Math.sqrt(Math.max(sigmaSq, 0));
    const rmse = Math.sqrt(sse / nEff);
    const mae = residuals.reduce((sum,val)=>sum+Math.abs(val),0)/nEff;
    const fittedForErrors = residuals.map((residual, index) => actualForResiduals[index] - residual);
    const mape = computeMeanAbsolutePercentageError(actualForResiduals, fittedForErrors);
    const smape = computeSymmetricMAPE(actualForResiduals, fittedForErrors);
    const estimatedParameterCount = coefficients.length + 1;
    const info=Shared.stats.gaussianRegressionCriteria({family:'conditional-gaussian-ar',sse,
      sampleSize:nEff,meanParameterCount:coefficients.length});
    const {aic,bic}=info;
    info.likelihood.holdBack=holdBack;
    info.likelihood.firstObservation=holdBack;
    const lastX = xVals[xVals.length - 1];
    const levelHistory = yVals.slice();
    const diffHistory = diffSeries.slice();
    const forecastPoints = [];
    const forecastVariances = computeForecastVariance(phi, d, horizon, sigmaSq);
    const zCritical = (jStatLib?.normal && typeof jStatLib.normal.inv === 'function')
      ? jStatLib.normal.inv(1 - alpha/2, 0, 1)
      : 1.96;
    const intervalSamples = [];
    sorted.forEach((pt, idx) => {
      const predicted = Number.isFinite(fitted[idx]) ? fitted[idx] : pt.y;
      const ciLow = Number.isFinite(fitted[idx]) ? predicted - zCritical * sigma : NaN;
      const ciHigh = Number.isFinite(fitted[idx]) ? predicted + zCritical * sigma : NaN;
      intervalSamples.push({ x: pt.x, y: predicted, ciLow, ciHigh, piLow: ciLow, piHigh: ciHigh });
    });
    for(let h = 1; h <= horizon; h += 1){
      let predictedDifference = intercept;
      for(let lag = 1; lag <= p; lag += 1){
        predictedDifference += (phi[lag - 1] || 0) * (diffHistory[diffHistory.length - lag] ?? 0);
      }
      diffHistory.push(predictedDifference);
      const predictedActual = reconstructIntegratedValue(predictedDifference, levelHistory, d);
      if(!Number.isFinite(predictedActual)){
        return null;
      }
      levelHistory.push(predictedActual);
      const x = lastX + spacing * h;
      if(!Number.isFinite(x) || !(x > (forecastPoints.at(-1)?.x ?? lastX))) return null;
      const variance = forecastVariances[h - 1] ?? sigmaSq;
      const stdErr = Math.sqrt(Math.max(variance, 0));
      const ciLow = predictedActual - zCritical * stdErr;
      const ciHigh = predictedActual + zCritical * stdErr;
      forecastPoints.push({ x, y: predictedActual, lower: ciLow, upper: ciHigh, stdErr });
      intervalSamples.push({ x, y: predictedActual, ciLow, ciHigh, piLow: ciLow, piHigh: ciHigh });
    }
    const residualSummary = summarizeResiduals(residuals);
    const fittedMean = actualForResiduals.reduce((sum, value) => sum + value, 0) / nEff;
    const sst = actualForResiduals.reduce((sum, value) => sum + Math.pow(value - fittedMean, 2), 0);
    const r2 = sst === 0 ? 1 : 1 - (sse / sst);
    const adjR2 = nEff > estimatedParameterCount
      ? 1 - (1 - r2) * ((nEff - 1) / Math.max(nEff - estimatedParameterCount, 1))
      : r2;
    const summaryParameters = {
      Intercept: intercept,
      Horizon: horizon,
      'AR order (p)': p,
      'Differencing (d)': d
    };
    phi.forEach((value, idx) => {
      summaryParameters[`AR${idx + 1}`] = value;
    });
    const primaryParameter = phi.length ? { label: 'AR1', value: phi[0] } : { label: 'Intercept', value: intercept };
    const modelDomain = {
      minX: domain?.minX ?? Math.min(...xVals),
      maxX: Math.max(domain?.maxX ?? Math.max(...xVals), forecastPoints[forecastPoints.length - 1]?.x ?? Math.max(...xVals))
    };
    const intervals = intervalSamples.length ? {
      alpha,
      zCritical,
      degreesOfFreedom: nEff,
      summary: {
        ciMin: intervalSamples.reduce((acc, sample) => Number.isFinite(sample.ciLow) ? Math.min(acc, sample.ciLow) : acc, Infinity),
        ciMax: intervalSamples.reduce((acc, sample) => Number.isFinite(sample.ciHigh) ? Math.max(acc, sample.ciHigh) : acc, -Infinity),
        piMin: intervalSamples.reduce((acc, sample) => Number.isFinite(sample.piLow) ? Math.min(acc, sample.piLow) : acc, Infinity),
        piMax: intervalSamples.reduce((acc, sample) => Number.isFinite(sample.piHigh) ? Math.max(acc, sample.piHigh) : acc, -Infinity)
      },
      samples: intervalSamples
    } : null;
    if(intervals?.summary){
      Object.keys(intervals.summary).forEach(key => {
        if(!Number.isFinite(intervals.summary[key])){
          intervals.summary[key] = NaN;
        }
      });
    }
    const predict = (x) => {
      const direct = intervalSamples.find(sample => sample.x === x);
      return direct ? direct.y : linearInterpolateSamples(intervalSamples, x);
    };
    console.debug('Debug:', debugNs, 'ARIMA model summary', { p, d, horizon, rmse, mae, mape, smape, aic, bic, residualCount: nEff });
    return {
      coefficients,
      mode: 'arima',
      inSampleResidualRows,
      metrics: {
        sampleSize: sorted.length,
        predictors: p,
        sse,
        sst,
        r2,
        adjR2,
        rmse,
        mae,
        mape,
        smape,
        ...info,
        selectionCriterion:selection?.criterion||"manual",selectionScore:selection?.score??NaN,
        horizon
      },
      residuals: residualSummary,

      domain: modelDomain,
      intervals,
      predict,
      forecast: {
        horizon,
        step: spacing,
        points: forecastPoints,
        seasonLength: null,
        parameters: { p, d }
      },
      summary: {
        intercept,
        slope: phi[0] ?? intercept,
        equation: `Conditional AR(${p}) fitted after ${d} difference${d === 1 ? '' : 's'}`,
        parameters: summaryParameters,
        primaryParameter
      },
      warnings
    };
  };

  const clampUnitInterval = (value, fallback = 0.2) => {
    const numeric = Number(value);
    if(!Number.isFinite(numeric)){
      return fallback;
    }
    const bounded = Math.max(0.001, Math.min(0.999, numeric));
    return bounded;
  };

  const buildInitialSeasonalComponents = (values, seasonLength) => {
    const seasons = Math.max(1, Math.floor(values.length / seasonLength));
    if(seasons < 2){
      const avg = jStatLib.mean(values);
      const seasonals = Array.from({ length: seasonLength }, (_, idx) => {
        const value = values[idx];
        return Number.isFinite(value) ? value - avg : 0;
      });
      return {
        level: avg,
        trend: 0,
        seasonals
      };
    }
    const seasonAverages = [];
    for(let s = 0; s < seasons; s++){
      const start = s * seasonLength;
      const slice = values.slice(start, start + seasonLength);
      if(slice.length < seasonLength){
        continue;
      }
      const mean = slice.reduce((sum,val)=>sum+val,0)/seasonLength;
      seasonAverages.push(mean);
    }
    const seasonals = new Array(seasonLength).fill(0);
    for(let i = 0; i < seasonLength; i++){
      let sum = 0;
      let count = 0;
      for(let s = 0; s < seasons; s++){
        const idx = s * seasonLength + i;
        if(idx >= values.length){
          continue;
        }
        const value = values[idx];
        if(!Number.isFinite(value)){
          continue;
        }
        sum += value - (seasonAverages[s] ?? 0);
        count++;
      }
      seasonals[i] = count ? sum / count : 0;
    }
    const level = seasonAverages[0] ?? values[0];
    const trend = seasonAverages.length > 1
      ? (seasonAverages[1] - seasonAverages[0]) / seasonLength
      : ((values[seasonLength] ?? values[values.length - 1]) - (values[0] ?? 0)) / Math.max(seasonLength, 1);
    return { level, trend, seasonals };
  };

  const runHoltWinters = ({ values, seasonLength, levelAlpha, trendBeta, seasonalGamma }) => {
    const sanitizedSeason = Math.max(2, Math.round(seasonLength));
    const init = buildInitialSeasonalComponents(values, sanitizedSeason);
    let level = Number.isFinite(init.level) ? init.level : values[0] || 0;
    let trend = Number.isFinite(init.trend) ? init.trend : 0;
    const seasonal = Array.isArray(init.seasonals) ? init.seasonals.slice() : new Array(sanitizedSeason).fill(0);
    const fitted = [];
    const residuals = [];
    const alphaClamped = clampUnitInterval(levelAlpha);
    const betaClamped = clampUnitInterval(trendBeta);
    const gammaClamped = clampUnitInterval(seasonalGamma);
    for(let t = 0; t < values.length; t++){
      const seasonIndex = t % sanitizedSeason;
      const seasonFactor = seasonal[seasonIndex] ?? 0;
      const fittedValue = level + trend + seasonFactor;
      fitted[t] = fittedValue;
      const actual = values[t];
      const resid = Number.isFinite(actual) ? actual - fittedValue : 0;
      residuals[t] = resid;
      const prevLevel = level;
      level = alphaClamped * (actual - seasonFactor) + (1 - alphaClamped) * (level + trend);
      trend = betaClamped * (level - prevLevel) + (1 - betaClamped) * trend;
      seasonal[seasonIndex] = gammaClamped * (actual - level) + (1 - gammaClamped) * seasonFactor;
    }
    return { fitted, residuals, level, trend, seasonals: seasonal, initial: init };
  };

  const autoTuneHoltWinters = (values, seasonLength, options = {}) => {
    const candidates = options.gridValues && Array.isArray(options.gridValues) && options.gridValues.length
      ? options.gridValues
      : [0.2, 0.4, 0.6, 0.8];
    let best = null;
    candidates.forEach(alphaCandidate => {
      candidates.forEach(betaCandidate => {
        candidates.forEach(gammaCandidate => {
          const result = runHoltWinters({
            values,
            seasonLength,
            levelAlpha: alphaCandidate,
            trendBeta: betaCandidate,
            seasonalGamma: gammaCandidate
          });
          const residuals = result.residuals.slice(seasonLength);
          if(!residuals.length){
            return;
          }
          const sse = residuals.reduce((sum, value) => sum + value * value, 0);
          const rmse = Math.sqrt(sse / residuals.length);
          if(!Number.isFinite(sse)){
            return;
          }
          console.debug('Debug:', debugNs, 'autoTuneHoltWinters candidate', {
            alpha: alphaCandidate,
            beta: betaCandidate,
            gamma: gammaCandidate,
            sse,
            rmse
          });
          if(!best || sse < best.score){
            best = {
              alpha: alphaCandidate,
              beta: betaCandidate,
              gamma: gammaCandidate,
              score: sse,
              rmse,
              criterion: 'one-step-sse'
            };
          }
        });
      });
    });
    return best;
  };

  const computeHoltWintersModel = ({ timeAxis, alpha, domain, forecast }) => {
    const { points: sorted, step: spacing } = timeAxis;
    if(sorted.length < 4){
      return null;
    }
    const warnings = [];
    const yVals = sorted.map(pt => pt.y);
    const xVals = sorted.map(pt => pt.x);
    const meanY = jStatLib.mean(yVals);
    const sst = yVals.reduce((sum, val) => sum + Math.pow(val - meanY, 2), 0);
    const forecastOptions = forecast || {};
    const seasonLength = forecastOptions.seasonLength;
    const horizon = clampPositiveInt(forecastOptions.horizon, { min: 1, max: 120, fallback: Math.max(1, Math.round(sorted.length * 0.25)) });
    const autoTune = !!forecastOptions.autoTune;
    const tuned = autoTune ? autoTuneHoltWinters(yVals, seasonLength, forecastOptions) : null;
    if(autoTune){
      if(tuned){
        warnings.push(`Auto-selected Holt-Winters α=${tuned.alpha.toFixed(2)}, β=${tuned.beta.toFixed(2)}, γ=${tuned.gamma.toFixed(2)} by minimizing in-sample one-step-ahead SSE after seasonal initialization.`);
      }else{
        warnings.push('Automatic Holt-Winters tuning retained manual parameters.');
      }
    }
    const levelAlpha = clampUnitInterval(tuned?.alpha ?? forecastOptions.level ?? 0.2);
    const trendBeta = clampUnitInterval(tuned?.beta ?? forecastOptions.trend ?? 0.1);
    const seasonalGamma = clampUnitInterval(tuned?.gamma ?? forecastOptions.seasonal ?? 0.1);
    const execution = runHoltWinters({
      values: yVals,
      seasonLength,
      levelAlpha,
      trendBeta,
      seasonalGamma
    });
    const residuals = execution.residuals.slice(seasonLength);
    const fitted = execution.fitted;
    if(!residuals.length){
      return null;
    }
    const residualSummary = summarizeResiduals(residuals);
    const sse = residuals.reduce((sum,val)=>sum+val*val,0);
    const rmse = Math.sqrt(sse / residuals.length);
    const mae = residuals.reduce((sum,val)=>sum+Math.abs(val),0)/residuals.length;
    const actualForErrors = yVals.slice(seasonLength);
    const predictedForErrors = fitted.slice(seasonLength);
    const mape = computeMeanAbsolutePercentageError(actualForErrors, predictedForErrors);
    const smape = computeSymmetricMAPE(actualForErrors, predictedForErrors);
    const sigmaSq = sse / Math.max(residuals.length, 1);
    const sigma = Math.sqrt(Math.max(sigmaSq, 0));
    const r2 = sst === 0 ? 1 : 1 - (sse / sst);
    const adjR2 = NaN;
    const zCritical = (jStatLib?.normal && typeof jStatLib.normal.inv === 'function')
      ? jStatLib.normal.inv(1 - alpha/2, 0, 1)
      : 1.96;
    const lastX = xVals[xVals.length - 1];
    const forecastPoints = [];
    const intervalSamples = [];
    sorted.forEach((pt, idx) => {
      const predicted = fitted[idx];
      const ciLow = predicted - zCritical * sigma;
      const ciHigh = predicted + zCritical * sigma;
      intervalSamples.push({ x: pt.x, y: predicted, ciLow, ciHigh, piLow: ciLow, piHigh: ciHigh });
    });
    for(let h = 1; h <= horizon; h++){
      const seasonIndex = (yVals.length + h - 1) % seasonLength;
      const seasonal = execution.seasonals[seasonIndex] ?? 0;
      const forecastValue = execution.level + h * execution.trend + seasonal;
      const inflation = Math.sqrt(1 + (h / seasonLength));
      const stdErr = sigma * inflation;
      const ciLow = forecastValue - zCritical * stdErr;
      const ciHigh = forecastValue + zCritical * stdErr;
      const x = lastX + spacing * h;
      if(!Number.isFinite(x) || !(x > (forecastPoints.at(-1)?.x ?? lastX))) return null;
      forecastPoints.push({ x, y: forecastValue, lower: ciLow, upper: ciHigh, stdErr, seasonal });
      intervalSamples.push({ x, y: forecastValue, ciLow, ciHigh, piLow: ciLow, piHigh: ciHigh });
    }
    const seasonalsPreview = execution.seasonals.slice(0, Math.min(seasonLength, 6));
    const parameters = {
      Level: execution.level,
      Trend: execution.trend,
      'Season length': seasonLength,
      Horizon: horizon,
      'Level α': levelAlpha,
      'Trend β': trendBeta,
      'Season γ': seasonalGamma
    };
    seasonalsPreview.forEach((value, idx) => {
      parameters[`Seasonal ${idx + 1}`] = value;
    });
    const modelDomain = {
      minX: domain?.minX ?? Math.min(...xVals),
      maxX: Math.max(domain?.maxX ?? Math.max(...xVals), forecastPoints.length ? forecastPoints[forecastPoints.length - 1].x : Math.max(...xVals))
    };
    const intervals = intervalSamples.length ? {
      alpha,
      zCritical,
      degreesOfFreedom: residuals.length,
      summary: {
        ciMin: intervalSamples.reduce((acc, sample) => Number.isFinite(sample.ciLow) ? Math.min(acc, sample.ciLow) : acc, Infinity),
        ciMax: intervalSamples.reduce((acc, sample) => Number.isFinite(sample.ciHigh) ? Math.max(acc, sample.ciHigh) : acc, -Infinity),
        piMin: intervalSamples.reduce((acc, sample) => Number.isFinite(sample.piLow) ? Math.min(acc, sample.piLow) : acc, Infinity),
        piMax: intervalSamples.reduce((acc, sample) => Number.isFinite(sample.piHigh) ? Math.max(acc, sample.piHigh) : acc, -Infinity)
      },
      samples: intervalSamples
    } : null;
    if(intervals && intervals.summary){
      if(!Number.isFinite(intervals.summary.ciMin)) intervals.summary.ciMin = NaN;
      if(!Number.isFinite(intervals.summary.ciMax)) intervals.summary.ciMax = NaN;
      if(!Number.isFinite(intervals.summary.piMin)) intervals.summary.piMin = NaN;
      if(!Number.isFinite(intervals.summary.piMax)) intervals.summary.piMax = NaN;
    }
    const predict = (x) => {
      if(!intervalSamples.length){
        return NaN;
      }
      const direct = intervalSamples.find(sample => sample.x === x);
      if(direct){
        return direct.y;
      }
      return linearInterpolateSamples(intervalSamples, x);
    };
    console.debug('Debug:', debugNs, 'Holt-Winters summary', {
      horizon,
      seasonLength,
      rmse,
      mae,
      mape,
      smape,
      tuningCriterion: tuned?.criterion || 'manual',
      tuningScore: tuned?.score ?? null
    });
    return {
      mode: 'holtWinters',
      inSampleResidualRows:sorted.slice(seasonLength).map((point,i)=>({x:point.x,observed:point.y,fitted:fitted[i+seasonLength],residual:residuals[i]})),
      coefficients: [],
      metrics: {
        sampleSize: sorted.length,
        predictors: seasonLength,
        sse,
        sst,
        r2,
        adjR2,
        rmse,
        mae,
        mape,
        smape,
        aic: NaN,
        bic: NaN,
        selectionCriterion: tuned?.criterion || 'manual',
        selectionScore: Number.isFinite(tuned?.score) ? tuned.score : NaN,
        tuningRmse: Number.isFinite(tuned?.rmse) ? tuned.rmse : NaN,
        horizon
      },
      residuals: residualSummary,

      domain: modelDomain,
      intervals,
      predict,
      forecast: {
        horizon,
        step: spacing,
        points: forecastPoints,
        seasonLength,
        parameters: { levelAlpha, trendBeta, seasonalGamma }
      },
      summary: {
        intercept: execution.level,
        slope: execution.trend,
        equation: 'Additive Holt-Winters point forecast',
        parameters,
        primaryParameter: {
          label: 'Trend',
          value: execution.trend
        }
      },
      warnings
    };
  };

  const computeSplineModel = ({ points, domain }) => {
    const warnings = [];
    const sorted = points.slice().sort((a,b)=>a.x-b.x);
    const unique = [];
    sorted.forEach(pt => {
      if(!unique.length || unique[unique.length-1].x !== pt.x){
        unique.push({ x: pt.x, y: pt.y });
      }
    });
    if(unique.length < 3){
      warnings.push('Spline regression requires at least three distinct X values.');
      return null;
    }
    const n = unique.length - 1;
    const h = [];
    for(let i=0;i<n;i++){
      h[i] = unique[i+1].x - unique[i].x;
      if(h[i] === 0){
        warnings.push('Duplicate X values detected in spline computation.');
        return null;
      }
    }
    const alphaVec = new Array(n).fill(0);
    for(let i=1;i<n;i++){
      alphaVec[i] = (3/h[i]) * (unique[i+1].y - unique[i].y) - (3/h[i-1]) * (unique[i].y - unique[i-1].y);
    }
    const l = new Array(n+1).fill(0);
    const mu = new Array(n+1).fill(0);
    const z = new Array(n+1).fill(0);
    l[0] = 1;
    mu[0] = 0;
    z[0] = 0;
    for(let i=1;i<n;i++){
      l[i] = 2*(unique[i+1].x - unique[i-1].x) - h[i-1]*mu[i-1];
      if(l[i] === 0){
        warnings.push('Spline system became singular.');
        return null;
      }
      mu[i] = h[i]/l[i];
      z[i] = (alphaVec[i] - h[i-1]*z[i-1])/l[i];
    }
    l[n] = 1;
    z[n] = 0;
    const c = new Array(n+1).fill(0);
    const bCoeff = new Array(n).fill(0);
    const dCoeff = new Array(n).fill(0);
    for(let j=n-1;j>=0;j--){
      c[j] = z[j] - mu[j]*c[j+1];
      bCoeff[j] = (unique[j+1].y - unique[j].y)/h[j] - h[j]*(c[j+1] + 2*c[j])/3;
      dCoeff[j] = (c[j+1] - c[j])/(3*h[j]);
    }
    const predict = (x) => {
      if(x <= unique[0].x){
        const j = 0;
        const diff = x - unique[j].x;
        return unique[j].y + diff * bCoeff[j] + diff*diff * c[j] + diff*diff*diff * dCoeff[j];
      }
      if(x >= unique[n].x){
        const j = n-1;
        const diff = x - unique[j+1].x;
        return unique[j+1].y + diff * bCoeff[j] + diff*diff * c[j+1] + diff*diff*diff * dCoeff[j];
      }
      let idx = 0;
      for(let i=0;i<n;i++){
        if(x >= unique[i].x && x <= unique[i+1].x){
          idx = i;
          break;
        }
      }
      const diff = x - unique[idx].x;
      return unique[idx].y + diff * bCoeff[idx] + diff*diff * c[idx] + diff*diff*diff * dCoeff[idx];
    };
    const predictions = points.map(pt => predict(pt.x));
    const residuals = predictions.map((pred, idx) => points[idx].y - pred);
    const pointY = points.map(pt => pt.y);
    const meanY = jStatLib.mean(pointY);
    const sst = pointY.reduce((sum, val) => sum + Math.pow(val - meanY, 2), 0);
    const sse = residuals.reduce((sum,val)=>sum+val*val,0);
    const r2 = sst === 0 ? 1 : 1 - (sse / sst);
    const parameterMap = { Knots: unique.length };
    if(Number.isFinite(domain?.minX)) parameterMap['Domain min'] = domain.minX;
    if(Number.isFinite(domain?.maxX)) parameterMap['Domain max'] = domain.maxX;
    const summary = {
      intercept: NaN,
      slope: NaN,
      equation: `Natural cubic spline with ${unique.length} knots`,
      parameters: parameterMap,
      primaryParameter: {
        label: 'Knots',
        value: unique.length
      }
    };
    return {
      coefficients: [],
      domain: { minX: unique[0].x, maxX: unique[unique.length-1].x },
      metrics: {
        sampleSize: points.length,
        predictors: unique.length,
        sse,
        sst,
        r2,
        adjR2: NaN,
        rmse: Math.sqrt(sse / points.length),
        mae: residuals.reduce((sum,val)=>sum+Math.abs(val),0)/points.length
      },
      residuals: summarizeResiduals(residuals),
      predictions,
      predict,

      coefficientStats: [],
      intervals: null,
      summary,
      warnings
    };
  };

  const clampPositive = (value, fallback = 1e-6) => {
    const numeric = Number(value);
    if(!Number.isFinite(numeric)){
      return fallback;
    }
    return Math.max(fallback, numeric);
  };

  // A common additive response offset is not a measure of variation.
  // Midrange arithmetic avoids overflow for opposite-signed finite extrema.
  // A constant response still has a finite normalization scale; model
  // admission, not the coordinate transform, decides its estimability.
  const nonlinearResponseCoordinates=points=>{
    let lower=Infinity,upper=-Infinity;
    for(const point of points){
      lower=Math.min(lower,point.y);
      upper=Math.max(upper,point.y);
    }
    const origin=lower/2+upper/2;
    const scale=Math.max(Math.abs(lower-origin),Math.abs(upper-origin))||Math.abs(origin)||1;
    return {origin,scale};
  };
  const nonlinearResponseScale=points=>nonlinearResponseCoordinates(points).scale;

  const RESPONSE_PARAMETERS=new Set(['Bottom','Top','Y0','Plateau','Lower','Upper','Baseline','Amplitude','Bmax','Vmax']);
  const X_PARAMETERS=new Set(['Center','Sigma','X0','Kd','Km','IC50']);
  const nonlinearParameterScales=(points,labels)=>{
    const y=nonlinearResponseScale(points);
    let x=0;
    for(const point of points) if(Number.isFinite(point.x)) x=Math.max(x,Math.abs(point.x));
    x=x||1;
    return labels.map(label=>RESPONSE_PARAMETERS.has(label)?y
      :label==='NS'?y/x:X_PARAMETERS.has(label)?x:label==='K'?1/x:1);
  };

  // Differentiate in conditioned coordinates, including one-sided finite
  // differences where a parameter is on a bound.
  const computeJacobianNumeric = ({ points, params, predictFromParams, bounds }) => {
    const lower=bounds?.lower||[],upper=bounds?.upper||[];
    return points.map(point=>params.map((base,index)=>{
      const h=Math.cbrt(Number.EPSILON)*Math.max(1,Math.abs(base));
      const plus=params.slice(),minus=params.slice();
      plus[index]=Math.min(base+h,upper[index]??Infinity);
      minus[index]=Math.max(base-h,lower[index]??-Infinity);
      const width=plus[index]-minus[index];
      if(!(width>0)) return 0;
      const a=predictFromParams(plus,point.x),b=predictFromParams(minus,point.x);
      return (a-b)/width;
    }));
  };

  const applyParameterBounds = (params, bounds) => {
    const lower = Array.isArray(bounds?.lower) ? bounds.lower : [];
    const upper = Array.isArray(bounds?.upper) ? bounds.upper : [];
    for(let i = 0; i < params.length; i++){
      const lo = Number(lower[i]);
      const hi = Number(upper[i]);
      if(Number.isFinite(lo) && params[i] < lo){
        params[i] = lo;
      }
      if(Number.isFinite(hi) && params[i] > hi){
        params[i] = hi;
      }
    }
    return params;
  };

  const expandFreeParameterMatrix = (freeMatrix, parameterCount, freeIndices) => {
    if(!Array.isArray(freeMatrix) || !Array.isArray(freeIndices)){
      return null;
    }
    const expanded = Array.from({ length: parameterCount }, () => new Array(parameterCount).fill(0));
    for(let row = 0; row < freeIndices.length; row += 1){
      for(let col = 0; col < freeIndices.length; col += 1){
        expanded[freeIndices[row]][freeIndices[col]] = Number(freeMatrix[row]?.[col]);
      }
    }
    return hasFiniteMatrix(expanded) ? expanded : null;
  };

  const scaleMatrix = (matrix, factor) => (
    Array.isArray(matrix)
      ? matrix.map(row => row.map(value => Number.isFinite(value) && Number.isFinite(factor) ? value * factor : NaN))
      : null
  );

  const computeNonlinearInference = ({ points, params, residuals, weights, jacobian, freeIndices, method, converged, bounds, frequencySample }) => {
    const parameterCount = Array.isArray(params) ? params.length : 0;
    const freeCount = Array.isArray(freeIndices) ? freeIndices.length : 0;
    const dof = Array.isArray(residuals) ? (frequencySample?.n ?? residuals.length) - freeCount : NaN;
    const resolvedMethod = typeof method === 'string' ? method.toLowerCase() : 'ols';
    if(!converged){
      return { available: false, reason: 'Optimization did not converge.', parameterIdentification: 'not-assessed', covariance: null, sigmaSq: NaN, dof, rank: 0, conditionNumber: Infinity, method: resolvedMethod };
    }
    if(resolvedMethod!=='ols'){
      return {available:false,reason:resolvedMethod==='huber'?'Conventional coefficient inference and prediction intervals are not validated for Huber M-estimation.':'Conventional fixed-weight inference is not validated for response-dependent weights.',covariance:null,sigmaSq:NaN,dof,rank:0,conditionNumber:NaN,method:resolvedMethod};
    }
    if(!freeCount){
      return { available: false, reason: 'All parameters were fixed; inferential covariance is not defined.', covariance: null, sigmaSq: NaN, dof, rank: 0, conditionNumber: Infinity, method: resolvedMethod };
    }
    if(!(dof > 0) || !Array.isArray(jacobian) || jacobian.length !== residuals.length){
      return { available: false, reason: 'Insufficient residual degrees of freedom for nonlinear inference.', covariance: null, sigmaSq: NaN, dof, rank: 0, conditionNumber: Infinity, method: resolvedMethod };
    }
    const lower = Array.isArray(bounds?.lower) ? bounds.lower : [];
    const upper = Array.isArray(bounds?.upper) ? bounds.upper : [];
    const boundSide = index => {
      const value=params[index];
      const tolerance=Math.max(1e-8,Math.abs(value)*1e-7);
      if(Number.isFinite(lower[index])&&Math.abs(value-lower[index])<=tolerance) return 'lower';
      if(Number.isFinite(upper[index])&&Math.abs(value-upper[index])<=tolerance) return 'upper';
      return null;
    };
    const activeBound=freeIndices.find(index=>boundSide(index)!==null);
    if(activeBound !== undefined){
      return { available: false, reason: `Parameter ${activeBound + 1} is active on a bound; ordinary Wald inference is unavailable.`, parameterIdentification:'boundary-limited', activeBoundIndex:activeBound, activeBoundSide:boundSide(activeBound), covariance: null, sigmaSq: NaN, dof, rank: 0, conditionNumber: Infinity, method: resolvedMethod };
    }

    const weightedDesign = jacobian.map((row, rowIndex) => {
      const weight = frequencySample ? frequencySample.frequencies[rowIndex]
        : resolvedMethod === 'ols' ? 1 : Math.max(Number(weights?.[rowIndex]) || 0, 0);
      const rootWeight = Math.sqrt(weight);
      return freeIndices.map(index => row[index] * rootWeight);
    });
    const information = solveLeastSquares(weightedDesign, weightedDesign.map(() => [0]));
    if(!information.xtxInv || information.rank < freeCount){
      return {
        available: false,
        reason: 'The final nonlinear Jacobian is rank deficient; parameters are not identifiable.',
        parameterIdentification:'rank-deficient',
        covariance: null,
        sigmaSq: NaN,
        dof,
        rank: information.rank || 0,
        conditionNumber: information.conditionNumber,
        method: resolvedMethod
      };
    }

    const residualSse=residuals.reduce((sum,residual,index)=>sum+(frequencySample?.frequencies[index]??1)*residual*residual,0);
    const sigmaSq=(residualSse+(frequencySample?.withinSS??0))/dof;
    if(information.conditionNumber>=1/Math.sqrt(Number.EPSILON)){
      return {available:false,reason:'The scaled nonlinear Jacobian is too ill-conditioned for reliable local covariance.',
        parameterIdentification:'ill-conditioned',covariance:null,sigmaSq,dof,rank:information.rank,
        conditionNumber:information.conditionNumber,method:resolvedMethod};
    }
    const covarianceFree=scaleMatrix(information.xtxInv,sigmaSq);
    const covariance = expandFreeParameterMatrix(covarianceFree, parameterCount, freeIndices);
    if(!covariance || !Number.isFinite(sigmaSq)){
      return {
        available: false,
        reason: 'The final nonlinear covariance could not be computed.',
        parameterIdentification:'locally-identified',
        covariance: null,
        sigmaSq,
        dof,
        rank: information.rank,
        conditionNumber: information.conditionNumber,
        method: resolvedMethod
      };
    }
    return {
      available: true,
      reason: null,
      parameterIdentification:'locally-identified',
      covariance,
      sigmaSq,
      dof,
      rank: information.rank,
      conditionNumber: information.conditionNumber,
      method: resolvedMethod
    };
  };

  // The optimizer and its inferential Jacobian use dimensionless coordinates.
  // Restore physical units once, including full coefficient covariance.
  const fitNonlinearLeastSquares=({points,initialParams,predictFromParams,bounds,fixedMask,method,options,frequencySample,parameterScales})=>{
    const {origin:responseOrigin,scale:responseScale}=nonlinearResponseCoordinates(points);
    if(!Number.isFinite(responseOrigin)||!Number.isFinite(responseScale)||!(responseScale>0)) return null;
    const scales=parameterScales||initialParams.map(()=>1);
    if(scales.length!==initialParams.length||scales.some(value=>!(value>0)||!Number.isFinite(value))) return null;
    const locked=initialParams.map((_,i)=>fixedMask?.[i]===true);
    const physicalBounds=bounds||{};
    // Anchor each optimizer coordinate at its admitted physical seed.
    // Finite differences, damping and step convergence depend on changes in
    // dimensionless parameters, not the arbitrary magnitude of a baseline.
    const decode=vector=>applyParameterBounds(vector.map((value,i)=>locked[i]
      ?initialParams[i]:initialParams[i]+value*scales[i]),physicalBounds);
    const normalizedPoints=points.map(point=>({...point,y:(point.y-responseOrigin)/responseScale}));
    const normalizedBounds={
      lower:scales.map((scale,i)=>Number.isFinite(physicalBounds.lower?.[i])?(physicalBounds.lower[i]-initialParams[i])/scale:-Infinity),
      upper:scales.map((scale,i)=>Number.isFinite(physicalBounds.upper?.[i])?(physicalBounds.upper[i]-initialParams[i])/scale:Infinity)
    };
    const normalizedFrequency=frequencySample?{...frequencySample,
      withinSS:frequencySample.withinSS/responseScale/responseScale}:undefined;
    const resolvedMethod=String(method||'ols').toLowerCase();
    // Match straight-line relative weighting: normalize to maximum 1 and
    // reject a zero denominator instead of replacing it by a physical-unit floor.
    let normalizedWeights=null;
    if(resolvedMethod==='wls'&&!frequencySample){
      if(options?.weights!=null){
        const weights=options.weights;
        if(!Array.isArray(weights)||weights.length!==points.length||!weights.every(v=>Number.isFinite(v)&&v>0)) return null;
        const max=weights.reduce((a,b)=>Math.max(a,b),0);
        normalizedWeights=weights.map(v=>v/max);
      }else normalizedWeights=fitRelativeRegressionWeights(points,resolvedMethod);
      if(!normalizedWeights||!normalizedWeights.every(v=>Number.isFinite(v)&&v>0)) return null;
    }
    const weightsFor=residuals=>normalizedFrequency?.frequencies||normalizedWeights||
      (resolvedMethod==='huber'?huberResidualWeights(residuals,options?.huberK??1.345):points.map(()=>1));
    const fit=solveScaledNonlinearLeastSquares({
      points:normalizedPoints,initialParams:initialParams.map(()=>0),
      predictFromParams:(vector,x)=>(predictFromParams(decode(vector),x)-responseOrigin)/responseScale,
      bounds:normalizedBounds,fixedMask:locked,method:resolvedMethod,options,
      frequencySample:normalizedFrequency,weightsFor
    });
    if(!fit) return null;
    const restoreSse=value=>value*responseScale*responseScale;
    const inference=fit.inference?{...fit.inference,
      sigmaSq:restoreSse(fit.inference.sigmaSq),
      covariance:fit.inference.covariance?.map((row,i)=>row.map((value,j)=>value*scales[i]*scales[j]))||null
    }:null;
    if(inference?.available&&(!Number.isFinite(inference.sigmaSq)
      ||!inference.covariance?.every(row=>row.every(Number.isFinite)))){
      Object.assign(inference,{available:false,reason:'Uncertainty exceeds the representable numerical range.',covariance:null});
    }
    const params=decode(fit.params);
    return {...fit,params,parameterScales:scales.slice(),responseScale,
      sse:restoreSse(fit.sse),objectiveSse:restoreSse(fit.objectiveSse),
      predictions:fit.predictions.map(value=>responseOrigin+value*responseScale),
      residuals:fit.residuals.map(value=>value*responseScale),
      weights:fit.weights.slice(),
      jacobian:fit.jacobian?.map(row=>row.map((value,i)=>value*responseScale/scales[i]))||null,
      inference};
  };

  const solveScaledNonlinearLeastSquares = ({ points, initialParams, predictFromParams, bounds, fixedMask, method, options, frequencySample, weightsFor }) => {
    const maxIterations = Math.max(30, Math.min(2000, Number(options?.maxIterations) || 450));
    const tolerance = Number.isFinite(Number(options?.tolerance)) ? Math.max(Number(options.tolerance), 1e-12) : 1e-8;
    const resolvedMethod = typeof method === 'string' ? method.toLowerCase() : 'ols';
    let params = applyParameterBounds(initialParams.slice(), bounds);
    const locked = Array.isArray(fixedMask) ? fixedMask.map(Boolean) : new Array(params.length).fill(false);
    const freeIndices = [];
    for(let index = 0; index < params.length; index += 1){
      if(!locked[index]){
        freeIndices.push(index);
      }
    }
    let lambda = Number.isFinite(Number(options?.lambda)) ? Number(options.lambda) : 0.01;
    let best = { params: params.slice(), sse: Infinity, residuals: [], predictions: [], weights: [] };
    let converged = false;
    let iteration = 0;

    if(!freeIndices.length){
      const predictions = points.map(pt => predictFromParams(params, pt.x));
      const residuals = predictions.map((pred, idx) => points[idx].y - pred);
      const weights = weightsFor(residuals);
      if(!weights) return null;
      const sse = residuals.reduce((sum, residual, idx) => sum + (weights[idx] * residual * residual), 0);
      const jacobian = computeJacobianNumeric({ points, params, predictFromParams, bounds });
      return {
        params: params.slice(),
        sse: sse + (frequencySample?.withinSS ?? 0),
        objectiveSse: sse,
        residuals,
        predictions,
        weights,
        jacobian,
        converged: true,
        iterations: 1,
        freeParameterCount: 0,
        freeIndices,
        inference: options?.skipInference === true ? null : computeNonlinearInference({ points, params, residuals, weights, jacobian, freeIndices, method: resolvedMethod, converged: true, bounds, frequencySample })
      };
    }

    for(iteration = 1; iteration <= maxIterations; iteration += 1){
      const predictions = points.map(pt => predictFromParams(params, pt.x));
      const residuals = predictions.map((pred, idx) => points[idx].y - pred);
      const weights = weightsFor(residuals);
      if(!weights) return null;
      const sse = residuals.reduce((sum, residual, idx) => sum + (weights[idx] * residual * residual), 0);
      if(resolvedMethod==='huber'||sse < best.sse){
        best = { params: params.slice(), sse, residuals: residuals.slice(), predictions: predictions.slice(), weights: weights.slice() };
      }
      const jacobian = computeJacobianNumeric({ points, params, predictFromParams, bounds });
      if(!Number.isFinite(sse)||!jacobian.every(row=>freeIndices.every(index=>Number.isFinite(row[index])))) break;
      const lmDesign = [];
      const lmTarget = [];
      for(let rowIndex = 0; rowIndex < points.length; rowIndex += 1){
        const weight = Math.max(Number(weights[rowIndex]) || 0, 0);
        const rootWeight = Math.sqrt(weight);
        const row = jacobian[rowIndex];
        lmDesign.push(freeIndices.map(index => row[index] * rootWeight));
        lmTarget.push([residuals[rowIndex] * rootWeight]);
      }
      // Column scaling keeps damping and the gradient dimensionless even
      // when the model parameters have different sensitivities.
      const columnNorms=freeIndices.map((_,j)=>stableHypot(lmDesign.map(row=>row[j])));
      const safeNorms=columnNorms.map(value=>value>0?value:1);
      const gradient=freeIndices.map((_,j)=>lmDesign.reduce((sum,row,i)=>sum+(row[j]/safeNorms[j])*lmTarget[i][0],0));
      const blocked=freeIndices.map((index,j)=>{
        const value=params[index];
        return (value<=bounds.lower[index]&&gradient[j]<0)||(value>=bounds.upper[index]&&gradient[j]>0);
      });
      const projectedGradient=gradient.map((value,j)=>blocked[j]?0:value);
      const gradientNorm=Math.max(...projectedGradient.map(Math.abs));
      if(gradientNorm<=tolerance*Math.max(1,Math.sqrt(sse))){
        converged=true;
        break;
      }
      // A clipped full LM step still couples blocked directions into the
      // nuisance solve. Solve only the feasible columns on the current
      // active face; release them when the projected gradient points inward.
      // The inferential freeIndices remain unchanged.
      const columns=freeIndices.map((_,j)=>j).filter(j=>!blocked[j]);
      const stepDesign=lmDesign.map(row=>columns.map(j=>row[j]/safeNorms[j]));
      const rootLambda=Math.sqrt(Math.max(lambda,0));
      for(let diagonal=0;diagonal<columns.length;diagonal++){
        const dampingRow=new Array(columns.length).fill(0);
        dampingRow[diagonal]=rootLambda;
        stepDesign.push(dampingRow);
        lmTarget.push([0]);
      }
      const solved=solveLeastSquares(stepDesign,lmTarget);
      if(!solved.coefficients) break;
      const candidate=params.slice();
      columns.forEach((column,j)=>{
        const index=freeIndices[column];
        candidate[index]=params[index]+solved.coefficients[j]/safeNorms[column];
      });
      applyParameterBounds(candidate, bounds);
      const candidatePredictions = points.map(pt => predictFromParams(candidate, pt.x));
      const candidateResiduals = candidatePredictions.map((pred, idx) => points[idx].y - pred);
      // Compare a trial against the same IRLS surrogate. Re-estimating the
      // scale/weights before acceptance compares two different objectives.
      const candidateSse = candidateResiduals.reduce((sum, residual, idx) => sum + weights[idx] * residual * residual,0);
      const objectiveTolerance=tolerance*Math.max(sse,Number.MIN_VALUE);
      const objectiveChange=Math.abs(candidateSse-sse);
      const actualStep=stableHypot(freeIndices.map(index=>candidate[index]-params[index]));
      const stepTolerance=tolerance*(1+stableHypot(params));
      const smallGradient=gradientNorm<=Math.sqrt(tolerance)*Math.max(1,Math.sqrt(sse));
      if(candidateSse < sse){
        params = candidate;
        lambda = Math.max(1e-8, lambda * 0.7);
        if(resolvedMethod==='huber'||candidateSse < best.sse){
          best = {
            params: params.slice(),
            sse: candidateSse,
            residuals: candidateResiduals.slice(),
            predictions: candidatePredictions.slice(),
            weights: weights.slice()
          };
        }
        if(resolvedMethod!=='huber'&&smallGradient&&(actualStep<=stepTolerance||objectiveChange<=objectiveTolerance)){
          converged=true;
          break;
        }
      }else{
        lambda = Math.min(1e8, lambda * 2);
        // A rejected or clipped trial alone does not establish convergence.
        if(resolvedMethod!=='huber'&&smallGradient&&actualStep<=stepTolerance){
          converged=true;
          break;
        }
      }
    }

    if(!Number.isFinite(best.sse)) return null;
    const finalParams = best.params.slice();
    const finalPredictions = points.map(pt => predictFromParams(finalParams, pt.x));
    const finalResiduals = finalPredictions.map((prediction, index) => points[index].y - prediction);
    const finalWeights = weightsFor(finalResiduals);
    if(!finalWeights) return null;
    const finalSse = finalResiduals.reduce((sum, residual, index) => sum + (finalWeights[index] * residual * residual), 0);
    // Profiling performs many constrained refits. Only the optimum and SSE
    // are needed in those inner optimizations; repeated covariance estimation
    // would be redundant (and wasteful on large replicate datasets).
    const skipInference = options?.skipInference === true;
    const finalJacobian = skipInference ? null
      : computeJacobianNumeric({ points, params: finalParams, predictFromParams, bounds });
    const inference = skipInference ? null : computeNonlinearInference({
      points,
      params: finalParams,
      residuals: finalResiduals,
      weights: finalWeights,
      jacobian: finalJacobian,
      freeIndices,
      method: resolvedMethod,
      converged,
      bounds,
      frequencySample
    });
    return {
      params: finalParams,
      sse: finalSse + (frequencySample?.withinSS ?? 0),
      objectiveSse: finalSse,
      residuals: finalResiduals,
      predictions: finalPredictions,
      weights: finalWeights,
      jacobian: finalJacobian,
      converged,
      iterations: iteration,
      freeParameterCount: freeIndices.length,
      freeIndices,
      inference
    };
  };

  // The 4PL has a coupled Top > Bottom constraint. In this adapter the
  // shared LM optimizer works in independent coordinates with
  // Span = responseScale * exp(logSpan), so every trial, multi-start fit
  // and constrained profile refit stays on the scientifically meaningful
  // branch and uses the same dimensionless LM convergence contract.
  // The same positive-span parameterization serves ordinary constrained fits
  // and profile refits. Fixed values are physical parameters, not optimizer
  // coordinates. The covariance is projected back to the four physical
  // coefficients exactly once, including zero rows for fixed parameters.
  const fitDoseResponseWithSharedOptimizer = ({ points, starting, fixedValues = [NaN,NaN,NaN,NaN],
    frequencySample, skipInference = false }) => {
    if(!Array.isArray(points) || !points.length || !Array.isArray(starting)
      || starting.length !== 4 || starting.some(value => !Number.isFinite(value))
      || !(starting[1] > starting[0])) return null;
    const fixed = fixedValues.map(Number.isFinite);
    if(fixed[0] && fixed[1] && !(fixedValues[1] > fixedValues[0])) return null;
    const responseScale = nonlinearResponseScale(points);
    const logSpan = Math.log((starting[1]-starting[0])/responseScale);
    let minX = Infinity, maxX = -Infinity;
    for(const point of points){
      if(point?.x === -Infinity) continue;
      if(!Number.isFinite(point?.x)) return null;
      minX = Math.min(minX,point.x);
      maxX = Math.max(maxX,point.x);
    }
    if(!Number.isFinite(minX) || !Number.isFinite(maxX)) return null;
    const coordinateKind = [];
    const coordinates = [];
    const add = (kind,value) => { coordinateKind.push(kind); coordinates.push(value); };
    if(!fixed[0] && !fixed[1]) add('bottom',starting[0]);
    if(!fixed[0] || !fixed[1]) add('span',logSpan);
    if(!fixed[2]) add('center',starting[2]);
    if(!fixed[3]) add('slope',starting[3]);
    const decode = vector => {
      const read = type => vector[coordinateKind.indexOf(type)];
      const span = fixed[0] && fixed[1] ? fixedValues[1]-fixedValues[0] : responseScale*Math.exp(read('span'));
      const bottom = fixed[0] ? fixedValues[0] : fixed[1] ? fixedValues[1]-span : read('bottom');
      return [bottom, fixed[1] ? fixedValues[1] : bottom+span,
        fixed[2] ? fixedValues[2] : read('center'), fixed[3] ? fixedValues[3] : read('slope')];
    };
    const predict = (vector,x) => evaluateDoseResponse4PL(fromDoseResponseParamVector(decode(vector)),x);
    // Profiling the sole free parameter leaves an entirely fixed model.
    // Evaluate its objective directly; no optimization or covariance is needed.
    if(!coordinates.length){
      if(!skipInference) return null;
      const predictions = points.map(point => predict([],point.x));
      const objectiveSse = predictions.reduce((sum,y,i) =>
        sum+(frequencySample?.frequencies[i]??1)*(points[i].y-y)**2,0);
      return Number.isFinite(objectiveSse) ? {params:decode([]),predictions,
        objectiveSse,sse:objectiveSse+(frequencySample?.withinSS??0),converged:true} : null;
    }
    const fit = fitNonlinearLeastSquares({
      points, initialParams:coordinates, predictFromParams:predict,
      bounds:{
        // The log-span guard is numerical, not a user/scientific constraint.
        // Neither the signed Hill slope nor the center has a finite bound.
        lower:coordinateKind.map(type=>type==='span'?-30:-Infinity),
        upper:coordinateKind.map(type=>type==='span'?30:Infinity)
      },
      fixedMask:coordinates.map(()=>false),method:'ols',
      options:{maxIterations:350,tolerance:1e-10,skipInference},
      parameterScales:coordinateKind.map(type=>type==='bottom'?responseScale:1),frequencySample
    });
    if(!fit) return null;
    const params=decode(fit.params);
    if(params.some(value=>!Number.isFinite(value)) || !(params[1]>params[0])
      || !Number.isFinite(fit.sse) || !fit.converged
      || fixed.some((value,i)=>value && params[i]!==fixedValues[i])
      || fit.predictions?.some(value=>!Number.isFinite(value))) return null;
    const span=params[1]-params[0];
    const transform = fixed.map((isFixed,i)=>coordinateKind.map(kind=>{
      if(isFixed) return 0;
      if(i===0) return kind==='bottom'?1:kind==='span'&&fixed[1]?-span:0;
      if(i===1) return kind==='bottom'?1:kind==='span'?span:0;
      return kind===(i===2?'center':'slope')?1:0;
    }));
    const inference=fit.inference?.available
      ? {...fit.inference,covariance:transformCovariance(fit.inference.covariance,transform)}
      : fit.inference;
    return {params,sse:fit.sse,converged:true,iterations:fit.iterations,
      optimizer:'bounded-lm',freeParameterCount:coordinates.length,
      predictions:fit.predictions,inference,objectiveSse:fit.objectiveSse};
  };

  // Extra sum-of-squares profile intervals for ordinary nonlinear least squares.
  // Hold one parameter fixed; re-optimize all other free parameters using the
  // SAME bounded fitter. The threshold follows the extra-SS F(1, residual df)
  // test: SS_limit = SS_best * [1 + Fcrit(1,df)/df]. This is deliberately
  // separate from the pointwise curve confidence bands (Wald/Jacobian).
  // Only an explicitly requested fit pays for the additional optimizations.
  const computeNonlinearProfileLikelihood = ({ points, fit, predictFromParams, bounds, fixedMask, alpha, labels, refitAt = null, frequencySample, unboundedTailObjective = null }) => {
    const names = Array.isArray(labels) ? labels : [];
    const count = Array.isArray(fit?.params) ? fit.params.length : 0;
    const dof = Number(fit?.inference?.dof);
    const fittedSse = Number(fit?.sse);
    const tCritical = dof > 0 && alpha > 0 && alpha < 1
      ? jStatLib?.studentt?.inv?.(1 - alpha / 2, dof) : NaN;
    const failure = reason => ({
      method: 'extra-sum-of-squares-F', available: false, status:'unavailable',
      confidenceLevel: (1 - alpha) * 100, denominatorDof: dof,
      reason, parameters: []
    });
    if(count > 8){
      return failure('Profile inference is capped at eight parameters to bound synchronous computation.');
    }
    // The F threshold depends on the residual objective and degrees of
    // freedom, not on the existence of an invertible local covariance.
    // Active optimizer/parameter boundaries still require separate theory.
    if(!fit?.converged || !fit?.inference || fit.inference.parameterIdentification==='boundary-limited'
      || !Number.isFinite(fittedSse) || fittedSse<=0 || !Number.isFinite(tCritical) || tCritical<=0
      || count<2 || points.length<=(Array.isArray(fixedMask)?fixedMask.filter(value=>!value).length:count)){
      return failure('The fit is not converged, reaches a bound, is perfect, or lacks residual degrees of freedom.');
    }
    // A near-perfect numerical fit has no estimable residual variance. A
    // positive floating-point SSE alone is not evidence of sampling noise.
    // Scale against the observed response energy, not an absolute unit cutoff.
    const responseEnergy = points.reduce((sum, point, index) => sum
      + (frequencySample?.frequencies[index] ?? 1) * point.y * point.y,
      frequencySample?.withinSS ?? 0);
    // The optimization-noise check is relative to centered response
    // variation. Absolute response energy contributes only the squared
    // floating-point representation floor, not the model's noise scale.
    const responseVariation=frequencySample?.sst??Shared.numericMoments.collect(points.map(point=>point.y)).M2;
    const roundoffFloor=Math.max(64*Number.EPSILON*responseVariation,
      64*Number.EPSILON**2*responseEnergy,Number.MIN_VALUE);
    if(!Number.isFinite(responseEnergy)||!Number.isFinite(responseVariation)
      || fittedSse<=roundoffFloor){
      return failure('Residual variation is indistinguishable from numerical roundoff; profile limits are undefined.');
    }
    const targetIncrease = fittedSse * tCritical * tCritical / dof;
    const criticalSse = fittedSse + targetIncrease;
    // The constant within-cell SS contributes to the threshold, not to the
    // variable objective being bracketed. Keep those quantities separate.
    const baseObjective = frequencySample ? fit.objectiveSse : fittedSse;
    if(!(targetIncrease > 0) || !Number.isFinite(criticalSse) || !Number.isFinite(baseObjective)){
      return failure('The extra sum-of-squares threshold is not finite.');
    }
    const lowers = bounds?.lower || [];
    const uppers = bounds?.upper || [];
    const fixed = Array.isArray(fixedMask) ? fixedMask.map(Boolean) : new Array(count).fill(false);
    const covariance = fit.inference.covariance;
    let totalEvaluations=0;
    let betterOptimumFound=false;
    const fitAt=(index,value,starting,verifyOutside=false)=>{
      const mask=fixed.slice();
      mask[index]=true;
      const run=(seed,retry)=>{
        const parameters=seed.slice();
        parameters[index]=value;
        const optimized=typeof refitAt==='function'
          ? refitAt({index,value,starting:parameters,retry})
          : fitNonlinearLeastSquares({points,initialParams:parameters,predictFromParams,bounds,
            fixedMask:mask,method:'ols',frequencySample,
            parameterScales:fit.parameterScales||nonlinearParameterScales(points,names),
            options:{maxIterations:180,tolerance:1e-11,skipInference:true}});
        totalEvaluations++;
        const objective=frequencySample?optimized?.objectiveSse:optimized?.sse;
        if(!optimized?.converged||!Number.isFinite(objective)
          ||optimized.params?.length!==count||optimized.params.some(parameter=>!Number.isFinite(parameter))
          ||optimized.params[index]!==value
          ||fixed.some((locked,j)=>locked&&optimized.params[j]!==fit.params[j])) return null;
        if(objective<baseObjective-Math.max(Number.MIN_VALUE,Math.abs(baseObjective)*1e-7)){
          betterOptimumFound=true;
          return null;
        }
        return {params:optimized.params,increase:objective-baseObjective};
      };
      let result=run(starting,false);
      // A feasible inside point is sufficient. Before trusting an apparent
      // outside point (or failure), re-optimize from the baseline as well.
      if(!result||(verifyOutside&&result.increase>=targetIncrease*(1-1e-5))){
        const retry=run(fit.params,true);
        if(retry&&(!result||retry.increase<result.increase)) result=retry;
      }
      return result;
    };
    const parameters = fit.params.map((estimate, index) => {
      const name = names[index] || `Param ${index + 1}`;
      if(fixed[index]){
        return { term:name, estimate, lower:null, upper:null,
          lowerStatus:'fixed', upperStatus:'fixed', evaluations:0 };
      }
      const firstEvaluation = totalEvaluations;
      const variance = Number(covariance?.[index]?.[index]);
      const initialWidth = Number.isFinite(variance) && variance > 0
        ? Math.sqrt(variance) * tCritical : NaN;
      const scale=fit.parameterScales?.[index]||nonlinearParameterScales(points,names)[index];
      // A huge local Wald SE must not jump over a nearby crossing or into
      // a degenerate branch on the very first constrained fit.
      const localWidth=Math.max(Math.abs(estimate)*0.25,scale*0.01);
      const startingWidth=Number.isFinite(initialWidth)&&initialWidth>0
        ? Math.min(initialWidth,localWidth):localWidth;
      const search = direction => {
        const bound = Number(direction < 0 ? lowers[index] : uppers[index]);
        const hasBound = Number.isFinite(bound);
        let inside = { value: estimate, increase: 0, params: fit.params };
        let outside = null;
        let step = startingWidth;
        for(let attempt=0; attempt<18; attempt++){
          let candidate = estimate + direction * step;
          if(hasBound){ candidate = direction < 0 ? Math.max(bound, candidate) : Math.min(bound, candidate); }
          if(candidate === inside.value || !Number.isFinite(candidate)) break;
          const outcome = fitAt(index, candidate, inside.params,true);
          if(!outcome) return { value: null, status: 'refit-failed' };
          const trial = { value: candidate, increase: outcome.increase, params: outcome.params };
          if(trial.increase >= targetIncrease){ outside = trial; break; }
          inside = trial;
          if(hasBound && candidate === bound){
            return { value: null, status: 'boundary-before-threshold' };
          }
          step *= 1.85;
        }
        if(!outside){
          const tail=unboundedTailObjective?.(index,direction);
          // A finite search alone cannot establish infinity. An independent
          // feasible limiting objective strictly inside the confidence set
          // certifies its unbounded extent, not connectedness of the set.
          const unbounded=Number.isFinite(tail)&&tail-baseObjective<targetIncrease*(1-1e-7);
          return {value:null,status:unbounded?'unbounded':'limit-not-bracketed'};
        }
        for(let iteration=0; iteration<35; iteration++){
          const middle = (inside.value + outside.value) / 2;
          if(middle === inside.value || middle === outside.value) break;
          const outcome = fitAt(index, middle, inside.params);
          if(!outcome) return { value: null, status: 'refit-failed' };
          const trial = { value: middle, increase: outcome.increase, params: outcome.params };
          if(Math.abs(trial.increase-targetIncrease)<=targetIncrease*1e-6){
            const verified=fitAt(index,middle,trial.params,true);
            if(verified&&Math.abs(verified.increase-targetIncrease)<=targetIncrease*1e-5){
              return {value:middle,status:'ok'};
            }
            if(!verified) return {value:null,status:'crossing-unresolved'};
            trial.increase=verified.increase;
            trial.params=verified.params;
          }
          if(trial.increase < targetIncrease) inside = trial;
          else outside = trial;
          if(Math.abs(inside.value - outside.value) <= Math.max((fit.parameterScales?.[index]||nonlinearParameterScales(points,names)[index])*1e-11,Math.abs(estimate)*Number.EPSILON*4)) break;
        }
        // A shrinking parameter bracket is not enough: a discontinuous
        // change of nuisance solution can mimic a threshold crossing.
        const root=(inside.value+outside.value)/2;
        const verified=fitAt(index,root,inside.params,true);
        return verified&&Math.abs(verified.increase-targetIncrease)<=targetIncrease*1e-5
          ? {value:root,status:'ok'}:{value:null,status:'crossing-unresolved'};
      };
      const low = search(-1);
      const high = search(1);
      return { term:name, estimate,
        lower:low.value, upper:high.value,
        lowerStatus:low.status, upperStatus:high.status,
        evaluations: totalEvaluations - firstEvaluation };
    });
    if(betterOptimumFound) return failure('A constrained refit improved the baseline objective; profile limits require a better unrestricted estimate.');
    const eligible = parameters.filter(parameter => parameter.lowerStatus !== 'fixed');
    const completeCount = eligible.filter(parameter =>
      parameter.lowerStatus === 'ok' && parameter.upperStatus === 'ok').length;
    const hasEndpoint=eligible.some(parameter=>[parameter.lowerStatus,parameter.upperStatus]
      .some(status=>status==='ok'||status==='unbounded'));
    const status=completeCount===eligible.length&&completeCount>0
      ? 'complete':hasEndpoint?'partial':'unavailable';
    return { method: 'extra-sum-of-squares-F', available: hasEndpoint,
      status,
      ...(status !== 'complete' ? {reason: 'One or more parameter limits could not be reliably determined.'} : {}),
      confidenceLevel: (1 - alpha) * 100, denominatorDof:dof,
      numeratorDof:1, baseSse:fittedSse, criticalSse, totalEvaluations,
      parameters };
  };

  const buildNonlinearCoefficientStats = ({ params, inference, alpha, termLabels, fixedMask }) => {
    if(!Array.isArray(params) || !params.length || !inference?.available || !Array.isArray(inference.covariance)){
      const representative=['rank-deficient','ill-conditioned','boundary-limited'].includes(inference?.parameterIdentification);
      const stats=Array.isArray(params)?params.flatMap((estimate,index)=>{
        const fixed=fixedMask?.[index]===true;
        if(!fixed&&!representative) return [];
        return [{term:termLabels[index],estimate,fixed,standardError:NaN,tStatistic:NaN,pValue:NaN,
          ciLow:NaN,ciHigh:NaN,confidenceMethod:'wald',confidenceStatus:fixed?'fixed':'unavailable',
          ...(!fixed?{estimateStatus:'representative'}:{})}];
      }):[];
      return {
        stats,
        covariance: null,
        sigmaSq: Number(inference?.sigmaSq),
        tCritical: NaN,
        dof: Number(inference?.dof),
        available: false,
        reason: inference?.reason || 'Nonlinear inference unavailable.'
      };
    }
    const dof = inference.dof;
    const covariance = inference.covariance;
    const tDist = jStatLib?.studentt;
    const tCritical = (tDist && typeof tDist.inv === 'function' && dof > 0)
      ? tDist.inv(1 - alpha / 2, dof)
      : NaN;
    const stats = params.map((estimate, index) => {
      const fixed = !!fixedMask?.[index];
      const variance = covariance[index]?.[index];
      const standardError = !fixed && Number.isFinite(variance) && variance >= 0 ? Math.sqrt(variance) : NaN;
      const ciHalf = Number.isFinite(tCritical) && Number.isFinite(standardError) ? tCritical * standardError : NaN;
      return {
        term: termLabels?.[index] || `Param ${index + 1}`,
        estimate,
        standardError,
        tStatistic:NaN,
        pValue:NaN,
        confidenceMethod:'wald',
        confidenceStatus:fixed?'fixed':Number.isFinite(standardError)?'approximate':'unavailable',
        ciLow: Number.isFinite(ciHalf) ? estimate - ciHalf : NaN,
        ciHigh: Number.isFinite(ciHalf) ? estimate + ciHalf : NaN,
        fixed,
        distribution: 'student-t',
        statisticLabel: 't'
      };
    });
    return {
      stats,
      covariance,
      sigmaSq: inference.sigmaSq,
      tCritical,
      dof,
      available: true,
      reason: null
    };
  };

  const buildNonlinearIntervals = ({ params, predictFromParams, covariance, sigmaSq, tCritical, domain, parameterScales,
    parameterGradient, sampleCount = 180 }) => {
    if(!covariance || !Number.isFinite(sigmaSq) || !Number.isFinite(tCritical) || !domain){
      return null;
    }
    const standardError=parameterGradient?factorDoseResponseCovariance(covariance,params.length)?.standardError:null;
    if(parameterGradient&&!standardError) return null;
    const minX = Number.isFinite(domain.minX) ? domain.minX : NaN;
    const maxX = Number.isFinite(domain.maxX) ? domain.maxX : NaN;
    if(!Number.isFinite(minX) || !Number.isFinite(maxX) || minX === maxX){
      return null;
    }
    const step = (maxX - minX) / Math.max(1, sampleCount - 1);
    const samples = [];
    let ciMin = Infinity;
    let ciMax = -Infinity;
    let piMin = Infinity;
    let piMax = -Infinity;
    for(let i = 0; i < sampleCount; i++){
      const x = i === sampleCount - 1 ? maxX : (minX + i * step);
      const y = predictFromParams(params, x);
      if(!Number.isFinite(y)){
        continue;
      }
      let meanSe,predSe;
      if(parameterGradient){
        meanSe=standardError(parameterGradient(params,x));
        predSe=Math.hypot(meanSe,Math.sqrt(sigmaSq));
      }else{
        const scales=parameterScales||params.map(()=>1);
        const gradient=computeJacobianNumeric({points:[{x}],params:params.map((value,j)=>value/scales[j]),
          predictFromParams:(vector,xValue)=>predictFromParams(vector.map((value,j)=>value*scales[j]),xValue)})[0]
          .map((value,j)=>value/scales[j]);
        const meanVariance=designQuadraticForm(gradient,covariance);
        meanSe=meanVariance>=0?Math.sqrt(meanVariance):NaN;
        predSe=Number.isFinite(meanVariance)?Math.sqrt(Math.max(meanVariance+sigmaSq,0)):NaN;
      }
      const ciHalf = Number.isFinite(meanSe) ? tCritical * meanSe : NaN;
      const piHalf = Number.isFinite(predSe) ? tCritical * predSe : NaN;
      const ciLow = Number.isFinite(ciHalf) ? y - ciHalf : NaN;
      const ciHigh = Number.isFinite(ciHalf) ? y + ciHalf : NaN;
      const piLow = Number.isFinite(piHalf) ? y - piHalf : NaN;
      const piHigh = Number.isFinite(piHalf) ? y + piHalf : NaN;
      if(Number.isFinite(ciLow)) ciMin = Math.min(ciMin, ciLow);
      if(Number.isFinite(ciHigh)) ciMax = Math.max(ciMax, ciHigh);
      if(Number.isFinite(piLow)) piMin = Math.min(piMin, piLow);
      if(Number.isFinite(piHigh)) piMax = Math.max(piMax, piHigh);
      samples.push({ x, y, ciLow, ciHigh, piLow, piHigh });
    }
    if(!samples.length){
      return null;
    }
    return {
      samples,
      summary: {
        ciMin: Number.isFinite(ciMin) ? ciMin : NaN,
        ciMax: Number.isFinite(ciMax) ? ciMax : NaN,
        piMin: Number.isFinite(piMin) ? piMin : NaN,
        piMax: Number.isFinite(piMax) ? piMax : NaN
      }
    };
  };

  // The through-origin model differs in its design and R-squared
  // definition, not in ownership or estimator dispatch.
  const computeLinearThroughOriginModel = args => computeLinearModel({...args,mode:'linearThroughOrigin'});

  // The numeric value of historical errorRatio settings is retained:
  // lambda = Var(error Y)/Var(error X). Solve in whitened local coordinates.
  const computeDemingModel = ({points,mode,alpha,domain,fitSpec}) => {
    const ratio=mode==='orthogonal'?1:(fitSpec.raw.errorRatio??1);
    if(!Number.isFinite(ratio)||ratio<=0||points.length<3) return null;
    const n=points.length, root=Math.sqrt(ratio);
    const originX=points[0].x, originY=points[0].y;
    let scale=0;
    for(const point of points) scale=Math.max(scale,Math.abs(point.x-originX),Math.abs(point.y-originY));
    if(!(scale>0)||!Number.isFinite(scale)) return null;
    const wx=root/Math.max(1,root), wy=1/Math.max(1,root);
    const coordinates=points.map(point=>({x:(point.x-originX)/scale*wx,y:(point.y-originY)/scale*wy}));
    const moments=Shared.numericMoments.createPair();
    for(const p of coordinates) Shared.numericMoments.addPair(moments,p.x,p.y);
    const estimate=m=>{
      const d=m.M2Y-m.M2X, c=m.C, gap=Math.hypot(d,2*c);
      if(!(gap>Number.EPSILON*(m.M2X+m.M2Y))||!Number.isFinite(gap)) return null;
      if(c===0&&d>=0) return null;
      const whitenedSlope=c===0?0:d>=0?(d+gap)/(2*c):2*c/(gap-d);
      const slope=whitenedSlope*root;
      const centerX=(m.originX+m.centerX)/wx*scale;
      const centerY=(m.originY+m.centerY)/wy*scale;
      const intercept=(originY+centerY)-slope*(originX+centerX);
      return [slope,intercept,centerX,centerY].every(Number.isFinite)?{slope,intercept,centerX,centerY}:null;
    };
    const fitted=estimate(moments);
    if(!fitted) return null;
    const {slope,intercept,centerX,centerY}=fitted;
    const predictionBasis={kind:"centered-linear",xOrigin:originX,yOrigin:originY,xCenter:centerX,yCenter:centerY,slope};
    const predict=x=>predictFromBasis(predictionBasis,x);
    const residuals=points.map(point=>((point.y-originY)-centerY)-slope*((point.x-originX)-centerX));
    const sse=residuals.reduce((sum,value)=>sum+value*value,0);
    const orthogonalSSE=residuals.reduce((sum,value)=>sum+(value/Math.hypot(1,slope))**2,0);
    const errorsInVariablesSSE=residuals.reduce((sum,value)=>sum+(value/Math.hypot(root,slope))**2,0);
    const warnings=['Deming error-variance ratio is Y:X (Var(error Y)/Var(error X)) = '+formatEquationNumber(ratio)+'. Assumes independent observations and constant measurement-error variances.'];
    const coefficientStats=[{term:'Intercept',estimate:intercept},{term:'Slope',estimate:slope}]
      .map(row=>({...row,standardError:NaN,tStatistic:NaN,pValue:NaN,ciLow:NaN,ciHigh:NaN,
        confidenceMethod:'delete-one-jackknife-t',confidenceStatus:'unavailable'}));
    let inferenceAvailable=false;
    if(n>=4){
      const suffix=new Array(n+1); suffix[n]=Shared.numericMoments.createPair();
      for(let i=n-1;i>=0;i--){
        suffix[i]={...suffix[i+1]};
        Shared.numericMoments.addPair(suffix[i],coordinates[i].x,coordinates[i].y);
      }
      const prefix=Shared.numericMoments.createPair();
      const estimates=[Shared.numericMoments.create(),Shared.numericMoments.create()];
      let count=0;
      for(let i=0;i<n;i++){
        const m=Shared.numericMoments.mergePairs(prefix,suffix[i+1]);
        const value=estimate(m);
        if(!value) break;
        Shared.numericMoments.add(estimates[0],value.intercept);
        Shared.numericMoments.add(estimates[1],value.slope);
        count++;
        Shared.numericMoments.addPair(prefix,coordinates[i].x,coordinates[i].y);
      }
      const critical=Shared.stats?.studentTQuantile?.(1-alpha/2,n-2)??jStatLib?.studentt?.inv(1-alpha/2,n-2);
      if(count===n&&Number.isFinite(critical)){
        coefficientStats.forEach((row,i)=>{
          const se=Math.sqrt((n-1)/n*estimates[i].M2);
          if(!(se>0)||!Number.isFinite(se)) return;
          const t=row.estimate/se;
          const pValue=studentTTwoSidedPValue(t,n-2);
          const ciLow=row.estimate-critical*se,ciHigh=row.estimate+critical*se;
          if(![ciLow,ciHigh,pValue].every(Number.isFinite)) return;
          Object.assign(row,{standardError:se,tStatistic:t,pValue,ciLow,ciHigh,confidenceStatus:'complete'});
        });
        inferenceAvailable=coefficientStats.every(row=>row.confidenceStatus==='complete');
      }
    }
    warnings.push(inferenceAvailable?'Coefficient uncertainty uses delete-one jackknife standard errors and approximate Student t (N-2) intervals.':
      'Jackknife coefficient inference is unavailable or incomplete: insufficient observations, degenerate delete-one fits, or zero estimated uncertainty.');
    warnings.push('Ordinary OLS R-squared, residual degrees of freedom, prediction intervals and information criteria are not applicable.');
    return {mode,fitMethod:'ols',domain,predict,predictionBasis,coefficients:[intercept,slope],coefficientStats,warnings,
      summary:{intercept,slope,parameters:{Intercept:intercept,Slope:slope,ErrorRatio:ratio},equation:formatLinearEquation(intercept,slope)},
      metrics:{sampleSize:n,parameterCount:2,residualDf:NaN,inferenceAvailable,sse,orthogonalSSE,errorsInVariablesSSE,
        r2:NaN,adjR2:NaN,aic:NaN,aicc:NaN,bic:NaN,rmse:Math.sqrt(sse/n),mae:residuals.reduce((sum,value)=>sum+Math.abs(value),0)/n},
      residuals:{...summarizeResiduals(residuals),sd:NaN},intervals:null};
  };

  const createModelRegistry = () => ([
    { id: 'linear', family: 'Lines', label: 'Linear', implemented: true },
    { id: 'linearThroughOrigin', family: 'Lines', label: 'Linear (through origin)', implemented: true },
    { id: 'quadratic', family: 'Polynomial', label: 'Quadratic', implemented: true, minimumDistinctX: 3 },
    { id: 'cubic', family: 'Polynomial', label: 'Cubic', implemented: true, minimumDistinctX: 4 },
    { id: 'exponential', family: 'Exponential', label: 'Exponential', implemented: true },
    { id: 'onePhaseAssociation', family: 'Exponential', label: 'One-phase association', implemented: true, boundedParameters: Object.freeze(['Y0', 'Plateau', 'K']) },
    { id: 'onePhaseDecay', family: 'Exponential', label: 'One-phase decay', implemented: true, boundedParameters: Object.freeze(['Y0', 'Plateau', 'K']) },
    { id: 'power', family: 'Classic', label: 'Power', implemented: true },
    { id: 'spline', family: 'Curves', label: 'Spline', implemented: true, minimumDistinctX: 3 },
    { id: 'logistic', family: 'Dose-response', label: 'Logistic', implemented: true },
    { id: 'doseResponse3pl', family: 'Dose-response', label: '3PL dose-response', implemented: true, boundedParameters: Object.freeze(['Top', 'LogIC50', 'HillSlope']) },
    { id: 'doseResponse4pl', family: 'Dose-response', label: '4PL dose-response', implemented: true },
    { id: 'doseResponse5pl', family: 'Dose-response', label: '5PL dose-response', implemented: true, boundedParameters: Object.freeze(['Bottom', 'Top', 'LogLocation', 'HillSlope', 'Asymmetry']) },
    { id: 'gaussian', family: 'Gaussian', label: 'Gaussian', implemented: true, boundedParameters: Object.freeze(['Baseline', 'Amplitude', 'Center', 'Sigma']) },
    { id: 'gompertz', family: 'Growth', label: 'Gompertz growth', implemented: true, boundedParameters: Object.freeze(['Lower', 'Upper', 'K', 'X0']) },
    { id: 'arima', family: 'Forecasting', label: 'Differenced autoregression AR(p)', implemented: true },
    { id: 'holtWinters', family: 'Forecasting', label: 'Additive Holt-Winters (point forecast)', implemented: true },
    { id: 'bindingSaturation', family: 'Binding', label: 'Binding - saturation', implemented: true, boundedParameters: Object.freeze(['Bmax', 'Kd', 'NS']) },
    { id: 'bindingCompetitive', family: 'Binding', label: 'Binding - competitive', implemented: true, boundedParameters: Object.freeze(['Top', 'Bottom', 'IC50', 'HillSlope']) },
    { id: 'enzymeKineticsSubstrate', family: 'Enzyme kinetics', label: 'Velocity as function of substrate', implemented: true, boundedParameters: Object.freeze(['Vmax', 'Km', 'Baseline']) },
    { id: 'enzymeKineticsInhibition', family: 'Enzyme kinetics', label: 'Enzyme inhibition', implemented: true, boundedParameters: Object.freeze(['Vmax', 'IC50', 'HillSlope', 'Baseline']) },
    { id: 'sineWave', family: 'Sine waves', label: 'Sine wave', implemented: false }
  ]);

  const MODEL_REGISTRY = createModelRegistry();
  const MODEL_INDEX = MODEL_REGISTRY.reduce((acc, item) => {
    acc[item.id] = item;
    return acc;
  }, {});

  const MODEL_ALIASES = {
    linear: 'linear',
    line: 'linear',
    deming: 'deming', orthogonal: 'orthogonal', lowess: 'lowess',
    linearthroughorigin: 'linearThroughOrigin',
    quadratic: 'quadratic',
    cubic: 'cubic',
    exponential: 'exponential',
    onephaseassociation: 'onePhaseAssociation',
    onephasedecay: 'onePhaseDecay',
    power: 'power',
    spline: 'spline',
    logistic: 'logistic',
    doseresponse3pl: 'doseResponse3pl',
    doseresponse4pl: 'doseResponse4pl',
    doseresponse5pl: 'doseResponse5pl',
    gaussian: 'gaussian',
    gompertz: 'gompertz',
    bindingsaturation: 'bindingSaturation',
    bindingcompetitive: 'bindingCompetitive',
    enzymekineticssubstrate: 'enzymeKineticsSubstrate',
    enzymekineticsinhibition: 'enzymeKineticsInhibition',
    arima: 'arima',
    holtwinters: 'holtWinters'
  };

  const resolveModelId = (candidate) => {
    const raw = typeof candidate === 'string' ? candidate.trim() : '';
    if(!raw){
      return 'linear';
    }
    const normalized = raw.toLowerCase();
    return MODEL_ALIASES[normalized] || raw;
  };

  regressionTools.modelMatchesRequest = (model,mode) => {
    const requested=resolveModelId(mode);
    return !!model && (model.mode===requested || (requested==='logistic'&&model.mode==='doseResponse4pl'));
  };
  regressionTools.projectRegressionMetrics = model => {
    const summary=model?.summary;
    const representativePrimary=model?.coefficientStats?.some(row=>row.estimateStatus==='representative'
      && (!summary?.primaryParameter||row.term===summary.primaryParameter.label));
    return {m:representativePrimary?NaN:Number.isFinite(summary?.primaryParameter?.value)?summary.primaryParameter.value:
        Number.isFinite(summary?.slope)?summary.slope:NaN,
      b:Number.isFinite(summary?.intercept)?summary.intercept:NaN,
      r2:Number.isFinite(model?.metrics?.r2)?model.metrics.r2:NaN};
  };
  regressionTools.usesOrdinaryResidualInference = model => !!model
    && (gaussianMeanModels.has(model.mode)||isLogResponse(model.mode))
    && model.fitMethod==='ols' && model.diagnosticOnly!==true
    && model.metrics?.inferenceAvailable!==false
    && model.metrics?.converged!==false
    && model.metrics?.likelihood?.available===true;
  // Independent curve coverage is an ordinary OLS setting, shared by
  // raw observations and sufficient-statistic fits. A blank owner preference
  // retains the historical coupled coefficient/curve confidence level.
  regressionTools.supportsIndependentCurveConfidence = (mode,method='ols') =>
    String(method).toLowerCase()==='ols'
    && ['linear','linearThroughOrigin','quadratic','cubic'].includes(resolveModelId(mode));
  regressionTools.normalizeCurveConfidenceLevel = value => {
    if(value==null||value==='') return null;
    const level=Shared.numericMoments.observation(value);
    return Number.isFinite(level)&&level>=1&&level<=99.9?level:null;
  };
  regressionTools.curveConfidenceFitSpec = (mode,method,preference) => {
    const level=regressionTools.normalizeCurveConfidenceLevel(preference);
    return level!==null&&regressionTools.supportsIndependentCurveConfidence(mode,method)
      ? {curveConfidenceLevel:level}: {};
  };
  const validCurveConfidenceSpec = (mode,method,spec) => spec.curveConfidenceLevel==null
    || (typeof spec.curveConfidenceLevel==='number'
      && regressionTools.normalizeCurveConfidenceLevel(spec.curveConfidenceLevel)!==null
      && regressionTools.supportsIndependentCurveConfidence(mode,method));

  const normalizeFitSpec = (options = {}) => {
    const source = options?.fitSpec && typeof options.fitSpec === 'object'
      ? options.fitSpec
      : {};
    const confidenceLevelRaw = Shared.numericMoments.observation(source.confidenceLevel);
    const confidenceLevel = Number.isFinite(confidenceLevelRaw)
      ? Math.max(1, Math.min(99.9, confidenceLevelRaw))
      : null;
    const alphaFromLevel = Number.isFinite(confidenceLevel) ? (1 - confidenceLevel / 100) : null;
    const alphaRaw = Number(source.alpha);
    const alpha = Number.isFinite(alphaRaw) && alphaRaw > 0 && alphaRaw < 1
      ? alphaRaw
      : (Number.isFinite(alphaFromLevel) && alphaFromLevel > 0 && alphaFromLevel < 1 ? alphaFromLevel : null);
    const rangeRaw = source.range && typeof source.range === 'object' ? source.range : null;
    const minRaw = rangeRaw?.minX;
    const maxRaw = rangeRaw?.maxX;
    const minX = (minRaw === '' || minRaw == null) ? NaN : Number(minRaw);
    const maxX = (maxRaw === '' || maxRaw == null) ? NaN : Number(maxRaw);
    const range = (Number.isFinite(minX) || Number.isFinite(maxX))
      ? {
          minX: Number.isFinite(minX) ? minX : NaN,
          maxX: Number.isFinite(maxX) ? maxX : NaN
        }
      : null;
    return {
      raw: source,
      alpha,
      confidenceLevel,
      curveAlpha:source.curveConfidenceLevel==null?null:1-source.curveConfidenceLevel/100,
      range,
      xScale: normalizeDoseResponseXScale(source.xScale || options.xScale)
    };
  };

  // 4PL supports explicit physical fixed values, but not arbitrary bounds
  // or shared parameters in its positive-span coordinate system.
  const doseResponseFixedValues = parameters => {
    const values=[NaN,NaN,NaN,NaN];
    const labels=['Bottom','Top','LogIC50','HillSlope'];
    if(parameters==null) return values;
    if(typeof parameters!=='object' || Array.isArray(parameters)) return null;
    for(const [name,rule] of Object.entries(parameters)){
      const i=resolveParamIndex(name,labels);
      if(i<0 || i>=labels.length || Number.isFinite(values[i]) || !rule
        || typeof rule!=='object' || Array.isArray(rule)
        || Object.keys(rule).some(key=>!['fixed','value','initial'].includes(key))
        || rule.fixed!==true || !isFiniteParameterValue(rule.value??rule.initial)
        || (rule.value!=null && rule.initial!=null && Number(rule.value)!==Number(rule.initial))) return null;
      values[i]=Number(rule.value??rule.initial);
    }
    if(values.every(Number.isFinite) || (Number.isFinite(values[0]) && Number.isFinite(values[1]) && values[1]<=values[0])) return null;
    return values;
  };

  regressionTools.validateFitSpec = function validateFitSpec(requestedMode, spec = {}, options = {}){
    spec = spec || {};
    const mode = resolveModelId(requestedMode);
    const fail = message => ({ ok: false, message });
    if(!validCurveConfidenceSpec(mode,options.method??'ols',spec)){
      return fail('Independent curve confidence requires ordinary linear or polynomial least squares and a level between 1 and 99.9.');
    }
    const custom = ['deming','orthogonal','lowess'].includes(mode);
    if(custom){
      // Legacy Scatter advanced settings used either JSON object. Normalize
      // only the recognized numeric tuning parameter, never drop constraints.
      const key=mode==='lowess'?'span':'errorRatio';
      const values=[spec[key]];
      const next={...spec};
      for(const field of ['initialValues','parameters']){
        const source=spec[field];
        if(source==null) continue;
        if(typeof source!=='object'||Array.isArray(source)||Object.keys(source).some(name=>name!==key)){
          return fail('Only '+key+' is supported for this estimator.');
        }
        values.push(source[key]);delete next[field];
      }
      const supplied=values.filter(value=>value!=null);
      if(supplied.some(value=>!Number.isFinite(value)||value!==supplied[0])) return fail('Invalid or conflicting '+key+' settings.');
      if(supplied.length) next[key]=supplied[0];
      if(mode==='lowess'&&next.span!=null&&(next.span<0.2||next.span>0.95)) return fail('LOWESS span must be between 0.2 and 0.95.');
      if(next.parameterConfidenceMethod==='profile-likelihood') return fail('Profile likelihood is not supported for this estimator.');
      spec=next;
    }
    if(mode!=='none' && !custom && !MODEL_INDEX[mode]?.implemented) return fail('Requested regression model is not implemented.');
    if(mode==='deming' && spec.errorRatio!=null && (!Number.isFinite(spec.errorRatio)||spec.errorRatio<=0)){
      return fail('Deming errorRatio must be a positive finite Y:X error-variance ratio.');
    }
    if(mode==='orthogonal' && spec.errorRatio!=null && spec.errorRatio!==1){
      return fail('Orthogonal regression requires equal error variances.');
    }
    const parameterNames = MODEL_INDEX[mode]?.boundedParameters;
    const bounded = Array.isArray(parameterNames);
    const doseResponse = mode === 'doseResponse4pl' || (mode === 'logistic' && options.preferDoseResponse === true);
    const has = key => spec[key] != null && (typeof spec[key] !== 'object' || Object.keys(spec[key]).length > 0);
    if(has('constraints') || has('groupedGlobalFit')){
      return fail('Unrecognized fit specification: use parameters or globalFit.');
    }
    if(mode==='doseResponse4pl'){
      if(has('bounds') || has('fixedParameters') || !doseResponseFixedValues(spec.parameters)){
        return fail('4PL supports explicit fixed parameter values only; arbitrary bounds and all-fixed models are not supported.');
      }
    }else if(!bounded && ['parameters','bounds','fixedParameters'].some(has)){
      return fail('Parameter constraints are not supported for this regression estimator.');
    }
    if(has('initialValues')){
      if(!bounded && !doseResponse) return fail('Custom starting values are not supported for this regression estimator.');
      if(doseResponse && !buildDoseResponseInitialVector(spec.initialValues)){
        return fail('4PL starting values require finite Bottom, Top, LogIC50 (or positive IC50), and HillSlope, with Top greater than Bottom.');
      }
    }
    const global = normalizeGroupedGlobalFitSpec(spec.globalFit, spec.parameters);
    if(global.error) return fail(global.error);
    if(!bounded && global.value?.enabled && global.value.sharedParameters.length){
      return fail('Shared-parameter fitting is not supported for this regression estimator.');
    }
    if(mode === 'doseResponse5pl') return regressionTools.prepare5PLFitSpec(spec);
    if(bounded){
      const error = validateBoundedParameterSpec(spec, parameterNames);
      if(error) return fail(error);
    }
    return { ok: true, value: spec };
  };

  const resolveParamIndex = (key, labels) => {
    if(Number.isInteger(key)){
      return key;
    }
    if(typeof key === 'string' && key.trim()){
      const numeric = Number(key);
      if(Number.isInteger(numeric)){
        return numeric;
      }
      const normalized = key.trim().toLowerCase();
      const index = Array.isArray(labels)
        ? labels.findIndex(label => String(label || '').trim().toLowerCase() === normalized)
        : -1;
      if(index >= 0){
        return index;
      }
    }
    return -1;
  };

  const isFiniteParameterValue = value => (typeof value === 'number'
    || (typeof value === 'string' && value.trim() !== '')) && Number.isFinite(Number(value));

  const validateBoundedParameterSpec = (spec, labels) => {
    const numeric = value => value == null || isFiniteParameterValue(value);
    const flag = value => value == null || typeof value === 'boolean';
    const ruleFields = new Set(['initial','value','lower','upper','fixed','shared','share','global']);
    const rule = value => value != null && typeof value === 'object' && !Array.isArray(value)
      && Object.keys(value).every(key => ruleFields.has(key))
      && ['initial','value','lower','upper'].every(key => numeric(value[key]))
      && flag(value.fixed)
      && !(value.initial != null && value.value != null && Number(value.initial) !== Number(value.value));
    const validators = { initialValues: numeric, fixedParameters: flag, parameters: rule };
    for(const [field, validate] of Object.entries(validators)){
      const entries = spec[field];
      if(entries == null) continue;
      if(typeof entries !== 'object') return field + ' must contain parameter-indexed values.';
      const used = new Set();
      for(const [key, value] of Object.entries(entries)){
        const index = resolveParamIndex(key, labels);
        if(index < 0 || index >= labels.length) return 'Unknown parameter in ' + field + ': ' + key + '.';
        if(used.has(index)) return 'Duplicate parameter in ' + field + ': ' + labels[index] + '.';
        if(!validate(value)) return 'Invalid value in ' + field + ' for ' + labels[index] + '.';
        used.add(index);
      }
    }
    if(spec.bounds != null){
      const bounds = spec.bounds;
      if(typeof bounds !== 'object' || Array.isArray(bounds)
        || Object.keys(bounds).some(key => key !== 'lower' && key !== 'upper')) return 'Bounds must contain lower and/or upper vectors.';
      for(const key of ['lower','upper']){
        const values = bounds[key];
        if(values != null && (!Array.isArray(values) || values.length > labels.length || !values.every(numeric))){
          return 'Invalid ' + key + ' bounds.';
        }
      }
    }
    return null;
  };

  const applyFitSpecToParameters = ({ initial, bounds, paramLabels, fitSpec }) => {
    const init = Array.isArray(initial) ? initial.slice() : [];
    const lower = Array.isArray(bounds?.lower) ? bounds.lower.slice() : new Array(init.length).fill(-Infinity);
    const upper = Array.isArray(bounds?.upper) ? bounds.upper.slice() : new Array(init.length).fill(Infinity);
    const fixedMask = new Array(init.length).fill(false);
    const raw = fitSpec?.raw && typeof fitSpec.raw === 'object' ? fitSpec.raw : {};

    if(Array.isArray(raw.initialValues)){
      raw.initialValues.forEach((value, idx) => {
        if(idx < init.length && isFiniteParameterValue(value)){
          init[idx] = Number(value);
        }
      });
    }else if(raw.initialValues && typeof raw.initialValues === 'object'){
      Object.keys(raw.initialValues).forEach(key => {
        const index = resolveParamIndex(key, paramLabels);
        const value = Number(raw.initialValues[key]);
        if(index >= 0 && index < init.length && isFiniteParameterValue(raw.initialValues[key])){
          init[index] = value;
        }
      });
    }

    const boundsRaw = raw.bounds && typeof raw.bounds === 'object' ? raw.bounds : null;
    if(boundsRaw){
      if(Array.isArray(boundsRaw.lower)){
        boundsRaw.lower.forEach((value, idx) => {
          const parsed = Number(value);
          if(idx < lower.length && isFiniteParameterValue(value)){
            lower[idx] = Math.max(lower[idx], parsed);
          }
        });
      }
      if(Array.isArray(boundsRaw.upper)){
        boundsRaw.upper.forEach((value, idx) => {
          const parsed = Number(value);
          if(idx < upper.length && isFiniteParameterValue(value)){
            upper[idx] = Math.min(upper[idx], parsed);
          }
        });
      }
    }

    const fixedRaw = raw.fixedParameters;
    if(Array.isArray(fixedRaw)){
      fixedRaw.forEach((isFixed, idx) => {
        if(idx < fixedMask.length){
          fixedMask[idx] = !!isFixed;
        }
      });
    }else if(fixedRaw && typeof fixedRaw === 'object'){
      Object.keys(fixedRaw).forEach(key => {
        const index = resolveParamIndex(key, paramLabels);
        if(index >= 0 && index < fixedMask.length){
          fixedMask[index] = !!fixedRaw[key];
        }
      });
    }

    const parametersRaw = raw.parameters && typeof raw.parameters === 'object' ? raw.parameters : null;
    if(parametersRaw){
      Object.keys(parametersRaw).forEach(key => {
        const index = resolveParamIndex(key, paramLabels);
        const entry = parametersRaw[key];
        if(index < 0 || index >= init.length || !entry || typeof entry !== 'object'){
          return;
        }
        const initialValue = Number(entry.initial ?? entry.value);
        if(isFiniteParameterValue(entry.initial ?? entry.value)){
          init[index] = initialValue;
        }
        const lo = Number(entry.lower);
        const hi = Number(entry.upper);
        if(isFiniteParameterValue(entry.lower)){
          lower[index] = Math.max(lower[index], lo);
        }
        if(isFiniteParameterValue(entry.upper)){
          upper[index] = Math.min(upper[index], hi);
        }
        if(typeof entry.fixed === 'boolean'){
          fixedMask[index] = entry.fixed;
        }
      });
    }

    for(let i = 0; i < init.length; i++){
      if(lower[i] > upper[i]) return null;
      if(fixedMask[i] && (init[i] < lower[i] || init[i] > upper[i])) return null;
      init[i] = Math.max(lower[i], Math.min(upper[i], init[i]));
      if(Number.isFinite(lower[i]) && lower[i] === upper[i]) fixedMask[i] = true;
      if(fixedMask[i]){
        lower[i] = init[i];
        upper[i] = init[i];
      }
    }

    return {
      initial: init,
      bounds: { lower, upper },
      fixedMask
    };
  };

  const appendModelWarning = (model, message) => {
    if(!model || !message){
      return;
    }
    const warnings = Array.isArray(model.warnings) ? model.warnings : [];
    if(!warnings.includes(message)){
      warnings.push(message);
    }
    model.warnings = warnings;
  };

  const addRegressionStabilityWarnings = (model) => {
    if(!model || typeof model !== 'object'){
      return model;
    }
    const metrics = model.metrics || {};
    const sampleSize = Number(metrics.sampleSize);
    const predictors = Number(metrics.predictors);
    const parameterCount = metrics.parameterCount ?? (Number.isFinite(predictors) ? predictors + 1 : NaN);
    if(Number.isFinite(sampleSize) && Number.isFinite(parameterCount) && sampleSize <= parameterCount){
      appendModelWarning(model, 'Model may be over-parameterized for the available sample size.');
    }
    const coeffs = Array.isArray(model.coefficients) ? model.coefficients : [];
    const largeCoeff = coeffs.find(value => Number.isFinite(value) && Math.abs(value) > 1e9);
    const numericalBasis = model.summary?.numericalBasis;
    const scaledBasisCondition = Number(numericalBasis?.conditionNumber ?? metrics.conditionNumber);
    const usesStableScaledBasis = numericalBasis?.kind === 'centered-scaled-polynomial'
      && Number.isFinite(scaledBasisCondition)
      && scaledBasisCondition < 1e8;
    if(Number.isFinite(largeCoeff) && !usesStableScaledBasis){
      appendModelWarning(model, 'Large coefficient magnitudes detected; model may be numerically unstable.');
    }
    const nonFiniteCoeff = coeffs.find(value => !Number.isFinite(value));
    if(!model.diagnosticOnly && typeof nonFiniteCoeff !== 'undefined'){
      appendModelWarning(model, 'Non-finite coefficient estimates detected.');
    }
    if(Number.isFinite(metrics.r2) && (metrics.r2 > 1.000001 || metrics.r2 < -0.000001)){
      appendModelWarning(model, 'R² is outside the expected range; verify model assumptions.');
    }
    if(Array.isArray(model.predictions)){
      const invalidPredictionCount = model.predictions.reduce((count, value) => count + (Number.isFinite(value) ? 0 : 1), 0);
      if(invalidPredictionCount > 0){
        appendModelWarning(model, `Detected ${invalidPredictionCount} non-finite fitted values.`);
      }
    }
    if(model.intervals?.summary){
      const summary = model.intervals.summary;
      const ciSpan = Number(summary.ciMax) - Number(summary.ciMin);
      const piSpan = Number(summary.piMax) - Number(summary.piMin);
      if(Number.isFinite(ciSpan) && Number.isFinite(piSpan) && piSpan > 0 && ciSpan > (piSpan * 1.2)){
        appendModelWarning(model, 'Confidence interval span appears unusually wide relative to prediction interval span.');
      }
    }
    if(model.domain && typeof model.predict === 'function'){
      const minX = Number(model.domain.minX);
      const maxX = Number(model.domain.maxX);
      if(Number.isFinite(minX) && Number.isFinite(maxX) && minX !== maxX){
        const yMin = model.predict(minX);
        const yMax = model.predict(maxX);
        if(!Number.isFinite(yMin) || !Number.isFinite(yMax)){
          appendModelWarning(model, 'Model produced non-finite predictions at the fitted domain boundaries.');
        }
      }
    }
    return model;
  };

  const resolveModelParameterCount = (model) => {
    const count = model?.metrics?.parameterCount;
    if(Number.isSafeInteger(count) && count >= 0) return count;
    if(Array.isArray(model?.coefficients) && model.coefficients.length){
      return model.coefficients.length;
    }
    const predictors = Number(model?.metrics?.predictors);
    if(Number.isFinite(predictors)){
      return Math.max(1, Math.round(predictors) + 1);
    }
    return null;
  };

  regressionTools.resolveModelParameterCount = resolveModelParameterCount;

  // The domain describes the equation, not an optimizer search window.
  // Strictly positive coordinates use the smallest representable positive
  // value as the closed numerical endpoint; no finite scientific upper cap.
  const sigmoidModelBounds = mode => {
    const positive=Number.MIN_VALUE;
    switch(mode){
      case 'doseResponse3pl': return {lower:[-Infinity,-Infinity,-Infinity],upper:[Infinity,Infinity,Infinity]};
      case 'doseResponse5pl': return {lower:[-Infinity,-Infinity,-Infinity,-Infinity,positive],upper:[Infinity,Infinity,Infinity,Infinity,Infinity]};
      case 'bindingCompetitive': return {lower:[-Infinity,-Infinity,positive,positive],upper:[Infinity,Infinity,Infinity,Infinity]};
      case 'enzymeKineticsInhibition': return {lower:[-Infinity,positive,positive,-Infinity],upper:[Infinity,Infinity,Infinity,Infinity]};
      default: throw new Error('Unknown sigmoid model domain.');
    }
  };

  // Stable log(1+exp(z)) permits steep curves and large positive asymmetry
  // without clipping the physical slope or raising an overflowing base.
  const softplus = z => Math.max(z,0)+Math.log1p(Math.exp(-Math.abs(z)));
  const sigmoidFraction = (z,asymmetry=1) =>
    asymmetry>0&&Number.isFinite(asymmetry)?Math.exp(-asymmetry*softplus(z)):NaN;
  const inhibitionFraction = (x,ic50,hill) => {
    if(!(x>=0)||!(ic50>0)||!(hill>0)) return NaN;
    return x===0?1:sigmoidFraction(hill*(Math.log(x)-Math.log(ic50)));
  };

  // Initialization uses the same weighted means at distinct X coordinates
  // for raw replicates and entered moments. Sorting is confined to the seed;
  // the actual objective and row-aligned residuals retain source order.
  const sigmoidSeedGeometry = (points,frequencySample,logX=false) => {
    const cells=new Map();
    points.forEach(({x,y},i)=>{
      if(logX&&x<0) return;
      const weight=frequencySample?.frequencies[i]??1;
      const key=logX?Math.log10(x):x;
      const cell=cells.get(key)||{x:key,y:0,n:0};
      const n=cell.n+weight;
      cell.y=cell.n?cell.y*(cell.n/n)+y*(weight/n):y;
      cell.n=n;
      cells.set(key,cell);
    });
    const rows=[...cells.values()].sort((a,b)=>a.x-b.x);
    const finiteRows=rows.filter(row=>Number.isFinite(row.x));
    if(finiteRows.length<2) return null;
    const min=rows.reduce((v,p)=>Math.min(v,p.y),Infinity);
    const max=rows.reduce((v,p)=>Math.max(v,p.y),-Infinity);
    const mid=min/2+max/2;
    const center=finiteRows.reduce((best,p)=>Math.abs(p.y-mid)<Math.abs(best.y-mid)?p:best,finiteRows[0]).x;
    const edgeCount=Math.max(1,Math.floor(rows.length/4));
    const average=entries=>entries.reduce((sum,p)=>sum+p.y/entries.length,0);
    const direction=average(rows.slice(-edgeCount))>average(rows.slice(0,edgeCount))?1:-1;
    const width=finiteRows[finiteRows.length-1].x-finiteRows[0].x;
    if(!(width>0)||!Number.isFinite(width)) return null;
    return {min,max,center,direction,slope:4/width,steepSlope:12/width};
  };

  const sigmoidInitialCandidates = (mode,points,frequencySample) => {
    const inhibition=mode==='bindingCompetitive'||mode==='enzymeKineticsInhibition';
    const seed=sigmoidSeedGeometry(points,frequencySample,inhibition);
    if(!seed) return [];
    const {min,max,center,direction,slope,steepSlope}=seed;
    if(mode==='doseResponse3pl'){
      const top=Math.abs(min)>Math.abs(max)?min:max;
      const sign=direction*(top<0?-1:1);
      return [[top,center,sign*slope],[top,center,sign*steepSlope],[top,center,-sign*slope]];
    }
    if(mode==='doseResponse5pl') return [
      [min,max,center,direction*slope,1],
      [min,max,center,direction*steepSlope,1],
      [min,max,center,direction*slope,.5],
      [min,max,center,direction*slope,2],
      [max,min,center,-direction*slope,1]
    ];
    const ic50=concentrationFromLog10(center);
    // For concentration-domain models the positive Hill parameter multiplies
    // ln(x/IC50), and log10 coordinate widths have the same Hill scaling.
    const plateauHigh=direction<0?max:min;
    const plateauLow=direction<0?min:max;
    const vector=h=>mode==='bindingCompetitive'
      ?[plateauHigh,plateauLow,ic50,h]:[plateauHigh-plateauLow,ic50,h,plateauLow];
    return [vector(slope),vector(steepSlope),vector(1)];
  };

  // Fit every distinct admitted automatic start under one objective.
  // Explicit starting coordinates are never overwritten by another start.
  // An implicit fixed value is resolved from the primary seed exactly once.
  const selectNonlinearFit = ({points,spec,fitSpec,method,options,frequencySample}) => {
    const seeds=spec.initialCandidates?spec.initialCandidates(points,frequencySample):
      [spec.initial(frequencySample?points.slice().sort((a,b)=>a.x-b.x):points,options)];
    if(!seeds.length||!seeds[0]?.every(Number.isFinite)) return null;
    const baseBounds=spec.bounds?spec.bounds(points,options):null;
    const constrain=initial=>applyFitSpecToParameters({initial,bounds:baseBounds,paramLabels:spec.paramLabels||[],fitSpec});
    const primary=constrain(seeds[0]);
    if(!primary) return null;
    const seen=new Set();
    let best=null;
    let lowest=null;
    const parameterScales=nonlinearParameterScales(points,spec.paramLabels);
    const fitOptions=spec.initialCandidates&&method!=='huber'
      ? {...options,tolerance:options?.tolerance??1e-10}:options;
    const run=initial=>fitNonlinearLeastSquares({points,initialParams:initial,predictFromParams:spec.predict,
      bounds:primary.bounds,fixedMask:primary.fixedMask,method,options:fitOptions,frequencySample,parameterScales});
    const usable=fit=>Number.isFinite(fit?.objectiveSse)&&fit.params?.every(Number.isFinite);
    const improves=(a,b)=>!b||b.objectiveSse-a.objectiveSse>
      Math.max(Number.MIN_VALUE,Math.abs(b.objectiveSse)*1e-10);
    // Huber's changing IRLS surrogate is not a common objective for ranking
    // independent candidates; retain its single explicitly admitted start.
    const candidates=method==='huber'?seeds.slice(0,1):seeds;
    for(const seed of candidates){
      if(!seed.every(Number.isFinite)) continue;
      const candidate=constrain(seed);
      if(!candidate) continue;
      const initial=candidate.initial.map((value,i)=>primary.fixedMask[i]?primary.initial[i]:value);
      const key=JSON.stringify(initial);
      if(seen.has(key)) continue;
      seen.add(key);
      const fit=run(initial);
      if(!usable(fit)) continue;
      if(improves(fit,lowest)) lowest=fit;
      // Retain the first orientation on numerically equivalent fits.
      // Compare the variable objective, not the within-cell constant.
      if(fit.converged&&improves(fit,best)) best=fit;
    }
    // A lower observed objective disproves an apparently converged solution.
    // Refit from that actual candidate; never promote an inferior stationary
    // point simply because another start exhausted its iteration budget.
    if(spec.initialCandidates&&method!=='huber'&&lowest&&improves(lowest,best)){
      const refined=run(lowest.params);
      if(!usable(refined)||!refined.converged||improves(lowest,refined)) return null;
      best=refined;
    }
    if(!best) return null;
    const index=best.inference?.activeBoundIndex;
    const side=best.inference?.activeBoundSide;
    // A domain endpoint is not an explicit user-constrained estimate.
    // Summary and raw fits must not admit a spurious unrestricted optimum.
    if(side&&baseBounds&&primary.bounds[side][index]===baseBounds[side][index]) return null;
    return {fit:best,constrained:primary};
  };

  const buildNonlinearModel = ({ points, domain, alpha, method, options, spec, frequencySample }) => {
    const yVals = points.map(pt => pt.y);

    const yMean = jStatLib.mean(yVals);
    const sst = frequencySample ? frequencySample.sst
      : yVals.reduce((sum,val)=>sum + Math.pow(val - yMean, 2), 0);
    const fitSpec = normalizeFitSpec(options);
    const selected=selectNonlinearFit({points,spec,fitSpec,method,options,frequencySample});
    if(!selected) return null;
    const {fit,constrained}=selected;
    if(!Array.isArray(fit.params)||!fit.params.length||!Number.isFinite(fit.sse)) return null;
    const coefficientInfo = buildNonlinearCoefficientStats({
      params: fit.params,
      inference: fit.inference,
      alpha,
      termLabels: spec.paramLabels,
      fixedMask: constrained.fixedMask
    });
    const profileRequested = fitSpec.raw?.parameterConfidenceMethod === 'profile-likelihood';
    const profileLikelihood = profileRequested
      ? (String(method || 'ols').toLowerCase() === 'ols'
        ? computeNonlinearProfileLikelihood({
            points, fit, predictFromParams: spec.predict,
            bounds: constrained.bounds, fixedMask: constrained.fixedMask,
            alpha, labels: spec.paramLabels, frequencySample
          })
        : { method:'extra-sum-of-squares-F', available:false, parameters:[],
            reason:'Profile-likelihood intervals require ordinary least squares.' })
      : null;
    if(profileRequested){
      coefficientInfo.stats.forEach(row => {
        const profile=profileLikelihood?.parameters?.find(entry=>entry.term===row.term);
        row.ciLow = profile?.lowerStatus === 'ok' ? profile.lower : NaN;
        row.ciHigh = profile?.upperStatus === 'ok' ? profile.upper : NaN;
        row.confidenceMethod = 'profile-likelihood';
        row.confidenceStatus = profile ? `${profile.lowerStatus}/${profile.upperStatus}` : 'unavailable';
        if(row.fixed) row.confidenceStatus='fixed';
        else if(row.confidenceStatus!=='ok/ok'){
          row.estimateStatus='representative';
          row.standardError=NaN;
        }else delete row.estimateStatus;
      });
    }
    const intervalInfo = buildNonlinearIntervals({
      params: fit.params,
      predictFromParams: spec.predict,
      covariance: coefficientInfo.covariance,
      sigmaSq: coefficientInfo.sigmaSq,
      tCritical: coefficientInfo.tCritical,
      domain,parameterScales:fit.parameterScales,parameterGradient:spec.parameterGradient
    });
    const sse=frequencySample?fit.sse:fit.residuals.reduce((sum,value)=>sum+value*value,0);
    const r2=sst>0&&Number.isFinite(sst)&&Number.isFinite(sse)?1-sse/sst:NaN;
    const parameterCount = fit.freeParameterCount;
    const observationCount = frequencySample?.n ?? points.length;
    const residualDf = observationCount - parameterCount;
    const frequencyDiagnostics = frequencySample ? summarizeFrequencyResiduals(points, fit.predictions, frequencySample.n) : null;
    const summary = spec.summary(fit.params);
    if(coefficientInfo.stats.some(row=>row.estimateStatus==='representative'
      &&row.term===summary?.primaryParameter?.label)) summary.primaryParameter=null;
    if(profileLikelihood && (spec.mode === 'onePhaseDecay' || spec.mode === 'onePhaseAssociation')){
      const rate = profileLikelihood.parameters.find(entry => entry.term === 'K');
      profileLikelihood.derived = [];
      if(rate?.lowerStatus === 'ok' && rate?.upperStatus === 'ok'
        && rate.lower > 0 && rate.upper > rate.lower){
        profileLikelihood.derived.push(
          { term: 'Half Life', estimate: Math.LN2 / fit.params[2],
            lower: Math.LN2 / rate.upper, upper: Math.LN2 / rate.lower },
          { term: 'Tau', estimate: 1 / fit.params[2],
            lower: 1 / rate.upper, upper: 1 / rate.lower }
        );
      }
      // Span is a difference of TWO fitted parameters, so it cannot be
      // profiled by transforming either marginal interval. Do not invent it.
    }
    const warnings = [];
    if(!fit.converged){
      warnings.push('Optimization did not converge; parameter inference was suppressed.');
    }
    if(!fit.inference?.available && fit.inference?.reason){
      warnings.push(`Coefficient standard errors, confidence intervals, and p-values were suppressed: ${fit.inference.reason}`);
    }
    if(method && String(method).toLowerCase() !== 'ols'){
      warnings.push(method==='huber'?'Huber M-estimate; descriptive SSE and R² use original residuals.':'Relative inverse variance weighting (1/y^2); weights are normalized by their maximum. Descriptive SSE and R² use original residuals.');
    }
    if(Array.isArray(constrained.fixedMask) && constrained.fixedMask.some(Boolean)){
      warnings.push('One or more parameters were fixed during fitting.');
    }
    if(profileRequested && profileLikelihood?.status !== 'complete'){
      warnings.push(`Profile-likelihood intervals ${profileLikelihood?.status || 'unavailable'}: ${profileLikelihood?.reason || 'Some confidence limits were not established.'}`);
    }
    return {
      mode: spec.mode,
      coefficients: fit.params.slice(),
      fittedParameterNames: spec.paramLabels.slice(),
      freeParameterNames: fit.freeIndices.map(index => spec.paramLabels[index]),
      domain,
      metrics: {
        sampleSize: observationCount,
        parameterCount,
        residualDf,
        converged:fit.converged===true,
        // A nonlinear model need not contain an intercept. Its estimated
        // coefficients are not a linear-model omnibus-F predictor count.
        predictors: NaN,
        syx:String(method||'ols').toLowerCase()==='ols'&&residualDf>0?Math.sqrt(sse/residualDf):NaN,
        ...(frequencySample ? {summaryPointCount:points.length,distinctXCount:frequencySample.distinctX,
          degreesOfFreedom:residualDf}:{}),
        sse,
        weightedSSE:fit.sse,
        sst,
        r2,
        adjR2: frequencySample || method!=='ols' || residualDf <= 0 ? NaN
          : 1 - (1 - r2) * ((observationCount - 1) / residualDf),
        rmse: Math.sqrt(sse / Math.max(observationCount, 1)),
        mae: frequencySample ? NaN : fit.residuals.reduce((sum,val)=>sum + Math.abs(val),0) / Math.max(points.length, 1),
        iterations: fit.iterations,
        inferenceAvailable: !!fit.inference?.available,
        conditionNumber: Number(fit.inference?.conditionNumber)
      },
      residuals: frequencyDiagnostics || summarizeResiduals(fit.residuals),
      predictions: fit.predictions.slice(),
      predict: x => spec.predict(fit.params, x),
      diagnostics: {
        inferenceAvailable: !!fit.inference?.available,
        inferenceReason: fit.inference?.reason || null,
        parameterIdentification:fit.inference?.parameterIdentification||'not-assessed',
        jacobianRank: Number(fit.inference?.rank),
        conditionNumber: Number(fit.inference?.conditionNumber)
      },
      coefficientStats: coefficientInfo.stats,
      coefficientCovariance: coefficientInfo.covariance,
      ...(profileRequested ? { profileLikelihood } : {}),
      intervals: intervalInfo&&(!profileRequested||profileLikelihood?.status==='complete') ? {
        alpha,
        tCritical: coefficientInfo.tCritical,
        degreesOfFreedom: coefficientInfo.dof,
        samples: intervalInfo.samples,
        summary: intervalInfo.summary
      } : null,
      summary,
      warnings
    };
  };

  const computeGaussianModel = ({ points, alpha, domain, method, options, frequencySample }) => {
    const spec = {
      mode: 'gaussian',
      paramLabels: MODEL_INDEX.gaussian.boundedParameters,
      initial: (list) => {
        const ys = list.map(pt => pt.y);
        const xs = list.map(pt => pt.x);
        const minY = Math.min(...ys);
        const maxY = Math.max(...ys);
        const maxIdx = ys.indexOf(maxY);
        const center = maxIdx >= 0 ? xs[maxIdx] : jStatLib.mean(xs);
        const sigma = Math.max((Math.max(...xs) - Math.min(...xs)) / 6, 1e-3);
        return [minY, maxY - minY, center, sigma];
      },
      bounds: () => ({ lower: [-Infinity, -Infinity, -Infinity, 1e-9], upper: [Infinity, Infinity, Infinity, Infinity] }),
      predict: (params, x) => {
        const baseline = params[0];
        const amplitude = params[1];
        const center = params[2];
        const sigma = clampPositive(params[3], 1e-9);
        const z = (x - center) / sigma;
        return baseline + amplitude * Math.exp(-0.5 * z * z);
      },
      summary: (params) => ({
        intercept: params[0],
        slope: params[1],
        equation: 'y = Baseline + Amplitude exp[−(x − Center)²/(2σ²)]',
        parameters: {
          Baseline: params[0],
          Amplitude: params[1],
          Center: params[2],
          Sigma: params[3]
        },
        primaryParameter: { label: 'Center', value: params[2] }
      })
    };
    return buildNonlinearModel({ points, domain, alpha, method, options, spec, frequencySample });
  };

  const computeOnePhaseAssociationModel = ({ points, alpha, domain, method, options, frequencySample }) => {
    const spec = {
      mode: 'onePhaseAssociation',
      paramLabels: MODEL_INDEX.onePhaseAssociation.boundedParameters,
      initial: (list) => {
        const xs = list.map(pt => pt.x);
        const ys = list.map(pt => pt.y);
        const xRange = Math.max(1e-6, Math.max(...xs) - Math.min(...xs));
        return [ys[0], ys[ys.length - 1], 1 / xRange];
      },
      bounds: () => ({ lower: [-Infinity, -Infinity, 1e-9], upper: [Infinity, Infinity, Infinity] }),
      predict: (params, x) => {
        const y0 = params[0];
        const plateau = params[1];
        const k = clampPositive(params[2], 1e-9);
        return y0 + (plateau - y0) * (1 - Math.exp(-k * x));
      },
      summary: (params) => ({
        intercept: params[0],
        slope: params[2],
        equation: 'y = Y₀ + (Plateau − Y₀)[1 − exp(−Kx)]',
        parameters: { Y0: params[0], Plateau: params[1], K: params[2] },
        primaryParameter: { label: 'K', value: params[2] }
      })
    };
    return buildNonlinearModel({ points, domain, alpha, method, options, spec, frequencySample });
  };

  const computeOnePhaseDecayModel = ({ points, alpha, domain, method, options, frequencySample }) => {
    const spec = {
      mode: 'onePhaseDecay',
      paramLabels: MODEL_INDEX.onePhaseDecay.boundedParameters,
      initial: (list) => {
        const xs = list.map(pt => pt.x);
        const ys = list.map(pt => pt.y);
        const xRange = Math.max(1e-6, Math.max(...xs) - Math.min(...xs));
        return [ys[0], ys[ys.length - 1], 1 / xRange];
      },
      bounds: () => ({ lower: [-Infinity, -Infinity, 1e-9], upper: [Infinity, Infinity, Infinity] }),
      predict: (params, x) => {
        const y0 = params[0];
        const plateau = params[1];
        const k = clampPositive(params[2], 1e-9);
        return plateau + (y0 - plateau) * Math.exp(-k * x);
      },
      summary: (params) => ({
        intercept: params[0],
        slope: params[2],
        equation: 'y = Plateau + (Y₀ − Plateau) exp(−Kx)',
        parameters: { Y0: params[0], Plateau: params[1], K: params[2] },
        primaryParameter: { label: 'K', value: params[2] }
      })
    };
    return buildNonlinearModel({ points, domain, alpha, method, options, spec, frequencySample });
  };

  const computeGompertzModel = ({ points, alpha, domain, method, options, frequencySample }) => {
    const spec = {
      mode: 'gompertz',
      paramLabels: MODEL_INDEX.gompertz.boundedParameters,
      initial: (list) => {
        const xs = list.map(pt => pt.x);
        const ys = list.map(pt => pt.y);
        const lower = Math.min(...ys);
        const upper = Math.max(...ys);
        const k = 1 / Math.max(1e-6, Math.max(...xs) - Math.min(...xs));
        return [lower, upper, k, jStatLib.mean(xs)];
      },
      bounds: () => ({ lower: [-Infinity, -Infinity, 1e-9, -Infinity], upper: [Infinity, Infinity, Infinity, Infinity] }),
      predict: (params, x) => {
        const lower = params[0];
        const upper = params[1];
        const k = clampPositive(params[2], 1e-9);
        const x0 = params[3];
        const span = upper - lower;
        return lower + span * Math.exp(-Math.exp(-k * (x - x0)));
      },
      summary: (params) => ({
        intercept: params[0],
        slope: params[2],
        equation: 'y = Lower + (Upper − Lower) exp(−exp[−K(x − X₀)])',
        parameters: { Lower: params[0], Upper: params[1], K: params[2], X0: params[3] },
        primaryParameter: { label: 'K', value: params[2] }
      })
    };
    return buildNonlinearModel({ points, domain, alpha, method, options, spec, frequencySample });
  };

  const computeBindingSaturationModel = ({ points, alpha, domain, method, options, frequencySample }) => {
    const spec = {
      mode: 'bindingSaturation',
      paramLabels: MODEL_INDEX.bindingSaturation.boundedParameters,
      initial: (list) => {
        const xs = list.map(pt => pt.x);
        const ys = list.map(pt => pt.y);
        const maxY = Math.max(...ys);
        const medianX = xs.slice().sort((a,b)=>a-b)[Math.floor(xs.length / 2)] || 1;
        return [maxY, Math.max(1e-6, medianX), 0];
      },
      bounds: () => ({ lower: [0, 1e-12, -Infinity], upper: [Infinity, Infinity, Infinity] }),
      predict: (params, x) => {
        const bmax = params[0];
        const kd = clampPositive(params[1], 1e-12);
        const ns = params[2];
        return (bmax * x) / (kd + x) + (ns * x);
      },
      summary: (params) => ({
        intercept: 0,
        slope: params[2],
        equation: 'y = Bmax x/(Kd + x) + NS x',
        parameters: { Bmax: params[0], Kd: params[1], NS: params[2] },
        primaryParameter: { label: 'Kd', value: params[1] }
      })
    };
    return buildNonlinearModel({ points, domain, alpha, method, options, spec, frequencySample });
  };

  const computeBindingCompetitiveModel = ({ points, alpha, domain, method, options, frequencySample }) => {
    const spec = {
      mode: 'bindingCompetitive',
      paramLabels: MODEL_INDEX.bindingCompetitive.boundedParameters,
      initialCandidates:(list,frequency)=>sigmoidInitialCandidates('bindingCompetitive',list,frequency),
      bounds:()=>sigmoidModelBounds('bindingCompetitive'),
      predict:([top,bottom,ic50,hill],x)=>bottom+(top-bottom)*inhibitionFraction(x,ic50,hill),
      summary: (params) => ({
        intercept: params[1],
        slope: -params[3],
        equation: 'y = Bottom + (Top − Bottom)/[1 + exp(HillSlope ln(x/IC50))]',
        parameters: { Top: params[0], Bottom: params[1], IC50: params[2], HillSlope: params[3] },
        primaryParameter: { label: 'IC50', value: params[2] }
      })
    };
    return buildNonlinearModel({ points, domain, alpha, method, options, spec, frequencySample });
  };

  const computeEnzymeKineticsSubstrateModel = ({ points, alpha, domain, method, options, frequencySample }) => {
    const spec = {
      mode: 'enzymeKineticsSubstrate',
      paramLabels: MODEL_INDEX.enzymeKineticsSubstrate.boundedParameters,
      initial: (list) => {
        const ys = list.map(pt => pt.y);
        const xs = list.map(pt => pt.x);
        const sortedX = xs.slice().sort((a,b)=>a-b);
        const midX = sortedX[Math.floor(sortedX.length / 2)] || 1;
        return [Math.max(...ys), Math.max(1e-6, midX), Math.min(...ys) * 0.05];
      },
      bounds: () => ({ lower: [0, 1e-12, -Infinity], upper: [Infinity, Infinity, Infinity] }),
      predict: (params, x) => {
        const vmax = params[0];
        const km = clampPositive(params[1], 1e-12);
        const baseline = params[2];
        return baseline + (vmax * Math.max(0, x)) / (km + Math.max(0, x));
      },
      summary: (params) => ({
        intercept: params[2],
        slope: params[0],
        equation: 'v = Baseline + Vmax[S]/(Km + [S])',
        parameters: { Vmax: params[0], Km: params[1], Baseline: params[2] },
        primaryParameter: { label: 'Km', value: params[1] }
      })
    };
    return buildNonlinearModel({ points, domain, alpha, method, options, spec, frequencySample });
  };

  const computeEnzymeKineticsInhibitionModel = ({ points, alpha, domain, method, options, frequencySample }) => {
    const spec = {
      mode: 'enzymeKineticsInhibition',
      paramLabels: MODEL_INDEX.enzymeKineticsInhibition.boundedParameters,
      initialCandidates:(list,frequency)=>sigmoidInitialCandidates('enzymeKineticsInhibition',list,frequency),
      bounds:()=>sigmoidModelBounds('enzymeKineticsInhibition'),
      predict:([vmax,ic50,hill,baseline],x)=>baseline+vmax*inhibitionFraction(x,ic50,hill),
      summary: (params) => ({
        intercept: params[3],
        slope: -params[2],
        equation: 'v = Baseline + Vmax/[1 + exp(HillSlope ln([I]/IC50))]',
        parameters: { Vmax: params[0], IC50: params[1], HillSlope: params[2], Baseline: params[3] },
        primaryParameter: { label: 'IC50', value: params[1] }
      })
    };
    return buildNonlinearModel({ points, domain, alpha, method, options, spec, frequencySample });
  };

  const computeDoseResponse3PLModel = ({ points, alpha, domain, method, options, frequencySample }) => {
    const spec = {
      mode: 'doseResponse3pl',
      paramLabels: MODEL_INDEX.doseResponse3pl.boundedParameters,
      initialCandidates:(list,frequency)=>sigmoidInitialCandidates('doseResponse3pl',list,frequency),
      bounds:()=>sigmoidModelBounds('doseResponse3pl'),
      predict:([top,logIC50,hill],x)=>top*sigmoidFraction(Math.LN10*(logIC50-x)*hill),
      summary: (params) => {
        const ic50 = concentrationFromLog10(params[1]);
        return {
          intercept: 0,
          slope: params[2],
          equation: 'y = Top/[1 + exp(ln(10) × (LogIC50 − x) × HillSlope)]',
          parameters: { Bottom: 0, Top: params[0], LogIC50: params[1], IC50: ic50, HillSlope: params[2] },
          primaryParameter: { label: 'IC50', value: ic50 }
        };
      }
    };
    const model=buildNonlinearModel({ points, domain, alpha, method, options, spec, frequencySample });
    if(!model) return null;
    const source=model.coefficientStats.find(row=>row.term==='LogIC50');
    if(!source) return model;
    const derived=deriveConcentrationRow(source);
    model.coefficientStats.push(derived);
    appendConcentrationProfile(model.profileLikelihood,derived);
    if(derived.estimateStatus==='representative'||!Number.isFinite(derived.estimate)){
      model.summary.primaryParameter=null;
    }
    if(!Number.isFinite(derived.estimate)||derived.confidenceStatus?.includes('not-representable')){
      appendModelWarning(model,'Derived IC50 or its confidence limits are outside the representable numeric range; use LogIC50.');
    }
    return model;
  };

  const FIVE_PL_PARAMETER_NAMES = MODEL_INDEX.doseResponse5pl.boundedParameters;
  const FIVE_PL_PARAMETER_SEMANTICS = '5pl-location-v1';
  regressionTools.fivePLParameterSemantics = FIVE_PL_PARAMETER_SEMANTICS;
  regressionTools.describeParameterSemantics = mode => mode === 'doseResponse5pl'
    ? '5PL uses log10 concentrations. LogLocation is fitted; LogIC50 and IC50 are derived half-response concentrations. Derived Wald limits use the joint fitted covariance.' : '';
  // Shared presentation contract: a numeric representative is not an
  // inferential estimate, and a missing endpoint is not numerical zero.
  regressionTools.formatParameterEstimate = (row, format) => {
    const value=format(row?.estimate);
    return Number.isFinite(row?.estimate)&&row.estimateStatus==='representative'
      ? value+' (representative)' : value;
  };
  regressionTools.formatProfileEndpoint = (value, status, format) => {
    if(status==='fixed') return 'Fixed';
    if(status==='ok'&&Number.isFinite(value)) return format(value);
    if(status==='unbounded') return 'Unbounded';
    if(status==='limit-not-bracketed') return 'Unresolved (not bracketed)';
    if(status==='boundary-before-threshold') return 'Unresolved (boundary reached)';
    if(status==='refit-failed') return 'Unresolved (refit failed)';
    if(status==='crossing-unresolved') return 'Unresolved (crossing)';
    if(status==='not-representable') return 'Outside numeric range';
    if(status==='zero-limit') return '0 (limit)';
    if(status==='joint-profile-unavailable') return 'Unavailable (joint profile required)';
    return 'Unresolved';
  };
  regressionTools.formatParameterLimit = (row, side, format) => {
    const value=side==='lower'?row?.ciLow:row?.ciHigh;
    if(row?.confidenceMethod!=='profile-likelihood') return format(value);
    const statuses=String(row.confidenceStatus||'').split('/');
    return regressionTools.formatProfileEndpoint(value,statuses.length===1?statuses[0]:statuses[side==='lower'?0:1],format);
  };
  regressionTools.parameterTestNotRequested = row =>
    ['wald','profile-likelihood'].includes(row?.confidenceMethod)
      && ![row.pValue,row.tStatistic,row.zStatistic,row.statistic].some(Number.isFinite);
  regressionTools.parameterDisplayLabel = row => `${row?.term || 'coefficient'}${row?.derived ? ' (derived)' : ''}`;

  // The original 5PL optimizer fitted a location, despite calling it
  // LogIC50. Migrate names, not values: changing the coordinate of a saved
  // initial value, fixed parameter or bound changes the model being fitted.
  // Canonical specifications cannot constrain derived half-response values.
  regressionTools.prepare5PLFitSpec = function prepare5PLFitSpec(spec = {}){
    const legacy = spec.parameterSemantics == null;
    const error = message => ({ ok: false, message });
    if(!legacy && spec.parameterSemantics !== FIVE_PL_PARAMETER_SEMANTICS){
      return error('Unknown 5PL parameter semantics.');
    }
    const next = { ...spec, parameterSemantics: FIVE_PL_PARAMETER_SEMANTICS };
    let migrated = false;
    const nameFor = (name, shared = false) => {
      const key = String(name).trim().toLowerCase();
      if(legacy && (key === 'logic50' || (shared && key === 'ic50'))){
        migrated = true;
        return 'LogLocation';
      }
      if(key === 'logic50' || key === 'ic50') return null;
      return FIVE_PL_PARAMETER_NAMES.find(label => label.toLowerCase() === key) || name;
    };
    const message = '5PL LogIC50 and IC50 are derived half-response quantities. Constrain or share LogLocation instead.';
    for(const field of ['initialValues', 'parameters', 'fixedParameters']){
      const values = spec[field];
      if(!values || typeof values !== 'object' || Array.isArray(values)) continue;
      const entries = new Map();
      for(const [name, value] of Object.entries(values)){
        const canonical = nameFor(name);
        if(canonical == null) return error(message);
        // Numeric parameter indices have always been supported. Index 2
        // and LogLocation identify the very same coordinate.
        const index = resolveParamIndex(canonical, FIVE_PL_PARAMETER_NAMES);
        const key = index >= 0 && index < FIVE_PL_PARAMETER_NAMES.length
          ? FIVE_PL_PARAMETER_NAMES[index] : canonical;
        if(entries.has(key)) return error(`Conflicting 5PL ${field} entries for ${key}.`);
        entries.set(key, value);
      }
      next[field] = Object.fromEntries(entries);
    }
    if(spec.globalFit != null){
      const globalSpec = normalizeGroupedGlobalFitSpec(spec.globalFit, next.parameters);
      if(globalSpec.error) return error(globalSpec.error);
      if(globalSpec.value){
        const names = globalSpec.value.sharedParameters.map(name => nameFor(name, true));
        if(names.some(name => name == null)) return error(message);
        next.globalFit = { ...globalSpec.value, sharedParameters: Array.from(new Set(names)) };
      }else{
        next.globalFit = { enabled: false };
      }
    }
    // Asymmetry is strictly positive by the equation. Validate constraints
    // against that same domain, rather than a finite optimizer search box.
    const parameterError = validateBoundedParameterSpec(next, FIVE_PL_PARAMETER_NAMES);
    if(parameterError) return error(parameterError);
    const asymmetryDomain = applyFitSpecToParameters({ initial: [0, 1, 0, -1, 1],
      bounds: sigmoidModelBounds('doseResponse5pl'),
      paramLabels: FIVE_PL_PARAMETER_NAMES, fitSpec: { raw: next } });
    if(!asymmetryDomain) return error('5PL parameter constraints conflict with each other or the model domain.');
    const lower = asymmetryDomain.bounds.lower[4], upper = asymmetryDomain.bounds.upper[4];
    if(!(lower > 0 && upper >= lower)) return error('5PL Asymmetry bounds must admit a strictly positive value.');
    if(spec.xScale != null && normalizeDoseResponseXScale(spec.xScale) !== 'log10') return error('5PL requires log10 concentrations as X.');
    return { ok: true, value: next, migrated };
  };

  // For response fraction q = 1/2, (1+10^((L-x)h))^a = 2.
  // Keep the original physical optimizer coordinates. Use their full joint
  // covariance for a local delta-method interval on log10 concentration.
  const append5PLHalfResponse = (model, profileRequested) => {
    const [bottom, top, location, hill, asymmetry] = model.coefficients;
    const valid = top !== bottom && hill !== 0 && asymmetry > 0
      && model.coefficients.every(Number.isFinite);
    const z = valid ? Math.LN2 / asymmetry : NaN;
    const shift = (z+Math.log(-Math.expm1(-z)))/Math.LN10;
    const logIC50 = valid ? location - shift / hill : NaN;
    const ic50 = concentrationFromLog10(logIC50);
    const covariance = model.coefficientCovariance;
    const slopeRow = model.coefficientStats.find(row=>row.term==='HillSlope');
    const tCritical = model.intervals?.tCritical;
    const slopeSE = covariance ? Math.sqrt(covariance[3]?.[3]) : NaN;
    // A slope compatible with zero makes the transformation singular. Do
    // not present a finite interval in that case, or transform unrelated
    // marginal profile limits as if they were a joint confidence region.
    const stableSlope = slopeRow?.fixed === true || (Number.isFinite(slopeSE) && Number.isFinite(tCritical)
      && Math.abs(hill) > tCritical * slopeSE);
    let logSE = NaN;
    if(valid && stableSlope && hasFiniteMatrix(covariance) && covariance.length === 5){
      const gradient = [0, 0, 1, shift / (hill * hill),
        Math.LN2 / (Math.LN10 * asymmetry * asymmetry * hill * -Math.expm1(-z))];
      const variance = gradient.reduce((sum, g, i) => sum
        + g * gradient.reduce((rowSum, gj, j) => rowSum + covariance[i][j] * gj, 0), 0);
      if(Number.isFinite(variance) && variance >= 0) logSE = Math.sqrt(variance);
    }
    const halfWidth = !profileRequested && Number.isFinite(tCritical) ? tCritical * logSE : NaN;
    const low = Number.isFinite(halfWidth) ? logIC50 - halfWidth : NaN;
    const high = Number.isFinite(halfWidth) ? logIC50 + halfWidth : NaN;
    const representative=model.coefficientStats.some(row=>row.estimateStatus==='representative')
      || !model.metrics.inferenceAvailable;
    const derivedRow = (term, estimate, standardError, ciLow, ciHigh) => ({
      term, estimate, standardError:representative?NaN:standardError,
      ciLow:representative?NaN:ciLow,ciHigh:representative?NaN:ciHigh,derived:true,
      tStatistic: NaN, pValue: NaN,
      ...(representative?{estimateStatus:'representative'}:{}),
      confidenceMethod: profileRequested ? 'profile-likelihood' : 'wald',
      confidenceStatus: profileRequested?'joint-profile-unavailable':
        !representative&&Number.isFinite(ciLow)&&Number.isFinite(ciHigh)?'approximate':'unavailable'
    });
    const concentrationLow = concentrationFromLog10(low), concentrationHigh = concentrationFromLog10(high);
    const bounded = Number.isFinite(concentrationLow) && Number.isFinite(concentrationHigh);
    const concentrationSE = Math.LN10 * ic50 * logSE;
    model.coefficientStats.push(
      derivedRow('LogIC50', logIC50, logSE, low, high),
      derivedRow('IC50', ic50, Number.isFinite(concentrationSE) ? concentrationSE : NaN,
        bounded ? concentrationLow : NaN, bounded ? concentrationHigh : NaN)
    );
    model.summary.parameters.LogIC50 = logIC50;
    model.summary.parameters.IC50 = ic50;
    model.summary.primaryParameter = representative||!Number.isFinite(ic50)?null:{ label: 'IC50', value: ic50 };
    if(!Number.isFinite(logIC50)) appendModelWarning(model, '5PL half-response concentration is undefined for this fitted curve.');
    else if(!Number.isFinite(ic50)) appendModelWarning(model, 'Derived IC50 is outside the representable numeric range; use LogIC50.');
    if(profileRequested) appendModelWarning(model, 'Derived 5PL half-response profile limits require joint constrained profiling and are unavailable.');
    else if(!Number.isFinite(halfWidth)) appendModelWarning(model, 'Derived 5PL half-response confidence limits are unavailable (singular or uncertain slope, or unavailable covariance).');
    else if(!bounded) appendModelWarning(model, 'Derived IC50 confidence limits are outside the representable numeric range; use LogIC50 limits.');
    return model;
  };

  const evaluateDoseResponse5PL = ([bottom,top,location,hill,asymmetry],x)=>
    bottom+(top-bottom)*sigmoidFraction(Math.LN10*(location-x)*hill,asymmetry);

  const computeDoseResponse5PLModel = ({ points, alpha, domain, method, options, frequencySample }) => {
    const spec = {
      mode: 'doseResponse5pl',
      paramLabels: FIVE_PL_PARAMETER_NAMES,
      initialCandidates:(list,frequency)=>sigmoidInitialCandidates('doseResponse5pl',list,frequency),
      bounds:()=>sigmoidModelBounds('doseResponse5pl'),
      predict:evaluateDoseResponse5PL,
      parameterGradient:doseResponseParameterGradient,
      summary: (params) => ({
        intercept: params[0], slope: params[3],
        equation: 'y = Bottom + (Top − Bottom) exp(−Asymmetry ln[1 + exp(ln(10) × (LogLocation − x) × HillSlope)])',
        parameters: Object.fromEntries(FIVE_PL_PARAMETER_NAMES.map((name, i) => [name, params[i]]))
      })
    };
    const model = buildNonlinearModel({ points, domain, alpha, method, options, spec, frequencySample });
    if(!model) return null;
    // The fitted location remains the optimizer's LogLocation. The derived
    // half-response concentration must never substitute for this coordinate.
    const predictionBasis={kind:'dose-response-5pl',xScale:'log10',coefficients:model.coefficients};
    model.predictionBasis=predictionBasis;
    model.predictionGeometry=doseResponsePredictionGeometry(points,alpha);
    model.predict=x=>predictFromBasis(predictionBasis,x);
    return append5PLHalfResponse(model, options?.fitSpec?.parameterConfidenceMethod === 'profile-likelihood');
  };

  if(!regressionTools.autoSelectArima){
    regressionTools.autoSelectArima = function autoSelectArima(series, options){
      try{
        return autoSelectArimaOrder(Array.isArray(series) ? series : [], options || {});
      }catch(err){
        console.error('autoSelectArima error', err);
        return null;
      }
    };
  }

  if(!regressionTools.autoTuneHoltWinters){
    regressionTools.autoTuneHoltWinters = function autoTuneHoltWintersWrapper(series, seasonLength, options){
      try{
        return autoTuneHoltWinters(Array.isArray(series) ? series : [], seasonLength, options || {});
      }catch(err){
        console.error('autoTuneHoltWinters error', err);
        return null;
      }
    };
  }

  if(!regressionTools.listModels){
    regressionTools.listModels = function listRegressionModels(){
      return MODEL_REGISTRY.map(item => ({ ...item }));
    };
  }

  if(!regressionTools.getModelInfo){
    regressionTools.getModelInfo = function getRegressionModelInfo(modelId){
      const resolved = resolveModelId(modelId);
      return MODEL_INDEX[resolved] ? { ...MODEL_INDEX[resolved] } : null;
    };
  }

  // A single raw admission path serves the estimator and trusted live
  // worker cache transfer. No caller may independently guess a fit key.
  function prepareRawRegressionInput(points, options){
    const allPoints = Array.isArray(points) ? points.filter(pt => pt && Number.isFinite(pt.x) && Number.isFinite(pt.y)) : [];
    const requestedModel = options.modelId || options.mode || 'linear';
    const mode = resolveModelId(requestedModel);
    const prepared = regressionTools.validateFitSpec(mode, options.fitSpec, options);
    if(!prepared.ok) return null;
    options = { ...options, fitSpec: prepared.value };
    const fitSpec = normalizeFitSpec(options);
    if(['doseResponse3pl','doseResponse5pl'].includes(mode)&&fitSpec.xScale!=='log10') return null;
    const alpha = Number.isFinite(fitSpec.alpha)
      ? fitSpec.alpha
      : (Number.isFinite(options.alpha) && options.alpha > 0 && options.alpha < 1 ? options.alpha : 0.05);
    const curveAlpha=fitSpec.curveAlpha??alpha;
    const method = typeof options.method === 'string' ? options.method.toLowerCase() : 'ols';
    const hasRangeFilter = !!(fitSpec.range
      && (Number.isFinite(fitSpec.range.minX) || Number.isFinite(fitSpec.range.maxX)));
    const filteredPoints = hasRangeFilter
      ? allPoints.filter(point=>pointInFitRange(point,fitSpec.range))
      : allPoints;
    const cleanPoints = filteredPoints;
    if(['bindingCompetitive','enzymeKineticsInhibition','bindingSaturation','enzymeKineticsSubstrate'].includes(mode)
      &&cleanPoints.some(point=>point.x<0)) return null;
    const domain = allPoints.reduce((acc, pt) => {
      if(!acc){
        return { minX: pt.x, maxX: pt.x };
      }
      return {
        minX: Math.min(acc.minX, pt.x),
        maxX: Math.max(acc.maxX, pt.x)
      };
    }, null);
    return {options,allPoints,mode,prepared,fitSpec,alpha,curveAlpha,method,hasRangeFilter,cleanPoints,domain};
  }

  regressionTools.planRawXYFit = (points, options = {}) => {
    const input=prepareRawRegressionInput(points,options);
    if(!input||!supportsXYFitIdentityMode(input.mode)||input.method!=='ols'||input.cleanPoints.length<2
      ||!jStatLib||(input.hasRangeFilter&&input.fitSpec.range.minX>input.fitSpec.range.maxX)) return null;
    return prepareXYFit(input.cleanPoints,{...input,observationUnit:options.observationUnit,
      totalCount:input.allPoints.length,estimatorOptions:input.options,migrated:input.prepared?.migrated});
  };

  if(!regressionTools.fitRegression){
    regressionTools.fitRegression = function fitRegression(points, options = {}){
      const input=prepareRawRegressionInput(points,options);
      if(!input) return null;
      const {allPoints,mode,prepared,fitSpec,alpha,curveAlpha,method,hasRangeFilter,cleanPoints,domain}=input;
      options=input.options;
      const isForecast=regressionTools.isForecastModel(mode);
      const modelInfo=MODEL_INDEX[mode]||null;
      const filteredSampleSize=cleanPoints.length;
      const sampleSize=cleanPoints.length;
      console.debug('Debug:', debugNs, 'fit input', { mode, sampleSize, method });
      const unavailableForecast = reason => ({ ok: false, mode, fitMethod: method,
        failureReason: reason, warnings: [reason], coefficients: [], metrics: { sampleSize },
        domain, fitSpec: fitSpec.raw });
      let timeAxis;
      const forecastOptions = { ...options.forecast };
      if(isForecast){
        if(sampleSize < 4) return unavailableForecast('Forecast unavailable: at least four included time points are required.');
        if(!jStatLib) return unavailableForecast('Forecast unavailable: statistical engine is not loaded.');
        timeAxis = regressionTools.inspectForecastTimeAxis(cleanPoints);
        if(!timeAxis.ok) return unavailableForecast(timeAxis.reason);
        if(mode === 'holtWinters'){
          const period = Number(forecastOptions.seasonLength ?? 12);
          if(!Number.isSafeInteger(period) || period < 2 || period > Math.floor(sampleSize/2)){
            return unavailableForecast('Forecast unavailable: Holt-Winters requires at least two complete cycles of the requested season length.');
          }
          forecastOptions.seasonLength = period;
        }
      }
      if(sampleSize < 2 || !jStatLib) return null;
      if(hasRangeFilter && fitSpec.range.minX>fitSpec.range.maxX) return null;
      const linearLike=mode==='linear'||mode==='linearThroughOrigin';
      const allowedNonlinear=Array.isArray(modelInfo?.boundedParameters);
      if(method!=='ols' && !(linearLike&&['huber','wls','wls_x','wls_x2','wls_y','wls_y2'].includes(method))
        && !(allowedNonlinear&&['huber','wls'].includes(method))) return null;
      const fitAdmission=prepareXYFit(cleanPoints,{observationUnit:options.observationUnit,
        mode,method,alpha,curveAlpha,fitSpec,domain,totalCount:allPoints.length,
        estimatorOptions:options,migrated:prepared?.migrated});
      const reusable=options.xyFitCache?.lookup(fitAdmission);
      if(reusable) return reusable;
      const xVals = cleanPoints.map(pt => pt.x);
      const yVals = cleanPoints.map(pt => pt.y);
      const sst=Shared.numericMoments.collect(yVals).M2;
      let model;
      if(mode==='deming'||mode==='orthogonal'){
        model=computeDemingModel({points:cleanPoints,mode,alpha,domain,fitSpec});
      }else if(mode==='lowess'){
        if(!Shared.scatterLowessModel?.fitScatterLowessRegression){
          if(typeof require==='function') require('./scatterLowessModel.js');
          else if(typeof global.importScripts==='function') global.importScripts('../shared/scatterLowessModel.js');
        }
        model=Shared.scatterLowessModel?.fitScatterLowessRegression(cleanPoints,{fitSpec:fitSpec.raw});
      }
      if(['deming','orthogonal','lowess'].includes(mode)){
        // Dedicated estimator already selected above; failure is authoritative.
      }else if(mode === 'arima'){
        model = computeArimaModel({ timeAxis, alpha, domain: domain || { minX: Math.min(...xVals), maxX: Math.max(...xVals) }, forecast: forecastOptions });
      }else if(!model && mode === 'holtWinters'){
        model = computeHoltWintersModel({ timeAxis, alpha, domain: domain || { minX: Math.min(...xVals), maxX: Math.max(...xVals) }, forecast: forecastOptions });
      }else if(!model && mode === 'linearThroughOrigin'){
        model = computeLinearThroughOriginModel({ points: cleanPoints, xVals, yVals, alpha, curveAlpha, method, domain });
      }else if(!model && mode === 'logistic'){
        const preferDoseResponse = options.preferDoseResponse === true;
        if(preferDoseResponse && !isLikelyBinaryResponse(cleanPoints)){
          model = computeDoseResponse4PLModel({ points: cleanPoints, alpha, domain: domain || { minX: Math.min(...xVals), maxX: Math.max(...xVals) }, xScale: fitSpec.xScale, initialValues: fitSpec.raw?.initialValues,
          parameterConfidenceMethod: fitSpec.raw?.parameterConfidenceMethod, method });
          if(model){
            model.warnings = (model.warnings || []).concat(['Applied a four-parameter dose-response fit to estimate IC50.']);
          }
        }
        if(!model && !(preferDoseResponse && !isLikelyBinaryResponse(cleanPoints))){
          if(Object.keys(fitSpec.raw.initialValues || {}).length) return null;
          model = computeLogisticModel({ points: cleanPoints, alpha, domain });
        }
      }else if(!model && mode === 'doseResponse3pl'){
        model = computeDoseResponse3PLModel({ points: cleanPoints, alpha, domain: domain || { minX: Math.min(...xVals), maxX: Math.max(...xVals) }, method, options });
      }else if(!model && mode === 'doseResponse4pl'){
        model = computeDoseResponse4PLModel({ points: cleanPoints, alpha, domain: domain || { minX: Math.min(...xVals), maxX: Math.max(...xVals) }, xScale: fitSpec.xScale, initialValues: fitSpec.raw?.initialValues,
          parameterConfidenceMethod: fitSpec.raw?.parameterConfidenceMethod, method, parameters:fitSpec.raw.parameters });
      }else if(!model && mode === 'doseResponse5pl'){
        model = computeDoseResponse5PLModel({ points: cleanPoints, alpha, domain: domain || { minX: Math.min(...xVals), maxX: Math.max(...xVals) }, method, options });
      }else if(!model && (mode === 'quadratic' || mode === 'cubic')){
        const degree = mode === 'quadratic' ? 2 : 3;
        model = computePolynomialModel({ points: cleanPoints, degree, alpha, curveAlpha, domain: domain || { minX: Math.min(...xVals), maxX: Math.max(...xVals) }, xVals, yVals, sst });
      }else if(!model && mode === 'exponential'){
        model = computeExponentialModel({ points: cleanPoints, alpha, domain: domain || { minX: Math.min(...xVals), maxX: Math.max(...xVals) } });
      }else if(!model && mode === 'onePhaseAssociation'){
        model = computeOnePhaseAssociationModel({ points: cleanPoints, alpha, domain: domain || { minX: Math.min(...xVals), maxX: Math.max(...xVals) }, method, options });
      }else if(!model && mode === 'onePhaseDecay'){
        model = computeOnePhaseDecayModel({ points: cleanPoints, alpha, domain: domain || { minX: Math.min(...xVals), maxX: Math.max(...xVals) }, method, options });
      }else if(!model && mode === 'power'){
        model = computePowerModel({ points: cleanPoints, alpha, domain: domain || { minX: Math.min(...xVals), maxX: Math.max(...xVals) } });
      }else if(!model && mode === 'gaussian'){
        model = computeGaussianModel({ points: cleanPoints, alpha, domain: domain || { minX: Math.min(...xVals), maxX: Math.max(...xVals) }, method, options });
      }else if(!model && mode === 'gompertz'){
        model = computeGompertzModel({ points: cleanPoints, alpha, domain: domain || { minX: Math.min(...xVals), maxX: Math.max(...xVals) }, method, options });
      }else if(!model && mode === 'bindingSaturation'){
        model = computeBindingSaturationModel({ points: cleanPoints, alpha, domain: domain || { minX: Math.min(...xVals), maxX: Math.max(...xVals) }, method, options });
      }else if(!model && mode === 'bindingCompetitive'){
        model = computeBindingCompetitiveModel({ points: cleanPoints, alpha, domain: domain || { minX: Math.min(...xVals), maxX: Math.max(...xVals) }, method, options });
      }else if(!model && mode === 'enzymeKineticsSubstrate'){
        model = computeEnzymeKineticsSubstrateModel({ points: cleanPoints, alpha, domain: domain || { minX: Math.min(...xVals), maxX: Math.max(...xVals) }, method, options });
      }else if(!model && mode === 'enzymeKineticsInhibition'){
        model = computeEnzymeKineticsInhibitionModel({ points: cleanPoints, alpha, domain: domain || { minX: Math.min(...xVals), maxX: Math.max(...xVals) }, method, options });
      }else if(!model && mode === 'spline'){
        model = computeSplineModel({ points: cleanPoints, domain: domain || { minX: Math.min(...xVals), maxX: Math.max(...xVals) } });
      }else if(mode==='linear'){
        model=computeLinearModel({points:cleanPoints,xVals,yVals,sst,alpha,curveAlpha,method,domain});
      }
      if(isForecast && (!model || !model.forecast?.points?.length
        || model.forecast.points.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y)))){
        return unavailableForecast('Forecast unavailable: the requested model could not be estimated from these observations and settings.');
      }
      // The requested estimator is authoritative, including failure.
      if(!model) return null;
      model.mode = model.mode || mode;
      if(!regressionTools.modelMatchesRequest(model,mode)) return null;
      model.fitMethod = method;
      if(mode!=='doseResponse4pl'&&regressionTools.isSummaryNonlinearRegression(mode)
        &&['rank-deficient','ill-conditioned','boundary-limited'].includes(model.diagnostics?.parameterIdentification)){
        const failure=projectDescriptiveNonlinearOutcome(model,fitSpec.raw.parameterConfidenceMethod==='profile-likelihood');
        if(failure) return null;
      }
      applyGaussianLikelihood(model);
      // Some pre-existing regression families use distinct estimators (notably
      // 4PL). Never relabel their asymptotic/Wald intervals as profile limits
      // merely because the UI requested profiling. Their optimizers require a
      // separate semantic normalization before profile inference is supported.
      if(fitSpec.raw.parameterConfidenceMethod === 'profile-likelihood' && !model.profileLikelihood){
        const reason = `Profile-likelihood confidence intervals are not validated for model ${model.mode}.`;
        model.profileLikelihood = { method:'extra-sum-of-squares-F', available:false, status:'unavailable',
          confidenceLevel:(1-alpha)*100, reason, parameters:[] };
        if(Array.isArray(model.coefficientStats)){
          model.coefficientStats.forEach(row => {
            row.ciLow = NaN;
            row.ciHigh = NaN;
            row.confidenceMethod = 'profile-likelihood';
            row.confidenceStatus = 'unavailable';
          });
        }
        appendModelWarning(model, reason);
      }
      model.fitSpec = fitSpec.curveAlpha===null?fitSpec.raw:{...fitSpec.raw,alpha};
      if(prepared?.migrated) appendModelWarning(model, 'Legacy 5PL location-based settings were migrated to LogLocation without changing their meaning.');
      if(hasRangeFilter && filteredSampleSize<allPoints.length){
        appendModelWarning(model,'Fit range filtering applied ('+filteredSampleSize+' retained of '+allPoints.length+').');
      }
      if(!model.domain){
        model.domain = domain;
      }
      if(typeof model.predict!=='function'){
        // Failed estimators may return a structured unavailable result, never
        // a polynomial made from unrelated parameters.
        if(model.available===false||model.ok===false) return model;
        return null;
      }
      attachResidualContract(model,cleanPoints,fitSpec.range);
      addRegressionStabilityWarnings(model);
      console.debug('Debug:', debugNs, 'fit result', {
        mode: model.mode,
        coefficients: model.coefficients,
        metrics: model.metrics,
        residuals: model.residuals,
        diagnostics: model.diagnostics || null,
        intervalsSummary: model.intervals?.summary || null,
        warnings: model.warnings || []
      });
      return completeXYFit(model,fitAdmission,options.xyFitCache);
    };
  }


  // Entered mean/SD/N describes independent Y observations at a known X.
  // For every prediction f(x), sum_j (y_j-f(x))² = M2 + n*(mean-f(x))².
  // The within-cell term is constant during OLS fitting, but mandatory for
  // residual variance, model inference, fit statistics and prediction bands.
  const summarizeFrequencyResiduals = (points, predictions, n) => {
    const mean = points.reduce((sum, point, i) => sum + (point.moments.n / n) * (point.moments.mean - predictions[i]), 0);
    const centeredSS = points.reduce((sum, point, i) => sum + point.moments.M2
      + point.moments.n * Math.pow(point.moments.mean - predictions[i] - mean, 2), 0);
    return { mean, sd: Math.sqrt(centeredSS / (n - 1)), min: NaN, max: NaN };
  };

  const SUMMARY_OLS_DEGREES = Object.freeze({ linear: 1, linearThroughOrigin: 1, quadratic: 2, cubic: 3 });
  // Admission includes the actual parameter count and scientific input domain,
  // rather than inferring either from the number of summary rows.
  const SUMMARY_NONLINEAR = Object.freeze({
    onePhaseAssociation: { fit: computeOnePhaseAssociationModel, parameterCount: 3, profileLikelihood: true },
    onePhaseDecay: { fit: computeOnePhaseDecayModel, parameterCount: 3, profileLikelihood: true },
    doseResponse3pl: { fit: computeDoseResponse3PLModel, parameterCount: 3, logConcentration: true, profileLikelihood: true },
    doseResponse4pl: { fit: computeDoseResponse4PLModel, parameterCount: 4, logConcentration: true, concentrationScale: true, profileLikelihood: true },
    doseResponse5pl: { fit: computeDoseResponse5PLModel, parameterCount: 5, logConcentration: true, profileLikelihood: true },
    gaussian: { fit: computeGaussianModel, parameterCount: 4, profileLikelihood: true },
    gompertz: { fit: computeGompertzModel, parameterCount: 4, profileLikelihood: true },
    bindingSaturation: { fit: computeBindingSaturationModel, parameterCount: 3, nonnegativeX: true, profileLikelihood: true },
    bindingCompetitive: { fit: computeBindingCompetitiveModel, parameterCount: 4, nonnegativeX: true, profileLikelihood: true },
    enzymeKineticsSubstrate: { fit: computeEnzymeKineticsSubstrateModel, parameterCount: 3, nonnegativeX: true, profileLikelihood: true },
    enzymeKineticsInhibition: { fit: computeEnzymeKineticsInhibitionModel, parameterCount: 4, nonnegativeX: true, profileLikelihood: true }
  });
  const SUMMARY_INPUT_KIND = 'entered-summary-moments-v1';
  regressionTools.supportsSummaryRegression = function supportsSummaryRegression(mode, method = 'ols'){
    return method === 'ols' && (Object.prototype.hasOwnProperty.call(SUMMARY_OLS_DEGREES, mode)
      || Object.prototype.hasOwnProperty.call(SUMMARY_NONLINEAR, mode));
  };

  regressionTools.isSummaryNonlinearRegression = mode => Object.prototype.hasOwnProperty.call(SUMMARY_NONLINEAR, mode);
  regressionTools.summaryRegressionUsesLogConcentration = (mode, xScale = 'log10') => regressionTools.isSummaryNonlinearRegression(mode)
    && SUMMARY_NONLINEAR[mode].logConcentration === true
    && !(SUMMARY_NONLINEAR[mode].concentrationScale && normalizeDoseResponseXScale(xScale) === 'raw-concentration');
  regressionTools.supportsSummaryProfileLikelihood = mode => SUMMARY_NONLINEAR[mode]?.profileLikelihood === true;

  // Durable preference is separate from the effective scientific setting.
  // Missing preferences in existing archives retain their historical Wald
  // behavior. New owners explicitly initialize to Auto.
  regressionTools.normalizeParameterConfidencePreference = value =>
    ['auto','wald','profile-likelihood'].includes(value) ? value : 'wald';
  // Read only the saved records, before empty-owner defaults are merged.
  // Record order is supplied by the owning component's payload schema.
  regressionTools.readSavedParameterConfidencePreference = (...records) => {
    for(const record of records){
      const value=record?.parameterConfidenceMethod ?? record?.fitSpec?.parameterConfidenceMethod;
      if(value!=null) return regressionTools.normalizeParameterConfidencePreference(value);
    }
    return regressionTools.normalizeParameterConfidencePreference(undefined);
  };
  regressionTools.resolveParameterConfidencePlan = ({mode,method='ols',inputKind,preference}={}) => {
    const id=resolveModelId(mode);
    const requested=regressionTools.normalizeParameterConfidencePreference(preference);
    const summary=inputKind===SUMMARY_INPUT_KIND;
    const available=method==='ols'&&(summary
      ? regressionTools.supportsSummaryProfileLikelihood(id)
      : regressionTools.isSummaryNonlinearRegression(id));
    const recommended=available&&id==='doseResponse4pl'?'profile-likelihood':'wald';
    // Legacy explicit logistic requests were admitted by Scatter's original
    // mixed binary/dose-response dispatch. Preserve them on replay only.
    const legacyLogistic=!summary&&id==='logistic'&&requested==='profile-likelihood';
    const effectiveMethod=available?(requested==='auto'?recommended:requested)
      :legacyLogistic?'profile-likelihood':null;
    return {requested,available:available||legacyLogistic,recommended,effectiveMethod};
  };
  regressionTools.parameterConfidenceFitSpec = effectiveMethod =>
    effectiveMethod==='profile-likelihood'?{parameterConfidenceMethod:effectiveMethod}:{};

  // Figures and detailed parameter tables consume the same status-bearing
  // coefficient record rather than printing an unqualified legacy scalar.
  regressionTools.formatReportedParameter = (model,label,value,format) => {
    const row=model?.coefficientStats?.find(entry=>entry.term===label);
    return row?regressionTools.formatParameterEstimate(row,format):format(value);
  };
  regressionTools.formatReportedParameterCI = (row,format) => {
    if(row?.confidenceMethod==='profile-likelihood'&&!row.fixed){
      return [regressionTools.formatParameterLimit(row,'lower',format),
        regressionTools.formatParameterLimit(row,'upper',format)];
    }
    return Number.isFinite(row?.ciLow)&&Number.isFinite(row?.ciHigh)
      ? [format(row.ciLow),format(row.ciHigh)]:null;
  };

  regressionTools.isForecastModel = mode => ['arima','holtWinters'].includes(resolveModelId(mode));

  // Ramsey RESET for simple, unweighted OLS with intercept. For a nonzero
  // slope, powers of standardized X span the same model as powers of fitted Y.
  // Reuse the production pivoted QR solver; never invert normal equations here.
  regressionTools.computeLinearReset = function computeLinearReset(points){
    const data = points.filter(point => Number.isFinite(point.x) && Number.isFinite(point.y));
    const n = data.length;
    if(n < 8) return null;
    const moments = Shared.numericMoments.createPair();
    for(const point of data) Shared.numericMoments.addPair(moments, point.x, point.y);
    const sx = Math.sqrt(moments.M2X / n), sy = Math.sqrt(moments.M2Y / n);
    if(!(Number.isFinite(sx) && sx > 0 && Number.isFinite(sy) && sy > 0 && moments.C !== 0)) return null;
    const design = data.map(point => {
      const x = ((point.x - moments.originX) - moments.centerX) / sx;
      return [1, x, x*x, x*x*x];
    });
    const y = data.map(point => ((point.y - moments.originY) - moments.centerY) / sy);
    const full = solveLeastSquares(design, y);
    if(!full.coefficients || full.rank !== 4) return null;
    const slope = (moments.C / sx) / sy / n;
    let reducedSse = 0, fullSse = 0;
    for(let i = 0; i < n; i++){
      reducedSse += (y[i] - slope * design[i][1]) ** 2;
      fullSse += (y[i] - design[i].reduce((sum, value, j) => sum + value * full.coefficients[j], 0)) ** 2;
    }
    if(!(fullSse > 0) || !Number.isFinite(reducedSse)) return null;
    const df1 = 2, df2 = n - 4;
    const fStatistic = Math.max(0, reducedSse - fullSse) / df1 / (fullSse / df2);
    const pValue = fUpperTailPValue(fStatistic, df1, df2);
    return Number.isFinite(pValue) ? {fStatistic, pValue, df1, df2} : null;
  };

  // A change to derived parameter semantics invalidates only affected saved fits.
  regressionTools.modelInferenceContractVersion = 'estimator-owned-model-inference-v3';

  regressionTools.resultContractVersion = mode => {
    const id = resolveModelId(mode);
    if(id==='arima') return 'conditional-ar-common-holdback-v2';
    if(regressionTools.isForecastModel(id)) return 'forecast-time-axis-admission-v2';
    if(id === 'lowess') return 'lowess-authoritative-fit-v6';
    if(id === 'deming' || id === 'orthogonal') return 'errors-in-variables-jackknife-v2';
    if(id === 'linear' || id === 'linearThroughOrigin') return 'linear-centered-authoritative-v3';
    if(id === 'doseResponse5pl') return '5pl-sigmoid-domain-v12';
    if(['doseResponse4pl', 'logistic'].includes(id)) return '4pl-active-set-v12';
    if(id === 'doseResponse3pl') return '3pl-sigmoid-domain-v12';
    if(regressionTools.isSummaryNonlinearRegression(id)) return 'nonlinear-admitted-optimizer-v9';
    // Raw advanced options previously could be ignored by non-bounded fits.
    // Invalidate pre-admission results once, using the existing cache contract.
    return MODEL_INDEX[id]?.implemented || ['deming','orthogonal','lowess'].includes(id)
      ? 'regression-authoritative-admission-v4' : null;
  };

  // Validate the entire identity set before fitting. These are independent
  // models, not a simultaneous/global fit: one failed estimate cannot erase
  // another dataset's result. Each result retains its exact physical index.
  regressionTools.summarySeriesContractVersion = 'independent-summary-fit-outcomes-v4';
  regressionTools.fitSummarySeries = function fitSummarySeries(series, options = {}){
    if(!Array.isArray(series) || !series.length) return { ok: false, message: 'Enter summary data to calculate regression.' };
    const ids=series.map(entry=>entry?.sourceIndex);
    if(ids.some(id=>!Number.isSafeInteger(id)||id<0) || new Set(ids).size!==ids.length){
      return {ok:false,message:'Invalid or duplicate regression dataset identity.'};
    }
    return {ok:true,results:new Map(series.map(entry=>[
      entry.sourceIndex,regressionTools.fitSummaryRegression(entry.points,{...options,invalidRows:entry.invalidRows})
    ]))};
  };

  regressionTools.describeFitOutcome = result => {
    const outcome=result?.fitOutcome;
    if(result?.ok===false) return 'Fit unavailable: '+(result.message||result.failureReason||'No estimate was established.');
    if(outcome?.parameterIdentification==='rank-deficient'&&outcome.parameterIntervals!=='partial') return 'Descriptive curve only: parameters are not identifiable; inferential results are unavailable.';
    if(outcome?.covariance==='unavailable') return 'Descriptive curve estimated; local covariance unavailable. '+(outcome.parameterIntervals==='partial'?'Some profile limits are available. ':'')+(outcome.reason||'');
    if(outcome?.parameterIntervals==='partial' || outcome?.parameterIntervals==='unavailable'
      || outcome?.curveIntervals==='unavailable') return 'Curve estimated; some uncertainty intervals are unavailable.';
    if(result?.profileLikelihood?.status==='partial') return 'Curve estimated; some profile limits are unresolved or unbounded.';
    if(result?.diagnostics?.parameterIdentification==='ill-conditioned') return 'Descriptive curve estimated; local covariance is numerically unreliable.';
    return '';
  };

  // Identifiability is a property of the fitted curve, not the table
  // representation. Both input routes use this one descriptive projection.
  // Keep the physical coefficients for prediction, not as public precision.
  const projectDescriptiveNonlinearOutcome = (model,profileRequested) => {
    const identification=model.diagnostics?.parameterIdentification;
    if(identification==='rank-deficient'&&!(profileRequested&&model.profileLikelihood?.available)){
      model.coefficientStats=model.coefficientStats.filter(row=>row.fixed);
      model.profileLikelihood=null;
      model.summary={...model.summary,equation:null,
        parameters:Object.fromEntries(model.coefficientStats.map(row=>[row.term,row.estimate])),
        primaryParameter:null,intercept:NaN,slope:NaN};
    }else{
      const primary=model.summary?.primaryParameter;
      const supported=model.coefficientStats.find(row=>row.term===primary?.label);
      model.summary={...model.summary,intercept:NaN,slope:NaN,
        primaryParameter:supported&&(supported.fixed||(supported.estimateStatus!=='representative'
          &&Number.isFinite(supported.ciLow)&&Number.isFinite(supported.ciHigh)))?primary:null};
    }
    model.coefficientCovariance=null;
    model.intervals=null;
    model.metrics.inferenceAvailable=false;
    model.diagnostics.inferenceAvailable=false;
    model.curveSamples=regressionTools.sampleCurve(model);
    if(model.curveSamples.length<2||model.curveSamples.some(row=>!Number.isFinite(row.x)||!Number.isFinite(row.y))){
      return 'The descriptive curve could not be represented over its fitted domain.';
    }
    const hasLimits=model.coefficientStats.some(row=>!row.fixed&&(Number.isFinite(row.ciLow)||Number.isFinite(row.ciHigh)));
    model.fitOutcome={estimation:'estimated',parameterIdentification:identification,covariance:'unavailable',
      parameterIntervals:hasLimits?'partial':'unavailable',curveIntervals:'unavailable',reason:model.diagnostics.inferenceReason};
    appendModelWarning(model,regressionTools.describeFitOutcome(model));
    return null;
  };

  // The existing estimators own convergence, rank, active-bound and covariance
  // evidence. This shared admission contract does not refit or relax them.
  const admitSummaryNonlinearEstimate = (model, coefficientCount, points, sst, withinSS, profileRequested) => {
    if(!model || model.metrics?.converged!==true) return 'Nonlinear optimization did not establish a converged estimate.';
    if(model.diagnostics?.parameterIdentification==='boundary-limited') return 'The optimum reached an internal optimizer bound; no unrestricted estimate was established. '+model.diagnostics.inferenceReason;
    if(!Number.isFinite(model.metrics.sse)||model.metrics.sse<0
      || model.coefficients?.length!==coefficientCount||!hasFiniteVector(model.coefficients)
      || typeof model.predict!=='function'||points.some(point=>!Number.isFinite(model.predict(point.x)))){
      return 'Nonlinear estimate or fitted predictions could not be represented.';
    }
    const identification=model.diagnostics?.parameterIdentification||'not-assessed';
    const rankDeficient=identification==='rank-deficient';
    // No reliable parameter estimates are published for a rank-deficient
    // curve. The representative coefficients remain solely for prediction.
    // Unknown inference failures retain the previous conservative admission.
    const illConditioned=identification==='ill-conditioned';
    if(!model.metrics.inferenceAvailable&&!rankDeficient&&!illConditioned) return model.diagnostics?.inferenceReason||'Nonlinear inference was not established.';
    if(!rankDeficient && (!(model.metrics.sse>0)
      || (withinSS===0 && model.metrics.sse<=64*Number.EPSILON*Number.EPSILON*sst))){
      return 'Residual variation is too small to establish nonlinear inference.';
    }
    if(rankDeficient||illConditioned) return projectDescriptiveNonlinearOutcome(model,profileRequested);
    if(!hasFiniteMatrix(model.coefficientCovariance)
      || !Array.isArray(model.coefficientStats)||model.coefficientStats.length<coefficientCount
      || !model.coefficientStats.slice(0,coefficientCount).every(row=>row.fixed||Number.isFinite(row.standardError)
        ||(profileRequested&&row.estimateStatus==='representative'&&row.confidenceMethod==='profile-likelihood'))){
      return 'The nonlinear coefficient covariance could not be validated.';
    }
    const bands=Array.isArray(model.intervals?.samples)&&model.intervals.samples.length>=2
      && model.intervals.samples.every(row=>[row.x,row.y,row.ciLow,row.ciHigh,row.piLow,row.piHigh].every(Number.isFinite));
    const free=model.coefficientStats.slice(0,coefficientCount).filter(row=>!row.fixed);
    const complete=free.every(row=>Number.isFinite(row.ciLow)&&Number.isFinite(row.ciHigh));
    const partial=free.some(row=>Number.isFinite(row.ciLow)||Number.isFinite(row.ciHigh));
    // Profile intervals may legitimately be one-sided or unavailable.
    // Do not replace them with Wald intervals or discard the fitted curve.
    if(!profileRequested&&!complete) return 'The nonlinear Wald parameter intervals could not be validated.';
    if(!bands){
      model.intervals=null;
      model.curveSamples=regressionTools.sampleCurve(model);
      if(model.curveSamples.length<2||model.curveSamples.some(row=>!Number.isFinite(row.x)||!Number.isFinite(row.y))){
        return 'The nonlinear curve could not be represented over its fitted domain.';
      }
    }
    model.fitOutcome={estimation:'estimated',parameterIdentification:'locally-identified',covariance:'available',
      parameterIntervals:complete?'available':partial?'partial':'unavailable',curveIntervals:bands?'available':'unavailable',reason:null};
    if(!complete||!bands) appendModelWarning(model,regressionTools.describeFitOutcome(model));
    return null;
  };

  function prepareSummaryRegressionInput(points, options){
    const mode = options.modelId || options.mode || 'linear';
    const method = options.method || 'ols';
    let admittedMetrics=null;
    const fail = message => ({ok:false,message,mode,fitMethod:method,inputKind:SUMMARY_INPUT_KIND,
      ...(admittedMetrics?{metrics:admittedMetrics}:{}),
      fitOutcome:{estimation:'failed',parameterIdentification:'not-assessed',covariance:'unavailable',
        parameterIntervals:'unavailable',curveIntervals:'unavailable',reason:message}});
    if(!regressionTools.supportsSummaryRegression(mode, method)) return fail('This regression estimator requires individual observations or is not yet supported for entered summaries.');
    if(options.invalidRows?.length){
      return fail('Included summary rows require finite X and mean (invalid or missing at data row(s): '+options.invalidRows.map(row=>row.sourceRow).join(', ')+').');
    }
    if(!Array.isArray(points) || !points.length) return fail('Enter independent means at known X values.');
    const fitSpec = normalizeFitSpec(options);
    if(!validCurveConfidenceSpec(mode,method,fitSpec.raw)) return fail('Independent curve confidence requires ordinary linear or polynomial least squares and a level between 1 and 99.9.');
    const profileRequested = fitSpec.raw.parameterConfidenceMethod === 'profile-likelihood';
    if(profileRequested && !regressionTools.supportsSummaryProfileLikelihood(mode)) return fail('Profile confidence limits are not supported for this summary regression model.');
    const unsupported = ['constraints','bounds','fixedParameters','globalFit','groupedGlobalFit',
      ...(mode==='doseResponse4pl'?[]:['parameters','initialValues'])];
    if(unsupported.some(key=>Object.keys(fitSpec.raw[key]||{}).length) || options.weights!=null){
      return fail('Requested parameter settings are not supported for summary OLS.');
    }
    if(mode==='doseResponse4pl'){
      const validated=regressionTools.validateFitSpec(mode,fitSpec.raw);
      if(!validated.ok) return fail(validated.message);
    }
    const range = fitSpec.range;
    if(Number.isFinite(range?.minX) && Number.isFinite(range?.maxX) && range.minX > range.maxX) return fail('The fit range is reversed.');
    // Never fall back to the whole dataset after a range excludes too much.
    const observationUnit = fitSpec.raw.observationUnit ?? 'individual';
    if(!['individual','mean'].includes(observationUnit)) return fail('Invalid summary regression observation unit.');
    const included = points.filter(point => !Number.isFinite(point?.x)
      || ((!Number.isFinite(range?.minX) || point.x >= range.minX)
        && (!Number.isFinite(range?.maxX) || point.x <= range.maxX)));
    if(included.some(point=>!Number.isFinite(point?.x)||!Number.isFinite(point?.moments?.mean))){
      return fail('Every included summary requires finite X and mean.');
    }
    if(observationUnit==='individual'&&included.some(({moments})=>
      !Number.isSafeInteger(moments.n)||moments.n<1||!Number.isFinite(moments.M2)||moments.M2<0
      ||(moments.n===1&&moments.M2!==0))){
      return fail('Individual-observation regression requires positive integer N and valid within-cell variation (zero for N = 1).');
    }
    // A row mean is itself an observed response in mean-unit regression.
    // The existing frequency-moment kernel represents unit-weight responses
    // exactly, without introducing synthetic observations.
    const selected = observationUnit === 'mean'
      ? included.map(point => ({...point,moments:{...point.moments,n:1,M2:0}})) : included;
    const methods = observationUnit === 'mean'
      ? 'Each entered arithmetic mean contributes one equally weighted response. SD/SEM and sample counts do not enter the fit or residual variance.'
      : 'Entered independent mean, SD/SEM and N; each mean has frequency N and within-cell variation enters residual variance.';
    const n = selected.reduce((sum, point) => sum + point.moments.n, 0);
    const distinctX = new Set(selected.map(point => point.x)).size;
    if(!Number.isSafeInteger(n)) return fail('Invalid total observation count.');
    admittedMetrics={sampleSize:n,summaryPointCount:selected.length,distinctXCount:distinctX};
    const degree = SUMMARY_OLS_DEGREES[mode];
    const throughOrigin = mode === 'linearThroughOrigin';
    const nonlinear = regressionTools.isSummaryNonlinearRegression(mode) ? SUMMARY_NONLINEAR[mode] : null;
    if(regressionTools.summaryRegressionUsesLogConcentration(mode, fitSpec.xScale) && fitSpec.xScale !== 'log10') return fail('Enter log10 concentrations for this dose-response equation.');
    if((nonlinear?.nonnegativeX || (nonlinear?.concentrationScale && fitSpec.xScale === 'raw-concentration')) && selected.some(point => point.x < 0)) return fail('Concentrations must be nonnegative for this model.');
    const coefficientCount=nonlinear?.parameterCount??(throughOrigin?1:degree+1);
    const parameterCount=mode==='doseResponse4pl'
      ? doseResponseFixedValues(fitSpec.raw.parameters).filter(value=>!Number.isFinite(value)).length
      : coefficientCount;
    if(distinctX < Math.max(2, parameterCount + (nonlinear ? 1 : 0))) return fail('Insufficient distinct X values for this regression model.');
    if(n<=parameterCount) return fail('Insufficient residual degrees of freedom.');
    const xVals = selected.map(point => point.x);
    const yVals = selected.map(point => point.moments.mean);
    const frequencies = selected.map(point => point.moments.n);
    const domain = xVals.reduce((d, x) => ({ minX: Math.min(d.minX, x), maxX: Math.max(d.maxX, x) }), { minX: Infinity, maxX: -Infinity });
    const weightedMean = values => values.reduce((sum, value, index) => sum + (frequencies[index] / n) * value, 0);
    const yMean = weightedMean(yVals);
    const withinSS = selected.reduce((sum, point) => sum + point.moments.M2, 0);
    const alpha = fitSpec.alpha ?? (Number.isFinite(options.alpha) && options.alpha > 0 && options.alpha < 1 ? options.alpha : 0.05);
    const curveAlpha=fitSpec.curveAlpha??alpha;
    const fitAdmission=prepareXYFit(selected.map(point=>({...point,y:point.moments.mean})),{
      inputKind:SUMMARY_INPUT_KIND,observationUnit,mode,method,alpha,curveAlpha,fitSpec,
      domain,totalCount:selected.length,estimatorOptions:options});
    return {ok:true,fail,mode,method,fitSpec,profileRequested,selected,methods,n,distinctX,degree,throughOrigin,nonlinear,coefficientCount,parameterCount,xVals,yVals,frequencies,domain,weightedMean,yMean,withinSS,alpha,curveAlpha,observationUnit,fitAdmission};
  }

  regressionTools.planSummaryXYFit = (points, options = {}) => {
    const input=prepareSummaryRegressionInput(points,options);
    return input.ok ? input.fitAdmission : null;
  };

  regressionTools.fitSummaryRegression = function fitSummaryRegression(points, options = {}){
    const input=prepareSummaryRegressionInput(points,options);
    if(!input.ok) return input;
    const {fail,mode,method,fitSpec,profileRequested,selected,methods,n,distinctX,degree,throughOrigin,nonlinear,coefficientCount,parameterCount,xVals,yVals,frequencies,domain,weightedMean,yMean,withinSS,alpha,curveAlpha,observationUnit,fitAdmission}=input;
    const reusable=options.xyFitCache?.lookup(fitAdmission);
    if(reusable) return reusable;
    if(nonlinear){
      // Within-cell variation can make total SS positive even when every
      // mean is identical. It does not identify a nonlinear curve shape.
      if(yVals.every(value => value === yVals[0])) return fail('Nonlinear regression requires variation between the entered means.');
      const sst = selected.reduce((sum, point) => sum + point.moments.M2 + point.moments.n * Math.pow(point.moments.mean - yMean, 2), 0);
      if(!Number.isFinite(sst) || !(sst > 0)) return fail('Total response variation is zero or cannot be represented.');
      const normalizedPoints = selected.map(point => ({ ...point, y: point.moments.mean }));
      const model = nonlinear.fit({ points: normalizedPoints, domain, alpha, method, options,
        xScale: fitSpec.xScale, parameterConfidenceMethod: fitSpec.raw.parameterConfidenceMethod,
        initialValues:fitSpec.raw.initialValues, parameters:fitSpec.raw.parameters,
        frequencySample: { n, frequencies, withinSS, sst, distinctX } });
      const failure=admitSummaryNonlinearEstimate(model,coefficientCount,normalizedPoints,sst,withinSS,profileRequested);
      if(failure){
        const result=fail(failure);
        result.fitOutcome.parameterIdentification=model?.diagnostics?.parameterIdentification||'not-assessed';
        return result;
      }
      model.ok = true;
      model.inputKind = SUMMARY_INPUT_KIND;
      model.fitMethod = method;
      model.fitSpec = { ...fitSpec.raw, observationUnit, ...(nonlinear.concentrationScale ? { xScale: fitSpec.xScale } : {}) };
      const uncertaintyMethod=model.metrics.inferenceAvailable
        ? (profileRequested?'Where available, parameter intervals use extra sum-of-squares profiling; curve bands use a local Jacobian approximation.':'Where available, Wald intervals use a local Jacobian approximation.')
        : (model.profileLikelihood?.available
          ? 'Local covariance is unavailable; only established profile confidence limits are reported.'
          : 'No inferential uncertainty is reported for the descriptive curve.');
      appendModelWarning(model, `${methods} Nonlinear ordinary least squares on the original Y scale. ${uncertaintyMethod} Individual residual diagnostics and MAE are unavailable.`);
      if(regressionTools.summaryRegressionUsesLogConcentration(mode, fitSpec.xScale)) appendModelWarning(model, 'X values are log10 concentrations, not raw concentrations.');
      applyGaussianLikelihood(model);
      addRegressionStabilityWarnings(model);
      return completeXYFit(model,fitAdmission,options.xyFitCache);
    }
    const center = throughOrigin ? 0 : weightedMean(xVals);
    const scale = xVals.reduce((max, x) => Math.max(max, Math.abs(x - center)), 0);
    if(!Number.isFinite(scale) || !(scale > 0)) return fail('The X design is numerically degenerate.');
    const basis = x => throughOrigin ? [x / scale]
      : Array.from({ length: parameterCount }, (_, power) => Math.pow((x - center) / scale, power));
    const solved = solveFrequencyLeastSquares(xVals.map(basis), yVals, frequencies);
    if(!hasFiniteVector(solved.coefficients) || !hasFiniteMatrix(solved.xtxInv) || solved.rank !== parameterCount){
      return fail('The regression design is rank deficient.');
    }
    const transform = throughOrigin ? [[1 / scale]] : buildPolynomialTransform(degree, center, scale);
    const transformed = multiplyPlainMatrices(transform, solved.coefficients.map(value => [value]));
    const covarianceBase = transformCovariance(solved.xtxInv, transform);
    if(!hasFiniteMatrix(transformed) || !hasFiniteMatrix(covarianceBase)) return fail('Regression coefficients cannot be represented at the original X scale.');
    const coefficients = transformed.map(row => row[0]);
    // A summary linear fit must transport the same serializable evaluation
    // basis as the raw fit; a live closure alone cannot serve cold predictions.
    const predictionBasis = mode==='linear' ? {kind:'scaled-linear',xOrigin:center,xScale:scale,
      xCenter:0,yOrigin:0,yScale:1,yCenter:solved.coefficients[0],slope:solved.coefficients[1]} : null;
    const predict = predictionBasis ? x => predictFromBasis(predictionBasis,x)
      : x => basis(x).reduce((sum, value, index) => sum + value * solved.coefficients[index], 0);
    const predictions = xVals.map(predict);
    let sse = 0, sst = 0;
    // Pool the pure-error moments at repeated X using the parallel variance
    // identity. Separate rows at equal X need not share the same mean.
    const byX = new Map();
    selected.forEach(({ x, moments }, index) => {
      const residual = moments.mean - predictions[index];
      const baseline = throughOrigin ? moments.mean : moments.mean - yMean;
      sse += moments.M2 + moments.n * residual * residual;
      sst += moments.M2 + moments.n * baseline * baseline;
      const prior = byX.get(x);
      if(!prior){ byX.set(x, { ...moments }); return; }
      const total = prior.n + moments.n;
      const delta = moments.mean - prior.mean;
      byX.set(x, { n: total, mean: prior.mean + delta * moments.n / total,
        M2: prior.M2 + moments.M2 + delta * delta * (prior.n / total) * moments.n });
    });
    const degreesOfFreedom = n - parameterCount;
    if(withinSS === 0 && sse <= 64 * Number.EPSILON * Number.EPSILON * sst){
      return fail('Residual variation is indistinguishable from numerical roundoff.');
    }
    if(!Number.isFinite(sse) || !Number.isFinite(sst) || !(sse > 0) || !(sst > 0)){
      return fail('Residual or total variation is zero or cannot be represented. Inferential regression is unavailable.');
    }
    const residualMoments = { n, sse };
    const termLabels = throughOrigin ? ['Slope'] : coefficients.map((_, i) => i === 0 ? 'Intercept' : i === 1 && degree === 1 ? 'Slope' : formatPolynomialPowerLabel(i));
    const coefficientStats = buildCoefficientStats({ coefficients, xtxInv: covarianceBase, residualMoments, alpha, termLabels, degreesOfFreedom });
    const coefficientCovariance = buildCoefficientCovariance({ xtxInv: covarianceBase, residualMoments, coefficientCount: parameterCount });
    const intervalInfo = buildIntervalSamples({ xtxInv: solved.xtxInv, coefficients: solved.coefficients, residualMoments, domain, alpha:curveAlpha, basisBuilder: basis, sampleCount: degree === 1 ? 120 : 160 });
    if(coefficientStats.length !== parameterCount || !coefficientStats.every(row => Number.isFinite(row.standardError) && Number.isFinite(row.ciLow) && Number.isFinite(row.ciHigh))
      || !hasFiniteMatrix(coefficientCovariance) || !intervalInfo.summary || !intervalInfo.samples.every(row => [row.y, row.ciLow, row.ciHigh, row.piLow, row.piHigh].every(Number.isFinite))){
      return fail('Regression uncertainty could not be calculated.');
    }
    const ssPureError = Array.from(byX.values()).reduce((sum, item) => sum + item.M2, 0);
    // Compute lack-of-fit directly, avoiding cancellation against pure error.
    const ssLackOfFit = Array.from(byX, ([x, item]) => item.n * Math.pow(item.mean - predict(x), 2)).reduce((sum, value) => sum + value, 0);
    const dfPureError = n - distinctX, dfLackOfFit = distinctX - parameterCount;
    const lofF = dfLackOfFit > 0 && dfPureError > 0 && ssPureError > 0
      ? (ssLackOfFit / dfLackOfFit) / (ssPureError / dfPureError) : NaN;
    const lofP = Number.isFinite(lofF) ? fUpperTailPValue(lofF, dfLackOfFit, dfPureError) : NaN;
    const r2 = 1 - sse / sst;
    const predictorCount = throughOrigin ? 1 : degree;
    const explainedSS = predictions.reduce((sum, prediction, i) => sum + frequencies[i] * Math.pow(prediction - (throughOrigin ? 0 : yMean), 2), 0);
    const modelF = (explainedSS / predictorCount) / (sse / degreesOfFreedom);
    const modelP = fUpperTailPValue(modelF, predictorCount, degreesOfFreedom);
    const intercept = throughOrigin ? 0 : coefficients[0];
    const slope = throughOrigin ? coefficients[0] : coefficients[1];
    const parameters = Object.fromEntries(coefficients.map((value, i) => [termLabels[i], value]));
    const primaryParameter = degree === 1 ? { label: 'Slope', value: slope }
      : { label: degree === 2 ? 'Quadratic coefficient' : 'Cubic coefficient', value: coefficients[degree] };
    const residuals = summarizeFrequencyResiduals(selected, predictions, n);
    if(![ssPureError, ssLackOfFit, modelF, modelP, residuals.mean, residuals.sd].every(Number.isFinite)) return fail('Regression diagnostics cannot be represented.');
    const model = {
      ok: true, inputKind: SUMMARY_INPUT_KIND, mode, fitMethod: 'ols', coefficients, predictions, predict, domain,
      ...(predictionBasis?{predictionBasis,linearPredictionGeometry:linearPredictionGeometry(selected,solved.xtxInv,alpha)}:{}),
      fitSpec: {...fitSpec.raw,observationUnit,...(fitSpec.curveAlpha===null?{}:{alpha})}, coefficientStats, coefficientCovariance,
      metrics: { sampleSize: n, summaryPointCount: selected.length, distinctXCount: distinctX, predictors: predictorCount,
        sse, sst, r2, ...(throughOrigin ? { r2Kind: 'uncentered' } : {}),
        adjR2: 1 - (1 - r2) * ((throughOrigin ? n : n - 1) / degreesOfFreedom),
        rmse: Math.sqrt(sse / n), syx: Math.sqrt(sse / degreesOfFreedom), degreesOfFreedom, parameterCount, inferenceAvailable: true, mae: NaN,
        modelF, modelP, modelDf1: predictorCount, modelDf2: degreesOfFreedom, modelTestScale:'Y',
        conditionNumber: solved.conditionNumber },
      residuals,
      diagnostics: { lackOfFit: { available: Number.isFinite(lofP), hasReplicates: dfPureError>0, ssPureError, ssLackOfFit,
        dfPureError, dfLackOfFit, fStatistic: lofF, pValue: lofP },
        runsTest: { available: false, message: 'Individual residual order is not available.' } },
      intervals: { alpha:curveAlpha, tCritical: intervalInfo.tCritical, degreesOfFreedom, samples: intervalInfo.samples, summary: intervalInfo.summary },
      summary: { intercept, slope, parameters, primaryParameter,
        equation: throughOrigin ? `y = ${formatEquationNumber(slope)}x` : degree === 1 ? formatLinearEquation(intercept, slope) : formatPolynomialEquation(coefficients),
        numericalBasis: { kind: 'centered-scaled-polynomial', center, scale, conditionNumber: solved.conditionNumber } },
      warnings: [methods+' Ordinary least squares on the original Y scale. Individual residual diagnostics and MAE are unavailable.']
    };
    applyGaussianLikelihood(model);
    addRegressionStabilityWarnings(model);
    return completeXYFit(model,fitAdmission,options.xyFitCache);
  };

  const cloneRegressionPlainObject = (value) => {
    if(!value || typeof value !== 'object'){
      return {};
    }
    try{
      return JSON.parse(JSON.stringify(value));
    }catch(err){
      regressionDebug('cloneRegressionPlainObject fallback', { message: err?.message || String(err) });
      return { ...value };
    }
  };

  const stripGroupedGlobalFitSpec = (fitSpec) => {
    const cloned = cloneRegressionPlainObject(fitSpec || {});
    if(cloned && typeof cloned === 'object'){
      delete cloned.globalFit;
    }
    return cloned;
  };

  const collectGroupedSharedParametersFromConstraints = (parameters) => {
    if(!parameters || typeof parameters !== 'object'){
      return [];
    }
    return Object.entries(parameters)
      .filter(([, rule]) => {
        if(!rule || typeof rule !== 'object'){
          return false;
        }
        const sharedValue = rule.shared ?? rule.share ?? rule.global ?? null;
        if(typeof sharedValue === 'boolean'){
          return sharedValue;
        }
        const normalized = String(sharedValue || '').trim().toLowerCase();
        return normalized === 'true' || normalized === 'shared' || normalized === 'global' || normalized === 'yes';
      })
      .map(([name]) => String(name || '').trim())
      .filter(Boolean);
  };

  const normalizeGroupedGlobalFitSpec = (rawValue, fallbackParameters, {legacyScatter=false}={}) => {
    const fallbackShared = collectGroupedSharedParametersFromConstraints(fallbackParameters);
    const raw = rawValue && typeof rawValue === 'object' ? rawValue : null;
    if(!raw && !fallbackShared.length){
      return { value: null, error: null };
    }
    if(rawValue != null && (!raw || Array.isArray(raw))){
      return { value: null, error: 'Grouped global-fit JSON must be an object.' };
    }
    const rawShared = raw?.sharedParameters ?? raw?.shared ?? raw?.parameters ?? fallbackShared;
    const normalizeNames = (input) => {
      if(Array.isArray(input)){
        return input.map(item => String(item || '').trim()).filter(Boolean);
      }
      if(typeof input === 'string'){
        const trimmed = input.trim();
        if(!trimmed){
          return [];
        }
        if(legacyScatter && (trimmed==='*'||/^all$/i.test(trimmed)))return ['__all__'];
        if(!legacyScatter && trimmed.startsWith('[')){
          try{
            return normalizeNames(JSON.parse(trimmed));
          }catch(err){
            return trimmed.split(',').map(part => part.trim()).filter(Boolean);
          }
        }
        return trimmed.split(',').map(part => part.trim()).filter(Boolean);
      }
      if(!legacyScatter && input && typeof input === 'object'){
        return Object.entries(input)
          .filter(([, enabled]) => !!enabled)
          .map(([name]) => String(name || '').trim())
          .filter(Boolean);
      }
      return [];
    };
    const sharedParameters = Array.from(new Set(normalizeNames(rawShared))).filter(Boolean);
    const enabled = raw
      ? (typeof raw.enabled === 'boolean'
        ? raw.enabled
        : (sharedParameters.length > 0))
      : (sharedParameters.length > 0);
    const compareCommonCurve = raw && Object.prototype.hasOwnProperty.call(raw, 'compareCommonCurve')
      ? (legacyScatter?!!raw.compareCommonCurve:raw.compareCommonCurve !== false)
      : true;
    const useSharedFitForRendering = raw && Object.prototype.hasOwnProperty.call(raw, 'useSharedFitForRendering')
      ? (legacyScatter?!!raw.useSharedFitForRendering:raw.useSharedFitForRendering !== false)
      : true;
    const maxIterations = Number(raw?.maxIterations);
    const tolerance = Number(raw?.tolerance);
    return {
      value: raw || enabled
        ? {
            enabled,
            sharedParameters,
            compareCommonCurve,
            useSharedFitForRendering,
            maxIterations: legacyScatter?(Number.isFinite(maxIterations)?Math.max(20,Math.min(300,Math.round(maxIterations))):80)
              : Number.isFinite(maxIterations)?Math.max(10,Math.round(maxIterations)):undefined,
            tolerance: legacyScatter?(Number.isFinite(tolerance)?Math.max(1e-9,Math.min(1,tolerance)):1e-6)
              : Number.isFinite(tolerance)?Math.max(1e-12,tolerance):undefined
          }
        : null,
      error: null
    };
  };

  regressionTools.normalizeGroupedGlobalFitSpec=normalizeGroupedGlobalFitSpec;

  const extractGroupedRegressionParameterInfo = (model) => {
    const values = {};
    const available = [];
    const fitted = [];
    const add = (bucket, name, value) => {
      const key = String(name || '').trim();
      if(!key || !Number.isFinite(value)){
        return;
      }
      if(!Object.prototype.hasOwnProperty.call(values, key)){
        values[key] = Number(value);
      }
      if(Array.isArray(bucket) && !bucket.includes(key)){
        bucket.push(key);
      }
      if(!available.includes(key)){
        available.push(key);
      }
    };
    if(Array.isArray(model?.fittedParameterNames)){
      model.fittedParameterNames.forEach((name, index) => add(fitted, name, model.coefficients?.[index]));
      return { values, availableNames: available, fittedNames: fitted };
    }
    const coefficientStats = Array.isArray(model?.coefficientStats) ? model.coefficientStats : [];
    coefficientStats.forEach(stat => add(fitted, stat?.term, stat?.estimate));
    const params = model?.summary?.parameters;
    if(params && typeof params === 'object'){
      Object.entries(params).forEach(([name, value]) => add(null, name, value));
    }
    add(fitted, 'Intercept', model?.summary?.intercept);
    add(fitted, 'Slope', model?.summary?.slope);
    return { values, availableNames: available, fittedNames: fitted };
  };

  const GROUPED_PARAMETER_ALIAS_BY_MODE = {
    doseresponse3pl: { ic50: 'LogIC50' }
  };

  const resolveGroupedSharedParameter = (requestedName, availableNames, fittedNames, mode) => {
    const target = String(requestedName || '').trim();
    if(!target){
      return '';
    }
    const available = Array.isArray(availableNames) ? availableNames : [];
    const fitted = Array.isArray(fittedNames) && fittedNames.length ? fittedNames : available;
    if(fitted.includes(target)){
      return target;
    }
    const lowerTarget = target.toLowerCase();
    const direct = fitted.find(name => String(name || '').trim().toLowerCase() === lowerTarget);
    if(direct){
      return direct;
    }
    const modeAliases = GROUPED_PARAMETER_ALIAS_BY_MODE[String(mode || '').trim().toLowerCase()] || null;
    const aliasTarget = modeAliases ? modeAliases[lowerTarget] : '';
    if(aliasTarget){
      const aliasMatch = fitted.find(name => String(name || '').trim().toLowerCase() === String(aliasTarget).trim().toLowerCase());
      if(aliasMatch){
        return aliasMatch;
      }
    }
    const fallback = available.find(name => String(name || '').trim().toLowerCase() === lowerTarget);
    if(fallback && fitted.includes(fallback)){
      return fallback;
    }
    return '';
  };

  const buildGroupedFixedConstraintSpec = (baseConstraints, fixedValues) => {
    const merged = cloneRegressionPlainObject(baseConstraints || {});
    Object.entries(fixedValues || {}).forEach(([name, value]) => {
      const current = merged[name] && typeof merged[name] === 'object' ? merged[name] : {};
      merged[name] = {
        ...current,
        value,
        lower: value,
        upper: value,
        fixed: true
      };
      delete merged[name].shared;
      delete merged[name].share;
      delete merged[name].global;
    });
    return merged;
  };

  const buildGroupedFixedInitialValues = (baseInitialValues, fallbackValues, fixedValues) => ({
    ...cloneRegressionPlainObject(baseInitialValues || {}),
    ...cloneRegressionPlainObject(fallbackValues || {}),
    ...(fixedValues || {})
  });

  const clampGroupedValue = (value, lower, upper) => {
    let next = Number(value);
    if(!Number.isFinite(next)){
      next = 0;
    }
    if(Number.isFinite(lower) && next < lower){
      next = lower;
    }
    if(Number.isFinite(upper) && next > upper){
      next = upper;
    }
    return next;
  };

  const optimizeGroupedSharedParameters = (startVector, evaluate, bounds, options = {}) => {
    const dims = Array.isArray(startVector) ? startVector.length : 0;
    if(!dims){
      return { bestVector: [], evaluation: evaluate([]), iterations: 0, converged: true };
    }
    const tolerance = Number.isFinite(options?.tolerance) ? Math.max(1e-9, Number(options.tolerance)) : 1e-6;
    const maxIterations = Number.isFinite(options?.maxIterations) ? Math.max(10, Math.round(Number(options.maxIterations))) : 80;
    const clampVector = (vector) => vector.map((value, index) => clampGroupedValue(value, bounds[index]?.lower, bounds[index]?.upper));
    let current = clampVector(startVector);
    let currentEval = evaluate(current);
    let steps = current.map((value, index) => {
      const lower = bounds[index]?.lower;
      const upper = bounds[index]?.upper;
      const width = Number.isFinite(lower) && Number.isFinite(upper) && upper > lower ? (upper - lower) : NaN;
      if(Number.isFinite(width) && width > 0){
        return Math.max(width * 0.2, tolerance * 10);
      }
      const magnitude = Math.abs(Number(value));
      return Math.max(magnitude * 0.2, 0.1, tolerance * 10);
    });
    let iterations = 0;
    while(iterations < maxIterations){
      let improved = false;
      for(let dim = 0; dim < dims; dim += 1){
        const baseValue = current[dim];
        const deltas = [steps[dim], -steps[dim]];
        for(let j = 0; j < deltas.length; j += 1){
          const candidate = current.slice();
          candidate[dim] = clampGroupedValue(baseValue + deltas[j], bounds[dim]?.lower, bounds[dim]?.upper);
          if(Math.abs(candidate[dim] - baseValue) <= tolerance){
            continue;
          }
          const candidateEval = evaluate(candidate);
          if(candidateEval && Number.isFinite(candidateEval.objective) && candidateEval.objective < currentEval.objective){
            current = candidate;
            currentEval = candidateEval;
            improved = true;
            break;
          }
        }
      }
      if(!improved){
        steps = steps.map(step => step * 0.5);
        if(steps.every(step => step <= tolerance * 4)){
          break;
        }
      }
      iterations += 1;
    }
    return {
      bestVector: current,
      evaluation: currentEval,
      iterations,
      converged: steps.every(step => step <= tolerance * 4)
    };
  };

  const computeInformationCriteria = (sse,n,k) =>
    Shared.stats.gaussianRegressionCriteria({sse,sampleSize:n,meanParameterCount:k});
  regressionTools.computeInformationCriteria=computeInformationCriteria;

  // Explicit admission: only estimators that maximize an ordinary Gaussian
  // likelihood on original Y qualify. Log-response and discrete likelihoods
  // supply their own contract; robust/weighted/smoothing estimates do not.
  const gaussianMeanModels=new Set(['linear','linearThroughOrigin','quadratic','cubic','doseResponse3pl',
    'doseResponse4pl','doseResponse5pl','onePhaseAssociation','onePhaseDecay','gaussian','gompertz',
    'bindingSaturation','bindingCompetitive','enzymeKineticsSubstrate','enzymeKineticsInhibition']);
  const applyGaussianLikelihood=(model)=>{
    if(!model||!gaussianMeanModels.has(model.mode)||model.fitMethod!=='ols') return;
    const metrics=model.metrics;
    const count=resolveModelParameterCount(model);
    // A successful full-rank linear design identifies its mean even with
    // zero residual variance. Nonlinear fits additionally require certified
    // convergence and parameter identification.
    const linearMean=['linear','linearThroughOrigin','quadratic','cubic'].includes(model.mode);
    const eligible=metrics.converged!==false&&(linearMean||metrics.inferenceAvailable!==false||count===0);
    Object.assign(metrics,computeInformationCriteria(eligible?metrics.sse:NaN,metrics.sampleSize,count));
  };
  const groupedLikelihoodFamily=mode=>{
    const id=resolveModelId(mode);
    if(gaussianMeanModels.has(id)) return 'gaussian';
    if(['exponential','power'].includes(id)) return 'lognormal-regression';
    return null;
  };
  regressionTools.supportsGroupedLikelihoodComparison=mode=>groupedLikelihoodFamily(mode)!==null;

  const computeDerivedLinearStats = regressionModel => {
    const mode = String(regressionModel?.mode || '').toLowerCase();
    if(mode !== 'linear' && mode !== 'linearthroughorigin'){
      return null;
    }
    const coefficientStats = Array.isArray(regressionModel?.coefficientStats) ? regressionModel.coefficientStats : [];
    const interceptStat = coefficientStats.find(stat => String(stat?.term || '').toLowerCase() === 'intercept') || null;
    const slopeStat = coefficientStats.find(stat => String(stat?.term || '').toLowerCase() === 'slope') || null;
    const intercept = Number.isFinite(interceptStat?.estimate)
      ? interceptStat.estimate
      : Number(regressionModel?.summary?.intercept);
    const slope = Number.isFinite(slopeStat?.estimate)
      ? slopeStat.estimate
      : Number(regressionModel?.summary?.slope);
    if(!Number.isFinite(slope) || slope === 0){
      return null;
    }
    const reciprocalSlope = 1 / slope;
    let reciprocalSlopeCi = null;
    // The reciprocal is monotone only on one side of zero. A confidence
    // interval that includes zero cannot be represented as a finite bounded
    // interval for 1/slope. Do not invert its endpoints into a false CI.
    if(Number.isFinite(slopeStat?.ciLow) && Number.isFinite(slopeStat?.ciHigh)
      && slopeStat.ciLow <= slope && slope <= slopeStat.ciHigh
      && (slopeStat.ciLow > 0 || slopeStat.ciHigh < 0)){
      const lo = 1 / slopeStat.ciLow;
      const hi = 1 / slopeStat.ciHigh;
      reciprocalSlopeCi = { low: Math.min(lo, hi), high: Math.max(lo, hi) };
    }
    let xIntercept = null;
    let xInterceptCi = null;
    if(Number.isFinite(intercept)){
      xIntercept = -intercept / slope;
      const covariance = Array.isArray(regressionModel?.coefficientCovariance)
        ? regressionModel.coefficientCovariance : null;
      // X-intercept is a parameter-derived interval, not a curve band.
      // Legacy coupled models retain their original interval critical value.
      const independent=regressionModel?.fitSpec?.curveConfidenceLevel!=null;
      const parameterAlpha=regressionModel?.fitSpec?.alpha;
      const df=regressionModel?.metrics?.residualDf ?? regressionModel?.metrics?.degreesOfFreedom;
      const tCritical=independent
        ? (Number.isFinite(parameterAlpha)&&parameterAlpha>0&&parameterAlpha<1&&df>0
          ? jStatLib?.studentt?.inv(1-parameterAlpha/2,df):NaN)
        : Number(regressionModel?.intervals?.tCritical);
      if(covariance && Number.isFinite(tCritical) && covariance.length >= 2){
        const varIntercept = Number(covariance?.[0]?.[0]);
        const varSlope = Number(covariance?.[1]?.[1]);
        const covInterceptSlope = Number(covariance?.[0]?.[1]);
        if(Number.isFinite(varIntercept) && Number.isFinite(varSlope) && Number.isFinite(covInterceptSlope)){
          const variance = (varIntercept / (slope * slope))
            + ((intercept * intercept * varSlope) / Math.pow(slope, 4))
            - ((2 * intercept * covInterceptSlope) / Math.pow(slope, 3));
          if(Number.isFinite(variance) && variance >= 0){
            const se = Math.sqrt(variance);
            xInterceptCi = {
              low: xIntercept - (tCritical * se),
              high: xIntercept + (tCritical * se)
            };
          }
        }
      }
    }
    return { xIntercept, xInterceptCi, reciprocalSlope, reciprocalSlopeCi };
  };
  if(!regressionTools.computeDerivedLinearStats){
    regressionTools.computeDerivedLinearStats = computeDerivedLinearStats;
  }

  const computeGroupedExtraSumSquaresF = (simplerSse, simplerDf, complexSse, complexDf) => {
    if(
      !Number.isFinite(simplerSse) || !Number.isFinite(simplerDf)
      || !Number.isFinite(complexSse) || !Number.isFinite(complexDf)
      || simplerDf <= complexDf || complexDf <= 0 || simplerSse < complexSse
    ){
      return null;
    }
    const df1 = simplerDf - complexDf;
    const df2 = complexDf;
    const numerator = (simplerSse - complexSse) / df1;
    const denominator = complexSse / df2;
    if(!(denominator > 0) || !(numerator >= 0)){
      return null;
    }
    const fStatistic = numerator / denominator;
    const pValue = Number.isFinite(fStatistic) ? fUpperTailPValue(fStatistic, df1, df2) : NaN;
    return { fStatistic, pValue, df1, df2 };
  };

  const XY_COMPARISON_CHOICES = Object.freeze([
    ['none','None (separate analyses)'],
    ['common','Overall curve difference'],
    ['slopes','Overall slope difference'],
    ['pairwiseSlopes','Pairwise slopes (Holm)']
  ]);
  regressionTools.normalizeXYComparisonIntent = (value, fallback='none') =>
    [...XY_COMPARISON_CHOICES.map(([id])=>id),'legacy'].includes(value)?value:fallback;

  // New inference is explicitly requested, and deliberately limited to
  // certified ordinary least-squares families. Legacy requests are separate.
  regressionTools.resolveXYComparisonPlan = ({mode,method='ols',fitSpec={},inputKind,seriesCount,intent,allowLegacy=false}={}) => {
    const requested=regressionTools.normalizeXYComparisonIntent(intent);
    const raw=inputKind!=='entered-summary-moments-v1';
    const linear=['linear','linearThroughOrigin','quadratic','cubic'].includes(mode);
    const advanced=Object.keys(fitSpec.parameters||{}).length>0
      || Object.keys(fitSpec.bounds||{}).length>0 || Object.keys(fitSpec.fixedParameters||{}).length>0
      || fitSpec.globalFit?.enabled===true;
    const eligible=raw&&seriesCount>=2&&method==='ols'&&linear&&!advanced;
    const choices=XY_COMPARISON_CHOICES.filter(([id])=>id==='none'
      || eligible&&(id==='common'||mode==='linear'));
    if(allowLegacy&&requested==='legacy')choices.push(['legacy','Saved comparison procedure (legacy)']);
    const available=choices.some(([id])=>id===requested);
    return {requested,effective:available?requested:'none',available,choices,
      reason:available?null:'This comparison requires at least two raw datasets and a supported unrestricted ordinary least-squares model.',
      assumption:'Independent observations with a common residual variance across datasets; grouping alone does not establish independence.'};
  };

  // Planned slope contrasts use the residual variance of ONE full model.
  // No data-dependent slope/intercept gate and no pair-specific variance.
  regressionTools.computeXYComparisons = (series, options={}) => {
    const groups=Array.isArray(series)?series:[];
    const plan=regressionTools.resolveXYComparisonPlan({...options,seriesCount:groups.length});
    if(plan.requested==='none'||plan.requested==='legacy')return null;
    if(!plan.available)return {ok:false,reason:plan.reason,intent:plan.requested};
    const fit=regressionTools.fitGroupedRegression(groups,{
      mode:options.mode,method:options.method||'ols',
      fitSpec:{...options.fitSpec,globalFit:{enabled:false,compareCommonCurve:plan.effective==='common'}}
    });
    const fail=reason=>({ok:false,reason,intent:plan.requested});
    if(!fit?.separate||fit.separate.series.length!==groups.length)return fail('All requested datasets must have estimable fits.');
    const {sse,df}=fit.separate;
    if(!(sse>0)||!(df>0))return fail('Comparison requires positive pooled residual variance and degrees of freedom.');
    const base={ok:true,intent:plan.effective,assumption:plan.assumption,df,pooledVariance:sse/df};
    if(plan.effective==='common'){
      const test=fit.commonCurve?.versusSeparate;
      return test&&Number.isFinite(test.pValue)?{...base,overall:test}:fail('Common curve comparison is not estimable.');
    }
    const estimates=fit.separate.series.map(({points,model},i)=>{
      const moments=Shared.numericMoments.collectPairs(points.map(p=>p.x),points.map(p=>p.y));
      return {id:groups[i].id??groups[i].sourceIndex??i,label:groups[i].label||groups[i].name||('Dataset '+(i+1)),
        slope:model.coefficients[1],xx:moments.M2X};
    });
    if(estimates.some(e=>!Number.isFinite(e.slope)||!(e.xx>0)||!Number.isFinite(e.xx)))return fail('Slope contrast requires nonconstant X in every dataset.');
    if(plan.effective==='slopes'){
      const scale=Math.max(...estimates.map(e=>e.xx));
      const weights=estimates.map(e=>e.xx/scale);
      const origin=estimates[0].slope;
      const center=estimates.reduce((n,e,i)=>n+weights[i]*(e.slope-origin),0)/weights.reduce((a,b)=>a+b,0);
      const increment=estimates.reduce((n,e)=>n+e.xx*((e.slope-origin)-center)**2,0);
      const df1=estimates.length-1, fStatistic=(increment/df1)/base.pooledVariance;
      const pValue=fUpperTailPValue(fStatistic,df1,df);
      return Number.isFinite(fStatistic)&&Number.isFinite(pValue)?{...base,overall:{fStatistic,pValue,df1,df2:df}}:fail('Slope test is not representable.');
    }
    const pairs=[];
    for(let i=0;i<estimates.length;i++)for(let j=i+1;j<estimates.length;j++){
      const a=estimates[i],b=estimates[j];
      const difference=a.slope-b.slope, se=Math.sqrt(base.pooledVariance*(1/a.xx+1/b.xx));
      const t=difference/se,p=2*Shared.stats.studentTUpperTail(Math.abs(t),df);
      if(!Number.isFinite(t)||!Number.isFinite(p))return fail('A planned slope contrast is not estimable.');
      pairs.push({idA:a.id,idB:b.id,labelA:a.label,labelB:b.label,difference,se,t,p});
    }
    const adjusted=Shared.stats.adjustPValues(pairs.map(p=>p.p),{method:'holm'});
    return {...base,correction:'holm',pairs:pairs.map((p,i)=>({...p,adjustedP:adjusted[i]}))};
  };

  if(!regressionTools.fitGroupedRegression){
    regressionTools.fitGroupedRegression = function fitGroupedRegression(groupedSeries, options = {}){
      const mode = resolveModelId(options?.mode || 'linear');
      const normalizedMode = String(mode || '').trim().toLowerCase();
      if(!groupedLikelihoodFamily(mode)){
        regressionDebug('fitGroupedRegression skipped unsupported mode', { mode: normalizedMode });
        return null;
      }
      const groups = (Array.isArray(groupedSeries) ? groupedSeries : [])
        .map((entry, index) => ({
          label: (entry?.label != null && String(entry.label).trim() !== '') ? String(entry.label).trim() : `Series ${index + 1}`,
          initialValues: entry?.initialValues,
          points: Array.isArray(entry?.points)
            ? entry.points
              .filter(pt => Number.isFinite(pt?.x) && Number.isFinite(pt?.y))
              .map(pt => ({ x: Number(pt.x), y: Number(pt.y) }))
            : []
        }));
      // Grouped fitting is all-series; never silently omit a source dataset.
      if(groups.length < 2 || groups.some(entry => entry.points.length < 3)){
        return null;
      }

      const fitMethod = typeof options?.method === 'string' ? options.method.toLowerCase() : 'ols';
      if(fitMethod!=='ols') return null;
      const prepared = regressionTools.validateFitSpec(mode, options.fitSpec, options);
      if(!prepared.ok) return null;
      options = { ...options, fitSpec: prepared.value };
      const baseFitSpec = stripGroupedGlobalFitSpec(options?.fitSpec || {});
      const seriesFitSpecs = groups.map(group => regressionTools.validateFitSpec(mode,
        group.initialValues == null ? baseFitSpec : {...baseFitSpec,initialValues:group.initialValues}, options));
      if(seriesFitSpecs.some(spec => !spec.ok)) return null;
      // Exactly the same admitted observations for all candidates. Count
      // equality below checks that no estimator discarded additional rows.
      const family=groupedLikelihoodFamily(mode);
      const range=normalizeFitSpec({fitSpec:baseFitSpec}).range;
      const originalN=groups.reduce((sum,group)=>sum+group.points.length,0);
      for(const group of groups){
        group.points=group.points.filter(point=>pointInFitRange(point,range)&&responseInDomain(mode,point));
      }
      if(groups.some(group=>group.points.length<3)) return null;
      const globalSpecNormalized = normalizeGroupedGlobalFitSpec(options?.fitSpec?.globalFit || null, baseFitSpec.parameters);
      const globalSpec = globalSpecNormalized.value || null;
      const warnings = [];
      const admittedN=groups.reduce((sum,group)=>sum+group.points.length,0);
      if(admittedN<originalN) warnings.push('Fit range/domain filtering retained '+admittedN+' of '+originalN+' observations for EVERY candidate.');
      const logJacobian=family==='lognormal-regression'?-groups.reduce((sum,group)=>sum+group.points.reduce((sub,point)=>sub+Math.log(point.y),0),0):0;
      const criteria=(sse,n,k)=>Shared.stats.gaussianRegressionCriteria({family,sse,sampleSize:n,meanParameterCount:k,logJacobian});
      const objective=model=>model?.metrics?.likelihood?.objectiveSse;
      if(prepared?.migrated) warnings.push('Legacy shared 5PL location settings were migrated to LogLocation, not IC50.');
      if(globalSpecNormalized.error){
        warnings.push(globalSpecNormalized.error);
      }

      const fitSingle = (points, fitSpecOverride) => {
        try{
          return regressionTools.fitRegression(points, {
            ...options,
            mode,
            method: fitMethod,
            fitSpec: fitSpecOverride
          });
        }catch(err){
          console.error('fitGroupedRegression single fit failed', err);
          return null;
        }
      };

      const separateSeries = groups.map((group,index) => ({
        label: group.label,
        points: group.points,
        model: fitSingle(group.points, seriesFitSpecs[index].value)
      }));
      const comparable=(model,n)=>model?.metrics?.sampleSize===n&&model.metrics.likelihood?.family===family
        &&model.metrics.likelihood.meanFitAvailable===true;
      if(separateSeries.some(entry => !comparable(entry.model,entry.points.length))){
        warnings.push('Separate grouped fits could not be computed for all series.');
        return {
          mode,
          fitMethod,
          globalSpec,
          activeKind: 'separate',
          separate: null,
          commonCurve: null,
          sharedFit: null,
          activeSeries: [],
          warnings
        };
      }

      const totalN = separateSeries.reduce((sum, entry) => sum + entry.model.metrics.sampleSize, 0);
      const separateParamInfo = separateSeries.map(entry => extractGroupedRegressionParameterInfo(entry.model));
      const separateParameterCount = separateSeries.reduce((sum, entry) => sum + (resolveModelParameterCount(entry.model) || 0), 0);
      const separateSse = separateSeries.reduce((sum, entry) => sum + objective(entry.model), 0);
      const separateDf = totalN - separateParameterCount;

      let commonCurve = null;
      if(!globalSpec || globalSpec.compareCommonCurve !== false){
        const pooledPoints = groups.flatMap(group => group.points.map(pt => ({ ...pt })));
        const commonModel = fitSingle(pooledPoints, baseFitSpec);
        if(comparable(commonModel,totalN)){
          const commonParameterCount = resolveModelParameterCount(commonModel) || 0;
          commonCurve = {
            label: 'Common curve',
            model: commonModel,
            sse: objective(commonModel),
            parameterCount: commonParameterCount,
            df: totalN - commonParameterCount,
            infoCriteria: criteria(objective(commonModel), totalN, commonParameterCount),
            versusSeparate: computeGroupedExtraSumSquaresF(objective(commonModel), totalN - commonParameterCount, separateSse, separateDf)
          };
        }else{
          warnings.push('Common pooled curve could not be fitted; only separate fits are available for comparison.');
        }
      }

      let sharedFit = null;
      if(globalSpec?.enabled && Array.isArray(globalSpec.sharedParameters) && globalSpec.sharedParameters.length){
        const availableNames = Array.from(new Set(separateParamInfo.flatMap(info => info.availableNames || [])));
        const fittedNames = Array.from(new Set(separateParamInfo.flatMap(info => info.fittedNames || [])));
        const rawRequestedShared = globalSpec.sharedParameters.slice();
        const aliasWarnings = [];
        const resolvedShared = rawRequestedShared
          .map(name => {
            const resolved = resolveGroupedSharedParameter(name, availableNames, fittedNames, normalizedMode);
            if(!resolved){
              return '';
            }
            if(String(resolved).trim().toLowerCase() !== String(name || '').trim().toLowerCase()){
              aliasWarnings.push(`${name} → ${resolved}`);
            }
            return resolved;
          })
          .filter(Boolean);
        const ignoredShared = rawRequestedShared.filter(name => !resolveGroupedSharedParameter(name, availableNames, fittedNames, normalizedMode));
        // Estimate a shared coordinate only if it was free in every
        // separate fit and each estimator supplies its constraint contract.
        const requestedShared = [...new Set(resolvedShared)].filter(name =>
          separateSeries.every(({ model }) => model.freeParameterNames?.includes(name)));
        const nonFreeShared = [...new Set(resolvedShared)].filter(name => !requestedShared.includes(name));
        if(nonFreeShared.length){
          warnings.push('Shared parameters not estimated (fixed or unsupported by the estimator): ' + nonFreeShared.join(', ') + '.');
        }
        if(aliasWarnings.length){
          warnings.push(`Shared parameter aliases resolved: ${Array.from(new Set(aliasWarnings)).join(', ')}.`);
        }
        if(ignoredShared.length){
          warnings.push(`Shared parameters not recognized and ignored: ${ignoredShared.join(', ')}.`);
        }
        if(requestedShared.length){
          const pooledParamValues = {};
          if(commonCurve?.model){
            pooledParamValues.common = extractGroupedRegressionParameterInfo(commonCurve.model);
          }
          const startVector = requestedShared.map(name => {
            const estimates = [];
            if(Number.isFinite(Number(pooledParamValues.common?.values?.[name]))){
              estimates.push(Number(pooledParamValues.common.values[name]));
            }
            separateParamInfo.forEach(info => {
              const candidate = Number(info?.values?.[name]);
              if(Number.isFinite(candidate)){
                estimates.push(candidate);
              }
            });
            if(!estimates.length){
              return 0;
            }
            return estimates.reduce((sum, value) => sum + value, 0) / estimates.length;
          });
          const bounds = requestedShared.map(name => {
            const rule = baseFitSpec?.parameters?.[name];
            return {
              lower: Number.isFinite(Number(rule?.lower)) ? Number(rule.lower) : NaN,
              upper: Number.isFinite(Number(rule?.upper)) ? Number(rule.upper) : NaN
            };
          });
          const evalCache = new Map();
          const evaluate = (vector) => {
            const key=JSON.stringify(vector);
            if(evalCache.has(key)){
              return evalCache.get(key);
            }
            const fixedValues = Object.fromEntries(requestedShared.map((name, index) => [name, vector[index]]));
            let totalSse = 0;
            let parameterCount = requestedShared.length;
            const series = [];
            for(let i = 0; i < groups.length; i += 1){
              const fallbackValues = separateParamInfo[i]?.values || {};
              const fitSpec = {
                ...baseFitSpec,
                initialValues: buildGroupedFixedInitialValues(seriesFitSpecs[i].value.initialValues, fallbackValues, fixedValues),
                parameters: buildGroupedFixedConstraintSpec(baseFitSpec?.parameters, fixedValues)
              };
              const model = fitSingle(groups[i].points, fitSpec);
              const sse = objective(model);
              if(!comparable(model,groups[i].points.length) || !Number.isFinite(sse)
                || model.metrics.sampleSize !== separateSeries[i].model.metrics.sampleSize
                || !Array.isArray(model.freeParameterNames)
                || requestedShared.some(name => model.freeParameterNames.includes(name)
                  || model.coefficients[model.fittedParameterNames.indexOf(name)] !== fixedValues[name])){
                const failed = { objective: Number.POSITIVE_INFINITY, totalSse: Number.POSITIVE_INFINITY, series: [], parameterCount: Number.POSITIVE_INFINITY };
                evalCache.set(key, failed);
                return failed;
              }
              totalSse += sse;
              parameterCount += resolveModelParameterCount(model);
              series.push({
                label: groups[i].label,
                points: groups[i].points,
                model
              });
            }
            const result = { objective: totalSse, totalSse, series, parameterCount, fixedValues };
            evalCache.set(key, result);
            return result;
          };
          const scales=nonlinearParameterScales(groups.flatMap(group=>group.points),requestedShared);
          const normalizedBounds=bounds.map((bound,i)=>({lower:bound.lower/scales[i],upper:bound.upper/scales[i]}));
          const toPhysical=vector=>vector.map((value,i)=>clampGroupedValue(value*scales[i],bounds[i]?.lower,bounds[i]?.upper));
          const optimization=optimizeGroupedSharedParameters(startVector.map((value,i)=>value/scales[i]),
            vector=>evaluate(toPhysical(vector)),normalizedBounds,{
            maxIterations: globalSpec?.maxIterations,
            tolerance: globalSpec?.tolerance
          });
          const bestVector=Array.isArray(optimization.bestVector)?toPhysical(optimization.bestVector):startVector;
          const final = evaluate(bestVector);
          const finalSeries = final.series;
          const finalSse = final.totalSse;
          const finalParamCount = final.parameterCount;
          if(optimization.converged && Number.isFinite(finalSse) && finalSeries.length === groups.length){
            const finalDf = totalN - finalParamCount;
            sharedFit = {
              sharedParameters: requestedShared,
              fixedValues: final.fixedValues,
              series: finalSeries,
              sse: finalSse,
              parameterCount: finalParamCount,
              df: finalDf,
              infoCriteria: criteria(finalSse, totalN, finalParamCount),
              optimizer: {
                iterations: optimization.iterations,
                converged: !!optimization.converged,
                tolerance: globalSpec?.tolerance,
                maxIterations: globalSpec?.maxIterations
              },
              versusSeparate: computeGroupedExtraSumSquaresF(finalSse, finalDf, separateSse, separateDf),
              versusCommon: commonCurve ? computeGroupedExtraSumSquaresF(commonCurve.sse, commonCurve.df, finalSse, finalDf) : null
            };
            // The individual covariance is conditional on the fitted shared
            // values, not the joint covariance of the global model.
            const conditional = 'Per-series intervals are conditional on estimated shared parameters; joint parameter uncertainty is not included.';
            warnings.push(conditional);
            finalSeries.forEach(({ model }) => {
              appendModelWarning(model, conditional);
              const reason="Per-series diagnostics are conditional on estimated shared parameters; independent-model inferential tests are unavailable.";
              if(model.residualContract){
                model.residualContract.normalQQ=false;
                model.residualContract.diagnosticReason=reason;
              }
              if(model.diagnostics) Object.assign(model.diagnostics,{normalQQ:false,reason,jarqueBera:NaN,jarqueBeraP:NaN,runsTest:null,lackOfFit:null,heteroscedasticity:null,reset:null,influence:null,note:null});
              Object.assign(model.metrics,computeInformationCriteria(NaN,model.metrics.sampleSize,resolveModelParameterCount(model)));
            });
          }else{
            warnings.push('Shared-parameter global fit failed for at least one group; separate fits remain available.');
          }
        }
      }

      const activeKind = (sharedFit && globalSpec?.useSharedFitForRendering !== false) ? 'shared' : 'separate';
      const activeSeries = activeKind === 'shared' ? (sharedFit?.series || []) : separateSeries;

      regressionDebug('fitGroupedRegression result', {
        mode: normalizedMode,
        groupCount: groups.length,
        activeKind,
        separateSse,
        commonCurveSse: commonCurve?.sse || null,
        sharedSse: sharedFit?.sse || null,
        warnings
      });

      return {
        mode: normalizedMode,
        fitMethod,
        globalSpec,
        activeKind,
        separate: {
          label: 'Separate curves',
          series: separateSeries,
          sse: separateSse,
          parameterCount: separateParameterCount,
          df: separateDf,
          infoCriteria: criteria(separateSse, totalN, separateParameterCount)
        },
        commonCurve,
        sharedFit,
        activeSeries,
        warnings
      };
    };
  }

  if(!regressionTools.createSummary){
    regressionTools.createSummary = function createRegressionSummary(model, {runtime=false}={}){
      if(!model) return null;
      const metrics = model.metrics || {};
      const residuals = model.residuals || {};
      const sanitizedParameters = {};
      if(model.summary?.parameters && typeof model.summary.parameters === 'object'){
        Object.keys(model.summary.parameters).forEach(key => {
          const value = model.summary.parameters[key];
          if(Number.isFinite(value)){
            sanitizedParameters[key] = ensureFiniteNumber(value);
          }else if(value != null){
            sanitizedParameters[key] = value;
          }
        });
      }
      const primaryParam = model.summary?.primaryParameter;
      const sanitizedPrimary = primaryParam && typeof primaryParam === 'object'
        ? {
            label: primaryParam.label || null,
            value: Number.isFinite(primaryParam.value) ? primaryParam.value : NaN
          }
        : null;
      const result={
        mode: model.mode,
        ...(model.ok === false ? { ok: false, failureReason: model.failureReason || model.message } : {}),
        ...(model.diagnosticOnly===true?{diagnosticOnly:true}:{}),
        ...(model.fitOutcome ? {fitOutcome:{...model.fitOutcome}} : {}),
        fitMethod: model.fitMethod || 'ols',
        ...(model.predictionBasis?{predictionBasis:model.predictionBasis}:{}),
        ...(model.linearPredictionGeometry?{linearPredictionGeometry:model.linearPredictionGeometry}:{}),
        ...(model.predictionGeometry?{predictionGeometry:model.predictionGeometry}:{}),
        ...(model.xyFitIdentity?{xyFitIdentity:{...model.xyFitIdentity}}:{}),
        ...(model.residualContract?{residualContract:model.residualContract}:{}),
        ...(model.inputKind === SUMMARY_INPUT_KIND ? { inputKind: SUMMARY_INPUT_KIND } : {}),
        coefficients: Array.isArray(model.coefficients) ? model.coefficients.map(ensureFiniteNumber) : [],
        ...(Array.isArray(model.fittedParameterNames) ? { fittedParameterNames: model.fittedParameterNames.slice() } : {}),
        ...(Array.isArray(model.freeParameterNames) ? { freeParameterNames: model.freeParameterNames.slice() } : {}),
        metrics: {
          sampleSize: ensureFiniteNumber(metrics.sampleSize),
          ...(Number.isSafeInteger(metrics.parameterCount) && metrics.parameterCount >= 0
            ? { parameterCount: metrics.parameterCount } : {}),
          ...(Number.isSafeInteger(metrics.residualDf) ? { residualDf: metrics.residualDf } : {}),
          ...(model.inputKind === SUMMARY_INPUT_KIND ? {summaryPointCount:metrics.summaryPointCount,
            distinctXCount:metrics.distinctXCount,degreesOfFreedom:metrics.degreesOfFreedom}:{}),
          ...(Number.isFinite(metrics.syx)?{syx:metrics.syx}:{}),
          ...(Number.isFinite(metrics.modelF) && Number.isFinite(metrics.modelDf1) && Number.isFinite(metrics.modelDf2)
            ? {modelF:ensureFiniteNumber(metrics.modelF),modelP:ensurePValue(metrics.modelP),
               modelDf1:metrics.modelDf1,modelDf2:metrics.modelDf2,
               modelTestScale:metrics.modelTestScale||'Y'} : {}),
          r2: ensureFiniteNumber(metrics.r2),
          r2Kind: typeof metrics.r2Kind === 'string' ? metrics.r2Kind : null,
          adjR2: ensureFiniteNumber(metrics.adjR2),
          rmse: ensureFiniteNumber(metrics.rmse),
          mae: ensureFiniteNumber(metrics.mae),
          sse: ensureFiniteNumber(metrics.sse),
          weightedSSE: ensureFiniteNumber(metrics.weightedSSE),
          orthogonalSSE: ensureFiniteNumber(metrics.orthogonalSSE),
          errorsInVariablesSSE: ensureFiniteNumber(metrics.errorsInVariablesSSE),
          sst: ensureFiniteNumber(metrics.sst),
          logLoss: ensureFiniteNumber(metrics.logLoss),
          iterations: ensureFiniteNumber(metrics.iterations),
          mape: ensureFiniteNumber(metrics.mape),
          smape: ensureFiniteNumber(metrics.smape),
          ...(metrics.likelihood?{likelihood:{...metrics.likelihood}}:{}),
          aic: ensureFiniteNumber(metrics.aic),
          aicc: ensureFiniteNumber(metrics.aicc),
          bic: ensureFiniteNumber(metrics.bic),
          horizon: ensureFiniteNumber(metrics.horizon),
          predictors: ensureFiniteNumber(metrics.predictors),
          selectionCriterion: typeof metrics.selectionCriterion === 'string' ? metrics.selectionCriterion : null,
          selectionScore: ensureFiniteNumber(metrics.selectionScore),
          tuningRmse: ensureFiniteNumber(metrics.tuningRmse),
          ...(typeof metrics.converged==='boolean'?{converged:metrics.converged}:{}),
          inferenceAvailable: typeof metrics.inferenceAvailable === 'boolean' ? metrics.inferenceAvailable : null
        },
        residuals: {
          mean: ensureFiniteNumber(residuals.mean),
          sd: ensureFiniteNumber(residuals.sd),
          min: ensureFiniteNumber(residuals.min),
          max: ensureFiniteNumber(residuals.max)
        },
        diagnostics: model.diagnostics ? {
          skewness: ensureFiniteNumber(model.diagnostics.skewness),
          kurtosis: ensureFiniteNumber(model.diagnostics.kurtosis),
          jarqueBera: ensureFiniteNumber(model.diagnostics.jarqueBera),
          jarqueBeraP: ensurePValue(model.diagnostics.jarqueBeraP),
          residualScale:model.diagnostics.residualScale||null,normalQQ:model.diagnostics.normalQQ===true,
          reason:model.diagnostics.reason||null,note:model.diagnostics.note||null,
          heteroscedasticity:model.diagnostics.heteroscedasticity||null,
          reset:model.diagnostics.reset||null,influence:model.diagnostics.influence||null,
          inferenceAvailable: typeof model.diagnostics.inferenceAvailable === 'boolean' ? model.diagnostics.inferenceAvailable : null,
          inferenceReason: model.diagnostics.inferenceReason || null,
          parameterIdentification: model.diagnostics.parameterIdentification || null,
          jacobianRank: ensureFiniteNumber(model.diagnostics.jacobianRank),
          conditionNumber: ensureFiniteNumber(model.diagnostics.conditionNumber),
          runsTest: model.diagnostics.runsTest ? {
            available: !!model.diagnostics.runsTest.available,
            runs: ensureFiniteNumber(model.diagnostics.runsTest.runs),
            expectedRuns: ensureFiniteNumber(model.diagnostics.runsTest.expectedRuns),
            variance: ensureFiniteNumber(model.diagnostics.runsTest.variance),
            z: ensureFiniteNumber(model.diagnostics.runsTest.z),
            pValue: ensurePValue(model.diagnostics.runsTest.pValue),
            nPositive: ensureFiniteNumber(model.diagnostics.runsTest.nPositive),
            nNegative: ensureFiniteNumber(model.diagnostics.runsTest.nNegative),
            message: model.diagnostics.runsTest.message || null
          } : null,
          lackOfFit: model.diagnostics.lackOfFit ? {
            available: !!model.diagnostics.lackOfFit.available,
            hasReplicates: !!model.diagnostics.lackOfFit.hasReplicates,
            ssPureError: ensureFiniteNumber(model.diagnostics.lackOfFit.ssPureError),
            ssLackOfFit: ensureFiniteNumber(model.diagnostics.lackOfFit.ssLackOfFit),
            dfPureError: ensureFiniteNumber(model.diagnostics.lackOfFit.dfPureError),
            dfLackOfFit: ensureFiniteNumber(model.diagnostics.lackOfFit.dfLackOfFit),
            fStatistic: ensureFiniteNumber(model.diagnostics.lackOfFit.fStatistic),
            pValue: ensurePValue(model.diagnostics.lackOfFit.pValue),
            message: model.diagnostics.lackOfFit.message || null
          } : null
        } : null,
        coefficientStats: Array.isArray(model.coefficientStats)
          ? model.coefficientStats.map(stat => ({
            term: stat.term,
            ...(stat.derived ? { derived: true } : {}),
            ...(stat.fixed ? {fixed:true} : {}),
            ...(stat.estimateStatus?{estimateStatus:stat.estimateStatus}:{}),
            estimate: ensureFiniteNumber(stat.estimate),
            standardError: ensureFiniteNumber(stat.standardError ?? stat.se),
            statistic: ensureFiniteNumber(stat.statistic ?? stat.zStatistic ?? stat.tStatistic),
            tStatistic: ensureFiniteNumber(stat.tStatistic ?? stat.statistic),
            zStatistic: ensureFiniteNumber(stat.zStatistic),
            statisticLabel: stat.statisticLabel || (stat.distribution === 'normal' ? 'z' : 't'),
            distribution: stat.distribution || null,
            pValue: ensurePValue(stat.pValue),
            ciLow: ensureFiniteNumber(stat.ciLow),
            ciHigh: ensureFiniteNumber(stat.ciHigh),
            ...(stat.confidenceMethod ? { confidenceMethod: stat.confidenceMethod,
              confidenceStatus: stat.confidenceStatus || null } : {})
          }))
          : [],
        profileLikelihood: model.profileLikelihood ? {
          method: model.profileLikelihood.method,
          available: model.profileLikelihood.available === true,
          status: ['complete','partial','unavailable'].includes(model.profileLikelihood.status)
            ? model.profileLikelihood.status : model.profileLikelihood.available ? 'complete' : 'unavailable',
          reason: model.profileLikelihood.reason || null,
          confidenceLevel: ensureFiniteNumber(model.profileLikelihood.confidenceLevel),
          numeratorDof: ensureFiniteNumber(model.profileLikelihood.numeratorDof),
          denominatorDof: ensureFiniteNumber(model.profileLikelihood.denominatorDof),
          baseSse: ensureFiniteNumber(model.profileLikelihood.baseSse),
          criticalSse: ensureFiniteNumber(model.profileLikelihood.criticalSse),
          parameters: (model.profileLikelihood.parameters || []).map(item => ({
            term: item.term, estimate: ensureFiniteNumber(item.estimate),
            lower: ensureFiniteNumber(item.lower), upper: ensureFiniteNumber(item.upper),
            lowerStatus: item.lowerStatus, upperStatus: item.upperStatus
          })),
          derived: (model.profileLikelihood.derived || []).map(item => ({
            term: item.term, estimate: ensureFiniteNumber(item.estimate),
            lower: ensureFiniteNumber(item.lower), upper: ensureFiniteNumber(item.upper)
          }))
        } : null,
        coefficientCovariance: Array.isArray(model.coefficientCovariance)
          ? model.coefficientCovariance.map(row => (
            Array.isArray(row) ? row.map(ensureFiniteNumber) : []
          ))
          : null,
        intervals: model.intervals ? {
          kind:model.intervals.kind||null,
          alpha: ensureFiniteNumber(model.intervals.alpha),
          tCritical: ensureFiniteNumber(model.intervals.tCritical ?? model.intervals.zCritical),
          degreesOfFreedom: ensureFiniteNumber(model.intervals.degreesOfFreedom),
          summary: model.intervals.summary ? {
            ciMin: ensureFiniteNumber(model.intervals.summary.ciMin),
            ciMax: ensureFiniteNumber(model.intervals.summary.ciMax),
            piMin: ensureFiniteNumber(model.intervals.summary.piMin),
            piMax: ensureFiniteNumber(model.intervals.summary.piMax)
          } : null
        } : null,
        summary: model.summary ? {
          intercept: ensureFiniteNumber(model.summary.intercept),
          slope: ensureFiniteNumber(model.summary.slope),
          equation: model.summary.equation || null,
          parameters: sanitizedParameters,
          primaryParameter: sanitizedPrimary,
          r2Kind: typeof model.summary.r2Kind === 'string' ? model.summary.r2Kind : (typeof metrics.r2Kind === 'string' ? metrics.r2Kind : null),
          numericalBasis: model.summary.numericalBasis && typeof model.summary.numericalBasis === 'object' ? {
            kind: model.summary.numericalBasis.kind || null,
            center: ensureFiniteNumber(model.summary.numericalBasis.center),
            scale: ensureFiniteNumber(model.summary.numericalBasis.scale),
            conditionNumber: ensureFiniteNumber(model.summary.numericalBasis.conditionNumber)
          } : null
        } : null,
        domain: model.domain || null,
        warnings: Array.isArray(model.warnings) ? model.warnings.slice() : [],
        forecast: model.forecast ? {
          horizon: ensureFiniteNumber(model.forecast.horizon),
          seasonLength: ensureFiniteNumber(model.forecast.seasonLength ?? model.forecast.parameters?.seasonLength),
          step: ensureFiniteNumber(model.forecast.step),
          parameters: typeof model.forecast.parameters === 'object' ? { ...model.forecast.parameters } : null,
          points: Array.isArray(model.forecast.points)
            ? model.forecast.points.slice(0, Math.min(model.forecast.points.length, 180)).map(pt => ({
                x: ensureFiniteNumber(pt.x),
                y: ensureFiniteNumber(pt.y),
                lower: ensureFiniteNumber(pt.lower ?? pt.ciLow ?? pt.piLow),
                upper: ensureFiniteNumber(pt.upper ?? pt.ciHigh ?? pt.piHigh)
              }))
            : []
        } : null,
        fitSpec: model.fitSpec && typeof model.fitSpec === 'object' ? {
          confidenceLevel: ensureFiniteNumber(model.fitSpec.confidenceLevel),
          ...(model.fitSpec.curveConfidenceLevel==null?{}:{curveConfidenceLevel:model.fitSpec.curveConfidenceLevel}),
          parameterConfidenceMethod: model.fitSpec.parameterConfidenceMethod === 'profile-likelihood'
            ? 'profile-likelihood' : 'wald',
          alpha: ensureFiniteNumber(model.fitSpec.alpha),
          xScale: normalizeDoseResponseXScale(model.fitSpec.xScale),
          range: model.fitSpec.range && typeof model.fitSpec.range === 'object' ? {
            minX: ensureFiniteNumber(model.fitSpec.range.minX),
            maxX: ensureFiniteNumber(model.fitSpec.range.maxX)
          } : null
        } : null
      };
      if(runtime){
        // A worker transfers full records and interval samples. The archive
        // is the compact form of the same result, not a second estimator.
        for(const key of ['coefficients','metrics','residuals','diagnostics',
          'coefficientStats','coefficientCovariance','profileLikelihood','intervals',
          'summary','domain','warnings','forecast','fitSpec']){
          if(Object.prototype.hasOwnProperty.call(model,key)) result[key]=model[key];
        }
      }
      return result;
    };
  }

  if(!regressionTools.sampleCurve){
    regressionTools.sampleCurve = function sampleCurve(model, options = {}){
      if(!model || typeof model.predict !== 'function'){ return []; }
      const domain = options.domain || model.domain;
      if(!domain){ return []; }
      const minX = Number.isFinite(options.minX) ? options.minX : domain.minX;
      const maxX = Number.isFinite(options.maxX) ? options.maxX : domain.maxX;
      if(!Number.isFinite(minX) || !Number.isFinite(maxX) || minX === maxX){ return []; }
      const defaultSampleCount = (model.mode === 'logistic' || model.mode === 'doseResponse4pl') ? 200 : 150;
      const sampleCount = Math.max(2, options.sampleCount || defaultSampleCount);
      const step = (maxX - minX) / (sampleCount - 1);
      const samples = [];
      for(let i = 0; i < sampleCount; i++){
        const x = i === sampleCount - 1 ? maxX : (minX + step * i);
        const y = model.predict(x);
        samples.push({ x, y });
      }
      console.debug('Debug:', debugNs, 'sampleCurve', { mode: model.mode, sampleCount: samples.length });
      return samples;
    };
  }
})(typeof window !== 'undefined' ? window : globalThis);
