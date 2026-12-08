'use strict';

// Root-boundary regression for Prism graph presentation. The independent
// multi-graph files are supplied externally; they are not distributed with
// Graphitix. Without arguments the controlled bundled Box fixture still
// verifies the 313/317-byte native record-family invariant.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const prismBinary = require('../js/shared/prismBinary.js');
const { inspectFile } = require('./prism-semantic-projection-fixtures.cjs');
require('../js/shared/cartesianLayout.js');
const layout = global.Shared.cartesianLayout;

function liftStyleRecordProfile(bytes, suffix = 34){
  const outer = prismBinary.parseOuter(bytes);
  const styles = outer.records.filter(item => item.type === 0x009c && item.size === 313);
  assert.ok(styles.length, 'Controlled native Box graph needs RGBA styles');
  let result = Buffer.from(bytes);
  for(const style of styles.reverse()){
    const end = style.start + style.size;
    const extension = Buffer.alloc(4);
    extension.writeUInt32LE(suffix);
    result = Buffer.concat([result.subarray(0, end), extension, result.subarray(end)]);
    result.writeUInt32LE(317, style.offset + 2);
  }
  assert.ok(prismBinary.parseOuter(result), 'Profile lift must retain a valid record tree');
  return result;
}

async function testValidatedStyleProfile(){
  const fixture = path.join(__dirname, '..', '__tests__', 'fixtures', 'prism-binary',
    'v10', 'controlled', 'individual-baseline-boxplot.prism');
  const JSZip = require('../libs/jszip.min.js');
  const zip = await JSZip.loadAsync(fs.readFileSync(fixture));
  const graphMember = Object.keys(zip.files).find(name => /^graphs\/[^/]+\/data\.bin$/.test(name));
  assert.ok(graphMember, 'Missing controlled Box graph member');
  const baseline = Buffer.from(await zip.file(graphMember).async('uint8array'));
  const original = prismBinary.parseOuter(baseline);
  assert.equal(prismBinary.extractColumnGraphType(original), 'box');
  assert.equal(prismBinary.extractColumnPointMode(original), 'none');
  const expected = prismBinary.extractColumnPointModes(original);
  assert.ok(expected.length && expected.every(item => item.pointsVisible === false));
  const extended = prismBinary.parseOuter(liftStyleRecordProfile(baseline));
  assert.deepEqual(prismBinary.extractColumnPointModes(extended), expected,
    'A validated 317-byte profile must decode the same per-series Box selectors');
  assert.deepEqual(prismBinary.extractBoxWhiskerRules(extended),
    prismBinary.extractBoxWhiskerRules(original), 'Whisker decoding must share the same profile authority');
  assert.equal(prismBinary.extractColumnPointMode(extended), 'none');
  const unverified = prismBinary.parseOuter(liftStyleRecordProfile(baseline, 0));
  assert.equal(prismBinary.extractColumnPointMode(unverified), '',
    'An unknown/unverified native style suffix must not be guessed');
  assert.deepEqual(prismBinary.extractColumnPointModes(unverified), []);
}

async function inspectNativeGraph(file, graphId){
  const { result, errors } = await inspectFile(file, { prismGraphId: graphId });
  assert.deepEqual(errors, [], `${path.basename(file)} / ${graphId}: read errors`);
  assert.equal(result.prismGraphId, graphId, 'Native graph UUID must stay owner-specific');
  return result;
}

async function testIndependentMultiGraphFiles(lineFile, boxFile){
  const sourcesBefore = [lineFile, boxFile].map(file => fs.readFileSync(file));
  const { result: lineDoc, errors: lineErrors } = await inspectFile(lineFile);
  assert.deepEqual(lineErrors, []);
  const lineViews = lineDoc.prismImportViews;
  assert.equal(lineViews.length, 2);
  assert.equal(new Set(lineViews.map(view => view.graphId)).size, 2);
  assert.deepEqual(lineViews.map(view => view.title), ['SP8', 'Slc40a1']);
  const lineFrames = new Map();
  for(const view of lineViews){
    const result = await inspectNativeGraph(lineFile, view.graphId);
    assert.equal(result.prismMeta?.component, 'line');
    const native = global.Shared.tableImport.resolvePrismAxisStyle(result.prismStyle).graphFrame;
    const snapshot = structuredClone(native);
    const editor = layout.resolveEditableFrameLayout(native);
    assert.ok(editor && editor.version === 1);
    assert.deepEqual(native, snapshot, 'Editable projection must not change native provenance');
    lineFrames.set(view.title, { native, editor });
  }
  const first = lineFrames.get('SP8');
  const second = lineFrames.get('Slc40a1');
  assert.ok(first.editor.legendOffset && first.editor.legendOffset.gapX > 0,
    'A frame-bound native legend anchor should be retained');
  assert.ok(second.native.legend.x > second.native.outer.x + second.native.outer.width,
    'The independent Slc40a1 fixture has a stale legend anchor');
  assert.equal(second.editor.legendOffset, null,
    'An anchor outside its own graph must not inflate the editable viewport');
  assert.deepEqual(layout.resolveEditableFrameLayout(JSON.parse(JSON.stringify(second.editor))), second.editor,
    'A reopened owner must preserve its clean normalized legend layout');
  assert.ok(layout.resolveImportedLegendPosition(first.editor,
    {x:0,y:0,width:100,height:100},null));
  assert.equal(layout.resolveImportedLegendPosition(second.editor,
    {x:0,y:0,width:100,height:100},null), null);

  const { result: boxDoc, errors: boxErrors } = await inspectFile(boxFile);
  assert.deepEqual(boxErrors, []);
  assert.equal(boxDoc.prismImportViews.length, 6);
  const boxViews = boxDoc.prismImportViews;
  assert.equal(new Set(boxViews.map(view => view.graphId)).size, 6);
  assert.ok(boxViews.every(view => view.prismMeta.component === 'box'
    && view.prismMeta.graphType === 'box' && view.prismMeta.pointMode === 'none'),
    'Every native Box graph must retain its own hidden-point presentation');
  for(const view of boxViews){
    const result = await inspectNativeGraph(boxFile, view.graphId);
    assert.equal(result.prismMeta.pointMode, 'none');
    assert.equal(result.prismMeta.graphType, 'box');
    assert.ok(result.prismStyle?.seriesPlotTypes?.length > 0);
  }
  assert.ok(sourcesBefore.every((bytes, index) => bytes.equals(fs.readFileSync([lineFile, boxFile][index]))),
    'Inspection and editable projection must not alter either native archive');
}

(async () => {
  await testValidatedStyleProfile();
  const args = process.argv.slice(2);
  if(args.length){
    assert.equal(args.length, 2,
      'Usage: node scripts/test-prism-multigraph-presentation.cjs switching-categories-test2.prism boxplots.prism');
    await testIndependentMultiGraphFiles(...args);
    console.log('PASS two native multi-graph files: owner UUID identity, normalized legend, all six hidden-point Box plots');
  }
  console.log('PASS native Box style profile: 313/317 equivalence; unknown style suffix fails closed');
})().catch(error => { console.error(error); process.exitCode = 1; });
