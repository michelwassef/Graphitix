'use strict';
// Typed grouped-bar presentation regression. Uses repository-controlled Prism
// fixtures; derives the scatter-family/bar-overlay record combination without
// redistributing the user's private project files.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const binary = require('../js/shared/prismBinary.js');

const fixtures = path.join(__dirname, '..', '__tests__', 'fixtures', 'prism-binary', 'v10', 'controlled');
function template(filename){
  const xml = fs.readFileSync(path.join(fixtures, filename), 'utf8');
  const source = xml.match(/<Template\b[^>]*>([\s\S]*?)<\/Template>/i);
  assert.ok(source, `Missing Prism template in ${filename}`);
  return Uint8Array.from(zlib.inflateSync(Buffer.from(source[1].replace(/\s/g, ''), 'base64')));
}
function plotRecords(bytes){
  const outer = binary.parseOuter(bytes);
  assert.ok(outer);
  const plots = outer.records.filter(record => record.type === 0x8028 && record.size === 144);
  const styles = outer.records.filter(record => record.type === 0x009c && record.size === 313);
  assert.equal(plots.length, 2);
  assert.equal(styles.length, 2);
  return { outer, plots, styles };
}
const seed = template('grouped-individual-2-bar-bidirectional.pzfx');
const original = binary.parseOuter(seed);
assert.equal(binary.extractColumnGraphType(original), 'bar');
assert.equal(binary.extractColumnPointMode(original), 'none');

// The two independently authored grouped plots already contain a verified
// mode=1/presentation=5/SD/error-direction=2 record. Preserve all of those
// fields and change only the native body family and observation draw flag.
const scatterBars = Uint8Array.from(seed);
const { plots, styles } = plotRecords(scatterBars);
for(const style of styles){
  scatterBars[style.start + 67] = 3;  // native Strip body family
  scatterBars[style.start + 297] = 3; // matching independently stored mirror
  scatterBars[style.start + 15] |= 0x10; // visible bar body
}
for(const plot of plots){ scatterBars[plot.start + 58] = 12; }
const outer = binary.parseOuter(scatterBars);
const presentation = binary.extractColumnGraphPresentation(outer);
assert.deepEqual(presentation, {
  graphType: 'bar', flipAxes: false, groupLayout: 'interleaved', signature: [1, 1, 1, 1],
  pointMode: 'overlay', presentation: 'grouped-individual-values-with-mean-sd-bars'
});
assert.equal(binary.extractColumnPointMode(outer), 'overlay');
const pointsOnly = Uint8Array.from(scatterBars);
for(const style of styles) pointsOnly[style.start + 15] &= ~0x10;
assert.equal(binary.extractColumnGraphType(binary.parseOuter(pointsOnly)), 'strip');
pointsOnly[styles[0].start + 15] |= 0x10;
assert.equal(binary.extractColumnGraphType(binary.parseOuter(pointsOnly)), '');
assert.equal(binary.extractSeriesStyles(outer).filter(style => style.symbolVisible).length, 2);
assert.ok(binary.extractSeriesPlotModes(outer).every(plot => plot.errorCode === 1 && plot.errorDirectionCode === 2));

// Neither the body family nor a bar-like plot code alone is sufficient.
for(const invalid of [
  bytes => { bytes[plots[0].start + 12] = 0; }, // no SD uncertainty
  bytes => { bytes[plots[0].start + 110] = 3; }, // one plot is scatter-only
  bytes => { bytes[plots[0].start + 58] = 14; }, // mismatched observation mode
  bytes => { bytes[styles[0].start + 297] = 1; } // conflicting body mirror
]){
  const changed = Uint8Array.from(scatterBars);
  invalid(changed);
  assert.notEqual(binary.extractColumnGraphType(binary.parseOuter(changed)), 'bar');
}
assert.equal(binary.extractColumnGraphType(binary.parseOuter(template('grouped-individual-2.pzfx'))), 'strip');
assert.equal(binary.extractColumnGraphType(binary.parseOuter(template('grouped-individual-2-boxplot.pzfx'))), 'box');

// Prism's optional 321-byte style suffix can legitimately contain two
// zero words. Growth remains a valid PCFF record, not a guessed blob scan.
const longStyle = Buffer.from(scatterBars);
const style = styles[0];
const next = Buffer.concat([
  longStyle.subarray(0, style.start + style.size),
  Buffer.alloc(8),
  longStyle.subarray(style.start + style.size)
]);
next.writeUInt32LE(321, style.offset + 2);
assert.equal(binary.extractSeriesStyles(binary.parseOuter(next)).length, 2);
assert.equal(binary.extractColumnPointMode(binary.parseOuter(next)), 'overlay');
const broken = Buffer.from(next);
broken[style.start + style.size + 7] = 1;
assert.equal(binary.extractColumnGraphType(binary.parseOuter(broken)), '');

console.log('PASS grouped bars + individual observations native-family contract (12 assertions/cases)');
