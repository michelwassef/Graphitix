describe('Box named multiple-comparison engines',()=>{
  let model;
  beforeAll(()=>{
    jest.resetModules();
    global.Shared={};
    global.jStat=require('jstat').jStat;
    require('../../js/shared/stats.js');
    require('../../js/shared/boxStatsModel.js');
    model=global.Shared.boxStatsModel;
  });
  test('Dunnett reduces to the unadjusted pooled t-test for one treatment',()=>{
    const groups=[[1,3,4],[4,7,8,9]];
    const result=model.computeDunnettComparisons(groups,['C','T'],0);
    expect(result.ok).toBe(true);
    const expected=model.tTestEqualVariance(...groups);
    expect(result.pairs[0].pAdj).toBeCloseTo(expected.p,12);
    expect(result.pairs[0].ciLow).toBeCloseTo(expected.ciLow,9);
    expect(result.pairs[0].ciHigh).toBeCloseTo(expected.ciHigh,9);
  });
  test('Dunnett T3 reduces to Welch for one pair',()=>{
    const groups=[[1,3,4],[4,7,8,9]];
    const result=model.computeDunnettT3Comparisons(groups,['A','B']);
    expect(result.ok).toBe(true);
    const expected=model.tTest(...groups);
    expect(result.pairs[0].pAdj).toBeCloseTo(expected.p,12);
    expect(result.pairs[0].ciLow).toBeCloseTo(expected.ciLow,9);
    expect(result.pairs[0].ciHigh).toBeCloseTo(expected.ciHigh,9);
  });
  test('T3 matches synthetic native Prism reference results for both selected families',()=>{
    const groups=[[0,1,2,3,4,5],[3,4,5],[1,1.1,1.2,1.3,1.4,1.5,1.6],[2,4,6,8,10]];
    // Native recalculation of synthetic observations, not imported results.
    const all=[
      [0,1,7,0.5698712747210117,-4.840828587632637,1.840828587632637],
      [0,2,5,0.5847541555890883,-1.8168009342970894,4.21680093429709],
      [0,3,6,0.2949782707014913,-9.38967039287217,2.38967039287217],
      [1,2,2,0.12821547783610532,-1.7579926207102758,7.157992620710276],
      [1,3,5,0.7221796165295107,-7.999416880338043,3.9994168803380434],
      [2,3,4,0.11770896504598516,-10.884874438643408,1.4848744386434083]
    ];
    const control=[
      [0,1,7,0.3793518523096757,-4.425393038122754,1.4253930381227544],
      [0,2,5,0.402817718802141,-1.4110058473886304,3.81100584738863],
      [0,3,6,0.18169754460459997,-8.63136651175563,1.6313665117556289]
    ];
    const moments=groups.map(values=>{
      const mean=values.reduce((sum,value)=>sum+value,0)/values.length;
      return {n:values.length,mean,M2:values.reduce((sum,value)=>sum+(value-mean)**2,0)};
    });
    for(const [options,expected] of [[{},all],[{referenceIndex:0},control]]){
      const result=model.computeDunnettT3Comparisons(groups,[],options);
      const summary=model.computeDunnettT3Comparisons(moments,[],options);
      expect(result.ok).toBe(true);
      expect(summary.ok).toBe(true);
      expect(result.pairs).toHaveLength(expected.length);
      result.pairs.forEach((pair,index)=>{
        const [i,j,calibrationDf,pAdj,ciLow,ciHigh]=expected[index];
        const welch=model.tTest(groups[i],groups[j]);
        expect([pair.i,pair.j,pair.calibrationDf]).toEqual([i,j,calibrationDf]);
        expect(pair.df).toBeCloseTo(welch.df,12);
        expect(pair.p).toBeCloseTo(welch.p,12);
        expect(pair.pAdj).toBeCloseTo(pAdj,7);
        expect(pair.ciLow).toBeCloseTo(ciLow,6);
        expect(pair.ciHigh).toBeCloseTo(ciHigh,6);
        for(const field of ['df','calibrationDf','p','pAdj','ciLow','ciHigh'])
          expect(summary.pairs[index][field]).toBeCloseTo(pair[field],9);
      });
    }
  });
  test('matched max-T agrees with independent subject-level Gaussian simulation',()=>{
    const groups=[[0,0,0,0,0,0],[1,2,4,0,1,3],[2,0,-1,3,2,1],[1,2,3,4,0,2]];
    // NumPy default_rng(10870), 1,000,000 six-subject Gaussian samples
    // with corrcoef of the observed contrasts; directly studentize each column.
    // The oracle uses neither the production factorization nor Wishart sampler.
    const expected=[0.070659,0.245647,0.045727];
    const critical=3.3780040579984214;
    const options={iterations:200000,seed:42};
    const result=model.computePairedMaxTComparisons(groups,[],0,options);
    expect(result.ok).toBe(true);
    expect(result.calibration).toEqual({method:'paired-gaussian-max-t',covariance:'empirical-contrast-correlation',rank:3,iterations:200000,seed:42,approximate:true});
    result.pairs.forEach((pair,index)=>{
      const marginal=model.tTestPaired(groups[0],groups[index+1]);
      expect(pair.p).toBeCloseTo(marginal.p,12);
      expect(pair.pAdj).toBeGreaterThanOrEqual(pair.p);
      const p=expected[index];
      expect(Math.abs(pair.pAdj-p)).toBeLessThan(5*Math.sqrt(p*(1-p)*(1/200000+1/1000000)));
      expect(Math.abs((pair.ciHigh-pair.diff)/pair.se-critical)).toBeLessThan(0.035);
      expect(pair.pAdj<0.05).toBe(pair.ciLow>0 || pair.ciHigh<0);
    });
    expect(model.computePairedMaxTComparisons(groups,[],0,options)).toEqual(result);
    const reordered=[groups[1],groups[0],groups[2],groups[3]];
    expect(model.computePairedMaxTComparisons(reordered,[],1,options).pairs.map(p=>p.pAdj)).toEqual(result.pairs.map(p=>p.pAdj));
  });
  test('matched max-T handles orthogonal and singular contrast families, invalid data and confidence resolution',()=>{
    const control=[0,0,0,0,0,0,0,0];
    const a=[0,0,0,0,2,2,2,2],b=[0,0,2,2,0,0,2,2];
    const options={iterations:200000,seed:123};
    const independent=model.computePairedMaxTComparisons([control,a,b],[],0,options);
    expect(independent.ok).toBe(true);
    independent.pairs.forEach(pair=>{
      const expected=1-(1-pair.p)**2;
      expect(Math.abs(pair.pAdj-expected)).toBeLessThan(0.003);
    });
    const collinear=model.computePairedMaxTComparisons([control,a,a.map(x=>4-3*x)],[],0,options);
    expect(collinear.calibration.rank).toBe(1);
    expect(collinear.calibration.iterations).toBe(0);
    collinear.pairs.forEach(pair=>expect(pair.pAdj).toBe(pair.p));
    expect(model.computePairedMaxTComparisons([control,a,b.slice(1)],[],0).ok).toBe(false);
    expect(model.computePairedMaxTComparisons([control,a,control],[],0).ok).toBe(false);
    expect(model.computePairedMaxTComparisons([control,a,b],[],0,{iterations:250,ciLevel:0.999}).ok).toBe(false);
  });
  test('matched max-T is an ordinary owner analysis with explicit approximate calibration and a distinct cache contract',()=>{
    const groups=[[0,1,2,3,4,5],[1,3,2,5,5,8],[3,0,1,4,3,6]];
    const payload={mode:'single',statsMode:'reference',statsRef:1,statsTest:'parametric',statsPaired:true,statsParametricVariant:'classic',statsCiLevel:0.95,statsPostHoc:'pairedMaxT',statsSeed:42,statsMonteCarloIterations:10000,selection:groups.map((values,index)=>({values,index,label:String(index)}))};
    const result=model.computeBoxStatsModel(payload);
    expect(result.ok).toBe(true);
    expect(result.effectiveAnalysisSpec.correctionMethod).toBe('paired-max-t');
    expect(result.effectiveAnalysisSpec.ciType).toBe('simultaneous');
    expect(result.report.analysisSpec.comparisonCalibration).toEqual(result.effectiveAnalysisSpec.comparisonCalibration);
    expect(result.report.analysisSpec.comparisonCalibration.approximate).toBe(true);
    expect(model.computeBoxStatsModel({...payload,statsPaired:false}).ok).toBe(false);
    const legacy=model.computeBoxStatsModel({...payload,statsPostHoc:'pairedDunnett'});
    expect(legacy.ok).toBe(true);
    expect(legacy.effectiveAnalysisSpec.correctionMethod).toBe('dunnett-paired');
    expect(model.formatInferenceMethodLabel('dunnett-paired')).toMatch(/approximation/);
    expect(model.resolvePostHocInferenceMethod('pairedMaxT','holm',2)).toBe('paired-max-t');
  });
  test('independent maximum modulus has the exact normal limit',()=>{
    const q=2.7,m=6;
    const expected=1-Math.pow(1-2*global.jStat.normal.cdf(-q,0,1),m);
    expect(model.studentizedMaximumSF(q,Infinity,new Array(m).fill(0))).toBeCloseTo(expected,10);
  });
  test('named engines reject unavailable variances and preserve zero differences',()=>{
    expect(model.computeDunnettComparisons([[1,1],[2,2]],[],0).ok).toBe(false);
    expect(model.computeDunnettT3Comparisons([[1,1],[2,2]],[]).ok).toBe(false);
    expect(model.computeDunnettComparisons([[1,2,3],[1,2,3]],[],0).pairs[0].pAdj).toBe(1);
  });
  test('ROUT fits a constant location, excludes an extreme and preserves indices',()=>{
    const values=[8,9,10,11,12,9,10,11,10,100];
    const result=model.detectRoutOutliers(values);
    expect(result.converged).toBe(true);
    expect(result.removed.map(item=>item.index)).toEqual([9]);
    expect(result.kept).toEqual(values.slice(0,9));
    expect(result.center).toBeGreaterThan(9);
    expect(result.center).toBeLessThan(11);
  });
  test('ROUT leaves small or constant samples intact and is affine invariant',()=>{
    expect(model.detectRoutOutliers([1,2,50]).removed).toEqual([]);
    expect(model.detectRoutOutliers([3,3,3,3]).removed).toEqual([]);
    const values=[8,9,10,11,12,9,10,11,10,100];
    const original=model.detectRoutOutliers(values);
    const shifted=model.detectRoutOutliers(values.map(value=>17-3*value));
    expect(shifted.removed.map(item=>item.index)).toEqual([9]);
    expect(shifted.center).toBeCloseTo(17-3*original.center,8);
    expect(shifted.rsdr).toBeCloseTo(3*original.rsdr,8);
  });
  test('ROUT custom comparisons and ordinary results use the same screened observations',()=>{
    const selection=[{index:7,label:'A',values:[8,9,10,11,12,9,10,11,10,100]},{index:9,label:'B',values:[3,3,5,5,8,3,5,5,6,5]}];
    for(const statsPaired of [false,true]){
      const base={mode:'single',statsMode:'all',statsTest:'parametric',statsParametricVariant:'classic',statsPaired,statsOutlierMode:'routTest',selection};
      const ordinary=model.computeBoxStatsModel(base);
      const custom=model.computeBoxStatsModel({...base,statsMode:'custom',statsCustomPairs:[{ai:7,bi:9}]});
      expect(custom.ok).toBe(true);
      expect(custom.outlierAudit.exclusions).toHaveLength(1);
      expect(custom.groupSummaries).toEqual(ordinary.groupSummaries);
      expect(custom.pairs[0].p).toBeCloseTo(ordinary.pairs[0].p,12);
      expect(custom.report.analysisSpec.outlierQ).toBe(0.01);
    }
  });
  test('ROUT paired screening reports the original source-row ID',()=>{
    const a=[8,9,10,11,12,9,10,11,10,100],b=a.map(()=>0),rows=[0,2,3,4,5,6,7,8,9,11];
    const result=model.preprocessStatsGroups([a,b],['A','B'],{statsPaired:true,statsMode:'all',statsOutlierMode:'routTest',rowIndicesByGroup:[rows,rows]});
    expect(result.groups.map(group=>group.length)).toEqual([9,9]);
    expect(result.exclusions.map(item=>item.index)).toEqual([11]);
    expect(result.auditNotes.join(' ')).toContain('paired differences');
  });
  test('new post-hoc methods have explicit scopes and do not reinterpret saved Sidak choices',()=>{
    const groups=[[10,12,15,19],[20,21,25],[4,8,9,11,14,18]];
    const selection=groups.map((values,index)=>({values,index,label:String(index)}));
    const base={mode:'single',statsMode:'reference',statsRef:1,statsTest:'parametric',statsParametricVariant:'classic',statsCiLevel:0.9,selection};
    const dunnett=model.computeBoxStatsModel({...base,statsPostHoc:'dunnettTest'});
    expect(dunnett.ok).toBe(true);
    expect(dunnett.effectivePostHoc).toBe('dunnettTest');
    expect(dunnett.effectiveAnalysisSpec.ciType).toBe('simultaneous');
    const sidak=model.computeBoxStatsModel({...base,statsPostHoc:'dunnett'});
    expect(sidak.effectivePostHoc).toBe('dunnett');
    expect(sidak.effectiveAnalysisSpec.ciType).toBe('sidak-adjusted-marginal');
    const t3=model.computeBoxStatsModel({...base,statsMode:'all',statsPostHoc:'dunnettT3Test'});
    expect(t3.ok).toBe(true);
    expect(t3.pairs).toHaveLength(3);
    expect(t3.effectiveAnalysisSpec.effectiveAlternative).toBe('two-sided');
    expect(t3.effectiveAnalysisSpec.calibrationDegreesOfFreedomByComparison.map(item=>item.df))
      .toEqual(t3.pairs.map(pair=>Math.round(pair.df)));
    expect(t3.report.analysisSpec.calibrationDegreesOfFreedomByComparison)
      .toEqual(t3.effectiveAnalysisSpec.calibrationDegreesOfFreedomByComparison);
    expect(model.computeBoxStatsModel({...base,statsPostHoc:'dunnettT3Test'}).ok).toBe(false);
  });
});
