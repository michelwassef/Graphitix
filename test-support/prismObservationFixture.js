'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const JSZip = require('../libs/jszip.min.js');
const binary = require('../js/shared/prismBinary.js');

// Synthetic records on the public controlled fixture. No personal project data.
async function makeObservationFixture({ labels: labelMode = 'all' } = {}){
  const zip = await JSZip.loadAsync(await fs.readFile(path.join(__dirname,
    '../__tests__/fixtures/prism-binary/v10/controlled/scatter-graph.prism')));
  const member = Object.keys(zip.files).find(name => /^graphs\/[^/]+\/data\.bin$/.test(name));
  const bytes = Buffer.from(await zip.file(member).async('uint8array'));
  const outer = binary.parseOuter(bytes);
  const sheetMember = Object.keys(zip.files).find(name => /^data\/sheets\/[^/]+\/sheet\.json$/.test(name));
  const sheet = JSON.parse(await zip.file(sheetMember).async('string'));
  const rowTitlesId = '11111111-2222-4333-8444-555555555555';
  sheet.table.rowTitlesDataSet = rowTitlesId;
  zip.file(sheetMember, JSON.stringify(sheet));
  zip.file(`data/sets/${rowTitlesId}.json`, JSON.stringify({ '@class': 'DataSet',
    '$id': 'sheets/data_sheet/data_table/data_set.schema.json', uid: rowTitlesId, fenID: 10,
    format: 'text', title: 'Sample', attributes: [],
    replicates: [{ '@class': 'DriverReplicate', valueType: 'text', commonAttributes: [], firstRow: 0, lastRow: 9 }] }));
  const tableRoot = `data/tables/${sheet.table.uid}`;
  const content = JSON.parse(await zip.file(`${tableRoot}/content.json`).async('string'));
  content.numberOfColumns += 1;
  zip.file(`${tableRoot}/content.json`, JSON.stringify(content));
  const csv = await zip.file(`${tableRoot}/data.csv`).async('string');
  zip.file(`${tableRoot}/data.csv`, csv.trimEnd().split(/\r?\n/).map((row, index) =>
    `${index < 2 ? 'duplicate' : index === 2 ? '' : `sample ${index + 1}`},${row}`).join('\r\n') + '\r\n');
  const geometry = binary.extractAxisGeometry(outer);
  const plotObjectId = binary.extractSeriesStyles(outer, null).find(item => item.dataSetIndex === 0).plotObjectId;
  const plot = outer.records.find(record => record.type === 0x8028 && bytes.readUInt16LE(record.start) === plotObjectId);
  bytes[plot.start + 113] = (bytes[plot.start + 113] & 0x7f) | (labelMode === 'none' ? 0 : 0x80);
  const record = (type, data) => {
    const header = Buffer.alloc(6);
    header.writeUInt16LE(type); header.writeUInt32LE(data.length, 2);
    return Buffer.concat([header, data]);
  };
  const markerCount = labelMode === 'one' ? 10 : 2;
  const markers = Buffer.alloc(12 + markerCount * 249);
  markers.writeUInt32LE(plotObjectId); markers.writeUInt32LE(markerCount, 4); markers.writeUInt32LE(249, 8);
  for(let index = 0; index < markerCount; index++){
    markers.writeUInt32LE(index, 12 + index * 249 + 8);
    markers[12 + index * 249 + 35] = labelMode === 'all' || (labelMode === 'one' && index === 1) ? 0x80 : 0;
  }
  [[251, 1, 6, 255], [0, 0, 255, 255]].forEach((color, index) => {
    markers.writeUInt32LE(index, 12 + index * 249 + 8);
    Buffer.from(color).copy(markers, 12 + index * 249 + 165);
  });
  const labels = Buffer.alloc(56 + 10 * 32);
  labels.writeUInt32LE(plotObjectId, 8); labels.writeUInt32LE(10, 16); labels.writeUInt32LE(12, 40);
  for(let index = 0; index < 10; index++){
    const start = 56 + index * 32;
    labels.writeInt32LE(Math.round(geometry.x.storedUnits * (0.05 + index * 0.08)), start + 4);
    labels.writeInt32LE(Math.round(geometry.y.storedUnits * 0.5), start + 8);
    labels.writeInt32LE(Math.round(geometry.y.storedUnits * 0.5), start + 16);
    // Deliberately unrelated label-object sequence: it must not select a row.
    labels.writeUInt32LE(16 + index * 2, start + 20);
  }
  const font = Buffer.alloc(12); font.writeFloatLE(12, 4); font.writeUInt32LE(plotObjectId, 8);
  const insertion = outer.records.find(item => item.type === 0x0852).offset;
  zip.file(member, Buffer.concat([bytes.subarray(0, insertion), record(0x00AE, markers),
    record(0x009D, labels), record(0x209D, font), bytes.subarray(insertion)]));
  return { buffer: await zip.generateAsync({ type: 'nodebuffer' }), plotObjectId };
}

module.exports = { makeObservationFixture };
