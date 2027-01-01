const { privateWitnessTest } = require('../../test-support/privateWitness');
const PRIVATE_WITNESS_REASON = '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2027-03-31 gate=private-native-fixture-provisioning] Private native file unavailable.';
const DIRECTORY_WITNESS_REASON = '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2027-03-31 gate=external-fixture-provisioning] Private native reference directory unavailable.';
const fs = require('fs');
const path = require('path');
const JSZip = require('jszip');
const pako = require('pako');
const { webcrypto } = require('crypto');

const fixturePath = path.join(
  __dirname,
  '..',
  'fixtures',
  'prism-binary',
  'v10',
  'matched-pzfx',
  'individual-baseline-boxplot.prism'
);
const SOURCE_WRITER_BASELINE_KEY = 'GRAPHITIX_PRISM_SOURCE_WRITER_BASELINE';
if (!process.env[SOURCE_WRITER_BASELINE_KEY] && fs.existsSync(fixturePath)) {
  process.env[SOURCE_WRITER_BASELINE_KEY] = fixturePath;
}
const threePointReferencePath = path.join(
  __dirname,
  '..',
  'fixtures',
  'prism-binary',
  'v10',
  'saveback',
  'axis-thickness-prism-edited3.prism'
);
const twoPointReferencePath = path.join(
  __dirname,
  '..',
  'fixtures',
  'prism-binary',
  'v10',
  'controlled',
  'axis-thickness-2pt.prism'
);
const lineConnectionFixturePath = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled',
  'linear-replicates-individual-1715.prism');

function graphitixPixels(points) {
  return 0.9576 * points + 0.9592;
}

function fingerprintDigest(text) {
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193) >>> 0;
    second = Math.imul(second ^ (code + index), 0x85ebca6b) >>> 0;
  }
  return `${first.toString(16).padStart(8, '0')}${second.toString(16).padStart(8, '0')}`;
}

function fingerprintTree(value, pathName, output) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    Object.keys(value).sort().forEach(key => fingerprintTree(value[key], `${pathName}/${key}`, output));
    if (!Object.keys(value).length) output[pathName || '/'] = fingerprintDigest('{}');
    return;
  }
  output[pathName || '/'] = fingerprintDigest(JSON.stringify(value));
}

function canonicalValue(value) {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalValue(value[key])]));
  }
  return value;
}

async function makeLegacyFullStateProof(payload, layout, metadata, schemaVersion = 3) {
  const projection = {
    payload: canonicalValue(payload),
    layout: canonicalValue(layout),
    metadata: canonicalValue(metadata)
  };
  const invariantHash = Buffer.from(await webcrypto.subtle.digest(
    'SHA-256', new TextEncoder().encode(JSON.stringify(projection))
  )).toString('hex');
  const fingerprints = {};
  fingerprintTree(payload, '/payload', fingerprints);
  fingerprintTree(layout, '/layout', fingerprints);
  if (schemaVersion >= 2) fingerprintTree(metadata, '/metadata', fingerprints);
  return { schemaVersion, axisThicknessSupported: false, invariantHash, fingerprints };
}

async function readJson(zip, name) {
  return JSON.parse(await zip.file(name).async('string'));
}

async function makeBinding(sourceBytes, selection = {}) {
  const zip = await JSZip.loadAsync(sourceBytes, { checkCRC32: true });
  const document = await readJson(zip, 'document.json');
  const graphId = String(selection.graphId || document.sheets.graphs[0]);
  const dataSheetId = String(selection.dataSheetId || document.sheets.data[0]);
  const graphSheet = await readJson(zip, `graphs/${graphId}/sheet.json`);
  const tableSheet = await readJson(zip, `data/sheets/${dataSheetId}/sheet.json`);
  const tableId = String(tableSheet.table.uid);
  const datasetIds = tableSheet.table.dataSets.map(String);
  const datasetTitles = await Promise.all(datasetIds.map(async id => (
    (await readJson(zip, `data/sets/${id}.json`)).title
  )));
  const csvText = await zip.file(`data/tables/${tableId}/data.csv`).async('string');
  const dataRows = csvText.trimEnd().split(/\r?\n/).map(row => row.split(','));
  const viewDatasetIds = Array.isArray(selection.viewDatasetIds)
    ? selection.viewDatasetIds.map(String) : datasetIds;
  const viewIndexes = viewDatasetIds.map(id => datasetIds.indexOf(id));
  if (viewIndexes.some(index => index < 0) || new Set(viewDatasetIds).size !== viewDatasetIds.length) {
    throw new Error('Invalid fixture graph dataset projection.');
  }
  const data = [viewIndexes.map(index => datasetTitles[index]), ...dataRows.map(row => viewIndexes.map(index => row[index]))];
  while (data.length < 100) data.push(new Array(viewDatasetIds.length).fill(''));
  const graphBinary = new Uint8Array(await zip.file(`graphs/${graphId}/data.bin`).async('uint8array'));
  const points = window.Shared.prismBinary.extractAxisThickness(
    window.Shared.prismBinary.parseOuter(graphBinary)
  ).points;
  const width = graphitixPixels(points);
  const payload = { type: 'box', data, config: { axis: { strokeWidth: width } } };
  const layout = {};
  const metadata = { title: 'Col: Entering replicate data', type: 'box', uiState: null };
  const savebackProof = await window.Shared.prismDocument.createSavebackProof(payload, layout, metadata);
  savebackProof.prismAxisThicknessPoints = points;
  savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(graphBinary);
  return {
    zip,
    graphBinary,
    points,
    payload,
    layout,
    metadata,
    binding: {
      component: 'box',
      graphId,
      dataSheetId,
      tableId,
      datasetIds,
      viewDatasetIds,
      tableType: String(tableSheet.table.format || ''),
      dataFormat: String(tableSheet.table.dataFormat || ''),
      xDatasetId: String(tableSheet.table.xDataSet || ''),
      rowTitlesDatasetId: String(tableSheet.table.rowTitlesDataSet || ''),
      graphDatasetIds: graphSheet.inputDataSets.map(String),
      savebackProof
    }
  };
}

function legacyColorEdit(binary, index, rgba, field = 'fillColor') {
  const after = new Uint8Array(binary);
  const reader = window.Shared.prismBinary;
  const fields = reader.locateSeriesStyleFields(reader.parseOuter(after));
  after.set(rgba, fields[index][field].offset);
  return after;
}

privateWitnessTest(describe, SOURCE_WRITER_BASELINE_KEY, 'file', PRIVATE_WITNESS_REASON)('Prism source-preserving writer candidate', () => {
  test('native certification verifies exact declared coverage and both physical graph copies', async () => {
    const fixtures = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10');
    const sourceFile = path.join(fixtures, 'controlled', 'xy-individual-values-baseline.prism');
    const reference = path.join(fixtures, 'saveback', 'xy-strip-outline-baseline-native.prism');
    const requestedEdits = [
      { path: '/payload/config/summaryStyles/1/color', value: '#ff0000' },
      { path: '/payload/config/summaryStyles/1/thickness', value: graphitixPixels(3) }
    ];
    const coverage = requestedEdits.map(({ path }) => {
      const field = window.Shared.prismDocument.classifyPrismWritePath(path);
      return { path, capabilityId: field.id, baselineReader: field.baselineReader, writer: field.writer };
    });
    const base = {
      file: reference, sourceFile, graphId: '6862DD70-0039-4AB2-A491-CFA61F9A8415',
      styleOptions: { component: 'box', graphType: 'strip', seriesIndices: [0, 1] }, requestedEdits
    };
    const cases = [
      { component: 'inferred' },
      { component: 'explicit', writeFieldCoverage: coverage.toReversed() },
      { component: 'duplicate', writeFieldCoverage: [...coverage, coverage[0]],
        nativeVerification: { passed: true, verifiedWriteFields: coverage, sha256: 'old-receipt' },
        nativeUnchangedMembers: ['old-receipt'] },
      { component: 'missing', writeFieldCoverage: coverage.slice(0, 1) },
      { component: 'wrong-reader', writeFieldCoverage: [{ ...coverage[0], baselineReader: 'readTextBaseline' }, coverage[1]] },
      { component: 'null-coverage', writeFieldCoverage: null },
      { component: 'duplicate-request', requestedEdits: [...requestedEdits, requestedEdits[0]] },
      { component: 'unchanged-copy', file: sourceFile },
      { component: 'unchanged-resave' }
    ].map(item => ({ ...base, ...item }));
    const directory = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'graphitix-native-coverage-'));
    try {
      const manifest = path.join(directory, 'manifest.json');
      fs.writeFileSync(manifest, JSON.stringify(cases));
      for (const { component } of cases) {
        fs.copyFileSync(component === 'unchanged-resave' ? sourceFile : reference,
          path.join(directory, `${component}-native-resaved.prism`));
      }
      require('node:child_process').execFileSync(process.execPath, [
        path.join(__dirname, '..', '..', 'scripts', 'generate-prism-saveback-candidates.cjs'),
        '--verify-native', '--report-only', '--output', directory
      ], { stdio: 'pipe' });
      const verified = JSON.parse(fs.readFileSync(manifest, 'utf8'));
      const results = new Map(verified.map(item => [item.component, item.nativeVerification]));
      for (const name of ['inferred', 'explicit']) {
        expect(results.get(name)).toMatchObject({ passed: true, verifiedWriteFields: coverage });
      }
      for (const name of ['duplicate', 'missing', 'wrong-reader', 'null-coverage']) {
        expect(results.get(name)).toMatchObject({ passed: false,
          reason: 'Native graph write coverage must match the requested fields exactly.' });
      }
      expect(results.get('duplicate')).not.toHaveProperty('verifiedWriteFields');
      expect(results.get('duplicate')).not.toHaveProperty('sha256');
      expect(verified.find(item => item.component === 'duplicate')).not.toHaveProperty('nativeUnchangedMembers');
      expect(results.get('duplicate-request')).toMatchObject({ passed: false,
        reason: 'Duplicate requested graph write path.' });
      expect(results.get('unchanged-copy')).toMatchObject({ passed: false,
        reason: expect.stringMatching(/^Exported Prism copy failed readback/) });
      expect(results.get('unchanged-resave')).toMatchObject({ passed: false,
        reason: expect.stringMatching(/^Native Prism failed readback/) });
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  test.each(['means', 'replicates'])('activates the Line individual connection atomically with the observation mode (%s)', async connection => {
    const fixture = new Uint8Array(fs.readFileSync(path.join(__dirname, '..', 'fixtures',
      'prism-binary', 'v10', 'saveback', 'line-replicates-exchange-native.prism')));
    const item = await makeBinding(fixture);
    const { prismBinary: reader, prismCodec: codec, prismDocument } = window.Shared;
    const binary = item.graphBinary;
    const modes = reader.extractSeriesPlotModes(reader.parseOuter(binary)).toSorted((a, b) => a.dataSetIndex - b.dataSetIndex);
    expect(modes).toHaveLength(2);
    const options = { sourceFormat: 'prism', component: 'line', tableFormat: 'xy', dataFormat: 'y_replicates',
      seriesIndices: [0, 1] };
    const modeEdits = modes.map(({dataSetIndex}) => ({
      path: `/payload/config/prismXYPresentation/${dataSetIndex}`, baseline: 'mean-sd', value: 'individual'
    }));
    const connectionEdits = modes.map(({dataSetIndex}) => ({
      path: `/payload/config/prismDatasetPresentation/${dataSetIndex}/individualConnection`, baseline: null, value: connection
    }));
    for (const edit of connectionEdits) {
      expect(codec.readGraphStyleBaseline(binary, edit.path, options)).toEqual({ found: true, value: null });
      expect(() => codec.patchGraphStyleFields(binary, [edit], options)).toThrow(/verified active observation mode/);
    }
    const intermediate = codec.patchGraphStyleFields(binary, modeEdits, options).after;
    const sequential = codec.patchGraphStyleFields(intermediate, connectionEdits.map(edit => ({
      ...edit, baseline: codec.readGraphStyleBaseline(intermediate, edit.path, options).value
    })), options).after;
    const allEdits = [...modeEdits, ...connectionEdits];
    expect(codec.patchGraphStyleFields(binary, allEdits, options).after).toEqual(sequential);
    expect(codec.patchGraphStyleFields(binary, allEdits.toReversed(), options).after).toEqual(sequential);
    item.binding.component = item.metadata.type = item.payload.type = 'line';
    const table = (await readJson(item.zip, 'data/sheets/' + item.binding.dataSheetId + '/sheet.json')).table;
    const labels = await Promise.all(item.binding.datasetIds.map(async id => (await readJson(item.zip, 'data/sets/' + id + '.json')).title));
    const xLabel = (await readJson(item.zip, 'data/sets/' + table.xDataSet + '.json')).title;
    const header = [xLabel, ...labels.flatMap(label => Array.from({ length: table.replicatesCount }, (_, index) => label + ' Rep ' + (index + 1)))];
    const csv = await item.zip.file('data/tables/' + table.uid + '/data.csv').async('string');
    item.payload.data = [header, ...csv.trimEnd().split(/\r?\n/).map(row => row.split(','))];
    item.payload.config.prismDatasetPresentation = modes.map(mode => ({
      index: mode.dataSetIndex, sourceId: item.binding.datasetIds[mode.dataSetIndex],
      plotObjectId: String(mode.plotObjectId), xyPresentation: mode.xyPresentation,
      uncertaintyVisible: mode.xyUncertaintyVisible, connectLines: true, individualConnection: null
    }));
    item.payload.config.uncertaintyDisplay = 'source';
    item.binding.savebackProof = await prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
    item.binding.savebackProof.prismGraphBinaryHash = await prismDocument.sha256(binary);
    for (const record of item.payload.config.prismDatasetPresentation) {
      record.xyPresentation = 'individual'; record.uncertaintyVisible = false; record.individualConnection = connection;
    }
    item.payload.config.uncertaintyDisplay = connection === 'means' ? 'individual-means' : 'individual';
    const preflight = () => prismWriter.preflight({
      sourceBytes: fixture, descriptor: { baselineHash: sourceHash },
      bindings: [{ tab: { id: 'line-a', ...item.metadata, payload: item.payload, layout: item.layout }, binding: item.binding }]
    });
    const prismWriter = window.Shared.prismWriter;
    const sourceHash = await prismDocument.sha256(fixture);
    const result = await preflight();
    if (!result.available) throw new Error(JSON.stringify({reason:result.reason,changes:result.changes}));
    expect(result).toMatchObject({ available: true, status: 'candidate' });
    expect(result.patches.find(patch => patch.kind === 'graph').after).toEqual(sequential);
    item.payload.config.prismDatasetPresentation[0].plotObjectId = 'invalid-native-plot';
    expect((await preflight()).available).toBe(false);
  });

  test('writes one XY dataset uncertainty visibility without changing its error summary', async () => {
    const fixture = new Uint8Array(fs.readFileSync(path.join(__dirname, '..', 'fixtures',
      'prism-binary', 'v10', 'saveback', 'scatter-mixed-ci-native.prism')));
    const item = await makeBinding(fixture);
    const binary = item.graphBinary;
    const reader = window.Shared.prismBinary;
    const codec = window.Shared.prismCodec;
    const options = { sourceFormat: 'prism', component: 'scatter', tableFormat: 'xy',
      seriesIndices: [0, 1] };
    const pathName = '/payload/config/prismDatasetPresentation/0/uncertaintyVisible';
    const baseline = codec.readGraphStyleBaseline(binary, pathName, options);
    expect(baseline).toEqual({ found: true, value: true });
    const before = reader.extractSeriesPlotModes(reader.parseOuter(binary));
    item.binding.component = item.metadata.type = item.payload.type = 'scatter';
    item.payload.config.prismDatasetPresentation = before.toSorted((left, right) => left.dataSetIndex - right.dataSetIndex).map((mode, index) => ({
      index, sourceId: item.binding.datasetIds[mode.dataSetIndex],
      xyPresentation: mode.xyPresentation, uncertaintyVisible: mode.xyUncertaintyVisible
    }));
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(binary);
    item.payload.config.prismDatasetPresentation[0].uncertaintyVisible = false;
    const result = await window.Shared.prismWriter.preflight({
      sourceBytes: fixture, descriptor: { baselineHash: await window.Shared.prismDocument.sha256(fixture) },
      bindings: [{ tab: { id: 'scatter-a', ...item.metadata, payload: item.payload, layout: item.layout }, binding: item.binding }]
    });
    expect(result).toMatchObject({ available: true, status: 'candidate' });
    const { after } = result.patches.find(patch => patch.kind === 'graph');
    const modes = reader.extractSeriesPlotModes(reader.parseOuter(after));
    expect(modes.find(item => item.dataSetIndex === 0)).toMatchObject({
      xyPresentation: before.find(item => item.dataSetIndex === 0).xyPresentation,
      xyUncertaintyVisible: false
    });
    expect(modes.find(item => item.dataSetIndex === 1).xyUncertaintyVisible).toBe(true);
    expect(codec.readGraphStyleBaseline(after, pathName, options)).toEqual({ found: true, value: false });
  });

  test.each(['ci', 'sem'])('retains a hidden legacy XY error metric through native mean normalization (%s)', async metric => {
    const bytes=fs.readFileSync(path.join(__dirname,'..','fixtures','prism-binary','v10',
      'saveback','scatter-mixed-'+metric+'-native.prism'));
    const item=await makeBinding(bytes);
    const {prismBinary:reader,prismCodec:codec}=window.Shared;
    const source=item.graphBinary;
    const modes=reader.extractSeriesPlotModes(reader.parseOuter(source));
    const options={sourceFormat:'pzfx',component:'scatter',tableFormat:'xy',seriesIndices:[0,1]};
    for(const mode of modes){
      const index=mode.dataSetIndex,field='/payload/config/prismDatasetPresentation/'+index+'/uncertaintyVisible';
      const raw=reader.locateSeriesStyleFields(reader.parseOuter(source))[index];
      expect(codec.readGraphStyleBaseline(source,field,options)).toEqual({found:true,value:true});
      const hidden=codec.patchGraphStyleFields(source,[{path:field,baseline:true,value:false}],options).after;
      const normalized=new Uint8Array(hidden);
      const view=new DataView(normalized.buffer,normalized.byteOffset,normalized.byteLength);
      // Exact normalization independently witnessed in native legacy Save As.
      view.setUint16(raw.plotRecordStart+10,0,true);
      view.setUint16(raw.plotRecordStart+110,2,true);
      const decoded=reader.extractSeriesPlotModes(reader.parseOuter(normalized));
      expect(decoded.find(x=>x.dataSetIndex===index)).toMatchObject({
        xyPresentation:mode.xyPresentation,xyUncertaintyVisible:false,retainedXYUncertainty:true
      });
      expect(decoded.find(x=>x.dataSetIndex!==index)).toEqual(modes.find(x=>x.dataSetIndex!==index));
      expect(codec.readGraphStyleBaseline(normalized,field,options)).toEqual({found:true,value:false});
      expect(codec.patchGraphStyleFields(normalized,[{path:field,baseline:false,value:true}],options).after).toEqual(new Uint8Array(source));
      const plain=normalized.slice(),pv=new DataView(plain.buffer);
      pv.setUint16(raw.plotRecordStart+12,0,true);
      pv.setUint16(raw.plotRecordStart+112,64,true);
      expect(reader.extractSeriesPlotModes(reader.parseOuter(plain)).find(x=>x.dataSetIndex===index)).toMatchObject({
        xyPresentation:'mean',xyUncertaintyVisible:false
      });
      expect(codec.readGraphStyleBaseline(plain,field,options).found).toBe(false);
      expect(codec.readGraphStyleBaseline(normalized,field,{...options,component:'line'}).found).toBe(false);
    }
  });

  test.each(['sourceId', 'plotObjectId', 'index', 'visible', 'xyPresentation'])(
    'rejects a protected XY presentation field change (%s) even without a mode change', async field => {
      const fixture = new Uint8Array(fs.readFileSync(path.join(__dirname, '..', 'fixtures',
        'prism-binary', 'v10', 'saveback', 'scatter-mixed-ci-native.prism')));
      const item = await makeBinding(fixture);
      const reader = window.Shared.prismBinary;
      const modes = reader.extractSeriesPlotModes(reader.parseOuter(item.graphBinary));
      item.binding.component = item.metadata.type = item.payload.type = 'scatter';
      item.payload.config.prismDatasetPresentation = modes.toSorted((a, b) => a.dataSetIndex - b.dataSetIndex)
        .map((mode, index) => ({
          index, sourceId: item.binding.datasetIds[mode.dataSetIndex],
          xyPresentation: mode.xyPresentation, uncertaintyVisible: mode.xyUncertaintyVisible
        }));
      item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
      item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
      const records = item.payload.config.prismDatasetPresentation;
      if (field === 'xyPresentation') {
        item.payload.config.prismXYPresentation = records.map(record => record.xyPresentation);
        records[0].xyPresentation = null;
        records[0].uncertaintyVisible = false;
      } else {
        records[0][field] = field === 'sourceId' ? records[1].sourceId : field === 'index' ? 1
          : field === 'visible' ? false : 'unverified-native-plot';
      }
      const result = await window.Shared.prismWriter.preflight({
        sourceBytes: fixture, descriptor: { baselineHash: await window.Shared.prismDocument.sha256(fixture) },
        bindings: [{ tab: { id: 'scatter-a', ...item.metadata, payload: item.payload, layout: item.layout }, binding: item.binding }]
      });
      expect(result.available).toBe(false);
      expect(JSON.stringify(result.changes)).toContain(field === 'xyPresentation'
        ? 'The Prism XY display mode is not recognized.'
        : 'Prism plot setting edits must preserve the rest of the plot presentation.');
    });

  test('writes a shared XY grid color and transparency to both validated native grid colors', async () => {
    const archive = await JSZip.loadAsync(fs.readFileSync(path.join(__dirname, '..', 'fixtures',
      'prism-binary', 'v10', 'controlled', 'line-graph.prism')));
    const document = JSON.parse(await archive.file('document.json').async('string'));
    const binary = new Uint8Array(await archive.file(`graphs/${document.sheets.graphs[0]}/data.bin`).async('uint8array'));
    const reader = window.Shared.prismBinary;
    const codec = window.Shared.prismCodec;
    const options = { sourceFormat: 'prism', component: 'line', tableFormat: 'xy' };
    const colorPath = '/payload/config/gridStyle/color';
    const transparencyPath = '/payload/config/gridStyle/transparency';
    const color = codec.readGraphStyleBaseline(binary, colorPath, options);
    const transparency = codec.readGraphStyleBaseline(binary, transparencyPath, options);
    expect(color.found).toBe(true);
    expect(transparency.found).toBe(true);
    const edits = [
      { path: colorPath, baseline: color.value, value: '#2a6cb0' },
      { path: transparencyPath, baseline: transparency.value, value: 20 }
    ];
    const after = codec.patchGraphStyleFields(binary, edits, options).after;
    const frame = reader.extractZvalFrame(reader.parseOuter(after));
    const properties = reader.parsePropertyTree(pako.inflate(frame.payload));
    const mirrors = reader.locateAxisGridColorMirrors(reader.parseOuter(after), properties);
    expect(mirrors.map(item => item.axis)).toEqual(['x', 'y']);
    expect(mirrors.map(item => item.color.rgba)).toEqual([
      [42, 108, 176, 204], [42, 108, 176, 204]
    ]);
    expect(codec.readGraphStyleBaseline(after, colorPath, options)).toEqual({ found: true, value: '#2a6cb0' });
    expect(codec.readGraphStyleBaseline(after, transparencyPath, options).value).toBeCloseTo(20, 1);

    // Prism mirrors the compressed grid color into each A4 record on Save As.
    // That COLORREF must not make the existing visibility profile unreadable.
    const prismSaved = after.slice();
    const gridRecords = reader.parseOuter(prismSaved).records.filter(record => record.type === 0x00a4);
    expect(gridRecords).toHaveLength(2);
    const prismSavedView = new DataView(prismSaved.buffer, prismSaved.byteOffset, prismSaved.byteLength);
    gridRecords.forEach(record => prismSavedView.setUint32(record.start + 12, 0x00b06c2a, true));
    expect(reader.extractAxisFrameGrid(reader.parseOuter(prismSaved))).toMatchObject({
      gridAxes: { x: false, y: false }
    });
    expect(codec.readGraphStyleBaseline(prismSaved, colorPath, options)).toEqual({ found: true, value: '#2a6cb0' });
    expect(codec.readGraphStyleBaseline(prismSaved, transparencyPath, options).value).toBeCloseTo(20, 1);

    const sourceFrame = reader.extractZvalFrame(reader.parseOuter(binary));
    const divergentTree = reader.parsePropertyTree(pako.inflate(sourceFrame.payload));
    divergentTree.get('PCFF_GridLine_Array')[1].bytes[0] = 255;
    const divergent = codec.replacePropertyTree(binary, divergentTree).after;
    expect(codec.readGraphStyleBaseline(divergent, colorPath, options)).toEqual({ found: false });

    const scatterArchive = await JSZip.loadAsync(fs.readFileSync(path.join(__dirname, '..', 'fixtures',
      'prism-binary', 'v10', 'controlled', 'scatter-graph.prism')));
    const scatterDocument = JSON.parse(await scatterArchive.file('document.json').async('string'));
    const scatterBinary = new Uint8Array(await scatterArchive.file(
      `graphs/${scatterDocument.sheets.graphs[0]}/data.bin`).async('uint8array'));
    const scatterOptions = { ...options, component: 'scatter' };
    const scatterColor = codec.readGraphStyleBaseline(scatterBinary, colorPath, scatterOptions);
    const scatterTransparency = codec.readGraphStyleBaseline(scatterBinary, transparencyPath, scatterOptions);
    expect(scatterColor.found).toBe(true);
    expect(codec.patchGraphStyleFields(scatterBinary, [
      { path: colorPath, baseline: scatterColor.value, value: '#2a6cb0' },
      { path: transparencyPath, baseline: scatterTransparency.value, value: 20 }
    ], scatterOptions).after).toBeInstanceOf(Uint8Array);
  });

  test.each(['prism', 'pzfx'])('writes the typed Line individual connection target by validated plot identity (%s)', async sourceFormat => {
    const reader = window.Shared.prismBinary;
    let source;
    if(sourceFormat==='prism'){
      const archive = await JSZip.loadAsync(fs.readFileSync(lineConnectionFixturePath));
      const document = JSON.parse(await archive.file('document.json').async('string'));
      source = Buffer.from(await archive.file(`graphs/${document.sheets.graphs[0]}/data.bin`).async('uint8array'));
    }else{
      const xml=fs.readFileSync(lineConnectionFixturePath.replace(/\.prism$/,'.pzfx'),'utf8');
      const template=xml.match(/<Template\b[^>]*>([\s\S]*?)<\/Template>/i);
      expect(template).not.toBeNull();
      const graphs=reader.extractTemplateGraphs(pako.inflate(Buffer.from(template[1].replace(/\s/g,''),'base64')));
      expect(graphs).toHaveLength(1);
      source=Buffer.from(graphs[0].bytes);
    }
    const outer = reader.parseOuter(source);
    const mode = reader.extractSeriesPlotModes(outer).find(item => item.dataSetIndex === 0);
    const raw = reader.locateSeriesStyleFields(outer)[0];
    const connection = reader.extractSeriesConnections(outer).find(item => item.dataSetIndex === 0);
    expect(mode.individualValues).toBe(true);
    expect(connection.connectLines).toBe(false);
    const disconnected=Buffer.from(source);
    // Create a focused codec input from an authored individual-values plot;
    // paired Prism files independently establish the 0/1 target meanings.
    source[raw.plotRecordStart + 64] = 1;
    new DataView(source.buffer, source.byteOffset, source.byteLength).setUint32(raw.styleRecordStart + 8, 1, true);
    source[raw.styleRecordStart + 12] = 0;
    const options = { sourceFormat, component: 'line', tableFormat: 'xy', dataFormat: 'y_replicates',
      seriesIndices: [0, 1], seriesLabels: [{ label: 'A', index: 0 }, { label: 'B', index: 1 }] };
    const pathName = '/payload/config/prismDatasetPresentation/0/individualConnection';
    const baseline = window.Shared.prismCodec.readGraphStyleBaseline(source, pathName, options);
    expect(baseline).toEqual({ found: true, value: 'means' });
    const patched = window.Shared.prismCodec.patchGraphStyleFields(source, [{
      path: pathName, baseline: baseline.value, value: 'replicates'
    }], options).after;
    const result = reader.extractSeriesPlotModes(reader.parseOuter(patched))
      .find(item => item.dataSetIndex === 0);
    expect(result.xyIndividualConnection).toBe('replicates');
    expect(patched[raw.plotRecordStart + 64]).toBe(1);
    expect(patched[raw.styleRecordStart + 12]).toBe(1);
    expect(patched[raw.styleRecordStart + 13]).toBe(source[raw.styleRecordStart + 13]);
    const changed=Array.from(source.keys()).filter(offset=>source[offset]!==patched[offset]);
    expect(changed).toEqual([raw.styleRecordStart+12]);
    expect(window.Shared.prismCodec.readGraphStyleBaseline(disconnected,pathName,options).found).toBe(false);
    expect(window.Shared.prismCodec.readGraphStyleBaseline(source,pathName,{...options,sourceFormat:'unknown'}).found).toBe(false);
    expect(window.Shared.prismCodec.patchGraphStyleFields(patched,[{
      path:pathName,baseline:'replicates',value:'means'
    }],options).after).toEqual(new Uint8Array(source));
  });

  test('writes a per-plot Line connection toggle without changing its retained target', async () => {
    const archive = await JSZip.loadAsync(fs.readFileSync(lineConnectionFixturePath));
    const document = JSON.parse(await archive.file('document.json').async('string'));
    const graphId = document.sheets.graphs[0];
    const source = new Uint8Array(await archive.file(`graphs/${graphId}/data.bin`).async('uint8array'));
    const reader = window.Shared.prismBinary;
    const raw = reader.locateSeriesStyleFields(reader.parseOuter(source))[0];
    new DataView(source.buffer, source.byteOffset, source.byteLength).setUint32(raw.styleRecordStart + 8, 0, true);
    source[raw.styleRecordStart + 12] = 0;
    const outer = reader.parseOuter(source);
    const mode = reader.extractSeriesPlotModes(outer).find(item => item.dataSetIndex === 0);
    const original = reader.extractSeriesConnections(outer).find(item => item.dataSetIndex === 0);
    expect(mode.individualValues).toBe(true);
    expect(['means', 'replicates']).toContain(mode.xyIndividualConnection);
    expect(original.connectLines).toBe(false);
    const options = { sourceFormat: 'prism', component: 'line', tableFormat: 'xy', dataFormat: 'y_replicates',
      seriesIndices: [0, 1], seriesLabels: [{ label: 'A', index: 0 }, { label: 'B', index: 1 }] };
    const pathName = '/payload/config/prismDatasetPresentation/0/connectLines';
    const baseline = window.Shared.prismCodec.readGraphStyleBaseline(source, pathName, options);
    expect(baseline).toEqual({ found: true, value: false });
    const patched = window.Shared.prismCodec.patchGraphStyleFields(source, [{
      path: pathName, baseline: false, value: true
    }], options).after;
    const resultOuter = reader.parseOuter(patched);
    expect(reader.extractSeriesConnections(resultOuter).find(item => item.dataSetIndex === 0).connectLines).toBe(true);
    expect(reader.extractSeriesPlotModes(resultOuter).find(item => item.dataSetIndex === 0).xyIndividualConnection)
      .toBe(mode.xyIndividualConnection);
    expect(new DataView(patched.buffer, patched.byteOffset, patched.byteLength)
      .getUint32(raw.styleRecordStart + 8, true)).toBe(1);
    expect(patched[raw.styleRecordStart + 12]).toBe(source[raw.styleRecordStart + 12]);
    expect(patched[raw.styleRecordStart + 13]).toBe(source[raw.styleRecordStart + 13]);
  });

  test.each(['prism', 'pzfx'])('disconnects every individual XY plot while retaining connection targets (%s)', async sourceFormat => {
    const archive = await JSZip.loadAsync(fs.readFileSync(lineConnectionFixturePath));
    const document = JSON.parse(await archive.file('document.json').async('string'));
    const source = new Uint8Array(await archive.file(`graphs/${document.sheets.graphs[0]}/data.bin`).async('uint8array'));
    const { prismBinary: reader, prismCodec: codec } = window.Shared;
    const raw = reader.locateSeriesStyleFields(reader.parseOuter(source));
    const indices = Object.keys(raw).map(Number);
    const view = new DataView(source.buffer, source.byteOffset, source.byteLength);
    for (const index of indices) {
      // The portable fixture has mixed presentations. Construct an
      // all-individual codec input using its authored individual draw mode.
      view.setUint16(raw[index].plotRecordStart + 58, 24, true);
      source[raw[index].plotRecordStart + 64] = 1;
      source[raw[index].styleRecordStart + 12] = index % 2;
      view.setUint32(raw[index].styleRecordStart + 8, 1, true);
    }
    const original = source.slice();
    const options = { sourceFormat, component: 'line', tableFormat: 'xy', dataFormat: 'y_replicates',
      seriesIndices: indices };
    const targets = reader.extractSeriesPlotModes(reader.parseOuter(source)).map(mode => mode.xyIndividualConnection);
    expect(targets.every(target => ['means', 'replicates'].includes(target))).toBe(true);
    const edits = indices.map((_, index) => ({
      path: `/payload/config/prismDatasetPresentation/${index}/connectLines`, baseline: true, value: false
    }));
    const disconnected = codec.patchGraphStyleFields(source, edits, options).after;
    const outer = reader.parseOuter(disconnected);
    expect(reader.extractSeriesConnections(outer).map(connection => connection.connectLines))
      .toEqual(indices.map(() => false));
    expect(reader.extractSeriesPlotModes(outer).map(mode => mode.xyIndividualConnection)).toEqual(targets);
    expect(source).toEqual(original);
    const restored = codec.patchGraphStyleFields(disconnected,
      edits.map(edit => ({ ...edit, baseline: false, value: true })), options).after;
    expect(reader.extractSeriesConnections(reader.parseOuter(restored)).map(connection => connection.connectLines))
      .toEqual(indices.map(() => true));
    const conflicting = source.slice();
    conflicting[raw[indices[0]].plotRecordStart + 64] = 0;
    expect(codec.readGraphStyleBaseline(conflicting, edits[0].path, options).found).toBe(false);
  });

  let sourceBytes;

  test('Box style-address migration does not invalidate a retained native save proof', async () => {
    const payload = { type: 'box', data: [['A'], ['1']], config: { tableFormat: 'grouped' } };
    const proof = await window.Shared.prismDocument.createSavebackProof(payload, {}, { type: 'box' });
    payload.config.styleIndexing = 'column-v1';
    const compared = await window.Shared.prismDocument.compareSavebackProof(proof, payload, {}, { type: 'box' });
    expect(compared.valid).toBe(true);
    expect(compared.changedPaths).toEqual([]);
  });

  test('ordinary automatic Grouped spacing preserves native proof; explicit geometry edits remain gated', async () => {
    const doc=window.Shared.prismDocument;
    const metadata={type:'box'};
    const original={type:'box',data:[['A','B'],[1,2]],config:{tableFormat:'grouped',graphType:'box',groupLayout:'interleaved'}};
    const proof=await doc.createSavebackProof(original,{},metadata);
    const automatic={...original,config:{...original.config,groupSpacing:null}};
    expect((await doc.compareSavebackProof(proof,automatic,{},metadata)).changedPaths).toEqual([]);
    const edited={...original,config:{...original.config,groupSpacing:{betweenClusters:1.75,endInset:.8}}};
    const rejected=await doc.compareSavebackProof(proof,edited,{},metadata);
    expect(rejected.valid).toBe(false);
    expect(rejected.unrelatedPaths.some(path=>path.startsWith('/payload/config/groupSpacing'))).toBe(true);
    const adjacent={...original,config:{...original.config,groupSpacing:{betweenClusters:null,endInset:null,adjacentGapPercent:0}}};
    const adjacentRejected=await doc.compareSavebackProof(proof,adjacent,{},metadata);
    expect(adjacentRejected.valid).toBe(false);
    expect(adjacentRejected.unrelatedPaths.some(path=>path.startsWith('/payload/config/groupSpacing'))).toBe(true);
    const canonical={...original,config:{...original.config,groupSpacing:{version:2,additionalGapPercent:100,edgeGapPercent:50,adjacentGapPercent:0}}};
    const canonicalRejected=await doc.compareSavebackProof(proof,canonical,{},metadata);
    expect(canonicalRejected.valid).toBe(false);
    expect(canonicalRejected.unrelatedPaths.some(path=>path.startsWith('/payload/config/groupSpacing'))).toBe(true);
    expect((await doc.compareSavebackProof(proof,original,{},metadata)).valid).toBe(true);
  });

  test('Point plot migration and inactive defaults preserve native proofs but active edits remain protected', async () => {
    const doc = window.Shared.prismDocument;
    const metadata = { type: 'box' };
    const raw = {type:'box',data:[['A'],[10]],config:{graphType:'bar',borderWidths:{bar:'1',strip:'2'}}};
    const rawProof = await doc.createSavebackProof(raw,{},metadata);
    const defaults = {summary:'mean-sd',center:'symbol',observations:false,errorMode:'both'};
    const expanded = {...raw,config:{...raw.config,pointPlot:defaults,borderWidths:{...raw.config.borderWidths,point:'1'}}};
    expect((await doc.compareSavebackProof(rawProof,expanded,{},metadata)).changedPaths).toEqual([]);

    const legacy = {type:'box',data:[['A'],[10],[2],[6]],config:{
      inputData:{layout:'column',datasets:1,orientation:'rows',format:{version:1,kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true}},
      graphType:'strip',individualSummary:'mean-sem',summaryCenter:'both',borderWidths:{strip:'2'},summaryStylesByType:{strip:{0:{thickness:3}}}
    }};
    const proof = await doc.createSavebackProof(legacy,{},metadata);
    const migrated = {...legacy,config:{...legacy.config,graphType:'point',
      pointPlot:{...defaults,summary:'mean-sem',center:'both'},
      borderWidths:{strip:'2',point:'2'},summaryStylesByType:{strip:{0:{thickness:3}},point:{0:{thickness:3}}}
    }};
    const compared = await doc.compareSavebackProof(proof,migrated,{},metadata);
    expect(compared.valid).toBe(true);
    expect(compared.changedPaths).toEqual([]);
    const edited = {...migrated,config:{...migrated.config,pointPlot:{...migrated.config.pointPlot,errorMode:'lower'}}};
    const rejected = await doc.compareSavebackProof(proof,edited,{},metadata);
    expect(rejected.valid).toBe(false);
    expect(rejected.unrelatedPaths).toContain('/payload/config/pointPlot/errorMode');
  });

  test.each(['sd','sem'])('Line legacy source mode migration preserves its native proof (%s)', async metric => {
    const doc = window.Shared.prismDocument;
    const metadata = { type: 'line' };
    const records = [{ sourceId:'a', xyPresentation:'mean-'+metric, uncertaintyVisible:true },
      { sourceId:'b', xyPresentation:'mean-'+metric, uncertaintyVisible:true }];
    const original = { type:'line', data:[['X','A','B'],[1,2,3]], config:{
      uncertaintyDisplay:'source', prismDatasetPresentation:records
    }};
    const proof = await doc.createSavebackProof(original,{},metadata);
    const migrated = {...original,config:{...original.config,uncertaintyDisplay:'bars',uncertaintyMetric:metric}};
    const unchanged = await doc.compareSavebackProof(proof,migrated,{},metadata);
    expect(unchanged.valid).toBe(true);
    expect(unchanged.changedPaths).toEqual([]);
    const currentProof = await doc.createSavebackProof(migrated,{},metadata);
    const other = metric==='sd'?'sem':'sd';
    const modified = {...migrated,config:{...migrated.config,uncertaintyMetric:other}};
    for(const baseline of [proof,currentProof]){
      const rejected = await doc.compareSavebackProof(baseline,modified,{},metadata);
      expect(rejected.valid).toBe(false);
      expect(rejected.unrelatedPaths).toContain('/payload/config/uncertaintyMetric');
    }
    const consistent = {...modified,config:{...modified.config,
      prismDatasetPresentation:records.map(r=>({...r,xyPresentation:'mean-'+other}))}};
    const candidate = await doc.compareSavebackProof(currentProof,consistent,{},metadata);
    expect(candidate.valid).toBe(true);
    expect(candidate.changedPaths).toContain('/payload/config/prismDatasetPresentation');
    expect((await doc.compareSavebackProof(proof,migrated,{},metadata)).changedPaths).toEqual([]);
  });

  test('ordinary summary scope and Pie total migration preserve native proof but edits do not', async () => {
    const doc = window.Shared.prismDocument;
    for(const [type,oldConfig,newConfig,changed] of [
      ['pie',{chartType:'donut',prismTotalVisible:true},{chartType:'donut',showTotal:true},{showTotal:false}],
      ['box',{graphType:'strip',tableFormat:'grouped',prismGraphPresentation:{version:1,kind:'grouped-category-summary',summaryScope:'category',nativeSummary:'mean-point'}},{summaryScope:'category'},{summaryScope:'series'}]
    ]){
      const old = {type,data:[['A'],[1]],config:oldConfig};
      const proof = await doc.createSavebackProof(old,{}, {type});
      const migrated = {...old,config:{...oldConfig,...newConfig}};
      if(type === 'pie') delete migrated.config.prismTotalVisible;
      expect((await doc.compareSavebackProof(proof,migrated,{}, {type})).changedPaths).toEqual([]);
      const edited = {...migrated,config:{...migrated.config,...changed}};
      expect((await doc.compareSavebackProof(proof,edited,{}, {type})).valid).toBe(false);
      // Exercise the historical field-address layout.
      const historical = JSON.parse(JSON.stringify(proof));
      if(type === 'pie'){
        historical.fingerprints['/payload/config/prismTotalVisible'] = historical.fingerprints['/payload/config/showTotal'];
        delete historical.fingerprints['/payload/config/showTotal'];
      }else delete historical.fingerprints['/payload/config/summaryScope'];
      expect((await doc.compareSavebackProof(historical,migrated,{}, {type})).changedPaths).toEqual([]);
      expect((await doc.compareSavebackProof(historical,edited,{}, {type})).valid).toBe(false);
    }
  });

  test('Scatter legacy presentation aliases do not block canonical save proofs', async () => {
    const payload = {
      type: 'scatter',
      data: [['X', 'A'], ['1', '2']],
      config: {
        prismDatasetPresentation: [{ sourceId: 'dataset-a', xyPresentation: 'per-dataset' }],
        prismXYPresentation: ['per-dataset'],
        prismXYUncertaintyVisible: [false]
      }
    };
    const metadata = { type: 'scatter', title: 'Scatter' };
    const layout = {};
    const proof = await window.Shared.prismDocument.createSavebackProof(payload, layout, metadata);
    payload.config.prismXYPresentation = ['individual'];
    payload.config.prismXYUncertaintyVisible = [true];
    const compared = await window.Shared.prismDocument.compareSavebackProof(proof, payload, layout, metadata);
    expect(compared.valid).toBe(true);
    expect(compared.changedPaths).not.toContain('/payload/config/prismXYPresentation');
    expect(compared.changedPaths).not.toContain('/payload/config/prismXYUncertaintyVisible');
  });

  test('computed primary matrices and statistics caches follow the owner without losing view settings', async () => {
    const doc = window.Shared.prismDocument;
    const payload = {
      type: 'scatter', data: [['X','Y'],[1,2]],
      config: { stats: { precomputedStats: { groupedSeriesStats: [{ value: 2 }] }, test: 'unchanged' } },
      dataViews: { views: [{ id:'raw', kind:'raw', readOnly:true, title:'log10(X)', revision:1, data:[['X','Y'],[1,2]] }] }
    };
    const metadata = { type:'scatter' };
    const proof = await doc.createSavebackProof(payload,{},metadata);
    payload.data[1][1] = 4;
    payload.dataViews.views[0].data[1][1] = 4;
    payload.dataViews.views[0].revision += 1;
    payload.config.stats.precomputedStats.groupedSeriesStats[0].value = 4;
    const compared = await doc.compareSavebackProof(proof,payload,{},metadata);
    expect(compared.valid).toBe(true);
    expect(compared.changedPaths).toEqual(['/payload/data']);
    expect(compared.derivedPaths).toContain('/payload/dataViews/views');
    payload.dataViews.views[0].data[1][1] = 99;
    expect((await doc.compareSavebackProof(proof,payload,{},metadata)).valid).toBe(false);
    payload.dataViews.views[0].data[1][1] = 4;
    payload.dataViews.views[0].title = 'Changed definition';
    expect((await doc.compareSavebackProof(proof,payload,{},metadata)).valid).toBe(false);
    payload.dataViews.views[0].title = 'log10(X)';
    payload.config.stats.test = 'changed';
    expect((await doc.compareSavebackProof(proof,payload,{},metadata)).valid).toBe(false);
  });

  test('editable primary view padding is not a native edit, but mismatches and other view changes remain protected', async () => {
    const doc = window.Shared.prismDocument;
    const metadata = { type:'scatter' };
    const payload = {
      type:'scatter', data:[['X','Y'],[1,2],['','']], config:{},
      dataViews:{ views:[
        {id:'raw',kind:'raw',readOnly:false,title:'Raw',revision:1,data:[['X','Y'],[1,2],['','']]},
        {id:'view-2',kind:'derived',sourceViewId:'raw',title:'Residuals',
          transformSpec:{type:'residuals',runtimeOnly:true},computationKey:'scatter:residuals',
          replayable:false,data:[['X','Residual'],[1,0]]}
      ] }
    };
    const proof = await doc.createSavebackProof(payload,{},metadata);
    expect(proof.primaryViewDefinitionHash).toMatch(/^[a-f0-9]{64}$/);
    payload.data.pop();
    const raw = payload.dataViews.views[0];
    raw.data.pop();
    raw.revision += 1;
    payload.dataViews.views[1].sourceDataStale = true;
    payload.dataViews.views[1].sourceDatasetRevision = 1;
    const compare = () => doc.compareSavebackProof(proof,payload,{},metadata);
    const compared = await compare();
    expect(compared.valid).toBe(true);
    expect(compared.changedPaths).toEqual([]);
    expect(compared.derivedPaths).toContain('/payload/dataViews/views');
    raw.data[1][1] = 3;
    expect((await compare()).valid).toBe(false);
    payload.data[1][1] = 3;
    expect((await compare()).dataPaths).toEqual(['/payload/data']);
    raw.title = 'Edited';
    expect((await compare()).valid).toBe(false);
    raw.title = 'Raw';
    payload.dataViews.views[1].data[1][1] = 5;
    expect((await compare()).valid).toBe(false);
  });

  test('tracks rich-title style leaves while keeping run boundaries immutable', async () => {
    const payload = { type: 'scatter', data: [], config: { fontStyles: { graphTitle: {
      inlineSegments: [
        { start: 0, end: 5, style: { fontWeight: '700', fontStyle: 'normal' } },
        { start: 5, end: 10, style: { fontWeight: '400', fontStyle: 'italic' } }
      ]
    } } } };
    const metadata = { type: 'scatter', title: 'Scatter' };
    const proof = await window.Shared.prismDocument.createSavebackProof(payload, {}, metadata);
    payload.config.fontStyles.graphTitle.inlineSegments[1].style.fontStyle = 'normal';
    const compared = await window.Shared.prismDocument.compareSavebackProof(proof, payload, {}, metadata);
    expect(compared.valid).toBe(true);
    expect(compared.textPaths).toEqual([
      '/payload/config/fontStyles/graphTitle/inlineSegments/1/style/fontStyle'
    ]);

    payload.config.fontStyles.graphTitle.inlineSegments[1].start = 4;
    const changedBoundary = await window.Shared.prismDocument.compareSavebackProof(proof, payload, {}, metadata);
    expect(changedBoundary.valid).toBe(false);
    expect(changedBoundary.unrelatedPaths).toContain(
      '/payload/config/fontStyles/graphTitle/inlineSegments/1/start');

    const removedProof = await window.Shared.prismDocument.createSavebackProof(payload, {}, metadata);
    delete payload.config.fontStyles.graphTitle.inlineSegments;
    const removed = await window.Shared.prismDocument.compareSavebackProof(removedProof, payload, {}, metadata);
    expect(removed.valid).toBe(false);
    expect(removed.unrelatedPaths.some(path => path.includes('/inlineSegments/'))).toBe(true);
  });

  beforeEach(() => {
    jest.resetModules();
    sourceBytes = new Uint8Array(fs.readFileSync(fixturePath));
    window.crypto = webcrypto;
    window.JSZip = JSZip;
    window.pako = pako;
    window.Shared = {};
    require('../../js/shared/prismBinary.js');
    require('../../js/shared/prismCapabilities.js');
    require('../../js/shared/prismDocument.js');
    require('../../js/shared/prismCodec.js');
    require('../../js/shared/prismWriter.js');
  });

  afterEach(() => {
    delete window.Shared;
    delete window.JSZip;
    delete window.pako;
  });


  test('grouped structural style comparison preserves the physical baseline and detects real appearance edits', async () => {
    require('../../js/shared/linkedDatasets.js');
    const doc = window.Shared.prismDocument;
    const transform = window.Shared.linkedDatasets.columnIdentityTransform([1,2,3,4,5,6],[1,3,7,4,6,8]);
    const payload = {type:'box',data:[],config:{tableFormat:'grouped',
      pointStyles:{0:{size:3},1:{size:4},2:{size:5},3:{size:6},4:{size:7},5:{size:8}},
      summaryStyles:{2:{color:'#123456'},5:{color:'#654321'}},
      traceShapeStylesByType:{violin:{2:{fill:'#abcdef'},5:{fill:'#fedcba'}}},
      colors:['#000000','#ffffff']}};
    const proof = await doc.createSavebackProof(payload,{},{});
    const savedProof = JSON.stringify(proof);
    const next = JSON.parse(JSON.stringify(payload));
    for (const field of ['pointStyles','summaryStyles']) {
      next.config[field] = transform.indexed(payload.config[field],field);
    }
    next.config.traceShapeStylesByType.violin = transform.indexed(payload.config.traceShapeStylesByType.violin,'violin');
    const compare = () => doc.compareSavebackProof(proof,next,{}, {},{groupedConditionTransform:transform});
    const structural = await compare();
    expect(structural.allChangedPaths).toEqual([]);
    expect(structural.baselineStyleFields['/payload/config/pointStyles/1/size']).toBe(5);
    expect(structural.baselineStyleFields['/payload/config/pointStyles/2/size']).toBeUndefined();
    next.config.pointStyles[1].size = 10;
    next.config.pointStyles[2] = {size:12};
    next.config.traceShapeStylesByType.violin[4].fill = '#ff0000';
    const edited = await compare();
    expect(edited.stylePaths).toEqual(expect.arrayContaining([
      '/payload/config/pointStyles/1/size','/payload/config/pointStyles/2/size']));
    expect(edited.localPaths).toContain('/payload/config/traceShapeStylesByType/violin/4/fill');
    expect(JSON.stringify(proof)).toBe(savedProof);
  });

  test('native source-only authority is independent of graph proof and rejects conflicting or computed owners', async () => {
    require('../../js/shared/linkedDatasets.js');
    const doc = window.Shared.prismDocument;
    const binding = { sourceTableOnly: true, sourceFormat: 'prism', tableType: 'column',
      dataFormat: 'y_single', dataSheetId: 'sheet', tableId: 'table', datasetIds: ['a'] };
    const source = [['A'], ['1'], ['2']];
    const projection = { version: 1, width: 1, cells: [[0], [1], [2]], local: [[''], [''], ['']] };
    binding.sourceProjection = projection;
    const descriptor = { baselineHash: await doc.sha256(sourceBytes) };
    const proof = await doc.createSourceTableProof(descriptor, binding, source);
    descriptor.sourceTableProofs = [proof];
    const entry = { binding, tab: { datasetId: 'canonical', dataBindings: [{ datasetId:'canonical',projection }],
      linkedSourceData: source, payload: { data: source } } };
    expect(doc.getSourceTableProof(descriptor, binding)).toEqual(proof);
    const groups = await doc.validateSourceTableOwners(descriptor,[entry]);
    expect(groups.get('table')).toMatchObject({changed:false,entries:[entry],editableEntries:[entry],verifiedDerivedEntries:[]});
    await expect(doc.validateSourceTableOwners(descriptor, [entry, {
      binding, tab: { ...entry.tab, datasetId: 'independent',dataBindings:[{datasetId:'independent',projection}] }
    }])).rejects.toThrow(/conflicting versions/);
    await expect(doc.validateSourceTableOwners(descriptor, [{
      binding, tab: { ...entry.tab, dataBindings: [{ datasetId:'canonical',projection, computed: true }] }
    }])).rejects.toThrow(/computed table/);
    await expect(doc.validateSourceTableOwners(descriptor, [{
      binding, tab: { ...entry.tab, payload: { data: [['A'], ['99'], ['2']] } }
    }])).rejects.toThrow(/does not match/);
    await expect(doc.validateSourceTableOwners({ ...descriptor, sourceTableProofs: [proof, proof] }, [entry]))
      .rejects.toThrow(/inconsistent native source-table proof/);
    expect(doc.getSourceTableProof(descriptor, { ...binding, datasetIds: ['b'] })).toBeNull();
    const archived = {...descriptor,sourceId:'native-source',schemaVersion:1,sourceFormat:'prism',
      baselineByteLength:sourceBytes.length};
    expect(doc.validateDescriptor(archived)).toBe(archived);
    for (const invalid of [
      {...proof,sourceHash:'0'.repeat(64)}, {...proof,width:0}, {...proof,rowCount:0},
      {...proof,datasetIds:['a','a']}, {...proof,xDatasetId:'a'},
      {...proof,matrixHash:'invalid'}
    ]) expect(() => doc.validateDescriptor({...archived,sourceTableProofs:[invalid]})).toThrow(/source-table proof/);
    expect(() => doc.validateDescriptor({...archived,sourceTableProofs:[proof,proof]})).toThrow(/source-table proof/);
    expect(() => doc.validateSourceBindingProof(archived,{...binding,datasetIds:['b']})).toThrow(/inconsistent/);
    expect(() => doc.validateSourceBindingProof({...archived,sourceTableProofs:undefined},binding)).toThrow(/Missing/);
    expect(doc.registerSourceTableProof(descriptor,proof)).toBe(proof);
    expect(descriptor.sourceTableProofs).toHaveLength(1);
    expect(() => doc.registerSourceTableProof(descriptor,{...proof,matrixHash:'0'.repeat(64)})).toThrow(/Conflicting/);
    expect(() => doc.registerSourceTableProof(descriptor,{...proof,tableId:'other',dataSheetId:'other-sheet'})).toThrow(/ambiguous/);
    expect(descriptor.sourceTableProofs).toHaveLength(1);
    const secondBinding = {...binding,tableId:'other',dataSheetId:'other-sheet',datasetIds:['b']};
    doc.registerSourceTableProof(descriptor,await doc.createSourceTableProof(descriptor,secondBinding,source));
    await expect(doc.validateSourceTableOwners(descriptor,[entry,{...entry,binding:secondBinding}]))
      .rejects.toThrow(/multiple native source tables/);
    await expect(doc.validateSourceTableOwners(descriptor,[{...entry,tab:{...entry.tab,dataBindings:[{datasetId:'other',projection}]}}]))
      .rejects.toThrow(/no longer linked/);
    const alteredProjection = {...projection,cells:[[0],[2],[1]]};
    await expect(doc.validateSourceTableOwners(descriptor,[{...entry,tab:{...entry.tab,
      dataBindings:[{datasetId:'canonical',projection:alteredProjection}],payload:{data:[['A'],['2'],['1']]}}}]))
      .rejects.toThrow(/projection mapping/);
  });


  test('native canonical owner rejects row-identity changes even when observations are identical', async () => {
    require('../../js/shared/linkedDatasets.js');
    const doc=window.Shared.prismDocument;
    const source=[['A','B'],['1','1'],['1','1']];
    const projection={version:1,width:2,cells:[[0,1],[2,3],[4,5]],local:[['',''],['',''],['','']],
      sourceRowIds:[0,1,2],sourceColumnIds:[10,11]};
    const binding={sourceFormat:'prism',tableType:'column',dataFormat:'y_single',dataSheetId:'sheet',
      tableId:'table',datasetIds:['a','b'],sourceProjection:projection};
    const descriptor={sourceFormat:'prism',baselineHash:'a'.repeat(64)};
    descriptor.sourceTableProofs=[await doc.createSourceTableProof(descriptor,binding,source)];
    const build=(options={})=>{
      const current={...projection,...options.projection};
      const data=options.data||source;
      const tab={datasetId:'canonical',dataBindings:[{datasetId:'canonical',projection:current}],
        linkedSourceData:data,payload:{data:source},...options.tab};
      return {binding:{...binding,...options.binding},tab};
    };
    const check=entry=>doc.validateSourceTableOwners(descriptor,[entry]);
    expect((await check(build())).get('table').changed).toBe(false);
    expect((await check(build({data:[['A','B'],['9','1'],['1','1']],
      tab:{payload:{data:[['A','B'],['9','1'],['1','1']]}}}))).get('table').changed).toBe(true);
    for(const ids of [[0,2,1],[0,1,3],[0,2,3]]){
      await expect(check(build({projection:{sourceRowIds:ids}}))).rejects.toThrow(/structural row changes/);
    }
    await expect(check(build({data:source.slice(0,2),projection:{sourceRowIds:[0,1]}})))
      .rejects.toThrow(/structural row changes/);
    await expect(check(build({projection:{sourceRowIds:[0,1,1]}}))).rejects.toThrow(/observation identities/);
    await expect(check(build({tab:{linkedSourceRows:{ids:[0,2,1]}}}))).rejects.toThrow(/observation identities/);
    await expect(check(build({binding:{sourceRowIds:[0,2,1]}}))).rejects.toThrow(/observation identities/);
    await expect(check(build({projection:{sourceColumnIds:[11,10]}}))).rejects.toThrow(/dataset identities/);
    await expect(check(build({tab:{linkedSourceColumns:{ids:[11,10]}}}))).rejects.toThrow(/dataset identities/);
    await expect(check(build({projection:{sourceColumnIds:undefined}}))).rejects.toThrow(/dataset identities/);
    // Append-only identity prefixes remain eligible for the existing
    // graph-scoped physical writer; source-only growth stays blocked.
    const grown=[...source,['2','3']];
    const appended=build({data:grown,projection:{sourceRowIds:[0,1,2,3]}});
    expect((await check(appended)).get('table').changed).toBe(true);
    await expect(check({...appended,binding:{...appended.binding,sourceTableOnly:true}}))
      .rejects.toThrow(/Source-only structural/);
    // The old raw projection without explicit column identities still
    // uses its original physical coordinate proof.
    const legacy={...projection};delete legacy.sourceColumnIds;
    expect((await check(build({binding:{sourceProjection:legacy},projection:{sourceColumnIds:undefined}})))
      .get('table').changed).toBe(false);
  });

  test('owned analysis cache distinguishes full, absent and partial groups without granting write permission',async()=>{
    const inspect=window.Shared.prismWriter.inspectOwnedAnalysisCache;
    const schema='analyses/frequency_distribution/results.schema.json';
    const resultName='analyses/a/results.json',parameterName='analyses/a/parameters.dt';
    const options={analysisId:'a',sourceTableId:'source',resultSchema:schema,resultTableIds:['r1','r2'],
      materializedPolicy:'remove',removeParameterCache:true};
    const archive=()=>{
      const zip=new JSZip();
      zip.file(resultName,JSON.stringify({'@class':'AnalysisResults',$id:schema,version:'0.0.0',
        content:{status:{error:'VALID'}}}));
      zip.file(parameterName,new Uint8Array([1]));
      for(const id of options.resultTableIds){
        const prefix='data/tables/'+id+'/';
        zip.file(prefix+'content.json',JSON.stringify({$id:'sheets/data_sheet/data_table/data_table_storage.schema.json',
          version:1,numberOfRows:2,numberOfColumns:1}));
        zip.file(prefix+'data.csv','1\n2\n');
        zip.file(prefix+'data.dt',new Uint8Array([2]));
      }
      return zip;
    };
    const complete=archive();
    const cache=await inspect(complete,options);
    expect(cache.state).toBe('complete');
    expect(cache.cacheMembers).toEqual([resultName,parameterName,...options.resultTableIds.flatMap(id=>
      ['content.json','data.csv','data.dt'].map(name=>'data/tables/'+id+'/'+name))]);
    for(const name of cache.cacheMembers){
      const partial=archive();partial.remove(name);
      expect((await inspect(partial,options)).state).toBe('incomplete');
    }
    const absent=archive();
    cache.cacheMembers.forEach(name=>absent.remove(name));
    expect((await inspect(absent,options)).state).toBe('absent');
    const retained={...options,materializedPolicy:'retain'};
    expect((await inspect(complete,retained)).cacheMembers).toEqual([resultName,parameterName]);
    const retainedAbsent=archive();retainedAbsent.remove(resultName);retainedAbsent.remove(parameterName);
    expect((await inspect(retainedAbsent,retained)).state).toBe('absent');
    retainedAbsent.remove('data/tables/r1/data.dt');
    expect((await inspect(retainedAbsent,retained)).state).toBe('incomplete');
    expect((await inspect(absent,retained)).state).toBe('incomplete');
    const sourceOnly={...options,removeParameterCache:false};
    const sourceInvalidated=archive();
    (await inspect(sourceInvalidated,sourceOnly)).cacheMembers.forEach(name=>sourceInvalidated.remove(name));
    expect(sourceInvalidated.file(parameterName)).toBeTruthy();
    expect((await inspect(sourceInvalidated,sourceOnly)).state).toBe('absent');
    expect((await inspect(sourceInvalidated,options)).state).toBe('incomplete');
    const retainParameter={...options,materializedPolicy:'retain',
      removeParameterCache:false,retainParameterCache:true};
    for(const resultPresent of [true,false]){
      for(const parameterPresent of [true,false]){
        const zip=archive();
        if(!resultPresent) zip.remove(resultName);
        if(!parameterPresent) zip.remove(parameterName);
        const checked=await inspect(zip,retainParameter);
        expect(checked.state).toBe(!parameterPresent?'incomplete':resultPresent?'complete':'absent');
        expect(checked.cacheMembers).toEqual([resultName]);
        if(parameterPresent){
          zip.remove('data/tables/r1/data.dt');
          expect((await inspect(zip,retainParameter)).state).toBe('incomplete');
        }
      }
    }
    expect((await inspect(complete,{...retainParameter,removeParameterCache:true})).state).toBe('incomplete');
    const wrongSchema=archive();
    wrongSchema.file(resultName,JSON.stringify({'@class':'AnalysisResults',$id:'wrong',version:'0.0.0',
      content:{status:{error:'VALID'}}}));
    expect((await inspect(wrongSchema,options)).state).toBe('incomplete');
    // Well-formed JSON can still violate the native object schema.
    for(const member of [resultName,'data/tables/r1/content.json']){
      for(const value of [null,[],false,{},42,'text']){
        const malformed=archive();malformed.file(member,JSON.stringify(value));
        expect((await inspect(malformed,options)).state).toBe('incomplete');
      }
    }
    const legacy=archive();legacy.file(resultName,JSON.stringify({'@class':'AnalysisResults'}));
    expect((await inspect(legacy,options)).state).toBe('incomplete');
    expect((await inspect(legacy,{...options,allowLegacyStub:true})).state).toBe('complete');
    expect((await inspect(complete,{...options,resultTableIds:['source']})).state).toBe('incomplete');
    expect((await inspect(complete,{...options,resultTableIds:['r1','r1']})).state).toBe('incomplete');
  });


  test('parameter-only cache inspection preserves qualified ROC policy and rejects either partial correlation cache',async()=>{
    const inspect=window.Shared.prismWriter.inspectOwnedAnalysisParameterCache;
    const prefix='analyses/a/',resultName=prefix+'results.json',parameterName=prefix+'parameters.dt';
    for(const [resultSchema,parameterCachePolicy] of [
      ['analyses/roc_curve/results.schema.json',null],
      ['analyses/correlation/results.schema.json','remove-owned-binary-parameters']
    ]){
      for(const result of [false,true]){
        for(const parameter of [false,true]){
          const zip=new JSZip();
          if(result) zip.file(resultName,JSON.stringify({$id:resultSchema}));
          if(parameter) zip.file(parameterName,new Uint8Array([1]));
          const cache=await inspect(zip,{analysisId:'a',resultSchema,parameterCachePolicy});
          const expected=parameterCachePolicy===null ? (result?'complete':'absent')
            : result===parameter ? (result?'complete':'absent') : 'incomplete';
          expect(cache.state).toBe(expected);
          expect(cache.cacheMembers).toEqual(parameterCachePolicy===null?[resultName]:[resultName,parameterName]);
          expect(cache.resultBefore===null).toBe(expected!=='complete');
        }
      }
      for(const value of [null,[],{},false,{$id:'wrong'}]){
        const zip=new JSZip();
        zip.file(resultName,JSON.stringify(value));
        zip.file(parameterName,new Uint8Array([1]));
        expect((await inspect(zip,{analysisId:'a',resultSchema,parameterCachePolicy})).state).toBe('incomplete');
      }
    }
    expect((await inspect(new JSZip(),{analysisId:'a',resultSchema:'schema',parameterCachePolicy:'unknown'})).state).toBe('incomplete');
    // Opt-in is directional and correlation-specific; all original default
    // policy cases above must remain unchanged.
    for(const resultSchema of ['analyses/correlation/results.schema.json','analyses/roc_curve/results.schema.json']){
      for(const result of [false,true])for(const parameter of [false,true]){
        const zip=new JSZip();
        if(result) zip.file(resultName,JSON.stringify({$id:resultSchema}));
        if(parameter) zip.file(parameterName,new Uint8Array([1]));
        const cache=await inspect(zip,{analysisId:'a',resultSchema,
          parameterCachePolicy:'remove-owned-binary-parameters',allowResultOnlyInvalidated:true});
        const expected=result===parameter?(result?'complete':'absent'):
          !result&&parameter&&resultSchema.includes('/correlation/')?'result-only-absent':'incomplete';
        expect(cache.state).toBe(expected);
      }
    }
  });

  test('physical numeric source effects distinguish fixed terminal clears from structural or compound edits',()=>{
    const source=window.Shared.prismSourceModel;
    const rows=text=>source.parseNativeCsvRecords(text);
    const classify=(a,b)=>source.classifyFixedShapeNumericSourceEdit(rows(a),rows(b));
    expect(classify('1\n2\n3','1\n4\n3')).toBe('numeric-replacement');
    expect(classify('1\n2\n3','1\n2\n""')).toBe('terminal-numeric-clear');
    expect(classify('1\n2\n3\n','1\n2\n\n')).toBe('terminal-numeric-clear');
    for(const [a,b] of [
      ['1\n2\n3','1\n2'],['1\n2\n3','1\n\n3'],
      ['1\n2\n3','4\n2\n""'],['1\n2\n3','1\n\n\n'],
      ['1\n\n3','1\n\n""'],['1,2\n3,4','1,2\n3,'],
      ['1\n2\n3','1\n2\ntext'],['1\n2\n3','1\n2\n ']
    ]) expect(classify(a,b)).toBeNull();
  });

  test('native physical exclusion effect is reversible, isolated and distinct from numeric clearing',()=>{
    const source=window.Shared.prismSourceModel;
    const model={ '@class':'DataSet',uid:'physical-Y',format:'y_single',title:'A',
      replicates:[{'@class':'DriverReplicate',valueType:'real',commonAttributes:['NUMERIC'],
        decimalsLength:3,significantDigitsCount:7,firstRow:0,lastRow:49}]};
    const original=structuredClone(model);
    expect(source.readNativeSingleColumnExclusionRows(model)).toEqual([]);
    const plan=source.planNativeSingleColumnExclusionEffect(model,[1]);
    expect(plan).toMatchObject({kind:'single-cell-exclusion-toggle',datasetId:'physical-Y',originRows:[],targetRows:[1]});
    expect(plan.dataset.replicates[0].cellAttributes).toEqual([{rows:'1',attributes:['EXCLUDED']}]);
    expect(model).toEqual(original);
    expect(source.classifyNativeSingleColumnExclusionEffect(model,plan.dataset)).toEqual(plan);
    expect(source.readNativeSingleColumnExclusionRows(plan.dataset)).toEqual([1]);
    const reverse=source.planNativeSingleColumnExclusionEffect(plan.dataset,[]);
    expect(reverse.dataset).toEqual(original);
    expect(source.classifyNativeSingleColumnExclusionEffect(plan.dataset,reverse.dataset)).toEqual(reverse);
    for(const rows of [[],[1,2],[-1],[50],['1'],[1.2]]){
      expect(source.planNativeSingleColumnExclusionEffect(model,rows)).toBeNull();
    }
    expect(source.planNativeSingleColumnExclusionEffect(plan.dataset,[2])).toBeNull();
    for(const mutate of [
      m=>{m.title='different';},m=>{m.uid='other';},
      m=>{m.replicates[0].lastRow=48;},
      m=>{m.replicates[0].commonAttributes.push('EXCLUDED');},
      m=>{m.replicates[0].cellAttributes[0].attributes.push('USER');},
      m=>{m.replicates[0].cellAttributes[0].rows='1~2';},
      m=>{m.replicates[0].cellAttributes[0].rows='01';},
      m=>{m.replicates[0].cellAttributes.push({rows:'1',attributes:['EXCLUDED']});}
    ]){
      const changed=structuredClone(plan.dataset);mutate(changed);
      expect(source.classifyNativeSingleColumnExclusionEffect(model,changed)).toBeNull();
    }
    expect(source.parsePrismRowSelectors('0,2~4;7',8)).toEqual({rows:[0,2,3,4,7],invalid:[]});
    expect(source.parsePrismRowSelectors('3~1 8',8).invalid).toHaveLength(2);
  });

  test('grouped exclusion metadata preserves replicate identity and compact native ranges on reciprocal toggles',()=>{
    const source=window.Shared.prismSourceModel;
    const replicate={'@class':'DriverReplicate',valueType:'real',commonAttributes:['NUMERIC'],
      maxWidth:123,significantDigitsCount:7,firstRow:0,lastRow:3};
    const dataset={'@class':'DataSet',uid:'physical-Y',format:'y_replicates',title:'A',
      'replicate ranges':[{range:'0~7',replicate}]};
    const original=structuredClone(dataset);
    const target=[[0],[],[],[],[],[],[],[]];
    const plan=source.planGroupedReplicateExclusions(dataset,8,4,target);
    expect(plan).toMatchObject({changed:true,origin:Array.from({length:8},()=>[])});
    expect(plan.dataset['replicate ranges']).toEqual([
      {range:'0',replicate:{...replicate,cellAttributes:[{rows:'0',attributes:['EXCLUDED']}]}},
      {range:'1~7',replicate}
    ]);
    expect(dataset).toEqual(original);
    expect(source.readGroupedReplicateExclusions(plan.dataset,8,4)).toEqual(target);
    expect(source.planGroupedReplicateExclusions(plan.dataset,8,4,plan.origin).dataset).toEqual(original);
    expect(source.planGroupedReplicateExclusions(dataset,8,4,plan.origin).changed).toBe(false);
    expect(source.planGroupedReplicateExclusions(dataset,8,4,[[4],...target.slice(1)])).toBeNull();
    expect(source.planGroupedReplicateExclusions(dataset,8,4,[[0,0],...target.slice(1)])).toBeNull();
    const foreign=structuredClone(plan.dataset);
    foreign['replicate ranges'][0].replicate.cellAttributes[0].attributes.push('USER');
    expect(source.readGroupedReplicateExclusions(foreign,8,4)).toBeNull();
  });

  test('grouped structural replicate metadata follows retained rows and excludes physical capacity',()=>{
    const source=window.Shared.prismSourceModel;
    const replicate={'@class':'DriverReplicate',valueType:'real',commonAttributes:['NUMERIC'],
      maxWidth:123,significantDigitsCount:7,firstRow:0,lastRow:3};
    const dataset={'@class':'DataSet',uid:'physical-Y',format:'y_replicates',title:'A',replicates:[
      {...replicate,cellAttributes:[{rows:'1,3',attributes:['EXCLUDED']}]},replicate]};
    const original=structuredClone(dataset);
    const records=rows=>rows.map(cells=>({cells}));
    const before=records([['1','2'],['3','4'],['5','6'],['7','8']]);
    const after=records([['1','2'],['5','6'],['7','8'],['','']]);
    const options={before,after,sourceRows:[0,2,3,null],start:0,role:'y',targetExclusions:[[2],[]]};
    const plan=source.planGroupedReplicateStructure(dataset,2,options);
    expect(plan.origin).toEqual([[1,3],[]]);
    expect(plan.dataset.replicates).toEqual([
      {...replicate,lastRow:2,cellAttributes:[{rows:'1',attributes:[]},{rows:'2',attributes:['EXCLUDED']}]},
      {...replicate,lastRow:2,cellAttributes:[{rows:'1,2',attributes:[]}]}
    ]);
    expect(dataset).toEqual(original);
    expect(source.planGroupedReplicateStructure(dataset,2,{...options,sourceRows:[0,3,2,null]})).toBeNull();
    expect(source.planGroupedReplicateStructure(dataset,2,{...options,targetExclusions:[[3],[]]})).toBeNull();
    const unknown=structuredClone(dataset);
    unknown.replicates[0].cellAttributes[0].attributes.push('USER');
    expect(source.planGroupedReplicateStructure(unknown,2,options)).toBeNull();
  });

  test('native dataset title aliases expand by physical ownership, not equal text',()=>{
    const doc=window.Shared.prismDocument;
    const binding={tableId:'table',sourceCellMap:{sourceColumns:['label','A','A','B','B'].map((datasetUid,i)=>
      ({tableUid:'table',datasetUid,sourceColumn:i}))}};
    const record={cells:[['Category','same','same','same','same'],['row',1,2,3,4]]};
    expect(doc.expandSourceTitleWrites(binding,record,[{row:0,col:1,value:'new'},{row:1,col:4,value:5}]))
      .toEqual([{row:0,col:1,value:'new'},{row:1,col:4,value:5},{row:0,col:2,value:'new'}]);
    expect(doc.expandSourceTitleWrites(binding,record,[{row:0,col:1,value:'A'},{row:0,col:2,value:'B'}])).toBeNull();
    expect(record.cells[0]).toEqual(['Category','same','same','same','same']);
  });

  test('frequency recipe proof independently validates current source and generated view before a combined edit',async()=>{
    require('../../js/shared/dataTransforms.js');
    require('../../js/shared/dataViewPersistence.js');
    const model=require('../../js/shared/histFrequencyModel.js');
    const doc=window.Shared.prismDocument;
    // These fixtures have no exclusions. Limit the table dependency to
    // the identity projection; use real frequency and view-lineage models.
    window.Shared.hot={applyExclusionsToMatrix:matrix=>matrix};
    const origin=model.createDefaultHistFrequencySettings();
    const target={...origin,createMode:'cumulative',tabulateMode:'percent'};
    const original=[['A'],[1],[2],[3],[7],[9]];
    const edited=[['A'],[1],[4],[3],[7],[9]];
    const metadata={title:'Histogram',type:'hist'};
    function payload(data,frequency,revision){
      const config={plotMode:'histogram',frequency,axisLimits:{xMin:0,xMax:10},bins:10};
      const computed=model.buildFullDomainFrequencyView(data,config);
      return {type:'hist',data,config,activeDataViewId:'raw',dataViews:{activeViewId:'raw',views:[
        {id:'raw',kind:'raw',readOnly:false,title:'Raw',data,revision},
        {id:'frequency',kind:'derived',readOnly:false,replayable:false,
          title:model.buildHistFrequencyTableViewTitle(frequency),sourceViewId:'raw',
          computationKey:'hist:frequency-table',data:computed.data,summary:computed.summary,
          transformSpec:computed.transformSpec,sourceDatasetRevision:revision,revision}
      ]}};
    }
    const originalPayload=payload(original,origin,1);
    const proof=await doc.createSavebackProof(originalPayload,{},metadata);
    expect(proof.verifiedPrimaryViewDefinitionHash).toMatch(/^[a-f0-9]{64}$/);
    const verify=(p,settings=origin,sourceChanged=true,baseline=proof)=>
      doc.verifyFrequencyRecipeTransition(baseline,p,{},metadata,settings,{sourceChanged});
    const sourceOnly=payload(edited,origin,2);
    const sourceComparison=await doc.compareSavebackProof(proof,sourceOnly,{},metadata);
    expect(sourceComparison.verifiedPrimaryViewUnchanged).toBe(true);
    expect(sourceComparison.derivedPaths).toContain('/payload/dataViews/views');
    const forgedSource=JSON.parse(JSON.stringify(sourceOnly));
    forgedSource.dataViews.views[1].data[1][1]=123456;
    expect((await doc.compareSavebackProof(proof,forgedSource,{},metadata)).verifiedPrimaryViewUnchanged).toBe(false);
    const combined=payload(edited,target,2);
    const valid=await verify(combined);
    expect(valid).toMatchObject({target,domain:model.describeAutoFrequencyDomain(edited),
      edits:expect.arrayContaining([{path:'/payload/config/frequency/createMode',baseline:'frequency',value:'cumulative'},
        {path:'/payload/config/frequency/tabulateMode',baseline:'count',value:'percent'}])});
    expect(await verify(combined,origin,false)).toBeNull();
    expect(await verify(payload(original,target,2),origin,true)).toBeNull();
    expect(await verify(payload(original,target,2),origin,false)).not.toBeNull();
    const dormant={...origin,manualBinWidth:4,firstCenter:2,lastCenter:8};
    const dormantPaths=['firstCenter','lastCenter','manualBinWidth'].map(key=>'/payload/config/frequency/'+key);
    for(const [data,sourceChanged] of [[original,false],[edited,true]]){
      const verified=await verify(payload(data,dormant,2),origin,sourceChanged);
      expect(verified).toMatchObject({target:origin,edits:[],localPaths:expect.arrayContaining(dormantPaths)});
    }
    expect(await verify(payload(original,origin,2),origin,false)).toBeNull();
    expect(await verify(payload(edited,origin,2),origin,true)).toBeNull();
    const withPreference=await verify(payload(edited,{...target,manualBinWidth:4},2));
    expect(withPreference).toMatchObject({target,edits:valid.edits,localPaths:expect.arrayContaining(['/payload/config/frequency/manualBinWidth'])});
    // Construct a valid computed view first; corrupt only the candidate
    // preference so the proof, not the fixture builder, rejects it.
    const invalidPreference=payload(edited,origin,2);
    invalidPreference.config.frequency.manualBinWidth=-4;
    expect(await verify(invalidPreference)).toBeNull();
    const unrelated=payload(original,dormant,2);unrelated.config.axisLimits.xMax=20;
    expect(await verify(unrelated,origin,false)).toBeNull();
    expect(await verify(combined,{...origin,tabulateMode:'fraction'})).toBeNull();
    expect(await verify(combined,origin,true,{...proof,invariantHash:'0'.repeat(64)})).toBeNull();
    const output=p=>p.dataViews.views[1];
    const invalid=[
      p=>{output(p).sourceDatasetRevision=1;},
      p=>{output(p).sourceDataStale=true;},
      p=>{output(p).data[1][1]+=1;},
      p=>{output(p).title='Renamed table';},
      p=>{output(p).summary={...output(p).summary,bins:999};},
      p=>{output(p).transformSpec={...output(p).transformSpec,tabulateMode:'count'};},
      p=>{p.config.axisLimits.xMax=20;},
      p=>{p.dataViews.views[0].data=original;}
    ];
    for(const corrupt of invalid){
      const p=payload(edited,target,2);corrupt(p);
      expect(await verify(p)).toBeNull();
    }
  });

  test('frequency ancestry alone retains raw projection proof without granting native source authority', async () => {
    require('../../js/shared/linkedDatasets.js');
    const doc = window.Shared.prismDocument;
    const source = [['A'],['1'],['2']];
    const projection = {version:1,width:1,cells:[[0],[1],[2]],local:[[''],[''],['']]};
    const binding = {schemaVersion:1,sourceId:'frequency-source',sourceFormat:'prism',component:'hist',
      tableType:'column',dataFormat:'y_single',dataSheetId:'sheet',tableId:'table',
      datasetIds:['a'],graphId:'graph',graphDatasetIds:['result'],sourceProjection:projection,
      derivedFrequency:{analysisId:'analysis',graphId:'graph',sourceDatasetIds:['a'],resultDatasetId:'result'}};
    const descriptor = {baselineHash:await doc.sha256(sourceBytes)};
    doc.registerSourceTableProof(descriptor,await doc.createSourceTableProof(descriptor,binding,source));
    const owner = data => ({binding,tab:{datasetId:'canonical',linkedSourceData:data,
      dataBindings:[{datasetId:'canonical',projection}],payload:{data}}});
    const original = owner(source);
    expect(doc.nativeSourceRole(binding,original.tab.dataBindings[0])).toBe('dependent-raw');
    expect(doc.bindingSignature(binding)).toContain('derivedFrequency');
    const view=original.tab.dataBindings[0];
    const candidate={...binding,prismProfile:{formatVersion:'1-2-0'},
      savebackProof:{schemaVersion:7,prismGraphBinaryHash:'a'.repeat(64),verifiedPrimaryViewDefinitionHash:'b'.repeat(64)}};
    expect(doc.isFrequencySourceCopyCandidate(candidate,view)).toBe(true);
    for(const invalid of [
      binding,
      {...candidate,prismProfile:{formatVersion:'1-5-1'}},
      {...candidate,retentionOnly:true},
      {...candidate,tableRetentionOnly:true},
      {...candidate,savebackProof:{...candidate.savebackProof,verifiedPrimaryViewDefinitionHash:null}},
      {...candidate,derivedFrequency:{...candidate.derivedFrequency,resultDatasetId:'a'}}
    ]) expect(doc.isFrequencySourceCopyCandidate(invalid,view)).toBe(false);
    expect(doc.isFrequencySourceCopyCandidate(candidate,{...view,computed:true})).toBe(false);
    // The narrow capability does not itself authorize a changed source.
    expect(window.Shared.prismCapabilities.contract.profile.components).not.toContain('hist');
    expect(window.Shared.prismCapabilities.contract.profile.analysisComponents).toContain('hist');
    const frequencyOwner=window.Shared.prismCapabilities.getAnalysisOwnerContract('hist');
    expect(frequencyOwner.fields).toEqual({});
    expect(frequencyOwner.allowSourceEdits).toBe(true);
    expect((await doc.validateSourceTableOwners(descriptor,[original])).get('table'))
      .toMatchObject({changed:false,entries:[original],editableEntries:[],verifiedDerivedEntries:[]});
    const forged = owner(source);
    forged.tab.payload = {data:[['A'],['99'],['2']]};
    await expect(doc.validateSourceTableOwners(descriptor,[forged])).rejects.toThrow(/does not match/);
    await expect(doc.validateSourceTableOwners(descriptor,[owner([['A'],['99'],['2']])]))
      .rejects.toThrow(/no editable source-table owner/);
    const independent = {...binding,graphId:'',graphDatasetIds:[],sourceTableOnly:true};
    delete independent.derivedFrequency;
    const edited = owner([['A'],['99'],['2']]);
    const raw = {...edited,binding:independent};
    expect((await doc.validateSourceTableOwners(descriptor,[edited,raw])).get('table'))
      .toMatchObject({changed:true,editableEntries:[raw],verifiedDerivedEntries:[]});
    for(const relation of [
      {...binding.derivedFrequency,graphId:'wrong'},
      {...binding.derivedFrequency,sourceDatasetIds:['foreign']},
      {...binding.derivedFrequency,resultDatasetId:'a'}
    ]) expect(() => doc.bindingSignature({...binding,derivedFrequency:relation})).toThrow(/Invalid Prism tab binding/);
    expect(() => doc.nativeSourceRole(binding,{computed:true})).toThrow(/frequency source\/result/);
  });

  test('verified derived consequence uses the ordinary computation and rejects changed recipe or mapping', async () => {
    require('../../js/shared/linkedDatasets.js');
    require('../../js/shared/dataTransforms.js');
    const doc = window.Shared.prismDocument, linked = window.Shared.linkedDatasets;
    const source = [['X','Y'],['10','3'],['100','4']];
    const projection = {version:1,width:2,cells:[[0,1],[2,3],[4,5]],local:[['',''],['',''],['','']]};
    const computation = linked.createRawTransformComputation([{
      transformSpec:{type:'log',base:10,pseudoCount:0},
      transformOptions:{headerRows:1,startCol:0,endCol:0,invalidNumeric:'missing'}
    }],'log10(X)','analysis-source');
    const binding = {sourceFormat:'prism',tableType:'xy',dataFormat:'y_single',
      dataSheetId:'sheet',tableId:'table',datasetIds:['y'],xDatasetId:'x',sourceProjection:projection};
    const descriptor = {baselineHash:await doc.sha256(sourceBytes)};
    doc.registerSourceTableProof(descriptor,await doc.createSourceTableProof(descriptor,binding,source));
    const data = [['X','Y'],['1000','3'],['100','4']];
    const original = {binding:{...binding,graphId:'source-graph'},tab:{
      id:'source',datasetId:'canonical',linkedSourceData:data,dataBindings:[{datasetId:'canonical',projection}],
      payload:{data,config:{}}}};
    const derivedData = linked.computePrimaryData(linked.projectData(data,projection),computation);
    const derived = {binding:{...binding,graphId:'derived-graph',sourceComputation:computation},tab:{
      id:'derived',datasetId:'canonical',linkedSourceData:data,
      dataBindings:[{datasetId:'canonical',projection:{...projection,detachedLocalRows:{}},computed:computation}],
      payload:{data:derivedData,config:{}}}};
    const groups = await doc.validateSourceTableOwners(descriptor,[original,derived]);
    expect(groups.get('table')).toMatchObject({changed:true,editableEntries:[original],verifiedDerivedEntries:[derived]});
    const altered = JSON.parse(JSON.stringify(derived));
    altered.tab.payload.data[1][0] = 999;
    await expect(doc.validateSourceTableOwners(descriptor,[original,altered])).rejects.toThrow(/Computed native data/);
    const recipe = JSON.parse(JSON.stringify(derived));
    recipe.tab.dataBindings[0].computed.title = 'different recipe';
    await expect(doc.validateSourceTableOwners(descriptor,[original,recipe])).rejects.toThrow(/Computed native data/);
    const mapped = JSON.parse(JSON.stringify(derived));
    mapped.tab.dataBindings[0].projection.cells[1].reverse();
    await expect(doc.validateSourceTableOwners(descriptor,[original,mapped])).rejects.toThrow(/Computed native data/);
    const removed = JSON.parse(JSON.stringify(derived));
    delete removed.tab.dataBindings[0].computed;
    await expect(doc.validateSourceTableOwners(descriptor,[original,removed])).rejects.toThrow(/Computed native data/);
    await expect(doc.validateSourceTableOwners(descriptor,[derived])).rejects.toThrow(/no editable source-table owner/);
  });

  test('native grouped reduction requires canonical observations, physical owner and verified result',async()=>{
    require('../../js/shared/linkedDatasets.js');
    require('../../js/shared/numericMoments.js');
    require('../../js/shared/boxStatsModel.js');
    require('../../js/shared/hot.js');
    const doc=window.Shared.prismDocument,linked=window.Shared.linkedDatasets;
    const data=[['','A','A','B','B'],['Early',1,9,21,29],['Late',3,7,23,27]];
    const rowIds=[10,20,30],columnIds=[1,2,3,4,5];
    const projection={version:1,width:5,sourceRowIds:rowIds,sourceColumnIds:columnIds,
      cells:[[1,null,3,null],[5,10,5,10],[6,11,8,13],[7,12,9,14]],
      local:[['','Early','','Early'],['Early','Late','Early','Late'],['','','',''],['','','','']],hasRepeatedCells:true};
    const payload={type:'box',data:linked.projectData(data,projection),config:{tableFormat:'grouped',
      grouped:{replicatesPerGroup:2,groups:['A','B'],conditions:['Early','Late']}}};
    const record={id:'canonical',revision:7,cells:data,rowIds,columnIds};
    const prepared=linked.prepareGroupedReduction(record,payload,'source-owner',projection);
    const binding={sourceId:'native',sourceFormat:'prism',tableType:'grouped',dataFormat:'y_replicates',
      dataSheetId:'sheet',tableId:'table',datasetIds:['a','b'],rowTitlesDatasetId:'rows',
      sourceProjection:projection,sourceHeader:data[0],sourceRowIds:rowIds};
    const descriptor={sourceFormat:'prism',baselineHash:await doc.sha256(sourceBytes)};
    doc.registerSourceTableProof(descriptor,await doc.createSourceTableProof(descriptor,binding,data));
    const canonical={datasetId:'canonical',linkedSourceData:data,linkedSourceRevision:7,
      linkedSourceRows:{ids:rowIds},linkedSourceColumns:{ids:columnIds}};
    const source={binding:{...binding,graphId:'source'},tab:{...canonical,type:'box',payload,
      dataBindings:[{datasetId:'canonical',projection,groupedReductionOwnerKey:'source-owner'}]}};
    const result={binding:{...binding,graphId:'heatmap',sourceComputation:prepared.computation},tab:{...canonical,
      type:'heatmap',payload:{type:'heatmap',data:prepared.data,config:{}},
      dataBindings:[{datasetId:'canonical',computed:prepared.computation}]}};
    expect((await doc.validateSourceTableOwners(descriptor,[source,result])).get('table')).toMatchObject({
      changed:false,editableEntries:[source],verifiedDerivedEntries:[result]});
    const clone=value=>JSON.parse(JSON.stringify(value));
    const forged=clone(result);
    forged.tab.payload.data[1][1]+=100;
    await expect(doc.validateSourceTableOwners(descriptor,[source,forged])).rejects.toThrow();
    await expect(doc.validateSourceTableOwners(descriptor,[result])).rejects.toThrow(/canonical source owner/);
    const foreign=clone(source);foreign.binding.sourceId='foreign';
    await expect(doc.validateSourceTableOwners(descriptor,[foreign,result])).rejects.toThrow(/canonical source owner/);
    const wrongVersion=clone(result);wrongVersion.tab.dataBindings[0].computed.version=4;
    await expect(doc.validateSourceTableOwners(descriptor,[source,wrongVersion])).rejects.toThrow(/canonical source owner/);
    const stale=clone(result);stale.tab.linkedSourceRevision=6;
    await expect(doc.validateSourceTableOwners(descriptor,[source,stale])).rejects.toThrow(/canonical source owner/);
    const wrongRevision=clone(result);wrongRevision.tab.dataBindings[0].computed.sourceRevision=6;
    await expect(doc.validateSourceTableOwners(descriptor,[source,wrongRevision])).rejects.toThrow(/committed source owner/);
    const excluded=clone(source);excluded.tab.payload.exclusions={cells:[[2,0]],rows:[],cols:[]};
    await expect(doc.validateSourceTableOwners(descriptor,[excluded,result])).rejects.toThrow(/committed source owner/);
    const changedRecipe=clone(result);
    changedRecipe.tab.dataBindings[0].computed.method='mean';
    expect(doc.matchesGroupedReductionRecipe(result.binding,changedRecipe.tab)).toBe(false);
    expect(doc.matchesGroupedReductionRecipe(result.binding,result.tab)).toBe(true);
    const raw=data=>({id:'raw',kind:'raw',title:'Grouped medians',readOnly:true,data,revision:0});
    result.tab.payload.dataViews={views:[raw(result.tab.payload.data)],activeViewId:'raw'};
    result.binding.savebackProof=await doc.createSavebackProof(result.tab.payload,{}, {type:'heatmap'});
    const transition=clone(result);
    const next=linked.prepareGroupedReduction(record,payload,'source-owner',projection,{method:'mean',rowLabelMode:'ordinal'});
    transition.tab.dataBindings[0].computed=next.computation;
    transition.tab.payload.data=next.data;
    transition.tab.payload.dataViews.views[0]={...raw(next.data),title:next.computation.title,revision:1};
    const native={method:'median',rowLabelMode:'source',columnLabelMode:'source'};
    const verify=(entry,origin=native)=>doc.verifyGroupedReductionRecipeTransition(entry.binding,entry.tab,origin);
    await doc.validateSourceTableOwners(descriptor,[source,transition]);
    expect(await verify(transition)).toEqual({edits:[
      {path:'/dataBindings/0/computed/method',baseline:'median',value:'mean'},
      {path:'/dataBindings/0/computed/rowLabelMode',baseline:'source',value:'ordinal'}]});
    expect(await verify(transition,{...native,method:'sd'})).toBeNull();
    for(const mutate of [
      t=>t.tab.dataBindings[0].computed.groups.reverse(),
      t=>t.tab.dataBindings[0].computed.mask.cells.push([20,2]),
      t=>t.tab.payload.dataViews.views[0].readOnly=false,
      t=>t.tab.payload.dataViews.views[0].title='Custom title',
      t=>t.tab.payload.dataViews.views[0].exclusions={rows:[1]},
      t=>t.tab.payload.dataViews.views.push({id:'foreign',kind:'derived',sourceViewId:'raw',data:[[1]]}),
      t=>t.binding.savebackProof.fingerprints['/payload/data']='forged'
    ]){
      const invalid=clone(transition);mutate(invalid);
      expect(await verify(invalid)).toBeNull();
    }
  });

  test('Heatmap render-cache palette duplicates are derived, not separate native settings',async()=>{
    const doc=window.Shared.prismDocument;
    const colors={version:1,palette:'magma-256',scale:{mode:'linear',min:null,max:null,interpolation:'toward-next',outOfRange:'missing'},missingColor:'#ffffff'};
    const payload={type:'heatmap',data:[['','A'],['1',2]],config:{colors},renderModelCache:{viewOptions:{colors,palette:colors}}};
    const metadata={type:'heatmap',title:'Grouped Heatmap'};
    const proof=await doc.createSavebackProof(payload,{},metadata);
    const edited=JSON.parse(JSON.stringify(payload));
    edited.config.colors.palette='viridis-256';
    edited.renderModelCache.viewOptions.colors.palette='viridis-256';
    edited.renderModelCache.viewOptions.palette.palette='viridis-256';
    expect(await doc.compareSavebackProof(proof,edited,{},metadata)).toMatchObject({valid:true,changedPaths:['/payload/config/colors/palette']});
    edited.config.colors.scale.min=0;
    edited.renderModelCache.viewOptions.valueScale={min:0,max:null};
    edited.stats={scaleCustomized:true,scaleMin:0,scaleMax:2,min:2,max:2,mean:2,finiteCount:1};
    expect(await doc.compareSavebackProof(proof,edited,{},metadata)).toMatchObject({valid:true,
      changedPaths:['/payload/config/colors/palette','/payload/config/colors/scale/min']});
    edited.config.colors.scale.outOfRange='clip';
    expect(await doc.compareSavebackProof(proof,edited,{},metadata)).toMatchObject({valid:false,
      unrelatedPaths:expect.arrayContaining(['/payload/config/colors/scale/outOfRange'])});
  });

  privateWitnessTest(test,'GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE','file',PRIVATE_WITNESS_REASON)('native grouped Heatmap range endpoints compose against one owned baseline',async()=>{
    const dir=path.dirname(process.env.GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE);
    const member='graphs/14AAB5A3-47B4-4AF9-AE05-C5544A2A176A/data.bin';
    const read=async profile=>(await JSZip.loadAsync(fs.readFileSync(path.join(dir,`discriminating-${profile}.prism`)))).file(member).async('uint8array');
    const codec=window.Shared.prismCodec;
    const options={sourceFormat:'prism',component:'heatmap',tableFormat:'grouped',dataFormat:'y_replicates',groupedReductionDomain:{min:-5,max:100.5}};
    const fields=['min','max'].map(key=>`/payload/config/colors/scale/${key}`);
    const before=await read('auto-range');
    expect(fields.map(field=>codec.readGraphStyleBaseline(before,field,options))).toEqual(fields.map(()=>({found:true,value:null})));
    const edits=fields.map((field,i)=>({path:field,baseline:null,value:[12.125,24.875][i]}));
    const after=codec.patchGraphStyleFields(before,edits,options).after;
    expect(codec.patchGraphStyleFields(before,edits.toReversed(),options).after).toEqual(after);
    expect(fields.map(field=>codec.readGraphStyleBaseline(after,field,options).value)).toEqual([12.125,24.875]);
    const reciprocal=edits.map(edit=>({...edit,baseline:edit.value,value:null}));
    expect(codec.patchGraphStyleFields(after,reciprocal,options).after).toEqual(before);
    expect(()=>codec.patchGraphStyleFields(before,[{...edits[0],baseline:0}],options)).toThrow(/baseline/);
    expect(()=>codec.patchGraphStyleFields(before,[{...edits[0],value:101}],options)).toThrow(/increasing/);
    expect(()=>codec.patchGraphStyleFields(before,edits,{...options,groupedReductionDomain:null})).toThrow(/domain/);
    expect(()=>codec.patchGraphStyleFields(before,[...edits,edits[0]],options)).toThrow(/baseline/);
    const actual=await read('custom-both');
    expect(fields.map(field=>codec.readGraphStyleBaseline(actual,field,options).value)).toEqual([12.125,24.875]);
    const reset=codec.patchGraphStyleFields(actual,reciprocal,options).after;
    expect(fields.map(field=>codec.readGraphStyleBaseline(reset,field,options).value)).toEqual([null,null]);
  });

  privateWitnessTest(test,'GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE','file',PRIVATE_WITNESS_REASON)('native grouped Heatmap range writes its verified three-label interval owner',async()=>{
    const dir=path.dirname(process.env.GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE);
    const zip=await JSZip.loadAsync(fs.readFileSync(path.join(dir,'discriminating-auto-range.prism')));
    const before=await zip.file('graphs/14AAB5A3-47B4-4AF9-AE05-C5544A2A176A/data.bin').async('uint8array');
    const codec=window.Shared.prismCodec,reader=window.Shared.prismBinary;
    const options={sourceFormat:'prism',component:'heatmap',tableFormat:'grouped',dataFormat:'y_replicates',
      groupedReductionDomain:{min:0,max:100},heatmapTickCount:3};
    const field='/payload/config/matrixAppearance/colorBarTickCount';
    const baseline=codec.readGraphStyleBaseline(before,field,options);
    expect(baseline).toEqual({found:true,value:3});
    expect(codec.patchGraphStyleFields(before,[{path:field,baseline:3,value:3}],options).after).toEqual(before);
    const rangeFields=['min','max'].map(key=>`/payload/config/colors/scale/${key}`);
    const rangeEdits=rangeFields.map((path,index)=>({path,baseline:null,value:[0,100][index]}));
    const after=codec.patchGraphStyleFields(before,rangeEdits,options).after;
    const reduction=reader.extractGraphFamilyEvidence(reader.parseOuter(after)).evidence.heatmapReduction;
    expect(reduction).toMatchObject({legendTickCount:3,majorTickMode:35,majorTickInterval:50});
    expect(codec.patchGraphStyleFields(before,rangeEdits.toReversed(),options).after).toEqual(after);
    const unsupportedCount={...options,heatmapTickCount:4};
    expect(()=>codec.patchGraphStyleFields(before,rangeEdits,unsupportedCount)).toThrow(/three-label interval profile/);
    const different=baseline.value===10?9:baseline.value+1;
    expect(()=>codec.patchGraphStyleFields(before,[{path:field,baseline:baseline.value,value:different}],options))
      .toThrow(/existing color-bar tick count/);
  });

  privateWitnessTest(test,'GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE','file',PRIVATE_WITNESS_REASON)('native grouped Heatmap condition geometry retains its physical extent and mirrors',async()=>{
    const dir=path.dirname(process.env.GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE);
    const zip=await JSZip.loadAsync(fs.readFileSync(path.join(dir,'authored-both-titles-saved.prism')));
    const reader=window.Shared.prismBinary,codec=window.Shared.prismCodec;
    const options={sourceFormat:'prism',component:'heatmap',tableFormat:'grouped',dataFormat:'y_replicates'};
    const field='/dataBindings/0/computed/conditionCount';
    const extentField='/payload/config/matrixExtentPt';
    for(const id of ['49C4D8FE-2914-46E3-B95D-0D36F1DC3DA5','14AAB5A3-47B4-4AF9-AE05-C5544A2A176A']){
      const before=await zip.file(`graphs/${id}/data.bin`).async('uint8array');
      expect(reader.locateGroupedHeatmapShape(reader.parseOuter(before))).toMatchObject({rows:4,columns:4,extent:1800,size:450});
      expect(codec.readGraphStyleBaseline(before,extentField,options)).toEqual({found:true,value:216});
      const extentEdit={path:extentField,baseline:216,value:240};
      const resized=codec.patchGraphStyleFields(before,[extentEdit],options).after;
      expect(reader.locateGroupedHeatmapShape(reader.parseOuter(resized))).toMatchObject({rows:4,columns:4,extent:2000,size:500,extentPt:240});
      expect(codec.patchGraphStyleFields(resized,[{...extentEdit,baseline:240,value:216}],options).after).toEqual(before);
      // Seven rows cannot divide the original 1800-unit frame, but the
      // complete 1750-unit target is exactly representable.
      const composed=[{path:field,baseline:4,value:7},{path:extentField,baseline:216,value:210}];
      const changed=codec.patchGraphStyleFields(before,composed,options).after;
      expect(codec.patchGraphStyleFields(before,composed.toReversed(),options).after).toEqual(changed);
      expect(reader.locateGroupedHeatmapShape(reader.parseOuter(changed))).toMatchObject({rows:7,columns:4,extent:1750,size:250,extentPt:210,frame:{units:[1000,1750]}});
      expect(codec.patchGraphStyleFields(changed,composed.map(edit=>({...edit,baseline:edit.value,value:edit.baseline})),options).after).toEqual(before);
      for(const value of [null,undefined,0,216.01,217.2,Infinity,'240']){
        expect(()=>codec.patchGraphStyleFields(before,[{...extentEdit,value}],options)).toThrow(/geometry/);
      }
      expect(()=>codec.patchGraphStyleFields(before,[extentEdit,extentEdit],options)).toThrow(/baseline/);
      for(const [rows,size] of [[3,450],[5,360]]){
        const edit={path:field,baseline:4,value:rows};
        const after=codec.patchGraphStyleFields(before,[edit],options).after;
        expect(reader.locateGroupedHeatmapShape(reader.parseOuter(after))).toMatchObject({rows,columns:4,extent:1800,size,frame:{units:[4*size,rows*size]}});
        expect(codec.patchGraphStyleFields(after,[{...edit,baseline:rows}],options).after).toEqual(after);
        expect(codec.patchGraphStyleFields(after,[{...edit,baseline:rows,value:4}],options).after).toEqual(before);
      }
      for(const value of [1,7,0,3.5]) expect(()=>codec.patchGraphStyleFields(before,[{path:field,baseline:4,value}],options)).toThrow(/geometry/);
      const damaged=before.slice();
      const shape=reader.locateGroupedHeatmapShape(reader.parseOuter(damaged));
      damaged[shape.cellFields[0].offset]^=1;
      expect(()=>codec.patchGraphStyleFields(damaged,[{path:field,baseline:4,value:3}],options)).toThrow(/geometry/);
    }
  });

  test('shared analysis recipe inverse preserves untouched leaves and rejects unsupported values',()=>{
    const codec=require('../../js/shared/prismAnalyses.js');
    const ids=['A','B'];
    const analysis={analysisClass:'ROC_CURVE',raw:{analysisClass:'ROC_CURVE',isAllDataAnalyzed:true},
      inputDatasetUids:ids,inputSheets:['S'],parameters:{'@class':'AnalysisParameters',
        $id:'analyses/roc_curve/parameters.schema.json',content:{
          data:{controlID:{col:{uid:'A'}},patientID:{col:{uid:'B'}}},
          options:{confidenceLevel:95,confidenceMethod:'CLOPPER_PEARSON',reportResultsAs:'PERCENTAGE'},
          output:{significantDigitCount:4}
        }}};
    const baseline=JSON.stringify(analysis);
    expect(codec.readAnalysisParameterFields(analysis)).toEqual({values:{confidenceLevel:0.95,rateCiMethod:'clopper-pearson'}});
    const edits=[{field:'confidenceLevel',baseline:0.95,value:0.99},{field:'rateCiMethod',baseline:'clopper-pearson',value:'wilson'}];
    const plan=codec.planAnalysisParameterFields(analysis,edits);
    expect(plan).toMatchObject({changed:true,cachePolicy:'remove-owned-json-result',parameterCachePolicy:null,expected:{confidenceLevel:0.99,rateCiMethod:'wilson'}});
    expect(plan.parameters.content).toEqual({...analysis.parameters.content,
      options:{confidenceLevel:99,confidenceMethod:'WILSON',reportResultsAs:'PERCENTAGE'}});
    expect(JSON.stringify(analysis)).toBe(baseline);
    expect(codec.planAnalysisParameterFields({...analysis,parameters:plan.parameters},
      edits.map(edit=>({...edit,baseline:edit.value}))).changed).toBe(false);
    for(const edit of [{field:'confidenceLevel',baseline:0.9,value:0.99},
      {field:'confidenceLevel',baseline:0.95,value:1},{field:'rateCiMethod',baseline:'clopper-pearson',value:'wald'},
      {field:'rateCiMethod',baseline:'clopper-pearson',value:'wilson-brown'},
      {field:'output',baseline:4,value:5},{field:'__proto__',baseline:null,value:1}]){
      expect(()=>codec.planAnalysisParameterFields(analysis,[edit])).toThrow();
    }
    expect(()=>codec.planAnalysisParameterFields(analysis,[edits[0],edits[0]])).toThrow();
    const hybrid = JSON.parse(baseline);
    hybrid.parameters.content.options.confidenceMethod = 'WILSON_BROWN';
    expect(codec.readAnalysisParameterFields(hybrid)).toBeNull();
    const correlation={analysisClass:'CORRELATION',raw:{isAllDataAnalyzed:true},inputDatasetUids:ids,inputSheets:['S'],
      parameters:{'@class':'AnalysisParameters',$id:'analyses/correlation/parameters.schema.json',content:{
        experimentalDesign:'NONPARAMETRIC',pairwiseDesign:{type:'ALL_VS_ALL'},graph:{heatMap:true},
        options:{excludeIncompleteRows:false,pValueTailType:'P_VALUE_TWO_TAILED',confidenceLevel:95}}}};
    const next=codec.planAnalysisParameterFields(correlation,[{field:'method',baseline:'spearman',value:'pearson'},
      {field:'confidenceLevel',baseline:0.95,value:0.99}]);
    expect(next.parameterCachePolicy).toBe('remove-owned-binary-parameters');
    for(const [method,experimentalDesign] of [['spearman','NONPARAMETRIC'],['pearson','PARAMETRIC']]){
      const source={...correlation,parameters:{...correlation.parameters,content:{
        ...correlation.parameters.content,experimentalDesign}}};
      const plan=codec.planAnalysisParameterFields(source,[{field:'confidenceLevel',baseline:0.95,value:0.99}]);
      expect(plan).toMatchObject({changed:true,allowAbsentResultCache:true,parameterCachePolicy:'remove-owned-binary-parameters',
        expected:{method,confidenceLevel:0.99}});
      expect(plan.parameters.content.experimentalDesign).toBe(experimentalDesign);
      expect(codec.planAnalysisParameterFields({...source,parameters:plan.parameters},
        [{field:'confidenceLevel',baseline:0.99,value:0.99}]).changed).toBe(false);
    }
    expect(next.parameters.content).toEqual({...correlation.parameters.content,experimentalDesign:'PARAMETRIC',
      options:{...correlation.parameters.content.options,confidenceLevel:99}});
  });

  test('Survival proof distinguishes computed reports from ordinary source and analysis inputs',async()=>{
    const doc=window.Shared.prismDocument,cap=window.Shared.prismCapabilities;
    const metadata={type:'survival',title:'KM'},layout={};
    const baseline={type:'survival',data:[['Time','A','B'],[1,1,''],[2,'',0]],
      config:{pairwiseCorrection:'holm-sidak',fitCoxModel:false,showHazardRatios:false,
        statsPanels:{summary:{resultsModel:{children:[1]}}}},
      stats:{analysisSignature:'a',groups:[{events:1}],logRank:{p:0.1},
        logRankWilcoxon:{p:0.1},logRankTrend:{available:false},pairwiseComparisons:{rows:[1]},
        medianRatios:{rows:[1]},hazardRatios:{available:false},coxModel:{available:false},
        flags:{statisticsCalculated:true,coxEnabled:false},inference:{alpha:0.05},
        statsPanels:{cox:{reportModel:{resultsText:'old'}}}}};
    const copy=()=>JSON.parse(JSON.stringify(baseline));
    const proof=await doc.createSavebackProof(baseline,layout,metadata);
    const changed=copy();
    changed.config.statsPanels.summary.resultsModel.children=[2];
    Object.assign(changed.stats,{analysisSignature:'b',groups:[{events:0}],logRank:{p:0.9},
      logRankWilcoxon:{p:0.8},pairwiseComparisons:{rows:[2]},medianRatios:{rows:[]},
      statsPanels:{cox:{reportModel:{resultsText:'new'}}}});
    expect(await doc.compareSavebackProof(proof,changed,layout,metadata))
      .toMatchObject({valid:true,changedPaths:[]});
    const newProof=await doc.createSavebackProof(changed,layout,metadata);
    expect(newProof.nativeInvariantHash).toBe(proof.nativeInvariantHash);
    expect(cap.classifySavePath('/payload/stats/logRank/p','survival').kind).toBe('derived-transient');
    expect(cap.classifySavePath('/payload/stats/logRank/p','box').kind).toBe('native-meaningful-unwritable');
    changed.data[1][1]=0;
    expect(await doc.compareSavebackProof(proof,changed,layout,metadata))
      .toMatchObject({valid:true,dataPaths:['/payload/data']});
    for(const [path,mutate] of [
      ['/payload/config/pairwiseCorrection',p=>p.config.pairwiseCorrection='none'],
      ['/payload/config/fitCoxModel',p=>p.config.fitCoxModel=true],
      ['/payload/config/showHazardRatios',p=>p.config.showHazardRatios=true],
      ['/payload/stats/inference/alpha',p=>p.stats.inference.alpha=0.01],
      ['/payload/stats/flags/coxEnabled',p=>p.stats.flags.coxEnabled=true]
    ]){
      const p=copy();mutate(p);
      expect(await doc.compareSavebackProof(proof,p,layout,metadata))
        .toMatchObject({valid:false,unrelatedPaths:expect.arrayContaining([path])});
    }
  });

  test('correlation confidence proof admits only its own field and computed consequences',async()=>{
    const doc=window.Shared.prismDocument,capabilities=window.Shared.prismCapabilities;
    const field='/payload/config/correlationConfidenceLevel',method='/payload/config/method';
    const owner=capabilities.getAnalysisOwnerContract('heatmap');
    const baseline={type:'heatmap',data:[['A','B'],[1,2],[3,4]],config:{
      method:'spearman',correlationConfidenceLevel:95,computeInference:true,showSignificance:false,
      statsPanelModel:{reportModel:{methodsText:'95%'}}
    },stats:{correlationConfidenceLevel:95,inferenceLevel:0.05,statsPanelModel:{resultsModel:{children:[95]}}},
    renderModelCache:{settingsSignature:'95',viewOptions:{correlationConfidenceLevel:95,inferenceLevel:0.05}}};
    const metadata={type:'heatmap',title:'Correlation'},layout={};
    const proof=await doc.createSavebackProof(baseline,layout,metadata);
    expect(proof.analysisFields).toEqual({[field]:95,[method]:'spearman'});
    expect(doc.matchesAnalysisBaseline(proof,field,95,'heatmap')).toBe(true);
    expect(doc.matchesAnalysisBaseline(proof,method,'spearman','heatmap')).toBe(true);
    expect(capabilities.analysisValueForOwner(owner,'confidenceLevel',0.99)).toBe(99);
    expect(capabilities.analysisValueForCodec(owner,'confidenceLevel',99)).toBe(0.99);
    expect(capabilities.analysisValueForCodec(owner,'confidenceLevel','99')).toBeNull();
    expect(capabilities.classifySavePath(field,'heatmap').kind).toBe('native-candidate');
    expect(capabilities.classifySavePath(method,'heatmap').kind).toBe('native-meaningful-unwritable');
    for(const component of [undefined,'scatter','line','roc','heatmap']){
      for(const field of ['resizerUnlockedStyleScaleBase','resizerLockedStyleScaleBase']){
        expect(capabilities.classifySavePath('/layout/svgBox/dataset/'+field,component).kind)
          .toBe('derived-transient');
      }
    }
    for(const component of [undefined,'scatter','line','roc']){
      expect(capabilities.classifySavePath(field,component).kind).toBe('native-meaningful-unwritable');
      expect(doc.matchesAnalysisBaseline(proof,field,95,component)).toBe(false);
    }
    const edited=JSON.parse(JSON.stringify(baseline));
    edited.config.correlationConfidenceLevel=99;
    edited.config.statsPanelModel.reportModel.methodsText='99%';
    edited.stats.correlationConfidenceLevel=99;
    edited.stats.inferenceLevel=0.01;
    edited.stats.statsPanelModel.resultsModel.children=[99];
    edited.renderModelCache.settingsSignature='99';
    edited.renderModelCache.viewOptions={correlationConfidenceLevel:99,inferenceLevel:0.01};
    expect(await doc.compareSavebackProof(proof,edited,layout,metadata))
      .toMatchObject({valid:true,changedPaths:[field],analysisPaths:[field]});
    for(const [path,change] of [
      [method,p=>{p.config.method='pearson';}],
      ['/payload/data',p=>{p.data[1][0]=42;}],
      ['/payload/config/showSignificance',p=>{p.config.showSignificance=true;}],
      ['/payload/renderModelCache/viewOptions/method',p=>{p.renderModelCache.viewOptions.method='pearson';}]
    ]){
      const changed=JSON.parse(JSON.stringify(edited));change(changed);
      const compared=await doc.compareSavebackProof(proof,changed,layout,metadata);
      expect(compared).toMatchObject({valid:false,analysisPaths:[field],unrelatedPaths:expect.arrayContaining([path])});
    }
  });

  privateWitnessTest(test, 'GRAPHITIX_PRISM_CORRELATION_REPEAT_REFERENCE_DIR', 'directory', DIRECTORY_WITNESS_REASON)(
    'native correlation repeat source planner admits only qualified cache-state profiles and exact owners',async()=>{
      const codec=require('../../js/shared/prismAnalyses.js');
      const model=window.Shared.prismSourceModel;
      const folder=process.env.GRAPHITIX_PRISM_CORRELATION_REPEAT_REFERENCE_DIR;
      const witness=JSON.parse(fs.readFileSync(path.join(folder,'qualification-inputs.json'),'utf8'));
      for(const method of ['pearson','spearman']){
        for(const origin of [95,99]){
          const name=method+'-'+origin+'-repeat-source';
          const fixture=witness[name].source;
          const zip=await JSZip.loadAsync(fs.readFileSync(fixture),{checkCRC32:true});
          const document=await readJson(zip,'document.json');
          const index=await model.buildModernIndex({document,
            additionalDataSheetIds:Object.keys(zip.files).flatMap(name=>{
              const match=/^data\/sheets\/([^/]+)\/sheet\.json$/.exec(name);
              return match?[match[1]]:[];
            }),readJson:name=>readJson(zip,name)});
          const graphId=document.sheets.graphs[0],aid=document.sheets.analyses[0];
          const analysis=index.analysesByUid.get(aid);
          const lineage=model.resolveGraphLineage(index,graphId);
          const table=index.tablesByUid.get(lineage.sourceTableOwners[0]);
          const binding={component:'heatmap',graphId,tableId:table.uid,
            tableType:table.format,dataFormat:table.raw.dataFormat,dataSheetId:table.sheetUid,
            datasetIds:table.raw.dataSets,viewDatasetIds:table.raw.dataSets};
          const config={method,correlationConfidenceLevel:origin,prismDerivedResult:{
            mode:'analysis-result-linked-source',sourceFormat:'prism',
            computation:'graphitix-from-original-observations',method,
            analysisId:aid,sourceSheetId:table.sheetUid,graphId}};
          const plan=(target,options={})=>codec.planSourceDataCache(analysis,table,
            {index,graphId,document,binding,payload:{config:{...config,correlationConfidenceLevel:target}},...options});
          for(const target of [90,95,99]){
            const actual=plan(target);
            const states=origin===99?(target===95?null:['absent']):
              target===90?['complete']:['complete','result-only-absent'];
            if(!states){expect(actual).toBeNull();continue;}
            expect(actual).toMatchObject({correlationCacheStates:states,
              allowAbsentResultCache:states.some(state=>state!=='complete'),
              retainParameterCache:origin===95,
              correlationSourceRecipe:{method,confidenceLevel:origin},
              correlationTargetConfidence:target});
            expect(actual.retainedResultTableIds).toHaveLength(method==='spearman'?5:4);
          }
          expect(plan(92)).toBeNull();
          expect(plan(origin,{binding:{...binding,viewDatasetIds:binding.viewDatasetIds.toReversed()}})).toBeNull();
          expect(plan(origin,{payload:{config:{...config,method:method==='pearson'?'spearman':'pearson'}}})).toBeNull();
          expect(plan(origin,{payload:{config:{...config,prismDerivedResult:{...config.prismDerivedResult,analysisId:'other'}}}})).toBeNull();
          expect(plan(origin,{document:{...document,formatVersion:'1-5-1'}})).toBeNull();
        }
      }
    },60000);

  test('correlation recipe inverse uses the same strict ordinary import semantics',()=>{
    const codec=require('../../js/shared/prismAnalyses.js');
    const parameters={'@class':'AnalysisParameters',$id:'analyses/correlation/parameters.schema.json',
      content:{experimentalDesign:'NONPARAMETRIC',pairwiseDesign:{type:'ALL_VS_ALL'},
        graph:{heatMap:true},options:{excludeIncompleteRows:false,pValueTailType:'P_VALUE_TWO_TAILED',confidenceLevel:95},
        output:{significantDigitCount:4}}};
    const analysis={analysisClass:'CORRELATION',raw:{isAllDataAnalyzed:true},inputSheets:['source'],
      inputDatasetUids:['A','B'],parameters};
    expect(codec.decodeCorrelationRecipe(parameters)).toEqual({method:'spearman',confidenceLevel:95,excludeIncompleteRows:false});
    expect(codec.readAnalysisParameterFields(analysis)).toEqual({values:{method:'spearman',confidenceLevel:0.95}});
    for(const level of [90,99]){
      const plan=codec.planAnalysisParameterFields(analysis,[{field:'confidenceLevel',baseline:0.95,value:level/100}]);
      expect(codec.decodeCorrelationRecipe(plan.parameters)).toEqual({method:'spearman',confidenceLevel:level,excludeIncompleteRows:false});
    }
    const invalid=[
      {graph:{heatMap:true,otherGraph:true}},
      {pairwiseDesign:{type:'ALL_VS_ALL',otherDesign:true}},
      {output:{...parameters.content.output,unsupported:true}},
      {options:{...parameters.content.options,confidenceLevel:92}},
      {options:{...parameters.content.options,pValueTailType:'P_VALUE_ONE_TAILED'}},
      {options:{...parameters.content.options,extraOption:true}}
    ];
    for(const patch of invalid){
      const changed={...parameters,content:{...parameters.content,...patch}};
      expect(codec.decodeCorrelationRecipe(changed)).toBeNull();
      expect(codec.readAnalysisParameterFields({...analysis,parameters:changed})).toBeNull();
    }
    expect(codec.readAnalysisParameterFields({...analysis,inputDatasetUids:['A','A']})).toBeNull();
    expect(()=>codec.planAnalysisParameterFields(analysis,[{field:'confidenceLevel',baseline:0.95,value:0.92}])).toThrow();
    // Complete-row inference already has a read mapping, but its native
    // mutation/cache transaction still requires independent owner evidence.
    const complete={...parameters,content:{...parameters.content,options:{...parameters.content.options,excludeIncompleteRows:true}}};
    expect(codec.decodeCorrelationRecipe(complete)?.excludeIncompleteRows).toBe(true);
    expect(codec.readAnalysisParameterFields({...analysis,parameters:complete})).toBeNull();
  });

  privateWitnessTest(test, 'GRAPHITIX_PRISM_ROC_FIXTURE', 'file', PRIVATE_WITNESS_REASON)(
    'ROC native archive candidate isolates each analysis and rejects stale owner proofs', async()=>{
      const source=new Uint8Array(fs.readFileSync(process.env.GRAPHITIX_PRISM_ROC_FIXTURE));
      const zip=await JSZip.loadAsync(source,{checkCRC32:true});
      const {prismDocument:doc,prismWriter:writer}=window.Shared;
      const baselineHash=await doc.sha256(source);
      const cases=[
        ['7A0231E0-A531-494E-9231-5CA1436D52B6','4FDCDFD7-C8D6-4ABC-8C7C-BCBB6275F9FE'],
        ['95539D4D-395A-4316-8CB0-526FBBBD5A0D','4C2EA502-FB9E-475A-AA44-6F4C14E17AB7']
      ];
      const entries=[];
      for(const [graphId,analysisId] of cases){
        const native=await readJson(zip,`analyses/${analysisId}/sheet.json`);
        const dataSheetId=native.inputSheets[0].uid;
        const graph=await readJson(zip,`graphs/${graphId}/sheet.json`);
        const sheet=await readJson(zip,`data/sheets/${dataSheetId}/sheet.json`);
        const parameters=await readJson(zip,`analyses/${analysisId}/parameters.json`);
        const payload={type:'roc',data:[['label','score'],['alive',1],['dead',2]],
          config:{graphType:'roc',axis:{color:'#000000'}},stats:{intervalSettings:{confidenceLevel:parameters.content.options.confidenceLevel/100,
            rateCiMethod:'clopper-pearson',aucCiMethod:'normal'}}};
        const tab={id:graphId,type:'roc',title:graph.title,uiState:null,payload,layout:{}};
        const proof=await doc.createSavebackProof(payload,tab.layout,{title:tab.title,type:tab.type,uiState:tab.uiState});
        proof.prismGraphBinaryHash=await doc.sha256(await zip.file(`graphs/${graphId}/data.bin`).async('uint8array'));
        const binding={component:'roc',sourceFormat:'prism',graphId,dataSheetId,tableId:sheet.table.uid,
          datasetIds:sheet.table.dataSets,graphDatasetIds:graph.inputDataSets,savebackProof:proof};
        entries.push({tab,binding});
      }
      const fullOptions={sourceBytes:source,descriptor:{baselineHash},bindings:entries};
      const unchanged=await writer.preflight(fullOptions);
      expect(unchanged.status).toBe('no-change');
      expect(unchanged.candidateBytes).toEqual(source);

      // This authentic project also has an unmounted multi-source graph.
      // Its absence from the Graphitix owner list does not remove its native
      // physical dependencies. Verify them before preparing a test-only
      // isolated archive for the already-qualified single-graph inverse.
      const document=await readJson(zip,'document.json');
      const overlayId='461AB105-1EC4-4B0F-BA58-D074B76425A1';
      expect(document.sheets.graphs).toContain(overlayId);
      const model=window.Shared.prismSourceModel;
      const nativeIndex=await model.buildModernIndex({document,
        additionalDataSheetIds:Object.keys(zip.files).flatMap(name=>{
          const match=/^data\/sheets\/([^/]+)\/sheet\.json$/.exec(name);
          return match?[match[1]]:[];
        }),
        readJson:name=>readJson(zip,name)});
      let blockedCount=0;
      for(const [i,[graphId,analysisId]] of cases.entries()){
        const impact=model.dependencyImpact(nativeIndex,{analysisIds:[analysisId]});
        expect(impact.graphIds).toContain(graphId);
        if(impact.graphIds.includes(overlayId)){
          const interval=entries[i].tab.payload.stats.intervalSettings;
          const original={...interval};
          Object.assign(interval,{confidenceLevel:0.99,rateCiMethod:'wilson'});
          const denied=await writer.preflight(fullOptions);
          expect(denied.available).toBe(false);
          expect(denied.changes).toEqual(expect.arrayContaining([expect.objectContaining({
            reason:'analysis-parameters-unrepresentable',
            guidance:expect.stringContaining('complete graph closure')
          })]));
          Object.assign(interval,original);
          blockedCount++;
        }
      }
      expect(blockedCount).toBeGreaterThan(0);
      const isolatedZip=await JSZip.loadAsync(source,{checkCRC32:true});
      const isolatedDocument=await readJson(isolatedZip,'document.json');
      isolatedDocument.sheets.graphs=isolatedDocument.sheets.graphs.filter(id=>id!==overlayId);
      if(isolatedDocument.sheetAttributesMap) delete isolatedDocument.sheetAttributesMap[overlayId];
      isolatedZip.file('document.json',JSON.stringify(isolatedDocument));
      isolatedZip.remove('graphs/'+overlayId);
      const isolatedSource=await isolatedZip.generateAsync({type:'uint8array'});
      const options={sourceBytes:isolatedSource,descriptor:{baselineHash:await doc.sha256(isolatedSource)},bindings:entries};
      for(const [index,[,analysisId]] of cases.entries()){
        const entry=entries[index],interval=entry.tab.payload.stats.intervalSettings;
        const original={...interval};
        Object.assign(interval,{confidenceLevel:0.99,rateCiMethod:'wilson'});
        const candidate=await writer.preflight(options);
        expect(candidate).toMatchObject({available:true,status:'candidate'});
        expect(candidate.plan.invalidatedAnalyses).toEqual([analysisId]);
        const written=await JSZip.loadAsync(candidate.candidateBytes,{checkCRC32:true});
        const prefix=`analyses/${analysisId}/`,param=prefix+'parameters.json',result=prefix+'results.json';
        expect(Object.keys(isolatedZip.files).filter(name=>!written.files[name])).toEqual([result]);
        expect(Object.keys(written.files).filter(name=>!isolatedZip.files[name])).toEqual([]);
        expect((await readJson(written,param)).content.options).toMatchObject({confidenceLevel:99,confidenceMethod:'WILSON'});
        for(const name of Object.keys(written.files)){
          if(name!==param&&!written.files[name].dir){
            expect(await written.file(name).async('uint8array')).toEqual(await isolatedZip.file(name).async('uint8array'));
          }
        }
        entry.tab.payload.config.axis.color='#123456';
        const combined=await writer.preflight(options);
        expect(combined.available).toBe(true);
        expect(combined.plan.invalidatedAnalyses).toEqual([analysisId]);
        const combinedZip=await JSZip.loadAsync(combined.candidateBytes,{checkCRC32:true});
        const graphMember=`graphs/${entry.binding.graphId}/data.bin`;
        expect(Object.keys(isolatedZip.files).filter(name=>!combinedZip.files[name])).toEqual([result]);
        expect((await readJson(combinedZip,param)).content.options).toMatchObject({confidenceLevel:99,confidenceMethod:'WILSON'});
        expect(window.Shared.prismCodec.readGraphStyleBaseline(await combinedZip.file(graphMember).async('uint8array'),
          '/payload/config/axis/color',{sourceFormat:'prism',component:'roc'})).toEqual({found:true,value:'#123456'});
        for(const name of Object.keys(combinedZip.files)){
          if(name!==param&&name!==graphMember&&!combinedZip.files[name].dir){
            expect(await combinedZip.file(name).async('uint8array')).toEqual(await isolatedZip.file(name).async('uint8array'));
          }
        }
        entry.tab.payload.config.axis.color='#000000';
        const proof=entry.binding.savebackProof,field='/payload/stats/intervalSettings/confidenceLevel';
        const baseline=proof.analysisFields[field];
        proof.analysisFields[field]=0.90;
        expect((await writer.preflight(options)).available).toBe(false);
        proof.analysisFields[field]=baseline;
        interval.aucCiMethod='logit';
        expect((await writer.preflight(options)).available).toBe(false);
        Object.assign(interval,original);
      }
      expect(await doc.sha256(source)).toBe(baselineHash);
    },30000);

  test('source-data invalidation requires a qualified complete native recipe and source table', () => {
    const codec = require('../../js/shared/prismAnalyses.js');
    const ids = ['A', 'B'];
    const table = { kind: 'source', format: 'column', sheetUid: 'S',
      raw: { dataFormat: 'y_single', dataSets: ids } };
    const analysis = { analysisClass: 'ROC_CURVE', raw: { analysisClass: 'ROC_CURVE', isCalculated: true, isAllDataAnalyzed: true },
      inputSheets: ['S'], inputDatasetUids: ids, parameters: {
        '@class': 'AnalysisParameters', $id: 'analyses/roc_curve/parameters.schema.json', version: '0.0.0',
        content: { data: { controlID: { col: { uid: 'A' } }, patientID: { col: { uid: 'B' } } },
          options: { confidenceLevel: 95, confidenceMethod: 'CLOPPER_PEARSON', reportResultsAs: 'PERCENTAGE' },
          output: { significantDigitCount: 4 } }
      } };
    expect(codec.planSourceDataCache(analysis, table)).toEqual({resultSchema:'analyses/roc_curve/results.schema.json'});
    const withInterval = (confidenceLevel, confidenceMethod) => ({...analysis, parameters:{...analysis.parameters,
      content:{...analysis.parameters.content, options:{reportResultsAs:'PERCENTAGE', confidenceLevel, confidenceMethod}}}});
    expect(codec.planSourceDataCache(withInterval(99, 'WILSON'), table)).toEqual({resultSchema:'analyses/roc_curve/results.schema.json'});
    expect(codec.planSourceDataCache(withInterval(95, 'WILSON'), table)).toBeNull();
    expect(codec.planSourceDataCache(withInterval(99, 'WALD'), table)).toBeNull();
    expect(codec.planSourceDataCache(analysis, { ...table, kind: 'derived' })).toBeNull();
    expect(codec.planSourceDataCache(analysis, { ...table, raw: { ...table.raw, dataFormat: 'y_mean_sd_n' } })).toBeNull();
    for (const changed of [
      { ...analysis, analysisClass: 'CORRELATION' },
      { ...analysis, inputDatasetUids: ['A'] },
      { ...analysis, raw: { ...analysis.raw, isAllDataAnalyzed: false } },
      { ...analysis, parameters: { ...analysis.parameters, version: 'unknown' } },
      { ...analysis, parameters: { ...analysis.parameters, content: {
        ...analysis.parameters.content, options: { ...analysis.parameters.content.options, confidenceLevel: 99 }
      } } }
    ]) expect(codec.planSourceDataCache(changed, table)).toBeNull();
  });

  test('readable Box whisker selectors do not authorize a native rule edit', async () => {
    const doc = window.Shared.prismDocument;
    const layout = {}, metadata = { type: 'box' };
    const before = { type: 'box', config: { graphType: 'box', whisker: { rule: 'range' } } };
    const after = { ...before, config: { ...before.config, whisker: { rule: 'percentile10-90' } } };
    const proof = await doc.createSavebackProof(before, layout, metadata);
    expect(await doc.compareSavebackProof(proof, after, layout, metadata)).toMatchObject({
      valid: false, unrelatedPaths: ['/payload/config/whisker/rule']
    });
  });

  privateWitnessTest(test, 'GRAPHITIX_PRISM_MULTI_ANOVA_FIXTURE', 'file', PRIVATE_WITNESS_REASON)(
    'one native source edit invalidates all independently qualified analysis caches atomically',async()=>{
      const source=new Uint8Array(fs.readFileSync(process.env.GRAPHITIX_PRISM_MULTI_ANOVA_FIXTURE));
      const {prismDocument:doc,prismWriter:writer}=window.Shared;
      async function prepare(bytes){
        const zip=await JSZip.loadAsync(bytes,{checkCRC32:true});
        const document=await readJson(zip,'document.json');
        const graphId=document.sheets.graphs[0],dataSheetId=document.sheets.data[0];
        const graph=await readJson(zip,`graphs/${graphId}/sheet.json`);
        const sheet=await readJson(zip,`data/sheets/${dataSheetId}/sheet.json`);
        const tableId=sheet.table.uid,datasetIds=sheet.table.dataSets;
        const titles=await Promise.all(datasetIds.map(async id=>(await readJson(zip,`data/sets/${id}.json`)).title.trim()));
        const csv=await zip.file(`data/tables/${tableId}/data.csv`).async('string');
        const data=[titles,...csv.trimEnd().split(/\r?\n/).map(row=>row.split(','))];
        const payload={type:'box',data,config:{}},tab={id:'multi',type:'box',title:graph.title,uiState:null,payload,layout:{}};
        const binding={component:'box',sourceFormat:'prism',graphId,dataSheetId,tableId,datasetIds,viewDatasetIds:datasetIds,
          graphDatasetIds:graph.inputDataSets,tableType:'column',dataFormat:'y_single'};
        binding.savebackProof=await doc.createSavebackProof(payload,tab.layout,{type:'box',title:tab.title,uiState:null});
        binding.savebackProof.prismGraphBinaryHash=await doc.sha256(await zip.file(`graphs/${graphId}/data.bin`).async('uint8array'));
        return {zip,document,data,options:{sourceBytes:bytes,descriptor:{baselineHash:await doc.sha256(bytes)},bindings:[{tab,binding}]}};
      }
      const baseline=await prepare(source),ids=baseline.document.sheets.analyses;
      expect(ids).toHaveLength(2);
      expect((await writer.preflight(baseline.options)).status).toBe('no-change');
      baseline.data[1][0]=String(Number(baseline.data[1][0])+0.125);
      const result=await writer.preflight(baseline.options);
      if(!result.available)throw new Error(JSON.stringify(result));
      expect(result.plan.invalidatedAnalyses).toEqual(ids);
      expect(result.plan.patchOperations.filter(op=>op.kind==='table')).toHaveLength(1);
      expect(result.patches.filter(p=>p.kind==='analysis-result-invalidation').map(p=>p.analysisId)).toEqual(ids);
      const candidate=await JSZip.loadAsync(result.candidateBytes,{checkCRC32:true});
      expect(Object.keys(baseline.zip.files).filter(name=>!candidate.files[name]).sort())
        .toEqual(ids.map(id=>`analyses/${id}/results.json`).sort());
      const parameterMember=`analyses/${ids[1]}/parameters.json`;
      const unsupported=await readJson(baseline.zip,parameterMember);
      unsupported.content.experimentalDesign='UNKNOWN_PROFILE';
      baseline.zip.file(parameterMember,JSON.stringify(unsupported));
      const invalid=await prepare(await baseline.zip.generateAsync({type:'uint8array'}));
      invalid.data[1][0]=String(Number(invalid.data[1][0])+0.125);
      const blocked=await writer.preflight(invalid.options);
      expect(blocked.available).toBe(false);
      expect(blocked.candidateBytes).toBeUndefined();
      expect(blocked.plan.patchOperations.filter(op=>op.kind==='analysis-cache')).toHaveLength(0);
    },60000);

  privateWitnessTest(test, 'GRAPHITIX_PRISM_DEPENDENT_ANOVA_FIXTURE', 'file', PRIVATE_WITNESS_REASON)(
    'native source-data candidate invalidates only its owned ANOVA cache and preserves literal title', async () => {
      const source = new Uint8Array(fs.readFileSync(process.env.GRAPHITIX_PRISM_DEPENDENT_ANOVA_FIXTURE));
      const zip = await JSZip.loadAsync(source, { checkCRC32: true });
      const graphId = '2EF289FA-127B-48A9-ADB7-842331B76C08';
      const dataSheetId = '4314D555-3AA1-4934-981B-E1917446E428';
      const sheet = await readJson(zip, `data/sheets/${dataSheetId}/sheet.json`);
      const graph = await readJson(zip, `graphs/${graphId}/sheet.json`);
      const tableId = sheet.table.uid, datasetIds = sheet.table.dataSets;
      const titles = await Promise.all(datasetIds.map(async id => (await readJson(zip, `data/sets/${id}.json`)).title));
      const csvText = await zip.file(`data/tables/${tableId}/data.csv`).async('string');
      const data = [titles, ...csvText.trimEnd().split(/\r?\n/).map(row => row.split(','))];
      const item = { zip, graphBinary: await zip.file(`graphs/${graphId}/data.bin`).async('uint8array'),
        payload: { type: 'box', data, config: {} }, layout: {},
        metadata: { type: 'box', title: graph.title, uiState: null },
        binding: { component: 'box', graphId, dataSheetId, tableId, datasetIds, viewDatasetIds: datasetIds,
          graphDatasetIds: graph.inputDataSets, tableType: 'column', dataFormat: 'y_single' } };
      const { prismDocument: doc, prismWriter: writer } = window.Shared;
      const nativeTitle = item.payload.data[0][0];
      expect(nativeTitle).not.toBe(nativeTitle.trim());
      item.payload.data[0][0] = nativeTitle.trim();
      item.binding.savebackProof = await doc.createSavebackProof(item.payload, item.layout, item.metadata);
      item.binding.savebackProof.prismGraphBinaryHash = await doc.sha256(item.graphBinary);
      const options = { sourceBytes: source, descriptor: { baselineHash: await doc.sha256(source) },
        bindings: [{ tab: { id: 'anova-source', ...item.metadata, payload: item.payload, layout: item.layout },
          binding: item.binding }] };
      expect((await writer.preflight(options)).status).toBe('no-change');
      item.payload.data[1][0] = String(Number(item.payload.data[1][0]) + 0.125);
      const result = await writer.preflight(options);
      if (!result.available) throw new Error(JSON.stringify(result));
      expect(result.status).toBe('candidate');
      expect(result.plan.invalidatedAnalyses).toHaveLength(1);
      const [id] = result.plan.invalidatedAnalyses;
      const written = await JSZip.loadAsync(result.candidateBytes, { checkCRC32: true });
      const cache = `analyses/${id}/results.json`;
      const csv = `data/tables/${item.binding.tableId}/data.csv`;
      expect(Object.keys(item.zip.files).filter(name => !written.files[name])).toEqual([cache]);
      expect(Object.keys(written.files).filter(name => !item.zip.files[name])).toEqual([]);
      for (const [name, entry] of Object.entries(written.files)) {
        if (entry.dir || name === csv) continue;
        if (name === `data/sets/${datasetIds[0]}.json`) {
          expect(await readJson(written, name)).toEqual(await readJson(item.zip, name));
          expect((await readJson(written, name)).title).toBe(nativeTitle);
        } else {
          expect(await entry.async('uint8array')).toEqual(await item.zip.file(name).async('uint8array'));
        }
      }
      // A graphless source-only owner and a native graph share the same
      // physical table. Both changes must compile into one table mutation
      // and the already qualified ANOVA cache must be removed exactly once.
      require('../../js/shared/linkedDatasets.js');
      const baseline = [titles.map(title=>title.trim()),...csvText.trimEnd().split(/\r?\n/).map(row=>row.split(','))];
      const matrix = baseline.map(row=>row.slice());
      matrix[1][0] = item.payload.data[1][0];
      const projection = {version:1,width:baseline[0].length,
        cells:baseline.map((row,r)=>row.map((_,c)=>r*baseline[0].length+c)),
        local:baseline.map(row=>row.map(()=>''))};
      const bound = {...item.binding,sourceFormat:'prism',sourceProjection:projection,sourceHeader:baseline[0]};
      const descriptor = {...options.descriptor};
      doc.registerSourceTableProof(descriptor,await doc.createSourceTableProof(descriptor,bound,baseline));
      const owner = {...options.bindings[0].tab,datasetId:'canonical-anova-source',
        linkedSourceData:matrix,dataBindings:[{datasetId:'canonical-anova-source',projection}],payload:{...item.payload,data:matrix}};
      const sourceOnly = {...bound,graphId:'',sourceTableOnly:true,savebackProof:null,graphDatasetIds:[]};
      const sourceTab = {...owner,id:'anova-data-only'};
      const linked = await writer.preflight({sourceBytes:source,descriptor,bindings:[
        {tab:owner,binding:bound},{tab:sourceTab,binding:sourceOnly}]});
      if(!linked.available) throw new Error(JSON.stringify(linked));
      expect(linked.plan.patchOperations.filter(operation=>operation.kind==='table')).toEqual([
        expect.objectContaining({tableId,ownerTabIds:['anova-source','anova-data-only'],graphIds:[graphId]})]);
      expect(linked.plan.invalidatedAnalyses).toEqual([id]);
      expect(linked.patches.filter(patch=>patch.kind==='analysis-result-invalidation')).toHaveLength(1);
      expect(linked.candidateBytes).toEqual(result.candidateBytes);
      const only = await writer.preflight({sourceBytes:source,descriptor,bindings:[{tab:sourceTab,binding:sourceOnly}]});
      if(!only.available) throw new Error(JSON.stringify(only));
      expect(only.plan.patchOperations.filter(operation=>operation.kind==='table')).toEqual([
        expect.objectContaining({tableId,ownerTabIds:['anova-data-only'],graphIds:[]})]);
      expect(only.plan.invalidatedAnalyses).toEqual([id]);
      expect(only.candidateBytes).toEqual(result.candidateBytes);
      // A retained-only owner can coexist with a writable graph when
      // its original state and source remain unchanged.
      const opaqueTab={id:'retained-native-table',type:'box',title:'Retained',
        payload:{type:'box',config:{},data:[['A'],['1']]},layout:{}};
      const retainedState=await doc.createSavebackProof(opaqueTab.payload,opaqueTab.layout,
        {title:opaqueTab.title,type:opaqueTab.type,uiState:opaqueTab.uiState});
      const retainedBinding={...sourceOnly,sourceTableOnly:undefined,retentionOnly:true,
        sourceProjection:null,savebackProof:null,retentionProof:{sourceHash:descriptor.baselineHash,state:retainedState}};
      const opaque={tab:opaqueTab,binding:retainedBinding};
      const unchanged=await writer.preflight({...options,bindings:[opaque]});
      expect(unchanged.status).toBe('no-change');
      expect(unchanged.candidateBytes).toEqual(source);
      opaqueTab.payload.data[1][0]='2';
      expect((await writer.preflight({...options,bindings:[opaque]})).available).toBe(false);
      opaqueTab.payload.data[1][0]='1';
      delete opaque.binding.retentionProof;
      expect((await writer.preflight({...options,bindings:[opaque]})).available).toBe(false);
      item.payload.data[0][0] = 'Renamed control';
      expect((await writer.preflight(options)).available).toBe(false);
      item.payload.data[0][0] = nativeTitle.trim();
      item.payload.data[1][0] = '';
      expect((await writer.preflight(options)).available).toBe(false);
    }, 30000);

  privateWitnessTest(test, 'GRAPHITIX_PRISM_ANOVA_REPEAT_FIXTURE', 'file', PRIVATE_WITNESS_REASON)(
    'repeated native ordinary Dunnett source transaction preserves private report storage',async()=>{
      const source=new Uint8Array(fs.readFileSync(process.env.GRAPHITIX_PRISM_ANOVA_REPEAT_FIXTURE));
      const reference=await JSZip.loadAsync(fs.readFileSync(process.env.GRAPHITIX_PRISM_ANOVA_REPEAT_CANDIDATE),{checkCRC32:true});
      const {prismDocument:doc,prismWriter:writer}=window.Shared;
      async function prepare(bytes){
        const zip=await JSZip.loadAsync(bytes,{checkCRC32:true});
        const document=await readJson(zip,'document.json');
        const [analysisId]=document.sheets.analyses,[graphId]=document.sheets.graphs,[dataSheetId]=document.sheets.data;
        const graph=await readJson(zip,'graphs/'+graphId+'/sheet.json');
        const sheet=await readJson(zip,'data/sheets/'+dataSheetId+'/sheet.json');
        const tableId=sheet.table.uid,datasetIds=sheet.table.dataSets;
        const member='data/tables/'+tableId+'/data.csv';
        const titles=await Promise.all(datasetIds.map(async id=>(await readJson(zip,'data/sets/'+id+'.json')).title.trim()));
        const data=[titles,...(await zip.file(member).async('string')).trimEnd().split(/\r?\n/).map(row=>row.split(','))];
        const payload={type:'box',data,config:{}},tab={id:'anova-repeat',type:'box',title:graph.title,uiState:null,payload,layout:{}};
        const binding={component:'box',sourceFormat:'prism',graphId,dataSheetId,tableId,datasetIds,viewDatasetIds:datasetIds,
          graphDatasetIds:graph.inputDataSets,tableType:'column',dataFormat:'y_single'};
        binding.savebackProof=await doc.createSavebackProof(payload,tab.layout,{type:'box',title:tab.title,uiState:null});
        binding.savebackProof.prismGraphBinaryHash=await doc.sha256(await zip.file('graphs/'+graphId+'/data.bin').async('uint8array'));
        expect(zip.file('analyses/'+analysisId+'/results.json')).toBeNull();
        require('../../js/shared/linkedDatasets.js');
        const canonical=data.map(row=>row.slice());
        const projection={version:1,width:canonical[0].length,
          cells:canonical.map((row,r)=>row.map((_,c)=>r*canonical[0].length+c)),
          local:canonical.map(row=>row.map(()=>''))};
        const descriptor={baselineHash:await doc.sha256(bytes)};
        Object.assign(binding,{sourceProjection:projection,sourceHeader:canonical[0]});
        doc.registerSourceTableProof(descriptor,await doc.createSourceTableProof(descriptor,binding,canonical));
        // The native repeat oracle must describe this exact source and one
        // physical value edit. A different observation is not the first row.
        const referenceDocument=await readJson(reference,'document.json');
        expect(referenceDocument.sheets.analyses[0]).toBe(analysisId);
        expect(referenceDocument.sheets.graphs[0]).toBe(graphId);
        expect(referenceDocument.sheets.data[0]).toBe(dataSheetId);
        const referenceSheet=await readJson(reference,'data/sheets/'+dataSheetId+'/sheet.json');
        expect(referenceSheet.table.uid).toBe(tableId);
        expect(referenceSheet.table.dataSets).toEqual(datasetIds);
        const referenceRows=(await reference.file(member).async('string')).trimEnd().split(/\r?\n/).map(row=>row.split(','));
        expect(referenceRows).toHaveLength(data.length-1);
        const edits=[];
        referenceRows.forEach((row,index)=>{
          const previous=data[index+1];
          expect(row).toHaveLength(previous.length);
          row.forEach((value,column)=>{
            if(value!==previous[column]) edits.push({row:index+1,column,previous:previous[column],value});
          });
        });
        expect(edits).toHaveLength(1);
        const edit=edits[0];
        expect(edit.column).toBe(0);
        expect(edit.previous.trim()).not.toBe('');
        expect(edit.value.trim()).not.toBe('');
        expect(Number.isFinite(Number(edit.previous))).toBe(true);
        expect(Number.isFinite(Number(edit.value))).toBe(true);
        expect(Number(edit.value)).not.toBe(Number(edit.previous));
        data[edit.row][edit.column]=edit.value;
        Object.assign(tab,{datasetId:'canonical-anova-repeat',linkedSourceData:data,
          dataBindings:[{datasetId:'canonical-anova-repeat',projection}]});
        return {zip,analysisId,member,options:{sourceBytes:bytes,descriptor,bindings:[{tab,binding}]}};
      }
      const baseline=await prepare(source);
      const result=await writer.preflight(baseline.options);
      if(!result.available)throw new Error(JSON.stringify(result));
      expect(result.plan.invalidatedAnalyses).toEqual([baseline.analysisId]);
      expect(result.plan.patchOperations.filter(op=>op.kind==='table')).toHaveLength(1);
      expect(result.patches.filter(p=>p.kind==='analysis-result-invalidation')).toHaveLength(0);
      const candidate=await JSZip.loadAsync(result.candidateBytes,{checkCRC32:true});
      const members=zip=>Object.keys(zip.files).filter(name=>!zip.files[name].dir).sort();
      expect(members(candidate)).toEqual(members(reference));
      for(const name of members(candidate)){
        expect(await candidate.file(name).async('uint8array')).toEqual(await reference.file(name).async('uint8array'));
      }
      const analysis=await readJson(baseline.zip,'analyses/'+baseline.analysisId+'/sheet.json');
      const view=await readJson(baseline.zip,'analyses/'+baseline.analysisId+'/result_sheets/'+analysis.resultSheets[0].uid+'.json');
      const report=await readJson(baseline.zip,'data/sheets/'+view.dataSheet+'/sheet.json');
      baseline.zip.remove('data/tables/'+report.table.uid+'/data.dt');
      const incomplete=await prepare(await baseline.zip.generateAsync({type:'uint8array'}));
      const blocked=await writer.preflight(incomplete.options);
      expect(blocked.available).toBe(false);
      expect(blocked.candidateBytes).toBeUndefined();
    },30000);

  test('ROC save proof distinguishes analysis settings from computed reports',async()=>{
    const doc=window.Shared.prismDocument,metadata={title:'ROC',type:'roc'};
    const payload={type:'roc',config:{graphType:'roc'},stats:{intervalSettings:{confidenceLevel:0.95,
      rateCiMethod:'clopper-pearson',aucCiMethod:'normal'},analysisSignature:'before',resultsModel:{area:1}}};
    const proof=await doc.createSavebackProof(payload,{},metadata);
    const field='/payload/stats/intervalSettings/confidenceLevel';
    expect(doc.matchesAnalysisBaseline(proof,field,0.95,'roc')).toBe(true);
    expect(doc.matchesAnalysisBaseline(proof,field,0.99,'roc')).toBe(false);
    const capabilities=window.Shared.prismCapabilities;
    expect(capabilities.getAnalysisOwnerContract('roc').fields.confidenceLevel).toBe(field);
    for(const component of [undefined,'scatter','line','heatmap','toString']){
      expect(capabilities.classifySavePath(field,component).kind).toBe('native-meaningful-unwritable');
      expect(doc.matchesAnalysisBaseline(proof,field,0.95,component)).toBe(false);
    }
    expect(capabilities.classifySavePath(field,'roc').kind).toBe('native-candidate');
    payload.stats.intervalSettings.confidenceLevel=0.99;
    payload.stats.analysisSignature='after';payload.stats.resultsModel={area:2};
    const comparison=await doc.compareSavebackProof(proof,payload,{},metadata);
    expect(comparison.valid).toBe(true);
    expect(comparison.analysisPaths).toEqual([field]);
    payload.stats.intervalSettings.aucCiMethod='logit';
    expect((await doc.compareSavebackProof(proof,payload,{},metadata)).valid).toBe(false);
  });

  test('ROC historical implicit DeLong baseline remains equivalent but estimator and hypothesis edits are not native writes',async()=>{
    const doc=window.Shared.prismDocument, metadata={title:'ROC',type:'roc'};
    const variancePath='/payload/stats/intervalSettings/aucVarianceMethod';
    const pMethodPath='/payload/stats/singleRocPMethod';
    const confidencePath='/payload/stats/intervalSettings/confidenceLevel';
    const payload={type:'roc',config:{graphType:'roc'},stats:{
      intervalSettings:{confidenceLevel:0.95,rateCiMethod:'clopper-pearson',aucCiMethod:'normal'},
      singleRocPMethod:'auto'
    }};
    const legacy=await doc.createSavebackProof(payload,{},metadata);
    expect(legacy.fingerprints[variancePath]).toBeUndefined();
    payload.stats.intervalSettings.aucVarianceMethod='delong';
    const restored=await doc.compareSavebackProof(legacy,payload,{},metadata);
    expect(restored.valid).toBe(true);
    expect(restored.changedPaths).toEqual([]);
    const current=await doc.createSavebackProof(payload,{},metadata);
    expect(current.fingerprints[variancePath]).toBeDefined();
    delete payload.stats.intervalSettings.aucVarianceMethod;
    expect((await doc.compareSavebackProof(current,payload,{},metadata)).changedPaths).toEqual([]);
    payload.stats.intervalSettings.aucVarianceMethod='delong';
    payload.stats.intervalSettings.confidenceLevel=0.99;
    const supported=await doc.compareSavebackProof(legacy,payload,{},metadata);
    expect(supported.valid).toBe(true);
    expect(supported.analysisPaths).toEqual([confidencePath]);
    payload.stats.intervalSettings.confidenceLevel=0.95;
    payload.stats.intervalSettings.aucVarianceMethod='hanley-mcneil-empirical';
    expect((await doc.compareSavebackProof(legacy,payload,{},metadata)).unrelatedPaths).toEqual([variancePath]);
    payload.stats.singleRocPMethod='normal-null';
    const native=await doc.createSavebackProof(payload,{},metadata);
    expect((await doc.compareSavebackProof(native,payload,{},metadata)).valid).toBe(true);
    payload.stats.intervalSettings.aucVarianceMethod='delong';
    payload.stats.singleRocPMethod='auto';
    const changed=await doc.compareSavebackProof(native,payload,{},metadata);
    expect(changed.valid).toBe(false);
    expect(new Set(changed.unrelatedPaths)).toEqual(new Set([variancePath,pMethodPath]));
  });

  test('identity contract uses graph authority independently of stale generated plot styling', async () => {
    const {prismBinary:reader,prismCodec:codec,prismCapabilities:capabilities}=window.Shared;
    const source=await makeBinding(fs.readFileSync(path.join(__dirname,'..','fixtures','prism-binary','v10','controlled','scatter-graph.prism')));
    const bytes=source.graphBinary.slice(),outer=reader.parseOuter(bytes);
    const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const plot=outer.records.find(record=>record.type===0x8028);
    const style=outer.records.find(record=>record.type===0x9c&&record.start>plot.start);
    const child=outer.records.find(record=>record.type===0x29&&record.start>plot.start);
    const vector=outer.records.find(record=>record.type===0x16&&record.depth===2);
    const datasetId=d.getUint16(plot.start+4,true);
    const entries=Array.from({length:d.getUint16(vector.start,true)},(_,i)=>vector.start+2+12*i);
    const entry=entries.find(offset=>d.getUint32(offset,true)===datasetId);
    expect(entry).toBeDefined();
    d.setUint32(entry,0xffffffff,true);
    for(const [offset,value] of [[4,65535],[6,1],[8,2],[14,0],[18,0],[58,137],[62,4],[64,1],[66,0]]){
      d.setUint16(plot.start+offset,value,true);
    }
    d.setUint32(style.start,25,true);
    d.setUint8(style.start+34,0);d.setUint8(style.start+109,0);
    d.setUint32(child.start,0,true);
    const graph=outer.records.find(record=>record.type===0x9e&&record.size===142);
    d.setUint32(graph.start+98,1,true);d.setFloat32(graph.start+102,6,true);
    d.setUint32(graph.start+106,0,true);d.setUint32(graph.start+110,0xff000000,true);
    const field='/payload/config/axis/equationLines',options={component:'scatter'};
    const read=data=>codec.readNativeFieldBaseline(data,field,options);
    const patch=(data,value,baseline=read(data).value)=>codec.patchNativeFieldContracts(data,[{path:field,value,baseline}],options);
    const old=read(bytes);
    expect(old).toEqual({found:true,value:[{slope:1,intercept:0,lineColor:'#000000',
      lineWidth:capabilities.strokeWidthToCssPixels(0.5),linePattern:'solid',lineTransparency:0}]});
    const alternate = bytes.slice();
    const alternateView = new DataView(alternate.buffer,alternate.byteOffset,alternate.byteLength);
    alternateView.setUint16(plot.start+66,1,true);
    expect(read(alternate)).toEqual(old);
    alternateView.setUint16(plot.start+66,2,true);
    expect(read(alternate)).toEqual({found:false});
    const requested=[{...old.value[0],lineWidth:capabilities.strokeWidthToCssPixels(2),
      lineColor:'#ff00ff',linePattern:'dotted',lineTransparency:50}];
    const edited=patch(bytes,requested).after;
    const expected=bytes.slice(),v=new DataView(expected.buffer,expected.byteOffset,expected.byteLength);
    v.setFloat32(graph.start+102,18,true);v.setUint32(graph.start+106,2,true);
    v.setUint32(graph.start+110,0x80ff00ff,true);
    expect(edited).toEqual(expected);
    expect(read(edited).value[0]).toMatchObject({...requested[0],lineTransparency:expect.closeTo(49.8,8)});
    expect(patch(edited,requested).after).toEqual(edited);
    const disabled=patch(edited,[]).after;
    expect(read(disabled)).toEqual({found:true,value:[]});
    expect(reader.locateIdentityReferenceFields(reader.parseOuter(disabled)).plotObjectId)
      .toBe(reader.locateIdentityReferenceFields(reader.parseOuter(bytes)).plotObjectId);
    expect(patch(disabled,requested).after).toEqual(edited);
    expect(()=>patch(bytes,requested,[])).toThrow('baseline');
    expect(()=>patch(bytes,[{...requested[0],slope:2}])).toThrow('identity line only');
    expect(()=>patch(bytes,[...requested,...requested])).toThrow('one existing');
    expect(read(source.graphBinary)).toEqual({found:false});
    expect(()=>patch(source.graphBinary,requested)).toThrow('profile');
  });

  test('writes a segmented-axis contract through the ordinary source-preserving owner transaction', async () => {
    const item = await makeBinding(sourceBytes);
    const {prismBinary:reader,prismCodec:codec,prismDocument:doc,prismWriter:writer}=window.Shared;
    const bytes=item.graphBinary.slice(),outer=reader.parseOuter(bytes);
    const records=reader.axisSegmentsByRole(outer);
    const summary=outer.records.filter(record=>record.type===0x17&&record.size===60)[1];
    const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const first=records.get(3),second=records.get(4),third=records.get(5);
    for(const [record,start,end,flag,length,gap,interval,tickStart] of [
      [first,0,40,0x2000,300,0,10,0],[second,50,80,0x1000,900,60,10,50]
    ]){
      for(const [offset,value] of [[2,start],[10,end],[54,interval],[62,tickStart]])d.setFloat64(record.start+offset,value,true);
      for(const [offset,value] of [[26,flag],[30,length],[32,gap]])d.setUint16(record.start+offset,value,true);
    }
    d.setUint16(third.start+26,0,true);
    d.setFloat64(summary.start+16,0,true);d.setFloat64(summary.start+24,80,true);d.setUint16(summary.start+42,1200,true);
    const field='/payload/config/axis/brokenAxis/y/segments';
    const old=codec.readNativeFieldBaseline(bytes,field,{component:'box'}).value;
    expect(old).toHaveLength(2);
    const member=`graphs/${item.binding.graphId}/data.bin`;
    item.zip.file(member,bytes);
    const source=await item.zip.generateAsync({type:'uint8array'});
    item.payload.config.axis.brokenAxis={y:{enabled:true,segments:old}};
    item.binding.savebackProof=await doc.createSavebackProof(item.payload,item.layout,item.metadata);
    item.binding.savebackProof.prismGraphBinaryHash=await doc.sha256(bytes);
    item.payload.config.axis.brokenAxis.y.segments=[{...old[0],lengthWeight:1,gapAfterPx:19.2},{...old[1],lengthWeight:1,tickInterval:5}];
    const result=await writer.preflight({
      sourceBytes:source,descriptor:{baselineHash:await doc.sha256(source)},
      bindings:[{tab:{id:'segmented-owner',...item.metadata,payload:item.payload,layout:item.layout},binding:item.binding}]
    });
    expect(result).toMatchObject({available:true,status:'candidate'});
    const graph=result.patches.find(patch=>patch.kind==='graph');
    expect(graph.name).toBe(member);
    expect(codec.readNativeFieldBaseline(graph.after,field,{component:'box'})).toEqual({found:true,value:[
      {...old[0],lengthWeight:540,gapAfterPx:19.2},{...old[1],lengthWeight:540,tickInterval:5}
    ]});
    const candidate=await JSZip.loadAsync(result.candidateBytes,{checkCRC32:true});
    const original=await JSZip.loadAsync(source,{checkCRC32:true});
    expect(Object.keys(candidate.files).sort()).toEqual(Object.keys(original.files).sort());
    for(const name of Object.keys(original.files)){
      if(original.files[name].dir||name===member)continue;
      expect(await candidate.file(name).async('uint8array')).toEqual(await original.file(name).async('uint8array'));
    }
  });

  test('round-trips ordered axis mark edits and preserves unsupported native marks', async () => {
    const file = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled',
      'subclones-Foxa1-washout-linear.prism');
    const zip = await JSZip.loadAsync(fs.readFileSync(file), { checkCRC32: true });
    const document = await readJson(zip, 'document.json');
    const graphId = String(document.sheets.graphs[0]);
    const binary = new Uint8Array(await zip.file(`graphs/${graphId}/data.bin`).async('uint8array'));
    const codec = window.Shared.prismCodec;
    const reader = window.Shared.prismBinary;
    const pathName = '/payload/config/axis/additionalTicks';
    const original = codec.readAxisAdditionalTicksBaseline(binary, pathName, { component: 'line' });
    expect(original).toEqual({ found: true, value: { x: [], y: [] } });

    const unchanged = codec.patchAxisAdditionalTicks(binary, [{ path: pathName,
      baseline: original.value, value: original.value }], { component: 'line' });
    expect(unchanged.after).toEqual(binary);

    const outer = reader.parseOuter(binary);
    const ySegment = reader.axisSegmentsByRole(outer).get(3);
    const nativeMark = outer.nodes.get(ySegment.offset).children.find(record => record.type === 0x0026);
    expect(nativeMark).toBeDefined();
    expect(new DataView(binary.buffer, binary.byteOffset, binary.byteLength).getUint16(nativeMark.start + 8, true))
      .toBe(4);

    // Turn a fixture's otherwise unsupported generated mark into the decoded
    // mode for this codec regression; the source fixture remains untouched.
    const editable = new Uint8Array(binary);
    new DataView(editable.buffer, editable.byteOffset, editable.byteLength).setUint16(nativeMark.start + 8, 3, true);
    const baseline = codec.readAxisAdditionalTicksBaseline(editable, pathName, { component: 'line' });
    expect(baseline.found).toBe(true);
    expect(baseline.value.y).toHaveLength(1);
    const requested = JSON.parse(JSON.stringify(baseline.value));
    requested.y[0] = { ...requested.y[0], value: 1.25, label: 'Ref €‚ƒ', showTick: true,
      showLine: true, lineColor: '#ff00aa', lineTransparency: 40, linePattern: 'dashed' };

    const metadata = { type: 'line', title: 'Line', uiState: null };
    const proof = await window.Shared.prismDocument.createSavebackProof({
      type: 'line', data: [], config: { axis: { additionalTicks: baseline.value } }
    }, {}, metadata);
    const compared = await window.Shared.prismDocument.compareSavebackProof(proof, {
      type: 'line', data: [], config: { axis: { additionalTicks: requested } }
    }, {}, metadata);
    expect(compared.valid).toBe(true);
    expect(compared.numericPaths).toEqual([pathName]);

    const patched = codec.patchAxisAdditionalTicks(editable, [{ path: pathName,
      baseline: baseline.value, value: requested }], { component: 'line' });
    const readback = codec.readAxisAdditionalTicksBaseline(patched.after, pathName, { component: 'line' });
    expect(readback.value).toEqual(requested);
    expect(patched.ranges.length).toBeGreaterThan(0);
  });

  test('writes existing Prism shaded spans by updating only their paired layout records', async () => {
    const binary = new Uint8Array(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10',
      'axis-shading-between-grid-lines-data.bin')));
    const codec = window.Shared.prismCodec;
    const pathName = '/payload/config/axis/additionalTicks';
    const options = { component: 'scatter' };
    const baseline = codec.readAxisAdditionalTicksBaseline(binary, pathName, options);
    expect(baseline.found).toBe(true);
    expect(baseline.value.y).toHaveLength(5);
    expect(baseline.value.y.slice(0, 2).map(tick => [tick.shadeToNext, tick.shadeEnd])).toEqual([
      [true, 66.59], [true, 60.74]
    ]);

    const moved = JSON.parse(JSON.stringify(baseline.value));
    moved.y[0] = { ...moved.y[0], shadeEnd: 60.74, shadeColor: '#e25252', shadeOpacity: 42 };
    moved.y[1] = { ...moved.y[1], shadeToNext: false };
    const firstPatch = codec.patchAxisAdditionalTicks(binary, [{
      path: pathName, baseline: baseline.value, value: moved
    }], options);
    const firstReadback = codec.readAxisAdditionalTicksBaseline(firstPatch.after, pathName, options);
    expect(firstReadback.value.y.slice(0, 2).map(tick => [tick.shadeToNext, tick.shadeEnd])).toEqual([
      [true, 60.74], [false, undefined]
    ]);
    expect(firstReadback.value.y[0]).toMatchObject({ shadeColor: '#e25252', shadeOpacity: expect.closeTo(42, 0) });

    const movedAgain = JSON.parse(JSON.stringify(firstReadback.value));
    movedAgain.y[0] = { ...movedAgain.y[0], shadeToNext: false };
    movedAgain.y[2] = { ...movedAgain.y[2], shadeToNext: true, shadeColor: '#2266cc', shadeOpacity: 50 };
    const secondPatch = codec.patchAxisAdditionalTicks(firstPatch.after, [{
      path: pathName, baseline: firstReadback.value, value: movedAgain
    }], options);
    const secondReadback = codec.readAxisAdditionalTicksBaseline(secondPatch.after, pathName, options);
    expect(secondReadback.value.y.map(tick => [tick.shadeToNext, tick.shadeEnd])).toEqual([
      [false, undefined], [false, undefined], [true, 60.74], [false, undefined], [false, undefined]
    ]);
    expect(secondReadback.value.y[2]).toMatchObject({ shadeColor: '#2266cc', shadeOpacity: expect.closeTo(50, 0) });

    expect(secondPatch.ranges.filter(range => range.length === 4)).toHaveLength(6);
    expect(secondPatch.ranges.some(range => Number.isInteger(range.beforeLength)
      && Number.isInteger(range.afterLength))).toBe(true);
    const replay = codec.patchAxisAdditionalTicks(secondPatch.after, [{
      path: pathName, baseline: secondReadback.value, value: movedAgain
    }], options);
    expect(replay.after).toEqual(secondPatch.after);

    const overlap = JSON.parse(JSON.stringify(baseline.value));
    overlap.y[2] = { ...overlap.y[2], shadeToNext: true, shadeEnd: 60.74 };
    expect(() => codec.patchAxisAdditionalTicks(binary, [{
      path: pathName, baseline: baseline.value, value: overlap
    }], options)).toThrow(/without reusing a boundary mark/);
  });

  test.each(['1-2-0', '1-3-0', '1-4-1', '1-5-1'].flatMap(formatVersion => [
    ['selected dataset changed', 0, false, false],
    ['unselected dataset changed', 1, false, true],
    ['uncertain analysis scope', 1, undefined, false],
    ['whole-table analysis', 1, true, false]
  ].map(row => [formatVersion, ...row])))('modern native dependency plan %s: %s', async (formatVersion, _label, editedColumn, allData, available) => {
    const item = await makeBinding(sourceBytes);
    const document = await readJson(item.zip, 'document.json');
    document.formatVersion = formatVersion;
    const resultSheetId = 'analysis-result-sheet';
    const resultTableId = 'analysis-result-table';
    const resultDatasetId = 'analysis-result-dataset';
    document.sheets.analyses = ['analysis-1'];
    item.zip.file('document.json', JSON.stringify(document));
    item.zip.file(`data/sheets/${resultSheetId}/sheet.json`, JSON.stringify({
      uid: resultSheetId, table: { uid: resultTableId, format: 'view', dataFormat: 'y_single',
        dataSets: [resultDatasetId] }
    }));
    item.zip.file(`data/sets/${resultDatasetId}.json`, JSON.stringify({
      uid: resultDatasetId, fenID: 8001, title: 'Stored result'
    }));
    item.zip.file('analyses/analysis-1/sheet.json', JSON.stringify({
      uid: 'analysis-1', analysisClass: 'UNKNOWN_NATIVE_ANALYSIS', isAllDataAnalyzed: allData,
      inputSheets: [item.binding.dataSheetId], inputDataSets: [item.binding.datasetIds[0]],
      resultSheets: [{ uid: 'view-1', title: 'Stored result' }]
    }));
    item.zip.file('analyses/analysis-1/parameters.json', JSON.stringify({
      $id: 'analyses/native/parameters.schema.json', content: { experimentalDesign: 'OPAQUE' }
    }));
    item.zip.file('analyses/analysis-1/results.json', JSON.stringify({ content: { status: { error: 'VALID' } } }));
    item.zip.file('analyses/analysis-1/result_sheets/view-1.json', JSON.stringify({
      uid: 'view-1', dataSheet: resultSheetId
    }));
    const source = new Uint8Array(await item.zip.generateAsync({ type: 'uint8array' }));
    const payload = JSON.parse(JSON.stringify(item.payload));
    payload.data[1][editedColumn] = '999';
    const result = await window.Shared.prismWriter.preflight({
      sourceBytes: source,
      descriptor: { sourceFormat: 'prism', baselineHash: await window.Shared.prismDocument.sha256(source) },
      bindings: [{
        tab: { id: 'analysis-source-edit', title: item.metadata.title, type: 'box', payload,
          layout: item.layout, uiState: null },
        binding: item.binding
      }]
    });
    expect(result.available).toBe(available);
    const dataChange = result.plan.changes.find(change => change.reason === 'table-data');
    expect(dataChange.dependencyIds).toEqual([item.binding.datasetIds[editedColumn]]);
    if (available) {
      expect(result.plan.invalidatedAnalyses).toEqual([]);
      const output = await JSZip.loadAsync(result.candidateBytes);
      for (const name of Object.keys(item.zip.files).filter(name => name.startsWith('analyses/') && !item.zip.files[name].dir)) {
        expect(await output.file(name).async('string')).toBe(await item.zip.file(name).async('string'));
      }
    } else {
      expect(result.changes).toEqual(expect.arrayContaining([
        expect.objectContaining({ reason: 'native-analysis-dependency-stale',
          impactedAnalyses: ['analysis-1'], invalidatedDatasets: [resultDatasetId] })
      ]));
    }
  });

  async function readGraphBinary(fileName) {
    const file = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled', fileName);
    const zip = await JSZip.loadAsync(fs.readFileSync(file));
    const name = Object.keys(zip.files).find(item => /graphs\/.*\.bin$/.test(item));
    return new Uint8Array(await zip.file(name).async('uint8array'));
  }

  test('automatic major spacing has a null native setting baseline and refuses an unqualified inverse', async () => {
    const binary = await readGraphBinary('axis-major-spacing-stale.prism');
    const { prismBinary, prismCodec } = window.Shared;
    const options = { component: 'scatter', sourceFormat: 'prism' };
    const interval = '/payload/config/axis/tickIntervalY';
    const start = '/payload/config/axis/tickStartY';
    const max = '/payload/config/yMax';
    expect(prismCodec.readAxisNumericBaseline(binary, interval, options)).toEqual({ found: true, value: null });
    expect(prismCodec.readAxisNumericBaseline(binary, start, options)).toEqual({ found: true, value: null });
    expect(prismCodec.readAxisNumericBaseline(binary, max, options)).toEqual({ found: true, value: 30 });
    for (const edit of [
      { path: start, baseline: null, value: 1 },
      { path: max, baseline: 30, value: 40 }
    ]) {
      expect(() => prismCodec.patchAxisNumericFields(binary, [edit], options))
        .toThrow('automatic major tick spacing requires an independently qualified axis inverse');
    }
    const length = '/payload/config/axis/majorTickLengthY';
    const baseline = prismCodec.readAxisNumericBaseline(binary, length, options);
    expect(baseline.found).toBe(true);
    const after = prismCodec.patchAxisNumericFields(binary, [
      { path: length, baseline: baseline.value, value: 10 }
    ], options).after;
    expect(prismBinary.extractAxisSemantics(prismBinary.parseOuter(after)).primaryY.majorTickSpacing)
      .toEqual({ mode: 'automatic', observation: { tickInterval: 10, tickStart: 0 } });
    const fixed = await readGraphBinary('axis-major-spacing-fixed.prism');
    expect(prismCodec.readAxisNumericBaseline(fixed, interval, options)).toEqual({ found: true, value: 2 });
  });

  test.each([
    ['stale', 'scatter', 5, 5, 0],
    ['stale', 'scatter', 7, 7, 0],
    ['line-visible', 'line', 60, 60, 180],
    ['box-safe', 'box', 3, 3, 0],
    ['survival-visible', 'survival', 0.25, 25, 0]
  ])('independent major interval transition %s %s %s preserves native bounds and flags', async (file, component, step, nativeStep, anchor) => {
    const raw = await readGraphBinary('axis-major-spacing-' + file + '.prism');
    const { prismBinary, prismCodec } = window.Shared;
    const source = prismBinary.parseOuter(raw);
    const locations = prismBinary.locateAxisNumericFields(source).y.range;
    const path = component === 'box' ? '/payload/config/axis/tickInterval/y' : '/payload/config/axis/tickIntervalY';
    const options = { component, sourceFormat: 'prism' };
    const after = prismCodec.patchAxisNumericFields(raw, [{ path, baseline: null, value: step }], options).after;
    const parsed = prismBinary.parseOuter(after);
    expect(prismBinary.extractAxisRanges(parsed).primaryY).toEqual({
      ...prismBinary.extractAxisRanges(source).primaryY, majorTickInterval: nativeStep, tickStart: anchor
    });
    expect(prismBinary.extractAxisSemantics(parsed).primaryY.majorTickSpacing).toEqual({ mode: 'explicit' });
    expect(prismBinary.locateAxisNumericFields(parsed).y.range.settingsFlags.value).toBe(1);
    const expected = new Uint8Array(raw);
    const view = new DataView(expected.buffer);
    view.setFloat64(locations.interval.offset, nativeStep, true);
    view.setFloat64(locations.tickStart.offset, anchor, true);
    view.setUint16(locations.settingsFlags.offset, 1, true);
    expect(after).toEqual(expected);
    expect(() => prismCodec.patchAxisNumericFields(raw, [{ path, baseline: nativeStep, value: step }], options))
      .toThrow('independently qualified axis inverse');
  });

  test('independent major interval refuses a nonaligned default origin or simultaneous bound edit', async () => {
    const { prismCodec } = window.Shared;
    const raw = await readGraphBinary('axis-major-spacing-line-visible.prism');
    const options = { component: 'line', sourceFormat: 'prism' };
    const interval = '/payload/config/axis/tickIntervalY';
    expect(() => prismCodec.patchAxisNumericFields(raw, [{ path: interval, baseline: null, value: 70 }], options))
      .toThrow('independently qualified axis inverse');
    expect(() => prismCodec.patchAxisNumericFields(raw, [
      { path: interval, baseline: null, value: 60 },
      { path: '/payload/config/yMax', baseline: 420, value: 480 }
    ], options)).toThrow('independently qualified axis inverse');
  });

  test.each(['x', 'y'])('independent tick origin on fixed spacing refuses the unqualified %s inverse', async axis => {
    const raw = await readGraphBinary('axis-major-spacing-fixed.prism');
    const { prismCodec } = window.Shared;
    const options = { component: 'scatter', sourceFormat: 'prism' };
    const path = '/payload/config/axis/tickStart' + axis.toUpperCase();
    const baseline = prismCodec.readAxisNumericBaseline(raw, path, options);
    expect(baseline.found).toBe(true);
    expect(() => prismCodec.patchAxisNumericFields(raw, [{ path, baseline: baseline.value, value: 1 }], options))
      .toThrow('independent tick origin requires an independently qualified axis inverse');
  });

  test.each([
    ['box-visible', 'box', 3],
    ['stale', 'scatter', 15],
    ['line-visible', 'line', 90]
  ])('independent major interval refuses an unqualified automatic minor lattice %s', async (file, component, step) => {
    const raw = await readGraphBinary('axis-major-spacing-' + file + '.prism');
    const path = component === 'box' ? '/payload/config/axis/tickInterval/y' : '/payload/config/axis/tickIntervalY';
    expect(() => window.Shared.prismCodec.patchAxisNumericFields(raw, [{ path, baseline: null, value: step }],
      { component, sourceFormat: 'prism' })).toThrow('automatic minor tick subdivisions require an independently qualified axis inverse');
  });

  for (const [name, sourceName, component, step, count] of [
    ['scatter-four', 'axis-minor-auto-zero', 'scatter', 15, 4],
    ['scatter-nine', 'axis-minor-auto-zero', 'scatter', 20, 9],
    ['box-zero', 'axis-minor-auto-four', 'box', 1, 0],
    ['scatter-width-four', 'axis-minor-mode5-zero-ui-resaved', 'scatter', 15, 4],
    ['box-width-zero', 'axis-minor-mode5-four-ui-resaved', 'box', 1, 0],
    ['line-nine', 'axis-minor-lattice-line-aligned-source', 'line', 90, 9]
  ]) {
    privateWitnessTest(test, 'GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR', 'directory', DIRECTORY_WITNESS_REASON)(
      `independent interval inverse recomputes imported automatic minor authority (${name})`, async () => {
        const read = async file => {
          const bytes = fs.readFileSync(path.join(process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR, file + '.prism'));
          const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
          const doc = JSON.parse(await zip.file('document.json').async('string'));
          return zip.file(`graphs/${doc.sheets.graphs[0]}/data.bin`).async('uint8array');
        };
        const raw = await read(sourceName);
        const oracle = await read('axis-minor-lattice-' + name + '-native');
        const { prismBinary: reader, prismCodec: codec } = window.Shared;
        const original = reader.parseOuter(raw);
        const range = reader.extractAxisRanges(original).primaryY;
        const target = reader.parseOuter(oracle);
        const expected = new Uint8Array(raw);
        const view = new DataView(expected.buffer);
        const locations = reader.locateAxisNumericFields(original).y.range;
        const minor = reader.locateAxisMinorTickFields(original, 'primaryY');
        view.setFloat64(locations.interval.offset, step, true);
        view.setUint16(minor.countOffset, count ? count + 1 : 0, true);
        const pathName = component === 'box' ? '/payload/config/axis/tickInterval/y' : '/payload/config/axis/tickIntervalY';
        const options = { component, sourceFormat: 'prism' };
        const edit = { path: pathName, baseline: range.majorTickInterval, value: step, minorDensityAuthority: 'automatic' };
        const after = codec.patchAxisNumericFields(raw, [edit], options).after;
        const parsed = reader.parseOuter(after);
        expect(after).toEqual(expected);
        expect(reader.extractAxisRanges(parsed).primaryY).toEqual(reader.extractAxisRanges(target).primaryY);
        expect(reader.extractAxisSemantics(parsed).primaryY.minorTickDensity)
          .toEqual({ mode: 'automatic', spacing: 'equal', extent: 'full', storedSubdivisions: count });
        expect(reader.extractAxisSemantics(parsed).primaryY.minorTickDensity)
          .toEqual(reader.extractAxisSemantics(target).primaryY.minorTickDensity);
        expect(reader.locateAxisMinorTickFields(parsed, 'primaryY').modeFlags).toBe(minor.modeFlags);
        expect(codec.patchAxisNumericFields(after, [{ ...edit, baseline: step }], options).after).toEqual(after);
        expect(() => codec.patchAxisNumericFields(raw, [{ path: pathName, baseline: range.majorTickInterval, value: step }], options))
          .toThrow('automatic minor tick subdivisions require an independently qualified axis inverse');
        expect(() => codec.patchAxisNumericFields(raw, [edit, { path: '/payload/config/yMax', baseline: range.max, value: range.max + 1 }], options))
          .toThrow('independently qualified axis inverse');
        expect(raw).not.toEqual(after);
      });
  }

  test.each([
    ['individual-baseline-flipped.prism', 'strip'],
    ['individual-baseline-bar-flipped.prism', 'bar'],
    ['individual-baseline-box-flipped.prism', 'box'],
    ['individual-baseline-violin-flipped.prism', 'violin']
  ])('encodes and reverses native %s axis orientation', async (fileName, graphType) => {
    const binary = await readGraphBinary(fileName);
    const { prismBinary, prismCodec } = window.Shared;
    const baseline = prismCodec.readGraphStyleBaseline(binary, '/payload/config/flipAxes', {
      component: 'box', tableFormat: 'column'
    });
    expect(baseline).toEqual({ found: true, value: true });
    const vertical = prismCodec.patchGraphStyleFields(binary, [{
      path: '/payload/config/flipAxes', baseline: true, value: false
    }], { component: 'box', tableFormat: 'column' });
    expect(prismBinary.extractColumnGraphPresentation(prismBinary.parseOuter(vertical.after))).toMatchObject({
      graphType, flipAxes: false
    });
    const horizontal = prismCodec.patchGraphStyleFields(vertical.after, [{
      path: '/payload/config/flipAxes', baseline: false, value: true
    }], { component: 'box', tableFormat: 'column' });
    expect(prismBinary.extractColumnGraphPresentation(prismBinary.parseOuter(horizontal.after))).toMatchObject({
      graphType, flipAxes: true
    });
  });

  test.each([
    ['interleaved-scatter.prism', 'interleaved', 'separated', [0, 1], [0, 0]],
    ['interleaved-scatter+bars.prism', 'interleaved', 'separated', [0, 1], [0, 0]],
    ['separated-scatter+bars.prism', 'separated', 'interleaved', [0, 0], [0, 1]],
    ['separated-bars.prism', 'separated', 'interleaved', [0, 0], [0, 1]],
    ['interleaved-bars-flipped.prism', 'interleaved', 'separated', [0, 1], [0, 0]],
    ['separated-bars-flipped.prism', 'separated', 'interleaved', [0, 0], [0, 1]],
    ['separated-bars.prism', 'separated', 'stacked', [0, 0], [0, 2]],
    ['stacked-bars.prism', 'stacked', 'separated', [0, 2], [0, 0]]
  ])('writes verified grouped %s arrangement through the native style fields', async (fileName, baselineValue, value, before, afterCodes) => {
    const file = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'grouped-layout', fileName);
    const zip = await JSZip.loadAsync(fs.readFileSync(file));
    const name = Object.keys(zip.files).find(item => /graphs\/.*\.bin$/.test(item));
    const binary = new Uint8Array(await zip.file(name).async('uint8array'));
    const { prismBinary, prismCodec } = window.Shared;
    const options = { sourceFormat: 'prism', component: 'box', tableFormat: 'grouped' };
    expect(prismCodec.readGraphStyleBaseline(binary, '/payload/config/groupLayout', options))
      .toEqual({ found: true, value: baselineValue });
    expect(prismBinary.locateGroupedLayoutStyleFields(prismBinary.parseOuter(binary)).styleCodes).toEqual(before);
    const patched = prismCodec.patchGraphStyleFields(binary, [{
      path: '/payload/config/groupLayout', baseline: baselineValue, value
    }], options).after;
    const presentation = prismBinary.extractColumnGraphPresentation(prismBinary.parseOuter(patched));
    expect(presentation.groupLayout).toBe(value);
    expect(prismBinary.locateGroupedLayoutStyleFields(prismBinary.parseOuter(patched)).styleCodes).toEqual(afterCodes);
  });

  test.each(['prism', 'pzfx'])('writes three-series grouped arrangements without changing other fields (%s)', async sourceFormat => {
    const bytes = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10',
      'grouped-layout', `Grouped-three-series.${sourceFormat}`));
    const { prismBinary, prismCodec } = window.Shared;
    let graph;
    if (sourceFormat === 'prism') {
      const zip = await JSZip.loadAsync(bytes);
      const document = await readJson(zip, 'document.json');
      graph = async i => new Uint8Array(await zip.file(`graphs/${document.sheets.graphs[i]}/data.bin`).async('uint8array'));
    } else {
      require('../../js/shared/tableImport.js');
      require('../../js/shared/pzfxTransport.js');
      const dom = new (require('jsdom').JSDOM)();
      const previousParser = window.DOMParser;
      try {
        window.DOMParser = dom.window.DOMParser;
        const transport = window.Shared.pzfxTransport.open(bytes);
        graph = async i => transport.readGraph(`pzfx-template:0:graph:${i}`);
      } finally {
        window.DOMParser = previousParser;
        dom.window.close();
      }
    }
    const layouts = ['interleaved', 'separated', 'stacked', 'interleaved', 'separated'];
    const code = { separated: 0, interleaved: 1, stacked: 2 };
    const options = { sourceFormat, component: 'box', tableFormat: 'grouped' };
    const field = '/payload/config/groupLayout';
    for (let i = 0; i < layouts.length; i++) {
      const binary = await graph(i);
      const baseline = layouts[i];
      const evidence = prismBinary.locateGroupedLayoutStyleFields(prismBinary.parseOuter(binary));
      expect(evidence.styleCodes).toEqual([0, code[baseline], code[baseline]]);
      const permitted = i < 3 ? layouts.slice(0, 3) : layouts.slice(3);
      for (const value of permitted.filter(layout => layout !== baseline)) {
        const expected = new Uint8Array(binary);
        for (const entry of evidence.styleFields) expected[entry.offset] = entry.dataSetIndex === 0 ? 0 : code[value];
        const patched = prismCodec.patchGraphStyleFields(binary, [{ path: field, baseline, value }], options).after;
        expect(patched).toEqual(expected);
        expect(prismCodec.readGraphStyleBaseline(patched, field, options)).toEqual({ found: true, value });
      }
      if (i === 0) {
        const conflicting = new Uint8Array(binary);
        conflicting[evidence.styleFields.find(entry => entry.dataSetIndex === 2).offset] = 2;
        expect(prismBinary.locateGroupedLayoutStyleFields(prismBinary.parseOuter(conflicting))).toBeNull();
      }
    }
  });

  test.each([
    ['individual-baseline.prism', 'both', 'x'],
    ['individual-baseline.prism', 'both', 'y'],
    ['individual-baseline.prism', 'both', 'neither']
  ])('writes native Cartesian axis visibility %s to %s', async (fileName, baselineValue, value) => {
    const binary = await readGraphBinary(fileName);
    const { prismBinary, prismCodec } = window.Shared;
    const options = { sourceFormat: 'prism', component: 'box', tableFormat: 'column' };
    const pathName = '/payload/config/axisPresentation2d/axisVisibility';
    expect(prismCodec.readAxisNumericBaseline(binary, pathName, options))
      .toEqual({ found: true, value: baselineValue });
    const patched = prismCodec.patchAxisNumericFields(binary, [{ path: pathName,
      baseline: baselineValue, value }], options).after;
    expect(prismBinary.extractCartesianAxisPresentation(prismBinary.parseOuter(patched)).axisVisibility).toBe(value);
    const scaleBarPath = '/payload/config/axisPresentation2d/scaleBars/enabled';
    const withBars = prismCodec.patchAxisNumericFields(binary, [
      { path: pathName, baseline: baselineValue, value }, { path: scaleBarPath, baseline: false, value: true }
    ], options).after;
    expect(prismCodec.readAxisNumericBaseline(withBars, scaleBarPath, options)).toEqual({ found: true, value: true });
  });

  test.each(['plain', 'mirrored', 'inward'])('writes the %s Cartesian frame mode', async value => {
    const binary = await readGraphBinary('individual-baseline.prism');
    const { prismBinary, prismCodec } = window.Shared;
    const options = { sourceFormat: 'prism', component: 'box', tableFormat: 'column' };
    const pathName = '/payload/config/axisPresentation2d/frameStyle';
    expect(prismCodec.readAxisNumericBaseline(binary, pathName, options)).toEqual({ found: true, value: 'none' });
    const patched = prismCodec.patchAxisNumericFields(binary, [{ path: pathName,
      baseline: 'none', value }], options).after;
    expect(prismBinary.extractCartesianAxisPresentation(prismBinary.parseOuter(patched)).frameStyle).toBe(value);
    expect(prismCodec.readAxisNumericBaseline(patched, '/payload/config/showFrame', options)).toEqual({ found: true, value: true });
    const coalesced = prismCodec.patchAxisNumericFields(binary, [
      { path: pathName, baseline: 'none', value },
      { path: '/payload/config/showFrame', baseline: false, value: true }
    ], options).after;
    expect(prismBinary.extractCartesianAxisPresentation(prismBinary.parseOuter(coalesced)).frameStyle).toBe(value);
    expect(() => prismCodec.patchAxisNumericFields(binary, [{ path: pathName,
      baseline: 'none', value: 'offset' }], options)).toThrow('Prism offset geometry is unsupported');
  });

  test('writes verified numeric XY offset geometry, and rejects conflicting or unrepresentable offsets', async () => {
    const file = path.join(__dirname, '../fixtures/prism-binary/v10/controlled/Axis-decoration-variants.prism');
    const zip = await JSZip.loadAsync(fs.readFileSync(file));
    const document = await readJson(zip, 'document.json');
    const binary = new Uint8Array(await zip.file(`graphs/${document.sheets.graphs[0]}/data.bin`).async('uint8array'));
    const { prismBinary: reader, prismCodec: codec } = window.Shared;
    const frame = '/payload/config/axisPresentation2d/frameStyle';
    const gap = '/payload/config/axisPresentation2d/offset/gapPx';
    const options = { component: 'line' };
    const edits = [{ path: frame, baseline: 'none', value: 'offset' }, { path: gap, baseline: null, value: 19.2 }];
    const original = binary.slice();
    const patched = codec.patchAxisNumericFields(binary, edits, options).after;
    expect(reader.extractCartesianAxisPresentation(reader.parseOuter(patched))).toEqual({
      frameStyle: 'offset', axisVisibility: 'both', offset: { mode: 'manual', gapPx: 19.2 }
    });
    expect(reader.extractAxisGeometry(reader.parseOuter(patched))).toEqual(reader.extractAxisGeometry(reader.parseOuter(binary)));
    expect(reader.extractAxisRanges(reader.parseOuter(patched))).toEqual(reader.extractAxisRanges(reader.parseOuter(binary)));
    expect(binary).toEqual(original);
    const reverted = codec.patchAxisNumericFields(patched, [{ path: frame, baseline: 'offset', value: 'none' }], options).after;
    expect(reverted).toEqual(binary);
    expect(() => codec.patchAxisNumericFields(binary, [edits[0]], options)).toThrow('explicit resolved gap');
    expect(() => codec.patchAxisNumericFields(binary, [edits[0], { ...edits[1], value: 0 }], options)).toThrow('outside the verified geometry range');
    const splitAxis = binary.slice();
    const extraSegment = reader.axisSegmentsByRole(reader.parseOuter(splitAxis)).get(1);
    new DataView(splitAxis.buffer).setFloat64(extraSegment.start + 18, 0.1, true);
    expect(() => codec.patchAxisNumericFields(splitAxis, edits, options)).toThrow('unsupported for this axis profile');
    const conflicting = patched.slice();
    const geometry = reader.locateCartesianOffsetFields(reader.parseOuter(patched));
    new DataView(conflicting.buffer).setUint16(geometry.fields[1].gapOffset, 100, true);
    expect(() => codec.patchAxisNumericFields(conflicting, [{ path: frame, baseline: 'offset', value: 'none' }], options)).toThrow('unsupported for this axis profile');
    expect(() => codec.patchAxisNumericFields(patched, [{ path: '/payload/config/axis/xMax', baseline: 6, value: 8 }], options)).toThrow('effective-length geometry');
    const custom = codec.patchAxisNumericFields(patched, [{ path: gap, baseline: 19.2, value: 28.8 }], options).after;
    expect(codec.readAxisNumericBaseline(custom, gap, options)).toEqual({ found: true, value: 28.8 });
    expect(codec.patchAxisNumericFields(custom, [{ path: gap, baseline: 28.8, value: 28.8 }], options).after).toEqual(custom);
  });

  test('keeps a frame with hidden axes fail-closed', async () => {
    const binary = await readGraphBinary('individual-baseline.prism');
    expect(() => window.Shared.prismCodec.patchAxisNumericFields(binary, [{
      path: '/payload/config/axisPresentation2d/axisVisibility', baseline: 'both', value: 'neither'
    }, { path: '/payload/config/axisPresentation2d/frameStyle', baseline: 'none', value: 'plain' }],
    { sourceFormat: 'prism', component: 'box', tableFormat: 'column' }))
      .toThrow('Prism Cartesian axis visibility is not recognized');
  });

  test.each(['x', 'y'])('writes the existing Prism %s major tick length control', async axis => {
    const binary = await readGraphBinary('individual-baseline.prism');
    const codec = window.Shared.prismCodec;
    const options = { sourceFormat: 'prism', component: 'box', tableFormat: 'column' };
    const pathName = `/payload/config/axis/majorTickLength/${axis}`;
    const baseline = codec.readAxisNumericBaseline(binary, pathName, options);
    expect(baseline).toEqual({ found: true, value: 8 });
    const patched = codec.patchAxisNumericFields(binary, [{ path: pathName,
      baseline: baseline.value, value: 10 }], options).after;
    expect(codec.readAxisNumericBaseline(patched, pathName, options)).toEqual({ found: true, value: 10 });
  });

  test.each([
    ['individual-baseline', 'strip', false, true],
    ['individual-baseline-flipped', 'strip', true, false],
    ['individual-baseline-bar', 'bar', false, true],
    ['individual-baseline-bar-flipped', 'bar', true, false],
    ['individual-baseline-boxplot', 'box', false, true],
    ['individual-baseline-box-flipped', 'box', true, false],
    ['individual-baseline-violin', 'violin', false, true],
    ['individual-baseline-violin-flipped', 'violin', true, false]
  ])('preflight saves %s Column orientation changes', async (fixtureName, graphType, initialFlip, targetFlip) => {
    const item = await graphStyleFixture(fixtureName, 'box', graphType);
    item.payload.config.flipAxes = initialFlip;
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(
      item.payload, item.layout, item.metadata
    );
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
    const saved = await saveStyleFixture(item, config => { config.flipAxes = targetFlip; });
    expect(saved.info).toMatchObject({ columnGraphType: graphType, columnFlipAxes: targetFlip });
    const records = window.Shared.prismBinary.parseOuter(saved.binary).records;
    const expectedNameType = graphType === 'strip' && !targetFlip ? 0x1009 : 0x0009;
    expect(records.filter(record => record.type === expectedNameType && record.size === 29)).toHaveLength(1);
    expect(records.filter(record => record.type === 0x0081).map(record => record.size)).toEqual([
      graphType === 'strip' ? (targetFlip ? 10 : 17) : (targetFlip ? 6 : 10)
    ]);
    if (graphType === 'strip' || graphType === 'bar') {
      expect(records.filter(record => record.type === 0x000a).map(record => record.size)).toEqual([
        graphType === 'strip' && !targetFlip ? 301 : 300
      ]);
    }
  });

  test.each([
    [0, false, false], [1, true, false], [2, false, true], [3, true, true]
  ])('decodes Prism tick font flag %s as bold=%s italic=%s', async (code, bold, italic) => {
    const binary = await readGraphBinary('individual-baseline.prism');
    const reader = window.Shared.prismBinary;
    const fields = reader.locateAxisNumericFields(reader.parseOuter(binary));
    const view = new DataView(binary.buffer, binary.byteOffset, binary.byteLength);
    view.setUint16(fields.x.fontWeight.offset, code, true);
    view.setUint16(fields.y.fontWeight.offset, code, true);
    // Native Save As stores the adjacent RGB bytes at +44; they are not flags.
    view.setUint16(fields.x.fontWeight.offset + 2, 0x7f00, true);
    view.setUint16(fields.y.fontWeight.offset + 2, 0x5f00, true);
    expect(reader.extractAxisTextStyles(reader.parseOuter(binary))).toEqual({
      x: { fontSizePt: 11, bold, italic }, y: { fontSizePt: 11, bold, italic }
    });
  });

  test('writes tick font styles without overwriting the adjacent native color mirror', async () => {
    const binary = await readGraphBinary('individual-baseline.prism');
    const reader = window.Shared.prismBinary;
    const codec = window.Shared.prismCodec;
    const fields = reader.locateAxisNumericFields(reader.parseOuter(binary));
    const view = new DataView(binary.buffer, binary.byteOffset, binary.byteLength);
    view.setUint16(fields.x.fontWeight.offset + 2, 0x7f00, true);
    view.setUint16(fields.y.fontWeight.offset + 2, 0x5f00, true);
    const after = codec.patchAxisNumericFields(binary, [
      { path: '/payload/config/fontStyles/xTick/fontWeight', baseline: '700', value: '700' },
      { path: '/payload/config/fontStyles/xTick/fontStyle', baseline: 'normal', value: 'italic' },
      { path: '/payload/config/fontStyles/yTick/fontWeight', baseline: '700', value: '700' },
      { path: '/payload/config/fontStyles/yTick/fontStyle', baseline: 'normal', value: 'italic' }
    ], { component: 'box' }).after;
    const afterView = new DataView(after.buffer, after.byteOffset, after.byteLength);
    for (const [axis, mirror] of [['x', 0x7f00], ['y', 0x5f00]]) {
      const offset = fields[axis].fontWeight.offset;
      expect(afterView.getUint16(offset, true)).toBe(3);
      expect(afterView.getUint16(offset + 2, true)).toBe(mirror);
    }
    expect(reader.extractAxisTextStyles(reader.parseOuter(after))).toEqual({
      x: { fontSizePt: 11, bold: true, italic: true },
      y: { fontSizePt: 11, bold: true, italic: true }
    });
  });

  test('one capability contract owns Prism save path classification and profile support', () => {
    const { prismDocument, prismCapabilities, prismCodec } = window.Shared;
    const classify = path => prismDocument.classifyPrismWritePath(path);
    expect(classify('/payload/config/axis/strokeWidth')).toMatchObject({
      id: 'axis-numeric', writer: 'patchAxisNumericFields'
    });
    expect(classify('/payload/config/fontStyles/yTick/fontStyle')).toMatchObject({
      id: 'axis-numeric', writer: 'patchAxisNumericFields'
    });
    expect(classify('/payload/config/axis/color')).toMatchObject({
      id: 'graph-style', writer: 'patchGraphStyleFields'
    });
    expect(classify('/payload/config/graphType')).toMatchObject({
      id: 'graph-style', writer: 'patchGraphStyleFields'
    });
    expect(classify('/payload/config/prismXYPresentation/0')).toMatchObject({
      id: 'graph-style', writer: 'patchGraphStyleFields'
    });
    expect(classify('/payload/config/legendText/occurrence')).toMatchObject({
      id:'legend-text',writer:'patchLegendTextFields',baselineReader:'readLegendTextBaseline'
    });
    expect(classify('/payload/config/legendText/occurrence/mode')).toBeNull();
    expect(classify('/payload/config/legendText/occurrence/text')).toBeNull();
    expect(classify('/payload/config/seriesStyles/Control/markerFill')).toMatchObject({
      id: 'graph-style', baselineReader: 'readGraphStyleBaseline'
    });
    expect(classify('/payload/config/title')).toMatchObject({
      id: 'graph-text', writer: 'patchTextFields'
    });
    expect(classify('/payload/data')).toMatchObject({
      id: 'table-data', scope: 'table', writer: 'tableData'
    });
    expect(prismCapabilities.classifySavePath('/payload/config/fontStyles/graphTitle/fill'))
      .toMatchObject({ kind: 'native-candidate', id: 'graph-text' });
    for (const role of ['graphTitle', 'xTitle', 'yTick', '__legend__']) {
      for (const field of ['fontSizeResizeReference', 'fontSizeDisplayScaleReference']) {
        expect(prismCapabilities.classifySavePath('/payload/config/fontStyles/' + role + '/' + field))
          .toMatchObject({ kind: 'derived-transient', id: 'derived-font-resize-reference' });
      }
    }
    expect(prismCapabilities.classifySavePath('/payload/config/fontStyles/__legend__/fontSize'))
      .toMatchObject({ kind: 'native-candidate', id: 'graph-text' });
    expect(prismCapabilities.classifySavePath('/payload/config/notes/open'))
      .toMatchObject({ kind: 'graphitix-local' });
    expect(prismCapabilities.classifySavePath('/layout/svgBox/dataset/cartesianAxisLengthX'))
      .toMatchObject({ kind: 'native-candidate', id: 'axis-numeric' });
    expect(prismCapabilities.classifySavePath('/layout/svgBox/dataset/graphWidthPx'))
      .toMatchObject({ kind: 'derived-transient' });
    expect(classify('/payload/config/unverifiedStyle')).toBeNull();
    for (const field of prismCapabilities.contract.fields.filter(item => item.scope === 'graph')) {
      expect(typeof prismCodec[field.writer]).toBe('function');
      expect(typeof prismCodec[field.baselineReader]).toBe('function');
    }
    expect(prismCapabilities.isSupportedProfile({
      formatVersion: '1-2-0', prismVersion: '99.0.0', prismPlatform: 'Win'
    })).toBe(true);
    expect(prismCapabilities.isSupportedProfile({
      formatVersion: '1-2-0', prismVersion: '11.0.0', prismPlatform: 'Win'
    })).toBe(true);
    expect(prismCapabilities.isSupportedProfile({
      formatVersion: '9-9-9', prismVersion: '99.0.0', prismPlatform: 'Win'
    })).toBe(false);
  });

  test('font and layout binaries have read-only signatures and survive native graph edits', async () => {
    const item = await groupedTableFixture();
    const before = await window.Shared.prismWriter.inspectNativeContextSignatures(item.source);
    expect(before.members).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'font-table', parser: 'opaque-retained' }),
      expect.objectContaining({ kind: 'layout-sheet', parser: 'opaque-retained' })
    ]));
    const saved = await saveStyleFixture(item, config => {
      config.axis.strokeWidth = graphitixPixels(3);
    });
    const after = await window.Shared.prismWriter.inspectNativeContextSignatures(saved.result.candidateBytes);
    const retainedBefore = before.members.filter(member => member.kind !== 'graph-sheet');
    const retainedAfter = after.members.filter(member => member.kind !== 'graph-sheet');
    expect(retainedAfter).toEqual(retainedBefore);
  });

  test('writes referenced PNAS axes without losing mode flags or mixed title runs', async () => {
    const zip = await JSZip.loadAsync(fs.readFileSync(path.join(__dirname, '..', 'fixtures',
      'prism-binary', 'v10', 'paired', 'figure-PNAS.prism')));
    const binary = new Uint8Array(await zip.file('graphs/65715B38-83A7-480C-9DC1-8AA4DF21E61C/data.bin').async('uint8array'));
    const original = binary.slice();
    const reader = window.Shared.prismBinary;
    const codec = window.Shared.prismCodec;
    const before = reader.parseOuter(binary);
    const labels = reader.extractTexts(before);
    const patched = codec.patchAxisNumericFields(binary, [
      { path: '/payload/config/xMin', baseline: -10, value: -12 }
    ], { component: 'scatter' });
    const after = reader.parseOuter(patched.after);
    expect(reader.extractAxisRanges(after).x).toMatchObject({ min: -12, max: 10, manual: true });
    expect(reader.locateAxisNumericFields(after).x.range.mode.value).toBe(28);
    expect(reader.locateAxisNumericFields(after).x.range.settingsMode.value).toBe(28);
    expect(reader.extractAxisGeometry(after)).toEqual(reader.extractAxisGeometry(before));
    expect(reader.extractTexts(after)).toEqual(labels);
    expect(() => codec.patchTextFields(binary, [{ path: '/payload/config/title',
      baseline: labels.labels.title, value: 'Replacement' }])).toThrow(/mixed-format/);
    expect(() => codec.patchTextFields(binary, [{ path: '/payload/config/fontStyles/graphTitle/fontSize',
      baseline: '12pt', value: '14pt' }])).toThrow(/mixed Prism title formatting/);
    expect(binary).toEqual(original);
  });

  test('promotes unrepresentable Windows title text to UTF-8 without changing representable titles', async () => {
    const zip = await JSZip.loadAsync(fs.readFileSync(fixturePath));
    const document = await readJson(zip, 'document.json');
    const graphId = document.sheets.graphs[0];
    const binary = new Uint8Array(await zip.file(`graphs/${graphId}/data.bin`).async('uint8array'));
    const reader = window.Shared.prismBinary;
    const codec = window.Shared.prismCodec;
    const original = reader.parseOuter(binary);
    const originalTexts = reader.extractTexts(original);
    expect(originalTexts.titleTextObjects.map(item => item.codePage)).toEqual([1252, 1252, 1252]);

    const requested = ['Données β – μg/L', 'Dose (µg/mL) – β', 'Réponse α (%)'];
    const paths = ['/payload/config/title', '/payload/config/xLabel', '/payload/config/yLabel'];
    const baselines = [originalTexts.labels.title, originalTexts.labels.xLabel, originalTexts.labels.yLabel];
    const edits = paths.map((path, index) => ({ path, baseline: baselines[index], value: requested[index] }));
    const changed = codec.patchTextFields(binary, edits).after;
    const parsed = reader.parseOuter(changed);
    const textObjects = reader.extractTexts(parsed).titleTextObjects;
    expect(textObjects.map(item => item.value)).toEqual(requested);
    expect(textObjects.map(item => item.codePage)).toEqual([65001, 65001, 65001]);
    for (const item of textObjects) {
      const index = parsed.records.findIndex(record => record.offset === item.recordOffset);
      const layout = parsed.records[index - 1];
      expect(new DataView(changed.buffer, changed.byteOffset, changed.byteLength)
        .getUint16(layout.start + 6, true)).toBe(new TextEncoder().encode(item.value).length);
    }
    expect(reader.extractTexts(original).titleTextObjects.map(item => item.codePage)).toEqual([1252, 1252, 1252]);

    const compatible = codec.patchTextFields(binary, [{ path: paths[0], baseline: baselines[0], value: 'Évaluation – 12' }]).after;
    const compatibleTitle = reader.extractTexts(reader.parseOuter(compatible)).titleTextObjects[0];
    expect(compatibleTitle.value).toBe('Évaluation – 12');
    expect(compatibleTitle.codePage).toBe(1252);
  });

  test('writes style edits inside unchanged, mapped native title runs', async () => {
    const zip = await JSZip.loadAsync(fs.readFileSync(path.join(__dirname, '..', 'fixtures',
      'prism-binary', 'v10', 'paired', 'figure-PNAS.prism')));
    const binary = new Uint8Array(await zip.file('graphs/65715B38-83A7-480C-9DC1-8AA4DF21E61C/data.bin').async('uint8array'));
    const reader = window.Shared.prismBinary;
    const codec = window.Shared.prismCodec;
    const fontTable = reader.parseFontTable(await zip.file('misc/used_fonts.bin').async('uint8array'));
    const title = reader.extractTexts(reader.parseOuter(binary)).titleTextObjects[0];
    const pathFor = (role, run, field) => `/payload/config/fontStyles/${role}/inlineSegments/${run}/style/${field}`;
    const requested = [
      [pathFor('graphTitle', 1, 'fontFamily'), 'Corbel'],
      [pathFor('graphTitle', 1, 'fontWeight'), '400'],
      [pathFor('graphTitle', 1, 'fontStyle'), 'normal'],
      [pathFor('graphTitle', 3, 'fill'), '#a034ac'],
      [pathFor('graphTitle', 1, 'baselineShift'), 'super'],
      [pathFor('xTitle', 1, 'fontStyle'), 'normal'],
      [pathFor('xTitle', 1, 'fontFamily'), 'Corbel'],
      [pathFor('xTitle', 1, 'fontSize'), '16pt'],
      [pathFor('graphTitle', 2, 'fontSize'), '15pt']
    ];
    const edits = requested.map(([path, value]) => ({ path, value,
      baseline: codec.readTextBaseline(binary, path, { fontTable }).value }));
    const inheritedPath = pathFor('graphTitle', 2, 'fontFamily');
    const inheritedBaseline = codec.readTextBaseline(binary, inheritedPath, { fontTable });
    const inheritedSize = title.effectiveRuns[3].fontSize;
    const extendedFontTable = reader.appendFontFamilies(fontTable, ['Corbel']);
    expect(fontTable.fonts.find(font => font.name === 'Helvetica')?.id).toBe(0);
    expect(() => reader.appendFontFamilies(fontTable, ['Helvetica']))
      .toThrow(/default font 'Helvetica' cannot be selected/);
    const after = codec.patchTextFields(binary, edits, { fontTable: extendedFontTable }).after;
    const parsed = reader.parseOuter(after);
    const afterTitle = reader.extractTexts(parsed).titleTextObjects[0];
    expect(afterTitle.value).toBe(title.value);
    expect(afterTitle.runs.map(run => run.start)).toEqual(title.runs.map(run => run.start));
    for (const edit of edits) {
      expect(codec.readTextBaseline(after, edit.path, { fontTable: extendedFontTable })).toEqual({ found: true, value: edit.value });
    }
    expect(codec.readTextBaseline(after, inheritedPath, { fontTable: extendedFontTable })).toEqual(inheritedBaseline);
    expect(afterTitle.effectiveRuns[3].fontSize).toBe(inheritedSize);
    expect(() => codec.patchTextFields(binary, [{ path: pathFor('graphTitle', 1, 'fill'), baseline: null,
      value: '#a034ac' }], { fontTable })).toThrow('inherits an unresolved color');
    const colorEdits = title.runs.map((_,index)=>{
      const path=pathFor('graphTitle',index,'fill');
      const baseline=codec.readTextBaseline(binary,path,{fontTable});
      expect(baseline.found).toBe(true);
      return {path,baseline:baseline.value,value:index%2?'#a034ac':'#123456'};
    });
    const recolored=codec.patchTextFields(binary,colorEdits,{fontTable}).after;
    expect(codec.patchTextFields(binary,[...colorEdits].reverse(),{fontTable}).after).toEqual(recolored);
    for(const edit of colorEdits){
      expect(codec.readTextBaseline(recolored,edit.path,{fontTable})).toEqual({found:true,value:edit.value});
    }

    expect(() => codec.patchTextFields(binary, [{ ...edits.at(-1), value: '16.25pt' }], { fontTable }))
      .toThrow('Prism mixed title font size is unsupported');
    const unsupportedDefaultFamily = pathFor('graphTitle', 0, 'fontFamily');
    expect(codec.readTextBaseline(binary, unsupportedDefaultFamily, { fontTable })).toEqual({ found: false });
  });

  test('preserves the source scale flag polarity when switching a manual axis', async () => {
    for (const [suffix, baseline, target, targetFlag] of [['', true, false, 1], ['-linear2', false, true, 0]]) {
      const zip = await JSZip.loadAsync(fs.readFileSync(path.join(__dirname, '..', 'fixtures',
        'prism-binary', 'v10', 'controlled', `subclones-Foxa1-washout${suffix}.prism`)));
      const document = JSON.parse(await zip.file('document.json').async('string'));
      const binary = await zip.file(`graphs/${document.sheets.graphs[1]}/data.bin`).async('uint8array');
      const after = window.Shared.prismCodec.patchAxisNumericFields(binary, [
        { path: '/payload/config/logScale', baseline, value: target },
        ...(target ? [{ path: '/payload/config/logBase', baseline: '10', value: '2' }] : [])
      ], { component: 'box' }).after;
      const reader = window.Shared.prismBinary;
      const outer = reader.parseOuter(after);
      expect(reader.extractAxisScales(outer).primaryY.type).toBe(target ? 'log' : 'linear');
      const range = reader.extractAxisRanges(outer).primaryY;
      expect(target ? [2 ** range.min, 2 ** range.max] : [range.min, range.max]).toEqual([1, 2]);
      expect(after[reader.locateAxisNumericFields(outer).y.scale.enabled.offset]).toBe(targetFlag);
    }
  });

  test('writes independent Prism title visibility without changing title text', async () => {
    const zip = await JSZip.loadAsync(fs.readFileSync(path.join(__dirname, '..', 'fixtures',
      'prism-binary', 'v10', 'controlled', 'subclones-Foxa1-washout.prism')));
    const document = JSON.parse(await zip.file('document.json').async('string'));
    const binary = await zip.file(`graphs/${document.sheets.graphs[0]}/data.bin`).async('uint8array');
    const reader = window.Shared.prismBinary;
    const before = reader.extractTexts(reader.parseOuter(binary));
    const result = window.Shared.prismCodec.patchTextFields(binary, [
      { path: '/payload/config/fontStyles/xTitle/hidden', baseline: true, value: false }
    ]);
    const after = reader.extractTexts(reader.parseOuter(result.after));
    expect(after.labels).toEqual(before.labels);
    expect(after.titleTextObjects.map(item => item.visible)).toEqual([false, true, true]);
    expect(result.ranges).toHaveLength(2);
    const readFixture = async suffix => {
      const source = await JSZip.loadAsync(fs.readFileSync(path.join(__dirname, '..', 'fixtures',
        'prism-binary', 'v10', 'controlled', `subclones-Foxa1-washout-${suffix}.prism`)));
      const manifest = JSON.parse(await source.file('document.json').async('string'));
      return source.file(`graphs/${manifest.sheets.graphs[0]}/data.bin`).async('uint8array');
    };
    const hidden = await readFixture('XTitle');
    const shown = await readFixture('title');
    const edited = window.Shared.prismCodec.patchTextFields(hidden, [
      { path: '/payload/config/fontStyles/graphTitle/hidden', baseline: true, value: false }
    ]).after;
    const getFlags = bytes => {
      const item = reader.extractTexts(reader.parseOuter(bytes)).titleTextObjects[0];
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      return item.visibilityOffsets.map(offset => view.getUint16(offset, true));
    };
    expect(getFlags(edited)).toEqual(getFlags(shown));
  });

  test('writes X and Y axis-title italics while composing bold bits in either edit order', async () => {
    const zip = await JSZip.loadAsync(fs.readFileSync(path.join(__dirname, '..', 'fixtures',
      'prism-binary', 'v10', 'controlled', 'scatter-graph.prism')));
    const document = JSON.parse(await zip.file('document.json').async('string'));
    const binary = await zip.file(`graphs/${document.sheets.graphs[0]}/data.bin`).async('uint8array');
    const reader = window.Shared.prismBinary;
    const codec = window.Shared.prismCodec;
    const original = reader.extractTexts(reader.parseOuter(binary));
    const xTitle = original.titleTextObjects[1];
    const yTitle = original.titleTextObjects[2];
    expect(typeof xTitle.italic).toBe('boolean');
    expect(typeof yTitle.italic).toBe('boolean');
    const edits = [
      { path: '/payload/config/fontStyles/xTitle/fontWeight', baseline: xTitle.bold ? '700' : '400', value: xTitle.bold ? '400' : '700' },
      { path: '/payload/config/fontStyles/xTitle/fontStyle', baseline: xTitle.italic ? 'italic' : 'normal', value: xTitle.italic ? 'normal' : 'italic' },
      { path: '/payload/config/fontStyles/yTitle/fontStyle', baseline: yTitle.italic ? 'italic' : 'normal', value: yTitle.italic ? 'normal' : 'italic' }
    ];
    const first = codec.patchTextFields(binary, edits).after;
    const second = codec.patchTextFields(binary, [edits[1], edits[0], edits[2]]).after;
    for (const result of [first, second]) {
      const after = reader.extractTexts(reader.parseOuter(result));
      expect(after.labels).toEqual(original.labels);
      expect(after.titleTextObjects[1]).toMatchObject({ bold: !xTitle.bold, italic: !xTitle.italic });
      expect(after.titleTextObjects[2].italic).toBe(!yTitle.italic);
    }
  });

  test('writes single-run graph-title bold, italic, color, and an existing font family', async () => {
    const zip = await JSZip.loadAsync(fs.readFileSync(path.join(__dirname, '..', 'fixtures',
      'prism-binary', 'v10', 'controlled', 'scatter-graph.prism')));
    const document = JSON.parse(await zip.file('document.json').async('string'));
    const binary = await zip.file(`graphs/${document.sheets.graphs[0]}/data.bin`).async('uint8array');
    const reader = window.Shared.prismBinary;
    const codec = window.Shared.prismCodec;
    const fontTable = reader.parseFontTable(await zip.file('misc/used_fonts.bin').async('uint8array'));
    const sourceOuter = reader.parseOuter(binary);
    const sourceTitle = reader.extractTexts(sourceOuter).titleTextObjects[0];
    const sourceStyleRecord = sourceOuter.records.find(record => record.offset === sourceTitle.styleOffset);
    const sourceStyle = reader.parseTextStyle(binary, sourceStyleRecord);
    const baseFont = fontTable.fonts.find(font => font.usableFamilyName
      && fontTable.fonts.filter(candidate => candidate.usableFamilyName && candidate.name === font.name).length === 1);
    expect(baseFont).toBeDefined();
    sourceStyle.runs[0].properties.set(0, baseFont.id);
    sourceStyle.runs[0].properties.set(8, 0xff332211);
    const controlled = codec.replaceTextStyle(binary, sourceStyleRecord.offset, sourceStyle).after;
    const before = reader.extractTexts(reader.parseOuter(controlled)).titleTextObjects[0];
    expect(before.runs).toHaveLength(1);
    const colorPath = '/payload/config/fontStyles/graphTitle/fill';
    const color = codec.readTextBaseline(controlled, colorPath);
    expect(color.found).toBe(true);
    const familyPath = '/payload/config/fontStyles/graphTitle/fontFamily';
    const family = codec.readTextBaseline(controlled, familyPath, { fontTable });
    expect(family.found).toBe(true);
    const targetFont = fontTable.fonts.find(font => font.id > 0 && font.usableFamilyName && font.name !== family.value
      && fontTable.fonts.filter(candidate => candidate.id > 0 && candidate.usableFamilyName && candidate.name === font.name).length === 1);
    expect(targetFont).toBeDefined();
    const edits = [
      { path: '/payload/config/fontStyles/graphTitle/fontWeight', baseline: before.bold ? '700' : '400', value: before.bold ? '400' : '700' },
      { path: '/payload/config/fontStyles/graphTitle/fontStyle', baseline: before.italic ? 'italic' : 'normal', value: before.italic ? 'normal' : 'italic' },
      { path: colorPath, baseline: color.value, value: color.value === '#112233' ? '#a1b2c3' : '#112233' },
      { path: familyPath, baseline: family.value, value: targetFont.name }
    ];
    const after = reader.extractTexts(reader.parseOuter(codec.patchTextFields(controlled, edits, { fontTable }).after)).titleTextObjects[0];
    expect(after).toMatchObject({ bold: !before.bold, italic: !before.italic });
    expect(after.effectiveRuns[0].color.hex).toBe(edits[2].value);
    expect(codec.readTextBaseline(codec.patchTextFields(controlled, [edits[3]], { fontTable }).after, familyPath, { fontTable }))
      .toEqual({ found: true, value: targetFont.name });
  });

  test('inserts missing axis-label italic property in the controlled XTitle fixture', async () => {
    const fixture = new Uint8Array(fs.readFileSync(path.join(__dirname, '..', 'fixtures',
      'prism-binary', 'v10', 'controlled', 'subclones-Foxa1-washout-XTitle.prism')));
    const zip = await JSZip.loadAsync(fixture);
    const document = JSON.parse(await zip.file('document.json').async('string'));
    const binary = await zip.file(`graphs/${document.sheets.graphs[0]}/data.bin`).async('uint8array');
    const reader = window.Shared.prismBinary;
    const outer = reader.parseOuter(binary);
    const original = reader.extractTexts(outer);
    const xTitle = original.titleTextObjects[1];
    const sourceRecord = outer.records.find(record => record.offset === xTitle.styleOffset);
    expect(reader.parseTextStyle(binary, sourceRecord).runs[0].properties.has(2)).toBe(false);
    const result = window.Shared.prismCodec.patchTextFields(binary, [
      { path: '/payload/config/fontStyles/xTitle/fontStyle', baseline: 'normal', value: 'italic' }
    ]);
    const afterOuter = reader.parseOuter(result.after);
    const after = reader.extractTexts(afterOuter);
    expect(after.labels).toEqual(original.labels);
    expect(after.titleTextObjects[0]).toMatchObject({ value: original.titleTextObjects[0].value,
      fontSize: original.titleTextObjects[0].fontSize, bold: original.titleTextObjects[0].bold,
      italic: original.titleTextObjects[0].italic });
    expect(after.titleTextObjects[1].italic).toBe(true);
    const styleRecord = afterOuter.records.find(record => record.offset === after.titleTextObjects[1].styleOffset);
    expect(reader.parseTextStyle(result.after, styleRecord).runs[0].properties.get(2)).toBe(2);
    expect(result.lengthChanged).toBe(true);

    const item = await makeBinding(fixture);
    const sourceText = reader.extractTexts(reader.parseOuter(item.graphBinary));
    item.payload.config.xLabel = sourceText.labels.xLabel;
    item.payload.config.fontStyles = { xTitle: { fontStyle: 'normal' } };
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(
      item.payload, item.layout, item.metadata
    );
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
    const candidate = await window.Shared.prismWriter.preflight({
      sourceBytes: fixture,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(fixture) },
      bindings: [{ tab: { id: 'x-title-italic', title: item.metadata.title, type: 'box',
        payload: { ...item.payload, config: { ...item.payload.config,
          fontStyles: { xTitle: { fontStyle: 'italic' } } } },
        layout: item.layout, uiState: null }, binding: item.binding }]
    });
    expect(candidate).toMatchObject({ available: true, status: 'candidate' });
    const candidateGraph = candidate.patches.find(patch => patch.kind === 'graph');
    expect(reader.extractTexts(reader.parseOuter(candidateGraph.after)).titleTextObjects[1].italic).toBe(true);
  });

  test('writes opaque axis-title color through property 8 and inserts it when absent', async () => {
    const fixture = new Uint8Array(fs.readFileSync(path.join(__dirname, '..', 'fixtures',
      'prism-binary', 'v10', 'controlled', 'subclones-Foxa1-washout-XTitle.prism')));
    const zip = await JSZip.loadAsync(fixture);
    const document = JSON.parse(await zip.file('document.json').async('string'));
    let binary = await zip.file(`graphs/${document.sheets.graphs[0]}/data.bin`).async('uint8array');
    const reader = window.Shared.prismBinary;
    const initialOuter = reader.parseOuter(binary);
    const initialTitle = reader.extractTexts(initialOuter).titleTextObjects[1];
    const initialRecord = initialOuter.records.find(item => item.offset === initialTitle.styleOffset);
    const sourceStyle = reader.parseTextStyle(binary, initialRecord);
    sourceStyle.runs[0].properties.set(4, 0x00332211);
    binary = window.Shared.prismCodec.replaceTextStyle(binary, initialRecord.offset, sourceStyle).after;
    const baseline = window.Shared.prismCodec.readTextBaseline(binary, '/payload/config/fontStyles/xTitle/fill');
    expect(baseline).toMatchObject({ found: true, value: '#112233' });
    const result = window.Shared.prismCodec.patchTextFields(binary, [{
      path: '/payload/config/fontStyles/xTitle/fill', baseline: baseline.value, value: '#a1b2c3'
    }]);
    const outer = reader.parseOuter(result.after);
    const after = reader.extractTexts(outer).titleTextObjects[1];
    expect(after.effectiveRuns[0].color).toMatchObject({ hex: '#a1b2c3', opacity: 1 });
    const record = outer.records.find(item => item.offset === after.styleOffset);
    const properties = reader.parseTextStyle(result.after, record).runs[0].properties;
    expect(properties.get(8)).toBe(0xffc3b2a1);
    expect(properties.get(4)).toBe(0x00332211);
    expect(reader.extractTexts(reader.parseOuter(binary)).labels).toEqual(reader.extractTexts(outer).labels);
    expect(() => window.Shared.prismCodec.patchTextFields(binary, [{
      path: '/payload/config/fontStyles/xTitle/fill', baseline: '#ffffff', value: '#a1b2c3'
    }])).toThrow(/baseline/);
  });

  test('appends one document font for multiple graph text roles without changing existing IDs', async () => {
    const fixture = new Uint8Array(fs.readFileSync(path.join(__dirname, '..', 'fixtures',
      'prism-binary', 'v10', 'controlled', 'subclones-Foxa1-washout-XTitle.prism')));
    const item = await makeBinding(fixture);
    const reader = window.Shared.prismBinary;
    const codec = window.Shared.prismCodec;
    const fontMember = 'misc/used_fonts.bin';
    const original = reader.parseFontTable(await item.zip.file(fontMember).async('uint8array'));
    const family = 'Georgia';
    const roles = ['graphTitle', 'xTitle'];
    const pathFor = role => `/payload/config/fontStyles/${role}/fontFamily`;
    for (const role of roles) {
      expect(codec.readTextBaseline(item.graphBinary, pathFor(role), { fontTable: original }))
        .toEqual({ found: true, value: null });
    }
    const candidate = await window.Shared.prismWriter.preflight({
      sourceBytes: fixture,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(fixture) },
      bindings: [{ tab: { id: 'title-fonts', ...item.metadata, layout: item.layout,
        payload: { ...item.payload, config: { ...item.payload.config,
          fontStyles: Object.fromEntries(roles.map(role => [role, { fontFamily: family }])) } }
      }, binding: item.binding }]
    });
    expect(candidate).toMatchObject({ available: true, status: 'candidate' });
    expect(candidate.patches.map(patch => patch.kind)).toEqual(['font-table', 'graph']);
    const zip = await JSZip.loadAsync(candidate.candidateBytes, { checkCRC32: true });
    const fontTable = reader.parseFontTable(await zip.file(fontMember).async('uint8array'));
    expect(fontTable.fonts.slice(0, -1)).toEqual(original.fonts);
    expect(fontTable.fonts.at(-1)).toMatchObject({ name: family, id: Math.max(...original.fonts.map(font => font.id)) + 1 });
    const graph = candidate.patches.find(patch => patch.kind === 'graph');
    for (const role of roles) {
      expect(codec.readTextBaseline(graph.after, pathFor(role), { fontTable })).toEqual({ found: true, value: family });
    }
  });

  test('writes axis-title family only through a uniquely resolved document font id', async () => {
    const fixture = new Uint8Array(fs.readFileSync(path.join(__dirname, '..', 'fixtures',
      'prism-binary', 'v10', 'controlled', 'survival-baseline-20261026.prism')));
    const zip = await JSZip.loadAsync(fixture);
    const document = JSON.parse(await zip.file('document.json').async('string'));
    const binary = await zip.file(`graphs/${document.sheets.graphs[0]}/data.bin`).async('uint8array');
    const reader = window.Shared.prismBinary;
    const fontTable = reader.parseFontTable(await zip.file('misc/used_fonts.bin').async('uint8array'));
    const font = fontTable.fonts.find(item => item.name === 'Times New Roman' && item.usableFamilyName);
    expect(font).toBeDefined();
    const pathName = '/payload/config/fontStyles/xTitle/fontFamily';
    const baseline = window.Shared.prismCodec.readTextBaseline(binary, pathName, { fontTable });
    expect(baseline.found).toBe(true);
    const result = window.Shared.prismCodec.patchTextFields(binary, [
      { path: pathName, baseline: baseline.value, value: font.name }
    ], { fontTable });
    const after = reader.extractTexts(reader.parseOuter(result.after)).titleTextObjects[1];
    const style = reader.parseTextStyle(result.after,
      reader.parseOuter(result.after).records.find(record => record.offset === after.styleOffset));
    expect(style.runs[0].properties.get(0)).toBe(font.id);
    expect(window.Shared.prismCodec.readTextBaseline(result.after, pathName, { fontTable }))
      .toEqual({ found: true, value: font.name });
    expect(result.lengthChanged).toBe(false);
    expect(() => window.Shared.prismCodec.patchTextFields(binary, [
      { path: pathName, baseline: 'not the source font', value: font.name }
    ], { fontTable })).toThrow(/baseline/);

    const sizeSource = await JSZip.loadAsync(fs.readFileSync(path.join(__dirname, '..', 'fixtures',
      'prism-binary', 'v10', 'matched-pzfx', 'individual-baseline.prism')));
    const sizeDocument = JSON.parse(await sizeSource.file('document.json').async('string'));
    const sizeBinary = new Uint8Array(await sizeSource.file(`graphs/${sizeDocument.sheets.graphs[0]}/data.bin`).async('uint8array'));
    for (const [axis, segmentIndex, referenceName] of [
      ['x', 0, 'individual-baseline-xaxis-labels-fontsize-14.prism'],
      ['y', 3, 'individual-baseline-yaxis-labels-fontsize-14.prism']
    ]) {
      const sizePath = `/payload/config/fontStyles/${axis}Tick/fontSize`;
      const sizeBaseline = window.Shared.prismCodec.readAxisNumericBaseline(sizeBinary, sizePath);
      expect(sizeBaseline).toEqual({ found: true, value: '11pt' });
      const sourceOuter = reader.parseOuter(sizeBinary);
      const sourceSegment = reader.axisSegmentsByRole(sourceOuter).get(segmentIndex);
      const sourceChild = sourceOuter.nodes.get(sourceSegment.offset).children
        .find(record => record.type === 0x00ad && record.size === 41);
      const childOnly = Uint8Array.from(sizeBinary);
      new DataView(childOnly.buffer).setFloat32(sourceChild.start + 33, 14, true);
      expect(window.Shared.prismCodec.readAxisNumericBaseline(childOnly, sizePath))
        .toEqual({ found: true, value: '14pt' });
      const sizeResult = window.Shared.prismCodec.patchAxisNumericFields(sizeBinary, [
        { path: sizePath, baseline: sizeBaseline.value, value: '14pt' }
      ]);
      expect(window.Shared.prismCodec.readAxisNumericBaseline(sizeResult.after, sizePath))
        .toEqual({ found: true, value: '14pt' });
      const sizeOuter = reader.parseOuter(sizeResult.after);
      const segment = reader.axisSegmentsByRole(sizeOuter).get(segmentIndex);
      const child = sizeOuter.nodes.get(segment.offset).children.find(record => record.type === 0x00ad && record.size === 41);
      const view = new DataView(sizeResult.after.buffer, sizeResult.after.byteOffset, sizeResult.after.byteLength);
      const sourceView = new DataView(sizeBinary.buffer, sizeBinary.byteOffset, sizeBinary.byteLength);
      expect(view.getUint32(segment.start + 38, true)).toBe(14);
      expect(view.getFloat32(child.start + 33, true)).toBe(14);
      expect(view.getUint16(segment.start + 48, true)).toBe(sourceView.getUint16(sourceSegment.start + 48, true));
      expect(view.getUint16(segment.start + 50, true)).toBe(sourceView.getUint16(sourceSegment.start + 50, true));
      const reference = await JSZip.loadAsync(fs.readFileSync(path.join(__dirname, '..', 'fixtures',
        'prism-binary', 'v10', 'controlled', referenceName)));
      const referenceBinary = new Uint8Array(await reference.file(`graphs/${sizeDocument.sheets.graphs[0]}/data.bin`).async('uint8array'));
      const referenceOuter = reader.parseOuter(referenceBinary);
      const referenceSegment = reader.axisSegmentsByRole(referenceOuter).get(segmentIndex);
      const referenceChild = referenceOuter.nodes.get(referenceSegment.offset).children
        .find(record => record.type === 0x00ad && record.size === 41);
      const referenceView = new DataView(referenceBinary.buffer, referenceBinary.byteOffset, referenceBinary.byteLength);
      expect(view.getUint32(segment.start + 38, true)).toBe(referenceView.getUint32(referenceSegment.start + 38, true));
      expect(view.getFloat32(child.start + 33, true)).toBe(referenceView.getFloat32(referenceChild.start + 33, true));
    }
  });

  test('writes base-2 XY scales and encodes explicit positive bounds in data units', async () => {
    const zip = await JSZip.loadAsync(fs.readFileSync(path.join(__dirname, '..', 'fixtures',
      'prism-binary', 'v10', 'paired', 'figure-PNAS.prism')));
    const graphId = '65715B38-83A7-480C-9DC1-8AA4DF21E61C';
    const binary = new Uint8Array(await zip.file(`graphs/${graphId}/data.bin`).async('uint8array'));
    const reader = window.Shared.prismBinary;
    const codec = window.Shared.prismCodec;
    const before = reader.parseOuter(binary);
    const beforeScales = reader.extractAxisScales(before);
    const beforeRanges = reader.extractAxisRanges(before);
    const domainValue = (scale, value) => scale.type === 'log' ? Math.pow(scale.base || 10, value) : value;
    const edits = [];
    for (const [axis, scaleKey] of [['x', 'x'], ['y', 'primaryY']]) {
      const sourceScale = beforeScales[scaleKey];
      const sourceRange = beforeRanges[scaleKey];
      edits.push(
        { path: `/payload/config/log${axis.toUpperCase()}`, baseline: sourceScale.type === 'log', value: true },
        { path: `/payload/config/logBase${axis.toUpperCase()}`, baseline: String(sourceScale.base || 10), value: 2 },
        { path: `/payload/config/${axis}Min`, baseline: sourceRange.manual ? domainValue(sourceScale, sourceRange.min) : null, value: 1 },
        { path: `/payload/config/${axis}Max`, baseline: sourceRange.manual ? domainValue(sourceScale, sourceRange.max) : null, value: 64 },
        { path: `/payload/config/axis/tickStart/${axis}`, baseline: sourceRange.manual ? domainValue(sourceScale, sourceRange.tickStart) : null, value: 1 }
      );
    }
    const patched = codec.patchAxisNumericFields(binary, edits, { component: 'scatter' });
    const after = reader.parseOuter(patched.after);
    const afterScales = reader.extractAxisScales(after);
    expect(afterScales.x).toMatchObject({ type: 'log', base: 2 });
    expect(afterScales.primaryY).toMatchObject({ type: 'log', base: 2 });
    const afterRanges = reader.extractAxisRanges(after);
    for (const scaleKey of ['x', 'primaryY']) {
      expect(afterRanges[scaleKey].manual).toBe(true);
      expect(afterRanges[scaleKey].min).toBeCloseTo(0, 7);
      expect(afterRanges[scaleKey].max).toBeCloseTo(6, 7);
    }
  });

  test('blocks log conversion when untouched manual bounds include nonpositive values', async () => {
    const zip = await JSZip.loadAsync(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'paired', 'figure-PNAS.prism')));
    const graphId = '65715B38-83A7-480C-9DC1-8AA4DF21E61C';
    const binary = new Uint8Array(await zip.file(`graphs/${graphId}/data.bin`).async('uint8array'));
    const reader = window.Shared.prismBinary;
    const scales = reader.extractAxisScales(reader.parseOuter(binary));
    const edits = ['x', 'y'].map(axis => ({
      path: `/payload/config/log${axis.toUpperCase()}`,
      baseline: scales[axis === 'x' ? 'x' : 'primaryY'].type === 'log', value: true
    }));
    expect(() => window.Shared.prismCodec.patchAxisNumericFields(binary, edits, { component: 'scatter' }))
      .toThrow('Prism logarithmic range value must be positive and representable.');
  });

  test.each([
    { file: fixturePath, points: 1, encodedValue: 12 },
    { file: twoPointReferencePath, points: 2, encodedValue: 18 },
    { file: threePointReferencePath, points: 3, encodedValue: 24 }
  ])('reads Prism-authored $points pt axis thickness from all mirrored fields', async ({ file, points, encodedValue }) => {
    const zip = await JSZip.loadAsync(fs.readFileSync(file), { checkCRC32: true });
    const document = await readJson(zip, 'document.json');
    const graphId = String(document.sheets.graphs[0]);
    const binary = new Uint8Array(await zip.file(`graphs/${graphId}/data.bin`).async('uint8array'));
    const reader = window.Shared.prismBinary;
    const parsed = reader.parseOuter(binary);

    expect(reader.extractAxisThickness(parsed)).toEqual({ encodedValue, points });
    expect(reader.locateAxisThicknessRecords(parsed).records).toHaveLength(2);
  });

  test('no-change preflight returns the exact original bytes', async () => {
    const item = await makeBinding(sourceBytes);
    const descriptor = {
      baselineHash: await window.Shared.prismDocument.sha256(sourceBytes)
    };
    const result = await window.Shared.prismWriter.preflight({
      sourceBytes,
      descriptor,
      bindings: [{ tab: { id: 'box-a', title: item.metadata.title, type: 'box', payload: item.payload, layout: item.layout, uiState: null }, binding: item.binding }]
    });

    expect(result).toMatchObject({ available: true, status: 'no-change',
      plan: {
        schemaVersion: 1, sourceFormat: 'prism', conflicts: [], changes: [],
        patchOperations: [], invalidatedAnalyses: [], untouchedMemberHashes: [],
        parserSchemaVersion: 1,
        cacheKey: { sourceHash: expect.any(String), parserSchemaVersion: 1,
          serializerProfile: expect.any(String) }
      }
    });
    expect(result.plan.sourceHash).toBe(await window.Shared.prismDocument.sha256(sourceBytes));
    expect(result.candidateBytes).toEqual(sourceBytes);
  });

  test('reuses the immutable native source index for the same source fingerprint', async () => {
    const item = await makeBinding(sourceBytes);
    const sourceHash = await window.Shared.prismDocument.sha256(sourceBytes);
    const options = {
      sourceBytes,
      descriptor: { baselineHash: sourceHash },
      bindings: [{
        tab: { id: 'box-cache-a', title: item.metadata.title, type: 'box', payload: item.payload,
          layout: item.layout, uiState: null },
        binding: item.binding
      }]
    };
    const buildsBefore = window.Shared.prismWriter.getSourceIndexCacheStats().sourceIndexBuilds;

    const first = await window.Shared.prismWriter.preflight(options);
    const second = await window.Shared.prismWriter.preflight(options);

    expect(first.status).toBe('no-change');
    expect(second.status).toBe('no-change');
    expect(window.Shared.prismWriter.getSourceIndexCacheStats().sourceIndexBuilds - buildsBefore).toBe(1);
    expect(first.plan.sourceHash).toBe(sourceHash);
    expect(second.plan.sourceHash).toBe(sourceHash);
  });

  test('selects the changed owner by runtime tab ID in a multi-graph snapshot', async () => {
    const zip = await JSZip.loadAsync(sourceBytes);
    const document = await readJson(zip, 'document.json');
    const graphId = document.sheets.graphs[0];
    const siblingId = 'GraphitixSiblingGraph';
    const graph = await readJson(zip, `graphs/${graphId}/sheet.json`);
    zip.file(`graphs/${siblingId}/sheet.json`, JSON.stringify({ ...graph, uid: siblingId }));
    zip.file(`graphs/${siblingId}/data.bin`, await zip.file(`graphs/${graphId}/data.bin`).async('uint8array'));
    document.sheets.graphs.push(siblingId);
    zip.file('document.json', JSON.stringify(document));
    const multiGraphBytes = await zip.generateAsync({ type: 'uint8array' });
    const item = await makeBinding(multiGraphBytes);
    const sibling = await makeBinding(multiGraphBytes, { graphId: siblingId });
    const changedPayload = JSON.parse(JSON.stringify(item.payload));
    changedPayload.config.axis.strokeWidth = graphitixPixels(3);
    const snapshot = payload => ({ title: item.metadata.title, type: 'box', payload,
      layout: item.layout, uiState: null });
    const bindings = [
      { tab: { ...snapshot(item.payload), runtimeTabId: 'tab-a' },
        binding: sibling.binding },
      { tab: { ...snapshot(changedPayload), runtimeTabId: 'tab-b' }, binding: item.binding }
    ];
    const options = { sourceBytes: multiGraphBytes, descriptor: { baselineHash: await window.Shared.prismDocument.sha256(multiGraphBytes) }, bindings };
    const result = await window.Shared.prismWriter.preflight(options);
    expect(result).toMatchObject({ available: true, status: 'candidate', patches: [{ graphId: item.binding.graphId, points: 3 }] });

    bindings[1].tab.runtimeTabId = 'tab-a';
    expect(await window.Shared.prismWriter.preflight(options)).toMatchObject({ available: false });
  });

  test('an unchanged projection without axes is preserved, while its unsupported edit is blocked', async () => {
    const item = await makeBinding(sourceBytes);
    const payload = { type: 'pie', data: [['A', 2]], config: { fill: '#000000' } };
    const layout = {};
    const metadata = { title: 'Read-only view', type: 'pie', uiState: null };
    const proof = await window.Shared.prismDocument.createSavebackProof(payload, layout, metadata);
    expect(proof).toMatchObject({ schemaVersion: 7, axisThicknessSupported: false });
    const options = {
      sourceBytes,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(sourceBytes) },
      bindings: [{ tab: { id: 'readonly', ...metadata, payload, layout },
        binding: { ...item.binding, component: 'pie', savebackProof: proof } }]
    };
    const unchanged = await window.Shared.prismWriter.preflight(options);
    expect(unchanged).toMatchObject({ available: true, status: 'no-change' });
    expect(unchanged.candidateBytes).toEqual(sourceBytes);

    payload.config.fill = '#ff0000';
    const edited = await window.Shared.prismWriter.preflight(options);
    expect(edited.available).toBe(false);
    expect(edited.changes[0].paths).toContain('/payload/config/fill');
  });

  test('preflight validates each archive once and preserves the exact original for a no-op',async()=>{
    const item=await makeBinding(sourceBytes);
    const doc=window.Shared.prismDocument,writer=window.Shared.prismWriter;
    const original=sourceBytes.slice();
    const options={sourceBytes,descriptor:{baselineHash:await doc.sha256(sourceBytes)},
      bindings:[{tab:{id:'box-archive-validation',title:item.metadata.title,type:'box',
        payload:item.payload,layout:item.layout,uiState:null},binding:item.binding}]};
    const spy=jest.spyOn(JSZip,'loadAsync');
    try{
      const noChange=await writer.preflight(options);
      expect(noChange).toMatchObject({available:true,status:'no-change'});
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.calls[0][1]).toMatchObject({checkCRC32:true,createFolders:false});
      expect(noChange.candidateBytes).toEqual(original);
      spy.mockClear();
      item.payload.config.axis.strokeWidth=graphitixPixels(3);
      const candidate=await writer.preflight(options);
      expect(candidate).toMatchObject({available:true,status:'candidate'});
      expect(spy).toHaveBeenCalledTimes(2);
      expect(spy.mock.calls.every(([,opts])=>opts.checkCRC32===true&&opts.createFolders===false)).toBe(true);
      expect(sourceBytes).toEqual(original);
      const output=await JSZip.loadAsync(candidate.candidateBytes,{checkCRC32:true});
      const names=z=>Object.keys(z.files).filter(n=>!z.files[n].dir).sort();
      expect(names(output)).toEqual(names(item.zip));
      const changed=new Set(candidate.patches.map(p=>p.name));
      for(const name of names(output).filter(n=>!changed.has(n))){
        expect((await output.file(name).async('nodebuffer')).equals(await item.zip.file(name).async('nodebuffer'))).toBe(true);
      }
    }finally{spy.mockRestore();}
  });

  test('extrapolates the Prism axis-width equation for fractional widths', async () => {
    const item = await makeBinding(sourceBytes);
    item.payload.config.axis.strokeWidth = 3.25;
    const result = await window.Shared.prismWriter.preflight({
      sourceBytes,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(sourceBytes) },
      bindings: [{ tab: { id: 'box-a', title: item.metadata.title, type: 'box', payload: item.payload,
        layout: item.layout, uiState: null }, binding: item.binding }]
    });
    if (!result.available) throw new Error(JSON.stringify(result));

    expect(result).toMatchObject({ available: true, status: 'candidate' });
    const requestedPoints = (3.25 - 0.9592) / 0.9576;
    const storedPoints = Math.fround((requestedPoints + 1) * 6) / 6 - 1;
    expect(result.patches[0].points).toBeCloseTo(storedPoints, 10);
    const parsed = window.Shared.prismBinary.parseOuter(
      await JSZip.loadAsync(result.candidateBytes).then(async zip =>
        new Uint8Array(await zip.file(result.patches[0].name).async('uint8array')))
    );
    expect(window.Shared.prismBinary.extractAxisThickness(parsed).points)
      .toBeCloseTo((3.25 - 0.9592) / 0.9576, 5);
  });

  test.each([1.5, 1.438, 2])('writes native axis thickness for toolbar width %s px', async width => {
    const item = await makeBinding(sourceBytes);
    item.payload.config.axis.strokeWidth = width;
    const result = await window.Shared.prismWriter.preflight({
      sourceBytes,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(sourceBytes) },
      bindings: [{ tab: { id: 'box-axis-width', title: item.metadata.title, type: 'box',
        payload: item.payload, layout: item.layout, uiState: null }, binding: item.binding }]
    });
    expect(result).toMatchObject({ available: true, status: 'candidate' });
    const expected = (width - 0.9592) / 0.9576;
    expect(result.patches[0].points).toBeCloseTo(expected, 5);
  });

  test('reports Prism minimum for an axis width below its native range', async () => {
    const fixture = new Uint8Array(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled', 'individual-baseline.prism')));
    const item = await makeBinding(fixture);
    const options = {
      sourceBytes: fixture,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(fixture) },
      bindings: [{ tab: { id: 'axis-width-minimum', ...item.metadata, payload: item.payload,
        layout: item.layout, uiState: null }, binding: item.binding }]
    };
    expect(item.payload.config.axis.strokeWidth).toBeCloseTo(1.9168, 4);
    await expect(window.Shared.prismWriter.preflight(options)).resolves.toMatchObject({
      available: true, status: 'no-change'
    });
    item.payload.config.axis.strokeWidth = 1;
    const result = await window.Shared.prismWriter.preflight(options);
    expect(result.available).toBe(false);
    expect(result.reason).toContain('at least 1.1986 px (0.25 pt)');
    expect(result.changes[0].guidance).toContain('at least 1.1986 px (0.25 pt)');
  });

  test('the original axis-only proof ignores Graphitix layout edits', async () => {
    const item = await makeBinding(sourceBytes);
    const legacyPayload = JSON.parse(JSON.stringify(item.payload));
    legacyPayload.config.axis.strokeWidth = '__PRISM_AXIS_THICKNESS__';
    const legacy = await makeLegacyFullStateProof(legacyPayload, item.layout, item.metadata, 1);
    const editedLayout = { ...item.layout, svgBox: { style: { width: '417px' }, dataset: { graphWidthPx: '417' } }, workspace: { tableFraction: 0.45 } };
    await expect(window.Shared.prismDocument.compareSavebackProof(legacy, item.payload, editedLayout, item.metadata))
      .resolves.toMatchObject({ valid: true, changedPaths: [] });
  });

  test('Graphitix local viewport edits do not block Prism saveback and are reported local', async () => {
    const item = await makeBinding(sourceBytes);
    const layout = {
      graphView: { mode: 'fit', zoomLevel: 1 },
      svgBox: {
        style: { width: '400px', aspectRatio: '1.25' },
        dataset: {
          cartesianPublicationGeneration: '4', cartesianAxisLengthX: '128',
          cartesianEnvelopeMinX: '0', cartesianEnvelopeMaxX: '221',
          cartesianLockDrive: 'both', cartesianLockRenderedRatio: '1.25',
          cartesianPlotWidth: '128', cartesianUserWidth: '400', graphWidthPx: '300',
          resizerBaseWidth: '400', resizerLastAxis: 'both', resizerRenderedRawStyleScale: '1',
          resizerWidth: '400', svgWidth: '400'
      } },
      workspace: { tableFraction: 0.4 }
    };
    const payload = JSON.parse(JSON.stringify(item.payload));
    payload.layout = { boxGeometry: { graphGeometry: { pointSizing: {
      baseCategorySpanPx: 100, baseValueSpanPx: 200
    } } } };
    const proof = await window.Shared.prismDocument.createSavebackProof(payload, layout, item.metadata);
    layout.svgBox.dataset.cartesianPublicationGeneration = '5';
    layout.svgBox.dataset.cartesianEnvelopeMinX = '-2';
    layout.svgBox.dataset.cartesianEnvelopeMaxX = '222';
    layout.svgBox.dataset.cartesianLockDrive = 'width';
    layout.svgBox.dataset.cartesianLockRenderedRatio = '1.31';
    layout.svgBox.dataset.cartesianPlotWidth = '148.32';
    layout.svgBox.dataset.cartesianUserWidth = '417';
    layout.svgBox.dataset.graphWidthPx = '417';
    layout.svgBox.dataset.graphDefaultWidth = '417';
    layout.svgBox.dataset.graphDefaultHeight = '321';
    layout.svgBox.dataset.graphAspectRatio = '1.3';
    layout.svgBox.dataset.resizerAxisViewportLockAxis = 'x';
    layout.svgBox.dataset.resizerAxisViewportLockUntil = '1760000000000';
    layout.svgBox.dataset.resizerBaseWidth = '417';
    layout.svgBox.dataset.resizerLastAxis = 'x';
    layout.svgBox.dataset.resizerRenderedRawStyleScale = '1.04';
    layout.svgBox.dataset.resizerWidth = '417';
    layout.svgBox.dataset.svgWidth = '417';
    layout.svgBox.style.width = '417px';
    layout.svgBox.style.aspectRatio = '1.3';
    layout.workspace.tableFraction = 0.45;
    layout.graphView.mode = 'manual';
    layout.graphView.zoomLevel = 0.8;
    layout.svgBox.dataset.resizerZoom = '0.8';
    layout.svgBox.dataset.resizerZoomLevel = '0.8';
    await expect(window.Shared.prismDocument.compareSavebackProof(proof, payload, layout, item.metadata))
      .resolves.toMatchObject({ valid: true, changedPaths: [], numericPaths: [],
        savePolicy: 'no-native-change-with-local-differences',
        localPaths: expect.arrayContaining(['/layout/workspace/tableFraction', '/layout/graphView/mode', '/layout/graphView/zoomLevel']),
        derivedPaths: expect.arrayContaining(['/layout/svgBox/dataset/resizerZoom', '/layout/svgBox/dataset/resizerZoomLevel']) });
    item.binding.savebackProof = proof;
    const result = await window.Shared.prismWriter.preflight({
      sourceBytes,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(sourceBytes) },
      bindings: [{ tab: { id: 'local-layout', title: item.metadata.title, type: 'box', payload,
        layout, uiState: null }, binding: item.binding }]
    });
    expect(result).toMatchObject({ available: true, status: 'no-change',
      savePolicy: 'no-native-change-with-local-differences' });
    expect(result.stateChanges).toEqual(expect.arrayContaining([expect.objectContaining({
      reason: 'graphitix-local-differences', localPaths: expect.arrayContaining(['/layout/workspace/tableFraction'])
    })]));
    layout.svgBox.dataset.cartesianAxisLengthX = '148.32';
    await expect(window.Shared.prismDocument.compareSavebackProof(proof, payload, layout, item.metadata))
      .resolves.toMatchObject({
        valid: true,
        changedPaths: ['/layout/svgBox/dataset/cartesianAxisLengthX'],
        numericPaths: ['/layout/svgBox/dataset/cartesianAxisLengthX'],
        unrelatedPaths: []
      });
    layout.svgBox.dataset.userPreferredAspectRatio = '1.4';
    await expect(window.Shared.prismDocument.compareSavebackProof(proof, payload, layout, item.metadata))
      .resolves.toMatchObject({ valid: true, changedPaths: ['/layout/svgBox/dataset/cartesianAxisLengthX'] });
    delete layout.svgBox.dataset.userPreferredAspectRatio;
    payload.config.colors = ['#ff0000'];
    await expect(window.Shared.prismDocument.compareSavebackProof(proof, payload, layout, item.metadata))
      .resolves.toMatchObject({ valid: true, stylePaths: ['/payload/config/colors'], unrelatedPaths: [] });
  });

  test('meaningful graphical layout edits block original Prism saveback', async () => {
    const item = await makeBinding(sourceBytes);
    const payload = JSON.parse(JSON.stringify(item.payload));
    const proof = await window.Shared.prismDocument.createSavebackProof(payload, item.layout, item.metadata);
    payload.config.fontStyles = { graphTitle: { fill: '#ff0000', textAlign: 'left' } };
    payload.config.labelPositions = { graphTitle: { x: 0.2, y: 0.3 } };
    item.binding.savebackProof = proof;
    const compared = await window.Shared.prismDocument.compareSavebackProof(
      proof, payload, item.layout, item.metadata
    );
    expect(compared).toMatchObject({ valid: false, savePolicy: 'blocked-unsupported' });
    expect(compared.unrelatedPaths).toEqual(expect.arrayContaining([
      '/payload/config/fontStyles/graphTitle/textAlign',
      '/payload/config/labelPositions/graphTitle/x'
    ]));
    const result = await window.Shared.prismWriter.preflight({
      sourceBytes,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(sourceBytes) },
      bindings: [{ tab: { id: 'meaningful-layout', title: item.metadata.title, type: 'box', payload,
        layout: item.layout, uiState: null }, binding: item.binding }]
    });
    expect(result).toMatchObject({ available: false, savePolicy: 'blocked-unsupported' });
    expect(result.changes).toEqual(expect.arrayContaining([expect.objectContaining({
      reason: 'unsupported-source-state-changed'
    })]));
  });

  test('rendered theme marker in old proof is not an edit to canonical appearance', async () => {
    const item = await makeBinding(sourceBytes);
    const payload = JSON.parse(JSON.stringify(item.payload));
    const layout = { svgBox: { dataset: { colorScheme: 'grayscale' } } };
    const proof = await window.Shared.prismDocument.createSavebackProof(payload, layout, item.metadata);
    delete layout.svgBox.dataset.colorScheme;
    const comparison = await window.Shared.prismDocument.compareSavebackProof(proof, payload, layout, item.metadata);
    expect(comparison).toMatchObject({ valid: true, changedPaths: [], unrelatedPaths: [] });
    expect(comparison.derivedPaths).toContain('/layout/svgBox/dataset/colorScheme');
    payload.config.colorScheme = 'normal-dark';
    const changed = await window.Shared.prismDocument.compareSavebackProof(proof, payload, layout, item.metadata);
    expect(changed.allChangedPaths).toContain('/payload/config/colorScheme');
    expect(changed.derivedPaths).not.toContain('/payload/config/colorScheme');
  });

  test('schema 7 permits native edits while preserving independent local changes', async () => {
    const item = await makeBinding(sourceBytes);
    const layout = { svgBox: { style: { height: '260px' }, dataset: {
      graphHeightPx: '260', cartesianAxisYFixed: '40', cartesianAxisLengthY: '220'
    } } };
    const metadata = { ...item.metadata, uiState: { toolbarActiveSection: 'general',
      toolbarManualSection: 'general', component: { table: { filter: 'original', tabId: 'workspace-2' } } } };
    const proof = await window.Shared.prismDocument.createSavebackProof(item.payload, layout, metadata);
    metadata.uiState.component.table.tabId = 'workspace-4';
    metadata.uiState.toolbarActiveSection = 'format';
    metadata.uiState.toolbarManualSection = 'format';
    metadata.uiState.component.table.selection = { from: { row: 4, col: 1 } };
    layout.svgBox.style.height = '275px';
    layout.svgBox.dataset.graphHeightPx = '275';
    layout.svgBox.dataset.cartesianAxisYFixed = '55';
    layout.svgBox.dataset.graphViewportStableRenderedHeight = '275';
    await expect(window.Shared.prismDocument.compareSavebackProof(proof, item.payload, layout, metadata))
      .resolves.toMatchObject({ valid: true, localPaths: [], derivedPaths: expect.arrayContaining([
        '/metadata/uiState/toolbarActiveSection', '/metadata/uiState/toolbarManualSection',
        '/metadata/uiState/component/table/tabId',
        '/metadata/uiState/component/table/selection/from/row', '/layout/svgBox/style/height',
        '/layout/svgBox/dataset/graphHeightPx', '/layout/svgBox/dataset/cartesianAxisYFixed',
        '/layout/svgBox/dataset/graphViewportStableRenderedHeight'
      ]) });
    proof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
    const payload = JSON.parse(JSON.stringify(item.payload));
    payload.config.axis.strokeWidth = graphitixPixels(item.points + 1);
    const options = {
      sourceBytes, descriptor: { baselineHash: await window.Shared.prismDocument.sha256(sourceBytes) },
      bindings: [{ tab: { id: 'toolbar-owner', title: metadata.title, type: 'box', payload,
        layout, uiState: metadata.uiState }, binding: { ...item.binding, savebackProof: proof } }]
    };
    const candidate = await window.Shared.prismWriter.preflight(options);
    expect(candidate.available).toBe(true);
    expect(candidate.plan.conflicts).toEqual([]);
    metadata.uiState.component.table.filter = 'changed';
    await expect(window.Shared.prismDocument.compareSavebackProof(proof, item.payload, layout, metadata))
      .resolves.toMatchObject({ valid: true, changedPaths: [],
        localPaths: ['/metadata/uiState/component/table/filter'] });
    const combined = await window.Shared.prismWriter.preflight(options);
    expect(combined.available).toBe(true);
    expect(combined.savePolicy).toBe('native-save-with-local-differences');
    expect(combined.plan.conflicts).toEqual([]);
    expect(combined.stateChanges).toEqual(expect.arrayContaining([expect.objectContaining({
      reason: 'graphitix-local-differences',
      localPaths: ['/metadata/uiState/component/table/filter']
    })]));
  });

  test.each([['scatter', 'labelStyles'], ['line', 'seriesStyles']])(
    '%s fit-curve membership remains native-meaningful and blocks mixed saveback edits',
    async (component, field) => {
      const fixture = new Uint8Array(fs.readFileSync(lineConnectionFixturePath));
      const item = await makeBinding(fixture);
      item.binding.component = item.metadata.type = item.payload.type = component;
      item.payload.config[field] = {
        'group:0': { fitCurveVisible: false },
        'group:1': { fill: '#008000' }
      };
      const api = window.Shared.prismDocument;
      const proof = await api.createSavebackProof(item.payload, item.layout, item.metadata);
      proof.prismGraphBinaryHash = await api.sha256(item.graphBinary);
      item.binding.savebackProof = proof;
      const membershipPath = '/payload/config/' + field + '/group:0/fitCurveVisible';
      const otherPath = '/payload/config/' + field + '/group:1/fitCurveVisible';
      const axisPath = '/payload/config/axis/strokeWidth';
      const variants = [
        [membershipPath, payload => { delete payload.config[field]['group:0'].fitCurveVisible; }],
        [membershipPath, payload => { payload.config[field]['group:0'].fitCurveVisible = true; }],
        [otherPath, payload => { payload.config[field]['group:1'].fitCurveVisible = false; }]
      ];
      await expect(api.compareSavebackProof(proof, item.payload, item.layout, item.metadata))
        .resolves.toMatchObject({ valid: true, changedPaths: [] });
      for (const [changedPath, edit] of variants) {
        const payload = JSON.parse(JSON.stringify(item.payload));
        payload.config.axis.strokeWidth = graphitixPixels(item.points + 1);
        edit(payload);
        const comparison = await api.compareSavebackProof(proof, payload, item.layout, item.metadata);
        expect(comparison).toMatchObject({
          valid: false, savePolicy: 'blocked-unsupported',
          numericPaths: [axisPath], unrelatedPaths: [changedPath],
          pathDispositions: expect.arrayContaining([expect.objectContaining({
            path: changedPath, kind: 'native-meaningful-unwritable'
          })])
        });
        expect(comparison.localPaths).not.toContain(changedPath);
        const candidate = await window.Shared.prismWriter.preflight({
          sourceBytes: fixture,
          descriptor: { baselineHash: await api.sha256(fixture) },
          bindings: [{ tab: { id: 'fit-membership-owner', title: item.metadata.title,
            type: component, payload, layout: item.layout, uiState: null }, binding: item.binding }]
        });
        expect(candidate).toMatchObject({ available: false, savePolicy: 'blocked-unsupported' });
        expect(candidate.changes).toEqual(expect.arrayContaining([expect.objectContaining({
          reason: 'unsupported-source-state-changed', paths: expect.arrayContaining([changedPath])
        })]));
        expect(candidate.candidateBytes).toBeUndefined();
      }
    });

  test('capturing an empty grid selection preserves raw data equivalence but protects edited values', async () => {
    const item = await makeBinding(sourceBytes);
    item.payload.data = [['A', 1], ['B', 2], []];
    const proof = await window.Shared.prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
    const captured = JSON.parse(JSON.stringify(item.payload));
    captured.data = [['A', 1], ['B', 2], ['', '']];
    const uiState = { component: { table: { selection: { from: { row: 9, col: 2 } },
      columnWidths: { c12: 75 } } } };
    await expect(window.Shared.prismDocument.compareSavebackProof(proof, captured, item.layout,
      { ...item.metadata, uiState })).resolves.toMatchObject({ valid: true, changedPaths: [] });
    captured.data[1][1] = 9;
    await expect(window.Shared.prismDocument.compareSavebackProof(proof, captured, item.layout,
      { ...item.metadata, uiState })).resolves.toMatchObject({
      valid: true, dataPaths: ['/payload/data'], unrelatedPaths: []
    });
  });

  test('decoded Box fill colors update Prism plot colors and preserve unrelated graph bytes', async () => {
    const item = await makeBinding(sourceBytes);
    const reader = window.Shared.prismBinary;
    const fields = reader.locateSeriesStyleFields(reader.parseOuter(item.graphBinary));
    expect(fields).toBeTruthy();
    const colors = Object.keys(fields).sort((a, b) => Number(a) - Number(b))
      .map(index => fields[index].fillColor.color.hex);
    const borderColors = Object.keys(fields).sort((a, b) => Number(a) - Number(b))
      .map(index => fields[index].borderColor.color.hex);
    const borderPixels = Object.keys(fields).sort((a, b) => Number(a) - Number(b))
      .map(index => fields[index].borderThickness.points === 0 ? 0
        : 0.9576 * fields[index].borderThickness.points + 0.9592);
    const shapeStyles = Object.fromEntries(colors.map((fill, index) => [index, {
      fill, borderColor: borderColors[index], thickness: borderPixels[index]
    }]));
    const summaryStyles = Object.fromEntries(borderColors.map((color, index) => [index, {
      color, thickness: borderPixels[index]
    }]));
    item.payload.config.graphType = 'box';
    item.payload.config.colors = colors.slice();
    item.payload.config.borderColors = borderColors.slice();
    item.payload.config.shapeStyles = shapeStyles;
    item.payload.config.summaryStyles = summaryStyles;
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(
      item.payload, item.layout, item.metadata
    );
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
    item.payload.config.colors[2] = '#ff0000';
    item.payload.config.shapeStyles[2].fill = '#ff0000';
    item.payload.config.borderColors[2] = '#0000ff';
    item.payload.config.shapeStyles[2].borderColor = '#0000ff';
    item.payload.config.shapeStyles[2].thickness = 3.25;
    item.payload.config.summaryStyles[2].color = '#0000ff';
    item.payload.config.summaryStyles[2].thickness = 3.25;
    const result = await window.Shared.prismWriter.preflight({
      sourceBytes,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(sourceBytes) },
      bindings: [{ tab: { id: 'box-color', title: item.metadata.title, type: 'box',
        payload: item.payload, layout: item.layout, uiState: null }, binding: item.binding }]
    });
    if (!result.available) throw new Error(JSON.stringify(result));
    expect(result).toMatchObject({ available: true, status: 'candidate' });
    const patched = result.patches[0].after;
    const patchedFields = reader.locateSeriesStyleFields(reader.parseOuter(patched));
    expect(patchedFields[2].fillColor.color.hex).toBe('#ff0000');
    expect(patchedFields[2].borderColor.color.hex).toBe('#0000ff');
    const imported = await reader.inspect(patched, async bytes => pako.inflate(bytes));
    const plotColors = key => imported.colors.rawNamedColors
      .filter(item => item.key === `PCFF_Plot::${key}`).map(item => item.rgba);
    expect(plotColors('fillcolor')).toEqual([
      [0, 0, 0, 128], [160, 160, 164, 255], [255, 0, 0, 255]
    ]);
    expect(plotColors('patterncolor')).toEqual([
      [255, 255, 255, 0], [255, 255, 255, 0], [255, 0, 0, 255]
    ]);
    expect(plotColors('BarBoxBordercolor')).toEqual([
      [0, 0, 0, 255], [0, 0, 0, 255], [0, 0, 255, 255]
    ]);
    expect(plotColors('bordercolor')).toEqual([
      [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 255, 0]
    ]);
    expect(plotColors('errorcolor')).toEqual([
      [0, 0, 0, 255], [0, 0, 0, 255], [0, 0, 255, 255]
    ]);
    const patchedPixels = 0.9576 * patchedFields[2].borderThickness.points + 0.9592;
    expect(patchedPixels).toBeCloseTo(3.25, 2);
    expect(result.patches[0].ranges).toEqual(expect.arrayContaining([
      { offset: fields[2].fillColor.offset, length: 4 },
      { offset: fields[2].borderColor.offset, length: 4 },
      { offset: fields[2].borderThickness.offset, length: 4 }
    ]));
  });

  test('rejects style edits without a source dataset identity', async () => {
    const item = await makeBinding(sourceBytes);
    expect(() => window.Shared.prismCodec.patchGraphStyleFields(item.graphBinary, [{
      path: '/payload/config/colors/0', value: '#ff0000', baseline: '#808080'
    }], { component: 'scatter' })).toThrow(/identity is ambiguous/);
  });

  test.each([1, 19, 20])('background edits preserve independent ink for native preset %i', async code => {
    const item = await makeBinding(sourceBytes);
    const reader = window.Shared.prismBinary;
    const codec = window.Shared.prismCodec;
    const raw = codec.patchSeriesFillPattern(item.graphBinary, 2, code).after;
    const fields = bytes => {
      const outer = reader.parseOuter(bytes);
      const frame = reader.extractZvalFrame(outer);
      const properties = pako.inflate(frame.payload);
      return reader.locateSeriesPlotColorFields(outer, reader.parsePropertyTree(properties), properties);
    };
    const before = fields(raw)[2].colors;
    const changed = codec.patchGraphStyleFields(raw, [{ path: '/payload/config/colors/2',
      baseline: before.fillcolor.color.hex, value: '#008000' }], { component: 'box', graphType: 'box' });
    const after = fields(changed.after)[2].colors;
    expect(after.fillcolor.color.hex).toBe('#008000');
    expect(after.patterncolor.color.rgba).toEqual(code === 20
      ? after.fillcolor.color.rgba : before.patterncolor.color.rgba);
  });

  test('repairs stale Prism color mirrors when recoloring a prior raw-only Box export', async () => {
    const item = await makeBinding(sourceBytes);
    const reader = window.Shared.prismBinary;
    const options = { component: 'box', graphType: 'box' };
    const original = reader.locateSeriesStyleFields(reader.parseOuter(item.graphBinary));
    const baseline = original[2].fillColor.color.hex;

    // An earlier Graphitix export changed the legacy style record but left the
    // Prism plot-property copies untouched. Prism still displays the gray fill.
    const partialRed = legacyColorEdit(item.graphBinary, 2, [255, 0, 0, 255]);
    expect(reader.locateSeriesStyleFields(reader.parseOuter(partialRed))[2].fillColor.color.hex)
      .toBe('#ff0000');

    // Recolor it green. The writer must accept the internally consistent old
    // typed copies and bring every mirrored Prism record up to date.
    const green = window.Shared.prismCodec.patchGraphStyleFields(partialRed, [{
      path: '/payload/config/colors/2', value: '#008000', baseline
    }], options);
    const outer = reader.parseOuter(green.after);
    const frame = reader.extractZvalFrame(outer);
    const properties = pako.inflate(frame.payload);
    const tree = reader.parsePropertyTree(properties);
    const fields = reader.locateSeriesPlotColorFields(outer, tree, properties);
    expect(reader.locateSeriesStyleFields(outer)[2].fillColor.color.hex).toBe('#008000');
    expect(fields[2].colors.fillcolor.color.hex).toBe('#008000');
    expect(fields[2].colors.patterncolor.color.hex).toBe('#008000');
    expect(fields[0].colors.fillcolor.color.hex).toBe('#000000');
    expect(fields[1].colors.fillcolor.color.hex).toBe('#a0a0a4');
  });

  test('Prism Save can recolor a Box imported from an older raw-only color export', async () => {
    const original = await makeBinding(sourceBytes);
    const priorRedExport = legacyColorEdit(original.graphBinary, 2, [255, 0, 0, 255]);
    original.zip.file(`graphs/${original.binding.graphId}/data.bin`, priorRedExport);
    const partialSource = new Uint8Array(await original.zip.generateAsync({
      type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 }
    }));
    const item = await makeBinding(partialSource);
    const reader = window.Shared.prismBinary;
    const fields = reader.locateSeriesStyleFields(reader.parseOuter(item.graphBinary));
    const indexes = Object.keys(fields).sort((left, right) => Number(left) - Number(right));
    const colors = indexes.map(index => fields[index].fillColor.color.hex);
    const borders = indexes.map(index => fields[index].borderColor.color.hex);
    item.payload.config.graphType = 'box';
    item.payload.config.colors = colors;
    item.payload.config.borderColors = borders;
    item.payload.config.shapeStyles = Object.fromEntries(indexes.map((index, position) => [index, {
      fill: colors[position], borderColor: borders[position]
    }]));
    // Graphitix imported the typed Prism copy as its shape-style baseline,
    // although the editable Prism fill record contains the raw-only red edit.
    item.payload.config.shapeStyles[2].fill = '#808080';
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(
      item.payload, item.layout, item.metadata
    );
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
    item.payload.config.shapeStyles[2].fill = '#008000';

    const result = await window.Shared.prismWriter.preflight({
      sourceBytes: partialSource,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(partialSource) },
      bindings: [{ tab: { id: 'box-recolor', title: item.metadata.title, type: 'box',
        payload: item.payload, layout: item.layout, uiState: null }, binding: item.binding }]
    });
    if (!result.available) throw new Error(JSON.stringify(result));
    expect(result.status).toBe('candidate');
    const patch = result.patches.find(candidate => candidate.name === `graphs/${item.binding.graphId}/data.bin`);
    const outer = reader.parseOuter(patch.after);
    const raw = reader.locateSeriesStyleFields(outer);
    const frame = reader.extractZvalFrame(outer);
    const properties = pako.inflate(frame.payload);
    const tree = reader.parsePropertyTree(properties);
    const typed = reader.locateSeriesPlotColorFields(outer, tree, properties);
    expect(raw[2].fillColor.color.hex).toBe('#008000');
    expect(typed[2].colors.fillcolor.color.hex).toBe('#008000');
    expect(typed[2].colors.patterncolor.color.hex).toBe('#008000');
  });

  test('repairs consistent stale Prism border mirrors after a raw-only Box export', async () => {
    const item = await makeBinding(sourceBytes);
    const reader = window.Shared.prismBinary;
    const options = { component: 'box', graphType: 'box' };
    const original = reader.locateSeriesStyleFields(reader.parseOuter(item.graphBinary));
    const baseline = original[2].borderColor.color.hex;
    const partialRed = legacyColorEdit(item.graphBinary, 2, [255, 0, 0, 255], 'borderColor');
    const green = window.Shared.prismCodec.patchGraphStyleFields(partialRed, [{
      path: '/payload/config/borderColors/2', value: '#008000', baseline
    }], options);
    const outer = reader.parseOuter(green.after);
    const frame = reader.extractZvalFrame(outer);
    const properties = pako.inflate(frame.payload);
    const tree = reader.parsePropertyTree(properties);
    const fields = reader.locateSeriesPlotColorFields(outer, tree, properties);
    expect(reader.locateSeriesStyleFields(outer)[2].borderColor.color.hex).toBe('#008000');
    expect(fields[2].colors.BarBoxBordercolor.color.hex).toBe('#008000');
    expect(fields[2].colors.errorcolor.color.hex).toBe('#008000');
    expect(fields[2].colors.bordercolor.color.hex).toBe('#008000');
    expect(fields[2].colors.bordercolor.color.rgba[3]).toBe(0);
  });

  test('allows a summary edit after Graphitix calculates statistics while protecting analysis settings', async () => {
    const payload = { type: 'box', config: { individualSummary: 'none', stats: { test: 'parametric' } } };
    const document = window.Shared.prismDocument;
    const proof = await document.createSavebackProof(payload, {}, { type: 'box' });
    payload.config.individualSummary = 'mean-sd';
    payload.config.stats.tableModel = { rows: [[{ text: '0.03' }]] };
    payload.config.stats.report = { estimates: [{ value: 1.2 }] };
    payload.config.stats.lastRunVersion = 3;
    await expect(document.compareSavebackProof(proof, payload, {}, { type: 'box' }))
      .resolves.toMatchObject({ valid: true, changedPaths: ['/payload/config/individualSummary'] });
    payload.config.stats.test = 'nonparametric';
    await expect(document.compareSavebackProof(proof, payload, {}, { type: 'box' }))
      .resolves.toMatchObject({ valid: false, unrelatedPaths: ['/payload/config/stats/test'] });
  });

  test('upgrades the real Box payload path from an older full-state proof', async () => {
    const item = await makeBinding(sourceBytes);
    const payload = JSON.parse(JSON.stringify(item.payload));
    const layout = JSON.parse(JSON.stringify(item.layout));
    const legacyProof = await makeLegacyFullStateProof(payload, layout, item.metadata);

    await expect(window.Shared.prismDocument.compareSavebackProof(
      legacyProof, payload, layout, item.metadata
    )).resolves.toMatchObject({ valid: true, legacyAxisThicknessBaseline: true, changedPaths: [] });

    layout.svgBox = { style: { width: '417px' }, dataset: { graphWidthPx: '417' } };
    layout.workspace = { tableFraction: 0.45 };
    await expect(window.Shared.prismDocument.compareSavebackProof(
      legacyProof, payload, layout, item.metadata
    )).resolves.toMatchObject({ valid: true, legacyAxisThicknessBaseline: true, changedPaths: [] });

    payload.config.axis.strokeWidth = graphitixPixels(3);
    await expect(window.Shared.prismDocument.compareSavebackProof(
      legacyProof, payload, layout, item.metadata
    )).resolves.toMatchObject({ valid: true, legacyAxisThicknessBaseline: true,
      changedPaths: ['/payload/config/axis/strokeWidth'] });

    payload.data[0][0] = 'Changed';
    await expect(window.Shared.prismDocument.compareSavebackProof(
      legacyProof, payload, layout, item.metadata
    )).resolves.toMatchObject({ valid: false, unrelatedPaths: ['/payload/data'] });
  });

  test('writes the certified thickness using a legacy Box baseline and retained Prism bytes', async () => {
    const item = await makeBinding(sourceBytes);
    item.binding.savebackProof = await makeLegacyFullStateProof(
      item.payload, item.layout, item.metadata
    );
    const options = {
      sourceBytes,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(sourceBytes) },
      bindings: [{ tab: { id: 'box-a', title: item.metadata.title, type: 'box',
        payload: item.payload, layout: item.layout, uiState: null }, binding: item.binding }]
    };
    const unchanged = await window.Shared.prismWriter.preflight(options);
    expect(unchanged).toMatchObject({ available: true, status: 'no-change' });

    item.payload.config.axis.strokeWidth = graphitixPixels(3);
    const changed = await window.Shared.prismWriter.preflight(options);
    expect(changed).toMatchObject({ available: true, status: 'candidate' });
    expect(changed.patches).toMatchObject([{ points: 3, graphId: item.binding.graphId }]);
  });

  test('upgrades the broken schema-4 proof after confirming all other Box state is unchanged', async () => {
    const item = await makeBinding(sourceBytes);
    item.binding.savebackProof = await makeLegacyFullStateProof(
      item.payload, item.layout, item.metadata, 4
    );
    const options = {
      sourceBytes,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(sourceBytes) },
      bindings: [{ tab: { id: 'box-a', title: item.metadata.title, type: 'box',
        payload: item.payload, layout: item.layout, uiState: null }, binding: item.binding }]
    };
    expect(await window.Shared.prismWriter.preflight(options)).toMatchObject({ available: true, status: 'no-change' });

    item.payload.config.axis.strokeWidth = graphitixPixels(3);
    expect(await window.Shared.prismWriter.preflight(options)).toMatchObject({
      available: true, status: 'candidate', patches: [{ points: 3, graphId: item.binding.graphId }]
    });
  });

  test('archive owner rebinding is neutral while user values, filters, and titles remain protected', async () => {
    const item = await makeBinding(sourceBytes);
    item.payload.data = [['workspace-2']];
    const layout = { ...item.layout, svgBox: { dataset: { tabId: 'workspace-2', workspaceTabId: 'workspace-2',
      resizerProportionalFontResizeScope: 'boxGraphPanel::@tab:workspace-2' } } };
    const metadata = { ...item.metadata, title: 'workspace-2', uiState: { component: { table: {
      tabId: 'workspace-2', filter: 'workspace-2'
    } } } };
    const proof = await window.Shared.prismDocument.createSavebackProof(item.payload, layout, metadata);
    const reopenedLayout = JSON.parse(JSON.stringify(layout));
    reopenedLayout.svgBox.dataset = { tabId: 'workspace-99', workspaceTabId: 'workspace-99',
      resizerProportionalFontResizeScope: 'boxGraphPanel::@tab:workspace-99' };
    const reopenedMetadata = JSON.parse(JSON.stringify(metadata));
    reopenedMetadata.uiState.component.table.tabId = 'workspace-99';
    const compare = () => window.Shared.prismDocument.compareSavebackProof(proof, item.payload, reopenedLayout, reopenedMetadata);
    await expect(compare()).resolves.toMatchObject({ valid: true });
    reopenedMetadata.uiState.component.table.filter = 'workspace-99';
    await expect(compare()).resolves.toMatchObject({ valid: true });
    reopenedMetadata.uiState.component.table.filter = 'workspace-2';
    item.payload.config.unhandledGraphOption = 'workspace-99';
    await expect(compare()).resolves.toMatchObject({ valid: false });
    delete item.payload.config.unhandledGraphOption;
    reopenedMetadata.title = 'workspace-99';
    await expect(compare()).resolves.toMatchObject({ valid: false });
  });

  test.each([
    { version: '11.0.0', platform: 'Win' },
    { version: '99.0.0', platform: 'Mac' }
  ])('uses structural record checks instead of Prism version/platform labels: $version/$platform', async modifiedBy => {
    const zip = await JSZip.loadAsync(sourceBytes);
    const document = await readJson(zip, 'document.json');
    document.modifiedBy = { ...document.modifiedBy, ...modifiedBy };
    zip.file('document.json', JSON.stringify(document));
    const source = await zip.generateAsync({ type: 'uint8array', compression: 'STORE' });
    const item = await makeBinding(source);
    const result = await window.Shared.prismWriter.preflight({
      sourceBytes: source,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(source) },
      bindings: [{ tab: { id: 'box-a', title: item.metadata.title, type: 'box', payload: item.payload, layout: item.layout, uiState: null }, binding: item.binding }]
    });
    expect(result).toMatchObject({ available: true, status: 'no-change' });
  });

  test.each(['1-3-0', '1-4-1'])('admits existing graph and Column raw data codecs in format %s', async formatVersion => {
    // Synthetic container labels exercise the policy, not native evidence.
    // The genuine-source transfer batch is recorded in prism-exchange.md.
    const zip = await JSZip.loadAsync(sourceBytes);
    const document = await readJson(zip, 'document.json');
    document.formatVersion = formatVersion;
    zip.file('document.json', JSON.stringify(document));
    const source = await zip.generateAsync({ type: 'uint8array', compression: 'STORE' });
    const item = await makeBinding(source);
    const doc = window.Shared.prismDocument, writer = window.Shared.prismWriter;
    const tab = { id: 'graph-owner', ...item.metadata, payload: item.payload, layout: item.layout };
    const options = { sourceBytes: source, descriptor: { baselineHash: await doc.sha256(source) },
      bindings: [{ tab, binding: item.binding }] };
    expect((await writer.preflight(options)).status).toBe('no-change');
    tab.payload.config.axis.strokeWidth = graphitixPixels(3);
    const candidate = await writer.preflight(options);
    expect(candidate.status).toBe('candidate');
    expect(candidate.patches.map(patch => patch.name)).toEqual([`graphs/${item.binding.graphId}/data.bin`]);
    const output = await JSZip.loadAsync(candidate.candidateBytes, { checkCRC32: true });
    expect((await readJson(output, 'document.json')).formatVersion).toBe(formatVersion);
    tab.payload.data[1][0] = '12345';
    const edited = await writer.preflight(options);
    expect(edited.status).toBe('candidate');
    expect(edited.patches.map(patch => patch.name)).toContain(`data/tables/${item.binding.tableId}/data.csv`);
    const changed = await JSZip.loadAsync(edited.candidateBytes, { checkCRC32: true });
    const csvName = `data/tables/${item.binding.tableId}/data.csv`;
    const before = (await zip.file(csvName).async('string')).split(/\r?\n/);
    const after = (await changed.file(csvName).async('string')).split(/\r?\n/);
    expect(after[0].split(',')[0]).toBe('12345');
    expect(after[0].split(',').slice(1)).toEqual(before[0].split(',').slice(1));
    expect(after.slice(1)).toEqual(before.slice(1));
  });

  test('rejects an unknown Prism container format version', async () => {
    const zip = await JSZip.loadAsync(sourceBytes);
    const document = await readJson(zip, 'document.json');
    document.formatVersion = '9-9-9';
    zip.file('document.json', JSON.stringify(document));
    const source = await zip.generateAsync({ type: 'uint8array', compression: 'STORE' });
    const item = await makeBinding(source);
    const result = await window.Shared.prismWriter.preflight({
      sourceBytes: source,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(source) },
      bindings: [{ tab: { id: 'box-a', title: item.metadata.title, type: 'box', payload: item.payload,
        layout: item.layout, uiState: null }, binding: item.binding }]
    });
    expect(result.available).toBe(false);
    expect(result.candidateBytes).toBeUndefined();
  });

  test('a 3 pt edit matches Prism-authored axis settings and changes only the matched graph binary', async () => {
    const item = await makeBinding(sourceBytes);
    const beforeEntries = new Map();
    for (const [name, file] of Object.entries(item.zip.files)) {
      if (!file.dir) beforeEntries.set(name, new Uint8Array(await file.async('uint8array')));
    }
    const payload = JSON.parse(JSON.stringify(item.payload));
    const layout = JSON.parse(JSON.stringify(item.layout));
    payload.config.axis.strokeWidth = graphitixPixels(3);
    const result = await window.Shared.prismWriter.preflight({
      sourceBytes,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(sourceBytes) },
      bindings: [{ tab: { id: 'box-a', title: item.metadata.title, type: 'box', payload, layout, uiState: null }, binding: item.binding }]
    });

    if (!result.available) throw new Error(JSON.stringify(result));
    expect(result).toMatchObject({ available: true, status: 'candidate' });
    expect(result.patches).toHaveLength(1);
    expect(result.patches[0]).toMatchObject({ graphId: item.binding.graphId, points: 3 });
    const output = await JSZip.loadAsync(result.candidateBytes, { checkCRC32: true });
    const authoredZip = await JSZip.loadAsync(fs.readFileSync(threePointReferencePath), { checkCRC32: true });
    const authoredBinary = new Uint8Array(await authoredZip.file(result.patches[0].name).async('uint8array'));
    for (const [name, before] of beforeEntries) {
      const after = new Uint8Array(await output.file(name).async('uint8array'));
      if (name === result.patches[0].name) {
        const reader = window.Shared.prismBinary;
        const decoded = reader.extractAxisThickness(reader.parseOuter(after));
        expect(decoded).toEqual({ encodedValue: 24, points: 3 });
        const authoredView = new DataView(authoredBinary.buffer, authoredBinary.byteOffset, authoredBinary.byteLength);
        const writtenView = new DataView(after.buffer, after.byteOffset, after.byteLength);
        // Exact source/counterpart pair supplied and reopened in Prism. These
        // source-local offsets are an independent fixture oracle, not the
        // production locator or the drawing-width reader.
        for (const offset of [3423, 4212]) {
          expect(authoredView.getUint32(offset, true)).toBe(5);
          expect(writtenView.getUint32(offset, true)).toBe(authoredView.getUint32(offset, true));
        }
        const authoredLocations = reader.locateAxisThicknessRecords(reader.parseOuter(authoredBinary));
        const writtenLocations = reader.locateAxisThicknessRecords(reader.parseOuter(after));
        expect(authoredLocations.points).toBe(3);
        for (let index = 0; index < authoredLocations.records.length; index += 1) {
          const authored = authoredLocations.records[index];
          const written = writtenLocations.records[index];
          expect(writtenView.getUint16(written.codeOffset, true)).toBe(authoredView.getUint16(authored.codeOffset, true));
          expect(writtenView.getUint16(written.mirroredCodeOffset, true)).toBe(authoredView.getUint16(authored.mirroredCodeOffset, true));
          expect(writtenView.getFloat32(written.valueOffset, true)).toBe(authoredView.getFloat32(authored.valueOffset, true));
        }
        const changed = [];
        for (let index = 0; index < before.length; index += 1) {
          if (before[index] !== after[index]) changed.push(index);
        }
        const allowed = result.patches[0].ranges.flatMap(range =>
          Array.from({ length: range.length }, (_, index) => range.offset + index)
        ).sort((left, right) => left - right);
        expect(changed.length).toBeGreaterThan(0);
        expect(changed.every(index => allowed.includes(index))).toBe(true);
      } else {
        expect(after).toEqual(before);
      }
    }
  });

  test.each([2, 3])('the %i pt output matches the complete file accepted through Prism Save As and reopen', async points => {
    const item = await makeBinding(sourceBytes);
    item.payload.config.axis.strokeWidth = graphitixPixels(points);
    const result = await window.Shared.prismWriter.preflight({
      sourceBytes,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(sourceBytes) },
      bindings: [{ tab: { id: 'box-a', title: item.metadata.title, type: 'box', payload: item.payload, layout: item.layout, uiState: null }, binding: item.binding }]
    });
    const accepted = new Uint8Array(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10',
      'saveback', `axis-thickness-explicit${points}-accepted.prism`)));
    if (!result.available) throw new Error(JSON.stringify(result));
    expect(result).toMatchObject({ available: true, status: 'candidate' });
    expect(result.candidateBytes).toEqual(accepted);
  });

  test('rejects inconsistent mirrored thickness codes and stored values', async () => {
    const item = await makeBinding(sourceBytes);
    const broken = new Uint8Array(item.graphBinary);
    const locations = window.Shared.prismBinary.locateAxisThicknessRecords(
      window.Shared.prismBinary.parseOuter(broken)
    );
    new DataView(broken.buffer, broken.byteOffset, broken.byteLength)
      .setFloat32(locations.records[0].valueOffset, 24, true);
    expect(window.Shared.prismBinary.extractAxisThickness(
      window.Shared.prismBinary.parseOuter(broken)
    )).toBeNull();

    const brokenMirror = new Uint8Array(item.graphBinary);
    const mirrorLocation = window.Shared.prismBinary.locateAxisThicknessRecords(
      window.Shared.prismBinary.parseOuter(brokenMirror)
    );
    new DataView(brokenMirror.buffer, brokenMirror.byteOffset, brokenMirror.byteLength)
      .setUint16(mirrorLocation.records[0].mirroredCodeOffset, 10, true);
    expect(window.Shared.prismBinary.extractAxisThickness(
      window.Shared.prismBinary.parseOuter(brokenMirror)
    )).toBeNull();
  });

  test('an explicit 3 pt source can be changed to 1 pt without restoring automatic mode', async () => {
    const source = new Uint8Array(fs.readFileSync(threePointReferencePath));
    const item = await makeBinding(source);
    item.payload.config.axis.strokeWidth = graphitixPixels(1);
    const result = await window.Shared.prismWriter.preflight({
      sourceBytes: source,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(source) },
      bindings: [{ tab: { id: 'box-a', title: item.metadata.title, type: 'box', payload: item.payload, layout: item.layout, uiState: null }, binding: item.binding }]
    });

    expect(result).toMatchObject({ available: true, status: 'candidate' });
    const zip = await JSZip.loadAsync(result.candidateBytes, { checkCRC32: true });
    const binary = new Uint8Array(await zip.file(result.patches[0].name).async('uint8array'));
    const data = new DataView(binary.buffer, binary.byteOffset, binary.byteLength);
    expect(window.Shared.prismBinary.extractAxisThickness(window.Shared.prismBinary.parseOuter(binary)).points).toBe(1);
    expect(data.getUint32(3423, true)).toBe(5);
    expect(data.getUint32(4212, true)).toBe(5);
  });

  test('an unknown axis mode preserves no-change bytes and blocks an edited width', async () => {
    const original = await makeBinding(sourceBytes);
    const binary = new Uint8Array(original.graphBinary);
    new DataView(binary.buffer, binary.byteOffset, binary.byteLength).setUint32(3423, 9, true);
    original.zip.file(`graphs/${original.binding.graphId}/data.bin`, binary);
    const source = await original.zip.generateAsync({ type: 'uint8array', compression: 'STORE' });
    const item = await makeBinding(source);
    const options = {
      sourceBytes: source,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(source) },
      bindings: [{ tab: { id: 'box-a', title: item.metadata.title, type: 'box', payload: item.payload, layout: item.layout, uiState: null }, binding: item.binding }]
    };

    const unchanged = await window.Shared.prismWriter.preflight(options);
    expect(unchanged).toMatchObject({ available: true, status: 'no-change' });
    expect(unchanged.candidateBytes).toEqual(source);

    item.payload.config.axis.strokeWidth = graphitixPixels(3);
    const changed = await window.Shared.prismWriter.preflight(options);
    expect(changed.available).toBe(false);
    expect(changed.candidateBytes).toBeUndefined();
  });

  test('writes an added column value and ignores derived automatic-range changes', async () => {
    const item = await makeBinding(sourceBytes);
    const payload = JSON.parse(JSON.stringify(item.payload));
    payload.data[6][2] = '1';
    payload.config.axis.autoRangeHint = {
      x: { min: 0, max: 4, tickInterval: 1, tickStart: 0 },
      y: { min: 0, max: 8, tickInterval: 2, tickStart: 0 }
    };
    payload.config.stats = {
      contextSignature: 'recomputed-after-cell-edit',
      contextVersion: 8,
      signature: 'line-results-recomputed-after-cell-edit',
      version: 8
    };
    const result = await window.Shared.prismWriter.preflight({
      sourceBytes,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(sourceBytes) },
      bindings: [{ tab: { id: 'box-a', title: item.metadata.title, type: 'box', payload,
        layout: item.layout, uiState: null }, binding: item.binding }]
    });

    expect(result).toMatchObject({ available: true, status: 'candidate', graphIds: [item.binding.graphId] });
    const output = await JSZip.loadAsync(result.candidateBytes, { checkCRC32: true });
    const csv = await output.file(`data/tables/${item.binding.tableId}/data.csv`).async('string');
    const content = await readJson(output, `data/tables/${item.binding.tableId}/content.json`);
    const treated = await readJson(output, `data/sets/${item.binding.datasetIds[2]}.json`);
    expect(csv.trimEnd().split(/\r?\n/).at(-1)).toBe(',,1');
    expect(content.numberOfRows).toBe(6);
    expect(treated.replicates[0]).toMatchObject({ firstRow: 0, lastRow: 5 });
    expect(await output.file(`data/tables/${item.binding.tableId}/data.dt`).async('string'))
      .toBe(await item.zip.file(`data/tables/${item.binding.tableId}/data.dt`).async('string'));
    expect(result.patches.map(patch => patch.name)).toEqual(expect.arrayContaining([
      `data/tables/${item.binding.tableId}/data.csv`,
      `data/tables/${item.binding.tableId}/content.json`,
      `data/sets/${item.binding.datasetIds[2]}.json`
    ]));
  });

  test('writes projected table edits to the correct source datasets and preserves hidden columns', async () => {
    const sourceZip = await JSZip.loadAsync(sourceBytes);
    const document = await readJson(sourceZip, 'document.json');
    const graphId = String(document.sheets.graphs[0]);
    const dataSheetId = String(document.sheets.data[0]);
    const tableSheet = await readJson(sourceZip, `data/sheets/${dataSheetId}/sheet.json`);
    const sourceIds = tableSheet.table.dataSets.map(String);
    const csvName = `data/tables/${tableSheet.table.uid}/data.csv`;
    const graphSheet = await readJson(sourceZip, `graphs/${graphId}/sheet.json`);
    graphSheet.inputDataSets = [sourceIds[2], sourceIds[0]];
    sourceZip.file(`graphs/${graphId}/sheet.json`, JSON.stringify(graphSheet));
    const projectedSource = new Uint8Array(await sourceZip.generateAsync({ type: 'uint8array' }));
    const item = await makeBinding(projectedSource, { viewDatasetIds: graphSheet.inputDataSets });
    const payload = JSON.parse(JSON.stringify(item.payload));
    payload.data.splice(2, 1);
    const sourceRowCount = (await sourceZip.file(csvName).async('string')).trimEnd().split(/\r?\n/).length;
    item.binding.sourceCellMap = { version: 1,
      dataRows: Array.from({ length: sourceRowCount }, (_, sourceRow) => sourceRow)
        .filter(sourceRow => sourceRow !== 1)
        .map(sourceRow => ({ sourceRow, replicateIndex: null })),
      conditionRows: [] };
    expect(item.binding.sourceCellMap.dataRows.slice(0, 3)).toEqual([
      { sourceRow: 0, replicateIndex: null },
      { sourceRow: 2, replicateIndex: null },
      { sourceRow: 3, replicateIndex: null }
    ]);
    payload.data[2][0] = '9876.5';
    const result = await window.Shared.prismWriter.preflight({
      sourceBytes: projectedSource,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(projectedSource) },
      bindings: [{ tab: { id: 'box-projected', title: item.metadata.title, type: 'box', payload,
        layout: item.layout, uiState: null }, binding: item.binding }]
    });

    expect(result).toMatchObject({ available: true, status: 'candidate' });
    const output = await JSZip.loadAsync(result.candidateBytes, { checkCRC32: true });
    const beforeRows = (await sourceZip.file(csvName).async('string'))
      .trimEnd().split(/\r?\n/).map(row => row.split(','));
    const afterRows = (await output.file(csvName).async('string'))
      .trimEnd().split(/\r?\n/).map(row => row.split(','));
    expect(afterRows[0]).toEqual(beforeRows[0]);
    expect(afterRows[1]).toEqual(beforeRows[1]);
    expect(afterRows[2][2]).toBe('9876.5');
    expect(afterRows[2][0]).toBe(beforeRows[2][0]);
    expect(afterRows[2][1]).toBe(beforeRows[2][1]);
  });

  test('an unchanged sibling graph view cannot overwrite a source-table edit', async () => {
    const sourceZip = await JSZip.loadAsync(sourceBytes);
    const document = await readJson(sourceZip, 'document.json');
    const firstGraphId = String(document.sheets.graphs[0]);
    const siblingGraphId = 'GraphitixSiblingView';
    const dataSheetId = String(document.sheets.data[0]);
    const tableSheet = await readJson(sourceZip, `data/sheets/${dataSheetId}/sheet.json`);
    const datasetIds = tableSheet.table.dataSets.map(String);
    const firstGraph = await readJson(sourceZip, `graphs/${firstGraphId}/sheet.json`);
    const firstViewIds = datasetIds.slice(0, 2);
    const siblingViewIds = datasetIds.slice(2);
    firstGraph.inputDataSets = firstViewIds;
    sourceZip.file(`graphs/${firstGraphId}/sheet.json`, JSON.stringify(firstGraph));
    sourceZip.file(`graphs/${siblingGraphId}/sheet.json`, JSON.stringify({ ...firstGraph,
      inputDataSets: siblingViewIds }));
    sourceZip.file(`graphs/${siblingGraphId}/data.bin`, await sourceZip.file(`graphs/${firstGraphId}/data.bin`).async('uint8array'));
    document.sheets.graphs.push(siblingGraphId);
    sourceZip.file('document.json', JSON.stringify(document));
    const projectedSource = new Uint8Array(await sourceZip.generateAsync({ type: 'uint8array' }));
    const first = await makeBinding(projectedSource, { graphId: firstGraphId, viewDatasetIds: firstViewIds });
    const sibling = await makeBinding(projectedSource, { graphId: siblingGraphId, viewDatasetIds: siblingViewIds });
    first.payload.data[1][0] = '9876.5';
    const result = await window.Shared.prismWriter.preflight({
      sourceBytes: projectedSource,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(projectedSource) },
      bindings: [first, sibling].map(item => ({ tab: { id: item.binding.graphId,
        title: item.metadata.title, type: 'box', payload: item.payload,
        layout: item.layout, uiState: null }, binding: item.binding }))
    });

    expect(result).toMatchObject({ available: true, status: 'candidate' });
    const output = await JSZip.loadAsync(result.candidateBytes, { checkCRC32: true });
    const csvName = `data/tables/${first.binding.tableId}/data.csv`;
    const beforeRows = (await sourceZip.file(csvName).async('string')).trimEnd().split(/\r?\n/).map(row => row.split(','));
    const afterRows = (await output.file(csvName).async('string')).trimEnd().split(/\r?\n/).map(row => row.split(','));
    expect(afterRows[0][0]).toBe('9876.5');
    expect(afterRows[0][1]).toBe(beforeRows[0][1]);
    expect(afterRows[0][2]).toBe(beforeRows[0][2]);
  });

  test.each(['column', 'xy'])('preserves untouched CSV field spelling and BOM in %s table writes', async adapter => {
    const item = adapter === 'column' ? await makeBinding(sourceBytes) : await graphStyleFixture('line-graph', 'line');
    const csvName = 'data/tables/'+item.binding.tableId+'/data.csv';
    const original = (await item.zip.file(csvName).async('string')).replace(/^\uFEFF/, '');
    // The existing numeric fixtures have plain unquoted fields. Quote them
    // without changing their decoded observations or the imported proof.
    const firstEnd = original.search(/\r|\n/);
    const first = firstEnd < 0 ? original : original.slice(0, firstEnd);
    const fields = first.split(',');
    const editedColumn = adapter === 'column' ? 0 : 1;
    expect(fields.length).toBeGreaterThan(editedColumn);
    expect(fields.every(field=>!field.includes('"'))).toBe(true);
    const quoted = fields.map(field=>'"'+field+'"');
    const remainder = firstEnd < 0 ? '' : original.slice(firstEnd);
    const decoded=window.Shared.prismSourceModel.parseNativeCsvRows(original);
    expect(item.payload.data.slice(1,decoded.length+1)).toEqual(decoded);
    item.zip.file(csvName, '\uFEFF'+quoted.join(',')+remainder);
    item.source = await item.zip.generateAsync({type:'uint8array'});
    const saved = await saveStyleFixture(item, (_config,payload)=>{payload.data[1][editedColumn]='9876.5';});
    quoted[editedColumn]='9876.5';
    const actual=await saved.zip.file(csvName).async('uint8array');
    expect(Array.from(actual)).toEqual(Array.from(new TextEncoder().encode('\uFEFF'+quoted.join(',')+remainder)));
  });

  test('appending a qualified Column observation separates an originally unterminated final record',async()=>{
    const item=await makeBinding(sourceBytes);
    const csvName='data/tables/'+item.binding.tableId+'/data.csv';
    const original=(await item.zip.file(csvName).async('string')).replace(/(?:\r\n|\r|\n)$/,'');
    item.zip.file(csvName,original);
    item.source=await item.zip.generateAsync({type:'uint8array'});
    const count=original.split(/\r\n|\r|\n/).length;
    const saved=await saveStyleFixture(item,(_config,payload)=>{payload.data[count+1][0]='9876.5';});
    const actual=await saved.zip.file(csvName).async('string');
    const ending=original.match(/\r\n|\r|\n/)?.[0]||'\n';
    expect(actual).toBe(original+ending+['9876.5',...item.binding.datasetIds.slice(1).map(()=>'')].join(','));
  });

  test('writes edited Prism dataset titles without rewriting numeric table data', async () => {
    const item = await makeBinding(sourceBytes);
    const payload = JSON.parse(JSON.stringify(item.payload));
    payload.data[0][2] = 'test';
    const result = await window.Shared.prismWriter.preflight({
      sourceBytes,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(sourceBytes) },
      bindings: [{ tab: { id: 'box-a', title: item.metadata.title, type: 'box', payload,
        layout: item.layout, uiState: null }, binding: item.binding }]
    });

    if (!result.available) throw new Error(JSON.stringify(result));
    expect(result).toMatchObject({ available: true, status: 'candidate' });
    const output = await JSZip.loadAsync(result.candidateBytes, { checkCRC32: true });
    const changedSet = await readJson(output, `data/sets/${item.binding.datasetIds[2]}.json`);
    const unchangedSet = await readJson(output, `data/sets/${item.binding.datasetIds[0]}.json`);
    expect(changedSet.title).toBe('test');
    expect(unchangedSet.title).toBe('Untreated');
    expect(result.patches.map(patch => patch.name)).toEqual([
      `data/sets/${item.binding.datasetIds[2]}.json`
    ]);
  });

  test('writes graph and axis titles plus Prism title font size and boldness', async () => {
    const item = await makeBinding(sourceBytes);
    const originalLabels = window.Shared.prismBinary.extractTexts(
      window.Shared.prismBinary.parseOuter(item.graphBinary)
    );
    item.payload.config.title = originalLabels.labels.title;
    item.payload.config.xLabel = originalLabels.labels.xLabel;
    item.payload.config.yLabel = originalLabels.labels.yLabel;
    item.payload.config.fontStyles = {
      graphTitle: { fontSize: '14pt', fontWeight: '700' },
      xTitle: { fontSize: '12pt', fontWeight: '700' },
      yTitle: { fontSize: '12pt', fontWeight: '700' }
    };
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(
      item.payload, item.layout, item.metadata
    );
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
    const payload = JSON.parse(JSON.stringify(item.payload));
    payload.config.title = 'Updated graph title';
    payload.config.xLabel = 'Hours';
    payload.config.yLabel = 'Response value';
    payload.config.fontStyles.graphTitle.fontSize = '16pt';
    payload.config.fontStyles.graphTitle.fontSizeResizeReference = 160;
    payload.config.fontStyles.yTitle.fontWeight = '400';
    const result = await window.Shared.prismWriter.preflight({
      sourceBytes,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(sourceBytes) },
      bindings: [{ tab: { id: 'box-a', title: item.metadata.title, type: 'box', payload,
        layout: item.layout, uiState: null }, binding: item.binding }]
    });

    if (!result.available) throw new Error(JSON.stringify(result));
    expect(result).toMatchObject({ available: true, status: 'candidate' });
    const output = await JSZip.loadAsync(result.candidateBytes, { checkCRC32: true });
    const graphBytes = new Uint8Array(await output.file(result.patches.find(patch => patch.kind === 'graph').name)
      .async('uint8array'));
    const parsed = window.Shared.prismBinary.parseOuter(graphBytes);
    const info = window.Shared.prismBinary.extractTexts(parsed);
    expect(info.labels).toMatchObject({ title: 'Updated graph title', xLabel: 'Hours', yLabel: 'Response value' });
    expect(info.titleTextObjects.map(text => text.fontSize)).toEqual([16, 12, 12]);
    expect(info.titleTextObjects.map(text => text.bold)).toEqual([true, true, false]);
    expect(graphBytes.length).not.toBe(item.graphBinary.length);
  });

  test('updates Prism text ownership flags when graph and axis titles keep the same byte length', async () => {
    const titleSource = new Uint8Array(fs.readFileSync(path.join(
      __dirname, '..', 'fixtures', 'prism-binary', 'v10', 'saveback',
      'graph-title-test-failed-graphitix.prism'
    )));
    const item = await makeBinding(titleSource);
    const reader = window.Shared.prismBinary;
    const sourceOuter = reader.parseOuter(item.graphBinary);
    const sourceTexts = reader.extractTexts(sourceOuter);
    item.payload.config.title = sourceTexts.labels.title;
    item.payload.config.xLabel = sourceTexts.labels.xLabel;
    item.payload.config.yLabel = sourceTexts.labels.yLabel;
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(
      item.payload, item.layout, item.metadata
    );
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);

    const payload = JSON.parse(JSON.stringify(item.payload));
    payload.config.title = 'best';
    payload.config.xLabel = 'Hours!';
    payload.config.yLabel = 'Value!';
    const result = await window.Shared.prismWriter.preflight({
      sourceBytes: titleSource,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(titleSource) },
      bindings: [{ tab: { id: 'box-same-length-titles', title: item.metadata.title, type: 'box',
        payload, layout: item.layout, uiState: null }, binding: item.binding }]
    });

    if (!result.available) throw new Error(JSON.stringify(result));
    const graphPatch = result.patches.find(patch => patch.kind === 'graph');
    expect(graphPatch.after).toHaveLength(item.graphBinary.length);
    const patchedOuter = reader.parseOuter(graphPatch.after);
    const patchedTexts = reader.extractTexts(patchedOuter).titleTextObjects;
    const view = new DataView(graphPatch.after.buffer, graphPatch.after.byteOffset, graphPatch.after.byteLength);
    for (const [index, patchedText] of patchedTexts.entries()) {
      const recordIndex = patchedOuter.records.findIndex(record => record.offset === patchedText.recordOffset);
      const layoutRecord = patchedOuter.records[recordIndex - 1];
      expect(patchedText.recordSize).toBe(sourceTexts.titleTextObjects[index].recordSize);
      expect(view.getUint16(layoutRecord.start + 6, true)).toBe(patchedText.recordSize);
      // Prism-authored graph and Y-axis title edits use 0x8400 to mark the
      // changed text as authoritative. This fixture reproduces the failed
      // Graphitix export: its text and length were already correct, but it
      // retained 0xC000, so Prism ignored the updated title.
      expect(view.getUint16(layoutRecord.start + 8, true) & 0x4400).toBe(0x0400);
    }
    expect(patchedTexts.map(text => text.value)).toEqual([
      payload.config.title, payload.config.xLabel, payload.config.yLabel
    ]);
  });

  test('sets the Prism custom-title flag when title formatting changes without a text edit', async () => {
    const titleSource = new Uint8Array(fs.readFileSync(path.join(
      __dirname, '..', 'fixtures', 'prism-binary', 'v10', 'saveback',
      'graph-title-test-failed-graphitix.prism'
    )));
    const item = await makeBinding(titleSource);
    const reader = window.Shared.prismBinary;
    const sourceTexts = reader.extractTexts(reader.parseOuter(item.graphBinary));
    item.payload.config.title = sourceTexts.labels.title;
    item.payload.config.xLabel = sourceTexts.labels.xLabel;
    item.payload.config.yLabel = sourceTexts.labels.yLabel;
    item.payload.config.fontStyles = Object.fromEntries(
      sourceTexts.titleTextObjects.map((text, index) => [[ 'graphTitle', 'xTitle', 'yTitle' ][index], {
        fontSize: `${text.fontSize}pt`, fontWeight: text.bold ? '700' : '400'
      }])
    );
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(
      item.payload, item.layout, item.metadata
    );
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);

    const payload = JSON.parse(JSON.stringify(item.payload));
    payload.config.fontStyles.graphTitle.fontSize = `${sourceTexts.titleTextObjects[0].fontSize + 1}pt`;
    const result = await window.Shared.prismWriter.preflight({
      sourceBytes: titleSource,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(titleSource) },
      bindings: [{ tab: { id: 'box-title-style-only', title: item.metadata.title, type: 'box',
        payload, layout: item.layout, uiState: null }, binding: item.binding }]
    });

    if (!result.available) throw new Error(JSON.stringify(result));
    const graphPatch = result.patches.find(patch => patch.kind === 'graph');
    const parsed = reader.parseOuter(graphPatch.after);
    const title = reader.extractTexts(parsed).titleTextObjects[0];
    const recordIndex = parsed.records.findIndex(record => record.offset === title.recordOffset);
    const layoutRecord = parsed.records[recordIndex - 1];
    const view = new DataView(graphPatch.after.buffer, graphPatch.after.byteOffset, graphPatch.after.byteLength);
    expect(title.fontSize).toBe(sourceTexts.titleTextObjects[0].fontSize + 1);
    expect(view.getUint16(layoutRecord.start + 8, true) & 0x4400).toBe(0x0400);
  });

  test.each([0xc000,0x8400,0x8000,0x8402,0xc400,0x8600,0xc002,0x8002])(
    'composes title text and emphasis with native layout flags %i without altering other bits', async flags => {
      const fixture = new Uint8Array(fs.readFileSync(path.join(__dirname,'..','fixtures','prism-binary','v10','saveback','graph-title-test-failed-graphitix.prism')));
      const item = await makeBinding(fixture);
      const {prismBinary:reader,prismCodec:codec}=window.Shared;
      const source = new Uint8Array(item.graphBinary);
      const outer = reader.parseOuter(source);
      const title = reader.extractTexts(outer).titleTextObjects[1];
      const owner = outer.nodes.get(title.recordOffset).parent;
      new DataView(source.buffer).setUint16(owner.start+8,flags,true);
      const original = new Uint8Array(source);
      const edits = [
        {path:'/payload/config/xLabel',baseline:title.value,value:'New X title'},
        {path:'/payload/config/fontStyles/xTitle/fontWeight',baseline:title.bold?'700':'400',value:title.bold?'400':'700'}
      ];
      for(const batch of [edits,edits.slice(1),[...edits].reverse()]){
        const patched = codec.patchTextFields(source,batch);
        const parsed = reader.parseOuter(patched.after);
        const actual = reader.extractTexts(parsed).titleTextObjects[1];
        const layout = reader.locateTitleTextLayout(parsed,actual);
        expect(layout.flags).toBe((flags & ~0x4000)|0x0400);
        expect(actual.bold).toBe(!title.bold);
        expect(actual.value).toBe(batch.length===2?'New X title':title.value);
        const replay = batch.map(edit=>({...edit,baseline:codec.readTextBaseline(patched.after,edit.path).value}));
        expect(codec.patchTextFields(patched.after,replay).after).toEqual(patched.after);
      }
      expect(source).toEqual(original);
      // A malformed length mirror must not be admitted merely because its
      // flag combination is known.
      new DataView(source.buffer).setUint16(owner.start+6,title.recordSize+1,true);
      expect(()=>codec.patchTextFields(source,edits)).toThrow(/title text layout record/);
    }
  );

  test('uses original Prism text records when imported title baselines are stale', async () => {
    const item = await makeBinding(sourceBytes);
    const sourceText = window.Shared.prismBinary.extractTexts(
      window.Shared.prismBinary.parseOuter(item.graphBinary)
    ).titleTextObjects;
    item.payload.config.title = 'Old Graphitix title';
    item.payload.config.xLabel = 'Old Graphitix X title';
    item.payload.config.yLabel = 'Old Graphitix Y title';
    item.payload.config.fontStyles = {
      graphTitle: { fontSize: '8pt', fontWeight: '400' },
      xTitle: { fontSize: '8pt', fontWeight: '400' },
      yTitle: { fontSize: '8pt', fontWeight: '400' }
    };
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(
      item.payload, item.layout, item.metadata
    );
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
    const payload = JSON.parse(JSON.stringify(item.payload));
    payload.config.title = 'Edited graph title';
    payload.config.xLabel = 'Edited X title';
    payload.config.yLabel = 'Edited Y title';
    payload.config.fontStyles.graphTitle.fontSize = `${sourceText[0].fontSize + 1}pt`;
    const result = await window.Shared.prismWriter.preflight({
      sourceBytes,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(sourceBytes) },
      bindings: [{ tab: { id: 'box-title-baseline', title: item.metadata.title, type: 'box', payload,
        layout: item.layout, uiState: null }, binding: item.binding }]
    });

    if (!result.available) throw new Error(JSON.stringify(result));
    expect(result.status).toBe('candidate');
    const graphPatch = result.patches.find(patch => patch.kind === 'graph');
    const labels = window.Shared.prismBinary.extractTexts(
      window.Shared.prismBinary.parseOuter(graphPatch.after)
    ).labels;
    expect(labels).toMatchObject({
      title: 'Edited graph title', xLabel: 'Edited X title', yLabel: 'Edited Y title'
    });
    const outer = window.Shared.prismBinary.parseOuter(graphPatch.after);
    const titleObjects = window.Shared.prismBinary.extractTexts(outer).titleTextObjects;
    const bytesView = new DataView(graphPatch.after.buffer, graphPatch.after.byteOffset, graphPatch.after.byteLength);
    for (let index = 0; index < titleObjects.length; index += 1) {
      const textRecordIndex = outer.records.findIndex(record => record.offset === titleObjects[index].recordOffset);
      const layoutRecord = outer.records[textRecordIndex - 1];
      expect(layoutRecord.type).toBe(0x802b);
      expect(bytesView.getUint16(layoutRecord.start + 6, true)).toBe(titleObjects[index].recordSize);
    }
    expect(titleObjects[0]).toMatchObject({
      fontSize: sourceText[0].fontSize + 1,
      bold: sourceText[0].bold
    });
  });

  test('uses original Prism numeric baseline when an imported axis-width mirror is stale', async () => {
    const item = await makeBinding(sourceBytes);
    item.payload.config.axis.strokeWidth = graphitixPixels(2);
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(
      item.payload, item.layout, item.metadata
    );
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
    const payload = JSON.parse(JSON.stringify(item.payload));
    payload.config.axis.strokeWidth = graphitixPixels(3);
    const result = await window.Shared.prismWriter.preflight({
      sourceBytes,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(sourceBytes) },
      bindings: [{ tab: { id: 'box-stale-numeric-baseline', title: item.metadata.title, type: 'box', payload,
        layout: item.layout, uiState: null }, binding: item.binding }]
    });

    if (!result.available) throw new Error(JSON.stringify(result));
    expect(result).toMatchObject({ available: true, status: 'candidate', patches: [{ points: 3 }] });
  });

  test('preserves fractional point sizes when converting CSS pixel title sizes', async () => {
    const item = await makeBinding(sourceBytes);
    const titleRecords = window.Shared.prismBinary.extractTexts(
      window.Shared.prismBinary.parseOuter(item.graphBinary)
    ).titleTextObjects;
    item.payload.config.title = titleRecords[0].value;
    item.payload.config.fontStyles = {
      graphTitle: { fontSize: `${titleRecords[0].fontSize * 4 / 3}px` }
    };
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(
      item.payload, item.layout, item.metadata
    );
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
    const payload = JSON.parse(JSON.stringify(item.payload));
    payload.config.title = 'Edited responsive title';
    payload.config.fontStyles.graphTitle.fontSize = `${titleRecords[0].fontSize * 4 / 3 + 0.2}px`;
    const result = await window.Shared.prismWriter.preflight({
      sourceBytes,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(sourceBytes) },
      bindings: [{ tab: { id: 'box-a', title: item.metadata.title, type: 'box', payload,
        layout: item.layout, uiState: null }, binding: item.binding }]
    });
    if (!result.available) throw new Error(JSON.stringify(result));
    expect(result).toMatchObject({ available: true, status: 'candidate' });
    const graphPatch = result.patches.find(patch => patch.kind === 'graph');
    const saved = window.Shared.prismBinary.extractTexts(
      window.Shared.prismBinary.parseOuter(graphPatch.after)
    );
    expect(saved.labels.title).toBe('Edited responsive title');
    // Native text property 9 stores millipoints; retaining integer rounding
    // here silently discarded the requested 0.2px (=0.15pt) change.
    expect(saved.titleTextObjects[0].fontSize).toBeCloseTo(titleRecords[0].fontSize + 0.15, 10);
  });

  test.each([
    ['title', 0, 'graph-title-test-prism.prism'],
    ['yLabel', 2, 'yaxis-title-test-prism.prism']
  ])('matches the native Prism edited-text descriptor for %s', async (field, index, reference) => {
    const item = await makeBinding(sourceBytes);
    const reader = window.Shared.prismBinary;
    const baseline = reader.extractTexts(reader.parseOuter(item.graphBinary)).labels[field];
    const patched = window.Shared.prismCodec.patchTextFields(item.graphBinary, [
      { path: `/payload/config/${field}`, baseline, value: 'test' }
    ]).after;
    const native = await makeBinding(new Uint8Array(fs.readFileSync(path.join(
      __dirname, '..', 'fixtures', 'prism-binary', 'v10', 'saveback', reference
    ))));
    const descriptor = binary => {
      const outer = reader.parseOuter(binary);
      const text = reader.extractTexts(outer).titleTextObjects[index];
      const textIndex = outer.records.findIndex(record => record.offset === text.recordOffset);
      const record = outer.records[textIndex - 1];
      return Array.from(binary.subarray(record.start, record.start + record.size));
    };
    expect(descriptor(patched)).toEqual(descriptor(native.graphBinary));
  });

  test('writes same-length title edits and font-only edits through archive preflight', async () => {
    const item = await makeBinding(sourceBytes);
    const reader = window.Shared.prismBinary;
    const source = reader.extractTexts(reader.parseOuter(item.graphBinary));
    item.payload.config.title = source.labels.title;
    item.payload.config.fontStyles = { graphTitle: { fontSize: `${source.titleTextObjects[0].fontSize}pt` } };
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(
      item.payload, item.layout, item.metadata
    );
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
    const payload = JSON.parse(JSON.stringify(item.payload));
    payload.config.title = 'T'.repeat(source.labels.title.length);
    payload.config.fontStyles.graphTitle.fontSize = '18pt';
    const result = await window.Shared.prismWriter.preflight({
      sourceBytes,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(sourceBytes) },
      bindings: [{ tab: { id: 'box-title-length', title: item.metadata.title, type: 'box', payload,
        layout: item.layout, uiState: null }, binding: item.binding }]
    });
    expect(result).toMatchObject({ available: true, status: 'candidate' });
    const output = await JSZip.loadAsync(result.candidateBytes);
    const binary = await output.file(`graphs/${item.binding.graphId}/data.bin`).async('uint8array');
    expect(reader.extractTexts(reader.parseOuter(binary)).titleTextObjects[0])
      .toMatchObject({ value: payload.config.title, fontSize: 18 });
  });

  test('matches native Prism Box fill copies in both legacy records and compressed properties', async () => {
    const item = await makeBinding(sourceBytes);
    const codec = window.Shared.prismCodec;
    const reader = window.Shared.prismBinary;
    const edits = [{ path: '/payload/config/colors/2', baseline: '#808080', value: '#ff0000' }];
    const options = { component: 'box', graphType: 'box' };
    const patched = codec.patchGraphStyleFields(item.graphBinary, edits, options).after;
    const native = await makeBinding(new Uint8Array(fs.readFileSync(path.join(
      __dirname, '..', 'fixtures', 'prism-binary', 'v10', 'saveback', 'box-fill-red-prism.prism'
    ))));
    const mirrors = binary => {
      const outer = reader.parseOuter(binary);
      const style = outer.records.filter(record => record.type === 0x9c && record.size === 313)[2];
      const plot = outer.records.filter(record => record.type === 0x8028 && record.size === 144)[2];
      const tree = reader.parsePropertyTree(pako.inflate(reader.extractZvalFrame(outer).payload));
      const properties = tree.get('SEDObject_Array').filter(value => value.get('XYPlot_Map'))[2].get('XYPlot_Map');
      const bytes = (start, length) => Array.from(binary.subarray(start, start + length));
      return {
        fill: bytes(style.start + 209, 4), pattern: bytes(style.start + 221, 4),
        plotFill: bytes(plot.start + 72, 4), plotPattern: bytes(plot.start + 80, 4),
        propertyFill: Array.from(properties.get('PCFF_Plot::fillcolor').bytes),
        propertyPattern: Array.from(properties.get('PCFF_Plot::patterncolor').bytes)
      };
    };
    expect(mirrors(patched)).toEqual(mirrors(native.graphBinary));
  });

  async function graphStyleFixture(name, component, graphType = component,
    directory = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled')) {
    const source = new Uint8Array(fs.readFileSync(path.join(directory, `${name}.prism`)));
    const item = await makeBinding(source);
    const reader = window.Shared.prismBinary;
    const info = await reader.inspect(item.graphBinary, bytes => pako.inflate(bytes));
    const graph = await readJson(item.zip, `graphs/${item.binding.graphId}/sheet.json`);
    const sets = await Promise.all(item.binding.datasetIds.map(id => readJson(item.zip, `data/sets/${id}.json`)));
    const plotted = await Promise.all(graph.inputDataSets.map(id => readJson(item.zip, `data/sets/${id}.json`)));
    const config = { ...item.payload.config, graphType, title: info.labels.title, xLabel: info.labels.xLabel, yLabel: info.labels.yLabel };
    const table = (await readJson(item.zip, `data/sheets/${item.binding.dataSheetId}/sheet.json`)).table;
    const labels = sets.map(set => set.title);
    const indexFor = index => {
      const direct = graph.inputDataSets.indexOf(item.binding.datasetIds[index]);
      return direct >= 0 ? direct : plotted.findIndex(set => set.title === labels[index]);
    };
    const styles = labels.map((_, index) => info.seriesStyles?.find(style => style.dataSetIndex === indexFor(index)));
    if (table.format === 'xy') {
      const xSet = await readJson(item.zip, `data/sets/${table.xDataSet}.json`);
      const count = table.dataFormat === 'y_replicates' ? table.replicatesCount : 1;
      const header = [xSet.title, ...labels.flatMap(label => Array.from({ length: count }, (_, index) =>
        count > 1 && component === 'line' ? `${label} Rep ${index + 1}` : (index === 0 ? label : '')))];
      if(component === 'line' || component === 'scatter'){
        // makeBinding's historical Column projection has one slot per Y
        // dataset, not the physical X + all Y replicate columns. Rebuild
        // the ordinary XY view from the actual native row layout before
        // creating its saveback proof; missing values are real deletions.
        const csv=await item.zip.file('data/tables/'+table.uid+'/data.csv').async('string');
        const rows=window.Shared.prismSourceModel.parseNativeCsvRows(csv);
        const offset=table.rowTitlesDataSet?1:0;
        const body=rows.map(row=>{
          const values=Array.from({length:header.length},(_,i)=>row[offset+i]??'');
          return component==='scatter'?[offset?row[0]??'':'',...values]:values;
        });
        const columns=header.length+(component==='scatter'?1:0);
        while(body.length+1<100) body.push(Array(columns).fill(''));
        item.payload.data=[component==='scatter'?['Labels',...header]:header,...body];
      }else{
        item.payload.data = [header,...item.payload.data.slice(1)];
      }
    }
    const width = style => graphitixPixels(style.plotLineThicknessCode === 8 ? 0.5 : style.plotLineThicknessCode - 8);
    if (component === 'line') {
      config.labelColors = Object.fromEntries(labels.map((label, index) => [label, styles[index].lineColor.hex]));
      config.seriesStyles = Object.fromEntries(labels.map((label, index) => [label, {
        lineStroke: styles[index].lineColor.hex, lineStrokeWidth: width(styles[index]), lineAlpha: styles[index].lineColor.opacity,
        markerFill: styles[index].symbolColor.hex, markerStroke: styles[index].symbolBorderColor.hex,
        markerAlpha: styles[index].symbolColor.opacity, dotSize: styles[index].symbolSize
      }]));
    } else if (component === 'scatter') {
      config.labelColors = Object.fromEntries(labels.map((label, index) => [label, styles[index].symbolColor.hex]));
      config.labelStyles = Object.fromEntries(labels.map((label, index) => [label, {
        fill: styles[index].symbolColor.hex, borderColor: styles[index].symbolBorderColor.hex,
        alpha: styles[index].symbolColor.opacity, size: styles[index].symbolSize,
        shape: styles[index].shape === 'triangle-up' ? 'triangle' : styles[index].shape
      }]));
    } else if (component === 'survival') {
      const border = new Set(styles.map(style => style.lineColor.hex)).size === 1
        && new Set(styles.map(style => style.barBoxBorderColor.hex)).size > 1;
      config.labelColors = Object.fromEntries(labels.map((label, index) => [label, (border ? styles[index].barBoxBorderColor : styles[index].lineColor).hex]));
      config.labelStrokeWidth = Object.fromEntries(labels.map((label, index) => [label, width(styles[index])]));
      config.labelOpacity = Object.fromEntries(labels.map(label => [label, 1]));
    } else if (component === 'pie') {
      const csv = await item.zip.file(`data/tables/${table.uid}/data.csv`).async('string');
      const categories = csv.trimEnd().split(/\r?\n/).map(row => row.split(',')[0]);
      config.colors = Object.fromEntries(categories.map((label, index) => [label, info.pieSlices[index].fillColor.hex]));
      config.outerBorderColor = info.pieBorder.outer.color.hex;
      config.outerBorderWidth = graphitixPixels(info.pieBorder.outer.thickness.points);
      config.outerBorderEnabled = info.pieBorder.outer.enabled;
      item.payload.data = [['Category', sets[0].title, 'Expected'], ...csv.trimEnd().split(/\r?\n/).map(line => [...line.split(','), ''])];
    }
    item.payload = { ...item.payload, type: component, config };
    item.metadata = { ...item.metadata, type: component, title: graph.title };
    item.binding.component = component;
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
    return { ...item, source, labels };
  }

  async function saveStyleFixture(item, change) {
    const payload = JSON.parse(JSON.stringify(item.payload));
    change(payload.config, payload);
    const result = await window.Shared.prismWriter.preflight({ sourceBytes: item.source,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(item.source) },
      bindings: [{ tab: { id: `style-${item.binding.component}`, title: item.metadata.title,
        type: item.binding.component, payload, layout: item.layout, uiState: null }, binding: item.binding }] });
    if (!result.available) throw new Error(JSON.stringify(result));
    const zip = await JSZip.loadAsync(result.candidateBytes);
    const binary = await zip.file(`graphs/${item.binding.graphId}/data.bin`).async('uint8array');
    const info = await window.Shared.prismBinary.inspect(binary, bytes => pako.inflate(bytes));
    return { info, result, binary, zip };
  }

  test.each([
    ['axis-major-spacing-stale','scatter',false],
    ['individual-baseline-boxplot','box',true]
  ])('native preflight refuses unqualified ordinary minor policies in %s', async (name,component,nested) => {
    const item = await graphStyleFixture(name,component);
    const {prismDocument,prismWriter}=window.Shared;
    const original=JSON.parse(JSON.stringify(item.payload));
    const hash=await prismDocument.sha256(item.source);
    const preflight=payload=>prismWriter.preflight({sourceBytes:item.source,descriptor:{baselineHash:hash},
      bindings:[{tab:{id:'minor-policy-owner',title:item.metadata.title,type:component,payload,layout:item.layout,uiState:null},binding:item.binding}]});
    for(const [field,value] of [['minorTickSubdivisions','auto'],['minorTickExtent','full']]){
      const payload=JSON.parse(JSON.stringify(original));
      const axis=payload.config.axis;
      if(nested){
        axis.minorTicks={...axis.minorTicks,y:true};
        axis[field]={...axis[field],y:value};
      }else{
        axis.minorTicksY=true;
        axis[field+'Y']=value;
      }
      const result=await preflight(payload);
      expect(result.available).toBe(false);
      expect(result.candidateBytes).toBeUndefined();
      expect(result.changes.some(change=>change.guidance?.includes('Automatic minor tick count and partial edge intervals')
        &&change.paths.includes('/payload/config/axis/'+field+(nested?'/y':'Y')))).toBe(true);
    }
    expect(await prismDocument.sha256(item.source)).toBe(hash);
  });

  test('native preflight refuses unqualified ordinary minor appearance', async () => {
    const item = await graphStyleFixture('axis-major-spacing-stale', 'scatter');
    const {prismDocument, prismWriter} = window.Shared;
    const hash = await prismDocument.sha256(item.source);
    for(const [field, value] of [['minorTickLengthPercentX', 55], ['minorTickStrokeX', 'axis'], ['tickLengthReferenceX', 'edge']]) {
      const payload = JSON.parse(JSON.stringify(item.payload));
      payload.config.axis[field] = value;
      const result = await prismWriter.preflight({sourceBytes: item.source, descriptor: {baselineHash: hash},
        bindings: [{tab: {id: 'minor-appearance-owner', title: item.metadata.title, type: 'scatter',
          payload, layout: item.layout, uiState: null}, binding: item.binding}]});
      expect(result.available).toBe(false);
      expect(result.candidateBytes).toBeUndefined();
      expect(result.changes.some(change => change.paths.includes('/payload/config/axis/' + field))).toBe(true);
    }
    expect(await prismDocument.sha256(item.source)).toBe(hash);
  });

  test.each([
    ['axis-major-spacing-stale','scatter',false],
    ['individual-baseline-boxplot','box',true]
  ])('native preflight refuses unqualified automatic origin policies in %s', async (name,component,nested)=>{
    const item=await graphStyleFixture(name,component);
    const {prismDocument,prismWriter}=window.Shared;
    const hash=await prismDocument.sha256(item.source);
    for(const policy of ['zero','frame']){
      const payload=JSON.parse(JSON.stringify(item.payload));
      const axis=payload.config.axis;
      if(nested) axis.tickOriginPolicy={y:policy};
      else axis.tickOriginPolicyY=policy;
      const result=await prismWriter.preflight({sourceBytes:item.source,descriptor:{baselineHash:hash},
        bindings:[{tab:{id:'origin-policy-owner',title:item.metadata.title,type:component,payload,layout:item.layout,uiState:null},binding:item.binding}]});
      expect(result.available).toBe(false);
      expect(result.candidateBytes).toBeUndefined();
      expect(result.changes.some(change=>change.guidance?.includes('Automatic tick alignment requires a verified native inverse')
        &&change.paths.includes('/payload/config/axis/tickOriginPolicy'+(nested?'/y':'Y')))).toBe(true);
    }
    expect(await prismDocument.sha256(item.source)).toBe(hash);
  });

  // The baseline models the ordinary import projection of a verified native
  // automatic policy. It is not a request to encode a new native policy.
  for (const [name, component, expectedCount] of [
    ['axis-minor-auto-zero', 'scatter', 0], ['axis-minor-auto-nine', 'line', 9]
  ]) {
    privateWitnessTest(test, 'GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR', 'directory', DIRECTORY_WITNESS_REASON)(
      `native preflight retains unchanged imported automatic minor policy (${name})`, async () => {
        const item = await graphStyleFixture(name, component, component, process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR);
        const { prismBinary: reader, prismDocument, prismWriter } = window.Shared;
        const source = reader.parseOuter(item.graphBinary);
        const range = reader.extractAxisRanges(source).primaryY;
        Object.assign(item.payload.config, { yMin: String(range.min), yMax: String(range.max) });
        Object.assign(item.payload.config.axis, {
          tickIntervalY: range.majorTickInterval, tickStartY: range.tickStart,
          minorTicksY: true, minorTickSubdivisionsY: 'auto', minorTickSpacingY: 'equal', minorTickExtentY: 'full'
        });
        item.binding.savebackProof = await prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
        item.binding.savebackProof.prismGraphBinaryHash = await prismDocument.sha256(item.graphBinary);
        const hash = await prismDocument.sha256(item.source);
        const baseline = JSON.parse(JSON.stringify(item.payload));
        const preflight = payload => prismWriter.preflight({ sourceBytes: item.source, descriptor: { baselineHash: hash },
          bindings: [{ tab: { id: 'imported-minor-owner', title: item.metadata.title,
            type: component, payload, layout: item.layout, uiState: null }, binding: item.binding }] });
        const unchanged = await preflight(baseline);
        expect(unchanged.available).toBe(true);
        expect(unchanged.candidateBytes).toEqual(item.source);
        const title = JSON.parse(JSON.stringify(baseline));
        title.config.title = 'Edited title';
        const saved = await preflight(title);
        expect(saved.available).toBe(true);
        const zip = await JSZip.loadAsync(saved.candidateBytes);
        const raw = await zip.file(`graphs/${item.binding.graphId}/data.bin`).async('uint8array');
        expect(reader.extractAxisSemantics(reader.parseOuter(raw)).primaryY.minorTickDensity)
          .toEqual({ mode: 'automatic', spacing: 'equal', extent: 'full', storedSubdivisions: expectedCount });
        for (const edit of [
          payload => { payload.config.axis.minorTicksY = false; },
          payload => { delete payload.config.axis.minorTickExtentY; },
          payload => { payload.config.axis.minorTickSpacingY = 'logarithmic'; },
          payload => { payload.config.yMax = String(range.max + 1); },
          payload => { payload.config.axis.manualMaxY = range.max + 1; },
          payload => { payload.config.axis.logEnabledY = true; },
          payload => { payload.config.axis.logBaseY = 2; },

          payload => { payload.config.axis.tickStartY = range.tickStart + 1; }
        ]) {
          const changed = JSON.parse(JSON.stringify(baseline));
          edit(changed);
          const result = await preflight(changed);
          expect(result.available).toBe(false);
          expect(result.candidateBytes).toBeUndefined();
        }
        const width = JSON.parse(JSON.stringify(baseline));
        width.config.axis.strokeWidth = graphitixPixels(2);
        const changedWidth = await preflight(width);
        expect(changedWidth.available).toBe(true);
        const widthZip = await JSZip.loadAsync(changedWidth.candidateBytes);
        const widthRaw = await widthZip.file(`graphs/${item.binding.graphId}/data.bin`).async('uint8array');
        const widthOuter = reader.parseOuter(widthRaw);
        expect(reader.extractAxisThickness(widthOuter).points).toBe(2);
        expect(reader.locateAxisMinorTickFields(widthOuter, 'primaryY').modeFlags).toBe(5);
        expect(reader.extractAxisSemantics(widthOuter).primaryY.minorTickDensity)
          .toEqual({ mode: 'automatic', spacing: 'equal', extent: 'full', storedSubdivisions: expectedCount });
        // Choosing the currently observed count still changes authority.
        const fixed = JSON.parse(JSON.stringify(baseline));
        fixed.config.axis.minorTickSubdivisionsY = expectedCount || 3;
        const fixedResult = await preflight(fixed);
        expect(fixedResult.available).toBe(true);
        const fixedZip = await JSZip.loadAsync(fixedResult.candidateBytes);
        const fixedRaw = await fixedZip.file(`graphs/${item.binding.graphId}/data.bin`).async('uint8array');
        expect(reader.extractAxisSemantics(reader.parseOuter(fixedRaw)).primaryY.minorTickDensity)
          .toEqual({ mode: 'explicit', spacing: 'equal', extent: 'full', subdivisions: expectedCount || 3 });
        for (const invalid of [0, 10, 12]) {
          const rejected = JSON.parse(JSON.stringify(baseline));
          rejected.config.axis.minorTickSubdivisionsY = invalid;
          const rejection = await preflight(rejected);
          expect(rejection.available).toBe(false);
          expect(rejection.candidateBytes).toBeUndefined();
        }
        if (expectedCount === 0) {
          for (const [step, count] of [[15, 4], [20, 9]]) {
            const sparse = JSON.parse(JSON.stringify(baseline));
            sparse.config.axis.tickIntervalY = step;
            const result = await preflight(sparse);
            expect(result.available).toBe(true);
            const candidate = await JSZip.loadAsync(result.candidateBytes);
            const graph = await candidate.file(`graphs/${item.binding.graphId}/data.bin`).async('uint8array');
            expect(reader.extractAxisSemantics(reader.parseOuter(graph)).primaryY.minorTickDensity)
              .toEqual({ mode: 'automatic', spacing: 'equal', extent: 'full', storedSubdivisions: count });
          }
        }
        const interval = JSON.parse(JSON.stringify(baseline));
        interval.config.axis.tickIntervalY = expectedCount === 0 ? 2 : 60;
        const changedInterval = await preflight(interval);
        if (expectedCount === 0) {
          // Existing independent interval inverse: dense, aligned, zero minors.
          expect(changedInterval.available).toBe(true);
          const candidate = await JSZip.loadAsync(changedInterval.candidateBytes);
          const graph = await candidate.file(`graphs/${item.binding.graphId}/data.bin`).async('uint8array');
          expect(reader.extractAxisSemantics(reader.parseOuter(graph)).primaryY.minorTickDensity)
            .toEqual({ mode: 'automatic', spacing: 'equal', extent: 'full', storedSubdivisions: 0 });
        } else {
          expect(changedInterval.available).toBe(false);
        }
        expect(await prismDocument.sha256(item.source)).toBe(hash);
      });
  }

  for (const [name, component, count] of [['scatter', 'scatter', 9], ['line', 'line', 9], ['box-width', 'box', 4]]) {
    privateWitnessTest(test, 'GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR', 'directory', DIRECTORY_WITNESS_REASON)(
      `native preflight switches full-edge minor count authority both ways (${name})`, async () => {
        const { prismBinary: reader, prismDocument, prismWriter } = window.Shared;
        const directory = process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR;
        for (const [variant, sourceCount, next, observed] of [['auto-resaved', 'auto', 3, 3], ['explicit-resaved', 3, 'auto', count]]) {
          const item = await graphStyleFixture(`axis-minor-policy-${name}-${variant}`, component, component, directory);
          const original = reader.parseOuter(item.graphBinary);
          const range = reader.extractAxisRanges(original).primaryY;
          const fields = { tickInterval: range.majorTickInterval, tickStart: range.tickStart, minorTicks: true,
            minorTickSubdivisions: sourceCount, minorTickSpacing: 'equal', minorTickExtent: 'full' };
          Object.assign(item.payload.config, { yMin: String(range.min), yMax: String(range.max) });
          for (const [key, value] of Object.entries(fields)) {
            if (component === 'box') (item.payload.config.axis[key] ||= {}).y = value;
            else item.payload.config.axis[key + 'Y'] = value;
          }
          item.binding.savebackProof = await prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
          item.binding.savebackProof.prismGraphBinaryHash = await prismDocument.sha256(item.graphBinary);
          const hash = await prismDocument.sha256(item.source);
          const preflight = payload => prismWriter.preflight({ sourceBytes: item.source, descriptor: { baselineHash: hash },
            bindings: [{ tab: { id: 'minor-policy-owner', title: item.metadata.title, type: component, payload, layout: item.layout, uiState: null }, binding: item.binding }] });
          const baseline = JSON.parse(JSON.stringify(item.payload));
          const unchanged = await preflight(baseline);
          expect(unchanged.available).toBe(true);
          expect(unchanged.candidateBytes).toEqual(item.source);
          const changed = JSON.parse(JSON.stringify(baseline));
          if (component === 'box') changed.config.axis.minorTickSubdivisions.y = next;
          else changed.config.axis.minorTickSubdivisionsY = next;
          const result = await preflight(changed);
          if (!result.available) throw Error(JSON.stringify(result));
          const candidate = await JSZip.loadAsync(result.candidateBytes, { checkCRC32: true });
          const raw = await candidate.file(`graphs/${item.binding.graphId}/data.bin`).async('uint8array');
          const parsed = reader.parseOuter(raw);
          expect(reader.extractAxisSemantics(parsed).primaryY.minorTickDensity).toEqual(next === 'auto'
            ? { mode: 'automatic', spacing: 'equal', extent: 'full', storedSubdivisions: observed }
            : { mode: 'explicit', spacing: 'equal', extent: 'full', subdivisions: observed });
          const location = reader.locateAxisMinorTickFields(original, 'primaryY');
          const expected = new Uint8Array(item.graphBinary);
          const view = new DataView(expected.buffer);
          view.setUint32(location.modeOffset, next === 'auto' ? location.modeFlags | 1 : location.modeFlags & ~1, true);
          view.setUint16(location.countOffset, observed ? observed + 1 : 0, true);
          expect(raw).toEqual(expected);
          expect(reader.extractAxisRanges(parsed).primaryY).toEqual(range);
          const removedExtent = JSON.parse(JSON.stringify(baseline));
          if (component === 'box') delete removedExtent.config.axis.minorTickExtent.y;
          else delete removedExtent.config.axis.minorTickExtentY;
          expect((await preflight(removedExtent)).available).toBe(false);
          expect(await prismDocument.sha256(item.source)).toBe(hash);
        }
      });
  }

  for (const [name, component, stored] of [['policy-scatter-count-12', 'scatter', 12], ['effective-line-y-10', 'line', 10], ['effective-box-y-12', 'box', 12]]) {
    privateWitnessTest(test, 'GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR', 'directory', DIRECTORY_WITNESS_REASON)(
      `native preflight preserves clipped stored minor count until an ordinary edit (${name})`, async () => {
        const { prismBinary: reader, prismDocument, prismWriter, prismCodec } = window.Shared;
        const item = await graphStyleFixture(`axis-minor-${name}-resaved`, component, component, process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR);
        const original = reader.parseOuter(item.graphBinary);
        const range = reader.extractAxisRanges(original).primaryY;
        const fields = { tickInterval: range.majorTickInterval, tickStart: range.tickStart, minorTicks: true,
          minorTickSubdivisions: 9, minorTickSpacing: 'equal', minorTickExtent: 'full' };
        Object.assign(item.payload.config, { yMin: String(range.min), yMax: String(range.max) });
        const setField = (payload, key, value) => {
          if (component === 'box') (payload.config.axis[key] ||= {}).y = value;
          else payload.config.axis[key + 'Y'] = value;
        };
        for (const [key, value] of Object.entries(fields)) setField(item.payload, key, value);
        item.binding.savebackProof = await prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
        item.binding.savebackProof.prismGraphBinaryHash = await prismDocument.sha256(item.graphBinary);
        const hash = await prismDocument.sha256(item.source);
        const preflight = payload => prismWriter.preflight({ sourceBytes: item.source, descriptor: { baselineHash: hash },
          bindings: [{ tab: { id: 'minor-effective-owner', title: item.metadata.title, type: component, payload, layout: item.layout, uiState: null }, binding: item.binding }] });
        const baseline = JSON.parse(JSON.stringify(item.payload));
        const unchanged = await preflight(baseline);
        expect(unchanged.available).toBe(true);
        expect(unchanged.candidateBytes).toEqual(item.source);
        const width = JSON.parse(JSON.stringify(baseline));
        width.config.axis.strokeWidth = graphitixPixels(3);
        const widthResult = await preflight(width);
        if (!widthResult.available) throw Error(JSON.stringify(widthResult));
        const widthZip = await JSZip.loadAsync(widthResult.candidateBytes);
        const widthRaw = await widthZip.file(`graphs/${item.binding.graphId}/data.bin`).async('uint8array');
        const widthOuter = reader.parseOuter(widthRaw);
        expect(reader.extractAxisThickness(widthOuter).points).toBe(3);
        expect(reader.extractAxisSemantics(widthOuter).primaryY.minorTickDensity)
          .toEqual({ mode: 'explicit', spacing: 'equal', extent: 'full', subdivisions: 9, storedSubdivisions: stored });
        const changed = JSON.parse(JSON.stringify(baseline));
        setField(changed, 'minorTickSubdivisions', 3);
        const result = await preflight(changed);
        if (!result.available) throw Error(JSON.stringify(result));
        const candidate = await JSZip.loadAsync(result.candidateBytes, { checkCRC32: true });
        const raw = await candidate.file(`graphs/${item.binding.graphId}/data.bin`).async('uint8array');
        const expected = new Uint8Array(item.graphBinary);
        new DataView(expected.buffer).setUint16(reader.locateAxisMinorTickFields(original, 'primaryY').countOffset, 4, true);
        expect(raw).toEqual(expected);
        expect(reader.extractAxisSemantics(reader.parseOuter(raw)).primaryY.minorTickDensity)
          .toEqual({ mode: 'explicit', spacing: 'equal', extent: 'full', subdivisions: 3 });
        // The legacy inverse must not newly author a visually clipped count
        // in a now-recognized native profile, even without the full-edge owner.
        const pathName = '/payload/config/axis/minorTickSubdivisions' + (component === 'box' ? '/y' : 'Y');
        expect(() => prismCodec.patchAxisNumericFields(raw, [{ path: pathName, baseline: 3, value: 12 }], { component }))
          .toThrow('not visually representable');
        expect(await prismDocument.sha256(item.source)).toBe(hash);
      });
  }

  for (const [name, component, xCount, yCount] of [['scatter-x-fixed', 'scatter', 9, 3], ['line-x', 'line', 3, 3], ['scatter-width-xy', 'scatter', 3, 3], ['scatter-x-high', 'scatter', 9, 3]]) {
    privateWitnessTest(test, 'GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR', 'directory', DIRECTORY_WITNESS_REASON)(
      `native preflight composes independent full-edge XY count edits (${name})`, async () => {
        const { prismBinary: reader, prismDocument, prismWriter } = window.Shared;
        const item = await graphStyleFixture(`axis-minor-x-${name}-native`, component, component, process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR);
        const original = reader.parseOuter(item.graphBinary);
        const ranges = reader.extractAxisRanges(original);
        for (const [axis, role, count] of [['X', 'x', xCount], ['Y', 'primaryY', yCount]]) {
          const range = ranges[role];
          item.payload.config[axis.toLowerCase() + 'Min'] = String(range.min);
          item.payload.config[axis.toLowerCase() + 'Max'] = String(range.max);
          for (const [key, value] of Object.entries({ tickInterval: range.majorTickInterval, tickStart: range.tickStart,
            minorTicks: true, minorTickSubdivisions: count, minorTickSpacing: 'equal', minorTickExtent: 'full' })) {
            item.payload.config.axis[key + axis] = value;
          }
        }
        item.binding.savebackProof = await prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
        item.binding.savebackProof.prismGraphBinaryHash = await prismDocument.sha256(item.graphBinary);
        const hash = await prismDocument.sha256(item.source);
        const preflight = payload => prismWriter.preflight({ sourceBytes: item.source, descriptor: { baselineHash: hash },
          bindings: [{ tab: { id: 'xy-minor-owner', title: item.metadata.title, type: component, payload, layout: item.layout, uiState: null }, binding: item.binding }] });
        const baseline = JSON.parse(JSON.stringify(item.payload));
        const unchanged = await preflight(baseline);
        expect(unchanged.available).toBe(true);
        expect(unchanged.candidateBytes).toEqual(item.source);
        for (const changes of [{ X: 4 }, { Y: 5 }, { X: 4, Y: 5 }]) {
          const payload = JSON.parse(JSON.stringify(baseline));
          const expected = new Uint8Array(item.graphBinary);
          for (const [axis, count] of Object.entries(changes)) {
            payload.config.axis['minorTickSubdivisions' + axis] = count;
            const loc = reader.locateAxisMinorTickFields(original, axis === 'X' ? 'x' : 'primaryY');
            new DataView(expected.buffer).setUint16(loc.countOffset, count + 1, true);
          }
          const result = await preflight(payload);
          if (!result.available) throw Error(JSON.stringify(result));
          const zip = await JSZip.loadAsync(result.candidateBytes, { checkCRC32: true });
          const raw = await zip.file(`graphs/${item.binding.graphId}/data.bin`).async('uint8array');
          expect(raw).toEqual(expected);
        }
        const width = JSON.parse(JSON.stringify(baseline));
        width.config.axis.strokeWidth = graphitixPixels(3);
        const widthResult = await preflight(width);
        if (!widthResult.available) throw Error(JSON.stringify(widthResult));
        const widthZip = await JSZip.loadAsync(widthResult.candidateBytes);
        const widthRaw = await widthZip.file(`graphs/${item.binding.graphId}/data.bin`).async('uint8array');
        const after = reader.extractAxisSemantics(reader.parseOuter(widthRaw));
        const before = reader.extractAxisSemantics(original);
        expect(after.x.minorTickDensity).toEqual(before.x.minorTickDensity);
        expect(after.primaryY.minorTickDensity).toEqual(before.primaryY.minorTickDensity);
        for (const invalid of ['auto', 12]) {
          const payload = JSON.parse(JSON.stringify(baseline));
          payload.config.axis.minorTickSubdivisionsX = invalid;
          expect((await preflight(payload)).available).toBe(false);
        }
        const rangeEdit = JSON.parse(JSON.stringify(baseline));
        rangeEdit.config.xMax = String(ranges.x.max + 1);
        expect((await preflight(rangeEdit)).available).toBe(false);
      });
  }

  privateWitnessTest(test, 'GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR', 'directory', DIRECTORY_WITNESS_REASON)(
    'native automatic minor geometry refuses unqualified final length and stale cached density', async () => {
      const { prismBinary: reader, prismCodec: codec } = window.Shared;
      const read = async name => {
        const source = fs.readFileSync(path.join(process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR, name + '.prism'));
        const zip = await JSZip.loadAsync(source, { checkCRC32: true });
        const doc = JSON.parse(await zip.file('document.json').async('string'));
        return zip.file(`graphs/${doc.sheets.graphs[0]}/data.bin`).async('uint8array');
      };
      const raw = await read('axis-minor-lattice-scatter-nine-native');
      const original = reader.parseOuter(raw);
      const length = reader.extractAxisGeometry(original).y.cssPixelsAt96Dpi;
      expect(() => codec.patchAxisNumericFields(raw, [{ path: '/layout/svgBox/dataset/cartesianAxisLengthY', value: length + 96 }],
        { component: 'scatter' })).toThrow('qualified final-geometry transaction');
      const stale = await read('axis-minor-auto-geometry-scatter-y-1800');
      expect(reader.extractAxisSemantics(reader.parseOuter(stale)).primaryY.minorTickDensity.storedSubdivisions).toBe(0);
      expect(() => codec.patchAxisNumericFields(stale, [{ path: '/payload/config/axis/minorTickSubdivisionsY',
        baseline: 'auto', value: 3, minorDensityAuthority: 'full' }], { component: 'scatter' }))
        .toThrow('stale automatic minor tick cache requires an independently qualified inverse');
    });

  privateWitnessTest(test, 'GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR', 'directory', DIRECTORY_WITNESS_REASON)(
    'native automatic X minor policy retains source authority without granting unqualified writes', async () => {
      const { prismBinary: reader, prismDocument, prismWriter, prismCodec: codec } = window.Shared;
      const item = await graphStyleFixture('axis-minor-auto-geometry-scatter-x-1800', 'scatter', 'scatter', process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR);
      const original = reader.parseOuter(item.graphBinary);
      const ranges = reader.extractAxisRanges(original);
      for (const [axis, role] of [['X', 'x'], ['Y', 'primaryY']]) {
        const range = ranges[role];
        item.payload.config[axis.toLowerCase() + 'Min'] = String(range.min);
        item.payload.config[axis.toLowerCase() + 'Max'] = String(range.max);
        for (const [key, value] of Object.entries({ tickInterval: range.majorTickInterval, tickStart: range.tickStart,
          minorTicks: true, minorTickSubdivisions: 'auto', minorTickSpacing: 'equal', minorTickExtent: 'full' })) {
          item.payload.config.axis[key + axis] = value;
        }
      }
      item.binding.savebackProof = await prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
      item.binding.savebackProof.prismGraphBinaryHash = await prismDocument.sha256(item.graphBinary);
      const hash = await prismDocument.sha256(item.source);
      const preflight = payload => prismWriter.preflight({ sourceBytes: item.source, descriptor: { baselineHash: hash },
        bindings: [{ tab: { id: 'xy-auto-owner', title: item.metadata.title, type: 'scatter', payload,
          layout: item.layout, uiState: null }, binding: item.binding }] });
      const unchanged = await preflight(item.payload);
      expect(unchanged.available).toBe(true);
      expect(unchanged.candidateBytes).toEqual(item.source);
      // A width-only edit in this exact geometry-dependent profile already
      // has a native path. Future physical tick projection must preserve it.
      const wider = JSON.parse(JSON.stringify(item.payload));
      wider.config.axis.strokeWidth = 2.8744;
      const widthCopy = await preflight(wider);
      expect(widthCopy.available).toBe(true);
      const saved = await JSZip.loadAsync(widthCopy.candidateBytes, { checkCRC32: true });
      const member = `graphs/${item.binding.graphId}/data.bin`;
      const after = reader.parseOuter(await saved.file(member).async('uint8array'));
      expect(reader.extractAxisThickness(after).points).toBe(2);
      expect(reader.extractAxisTickLengths(after)).toEqual(reader.extractAxisTickLengths(original));
      expect(reader.extractAxisGeometry(after)).toEqual(reader.extractAxisGeometry(original));
      for(const role of ['x', 'primaryY']) {
        expect(reader.extractAxisSemantics(after)[role].minorTickDensity)
          .toEqual(reader.extractAxisSemantics(original)[role].minorTickDensity);
      }
      for(const [name, file] of Object.entries(item.zip.files)) {
        if(!file.dir && name !== member) expect(await saved.file(name).async('uint8array')).toEqual(await file.async('uint8array'));
      }
      for (const edit of [
        payload => { payload.config.axis.minorTickSubdivisionsX = 4; },
        payload => { payload.config.axis.tickIntervalX = 10; },
        payload => { payload.config.xMax = '16'; }
      ]) {
        const payload = JSON.parse(JSON.stringify(item.payload));
        edit(payload);
        const result = await preflight(payload);
        expect(result.available).toBe(false);
        expect(result.candidateBytes).toBeUndefined();
      }
      expect(() => codec.patchAxisNumericFields(item.graphBinary, [{ path: '/layout/svgBox/dataset/cartesianAxisLengthX', value: 192 }],
        { component: 'scatter' })).toThrow('qualified final-geometry transaction');
      expect(() => codec.patchAxisNumericFields(item.graphBinary, [{ path: '/payload/config/axis/minorTickSubdivisionsX',
        baseline: 'auto', value: 4, minorDensityAuthority: 'full' }], { component: 'scatter' })).toThrow('full-edge minor policy is not qualified');
      expect(await prismDocument.sha256(item.source)).toBe(hash);
    });

  privateWitnessTest(test, 'GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR', 'directory', DIRECTORY_WITNESS_REASON)(
    'physical Scatter marker saveback requires one exact manual owner size and preserves historical nominal proofs', async () => {
      const {prismBinary: reader, prismDocument, prismWriter} = window.Shared;
      const item = await graphStyleFixture('scatter-6-resaved','scatter','scatter',process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR);
      const original = reader.parseOuter(item.graphBinary);
      expect(reader.extractCalibratedXYMarkerProfile(original)?.component).toBe('scatter');
      expect(item.labels).toHaveLength(1);
      const label = item.labels[0];
      const config = item.payload.config;
      item.binding.sourceFormat = 'prism';
      delete config.labelStyles[label].size;
      Object.assign(config,{markerSizePolicy:'fixed',dotSize:'5.76',dotSizeOverrideEnabled:true,dotSizeOverrideRaw:5.76});
      const prove = async () => {
        item.binding.savebackProof = await prismDocument.createSavebackProof(item.payload,item.layout,item.metadata);
        item.binding.savebackProof.prismGraphBinaryHash = await prismDocument.sha256(item.graphBinary);
      };
      await prove();
      const hash = await prismDocument.sha256(item.source);
      const preflight = async change => {
        const payload = JSON.parse(JSON.stringify(item.payload));
        change(payload.config);
        return prismWriter.preflight({sourceBytes:item.source,descriptor:{baselineHash:hash},bindings:[{
          tab:{id:'physical-scatter',title:item.metadata.title,type:'scatter',payload,layout:item.layout,uiState:null},binding:item.binding
        }]});
      };
      const changeSize = (c,size) => Object.assign(c,{dotSize:String(size),dotSizeOverrideRaw:size});
      const accepted = await preflight(c=>changeSize(c,9.6));
      if(!accepted.available) throw new Error(JSON.stringify(accepted.changes));
      const zip = await JSZip.loadAsync(accepted.candidateBytes,{checkCRC32:true});
      const member = `graphs/${item.binding.graphId}/data.bin`;
      const expected = original.bytes.slice();
      const view = new DataView(expected.buffer,expected.byteOffset,expected.byteLength);
      for(const field of Object.values(reader.locateSeriesStyleFields(original))){
        view.setUint8(field.symbolSize.offset,10);
        view.setUint8(field.plotRecordStart+62,10);
        view.setFloat32(field.explicitSymbolSize.offset,10,true);
      }
      expect(await zip.file(member).async('uint8array')).toEqual(expected);
      for(const [name,file] of Object.entries(item.zip.files)){
        if(!file.dir && name!==member) expect(await zip.file(name).async('uint8array')).toEqual(await file.async('uint8array'));
      }
      for(const change of [
        c=>changeSize(c,9.61),
        c=>{c.dotSizeOverrideRaw=9.6;},
        c=>{c.dotSize='9.6';},
        c=>{changeSize(c,9.6);c.dotSizeOverrideEnabled=false;},
        c=>{changeSize(c,9.6);c.labelStyles[label].size=2.88;},
        c=>{c.labelStyles[label].size=9.6;},
        c=>{delete c.markerSizePolicy;changeSize(c,9.6);}
      ]){
        const rejected=await preflight(change);
        expect(rejected.available).toBe(false);
        expect(rejected.candidateBytes).toBeUndefined();
      }
      delete config.markerSizePolicy;
      delete config.dotSizeOverrideEnabled;
      delete config.dotSizeOverrideRaw;
      config.dotSize='6';
      config.labelStyles[label].size=6;
      await prove();
      const legacy=await preflight(c=>{c.labelStyles[label].size=7;});
      if(!legacy.available) throw new Error(JSON.stringify(legacy.changes));
      const legacyZip=await JSZip.loadAsync(legacy.candidateBytes,{checkCRC32:true});
      const legacyOuter=reader.parseOuter(await legacyZip.file(member).async('uint8array'));
      expect(reader.extractSeriesStyles(legacyOuter,null)[0].symbolSize).toBe(7);
      expect(reader.extractCalibratedXYMarkerProfile(legacyOuter)).toBeNull();
      const unqualified=await preflight(c=>{c.dotSizeOverrideRaw=7;});
      expect(unqualified.available).toBe(false);
      expect(await prismDocument.sha256(item.source)).toBe(hash);
    });

  privateWitnessTest(test, 'GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR', 'directory', DIRECTORY_WITNESS_REASON)(
    'calibrated native marker recognition rejects automatic width, size, mismatched mirrors and unsupported nominal choices', async () => {
      const {prismBinary: reader, prismCapabilities: capabilities} = window.Shared;
      for(const type of ['line','scatter']){
        const item=await graphStyleFixture(type+'-3-resaved',type,type,process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR);
        const outer=reader.parseOuter(item.graphBinary);
        const profile=reader.extractCalibratedXYMarkerProfile(outer);
        expect(profile.component).toBe(type);
        expect(profile.series.every(s=>s.nominal===3)).toBe(true);
        const field=Object.values(reader.locateSeriesStyleFields(outer))[0];
        for(const modify of [
          d=>d.setFloat32(field.explicitSymbolSize.offset,-3,true),
          d=>d.setUint8(field.symbolSize.offset,6),
          d=>d.setUint8(field.plotRecordStart+62,6),
          d=>{d.setFloat32(field.explicitSymbolSize.offset,7,true);d.setUint8(field.symbolSize.offset,7);d.setUint8(field.plotRecordStart+62,7);},
          ...(type==='line'?[d=>d.setFloat32(field.styleRecordStart+261,-12,true)]:[])
        ]){
          const bytes=outer.bytes.slice();
          modify(new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength));
          expect(reader.extractCalibratedXYMarkerProfile(reader.parseOuter(bytes))).toBeNull();
        }
      }
      for(const [nominal,radius] of [[3,2.88],[6,5.76],[10,9.6]]){
        expect(capabilities.projectCalibratedXYMarkerRadius(nominal)).toBe(radius);
        expect(capabilities.invertCalibratedXYMarkerRadius(radius)).toBe(nominal);
      }
      expect(capabilities.projectCalibratedXYMarkerRadius(7)).toBeNull();
      expect(capabilities.invertCalibratedXYMarkerRadius(9.61)).toBeNull();
    });

  privateWitnessTest(test, 'GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR', 'directory', DIRECTORY_WITNESS_REASON)(
    'calibrated physical XY tick paint retains the native width inverse and rejects unqualified edits', async () => {
      const {prismBinary: reader, prismCapabilities: capabilities, prismDocument, prismWriter} = window.Shared;
      const item = await graphStyleFixture('axis-minor-auto-geometry-scatter-x-1800', 'scatter', 'scatter', process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR);
      const original = reader.parseOuter(item.graphBinary);
      const profile = reader.extractCalibratedXYTickPaintProfile(original);
      expect(profile).toEqual({strokeUnits: 12, codes: {x: 3, y: 3}});
      const paint = capabilities.projectCalibratedXYTickPaint(profile);
      expect(paint.strokeWidth).toBe(1.92);
      for(const [axis, role] of [['x', 'x'], ['y', 'primaryY']]){
        const suffix = axis.toUpperCase();
        const range = reader.extractAxisRanges(original)[role];
        Object.assign(item.payload.config, {[axis + 'Min']: String(range.min), [axis + 'Max']: String(range.max)});
        Object.assign(item.payload.config.axis, Object.fromEntries(Object.entries({
          tickInterval: range.majorTickInterval, tickStart: range.tickStart, minorTicks: true,
          minorTickSubdivisions: 'auto', minorTickSpacing: 'equal', minorTickExtent: 'full', ...paint[axis]
        }).map(([key, value]) => [key + suffix, value])));
      }
      item.payload.config.axis.strokeWidth = paint.strokeWidth;
      require('../../js/shared/cartesianAxisPresentation.js');
      item.payload.config.axisPresentation2d = window.Shared.cartesianAxisPresentation.normalize(reader.extractCartesianAxisPresentation(original));
      item.payload.config.axisPresentation2d.scaleBars.endCaps = false;
      item.binding.sourceFormat = 'prism';
      item.binding.savebackProof = await prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
      item.binding.savebackProof.prismGraphBinaryHash = await prismDocument.sha256(item.graphBinary);
      const hash = await prismDocument.sha256(item.source);
      const preflight = payload => prismWriter.preflight({sourceBytes: item.source, descriptor: {baselineHash: hash},
        bindings: [{tab: {id: 'xy-physical-owner', title: item.metadata.title, type: 'scatter', payload,
          layout: item.layout, uiState: null}, binding: item.binding}]});
      const unchanged = await preflight(item.payload);
      if(!unchanged.available) throw new Error(JSON.stringify(unchanged.changes));
      expect(unchanged.available).toBe(true);
      expect(unchanged.candidateBytes).toEqual(item.source);
      const wider = JSON.parse(JSON.stringify(item.payload));
      wider.config.axis.strokeWidth = 2.88;
      const result = await preflight(wider);
      expect(result.available).toBe(true);
      const zip = await JSZip.loadAsync(result.candidateBytes, {checkCRC32: true});
      const member = `graphs/${item.binding.graphId}/data.bin`;
      const after = reader.parseOuter(await zip.file(member).async('uint8array'));
      expect(reader.extractCalibratedXYTickPaintProfile(after)).toEqual({strokeUnits: 18, codes: {x: 3, y: 3}});
      expect(reader.extractAxisThickness(after).points).toBe(2);
      expect(reader.extractAxisGeometry(after)).toEqual(reader.extractAxisGeometry(original));
      expect(reader.extractAxisTickLengths(after)).toEqual(reader.extractAxisTickLengths(original));
      for(const role of ['x', 'primaryY']){
        expect(reader.extractAxisSemantics(after)[role].minorTickDensity).toEqual(reader.extractAxisSemantics(original)[role].minorTickDensity);
      }
      for(const [name, file] of Object.entries(item.zip.files)){
        if(!file.dir && name !== member) expect(await zip.file(name).async('uint8array')).toEqual(await file.async('uint8array'));
      }
      for(const [edit, check] of [
        [p => Object.assign(p.config.axis,{majorTickLengthX:9.6,minorTickLengthPercentX:50}),
          o => expect(reader.extractCalibratedXYTickPaintProfile(o)).toEqual({strokeUnits:12,codes:{x:4,y:3}})],
        [p => {p.config.axis.minorTickSubdivisionsY=3;},
          o => expect(reader.extractAxisSemantics(o).primaryY.minorTickDensity).toEqual({mode:'explicit',spacing:'equal',extent:'full',subdivisions:3})],
        [p => {p.config.axis.tickIntervalY=10;},
          o => expect(reader.extractAxisRanges(o).primaryY.majorTickInterval).toBe(10)],
        ...['plain','mirrored','inward'].map(frame => [p => {p.config.axisPresentation2d.frameStyle=frame; p.config.showFrame=true;},
          o => expect(reader.extractCartesianAxisPresentation(o).frameStyle).toBe(frame)]),
        ...['x','y','neither'].map(visibility => [p => {p.config.axisPresentation2d.axisVisibility=visibility;},
          o => expect(reader.extractCartesianAxisPresentation(o).axisVisibility).toBe(visibility)])
      ]){
        const payload=JSON.parse(JSON.stringify(item.payload));
        edit(payload);
        const candidate=await preflight(payload);
        if(!candidate.available) throw new Error(JSON.stringify(candidate.changes || candidate.reason));
        const copy=await JSZip.loadAsync(candidate.candidateBytes,{checkCRC32:true});
        const outer=reader.parseOuter(await copy.file(member).async('uint8array'));
        expect(reader.extractCalibratedXYTickPaintProfile(outer)).not.toBeNull();
        check(outer);
        for(const [name,file] of Object.entries(item.zip.files)){
          if(!file.dir && name!==member) expect(await copy.file(name).async('uint8array')).toEqual(await file.async('uint8array'));
        }
      }
      for(const patch of [{strokeWidth: 1.44}, {strokeWidth: 2.8744}, {majorTickLengthX: 9.6},
        {minorTickLengthPercentX: 50}, {tickLengthReferenceX: null}, {minorTickStrokeX: null}]){
        const payload = JSON.parse(JSON.stringify(item.payload));
        Object.assign(payload.config.axis, patch);
        const refused = await preflight(payload);
        expect(refused.available).toBe(false);
        expect(refused.candidateBytes).toBeUndefined();
      }
      // Independent native scale-bar bits are meaningful with both axes hidden.
      const {prismCodec: codec} = window.Shared;
      const barPath = '/payload/config/axisPresentation2d/scaleBars/';
      const visibilityPath = '/payload/config/axisPresentation2d/axisVisibility';
      const options = { component: 'scatter', sourceFormat: 'prism' };
      const base = [{path:visibilityPath,baseline:'both',value:'neither'},
        {path:barPath+'enabled',baseline:false,value:true}];
      for(const axis of ['x','y']){
        const payload=JSON.parse(JSON.stringify(item.payload));
        payload.config.axisPresentation2d.axisVisibility='neither';
        payload.config.axisPresentation2d.scaleBars={enabled:true,axes:axis,endCaps:false};
        const result=await preflight(payload);
        if(!result.available) throw new Error(JSON.stringify(result.changes));
        const archive=await JSZip.loadAsync(result.candidateBytes,{checkCRC32:true});
        const bytes=await archive.file(member).async('uint8array');
        expect(reader.extractCartesianAxisPresentation(reader.parseOuter(bytes)))
          .toEqual({frameStyle:'none',axisVisibility:'neither',scaleBars:{enabled:true,axes:axis}});
        const header=original.records.find(r=>r.type===0x0013&&r.size===48&&r.depth===2);
        expect([...bytes.keys()].filter(i=>bytes[i]!==item.graphBinary[i])).toEqual([header.start+29]);
        expect(codec.readAxisNumericBaseline(bytes,barPath+'axes',options)).toEqual({found:true,value:axis});
        const both=codec.patchAxisNumericFields(bytes,[{path:barPath+'axes',baseline:axis,value:null}],options).after;
        expect(reader.extractCartesianAxisPresentation(reader.parseOuter(both)).scaleBars).toEqual({enabled:true});
        expect(()=>codec.patchAxisNumericFields(item.graphBinary,[...base,{path:barPath+'axes',value:axis}],{...options,sourceFormat:'pzfx'})).toThrow('qualified continuous XY');
        delete payload.config.axisPresentation2d.scaleBars.endCaps;
        expect((await preflight(payload)).available).toBe(false);
      }
      expect(await prismDocument.sha256(item.source)).toBe(hash);
    });

  privateWitnessTest(test, 'GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR', 'directory', DIRECTORY_WITNESS_REASON)(
    'physical axis title references use a signed native lattice and refuse unsupported appearance changes', async () => {
      const {prismBinary: reader, prismCodec: codec, prismDocument, prismWriter} = window.Shared;
      const item=await graphStyleFixture('axis-title-distance-source','scatter','scatter',process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR);
      const options={component:'scatter',sourceFormat:'prism',formatVersion:'1-2-0'};
      const outer=reader.parseOuter(item.graphBinary);
      const fields=['xLabel','yLabel'].map(role=>({role,path:`/payload/config/labelPositions/${role}`,located:reader.locateAxisTitleDistance(outer,role)}));
      const original=Object.fromEntries(fields.map(({role,located})=>[role,located.value]));
      expect(original).toEqual({xLabel:{mode:'distance',reference:'outer-edge',distancePx:32.64},yLabel:{mode:'distance',reference:'center',distancePx:34.08}});
      const edits=fields.map(({role,path,located},i)=>({path,baseline:located.value,value:{...located.value,distancePx:[38.56,40.96][i]}}));
      const result=codec.patchNativeFieldContracts(item.graphBinary,edits,options);
      for(const edit of edits) expect(codec.readNativeFieldBaseline(result.after,edit.path,options)).toEqual({found:true,value:edit.value});
      const permitted=new Set(fields.flatMap(({located})=>[located.field.offset,located.field.offset+1]));
      expect([...result.after.keys()].filter(i=>result.after[i]!==item.graphBinary[i]).every(i=>permitted.has(i))).toBe(true);
      const x=edits[0];
      for(const value of [null,{...x.value,reference:'center'},{...x.value,distancePx:38.57},{...x.value,distancePx:Infinity},{...x.value,extra:true}]){
        expect(()=>codec.patchNativeFieldContracts(item.graphBinary,[{...x,value}],options)).toThrow('verified physical reference');
      }
      expect(()=>codec.patchNativeFieldContracts(item.graphBinary,[x],{...options,sourceFormat:'pzfx'})).toThrow('profile');
      expect(()=>codec.patchNativeFieldContracts(item.graphBinary,[x],{...options,formatVersion:'1-1-0'})).toThrow('profile');
      expect(()=>codec.patchNativeFieldContracts(item.graphBinary,[x],{...options,component:'box'})).toThrow('profile');
      item.binding.sourceFormat='prism';
      item.payload.config.labelPositions=original;
      require('../../js/shared/cartesianAxisPresentation.js');
      item.payload.config.axisPresentation2d=window.Shared.cartesianAxisPresentation.normalize(reader.extractCartesianAxisPresentation(outer));
      item.binding.savebackProof=await prismDocument.createSavebackProof(item.payload,item.layout,item.metadata);
      item.binding.savebackProof.prismGraphBinaryHash=await prismDocument.sha256(item.graphBinary);
      const hash=await prismDocument.sha256(item.source);
      const preflight=payload=>prismWriter.preflight({sourceBytes:item.source,descriptor:{baselineHash:hash},bindings:[{tab:{id:'title-owner',title:item.metadata.title,type:'scatter',payload,layout:item.layout,uiState:null},binding:item.binding}]});
      for(const change of [payload=>{payload.config.labelPositions.xLabel=null;},payload=>{payload.config.labelPositions.xLabel={...original.xLabel,distancePx:38.57};},payload=>{payload.config.axisPresentation2d.scaleBars.position={xPx:-24,yPx:20};}]){
        const payload=JSON.parse(JSON.stringify(item.payload)); change(payload);
        const refused=await preflight(payload); expect(refused.available).toBe(false); expect(refused.candidateBytes).toBeUndefined();
      }
      expect(await prismDocument.sha256(item.source)).toBe(hash);
    });

  privateWitnessTest(test,'GRAPHITIX_PRISM_SCALE_BAR_AUTHORITY_DIR','directory',DIRECTORY_WITNESS_REASON)(
    'scale-bar transactions preserve source-owned objects, reject forged mirrors and retain interval authority', async()=>{
      const {prismBinary:reader,prismCodec:codec}=window.Shared;
      const directory=process.env.GRAPHITIX_PRISM_SCALE_BAR_AUTHORITY_DIR;
      const field='/payload/config/axisPresentation2d/scaleBars/bars';
      const options={component:'scatter',sourceFormat:'prism',formatVersion:'1-2-0'};
      const raw=name=>new Uint8Array(fs.readFileSync(path.join(directory,name+'.bin')));
      const inspect=bytes=>{
        const outer=reader.parseOuter(bytes),tree=reader.parsePropertyTree(pako.inflate(reader.extractZvalFrame(outer).payload));
        return {outer,tree,located:reader.locateCartesianScaleBarPlacement(outer,tree)};
      };
      const source=raw('prism-c02-text-geometry-20261214-bars-scatter-short-resaved');
      const original=source.slice(),before=inspect(source);
      expect(before.located.manualBars).toEqual({});
      const value=inspect(raw('short-explicit-xy-moved')).located.manualBars;
      const patch=codec.patchNativeFieldContracts(source,[{path:field,baseline:{},value}],options);
      const after=inspect(patch.after);
      expect(after.located.manualBars).toEqual(value);
      expect(after.located.properties.slice(0,-2)).toEqual(before.located.properties);
      expect(after.located.properties).toHaveLength(before.located.properties.length+2);
      const mutable=new Set(before.located.spines.map(spine=>spine.recordOffset));
      const objects=reader.extractGraphObjectTree(before.outer).objects;
      const resultObjects=reader.extractGraphObjectTree(after.outer).objects;
      const objectBytes=(outer,object)=>{
        const start=object.recordOffset,close=outer.records.find(record=>record.offset>start&&record.type===0x4020&&record.depth===3);
        return outer.bytes.slice(start,close.start);
      };
      for(const [index,object] of objects.entries())if(!mutable.has(object.recordOffset)){
        expect(objectBytes(after.outer,resultObjects[index])).toEqual(objectBytes(before.outer,object));
      }
      expect(codec.patchNativeFieldContracts(patch.after,[{path:field,baseline:value,value}],options).after).toEqual(patch.after);
      expect(source).toEqual(original);
      // Creating explicit bars and changing the frame is one final-state
      // transaction. The old implicit profile already owns its axis lattice;
      // newly created geometry must use the final frame and intervals.
      const implicitResize=codec.patchGraphGeometryFields(source,[{
        path:'/layout/svgBox/dataset/cartesianAxisLengthY',value:208
      }],[{path:field,baseline:{},value}],options);
      const implicitState=inspect(implicitResize.after);
      expect(implicitState.located.manualBars).toEqual(value);
      expect(reader.extractAxisGeometry(implicitState.outer).y.cssPixelsAt96Dpi).toBe(208);
      expect(reader.extractAxisSemantics(implicitState.outer)).toEqual(reader.extractAxisSemantics(before.outer));
      expect(reader.extractAxisRanges(implicitState.outer)).toEqual(reader.extractAxisRanges(before.outer));
      for(const [index,axis] of ['x','y'].entries()){
        const range=reader.extractAxisRanges(implicitState.outer)[index?'primaryY':'x'];
        const rect=implicitState.located.owners[axis].object.rectTuple[2];
        expect(rect[index+2]-rect[index]).toBe(Math.floor(implicitState.located.frame.units[index]*range.majorTickInterval/(range.max-range.min)));
      }
      expect(()=>codec.patchGraphGeometryFields(source,[{path:'/layout/svgBox/dataset/cartesianAxisLengthY',value:384}],
        [{path:field,baseline:{},value}],options)).toThrow('qualified final-geometry transaction');
      expect(source).toEqual(original);
      const moved=raw('short-explicit-x-moved'),baseline=inspect(moved).located.manualBars;
      const forward=codec.patchNativeFieldContracts(moved,[{path:field,baseline,value}],options);
      expect(codec.patchNativeFieldContracts(forward.after,[{path:field,baseline:value,value:baseline}],options).after).toEqual(moved);
      const interval=inspect(raw('interval-witness-xy-interval-3-2-resaved'));
      expect(interval.located.manualBars).toEqual(inspect(raw('interval-witness-xy-translation-resaved')).located.manualBars);
      expect(reader.extractAxisRanges(interval.outer).x.majorTickInterval).toBe(3);
      expect(reader.extractAxisRanges(interval.outer).primaryY.majorTickInterval).toBe(2);
      // Changing shared axis paint must update its dependent, explicitly
      // positioned scale-bar strokes without touching their cached lengths.
      const strokePath='/payload/config/axis/strokeWidth';
      const width=window.Shared.prismCapabilities.strokeWidthToCssPixels;
      const strokeEdit={path:strokePath,baseline:width(1),value:width(2)};
      const composed=codec.patchGraphGeometryFields(moved,[strokeEdit],[{path:field,baseline,value}],options);
      const composedState=inspect(composed.after);
      expect(composedState.located.manualBars).toEqual(value);
      expect(reader.extractAxisThickness(composedState.outer).points).toBe(2);
      expect(reader.extractAxisSemantics(composedState.outer)).toEqual(reader.extractAxisSemantics(inspect(moved).outer));
      for(const axis of ['x','y']){
        const owner=composedState.located.owners[axis],previous=inspect(moved).located.owners[axis];
        const extent=rect=>rect[2]-rect[0]+rect[3]-rect[1];
        expect(extent(owner.object.rectTuple[2])).toBe(extent(previous.object.rectTuple[2]));
        expect(owner.strokeLocation.encodedValue).toBe(18);
      }
      const reverse=codec.patchGraphGeometryFields(composed.after,[{...strokeEdit,baseline:width(2),value:width(1)}],
        [{path:field,baseline:value,value:baseline}],options);
      // An authored thickness edit deliberately retires automatic stroke
      // authority. The inverse must preserve every other original byte.
      const expectedReverse=moved.slice(),reverseView=new DataView(expectedReverse.buffer);
      for(const mode of reader.locateAxisThicknessModeRecords(inspect(moved).outer)){
        reverseView.setUint32(mode.offset,mode.flags & ~2,true);
      }
      expect(reverse.after).toEqual(expectedReverse);
      const resizePath='/layout/svgBox/dataset/cartesianAxisLengthY';
      const resized=codec.patchGraphGeometryFields(moved,[{path:resizePath,value:208}],
        [{path:field,baseline,value}],options);
      const resizedState=inspect(resized.after);
      expect(resizedState.located.manualBars).toEqual(value);
      expect(reader.extractAxisGeometry(resizedState.outer).y.cssPixelsAt96Dpi).toBe(208);
      expect(reader.extractAxisRanges(resizedState.outer)).toEqual(reader.extractAxisRanges(inspect(moved).outer));
      expect(reader.extractAxisSemantics(resizedState.outer)).toEqual(reader.extractAxisSemantics(inspect(moved).outer));
      const resizeReverse=codec.patchGraphGeometryFields(resized.after,[{path:resizePath,value:192}],
        [{path:field,baseline:value,value:baseline}],options);
      expect(resizeReverse.after).toEqual(moved);
      expect(()=>codec.patchGraphGeometryFields(moved,[{path:resizePath,value:384}],[],options))
        .toThrow('qualified final-geometry transaction');
      for(const mutate of [
        (view,owner)=>view.setUint16(owner.parent.start+26,0,true),
        (view,owner)=>view.setInt32(owner.layout.start+48,123,true),
        (view,owner)=>view.setInt32(owner.layout.start+76,123,true),
        (view,owner)=>view.setUint8(owner.stroke.start+12,0)
      ]){
        const forged=patch.after.slice(),owner=after.located.owners.y;
        mutate(new DataView(forged.buffer),owner);
        expect(codec.readNativeFieldBaseline(forged,field,options)).toEqual({found:false});
        expect(()=>codec.patchNativeFieldContracts(forged,[{path:field,value}],options)).toThrow('profile');
        expect(()=>codec.patchGraphGeometryFields(forged,[strokeEdit],[],options)).toThrow('ownership');
      }
      const swapped=new Map(after.tree),rows=after.located.properties.slice();
      [rows[rows.length-2],rows[rows.length-1]]=[rows[rows.length-1],rows[rows.length-2]];
      swapped.set('SEDObject_Array',rows);
      expect(codec.readNativeFieldBaseline(codec.replacePropertyTree(patch.after,swapped).after,field,options)).toEqual({found:false});
      expect(()=>codec.patchNativeFieldContracts(source,[{path:field,baseline:value,value}],options)).toThrow('baseline');
      for(const invalid of [{x:{length:5}},{x:{anchor:{xPx:-67.51,yPx:65.28}}},{z:{anchor:{xPx:0,yPx:0}}}]){
        expect(()=>codec.patchNativeFieldContracts(source,[{path:field,baseline:{},value:invalid}],options)).toThrow();
      }
    });

  test('native preflight refuses a retired automatic major spacing observation', async () => {
    const item = await graphStyleFixture('axis-major-spacing-stale', 'scatter');
    Object.assign(item.payload.config, { yMin: '0', yMax: '30' });
    Object.assign(item.payload.config.axis, {
      tickIntervalY: null, tickStartY: null,
      autoRangeHintY: { min: null, max: null, logBase: 0, tickInterval: 10, tickStart: 0 }
    });
    const { prismDocument, prismWriter } = window.Shared;
    item.binding.savebackProof = await prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
    item.binding.savebackProof.prismGraphBinaryHash = await prismDocument.sha256(item.graphBinary);
    const preflight = async () => prismWriter.preflight({ sourceBytes: item.source,
      descriptor: { baselineHash: await prismDocument.sha256(item.source) },
      bindings: [{ tab: { id: 'spacing-owner', title: item.metadata.title,
        type: 'scatter', payload: item.payload, layout: item.layout, uiState: null }, binding: item.binding }] });
    const unchanged = await preflight();
    expect(unchanged.available).toBe(true);
    expect(unchanged.candidateBytes).toEqual(item.source);
    item.payload.config.axis.autoRangeHintY = null;
    const retired = await preflight();
    expect(retired.available).toBe(false);
    expect(JSON.stringify(retired)).toContain('The original automatic major tick observation changed');
    item.payload.config.axis.tickIntervalY = 5;
    const explicit = await preflight();
    expect(explicit.available).toBe(true);
    const zip = await JSZip.loadAsync(explicit.candidateBytes);
    const raw = await zip.file('graphs/' + item.binding.graphId + '/data.bin').async('uint8array');
    expect(window.Shared.prismBinary.extractAxisSemantics(window.Shared.prismBinary.parseOuter(raw)).primaryY.majorTickSpacing)
      .toEqual({ mode: 'explicit' });
  });

  test('redundant sheet input references do not redirect a native series edit',async()=>{
    const item=await graphStyleFixture('scatter-graph','scatter');
    expect(item.labels.length).toBeGreaterThan(1);
    const graphPath=`graphs/${item.binding.graphId}/sheet.json`;
    const graph=await readJson(item.zip,graphPath);
    const baseline=await window.Shared.prismBinary.inspect(item.graphBinary,bytes=>pako.inflate(bytes));
    graph.inputDataSets.splice(1,0,graph.inputDataSets[0]);
    item.zip.file(graphPath,JSON.stringify(graph));
    item.binding.graphDatasetIds=graph.inputDataSets.slice();
    item.source=await item.zip.generateAsync({type:'uint8array'});
    const label=item.labels[1];
    const saved=await saveStyleFixture(item,config=>{
      config.labelStyles[label].fill='#123456';
      config.labelColors[label]='#123456';
    });
    expect(saved.info.seriesStyles.find(style=>style.dataSetIndex===1).symbolColor.hex.toLowerCase()).toBe('#123456');
    expect(saved.info.seriesStyles.find(style=>style.dataSetIndex===0).symbolColor.hex)
      .toBe(baseline.seriesStyles.find(style=>style.dataSetIndex===0).symbolColor.hex);
  });

  const separatorPath = '/payload/config/axis/categoricalSeparators';
  const separator = (ordinal, points = 1) => ({
    before: [ordinal - 1], after: [ordinal], lineColor: '#000000',
    lineWidth: graphitixPixels(points), linePattern: 'dashed', lineTransparency: 0
  });

  async function separatorFixture(source, selection = {}) {
    const item = await makeBinding(source, selection);
    const options = { component: 'box', tableFormat: 'column',
      sourceDatasetIds: item.binding.viewDatasetIds,
      graphDatasetIds: item.binding.graphDatasetIds,
      seriesIndices: item.binding.viewDatasetIds.map(id => item.binding.graphDatasetIds.indexOf(id)) };
    const baseline = window.Shared.prismCodec.readCategoricalSeparatorsBaseline(item.graphBinary, separatorPath, options);
    expect(baseline.found).toBe(true);
    item.payload.config.axis.categoricalSeparators = baseline.value;
    item.payload.config.axis.color = '#000000';
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
    return { ...item, source, options, baseline: baseline.value };
  }

  async function expectSeparatorWrite(item, value) {
    const saved = await saveStyleFixture(item, config => { config.axis.categoricalSeparators = value; });
    expect(saved.result.status).toBe('candidate');
    expect(window.Shared.prismCodec.readCategoricalSeparatorsBaseline(saved.binary, separatorPath, item.options))
      .toEqual({ found: true, value });
    const target = `graphs/${item.binding.graphId}/data.bin`;
    for (const [name, entry] of Object.entries(item.zip.files)) {
      if (entry.dir || name === target) continue;
      expect(Buffer.compare(await entry.async('nodebuffer'), await saved.zip.file(name).async('nodebuffer'))).toBe(0);
    }
    const replay = window.Shared.prismCodec.patchCategoricalSeparators(saved.binary,
      [{ path: separatorPath, value, baseline: value }], item.options);
    expect(Buffer.compare(Buffer.from(replay.after), Buffer.from(saved.binary))).toBe(0);
    return saved;
  }

  test('categorical separator: create first, move, extend, restyle and remove through native writer', async () => {
    const item = await separatorFixture(new Uint8Array(fs.readFileSync(fixturePath)));
    expect(item.baseline).toEqual([]);
    const created = await expectSeparatorWrite(item, [separator(1)]);
    const added = await separatorFixture(created.result.candidateBytes);
    await expectSeparatorWrite(added, [separator(2, 3)]);
    await expectSeparatorWrite(added, [separator(1), separator(2, 3)]);
    const removed = await expectSeparatorWrite(added, []);
    const empty = await separatorFixture(removed.result.candidateBytes);
    await expectSeparatorWrite(empty, [separator(2)]);
  });

  test('categorical separator: reject unsupported styles, ambiguous ownership, stale baseline and nonadjacent pairs', async () => {
    const item = await separatorFixture(new Uint8Array(fs.readFileSync(fixturePath)));
    const write = (value, options = item.options, baseline = item.baseline) =>
      window.Shared.prismCodec.patchCategoricalSeparators(item.graphBinary, [{ path: separatorPath, value, baseline }], options);
    for (const value of [
      [{ ...separator(1), lineColor: '#ff0000' }],
      [{ ...separator(1), lineWidth: 1 }],
      [{ ...separator(1), lineTransparency: 30 }],
      [{ ...separator(1), linePattern: 'solid' }],
      [{ ...separator(1), after: [2] }],
      [separator(1), separator(1)]
    ]) expect(() => write(value)).toThrow();
    expect(() => write([separator(1)], { ...item.options, graphDatasetIds: [...item.options.graphDatasetIds].reverse() })).toThrow();
    expect(() => write([separator(1)], item.options, [separator(2)])).toThrow(/stale/);
  });

  const privateSeparatorFixtures = [
    ['GRAPHITIX_PRISM_GEL_PH_FIXTURE', '5F7ADB70-E0F8-4A46-A1AD-D02305AA7789', [separator(5), separator(7)]],
    ['GRAPHITIX_PRISM_CTG_FIXTURE', '21712ED9-0772-4576-BF76-83838543ACC8', null]
  ];
  for (const [environment, graphId, expected] of privateSeparatorFixtures) {
    privateWitnessTest(test, environment, 'file', PRIVATE_WITNESS_REASON)(`categorical separator: native witness ${environment}`, async () => {
      const source = new Uint8Array(fs.readFileSync(process.env[environment]));
      const zip = await JSZip.loadAsync(source);
      const document = await readJson(zip, 'document.json');
      const graph = await readJson(zip, `graphs/${graphId}/sheet.json`);
      const sheets = await Promise.all(document.sheets.data.map(async id => ({ id, data: await readJson(zip, `data/sheets/${id}/sheet.json`) })));
      const matching = sheets.filter(sheet => graph.inputDataSets.every(id => sheet.data.table?.dataSets?.includes(id)));
      expect(matching).toHaveLength(1);
      const selection = { graphId, dataSheetId: matching[0].id, viewDatasetIds: graph.inputDataSets };
      if (!expected) {
        // This independently authored 3 pt witness has a permuted plot
        // order. Decode the physical records, but refuse ambiguous writes.
        const item = await makeBinding(source, selection);
        const info = await window.Shared.prismBinary.inspect(item.graphBinary, bytes => pako.inflate(bytes));
        expect(info.axisPresentation.x.categoricalSeparatorMarks).toHaveLength(4);
        expect(info.axisPresentation.x.categoricalSeparatorMarks.every(mark => mark.lineThicknessCode === 11)).toBe(true);
        const options = { component: 'box', tableFormat: 'column',
          sourceDatasetIds: graph.inputDataSets, graphDatasetIds: graph.inputDataSets,
          seriesIndices: graph.inputDataSets.map((_, index) => index) };
        expect(window.Shared.prismCodec.readCategoricalSeparatorsBaseline(item.graphBinary, separatorPath, options))
          .toEqual({ found: false });
        return;
      }
      const item = await separatorFixture(source, selection);
      expect(item.baseline).toEqual(expected);
      // Exercise the real graph binary and verify the archive route when
      // this source container is admitted. This is not a native render proof.
      for (const value of [[separator(1, 3), separator(2)], [], [...expected, separator(8)]]) {
        const patched = window.Shared.prismCodec.patchCategoricalSeparators(item.graphBinary,
          [{ path: separatorPath, value, baseline: expected }], item.options);
        expect(window.Shared.prismCodec.readCategoricalSeparatorsBaseline(patched.after, separatorPath, item.options))
          .toEqual({ found: true, value });
      }
      if (window.Shared.prismCapabilities.isSupportedProfile({
        formatVersion: document.formatVersion,
        prismVersion: document.modifiedBy?.version || document.createdBy?.version,
        prismPlatform: document.modifiedBy?.platform || document.createdBy?.platform
      })) {
        await expectSeparatorWrite(item, [separator(1, 3), separator(2)]);
      } else {
        const payload = JSON.parse(JSON.stringify(item.payload));
        payload.config.axis.categoricalSeparators = [];
        const result = await window.Shared.prismWriter.preflight({ sourceBytes: item.source,
          descriptor: { baselineHash: await window.Shared.prismDocument.sha256(item.source) },
          bindings: [{ tab: { id: 'separator-owner', ...item.metadata, payload, layout: item.layout }, binding: item.binding }] });
        expect(result).toMatchObject({ available: false, reason: expect.stringContaining(document.formatVersion) });
      }
    });
  }

  test('does not export a Graphitix SD band as a native Prism confidence interval', async () => {
    const item = await graphStyleFixture('linear-replicates-individual-1715', 'line');
    item.payload.config.uncertaintyDisplay = 'source';
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
    const preflight = async display => {
      const payload = JSON.parse(JSON.stringify(item.payload));
      payload.config.uncertaintyDisplay = display;
      return window.Shared.prismWriter.preflight({ sourceBytes: item.source,
        descriptor: { baselineHash: await window.Shared.prismDocument.sha256(item.source) },
        bindings: [{ tab: { id: 'line-band-owner', ...item.metadata, payload, layout: item.layout }, binding: item.binding }] });
    };
    const source = await preflight('source');
    expect(source.available).toBe(true);
    const band = await preflight('band');
    expect(band.available).toBe(false);
    expect(band.changes).toEqual(expect.arrayContaining([expect.objectContaining({
      tabId: 'line-band-owner', reason: 'unsupported-source-state-changed',
      paths: ['/payload/config/uncertaintyDisplay'],
      guidance: expect.stringContaining('do not have a verified equivalent Prism encoding')
    })]));
    expect(band.candidateBytes).toBeUndefined();
  });

  test.each([
    ['grouped-bar', 'box', 'bar'],
    ['scatter-graph', 'scatter', 'scatter'],
    ['line-graph', 'line', 'line']
  ])('writes uniform legend typography through the existing text codec without changing plot identity: %s', async (fixture, component, graphType) => {
    const item = await graphStyleFixture(fixture, component, graphType);
    const { prismBinary: reader, prismCodec: codec, prismDocument: doc } = window.Shared;
    const prefix = '/payload/config/fontStyles/__legend__/';
    const values = { fontSize: '16pt', fontWeight: '700', fontStyle: 'italic', fill: '#d02090' };
    const baseline = {};
    for (const field of Object.keys(values)) {
      const current = codec.readTextBaseline(item.graphBinary, prefix + field);
      expect(current.found).toBe(true);
      baseline[field] = current.value;
    }
    const identity = binary => reader.extractSeriesLegendObjects(reader.parseOuter(binary))
      .map(entry => [entry.plotObjectId, entry.label, entry.visible]);
    item.payload.config.fontStyles = { ...item.payload.config.fontStyles, __legend__: baseline };
    item.binding.savebackProof = await doc.createSavebackProof(item.payload, item.layout, item.metadata);
    item.binding.savebackProof.prismGraphBinaryHash = await doc.sha256(item.graphBinary);
    const saved = await saveStyleFixture(item, config => { config.fontStyles.__legend__ = values; });
    expect(saved.result.status).toBe('candidate');
    expect(identity(saved.binary)).toEqual(identity(item.graphBinary));
    for (const [field, value] of Object.entries(values)) {
      expect(codec.readTextBaseline(saved.binary, prefix + field)).toEqual({ found: true, value });
    }
    const replay = codec.patchTextFields(saved.binary, Object.entries(values)
      .map(([field, value]) => ({ path: prefix + field, value, baseline: value })));
    expect(replay.after).toEqual(saved.binary);
    expect(() => codec.patchTextFields(saved.binary,
      [{ path: prefix + 'fontFamily', value: 'Wingdings', baseline: null }])).toThrow();
  });

  test('preserves verified summary legend identity and distinguishes automatic axis-title placeholders from hidden custom titles', async () => {
    const zip = await JSZip.loadAsync(fs.readFileSync(path.join(__dirname, '..', 'fixtures',
      'prism-binary', 'v10', 'summary', 'XY-summary-baseline.prism')));
    const document = JSON.parse(await zip.file('document.json').async('string'));
    const { prismBinary: reader, prismCodec: codec } = window.Shared;
    const prefix = '/payload/config/fontStyles/__legend__/';
    const visibility = '/payload/config/fontStyles/yTitle/hidden';
    for (const id of document.sheets.graphs) {
      const binary = await zip.file('graphs/' + id + '/data.bin').async('uint8array');
      const outer = reader.parseOuter(binary);
      const source = reader.extractTexts(outer);
      const identity = graph => reader.extractSeriesLegendObjects(graph).map(entry => [entry.plotObjectId, entry.label, entry.visible]);
      const entries = reader.extractSeriesLegendObjects(outer);
      const legend = entries.map(entry => source.texts.find(text => text.ownerDrawingRecordOffset === entry.recordOffset));
      expect(legend).toHaveLength(2);
      expect(legend.every(text => text.objectFlags === 0)).toBe(true);
      const values = {fontSize:'17pt',fontWeight:'700',fontStyle:'italic',fill:'#336699'};
      const edits = Object.entries(values).map(([field,value]) => {
        const path = prefix + field, baseline = codec.readTextBaseline(binary,path);
        expect(baseline.found).toBe(true);
        return {path,value,baseline:baseline.value};
      });
      const after = codec.patchTextFields(binary,edits).after;
      expect(identity(reader.parseOuter(after))).toEqual(identity(outer));
      for(const edit of edits) expect(codec.readTextBaseline(after,edit.path)).toEqual({found:true,value:edit.value});
      expect(codec.patchTextFields(after,edits.map(edit=>({...edit,baseline:edit.value}))).after).toEqual(after);
      const invalid = binary.slice();
      const owner = outer.nodes.get(legend[0].recordOffset).parent;
      new DataView(invalid.buffer,invalid.byteOffset,invalid.byteLength).setUint16(owner.start+8,0x0400,true);
      expect(codec.readTextBaseline(invalid,prefix+'fontSize')).toEqual({found:false});
      expect(()=>codec.patchTextFields(invalid,edits)).toThrow('Prism legend entries do not have one verified style.');
      expect(source.titleTextObjects[2]).toMatchObject({value:'YTitle',visible:false,nativeDefaultAxisTitle:true});
      expect(()=>codec.patchTextFields(binary,[{path:visibility,baseline:true,value:false}])).toThrow('Enter actual title text');
      const titled = codec.patchTextFields(binary,[...edits,{path:visibility,baseline:true,value:false},
        {path:'/payload/config/yLabel',baseline:'YTitle',value:'Response (units)'}]).after;
      expect(reader.extractTexts(reader.parseOuter(titled)).titleTextObjects[2]).toMatchObject({value:'Response (units)',visible:true,textMode:'custom'});
      expect(identity(reader.parseOuter(titled))).toEqual(identity(outer));
    }
  });

  test.each(['prism', 'pzfx'])('preserves XY legend membership and mirrors through hide/show (%s)', async sourceFormat => {
    const bytes=fs.readFileSync(path.join(__dirname,'..','fixtures','prism-binary','v10',
      'summary','XY-summary-baseline.'+sourceFormat));
    const {prismBinary:reader,prismCodec:codec}=window.Shared;
    let graph;
    if(sourceFormat==='prism'){
      const zip=await JSZip.loadAsync(bytes);
      const document=await readJson(zip,'document.json');
      graph=async index=>zip.file('graphs/'+document.sheets.graphs[index]+'/data.bin').async('uint8array');
    }else{
      require('../../js/shared/tableImport.js');
      require('../../js/shared/pzfxTransport.js');
      const dom=new(require('jsdom').JSDOM)();
      const previousParser=window.DOMParser;
      try{
        window.DOMParser=dom.window.DOMParser;
        const transport=window.Shared.pzfxTransport.open(bytes);
        graph=async index=>transport.readGraph('pzfx-template:0:graph:'+index);
      }finally{
        window.DOMParser=previousParser;
        dom.window.close();
      }
    }
    const field='/payload/config/showLegend';
    for(const [index,component] of ['scatter','line'].entries()){
      const binary=await graph(index),options={sourceFormat,component};
      const entries=reader.extractSeriesLegendObjects(reader.parseOuter(binary));
      expect(entries.map(entry=>entry.label)).toEqual(['Control','Treated']);
      expect(codec.readGraphStyleBaseline(binary,field,options)).toEqual({found:true,value:true});
      const hidden=codec.patchGraphStyleFields(binary,[{path:field,baseline:true,value:false}],options).after;
      const expected=new Uint8Array(binary),view=new DataView(expected.buffer);
      for(const entry of entries){
        for(const offset of [entry.flagsOffset,entry.mirrorOffset]){
          view.setUint16(offset,entry.flags|0x0200,true);
        }
      }
      expect(hidden).toEqual(expected);
      expect(codec.readGraphStyleBaseline(hidden,field,options)).toEqual({found:true,value:false});
      expect(reader.extractSeriesLegendObjects(reader.parseOuter(hidden)).map(entry=>[entry.plotObjectId,entry.label]))
        .toEqual(entries.map(entry=>[entry.plotObjectId,entry.label]));
      expect(codec.patchGraphStyleFields(hidden,[{path:field,baseline:false,value:true}],options).after).toEqual(binary);
      for(const contradictory of [true,false]){
        const bad=new Uint8Array(binary),badView=new DataView(bad.buffer),entry=entries[0];
        badView.setUint16(entry.flagsOffset,entry.flags|0x0200,true);
        if(!contradictory)badView.setUint16(entry.mirrorOffset,entry.flags|0x0200,true);
        expect(codec.readGraphStyleBaseline(bad,field,options)).toEqual({found:false});
        expect(()=>codec.patchGraphStyleFields(bad,[{path:field,baseline:true,value:false}],options))
          .toThrow('Prism legend objects do not have one validated visibility state.');
      }
    }
  });


  test('writes native legend visibility in a mixed graph-style batch and retains hidden labels', async () => {
    const item = await graphStyleFixture('grouped-bar', 'box', 'bar');
    const reader = window.Shared.prismBinary;
    const codec = window.Shared.prismCodec;
    const sourceInfo = await reader.inspect(item.graphBinary, bytes => pako.inflate(bytes));
    expect(sourceInfo.legendVisible).toBe(true);
    expect(sourceInfo.seriesLegendLabels).toHaveLength(3);
    const labels = sourceInfo.seriesLegendLabels;
    const saved = await saveStyleFixture(item, config => {
      config.showLegend = false;
      config.title = 'Legend visibility batch';
      config.axis = { ...config.axis, strokeWidth: graphitixPixels(3), color: '#d12345' };
      config.fontStyles = { ...config.fontStyles,
        graphTitle: { ...config.fontStyles?.graphTitle, fontWeight: '700', fontStyle: 'italic' },
        xTick: { ...config.fontStyles?.xTick, fontStyle: 'italic' },
        yTick: { ...config.fontStyles?.yTick, fill: '#336688' } };
      config.showGrid = !config.showGrid;
    });
    expect(saved.info).toMatchObject({ legendVisible: false, labels: { title: 'Legend visibility batch' },
      axisPresentation: { stroke: '#d12345' } });
    expect(saved.info.seriesLegendLabels).toEqual(labels);

    const shown = codec.patchGraphStyleFields(saved.binary, [
      { path: '/payload/config/showLegend', baseline: false, value: true }
    ], { sourceFormat: 'prism', component: 'box' });
    const restored = await reader.inspect(shown.after, bytes => pako.inflate(bytes));
    expect(restored.legendVisible).toBe(true);
    expect(restored.seriesLegendLabels).toEqual(labels);
    expect(shown.after).toHaveLength(saved.binary.length);
  });

  test.each(['prism', 'pzfx'])('preserves Survival legend objects through reversible visibility edits (%s)', async sourceFormat => {
    const bytes=fs.readFileSync(path.join(__dirname,'..','fixtures','prism-binary','v10',
      'matched-pzfx','survival-line-1pt-20261026.'+sourceFormat));
    const {prismBinary:reader,prismCodec:codec}=window.Shared;
    let binary;
    if(sourceFormat==='prism'){
      const archive=await JSZip.loadAsync(bytes);
      const document=JSON.parse(await archive.file('document.json').async('string'));
      binary=await archive.file(`graphs/${document.sheets.graphs[0]}/data.bin`).async('uint8array');
    }else{
      const template=bytes.toString('utf8').match(/<Template\b[^>]*>([\s\S]*?)<\/Template>/i);
      expect(template).not.toBeNull();
      const graphs=reader.extractTemplateGraphs(pako.inflate(Buffer.from(template[1].replace(/\s/g,''),'base64')));
      expect(graphs).toHaveLength(1);
      binary=graphs[0].bytes;
    }
    const original=new Uint8Array(binary),field='/payload/config/showLegend';
    const options={sourceFormat,component:'survival'};
    const inspect=bin=>reader.inspect(bin,compressed=>pako.inflate(compressed));
    const source=await inspect(binary);
    expect(source.legendVisible).toBe(true);
    expect(source.seriesLegendLabels.length).toBeGreaterThan(0);
    expect(codec.readGraphStyleBaseline(binary,field,options)).toEqual({found:true,value:true});
    const hidden=codec.patchGraphStyleFields(binary,[{path:field,baseline:true,value:false}],options).after;
    const info=await inspect(hidden);
    expect(info.legendVisible).toBe(false);
    expect(info.seriesLegendLabels).toEqual(source.seriesLegendLabels);
    expect(codec.readGraphStyleBaseline(hidden,field,options)).toEqual({found:true,value:false});
    expect(codec.patchGraphStyleFields(hidden,[{path:field,baseline:false,value:false}],options).after).toEqual(hidden);
    expect(codec.patchGraphStyleFields(hidden,[{path:field,baseline:false,value:true}],options).after).toEqual(original);
    expect(codec.readGraphStyleBaseline(binary,field,{...options,sourceFormat:'unknown'}).found).toBe(false);
    expect(new Uint8Array(binary)).toEqual(original);
  });

  test.each(['line-native-saveas.prism', 'xy-strip-summary-red-native.prism'])(
    'reads the native connection color consistently from both record representations (%s)', async fileName => {
    const fixture = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'saveback', fileName);
    const archive = await JSZip.loadAsync(fs.readFileSync(fixture));
    const document = JSON.parse(await archive.file('document.json').async('string'));
    const binary = await archive.file(`graphs/${document.sheets.graphs[0]}/data.bin`).async('uint8array');
    const reader = window.Shared.prismBinary;
    const outer = reader.parseOuter(binary);
    const tree = reader.parsePropertyTree(pako.inflate(reader.extractZvalFrame(outer).payload));
    const raw = reader.extractSeriesStyles(outer);
    const compressed = reader.extractSeriesStyles(outer, tree);
    expect(raw.map(style => style.lineColor)).toEqual(compressed.map(style => style.lineColor));
    expect(raw.some(style => style.lineColor?.hex === '#ff0000')).toBe(true);
  });

  test('writes both raw and compressed axis colors using anchored drawing roles', async () => {
    const item = await graphStyleFixture('line-graph', 'line');
    const saved = await saveStyleFixture(item, config => {
      config.axis = { ...config.axis, color: '#d12345' };
    });
    const reader = window.Shared.prismBinary;
    const outer = reader.parseOuter(saved.binary);
    const propertyTree = reader.parsePropertyTree(pako.inflate(reader.extractZvalFrame(outer).payload));
    const mirrors = reader.locateAxisStrokeColorMirrors(outer, propertyTree);
    expect(mirrors.map(mirror => mirror.color.hex)).toEqual(['#d12345', '#d12345']);
    expect(mirrors.map(mirror => Array.from(mirror.frameLeaf.bytes))).toEqual([
      [209, 35, 69, 255], [209, 35, 69, 255]
    ]);
    expect(saved.info.axisPresentation.stroke).toBe('#d12345');
    const objects = propertyTree.get('SEDObject_Array');
    [objects[1], objects[4]] = [objects[4], objects[1]];
    expect(reader.locateAxisStrokeColorMirrors(outer, propertyTree)).toBeNull();
  });

  test('writes both primary tick-label colors while preserving inactive axis segments', async () => {
    const item = await graphStyleFixture('line-graph', 'line');
    const saved = await saveStyleFixture(item, config => {
      config.fontStyles = { xTick: { fill: '#994411' }, yTick: { fill: '#336688' } };
    });
    const reader = window.Shared.prismBinary;
    const treeFor = binary => reader.parsePropertyTree(pako.inflate(
      reader.extractZvalFrame(reader.parseOuter(binary)).payload));
    const sourceAxes = treeFor(item.graphBinary).get('IPGAxis_Array');
    const candidateAxes = treeFor(saved.binary).get('IPGAxis_Array');
    const colors = axes => axes.map(axis => axis.map(segment =>
      Array.from(segment.get('IPGAxSeg::textcolor').bytes)));
    const expected = colors(sourceAxes);
    expected[0][0] = [153, 68, 17, 255];
    expected[1][0] = [51, 102, 136, 255];
    expect(colors(candidateAxes)).toEqual(expected);
    expect(saved.info.axisPresentation.x.textColor.hex).toBe('#994411');
    expect(saved.info.axisPresentation.primaryY.textColor.hex).toBe('#336688');
  });

  privateWitnessTest(test, 'GRAPHITIX_PRISM_GROUPED_POINT_FIXTURE', 'file', PRIVATE_WITNESS_REASON)(
    'writes every physical uniform connected Point style and refuses partial or contradictory targets', async()=>{
      const zip=await JSZip.loadAsync(fs.readFileSync(process.env.GRAPHITIX_PRISM_GROUPED_POINT_FIXTURE));
      const {prismBinary:reader,prismCodec:codec,prismCapabilities:capabilities}=window.Shared;
      const color='/payload/config/pointPlot/connectionStyle/color';
      const thickness='/payload/config/pointPlot/connectionStyle/thickness';
      const ids=['D8941807-95F0-4DEC-B93A-BED478853BC4','EA14BB46-C64F-406C-8713-72CB226CF886'];
      const read=id=>zip.file('graphs/'+id+'/data.bin').async('uint8array');
      const inspect=bytes=>reader.inspect(bytes, data=>pako.inflate(data));
      for(const path of [color,thickness]) expect(capabilities.classifySavePath(path).kind).toBe('native-candidate');
      for(const id of ids){
        const binary=await read(id),source=await inspect(binary);
        const sheet=await readJson(zip,'graphs/'+id+'/sheet.json');
        const options={sourceFormat:'prism',component:'box',tableFormat:'grouped',graphType:'point',
          seriesIndices:source.seriesPlotModes.map(m=>m.dataSetIndex),graphDatasetIds:sheet.inputDataSets};
        expect(options.seriesIndices).toHaveLength(4);
        const edits=[{path:color,baseline:'#000000',value:'#c00000'},
          {path:thickness,baseline:graphitixPixels(1),value:graphitixPixels(3)}];
        for(const edit of edits) expect(codec.readGraphStyleBaseline(binary,edit.path,options)).toEqual({found:true,value:edit.baseline});
        const patched=codec.patchGraphStyleFields(binary,edits,options).after;
        const actual=await inspect(patched);
        expect(actual.columnSummaryConnectionStyle).toEqual({color:'#c00000',points:3,opacity:1,pattern:'solid'});
        expect(actual.seriesConnections).toEqual(source.seriesConnections);
        expect(actual.seriesPlotModes).toEqual(source.seriesPlotModes);
        const unchanged=({lineColor,plotLineThickness,plotLineThicknessCode,...rest})=>rest;
        expect(actual.seriesStyles.map(unchanged)).toEqual(source.seriesStyles.map(unchanged));
        for(const style of actual.seriesStyles){
          expect(style.lineColor.hex).toBe('#c00000');
          expect(style.plotLineThickness.points).toBe(3);
        }
        const records=Object.values(reader.locateSeriesStyleFields(reader.parseOuter(patched)));
        const view=new DataView(patched.buffer,patched.byteOffset,patched.byteLength);
        for(const record of records){
          expect(record.lineThicknessCode.value).toBe(11);
          expect(view.getUint8(record.styleRecordStart+145)).toBe(11);
          expect(view.getFloat32(record.styleRecordStart+261,true)).toBe(24);
        }
        for(const edit of edits) expect(codec.readGraphStyleBaseline(patched,edit.path,options)).toEqual({found:true,value:edit.value});
        expect(codec.patchGraphStyleFields(patched,edits.map(e=>({...e,baseline:e.value})),options).after).toEqual(patched);
        expect(()=>codec.patchGraphStyleFields(binary,[{...edits[0],value:'#c0000080'}],options)).toThrow();
        expect(()=>codec.patchGraphStyleFields(binary,[{...edits[0],baseline:'#ff0000'}],options)).toThrow();
        const conflicted=new Uint8Array(binary);
        const raw=Object.values(reader.locateSeriesStyleFields(reader.parseOuter(binary)))[0];
        conflicted[raw.styleRecordStart+145]=12;
        expect(codec.readGraphStyleBaseline(conflicted,thickness,options).found).toBe(false);
        expect(()=>codec.patchGraphStyleFields(conflicted,edits,options)).toThrow();
        for(const invalid of [{...options,seriesIndices:options.seriesIndices.slice(1)},
          {...options,sourceFormat:'pzfx'},{...options,graphType:'strip'}]){
          expect(codec.readGraphStyleBaseline(binary,color,invalid).found).toBe(false);
          expect(()=>codec.patchGraphStyleFields(binary,edits,invalid)).toThrow();
        }
        const disconnected=await read('3AFE9185-8632-416D-A9D7-EC820D33EF63');
        expect(codec.readGraphStyleBaseline(disconnected,color,options)).toEqual({found:true,value:'#000000'});
        expect(await read(id)).toEqual(binary);
      }
    });

  privateWitnessTest(test, 'GRAPHITIX_PRISM_GROUPED_POINT_FIXTURE', 'file', PRIVATE_WITNESS_REASON)(
    'writes bidirectional Point summary visibility and dormant style through all native mirrors',async()=>{
      const zip=await JSZip.loadAsync(fs.readFileSync(process.env.GRAPHITIX_PRISM_GROUPED_POINT_FIXTURE));
      const {prismBinary:reader,prismCodec:codec,prismCapabilities:capabilities}=window.Shared;
      const path='/payload/config/pointPlot/connectSummaries';
      const color='/payload/config/pointPlot/connectionStyle/color';
      const width='/payload/config/pointPlot/connectionStyle/thickness';
      expect(capabilities.classifySavePath(path).kind).toBe('native-candidate');
      const cases=[
        ['3AFE9185-8632-416D-A9D7-EC820D33EF63',47,false],
        ['D8941807-95F0-4DEC-B93A-BED478853BC4',49,true],
        ['077547E7-2227-4461-B3EC-57DC776D9867',48,false],
        ['EA14BB46-C64F-406C-8713-72CB226CF886',50,true]
      ];
      const inspect=bytes=>reader.inspect(bytes,data=>pako.inflate(data));
      const locate=bytes=>{
        const outer=reader.parseOuter(bytes),frame=reader.extractZvalFrame(outer);
        return reader.locateSummaryConnectionVisibility(outer,reader.parsePropertyTree(pako.inflate(frame.payload)));
      };
      for(const [id,subtype,enabled] of cases){
        const binary=await zip.file('graphs/'+id+'/data.bin').async('uint8array');
        const source=await inspect(binary),sheet=await readJson(zip,'graphs/'+id+'/sheet.json');
        const options={sourceFormat:'prism',component:'box',tableFormat:'grouped',graphType:'point',
          seriesIndices:source.seriesPlotModes.map(m=>m.dataSetIndex),graphDatasetIds:sheet.inputDataSets};
        expect(source.columnSummaryConnectionEnabled).toBe(enabled);
        expect(source.columnSummaryConnectionStyle).toEqual({color:'#000000',points:1,opacity:1,pattern:'solid'});
        expect(codec.readGraphStyleBaseline(binary,path,options)).toEqual({found:true,value:enabled});
        const fields=locate(binary),edit={path,baseline:enabled,value:!enabled};
        expect(fields.plots).toHaveLength(4);
        expect(fields.subtypeOffsets).toHaveLength(4);
        const patched=codec.patchGraphStyleFields(binary,[edit],options).after;
        const actual=await inspect(patched),v=new DataView(patched.buffer,patched.byteOffset,patched.byteLength);
        for(const offset of fields.subtypeOffsets) expect(v.getUint16(offset,true)).toBe(subtype+(enabled?-2:2));
        for(const plot of fields.plots){
          expect(v.getUint8(plot.plotOffset)).toBe(Number(!enabled));
          expect(v.getUint32(plot.styleOffset,true)).toBe(Number(!enabled));
        }
        expect(actual.columnSummaryConnectionEnabled).toBe(!enabled);
        expect(actual.columnSummaryConnectionStyle).toEqual(source.columnSummaryConnectionStyle);
        expect(actual.seriesStyles).toEqual(source.seriesStyles);
        expect(actual.seriesPlotModes).toEqual(source.seriesPlotModes);
        expect(actual.seriesConnections).toEqual(source.seriesConnections.map(c=>({...c,connectLines:!enabled})));
        expect(codec.patchGraphStyleFields(patched,[{path,baseline:!enabled,value:enabled}],options).after).toEqual(binary);
        const edits=[edit,{path:color,baseline:'#000000',value:'#c00000'},
          {path:width,baseline:graphitixPixels(1),value:graphitixPixels(3)}];
        const mixed=codec.patchGraphStyleFields(binary,edits,options).after;
        expect(codec.patchGraphStyleFields(binary,edits.slice().reverse(),options).after).toEqual(mixed);
        const styled=await inspect(mixed);
        expect(styled.columnSummaryConnectionEnabled).toBe(!enabled);
        expect(styled.columnSummaryConnectionStyle).toEqual({color:'#c00000',points:3,opacity:1,pattern:'solid'});
        for(const offset of [...fields.subtypeOffsets,...fields.plots.flatMap(p=>[p.plotOffset,p.styleOffset])]){
          const corrupt=new Uint8Array(binary);corrupt[offset]^=1;
          expect(codec.readGraphStyleBaseline(corrupt,path,options).found).toBe(false);
          expect(()=>codec.patchGraphStyleFields(corrupt,[edit],options)).toThrow();
        }
        expect(()=>codec.patchGraphStyleFields(binary,[{...edit,value:'true'}],options)).toThrow();
        expect(()=>codec.patchGraphStyleFields(binary,[{...edit,baseline:!enabled}],options)).toThrow();
        expect(()=>codec.patchGraphStyleFields(binary,[edit],{...options,seriesIndices:options.seriesIndices.slice(1)})).toThrow();
      }
    });

  test.each(['prism', 'pzfx'])('writes owned XY uncertainty width in both summary graph families (%s)', async sourceFormat => {
    const bytes=fs.readFileSync(path.join(__dirname,'..','fixtures','prism-binary','v10',
      'summary','XY-summary-baseline.'+sourceFormat));
    const {prismBinary:reader,prismCodec:codec}=window.Shared;
    let graph;
    if(sourceFormat==='prism'){
      const zip=await JSZip.loadAsync(bytes);
      const document=await readJson(zip,'document.json');
      graph=async index=>zip.file('graphs/'+document.sheets.graphs[index]+'/data.bin').async('uint8array');
    }else{
      require('../../js/shared/tableImport.js');
      require('../../js/shared/pzfxTransport.js');
      const dom=new(require('jsdom').JSDOM)();
      const previousParser=window.DOMParser;
      try{
        window.DOMParser=dom.window.DOMParser;
        const transport=window.Shared.pzfxTransport.open(bytes);
        graph=async index=>transport.readGraph('pzfx-template:0:graph:'+index);
      }finally{
        window.DOMParser=previousParser;
        dom.window.close();
      }
    }
    const field='/payload/config/errorBarWidth';
    for(const [index,component] of ['scatter','line'].entries()){
      const binary=await graph(index),options={sourceFormat,component,tableFormat:'xy'};
      const baseline=codec.readGraphStyleBaseline(binary,field,options);
      expect(baseline).toEqual({found:true,value:graphitixPixels(0.5)});
      const value=graphitixPixels(3);
      const edit={path:field,baseline:baseline.value,value};
      const patched=codec.patchGraphStyleFields(binary,[edit],options).after;
      const records=Object.values(reader.locateSeriesStyleFields(reader.parseOuter(patched)));
      expect(records).toHaveLength(2);
      const view=new DataView(patched.buffer,patched.byteOffset,patched.byteLength);
      for(const record of records){
        expect(record.errorBarThicknessCode.value).toBe(11);
        expect(view.getUint8(record.styleRecordStart+153)).toBe(11);
        expect(view.getFloat32(record.styleRecordStart+269,true)).toBe(24);
      }
      expect(codec.readGraphStyleBaseline(patched,field,options)).toEqual({found:true,value});
      expect(codec.patchGraphStyleFields(patched,[{...edit,baseline:value}],options).after).toEqual(patched);
      const conflicted=new Uint8Array(patched);
      conflicted[records[0].styleRecordStart+153]=10;
      expect(codec.readGraphStyleBaseline(conflicted,field,options).found).toBe(false);
      expect(()=>codec.patchGraphStyleFields(conflicted,[{...edit,baseline:value,value:graphitixPixels(2)}],options)).toThrow();
      expect(()=>codec.patchGraphStyleFields(binary,[edit],{...options,sourceFormat:'unknown'})).toThrow();
      expect(await graph(index)).toEqual(binary);
    }
  });

  privateWitnessTest(test, 'GRAPHITIX_PRISM_APPEARANCE_XY_FIXTURE', 'file', PRIVATE_WITNESS_REASON)(
    'writes uniform XY error widths through plot and exact style records and rejects a conflicting native mirror', async () => {
      const source = fs.readFileSync(process.env.GRAPHITIX_PRISM_APPEARANCE_XY_FIXTURE);
      const zip = await JSZip.loadAsync(source, { checkCRC32: true });
      const { prismBinary: reader, prismCodec: codec } = window.Shared;
      const document = await readJson(zip, 'document.json');
      const binary = new Uint8Array(await zip.file(`graphs/${document.sheets.graphs[0]}/data.bin`).async('uint8array'));
      const field = '/payload/config/errorBarWidth';
      const options = { sourceFormat: 'prism', component: 'scatter', tableFormat: 'xy' };
      const baseline = codec.readGraphStyleBaseline(binary, field, options);
      expect(baseline).toEqual({ found: true, value: graphitixPixels(0.5) });
      const edit = { path: field, baseline: baseline.value, value: String(graphitixPixels(3)) };
      const patch = codec.patchGraphStyleFields(binary, [edit], options);
      const records = reader.locateSeriesStyleFields(reader.parseOuter(patch.after));
      const view = new DataView(patch.after.buffer, patch.after.byteOffset, patch.after.byteLength);
      for (const record of Object.values(records)) {
        expect(record.errorBarThicknessCode.value).toBe(11);
        expect(view.getUint8(record.styleRecordStart + 153)).toBe(11);
        expect(view.getFloat32(record.styleRecordStart + 269, true)).toBe(24);
      }
      expect(codec.patchGraphStyleFields(patch.after, [{ ...edit, baseline: graphitixPixels(3) }], options).after)
        .toEqual(patch.after);
      const conflicted = new Uint8Array(patch.after);
      conflicted[Object.values(records)[0].styleRecordStart + 153] = 10;
      expect(codec.readGraphStyleBaseline(conflicted, field, options).found).toBe(false);
      expect(() => codec.patchGraphStyleFields(binary, [{ ...edit, value: '0' }], options)).toThrow();
    });

  privateWitnessTest(test, 'GRAPHITIX_PRISM_MITOTIC_FIXTURE', 'file', PRIVATE_WITNESS_REASON)(
    'preserves elapsed-time marks while composing width, paint, shade and generated-label typography', async () => {
      const zip = await JSZip.loadAsync(fs.readFileSync(process.env.GRAPHITIX_PRISM_MITOTIC_FIXTURE), { checkCRC32: true });
      const document = await readJson(zip, 'document.json');
      const binary = new Uint8Array(await zip.file(`graphs/${document.sheets.graphs[0]}/data.bin`).async('uint8array'));
      const { prismBinary: reader, prismCodec: codec } = window.Shared;
      const path = '/payload/config/axis/additionalTicks';
      const options = { sourceFormat: 'prism', component: 'line', tableFormat: 'xy' };
      const baseline = codec.readAxisAdditionalTicksBaseline(binary, path, options);
      expect(baseline.found).toBe(true);
      const requested = JSON.parse(JSON.stringify(baseline.value));
      for (const mark of requested.x.filter(mark => mark.showLine)) {
        mark.lineWidth = graphitixPixels(3);
        mark.lineColor = '#d02090';
        mark.lineTransparency = 60;
      }
      Object.assign(requested.x[0], {shadeColor: '#64b4dc', shadeOpacity: 40});
      const result = codec.patchAxisAdditionalTicks(binary, [{path, baseline: baseline.value, value: requested}], options);
      const readback = codec.readAxisAdditionalTicksBaseline(result.after, path, options);
      expect(readback.value.x[0]).toMatchObject({lineWidth: graphitixPixels(3), lineColor: '#d02090',
        lineTransparency: 60, shadeColor: '#64b4dc', shadeOpacity: 40});
      expect(codec.patchAxisAdditionalTicks(result.after, [{path, baseline: readback.value, value: requested}], options).after)
        .toEqual(result.after);
      const edits = ['x', 'y'].map(axis => {
        const path = `/payload/config/fontStyles/${axis}Tick/fill`;
        return {path, baseline: codec.readGraphStyleBaseline(result.after, path, options).value, value: '#000000'};
      });
      const painted = codec.patchGraphStyleFields(result.after, edits, options).after;
      const outer = reader.parseOuter(painted);
      const tree = reader.parsePropertyTree(pako.inflate(reader.extractZvalFrame(outer).payload));
      const targets = reader.locateAxisTickTextColors(outer, tree);
      expect(targets.x.labelStyles).toHaveLength(4);
      expect(targets.x.labelStyles.every(item => item.effectiveRuns[0].color.hex === '#000000')).toBe(true);
      expect(Array.from(painted.subarray(targets.x.offset, targets.x.offset + 3))).toEqual([0, 0, 0]);
      const segment = reader.axisSegmentsByRole(outer).get(0);
      const marks = outer.nodes.get(segment.offset).children.filter(record => record.type === 0x0026);
      const view = new DataView(painted.buffer, painted.byteOffset, painted.byteLength);
      expect(marks.every(record => view.getFloat64(record.start, true) === Number.MAX_VALUE)).toBe(true);
      const rename = JSON.parse(JSON.stringify(baseline.value));
      rename.x[1].label = 'Changed';
      expect(() => codec.patchAxisAdditionalTicks(binary, [{path, baseline: baseline.value, value: rename}], options))
        .toThrow(/generated tick-label/);
    });

  privateWitnessTest(test, 'GRAPHITIX_PRISM_MITOTIC_FIXTURE', 'file', PRIVATE_WITNESS_REASON)(
    'composes axis resize and legend placement against the same immutable source geometry', async () => {
      const zip = await JSZip.loadAsync(fs.readFileSync(process.env.GRAPHITIX_PRISM_MITOTIC_FIXTURE), {checkCRC32:true});
      const doc = await readJson(zip, 'document.json');
      const raw = new Uint8Array(await zip.file(`graphs/${doc.sheets.graphs[0]}/data.bin`).async('uint8array'));
      const {prismBinary:reader,prismCodec:codec} = window.Shared;
      const source = new Uint8Array(raw);
      const opts = {component:'line'};
      const path = '/payload/config/labelPositions/legend';
      const frame = reader.locateCartesianFrameResize(reader.parseOuter(raw));
      const baseline = codec.readNativeFieldBaseline(raw,path,opts).value;
      const axisEdits = [{path:'/layout/svgBox/dataset/cartesianAxisLengthX',value:baseline.plotWidth+60}];
      const requested = {...baseline,offsetX:baseline.offsetX+30,offsetY:baseline.offsetY+20,plotWidth:baseline.plotWidth+60};
      const legend = {path,baseline,value:requested};
      const patched = codec.patchGraphGeometryFields(raw,axisEdits,[legend],opts);
      const final = reader.locateCartesianFrameResize(reader.parseOuter(patched.after));
      expect(final.units).toEqual([frame.units[0]+375,frame.units[1]]);
      expect(final.rectTuple).toEqual(frame.rectTuple.map(rect => [rect[0],rect[1],rect[2]+375,rect[3]]));
      const result = codec.readNativeFieldBaseline(patched.after,path,opts);
      expect(result.found).toBe(true);
      expect(result.value.offsetX).toBeCloseTo(requested.offsetX,0);
      expect(result.value.offsetY).toBeCloseTo(requested.offsetY,0);
      expect(result.value.plotWidth).toBeCloseTo(requested.plotWidth,4);
      expect(codec.patchGraphGeometryFields(patched.after,axisEdits,[{...legend,baseline:result.value}],opts).after)
        .toEqual(patched.after);
      expect(() => codec.patchGraphGeometryFields(raw,axisEdits,[{...legend,baseline:{...baseline,offsetX:0}}],opts))
        .toThrow(/owned source/);
      expect(() => codec.patchGraphGeometryFields(raw,axisEdits,[{...legend,value:{...requested,plotWidth:100}}],opts))
        .toThrow(/verified native plot frame/);
      expect(raw).toEqual(source);
    });

  privateWitnessTest(test, 'GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR', 'directory', DIRECTORY_WITNESS_REASON)(
    'connected Line legend manual translation composes with resize and refuses inconsistent native mirrors', async () => {
      const directory = process.env.GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR;
      const source = path.join(directory, '..', 'prism-t13-native-lut-20261216',
        'manual-anchor-native-desktop', 'legend-anchor-chromium.prism');
      const zip = await JSZip.loadAsync(fs.readFileSync(source), {checkCRC32: true});
      const doc = await readJson(zip, 'document.json');
      const graphId = '6F17C452-2A15-4927-A826-2FA3DABF89EB';
      expect(doc.sheets.graphs).toContain(graphId);
      const raw = await zip.file(`graphs/${graphId}/data.bin`).async('uint8array');
      const original = raw.slice();
      const {prismBinary: reader, prismCodec: codec} = window.Shared;
      const options = {component:'line', sourceFormat:'prism', formatVersion:doc.formatVersion};
      const field = '/payload/config/labelPositions/legend';
      const placement = bytes => reader.locateLegendPlacement(reader.parseOuter(bytes));
      const native = placement(raw);
      expect(native.value.anchor).toBe('sample-start');
      const sourceFrame=reader.locateCartesianFrameResize(reader.parseOuter(raw));
      // The retained drawing cache is 5 native units taller than the axis.
      // Axis extent and legend translation use the physical axis record,
      // while reciprocal frame patches preserve the cache's actual tuple.
      expect(sourceFrame.units).toEqual([2700,1800]);
      expect(sourceFrame.rectTuple[2][3]-sourceFrame.rectTuple[2][1]).toBe(1805);
      expect(native.value).toMatchObject({plotWidth:432,plotHeight:288});
      expect(native.manualTranslation).toHaveLength(3);
      expect(native.manualTranslation.every(row => row.mode === 0)).toBe(true);
      const delta = [75, -50];
      const requested = {...native.value, offsetX:Number((native.value.offsetX + delta[0]*native.unit).toFixed(4)),
        offsetY:Number((native.value.offsetY + delta[1]*native.unit).toFixed(4))};
      const edit = {path:field, baseline:native.value, value:requested};
      const moved = codec.patchNativeFieldContracts(raw, [edit], options).after;
      const movedNative = placement(moved);
      expect(movedNative.value).toEqual(requested);
      expect(movedNative.manualTranslation.map(row=>row.translation)).toEqual(
        native.manualTranslation.map(row=>row.translation.map((value,axis)=>value+delta[axis])));
      expect(codec.patchNativeFieldContracts(moved,[{path:field,baseline:movedNative.value,value:native.value}],options).after).toEqual(raw);

      const width = native.value.plotWidth + 32;
      const resize = [{path:'/layout/svgBox/dataset/cartesianAxisLengthX',value:width}];
      const composed = codec.patchGraphGeometryFields(raw,resize,[{...edit,value:{...requested,plotWidth:width}}],options).after;
      const final = placement(composed);
      expect(final.value).toEqual({...requested,plotWidth:width});
      expect(reader.locateCartesianFrameResize(reader.parseOuter(composed)).rectTuple).toEqual(
        sourceFrame.rectTuple.map(rect=>[rect[0],rect[1],rect[2]+200,rect[3]]));
      expect(final.manualTranslation.map(row=>row.translation)).toEqual(movedNative.manualTranslation.map(row=>row.translation));

      // Alter only a redundant native mirror. The drawing remains readable,
      // but it is no longer sufficient authority for a placement write.
      for(const field of [native.manualTranslation[0].displacementFields[2].field,
        native.manualTranslation[0].cornerFields[0].field]){
        const malformed = raw.slice();
        const view = new DataView(malformed.buffer,malformed.byteOffset,malformed.byteLength);
        view.setInt32(field.offset,view.getInt32(field.offset,true)+1,true);
        const inconsistent = placement(malformed);
        expect(inconsistent.value).toEqual(native.value);
        expect(inconsistent.manualTranslation).toBeNull();
        expect(()=>codec.patchNativeFieldContracts(malformed,[edit],options)).toThrow(/verified shared manual placement profile/);
      }
      expect(raw).toEqual(original);
    });

  test('writes X tick font family through the resolved document font table', async () => {
    const fixture = new Uint8Array(fs.readFileSync(path.join(__dirname, '..', 'fixtures',
      'prism-binary', 'v10', 'controlled', 'line-graph.prism')));
    const zip = await JSZip.loadAsync(fixture);
    const document = JSON.parse(await zip.file('document.json').async('string'));
    const binary = new Uint8Array(await zip.file(`graphs/${document.sheets.graphs[0]}/data.bin`).async('uint8array'));
    const reader = window.Shared.prismBinary;
    const fontTable = reader.parseFontTable(await zip.file('misc/used_fonts.bin').async('uint8array'));
    const fonts = fontTable.fonts.filter(font => font.usableFamilyName);
    const baselinePath = '/payload/config/fontStyles/xTick/fontFamily';
    const baseline = window.Shared.prismCodec.readAxisNumericBaseline(binary, baselinePath, { fontTable });
    expect(baseline.found).toBe(true);
    const alternative = fonts.find(font => font.name !== baseline.value
      && fonts.filter(candidate => candidate.name === font.name).length === 1);
    expect(alternative).toBeDefined();
    const result = window.Shared.prismCodec.patchAxisNumericFields(binary, [
      { path: baselinePath, baseline: baseline.value, value: alternative.name }
    ], { fontTable });
    expect(window.Shared.prismCodec.readAxisNumericBaseline(result.after, baselinePath, { fontTable }))
      .toEqual({ found: true, value: alternative.name });
    expect(result.after).toHaveLength(binary.length);
    expect(() => window.Shared.prismCodec.patchAxisNumericFields(binary, [
      { path: baselinePath, baseline: 'wrong baseline', value: alternative.name }
    ], { fontTable })).toThrow(/baseline/);
  });

  test('qualifies alternate tick-font and explicit-width fields independently of the axis mode profile', async () => {
    const source=await JSZip.loadAsync(fs.readFileSync(path.join(__dirname,'..','fixtures',
      'prism-binary','v10','controlled','line-graph.prism')));
    const doc=await readJson(source,'document.json');
    const binary=await source.file(`graphs/${doc.sheets.graphs[0]}/data.bin`).async('uint8array');
    const {prismBinary:reader,prismCodec:codec}=window.Shared;
    const outer=reader.parseOuter(binary);
    const segment=reader.axisSegmentsByRole(outer).get(0);
    const mode=outer.nodes.get(segment.offset).children.find(record=>record.type===0x00ad);
    expect(mode.size).toBe(41);
    const view=new DataView(binary.buffer,binary.byteOffset,binary.byteLength);
    view.setUint16(segment.start+26,0x40,true);
    view.setUint32(mode.start+37,0x1002e,true);
    view.setUint32(mode.start+29,0,true);
    const size='/payload/config/fontStyles/xTick/fontSize';
    const width='/payload/config/axis/strokeWidth';
    const edits=[{path:size,value:'16pt'},{path:width,value:graphitixPixels(2)}]
      .map(edit=>({...edit,baseline:codec.readAxisNumericBaseline(binary,edit.path,{component:'line'}).value}));
    const original=binary.slice();
    const patched=codec.patchAxisNumericFields(binary,edits,{component:'line'}).after;
    const next=new DataView(patched.buffer,patched.byteOffset,patched.byteLength);
    expect(next.getUint32(mode.start+37,true)).toBe(0x1002e);
    expect(next.getFloat32(mode.start+33,true)).toBe(16);
    expect(reader.extractAxisThickness(reader.parseOuter(patched)).points).toBeCloseTo(2);
    expect(binary).toEqual(original);
    view.setUint32(mode.start+29,7,true);
    expect(codec.locateAxisThickness(binary,'line')).toBeNull();
    expect(reader.locateAxisTextStyleFields(reader.parseOuter(binary),'x').fontSizeSetting).toBeTruthy();
  });

  test('writes Survival tick font sizes through its verified mode-zero child records', async () => {
    const item = await graphStyleFixture('survival-baseline-20261026', 'survival');
    const reader = window.Shared.prismBinary;
    const before = reader.locateAxisThicknessModeRecords(reader.parseOuter(item.graphBinary));
    expect(before?.map(setting => setting.flags)).toEqual([0, 0]);
    const saved = await saveStyleFixture(item, config => {
      config.fontStyles = { ...config.fontStyles,
        xTick: { ...config.fontStyles?.xTick, fontSize: '13pt' },
        yTick: { ...config.fontStyles?.yTick, fontSize: '14pt' } };
    });
    expect(saved.info.axisTextStyles).toMatchObject({
      x: { fontSizePt: 13 }, y: { fontSizePt: 14 }
    });
    const after = reader.locateAxisThicknessModeRecords(reader.parseOuter(saved.binary));
    expect(after?.map(setting => setting.fontSizePt.value)).toEqual([13, 14]);
  });

  test.each(['line', 'scatter', 'survival', 'pie'])('reads the %s native Save As evidence without losing edited settings', async component => {
    const source = new Uint8Array(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'saveback', `${component}-native-saveas.prism`)));
    const zip = await JSZip.loadAsync(source, { checkCRC32: true });
    const document = await readJson(zip, 'document.json');
    const binary = await zip.file(`graphs/${document.sheets.graphs[0]}/data.bin`).async('uint8array');
    const info = await window.Shared.prismBinary.inspect(binary, bytes => pako.inflate(bytes));
    expect(info.labels.title).toBe(`Round trip ${component}`);
    if (component === 'pie') {
      expect(info.pieSlices[1].fillColor.hex).toBe('#ff0000');
      expect(info.pieBorder.outer).toMatchObject({ enabled: true, thickness: { points: 6 }, color: { hex: '#0000ff' } });
    } else {
      const style = info.seriesStyles.find(style => style.dataSetIndex === (component === 'survival' ? 0 : 1));
      if (component === 'scatter') {
        expect(style).toMatchObject({ symbolSize: 9, shape: 'circle', symbolColor: { hex: '#0000ff' } });
        expect(style.symbolColor.opacity).toBeCloseTo(0.5, 2);
        const nativeFields = Object.values(window.Shared.prismBinary.locateSeriesStyleFields(
          window.Shared.prismBinary.parseOuter(binary)
        )).find(entry => entry.dataSetIndex === 1);
        // Prism Save As retains the explicit choice (9) and recalculates the
        // compact display cache (7); the explicit setting is the round-trip value.
        expect(nativeFields.symbolSize.value).toBe(7);
        expect(nativeFields.explicitSymbolSize.value).toBe(9);
      } else {
        expect(style.lineColor.hex).toBe(component === 'line' ? '#ff0000' : '#008000');
        expect(style.plotLineThicknessCode).toBe(component === 'line' ? 12 : 11);
      }
      if (component === 'survival') expect(info.axisRanges.primaryY).toMatchObject({ manual: true, max: 120, majorTickInterval: 20 });
    }
  });

  test.each([
    ['line-graph', 'line'], ['scatter-graph', 'scatter'],
    ['survival-baseline-20261026', 'survival'], ['pie-chart-import-baseline', 'pie']
  ])('shares native title records across %s/%s', async (name, component) => {
    const item = await graphStyleFixture(name, component);
    const saved = await saveStyleFixture(item, config => { config.title = 'Shared title — UTF8'; });
    expect(saved.info.labels.title).toBe('Shared title — UTF8');
  });

  test('Line stroke color and thickness preserve the separate marker colors', async () => {
    const item = await graphStyleFixture('line-graph', 'line');
    const label = item.labels[1];
    const saved = await saveStyleFixture(item, config => {
      config.labelColors[label] = '#ff0000';
      config.seriesStyles[label].lineStroke = '#ff0000';
      config.seriesStyles[label].lineStrokeWidth = graphitixPixels(4);
    });
    expect(saved.info.seriesStyles[1]).toMatchObject({ lineColor: { hex: '#ff0000' }, symbolColor: { hex: '#000000' }, plotLineThicknessCode: 12 });
    expect(saved.info.seriesStyles[0].lineColor.hex).toBe('#000000');
    const outer = window.Shared.prismBinary.parseOuter(saved.binary);
    const target = window.Shared.prismBinary.locateSeriesStyleFields(outer)[1];
    const view = new DataView(saved.binary.buffer, saved.binary.byteOffset, saved.binary.byteLength);
    // Independent Prism-authored 1/4 pt fixtures identify the editable
    // settings mirrors, which Prism uses instead of the plotted snapshot.
    expect(saved.binary[target.styleRecordStart + 145]).toBe(12);
    expect(view.getFloat32(target.styleRecordStart + 261, true)).toBe(30);
  });

  test('Scatter marker color, shape, size and opacity compose without touching sibling series', async () => {
    const item = await graphStyleFixture('scatter-graph', 'scatter');
    const label = item.labels[1];
    const saved = await saveStyleFixture(item, config => {
      config.labelColors[label] = '#0000ff';
      Object.assign(config.labelStyles[label], { fill: '#0000ff', borderColor: '#0000ff', alpha: 0.5, shape: 'square', size: 7 });
    });
    const style = saved.info.seriesStyles.find(style => style.dataSetIndex === 1);
    expect(style).toMatchObject({ shape: 'square', symbolSize: 7, symbolColor: { hex: '#0000ff' }, errorColor: { hex: '#0000ff' } });
    expect(style.symbolColor.opacity).toBeCloseTo(0.5, 2);
    expect(saved.info.seriesStyles[0].symbolColor.hex).toBe(item.payload.config.labelColors[item.labels[0]]);
  });

  test('explicit marker size matches the native choice rather than retaining Auto', async () => {
    const original = new Uint8Array(fs.readFileSync(path.join(__dirname, '../fixtures/prism/v1/test.prism')));
    const item = await makeBinding(original);
    const codec = window.Shared.prismCodec;
    const reader = window.Shared.prismBinary;
    const changed = codec.patchGraphStyleFields(item.graphBinary, [{ path: '/payload/config/labelStyles/Test/size',
      baseline: 4, value: 7 }], { component: 'scatter', seriesLabels: [{ label: 'Test', index: 1 }] }).after;
    const native = await makeBinding(new Uint8Array(fs.readFileSync(path.join(__dirname,
      '../fixtures/prism-binary/v10/saveback/xy-marker-size7-native.prism'))));
    const choices = binary => {
      const fields = reader.locateSeriesStyleFields(reader.parseOuter(binary));
      const view = new DataView(binary.buffer, binary.byteOffset, binary.byteLength);
      return [0, 1].map(index => ({ size: fields[index].symbolSize.value,
        choice: view.getFloat32(fields[index].explicitSymbolSize.offset, true) }));
    };
    expect(choices(changed)).toEqual(choices(native.graphBinary));
    expect(choices(changed)).toEqual([{ size: 4, choice: -3 }, { size: 7, choice: 7 }]);
  });

  test.each(['individual', 'mean', 'mean-sd', 'mean-sem', 'mean-ci', 'mean-range'])(
    'writes numeric XY presentation %s without changing the other dataset', async mode => {
      const source = new Uint8Array(fs.readFileSync(path.join(__dirname, '../fixtures/prism/v1/test.prism')));
      const item = await makeBinding(source);
      const options = { component: 'scatter', seriesIndices: [0, 1] };
      const patched = window.Shared.prismCodec.patchGraphStyleFields(item.graphBinary,
        [{ path: '/payload/config/prismXYPresentation/1', baseline: 'mean-sd', value: mode }], options).after;
      const records = window.Shared.prismBinary.extractSeriesPlotModes(window.Shared.prismBinary.parseOuter(patched));
      expect(records.find(record => record.dataSetIndex === 1).xyPresentation).toBe(mode);
      expect(records.find(record => record.dataSetIndex === 0).xyPresentation).toBe('mean-sd');
      const fields = window.Shared.prismBinary.locateSeriesStyleFields(window.Shared.prismBinary.parseOuter(patched));
      const flags = new DataView(patched.buffer, patched.byteOffset, patched.byteLength).getUint16(fields[1].plotRecordStart + 58, true);
      expect((flags & 0x10) !== 0).toBe(mode === 'individual');
    });

  test('a Scatter display flag without a corresponding native presentation is not silently dropped', async () => {
    const item = await graphStyleFixture('scatter-graph', 'scatter');
    item.payload.config.showErrorBars = false;
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
    await expect(saveStyleFixture(item, config => { config.showErrorBars = true; }))
      .rejects.toThrow(/presentation/);
  });

  test('style map creation exposes its fields instead of blocking its empty container', async () => {
    const item = await graphStyleFixture('individual-baseline-bar', 'box', 'bar');
    item.payload.config.summaryStyles = {};
    item.payload.config.pointStyles = {};
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
    const saved = await saveStyleFixture(item, config => {
      config.summaryStyles[2] = { color: '#ff0000', thickness: graphitixPixels(5) };
      config.pointStyles[2] = { fill: '#008000', stroke: '#008000', borderColor: '#008000' };
    });
    expect(saved.info.seriesStyles.find(style => style.dataSetIndex === 2)).toMatchObject({
      symbolColor: { hex: '#008000' }, symbolBorderColor: { hex: '#008000' },
      errorColor: { hex: '#ff0000' }, errorBarThicknessCode: 13
    });
    const independentOutline = await saveStyleFixture(item, config => {
      config.pointStyles[2] = { fill: '#008000', stroke: '#ff0000', borderColor: '#ff0000' };
    });
    expect(independentOutline.info.seriesStyles.find(style => style.dataSetIndex === 2)).toMatchObject({
      symbolColor: { hex: '#008000' }, symbolBorderColor: { hex: '#ff0000' },
      barBoxBorderColor: { hex: '#000000' }
    });
  });

  test.each([
    ['line', 'line-graph', 'line', config => {
      config.seriesStyles['Mean reaction time'].markerFill = '#008000';
      config.seriesStyles['Mean reaction time'].markerStroke = '#ff00ff';
    }],
    ['scatter', 'scatter-graph', 'scatter', config => {
      config.labelStyles['Median reaction time'].fill = '#0000ff';
      config.labelStyles['Median reaction time'].borderColor = '#ff00ff';
    }],
    ['strip', 'individual-baseline', 'box', config => {
      config.pointStyles ||= {};
      config.pointStyles[1] = { fill: '#0000ff', stroke: '#ff00ff', borderColor: '#ff00ff' };
    }]
  ])('%s marker-outline edits update Prism native color mirrors', async (name, fixture, component, change) => {
    const item = await graphStyleFixture(fixture, component, name === 'strip' ? 'strip' : component);
    const saved = await saveStyleFixture(item, change);
    const fields = window.Shared.prismBinary.locateSeriesStyleFields(
      window.Shared.prismBinary.parseOuter(saved.binary)
    );
    const index = name === 'line' ? 0 : 1;
    const offset = fields[index].styleRecordStart + 233;
    expect(Array.from(saved.binary.subarray(offset, offset + 4))).toEqual([255, 0, 255, 255]);
    expect(Array.from(saved.binary.subarray(fields[index].styleRecordStart + 173,
      fields[index].styleRecordStart + 177))).toEqual([255, 0, 255, 0]);
    expect(Array.from(saved.binary.subarray(fields[index].plotRecordStart + 76,
      fields[index].plotRecordStart + 80))).toEqual([255, 0, 255, 0]);
    expect(saved.info.seriesStyles.find(style => style.dataSetIndex === index).symbolBorderColor.hex).toBe('#ff00ff');
  });

  test('a Prism-authored outline uses separate setting and drawing colors', async () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10',
      'saveback', 'xy-strip-outline-green-native.prism'));
    const zip = await JSZip.loadAsync(source);
    const document = await readJson(zip, 'document.json');
    const binary = await zip.file(`graphs/${document.sheets.graphs[0]}/data.bin`).async('uint8array');
    const reader = window.Shared.prismBinary;
    const info = await reader.inspect(binary, bytes => pako.inflate(bytes));
    const fields = reader.locateSeriesStyleFields(reader.parseOuter(binary));
    const outline = info.seriesStyles.find(style => style.dataSetIndex === 1).symbolBorderColor.rgba;
    expect(outline).toEqual([0, 255, 0, 255]);
    expect(Array.from(binary.subarray(fields[1].styleRecordStart + 233, fields[1].styleRecordStart + 237))).toEqual(outline);
    expect(Array.from(binary.subarray(fields[1].styleRecordStart + 173, fields[1].styleRecordStart + 177))).toEqual([0, 255, 0, 0]);
    expect(Array.from(binary.subarray(fields[1].plotRecordStart + 76, fields[1].plotRecordStart + 80))).toEqual([0, 255, 0, 0]);
  });

  test('native shared marker opacity preserves independent error alpha and rejects asymmetric marker alpha', async () => {
    const zip = await JSZip.loadAsync(fs.readFileSync(path.join(__dirname, '..', 'fixtures',
      'prism-binary', 'v10', 'saveback', 'xy-strip-outline-green-3pt-native.prism')));
    const manifest = await readJson(zip, 'document.json');
    const source = await zip.file(`graphs/${manifest.sheets.graphs[0]}/data.bin`).async('uint8array');
    const { prismBinary: reader, prismCodec: codec } = window.Shared;
    const options = { component: 'box', graphType: 'strip' };
    const opacityPath = '/payload/config/pointStyles/1/opacity';
    const colorPath = '/payload/config/pointStyles/1/borderColor';
    const read = async binary => (await reader.inspect(binary, bytes => pako.inflate(bytes)))
      .seriesStyles.find(style => style.dataSetIndex === 1);
    const original = await read(source);
    expect(original.symbolOutlined).toBe(true);
    const baseline = codec.readGraphStyleBaseline(source, opacityPath, options);
    expect(baseline).toEqual({ found: true, value: 1 });
    const patched = codec.patchGraphStyleFields(source, [{ path: opacityPath,
      baseline: baseline.value, value: 64 / 255 }], options).after;
    const updated = await read(patched);
    expect(updated.symbolColor.rgba[3]).toBe(64);
    expect(updated.symbolBorderColor.rgba[3]).toBe(64);
    expect(updated.errorColor.rgba).toEqual(original.errorColor.rgba);

    // Independent outline alpha is a genuine native setting, not a second
    // Graphitix opacity field. Reproduce the two native storage mirrors.
    const asymmetric = source.slice();
    const outer = reader.parseOuter(asymmetric);
    const fields = reader.locateSeriesStyleFields(outer)[1];
    asymmetric[fields.styleRecordStart + 236] = 64;
    const tree = reader.parsePropertyTree(pako.inflate(reader.extractZvalFrame(outer).payload));
    const properties = tree.get('SEDObject_Array').filter(value => value.get('XYPlot_Map'))[1].get('XYPlot_Map');
    properties.get('PCFF_Plot::symbolBorderColor').bytes[3] = 64;
    const divergent = codec.replacePropertyTree(asymmetric, tree).after;
    expect(codec.readGraphStyleBaseline(divergent, opacityPath, options)).toEqual({ found: false });
    expect(() => codec.patchGraphStyleFields(divergent,
      [{ path: opacityPath, baseline: 1, value: 0.5 }], options)).toThrow(/opacity differ/);
    const recolored = codec.patchGraphStyleFields(divergent, [{ path: colorPath,
      baseline: codec.readGraphStyleBaseline(divergent, colorPath, options).value, value: '#ff00ff' }], options).after;
    const result = await read(recolored);
    expect(result.symbolColor.rgba).toEqual(original.symbolColor.rgba);
    expect(result.symbolBorderColor.rgba).toEqual([255, 0, 255, 64]);
    expect(result.errorColor.rgba[3]).toBe(original.errorColor.rgba[3]);
    const fillPath = '/payload/config/pointStyles/1/markerFillAlpha';
    const outlinePath = '/payload/config/pointStyles/1/markerOutlineAlpha';
    expect(codec.readGraphStyleBaseline(divergent,fillPath,options)).toEqual({found:true,value:0});
    expect(codec.readGraphStyleBaseline(divergent,outlinePath,options).value).toBeCloseTo(1-64/255,10);
    const hollow = codec.patchGraphStyleFields(divergent,[{path:fillPath,baseline:0,value:1}],options).after;
    const hollowStyle = await read(hollow);
    expect(hollowStyle.symbolColor.rgba[3]).toBe(0);
    expect(hollowStyle.symbolBorderColor.rgba).toEqual(result.symbolBorderColor.rgba.map((v,i)=>i===3?v:original.symbolBorderColor.rgba[i]));
    expect(hollowStyle.errorColor.rgba).toEqual(original.errorColor.rgba);
    const opaqueOutline = codec.patchGraphStyleFields(hollow,[{path:outlinePath,baseline:1-64/255,value:0}],options).after;
    const final = await read(opaqueOutline);
    expect(final.symbolColor.rgba[3]).toBe(0);
    expect(final.symbolBorderColor.rgba[3]).toBe(255);
    expect(final.errorColor.rgba).toEqual(original.errorColor.rgba);
  });

  test('marker outline color and width match Prism-authored dataset records', async () => {
    const readBinary = async name => {
      const zip = await JSZip.loadAsync(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'saveback', name)));
      const document = await readJson(zip, 'document.json');
      return zip.file(`graphs/${document.sheets.graphs[0]}/data.bin`).async('uint8array');
    };
    const source = await readBinary('xy-strip-outline-baseline-native.prism');
    const native = await readBinary('xy-strip-outline-green-3pt-native.prism');
    const codec = window.Shared.prismCodec;
    const options = { component: 'box', graphType: 'strip' };
    const colorPath = '/payload/config/pointStyles/1/borderColor';
    const widthPath = '/payload/config/pointStyles/1/borderWidth';
    const patched = codec.patchGraphStyleFields(source, [
      { path: colorPath, baseline: codec.readGraphStyleBaseline(source, colorPath, options).value, value: '#00ff00' },
      { path: widthPath, baseline: codec.readGraphStyleBaseline(source, widthPath, options).value, value: 3.832 }
    ], options).after;
    const reader = window.Shared.prismBinary;
    const records = binary => {
      const field = reader.locateSeriesStyleFields(reader.parseOuter(binary))[1];
      return [Array.from(binary.subarray(field.styleRecordStart, field.styleRecordStart + 313)),
        Array.from(binary.subarray(field.plotRecordStart, field.plotRecordStart + 144))];
    };
    expect(records(patched)).toEqual(records(native));
    const style = (await reader.inspect(patched, bytes => pako.inflate(bytes))).seriesStyles.find(item => item.dataSetIndex === 1);
    expect(style).toMatchObject({ shape: 'circle', symbolOutlined: true, symbolBorderThickness: { points: 3 },
      symbolColor: { hex: '#0000ff' }, symbolBorderColor: { hex: '#00ff00' } });
  });

  test.each([
    ['xy-strip-outline-green-half-native.prism', 0.5],
    ['xy-strip-outline-green-1pt-native.prism', 1]
  ])('marker width matches the Prism preset in %s', async (name, points) => {
    const readBinary = async filename => {
      const zip = await JSZip.loadAsync(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'saveback', filename)));
      const document = await readJson(zip, 'document.json');
      return zip.file(`graphs/${document.sheets.graphs[0]}/data.bin`).async('uint8array');
    };
    const source = await readBinary('xy-strip-outline-green-3pt-native.prism');
    const native = await readBinary(name);
    const reader = window.Shared.prismBinary;
    const codec = window.Shared.prismCodec;
    const options = { component: 'box', graphType: 'strip' };
    const pathName = '/payload/config/pointStyles/1/borderWidth';
    const patched = codec.patchGraphStyleFields(source, [{ path: pathName,
      baseline: codec.readGraphStyleBaseline(source, pathName, options).value,
      value: graphitixPixels(points) }], options).after;
    const widthRecords = binary => {
      const field = reader.locateSeriesStyleFields(reader.parseOuter(binary))[1];
      return [binary[field.styleRecordStart + 157], binary[field.plotRecordStart + 124],
        ...binary.subarray(field.styleRecordStart + 273, field.styleRecordStart + 277)];
    };
    expect(widthRecords(patched)).toEqual(widthRecords(native));
    const info = await reader.inspect(patched, bytes => pako.inflate(bytes));
    expect(info.seriesStyles.find(style => style.dataSetIndex === 1).symbolBorderThickness.points).toBe(points);
  });

  test.each([
    ['xy-strip-outline-green-3pt-native.prism', 'circle'],
    ['xy-strip-outline-square-native.prism', 'square'],
    ['xy-strip-outline-triangle-native.prism', 'triangle-up'],
    ['xy-strip-outline-triangle-down-native.prism', 'triangle-down']
  ])('imports the Prism outlined symbol in %s', async (name, shape) => {
    const zip = await JSZip.loadAsync(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'saveback', name)));
    const document = await readJson(zip, 'document.json');
    const binary = await zip.file(`graphs/${document.sheets.graphs[0]}/data.bin`).async('uint8array');
    const info = await window.Shared.prismBinary.inspect(binary, bytes => pako.inflate(bytes));
    expect(info.seriesStyles.find(style => style.dataSetIndex === 1)).toMatchObject({
      shape, symbolOutlined: true, symbolBorderThickness: { points: 3 }
    });
  });

  test('a bar border and an outlined point keep independent colors', async () => {
    const item = await graphStyleFixture('individual-baseline-bar-plus-individual-value-overlay', 'box', 'bar');
    item.payload.config.shapeStyles = {};
    item.payload.config.pointStyles = {};
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
    const saved = await saveStyleFixture(item, config => {
      config.shapeStyles[2] = { borderColor: '#ff0000' };
      config.pointStyles[2] = { fill: '#0000ff', stroke: '#00ff00', borderWidth: graphitixPixels(3) };
    });
    const style = saved.info.seriesStyles.find(entry => entry.dataSetIndex === 2);
    expect(style).toMatchObject({ barBoxBorderColor: { hex: '#ff0000' }, symbolColor: { hex: '#0000ff' },
      symbolBorderColor: { hex: '#00ff00' }, symbolOutlined: true, symbolBorderThickness: { points: 3 } });
    const field = window.Shared.prismBinary.locateSeriesStyleFields(window.Shared.prismBinary.parseOuter(saved.binary))[2];
    expect(Array.from(saved.binary.subarray(field.plotRecordStart + 76, field.plotRecordStart + 80))).toEqual([0, 255, 0, 0]);
  });

  test.each(['line','scatter'])('native %s global marker paint preserves error and line paint', async component => {
    const item = await graphStyleFixture(component+'-graph',component);
    const original = window.Shared.prismBinary.extractSeriesStyles(window.Shared.prismBinary.parseOuter(item.graphBinary));
    const collection=component==='line'?'seriesStyles':'labelStyles';
    for(const [index,label] of item.labels.entries()){
      const style=item.payload.config[collection][label];
      const native=original.find(s=>s.dataSetIndex===index);
      style.markerFillAlpha=1-native.symbolColor.opacity;
      style.markerOutlineAlpha=1-native.symbolBorderColor.opacity;
    }
    item.binding.savebackProof=await window.Shared.prismDocument.createSavebackProof(item.payload,item.layout,item.metadata);
    item.binding.savebackProof.prismGraphBinaryHash=await window.Shared.prismDocument.sha256(item.graphBinary);
    const saved=await saveStyleFixture(item, config=>{
      config.markerFillAlpha=0.8; config.markerOutlineAlpha=0.2;
      for(const style of Object.values(config[collection])){
        style.markerFillAlpha=0.8; style.markerOutlineAlpha=0.2;
      }
    });
    for(const style of saved.info.seriesStyles){
      expect(style.symbolColor.rgba[3]).toBe(51);
      expect(style.symbolBorderColor.rgba[3]).toBe(204);
      const old=original.find(s=>s.dataSetIndex===style.dataSetIndex);
      expect(style.errorColor.rgba).toEqual(old.errorColor.rgba);
      expect(style.lineColor.rgba).toEqual(old.lineColor.rgba);
    }
  });

  privateWitnessTest(test, 'GRAPHITIX_PRISM_GEL_PH_FIXTURE', 'file', PRIVATE_WITNESS_REASON)(
    'GelComponent marker codec preserves peer plots and native writer respects container admission', async () => {
      const source = new Uint8Array(fs.readFileSync(process.env.GRAPHITIX_PRISM_GEL_PH_FIXTURE));
      const graphId = 'B267185B-5B4C-4F9F-829B-7D3F71A1F95A';
      const identityGraphId = 'A5ED7D5D-A17E-4513-8785-5A07AAAC896B';
      const dataSheetId = 'FBF0B662-4C91-4688-976A-FDF8D6B1E8A5';
      const item = await makeBinding(source,{graphId,dataSheetId});
      const {prismBinary:reader,prismDocument:doc} = window.Shared;
      const info = await reader.inspect(item.graphBinary,bytes=>pako.inflate(bytes));
      const table = (await readJson(item.zip,'data/sheets/'+dataSheetId+'/sheet.json')).table;
      const graph = await readJson(item.zip,'graphs/'+graphId+'/sheet.json');
      const labels = await Promise.all(item.binding.datasetIds.map(async id=>(await readJson(item.zip,'data/sets/'+id+'.json')).title));
      const x = await readJson(item.zip,'data/sets/'+table.xDataSet+'.json');
      const rows = (await item.zip.file('data/tables/'+table.uid+'/data.csv').async('string')).trimEnd().split(/\r?\n/).map(row=>['',...row.split(',')]);
      const records = info.seriesStyles.map(style=>{
        const sourceId=graph.inputDataSets[style.dataSetIndex];
        return {plotObjectId:String(style.plotObjectId),sourceId,dataSetId:sourceId,index:item.binding.datasetIds.indexOf(sourceId)};
      });
      expect(records.every(record=>record.index>=0)).toBe(true);
      const styles=Object.fromEntries(info.seriesStyles.map(style=>['plot:'+style.plotObjectId,{
        markerFillAlpha:1-style.symbolColor.opacity,markerOutlineAlpha:1-style.symbolBorderColor.opacity
      }]));
      item.payload={type:'scatter',data:[['Labels',x.title,...labels],...rows],config:{
        ...item.payload.config,graphType:'scatter',tableFormat:'grouped',
        grouped:{replicatesPerGroup:1},prismDatasetPresentation:records,labelStyles:styles,
        title:info.labels.title,xLabel:info.labels.xLabel,yLabel:info.labels.yLabel
      }};
      item.metadata={...item.metadata,type:'scatter',title:graph.title};
      item.binding.component='scatter';
      item.binding.savebackProof=await doc.createSavebackProof(item.payload,item.layout,item.metadata);
      item.binding.savebackProof.prismGraphBinaryHash=await doc.sha256(item.graphBinary);
      const target=info.seriesStyles.find(style=>style.symbolColor.opacity===0&&style.symbolBorderColor.opacity===1);
      expect(target).toBeTruthy();
      const codec=window.Shared.prismCodec;
      const markerPath='/payload/config/labelStyles/plot:'+target.plotObjectId+'/markerOutlineAlpha';
      const options={component:'scatter',graphType:'scatter',tableFormat:table.format,dataFormat:table.dataFormat,
        sourceDatasetIds:item.binding.datasetIds,graphDatasetIds:graph.inputDataSets,
        seriesIndices:item.binding.datasetIds.map(id=>graph.inputDataSets.indexOf(id)),plotOccurrences:records};
      const baseline=codec.readGraphStyleBaseline(item.graphBinary,markerPath,options);
      expect(baseline).toEqual({found:true,value:0});
      const originalBinary=item.graphBinary.slice();
      const patched=codec.patchGraphStyleFields(item.graphBinary,[{path:markerPath,baseline:baseline.value,value:0.4}],options).after;
      expect(item.graphBinary).toEqual(originalBinary);
      const patchedInfo=await reader.inspect(patched,bytes=>pako.inflate(bytes));
      const payload=JSON.parse(JSON.stringify(item.payload));
      payload.config.labelStyles['plot:'+target.plotObjectId].markerOutlineAlpha=0.4;
      const document=await readJson(item.zip,'document.json');
      const supported=window.Shared.prismCapabilities.isSupportedProfile({formatVersion:document.formatVersion,
        prismVersion:document.modifiedBy?.version||document.createdBy?.version,
        prismPlatform:document.modifiedBy?.platform||document.createdBy?.platform});
      const result=await window.Shared.prismWriter.preflight({sourceBytes:source,
        descriptor:{baselineHash:await doc.sha256(source)},
        bindings:[{tab:{id:'gel-marker-owner',...item.metadata,payload,layout:item.layout},binding:item.binding}]});
      const editedMember='graphs/'+graphId+'/data.bin';
      let verifiedZip=item.zip;
      if(supported){
        expect(result.available).toBe(true);
        verifiedZip=await JSZip.loadAsync(result.candidateBytes,{checkCRC32:true});
        expect(await verifiedZip.file(editedMember).async('uint8array')).toEqual(patched);
      }else{
        expect(result).toMatchObject({available:false,reason:expect.stringContaining(document.formatVersion)});
        expect(result.candidateBytes).toBeUndefined();
      }
      for(const actual of patchedInfo.seriesStyles){
        const old=info.seriesStyles.find(style=>style.plotObjectId===actual.plotObjectId);
        expect(actual.symbolColor.rgba).toEqual(old.symbolColor.rgba);
        expect(actual.symbolBorderColor.rgba).toEqual(actual.plotObjectId===target.plotObjectId?[...old.symbolBorderColor.rgba.slice(0,3),153]:old.symbolBorderColor.rgba);
        expect(actual.errorColor.rgba).toEqual(old.errorColor.rgba);
      }
      if(supported){
        const names=Object.keys(item.zip.files).filter(name=>!item.zip.files[name].dir);
        for(const name of names.filter(name=>name!==editedMember)){
          expect(await verifiedZip.file(name).async('uint8array')).toEqual(await item.zip.file(name).async('uint8array'));
        }
      }
      const identity=await reader.inspect(await verifiedZip.file('graphs/'+identityGraphId+'/data.bin').async('uint8array'),bytes=>pako.inflate(bytes));
      expect(identity.equationLines).toHaveLength(1);
      expect(identity.equationLines[0]).toMatchObject({slope:1,intercept:0});
    });

  test('older native save proofs tolerate absent marker defaults and route equation edits to source admission', async () => {
    const doc = window.Shared.prismDocument;
    const payload={type:'scatter',data:[['X','Y'],[1,2]],config:{axis:{strokeWidth:1}}};
    const metadata={title:'XY',type:'scatter',uiState:null};
    const proof=await doc.createSavebackProof(payload,{},metadata);
    const updated=JSON.parse(JSON.stringify(payload));
    updated.config.markerFillAlpha=null; updated.config.markerOutlineAlpha=null;
    updated.config.axis.equationLines=[];
    const migrated=await doc.compareSavebackProof(proof,updated,{},metadata);
    expect(migrated.valid).toBe(true);
    expect(migrated.changedPaths).toEqual([]);
    updated.config.axis.equationLines=[{slope:1,intercept:0,lineColor:'#000000',lineWidth:1,linePattern:'dashed',lineTransparency:0}];
    const changed=await doc.compareSavebackProof(proof,updated,{},metadata);
    expect(changed.valid).toBe(true);
    expect(changed.numericPaths).toContain('/payload/config/axis/equationLines');
    expect(window.Shared.prismCapabilities.classifySavePath('/payload/config/axis/equationLines'))
      .toMatchObject({kind:'native-candidate',id:'identity-reference-line'});
    const identityProof=await doc.createSavebackProof(updated,{},metadata);
    expect((await doc.compareSavebackProof(identityProof,updated,{},metadata)).valid).toBe(true);
    const item=await makeBinding(sourceBytes);
    const {prismCodec:codec}=window.Shared;
    const field='/payload/config/axis/equationLines';
    updated.config.axis.equationLines[0].slope=2;
    expect((await doc.compareSavebackProof(identityProof,updated,{},metadata)).numericPaths).toContain(field);
    expect(()=>codec.patchNativeFieldContracts(item.graphBinary,[{path:field,value:updated.config.axis.equationLines}],{component:'scatter'})).toThrow('profile');
    updated.config.axis.equationLines=[];
    expect((await doc.compareSavebackProof(identityProof,updated,{},metadata)).numericPaths).toContain(field);
    expect(()=>codec.patchNativeFieldContracts(item.graphBinary,[{path:field,value:[]}],{component:'scatter'})).toThrow('profile');
  });

  test('Box global marker paint writes effective independent channels and preserves local overrides', async () => {
    const item = await graphStyleFixture('individual-baseline', 'box', 'strip');
    const original = window.Shared.prismBinary.extractSeriesStyles(window.Shared.prismBinary.parseOuter(item.graphBinary));
    item.payload.config.pointStyles = Object.fromEntries(original.map(style => [style.dataSetIndex,{
      markerFillAlpha:1-style.symbolColor.opacity, markerOutlineAlpha:1-style.symbolBorderColor.opacity
    }]));
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(item.payload,item.layout,item.metadata);
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
    const saved = await saveStyleFixture(item, config => {
      config.pointGlobalStyle = {markerFillAlpha:0.8,markerOutlineAlpha:0.2};
      for(const style of Object.values(config.pointStyles)) {
        style.markerFillAlpha=0.8; style.markerOutlineAlpha=0.2;
      }
      config.pointStyles[1].markerFillAlpha=0.25;
    });
    for(const style of saved.info.seriesStyles) {
      expect(style.symbolColor.rgba[3]).toBe(Math.round((1-(style.dataSetIndex===1?0.25:0.8))*255));
      expect(style.symbolBorderColor.rgba[3]).toBe(204);
      expect(style.errorColor.rgba).toEqual(original.find(s=>s.dataSetIndex===style.dataSetIndex).errorColor.rgba);
    }
    const inherited = await saveStyleFixture(item, config => {
      config.pointGlobalStyle={markerFillAlpha:1};
      delete config.pointStyles[1].markerFillAlpha;
    });
    expect(inherited.info.seriesStyles.find(s=>s.dataSetIndex===1).symbolColor.rgba[3]).toBe(0);
    for(const style of inherited.info.seriesStyles.filter(s=>s.dataSetIndex!==1)) {
      expect(style.symbolColor.rgba).toEqual(original.find(s=>s.dataSetIndex===style.dataSetIndex).symbolColor.rgba);
    }
  });

  test('strip summary edits use the line records without changing marker or body colors', async () => {
    const item = await graphStyleFixture('individual-baseline', 'box', 'strip');
    item.payload.config.summaryStyles = {};
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
    const saved = await saveStyleFixture(item, config => {
      config.summaryStyles[1] = { color: '#ff0000', thickness: graphitixPixels(3) };
    });
    const style = saved.info.seriesStyles.find(entry => entry.dataSetIndex === 1);
    expect(style).toMatchObject({ lineColor: { hex: '#ff0000' }, plotLineThicknessCode: 11,
      symbolColor: { hex: '#000000' }, barBoxBorderColor: { hex: '#000000' } });
  });

  test('independent box summary edits cannot silently recolor the box body', async () => {
    const item = await graphStyleFixture('individual-baseline-boxplot', 'box', 'box');
    item.payload.config.summaryStyles = {};
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
    await expect(saveStyleFixture(item, config => {
      config.summaryStyles[1] = { color: '#ff0000' };
    })).rejects.toThrow(/missing-series-style-baseline/);
  });

  test.each([['xy-individual-values-baseline', 'strip'], ['xy-boxplot-baseline', 'box']])(
    'categorical %s writes original XY cells and dataset names without replacing replicates by means', async (name, graphType) => {
      const item = await graphStyleFixture(name, 'box', graphType);
      const table = (await readJson(item.zip, `data/sheets/${item.binding.dataSheetId}/sheet.json`)).table;
      const records = (await item.zip.file(`data/tables/${table.uid}/data.csv`).async('string')).trimEnd().split(/\r?\n/).map(row => row.split(','));
      item.payload.data = [['Hours', 'Control', 'Control Rep 2', 'Control Rep 3', 'Treated', 'Treated Rep 2', 'Treated Rep 3'], ...records];
      item.payload.config.prismGraphPresentation = { version: 1, kind: 'xy-row-means', xColumn: 0,
        rowTitleColumn: null, seriesColumns: [[1, 2, 3], [4, 5, 6]] };
      item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
      item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
      const saved = await saveStyleFixture(item, (_config, payload) => {
        payload.data[1] = ['3', '45', '55', '65', '34', '31', '29'];
        payload.data[0][1] = 'Renamed control';
      });
      const rows = (await saved.zip.file(`data/tables/${table.uid}/data.csv`).async('string')).trimEnd().split(/\r?\n/).map(row => row.split(','));
      expect(rows).toEqual([['3', '45', '55', '65', '34', '31', '29'], ...records.slice(1)]);
      expect((await readJson(saved.zip, `data/sets/${item.binding.datasetIds[0]}.json`)).title).toBe('Renamed control');
      expect(saved.info.columnGraphType).toBe(graphType);
      await expect(saveStyleFixture(item, (config, payload) => {
        payload.data[1][2] = '55'; delete config.prismGraphPresentation;
      })).rejects.toThrow(/projection|unsupported-source-state/);
    }
  );

  test.each([
    ['xy-individual-values-baseline', 'strip', 'box'],
    ['xy-boxplot-baseline', 'box', 'strip']
  ])('writes Prism %s graph type %s → %s without rewriting the XY table', async (fixture, from, to) => {
    const item = await graphStyleFixture(fixture, 'box', from);
    const table = (await readJson(item.zip, `data/sheets/${item.binding.dataSheetId}/sheet.json`)).table;
    const original = await item.zip.file(`data/tables/${table.uid}/data.csv`).async('string');
    const saved = await saveStyleFixture(item, config => { config.graphType = to; });
    expect(saved.info.columnGraphType).toBe(to);
    expect((await readJson(saved.zip, `data/sheets/${item.binding.dataSheetId}/sheet.json`)).table.format).toBe('xy');
    expect(await saved.zip.file(`data/tables/${table.uid}/data.csv`).async('string')).toBe(original);
  });

  test('writes Column Strip to Bar with a large mixed graph-style batch', async () => {
    const item = await graphStyleFixture('individual-baseline', 'box', 'strip');
    const table = (await readJson(item.zip, `data/sheets/${item.binding.dataSheetId}/sheet.json`)).table;
    const original = await item.zip.file(`data/tables/${table.uid}/data.csv`).async('string');
    const saved = await saveStyleFixture(item, config => {
      config.graphType = 'bar';
      config.title = 'Styled Column Bar';
      config.axis = { ...config.axis, strokeWidth: graphitixPixels(3), color: '#d12345' };
      config.fontStyles = {
        graphTitle: { fontFamily: 'Georgia', fontSize: '16pt', fontWeight: '700', fontStyle: 'italic', fill: '#67293b' },
        xTick: { fontFamily: 'Trebuchet MS', fontSize: '14pt', fontWeight: '400', fill: '#994411' },
        yTick: { fontFamily: 'Corbel', fontSize: '13pt', fontWeight: '700', fill: '#336688' }
      };
      config.pointStyles = { 1: { fill: '#008000', borderColor: '#ff00ff', borderWidth: graphitixPixels(2), shape: 'triangle-down', size: 7 } };
      config.shapeStyles = { 1: { fill: '#dda900', borderColor: '#1d77aa', thickness: graphitixPixels(3) } };
      config.summaryStyles = { 1: { color: '#ff0000', thickness: graphitixPixels(2) } };
      config.showGrid = true;
    });
    expect(saved.info.columnGraphType).toBe('bar');
    expect(saved.info.columnPointMode).toBe('overlay');
    expect(saved.info.labels.title).toBe('Styled Column Bar');
    expect(saved.info.seriesPlotModes.every(mode => mode.presentationCode === 2 && mode.errorCode === 1
      && mode.columnSummary === 'mean-sd' && mode.errorDirectionCode === 0)).toBe(true);
    expect(saved.info.axisThickness.points).toBe(3);
    expect(saved.info.axisPresentation.stroke).toBe('#d12345');
    expect(saved.info.axisPresentation.x.textColor.hex).toBe('#994411');
    expect(saved.info.axisPresentation.primaryY.textColor.hex).toBe('#336688');
    expect(saved.info.seriesStyles.find(style => style.dataSetIndex === 1)).toMatchObject({
      symbolColor: { hex: '#008000' }, symbolBorderColor: { hex: '#ff00ff' },
      barBoxBorderColor: { hex: '#1d77aa' }, errorColor: { hex: '#ff0000' }
    });
    expect(await saved.zip.file(`data/tables/${table.uid}/data.csv`).async('string')).toBe(original);
  });

  test('converts a Strip graph whose independent axis profile changes the legacy header byte', async () => {
    const item = await graphStyleFixture('individual-baseline', 'box', 'strip');
    const reader = window.Shared.prismBinary;
    const outer = reader.parseOuter(item.graphBinary);
    const graphHeader = outer.records.find(record => record.type === 0x0013 && record.size === 48);
    const typeLabel = outer.records.find(record => record.type === 0x1009 && record.size === 29);
    const typeCaption = outer.records.find(record => record.type === 0x0081);
    const graphPresentation = outer.records.find(record => record.type === 0x000a && record.size === 301);
    expect(graphHeader).toBeTruthy();
    item.graphBinary[graphHeader.start + 26] = 12;
    outer.records.filter(record => record.type === 0x8028 && record.size === 144).forEach(plot => {
      item.graphBinary[plot.start + 14] = 2;
      item.graphBinary[plot.start + 19] = 1;
    });
    expect(typeLabel).toBeTruthy();
    expect(typeCaption).toBeTruthy();
    expect(graphPresentation).toBeTruthy();
    typeLabel.type = 0x0009;
    typeCaption.size = 6;
    item.graphBinary.set([42, 0, 66, 0, 108, 0], typeCaption.start);
    graphPresentation.size = 300;
    [[24, 0], [28, 0], [29, 0], [32, 0], [33, 0], [36, 0], [38, 0], [80, 0], [82, 0], [287, 255], [292, 0]]
      .forEach(([offset, value]) => { item.graphBinary[graphPresentation.start + offset] = value; });
    item.graphBinary = reader.serializeOuter(outer);
    const member = `graphs/${item.binding.graphId}/data.bin`;
    item.zip.file(member, item.graphBinary);
    item.source = new Uint8Array(await item.zip.generateAsync({ type: 'uint8array' }));
    item.payload.config.fill = '#d1d1d1';
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(
      item.payload, item.layout, item.metadata
    );
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);

    const saved = await saveStyleFixture(item, config => {
      config.graphType = 'bar';
      config.title = 'Converted with a nondefault axis profile';
      config.axis = { ...config.axis, strokeWidth: graphitixPixels(3) };
      config.fontStyles = { ...config.fontStyles,
        xTick: { ...config.fontStyles?.xTick, fontWeight: '700' },
        yTick: { ...config.fontStyles?.yTick, fontStyle: 'italic', fill: '#336688' } };
      config.pointStyles = { ...config.pointStyles,
        1: { ...config.pointStyles?.[1], borderColor: '#ff00ff' } };
    });

    expect(saved.info.columnGraphType).toBe('bar');
    expect(saved.info.columnPointMode).toBe('overlay');
    expect(saved.info.axisThickness.points).toBe(3);
    expect(saved.info.labels.title).toBe('Converted with a nondefault axis profile');
    expect(saved.info.axisPresentation.x.textColor.hex).toBe('#000000');
    expect(saved.info.axisPresentation.primaryY.textColor.hex).toBe('#336688');
    const barStyles = reader.parseOuter(saved.binary).records
      .filter(record => record.type === 0x009c && record.size === 313);
    expect(barStyles.map(record => saved.binary[record.start + 15] & 0x10)).toEqual([16, 16, 16]);
    expect(saved.info.seriesStyles.map(style => style.fillColor.rgba))
      .toEqual(Array.from({ length: 3 }, () => [209, 209, 209, 255]));
    expect(reader.extractAxisRanges(reader.parseOuter(saved.binary)).primaryY.max).toBeGreaterThan(0);
  });

  test.each([
    ['individual-baseline-bar', 'overlay', 'both', 2, 2, false],
    ['individual-baseline-bar-plus-individual-value-overlay', 'none', 'upper', 5, 0, false],
    ['individual-baseline-bar', 'overlay', 'both', 2, 2, true]
  ])('writes Column Bar point display from %s in one style batch', async (fixture, pointMode, errorMode,
    presentationCode, errorDirectionCode, targetFlip) => {
    const item = await graphStyleFixture(fixture, 'box', 'bar');
    const saved = await saveStyleFixture(item, config => {
      config.pointMode = pointMode;
      config.errorMode = errorMode;
      config.flipAxes = targetFlip;
      config.title = 'Bar with individual values';
      config.axis = { ...config.axis, strokeWidth: graphitixPixels(3), color: '#d12345' };
    });
    if (process.env.PRISM_STYLE_BATCH_OUTPUT && targetFlip) {
      fs.mkdirSync(process.env.PRISM_STYLE_BATCH_OUTPUT, { recursive: true });
      fs.writeFileSync(path.join(process.env.PRISM_STYLE_BATCH_OUTPUT, 'mixed-prism-flipped-overlay-candidate.prism'),
        saved.result.candidateBytes);
    }
    expect(saved.info.columnGraphType).toBe('bar');
    expect(saved.info.columnFlipAxes).toBe(targetFlip);
    expect(saved.info.columnPointMode).toBe(pointMode);
    expect(saved.info.labels.title).toBe('Bar with individual values');
    expect(saved.info.axisThickness.points).toBe(3);
    expect(saved.info.seriesPlotModes).toHaveLength(3);
    expect(saved.info.seriesPlotModes.map(mode => [mode.presentationCode, mode.errorDirectionCode,
      mode.columnSummary])).toEqual(Array(3).fill([presentationCode, errorDirectionCode,
      presentationCode === 2 ? 'mean-sd' : null]));
  });

  test.each([
    ['individual-baseline-flipped', 'strip', 'bar', true],
    ['individual-baseline-bar', 'bar', 'strip', false],
    ['individual-baseline-bar-flipped', 'bar', 'strip', true]
  ])('converts %s to %s while preserving orientation and source data', async (fixture, from, to, flipped) => {
    const item = await graphStyleFixture(fixture, 'box', from);
    const table = (await readJson(item.zip, `data/sheets/${item.binding.dataSheetId}/sheet.json`)).table;
    const original = await item.zip.file(`data/tables/${table.uid}/data.csv`).async('string');
    const saved = await saveStyleFixture(item, config => {
      config.graphType = to;
      config.title = `Converted ${to}`;
      config.axis = { ...config.axis, strokeWidth: graphitixPixels(3) };
      config.fontStyles = { ...config.fontStyles,
        xTick: { ...config.fontStyles?.xTick, fontWeight: '400', fontStyle: 'italic' },
        yTick: { ...config.fontStyles?.yTick, fontWeight: '700', fontStyle: 'italic', fill: '#336688' } };
      config.pointStyles = { ...config.pointStyles,
        1: { ...config.pointStyles?.[1], borderColor: '#ff00ff', borderWidth: graphitixPixels(2) } };
    });
    expect(saved.info).toMatchObject({ columnGraphType: to, columnFlipAxes: flipped, labels: { title: `Converted ${to}` } });
    const presentation = to === 'bar' && saved.info.columnPointMode === 'overlay' ? 2 : (to === 'bar' ? 5 : 2);
    expect(saved.info.seriesPlotModes.map(mode => [mode.presentationCode, mode.errorCode]))
      .toEqual(Array(saved.info.seriesPlotModes.length).fill(to === 'bar' ? [presentation, 1] : [2, 0]));
    expect(saved.info.axisThickness.points).toBe(3);
    expect(saved.info.axisPresentation.primaryY.textColor.hex).toBe('#336688');
    expect(saved.info.axisTextStyles).toMatchObject({
      x: { bold: false, italic: true }, y: { bold: true, italic: true }
    });
    expect(saved.info.seriesStyles.find(style => style.dataSetIndex === 1).symbolBorderColor.hex).toBe('#ff00ff');
    expect(await saved.zip.file(`data/tables/${table.uid}/data.csv`).async('string')).toBe(original);
  });

  test.each([
    ['individual-baseline', 'strip', 'box'],
    ['individual-baseline-boxplot', 'box', 'strip'],
    ['individual-baseline-boxplot', 'box', 'bar'],
    ['individual-baseline-bar', 'bar', 'box']
  ])('converts Column %s from %s to %s in a mixed style batch', async (fixture, from, to) => {
    const item = await graphStyleFixture(fixture, 'box', from);
    const table = (await readJson(item.zip, `data/sheets/${item.binding.dataSheetId}/sheet.json`)).table;
    const original = await item.zip.file(`data/tables/${table.uid}/data.csv`).async('string');
    const saved = await saveStyleFixture(item, config => {
      config.graphType = to;
      config.title = `Converted ${to}`;
      config.axis = { ...config.axis, strokeWidth: graphitixPixels(3), color: '#d12345' };
      config.fontStyles = {
        graphTitle: { fontWeight: '700', fontStyle: 'italic' },
        xTick: { fontWeight: '400', fontStyle: 'italic', fill: '#994411' },
        yTick: { fontWeight: '700', fontStyle: 'italic', fill: '#336688' }
      };
      config.pointStyles = { 1: { fill: '#008000', borderColor: '#ff00ff',
        borderWidth: graphitixPixels(2), shape: 'triangle-down', size: 7 } };
      if (to === 'box') {
        config.shapeStyles = { 1: { fill: '#dda900', borderColor: '#1d77aa', thickness: graphitixPixels(3) } };
      }
      config.showGrid = true;
    });
    expect(saved.info).toMatchObject({ columnGraphType: to, labels: { title: `Converted ${to}` },
      axisFrameGrid: { gridAxes: { x: false, y: true } } });
    const presentation = to === 'bar' && saved.info.columnPointMode === 'overlay' ? 2 : (to === 'bar' ? 5 : 2);
    expect(saved.info.seriesPlotModes.map(mode => [mode.presentationCode, mode.errorCode]))
      .toEqual(Array(saved.info.seriesPlotModes.length).fill(to === 'bar' ? [presentation, 1] : [2, 0]));
    expect(saved.info.axisThickness.points).toBe(3);
    expect(saved.info.axisPresentation.stroke).toBe('#d12345');
    expect(saved.info.axisPresentation.x.textColor.hex).toBe('#994411');
    expect(saved.info.axisPresentation.primaryY.textColor.hex).toBe('#336688');
    expect(saved.info.axisTextStyles).toMatchObject({
      x: { bold: false, italic: true }, y: { bold: true, italic: true }
    });
    expect(saved.info.titleTextObjects[0]).toMatchObject({ bold: true, italic: true });
    expect(saved.info.seriesStyles.find(style => style.dataSetIndex === 1)).toMatchObject({
      symbolColor: { hex: '#008000' }, symbolBorderColor: { hex: '#ff00ff' }
    });
    if (to === 'box') {
      expect(saved.info.columnPointModes.every(mode => mode.pointsVisible)).toBe(true);
      expect(saved.info.seriesStyles.find(style => style.dataSetIndex === 1)).toMatchObject({
        fillColor: { hex: '#dda900' }, barBoxBorderColor: { hex: '#1d77aa' }
      });
    }
    expect(await saved.zip.file(`data/tables/${table.uid}/data.csv`).async('string')).toBe(original);
  });

  test.each([
    ['individual-baseline', 'strip', 'violin', false],
    ['individual-baseline-violin', 'violin', 'strip', false],
    ['individual-baseline-violin-flipped', 'violin', 'box', true],
    ['individual-baseline-box-flipped', 'box', 'violin', true]
  ])('converts native Column %s to %s with the correct direction profile', async (fixture, from, to, flipped) => {
    const item = await graphStyleFixture(fixture, 'box', from);
    const table = (await readJson(item.zip, `data/sheets/${item.binding.dataSheetId}/sheet.json`)).table;
    const original = await item.zip.file(`data/tables/${table.uid}/data.csv`).async('string');
    const saved = await saveStyleFixture(item, config => { config.graphType = to; });
    const expected = {
      strip: { presentationCode: 2, errorCode: 0, errorDirectionCode: 2 },
      bar: { presentationCode: 5, errorCode: 1, errorDirectionCode: 0 },
      box: { presentationCode: 2, errorCode: 0, errorDirectionCode: flipped ? 2 : 0 },
      violin: { presentationCode: 3, errorCode: 0, errorDirectionCode: flipped ? 2 : 0 }
    }[to];
    expect(saved.info).toMatchObject({ columnGraphType: to, columnFlipAxes: flipped });
    expect(saved.info.seriesPlotModes.every(mode => Object.entries(expected)
      .every(([key, value]) => mode[key] === value))).toBe(true);
    expect(await saved.zip.file(`data/tables/${table.uid}/data.csv`).async('string')).toBe(original);
  });

  test('XY type conversion composes with Box body and summary styling', async () => {
    const item = await graphStyleFixture('xy-individual-values-baseline', 'box', 'strip');
    const saved = await saveStyleFixture(item, config => {
      config.graphType = 'box';
      config.shapeStyles = { 1: { fill: '#ff0000', borderColor: '#00ff00', thickness: graphitixPixels(3) } };
      config.summaryStyles = { 1: { color: '#00ff00', thickness: graphitixPixels(3) } };
    });
    const series = saved.info.seriesStyles.find(value => value.dataSetIndex === 1);
    expect(saved.info.columnGraphType).toBe('box');
    expect(series.fillColor.hex).toBe('#ff0000');
    expect(series.barBoxBorderColor.hex).toBe('#00ff00');
    expect(series.borderThickness.points).toBe(3);
  });

  test('XY type conversion composes with Strip summary styling', async () => {
    const item = await graphStyleFixture('xy-boxplot-baseline', 'box', 'box');
    const saved = await saveStyleFixture(item, config => {
      config.graphType = 'strip';
      config.summaryStyles = { 1: { color: '#ff0000', thickness: graphitixPixels(3) } };
    });
    const series = saved.info.seriesStyles.find(value => value.dataSetIndex === 1);
    expect(saved.info.columnGraphType).toBe('strip');
    expect(series.lineColor.hex).toBe('#ff0000');
    expect(series.plotLineThicknessCode).toBe(11);
  });

  test('Column Box saves mixed and graph-wide individual-point visibility', async () => {
    const item = await graphStyleFixture('individual-baseline-boxplot', 'box', 'box');
    const modes = window.Shared.prismBinary.extractColumnPointModes(
      window.Shared.prismBinary.parseOuter(item.graphBinary)
    );
    item.payload.config.pointMode = 'none';
    item.payload.config.pointStyles = Object.fromEntries(modes.map(mode => [mode.dataSetIndex, {
      visible: mode.pointsVisible
    }]));
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(
      item.payload, item.layout, item.metadata
    );
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);

    const mixed = await saveStyleFixture(item, config => {
      config.pointStyles[1].visible = true;
    });
    expect(mixed.info.columnPointModes.map(mode => mode.pointsVisible)).toEqual([false, true, false]);
    expect(mixed.info.columnPointMode).toBe('overlay');

    const allVisible = await saveStyleFixture(item, config => {
      config.pointMode = 'overlay';
    });
    expect(allVisible.info.columnPointModes.map(mode => mode.pointsVisible)).toEqual([true, true, true]);
    expect(allVisible.info.columnPointMode).toBe('overlay');
    expect(await allVisible.zip.file(`data/tables/${item.binding.tableId}/data.csv`).async('string'))
      .toBe(await item.zip.file(`data/tables/${item.binding.tableId}/data.csv`).async('string'));
  });

  test.each([
    ['xy-individual-values-baseline', 'strip', 'bar'],
    ['xy-individual-values-baseline', 'strip', 'violin'],
    ['xy-individual-values-baseline', 'strip', 'notched']
  ])('blocks unverified Prism %s graph type change %s → %s', async (fixture, from, to) => {
    const item = await graphStyleFixture(fixture, 'box', from);
    const payload = JSON.parse(JSON.stringify(item.payload));
    payload.config.graphType = to;
    const result = await window.Shared.prismWriter.preflight({ sourceBytes: item.source,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(item.source) },
      bindings: [{ tab: { id: 'type-change', title: item.metadata.title, type: 'box',
        payload, layout: item.layout, uiState: null }, binding: item.binding }] });
    expect(result).toMatchObject({ available: false });
    expect(result.changes).toEqual(expect.arrayContaining([expect.objectContaining({
      paths: expect.arrayContaining(['/payload/config/graphType'])
    })]));
    expect(result.candidateBytes).toBeUndefined();
  });

  test.each([
    ['line-graph', 'line', 'seriesStyles', 'markerFill'],
    ['scatter-graph', 'scatter', 'labelStyles', 'fill']
  ])('%s resolves summary block styles through the verified reordered series vector', async (name, component, collection, field) => {
    const item = await graphStyleFixture(name, component);
    const { prismBinary, prismCodec } = window.Shared;
    const original = await prismBinary.inspect(item.graphBinary, bytes => pako.inflate(bytes));
    const path = `/payload/config/${collection}/group:0/${field}`;
    const options = { component, summaryGroupIndices: [1, 0] };
    const baseline = original.seriesStyles.find(style => style.dataSetIndex === 1).symbolColor.hex;
    expect(prismCodec.readGraphStyleBaseline(item.graphBinary, path, options)).toMatchObject({ found: true, value: baseline });
    expect(prismCodec.readGraphStyleBaseline(item.graphBinary, path, { component }).found).toBe(false);
    const changed = prismCodec.patchGraphStyleFields(item.graphBinary, [{ path, baseline, value: '#C00000' }], options).after;
    const after = await prismBinary.inspect(changed, bytes => pako.inflate(bytes));
    expect(after.seriesStyles.find(style => style.dataSetIndex === 1).symbolColor.hex.toLowerCase()).toBe('#c00000');
    expect(after.seriesStyles.find(style => style.dataSetIndex === 0)).toEqual(original.seriesStyles.find(style => style.dataSetIndex === 0));
  });

  test('Line symbol toolbar aliases and fractional transparencies share the native fields', async () => {
    const item = await graphStyleFixture('line-graph', 'line');
    const saved = await saveStyleFixture(item, config => {
      Object.assign(config.seriesStyles[item.labels[1]], {
        markerFill: '#008000', fill: '#008000', markerStroke: '#008000',
        markerAlpha: 0.5, lineAlpha: 0.25
      });
    });
    const style = saved.info.seriesStyles.find(value => value.dataSetIndex === 1);
    expect(style.symbolColor.hex).toBe('#008000');
    expect(style.symbolColor.opacity).toBeCloseTo(0.5, 2);
    expect(style.lineColor.opacity).toBeCloseTo(0.75, 2);
    expect(saved.info.seriesStyles[0].symbolColor.opacity).toBe(1);
  });

  test.each([
    ['line-graph', 'line', 'seriesStyles', 'markerFill'],
    ['scatter-graph', 'scatter', 'labelStyles', 'fill']
  ])('%s writes the edited series by native plot identity', async (name, component, collection, field) => {
    const item = await graphStyleFixture(name, component);
    const { prismBinary, prismCodec, prismDocument } = window.Shared;
    const original = await prismBinary.inspect(item.graphBinary, bytes => pako.inflate(bytes));
    const native = original.seriesStyles.find(style => style.dataSetIndex === 1);
    const key = `plot:${native.plotObjectId}`;
    const sourceId = item.binding.datasetIds[1];
    const record = { plotObjectId: String(native.plotObjectId), sourceId, index: 1 };
    const config = item.payload.config;
    config[collection] = { [key]: config[collection][item.labels[1]] };
    config.prismDatasetPresentation = [record];
    item.binding.savebackProof = await prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
    item.binding.savebackProof.prismGraphBinaryHash = await prismDocument.sha256(item.graphBinary);
    const saved = await saveStyleFixture(item, edited => { edited[collection][key][field] = '#008000'; });
    const colorsByIndex = styles => new Map(styles.map(style => [style.dataSetIndex, style.symbolColor.hex]));
    const expected = colorsByIndex(original.seriesStyles);
    expected.set(1, '#008000');
    expect(colorsByIndex(saved.info.seriesStyles)).toEqual(expected);
    expect(prismCodec.readGraphStyleBaseline(item.graphBinary, `/payload/config/${collection}/${key}/${field}`, {
      component,
      plotOccurrences: [{ ...record, sourceId: 'another-source' }],
      sourceDatasetIds: item.binding.datasetIds,
      seriesIndices: [0, 1]
    }).found).toBe(false);
  });

  test.each([
    ['line-graph','line','seriesStyles','markerFill'],
    ['scatter-graph','scatter','labelStyles','fill']
  ])('%s writes physical group styles through their verified native plot association',async(name,component,collection,field)=>{
    const item=await graphStyleFixture(name,component);
    const {prismBinary,prismCodec,prismDocument}=window.Shared;
    const original=await prismBinary.inspect(item.graphBinary,bytes=>pako.inflate(bytes));
    const graph=await readJson(item.zip,'graphs/'+item.binding.graphId+'/sheet.json');
    const sourceIds=(item.binding.viewDatasetIds?.length?item.binding.viewDatasetIds:item.binding.datasetIds).map(String);
    const graphIds=graph.inputDataSets.map(String);
    const dataSets=await Promise.all(sourceIds.map(id=>readJson(item.zip,'data/sets/'+id+'.json')));
    const plotted=await Promise.all(graphIds.map(id=>readJson(item.zip,'data/sets/'+id+'.json')));
    const stylesByGroup=new Map();
    const nativeIndices=[];
    const records=sourceIds.map((sourceId,index)=>{
      const direct=graphIds.indexOf(sourceId);
      const matches=plotted.map((set,n)=>String(set.title||'').trim()===String(dataSets[index].title||'').trim()?n:-1)
        .filter(n=>n>=0);
      const nativeIndex=direct>=0?direct:matches.length===1?matches[0]:-1;
      const native=original.seriesStyles.find(style=>style.dataSetIndex===nativeIndex);
      expect(native).toBeTruthy();
      nativeIndices.push(nativeIndex);
      stylesByGroup.set(index,item.payload.config[collection][item.labels[index]]);
      return {role:'dataset-series',sourceId,plotObjectId:String(native.plotObjectId),order:index,index};
    });
    const config=item.payload.config;
    config.prismDatasetIds=sourceIds;
    config.prismDatasetPresentation=records;
    config[collection]=Object.fromEntries([...stylesByGroup].map(([index,style])=>['group:'+index,style]));
    item.binding.savebackProof=await prismDocument.createSavebackProof(item.payload,item.layout,item.metadata);
    item.binding.savebackProof.prismGraphBinaryHash=await prismDocument.sha256(item.graphBinary);
    const targetGroup=1,targetRecord=records[targetGroup];
    const styleOptions={sourceFormat:'prism',component,tableFormat:'xy',dataFormat:item.binding.dataFormat,
      sourceDatasetIds:sourceIds,graphDatasetIds:graphIds,seriesIndices:nativeIndices,
      plotOccurrences:records,xyGroupTargets:records.map((record,sourceIndex)=>({groupIndex:sourceIndex,
        sourceIndex,nativeIndex:nativeIndices[sourceIndex],sourceId:sourceIds[sourceIndex],plotObjectId:record.plotObjectId}))};
    const stylePath=`/payload/config/${collection}/group:${targetGroup}/${field}`;
    const nativeBaseline=original.seriesStyles.find(style=>style.dataSetIndex===nativeIndices[targetGroup]).symbolColor.hex;
    expect(prismCodec.readGraphStyleBaseline(item.graphBinary,stylePath,styleOptions))
      .toEqual({found:true,value:nativeBaseline});
    const wrongTarget={...styleOptions,xyGroupTargets:styleOptions.xyGroupTargets.map((target,index)=>
      index===targetGroup?{...target,plotObjectId:'unrelated-plot'}:target)};
    expect(prismCodec.readGraphStyleBaseline(item.graphBinary,stylePath,wrongTarget).found).toBe(false);
    const saved=await saveStyleFixture(item,edited=>{edited[collection]['group:'+targetGroup][field]='#008000';});
    const expected=new Map(original.seriesStyles.map(style=>[style.dataSetIndex,style.symbolColor.hex]));
    const nativeIndex=graphIds.indexOf(String(targetRecord.sourceId))>=0
      ? graphIds.indexOf(String(targetRecord.sourceId))
      : original.seriesStyles.find(style=>String(style.plotObjectId)===targetRecord.plotObjectId).dataSetIndex;
    expected.set(nativeIndex,'#008000');
    expect(new Map(saved.info.seriesStyles.map(style=>[style.dataSetIndex,style.symbolColor.hex]))).toEqual(expected);
  });

  test.each([['line-graph', 'line'], ['scatter-graph', 'scatter']])(
    '%s uses its persisted logarithmic and notation control paths', async (name, component) => {
      const item = await graphStyleFixture(name, component);
      const saved = await saveStyleFixture(item, config => {
        config.logY = true;
        config.axis.notationY = 'scientific';
      });
      expect(saved.info.axisScales.primaryY).toMatchObject({ type: 'log', base: 10 });
      expect(saved.info.axisNumberFormats.primaryY.notation).toBe('scientific');
    }
  );

  test('applies a new logarithmic base independently of edit order', async () => {
    const binary = await readGraphBinary('line-graph.prism');
    const reader = window.Shared.prismBinary;
    const codec = window.Shared.prismCodec;
    const source = reader.extractAxisScales(reader.parseOuter(binary)).primaryY;
    const edits = [
      { path: '/payload/config/logY', baseline: source.type === 'log', value: true },
      { path: '/payload/config/logBaseY', baseline: String(source.base || 10), value: 2 }
    ];
    const forward = codec.patchAxisNumericFields(binary, edits, { component: 'line' }).after;
    const reverse = codec.patchAxisNumericFields(binary, [...edits].reverse(), { component: 'line' }).after;
    expect(reader.extractAxisScales(reader.parseOuter(forward)).primaryY).toMatchObject({ type: 'log', base: 2 });
    expect(reverse).toEqual(forward);
  });

  test('writes native power-of-ten notation on linear XY axes and rejects it on log axes', async () => {
    const zip = await JSZip.loadAsync(fs.readFileSync(path.join(__dirname, '..', 'fixtures',
      'prism-binary', 'v10', 'paired', 'figure-PNAS.prism')));
    const graphId = '65715B38-83A7-480C-9DC1-8AA4DF21E61C';
    const binary = new Uint8Array(await zip.file(`graphs/${graphId}/data.bin`).async('uint8array'));
    const reader = window.Shared.prismBinary;
    const codec = window.Shared.prismCodec;
    const after = codec.patchAxisNumericFields(binary, ['x', 'y'].map(axis => ({
      path: `/payload/config/axis/notation/${axis}`,
      value: 'power10'
    })), { component: 'scatter' }).after;
    expect(reader.extractAxisNumberFormats(reader.parseOuter(after))).toMatchObject({
      x: { notation: 'power10', code: 2 }, primaryY: { notation: 'power10', code: 2 }
    });
    const incompatible = [
      { path: '/payload/config/logX', baseline: false, value: true },
      { path: '/payload/config/axis/notation/x', value: 'power10' }
    ];
    for (const edits of [incompatible, [...incompatible].reverse()]) {
      expect(() => codec.patchAxisNumericFields(binary, edits, { component: 'scatter' }))
        .toThrow('Power-of-ten numbering requires a linear native axis.');
    }
  });

  test('combined title and property edits retain their separate byte coordinates', async () => {
    const item = await graphStyleFixture('individual-baseline-boxplot', 'box');
    const saved = await saveStyleFixture(item, config => {
      config.title = 'Round trip box';
      config.shapeStyles = { 2: { fill: '#008000', borderColor: '#ff0000' } };
    });
    // The compressed-style growth and title shrink cancel: comparing the
    // final length cannot determine whether either stage resized a record.
    expect(saved.binary.length).toBe(item.graphBinary.length);
    expect(saved.info.labels.title).toBe('Round trip box');
    expect(saved.info.seriesStyles[2].fillColor.hex).toBe('#008000');
    expect(saved.info.seriesStyles[2].barBoxBorderColor.hex).toBe('#ff0000');
  });

  test.each([['line-graph', 'line'], ['scatter-graph', 'scatter']])(
    '%s expands global defaults while preserving explicit dataset overrides', async (name, component) => {
      const item = await graphStyleFixture(name, component);
      const collection = component === 'line' ? 'seriesStyles' : 'labelStyles';
      const attribute = component === 'line' ? 'dotSize' : 'size';
      const first = item.labels[0];
      const second = item.labels[1];
      const saved = await saveStyleFixture(item, config => {
        config.dotSize = '7';
        delete config[collection][first][attribute];
        config[collection][second][attribute] = 3;
      });
      expect(saved.info.seriesStyles.find(style => style.dataSetIndex === 0).symbolSize).toBe(7);
      expect(saved.info.seriesStyles.find(style => style.dataSetIndex === 1).symbolSize).toBe(3);
    }
  );

  test.each([['line-graph', 'line'], ['scatter-graph', 'scatter']])(
    '%s resolves global defaults through native plot overrides', async (name, component) => {
      const item = await graphStyleFixture(name, component);
      const { prismBinary, prismDocument } = window.Shared;
      const native = await prismBinary.inspect(item.graphBinary, bytes => pako.inflate(bytes));
      const collection = component === 'line' ? 'seriesStyles' : 'labelStyles';
      const attribute = component === 'line' ? 'dotSize' : 'size';
      const records = item.labels.map((label, index) => ({
        index, sourceId: item.binding.datasetIds[index],
        plotObjectId: String(native.seriesStyles.find(style => style.dataSetIndex === index).plotObjectId)
      }));
      const key = record => 'plot:' + record.plotObjectId;
      const config = item.payload.config;
      config[collection] = Object.fromEntries(records.map((record, index) =>
        [key(record), config[collection][item.labels[index]]]));
      config.prismDatasetPresentation = records;
      item.binding.savebackProof = await prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
      item.binding.savebackProof.prismGraphBinaryHash = await prismDocument.sha256(item.graphBinary);
      const saved = await saveStyleFixture(item, edited => {
        edited.dotSize = '7';
        delete edited[collection][key(records[0])][attribute];
        edited[collection][key(records[1])][attribute] = 3;
      });
      const expected = native.seriesStyles.map(style => [
        style.dataSetIndex, style.dataSetIndex === 0 ? 7 : style.dataSetIndex === 1 ? 3 : style.symbolSize
      ]);
      expect(saved.info.seriesStyles.map(style => [style.dataSetIndex, style.symbolSize])).toEqual(expected);
    }
  );

  test('Survival writes the associated derived series color, opacity and width', async () => {
    const item = await graphStyleFixture('survival-baseline-20261026', 'survival');
    const label = item.labels[1];
    const saved = await saveStyleFixture(item, config => {
      config.labelColors[label] = '#008000';
      config.labelStrokeWidth[label] = graphitixPixels(3);
      config.labelOpacity[label] = 0.5;
    });
    const colors = saved.info.seriesStyles[1];
    expect([colors.lineColor.hex, colors.barBoxBorderColor.hex]).toContain('#008000');
    expect(colors.plotLineThicknessCode).toBe(11);
  });

  test('Pie vertical-slice conversion writes the coupled chart type and top-down order, not a fictional direction field', async () => {
    const item = await graphStyleFixture('pie-chart-import-baseline', 'pie');
    const original = await window.Shared.prismBinary.inspect(item.graphBinary, bytes => pako.inflate(bytes));
    item.payload.config.chartType = original.partsOfWholeGraphType;
    item.payload.config.stackOrder = 'bottom-up';
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(item.payload,item.layout,item.metadata);
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
    const saved = await saveStyleFixture(item, config => Object.assign(config,{chartType:'stacked',stackOrder:'top-down'}));
    expect(saved.info.partsOfWholeGraphType).toBe('stacked');
    expect(saved.info.pieSlices).toEqual(original.pieSlices);
    const target = `graphs/${item.binding.graphId}/data.bin`;
    for (const [name, entry] of Object.entries(item.zip.files)) {
      if (entry.dir || name === target) continue;
      expect(Buffer.compare(await entry.async('nodebuffer'), await saved.zip.file(name).async('nodebuffer'))).toBe(0);
    }
    const payload = JSON.parse(JSON.stringify(item.payload));
    payload.config.chartType = 'stacked';
    const denied = await window.Shared.prismWriter.preflight({sourceBytes:item.source,
      descriptor:{baselineHash:await window.Shared.prismDocument.sha256(item.source)},
      bindings:[{tab:{id:'style-pie',title:item.metadata.title,type:'pie',payload,layout:item.layout,uiState:null},binding:item.binding}]});
    expect(denied.available).toBe(false);
    expect(denied.changes.some(change=>/top-to-bottom stacking/.test(change.guidance))).toBe(true);
    const converted={...item,source:saved.result.candidateBytes,graphBinary:saved.binary,zip:saved.zip,
      payload:{...item.payload,config:{...item.payload.config,chartType:'stacked',stackOrder:'top-down'}}};
    converted.binding={...item.binding,savebackProof:await window.Shared.prismDocument.createSavebackProof(converted.payload,item.layout,item.metadata)};
    converted.binding.savebackProof.prismGraphBinaryHash=await window.Shared.prismDocument.sha256(saved.binary);
    const reversed=await saveStyleFixture(converted,config=>Object.assign(config,{chartType:'pie',stackOrder:'bottom-up'}));
    expect(reversed.info.partsOfWholeGraphType).toBe('pie');
    const invalid=JSON.parse(JSON.stringify(converted.payload));invalid.config.stackOrder='bottom-up';
    const rejected=await window.Shared.prismWriter.preflight({sourceBytes:converted.source,
      descriptor:{baselineHash:await window.Shared.prismDocument.sha256(converted.source)},
      bindings:[{tab:{id:'style-pie',title:item.metadata.title,type:'pie',payload:invalid,layout:item.layout,uiState:null},binding:converted.binding}]});
    expect(rejected.available).toBe(false);
    expect(rejected.changes.some(change=>/top-to-bottom stacking/.test(change.guidance))).toBe(true);
  });

  test('Pie writes only the selected slice and its independent outer perimeter', async () => {
    const item = await graphStyleFixture('pie-chart-import-baseline', 'pie');
    const saved = await saveStyleFixture(item, config => {
      config.colors.B = '#ff0000'; config.outerBorderColor = '#0000ff';
      config.outerBorderWidth = graphitixPixels(6); config.outerBorderEnabled = true;
    });
    expect(saved.info.pieSlices[1].fillColor.hex).toBe('#ff0000');
    expect(saved.info.pieBorder.outer).toMatchObject({ enabled: true, color: { hex: '#0000ff' }, thickness: { points: 6 } });
    expect(saved.info.pieSlices[0].fillColor.hex).toBe(item.payload.config.colors.A);
    const outer = window.Shared.prismBinary.parseOuter(saved.binary);
    const record = outer.records.find(record => record.type === 0x80D6);
    expect(new DataView(saved.binary.buffer, saved.binary.byteOffset).getFloat32(record.start + 592, true)).toBe(42);
  });

  test('Pie slice-divider edits block native save without modifying the independent perimeter', async () => {
    const item = await graphStyleFixture('pie-chart-import-baseline', 'pie');
    const original = await window.Shared.prismBinary.inspect(item.graphBinary, bytes => pako.inflate(bytes));
    item.payload.config.borderColor = '#ffffff';
    item.payload.config.borderWidth = 0;
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
    const perimeter = { outerBorderColor: '#0000ff', outerBorderWidth: graphitixPixels(6), outerBorderEnabled: true };
    const sourceHash = await window.Shared.prismDocument.sha256(item.source);
    for (const edit of [{ borderColor: '#00aa55' }, { borderWidth: graphitixPixels(2.5) },
      { ...perimeter, borderColor: '#00aa55', borderWidth: graphitixPixels(2.5) }]) {
      const payload = JSON.parse(JSON.stringify(item.payload));
      Object.assign(payload.config, edit);
      const result = await window.Shared.prismWriter.preflight({ sourceBytes: item.source,
        descriptor: { baselineHash: sourceHash },
        bindings: [{ tab: { id: 'style-pie', title: item.metadata.title, type: 'pie',
          payload, layout: item.layout, uiState: null }, binding: item.binding }] });
      expect(result.available).toBe(false);
      expect(result.candidateBytes).toBeUndefined();
      expect(result.changes.some(change => /Prism Pie baseline is unavailable/.test(change.guidance))).toBe(true);
    }
    const saved = await saveStyleFixture(item, config => Object.assign(config, perimeter));
    expect(saved.info.pieBorder.inner).toEqual(original.pieBorder.inner);
    expect(saved.info.pieBorder.outer).toMatchObject({
      enabled: true, color: { hex: '#0000ff' }, thickness: { points: 6, automatic: false }
    });
  });

  test('Pie title text enables its own visibility without changing the perimeter flags', async () => {
    const item = await graphStyleFixture('pie-chart-import-baseline', 'pie');
    const saved = await saveStyleFixture(item, config => { config.title = 'Visible pie title'; });
    const flags = binary => {
      const record = window.Shared.prismBinary.parseOuter(binary).records.find(record => record.type === 0x80D6);
      return new DataView(binary.buffer, binary.byteOffset).getUint32(record.start + 16, true);
    };
    expect(flags(saved.binary)).toBe(flags(item.graphBinary) | 4);
    expect(saved.info.pieBorder.outer.enabled).toBe(item.payload.config.outerBorderEnabled);
  });

  test.each(['donut', 'stacked'])('writes Pie graph type as %s', async type => {
    const item = await graphStyleFixture('pie-chart-import-baseline', 'pie');
    item.payload.config.chartType = 'pie';
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
    const saved = await saveStyleFixture(item, config => {
      config.chartType = type;
      if (type === 'stacked') config.stackOrder = 'top-down';
    });
    expect(saved.info.partsOfWholeGraphType).toBe(type);
  });

  test('writes the Pie perimeter through its dedicated native controls', async () => {
    const item = await graphStyleFixture('pie-chart-import-baseline', 'pie');
    const original = await window.Shared.prismBinary.inspect(item.graphBinary, bytes => pako.inflate(bytes));
    item.payload.config.outerBorderEnabled = original.pieBorder.outer.enabled;
    item.payload.config.outerBorderColor = original.pieBorder.outer.color.hex;
    item.payload.config.outerBorderWidth = graphitixPixels(original.pieBorder.outer.thickness.points);
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
    const saved = await saveStyleFixture(item, config => {
      config.outerBorderEnabled = true;
      config.outerBorderColor = '#ff0000';
      config.outerBorderWidth = graphitixPixels(3);
    });
    expect(saved.info.pieBorder.outer).toMatchObject({ enabled: true, color: { hex: '#ff0000' }, thickness: { points: 3 } });
    const disabled = await saveStyleFixture(item, config => { config.outerBorderEnabled = false; });
    expect(disabled.info.pieBorder.outer.enabled).toBe(false);
  });

  test('Bar error bars stay independent from the bar border', async () => {
    const item = await graphStyleFixture('individual-baseline-bar', 'box', 'bar');
    item.payload.config.summaryStyles = { 2: { color: '#000000', thickness: graphitixPixels(0.5) } };
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
    const saved = await saveStyleFixture(item, config => { config.summaryStyles[2] = { color: '#ff0000', thickness: graphitixPixels(5) }; });
    expect(saved.info.seriesStyles[2]).toMatchObject({ errorColor: { hex: '#ff0000' }, barBoxBorderColor: { hex: '#000000' }, errorBarThicknessCode: 13 });
    const target = window.Shared.prismBinary.locateSeriesStyleFields(window.Shared.prismBinary.parseOuter(saved.binary))[2];
    expect(saved.binary[target.styleRecordStart + 153]).toBe(13);
    expect(new DataView(saved.binary.buffer, saved.binary.byteOffset).getFloat32(target.styleRecordStart + 269, true)).toBe(36);
  });

  test('Line widths use the exact native float instead of rounding to an integer preset', async () => {
    const item = await graphStyleFixture('line-graph', 'line');
    const saved = await saveStyleFixture(item, config => {
      config.seriesStyles[item.labels[0]].lineStrokeWidth = graphitixPixels(2.5);
    });
    const nativeIndex = item.binding.graphDatasetIds.indexOf(item.binding.datasetIds[0]);
    expect(saved.info.seriesStyles.find(style => style.dataSetIndex === nativeIndex).plotLineThickness.points)
      .toBeCloseTo(2.5, 6);
  });

  test.each([['line-graph', 'line'], ['scatter-graph', 'scatter']])(
    '%s writes an independent marker outline without changing its fill', async (name, component) => {
      const item = await graphStyleFixture(name, component);
      const saved = await saveStyleFixture(item, config => {
        const styles = component === 'line' ? config.seriesStyles : config.labelStyles;
        styles[item.labels[0]][component === 'line' ? 'markerStroke' : 'borderColor'] = '#0000ff';
      });
      const nativeIndex = item.binding.graphDatasetIds.indexOf(item.binding.datasetIds[0]);
      const style = saved.info.seriesStyles.find(style => style.dataSetIndex === nativeIndex);
      expect(style.symbolColor.hex).toBe('#000000');
      expect(style.symbolBorderColor.hex).toBe('#0000ff');
    }
  );

  test('Scatter writes the decoded native star marker with its independent fill and size', async () => {
    const item = await graphStyleFixture('scatter-graph', 'scatter');
    const label = item.labels[0];
    const saved = await saveStyleFixture(item, config => {
      config.labelStyles[label].shape = 'star';
      config.labelStyles[label].fill = '#ff0000';
      config.labelStyles[label].size = 9;
    });
    const nativeIndex = item.binding.graphDatasetIds.indexOf(item.binding.datasetIds[0]);
    const style = saved.info.seriesStyles.find(entry => entry.dataSetIndex === nativeIndex);
    expect(style).toMatchObject({ shape: 'star', shapeCode: 22, symbolSize: 9,
      symbolColor: { hex: '#ff0000' }, symbolOutlined: false });
  });

  test.each([[0, false], [graphitixPixels(1), true]])('Scatter writes native diamond markers (outline=%s)', async (borderWidth, outlined) => {
    const item = await graphStyleFixture('scatter-graph', 'scatter');
    const label = item.labels[0];
    const saved = await saveStyleFixture(item, config => {
      Object.assign(config.labelStyles[label], { shape: 'diamond', borderWidth });
    });
    const nativeIndex = item.binding.graphDatasetIds.indexOf(item.binding.datasetIds[0]);
    const style = saved.info.seriesStyles.find(entry => entry.dataSetIndex === nativeIndex);
    expect(style).toMatchObject({ shape: 'diamond', shapeCode: outlined ? 9 : 4, symbolOutlined: outlined });
  });

  test('Scatter rejects an unverified outline for native star markers', async () => {
    const item = await graphStyleFixture('scatter-graph', 'scatter');
    const label = item.labels[0];
    await expect(saveStyleFixture(item, config => {
      config.labelStyles[label].shape = 'star';
      config.labelStyles[label].borderWidth = graphitixPixels(1);
    })).rejects.toThrow(/star markers do not have a verified outline variant/);
  });

  test.each([
    ['bar', 'individual-baseline-bar-plus-individual-value-overlay'],
    ['box', 'individual-baseline-boxplot'],
    ['strip', 'individual-baseline'],
    ['violin', 'individual-baseline-violin']
  ])('Box writes an unoutlined star marker on a native Column %s graph', async (graphType, fixture) => {
    const item = await graphStyleFixture(fixture, 'box', graphType);
    const saved = await saveStyleFixture(item, config => {
      if (graphType === 'box') config.pointMode = 'overlay';
      config.pointStyles = { 1: { shape: 'star', fill: '#b00020', size: 10 } };
    });
    const nativeIndex = item.binding.graphDatasetIds.indexOf(item.binding.datasetIds[1]);
    const style = saved.info.seriesStyles.find(entry => entry.dataSetIndex === nativeIndex);
    expect(style).toMatchObject({ shape: 'star', shapeCode: 22 });
    expect(style.symbolColor.hex).toBe('#b00020');
    expect(style.symbolSize).toBe(10);
  });

  test('Survival Y limits and ticks convert probabilities back to native percentages', async () => {
    const item = await graphStyleFixture('survival-baseline-20261026', 'survival');
    item.payload.config.axis.yMax = 1.1;
    item.payload.config.axis.tickIntervalY = 0.5;
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
    const saved = await saveStyleFixture(item, config => { config.axis.yMax = 0.9; config.axis.tickIntervalY = 0.1; });
    const ranges = window.Shared.prismBinary.extractAxisRanges(window.Shared.prismBinary.parseOuter(saved.binary));
    expect(ranges.primaryY.max).toBe(90);
    expect(ranges.primaryY.majorTickInterval).toBe(10);
    const settings = window.Shared.prismBinary.parseOuter(saved.binary).records.filter(record => record.type === 0x00A5 && record.size === 68)[1];
    const view = new DataView(saved.binary.buffer, saved.binary.byteOffset, saved.binary.byteLength);
    expect(view.getUint16(settings.start + 4, true)).toBe(12);
    expect(view.getUint16(settings.start + 6, true) & 9).toBe(9);
  });

  test.each([['line-graph', 'line', 1], ['scatter-graph', 'scatter', 2]])(
    'writes %s observations and dataset titles through its XY table adapter', async (name, component, firstY) => {
      const item = await graphStyleFixture(name, component);
      const saved = await saveStyleFixture(item, (_config, payload) => {
        payload.data[1][firstY] = '999.75';
        payload.data[0][firstY] = 'Renamed condition';
      });
      const csv = await saved.zip.file(`data/tables/${item.binding.tableId}/data.csv`).async('string');
      expect(csv.split(/\r?\n/)[0].split(',')[1]).toBe('999.75');
      expect((await readJson(saved.zip, `data/sets/${item.binding.datasetIds[0]}.json`)).title).toBe('Renamed condition');
      expect(saved.info.labels.title).toBe(item.payload.config.title);
    }
  );

  test('a single-replicate Scatter observation edit preserves native dataset titles', async () => {
    const item = await graphStyleFixture('scatter-graph', 'scatter');
    const saved = await saveStyleFixture(item, (_config, payload) => { payload.data[1][1] = '0.125'; });
    for (const id of item.binding.datasetIds) {
      expect((await readJson(saved.zip, `data/sets/${id}.json`)).title)
        .toBe((await readJson(item.zip, `data/sets/${id}.json`)).title);
    }
  });

  test('Pie category text and observations write to their original source columns', async () => {
    const item = await graphStyleFixture('pie-chart-import-baseline', 'pie');
    const saved = await saveStyleFixture(item, (_config, payload) => {
      payload.data[2][0] = 'B, revised'; payload.data[2][1] = '42.5';
    });
    const csv = await saved.zip.file(`data/tables/${item.binding.tableId}/data.csv`).async('string');
    expect(csv.split(/\r?\n/)[1]).toBe('"B, revised",42.5');
    expect(saved.info.pieSlices).toEqual((await window.Shared.prismBinary.inspect(item.graphBinary, bytes => pako.inflate(bytes))).pieSlices);
  });

  test('adding a Pie category cannot silently leave the native slice structure incomplete', async () => {
    const item = await graphStyleFixture('pie-chart-import-baseline', 'pie');
    await expect(saveStyleFixture(item, (_config, payload) => { payload.data.push(['New category', '3', '']); }))
      .rejects.toThrow(/slice structure/);
  });

  async function groupedTableFixture() {
    const source = new Uint8Array(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'matched-pzfx', 'testnew.prism')));
    const zip = await JSZip.loadAsync(source);
    const document = await readJson(zip, 'document.json');
    const item = await makeBinding(source, { graphId: document.sheets.graphs[1], dataSheetId: document.sheets.data[1] });
    const records = (await zip.file(`data/tables/${item.binding.tableId}/data.csv`).async('string')).trimEnd().split(/\r?\n/).map(row => row.split(','));
    const labels = await Promise.all(item.binding.datasetIds.map(async id => (await readJson(zip, `data/sets/${id}.json`)).title));
    item.payload.data = [labels.flatMap(label => records.map(() => label)), labels.flatMap(() => records.map(row => row[0])),
      ...Array.from({ length: 3 }, (_, rep) => labels.flatMap((_, group) => records.map(row => row[1 + group * 3 + rep])))];
    item.metadata.title = 'Grouped: Entering replicate data';
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
    return { ...item, source, records };
  }

  test('grouped observations and condition names map back to their source replicate and row', async () => {
    const item = await groupedTableFixture();
    const saved = await saveStyleFixture(item, (_config, payload) => {
      payload.data[3][7] = '9.75';
      payload.data[1][2] = payload.data[1][7] = 'Renamed compound';
      payload.data[0][5] = 'Renamed treatment';
    });
    const rows = (await saved.zip.file(`data/tables/${item.binding.tableId}/data.csv`).async('string')).trimEnd().split(/\r?\n/).map(row => row.split(','));
    const expected = item.records.map(row => row.slice());
    expected[2][0] = 'Renamed compound'; expected[2][5] = '9.75';
    expect(rows).toEqual(expected);
    expect((await readJson(saved.zip, `data/sets/${item.binding.datasetIds[1]}.json`)).title).toBe('Renamed treatment');
  });

  test('conflicting grouped condition labels cannot overwrite the same native row title', async () => {
    const item = await groupedTableFixture();
    await expect(saveStyleFixture(item, (_config, payload) => { payload.data[1][2] = 'Different label in only one group'; }))
      .rejects.toThrow(/Conflicting table cells/);
  });

  test.each([['line-graph', 'line', 1], ['scatter-graph', 'scatter', 2]])(
    'dataset rename and recolor share source identity in %s', async (name, component, firstY) => {
      const item = await graphStyleFixture(name, component);
      const previous = item.labels[0];
      const label = 'Renamed / condition ~ 1';
      const saved = await saveStyleFixture(item, (config, payload) => {
        payload.data[0][firstY] = label;
        delete config.labelColors[previous];
        config.labelColors[label] = '#008000';
        const collection = component === 'line' ? config.seriesStyles : config.labelStyles;
        const style = collection[previous];
        delete collection[previous];
        collection[label] = { ...style, ...(component === 'line' ? { lineStroke: '#008000' } : { fill: '#008000', borderColor: '#008000' }) };
      });
      const style = saved.info.seriesStyles.find(item => item.dataSetIndex === 0);
      expect((component === 'line' ? style.lineColor : style.symbolColor).hex).toBe('#008000');
      expect((await readJson(saved.zip, `data/sets/${item.binding.datasetIds[0]}.json`)).title).toBe(label);
    }
  );

  test('rejects unrelated title changes even when a table value is also edited', async () => {
    const item = await makeBinding(sourceBytes);
    const payload = JSON.parse(JSON.stringify(item.payload));
    payload.data[6][2] = '1';
    const result = await window.Shared.prismWriter.preflight({
      sourceBytes,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(sourceBytes) },
      bindings: [{ tab: { id: 'box-a', title: 'Renamed graph', type: 'box', payload,
        layout: item.layout, uiState: null }, binding: item.binding }]
    });
    expect(result.available).toBe(false);
    expect(result.changes).toEqual(expect.arrayContaining([
      expect.objectContaining({ reason: 'unsupported-source-state-changed' })
    ]));
    expect(result.candidateBytes).toBeUndefined();
  });

  test('Box plot-owned fill preset and ink edits stay source-bound through solid-to-pattern transition', async () => {
    const item = await graphStyleFixture('individual-baseline-bar', 'box', 'bar');
    const reader = window.Shared.prismBinary;
    const codec = window.Shared.prismCodec;
    const locators = reader.locateSeriesFillPatternFields(reader.parseOuter(item.graphBinary));
    const occurrence = locators[0];
    const sourceId = item.binding.graphDatasetIds[occurrence.dataSetIndex];
    const plotStyles = {
      [`plot:${occurrence.plotObjectId}`]: {
        plotObjectId: occurrence.plotObjectId, dataSetIndex: occurrence.dataSetIndex,
        sourceId, dataSetId: sourceId,
        traceShapeStyle: {}, pointStyle: {}, summaryStyle: {}
      }
    };
    const plotOccurrences = [{
      plotObjectId: occurrence.plotObjectId, index: occurrence.dataSetIndex,
      sourceId, dataSetId: sourceId
    }];
    const options = {
      component: 'box', graphType: 'bar', tableFormat: 'column',
      graphDatasetIds: item.binding.graphDatasetIds,
      sourceDatasetIds: item.binding.viewDatasetIds || item.binding.datasetIds,
      seriesIndices: (item.binding.viewDatasetIds || item.binding.datasetIds)
        .map(id => item.binding.graphDatasetIds.indexOf(id)),
      plotStyles, plotOccurrences
    };
    const solid = codec.patchSeriesFillPattern(item.graphBinary, occurrence.plotObjectId, 20).after;
    const patternPath = `/payload/config/plotStyles/plot:${occurrence.plotObjectId}/traceShapeStyle/fillPattern`;
    const inkPath = `/payload/config/plotStyles/plot:${occurrence.plotObjectId}/traceShapeStyle/fillPatternColor`;
    const backgroundPath = `/payload/config/plotStyles/plot:${occurrence.plotObjectId}/traceShapeStyle/fill`;
    const patternBaseline = codec.readGraphStyleBaseline(solid, patternPath, options);
    const inkBaseline = codec.readGraphStyleBaseline(solid, inkPath, options);
    const backgroundBaseline = codec.readGraphStyleBaseline(solid, backgroundPath, options);
    expect(patternBaseline).toEqual({ found: true, value: 'solid' });
    expect(inkBaseline.found).toBe(true);
    expect(backgroundBaseline.found).toBe(true);
    const edits = [
      { path: patternPath, baseline: 'solid', value: 'prism-06' },
      { path: inkPath, baseline: inkBaseline.value, value: 'rgba(18, 52, 86, 0.5)' },
      { path: backgroundPath, baseline: backgroundBaseline.value, value: 'rgba(230, 30, 60, 0.5)' }
    ];
    const patched = codec.patchGraphStyleFields(solid, edits, options).after;
    const style = reader.extractSeriesStyles(reader.parseOuter(patched)).find(item => item.plotObjectId === occurrence.plotObjectId);
    expect(style.fillPattern.nativeCode).toBe(6);
    expect(style.patternColor.hex).toBe('#123456');
    expect(style.patternColor.opacity).toBeCloseTo(0.5, 2);
    expect(style.fillColor.hex).toBe('#e61e3c');
    expect(style.fillColor.opacity).toBeCloseTo(0.5, 2);

    const indexedAlias = `/payload/config/shapeStyles/${occurrence.dataSetIndex}/fillPattern`;
    expect(codec.readGraphStyleBaseline(solid, indexedAlias, options)).toEqual(patternBaseline);
    const reorderedSourceIds = options.graphDatasetIds.slice().reverse();
    const ownerIndex = reorderedSourceIds.indexOf(sourceId);
    const reorderedOptions = {
      ...options,
      sourceDatasetIds: reorderedSourceIds,
      seriesIndices: reorderedSourceIds.map(id => options.graphDatasetIds.indexOf(id)),
      plotOccurrences: [{ plotObjectId: occurrence.plotObjectId, index: ownerIndex, sourceId, dataSetId: sourceId }],
      plotStyles: { [`plot:${occurrence.plotObjectId}`]: {
        ...plotStyles[`plot:${occurrence.plotObjectId}`], dataSetIndex: ownerIndex
      } }
    };
    expect(ownerIndex).not.toBe(occurrence.dataSetIndex);
    expect(codec.readGraphStyleBaseline(solid, patternPath, reorderedOptions)).toEqual(patternBaseline);
    const sourceOnlyOccurrence = locators.find(item => item.dataSetIndex > 0);
    expect(sourceOnlyOccurrence).toBeTruthy();
    const sourceOnlyId = options.graphDatasetIds[sourceOnlyOccurrence.dataSetIndex];
    const sourceOnlyOptions = {
      ...options,
      sourceDatasetIds: [sourceOnlyId],
      seriesIndices: [sourceOnlyOccurrence.dataSetIndex],
      plotOccurrences: [{ plotObjectId: sourceOnlyOccurrence.plotObjectId, index: 0,
        sourceId: sourceOnlyId, dataSetId: sourceOnlyId }],
      plotStyles: { [`plot:${sourceOnlyOccurrence.plotObjectId}`]: {
        plotObjectId: String(sourceOnlyOccurrence.plotObjectId), dataSetIndex: 0,
        sourceId: sourceOnlyId, dataSetId: sourceOnlyId
      } }
    };
    const sourceOnlyPath = `/payload/config/plotStyles/plot:${sourceOnlyOccurrence.plotObjectId}/traceShapeStyle/fillPattern`;
    expect(codec.readGraphStyleBaseline(solid, sourceOnlyPath, sourceOnlyOptions)).toEqual(patternBaseline);
    expect(window.Shared.prismCapabilities.classifySavePath(patternPath).kind).toBe('native-candidate');
    expect(window.Shared.prismCapabilities.classifySavePath(inkPath).kind).toBe('native-candidate');
    expect(() => codec.patchGraphStyleFields(solid, [
      ...edits.slice(0, 1), { path: indexedAlias, baseline: 'solid', value: 'prism-06' }
    ], options)).not.toThrow();
    expect(() => codec.patchGraphStyleFields(solid, [
      ...edits.slice(0, 1),
      { path: indexedAlias, baseline: 'solid', value: 'prism-07' }
    ], options)).toThrow(/Conflicting aliases/);
    expect(codec.readGraphStyleBaseline(solid, patternPath, {
      ...options, plotStyles: { ...plotStyles, [`plot:${occurrence.plotObjectId}`]: {
        ...plotStyles[`plot:${occurrence.plotObjectId}`], sourceId: 'foreign-source'
      } }
    }).found).toBe(false);
  });

  test('grouped plot style identity accepts only the exact legacy expanded condition coordinate', async () => {
    const item = await graphStyleFixture('grouped-bar','box','bar');
    const reader=window.Shared.prismBinary,codec=window.Shared.prismCodec;
    const plot=reader.locateSeriesFillPatternFields(reader.parseOuter(item.graphBinary))[0];
    const ids=item.binding.graphDatasetIds,sourceId=ids[plot.dataSetIndex],index=ids.indexOf(sourceId);
    expect(index).toBeGreaterThanOrEqual(0);
    const key='plot:'+plot.plotObjectId;
    const path='/payload/config/plotStyles/'+key+'/traceShapeStyle/fill';
    const options={component:'box',graphType:'bar',tableFormat:'grouped',groupedConditionCount:4,
      graphDatasetIds:ids,sourceDatasetIds:ids,seriesIndices:ids.map((_,i)=>i),
      plotOccurrences:[{plotObjectId:plot.plotObjectId,index,sourceId}]};
    const read=(dataSetIndex,uid=sourceId)=>codec.readGraphStyleBaseline(item.graphBinary,path,{
      ...options,plotStyles:{[key]:{plotObjectId:String(plot.plotObjectId),sourceId:uid,dataSetIndex}}
    });
    const baseline=read(index);
    expect(baseline.found).toBe(true);
    expect(read((index+1)*4-1)).toEqual(baseline);
    expect(read((index+1)*4)).toEqual({found:false});
    expect(read((index+1)*4-1,'foreign-source').found).toBe(false);
  });

  test('Box occurrence summary styling cannot silently recolor the native distribution body', async () => {
    const item = await graphStyleFixture('individual-baseline-boxplot', 'box', 'box');
    const reader = window.Shared.prismBinary;
    const native = reader.locateSeriesFillPatternFields(reader.parseOuter(item.graphBinary))[0];
    const sourceId = item.binding.graphDatasetIds[native.dataSetIndex];
    const key = `plot:${native.plotObjectId}`;
    const body = reader.extractSeriesStyles(reader.parseOuter(item.graphBinary))
      .find(style => style.plotObjectId === native.plotObjectId).barBoxBorderColor.hex;
    item.payload.config.plotStyles = { [key]: {
      plotObjectId: String(native.plotObjectId), dataSetIndex: native.dataSetIndex, sourceId, dataSetId: sourceId,
      traceShapeStyle: { borderColor: body }, summaryStyle: { color: body }
    } };
    item.payload.config.prismDatasetPresentation = [{ plotObjectId: String(native.plotObjectId),
      index: native.dataSetIndex, sourceId, dataSetId: sourceId }];
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
    const color = body === '#ff00ff' ? '#00ff00' : '#ff00ff';
    await expect(saveStyleFixture(item, config => {
      config.plotStyles[key].summaryStyle.color = color;
    })).rejects.toThrow(/Independent distribution summary styling/);
    const saved = await saveStyleFixture(item, config => {
      config.plotStyles[key].summaryStyle.color = color;
      config.plotStyles[key].traceShapeStyle.borderColor = color;
    });
    expect(saved.info.seriesStyles.find(style => style.plotObjectId === native.plotObjectId).barBoxBorderColor.hex)
      .toBe(color);
  });

  test('Box Column global preset and ink fan out by native occurrence and reconcile per-plot aliases', async () => {
    const item = await graphStyleFixture('individual-baseline-bar', 'box', 'bar');
    const reader = window.Shared.prismBinary;
    const locators = reader.locateSeriesFillPatternFields(reader.parseOuter(item.graphBinary));
    const graphIds = item.binding.graphDatasetIds.map(String);
    const plotStyles = {};
    const plotOccurrences = locators.map(native => {
      const sourceId = graphIds[native.dataSetIndex];
      plotStyles[`plot:${native.plotObjectId}`] = {
        plotObjectId: String(native.plotObjectId), dataSetIndex: native.dataSetIndex,
        sourceId, dataSetId: sourceId, traceShapeStyle: {}, pointStyle: {}, summaryStyle: {}
      };
      return { plotObjectId: String(native.plotObjectId), index: native.dataSetIndex,
        sourceId, dataSetId: sourceId };
    });
    item.payload.config.plotStyles = plotStyles;
    item.payload.config.prismDatasetPresentation = plotOccurrences;
    item.binding.savebackProof = await window.Shared.prismDocument.createSavebackProof(item.payload, item.layout, item.metadata);
    item.binding.savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(item.graphBinary);
    const sourceStyles = reader.extractSeriesStyles(reader.parseOuter(item.graphBinary));
    const first = plotOccurrences[0];
    const saved = await saveStyleFixture(item, config => {
      config.shapeGlobalStyle = { fillPattern: 'prism-06', fillPatternColor: '#123456' };
      // The component's global edit also projects an explicit per-plot alias.
      config.plotStyles[`plot:${first.plotObjectId}`].traceShapeStyle = {
        fillPattern: 'prism-06', fillPatternColor: '#123456'
      };
    });
    for (const occurrence of plotOccurrences) {
      const actual = saved.info.seriesStyles.find(style => String(style.plotObjectId) === String(occurrence.plotObjectId));
      const baseline = sourceStyles.find(style => String(style.plotObjectId) === String(occurrence.plotObjectId));
      expect(actual.fillPattern.nativeCode).toBe(6);
      expect(actual.patternColor.hex).toBe('#123456');
      expect(actual.fillColor.rgba).toEqual(baseline.fillColor.rgba);
    }
    const requested = saved.result.plan.changes.flatMap(change => change.requested || []);
    expect(plotOccurrences.every(occurrence => requested.some(edit => edit.path ===
      `/payload/config/plotStyles/plot:${occurrence.plotObjectId}/traceShapeStyle/fillPattern`))).toBe(true);
    expect(window.Shared.prismCapabilities.classifySavePath('/payload/config/shapeGlobalStyle/fillPatternColor').kind)
      .toBe('native-candidate');

    const conflictingPayload = JSON.parse(JSON.stringify(item.payload));
    conflictingPayload.config.shapeGlobalStyle = { fillPattern: 'prism-06' };
    conflictingPayload.config.plotStyles[`plot:${plotOccurrences[1].plotObjectId}`].traceShapeStyle = {
      fillPattern: 'prism-07'
    };
    const blocked = await window.Shared.prismWriter.preflight({ sourceBytes: item.source,
      descriptor: { baselineHash: await window.Shared.prismDocument.sha256(item.source) },
      bindings: [{ tab: { id: 'global-pattern-conflict', title: item.metadata.title,
        type: 'box', payload: conflictingPayload, layout: item.layout, uiState: null }, binding: item.binding }] });
    expect(blocked.available).toBe(false);
    expect(JSON.stringify(blocked)).toMatch(/different native values/);
  });
});
