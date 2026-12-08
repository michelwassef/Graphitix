'use strict';

// Five Prism-authored XY graph variants of the same raw replicate table.
// Exercise the shipping decoder, source/table projection and Line model rather
// than duplicating the file parser or computing fabricated summary values.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { inspectFile } = require('./prism-semantic-projection-fixtures.cjs');
const prismBinary = require('../js/shared/prismBinary.js');
require('../js/shared/dataTransforms.js');
require('../js/shared/workspaceToolbar.js');
require('../js/components/line.js');
const line = global.Components.line.__testHooks;
const JSZip = require('../libs/jszip.min.js');

const variants = [
  { name: 'points-errorbars.prism', component: 'scatter', presentation: 'mean-sd', connected: false, individualConnection: null },
  { name: 'points-errorbars-connectingline.prism', component: 'line', presentation: 'mean-sd', connected: true, individualConnection: null },
  // The unconnected native plot retains its dormant connection target.
  // Scatter admission is controlled by connectLines, not by this target.
  { name: 'points-individual-replicates.prism', component: 'scatter', presentation: 'individual', connected: false, individualConnection: 'means' },
  { name: 'points-individual-replicates-connected.prism', component: 'line', presentation: 'individual', connected: true, individualConnection: 'replicates' },
  { name: 'points-individual-replicates-means-connected.prism', component: 'line', presentation: 'individual', connected: true, individualConnection: 'means' }
];

function lineOptions(meta, display, datasetIds){
  return {
    replicates: meta.replicatesCount,
    uncertaintyDisplay: display,
    prismDatasetPresentation: meta.prismDatasetPresentation,
    prismDatasetIds: datasetIds
  };
}

function observationRange(model){
  return { xMin: model.xMinRaw, xMax: model.xMaxRaw, yMin: model.yMinRaw, yMax: model.yMaxRaw };
}

async function inspectVariant(fixture, expected){
  const { result: inspected, errors } = await inspectFile(fixture);
  assert.deepEqual(errors, [], `${expected.name}: native inspect error`);
  assert.equal(inspected.prismMeta.component, expected.component, `${expected.name}: incorrect graph family`);
  assert.equal(inspected.prismMeta.graphType, expected.component);
  assert.equal(inspected.prismMeta.graphTypeSource, 'series-connections');
  assert.equal(inspected.prismImportViews.length, 1);
  assert.equal(inspected.prismImportViews[0].prismMeta.component, expected.component);
  assert.equal(inspected.prismMeta.replicatesCount, 3);
  assert.equal(inspected.prismMeta.seriesCount, 2);
  const records = inspected.prismMeta.prismDatasetPresentation;
  assert.equal(records.length, 2);
  for(const record of records){
    assert.equal(record.xyPresentation, expected.presentation);
    assert.equal(record.connectLines, expected.connected);
    assert.equal(record.individualConnection ?? null, expected.individualConnection);
    assert.ok(record.sourceId && record.plotObjectId != null);
  }
  assert.deepEqual(JSON.parse(JSON.stringify(records)), records,
    'Source-identified presentation records must remain portable');
  let matrix = null;
  const { result, errors: projectionErrors } = await inspectFile(fixture, {
    inspectPrismOnly: false,
    componentKey: expected.component,
    onRows(rows){ matrix = rows; return { count: rows.length }; }
  });
  assert.deepEqual(projectionErrors, [], `${expected.name}: editable projection errors`);
  assert.equal(result.prismMeta.component, expected.component);
  assert.ok(matrix && matrix.length > 2, 'Raw source observations must be present');
  assert.deepEqual(result.prismMeta.prismDatasetPresentation.map(item => item.individualConnection ?? null),
    [expected.individualConnection, expected.individualConnection]);
  return { inspected, result, matrix };
}

