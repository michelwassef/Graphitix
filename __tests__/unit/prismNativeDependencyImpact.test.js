'use strict';

const source = require('../../js/shared/prismSourceModel.js');
require('../../js/shared/dataTransforms.js');
const frequency = require('../../js/shared/histFrequencyModel.js');
const analyses = require('../../js/shared/prismAnalyses.js');

const defaults = frequency.createDefaultHistFrequencySettings();
const observations = [['A'], [2], [83], ...Array.from({ length: 48 }, () => [30])];
const domain = frequency.describeAutoFrequencyDomain(observations);
const settings = changes => ({ ...defaults, ...changes });
const names = {
  'base': defaults,
  'fraction-clipped': settings({ tabulateMode: 'fraction', firstCenterAuto: false, firstCenter: 10,
    lastCenterAuto: false, lastCenter: 70 }),
  'percent-auto': settings({ tabulateMode: 'percent' }),
  'custom-width': settings({ binningMode: 'width', manualBinWidth: 20 }),
  'exact': settings({ binningMode: 'exact' })
};
const parameterContent = recipe => {
  const width = recipe.manualBinWidth ?? 10;
  const last = width === 30 ? 90 : 80;
  return { data: { handleReplicatesAs: 'AVERAGE' }, calc: {
    distributionType: recipe.createMode === 'cumulative' ? 'CUMULATIVE_FREQUENCY' : 'FREQUENCY',
    tabulate: { count: 'VALUE_COUNT', fraction: 'RELATIVE_FRACTIONS', percent: 'RELATIVE_PERCENTAGES' }[recipe.tabulateMode],
    binWidth: { type: { auto: 'AUTO_BINS', width: 'CUSTOM_BINS', exact: 'NO_BINS' }[recipe.binningMode], value: width, autoValue: 10 },
    binCenterFirst: { isAuto: recipe.firstCenterAuto, value: recipe.firstCenterAuto ? 0 : recipe.firstCenter, autoValue: 0 },
    binCenterLast: { isAuto: recipe.lastCenterAuto, value: recipe.lastCenterAuto ? last : recipe.lastCenter, autoValue: last }
  }, graph: { create: true, graphType: 'BAR', yAxisScale: 'LINEAR' } };
};

