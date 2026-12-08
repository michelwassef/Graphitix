'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const JSZip = require('../libs/jszip.min.js');
const binary = require('../js/shared/prismBinary.js');

async function makeAxisNumberingFixture(type, { base = 2, code = 3, unknownX = false } = {}) {
  const file = type === 'box' ? 'individual-baseline-boxplot-log2-yaxis-scientific-20261027.prism'
    : `${type}-graph.prism`;
  const archive = await JSZip.loadAsync(await fs.readFile(path.join(__dirname,
    '../__tests__/fixtures/prism-binary/v10/controlled', file)));
  const member = Object.keys(archive.files).find(name => /^graphs\/[^/]+\/data\.bin$/.test(name));
  const bytes = Buffer.from(await archive.file(member).async('uint8array'));
  const outer = binary.parseOuter(bytes);
  const fields = binary.locateAxisNumericFields(outer);
  const axis = fields.y;
  bytes.writeUInt16LE(base === 2 ? 2 : 1, axis.scale.code.offset);
  bytes.writeUInt16LE(base === 2 ? 2 : 1, axis.scale.mirror.offset);
  bytes.writeUInt16LE(code, axis.numberFormat.offset);
  if(unknownX) bytes.writeUInt16LE(99, fields.x.numberFormat.offset);
  for(const key of ['min', 'max']) {
    const value = key === 'min' ? -4 : 5;
    bytes.writeDoubleLE(value, axis.range[key].offset);
    bytes.writeDoubleLE(value, axis.range[key].mirrorOffset);
  }
  bytes.writeDoubleLE(1, axis.range.interval.offset);
  bytes.writeDoubleLE(-4, axis.range.tickStart.offset);
  archive.file(member, bytes);
  return archive.generateAsync({ type: 'nodebuffer' });
}

module.exports = { makeAxisNumberingFixture };
