const assert = require('node:assert/strict');
global.jStat = require('../../libs/jstat.min.js').jStat;
require('../../js/shared/stats.js');
const model = require('../../js/shared/boxStatsModel.js');
const summary = require('../../js/shared/summaryData.js');
const raw = [[[8,10,14,16],[9,12,14,17],[12,15,18,19]],[[10,13,17,20],[18,20,24,26],[23,26,28,31]]];
const cellMoments = raw.map(row => row.map(model.sampleMoments));
const design = {ok:true,groupsCount:2,conditionsCount:3,groupLabels:['Control','Treatment'],conditionLabels:['D1','D2','D3']};
const rawData = {...design,cellData:raw,observedCellData:raw,rowsWithData:4,rows:Array.from({length:4},(_,k)=>raw.map(row=>row.map(cell=>cell[k])))};
rawData.allRows=rawData.rows;
const typed = {...design,inputKind:'summary',cellMoments};
function run(analysis, data=typed, scope='groupsWithinCondition', family='global', correction='holm'){
  return model.computeBoxStatsModel({mode:'grouped',...(data.inputKind==='summary'?{inputKind:'summary'}:{}),grouped:{analysis,data,comparisonScope:scope,multiplicityFamily:family},statsCorrection:correction,statsAlpha:.05,statsCiLevel:.95});
}
const close=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,`${a} != ${b}`);
const p = cell => Number(cell.value);
test('balanced independent factorial ANOVA uses the same cell-moment kernel as raw complete-case ANOVA',()=>{
  const a=run('twoWayAnova'),b=run('twoWayAnova',rawData);
  assert.ok(a.ok,a.message);assert.ok(b.ok,b.message);
  assert.deepEqual(a.tables,b.tables);
  assert.equal(a.report.analysisSpec.inputKind,'entered-summary-moments-v1');
  assert.equal(a.report.analysisSpec.totalN,24);
  assert.deepEqual(a.report.analysisSpec.sampleSizes,[[4,4,4],[4,4,4]]);
  assert.equal(a.report.analysisSpec.rowsWithData,undefined);
  assert.match(a.report.methodsText,/No observations were reconstructed/);
  assert.doesNotMatch(a.report.methodsText,/complete rows/);
});
test('per-condition Welch tests and independent comparison families share raw mean kernels',()=>{
  const a=run('rowTTests'),b=run('rowTTests',rawData);
  assert.ok(a.ok,a.message);assert.deepEqual(a.tables,b.tables);
  assert.equal(a.correctionCount,3);assert.equal(a.report.analysisSpec.multiplicityFamily,'global');
  for(const scope of ['groupsWithinCondition','cellMeans']){
    const typedResult=run('multipleComparisons',typed,scope),rawResult=run('multipleComparisons',rawData,scope);
    assert.ok(typedResult.ok,typedResult.message);assert.ok(rawResult.ok,rawResult.message);
    assert.equal(typedResult.correctionCount,scope==='cellMeans'?15:3);
    typedResult.tables[0].rows.forEach((row,index)=>{
      const other=rawResult.tables[0].rows[index];
      for(const key of ['p','adjP','statistic','df','difference','ciLow','ciHigh'])close(row[key],other[key]);
    });
  }
  const within=run('multipleComparisons',typed,'conditionsWithinGroup','within-scope');
  assert.ok(within.ok,within.message);assert.equal(within.correctionCount,6);
  assert.ok(within.tables[0].rows.every(row=>row.method==='Welch t-test'&&!row.paired));
  close(within.tables[0].rows[0].p,model.tTest(cellMoments[0][0],cellMoments[0][1]).p);
  const unequal=structuredClone(typed);unequal.cellMoments[1][0].n=6;
  assert.ok(run('rowTTests',unequal).ok);assert.ok(run('multipleComparisons',unequal,'cellMeans').ok);
  assert.equal(run('twoWayAnova',unequal).ok,true);
});
test('invalid cells and unsupported methods cannot publish an incomplete family',()=>{
  for(const analysis of ['rowRandomMixed','nestedRepeatedTwoWay','threeWayAnova'])assert.equal(run(analysis).ok,false);
  for(const scope of ['groupMarginals','conditionMarginals'])assert.equal(run('multipleComparisons',typed,scope).ok,false);
  for(const cell of [null,{n:1,mean:2,M2:0},{n:4,mean:2,M2:0},{n:4,mean:NaN,M2:3}]){
    const invalid=structuredClone(typed);invalid.cellMoments[0][2]=cell;
    for(const analysis of ['twoWayAnova','rowTTests','multipleComparisons']){
      const result=run(analysis,invalid);assert.equal(result.ok,false);assert.equal(result.inputKind,'summary');assert.deepEqual(result.tables,[]);
    }
  }
});
test('grouped source adapter retains every declared cell, role exclusions and factor identities',()=>{
  const format={version:1,kind:'summary',center:'mean',uncertainty:'sem',sampleSize:true};
  const schema={format,layout:'grouped',orientation:'rows',datasets:4,conditionsPerGroup:2};
  const matrix=[['Control','','Treatment',''],['D1','D2','D1','D2'],[12,16,20,28],[2,2,3,3],[4,4,4,4]];
  const snapshot={schema,matrix};
  assert.ok(summary.supportsIndependentMeanInference('box',schema));
  const data=summary.groupedMeanInput(snapshot);assert.ok(data.ok);assert.equal(data.cellMoments.length,2);close(data.cellMoments[1][0].M2,108);
  assert.equal(summary.groupedMeanInput({...snapshot,isExcluded:(r,c)=>r===4&&c===1}).cellMoments[0][1],null);
  const mismatch=structuredClone(snapshot);mismatch.matrix[1][3]='D3';assert.equal(summary.groupedMeanInput(mismatch).ok,false);
  const duplicate=structuredClone(snapshot);duplicate.matrix[0][2]='Control';assert.equal(summary.groupedMeanInput(duplicate).ok,false);
});