async function assertNativeTypedSubtype(connected, meanConnected){
  const files = await Promise.all([connected, meanConnected].map(file => JSZip.loadAsync(fs.readFileSync(file))));
  const bytes = await Promise.all(files.map(async zip => {
    const member = Object.keys(zip.files).find(name => /^graphs\/[^/]+\/data\.bin$/.test(name));
    assert.ok(member);
    return Buffer.from(await zip.file(member).async('uint8array'));
  }));
  function receipt(buffer){
    const outer = prismBinary.parseOuter(buffer);
    assert.ok(outer);
    return prismBinary.extractSeriesPlotModes(outer);
  }
  const replicateModes = receipt(bytes[0]);
  const meansModes = receipt(bytes[1]);
  assert.ok(replicateModes.every(mode => mode.xyIndividualConnection === 'replicates'));
  assert.ok(meansModes.every(mode => mode.xyIndividualConnection === 'means'));
  // Native graph-header tuples differ across Prism projects even when the
  // per-series connection target is identical. Neither an unfamiliar graph
  // template ID nor its ordering must change a validated series receipt.
  const invalid = Buffer.from(bytes[1]);
  const native = prismBinary.parseOuter(invalid);
  const header = native.records.find(record => record.type === 0x0013 && record.size === 48);
  assert.ok(header);
  invalid.writeUInt16LE(999, header.start + 42);
  invalid.writeUInt16LE(888, header.start + 26);
  assert.ok(receipt(invalid).every(mode => mode.xyIndividualConnection === 'means'));
  const invalidStyle = Buffer.from(bytes[1]);
  const styleOuter = prismBinary.parseOuter(invalidStyle);
  const plotStyles = styleOuter.records.filter(record => record.type === 0x009c && record.size === 313);
  assert.equal(plotStyles.length, 2);
  invalidStyle[plotStyles[0].start + 12] = 9;
  assert.equal(receipt(invalidStyle).filter(mode => mode.xyIndividualConnection === 'means').length, 1);
  const contradictoryStyle = Buffer.from(bytes[1]);
  contradictoryStyle[plotStyles[0].start + 8] = 0;
  assert.equal(receipt(contradictoryStyle).filter(mode => mode.xyIndividualConnection === 'means').length, 1);
  const disconnectedPlot = Buffer.from(bytes[1]);
  const plot = styleOuter.records.find(record => record.type === 0x8028 && record.size === 144);
  assert.ok(plot);
  disconnectedPlot[plot.start + 64] = 0;
  assert.equal(receipt(disconnectedPlot).filter(mode => mode.xyIndividualConnection === 'means').length, 1);
  const nonXYStyle = Buffer.from(bytes[1]);
  nonXYStyle[plotStyles[0].start + 67] = 4;
  nonXYStyle[plotStyles[0].start + 297] = 4;
  assert.equal(receipt(nonXYStyle).filter(mode => mode.xyIndividualConnection === 'means').length, 1);
}

