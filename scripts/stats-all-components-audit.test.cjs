'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

global.window = global;
global.Shared = {};
global.Components = {};
global.jStat = require('../libs/jstat.min.js');
require('../test-support/componentTestBootstrap.js').loadSharedProductionModules();
global.document = {
  getElementById: () => null, querySelector: () => null,
  querySelectorAll: () => [], addEventListener: () => {}
};
for (const name of ['box','scatter','line','roc','survival','venn','hist','heatmap','surface','pie','pca']) require(`../js/components/${name}.js`);

const normalize = (type, summary, tabId='owner-a') => Shared.statsFigureSummary.normalizeModel({figureSummary:summary}, tabId, type).sections.flatMap(s => s.rows || []);
const describe = rows => rows.map(r => `${r.label}: ${r.value}`).join('\n');
const syntheticModel = (type, count, options={}) => ({kind:'inferential', sections: [
  {key:'analysis',rows:[{label:'Analysis', value:`${type} multiple tests`} ,{label:'Inference',value:'Two-sided, alpha = 0.05'}]},
  {key:'results',rows:Array.from({length:count},(_,i)=>({label:`Set ${i+1}`,value:`estimate = ${0.4 + i/100}; p = 0.0${i+1}`,figureRole:options.role || 'effect'}))},
  ...(options.comparisons ? [{key:'comparisons',rows:Array.from({length:options.comparisons},(_,i)=>({label:`Compare ${i+1}`,value:`p = ${0.02+i/100}`,figureRole:'comparison'}))}] : [])
]});
const summaryOf = (type,count,options={}) => {
  if(type==='line') return Components.line.__testHooks.buildFigureSummary(Array.from({length:count},(_,i)=>({name:`Series ${i+1}`,pointCount:40,stats:{r:0.5+i/100,p:0.03,regression:{metrics:{r2:0.4+i/100,rmse:0.3, sampleSize:40}}}})),{methodLabel:'Pearson',regressionMode:'linear'});
  if(type==='roc') return Components.roc.__testHooks.buildFigureSummary(Array.from({length:count},(_,i)=>({name:`Curve ${i+1}`,positiveCount:30,negativeCount:30,positiveClass:'yes',negativeClass:'no',auc:0.6+i/100,aucCiLow:0.51,aucCiHigh:0.78,mannWhitneyU:450,pVal:0.03,thr:0.4,recall:0.71,specificity:0.83})),options.graphType||'roc',null,{});
  if(type==='survival') return Components.survival.__testHooks.buildFigureSummary({series:Array.from({length:count},(_,i)=>({name:`Group ${i+1}`,total:40,events:20,censored:20,km:{median:3.5+i/10}})),logRank:{available:count>1,chi2:7.8,df:count-1,p:0.02},pairwiseComparisons:{available:count>1,correction:{label:'Holm'},rows:Array.from({length:Math.max(0,count-1)},(_,i)=>({groupA:'Reference',groupB:`Group ${i+2}`,chi2:2+i/10,p:0.01+i/100,adjustedP:0.05+i/100}))}});
  if(type==='venn') return Components.venn.__testHooks.buildFigureSummary({valid:true,total:1000,alpha:0.05,validation:{setCount:3},results:Array.from({length:count},(_,i)=>({name:`Overlap ${i+1}`,observed:20+i,successes:100,draws:100,rawPValue:0.03+i/100,rawLogPValue:Math.log(0.03+i/100),adjustedPValue:0.05+i/100,adjustedLogPValue:Math.log(0.05+i/100),significant:i===0}))});
  if(type==='box'){
    const rows=Array.from({length:count},(_,i)=>({comparison:`Test ${i+1} vs Control`,t:2.5,df:30,p:0.0021, padjust:0.01+i/100}));
    const model={ok:true,correctionCount:count,tables:[
      {caption:'Overall test summary',section:'summary',columns:[{key:'metric'},{key:'value'}],rows:[{metric:'Test',value:'ANOVA'},{metric:'F',value:5.23},{metric:'df',value:'3, 30'},{metric:'p-value',value:0.00210000123}]},
      {caption:'Pairwise comparisons',section:'comparisons',columns:[{key:'comparison'},{key:'p'},{key:'padjust'}],rows}
    ]};
    return Components.box.__testHooks.buildFigureSummary(model,{analysisSpec:{mode:'single',analysisLabel:'ANOVA + Holm',ciLevel:0.95,correction:'holm'}});
  }
  if(type==='scatter'){
    const pairwiseRows=Array.from({length:count},(_,i)=>({pair:`Dataset ${i+1} vs Control`,slopesP:0.01+i/100,slopesAdjP:0.02+i/100,decisionCode:'different-slopes'}));
    return Components.scatter.__testHooks.buildScatterFigureSummary({}, {associationMethod:'pearson',grouped:true,groupedSeriesStats:Array.from({length:count+1},()=>({})),
      groupedLinearComparison:{overall:{slopesTest:{fStatistic:5.236,df1:2,df2:40,pValue:0.00210000123}},pairwiseRows}},
      {regressionModeValue:'linear',fitMethodValue:'ols',fitSpec:{confidenceLevel:95}},{groupedReports:[]});
  }
  if(type==='heatmap'){
    const pairResults=Array.from({length:count},(_,i)=>({left:`Column ${i+1}`,right:'Control',raw:0.45+i/100,n:35,rawPValue:0.01+i/100,adjustedPValue:0.02+i/100}));
    return Components.heatmap.__testHooks.buildFigureSummary({type:'correlation',method:'pearson',itemCount:count+1,pairCount:count,showSignificance:true,significanceCorrection:'bh',inferenceLevel:0.05,pairResults,decimals:3});
  }
  if(type==='pie'){
    const pairs=Array.from({length:count},(_,i)=>({left:`Condition ${i+1}`,right:'Control',method:'chi-square',statistic:5.3+i/10,df:1,pValueRaw:0.00210000123,pAdjustedRaw:0.01+i/100,testLabel:'Chi-square'}));
    return Components.pie.__testHooks.buildFigureSummary({summary:{testLabel:'Chi-square',method:'asymptotic',statistic:6.4,df:3,pValueRaw:0.008,total:120},pairs,pairInferenceSpec:{method:'holm',criterion:'fwer'}},{scope:'all'}, {alpha:0.05});
  }
  if(type==='pca') return Components.pca.__testHooks.buildFigureSummary({sampleCount:40,featureCount:10,eigenSummary:[{variancePercent:45.6,eigenvalue:1.45},{variancePercent:28.8,eigenvalue:1.24}],selectionSummary:{retainedCount:count,ruleLabel:'Kaiser'},standardizeVariables:true},'pca');
  if(type==='hist') return Components.hist.__testHooks.buildFigureSummary(Array.from({length:count},(_,i)=>({label:`Series ${i+1}`,summary:{n:40}})),{diagnosticsMode:'off'});
  if(type==='surface') return Components.surface.__testHooks.buildFigureSummary({gridColumns:8,gridRows:6,gridExpected:35,gridComplete:true,gridCells:35,vertexCount:48,faceCount:70,zMin:-1.2,zMax:7.3});
  return syntheticModel(type,count,options);
};