async function fixture(recipe = defaults, extras = []){
  const files = new Map();
  const document = { formatVersion: '1-2-0', sheets: { data: ['source-sheet'],
    graphs: ['source-graph', 'hist'], analyses: ['frequency'] } };
  const set = (path, value) => files.set(path, value);
  let fen = 1;
  function sheet(uid, table){
    set('data/sheets/'+uid+'/sheet.json', { uid, table });
    for(const id of [...table.dataSets, table.xDataSet, table.rowTitlesDataSet].filter(Boolean)){
      set('data/sets/'+id+'.json', { uid: id, fenID: fen++ });
    }
  }
  function graph(uid, dataset){
    if(!document.sheets.graphs.includes(uid)) document.sheets.graphs.push(uid);
    set('graphs/'+uid+'/sheet.json', { uid, inputDataSets: [dataset] });
  }
  function view(analysisId, uid, name, viewIdx, dataSheet){
    set('analyses/'+analysisId+'/result_sheets/'+uid+'.json', { uid, name, viewIdx, dataSheet });
    return { uid, title: name };
  }
  sheet('source-sheet', { uid: 'source-table', format: 'column', dataFormat: 'y_single', dataSets: ['source-y'] });
  sheet('frequency-sheet', { uid: 'frequency-table', format: 'view', dataFormat: 'y_single',
    dataSets: ['freq-y'], xDataSet: 'freq-x', xDataSetFormat: 'y_single', rowTitlesDataSet: 'freq-label' });
  sheet('descriptive-sheet', { uid: 'descriptive-table', format: 'view', dataFormat: 'text',
    dataSets: ['desc-y'], rowTitlesDataSet: 'desc-label' });
  graph('source-graph', 'source-y');
  graph('hist', 'freq-y');
  const parameters = { '@class': 'AnalysisParameters', version: '0.0.0',
    $id: 'analyses/frequency_distribution/parameters.schema.json', content: parameterContent(recipe) };
  set('analyses/frequency/parameters.json', parameters);
  set('analyses/frequency/sheet.json', { uid: 'frequency', analysisClass: 'FREQUENCY_DISTRIBUTION',
    isCalculated: true, isAllDataAnalyzed: true, inputSheets: ['source-sheet'], inputDataSets: ['source-y'],
    resultSheets: [view('frequency', 'freq-view', 'Frequency distribution', 0, 'frequency-sheet'),
      view('frequency', 'desc-view', 'Descriptive statistics', 1, 'descriptive-sheet')] });
  for(const role of extras){
    if(role === 'x' || role === 'label' || role === 'desc-label'){
      graph('extra-'+role, role === 'desc-label' ? role : 'freq-'+role);
    }else if(role === 'variable-sheet'){
      document.sheets.graphs.push('variable-consumer');
      set('graphs/variable-consumer/sheet.json', { uid: 'variable-consumer', graph: {
        '@class': 'MVGraph', dataSheet: 'frequency-sheet', xVariables: [], yVariables: [], gdoSettings: {}
      } });
    }else if(role === 'downstream-x' || role === 'downstream-sheet'){
      document.sheets.analyses.unshift('downstream');
      sheet('next-sheet', { uid: 'next-table', format: 'view', dataFormat: 'y_single',
        dataSets: ['next-y'], rowTitlesDataSet: 'next-label' });
      set('analyses/downstream/sheet.json', { uid: 'downstream', analysisClass: 'UNKNOWN',
        inputSheets: ['frequency-sheet'], inputDataSets: role === 'downstream-x' ? ['freq-x'] : [],
        resultSheets: [view('downstream','next-view','Next',0,'next-sheet')] });
      graph('next-graph','next-label');
    }
  }
  const index = await source.buildModernIndex({ document, readJson: async name => files.get(name) || null });
  return { document, index, analysis: index.analysesByUid.get('frequency'), table: index.tablesByUid.get('source-table') };
}
const plan = (f, target, request = {}) => analyses.planAnalysisOwnerTransition(f.analysis, f.table, f.index, f.document,
  { graphId: 'hist', frequencySettings: target, domain, sourceDataChanged: true, ...request });

const cases = [
  ['base','percent',settings({tabulateMode:'percent'})],
  ['base','fraction-clipped',names['fraction-clipped']],
  ['base','cumulative',settings({createMode:'cumulative'})],
  ['base','width30',settings({binningMode:'width',manualBinWidth:30})],
  ['base','exact',names.exact],
  ['fraction-clipped','percent-cumulative',settings({createMode:'cumulative',tabulateMode:'percent'})],
  ['percent-auto','count',defaults],
  ['custom-width','width30',settings({binningMode:'width',manualBinWidth:30})],
  ['custom-width','auto',defaults],
  ['exact','width20',names['custom-width']]
];

test.each(cases)('frequency transaction planner preserves exact ownership and parameters: %s to %s', async (origin, _targetName, target) => {
  const f = await fixture(names[origin]);
  expect(domain).toEqual({ min: 2, max: 83, count: 50, width: 10, firstCenter: 0, lastCenter: 80, integer: true });
  const result = plan(f,target);
  expect(result).not.toBeNull();
  expect(result.analysisId).toBe('frequency');
  expect(result.sourceTableId).toBe('source-table');
  expect(result.frequencyGraphId).toBe('hist');
  expect(result.sourceDataChanged).toBe(true);
  expect(result.frequencySettings).toEqual(target);
  expect(result.jsonChanges).toHaveLength(1);
  expect(result.jsonChanges[0].name).toBe('analyses/frequency/parameters.json');
  expect(result.jsonChanges[0].after.content).toEqual(parameterContent(target));
  expect(result.jsonChanges[0].before.content).toEqual(parameterContent(names[origin]));
  expect(f.analysis.parameters.content).toEqual(parameterContent(names[origin]));
  expect(result.retainedResultTableIds).toEqual(['frequency-table','descriptive-table']);
  expect(result.cacheMembers).toEqual(['analyses/frequency/results.json','analyses/frequency/parameters.dt',
    ...['frequency-table','descriptive-table'].flatMap(id=>['content.json','data.csv','data.dt'].map(n=>'data/tables/'+id+'/'+n))]);
  expect(plan(f,target,{sourceDataChanged:false}).sourceDataChanged).toBe(false);
});

