'use strict';
// Dependency-free contract: physical Prism CSV layout vs Graphitix's virtual Y columns.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const { Blob } = require('node:buffer');
const JSZip = require(path.join(root, 'libs/jszip.min.js'));
global.window = global;
global.Shared = {};
global.JSZip = JSZip;
global.pako = require(path.join(root, 'libs/pako.min.js'));
global.alert = () => {};
global.FileReader = class FileReader {
  readAsArrayBuffer(file) { file.arrayBuffer().then(result => this.onload({ target: { result } }), error => this.onerror(error)); }
};
for (const name of ['prismBinary', 'prismCapabilities', 'prismDocument', 'prismCodec', 'prismWriter', 'tableImport']) {
  require(path.join(root, 'js/shared', `${name}.js`));
}
const S = global.Shared;
const fixture = path.join(root, '__tests__/fixtures/prism-binary/v10/matched-pzfx/individual-baseline-boxplot.prism');
const unchanged = new Uint8Array(fs.readFileSync(fixture));
const ROW_ID = '12C85A98-1860-4C35-9C74-46B82A7BF9FE';
async function makeRowTitleFixture({ duplicateFenId = false } = {}) {
  const zip = await JSZip.loadAsync(unchanged, { checkCRC32: true });
  const document = JSON.parse(await zip.file('document.json').async('string'));
  const dataSheetId = document.sheets.data[0];
  const name = `data/sheets/${dataSheetId}/sheet.json`;
  const sheet = JSON.parse(await zip.file(name).async('string'));
  const tableId = sheet.table.uid;
  const contentFile = `data/tables/${tableId}/content.json`;
  const csvFile = `data/tables/${tableId}/data.csv`;
  const content = JSON.parse(await zip.file(contentFile).async('string'));
  const original = await zip.file(csvFile).async('string');
  const rows = original.trimEnd().split(/\r?\n/);
  assert.equal(content.numberOfRows, rows.length);
  assert.equal(content.numberOfColumns, sheet.table.dataSets.length);
  const sourceSet = JSON.parse(await zip.file(`data/sets/${sheet.table.dataSets[0]}.json`).async('string'));
  sourceSet.uid = ROW_ID;
  const usedFenIds = await Promise.all(Object.keys(zip.files)
    .filter(member => /^data\/sets\/[^/]+\.json$/.test(member))
    .map(async member => JSON.parse(await zip.file(member).async('string')).fenID));
  if (!duplicateFenId) sourceSet.fenID = Math.max(0, ...usedFenIds.filter(Number.isInteger)) + 1;
  sourceSet.title = 'Experiment identity';
  sourceSet.format = 'text';
  sourceSet.attributes = ['DS_ATTR_RT'];
  sourceSet.replicates[0].firstRow = 0;
  sourceSet.replicates[0].lastRow = 1;
  zip.file(`data/sets/${ROW_ID}.json`, `${JSON.stringify(sourceSet, null, '\t')}\n`);
  sheet.table.rowTitlesDataSet = ROW_ID;
  zip.file(name, `${JSON.stringify(sheet, null, '\t')}\n`);
  content.numberOfColumns += 1;
  zip.file(contentFile, `${JSON.stringify(content, null, 4)}\n`);
  const labels = ['control', 'treated', '', '', ''];
  zip.file(csvFile, rows.map((row, index) => `${labels[index]},${row}`).join('\n') + '\n');
  const bytes = new Uint8Array(await zip.generateAsync({ type: 'uint8array' }));
  return { bytes, tableId, labels, rowTitleDataSet: ROW_ID };
}
async function importGraph(bytes) {
  const input = { files: [Object.assign(new Blob([bytes]), { name: 'generated-test.prism' })], dataset: {} };
  const errors = [];
  const result = await S.tableImport.openFile(input, {
    renameTab: false, suppressPrismBatch: true, onRows: rows => ({ importedRows: rows }),
    onError: error => errors.push(error?.message)
  });
  assert.deepEqual(errors, []);
  assert.ok(result);
  return result;
}
async function makeOptions(source, imported, dataOverride = null) {
  const zip = await JSZip.loadAsync(source, { checkCRC32: true });
  const binding = imported.prismSourceBinding;
  const graph = await zip.file(`graphs/${binding.graphId}/data.bin`).async('uint8array');
  const data = dataOverride || imported.importedRows;
  const payload = { type: imported.prismMeta.component, data: JSON.parse(JSON.stringify(data)), config: {} };
  const metadata = { type: payload.type, title: imported.prismTableTitle, uiState: null };
  const layout = {};
  const proof = await S.prismDocument.createSavebackProof(payload, layout, metadata);
  proof.prismGraphBinaryHash = await S.prismDocument.sha256(graph);
  const result = {
    sourceBytes: source,
    descriptor: { baselineHash: await S.prismDocument.sha256(source) },
    bindings: [{
      tab: { id: 'owner-a', type: metadata.type, title: metadata.title, uiState: null, payload, layout },
      binding: { ...binding, component: payload.type, savebackProof: proof }
    }]
  };
  assert.equal((await S.prismWriter.preflight(result)).status, 'no-change');
  return result;
}
async function readZipCsv(bytes, tableId) {
  return (await (await JSZip.loadAsync(bytes, { checkCRC32: true })).file(`data/tables/${tableId}/data.csv`).async('string')).trimEnd().split(/\r?\n/);
}
(async () => {
  const { bytes, tableId, labels } = await makeRowTitleFixture();
  const collision = await makeRowTitleFixture({ duplicateFenId: true });
  await assert.rejects(importGraph(collision.bytes), /conflicting dataset references/i);
  console.log('PASS duplicate native FEN identity rejected');
  const imported = await importGraph(bytes);
  assert.deepEqual(imported.importedRows[1], ['3.4', '2.3', '4.2']);
  assert.equal(imported.prismSourceBinding.rowTitlesDatasetId, ROW_ID);
  for (const [virtualCol, row, expected] of [[0, 1, '123.5'], [1, 2, '44.25'], [2, 5, '99.25']]) {
    const options = await makeOptions(bytes, imported);
    options.bindings[0].tab.payload.data[row][virtualCol] = expected;
    const result = await S.prismWriter.preflight(options);
    assert.equal(result.status, 'candidate', result.reason || JSON.stringify(result.changes));
    const after = await readZipCsv(result.candidateBytes, tableId);
    const before = await readZipCsv(bytes, tableId);
    assert.equal(after.length, before.length);
    for (let i = 0; i < before.length; i++) {
      const a = after[i].split(','), b = before[i].split(',');
      assert.equal(a[0], labels[i], 'Row-title CSV value changed');
      for (let j = 1; j < b.length; j++) {
        assert.equal(a[j], (i === row - 1 && j === virtualCol + 1) ? expected : b[j], `Wrong physical cell [${i},${j}]`);
      }
    }
    const reimported = await importGraph(result.candidateBytes);
    assert.equal(reimported.importedRows[row][virtualCol], expected);
    console.log('PASS physical row-title column plus Y offset', virtualCol);
  }
  const projected = await makeOptions(bytes, imported);
  const entry = projected.bindings[0];
  entry.binding.sourceProjection = imported.prismSourceTable.projection;
  entry.binding.sourceHeader = imported.prismSourceTable.data[0].slice();
  entry.tab.linkedSourceData = imported.prismSourceTable.data.map(row => row.slice());
  entry.tab.payload.data[1][0] = '543.25';
  const sourceIndex = imported.prismSourceTable.projection.cells[1][0];
  const sourceWidth = imported.prismSourceTable.projection.width;
  entry.tab.linkedSourceData[Math.floor(sourceIndex / sourceWidth)][sourceIndex % sourceWidth] = '543.25';
  const projectedResult = await S.prismWriter.preflight(projected);
  assert.equal(projectedResult.status, 'candidate', projectedResult.reason);
  const beforeZip = await JSZip.loadAsync(bytes);
  const afterZip = await JSZip.loadAsync(projectedResult.candidateBytes);
  const rowMetadata = `data/sets/${ROW_ID}.json`;
  assert.deepEqual(await afterZip.file(rowMetadata).async('uint8array'), await beforeZip.file(rowMetadata).async('uint8array'));
  assert.equal((await importGraph(projectedResult.candidateBytes)).importedRows[1][0], '543.25');
  console.log('PASS canonical source edit preserves hidden native row-title metadata');
  // The graph can present the same table in a different dataset order.
  // Each virtual column must be associated by UID, not its ordinal position.
  const reversedData = imported.importedRows.map(row => row.slice().reverse());
  const reversed = await makeOptions(bytes, imported, reversedData);
  reversed.bindings[0].binding.viewDatasetIds = reversed.bindings[0].binding.datasetIds.slice().reverse();
  reversed.bindings[0].tab.payload.data[1][0] = '777.5';
  const saved = await S.prismWriter.preflight(reversed);
  assert.equal(saved.status, 'candidate', saved.reason || JSON.stringify(saved.changes));
  const first = (await readZipCsv(saved.candidateBytes, tableId))[0].split(',');
  assert.deepEqual(first, ['control', '3.4', '2.3', '777.5']);
  console.log('PASS graph view column reorder by dataset identity');
  const nonfinite = await makeOptions(bytes, imported);
  nonfinite.bindings[0].tab.payload.data[1][0] = '1e309';
  const nonfiniteResult = await S.prismWriter.preflight(nonfinite);
  assert.equal(nonfiniteResult.available, false);
  assert.match(nonfiniteResult.reason, /finite numbers/i);
  console.log('PASS non-finite numeric observation rejected');
  const alias = await makeOptions(bytes, imported);
  alias.bindings[0].binding.sourceCellMap = { version: 1,
    dataRows: [{ sourceRow: 0 }, { sourceRow: 0 }, { sourceRow: 2 }, { sourceRow: 3 }, { sourceRow: 4 }] };
  alias.bindings[0].tab.payload.data[2][0] = '400';
  const aliasResult = await S.prismWriter.preflight(alias);
  assert.equal(aliasResult.available, false);
  assert.match(aliasResult.reason, /Conflicting Graphitix cells/i);
  console.log('PASS conflicting aliases of one physical observation rejected');
  console.log('Prism physical column mapping: 8 independent tests passed');
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
