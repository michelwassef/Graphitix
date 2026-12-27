'use strict';
const assert = require('node:assert/strict');
global.jStat = require('../../libs/jstat.min.js').jStat;
require('../../js/shared/stats.js');
const box = require('../../js/shared/boxStatsModel.js');
const summary = require('../../js/shared/summaryData.js');
const analyses = require('../../js/shared/prismAnalyses.js');
const fixtures = require('../fixtures/prism-summary-analysis-recipes.json');
const format={version:1,kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true};
const source={sheetId:'sheet',datasetIds:['a','b']};
function definition(cls,schema,content,table){
  const nativeDescriptor={uid:`analysis-${cls}`,sheet:{uid:`analysis-${cls}`,analysisClass:cls,isAllDataAnalyzed:true,isCalculated:true,
    inputSheets:[{uid:'sheet'}],inputDataSets:[{uid:'a'},{uid:'b'}]},parameters:{$id:`analyses/${schema}/parameters.schema.json`,content},
    inputSheets:['sheet'],inputDatasets:['a','b'],sourceTable:{sheetId:'sheet',datasetIds:['a','b'],...table},resultViews:[]};
  return analyses.parameterOnlyDefinition({nativeDescriptor});
}
function changeFormat(d,dataFormat){
  const copy=JSON.parse(JSON.stringify(d));copy.nativeDescriptor.sourceTable.dataFormat=dataFormat;
  return analyses.parameterOnlyDefinition(copy);
}
test('native Student, Welch and ordinary one-way settings are independent of source representation',()=>{
  for(const name of ['student','welch','tukey']){
    const entered=analyses.parameterOnlyDefinition(fixtures[name]);
    const raw=changeFormat(entered,'y_single');
    assert.equal(raw.status,'supported',name);assert.equal(entered.status,'supported',name);
    assert.deepEqual(raw.settings,entered.settings,name);
  }
  const paired=analyses.parameterOnlyDefinition(fixtures.paired);
  assert.equal(paired.status,'unsupported');
  assert.deepEqual(paired.settings,changeFormat(paired,'y_single').settings);
});
const factorial=definition('TWO_WAY_ANOVA','two_way_anova',{
  experimentalDesign:'ORDINARY_ANOVA',factorNames:{rowFactor:'Condition',colFactor:'Treatment',matchedFactor:'Subject'},
  repeatedMeasures:{method:'OPTIONAL',assumeSphericity:false,removeNonPositiveRandomEffects:true,useInitialValuesFromGLM:true},
  options:{includeInteractionTerm:true},report:{means:false,goodnessOfFit:false,narrativeResults:false},
  residuals:{diagnostics:{normalityTests:false,heteroscedasticityTests:false},graphs:{residualsPlot:false,homoscedasticityPlot:false,qqPlot:false}},
  postTests:{type:'PAIRWISE_TESTS',pairwiseTests:{meansDesignType:'COMPARE_CELLS_BY_COLUMNS_WITHIN_ROWS_SINGLE_FAMILY',
    pairwiseDesign:{type:'ALL_VS_ALL',selectedPairIDList:[]},multipleComparisons:{type:'STATISTICAL',statistical:{test:'BONFERRONI_SIDAK',report:{adjustedPValues:true},options:{significanceLevel:0.05}}},
    graph:{confidenceIntervals:false},options:{swapDirection:false}}},output:{significantDigitCount:4,pValueStyle:{type:'P_VALUE_STYLE_GP',decimalDigitCount:6}}
},{format:'grouped',dataFormat:'y_sd_n'});
const raw=[['A','','B',''],['D1','D2','D1','D2'],[1,2,4,5],[3,4,6,8],[2,6,9,'']];
const typedSchema={format,layout:'grouped',orientation:'rows',datasets:4,conditionsPerGroup:2};
const rawInput=box.collectGroupedObservations(raw,{groupsCount:2,conditionsCount:2,headerRows:2,parseValue:v=>v===''?null:Number(v)});
const cells=rawInput.observedCellData.flat().map(box.sampleMoments);
const typed=[...raw.slice(0,2),cells.map(c=>c.mean),cells.map(c=>Math.sqrt(c.M2/(c.n-1))),cells.map(c=>c.n)];
test('same factorial recipe is admitted on raw observations and entered sufficient statistics',()=>{
  const rawDef=changeFormat(factorial,'y_replicates');
  assert.equal(rawDef.status,'supported');assert.equal(factorial.status,'supported');assert.deepEqual(rawDef.settings,factorial.settings);
  const rawBound=analyses.forTable([rawDef],source.sheetId,source.datasetIds);
  const typedBound=analyses.forIndependentSummary([factorial],source,typedSchema);
  const snapshot=summary.analysisSnapshot(typedSchema,typed,null);
  const geometry={groupedConditions:2};
  assert.ok(analyses.eligibleBoxPreference(rawBound,raw,null,null,geometry));
  assert.ok(analyses.eligibleBoxPreference(typedBound,typed,null,snapshot));
  assert.equal(analyses.eligibleBoxPreference(rawBound,raw,null,null,{groupedConditions:3}),null);
  const malformed=structuredClone(raw);malformed[3][0]='bad';
  assert.equal(analyses.eligibleBoxPreference(rawBound,malformed,null,null,geometry),null);
  const reordered=analyses.forTable([rawDef],source.sheetId,['b','a']);
  assert.equal(analyses.eligibleBoxPreference(reordered,raw,null,null,geometry),null);
  assert.equal(analyses.eligibleBoxPreference(typedBound,typed,null,summary.analysisSnapshot(typedSchema,typed,{cells:[{row:4,col:0}]})),null);
  assert.equal(rawInput.rowsWithData,2);assert.equal(rawInput.observedRowsWithData,3);assert.equal(rawInput.partialRowsSkipped,1);
  const a=box.fitIndependentFactorial({...rawInput,groupLabels:['A','B'],conditionLabels:['D1','D2']});
  const b=box.fitIndependentFactorial(summary.groupedMeanInput(snapshot));
  assert.ok(a.ok&&b.ok);assert.equal(a.dfError,b.dfError);assert.ok(Math.abs(a.mse-b.mse)<1e-12);
  for(const key of ['ssa','ssb','ssab','sse']) assert.ok(Math.abs(a[key]-b[key])<1e-10,key);
});
const linear=definition('SIMPLE_LINEAR_REGRESSION','simple_linear_regression',{
  data:{handleReplicatesAs:'INDIVIDUAL'},model:{constrainLineToFixedPoint:false,fixedPoint:{x:0,y:0}},
  calc:{interpolation:false,modelComparisonTest:false,departureFromLinearityTest:false,xCI:{enabled:true,y:0},yCI:{enabled:true,x:0}},
  graph:{residualPlot:false,regressionLineRange:{minX:{isAuto:true},maxX:{isAuto:true}},regressionLineBands:{type:'CONFIDENCE',level:95}}
},{format:'xy',dataFormat:'y_sd_n',xDataSet:'x'});
const xySource={...source,xDatasetId:'x'};
const xySchema={format,layout:'xy',datasets:2};
const xyRaw=[['X','A','','B',''],[0,1,3,2,4],[1,2,6,6,8],[2,5,7,9,13]];
const xyTyped=[['X','A','','','B','',''],...xyRaw.slice(1).map(row=>[row[0],...[[row[1],row[2]],[row[3],row[4]]].flatMap(a=>{const c=box.sampleMoments(a);return [c.mean,Math.sqrt(c.M2/(c.n-1)),c.n]})])];
const columns=[{role:'x',datasetUid:'x',subcolumnIndex:0},...['a','b'].flatMap(datasetUid=>[0,1].map(subcolumnIndex=>({role:'y',datasetUid,subcolumnIndex})))];
const binding={dataSheetId:'sheet',tableType:'xy',dataFormat:'y_replicates',xDatasetId:'x',viewDatasetIds:['a','b'],sourceCellMap:{sourceColumns:columns,
  dataRows:xyRaw.slice(1).map((_,row)=>({sourceRow:row})),sourceCells:[[],...xyRaw.slice(1).map((_,row)=>columns.map(col=>({...col,row})))]}};
