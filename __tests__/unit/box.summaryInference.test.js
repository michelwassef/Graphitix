const assert = require('node:assert/strict');
// Shared vendor runtime used by Graphitix (no external test dependency).
global.jStat = require('../../libs/jstat.min.js').jStat;
require('../../js/shared/stats.js');
const model = require('../../js/shared/boxStatsModel.js');
const summary = require('../../js/shared/summaryData.js');
const raw = [[1,2,3,4,6],[3,5,5,7],[4,8,9,10,13,15]];
const moments = [{n:5,mean:3.2,M2:14.8},{n:4,mean:5,M2:8},{n:6,mean:59/6,M2:449/6}];
const close = (actual, expected, tolerance=1e-8) => assert.ok(Math.abs(actual-expected)<=tolerance,`${actual} != ${expected}`);
const settings = {mode:'single',statsTest:'parametric',statsMode:'all',statsParametricVariant:'classic',statsPaired:false,statsCorrection:'holm',statsPostHoc:'standard',statsCiLevel:0.95};
function compute(overrides={}, entered=true, samples=entered?moments:raw){
  return model.computeBoxStatsModel({...settings,...(entered?{inputKind:'summary'}:{}),selection:samples.map((sample,index)=>({index,label:`Group ${index+1}`,...(entered?{moments:sample}:{values:sample})})),...overrides});
}
// Independent SciPy 1.17.0 oracle: ttest_ind, ttest_1samp, f_oneway, tukey_hsd
// on raw arrays above. The typed path receives only their independently supplied moments.
test('entered moments match SciPy for Student, Welch and one-sample t tests, including confidence limits',()=>{
  const welch=model.tTest(...moments.slice(0,2));
  close(welch.t,-1.517668453762225);close(welch.df,6.941673271572054);close(welch.p,.17324290573755335);close(welch.ciLow,-4.609298867209529);close(welch.ciHigh,1.0092988672095293);
  const student=model.tTestEqualVariance(...moments.slice(0,2));
  close(student.t,-1.4867838833500562);close(student.df,7);close(student.p,.18066463238007358);close(student.ciLow,-4.662772256635284);close(student.ciHigh,1.062772256635284);
  const one=model.tTestOneSample(moments[0],1);
  close(one.t,2.5574480523640246);close(one.p,.06280761100070112);close(one.ciLow,-.1883883880999799);close(one.ciHigh,4.588388388099981);
});
test('classic and Welch ANOVA agree with SciPy unequal-N oracle',()=>{
  const a=model.anova(moments),w=model.computeWelchAnova(moments);
  close(a.F,7.97063844315466);close(a.p,.006274945846391592);close(a.ssWithin,97.63333333333333);close(a.ssBetween,129.7);
  close(w.F,6.304738524605488);close(w.p,.022937739349089915);
});
test('Tukey and Games-Howell agree with SciPy studentized-range oracle',()=>{
  for(const [variant,postHoc,expected] of [['classic','tukey',[.626144760,.006147513,.053897955]],['welch','gamesHowell',[.340258181,.016451750,.066836323]]]){
    const result=compute({statsParametricVariant:variant,statsPostHoc:postHoc});assert.equal(result.ok,true,result.message);
    result.pairs.forEach((pair,i)=>close(pair.adjP,expected[i],3e-7));
  }
});
test('raw and entered mean analysis use the same estimates and multiplicity kernels',()=>{
  const cases=[['all','classic','standard'],['all','classic','anovaPooled'],['all','classic','tukey'],['all','welch','gamesHowell'],['all','welch','tamhaneT2'],['all','welch','dunnettT3Test'],['reference','classic','dunnettTest'],['reference','classic','dunnett'],['reference','welch','dunnettT3'],['oneSample','classic','standard'],['custom','welch','standard']];
  for(const [mode,variant,postHoc] of cases){
    const opts={statsMode:mode,statsParametricVariant:variant,statsPostHoc:postHoc,statsRef:0,statsCustomPairs:[{ai:0,bi:2},{ai:1,bi:2}],statsOneSampleNull:1};
    const a=compute(opts),b=compute(opts,false);assert.ok(a.ok,`${mode}/${postHoc}: ${a.message}`);assert.ok(b.ok,b.message);
    assert.equal(a.assumptionDiagnostics,null);assert.equal(a.report.analysisSpec.inputKind,'entered-summary-moments-v1');assert.match(a.report.methodsText,/No observations were reconstructed/);
    assert.equal(a.pairs.length,b.pairs.length);a.pairs.forEach((p,i)=>{for(const k of ['p','adjP','diff','ciLow','ciHigh'])if(Number.isFinite(b.pairs[i][k]))close(p[k],b.pairs[i][k],1e-7);});
    if(a.overall){close(a.overall.p,b.overall.p);close(a.overall.F,b.overall.F);}
  }
});
test('invalid input, observation-only methods and degenerate typed groups fail closed',()=>{
  for(const opts of [{statsPaired:true},{statsTest:'nonparametric'},{statsParametricVariant:'lognormalClassic'},{statsTrendTest:true},{statsOutlierMode:'grubbs'},{mode:'grouped'}])assert.equal(compute(opts).ok,false);
  for(const bad of [null,{n:1,mean:1,M2:1},{n:3,mean:1,M2:-1},{n:3,mean:1,M2:0},{n:2.5,mean:1,M2:4},{n:3,mean:NaN,M2:4}])assert.equal(compute({},true,[moments[0],bad]).ok,false);
});
test('schema admission and excluded statistic cells are independent of display uncertainty',()=>{
  const format={version:1,kind:'summary',center:'mean',uncertainty:'sem',sampleSize:true};
  const schema={format,layout:'column',orientation:'rows',datasets:1};
  assert.ok(summary.supportsIndependentMeanInference('box',schema));
  assert.equal(summary.supportsIndependentMeanInference('box',{...schema,orientation:undefined}),false);
  assert.equal(summary.supportsIndependentMeanInference('line',schema),false);
  assert.equal(summary.supportsIndependentMeanInference('box',{...schema,format:{...format,center:'median'}}),false);
  const reader=summary.createSourceReader(schema),matrix=[['A'],[12],[2],[4]];
  const record=[...reader.records(matrix)][0].record;close(summary.meanMoments(record).M2,48);
  assert.equal(summary.meanMoments([...reader.records(matrix,(r,c)=>r===3)][0].record),null);
});
