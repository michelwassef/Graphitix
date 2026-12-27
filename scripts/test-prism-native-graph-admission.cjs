'use strict';
// Production import admission, not a shadow classifier. Prism-authored inputs
// remain untouched; mutations below are synthetic negative controls.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Blob } = require('node:buffer');
const JSZip = require('../libs/jszip.min.js');
const binary = require('../js/shared/prismBinary.js');
const { inspectFile } = require('./prism-semantic-projection-fixtures.cjs');
const root = path.resolve(__dirname, '..');
// Bundled authored fixtures are the permanent CI basis. Optional paths on
// the command line add private/user fixtures without copying them into source.
const fixtures = [
  { path: path.join(root, '__tests__/fixtures/prism-binary/v10/controlled/individual-baseline-bar.prism'), family: 'bar' },
  { path: path.join(root, '__tests__/fixtures/prism-binary/v10/prism-linked.prism'), family: 'strip' },
  { key: 'grouped-bars', path: path.join(root, '__tests__/fixtures/prism-binary/v10/grouped-layout/interleaved-bars.prism'), family: 'bar' },
  { path: path.join(root, '__tests__/fixtures/prism-binary/v10/controlled/line-graph.prism'), family: 'line' },
  ...process.argv.slice(2).map(filename => ({ path: path.resolve(filename) }))
];
const available = entry => fs.existsSync(entry.path);

