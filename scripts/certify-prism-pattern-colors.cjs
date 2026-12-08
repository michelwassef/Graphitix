'use strict';
// Bounded native evidence for background-only and ink-only codec edits.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const Zip = require('../libs/jszip.min.js');
const binary = require('../js/shared/prismBinary.js');
const { read } = require('./probe-prism-fill-patterns.cjs');
const codec = require('../js/shared/prismCodec.js');
const { runNative } = require('./certify-prism-native.cjs');
const { quote, dataUnchanged } = require('./probe-prism-native-precedence.cjs');
const { pixels } = require('./verify-prism-parameter-probes.cjs');
const root = process.env.PRISM_ATLAS_ROOT || 'C:/Users/Michel/Documents/Prism-compatibility-atlas-20261113';
const out = path.join(root, 'decoding-production/native-fill-patterns/color-writeback');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

async function main() {
  await fs.mkdir(out, { recursive: true });
  const source = await read(path.join(process.env.PRISM_PATTERN_ROOT || 'C:/Users/Michel/Documents/patterns',
    'barplot-pattern-1.prism'));
  const before = (await binary.inspect(source.raw, bytes => globalThis.pako.inflate(bytes))).seriesStyles[0];
  const cases = [
    { name: 'background', field: 'fillColor', value: `rgba(230,30,60,${128 / 255})`, expected: [230, 30, 60, 128],
      untouched: 'patternColor', editPath: '/payload/config/colors/0', reference: 'fillcolor-both-opened.png' },
    { name: 'ink', field: 'patternColor', value: '#1eb43c', expected: [30, 180, 60, 255],
      untouched: 'fillColor', editPath: '/payload/config/shapeStyles/0/fillPatternColor', reference: 'patterncolor-both-opened.png' }
  ];
  const images = [];
  for (const item of cases) {
    const options = { component: 'box', graphType: 'bar', tableFormat: 'column' };
    const baseline = codec.readGraphStyleBaseline(source.raw, item.editPath, options);
    if (!baseline.found) throw new Error('Native color edit baseline is unavailable.');
    const patched = codec.patchGraphStyleFields(source.raw, [{ path: item.editPath,
      baseline: baseline.value, value: item.value }], options);
    const zip = await Zip.loadAsync(source.bytes);
    zip.file(source.member, patched.after);
    item.file = path.join(out, item.name + '.prism');
    item.saved = path.join(out, item.name + '-resaved.prism');
    item.commands = [];
    await fs.writeFile(item.file, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
    for (const stage of ['opened', 'reopened']) {
      const png = path.join(out, item.name + '-' + stage + '.png');
      images.push(png);
      item.commands.push('Open ' + quote(stage === 'opened' ? item.file : item.saved), 'GoTo G, 1',
        'ExportPNG ' + quote(png) + ' 300');
      if (stage === 'opened') item.commands.push('Save ' + quote(item.saved));
      item.commands.push('Close');
    }
    images.push(path.join(root, 'decoding-production/native-fill-patterns', item.reference));
  }
  const native = [];
  for (const item of cases) native.push(await runNative(item.commands, 'pattern-color-' + item.name, out));
  const paint = await pixels(images), observations = [];
  for (const item of cases) {
    const saved = await read(item.saved);
    const after = (await binary.inspect(saved.raw, bytes => globalThis.pako.inflate(bytes))).seriesStyles[0];
    const opened = paint[path.join(out, item.name + '-opened.png')];
    const reopened = paint[path.join(out, item.name + '-reopened.png')];
    const reference = paint[path.join(root, 'decoding-production/native-fill-patterns', item.reference)];
    observations.push({ name: item.name,
      changedParameterMatches: JSON.stringify(after[item.field].rgba) === JSON.stringify(item.expected),
      independentColorPreserved: JSON.stringify(after[item.untouched].rgba) === JSON.stringify(before[item.untouched].rgba),
      matchesIndependentReference: opened.pixelHash === reference.pixelHash && JSON.stringify(opened.size) === JSON.stringify(reference.size),
      renderedReopen: opened.pixelHash === reopened.pixelHash && JSON.stringify(opened.size) === JSON.stringify(reopened.size),
      dataUnchanged: await dataUnchanged(source.zip, saved.zip),
      sourceUnchanged: hash(await fs.readFile(source.file)) === hash(source.bytes) });
  }
  const passed = observations.every(item => Object.entries(item).every(([key, value]) => key === 'name' || value === true));
  await fs.writeFile(path.join(out, 'report.json'), JSON.stringify({ passed, native, observations,
    scope: 'Direct source-bound codec color edits in the tested native patterned bar. Public ink/preset edit capability remains closed.' }, null, 2));
  console.log(JSON.stringify({ passed, observations, out }));
  if (!passed) process.exitCode = 1;
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
