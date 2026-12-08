'use strict';

// Prism-authored cross-transport oracle. The native projects and their PZFX
// exports stay outside this repository; no external computed result is loaded.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const Zip = require('../libs/jszip.min.js');
const model = require('../js/shared/prismSourceModel.js');
const { inspectFile } = require('./prism-semantic-projection-fixtures.cjs');

function nativeXCells(csv){
  return csv.trim().split(/\r?\n/).map(row => {
    const cells = row.split(',');
    assert.ok(cells.length >= 3 && /^\d+:\d{2}:\d{2}$/.test(cells[1]), row);
    return cells[1];
  });
}
function pzfxHours(xml){
  const match = /<XColumn\b[^>]*>[\s\S]*?<Subcolumn>([\s\S]*?)<\/Subcolumn>/i.exec(xml);
  assert.ok(match, 'The independently authored PZFX XColumn must exist');
  const values = [...match[1].matchAll(/<d>([^<]*)<\/d>/g)].map(item => Number(item[1]));
  assert.ok(values.length > 0 && values.every(Number.isFinite), 'PZFX must contain numeric hours');
  return values;
}
async function inspectNative(filename){
  const zip = await Zip.loadAsync(await fs.readFile(filename), { checkCRC32: true });
  const doc = JSON.parse(await zip.file('document.json').async('string'));
  const sheets = doc.sheets.data;
  const typed = [];
  for(const sheetId of sheets){
    const sheet = JSON.parse(await zip.file(`data/sheets/${sheetId}/sheet.json`).async('string'));
    if(sheet.table.xDataSetFormat !== 'timeSpan') continue;
    const table = sheet.table;
    const csv = await zip.file(`data/tables/${table.uid}/data.csv`).async('string');
    const cells = nativeXCells(csv);
    const projected = model.projectNativeTemporalX({
      nativeFormat: table.xDataSetFormat,
      dateTimeConversion: sheet.dateTimeConversion,
      documentFormatVersion: doc.formatVersion,
      prismVersion: doc.createdBy?.version,
      values: cells
    });
    assert.equal(projected?.status, 'projected', `${filename}: expected validated typed X`);
    assert.equal(projected.descriptor.nativeWriteSupported, false);
    assert.deepEqual(projected.values.map(Number), [9,12,15,18,21,24,27,30,33]);
    assert.equal(cells[5], '24:00:00', 'Original clock storage must not be overwritten');
    typed.push({ sheetId, original: cells, projected: projected.values.map(Number) });
  }
  assert.equal(typed.length, 1, `${filename}: exactly one verified temporal table`);
  const parsed = await inspectFile(filename);
  assert.deepEqual(parsed.errors, []);
  const graph = parsed.result.prismImportViews.find(view => view.title === 'Mitotic Index');
  assert.ok(graph, 'Prism-native Mitotic Index graph must be present');
  const selected = await inspectFile(filename, { prismGraphId: graph.graphId });
  assert.deepEqual(selected.errors, []);
  assert.equal(selected.result.prismMeta?.prismXCoordinate?.kind, 'elapsed-time',
    'Selected graph must carry canonical typed coordinates');
  assert.equal(selected.result.prismMeta.prismXCoordinate.nativeWriteSupported, false);
  assert.equal(selected.result.prismMeta.component, 'line');
  return typed[0];
}

async function run(){
  const atlas = process.argv[2] && path.resolve(process.argv[2]);
  if(!atlas) throw new Error('Usage: node scripts/test-prism-atlas-temporal-x.cjs ATLAS_DIRECTORY');
  const pristine = await inspectNative(path.join(atlas, 'mitotic-index/mitotic-index.prism'));
  const merged = await inspectNative(path.join(atlas,
    'multiple-graph-types-merged/multiple-graph-types-merged.prism'));
  assert.deepEqual(merged.projected, pristine.projected, 'Merged atlas transport must agree');
  const pzfx = pzfxHours(await fs.readFile(path.join(atlas, 'mitotic-index/mitotic-index.pzfx'), 'utf8'));
  assert.deepEqual(pristine.projected, pzfx, 'Native numeric view must equal independently authored PZFX');
  const base = {
    nativeFormat: 'timeSpan', documentFormatVersion: '1-2-0', prismVersion: '99.0.0',
    dateTimeConversion: { units: 'Hours', flags: ['ZERO_DATE'], zeroDate: '1601-01-01 09:00:00' },
    values: ['9:00:00', '24:00:00']
  };
  assert.equal(model.projectNativeTemporalX({ ...base, nativeFormat: 'y_single' }), null);
  const tickDescriptor = model.projectNativeTemporalX(base).descriptor;
  for(const [value, expected] of [[9,'9:00'],[24,'24:00'],[27,'3:00'],[33,'9:00'],[36,'12:00']]){
    assert.equal(model.formatTemporalXTick(tickDescriptor, value), expected);
  }
  assert.equal(model.formatTemporalXTick(null, 9), null);
  assert.equal(model.formatTemporalXTick(tickDescriptor, 'not-number'), null);

  for(const invalid of [
    { documentFormatVersion: '1-3-0' },
    { prismVersion: '11.0.0.1' },
    { dateTimeConversion: { ...base.dateTimeConversion, units: 'Seconds' } },
    { values: ['9:00:00', 'not-a-time'] },
    { values: ['9:00:00', '24:60:00'] }
  ]){
    assert.equal(model.projectNativeTemporalX({ ...base, ...invalid })?.status, 'unsupported');
  }
  const other = await inspectFile(path.join(atlas, 'area-fills/area-fills.prism'));
  assert.deepEqual(other.errors, []);
  assert.ok(!other.result.prismMeta?.prismXCoordinate, 'Ordinary XY tables remain untransformed');
  console.log(JSON.stringify({ status: 'PASS', independentNativeProjects: 2,
    crossTransport: 'native .prism numeric hours == Prism-authored .pzfx numeric hours',
    originalCoordinateCount: pristine.original.length, rejectedUnverifiedProfiles: 5,
    ordinaryXYNegativeControl: true, rawNativeCellPreservation: true,
    computedPrismResultsImported: false }, null, 2));
}
run().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
