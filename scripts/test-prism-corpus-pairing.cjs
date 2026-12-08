'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { compareLineGroupIdentity, hasPzfxXmlContent, mapNativeExports, matchNativeExportToGraph,
  nativeCommands, projectGraph, compareNativeTextStyles, absentNativeSeriesColors,
  resolveGraphMatches, matchApplicationReceipt, isCompleteCapture } = require('./audit-prism-import-corpus.cjs');

const capturedTab = { captureStatus: 'captured', captureSource: 'graphitix-png-download' };
const completedProject = { status: 'captured', importCompletion: 'project-transaction', tabs: [capturedTab] };
assert.equal(isCompleteCapture(completedProject), true);
assert.equal(isCompleteCapture({ status: 'captured', tabs: [capturedTab] }), false);
assert.equal(isCompleteCapture({ ...completedProject, tabs: [] }), false);
assert.equal(isCompleteCapture({ ...completedProject, failedImports: ['rollback'] }), false);
assert.equal(isCompleteCapture({ ...completedProject, tabs: [capturedTab, { captureStatus: 'activation-failed' }] }), false);
console.log('PASS resume requires a completed project transaction and all PNG captures');

function graph(key, sheet, title, x, y) {
  return { key, labels: { sheet, title, x, y } };
}

function verify(name, actual, expectedKey, expectedMethod) {
  assert.deepEqual(actual.candidates.map(candidate => candidate.key), expectedKey);
  assert.equal(actual.method, expectedMethod);
  console.log(`PASS ${name}`);
}

assert.equal(hasPzfxXmlContent(Buffer.from('<?xml version="1.0"?><GraphPadPrismFile/>')), true);
console.log('PASS UTF-8 PZFX content detection');
const utf16LeXml = Buffer.from('\uFEFF<?xml version="1.0"?><GraphPadPrismFile/>', 'utf16le');
assert.equal(hasPzfxXmlContent(utf16LeXml), true);
console.log('PASS UTF-16 little-endian PZFX content detection');
const utf16BeXml = Buffer.from(utf16LeXml);
utf16BeXml.swap16();
assert.equal(hasPzfxXmlContent(utf16BeXml), true);
console.log('PASS UTF-16 big-endian PZFX content detection');
assert.equal(hasPzfxXmlContent(Buffer.from('PCFFGRA4')), false);
console.log('PASS binary PZF content mismatch detection');

const duplicateSheetGraphs = [
  graph('g001', 'Figure', 'Figure A', 'time', 'response'),
  graph('g002', 'Figure', 'Figure B', 'time', 'response')
];

verify('unknown native sheet name is never guessed by parser order',
  matchNativeExportToGraph(duplicateSheetGraphs, { sheetName: 'Other' }), [], 'sheet-name');
verify('duplicate native sheet names remain explicitly ambiguous',
  matchNativeExportToGraph(duplicateSheetGraphs, { sheetName: 'Figure' }), ['g001', 'g002'], 'sheet-name');
verify('unique native sheet name maps even when graph labels repeat',
  matchNativeExportToGraph([graph('g003', 'Unique', 'same', 'x', 'y'),
    graph('g004', 'Other', 'same', 'x', 'y')], { sheetName: 'Unique' }), ['g003'], 'sheet-name');
verify('missing native sheet name remains unresolved',
  matchNativeExportToGraph([graph('g007', '', 'Figure B', 'time', 'response')], { sheetName: '' }),
  [], 'sheet-name-missing');
const sanitizedGraph = { ...graph('g008', 'Cleaned data: Brain/plasma', '', '', ''), ordinal: 2 };
verify('file-safe Prism sheet spelling is confirmed by ordinal',
  matchNativeExportToGraph([sanitizedGraph], { sheetName: 'Cleaned data_ Brain_plasma', ordinal: 2 }),
  ['g008'], 'file-safe-sheet-name-and-ordinal');
verify('file-safe spelling alone cannot override a different ordinal',
  matchNativeExportToGraph([sanitizedGraph], { sheetName: 'Cleaned data_ Brain_plasma', ordinal: 1 }),
  [], 'sheet-name');

const tableOnlyProject = { format: 'pzfx', graphs: [graph('g001', 'RefRat', 'RefRat', 'x', 'y')] };
const tableOnlyTab = { tableId: 'table-1', tableTitle: 'RefRat', graphAssociation: { status: 'rejected' } };
assert.deepEqual(resolveGraphMatches(tableOnlyProject, tableOnlyTab),
  { matches: [], method: 'table-only-fallback' });
