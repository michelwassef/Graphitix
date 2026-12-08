'use strict';
// Source-only lifecycle contract; no Prism result members are read.
const assert = require('node:assert/strict');
global.window = global;
global.Shared = {};
global.jStat = require('../libs/jstat.min.js');
require('../js/shared/hot.js');
require('../js/shared/stats.js');
require('../js/shared/boxStatsModel.js');
require('../js/shared/dataViewPersistence.js');
require('../js/shared/dataTransforms.js');
require('../js/shared/dataViews.js');
const analyses = require('../js/shared/prismAnalyses.js');

const sheetId = 'source-sheet';
const analysisId = 'analysis-descriptive';
const datasetIds = ['native-A', 'native-B'];
const parameters = {
  $id: 'analyses/descriptive_statistics/parameters.schema.json',
  content: {
    data: { handleReplicatesAs: 'AVERAGE' },
    calc: { sum: true, mean: true, meanCI: true, coefficientOfVariation: false,
      skewnessAndKurtosis: false, minMaxRange: true, median: false, medianCI: false,
      percentiles: false, geometricMean: false, geometricMeanCI: false,
      harmonicMean: false, harmonicMeanCI: false, quadraticMean: false, quadraticMeanCI: false },
    options: { confidenceLevel: 95, percentileLevel: 90 },
    output: { significantDigitCount: 4,
      pValueStyle: { type: 'P_VALUE_STYLE_GP', decimalDigitCount: 6 } }
  }
};
const nativeDefinition = {
  id: analysisId,
  nativeDescriptor: {
    uid: analysisId,
    sheet: { uid: analysisId, analysisClass: 'DESCRIPTIVE_STATISTICS', isAllDataAnalyzed: true,
      inputSheets: [{ uid: sheetId }], inputDataSets: datasetIds.map(uid => ({ uid })) },
    parameters,
    inputSheets: [sheetId], inputDatasets: datasetIds,
    sourceTable: { sheetId, format: 'column', dataFormat: 'y_single',
      datasetIds: ['other', 'native-B', 'native-A'] }
  }
};
const mapped = analyses.parameterOnlyDefinition(nativeDefinition);
assert.equal(mapped.status, 'supported');
assert.equal(mapped.engine, 'dataViews');
assert.deepEqual(mapped.settings.sourceColumnIndexes, [2, 1], 'Native UUIDs map to projected physical columns');
assert.deepEqual(mapped.nativeDescriptor.parameters, parameters, 'Original native parameters remain intact');
const unsupported = structuredClone(nativeDefinition);
unsupported.nativeDescriptor.parameters.content.calc.medianCI = true;
assert.equal(analyses.parameterOnlyDefinition(unsupported).status, 'unsupported',
  'Unsupported median confidence intervals fail closed');

const rawA = [['Other', 'B', 'A'], ['x', 10, 1], ['y', 20, 2], ['z', 30, 3]];
const recipe = { ...mapped.settings, analysisId, sourceSheetId: sheetId, datasetIds,
  sourceColumnIndexes: [2, 1] };
function compute(matrix, exclusions = null){
  const result = Shared.dataTransforms.applyTransform(matrix, recipe, { sourceExclusions: exclusions });
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(result.data[0], ['Statistic', 'A', 'B']);
  return result;
}
const medianDefinition=structuredClone(nativeDefinition);
medianDefinition.nativeDescriptor.parameters.content.calc.median=true;
const medianRecipe=analyses.parameterOnlyDefinition(medianDefinition);
assert.equal(medianRecipe.status,'supported');
const medianResult=Shared.dataTransforms.applyTransform(rawA,medianRecipe.settings);
assert.equal(medianResult.ok,true,medianResult.error);
assert.deepEqual(medianResult.data.find(row=>row[0]==='Median'),['Median',2,20]);
assert.equal(Shared.dataTransforms.applyTransform(rawA,{...medianRecipe.settings,
  fields:{...medianRecipe.settings.fields,median:false}}).ok,false);
// Native COLUMN_STATISTICS is independently translated but uses the same
// owner-bound calculation/replay service. Native source and projected columns
// deliberately have different orders.
const columnDefinition = structuredClone(nativeDefinition);
columnDefinition.nativeDescriptor.sheet.analysisClass = 'COLUMN_STATISTICS';
columnDefinition.nativeDescriptor.parameters.$id = 'analyses/column_statistics/parameters.schema.json';
columnDefinition.nativeDescriptor.parameters.content.calc = {descriptiveStatistics:{sum:false,mean:true,meanCI:false,coefficientOfVariation:false,
      skewnessAndKurtosis:false,minMaxRange:false,median:false,medianCI:false,
      percentiles:false,geometricMean:false,geometricMeanCI:false},
    normalityTests:{dAgostinoPearson:false,shaproWilks:false,kolmogorovSmirnov:false},
    oneSampleTests:{parametric:false,nonparametric:false,hypotheticalValue:0,usePrattMethod:false}};