async function assertMultiGraphConnectionProjection(filename){
  const archive = await JSZip.loadAsync(fs.readFileSync(filename));
  const members = Object.keys(archive.files).filter(name => /^graphs\/[^/]+\/data\.bin$/.test(name));
  assert.equal(members.length, 3, 'Expected three separate Prism-authored graphs');
  const expected = new Map([
    ['Foxa1', { presentation: 'individual', connection: 'means', replicates: 2 }],
    ['Nr2f1', { presentation: 'individual', connection: 'means', replicates: 2 }],
    ['LUMA', { presentation: 'mean', connection: null, replicates: 1 }]
  ]);
  const graphNames = new Set();
  const sourceIdsByGraph = new Map();
  const sourceBytes = fs.readFileSync(filename);
  for(const member of members){
    const sheet = JSON.parse(await archive.file(member.replace('data.bin', 'sheet.json')).async('string'));
    const graphName = sheet.title;
    const spec = expected.get(graphName);
    assert.ok(spec && !graphNames.has(graphName), `Unexpected or duplicated graph: ${graphName}`);
    graphNames.add(graphName);
    const binary = Buffer.from(await archive.file(member).async('uint8array'));
    const outer = prismBinary.parseOuter(binary);
    assert.ok(outer);
    const modes = prismBinary.extractSeriesPlotModes(outer);
    assert.equal(modes.length, 2);
    for(const mode of modes){
      assert.equal(mode.xyPresentation, spec.presentation, `${graphName}: native observation mode`);
      assert.equal(mode.xyIndividualConnection ?? null, spec.connection, `${graphName}: native connection target`);
    }
    const { result, errors } = await inspectFile(filename, { prismGraphId: sheet.uid });
    assert.deepEqual(errors, [], `${graphName}: Prism import errors`);
    assert.equal(result.prismGraphId, sheet.uid);
    assert.equal(result.prismMeta.component, 'line');
    assert.equal(result.prismMeta.replicatesCount, spec.replicates);
    assert.equal(result.prismMeta.prismDatasetPresentation.length, 2);
    for(const record of result.prismMeta.prismDatasetPresentation){
      assert.equal(record.xyPresentation, spec.presentation);
      assert.equal(record.individualConnection ?? null, spec.connection);
      assert.equal(record.connectLines, true);
      assert.ok(record.sourceId && record.plotObjectId != null);
    }
    const sourceIds = result.prismMeta.prismDatasetPresentation.map(item => item.sourceId);
    assert.deepEqual(new Set(sourceIds).size, 2);
    sourceIdsByGraph.set(graphName, sourceIds);
    let matrix = null;
    const projected = await inspectFile(filename, {
      inspectPrismOnly: false, componentKey: 'line', prismGraphId: sheet.uid,
      onRows(rows){ matrix = rows; return { count: rows.length }; }
    });
    assert.deepEqual(projected.errors, [], `${graphName}: editable projection errors`);
    assert.ok(matrix && matrix.length >= 3);
    const model = line.build2dSeriesDataModel(matrix,
      lineOptions(projected.result.prismMeta, 'source', projected.result.prismSourceBinding.viewDatasetIds));
    assert.ok(model.ok, `${graphName}: Line model should build`);
    if(spec.connection){
      assert.ok(model.seriesWithData.every(series => series.individualValues
        && series.individualConnection === 'means'));
      const range = observationRange(model);
      for(const series of model.seriesWithData){
        const rawMarkers = line.projectIndividualDisplayPoints(series.points, spec.replicates, range).filter(Boolean);
        const meanPath = line.projectMeanConnectionPoints(series.points, range).filter(Boolean);
        assert.ok(rawMarkers.length > meanPath.length,
          `${graphName}: show raw replicates, join group means`);
      }
    }else{
      assert.ok(model.seriesWithData.every(series => !series.individualValues),
        'Mean-only LUMA must not inherit the connection mode of sibling graphs');
    }
  }
  assert.deepEqual(graphNames, new Set(expected.keys()));
  const graphSources = [...sourceIdsByGraph.values()].flat();
  assert.equal(new Set(graphSources).size, 6,
    'Native presentation must be keyed to each graph-owned source, not shared across graphs');
  assert.ok(sourceBytes.equals(fs.readFileSync(filename)), 'Prism fixture must not be mutated');
}

