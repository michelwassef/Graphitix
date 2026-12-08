'use strict';

// Genuine Prism ZIP fixture stripped of editable data-sheet members. The
// native inspection boundary must inventory graphs/analyses without creating
// synthetic observations or entering the editable source-table importer.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Blob } = require('node:buffer');
const JSZip = require('../libs/jszip.min.js');
require('./prism-semantic-projection-fixtures.cjs');
global.DOMParser = new (require('jsdom').JSDOM)().window.DOMParser;

const original = fs.readFileSync(path.join(__dirname, '..', '__tests__', 'fixtures',
  'prism-binary', 'v10', 'matched-pzfx', 'testnew.prism'));

async function open(bytes, inspectOnly = true, selection = {}, name = 'graph-only.prism') {
  const errors = [];
  const file = Object.assign(new Blob([bytes]), { name });
  const result = await global.Shared.tableImport.openFile({ files: [file], dataset: {} }, {
    inspectPrismOnly: inspectOnly, suppressPrismBatch: true,
    renameTab: false, ...selection,
    onError: (error, message) => errors.push(String(error?.message || message))
  });
  return { result, errors };
}

async function makeWithoutSourceData(includeGraphs) {
  const zip = await JSZip.loadAsync(original, { checkCRC32: true });
  const document = JSON.parse(await zip.file('document.json').async('string'));
  const graphIds = document.sheets.graphs.slice();
  document.sheets.data = [];
  zip.remove('data/sheets');
  zip.remove('data/tables');
  zip.remove('data/sets');
  if(!includeGraphs){
    document.sheets.graphs = [];
    zip.remove('graphs');
  }
  zip.file('document.json', JSON.stringify(document));
  return { bytes: await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }),
    graphIds: includeGraphs ? graphIds : [] };
}

async function confirmForeignSourceCannotBecomePartialGraph() {
  const zip = await JSZip.loadAsync(original, { checkCRC32: true });
  const document = JSON.parse(await zip.file('document.json').async('string'));
  const [targetId, foreignId] = document.sheets.graphs;
  const targetPath = `graphs/${targetId}/sheet.json`;
  const target = JSON.parse(await zip.file(targetPath).async('string'));
  const foreign = JSON.parse(await zip.file(`graphs/${foreignId}/sheet.json`).async('string'));
  // Replace one native plot input with a dataset UUID owned by another raw
  // table, retaining the graph's remaining legitimate source occurrences.
  target.inputDataSets[2] = foreign.inputDataSets[0];
  zip.file(targetPath, JSON.stringify(target));
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  const { result, errors } = await open(bytes);
  assert.deepEqual(errors, []);
  const inventory = result.prismNativeGraphInventory.find(item => item.graphId === targetId);
  const views = result.prismImportViews.filter(view => view.graphId === targetId);
  assert.equal(inventory.sourceStatus, 'multi-source');
  assert.equal(inventory.sourceTableOwners.length, 2);
  assert.equal(views.length, 1);
  assert.equal(views[0].prismMeta.supported, false);
  assert.equal(views[0].prismMeta.nativeLineageStatus, 'multi-source');
  assert.deepEqual(views[0].graphDataSetIds, target.inputDataSets);
  console.log('PASS cross-table native graph is inventoried, not truncated to one editable source');
}