for(const type of ['box','scatter','line','roc','survival','venn','hist','heatmap','surface','pie','pca']){
  for(const count of [1,2,3,4,10,30]){
    test(`${type}: ${count} datasets/comparisons yields a compact owner-local summary`, () => {
      const report=summaryOf(type,count,{comparisons:count});
      assert.ok(report,`${type} builder must return summary`);
      const before=JSON.stringify(report);
      const rows=normalize(type,report);
      assert.ok(rows.length>0, `${type}: has content`);
      assert.ok(rows.length<=5, `${type} with ${count} generated ${rows.length} rows:\n${describe(rows)}`);
      assert.equal(JSON.stringify(report), before, 'report unchanged');
      assert.equal(describe(normalize(type,report,'owner-b')),describe(rows),'independent owner same projection');
    });
  }
}

// Source-to-figure evidence coverage, rather than just row count, is the
// contract that protects against publishing selected significant findings.
for(const type of ['box','scatter','heatmap','pie','venn']){
  for(const count of [1,2,3,4,7,20]){
    test(`${type}: ${count} source comparisons are all disclosed as a family`, () => {
      const report=summaryOf(type,count);
      const text=describe(normalize(type,report));
      const individuallyShown=Array.from({length:count}, (_,index) => {
        const name = type==='box' ? `Test ${index + 1} vs Control`
          : type==='scatter' ? `Dataset ${index+1} vs Control`
          : type==='heatmap' ? `Column ${index+1} vs Control`
          : type==='pie' ? `Condition ${index+1} vs Control`
          : `Overlap ${index+1}`;
        return text.includes(name);
      });
      const shown=individuallyShown.filter(Boolean).length;
      assert.ok(shown===0 || shown===count,`${type} ${count}: only ${shown} individual comparisons shown:\n${text}`);
      if(shown===0) assert.match(text,new RegExp(`\\b${count}\\b`),`${type}: complete family count must appear`);
      assert.ok(!/\b(?:undefined|NaN)\b/.test(text), `${type}: invalid text projection`);
    });
  }
}

