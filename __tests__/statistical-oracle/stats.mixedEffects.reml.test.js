'use strict';
const {buildCases}=require('../../test-support/mixedEffectsCases');
const oracle=process.env.GRAPHITIX_REML_LIVE_ORACLE==='1'
  ? require('../../scripts/generate-mixed-effects-oracle.cjs').generateReference()
  : require('../fixtures/mixed-effects-kr-oracle.json');
const {expectClose}=require('../../test-support/oracleComparison');
const model=require('../../js/shared/mixedEffectsModel');
require('../../js/shared/stats.js');
const stats=global.Shared.stats;
const tolerance={abs:2e-8,rel:3e-6};
function compareArray(a,b,label,tol=tolerance){
  const aa=a.flat(Infinity),bb=[b].flat(Infinity);
  expect(aa.length).toBe(bb.length);
  aa.forEach((v,i)=>expectClose(v,bb[i],label+' '+i,tol));
}
describe('REML and Kenward–Roger independent R oracle',()=>{
  const cases=buildCases();
  test('reference provenance and case inventory are explicit',()=>{
    expect(oracle.cases.map(c=>c.id)).toEqual(cases.map(c=>c.id));
    expect(oracle.runtime).toEqual(['4.4.2','1.1.37','0.5.4','2.0.0']);
  });
  test.each(cases)('$id: fit, covariance, F, df, p, estimates and intervals',c=>{
    const ref=oracle.cases.find(x=>x.id===c.id);
    const fit=model.fitRandomIntercept(c.observations,c.cellCount);
    expect(fit.ok).toBe(true);
    expect(fit.boundary).toBe(ref.boundary);
    expectClose(fit.subjectVariance,ref.subjectVariance,'subject variance',tolerance);
    expectClose(fit.residualVariance,ref.residualVariance,'residual variance',tolerance);
    compareArray(fit.coefficients,ref.coefficients,'coefficients');
    compareArray(fit.covariance,ref.covariance,'covariance');
    if(ref.boundary){
      expect(fit.inference).toBeNull();
      expect(model.kenwardRoger(fit,c.contrasts[0]).ok).toBe(false);
      return;
    }
    compareArray(fit.adjustedCovariance,ref.adjustedCovariance,'adjusted covariance');
    c.contrasts.forEach((L,i)=>{
      const actual=model.kenwardRoger(fit,L),want=ref.tests[i];
      expect(actual.ok).toBe(true);
      for(const field of ['F','dfNumerator','dfDenominator','fScale'])expectClose(actual[field],want[field],field,tolerance);
      compareArray(actual.estimate,want.estimate,'contrast estimate');
      compareArray(actual.covariance,want.covariance,'contrast covariance');
      expectClose(stats.fUpperTail(actual.F,actual.dfNumerator,actual.dfDenominator),want.p,'p',{abs:1e-12,rel:2e-5});
      if(L.length===1){
        const se=Math.sqrt(actual.covariance[0][0]);
        expectClose(se,want.se,'SE',tolerance);
        for(const [level,field] of [[.95,'ci95'],[.90,'ci90']]){
          const radius=se*stats.studentTQuantile((1+level)/2,actual.dfDenominator);
          compareArray([actual.estimate[0]-radius,actual.estimate[0]+radius],want[field],field);
        }
      }
    });
  });
  test('translation, scaling, row permutations and interleaved fits preserve inference',()=>{
    const c=cases.find(x=>x.id==='missing-two-way'),base=model.fitRandomIntercept(c.observations,c.cellCount);
    const L=c.contrasts[0],expected=model.kenwardRoger(base,L);
    for(const [offset,factor] of [[1e9,1],[0,1e-40],[0,1e40],[0,-7]]){
      const transformed=c.observations.map(o=>({...o,value:offset+factor*o.value})).reverse();
      const f=model.fitRandomIntercept(transformed,c.cellCount);
      expect(f.ok).toBe(true);
      const result=model.kenwardRoger(f,L);
      expect(result.ok).toBe(true);
      expectClose(result.F,expected.F,'invariant F',{abs:1e-6,rel:1e-6});
      expectClose(result.dfDenominator,expected.dfDenominator,'invariant df',{abs:1e-6,rel:1e-6});
      expectClose(result.estimate[0]/factor,expected.estimate[0],'signed contrast',{abs:1e-6,rel:1e-6});
      expectClose(f.subjectVariance/(factor*factor),base.subjectVariance,'scaled variance',{abs:1e-6,rel:1e-6});
    }
    expect(model.kenwardRoger(base,L)).toEqual(expected);
  });
  test('rejects invalid observations, duplicated subject cells and singular contrasts',()=>{
    const c=cases[0];
    const fit=model.fitRandomIntercept(c.observations,c.cellCount);
    expect(model.fitRandomIntercept([...c.observations,c.observations[0]],c.cellCount).ok).toBe(false);
    expect(model.fitRandomIntercept(c.observations.map(o=>({...o,value:1})),c.cellCount).ok).toBe(false);
    expect(model.fitRandomIntercept(c.observations.filter(o=>o.cell!==0),c.cellCount).ok).toBe(false);
    expect(model.fitRandomIntercept(c.observations.map((o,i)=>({...o,subject:String(i)})),c.cellCount).ok).toBe(false);
    expect(model.fitRandomIntercept(c.observations.map((o,i)=>({...o,value:i===0?null:o.value})),c.cellCount).ok).toBe(false);
    expect(model.kenwardRoger(fit,[c.contrasts[0][0],c.contrasts[0][0]]).ok).toBe(false);
    expect(model.kenwardRoger(fit,[[0,0,0,0]]).ok).toBe(false);
  });
});