test('result storage closure includes physical roles, without changing scientific lineage', async () => {
  const f = await fixture();
  expect(f.analysis.resultDatasetUids).toEqual(['freq-y','desc-y']);
  expect(source.resolveGraphLineage(f.index,'hist').status).toBe('analysis-derived');
  const expected = ['freq-y','desc-y','freq-x','freq-label','desc-label'];
  const impact = source.dependencyImpact(f.index,{analysisIds:['frequency']});
  expect(impact.invalidatedDatasetIds).toEqual(expected);
  expect(impact.graphIds).toEqual(['hist']);
  expect(source.dependencyImpact(f.index,{datasetIds:['source-y']}).graphIds).toEqual(['source-graph','hist']);
  expect(impact.potentiallyStaleAnalysisIds).toEqual(['frequency']);
});

test.each(['x','label','desc-label','variable-sheet'])('unqualified result storage graph blocks a frequency transition (%s)', async role => {
  const f = await fixture(defaults,[role]);
  const impact = source.dependencyImpact(f.index,{analysisIds:['frequency']});
  const extra = role === 'variable-sheet' ? 'variable-consumer' : 'extra-'+role;
  expect(impact.graphIds).toEqual(['hist',extra]);
  expect(source.resolveGraphLineage(f.index,extra).status).toBe('unresolved');
  expect(plan(f,settings({tabulateMode:'percent'}))).toBeNull();
  expect(analyses.planNativeFrequencySourceCache(f.index,'hist')).toBeNull();
});

test.each(['downstream-x','downstream-sheet'])('result storage propagates through downstream consumers (%s)', async role => {
  const f = await fixture(defaults,[role]);
  for(const change of [{analysisIds:['frequency']},{datasetIds:['source-y']}]){
    const impact = source.dependencyImpact(f.index,change);
    expect(impact.potentiallyStaleAnalysisIds).toEqual(['frequency','downstream']);
    expect(impact.invalidatedResultViewIds).toEqual(['freq-view','desc-view','next-view']);
    expect(impact.invalidatedDatasetIds).toEqual(['freq-y','desc-y','freq-x','freq-label','desc-label','next-y','next-label']);
    expect(impact.graphIds.includes('next-graph')).toBe(true);
  }
  expect(plan(f,settings({tabulateMode:'percent'}))).toBeNull();
});

test('frequency planner still rejects unsupported requests and leaves origin unchanged', async () => {
  const f = await fixture();
  for(const target of [defaults,settings({binningMode:'count'}),settings({firstCenterAuto:false,firstCenter:13})]){
    expect(plan(f,target)).toBeNull();
  }
  expect(plan(f,settings({tabulateMode:'percent'}),{domain:{...domain,width:5}})).toBeNull();
  expect(plan(f,settings({tabulateMode:'percent'}),{sourceOnly:true})).toBeNull();
  expect(f.analysis.parameters.content).toEqual(parameterContent(defaults));
});

