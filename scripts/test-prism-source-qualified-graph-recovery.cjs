'use strict';
// Genuine native fixtures, plus in-memory negative controls. Never infer a
// native fitted curve from its stored coordinates or a plot's ordinal slot.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Blob } = require('node:buffer');
const JSZip = require('../libs/jszip.min.js');
const binary = require('../js/shared/prismBinary.js');
const { inspectFile } = require('./prism-semantic-projection-fixtures.cjs');
const root = path.resolve(__dirname, '..');
const controlled = path.join(root, '__tests__/fixtures/prism-binary/v10/controlled');
const columnId = '0646A988-4455-45DC-833B-2D62F759EDBB';
const linearId = 'A1ECF6E5-64DF-4C08-9E54-086F098C15F1';
const linearSourceId = 'DA6EB78B-989E-4867-9B1E-414E870AB0A6';
const linearAnalysisId = 'C4FCC11F-8CC4-4056-8638-348C779BBB7E';
const columnVariants = [
  'two-dataset-baseline', 'axis-height-6cm', 'axis-thickness-2pt',
  'axis-thickness-3pt', 'axis-width-4cm', 'treated-blue',
  'treated-red', 'treated-red-25pct', 'treated-red-50pct',
  'treated-size-2', 'treated-size-6', 'treated-triangle-down',
  'treated-triangle-up', 'scatter-native-saveas', 'xy-individual-exchange-native'
];
const linearFile = path.join(controlled, 'linear-replicates-individual-1715.prism');