test('Line and Scatter map identical raw/summary linear controls, preserve IDs and reject unsupported estimators',()=>{
  const rawDef=changeFormat(linear,'y_replicates');assert.deepEqual(rawDef.settings,linear.settings);
  const bound=analyses.forIndependentSummary([linear],xySource,xySchema);
  const snapshot=summary.analysisSnapshot(xySchema,xyTyped,null);
  for(const component of ['line','scatter']){
    const rawPlan=analyses.planXYOwnerImport({prismAnalyses:[rawDef],prismSourceBinding:binding},component,xyRaw);
    const typedPlan=analyses.planXYOwnerImport({prismAnalyses:bound.analyses,analysisSource:xySource},component,xyTyped,snapshot);
    assert.equal(rawPlan.batch?.status,'supported',component);assert.equal(typedPlan.batch?.status,'supported',component);
    // Raw replicated owners carry an explicit observation unit. Entered
    // summary owners already encode their individual moments in the schema.
    assert.deepEqual(rawPlan.batch.regression,{...typedPlan.batch.regression,observationUnit:'individual'});
    const rawAverage=JSON.parse(JSON.stringify(rawDef));
    rawAverage.nativeDescriptor.parameters.content.data.handleReplicatesAs='AVERAGE';
    const meanPlan=analyses.planXYOwnerImport({prismAnalyses:[rawAverage],prismSourceBinding:binding},component,xyRaw);
    assert.equal(meanPlan.batch.status,'supported',component);
    assert.deepEqual(meanPlan.batch.regression,{
      ...typedPlan.batch.regression,observationCount:6,observationUnit:'mean'
    });
    assert.deepEqual(typedPlan.batch.regression.sourceDatasetIds,['a','b']);assert.equal(typedPlan.batch.regression.observationCount,12);
    assert.equal(typedPlan.batch.regression.controls.showCI,true);
    const average=structuredClone(linear);average.nativeDescriptor.parameters.content.data.handleReplicatesAs='AVERAGE';
    const rejected=analyses.planXYOwnerImport({prismAnalyses:analyses.forIndependentSummary([average],xySource,xySchema).analyses,analysisSource:xySource},component,xyTyped,snapshot);
    assert.equal(rejected.batch.status,'unsupported');assert.equal(rejected.bridges.length,1);
  }
  const subset={...xySchema,datasets:1},subsetMatrix=xyTyped.map(row=>row.slice(0,4)),subsetSource={...xySource,datasetIds:['a']};
  const retained=analyses.planXYOwnerImport({analysisSource:subsetSource,prismAnalyses:analyses.forIndependentSummary([linear],subsetSource,subset).analyses},'scatter',subsetMatrix,summary.analysisSnapshot(subset,subsetMatrix,null));
  assert.equal(retained.bridges.length,1);assert.notEqual(retained.batch?.status,'supported');
});