test('Line: a single association is reported and large multi-series families never pick individual p-values', () => {
  assert.match(describe(normalize('line',summaryOf('line',1))), /r = 0\.5; p = 0\.03/);
  const many=describe(normalize('line',summaryOf('line',20)));
  assert.match(many,/20 series analyzed separately/);
  assert.doesNotMatch(many,/Series 1: n =|Series 2: n =/);
});

test('ROC: the explicit paired-curve comparison takes precedence over cutoff series', () => {
  for(const count of [2,3,10]){
    const stats=Array.from({length:count},(_,i)=>({name:`Curve ${i+1}`,positiveCount:30,negativeCount:30,positiveClass:'yes',negativeClass:'no',auc:0.72+i/100,aucCiLow:0.61,aucCiHigh:0.81,pVal:0.00210000123,thr:0.5}));
    const report=Components.roc.__testHooks.buildFigureSummary(stats,'roc',{
      diff:0.04,p:0.017,ci:[0.002,0.08],z:2.35,pairedCount:60
    },{compareSelection:'0,1'});
    const rows=normalize('roc',report);
    const text=describe(rows);
    assert.match(text,/Curve 1 − Curve 2/);
    assert.match(text,/p = 0\.017/);
    assert.ok(rows.length<=5);
    if(count>2){assert.match(text,new RegExp(`${count} curves evaluated`));}
    assert.equal(rows.filter(row => row.label === 'Comparison').length,1);
  }
});

test('Survival: single pairwise comparison shows its result; larger families show their full size', () => {
  const single=describe(normalize('survival',summaryOf('survival',2)));
  assert.match(single,/Group 2 vs Reference/);
  assert.match(single,/adjusted p = 0\.05/);
  const many=describe(normalize('survival',summaryOf('survival',12)));
  assert.match(many,/11 comparisons evaluated/);
  assert.match(many,/12 survival groups evaluated/);
  assert.doesNotMatch(many,/Group 2 vs Reference:/);
  assert.match(many,/Log-rank/);
});

test('Pie: overall association is retained when a pairwise family is summarized', () => {
  const rows=normalize('pie',summaryOf('pie',12));
  const text=describe(rows);
  assert.match(text,/Overall association/);
  assert.match(text,/12 comparisons evaluated/);
  assert.match(text,/Holm/);
  assert.doesNotMatch(text,/Condition 1 vs Control/);
});

test('PCA and Surface: descriptive results stay readable without creating inferential claims', () => {
  for(const type of ['pca','surface']){
    const report=summaryOf(type,8);
    const result=Shared.statsFigureSummary.normalizeModel({figureSummary:report},'owner-pca-surface',type);
    assert.equal(result.kind,'analysis');
    assert.ok(result.sections[0].rows.length<=5);
    assert.doesNotMatch(describe(result.sections[0].rows),/comparisons evaluated/);
  }
});

test('Invalid and empty models are never promoted into synthetic statistical findings', () => {
  assert.equal(Shared.statsFigureSummary.normalizeModel({figureSummary:{sections:[]}},'owner-empty','line'),null);
  assert.equal(Shared.statsFigureSummary.normalizeModel({figureSummary:{sections:[{key:'results',rows:[]}]}},'owner-empty','roc'),null);
  assert.equal(Components.line.__testHooks.buildFigureSummary([]),null);
  assert.equal(Components.roc.__testHooks.buildFigureSummary([],'roc'),null);
  assert.equal(Components.survival.__testHooks.buildFigureSummary({series:[]}),null);
  assert.equal(Components.venn.__testHooks.buildFigureSummary({valid:false,results:[]}),null);
});

