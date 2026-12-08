'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Blob } = require('node:buffer');
const root = path.resolve(__dirname, '..');
global.window = global;
global.Shared = {};
global.JSZip = require('../libs/jszip.min.js');
global.pako = require('../libs/pako.min.js');
global.alert = () => {};
global.FileReader = class {
  readAsArrayBuffer(file){ file.arrayBuffer().then(buffer => this.onload({target: {result:buffer}}), this.onerror); }
};
require('../js/shared/prismBinary.js');
const source = require('../js/shared/prismSourceModel.js');
const analysis = require('../js/shared/prismAnalyses.js');
require('../js/shared/prismDerivedHeatmap.js');
require('../js/shared/tableImport.js');

const fixture = path.join(root, '__tests__/fixtures/prism-binary/v10/matched-pzfx/testnew.prism');
function json(file){ return JSON.parse(file); }
async function run(){
  const original = fs.readFileSync(fixture);
  const zip = await global.JSZip.loadAsync(original);
  const document = json(await zip.file('document.json').async('string'));
  const analysisId = document.sheets.analyses[0];
  assert.ok(analysisId);
  const readJson = async member => {
    if(member.endsWith('/results.json')) throw Error('RESULT JSON MUST NEVER BE DECODED BY THE RUNTIME');
    const entry = zip.file(member);
    return entry ? json(await entry.async('string')) : null;
  };
  const sourceSheets = new Map();
  for(const tableId of document.sheets.data){
    sourceSheets.set(tableId, await readJson(`data/sheets/${tableId}/sheet.json`));
  }
  const index = await source.buildModernIndex({document, readJson, dataSheets: sourceSheets});
  const definitions = await analysis.discover({document, sourceSheets, readJson, index,
    readText: async () => { throw Error('DERIVED CSV MUST NOT BE READ'); }});
  assert.ok(definitions.length > 0);
  const descriptor = definitions.find(def => def.id === analysisId)?.nativeDescriptor;
  assert.ok(descriptor);
  assert.ok(!Object.hasOwn(descriptor, 'results'));
  assert.ok(!Object.hasOwn(index.analysesByUid.get(analysisId), 'results'));
  assert.ok(descriptor.resultViews.every(view => !view.dataCsv));
  const bridge = analysis.createNativeAnalysisBridge(definitions[0]);
  assert.ok(bridge);
  for (const field of ['nativeResultStatus', 'resultFields',
    'resultValueFieldCount', 'resultViewDataCount']) {
    assert.ok(!Object.hasOwn(bridge, field));
  }
  assert.ok(!Object.hasOwn(bridge.nativeDescriptor, 'results'));

  const legacy = {...definitions[0], nativeDescriptor: {
    ...definitions[0].nativeDescriptor,
    results: { content: { rocAuc: 0.999, maliciousCachedStatistic: 123456 } },
    resultViews: [{uid:'old-result',dataCsv:'123,456',matrix:[[123456]],observations:[{r:1}]}]
  }};
  const sanitized = analysis.parameterOnlyDefinition(legacy);
  const persistedBridge = analysis.parameterOnlyBridge({analysisId:'old',analysisClass:'ROC_CURVE',
    nativeDescriptor: legacy.nativeDescriptor,settings: {test:'roc'},sourceContentSignature:'source:1'});
  for(const copy of [sanitized?.nativeDescriptor,persistedBridge?.nativeDescriptor]){
    assert.ok(copy);
    assert.ok(!Object.hasOwn(copy,'results'));
    assert.ok(copy.resultViews.every(view => !Object.hasOwn(view,'dataCsv') && !Object.hasOwn(view,'matrix')));
  }
  assert.equal(analysis.createNativeGraphCurveOverlays, undefined,
    'Native saved result curves must not have an import API');

  const imported = async bytes => await global.Shared.tableImport.openFile({
    files:[Object.assign(new Blob([bytes]),{name:'testnew.prism'})],dataset:{}
  },{inspectPrismOnly:true,suppressPrismBatch:true,prismTableId:document.sheets.data[0],onError:(err,message)=>{throw err||Error(message)}});
  const expected = await imported(original);
  assert.ok(expected);
  const corrupted = await global.JSZip.loadAsync(original);
  corrupted.file(`analyses/${analysisId}/results.json`,JSON.stringify({
    content:{aucTest:{area:999,ci:{lower:-987,upper:123456}},models:{fake:'result'}}
  }));
  // Source observations remain fixed; perturb only genuinely analysis-derived CSV tables.
  const viewIds=new Set();
  for(const member of Object.keys(corrupted.files).filter(name => /^data\/sheets\/[^/]+\/sheet\.json$/.test(name))){
    const sheet=json(await corrupted.file(member).async('string'));
    if(sheet?.table?.format==='view' && sheet.table.uid)viewIds.add(sheet.table.uid);
  }
  for(const uid of viewIds){
    const member=`data/tables/${uid}/data.csv`;
    if(corrupted.file(member))corrupted.file(member,'-999999,999999\n-12345,12345\n');
  }
  const actual = await imported(await corrupted.generateAsync({type:'uint8array'}));
  const lightweight = value => JSON.stringify({
    tableId:value?.prismTableId,
    meta:value?.prismMeta,
    analyses:value?.prismAnalyses,
    bridges:value?.prismNativeAnalysisDescriptors,
    curves:value?.prismNativeCurveOverlays,
    association:value?.prismGraphAssociation
  });
  assert.equal(lightweight(actual),lightweight(expected),
    'Changing native cached results must not change any imported scientific state');
  assert.equal(actual.prismNativeCurveOverlays, undefined,
    'No native result overlay field must cross the import boundary');
  console.log('PASS parameter-only native descriptors, source graph indexing, legacy bridge sanitization, native-result/CSV tamper invariance');
}
run().catch(error => {console.error(error.stack || error);process.exitCode=1;});