describe('Ordinary grouped analysis against the R oracle',()=>{
  const box=require('../../js/shared/boxStatsModel');
  const analysis=require('../../js/shared/mixedEffectsAnalysis');
  const cases=buildCases().filter(c=>oracle.cases.find(r=>r.id===c.id).grouped);
  function groupedData(c){
    const rows=[];
    for(const o of c.observations){
      const subject=Number(o.subject.split(':').at(-1));
      const index=subject*2+2;
      while(rows.length<=index)rows.push(Array(c.cellCount).fill(null));
      rows[index][o.cell]=o.value;
    }
    const data=box.collectGroupedObservations(rows,{groupsCount:c.groups,conditionsCount:c.conditions,
      headerRows:2,parseValue:v=>v==null?NaN:Number(v)});
    return {...data,groupLabels:Array.from({length:c.groups},(_,i)=>'Group '+i),
      conditionLabels:Array.from({length:c.conditions},(_,i)=>'Condition '+i)};
  }
  function checkEstimate(actual,want,ci){
    expectClose(actual.estimate,want.estimate,'estimate',tolerance);
    expectClose(actual.se,want.se,'SE',tolerance);
    expectClose(actual.df,want.dfDenominator,'df',tolerance);
    compareArray([actual.ciLow,actual.ciHigh],ci,'interval');
  }
  test.each(cases)('$id: fixed effects, means, all contrast scopes and family policies',c=>{
    const ref=oracle.cases.find(r=>r.id===c.id).grouped;
    const data=groupedData(c);
    const base=analysis.compute(data,{scope:'none',familyMode:'global',correction:'none',ciLevel:.95});
    expect(base.ok).toBe(true);
    expect(base.totalN).toBe(c.observations.length);
    expect(base.subjectCount).toBe(new Set(c.observations.map(o=>o.subject)).size);
    expect(base.effects.map(r=>r.id).sort()).toEqual(Object.keys(ref.effects).sort());
    for(const effect of base.effects){
      const want=ref.effects[effect.id];
      for(const field of ['F','dfNumerator','dfDenominator','fScale'])expectClose(effect[field],want[field],field,tolerance);
      expectClose(effect.p,want.p,'p',{abs:1e-12,rel:2e-5});
    }
    expect(base.means.map(r=>r.id).sort()).toEqual(Object.keys(ref.means).sort());
    for(const mean of base.means)checkEstimate(mean,ref.means[mean.id],ref.means[mean.id].ci95);
    for(const [scope,wants] of Object.entries(ref.scopes)){
      if(!wants.length)continue;
      for(const familyMode of ['global','within-scope'])for(const correction of ['none','holm','bonferroni']){
        const result=box.computeBoxStatsModel({mode:'grouped',grouped:{analysis:'mixedEffectsREMLPostHoc',data,
          comparisonScope:scope,multiplicityFamily:familyMode},statsCorrection:correction,statsCiLevel:.95,statsAlpha:.05});
        expect(result.ok).toBe(true);
        const rows=result.tables.find(t=>t.section==='comparisons').rows;
        expect(rows.map(r=>r.id)).toEqual(wants.map(r=>r.id));
        rows.forEach((row,i)=>{
          const want=wants[i],family=want[familyMode];
          expect(row.familySize).toBe(family.size);
          expect(row.familyKey).toBe(familyMode==='global'?'global':want.family);
          checkEstimate(row,want,correction==='bonferroni'?family.bonfCI95:want.ci95);
          expectClose(row.p,want.p,'raw p',{abs:1e-12,rel:2e-5});
          expectClose(row.adjustedP,correction==='none'?want.p:family[correction],'adjusted p',{abs:1e-12,rel:2e-5});
        });
      }
    }
    expect(analysis.compute({...data,sourceRowIndices:data.sourceRowIndices.map(()=>0)},
      {scope:'none',familyMode:'global',correction:'none',ciLevel:.95}).ok).toBe(false);
  });
});

