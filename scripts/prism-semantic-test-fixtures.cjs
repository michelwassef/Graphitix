'use strict';

// Common native-fixture loader for the SG01/SG02 contract tests. The index and
// binaryInfo come from production readers; this helper does not reparse PCFF.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const JSZip = require('../libs/jszip.min.js');
const prismBinary = require('../js/shared/prismBinary.js');
const sourceModel = require('../js/shared/prismSourceModel.js');
const semantic = require('../js/shared/prismGraphSemantics.js');

const base = path.join(__dirname, '..', '__tests__', 'fixtures', 'prism-binary');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const inflate = (bytes, expanded) => zlib.inflateSync(bytes, { maxOutputLength: expanded });

async function project(relative){
  const bytes = await fs.readFile(path.join(base, relative));
  const archive = await JSZip.loadAsync(bytes, { checkCRC32: true });
  const readJson = async name => {
    const entry = archive.file(name);
    return entry ? JSON.parse(await entry.async('string')) : null;
  };
  const document = await readJson('document.json');
  const uid = document.sheets.graphs[0];
  const entry = archive.file(`graphs/${uid}/data.bin`);
  if(!entry) throw new Error('Fixture graph member not found');
  const graphBytes = await entry.async('uint8array');
  const info = await prismBinary.inspect(graphBytes, inflate);
  if(!info) throw new Error('Fixture graph could not be decoded');
  const sourceSha256 = sha(bytes);
  const index = await sourceModel.buildModernIndex({ sourceHash: sourceSha256,
    document, readJson, readBinaryInfo: async (_sheet, graphId) =>
      graphId === uid ? info : null });
  const options = {
    source: { transport: 'prism', sourceSha256, serializer: 'pcffgra4',
      formatVersion: document.formatVersion, prismVersion: document.createdBy?.version },
    graph: { uid, locator: uid, sourceBinarySha256: sha(graphBytes) },
    binaryInfo: info, sourceIndex: index
  };
  return { options, view: semantic.build(options) };
}

module.exports = Object.freeze({ project, base, sha, inflate });