const columnMapped = analyses.parameterOnlyDefinition(columnDefinition);
assert.equal(columnMapped.status,'supported');
const columnBound = analyses.forTable([columnMapped],sheetId,['native-A','other','native-B'],analysisId).preferred;
assert.deepEqual(columnBound.sourceColumnIndexes,[0,2]);
assert.deepEqual(columnBound.settings.sourceColumnIndexes,[0,2]);
const reorderedDescriptive = analyses.forTable([mapped],sheetId,['native-A','other','native-B'],analysisId).preferred;
assert.deepEqual(reorderedDescriptive.settings.sourceColumnIndexes,[0,2]);
const nativeRows = [['A','Ignored','B'],[1,'x',10],[2,'y',20],[3,'z',30]];
const columnResult = Shared.dataTransforms.applyTransform(nativeRows,columnBound.settings);
assert.equal(columnResult.ok,true,columnResult.error);
assert.deepEqual(columnResult.data.slice(0,4),[
  ['Statistic','A','B'],['Number of values',3,3],['Mean',2,20],['Std. Deviation',1,10]]);
assert.ok(Math.abs(columnResult.data[4][1]-1/Math.sqrt(3))<1e-12);
assert.ok(Math.abs(columnResult.data[4][2]-10/Math.sqrt(3))<1e-12);
const maskedColumn = Shared.dataTransforms.applyTransform(nativeRows,columnBound.settings,
  {sourceExclusions:{cells:[[1,0]],rows:[],cols:[]}});
assert.equal(maskedColumn.ok,true,maskedColumn.error);
assert.deepEqual(maskedColumn.data[1],['Number of values',2,3]);
assert.deepEqual(maskedColumn.data[2],['Mean',2.5,20]);
for(const flag of ['normalityTests','oneSampleTests','descriptiveStatistics']){
  const invalid=structuredClone(columnDefinition);
  invalid.nativeDescriptor.parameters.content.calc[flag].unverified=true;
  assert.equal(analyses.parameterOnlyDefinition(invalid).status,'unsupported');
}
assert.equal(Shared.dataTransforms.applyTransform(nativeRows,{...columnBound.settings,
  fields:{mean:true,sd:true,sem:true,sum:true}}).ok,false);
const columnOwner=Shared.dataViews.createManager({componentKey:'box',initialData:nativeRows});
const columnRaw=columnOwner.getView('raw');
const columnView=columnOwner.publishComputedView({
  computationKey:'prism:column-statistics:'+analysisId,title:'Column statistics',
  data:columnResult.data,sourceViewId:'raw',transformSpec:columnBound.settings,
  transformOptions:{},replayable:true,expectedSourceRevision:columnRaw.revision,
  shareExclusions:false,activate:false,summary:columnResult.summary
});
assert.ok(columnView?.replayable,'Native column recipe must be admitted by the shared persistence registry');
const editedColumnRows=structuredClone(nativeRows);
editedColumnRows[1][0]=10;
columnOwner.updateActiveData(editedColumnRows);
assert.equal(columnOwner.getView(columnView.id).data.find(row=>row[0]==='Mean')[1],5);
// Saved output proof is separate from replayability; verify exact values,
 // source revision, recipe, scientific summary and physical source mapping.
require('../js/shared/prismCapabilities.js');
const documentProof=require('../js/shared/prismDocument.js');
const columnPayload={type:'box',data:editedColumnRows,config:{tableFormat:'single',prismAnalyses:[columnMapped]},
  dataViews:columnOwner.serialize({includeData:true}),activeDataViewId:'raw'};
const verify=payload=>documentProof.verifySavedColumnStatisticsViews(payload,{},columnBound.settings);
assert.deepEqual(verify(columnPayload),[columnView.id]);
for(const kind of ['matrix','revision','summary','spec','raw','definition']){
  const forged=structuredClone(columnPayload);
  const output=forged.dataViews.views.find(v=>v.id===columnView.id);
  if(kind==='matrix')output.data[2][1]+=1;
  if(kind==='revision')output.sourceDatasetRevision-=1;
  if(kind==='summary')output.summary.preprocessingMetadata.fields.mean=false;
  if(kind==='spec')output.transformSpec.sourceColumnIndexes.reverse();
  if(kind==='raw')forged.data[1][0]=999;
  if(kind==='definition')forged.config.prismAnalyses[0].nativeDescriptor.parameters.content.calc.descriptiveStatistics.mean=false;
  assert.deepEqual(verify(forged),[],kind);
}
const columnArchive=columnOwner.serialize({includeData:true});
columnArchive.views=columnArchive.views.map(view=>view.id===columnView.id
  ? {...view,data:[],sourceDataStale:true}:view);
