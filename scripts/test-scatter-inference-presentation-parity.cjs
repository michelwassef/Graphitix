'use strict';
const assert = require('node:assert/strict');
global.window = global;
global.Shared = {};
global.Components = {};
global.Main = {};
global.jStat = require('../libs/jstat.min.js');
require('../js/shared/componentLifecycle.js');
require('../js/shared/chartStyle.js');
require('../js/shared/regression.js');
require('../js/shared/workspaceToolbar.js');
require('../js/components/scatter.js');
const hooks = Components.scatter.__testHooks;
const data = [
  { x: 1, y: 1.2 }, { x: 1, y: 2.1 }, { x: 2, y: 4.3 },
  { x: 2, y: 5.1 }, { x: 3, y: 3.9 }, { x: 3, y: 7.4 },
  { x: 4, y: 8.5 }, { x: 4, y: 6.1 }
];
const make = (series, display) => display === 'individual'
  ? data.map((p,i) => ({...p, label:series, series, isGroupedReplicatePoint:true, replicateIndex:i%2+1}))
  : [1,2,3,4].map((x,i) => ({ x, y:(data[2*i].y + data[2*i+1].y)/2,
      replicates:[data[2*i].y,data[2*i+1].y], label:series,series,isGroupedReplicatePoint:false }));
const normalize = (result) => result.points.map(p=>[p.x,p.y,p.series]);
const summary = hooks.buildStatsContextPayload({ points:make('A','summary'),groupedScatterActive:true,tabId:'A' });
const individual = hooks.buildStatsContextPayload({ points:make('A','individual'),groupedScatterActive:true,tabId:'A' });
assert.deepEqual(normalize(summary),normalize(individual),'Display mode must not change regression input');
assert.equal(summary.points.length,data.length);
const one = hooks.buildStatsContextPayload({ points:data.map(p=>({...p,label:'',series:''})), groupedScatterActive:false,tabId:'B' });
const project = result => result.points.map(p=>[p.x,p.y]);
assert.deepEqual(project(summary),project(one),'Grouped and ungrouped observations agree');
const withSecond = hooks.buildStatsContextPayload({ points:[...make('A','summary'),...make('B','individual')],groupedScatterActive:true,tabId:'C' });
assert.equal(withSecond.points.length,16);
assert.equal(withSecond.groupedSeries.length,2);
for (const display of ['summary','individual']) {
  const ctx = hooks.buildStatsContextPayload({ points:make('A',display),groupedScatterActive:true });
  const fit = hooks.computeScatterStats(ctx.points,'pearson',{regressionMode:'linear', fitMethod:'ols',fitSpec:{}});
  assert.ok(fit?.regression, 'real regression must be produced');
  const reference = hooks.computeScatterStats(one.points,'pearson',{regressionMode:'linear',fitMethod:'ols',fitSpec:{}});
  const a = fit.regression;
  const b = reference.regression;
  assert.deepEqual(a.metrics,b.metrics,'Grouped/single regression metrics must match exactly');
  assert.deepEqual(a.coefficients,b.coefficients,'Grouped/single parameters must match exactly');
}
const source = require('node:fs').readFileSync(require('node:path').resolve(__dirname,'../js/components/scatter.js'),'utf8');
const start = source.indexOf('  const isScatterGroupedLinearComparisonEligible =');
const end = source.indexOf('  const computeScatterGroupedLinearModelComparison =',start);
assert.ok(start > 0 && end > start);
const vm = require('node:vm');
const scope = {};
vm.createContext(scope);
vm.runInContext(`${source.slice(start,end)}\nthis.eligible=isScatterGroupedLinearComparisonEligible;`,scope);
assert.equal(scope.eligible('linear','ols',{}),true);
for(const args of [ ['linear','huber',{}],['linear','ols',{range:{minX:1,maxX:null}}],['linear','ols',{parameters:{slope:{fixed:1}}}],['linear','ols',{globalFit:{commonCurve:true}}],['logistic','ols',{}] ]) {
  assert.equal(scope.eligible(...args),false,JSON.stringify(args));
}
assert.match(source,/isScatterGroupedLinearComparisonEligible\(regressionModeValue, fitMethodValue, fitSpec\)/);
console.log('PASS: grouped display-inference parity, real OLS coefficients and metrics, tab-context isolation, grouped OLS comparison eligibility');
