'use strict';

// Synthetic graph records over the existing public controlled table. No
// personal project data or native members are copied into this fixture.
const fs = require('node:fs/promises');
const path = require('node:path');
const JSZip = require('../libs/jszip.min.js');
const binary = require('../js/shared/prismBinary.js');

async function makeCategoricalRowsFixture({ graphType = 'strip', knownSignature = true, matchedBars = false, conflictingBarColor = false,
  whiskerRule = 'range', mixedWhiskers = false, mismatchedWhiskerMirror = false, boxSelector } = {}) {
  const original = await fs.readFile(path.join(__dirname,
    `../__tests__/fixtures/prism-binary/v10/controlled/${graphType === 'box'
      ? 'grouped-individual-2-boxplot.prism' : 'grouped-individual-2.prism'}`));
  const archive = await JSZip.loadAsync(original);
  const graphPath = Object.keys(archive.files).find(name => /^graphs\/[^/]+\/data\.bin$/.test(name));
  const bytes = Buffer.from(await archive.file(graphPath).async('uint8array'));
  const parsed = binary.parseOuter(bytes);
  const header = parsed.records.find(record => record.type === 0x0013 && record.size === 48);
  const signature = !knownSignature ? [99, 99, 99, 99]
    : graphType === 'box' ? [4, 4, 4, 2] : [8, 8, 8, 4];
  [14, 38, 40, 42].forEach((offset, index) => bytes.writeUInt16LE(signature[index], header.start + offset));
  for (const record of parsed.records.filter(record => record.type === 0x8028 && record.size === 144)) {
    bytes.writeUInt16LE(0, record.start + 10);
    bytes.writeUInt16LE(0, record.start + 12);
    bytes.writeUInt16LE(2, record.start + 110);
    bytes.writeUInt16LE(0x0840, record.start + 112);
    bytes[record.start + 58] = 8;
    bytes[record.start + 64] = 1;
  }
  if(matchedBars){
    const plots = parsed.records.filter(record => record.type === 0x8028 && record.size === 144);
    const styles = parsed.records.filter(record => record.type === 0x009c && record.size === 313);
    plots.forEach((record,index) => {
      bytes.writeUInt16LE(0x0800, record.start + 112);
      bytes.writeUInt16LE(8, record.start + 58);
      bytes.set([21, 43, 65, 0], record.start + 80);
      const style = styles[index];
      bytes[style.start + 15] |= 0x10;
      bytes.set([21, 43, conflictingBarColor && index === 0 ? 66 : 65, 255], style.start + 221);
    });
  }
  if(graphType === 'box') {
    const records = parsed.records.filter(record => record.type === 0x009c && [249, 305, 313].includes(record.size));
    records.forEach((record, index) => {
      const code = mixedWhiskers && index === 0 ? 1 : whiskerRule === 'percentile10-90' ? 2 : whiskerRule === 'iqr15' ? 1 : 0;
      bytes[record.start + 24] = code;
      bytes[record.start + 105] = mismatchedWhiskerMirror && index === 0 ? 2 : code;
      bytes[record.start + 125] = boxSelector ?? code;
    });
  }
  archive.file(graphPath, bytes);
  return archive.generateAsync({ type: 'nodebuffer' });
}

module.exports = { makeCategoricalRowsFixture };