const reopenedColumn=Shared.dataViews.createManager({componentKey:'box',initialData:[]});
assert.equal(reopenedColumn.deserialize(columnArchive,{fallbackData:editedColumnRows,silent:true,activate:false}),true);
assert.deepEqual(reopenedColumn.getView(columnView.id).data,columnOwner.getView(columnView.id).data);
const initial = compute(rawA);
assert.equal(initial.data.find(row => row[0] === 'Sum')[1], 6);
assert.equal(initial.data.find(row => row[0] === 'Range')[2], 20);
for(const invalid of [true, '0x10', 'unrecognized']){
  const bad=structuredClone(rawA);
  bad[1][2]=invalid;
  assert.equal(Shared.dataTransforms.applyTransform(bad,recipe).ok,false,
    'Descriptive and MW recipes share strict observation parsing');
}
assert.equal(Shared.dataTransforms.applyTransform(
  [['Other', 'B', 'A'], ['x', 7, 1], ['y', 7, 1]], recipe
).ok, false, 'Zero-variance columns fail when the existing CI engine cannot provide an interval');
assert.equal(Shared.dataTransforms.applyTransform(
  [['Other', 'B', 'A'], ['x', 7, 1]], recipe
).ok, false, 'Short columns fail when the existing CI engine cannot provide an interval');

function publish(manager, matrix, exclusions = null){
  const raw = manager.getView('raw');
  const result = compute(matrix, exclusions);
  return manager.publishComputedView({
    computationKey: `prism:descriptive-statistics:${analysisId}`,
    title: 'Descriptive statistics', data: result.data, sourceViewId: 'raw',
    transformSpec: recipe, transformOptions: {}, replayable: true,
    expectedSourceRevision: raw.revision, shareExclusions: false, exclusions: null,
    summary: result.summary, activate: false
  });
}
const ownerA = Shared.dataViews.createManager({ componentKey: 'box', initialData: rawA });
const derivedA = publish(ownerA, rawA);
assert.ok(derivedA?.replayable);
const privateViewExclusions = { rows: [3], cols: [], cells: [] };
ownerA.setViewExclusionSharing(derivedA.id, false, { exclusions: privateViewExclusions });
const editedA = structuredClone(rawA);
editedA[1][2] = 100;
ownerA.updateActiveData(editedA);
assert.equal(ownerA.getView(derivedA.id).data.find(row => row[0] === 'Mean')[1], 35,
  'Source edits replay through the existing summary engines');
ownerA.updateActiveExclusions({ rows: [], cols: [], cells: [[1, 2]] });
assert.equal(ownerA.getView(derivedA.id).data.find(row => row[0] === 'Sum')[1], 5,
  'Source exclusions increment revision and replay the computed view');
assert.deepEqual(ownerA.getView(derivedA.id).exclusions, privateViewExclusions,
  'Raw exclusion edits do not overwrite independent derived-view exclusions');

const ownerB = Shared.dataViews.createManager({ componentKey: 'box', initialData: rawA.map(row => row.slice()) });
const ownerBData = [['Other', 'B', 'A'], ['x', 5, 50], ['y', 10, 60], ['z', 15, 70]];
ownerB.updateActiveData(ownerBData);
const derivedB = publish(ownerB, ownerBData);
assert.equal(ownerB.getView(derivedB.id).data.find(row => row[0] === 'Sum')[1], 180);
assert.equal(ownerA.getView(derivedA.id).data.find(row => row[0] === 'Sum')[1], 5,
  'Same-type owners keep independent source and result views');

const archive = ownerA.serialize({ includeData: true });
archive.views = archive.views.map(view => view.id === derivedA.id
  ? { ...view, data: [], sourceDataStale: true } : view);
const reopened = Shared.dataViews.createManager({ componentKey: 'box', initialData: [] });
assert.equal(reopened.deserialize(archive, { fallbackData: editedA, silent: true, activate: false }), true);
assert.deepEqual(reopened.getView(derivedA.id).data, ownerA.getView(derivedA.id).data,
  '.graph-style hydration replays from canonical Raw and saved recipe');
console.log('PASS descriptive recipe mapping, existing engines, exclusion/source replay, owner isolation and archive view hydration');

