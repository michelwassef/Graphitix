#!/usr/bin/env node
'use strict';
// Authentic, independently Prism-authored categorical presentation corpus.
// Validate both the typed native decoder and the production import projection;
// never infer family, orientation or layout from labels or plot count.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Blob } = require('node:buffer');
const JSZip = require('../libs/jszip.min.js');
const prismBinary = require('../js/shared/prismBinary.js');
const { inspectFile } = require('./prism-semantic-projection-fixtures.cjs');

const dir = path.resolve(__dirname, '..', '__tests__/fixtures/prism-binary/v10/grouped-layout');
const cases = [
  ['interleaved-bars', 'bar', 'interleaved', false, 'none'],
  ['separated-bars', 'bar', 'separated', false, 'none'],
  ['stacked-bars', 'bar', 'stacked', false, 'none'],
  ['interleaved-bars-flipped', 'bar', 'interleaved', true, 'none'],
  ['separated-bars-flipped', 'bar', 'separated', true, 'none'],
  ['stacked-bars-flipped', 'bar', 'stacked', true, 'none'],
  ['interleaved-scatter', 'strip', 'interleaved', false, ''],
  ['separated-scatter', 'strip', 'separated', false, ''],
  ['interleaved-scatter+bars', 'bar', 'interleaved', false, 'overlay'],
  ['separated-scatter+bars', 'bar', 'separated', false, 'overlay']
];

async function firstGraph(source){
  const zip = await JSZip.loadAsync(source, { checkCRC32: true });
  const manifest = JSON.parse(await zip.file('document.json').async('string'));
  assert.equal(manifest.sheets.graphs.length, 1);
  const graphId = manifest.sheets.graphs[0];
  const member = `graphs/${graphId}/data.bin`;
  const bytes = await zip.file(member).async('uint8array');
  const outer = prismBinary.parseOuter(bytes);
  assert.ok(outer);
  return { zip, graphId, member, bytes, outer };
}

async function inspectModified(source){
  const errors = [];
  const file = Object.assign(new Blob([source]), { name: 'controlled-mutated.prism' });
  const result = await global.Shared.tableImport.openFile({ files: [file], dataset: {} }, {
    inspectPrismOnly: true, suppressPrismBatch: true, renameTab: false,
    onError: (error, message) => errors.push(String(error?.message || message))
  });
  assert.deepEqual(errors, []);
  return result;
}

