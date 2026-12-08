'use strict';

// Source-authored graph identity and summary-scope contract. Independently
// authored native files are supplied externally; no Prism input is redistributed.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const Zip = require('../libs/jszip.min.js');
const { inspectFile } = require('./prism-semantic-projection-fixtures.cjs');

async function run(){
  if(!process.argv[2]) throw new Error('Usage: node scripts/test-prism-atlas-summary-scope.cjs ATLAS_DIRECTORY');
  const atlas = path.resolve(process.argv[2]);
  const cases = [
    ['rainbow-individual-values/rainbow-individual-values.prism', null],
    ['multiple-graph-types-merged/multiple-graph-types-merged.prism', '7CCAE06B-868F-4259-AFE0-8C6C5512FCE0']
  ];
  const results = [];
  for(const [relative, nativeGraphId] of cases){
    const file = path.join(atlas, relative);
    const zip = await Zip.loadAsync(await fs.readFile(file), { checkCRC32: true });
    const document = JSON.parse(await zip.file('document.json').async('string'));
    assert.ok(document.sheets.graphs.length);
    const listing = await inspectFile(file);
    assert.deepEqual(listing.errors, []);
    const eligible = listing.result.prismImportViews.filter(view =>
      view.prismMeta?.graphType === 'strip' && view.prismMeta?.tableFormat === 'grouped'
      && view.prismMeta?.dataFormat === 'y_single' && (!nativeGraphId || view.graphId === nativeGraphId));
    assert.equal(eligible.length, 1, `${relative}: one native Strip graph`);
    const graphId = eligible[0].graphId;
    assert.ok(document.sheets.graphs.includes(graphId), 'Graph UID must originate in native project');
    const selected = await inspectFile(file, { prismGraphId: graphId });
    assert.deepEqual(selected.errors, []);
    assert.equal(selected.result.prismGraphId, graphId);
    assert.equal(selected.result.prismMeta?.graphType, 'strip');
    assert.equal(selected.result.prismStyle?.columnSummary, 'mean-point');
    assert.deepEqual(selected.result.prismMeta?.prismGraphPresentation, {
      version: 1, kind: 'grouped-category-summary',
      summaryScope: 'category', nativeSummary: 'mean-point'
    });
    assert.equal(selected.result.prismMeta?.replicatesCount, 1);
    assert.equal(selected.result.prismMeta?.groupLabels?.length, 5);
    assert.equal(selected.result.prismMeta?.conditionLabels?.length, 4);
    assert.equal(selected.result.prismMeta?.prismSourceMap?.sourceColumns?.length, 6,
      'Raw source-cell coordinates must remain available for original observations');
    assert.ok(!('statisticalResults' in selected.result.prismMeta));
    results.push({ project: relative, graphId, scope: 'category', originalObservations: 20 });
  }
  // Contrasting independent native family: the same grouped y_single physical
  // table format has bar body codes, never summary overlays.
  const bar = await inspectFile(path.join(atlas, 'column-animals', 'column-animals.prism'));
  assert.deepEqual(bar.errors, []);
  for(const view of bar.result.prismImportViews){
    assert.notEqual(view.prismMeta?.prismGraphPresentation?.kind, 'grouped-category-summary');
  }
  const groupedBar = bar.result.prismImportViews.find(view =>
    view.prismMeta?.graphType === 'bar' && view.prismMeta?.tableFormat === 'grouped');
  assert.ok(groupedBar, 'Native Prism grouped-bar negative control is required');
  const preservedBar = await inspectFile(path.join(atlas, 'column-animals', 'column-animals.prism'),
    { prismGraphId: groupedBar.graphId });
  assert.deepEqual(preservedBar.errors, []);
  assert.equal(preservedBar.result.prismMeta?.graphType, 'bar');
  assert.notEqual(preservedBar.result.prismMeta?.prismGraphPresentation?.kind,
    'grouped-category-summary', 'Bars must never inherit individual-value summary scope');
  console.log(JSON.stringify({ status: 'PASS', independentProjectCount: cases.length + 1,
    rainbowGraphOccurrences: results.length, nativeGroupedBarNegativeControl: true,
    sourceResultsImportedAsComputed: false, scopes: results }, null, 2));
}
run().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