console.log('PASS table-only fallback never counts as native graph coverage');
const ownerGraph = { graphId: 'one', sourceAssociation: { status: 'matched', tableId: 'Table1' } };
const ownerProject = { format: 'pzfx', graphs: [ownerGraph] };
assert.deepEqual(resolveGraphMatches(ownerProject, { tableId: 'Table1', graphId: '' }).matches, []);
assert.deepEqual(resolveGraphMatches(ownerProject, { tableId: 'Table1', graphId: 'missing' }).matches, []);
assert.deepEqual(resolveGraphMatches(ownerProject, { tableId: 'Table1', graphId: 'one' }).matches, [ownerGraph]);
console.log('PASS recorded owner graph identity is authoritative, including data-only views');

const receipt = { event: 'application', tableId: 'table-1', targetOwnerTabId: 'owner-a',
  association: { graphSheetId: 'graph-a' } };
const result = { prismTableId: 'table-1', prismImportOwnerTabId: 'owner-a',
  prismGraphAssociation: { graphSheetId: 'graph-a' } };
assert.equal(matchApplicationReceipt([receipt], result), receipt);
assert.equal(matchApplicationReceipt([receipt], { ...result, prismImportOwnerTabId: 'owner-b' }), null);
assert.equal(matchApplicationReceipt([receipt], { ...result,
  prismGraphAssociation: { graphSheetId: 'graph-b' } }), null);
console.log('PASS application receipts require matching table, graph, and owner');

assert.deepEqual(absentNativeSeriesColors({ sourceGraphType: 'bar', seriesStyles: [
  { fillColor: { hex: '#ff0000', opacity: 1 } }
] }, 'box', []), []);
console.log('PASS Box mark appearance is not inferred from the shared graph classifier');

const lineTab = {
  component: 'line',
  meta: { groupLabels: ['Ezh2 -/-', 'Ezh2 rescue'], replicatesCount: 200 },
  nativeStyle: { seriesStyles: [
    { dataSetTitle: 'Ezh2 -/-' }, { dataSetTitle: 'Ezh2 rescue' }
  ] },
  styleConfig: {
    groupLabels: ['Ezh2 -/-', 'Ezh2 rescue'],
    replicates: 200,
    labelColors: { 'Ezh2 -/-': '#0000fe', 'Ezh2 rescue': '#fc7f08' }
  }
};
assert.equal(compareLineGroupIdentity(lineTab).matched, true);
console.log('PASS Line group labels and native style keys retain exact source identity');
assert.equal(compareLineGroupIdentity({
  ...lineTab,
  styleConfig: { ...lineTab.styleConfig, replicates: 10 }
}).replicatesMatch, false);
assert.equal(compareLineGroupIdentity({
  ...lineTab,
  styleConfig: { ...lineTab.styleConfig, replicates: 10 }
}).matched, false);
console.log('PASS Line replicate-count clipping is reported');
assert.equal(compareLineGroupIdentity({
  ...lineTab,
  styleConfig: { ...lineTab.styleConfig, groupLabels: ['Ezh2 -/', 'Ezh2 rescue'] }
}).matched, false);
console.log('PASS Line group label truncation is reported');
assert.equal(compareLineGroupIdentity({ component: 'scatter', meta: lineTab.meta }), null);
console.log('PASS Line group identity check does not reinterpret other graph families');

const nativeScript = nativeCommands([{ key: 'fixture', sourcePath: 'C:/fixture.prism', graphCount: 1 }], 'C:/done.txt');
assert.match(nativeScript, /GoTo G, 1/);
assert.match(nativeScript, /WText %S/);
assert.match(nativeScript, /ExportPNG/);
assert.match(nativeScript, /\.sheet\.txt/);
assert.doesNotMatch(nativeScript, /WTitle|ExportSVG|\.title\.txt/);
console.log('PASS native graph export uses supported sheet-name and PNG commands');

const visibilityAwareGraph = projectGraph({
  labels: { title: 'Hidden title', xLabel: 'Visible X', yLabel: 'Hidden Y' },
  textObjects: [
    { value: 'Hidden title', role: 'title', visible: false, bold: true },
    { value: 'Visible X', role: 'xLabel', visible: true, italic: true },
    { value: 'Hidden Y', role: 'yLabel', visible: false, bold: true }
  ]
}, 1, 'visibility');
assert.deepEqual(visibilityAwareGraph.labels, { title: '', x: 'Visible X', y: '', sheet: '' });
assert.equal(visibilityAwareGraph.textObjects[0].visible, false);
const textReview = compareNativeTextStyles(visibilityAwareGraph, { texts: [
  { role: 'xTitle', text: 'Visible X', fontStyle: 'italic', fontWeight: '400' }
] });
assert.equal(textReview.eligible, 1);
assert.equal(textReview.missingOrAmbiguous, 0);
assert.equal(textReview.italicMismatches, 0);
console.log('PASS hidden Prism labels do not create false visual or font mismatch findings');

