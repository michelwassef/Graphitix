const assert = require('node:assert/strict');
global.window = global;
global.jStat = require('../../libs/jstat.min.js').jStat;
require('../../js/shared/stats.js');
require('../../js/shared/regression.js');

const tools = global.Shared.regressionTools;
const xs = [[0,1,2,4,5],[0,2,3,6],[1,2,4,5,7,8]];
const ys = [[1,4,4,7,9],[2,4,6,9],[3,4,9,10,14,16]];
const groups = xs.map((row,i)=>({id:'dataset-'+i,label:'Dataset '+i,points:row.map((x,j)=>({x,y:ys[i][j]}))}));
const close = (actual,expected)=>assert.ok(Number.isFinite(actual)&&Math.abs(actual-expected)<1e-8*Math.max(1,Math.abs(expected)), actual+' != '+expected);

// Independent statsmodels OLS: group indicators + group-specific X columns;
// nested common-line and parallel-line tests, full-model t contrasts, Holm.
test('planned grouped comparisons reproduce unequal-sample ANCOVA oracle',()=>{
  const common=tools.computeXYComparisons(groups,{mode:'linear',intent:'common'});
  const slopes=tools.computeXYComparisons(groups,{mode:'linear',intent:'slopes'});
  const pairs=tools.computeXYComparisons(groups,{mode:'linear',intent:'pairwiseSlopes'});
  assert.equal(common.ok,true);assert.equal(slopes.ok,true);assert.equal(pairs.ok,true);
  close(common.overall.fStatistic,8.236312992115604);
  close(common.overall.pValue,0.004451883791381646);
  assert.equal(common.overall.df1,4);assert.equal(common.overall.df2,9);
  close(slopes.overall.fStatistic,10.480964730866758);
  close(slopes.overall.pValue,0.004461976667049966);
  assert.equal(slopes.overall.df1,2);assert.equal(slopes.overall.df2,9);
  close(pairs.pooledVariance,0.3240137812230834);
  const expected=[
    [0.2668217054263582,0.1900493239524682,1.4039602976598375,0.1938839096402258,0.1938839096402258],
    [-0.43984496124030925,0.16576603402237747,-2.6534082439405693,0.02632870614239617,0.05265741228479234],
    [-0.7066666666666674,0.1610003183159793,-4.38922527643556,0.0017475193715224295,0.005242558114567288]
  ];
  assert.equal(pairs.pairs.length,expected.length);
  pairs.pairs.forEach((pair,i)=>['difference','se','t','p','adjustedP'].forEach((key,j)=>close(pair[key],expected[i][j])));
});
test('comparison intent never silently substitutes an ineligible model or dataset',()=>{
  assert.equal(tools.computeXYComparisons(groups,{mode:'linear',intent:'none'}),null);
  for(const options of [{mode:'none'},{mode:'linear',method:'huber'},{mode:'linear',inputKind:'entered-summary-moments-v1'},{mode:'exponential'}]){
    assert.equal(tools.computeXYComparisons(groups,{...options,intent:'common'}).ok,false);
  }
  assert.equal(tools.computeXYComparisons([...groups,{id:'constant-x',points:[{x:1,y:1},{x:1,y:2},{x:1,y:3}]}],{mode:'linear',intent:'pairwiseSlopes'}).ok,false);
});
