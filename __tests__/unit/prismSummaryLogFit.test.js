'use strict';
const {readNativeSummaryLogFit:read}=require('../../js/shared/prismAnalyses.js');
const ids=['a','b'];
const fixture=(inhibitor=false)=>({
  $id:'analyses/nonlinear_regression/parameters.schema.json',
  content:{
    data:{handleReplicatesAs:'INDIVIDUAL',range:{minX:{enabled:false},maxX:{enabled:false}}},
    model:{
      equation:{name:inhibitor?'log(inhibitor) vs. response -- Variable slope (four parameters)':'log(agonist) vs. response -- Variable slope (four parameters)',
        definition:inhibitor?'Y=Bottom + (Top-Bottom)/(1+10^((LogIC50-X)*HillSlope))':'Y=Bottom + (Top-Bottom)/(1+10^((LogEC50-X)*HillSlope))',
        parameters:['Bottom','Top',inhibitor?'LogIC50':'LogEC50','HillSlope']},
      constraints:{Bottom:{type:'CONST',value:0},Top:{type:'CONST',value:100}},
      initialValues:Object.fromEntries(['Bottom','Top',inhibitor?'LogIC50':'LogEC50','HillSlope'].map(k=>[k,[]]))
    },
    interpolation:{enabled:false},
    method:{fittingMethod:'LS',weighting:{type:'NO_WEIGHTING'},outliers:{method:'DO_NOT_HANDLE'},
      convergence:{criteriaType:'MEDIUM',switchToStrictCriteria:true,maxIterations:1000}},
    modelComparison:{type:'NO_COMPARISON'},
    confidence:{calcCI:true,calcSE:true,ciMethod:'WALD',confidenceLevel:95,calcCIForAmbiguous:false,ambiguityTestMethod:'UNKNOWN'},
    diagnostics:{r2:true,syx:true,lfv:true},summaryTable:{enabled:false},flagging:{},
    graph:{curve:{minX:{isAuto:true},maxX:{isAuto:true},pointCount:1000},curveBands:{type:'NONE'},plots:[]}
  }
});
test.each([false,true])('native log-dose equation maps to ordinary 4PL fixed values (%s)',inhibitor=>{
  const p=fixture(inhibitor),before=JSON.stringify(p);
  const c=read(p,ids);
  expect(c).toMatchObject({regressionMode:'doseResponse4pl',fitMethod:'ols',doseResponseXScale:'log10',
    parameterConfidenceMethod:'wald',confidenceLevel:95,summaryObservationUnit:'individual',showLine:true});
  expect(JSON.parse(c.parameterConstraintsJson)).toEqual({Bottom:{fixed:true,value:0},Top:{fixed:true,value:100}});
  expect(JSON.stringify(p)).toBe(before);
  p.content.data.handleReplicatesAs='AVERAGE';
  expect(read(p,ids).summaryObservationUnit).toBe('mean');
});
test.each([
  c=>{c.model.equation.definition='Y=0';},
  c=>{c.model.constraints.Bottom.type='SHARED';},
  c=>{c.model.constraints.Bottom.value=200;},
  c=>{c.model.initialValues.HillSlope=[{isAuto:false,value:1,dataSet:{col:{uid:'a',idx:0}}}];},
  c=>{c.method.weighting.type='RELATIVE';},
  c=>{c.method.outliers.method='ROUT';},
  c=>{c.data.range.minX.enabled=true;},
  c=>{c.modelComparison.type='COMPARE';},
  c=>{c.confidence.ciMethod='PROFILE_LIKELIHOOD';},
  c=>{c.graph.curveBands.type='CONFIDENCE';},
  c=>{c.interpolation.enabled=true;},
  c=>{c.diagnostics.normalityTestSW=true;},
  c=>{c.flagging.r2={enabled:true};},
  c=>{c.unknown={enabled:true};}
])('rejects unsupported native settings rather than substituting an unconstrained fit',mutate=>{
  const p=fixture();mutate(p.content);expect(read(p,ids)).toBeNull();
});