// Source-sheet consumers and result-sheet consumers use the same physical
// dependency traversal. Explicit independent Y subsets stay independent.
async function sourceSheetFixture(){
  const files = new Map();
  const document = { sheets: { data: ['source-sheet', 'other-sheet'],
    graphs: ['a-graph','b-graph','variable-consumer','other-graph'], analyses: ['subset-a','subset-b','all','unknown','mixed','other'] } };
  const set = (path, value) => files.set(path, value);
  let fen = 1;
  for(const [sheetId, table] of [
    ['source-sheet',{uid:'source-table',format:'xy',dataFormat:'y_single',dataSets:['a','b'],xDataSet:'x',rowTitlesDataSet:'labels'}],
    ['other-sheet',{uid:'other-table',format:'column',dataFormat:'y_single',dataSets:['z']}]
  ]){
    set('data/sheets/'+sheetId+'/sheet.json',{uid:sheetId,table});
    for(const id of [...table.dataSets,table.xDataSet,table.rowTitlesDataSet].filter(Boolean)){
      set('data/sets/'+id+'.json',{uid:id,fenID:fen++});
    }
  }
  for(const [id,inputs,all,sheets] of [
    ['subset-a',['a'],false,['source-sheet']],
    ['subset-b',['b'],false,['source-sheet']],
    ['all',['b'],true,['source-sheet']],
    ['unknown',[],false,['source-sheet']],
    ['mixed',['b','z'],false,['source-sheet','other-sheet']],
    ['other',['z'],false,['other-sheet']]
  ]){
    set('analyses/'+id+'/sheet.json',{uid:id,inputSheets:sheets,inputDataSets:inputs,isAllDataAnalyzed:all,resultSheets:[]});
  }
  for(const [id,input] of [['a-graph','a'],['b-graph','b'],['other-graph','z']]){
    set('graphs/'+id+'/sheet.json',{uid:id,inputDataSets:[input]});
  }
  set('graphs/variable-consumer/sheet.json',{uid:'variable-consumer',graph:{
    '@class':'MVGraph',dataSheet:'source-sheet',xVariables:[],yVariables:[],gdoSettings:{}
  }});
  return source.buildModernIndex({document,readJson:async name=>files.get(name)||null});
}

test.each([
  ['a',['subset-a','all','unknown','mixed'],['a-graph','variable-consumer']],
  ['b',['subset-b','all','unknown','mixed'],['b-graph','variable-consumer']],
  ['x',['subset-a','subset-b','all','unknown','mixed'],['a-graph','b-graph','variable-consumer']],
  ['labels',['subset-a','subset-b','all','unknown','mixed'],['a-graph','b-graph','variable-consumer']],
  ['z',['mixed','other'],['other-graph']]
])('source sheet dependency includes opaque consumers and preserves verified subsets (%s)',async (datasetId, expectedAnalyses, expectedGraphs)=>{
  const index = await sourceSheetFixture();
  const impact = source.dependencyImpact(index,{datasetIds:[datasetId]});
  expect(impact.potentiallyStaleAnalysisIds).toEqual(expectedAnalyses);
  expect(impact.graphIds).toEqual(expectedGraphs);
  expect(impact.changedDatasetIds).toEqual([datasetId]);
});

test('independent source changes share one traversal without changing directly edited identities',async()=>{
  const index=await sourceSheetFixture();
  const impact=source.dependencyImpact(index,{datasetIds:['a','z']});
  expect(impact.potentiallyStaleAnalysisIds).toEqual(['subset-a','all','unknown','mixed','other']);
  expect(impact.graphIds).toEqual(['a-graph','variable-consumer','other-graph']);
  expect(impact.changedDatasetIds).toEqual(['a','z']);
  expect(source.dependencyImpact(index,{datasetIds:[]}).potentiallyStaleAnalysisIds).toEqual([]);
});

test('unresolved analysis with source-sheet-only input blocks the private frequency profile',async()=>{
  const f=await fixture();
  f.index.analysesByUid.set('opaque',{uid:'opaque',inputSheets:['source-sheet'],inputDatasetUids:[],raw:{}});
  expect(source.dependencyImpact(f.index,{datasetIds:['source-y']}).potentiallyStaleAnalysisIds).toEqual(['frequency','opaque']);
  expect(analyses.planNativeFrequencySourceCache(f.index,'hist')).toBeNull();
  expect(plan(f,settings({tabulateMode:'percent'}))).toBeNull();
});