// Import must never turn an unverified native XY connection topology into
// Line's legacy connected-replicates fallback. Exercise the real ZIP/source
// boundary with intentionally corrupted copies of a Prism-authored fixture.
// These mutations are synthetic negative controls, not Prism-authored graphs.
async function assertUnknownNativeConnectionRejected(fixture, { synthesizeIndividual = false } = {}){
  const sourceBytes = fs.readFileSync(fixture);
  const zip = await JSZip.loadAsync(sourceBytes);
  const member = Object.keys(zip.files).find(name => /^graphs\/[^/]+\/data\.bin$/.test(name));
  assert.ok(member, 'Expected a native graph binary');
  const original = Buffer.from(await zip.file(member).async('uint8array'));
  const outer = prismBinary.parseOuter(original);
  const styles = outer.records.filter(record => record.type === 0x009c && record.size === 313);
  const plots = outer.records.filter(record => record.type === 0x8028 && record.size === 144);
  assert.ok(styles.length >= 2 && plots.length >= 2);
  // The bundled fixture is a genuine mean-connected XY Line graph. Enable
  // its individual-observation flag only in memory to make a synthetic
  // negative control that can run in CI without user-supplied Prism files.
  // This manufactured variant is never counted as Prism-authored evidence.
  if(synthesizeIndividual){
    for(const plot of plots) original[plot.start + 58] |= 0x10;
    const parsed = prismBinary.parseOuter(original);
    assert.ok(prismBinary.extractSeriesPlotModes(parsed).every(plot =>
      plot.individualValues && plot.xyIndividualConnection === 'means'));
  }
  const changes = [
    { label: 'invalid connection target', reason: /connection target could not be verified/i,
      mutate(bytes){ bytes[styles[0].start + 12] = 9; } },
    { label: 'contradictory connection enablement', reason: /connection target could not be verified/i,
      mutate(bytes){ bytes[styles[0].start + 8] = 0; } },
    { label: 'invalid connection byte', reason: /incomplete or contradictory per-series connection/i,
      mutate(bytes){ bytes[plots[0].start + 64] = 9; } },
    { label: 'unsupported native plot mode', reason: /no verified source-backed plot records/i,
      mutate(bytes){ for(const plot of plots) bytes[plot.start + 10] = 99; } },
    { label: 'categorical series code in XY style', reason: /connection target could not be verified/i,
      mutate(bytes){ bytes[styles[0].start + 67] = 4; bytes[styles[0].start + 297] = 4; } }
  ];
  const { Blob } = require('node:buffer');
  for(const change of changes){
    const bytes = Buffer.from(original);
    change.mutate(bytes);
    const variant = await JSZip.loadAsync(sourceBytes);
    variant.file(member, bytes);
    const archive = await variant.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
    const errors = [];
    const file = Object.assign(new Blob([archive]), { name: 'invalid-native-connection.prism' });
    const result = await global.Shared.tableImport.openFile({ files: [file], dataset: {} }, {
      inspectPrismOnly: true, suppressPrismBatch: true, renameTab: false,
      onError(error){ errors.push(error?.message || String(error)); }
    });
    assert.deepEqual(errors, [], `${change.label}: native inventory must remain inspectable`);
    assert.ok(result, `${change.label}: native inspection result expected`);
    assert.equal(result.prismMeta.supported, false, `${change.label}: graph must not be editable`);
    assert.match(result.prismMeta.unsupportedReason, change.reason, change.label);
    assert.ok(result.prismTables?.length, `${change.label}: raw source table retained`);
    assert.ok(result.prismImportViews?.some(view => view.graphId === result.prismGraphId
      && view.prismMeta.supported === false),
      `${change.label}: the selected native graph must reject ambiguous presentation`);
  }
  assert.ok(sourceBytes.equals(fs.readFileSync(fixture)), 'Prism-authored fixture must remain untouched');
}