const mixedText = { value: 'Gene A', role: 'title', visible: true, fontSize: 12, bold: true, italic: false,
  runs: [{ start: 0, properties: { 2: 1 } }, { start: 5, properties: { 2: 3 } }] };
const mixedGraph = projectGraph({ textObjects: [mixedText] }, 1, 'mixed');
assert.deepEqual(mixedGraph.textObjects[0].runs, mixedText.runs);
const mixedRenderer = { texts: [{ text: 'Gene A', role: 'graphTitle', fontSize: '16px', fontWeight: '700', fontStyle: 'normal',
  runs: [
    { text: 'Gene ', fontSize: '16px', fontWeight: '700', fontStyle: 'normal' },
    { text: 'A', fontSize: '16px', fontWeight: '700', fontStyle: 'normal' }
  ] }] };
let mixedReview = compareNativeTextStyles(mixedGraph, mixedRenderer);
assert.equal(mixedReview.italicMismatches, 0);
assert.equal(mixedReview.inlineMismatches, 1);
mixedRenderer.texts[0].runs[1].fontStyle = 'italic';
mixedReview = compareNativeTextStyles(mixedGraph, mixedRenderer);
assert.equal(mixedReview.inlineCompared, 1);
assert.equal(mixedReview.inlineMismatches, 0);
mixedRenderer.texts[0].fontSize = '14px';
assert.equal(compareNativeTextStyles(mixedGraph, mixedRenderer).fontSizeMismatches, 1);
delete mixedRenderer.texts[0].runs;
assert.equal(compareNativeTextStyles(mixedGraph, mixedRenderer).inlineUnverified, 1);
console.log('PASS native text comparison checks size and inline runs independently of the parent style');

assert.deepEqual(absentNativeSeriesColors({
  seriesConnections: [{ dataSetIndex: 0, connectLines: true }],
  seriesStyles: [{ dataSetIndex: 0, symbolVisible: false,
    symbolColor: { hex: '#00c000', opacity: 1 }, lineColor: { hex: '#008000', opacity: 1 } }]
}, 'line', ['#008000']), []);
assert.deepEqual(absentNativeSeriesColors({ sourceGraphType: 'box', columnPointMode: 'overlay',
  seriesStyles: [{ dataSetIndex: 0, fillColor: { hex: '#a0a0a4', opacity: 0.5 },
    symbolOutlined: true, symbolColor: { hex: '#ffffff', opacity: 0 },
    symbolBorderColor: { hex: '#000000', opacity: 1 } }]
}, 'box', ['rgba(160, 160, 164, 0.5)', '#000000']), []);
assert.deepEqual(absentNativeSeriesColors({
  seriesStyles: [{ symbolColor: { hex: '#0000ff', opacity: 1 } }],
  pieSlices: [{ fillColor: { hex: '#ff0000', opacity: 1 } }]
}, 'pie', ['#ff0000']), []);
console.log('PASS color review follows visible line/marker roles and recognizes transparent CSS fills');

async function verifyNativeGraphPairingWithoutSvg() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'prism-native-pairing-'));
  const project = {
    key: 'fixture',
    file: 'fixture.prism',
    graphCount: 1,
    graphs: [{ key: 'graph-1', labels: { sheet: 'Graph One', title: 'Graph One', x: 'X axis', y: 'Y axis' } }]
  };
  const graphDirectory = path.join(root, 'native', project.key);
  await fs.mkdir(graphDirectory, { recursive: true });
  await fs.writeFile(path.join(graphDirectory, 'ui-g001.png'), 'fixture image');
  await fs.writeFile(path.join(graphDirectory, 'ui-g001.sheet.txt'), 'Graph One\r\n');
  try {
    const summary = await mapNativeExports([project], root);
    assert.equal(summary.mapped, 1);
    assert.equal(project.graphs[0].nativeImageMapping.status, 'mapped');
    assert.equal(project.nativeImageMappings[0].method, 'sheet-name');
    assert.equal(project.graphs[0].nativeSheetName, 'Graph One');
    console.log('PASS native graph exports pair by sheet name without SVG');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

verifyNativeGraphPairingWithoutSvg().catch(error => {
  console.error(error?.stack || error?.message || String(error));
  process.exitCode = 1;
});