function nativeRocGraphPlan(referenceDataSetId, equationLines,
  identityReferencePlotId=referenceDataSetId===65535?'reference':null, legendFlags=1){
  const analysis={uid:'roc-analysis',raw:{analysisClass:'ROC_CURVE',isAllDataAnalyzed:true},
    inputSheets:['source-sheet'],inputDatasetUids:['control','patient'],resultDatasetUids:['result'],
    parameters:{$id:'analyses/roc_curve/parameters.schema.json',content:{
      data:{controlID:{col:{uid:'control'}},patientID:{col:{uid:'patient'}}},
      options:{confidenceMethod:'CLOPPER_PEARSON',confidenceLevel:95,reportResultsAs:'PERCENTAGE'}}},
    resultViews:[{raw:{viewIdx:2,name:'ROC curve',dataSheet:'result-sheet'},declaration:{title:'ROC curve'}}]};
  const graph={binaryInfo:{identityReferencePlotId,equationLines,
    seriesGraphLegendControlCandidate:{status:'candidate',flags:legendFlags}}};
  const index={
    tablesByUid:new Map([
      ['source-table',{uid:'source-table',kind:'source',sheetUid:'source-sheet',
        raw:{format:'column',dataFormat:'y_single',dataSets:['control','patient']}}],
      ['result-table',{uid:'result-table',kind:'derived',originAnalysisUid:'roc-analysis',sheetUid:'result-sheet',
        raw:{format:'view',dataFormat:'y_single',dataSets:['result']}}]
    ]),
    analysesByUid:new Map([['roc-analysis',analysis]]),
    datasetsByUid:new Map([['control',{metadata:{title:'Control'}}],['patient',{metadata:{title:'Patient'}}]]),
    graphsByUidOrLocator:new Map([['roc-graph',graph]])
  };
  const originalSourceModel=global.Shared.prismSourceModel;
  global.Shared.prismSourceModel={
    resolveGraphLineage:()=>({status:'analysis-derived',sourceTableOwners:['source-table'],
      analysisUids:['roc-analysis'],inputs:[{datasetUid:'result'}]}),
    resolveGraphPlotOccurrences:()=>({status:'complete',occurrences:[
      {status:'native-id-verified',plotObjectId:'curve',datasetUid:'result',presentation:{flags:0x0840,
        drawFlags:12,mode:0,code:2,errorCode:0,connectLines:true}},
      ...(referenceDataSetId===null?[]:[{status:'native-reference-plot',plotObjectId:'reference',
        nativeDataSetId:referenceDataSetId}])
    ]})
  };
  try{
    return analyses.planNativeRocGraph(index,'roc-graph','source-table') || null;
  }finally{
    global.Shared.prismSourceModel=originalSourceModel;
  }
}

test.each([
  ['absent reference',null,[],null,false],
  ['chance plot',65533,[],null,false],
  ['disabled identity line',65535,[],'reference',false],
  ['enabled identity line',65535,[{plotObjectId:'reference'}],'reference',true],
  ['mismatched identity owner',65535,[{plotObjectId:'reference'}],'other',null]
])('ROC reference visibility follows the exact identity owner: %s',(_name,dataSetId,equationLines,identityPlotId,expected)=>{
  expect(nativeRocGraphPlan(dataSetId,equationLines,identityPlotId)?.referenceLineVisible ?? null).toBe(expected);
});

test.each([[0,false],[1,false],[2,null],[3,null],[4,false],[6,true],[8,null],[10,null]])(
  'verified native ROC owner interprets only controlled legend header states: %i', (flags,expected)=>{
    const plan=nativeRocGraphPlan(65533,[],null,flags);
    expect(plan?.legendVisible ?? null).toBe(expected);
    expect(analyses.nativeRocLegendControlIssue(plan)).toBe(expected === null
      ? 'The native ROC legend control is unverified; this analysis graph is not imported as editable.' : '');
  }
);