function assertLocalLineModes(){
  const matrix = [
    ['X', 'A Rep 1', 'A Rep 2'], [1, 2, 10], [2, '', 12], [3, 8, 14]
  ];
  const options = mode => ({ replicates: 2, uncertaintyDisplay: mode });
  const grouped = line.build2dSeriesDataModel(matrix, options('individual-means'));
  const connected = line.build2dSeriesDataModel(matrix, options('individual'));
  assert.ok(grouped.ok && connected.ok);
  assert.equal(grouped.seriesWithData[0].individualConnection, 'means');
  assert.equal(connected.seriesWithData[0].individualConnection, 'replicates');
  assert.deepEqual(grouped.seriesWithData[0].points, connected.seriesWithData[0].points);
  const values = grouped.seriesWithData[0].points;
  assert.deepEqual(values.map(point => point.y), [6, 12, 11]);
  const range = observationRange(grouped);
  assert.deepEqual(line.projectIndividualDisplayPoints(values, 2, range).map(p => p && [p.x, p.y]),
    [[1, 2], null, [3, 8], null, [1, 10], [2, 12], [3, 14]]);
  assert.deepEqual(line.projectMeanConnectionPoints(values, range).map(p => p && [p.x,p.y]),
    [[1, 6], [2, 12], [3, 11]]);
  assert.equal(line.sanitizeUncertaintyDisplay('individual-means'), 'individual-means');
  assert.equal(line.resolveIndividualConnection('individual-means', 'mean-sd', null), 'means');
  assert.equal(line.resolveIndividualConnection('individual', 'individual', 'means'), 'replicates');
  // Individual means is local presentation state; Prism source modes remain
  // attached to their source identities and belong to the owning tab.
  const nativeRecords = [{ sourceId: 'A', xyPresentation: 'individual',
    individualConnection: 'means', connectLines: true }];
  const source = { replicates: 2, uncertaintyDisplay: 'source', prismDatasetIds: ['A'],
    prismDatasetPresentation: nativeRecords };
  const otherTab = { ...structuredClone(source), uncertaintyDisplay: 'individual' };
  const reopened = JSON.parse(JSON.stringify(source));
  assert.equal(line.build2dSeriesDataModel(matrix, source).seriesWithData[0].individualConnection, 'means');
  assert.equal(line.build2dSeriesDataModel(matrix, otherTab).seriesWithData[0].individualConnection, 'replicates');
  assert.equal(line.build2dSeriesDataModel(matrix, reopened).seriesWithData[0].individualConnection, 'means');
  assert.equal(source.uncertaintyDisplay, 'source');
  const importedSession = {
    tabId: 'independent-prism-graph-a',
    state: {
      prismDatasetPresentation: [{ sourceId: 'A', xyPresentation: 'mean-sd', connectLines: true,
        uncertaintyVisible: true }],
      prismDatasetIds: ['A'],
      prismXYPresentation: ['mean-sd'],
      prismXYSourcePresentation: ['mean-sd'],
      prismXYUncertaintyVisible: [true]
    }
  };
  const sibling = structuredClone(importedSession);
  sibling.tabId = 'independent-prism-graph-b';
  // Explicit Line display selection becomes ordinary owner state and carries
  // its native individual connection target with it.
  // Suppress only the workspace-persistence adapter: this isolated Node
  // fixture has no mounted tab registry. All state transitions still run.
  const lifecycle = global.Shared.componentLifecycle;
  const originalPersist = lifecycle.persistOwnedUserState;
  try{
    lifecycle.persistOwnedUserState = () => {};
    line.setPrismPresentationForDisplay('bars', importedSession);
    line.setPrismPresentationForDisplay('individual-means', importedSession);
  }finally{
    lifecycle.persistOwnedUserState = originalPersist;
  }
  assert.equal(importedSession.state.prismDatasetPresentation[0].xyPresentation, 'individual');
  assert.equal(importedSession.state.prismDatasetPresentation[0].individualConnection, 'means');
  assert.deepEqual(importedSession.state.prismXYPresentation, ['individual']);
  assert.deepEqual(sibling.state.prismDatasetPresentation[0], {
    sourceId: 'A', xyPresentation: 'mean-sd', connectLines: true, uncertaintyVisible: true
  });
  // A mean can be outside the visible/log domain even if an individual value
  // is within it. Connection points must obey the same clip/log rules.
  assert.deepEqual(line.projectMeanConnectionPoints(values,
    { xMin:1, xMax:3, yMin:10, yMax:14 }).map(p => p && p.y), [null, 12, 11]);
}