const fileInput = bytes => ({
  files: [Object.assign(new Blob([bytes]), { name: 'native.prism' })],
  dataset: {}
});
function graph(result, uid){
  return result?.prismImportViews?.find(view => view.graphId === uid);
}
async function inspectBytes(bytes){
  const errors = [];
  const result = await global.Shared.tableImport.openFile(fileInput(bytes), {
    inspectPrismOnly: true, suppressPrismBatch: true, onError: error => errors.push(error?.message || String(error))
  });
  assert.deepEqual(errors, []);
  assert.ok(result?.prismNativeGraphInventory);
  return result;
}
async function mutateNative(file, edit){
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  await edit(zip);
  return zip.generateAsync({type:'nodebuffer'});
}
async function expectRejected(bytes, name){
  const result = await inspectBytes(bytes);
  const view = graph(result,linearId);
  assert.equal(view?.prismMeta?.supported, false, name);
  assert.equal(view?.prismMeta?.component, '', name);
  assert.ok(result.prismNativeGraphInventory.some(x => x.graphId === linearId),
    `${name}: preserve native identity`);
  const failures = [];
  const imported = await global.Shared.tableImport.openFile(fileInput(bytes), {
    prismGraphId: linearId, suppressPrismBatch: true, onRows: rows => ({rows:rows.length}),
    onError: error => failures.push(error?.message || String(error))
  });
  assert.equal(imported, null, `${name}: direct editable admission is forbidden`);
  assert.ok(failures.length, `${name}: explain the rejection`);
  console.log('PASS invalid native graph:', name);
}
(async()=>{
  for(const name of columnVariants){
    const family = name === 'scatter-native-saveas' || name === 'xy-individual-exchange-native'
      ? path.join(root, '__tests__/fixtures/prism-binary/v10/saveback') : controlled;
    const {result,errors} = await inspectFile(path.join(family, `${name}.prism`));
    assert.deepEqual(errors,[],name);
    const view=graph(result,columnId);
    assert.equal(view?.prismMeta?.supported,true,name);
    assert.equal(view?.prismMeta?.component,'line',name);
    assert.equal(view?.prismMeta?.graphType,'line',name);
    assert.equal(view?.prismMeta?.graphTypeSource,'series-connections',name);
    if(name === 'two-dataset-baseline'){
      // This Prism-resaved version uses a non-semantic 0x0040 presentation bit.
      // It must remain source-qualified marker-only, not revert to Box.
      assert.ok(result.prismNativeGraphInventory.find(x => x.graphId === columnId)?.plots
        ?.every(x => x.presentation?.connectLines === false), name);
    }
    const native=result.prismNativeGraphInventory.find(x=>x.graphId===columnId);
    assert.equal(native?.plots?.length,2,name);
    assert.ok(native.plots.every(x=>x.sourceRole==='source'
      && x.presentation.connectLines===false && x.presentation.symbolVisible===true),name);
    assert.equal(view.viewDataSetIds.length,2,name);
  }
  // Unknown presentation bits must not be silently treated as the verified
  // 0x0000 / 0x0040 marker-only Column signatures.
  const resavedColumn = path.join(controlled, 'two-dataset-baseline.prism');
  const invalidColumn = await mutateNative(resavedColumn, async zip => {
    const member = `graphs/${columnId}/data.bin`;
    const bytes = Buffer.from(await zip.file(member).async('uint8array'));
    const outer = binary.parseOuter(bytes);
    const plots = outer.records.filter(record => record.type === 0x8028 && record.size === 144);
    assert.equal(plots.length, 2);
    for(const plot of plots) bytes.writeUInt16LE(0x8040, plot.start + 112);
    zip.file(member, bytes);
  });
  const rejectedColumn = await inspectBytes(invalidColumn);
  assert.equal(graph(rejectedColumn, columnId)?.prismMeta?.supported, false,
    'unknown Column presentation flags cannot acquire editable graph authority');
  assert.ok(rejectedColumn.prismNativeGraphInventory.some(item => item.graphId === columnId));
  console.log('PASS unsupported Column presentation bits fail closed');
  console.log(`PASS ${columnVariants.length} independent marker-only Column variants`);
  const original=fs.readFileSync(linearFile);
  const r=await inspectBytes(original);
  const view=graph(r,linearId);
  assert.equal(view?.prismMeta?.supported,true);
  assert.equal(view?.prismMeta?.component,'scatter');
  assert.equal(view?.prismMeta?.graphTypeSource,'verified-native-ols-source-lineage');
  assert.deepEqual(view.viewDataSetIds,[linearSourceId]);
  assert.deepEqual(view.ignoredDerivedDataSetIds,['D2689673-9FF0-4DAE-B7DC-C199402F93AF']);
  assert.deepEqual(r.prismStyle?.seriesStyles?.map(x=>x.plotObjectId),[0],
    'native source marks must not inherit their result-curve style');
  assert.deepEqual(r.prismStyle?.seriesPlotTypes?.map(x=>x.plotObjectId),[0]);
  assert.deepEqual(r.prismAnalyses?.map(x=>x.id),[linearAnalysisId]);
  let rows=null;
  const errors=[];
  const imported = await global.Shared.tableImport.openFile(fileInput(original),{
    prismGraphId:linearId, suppressPrismBatch:true, onRows:matrix=>{rows=matrix;return {rows:matrix.length}},
    onError:error=>errors.push(error?.message||String(error))
  });
  assert.deepEqual(errors,[]);
  assert.equal(imported?.prismMeta?.component,'scatter');
  assert.equal(imported?.prismSourceBinding?.graphId,linearId);
  assert.deepEqual(imported?.prismSourceBinding?.viewDatasetIds,[linearSourceId]);
  const bridges=global.Shared.prismAnalyses.createNativeAnalysisBridges(imported.prismAnalyses,{
    sourceSheetId:imported.prismTableId,
    sourceDatasetIds:imported.prismSourceBinding.viewDatasetIds,
    analysisClasses:['SIMPLE_LINEAR_REGRESSION']
  });
  const ols=global.Shared.prismAnalyses.planNativeXYLinearRegression(bridges,{
    component:'scatter',sourceBinding:imported.prismSourceBinding,
    rows,exclusions:imported.prismExclusions
  });
  assert.equal(ols?.analysisId,linearAnalysisId);
  assert.equal(ols?.observationCount,6);
  assert.deepEqual(ols?.controls,{regressionMode:'linear',fitMethod:'ols'});
  console.log('PASS native linear source + owned OLS fit, without importing result values');

  const parameterPath=`analyses/${linearAnalysisId}/parameters.json`;
  await expectRejected(await mutateNative(linearFile,async zip=>{
    const parameters=JSON.parse(await zip.file(parameterPath).async('string'));
    parameters.content.model.constrainLineToFixedPoint=true;
    zip.file(parameterPath,JSON.stringify(parameters));
  }), 'unsupported constrained OLS options');
  await expectRejected(await mutateNative(linearFile,async zip=>{
    zip.remove(parameterPath);
  }), 'missing native analysis recipe');
  await expectRejected(await mutateNative(linearFile,async zip=>{
    const member=`graphs/${linearId}/data.bin`;
    const bytes=Buffer.from(await zip.file(member).async('uint8array'));
    const outer=binary.parseOuter(bytes);
    const record=outer.records.find(r=>r.type===0x8028 && r.size===144);
    assert.ok(record);
    bytes.writeUInt16LE(65535,record.start+10);zip.file(member,bytes);
  }), 'invalid native plot record');
  const nonlinear=await inspectFile(path.join(root,
    '__tests__/fixtures/prism-binary/v10/matched-pzfx/testnew.prism'));
  assert.deepEqual(nonlinear.errors,[]);
  const doseResponse=graph(nonlinear.result,'A127EB19-7B33-449C-B679-454FEE6E0D9C');
  assert.equal(doseResponse?.prismMeta?.supported,true,
    'verified raw-concentration 4PL curves use the existing Scatter regression engine');
  assert.equal(doseResponse?.prismMeta?.graphTypeSource,'verified-native-4pl-recomputed');
  assert.deepEqual(nonlinear.result.prismNativeFitRecipe?.datasetIds,[
    '8A86F10D-90B5-426F-B09A-D792BC48ADC3',
    '206EAA55-5478-4851-8F42-F602C6BAFD60'
  ]);
  assert.equal(nonlinear.result.prismNativeFitRecipe?.xScale,'raw-concentration');
  assert.equal(nonlinear.result.prismNativeFitRecipe?.fittedPlotIds?.length,2);
  assert.equal(nonlinear.result.prismMeta?.partialNativePresentation,false);
  console.log('PASS raw 4PL graph imports source points and recomputes both curves');
  console.log('PASS source-qualified Prism graph recovery contract');
})().catch(e=>{console.error(e);process.exitCode=1});