test('Box grouped analyses with independent comparison tables do not lose a table or conflate its correction family', () => {
  const makeTable = (caption, count) => ({ caption, section:'comparisons', columns:[{key:'comparison'},{key:'p'},{key:'padjust'}],
    rows:Array.from({length:count},(_,index)=>({comparison:`${caption} contrast ${index+1}`,t:3.1,p:0.01,padjust:0.04})) });
  const model={ok:true,correctionCount:7,tables:[
    {caption:'Overall test summary',section:'summary',columns:[{key:'metric'},{key:'value'}],rows:[
      {metric:'Test',value:'Two-way analysis'}, {metric:'F',value:6.4}, {metric:'p-value',value:0.00210000123}
    ]}, makeTable('Group factor',3),makeTable('Condition factor',4)
  ]};
  const input=JSON.stringify(model);
  const summary=Components.box.__testHooks.buildFigureSummary(model,{analysisSpec:{mode:'grouped',analysisLabel:'Two-way ANOVA', groupsCount:3, conditionsCount:4,rowsWithData:30,correction:'holm'}});
  const sourceRows=summary.sections.flatMap(section=>section.rows||[]);
  assert.equal(sourceRows.filter(row=>row.figureRole==='comparison').length,0);
  assert.equal(sourceRows.filter(row=>row.figureRole==='comparison-family').length,1);
  const text=describe(normalize('box',summary));
  assert.match(text,/7 comparisons across 2 distinct comparison tables/);
  assert.match(text,/Two-way ANOVA/);
  assert.ok(normalize('box',summary).length<=5);
  assert.equal(JSON.stringify(model),input);
});

test('Survival main hazard-ratio estimate and pairwise family are not displaced by individual group descriptions', () => {
  const source={
    series:Array.from({length:5},(_,i)=>({name:`Group ${i+1}`,total:40,events:20,censored:20,km:{median:3.5}})),
    logRank:{available:true,chi2:8.24,df:4,p:0.01},
    pairwiseComparisons:{available:true,correction:{label:'Holm'},rows:Array.from({length:4},(_,i)=>({groupA:'Reference',groupB:`Group ${i+2}`,chi2:4.2,p:0.03,adjustedP:0.06}))},
    hazardRatios:{available:true,inferenceAvailable:true,rows:[{groupA:'Reference',groupB:'Group 2',hazardRatio:1.5,ciLow:1.1,ciHigh:2.0,z:2.3,p:0.03}]}
  };
  const report=Components.survival.__testHooks.buildFigureSummary(source);
  const text=describe(normalize('survival',report));
  assert.match(text,/Log-rank/);
  assert.match(text,/HR: Group 2 vs Reference/);
  assert.match(text,/4 comparisons evaluated/);
  assert.match(text,/Holm/);
  assert.ok(normalize('survival',report).length<=5);
});

test('Surface: dense grid, excluded source records and resource exhaustion fit without duplicating geometry', () => {
  const model=Components.surface.__testHooks.buildFigureSummary({
    gridColumns:12,gridRows:9,gridExpected:96,gridComplete:false,gridCells:83,
    vertexCount:108,faceCount:166,zMin:-3.1,zMax:7.4,skipped:14,
    resourceLimited:true,pointLimitReached:true,unscannedRows:700,rawRowCount:1000
  });
  const rows=normalize('surface',model);
  const display=describe(rows);
  assert.ok(rows.length<=5,`Surface has ${rows.length} rows:\n${display}`);
  assert.match(display,/Geometry/);
  assert.equal((display.match(/Geometry:/g)||[]).length,1,'Geometry must not appear twice');
  assert.match(display,/Rendered mesh/);
  assert.match(display,/Z range/);
  assert.match(display,/Excluded rows/);
  assert.match(display,/Resource limit/);
});