async function confirmExplicitSourceIdentity(){
  const initial = await open(original);
  assert.deepEqual(initial.errors, []);
  assert.ok(initial.result.prismTables.length);
  const knownId = initial.result.prismTables[0].id;
  const exact = await open(original, true, {prismTableId:knownId});
  assert.deepEqual(exact.errors, []);
  assert.equal(exact.result.prismTableId, knownId);
  for(const inspectOnly of [true, false]){
    const rejected = await open(original, inspectOnly, {prismTableId:'unknown-native-table'});
    assert.ok(rejected.result === null, 'Explicit unknown modern table must not substitute a different source');
    assert.match(rejected.errors.join(' '), /selected Prism data sheet/i);
  }
  const xml = Buffer.from('<?xml version="1.0"?><GraphPadPrismFile><Table ID="Table0" TableType="OneWay" YFormat="replicates"><Title>Only table</Title><YColumn Subcolumns="1"><Title>A</Title><Subcolumn><d>1</d><d>2</d></Subcolumn></YColumn></Table></GraphPadPrismFile>');
  const valid = await open(xml, true, {prismTableId:'Table0'}, 'controlled.pzfx');
  assert.deepEqual(valid.errors, []);
  assert.equal(valid.result.prismTableId, 'Table0');
  for(const inspectOnly of [true, false]){
    const rejected = await open(xml, inspectOnly, {prismTableId:'unknown-legacy-table'}, 'controlled.pzfx');
    assert.ok(rejected.result === null, 'Explicit unknown legacy table must not substitute a different source');
    assert.match(rejected.errors.join(' '), /selected Prism data sheet/i);
  }
  // Duplicate declarations must not authorize either of two physical
  // occurrences, including the legacy XML ID/positional locator case.
  for(const [kind, description, selectionKey] of [
    ['data', 'data sheet', 'prismTableId'],
    ['graphs', 'graph', 'prismGraphId'],
    ['analyses', 'analysis', null]
  ]){
    const zip = await JSZip.loadAsync(original, {checkCRC32:true});
    const document = JSON.parse(await zip.file('document.json').async('string'));
    const id = document.sheets[kind][0];
    assert.ok(id);
    document.sheets[kind].push(id);
    zip.file('document.json', JSON.stringify(document));
    const duplicate = await zip.generateAsync({type:'uint8array'});
    for(const inspectOnly of [true, false]){
      for(const selection of [{}, ...(selectionKey ? [{[selectionKey]:id}] : [])]){
        const rejected = await open(duplicate, inspectOnly, selection);
        assert.equal(rejected.result, null);
        assert.match(rejected.errors.join(' '), new RegExp(`Prism ${description} identity is ambiguous.*duplicate identity`, 'i'));
      }
    }
  }
  const xmlText = xml.toString();
  const table = xmlText.match(/<Table .*?<\/Table>/)[0];
  const duplicateXml = Buffer.from(xmlText.replace('</GraphPadPrismFile>', table + '</GraphPadPrismFile>'));
  const aliasCollisionXml = Buffer.from(xmlText.replace('</GraphPadPrismFile>', table.replace('ID="Table0"', 'ID="pzfx:0"') + '</GraphPadPrismFile>'));
  require('../js/shared/pzfxTransport.js');
  for(const malformed of [duplicateXml, aliasCollisionXml]){
    assert.throws(() => Shared.pzfxTransport.open(malformed), /Prism data sheet identity is ambiguous.*duplicate identity/i);
    for(const inspectOnly of [true, false]){
      for(const selection of [{}, {prismTableId:'Table0'}]){
        const rejected = await open(malformed, inspectOnly, selection, 'controlled.pzfx');
        assert.equal(rejected.result, null);
        assert.match(rejected.errors.join(' '), /Prism data sheet identity is ambiguous.*duplicate identity/i);
      }
    }
  }
  console.log('PASS missing selections, duplicate declared identities and positional alias collisions fail closed in both transports');
}

async function confirmDeclaredGraphMembership(){
  const zip = await JSZip.loadAsync(original, {checkCRC32:true});
  const document = JSON.parse(await zip.file('document.json').async('string'));
  const orphanId = document.sheets.graphs.pop();
  assert.ok(zip.file('graphs/' + orphanId + '/data.bin'));
  document.uiSettings = {...document.uiSettings, currentSheets:{...document.uiSettings?.currentSheets, graph:orphanId}};
  zip.file('document.json', JSON.stringify(document));
  const bytes = await zip.generateAsync({type:'uint8array'});
  const inspected = await open(bytes);
  assert.deepEqual(inspected.errors, []);
  assert.deepEqual(inspected.result.prismNativeGraphInventory.map(item => item.graphId), document.sheets.graphs);
  assert.ok(!inspected.result.prismImportViews.some(view => view.graphId === orphanId));
  for(const inspectOnly of [true,false]){
    const rejected = await open(bytes, inspectOnly, {prismGraphId:orphanId});
    assert.ok(rejected.result === null);
    assert.match(rejected.errors.join(' '), /selected Prism graph/i);
  }
  // Authentic source, not a modified testnew project.
  const real = fs.readFileSync(path.join(__dirname, '..', '__tests__', 'fixtures',
    'prism-binary', 'v10', 'linked', 'one-table-2-box.prism'));
  const archive = await JSZip.loadAsync(real, {checkCRC32:true});
  const manifest = JSON.parse(await archive.file('document.json').async('string'));
  const physical = Object.keys(archive.files).filter(name => /^graphs\/[^/]+\/data\.bin$/.test(name))
    .map(name => name.split('/')[1]);
  assert.equal(physical.length, 3);
  assert.equal(manifest.sheets.graphs.length, 2);
  const orphan = physical.find(id => !manifest.sheets.graphs.includes(id));
  assert.ok(orphan);
  const actual = await open(real);
  assert.deepEqual(actual.errors, []);
  assert.deepEqual(actual.result.prismNativeGraphInventory.map(item => item.graphId), manifest.sheets.graphs);
  assert.deepEqual(actual.result.prismImportViews.map(item => item.graphId), manifest.sheets.graphs);
  assert.ok(actual.result.prismImportViews.every(item => item.prismMeta.supported));
  for(const inspectOnly of [true, false]){
    const rejected = await open(real, inspectOnly, {prismGraphId:orphan});
    assert.equal(rejected.result, null);
    assert.match(rejected.errors.join(' '), /selected Prism graph/i);
  }
  console.log('PASS synthetic and authentic undeclared physical graph remains outside the navigator and explicit import');
}

