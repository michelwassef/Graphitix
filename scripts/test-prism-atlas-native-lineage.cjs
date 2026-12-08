'use strict';

// Independent Prism-authored fixture corpus; no fixture bytes or saved Prism
// statistical values are shipped with Graphitix or fed to its stats engines.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const Zip = require('../libs/jszip.min.js');
const pako = require('../libs/pako.min.js');
const binary = require('../js/shared/prismBinary.js');
const sourceModel = require('../js/shared/prismSourceModel.js');
const prismAnalyses = require('../js/shared/prismAnalyses.js');
const { inspectFile } = require('./prism-semantic-projection-fixtures.cjs');

const atlas = path.resolve(process.argv[2] || '');
if(process.argv.length < 3){
  console.error('Usage: node scripts/test-prism-atlas-native-lineage.cjs PATH_TO_EXTRACTED_ATLAS');
  process.exit(2);
}

async function projects(dir){
  const roots = await fs.readdir(dir, { withFileTypes: true });
  const entries = [];
  for(const root of roots){
    if(!root.isDirectory()) continue;
    for(const name of await fs.readdir(path.join(dir, root.name))){
      if(name.toLowerCase().endsWith('.prism')) entries.push(path.join(dir, root.name, name));
    }
  }
  return entries.sort();
}

async function buildNativeIndex(zip, document, preloadAllResultSheets){
  const names = Object.keys(zip.files).filter(name => /^data\/sheets\/[^/]+\/sheet\.json$/.test(name));
  const readJson = async name => {
    const entry = zip.file(name);
    return entry ? JSON.parse(await entry.async('string')) : null;
  };
  return sourceModel.buildModernIndex({
    document, readJson,
    additionalDataSheetIds: preloadAllResultSheets ? names.map(name => name.split('/')[2]) : [],
    readBinaryInfo: async (_graph, id) => {
      const entry = zip.file(`graphs/${id}/data.bin`);
      return entry ? binary.inspect(await entry.async('uint8array'), bytes => pako.inflate(bytes)) : null;
    }
  });
}