// Independent reference: scipy.stats.f.sf and scipy.stats.ttest_ind
// (SciPy 1.17.0), computed on the raw fixture above.
test('factorial F tests and Welch comparisons match independent SciPy probabilities',()=>{
  const anova=run('twoWayAnova');
  const expected=[6.213526439499712e-5,0.0013443801822287593,0.09845551680753319];
  const expectedSS=[352.66666666666663,256,69.3333333333333,236];
  anova.tables[0].rows.forEach((row,i)=>{
    close(Number(row.ss),expectedSS[i],5.1e-5);
    if(i<3)close(p(row.p),expected[i],1e-12);
  });
  const rows=run('rowTTests').tables[0].rows;
  const reference=[0.3355497828878595,0.011167064803741827,0.003149070095048855];
  const holm=[reference[0],2*reference[1],3*reference[2]];
  rows.forEach((row,i)=>{close(p(row.p),reference[i],1e-12);close(p(row.padjust),holm[i],1e-12);});
});

// Independent statsmodels OLS, sum contrasts, typ=3; deliberately unequal N
// and incomplete rows. The nulls do not encode matching between cells.
test('unbalanced Type III effects match sum-coded OLS and are invariant to transposition',()=>{
  const cells=[[[1,2,4],[4,9],[2,5,8,11]],[[3,5,8,12],[6,7,10],[9,11,15,18,22]],[[0,1],[4,6,10,12,14],[8,13,17]]];
  const spec={ok:true,groupsCount:3,conditionsCount:3,groupLabels:['A','B','C'],conditionLabels:['X','Y','Z']};
  const moments=cells.map(row=>row.map(model.sampleMoments));
  const raw={...spec,observedCellData:cells,cellData:cells.map(row=>row.map(cell=>cell.slice(0,2))),rowsWithData:2};
  const typed={...spec,inputKind:'summary',cellMoments:moments};
  const a=run('twoWayAnova',raw),b=run('twoWayAnova',typed);
  assert.ok(a.ok,a.message);assert.ok(b.ok,b.message);assert.deepEqual(a.tables,b.tables);
  const f=a.tables[0].factorial;
  assert.equal(f.totalN,31);assert.equal(f.residualDf,22);close(f.residualSS,336.8);
  const expected=[[111.169463613028,3.630831650069207,.043387076982273],[317.435290195686,10.367542138220157,.000673006527935],[90.668624985713,1.480633721560038,.242104604859266]];
  Object.values(f.effects).forEach((effect,i)=>{close(effect.ss,expected[i][0]);close(effect.f,expected[i][1]);close(effect.p,expected[i][2],1e-12);});
  const transposed={...typed,cellMoments:moments[0].map((_,i)=>moments.map(row=>row[i]))};
  const t=run('twoWayAnova',transposed).tables[0].factorial;
  close(t.effects.group.ss,f.effects.condition.ss);close(t.effects.condition.ss,f.effects.group.ss);close(t.effects.interaction.ss,f.effects.interaction.ss);
  const missing=structuredClone(raw);missing.observedCellData[2][2]=[];
  assert.equal(run('twoWayAnova',missing).ok,false,'an absent cell is not a smaller factorial design');
});