(async () => {
  for (const [name, graphType, groupLayout, flipAxes, pointMode] of cases){
    const sourcePath = path.join(dir, `${name}.prism`);
    const source = fs.readFileSync(sourcePath);
    const { outer, graphId } = await firstGraph(source);
    const native = prismBinary.extractColumnGraphPresentation(outer);
    assert.equal(native?.graphType, graphType, `${name}: native graph family`);
    assert.equal(native?.groupLayout, groupLayout, `${name}: native layout`);
    assert.equal(native?.flipAxes, flipAxes, `${name}: native orientation`);
    if(pointMode) assert.equal(prismBinary.extractColumnPointMode(outer), pointMode);
    const { result, errors } = await inspectFile(sourcePath, { prismSemanticShadow: false });
    assert.deepEqual(errors, [], `${name}: import errors`);
    assert.equal(result?.prismMeta?.supported, true);
    assert.equal(result.prismMeta.component, 'box');
    assert.equal(result.prismMeta.tableFormat, 'grouped');
    assert.equal(result.prismMeta.graphType, graphType);
    assert.equal(result.prismMeta.graphTypeSource, 'pcff-record');
    assert.equal(result.prismMeta.groupLayout, groupLayout);
    assert.equal(result.prismMeta.flipAxes, flipAxes);
    assert.equal(result.prismMeta.pointMode, pointMode);
    assert.equal(result.prismStyle.groupLayout, groupLayout);
    assert.equal(result.prismGraphBinary.columnGroupLayout, groupLayout);
    assert.equal(result.prismGraphBinary.columnFlipAxes, flipAxes);
    assert.equal(result.prismGraphId, graphId);
    assert.equal(result.prismMeta.seriesCount, 2);
    assert.equal(result.prismMeta.replicatesCount, 3);
    assert.equal(result.prismMeta.groupedReplicatesPerGroup, 3);
    assert.equal(result.prismMeta.prismSourceMap.sourceColumns.length, 7);
    const graphView = result.prismImportViews.find(view => view.graphId === graphId);
    assert.equal(graphView?.prismMeta?.supported, true, `${name}: graph selection`);
    assert.equal(graphView.prismMeta.groupLayout, groupLayout, `${name}: preview metadata`);
    assert.equal(graphView.prismMeta.flipAxes, flipAxes, `${name}: preview orientation`);
    assert.equal(graphView.prismMeta.graphType, graphType, `${name}: preview family`);
    assert.equal(result.prismGraphBinary.seriesPlotTypes.length, 2);
  }

  // Controlled cardinality regression based on the independently authored
  // interleaved-bar fixture. Prism can store Grouped values as y_single, with
  // native bar series in presentation 3 (no uncertainty). Other series may
  // retain presentation 5 (summary/error) in the SAME graph. This is a
  // per-series binary contract, not a special-case graph type for y_single.
  const singleSeed = fs.readFileSync(path.join(dir, 'interleaved-bars.prism'));
  const singleGraph = await firstGraph(singleSeed);
  const singlePlotRecords = singleGraph.outer.records.filter(record =>
    record.type === 0x8028 && record.size === 144);
  assert.equal(singlePlotRecords.length, 2);
  const asSingleValue = Buffer.from(singleGraph.bytes);
  const firstPlot = singlePlotRecords[0];
  asSingleValue.writeUInt16LE(3, firstPlot.start + 110);
  asSingleValue.writeUInt16LE(0, firstPlot.start + 12);
  const mixed = prismBinary.parseOuter(asSingleValue);
  assert.equal(prismBinary.extractColumnGraphPresentation(mixed)?.graphType, 'bar');
  assert.equal(prismBinary.extractColumnPointMode(mixed), 'none');

  const allWithoutErrors = Buffer.from(singleGraph.bytes);
  for(const plot of singlePlotRecords){
    allWithoutErrors.writeUInt16LE(3, plot.start + 110);
    allWithoutErrors.writeUInt16LE(0, plot.start + 12);
  }
  const noErrorBar = prismBinary.parseOuter(allWithoutErrors);
  assert.equal(prismBinary.extractColumnGraphPresentation(noErrorBar)?.graphType, 'bar');
  assert.equal(prismBinary.extractColumnPointMode(noErrorBar), 'none');

  // Independently Prism-authored Grouped y_single bars also use a distinct
  // no-summary native encodings: mode 1, presentation 3, draw 8 or 10, flags 0x0801,
  // with the center/summary bytes indicating none. Draw 8 on its own is NOT
  // bar-family evidence: these flags also occur in other graph families.
  // Derive controlled probes in memory from the native Grouped fixture;
  // keep user-supplied comparison projects out of the distributed test tree.
  const withNoSummaryBar = (source, plot) => {
    source.writeUInt16LE(3, plot.start + 110);
    source.writeUInt16LE(0, plot.start + 12);
    source.writeUInt16LE(8, plot.start + 58);
    source.writeUInt16LE(0x0801, plot.start + 112);
    source[plot.start + 14] = 2;
    source[plot.start + 19] = 1;
  };
  const noSummaryBars = Buffer.from(singleGraph.bytes);
  singlePlotRecords.forEach(plot => withNoSummaryBar(noSummaryBars, plot));
  const noSummaryNative = prismBinary.parseOuter(noSummaryBars);
  assert.equal(prismBinary.extractColumnGraphPresentation(noSummaryNative)?.graphType, 'bar');
  assert.equal(prismBinary.extractColumnPointMode(noSummaryNative), 'none');

  const mixedNoSummary = Buffer.from(singleGraph.bytes);
  withNoSummaryBar(mixedNoSummary, firstPlot);
  const mixedNative = prismBinary.parseOuter(mixedNoSummary);
  assert.equal(prismBinary.extractColumnGraphPresentation(mixedNative)?.graphType, 'bar');
  assert.equal(prismBinary.extractColumnPointMode(mixedNative), 'none');

  // BinCount projects use an additional native no-summary drawing code 10.
  // The validated Bar family, arrangement and summary fields must also match.
  const binCountBars = Buffer.from(noSummaryBars);
  singlePlotRecords.forEach(plot => binCountBars.writeUInt16LE(10, plot.start + 58));
  assert.equal(prismBinary.extractColumnGraphPresentation(prismBinary.parseOuter(binCountBars))?.graphType, 'bar');
  assert.equal(prismBinary.extractColumnPointMode(prismBinary.parseOuter(binCountBars)), 'none');
  const mixedDrawCodes = Buffer.from(noSummaryBars);
  mixedDrawCodes.writeUInt16LE(10, firstPlot.start + 58);
  assert.equal(prismBinary.extractColumnGraphPresentation(prismBinary.parseOuter(mixedDrawCodes))?.graphType, 'bar');

  for(const [name, mutate] of [
    ['missing no-summary presentation flags', bytes => bytes.writeUInt16LE(0, firstPlot.start + 112)],
    ['contradictory center selector', bytes => { bytes[firstPlot.start + 14] = 0; }],
    ['contradictory summary selector', bytes => { bytes[firstPlot.start + 19] = 0; }],
    ['nonzero uncertainty', bytes => bytes.writeUInt16LE(1, firstPlot.start + 12)],
    ['unknown drawing mode', bytes => bytes.writeUInt16LE(11, firstPlot.start + 58)]
  ]){
    const corrupt = Buffer.from(mixedNoSummary);
    mutate(corrupt);
    assert.equal(prismBinary.extractColumnGraphPresentation(prismBinary.parseOuter(corrupt)), null, name);
  }
  // A draw-10 record is still rejected if its corroborating evidence conflicts.
  for(const mutate of [
    bytes => bytes.writeUInt16LE(0, firstPlot.start + 112),
    bytes => bytes.writeUInt16LE(1, firstPlot.start + 12),
    bytes => { bytes[firstPlot.start + 14] = 0; },
    bytes => { bytes[firstPlot.start + 19] = 0; }
  ]){
    const corrupt = Buffer.from(binCountBars);
    mutate(corrupt);
    assert.equal(prismBinary.extractColumnGraphPresentation(prismBinary.parseOuter(corrupt)), null);
  }
  // A Strip body with otherwise identical native plot flags must not be
  // misread as a point-overlay bar graph. Draw 8 has no validated combined
  // point+bar meaning, even when the individual Bar record is recognized.
  const contradictedBody = Buffer.from(noSummaryBars);
  for(const style of singleGraph.outer.records.filter(record => record.type === 0x009c && record.size === 313)){
    contradictedBody[style.start + 67] = 3;
    contradictedBody[style.start + 297] = 3;
  }
  assert.equal(prismBinary.extractColumnGraphPresentation(prismBinary.parseOuter(contradictedBody)), null);
  const contradictedBinCount = Buffer.from(binCountBars);
  for(const style of singleGraph.outer.records.filter(record => record.type === 0x009c && record.size === 313)){
    contradictedBinCount[style.start + 67] = 3;
    contradictedBinCount[style.start + 297] = 3;
  }
  assert.equal(prismBinary.extractColumnGraphPresentation(prismBinary.parseOuter(contradictedBinCount)), null);

  // Import admission uses the same decoded presentation as the graph/point
  // controls; it must not silently fall back to a different Grouped subtype.
  const noSummaryArchive = await JSZip.loadAsync(singleSeed);
  noSummaryArchive.file(singleGraph.member, noSummaryBars);
  const noSummaryInspection = await inspectModified(await noSummaryArchive.generateAsync({ type: 'nodebuffer' }));
  assert.equal(noSummaryInspection?.prismMeta?.supported, true);
  assert.equal(noSummaryInspection.prismMeta.graphType, 'bar');
  assert.equal(noSummaryInspection.prismMeta.pointMode, 'none');
  assert.equal(noSummaryInspection.prismMeta.groupLayout, 'interleaved');
  noSummaryArchive.file(singleGraph.member, binCountBars);
  const binCountInspection = await inspectModified(await noSummaryArchive.generateAsync({ type: 'nodebuffer' }));
  assert.equal(binCountInspection.prismMeta.supported, true);
  assert.equal(binCountInspection.prismMeta.graphType, 'bar');
  assert.equal(binCountInspection.prismMeta.pointMode, 'none');

  // Negative controls retain the same verified bar family and arrangement:
  // unsupported presentation 3 with nonzero uncertainty, or scatter-only
  // draw flags, must not get accepted as an ordinary bar summary.
  for(const [label, mutate] of [
    ['uncertainty contradicts single-value bar', bytes => bytes.writeUInt16LE(1, firstPlot.start + 12)],
    ['incompatible bar draw flags', bytes => bytes.writeUInt16LE(8, firstPlot.start + 58)],
    ['unrecognized summary subtype', bytes => bytes.writeUInt16LE(6, firstPlot.start + 110)]
  ]){
    const invalid = Buffer.from(asSingleValue);
    mutate(invalid);
    assert.equal(prismBinary.extractColumnGraphPresentation(prismBinary.parseOuter(invalid)), null, label);
  }

  // Convert the source table too, including its native dataset subcolumns:
  // no fictional/duplicated replicates are inserted into the editable model.
  // Keep this derived fixture synthetic and generated in memory (rather than
  // distributing the user's private, independently authored comparison pair).
  const synthetic = await JSZip.loadAsync(singleSeed);
  const dataSheetPath = Object.keys(synthetic.files).find(name =>
    /^data\/sheets\/[^/]+\/sheet\.json$/.test(name));
  assert.ok(dataSheetPath);
  const sheet = JSON.parse(await synthetic.file(dataSheetPath).async('string'));
  assert.equal(sheet.table.format, 'grouped');
  assert.equal(sheet.table.dataFormat, 'y_replicates');
  const replicateCount = sheet.table.replicatesCount;
  assert.equal(replicateCount, 3);
  sheet.table.dataFormat = 'y_single';
  delete sheet.table.replicatesCount;
  synthetic.file(dataSheetPath, JSON.stringify(sheet));
  for(const id of sheet.table.dataSets){
    const member = `data/sets/${id}.json`;
    const series = JSON.parse(await synthetic.file(member).async('string'));
    const firstReplicate = series['replicate ranges']?.[0]?.replicate || series.replicates?.[0];
    assert.ok(firstReplicate);
    series.format = 'y_single';
    series.replicates = [firstReplicate];
    delete series['replicate ranges'];
    synthetic.file(member, JSON.stringify(series));
  }
  const tableDir = `data/tables/${sheet.table.uid}`;
  const csv = await synthetic.file(`${tableDir}/data.csv`).async('string');
  const csvRows = csv.trimEnd().split(/\r?\n/).map(row => row.split(','));
  assert.ok(csvRows.every(row => row.length === 1 + sheet.table.dataSets.length * replicateCount));
  synthetic.file(`${tableDir}/data.csv`, csvRows.map(row => [row[0],
    ...sheet.table.dataSets.map((_, index) => row[1 + index * replicateCount])].join(',')).join('\n') + '\n');
  const content = JSON.parse(await synthetic.file(`${tableDir}/content.json`).async('string'));
  content.numberOfColumns = 1 + sheet.table.dataSets.length;
  synthetic.file(`${tableDir}/content.json`, JSON.stringify(content));
  synthetic.file(singleGraph.member, asSingleValue);
  const syntheticBytes = await synthetic.generateAsync({ type: 'nodebuffer' });
  const singleInspection = await inspectModified(syntheticBytes);
  assert.equal(singleInspection.prismMeta.supported, true);
  assert.equal(singleInspection.prismMeta.component, 'box');
  assert.equal(singleInspection.prismMeta.graphType, 'bar');
  assert.equal(singleInspection.prismMeta.pointMode, 'none');
  assert.equal(singleInspection.prismMeta.tableFormat, 'grouped');
  assert.equal(singleInspection.prismMeta.dataFormat, 'y_single');
  assert.equal(singleInspection.prismMeta.replicatesCount, 1);
  assert.equal(singleInspection.prismMeta.prismSourceMap.sourceColumns.length,
    content.numberOfColumns);
  assert.deepEqual(singleInspection.prismMeta.prismSourceMap.dataRows,
    [{ sourceRow: null, replicateIndex: 0 }]);
  const readErrors = [];
  const imported = await global.Shared.tableImport.openFile({
    files: [Object.assign(new Blob([syntheticBytes]), { name: 'synthetic-single-grouped.prism' })], dataset: {}
  }, {
    suppressPrismBatch: true, renameTab: false,
    onRows: rows => ({ importedRows: rows }),
    onError: (error, message) => readErrors.push(String(error?.message || message))
  });
  assert.deepEqual(readErrors, []);
  assert.equal(imported.prismMeta.graphType, 'bar');
  assert.equal(imported.prismMeta.pointMode, 'none');
  assert.equal(imported.importedRows.length, 3);
  assert.equal(imported.importedRows[2].length,
    sheet.table.dataSets.length * csvRows.length);
  assert.deepEqual(imported.importedRows[2], [23, 24, 21, 67, 29, 65].map(String));

  // A separate genuine Prism fixture with THREE source-backed series:
  // the resolver must not depend on a fixed two-series plot count.
  const threePath = path.resolve(__dirname, '..', '__tests__/fixtures/prism-binary/v10/controlled/grouped-individual.prism');
  const { result: three, errors: threeErrors } = await inspectFile(threePath,
    { prismSemanticShadow: false });
  assert.deepEqual(threeErrors, []);
  assert.equal(three.prismMeta.graphType, 'strip');
  assert.equal(three.prismMeta.groupLayout, 'interleaved');
  assert.equal(three.prismMeta.seriesCount, 3);

  // Native graph authority is compositional: header, plotted source family,
  // drawing mode and orientation are independently required. A corrupt or
  // unsupported combination cannot be represented by Graphitix defaults.
  const seed = fs.readFileSync(path.join(dir, 'stacked-bars-flipped.prism'));
  const { zip, member, bytes, outer } = await firstGraph(seed);
  const plots = outer.records.filter(record => record.type === 0x8028 && record.size === 144);
  const styles = outer.records.filter(record => record.type === 0x009c && record.size === 313);
  const header = outer.records.find(record => record.type === 0x0013 && record.size === 48);
  assert.equal(plots.length, 2);
  assert.equal(styles.length, 2);
  assert.ok(header);
  const mutations = [
    { name: 'unknown arrangement', mutate: data => data.writeUInt16LE(99, header.start + 42) },
    { name: 'mismatched family', mutate: data => {
      data[styles[0].start + 67] = 3; data[styles[0].start + 297] = 3;
    } },
    { name: 'point-only series in bars', mutate: data => data.writeUInt16LE(3, plots[0].start + 110) },
    { name: 'mixed orientation flags', mutate: data => data[plots[0].start + 59] &= 0x7f },
    { name: 'unsupported stacked scatter', mutate: data => {
      for(const style of styles){ data[style.start + 67] = 3; data[style.start + 297] = 3; }
    } }
  ];
  for(const { name, mutate } of mutations){
    const changed = Buffer.from(bytes);
    mutate(changed);
    assert.equal(prismBinary.extractColumnGraphPresentation(prismBinary.parseOuter(changed)), null,
      `${name}: unsupported native combination`);
    // Use the actual Prism table importer, not a test-only decoder or a
    // synthetic editable graph. It must retain a read-only/unsupported view.
    const modifiedZip = await JSZip.loadAsync(seed);
    modifiedZip.file(member, changed);
    const result = await inspectModified(await modifiedZip.generateAsync({ type: 'uint8array' }));
    assert.equal(result.prismMeta.supported, false, `${name}: import fail-closed`);
    const view = result.prismImportViews.find(item => item.graphId);
    assert.equal(view?.prismMeta?.supported, false, `${name}: source graph is unsupported`);
    assert.match(result.prismMeta.unsupportedReason, /Grouped graph presentation/);
  }
  const graphId = (await firstGraph(seed)).graphId;
  const graphMember = `graphs/${graphId}/sheet.json`;
  const graph = JSON.parse(await zip.file(graphMember).async('string'));
  const originalInputs = graph.inputDataSets.slice();
  for(const [name, inputs] of [
    ['missing JSON', null],
    ['conflicting order', originalInputs.slice().reverse()],
    ['dropped input', originalInputs.slice(0, 1)]
  ]){
    const copy = await JSZip.loadAsync(seed);
    const entry = { ...graph };
    if(inputs === null) delete entry.inputDataSets;
    else entry.inputDataSets = inputs;
    copy.file(graphMember, JSON.stringify(entry));
    const result = await inspectModified(await copy.generateAsync({ type: 'uint8array' }));
    const view = result.prismImportViews.find(item => item.graphId === graphId);
    assert.equal(view?.prismMeta?.supported, inputs === null, name);
    if(inputs === null) assert.deepEqual(view.viewDataSetIds, originalInputs);
    else{
      const errors = [];
      const file = Object.assign(new Blob([await copy.generateAsync({ type: 'uint8array' })]),
        { name: 'conflicting-inputs.prism' });
      const rejected = await global.Shared.tableImport.openFile({ files: [file], dataset: {} }, {
        prismGraphId: graphId, prismTableId: view.tableId,
        suppressPrismBatch: true, renameTab: false,
        onRows: () => { throw new Error('A rejected graph must not populate the table'); },
        onError: error => errors.push(error?.message)
      });
      assert.equal(rejected, null, name);
      assert.match(errors[0], /conflicting dataset references/i, name);
    }
  }
  const overlaySeed = fs.readFileSync(path.join(dir, 'separated-scatter+bars.prism'));
  const overlay = await firstGraph(overlaySeed);
  for(const plotStyle of overlay.outer.records.filter(record => record.type === 0x009c && record.size === 313)){
    overlay.bytes[plotStyle.start + 15] &= ~0x10;
  }
  overlay.zip.file(overlay.member, overlay.bytes);
  const pointsView = await inspectModified(await overlay.zip.generateAsync({ type: 'uint8array' }));
  assert.equal(pointsView.prismMeta.graphType, 'strip');
  assert.equal(pointsView.prismMeta.groupLayout, 'separated');
  assert.equal(pointsView.prismStyle.columnSummary, 'mean-sd');
  // Optional authentic Atlas witnesses: plain bars retain nonzero dormant
  // symbol settings. These must not enable an ordinary point overlay.
  const atlas = process.argv[2];
  if(atlas){
    for(const seedName of ['user-column-animals', 'portfolio-grouped-graph-spacing', 'user-multiple-graph-types-merged']){
      const filename = path.join(atlas, 'seeds', seedName, 'baseline.prism');
      const { result, errors } = await inspectFile(filename);
      assert.deepEqual(errors, [], seedName);
      const views = result.prismImportViews.filter(view => view.graphId
        && /^\*?(Column|Grouped) animals\b/i.test(view.title));
      assert.equal(views.length, 13, seedName);
      for(const view of views){
        assert.equal(view.prismMeta.supported, true, view.title);
        assert.equal(view.prismMeta.graphType, 'bar', view.title);
        assert.equal(view.prismMeta.pointMode, 'none', view.title);
      }
    }
    console.log('PASS 39 authentic Atlas plain-bar views: dormant symbol settings do not enable point overlays');
  }
  console.log(`PASS grouped Prism semantic presentation: ${cases.length} genuine graph variants, binary input recovery, conflicting input controls, and native presentation corruptions`);
})().catch(error => { console.error(error); process.exitCode = 1; });
