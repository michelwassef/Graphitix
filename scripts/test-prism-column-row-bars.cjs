'use strict';
// Regression from a user-supplied Prism pair; no private scientific fixture is committed.
// Usage: node scripts/test-prism-column-row-bars.cjs <project.prism> <project.pzfx>
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Blob } = require('node:buffer');
const { execFileSync } = require('node:child_process');

const [modernPath, pzfxPath] = process.argv.slice(2);
if (!modernPath || !pzfxPath) {
  console.error('Usage: node scripts/test-prism-column-row-bars.cjs <project.prism> <project.pzfx>');
  process.exit(2);
}
for (const file of [modernPath, pzfxPath]) assert.ok(fs.statSync(file).isFile(), file);

global.window = global;
global.JSZip = require('../libs/jszip.min.js');
global.pako = require('../libs/pako.min.js');
global.alert = () => {};
global.FileReader = class {
  readAsArrayBuffer(file) {
    file.arrayBuffer().then(buffer => this.onload({ target: { result: buffer } }), error => this.onerror(error));
  }
};
require('../js/shared/prismBinary.js');
require('../js/shared/tableImport.js');
const styleModel = require('../js/components/boxIndexedStylesModel.js');
const prismBinary = require('../js/shared/prismBinary.js');

// A test-only XML DOM adapter; no XML dependency added to the application.
// Python's standard-library parser produces a bounded, deterministic tree for the fixture.
const xmlTree = JSON.parse(execFileSync(process.env.PYTHON || 'python', ['-c', `
import sys,json,xml.etree.ElementTree as ET
root=ET.parse(sys.argv[1]).getroot()
def node(e):
 return {'name':e.tag.rsplit('}',1)[-1],'attributes':dict(e.attrib),'text':e.text or '', 'children':[node(ch) for ch in e]}
print(json.dumps(node(root)))
`, pzfxPath], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }));
function mockElement(row) {
  const children = row.children.map(mockElement);
  const node = {
    nodeType: 1, localName: row.name, nodeName: row.name,
    attributes: Object.entries(row.attributes).map(([name, value]) => ({ localName: name, value })),
    childNodes: children, children,
    getAttribute(name) { return row.attributes[name] ?? null; },
    getElementsByTagName(name) {
      return children.flatMap(child => [
        ...(name === '*' || child.localName === name ? [child] : []),
        ...child.getElementsByTagName(name)
      ]);
    }
  };
  Object.defineProperty(node, 'textContent', {
    get() { return row.text + children.map(child => child.textContent).join(''); }
  });
  return node;
}
global.DOMParser = class {
  parseFromString() {
    const documentElement = mockElement(xmlTree);
    return {
      documentElement,
      getElementsByTagName(name) {
        return [ ...(name === '*' || documentElement.localName === name ? [documentElement] : []),
          ...documentElement.getElementsByTagName(name) ];
      }
    };
  }
};
async function importView(file, options) {
  const errors = [];
  const result = await global.Shared.tableImport.openFile({
    files: [Object.assign(new Blob([fs.readFileSync(file)]), { name: path.basename(file) })],
    dataset: {}
  }, {
    ...options,
    suppressPrismBatch: true,
    onRows: rows => ({ importedRows: rows }),
    onError: (error, message) => errors.push(error?.message || message)
  });
  assert.deepEqual(errors, [], `Unexpected import error in ${file}`);
  assert.ok(result?.importedRows, `Missing imported rows: ${file}`);
  return result;
}
function assertRowBars(view, caption) {
  const meta = view.prismMeta;
  const rows = view.importedRows;
  assert.equal(meta.tableType, 'column', `${caption} retains native Column format`);
  assert.equal(meta.tableFormat, 'grouped');
  assert.equal(meta.adapter, 'box-column-row-bars');
  assert.equal(meta.graphType, 'bar');
  assert.equal(meta.flipAxes, true);
  assert.equal(view.prismGraphBinary?.columnRowsAsGroups, true);
  assert.deepEqual(meta.groupLabels, ['inhibitors', 'mock']);
  assert.equal(meta.conditionLabels.length, 13);
  assert.equal(rows.length, 3);
  assert.ok(rows.every(row => row.length === 26));
  assert.deepEqual(rows[1].slice(0, 13), rows[1].slice(13));
  assert.equal(meta.prismDatasetPresentation?.length, 13);
  const raw = view.prismSourceTable?.data;
  assert.equal(raw?.length, 3, `${caption}: original Prism Column table retained`);
  for (let row = 0; row < 2; row++) {
    for (let dataset = 0; dataset < 13; dataset++) {
      const column = row * 13 + dataset;
      assert.equal(Number(rows[2][column]), Number(raw[row + 1][dataset + 1]),
        `${caption} source value mismatch for row ${row}, dataset ${dataset}`);
      const source = view.prismSourceBinding?.sourceCellMap?.sourceCells?.[2]?.[column];
      assert.ok(source, `${caption}: missing source-cell provenance at ${column}`);
      assert.equal(source.row, row);
      assert.equal(source.role, 'y');
    }
  }
  const styles = view.prismStyle?.seriesStyles || [];
  assert.equal(styles.length, 13);
  const mapped = styleModel.projectPrismSeries(styles, meta);
  assert.equal(mapped.length, 26);
  assert.deepEqual(mapped.map(style => style.dataSetIndex).sort((a, b) => a - b),
    Array.from({ length: 26 }, (_, i) => i));
  for (let dataset = 0; dataset < 13; dataset++) {
    const pair = mapped.filter(style => style.dataSetIndex % 13 === dataset);
    assert.equal(pair.length, 2);
    assert.equal(pair[0].plotObjectId, pair[1].plotObjectId,
      'Both displayed rows retain the same native peptide plot ID');
  }
  return rows;
}
function assertFold(view) {
  assert.equal(view.prismMeta.adapter, 'box-single');
  assert.equal(view.prismMeta.tableType, 'column');
  assert.equal(view.prismMeta.tableFormat, 'single');
  assert.equal(view.prismMeta.graphType, 'bar');
  assert.equal(view.prismMeta.flipAxes, true);
  assert.notEqual(view.prismGraphBinary?.columnRowsAsGroups, true);
  assert.equal(view.importedRows[0].length, 13);
  assert.equal(view.importedRows.length, 2);
  for (let i = 0; i < 13; i++) {
    const nativeColumn = view.prismSourceTable.data[0].indexOf(view.importedRows[0][i]);
    assert.ok(nativeColumn >= 0, 'Native Fold changes dataset must remain linked by title');
    assert.equal(Number(view.importedRows[1][i]), Number(view.prismSourceTable.data[1][nativeColumn]),
      'Fold changes must not be transposed or recomputed');
  }
}
(async () => {
  const modernBytes = fs.readFileSync(modernPath);
  const zip = await global.JSZip.loadAsync(modernBytes);
  const document = JSON.parse(await zip.file('document.json').async('string'));
  const byTitle = (collection, title) => document.sheets[collection]
    .find(id => document.sheetAttributesMap[id]?.title === title);
  const relative = await importView(modernPath, {
    prismGraphId: byTitle('graphs', 'Relative abundances'),
    prismTableId: byTitle('data', 'Relative abundances')
  });
  const graphId = byTitle('graphs', 'Relative abundances');
  const graphBytes = new Uint8Array(await zip.file(`graphs/${graphId}/data.bin`).async('uint8array'));
  const parsed = prismBinary.parseOuter(graphBytes);
  const plot = parsed.records.find(record => record.type === 0x8028 && record.size === 144);
  assert.ok(plot, 'Expected native Prism plot records');
  const damagedMode = graphBytes.slice();
  // Deliberately falsify one independent plot-mode field: a matching graph
  // header alone must never trigger the row-as-bars adapter.
  new DataView(damagedMode.buffer).setUint16(plot.start + 10, 0, true);
  const negative = await prismBinary.inspect(damagedMode, payload => global.pako.inflate(payload));
  assert.notEqual(negative?.columnRowsAsGroups, true);
  assert.notEqual(negative?.columnGraphType, 'bar');
  const modernRows = assertRowBars(relative, '.prism');
  assert.deepEqual(styleModel.projectPrismSeries([{ dataSetIndex: 13 }], relative.prismMeta), [],
    'Out-of-range native plot records must not style a different group');
  assertFold(await importView(modernPath, {
    prismGraphId: byTitle('graphs', 'Fold changes'),
    prismTableId: byTitle('data', 'Fold changes')
  }));
  const legacy = await importView(pzfxPath, { prismTableId: 'Table1' });
  const legacyRows = assertRowBars(legacy, '.pzfx');
  for (let i = 0; i < 26; i++) {
    assert.equal(Number(modernRows[2][i]), Number(legacyRows[2][i]),
      'The two Prism formats must import the same 26 observations');
  }
  assertFold(await importView(pzfxPath, { prismTableId: 'Table0' }));
  console.log('PASS: modern + PZFX row-wise bars (13 categories × 2 source rows), source identity, values, styles and unchanged Fold changes');
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