(async () => {
  for(const includeGraphs of [true, false]) {
    const { bytes, graphIds } = await makeWithoutSourceData(includeGraphs);
    const { result, errors } = await open(bytes);
    assert.deepEqual(errors, [], 'Inspection must not throw because editable source data is absent');
    assert.ok(result);
    assert.equal(result.prismMeta.supported, false);
    assert.equal(result.prismTableCount, 0);
    assert.deepEqual(result.prismTables, []);
    assert.deepEqual(result.prismNativeTableViews, []);
    assert.equal(result.prismSourceBinding, undefined);
    assert.equal(result.prismGraphBinary, null);
    assert.equal(result.prismStyle, null);
    assert.equal(result.prismGraphAssociation.reason, 'no-source-data-table');
    assert.deepEqual(result.prismNativeGraphInventory.map(item => item.graphId), graphIds);
    const views = result.prismImportViews;
    assert.equal(views.length, graphIds.length || 1);
    assert.ok(views.every(view => view.prismMeta.supported === false
      && /no editable source data sheet/i.test(view.prismMeta.unsupportedReason)));
    assert.deepEqual(views.filter(view => view.graphId).map(view => view.graphId), graphIds);
    assert.ok(result.prismNativeAnalysisDescriptors !== undefined);
    const failed = await open(bytes, false);
    assert.equal(failed.result, null, 'An ungrounded native graph cannot become an editable owner');
    assert.ok(failed.errors.some(message => /Prism data sheet not found/.test(message)));
    console.log('PASS no-source project:', graphIds.length ? 'unsupported native graph inventory' : 'analysis/document-only inventory');
  }
  // Legacy templates have source locators, not modern graph UUIDs.
  const xml = fs.readFileSync(path.join(__dirname, '..', '__tests__', 'fixtures',
    'prism-binary', 'v10', 'notes', 'individual-baseline-notes.pzfx'), 'utf8');
  const graphOnly = xml.replace(/<Table\b[^>]*>[\s\S]*?<\/Table>/g, '')
    .replace(/<TableSequence\b[^>]*>[\s\S]*?<\/TableSequence>/g, '<TableSequence/>');
  for(const [source, expectedGraphs] of [[graphOnly, 1],
    [graphOnly.replace(/<Template\b[^>]*>[\s\S]*?<\/Template>/g, ''), 0]]){
    const bytes = Buffer.from(source);
    const {result, errors} = await open(bytes, true, {}, 'graph-only.pzfx');
    assert.deepEqual(errors, []);
    assert.equal(result.prismTableCount, 0);
    assert.equal(result.prismNativeGraphInventory.length, expectedGraphs);
    assert.equal(result.prismGraphAssociation.reason, 'no-source-data-table');
    assert.equal(result.prismImportViews.length, expectedGraphs || 1);
    assert.ok(result.prismImportViews.every(view => view.prismMeta.supported === false));
    assert.equal(result.prismSourceBinding, undefined);
    const rejected = await open(bytes, false, {}, 'graph-only.pzfx');
    assert.equal(rejected.result, null);
    assert.match(rejected.errors.join(' '), /Prism data sheet not found/);
    for(const selection of [{prismTableId:'unknown'}, {prismGraphId:'unknown'}]){
      const selected = await open(bytes, true, selection, 'graph-only.pzfx');
      assert.equal(selected.result, null);
      assert.match(selected.errors.join(' '), /selected Prism/);
    }
  }
  console.log('PASS source-free PZFX templates and document-only inventory; strict explicit selection');
  // Keep the genuine template, but make its referenced Table0 unavailable.
  // The replacement table remains ordinary data, not a reconstruction of
  // the missing native graph.
  const unrelated = Buffer.from(xml.replace(/ID="Table0"/g, 'ID="UnrelatedTable"')
    .replace(/(<Table\b[^>]*>\s*<Title>)[\s\S]*?(<\/Title>)/, '$1Other data$2'));
  const inspected = await open(unrelated, true, {}, 'unassociated.pzfx');
  assert.deepEqual(inspected.errors, []);
  const inventory = inspected.result.prismNativeGraphInventory;
  assert.equal(inventory.length, 1);
  const views = inspected.result.prismImportViews;
  assert.equal(views.length, 2);
  const unsupported = views.find(view => view.graphId === inventory[0].graphId);
  assert.equal(unsupported.prismMeta.supported, false);
  assert.match(unsupported.prismMeta.unsupportedReason, /cannot be safely matched/);
  const dataOnly = views.find(view => !view.graphId);
  assert.equal(dataOnly.prismMeta.supported, true);
  assert.match(dataOnly.prismMeta.importLimitations.join(' '), /data-only/);
  const rejected = await open(unrelated, false, {prismGraphId:inventory[0].graphId}, 'unassociated.pzfx');
  assert.equal(rejected.result, null);
  assert.match(rejected.errors.join(' '), /selected Prism graph/);
  console.log('PASS unassociated native PZFX graph remains visible in limitations, source remains data-only');
  await confirmForeignSourceCannotBecomePartialGraph();
  await confirmExplicitSourceIdentity();
  await confirmDeclaredGraphMembership();
})().catch(error => { console.error(error); process.exitCode = 1; });