test('pooled contrasts use the full factorial residual and their exact multiplicity families',()=>{
  const a=run('twoWayAnovaPostHoc',typed,'groupsWithinCondition','global','sidak');
  const b=run('twoWayAnovaPostHoc',rawData,'groupsWithinCondition','global','sidak');
  assert.ok(a.ok,a.message);assert.ok(b.ok,b.message);assert.deepEqual(a.tables,b.tables);
  const f=a.tables[0].factorial;
  assert.equal(a.tables.length,2);assert.equal(a.correctionCount,3);
  const nominal=run('twoWayAnovaPostHoc',typed,'groupsWithinCondition','within-scope','sidak');
  assert.ok(nominal.ok,nominal.message);
  for(const [i,row] of a.tables[1].rows.entries()){
    const unadjusted=nominal.tables[1].rows[i];
    assert.equal(row.method,'ANOVA-pooled t-test');assert.equal(row.df,f.residualDf);
    assert.equal(row.paired,false);close(row.se,Math.sqrt(f.residualMS*(1/4+1/4)));
    close(row.adjP,-Math.expm1(3*Math.log1p(-row.p)),1e-12);
    close(unadjusted.adjP,row.p,1e-12);assert.ok(row.ciLow<unadjusted.ciLow && row.ciHigh>unadjusted.ciHigh);
  }
  const within=run('twoWayAnovaPostHoc',typed,'conditionsWithinGroup','within-scope','bonferroni');
  assert.ok(within.ok,within.message);assert.equal(within.tables[1].rows.length,6);
  within.tables[1].rows.forEach(row=>close(row.adjP,Math.min(1,3*row.p),1e-12));
  for(const [scope,family,correction] of [['groupMarginals','global','sidak'],['unknown','global','sidak'],['groupsWithinCondition','unknown','sidak'],['groupsWithinCondition','global','holm']]){
    const rejected=run('twoWayAnovaPostHoc',typed,scope,family,correction);
    assert.equal(rejected.ok,false);assert.deepEqual(rejected.tables,[]);
  }
  const bad=structuredClone(typed);bad.cellMoments[0][0]=null;
  assert.equal(run('twoWayAnovaPostHoc',bad,'groupsWithinCondition','global','sidak').ok,false);
});

test('grouped comparison annotations preserve cell identities and adjusted decision probabilities',()=>{
  for(const data of [rawData,typed])for(const analysis of ['rowTTests','multipleComparisons','twoWayAnovaPostHoc']){
    const result=run(analysis,data,'groupsWithinCondition','global',analysis==='twoWayAnovaPostHoc'?'bonferroni':'holm');
    assert.ok(result.ok,result.message);
    assert.equal(result.sourceConditionCount,3);
    assert.deepEqual(result.pairs.map(pair=>[pair.ai,pair.bi]),[[0,3],[1,4],[2,5]]);
    const table=result.tables.find(t=>t.section==='comparisons');
    assert.deepEqual(result.pairs.map(pair=>pair.p),table.rows.map(row=>row.decisionP??row.adjP));
  }
  for(const scope of ['groupMarginals','conditionMarginals']){
    const result=run('multipleComparisons',rawData,scope);
    assert.ok(result.ok,result.message);assert.deepEqual(result.pairs,[]);
  }
});

