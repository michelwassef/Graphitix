'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const JSZip = require('../libs/jszip.min.js');

global.window = global;
global.Shared = {};
global.JSZip = JSZip;
require('../js/shared/graphArchiveSchema.js');
require('../js/shared/dataViewPersistence.js');
require('../js/shared/graphArchive.js');
const archive = global.Shared.graphArchive;
const schema = global.Shared.graphArchiveSchema;

const tab = (title, data, datasetId = null) => ({ title, type: 'box',
  ...(datasetId ? { datasetId, linkGroupId: datasetId,
    linkedSourceData: data, dataBindings: [{ role: 'primary', datasetId }] } : {}),
  payload: { type: 'box', data, config: { title } } });
const matrix = () => [
  ['number', 'text', 'bool', 'special'],
  [3, '3', true, 'line 1\nline 2'],
  [-0, 0, false, 'quoted " text'],
  [null, undefined, NaN, Infinity],
  [-Infinity, '', [1, 'x'], { name: 'q', ok: true }],
  [], [''], [null], [7], ['', 2, 'comma,inside']
];
const createArchive = async (tabs, payloadMode = 'lite') => archive.buildArchiveBlob({
  scope: 'workspace', fileName: 'types.graph', useWorker: false, tabs,
  payloadMode, activeIndex: 0
});
const openArchive = async blob => archive.parseArchiveBuffer(await blob.arrayBuffer(), { fileName: 'types.graph' });

for (const mode of ['full', 'lite', 'adaptive']) {
  test(`independent ${mode} .graph restores every cell type and row shape`, async () => {
    const source = matrix();
    const blob = await createArchive([tab('Typed', source)], mode);
    const result = await openArchive(blob);
    assert.deepStrictEqual(result.session.tabs[0].payload.data, source);
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const manifest = JSON.parse(await zip.file('manifest.json').async('string'));
    const entry = manifest.tabs[0];
    assert.equal(manifest.version, 4);
    assert.equal(entry.files.rawCellTypes, `${entry.folder}/raw/cell-types.json`);
    assert.ok(zip.file(entry.files.rawCellTypes));
    const metadata = JSON.parse(await zip.file(entry.files.rawCellTypes).async('string'));
    assert.deepStrictEqual(metadata.rows.map(codes => codes.length), source.map(row => row.length));
    assert.equal(metadata.version, 1);
    assert.match(await zip.file(entry.files.rawCsv).async('string'), /quoted "" text/);
  });
}

test('non-matrix input is never irreversibly compacted to CSV strings', async () => {
  const cases = [[3, '3', false], { numeric: 3, literal: '3', enabled: true }, 12.5];
  for (const source of cases) {
    const blob = await createArchive([tab('Nonmatrix', source)], 'lite');
    const result = await openArchive(blob);
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const manifest = JSON.parse(await zip.file('manifest.json').async('string'));
    assert.equal(manifest.tabs[0].payloadMode, 'full');
    assert.deepStrictEqual(result.session.tabs[0].payload.data, source);
  }
});

test('v4 non-matrix archives reject absent, malformed or data-less authoritative JSON', async () => {
  const original = await createArchive([tab('Sets', { labelA: 'true', listA: 'null', count: '12' })]);
  for(const damage of ['remove', 'malformed', 'data-less', 'wrong-shape']){
    const zip = await JSZip.loadAsync(await original.arrayBuffer());
    const manifest = JSON.parse(await zip.file('manifest.json').async('string'));
    const file = manifest.tabs[0].files.payload;
    if(damage === 'remove') zip.remove(file);
    else if(damage === 'malformed') zip.file(file, '{');
    else zip.file(file, JSON.stringify(damage === 'data-less' ? {type:'box'} : {type:'box',data:[[1]]}));
    await assert.rejects(archive.parseArchiveBuffer(await zip.generateAsync({type:'arraybuffer'})), damage === 'malformed' ? SyntaxError : /authoritative non-matrix archive payload/i);
  }
});

test('non-JSON-stable non-matrix data fails closed rather than silently changing values', async () => {
  for (const value of [[NaN], [Infinity], [-0], { measured: NaN }]) {
    await assert.rejects(createArchive([tab('Unsafe', value)], 'lite'),
      /Non-matrix raw data cannot be saved losslessly/i);
  }
});