test('Box factorial: distinct omnibus effects cannot be selectively omitted when post-hoc comparisons are present', () => {
  const model={ok:true,correctionCount:8,tables:[
    {caption:'Two-way ANOVA',section:'anova',rows:[
      {source:'Group',f:8.01,df:2,p:0.0006},
      {source:'Condition',f:6.03,df:1,p:0.011},
      {source:'Group × Condition',f:1.7,df:2,p:0.19},
      {source:'Error',df:48}
    ]},
    {caption:'Post-hoc comparisons',section:'comparisons',columns:[{key:'comparison'},{key:'p'},{key:'padjust'}],rows:Array.from({length:8},(_,i)=>({comparison:`Group ${i+1} vs control`,t:2.2,p:0.02,padjust:0.06}))}
  ]};
  const summary=Components.box.__testHooks.buildFigureSummary(model,{analysisSpec:{mode:'grouped',analysisLabel:'Two-way ANOVA',groupsCount:3,conditionsCount:2,rowsWithData:60,correction:'holm'}});
  const sourceEffects=summary.sections.flatMap(section=>section.rows||[]).filter(row=>row.figureRole==='effect');
  assert.equal(sourceEffects.length,3);
  const rows=normalize('box',summary);
  const rendered=describe(rows);
  const individuallyShown=sourceEffects.filter(effect=>rendered.includes(effect.label)).length;
  assert.ok(individuallyShown===0 || individuallyShown===sourceEffects.length,
    `Partial omnibus family ${individuallyShown}/${sourceEffects.length}:\n${rendered}`);
  if(!individuallyShown) assert.match(rendered,/3 (?:omnibus|effect|primary) (?:tests|results)/i);
  assert.match(rendered,/8 comparisons evaluated/);
  assert.ok(rows.length<=5);
});

test('Survival: log-rank, Wilcoxon, trend, and Cox overall tests are not arbitrarily selected', () => {
  const source={
    series:Array.from({length:4},(_,i)=>({name:`Cohort ${i+1}`,total:45,events:23,censored:22,km:{median:6.5}})),
    logRank:{available:true,chi2:8.1,df:3,p:0.04},
    logRankWilcoxon:{available:true,chi2:10.8,df:3,p:0.013},
    logRankTrend:{available:true,chi2:7.3,df:1,p:0.0068},
    coxModel:{available:true,coefficients:[{label:'Cohort 2',beta:0.3,hazardRatio:1.35,z:2.4,p:0.016}],diagnostics:{likelihoodRatio:{statistic:9.7,df:3,p:0.021}}},
    pairwiseComparisons:{available:true,correction:{label:'Holm'},rows:Array.from({length:3},(_,i)=>({groupA:'Cohort 1',groupB:`Cohort ${i+2}`,chi2:4.4,p:0.031,adjustedP:0.07}))}
  };
  const report=Components.survival.__testHooks.buildFigureSummary(source);
  const sourceTests=report.sections.flatMap(section=>section.rows||[]).filter(row=>['Log-rank','Gehan–Breslow–Wilcoxon','Log-rank trend','Cox overall model'].includes(row.label));
  assert.equal(sourceTests.length,4);
  const rows=normalize('survival',report);
  const shown=describe(rows);
  assert.ok(sourceTests.every(row=>shown.includes(row.label)),`Omitted overall tests: ${shown}`);
  assert.ok(rows.length<=5);
  assert.match(shown,/3 comparisons evaluated/);
});

test('Scatter: extra regression coefficients must not be mistaken for separate datasets', () => {
  const coefficient=(term,estimate,pValue)=>({term,estimate,standardError:0.2,tStatistic:estimate/0.2,pValue,ciLow:estimate-0.4,ciHigh:estimate+0.4});
  const summary=Components.scatter.__testHooks.buildScatterFigureSummary({points:Array.from({length:35},(_,i)=>({x:i,y:i/2}))},
    {associationMethod:'pearson'},
    {regressionModeValue:'linear',fitMethodValue:'ols',fitSpec:{confidenceLevel:95}},
    {detail:{stats:{r:0.8,p:0.001,pointCount:35},regressionModel:{metrics:{sampleSize:35,r2:0.64,rmse:0.3},coefficientStats:[
      coefficient('Slope',1.2,0.0001),coefficient('Intercept',0.6,0.01),coefficient('Covariate X',0.3,0.06)
    ]}}});
  const source=summary.sections.flatMap(section=>section.rows||[]);
  assert.equal(source.filter(row=>row.figureRole==='model').length,1);
  assert.equal(source.filter(row=>row.figureRole==='effect').length,2);
  const rows=normalize('scatter',summary);
  const text=describe(rows);
  assert.match(text,/1 dataset/);
  assert.doesNotMatch(text,/datasets fitted separately/);
  assert.match(text,/Slope/);
  assert.match(text,/Intercept/);
  assert.match(text,/Covariate X/);
  assert.ok(rows.length<=5);
});

