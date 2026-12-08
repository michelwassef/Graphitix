'use strict';

const fs = require('node:fs');
const path = require('node:path');
const JSZip = require('jszip');
const zlib = require('node:zlib');
const binary = require('../js/shared/prismBinary');

// Public controlled inputs only. The horizontal overlay signature is verified
// separately against a native Prism export; no private project is embedded.
async function makeColumnBarFixture({ overlay = true, flipped = false } = {}) {
  const name = overlay ? 'individual-baseline-bar-plus-individual-value-overlay.prism'
    : `individual-baseline-bar${flipped ? '-flipped' : ''}.prism`;
  const file = path.join(__dirname, '../__tests__/fixtures/prism-binary/v10/controlled', name);
  const bytes = fs.readFileSync(file);
  if (!overlay || !flipped) return bytes;
  const zip = await JSZip.loadAsync(bytes);
  const member = Object.keys(zip.files).find(key => /^graphs\/.*\/data.bin$/.test(key));
  const graph = await zip.file(member).async('uint8array');
  const outer = binary.parseOuter(graph);
  const header = outer.records.find(record => record.type === 0x0013 && record.size === 48);
  new DataView(graph.buffer, graph.byteOffset, graph.byteLength).setUint16(header.start + 42, 14, true);
  zip.file(member, graph);
  return zip.generateAsync({ type: 'nodebuffer' });
}

// These are controlled record probes, not independently authored Prism graphs.
// The selector and control bytes are taken from native Save As witnesses.
async function makeCenterOnlyBarFixture({ family, sourceFormat, metric, mixed = false }) {
  const metrics = {
    'mean-point': [132, 0, 0], 'median-point': [140, 4, 0], 'geo-mean': [137, 0, 32]
  };
  if(!['column', 'grouped'].includes(family) || !['prism', 'pzfx'].includes(sourceFormat)
    || !Object.hasOwn(metrics, metric)) throw new Error('Unsupported controlled Bar fixture request.');
  const grouped = family === 'grouped';
  const folder = !grouped && sourceFormat === 'pzfx' ? 'matched-pzfx' : 'controlled';
  const name = `${grouped ? 'grouped-individual-2-bar-bidirectional' : 'individual-baseline-bar'}.${sourceFormat}`;
  const original = fs.readFileSync(path.join(__dirname, '../__tests__/fixtures/prism-binary/v10', folder, name));
  const patch = source => {
    const bytes = Uint8Array.from(source);
    const outer = binary.parseOuter(bytes);
    const plots = outer.records.filter(record => record.type === 0x8028 && record.size === 144);
    const selector = outer.records.find(record => record.type === 0x009e && record.size === 142);
    const expectedCount = grouped ? 2 : 3;
    if(plots.length !== expectedCount || !selector
      || binary.extractColumnGraphPresentation(outer)?.graphType !== 'bar'
      || !binary.extractSeriesPlotModes(outer).every(mode => mode.barSummary === 'mean-sd')){
      throw new Error('Controlled Bar seed no longer has the expected profile.');
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for(const [index, plot] of plots.entries()){
      const [, center, flags] = metrics[mixed && index === 0 ? 'geo-mean' : metric];
      view.setUint16(plot.start + 12, 0, true);
      view.setUint8(plot.start + 14, 2);
      view.setUint8(plot.start + 19, 1);
      view.setUint16(plot.start + 58, (grouped ? 14 : 12) | (center << 8), true);
      view.setUint16(plot.start + 110, 3, true);
      view.setUint16(plot.start + 112, (grouped ? 0 : 0x0800) | flags, true);
    }
    bytes[selector.start + 12] = metrics[metric][0];
    return bytes;
  };
  if(sourceFormat === 'prism'){
    const zip = await JSZip.loadAsync(original);
    const doc = JSON.parse(await zip.file('document.json').async('string'));
    if(doc.sheets.graphs.length !== 1) throw new Error('Expected one controlled native graph.');
    const member = `graphs/${doc.sheets.graphs[0]}/data.bin`;
    zip.file(member, patch(await zip.file(member).async('uint8array')));
    return { name, original, bytes: await zip.generateAsync({ type: 'nodebuffer' }) };
  }
  const xml = original.toString('utf8');
  const template = /(<Template\b[^>]*>)([\s\S]*?)(<\/Template>)/gi;
  if([...xml.matchAll(template)].length !== 1) throw new Error('Expected one controlled PZFX template.');
  const next = xml.replace(template, (_match, start, body, end) => {
    const decoded = zlib.inflateSync(Buffer.from(body.replace(/\s/g, ''), 'base64'));
    return start + zlib.deflateSync(patch(decoded)).toString('base64') + end;
  });
  return { name, original, bytes: Buffer.from(next, 'utf8') };
}

module.exports = { makeColumnBarFixture, makeCenterOnlyBarFixture };
