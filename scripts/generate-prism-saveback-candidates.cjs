'use strict';

// Reproducible native-application probes, using the production preflight and
// source-preserving ZIP writer. Never writes an input fixture or user project.
const fs = require('node:fs/promises');
const path = require('node:path');
const JSZip = require('jszip');
const pako = require('pako');
const root = path.resolve(__dirname, '..');
global.JSZip = JSZip;
global.pako = pako;
global.Shared = {};
for (const moduleName of ['prismBinary', 'prismCapabilities', 'prismDocument', 'prismCodec', 'prismWriter']) {
  require(path.join(root, 'js', 'shared', `${moduleName}.js`));
}
const shared = global.Shared;
const pixels = points => points === 0 ? 0 : points * shared.prismCodec.capabilities.axisThickness.importCalibration.slope
  + shared.prismCodec.capabilities.axisThickness.importCalibration.intercept;
const escape = value => String(value).replace(/~/g, '~0').replace(/\//g, '~1');
const requests = {
  line: labels => [
    [`seriesStyles/${escape(labels[1])}/lineStroke`, '#ff0000'],
    [`seriesStyles/${escape(labels[1])}/lineStrokeWidth`, pixels(4)],
    [`seriesStyles/${escape(labels[0])}/markerFill`, '#008000'],
    [`seriesStyles/${escape(labels[0])}/fill`, '#008000'],
    [`seriesStyles/${escape(labels[0])}/markerStroke`, '#ff00ff'],
    [`seriesStyles/${escape(labels[0])}/markerAlpha`, 0.5],
    [`seriesStyles/${escape(labels[1])}/lineAlpha`, 0.25],
    [`seriesStyles/${escape(labels[0])}/dotSize`, 7],
    ['logY', true], ['axis/notationY', 'scientific']
  ],
  'line-outline': labels => [[`seriesStyles/${escape(labels[0])}/markerFill`, '#0000ff'],
    [`seriesStyles/${escape(labels[0])}/markerStroke`, '#00ff00'],
    [`seriesStyles/${escape(labels[0])}/markerStrokeWidth`, pixels(3)],
    [`seriesStyles/${escape(labels[0])}/dotSize`, 9]],
  box: () => [['shapeStyles/2/fill', '#008000'], ['shapeStyles/2/borderColor', '#ff0000']],
  'column-box-points-one': () => [['pointStyles/1/fill', '#ff0000'], ['pointStyles/1/visible', true]],
  'column-box-points-all': () => [['pointMode', 'overlay']],
  bar: () => [['shapeStyles/2/fill', '#008000'], ['summaryStyles/2/color', '#ff0000'],
    ['summaryStyles/2/thickness', pixels(5)], ['pointStyles/2/fill', '#0000ff'],
    ['pointStyles/2/stroke', '#00ff00'], ['pointStyles/2/borderColor', '#00ff00']],
  'bar-outline': () => [['shapeStyles/2/borderColor', '#ff0000'],
    ['pointStyles/2/fill', '#0000ff'], ['pointStyles/2/stroke', '#00ff00'],
    ['pointStyles/2/borderWidth', pixels(3)]],
  'xy-strip': () => [['pointStyles/1/fill', '#0000ff'], ['pointStyles/1/stroke', '#ff00ff'],
    ['pointStyles/1/opacity', 0.5], ['pointStyles/1/size', 7], ['pointStyles/1/shape', 'square'],
    ['logScale', true], ['logBase', '10'], ['axis/notation/y', 'scientific']],
  'xy-strip-summary': () => [['summaryStyles/1/color', '#ff0000']],
  'xy-strip-summary-width': () => [['summaryStyles/1/thickness', pixels(3)],
    ['pointStyles/1/shape', 'circle'], ['pointStyles/1/fill', '#0000ff'],
    ['pointStyles/1/borderWidth', pixels(0.25)]],
  'xy-strip-outline': () => [['pointStyles/1/stroke', '#00ff00'], ['pointStyles/1/borderColor', '#00ff00'],
    ['pointStyles/1/borderWidth', pixels(3)], ['pointStyles/1/strokeWidth', pixels(3)]],
  'xy-strip-outline-half': () => [['pointStyles/1/borderWidth', pixels(0.5)]],
  'xy-strip-outline-one': () => [['pointStyles/1/borderWidth', pixels(1)]],
  'xy-strip-outline-opacity': () => [['pointStyles/1/opacity', 0.5]],
  'xy-box': () => [['shapeStyles/0/fill', '#008000'], ['shapeStyles/0/borderColor', '#ff0000']],
  'xy-convert-to-box': () => [['graphType', 'box']],
  'xy-convert-to-strip': () => [['graphType', 'strip']],
  'line-replicates': labels => [[`seriesStyles/${escape(labels[1])}/markerFill`, '#ff0000'],
    [`seriesStyles/${escape(labels[1])}/markerStroke`, '#ff0000'], [`seriesStyles/${escape(labels[1])}/dotSize`, 9]],
  scatter: labels => [
    [`labelStyles/${escape(labels[1])}/fill`, '#0000ff'],
    [`labelStyles/${escape(labels[1])}/borderColor`, '#ff00ff'],
    [`labelStyles/${escape(labels[1])}/alpha`, 0.5],
    [`labelStyles/${escape(labels[1])}/shape`, 'circle'],
    [`labelStyles/${escape(labels[1])}/size`, 7],
    ['logY', true], ['axis/notationY', 'scientific']
  ],
  'scatter-star': labels => [
    [`labelStyles/${escape(labels[1])}/shape`, 'star'],
    [`labelStyles/${escape(labels[1])}/fill`, '#ff0000'],
    [`labelStyles/${escape(labels[1])}/size`, 9]
  ],
  'scatter-diamonds': labels => [
    [`labelStyles/${escape(labels[0])}/shape`, 'diamond'],
    [`labelStyles/${escape(labels[1])}/shape`, 'diamond'],
    [`labelStyles/${escape(labels[1])}/borderWidth`, pixels(1)]
  ],
  'scatter-power10': () => [['axis/notation/x', 'power10'], ['axis/notation/y', 'power10']],
  'survival-axis-italics': () => [
    ['fontStyles/xTitle/fontStyle', 'italic'], ['fontStyles/yTitle/fontStyle', 'italic']
  ],
  'scatter-outline': labels => [[`labelStyles/${escape(labels[1])}/fill`, '#0000ff'],
    [`labelStyles/${escape(labels[1])}/borderColor`, '#00ff00'],
    [`labelStyles/${escape(labels[1])}/borderWidth`, pixels(3)],
    [`labelStyles/${escape(labels[1])}/size`, 9]],
  survival: labels => [
    [`labelColors/${escape(labels[0])}`, '#008000'],
    [`labelStrokeWidth/${escape(labels[0])}`, pixels(3)],
    ['axis/yMax', 1.2], ['axis/tickIntervalY', 0.2]
  ],
  pie: () => [['colors/B', '#ff0000'], ['outerBorderColor', '#0000ff'],
    ['outerBorderWidth', pixels(6)], ['outerBorderEnabled', true]]
};
requests['scatter-replicates'] = requests.scatter;
const graphRenderOmissionFields = {
  'scatter-star': ['/shape', '/fill', '/size'],
  'scatter-diamonds': true,
  'scatter-power10': true,
  'survival-axis-italics': true
};
// These colors are the expected visible colors after Prism composites the
// requested 50% transparent marks on its white graph background.
const visibleColorChecks = {
  line: [{ label: 'green marker fill', rgb: [127, 191, 127], minPixels: 100 },
    { label: 'red line', rgb: [255, 64, 64], minPixels: 100 }],
  scatter: [{ label: 'blue marker fill', rgb: [127, 127, 255], minPixels: 100 }],
  'xy-strip': [{ label: 'blue marker fill', rgb: [127, 127, 255], minPixels: 100 }],
  'xy-strip-summary': [{ label: 'red median line', rgb: [255, 0, 0], minPixels: 5 }],
  'xy-strip-summary-width': [{ label: 'red median line', rgb: [255, 0, 0], minPixels: 5 },
    { label: 'blue marker fill', rgb: [0, 0, 255], minPixels: 100 }],
  'xy-strip-outline': [{ label: 'green marker outline', rgb: [0, 255, 0], minPixels: 100 },
    { label: 'blue marker fill', rgb: [0, 0, 255], minPixels: 100 }],
  'xy-strip-outline-opacity': [{ label: 'translucent green outline', rgb: [127, 255, 127], minPixels: 100 },
    { label: 'translucent blue fill', rgb: [127, 127, 255], minPixels: 100 }],
  'line-outline': [{ label: 'green marker outline', rgb: [0, 255, 0], minPixels: 100 },
    { label: 'blue marker fill', rgb: [0, 0, 255], minPixels: 100 }],
  'scatter-outline': [{ label: 'green marker outline', rgb: [0, 255, 0], minPixels: 100 },
    { label: 'blue marker fill', rgb: [0, 0, 255], minPixels: 100 }],
  'scatter-star': [{ label: 'red star markers', rgb: [255, 0, 0], minPixels: 20 }],
  'bar-outline': [{ label: 'green marker outline', rgb: [0, 255, 0], minPixels: 100 },
    { label: 'blue marker fill', rgb: [0, 0, 255], minPixels: 20 },
    { label: 'red bar border', rgb: [255, 0, 0], minPixels: 100 }],
  'column-box-points-one': [{ label: 'visible red observations', rgb: [255, 0, 0], minPixels: 20 }]
};
const presentationReferences = {
  individual: 'saveback/scatter-mixed-individual-native.prism',
  mean: 'saveback/scatter-mixed-mean-native.prism',
  'mean-sd': '../../prism/v1/test.prism',
  'mean-sem': 'saveback/scatter-mixed-sem-native.prism',
  'mean-ci': 'saveback/scatter-mixed-ci-native.prism',
  'mean-range': 'saveback/scatter-mixed-range-native.prism'
};
for (const mode of ['individual', 'mean', 'mean-sd', 'mean-sem', 'mean-ci', 'mean-range']) {
  requests[`scatter-mode-${mode}`] = () => [['prismXYPresentation/1', mode]];
}

global.window = global;
global.alert = () => {};
global.FileReader = class FileReader {
  readAsArrayBuffer(file) { file.arrayBuffer().then(result => this.onload({ target: { result } }), error => this.onerror(error)); }
};
require(path.join(root, 'js/shared/tableImport.js'));

async function importRows(source, name, tableId, includeMeta = false, graphId = '') {
  const file = Object.assign(new Blob([source]), { name });
  const result = await shared.tableImport.openFile({ files: [file], dataset: {} }, {
    prismTableId: tableId, prismGraphId: graphId, suppressPrismBatch: true, renameTab: false,
    onRows: rows => ({ importedRows: rows }), onError: (_error, message) => { throw new Error(message); }
  });
  if (!result?.importedRows) throw new Error(`No imported data for ${name}.`);
  return includeMeta ? result : result.importedRows;
}

function assign(rootValue, pointer, value) {
  const keys = pointer.split('/').filter(Boolean).map(key => key.replace(/~1/g, '/').replace(/~0/g, '~'));
  const last = keys.pop();
  if ([...keys, last].some(key => ['__proto__', 'constructor', 'prototype'].includes(key))) {
    throw new Error('Invalid candidate payload path.');
  }
  const owner = keys.reduce((node, key) => {
    if (!node[key] || typeof node[key] !== 'object') node[key] = {};
    return node[key];
  }, rootValue);
  owner[last] = value;
}

function candidateError(label, result) {
  const detail = (result.changes || []).map(change => change.guidance || change.reason).filter(Boolean).join(', ');
  return new Error(`${label}: ${result.reason || result.status}${detail ? ` (${detail})` : ''}`);
}

async function nativeFontTable(archive, edits) {
  if (!edits.some(edit => edit.path.endsWith('/fontFamily')
    || /\/inlineSegments\/\d+\/style\//.test(edit.path))) return null;
  const entry = archive.file('misc/used_fonts.bin');
  return entry ? shared.prismBinary.parseFontTable(await entry.async('uint8array')) : null;
}

function describeGraphWriteFields(edits) {
  if (new Set(edits.map(edit => edit.path)).size !== edits.length) {
    throw new Error('Duplicate requested graph write path.');
  }
  return edits.map(edit => {
    const field = shared.prismDocument.classifyPrismWritePath(edit.path);
    if (!field || field.scope !== 'graph') throw new Error(`No graph write capability declared for ${edit.path}`);
    return { path: edit.path, capabilityId: field.id, baselineReader: field.baselineReader, writer: field.writer };
  });
}

function resolveGraphWriteFields(edits, supplied) {
  const expected = describeGraphWriteFields(edits);
  if (supplied === undefined) return expected;
  if (!Array.isArray(supplied) || supplied.length !== expected.length
    || supplied.some(item => !item || typeof item !== 'object')) {
    throw new Error('Native graph write coverage must match the requested fields exactly.');
  }
  const byPath = new Map(supplied.map(item => [item.path, item]));
  if (byPath.size !== expected.length || expected.some(field => {
    const receipt = byPath.get(field.path);
    return !receipt || Object.keys(receipt).length !== Object.keys(field).length
      || Object.entries(field).some(([key, value]) => receipt[key] !== value);
  })) {
    throw new Error('Native graph write coverage must match the requested fields exactly.');
  }
  return expected;
}

function readRequestedFields(binary, edits, options) {
  function sameStructuredValue(actual, expected, path = '') {
    if (Object.is(actual, expected)) return true;
    if (typeof actual === 'number' && typeof expected === 'number') {
      const tolerance = /(?:lineTransparency|shadeOpacity)$/.test(path) ? 0.21 : 0.002;
      return Number.isFinite(actual) && Number.isFinite(expected) && Math.abs(actual - expected) <= tolerance;
    }
    if (Array.isArray(actual) || Array.isArray(expected)) {
      return Array.isArray(actual) && Array.isArray(expected) && actual.length === expected.length
        && actual.every((value, index) => sameStructuredValue(value, expected[index], `${path}/${index}`));
    }
    if (actual && expected && typeof actual === 'object' && typeof expected === 'object') {
      const actualKeys = Object.keys(actual).sort();
      const expectedKeys = Object.keys(expected).sort();
      return actualKeys.length === expectedKeys.length
        && actualKeys.every((key, index) => key === expectedKeys[index]
          && sameStructuredValue(actual[key], expected[key], `${path}/${key}`));
    }
    return false;
  }
  return edits.map(edit => {
    const field = shared.prismDocument.classifyPrismWritePath(edit.path);
    const reader = field && shared.prismCodec[field.baselineReader];
    if (!reader) {
      return { path: edit.path, passed: false, reason: 'No matching baseline reader and writer contract' };
    }
    try {
      const actual = reader(binary, edit.path, options);
      const axisLength = /^\/(?:payload\/config\/axis\/prismAxisTargetPx\/(?:x|y)|layout\/svgBox\/dataset\/cartesianAxisLength[XY])$/.test(edit.path);
      const expected = axisLength
        ? shared.prismCodec.encodeAxisLengthPixels(edit.value)?.decodedPixels : edit.value;
      const tolerance = /(?:Alpha|alpha|Opacity)/.test(edit.path) ? 0.004
        : /(?:transparency|shadeOpacity)/i.test(edit.path) ? 0.21 : 0.002;
      const numericTolerance = axisLength ? 0.00011 : tolerance;
      const fontSize = /\/fontSize$/.test(edit.path);
      const fontWeight = /\/fontWeight$/.test(edit.path);
      const gridTransparency = edit.path === '/payload/config/gridStyle/transparency';
      const requestedPoints = fontSize ? (() => {
        const parsed = /^(\d+(?:\.\d+)?)\s*(?:pt|px)?$/i.exec(String(expected ?? ''));
        return parsed ? Number(parsed[1]) : NaN;
      })() : NaN;
      const actualPoints = fontSize ? (() => {
        const parsed = /^(\d+(?:\.\d+)?)\s*(?:pt|px)$/i.exec(String(actual.value ?? ''));
        return parsed ? Number(parsed[1]) : NaN;
      })() : NaN;
      const weightClass = value => {
        const text = String(value ?? '').trim().toLowerCase();
        if (text === 'bold') return 'bold';
        if (text === 'normal' || text === 'regular' || text === 'roman') return 'normal';
        const numeric = Number(text);
        return Number.isFinite(numeric) ? (numeric >= 600 ? 'bold' : 'normal') : null;
      };
      const matches = fontSize
        ? actual.value != null && Number.isFinite(requestedPoints) && Number.isFinite(actualPoints)
          && Math.abs(actualPoints - requestedPoints) < numericTolerance
        : fontWeight ? weightClass(expected) !== null && weightClass(expected) === weightClass(actual.value)
        : expected && typeof expected === 'object' ? sameStructuredValue(actual.value, expected)
        : typeof expected === 'number'
          ? actual.value != null && Math.abs(actual.value - expected) < (gridTransparency ? 0.21 : numericTolerance)
          : /^#/.test(String(expected)) ? shared.prismCodec.sameColor(actual.value, expected) : actual.value === expected;
      return { path: edit.path, requested: edit.value, expected, actual: actual.value, passed: actual.found === true && matches };
    } catch (error) {
      return { path: edit.path, expected: edit.value, passed: false, reason: error.message };
    }
  });
}

async function verifyGraphOnlyCandidate(source, bytes, graphId, edits, options) {
  const candidate = await JSZip.loadAsync(bytes, { checkCRC32: true });
  const members = Object.keys(source.files).sort();
  const graphMember = `graphs/${graphId}/data.bin`;
  if (JSON.stringify(members) !== JSON.stringify(Object.keys(candidate.files).sort())) {
    throw new Error('Graph-only candidate changed archive membership.');
  }
  const binary = await candidate.file(graphMember).async('uint8array');
  const fontTable = await nativeFontTable(candidate, edits);
  const failed = readRequestedFields(binary, edits, { ...options, fontTable }).filter(field => !field.passed);
  if (failed.length) throw new Error(`Graph candidate readback failed: ${failed.map(field =>
    `${field.path} expected ${JSON.stringify(field.expected)}${Object.hasOwn(field, 'actual')
      ? `, received ${JSON.stringify(field.actual)}` : ''}${field.reason ? ` (${field.reason})` : ''}`).join('; ')}`);
  let untouchedMembers = 0;
  let addedFontFamilies = [];
  for (const name of members) {
    if (source.files[name].dir || name === graphMember) continue;
    const [before, after] = await Promise.all([source.file(name).async('nodebuffer'), candidate.file(name).async('nodebuffer')]);
    if (before.equals(after)) {
      untouchedMembers += 1;
      continue;
    }
    if (name !== 'misc/used_fonts.bin' || !edits.some(edit => edit.path.endsWith('/fontFamily'))) {
      throw new Error(`Graph-only candidate changed unrelated archive member: ${name}`);
    }
    const oldTable = shared.prismBinary.parseFontTable(before);
    const newTable = shared.prismBinary.parseFontTable(after);
    const expected = [...new Set(edits.filter(edit => edit.path.endsWith('/fontFamily')).map(edit => edit.value))]
      .filter(value => !oldTable.fonts.some(font => font.id > 0 && font.usableFamilyName && font.name === value));
    addedFontFamilies = newTable.fonts.slice(oldTable.fonts.length).map(font => font.name);
    if (!Buffer.from(newTable.stringBytes.subarray(0, oldTable.stringBytes.length)).equals(Buffer.from(oldTable.stringBytes))
      || oldTable.fonts.some((font, index) => !Buffer.from(font.descriptorBytes).equals(Buffer.from(newTable.fonts[index].descriptorBytes)))
      || JSON.stringify(addedFontFamilies.toSorted()) !== JSON.stringify(expected.toSorted())) {
      throw new Error('Graph-only candidate did not preserve the original document font entries.');
    }
  }
  return { graphMember, untouchedMembers, addedFontFamilies };
}

async function generate(component, relativeFixture, outputDirectory, spec = null) {
  const sourceFile = path.resolve(root, '__tests__/fixtures/prism-binary/v10', relativeFixture);
  const source = new Uint8Array(await fs.readFile(sourceFile));
  const archive = await JSZip.loadAsync(source, { checkCRC32: true });
  const json = async name => JSON.parse(await archive.file(name).async('string'));
  const document = await json('document.json');
  const graphId = spec?.graphId || document.sheets.graphs[0];
  const dataSheetId = spec?.tableId || document.sheets.data[0];
  const graph = await json(`graphs/${graphId}/sheet.json`);
  const { table } = await json(`data/sheets/${dataSheetId}/sheet.json`);
  const sourceSets = await Promise.all(table.dataSets.map(id => json(`data/sets/${id}.json`)));
  const graphSets = await Promise.all(graph.inputDataSets.map(id => json(`data/sets/${id}.json`)));
  const labels = sourceSets.map(set => String(set.title || '').trim());
  const seriesIndices = sourceSets.map((set, index) => {
    const direct = graph.inputDataSets.indexOf(set.uid);
    return direct >= 0 ? direct : graphSets.findIndex(item => item.title === labels[index]);
  });
  const binary = await archive.file(`graphs/${graphId}/data.bin`).async('uint8array');
  const info = await shared.prismBinary.inspect(binary, bytes => pako.inflate(bytes));
  const sourceRows = (await archive.file(`data/tables/${table.uid}/data.csv`).async('string')).trimEnd().split(/\r?\n/);
  const ownerComponent = spec?.component || (component === 'bar' || component === 'bar-outline' || component.startsWith('xy-')
    || component.startsWith('column-box-') ? 'box'
    : component === 'line-outline' ? 'line'
    : ['scatter-outline', 'scatter-star', 'scatter-diamonds', 'scatter-power10'].includes(component) ? 'scatter'
    : component === 'survival-axis-italics' ? 'survival'
    : component.startsWith('scatter-mode-') ? 'scatter' : component.replace(/-replicates$/, ''));
  const graphType = spec?.graphType || (component === 'xy-convert-to-box' ? 'strip'
    : component === 'xy-convert-to-strip' ? 'box'
    : component === 'bar-outline' ? 'bar' : component.startsWith('column-box-') ? 'box'
    : component.startsWith('xy-strip-') ? 'strip'
    : component.startsWith('xy-') ? component.slice(3) : ownerComponent === 'box' ? component : ownerComponent);
  const options = { component: ownerComponent, graphType, tableFormat: table.format, dataFormat: table.dataFormat,
    sourceFormat: 'prism', seriesIndices,
    seriesLabels: labels.map((label, index) => ({ label, index: seriesIndices[index] })),
    sliceLabels: ownerComponent === 'pie' ? sourceRows.map((row, index) => ({ label: row.split(',')[0], index })) : [],
    survivalStrokeProperty: ownerComponent === 'survival' ? 'connectlinecolor' : undefined };
  const imported = await importRows(source, path.basename(relativeFixture), dataSheetId, true, spec ? graphId : '');
  const importedRows = imported.importedRows;
  options.sourceDatasetIds = table.dataSets;
  options.graphDatasetIds = graph.inputDataSets;
  options.plotOccurrences = imported.prismMeta.prismDatasetPresentation || [];
  if (imported.prismMeta.component !== ownerComponent) throw new Error(`The ${component} fixture does not have its expected graph presentation.`);
  const projection = { layout: {}, payload: { type: ownerComponent, data: importedRows, config: { graphType,
    ...(imported.prismMeta.prismGraphPresentation ? { prismGraphPresentation: imported.prismMeta.prismGraphPresentation } : {}),
    ...(spec && imported.prismMeta.prismDatasetPresentation
      ? { prismDatasetPresentation: structuredClone(imported.prismMeta.prismDatasetPresentation) } : {}),
    ...(imported.prismMeta.prismXYPresentation ? { prismXYPresentation: imported.prismMeta.prismXYPresentation.slice() } : {}),
    ...(spec?.payloadConfig && typeof spec.payloadConfig === 'object' ? structuredClone(spec.payloadConfig) : {}) } } };
  const visualReferenceCase = ['xy-strip-summary', 'xy-strip-summary-width', 'xy-strip-outline',
    'xy-strip-outline-half', 'xy-strip-outline-one'].includes(component);
  const typeConversionCase = component === 'xy-convert-to-box' || component === 'xy-convert-to-strip';
  const omissionFields = spec?.renderOmissions ?? graphRenderOmissionFields[component];
  const graphOnly = Boolean(spec) || visualReferenceCase || typeConversionCase || Boolean(omissionFields);
  const edits = spec ? spec.edits.map(edit => ({ path: edit.path, value: edit.value }))
    : [...(graphOnly ? [] : [['title', `Round trip ${component}`]]), ...requests[component](labels)]
      .map(([field, value]) => ({ path: `/payload/config/${field}`, value }));
  const fontTable = await nativeFontTable(archive, edits);
  for (const edit of edits) {
    const codec = shared.prismCodec;
    const field = shared.prismDocument.classifyPrismWritePath(edit.path);
    const reader = field && codec[field.baselineReader];
    if (!reader) throw new Error(`No declared Prism baseline reader for ${edit.path}`);
    const baseline = reader(binary, edit.path, { ...options, fontTable });
    if (!baseline.found) throw new Error(`No source baseline for ${component}: ${edit.path}`);
    edit.baseline = baseline.value;
    assign(projection, edit.path, baseline.value);
  }
  const metadata = { type: ownerComponent, title: graph.title, uiState: null };
  const proof = await shared.prismDocument.createSavebackProof(projection.payload, projection.layout, metadata);
  proof.prismGraphBinaryHash = await shared.prismDocument.sha256(binary);
  const binding = { component: ownerComponent, graphId, dataSheetId, tableId: table.uid, datasetIds: table.dataSets,
    graphDatasetIds: graph.inputDataSets, tableType: table.format, dataFormat: table.dataFormat, savebackProof: proof };
  for (const edit of edits) assign(projection, edit.path, edit.value);
  const preflightOptions = { sourceBytes: source,
    descriptor: { baselineHash: await shared.prismDocument.sha256(source) },
    bindings: [{ tab: { id: `native-${component}`, ...metadata, payload: projection.payload, layout: projection.layout }, binding }] };
  const styleOnly = await shared.prismWriter.preflight(preflightOptions);
  if (!styleOnly.available) throw candidateError(component, styleOnly);
  const omissionGroups = (omissionFields === true ? edits.map(item => item.path) : (omissionFields || []))
    .map(paths => Array.isArray(paths) ? paths : [paths]);
  const renderOmissions = await Promise.all(omissionGroups.map(async (pathSuffixes, index) => {
    if (!pathSuffixes.length || pathSuffixes.some(pathSuffix => typeof pathSuffix !== 'string' || !pathSuffix)) {
      throw new Error(`Invalid render omission for ${component}: expected one or more field paths.`);
    }
    const matched = pathSuffixes.map(pathSuffix => {
      const fields = edits.filter(item => item.path.endsWith(pathSuffix));
      if (fields.length !== 1) throw new Error(`Ambiguous render omission for ${component}: ${pathSuffix}`);
      return fields[0];
    });
    if (new Set(matched.map(edit => edit.path)).size !== matched.length) {
      throw new Error(`Duplicate render omission field for ${component}: ${pathSuffixes.join(', ')}`);
    }
    const entry = preflightOptions.bindings[0];
    const omitted = { payload: structuredClone(entry.tab.payload), layout: structuredClone(entry.tab.layout || {}) };
    for (const edit of matched) assign(omitted, edit.path, edit.baseline);
    const candidate = await shared.prismWriter.preflight({ ...preflightOptions,
      bindings: [{ ...entry, tab: { ...entry.tab, payload: omitted.payload, layout: omitted.layout } }] });
    if (!candidate.available || !['candidate', 'no-change'].includes(candidate.status)) {
      throw candidateError(`${component}, omitting ${matched.map(edit => edit.path).join(', ')}`, candidate);
    }
    const file = path.join(outputDirectory, `${component}-omitted-${index}.prism`);
    await fs.writeFile(file, candidate.candidateBytes);
    return { path: matched.map(edit => edit.path).join(', '), paths: matched.map(edit => edit.path), file };
  }));
  const styleOnlyFile = path.join(outputDirectory, `${component}-style-only.prism`);
  await fs.writeFile(styleOnlyFile, styleOnly.candidateBytes);
  const dataEdits = [];
  if (component !== 'survival' && !graphOnly) {
    // Change the first native Y observation. The independent native oracle
    // imports this same single value into row 1 / Y column 1 of its copy.
    const nativeColumn = table.format === 'xy' || table.rowTitlesDataSet ? 1 : 0;
    const originalValue = Number(sourceRows[0].split(',')[nativeColumn]);
    const value = String(originalValue + 2);
    const candidates = importedRows.slice(1).flatMap((row, index) => row.flatMap((cell, column) =>
      cell !== '' && Number(cell) === originalValue ? [{ row: index + 1, column }] : []));
    const target = candidates[0];
    if (!Number.isFinite(originalValue) || !target) throw new Error(`First native observation is not located for ${component}.`);
    projection.payload.data[target.row][target.column] = value;
    const importFile = path.join(outputDirectory, `${component}-native-value.csv`);
    await fs.writeFile(importFile, value + '\r\n');
    dataEdits.push({ ...target, value, importFile, nativeRow: 1, nativeColumn: 1 });
  }
  const result = graphOnly ? styleOnly : await shared.prismWriter.preflight(preflightOptions);
  if (!result.available || result.status !== 'candidate') throw candidateError(component, result);
  const graphTypeEdit = edits.find(edit => edit.path === '/payload/config/graphType');
  const readbackOptions = graphTypeEdit ? { ...options, graphType: graphTypeEdit.value } : options;
  const graphOnlyIntegrity = graphOnly
    ? await verifyGraphOnlyCandidate(archive, result.candidateBytes, graphId, edits, readbackOptions)
    : undefined;
  const hash = await shared.prismDocument.sha256(result.candidateBytes);
  const file = path.join(outputDirectory, `${component}-${hash.slice(0, 12)}.prism`);
  // Prism locks open projects. An identical candidate needs no rewrite.
  const existing = await fs.readFile(file).catch(error => { if (error.code !== 'ENOENT') throw error; return null; });
  if (!existing || !Buffer.from(result.candidateBytes).equals(existing)) await fs.writeFile(file, result.candidateBytes);
  const presentationMode = component.startsWith('scatter-mode-') ? component.slice('scatter-mode-'.length) : null;
  const visualReferences = { 'xy-strip-summary': 'saveback/xy-strip-summary-red-native.prism',
    'xy-strip-summary-width': 'saveback/xy-strip-outline-baseline-native.prism',
    'xy-strip-outline': 'saveback/xy-strip-outline-green-3pt-native.prism',
    'xy-strip-outline-half': 'saveback/xy-strip-outline-green-half-native.prism',
    'xy-strip-outline-one': 'saveback/xy-strip-outline-green-1pt-native.prism' };
  const reference = presentationMode ? presentationReferences[presentationMode] : visualReferences[component];
  const presentationReferenceFile = spec?.referenceFile
    || (reference ? path.join(root, '__tests__/fixtures/prism-binary/v10', reference) : undefined);
  const writeFieldCoverage = describeGraphWriteFields(edits);
  return { component, file, sha256: hash, source: relativeFixture, sourceFile, sourceTitle: info.labels.title,
    sourceSha256: await shared.prismDocument.sha256(source),
    resolveGraphUid: Boolean(spec && document.sheets.graphs.length > 1),
    graphId, tableId: dataSheetId, styleOptions: readbackOptions, requestedEdits: edits, writeFieldCoverage, renderOmissions, graphOnlyIntegrity,
    requestedDataEdits: dataEdits,
    styleOnlyFile, presentationReferenceFile, referencePlotOnly: spec?.referencePlotOnly,
    visibleColorChecks: spec?.visibleColorChecks || visibleColorChecks[component],
    nativeVerification: 'pending' };
}

async function verifyNative(results, outputDirectory) {
  for (const [index, previous] of results.entries()) {
    // Every verification starts from the request, never from a prior receipt.
    // A failed revalidation must not retain an earlier success certificate.
    const { nativeVerification, nativeUnchangedMembers, ...result } = previous;
    results[index] = result;
    try {
      await verifyNativeCase(result, outputDirectory);
    } catch (error) {
      result.nativeVerification = { ...result.nativeVerification, passed: false, reason: error.message };
      console.error(`${result.component}: ${error.message}`);
    }
  }
}

async function verifyNativeCase(result, outputDirectory) {
  // Live browser manifests describe requested edits rather than the
  // generator's declared graph-field coverage. Both use the same registry.
  const coverage = resolveGraphWriteFields(result.requestedEdits, result.writeFieldCoverage);
  const file = path.join(outputDirectory, `${result.component}-native-resaved.prism`);
  const bytes = new Uint8Array(await fs.readFile(file));
  const archive = await JSZip.loadAsync(bytes, { checkCRC32: true });
  if (result.resolveGraphUid) {
    const original = new Uint8Array(await fs.readFile(result.sourceFile));
    if (await shared.prismDocument.sha256(original) !== result.sourceSha256) throw new Error('Original native source changed during certification.');
    const sourceArchive = await JSZip.loadAsync(original, { checkCRC32: true });
    const retained = [];
    for (const member of Object.keys(sourceArchive.files)) {
      const rawData = /^data\/.*\.(?:csv|dt)$/.test(member);
      const siblingGraph = /^graphs\/[^/]+\/data\.bin$/.test(member) && member !== `graphs/${result.graphId}/data.bin`;
      if (!rawData && !siblingGraph) continue;
      const before = await sourceArchive.file(member).async('uint8array');
      const after = archive.file(member) && await archive.file(member).async('uint8array');
      if (!after || before.length !== after.length || before.some((value, i) => value !== after[i])) throw new Error(`Native Save As changed an unrelated source member: ${member}`);
      retained.push(member);
    }
    result.nativeUnchangedMembers = retained;
  }
  const binary = await archive.file(`graphs/${result.graphId}/data.bin`).async('uint8array');
  const fontTable = await nativeFontTable(archive, result.requestedEdits);
  const candidateBytes = new Uint8Array(await fs.readFile(result.file));
  const candidateArchive = await JSZip.loadAsync(candidateBytes, { checkCRC32: true });
  const candidateBinary = await candidateArchive.file(`graphs/${result.graphId}/data.bin`).async('uint8array');
  const candidateFontTable = await nativeFontTable(candidateArchive, result.requestedEdits);
  const candidateFields = readRequestedFields(candidateBinary, result.requestedEdits,
    { ...result.styleOptions, fontTable: candidateFontTable });
  const fields = readRequestedFields(binary, result.requestedEdits,
    { ...result.styleOptions, fontTable });
  result.nativeVerification = { candidateFields, fields };
  if (candidateFields.some(field => !field.passed)) {
    throw new Error(`Exported Prism copy failed readback for ${candidateFields.filter(field => !field.passed).map(field => field.path).join(', ')}`);
  }
  if (fields.some(field => !field.passed)) {
    throw new Error(`Native Prism failed readback for ${fields.filter(field => !field.passed).map(field => field.path).join(', ')}`);
  }
  if (result.requestedDataEdits?.length) {
    const rows = await importRows(bytes, path.basename(file), result.tableId);
    for (const edit of result.requestedDataEdits) {
      if (Number(rows[edit.row]?.[edit.column]) !== Number(edit.value)) throw new Error(`Native Prism did not retain the ${result.component} observation.`);
    }
  }
  if (result.expectedImportedData) {
    const imported = await importRows(bytes, path.basename(file), result.expectedImportedData.tableId, true);
    if (JSON.stringify(imported.importedRows) !== JSON.stringify(result.expectedImportedData.rows)) {
      throw new Error(`Native Prism did not retain the complete ${result.component} raw table.`);
    }
    if (result.expectedImportedData.prismXYPresentation
      && JSON.stringify(imported.prismMeta.prismXYPresentation) !== JSON.stringify(result.expectedImportedData.prismXYPresentation)) {
      throw new Error(`Native Prism did not retain the ${result.component} dataset presentations.`);
    }
  }
  result.nativeVerification = { passed: true, candidateFields, fields, status: 'Prism Save As retained requested fields', file,
    sha256: await shared.prismDocument.sha256(bytes), verifiedWriteFields: coverage };
  console.log(`${result.component}: ${result.requestedEdits.length} native round-trip fields verified`);
}

(async () => {
  const outputIndex = process.argv.indexOf('--output');
  const outputDirectory = outputIndex >= 0 ? path.resolve(process.argv[outputIndex + 1])
    : path.join(root, 'artifacts', 'prism-saveback-certification', 'all-types');
  if (process.argv.includes('--verify-native')) {
    const manifest = path.join(outputDirectory, 'manifest.json');
    const results = JSON.parse(await fs.readFile(manifest, 'utf8'));
    await verifyNative(results, outputDirectory);
    await fs.writeFile(manifest, `${JSON.stringify(results, null, 2)}\n`);
    if (!process.argv.includes('--report-only') && results.some(item => item.nativeVerification?.passed !== true)) process.exitCode = 1;
    return;
  }
  await fs.mkdir(outputDirectory, { recursive: true });
  const inputs = [
    ['box', 'controlled/individual-baseline-boxplot.prism'],
    ['column-box-points-one', 'controlled/individual-baseline-boxplot.prism'],
    ['column-box-points-all', 'controlled/individual-baseline-boxplot.prism'],
    ['bar', 'controlled/individual-baseline-bar.prism'],
    ['bar-outline', 'controlled/individual-baseline-bar-plus-individual-value-overlay.prism'],
    ['line', 'controlled/line-graph.prism'], ['scatter', 'controlled/scatter-graph.prism'],
    ['scatter-star', 'controlled/scatter-graph.prism'],
    ['scatter-diamonds', 'controlled/scatter-graph.prism'],
    ['scatter-power10', 'controlled/scatter-graph.prism'],
    ['survival-axis-italics', 'controlled/survival-baseline-20261026.prism'],
    ['line-outline', 'controlled/line-graph.prism'], ['scatter-outline', 'controlled/scatter-graph.prism'],
    ['xy-strip', 'controlled/xy-individual-values-baseline.prism'], ['xy-box', 'controlled/xy-boxplot-baseline.prism'],
    ['xy-strip-summary', 'controlled/xy-individual-values-baseline.prism'],
    ['xy-strip-summary-width', 'saveback/xy-strip-summary-red-native.prism'],
    ['xy-strip-outline', 'saveback/xy-strip-outline-baseline-native.prism'],
    ['xy-strip-outline-half', 'saveback/xy-strip-outline-green-3pt-native.prism'],
    ['xy-strip-outline-one', 'saveback/xy-strip-outline-green-3pt-native.prism'],
    ['xy-strip-outline-opacity', 'saveback/xy-strip-outline-green-3pt-native.prism'],
    ['xy-convert-to-box', 'controlled/xy-individual-values-baseline.prism'],
    ['xy-convert-to-strip', 'controlled/xy-boxplot-baseline.prism'],
    ['scatter-replicates', '../../prism/v1/test.prism'], ['line-replicates', '../../prism/v1/example-file-line.prism'],
    ['scatter-mode-individual', 'saveback/scatter-mixed-sem-native.prism'],
    ['scatter-mode-mean', 'saveback/scatter-mixed-sem-native.prism'],
    ['scatter-mode-mean-sd', 'saveback/scatter-mixed-individual-native.prism'],
    ['scatter-mode-mean-sem', 'saveback/scatter-mixed-individual-native.prism'],
    ['scatter-mode-mean-ci', 'saveback/scatter-mixed-individual-native.prism'],
    ['scatter-mode-mean-range', 'saveback/scatter-mixed-individual-native.prism'],
    ['survival', 'controlled/survival-baseline-20261026.prism'],
    ['pie', 'matched-pzfx/pie-chart-import-outer-border-off-20261026.prism']
  ];
  const selected = process.argv.includes('--components')
    ? new Set(process.argv[process.argv.indexOf('--components') + 1].split(',')) : null;
  const customFlag = process.argv.indexOf('--graph-cases');
  const custom = customFlag < 0 ? [] : JSON.parse(await fs.readFile(process.argv[customFlag + 1], 'utf8'));
  const customInputs = custom.map(spec => {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(spec.id || '')
      || typeof spec.fixture !== 'string' || typeof spec.component !== 'string'
      || !Array.isArray(spec.edits) || !spec.edits.length) throw new Error('Invalid graph case specification.');
    return [spec.id, spec.fixture, spec];
  });
  if (new Set([...inputs, ...customInputs].map(([id]) => id)).size !== inputs.length + customInputs.length) {
    throw new Error('Duplicate graph case ID.');
  }
  const results = [];
  const cases = (selected ? [...inputs, ...customInputs] : customFlag < 0 ? inputs : customInputs)
    .filter(([component]) => !selected || selected.has(component));
  if (selected && cases.length !== selected.size) throw new Error('Unknown native certification component.');
  for (let index = 0; index < cases.length; index += 3) {
    const batch = cases.slice(index, index + 3);
    results.push(...await Promise.all(batch.map(([component, fixture, spec]) => generate(component, fixture, outputDirectory, spec))));
  }
  if (!results.length) throw new Error('No Prism saveback candidates matched the requested components.');
  await fs.writeFile(path.join(outputDirectory, 'manifest.json'), `${JSON.stringify(results, null, 2)}\n`);
  for (const result of results) console.log(`${result.component}: ${result.file}`);
})().catch(error => { console.error(error.message); process.exitCode = 1; });
