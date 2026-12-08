'use strict';

// Exercise the real parser and source writer against every retained Prism
// project. No app/DOM projection is simulated here; browser checks cover that
// separate boundary. Inputs are never modified.
const fs = require('node:fs/promises');
const path = require('node:path');
const { Blob } = require('node:buffer');
const root = path.resolve(__dirname, '..');
const outputIndex = process.argv.indexOf('--output');
const OUTPUT = outputIndex >= 0
  ? path.resolve(process.argv[outputIndex + 1]) : path.join(root, 'artifacts/prism-audit');
global.window = global;
global.JSZip = require('jszip');
global.pako = require('pako');
global.alert = () => {};
global.FileReader = class FileReader {
  readAsArrayBuffer(file) { file.arrayBuffer().then(result => this.onload({ target: { result } }), error => this.onerror(error)); }
};
for (const name of ['prismBinary', 'prismCapabilities', 'prismDocument', 'prismCodec', 'prismWriter', 'tableImport']) require(path.join(root, 'js/shared', `${name}.js`));
const S = global.Shared;

async function walk(directory) {
  const files = [];
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const name = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(name));
    else if (/\.prism$/i.test(name)) files.push(name);
  }
  return files.sort();
}

async function importTable(bytes, name, tableId) {
  const errors = [];
  const input = { files: [Object.assign(new Blob([bytes]), { name })], dataset: {} };
  const result = await S.tableImport.openFile(input, {
    prismTableId: tableId || '', suppressPrismBatch: true, renameTab: false,
    onRows: rows => ({ rows: rows.length, cols: rows[0]?.length, importedRows: rows }),
    onError: (error, message) => errors.push(error?.message || message)
  });
  return { result, errors };
}

async function audit(file) {
  const source = new Uint8Array(await fs.readFile(file));
  const relative = path.relative(root, file).replace(/\\/g, '/');
  const initial = await importTable(source, path.basename(file));
  const tables = initial.result?.prismTables || [];
  if (!tables.length) return [{ file: relative, status: 'import-unavailable', errors: initial.errors }];
  const zip = await global.JSZip.loadAsync(source);
  const rows = [];
  for (const table of tables) {
    const tableId = table.id || table.uid || table.dataSheetId;
    const { result, errors } = await importTable(source, path.basename(file), tableId);
    const binding = result?.prismSourceBinding;
    const component = result?.prismMeta?.component;
    const record = { file: relative, table: result?.prismTableTitle, component, dataFormat: result?.prismMeta?.dataFormat, errors };
    rows.push(record);
    if (!binding?.graphId || !component || !result?.importedRows?.length) { record.status = 'unassociated-or-unsupported'; continue; }
    const binary = await zip.file(`graphs/${binding.graphId}/data.bin`)?.async('uint8array');
    if (!binary) { record.status = 'missing-graph-binary'; continue; }
    const payload = { type: component, data: result.importedRows, config: {
      graphType: result.prismMeta.graphType,
      ...(result.prismMeta.prismGraphPresentation ? { prismGraphPresentation: result.prismMeta.prismGraphPresentation } : {})
    } };
    const metadata = { type: component, title: result.prismTableTitle || 'Imported', uiState: null };
    const proof = await S.prismDocument.createSavebackProof(payload, {}, metadata);
    proof.prismGraphBinaryHash = await S.prismDocument.sha256(binary);
    const options = { sourceBytes: source, descriptor: { baselineHash: await S.prismDocument.sha256(source) },
      bindings: [{ tab: { id: 'audit-owner', ...metadata, payload, layout: {} }, binding: {
        ...binding,
        component,
        sourceProjection: result.prismSourceTable?.projection || null,
        sourceHeader: result.prismSourceTable?.data?.[0] || null,
        savebackProof: proof
      } }] };
    const noChange = await S.prismWriter.preflight(options);
    record.noChange = { available: noChange.available, status: noChange.status, reason: noChange.reason };
    if (!noChange.available) { record.status = 'profile-or-binding-blocked'; continue; }
    const headerRows = component === 'survival' ? 0 : component === 'box' && result.prismMeta?.tableFormat === 'grouped' ? 2 : 1;
    const numericCell = payload.data.flatMap((row, r) => r < headerRows ? [] : row.map((value, c) => ({ r, c, value })))
      .find(cell => cell.value !== '' && cell.value != null && Number.isFinite(Number(cell.value)) && !(component === 'survival' && cell.c !== 1));
    if (!numericCell) { record.status = 'no-numeric-observation'; continue; }
    const changed = JSON.parse(JSON.stringify(payload));
    changed.data[numericCell.r][numericCell.c] = String(Number(numericCell.value) + 0.125);
    options.bindings[0].tab.payload = changed;
    const candidate = await S.prismWriter.preflight(options);
    record.edit = { available: candidate.available, status: candidate.status, reason: candidate.reason };
    if (!candidate.available) { record.status = 'data-edit-blocked'; continue; }
    const roundTrip = await importTable(candidate.candidateBytes, path.basename(file), result.prismTableId);
    record.status = JSON.stringify(roundTrip.result?.importedRows) === JSON.stringify(changed.data) ? 'data-round-trip-passed' : 'data-round-trip-mismatch';
    if (record.status === 'data-round-trip-mismatch') {
      record.differences = changed.data.flatMap((row, r) => row.flatMap((expected, c) => {
        const actual = roundTrip.result?.importedRows?.[r]?.[c];
        return actual === expected ? [] : [{ row: r, column: c, expected, actual }];
      })).slice(0, 8);
    }
    record.changedMembers = candidate.patches.map(patch => patch.name);
  }
  return rows;
}

(async () => {
  const files = (await Promise.all(['prism-binary/v10', 'prism/v1'].map(directory =>
    walk(path.join(root, '__tests__/fixtures', directory))))).flat().sort();
  const records = [];
  for (const file of files) {
    try { records.push(...await audit(file)); }
    catch (error) { records.push({ file: path.relative(root, file).replace(/\\/g, '/'), status: 'audit-error', reason: error.message }); }
  }
  const counts = records.reduce((all, row) => { all[row.status] = (all[row.status] || 0) + 1; return all; }, {});
  await fs.mkdir(OUTPUT, { recursive: true });
  const contract = S.prismDocument.writeContract;
  const declaredWriteContract = {
    schemaVersion: contract.schemaVersion,
    profile: contract.profile,
    stateChangeReasons: contract.stateChangeReasons,
    fields: contract.fields.map(({ id, kind, scope, baselineReader, writer, sourceIdentity, units,
      representability, nativeEvidence, patterns }) => ({ id, kind, scope, baselineReader, writer,
      sourceIdentity, units, representability, nativeEvidence,
      ownerPaths: patterns.map(pattern => pattern.source) }))
  };
  await fs.writeFile(path.join(OUTPUT, 'exchange-matrix.json'), JSON.stringify({
    scope: 'real parser/writer; no UI or native-application certification',
    declaredWriteContract, files: files.length, counts, records
  }, null, 2));
  console.log(JSON.stringify({ files: files.length, counts }));
  if (records.some(row => ['audit-error', 'data-round-trip-mismatch', 'missing-graph-binary'].includes(row.status))) process.exitCode = 1;
})().catch(error => { console.error(error.message); process.exitCode = 1; });
