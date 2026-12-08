'use strict';

// Test-only, source-preserving native PCFF mutation. The target records and
// byte positions are independently located by the shipping reader; no Prism
// writer capability or fixture is added to the application.
const fs = require('node:fs/promises');
const JSZip = require('../libs/jszip.min.js');
const binary = require('../js/shared/prismBinary.js');

async function makeNativeXYGridFixture(input, gridAxes){
  if(!gridAxes || typeof gridAxes.x !== 'boolean' || typeof gridAxes.y !== 'boolean'){
    throw new TypeError('Both X and Y grid visibility flags are required');
  }
  const sourceBytes = Buffer.isBuffer(input) || input instanceof Uint8Array
    ? Buffer.from(input) : await fs.readFile(input);
  const archive = await JSZip.loadAsync(sourceBytes, { checkCRC32: true });
  const graphPaths = Object.keys(archive.files).filter(name => /^graphs\/[^/]+\/data\.bin$/.test(name));
  if(graphPaths.length !== 1) throw new Error('The grid test requires exactly one native graph');
  const graphPath = graphPaths[0];
  const sourceGraph = Buffer.from(await archive.file(graphPath).async('uint8array'));
  const parsed = binary.parseOuter(sourceGraph);
  const before = binary.extractAxisFrameGrid(parsed)?.gridAxes;
  if(typeof before?.x !== 'boolean' || typeof before?.y !== 'boolean'){
    throw new Error('The source graph does not expose a validated X/Y grid pair');
  }
  const records = parsed.records.filter(record => record.type === 0x00A4);
  if(records.length !== 2) throw new Error('Expected exactly two native grid records');
  const edited = Buffer.from(sourceGraph);
  const patchedOffsets = [];
  for(const record of records){
    const code = sourceGraph.readUInt16LE(record.start + 4);
    if((code !== 8 && code !== 9) || ![24, 28].includes(record.size)){
      throw new Error('Unexpected native grid profile');
    }
    const enabled = gridAxes[code === 8 ? 'x' : 'y'] ? 1 : 0;
    if(sourceGraph.readUInt16LE(record.start + 18) > 1){
      throw new Error('Invalid native grid field');
    }
    edited.writeUInt16LE(enabled, record.start + 18);
    patchedOffsets.push(record.start + 18, record.start + 19);
  }
  const after = binary.extractAxisFrameGrid(binary.parseOuter(edited))?.gridAxes;
  if(after?.x !== gridAxes.x || after?.y !== gridAxes.y){
    throw new Error('Grid projection did not survive independent native decoding');
  }
  const allowed = new Set(patchedOffsets);
  for(let i = 0; i < edited.length; i++){
    if(edited[i] !== sourceGraph[i] && !allowed.has(i)){
      throw new Error('Native test mutation escaped the grid record');
    }
  }
  archive.file(graphPath, edited);
  const bytes = await archive.generateAsync({ type: 'nodebuffer' });
  const reread = await JSZip.loadAsync(bytes, { checkCRC32: true });
  for(const [name, entry] of Object.entries(archive.files)){
    if(name === graphPath || entry.dir) continue;
    const actual = Buffer.from(await reread.file(name).async('uint8array'));
    const expected = Buffer.from(await entry.async('uint8array'));
    if(!actual.equals(expected)) throw new Error(`Non-graph archive member changed: ${name}`);
  }
  return Object.freeze({ bytes, before: Object.freeze({ ...before }), after: Object.freeze({ ...after }), graphPath });
}
module.exports = Object.freeze({ makeNativeXYGridFixture });
