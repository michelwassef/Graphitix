'use strict';
// Optional integration contract for user-provided Prism projects.
// Usage: node scripts/test-prism-user-corpus-saveback.cjs /path/to/prism-corpus
// Never alters a source specimen, creates no project files, and does not
// bundle confidential user specimens into the repository.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { Blob } = require('node:buffer');
const root = path.resolve(__dirname, '..');
const corpus = process.argv[2];
const candidateDir = process.argv[3] === '--candidate-dir' ? process.argv[4] : null;
if (process.argv[3] === '--candidate-dir' && !candidateDir) {
  throw new Error('Missing output directory after --candidate-dir');
}
if (!corpus || !fs.statSync(corpus, { throwIfNoEntry: false })?.isDirectory()) {
  console.error('Usage: node scripts/test-prism-user-corpus-saveback.cjs /path/to/prism-corpus');
  process.exit(2);
}
global.window = global;
global.JSZip = require(path.join(root, 'libs/jszip.min.js'));
global.pako = require(path.join(root, 'libs/pako.min.js'));
global.FileReader = class FileReader {
  readAsArrayBuffer(file) { file.arrayBuffer().then(value => this.onload({ target: { result: value } }), error => this.onerror(error)); }
};
global.alert = () => {};
global.Shared = {};
for (const moduleName of ['prismBinary', 'prismCapabilities', 'prismDocument', 'prismCodec', 'prismWriter', 'tableImport']) {
  require(path.join(root, 'js/shared', `${moduleName}.js`));
}
const Shared = global.Shared;
const projects = fs.readdirSync(corpus).filter(name => name.toLowerCase().endsWith('.prism')).sort();
async function importGraph(bytes, fileName, options = {}) {
  const input = { files: [Object.assign(new Blob([bytes]), { name: fileName })], dataset: {} };
  const errors = [];
  const result = await Shared.tableImport.openFile(input, {
    suppressPrismBatch: true, renameTab: false,
    onRows: rows => ({ importedRows: rows }),
    onError: (error, message) => errors.push(error?.message || message),
    ...options
  });
  assert.deepEqual(errors, [], `${fileName}: import errors`);
  assert.ok(result, `${fileName}: imported graph not available`);
  return result;
}
function findFirstNumericCell(data) {
  for (let row = 1; row < data.length; row += 1) {
    for (let col = 0; col < data[row].length; col += 1) {
      const raw = String(data[row][col] ?? '').trim();
      if (raw !== '' && Number.isFinite(Number(raw))) return { row, col, raw };
    }
  }
  throw new Error('No editable numeric observation found');
}
function bytesMatch(a, b) { return a.length === b.length && a.every((v, i) => v === b[i]); }
(async () => {
  let passed = 0;
  const candidateEvidence = [];
  if (candidateDir) fs.mkdirSync(candidateDir, { recursive: true });
  for (const filename of projects) {
    const fullPath = path.join(corpus, filename);
    if (!fs.existsSync(fullPath)) {
      console.log('SKIP missing optional specimen', filename);
      continue;
    }
    const sourceBytes = new Uint8Array(fs.readFileSync(fullPath));
    const originalZip = await global.JSZip.loadAsync(sourceBytes, { checkCRC32: true });
    const inspection = await importGraph(sourceBytes, filename, { inspectPrismOnly: true });
    for (const view of inspection.prismImportViews || []) {
      if (view.prismMeta?.supported === false) continue;
      const imported = await importGraph(sourceBytes, filename, {
        prismGraphId: view.graphId, prismTableId: view.tableId
      });
      const binding = imported.prismSourceBinding;
      if (!binding?.graphId || !binding.tableId) continue;
      const graphMember = `graphs/${binding.graphId}/data.bin`;
      const graphBinary = await originalZip.file(graphMember).async('uint8array');
      const originalData = imported.importedRows;
      const initial = JSON.parse(JSON.stringify(originalData));
      const cell = findFirstNumericCell(initial);
      const expected = String(Number(cell.raw) + 0.125);
      const payload = { type: binding.component || imported.prismMeta.component, data: initial, config: {} };
      const layout = {};
      const metadata = { title: imported.prismTableTitle || 'Imported', type: payload.type, uiState: null };
      const proof = await Shared.prismDocument.createSavebackProof(payload, layout, metadata);
      proof.prismGraphBinaryHash = await Shared.prismDocument.sha256(graphBinary);
      const writeBinding = { ...binding, component: payload.type, savebackProof: proof };
      const options = {
        sourceBytes,
        descriptor: { baselineHash: await Shared.prismDocument.sha256(sourceBytes) },
        bindings: [{
          tab: { id: `graph-${binding.graphId}`, type: metadata.type, title: metadata.title, uiState: null, payload, layout },
          binding: writeBinding
        }]
      };
      const initialPreflight = await Shared.prismWriter.preflight(options);
      assert.equal(initialPreflight.status, 'no-change', `${filename} / ${view.title}: ${initialPreflight.reason || JSON.stringify(initialPreflight.changes)}`);
      const edits = JSON.parse(JSON.stringify(payload.data));
      edits[cell.row][cell.col] = expected;
      options.bindings[0].tab.payload = { ...payload, data: edits };
      const result = await Shared.prismWriter.preflight(options);
      assert.equal(result.status, 'candidate', `${filename} / ${view.title}: ${result.reason || JSON.stringify(result.changes)}`);
      const modifiedZip = await global.JSZip.loadAsync(result.candidateBytes, { checkCRC32: true });
      const touched = new Set(result.patches.map(patch => patch.name));
      assert.ok(touched.has(`data/tables/${binding.tableId}/data.csv`));
      for (const memberName of Object.keys(originalZip.files)) {
        if (originalZip.files[memberName].dir || touched.has(memberName)) continue;
        assert.ok(bytesMatch(
          await originalZip.file(memberName).async('uint8array'),
          await modifiedZip.file(memberName).async('uint8array')
        ), `${filename}: unexpected change to ${memberName}`);
      }
      // Most Prism archives have an optional row-title dataset whose raw
      // strings must not be modified when a Graphitix Y observation is edited.
      const rowTitleId = imported.prismSourceBinding.rowTitlesDatasetId;
      const tableMember = `data/tables/${binding.tableId}/data.csv`;
      if (rowTitleId) {
        const before = (await originalZip.file(tableMember).async('string')).split(/\r?\n/);
        const after = (await modifiedZip.file(tableMember).async('string')).split(/\r?\n/);
        assert.equal(before.length, after.length);
        for (let row = 0; row < before.length; row++) {
          assert.equal(before[row].split(',')[0], after[row].split(',')[0], `${filename}: changed row-title cell ${row}`);
        }
      }
      const reimported = await importGraph(result.candidateBytes, filename, {
        prismGraphId: view.graphId, prismTableId: view.tableId
      });
      assert.equal(Number(reimported.importedRows[cell.row][cell.col]), Number(expected), `${filename}: wrong Y observation on reimport`);
      for (let row = 0; row < initial.length; row++) {
        for (let col = 0; col < initial[row].length; col++) {
          if (row === cell.row && col === cell.col) continue;
          assert.equal(String(reimported.importedRows[row]?.[col] ?? ''), String(initial[row]?.[col] ?? ''), `${filename}: changed another cell [${row},${col}]`);
        }
      }
      passed++;
      // Optional, explicit native-Prism experiment outputs. Limit probes to
      // archives with analysis members: only those need recalculation review.
      // Never write to the original source path.
      if (candidateDir && Object.keys(originalZip.files).some(name => /^analyses\/[^/]+\//.test(name))) {
        const suffix = `${filename.replace(/\.prism$/i, '')}-${binding.tableId}`;
        const target = path.join(candidateDir, `${suffix}-TEST-ONLY.prism`);
        const originalPath = path.resolve(corpus, filename);
        assert.notEqual(path.resolve(target), originalPath, 'Must never overwrite the source project');
        fs.writeFileSync(target, result.candidateBytes);
        candidateEvidence.push({ file: path.basename(target), sourceFile: filename,
          graphId: binding.graphId, tableId: binding.tableId,
          changedCell: { row: cell.row, column: cell.col, from: cell.raw, to: expected },
          sha256: createHash('sha256').update(result.candidateBytes).digest('hex'),
          preservedAnalyses: Object.keys(originalZip.files).filter(name => name.startsWith('analyses/') && !originalZip.files[name].dir).length,
          nativePrismValidated: false });
      }
      console.log(`PASS ${filename} :: ${view.title} :: ${binding.tableId} :: ${cell.row},${cell.col}`);
    }
  }
  console.log(`Corpus numeric writeback: ${passed} graphs passed`);
  if (candidateDir) {
    fs.writeFileSync(path.join(candidateDir, 'NATIVE_PRISM_VALIDATION_MANIFEST.json'),
      `${JSON.stringify({ schemaVersion: 1, purpose: 'EXPERIMENT ONLY: edited source values, native Prism recomputation unknown', candidates: candidateEvidence }, null, 2)}\n`);
    console.log(`Wrote ${candidateEvidence.length} TEST-ONLY analysis-project candidates`);
  }
  if (passed === 0) process.exitCode = 1;
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