test('two linked tabs reuse one correctly typed source without copying it into their payloads', async () => {
  const source = [[3, '3', true], [-0, 0, false], [null, undefined, NaN], [Infinity, -Infinity, ''], [], ['']];
  const blob = await createArchive([tab('A', source, 'source-A'), tab('B', source, 'source-A')]);
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const manifest = JSON.parse(await zip.file('manifest.json').async('string'));
  assert.equal(manifest.version, 5);
  assert.equal(manifest.datasets.length, 1);
  assert.equal(manifest.datasets[0].cellTypesFile, 'datasets/source-A/cell-types.json');
  assert.ok(zip.file(manifest.datasets[0].cellTypesFile));
  assert.equal(manifest.tabs[0].files.rawCsv, null);
  const firstPayload = JSON.parse(await zip.file(manifest.tabs[0].files.payload).async('string'));
  assert.ok(!Object.hasOwn(firstPayload, 'data'));
  const result = await openArchive(blob);
  assert.deepStrictEqual(result.session.tabs[0].payload.data, source);
  assert.deepStrictEqual(result.session.tabs[1].payload.data, source);
});

test('linked dataset source-cell validation rejects unsupported objects before saving', async () => {
  await assert.rejects(createArchive([tab('A', [[{nested: 1}]], 'source')]),
    /Linked source cells must be plain scalar values/);
});

test('linked tabs with identical CSV but contradictory underlying cell types cannot be archived', async () => {
  await assert.rejects(createArchive([
    tab('A', [[3]], 'shared'), tab('B', [['3']], 'shared')
  ]), /contradictory source data/i);
});

test('legacy v3/v4/v5 archives without typed sidecars remain readable with legacy CSV string behavior', async () => {
  for (const version of [3, 4, 5]) {
    const datasetId = version === 5 ? 'linked' : null;
    const tabs = datasetId ? [tab('A', [[3, '3']], datasetId)] : [tab('A', [[3, '3']])];
    const original = await createArchive(tabs);
    const zip = await JSZip.loadAsync(await original.arrayBuffer());
    const manifest = JSON.parse(await zip.file('manifest.json').async('string'));
    if (datasetId) {
      zip.remove(manifest.datasets[0].cellTypesFile);
      delete manifest.datasets[0].cellTypesFile;
    } else {
      zip.remove(manifest.tabs[0].files.rawCellTypes);
      delete manifest.tabs[0].files.rawCellTypes;
      const tabInfo = JSON.parse(await zip.file(manifest.tabs[0].files.tab).async('string'));
      delete tabInfo.files.rawCellTypes;
      zip.file(manifest.tabs[0].files.tab, JSON.stringify(tabInfo));
    }
    manifest.version = version;
    zip.file('manifest.json', JSON.stringify(manifest));
    const legacy = await zip.generateAsync({ type: 'arraybuffer' });
    const loaded = await archive.parseArchiveBuffer(legacy, {fileName:'legacy.graph'});
    assert.deepStrictEqual(loaded.session.tabs[0].payload.data, [['3', '3']]);
  }
});

test('v3 full workspaces retain original JSON payloads and owner metadata', async () => {
  const zip = new JSZip();
  const tabs = [
    { type: 'box', data: [['A', 'B'], [3, '3'], [null, true]], config: { stats: { alpha: 0.05 } } },
    { type: 'venn', data: { labelA: 'A', listA: 'x\ny' }, config: { title: 'Sets' } }
  ];
  const entries = tabs.map((payload, index) => {
    const folder = `tabs/${index}`;
    const files = { payload: `${folder}/payload.json`, layout: `${folder}/layout.json`,
      preview: `${folder}/preview.json`, renderCache: `${folder}/render-cache.json`, uiState: `${folder}/ui-state.json` };
    zip.file(files.payload, JSON.stringify(payload));
    zip.file(files.layout, JSON.stringify({ width: 360 + index }));
    zip.file(files.preview, JSON.stringify({ markup: `<svg data-index="${index}"/>` }));
    zip.file(files.renderCache, JSON.stringify({ cache: { owner: index } }));
    zip.file(files.uiState, JSON.stringify({ selected: index }));
    return { index, title: `Tab ${index}`, type: payload.type, folder, payloadMode: 'full',
      rawDataMode: Array.isArray(payload.data) ? 'matrix' : 'object', files };
  });
  const manifest = { format: 'venn-graph-archive', version: 3, scope: 'workspace',
    activeIndex: 1, tabCount: entries.length, tabs: entries };
  zip.file('manifest.json', JSON.stringify(manifest));
  const { session } = await archive.parseArchiveBuffer(await zip.generateAsync({ type: 'arraybuffer' }));
  assert.equal(session.activeIndex, 1);
  assert.equal(session.tabs.length, tabs.length);
  session.tabs.forEach((owner, index) => {
    assert.deepStrictEqual(owner.payload, tabs[index]);
    assert.deepStrictEqual(owner.layout, { width: 360 + index });
    assert.equal(owner.previewMarkup, `<svg data-index="${index}"/>`);
    assert.deepStrictEqual(owner.archiveRenderCache, { owner: index });
    assert.deepStrictEqual(owner.uiState, { selected: index });
    assert.equal(owner.datasetId, null);
  });
  for (const version of [2, 7]) {
    zip.file('manifest.json', JSON.stringify({ ...manifest, version }));
    await assert.rejects(archive.parseArchiveBuffer(await zip.generateAsync({ type: 'arraybuffer' })),
      /Unsupported \.graph archive version/);
  }
});