// Optional independent native numbers are read only in this offline checker.
if(process.argv[2]) (async()=>{
  const fs=require('node:fs');
  const path=require('node:path');
  global.JSZip=require('../libs/jszip.min.js');
  global.pako=require('../libs/pako.min.js');
  global.alert=()=>{};
  global.FileReader=class{readAsArrayBuffer(file){file.arrayBuffer().then(
    result=>this.onload({target:{result}}),error=>this.onerror({target:{error}}));}};
  require('../js/shared/prismBinary.js');
  require('../js/shared/tableImport.js');
  const file=process.argv[2];
  const bytes=fs.readFileSync(file);
  const zip=await JSZip.loadAsync(bytes);
  const read=async member=>JSON.parse(await zip.file(member).async('string'));
  const doc=await read('document.json');
  let checked=0;
  for(const id of doc.sheets.analyses||[]){
    const native=await read(`analyses/${id}/sheet.json`);
    const columnMode=process.argv.includes('--column');
    if(native.analysisClass!==(columnMode?'COLUMN_STATISTICS':'DESCRIPTIVE_STATISTICS'))continue;
    const errors=[];
    const input={files:[Object.assign(new Blob([bytes]),{name:path.basename(file)})],dataset:{}};
    const imported=await Shared.tableImport.openFile(input,{suppressPrismBatch:true,
      prismTableId:native.inputSheets[0].uid||native.inputSheets[0],prismAnalysisId:id,
      onRows:rows=>({importedRows:rows}),onError:error=>errors.push(String(error))});
    assert.deepEqual(errors,[]);
    assert.equal(imported?.prismPreferredAnalysis?.engine,'dataViews');
    const definition=imported.prismPreferredAnalysis;
    const result=Shared.dataTransforms.applyTransform(imported.importedRows,
      {...definition.settings,sourceColumnIndexes:definition.sourceColumnIndexes},
      {sourceExclusions:imported.prismExclusions});
    assert.equal(result.ok,true,result.error);
    if(columnMode){
      // Read the independently saved native results, not Graphitix result
      // payloads. This bounded fixture has plain numeric result columns.
      const views=await Promise.all(native.resultSheets.map(ref =>
        read(`analyses/${id}/result_sheets/${ref.uid}.json`)));
      assert.equal(views.length,1);
      const table=(await read(`data/sheets/${views[0].dataSheet}/sheet.json`)).table;
      const csv=await zip.file(`data/tables/${table.uid}/data.csv`).async('string');
      const rows=csv.trim().split(/\r?\n/).map(line=>line.split(',').map(cell=>cell.trim().replace(/^"|"$/g,'')));
      for(const row of result.data.slice(1)){
        const matches=rows.filter(nativeRow=>nativeRow[0]===row[0]);
        assert.equal(matches.length,1,row[0]);
        assert.equal(matches[0].length,row.length);
        for(let col=1;col<row.length;col++){
          const raw=matches[0][col],expected=Number(raw);
          const decimals=raw.includes('.')?raw.split('.')[1].length:0;
          assert.ok(raw&&Number.isFinite(expected)&&Number.isFinite(row[col]));
          assert.ok(Math.abs(row[col]-expected)<=0.5*10**(-decimals)+1e-9,
            `${row[0]} column ${col} differs from native oracle`);
          checked++;
        }
      }
      continue;
    }
    const oracle=await read(`analyses/${id}/results.json`);
    for(const [column,uid]of definition.datasetIds.entries()){
      const samples=Object.values(oracle.content.samples).filter(sample=>sample.id.col.uid===uid);
      assert.equal(samples.length,1);
      const value=samples[0].value;
      const expected={n:value.n,Sum:value.sum,Mean:value.mean,'Mean CI lower':value.meanCI.lower,
        'Mean CI upper':value.meanCI.upper,Minimum:value.minimum,Maximum:value.maximum,Range:value.range};
      if(definition.settings.fields.median)expected.Median=value.median;
      for(const [label,number]of Object.entries(expected)){
        const actual=result.data.find(row=>row[0]===label)?.[column+1];
        assert.ok(Number.isFinite(number)&&Number.isFinite(actual));
        assert.ok(Math.abs(actual-number)<=1e-8*Math.max(1,Math.abs(number)),`${uid} ${label} differs from native oracle`);
        checked++;
      }
    }
  }
  assert.ok(checked>0,'Explicit specimen must contain a supported descriptive oracle');
  console.log(`PASS ${checked} native descriptive statistic fields from source UUID-bound observations`);
})().catch(error=>{console.error(error.stack);process.exitCode=1;});