async function main(){
  const filenames = await projects(atlas);
  assert.equal(filenames.length, 11, 'Expected eleven independent Prism projects');
  const rows = [];
  const statuses = new Map();
  let unsupported = 0, imported = 0, rainbow = 0, plots = 0;
  let derivedGraphs = 0, mixedGraphs = 0, graphCount = 0, analyses = 0;
  let changedInputsInvalidated = 0, verifiedNativePlotBindings = 0;
  let safelyRecomputedTransforms = 0;
  for(const filename of filenames){
    const zip = await Zip.loadAsync(await fs.readFile(filename), { checkCRC32: true });
    const document = JSON.parse(await zip.file('document.json').async('string'));
    const index = await buildNativeIndex(zip, document, true);
    assert.deepEqual(index.errors, [], `Source index diagnostics for ${filename}`);
    const alternate = await buildNativeIndex(zip, document, false);
    assert.deepEqual(alternate.errors, [], `Non-preloaded index diagnostics for ${filename}`);
    const inspected = await inspectFile(filename);
    assert.deepEqual(inspected.errors, [], `Production importer errors for ${filename}`);
    const actual = inspected.result;
    const inventory = actual.prismNativeGraphInventory || [];
    const views = actual.prismImportViews || [];
    assert.equal(inventory.length, document.sheets.graphs.length, 'Native inventory coverage');
    assert.equal(new Set(inventory.map(entry => entry.graphId)).size, inventory.length, 'Unique graph UUIDs');
    assert.equal(views.length, document.sheets.graphs.length, 'Every graph visible in import plan');
    assert.equal(new Set(views.map(entry => entry.graphId)).size, views.length, 'No duplicate or fabricated graph');
    for(const graphId of document.sheets.graphs){
      const expected = sourceModel.resolveGraphLineage(index, graphId);
      const unpreloaded = sourceModel.resolveGraphLineage(alternate, graphId);
      assert.deepEqual(expected, unpreloaded, 'Eager result-sheet preload must preserve UUID lineage');
      assert.equal(expected.sourceTableOwners.length, 1, 'One unique upstream source table');
      assert.equal(expected.diagnostics.length, 0, 'No guessed or unresolved analysis input');
      const inv = inventory.find(item => item.graphId === graphId);
      const view = views.find(item => item.graphId === graphId);
      assert.ok(inv && view, 'Missing graph inventory/plan entry');
      assert.equal(inv.sourceStatus, expected.status);
      assert.deepEqual(inv.sourceTableOwners, expected.sourceTableOwners);
      assert.deepEqual(inv.analysisUids, expected.analysisUids);
      assert.deepEqual(inv.inputDatasetUids, expected.inputs.map(input => input.datasetUid));
      assert.equal(inv.analysisResultsMode, 'native-reference-only');
      assert.ok(Number.isInteger(inv.plotCount) && inv.plotCount >= 1, 'Native plot count missing');
      assert.equal(new Set(inv.plotIds).size, inv.plotIds.length, 'Plot instance IDs must be distinct');
      const nativePlots = sourceModel.resolveGraphPlotOccurrences(index, graphId);
      assert.equal(nativePlots.status, 'complete', 'Every independently Prism-authored occurrence must be bound');
      assert.equal(inv.plotBindingStatus, 'complete');
      assert.equal(inv.plots.length, nativePlots.occurrences.length);
      // Controlled negative case, NOT an independently Prism-authored graph:
      // a forged PCFF fenID must not be bound to an otherwise valid table.
      if(graphCount === 1 && nativePlots.occurrences.length){
        const nativeGraph = index.graphsByUidOrLocator.get(graphId);
        const forgedGraph = { ...nativeGraph, binaryInfo: {
          ...nativeGraph.binaryInfo,
          plotOccurrences: nativeGraph.binaryInfo.plotOccurrences.map((item, i) =>
            i === 0 ? { ...item, nativeDataSetId: -42 } : item)
        }};
        const forgedIndex = { ...index, graphsByUidOrLocator: new Map(index.graphsByUidOrLocator) };
        forgedIndex.graphsByUidOrLocator.set(graphId, forgedGraph);
        forgedIndex.graphsByUidOrLocator.set(nativeGraph.uid, forgedGraph);
        const rejected = sourceModel.resolveGraphPlotOccurrences(forgedIndex, graphId);
        assert.equal(rejected.status, 'partial');
        assert.equal(rejected.occurrences[0].status, 'unresolved');
        assert.equal(rejected.occurrences[0].datasetUid, null);
        assert.ok(rejected.diagnostics.some(d => d.code === 'native-plot-fen-id-conflict'));
      }
      assert.deepEqual(inv.plots.map(item => item.datasetUid),
        nativePlots.occurrences.map(item => item.datasetUid));
      for(const occurrence of nativePlots.occurrences){
        assert.equal(occurrence.status, 'native-id-verified', 'Native ID/FenID agreement required');
        assert.ok(occurrence.datasetUid, 'No fabricated plot source identity');
        assert.equal(occurrence.nativeDataSetId, occurrence.nativeFenId);
        verifiedNativePlotBindings++;
      }
      plots += inv.plotCount;
      graphCount += 1;
      statuses.set(expected.status, (statuses.get(expected.status) || 0) + 1);
      if(expected.status === 'analysis-derived'){
        derivedGraphs += 1;
        assert.equal(expected.analysisUids.length, 2, 'Transform + regression UUID chain');
        const verified = prismAnalyses.planNativeXTransformGraph(index, graphId);
        assert.ok(verified, 'Prism authored derived graph must have a source-bound transformation');
        assert.equal(view.prismMeta.supported, true, 'Recomputed transformed observations are supported');
        assert.equal(view.prismMeta.partialNativePresentation, true, 'Native fit overlays must remain excluded');
        assert.equal(view.prismMeta.component, 'scatter');
        assert.equal(verified.transformAnalysisId, expected.analysisUids[0]);
        assert.equal(verified.omittedAnalysisIds.length, 1);
        assert.equal(verified.observedPlotIds.length, 2);
        assert.equal(verified.omittedPlotIds.length, 2);
        assert.deepEqual(view.graphDataSetIds, verified.observedResultDatasetIds);
        assert.deepEqual(view.graphPlotIds, verified.observedPlotIds);
        assert.deepEqual(view.viewDataSetIds, verified.observedSourceDatasetIds);
        assert.match(view.prismMeta.unsupportedOverlayReason, /fit/i);
        safelyRecomputedTransforms++;
        assert.equal(view.prismMeta.nativeLineageStatus, 'analysis-derived');
        assert.deepEqual(view.prismMeta.nativeAnalysisUids, expected.analysisUids);
        // A change in any original observation must invalidate the native
        // analysis chain and the graph that references its derived output.
        const datasetUid = expected.inputs[0].sourceDatasetUids[0];
        assert.ok(datasetUid, 'Missing original source observation UUID');
        const impact = sourceModel.dependencyImpact(index, { datasetIds: [datasetUid] });
        assert.ok(impact.graphIds.includes(graphId), 'Derived graph not invalidated after source edit');
        for(const analysisUid of expected.analysisUids){
          assert.ok(impact.analysisIds.includes(analysisUid), 'Analysis chain not invalidated');
        }
        changedInputsInvalidated += 1;
      }
      if(expected.status === 'mixed-source-derived') mixedGraphs += 1;
      if(view.prismMeta.supported === false){
        unsupported += 1;
        assert.match(view.prismMeta.unsupportedReason, /not yet|not been|not representable|does not support/i);
      }else{
        imported += 1;
      }
      if(filename.includes('rainbow-individual-values')
        || (filename.includes('multiple-graph-types-merged') && String(view.title).includes('Data 1')
          && inv.nativeFamily === 'strip')){
        assert.equal(view.prismMeta.graphType, 'strip', 'Prism categorical dot/mean graph');
        rainbow += 1;
      }
      rows.push({ project: path.relative(atlas, filename), graphId,
        nativeFamily: inv.nativeFamily, nativePlotCount: inv.plotCount,
        sourceStatus: inv.sourceStatus, analysisDepth: inv.analysisUids.length,
        supported: view.prismMeta.supported !== false });
    }
    analyses += document.sheets.analyses?.length || 0;
  }
  assert.equal(graphCount, 44);
  assert.equal(verifiedNativePlotBindings, 149);

  assert.equal(analyses, 9);
  assert.equal(imported, 42);
  assert.equal(unsupported, 2);
  assert.equal(rainbow, 2);
  assert.equal(derivedGraphs, 2);
  assert.equal(mixedGraphs, 1);
  assert.equal(changedInputsInvalidated, 2);
  assert.equal(statuses.get('source'), 41);
  assert.equal(statuses.get('analysis-derived'), 2);
  assert.equal(statuses.get('mixed-source-derived'), 1);
  const report = { projects: filenames.length, nativeGraphs: graphCount,
    nativePlotOccurrences: plots, verifiedNativePlotBindings,
    imported, explicitUnsupported: unsupported,
    statusCounts: Object.fromEntries(statuses), independentlyPrismAuthoredCategoricalReclassifications: rainbow,
    fullyLinkedDerivedTwoAnalysisChains: derivedGraphs,
    dependencyInvalidationProofs: changedInputsInvalidated,
    safelyRecomputedXTransformGraphs: safelyRecomputedTransforms,
    plotAndOwnershipProof: 'native UUID/verified PCFF vector records',
    statisticalResultsUsedAsComputations: false,
    nativePrismSaveReopenCertified: false,
    renderedPixelOracleValidated: false };
  console.log(JSON.stringify(report, null, 2));
  if(process.env.GRAPHITIX_ATLAS_EVIDENCE_OUTPUT){
    await fs.writeFile(process.env.GRAPHITIX_ATLAS_EVIDENCE_OUTPUT,
      JSON.stringify({ report, graphs: rows }, null, 2) + '\n');
  }
}
main().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