test('malformed or CSV-inconsistent sidecars are rejected rather than silently corrupting data', async () => {
  const original = await createArchive([tab('A', [[3, true], ['', '3']])]);
  const cases = [
    metadata => { metadata.rows[0] = 'bn'; },
    metadata => { metadata.rows[0] = 'n!'; },
    metadata => { metadata.rows.push('n'); },
    metadata => { metadata.rows[0] = 'jb'; },
    metadata => { metadata.objects.push([99, 0, {}]); },
    metadata => { metadata.version = 42; }
  ];
  for (const mutate of cases) {
    const zip = await JSZip.loadAsync(await original.arrayBuffer());
    const manifest = JSON.parse(await zip.file('manifest.json').async('string'));
    const typePath = manifest.tabs[0].files.rawCellTypes;
    const metadata = JSON.parse(await zip.file(typePath).async('string'));
    mutate(metadata);
    zip.file(typePath, JSON.stringify(metadata));
    await assert.rejects(
      archive.parseArchiveBuffer(await zip.generateAsync({type:'arraybuffer'}), {fileName:'bad.graph'}),
      /archive matrix|structured|numeric|Boolean|type metadata|metadata/i
    );
  }
});

test('typed codec never exposes matrix arrays across independent decode owners', () => {
  const source = [[{v:['one']}, 3]];
  const metadata = schema.encodeMatrixCellTypes(source);
  const a = schema.restoreTypedMatrix([['[object Object]', '3']], metadata);
  const b = schema.restoreTypedMatrix([['[object Object]', '3']], metadata);
  a[0][0].v[0] = 'changed';
  assert.equal(b[0][0].v[0], 'one');
  assert.equal(source[0][0].v[0], 'one');
});

// Run the genuine archive worker through a VM, not through a mock implementation
// of the archive writer. The worker uses its own Shared namespace and schema.
test('actual worker and main-thread writers agree on typed metadata and CSV', async () => {
  class CapturingZip {
    constructor(){ this.files = Object.create(null); }
    file(name, value){ this.files[name] = value; return this; }
    async generateAsync(){ CapturingZip.latest = this.files; return new ArrayBuffer(2); }
  }
  const workerPath = path.resolve(__dirname, '../js/workers/graphArchive.worker.js');
  const workerDirectory = path.dirname(workerPath);
  const messages = [];
  let context;
  const self = {
    JSZip: CapturingZip,
    crypto: webcrypto,
    postMessage: message => { messages.push(message); },
    importScripts: location => {
      if (/^https?:\/\//i.test(location)) return;
      const filePath = path.resolve(workerDirectory, location);
      vm.runInContext(fs.readFileSync(filePath, 'utf8'), context, {filename:filePath});
    }
  };
  context = vm.createContext({ self, console, Object, String, Number, Array, ArrayBuffer,
    Date, JSON, RegExp, Math, Set, Map, WeakSet, WeakMap });
  vm.runInContext(fs.readFileSync(workerPath, 'utf8'), context, { filename: workerPath });
  const data = [[3, '3'], [null, true], [], [0]];
  const input = { tabs: [tab('Worker', data)], scope:'tab', payloadMode:'lite', activeIndex:0,
    fileName:'typed.graph' };
  await self.onmessage({data:{id:'t',action:'build-archive',payload:input}});
  assert.equal(messages.length, 1);
  assert.equal(messages[0].ok, true, messages[0].error);
  const workerFiles = CapturingZip.latest;
  const mainZip = await JSZip.loadAsync(await (await createArchive(input.tabs)).arrayBuffer());
  const mainManifest = JSON.parse(await mainZip.file('manifest.json').async('string'));
  const workerManifest = JSON.parse(workerFiles['manifest.json']);
  const mainEntry = mainManifest.tabs[0], workerEntry = workerManifest.tabs[0];
  assert.equal(workerFiles[workerEntry.files.rawCsv], await mainZip.file(mainEntry.files.rawCsv).async('string'));
  assert.deepStrictEqual(JSON.parse(workerFiles[workerEntry.files.rawCellTypes]),
    JSON.parse(await mainZip.file(mainEntry.files.rawCellTypes).async('string')));
  assert.equal(workerEntry.files.rawCellTypes, mainEntry.files.rawCellTypes);
});
