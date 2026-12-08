'use strict';
// A source/analysis/graph identity test. Native numerical values must never be
// used to decide whether a correlation graph can be reproduced by Graphitix.
const assert = require('node:assert/strict');
const derived = require('../js/shared/prismDerivedHeatmap.js');

const document = { sheets: { analyses: ['corr-1'] } };
const sourceSheets = new Map([['source-sheet', { table: {
  format: 'column', dataSets: ['raw-a', 'raw-b']
} }]]);
const parameters = { $id: 'analyses/correlation/parameters.schema.json', content: {
  experimentalDesign: 'NONPARAMETRIC',
  pairwiseDesign: {type:'ALL_VS_ALL'},
  options: { excludeIncompleteRows: false, pValueTailType: 'P_VALUE_TWO_TAILED', confidenceLevel: 95 },
  graph: { heatMap: true }
} };
const members = new Map([
  ['analyses/corr-1/sheet.json', {
    analysisClass: 'CORRELATION', isAllDataAnalyzed: true, inputSheets: [{ uid: 'source-sheet' }],
    inputDataSets: [{uid:'raw-a'},{uid:'raw-b'}], resultSheets: [{ uid: 'view-1' }]
  }],
  ['analyses/corr-1/parameters.json', parameters],
  ['analyses/corr-1/result_sheets/view-1.json', { uid: 'view-1', dataSheet: 'result-sheet' }],
  ['data/sheets/result-sheet/sheet.json', {
    table: { uid:'result-table', format:'view', dataSets:['result-a','result-b'] }
  }]
]);
const graphs = [{ id:'graph-one', title:'Correlation', inputDataSets:['result-a','result-b'] }];
const titleForSet = async id => ({'raw-a':'Gene A','raw-b':'Gene B'})[id] || '';
async function discover(parameterValue=parameters, injectedResults=null, graphList=graphs){
  const data=new Map(members);
  data.set('analyses/corr-1/parameters.json',parameterValue);
  if(injectedResults){
    data.set('analyses/corr-1/results.json',injectedResults);
    data.set('data/tables/result-table/data.csv','999999999,-999999\n');
  }
  const accessed=[];
  const readJson=async member => {
    accessed.push(member);
    assert.ok(!member.endsWith('/results.json'),`Forbidden native result access: ${member}`);
    assert.ok(!member.endsWith('/data.csv'),`Forbidden derived CSV access: ${member}`);
    return data.get(member) || null;
  };
  const resolved=await derived.discover({document,graphs:graphList,sourceSheets,readJson,titleForSet});
  assert.ok(!accessed.some(name=>name.endsWith('/results.json')||name.endsWith('/data.csv')));
  return resolved;
}
(async()=>{
  const expected=await discover();
  assert.equal(expected.length,1);
  assert.deepEqual(expected[0],{
    graphId:'graph-one', graphTitle:'Correlation', analysisId:'corr-1',
    sourceSheetId:'source-sheet',resultSheetId:'result-sheet',
    resultTableId:'result-table',resultViewId:'view-1',method:'spearman',
    confidenceLevel:95,excludeIncompleteRows:false,
    rowLabels:['Gene A','Gene B'],columnLabels:['Gene A','Gene B'],
    computation:'graphitix-from-original-observations'
  });
  assert.ok(!Object.hasOwn(expected[0],'matrix'));
  assert.ok(!Object.hasOwn(expected[0],'observations'));
  const changed=await discover(parameters,{ content:{
    spearmanTestModel:{ fake:9999999 },nativeCachedStat:123456
  }});
  assert.deepEqual(changed,expected,'Forged native statistics cannot alter graph selection or settings');
  const altered={...parameters,content:{...parameters.content,
    options:{...parameters.content.options,excludeIncompleteRows:true}}};
  assert.deepEqual(await discover(altered),[{...expected[0],excludeIncompleteRows:true}],
    'Native complete-row inference must map as an explicit distinct observation policy');
  const pearson={...parameters,content:{...parameters.content,
    experimentalDesign:'PARAMETRIC'}};
  const pearsonViews=await discover(pearson);
  assert.equal(pearsonViews.length,1);
  assert.equal(pearsonViews[0].method,'pearson');
  assert.deepEqual(await discover({...pearson,content:{...pearson.content,
    options:{...pearson.content.options,confidenceLevel:90}}}),
    [{...expected[0],method:'pearson',confidenceLevel:90}],
    'Native 90% confidence must be carried to the owning statistical settings');
  assert.deepEqual(await discover({...pearson,content:{...pearson.content,
    options:{...pearson.content.options,confidenceLevel:99}}}),
    [{...expected[0],method:'pearson',confidenceLevel:99}]);
  assert.deepEqual(await discover({...pearson,content:{...pearson.content,
    options:{...pearson.content.options,confidenceLevel:92}}}),[],
    'Unverified confidence levels must remain unsupported');
  assert.deepEqual(await discover({...pearson,content:{...pearson.content,
    pairwiseDesign:{type:'CONTROL_VS_ALL'}}}),[],
    'Only validated all-vs-all native correlations can be reconstructed');
  assert.deepEqual(await discover({...pearson,content:{...pearson.content,
    graph:{heatMap:true,otherGraph:true}}}),[],
    'Unknown graph options must fail closed');
  const unknown={...parameters,content:{...parameters.content,
    options:{...parameters.content.options,unsupportedCorrection:'holm'}}};
  assert.deepEqual(await discover(unknown),[], 'Unsupported options must fail closed');
  assert.deepEqual(await discover(parameters,null,[{ id:'graph-one',inputDataSets:['result-b','result-a'] }]),[],
    'Native graph source association must not be inferred from title or reordered datasets');
  console.log('PASS Pearson/Spearman parameter-only: source/graph UUID linkage, forged-result invariance, unsupported options, ordered inputs');
})().catch(e=>{console.error(e.stack || e);process.exitCode=1;});
