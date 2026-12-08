'use strict';

// Independent Prism-authored atlas is supplied externally, never bundled.
// Tests the source-data capability boundary, not Prism rendering/writeback.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const Zip = require('../libs/jszip.min.js');
const sourceModel = require('../js/shared/prismSourceModel.js');
const { inspectFile } = require('./prism-semantic-projection-fixtures.cjs');

async function main(){
  if(!process.argv[2]){
    throw new Error('Usage: node scripts/test-prism-atlas-input-schema.cjs EXTRACTED_ATLAS_DIRECTORY');
  }
  const atlas = path.resolve(process.argv[2]);
  const project = path.join(atlas, 'odds-ratio', 'odds-ratio.prism');
  const pzfx = path.join(atlas, 'odds-ratio', 'odds-ratio.pzfx');
  const archive = await Zip.loadAsync(await fs.readFile(project), { checkCRC32: true });
  const document = JSON.parse(await archive.file('document.json').async('string'));
  const sheetId = document.sheets.data[0];
  const sheet = JSON.parse(await archive.file(`data/sheets/${sheetId}/sheet.json`).async('string'));
  assert.equal(sheet.table.format, 'grouped');
  assert.equal(sheet.table.dataFormat, 'y_high_low');
  const xml = await fs.readFile(pzfx, 'utf8');
  // The independent PZFX text has an explicit table schema. This is not
  // another Prism file reader; production parsing is exercised by existing
  // PZFX tests and is not replaced by this evidence assertion.
  assert.match(xml, /<Table\s[^>]*YFormat="upper-lower-limits"[^>]*TableType="TwoWay"/);
  const pzfxY = xml.match(/<YColumn\b[^>]*>([\s\S]*?)<\/YColumn>/)?.[1];
  assert.ok(pzfxY, 'Missing independently authored PZFX Y values');
  const pzfxColumns = [...pzfxY.matchAll(/<Subcolumn>([\s\S]*?)<\/Subcolumn>/g)]
    .map(match => [...match[1].matchAll(/<d>([^<]*)<\/d>/g)].map(cell => Number(cell[1])));
  assert.equal(pzfxColumns.length, 3);

  const shape = sourceModel.describeTableDataFormat(sheet.table.dataFormat);
  assert.equal(shape.kind, 'entered-limits');
  assert.equal(shape.valueOrigin, 'externally-provided');
  assert.equal(shape.requiresUnsupportedInputModel, true);
  assert.deepEqual(shape.columnRoles, ['estimate', 'upper-limit', 'lower-limit']);
  assert.ok(Object.isFrozen(shape) && Object.isFrozen(shape.columnRoles));
  assert.equal(sourceModel.describeTableDataFormat('y_plus_minus').kind, 'entered-offsets');
  assert.equal(sourceModel.describeTableDataFormat('y_sd_n').kind, 'entered-summary');
  assert.equal(sourceModel.describeTableDataFormat('y_replicates').requiresUnsupportedInputModel, false);
  assert.equal(sourceModel.describeTableDataFormat('y_single').valueOrigin, 'observations');
  assert.equal(sourceModel.describeTableDataFormat('unknown_future_format').kind, 'unknown');

  const inspected = await inspectFile(project);
  assert.deepEqual(inspected.errors, []);
  const actual = inspected.result;
  assert.equal(actual.prismTables.length, 1);
  assert.equal(actual.prismTables[0].prismMeta.supported, false);
  assert.deepEqual(actual.prismTables[0].prismMeta.dataShape, shape);
  assert.match(actual.prismTables[0].prismMeta.unsupportedReason, /entered estimates and upper\/lower limits/);
  assert.equal(actual.prismNativeTableViews.length, 1);
  const table = actual.prismNativeTableViews[0];
  assert.equal(table.readOnly, true);
  assert.equal(table.supported, false);
  assert.deepEqual(table.dataShape, shape);
  assert.deepEqual(table.physicalColumns.map(column => column.semanticRole),
    [null, 'estimate', 'upper-limit', 'lower-limit']);
  // Native Prism CSV stores center, positive upper offset, positive lower
  // offset. The separate original PZFX stores the absolute displayed limits.
  assert.equal(table.nativeCsvIntervalEncoding, 'offsets-from-estimate');
  const storedOffsets = [[1.3, 3, 0.6], [1.5, 0.6, 0.3], [2.5, 0.5, 0.4]];
  table.physicalRows.slice(0, 3).forEach((row, i) => {
    row.slice(1, 4).forEach((cell, j) => {
      assert.ok(Math.abs(Number(cell) - storedOffsets[i][j]) < 1e-12,
        'Native CSV offset differs from original source evidence');
    });
  });
  const independentlyExpected = pzfxColumns[0].map((_, row) =>
    pzfxColumns.map(column => column[row]));
  assert.deepEqual(table.physicalRows.slice(0, 3).map((_, rowIndex) =>
    table.physicalColumns.slice(1).map(column =>
      Number(sourceModel.nativeTableDisplayValue(table, rowIndex, column)))),
    independentlyExpected, 'Native CSV display must equal original PZFX absolute limits');
  assert.equal(sourceModel.nativeTableDisplayValue(table, 0, table.physicalColumns[1]),
    '1.3', 'Read-only estimate display must not expose Prism CSV float noise');
  assert.notEqual(table.physicalRows[0][1], '1.3',
    'The canonical source row must retain its original precision');
  assert.equal(Number(table.physicalRows[0][2]), 3,
    'Read-only presentation must never replace the stored upper offset');
  assert.equal(sourceModel.nativeTableDisplayValue({ ...table,
    nativeCsvIntervalEncoding: 'unverified' }, 0, table.physicalColumns[2]),
    table.physicalRows[0][2], 'Unknown native profiles must not guess an offset encoding');
  assert.equal(actual.prismNativeGraphInventory.length, 2);
  for(const graph of actual.prismNativeGraphInventory){
    assert.deepEqual(graph.sourceDataShape, shape);
  }
  for(const view of actual.prismImportViews){
    assert.equal(view.prismMeta.supported, false);
    assert.equal(view.prismMeta.dataShape?.kind, 'entered-limits');
    assert.match(view.prismMeta.unsupportedReason, /upper\/lower limits/);
  }
  assert.equal(actual.prismImportViews.length, 2);

  // A different Prism project with ordinary observations must remain
  // importable; the table-shape gate is not a graph-family discriminator.
  const ordinary = await inspectFile(path.join(atlas, 'column-animals', 'column-animals.prism'));
  assert.deepEqual(ordinary.errors, []);
  assert.ok(ordinary.result.prismTables.every(item => item.prismMeta.supported !== false));
  assert.ok(ordinary.result.prismTables.every(item =>
    item.prismMeta.dataShape?.requiresUnsupportedInputModel === false));
  console.log('PASS: independent Prism/PZFX entered limits recognized; native estimates/limits preserved read-only; two graph views blocked; ordinary Column/Grouped unaffected');
}

main().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