test('Reproducible 960-scenario boundary sweep: 1–60 results across all components and complete contrast disclosure', () => {
  const types=['box','scatter','line','roc','survival','venn','hist','heatmap','surface','pie','pca'];
  const comparisons=new Set(['box','scatter','venn','heatmap','pie']);
  let verified=0;
  for(const type of types){
    for(let count=1;count<=60;count++){
      const source=summaryOf(type,count);
      assert.ok(source,`${type} ${count}: no source model`);
      const before=JSON.stringify(source);
      const rows=normalize(type,source,`${type}-stress-owner-${count}`);
      const presented=describe(rows);
      assert.ok(rows.length>0 && rows.length<=5,`${type} ${count}: ${rows.length} rows:\n${presented}`);
      assert.equal(JSON.stringify(source),before,`${type} ${count}: mutated canonical source`);
      assert.ok(!/(?:^|[; =])(?:undefined|NaN)(?:$|[; =])/m.test(presented),`${type} ${count}: invalid presentation`);
      verified++;
      if(!comparisons.has(type)) continue;
      const labels=Array.from({length:count},(_,index) => type==='box' ? `Test ${index+1} vs Control`
        : type==='scatter' ? `Dataset ${index+1} vs Control`
        : type==='venn' ? `Overlap ${index+1}`
        : type==='heatmap' ? `Column ${index+1}`
        : `Condition ${index+1} vs Control`);
      const shown=labels.filter(label=>presented.includes(label)).length;
      assert.ok(shown===0 || shown===count,`${type} ${count}: selective source comparisons (${shown}/${count})`);
      if(shown===0){
        assert.match(presented,new RegExp(`\\b${count}\\b`),`${type} ${count}: missing complete family count`);
        assert.match(presented,/comparisons|pairs|overlap/i,`${type} ${count}: not identified as a comparison family`);
      }
      verified++;
    }
  }
  assert.equal(verified,960);
});

test('Scatter: diagnostic and coefficient rows cannot crowd out overall inference and pairwise coverage', () => {
  const report={kind:'inferential',sections:[
    {key:'analysis',rows:[{label:'Analysis',value:'Grouped linear model, common-slope inference'}, {label:'Inference',value:'Holm-adjusted pairwise slopes at α = 0.05'}]},
    {key:'results',rows:[
      {label:'Reference · association',figureRole:'association',value:'r = 0.8; p = 0.002'},
      {label:'Reference · regression',figureRole:'model',value:'slope = 1.2; p = 0.001'},
      {label:'Intercept',figureRole:'effect',value:'estimate = 0.3; p = 0.02'}]},
    {key:'diagnostics',rows:[{label:'Regression diagnostics',figureRole:'diagnostic',value:'Jarque–Bera = 3.9; p = 0.14'}]},
    {key:'comparisons',rows:[{label:'Equal slopes across datasets',figureRole:'test',value:'F(2, 37) = 6.2; p = 0.005'},
      {label:'Pairwise comparisons',figureRole:'comparison-family',figureFamilyCount:6,value:'6 dataset pairs evaluated with Holm adjustment; details in the complete statistical report.'}]}
  ]};
  const rows=normalize('scatter',report);
  const text=describe(rows);
  assert.ok(rows.length<=5,`Scatter produced ${rows.length} rows:\n${text}`);
  assert.match(text,/Equal slopes across datasets/);
  assert.match(text,/6 dataset pairs evaluated/);
});

