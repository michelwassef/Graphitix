'use strict';
const assert = require('node:assert/strict');

(async () => {
  const fs = require('node:fs');
  const { inflateSync } = require('node:zlib');
  const Zip = require('../libs/jszip.min.js');
  const binary = require('../js/shared/prismBinary.js');
  const file = process.argv[2] || process.env.GRAPHITIX_PRISM_SYMBOL_FIXTURE;
  if (!file) throw new Error('Provide the native Symbol Prism fixture path.');
  const zip = await Zip.loadAsync(fs.readFileSync(file));
  const fonts = binary.parseFontTable(await zip.file('misc/used_fonts.bin').async('uint8array')).fonts;
  const matched = [];
  for (const name of Object.keys(zip.files).filter(key => /^graphs\/[^/]+\/sheet\.json$/.test(key))) {
    const { title } = JSON.parse(await zip.file(name).async('string'));
    if (!['4A8A-RefRat', 'Copy of 4A8A-RefRat'].includes(title)) continue;
    const bytes = await zip.file(name.replace(/sheet\.json$/, 'data.bin')).async('uint8array');
    const graph = await binary.inspect(bytes, inflateSync, [], fonts);
    const label = graph.textObjects.find(item => item.role === 'yLabel');
    assert.strictEqual(graph.labels.yLabel, 'Reference Ratio (\uf071)');
    assert.strictEqual(graph.displayLabels.yLabel, 'Reference Ratio (\u03b8)');
    assert.deepStrictEqual(label.resolvedRuns.map(run => run.start), [0, 17, 20]);
    assert.deepStrictEqual(label.displayRuns.map(run => run.start), [0, 17, 18]);
    matched.push(title);
  }
  assert.deepStrictEqual(matched.sort(), ['4A8A-RefRat', 'Copy of 4A8A-RefRat']);
  console.log('Both native Symbol graphs verified.');
})().catch(error => { console.error(error); process.exitCode = 1; });