test('native OLS band confidence is an ordinary independent control, not coefficient confidence',()=>{
  const snapshot=summary.analysisSnapshot(xySchema,xyTyped,null);
  for(const component of ['line','scatter']){
    for(const level of [90,95]){
      const rawDef=changeFormat(linear,'y_replicates');
      const typedDef=structuredClone(linear);
      for(const def of [rawDef,typedDef]) def.nativeDescriptor.parameters.content.graph.regressionLineBands.level=level;
      const rawPlan=analyses.planXYOwnerImport({prismAnalyses:[rawDef],prismSourceBinding:binding},component,xyRaw);
      const typedPlan=analyses.planXYOwnerImport({prismAnalyses:analyses.forIndependentSummary([typedDef],xySource,xySchema).analyses,analysisSource:xySource},component,xyTyped,snapshot);
      for(const plan of [rawPlan,typedPlan]){
        assert.equal(plan.batch.status,'supported');
        assert.equal(plan.batch.regression.confidenceLevel,95);
        assert.equal(plan.batch.regression.controls.curveConfidenceLevel,level);
        assert.equal(plan.batch.regression.controls.showCI,true);
      }
    }
    for(const [type,level] of [['CONFIDENCE',99],['CONFIDENCE','90'],['PREDICTION',90],['NONE',90]]){
      const def=changeFormat(linear,'y_replicates');
      def.nativeDescriptor.parameters.content.graph.regressionLineBands={type,level};
      const plan=analyses.planXYOwnerImport({prismAnalyses:[def],prismSourceBinding:binding},component,xyRaw);
      assert.equal(plan.batch.status,'unsupported');
    }
  }
});

