'use strict';

// Isolated Node harness for production Prism inspection; deliberately uses
// tableImport.openFile and the shipping modules, not a second decoder.
const fs = require('node:fs/promises');
const path = require('node:path');
const { Blob } = require('node:buffer');

function setup(){
  global.window = global;
  // PZFX uses the browser XML parser. Keep this inspection harness on the
  // production path for both transports instead of reporting a false failure.
  global.DOMParser = new (require('jsdom').JSDOM)('').window.DOMParser;
  global.JSZip = require('../libs/jszip.min.js');
  global.pako = require('../libs/pako.min.js');
  global.alert = () => {};
  global.FileReader = class FileReader {
    readAsArrayBuffer(file){
      file.arrayBuffer().then(bytes => this.onload({ target: { result: bytes } }),
        error => this.onerror(error));
    }
  };
  require('../test-support/componentTestBootstrap.js').loadSharedProductionModules();
}
setup();

async function inspectFile(filename, options = {}){
  const bytes = await fs.readFile(filename);
  const file = Object.assign(new Blob([bytes]), { name: path.basename(filename) });
  const errors = [];
  const result = await global.Shared.tableImport.openFile({ files: [file], dataset: {} }, {
    inspectPrismOnly: true,
    prismSemanticShadow: true,
    suppressPrismBatch: true,
    renameTab: false,
    onError: (error, message) => errors.push({ code: error?.code || null,
      message: String(message || 'unknown') }),
    ...options
  });
  return { result, errors };
}

module.exports = Object.freeze({ inspectFile });