async function main(){
  const originalDebug = console.debug;
  console.debug = () => {};
  try{
    assertLocalLineModes();
    await assertUnknownNativeConnectionRejected(path.join(__dirname, '..',
      '__tests__', 'fixtures', 'prism-binary', 'v10', 'saveback', 'line-native-saveas.prism'),
      { synthesizeIndividual: true });
    const input = process.argv.slice(2);
    assert.ok([0, 1, variants.length, variants.length + 1].includes(input.length),
      'Supply five original XY variants, the three-graph experiment alone, or all six paths.');
    if(input.length === 0){
      console.log('PASS local Line modes: connected means/replicates, gaps, clipping, independent owner and reopen state');
      console.log('Native graph probes require the original Prism file paths.');
      return;
    }
    const extra = input.length === 1 || input.length === variants.length + 1
      ? path.resolve(input[input.length - 1]) : null;
    if(extra){
      await assertMultiGraphConnectionProjection(extra);
      console.log('PASS three native experiment graphs: Foxa1/Nr2f1 means connected, LUMA mean-only, source isolation');
      if(input.length === 1) return;
    }
    const paths = input.slice(0, variants.length).map(filename => path.resolve(filename));
    const originalBytes = paths.map(file => fs.readFileSync(file));
    const imported = [];
    for(let index = 0; index < variants.length; index += 1){
      imported.push(await inspectVariant(paths[index], variants[index]));
    }
    await assertNativeTypedSubtype(paths[3], paths[4]);
    await assertUnknownNativeConnectionRejected(paths[4]);
    // All five are Prism-authored presentation changes of the same source
    // observations. Neither graph type nor visual selection may alter Y data.
    assert.deepEqual(imported[0].matrix, imported[2].matrix);
    assert.deepEqual(imported[1].matrix, imported[3].matrix);
    assert.deepEqual(imported[3].matrix, imported[4].matrix);
    const means = imported[4], replicates = imported[3], errorbars = imported[1];
    const ids = means.result.prismSourceBinding.viewDatasetIds;
    assert.deepEqual(ids, replicates.result.prismSourceBinding.viewDatasetIds);
    const meansModel = line.build2dSeriesDataModel(means.matrix, lineOptions(means.result.prismMeta, 'source', ids));
    const replicateModel = line.build2dSeriesDataModel(replicates.matrix, lineOptions(replicates.result.prismMeta, 'source', ids));
    assert.ok(meansModel.ok && replicateModel.ok);
    assert.deepEqual(meansModel.seriesWithData.map(entry => entry.individualConnection), ['means', 'means']);
    assert.deepEqual(replicateModel.seriesWithData.map(entry => entry.individualConnection), ['replicates', 'replicates']);
    const range = observationRange(meansModel);
    for(let index = 0; index < meansModel.seriesWithData.length; index += 1){
      const raw = meansModel.seriesWithData[index];
      const linked = replicateModel.seriesWithData[index];
      assert.equal(raw.individualValues, true);
      assert.deepEqual(raw.points, linked.points, 'The two connection modes must use exactly the same observations');
      const markers = line.projectIndividualDisplayPoints(raw.points, 3, range).filter(Boolean);
      const meanPath = line.projectMeanConnectionPoints(raw.points, range).filter(Boolean);
      assert.ok(markers.length > meanPath.length, 'Markers must show individual values, not summary replacements');
      for(const [pointIndex, point] of raw.points.entries()){
        if(!point) continue;
        const valid = point.replicateSlots.filter(Number.isFinite);
        assert.ok(Math.abs(point.y - valid.reduce((a, b) => a + b, 0) / valid.length) < 1e-10);
        assert.equal(meanPath[pointIndex].y, point.y);
      }
    }
    const localMeans = line.build2dSeriesDataModel(errorbars.matrix,
      lineOptions(errorbars.result.prismMeta, 'individual-means', errorbars.result.prismSourceBinding.viewDatasetIds));
    assert.ok(localMeans.seriesWithData.every(entry => entry.individualValues && entry.individualConnection === 'means'));
    const defaultErrorBars = line.build2dSeriesDataModel(errorbars.matrix,
      lineOptions(errorbars.result.prismMeta, 'source', errorbars.result.prismSourceBinding.viewDatasetIds));
    assert.ok(defaultErrorBars.seriesWithData.every(entry => !entry.individualValues && entry.uncertaintyDisplay === 'bars'));
    assert.equal(line.sanitizeUncertaintyDisplay('individual-means'), 'individual-means');
    assert.equal(line.resolveIndividualConnection('individual-means', 'mean-sd', null), 'means');
    assert.equal(line.resolveIndividualConnection('individual', 'individual', 'means'), 'replicates');
    // Regression: source modes and local display settings must be owned per
    // graph. Reopen from JSON must not promote another owner's presentation.
    const ownerA = JSON.parse(JSON.stringify(lineOptions(means.result.prismMeta, 'source', ids)));
    const ownerB = JSON.parse(JSON.stringify({ ...ownerA, uncertaintyDisplay: 'individual' }));
    const ownerC = JSON.parse(JSON.stringify({ ...ownerA, uncertaintyDisplay: 'individual-means' }));
    assert.deepEqual(line.build2dSeriesDataModel(means.matrix, ownerA).seriesWithData.map(s => s.individualConnection), ['means','means']);
    assert.deepEqual(line.build2dSeriesDataModel(means.matrix, ownerB).seriesWithData.map(s => s.individualConnection), ['replicates','replicates']);
    assert.deepEqual(line.build2dSeriesDataModel(means.matrix, ownerC).seriesWithData.map(s => s.individualConnection), ['means','means']);
    assert.equal(ownerA.uncertaintyDisplay, 'source');
    assert.equal(originalBytes.every((buffer,index) => buffer.equals(fs.readFileSync(paths[index]))), true,
      'Import/inspection must never mutate the native inputs');
    console.log('PASS all five native XY variants: component/type detection, per-series connection semantics, source fidelity');
    console.log('PASS Line individual observations + connected means, missing values, local control, tab isolation, JSON reopen');
    console.log('PASS header-independence, contradictory native evidence and full-ZIP unsupported routing');
  }finally{ console.debug = originalDebug; }
}
main().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
