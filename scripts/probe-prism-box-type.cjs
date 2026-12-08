'use strict';

// Diagnostic only: transplant differences from paired Prism-authored fixtures.
// These fixture-specific candidates are not a general graph type writer.
const fs = require('node:fs/promises');
const path = require('node:path');
const JSZip = require('jszip');
const pako = require('pako');
const root = path.resolve(__dirname, '..');
const outputFlag = process.argv.indexOf('--output');
const output = outputFlag >= 0 ? path.resolve(process.argv[outputFlag + 1])
  : path.join(root, 'artifacts/prism-box-type-native');
const fixtures = path.join(root, '__tests__/fixtures/prism-binary/v10/controlled');

global.window = global;
global.Shared = {};
global.JSZip = JSZip;
global.pako = pako;
global.alert = () => {};
global.FileReader = class FileReader {
  readAsArrayBuffer(file) { file.arrayBuffer().then(result => this.onload({ target: { result } }), error => this.onerror(error)); }
};
for (const name of ['prismBinary', 'prismCapabilities', 'prismDocument', 'prismCodec', 'prismWriter', 'tableImport']) {
  require(path.join(root, 'js/shared', `${name}.js`));
}

async function fixture(name) {
  const file = path.join(fixtures, `${name}.prism`);
  const bytes = await fs.readFile(file);
  const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
  const json = async member => JSON.parse(await zip.file(member).async('string'));
  const document = await json('document.json');
  const graphId = document.sheets.graphs[0];
  const tableId = document.sheets.data[0];
  const { table } = await json(`data/sheets/${tableId}/sheet.json`);
  const csv = await zip.file(`data/tables/${table.uid}/data.csv`).async('string');
  const member = `graphs/${graphId}/data.bin`;
  const binary = await zip.file(member).async('uint8array');
  return { file, bytes, zip, graphId, tableId, table, csv, member, binary };
}

async function importedRows(source) {
  const file = Object.assign(new Blob([source.bytes]), { name: path.basename(source.file) });
  const result = await global.Shared.tableImport.openFile({ files: [file], dataset: {} }, {
    prismTableId: source.tableId, suppressPrismBatch: true, renameTab: false,
    onRows: rows => ({ rows }), onError: (_error, message) => { throw new Error(message); }
  });
  if (!Array.isArray(result?.rows) || result.prismMeta?.component !== 'box') throw new Error('Fixture did not import as a Box graph.');
  return result.rows;
}

async function makeProbe(name, sourceName, referenceName, targetType) {
  const source = await fixture(sourceName);
  const reference = await fixture(referenceName);
  if (source.table.format !== reference.table.format || source.table.dataFormat !== reference.table.dataFormat
    || source.csv !== reference.csv) throw new Error(`The ${name} fixtures do not have matching source data.`);
  const reader = global.Shared.prismBinary;
  const before = reader.parseOuter(source.binary);
  const target = reader.parseOuter(reference.binary);
  const after = new Uint8Array(source.binary);
  let changedBytes = 0;
  for (const type of [0x0013, 0x009e, 0x8028, 0x009c]) {
    const left = before.records.filter(record => record.type === type);
    const right = target.records.filter(record => record.type === type);
    if (!left.length || left.length !== right.length) throw new Error(`The ${name} records do not match.`);
    left.forEach((record, index) => {
      if (record.size !== right[index].size) throw new Error(`The ${name} record sizes do not match.`);
      for (let offset = 0; offset < record.size; offset++) {
        const value = reference.binary[right[index].start + offset];
        if (after[record.start + offset] !== value) {
          after[record.start + offset] = value;
          changedBytes++;
        }
      }
    });
  }
  if (!changedBytes || reader.extractColumnGraphType(reader.parseOuter(after)) !== targetType) {
    throw new Error(`The ${name} target type was not produced.`);
  }
  source.zip.file(source.member, after);
  const file = path.join(output, `${name}.prism`);
  await fs.writeFile(file, await source.zip.generateAsync({ type: 'nodebuffer' }));
  return { component: name, sourceFile: source.file, file, styleOnlyFile: file,
    presentationReferenceFile: reference.file, graphId: source.graphId,
    styleOptions: { component: 'box', graphType: targetType },
    requestedEdits: [{ path: '/payload/config/graphType', value: targetType }],
    expectedImportedData: { tableId: source.tableId, rows: await importedRows(source) },
    diagnostic: { method: 'fixture-specific record differences', changedBytes } };
}

(async () => {
  await fs.mkdir(output, { recursive: true });
  const cases = [];
  for (const spec of [
    ['xy-strip-to-box', 'xy-individual-values-baseline', 'xy-boxplot-baseline', 'box'],
    ['xy-box-to-strip', 'xy-boxplot-baseline', 'xy-individual-values-baseline', 'strip'],
    ['column-strip-to-box', 'individual-baseline', 'individual-baseline-boxplot', 'box'],
    ['column-box-to-strip', 'individual-baseline-boxplot', 'individual-baseline', 'strip']
  ]) cases.push(await makeProbe(...spec));
  await fs.writeFile(path.join(output, 'manifest.json'), `${JSON.stringify(cases, null, 2)}\n`);
  console.log(`Prepared ${cases.length} fixture-specific Prism probes in ${output}.`);
})().catch(error => { console.error(error.message); process.exitCode = 1; });