test('native individual-observation XY summary admission requires complete valid moments',()=>{
  const bound=analyses.forIndependentSummary([linear],xySource,xySchema);
  for(const component of ['line','scatter']){
    const plan=matrix=>analyses.planXYOwnerImport({prismAnalyses:bound.analyses,analysisSource:xySource},
      component,matrix,summary.analysisSnapshot(xySchema,matrix,null));
    for(const [column,value] of [[0,'bad'],[1,'bad'],[2,''],[2,-1],[3,''],[3,0],[3,1.5]]){
      const invalid=structuredClone(xyTyped);
      invalid[2][column]=value;
      const result=plan(invalid);
      assert.equal(result.batch.status,'unsupported',component+' invalid role '+column+': '+value);
      assert.equal(result.bridges.length,1);
    }
    const singleton=structuredClone(xyTyped);
    singleton[2][2]='';
    singleton[2][3]=1;
    const admitted=plan(singleton);
    assert.equal(admitted.batch.status,'supported');
    assert.equal(admitted.batch.regression.observationCount,11);
  }
});

test('summary format transition clears imported XY execution context, not graph presentation',()=>{
  const bridge=analyses.createNativeAnalysisBridge(linear);
  for(const type of ['line','scatter']){
    const defaults={type,config:type==='scatter'?{stats:{lastRunVersion:0},regression:{mode:'linear',method:'ols'}}:{}};
    const payload={type,data:xyTyped,config:{inputData:xySchema,prismAnalysisSource:xySource,prismAnalysisBridges:[bridge],
      nativeCurveOverlays:[],showLine:true,showTrendLine:true,showConfidenceIntervals:true,showPlotStats:true,
      stats:{lastRunVersion:2},regression:{mode:'linear',autoComputeImportedStats:true,seriesSummaries:[{name:'A'}]},colorScheme:'normal'}};
    const changed=summary.createFormatEditPayload(payload,{...format,center:'median'},'relabel',defaults);
    assert.equal(changed.config.prismAnalysisSource,null);assert.deepEqual(changed.config.prismAnalysisBridges,[]);
    assert.equal(changed.config.showPlotStats,false);assert.equal(changed.config.colorScheme,'normal');
    if(type==='line')assert.equal(changed.config.regression.autoComputeImportedStats,false);
    else assert.equal(changed.config.showLine,false);
    assert.equal(payload.config.prismAnalysisBridges.length,1);
  }
});

test('recognized historical repeated-measures profile is explicitly modernized and never reads cached results',()=>{
  const legacy=structuredClone(factorial.nativeDescriptor);
  legacy.sourceTable.dataFormat='y_replicates';
  const c=legacy.parameters.content;
  c.experimentalDesign='REPEATED_MEASURES_BY_ROWS';
  c.postTests.pairwiseTests.meansDesignType='COMPARE_CELLS_DIFFER_BY_ONE_FACTOR_SEPARATE_FAMILIES';
  c.postTests.pairwiseTests.multipleComparisons.statistical.test='NO_TEST';
  const mapped=analyses.parameterOnlyDefinition({nativeDescriptor:legacy,resultValues:{sentinel:123456}});
  expect(mapped.status).toBe('supported');
  expect(mapped.settings.groupedStats).toEqual({analysis:'mixedEffectsREMLPostHoc',comparisonScope:'simpleEffects',multiplicityFamily:'within-scope'});
  expect(mapped.settings.statsCorrection).toBe('holm');
  expect(mapped.compatibilityWarning).toMatch(/Kenward-Roger.*Holm.*may differ/);
  expect(analyses.parameterOnlyDefinition(mapped).compatibilityWarning).toBe(mapped.compatibilityWarning);
  expect(JSON.stringify(mapped)).not.toContain('123456');
  for(const mutate of [
    d=>{d.parameters.content.experimentalDesign='REPEATED_MEASURES_BY_COLUMNS';},
    d=>{d.parameters.content.repeatedMeasures.method='GLM';},
    d=>{d.parameters.content.postTests.pairwiseTests.multipleComparisons.statistical.test='UNRECOGNIZED';},
    d=>{d.sourceTable.dataFormat='y_sd_n';}
  ]){
    const changed=structuredClone(legacy);mutate(changed);
    expect(analyses.parameterOnlyDefinition({nativeDescriptor:changed}).status).toBe('unsupported');
  }
});
