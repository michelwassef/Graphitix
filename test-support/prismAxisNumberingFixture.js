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
  // The range bytes are only authoritative when both native range controls
  // select manual bounds. XY seeds otherwise retain automatic range mode.
  for(const field of [axis.range.mode, axis.range.settingsMode]) {
    bytes.writeUInt16LE((field.value & ~12) | 12, field.offset);
  }
  for(const key of ['min', 'max']) {
    const value = key === 'min' ? -4 : 5;
    bytes.writeDoubleLE(value, axis.range[key].offset);
    bytes.writeDoubleLE(value, axis.range[key].mirrorOffset);
  }
  bytes.writeDoubleLE(1, axis.range.interval.offset);
  bytes.writeDoubleLE(-4, axis.range.tickStart.offset);
  // Keep the synthetic XY observations inside the authored log2 domain.
  // Preserve X values, row/series identities and the relative Y geometry.
  if(type !== 'box' && base === 2){
    const tables = Object.keys(archive.files).filter(name => /^data\/tables\/[^/]+\/data\.csv$/.test(name));
    if(tables.length !== 1) throw new Error('Expected exactly one controlled XY table');
    const csv = await archive.file(tables[0]).async('string');
    archive.file(tables[0], csv.split(/\r?\n/).map(row => row ? row.split(',').map((cell, index) => {
      if(index === 0 || !cell.trim()) return cell;
      const value = Number(cell);
      if(!Number.isFinite(value) || value <= 0) throw new Error('Expected positive numeric XY observations');
      return String(value / 16);
    }).join(',') : row).join('\n'));
  }
  archive.file(member, bytes);
  return archive.generateAsync({ type: 'nodebuffer' });
}

module.exports = { makeAxisNumberingFixture };