test('entirely unobserved conditions are reported without shifting physical cell endpoints',()=>{
  const box=require('../../js/shared/boxStatsModel');
  const analysis=require('../../js/shared/mixedEffectsAnalysis');
  const c=buildCases().find(x=>x.id==='missing-two-way'),C=c.conditions,G=c.groups;
  const rows=[];
  for(const o of c.observations){
    const r=Number(o.subject.split(':').at(-1));
    while(rows.length<=r)rows.push(Array(G*(C+2)).fill(null));
    rows[r][Math.floor(o.cell/C)*(C+2)+1+o.cell%C]=o.value;
  }
  const data={...box.collectGroupedObservations(rows,{groupsCount:G,conditionsCount:C+2,headerRows:0,parseValue:v=>v===null?NaN:v}),
    conditionLabels:['Excluded before',...Array.from({length:C},(_,i)=>'C'+i),'Excluded after']};
  const result=analysis.compute(data,{scope:'simpleEffects',familyMode:'within-scope',correction:'holm',ciLevel:.95});
  expect(result.ok).toBe(true);
  expect(result.omittedConditions).toEqual(['Excluded before','Excluded after']);
  expect(result.conditionIndices).toEqual(Array.from({length:C},(_,i)=>i+1));
  const reference=oracle.cases.find(x=>x.id===c.id);
  expectClose(result.subjectVariance,reference.subjectVariance,'subject variance',tolerance);
  expectClose(result.residualVariance,reference.residualVariance,'residual variance',tolerance);
  expect(result.comparisons).toHaveLength(reference.grouped.scopes.simpleEffects.length);
  for(const [i,row] of result.comparisons.entries()){
    const wanted=reference.grouped.scopes.simpleEffects[i];
    expectClose(row.adjustedP,wanted['within-scope'].holm,'Holm p',{abs:1e-12,rel:2e-5});
    for(const cell of [row.cellA,row.cellB])expect(cell%(C+2)).toBeGreaterThan(0);
    for(const cell of [row.cellA,row.cellB])expect(cell%(C+2)).toBeLessThan(C+1);
  }
  const broken=JSON.parse(JSON.stringify(data));
  broken.allRows.forEach(row=>{row[0][1]=null;});
  expect(analysis.compute(broken,{scope:'simpleEffects',familyMode:'within-scope',correction:'holm',ciLevel:.95}).ok).toBe(false);
});