test('Line: coefficient inference cannot disappear from a single-series summary', () => {
  const coefficient = (term, estimate, low, high, pValue) => ({
    term, estimate, ciLow:low, ciHigh:high, pValue, standardError:0.002, tStatistic:4.1
  });
  const stats = {r:0.1237, p:0.03, correlationCI:{low:0.1236, high:0.1238}, regression:{
    metrics:{sampleSize:35, r2:0.0153, rmse:0.2}, coefficientStats:[
      coefficient('Slope', 1.2345, 1.2343, 1.2347, 0.001),
      coefficient('Intercept', 0.2333, 0.2323, 0.2343, 0.02)
    ]
  }};
  const model = Components.line.__testHooks.buildFigureSummary([{name:'Series A',pointCount:35,stats}],
    {methodLabel:'Pearson',regressionMode:'linear'});
  const input = JSON.stringify(model);
  const rows = normalize('line',model);
  const printed = describe(rows);
  assert.ok(rows.length <= 5, printed);
  assert.match(printed, /Series A · Slope/);
  assert.match(printed, /Series A · Intercept/);
  assert.match(printed, /p = 0\.001/);
  assert.match(printed, /Estimate = 1\.2345; 95% CI \[1\.2343, 1\.2347\]/);
  assert.equal(JSON.stringify(model),input,'projection must not mutate full source summary');
  const reopened=JSON.parse(input);
  assert.equal(describe(normalize('line',reopened,'reopened-owner')),printed,
    'a JSON-reopened summary must retain the same coefficient inference and p-values');
  const other=Components.line.__testHooks.buildFigureSummary([{name:'Other owner',pointCount:20,
    stats:{r:0.71,p:0.01}}],{methodLabel:'Pearson',regressionMode:'none'});
  assert.doesNotMatch(describe(normalize('line',other,'other-owner')),/Slope|Intercept/);
  assert.equal(describe(normalize('line',model,'original-owner')),printed,
    'projecting a second Line owner must not alter the first');
});

test('Line: large coefficient families are represented completely and never preselected', () => {
  const coefficients = Array.from({length:17}, (_,i) => ({
    term:`Predictor ${i+1}`,estimate:0.1+i/100,ciLow:0.09+i/100,ciHigh:0.11+i/100,pValue:0.05+i/100
  }));
  const model=Components.line.__testHooks.buildFigureSummary([{name:'One series',pointCount:55,
    stats:{r:0.3,p:0.03,regression:{metrics:{sampleSize:55,r2:0.1,rmse:0.2},coefficientStats:coefficients}}}],
    {methodLabel:'Pearson',regressionMode:'linear'});
  const source=model.sections.find(section=>section.key==='coefficients');
  assert.equal(source.rows.length,coefficients.length,'no upstream sample of the first/strongest coefficients');
  const printed=describe(normalize('line',model));
  assert.match(printed, /17 model coefficient results reported/);
  assert.doesNotMatch(printed, /Predictor 1:/);
});

test('Scatter: generated slope and intercept confidence intervals stay paired with their estimates', () => {
  const coefficients=[
    {term:'Slope',estimate:1.2345,ciLow:1.2343,ciHigh:1.2347,pValue:0.002,standardError:0.002,tStatistic:4},
    {term:'Intercept',estimate:0.2333,ciLow:0.2323,ciHigh:0.2343,pValue:0.03,standardError:0.02,tStatistic:4}
  ];
  const model=Components.scatter.__testHooks.buildScatterFigureSummary(
    {points:Array.from({length:20},(_,i)=>({x:i,y:2*i}))},
    {associationMethod:'pearson'},
    {regressionModeValue:'linear',fitMethodValue:'ols',fitSpec:{confidenceLevel:95}},
    {detail:{stats:{r:0.1237,p:0.03,pointCount:20,correlationCI:{low:0.1236,high:0.1238}},
      regressionModel:{metrics:{sampleSize:20,r2:0.015,rmse:0.2},coefficientStats:coefficients}}}
  );
  const printed=describe(normalize('scatter',model));
  assert.match(printed, /Slope = 1\.2345; 95% CI \[1\.2343, 1\.2347\]/);
  assert.match(printed, /Intercept: Estimate = 0\.233; 95% CI \[0\.232, 0\.234\]/);
  assert.ok(normalize('scatter',model).length<=5);
});