async function mutateArchive(entry, modify){
  const zip = await JSZip.loadAsync(fs.readFileSync(entry.path));
  const document = JSON.parse(await zip.file('document.json').async('string'));
  const graphId = entry.graphId || document.sheets.graphs[0];
  const member = `graphs/${graphId}/data.bin`;
  const bytes = Buffer.from(await zip.file(member).async('uint8array'));
  const outer = binary.parseOuter(bytes);
  assert.ok(outer);
  await modify({ zip, bytes, outer, member });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'graphitix-prism-admission-'));
  const filename = path.join(dir, 'controlled-native.prism');
  fs.writeFileSync(filename, await zip.generateAsync({type:'nodebuffer'}));
  return {filename, dir, graphId};
}
async function checkMutation(entry, title, modify, reason){
  const probe = await mutateArchive(entry, modify);
  try{
    const { result, errors } = await inspectFile(probe.filename);
    assert.deepEqual(errors, [], `${title}: inspection must preserve the source inventory`);
    const native = result.prismImportViews.filter(view => view.graphId === probe.graphId);
    assert.equal(native.length, 1, `${title}: native graph must have a unique inventory entry`);
    assert.equal(native[0].prismMeta.supported, false, title);
    assert.equal(native[0].prismMeta.component, '', title);
    assert.equal(native[0].prismMeta.graphType, '', title);
    assert.match(native[0].prismMeta.unsupportedReason, reason, title);
    assert.equal(result.prismImportViews.filter(view => !view.graphId).length, 0,
      `${title}: never substitute a default Box for a rejected graph`);
    assert.ok(result.prismNativeTableViews.some(view => view.sheetId === native[0].tableId),
      `${title}: source table remains available read-only`);
    assert.ok(result.prismNativeGraphInventory.some(view => view.graphId === probe.graphId),
      `${title}: original graph UUID retained`);
    if(entry.siblingGraphId){
      const sibling = result.prismImportViews.find(view => view.graphId === entry.siblingGraphId);
      assert.equal(sibling?.prismMeta?.supported, true,
        `${title}: a damaged graph cannot invalidate its independent sibling`);
      assert.equal(sibling.prismMeta.graphType, entry.siblingGraphType,
        `${title}: sibling graph semantics remain untouched`);
    }
    const failures = [];
    const data = fs.readFileSync(probe.filename);
    const rejected = await global.Shared.tableImport.openFile({
      files: [Object.assign(new Blob([data]), { name: 'controlled-native.prism' })],
      dataset: { prismGraphId: probe.graphId }
    }, {
      suppressPrismBatch: true, renameTab: false,
      onRows: rows => ({ rows: rows.length }),
      onError: error => failures.push(error?.message || String(error))
    });
    assert.equal(rejected, null, `${title}: direct import must not create an editable native graph`);
    assert.ok(failures.length, `${title}: direct import must explain rejection`);
    console.log('PASS', title);
  }finally{
    fs.rmSync(probe.dir,{recursive:true,force:true});
  }
}
(async () => {
  for(const entry of fixtures.filter(available)){
    const { result, errors } = await inspectFile(entry.path);
    assert.deepEqual(errors, [], `Fixture must inspect: ${entry.path}`);
    const views = result.prismImportViews.filter(view => view.graphId);
    if(entry.graphs) assert.equal(views.filter(view => view.prismMeta.supported).length, entry.graphs);
    else assert.ok(views.some(view => view.prismMeta.supported
      && (!entry.family || view.prismMeta.graphType === entry.family)), entry.path);
    console.log('PASS native fixture', path.basename(entry.path));
  }
  const column = fixtures[0];
  const grouped = fixtures.find(entry => entry.key === 'grouped-bars');
  const xy = path.join(root, '__tests__/fixtures/prism-binary/v10/controlled/line-graph.prism');
  for(const [kind, entry] of [['Column', column], ['Grouped', grouped], ['XY', {path:xy}]]){
    if(!available(entry)) continue;
    await checkMutation(entry, `${kind}: invalid plot mode`, ({zip,bytes,outer,member}) => {
      const plot = outer.records.find(item => item.type === 0x8028 && item.size === 144);
      assert.ok(plot); bytes.writeUInt16LE(65535, plot.start+10); zip.file(member,bytes);
    }, /no verified source-backed plot records/i);
    await checkMutation(entry, `${kind}: unknown presentation code`, ({zip,bytes,outer,member}) => {
      const plot = outer.records.find(item => item.type === 0x8028 && item.size === 144);
      assert.ok(plot); bytes.writeUInt16LE(65535, plot.start+110); zip.file(member,bytes);
    }, /no verified source-backed plot records/i);
    await checkMutation(entry, `${kind}: missing native graph binary`, ({zip,member}) => {
      zip.remove(member);
    }, /binary is missing or unreadable/i);
  }
  if(available(grouped)){
    await checkMutation(grouped,'Grouped: unknown uncertainty semantics',({zip,bytes,outer,member})=>{
      const plot = outer.records.find(item => item.type === 0x8028 && item.size === 144
        && bytes.readUInt16LE(item.start+110)===5);
      assert.ok(plot);bytes.writeUInt16LE(65535,plot.start+12);zip.file(member,bytes);
    }, /no verified source-backed plot records/i);
    await checkMutation(grouped,'Grouped: contradictory body family',({zip,bytes,outer,member})=>{
      const style=outer.records.find(item => item.type===0x009c && item.size===313);
      assert.ok(style); bytes[style.start+67]=4;bytes[style.start+297]=4;zip.file(member,bytes);
    }, /header and source-backed series bodies|Grouped graph presentation could not be verified/i);
  }
  const box = {
    path: path.join(root, '__tests__/fixtures/prism-binary/v10/controlled/individual-baseline-boxplot.prism')
  };
  if(available(box)){
    const setPercentile = ({zip,bytes,outer,member}, mismatched = false) => {
      const styles = outer.records.filter(item => item.type === 0x009c && item.size === 313);
      assert.ok(styles.length);
      for(const style of styles){
        bytes[style.start + 24] = 2;
        bytes[style.start + 105] = 2;
        bytes[style.start + 125] = 2;
      }
      if(mismatched) bytes[styles[0].start + 105] = 1;
      zip.file(member, bytes);
    };
    // Uniform, verified percentile selectors are now an ordinary readable
    // Box profile. Assert the exact rule, not merely successful admission.
    // Native inverse support remains a separate writer contract.
    const probe = await mutateArchive(box, setPercentile);
    try{
      const { result, errors } = await inspectFile(probe.filename);
      assert.deepEqual(errors, []);
      const views = result.prismImportViews.filter(view => view.graphId === probe.graphId);
      assert.equal(views.length, 1);
      assert.equal(views[0].prismMeta.supported, true);
      assert.equal(views[0].prismMeta.component, 'box');
      assert.equal(views[0].prismMeta.graphType, 'box');
      const imported = await global.Shared.tableImport.openFile({
        files: [Object.assign(new Blob([fs.readFileSync(probe.filename)]), { name: 'controlled-native.prism' })],
        dataset: { prismGraphId: probe.graphId }
      }, {
        suppressPrismBatch: true, renameTab: false,
        onRows: rows => ({ rows: rows.length })
      });
      assert.equal(imported?.prismStyle?.whiskerRule, 'percentile10-90');
      assert.equal(imported.prismMeta.pointMode, 'outliers');
      console.log('PASS Box: verified uniform percentile whiskers');
    }finally{
      fs.rmSync(probe.dir,{recursive:true,force:true});
    }
    await checkMutation(box, 'Box: contradictory percentile whisker mirror',
      context => setPercentile(context, true), /mixed or unverified whisker rules/i);
  }
  // Different graphs within the same project must carry independent
  // admission and rendering decisions, even when a sibling is damaged.
  const multi = {
    path: path.join(root, '__tests__/fixtures/prism-binary/v10/matched-pzfx/testnew.prism'),
    graphId: '1B91AA48-E0AD-407E-879B-0FD326BB4D16',
    siblingGraphId: '4D7F2E0C-CAD6-4DE4-9C9A-30FC74A5F71F',
    siblingGraphType: 'scatter'
  };
  if(available(multi)){
    await checkMutation(multi, 'Multi-graph: missing sibling binary', ({zip,member}) => {
      zip.remove(member);
    }, /binary is missing or unreadable/i);
  }
  const pointFile=process.env.GRAPHITIX_PRISM_COLUMN_POINT_FIXTURE;
  if(pointFile){
    const {result,errors}=await inspectFile(pointFile);
    assert.deepEqual(errors,[]);
    const pointGraphs=[
      ['EB986608-6FE6-4E16-BEDE-B86129444A5D',false],
      ['E0B5D430-B4DB-439E-898F-9C5F60E755F5',true]
    ];
    for(const [graphId,flipAxes] of pointGraphs){
      const entry=result.prismImportViews.find(view=>view.graphId===graphId);
      assert.equal(entry?.prismMeta?.supported,true,JSON.stringify(entry?.prismMeta));
      assert.equal(entry.prismMeta.graphType,'point');
      const imported=await global.Shared.tableImport.openFile({
        files:[Object.assign(new Blob([fs.readFileSync(pointFile)]),{name:'Column.prism'})],dataset:{}
      },{prismGraphId:graphId,suppressPrismBatch:true,renameTab:false,onRows:rows=>({matrix:rows})});
      assert.equal(imported?.prismMeta?.flipAxes,flipAxes);
      assert.deepEqual(imported?.prismStyle?.pointPlot,{summary:'mean-sd',center:'symbol',observations:false,errorMode:'both'});
      assert.ok(imported.matrix.length>3,'retain original observations rather than summary-only data');
      console.log('PASS Column native mean/SD point orientation',flipAxes);
    }
    for(const graphId of ['E4455F2A-1C62-4296-A935-7D42E093BC8E','19F0CECE-ACD8-4FD3-89CE-E50C0BE212FA']){
      assert.equal(result.prismImportViews.find(view=>view.graphId===graphId)?.prismMeta?.supported,false,
        'connected means must not become disconnected Point graphs');
    }
  }
  const groupedPointFile=process.env.GRAPHITIX_PRISM_GROUPED_POINT_FIXTURE;
  if(groupedPointFile){
    const {result,errors}=await inspectFile(groupedPointFile);
    assert.deepEqual(errors,[]);
    for(const [graphId,flipAxes,groupLayout] of [["183620EC-C26A-4A53-964D-1618D7CBA9CD", false, "interleaved"], ["D2A30AE6-75FB-4761-9543-0FB6D51143CF", false, "separated"], ["544A1195-4C9B-4812-B76A-E0527282DA51", true, "interleaved"], ["FE8D4B0C-9237-445D-90B3-B09BAC697525", true, "separated"]]){
      const entry=result.prismImportViews.find(view=>view.graphId===graphId);
      assert.equal(entry?.prismMeta?.supported,true,JSON.stringify(entry?.prismMeta));
      assert.equal(entry.prismMeta.graphType,'point');
      const imported=await global.Shared.tableImport.openFile({
        files:[Object.assign(new Blob([fs.readFileSync(groupedPointFile)]),{name:'Grouped.prism'})],dataset:{}
      },{prismGraphId:graphId,suppressPrismBatch:true,renameTab:false,onRows:rows=>({matrix:rows})});
      assert.equal(imported?.prismMeta?.flipAxes,flipAxes);
      assert.equal(imported.prismStyle.groupLayout,groupLayout);
      assert.deepEqual(imported.prismStyle.pointPlot,{summary:'mean-sd',center:'symbol',observations:false,errorMode:'both'});
      assert.ok(imported.matrix.length>2);
      console.log('PASS Grouped mean/SD point',flipAxes,groupLayout);
    }
    for(const [graphId,flipAxes,connected] of [
      ['3AFE9185-8632-416D-A9D7-EC820D33EF63',false,false],
      ['D8941807-95F0-4DEC-B93A-BED478853BC4',false,true],
      ['077547E7-2227-4461-B3EC-57DC776D9867',true,false],
      ['EA14BB46-C64F-406C-8713-72CB226CF886',true,true]
    ]){
      const entry=result.prismImportViews.find(view=>view.graphId===graphId);
      assert.equal(entry?.prismMeta?.supported,true);
      assert.equal(entry.prismMeta.graphType,'point');
      const imported=await global.Shared.tableImport.openFile({
        files:[Object.assign(new Blob([fs.readFileSync(groupedPointFile)]),{name:'Grouped.prism'})],dataset:{}
      },{prismGraphId:graphId,suppressPrismBatch:true,renameTab:false,onRows:rows=>({matrix:rows})});
      assert.equal(imported.prismMeta.flipAxes,flipAxes);
      assert.equal(imported.prismStyle.groupLayout,'superimposed');
      assert.equal(imported.prismStyle.pointPlot.connectSummaries===true,connected);
    }
  }
  console.log('PASS shared native-graph admission contract');
})().catch(error => {console.error(error);process.exitCode=1;});
