'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { Blob } = require('node:buffer');
const { performance } = require('node:perf_hooks');

const root = path.resolve(__dirname, '..');
const fixture = path.resolve(root, process.argv[2]
  || '__tests__/fixtures/prism-binary/v10/controlled/testfile-multigraph.prism');
if (!fs.existsSync(fixture) || !fixture.toLowerCase().endsWith('.prism')) {
  throw new Error('Pass an existing native .prism fixture path, relative to the Graphitix root.');
}

global.window = global;
global.JSZip = require(path.join(root, 'libs/jszip.min.js'));
global.pako = require(path.join(root, 'libs/pako.min.js'));
global.FileReader = class FileReader {
  readAsArrayBuffer(file) {
    file.arrayBuffer().then(buffer => this.onload({ target: { result: buffer } }),
      error => this.onerror(error));
  }
};
require(path.join(root, 'js/shared/tableImport.js'));

let zipLoads = 0;
const originalZipLoad = global.JSZip.loadAsync;
global.JSZip.loadAsync = function countedLoad(...args) {
  zipLoads += 1;
  return originalZipLoad.apply(this, args);
};

const file = new Blob([fs.readFileSync(fixture)]);
Object.defineProperty(file, 'name', { value: path.basename(fixture) });
async function read(options) {
  const errors = [];
  const result = await global.Shared.tableImport.openFile({ files: [file], dataset: {} }, {
    suppressPrismBatch: true,
    renameTab: false,
    onRows: rows => ({ rows: rows.length, columns: rows[0]?.length || 0 }),
    onError: error => errors.push(error?.message || String(error)),
    ...options
  });
  if (errors.length || !result) throw new Error(errors.join('; ') || 'Prism import returned no data');
  return result;
}

(async () => {
  const start = performance.now();
  const inspected = await read({ inspectPrismOnly: true });
  const views = (inspected.prismImportViews || [])
    .filter(view => view.prismMeta?.supported !== false);
  if (!views.length) throw new Error('The fixture contains no supported native views');
  for (const view of views) {
    const result = await read({
      prismTableId: view.tableId,
      prismGraphId: view.graphId,
      prismTableOnly: !view.graphId
    });
    if (result.prismGraphId !== view.graphId) {
      throw new Error(`Incorrect native graph selected for ${view.title}`);
    }
  }
  console.log(JSON.stringify({
    fixture: path.relative(root, fixture).replace(/\\/g, '/'),
    fileBytes: file.size,
    nativeViews: views.length,
    zipLoads,
    parsingAndSelectionMs: Math.round((performance.now() - start) * 10) / 10,
    scope: 'Native inspection and selection only; excludes UI, grid, statistics and source retention'
  }, null, 2));
})().catch(error => {
  console.error(error.stack || String(error));
  process.exitCode = 1;
});
