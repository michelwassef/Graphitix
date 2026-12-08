'use strict';
// Reproducible, dependency-free benchmark of Graphitix's production numerical
// paths. Independent Prism files remain external test fixtures; this benchmark
// intentionally uses deterministic synthetic data, not stored Prism results.
const {performance} = require('node:perf_hooks');
global.window = global;
global.jStat = require('../libs/jstat.min.js');
console.debug = () => {};
require('../js/shared/regression.js');
const fit = global.Shared.regressionTools.fitRegression;
const xs = [-10,-9,-8.5,-8,-7.5,-7,-6.5,-6,-5];
const points = xs.flatMap((x,i)=>[-1,0,1].map((_,j)=>({
  x, y:8+350/(1+Math.pow(10,(-7.1-x)*1.1))+[2,-5,3,8,-2,1][(i+j*2)%6]
})));
const starting = {Bottom:8,Top:355,LogIC50:-7.1,HillSlope:1.1};
const repeats = Math.max(2,Math.min(12,Number(process.argv[2]) || 4));
const run = method => {
  const samples = [];
  let refits = null;
  for(let i = 0; i < repeats+1; i++){
    const started = performance.now();
    const result = fit(points,{modelId:'doseResponse4pl',method:'ols',fitSpec:{
      xScale:'log10',initialValues:starting,
      parameterConfidenceMethod:method
    }});
    const elapsed = performance.now()-started;
    if(method === 'profile-likelihood' && result.profileLikelihood?.status !== 'complete'){
      throw Error(`Profiling failed: ${result.profileLikelihood?.reason}`);
    }
    if(i>0) samples.push(elapsed); // deterministic warm-up outside sample
    refits = result.profileLikelihood?.totalEvaluations || 0;
  }
  samples.sort((a,b)=>a-b);
  const median = samples[Math.floor(samples.length/2)];
  return {medianMs:Math.round(median*100)/100,
    minMs:Math.round(samples[0]*100)/100,
    maxMs:Math.round(samples.at(-1)*100)/100,
    constrainedRefits:refits};
};
const standard = run('wald');
const profile = run('profile-likelihood');
console.log(JSON.stringify({benchmark:'Graphitix 4PL 27 observations',node:process.version,
  repeats,standard,profile,additionalMedianMs:Math.round((profile.medianMs-standard.medianMs)*100)/100,
  externalLevenbergMarquardtBenchmark:'not-run (package unavailable offline)'
},null,2));
