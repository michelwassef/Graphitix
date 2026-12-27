/* Shared Box statistics and swarm model.
 * Pure computation layer used by both js/components/box.js and js/workers/box.worker.js.
 * Keep this file DOM-free: callers provide data/options and receive renderable models.
 */
(function(root){
  'use strict';

  const ctx = root || (typeof self !== 'undefined' ? self : (typeof window !== 'undefined' ? window : globalThis));
  const global = ctx;
  const Shared = ctx.Shared = ctx.Shared || {};
  if(!Shared.numericMoments){
    if(typeof require === 'function') Shared.numericMoments = require('./numericMoments.js');
    else if(typeof ctx.importScripts === 'function') ctx.importScripts('../shared/numericMoments.js');
  }
  const JSTAT_URL = '../../libs/jstat.min.js';
  const STATS_URL = '../shared/stats.js';
  const P_VALUE_FORMATTER_URL = '../shared/pValueFormatter.js';

  function logDebug(message, payload){
    if(typeof Shared.debug === 'function'){
      Shared.debug(message, payload);
    }
  }

  function ensureStats(){
    if(Shared.stats && typeof Shared.stats.adjustPValues === 'function'){
      return Shared.stats;
    }
    if(typeof ctx.importScripts === 'function'){
      ctx.importScripts(STATS_URL);
    }
    if(Shared.stats && typeof Shared.stats.adjustPValues === 'function'){
      return Shared.stats;
    }
    throw new Error('Shared.stats unavailable for Box statistics');
  }

  function getPValueFormatter(){
    if(Shared.pValueFormatter && typeof Shared.pValueFormatter.format === 'function'){
      return Shared.pValueFormatter;
    }
    if(typeof ctx.importScripts === 'function'){
      ctx.importScripts(P_VALUE_FORMATTER_URL);
    }
    return Shared.pValueFormatter && typeof Shared.pValueFormatter.format === 'function'
      ? Shared.pValueFormatter
      : null;
  }

  function toNumericPValue(value){
    const formatter = getPValueFormatter();
    if(typeof formatter?.toNumericValue === 'function'){
      return formatter.toNumericValue(value);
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
  }

  function isValidProbability(value){
    const numeric = toNumericPValue(value);
    return Number.isFinite(numeric) && numeric >= 0 && numeric <= 1;
  }

  function ensureJStat(){
    if(ctx.jStat){
      return ctx.jStat;
    }
    if(typeof ctx.importScripts === 'function'){
      ctx.importScripts(JSTAT_URL);
    }
    if(ctx.jStat){
      return ctx.jStat;
    }
    throw new Error('jStat unavailable for Box statistics');
  }

  const DEFAULT_CORRECTION = 'holm';
  const ASSUMPTION_ALPHA = 0.05;
  const ASSUMPTION_QQ_SAMPLE_LIMIT = 4000;
  const BOX_ROW_RANDOM_SPHERICITY_VERSION = 'row-random-sphericity-v1';
  // One million Float64 cells is about 8 MB per effect; larger corrections
  // are returned unavailable while descriptive ANOVA values remain available.
  const BOX_SPHERICITY_MAX_COVARIANCE_CELLS = 1_000_000;

  function sanitizeStatsAlternative(value){
    return value==='greater' || value==='less' ? value : 'two-sided';
  }

  function sanitizeStatsCiLevel(value, fallback=0.95){
    const numeric=Number(value);
    if(Number.isFinite(numeric) && numeric>0.5 && numeric<1){
      return numeric;
    }
    return fallback;
  }

  function resolveStudentTPValue(t, df, alternative){
    const safeAlternative=sanitizeStatsAlternative(alternative);
    if(!Number.isFinite(t) || !Number.isFinite(df) || !(df>0)){
      if(t===Infinity){
        return safeAlternative==='less' ? 1 : 0;
      }
      if(t===-Infinity){
        return safeAlternative==='greater' ? 1 : 0;
      }
      return NaN;
    }
    let stats=null;
    try{
      stats=ensureStats();
    }catch(err){
      logDebug('Debug: box stats Student t distribution unavailable',{ message:err?.message || String(err) });
    }
    const upper=stats?.studentTUpperTail;
    if(typeof upper==='function'){
      if(safeAlternative==='greater'){
        return resolvePValue(upper(t,df));
      }
      if(safeAlternative==='less'){
        return resolvePValue(upper(-t,df));
      }
    }
    return studentTTwoSidedPValue(t,df);
  }

  // Use the shared, regularized-beta-backed t quantile for all Box intervals.
  // jStat.studentt.inv has a measurable small-sample bias (~1e-8 in t),
  // which also affects ordinary Graphitix analyses, not just Prism imports.
  function resolveDirectionalTCritical(df, ciLevel, alternative){
    const quantile=ensureStats()?.studentTQuantile;
    if(typeof quantile!=='function' || !Number.isFinite(df) || !(df>0)) return NaN;
    const safeLevel=sanitizeStatsCiLevel(ciLevel,0.95);
    const probability=sanitizeStatsAlternative(alternative)==='two-sided'
      ? 1-((1-safeLevel)/2)
      : safeLevel;
    return quantile(probability,df);
  }

  function createTInterval(diff,se,df,options={}){
    // A hypothesis tail and the interval tail are separate choices. For
    // example, Prism reports a two-sided 95% CI alongside a one-sided t-test.
    // Legacy Graphitix analyses retain their existing tied default.
    const alternative=sanitizeStatsAlternative(options.ciAlternative ?? options.alternative);
    const ciLevel=sanitizeStatsCiLevel(options.ciLevel,0.95);
    const critical=resolveDirectionalTCritical(df,ciLevel,alternative);
    if(!Number.isFinite(diff) || !Number.isFinite(se) || !Number.isFinite(critical)){
      return { ciLow:NaN, ciHigh:NaN, ciLevel, alternative };
    }
    const margin=critical*se;
    if(alternative==='greater'){
      return { ciLow:diff-margin, ciHigh:Infinity, ciLevel, alternative };
    }
    if(alternative==='less'){
      return { ciLow:-Infinity, ciHigh:diff+margin, ciLevel, alternative };
    }
    return { ciLow:diff-margin, ciHigh:diff+margin, ciLevel, alternative };
  }

  function sanitizeStatsAlpha(value,fallback=0.05){
    const numeric=Number(value);
    if(Number.isFinite(numeric) && numeric>0 && numeric<0.5){
      return numeric;
    }
    return fallback;
  }
  function sanitizeStatsSeed(value,fallback=1337){
    const numeric=Math.round(Number(value));
    if(Number.isFinite(numeric)){
      return numeric;
    }
    return fallback;
  }
  function sanitizeResamplingMode(value){
    return value==='exact' || value==='monte-carlo' || value==='asymptotic' ? value : 'auto';
  }
  function sanitizeMonteCarloIterations(value,fallback=10000){
    const numeric=Math.round(Number(value));
    if(Number.isFinite(numeric) && numeric>=250 && numeric<=200000){
      return numeric;
    }
    return fallback;
  }
  function computeEtaSquared(ssEffect,ssTotal){
    if(!Number.isFinite(ssEffect) || !Number.isFinite(ssTotal) || ssTotal<=0){
      return NaN;
    }
    return clamp(ssEffect/ssTotal,0,1);
  }
  function computePartialEtaSquared(ssEffect,ssError){
    if(!Number.isFinite(ssEffect) || !Number.isFinite(ssError)){
      return NaN;
    }
    const denom=ssEffect+ssError;
    if(!(denom>0)){
      return NaN;
    }
    return clamp(ssEffect/denom,0,1);
  }
  function computeOmegaSquared(ssEffect,dfEffect,msError,ssTotal){
    if(!Number.isFinite(ssEffect) || !Number.isFinite(dfEffect) || !Number.isFinite(msError) || !Number.isFinite(ssTotal)){
      return NaN;
    }
    const denom=ssTotal+msError;
    if(!(denom>0)){
      return NaN;
    }
    return clamp((ssEffect-(dfEffect*msError))/denom,0,1);
  }
  function computeKruskalEpsilonSquared(H,k,n){
    if(!Number.isFinite(H) || !Number.isFinite(k) || !Number.isFinite(n)){
      return NaN;
    }
    const denom=n-k;
    if(!(denom>0)){
      return NaN;
    }
    return clamp((H-k+1)/denom,0,1);
  }
  function computeKendallsW(Q,n,k){
    if(!Number.isFinite(Q) || !Number.isFinite(n) || !Number.isFinite(k) || !(n>0) || !(k>1)){
      return NaN;
    }
    return clamp(Q/(n*(k-1)),0,1);
  }
  function createSeededRandom(seed){
    let rng=resolveStatsSeed({ seed }) >>> 0;
    return ()=>{
      rng=(rng*1664525 + 1013904223) >>> 0;
      return rng / 4294967295;
    };
  }
  function shuffleInPlace(array,nextRand){
    for(let i=array.length-1; i>0; i--){
      const j=Math.floor(nextRand() * (i + 1));
      const tmp=array[i];
      array[i]=array[j];
      array[j]=tmp;
    }
    return array;
  }
  function factorialInt(n){
    let value=1;
    for(let i=2; i<=n; i++){
      value*=i;
    }
    return value;
  }
  function multinomialCount(counts){
    const total=(Array.isArray(counts)?counts:[]).reduce((sum,val)=>sum+(Number(val)||0),0);
    let value=factorialInt(total);
    (Array.isArray(counts)?counts:[]).forEach(count=>{
      value/=factorialInt(Number(count)||0);
    });
    return value;
  }
  function createPooledAssignmentLabels(counts){
    const labels=[];
    (Array.isArray(counts)?counts:[]).forEach((count,groupIdx)=>{
      for(let i=0; i<(Number(count)||0); i++){
        labels.push(groupIdx);
      }
    });
    return labels;
  }
  function computeEmpiricalPValue(observed, sampled, alternative, options={}){
    const safeAlt=sanitizeStatsAlternative(alternative);
    const mode=options?.mode || 'absolute';
    const center=Number.isFinite(Number(options?.center)) ? Number(options.center) : 0;
    let hits=1;
    const total=(Array.isArray(sampled)?sampled.length:0)+1;
    const obs=Number(observed);
    (Array.isArray(sampled)?sampled:[]).forEach(value=>{
      const simulated=Number(value);
      if(!Number.isFinite(simulated)){
        return;
      }
      let extreme=false;
      if(safeAlt==='greater'){
        extreme=simulated>=obs;
      }else if(safeAlt==='less'){
        extreme=simulated<=obs;
      }else if(mode==='signed'){
        extreme=Math.abs(simulated-center)>=Math.abs(obs-center);
      }else{
        extreme=Math.abs(simulated)>=Math.abs(obs);
      }
      if(extreme){
        hits+=1;
      }
    });
    return hits/Math.max(total,1);
  }
  function enumerateRankAssignmentsExact(counts,visitor){
    const remaining=counts.slice();
    const k=remaining.length;
    const rankSums=new Array(k).fill(0);
    const total=remaining.reduce((sum,val)=>sum+val,0);
    function visit(rank){
      if(rank>total){
        visitor(rankSums);
        return;
      }
      for(let g=0; g<k; g++){
        if(remaining[g]<=0){
          continue;
        }
        remaining[g]-=1;
        rankSums[g]+=rank;
        visit(rank+1);
        rankSums[g]-=rank;
        remaining[g]+=1;
      }
    }
    visit(1);
  }
  function generatePermutations(values){
    const source=(Array.isArray(values)?values:[]).slice();
    const permutations=[];
    function visit(index){
      if(index>=source.length){
        permutations.push(source.slice());
        return;
      }
      for(let i=index; i<source.length; i++){
        const tmp=source[index];
        source[index]=source[i];
        source[i]=tmp;
        visit(index+1);
        source[i]=source[index];
        source[index]=tmp;
      }
    }
    visit(0);
    return permutations;
  }
  function tryResolveStudentizedRangeCritical(alpha,groups,df,initialGuess){
    let q=Number(initialGuess);
    let evaluations=0;
    if(!(Number.isFinite(q) && q>0)) return { critical:NaN,evaluations };
    for(let iteration=0;iteration<8;iteration+=1){
      evaluations+=1;
      const evaluation=studentizedRangeSurvivalAndDensity(q,groups,df);
      if(!evaluation || !(Number.isFinite(evaluation.probability) && Number.isFinite(evaluation.density))){
        return { critical:NaN,evaluations };
      }
      const residual=evaluation.probability-alpha;
      const quantileTolerance=1e-8*Math.max(1,Math.abs(q));
      if(!(evaluation.density>0)) return { critical:NaN,evaluations };
      const correction=residual/evaluation.density;
      if(!(Number.isFinite(correction) && Math.abs(correction)<=Math.max(0.5,Math.abs(q)*0.5))){
        return { critical:NaN,evaluations };
      }
      if(Math.abs(correction)<=quantileTolerance*32){
        if(residual>0){
          evaluations+=1;
          const upperTail=studentizedRangeSF(q+quantileTolerance,groups,df);
          if(Number.isFinite(upperTail) && upperTail<=alpha){
            return { critical:q+(quantileTolerance/2),evaluations };
          }
        }else if(residual<0){
          const lower=Math.max(0,q-quantileTolerance);
          evaluations+=1;
          const lowerTail=studentizedRangeSF(lower,groups,df);
          if(Number.isFinite(lowerTail) && lowerTail>=alpha){
            return { critical:(lower+q)/2,evaluations };
          }
        }else{
          const lower=Math.max(0,q-quantileTolerance);
          evaluations+=2;
          const lowerTail=studentizedRangeSF(lower,groups,df);
          const upperTail=studentizedRangeSF(q+quantileTolerance,groups,df);
          if(Number.isFinite(lowerTail) && Number.isFinite(upperTail) && lowerTail>=alpha && upperTail<=alpha){
            return { critical:q,evaluations };
          }
        }
      }
      const next=q+correction;
      if(!(Number.isFinite(next) && next>0 && next!==q)) return { critical:NaN,evaluations };
      q=next;
    }
    return { critical:NaN,evaluations };
  }

  function resolveStudentizedRangeCritical(alpha,r,df,initialGuess=null){
    const tailAlpha=Number(alpha);
    const groups=Number(r);
    const dof=Number(df);
    if(!(Number.isFinite(tailAlpha) && tailAlpha>=0 && tailAlpha<=1)
      || !(Number.isInteger(groups) && groups>=2)
      || !(dof===Number.POSITIVE_INFINITY || (Number.isFinite(dof) && dof>0))){
      return NaN;
    }
    if(tailAlpha===0) return Number.POSITIVE_INFINITY;
    if(tailAlpha===1) return 0;

    if(groups===2){
      const quantileProbability=1-(tailAlpha/2);
      const quantile=dof===Number.POSITIVE_INFINITY
        ? global.jStat?.normal?.inv?.(quantileProbability,0,1)
        : global.jStat?.studentt?.inv?.(quantileProbability,dof);
      if(Number.isFinite(quantile) && quantile>=0){
        return Math.SQRT2*quantile;
      }
    }

    let low=0;
    let lowTail=1;
    let high=Math.max(4,Math.sqrt(2*Math.log(groups))+3);
    let highTail=NaN;
    const evaluateTail=q=>studentizedRangeSF(q,groups,dof);
    let evaluations=0;
    const evaluate=q=>{
      evaluations+=1;
      return evaluateTail(q);
    };
    const finish=critical=>{
      logDebug('Debug: box studentizedRange critical',{ alpha:tailAlpha, groups, df:dof, critical, evaluations });
      return critical;
    };
    const jStat=global.jStat;
    const studentTInverse=jStat?.studentt?.inv;
    const suppliedGuess=Number(initialGuess);
    const hasSuppliedGuess=Number.isFinite(suppliedGuess) && suppliedGuess>0;
    const tailGuess=hasSuppliedGuess
      ? suppliedGuess
      : (typeof studentTInverse==='function'
        ? Math.SQRT2*studentTInverse(1-(tailAlpha/(2*groups)),dof)
        : NaN);
    const probabilityTolerance=tailAlpha*1e-9;
    if(tailAlpha>=1e-8 && Number.isFinite(tailGuess) && tailGuess>0){
      const fastResult=tryResolveStudentizedRangeCritical(tailAlpha,groups,dof,tailGuess);
      evaluations+=fastResult.evaluations;
      if(Number.isFinite(fastResult.critical)) return finish(fastResult.critical);
    }
    let initialEvaluation=null;
    if(Number.isFinite(tailGuess) && tailGuess>0 && Number.isFinite(tailGuess*1.25)){
      evaluations+=1;
      initialEvaluation=studentizedRangeSurvivalAndDensity(tailGuess,groups,dof);
      if(!initialEvaluation || !(Number.isFinite(initialEvaluation.probability) && Number.isFinite(initialEvaluation.density))) return NaN;
      const initialResidual=initialEvaluation.probability-tailAlpha;
      if(Math.abs(initialResidual)<=probabilityTolerance) return finish(tailGuess);
      let step=Math.max(tailGuess*(hasSuppliedGuess?0.01:0.25),hasSuppliedGuess?0.01:0.5);
      let guard=0;
      if(initialResidual>0){
        low=tailGuess;
        lowTail=initialEvaluation.probability;
        high=tailGuess+step;
        if(!Number.isFinite(high)) return Number.POSITIVE_INFINITY;
        highTail=evaluate(high);
        if(!Number.isFinite(highTail)) return NaN;
        while(highTail>tailAlpha && guard<128){
          low=high;
          lowTail=highTail;
          step*=2;
          high=tailGuess+step;
          if(!Number.isFinite(high)) return Number.POSITIVE_INFINITY;
          highTail=evaluate(high);
          if(!Number.isFinite(highTail)) return NaN;
          guard+=1;
        }
        if(highTail>tailAlpha) return NaN;
      }else{
        high=tailGuess;
        highTail=initialEvaluation.probability;
        low=Math.max(0,tailGuess-step);
        lowTail=low>0 ? evaluate(low) : 1;
        if(!Number.isFinite(lowTail)) return NaN;
        while(lowTail<=tailAlpha && low>0 && guard<128){
          high=low;
          highTail=lowTail;
          step*=2;
          low=Math.max(0,tailGuess-step);
          lowTail=low>0 ? evaluate(low) : 1;
          if(!Number.isFinite(lowTail)) return NaN;
          guard+=1;
        }
        if(lowTail<=tailAlpha) return NaN;
      }
    }else{
      low=0;
      lowTail=1;
      highTail=evaluate(high);
      if(!Number.isFinite(highTail)) return NaN;
      let guard=0;
      while(highTail>tailAlpha && guard<128){
        low=high;
        lowTail=highTail;
        high*=2;
        if(!Number.isFinite(high)) return Number.POSITIVE_INFINITY;
        highTail=evaluate(high);
        if(!Number.isFinite(highTail)) return NaN;
        guard+=1;
      }
      if(highTail>tailAlpha) return NaN;
    }

    let a=low;
    let b=high;
    let fa=lowTail-tailAlpha;
    let fb=highTail-tailAlpha;
    if(!(fa>=0 && fb<=0)) return NaN;
    let candidate=Number.isFinite(tailGuess) && tailGuess>=a && tailGuess<=b
      ? tailGuess
      : ((a+b)/2);
    let candidateEvaluation=initialEvaluation && candidate===tailGuess ? initialEvaluation : null;
    for(let iteration=0;iteration<64;iteration+=1){
      const tolerance=1e-7*Math.max(1,Math.abs(b));
      if(Math.abs(b-a)<=tolerance) return finish((a+b)/2);
      evaluations+=1;
      const evaluation=candidateEvaluation || studentizedRangeSurvivalAndDensity(candidate,groups,dof);
      candidateEvaluation=null;
      if(!evaluation || !(Number.isFinite(evaluation.probability) && Number.isFinite(evaluation.density))) return NaN;
      const residual=evaluation.probability-tailAlpha;
      if(Math.abs(residual)<=probabilityTolerance) return finish(candidate);
      if(residual>0){
        a=candidate;
      }else{
        b=candidate;
      }
      if(Math.abs(b-a)<=tolerance) return finish((a+b)/2);
      let next=evaluation.density>0 ? candidate+(residual/evaluation.density) : NaN;
      if(!(Number.isFinite(next) && next>a && next<b)
        || Math.abs(next-candidate)<(tolerance/4)){
        next=(a+b)/2;
      }
      candidate=next;
    }
    return Math.abs(b-a)<=1e-7*Math.max(1,Math.abs(b)) ? finish((a+b)/2) : NaN;
  }
  function resolveStudentizedRangeCriticalValues(alpha,groups,degreesOfFreedom){
    const uniqueDfs=Array.from(new Set((Array.isArray(degreesOfFreedom)?degreesOfFreedom:[]).map(Number)))
      .filter(df=>df===Number.POSITIVE_INFINITY || (Number.isFinite(df) && df>0))
      .sort((left,right)=>left-right);
    const values=[];
    for(const df of uniqueDfs){
      let initialGuess=values.length?values[values.length-1].critical:null;
      if(values.length>=2 && Number.isFinite(df)){
        const previous=values[values.length-1];
        const prior=values[values.length-2];
        const currentCoordinate=1/Math.sqrt(df);
        const previousCoordinate=1/Math.sqrt(previous.df);
        const priorCoordinate=1/Math.sqrt(prior.df);
        const slope=(previous.critical-prior.critical)/(previousCoordinate-priorCoordinate);
        const predicted=previous.critical+(currentCoordinate-previousCoordinate)*slope;
        if(Number.isFinite(predicted) && predicted>0
          && Math.abs(predicted-previous.critical)<=Math.max(0.5,previous.critical*0.5)){
          initialGuess=predicted;
        }
      }
      values.push({
        df,
        critical:resolveStudentizedRangeCritical(alpha,groups,df,initialGuess)
      });
    }
    return values;
  }
  function resolveStatsAlpha(options){
    return sanitizeStatsAlpha(options?.alpha, ASSUMPTION_ALPHA);
  }
  function resolveStatsSeed(options){
    return sanitizeStatsSeed(options?.seed, 1337);
  }
  function resolveStatsResamplingMode(options){
    return sanitizeResamplingMode(options?.resamplingMode);
  }
  function resolveStatsMonteCarloIterations(options){
    return sanitizeMonteCarloIterations(options?.iterations ?? options?.monteCarloIterations, 10000);
  }


  function fallbackSanitizeP(value){
    const num = toNumericPValue(value);
    return Number.isFinite(num) && num >= 0 && num <= 1 ? num : NaN;
  }

  function fallbackClampUnit(value){
    if(!Number.isFinite(value)){
      return NaN;
    }
    if(value < 0){
      return 0;
    }
    if(value > 1){
      return 1;
    }
    return value;
  }

  function fallbackAdjustNone(values){
    return values.map(v => fallbackClampUnit(fallbackSanitizeP(v)));
  }

  function fallbackAdjustBonferroni(values){
    const m = values.length || 1;
    return values.map(v => fallbackClampUnit(fallbackSanitizeP(v) * m));
  }

  function fallbackAdjustSidak(values){
    const m = values.length || 1;
    return values.map(v => {
      const p = fallbackSanitizeP(v);
      return fallbackClampUnit(-Math.expm1(m * Math.log1p(-p)));
    });
  }

  function fallbackAdjustHolm(values){
    const m = values.length;
    const ordered = values.map((v, index) => ({ p: fallbackSanitizeP(v), index }));
    ordered.sort((a, b) => a.p - b.p);
    const adjusted = new Array(m).fill(1);
    let running = 0;
    ordered.forEach((entry, idx) => {
      const rank = m - idx;
      const raw = fallbackClampUnit(entry.p * rank);
      running = Math.max(running, raw);
      adjusted[entry.index] = fallbackClampUnit(running);
    });
    return adjusted;
  }

  function fallbackAdjustHolmSidak(values){
    const m = values.length;
    const ordered = values.map((v, index) => ({ p: fallbackSanitizeP(v), index }));
    ordered.sort((a, b) => a.p - b.p);
    const adjusted = new Array(m).fill(1);
    let running = 0;
    ordered.forEach((entry, idx) => {
      const rank = m - idx;
      const raw = fallbackClampUnit(-Math.expm1(rank * Math.log1p(-entry.p)));
      running = Math.max(running, raw);
      adjusted[entry.index] = fallbackClampUnit(running);
    });
    return adjusted;
  }

  function fallbackAdjustHochberg(values){
    const m = values.length;
    const ordered = values.map((v, index) => ({ p: fallbackSanitizeP(v), index }));
    ordered.sort((a, b) => b.p - a.p);
    const adjusted = new Array(m).fill(1);
    let running = 1;
    ordered.forEach((entry, idx) => {
      const rank = idx + 1;
      const raw = fallbackClampUnit(entry.p * rank);
      running = Math.min(running, raw);
      adjusted[entry.index] = fallbackClampUnit(running);
    });
    return adjusted;
  }

  function fallbackAdjustBH(values){
    const m = values.length;
    const ordered = values.map((v, index) => ({ p: fallbackSanitizeP(v), index }));
    ordered.sort((a, b) => a.p - b.p);
    const adjusted = new Array(m).fill(1);
    let running = 1;
    for(let i = m - 1; i >= 0; i--){
      const entry = ordered[i];
      const rank = i + 1;
      const raw = fallbackClampUnit((entry.p * m) / rank);
      running = Math.min(running, raw);
      adjusted[entry.index] = fallbackClampUnit(running);
    }
    return adjusted;
  }

  function fallbackAdjustBY(values){
    const m = values.length;
    let harmonic = 0;
    for(let i = 1; i <= Math.max(m, 1); i++){
      harmonic += 1 / i;
    }
    const ordered = values.map((v, index) => ({ p: fallbackSanitizeP(v), index }));
    ordered.sort((a, b) => a.p - b.p);
    const adjusted = new Array(m).fill(1);
    let running = 1;
    for(let i = m - 1; i >= 0; i--){
      const entry = ordered[i];
      const rank = i + 1;
      const raw = fallbackClampUnit((entry.p * m * harmonic) / rank);
      running = Math.min(running, raw);
      adjusted[entry.index] = fallbackClampUnit(running);
    }
    return adjusted;
  }

  const FALLBACK_CORRECTION_META = {
    none: {
      label: 'None (unadjusted)',
      shortLabel: 'None',
      footnote: count => `P-values are unadjusted${count > 0 ? ` (${count} comparison${count === 1 ? '' : 's'})` : ''}.`,
      adjust: fallbackAdjustNone
    },
    bonferroni: {
      label: 'Bonferroni',
      shortLabel: 'Bonferroni',
      footnote: count => `The Bonferroni adjustment was applied across ${count} test${count === 1 ? '' : 's'}.`,
      adjust: fallbackAdjustBonferroni
    },
    holm: {
      label: 'Holm',
      shortLabel: 'Holm',
      footnote: count => `The Holm correction was applied across ${count} test${count === 1 ? '' : 's'}.`,
      adjust: fallbackAdjustHolm
    },
    'holm-sidak': {
      label: 'Holm-Sidak',
      shortLabel: 'Holm-Sidak',
      footnote: count => `The Holm-Sidak correction was applied across ${count} test${count === 1 ? '' : 's'}.`,
      adjust: fallbackAdjustHolmSidak
    },
    sidak: {
      label: 'Sidak',
      shortLabel: 'Sidak',
      footnote: count => `The Sidak correction was applied across ${count} test${count === 1 ? '' : 's'}.`,
      adjust: fallbackAdjustSidak
    },
    hochberg: {
      label: 'Hochberg',
      shortLabel: 'Hochberg',
      footnote: count => `The Hochberg correction was applied across ${count} test${count === 1 ? '' : 's'}.`,
      adjust: fallbackAdjustHochberg
    },
    bh: {
      label: 'Benjamini-Hochberg (FDR)',
      shortLabel: 'BH',
      footnote: count => `The Benjamini-Hochberg procedure controlled the false discovery rate across ${count} test${count === 1 ? '' : 's'}.`,
      adjust: fallbackAdjustBH
    },
    by: {
      label: 'Benjamini-Yekutieli (FDR)',
      shortLabel: 'BY',
      footnote: count => `The Benjamini-Yekutieli procedure controlled the false discovery rate across ${count} test${count === 1 ? '' : 's'}.`,
      adjust: fallbackAdjustBY
    }
  };
  function resolveCorrectionMeta(method, count){
    if(Shared.stats && typeof Shared.stats.getCorrectionMeta === 'function'){
      try{
        const metaRaw = Shared.stats.getCorrectionMeta(method);
        const note = typeof metaRaw?.footnote === 'function' ? metaRaw.footnote(count || 0) : metaRaw?.footnote;
        return {
          key: metaRaw?.key || method || DEFAULT_CORRECTION,
          label: metaRaw?.label || metaRaw?.shortLabel || method || DEFAULT_CORRECTION,
          shortLabel: metaRaw?.shortLabel || metaRaw?.label || method || DEFAULT_CORRECTION,
          footnote: note || ''
        };
      }catch(err){
        logDebug('Debug: box worker resolveCorrectionMeta error', { method, message: err?.message || String(err) });
      }
    }
    const fallbackKey = FALLBACK_CORRECTION_META[method] ? method : DEFAULT_CORRECTION;
    const cfg = FALLBACK_CORRECTION_META[fallbackKey];
    const footnote = typeof cfg.footnote === 'function' ? cfg.footnote(count || 0) : cfg.footnote;
    return {
      key: fallbackKey,
      label: cfg.label,
      shortLabel: cfg.shortLabel || cfg.label,
      footnote: footnote || ''
    };
  }

  function formatAdjustedPLabel(method, correctionMeta){
    if(typeof Shared.stats?.getAdjustedPLabel === 'function'){
      return Shared.stats.getAdjustedPLabel(method);
    }
    const shortLabel=correctionMeta?.shortLabel || correctionMeta?.label || 'Adjusted';
    return `${shortLabel}-adjusted p`;
  }

  function applyPValueCorrection(values, method){
    const arr = Array.isArray(values) ? values.slice() : [];
    if(Shared.stats && typeof Shared.stats.adjustPValues === 'function'){
      try{
        const adjusted = Shared.stats.adjustPValues(arr, { method });
        if(Array.isArray(adjusted) && adjusted.length === arr.length){
          return adjusted;
        }
      }catch(err){
        logDebug('Debug: box worker applyPValueCorrection error', { method, message: err?.message || String(err) });
      }
    }
    const fallbackKey = FALLBACK_CORRECTION_META[method] ? method : DEFAULT_CORRECTION;
    const adjustFn = FALLBACK_CORRECTION_META[fallbackKey].adjust;
    const valid = arr
      .map((value, index) => ({ index, p: fallbackSanitizeP(value) }))
      .filter(entry => Number.isFinite(entry.p));
    const adjustedValid = adjustFn(valid.map(entry => entry.p));
    const output = new Array(arr.length).fill(null);
    valid.forEach((entry, index) => {
      output[entry.index] = adjustedValid[index];
    });
    return output;
  }

  function resolveEffectiveComparisonCorrection(values, method){
    const rawValues = Array.isArray(values) ? values.slice() : [];
    const effectiveMethod = rawValues.length > 1 ? (method || DEFAULT_CORRECTION) : 'none';
    const adjustedValues = effectiveMethod === 'none'
      ? rawValues.slice()
      : applyPValueCorrection(rawValues, effectiveMethod);
    return {
      count: rawValues.length,
      effectiveMethod,
      adjustedValues,
      correctionMeta: resolveCorrectionMeta(effectiveMethod, rawValues.length),
      hasAdjustment: effectiveMethod !== 'none'
    };
  }

  function resolvePostHocInferenceMethod(postHocMode, correctionMethod, comparisonCount){
    if(Number(comparisonCount) <= 1){
      return 'none';
    }
    const intrinsicMethods = {
      tukey: 'tukey',
      gamesHowell: 'games-howell',
      tamhaneT2: 'tamhane-t2',
      nemenyi: 'nemenyi',
      pairedDunnett:'dunnett-paired',
      pairedMaxT:'paired-max-t',
      dunnettT3Reference:'dunnett-t3-reference',
      dunnettTest:'dunnett-test',
      dunnettT3Test:'dunnett-t3-test',
      dunnett: 'dunnett',
      dunnettT3: 'dunnett-t3'
    };
    return intrinsicMethods[postHocMode] || correctionMethod || DEFAULT_CORRECTION;
  }

  function normalizeEffectiveInferenceSnapshot(payload, model){
    const snapshot = payload?.inferenceSnapshot;
    if(!snapshot || typeof snapshot !== 'object'){
      return snapshot || null;
    }
    const comparison = snapshot.comparisons;
    const method = String(model?.effectiveComparisonMethod || comparison?.method || 'none').trim().toLowerCase() || 'none';
    if(!comparison || method === String(comparison.method || 'none').trim().toLowerCase()){
      return snapshot;
    }
    const isFdr = method === 'bh' || method === 'by';
    const alpha = Number(snapshot.alpha);
    const targetFdr = Number(snapshot.targetFdr);
    const level = isFdr
      ? (Number.isFinite(targetFdr) ? targetFdr : Number(comparison.level))
      : (Number.isFinite(alpha) ? alpha : Number(comparison.level));
    return {
      ...snapshot,
      comparisons: {
        ...comparison,
        criterion: isFdr ? 'fdr' : 'alpha',
        level,
        method,
        errorControl: isFdr ? 'fdr' : (method === 'none' ? 'unadjusted' : 'fwer'),
        valueKind: method === 'none' ? 'raw-p' : 'adjusted-p',
        decisionLabel: isFdr ? 'Discovery' : 'Significant',
        negativeDecisionLabel: isFdr ? 'No discovery' : 'Not significant'
      }
    };
  }

  const FALLBACK_SCIENTIFIC_SUPERSCRIPTS = Object.freeze({
    '-': '⁻', '+': '⁺', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹'
  });

  function formatFallbackScientificNumber(value, fractionalDigits = 5){
    const numeric = Number(value);
    if(!Number.isFinite(numeric) || numeric === 0){
      return Number.isFinite(numeric) ? '0' : String(value);
    }
    let exponent = Math.floor(Math.log10(Math.abs(numeric)));
    let mantissa = numeric / Math.pow(10, exponent);
    const digits = Math.max(0, Math.min(15, Number.isInteger(fractionalDigits) ? fractionalDigits : 5));
    mantissa = Number(mantissa.toFixed(digits));
    if(Math.abs(mantissa) >= 10){
      mantissa /= 10;
      exponent += 1;
    }
    const mantissaText = mantissa.toFixed(digits).replace(/\.?0+$/, '').replace(/^-/, '−');
    const exponentText = String(exponent).split('').map(char => FALLBACK_SCIENTIFIC_SUPERSCRIPTS[char] || char).join('');
    return `${mantissaText} × 10${exponentText}`;
  }

  function formatP(value, options){
    const formatter = getPValueFormatter()?.format
      || Shared.formatters?.formatPValue
      || Shared.formatPValue;
    if(typeof formatter === 'function'){
      return formatter(value, options);
    }
    const numeric = toNumericPValue(value);
    if(!Number.isFinite(numeric)){
      return 'unavailable (not estimable)';
    }
    if(numeric < 0 || numeric > 1){
      return 'unavailable (invalid probability)';
    }
    const scientific = options?.forceScientific === true || options?.scientific === true;
    if(scientific){
      const scientificFormatter = Shared.formatters?.formatScientificNumber;
      if(numeric === 0){
        const thresholdDisplay = typeof scientificFormatter === 'function'
          ? scientificFormatter(0.0001, { fractionalDigits: 5 })
          : formatFallbackScientificNumber(0.0001, 5);
        return `<${thresholdDisplay}`;
      }
      return typeof scientificFormatter === 'function'
        ? scientificFormatter(numeric, { fractionalDigits: 5 })
        : formatFallbackScientificNumber(numeric, 5);
    }
    // Reporting policy: three decimals with a documented floor. The report
    // renderer applies the same policy, so a p-value reads identically in the
    // statistics table, the figure summary and the exported text.
    if(numeric < 0.001){
      return '<0.001';
    }
    return numeric.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
  }

  function createPValueCell(value, options = {}){
    const numeric = toNumericPValue(value);
    if(!Number.isFinite(numeric)){
      return options.fallback ?? formatP(value);
    }
    const cell = {
      type: 'pValue',
      value: numeric,
      fallback: options.fallback ?? String(formatP(numeric))
    };
    if(options.inference){
      cell.__statsInference = options.inference;
    }
    return cell;
  }

  function formatPExpression(value, label = 'p'){
    const display = String(formatP(value));
    const match = /^(<=|>=|≤|≥|<|>)\s*(.*)$/.exec(display);
    if(match){
      const operator = match[1] === '<=' ? '≤' : (match[1] === '>=' ? '≥' : match[1]);
      return `${label} ${operator} ${match[2]}`;
    }
    return `${label} = ${display}`;
  }

  function resolvePValue(value){
    try{
      const resolver = ensureStats()?.finiteProbabilityOrFallback;
      if(typeof resolver === 'function'){
        return resolver(value, NaN);
      }
    }catch(err){
      logDebug('Debug: box worker resolvePValue stats unavailable', { message: err?.message || String(err) });
    }
    const num = toNumericPValue(value);
    return Number.isFinite(num) && num >= 0 && num <= 1 ? num : NaN;
  }

  function toTailNumber(value){
    return value === Number.POSITIVE_INFINITY || value === Number.NEGATIVE_INFINITY
      ? value
      : toNumericPValue(value);
  }

  function normalTwoSidedPValue(z){
    try{
      const helper = ensureStats()?.normalTwoSidedPValue;
      if(typeof helper === 'function'){
        return resolvePValue(helper(z));
      }
    }catch(err){}
    const value = toTailNumber(z);
    if(value === Number.POSITIVE_INFINITY || value === Number.NEGATIVE_INFINITY){
      return 0;
    }
    const cdf = ctx.jStat?.normal?.cdf;
    return typeof cdf === 'function' && Number.isFinite(value)
      ? resolvePValue(2 * (1 - cdf(Math.abs(value), 0, 1)))
      : NaN;
  }



  function studentTTwoSidedPValue(t, df){
    try{
      const helper = ensureStats()?.studentTTwoSidedPValue;
      if(typeof helper === 'function'){
        return resolvePValue(helper(t, df));
      }
    }catch(err){}
    const value = toTailNumber(t);
    if(value === Number.POSITIVE_INFINITY || value === Number.NEGATIVE_INFINITY){
      return 0;
    }
    const cdf = ctx.jStat?.studentt?.cdf;
    return typeof cdf === 'function' && Number.isFinite(value) && Number.isFinite(toTailNumber(df))
      ? resolvePValue(2 * (1 - cdf(Math.abs(value), toTailNumber(df))))
      : NaN;
  }

  function fUpperTailPValue(F, df1, df2){
    try{
      const helper = ensureStats()?.fUpperTail;
      if(typeof helper === 'function'){
        return resolvePValue(helper(F, df1, df2));
      }
    }catch(err){}
    const value = toTailNumber(F);
    const firstDf = toTailNumber(df1);
    const secondDf = toTailNumber(df2);
    if(value === Number.POSITIVE_INFINITY){
      return 0;
    }
    const cdf = ctx.jStat?.centralF?.cdf;
    return typeof cdf === 'function' && Number.isFinite(value) && Number.isFinite(firstDf) && Number.isFinite(secondDf)
      ? resolvePValue(1 - cdf(value, firstDf, secondDf))
      : NaN;
  }

  function chiSquareUpperTailPValue(statistic, df){
    try{
      const helper = ensureStats()?.chiSquareUpperTail;
      if(typeof helper === 'function'){
        return resolvePValue(helper(statistic, df));
      }
    }catch(err){}
    const value = toTailNumber(statistic);
    const degrees = toTailNumber(df);
    if(value === Number.POSITIVE_INFINITY){
      return 0;
    }
    const cdf = ctx.jStat?.chisquare?.cdf;
    return typeof cdf === 'function' && Number.isFinite(value) && Number.isFinite(degrees)
      ? resolvePValue(1 - cdf(value, degrees))
      : NaN;
  }

  function formatStatNumber(value, digits){
    const places = Number.isInteger(digits) ? digits : 4;
    if(!Number.isFinite(value)){
      return '-';
    }
    return value.toFixed(places);
  }


  // Degrees of freedom are counts for most tests, but approximate for Welch and
  // rank-based calibrations. Print whole numbers without padding and fractional
  // values at the same precision the test statistic uses.
  function formatDegreesOfFreedom(value){
    if(value === Infinity){
      return '∞';
    }
    if(!Number.isFinite(value)){
      return '-';
    }
    return Math.abs(value - Math.round(value)) < 1e-9
      ? String(Math.round(value))
      : value.toFixed(2);
  }

  function formatAlternativeLabel(value){
    const alternative = sanitizeStatsAlternative(value);
    if(alternative === 'greater'){
      return 'One-sided (A > B)';
    }
    if(alternative === 'less'){
      return 'One-sided (A < B)';
    }
    return 'Two-sided';
  }

  function formatIntervalBound(value){
    if(value===Infinity){
      return '∞';
    }
    if(value===-Infinity){
      return '-∞';
    }
    return Number.isFinite(value) ? formatStatNumber(value) : '-';
  }

  function formatConfidenceInterval(low,high){
    if((!Number.isFinite(low) && low!==-Infinity) || (!Number.isFinite(high) && high!==Infinity)){
      return '-';
    }
    // One-sided intervals are bounds, not infinite-valued estimates.
    if(low === -Infinity && Number.isFinite(high)) return `≤ ${formatIntervalBound(high)}`;
    if(high === Infinity && Number.isFinite(low)) return `≥ ${formatIntervalBound(low)}`;
    return `${formatIntervalBound(low)} to ${formatIntervalBound(high)}`;
  }

  function formatPercentLabel(value){
    const numeric=Number(value);
    if(!Number.isFinite(numeric)){
      return '95%';
    }
    const percent=numeric*100;
    return `${Number.isInteger(percent) ? percent.toFixed(0) : percent.toFixed(1).replace(/\.0$/,'')}%`;
  }

  function safeRound(value, digits){
    if(!Number.isFinite(value)){
      return null;
    }
    const factor = Math.pow(10, digits || 0);
    return Math.round(value * factor) / factor;
  }

  function clamp(value, min, max){
    if(!Number.isFinite(value)){
      return value;
    }
    if(value < min){
      return min;
    }
    if(value > max){
      return max;
    }
    return value;
  }

  function formatEffectValue(value, meta){
    if(value == null || !Number.isFinite(value)){
      return '-';
    }
    if(meta?.format === 'percent'){
      const percent = clamp(value, 0, 1) * 100;
      return `${percent.toFixed(1)}%`;
    }
    // Three decimals, trailing zeros trimmed: the statistics table and the
    // figure summary must print the same token for the same value.
    const trimmed = typeof Shared.pValueFormatter?.formatFixedTrimmed === 'function'
      ? Shared.pValueFormatter.formatFixedTrimmed(value, 3)
      : value.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
    return trimmed;
  }

  // A reported effect size must name its estimand, not just its family. The
  // same option therefore carries design-specific labels: d_z for paired data,
  // d_s for independent data, Cliff's delta vs matched-pairs r for rank tests.
  function resolveEffectVariant(meta, context){
    if(!meta){
      return meta;
    }
    const variants = meta.variants || {};
    const key = context?.logScale === true
      ? 'log'
      : (context?.oneSample === true ? 'oneSample' : (context?.paired === true ? 'paired' : 'independent'));
    const variant = variants[key] || variants.independent || null;
    return variant ? { ...meta, ...variant } : meta;
  }

  function resolveReportedEffectMetas(payload, context = {}){
    const family = context.family === 'nonparametric' ? 'nonparametric' : 'parametric';
    const logScale = context.logScale === true || context.lognormal === true;
    const effectContext = { paired: context.paired === true, oneSample: context.oneSample === true, logScale };
    const paramMeta = family === 'parametric' && !logScale
      ? resolveEffectVariant(resolveEffectOptionMeta('parametric', payload?.statsEffectParametric), effectContext)
      : null;
    const nonParamMeta = family === 'nonparametric'
      ? resolveEffectVariant(resolveEffectOptionMeta('nonparametric', payload?.statsEffectNonParametric), effectContext)
      : null;
    return { family, paramMeta, nonParamMeta, primary: paramMeta || nonParamMeta };
  }

  function statisticsEffectIsRanked(analysisPlan){
    return !!analysisPlan && analysisPlan.family === 'nonparametric';
  }

  function effectColumnLabel(meta){
    if(!meta){
      return '';
    }
    return `Effect (${meta.shortLabel || meta.label})`;
  }

  function buildEffectColumns(paramMeta, nonParamMeta, startIndex){
    const columns = [];
    let index = startIndex;
    if(paramMeta){
      columns.push({ key: 'effectParametric', label: effectColumnLabel(paramMeta), align: 'right', index: index++, tooltip: paramMeta.tooltip });
    }
    if(nonParamMeta){
      columns.push({ key: 'effectNonParametric', label: effectColumnLabel(nonParamMeta), align: 'right', index: index++, tooltip: nonParamMeta.tooltip });
    }
    return columns;
  }

  function buildEffectCells(effectMetrics, paramMeta, nonParamMeta){
    const cells = {};
    if(paramMeta){
      cells.effectParametric = formatEffectValue(effectMetrics?.parametric?.[paramMeta.value], paramMeta);
    }
    if(nonParamMeta){
      cells.effectNonParametric = formatEffectValue(effectMetrics?.nonParametric?.[nonParamMeta.value], nonParamMeta);
    }
    return cells;
  }

  function buildEffectFootnotes(paramMeta, nonParamMeta){
    const notes = [];
    if(paramMeta?.tooltip){
      notes.push(`${effectColumnLabel(paramMeta)}: ${paramMeta.tooltip}`);
    }
    if(nonParamMeta?.tooltip){
      notes.push(`${effectColumnLabel(nonParamMeta)}: ${nonParamMeta.tooltip}`);
    }
    return notes;
  }

  const EFFECT_SIZE_PARAM_OPTIONS = [
    {
      value: 'cohenD',
      family: 'parametric',
      label: "Cohen's d",
      shortLabel: "Cohen's d",
      tooltip: 'Difference in means divided by the pooled standard deviation; positive when group A > group B.',
      format: 'decimal',
      variants: {
        independent: { shortLabel: "Cohen's d (d_s)", tooltip: 'Mean difference divided by the pooled SD (d_s); positive when group A > group B.' },
        paired: { shortLabel: "Cohen's d (d_z)", tooltip: 'Mean of the paired differences divided by their SD (d_z); positive when A > B within pairs.' },
        oneSample: { shortLabel: "Cohen's d (d_z)", tooltip: 'Mean minus H₀ divided by the sample SD (d_z); positive when the mean exceeds H₀.' },
        log: { shortLabel: "Cohen's d (log scale)", tooltip: 'Standardized difference on the analysis (log) scale; positive when group A has the larger geometric mean.' }
      }
    },
    {
      value: 'hedgesG',
      family: 'parametric',
      label: "Hedges' g",
      shortLabel: "Hedges' g",
      tooltip: "Cohen's d with the small-sample bias correction; positive when group A > group B.",
      format: 'decimal',
      variants: {
        independent: { shortLabel: "Hedges' g (g_s)", tooltip: "Bias-corrected pooled-SD standardized difference (g_s); positive when group A > group B." },
        paired: { shortLabel: "Hedges' g (g_z)", tooltip: "Bias-corrected standardized paired difference (g_z); positive when A > B within pairs." },
        oneSample: { shortLabel: "Hedges' g (g_z)", tooltip: 'Bias-corrected standardized mean minus H₀ (g_z); positive when the mean exceeds H₀.' },
        log: { shortLabel: "Hedges' g (log scale)", tooltip: 'Bias-corrected standardized difference on the analysis (log) scale.' }
      }
    }
  ];
  const EFFECT_SIZE_NONPARAM_OPTIONS = [
    {
      value: 'rankBiserial',
      family: 'nonparametric',
      label: 'Cliff’s δ (unpaired) / rank-biserial r (paired)',
      shortLabel: 'Cliff’s δ / paired rank-biserial r',
      tooltip: 'Independent ranks use Cliff’s δ; paired signed ranks use matched-pairs rank-biserial r. Both range from −1 to 1; positive means A tends to exceed B.',
      format: 'decimal',
      variants: {
        independent: { shortLabel: "Rank-biserial (Cliff's δ)", tooltip: 'Cliff\'s delta: P(A > B) − P(A < B), ties split equally. Positive when group A tends to exceed group B.' },
        paired: { shortLabel: 'Rank-biserial (matched pairs)', tooltip: '(W⁺ − W⁻)/(W⁺ + W⁻) from signed-rank sums of the paired differences; positive when A tends to exceed B.' },
        oneSample: { shortLabel: 'Rank-biserial (signed ranks vs H₀)', tooltip: '(W⁺ − W⁻)/(W⁺ + W⁻) for deviations from H₀; positive when observations tend to exceed H₀.' },
        log: { shortLabel: 'Rank-biserial (log scale)', tooltip: 'Rank dominance computed on the analysis (log) scale.' }
      }
    },
    {
      value: 'commonLanguage',
      family: 'nonparametric',
      label: 'Common language effect size',
      shortLabel: 'Common language effect size',
      tooltip: 'Probability that a randomly chosen value from group A exceeds one from group B (ties count one half).',
      format: 'percent',
      variants: {
        independent: { shortLabel: 'CLES (probability of superiority)', tooltip: 'P(A > B) + ½·P(A = B); 50% means no dominance.' },
        paired: { shortLabel: 'CLES (paired)', tooltip: 'Share of paired differences above zero, ties counted one half.' },
        oneSample: { shortLabel: 'CLES (vs H₀)', tooltip: 'Share of observations above H₀, counting ties as one half.' },
        log: { shortLabel: 'CLES (log scale)', tooltip: 'P(A > B) on the analysis (log) scale, ties counted one half.' }
      }
    }
  ];

  function listEffectOptions(type){
    return type === 'parametric' ? EFFECT_SIZE_PARAM_OPTIONS.slice() : EFFECT_SIZE_NONPARAM_OPTIONS.slice();
  }

  function resolveEffectOptionMeta(type, value, context){
    const list = listEffectOptions(type);
    const found = list.find(opt => opt.value === value);
    if(found){
      return resolveEffectVariant(found, context);
    }
    const fallback = list[0];
    logDebug('Debug: box worker resolveEffectOptionMeta fallback', { type, requested: value, fallback: fallback?.value });
    return resolveEffectVariant(fallback, context);
  }

  function isWelchStyleParametricVariant(value){
    return value === 'welch' || value === 'lognormalWelch' || value === 'brownForsythe';
  }

  function isEqualVarianceParametricVariant(value){
    return value === 'classic' || value === 'lognormalClassic';
  }

  const STUDENTIZED_RANGE_CACHE_VERSION = 'studentized-range-direct-sf-v2';
  const POST_HOC_META = {
    auto: {
      value: 'auto',
      label: 'Automatic',
      shortLabel: 'Automatic',
      tooltip: 'Choose a post-hoc procedure from the selected primary analysis and comparison scope.',
      summary: context => {
        const resolution = resolvePostHocProcedure({ ...context, requestedProcedure: 'auto' });
        return resolution.effectiveProcedure
          ? `Automatic (${resolution.effectiveLabel}).`
          : (resolution.reason || 'Automatic post-hoc selection is unavailable.');
      }
    },
    standard: {
      value: 'standard',
      label: 'Pairwise + correction',
      shortLabel: 'Standard',
      tooltip: 'Run pairwise tests and adjust p-values using the selected multiple-testing correction.',
      applies: context => context?.mode !== 'custom',
      summary: () => 'Pairwise tests with the chosen correction.'
    },
    anovaPooled: {
      value: 'anovaPooled',
      label: 'ANOVA-pooled t-tests',
      shortLabel: 'ANOVA-pooled',
      tooltip: 'Two-sided pairwise t-tests using the common residual mean square from an independent classic one-way ANOVA.',
      applies: context => ['all','reference'].includes(context?.mode)
        && context?.paired !== true
        && context?.groupCount >= 3
        && (context?.analysisId === 'oneWayAnova' || context?.analysisId === 'lognormalAnova'),
      summary: context => `Two-sided pairwise t-tests use the common ANOVA residual mean square (df = N − k).`
    },
    tukey: {
      value: 'tukey',
      label: 'Tukey HSD',
      shortLabel: 'Tukey',
      tooltip: 'Parametric Tukey Honestly Significant Difference using the studentized range distribution (unpaired, ≥3 groups).',
      numericalCacheVersion: STUDENTIZED_RANGE_CACHE_VERSION,
      applies: context => context && context.mode !== 'custom' && context.analysisId !== 'oneSampleT' && context.analysisId !== 'oneSampleWilcoxon' && context.test === 'parametric' && isEqualVarianceParametricVariant(context.variant) && !context.paired && context.groupCount >= 3,
      summary: context => `Tukey HSD on ${context?.groupCount || 0} groups (family-wise adjusted).`
    },
    gamesHowell: {
      value: 'gamesHowell',
      label: 'Games-Howell',
      shortLabel: 'Games-Howell',
      tooltip: 'Games-Howell post-hoc test using Welch-standardized differences (unpaired, ≥3 groups, unequal variances).',
      numericalCacheVersion: STUDENTIZED_RANGE_CACHE_VERSION,
      applies: context => context && context.mode !== 'custom' && context.analysisId !== 'oneSampleT' && context.analysisId !== 'oneSampleWilcoxon' && context.test === 'parametric' && !context.paired && context.groupCount >= 3 && (isWelchStyleParametricVariant(context.variant) || context.varianceConcern === true),
      summary: context => `Games-Howell comparisons across ${context?.groupCount || 0} groups with Welch-standardized SE.`
    },
    tamhaneT2: {
      value: 'tamhaneT2',
      label: 'Tamhane T2 (Welch + Sidak)',
      shortLabel: 'Tamhane T2',
      tooltip: 'Tamhane T2 unequal-variance post-hoc based on Welch t tests with Sidak family-wise adjustment (unpaired, ≥3 groups).',
      applies: context => context && context.mode !== 'custom' && context.test === 'parametric' && !context.paired && context.groupCount >= 3 && (isWelchStyleParametricVariant(context.variant) || context.varianceConcern === true),
      summary: context => `Tamhane T2 Welch pairwise comparisons with Sidak family-wise adjustment across ${context?.groupCount || 0} groups.`
    },
    dunn: {
      value: 'dunn',
      label: "Dunn's test",
      shortLabel: 'Dunn',
      tooltip: "Non-parametric Dunn's post-hoc test using rank sums (unpaired, ≥3 groups).",
      applies: context => context && context.mode !== 'custom' && context.test === 'nonparametric' && !context.paired && context.groupCount >= 3,
      summary: context => `Dunn's rank-based post-hoc across ${context?.groupCount || 0} groups.`
    },
    friedmanDunn: {
      value:'friedmanDunn',
      label:'Dunn after Friedman',shortLabel:'Friedman–Dunn',
      numericalCacheVersion:'friedman-dunn-v1',
      tooltip:'Two-sided normal contrasts of paired within-subject mean ranks after Friedman; apply the chosen multiple-comparison correction.',
      applies:context=>context && context.mode!=='custom'
        && context.test==='nonparametric' && context.paired
        && context.groupCount>=3 && (context.analysisId==='friedman'
          || context.analysisId==='wilcoxonSignedRank'),
      summary:context=>`Dunn comparisons across ${context?.groupCount||0} matched groups using paired ranks.`
    },
    nemenyi: {
      value: 'nemenyi',
      label: "Friedman pairwise post-hoc",
      shortLabel: 'Friedman post-hoc',
      tooltip: 'Pairwise comparisons of mean ranks after Friedman; calibration is exact/Monte Carlo max-statistic permutation when selected, otherwise the Nemenyi studentized-range approximation.',
      numericalCacheVersion: STUDENTIZED_RANGE_CACHE_VERSION,
      applies: context => context && context.mode !== 'custom' && context.analysisId !== 'oneSampleT' && context.analysisId !== 'oneSampleWilcoxon' && context.test === 'nonparametric' && context.paired && context.groupCount >= 3,
      summary: context => `Nemenyi pairwise mean-rank comparisons across ${context?.groupCount || 0} paired groups after Friedman.`
    },
    pairedDunnett: {
      value:'pairedDunnett',label:'Dunnett (matched, fixed-correlation approximation)',shortLabel:'Approx. paired Dunnett',
      tooltip:'Matched-subject difference SEs with balanced common-control Dunnett family calibration (fixed 0.5 contrast correlation); the covariance model is an approximation when sphericity is not assumed.',
      numericalCacheVersion:'dunnett-matched-differences-v1',
      applies:context=>context && context.mode==='reference' && context.test==='parametric'
        && context.paired && context.groupCount>=3 && context.variant==='classic',
      summary:context=>`Matched Dunnett comparisons with a shared control across ${Math.max(0,(context?.groupCount||0)-1)} treatments.`
    },
    pairedMaxT: {
      value:'pairedMaxT',label:'Matched control max-T (estimated covariance)',shortLabel:'Matched max-T',
      tooltip:'Gaussian parametric bootstrap of the joint paired-difference t statistics with estimated contrast correlation and separate random denominators. Approximate family-wise inference.',
      numericalCacheVersion:'paired-control-max-t-bootstrap-v1',
      applies:context=>context && context.mode==='reference' && context.test==='parametric'
        && context.paired && context.groupCount>=3 && context.variant==='classic',
      summary:context=>`Covariance-aware matched control max-T across ${Math.max(0,(context?.groupCount||0)-1)} treatments (approximate calibration).`
    },
    dunnettTest: {
      value:'dunnettTest',label:'Dunnett',shortLabel:'Dunnett',
      tooltip:'Two-sided comparisons against one control, using correlated multivariate t calibration and common ANOVA residual variance.',
      numericalCacheVersion:'dunnett-multivariate-t-v1',
      applies:context=>context && context.mode==='reference' && context.test==='parametric' && !context.paired && context.groupCount>=3 && isEqualVarianceParametricVariant(context.variant),
      summary:context=>`Dunnett simultaneous comparisons against the reference across ${Math.max(0,(context?.groupCount||0)-1)} treatments.`
    },
    dunnettT3Reference: {
      value:'dunnettT3Reference',label:'Dunnett T3 (versus control)',shortLabel:'Control Dunnett T3',
      tooltip:'Welch t statistics with studentized maximum-modulus calibration (nearest-integer Welch df) across the preselected reference comparisons.',
      numericalCacheVersion:'dunnett-t3-control-family-v2',
      applies:context=>context && context.mode==='reference' && context.test==='parametric'
        && !context.paired && context.groupCount>=3,
      summary:context=>`Dunnett T3 unequal-variance comparisons against a control across ${Math.max(0,(context?.groupCount||0)-1)} treatments.`
    },
    dunnettT3Test: {
      value:'dunnettT3Test',label:'Dunnett T3',shortLabel:'Dunnett T3',
      tooltip:'Two-sided all-pairs unequal-variance comparisons using the studentized maximum modulus with nearest-integer Welch df for calibration.',
      numericalCacheVersion:'dunnett-t3-maximum-modulus-v2',
      applies:context=>context && context.mode==='all' && context.test==='parametric' && !context.paired && context.groupCount>=3,
      summary:context=>`Dunnett T3 unequal-variance simultaneous comparisons across all ${context?.groupCount||0} groups.`
    },
    dunnett: {
      value: 'dunnett',
      label: "Control comparisons (pooled t + Sidak)",
      shortLabel: 'Control + Sidak',
      tooltip: 'Parametric multiple comparison versus a control/reference group (equal variances).',
      applies: context => context && context.mode === 'reference' && context.test === 'parametric' && !context.paired && context.groupCount >= 3 && isEqualVarianceParametricVariant(context.variant),
      summary: context => `Pooled-variance t comparisons versus the reference with Sidak family-wise adjustment across ${Math.max(0, (context?.groupCount || 0) - 1)} group${(context?.groupCount || 0) === 2 ? '' : 's'}.`
    },
    dunnettT3: {
      value: 'dunnettT3',
      label: "Control comparisons (Welch + Sidak)",
      shortLabel: 'Control Welch + Sidak',
      tooltip: 'Welch-type multiple comparison versus a control/reference group (unequal variances).',
      applies: context => context && context.mode === 'reference' && context.test === 'parametric' && !context.paired && context.groupCount >= 3,
      summary: context => `Welch t comparisons versus the reference with Sidak family-wise adjustment across ${Math.max(0, (context?.groupCount || 0) - 1)} group${(context?.groupCount || 0) === 2 ? '' : 's'}.`
    }
  };
  const POST_HOC_ORDER = ['auto', 'standard', 'anovaPooled', 'tukey', 'gamesHowell', 'tamhaneT2', 'dunn', 'friedmanDunn', 'nemenyi', 'pairedDunnett', 'pairedMaxT', 'dunnettTest', 'dunnettT3Reference', 'dunnettT3Test', 'dunnett', 'dunnettT3'];

  function inferPostHocAnalysisId(context = {}){
    const mode = String(context.mode || context.scope || 'all');
    const groupCount = Math.max(0, Number(context.groupCount) || 0);
    const paired = context.design === 'paired' || context.paired === true;
    const family = context.test || context.family || 'parametric';
    const variant = context.variant || context.parametricVariant || 'classic';
    if(mode === 'oneSample'){
      return family === 'nonparametric' ? 'oneSampleWilcoxon' : 'oneSampleT';
    }
    if(family === 'nonparametric'){
      if(paired){
        return groupCount >= 3 ? 'friedman' : 'wilcoxonSignedRank';
      }
      return groupCount >= 3 ? 'kruskalWallis' : 'mannWhitney';
    }
    if(mode === 'reference' || mode === 'custom' || groupCount <= 2){
      if(paired){
        return variant === 'ratioT' ? 'ratioT' : 'pairedT';
      }
      return variant === 'welch' ? 'welchT'
        : variant === 'lognormalClassic' ? 'lognormalT'
          : variant === 'lognormalWelch' ? 'lognormalWelchT'
            : 'studentT';
    }
    if(paired){
      return variant === 'lognormalClassic' ? 'lognormalRepeatedMeasuresAnova' : 'repeatedMeasuresAnova';
    }
    return variant === 'welch' ? 'welchAnova'
      : variant === 'brownForsythe' ? 'brownForsytheAnova'
      : variant === 'lognormalClassic' ? 'lognormalAnova'
        : variant === 'lognormalWelch' ? 'lognormalWelchAnova'
          : 'oneWayAnova';
  }

  function resolvePostHocProcedure(input = {}){
    const scope = String(input.scope || input.mode || 'all');
    const design = input.design === 'paired' || input.paired === true ? 'paired' : 'independent';
    const groupCount = Math.max(0, Number(input.groupCount) || 0);
    const analysisId = String(input.analysisId || input.analysis?.id || inferPostHocAnalysisId({
      mode: scope,
      test: input.test,
      family: input.family,
      paired: design === 'paired',
      variant: input.variant || input.analysis?.variant,
      groupCount
    }));
    const rawRequested = String(input.requestedProcedure ?? input.requested ?? 'standard').trim();
    const requestedProcedure = POST_HOC_ORDER.find(key => key.toLowerCase() === rawRequested.toLowerCase()) || rawRequested;
    const automatic = requestedProcedure === 'auto';
    const analysisMeta = SINGLE_TEST_META[analysisId] || {};
    const context = {
      mode: scope,
      scope,
      test: analysisMeta.family || input.test || input.family || null,
      paired: design === 'paired',
      design,
      groupCount,
      variant: analysisMeta.variant || input.variant || input.analysis?.variant || null,
      varianceConcern: input.varianceConcern === true,
      analysisId
    };
    const automaticChoices = {
      oneWayAnova: 'tukey',
      lognormalAnova: 'tukey',
      welchAnova: 'gamesHowell',
      brownForsytheAnova: 'gamesHowell',
      lognormalWelchAnova: 'gamesHowell'
    };
    let candidate = requestedProcedure;
    if(automatic){
      candidate = scope === 'all'
        && design === 'independent'
        && groupCount >= 3
        && automaticChoices[analysisId]
        ? automaticChoices[analysisId]
        : 'standard';
    }
    const meta = POST_HOC_META[candidate];
    let supported = false;
    try{
      supported = !!meta && typeof meta.applies === 'function' && !!meta.applies(context);
    }catch(err){
      logDebug('Debug: box worker resolvePostHocProcedure applicability failed', {
        requestedProcedure,
        candidate,
        message: err?.message || String(err)
      });
    }
    let reason = null;
    if(!supported){
      if(candidate === 'anovaPooled'){
        reason = 'ANOVA-pooled t-tests require all-pairs or reference scope, at least three independent groups, and classic one-way ANOVA on the original or log scale.';
      }else if(candidate === 'auto'){
        reason = 'Automatic post-hoc selection could not resolve a supported procedure.';
      }else if(!meta){
        reason = `Unknown post-hoc procedure: ${requestedProcedure}.`;
      }else{
        reason = `${meta.label || candidate} is not supported for ${analysisId} in ${scope} scope with ${design} groups and ${groupCount} selected groups.`;
      }
    }
    const labels = {
      standard: context.paired ? 'Paired pairwise tests' : (context.test === 'parametric' ? 'Independent pairwise t-tests' : 'Independent pairwise rank tests'),
      anovaPooled: 'ANOVA-pooled t-tests'
    };
    const pairwiseTestLabels = {
      studentT: 'Student independent two-sample t-tests',
      welchT: 'Welch independent two-sample t-tests',
      lognormalT: 'Student independent two-sample t-tests on log-transformed observations',
      lognormalWelchT: 'Welch independent two-sample t-tests on log-transformed observations',
      pairedT: 'paired Student t-tests',
      ratioT: 'paired ratio t-tests on log-transformed values',
      mannWhitney: 'Mann–Whitney U tests',
      kolmogorovSmirnov: 'Kolmogorov–Smirnov two-sample tests',
      wilcoxonSignedRank: 'Wilcoxon signed-rank tests',
      oneWayAnova: 'independent pair-specific Student t-tests',
      welchAnova: 'independent pair-specific Welch t-tests',
      brownForsytheAnova: 'independent pair-specific Welch t-tests',
      lognormalAnova: 'independent pair-specific Student t-tests on log-transformed observations',
      lognormalWelchAnova: 'independent pair-specific Welch t-tests on log-transformed observations',
      repeatedMeasuresAnova: 'paired pairwise t-tests',
      lognormalRepeatedMeasuresAnova: 'paired ratio t-tests on within-subject log ratios',
      kruskalWallis: 'independent pairwise rank tests',
      friedman: 'paired pairwise rank tests'
    };
    const standardVarianceEstimators = {
      studentT: 'pairSpecificPooledVariance',
      welchT: 'pairSpecificWelchVariance',
      lognormalT: 'pairSpecificPooledVarianceOnLogScale',
      lognormalWelchT: 'pairSpecificWelchVarianceOnLogScale',
      oneWayAnova: 'pairSpecificPooledVariance',
      welchAnova: 'pairSpecificWelchVariance',
      brownForsytheAnova: 'pairSpecificWelchVariance',
      lognormalAnova: 'pairSpecificPooledVarianceOnLogScale',
      lognormalWelchAnova: 'pairSpecificWelchVarianceOnLogScale',
      lognormalRepeatedMeasuresAnova: 'pairedLogRatioVariance'
    };
    const effectiveLabel = candidate === 'standard'
      ? labels.standard
      : (POST_HOC_META[candidate]?.label || candidate);
    const alternative = ['tukey', 'gamesHowell', 'anovaPooled','dunnettTest','pairedDunnett','pairedMaxT','dunnettT3Test','dunnettT3Reference'].includes(candidate) ? 'two-sided' : null;
    const varianceEstimator = candidate === 'standard'
      ? (standardVarianceEstimators[analysisId] || (context.test === 'parametric' ? 'pairSpecificVariance' : null))
      : candidate === 'anovaPooled' || candidate === 'tukey' || candidate==='dunnettTest'
      ? 'anovaResidualMSE'
      : (candidate === 'pairedDunnett' || candidate === 'pairedMaxT') ? 'pairedSubjectDifferenceVariance'
      : candidate === 'gamesHowell' || candidate === 'tamhaneT2' || candidate === 'dunnettT3' || candidate==='dunnettT3Test' || candidate==='dunnettT3Reference'
        ? 'groupSampleVariances'
        : null;
    return {
      requestedProcedure,
      effectiveProcedure: supported ? candidate : null,
      automatic,
      supported,
      reason,
      analysisId,
      scope,
      design,
      groupCount,
      effectiveLabel,
      pairwiseTest: candidate === 'standard'
        ? (pairwiseTestLabels[analysisId] || effectiveLabel)
        : candidate === 'anovaPooled'
          ? 'two-sided t-tests using the common ANOVA residual mean square'
          : candidate === 'tukey'
            ? 'Tukey HSD studentized-range comparisons'
            : candidate === 'gamesHowell'
              ? 'Games-Howell studentized-range comparisons'
              : (POST_HOC_META[candidate]?.label || candidate),
      effectiveAlternative: alternative,
      varianceEstimator,
      intrinsicCorrection: ['tukey', 'gamesHowell', 'tamhaneT2', 'nemenyi', 'dunnett', 'dunnettT3','dunnettTest','dunnettT3Test','pairedDunnett','pairedMaxT','dunnettT3Reference'].includes(candidate),
      numericalCacheVersion: supported ? (meta?.numericalCacheVersion || null) : null
    };
  }

  function listPostHocOptions(){
    return POST_HOC_ORDER.map(key => ({
      value: key,
      label: POST_HOC_META[key]?.label || key,
      shortLabel: POST_HOC_META[key]?.shortLabel || POST_HOC_META[key]?.label || key,
      tooltip: POST_HOC_META[key]?.tooltip || ''
    }));
  }

  function getPostHocSummary(method, context){
    const resolution = resolvePostHocProcedure({ ...(context || {}), requestedProcedure: method });
    if(!resolution.supported){
      return resolution.reason;
    }
    if(resolution.automatic){
      return `Automatic (${resolution.effectiveLabel}); ${POST_HOC_META[resolution.effectiveProcedure]?.tooltip || 'pairwise comparisons use the selected primary analysis'}`;
    }
    if(resolution.effectiveProcedure === 'standard'){
      return `${resolution.effectiveLabel} with the selected multiple-testing correction.`;
    }
    if(resolution.effectiveProcedure === 'anovaPooled'){
      return 'Two-sided pairwise t-tests use the common ANOVA residual mean square; selected multiplicity control applies across all pairwise comparisons.';
    }
    const meta = POST_HOC_META[resolution.effectiveProcedure];
    if(!meta){
      return method || 'standard';
    }
    const summary = typeof meta.summary === 'function' ? meta.summary(context || {}) : meta.summary;
    return summary || meta.tooltip || meta.label || method;
  }

  function percentilePosition(count, p, method){
    const fraction = Math.min(Math.max(p, 0), 1);
    return method === 'prism'
      ? Math.max(0, Math.min(count - 1, (count + 1) * fraction - 1))
      : (count - 1) * fraction;
  }

  function percentileFromSorted(sorted, p, method){
    if(!Array.isArray(sorted) || !sorted.length){
      return NaN;
    }
    const pos = percentilePosition(sorted.length, p, method);
    const base = Math.floor(pos);
    const rest = pos - base;
    const baseVal = sorted[base];
    const nextVal = sorted[base + 1];
    if(nextVal === undefined){
      return baseVal;
    }
    return baseVal + rest * (nextVal - baseVal);
  }

  function partitionArray(arr, left, right, pivotIndex){
    const pivotValue = arr[pivotIndex];
    [arr[pivotIndex], arr[right]] = [arr[right], arr[pivotIndex]];
    let storeIndex = left;
    for(let i = left; i < right; i++){
      if(arr[i] < pivotValue){
        [arr[storeIndex], arr[i]] = [arr[i], arr[storeIndex]];
        storeIndex += 1;
      }
    }
    [arr[right], arr[storeIndex]] = [arr[storeIndex], arr[right]];
    return storeIndex;
  }

  function nthValueInPlace(arr, n, left = 0, right = arr.length - 1){
    let start = left;
    let end = right;
    while(start <= end){
      if(start === end){
        return arr[start];
      }
      const pivotIndex = Math.floor((start + end) / 2);
      const newPivotIndex = partitionArray(arr, start, end, pivotIndex);
      if(n === newPivotIndex){
        return arr[n];
      }
      if(n < newPivotIndex){
        end = newPivotIndex - 1;
      }else{
        start = newPivotIndex + 1;
      }
    }
    return arr[start];
  }

  function selectQuantileInPlace(work, p, method){
    if(!work.length){
      return NaN;
    }
    const pos = percentilePosition(work.length, p, method);
    const lowerIndex = Math.floor(pos);
    const upperIndex = Math.ceil(pos);
    const lowerValue = nthValueInPlace(work, lowerIndex);
    if(upperIndex === lowerIndex){
      return lowerValue;
    }
    const upperValue = nthValueInPlace(work, upperIndex);
    return lowerValue + (upperValue - lowerValue) * (pos - lowerIndex);
  }

  function quantileFromUnsorted(values, p){
    if(!Array.isArray(values) || !values.length){
      return NaN;
    }
    const pos = (values.length - 1) * Math.min(Math.max(p, 0), 1);
    const lowerIndex = Math.floor(pos);
    const upperIndex = Math.ceil(pos);
    const working = values.slice();
    const lowerValue = nthValueInPlace(working, lowerIndex);
    if(upperIndex === lowerIndex){
      return lowerValue;
    }
    const upperValue = nthValueInPlace(working, upperIndex);
    return lowerValue + (upperValue - lowerValue) * (pos - lowerIndex);
  }

  function computeTraceSummary(values, options){
    const requireSorted = !!options?.requireSorted;
    const quartileMethod = options?.quartileMethod === 'prism' ? 'prism' : 'linear';
    const assumeFiniteValues = options?.assumeFiniteValues === true;
    const precomputed = options?.precomputedMoments && options.precomputedMoments.moments?.count === values?.length
      ? options.precomputedMoments
      : null;
    if(!Array.isArray(values) || !values.length){
      return {
        count: 0,
        mean: 0,
        variance: 0,
        sd: 0,
        min: NaN,
        max: NaN,
        q1: NaN,
        median: NaN,
        q3: NaN,
        iqr: 0,
        sortedValues: requireSorted ? [] : null,
        sum: 0,
        sumSquares: 0,
        moments: Shared.numericMoments.create()
      };
    }
    const sourceValues = Array.isArray(values) ? values : [];
    let numericValues;
    if(assumeFiniteValues){
      numericValues = sourceValues.slice();
    }else{
      numericValues = [];
      for(let idx = 0; idx < sourceValues.length; idx++){
        const v = toFiniteObservation(sourceValues[idx]);
        if(Number.isFinite(v)){
          numericValues.push(v);
        }
      }
    }
    const count = precomputed?.count ?? numericValues.length;
    if(!count){
      return {
        count: 0,
        mean: 0,
        variance: 0,
        sd: 0,
        min: NaN,
        max: NaN,
        q1: NaN,
        median: NaN,
        q3: NaN,
        iqr: 0,
        sortedValues: requireSorted ? [] : null,
        sum: 0,
        sumSquares: 0,
        moments: Shared.numericMoments.create()
      };
    }
    const moments = precomputed?.moments || Shared.numericMoments.collect(numericValues);
    const min = moments.min;
    const max = moments.max;
    // Raw sums are retained only for historical result-signature compatibility.
    let sum = precomputed?.sum ?? 0;
    let sumSquares = precomputed?.sumSquares ?? 0;
    if(!precomputed){
      for(const value of numericValues){
        sum += value;
        sumSquares += value * value;
      }
    }
    const mean = Shared.numericMoments.mean(moments);
    const variance = count > 1 ? Shared.numericMoments.variance(moments) : 0;
    const sd = Math.sqrt(variance);
    let q1;
    let median;
    let q3;
    let percentileWhiskers;
    let sortedValues = null;
    if(requireSorted){
      const sorted = numericValues.slice().sort((a, b) => a - b);
      sortedValues = sorted;
      q1 = percentileFromSorted(sorted, 0.25, quartileMethod);
      median = percentileFromSorted(sorted, 0.5, quartileMethod);
      q3 = percentileFromSorted(sorted, 0.75, quartileMethod);
      if(options?.includePercentileWhiskers){
        percentileWhiskers = [0.1, 0.9].map(p => percentileFromSorted(sorted, p, quartileMethod));
      }
    }else{
      const working = numericValues;
      q1 = selectQuantileInPlace(working, 0.25, quartileMethod);
      median = selectQuantileInPlace(working, 0.5, quartileMethod);
      q3 = selectQuantileInPlace(working, 0.75, quartileMethod);
      if(options?.includePercentileWhiskers){
        percentileWhiskers = [0.1, 0.9].map(p => selectQuantileInPlace(working, p, quartileMethod));
      }
    }
    return {
      count,
      mean,
      variance,
      sd,
      min,
      max,
      q1,
      median,
      q3,
      ...(percentileWhiskers ? { percentileWhiskers } : {}),
      iqr: Number.isFinite(q3) && Number.isFinite(q1) ? q3 - q1 : 0,
      sortedValues,
      sum,
      sumSquares,
      moments
    };
  }
  // Descriptive results have a different scientific dependency from inference.
  // Never reuse an unqualified trace.summary or mutate a calculation context.
  function buildDescriptiveSummary(traces, quartileMethod){
    const source = Array.isArray(traces) ? traces : [];
    if(source.some(trace => trace.enteredSummary)){
      const format = value => Number.isFinite(value) ? String(Number(value.toPrecision(8))) : '—';
      return {
        columnKeys: ['name', 'n', 'mean', 'sd'],
        rows: source.map(trace => ({
          name: trace.name,
          n: format(trace.enteredSummary.sampleCount),
          mean: trace.enteredSummary.centerKind === 'mean' ? format(trace.enteredSummary.centerValue) : '—',
          sd: trace.summaryMoments ? format(Math.sqrt(trace.summaryMoments.M2 / (trace.summaryMoments.n - 1))) : '—'
        })),
        footnotes: ['Entered means and sample sizes; sample SD obtained directly or calculated from SEM and N. No observation-level distribution statistics inferred.']
      };
    }
    const method = quartileMethod === 'prism' ? 'prism' : 'linear';
    const rows = source.map(trace => {
      const summary = computeTraceSummary(trace.rawY, { quartileMethod: method });
      const row = { name: trace.name, n: String(summary.count) };
      for(const key of ['mean', 'median', 'sd', 'min', 'q1', 'q3', 'max']){
        row[key] = summary.count && Number.isFinite(summary[key]) ? summary[key].toFixed(2) : '—';
      }
      return row;
    });
    return {
      rows,
      footnotes: [method === 'prism'
        ? 'Quartiles and IQR use Hyndman–Fan type 6 (Prism compatibility; plotting positions k/(n + 1)).'
        : 'Quartiles and IQR use Hyndman–Fan type 7 (linear interpolation; plotting positions (k − 1)/(n − 1)).']
    };
  }

  // Exact equal-tailed, distribution-free median interval. Use the
  // narrowest symmetric rank interval attaining the requested coverage;
  // when no finite interval can attain it, report the widest finite interval
  // and its actual coverage (not the requested confidence).
  function medianOrderStatisticInterval(sorted, level){
    const n = sorted.length;
    if(n < 2 || !(level > 0 && level < 1)) return null;
    // Small samples have exactly representable dyadic probabilities. Keep
    // equality exact at attainable confidence boundaries, rather than
    // allowing floating-point beta error to select the wrong rank.
    const tails = n <= 53 ? [0] : null;
    if(tails){
      let coefficient = 1n, cumulative = 0n;
      for(let k = 0; k < Math.floor(n / 2); k++){
        cumulative += coefficient;
        tails.push(Number(cumulative) * 2 ** -n);
        coefficient = coefficient * BigInt(n - k) / BigInt(k + 1);
      }
    }
    const tail = rank => tails ? tails[rank] : ensureStats().regularizedBeta(0.5, n - rank + 1, rank);
    const target = (1 - level) / 2;
    let left = 1, right = Math.floor(n / 2);
    while(left < right){
      const middle = Math.ceil((left + right) / 2);
      if(tail(middle) <= target) left = middle;
      else right = middle - 1;
    }
    const probability = tail(left);
    if(!Number.isFinite(probability)) return null;
    const achievedConfidence = 1 - 2 * probability;
    return { low: sorted[left - 1], high: sorted[n - left],
      achievedConfidence, meetsConfidence: probability <= target };
  }

  // One ordinary categorical summary model. A supplied distribution must
  // describe these same admitted observations, in the chosen quartile mode.
  // Never read controls, mutate observations/distributions or retain owner state.
  function resolveTraceSummary(values, options = {}){
    const mode = options.mode;
    const confidenceLevel = options.confidenceLevel ?? 0.95;
    const distribution = options.distribution || computeTraceSummary(values, {
      quartileMethod: options.quartileMethod, requireSorted: mode === 'median-ci'
    });
    const sampleCount = distribution.count;
    let centerValue = NaN, interval = null, reason = null;
    let achievedConfidence = null, meetsConfidence = null;
    const bounds = (low, high) => ({ low, high });
    if(sampleCount){
      switch(mode){
        case 'none': // Historical Bar center-only setting; Strip hides this mode.
        case 'mean-point':
        case 'mean-sd':
        case 'mean-sem':
        case 'mean-ci':
        case 'mean-range': {
          centerValue = distribution.mean;
          if(mode === 'mean-range') interval = bounds(distribution.min, distribution.max);
          else if(sampleCount > 1){
            const sem = distribution.sd / Math.sqrt(sampleCount);
            if(mode === 'mean-ci') interval = ensureStats().meanConfidenceInterval(centerValue, sem, sampleCount, confidenceLevel);
            else if(mode === 'mean-sd' || mode === 'mean-sem'){
              const spread = mode === 'mean-sd' ? distribution.sd : sem;
              interval = bounds(centerValue - spread, centerValue + spread);
            }
          }
          break;
        }
        case 'median-point':
        case 'median-range':
        case 'median-iqr':
        case 'median-ci': {
          centerValue = distribution.median;
          if(mode === 'median-range') interval = bounds(distribution.min, distribution.max);
          if(mode === 'median-iqr') interval = bounds(distribution.q1, distribution.q3);
          if(mode === 'median-ci'){
            const sorted = distribution.sortedValues || values.map(toFiniteObservation)
              .filter(Number.isFinite).sort((a,b) => a-b);
            interval = medianOrderStatisticInterval(sorted, confidenceLevel);
            achievedConfidence = interval?.achievedConfidence ?? null;
            meetsConfidence = interval?.meetsConfidence ?? null;
          }
          break;
        }
        case 'geo-mean':
        case 'geo-mean-ci':
        case 'geo-mean-gsd': {
          if(!(distribution.min > 0)){
            reason = 'nonpositive-geometric-observation';
            break;
          }
          const logs = Shared.numericMoments.collect(values, value => Math.log(toFiniteObservation(value)));
          const center = Shared.numericMoments.mean(logs);
          centerValue = Math.exp(center);
          if(sampleCount > 1){
            const sd = Math.sqrt(Shared.numericMoments.variance(logs));
            if(mode === 'geo-mean-gsd') interval = bounds(Math.exp(center - sd), Math.exp(center + sd));
            if(mode === 'geo-mean-ci'){
              const logCI = ensureStats().meanConfidenceInterval(center, sd / Math.sqrt(sampleCount), sampleCount, confidenceLevel);
              if(logCI) interval = bounds(Math.exp(logCI.low), Math.exp(logCI.high));
            }
          }
          break;
        }
        default: throw new RangeError('Unknown categorical summary: ' + mode);
      }
    }
    const valid = Number.isFinite(centerValue);
    const hasInterval = valid && Number.isFinite(interval?.low) && Number.isFinite(interval?.high)
      && interval.low <= centerValue && interval.high >= centerValue;
    const lowValue = hasInterval ? interval.low : centerValue;
    const highValue = hasInterval ? interval.high : centerValue;
    return { mode, sampleCount, centerValue, lowValue, highValue,
      lowerError: hasInterval ? centerValue - lowValue : 0,
      upperError: hasInterval ? highValue - centerValue : 0,
      hasInterval, valid, reason: valid ? null : (reason || 'center-unavailable'),
      confidenceLevel: mode.endsWith('-ci') ? confidenceLevel : null,
      achievedConfidence, meetsConfidence };
  }

  function resolveDisplayedBarErrorInterval(centerValue, lowValue, highValue, mode = 'upper'){
    const center = Number(centerValue);
    if(!Number.isFinite(center)){
      return null;
    }
    const low = Number.isFinite(Number(lowValue)) ? Number(lowValue) : center;
    const high = Number.isFinite(Number(highValue)) ? Number(highValue) : center;
    if(mode === 'both'){
      return {
        startValue: Math.min(low, high),
        endValue: Math.max(low, high),
        showStartCap: true
      };
    }
    return center < 0
      ? { startValue: center, endValue: Math.min(center, low), showStartCap: false }
      : { startValue: center, endValue: Math.max(center, high), showStartCap: false };
  }

  function normalQuantile(p){
    const clipped = Math.min(Math.max(p, Number.EPSILON), 1 - Number.EPSILON);
    const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.38357751867269e+02, -3.066479806614716e+01, 2.506628277459239e+00];
    const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
    const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
    const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
    const plow = 0.02425;
    const phigh = 1 - plow;
    let q;
    let r;
    if(clipped < plow){
      q = Math.sqrt(-2 * Math.log(clipped));
      return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
        ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    }
    if(clipped > phigh){
      q = Math.sqrt(-2 * Math.log(1 - clipped));
      return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
        ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    }
    q = clipped - 0.5;
    r = q * q;
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
      ((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4] + 1);
  }



    function computeQQPoints(values,options){
    const maxSample=Number.isFinite(options?.maxSampleSize)
      ? Math.max(25,Math.floor(options.maxSampleSize))
      : ASSUMPTION_QQ_SAMPLE_LIMIT;

    const source=Array.isArray(values)?values:[];
    const finite=source.filter(Number.isFinite);
    if(finite.length<3){
      return [];
    }

    // Standard QQ-plot points: theoretical normal quantiles vs observed sample quantiles (raw scale).
    const sorted=finite.slice().sort((a,b)=>a-b);
    const n=sorted.length;

    // Use all points when possible; for very large n, downsample to maxSample evenly across the distribution.
    const sampleCount=Math.min(n,maxSample);
    const points=[];
    for(let i=0;i<sampleCount;i++){
      // Evenly-spaced order statistics (quantile sampling) to keep the QQ shape faithful when downsampling.
      const idx=Math.min(n-1,Math.max(0,Math.floor(((i+0.5)*n)/sampleCount - 0.5)));
      const p=(idx+0.5)/n;
      const theoretical=normalQuantile(p);
      const observed=sorted[idx];
      points.push({ theoretical, observed });
    }

    const sampled=n>maxSample;
    logDebug('Debug: box QQ points computed',{
      sampleCount: points.length,
      sourceSize: source.length,
      finiteSize: finite.length,
      n,
      sampled
    });
    return points;
  }

  function computeDagostino(values, summary){
    const numeric = normalizeFiniteSample(values);
    const n = numeric.length;
    const unavailable = reason => ({ method: 'dagostino', sampleSize: n,
      statistic: NaN, pValue: NaN, passed: null, reason });
    if(n < 8) return unavailable('Sample size < 8');
    const moments = summary?.moments?.count === n ? summary.moments : Shared.numericMoments.collect(numeric);
    const shape = Shared.numericMoments.shape(numeric, moments);
    if(!shape) return unavailable('Zero or undefined variance');
    const {skewness, kurtosis} = shape;
    // D'Agostino (1970) skewness transform and Anscombe-Glynn (1983)
    // kurtosis transform, combined using the Pearson K? chi-square calibration.
    const y = skewness * Math.sqrt((n + 1) * (n + 3) / (6 * (n - 2)));
    const beta2 = 3 * (n*n + 27*n - 70) * (n + 1) * (n + 3)
      / ((n - 2) * (n + 5) * (n + 7) * (n + 9));
    const w2 = -1 + Math.sqrt(2 * (beta2 - 1));
    const z1 = Math.asinh(y / Math.sqrt(2 / (w2 - 1))) / Math.sqrt(0.5 * Math.log(w2));
    const expected = 3 * (n - 1) / (n + 1);
    const variance = 24 * n * (n - 2) * (n - 3) / ((n + 1)**2 * (n + 3) * (n + 5));
    const x = (kurtosis - expected) / Math.sqrt(variance);
    const rootBeta = 6 * (n*n - 5*n + 2) / ((n + 7) * (n + 9))
      * Math.sqrt(6 * (n + 3) * (n + 5) / (n * (n - 2) * (n - 3)));
    const A = 6 + 8 / rootBeta * (2 / rootBeta + Math.sqrt(1 + 4 / (rootBeta * rootBeta)));
    const denominator = 1 + x * Math.sqrt(2 / (A - 4));
    if(denominator === 0) return unavailable('Undefined kurtosis transform');
    const z2 = (1 - 2 / (9*A) - Math.cbrt((1 - 2/A) / denominator)) / Math.sqrt(2 / (9*A));
    const statistic = z1*z1 + z2*z2;
    if(!Number.isFinite(statistic)) return unavailable('Undefined normality statistic');
    const pValue = Math.exp(-statistic / 2);
    // Keep the existing reported bias-corrected descriptors; the test uses
    // unadjusted moments for its sampling-distribution transformations.
    const g1 = Math.sqrt(n * (n - 1)) / (n - 2) * skewness;
    const g2 = (n - 1) / ((n - 2) * (n - 3)) * ((n + 1) * (kurtosis - 3) + 6);
    return { method: 'dagostino', sampleSize: n, statistic, pValue,
      passed: pValue >= ASSUMPTION_ALPHA, z1, z2, g1, g2,
      ...(n < 20 ? { warning: 'Kurtosis approximation may be inaccurate for sample sizes below 20.' } : {}) };
  }

  function computeVarianceDiagnostics(groups, labels, options){
    const cleaned = (Array.isArray(groups) ? groups : []).map(normalizeFiniteSample);
    const k = cleaned.length;
    const counts = cleaned.map(group => group.length);
    const totalN = counts.reduce((sum,count) => sum + count, 0);
    const base = {method:'brown-forsythe', df1:Math.max(k-1,0), df2:Math.max(totalN-k,0), sparkline:[]};
    const unavailable = reason => ({...base, statistic:NaN, pValue:NaN, passed:null, reason});
    if(k < 2 || counts.some(count => count === 0)) return unavailable('Each of at least two groups needs observations');
    if(totalN <= k) return unavailable('Insufficient residual degrees of freedom');
    // Medians of even samples may lie between representable observations.
    // Subtract a local origin first, rather than rounding the median at the
    // absolute data magnitude and subsequently subtracting it.
    const deviations = cleaned.map(group => {
      const shifted = group.map(value => value - group[0]);
      const median = quantileFromUnsorted(shifted, 0.5);
      return shifted.map(value => Math.abs(value - median));
    });
    let scale = 0;
    for(const group of deviations){
      for(const value of group){
        if(!Number.isFinite(value)) return unavailable('Absolute deviations outside the representable numerical range');
        scale = Math.max(scale,value);
      }
    }
    if(scale === 0){
      base.sparkline = counts.map((_,index)=>({label:labels?.[index],value:0}));
      return unavailable('All absolute deviations are identical; the F statistic is undefined.');
    }
    const summaries = deviations.map(group => Shared.numericMoments.collect(group, value => value/scale));
    base.sparkline = summaries.map((m,index)=>({label:labels?.[index],value:Shared.numericMoments.mean(m)*scale}));
    const grand = summaries.reduce((sum,m)=>sum + m.count*Shared.numericMoments.mean(m),0)/totalN;
    let ssBetween=0, ssWithin=0;
    for(const m of summaries){
      ssBetween += m.count*(Shared.numericMoments.mean(m)-grand)**2;
      ssWithin += m.M2;
    }
    const msBetween=ssBetween/base.df1, msWithin=ssWithin/base.df2;
    if(msWithin === 0 && msBetween === 0) return unavailable('All absolute deviations are identical; the F statistic is undefined.');
    const statistic = msWithin > 0 ? msBetween/msWithin : Infinity;
    const pValue = statistic === Infinity ? 0 : fUpperTailPValue(statistic,base.df1,base.df2);
    return {...base, statistic, pValue, passed:isValidProbability(pValue)?pValue>=sanitizeStatsAlpha(options?.alpha,ASSUMPTION_ALPHA):null};
  }

  const SHAPIRO_A_CACHE = new Map();

  function shapiroPoly(cc, x){
    // Polynomial with cc[0] as constant term.
    let p = x * cc[cc.length-1];
    for(let j=cc.length-2;j>=1;j--){
      p = (p + cc[j]) * x;
    }
    return cc[0] + p;
  }

  function shapiroSign(x, y){
    // Fortran SIGN function: abs(x) with sign of y.
    return y < 0 ? -Math.abs(x) : Math.abs(x);
  }

  function shapiroPpnd7(p){
    // Algorithm AS 241: normal deviate (inverse normal CDF) approximation.
    const zero=0.0, one=1.0, half=0.5;
    const split1=0.425, split2=5.0, const1=0.180625, const2=1.6;

    const a0=3.3871327179, a1=50.434271938, a2=159.29113202, a3=59.10937472;
    const b1=17.895169469, b2=78.757757664, b3=67.1875636;

    const c0=1.4234372777, c1=2.75681539, c2=1.3067284816, c3=0.17023821103;
    const d1=0.7370016425, d2=0.12021132975;

    const e0=6.657905115, e1=3.081226386, e2=0.42868294337, e3=0.017337203997;
    const f1=0.24197894225, f2=0.012258202635;

    const clipped = Math.min(Math.max(Number(p), Number.EPSILON), 1-Number.EPSILON);
    const q = clipped - half;

    if(Math.abs(q) <= split1){
      const r = const1 - q*q;
      return q * (((a3*r + a2)*r + a1)*r + a0) / ((((b3*r + b2)*r + b1)*r + one));
    }

    let r = q < zero ? clipped : (one - clipped);
    if(r <= zero){
      return zero;
    }

    r = Math.sqrt(-Math.log(r));
    let normalDev;
    if(r <= split2){
      r = r - const2;
      normalDev = (((c3*r + c2)*r + c1)*r + c0) / (((d2*r + d1)*r + one));
    }else{
      r = r - split2;
      normalDev = (((e3*r + e2)*r + e1)*r + e0) / (((f2*r + f1)*r + one));
    }

    return q < zero ? -normalDev : normalDev;
  }

  function shapiroAlnorm(x, upper){
    // Algorithm AS 66: normal distribution tail area.
    const zero=0, one=1, half=0.5;
    const con=1.28, ltone=7.0, utzero=18.66;
    const p=0.398942280444, q=0.39990348504, r=0.398942280385;
    const a1=5.75885480458, a2=2.62433121679, a3=5.92885724438;
    const b1=-29.8213557807, b2=48.6959930692;
    const c1=-3.8052e-8, c2=3.98064794e-4, c3=-0.151679116635, c4=4.8385912808, c5=0.742380924027, c6=3.99019417011;
    const d1=1.00000615302, d2=1.98615381364, d3=5.29330324926, d4=-15.1508972451, d5=30.789933034;

    let z=Number(x);
    let up=!!upper;
    if(!Number.isFinite(z)){
      return NaN;
    }
    if(z < zero){
      up = !up;
      z = -z;
    }

    let alnorm;
    if(z <= ltone || (up && z <= utzero)){
      const y = half * z * z;
      if(z > con){
        alnorm = r * Math.exp(-y) / (z + c1 + d1 / (z + c2 + d2 / (z + c3 + d3 / (z + c4 + d4 / (z + c5 + d5 / (z + c6))))));
      }else{
        alnorm = half - z * (p - q * y / (y + a1 + b1 / (y + a2 + b2 / (y + a3))));
      }
    }else{
      alnorm = zero;
    }

    if(!up){
      alnorm = one - alnorm;
    }
    return alnorm;
  }

  function shapiroCoefficients(n){
    const cached = SHAPIRO_A_CACHE.get(n);
    if(cached){
      return cached.slice();
    }

    const an = Number(n);
    const nn2 = Math.floor(n/2);
    const a = new Array(nn2).fill(0);

    const zero=0.0, one=1.0, two=2.0;
    const sqrth=0.70711;
    const c1=[0.0,0.221157,-0.147981,-2.07119,4.434685,-2.706056];
    const c2=[0.0,0.042981,-0.293762,-1.752461,5.682633,-3.582633];

    if(n===3){
      a[0]=sqrth;
      SHAPIRO_A_CACHE.set(n, a.slice());
      return a;
    }

    const an25 = an + 0.25;
    let summ2 = zero;

    for(let i=1;i<=nn2;i++){
      a[i-1] = shapiroPpnd7((i - 0.375) / an25);
      summ2 += a[i-1]*a[i-1];
    }

    summ2 *= two;
    const ssumm2 = Math.sqrt(summ2);
    const rsn = one / Math.sqrt(an);
    const a1 = shapiroPoly(c1, rsn) - a[0] / ssumm2;

    let i1;
    let fac;
    if(n > 5){
      i1 = 3;
      const a2 = -a[1] / ssumm2 + shapiroPoly(c2, rsn);
      fac = Math.sqrt((summ2 - two*a[0]*a[0] - two*a[1]*a[1]) / (one - two*a1*a1 - two*a2*a2));
      a[1] = a2;
    }else{
      i1 = 2;
      fac = Math.sqrt((summ2 - two*a[0]*a[0]) / (one - two*a1*a1));
    }

    a[0] = a1;
    for(let i=i1;i<=nn2;i++){
      a[i-1] = a[i-1] / (-fac);
    }

    SHAPIRO_A_CACHE.set(n, a.slice());
    return a;
  }

  function computeShapiroWilk(values){
    const source = Array.isArray(values) ? values : [];
    const x = source.filter(Number.isFinite).map(Number).sort((a,b)=>a-b);
    const n = x.length;

    if(n < 3){
      logDebug('Debug: box shapiro-wilk insufficient sample',{ n });
      return { method:'shapiro-wilk', sampleSize:n, statistic:NaN, pValue:NaN, passed:null, reason:'Sample size < 3' };
    }

    const SMALL = 1e-19;
    const range = x[n-1] - x[0];
    if(!(range > 0) || !Number.isFinite(range)){
      logDebug('Debug: box shapiro-wilk zero range',{ n, range });
      return {
        method:'shapiro-wilk',
        sampleSize:n,
        statistic:NaN,
        pValue:NaN,
        passed:null,
        available:false,
        degenerate:true,
        ifault:6,
        reason:range === 0 ? 'All observations are identical; normality cannot be assessed.' : 'Observation range is outside the representable numerical range.'
      };
    }

    // Coefficients for the test.
    const a = shapiroCoefficients(n);


    // Compute W statistic (uncensored, n1 = n).
    const origin = x[0];
    let xx = 0;
    let sx = xx;
    let sa = -a[0];
    let j = n - 1;

    for(let i=2;i<=n;i++){
      const xi = (x[i-1] - origin) / range;
      if(xx - xi > SMALL){
        logDebug('Debug: box shapiro-wilk unexpected sort order',{ n, i, prev: xx, current: xi });
        return { method:'shapiro-wilk', sampleSize:n, statistic:NaN, pValue:NaN, passed:null, ifault:7, reason:'Sort order check failed' };
      }
      sx += xi;
      if(i !== j){
        sa += shapiroSign(1, i - j) * a[Math.min(i,j)-1];
      }
      xx = xi;
      j -= 1;
    }

    sa /= n;
    sx /= n;

    let ssa = 0.0;
    let ssx = 0.0;
    let sax = 0.0;
    j = n;

    for(let i=1;i<=n;i++, j--){
      let asa;
      if(i !== j){
        asa = shapiroSign(1, i - j) * a[Math.min(i,j)-1] - sa;
      }else{
        asa = -sa;
      }
      const xsx = (x[i-1] - origin) / range - sx;
      ssa += asa * asa;
      ssx += xsx * xsx;
      sax += asa * xsx;
    }

    const ssassx = Math.sqrt(ssa * ssx);
    let w1 = (ssassx - sax) * (ssassx + sax) / (ssa * ssx);
    // Numerical guard.
    if(!Number.isFinite(w1)){
      logDebug('Debug: box shapiro-wilk invalid w1',{ n, w1, ssa, ssx, sax });
      return { method:'shapiro-wilk', sampleSize:n, statistic:NaN, pValue:NaN, passed:null, ifault:9, reason:'Invalid numeric state' };
    }
    w1 = Math.max(SMALL, Math.min(1, w1));
    const W = Math.max(0, Math.min(1, 1 - w1));

    // p-value.
    let pValue;
    let ifault = 0;

    if(n === 3){
      const pi6 = 1.909859;
      const stqr = 1.047198;
      pValue = pi6 * (Math.asin(Math.sqrt(W)) - stqr);
      pValue = Math.max(0, Math.min(1, pValue));
      const passed = pValue >= ASSUMPTION_ALPHA;
      logDebug('Debug: box shapiro-wilk result (n=3)',{ n, W, pValue, passed });
      return { method:'shapiro-wilk', sampleSize:n, statistic:W, pValue, passed, ifault };
    }

    // Transform (Royston) to normal equivalent deviate.
    let y = Math.log(w1);
    const an = Number(n);
    const logn = Math.log(an);

    let m = 0.0;
    let s = 1.0;

    // Polynomial coefficients (AS R94 / AS 181).
    const g=[-2.273, 0.459];
    const c3=[0.544, -0.39978, 0.025054, -0.0006714];
    const c4=[1.3822, -0.77857, 0.062767, -0.0020322];
    const c5=[-1.5861, -0.31082, -0.083751, 0.0038915];
    const c6=[-0.4803, -0.082676, 0.0030302];

    if(n <= 11){
      const gamma = shapiroPoly(g, an);
      if(y >= gamma){
        pValue = SMALL;
        ifault = 0;
        const passed = pValue >= ASSUMPTION_ALPHA;
        logDebug('Debug: box shapiro-wilk result (n<=11 gamma)',{ n, W, w1, y, gamma, pValue, passed });
        return { method:'shapiro-wilk', sampleSize:n, statistic:W, pValue, passed, ifault };
      }
      y = -Math.log(gamma - y);
      m = shapiroPoly(c3, an);
      s = Math.exp(shapiroPoly(c4, an));
    }else{
      m = shapiroPoly(c5, logn);
      s = Math.exp(shapiroPoly(c6, logn));
      if(n > 5000){
        ifault = 2; // matches typical "p-value may be inaccurate" warning
      }
    }

    const z = (y - m) / s;
    pValue = shapiroAlnorm(z, true);

    // Clamp.
    if(!Number.isFinite(pValue)){
      logDebug('Debug: box shapiro-wilk invalid pValue',{ n, W, z, y, m, s, pValue });
      return { method:'shapiro-wilk', sampleSize:n, statistic:W, pValue:NaN, passed:null, ifault:9, reason:'Invalid pValue' };
    }

    pValue = Math.max(0, Math.min(1, pValue));
    const passed = pValue >= ASSUMPTION_ALPHA;

    logDebug('Debug: box shapiro-wilk result',{
      n,
      W,
      w1,
      z,
      y,
      m,
      s,
      pValue,
      passed,
      ifault
    });

    return { method:'shapiro-wilk', sampleSize:n, statistic:W, pValue, passed, ifault };
  }





  function computeBartlettVarianceDiagnostics(groups,labels,options={}){
    const cleaned = (Array.isArray(groups) ? groups : []).map(normalizeFiniteSample);
    const k = cleaned.length;
    const counts = cleaned.map(group => group.length);
    const df = counts.reduce((sum, count) => sum + count, 0) - k;
    const base = {method:'bartlett', df1:Math.max(k-1,0), df2:Math.max(df,0), sparkline:[]};
    const unavailable = reason => ({...base, statistic:NaN, pValue:NaN, passed:null, reason});
    if(k < 2 || counts.some(count => count < 2)){
      return unavailable('Each of at least two groups needs two observations');
    }
    // Compute log variances in group-local coordinates. Normalizing before
    // squaring prevents underflow and avoids a unit-dependent variance floor.
    const logVariances = cleaned.map(group => {
      const moments = Shared.numericMoments.collect(group);
      const range = moments.max - moments.min;
      if(range === 0) return -Infinity;
      if(!Number.isFinite(range)) return NaN;
      const scaled = Shared.numericMoments.collect(group, value => (value - moments.min) / range);
      const v = Shared.numericMoments.variance(scaled);
      return v > 0 ? Math.log(v) + 2 * Math.log(range) : NaN;
    });
    base.sparkline = cleaned.map((_, index) => {
      const value = Math.exp(logVariances[index]);
      return {label:labels?.[index], value:Number.isFinite(value) ? value : NaN};
    });
    if(logVariances.some(Number.isNaN)) return unavailable('Variance outside the representable numerical range');
    const largest = Math.max(...logVariances);
    if(largest === -Infinity) return unavailable('All groups have zero variance; Bartlett test is undefined');
    // One or more zero variances with positive pooled variance give the
    // limiting Bartlett statistic +Infinity, not a fabricated finite SD.
    if(logVariances.some(value => value === -Infinity)){
      return {...base, statistic:Infinity, pValue:0, passed:false,
        warning:'At least one group has zero sample variance; interpret the limiting statistic with caution.'};
    }
    const relativeLogs = logVariances.map(value => value - largest);
    const pooled = counts.reduce((sum,count,index) => sum + (count-1)*Math.exp(relativeLogs[index]),0)/df;
    const numerator = df*Math.log(pooled) - counts.reduce((sum,count,index) => sum + (count-1)*relativeLogs[index],0);
    const correction = 1 + (counts.reduce((sum,count) => sum + 1/(count-1),0) - 1/df)/(3*(k-1));
    const statistic = Math.max(0, numerator/correction);
    const pValue = chiSquareUpperTailPValue(statistic,k-1);
    const alpha = sanitizeStatsAlpha(options.alpha,ASSUMPTION_ALPHA);
    return {...base, statistic, pValue, passed:isValidProbability(pValue)?pValue>=alpha:null};
  }

  function computeDistributionComparison(values){
    const cleaned=normalizeFiniteSample(values);
    if(cleaned.length<3) return null;
    const comparison=Shared.stats.compareNormalLognormal(cleaned);
    if(!comparison) return null;
    // Worker-safe result: fitted density/CDF functions are not report data.
    const {normalFit,lognormalFit,...report}=comparison;
    return report;
  }

  function computeLinearTrendTest(groups,options={}){
    const x=[];const y=[];
    (Array.isArray(groups)?groups:[]).forEach((group,index)=>normalizeFiniteSample(group).forEach(value=>{x.push(index);y.push(value);}));
    if(x.length<3){return {available:false,message:'Need at least three observations.'};}
    const mx=mean(x),my=mean(y);
    let sxx=0,sxy=0,sse=0;
    for(let i=0;i<x.length;i+=1){sxx+=Math.pow(x[i]-mx,2);sxy+=(x[i]-mx)*(y[i]-my);}
    if(!(sxx>0)){return {available:false,message:'Need at least two ordered groups.'};}
    const slope=sxy/sxx;const intercept=my-(slope*mx);
    for(let i=0;i<x.length;i+=1){sse+=Math.pow(y[i]-(intercept+slope*x[i]),2);}
    const df=x.length-2;const se=Math.sqrt((sse/df)/sxx);const tValue=se>0?slope/se:(slope===0?0:(slope>0?Infinity:-Infinity));
    return {available:true,slope,intercept,t:tValue,df,p:resolveStudentTPValue(tValue,df,options.alternative)};
  }

  function sanitizeOutlierMode(value){return ['grubbs','rout','routTest'].includes(value)?value:'none';}
  function sanitizeOutlierAlpha(value,fallback=0.05){
    const numeric=Number(value);
    return Number.isFinite(numeric)&&numeric>0&&numeric<0.25?numeric:fallback;
  }
  function sanitizeOutlierQ(value,fallback=0.01){
    const numeric=Number(value);
    return Number.isFinite(numeric)&&numeric>0&&numeric<0.25?numeric:fallback;
  }
  function resolveStatsOutlierAlpha(options){return sanitizeOutlierAlpha(options?.statsOutlierAlpha,0.05);}
  function resolveStatsOutlierQ(options){return sanitizeOutlierQ(options?.statsOutlierQ,0.01);}
  function detectGrubbsOutliers(values,options={}){
    const working=normalizeFiniteSample(values).map((value,index)=>({value,index}));
    const removed=[];const alpha=sanitizeOutlierAlpha(options.alpha,0.05);const inv=global.jStat?.studentt?.inv;
    if(typeof inv!=='function') return {kept:working.map(item=>item.value),removed,note:'Student-t inverse unavailable; Grubbs screening skipped.'};
    // Grubbs tests one extreme, not a sequence of selected hypotheses.
    if(working.length>=3){
      const center=mean(working.map(item=>item.value));
      const sd=Math.sqrt(working.reduce((sum,item)=>sum+Math.pow(item.value-center,2),0)/(working.length-1));
      if(!(sd>0)) return {kept:working.map(item=>item.value),removed};
      let maxIndex=0,maxG=-Infinity;working.forEach((item,index)=>{const g=Math.abs(item.value-center)/sd;if(g>maxG){maxG=g;maxIndex=index;}});
      const n=working.length;const tc=inv(1-(alpha/(2*n)),n-2);const critical=((n-1)/Math.sqrt(n))*Math.sqrt((tc*tc)/(n-2+(tc*tc)));
      if(maxG>critical){
        removed.push({...working[maxIndex],statistic:maxG,critical});working.splice(maxIndex,1);
      }
    }
    return {kept:working.map(item=>item.value),removed};
  }
  function flagMadBhObservations(values,options={}){
    const source=normalizeFiniteSample(values).map((value,index)=>({value,index}));
    if(source.length<4) return {kept:source.map(item=>item.value),removed:[],flags:[],note:'MAD heuristic needs at least four observations.'};
    const sorted=source.map(item=>item.value).sort((a,b)=>a-b);const median=quantileFromUnsorted(sorted,0.5);
    const mad=quantileFromUnsorted(source.map(item=>Math.abs(item.value-median)).sort((a,b)=>a-b),0.5);
    if(!(mad>0)) return {kept:source.map(item=>item.value),removed:[],flags:[],note:'MAD is zero; heuristic scores are undefined and no observations were flagged.'};
    const sigma=1.4826*mad;
    const scores=source.map(item=>({z:Math.abs((item.value-median)/sigma)}));
    const adjusted=applyPValueCorrection(scores.map(item=>normalTwoSidedPValue(item.z)),'bh');const q=sanitizeOutlierQ(options.q,0.01);
    const flags=[];source.forEach((item,index)=>{if(Number(adjusted[index])<=q&&scores[index].z>=3) flags.push({...item,robustZ:scores[index].z,adjustedScore:adjusted[index]});});
    return {kept:source.map(item=>item.value),removed:[],flags};
  }
  function detectRoutOutliers(values,options={}){
    const source=normalizeFiniteSample(values).map((value,index)=>({value,index}));
    const unchanged=note=>({kept:source.map(item=>item.value),removed:[],note});
    const n=source.length;
    if(n<4) return unchanged('ROUT needs at least four observations to screen the largest 30% of residuals.');
    const origin=quantileFromUnsorted(source.map(item=>item.value),0.5);
    const unit=source.reduce((largest,item)=>Math.max(largest,Math.abs(item.value-origin)),0);
    if(!(unit>0 && Number.isFinite(unit))) return unchanged('ROUT residual scale is unavailable; no observations excluded.');
    const sample=source.map(item=>(item.value-origin)/unit);
    const scaleAt=center=>quantileFromUnsorted(sample.map(value=>Math.abs(value-center)),0.6827)*n/(n-1);
    const merit=(center,scale)=>sample.reduce((sum,value)=>sum+Math.log1p(Math.pow((value-center)/scale,2)),0);
    let center=mean(sample),scale=scaleAt(center),damping=0.001,converged=false;
    // Motulsky & Brown (2006), equations 15-16, specialized to a constant
    // location model (K=1). Compare both merits using the candidate RSDR.
    for(let iteration=0;iteration<500;iteration+=1){
      if(!(scale>0)) return unchanged('ROUT residual scale is zero; no observations excluded.');
      let weightedResidual=0,weightSum=0;
      sample.forEach(value=>{const residual=value-center,weight=1/(1+Math.pow(residual/scale,2));weightedResidual+=weight*residual;weightSum+=weight;});
      const direction=weightedResidual/weightSum;
      if(Math.abs(direction)<=1e-8*Math.max(scale,1e-8)){converged=true;break;}
      const candidate=center+direction/(1+damping),candidateScale=scaleAt(candidate);
      if(!(candidateScale>0)) return unchanged('ROUT residual scale is zero; no observations excluded.');
      if(merit(candidate,candidateScale)<merit(center,candidateScale)){
        center=candidate;scale=candidateScale;damping=Math.max(1e-12,damping/10);
      }else{
        damping*=10;
        if(damping>1e12) break;
      }
    }
    if(!converged) return unchanged('ROUT robust fit did not converge; no observations excluded.');
    const ranked=sample.map((value,index)=>({index,residual:Math.abs(value-center)})).sort((a,b)=>a.residual-b.residual||a.index-b.index);
    const q=sanitizeOutlierQ(options.q,0.01),removed=[];
    for(let index=n-Math.floor(0.3*n);index<n;index+=1){
      const p=studentTTwoSidedPValue(ranked[index].residual/scale,n-1),threshold=q*(n-index)/n;
      if(p<threshold){
        ranked.slice(index).forEach(item=>removed.push({...source[item.index],residual:item.residual*unit,p:studentTTwoSidedPValue(item.residual/scale,n-1)}));
        break;
      }
    }
    const excluded=new Set(removed.map(item=>item.index));
    return {kept:source.filter(item=>!excluded.has(item.index)).map(item=>item.value),removed,center:origin+center*unit,rsdr:scale*unit,df:n-1,q,converged:true};
  }
  function screenStatsSample(values,mode,options){
    if(mode==='grubbs') return detectGrubbsOutliers(values,{alpha:options.alpha});
    if(mode==='routTest') return detectRoutOutliers(values,{q:options.q});
    return flagMadBhObservations(values,{q:options.q});
  }
  function preprocessStatsGroups(groups,labels,payload){
    const mode=sanitizeOutlierMode(payload.statsOutlierMode);
    const paired=payload.statsPaired && payload.statsMode!=='oneSample';
    const aligned=paired ? alignCompleteRows(groups,payload.rowIndicesByGroup) : null;
    const excludedIncompleteRows=aligned?.excludedRows || 0;
    const cleaned=paired ? aligned.groups : (groups||[]).map(normalizeFiniteSample);
    const auditNotes=[];const exclusions=[];const flags=[];
    if(aligned?.excludedRows){
      const count=aligned.excludedRows;
      auditNotes.push(`${count} ${count===1?'row':'rows'} with missing or non-numeric values across the selected groups ${count===1?'was':'were'} excluded to preserve paired/repeated-measures alignment.`);
    }
    if(mode==='none') return {groups:cleaned,auditNotes,exclusions,flags,excludedIncompleteRows};
    auditNotes.push(mode==='grubbs'
      ? 'Single-outlier Grubbs exclusion assumes normal data with at most one outlier per screened sample. Exclusion-based inference is exploratory: p-values and confidence intervals do not account for data-dependent selection.'
      : mode==='routTest'
        ? 'ROUT uses adaptive Lorentzian constant-location fitting and residual screening (Q per sample; maximum 30% excluded). Subsequent inference is exploratory and does not account for data-dependent exclusion.'
        : 'MAD + BH scores are heuristic flags, not ROUT or validated FDR control; all observations are retained.');
    if(paired&&cleaned.length>2){auditNotes.push('Outlier screening was not applied to repeated-measures designs with more than two groups to preserve row alignment.');return {groups:cleaned,auditNotes,exclusions,flags,excludedIncompleteRows};}
    if(paired&&cleaned.length===2){
      const pairs=computePairedSamples(cleaned[0],cleaned[1]);const differences=pairs.map(pair=>pair.a-pair.b);
      const result=screenStatsSample(differences,mode,{alpha:payload.statsOutlierAlpha,q:payload.statsOutlierQ});
      const removedIndices=new Set(result.removed.map(item=>item.index));const kept=pairs.filter((_,index)=>!removedIndices.has(index));
      result.removed.forEach(item=>exclusions.push({group:'paired-differences',index:aligned.rows[item.index],value:item.value}));
      (result.flags||[]).forEach(item=>flags.push({...item,group:'paired-differences',index:aligned.rows[item.index]}));
      if(result.note) auditNotes.push(result.note);
      auditNotes.push(`Outlier screening on paired differences excluded ${result.removed.length} row${result.removed.length === 1 ? '' : 's'}.`);
      if(flags.length) auditNotes.push(`Flagged paired differences: ${flags.map(item=>formatStatNumber(item.value)).join(', ')}; none excluded.`);
      if(exclusions.length) auditNotes.push(`Excluded paired differences: ${exclusions.map(item=>formatStatNumber(item.value)).join(', ')}.`);
      return {groups:[kept.map(pair=>pair.a),kept.map(pair=>pair.b)],auditNotes,exclusions,flags,excludedIncompleteRows};
    }
    const screenAlpha=resolveStatsOutlierAlpha(payload)/Math.max(1,cleaned.length);
    if(mode==='grubbs') auditNotes.push(`Grubbs screening uses Bonferroni α = ${formatStatNumber(screenAlpha)} across ${cleaned.length} selected samples.`);
    const processed=cleaned.map((group,index)=>{
      const result=screenStatsSample(group,mode,{alpha:screenAlpha,q:payload.statsOutlierQ});
      result.removed.forEach(item=>exclusions.push({group:labels[index],index:item.index,value:item.value}));
      (result.flags||[]).forEach(item=>flags.push({...item,group:labels[index]}));
      if(result.note) auditNotes.push(`${labels[index]}: ${result.note}`);
      if(result.removed.length) auditNotes.push(`${labels[index]}: excluded ${result.removed.map(item=>formatStatNumber(item.value)).join(', ')} by ${mode==='routTest'?'ROUT':'a single Grubbs test'}; n = ${group.length} → ${result.kept.length}.`);
      if(result.flags?.length) auditNotes.push(`${labels[index]}: flagged ${result.flags.map(item=>formatStatNumber(item.value)).join(', ')}; none excluded.`);
      return result.kept;
    });
    return {groups:processed,auditNotes,exclusions,flags,excludedIncompleteRows};
  }

  function computeAssumptionDiagnostics(groups,labels,options={}){
    const alpha=sanitizeStatsAlpha(options.alpha,ASSUMPTION_ALPHA);
    const requestedNormality=['shapiro-wilk','dagostino','auto'].includes(options.normalityMethod)?options.normalityMethod:'auto';
    const varianceMethod=options.varianceMethod==='bartlett'?'bartlett':'brown-forsythe';
    const distributionDiagnostic=options.distributionDiagnostic==='normal-vs-lognormal'?'normal-vs-lognormal':'normality-only';
    const diagnostics={normalityMethod:requestedNormality,varianceMethod,distributionDiagnostic,alpha,groups:[],warnings:[],distributionComparisons:[]};
    const qqSampleLimit=Number.isFinite(options.qqSampleLimit)?Math.max(25,Math.floor(options.qqSampleLimit)):ASSUMPTION_QQ_SAMPLE_LIMIT;
    const summaryList=Array.isArray(options.summaries)?options.summaries:null;
    let normalityFailures=0;
    const pairedContrasts=options.paired===true && groups.length>=2;
    const transformed=pairedContrasts || options.lognormal===true;
    const diagnosticGroups=pairedContrasts
      ? groups.slice(1).map(group=>computePairedSamples(group,groups[0]).map(pair=>options.ratio===true?Math.log(pair.a/pair.b):subtractRankObservation(pair.a,pair.b)))
      : options.lognormal===true?groups.map(group=>normalizeFiniteSample(group).map(value=>value>0?Math.log(value):NaN)):groups;
    diagnostics.normalityTarget=pairedContrasts?(options.ratio===true?'within-subject-log-ratios':'within-subject-contrasts'):options.lognormal===true?'log-observations':'group-observations';
    diagnosticGroups.forEach((group,index)=>{
      const label=pairedContrasts?`${labels[index+1] || `Group ${index+2}`} ${options.ratio===true?'/':'−'} ${labels[0] || 'Group 1'} (${options.ratio===true?'log ratios':'paired differences'})`:`${labels[index]||`Group ${index+1}`}${options.lognormal===true?' (log values)':''}`;
      const cleaned=normalizeFiniteSample(group);const unique=new Set(cleaned).size;
      let method=requestedNormality==='auto'?(cleaned.length<=5000&&unique===cleaned.length?'shapiro-wilk':'dagostino'):requestedNormality;
      let normality=method==='shapiro-wilk'?computeShapiroWilk(cleaned):computeDagostino(cleaned,transformed?null:summaryList?.[index]);
      if(requestedNormality==='auto'&&method==='dagostino'&&(!Number.isFinite(normality?.pValue)||cleaned.length<8)&&cleaned.length<=5000){method='shapiro-wilk';normality=computeShapiroWilk(cleaned);}
      normality={...normality,method,alpha,passed:isValidProbability(normality?.pValue)?normality.pValue>=alpha:normality?.passed??null};
      if(normality.warning) diagnostics.warnings.push(label + ": " + normality.warning);
      diagnostics.groups.push({label,size:cleaned.length,normality,qqPoints:cleaned.length?computeQQPoints(cleaned,{maxSampleSize:qqSampleLimit}):[]});
      if(normality.passed===false){
        normalityFailures+=1;
        diagnostics.warnings.push(`${label}: ${method} normality diagnostic flagged a deviation (${formatPExpression(normality.pValue)}).`);
      }else if(normality.passed == null){
        diagnostics.warnings.push(`${label}: ${normality.reason || `${method} normality could not be assessed.`}`);
      }
      if(distributionDiagnostic==='normal-vs-lognormal'){const comparison=computeDistributionComparison(cleaned);if(comparison)diagnostics.distributionComparisons.push({label,...comparison});}
    });
    const variance=pairedContrasts
      ? {method:'not-applicable',passed:null,pValue:null,reason:'Between-group variance equality is not a paired-test assumption.'}
      : varianceMethod==='bartlett'?computeBartlettVarianceDiagnostics(diagnosticGroups,labels,{alpha}):computeVarianceDiagnostics(diagnosticGroups,labels,{alpha,summaries:transformed?null:summaryList});
    if(variance?.warning) diagnostics.warnings.push(variance.warning);
    diagnostics.variance=variance;diagnostics.varianceConcern=variance?.passed===false;diagnostics.normalityFailures=normalityFailures;
    if(diagnostics.varianceConcern) diagnostics.warnings.push(`Variance diagnostic (${varianceMethod}) flagged heterogeneity (${formatPExpression(variance.pValue)}).`);
    diagnostics.recommendWelch=diagnostics.varianceConcern && options.paired!==true;
    diagnostics.recommendNonParametric=false;
    diagnostics.guidance=[
      'A nonsignificant normality test does not establish normality; inspect plots and the study context.',
      'Small samples have low diagnostic power; large samples detect minor departures. Balance, skew, influential values, and the target effect matter more than a normality-test cutoff.',
      options.family==='nonparametric'
        ? 'Rank tests do not need normal observations: signed-rank tests require symmetric differences, and distributional interpretations depend on the design and group shapes.'
        : options.paired===true
        ? 'For paired t-tests, assess within-subject differences; repeated-measures ANOVA also needs an appropriate covariance/sphericity model.'
        : 'For mean comparisons, unequal spreads or unequal sample sizes favor considering Welch; rank tests answer different distributional questions.',
      'Diagnostics do not select or change the analysis.'
    ];
    if(options.trendTest===true) diagnostics.trend=computeLinearTrendTest(groups,{alternative:options.alternative});
    return diagnostics;
  }
  function mean(arr){
    return arr.reduce((s, v) => s + v, 0) / arr.length;
  }

  function createUnavailableStatResult(base, message){
    return { available: false, message, ...base };
  }

  function sanitizeOneSampleNullValue(value){
    const numeric = Number(value);
    if(Number.isFinite(numeric)){
      return numeric;
    }
    return 0;
  }

  function resolveTCritical(df, alpha){
    const quantile=ensureStats()?.studentTQuantile;
    const level=Number.isFinite(alpha) ? alpha : 0.05;
    return typeof quantile==='function' && Number.isFinite(df) && df>0
      ? quantile(1 - (level / 2),df) : NaN;
  }

  function normalizeFiniteSample(values){
    return (Array.isArray(values) ? values : []).map(toFiniteObservation).filter(Number.isFinite);
  }

  function validSampleMoments(value, minimumN = 1){
    return value != null && !Array.isArray(value) && Number.isSafeInteger(value.n)
      && value.n >= minimumN && Number.isFinite(value.mean) && Number.isFinite(value.M2)
      && value.M2 >= 0 && (value.n !== 1 || value.M2 === 0);
  }

  function sampleMoments(values){
    if(!Array.isArray(values)) return validSampleMoments(values) ? values : { n: 0, mean: NaN, M2: NaN };
    const sample = normalizeFiniteSample(values);
    const moments = Shared.numericMoments.collect(sample);
    return { n: sample.length, mean: Shared.numericMoments.mean(moments), M2: moments.M2 };
  }

  function numericSampleMoments(values){
    return sampleMoments(Array.isArray(values) ? values.filter(Number.isFinite) : values);
  }

  // Independent mean procedures share the same moment domain. Preserve raw
  // observation-only methods and diagnostics as a separate eligibility class.
  const SUMMARY_TEST_VARIANTS = Object.freeze(['classic', 'welch']);
  const SUMMARY_POST_HOC = Object.freeze(['standard', 'auto', 'anovaPooled', 'tukey', 'gamesHowell',
    'tamhaneT2', 'dunnettTest', 'dunnettT3Test', 'dunnett', 'dunnettT3']);

  function toFiniteObservation(value){
    return Shared.numericMoments.observation(value);
  }

  // Compact renderer samples carry source-row IDs; direct callers use array positions.
  // Intersect rows before any filtering or screening can shift subject identity.
  function alignCompleteRows(groups,rowIndicesByGroup=[]){
    const rowSets=new Set();
    const maps=(Array.isArray(groups)?groups:[]).map((group,groupIndex)=>{
      const map=new Map();
      (Array.isArray(group)?group:[]).forEach((value,index)=>{
        const row=rowIndicesByGroup?.[groupIndex]?.[index] ?? index;
        rowSets.add(row);
        const numeric=toFiniteObservation(value);
        if(Number.isFinite(numeric)) map.set(row,numeric);
      });
      return map;
    });
    const rows=[...rowSets].filter(row=>maps.every(map=>map.has(row))).sort((a,b)=>a-b);
    return {groups:maps.map(map=>rows.map(row=>map.get(row))),rows,excludedRows:rowSets.size-rows.length};
  }

  function resolveDegenerateTResult(diff,df,options={}){
    return createUnavailableStatResult({
      t:NaN,
      df,
      p:NaN,
      diff,
      ciLow:NaN,
      ciHigh:NaN,
      ciLevel:sanitizeStatsCiLevel(options.ciLevel),
      alternative:sanitizeStatsAlternative(options.alternative)
    },'Zero estimated variance does not provide a sampling-based t-test or confidence interval.');
  }

  function tTest(a, b, options={}){
    const aMoments=sampleMoments(a), bMoments=sampleMoments(b);
    const na=aMoments.n, nb=bMoments.n;
    if(!validSampleMoments(aMoments,2) || !validSampleMoments(bMoments,2)){
      return createUnavailableStatResult({ t:NaN,df:NaN,p:NaN,nA:na,nB:nb },'Welch t-test needs at least two values per group and finite sample moments.');
    }
    const ma=aMoments.mean, mb=bMoments.mean;
    const va=aMoments.M2/(na-1), vb=bMoments.M2/(nb-1);
    const seSquared=(va/na)+(vb/nb);
    const se=Math.sqrt(Math.max(seSquared,0));
    const dfDenominator=(Math.pow(va/na,2)/(na-1))+(Math.pow(vb/nb,2)/(nb-1));
    const df=dfDenominator>0 ? Math.pow(seSquared,2)/dfDenominator : na+nb-2;
    const diff=ma-mb;
    if(se===0){
      return { ...resolveDegenerateTResult(diff,df,options),df,se,diff,meanA:ma,meanB:mb,nA:na,nB:nb,method:'welch-t' };
    }
    const t=diff/se;
    const p=resolveStudentTPValue(t,df,options.alternative);
    return { t,df,p,se,diff,meanA:ma,meanB:mb,nA:na,nB:nb,method:'welch-t',...createTInterval(diff,se,df,options) };
  }

  function tTestEqualVariance(a,b,options={}){
    const aMoments=sampleMoments(a), bMoments=sampleMoments(b);
    const na=aMoments.n, nb=bMoments.n;
    if(!validSampleMoments(aMoments,2) || !validSampleMoments(bMoments,2)){
      return createUnavailableStatResult({ t:NaN,df:NaN,p:NaN,nA:na,nB:nb },'Unpaired t-test needs at least two values per group and finite sample moments.');
    }
    const ma=aMoments.mean, mb=bMoments.mean;
    const df=na+nb-2;
    const pooledVariance=(aMoments.M2+bMoments.M2)/df;
    const se=Math.sqrt(Math.max(0,pooledVariance*((1/na)+(1/nb))));
    const diff=ma-mb;
    if(se===0){
      return { ...resolveDegenerateTResult(diff,df,options),df,se,diff,meanA:ma,meanB:mb,nA:na,nB:nb,method:'student-t' };
    }
    const t=diff/se;
    const p=resolveStudentTPValue(t,df,options.alternative);
    return { t,df,p,se,diff,meanA:ma,meanB:mb,nA:na,nB:nb,method:'student-t',...createTInterval(diff,se,df,options) };
  }

  function tTestPaired(a, b, options={}){
    const pairs=computePairedSamples(a,b).map(pair=>pair.a-pair.b);
    const n=pairs.length;
    if(n<2){
      return createUnavailableStatResult({ t:NaN,df:NaN,p:NaN,n },'Paired t-test needs at least two complete pairs.');
    }
    const diff=mean(pairs);
    const variance=pairs.reduce((sum,value)=>sum+Math.pow(value-diff,2),0)/(n-1);
    const se=Math.sqrt(Math.max(variance,0))/Math.sqrt(n);
    const df=n-1;
    if(se===0){
      return { ...resolveDegenerateTResult(diff,df,options),df,se,diff,meanDiff:diff,n,method:'paired-t' };
    }
    const t=diff/se;
    const p=resolveStudentTPValue(t,df,options.alternative);
    return { t,df,p,se,diff,meanDiff:diff,n,method:'paired-t',...createTInterval(diff,se,df,options) };
  }

  function tTestOneSample(values, nullValue, options={}){
    const target=sanitizeOneSampleNullValue(nullValue);
    const moments=sampleMoments(values);
    const n=moments.n;
    if(!validSampleMoments(moments,2)){
      return createUnavailableStatResult({ t:NaN,df:NaN,p:NaN,n,mean:NaN,sd:NaN },'One-sample t-test needs at least two values.');
    }
    const meanVal=moments.mean;
    const variance=moments.M2/(n-1);
    const sd=Math.sqrt(Math.max(variance,0));
    const se=sd/Math.sqrt(n);
    const diff=meanVal-target;
    const df=n-1;
    if(se===0){
      return { ...resolveDegenerateTResult(diff,df,options),df,se,diff,n,mean:meanVal,sd,method:'one-sample-t' };
    }
    const t=diff/se;
    const p=resolveStudentTPValue(t,df,options.alternative);
    return { t,df,p,se,diff,n,mean:meanVal,sd,method:'one-sample-t',...createTInterval(diff,se,df,options) };
  }

  function requirePositiveSamples(a,b,label){
    const sampleA=normalizeFiniteSample(a);
    const sampleB=normalizeFiniteSample(b);
    if(sampleA.some(value=>value<=0) || sampleB.some(value=>value<=0)){
      return { ok:false, result:createUnavailableStatResult({ t:NaN,df:NaN,p:NaN },`${label} requires strictly positive values.`) };
    }
    return { ok:true, sampleA, sampleB };
  }

  function convertLogDifferenceToRatio(result,sampleA,sampleB,method){
    if(!result || result.available===false){
      return result;
    }
    const expBound=value=>value===Infinity ? Infinity : value===-Infinity ? 0 : (Number.isFinite(value) ? Math.exp(value) : NaN);
    const ratio=Number.isFinite(result.diff) ? Math.exp(result.diff) : NaN;
    return {
      ...result,
      method,
      logDiff:result.diff,
      ratio,
      diff:ratio,
      meanDiff:ratio,
      ciLow:expBound(result.ciLow),
      ciHigh:expBound(result.ciHigh),
      scale:'ratio',
      estimateLabel:'Geometric mean ratio (A/B)',
      geoMeanA:sampleA.length ? Math.exp(mean(sampleA.map(Math.log))) : NaN,
      geoMeanB:sampleB.length ? Math.exp(mean(sampleB.map(Math.log))) : NaN
    };
  }

  function lognormalWelchTTest(a,b,options={}){
    const checked=requirePositiveSamples(a,b,"Lognormal Welch's t-test");
    if(!checked.ok){
      return checked.result;
    }
    const result=tTest(checked.sampleA.map(Math.log),checked.sampleB.map(Math.log),options);
    return convertLogDifferenceToRatio(result,checked.sampleA,checked.sampleB,'lognormal-welch-t');
  }

  function lognormalTTestEqualVariance(a,b,options={}){
    const checked=requirePositiveSamples(a,b,'Lognormal t-test');
    if(!checked.ok){
      return checked.result;
    }
    const result=tTestEqualVariance(checked.sampleA.map(Math.log),checked.sampleB.map(Math.log),options);
    return convertLogDifferenceToRatio(result,checked.sampleA,checked.sampleB,'lognormal-student-t');
  }

  function ratioTTest(a,b,options={}){
    const [sampleA,sampleB]=alignCompleteRows([a,b]).groups;
    const checked=requirePositiveSamples(sampleA,sampleB,'Ratio t-test');
    if(!checked.ok){
      return checked.result;
    }
    const logRatios=checked.sampleA.map((value,index)=>Math.log(value/checked.sampleB[index]));
    const result=tTestOneSample(logRatios,0,options);
    return convertLogDifferenceToRatio({ ...result,diff:result.diff },checked.sampleA,checked.sampleB,'ratio-t');
  }

  function resolveNormalPValue(z, alternative){
    const safeAlternative=sanitizeStatsAlternative(alternative);
    if(!Number.isFinite(z)){
      return NaN;
    }
    let stats=null;
    try{
      stats=ensureStats();
    }catch(err){
      logDebug('Debug: box stats normal distribution unavailable',{ message:err?.message || String(err) });
    }
    if(safeAlternative==='greater' && typeof stats?.normalUpperTail==='function'){
      return resolvePValue(stats.normalUpperTail(z));
    }
    if(safeAlternative==='less' && typeof stats?.normalUpperTail==='function'){
      return resolvePValue(stats.normalUpperTail(-z));
    }
    return normalTwoSidedPValue(z);
  }

  function resolveRankResamplingMode(options, exactStateCount, autoMonteCarloEligible = false){
    const requested=sanitizeResamplingMode(options?.resamplingMode);
    if(requested==='exact'){
      return Number.isFinite(exactStateCount) && exactStateCount<=200000 ? 'exact' : 'monte-carlo';
    }
    if(requested==='monte-carlo' || requested==='asymptotic'){
      return requested;
    }
    if(Number.isFinite(exactStateCount) && exactStateCount<=200000){
      return 'exact';
    }
    return autoMonteCarloEligible ? 'monte-carlo' : 'asymptotic';
  }

  function empiricalRankPValue(observed, sampled, alternative, center){
    const safeAlternative=sanitizeStatsAlternative(alternative);
    const values=(Array.isArray(sampled)?sampled:[]).filter(Number.isFinite);
    if(!values.length || !Number.isFinite(observed)){
      return NaN;
    }
    let extreme=0;
    values.forEach(value=>{
      if(safeAlternative==='greater'){
        if(value>=observed-1e-12) extreme+=1;
      }else if(safeAlternative==='less'){
        if(value<=observed+1e-12) extreme+=1;
      }else if(Math.abs(value-center)>=Math.abs(observed-center)-1e-12){
        extreme+=1;
      }
    });
    return clamp(extreme/values.length,0,1);
  }

  function enumerateCombinationSums(values, choose, visitor){
    const source=Array.isArray(values)?values:[];
    const selected=[];
    function visit(start,remaining,sum){
      if(remaining===0){
        visitor(sum,selected);
        return;
      }
      for(let index=start;index<=source.length-remaining;index+=1){
        selected.push(index);
        visit(index+1,remaining-1,sum+source[index]);
        selected.pop();
      }
    }
    visit(0,choose,0);
  }

  function binomialStateCount(n,k){
    const safeN=Math.max(0,Math.floor(Number(n)||0));
    const safeK=Math.max(0,Math.min(safeN,Math.floor(Number(k)||0)));
    const m=Math.min(safeK,safeN-safeK);
    let value=1;
    for(let index=1;index<=m;index+=1){
      value=(value*(safeN-m+index))/index;
      if(value>200000){
        return value;
      }
    }
    return Math.round(value);
  }

  function kolmogorovSmirnovTwoSample(a,b,options={}){
    const sharedTest=Shared.stats?.kolmogorovSmirnovTwoSample;
    if(typeof sharedTest!=='function'){
      throw new Error('Shared two-sample Kolmogorov-Smirnov test is unavailable.');
    }
    return sharedTest(a,b,options);
  }

  function rankArray(arr){
    const sorted=(Array.isArray(arr)?arr:[]).map((value,index)=>({value,index})).sort((a,b)=>a.value-b.value);
    const ranks=new Array(sorted.length);
    const tieCounts=[];
    let index=0;
    while(index<sorted.length){
      let end=index+1;
      while(end<sorted.length && sorted[end].value===sorted[index].value){
        end+=1;
      }
      const averageRank=((index+1)+end)/2;
      for(let cursor=index;cursor<end;cursor+=1){
        ranks[sorted[cursor].index]=averageRank;
      }
      if(end-index>1){
        tieCounts.push(end-index);
      }
      index=end;
    }
    return { ranks,tieCounts };
  }

  function computeMannWhitneyStatistic(sampleA,sampleB){
    const all=[
      ...sampleA.map(value=>({value,group:0})),
      ...sampleB.map(value=>({value,group:1}))
    ];
    const rankInfo=rankArray(all.map(item=>item.value));
    let rankSumA=0;
    all.forEach((item,index)=>{
      if(item.group===0){
        rankSumA+=rankInfo.ranks[index];
      }
    });
    const na=sampleA.length;
    const nb=sampleB.length;
    const uA=rankSumA-(na*(na+1)/2);
    const uB=(na*nb)-uA;
    return { uA,uB,rankSumA,tieCounts:rankInfo.tieCounts };
  }

  // Exact no-tie Mann–Whitney U probabilities can be computed without
  // enumerating C(nA+nB,nA) individual label assignments.  This dynamic
  // program counts rank subsets by size and sum, with O(N*k*maxSum) work.
  // Bound the work before allocating memory; the common small-n exact path
  // and asymptotic/Monte-Carlo alternatives remain unchanged.
  function exactMannWhitneyPValue(nA,nB,observedUA,alternative){
    const total=nA+nB;
    const k=Math.min(nA,nB);
    const maxSum=k*(2*total-k+1)/2;
    if(!Number.isSafeInteger(maxSum) || total*k*(maxSum+1)>15000000
      || maxSum>15000 || !Number.isInteger(observedUA)){
      return null;
    }
    const dp=Array.from({length:k+1},()=>new Float64Array(maxSum+1));
    dp[0][0]=1;
    for(let rank=1;rank<=total;rank++){
      for(let chosen=Math.min(rank,k);chosen>=1;chosen--){
        const current=dp[chosen];
        const previous=dp[chosen-1];
        const first=chosen*(chosen+1)/2;
        const last=Math.min(maxSum,chosen*(2*rank-chosen+1)/2);
        for(let sum=last;sum>=first;sum--){
          if(sum>=rank) current[sum]+=previous[sum-rank];
        }
      }
    }
    const minSum=k*(k+1)/2;
    const totalPairs=nA*nB;
    const observedForSmaller=nA===k ? observedUA : totalPairs-observedUA;
    const effectiveAlternative=nA===k ? alternative
      : (alternative==='greater' ? 'less' : alternative==='less' ? 'greater' : 'two-sided');
    let lower=0,upper=0,totalCount=0;
    for(let sum=minSum;sum<=maxSum;sum++){
      const count=dp[k][sum];
      const u=sum-minSum;
      totalCount+=count;
      if(u<=observedForSmaller) lower+=count;
      if(u>=observedForSmaller) upper+=count;
    }
    if(!Number.isFinite(totalCount) || totalCount<=0) return null;
    const p=effectiveAlternative==='less' ? lower/totalCount
      : effectiveAlternative==='greater' ? upper/totalCount
      : 2*Math.min(lower,upper)/totalCount;
    return Math.max(0,Math.min(1,p));
  }

  function mannWhitney(a,b,options={}){
    const sampleA=normalizeFiniteSample(a);
    const sampleB=normalizeFiniteSample(b);
    const na=sampleA.length;
    const nb=sampleB.length;
    if(!na || !nb){
      return createUnavailableStatResult({ U:NaN,U1:NaN,U2:NaN,z:NaN,p:NaN,nA:na,nB:nb },'Mann-Whitney test needs at least one value per group.');
    }
    const alternative=sanitizeStatsAlternative(options.alternative);
    const observed=computeMannWhitneyStatistic(sampleA,sampleB);
    const center=na*nb/2;
    const totalN=na+nb;
    const exactStates=observed.tieCounts.length ? Infinity : binomialStateCount(totalN,na);
    const resamplingMode=resolveRankResamplingMode(options,exactStates,(na+nb)<=40);
    let p=NaN;
    let method='asymptotic';
    // Explicit exact tests from a native analysis definition must not silently
    // become approximate merely because the combination count is enormous.
    if(options?.resamplingMode==='exact' && observed.tieCounts.length===0){
      const exact=exactMannWhitneyPValue(na,nb,observed.uA,alternative);
      if(exact!==null){ p=exact; method='exact'; }
    }
    if(method==='exact'){
      // Exact probability already computed by dynamic programming.
    }else if(resamplingMode==='exact'){
      const rankValues=Array.from({length:totalN},(_,index)=>index+1);
      const sampled=[];
      enumerateCombinationSums(rankValues,na,rankSum=>{
        sampled.push(rankSum-(na*(na+1)/2));
      });
      p=empiricalRankPValue(observed.uA,sampled,alternative,center);
      method='exact';
    }else if(resamplingMode==='monte-carlo'){
      const iterations=sanitizeMonteCarloIterations(options.iterations,10000);
      const nextRandom=createSeededRandom(sanitizeStatsSeed(options.seed,1337)+na*101+nb*211);
      const pooled=sampleA.concat(sampleB);
      const sampled=[];
      for(let iteration=0;iteration<iterations;iteration+=1){
        const shuffled=shuffleInPlace(pooled.slice(),nextRandom);
        sampled.push(computeMannWhitneyStatistic(shuffled.slice(0,na),shuffled.slice(na)).uA);
      }
      p=computeEmpiricalPValue(observed.uA,sampled,alternative,{ mode:'signed',center });
      method='monte-carlo';
    }
    const tieTerm=observed.tieCounts.reduce((sum,count)=>sum+(count*count*count-count),0);
    const variance=(na*nb/12)*((totalN+1)-(totalN>1?tieTerm/(totalN*(totalN-1)):0));
    const sigma=Math.sqrt(Math.max(variance,0));
    const delta=observed.uA-center;
    const continuity=delta===0 ? 0 : 0.5*Math.sign(delta);
    const z=sigma>0 ? (delta-continuity)/sigma : 0;
    if(!Number.isFinite(p)){
      p=resolveNormalPValue(z,alternative);
    }
    return {
      U:alternative==='two-sided'?Math.min(observed.uA,observed.uB):observed.uA,
      U1:observed.uA,
      U2:observed.uB,
      z,
      p:resolvePValue(p),
      nA:na,
      nB:nb,
      method,
      alternative
    };
  }

  // Subtract the shortest round-trip decimal representations exactly. This
  // repairs arithmetic-created ties without applying a tolerance to observations.
  function subtractRankObservation(a,b){
    if(Number.isSafeInteger(a) && Number.isSafeInteger(b) && Number.isSafeInteger(a-b)) return a-b;
    const decimal=value=>{
      const [mantissa,power='0']=String(value).toLowerCase().split('e');
      const [integer,fraction='']=mantissa.split('.');
      return {coefficient:BigInt(integer+fraction),exponent:Number(power)-fraction.length};
    };
    const left=decimal(a),right=decimal(b);
    const exponent=Math.min(left.exponent,right.exponent);
    const difference=left.coefficient*10n**BigInt(left.exponent-exponent)-right.coefficient*10n**BigInt(right.exponent-exponent);
    return Number(`${difference}e${exponent}`);
  }

  function computeSignedRankSums(differences){
    const nonZero=differences.filter(value=>value!==0);
    const rankInfo=rankArray(nonZero.map(Math.abs));
    let wPositive=0;
    let wNegative=0;
    rankInfo.ranks.forEach((rank,index)=>{
      if(nonZero[index]>0){
        wPositive+=rank;
      }else{
        wNegative+=rank;
      }
    });
    return {nonZero,rankInfo,wPositive,wNegative};
  }

  // Tied absolute differences produce midranks (half-integers). Their exact
  // random-sign null is still finite and computable: scale each rank by two
  // and convolve the independent +/- sign choices. This is an exact DP over
  // rank sums, not a Monte Carlo approximation or a 2^n enumeration.
  // The work limit is shared with the Prism source gate; above it the normal
  // resampling policy applies and the result must not be mislabelled exact.
  function canComputeExactSignedRank(count){
    return Number.isSafeInteger(count) && count >= 0
      && count * (count * (count + 1) + 1) <= 200000;
  }

  function exactSignedRankPValue(ranks,observedPositive,alternative){
    const n=ranks.length;
    if(!canComputeExactSignedRank(n)) return null;
    const scaled=ranks.map(rank=>rank*2);
    if(scaled.some(rank=>!Number.isSafeInteger(rank) || rank<1)) return null;
    const total=scaled.reduce((sum,rank)=>sum+rank,0);
    const observed=observedPositive*2;
    if(!Number.isSafeInteger(total) || !Number.isSafeInteger(observed)) return null;
    const probabilities=new Float64Array(total+1);
    probabilities[0]=1;
    let used=0;
    for(const rank of scaled){
      // Descending order keeps the unmodified lower-sum mass until consumed.
      for(let sum=used;sum>=0;sum--){
        const half=probabilities[sum]/2;
        probabilities[sum]=half;
        probabilities[sum+rank]+=half;
      }
      used+=rank;
    }
    const center=total/2;
    const distance=Math.abs(observed-center);
    let p=0;
    for(let sum=0;sum<=total;sum++){
      const extreme=alternative==='greater' ? sum>=observed
        : alternative==='less' ? sum<=observed
          : Math.abs(sum-center)>=distance;
      if(extreme) p+=probabilities[sum];
    }
    return Math.max(0,Math.min(1,p));
  }

  function computeSignedRankFromDifferences(differences,options={}){
    const cleaned=normalizeFiniteSample(differences);
    const {nonZero,rankInfo,wPositive,wNegative}=computeSignedRankSums(cleaned);
    const n=cleaned.length;
    const effectiveN=nonZero.length;
    const median=quantileFromUnsorted(cleaned,0.5);
    if(!effectiveN){
      return { W:0,WPositive:0,WNegative:0,z:0,p:1,n,effectiveN,median,method:'degenerate',alternative:sanitizeStatsAlternative(options.alternative) };
    }
    const alternative=sanitizeStatsAlternative(options.alternative);
    const totalRank=wPositive+wNegative;
    const center=totalRank/2;
    const exactWork=canComputeExactSignedRank(effectiveN)
      ? effectiveN*(effectiveN*(effectiveN+1)+1) : Infinity;
    const resamplingMode=resolveRankResamplingMode(options,exactWork,effectiveN<=40);
    let p=NaN;
    let method='asymptotic';
    if(resamplingMode==='exact'){
      p=exactSignedRankPValue(rankInfo.ranks,wPositive,alternative);
      if(Number.isFinite(p)) method='exact';
    }
    if(method!=='exact' && resamplingMode==='monte-carlo'){
      const iterations=sanitizeMonteCarloIterations(options.iterations,10000);
      const nextRandom=createSeededRandom(sanitizeStatsSeed(options.seed,1337)+effectiveN*307);
      const sampled=[];
      for(let iteration=0;iteration<iterations;iteration+=1){
        let sum=0;
        rankInfo.ranks.forEach(rank=>{
          if(nextRandom()>=0.5){
            sum+=rank;
          }
        });
        sampled.push(sum);
      }
      p=computeEmpiricalPValue(wPositive,sampled,alternative,{ mode:'signed',center });
      method='monte-carlo';
    }
    const variance=rankInfo.ranks.reduce((sum,rank)=>sum+(rank*rank),0)/4;
    const sigma=Math.sqrt(Math.max(variance,0));
    const delta=wPositive-center;
    const continuity=delta===0 ? 0 : 0.5*Math.sign(delta);
    const z=sigma>0 ? (delta-continuity)/sigma : 0;
    if(!Number.isFinite(p)){
      p=resolveNormalPValue(z,alternative);
    }
    return {
      W:alternative==='two-sided'?Math.min(wPositive,wNegative):wPositive,
      WPositive:wPositive,
      WNegative:wNegative,
      z,
      p:resolvePValue(p),
      n,
      effectiveN,
      median,
      method,
      alternative
    };
  }

  function wilcoxonOneSample(values,nullValue,options={}){
    const target=sanitizeOneSampleNullValue(nullValue);
    const cleaned=normalizeFiniteSample(values);
    if(!cleaned.length){
      return createUnavailableStatResult({ W:NaN,z:NaN,p:NaN,n:0,effectiveN:0,median:NaN },'One-sample Wilcoxon test needs at least one value.');
    }
    return computeSignedRankFromDifferences(cleaned.map(value=>subtractRankObservation(value,target)),options);
  }

  function wilcoxonSignedRank(a,b,options={}){
    const differences=computePairedSamples(a,b).map(pair=>subtractRankObservation(pair.a,pair.b));
    if(!differences.length){
      return createUnavailableStatResult({ W:NaN,z:NaN,p:NaN,n:0,effectiveN:0,median:NaN },'Wilcoxon signed-rank test needs at least one complete numeric pair.');
    }
    return computeSignedRankFromDifferences(differences,options);
  }


  function anova(groups){
    const moments=groups.map(sampleMoments);
    const k=moments.length;
    const counts=moments.map(group=>group.n);
    const means=moments.map(group=>group.mean);
    const n=counts.reduce((sum,count)=>sum+count,0);
    const dfBetween=k-1, dfWithin=n-k;
    if(k<2 || !Number.isSafeInteger(n) || dfWithin<=0 || !moments.every(group=>validSampleMoments(group))){
      return createUnavailableStatResult({F:NaN,p:NaN,dfBetween,dfWithin},'ANOVA requires finite group moments and positive residual degrees of freedom.');
    }
    const grand=means.reduce((sum,mu,i)=>sum+mu*(counts[i]/n),0);
    const ssBetween=means.reduce((sum,mu,i)=>sum+counts[i]*(mu-grand)**2,0);
    const ssWithin=moments.reduce((sum,group)=>sum+group.M2,0);
    const msBetween=ssBetween/dfBetween, msWithin=ssWithin/dfWithin;
    const F=msBetween/msWithin;
    const p=fUpperTailPValue(F,dfBetween,dfWithin);
    return {F,p,dfBetween,dfWithin,ssBetween,ssWithin,ssTotal:ssBetween+ssWithin,msWithin,means,counts,totalN:n};
  }

  function kruskalWallis(groups){
    const n=groups.reduce((s,g)=>s+g.length,0);
    const all=groups.flat();
    const rankInfo=rankValuesWithTieInfo(all);
    const ranks=rankInfo.ranks;
    let idx=0;
    const R=groups.map(g=>{
      const r=ranks.slice(idx, idx+g.length).reduce((a,b)=>a+b,0);
      idx+=g.length;
      return r;
    });
    const rawH=(12/(n*(n+1)))*R.reduce((sum,ri,i)=>sum+Math.pow(ri,2)/groups[i].length,0)-3*(n+1);
    const tieDenom=Math.pow(n,3)-n;
    const tieCorrection=tieDenom>0 ? (1-(rankInfo.tieTerm/tieDenom)) : 1;
    const H=tieCorrection>0 ? (rawH/tieCorrection) : rawH;
    const df=groups.length-1;
    const p=chiSquareUpperTailPValue(H, df);
    return {
      H,p,n,k:groups.length,
      epsilonSquared:computeKruskalEpsilonSquared(H,groups.length,n),
      tieCorrected:tieCorrection!==1,
      tieCorrection
    };
  }

  function rankValuesWithTieInfo(values){
    const sorted = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
    const ranks = new Array(values.length);
    let tieTerm = 0;
    let start = 0;
    while(start < sorted.length){
      let end = start + 1;
      while(end < sorted.length && sorted[end].v === sorted[start].v){
        end++;
      }
      const tieCount = end - start;
      const avg = (start + 1 + end) / 2;
      for(let idx = start; idx < end; idx++){
        ranks[sorted[idx].i] = avg;
      }
      if(tieCount > 1){
        tieTerm += Math.pow(tieCount, 3) - tieCount;
      }
      start = end;
    }
    return { ranks, tieTerm };
  }

  function unavailableSphericity(reason){
    return {
      ggAvailable:false,
      hfAvailable:false,
      ggReason:reason,
      hfReason:reason,
      ggEpsilon:NaN,
      hfEpsilon:NaN
    };
  }

  function buildOrthonormalHelmert(levelCount){
    const dimensions=levelCount-1;
    const basis=Array.from({ length:levelCount },()=>new Array(dimensions).fill(0));
    for(let contrast=0;contrast<dimensions;contrast++){
      const count=contrast+1;
      const denominator=Math.sqrt(count*(count+1));
      for(let level=0;level<=contrast;level++) basis[level][contrast]=1/denominator;
      basis[count][contrast]=-count/denominator;
    }
    return basis;
  }

  function computeContrastSpaceSphericity(contrastRows){
    const rows=Array.isArray(contrastRows)?contrastRows:[];
    const subjectCount=rows.length;
    const dimension=Array.isArray(rows[0])?rows[0].length:0;
    if(subjectCount<2 || dimension<1 || rows.some(row=>
      !Array.isArray(row) || row.length!==dimension || row.some(value=>!Number.isFinite(value)))){
      return unavailableSphericity('invalid-contrast-scores');
    }
    const covarianceCells=dimension*dimension;
    if(!Number.isSafeInteger(covarianceCells) || covarianceCells>BOX_SPHERICITY_MAX_COVARIANCE_CELLS){
      return unavailableSphericity('sphericity-covariance-resource-limit');
    }

    const means=new Array(dimension).fill(0);
    for(let column=0;column<dimension;column++){
      const mean=stableFiniteMean(rows.map(row=>row[column]));
      if(mean===null) return unavailableSphericity('non-finite-contrast-mean');
      means[column]=mean;
    }

    let deviationScale=0;
    for(let subject=0;subject<subjectCount;subject++){
      for(let column=0;column<dimension;column++){
        const deviation=rows[subject][column]-means[column];
        if(!Number.isFinite(deviation)) return unavailableSphericity('non-finite-contrast-deviation');
        deviationScale=Math.max(deviationScale,Math.abs(deviation));
      }
    }
    if(deviationScale===0) return unavailableSphericity('zero-within-subject-contrast-variance');

    const covariance=new Float64Array(covarianceCells);
    const divisor=subjectCount-1;
    for(let row=0;row<dimension;row++){
      for(let column=row;column<dimension;column++){
        let crossProduct=0;
        let compensation=0;
        for(let subject=0;subject<subjectCount;subject++){
          const left=(rows[subject][row]-means[row])/deviationScale;
          const right=(rows[subject][column]-means[column])/deviationScale;
          const adjusted=left*right-compensation;
          const next=crossProduct+adjusted;
          compensation=(next-crossProduct)-adjusted;
          crossProduct=next;
        }
        const value=crossProduct/divisor;
        if(!Number.isFinite(value)) return unavailableSphericity('non-finite-contrast-covariance');
        covariance[row*dimension+column]=value;
        covariance[column*dimension+row]=value;
      }
    }
    let trace=0;
    let traceCompensation=0;
    let traceSquare=0;
    let traceSquareCompensation=0;
    for(let row=0;row<dimension;row++){
      const traceAdjusted=covariance[row*dimension+row]-traceCompensation;
      const nextTrace=trace+traceAdjusted;
      traceCompensation=(nextTrace-trace)-traceAdjusted;
      trace=nextTrace;
      for(let column=0;column<dimension;column++){
        const value=covariance[row*dimension+column];
        const squareAdjusted=value*value-traceSquareCompensation;
        const nextTraceSquare=traceSquare+squareAdjusted;
        traceSquareCompensation=(nextTraceSquare-traceSquare)-squareAdjusted;
        traceSquare=nextTraceSquare;
      }
    }
    if(!(trace>0) || !(traceSquare>0) || !Number.isFinite(trace) || !Number.isFinite(traceSquare)){
      return unavailableSphericity('zero-or-non-finite-contrast-covariance');
    }
    let ggEpsilon=(trace*trace)/(dimension*traceSquare);
    const lowerBound=1/dimension;
    const ggTolerance=64*Number.EPSILON*Math.max(1,Math.abs(ggEpsilon));
    if(!Number.isFinite(ggEpsilon) || ggEpsilon<lowerBound-ggTolerance || ggEpsilon>1+ggTolerance){
      return unavailableSphericity('greenhouse-geisser-epsilon-out-of-range');
    }
    ggEpsilon=Math.min(1,Math.max(lowerBound,ggEpsilon));
    if(dimension===1){
      return { ggAvailable:true,hfAvailable:true,ggReason:null,hfReason:null,ggEpsilon:1,hfEpsilon:1 };
    }

    const hfNumerator=subjectCount*dimension*ggEpsilon-2;
    const hfResidualDf=subjectCount-1-dimension*ggEpsilon;
    const hfDenominator=dimension*hfResidualDf;
    const hfDenominatorTolerance=64*Number.EPSILON*Math.max(1,subjectCount-1,dimension*ggEpsilon);
    if(!(hfResidualDf>hfDenominatorTolerance) || !Number.isFinite(hfNumerator) || !Number.isFinite(hfDenominator)){
      return {
        ggAvailable:true,hfAvailable:false,ggReason:null,hfReason:'huynh-feldt-denominator-not-positive',
        ggEpsilon,hfEpsilon:NaN
      };
    }
    const hfRaw=hfNumerator/hfDenominator;
    const hfTolerance=64*Number.EPSILON*Math.max(1,Math.abs(hfRaw),Math.abs(ggEpsilon));
    if(!Number.isFinite(hfRaw) || hfRaw<lowerBound-hfTolerance || hfRaw<ggEpsilon-hfTolerance){
      return {
        ggAvailable:true,hfAvailable:false,ggReason:null,hfReason:'huynh-feldt-epsilon-out-of-range',
        ggEpsilon,hfEpsilon:NaN
      };
    }
    const hfEpsilon=Math.min(1,Math.max(ggEpsilon,lowerBound,hfRaw));
    return { ggAvailable:true,hfAvailable:true,ggReason:null,hfReason:null,ggEpsilon,hfEpsilon };
  }

  function computeRepeatedMeasuresSphericity(conditionRows){
    const rows=Array.isArray(conditionRows)?conditionRows:[];
    const levels=rows.length;
    const subjectCount=Array.isArray(rows[0])?rows[0].length:0;
    if(levels<2 || subjectCount<2 || rows.some(row=>
      !Array.isArray(row) || row.length!==subjectCount || row.some(value=>!Number.isFinite(value)))){
      return unavailableSphericity('invalid-repeated-measures-data');
    }
    const basis=buildOrthonormalHelmert(levels);
    const scores=Array.from({ length:subjectCount },()=>new Array(levels-1).fill(0));
    for(let subject=0;subject<subjectCount;subject++){
      const subjectValues=rows.map(row=>row[subject]);
      const subjectMean=stableFiniteMean(subjectValues);
      if(subjectMean===null) return unavailableSphericity('non-finite-repeated-measures-mean');
      let centeredScale=0;
      for(let level=0;level<levels;level++){
        const centered=rows[level][subject]-subjectMean;
        if(!Number.isFinite(centered)) return unavailableSphericity('non-finite-repeated-measures-contrast');
        centeredScale=Math.max(centeredScale,Math.abs(centered));
      }
      for(let contrast=0;contrast<levels-1;contrast++){
        let scaledScore=0;
        let compensation=0;
        for(let level=0;level<levels;level++){
          const centered=rows[level][subject]-subjectMean;
          const normalized=centeredScale>0?centered/centeredScale:0;
          const term=normalized*basis[level][contrast];
          const adjusted=term-compensation;
          const next=scaledScore+adjusted;
          compensation=(next-scaledScore)-adjusted;
          scaledScore=next;
        }
        scores[subject][contrast]=centeredScale*scaledScore;
        if(!Number.isFinite(scores[subject][contrast])) return unavailableSphericity('non-finite-repeated-measures-contrast');
      }
    }
    return computeContrastSpaceSphericity(scores);
  }

  function computeRepeatedMeasuresAnova(groups){
    const cleaned=alignCompleteRows(groups).groups;
    const k=cleaned.length;
    if(k<3){
      return { ok:false, message:'Repeated-measures ANOVA requires at least three groups.' };
    }
    const n=cleaned[0]?.length || 0;
    if(n<2){
      return { ok:false, message:'Repeated-measures ANOVA needs at least two paired rows.' };
    }
    const grandN=n*k;
    const origin=cleaned[0][0];
    let normalizationScale=0;
    let finiteDifferences=true;
    for(let j=0; j<k; j++){
      for(let i=0; i<n; i++){
        const difference=cleaned[j][i]-origin;
        if(!Number.isFinite(difference)){
          finiteDifferences=false;
          break;
        }
        normalizationScale=Math.max(normalizationScale,Math.abs(difference));
      }
      if(!finiteDifferences) break;
    }
    if(!finiteDifferences){
      normalizationScale=0;
      for(let j=0; j<k; j++){
        for(let i=0; i<n; i++) normalizationScale=Math.max(normalizationScale,Math.abs(cleaned[j][i]));
      }
    }
    const normalizedGroups=cleaned.map(group=>group.map(value=>{
      if(normalizationScale===0) return 0;
      return finiteDifferences
        ? (value-origin)/normalizationScale
        : value/normalizationScale-origin/normalizationScale;
    }));
    const flatValues=normalizedGroups.flat();
    const grandMean=stableFiniteMean(flatValues);
    const conditionMeans=normalizedGroups.map(group=>stableFiniteMean(group));
    const subjectMeans=Array.from({length:n},(_,subject)=>stableFiniteMean(normalizedGroups.map(group=>group[subject])));
    if(grandMean===null || conditionMeans.some(mean=>mean===null) || subjectMeans.some(mean=>mean===null)){
      return {ok:false,message:'Repeated-measures means could not be evaluated safely.'};
    }
    let ssConditionScaled=0;
    let conditionCompensation=0;
    for(let j=0; j<k; j++){
      const effect=conditionMeans[j]-grandMean;
      const term=n*effect*effect;
      const adjusted=term-conditionCompensation;
      const next=ssConditionScaled+adjusted;
      conditionCompensation=(next-ssConditionScaled)-adjusted;
      ssConditionScaled=next;
    }
    let ssErrorScaled=0;
    let errorCompensation=0;
    for(let j=0; j<k; j++){
      for(let i=0; i<n; i++){
        const residual=normalizedGroups[j][i]-subjectMeans[i]-conditionMeans[j]+grandMean;
        const term=residual*residual;
        const adjusted=term-errorCompensation;
        const next=ssErrorScaled+adjusted;
        errorCompensation=(next-ssErrorScaled)-adjusted;
        ssErrorScaled=next;
      }
    }
    const zeroErrorTolerance=4096*Number.EPSILON*Number.EPSILON*grandN;
    if(ssErrorScaled<=zeroErrorTolerance){
      ssErrorScaled=0;
    }
    const restoreSumOfSquares=scaledValue=>{
      if(normalizationScale===0 || scaledValue===0) return 0;
      const restored=(scaledValue*normalizationScale)*normalizationScale;
      return Number.isFinite(restored) && restored>0?restored:null;
    };
    const ssCondition=restoreSumOfSquares(ssConditionScaled);
    const ssError=restoreSumOfSquares(ssErrorScaled);
    const df1=k-1;
    const df2=(k-1)*(n-1);
    if(df1<=0 || df2<=0){
      return { ok:false, message:'Repeated-measures ANOVA degrees of freedom are invalid.' };
    }
    const msConditionScaled=ssConditionScaled/df1;
    const msErrorScaled=ssErrorScaled/df2;
    if(msErrorScaled===0){
      const message='Repeated-measures inference is unavailable because within-subject error variance is zero.';
      return {
        ok:true,
        available:false,
        message,
        F:null,
        p:null,
        df1,
        df2,
        ggEpsilon:null,
        hfEpsilon:null,
        ggP:null,
        hfP:null,
        ssCondition,
        ssError,
        partialEtaSquared:computePartialEtaSquared(ssConditionScaled,ssErrorScaled),
        footnote:[message]
      };
    }
    const F=msConditionScaled/msErrorScaled;
    const p=fUpperTailPValue(F, df1, df2);
    const { ggEpsilon, hfEpsilon } = computeRepeatedMeasuresSphericity(cleaned);
    const ggP=Number.isFinite(ggEpsilon) && ggEpsilon>0
      ? fUpperTailPValue(F,ggEpsilon*df1,ggEpsilon*df2)
      : NaN;
    const hfP=Number.isFinite(hfEpsilon) && hfEpsilon>0
      ? fUpperTailPValue(F,hfEpsilon*df1,hfEpsilon*df2)
      : NaN;
    const correctionFootnoteParts=['Repeated-measures ANOVA assumes sphericity.'];
    if(Number.isFinite(ggEpsilon)){
      correctionFootnoteParts.push(` Greenhouse–Geisser ε = ${ggEpsilon.toFixed(3)}`);
      if(Number.isFinite(ggP)){
        correctionFootnoteParts.push(', p(GG) = ', { type:'pValue', value:ggP, fallback:String(formatP(ggP)) });
      }
      correctionFootnoteParts.push('.');
    }
    if(Number.isFinite(hfEpsilon)){
      correctionFootnoteParts.push(` Huynh–Feldt ε = ${hfEpsilon.toFixed(3)}`);
      if(Number.isFinite(hfP)){
        correctionFootnoteParts.push(', p(HF) = ', { type:'pValue', value:hfP, fallback:String(formatP(hfP)) });
      }
      correctionFootnoteParts.push('.');
    }
    return {
      ok:true,
      F,
      p,
      df1,
      df2,
      ggEpsilon,
      hfEpsilon,
      ggP,
      hfP,
      ssCondition,
      ssError,
      partialEtaSquared:computePartialEtaSquared(ssConditionScaled,ssErrorScaled),
      footnote:correctionFootnoteParts
    };
  }

  // The permutation space is (k!)^n, but many permutations have the same
  // column-rank sums. Collapse equivalent states rather than enumerating the
  // original permutations. Count with BigInt to preserve rare exact tails.
  // Bounds apply to projected state transitions, not to the raw permutation
  // count; exceeding them leaves the existing Monte Carlo/asymptotic paths.
  const MAX_FRIEDMAN_DP_STATES=100000;
  const MAX_FRIEDMAN_DP_TRANSITIONS=3000000;

  function exactFriedmanRankSumTail(rowRanks,observedQ,tieCorrection){
    const n=rowRanks.length;
    const k=rowRanks[0]?.length || 0;
    if(!canComputeExactFriedman(n,k) || !rowRanks.every(row=>row.length===k)) return null;
    const permutationCount=factorialInt(k);
    const permutations=generatePermutations(Array.from({length:k},(_,i)=>i));
    let distribution=new Map([[new Array(k-1).fill(0).join(','),1n]]);
    let work=0;
    for(const row of rowRanks){
      const scaledRanks=row.map(rank=>rank*2);
      if(scaledRanks.some(rank=>!Number.isSafeInteger(rank))) return null;
      const changes=new Map();
      for(const permutation of permutations){
        const key=permutation.slice(0,k-1).map(i=>scaledRanks[i]).join(',');
        changes.set(key,(changes.get(key)||0n)+1n);
      }
      const steps=distribution.size*changes.size;
      if(work+steps>MAX_FRIEDMAN_DP_TRANSITIONS) return null;
      work+=steps;
      const next=new Map();
      for(const [key,count] of distribution){
        const base=key.split(',').map(Number);
        for(const [changeKey,multiplicity] of changes){
          const changesVector=changeKey.split(',').map(Number);
          const sumKey=base.map((value,i)=>value+changesVector[i]).join(',');
          next.set(sumKey,(next.get(sumKey)||0n)+count*multiplicity);
        }
      }
      if(next.size>MAX_FRIEDMAN_DP_STATES) return null;
      distribution=next;
    }
    const total=BigInt(permutationCount)**BigInt(n);
    const rankTotal=n*k*(k+1)/2;
    let extreme=0n;
    for(const [key,count] of distribution){
      const first=key.split(',').map(value=>Number(value)/2);
      const final=rankTotal-first.reduce((sum,value)=>sum+value,0);
      const sums=[...first,final];
      const statistic=((12/(n*k*(k+1)))*sums.reduce((sum,value)=>sum+value*value,0)
        -3*n*(k+1))/(tieCorrection>0?tieCorrection:1);
      if(statistic>=observedQ-1e-10*Math.max(1,Math.abs(observedQ))) extreme+=count;
    }
    return {p:Number(extreme)/Number(total),states:distribution.size};
  }

  function canComputeExactFriedman(subjectCount,groupCount){
    const n=subjectCount,k=groupCount;
    if(!Number.isInteger(n) || !Number.isInteger(k) || n<2 || k<3 || k>6) return false;
    const permutationCount=factorialInt(k);
    const stateBound=Math.pow(n*(k-1)+1,k-1);
    return Number.isSafeInteger(permutationCount) && Number.isFinite(stateBound)
      && stateBound<=MAX_FRIEDMAN_DP_STATES
      && stateBound*n*permutationCount<=MAX_FRIEDMAN_DP_TRANSITIONS;
  }

  function computeFriedmanTest(groups,options={}){
    const cleaned=alignCompleteRows(groups).groups;
    const k=cleaned.length;
    if(k<3){
      return { ok:false, message:'Friedman test requires at least three groups.' };
    }
    const n=cleaned[0]?.length || 0;
    if(n<2){
      return { ok:false, message:'Friedman test needs at least two paired rows.' };
    }
    const rowRanks=[];
    const rankSums=new Array(k).fill(0);
    let tieTermSum=0;
    for(let row=0; row<n; row++){
      const rowValues=cleaned.map(group=>group[row]);
      const rankInfo=rankValuesWithTieInfo(rowValues);
      rowRanks.push(rankInfo.ranks.slice());
      tieTermSum+=rankInfo.tieTerm;
      for(let col=0; col<k; col++){
        rankSums[col]+=rankInfo.ranks[col];
      }
    }
    let Q=(12/(n*k*(k+1)))*rankSums.reduce((sum,val)=>sum+val*val,0)-3*n*(k+1);
    let tieCorrection=1;
    if(tieTermSum>0){
      const denom=n*k*(k*k-1);
      if(denom>0){
        tieCorrection=1-(tieTermSum/denom);
      }
      if(tieCorrection>0){
        Q/=tieCorrection;
      }
    }
    const df=k-1;
    const requestedResamplingMode=resolveStatsResamplingMode(options);
    const iterations=resolveStatsMonteCarloIterations(options);
    const seed=resolveStatsSeed(options);
    const exact=(requestedResamplingMode==='exact' || requestedResamplingMode==='auto')
      ? exactFriedmanRankSumTail(rowRanks,Q,tieCorrection) : null;
    if(exact){
      return {
        ok:true,Q,p:exact.p,df,tieCorrection,n,k,
        kendallsW:computeKendallsW(Q,n,k),
        calibrationMethod:'exact',
        footnote:'Friedman exact permutation distribution from bounded rank-sum dynamic programming (within-row ties retained).'
      };
    }
    const resamplingMode=requestedResamplingMode==='exact' || requestedResamplingMode==='monte-carlo'
      || (requestedResamplingMode==='auto' && n<=12) ? 'monte-carlo' : 'asymptotic';
    if(resamplingMode==='monte-carlo'){
      const nextRand=createSeededRandom(seed + n*211 + k*19);
      const simulations=[];
      for(let iter=0; iter<iterations; iter++){
        const simSums=new Array(k).fill(0);
        for(let row=0; row<n; row++){
          const perm=shuffleInPlace(rowRanks[row].slice(),nextRand);
          for(let col=0; col<k; col++){
            simSums[col]+=perm[col];
          }
        }
        const simQ=((12/(n*k*(k+1)))*simSums.reduce((sum,val)=>sum+val*val,0)-3*n*(k+1))/(tieCorrection>0?tieCorrection:1);
        simulations.push(simQ);
      }
      const p=computeEmpiricalPValue(Q,simulations,'greater',{ mode:'signed' });
      return {
        ok:true,
        Q,
        p,
        df,
        tieCorrection,
        n,
        k,
        kendallsW:computeKendallsW(Q,n,k),
        iterations,
        seed,
        calibrationMethod:'monte-carlo',
        footnote:(requestedResamplingMode==='exact'?'Requested exact calibration exceeded the bounded rank-sum state/work limits; Monte Carlo was used. ':'')+(tieTermSum>0
          ? `Friedman Monte Carlo calibration (${iterations} iterations; ties retained by rank permutation).`
          : `Friedman Monte Carlo calibration (${iterations} iterations).`)
      };
    }
    const p=chiSquareUpperTailPValue(Q, df);
    return {
      ok:true,
      Q,
      p,
      df,
      tieCorrection,
      n,
      k,
      kendallsW:computeKendallsW(Q,n,k),
      calibrationMethod:'asymptotic',
      footnote:tieTermSum>0
        ? `Friedman tie correction applied (factor ${tieCorrection.toFixed(4)}).`
        : 'Friedman test on paired ranks.'
    };
  }

  // Brown–Forsythe (1974) one-way mean test for heteroscedastic samples.
  // Unlike the median-centred Brown–Forsythe *variance diagnostic*, this is
  // an omnibus test of group means. It is not Welch's weighted-means F test.
  // Scale the observations first: both the statistic and Satterthwaite df
  // are invariant to nonzero affine transformations of the input data.
  function computeBrownForsytheAnova(groups){
    const cleaned=(Array.isArray(groups)?groups:[]).map(normalizeFiniteSample);
    const k=cleaned.length;
    const counts=cleaned.map(group=>group.length);
    if(k<2 || counts.some(n=>n<2)){
      return {ok:false,message:'Brown–Forsythe ANOVA requires at least two groups with two observations each.'};
    }
    const origin=cleaned[0][0];
    let scale=0;
    for(const group of cleaned){
      for(const value of group){
        const delta=value-origin;
        if(!Number.isFinite(delta)) return {ok:false,message:'Brown–Forsythe input range is not finite.'};
        scale=Math.max(scale,Math.abs(delta));
      }
    }
    if(scale===0) return {ok:false,message:'Brown–Forsythe cannot estimate variance from identical observations.'};
    const normalized=cleaned.map(group=>group.map(value=>(value-origin)/scale));
    const means=normalized.map(stableFiniteMean);
    const variances=normalized.map((group,index)=>{
      const mean=means[index];
      return group.reduce((sum,value)=>sum+(value-mean)*(value-mean),0)/(counts[index]-1);
    });
    const totalN=counts.reduce((sum,n)=>sum+n,0);
    const grandMean=means.reduce((sum,mean,index)=>sum+counts[index]*mean,0)/totalN;
    const ssBetween=means.reduce((sum,mean,index)=>sum+counts[index]*(mean-grandMean)**2,0);
    const components=variances.map((variance,index)=>(1-counts[index]/totalN)*variance);
    const denominator=components.reduce((sum,value)=>sum+value,0);
    const df2Den=components.reduce((sum,value,index)=>sum+(value*value)/(counts[index]-1),0);
    if(!(denominator>0) || !(df2Den>0)){
      return {ok:false,message:'Brown–Forsythe requires estimable within-group variance.'};
    }
    const F=ssBetween/denominator;
    const df1=k-1;
    const df2=denominator*denominator/df2Den;
    const p=fUpperTailPValue(F,df1,df2);
    return {ok:Number.isFinite(F) && Number.isFinite(df2) && isValidProbability(p),
      F,df1,df2,p,counts,means:cleaned.map(stableFiniteMean),
      footnote:'Brown–Forsythe heteroscedastic means test (Satterthwaite denominator degrees of freedom); distinct from Welch ANOVA and the median-centred variance diagnostic.'};
  }

    function computeWelchAnova(groups){
    const moments=(Array.isArray(groups)?groups:[]).map(numericSampleMoments);
    const counts=moments.map(group=>group.n);
    const k=moments.length;
    if(k<2){
      return { ok:false, message:'Welch ANOVA requires at least two groups.' };
    }
    if(moments.some(group=>!validSampleMoments(group,2))){
      return { ok:false, message:'Welch ANOVA needs at least two observations per group.' };
    }
    const means=moments.map(group=>group.mean);
    const variances=moments.map(group=>group.M2/(group.n-1));
    const weights=variances.map((variance,idx)=>counts[idx]/variance);
    const weightSum=weights.reduce((sum,val)=>sum+val,0);
    if(!Number.isFinite(weightSum) || weightSum<=0){
      return { ok:false, message:'Unable to normalize Welch weights (degenerate variances).' };
    }
    const meanWeighted=weights.reduce((sum,val,idx)=>sum+val*means[idx],0)/weightSum;
    let between=0;
    let sumTerm=0;
    for(let idx=0;idx<k;idx++){
      const meanDiff=means[idx]-meanWeighted;
      between+=weights[idx]*meanDiff*meanDiff;
      const weightFrac=weights[idx]/weightSum;
      sumTerm+=Math.pow(1-weightFrac,2)/Math.max(counts[idx]-1,1);
    }
    const df1=k-1;
    const numerator=between/Math.max(df1,1);
    const correctionDenom=Math.pow(k,2)-1;
    const correction=correctionDenom!==0?1+(2*(k-2)/correctionDenom)*sumTerm:1;
    const F=correction>0?numerator/correction:NaN;
    const df2Den=3*sumTerm;
    const df2=df2Den>0?(Math.pow(k,2)-1)/df2Den:Number.POSITIVE_INFINITY;
    const p=Number.isFinite(F)?fUpperTailPValue(F, df1, df2):1;
    logDebug('Debug: box welchAnova',{ k, df1, df2, F, p, weightSum, sumTerm });
    const totalN=counts.reduce((sum,val)=>sum+val,0);
    const grandMean=means.reduce((sum,val,idx)=>sum+(val*counts[idx]),0)/Math.max(totalN,1);
    let ssBetween=0;
    let ssWithin=0;
    moments.forEach((group,idx)=>{
      ssBetween+=counts[idx]*Math.pow(means[idx]-grandMean,2);
      ssWithin+=group.M2;
    });
    const ssTotal=ssBetween+ssWithin;
    const msWithin=(totalN-k)>0 ? ssWithin/(totalN-k) : NaN;
    return {
      ok:Number.isFinite(F) && Number.isFinite(df2) && df2>0 && isValidProbability(p),
      F,
      p,
      df1,
      df2,
      means,
      counts,
      variances,
      ssBetween,
      ssWithin,
      ssTotal,
      etaSquared:computeEtaSquared(ssBetween,ssTotal),
      omegaSquared:computeOmegaSquared(ssBetween,df1,msWithin,ssTotal),
      footnote:`Welch ANOVA (df₁ = ${df1}, df₂ ≈ ${Number.isFinite(df2)?df2.toFixed(2):'∞'})`
    };
  }

  // The distribution is evaluated from its normal-range/chi-square mixture,
  // as documented by SciPy and Algorithm AS 190. The survival integral below
  // is derived from the conditional minimum density; it does not copy either
  // implementation. SciPy is BSD-licensed; R's ptukey implementation is GPL.
  // Neither source implementation is copied or used as a runtime dependency.
  function createGaussLegendreRule(order){
    const nodes=new Array(order);
    const weights=new Array(order);
    const halfCount=Math.ceil(order/2);
    for(let index=0;index<halfCount;index+=1){
      let root=Math.cos(Math.PI*(index+0.75)/(order+0.5));
      let derivative=0;
      for(let iteration=0;iteration<20;iteration+=1){
        let previous=1;
        let current=root;
        for(let degree=2;degree<=order;degree+=1){
          const next=((2*degree-1)*root*current-(degree-1)*previous)/degree;
          previous=current;
          current=next;
        }
        derivative=order*(root*current-previous)/(root*root-1);
        const delta=current/derivative;
        root-=delta;
        if(Math.abs(delta)<1e-15) break;
      }
      let previous=1;
      let current=root;
      for(let degree=2;degree<=order;degree+=1){
        const next=((2*degree-1)*root*current-(degree-1)*previous)/degree;
        previous=current;
        current=next;
      }
      derivative=order*(root*current-previous)/(root*root-1);
      const weight=2/((1-root*root)*derivative*derivative);
      nodes[index]=-root;
      nodes[order-1-index]=root;
      weights[index]=weight;
      weights[order-1-index]=weight;
    }
    return { nodes, weights };
  }

  const STUDENTIZED_RANGE_OUTER_RULE=createGaussLegendreRule(12);
  const STUDENTIZED_RANGE_NORMAL_RULE=createGaussLegendreRule(44);
  const STUDENTIZED_RANGE_HIGH_GROUP_NORMAL_RULE=createGaussLegendreRule(56);
  const STUDENTIZED_RANGE_TAIL_LOG_BOUND=760;
  const STUDENTIZED_RANGE_LOW_H_BOUND=1e-12;
  const STUDENTIZED_RANGE_HIGH_H=64;
  const STUDENTIZED_RANGE_MAX_LOG=Math.log(Number.MAX_VALUE);

  function normalSurvival(value,normalCdf=global.jStat?.normal?.cdf){
    const x=Number(value);
    if(Number.isNaN(x)) return NaN;
    if(x===Number.POSITIVE_INFINITY) return 0;
    if(x===Number.NEGATIVE_INFINITY) return 1;
    if(x<0) return 1-normalSurvival(-x,normalCdf);
    if(x<3){
      return typeof normalCdf==='function' ? normalCdf(-x,0,1) : NaN;
    }
    // Laplace's continued fraction for the Mills ratio avoids cancellation in
    // 1 - Phi(x) while retaining a fixed, small operation count.
    let fraction=0;
    for(let numerator=12;numerator>=1;numerator-=1){
      fraction=numerator/(x+fraction);
    }
    return (Math.exp(-0.5*x*x)/Math.sqrt(2*Math.PI))/(x+fraction);
  }

  function normalIntervalProbability(lower,upper,lowerTail,upperTail){
    if(!(upper>lower)) return 0;
    let probability;
    if(lower>=0){
      probability=lowerTail-upperTail;
    }else if(upper<=0){
      probability=lowerTail-upperTail;
      if(probability<1e-8){
        probability=normalSurvival(-upper)-normalSurvival(-lower);
      }
    }else{
      probability=lowerTail-upperTail;
      if(probability<1e-8){
        probability=1-normalSurvival(-lower)-upperTail;
      }
    }
    return Number.isFinite(probability) ? Math.max(0,Math.min(1,probability)) : NaN;
  }

  function normalRangeProbability(q,groups,survival,withDensity=false){
    if(q<=0){
      return withDensity ? { probability:survival?1:0,density:0 } : (survival ? 1 : 0);
    }
    if(q===Number.POSITIVE_INFINITY){
      return withDensity ? { probability:survival?0:1,density:0 } : (survival ? 0 : 1);
    }
    const midpointHalfRange=7;
    const exponent=groups-1;
    const rule=groups>=20
      ? STUDENTIZED_RANGE_HIGH_GROUP_NORMAL_RULE
      : STUDENTIZED_RANGE_NORMAL_RULE;
    let sum=0;
    let densitySum=0;
    for(let index=0;index<rule.nodes.length;index+=1){
      const coordinate=midpointHalfRange*rule.nodes[index];
      // The range CDF is integrated over the minimum observation itself.
      // Its density stays near the lower normal tail as q grows, so shifting
      // the integration interval to the range midpoint loses almost all CDF
      // mass for large q. The survival integral instead uses the midpoint,
      // where extreme ranges of width q are centered.
      const lower=survival ? coordinate-(q/2) : coordinate;
      const upper=survival ? coordinate+(q/2) : coordinate+q;
      const upperTailAtLower=normalSurvival(lower);
      const upperTailAtUpper=normalSurvival(upper);
      const span=normalIntervalProbability(lower,upper,upperTailAtLower,upperTailAtUpper);
      if(!(Number.isFinite(upperTailAtLower) && Number.isFinite(upperTailAtUpper) && Number.isFinite(span))){
        return NaN;
      }
      let probabilityTerm;
      if(survival){
        const ratio=Math.max(0,Math.min(1,span/upperTailAtLower));
        const logSpanRatio=ratio<0.5
          ? Math.log(ratio)
          : Math.log1p(-Math.max(0,Math.min(1,upperTailAtUpper/upperTailAtLower)));
        const minimumTailPower=Math.exp(exponent*Math.log(upperTailAtLower));
        probabilityTerm=minimumTailPower*(-Math.expm1(exponent*logSpanRatio));
      }else{
        probabilityTerm=Math.pow(span,exponent);
      }
      const density=Math.exp(-0.5*lower*lower)/Math.sqrt(2*Math.PI);
      sum+=rule.weights[index]*density*probabilityTerm;
      if(withDensity){
        const intervalDensity=span>0
          ? Math.exp(Math.log(groups*(groups-1)/(2*Math.PI))
            -0.5*((lower*lower)+(upper*upper))
            +((groups-2)*Math.log(span)))
          : 0;
        densitySum+=rule.weights[index]*intervalDensity;
      }
    }
    const value=groups*midpointHalfRange*sum;
    if(!Number.isFinite(value)) return NaN;
    const probability=Math.max(0,Math.min(1,value));
    if(!withDensity) return probability;
    const rangeDensity=midpointHalfRange*densitySum;
    return Number.isFinite(rangeDensity) ? { probability,density:Math.max(0,rangeDensity) } : NaN;
  }

  function logAddPositive(left,right){
    if(left===Number.NEGATIVE_INFINITY) return right;
    if(right===Number.NEGATIVE_INFINITY) return left;
    const high=Math.max(left,right);
    return high+Math.log1p(Math.exp(Math.min(left,right)-high));
  }

  function regularizedGammaLowerFromLogX(shape,logX){
    if(!(Number.isFinite(shape) && shape>0) || Number.isNaN(logX)) return NaN;
    if(logX===Number.NEGATIVE_INFINITY) return 0;
    if(logX===Number.POSITIVE_INFINITY) return 1;
    const logThreshold=Math.log(shape+1);
    if(logX>=logThreshold){
      if(logX>STUDENTIZED_RANGE_MAX_LOG) return 1;
      const stats=ensureStats();
      const upper=stats?.regularizedGammaQ?.(shape,Math.exp(logX));
      return Number.isFinite(upper) ? Math.max(0,Math.min(1,1-upper)) : NaN;
    }
    const x=logX<Math.log(Number.MIN_VALUE) ? 0 : Math.exp(logX);
    let logTerm=0;
    let logSum=0;
    for(let index=1;index<=10000;index+=1){
      logTerm+=logX-Math.log(shape+index);
      logSum=logAddPositive(logSum,logTerm);
      if(logTerm-logSum<Math.log(2e-16)) break;
      if(x===0) break;
    }
    const logProbability=shape*logX-x-logGammaLanczos(shape+1)+logSum;
    if(logProbability>=0) return 1;
    if(logProbability<Math.log(Number.MIN_VALUE)) return 0;
    return Math.exp(logProbability);
  }

  function regularizedGammaUpperFromLogX(shape,logX){
    if(!(Number.isFinite(shape) && shape>0) || Number.isNaN(logX)) return NaN;
    if(logX===Number.NEGATIVE_INFINITY) return 1;
    if(logX>STUDENTIZED_RANGE_MAX_LOG) return 0;
    const stats=ensureStats();
    const upper=stats?.regularizedGammaQ?.(shape,Math.exp(logX));
    return Number.isFinite(upper) ? Math.max(0,Math.min(1,upper)) : NaN;
  }

  function studentizedRangeScaleLogBounds(df,tailLogBound=STUDENTIZED_RANGE_TAIL_LOG_BOUND){
    const shape=df/2;
    const target=tailLogBound/shape;
    if(!Number.isFinite(target)){
      return { lower:Number.NEGATIVE_INFINITY, upper:Number.POSITIVE_INFINITY };
    }
    const deviance=logScale=>Math.expm1(2*logScale)-2*logScale;
    let lowerLow=-Math.max(2,target+2);
    let lowerHigh=0;
    for(let iteration=0;iteration<64;iteration+=1){
      const midpoint=(lowerLow+lowerHigh)/2;
      if(deviance(midpoint)>target) lowerLow=midpoint;
      else lowerHigh=midpoint;
    }
    let upperLow=0;
    let upperHigh=1;
    while(deviance(upperHigh)<target && upperHigh<1024){
      upperHigh*=2;
    }
    if(upperHigh>=1024 && deviance(upperHigh)<target){
      return { lower:(lowerLow+lowerHigh)/2, upper:Number.POSITIVE_INFINITY };
    }
    for(let iteration=0;iteration<64;iteration+=1){
      const midpoint=(upperLow+upperHigh)/2;
      if(deviance(midpoint)<target) upperLow=midpoint;
      else upperHigh=midpoint;
    }
    return { lower:(lowerLow+lowerHigh)/2, upper:(upperLow+upperHigh)/2 };
  }

  function integrateGaussLegendre(fn,lower,upper,rule){
    if(!(upper>lower)) return 0;
    const midpoint=(lower+upper)/2;
    const halfRange=(upper-lower)/2;
    let sum=0;
    for(let index=0;index<rule.nodes.length;index+=1){
      const value=fn(midpoint+(halfRange*rule.nodes[index]));
      if(!Number.isFinite(value)) return NaN;
      sum+=rule.weights[index]*value;
    }
    return halfRange*sum;
  }

  function integrateGaussLegendrePair(fn,lower,upper,rule){
    if(!(upper>lower)) return { probability:0,density:0 };
    const midpoint=(lower+upper)/2;
    const halfRange=(upper-lower)/2;
    let probabilitySum=0;
    let densitySum=0;
    for(let index=0;index<rule.nodes.length;index+=1){
      const value=fn(midpoint+(halfRange*rule.nodes[index]));
      if(!value || !(Number.isFinite(value.probability) && Number.isFinite(value.density))) return NaN;
      probabilitySum+=rule.weights[index]*value.probability;
      densitySum+=rule.weights[index]*value.density;
    }
    return {
      probability:halfRange*probabilitySum,
      density:halfRange*densitySum
    };
  }

  function studentizedRangeFiniteProbability(q,groups,df,survival,withDensity=false){
    const shape=df/2;
    if(!(shape>0)) return NaN;
    const lowH=Math.pow(STUDENTIZED_RANGE_LOW_H_BOUND,1/(groups-1))/Math.sqrt(2/Math.PI);
    const lowLogH=Math.log(lowH);
    const highLogH=Math.log(STUDENTIZED_RANGE_HIGH_H);
    const logQ=Math.log(q);
    const bounds=studentizedRangeScaleLogBounds(df);
    const lower=Math.max(lowLogH,logQ+bounds.lower);
    const upper=Math.min(highLogH,logQ+bounds.upper);
    const logShape=Math.log(shape);
    const lowerMass=regularizedGammaLowerFromLogX(shape,logShape+(2*(lowLogH-logQ)));
    const upperMass=survival ? 0 : regularizedGammaUpperFromLogX(shape,logShape+(2*(highLogH-logQ)));
    if(!(Number.isFinite(lowerMass) && Number.isFinite(upperMass))) return NaN;
    if(!(upper>lower)){
      const probability=Math.max(0,Math.min(1,survival?lowerMass:upperMass));
      return withDensity ? { probability,density:0 } : probability;
    }

    const logDensityConstant=Math.log(2)+(shape*logShape)-logGammaLanczos(shape);
    const integrand=logH=>{
      const logScale=logH-logQ;
      const twiceLogScale=2*logScale;
      const scaledSquare=twiceLogScale>STUDENTIZED_RANGE_MAX_LOG
        ? Number.POSITIVE_INFINITY
        : Math.exp(twiceLogScale);
      const logDensity=logDensityConstant+(df*logScale)-(shape*scaledSquare);
      if(!Number.isFinite(logDensity)){
        return logDensity===Number.NEGATIVE_INFINITY
          ? (withDensity ? { probability:0,density:0 } : 0)
          : NaN;
      }
      if(logDensity<Math.log(Number.MIN_VALUE)) return withDensity ? { probability:0,density:0 } : 0;
      const conditional=normalRangeProbability(Math.exp(logH),groups,survival,withDensity);
      if(withDensity){
        if(!conditional || !(Number.isFinite(conditional.probability) && Number.isFinite(conditional.density))){
          return { probability:NaN,density:NaN };
        }
        const weight=Math.exp(logDensity);
        return {
          probability:weight*conditional.probability,
          density:weight*Math.exp(logScale)*conditional.density
        };
      }
      return Number.isFinite(conditional) ? Math.exp(logDensity)*conditional : NaN;
    };

    const breakpoints=[lower,upper];
    const logQInside=logQ>lower && logQ<upper ? logQ : null;
    if(logQInside!==null) breakpoints.push(logQInside);
    [0.1,0.5,1,2,4,8,16,32].forEach(h=>{
      const point=Math.log(h);
      if(point>lower && point<upper) breakpoints.push(point);
    });
    breakpoints.sort((left,right)=>left-right);
    const uniqueBreakpoints=breakpoints.filter((point,index)=>index===0 || point-breakpoints[index-1]>1e-12);
    const maxPanelWidth=Math.min(2.5,6/Math.sqrt(df));
    let integral=0;
    let densityIntegral=0;
    for(let index=0;index<uniqueBreakpoints.length-1;index+=1){
      const panelStart=uniqueBreakpoints[index];
      const panelEnd=uniqueBreakpoints[index+1];
      const panelCount=Math.max(1,Math.ceil((panelEnd-panelStart)/maxPanelWidth));
      for(let panel=0;panel<panelCount;panel+=1){
        const panelLow=panelStart+((panelEnd-panelStart)*panel/panelCount);
        const panelHigh=panelStart+((panelEnd-panelStart)*(panel+1)/panelCount);
        if(withDensity){
          const area=integrateGaussLegendrePair(integrand,panelLow,panelHigh,STUDENTIZED_RANGE_OUTER_RULE);
          if(!area || !(Number.isFinite(area.probability) && Number.isFinite(area.density))) return NaN;
          integral+=area.probability;
          densityIntegral+=area.density;
        }else{
          const area=integrateGaussLegendre(integrand,panelLow,panelHigh,STUDENTIZED_RANGE_OUTER_RULE);
          if(!Number.isFinite(area)) return NaN;
          integral+=area;
        }
      }
    }
    const value=survival ? lowerMass+integral : upperMass+integral;
    if(!Number.isFinite(value)) return NaN;
    const probability=Math.max(0,Math.min(1,value));
    return withDensity ? { probability,density:densityIntegral } : probability;
  }

  function studentizedRangeCDFInfinite(q,r){
    const survival=normalRangeProbability(q,r,true);
    if(!Number.isFinite(survival)) return NaN;
    // Complementation is stable while the CDF is at least 0.01; integrate a
    // smaller lower tail directly to avoid cancellation.
    return survival<=0.99
      ? Math.max(0,Math.min(1,1-survival))
      : normalRangeProbability(q,r,false);
  }
  function logGammaLanczos(value){
    const coefficients=[676.5203681218851,-1259.1392167224028,771.323428777653,-176.61502916214059,12.507343278686905,-0.13857109526572012,9.98436957801957e-6,1.5056327351493116e-7];
    if(value<0.5){
      return Math.log(Math.PI)-Math.log(Math.sin(Math.PI*value))-logGammaLanczos(1-value);
    }
    let z=value-1;
    let x=0.9999999999998099;
    for(let i=0;i<coefficients.length;i++) x+=coefficients[i]/(z+i+1);
    const t=z+coefficients.length-0.5;
    return 0.5*Math.log(2*Math.PI)+(z+0.5)*Math.log(t)-t+Math.log(x);
  }

  function studentizedRangeParametersAreValid(q,r,df){
    return !Number.isNaN(q)
      && Number.isInteger(r) && r>=2
      && (df===Number.POSITIVE_INFINITY || (Number.isFinite(df) && df>0));
  }

  function studentizedRangeCDF(q,r,df){
    const value=Number(q);
    const groups=Number(r);
    const degrees=Number(df);
    if(Number.isNaN(value) || !studentizedRangeParametersAreValid(value,groups,degrees)) return NaN;
    if(value<=0) return 0;
    if(value===Number.POSITIVE_INFINITY) return 1;
    if(groups===2){
      if(degrees===Number.POSITIVE_INFINITY){
        return studentizedRangeCDFInfinite(value,groups);
      }
      const t=value/Math.SQRT2;
      const ratio=t>Math.sqrt(Number.MAX_VALUE) ? 0 : (degrees/(degrees+(t*t)));
      const x=1-ratio;
      const stats=ensureStats();
      return stats?.regularizedBeta?.(x,0.5,degrees/2) ?? NaN;
    }
    if(degrees===Number.POSITIVE_INFINITY || degrees>100000){
      return studentizedRangeCDFInfinite(value,groups);
    }
    const survival=studentizedRangeFiniteProbability(value,groups,degrees,true);
    if(!Number.isFinite(survival)) return NaN;
    // Keep CDF/SF consistent above a 0.01 CDF while computing smaller CDFs
    // directly from their lower-tail integral.
    if(survival<=0.99) return Math.max(0,Math.min(1,1-survival));
    return studentizedRangeFiniteProbability(value,groups,degrees,false);
  }

  function studentizedRangeSF(q,r,df){
    const value=Number(q);
    const groups=Number(r);
    const degrees=Number(df);
    if(Number.isNaN(value) || !studentizedRangeParametersAreValid(value,groups,degrees)) return NaN;
    if(value<=0) return 1;
    if(value===Number.POSITIVE_INFINITY) return 0;
    if(groups===2){
      if(degrees===Number.POSITIVE_INFINITY) return Math.max(0,Math.min(1,2*normalSurvival(value/Math.SQRT2)));
      return studentTTwoSidedPValue(value/Math.SQRT2,degrees);
    }
    const infiniteDegrees=degrees===Number.POSITIVE_INFINITY || degrees>100000;
    const survival=infiniteDegrees
      ? normalRangeProbability(value,groups,true)
      : studentizedRangeFiniteProbability(value,groups,degrees,true);
    if(!Number.isFinite(survival)) return NaN;
    if(groups>=20 && survival>0.99){
      // The high-group quadrature loses precision when the survival value is
      // nearly one. In this region the lower tail is small, so its direct CDF
      // is the stable complement and avoids cancellation in 1 - CDF.
      const lowerTail=infiniteDegrees
        ? normalRangeProbability(value,groups,false)
        : studentizedRangeFiniteProbability(value,groups,degrees,false);
      if(!Number.isFinite(lowerTail)) return NaN;
      return Math.max(0,Math.min(1,1-lowerTail));
    }
    return survival;
  }

  function studentizedRangeSurvivalAndDensity(q,groups,df){
    if(df===Number.POSITIVE_INFINITY || df>100000){
      return normalRangeProbability(q,groups,true,true);
    }
    return studentizedRangeFiniteProbability(q,groups,df,true,true);
  }

  function computeAnovaComponents(groups, suppliedComponents = null){
    const moments = (Array.isArray(groups) ? groups : []).map(numericSampleMoments);
    const counts = moments.map(group => group.n);
    const validCounts = moments.every(group => validSampleMoments(group));
    if(!validCounts){
      return { ok: false, reason: 'Each group needs at least one observation for one-way ANOVA pairwise comparisons.' };
    }
    const k = moments.length;
    const totalN = counts.reduce((sum, val) => sum + val, 0);
    if(totalN <= k){
      return { ok: false, reason: 'One-way ANOVA pairwise comparisons require positive residual degrees of freedom.' };
    }
    const components = suppliedComponents && Number.isFinite(suppliedComponents.ssWithin)
      ? suppliedComponents
      : anova(moments);
    const dfWithin = totalN - k;
    const mse = Number.isFinite(components.msWithin) ? components.msWithin : NaN;
    const means = Array.isArray(components.means) && components.means.length === k
      ? components.means
      : moments.map(group => group.mean);
    const sse = Number.isFinite(components.ssWithin) ? components.ssWithin : NaN;
    return {
      ok: Number.isFinite(mse) && mse > 0 && dfWithin > 0,
      mse,
      dfWithin,
      means,
      counts,
      totalN,
      groupCount: k,
      sse
    };
  }

  function hasValidReferenceIndex(groupCount, referenceIndex){
    if(referenceIndex===null || typeof referenceIndex==='undefined') return true;
    const reference=Number(referenceIndex);
    return Number.isInteger(reference) && reference>=0 && reference<groupCount;
  }

  function forEachComparisonPair(groupCount, referenceIndex, visit){
    if(referenceIndex!==null && typeof referenceIndex!=='undefined'){
      const reference=Number(referenceIndex);
      for(let i=0;i<reference;i+=1) visit(i,reference);
      for(let j=reference+1;j<groupCount;j+=1) visit(reference,j);
      return;
    }
    for(let i=0;i<groupCount;i+=1){
      for(let j=i+1;j<groupCount;j+=1){
        visit(i,j);
      }
    }
  }

  function computeTukeyComparisons(groups,labels,options={}){
    const base=computeAnovaComponents(groups, options?.anovaComponents);
    if(!base.ok){
      logDebug('Debug: box computeTukeyComparisons unavailable',base);
      return { ok:false, message:base.reason || 'Unable to compute Tukey HSD; residual variance must be positive.' };
    }
    if(!hasValidReferenceIndex(base.groupCount,options?.referenceIndex)){
      return { ok:false, message:'Tukey HSD reference group index is invalid.' };
    }
    const pairs=[];
    const ciLevel=sanitizeStatsCiLevel(options?.ciLevel,0.95);
    const qCritical=resolveStudentizedRangeCritical(1-ciLevel,base.groupCount,base.dfWithin);
    if(!Number.isFinite(qCritical)){
      return { ok:false, message:'Tukey HSD confidence limits could not be computed from the studentized-range distribution.' };
    }
    let failure=null;
    forEachComparisonPair(base.groupCount,options?.referenceIndex,(i,j)=>{
        if(failure) return;
        const ni=base.counts[i];
        const nj=base.counts[j];
        const se=Math.sqrt(base.mse*0.5*(1/ni+1/nj));
        if(!Number.isFinite(se) || se<=0){
          logDebug('Debug: box computeTukeyComparisons skip pair',{ i,j,se });
          return;
        }
        const diff=base.means[i]-base.means[j];
        const q=Math.abs(diff)/se;
        const pAdj=studentizedRangeSF(q,base.groupCount,base.dfWithin);
        if(!Number.isFinite(pAdj)){
          failure={ ok:false, message:'Tukey HSD adjusted p-values could not be computed from the studentized-range distribution.' };
          return;
        }
        const ciHalf=Number.isFinite(qCritical)?qCritical*se:NaN;
        pairs.push({
          i,
          j,
          diff,
          se,
          q,
          pAdj,
          df:base.dfWithin,
          mse:base.mse,
          ni,
          nj,
          ciLow:Number.isFinite(ciHalf)?diff-ciHalf:NaN,
          ciHigh:Number.isFinite(ciHalf)?diff+ciHalf:NaN,
          labelA:labels?.[i],
          labelB:labels?.[j]
        });
    });
    if(failure) return failure;
    logDebug('Debug: box computeTukeyComparisons summary',{ pairCount:pairs.length, df:base.dfWithin, mse:base.mse });
    return {
      ok:pairs.length>0,
      pairs,
      df:base.dfWithin,
      mse:base.mse,
      footnote:`Tukey HSD adjusted via studentized range (df = ${base.dfWithin})`,
      counts:base.counts,
      means:base.means
    };
  }

  function pooledIntervalPolicy(df,ciLevel,correction,familySize){
    const familyAlpha=1-ciLevel;
    const marginalAlpha=correction==='bonferroni' ? familyAlpha/familySize
      : correction==='sidak' ? -Math.expm1(Math.log1p(-familyAlpha)/familySize)
        : familyAlpha;
    const marginalLevel=1-marginalAlpha;
    const ciType=correction==='bonferroni' ? 'bonferroni-adjusted-marginal'
      : correction==='sidak' ? 'sidak-adjusted-marginal' : 'nominal';
    const critical=resolveDirectionalTCritical(df,marginalLevel,'two-sided');
    return {critical,ciType,ciLevel};
  }

  function pooledMeanContrast(a,b,mse,df){
    const se=Math.sqrt(mse*(1/a.n+1/b.n));
    const diff=a.mean-b.mean;
    const t=diff/se;
    const p=studentTTwoSidedPValue(t,df);
    if(!(se>0)||![se,diff,t].every(Number.isFinite)||!isValidProbability(p))return null;
    return {diff,se,t,p,df,mse,ni:a.n,nj:b.n};
  }

  function pooledContrastInterval(diff,se,interval){
    const half=interval.critical*se;
    const ciLow=diff-half,ciHigh=diff+half;
    return Number.isFinite(ciLow)&&Number.isFinite(ciHigh)
      ? {ciLow,ciHigh,ciType:interval.ciType,ciLevel:interval.ciLevel} : null;
  }

  function computeAnovaPooledComparisons(groups,labels,options={}){
    const base=computeAnovaComponents(groups, options?.anovaComponents);
    if(!base.ok){
      return {
        ok:false,
        message:base.reason || 'ANOVA-pooled t-tests require positive residual variance and residual degrees of freedom.'
      };
    }
    const ciLevel=sanitizeStatsCiLevel(options?.ciLevel,0.95);
    const correction=String(options?.correction || 'none');
    const familySize=options?.referenceIndex == null
      ? base.groupCount*(base.groupCount-1)/2 : base.groupCount-1;
    // The pooled-ANOVA variance and the multiplicity-adjusted interval belong
    // to the same comparison family. Use the family error rate for Bonferroni
    // and Šidák simultaneous marginal intervals, not a nominal 95% t critical.
    const interval=pooledIntervalPolicy(base.dfWithin,ciLevel,correction,familySize);
    const {ciType,critical}=interval;
    if(!Number.isFinite(critical))return {ok:false,message:'ANOVA-pooled confidence intervals could not be computed from the Student t distribution.'};
    if(!hasValidReferenceIndex(base.groupCount,options?.referenceIndex)){
      return { ok:false, message:'ANOVA-pooled reference group is invalid.' };
    }
    const pairs=[];
    let failure=null;
    forEachComparisonPair(base.groupCount,options?.referenceIndex,(i,j)=>{
        if(failure) return;
        const contrast=pooledMeanContrast({n:base.counts[i],mean:base.means[i]},
          {n:base.counts[j],mean:base.means[j]},base.mse,base.dfWithin);
        const bounds=contrast && pooledContrastInterval(contrast.diff,contrast.se,interval);
        if(!bounds){failure={ok:false,message:'ANOVA-pooled t-tests require finite pairwise inference.'};return;}
        pairs.push({i,j,...contrast,...bounds,labelA:labels?.[i],labelB:labels?.[j]});
    });
    if(failure) return failure;
    return {
      ok:pairs.length>0,
      pairs,
      df:base.dfWithin,
      mse:base.mse,
      counts:base.counts,
      means:base.means,
      ciType,
      ciLevel
    };
  }

  function computeGamesHowellComparisons(groups,labels,options={}){
    const cleaned=(Array.isArray(groups)?groups:[]).map(numericSampleMoments);
    const counts=cleaned.map(group=>group.n);
    const k=cleaned.length;
    if(k<2){
      return { ok:false, message:'Games–Howell requires at least two groups.' };
    }
    if(cleaned.some(group=>!validSampleMoments(group,2))){
      return { ok:false, message:'Games–Howell needs ≥2 observations per group.' };
    }
    if(!hasValidReferenceIndex(k,options?.referenceIndex)){
      return { ok:false, message:'Games–Howell reference group index is invalid.' };
    }
    const means=cleaned.map(group=>group.mean);
    const variances=cleaned.map(group=>group.M2/(group.n-1));
    const ciLevel=sanitizeStatsCiLevel(options?.ciLevel,0.95);
    const pairInputs=[];
    let failure=null;
    forEachComparisonPair(k,options?.referenceIndex,(i,j)=>{
      if(failure) return;
      const ni=counts[i];
      const nj=counts[j];
      const varI=variances[i];
      const varJ=variances[j];
      const se2=varI/ni+varJ/nj;
      if(!(Number.isFinite(se2) && se2>0)){
        failure={ ok:false, message:'Games–Howell comparisons require positive pairwise variance.' };
        return;
      }
      const welchSe=Math.sqrt(se2);
      const rangeSe=Math.sqrt(0.5*se2);
      const diff=means[i]-means[j];
      const q=Math.abs(diff)/rangeSe;
      const denom=(Math.pow(varI/ni,2)/(ni-1))+(Math.pow(varJ/nj,2)/(nj-1));
      const df=denom>0?Math.pow(se2,2)/denom:Number.POSITIVE_INFINITY;
      const p=studentizedRangeSF(q,k,df);
      if(!Number.isFinite(p)){
        failure={ ok:false, message:'Games–Howell p-values could not be computed from the studentized-range distribution.' };
        return;
      }
      pairInputs.push({ i,j,diff,welchSe,rangeSe,q,p,df,ni,nj,varI,varJ });
    });
    if(failure) return failure;

    const criticalValues=resolveStudentizedRangeCriticalValues(
      1-ciLevel,
      k,
      pairInputs.map(pair=>pair.df)
    );
    const criticalByDf=new Map(criticalValues.map(value=>[value.df,value.critical]));
    if(criticalValues.some(value=>!Number.isFinite(value.critical))){
        return { ok:false, message:'Games–Howell confidence limits could not be computed from the studentized-range distribution.' };
    }

    const pairs=pairInputs.map(pair=>{
      const qCritical=criticalByDf.get(pair.df);
      const ciHalf=qCritical*pair.rangeSe;
      return {
        i:pair.i,
        j:pair.j,
        diff:pair.diff,
        se:pair.welchSe,
        rangeSe:pair.rangeSe,
        q:pair.q,
        p:pair.p,
        pAdj:pair.p,
        df:pair.df,
        ni:pair.ni,
        nj:pair.nj,
        varI:pair.varI,
        varJ:pair.varJ,
        ciLow:Number.isFinite(ciHalf)?pair.diff-ciHalf:NaN,
        ciHigh:Number.isFinite(ciHalf)?pair.diff+ciHalf:NaN,
        ciType:'simultaneous',
        ciLevel,
        labelA:labels?.[pair.i],
        labelB:labels?.[pair.j]
      };
    });
    logDebug('Debug: box computeGamesHowell summary',{ pairCount:pairs.length, k, variances:variances.map(v=>Number.isFinite(v)?Number(v.toFixed(4)):v) });
    return {
      ok:pairs.length>0,
      pairs,
      means,
      counts,
      variances,
      footnote:'Games–Howell adjusted via studentized range (Welch df per pair)'
    };
  }

  // Dunn's control/all-pairs comparisons after Friedman use *within-subject*
  // ranks. Independent-sample Dunn (Kruskal–Wallis) is not interchangeable.
  function computeFriedmanDunnComparisons(groups,labels){
    const cleaned=alignCompleteRows(groups).groups;
    const k=cleaned.length,n=cleaned[0]?.length || 0;
    if(k<3 || n<2){
      return {ok:false,message:'Friedman–Dunn requires at least three paired groups and two complete subjects.'};
    }
    const rankSums=new Array(k).fill(0);
    let centeredRankSumSquares=0;
    for(let subject=0;subject<n;subject++){
      const ranks=rankValuesWithTieInfo(cleaned.map(group=>group[subject])).ranks;
      const center=(k+1)/2;
      for(let group=0;group<k;group++){
        rankSums[group]+=ranks[group];
        centeredRankSumSquares+=(ranks[group]-center)**2;
      }
    }
    // Randomly permuting group labels within each subject yields the common
    // null variance of a pair's mean-rank difference. With no ties this is
    // k(k+1)/(6n); tied midranks reduce the variance appropriately.
    const se=Math.sqrt(2*centeredRankSumSquares/(n*n*(k-1)));
    if(!(Number.isFinite(se) && se>0)){
      return {ok:false,message:'Friedman–Dunn rank contrast variance is not estimable.'};
    }
    const meanRanks=rankSums.map(sum=>sum/n);
    const pairs=[];
    for(let i=0;i<k;i++){
      for(let j=i+1;j<k;j++){
        const diff=meanRanks[i]-meanRanks[j];
        const z=Math.abs(diff)/se;
        const p=normalTwoSidedPValue(z);
        if(!Number.isFinite(p)){
          return {ok:false,message:'Friedman–Dunn normal-tail evaluation was unavailable.'};
        }
        pairs.push({i,j,z,diff,p,labelA:labels?.[i],labelB:labels?.[j]});
      }
    }
    return {ok:true,pairs,meanRanks,
      footnote:'Dunn contrasts of paired Friedman mean ranks use the within-subject permutation variance; multiplicity is applied to the selected comparison family.'};
  }

  function computeNemenyiComparisons(groups,labels,options={}){
    const cleaned=alignCompleteRows(groups).groups;
    const k=cleaned.length;
    if(k<3){
      return { ok:false, message:"Nemenyi's test requires at least three paired groups." };
    }
    const n=cleaned[0]?.length || 0;
    if(n<2){
      return { ok:false, message:"Nemenyi's test requires at least two paired rows." };
    }
    const rowRanks=[];
    const rankSums=new Array(k).fill(0);
    let tieRows=0;
    for(let row=0; row<n; row++){
      const rowValues=cleaned.map(group=>group[row]);
      const rankInfo=rankValuesWithTieInfo(rowValues);
      if(rankInfo.tieTerm>0){
        tieRows+=1;
      }
      rowRanks.push(rankInfo.ranks.slice());
      for(let col=0; col<k; col++){
        rankSums[col]+=rankInfo.ranks[col];
      }
    }
    const meanRanks=rankSums.map(sum=>sum/n);
    const se=Math.sqrt((k*(k+1))/(6*n));
    if(!(se>0)){
      return { ok:false, message:"Unable to compute Nemenyi standard error." };
    }
    const pairs=[];
    for(let i=0;i<k;i++){
      for(let j=i+1;j<k;j++){
        const diff=meanRanks[i]-meanRanks[j];
        const q=Math.abs(diff)/se;
        const p=studentizedRangeSF(q*Math.SQRT2,k,Number.POSITIVE_INFINITY);
        if(!Number.isFinite(p)){
          return { ok:false, message:'Nemenyi p-values could not be computed from the studentized-range distribution.' };
        }
        pairs.push({
          i,
          j,
          diff,
          q,
          p,
          meanRankA:meanRanks[i],
          meanRankB:meanRanks[j],
          labelA:labels?.[i],
          labelB:labels?.[j]
        });
      }
    }
    const resamplingMode=resolveStatsResamplingMode(options);
    const iterations=resolveStatsMonteCarloIterations(options);
    const seed=resolveStatsSeed(options);
    const exactEligible=tieRows===0 && Math.pow(factorialInt(k),n)<=200000;
    if(resamplingMode!=='asymptotic' && (exactEligible || resamplingMode==='monte-carlo' || (resamplingMode==='auto' && n<=10))){
      const observedStats=pairs.map(pair=>Math.abs(pair.diff));
      const exceed=new Array(pairs.length).fill(0);
      let total=0;
      if(exactEligible && resamplingMode!=='monte-carlo'){
        const perms=generatePermutations(Array.from({ length:k },(_,idx)=>idx+1));
        function visit(rowIndex,currentSums){
          if(rowIndex>=n){
            total+=1;
            const simMeans=currentSums.map(sum=>sum/n);
            let maxPairwiseStatistic=0;
            pairs.forEach(pair=>{
              maxPairwiseStatistic=Math.max(maxPairwiseStatistic,Math.abs(simMeans[pair.i]-simMeans[pair.j]));
            });
            observedStats.forEach((observedStatistic,pairIdx)=>{
              if(maxPairwiseStatistic>=observedStatistic-1e-12){
                exceed[pairIdx]+=1;
              }
            });
            return;
          }
          perms.forEach(perm=>{
            for(let col=0; col<k; col++){
              currentSums[col]+=perm[col];
            }
            visit(rowIndex+1,currentSums);
            for(let col=0; col<k; col++){
              currentSums[col]-=perm[col];
            }
          });
        }
        visit(0,new Array(k).fill(0));
        pairs.forEach((pair,pairIdx)=>{
          pair.p=Math.max(0,Math.min(1,exceed[pairIdx]/Math.max(total,1)));
          pair.method='exact-permutation';
        });
        return {
          ok:pairs.length>0,
          pairs,
          meanRanks,
          footnote:'Friedman pairwise comparisons calibrated by the exact maximum absolute mean-rank difference across all displayed pairs.'
        };
      }
      const nextRand=createSeededRandom(seed + n*271 + k*31);
      for(let iter=0; iter<iterations; iter++){
        const simSums=new Array(k).fill(0);
        for(let row=0; row<n; row++){
          const perm=shuffleInPlace(rowRanks[row].slice(),nextRand);
          for(let col=0; col<k; col++){
            simSums[col]+=perm[col];
          }
        }
        const simMeans=simSums.map(sum=>sum/n);
        let maxPairwiseStatistic=0;
        pairs.forEach(pair=>{
          maxPairwiseStatistic=Math.max(maxPairwiseStatistic,Math.abs(simMeans[pair.i]-simMeans[pair.j]));
        });
        observedStats.forEach((observedStatistic,pairIdx)=>{
          if(maxPairwiseStatistic>=observedStatistic-1e-12){
            exceed[pairIdx]+=1;
          }
        });
      }
      pairs.forEach((pair,pairIdx)=>{
        pair.p=(exceed[pairIdx]+1)/(iterations+1);
        pair.method='monte-carlo';
      });
      return {
        ok:pairs.length>0,
        pairs,
        meanRanks,
        footnote:tieRows>0
          ? `Friedman pairwise comparisons calibrated by a Monte Carlo maximum-statistic within-row permutation test (${iterations} iterations; ties present).`
          : `Friedman pairwise comparisons calibrated by a Monte Carlo maximum-statistic within-row permutation test (${iterations} iterations).`
      };
    }
    return {
      ok:pairs.length>0,
      pairs,
      meanRanks,
      footnote:tieRows>0
        ? "Nemenyi post-hoc on average ranks after Friedman (studentized range approximation; ties present, so interpret conservatively)."
        : "Nemenyi post-hoc on average ranks after Friedman (studentized range approximation)."
    };
  }

  function computeTamhaneT2Comparisons(groups,labels,options={}){
    const cleaned=(Array.isArray(groups)?groups:[]).map(numericSampleMoments);
    const counts=cleaned.map(group=>group.n);
    const k=cleaned.length;
    if(k<2){
      return { ok:false, message:'Welch + Sidak comparisons require at least two groups.' };
    }
    if(cleaned.some(group=>!validSampleMoments(group,2))){
      return { ok:false, message:'Welch + Sidak comparisons need at least two observations per group.' };
    }
    const means=cleaned.map(group=>group.mean);
    const variances=cleaned.map(group=>group.M2>0 ? group.M2/(group.n-1) : Number.EPSILON);
    const pairCount=Math.max(1,(k*(k-1))/2);
    const sidakAlpha=-Math.expm1(Math.log1p(-resolveStatsAlpha({ alpha:options?.alpha }))/pairCount);
    const pairs=[];
    for(let i=0;i<k;i++){
      for(let j=i+1;j<k;j++){
        const ni=counts[i];
        const nj=counts[j];
        const varI=variances[i];
        const varJ=variances[j];
        const se2=(varI/ni)+(varJ/nj);
        const se=Math.sqrt(se2>0?se2:Number.EPSILON);
        const diff=means[i]-means[j];
        const t=Math.abs(diff)/se;
        const denom=(Math.pow(varI/ni,2)/(ni-1))+(Math.pow(varJ/nj,2)/(nj-1));
        const df=denom>0?Math.pow(se2,2)/denom:Number.POSITIVE_INFINITY;
        const rawP=Number.isFinite(t) ? studentTTwoSidedPValue(t, df) : NaN;
        const pAdj=Number.isFinite(rawP) ? Math.max(0,Math.min(1,-Math.expm1(pairCount*Math.log1p(-rawP)))) : NaN;
        const tCritical=resolveTCritical(df,sidakAlpha);
        const ciHalf=Number.isFinite(tCritical)?tCritical*se:NaN;
        pairs.push({
          i,
          j,
          diff,
          se,
          t,
          p:rawP,
          pAdj,
          df,
          ni,
          nj,
          varI,
          varJ,
          ciLow:Number.isFinite(ciHalf)?diff-ciHalf:NaN,
          ciHigh:Number.isFinite(ciHalf)?diff+ciHalf:NaN,
          labelA:labels?.[i],
          labelB:labels?.[j]
        });
      }
    }
    logDebug('Debug: box computeTamhaneT2 summary',{ pairCount:pairs.length, k, sidakAlpha });
    return {
      ok:pairs.length>0,
      pairs,
      means,
      counts,
      variances,
      footnote:'Pairwise Welch t-tests with Sidak family-wise adjustment.'
    };
  }

  // A shared chi-square scale gives the multivariate-t distribution. Dunnett
  // uses common-control normal loadings; T3 uses independent normal coordinates.
  function studentizedMaximumSF(value,df,loadings){
    const q=Math.abs(value);
    if(!(df>0) || !Array.isArray(loadings) || !loadings.length || loadings.some(a=>!(a>=0 && a<1))) return NaN;
    if(q===Infinity) return 0;
    if(q===0) return 1;
    if(!Number.isFinite(q)) return NaN;
    if(loadings.length===1) return df===Infinity?2*normalSurvival(q):studentTTwoSidedPValue(q,df);
    const normalCdf=global.jStat?.normal?.cdf;
    const survival=x=>normalSurvival(x,normalCdf);
    const components=loadings.map(a=>({a,b:Math.sqrt(1-a*a)}));
    const independent=loadings.every(a=>a===0);
    const conditional=h=>{
      if(independent) return -Math.expm1(loadings.length*Math.log1p(-2*survival(h)));
      const integrand=z=>{
        let logInside=0;
        for(const {a,b} of components){
          const outside=Math.min(1,survival((h-a*z)/b)+survival((h+a*z)/b));
          logInside+=Math.log1p(-outside);
        }
        return Math.exp(-z*z/2)/Math.sqrt(2*Math.PI)*(-Math.expm1(logInside));
      };
      const points=Array.from({length:21},(_,index)=>index-10);
      loadings.forEach(a=>{
        if(a===0) return;
        const width=Math.sqrt(1-a*a)/a;
        if(width>=0.5) return;
        [-1,1].forEach(sign=>[-8,-4,-2,-1,0,1,2,4,8].forEach(offset=>{
          const point=sign*h/a+offset*width;
          if(point>-10 && point<10) points.push(point);
        }));
      });
      points.sort((a,b)=>a-b);
      let integral=0;
      for(let index=1;index<points.length;index+=1){
        integral+=integrateGaussLegendre(integrand,points[index-1],points[index],STUDENTIZED_RANGE_OUTER_RULE);
      }
      return integral;
    };
    if(df===Infinity) return conditional(q);
    const shape=df/2;
    const constant=shape>50
      ? 0.5*Math.log(df/Math.PI)-1/(12*shape)+1/(360*Math.pow(shape,3))-1/(1260*Math.pow(shape,5))
      : Math.log(2)+shape*Math.log(shape)-logGammaLanczos(shape)-shape;
    const bounds=studentizedRangeScaleLogBounds(df,50);
    const panels=Math.ceil((bounds.upper-bounds.lower)/Math.min(0.5,3/Math.sqrt(df)));
    let probability=0;
    for(let panel=0;panel<panels;panel+=1){
      const lower=bounds.lower+(bounds.upper-bounds.lower)*panel/panels;
      const upper=bounds.lower+(bounds.upper-bounds.lower)*(panel+1)/panels;
      probability+=integrateGaussLegendre(logScale=>{
        const logWeight=constant+shape*(2*logScale-Math.expm1(2*logScale));
        return Math.exp(logWeight)*conditional(q*Math.exp(logScale));
      },lower,upper,STUDENTIZED_RANGE_OUTER_RULE);
    }
    return Math.max(0,Math.min(1,probability));
  }

  const studentizedMaximumCriticalCache=new Map();
  function studentizedMaximumCritical(alpha,df,loadings){
    if(loadings.length===1) return resolveTCritical(df,alpha);
    const key=JSON.stringify([alpha,df,loadings]);
    if(studentizedMaximumCriticalCache.has(key)) return studentizedMaximumCriticalCache.get(key);
    let lower=0,upper=resolveTCritical(df,alpha/loadings.length);
    if(!(upper>0 && Number.isFinite(upper))) return NaN;
    while(studentizedMaximumSF(upper,df,loadings)>alpha) upper*=2;
    let lowValue=1-alpha,highValue=studentizedMaximumSF(upper,df,loadings)-alpha,lastSide=null,critical=NaN;
    // Illinois interpolation retains a bracket while avoiding dozens of
    // costly multivariate integrals required by plain bisection.
    for(let iteration=0;iteration<60;iteration+=1){
      const middle=(lower*highValue-upper*lowValue)/(highValue-lowValue);
      const value=studentizedMaximumSF(middle,df,loadings)-alpha;
      if(Math.abs(value)<1e-11 || upper-lower<1e-9){critical=middle;break;}
      if(value>0){
        lower=middle;lowValue=value;
        if(lastSide==='lower') highValue/=2;
        lastSide='lower';
      }else{
        upper=middle;highValue=value;
        if(lastSide==='upper') lowValue/=2;
        lastSide='upper';
      }
    }
    if(Number.isFinite(critical)){
      if(studentizedMaximumCriticalCache.size>=64) studentizedMaximumCriticalCache.delete(studentizedMaximumCriticalCache.keys().next().value);
      studentizedMaximumCriticalCache.set(key,critical);
    }
    return critical;
  }

  function computeDunnettComparisons(groups,labels,referenceIndex,options={}){
    const cleaned=(groups||[]).map(sampleMoments);
    const base=computeAnovaComponents(cleaned);
    const ref=Number.isInteger(referenceIndex)?referenceIndex:0;
    if(!base.ok || cleaned.length<2 || ref<0 || ref>=cleaned.length || cleaned.some(group=>!validSampleMoments(group,2))){
      return {ok:false,message:'Dunnett requires a valid control and at least two observations per group.'};
    }
    if(!(base.mse>0)) return {ok:false,message:'Dunnett requires positive pooled residual variance.'};
    const comparisons=cleaned.map((_,index)=>index).filter(index=>index!==ref);
    const loadings=comparisons.map(index=>Math.sqrt(base.counts[index]/(base.counts[index]+base.counts[ref])));
    const ciLevel=sanitizeStatsCiLevel(options.ciLevel,0.95);
    const critical=studentizedMaximumCritical(1-ciLevel,base.dfWithin,loadings);
    const pairs=comparisons.map(j=>{
      const diff=base.means[ref]-base.means[j];
      const se=Math.sqrt(base.mse*(1/base.counts[ref]+1/base.counts[j]));
      const t=diff/se;
      return {i:ref,j,diff,se,t,df:base.dfWithin,p:studentTTwoSidedPValue(Math.abs(t),base.dfWithin),pAdj:studentizedMaximumSF(t,base.dfWithin,loadings),ciLow:diff-critical*se,ciHigh:diff+critical*se};
    });
    return {ok:true,pairs,means:base.means,counts:base.counts,footnote:'Dunnett two-sided many-to-one comparisons use the correlated multivariate-t distribution and simultaneous confidence intervals.'};
  }

  // Both matched-control methods use the same complete-subject differences.
  function buildPairedControlContrasts(groups,referenceIndex,ciLevel){
    const samples=Array.isArray(groups)?groups:[];
    const ref=referenceIndex;
    const n=samples[0]?.length;
    if(samples.length<3 || !Number.isInteger(ref) || ref<0 || ref>=samples.length
      || !Number.isInteger(n) || n<3 || samples.some(group=>!Array.isArray(group)
        || group.length!==n || group.some(value=>!Number.isFinite(value)))){
      return {ok:false,message:'Matched control comparisons require at least three groups with the same three or more complete subject rows.'};
    }
    const pairs=[];
    for(let j=0;j<samples.length;j+=1){
      if(j===ref) continue;
      const result=tTestPaired(samples[ref],samples[j],{alternative:'two-sided',ciLevel});
      if(result.available===false || !(result.se>0) || !Number.isFinite(result.t) || !Number.isFinite(result.p)){
        return {ok:false,message:'Matched control comparisons require a positive paired-difference variance for each selected contrast.'};
      }
      pairs.push({i:ref,j,diff:result.diff,se:result.se,t:result.t,df:n-1,p:result.p});
    }
    return {ok:true,pairs,n};
  }

  // Preserve the verified native nonsphericity profile and its historical
  // numeric contract. This is not a general covariance-aware test.
  function computePairedDunnettComparisons(groups,labels,referenceIndex,options={}){
    const ciLevel=sanitizeStatsCiLevel(options.ciLevel,0.95);
    const contrasts=buildPairedControlContrasts(groups,referenceIndex,ciLevel);
    if(!contrasts.ok) return contrasts;
    const {pairs,n}=contrasts;
    const loadings=pairs.map(()=>Math.SQRT1_2);
    const critical=studentizedMaximumCritical(1-ciLevel,n-1,loadings);
    if(!Number.isFinite(critical)) return {ok:false,message:'Matched Dunnett critical value is unavailable.'};
    return {ok:true,pairs:pairs.map(pair=>({...pair,pAdj:studentizedMaximumSF(pair.t,n-1,loadings),
      ciLow:pair.diff-critical*pair.se,ciHigh:pair.diff+critical*pair.se})),
      footnote:'Matched Dunnett uses separate paired-difference SEs and approximate fixed-0.5 common-control calibration. General contrast covariance is not estimated; family-wise coverage is not guaranteed under nonsphericity.'};
  }

  // Factor the empirical contrast correlation as L L^T directly from the
  // centered subject differences. Reorthogonalization avoids squaring the
  // condition number, and supports rank-deficient contrast families.
  function factorPairedContrastCorrelation(groups,pairs,n){
    const basis=[];
    const loadings=[];
    const dot=(a,b)=>a.reduce((sum,value,i)=>sum+value*b[i],0);
    for(const pair of pairs){
      const norm=pair.se*Math.sqrt(n)*Math.sqrt(n-1);
      const residual=groups[pair.i].map((value,index)=>(value-groups[pair.j][index]-pair.diff)/norm);
      if(residual.some(value=>!Number.isFinite(value))) return null;
      const coefficients=new Array(basis.length).fill(0);
      for(let pass=0;pass<2;pass+=1){
        basis.forEach((vector,k)=>{
          const projection=dot(residual,vector);
          coefficients[k]+=projection;
          for(let i=0;i<n;i+=1) residual[i]-=projection*vector[i];
        });
      }
      const length=Math.sqrt(dot(residual,residual));
      if(length>1e-12 && basis.length<n-1){
        basis.push(residual.map(value=>value/length));
        coefficients.push(length);
      }
      const scale=Math.hypot(...coefficients);
      if(!(scale>0) || !Number.isFinite(scale)) return null;
      loadings.push(coefficients.map(value=>value/scale));
    }
    const rank=basis.length;
    return loadings.map(row=>Array.from({length:rank},(_,i)=>row[i]||0));
  }

  // The Gaussian mean and residual covariance are independent. Simulate the
  // latter using Bartlett's Wishart factorization, so every contrast has its
  // OWN random denominator, rather than a single shared chi-square scale.
  function simulatePairedMaximumT(loadings,df,iterations,seed){
    const rank=loadings[0].length;
    const random=createSeededRandom(seed);
    const uniform=()=>{let u;do{u=random();}while(u<=0 || u>=1);return u;};
    let spare=null;
    const normal=()=>{
      if(spare!==null){const value=spare;spare=null;return value;}
      const radius=Math.sqrt(-2*Math.log(uniform()));
      const angle=2*Math.PI*uniform();
      spare=radius*Math.sin(angle);
      return radius*Math.cos(angle);
    };
    // Marsaglia-Tsang gamma sampler (unit scale).
    const gamma=shape=>{
      if(shape<1) return gamma(shape+1)*Math.pow(uniform(),1/shape);
      const d=shape-1/3,c=1/Math.sqrt(9*d);
      for(;;){
        const x=normal(),w=1+c*x;
        if(w<=0) continue;
        const v=w*w*w,u=uniform();
        if(Math.log(u)<0.5*x*x+d*(1-v+Math.log(v))) return d*v;
      }
    };
    const mean=new Float64Array(rank);
    const factor=Array.from({length:rank},(_,i)=>new Float64Array(i+1));
    const maxima=new Float64Array(iterations);
    for(let draw=0;draw<iterations;draw+=1){
      for(let i=0;i<rank;i+=1){
        mean[i]=normal();
        for(let j=0;j<i;j+=1) factor[i][j]=normal();
        factor[i][i]=Math.sqrt(2*gamma((df-i)/2));
      }
      let maximum=0;
      for(const row of loadings){
        let numerator=0,ss=0;
        for(let i=0;i<rank;i+=1){
          numerator+=row[i]*mean[i];
          let component=0;
          for(let j=i;j<rank;j+=1) component+=row[j]*factor[j][i];
          ss+=component*component;
        }
        maximum=Math.max(maximum,Math.abs(numerator)/Math.sqrt(ss/df));
      }
      maxima[draw]=maximum;
    }
    return maxima.sort();
  }

  function computePairedMaxTComparisons(groups,labels,referenceIndex,options={}){
    const ciLevel=sanitizeStatsCiLevel(options.ciLevel,0.95);
    const contrasts=buildPairedControlContrasts(groups,referenceIndex,ciLevel);
    if(!contrasts.ok) return contrasts;
    const {pairs,n}=contrasts,df=n-1;
    const loadings=factorPairedContrastCorrelation(groups,pairs,n);
    if(!loadings) return {ok:false,message:'Unable to estimate the paired contrast correlation.'};
    const rank=loadings[0].length;
    const iterations=sanitizeMonteCarloIterations(options.iterations,10000);
    const seed=sanitizeStatsSeed(options.seed,1337);
    const order=Math.floor(ciLevel*(iterations+1));
    if(rank>1 && order>=iterations) return {ok:false,message:'Increase Monte Carlo iterations for the requested confidence level.'};
    if(rank>1 && iterations*pairs.length*rank*rank>200000000){
      return {ok:false,message:'Matched max-T calibration exceeds the computation budget. Reduce the selected family or Monte Carlo iterations.'};
    }
    const maxima=rank>1 ? simulatePairedMaximumT(loadings,df,iterations,seed) : null;
    if(maxima && !Number.isFinite(maxima[iterations-1])) return {ok:false,message:'Matched max-T calibration produced an undefined statistic.'};
    const marginalCritical=resolveTCritical(df,1-ciLevel);
    const critical=maxima ? Math.max(marginalCritical,maxima[order]) : marginalCritical;
    if(!Number.isFinite(critical)) return {ok:false,message:'Matched max-T critical value is unavailable.'};
    const adjustedP=pair=>{
      if(!maxima) return pair.p;
      let low=0,high=maxima.length;
      while(low<high){const middle=(low+high)>>>1;if(maxima[middle]<Math.abs(pair.t)) low=middle+1;else high=middle;}
      return Math.max(pair.p,(1+maxima.length-low)/(1+maxima.length));
    };
    return {ok:true,pairs:pairs.map(pair=>({...pair,pAdj:adjustedP(pair),
      ciLow:pair.diff-critical*pair.se,ciHigh:pair.diff+critical*pair.se})),
      calibration:{method:'paired-gaussian-max-t',covariance:'empirical-contrast-correlation',rank,
        iterations:maxima?iterations:0,seed:maxima?seed:null,approximate:true},
      footnote:'Matched control max-T uses the empirical joint correlation of complete-subject differences and separate studentized variances. Gaussian plug-in calibration is approximate for estimated covariance. '+(maxima
        ? 'Monte Carlo draws: '+iterations+'; seed: '+seed+'.'
        : 'The estimated rank-one model reduces to the marginal two-sided t distribution.')};
  }

  function computeDunnettT3Comparisons(groups,labels,options={}){
    const cleaned=(groups||[]).map(sampleMoments);
    const reference=options.referenceIndex;
    const referenceOnly=reference!==undefined && reference!==null;
    if(cleaned.length<2 || cleaned.some(group=>!validSampleMoments(group,2))
      || (referenceOnly && (cleaned.length<3 || !Number.isInteger(reference)
        || reference<0 || reference>=cleaned.length))){
      return {ok:false,message:'Dunnett T3 requires a valid comparison family with at least two observations per group.'};
    }
    const contrasts=[];
    for(let i=0;i<cleaned.length;i+=1){
      for(let j=i+1;j<cleaned.length;j+=1){
        if(!referenceOnly || i===reference || j===reference){
          contrasts.push(referenceOnly ? {i:reference,j:i===reference?j:i} : {i,j});
        }
      }
    }
    // SMM is defined by the number of PLANNED comparisons, not by all
    // possible pairs when only control comparisons were requested.
    const loadings=new Array(contrasts.length).fill(0);
    const ciLevel=sanitizeStatsCiLevel(options.ciLevel,0.95);
    const pairs=[];
    for(const {i,j} of contrasts){
      const pair=tTest(cleaned[i],cleaned[j],{alternative:'two-sided',ciLevel});
      if(!(pair.se>0) || !Number.isFinite(pair.df) || !(pair.df>0)){
        return {ok:false,message:'Dunnett T3 requires positive variance for every selected Welch comparison.'};
      }
      // T3's integer-df SMM calibration (also used by PMCMRplus) is
      // distinct from the original fractional Welch df and raw p-value.
      // With only one contrast there is no multiplicity: retain Welch.
      const calibrationDf=contrasts.length>1 ? Math.round(pair.df) : pair.df;
      const critical=studentizedMaximumCritical(1-ciLevel,calibrationDf,loadings);
      pairs.push({i,j,...pair,calibrationDf,pAdj:studentizedMaximumSF(pair.t,calibrationDf,loadings),
        ciLow:pair.diff-critical*pair.se,ciHigh:pair.diff+critical*pair.se});
    }
    return {ok:true,pairs,footnote:`Dunnett T3 ${referenceOnly?'control-versus-all':'all-pairs'} comparisons use the studentized maximum modulus with ${contrasts.length} selected contrasts. For multiple contrasts, the calibration uses Welch degrees of freedom rounded to the nearest integer; raw Welch probabilities retain fractional degrees of freedom. The calibration is approximate for unequal variances.`};
  }

  function computeControlSidakComparisons(groups,labels,referenceIndex,options={}){
    const unequalVariances=options?.unequalVariances===true;
    const alpha=Number.isFinite(options?.alpha)?Math.min(0.5,Math.max(1e-6,options.alpha)):0.05;
    const ciLevel=sanitizeStatsCiLevel(options.ciLevel,1-alpha);
    const cleaned=(Array.isArray(groups)?groups:[]).map(numericSampleMoments);
    const counts=cleaned.map(group=>group.n);
    const k=cleaned.length;
    if(k<3){
      return { ok:false, message:'Reference comparisons require at least three groups (including the reference).' };
    }
    const refIdx=Number.isInteger(referenceIndex)?referenceIndex:0;
    if(refIdx<0 || refIdx>=k){
      return { ok:false, message:'Select a valid reference group for the control comparisons.' };
    }
    if(cleaned.some(group=>!validSampleMoments(group,2))){
      return { ok:false, message:'Reference comparisons require at least two values in each group.' };
    }
    const means=cleaned.map(group=>group.mean);
    const variances=cleaned.map(group=>group.M2/(group.n-1));
    let pooledMse=NaN;
    let pooledDf=NaN;
    if(!unequalVariances){
      const anovaParts=computeAnovaComponents(cleaned);
      if(!anovaParts.ok){
        return { ok:false, message:anovaParts.reason || 'Unable to compute the pooled variance for reference comparisons.' };
      }
      pooledMse=anovaParts.mse;
      pooledDf=anovaParts.dfWithin;
    }
    const comparisonCount=Math.max(1,k-1);
    const sidakAlpha=-Math.expm1(Math.log(ciLevel)/comparisonCount);
    const pairs=[];
    for(let i=0;i<k;i++){
      if(i===refIdx){ continue; }
      const ni=counts[i];
      const nr=counts[refIdx];
      let se=NaN;
      let df=NaN;
      if(unequalVariances){
        const vi=variances[i];
        const vr=variances[refIdx];
        const se2=(vi/ni)+(vr/nr);
        se=Math.sqrt(se2);
        const denom=(Math.pow(vi/ni,2)/(ni-1))+(Math.pow(vr/nr,2)/(nr-1));
        df=denom>0?Math.pow(se2,2)/denom:Number.POSITIVE_INFINITY;
      }else{
        se=Math.sqrt(pooledMse*((1/ni)+(1/nr)));
        df=pooledDf;
      }
      if(!Number.isFinite(se) || se<=0){
        return {ok:false,message:'Control comparisons require a positive standard error for every contrast; constant samples cannot be calibrated.'};
      }
      const diff=means[refIdx]-means[i];
      const tVal=diff/se;
      const rawP=studentTTwoSidedPValue(tVal, df);
      const tCritical=resolveTCritical(df,sidakAlpha);
      const ciHalf=Number.isFinite(tCritical)?tCritical*se:NaN;
      pairs.push({
        i:refIdx,
        j:i,
        diff,
        se,
        t:tVal,
        p:rawP,
        df,
        ciLow:Number.isFinite(ciHalf)?diff-ciHalf:NaN,
        ciHigh:Number.isFinite(ciHalf)?diff+ciHalf:NaN,
        labelA:labels?.[refIdx],
        labelB:labels?.[i]
      });
    }
    if(!pairs.length){
      return { ok:false, message:'Unable to compute reference comparisons for the selected groups.' };
    }
    const adjusted=applyPValueCorrection(pairs.map(pair=>pair.p),'sidak');
    pairs.forEach((pair,index)=>{pair.pAdj=adjusted[index];});
    return {
      ok:true,
      pairs,
      referenceIndex:refIdx,
      means,
      counts,
      variances,
      footnote:unequalVariances
        ? "Welch t-tests versus control with Sidak-adjusted p-values and marginal t intervals; Welch calibration is approximate."
        : "ANOVA-pooled t-tests versus control with Sidak-adjusted p-values and marginal t intervals."
    };
  }

    function computeDunnComparisons(groups,labels,options={}){
    const cleaned=(Array.isArray(groups)?groups:[]).map(group=>group.filter(Number.isFinite));
    const counts=cleaned.map(group=>group.length);
    if(counts.some(n=>n===0)){
      return { ok:false, message:"Dunn's test requires at least one value per group." };
    }
    const k=cleaned.length;
    if(k<2){
      return { ok:false, message:"Dunn's test needs at least two groups." };
    }
    const flat=[];
    cleaned.forEach((group,gi)=>{
      group.forEach(value=>flat.push({ value, group:gi }));
    });
    flat.sort((a,b)=>a.value-b.value);
    let idx=0;
    let tieSum=0;
    while(idx<flat.length){
      let j=idx+1;
      while(j<flat.length && flat[j].value===flat[idx].value){ j++; }
      const t=j-idx;
      const avg=(idx+j-1)/2+1;
      for(let m=idx;m<j;m++){ flat[m].rank=avg; }
      if(t>1){ tieSum+=t*t*t-t; }
      idx=j;
    }
    const rankSums=new Array(k).fill(0);
    flat.forEach(item=>{ rankSums[item.group]+=item.rank; });
    const totalN=flat.length;
    if(totalN<=1){
      return { ok:false, message:"Dunn's test requires more than one observation." };
    }
    const varianceBase=totalN*(totalN+1)/12;
    const tieCorrectionDenom=Math.pow(totalN,3)-totalN;
    const tieCorrection=tieCorrectionDenom!==0?1-tieSum/tieCorrectionDenom:1;
    const corrected=Math.max(tieCorrection,1e-6);
    const pairs=[];
    for(let i=0;i<k;i++){
      for(let j=i+1;j<k;j++){
        const meanRankI=rankSums[i]/counts[i];
        const meanRankJ=rankSums[j]/counts[j];
        const diff=meanRankI-meanRankJ;
        const se=Math.sqrt(varianceBase*corrected*((1/counts[i])+(1/counts[j])));
        if(!Number.isFinite(se) || se<=0){
          logDebug('Debug: box computeDunnComparisons skip pair',{ i,j,se });
          continue;
        }
        const z=diff/se;
        const absZ=Math.abs(z);


        const p=normalTwoSidedPValue(absZ);
        pairs.push({
          i,
          j,
          diff,
          z,
          se,
          p,
          labelA:labels?.[i],
          labelB:labels?.[j],
          counts:{ a:counts[i], b:counts[j] },
          rankMeans:{ a:meanRankI, b:meanRankJ }
        });
      }
    }
    const resamplingMode=resolveStatsResamplingMode(options);
    const iterations=resolveStatsMonteCarloIterations(options);
    const seed=resolveStatsSeed(options);
    const exactEligible=tieSum===0 && totalN<=10 && multinomialCount(counts)<=200000;
    if(resamplingMode!=='asymptotic' && (exactEligible || resamplingMode==='monte-carlo' || (resamplingMode==='auto' && totalN<=24))){
      const observedStats=pairs.map(pair=>Math.abs(pair.diff));
      const exceed=new Array(pairs.length).fill(0);
      if(exactEligible && resamplingMode!=='monte-carlo'){
        enumerateRankAssignmentsExact(counts,rankAssignment=>{
          const simMeanRanks=rankAssignment.map((sum,groupIdx)=>sum/counts[groupIdx]);
          pairs.forEach((pair,pairIdx)=>{
            const stat=Math.abs(simMeanRanks[pair.i]-simMeanRanks[pair.j]);
            if(stat>=observedStats[pairIdx]-1e-12){
              exceed[pairIdx]+=1;
            }
          });
        });
        const totalStates=multinomialCount(counts);
        pairs.forEach((pair,pairIdx)=>{
          pair.p=Math.max(0,Math.min(1,exceed[pairIdx]/Math.max(totalStates,1)));
          pair.method='exact-permutation';
        });
        logDebug('Debug: box computeDunnComparisons exact summary',{ pairCount:pairs.length, totalN, totalStates });
        return {
          ok:pairs.length>0,
          pairs,
          footnote:"Dunn's test uses exact pooled-rank assignments for small tie-free datasets.",
          totalN,
          counts
        };
      }
      const assignmentLabels=createPooledAssignmentLabels(counts);
      const rankValues=flat.map(item=>item.rank);
      const nextRand=createSeededRandom(seed + totalN*317 + k*37);
      for(let iter=0; iter<iterations; iter++){
        const labelsSim=shuffleInPlace(assignmentLabels.slice(),nextRand);
        const rankSumsSim=new Array(k).fill(0);
        for(let rankIdx=0; rankIdx<rankValues.length; rankIdx++){
          rankSumsSim[labelsSim[rankIdx]]+=rankValues[rankIdx];
        }
        const meanRanksSim=rankSumsSim.map((sum,groupIdx)=>sum/counts[groupIdx]);
        pairs.forEach((pair,pairIdx)=>{
          const stat=Math.abs(meanRanksSim[pair.i]-meanRanksSim[pair.j]);
          if(stat>=observedStats[pairIdx]-1e-12){
            exceed[pairIdx]+=1;
          }
        });
      }
      pairs.forEach((pair,pairIdx)=>{
        pair.p=(exceed[pairIdx]+1)/(iterations+1);
        pair.method='monte-carlo';
      });
      logDebug('Debug: box computeDunnComparisons monte-carlo summary',{ pairCount:pairs.length, totalN, iterations });
      return {
        ok:pairs.length>0,
        pairs,
        footnote:`Dunn's test calibrated by permutation/Monte Carlo over pooled rank assignments (${iterations} iterations).`,
        totalN,
        counts
      };
    }
    logDebug('Debug: box computeDunnComparisons summary',{ pairCount:pairs.length, totalN, tieCorrection:corrected });
    return {
      ok:pairs.length>0,
      pairs,
      footnote:"Dunn's test uses rank sums with tie correction.",
      totalN,
      counts
    };
  }
  function computeVectorStats(values){
    const arr = (Array.isArray(values) ? values : []).map(Number).filter(v => Number.isFinite(v));
    const n = arr.length;
    if(!n){
      return { n: 0, mean: NaN, variance: NaN, sd: NaN };
    }
    const meanVal = arr.reduce((sum, v) => sum + v, 0) / n;
    let variance = 0;
    if(n > 1){
      const sumSq = arr.reduce((sum, v) => sum + Math.pow(v - meanVal, 2), 0);
      variance = sumSq / (n - 1);
    }
    const sd = Math.sqrt(Math.max(variance, 0));
    return { n, mean: meanVal, variance, sd };
  }

  function computePairedSamples(a, b){
    const [sampleA,sampleB]=alignCompleteRows([a,b]).groups;
    return sampleA.map((value,index)=>({a:value,b:sampleB[index]}));
  }

  function computeDiffStats(pairedSamples){
    const diffs = [];
    let positive = 0;
    let negative = 0;
    let ties = 0;
    pairedSamples.forEach(pair => {
      const diff = pair.a - pair.b;
      diffs.push(diff);
      if(diff > 0) positive++;
      else if(diff < 0) negative++;
      else ties++;
    });
    const stats = computeVectorStats(diffs);
    return { ...stats, positive, negative, ties, total: stats.n };
  }

  function computePairwiseCounts(a, b){
    const arrA = (Array.isArray(a) ? a : []).map(Number).filter(v => Number.isFinite(v));
    const arrB = (Array.isArray(b) ? b : []).map(Number).filter(v => Number.isFinite(v));
    const nA = arrA.length;
    const nB = arrB.length;
    if(nA === 0 || nB === 0){
      return { greater: 0, less: 0, equal: 0, totalPairs: 0, nA, nB };
    }
    arrB.sort((x, y) => x - y);
    function lowerBound(arr, value){
      let lo = 0;
      let hi = arr.length;
      while(lo < hi){
        const mid = (lo + hi) >> 1;
        if(arr[mid] < value) lo = mid + 1; else hi = mid;
      }
      return lo;
    }
    function upperBound(arr, value){
      let lo = 0;
      let hi = arr.length;
      while(lo < hi){
        const mid = (lo + hi) >> 1;
        if(arr[mid] <= value) lo = mid + 1; else hi = mid;
      }
      return lo;
    }
    let greater = 0;
    let less = 0;
    let equal = 0;
    for(let i = 0; i < nA; i++){
      const av = arrA[i];
      const lessCount = lowerBound(arrB, av);
      const leCount = upperBound(arrB, av);
      const eq = leCount - lessCount;
      greater += lessCount;
      equal += eq;
      less += (nB - leCount);
    }
    const totalPairs = greater + less + equal;
    return { greater, less, equal, totalPairs, nA, nB };
  }

  function standardizedMeanEffect(diff, sd, df){
    if(!(sd>0) || !Number.isFinite(sd) || !Number.isFinite(diff) || !(df>0)) return {};
    const d=diff/sd;
    return {cohenD:d,hedgesG:d*(1-3/(4*df-1))};
  }

  function independentMeanEffects(a,b){
    const df=a.n+b.n-2;
    return standardizedMeanEffect(a.mean-b.mean,Math.sqrt((a.M2+b.M2)/df),df);
  }

  function summaryEffectMetrics(a,b){
    return {parametric:independentMeanEffects(a,b),nonParametric:{},context:{nA:a.n,nB:b.n,paired:false}};
  }

  function computeEffectSizeMetrics(a, b, options){
    if(validSampleMoments(a,2) && validSampleMoments(b,2)){
      if(options?.paired) throw new Error('Paired effect sizes require observation-level differences.');
      return summaryEffectMetrics(a,b);
    }
    const paired = !!options?.paired;
    const statsA = computeVectorStats(a);
    const statsB = computeVectorStats(b);
    const pairedSamples = paired ? computePairedSamples(a, b) : [];
    const diffStats = paired ? computeDiffStats(pairedSamples) : null;
    const counts = !paired ? computePairwiseCounts(a, b) : null;
    const metrics = { parametric: {}, nonParametric: {}, context: { nA: statsA.n, nB: statsB.n, paired } };
    if(paired){
      metrics.context.nPairs = diffStats?.total || 0;
    }
    if(statsA.n > 0 && statsB.n > 0){
      if(paired){
        if(diffStats && diffStats.total > 1){
          metrics.parametric=standardizedMeanEffect(diffStats.mean,diffStats.sd,diffStats.total-1);
        }
      }else{
        metrics.parametric=independentMeanEffects({n:statsA.n,mean:statsA.mean,M2:statsA.variance*(statsA.n-1)},
          {n:statsB.n,mean:statsB.mean,M2:statsB.variance*(statsB.n-1)});
      }
    }
    if(!paired && counts && counts.totalPairs > 0){
      const delta = (counts.greater - counts.less) / counts.totalPairs;
      metrics.nonParametric.rankBiserial = clamp(delta, -1, 1);
      const commonLanguage = (counts.greater + 0.5 * counts.equal) / counts.totalPairs;
      metrics.nonParametric.commonLanguage = clamp(commonLanguage, 0, 1);
    }
    if(paired && diffStats && diffStats.total > 0){
      const signedRanks=computeSignedRankSums(pairedSamples.map(pair=>subtractRankObservation(pair.a,pair.b)));
      const totalRank=signedRanks.wPositive+signedRanks.wNegative;
      if(totalRank>0){
        metrics.nonParametric.rankBiserial=(signedRanks.wPositive-signedRanks.wNegative)/totalRank;
      }
      const cl = (diffStats.positive + 0.5 * diffStats.ties) / diffStats.total;
      metrics.nonParametric.commonLanguage = clamp(cl, 0, 1);
    }
    const debugPayload = {
      paired,
      nA: statsA.n,
      nB: statsB.n,
      nPairs: diffStats?.total || 0,
      parametric: Object.fromEntries(Object.entries(metrics.parametric).map(([key, val]) => [key, safeRound(val, 4)])),
      nonParametric: Object.fromEntries(Object.entries(metrics.nonParametric).map(([key, val]) => [key, safeRound(val, 4)])),
      counts: counts ? { ...counts, totalPairs: counts.totalPairs } : null,
      diffCounts: diffStats ? { positive: diffStats.positive, negative: diffStats.negative, ties: diffStats.ties } : null
    };
    logDebug('Debug: box worker computeEffectSizeMetrics', debugPayload);
    return { ...metrics, statsA, statsB, diffStats, counts };
  }
  // Hodges–Lehmann shift: the estimator of location that rank tests actually
  // target. Reporting a mean difference alongside a Mann–Whitney or Wilcoxon
  // p-value mixes estimands; this interval is the rank-based alternative.
  const HODGES_LEHMANN_MAX_ESTIMATES = 250000;

  function medianOfSorted(sorted){
    const n = sorted.length;
    if(!n) return NaN;
    const mid = Math.floor(n / 2);
    return n % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  function hodgesLehmannOneSample(values, options = {}){
    const sample = normalizeFiniteSample(values);
    const n = sample.length;
    if(n < 2){
      return { available:false, reason:'Hodges–Lehmann location needs at least two values.' };
    }
    const estimateCount = (n * (n + 1)) / 2;
    if(estimateCount > HODGES_LEHMANN_MAX_ESTIMATES){
      return {
        available:false,
        reason:`Hodges–Lehmann intervals are limited to ${HODGES_LEHMANN_MAX_ESTIMATES} Walsh averages; this sample would require ${estimateCount}.`
      };
    }
    const walsh = new Array(estimateCount);
    let index = 0;
    for(let i = 0; i < n; i += 1){
      for(let j = i; j < n; j += 1){
        walsh[index] = (sample[i] + sample[j]) / 2;
        index += 1;
      }
    }
    walsh.sort((a, b) => a - b);
    const ciLevel = sanitizeStatsCiLevel(options.ciLevel, 0.95);
    const alternative = sanitizeStatsAlternative(options.alternative);
    const tail = alternative === 'two-sided' ? (1 - ciLevel) / 2 : (1 - ciLevel);
    const meanRank = (n * (n + 1)) / 4;
    const sdRank = Math.sqrt((n * (n + 1) * (2 * n + 1)) / 24);
    const z = normalQuantile(1 - tail);
    let k = Number.isFinite(z) && sdRank > 0 ? Math.floor(meanRank - (z * sdRank)) : 0;
    k = Math.max(0, Math.min(k, Math.floor((walsh.length - 1) / 2)));
    return {
      available:true,
      estimate:medianOfSorted(walsh),
      ciLow:walsh[k],
      ciHigh:walsh[walsh.length - 1 - k],
      ciLevel,
      ciType:'rank-asymptotic',
      estimatorCount:walsh.length
    };
  }

  function hodgesLehmannTwoSample(a, b, options = {}){
    const paired = options.paired === true;
    if(paired){
      const differences = computePairedSamples(a, b)
        .map(pair => subtractRankObservation(pair.a, pair.b))
        .filter(Number.isFinite);
      return hodgesLehmannOneSample(differences, options);
    }
    const sampleA = normalizeFiniteSample(a);
    const sampleB = normalizeFiniteSample(b);
    const m = sampleA.length;
    const n = sampleB.length;
    if(!m || !n){
      return { available:false, reason:'Hodges–Lehmann shift needs at least one value per group.' };
    }
    const estimateCount = m * n;
    if(estimateCount > HODGES_LEHMANN_MAX_ESTIMATES){
      return {
        available:false,
        reason:`Hodges–Lehmann intervals are limited to ${HODGES_LEHMANN_MAX_ESTIMATES} pairwise differences; this comparison would require ${estimateCount}.`
      };
    }
    const differences = new Array(estimateCount);
    let index = 0;
    for(let i = 0; i < m; i += 1){
      for(let j = 0; j < n; j += 1){
        differences[index] = sampleA[i] - sampleB[j];
        index += 1;
      }
    }
    differences.sort((x, y) => x - y);
    const ciLevel = sanitizeStatsCiLevel(options.ciLevel, 0.95);
    const alternative = sanitizeStatsAlternative(options.alternative);
    const tail = alternative === 'two-sided' ? (1 - ciLevel) / 2 : (1 - ciLevel);
    const center = (m * n) / 2;
    const sd = Math.sqrt((m * n * (m + n + 1)) / 12);
    const z = normalQuantile(1 - tail);
    let k = Number.isFinite(z) && sd > 0 ? Math.floor(center - (z * sd)) : 0;
    k = Math.max(0, Math.min(k, Math.floor((differences.length - 1) / 2)));
    return {
      available:true,
      estimate:medianOfSorted(differences),
      ciLow:differences[k],
      ciHigh:differences[differences.length - 1 - k],
      ciLevel,
      ciType:'rank-asymptotic',
      estimatorCount:differences.length
    };
  }

  function statisticIsRankBased(statName){
    return statName === 'U' || statName === 'W';
  }

  function computeSampleSpreadFactor(sampleSize, debugEnabled){
    const n = Number(sampleSize) || 0;
    if(n <= 1){
      if(debugEnabled){
        console.debug('Debug: computeSampleSpreadFactor minimal', { sampleSize: n, factor: 0.2 });
      }
      return 0.2;
    }
    const sqrtScaled = Math.sqrt(n) / 7;
    const factor = Math.min(1, Math.max(0.2, sqrtScaled));
    if(debugEnabled){
      console.debug('Debug: computeSampleSpreadFactor', { sampleSize: n, sqrtScaled, factor });
    }
    return factor;
  }

  function computeSwarmOffsets(points, options){
    const isArrayLike = value => Array.isArray(value) || ArrayBuffer.isView(value);
    const coordsSource = points ? points.coords : null;
    const isCompact = !!points && !Array.isArray(points) && isArrayLike(coordsSource);
    const coordsInput = isCompact ? coordsSource : null;
    const rawInput = isCompact
      ? (isArrayLike(points.raws) ? points.raws : (isArrayLike(points.rawValues) ? points.rawValues : coordsInput))
      : null;
    const entries = Array.isArray(points) ? points : [];
    const entryCount = isCompact ? (coordsInput ? coordsInput.length : 0) : entries.length;
    const sampleSize = Number(options?.sampleSize) || entryCount;
    let pointRadiusValue = Number(options?.pointRadius);
    if(!Number.isFinite(pointRadiusValue) || pointRadiusValue <= 0){
      pointRadiusValue = 1;
    }
    const basePointRadius = pointRadiusValue;
    const axisSpacing = Number(options?.axisSpacing) || 0;
    const orientation = options?.orientation || 'vertical';
    const widthScaleMode = options?.widthScaleMode || 'none';
    const maxHalfWidthOverride = Number(options?.maxHalfWidth);
    const allowRadiusAdjustment = options?.allowRadiusAdjustment !== false;
    const radiusCountExponent = Number(options?.radiusCountExponent);
    const debugEnabled = typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled();
    const spreadFactor = computeSampleSpreadFactor(sampleSize, debugEnabled);
    const PREFERRED_GAP_FACTOR = 2.05;
    const densityDistance = Math.max(0.5, basePointRadius * PREFERRED_GAP_FACTOR);
    let axisBoundary = Math.max(0, axisSpacing / 2 - basePointRadius);

    const stripScale = 0.18;

    let effectiveHalfSpan = axisBoundary > 0
      ? axisSpacing * stripScale * spreadFactor
      : basePointRadius * 2.2 * spreadFactor;
    let globalMaxHalfWidth = Math.max(basePointRadius * 1.05, Math.min(effectiveHalfSpan, axisBoundary || effectiveHalfSpan));
    if(Number.isFinite(maxHalfWidthOverride) && maxHalfWidthOverride > 0){
      globalMaxHalfWidth = Math.max(basePointRadius * 1.05, maxHalfWidthOverride);
      if(axisBoundary > 0){
        globalMaxHalfWidth = Math.min(globalMaxHalfWidth, axisBoundary);
      }
    }
    if(!entryCount || !Number.isFinite(globalMaxHalfWidth) || globalMaxHalfWidth <= 0){
      if(debugEnabled){
        console.debug('Debug: computeSwarmOffsets empty', { orientation, sampleSize, axisSpacing });
      }
      return { offsets: new Array(entryCount).fill(0), maxOffsetUsed: 0, spreadFactor, maxOffset: 0 };
    }
    const offsetsByIndex = new Array(entryCount);
    const maxHalfWidthByIndex = new Array(entryCount);
    const coords = new Float64Array(entryCount);
    const jitters = new Uint32Array(entryCount);
    const fastThresholdRaw = Number(options?.fastThreshold);
    const fastThreshold = Number.isFinite(fastThresholdRaw) && fastThresholdRaw > 0 ? fastThresholdRaw : 20000;
    const fastMode = options?.fastMode;
    const useFastPlacement = fastMode === true
      ? true
      : (fastMode === false ? false : entryCount >= fastThreshold);
    const buildEntryJitterKey = (rawValue, coordValue, index, seed) => {
      const raw = Number(rawValue);
      const baseValue = Number.isFinite(raw) ? raw : (Number.isFinite(coordValue) ? coordValue : 0);
      const scaled = Math.round(baseValue * 1000);
      let hash = (scaled ^ (seed || 0)) >>> 0;
      hash = ((hash >>> 16) ^ hash) * 0x45d9f3b;
      hash = ((hash >>> 16) ^ hash) * 0x45d9f3b;
      hash = ((hash >>> 16) ^ hash) >>> 0;
      hash = (hash + (Number(index) + 1) * 1013) >>> 0;
      return hash;
    };
    const buildSortedIndices = seed => {
      const sorted = new Array(entryCount);
      let sortedCount = 0;
      if(isCompact){
        for(let i = 0; i < entryCount; i++){
          const coord = Number(coordsInput[i]);
          const safeCoord = Number.isFinite(coord) ? coord : 0;
          coords[i] = safeCoord;
          jitters[i] = buildEntryJitterKey(rawInput ? rawInput[i] : safeCoord, safeCoord, i, seed);
          sorted[sortedCount] = i;
          sortedCount += 1;
        }
      }else{
        for(let i = 0; i < entries.length; i++){
          const entry = entries[i];
          if(!entry || typeof entry.index !== 'number'){
            continue;
          }
          const coord = Number(entry.coord);
          const safeCoord = Number.isFinite(coord) ? coord : 0;
          const idx = entry.index;
          coords[idx] = safeCoord;
          jitters[idx] = buildEntryJitterKey(entry.raw, safeCoord, idx, seed);
          sorted[sortedCount] = idx;
          sortedCount += 1;
        }
      }
      if(sortedCount !== sorted.length){
        sorted.length = sortedCount;
      }
      sorted.sort((a, b) => (coords[a] - coords[b]) || (jitters[a] - jitters[b]) || (a - b));
      return sorted;
    };
    const getMaxOverlapCount = (sorted, distance) => {
      if(!sorted.length || !Number.isFinite(distance) || distance <= 0){
        return 0;
      }
      let maxCount = 0;
      let start = 0;
      for(let i = 0; i < sorted.length; i++){
        const coord = coords[sorted[i]];
        while(start < i && coord - coords[sorted[start]] > distance){
          start += 1;
        }
        const count = i - start + 1;
        if(count > maxCount){
          maxCount = count;
        }
      }
      return maxCount;
    };
    let seedBase = Math.round((sampleSize || entries.length) * 17 + pointRadiusValue * 1000);
    let sortedIndices = buildSortedIndices(seedBase);
    let collisionDistance = Math.max(0.5, pointRadiusValue * PREFERRED_GAP_FACTOR);
    let maxCount = getMaxOverlapCount(sortedIndices, collisionDistance);
    if(debugEnabled && maxCount > 1){
      console.debug('Debug: computeSwarmOffsets overlap scan', {
        orientation,
        pointRadius: pointRadiusValue,
        collisionDistance,
        maxCount
      });
    }
    if(maxCount <= 0){
      if(debugEnabled){
        console.debug('Debug: computeSwarmOffsets noBins', { orientation, sampleSize, axisSpacing });
      }
      return { offsets: entries.map(() => 0), maxOffsetUsed: 0, spreadFactor, maxOffset: 0 };
    }

    if(maxCount > 1 && allowRadiusAdjustment){
      const initialRadius = pointRadiusValue;
      const minRadius = Math.max(0.15, basePointRadius * 0.45);
      const effectiveCount = (Number.isFinite(radiusCountExponent) && radiusCountExponent > 0 && radiusCountExponent !== 1)
        ? (maxCount <= 1 ? maxCount : (1 + Math.pow(maxCount - 1, radiusCountExponent)))
        : maxCount;
      const maxAllowedRadius = (globalMaxHalfWidth * 2) / ((Math.max(1, effectiveCount) - 1) * PREFERRED_GAP_FACTOR);
      if(Number.isFinite(maxAllowedRadius) && maxAllowedRadius < pointRadiusValue){
        const adjusted = Math.max(minRadius, Math.min(pointRadiusValue, maxAllowedRadius));
        if(adjusted < pointRadiusValue){
          if(debugEnabled){
            console.debug('Debug: computeSwarmOffsets auto-adjust radius', { previousRadius: pointRadiusValue, adjustedRadius: adjusted, maxCount });
          }
          pointRadiusValue = adjusted;
        }
      }
      if(pointRadiusValue !== initialRadius){
        seedBase = Math.round((sampleSize || entries.length) * 17 + pointRadiusValue * 1000);
        sortedIndices = buildSortedIndices(seedBase);
        collisionDistance = Math.max(0.5, pointRadiusValue * PREFERRED_GAP_FACTOR);
        maxCount = getMaxOverlapCount(sortedIndices, collisionDistance);
        if(debugEnabled && maxCount > 1){
          console.debug('Debug: computeSwarmOffsets overlap scan adjusted', {
            orientation,
            pointRadius: pointRadiusValue,
            collisionDistance,
            maxCount
          });
        }
      }
    }

    let localCounts = null;
    let densityMax = maxCount;
    if(widthScaleMode === 'density' && sortedIndices.length){
      localCounts = new Array(entryCount);
      let left = 0;
      let right = 0;
      let maxLocal = 0;
      for(let i = 0; i < sortedIndices.length; i++){
        const coord = coords[sortedIndices[i]];
        if(right < i){
          right = i;
        }
        while(right + 1 < sortedIndices.length && coords[sortedIndices[right + 1]] - coord <= densityDistance){
          right += 1;
        }
        while(coord - coords[sortedIndices[left]] > densityDistance){
          left += 1;
        }
        const count = right - left + 1;
        localCounts[sortedIndices[i]] = count;
        if(count > maxLocal){
          maxLocal = count;
        }
      }
      densityMax = Math.max(1, maxLocal);
    }

    const groupSizeByIndex = new Array(entryCount);
    const groupIndexByIndex = new Array(entryCount);
    const centerBuckets = [];
    if(sortedIndices.length){
      const coordQuantum = 1;
      let bucket = [];
      let lastKey = null;
      for(let i = 0; i < sortedIndices.length; i++){
        const index = sortedIndices[i];
        const coord = coords[index];
        const coordKey = Number.isFinite(coord)
          ? Math.round(coord / coordQuantum) * coordQuantum
          : coord;
        if(!bucket.length){
          bucket.push(index);
          lastKey = coordKey;
          continue;
        }
        if(coordKey === lastKey){
          bucket.push(index);
          continue;
        }
        if(bucket.length > 1){
          centerBuckets.push(bucket);
          const size = bucket.length;
          for(let j = 0; j < size; j++){
            const idx = bucket[j];
            groupSizeByIndex[idx] = size;
            groupIndexByIndex[idx] = j;
          }
        }
        bucket = [index];
        lastKey = coordKey;
      }
      if(bucket.length > 1){
        centerBuckets.push(bucket);
        const size = bucket.length;
        for(let j = 0; j < size; j++){
          const idx = bucket[j];
          groupSizeByIndex[idx] = size;
          groupIndexByIndex[idx] = j;
        }
      }
    }

    const pairBuckets = [];
    if(sortedIndices.length > 1){
      const neighborLeftByIndex = new Array(entryCount);
      const neighborRightByIndex = new Array(entryCount);
      const neighborCountByIndex = new Array(entryCount);
      let left = 0;
      let right = 0;
      for(let i = 0; i < sortedIndices.length; i++){
        const coord = coords[sortedIndices[i]];
        if(right < i){
          right = i;
        }
        while(right + 1 < sortedIndices.length && coords[sortedIndices[right + 1]] - coord <= collisionDistance){
          right += 1;
        }
        while(coord - coords[sortedIndices[left]] > collisionDistance){
          left += 1;
        }
        const index = sortedIndices[i];
        neighborLeftByIndex[index] = left;
        neighborRightByIndex[index] = right;
        neighborCountByIndex[index] = right - left + 1;
      }
      const paired = new Uint8Array(entryCount);
      for(let i = 0; i < sortedIndices.length; i++){
        const entryIndex = sortedIndices[i];
        if(paired[entryIndex]){
          continue;
        }
        if((groupSizeByIndex[entryIndex] || 0) > 1){
          continue;
        }
        const count = neighborCountByIndex[entryIndex];
        if(count !== 2){
          continue;
        }
        let otherIndex = null;
        const leftIdx = neighborLeftByIndex[entryIndex];
        const rightIdx = neighborRightByIndex[entryIndex];
        for(let k = leftIdx; k <= rightIdx; k++){
          const candidate = sortedIndices[k];
          if(candidate !== entryIndex){
            otherIndex = candidate;
            break;
          }
        }
        if(otherIndex == null || paired[otherIndex]){
          continue;
        }
        if((groupSizeByIndex[otherIndex] || 0) > 1){
          continue;
        }
        if(neighborCountByIndex[otherIndex] !== 2){
          continue;
        }
        paired[entryIndex] = 1;
        paired[otherIndex] = 1;
        pairBuckets.push([entryIndex, otherIndex]);
      }
    }

    const collisionDistanceSq = collisionDistance * collisionDistance;
    let maxUsed = 0;
    const placedCoord = new Float64Array(entryCount);
    const placedOffset = new Float64Array(entryCount);
    let placedCount = 0;
    let activeStart = 0;
    const candidateCount = Math.min(9, Math.max(5, Math.round(Math.log(entryCount + 2) * 2)));
    const intervalPool = [];
    const freeIntervalPool = [];
    const intervals = [];
    const freeIntervals = [];
    const candidates = [];
    for(let idx = 0; idx < sortedIndices.length; idx++){
      const index = sortedIndices[idx];
      const coord = coords[index];
      while(activeStart < placedCount && coord - placedCoord[activeStart] > collisionDistance){
        activeStart += 1;
      }
      let maxHalfWidth = globalMaxHalfWidth;
      if(widthScaleMode === 'density' && localCounts){
        const localCount = localCounts[index] || 1;
        const scale = densityMax > 1 ? (localCount / densityMax) : 1;
        const scaledWidth = globalMaxHalfWidth * scale;
        maxHalfWidth = Math.max(pointRadiusValue * 1.05, Math.min(globalMaxHalfWidth, scaledWidth));
      }
      maxHalfWidthByIndex[index] = maxHalfWidth;
      const groupSize = Number.isFinite(groupSizeByIndex[index]) ? groupSizeByIndex[index] : 1;
      const groupIndex = Number.isFinite(groupIndexByIndex[index]) ? groupIndexByIndex[index] : 0;
      const resolveOffset = maxHalfWidthValue => {
        if(!Number.isFinite(maxHalfWidthValue) || maxHalfWidthValue <= 0){
          return null;
        }
        const preferSymmetric = groupSize > 1;
        const evenGroup = preferSymmetric && groupSize % 2 === 0;
        if(useFastPlacement){
          let preferredOffset = null;
          if(preferSymmetric){
            const gapLimit = groupSize > 1 ? (maxHalfWidthValue * 2) / Math.max(1, groupSize - 1) : 0;
            const preferredGap = Math.min(collisionDistance, Number.isFinite(gapLimit) && gapLimit > 0 ? gapLimit : collisionDistance);
            const centerIndex = (groupSize - 1) / 2;
            preferredOffset = (groupIndex - centerIndex) * preferredGap;
            if(!Number.isFinite(preferredOffset)){
              preferredOffset = 0;
            }
            if(preferredOffset > maxHalfWidthValue){
              preferredOffset = maxHalfWidthValue;
            }else if(preferredOffset < -maxHalfWidthValue){
              preferredOffset = -maxHalfWidthValue;
            }
          }
          if(activeStart >= placedCount){
            if(preferSymmetric && Number.isFinite(preferredOffset)){
              return preferredOffset;
            }
            return 0;
          }
          candidates.length = 0;
          const addCandidate = cand => {
            if(Number.isFinite(cand)){
              candidates.push(cand);
            }
          };
          if(preferSymmetric && Number.isFinite(preferredOffset)){
            addCandidate(preferredOffset);
          }
          if(!evenGroup){
            addCandidate(0);
          }
          addCandidate(-maxHalfWidthValue);
          addCandidate(maxHalfWidthValue);
          let rng = (jitters[index] ^ (seedBase + idx * 2654435761)) >>> 0;
          const nextRand = () => {
            rng = (rng * 1664525 + 1013904223) >>> 0;
            return rng / 4294967295;
          };
          for(let i = 0; i < candidateCount; i++){
            const u = nextRand();
            addCandidate(-maxHalfWidthValue + u * (maxHalfWidthValue * 2));
          }
          if(!candidates.length){
            return 0;
          }
          let bestFree = -Infinity;
          let bestOverlap = -Infinity;
          let chosenLocal = null;
          for(let i = 0; i < candidates.length; i++){
            const cand = candidates[i];
            let minDistSq = Infinity;
            for(let j = activeStart; j < placedCount; j++){
              const dx = cand - placedOffset[j];
              const dy = coord - placedCoord[j];
              const distSq = dx * dx + dy * dy;
              if(distSq < minDistSq){
                minDistSq = distSq;
                if(bestFree > -Infinity && minDistSq < collisionDistanceSq){
                  break;
                }
              }
            }
            if(minDistSq >= collisionDistanceSq){
              if(minDistSq > bestFree){
                bestFree = minDistSq;
                chosenLocal = cand;
              }
            }else if(bestFree === -Infinity && minDistSq > bestOverlap){
              bestOverlap = minDistSq;
              chosenLocal = cand;
            }
          }
          return chosenLocal == null ? 0 : chosenLocal;
        }
        intervals.length = 0;
        let intervalCount = 0;
        for(let j = activeStart; j < placedCount; j++){
          const dy = coord - placedCoord[j];
          if(dy >= collisionDistance || dy <= -collisionDistance){
            continue;
          }
          const dx = Math.sqrt(Math.max(0, collisionDistanceSq - dy * dy));
          let start = placedOffset[j] - dx;
          let end = placedOffset[j] + dx;
          if(end < -maxHalfWidthValue || start > maxHalfWidthValue){
            continue;
          }
          if(start < -maxHalfWidthValue){ start = -maxHalfWidthValue; }
          if(end > maxHalfWidthValue){ end = maxHalfWidthValue; }
          if(end > start){
            const interval = intervalPool[intervalCount] || (intervalPool[intervalCount] = { start: 0, end: 0 });
            interval.start = start;
            interval.end = end;
            intervals[intervalCount] = interval;
            intervalCount += 1;
          }
        }
        intervals.length = intervalCount;
        if(!intervals.length && !preferSymmetric){
          return 0;
        }
        if(!intervals.length && preferSymmetric){
          const gapLimit = groupSize > 1 ? (maxHalfWidthValue * 2) / Math.max(1, groupSize - 1) : 0;
          const preferredGap = Math.min(collisionDistance, Number.isFinite(gapLimit) && gapLimit > 0 ? gapLimit : collisionDistance);
          const centerIndex = (groupSize - 1) / 2;
          let preferredOffset = (groupIndex - centerIndex) * preferredGap;
          if(!Number.isFinite(preferredOffset)){
            preferredOffset = 0;
          }
          if(preferredOffset > maxHalfWidthValue){
            preferredOffset = maxHalfWidthValue;
          }else if(preferredOffset < -maxHalfWidthValue){
            preferredOffset = -maxHalfWidthValue;
          }
          return preferredOffset;
        }
        freeIntervals.length = 0;
        let freeCount = 0;
        if(!intervals.length){
          const full = freeIntervalPool[freeCount] || (freeIntervalPool[freeCount] = { start: 0, end: 0 });
          full.start = -maxHalfWidthValue;
          full.end = maxHalfWidthValue;
          freeIntervals[freeCount] = full;
          freeCount += 1;
        }else{
          intervals.sort((a, b) => (a.start - b.start) || (a.end - b.end));
          let cursor = -maxHalfWidthValue;
          let curStart = intervals[0].start;
          let curEnd = intervals[0].end;
          for(let i = 1; i < intervals.length; i++){
            const next = intervals[i];
            if(next.start <= curEnd){
              curEnd = Math.max(curEnd, next.end);
            }else{
              if(curStart > cursor){
                const interval = freeIntervalPool[freeCount] || (freeIntervalPool[freeCount] = { start: 0, end: 0 });
                interval.start = cursor;
                interval.end = curStart;
                freeIntervals[freeCount] = interval;
                freeCount += 1;
              }
              cursor = curEnd;
              curStart = next.start;
              curEnd = next.end;
            }
          }
          if(curStart > cursor){
            const interval = freeIntervalPool[freeCount] || (freeIntervalPool[freeCount] = { start: 0, end: 0 });
            interval.start = cursor;
            interval.end = curStart;
            freeIntervals[freeCount] = interval;
            freeCount += 1;
          }
          cursor = Math.max(cursor, curEnd);
          if(cursor < maxHalfWidthValue){
            const interval = freeIntervalPool[freeCount] || (freeIntervalPool[freeCount] = { start: 0, end: 0 });
            interval.start = cursor;
            interval.end = maxHalfWidthValue;
            freeIntervals[freeCount] = interval;
            freeCount += 1;
          }
        }
        freeIntervals.length = freeCount;
        if(freeIntervals.length){
          let write = 0;
          for(let i = 0; i < freeIntervals.length; i++){
            const interval = freeIntervals[i];
            if(interval.end - interval.start > 0.0001){
              freeIntervals[write] = interval;
              write += 1;
            }
          }
          freeIntervals.length = write;
        }
        let allowOverlap = false;
        if(!freeIntervals.length){
          allowOverlap = true;
          const full = freeIntervalPool[0] || (freeIntervalPool[0] = { start: 0, end: 0 });
          full.start = -maxHalfWidthValue;
          full.end = maxHalfWidthValue;
          freeIntervals[0] = full;
          freeIntervals.length = 1;
        }
        let totalFree = 0;
        for(let i = 0; i < freeIntervals.length; i++){
          totalFree += (freeIntervals[i].end - freeIntervals[i].start);
        }
        if(!Number.isFinite(totalFree) || totalFree <= 0){
          return null;
        }
        let rng = (jitters[index] ^ (seedBase + idx * 2654435761)) >>> 0;
        const nextRand = () => {
          rng = (rng * 1664525 + 1013904223) >>> 0;
          return rng / 4294967295;
        };
        candidates.length = 0;
        const addCandidate = cand => {
          if(Number.isFinite(cand)){
            candidates.push(cand);
          }
        };
        let preferredOffset = null;
        if(preferSymmetric){
          const gapLimit = groupSize > 1 ? (maxHalfWidthValue * 2) / Math.max(1, groupSize - 1) : 0;
          const preferredGap = Math.min(collisionDistance, Number.isFinite(gapLimit) && gapLimit > 0 ? gapLimit : collisionDistance);
          const centerIndex = (groupSize - 1) / 2;
          preferredOffset = (groupIndex - centerIndex) * preferredGap;
          if(!Number.isFinite(preferredOffset)){
            preferredOffset = 0;
          }
          if(preferredOffset > maxHalfWidthValue){
            preferredOffset = maxHalfWidthValue;
          }else if(preferredOffset < -maxHalfWidthValue){
            preferredOffset = -maxHalfWidthValue;
          }
          addCandidate(preferredOffset);
        }
        for(let i = 0; i < candidateCount; i++){
          const u = nextRand();
          let target = u * totalFree;
          for(let k = 0; k < freeIntervals.length; k++){
            const interval = freeIntervals[k];
            const length = interval.end - interval.start;
            if(target <= length || k === freeIntervals.length - 1){
              const cand = interval.start + Math.min(length, Math.max(0, target));
              addCandidate(cand);
              break;
            }
            target -= length;
          }
        }
        if(allowOverlap){
          addCandidate(-maxHalfWidthValue);
          addCandidate(maxHalfWidthValue);
        }
        for(let k = 0; k < freeIntervals.length; k++){
          const interval = freeIntervals[k];
          if(!evenGroup && interval.start <= 0 && interval.end >= 0){
            addCandidate(0);
            break;
          }
        }
        if(!candidates.length){
          return null;
        }
        if(evenGroup){
          const zeroEps = 0.0001;
          let write = 0;
          for(let i = 0; i < candidates.length; i++){
            const cand = candidates[i];
            if(Math.abs(cand) > zeroEps){
              candidates[write] = cand;
              write += 1;
            }
          }
          if(write){
            candidates.length = write;
          }
        }
        let bestScore = -Infinity;
        let bestAbs = Infinity;
        let bestPreferredDist = Infinity;
        let chosenLocal = null;
        for(let i = 0; i < candidates.length; i++){
          const cand = candidates[i];
          let minDistSq = Infinity;
          for(let j = activeStart; j < placedCount; j++){
            const dx = cand - placedOffset[j];
            const dy = coord - placedCoord[j];
            const distSq = dx * dx + dy * dy;
            if(distSq < minDistSq){
              minDistSq = distSq;
              if(bestScore > -Infinity && minDistSq <= bestScore - 0.0001){
                break;
              }
              if(distSq <= 0){
                break;
              }
            }
          }
          const abs = Math.abs(cand);
          const preferredDist = Number.isFinite(preferredOffset) ? Math.abs(cand - preferredOffset) : Infinity;
          const scoreDelta = minDistSq - bestScore;
          if(scoreDelta > 0.0001){
            bestScore = minDistSq;
            bestAbs = abs;
            bestPreferredDist = preferredDist;
            chosenLocal = cand;
            continue;
          }
          if(Math.abs(scoreDelta) <= 0.0001){
            if(preferSymmetric && preferredDist + 0.0001 < bestPreferredDist){
              bestScore = minDistSq;
              bestAbs = abs;
              bestPreferredDist = preferredDist;
              chosenLocal = cand;
              continue;
            }
            if((!preferSymmetric || Math.abs(preferredDist - bestPreferredDist) <= 0.0001) && abs < bestAbs){
              bestScore = minDistSq;
              bestAbs = abs;
              bestPreferredDist = preferredDist;
              chosenLocal = cand;
              continue;
            }
          }
        }
        return chosenLocal;
      };
      let chosen = resolveOffset(maxHalfWidth);
      if(chosen == null && widthScaleMode !== 'density' && maxHalfWidth < globalMaxHalfWidth){
        chosen = resolveOffset(globalMaxHalfWidth);
        maxHalfWidth = globalMaxHalfWidth;
      }
      if(chosen == null){
        chosen = Math.max(-maxHalfWidth, Math.min(maxHalfWidth, 0));
      }
      offsetsByIndex[index] = chosen;
      placedCoord[placedCount] = coord;
      placedOffset[placedCount] = chosen;
      placedCount += 1;
      const abs = Math.abs(chosen);
      if(abs > maxUsed){
        maxUsed = abs;
      }
    }
    if(pairBuckets.length){
      for(let i = 0; i < pairBuckets.length; i++){
        centerBuckets.push(pairBuckets[i]);
      }
    }
    if(centerBuckets.length){
      for(let b = 0; b < centerBuckets.length; b++){
        const bucket = centerBuckets[b];
        if(!Array.isArray(bucket) || bucket.length <= 1){
          continue;
        }
        let sum = 0;
        let minShift = -Infinity;
        let maxShift = Infinity;
        for(let i = 0; i < bucket.length; i++){
          const index = bucket[i];
          const offset = offsetsByIndex[index] || 0;
          sum += offset;
          const limit = Number.isFinite(maxHalfWidthByIndex[index])
            ? maxHalfWidthByIndex[index]
            : globalMaxHalfWidth;
          if(Number.isFinite(limit) && limit > 0){
            minShift = Math.max(minShift, -limit - offset);
            maxShift = Math.min(maxShift, limit - offset);
          }
        }
        const meanOffset = sum / bucket.length;
        let shift = -meanOffset;
        if(Number.isFinite(minShift) && Number.isFinite(maxShift)){
          shift = Math.max(minShift, Math.min(maxShift, shift));
        }
        if(!Number.isFinite(shift) || Math.abs(shift) < 0.0001){
          continue;
        }
        for(let i = 0; i < bucket.length; i++){
          const index = bucket[i];
          offsetsByIndex[index] = (offsetsByIndex[index] || 0) + shift;
        }
      }
      maxUsed = 0;
      for(let i = 0; i < offsetsByIndex.length; i++){
        const value = offsetsByIndex[i];
        if(!Number.isFinite(value)){
          continue;
        }
        const abs = Math.abs(value || 0);
        if(abs > maxUsed){
          maxUsed = abs;
        }
      }
    }
    const offsets = new Array(entryCount);
    if(isCompact){
      for(let i = 0; i < entryCount; i++){
        offsets[i] = offsetsByIndex[i] || 0;
      }
    }else{
      for(let i = 0; i < entries.length; i++){
        const entry = entries[i];
        offsets[i] = offsetsByIndex[entry.index] || 0;
      }
    }
    if(debugEnabled){
      console.debug('Debug: computeSwarmOffsets density', { orientation, sampleSize, spreadFactor, axisSpacing, axisBoundary, globalMaxHalfWidth, maxOffsetUsed: maxUsed, pointCount: entryCount, maxBinSize: maxCount, adjustedRadius: pointRadiusValue, densityDistance, basePointRadius });
    }
    return { offsets, maxOffsetUsed: maxUsed, spreadFactor, maxOffset: globalMaxHalfWidth, adjustedRadius: pointRadiusValue };
  }
  const SUMMARY_GROUPED_ANALYSES = Object.freeze(['twoWayAnova','twoWayAnovaPostHoc','rowTTests','multipleComparisons']);
  const SUMMARY_GROUPED_SCOPES = Object.freeze(['groupsWithinCondition','conditionsWithinGroup','cellMeans']);

  function validateGroupedSummary(data){
    const { groupsCount:I, conditionsCount:J, cellMoments, groupLabels, conditionLabels } = data;
    const validLabels = (labels,count) => Array.isArray(labels) && labels.length === count
      && new Set(labels).size === count && labels.every(label => typeof label === 'string' && label.trim());
    if(!Number.isSafeInteger(I) || !Number.isSafeInteger(J) || I<2 || J<2
      || !validLabels(groupLabels,I) || !validLabels(conditionLabels,J)
      || !Array.isArray(cellMoments) || cellMoments.length !== I
      || cellMoments.some(row => !Array.isArray(row) || row.length !== J)){
      return {ok:false,message:'Grouped inference requires a complete design with at least two distinct groups and two distinct conditions.'};
    }
    for(let i=0;i<I;i++){
      for(let j=0;j<J;j++){
        const cell=cellMoments[i][j];
        if(!validSampleMoments(cell,2) || !(cell.M2>0)){
          return {ok:false,message:`${groupLabels[i]} @ ${conditionLabels[j]} requires an entered mean, positive SD or SEM, and integer N ≥ 2.`};
        }
      }
    }
    const sampleSizes=cellMoments.map(row=>row.map(cell=>cell.n));
    const totalN=sampleSizes.flat().reduce((sum,n)=>sum+n,0);
    if(!Number.isSafeInteger(totalN)) return {ok:false,message:'Total sample size exceeds the supported integer range.'};
    return {ok:true,sampleSizes,totalN};
  }

  // Balanced subject-aligned decomposition used by repeated-measures models.
  // Ordinary independent ANOVA uses fitIndependentFactorial instead.
  function collectBalancedCellMoments(cells,I,J,K){
    if(!I || !J || !K || !Array.isArray(cells)) return {ok:false,message:'Insufficient data for grouped statistics.'};
    const cellMeans = Array.from({length:I},()=>Array(J));
    const totalsByGroup = Array(I).fill(0), totalsByCondition = Array(J).fill(0);
    let grandTotal=0, sse=0;
    for(let i=0;i<I;i++){
      for(let j=0;j<J;j++){
        const cell=cells[i]?.[j];
        if(!validSampleMoments(cell) || cell.n!==K){
          return {ok:false,message:'Two-way ANOVA requires the same sample size in every group/condition cell.'};
        }
        const sum=cell.mean*K;
        cellMeans[i][j]=cell.mean;
        totalsByGroup[i]+=sum;
        totalsByCondition[j]+=sum;
        grandTotal+=sum;
        sse+=cell.M2;
      }
    }
    const grandMean=grandTotal/(I*J*K);
    const meanByGroup=totalsByGroup.map(sum=>sum/(J*K));
    const meanByCondition=totalsByCondition.map(sum=>sum/(I*K));
    const ssa=J*K*meanByGroup.reduce((sum,value)=>sum+(value-grandMean)**2,0);
    const ssb=I*K*meanByCondition.reduce((sum,value)=>sum+(value-grandMean)**2,0);
    const ssab=K*cellMeans.reduce((sum,row,i)=>sum+row.reduce((inner,value,j)=>
      inner+(value-meanByGroup[i]-meanByCondition[j]+grandMean)**2,0),0);
    if(![grandMean,ssa,ssb,ssab,sse].every(Number.isFinite)) return {ok:false,message:'Grouped sums of squares exceed the supported numerical range.'};
    return {ok:true,I,J,K,cellMeans,meanByGroup,meanByCondition,grandMean,ssa,ssb,ssab,sse};
  }

  function collectGroupedMomentInfo(data){
    const I=data.groupsCount,J=data.conditionsCount,K=data.rowsWithData;
    const base=collectBalancedCellMoments(data.cellData?.map(row=>row.map(sampleMoments)),I,J,K);
    if(!base.ok) return base;
    const {grandMean}=base;
    const subjectMeans = new Array(K).fill(0);
    const asMeans = Array.from({ length: I }, () => Array(K).fill(0));
    const bsMeans = Array.from({ length: J }, () => Array(K).fill(0));
    let sstotal = 0;
    for(let k = 0; k < K; k++){
      let subjectSum = 0;
      for(let i = 0; i < I; i++){
        let rowSumForGroup = 0;
        for(let j = 0; j < J; j++){
          const value = data.rows[k][i][j];
          subjectSum += value;
          rowSumForGroup += value;
          sstotal += Math.pow(value - grandMean, 2);
        }
        asMeans[i][k] = rowSumForGroup / J;
      }
      subjectMeans[k] = subjectSum / (I * J);
    }
    for(let j = 0; j < J; j++){
      for(let k = 0; k < K; k++){
        let rowSumForCondition = 0;
        for(let i = 0; i < I; i++){
          rowSumForCondition += data.rows[k][i][j];
        }
        bsMeans[j][k] = rowSumForCondition / I;
      }
    }
    return { ...base, subjectMeans, asMeans, bsMeans, sstotal };
  }

  // Append included observations while preserving physical row identities.
  // Drawing can yield between ranges; synchronous statistics use one range.
  function collectRawColumnObservations(matrix, columnIndex, { startRow, endRow, parseValue, onProgress }, result = {
    rawY: [], rowIndices: [], hasNonPositiveRaw: false
  }){
    for(let row = startRow; row < endRow; row++){
      const raw = matrix[row]?.[columnIndex];
      if(raw == null) continue;
      const value = parseValue(raw);
      if(Number.isFinite(value)){
        result.rawY.push(value);
        result.rowIndices.push(row);
        if(value <= 0) result.hasNonPositiveRaw = true;
      }
      if(onProgress && row % 10000 === 0) onProgress(row);
    }
    return result;
  }

  // Project collected physical cells into the existing grouped category order.
  // Empty cells do not create plotted categories; factor identity remains in
  // groupIndex, replicateIndex and columnIndex, independent of display names.
  function projectGroupedRawTraces(entries, layoutMode){
    const traces = [], axisLabels = [], axisGroupIndices = [];
    const separated = layoutMode === 'separated';
    const ordered = entries.slice().sort((a,b) => separated
      ? a.groupIndex - b.groupIndex || a.replicateIndex - b.replicateIndex
      : a.replicateIndex - b.replicateIndex || a.groupIndex - b.groupIndex);
    let previousCondition = null;
    for(const entry of ordered){
      if(!entry.rawY.length) continue;
      const categoryName = entry.replicateName || `Category ${axisLabels.length + 1}`;
      if(separated || entry.replicateIndex !== previousCondition){
        axisLabels.push(categoryName);
        axisGroupIndices.push(separated && Number.isFinite(entry.groupIndex) ? entry.groupIndex : null);
      }
      previousCondition = entry.replicateIndex;
      traces.push({
        name: separated ? categoryName : `${entry.groupName} – ${categoryName}`,
        rawY: entry.rawY, rowIndices: entry.rowIndices, groupName: entry.groupName,
        groupIndex: entry.groupIndex, categoryName, categoryIndex: axisLabels.length - 1,
        replicateIndex: entry.replicateIndex, columnIndex: entry.columnIndex
      });
    }
    return { traces, axisLabels, axisGroupIndices, traceLabels: traces.map(trace => trace.name) };
  }

  // Both ordinary grouped inference and native recipe preflight read the
  // same physical cells. Complete rows remain separate for matched designs.
  function collectGroupedObservations(matrix, {groupsCount,conditionsCount,headerRows,parseValue}){
    const rows=[], allRows=[], sourceRowIndices=[];
    const cells=()=>Array.from({length:groupsCount},()=>Array.from({length:conditionsCount},()=>[]));
    const cellData=cells(), observedCellData=cells();
    let invalidCells=0;
    for(let r=headerRows;r<matrix.length;r++){
      const row=matrix[r];
      if(!row) continue;
      let any=false, complete=true;
      const entry=Array.from({length:groupsCount},()=>Array(conditionsCount).fill(null));
      for(let g=0;g<groupsCount;g++)for(let c=0;c<conditionsCount;c++){
        const raw=row[g*conditionsCount+c];
        const value=parseValue(raw);
        if(Number.isFinite(value)){
          entry[g][c]=value;observedCellData[g][c].push(value);any=true;
        }else{
          complete=false;
          if(raw!=null && String(raw).trim()!=='') invalidCells++;
        }
      }
      if(any){
        allRows.push(entry);
        sourceRowIndices.push(r);
      }
      if(any && complete){
        rows.push(entry);
        for(let g=0;g<groupsCount;g++)for(let c=0;c<conditionsCount;c++)cellData[g][c].push(entry[g][c]);
      }
    }
    return {ok:allRows.length>0,groupsCount,conditionsCount,rows,allRows,sourceRowIndices,cellData,observedCellData,
      rowsWithData:rows.length,observedRowsWithData:allRows.length,totalRows:allRows.length,
      partialRowsSkipped:allRows.length-rows.length,invalidCells};
  }

  // Full factorial cell-means model. Under independent errors, each cell
  // mean has variance MSE/n. Type III main effects compare equally weighted
  // marginal means; interaction tests the nested additive model. Eliminate
  // row intercepts analytically, then solve only the smaller column system.
  // Repeated-measures models deliberately retain their aligned-row kernel.
  function fitIndependentFactorial(data){
    const I=data.groupsCount,J=data.conditionsCount;
    const entered=data.inputKind==='summary';
    if(entered){const validation=validateGroupedSummary(data);if(!validation.ok)return validation;}
    const observations=data.observedCellData || data.cellData;
    const cells=entered ? data.cellMoments : observations?.map(row=>row.map(sampleMoments));
    const fail=message=>({ok:false,message});
    if(!Number.isSafeInteger(I)||!Number.isSafeInteger(J)||I<2||J<2
      || !Array.isArray(cells)||cells.length!==I||cells.some(row=>row.length!==J||row.some(cell=>!validSampleMoments(cell))))
      return fail('Two-way ANOVA requires at least two levels per factor and observations in every cell.');
    const totalN=cells.flat().reduce((sum,cell)=>sum+cell.n,0);
    const sse=cells.flat().reduce((sum,cell)=>sum+cell.M2,0);
    const dfError=totalN-I*J,mse=sse/dfError;
    if(!Number.isSafeInteger(totalN)||dfError<=0||!Number.isFinite(mse)||mse<=0)
      return fail('Two-way ANOVA requires positive finite pooled residual variance and residual degrees of freedom.');
    const origin=cells[0][0].mean;
    const centered=cells.map(row=>row.map(cell=>cell.mean-origin));
    const transpose=matrix=>matrix[0].map((_,j)=>matrix.map(row=>row[j]));
    const weights=cells.map(row=>row.map(cell=>cell.n));
    // Weighted lack of fit of the equal-marginal-means null hypothesis.
    const mainEffect=(means,counts)=>{
      const marginals=means.map(row=>row.reduce((sum,x)=>sum+x/row.length,0));
      const precisions=counts.map(row=>row.length**2/row.reduce((sum,n)=>sum+1/n,0));
      const precisionTotal=precisions.reduce((sum,x)=>sum+x,0);
      const common=marginals.reduce((sum,x,i)=>sum+x*(precisions[i]/precisionTotal),0);
      return marginals.reduce((sum,x,i)=>sum+precisions[i]*(x-common)**2,0);
    };
    const ssa=mainEffect(centered,weights),ssb=mainEffect(transpose(centered),transpose(weights));
    // Use the smaller factor as columns; fix its last coefficient at zero.
    const y=J<=I?centered:transpose(centered),w=J<=I?weights:transpose(weights);
    const d=y[0].length-1;
    const normal=Array.from({length:d},()=>Array(d).fill(0)),rhs=Array(d).fill(0);
    for(let i=0;i<y.length;i++){
      const total=w[i].reduce((sum,n)=>sum+n,0);
      const mu=y[i].reduce((sum,x,j)=>sum+x*(w[i][j]/total),0);
      for(let j=0;j<d;j++){
        rhs[j]+=w[i][j]*(y[i][j]-mu);
        for(let k=0;k<=j;k++){
          // Avoid cancellation on the diagonal when one cell dominates.
          normal[j][k]+=j===k ? w[i][j]*(w[i].reduce((sum,n,l)=>sum+(l===j?0:n),0)/total)
            : -w[i][j]*(w[i][k]/total);
        }
      }
    }
    // Cholesky solve of the positive-definite reduced normal system.
    const L=Array.from({length:d},()=>Array(d).fill(0));
    for(let j=0;j<d;j++)for(let k=0;k<=j;k++){
      let value=normal[j][k];
      for(let l=0;l<k;l++)value-=L[j][l]*L[k][l];
      if(j===k&&(!(value>0)||!Number.isFinite(value)))return fail('The factorial model is numerically singular.');
      L[j][k]=j===k?Math.sqrt(value):value/L[k][k];
    }
    const beta=rhs.slice();
    for(let j=0;j<d;j++){
      for(let k=0;k<j;k++)beta[j]-=L[j][k]*beta[k];
      beta[j]/=L[j][j];
    }
    for(let j=d-1;j>=0;j--){
      for(let k=j+1;k<d;k++)beta[j]-=L[k][j]*beta[k];
      beta[j]/=L[j][j];
    }
    beta.push(0);
    const ssab=y.reduce((sum,row,i)=>{
      const residual=row.map((x,j)=>x-beta[j]);
      const total=w[i].reduce((a,b)=>a+b,0);
      const mu=residual.reduce((a,x,j)=>a+x*(w[i][j]/total),0);
      return sum+residual.reduce((a,x,j)=>a+w[i][j]*(x-mu)**2,0);
    },0);
    if(![ssa,ssb,ssab,sse].every(Number.isFinite))return fail('Grouped sums of squares exceed the supported numerical range.');
    return {ok:true,I,J,cells,ssa,ssb,ssab,sse,dfError,mse,totalN,sampleSizes:weights};
  }

  function analyzeTwoWayAnova(data, fitted=fitIndependentFactorial(data)){
    if(!fitted.ok)return fitted;
    if(!global.jStat)return {ok:false,message:'Statistics unavailable (jStat missing).'};
    const { I,J,ssa,ssb,ssab,sse,dfError,mse }=fitted;
    const dfA = I - 1;
    const dfB = J - 1;
    const dfAB = (I - 1) * (J - 1);
    const msa = ssa / dfA;
    const msb = ssb / dfB;
    const msab = ssab / dfAB;
    const fA = msa / mse;
    const fB = mse > 0 ? msb / mse : NaN;
    const fAB = mse > 0 ? msab / mse : NaN;
    const pA = Number.isFinite(fA) ? fUpperTailPValue(fA, dfA, dfError) : NaN;
    const pB = Number.isFinite(fB) ? fUpperTailPValue(fB, dfB, dfError) : NaN;
    const pAB = Number.isFinite(fAB) ? fUpperTailPValue(fAB, dfAB, dfError) : NaN;
    if(![pA,pB,pAB].every(isValidProbability)) return {ok:false,message:'Two-way ANOVA could not estimate finite inference from the included cell moments.'};
    return {
      ok: true,
      caption: 'Two-way ANOVA',
      section: 'summary',
      columns: [
        { key: 'source', label: 'Source', align: 'left' },
        { key: 'df', label: 'df', align: 'right' },
        { key: 'ss', label: 'SS', align: 'right' },
        { key: 'ms', label: 'MS', align: 'right' },
        { key: 'f', label: 'F', align: 'right' },
        { key: 'p', label: 'p-value', align: 'right', inferenceRole: 'overall' },
        { key: 'etaP2', label: 'ηp²', align: 'right' }
      ],
      rows: [
        { source: 'Group', df: String(dfA), ss: formatStatNumber(ssa), ms: formatStatNumber(msa), f: formatStatNumber(fA), p: createPValueCell(pA), etaP2: formatEffectValue(computePartialEtaSquared(ssa, sse), { format: 'decimal' }) },
        { source: 'Condition', df: String(dfB), ss: formatStatNumber(ssb), ms: formatStatNumber(msb), f: formatStatNumber(fB), p: createPValueCell(pB), etaP2: formatEffectValue(computePartialEtaSquared(ssb, sse), { format: 'decimal' }) },
        { source: 'Group × Condition', df: String(dfAB), ss: formatStatNumber(ssab), ms: formatStatNumber(msab), f: formatStatNumber(fAB), p: createPValueCell(pAB), etaP2: formatEffectValue(computePartialEtaSquared(ssab, sse), { format: 'decimal' }) },
        { source: 'Error', df: String(dfError), ss: formatStatNumber(sse), ms: formatStatNumber(mse), f: '-', p: '-', etaP2: '-' }
      ],
      options: { fileName: 'box-two-way-anova', contextLabel: 'box-grouped-anova2' },
      footnotes: ['Type III sums of squares; equally weighted marginal means. F-tests use the pooled within-cell error term. ηp² = SS_effect / (SS_effect + SS_error).'],
      diagnostics: { dfA, dfB, dfAB, dfError },
      factorial: { totalN:fitted.totalN,sampleSizes:fitted.sampleSizes,residualSS:sse,residualDf:dfError,residualMS:mse,
        effects:{group:{ss:ssa,df:dfA,f:fA,p:pA},condition:{ss:ssb,df:dfB,f:fB,p:pB},interaction:{ss:ssab,df:dfAB,f:fAB,p:pAB}} }
    };
  }

  function stableFiniteMean(values){
    if(!Array.isArray(values) || !values.length || values.some(value=>!Number.isFinite(value))){
      return null;
    }
    const origin=values[0];
    let deviationScale=0;
    const deviations=new Array(values.length);
    let finiteDifferences=true;
    for(let index=0;index<values.length;index++){
      const deviation=values[index]-origin;
      if(!Number.isFinite(deviation)){
        finiteDifferences=false;
        break;
      }
      deviations[index]=deviation;
      deviationScale=Math.max(deviationScale,Math.abs(deviation));
    }
    if(finiteDifferences){
      if(deviationScale===0) return origin;
      let scaledTotal=0;
      let compensation=0;
      for(const deviation of deviations){
        const adjusted=deviation/deviationScale-compensation;
        const next=scaledTotal+adjusted;
        compensation=(next-scaledTotal)-adjusted;
        scaledTotal=next;
      }
      const result=origin+deviationScale*(scaledTotal/values.length);
      if(Number.isFinite(result)) return result;
    }

    let scale=0;
    values.forEach(value=>{ scale=Math.max(scale,Math.abs(value)); });
    if(scale===0) return 0;
    let scaledTotal=0;
    let compensation=0;
    values.forEach(value=>{
      const adjusted=value/scale-compensation;
      const next=scaledTotal+adjusted;
      compensation=(next-scaledTotal)-adjusted;
      scaledTotal=next;
    });
    const result=scale*(scaledTotal/values.length);
    return Number.isFinite(result)?result:null;
  }

  function validateRowRandomRepeatedMeasuresData(data){
    const groupsCount=Number(data?.groupsCount);
    const conditionsCount=Number(data?.conditionsCount);
    const subjectCount=Number(data?.rowsWithData);
    const rows=Array.isArray(data?.rows)?data.rows:null;
    if(!Number.isSafeInteger(groupsCount) || groupsCount<2
      || !Number.isSafeInteger(conditionsCount) || conditionsCount<2
      || !Number.isSafeInteger(subjectCount) || subjectCount<2){
      return { ok:false,message:'The row-random repeated-measures model requires at least two groups, two conditions, and two complete subjects.' };
    }
    const cellCount=groupsCount*conditionsCount;
    if(!Number.isSafeInteger(cellCount) || !Number.isSafeInteger(cellCount*subjectCount)){
      return { ok:false,message:'The row-random repeated-measures design dimensions exceed the supported numeric range.' };
    }
    if(!rows || rows.length!==subjectCount){
      return { ok:false,message:'The declared complete-subject count does not match the prepared repeated-measures rows.' };
    }
    for(let subject=0;subject<subjectCount;subject++){
      const subjectRow=rows[subject];
      if(!Array.isArray(subjectRow) || subjectRow.length!==groupsCount){
        return { ok:false,message:`Complete subject row ${subject+1} has an invalid group dimension.` };
      }
      for(let group=0;group<groupsCount;group++){
        const cell=subjectRow[group];
        if(!Array.isArray(cell) || cell.length!==conditionsCount
          || cell.some(value=>typeof value!=='number' || !Number.isFinite(value))){
          return { ok:false,message:`Complete subject row ${subject+1} contains a missing, non-numeric, or misaligned group/condition value.` };
        }
      }
    }
    const excluded=Number(data?.partialRowsSkipped);
    return {
      ok:true,
      rows,
      subjectCount,
      groupsCount,
      conditionsCount,
      excludedIncompleteSubjects:Number.isSafeInteger(excluded) && excluded>0?excluded:0
    };
  }

  function projectRowRandomEffect(rows,groupBasis,conditionBasis,effect){
    const subjectCount=rows.length;
    const groupsCount=groupBasis.length;
    const conditionsCount=conditionBasis.length;
    const groupDimension=groupsCount-1;
    const conditionDimension=conditionsCount-1;
    const dimension=effect==='group'?groupDimension:(effect==='condition'?conditionDimension:groupDimension*conditionDimension);
    const scores=Array.from({ length:subjectCount },()=>new Array(dimension).fill(0));
    for(let subject=0;subject<subjectCount;subject++){
      const values=rows[subject].flat();
      const subjectMean=stableFiniteMean(values);
      if(subjectMean===null) return { ok:false,message:'A subject mean is outside the finite numeric range.' };
      const centered=[];
      let scale=0;
      for(let group=0;group<groupsCount;group++){
        for(let condition=0;condition<conditionsCount;condition++){
          const value=rows[subject][group][condition]-subjectMean;
          if(!Number.isFinite(value)) return { ok:false,message:'Centering a subject row exceeded the finite numeric range.' };
          centered.push(value);
          scale=Math.max(scale,Math.abs(value));
        }
      }
      if(scale===0) continue;
      let coordinate=0;
      if(effect==='group'){
        for(let groupContrast=0;groupContrast<groupDimension;groupContrast++){
          let sum=0;
          let compensation=0;
          for(let group=0;group<groupsCount;group++){
            for(let condition=0;condition<conditionsCount;condition++){
              const term=(centered[group*conditionsCount+condition]/scale)
                *groupBasis[group][groupContrast]/Math.sqrt(conditionsCount);
              const adjusted=term-compensation;
              const next=sum+adjusted;
              compensation=(next-sum)-adjusted;
              sum=next;
            }
          }
          scores[subject][coordinate]=scale*sum;
          if(!Number.isFinite(scores[subject][coordinate])) return { ok:false,message:'A group contrast exceeded the finite numeric range.' };
          coordinate++;
        }
      }else if(effect==='condition'){
        for(let conditionContrast=0;conditionContrast<conditionDimension;conditionContrast++){
          let sum=0;
          let compensation=0;
          for(let group=0;group<groupsCount;group++){
            for(let condition=0;condition<conditionsCount;condition++){
              const term=(centered[group*conditionsCount+condition]/scale)
                *conditionBasis[condition][conditionContrast]/Math.sqrt(groupsCount);
              const adjusted=term-compensation;
              const next=sum+adjusted;
              compensation=(next-sum)-adjusted;
              sum=next;
            }
          }
          scores[subject][coordinate]=scale*sum;
          if(!Number.isFinite(scores[subject][coordinate])) return { ok:false,message:'A condition contrast exceeded the finite numeric range.' };
          coordinate++;
        }
      }else{
        for(let groupContrast=0;groupContrast<groupDimension;groupContrast++){
          for(let conditionContrast=0;conditionContrast<conditionDimension;conditionContrast++){
            let sum=0;
            let compensation=0;
            for(let group=0;group<groupsCount;group++){
              for(let condition=0;condition<conditionsCount;condition++){
                const term=(centered[group*conditionsCount+condition]/scale)
                  *groupBasis[group][groupContrast]*conditionBasis[condition][conditionContrast];
                const adjusted=term-compensation;
                const next=sum+adjusted;
                compensation=(next-sum)-adjusted;
                sum=next;
              }
            }
            scores[subject][coordinate]=scale*sum;
            if(!Number.isFinite(scores[subject][coordinate])) return { ok:false,message:'An interaction contrast exceeded the finite numeric range.' };
            coordinate++;
          }
        }
      }
    }
    return { ok:true,scores,dimension };
  }

  function computeRepeatedEffectResult(scores,dimension){
    const subjectCount=scores.length;
    const df1=dimension;
    const df2=dimension*(subjectCount-1);
    const meanScores=new Array(dimension).fill(0);
    for(let coordinate=0;coordinate<dimension;coordinate++){
      const values=scores.map(row=>row[coordinate]);
      const value=stableFiniteMean(values);
      if(value===null) return null;
      meanScores[coordinate]=value;
    }
    let ssEffect=0;
    let ssError=0;
    for(let subject=0;subject<subjectCount;subject++){
      for(let coordinate=0;coordinate<dimension;coordinate++){
        const deviation=scores[subject][coordinate]-meanScores[coordinate];
        const errorTerm=deviation*deviation;
        if(!Number.isFinite(deviation) || !Number.isFinite(errorTerm)) return null;
        ssError+=errorTerm;
        if(!Number.isFinite(ssError)) return null;
      }
    }
    for(const value of meanScores){
      const effectTerm=subjectCount*value*value;
      if(!Number.isFinite(effectTerm)) return null;
      ssEffect+=effectTerm;
      if(!Number.isFinite(ssEffect)) return null;
    }
    const msEffect=ssEffect/df1;
    const msError=ssError/df2;
    const partialScale=Math.max(ssEffect,ssError);
    const partialEtaSquared=partialScale>0
      ? (ssEffect/partialScale)/((ssEffect/partialScale)+(ssError/partialScale))
      : null;
    const f=msError>0?msEffect/msError:null;
    const validF=Number.isFinite(f)?f:null;
    const pUncorrected=validF!==null?fUpperTailPValue(validF,df1,df2):null;
    const sphericity=computeContrastSpaceSphericity(scores);
    const ggDf1=sphericity.ggAvailable?sphericity.ggEpsilon*df1:null;
    const ggDf2=sphericity.ggAvailable?sphericity.ggEpsilon*df2:null;
    const hfDf1=sphericity.hfAvailable?sphericity.hfEpsilon*df1:null;
    const hfDf2=sphericity.hfAvailable?sphericity.hfEpsilon*df2:null;
    const ggP=sphericity.ggAvailable && validF!==null?fUpperTailPValue(validF,ggDf1,ggDf2):null;
    const hfP=sphericity.hfAvailable && validF!==null?fUpperTailPValue(validF,hfDf1,hfDf2):null;
    const ggAvailable=sphericity.ggAvailable && Number.isFinite(ggP);
    const hfAvailable=sphericity.hfAvailable && Number.isFinite(hfP);
    const reason=ssError>0
      ? (ggAvailable?null:(sphericity.ggReason || 'corrected-inference-unavailable'))
      : 'zero-within-subject-error-variance';
    const gg={
      available:ggAvailable,
      reason:ggAvailable?null:reason,
      epsilon:ggAvailable?sphericity.ggEpsilon:null,
      df1:ggAvailable?ggDf1:null,
      df2:ggAvailable?ggDf2:null,
      p:ggAvailable?ggP:null
    };
    const hf={
      available:hfAvailable,
      reason:hfAvailable?null:(ssError>0?(sphericity.hfReason || 'corrected-inference-unavailable'):reason),
      epsilon:hfAvailable?sphericity.hfEpsilon:null,
      df1:hfAvailable?hfDf1:null,
      df2:hfAvailable?hfDf2:null,
      p:hfAvailable?hfP:null
    };
    const primaryMethod=ggAvailable
      ? (dimension===1?'uncorrected-equivalent-df1':'greenhouse-geisser')
      : 'unavailable';
    return {
      available:ggAvailable,
      reason,
      contrastDimension:dimension,
      ssEffect,
      ssError,
      df1,
      df2,
      msEffect:Number.isFinite(msEffect)?msEffect:null,
      msError:Number.isFinite(msError)?msError:null,
      f:validF,
      pUncorrected:Number.isFinite(pUncorrected)?pUncorrected:null,
      partialEtaSquared:Number.isFinite(partialEtaSquared)?partialEtaSquared:null,
      primaryP:ggAvailable?ggP:null,
      primaryMethod,
      gg,
      hf
    };
  }

  function buildRowRandomCorrectionTable(repeatedMeasures){
    const effects=repeatedMeasures.effects;
    const labels={group:'Group',condition:'Condition',interaction:'Group × Condition'};
    const rows=Object.keys(labels).map(key=>{
      const effect=effects[key];
      return {
        effect:labels[key],
        df1:formatStatNumber(effect.df1,0),
        df2:formatStatNumber(effect.df2,0),
        epsilonGG:formatStatNumber(effect.gg.epsilon),
        df1GG:formatStatNumber(effect.gg.df1),
        df2GG:formatStatNumber(effect.gg.df2),
        pGG:createPValueCell(effect.gg.p),
        epsilonHF:formatStatNumber(effect.hf.epsilon),
        df1HF:formatStatNumber(effect.hf.df1),
        df2HF:formatStatNumber(effect.hf.df2),
        pHF:createPValueCell(effect.hf.p),
        pUncorrected:createPValueCell(effect.pUncorrected),
        ggAvailable:effect.gg.available,
        hfAvailable:effect.hf.available,
        reason:effect.reason
      };
    });
    return {
      ok:true,
      caption:'Effect-specific sphericity corrections',
      section:'summary',
      columns:[
        {key:'effect',label:'Effect',align:'left'},
        {key:'df1',label:'Uncorrected df1',align:'right'},
        {key:'df2',label:'Uncorrected df2',align:'right'},
        {key:'epsilonGG',label:'εGG',align:'right'},
        {key:'df1GG',label:'GG df1',align:'right'},
        {key:'df2GG',label:'GG df2',align:'right'},
        {key:'pGG',label:'p (GG primary)',align:'right'},
        {key:'epsilonHF',label:'εHF',align:'right'},
        {key:'df1HF',label:'HF df1',align:'right'},
        {key:'df2HF',label:'HF df2',align:'right'},
        {key:'pHF',label:'p (HF supplementary)',align:'right'},
        {key:'pUncorrected',label:'p (uncorrected reference)',align:'right'}
      ],
      rows,
      options:{fileName:'box-row-random-sphericity',contextLabel:'box-row-random-sphericity-corrections'},
      footnotes:[
        'Greenhouse–Geisser corrected degrees of freedom and p-values are the primary within-subject inference; Huynh–Feldt values are supplementary.',
        'Uncorrected p-values are shown only as a labelled reference. The three effect corrections are not a multiple-comparison adjustment.'
      ],
      methodVersion:repeatedMeasures.schemaVersion
    };
  }

  function analyzeTwoWayMixed(data){
    const prepared=validateRowRandomRepeatedMeasuresData(data);
    if(!prepared.ok) return prepared;
    if(!global.jStat) return {ok:false,message:'Statistics unavailable (jStat missing).'};
    const {rows,subjectCount,groupsCount,conditionsCount,excludedIncompleteSubjects}=prepared;
    const groupBasis=buildOrthonormalHelmert(groupsCount);
    const conditionBasis=buildOrthonormalHelmert(conditionsCount);
    const groupProjection=projectRowRandomEffect(rows,groupBasis,conditionBasis,'group');
    const conditionProjection=projectRowRandomEffect(rows,groupBasis,conditionBasis,'condition');
    const interactionProjection=projectRowRandomEffect(rows,groupBasis,conditionBasis,'interaction');
    for(const projection of [groupProjection,conditionProjection,interactionProjection]){
      if(!projection.ok) return {ok:false,message:projection.message};
    }
    const group=computeRepeatedEffectResult(groupProjection.scores,groupProjection.dimension);
    const condition=computeRepeatedEffectResult(conditionProjection.scores,conditionProjection.dimension);
    const interaction=computeRepeatedEffectResult(interactionProjection.scores,interactionProjection.dimension);
    if(!group || !condition || !interaction){
      return {ok:false,message:'The row-random repeated-measures sums of squares exceeded the finite numeric range.'};
    }
    const subjectMeans=rows.map(subject=>stableFiniteMean(subject.flat()));
    if(subjectMeans.some(value=>value===null)) return {ok:false,message:'A subject mean is outside the finite numeric range.'};
    const grandMean=stableFiniteMean(subjectMeans);
    if(grandMean===null) return {ok:false,message:'The grand mean is outside the finite numeric range.'};
    const subjectResiduals=subjectMeans.map(value=>value-grandMean);
    let ssSubject=0;
    for(const residual of subjectResiduals){
      const term=groupsCount*conditionsCount*residual*residual;
      if(!Number.isFinite(term) || !Number.isFinite(ssSubject+term)){
        return {ok:false,message:'The row effect sum of squares exceeded the finite numeric range.'};
      }
      ssSubject+=term;
    }
    const dfSubject=subjectCount-1;
    const dfGroupRow=group.df2;
    const dfConditionRow=condition.df2;
    const dfInteractionRow=interaction.df2;
    const repeatedMeasures={
      schemaVersion:'box-row-random-sphericity-v1',
      methodVersion:BOX_ROW_RANDOM_SPHERICITY_VERSION,
      design:'fully-crossed-within-subjects',
      subjectCount,
      groupsCount,
      conditionsCount,
      excludedIncompleteSubjects,
      primaryCorrection:'greenhouse-geisser',
      effects:{group,condition,interaction}
    };
    const mainRows=[
      {source:'Group',effect:group,df:group.df1},
      {source:'Condition',effect:condition,df:condition.df1},
      {source:'Group × Condition',effect:interaction,df:interaction.df1}
    ].map(({source,effect,df})=>({
      source,
      df:String(df),
      ss:formatStatNumber(effect.ssEffect),
      ms:formatStatNumber(effect.msEffect),
      f:formatStatNumber(effect.f),
      p:createPValueCell(effect.primaryP),
      etaP2:formatStatNumber(effect.partialEtaSquared)
    }));
    const mainTable={
      ok:true,
      caption:'Two-way repeated-measures ANOVA (rows random)',
      section:'summary',
      columns:[
        {key:'source',label:'Source',align:'left'},
        {key:'df',label:'df (uncorrected)',align:'right'},
        {key:'ss',label:'SS',align:'right'},
        {key:'ms',label:'MS (uncorrected)',align:'right'},
        {key:'f',label:'F',align:'right'},
        {key:'p',label:'p-value (GG primary)',align:'right',inferenceRole:'overall'},
        {key:'etaP2',label:'ηp²',align:'right'}
      ],
      rows:[
        ...mainRows,
        {source:'Row (random)',df:String(dfSubject),ss:formatStatNumber(ssSubject),ms:formatStatNumber(ssSubject/dfSubject),f:'-',p:'-',etaP2:'-'},
        {source:'Group × Row',df:String(dfGroupRow),ss:formatStatNumber(group.ssError),ms:formatStatNumber(group.msError),f:'-',p:'-',etaP2:'-'},
        {source:'Condition × Row',df:String(dfConditionRow),ss:formatStatNumber(condition.ssError),ms:formatStatNumber(condition.msError),f:'-',p:'-',etaP2:'-'},
        {source:'Group × Condition × Row',df:String(dfInteractionRow),ss:formatStatNumber(interaction.ssError),ms:formatStatNumber(interaction.msError),f:'-',p:'-',etaP2:'-'}
      ],
      options:{fileName:'box-row-random-repeated-measures',contextLabel:'box-grouped-row-random-repeated-measures'},
      footnotes:[
        `Each complete subject row contributes all ${groupsCount*conditionsCount} Group × Condition measurements; N = ${subjectCount} independent subjects.`,
        'The subject-by-effect interactions are the corresponding within-subject error terms. Raw sums of squares, mean squares, and displayed degrees of freedom are uncorrected.',
        'Greenhouse–Geisser corrected p-values are primary; Huynh–Feldt results are supplementary. No formal sphericity test is performed.'
      ],
      diagnostics:{subjectCount,dfSubject,dfGroup:group.df1,dfGroupRow,dfCondition:condition.df1,dfConditionRow,dfInteraction:interaction.df1,dfInteractionRow}
    };
    return {
      ok:true,
      caption:mainTable.caption,
      section:'summary',
      table:mainTable,
      correctionTable:buildRowRandomCorrectionTable(repeatedMeasures),
      repeatedMeasures
    };
  }

  function analyzeNestedRepeatedTwoWay(data){
    const groupsCount = Math.trunc(Number(data?.groupsCount) || 0);
    const conditionsCount = Math.trunc(Number(data?.conditionsCount) || 0);
    const rows = Array.isArray(data?.rows) ? data.rows : [];
    if(groupsCount < 2 || conditionsCount !== 2){
      return { ok: false, message: 'The nested repeated-measures ANOVA requires at least two independent groups and exactly two repeated conditions.' };
    }
    if(Number(data?.partialRowsSkipped || 0) > 0 || rows.length < 2 || Number(data?.rowsWithData || rows.length) !== rows.length){
      return { ok: false, message: 'The nested repeated-measures ANOVA requires complete data with the same number of subjects in every group.' };
    }
    const observations = Array.from({ length: groupsCount }, () => []);
    for(let rowIndex = 0; rowIndex < rows.length; rowIndex++){
      const row = rows[rowIndex];
      if(!Array.isArray(row) || row.length < groupsCount){
        return { ok: false, message: 'Grouped data are incomplete for the nested repeated-measures ANOVA.' };
      }
      for(let groupIndex = 0; groupIndex < groupsCount; groupIndex++){
        const cell = row[groupIndex];
        if(!Array.isArray(cell) || cell.length !== 2 || !Number.isFinite(Number(cell[0])) || !Number.isFinite(Number(cell[1]))){
          return { ok: false, message: 'Every subject must have numeric observations for both conditions in every group.' };
        }
        observations[groupIndex].push([Number(cell[0]), Number(cell[1])]);
      }
    }
    const subjectsPerGroup = rows.length;
    if(observations.some(group => group.length !== subjectsPerGroup)){
      return { ok: false, message: 'The nested repeated-measures ANOVA requires equal subject counts across groups.' };
    }
    const observationCount = groupsCount * subjectsPerGroup * conditionsCount;
    const grandMean = observations.flat(2).reduce((sum, value) => sum + value, 0) / observationCount;
    const centered = observations.map(group => group.map(pair => pair.map(value => value - grandMean)));
    const subjectMeansByGroup = centered.map(group => group.map(pair => (pair[0] + pair[1]) / 2));
    const groupMeans = subjectMeansByGroup.map(values => values.reduce((sum, value) => sum + value, 0) / subjectsPerGroup);
    const groupMeanGrand = groupMeans.reduce((sum, value) => sum + value, 0) / groupsCount;
    const ssGroup = conditionsCount * subjectsPerGroup * groupMeans.reduce((sum, value) => sum + ((value - groupMeanGrand) ** 2), 0);
    let ssSubjectsWithinGroup = 0;
    for(let groupIndex = 0; groupIndex < groupsCount; groupIndex++){
      subjectMeansByGroup[groupIndex].forEach(value => {
        ssSubjectsWithinGroup += conditionsCount * ((value - groupMeans[groupIndex]) ** 2);
      });
    }
    const differencesByGroup = centered.map(group => group.map(pair => pair[1] - pair[0]));
    const groupDifferences = differencesByGroup.map(values => values.reduce((sum, value) => sum + value, 0) / subjectsPerGroup);
    const meanDifference = groupDifferences.reduce((sum, value) => sum + value, 0) / groupsCount;
    const totalSubjects = groupsCount * subjectsPerGroup;
    const ssCondition = totalSubjects * (meanDifference ** 2) / conditionsCount;
    const ssInteraction = subjectsPerGroup * groupDifferences.reduce((sum, value) => sum + ((value - meanDifference) ** 2), 0) / conditionsCount;
    let ssSubjectCondition = 0;
    differencesByGroup.forEach((values, groupIndex) => {
      values.forEach(value => {
        ssSubjectCondition += ((value - groupDifferences[groupIndex]) ** 2) / conditionsCount;
      });
    });
    const centeredTotal = centered.flat(2).reduce((sum, value) => sum + value ** 2, 0);
    const errorTolerance = Number.EPSILON * Math.max(centeredTotal, Number.MIN_VALUE) * 64;
    if(!Number.isFinite(ssSubjectsWithinGroup) || !Number.isFinite(ssSubjectCondition)
      || ssSubjectsWithinGroup <= errorTolerance || ssSubjectCondition <= errorTolerance){
      return { ok: false, message: 'The nested repeated-measures model is not estimable because a required subject-level error term has zero or numerically negligible variance.' };
    }
    const dfGroup = groupsCount - 1;
    const dfSubject = groupsCount * (subjectsPerGroup - 1);
    const dfCondition = 1;
    const dfInteraction = groupsCount - 1;
    const dfSubjectCondition = groupsCount * (subjectsPerGroup - 1);
    const msGroup = ssGroup / dfGroup;
    const msSubject = ssSubjectsWithinGroup / dfSubject;
    const msCondition = ssCondition / dfCondition;
    const msInteraction = ssInteraction / dfInteraction;
    const msSubjectCondition = ssSubjectCondition / dfSubjectCondition;
    const fGroup = msSubject > 0 ? msGroup / msSubject : NaN;
    const fCondition = msSubjectCondition > 0 ? msCondition / msSubjectCondition : NaN;
    const fInteraction = msSubjectCondition > 0 ? msInteraction / msSubjectCondition : NaN;
    const pGroup = Number.isFinite(fGroup) ? fUpperTailPValue(fGroup, dfGroup, dfSubject) : NaN;
    const pCondition = Number.isFinite(fCondition) ? fUpperTailPValue(fCondition, dfCondition, dfSubjectCondition) : NaN;
    const pInteraction = Number.isFinite(fInteraction) ? fUpperTailPValue(fInteraction, dfInteraction, dfSubjectCondition) : NaN;
    return {
      ok: true,
      caption: 'Two-way mixed ANOVA (subjects nested within groups)',
      section: 'summary',
      columns: [
        { key: 'source', label: 'Source', align: 'left' },
        { key: 'df', label: 'df', align: 'right' },
        { key: 'ss', label: 'SS', align: 'right' },
        { key: 'ms', label: 'MS', align: 'right' },
        { key: 'f', label: 'F', align: 'right' },
        { key: 'p', label: 'p-value', align: 'right', inferenceRole: 'overall' },
        { key: 'etaP2', label: 'ηp²', align: 'right' }
      ],
      rows: [
        { source: 'Group', df: String(dfGroup), ss: formatStatNumber(ssGroup), ms: formatStatNumber(msGroup), f: formatStatNumber(fGroup), p: createPValueCell(pGroup), etaP2: formatStatNumber(computePartialEtaSquared(ssGroup, ssSubjectsWithinGroup)) },
        { source: 'Condition', df: String(dfCondition), ss: formatStatNumber(ssCondition), ms: formatStatNumber(msCondition), f: formatStatNumber(fCondition), p: createPValueCell(pCondition), etaP2: formatStatNumber(computePartialEtaSquared(ssCondition, ssSubjectCondition)) },
        { source: 'Group × Condition', df: String(dfInteraction), ss: formatStatNumber(ssInteraction), ms: formatStatNumber(msInteraction), f: formatStatNumber(fInteraction), p: createPValueCell(pInteraction), etaP2: formatStatNumber(computePartialEtaSquared(ssInteraction, ssSubjectCondition)) },
        { source: 'Subjects within Group', df: String(dfSubject), ss: formatStatNumber(ssSubjectsWithinGroup), ms: formatStatNumber(msSubject), f: '—', p: '—', etaP2: '—' },
        { source: 'Subjects within Group × Condition', df: String(dfSubjectCondition), ss: formatStatNumber(ssSubjectCondition), ms: formatStatNumber(msSubjectCondition), f: '—', p: '—', etaP2: '—' }
      ],
      options: { fileName: 'box-nested-repeated-two-way', contextLabel: 'box-grouped-nested-repeated-two-way' },
      footnotes: [
        'Subjects are independent between groups and measured in both conditions; rows with the same position in different groups are not paired.',
        'Group is tested against Subjects within Group. Condition and Group × Condition are tested against Subjects within Group × Condition.',
        'This complete, balanced two-condition ANOVA assumes independent subjects, approximately normal residuals, and comparable group-level residual variances for subject means and within-subject differences. With two conditions, sphericity is automatic.'
      ],
      diagnostics: {
        groupsCount,
        conditionsCount,
        subjectsPerGroup,
        dfGroup,
        dfSubject,
        dfCondition,
        dfInteraction,
        dfSubjectCondition,
        ssGroup,
        ssSubjectsWithinGroup,
        ssCondition,
        ssInteraction,
        ssSubjectCondition,
        fGroup,
        fCondition,
        fInteraction,
        pGroup,
        pCondition,
        pInteraction
      }
    };
  }

  function analyzeThreeWayAnova(data){
    const base = collectGroupedMomentInfo(data);
    if(!base.ok){
      return { ok: false, message: base.message };
    }
    const jStatLib = global.jStat;
    if(!jStatLib){
      return { ok: false, message: 'Statistics unavailable (jStat missing).' };
    }
    const { I, J, K, meanByGroup, meanByCondition, subjectMeans, asMeans, bsMeans, grandMean, cellMeans, ssa, ssb, ssab, sstotal } = base;
    if(I < 2 || J < 2 || K < 2){
      return { ok: false, message: 'Three-way ANOVA requires at least two groups, two conditions, and two rows.' };
    }
    let ssc = 0;
    for(let k = 0; k < K; k++){
      ssc += Math.pow(subjectMeans[k] - grandMean, 2);
    }
    ssc *= I * J;
    let ssac = 0;
    for(let i = 0; i < I; i++){
      for(let k = 0; k < K; k++){
        const term = asMeans[i][k] - meanByGroup[i] - subjectMeans[k] + grandMean;
        ssac += Math.pow(term, 2);
      }
    }
    ssac *= J;
    let ssbc = 0;
    for(let j = 0; j < J; j++){
      for(let k = 0; k < K; k++){
        const term = bsMeans[j][k] - meanByCondition[j] - subjectMeans[k] + grandMean;
        ssbc += Math.pow(term, 2);
      }
    }
    ssbc *= I;
    let ssabc = 0;
    for(let i = 0; i < I; i++){
      for(let j = 0; j < J; j++){
        for(let k = 0; k < K; k++){
          const value = data.rows[k][i][j];
          const abMean = cellMeans[i][j];
          const acMean = asMeans[i][k];
          const bcMean = bsMeans[j][k];
          const term = value - abMean - acMean - bcMean + meanByGroup[i] + meanByCondition[j] + subjectMeans[k] - grandMean;
          ssabc += Math.pow(term, 2);
        }
      }
    }
    const residual = sstotal - (ssa + ssb + ssc + ssab + ssac + ssbc + ssabc);
    const dfA = I - 1;
    const dfB = J - 1;
    const dfC = K - 1;
    const dfAB = (I - 1) * (J - 1);
    const dfAC = (I - 1) * (K - 1);
    const dfBC = (J - 1) * (K - 1);
    const dfABC = (I - 1) * (J - 1) * (K - 1);
    if(dfABC <= 0){
      return { ok: false, message: 'Three-way ANOVA requires at least two rows to estimate interaction variance.' };
    }
    const msabc = ssabc / dfABC;
    const msa = ssa / dfA;
    const msb = ssb / dfB;
    const msc = ssc / dfC;
    const msab = ssab / dfAB;
    const msac = ssac / dfAC;
    const msbc = ssbc / dfBC;
    const fA = msabc > 0 ? msa / msabc : NaN;
    const fB = msabc > 0 ? msb / msabc : NaN;
    const fC = msabc > 0 ? msc / msabc : NaN;
    const fAB = msabc > 0 ? msab / msabc : NaN;
    const fAC = msabc > 0 ? msac / msabc : NaN;
    const fBC = msabc > 0 ? msbc / msabc : NaN;
    const pA = Number.isFinite(fA) ? fUpperTailPValue(fA, dfA, dfABC) : NaN;
    const pB = Number.isFinite(fB) ? fUpperTailPValue(fB, dfB, dfABC) : NaN;
    const pC = Number.isFinite(fC) ? fUpperTailPValue(fC, dfC, dfABC) : NaN;
    const pAB = Number.isFinite(fAB) ? fUpperTailPValue(fAB, dfAB, dfABC) : NaN;
    const pAC = Number.isFinite(fAC) ? fUpperTailPValue(fAC, dfAC, dfABC) : NaN;
    const pBC = Number.isFinite(fBC) ? fUpperTailPValue(fBC, dfBC, dfABC) : NaN;
    return {
      ok: true,
      caption: 'Unreplicated three-factor ANOVA (ABC interaction used as error)',
      section: 'summary',
      columns: [
        { key: 'source', label: 'Source', align: 'left' },
        { key: 'df', label: 'df', align: 'right' },
        { key: 'ss', label: 'SS', align: 'right' },
        { key: 'ms', label: 'MS', align: 'right' },
        { key: 'f', label: 'F', align: 'right' },
        { key: 'p', label: 'p-value', align: 'right', inferenceRole: 'overall' }
      ],
      rows: [
        { source: 'Group', df: String(dfA), ss: formatStatNumber(ssa), ms: formatStatNumber(msa), f: formatStatNumber(fA), p: createPValueCell(pA) },
        { source: 'Condition', df: String(dfB), ss: formatStatNumber(ssb), ms: formatStatNumber(msb), f: formatStatNumber(fB), p: createPValueCell(pB) },
        { source: 'Row', df: String(dfC), ss: formatStatNumber(ssc), ms: formatStatNumber(msc), f: formatStatNumber(fC), p: createPValueCell(pC) },
        { source: 'Group × Condition', df: String(dfAB), ss: formatStatNumber(ssab), ms: formatStatNumber(msab), f: formatStatNumber(fAB), p: createPValueCell(pAB) },
        { source: 'Group × Row', df: String(dfAC), ss: formatStatNumber(ssac), ms: formatStatNumber(msac), f: formatStatNumber(fAC), p: createPValueCell(pAC) },
        { source: 'Condition × Row', df: String(dfBC), ss: formatStatNumber(ssbc), ms: formatStatNumber(msbc), f: formatStatNumber(fBC), p: createPValueCell(pBC) },
        { source: 'Group × Condition × Row', df: String(dfABC), ss: formatStatNumber(ssabc), ms: formatStatNumber(msabc), f: '-', p: '-' },
        { source: 'Residual', df: '-', ss: formatStatNumber(residual), ms: '-', f: '-', p: '-' }
      ],
      options: { fileName: 'box-three-way-anova', contextLabel: 'box-grouped-anova3' },
      footnotes: ['Highest-order interaction is used as the error term for F-tests.'],
      diagnostics: { dfA, dfB, dfC, dfAB, dfAC, dfBC, dfABC }
    };
  }



  function analyzeRowWiseTTests(data, correctionMethod){
    const jStatLib = global.jStat;
    if(!jStatLib){
      return { ok: false, message: 'Statistics unavailable (jStat missing).' };
    }
    if(data.groupsCount < 2){
      return { ok: false, message: 'Row-wise t-tests require at least two groups.' };
    }
    const entered=data.inputKind==='summary';
    const validation=entered ? validateGroupedSummary(data) : null;
    if(validation && !validation.ok) return validation;
    const cells=entered ? data.cellMoments : data.cellData;
    const conditionLabels = data.conditionLabels;
    const tests = [];
    for(let condIdx = 0; condIdx < data.conditionsCount; condIdx++){
      for(let gA = 0; gA < data.groupsCount; gA++){
        for(let gB = gA + 1; gB < data.groupsCount; gB++){
          const sampleA = cells[gA][condIdx];
          const sampleB = cells[gB][condIdx];
          if(!entered && (sampleA.length < 2 || sampleB.length < 2)){
            continue;
          }
          const result = tTest(sampleA, sampleB);
          if(entered && !isValidProbability(result.p)) return {ok:false,message:'A per-condition Welch test could not be estimated from the entered summaries.'};
          tests.push({
            cellA:gA*data.conditionsCount+condIdx,cellB:gB*data.conditionsCount+condIdx,
            condition: conditionLabels[condIdx] || `Condition ${condIdx + 1}`,
            groupA: data.groupLabels[gA],
            groupB: data.groupLabels[gB],
            t: result.t,
            df: result.df,
            p: result.p
          });
        }
      }
    }
    if(!tests.length){
      return { ok: false, message: 'Not enough replicates to compute row-wise t-tests.' };
    }
    const m = tests.length;
    const comparisonCorrection = resolveEffectiveComparisonCorrection(tests.map(test => test.p), correctionMethod);
    comparisonCorrection.adjustedValues.forEach((adj, idx) => {
      tests[idx].padjust = Number.isFinite(adj) ? adj : tests[idx].p;
    });
    const correctionMeta = comparisonCorrection.correctionMeta;
    const showAdjustedP = comparisonCorrection.hasAdjustment;
    return {
      ok: true,
      caption: 'Row-wise t-tests',
      section: 'comparisons',
      columns: [
        { key: 'condition', label: 'Condition', align: 'left' },
        { key: 'comparison', label: 'Comparison', align: 'left' },
        { key: 't', label: 't', align: 'right' },
        { key: 'df', label: 'df', align: 'right' },
        { key: 'p', label: 'p-value', align: 'right', inferenceRole: showAdjustedP ? 'raw' : 'comparison' },
        ...(showAdjustedP ? [{ key: 'padjust', label: formatAdjustedPLabel(comparisonCorrection.effectiveMethod, correctionMeta), align: 'right', inferenceRole: 'comparison' }] : [])
      ],
      rows: tests.map(test => ({
        cellA:test.cellA,cellB:test.cellB,decisionP:test.padjust,
        condition: test.condition,
        comparison: `${test.groupA} vs ${test.groupB}`,
        t: formatStatNumber(test.t),
        df: Number.isFinite(test.df) ? formatStatNumber(test.df, 2) : '-',
        p: createPValueCell(test.p),
        ...(showAdjustedP ? { padjust: createPValueCell(test.padjust) } : {})
      })),
      options: { fileName: 'box-rowwise-ttest', contextLabel: 'box-grouped-ttests' },
      footnotes: showAdjustedP && correctionMeta.footnote ? [correctionMeta.footnote] : [],
      correctionCount: m,
      effectiveComparisonMethod: comparisonCorrection.effectiveMethod
    };
  }
  function prepareLognormalGroups(groups, label){
    const transformed=[];
    for(const group of (Array.isArray(groups)?groups:[])){
      const values=normalizeFiniteSample(group);
      if(values.some(value=>!(value>0))){
        return { ok:false,message:`${label || 'Lognormal analysis'} requires strictly positive values in every selected group.`,groups:[] };
      }
      transformed.push(values.map(Math.log));
    }
    return { ok:true,message:null,groups:transformed };
  }

  function computeLognormalRepeatedMeasuresAnova(groups, options = {}) {
    const aligned = alignCompleteRows(groups, options.rowIndicesByGroup);
    const prepared = prepareLognormalGroups(aligned.groups, 'Lognormal repeated-measures ANOVA');
    if (!prepared.ok) {
      return {
        ok: false,
        available: false,
        message: prepared.message,
        subjectCount: aligned.rows.length,
        excludedRows: aligned.excludedRows
      };
    }
    const result = computeRepeatedMeasuresAnova(prepared.groups);
    if (!result.ok) {
      return {
        ...result,
        method: 'lognormalRepeatedMeasuresAnova',
        analysisScale: 'log',
        subjectCount: aligned.rows.length,
        excludedRows: aligned.excludedRows
      };
    }
    if (result.available !== false && !Number.isFinite(result.ggP)) {
      return {
        ok: false,
        available: false,
        message: 'Greenhouse–Geisser corrected inference could not be estimated for this lognormal repeated-measures design.',
        method: 'lognormalRepeatedMeasuresAnova',
        analysisScale: 'log',
        subjectCount: aligned.rows.length,
        excludedRows: aligned.excludedRows
      };
    }
    return {
      ...result,
      method: 'lognormalRepeatedMeasuresAnova',
      analysisScale: 'log',
      reportingScale: 'geometric-mean-ratio',
      subjectCount: aligned.rows.length,
      excludedRows: aligned.excludedRows,
      geometricMeans: prepared.groups.map(group => Math.exp(mean(group)))
    };
  }

  function backTransformLogPair(pair){
    if(!pair || typeof pair!=='object'){
      return pair;
    }
    const next={...pair,differenceScale:'ratio'};
    if(Number.isFinite(pair.diff)){
      next.diff=Math.exp(pair.diff);
    }
    if(Number.isFinite(pair.ciLow)){
      next.ciLow=Math.exp(pair.ciLow);
    }
    if(Number.isFinite(pair.ciHigh)){
      next.ciHigh=Math.exp(pair.ciHigh);
    }
    return next;
  }

  function normalizePostHocResultScale(result, lognormal){
    if(!lognormal || !result || !Array.isArray(result.pairs)){
      return result;
    }
    return {
      ...result,
      pairs:result.pairs.map(backTransformLogPair),
      footnote:[result.footnote,'Differences and confidence intervals are back-transformed to geometric-mean ratios.'].filter(Boolean).join(' ')
    };
  }

  function mapBoxPostHocPairs(sourcePairs, context = {}){
    const indices = Array.isArray(context.indices) ? context.indices : [];
    const groups = Array.isArray(context.groups) ? context.groups : [];
    const labels = Array.isArray(context.labels) ? context.labels : [];
    const paramEffectMeta = context.paramEffectMeta;
    const nonParamEffectMeta = context.nonParamEffectMeta;
    const statKey = context.statKey || 'stat';
    const statName = context.statName || statKey;
    const pKey = context.pKey || 'p';
    const adjPKey = context.adjPKey || pKey;
    const method = context.method || 'postHoc';
    const paired = context.paired === true;
    return (Array.isArray(sourcePairs) ? sourcePairs : []).map(pair => {
      const ai = indices[pair.i];
      const bi = indices[pair.j];
      const effectMetrics = computeEffectSizeMetrics(groups[pair.i], groups[pair.j], { paired });
      return {
        a: pair.i,
        b: pair.j,
        ai,
        bi,
        p: pair[pKey],
        adjP: pair[adjPKey],
        stat: pair[statKey],
        statName,
        df: Number.isFinite(pair.df) ? pair.df : null,
        ...(Number.isFinite(pair.calibrationDf) ? { calibrationDf:pair.calibrationDf } : {}),
        diff: pair.diff,
        ciLow: pair.ciLow,
        ciHigh: pair.ciHigh,
        differenceScale: pair.differenceScale || 'difference',
        labelA: labels[pair.i],
        labelB: labels[pair.j],
        effects: effectMetrics,
        ...buildEffectCells(effectMetrics, paramEffectMeta, nonParamEffectMeta),
        method
      };
    });
  }

  const SINGLE_TEST_META = Object.freeze({
    oneSampleT:{ label:'One-sample t test', family:'parametric', variant:'classic' },
    oneSampleWilcoxon:{ label:'Wilcoxon signed-rank test', family:'nonparametric', variant:'wilcoxonSignedRank' },
    pairedT:{ label:'Paired t-test', family:'parametric', variant:'classic' },
    ratioT:{ label:'Ratio t-test', family:'parametric', variant:'ratioT' },
    studentT:{ label:'Unpaired t-test', family:'parametric', variant:'classic' },
    welchT:{ label:'Welch t-test', family:'parametric', variant:'welch' },
    lognormalT:{ label:'Lognormal t-test', family:'parametric', variant:'lognormalClassic' },
    lognormalWelchT:{ label:"Lognormal Welch's t-test", family:'parametric', variant:'lognormalWelch' },
    mannWhitney:{ label:'Mann-Whitney test', family:'nonparametric', variant:'mannWhitney' },
    kolmogorovSmirnov:{ label:'Kolmogorov-Smirnov test', family:'nonparametric', variant:'kolmogorovSmirnov' },
    wilcoxonSignedRank:{ label:'Wilcoxon signed-rank test', family:'nonparametric', variant:'wilcoxonSignedRank' },
    oneWayAnova:{ label:'One-way ANOVA', family:'parametric', variant:'classic' },
    welchAnova:{ label:'Welch ANOVA', family:'parametric', variant:'welch' },
    brownForsytheAnova:{ label:'Brown–Forsythe ANOVA', family:'parametric', variant:'brownForsythe' },
    lognormalAnova:{ label:'Lognormal one-way ANOVA', family:'parametric', variant:'lognormalClassic' },
    lognormalWelchAnova:{ label:'Lognormal Welch ANOVA', family:'parametric', variant:'lognormalWelch' },
    repeatedMeasuresAnova:{ label:'Repeated-measures ANOVA', family:'parametric', variant:'classic' },
    lognormalRepeatedMeasuresAnova:{ label:'Lognormal repeated-measures ANOVA', family:'parametric', variant:'lognormalClassic' },
    kruskalWallis:{ label:'Kruskal–Wallis test', family:'nonparametric', variant:'kruskalWallis' },
    friedman:{ label:'Friedman test', family:'nonparametric', variant:'friedman' }
  });

  function resolveSingleAnalysisPlan(payload,groupCount){
    const mode=payload.statsMode || 'all';
    const family=payload.statsTest==='nonparametric' ? 'nonparametric' : 'parametric';
    const paired=mode==='oneSample' ? false : !!payload.statsPaired;
    const pairwise=mode==='reference' || mode==='custom' || groupCount<=2;
    const requested=family==='parametric'
      ? String(payload.statsParametricVariant || 'classic')
      : String(payload.statsNonParametricVariant || (paired ? (pairwise?'wilcoxonSignedRank':'friedman') : (pairwise?'mannWhitney':'kruskalWallis')));
    let id=null;
    if(mode==='oneSample'){
      id=family==='parametric' ? 'oneSampleT' : 'oneSampleWilcoxon';
    }else if(pairwise){
      if(family==='parametric' && paired){
        id=requested==='ratioT' ? 'ratioT' : requested==='classic' ? 'pairedT' : null;
      }else if(family==='parametric'){
        id=requested==='classic' ? 'studentT'
          : requested==='welch' ? 'welchT'
          : requested==='lognormalClassic' ? 'lognormalT'
          : requested==='lognormalWelch' ? 'lognormalWelchT'
          : null;
      }else if(paired){
        id=requested==='wilcoxonSignedRank' ? 'wilcoxonSignedRank' : null;
      }else{
        id=requested==='kolmogorovSmirnov' ? 'kolmogorovSmirnov'
          : requested==='mannWhitney' ? 'mannWhitney'
          : null;
      }
    }else if(family==='parametric' && paired){
      id=requested==='classic' ? 'repeatedMeasuresAnova'
        : requested==='lognormalClassic' ? 'lognormalRepeatedMeasuresAnova'
          : null;
    }else if(family==='parametric'){
      id=requested==='classic' ? 'oneWayAnova'
        : requested==='welch' ? 'welchAnova'
        : requested==='brownForsythe' ? 'brownForsytheAnova'
        : requested==='lognormalClassic' ? 'lognormalAnova'
        : requested==='lognormalWelch' ? 'lognormalWelchAnova'
        : null;
    }else if(paired){
      id=requested==='friedman' ? 'friedman' : null;
    }else{
      id=requested==='kruskalWallis' ? 'kruskalWallis' : null;
    }
    if(!id){
      return { ok:false,message:`The selected test (${requested}) is not valid for the current ${paired?'paired':'independent'} ${pairwise?'pairwise':'multi-group'} design. Choose an available test explicitly.` };
    }
    const meta=SINGLE_TEST_META[id];
    const options={
      alternative:sanitizeStatsAlternative(payload.statsAlternative),
      ciAlternative:payload.statsCiAlternative == null ? null : sanitizeStatsAlternative(payload.statsCiAlternative),
      ciLevel:sanitizeStatsCiLevel(payload.statsCiLevel,0.95),
      resamplingMode:sanitizeResamplingMode(payload.statsResamplingMode),
      iterations:sanitizeMonteCarloIterations(payload.statsMonteCarloIterations,10000),
      seed:sanitizeStatsSeed(payload.statsSeed,1337)
    };
    let pairTest=null;
    if(id==='pairedT') pairTest=(a,b)=>tTestPaired(a,b,options);
    else if(id==='ratioT') pairTest=(a,b)=>ratioTTest(a,b,options);
    else if(id==='studentT') pairTest=(a,b)=>tTestEqualVariance(a,b,options);
    else if(id==='welchT') pairTest=(a,b)=>tTest(a,b,options);
    else if(id==='lognormalT') pairTest=(a,b)=>lognormalTTestEqualVariance(a,b,options);
    else if(id==='lognormalWelchT') pairTest=(a,b)=>lognormalWelchTTest(a,b,options);
    else if(id==='mannWhitney') pairTest=(a,b)=>mannWhitney(a,b,options);
    else if(id==='kolmogorovSmirnov') pairTest=(a,b)=>kolmogorovSmirnovTwoSample(a,b,options);
    else if(id==='wilcoxonSignedRank') pairTest=(a,b)=>wilcoxonSignedRank(a,b,options);
    else if(id==='oneWayAnova') pairTest=(a,b)=>tTestEqualVariance(a,b,options);
    else if(id==='welchAnova' || id==='brownForsytheAnova') pairTest=(a,b)=>tTest(a,b,options);
    else if(id==='lognormalAnova') pairTest=(a,b)=>lognormalTTestEqualVariance(a,b,options);
    else if(id==='lognormalWelchAnova') pairTest=(a,b)=>lognormalWelchTTest(a,b,options);
    else if(id==='repeatedMeasuresAnova') pairTest=(a,b)=>tTestPaired(a,b,options);
    else if(id==='lognormalRepeatedMeasuresAnova') pairTest=(a,b)=>ratioTTest(a,b,options);
    else if(id==='kruskalWallis') pairTest=(a,b)=>mannWhitney(a,b,options);
    else if(id==='friedman') pairTest=(a,b)=>wilcoxonSignedRank(a,b,options);
    const lognormal=id==='ratioT'||id==='lognormalT'||id==='lognormalWelchT'
      || id==='lognormalAnova'||id==='lognormalWelchAnova'||id==='lognormalRepeatedMeasuresAnova';
    return { ok:true,id,label:meta.label,family,variant:meta.variant,paired,pairwise,options,pairTest,lognormal };
  }

  const INTRINSIC_COMPARISON_LABELS=Object.freeze({
    tukey:'Tukey HSD',
    'games-howell':'Games–Howell',
    'tamhane-t2':'Tamhane T2',
    nemenyi:'Nemenyi',
    'dunnett-test':'Dunnett',
    'dunnett-t3-test':'Dunnett T3',
    'dunnett-paired':POST_HOC_META.pairedDunnett.label,
    'paired-max-t':POST_HOC_META.pairedMaxT.label,
    'dunnett-t3-reference':'Dunnett T3 (versus control)',
    dunnett:'Pooled t + Sidak versus control',
    'dunnett-t3':'Welch + Sidak versus control'
  });

  function formatInferenceMethodLabel(method){
    const normalized=String(method || 'none').trim().toLowerCase();
    if(normalized==='none') return '';
    if(normalized==='bh') return 'Benjamini-Hochberg';
    if(normalized==='by') return 'Benjamini-Yekutieli';
    if(INTRINSIC_COMPARISON_LABELS[normalized]) return INTRINSIC_COMPARISON_LABELS[normalized];
    const correctionMeta=resolveCorrectionMeta(normalized,2);
    if(correctionMeta?.label && correctionMeta.key===normalized){
      return correctionMeta.label;
    }
    return normalized.split('-').map(part=>part ? `${part.charAt(0).toUpperCase()}${part.slice(1)}` : '').join(' ');
  }

  function describeInferenceSnapshot(snapshot){
    const parts=[];
    const overall=snapshot?.overall;
    const comparisons=snapshot?.comparisons;
    if(overall && Number.isFinite(Number(overall.level))){
      parts.push(`Overall-test decisions used α = ${formatStatNumber(Number(overall.level),4).replace(/0+$/,'').replace(/\.$/,'')}.`);
    }
    if(comparisons && Number.isFinite(Number(comparisons.level))){
      const level=formatStatNumber(Number(comparisons.level),4).replace(/0+$/,'').replace(/\.$/,'');
      const methodLabel=formatInferenceMethodLabel(comparisons.method);
      if(comparisons.criterion==='fdr'){
        parts.push(`${methodLabel || 'FDR-controlled'} pairwise discoveries used target FDR = ${level}.`);
      }else if(comparisons.errorControl==='fwer'){
        parts.push(`${methodLabel || 'Multiplicity-adjusted'} pairwise decisions used family-wise α = ${level}.`);
      }else{
        parts.push(`Pairwise decisions used α = ${level}.`);
      }
    }
    return parts;
  }

  function buildBoxStatsReport(model,payload){
    const analysis=model?.analysis || {};
    const overallAnalysis=model?.overall && model?.omnibusAnalysis ? model.omnibusAnalysis : null;
    const primaryAnalysis=overallAnalysis || analysis;
    const isLognormalRepeatedMeasures=primaryAnalysis.id==='lognormalRepeatedMeasuresAnova';
    const selectedLabels=(Array.isArray(payload.selection)?payload.selection:[]).map(item=>item?.label).filter(Boolean);
    const selectedGroupCount=selectedLabels.length || Number(model?.groupCount) || 0;
    const inferenceSnapshot=normalizeEffectiveInferenceSnapshot(payload,model);
    const correctionCount=Number(model?.correctionCount)||0;
    const effectiveComparisonMethod=String(model?.effectiveComparisonMethod || inferenceSnapshot?.comparisons?.method || 'none');
    const effectiveSpec=model?.effectiveAnalysisSpec || {};
    const ciLevel=Number.isFinite(Number(effectiveSpec.ciLevel))
      ? Number(effectiveSpec.ciLevel)
      : sanitizeStatsCiLevel(payload.statsCiLevel,0.95);
    const ciLevelPercent=Math.round(ciLevel*100);
    const alpha=Number.isFinite(Number(effectiveSpec.alpha))
      ? Number(effectiveSpec.alpha)
      : sanitizeStatsAlpha(payload.statsAlpha,0.05);
    const alphaText=formatStatNumber(alpha,4).replace(/0+$/,'').replace(/\.$/,'');
    const ciTailDescription=effectiveSpec.ciAlternative
      && effectiveSpec.ciAlternative!==effectiveSpec.effectiveAlternative
      ? `Confidence interval tails were ${effectiveSpec.ciAlternative}, independently of the ${effectiveSpec.effectiveAlternative} hypothesis alternative.`
      : null;
    const ciDescription=effectiveSpec.ciType==='bonferroni-adjusted-marginal'
      ? `Reported ${ciLevelPercent}% family-wise confidence intervals used marginal t quantiles with Bonferroni-adjusted α across ${correctionCount} comparisons.`
      : effectiveSpec.ciType==='sidak-adjusted-marginal'
      ? `Reported ${ciLevelPercent}% family-wise confidence intervals used marginal t quantiles with Sidak-adjusted α across ${correctionCount} comparisons${effectiveSpec.effectivePostHoc==='dunnettT3'?'; Welch calibration is approximate':''}.`
      : effectiveSpec.ciType==='simultaneous'
      ? `Reported ${ciLevelPercent}% confidence intervals were simultaneous for the comparison family.`
      : effectiveSpec.ciType==='nominal' && effectiveSpec.effectivePostHoc==='anovaPooled'
        ? `Reported ${ciLevelPercent}% confidence intervals were nominal and were not adjusted for multiplicity.`
        : (Array.isArray(model?.pairs) && model.pairs.some(pair=>Number.isFinite(pair?.ciLow) || Number.isFinite(pair?.ciHigh))
          ? `Reported ${ciLevelPercent}% confidence intervals were nominal per-comparison intervals.`
          : null);
    const intrinsicMethods=INTRINSIC_COMPARISON_LABELS;
    let multiplicityDescription=null;
    if(correctionCount>1){
      if(intrinsicMethods[effectiveComparisonMethod]){
        multiplicityDescription=`P-values used intrinsic ${intrinsicMethods[effectiveComparisonMethod]} adjustment across ${correctionCount} comparisons (family-wise α = ${alphaText}).`;
      }else if(effectiveComparisonMethod!=='none'){
        const meta=resolveCorrectionMeta(effectiveComparisonMethod,correctionCount);
        const fdrCorrection=effectiveComparisonMethod==='bh' || effectiveComparisonMethod==='by';
        multiplicityDescription=fdrCorrection
          ? `P-values were adjusted across ${correctionCount} comparisons using ${meta.label}'s false-discovery-rate procedure (target FDR = ${alphaText}).`
          : `P-values were adjusted across ${correctionCount} comparisons using ${meta.label}'s procedure (family-wise α = ${alphaText}).`;
      }else{
        multiplicityDescription=`No multiplicity adjustment was applied across ${correctionCount} comparisons.`;
      }
    }else if(correctionCount===1){
      const configured=String(payload.statsCorrection || DEFAULT_CORRECTION);
      multiplicityDescription=configured==='none'
        ? 'The single comparison was unadjusted.'
        : `No multiplicity adjustment was needed for the single comparison; the configured ${resolveCorrectionMeta(configured,1).label} correction was not applied.`;
    }
    const outlierMode=String(model?.outlierAudit?.mode || sanitizeOutlierMode(payload.statsOutlierMode));
    const outlierDescription=outlierMode==='none'
      ? 'No statistical outlier screening was applied.'
      : outlierMode==='grubbs'
        ? `Single-outlier Grubbs screening used family α = ${formatStatNumber(resolveStatsOutlierAlpha(payload),3)}; independent samples use Bonferroni screening.`
        : outlierMode==='routTest'
          ? `ROUT constant-location screening used Q = ${formatStatNumber(resolveStatsOutlierQ(payload),3)} per sample, with at most 30% residual exclusions.`
          : `MAD + BH heuristic flags used score cutoff q = ${formatStatNumber(resolveStatsOutlierQ(payload),3)}; all observations were retained.`;
    const outlierNotes=Array.isArray(model?.outlierAudit?.notes)?model.outlierAudit.notes:[];
    const alternative=String(effectiveSpec.effectiveAlternative || sanitizeStatsAlternative(payload.statsAlternative));
    const varianceDescriptions={
      anovaResidualMSE:'the common residual mean square of the ANOVA',
      pairSpecificPooledVariance:'a separate pooled variance for each pair',
      pairSpecificPooledVarianceOnLogScale:'a separate pooled variance for each pair on the log scale',
      pairSpecificWelchVariance:'Welch standard errors with pair-specific Satterthwaite degrees of freedom',
      pairSpecificWelchVarianceOnLogScale:'Welch standard errors and pair-specific Satterthwaite degrees of freedom on the log scale',
      pairedLogRatioVariance:'the sample variance of paired within-subject log ratios',
      groupSampleVariances:'group-specific sample variances',
      pairedSubjectDifferenceVariance:'a separate within-subject difference SE for each contrast (matched observations)'
    };
    const degreesOfFreedomDescription=effectiveSpec.degreesOfFreedom!=null && Number.isFinite(Number(effectiveSpec.degreesOfFreedom))
      ? ` (df = ${formatStatNumber(Number(effectiveSpec.degreesOfFreedom),2)})`
      : Array.isArray(effectiveSpec.degreesOfFreedomByComparison)
        ? ` (pair-specific df: ${effectiveSpec.degreesOfFreedomByComparison.map(item=>`${item.comparison} = ${Number.isFinite(Number(item.df))?formatStatNumber(Number(item.df),2):'unavailable'}`).join('; ')})`
        : '';
    const pairwiseDescription=effectiveSpec.effectivePostHoc==='anovaPooled'
      ? `Pairwise comparisons used two-sided t-tests based on ${varianceDescriptions[effectiveSpec.varianceEstimator] || 'the common ANOVA residual mean square'}${degreesOfFreedomDescription}.`
      : effectiveSpec.pairwiseTest && correctionCount
        ? `Pairwise comparisons used ${effectiveSpec.pairwiseTest}${varianceDescriptions[effectiveSpec.varianceEstimator] ? ` with ${varianceDescriptions[effectiveSpec.varianceEstimator]}` : ''}${degreesOfFreedomDescription}.`
        : null;
    const lognormalRepeatedMeasuresDescription=isLognormalRepeatedMeasures
      ? 'Strictly positive observations were natural-log transformed internally. The omnibus test compares mean log outcomes, which is equivalent to testing equality of geometric means; paired contrasts are reported as geometric-mean ratios with nominal, unadjusted per-comparison confidence intervals. Pairwise p-values use the reported multiplicity correction. The univariate repeated-measures model uses complete aligned subjects and assumes approximately normal errors on the log scale; its uncorrected inference assumes sphericity of within-subject contrasts. Greenhouse–Geisser corrected degrees of freedom and p-values are primary for potential nonsphericity; Huynh–Feldt results are supplementary. This workflow does not fit a general covariance structure or perform a formal sphericity test.'
      : null;
    const resamplingMode=sanitizeResamplingMode(payload.statsResamplingMode);
    const resamplingDescription=analysis.family!=='nonparametric'
      ? null
      : resamplingMode==='exact'
        ? 'Rank-based p-values requested exact calibration when a tractable exact distribution was available; otherwise the method-specific approximation was used.'
        : resamplingMode==='monte-carlo'
          ? `Rank-based tests used Monte Carlo calibration (${sanitizeMonteCarloIterations(payload.statsMonteCarloIterations,10000)} iterations).`
          : resamplingMode==='asymptotic'
            ? 'Rank-based tests used asymptotic p-values unless an exact distribution was built into the test.'
          : 'Rank-based tests used automatic calibration: exact when tractable, otherwise Monte Carlo or asymptotic methods as appropriate.';
    const configuredCorrection=String(payload.statsCorrection || DEFAULT_CORRECTION);
    const configuredCorrectionDescription=correctionCount>1 && intrinsicMethods[effectiveComparisonMethod]
      && String(resolveCorrectionMeta(configuredCorrection,correctionCount).key)!==effectiveComparisonMethod
      ? ` The configured ${resolveCorrectionMeta(configuredCorrection,correctionCount).label} correction was not applied because ${intrinsicMethods[effectiveComparisonMethod]} supplies intrinsic adjustment.`
      : '';
    // Intrinsic post-hoc calibrations must be reported by their actual
    // method, never as a fallback Bonferroni adjustment. The additional
    // distribution assumptions are part of the shared Graphitix inference.
    const t3CalibrationNote='Dunnett T3 uses approximate studentized-maximum-modulus calibration with nearest-integer Welch degrees of freedom for multiple contrasts; unadjusted Welch probabilities retain fractional degrees of freedom.';
    const intrinsicCalibrationNotes={
      'dunnett-paired':'Matched Dunnett calibration uses fixed 0.5 correlation and is an approximation; general covariance is not estimated and family-wise coverage is not guaranteed under nonsphericity.',
      'paired-max-t':'Matched max-T uses Gaussian plug-in calibration of joint paired-difference t statistics, with estimated contrast correlation and separate random denominators. Finite-sample family-wise inference is approximate.',
      'dunnett-t3-reference':t3CalibrationNote,
      'dunnett-t3-test':t3CalibrationNote
    };
    const methods=[
      `${primaryAnalysis.label || 'Statistical analysis'} was performed on ${selectedGroupCount} selected ${selectedGroupCount === 1 ? 'group' : 'groups'}.`,
      payload.inputKind==='summary' ? 'Inference used entered arithmetic means, sample variances (SD or SEM with N), and sample sizes directly. No observations were reconstructed. Independence and distributional assumptions cannot be verified from these summaries.' : null,
      overallAnalysis && model?.pairs?.length
        ? `Follow-up contrasts used ${POST_HOC_META[effectiveSpec.effectivePostHoc]?.label || 'the selected post-hoc procedure'}.`
        : null,
      payload.statsMode === 'oneSample'
        ? 'Each selected group was compared against the specified null value (one-sample design).'
        : `The analysis used ${analysis.paired ? 'a paired' : 'an independent'} design.`,
      lognormalRepeatedMeasuresDescription,
      model?.overall?.method==='rmAnova'
        ? model.overall.primaryCorrection==='greenhouse-geisser'
          ? 'Greenhouse–Geisser corrected degrees of freedom and p-values were used as the primary repeated-measures inference; uncorrected and Huynh–Feldt results are supplementary.'
          : model.overall.primaryCorrection==='huynh-feldt'
            ? 'Huynh–Feldt corrected degrees of freedom and p-values were used as the primary repeated-measures inference; uncorrected and Greenhouse–Geisser results are supplementary.'
            : 'The uncorrected repeated-measures F-test was primary (sphericity assumed); Greenhouse–Geisser and Huynh–Feldt results are supplementary.'
        : null,
      model?.overall ? `The omnibus ${model.overall.F!=null?'F-test':'test'} was nondirectional.` : null,
      Array.isArray(model?.effectReporting?.omnibusEffects)
        ? `Omnibus magnitude ${model.effectReporting.omnibusEffects.length
          ? `was reported as ${model.effectReporting.omnibusEffects.map(effect => effect.estimator).join(' and ')}.`
          : 'was not estimable for this test.'}${model.effectReporting.pairwiseEstimator
          ? ` Pairwise effect sizes use ${model.effectReporting.pairwiseEstimator}.` : ''}`
        : model?.effectReporting?.primaryEstimator
          ? `Effect sizes were reported only for the executed test: ${model.effectReporting.primaryEstimator}. ${model.effectReporting.primaryTooltip || ''}`.trim()
          : null,
      Number.isFinite(Number(inferenceSnapshot?.overall?.level))
        ? `Omnibus-test decisions used α = ${alphaText}.`
        : null,
      pairwiseDescription,
      intrinsicCalibrationNotes[effectiveComparisonMethod] || null,
      correctionCount ? `Pairwise alternatives were ${alternative}.` : null,
      'No equivalence or non-inferiority test is performed; failure to reject a difference does not establish equivalence.',
      multiplicityDescription ? `${multiplicityDescription}${configuredCorrectionDescription}` : null,
      ciDescription,
      ciTailDescription,
      resamplingDescription,
      model?.overall?.method==='friedman' ? model.overall.footnote : null,
      outlierDescription,
      ...outlierNotes
    ].filter(Boolean);
    const results=[];
    if(model?.overall){
      const overall=model.overall;
      const stat=Number.isFinite(overall.F)?`F = ${formatStatNumber(overall.F)}`:Number.isFinite(overall.H)?`H = ${formatStatNumber(overall.H)}`:Number.isFinite(overall.Q)?`Q = ${formatStatNumber(overall.Q)}`:'';
      results.push(`${primaryAnalysis.label || 'The omnibus test'}${stat?` yielded ${stat}`:''}${Number.isFinite(overall.p)?`, p ${formatP(overall.p)}`:''}.`);
      if(isLognormalRepeatedMeasures){
        results.push('The omnibus null is equality of condition geometric means. A pairwise geometric-mean ratio above 1 means the first condition has the larger geometric mean; a ratio of 1 means equality.');
      }
    }else if(Array.isArray(model?.pairs) && model.pairs.length){
      results.push(`${model.pairs.length} comparison${model.pairs.length===1?' was':'s were'} evaluated using ${analysis.label || 'the selected test'}.`);
    }
    return {
      methodsText:methods.join(' '),
      resultsText:results.join(' '),
      methodsParts:methods.slice(),
      resultsParts:results.slice(),
      analysisSpec:{
        schemaVersion:'box-stats-spec-v9',
        ...(payload.inputKind==='summary' ? {inputKind:'entered-summary-moments-v1'} : {}),
        analysisId:primaryAnalysis.id || null,
        analysisLabel:primaryAnalysis.label || null,
        pairwiseAnalysisId:overallAnalysis ? (effectiveSpec.pairwiseAnalysisId || null) : null,
        runOmnibus:!!model?.overall,
        family:primaryAnalysis.family || null,
        variant:primaryAnalysis.variant || null,
        paired:!!analysis.paired,
        mode:payload.statsMode || 'all',
        inference: inferenceSnapshot,
        alpha,
        targetFdr:sanitizeStatsAlpha(payload.statsTargetFdr,0.05),
        ciLevel,
        ciAlternative:effectiveSpec.ciAlternative || null,
        ciType:effectiveSpec.ciType || null,
        alternative,
        requestedAlternative:sanitizeStatsAlternative(payload.statsAlternative),
        primaryEffect:model?.effectReporting?.primaryEstimator || null,
        effectReportingPolicy:model?.effectReporting?.policy || null,
        correction:effectiveComparisonMethod,
        configuredCorrection:effectiveSpec.configuredCorrection || configuredCorrection,
        requestedPostHoc:model?.requestedPostHoc || payload.statsPostHoc || 'standard',
        effectivePostHoc:model?.effectivePostHoc || model?.postHoc || null,
        postHocAutomatic:model?.postHocResolution?.automatic === true || model?.requestedPostHoc === 'auto',
        varianceEstimator:effectiveSpec.varianceEstimator || null,
        degreesOfFreedom:effectiveSpec.degreesOfFreedom ?? null,
        degreesOfFreedomByComparison:effectiveSpec.degreesOfFreedomByComparison || null,
        ...(effectiveSpec.calibrationDegreesOfFreedomByComparison
          ? { calibrationDegreesOfFreedomByComparison:effectiveSpec.calibrationDegreesOfFreedomByComparison } : {}),
        ...(effectiveSpec.comparisonCalibration ? {comparisonCalibration:effectiveSpec.comparisonCalibration} : {}),
        correctionFamilySize:effectiveSpec.correctionFamilySize ?? correctionCount,
        comparisonScope:effectiveSpec.comparisonScope || payload.statsMode || 'all',
        analysisScale:effectiveSpec.analysisScale || (analysis.variant?.startsWith('lognormal') ? 'log' : 'original'),
        reportingScale:effectiveSpec.reportingScale || (analysis.variant?.startsWith('lognormal') ? 'geometric-mean-ratio' : 'mean-difference'),
        outlierMode,
        outlierAlpha:outlierMode==='grubbs' ? resolveStatsOutlierAlpha(payload) : null,
        outlierQ:['rout','routTest'].includes(outlierMode) ? resolveStatsOutlierQ(payload) : null,
        selectedGroups:selectedLabels,
        seed:sanitizeStatsSeed(payload.statsSeed,1337),
        resamplingMode:sanitizeResamplingMode(payload.statsResamplingMode),
        overallCalibrationMethod:model?.overall?.calibrationMethod || null,
        monteCarloIterations:sanitizeMonteCarloIterations(payload.statsMonteCarloIterations,10000),
        ...(isLognormalRepeatedMeasures ? {
          modelVersion:'box-lognormal-one-way-repeated-v1',
          responseTransformation:'natural-log',
          estimand:'equality-of-geometric-means',
          effectInterpretation:'geometric-mean-ratio',
          covarianceModel:'univariate-repeated-measures-sphericity',
          primaryWithinSubjectCorrection:'greenhouse-geisser',
          supplementaryWithinSubjectCorrection:'huynh-feldt',
          completeCaseSubjects:true,
          positivityRequired:true,
          subjectCount:model?.overall?.subjectCount ?? null,
          incompleteSubjectsExcluded:model?.overall?.excludedRows ?? 0,
          pairwiseConfidenceIntervals:'nominal-unadjusted'
        } : {})
      }
    };
  }

  function computeSingleStatsModel(payload){
    const selection = Array.isArray(payload.selection) ? payload.selection : [];
    const enteredSummary = payload.inputKind === 'summary';
    const statsMode = payload.statsMode || 'all';
    const oneSampleMode = statsMode === 'oneSample';
    const indices = [];
    const labels = [];
    let groups = [];
    const groupByIndex = new Map();
    selection.forEach((item, idx) => {
      const index = Number.isFinite(item?.index) ? item.index : idx;
      const label = typeof item?.label === 'string' && item.label ? item.label : `Group ${idx + 1}`;
      const values = enteredSummary ? item?.moments : (Array.isArray(item?.values) ? item.values : []);
      indices.push(index);
      labels.push(label);
      groups.push(values);
      groupByIndex.set(index, { label, position: idx });
    });

    const model = {
      mode: 'single',
      ...(enteredSummary ? { inputKind:'summary' } : {}),
      ok: true,
      message: null,
      tables: [],
      pairs: [],
      indices,
      groupCount: indices.length,
      assumptionDiagnostics: null,
      parametricVariant: payload.statsParametricVariant,
      postHoc: payload.statsPostHoc,
      correctionCount: 0,
      overall: null,
    };

    const minSelectionRequired = oneSampleMode ? 1 : 2;
    if(indices.length < minSelectionRequired){
      model.ok = false;
      model.message = oneSampleMode
        ? 'Select at least one column for one-sample analysis.'
        : 'Select at least two columns for statistical analysis.';
      return model;
    }
    let assumptionDiagnostics=null;
    if(enteredSummary){
      if(payload.statsTest==='nonparametric' || payload.statsPaired===true || payload.statsTrendTest===true || sanitizeOutlierMode(payload.statsOutlierMode)!=='none'
        || !SUMMARY_TEST_VARIANTS.includes(payload.statsParametricVariant || 'classic')
        || (payload.statsRunOmnibus===true && !SUMMARY_TEST_VARIANTS.includes(payload.statsOmnibusParametricVariant || payload.statsParametricVariant || 'classic'))
        || !SUMMARY_POST_HOC.includes(payload.statsPostHoc || 'standard')){
        return {...model,ok:false,message:'Entered summaries support independent arithmetic-mean inference only; observation-level diagnostics, pairing, ranks, transformations and outlier screening are unavailable.'};
      }
      if(!groups.every(group=>validSampleMoments(group,2))){
        return {...model,ok:false,message:'Every selected dataset needs a valid mean, sample SD or SEM and integer N ≥ 2.'};
      }
      if(groups.some(group=>group.M2===0)){
        return {...model,ok:false,message:'Entered-summary inference currently requires positive sample variance in every selected group.'};
      }
      if(!Number.isSafeInteger(groups.reduce((sum,group)=>sum+group.n,0))){
        return {...model,ok:false,message:'The combined sample size exceeds the supported integer range.'};
      }
      model.groupSummaries=labels.map((label,index)=>({label,n:groups[index].n}));
      model.outlierAudit={mode:'none',notes:[],exclusions:[],flags:[],excludedIncompleteRows:0};
    }else{
      if(groups.some(group => group.length === 0)){
        model.ok = false;
        model.message = 'At least one selected group has no included numeric values.';
        return model;
      }

      const preprocessing=preprocessStatsGroups(groups,labels,{
        ...payload,rowIndicesByGroup:selection.map(item=>item?.rowIndices)
      });
      groups=preprocessing.groups;
      model.outlierAudit={mode:sanitizeOutlierMode(payload.statsOutlierMode),notes:preprocessing.auditNotes,exclusions:preprocessing.exclusions,flags:preprocessing.flags,excludedIncompleteRows:preprocessing.excludedIncompleteRows || 0};
      if(groups.some(group=>group.length===0)){
        model.ok=false;
        model.message='Outlier preprocessing left at least one selected group without usable values.';
        return model;
      }
      const summaries = groups.map(values => computeTraceSummary(values, { requireSorted: false }));
      model.groupSummaries = labels.map((label, index) => ({
        label,
        n: Number.isFinite(Number(summaries[index]?.count)) ? Number(summaries[index].count) : (groups[index]?.length || 0)
      }));
      assumptionDiagnostics = computeAssumptionDiagnostics(groups, labels, {
        qqSampleLimit: ASSUMPTION_QQ_SAMPLE_LIMIT,
        summaries,
        alpha:ASSUMPTION_ALPHA,
        normalityMethod:payload.statsNormalityMethod,
        varianceMethod:payload.statsVarianceMethod,
        distributionDiagnostic:payload.statsDistributionDiagnostic,
        paired:payload.statsPaired && !oneSampleMode,
        ratio:payload.statsParametricVariant==='ratioT'
          || (payload.statsPaired===true && payload.statsParametricVariant==='lognormalClassic'),
        lognormal:['lognormalClassic','lognormalWelch'].includes(payload.statsParametricVariant),
        family:payload.statsTest,
        trendTest:payload.statsTrendTest===true,
        alternative:payload.statsAlternative
      });
    }
    model.assumptionDiagnostics=assumptionDiagnostics;

    // Omnibus inference and the family of follow-up contrasts are orthogonal.
    // Legacy projects retain their original scope-dependent default; a native
    // ANOVA recipe can explicitly request an overall test with control contrasts.
    const omnibusRequested = payload.statsRunOmnibus == null
      ? statsMode === 'all' : payload.statsRunOmnibus === true;
    if(payload.statsRunOmnibus === true && (indices.length < 3 || statsMode === 'oneSample' || statsMode === 'custom')){
      model.ok = false;
      model.message = 'The overall multi-group test requires at least three groups and an all-pairs or reference comparison scope.';
      return model;
    }
    const computeOmnibusOverall = omnibusRequested && indices.length >= 3;
    const runPairwise = payload.statsRunPairwise !== false;
    if(!runPairwise && !computeOmnibusOverall){
      model.ok = false;
      model.message = 'Disabling pairwise tests requires an enabled overall multi-group test.';
      return model;
    }
    const analysisPlan=resolveSingleAnalysisPlan(payload,indices.length);
    if(!analysisPlan.ok){
      model.ok=false;
      model.message=analysisPlan.message;
      return model;
    }
    // In reference mode the pairwise method may differ from the omnibus
    // method. Each uses its own validated plan and numerical input scale.
    const omnibusPlan = computeOmnibusOverall && statsMode !== 'all'
      ? resolveSingleAnalysisPlan({
        ...payload, statsMode:'all',
        statsParametricVariant:payload.statsOmnibusParametricVariant || payload.statsParametricVariant || 'classic',
        statsNonParametricVariant:payload.statsPaired ? 'friedman' : 'kruskalWallis'
      }, indices.length)
      : analysisPlan;
    if(computeOmnibusOverall && (!omnibusPlan.ok || omnibusPlan.family !== analysisPlan.family
      || omnibusPlan.paired !== analysisPlan.paired
      || omnibusPlan.lognormal !== analysisPlan.lognormal)){
      model.ok = false;
      model.message = omnibusPlan.message || 'The omnibus and pairwise designs must share a family, pairing, and response scale.';
      return model;
    }
    model.omnibusAnalysis = computeOmnibusOverall
      ? { id:omnibusPlan.id, label:omnibusPlan.label, family:omnibusPlan.family } : null;
    model.analysis={
      id:analysisPlan.id,
      label:analysisPlan.label,
      family:analysisPlan.family,
      variant:analysisPlan.variant,
      paired:analysisPlan.paired,
      pairwise:analysisPlan.pairwise,
      lognormal:analysisPlan.lognormal
    };
    const statsTest=analysisPlan.family;
    const statsPaired=analysisPlan.paired;
    const variant=analysisPlan.variant;
    model.parametricVariant=statsTest==='parametric' ? variant : payload.statsParametricVariant;
    model.nonParametricVariant=statsTest==='nonparametric' ? variant : payload.statsNonParametricVariant;
    if(assumptionDiagnostics){
      assumptionDiagnostics.parametricOverrideActive=false;
      assumptionDiagnostics.appliedTest=statsTest;
      assumptionDiagnostics.appliedVariant=variant;
      assumptionDiagnostics.selectionPolicy='explicit-user-choice';
    }

    const param=statsTest==='parametric';
    const paramVariant=variant;
    const pairTest=analysisPlan.pairTest;
    const reportedEffects = resolveReportedEffectMetas(payload, {
      family: statsTest,
      // A one-sample standardized mean difference uses the SD of deviations
      // from H₀ (d_z), not the independent-groups pooled SD (d_s). The
      // reported primary effect and the table must resolve the SAME variant.
      paired: statsPaired || oneSampleMode,
      oneSample: oneSampleMode,
      lognormal: analysisPlan.lognormal === true
    });
    const paramEffectMeta = reportedEffects.paramMeta;
    const nonParamEffectMeta = reportedEffects.nonParamMeta;
    model.effectReporting = {
      family: reportedEffects.family,
      policy: 'test-matched-single-effect',
      primaryLabel: reportedEffects.primary ? effectColumnLabel(reportedEffects.primary) : null,
      primaryEstimator: reportedEffects.primary?.shortLabel || null,
      primaryTooltip: reportedEffects.primary?.tooltip || null
    };
    const effectFootnotes = buildEffectFootnotes(paramEffectMeta, nonParamEffectMeta);
    if(analysisPlan.lognormal){
      effectFootnotes.push('Standardized mean-difference effect sizes are not reported for log-scale analyses; the geometric mean ratio is the effect estimate on the reporting scale.');
    }
    if(statisticsEffectIsRanked(analysisPlan)){
      effectFootnotes.push('Rank-based tests report a dominance effect size and, when estimable, a Hodges–Lehmann shift; a mean difference is not the estimand of these tests.');
    }

    const lognormalRepeatedMeasures=analysisPlan.id==='lognormalRepeatedMeasuresAnova';
    const lognormalPreparation=analysisPlan.lognormal && !lognormalRepeatedMeasures
      ? prepareLognormalGroups(groups,analysisPlan.label)
      : { ok:true,groups };
    if(!lognormalPreparation.ok){
      model.ok=false;
      model.message=lognormalPreparation.message;
      return model;
    }
    const postHocGroups=lognormalPreparation.groups;
    const omnibusPreparation = computeOmnibusOverall && omnibusPlan !== analysisPlan
      && omnibusPlan.lognormal && omnibusPlan.id !== 'lognormalRepeatedMeasuresAnova'
      ? prepareLognormalGroups(groups,omnibusPlan.label) : {ok:true,groups};
    if(!omnibusPreparation.ok){
      model.ok = false;
      model.message = omnibusPreparation.message;
      return model;
    }
    const omnibusGroups = omnibusPlan === analysisPlan
      ? postHocGroups : omnibusPreparation.groups;
    const omnibusVariant = omnibusPlan.variant;
    const omnibusLognormalRepeatedMeasures = omnibusPlan.id === 'lognormalRepeatedMeasuresAnova';

    if(oneSampleMode){
      model.requestedPostHoc=String(payload.statsPostHoc || 'standard');
      model.postHoc=null;
      model.effectivePostHoc=null;
      // One-sample designs standardize by the SD of the deviations, i.e. d_z,
      // regardless of whether the workspace is otherwise in paired mode.
      const oneSampleEffects = reportedEffects;
      const nullValue = sanitizeOneSampleNullValue(payload.statsOneSampleNull ?? payload.statsOneSampleValue);
      const tests = indices.map((traceIndex, groupIdx) => {
        const values = groups[groupIdx];
        const label = labels[groupIdx];
        const effectMetrics = enteredSummary
          ? {parametric:standardizedMeanEffect(values.mean-nullValue,Math.sqrt(values.M2/(values.n-1)),values.n-1),nonParametric:{}}
          : computeEffectSizeMetrics(values, values.map(() => nullValue), { paired: true });
        if(param){
          const result = tTestOneSample(values, nullValue, analysisPlan.options);
          return {
            index: traceIndex,
            label,
            valid: result.available !== false,
            message: result.message || '',
            n: result.n,
            mean: result.mean,
            sd: result.sd,
            delta: Number.isFinite(result.mean) ? result.mean - nullValue : NaN,
            ciLow: result.ciLow,
            ciHigh: result.ciHigh,
            stat: result.t,
            df: result.df,
            p: result.p,
            effects: effectMetrics
          };
        }
        const result = wilcoxonOneSample(values, nullValue, analysisPlan.options);
        const location = hodgesLehmannOneSample(values, {
          ciLevel: payload.statsCiLevel,
          alternative: analysisPlan.options?.alternative || payload.statsAlternative
        });
        return {
          index: traceIndex,
          label,
          valid: result.available !== false,
          message: result.message || '',
          n: result.n,
          effectiveN: result.effectiveN,
          median: result.median,
          delta: Number.isFinite(result.median) ? result.median : NaN,
          hlAvailable: location.available === true,
          hlShift: location.available ? location.estimate - nullValue : NaN,
          hlLow: location.available ? location.ciLow - nullValue : NaN,
          hlHigh: location.available ? location.ciHigh - nullValue : NaN,
          stat: result.W,
          z: result.z,
          p: result.p,
          effects: effectMetrics
        };
      });
      const validTests = tests.filter(test => test.valid && Number.isFinite(test.p) && test.p >= 0 && test.p <= 1);
      if(enteredSummary && validTests.length!==tests.length){
        return {...model,ok:false,message:'At least one selected one-sample test is not estimable.'};
      }
      if(!validTests.length){
        model.ok = false;
        model.message = 'No one-sample tests could be computed. Check that each selected column has enough numeric values.';
        return model;
      }
      const comparisonCorrection = resolveEffectiveComparisonCorrection(validTests.map(test => test.p), payload.statsCorrection);
      validTests.forEach((test, idx) => {
        test.adjP = Array.isArray(comparisonCorrection.adjustedValues) && Number.isFinite(comparisonCorrection.adjustedValues[idx])
          ? comparisonCorrection.adjustedValues[idx]
          : test.p;
      });
      const correctionMeta = comparisonCorrection.correctionMeta;
      const showAdjustedP = comparisonCorrection.hasAdjustment;
      model.effectiveComparisonMethod = comparisonCorrection.effectiveMethod;
      const skippedNotes = tests
        .filter(test => !test.valid)
        .map(test => `${test.label}: ${test.message || 'skipped'}`);
      const oneSampleAlternative = sanitizeStatsAlternative(analysisPlan.options?.alternative || payload.statsAlternative);
      const oneSampleCiLabel = `${formatPercentLabel(sanitizeStatsCiLevel(payload.statsCiLevel, 0.95))} ${oneSampleAlternative === 'two-sided' ? '' : 'one-sided '}CI`;
      const oneSampleEffectNotes = buildEffectFootnotes(oneSampleEffects.paramMeta, oneSampleEffects.nonParamMeta);
      if(param){
        model.tables.push({
          caption: 'One-sample t-tests',
          section: 'comparisons',
          columns: [
            { key: 'group', label: 'Group', align: 'left', index: 0 },
            { key: 'n', label: 'n', align: 'right', index: 1 },
            { key: 'mean', label: 'Mean', align: 'right', index: 2 },
            { key: 'delta', label: 'Mean − H₀', align: 'right', index: 3 },
            { key: 'ci', label: oneSampleCiLabel, align: 'right', index: 4 },
            { key: 'statistic', label: 't', align: 'right', index: 5 },
            { key: 'df', label: 'df', align: 'right', index: 6 },
            { key: 'p', label: 'p-value', align: 'right', index: 7, inferenceRole: showAdjustedP ? 'raw' : 'comparison' },
            ...(showAdjustedP ? [{ key: 'padj', label: formatAdjustedPLabel(comparisonCorrection.effectiveMethod, correctionMeta), align: 'right', index: 8, inferenceRole: 'comparison' }] : []),
            ...buildEffectColumns(oneSampleEffects.paramMeta, oneSampleEffects.nonParamMeta, showAdjustedP ? 9 : 8),
            { key: 'note', label: 'Note', align: 'left', index: showAdjustedP ? 11 : 10 }
          ],
          rows: tests.map(test => ({
            group: test.label,
            n: Number.isFinite(test.n) ? String(test.n) : '-',
            mean: Number.isFinite(test.mean) ? formatStatNumber(test.mean) : '-',
            delta: Number.isFinite(test.delta) ? formatStatNumber(test.delta) : '-',
            ci: formatConfidenceInterval(test.ciLow, test.ciHigh),
            statistic: Number.isFinite(test.stat) ? formatStatNumber(test.stat) : '-',
            df: formatDegreesOfFreedom(test.df),
            p: test.valid ? createPValueCell(test.p) : '-',
            ...(showAdjustedP ? { padj: test.valid ? createPValueCell(test.adjP) : '-' } : {}),
            ...buildEffectCells(test.effects, oneSampleEffects.paramMeta, oneSampleEffects.nonParamMeta),
            note: test.valid ? '' : (test.message || 'Skipped')
          })),
          footnotes: [
            `Null hypothesis value (H₀): ${formatStatNumber(nullValue)}.`,
            ...(showAdjustedP && correctionMeta.footnote ? [correctionMeta.footnote] : []),
            ...oneSampleEffectNotes,
            ...skippedNotes
          ],
          options: { fileName: 'box-one-sample-ttest', contextLabel: 'box-one-sample' }
        });
      }else{
        model.tables.push({
          caption: 'One-sample Wilcoxon signed-rank tests',
          section: 'comparisons',
          columns: [
            { key: 'group', label: 'Group', align: 'left', index: 0 },
            { key: 'n', label: 'n', align: 'right', index: 1 },
            { key: 'nEff', label: 'n (non-zero)', align: 'right', index: 2 },
            { key: 'median', label: 'Median − H₀', align: 'right', index: 3 },
            { key: 'hlShift', label: 'Hodges–Lehmann shift', align: 'right', index: 4, tooltip: 'Median of the Walsh averages of the observations, minus H₀.' },
            { key: 'ci', label: oneSampleCiLabel, align: 'right', index: 5 },
            { key: 'statistic', label: 'W', align: 'right', index: 6 },
            { key: 'z', label: 'z', align: 'right', index: 7 },
            { key: 'p', label: 'p-value', align: 'right', index: 8, inferenceRole: showAdjustedP ? 'raw' : 'comparison' },
            ...(showAdjustedP ? [{ key: 'padj', label: formatAdjustedPLabel(comparisonCorrection.effectiveMethod, correctionMeta), align: 'right', index: 9, inferenceRole: 'comparison' }] : []),
            ...buildEffectColumns(oneSampleEffects.paramMeta, oneSampleEffects.nonParamMeta, showAdjustedP ? 10 : 9),
            { key: 'note', label: 'Note', align: 'left', index: showAdjustedP ? 12 : 11 }
          ],
          rows: tests.map(test => ({
            group: test.label,
            n: Number.isFinite(test.n) ? String(test.n) : '-',
            nEff: Number.isFinite(test.effectiveN) ? String(test.effectiveN) : '-',
            median: Number.isFinite(test.delta) ? formatStatNumber(test.delta) : '-',
            hlShift: Number.isFinite(test.hlShift) ? formatStatNumber(test.hlShift) : '-',
            ci: formatConfidenceInterval(test.hlLow, test.hlHigh),
            statistic: Number.isFinite(test.stat) ? formatStatNumber(test.stat) : '-',
            z: Number.isFinite(test.z) ? formatStatNumber(test.z) : '-',
            p: test.valid ? createPValueCell(test.p) : '-',
            ...(showAdjustedP ? { padj: test.valid ? createPValueCell(test.adjP) : '-' } : {}),
            ...buildEffectCells(test.effects, oneSampleEffects.paramMeta, oneSampleEffects.nonParamMeta),
            note: test.valid ? '' : (test.message || 'Skipped')
          })),
          footnotes: [
            `Null hypothesis value (H₀): ${formatStatNumber(nullValue)}.`,
            ...(showAdjustedP && correctionMeta.footnote ? [correctionMeta.footnote] : []),
            ...oneSampleEffectNotes,
            'When estimable, the Hodges–Lehmann shift is the median of the Walsh averages minus H₀, with an asymptotic rank-based interval; the signed-rank test targets that location, not the mean.',
            ...tests.filter(test => test.hlAvailable === false).map(test => `${test.label}: Hodges–Lehmann estimate and interval unavailable at the configured computation limit.`),
            ...skippedNotes
          ],
          options: { fileName: 'box-one-sample-wilcoxon', contextLabel: 'box-one-sample' }
        });
      }
      model.correctionCount = validTests.length;
      if(model.ok && !model.message){ model.report=buildBoxStatsReport(model,payload); }
      return model;
    }

    if(statsMode === 'custom'){
      model.requestedPostHoc=String(payload.statsPostHoc || 'standard');
      model.postHoc=null;
      model.effectivePostHoc=null;
      const customPairs = Array.isArray(payload.statsCustomPairs) ? payload.statsCustomPairs : [];
      if(!customPairs.length){
        model.ok = false;
        model.message = 'Specify pairs for comparison.';
        return model;
      }
      const pairs = [];
      customPairs.forEach(pr => {
        const ai = Number(pr?.ai);
        const bi = Number(pr?.bi);
        if(!Number.isFinite(ai) || !Number.isFinite(bi)){
          return;
        }
        const groupA = groupByIndex.get(ai);
        const groupB = groupByIndex.get(bi);
        if(!groupA || !groupB){
          return;
        }
        const aData = groups[groupA.position];
        const bData = groups[groupB.position];
        const r = pairTest(aData, bData);
        const statName = r.t !== undefined ? 't' : (r.U !== undefined ? 'U' : (r.W !== undefined ? 'W' : 'stat'));
        const statVal = r[statName];
        const effectMetrics = computeEffectSizeMetrics(aData, bData, { paired: statsPaired });
        const formattedParamEffect = paramEffectMeta ? formatEffectValue(effectMetrics.parametric?.[paramEffectMeta.value], paramEffectMeta) : null;
        const formattedNonParamEffect = nonParamEffectMeta ? formatEffectValue(effectMetrics.nonParametric?.[nonParamEffectMeta.value], nonParamEffectMeta) : null;
        pairs.push({
          ai,
          bi,
          p: r.p,
          diff: Number.isFinite(r.diff) ? r.diff : (sampleMoments(aData).mean-sampleMoments(bData).mean),
          ciLow: r.ciLow,
          ciHigh: r.ciHigh,
          differenceScale: r.scale === 'ratio' ? 'ratio' : 'difference',
          labelA: groupA.label,
          labelB: groupB.label,
          stat: statVal,
          statName,
          df: r.df,
          effects: effectMetrics,
          effectParametric: formattedParamEffect,
          effectNonParametric: formattedNonParamEffect
        });
      });
      if(enteredSummary && (!pairs.length || pairs.some(pair=>!isValidProbability(pair.p)))) return {...model,ok:false,message:"At least one requested mean comparison is not estimable."};
      const comparisonCorrection = resolveEffectiveComparisonCorrection(pairs.map(pr => pr.p), payload.statsCorrection);
      comparisonCorrection.adjustedValues.forEach((adj, idx) => {
        if(pairs[idx]){
          pairs[idx].adjP = Number.isFinite(adj) ? adj : pairs[idx].p;
        }
      });
      const correctionMeta = comparisonCorrection.correctionMeta;
      model.effectiveComparisonMethod = comparisonCorrection.effectiveMethod;
      const tableRows = pairs.map(pr => ({
        comparison: `${pr.labelA} vs ${pr.labelB}`,
        statistic: `${pr.statName} = ${Number.isFinite(pr.stat) ? pr.stat.toFixed(4) : '-'}`,
        df: pr.df != null && Number.isFinite(pr.df) ? pr.df : '-',
        padj: createPValueCell(pr.adjP),
        effectParametric: pr.effectParametric,
        effectNonParametric: pr.effectNonParametric
      }));
      model.tables.push({
        caption: 'Custom pairwise comparisons',
        section: 'comparisons',
        columns: [
          { key: 'comparison', label: 'Comparison', align: 'left', index: 0 },
          { key: 'statistic', label: 'Statistic', align: 'left', index: 1 },
          { key: 'df', label: 'df', align: 'right', index: 2 },
          { key: 'padj', label: formatAdjustedPLabel(comparisonCorrection.effectiveMethod, correctionMeta), align: 'right', index: 3, inferenceRole: 'comparison' },
          ...buildEffectColumns(paramEffectMeta, nonParamEffectMeta, 4)
        ],
        rows: tableRows,
        footnotes: [
          ...(comparisonCorrection.hasAdjustment && correctionMeta.footnote ? [correctionMeta.footnote] : []),
          ...effectFootnotes
        ],
        options: { fileName: 'box-custom-comparisons', contextLabel: 'box-custom' }
      });
      model.pairs = pairs;
      model.correctionCount = pairs.length;
      if(model.ok && !model.message){ model.report=buildBoxStatsReport(model,payload); }
      return model;
    }

    if(indices.length === 2){
      const requestedPostHoc=String(payload.statsPostHoc || 'standard');
      const directPostHocResolution=resolvePostHocProcedure({
        requestedProcedure:'standard',
        analysisId:analysisPlan.id,
        scope:statsMode,
        design:statsPaired?'paired':'independent',
        groupCount:indices.length
      });
      model.requestedPostHoc=requestedPostHoc;
      model.postHocResolution=resolvePostHocProcedure({
        requestedProcedure:requestedPostHoc,
        analysisId:analysisPlan.id,
        scope:statsMode,
        design:statsPaired?'paired':'independent',
        groupCount:indices.length
      });
      model.postHoc='standard';
      model.effectivePostHoc='standard';
      const res = pairTest(groups[0], groups[1]);
      if(enteredSummary && (!isValidProbability(res.p) || !Number.isFinite(res.t))) return {...model,ok:false,message:res.message || "The selected mean comparison is not estimable."};
      const statName = res.t !== undefined ? 't' : (res.U !== undefined ? 'U' : (res.W !== undefined ? 'W' : (res.D !== undefined ? 'D' : 'stat')));
      const effectMetrics = computeEffectSizeMetrics(groups[0], groups[1], { paired: statsPaired });
      const formattedParamEffect = paramEffectMeta ? formatEffectValue(effectMetrics.parametric?.[paramEffectMeta.value], paramEffectMeta) : null;
      const formattedNonParamEffect = nonParamEffectMeta ? formatEffectValue(effectMetrics.nonParametric?.[nonParamEffectMeta.value], nonParamEffectMeta) : null;
      const ratioScale=res.scale==='ratio';
      const rankBased=statisticsEffectIsRanked(analysisPlan) && (statisticIsRankBased(statName) || statName === 'D');
      const rankShift=rankBased
        ? hodgesLehmannTwoSample(groups[0], groups[1], {
          paired: statsPaired,
          ciLevel: payload.statsCiLevel,
          alternative: analysisPlan.options?.alternative || payload.statsAlternative
        })
        : null;
      const summaryRows = [
        { metric: 'Comparison', value: `${labels[0]} vs ${labels[1]}` },
        { metric: 'Test', value: analysisPlan.label },
        { metric: statName, value: Number.isFinite(res[statName]) ? res[statName].toFixed(4) : '-' }
      ];
      const diffValue = rankBased
        ? (rankShift?.available ? rankShift.estimate : NaN)
        : (Number.isFinite(res.diff) ? res.diff : (sampleMoments(groups[0]).mean - sampleMoments(groups[1]).mean));
      const ciLevel=sanitizeStatsCiLevel(payload.statsCiLevel,0.95);
      if(Number.isFinite(diffValue)){
        summaryRows.push({
          metric: ratioScale
            ? 'Geometric mean ratio (A/B)'
            : (rankBased ? 'Hodges–Lehmann shift (A-B)' : 'Mean difference (A-B)'),
          value: formatStatNumber(diffValue)
        });
      }
      // Never relabel an ordinary mean difference as a Hodges–Lehmann shift
      // when the rank estimator could not be computed (e.g. size limit).
      const lowBound=rankBased ? (rankShift?.available ? rankShift.ciLow : NaN) : res.ciLow;
      const highBound=rankBased ? (rankShift?.available ? rankShift.ciHigh : NaN) : res.ciHigh;
      const intervalText=formatConfidenceInterval(lowBound,highBound);
      if(intervalText!=='-'){
        summaryRows.push({ metric: `${formatPercentLabel(ciLevel)} CI`, value: intervalText });
      }
      if(res.df !== undefined){
        summaryRows.push({ metric: 'df', value: formatDegreesOfFreedom(res.df) });
      }
      summaryRows.push({ metric: 'p-value', value: createPValueCell(res.p), pValueRaw: res.p, inferenceRole: 'comparison' });
      summaryRows.push({ metric: 'Alternative', value: formatAlternativeLabel(analysisPlan.options?.alternative || payload.statsAlternative) });
      const adjValue = res.p;
      model.effectiveComparisonMethod = 'none';
      if(reportedEffects.primary){
        summaryRows.push({ metric: effectColumnLabel(reportedEffects.primary), value: reportedEffects.primary === paramEffectMeta ? formattedParamEffect : formattedNonParamEffect });
      }
      const footnotes = effectFootnotes.slice();
      if(rankBased && rankShift && rankShift.available === false && rankShift.reason){
        footnotes.push(rankShift.reason);
      }
      if(rankBased && rankShift?.available){
        footnotes.push(`The ${formatPercentLabel(rankShift.ciLevel)} Hodges–Lehmann interval inverts the rank test and uses an asymptotic rank-based approximation.`);
      }
      model.tables.push({
        caption: 'Overall test summary',
        section: 'summary',
        columns: [
          { key: 'metric', label: 'Metric', align: 'left', index: 0 },
          { key: 'value', label: 'Value', align: 'left', index: 1 }
        ],
        rows: summaryRows,
        footnotes,
        options: { fileName: 'box-pairwise-summary', contextLabel: 'box-pairwise' }
      });
      const ai = indices[0];
      const bi = indices[1];
      model.pairs = [{
        ai,
        bi,
        p: res.p,
        rawP:res.p,
        adjP: adjValue,
        diff: diffValue,
        ciLow: lowBound,
        ciHigh: highBound,
        labelA: labels[0],
        labelB: labels[1],
        stat: res[statName],
        statName,
        // Carry the actual numerical method through the existing Box result
        // model. An exact native test must never be certified from a requested
        // option alone if the computation fell back to an approximation.
        ...(typeof res.method === 'string' ? { computationMethod: res.method } : {}),
        df: res.df,
        ciType:rankBased ? (rankShift?.available ? rankShift.ciType : null) : 'nominal',
        ciLevel,
        effectParametric: formattedParamEffect,
        effectNonParametric: formattedNonParamEffect,
        differenceScale: res.scale === 'ratio' ? 'ratio' : (rankBased ? 'rank-shift' : 'difference')
      }];
      model.correctionCount = 1;
      model.effectiveAnalysisSpec={
        schemaVersion:'box-effective-analysis-v1',
        primaryAnalysisId:analysisPlan.id,
        requestedPostHoc,
        effectivePostHoc:'standard',
        postHocAutomatic:model.postHocResolution.automatic,
        comparisonScope:statsMode==='all'?'all-pairwise':statsMode,
        design:statsPaired?'paired':'independent',
        groupCount:indices.length,
        pairwiseTest:directPostHocResolution.pairwiseTest,
        varianceEstimator:directPostHocResolution.varianceEstimator,
        degreesOfFreedom:Number.isFinite(res.df)?res.df:null,
        degreesOfFreedomByComparison:null,
        correctionMethod:'none',
        configuredCorrection:payload.statsCorrection || DEFAULT_CORRECTION,
        correctionFamilySize:1,
        alpha:sanitizeStatsAlpha(payload.statsAlpha,0.05),
        effectiveAlternative:sanitizeStatsAlternative(payload.statsAlternative),
        ciAlternative:sanitizeStatsAlternative(payload.statsCiAlternative ?? payload.statsAlternative),
        ciLevel:sanitizeStatsCiLevel(payload.statsCiLevel,0.95),
        ciType:'nominal',
        analysisScale:analysisPlan.lognormal?'log':'original',
        reportingScale:res.scale==='ratio'?'geometric-mean-ratio':'mean-difference'
      };
      if(model.ok && !model.message){ model.report=buildBoxStatsReport(model,payload); }
      return model;
    }

    let overall = null;
    let omnibusAnovaComponents = null;
    const overallFootnotes = [];
    if(computeOmnibusOverall && !statsPaired){
      if(param){
        if(omnibusVariant === 'brownForsythe'){
          const bf=computeBrownForsytheAnova(omnibusGroups);
          if(!bf.ok){
            model.ok=false;
            model.message=bf.message;
            return model;
          }
          overall={method:'brownForsytheAnova',F:bf.F,p:bf.p,df1:bf.df1,df2:bf.df2,
            footnote:bf.footnote};
          overallFootnotes.push(bf.footnote);
        }else if(omnibusVariant === 'welch' || omnibusVariant === 'lognormalWelch'){
          const welch = computeWelchAnova(omnibusGroups);
          if(welch.ok){
            overall = {
              method: omnibusVariant==='lognormalWelch'?'lognormalWelchAnova':'welchAnova',
              F: welch.F,
              p: welch.p,
              df1: welch.df1,
              df2: welch.df2,
              etaSquared: welch.etaSquared,
              omegaSquared: welch.omegaSquared,
              footnote: welch.footnote
            };
            if(welch.footnote){
              overallFootnotes.push(welch.footnote);
            }
          }
        }else{
          const classic = anova(omnibusGroups);
          if(classic){
            omnibusAnovaComponents = classic;
            overall = {
              method: omnibusVariant==='lognormalClassic'?'lognormalAnova':'anova',
              F: classic.F,
              p: classic.p,
              df1: classic.dfBetween,
              df2: classic.dfWithin,
              etaSquared: computeEtaSquared(classic.ssBetween, classic.ssTotal),
              omegaSquared: computeOmegaSquared(classic.ssBetween, classic.dfBetween, classic.msWithin, classic.ssTotal)
            };
          }
        }
      }else{
        const kw = kruskalWallis(omnibusGroups);
        overall = {
          method: 'kruskalWallis',
          H: kw.H,
          p: kw.p,
          df: groups.length - 1,
          epsilonSquared: kw.epsilonSquared,
          totalN: kw.n
        };
      }
    }else if(computeOmnibusOverall && param){
      const rm = omnibusLognormalRepeatedMeasures
        ? computeLognormalRepeatedMeasuresAnova(omnibusGroups)
        : computeRepeatedMeasuresAnova(omnibusGroups);
      if(!rm.ok){
        model.ok=false;
        model.message=rm.message || `Unable to compute ${analysisPlan.label}. Check sample sizes and numeric values.`;
        return model;
      }
      if(rm.ok){
        // The hypothesis correction is an explicit analysis choice, not an
        // adjustment to the pairwise-comparison family. Preserve the original
        // uncorrected default for existing .graph sessions; imported Prism GLM
        // profiles can request Greenhouse–Geisser as their primary inference.
        const correction=omnibusLognormalRepeatedMeasures ? 'greenhouse-geisser'
          : ['greenhouse-geisser','huynh-feldt'].includes(payload.statsSphericityCorrection)
            ? payload.statsSphericityCorrection : 'uncorrected';
        const epsilon=correction==='greenhouse-geisser' ? rm.ggEpsilon
          : correction==='huynh-feldt' ? rm.hfEpsilon : 1;
        const primaryP=correction==='greenhouse-geisser' ? rm.ggP
          : correction==='huynh-feldt' ? rm.hfP : rm.p;
        if(!Number.isFinite(primaryP) || !(epsilon>0)){
          model.ok=false;
          model.message=rm.available === false && rm.message ? rm.message
            : `${correction} repeated-measures inference is unavailable for these observations.`;
          return model;
        }
        overall = {
          method: omnibusLognormalRepeatedMeasures ? 'lognormalRmAnova' : 'rmAnova',
          available: rm.available !== false,
          F: rm.F,
          p: primaryP,
          pUncorrected:rm.p,
          primaryCorrection:correction,
          dfUncorrected1:rm.df1,
          dfUncorrected2:rm.df2,
          ...(omnibusLognormalRepeatedMeasures ? {
            subjectCount:rm.subjectCount,
            excludedRows:(Number(model.outlierAudit?.excludedIncompleteRows)||0)+(Number(rm.excludedRows)||0),
            geometricMeans:rm.geometricMeans
          } : {}),
          df1: Number.isFinite(rm.df1) ? rm.df1*epsilon : null,
          df2: Number.isFinite(rm.df2) ? rm.df2*epsilon : null,
          partialEtaSquared: rm.partialEtaSquared,
          ggEpsilon: rm.ggEpsilon,
          hfEpsilon: rm.hfEpsilon,
          ggP: rm.ggP,
          hfP: rm.hfP,
          footnote: rm.footnote
        };
        if(rm.footnote){
          overallFootnotes.push(rm.footnote);
        }
      }
    }else if(computeOmnibusOverall){
      const friedman = computeFriedmanTest(omnibusGroups, {
        resamplingMode: payload.statsResamplingMode,
        iterations: payload.statsMonteCarloIterations,
        seed: payload.statsSeed
      });
      if(friedman.ok){
        overall = {
          method: 'friedman',
          Q: friedman.Q,
          p: friedman.p,
          df: friedman.df,
          kendallsW: friedman.kendallsW,
          calibrationMethod: friedman.calibrationMethod,
          footnote: friedman.footnote
        };
        if(friedman.footnote){
          overallFootnotes.push(friedman.footnote);
        }
      }
    }
    if(computeOmnibusOverall && (!overall || enteredSummary && (!isValidProbability(overall.p) || !Number.isFinite(overall.F)))){
      model.ok=false;
      model.message=`Unable to compute ${analysisPlan.label}. Check sample sizes and numeric values.`;
      return model;
    }
    model.overall = overall;

    let pairs = [];
    let referenceLabel = null;
    const methodFootnotes = [];
    const requestedPostHoc=String(payload.statsPostHoc || 'standard');
    // An ANOVA-pooled contrast uses the omnibus residual variance, even when
    // the reference-mode pairwise analysis is represented by a Student t-test.
    const postHocAnalysisId=requestedPostHoc==='anovaPooled' && computeOmnibusOverall
      ? omnibusPlan.id : analysisPlan.id;
    const postHocContext={
      mode:statsMode,
      test:param ? 'parametric' : 'nonparametric',
      paired:statsPaired,
      groupCount:indices.length,
      variant:paramVariant,
      varianceConcern:assumptionDiagnostics?.varianceConcern === true,
      analysisId:postHocAnalysisId
    };
    const postHocResolution = runPairwise ? resolvePostHocProcedure({
      requestedProcedure:requestedPostHoc,
      analysisId:postHocAnalysisId,
      scope:statsMode,
      design:statsPaired?'paired':'independent',
      groupCount:indices.length,
      varianceConcern:postHocContext.varianceConcern
    }) : { requestedProcedure:'none', effectiveProcedure:null, supported:true,
      automatic:false, pairwiseTest:null, varianceEstimator:null };
    model.requestedPostHoc=postHocResolution.requestedProcedure;
    model.postHocResolution=postHocResolution;
    const effectivePostHocResolution=postHocResolution.supported
      ? postHocResolution
      : (indices.length<=2 ? resolvePostHocProcedure({
        ...postHocContext,
        requestedProcedure:'standard'
      }) : postHocResolution);
    if(!effectivePostHocResolution.supported){
      model.ok=false;
      model.message=postHocResolution.reason || `${requestedPostHoc} is not valid for ${analysisPlan.label}. Choose an available pairwise procedure.`;
      return model;
    }
    const postHocMode=effectivePostHocResolution.effectiveProcedure;
    if(enteredSummary && runPairwise && (!SUMMARY_POST_HOC.includes(postHocMode)
      || (postHocMode==='tamhaneT2' && groups.some(group=>group.M2===0)))){
      return {...model,ok:false,message:'The selected comparison procedure requires available positive sample variance or observation-level data.'};
    }
    model.postHoc=postHocMode;
    model.effectivePostHoc=postHocMode;

    // Paired Friedman–Dunn is one method regardless of all/reference scope.
    // Compare against the same underlying rank distributions; select the
    // requested pairs *before* family-wide correction.
    const computeSelectedFriedmanDunn = referenceIndex => {
      const result=computeFriedmanDunnComparisons(groups,labels);
      if(!result.ok) return result;
      const selected=result.pairs.filter(pair=>referenceIndex==null
        || pair.i===referenceIndex || pair.j===referenceIndex);
      const mapped=mapBoxPostHocPairs(selected,{
        indices,groups,labels,paramEffectMeta,nonParamEffectMeta,
        paired:true,statKey:'z',statName:'z',method:'friedmanDunn'
      });
      const adjusted=applyPValueCorrection(mapped.map(pair=>pair.p),payload.statsCorrection);
      mapped.forEach((pair,index)=>{pair.adjP=adjusted[index];});
      return {ok:true,pairs:mapped,footnote:result.footnote};
    };

    if(runPairwise && statsMode === 'all'){
      if(postHocMode==='dunnettT3Test'){
        const result=normalizePostHocResultScale(computeDunnettT3Comparisons(postHocGroups,labels,{ciLevel:payload.statsCiLevel}),analysisPlan.lognormal);
        if(!result.ok){model.ok=false;model.message=result.message;return model;}
        methodFootnotes.push(result.footnote);
        pairs=mapBoxPostHocPairs(result.pairs,{indices,groups,labels,paramEffectMeta,nonParamEffectMeta,statKey:'t',pKey:'p',adjPKey:'pAdj',method:postHocMode});
      }else if(postHocMode === 'anovaPooled'){
        const pooled=normalizePostHocResultScale(computeAnovaPooledComparisons(postHocGroups,labels,{
          ciLevel:payload.statsCiLevel,
          correction:payload.statsCorrection,
          anovaComponents:omnibusAnovaComponents
        }),analysisPlan.lognormal);
        if(!pooled.ok){
          model.ok=false;
          model.message=pooled.message || 'Unable to compute ANOVA-pooled comparisons.';
          return model;
        }
        pairs=mapBoxPostHocPairs(pooled.pairs,{
          indices,
          groups,
          labels,
          paramEffectMeta,
          nonParamEffectMeta,
          statKey:'t',
          statName:'t',
          pKey:'p',
          adjPKey:'p',
          method:'anovaPooled'
        }).map((pair,index)=>({
          ...pair,
          rawP:pooled.pairs[index].p,
          ciType:pooled.ciType,
          ciLevel:pooled.ciLevel
        }));
        const comparisonCorrection=resolveEffectiveComparisonCorrection(pairs.map(pair=>pair.rawP),payload.statsCorrection);
        comparisonCorrection.adjustedValues.forEach((adjusted,index)=>{
          if(pairs[index]){
            pairs[index].adjP=Number.isFinite(adjusted)?adjusted:pairs[index].rawP;
          }
        });
      }else if(postHocMode === 'tukey'){
        const tukey = normalizePostHocResultScale(computeTukeyComparisons(postHocGroups, labels, {
          ciLevel:payload.statsCiLevel,
          anovaComponents:omnibusAnovaComponents
        }),analysisPlan.lognormal);
        if(!tukey.ok){
          model.ok = false;
          model.message = tukey.message || 'Unable to compute Tukey HSD.';
          return model;
        }
        if(tukey.footnote){
          methodFootnotes.push(tukey.footnote);
        }
        pairs = tukey.pairs.map(pr => {
          const ai = indices[pr.i];
          const bi = indices[pr.j];
          const effectMetrics = computeEffectSizeMetrics(groups[pr.i], groups[pr.j], { paired: false });
          const formattedParamEffect = paramEffectMeta ? formatEffectValue(effectMetrics.parametric?.[paramEffectMeta.value], paramEffectMeta) : null;
          const formattedNonParamEffect = nonParamEffectMeta ? formatEffectValue(effectMetrics.nonParametric?.[nonParamEffectMeta.value], nonParamEffectMeta) : null;
          return {
            a: pr.i,
            b: pr.j,
            ai,
            bi,
            p: pr.pAdj,
            rawP: null,
            adjP: pr.pAdj,
            stat: pr.q,
            statName: 'q',
            df: pr.df,
            diff: pr.diff,
            ciLow: pr.ciLow,
            ciHigh: pr.ciHigh,
            differenceScale: pr.differenceScale || 'difference',
            labelA: labels[pr.i],
            labelB: labels[pr.j],
            effects: effectMetrics,
            effectParametric: formattedParamEffect,
            effectNonParametric: formattedNonParamEffect,
            method: 'tukey'
            ,ciType:'simultaneous',
            ciLevel:sanitizeStatsCiLevel(payload.statsCiLevel,0.95)
          };
        });
      }else if(postHocMode === 'gamesHowell'){
        const gh = normalizePostHocResultScale(computeGamesHowellComparisons(postHocGroups, labels, {
          ciLevel:payload.statsCiLevel
        }),analysisPlan.lognormal);
        if(!gh.ok){
          model.ok = false;
          model.message = gh.message || 'Unable to compute Games-Howell comparisons.';
          return model;
        }
        if(gh.footnote){
          methodFootnotes.push(gh.footnote);
        }
        pairs = gh.pairs.map(pr => {
          const ai = indices[pr.i];
          const bi = indices[pr.j];
          const effectMetrics = computeEffectSizeMetrics(groups[pr.i], groups[pr.j], { paired: false });
          const formattedParamEffect = paramEffectMeta ? formatEffectValue(effectMetrics.parametric?.[paramEffectMeta.value], paramEffectMeta) : null;
          const formattedNonParamEffect = nonParamEffectMeta ? formatEffectValue(effectMetrics.nonParametric?.[nonParamEffectMeta.value], nonParamEffectMeta) : null;
          return {
            a: pr.i,
            b: pr.j,
            ai,
            bi,
            p: pr.p,
            rawP: null,
            adjP: pr.pAdj,
            stat: pr.q,
            statName: 'q',
            df: pr.df,
            diff: pr.diff,
            ciLow: pr.ciLow,
            ciHigh: pr.ciHigh,
            differenceScale: pr.differenceScale || 'difference',
            labelA: labels[pr.i],
            labelB: labels[pr.j],
            effects: effectMetrics,
            effectParametric: formattedParamEffect,
            effectNonParametric: formattedNonParamEffect,
            method: 'gamesHowell',
            ciType:'simultaneous',
            ciLevel:sanitizeStatsCiLevel(payload.statsCiLevel,0.95)
          };
        });
      }else if(postHocMode === 'tamhaneT2'){
        const tamhane = normalizePostHocResultScale(computeTamhaneT2Comparisons(postHocGroups, labels, { alpha: payload.statsAlpha }),analysisPlan.lognormal);
        if(!tamhane.ok){
          model.ok = false;
          model.message = tamhane.message || 'Unable to compute Tamhane T2 comparisons.';
          return model;
        }
        if(tamhane.footnote){
          methodFootnotes.push(tamhane.footnote);
        }
        pairs = mapBoxPostHocPairs(tamhane.pairs, {
          indices,
          groups,
          labels,
          paramEffectMeta,
          nonParamEffectMeta,
          statKey: 't',
          statName: 't',
          pKey: 'p',
          adjPKey: 'pAdj',
          method: 'tamhaneT2'
        });
      }else if(postHocMode === 'dunn'){
        const dunn = computeDunnComparisons(groups, labels);
        if(!dunn.ok){
          model.ok = false;
          model.message = dunn.message || "Unable to compute Dunn's test.";
          return model;
        }
        if(dunn.footnote){
          methodFootnotes.push(dunn.footnote);
        }
        pairs = dunn.pairs.map(pr => {
          const ai = indices[pr.i];
          const bi = indices[pr.j];
          const effectMetrics = computeEffectSizeMetrics(groups[pr.i], groups[pr.j], { paired: false });
          const formattedParamEffect = paramEffectMeta ? formatEffectValue(effectMetrics.parametric?.[paramEffectMeta.value], paramEffectMeta) : null;
          const formattedNonParamEffect = nonParamEffectMeta ? formatEffectValue(effectMetrics.nonParametric?.[nonParamEffectMeta.value], nonParamEffectMeta) : null;
          return {
            a: pr.i,
            b: pr.j,
            ai,
            bi,
            p: pr.p,
            stat: pr.z,
            statName: 'z',
            df: null,
            diff: pr.diff,
            labelA: labels[pr.i],
            labelB: labels[pr.j],
            effects: effectMetrics,
            effectParametric: formattedParamEffect,
            effectNonParametric: formattedNonParamEffect,
            method: 'dunn'
          };
        });
        if(pairs.length && postHocMode !== 'gamesHowell'){
          const adjusted = applyPValueCorrection(pairs.map(pr => pr.p), payload.statsCorrection);
          adjusted.forEach((adj, idx) => { pairs[idx].adjP = adj; });
        }
      }else if(postHocMode === 'friedmanDunn'){
        const result=computeSelectedFriedmanDunn(null);
        if(!result.ok){model.ok=false;model.message=result.message;return model;}
        pairs=result.pairs;
        if(result.footnote) methodFootnotes.push(result.footnote);
      }else if(postHocMode === 'nemenyi'){
        const nemenyi = computeNemenyiComparisons(groups, labels, {
          resamplingMode: payload.statsResamplingMode,
          iterations: payload.statsMonteCarloIterations,
          seed: payload.statsSeed
        });
        if(!nemenyi.ok){
          model.ok = false;
          model.message = nemenyi.message || 'Unable to compute Nemenyi comparisons.';
          return model;
        }
        if(nemenyi.footnote){
          methodFootnotes.push(nemenyi.footnote);
        }
        pairs = mapBoxPostHocPairs(nemenyi.pairs, {
          indices,
          groups,
          labels,
          paramEffectMeta,
          nonParamEffectMeta,
          paired: true,
          statKey: 'q',
          statName: 'q',
          pKey: 'p',
          adjPKey: 'p',
          method: 'nemenyi'
        });
      }else{
        for(let i = 0; i < indices.length; i++){
          for(let j = i + 1; j < indices.length; j++){
            const aIdx = indices[i];
            const bIdx = indices[j];
            const aValues = groups[i];
            const bValues = groups[j];
            const r = pairTest(aValues, bValues);
            const statName = r.t !== undefined ? 't' : (r.U !== undefined ? 'U' : (r.W !== undefined ? 'W' : 'stat'));
            const effectMetrics = lognormalRepeatedMeasures
              ? null
              : computeEffectSizeMetrics(aValues, bValues, { paired: statsPaired });
            const formattedParamEffect = paramEffectMeta ? formatEffectValue(effectMetrics?.parametric?.[paramEffectMeta.value], paramEffectMeta) : null;
            const formattedNonParamEffect = nonParamEffectMeta ? formatEffectValue(effectMetrics?.nonParametric?.[nonParamEffectMeta.value], nonParamEffectMeta) : null;
            const diffValue = Number.isFinite(r.diff) ? r.diff : (sampleMoments(aValues).mean - sampleMoments(bValues).mean);
            pairs.push({
              a: i,
              b: j,
              ai: aIdx,
              bi: bIdx,
              p: r.p,
              diff: diffValue,
              ciLow: r.ciLow,
              ciHigh: r.ciHigh,
              differenceScale: r.scale === 'ratio' ? 'ratio' : 'difference',
              stat: r[statName],
              statName,
              df: r.df,
              labelA: labels[i],
              labelB: labels[j],
              effects: effectMetrics,
              effectParametric: formattedParamEffect,
              effectNonParametric: formattedNonParamEffect,
              method: 'standard'
            });
          }
        }
        if(pairs.length && postHocMode !== 'gamesHowell'){
          const adjusted = applyPValueCorrection(pairs.map(pr => pr.p), payload.statsCorrection);
          adjusted.forEach((adj, idx) => { pairs[idx].adjP = adj; });
        }
      }
    }else if(runPairwise && statsMode === 'reference'){
      const refIndexValue = Number(payload.statsRef);
      const refIdx = indices.indexOf(refIndexValue);
      if(refIdx === -1){
        model.ok = false;
        model.message = 'Select reference column among the chosen groups.';
        return model;
      }
      const refData = groups[refIdx];
      referenceLabel = labels[refIdx];
      if(postHocMode === 'pairedDunnett' || postHocMode === 'pairedMaxT' || postHocMode === 'dunnettT3Reference'){
        const result=postHocMode==='pairedDunnett'
          ? computePairedDunnettComparisons(groups,labels,refIdx,{ciLevel:payload.statsCiLevel})
          : postHocMode==='pairedMaxT'
            ? computePairedMaxTComparisons(groups,labels,refIdx,{ciLevel:payload.statsCiLevel,iterations:payload.statsMonteCarloIterations,seed:payload.statsSeed})
            : computeDunnettT3Comparisons(postHocGroups,labels,{referenceIndex:refIdx,ciLevel:payload.statsCiLevel});
        if(!result.ok){model.ok=false;model.message=result.message;return model;}
        if(result.footnote) methodFootnotes.push(result.footnote);
        if(result.calibration) model.comparisonCalibration=result.calibration;
        pairs=mapBoxPostHocPairs(result.pairs,{
          indices,groups,labels,paramEffectMeta,nonParamEffectMeta,
          paired:postHocMode!=='dunnettT3Reference',statKey:'t',statName:'t',
          pKey:'p',adjPKey:'pAdj',method:postHocMode
        });
      }else if(postHocMode === 'anovaPooled'){
        const pooled=normalizePostHocResultScale(computeAnovaPooledComparisons(postHocGroups,labels,{
          ciLevel:payload.statsCiLevel,
          referenceIndex:refIdx,
          correction:payload.statsCorrection,
          anovaComponents:omnibusAnovaComponents
        }),analysisPlan.lognormal);
        if(!pooled.ok){ model.ok=false; model.message=pooled.message; return model; }
        pairs=mapBoxPostHocPairs(pooled.pairs,{
          indices,groups,labels,paramEffectMeta,nonParamEffectMeta,
          statKey:'t',statName:'t',pKey:'p',adjPKey:'p',method:'anovaPooled'
        }).map((pair,index)=>({
          ...pair,rawP:pooled.pairs[index].p,ciType:pooled.ciType,ciLevel:pooled.ciLevel
        }));
        const correction=resolveEffectiveComparisonCorrection(pairs.map(pair=>pair.rawP),payload.statsCorrection);
        correction.adjustedValues.forEach((value,index)=>{
          pairs[index].adjP=Number.isFinite(value)?value:pairs[index].rawP;
        });
      }else if(postHocMode === 'tukey'){
        const tukey = normalizePostHocResultScale(computeTukeyComparisons(postHocGroups, labels, {
          ciLevel:payload.statsCiLevel,
          referenceIndex:refIdx
        }),analysisPlan.lognormal);
        if(!tukey.ok){
          model.ok = false;
          model.message = tukey.message || 'Unable to compute Tukey HSD.';
          return model;
        }
        if(tukey.footnote){
          methodFootnotes.push(tukey.footnote);
        }
        pairs = tukey.pairs.map(pr => {
          const ai = indices[pr.i];
          const bi = indices[pr.j];
          const effectMetrics = computeEffectSizeMetrics(groups[pr.i], groups[pr.j], { paired: false });
          const formattedParamEffect = paramEffectMeta ? formatEffectValue(effectMetrics.parametric?.[paramEffectMeta.value], paramEffectMeta) : null;
          const formattedNonParamEffect = nonParamEffectMeta ? formatEffectValue(effectMetrics.nonParametric?.[nonParamEffectMeta.value], nonParamEffectMeta) : null;
          return {
            a: pr.i,
            b: pr.j,
            ai,
            bi,
            p: pr.pAdj,
            rawP: null,
            adjP: pr.pAdj,
            stat: pr.q,
            statName: 'q',
            df: pr.df,
            diff: pr.diff,
            ciLow: pr.ciLow,
            ciHigh: pr.ciHigh,
            differenceScale: pr.differenceScale || 'difference',
            labelA: labels[pr.i],
            labelB: labels[pr.j],
            effects: effectMetrics,
            effectParametric: formattedParamEffect,
            effectNonParametric: formattedNonParamEffect,
            method: 'tukey',
            ciType:'simultaneous',
            ciLevel:sanitizeStatsCiLevel(payload.statsCiLevel,0.95)
          };
        });
      }else if(postHocMode === 'gamesHowell'){
        const gh = normalizePostHocResultScale(computeGamesHowellComparisons(postHocGroups, labels, {
          ciLevel:payload.statsCiLevel,
          referenceIndex:refIdx
        }),analysisPlan.lognormal);
        if(!gh.ok){
          model.ok = false;
          model.message = gh.message || 'Unable to compute Games-Howell comparisons.';
          return model;
        }
        if(gh.footnote){
          methodFootnotes.push(gh.footnote);
        }
        pairs = gh.pairs.map(pr => {
          const ai = indices[pr.i];
          const bi = indices[pr.j];
          const effectMetrics = computeEffectSizeMetrics(groups[pr.i], groups[pr.j], { paired: false });
          const formattedParamEffect = paramEffectMeta ? formatEffectValue(effectMetrics.parametric?.[paramEffectMeta.value], paramEffectMeta) : null;
          const formattedNonParamEffect = nonParamEffectMeta ? formatEffectValue(effectMetrics.nonParametric?.[nonParamEffectMeta.value], nonParamEffectMeta) : null;
          return {
            a: pr.i,
            b: pr.j,
            ai,
            bi,
            p: pr.p,
            rawP: null,
            adjP: pr.pAdj,
            stat: pr.q,
            statName: 'q',
            df: pr.df,
            diff: pr.diff,
            ciLow: pr.ciLow,
            ciHigh: pr.ciHigh,
            differenceScale: pr.differenceScale || 'difference',
            labelA: labels[pr.i],
            labelB: labels[pr.j],
            effects: effectMetrics,
            effectParametric: formattedParamEffect,
            effectNonParametric: formattedNonParamEffect,
            method: 'gamesHowell',
            ciType:'simultaneous',
            ciLevel:sanitizeStatsCiLevel(payload.statsCiLevel,0.95)
          };
        });
      }else if(postHocMode === 'tamhaneT2'){
        const tamhane = normalizePostHocResultScale(computeTamhaneT2Comparisons(postHocGroups, labels, { alpha: payload.statsAlpha }),analysisPlan.lognormal);
        if(!tamhane.ok){
          model.ok = false;
          model.message = tamhane.message || 'Unable to compute Tamhane T2 comparisons.';
          return model;
        }
        if(tamhane.footnote){
          methodFootnotes.push(tamhane.footnote);
        }
        const filtered = tamhane.pairs.filter(pair => pair.i === refIdx || pair.j === refIdx);
        pairs = mapBoxPostHocPairs(filtered, {
          indices,
          groups,
          labels,
          paramEffectMeta,
          nonParamEffectMeta,
          statKey: 't',
          statName: 't',
          pKey: 'p',
          adjPKey: 'pAdj',
          method: 'tamhaneT2'
        });
      }else if(postHocMode === 'dunn'){
        const dunn = computeDunnComparisons(groups, labels);
        if(!dunn.ok){
          model.ok = false;
          model.message = dunn.message || "Unable to compute Dunn's test.";
          return model;
        }
        if(dunn.footnote){
          methodFootnotes.push(dunn.footnote);
        }
        const filtered = dunn.pairs.filter(pr => pr.i === refIdx || pr.j === refIdx);
        pairs = filtered.map(pr => {
          const ai = indices[pr.i];
          const bi = indices[pr.j];
          const effectMetrics = computeEffectSizeMetrics(groups[pr.i], groups[pr.j], { paired: false });
          const formattedParamEffect = paramEffectMeta ? formatEffectValue(effectMetrics.parametric?.[paramEffectMeta.value], paramEffectMeta) : null;
          const formattedNonParamEffect = nonParamEffectMeta ? formatEffectValue(effectMetrics.nonParametric?.[nonParamEffectMeta.value], nonParamEffectMeta) : null;
          return {
            a: pr.i,
            b: pr.j,
            ai,
            bi,
            p: pr.p,
            stat: pr.z,
            statName: 'z',
            df: null,
            diff: pr.diff,
            labelA: labels[pr.i],
            labelB: labels[pr.j],
            effects: effectMetrics,
            effectParametric: formattedParamEffect,
            effectNonParametric: formattedNonParamEffect,
            method: 'dunn'
          };
        });
        if(pairs.length && postHocMode !== 'gamesHowell'){
          const adjusted = applyPValueCorrection(pairs.map(pr => pr.p), payload.statsCorrection);
          adjusted.forEach((adj, idx) => { pairs[idx].adjP = adj; });
        }
      }else if(postHocMode === 'friedmanDunn'){
        const result=computeSelectedFriedmanDunn(refIdx);
        if(!result.ok){model.ok=false;model.message=result.message;return model;}
        pairs=result.pairs;
        if(result.footnote) methodFootnotes.push(result.footnote);
      }else if(postHocMode === 'nemenyi'){
        const nemenyi = computeNemenyiComparisons(groups, labels, {
          resamplingMode: payload.statsResamplingMode,
          iterations: payload.statsMonteCarloIterations,
          seed: payload.statsSeed
        });
        if(!nemenyi.ok){
          model.ok = false;
          model.message = nemenyi.message || 'Unable to compute Nemenyi comparisons.';
          return model;
        }
        if(nemenyi.footnote){
          methodFootnotes.push(nemenyi.footnote);
        }
        const filtered = nemenyi.pairs.filter(pair => pair.i === refIdx || pair.j === refIdx);
        pairs = mapBoxPostHocPairs(filtered, {
          indices,
          groups,
          labels,
          paramEffectMeta,
          nonParamEffectMeta,
          paired: true,
          statKey: 'q',
          statName: 'q',
          pKey: 'p',
          adjPKey: 'p',
          method: 'nemenyi'
        });
      }else if(postHocMode === 'dunnett' || postHocMode === 'dunnettT3' || postHocMode==='dunnettTest'){
        const dunnett = normalizePostHocResultScale((postHocMode==='dunnettTest'?computeDunnettComparisons:computeControlSidakComparisons)(postHocGroups, labels, refIdx, {
          unequalVariances: postHocMode === 'dunnettT3',
          alpha: payload.statsAlpha,
          ciLevel: payload.statsCiLevel
        }),analysisPlan.lognormal);
        if(!dunnett.ok){
          model.ok = false;
          model.message = dunnett.message || 'Unable to compute Pooled t + Sidak versus control comparisons.';
          return model;
        }
        if(dunnett.footnote){
          methodFootnotes.push(dunnett.footnote);
        }
        pairs = dunnett.pairs.map(pr => {
          const ai = indices[pr.i];
          const bi = indices[pr.j];
          const effectMetrics = computeEffectSizeMetrics(groups[pr.i], groups[pr.j], { paired: false });
          const formattedParamEffect = paramEffectMeta ? formatEffectValue(effectMetrics.parametric?.[paramEffectMeta.value], paramEffectMeta) : null;
          const formattedNonParamEffect = nonParamEffectMeta ? formatEffectValue(effectMetrics.nonParametric?.[nonParamEffectMeta.value], nonParamEffectMeta) : null;
          return {
            a: pr.i,
            b: pr.j,
            ai,
            bi,
            p: pr.p,
            adjP: pr.pAdj,
            stat: pr.t,
            statName: 't',
            df: pr.df,
            diff: pr.diff,
            ciLow: pr.ciLow,
            ciHigh: pr.ciHigh,
            differenceScale: pr.differenceScale || 'difference',
            labelA: labels[pr.i],
            labelB: labels[pr.j],
            effects: effectMetrics,
            effectParametric: formattedParamEffect,
            effectNonParametric: formattedNonParamEffect,
            method: postHocMode
          };
        });
      }else{
        indices.forEach((idx, i) => {
          if(i === refIdx) return;
          const compareValues = groups[i];
          const r = pairTest(refData, compareValues);
          const statName = r.t !== undefined ? 't' : (r.U !== undefined ? 'U' : (r.W !== undefined ? 'W' : 'stat'));
          const effectMetrics = computeEffectSizeMetrics(refData, compareValues, { paired: statsPaired });
          const formattedParamEffect = paramEffectMeta ? formatEffectValue(effectMetrics.parametric?.[paramEffectMeta.value], paramEffectMeta) : null;
          const formattedNonParamEffect = nonParamEffectMeta ? formatEffectValue(effectMetrics.nonParametric?.[nonParamEffectMeta.value], nonParamEffectMeta) : null;
          const diffValue = Number.isFinite(r.diff) ? r.diff : (sampleMoments(refData).mean - sampleMoments(compareValues).mean);
          pairs.push({
            a: refIdx,
            b: i,
            ai: refIndexValue,
            bi: idx,
            p: r.p,
            diff: diffValue,
            ciLow: r.ciLow,
            ciHigh: r.ciHigh,
            differenceScale: r.scale === 'ratio' ? 'ratio' : 'difference',
            labelA: labels[refIdx],
            labelB: labels[i],
            stat: r[statName],
            statName,
            df: r.df,
            effects: effectMetrics,
            effectParametric: formattedParamEffect,
            effectNonParametric: formattedNonParamEffect,
            method: 'standard'
          });
        });
        if(pairs.length && postHocMode !== 'gamesHowell'){
          const adjusted = applyPValueCorrection(pairs.map(pr => pr.p), payload.statsCorrection);
          adjusted.forEach((adj, idx) => { pairs[idx].adjP = adj; });
        }
      }
    }

    if(enteredSummary && runPairwise && (!pairs.length || pairs.some(pair=>!isValidProbability(pair.p) || !isValidProbability(pair.adjP)))) return {...model,ok:false,message:"At least one requested mean comparison is not estimable."};
    model.correctionCount = pairs.length;
    model.effectiveComparisonMethod = runPairwise
      ? resolvePostHocInferenceMethod(postHocMode, payload.statsCorrection, pairs.length) : 'none';
    const noRawPProcedures=new Set(['tukey','gamesHowell','nemenyi']);
    pairs.forEach(pair=>{
      if(!Object.prototype.hasOwnProperty.call(pair,'rawP')){
        pair.rawP=noRawPProcedures.has(postHocMode) ? null : (Number.isFinite(pair.p) ? pair.p : null);
      }
      if(!Number.isFinite(pair.adjP)){
        pair.adjP=Number.isFinite(pair.p) ? pair.p : null;
      }
    });
    const pairDfs=Array.from(new Set(pairs.map(pair=>Number(pair.df)).filter(Number.isFinite)));
    const simultaneousCiMethods=new Set(['tukey','gamesHowell','tamhaneT2','dunnett','dunnettT3','dunnettTest','dunnettT3Test','pairedDunnett','pairedMaxT','dunnettT3Reference']);
    const ciType=postHocMode==='anovaPooled'
      ? (pairs[0]?.ciType || 'nominal')
      : postHocMode==='dunnett' || postHocMode==='dunnettT3'
      ? 'sidak-adjusted-marginal'
      : simultaneousCiMethods.has(postHocMode)
      ? 'simultaneous'
      : (postHocMode==='nemenyi' ? 'none' : 'nominal');
    const ciLevel=sanitizeStatsCiLevel(payload.statsCiLevel,0.95);
    pairs.forEach(pair=>{
      if(!pair.ciType){
        pair.ciType=ciType;
      }
      if(!Number.isFinite(pair.ciLevel) && ciType!=='none'){
        pair.ciLevel=ciLevel;
      }
    });
    model.effectiveAnalysisSpec={
      schemaVersion:'box-effective-analysis-v1',
      primaryAnalysisId:computeOmnibusOverall ? omnibusPlan.id : analysisPlan.id,
      pairwiseAnalysisId:runPairwise && computeOmnibusOverall && omnibusPlan.id !== analysisPlan.id ? analysisPlan.id : null,
      requestedPostHoc:postHocResolution.requestedProcedure,
      effectivePostHoc:postHocMode,
      postHocAutomatic:postHocResolution.automatic,
      comparisonScope:runPairwise ? (statsMode==='all'?'all-pairwise':statsMode) : 'none',
      omnibusAnalysisId:computeOmnibusOverall ? omnibusPlan.id : null,
      design:statsPaired?'paired':'independent',
      groupCount:indices.length,
      pairwiseTest:effectivePostHocResolution.pairwiseTest,
      varianceEstimator:effectivePostHocResolution.varianceEstimator,
      degreesOfFreedom:pairDfs.length===1?pairDfs[0]:null,
      degreesOfFreedomByComparison:pairDfs.length>1
        ? pairs.map(pair=>({ comparison:`${pair.labelA || labels[pair.a]} vs ${pair.labelB || labels[pair.b]}`, df:Number.isFinite(pair.df)?pair.df:null }))
        : null,
      ...(pairs.some(pair=>Number.isFinite(pair.calibrationDf))
        ? { calibrationDegreesOfFreedomByComparison:pairs.map(pair=>({
          comparison:pair.labelA + ' vs ' + pair.labelB, df:pair.calibrationDf
        })) } : {}),
      ...(model.comparisonCalibration ? {comparisonCalibration:model.comparisonCalibration} : {}),
      correctionMethod:model.effectiveComparisonMethod,
      configuredCorrection:runPairwise ? (payload.statsCorrection || DEFAULT_CORRECTION) : 'none',
      correctionFamilySize:pairs.length,
      alpha:sanitizeStatsAlpha(payload.statsAlpha,0.05),
      effectiveAlternative:effectivePostHocResolution.effectiveAlternative || sanitizeStatsAlternative(payload.statsAlternative),
      ciLevel,
      ciType:runPairwise ? ciType : null,
      analysisScale:analysisPlan.lognormal?'log':'original',
      reportingScale:analysisPlan.lognormal?'geometric-mean-ratio':'mean-difference'
    };
    model.pairs = pairs;

    if(pairs.length || overall){
      let correctionMeta;
      if(postHocMode === 'tukey'){
        correctionMeta = { key: 'tukey', label: 'Tukey HSD', shortLabel: 'Tukey HSD', footnote: null };
      }else if(postHocMode === 'gamesHowell'){
        correctionMeta = { key: 'gamesHowell', label: 'Games-Howell', shortLabel: 'Games-Howell', footnote: null };
      }else if(postHocMode === 'tamhaneT2'){
        correctionMeta = { key: 'tamhaneT2', label: 'Tamhane T2', shortLabel: 'Tamhane T2', footnote: null };
      }else if(postHocMode === 'nemenyi'){
        correctionMeta = { key: 'nemenyi', label: 'Nemenyi', shortLabel: 'Friedman max-T', footnote: null };
      }else if(postHocMode==='dunnettTest' || postHocMode==='dunnettT3Test'
        || postHocMode==='pairedDunnett' || postHocMode==='pairedMaxT' || postHocMode==='dunnettT3Reference'){
        correctionMeta={key:postHocMode,label:POST_HOC_META[postHocMode].label,shortLabel:POST_HOC_META[postHocMode].shortLabel,footnote:null};
      }else if(postHocMode === 'dunnett'){
        correctionMeta = { key: 'dunnett', label: 'Pooled t + Sidak versus control', shortLabel: 'Control + Sidak', footnote: null };
      }else if(postHocMode === 'dunnettT3'){
        correctionMeta = { key: 'dunnettT3', label: 'Welch + Sidak versus control', shortLabel: 'Control Welch + Sidak', footnote: null };
      }else{
        correctionMeta = resolveCorrectionMeta(model.effectiveComparisonMethod, pairs.length);
      }
      const footnotes = [];
      if(model.effectiveComparisonMethod !== 'none' && correctionMeta.footnote){
        footnotes.push(correctionMeta.footnote);
      }
      methodFootnotes.forEach(note => { if(note) footnotes.push(note); });

      if(!overall && statsMode === 'reference'){
        const summaryRows = [
          { metric: 'Pairwise test', value: `${analysisPlan.label} vs reference` },
          { metric: 'Comparison scope', value: 'Versus reference' },
          { metric: 'Comparisons', value: String(pairs.length) },
          { metric: 'Reference group', value: referenceLabel || '-' }
        ];
        if(pairs.length > 1){
          summaryRows.push({ metric: 'Multiplicity control', value: correctionMeta.label });
        }
        model.tables.push({
          caption: 'Analysis summary',
          section: 'summary',
          columns: [
            { key: 'metric', label: 'Metric', align: 'left', index: 0 },
            { key: 'value', label: 'Value', align: 'left', index: 1 }
          ],
          rows: summaryRows,
          footnotes: [],
          options: { fileName: 'box-analysis-summary', contextLabel: 'box-analysis-summary' }
        });
      }

      if(overall){
        const overallMeta={
          anova:{ label:'One-way ANOVA',statName:'F',statKey:'F',dfKind:'f' },
          welchAnova:{ label:'Welch ANOVA',statName:'F',statKey:'F',dfKind:'f' },
          brownForsytheAnova:{label:'Brown–Forsythe ANOVA',statName:'F',statKey:'F',dfKind:'f'},
          lognormalAnova:{ label:'Lognormal one-way ANOVA',statName:'F',statKey:'F',dfKind:'f' },
          lognormalWelchAnova:{ label:'Lognormal Welch ANOVA',statName:'F',statKey:'F',dfKind:'f' },
          rmAnova:{ label:'Repeated-measures ANOVA',statName:'F',statKey:'F',dfKind:'f' },
          lognormalRmAnova:{ label:'Lognormal repeated-measures ANOVA',statName:'F',statKey:'F',dfKind:'f' },
          kruskalWallis:{ label:'Kruskal–Wallis test',statName:'H',statKey:'H',dfKind:'single' },
          friedman:{ label:'Friedman test',statName:'Q',statKey:'Q',dfKind:'single' }
        }[overall.method] || { label:analysisPlan.label,statName:'Statistic',statKey:'stat',dfKind:'single' };
        const statValue=overall[overallMeta.statKey];
        const overallRows = [
          { metric: 'Overall test', value: overallMeta.label },
          { metric: overallMeta.statName, value: Number.isFinite(statValue) ? statValue.toFixed(4) : '-' }
        ];
        if(overallMeta.dfKind==='f'){
          overallRows.push({ metric:'df',value:`${formatDegreesOfFreedom(overall.df1)}, ${formatDegreesOfFreedom(overall.df2)}` });
        }else if(overall?.df != null){
          overallRows.push({ metric: 'df', value: formatDegreesOfFreedom(overall.df) });
        }
        const isLognormalRm=overall.method==='lognormalRmAnova';
        overallRows.push({
          metric:isLognormalRm?'p-value (GG, primary)':'p-value',
          value:createPValueCell(overall.p),
          pValueRaw:overall.p,
          inferenceRole:'overall'
        });
        // F-type and omnibus rank tests are single-tailed by construction; a
        // one-/two-sided statement only belongs on tests that honour it.
        const honoursAlternative = !['anova','welchAnova','brownForsytheAnova','lognormalAnova','lognormalWelchAnova','rmAnova','lognormalRmAnova','kruskalWallis','friedman'].includes(overall.method);
        if(honoursAlternative){
          overallRows.push({
            metric: 'Alternative',
            value: formatAlternativeLabel(analysisPlan.options?.alternative || payload.statsAlternative)
          });
        }
        // Omnibus tests estimate an explained-variance effect just as pairwise
        // tests estimate a standardized difference; report it instead of only
        // the test statistic.
        const omnibusEffectRows = [];
        if(Number.isFinite(overall.partialEtaSquared)){
          omnibusEffectRows.push({ metric: 'Effect (ηp²)', value: overall.partialEtaSquared.toFixed(3) });
        }
        if(Number.isFinite(overall.etaSquared)){
          omnibusEffectRows.push({ metric: 'Effect (η²)', value: overall.etaSquared.toFixed(3) });
        }
        if(Number.isFinite(overall.omegaSquared)){
          omnibusEffectRows.push({ metric: 'Effect (ω²)', value: overall.omegaSquared.toFixed(3) });
        }
        if(Number.isFinite(overall.epsilonSquared)){
          omnibusEffectRows.push({ metric: 'Effect (ε²)', value: overall.epsilonSquared.toFixed(3) });
        }
        if(Number.isFinite(overall.kendallsW)){
          omnibusEffectRows.push({ metric: "Effect (Kendall's W)", value: overall.kendallsW.toFixed(3) });
        }
        omnibusEffectRows.forEach(row => overallRows.push(row));
        // The primary effect in persisted analysisSpec must belong to the
        // *omnibus* test, not the d/Cliff's delta used for pairwise contrasts.
        // Keep pairwise and omnibus effects distinct even when both tables
        // are included in the same report.
        const pairwiseEstimator = model.effectReporting?.primaryEstimator || null;
        const omnibusEffects = omnibusEffectRows.map(row => ({
          label: row.metric,
          estimator: row.metric.replace(/^Effect \(/, '').replace(/\)$/, ''),
          value: row.value
        }));
        model.effectReporting = {
          ...model.effectReporting,
          policy: pairs.length ? 'test-matched-omnibus-and-pairwise' : 'test-matched-omnibus-only',
          primaryLabel: omnibusEffects[0]?.label || null,
          primaryEstimator: omnibusEffects[0]?.estimator || null,
          primaryTooltip: omnibusEffects.length ? 'Omnibus magnitude; see the effect definitions in the overall table.' : null,
          omnibusEffects,
          pairwiseEstimator:pairs.length ? pairwiseEstimator : null
        };
        if(omnibusEffectRows.length){
          overallFootnotes.push('Effect sizes describe the omnibus test: η² is the share of total variance explained, ω² is its less biased population estimate, ηp² is the share of effect-plus-error variance, ε² is the rank-based Kruskal–Wallis effect, and Kendall’s W is the Friedman concordance.');
        }
        if((overall.method === 'rmAnova' || isLognormalRm)
          && overall.primaryCorrection !== 'uncorrected'){
          overallRows.push({metric:'Primary inference',value:overall.primaryCorrection==='greenhouse-geisser'
            ? 'Greenhouse–Geisser' : 'Huynh–Feldt'});
        }
        if(isLognormalRm){
          overallRows.push({metric:'Complete subjects',value:String(overall.subjectCount)});
          overallRows.push({metric:'Incomplete subjects excluded',value:String(overall.excludedRows || 0)});
          overallRows.push({metric:'p-value (uncorrected)',value:createPValueCell(overall.pUncorrected),pValueRaw:overall.pUncorrected});
          overall.geometricMeans.forEach((value,index)=>{
            overallRows.push({metric:`Geometric mean (${labels[index] || `Group ${index+1}`})`,value:formatStatNumber(value)});
          });
        }
        if(overall.method === 'rmAnova' || isLognormalRm){
          if(Number.isFinite(overall.ggEpsilon)){
            overallRows.push({ metric: 'GG ε', value: overall.ggEpsilon.toFixed(4) });
          }
          if(!isLognormalRm && Number.isFinite(overall.ggP)
            && overall.primaryCorrection!=='greenhouse-geisser'){
            overallRows.push({ metric: 'p-value (GG, supplementary)', value: createPValueCell(overall.ggP), pValueRaw: overall.ggP, inferenceRole: 'supplementary' });
          }
          if(!isLognormalRm && overall.primaryCorrection!=='uncorrected'
            && Number.isFinite(overall.pUncorrected)){
            overallRows.push({metric:'p-value (uncorrected, supplementary)',
              value:createPValueCell(overall.pUncorrected),pValueRaw:overall.pUncorrected,inferenceRole:'supplementary'});
          }
          if(Number.isFinite(overall.hfEpsilon)){
            overallRows.push({ metric: 'HF ε', value: overall.hfEpsilon.toFixed(4) });
          }
          if(Number.isFinite(overall.hfP) && overall.primaryCorrection!=='huynh-feldt'){
            overallRows.push({
              metric:'p-value (HF, supplementary)',
              value:createPValueCell(overall.hfP),
              pValueRaw:overall.hfP,
              inferenceRole:'overall'
            });
          }
        }
        model.tables.push({
          caption: 'Overall test summary',
          section: 'summary',
          columns: [
            { key: 'metric', label: 'Metric', align: 'left', index: 0 },
            { key: 'value', label: 'Value', align: 'left', index: 1 }
          ],
          rows: overallRows,
          footnotes: overallFootnotes.slice(),
          options: { fileName: 'box-overall-test', contextLabel: 'box-overall' }
        });
      }

      if(pairs.length){
      const ratioScale=analysisPlan.lognormal || analysisPlan.id==='ratioT' || pairs.some(pair=>pair.differenceScale==='ratio');
      const rankBasedComparisons=statisticsEffectIsRanked(analysisPlan) && !ratioScale;
      const comparisonAlternative = sanitizeStatsAlternative(analysisPlan.options?.alternative || payload.statsAlternative);
      const hasDirectionalInterval = pairs.some(pair => pair.ciLow === -Infinity || pair.ciHigh === Infinity)
        || (rankBasedComparisons && comparisonAlternative !== 'two-sided');
      const ciLabel=`${formatPercentLabel(ciLevel)}${lognormalRepeatedMeasures?' nominal':ciType==='bonferroni-adjusted-marginal'?' Bonferroni-adjusted':ciType==='sidak-adjusted-marginal'?' Sidak-adjusted':ciType==='simultaneous'?' simultaneous':(ciType==='nominal' && postHocMode==='anovaPooled'?' nominal':'')}${hasDirectionalInterval ? ' one-sided' : ''} CI`;
      let rankShiftUnavailable=false;
      const pairRows = pairs.map(pr => {
        const rankShift=rankBasedComparisons
          ? hodgesLehmannTwoSample(groups[pr.a], groups[pr.b], {
            paired: statsPaired,
            ciLevel,
            alternative: analysisPlan.options?.alternative || payload.statsAlternative
          })
          : null;
        if(rankShift && rankShift.available === false){
          rankShiftUnavailable=true;
        }
        const shiftLow=rankBasedComparisons ? (rankShift?.available ? rankShift.ciLow : NaN) : pr.ciLow;
        const shiftHigh=rankBasedComparisons ? (rankShift?.available ? rankShift.ciHigh : NaN) : pr.ciHigh;
        const reportedDifference=rankBasedComparisons
          ? (rankShift?.available ? rankShift.estimate : NaN)
          : pr.diff;
        return {
          comparison: `${pr.labelA ?? labels[pr.a]} vs ${pr.labelB ?? labels[pr.b]}`,
          statistic: `${pr.statName} = ${Number.isFinite(pr.stat) ? pr.stat.toFixed(4) : '-'}`,
          df: formatDegreesOfFreedom(pr.df),
          difference: Number.isFinite(reportedDifference)
            ? formatStatNumber(reportedDifference)
            : '-',
          ci: formatConfidenceInterval(shiftLow, shiftHigh),
          padj: createPValueCell(pr.adjP),
          ...(lognormalRepeatedMeasures ? {} : {
            effectParametric:pr.effectParametric,
            effectNonParametric:pr.effectNonParametric
          })
        };
      });
      if(rankBasedComparisons){
        footnotes.push(rankShiftUnavailable
          ? 'Hodges–Lehmann shifts and intervals were unavailable for one or more comparisons (size limit); those cells show “–”, never a substituted mean difference. Other estimable rows use a rank-based asymptotic interval.'
          : 'The difference column reports the Hodges–Lehmann shift (A − B) with an asymptotic rank-based interval, matching the estimand of the rank test.');
      }
      if(referenceLabel){
        footnotes.push(`Reference group: ${referenceLabel}`);
      }
      if(lognormalRepeatedMeasures){
        footnotes.push('Confidence intervals are nominal per-comparison intervals; p-values use the stated multiplicity correction.');
      }
      if(!lognormalRepeatedMeasures){
        effectFootnotes.forEach(note => footnotes.push(note));
      }
      const postHocPLabels = {
        tukey: 'p (Tukey HSD)',
        gamesHowell: 'p (Games-Howell)',
        tamhaneT2: 'p (Tamhane T2)',
        nemenyi: 'p (Nemenyi)',
        dunnettTest:'p (Dunnett)',
        dunnettT3Test:'p (Dunnett T3)',
        pairedDunnett:'p (approx. matched Dunnett)',
        pairedMaxT:'p (matched max-T)',
        dunnettT3Reference:'p (control Dunnett T3)',
        dunnett: 'p (Pooled t + Sidak versus control)',
        dunnettT3: 'p (Welch + Sidak versus control)'
      };
      const pLabel = postHocPLabels[postHocMode]
        || formatAdjustedPLabel(model.effectiveComparisonMethod, correctionMeta);
      const isSinglePrimaryComparison = !overall && pairs.length === 1;
      model.tables.push({
        caption: isSinglePrimaryComparison
          ? 'Overall test summary'
          : (statsMode === 'reference' ? 'Comparisons vs reference' : 'Pairwise comparisons'),
        section: isSinglePrimaryComparison ? 'summary' : 'comparisons',
        columns: [
          { key: 'comparison', label: 'Comparison', align: 'left', index: 0 },
          { key: 'statistic', label: 'Statistic', align: 'left', index: 1 },
          { key: 'df', label: 'df', align: 'right', index: 2 },
          { key: 'difference', label: ratioScale ? 'Geometric mean ratio (A/B)' : (rankBasedComparisons ? 'Hodges–Lehmann shift' : 'Mean difference'), align: 'right', index: 3 },
          { key: 'ci', label: ciLabel, align: 'right', index: 4 },
          { key: 'padj', label: pLabel, align: 'right', index: 5, inferenceRole: 'comparison' },
          ...(lognormalRepeatedMeasures ? [] : buildEffectColumns(paramEffectMeta, nonParamEffectMeta, 6))
        ],
        rows: pairRows,
        footnotes,
        options: { fileName: 'box-pairwise-comparisons', contextLabel: 'box-pairs' }
      });
      }
    }

    if(model.ok && !model.message){ model.report=buildBoxStatsReport(model,payload); }
    return model;
  }

  // One grouped control specification, shared by presentation and dispatch.
  // Legacy comparisons are decoded, not silently reinterpreted.
  const GROUPED_DESIGNS=Object.freeze({
    independent:'Independent observations',
    nested:'Repeated within groups',
    crossed:'Repeated across both factors',
    fixedRow:'Rows are a third fixed factor'
  });
  const GROUPED_SCOPE_LABELS=Object.freeze({
    none:'None (overall tests only)',
    groupsWithinCondition:'Groups within each condition',
    conditionsWithinGroup:'Conditions within each group',
    simpleEffects:'Both directions (simple effects)',
    cellMeans:'All cell means',
    groupMarginals:'Group marginal means',
    conditionMarginals:'Condition marginal means'
  });
  const GROUPED_MODELS=Object.freeze({
    twoWayAnova:{label:'Two-way ANOVA',designs:['independent'],postHoc:'twoWayAnovaPostHoc',scopes:SUMMARY_GROUPED_SCOPES,corrections:['none','bonferroni','sidak'],assumptions:'Independent observations, normal errors and common residual variance. Type III tests; unequal N is allowed.'},
    multipleComparisons:{label:'Pairwise t-tests',designs:['independent','nested'],scopes:['groupsWithinCondition','conditionsWithinGroup','cellMeans'],assumptions:'Independent comparisons use Welch tests; repeated conditions within a group use paired tests. No omnibus model is fitted.'},
    rowTTests:{label:'Welch tests (complete rows)',designs:['independent','nested'],scopes:['groupsWithinCondition'],fixedFamily:true,assumptions:'Uses complete numeric spreadsheet rows only; groups must be independent within each condition. All contrasts form one family.'},
    mixedEffectsREML:{label:'Mixed-effects model (REML)',designs:['nested'],postHoc:'mixedEffectsREMLPostHoc',scopes:['groupsWithinCondition','conditionsWithinGroup','simpleEffects','groupMarginals','conditionMarginals','cellMeans'],corrections:['none','holm','bonferroni'],assumptions:'Kenward-Roger inference. Gaussian random intercepts and residuals with common variances; compound-symmetric covariance; missing at random conditional on the model.'},
    nestedRepeatedTwoWay:{label:'Mixed ANOVA (two conditions)',designs:['nested'],assumptions:'Independent subjects within groups; exactly two repeated conditions, complete balanced data and normal errors.'},
    rowRandomMixed:{label:'Fully repeated two-way ANOVA',designs:['crossed'],assumptions:'Each complete row represents the same subject in every cell. Greenhouse-Geisser primary inference.'},
    threeWayAnova:{label:'Unreplicated three-factor ANOVA',designs:['fixedRow'],assumptions:'Rows are a genuine fixed experimental factor; the three-way interaction is the error term.'}
  });
  function resolveGroupedAnalysisPlan(settings={},data={},correction='none'){
    const analysis=settings.analysis||'twoWayAnova';
    const modelId=analysis==='twoWayAnovaPostHoc'?'twoWayAnova':analysis==='mixedEffectsREMLPostHoc'?'mixedEffectsREML':analysis;
    const model=Object.hasOwn(GROUPED_MODELS,modelId)?GROUPED_MODELS[modelId]:null;
    if(!model)return {ok:false,message:'Unknown grouped statistical model.'};
    const entered=data.inputKind==='summary';
    const comparing=!!model.scopes&&(!model.postHoc||analysis===model.postHoc);
    const scope=comparing?(model.fixedFamily?'groupsWithinCondition':settings.comparisonScope||'groupsWithinCondition'):'none';
    const explicit=settings.comparisonDesign;
    const pairwise=modelId==='multipleComparisons'||modelId==='rowTTests';
    const legacyMarginal=modelId==='multipleComparisons'&&['groupMarginals','conditionMarginals'].includes(scope)&&!explicit&&!entered;
    const legacyPairwise=modelId==='multipleComparisons'&&!explicit&&!entered;
    const design=pairwise
      ? explicit||(legacyPairwise&&scope==='conditionsWithinGroup'?'nested':'independent')
      : model.designs[0];
    const designs=Object.entries(GROUPED_DESIGNS).filter(([id])=>!entered||id==='independent');
    const models=Object.entries(GROUPED_MODELS).filter(([id,m])=>m.designs.includes(design)&&(!entered||SUMMARY_GROUPED_ANALYSES.includes(id)))
      .map(([id,m])=>[id,entered&&id==='rowTTests'?{...m,label:'Per-condition Welch tests',assumptions:'Independent cell summaries; all contrasts form one family. No individual observations are reconstructed.'}:m]);
    let scopes=model.scopes?.slice()||[];
    if(modelId==='multipleComparisons'&&design==='nested')scopes=scopes.filter(x=>x!=='cellMeans');
    if(legacyMarginal)scopes.push(scope);
    if(model.postHoc)scopes.unshift('none');
    const familyMode=model.fixedFamily?'global':settings.multiplicityFamily==='global'?'global':'within-scope';
    const G=Number(data.groupsCount)||0;
    let C=Number(data.conditionsCount)||0;
    if(modelId==='mixedEffectsREML'&&Array.isArray(data.observedCellData)){
      C=Array.from({length:C},(_,c)=>c).filter(c=>data.observedCellData.some(row=>row[c]?.length)).length;
    }
    const choose2=n=>n*(n-1)/2;
    const families=[];
    const append=(n,k)=>{if(k>0)for(let i=0;i<n;i++)families.push(k);};
    if(scope==='groupsWithinCondition'||scope==='simpleEffects')append(C,choose2(G));
    if(scope==='conditionsWithinGroup'||scope==='simpleEffects')append(G,choose2(C));
    if(scope==='groupMarginals')append(1,choose2(G));
    if(scope==='conditionMarginals')append(1,choose2(C));
    if(scope==='cellMeans')append(1,choose2(G*C));
    const total=families.reduce((a,b)=>a+b,0);
    const familySizes=familyMode==='global'&&total?[total]:families;
    const method=scope==='none'||!familySizes.some(n=>n>1)?'none':correction;
    const inferenceLabel=modelId==='mixedEffectsREML'?'Kenward-Roger inference':
      modelId==='twoWayAnova'&&comparing?'ANOVA-pooled t-tests':
      modelId==='multipleComparisons'?(legacyMarginal?'Original row-based marginal tests':
        design==='nested'&&scope==='conditionsWithinGroup'?'Paired t-tests':'Welch t-tests'):
      modelId==='rowTTests'?'Welch t-tests':null;
    const ok=model.designs.includes(design)&&(!entered||design==='independent'&&SUMMARY_GROUPED_ANALYSES.includes(analysis))
      &&(!comparing||scope!=='none'&&scopes.includes(scope))
      &&(!comparing||!model.corrections||model.corrections.includes(correction));
    const eligibilityMessage=modelId==='nestedRepeatedTwoWay'&&C!==2
      ? 'This ANOVA requires exactly two repeated conditions.'
      : ['twoWayAnova','mixedEffectsREML','rowRandomMixed','threeWayAnova'].includes(modelId)&&C<2
        ? 'This model requires at least two observed conditions.' : null;
    return {ok,message:ok?null:'The selected design, model, comparison scope or correction is not supported.',
      eligibilityMessage,inferenceLabel,
      analysis,modelId,model,design,designs,models,scopes,scope,scopeLabels:GROUPED_SCOPE_LABELS,
      comparing,pairwise,legacyMarginal,legacyPairwise,familyMode,familySizes,total,method,
      naturalFamilyCount:families.length};
  }
  function analyzeGroupedMultipleComparisons(data, options={}){
    const scope=String(options.comparisonScope || 'groupsWithinCondition');
    const correction=options.correction || DEFAULT_CORRECTION;
    const ciLevel=sanitizeStatsCiLevel(options.ciLevel,0.95);
    const rows=[];
    const groupsCount=Number(data.groupsCount)||0;
    const conditionsCount=Number(data.conditionsCount)||0;
    const groupLabels=Array.isArray(data.groupLabels)?data.groupLabels:[];
    const conditionLabels=Array.isArray(data.conditionLabels)?data.conditionLabels:[];
    const entered=data.inputKind==='summary';
    const validation=entered ? validateGroupedSummary(data) : null;
    if(validation && !validation.ok) return validation;
    if(entered && !SUMMARY_GROUPED_SCOPES.includes(scope)) return {ok:false,message:'The requested marginal comparison requires observation-level data.'};
    const fitted=options.factorial || null;
    const comparisonDesign=options.comparisonDesign;
    if(comparisonDesign && (!['independent','nested'].includes(comparisonDesign)
      || (entered&&comparisonDesign!=='independent')
      || !['groupsWithinCondition','conditionsWithinGroup','cellMeans'].includes(scope)
      || (comparisonDesign==='nested'&&scope==='cellMeans')))
      return {ok:false,message:'Unsupported comparison design and scope.'};
    if(fitted && (!SUMMARY_GROUPED_SCOPES.includes(options.comparisonScope)
      || !['global','within-scope'].includes(options.multiplicityFamily)||!['none','bonferroni','sidak'].includes(correction)))
      return {ok:false,message:'ANOVA-pooled comparisons require a supported cell scope and none, Bonferroni or Sidak correction.'};
    const observed=fitted ? fitted.cells : entered ? data.cellMoments
      : Array.isArray(data.observedCellData) && data.observedCellData.length ? data.observedCellData : data.cellData;
    let unavailable=false;
    const addComparison=(labelA,labelB,sampleA,sampleB,paired,familyKey,cellA,cellB)=>{
      const result=fitted ? pooledMeanContrast(sampleA,sampleB,fitted.mse,fitted.dfError)
        : paired ? tTestPaired(sampleA,sampleB,{ alternative:'two-sided',ciLevel }) : tTest(sampleA,sampleB,{ alternative:'two-sided',ciLevel });
      if(result?.available===false || !Number.isFinite(result?.p)){
        unavailable=true;
        return;
      }
      // Grouped comparisons are t-tests, so they estimate the same effect as
      // any other t-test; the table format must not be what decides coverage.
      const effects=computeEffectSizeMetrics(sampleA,sampleB,{ paired });
      const effect=formatEffectValue(effects.parametric.cohenD, { format: 'decimal' });
      rows.push({
        comparison:`${labelA} vs ${labelB}`,
        familyKey,
        ...(Number.isInteger(cellA)&&Number.isInteger(cellB)?{cellA,cellB}:{}),
        method:fitted?'ANOVA-pooled t-test':paired?'Paired t-test':'Welch t-test',
        ...(fitted ? {se:result.se} : {}),
        statistic:result.t,
        df:result.df,
        p:result.p,
        difference:result.diff,
        ciLow:result.ciLow,
        ciHigh:result.ciHigh,
        effects,
        effect,
        paired
      });
    };
    if(scope==='groupsWithinCondition'){
      for(let condition=0; condition<conditionsCount; condition+=1){
        for(let a=0; a<groupsCount; a+=1){
          for(let b=a+1; b<groupsCount; b+=1){
            addComparison(`${groupLabels[a]||`Group ${a+1}`} @ ${conditionLabels[condition]||`Condition ${condition+1}`}`,`${groupLabels[b]||`Group ${b+1}`} @ ${conditionLabels[condition]||`Condition ${condition+1}`}`,observed?.[a]?.[condition]||[],observed?.[b]?.[condition]||[],false,`condition:${condition}`,a*conditionsCount+condition,b*conditionsCount+condition);
          }
        }
      }
    }else if(scope==='conditionsWithinGroup'){
      for(let group=0; group<groupsCount; group+=1){
        for(let a=0; a<conditionsCount; a+=1){
          for(let b=a+1; b<conditionsCount; b+=1){
            if(entered || fitted || comparisonDesign==='independent'){
              addComparison(`${groupLabels[group]} @ ${conditionLabels[a]}`,`${groupLabels[group]} @ ${conditionLabels[b]}`,
                observed[group][a],observed[group][b],false,`group:${group}`,group*conditionsCount+a,group*conditionsCount+b);
              continue;
            }
            const sampleA=[];
            const sampleB=[];
            (Array.isArray(data.allRows)?data.allRows:[]).forEach(row=>{
              const valueA=toFiniteObservation(row?.[group]?.[a]);
              const valueB=toFiniteObservation(row?.[group]?.[b]);
              if(Number.isFinite(valueA)&&Number.isFinite(valueB)){
                sampleA.push(valueA);sampleB.push(valueB);
              }
            });
            addComparison(`${groupLabels[group]||`Group ${group+1}`} @ ${conditionLabels[a]||`Condition ${a+1}`}`,`${groupLabels[group]||`Group ${group+1}`} @ ${conditionLabels[b]||`Condition ${b+1}`}`,sampleA,sampleB,true,`group:${group}`,group*conditionsCount+a,group*conditionsCount+b);
          }
        }
      }
    }else if(scope==='groupMarginals'){
      const samples=Array.from({length:groupsCount},()=>[]);
      (Array.isArray(data.allRows)?data.allRows:[]).forEach(row=>{
        for(let group=0;group<groupsCount;group+=1){
          const values=normalizeFiniteSample(row?.[group]);
          if(values.length) samples[group].push(mean(values));
        }
      });
      for(let a=0;a<groupsCount;a+=1){for(let b=a+1;b<groupsCount;b+=1){addComparison(groupLabels[a]||`Group ${a+1}`,groupLabels[b]||`Group ${b+1}`,samples[a],samples[b],false,'group-marginals');}}
    }else if(scope==='conditionMarginals'){
      const samples=Array.from({length:conditionsCount},()=>[]);
      (Array.isArray(data.allRows)?data.allRows:[]).forEach(row=>{
        for(let condition=0;condition<conditionsCount;condition+=1){
          const values=[];
          for(let group=0;group<groupsCount;group+=1){const value=toFiniteObservation(row?.[group]?.[condition]);if(Number.isFinite(value)) values.push(value);}
          samples[condition].push(values.length ? mean(values) : NaN);
        }
      });
      for(let a=0;a<conditionsCount;a+=1){for(let b=a+1;b<conditionsCount;b+=1){addComparison(conditionLabels[a]||`Condition ${a+1}`,conditionLabels[b]||`Condition ${b+1}`,samples[a],samples[b],true,'condition-marginals');}}
    }else{
      const cells=[];
      for(let group=0;group<groupsCount;group+=1){for(let condition=0;condition<conditionsCount;condition+=1){cells.push({label:`${groupLabels[group]||`Group ${group+1}`} @ ${conditionLabels[condition]||`Condition ${condition+1}`}`,values:observed?.[group]?.[condition]||[]});}}
      for(let a=0;a<cells.length;a+=1){for(let b=a+1;b<cells.length;b+=1){addComparison(cells[a].label,cells[b].label,cells[a].values,cells[b].values,false,'all-cells',a,b);}}
    }
    if((entered || fitted || comparisonDesign) && unavailable) return {ok:false,message:'A requested comparison could not be estimated; the complete multiplicity family is required.'};
    if(!rows.length){return {ok:false,message:'No grouped comparisons could be computed for the selected scope.'};}
    const familyMode=String(options.multiplicityFamily||'within-scope');
    const buckets=new Map();
    rows.forEach(row=>{
      const key=familyMode==='global'?'global':row.familyKey;
      if(!buckets.has(key)) buckets.set(key,[]);
      buckets.get(key).push(row);
    });
    let hasAdjustedFamily=false;
    for(const bucket of buckets.values()){
      const familyCorrection=resolveEffectiveComparisonCorrection(bucket.map(row=>row.p),correction);
      if(familyCorrection.hasAdjustment)hasAdjustedFamily=true;
      const interval=fitted ? pooledIntervalPolicy(fitted.dfError,ciLevel,familyCorrection.effectiveMethod,bucket.length) : null;
      for(const [index,row] of bucket.entries()){
        const adjusted=familyCorrection.adjustedValues?.[index];
        if(fitted){
          const bounds=pooledContrastInterval(row.difference,row.se,interval);
          if(!bounds || !isValidProbability(adjusted))
            return {ok:false,message:'ANOVA-pooled comparison intervals or adjusted probabilities are unavailable.'};
          Object.assign(row,bounds,{adjP:adjusted});
        }else{
          row.adjP=Number.isFinite(adjusted)?adjusted:row.p;
        }
      }
    }
    const effectiveComparisonMethod=hasAdjustedFamily ? correction : 'none';
    const correctionMeta=resolveCorrectionMeta(effectiveComparisonMethod,rows.length);
    const correctionFootnote=hasAdjustedFamily
      ? (familyMode==='global'
        ? correctionMeta.footnote
        : `${correctionMeta.label} multiplicity control was applied separately within each family containing more than one comparison.`)
      : null;
    return {
      ok:true,
      caption:fitted?'ANOVA-pooled multiple comparisons':'Grouped Multiple Comparisons',
      section:'comparisons',
      columns:[
        {key:'comparison',label:'Comparison',align:'left'},
        {key:'method',label:'Test',align:'left'},
        {key:'statisticText',label:'Statistic',align:'right'},
        {key:'dfText',label:'df',align:'right'},
        {key:'differenceText',label:'Difference',align:'right'},
        {key:'ciText',label:`${formatPercentLabel(ciLevel)}${fitted && hasAdjustedFamily ? ` ${correction==='sidak'?'Sidak':'Bonferroni'}-adjusted` : ''} CI`,align:'right'},
        {key:'pText',label:'p-value',align:'right',inferenceRole:hasAdjustedFamily?'raw':'comparison'},
        ...(hasAdjustedFamily ? [{key:'adjPText',label:formatAdjustedPLabel(effectiveComparisonMethod,correctionMeta),align:'right',inferenceRole:'comparison'}] : []),
        {key:'effect',label:"Effect (Cohen's d)",align:'right',tooltip:"Standardized mean difference; the independent-sample column is d_s and paired rows use d_z for their own pair."}
      ],
      rows:rows.map(row=>({
        ...row,
        statisticText:formatStatNumber(row.statistic),
        dfText:formatDegreesOfFreedom(row.df),
        differenceText:formatStatNumber(row.difference),
        ciText:Number.isFinite(row.ciLow)&&Number.isFinite(row.ciHigh)?`${formatStatNumber(row.ciLow)} to ${formatStatNumber(row.ciHigh)}`:'-',
        pText:createPValueCell(row.p),
        ...(hasAdjustedFamily ? {adjPText:createPValueCell(row.adjP)} : {})
      })),
      footnotes:[correctionFootnote,`Multiplicity families: ${familyMode==='global'?'one global family':'separate families within the selected scope'}.`,fitted ? "Tests use the full factorial residual MSE and degrees of freedom. Intervals use the selected family adjustment; effect sizes use the pair-specific pooled sample SD." : entered ? "Effect is Cohen's d_s (pooled sample SD). Confidence intervals are individual, not multiplicity-adjusted." : "Effect is Cohen's d: d_s for independent rows (pooled SD) and d_z for paired rows (SD of the paired differences)."].filter(Boolean),
      options:{fileName:'box-grouped-multiple-comparisons',contextLabel:'box-grouped-multiple-comparisons'},
      correctionCount:rows.length,
      effectiveComparisonMethod,
      analysisId:'multipleComparisons'
    };
  }

  function resolveMixedEffectsAnalysis(){
    if(!Shared.mixedEffectsAnalysis){
      if(typeof require==='function') Shared.mixedEffectsAnalysis=require('./mixedEffectsAnalysis.js');
      else if(typeof ctx.importScripts==='function'){
        ctx.importScripts('../shared/mixedEffectsModel.js','../shared/mixedEffectsAnalysis.js');
      }
    }
    if(!Shared.mixedEffectsAnalysis)throw new Error('Shared mixed-effects analysis unavailable.');
    return Shared.mixedEffectsAnalysis;
  }

  function computeGroupedMixedEffectsModel(payload,analysis,summary){
    const grouped=payload.grouped;
    const postHoc=analysis==='mixedEffectsREMLPostHoc';
    const result=resolveMixedEffectsAnalysis().compute(grouped.data,{
      scope:postHoc?grouped.comparisonScope:'none',
      correction:postHoc?payload.statsCorrection:'none',
      familyMode:grouped.multiplicityFamily,
      ciLevel:sanitizeStatsCiLevel(payload.statsCiLevel,.95)
    });
    const base={mode:'grouped',analysisId:analysis,groupedSummary:summary,tables:[],correctionCount:0};
    if(!result.ok)return {...base,ok:false,message:result.message};
    Object.assign(summary,{totalN:result.totalN,subjectCount:result.subjectCount,
      missingSubjectCells:result.missingSubjectCells,sampleSizes:result.sampleSizes,conditionsCount:result.conditionCount,partialRowsSkipped:0});
    const ciLabel=formatPercentLabel(result.ciLevel);
    const ciText=row=>formatConfidenceInterval(row.ciLow,row.ciHigh);
    const columns=(entries)=>entries.map(([key,label,align='right'])=>({key,label,align}));
    const effectTable={
      caption:'Mixed-effects model (REML): Kenward–Roger fixed-effect tests',
      section:'summary',
      columns:[...columns([['source','Effect','left'],['df','Numerator df'],['dfDenominatorText','Denominator df'],['f','F'],['fScaleText','F scaling']]),
        {key:'p',label:'p-value',align:'right',inferenceRole:'overall'}],
      rows:result.effects.map(effect=>({...effect,source:effect.label,df:formatDegreesOfFreedom(effect.dfNumerator),
        dfDenominatorText:formatDegreesOfFreedom(effect.dfDenominator),f:formatStatNumber(effect.F),
        fScaleText:formatStatNumber(effect.fScale),p:createPValueCell(effect.p)})),
      footnotes:['Type III hypotheses use equally weighted marginal means. F-statistics and denominator degrees of freedom use the Kenward–Roger adjustment.'],
      options:{fileName:'box-mixed-effects-fixed-effects',contextLabel:'box-mixed-effects'}
    };
    const varianceTable={
      caption:'Estimated variance components',section:'diagnostics',
      columns:columns([['label','Random effect','left'],['sdText','SD'],['varianceText','Variance']]),
      rows:[['Subject (within group)',result.subjectVariance],['Residual',result.residualVariance]]
        .map(([label,variance])=>({label,variance,sd:Math.sqrt(variance),varianceText:formatStatNumber(variance),sdText:formatStatNumber(Math.sqrt(variance))})),
      footnotes:['One common random-intercept variance and one common residual variance; subjects are independent between groups.'],
      options:{fileName:'box-mixed-effects-variance',contextLabel:'box-mixed-effects-variance'}
    };
    const meansTable={
      caption:'Estimated marginal means',section:'estimates',
      columns:columns([['label','Mean','left'],['estimateText','Estimate'],['seText','SE'],['dfText','df'],['ciText',ciLabel+' nominal CI']]),
      rows:result.means.map(({id,label,estimate,se,df,ciLow,ciHigh})=>({id,label,estimate,se,df,ciLow,ciHigh,estimateText:formatStatNumber(estimate),seText:formatStatNumber(se),
        dfText:formatDegreesOfFreedom(df),ciText:formatConfidenceInterval(ciLow,ciHigh)})),
      footnotes:['Model-estimated cell means and equal-weight marginal means; intervals are individual, not multiplicity-adjusted.'],
      options:{fileName:'box-mixed-effects-means',contextLabel:'box-mixed-effects-means'}
    };
    const tables=[effectTable,varianceTable,meansTable];
    let comparisonRows=[];
    if(postHoc){
      const adjusted=result.effectiveCorrection!=='none';
      const correctionMeta=resolveCorrectionMeta(result.effectiveCorrection,result.comparisons.length);
      comparisonRows=result.comparisons.map(row=>({...row,comparison:row.label,method:'Kenward–Roger t-test',
        difference:row.estimate,statistic:row.t,adjP:row.adjustedP,
        statisticText:formatStatNumber(row.t),dfText:formatDegreesOfFreedom(row.df),
        differenceText:formatStatNumber(row.estimate),seText:formatStatNumber(row.se),ciText:ciText(row),
        pText:createPValueCell(row.p),...(adjusted?{adjPText:createPValueCell(row.adjustedP)}:{})}));
      tables.push({caption:'Model-based multiple comparisons',section:'comparisons',
        columns:[...columns([['comparison','Comparison','left'],['statisticText','t'],['dfText','df'],['differenceText','Mean difference'],
          ['seText','SE'],['ciText',ciLabel+(result.comparisonInterval==='bonferroni-simultaneous'?' Bonferroni CI':' nominal CI')]]),
          {key:'pText',label:'p-value',align:'right',inferenceRole:adjusted?'raw':'comparison'},
          ...(adjusted?[{key:'adjPText',label:formatAdjustedPLabel(result.effectiveCorrection,correctionMeta),align:'right',inferenceRole:'comparison'}]:[])],
        rows:comparisonRows,
        footnotes:[result.familyMode==='global'?'One global multiplicity family.':'Separate multiplicity families within the selected scope.',
          result.comparisonInterval==='bonferroni-simultaneous'?'Bonferroni intervals control simultaneous coverage within each family.':'Confidence intervals are nominal per comparison; any Holm adjustment applies to p-values only.'],
        options:{fileName:'box-mixed-effects-comparisons',contextLabel:'box-mixed-effects-comparisons'}});
    }
    const mixedEffects={version:result.version,method:result.method,estimation:result.estimation,
      design:result.design,subjectCount:result.subjectCount,subjectsPerGroup:result.subjectsPerGroup,
      totalN:result.totalN,missingSubjectCells:result.missingSubjectCells,sampleSizes:result.sampleSizes,
      conditionIndices:result.conditionIndices,omittedConditions:result.omittedConditions,conditionLabels:result.conditionLabels,
      subjectVariance:result.subjectVariance,residualVariance:result.residualVariance,
      effects:result.effects,ciLevel:result.ciLevel,comparisonInterval:result.comparisonInterval};
    const reportModel={mixedEffects,rows:comparisonRows,effectiveComparisonMethod:result.effectiveCorrection};
    return {...base,ok:true,message:null,tables,mixedEffects,correctionCount:comparisonRows.length,
      effectiveComparisonMethod:result.effectiveCorrection,
      report:buildGroupedStatsReport(analysis,reportModel,summary,grouped,payload)};
  }

  function buildGroupedStatsReport(analysis,resultModel,summary,grouped,payload){
    const labels={
      twoWayAnova:'Two-way ANOVA',
      twoWayAnovaPostHoc:'Two-way ANOVA with pooled comparisons',
      mixedEffectsREML:'Mixed-effects model (REML, Kenward–Roger)',
      mixedEffectsREMLPostHoc:'Mixed-effects model (REML, Kenward–Roger) with comparisons',
      rowRandomMixed:'Rows-random repeated-measures model',
      nestedRepeatedTwoWay:'Two-way mixed ANOVA with subjects nested within groups',
      threeWayAnova:'Unreplicated three-factor ANOVA (ABC as error)',
      rowTTests:'Row-wise t-tests',
      multipleComparisons:'Grouped multiple comparisons'
    };
    const label=labels[analysis] || resultModel?.caption || analysis;
    const inferenceSnapshot=normalizeEffectiveInferenceSnapshot(payload,resultModel);
    const effectiveComparisonMethod=String(resultModel?.effectiveComparisonMethod || inferenceSnapshot?.comparisons?.method || 'none');
    const inferenceParts=describeInferenceSnapshot(inferenceSnapshot);
    const groupCountText=`${summary.groupsCount} ${Number(summary.groupsCount) === 1 ? 'group' : 'groups'}`;
    const conditionCountText=`${summary.conditionsCount} ${Number(summary.conditionsCount) === 1 ? 'condition' : 'conditions'}`;
    const entered=payload.inputKind==='summary';
    const completeRowCountText=`${summary.rowsWithData} complete ${Number(summary.rowsWithData) === 1 ? 'row' : 'rows'}`;
    const repeatedMeasures=resultModel?.repeatedMeasures || null;
    const isRowRandomRepeated=analysis==='rowRandomMixed' && repeatedMeasures?.schemaVersion==='box-row-random-sphericity-v1';
    const factorial=resultModel?.factorial || null;
    const mixedEffects=resultModel?.mixedEffects || null;
    const hasComparisons=analysis==='multipleComparisons'||analysis==='twoWayAnovaPostHoc'||analysis==='mixedEffectsREMLPostHoc';
    const groupedComparisonMethod = hasComparisons
      ? (() => {
        const scopeLabels={
          groupsWithinCondition:'groups within each condition',
          conditionsWithinGroup:'conditions within each group',
          groupMarginals:'group marginal means',
          conditionMarginals:'condition marginal means',
          cellMeans:'all cell means',
          simpleEffects:'groups within conditions and conditions within groups'
        };
        const scope=String(grouped.comparisonScope || 'groupsWithinCondition');
        const scopeLabel=scopeLabels[scope] || 'the selected comparison scope';
        const comparisonRows=Array.isArray(resultModel?.rows) ? resultModel.rows : [];
        const tests=[...new Set(comparisonRows.map(row=>String(row?.method || '').trim()).filter(Boolean))];
        const testText=tests.length
          ? tests.map(test=>comparisonRows.length === 1 || !/t-test$/.test(test) ? test : `${test}s`).join(' and ')
          : 'the selected pairwise tests';
        const familyText=grouped.multiplicityFamily === 'global'
          ? `${comparisonRows.length} comparisons formed one global multiplicity family.`
          : 'Comparisons were grouped into separate families within the selected scope.';
        const configuredCorrection=String(payload.statsCorrection || DEFAULT_CORRECTION).toLowerCase();
        let correctionText;
        if(configuredCorrection === 'none'){
          correctionText='No multiplicity adjustment was selected.';
        }else if(resultModel?.effectiveComparisonMethod && resultModel.effectiveComparisonMethod !== 'none'){
          const correctionLabel=resolveCorrectionMeta(resultModel.effectiveComparisonMethod,comparisonRows.length)?.label || resultModel.effectiveComparisonMethod;
          correctionText=`${correctionLabel} adjustment was applied to families containing more than one comparison.`;
        }else{
          correctionText='No adjustment was needed because each family contained at most one comparison.';
        }
        return `Grouped multiple comparisons were computed for ${scopeLabel} using ${testText}. ${familyText} ${correctionText}`;
      })()
      : null;
    const designMethod = analysis === 'nestedRepeatedTwoWay'
      ? 'Independent subjects are nested within groups and measured under exactly two conditions. Data must be complete and balanced, with approximately normal residuals and homogeneous group-level error variances. Group is tested against subject-within-group error; condition and interaction use subject-within-group-by-condition error.'
      : (isRowRandomRepeated
        ? `Each complete subject is measured at every Group × Condition cell (${repeatedMeasures.subjectCount} independent complete subjects); incomplete subject rows are excluded. The model assumes approximately normal contrast errors. Effect-specific Greenhouse–Geisser corrected degrees of freedom and p-values are the primary inference; Huynh–Feldt results are supplementary. No formal sphericity test is performed.`
        : groupedComparisonMethod);
    const repeatedEffectResults=isRowRandomRepeated
      ? Object.entries({group:'Group',condition:'Condition',interaction:'Group × Condition'}).map(([key,label])=>{
        const effect=repeatedMeasures.effects[key];
        const gg=effect?.gg;
        const hf=effect?.hf;
        const ggText=gg?.available
          ? `GG df = (${formatStatNumber(gg.df1,3)}, ${formatStatNumber(gg.df2,3)}), p(GG) = ${formatP(gg.p)}`
          : `GG inference unavailable (${gg?.reason || effect?.reason || 'not estimable'})`;
        const hfText=hf?.available
          ? `HF ε = ${formatStatNumber(hf.epsilon,3)}, p(HF) = ${formatP(hf.p)}`
          : `HF supplementary inference unavailable (${hf?.reason || 'not estimable'})`;
        return `${label}: ${ggText}; ${hfText}.`;
      })
      : [];
    const methodsParts=[
      entered ? `For ${label.toLowerCase()}, the analysis covered ${groupCountText}, ${conditionCountText}, and ${summary.totalN} independent observations represented by entered cell summaries (N per cell: ${summary.sampleSizes.map(row=>row.join(', ')).join('; ')}).`
        : mixedEffects ? `The analysis covered ${groupCountText}, ${conditionCountText}, ${mixedEffects.subjectCount} independent subjects and ${mixedEffects.totalN} included measurements.`
        : factorial ? `For ${label.toLowerCase()}, the analysis covered ${groupCountText}, ${conditionCountText}, and ${factorial.totalN} included independent observations (N per cell: ${factorial.sampleSizes.map(row=>row.join(', ')).join('; ')}).`
        : `For ${label.toLowerCase()}, the analysis covered ${groupCountText}, ${conditionCountText}, and ${completeRowCountText}.`,
      entered ? 'Inference used entered arithmetic means, sample variances (SD or SEM with N), and sample sizes directly. No observations were reconstructed. All cells must represent independent observations; independence and distributional assumptions cannot be verified from these summaries.' : null,
      factorial ? 'Independent fixed-effects factorial ANOVA with interaction and Type III sums of squares; marginal means weight factor levels equally. F-tests and model-based comparisons use the pooled within-cell error. Approximately normal errors and homogeneous within-cell variances are assumed.' : null,
      entered && analysis==='rowTTests' ? 'Two-sided independent Welch t-tests compare groups within each condition; all tests form one multiplicity family.' : null,
      mixedEffects ? 'Gaussian random-intercept model fitted by restricted maximum likelihood; subjects are nested within independent groups and repeated across conditions. The model assumes independent subjects, normally distributed random intercepts and residual errors, common variances and compound-symmetric within-subject covariance. Incomplete subjects contribute all included measurements under the missing-at-random assumption conditional on the model. Fixed effects and contrasts use Kenward–Roger inference and equal-weight marginal means. No missing values were imputed.' : null,
      mixedEffects?.omittedConditions?.length ? 'Conditions with no included measurements were omitted from the fitted model: '+mixedEffects.omittedConditions.join(', ')+'.' : null,
      mixedEffects && hasComparisons ? (mixedEffects.comparisonInterval==='bonferroni-simultaneous'?'Comparison intervals are Bonferroni simultaneous within each family.':'Comparison intervals are nominal per comparison.') : null,
      designMethod,
      ...inferenceParts
    ].filter(Boolean);
    return {
      methodsText:methodsParts.join(' '),
      resultsText:[
        `The ${label} results are reported in the accompanying table${!factorial && summary.partialRowsSkipped ? `; ${summary.partialRowsSkipped} incomplete row${summary.partialRowsSkipped === 1 ? '' : 's'} were excluded from complete-case factorial calculations` : ''}.`,
        ...repeatedEffectResults
      ].join(' '),
      methodsParts,
      resultsParts:[
        `The ${label} results are reported in the accompanying table${!factorial && summary.partialRowsSkipped ? `; ${summary.partialRowsSkipped} incomplete row${summary.partialRowsSkipped === 1 ? '' : 's'} were excluded from complete-case factorial calculations` : ''}.`,
        ...repeatedEffectResults
      ],
      analysisSpec:{
        schemaVersion:isRowRandomRepeated?'box-stats-spec-v8':'box-stats-spec-v7',
        inference:inferenceSnapshot,
        analysisId:analysis,
        analysisLabel:label,
        mode:'grouped',
        groupsCount:summary.groupsCount,
        conditionsCount:summary.conditionsCount,
        ...(entered ? {inputKind:'entered-summary-moments-v1',experimentalUnit:'independent-observation',
          totalN:summary.totalN,sampleSizes:summary.sampleSizes,groupLabels:grouped.data.groupLabels,conditionLabels:grouped.data.conditionLabels,
          ...(analysis==='multipleComparisons' ? {ciLevel:sanitizeStatsCiLevel(payload.statsCiLevel,0.95)} : {})}
          : mixedEffects ? {experimentalUnit:'subject-within-independent-group',repeatedFactor:'condition',
            mixedEffectsModel:mixedEffects.version,mixedEffects,totalN:mixedEffects.totalN,
            subjectCount:mixedEffects.subjectCount,sampleSizes:mixedEffects.sampleSizes,ciLevel:mixedEffects.ciLevel,
            groupLabels:grouped.data.groupLabels,conditionLabels:mixedEffects.conditionLabels,
            assumptions:['independent-subjects','gaussian-random-intercepts-and-errors','common-variance-components','compound-symmetry','missing-at-random']}
          : {rowsWithData:summary.rowsWithData,partialRowsSkipped:summary.partialRowsSkipped}),
        ...(factorial ? {experimentalUnit:'independent-observation',factorialModel:'ordinary-type-iii-v1',
          totalN:factorial.totalN,sampleSizes:factorial.sampleSizes,residualDf:factorial.residualDf,
          ...(hasComparisons?{ciLevel:sanitizeStatsCiLevel(payload.statsCiLevel,0.95),varianceEstimator:'pooled-factorial-residual'}:{})} : {}),
        ...(isRowRandomRepeated ? {
          experimentalUnit:'subject-repeated-across-every-group-condition-cell',
          rowRandomSphericityVersion:BOX_ROW_RANDOM_SPHERICITY_VERSION,
          repeatedMeasures,
          primaryWithinSubjectCorrection:'greenhouse-geisser',
          supplementaryWithinSubjectCorrection:'huynh-feldt',
          errorTerms:{
            group:'group-by-subject',
            condition:'condition-by-subject',
            interaction:'group-by-condition-by-subject'
          },
          assumptions:['complete-case-subject-alignment','normal-contrast-errors']
        } : {}),
        ...(analysis === 'nestedRepeatedTwoWay' ? {
          experimentalUnit:'subject-within-independent-group',
          repeatedFactor:'condition',
          errorTerms:{
            group:'subjects-within-group',
            condition:'subjects-within-group-by-condition',
            interaction:'subjects-within-group-by-condition'
          },
          assumptions:[
            'complete-balanced-data',
            'two-conditions',
            'independent-subjects',
            'normal-errors',
            'homogeneous-group-error-variances'
          ]
        } : {}),
        ...(grouped.comparisonDesign?{comparisonDesign:grouped.comparisonDesign}:{}),
        comparisonScope:mixedEffects&&!hasComparisons?null:entered ? (hasComparisons ? grouped.comparisonScope : analysis==='rowTTests' ? 'groupsWithinCondition' : null) : grouped.comparisonScope || null,
        multiplicityFamily:mixedEffects&&!hasComparisons?null:entered ? (hasComparisons ? grouped.multiplicityFamily : analysis==='rowTTests' ? 'global' : null) : grouped.multiplicityFamily || null,
        correction:effectiveComparisonMethod,
        configuredCorrection:payload.statsCorrection || DEFAULT_CORRECTION
      }
    };
  }

  function computeGroupedStatsModel(payload){
    const grouped=payload.grouped || {};
    const data=grouped.data || {};
    const entered=payload.inputKind==='summary';
    const summary={
      groupsCount:data.groupsCount || 0,
      conditionsCount:data.conditionsCount || 0,
      ...(entered ? {inputKind:'summary'} : {rowsWithData:data.rowsWithData || 0,partialRowsSkipped:data.partialRowsSkipped || 0})
    };
    const fail=message=>({mode:'grouped',...(entered ? {inputKind:'summary'} : {}),ok:false,message,groupedSummary:summary,tables:[],correctionCount:0});
    if(entered !== (data.inputKind==='summary')) return fail('Grouped input kind does not match its source representation.');
    if(!data.ok){
      return fail(data.message || 'Unable to compute grouped statistics.');
    }
    const aliases={twoWayMixed:'rowRandomMixed',threeWayMixed:'rowRandomMixed'};
    const analysis=aliases[grouped.analysis] || grouped.analysis || 'twoWayAnova';
    const plan=resolveGroupedAnalysisPlan({...grouped,analysis},data,payload.statsCorrection||DEFAULT_CORRECTION);
    if(!plan.ok)return fail(plan.message);
    if(entered){
      if(!SUMMARY_GROUPED_ANALYSES.includes(analysis)) return fail('This grouped analysis requires observation-level data.');
      if(analysis==='multipleComparisons' && (!SUMMARY_GROUPED_SCOPES.includes(grouped.comparisonScope)
        || !['global','within-scope'].includes(grouped.multiplicityFamily))) return fail('Unsupported independent summary comparison scope or multiplicity family.');
      const validation=validateGroupedSummary(data);
      if(!validation.ok) return fail(validation.message);
      Object.assign(summary,{sampleSizes:validation.sampleSizes,totalN:validation.totalN});
    }
    if(analysis==='mixedEffectsREML'||analysis==='mixedEffectsREMLPostHoc'){
      return computeGroupedMixedEffectsModel(payload,analysis,summary);
    }
    let resultModel=null, factorialTable=null;
    if(analysis==='twoWayAnova'||analysis==='twoWayAnovaPostHoc'){
      const fitted=fitIndependentFactorial(data);
      factorialTable=analyzeTwoWayAnova(data,fitted);
      if(!factorialTable.ok)return {...fail(factorialTable.message),analysisId:analysis};
      Object.assign(summary,{totalN:fitted.totalN,sampleSizes:fitted.sampleSizes,partialRowsSkipped:0});
      resultModel=analysis==='twoWayAnova' ? factorialTable : analyzeGroupedMultipleComparisons(data,{
        factorial:fitted,comparisonScope:grouped.comparisonScope,multiplicityFamily:grouped.multiplicityFamily,
        correction:payload.statsCorrection,ciLevel:payload.statsCiLevel
      });
      if(resultModel.ok && analysis==='twoWayAnovaPostHoc')resultModel={...resultModel,factorial:factorialTable.factorial};
    }
    else if(analysis==='rowRandomMixed') resultModel=analyzeTwoWayMixed(data);
    else if(analysis==='nestedRepeatedTwoWay') resultModel=analyzeNestedRepeatedTwoWay(data);
    else if(analysis==='threeWayAnova') resultModel=analyzeThreeWayAnova(data);
    else if(analysis==='rowTTests') resultModel=analyzeRowWiseTTests(data,payload.statsCorrection);
    else if(analysis==='multipleComparisons') resultModel=analyzeGroupedMultipleComparisons(data,{
      comparisonScope:grouped.comparisonScope,
      comparisonDesign:grouped.comparisonDesign,
      multiplicityFamily:grouped.multiplicityFamily,
      correction:payload.statsCorrection,
      ciLevel:payload.statsCiLevel
    });
    else return {mode:'grouped',ok:false,message:`Unknown grouped analysis: ${analysis}.`,groupedSummary:summary,tables:[],correctionCount:0,analysisId:analysis};
    if(!resultModel || !resultModel.ok){
      return {...fail(resultModel?.message || 'Unable to compute grouped statistics for the selected analysis.'),analysisId:analysis};
    }
    const rowRandomResult=analysis==='rowRandomMixed' ? resultModel : null;
    const tables=rowRandomResult
      ? [rowRandomResult.table,rowRandomResult.correctionTable].filter(Boolean)
      : analysis==='twoWayAnovaPostHoc' ? [factorialTable,resultModel] : [resultModel];
    const model={
      mode:'grouped',...(entered ? {inputKind:'summary'} : {}),ok:true,message:null,analysisId:analysis,
      groupedSummary:summary,tables,correctionCount:resultModel.correctionCount || 0,
      effectiveComparisonMethod:resultModel.effectiveComparisonMethod || null,
      ...(rowRandomResult ? {repeatedMeasures:rowRandomResult.repeatedMeasures} : {})
    };
    model.report=buildGroupedStatsReport(analysis,resultModel,summary,grouped,payload);
    return model;
  }

  function makeInferencePValueCell(value, inferenceSpec){
    if(!inferenceSpec){
      return value;
    }
    const numeric = toNumericPValue(value?.value ?? value?.raw ?? value);
    const fallback = value && typeof value === 'object'
      ? (value.fallback ?? value.text ?? String(value.value ?? ''))
      : String(value ?? '');
    return {
      type: 'pValue',
      value: Number.isFinite(numeric) && numeric >= 0 && numeric <= 1 ? numeric : NaN,
      fallback,
      __statsInference: inferenceSpec
    };
  }

  function resolveInferenceSpecForRole(role, overallSpec, comparisonSpec){
    const normalized = String(role || '').trim().toLowerCase();
    if(normalized === 'overall'){
      return overallSpec || null;
    }
    if(normalized === 'comparison'){
      return comparisonSpec || null;
    }
    return null;
  }

  // When the caller supplies no snapshot (model-only use, tests, restored
  // renders), derive the decision rule from the payload so a p-value never
  // appears without its interpretation rule.
  function buildLocalInferenceSnapshot(payload, model){
    const alpha = sanitizeStatsAlpha(payload?.statsAlpha, 0.05);
    const targetFdr = sanitizeStatsAlpha(payload?.statsTargetFdr, 0.05);
    const method = String(model?.effectiveComparisonMethod || payload?.statsCorrection || 'none').trim().toLowerCase() || 'none';
    const isFdr = method === 'bh' || method === 'by';
    const comparisonCount = Number.isFinite(Number(model?.correctionCount))
      ? Number(model.correctionCount)
      : (Array.isArray(model?.pairs) ? model.pairs.length : 0);
    const snapshot = { schemaVersion: 1, alpha, targetFdr };
    if(model?.overall || comparisonCount || model?.tables?.some(table=>table.section==='summary')){
      snapshot.overall = {
        schemaVersion: 1,
        criterion: 'alpha',
        level: alpha,
        method: 'none',
        errorControl: 'unadjusted',
        valueKind: 'raw-p',
        decisionLabel: 'Significant',
        negativeDecisionLabel: 'Not significant'
      };
    }
    if(comparisonCount){
      snapshot.comparisons = {
        schemaVersion: 1,
        criterion: isFdr ? 'fdr' : 'alpha',
        level: isFdr ? targetFdr : alpha,
        method,
        errorControl: isFdr ? 'fdr' : (method === 'none' ? 'unadjusted' : 'fwer'),
        valueKind: method === 'none' ? 'raw-p' : 'adjusted-p',
        decisionLabel: isFdr ? 'Discovery' : 'Significant',
        negativeDecisionLabel: isFdr ? 'No discovery' : 'Not significant'
      };
    }
    return snapshot;
  }

  function annotateMetricValueInference(table, overallSpec, comparisonSpec){
    if(!Array.isArray(table?.rows) || !table.rows.length){
      return false;
    }
    const hasMetricValueColumns = Array.isArray(table.columns)
      && table.columns.some(column => column?.key === 'metric')
      && table.columns.some(column => column?.key === 'value');
    if(!hasMetricValueColumns){
      return false;
    }
    let changed = false;
    table.rows.forEach(row => {
      const inferenceSpec = resolveInferenceSpecForRole(row?.inferenceRole, overallSpec, comparisonSpec);
      if(!inferenceSpec){
        return;
      }
      const raw = toNumericPValue(row?.pValueRaw ?? row?.rawPValue ?? row?.valueRaw ?? row?.value?.value);
      if(!Number.isFinite(raw) || raw < 0 || raw > 1){
        return;
      }
      row.value = makeInferencePValueCell({ value: raw, fallback: row.value?.fallback ?? row.value }, inferenceSpec);
      changed = true;
    });
    return changed;
  }

  function describeInferenceDecisionRule(spec){
    if(!spec || !Number.isFinite(Number(spec.level))){
      return null;
    }
    const level = Number(spec.level);
    const levelText = Shared.statsInference?.formatLevel
      ? Shared.statsInference.formatLevel(level)
      : String(level);
    const method = String(spec.method || 'none').toLowerCase();
    const methodMeta = method === 'none' ? null : resolveCorrectionMeta(method, 1);
    const methodLabel = methodMeta?.shortLabel || methodMeta?.label || method.toUpperCase();
    const valueKind = String(spec.valueKind || 'raw-p');
    const valueLabel = valueKind === 'adjusted-p' ? `${methodLabel}-adjusted p` : 'raw p';
    const criterion = spec.criterion === 'fdr'
      ? `target FDR = ${levelText}`
      : `α = ${levelText}`;
    return `Decision rule: ${valueLabel} ≤ ${criterion}.`;
  }

  function attachInferenceMetadataToTables(model,payload){
    const tables=Array.isArray(model?.tables)?model.tables:[];
    if(!tables.length){
      return model;
    }
    const snapshot=normalizeEffectiveInferenceSnapshot(payload,model) || buildLocalInferenceSnapshot(payload,model);
    const overallSpec=snapshot?.overall || null;
    // A single unadjusted comparison has no multiplicity family, but it still
    // has an interpretation rule; fall back to the overall α rather than
    // leaving a p-value without a stated decision level.
    const comparisonSpec=snapshot?.comparisons
      || (overallSpec ? { ...overallSpec, method:'none', valueKind:'raw-p', criterion:'alpha' } : null);
    tables.forEach(table=>{
      if(!Array.isArray(table?.columns) || String(table.section || '').toLowerCase()==='diagnostics'){
        return;
      }
      annotateMetricValueInference(table,overallSpec,comparisonSpec);
      const decisionNotes=[];
      const noteDecision = inferenceSpec => {
        const note = describeInferenceDecisionRule(inferenceSpec);
        if(note && !decisionNotes.includes(note)){
          decisionNotes.push(note);
        }
      };
      table.columns.forEach(column=>{
        const inferenceSpec = resolveInferenceSpecForRole(column?.inferenceRole, overallSpec, comparisonSpec);
        if(inferenceSpec){
          column.inference = inferenceSpec;
          noteDecision(inferenceSpec);
        }
      });
      // Metric/value summaries carry their decision role on the row, not on a
      // column, and must state the rule just like a tabular p-value column.
      (Array.isArray(table.rows) ? table.rows : []).forEach(row=>{
        const inferenceSpec = resolveInferenceSpecForRole(row?.inferenceRole, overallSpec, comparisonSpec);
        if(inferenceSpec){
          noteDecision(inferenceSpec);
        }
      });
      if(decisionNotes.length){
        table.footnotes = Array.isArray(table.footnotes) ? table.footnotes : [];
        // A p-value must never appear without the rule used to interpret it.
        decisionNotes.forEach(note=>{
          if(!table.footnotes.some(existing=>String(existing).includes(note))){
            table.footnotes.push(note);
          }
        });
      }
    });
    return model;
  }

  function projectGroupedComparisonPairs(model,data){
    const conditions=data?.conditionsCount,groups=data?.groupsCount;
    if(!model?.ok||!Number.isSafeInteger(conditions)||conditions<1||!Number.isSafeInteger(groups)||groups<1)return model;
    const validCell=value=>Number.isSafeInteger(value)&&value>=0&&value<groups*conditions;
    const pairs=[];
    for(const table of model.tables||[]){
      if(table.section!=='comparisons')continue;
      for(const row of table.rows||[]){
        if(!validCell(row.cellA)||!validCell(row.cellB)||row.cellA===row.cellB)continue;
        const p=row.decisionP??row.adjP??row.adjustedP??row.p;
        if(!isValidProbability(p))continue;
        pairs.push({ai:row.cellA,bi:row.cellB,p});
      }
    }
    return {...model,pairs,sourceConditionCount:conditions,groupCount:groups*conditions};
  }

  function computeBoxStatsModel(payload){
    Shared.setDebugLogging?.(payload?.debug === true);
    ensureStats();
    ensureJStat();
    const normalizedPayload=payload || {};
    const model=normalizedPayload.mode === 'grouped'
      ? projectGroupedComparisonPairs(computeGroupedStatsModel(normalizedPayload),normalizedPayload.grouped?.data)
      : computeSingleStatsModel(normalizedPayload);
    return attachInferenceMetadataToTables(model,normalizedPayload);
  }

  function finalizePValueResult(result, label){
    const candidate=result?.p ?? result?.pValue;
    if(isValidProbability(candidate)){
      return result;
    }
    return {
      ...(result && typeof result === 'object' ? result : {}),
      available:false,
      message:result?.message || `${label} p-value unavailable.`
    };
  }



  const api = {
    summaryGroupedAnalyses: SUMMARY_GROUPED_ANALYSES,
    summaryGroupedScopes: SUMMARY_GROUPED_SCOPES,
    summaryTestVariants: SUMMARY_TEST_VARIANTS,
    summaryPostHoc: SUMMARY_POST_HOC,
    sampleMoments,
    validSampleMoments,
    computeBoxStatsModel,
    alignCompleteRows,
    computeGroupedStatsModel,
    resolveGroupedAnalysisPlan,
    computeSingleStatsModel,
    computeSwarmOffsets,
    computeTraceSummary,
    buildDescriptiveSummary,
    resolveTraceSummary,
    resolveDisplayedBarErrorInterval,
    computeAssumptionDiagnostics,
    computeQQPoints,
    computeDagostino,
    computeShapiroWilk,
    computeVarianceDiagnostics,
    computeBartlettVarianceDiagnostics,
    computeDistributionComparison,
    computeLinearTrendTest,
    preprocessStatsGroups,
    subtractRankObservation,
    canComputeExactSignedRank,
    sanitizeOutlierMode,
    sanitizeOutlierAlpha,
    sanitizeOutlierQ,
    tTest: (...args) => finalizePValueResult(tTest(...args), 'Welch t-test'),
    tTestEqualVariance: (...args) => finalizePValueResult(tTestEqualVariance(...args), 'Student t-test'),
    tTestPaired: (...args) => finalizePValueResult(tTestPaired(...args), 'Paired t-test'),
    tTestOneSample: (...args) => finalizePValueResult(tTestOneSample(...args), 'One-sample t-test'),
    ratioTTest: (...args) => finalizePValueResult(ratioTTest(...args), 'Ratio t-test'),
    lognormalTTestEqualVariance: (...args) => finalizePValueResult(lognormalTTestEqualVariance(...args), 'Lognormal t-test'),
    lognormalWelchTTest: (...args) => finalizePValueResult(lognormalWelchTTest(...args), 'Lognormal Welch t-test'),
    kolmogorovSmirnovTwoSample: (...args) => finalizePValueResult(kolmogorovSmirnovTwoSample(...args), 'Kolmogorov-Smirnov test'),
    resolveSingleAnalysisPlan,
    wilcoxonOneSample: (...args) => finalizePValueResult(wilcoxonOneSample(...args), 'Wilcoxon signed-rank test'),
    mannWhitney: (...args) => finalizePValueResult(mannWhitney(...args), 'Mann-Whitney test'),
    wilcoxonSignedRank: (...args) => finalizePValueResult(wilcoxonSignedRank(...args), 'Wilcoxon signed-rank test'),
    anova: (...args) => finalizePValueResult(anova(...args), 'ANOVA'),
    kruskalWallis: (...args) => finalizePValueResult(kruskalWallis(...args), 'Kruskal–Wallis test'),
    computeRepeatedMeasuresAnova: (...args) => finalizePValueResult(computeRepeatedMeasuresAnova(...args), 'Repeated-measures ANOVA'),
    computeLognormalRepeatedMeasuresAnova: (...args) => finalizePValueResult(computeLognormalRepeatedMeasuresAnova(...args), 'Lognormal repeated-measures ANOVA'),
    canComputeExactFriedman,
    computeFriedmanDunnComparisons,
    computeFriedmanTest: (...args) => finalizePValueResult(computeFriedmanTest(...args), 'Friedman test'),
    computeWelchAnova: (...args) => finalizePValueResult(computeWelchAnova(...args), 'Welch ANOVA'),
    computeBrownForsytheAnova: (...args) => finalizePValueResult(computeBrownForsytheAnova(...args), 'Brown–Forsythe ANOVA'),
    studentizedRangeCDF,
    studentizedMaximumSF,
    computeDunnettComparisons,
    computePairedDunnettComparisons,
    computePairedMaxTComparisons,
    computeDunnettT3Comparisons,
    detectRoutOutliers,
    studentizedRangeSF,
    resolveStudentizedRangeCritical,
    resolveStudentizedRangeCriticalValues,
    computeTukeyComparisons,
    computeGamesHowellComparisons,
    computeTamhaneT2Comparisons,
    computeNemenyiComparisons,
    computeControlSidakComparisons,
    computeDunnComparisons,
    collectRawColumnObservations,
    projectGroupedRawTraces,
    collectGroupedObservations,
    fitIndependentFactorial,
    analyzeTwoWayAnova,
    analyzeTwoWayMixed,
    analyzeNestedRepeatedTwoWay,
    analyzeThreeWayAnova,
    analyzeRowWiseTTests,
    analyzeGroupedMultipleComparisons,
    listEffectOptions,
    resolveEffectOptionMeta,
    resolvePostHocProcedure,
    resolvePostHocInferenceMethod,
    listPostHocOptions,
    getPostHocSummary,
    applyPValueCorrection,
    resolveCorrectionMeta,
    formatP,
    formatStatNumber,
    formatInferenceMethodLabel,
    quantileFromUnsorted,
    computeVectorStats,
    computeEffectSizeMetrics,
    hodgesLehmannOneSample,
    hodgesLehmannTwoSample,
    constants: {
      DEFAULT_CORRECTION,
      ASSUMPTION_ALPHA,
      ASSUMPTION_QQ_SAMPLE_LIMIT,
      POST_HOC_ORDER
    }
  };

  Shared.boxStatsModel = Object.assign(Shared.boxStatsModel || {}, api);

  if(typeof module !== 'undefined' && module.exports){
    module.exports = Shared.boxStatsModel;
  }
})(typeof self !== 'undefined' ? self : (typeof window !== 'undefined' ? window : globalThis));