test('explicit grouped design is independent of scope and preserves legacy numerics',()=>{
  function explicit(design,data=rawData,scope='conditionsWithinGroup'){
    return model.computeBoxStatsModel({mode:'grouped',...(data.inputKind==='summary'?{inputKind:'summary'}:{}),grouped:{
      analysis:'multipleComparisons',data,comparisonScope:scope,multiplicityFamily:'within-scope',comparisonDesign:design
    },statsCorrection:'holm',statsAlpha:.05,statsCiLevel:.95});
  }
  const independent=explicit('independent'),matched=explicit('nested'),old=run('multipleComparisons',rawData,'conditionsWithinGroup','within-scope');
  assert.ok(independent.ok,independent.message);assert.ok(matched.ok,matched.message);
  assert.deepEqual(matched.tables,old.tables);
  const summaryResult=explicit('independent',typed);assert.ok(summaryResult.ok,summaryResult.message);
  independent.tables[0].rows.forEach((row,i)=>{for(const key of ['p','adjP','statistic','df','difference','ciLow','ciHigh'])close(row[key],summaryResult.tables[0].rows[i][key]);});
  assert.ok(independent.tables[0].rows.every(row=>row.method==='Welch t-test'));
  assert.ok(matched.tables[0].rows.every(row=>row.method==='Paired t-test'));
  // Independent SciPy 1.17.1 ttest_ind(equal_var=False), ttest_rel,
  // statsmodels multipletests(method='holm'), separately for each group.
  for(const [result,reference,adjusted] of [
    [independent,[.7012177959736328,.14977794463305147,.24179163111053337,.051185564247132616,.005717908080060379,.09102966976311747],
      [.7012177959736328,.4493338338991544,.48358326222106673,.10237112849426523,.017153724240181138,.10237112849426523]],
    [matched,[.09172111331157186,.0022595035797782037,.005207858944662818,.0004321726435080979,.00024357785427646717,.001172216444716886],
      [.09172111331157186,.006778510739334611,.010415717889325635,.0008643452870161958,.0007307335628294015,.001172216444716886]]
  ])result.tables[0].rows.forEach((row,i)=>{
    close(row.p,reference[i],1e-12);close(row.adjP,adjusted[i],1e-12);
  });
  assert.equal(explicit('nested',typed).ok,false);
  assert.equal(explicit('nested',rawData,'cellMeans').ok,false);
  assert.equal(explicit('crossed').ok,false);
});
test('grouped analysis specification distinguishes total contrasts, family sizes and model capability',()=>{
  const plan=(analysis,scope,family,design)=>model.resolveGroupedAnalysisPlan({analysis,comparisonScope:scope,multiplicityFamily:family,comparisonDesign:design},rawData,'holm');
  const separate=plan('multipleComparisons','groupsWithinCondition','within-scope','independent');
  assert.deepEqual(separate.familySizes,[1,1,1]);assert.equal(separate.total,3);assert.equal(separate.method,'none');
  const global=plan('multipleComparisons','groupsWithinCondition','global','independent');
  assert.deepEqual(global.familySizes,[3]);assert.equal(global.method,'holm');
  const complete=plan('rowTTests','conditionsWithinGroup','within-scope','nested');
  assert.deepEqual(complete.familySizes,[3]);assert.equal(complete.scope,'groupsWithinCondition');
  const mixed=plan('mixedEffectsREMLPostHoc','simpleEffects','within-scope');
  assert.equal(mixed.modelId,'mixedEffectsREML');assert.equal(mixed.design,'nested');
  assert.deepEqual(mixed.familySizes,[1,1,1,3,3]);assert.equal(mixed.total,9);
  assert.equal(plan('mixedEffectsREML','simpleEffects','global').comparing,false);
});
