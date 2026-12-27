'use strict';

// Dependency-free, genuine-native-fixture tests of saveback ownership and
// independent Pie style semantics. No Prism statistics or native results are
// loaded as Graphitix computation state.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const JSZip = require('../libs/jszip.min.js');
global.JSZip = JSZip;
global.pako = require('../libs/pako.min.js');
global.Shared = {};
for (const name of ['prismBinary', 'prismCapabilities', 'prismDocument', 'prismCodec', 'prismWriter']) {
  require(`../js/shared/${name}.js`);
}
const { prismBinary: binary, prismDocument: document, prismCodec: codec, prismWriter: writer } = global.Shared;

const fixture = name => new Uint8Array(fs.readFileSync(path.join(root, '__tests__', 'fixtures',
  'prism-binary', 'v10', 'matched-pzfx', name)));
const clone = value => structuredClone(value);

async function graphSource(bytes) {
  const zip = await JSZip.loadAsync(bytes);
  const manifest = JSON.parse(await zip.file('document.json').async('string'));
  const graphId = manifest.sheets.graphs[0];
  const dataSheetId = manifest.sheets.data[0];
  const graphBytes = await zip.file(`graphs/${graphId}/data.bin`).async('uint8array');
  const table = JSON.parse(await zip.file(`data/sheets/${dataSheetId}/sheet.json`).async('string'));
  const graphSheet = JSON.parse(await zip.file(`graphs/${graphId}/sheet.json`).async('string'));
  return { zip, graphBytes, graphId, dataSheetId, table, graphSheet };
}

async function boxSaveback() {
  // Synthetic extra physical graph member: deliberately absent from
  // document.sheets.graphs, just as a retained orphan in a native archive.
  const source = await graphSource(fixture('individual-baseline-boxplot.prism'));
  const orphanId = '00000000-0000-4000-8000-000000000027';
  assert.ok(!source.zip.file(`graphs/${orphanId}/data.bin`));
  source.zip.file(`graphs/${orphanId}/sheet.json`, JSON.stringify({ ...source.graphSheet, uid: orphanId }));
  source.zip.file(`graphs/${orphanId}/data.bin`, source.graphBytes);
  const sourceBytes = await source.zip.generateAsync({ type: 'uint8array' });
  const { graphBytes, graphId, dataSheetId, table, graphSheet } = await graphSource(sourceBytes);
  const graph = binary.parseOuter(graphBytes);
  const original = binary.extractAxisThickness(graph);
  const axis = binary.extractAxisGeometry(graph);
  const calibration = codec.capabilities.axisThickness.importCalibration;
  const baseline = {
    type: 'box', data: [[1, 2]], config: {
      axis: {
        strokeWidth: original.points * calibration.slope + calibration.intercept,
        prismAxisTargetPx: { x: axis.x.cssPixelsAt96Dpi, y: axis.y.cssPixelsAt96Dpi }
      },
      summaryGlobalStylesByType: { strip: { color: '#445566' } },
      summaryStylesByType: { strip: { '0': { color: '#112233' } } }
    }
  };
  const layout = {};
  const meta = { title: 'Native owner', type: 'box', uiState: null };
  const proof = await document.createSavebackProof(baseline, layout, meta);
  proof.prismGraphBinaryHash = await document.sha256(graphBytes);
  proof.prismAxisThicknessPoints = original.points;
  const binding = { component: 'box', graphId, dataSheetId, tableId: table.table.uid,
    datasetIds: table.table.dataSets, graphDatasetIds: graphSheet.inputDataSets, savebackProof: proof };
  const makeOptions = payload => ({ sourceBytes,
    descriptor: { baselineHash: null }, bindings: [{ tab: { id: 'owner-A', ...meta, payload, layout }, binding }] });
  const hash = await document.sha256(sourceBytes);
  const local = clone(baseline);
  local.config.summaryGlobalStylesByType.strip.color = '#fedcba';
  local.config.summaryStylesByType.strip['0'].color = '#abcdef';
  const onlyLocal = makeOptions(local);
  onlyLocal.descriptor.baselineHash = hash;
  const comparison = await document.compareSavebackProof(proof, local, layout, meta);
  assert.equal(comparison.valid, true);
  assert.equal(comparison.changedPaths.length, 0);
  assert.deepEqual(comparison.localPaths.sort(), [
    '/payload/config/summaryGlobalStylesByType/strip/color',
    '/payload/config/summaryStylesByType/strip/0/color'
  ]);
  const untouched = await writer.preflight(onlyLocal);
  assert.equal(untouched.available, true, untouched.reason);
  assert.equal(untouched.status, 'no-change');
  assert.deepEqual(untouched.candidateBytes, sourceBytes);

  const combined = clone(local);
  combined.config.axis.strokeWidth += calibration.slope; // one native Prism point
  const mixedOptions = makeOptions(combined);
  mixedOptions.descriptor.baselineHash = hash;
  const mixedPlan = await writer.buildNativeChangePlan({ sourceBytes,
    sourceFormat: 'prism', bindings: mixedOptions.bindings });
  assert.equal(proof.schemaVersion, 7, 'New imports must produce the independent baseline schema');
  assert.equal(mixedPlan.conflicts.length, 0, 'Two-domain proofs may safely plan a mixed native/local save');
  const mixedSave = await writer.preflight(mixedOptions);
  assert.equal(mixedSave.available, true, mixedSave.reason);
  assert.equal(mixedSave.status, 'candidate');
  assert.equal(mixedSave.savePolicy, 'native-save-with-local-differences');
  const promoted = await document.promoteNativeSavebackProof(proof, combined, layout, meta);
  assert.equal(promoted.schemaVersion, 7);
  assert.notEqual(promoted.nativeInvariantHash, proof.nativeInvariantHash);
  assert.equal(promoted.localInvariantHash, proof.localInvariantHash);
  const afterCommit = await document.compareSavebackProof(promoted, combined, layout, meta);
  assert.deepEqual(afterCommit.changedPaths, [], 'The committed native changes must be clean');
  assert.deepEqual(afterCommit.localPaths.sort(), comparison.localPaths.sort(),
    'The unsaved Graphitix-local differences must remain visible after promotion');
  const restored = structuredClone(JSON.parse(JSON.stringify(promoted)));
  const afterReopen = await document.compareSavebackProof(restored, combined, layout, meta);
  assert.deepEqual(afterReopen.localPaths.sort(), comparison.localPaths.sort(),
    'The local dirty state must survive fresh-document JSON recovery');
  const nextNative = clone(combined);
  nextNative.config.axis.strokeWidth += calibration.slope;
  const nextEdit = await document.compareSavebackProof(restored, nextNative, layout, meta);
  assert.deepEqual(nextEdit.localPaths.sort(), comparison.localPaths.sort());
  assert.deepEqual(nextEdit.numericPaths, ['/payload/config/axis/strokeWidth']);
  const secondPromotion = await document.promoteNativeSavebackProof(restored, nextNative, layout, meta);
  assert.deepEqual((await document.compareSavebackProof(secondPromotion, nextNative, layout, meta)).localPaths.sort(),
    comparison.localPaths.sort(), 'Repeated native save must not absorb prior local edits');

  const removedLocal = clone(combined);
  delete removedLocal.config.summaryStylesByType;
  const removal = await document.compareSavebackProof(proof, removedLocal, layout, meta);
  assert.ok(removal.localPaths.some(path => path.startsWith('/payload/config/summaryStylesByType')),
    'Local style deletion must be detected');
  const promotedRemoval = await document.promoteNativeSavebackProof(proof, removedLocal, layout, meta);
  assert.ok((await document.compareSavebackProof(promotedRemoval, removedLocal, layout, meta)).localPaths.length,
    'Native promotion must not erase a deleted local style');

  // A legacy .graph proof has no independent local authority. Such projects
  // remain fail-closed on mixed edits until reimport; native-only still works.
  const stable = value => Array.isArray(value) ? value.map(stable)
    : value && typeof value === 'object'
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])])) : value;
  const legacyProof = { ...proof, schemaVersion: 6,
    invariantHash: await document.sha256(new TextEncoder().encode(JSON.stringify(stable({ payload: baseline,
      layout, metadata: meta })))) };
  delete legacyProof.nativeInvariantHash;
  delete legacyProof.localInvariantHash;
  const legacyOptions = makeOptions(combined);
  legacyOptions.bindings[0].binding = { ...binding, savebackProof: legacyProof };
  legacyOptions.descriptor.baselineHash = hash;
  const legacyPlan = await writer.buildNativeChangePlan({ sourceBytes,
    sourceFormat: 'prism', bindings: legacyOptions.bindings });
  assert.ok(legacyPlan.conflicts.some(conflict => conflict.type === 'native-and-local-differences'));
  const legacySave = await writer.preflight(legacyOptions);
  assert.equal(legacySave.available, false);
  assert.equal(legacySave.candidateBytes, undefined);

  const nativeEdit = clone(baseline);
  nativeEdit.config.axis.strokeWidth += calibration.slope;
  const nativeOptions = makeOptions(nativeEdit);
  nativeOptions.descriptor.baselineHash = hash;
  const nativePlan = await writer.buildNativeChangePlan({ sourceBytes,
    sourceFormat: 'prism', bindings: nativeOptions.bindings });
  assert.equal(nativePlan.conflicts.length, 0);
  assert.equal(nativePlan.patchOperations.length, 1);
  const saved = await writer.preflight(nativeOptions);
  assert.equal(saved.available, true, saved.reason);
  assert.equal(saved.status, 'candidate');
  assert.equal(saved.savePolicy, 'exact-native-save');
  const candidate = await JSZip.loadAsync(saved.candidateBytes, { checkCRC32: true });
  const pristine = await JSZip.loadAsync(sourceBytes);
  for (const [name, member] of Object.entries(pristine.files)) {
    if (member.dir || name === `graphs/${graphId}/data.bin`) continue;
    assert.ok(candidate.file(name), `Native ZIP member ${name} was lost`);
    assert.deepEqual(await candidate.file(name).async('uint8array'),
      await member.async('uint8array'), `${name} was modified by a graph-only edit`);
  }
  const editedGraph = await candidate.file(`graphs/${graphId}/data.bin`).async('uint8array');
  assert.ok(Math.abs(binary.extractAxisThickness(binary.parseOuter(editedGraph)).points
    - (original.points + 1)) < 0.001);

  // The byte-preservation loop above includes both undeclared graph
  // members. Their presence does not authorize an editable native binding.
  const orphanOptions = makeOptions(nativeEdit);
  orphanOptions.descriptor.baselineHash = hash;
  orphanOptions.bindings[0].binding = { ...binding, graphId: orphanId };
  for (const payload of [baseline, nativeEdit]) {
    orphanOptions.bindings[0].tab.payload = payload;
    const orphanSave = await writer.preflight(orphanOptions);
    assert.equal(orphanSave.available, false, 'An undeclared graph must not be a valid save owner');
    assert.equal(orphanSave.candidateBytes, undefined);
  }

  const missingTableOptions = makeOptions(baseline);
  missingTableOptions.descriptor.baselineHash = hash;
  missingTableOptions.bindings[0].binding = { ...binding, dataSheetId: 'missing-source-sheet' };
  const missingTableSave = await writer.preflight(missingTableOptions);
  assert.equal(missingTableSave.available, false);
  assert.equal(missingTableSave.candidateBytes, undefined);

  const duplicateZip = await JSZip.loadAsync(sourceBytes);
  const duplicateManifest = JSON.parse(await duplicateZip.file('document.json').async('string'));
  duplicateManifest.sheets.graphs.push(graphId);
  duplicateZip.file('document.json', JSON.stringify(duplicateManifest));
  const duplicateBytes = await duplicateZip.generateAsync({type:'uint8array'});
  const duplicateOptions = makeOptions(baseline);
  duplicateOptions.sourceBytes = duplicateBytes;
  duplicateOptions.descriptor.baselineHash = await document.sha256(duplicateBytes);
  const duplicateSave = await writer.preflight(duplicateOptions);
  assert.equal(duplicateSave.available, false);
  assert.equal(duplicateSave.candidateBytes, undefined);

  // The new ordinary selector must not silently grant an uncertified native
  // quartile inverse. Both the explicit type 7 and its omitted default are
  // meaningful changes from the imported type 6.
  const quartileBaseline = clone(baseline);
  quartileBaseline.config.quartileMethod = 'prism';
  const quartileProof = await document.createSavebackProof(quartileBaseline, layout, meta);
  quartileProof.prismGraphBinaryHash = proof.prismGraphBinaryHash;
  quartileProof.prismAxisThicknessPoints = proof.prismAxisThicknessPoints;
  const quartileOptions = payload => {
    const options = makeOptions(payload);
    options.descriptor.baselineHash = hash;
    options.bindings[0].binding = {...binding, savebackProof:quartileProof};
    return options;
  };
  const quartileUnchanged = await writer.preflight(quartileOptions(quartileBaseline));
  assert.equal(quartileUnchanged.available, true, quartileUnchanged.reason);
  assert.equal(quartileUnchanged.status, 'no-change');
  assert.deepEqual(quartileUnchanged.candidateBytes, sourceBytes);
  for(const explicit of [true,false]){
    const edited = clone(quartileBaseline);
    if(explicit) edited.config.quartileMethod = 'linear';
    else delete edited.config.quartileMethod;
    const rejected = await writer.preflight(quartileOptions(edited));
    assert.equal(rejected.available, false, 'No native inverse is certified for type 7');
    assert.equal(rejected.candidateBytes, undefined);
    assert.ok(rejected.changes.some(change => change.paths?.includes('/payload/config/quartileMethod')),
      JSON.stringify(rejected.changes));
  }
  console.log('PASS unchanged native type 6 and both type 7 writer refusals');

  const unsupported = clone(nativeEdit);
  unsupported.config.unmappedPrismSetting = 'not a native field';
  const blocked = makeOptions(unsupported);
  blocked.descriptor.baselineHash = hash;
  const rejection = await writer.preflight(blocked);
  assert.equal(rejection.available, false, 'Unmapped native-meaningful edits must still block');
  console.log('PASS Box: independent native/local proofs, mixed-save candidate, promotion/reopen, legacy rejection, strict native checks');
}

async function pieSaveback() {
  const sourceBytes = fixture('pie-chart-import-outer-border-off-20261026.prism');
  const { graphBytes } = await graphSource(sourceBytes);
  const options = { component: 'pie' };
  await binary.inspect(graphBytes, bytes => pako.inflate(bytes));
  // Independently authored 1-point automatic perimeter, and the same
  // native radial record used by a Donut. Native Prism confirms the manual
  // mode is essential; changing the preset/mirror alone has no effect.
  for (const name of ['controlled/pie-outer-border-1pt.prism', 'parts-of-whole/donut.prism']) {
    const bytes = new Uint8Array(fs.readFileSync(path.join(root, '__tests__', 'fixtures', 'prism-binary', 'v10', name)));
    const { graphBytes: original } = await graphSource(bytes);
    const before = binary.locatePieBorderFields(binary.parseOuter(original));
    assert.equal(before.outer.automatic, true);
    assert.equal(before.inner.automatic, true);
    assert.equal(before.inner.enabled, false);
    const widthPath = '/payload/config/outerBorderWidth';
    const pixels = points => 0.9576 * points + 0.9592;
    const baseline = codec.readGraphStyleBaseline(original, widthPath, options).value;
    for (const points of [0.5, 3, 6]) {
      const result = codec.patchGraphStyleFields(original, [{ path: widthPath, value: pixels(points), baseline }], options);
      const fields = binary.locatePieBorderFields(binary.parseOuter(result.after));
      assert.equal(fields.outer.points, points);
      assert.equal(fields.outer.automatic, false);
      assert.equal(fields.flags, before.flags);
      assert.deepEqual(fields.inner, before.inner);
      assert.equal(fields.mode, before.mode & ~1);
      const readback = codec.readGraphStyleBaseline(result.after, widthPath, options);
      assert.equal(readback.found, true);
      assert.ok(Math.abs(readback.value - pixels(points)) < 0.001);
    }
    assert.throws(() => codec.patchGraphStyleFields(original, [{ path: widthPath, value: 0, baseline }], options), /presets/);
    const invalid = Uint8Array.from(original);
    new DataView(invalid.buffer).setUint32(before.modeOffset, 4, true);
    assert.equal(binary.locatePieBorderFields(binary.parseOuter(invalid)), null);
    assert.equal(codec.readGraphStyleBaseline(invalid, widthPath, options).found, false);
  }
  for (const property of ['borderColor', 'borderWidth']) {
    const path = `/payload/config/${property}`;
    assert.deepEqual(codec.readGraphStyleBaseline(graphBytes, path, options), { found: false },
      `Pie slice-divider ${property} has no verified active Prism field`);
    assert.throws(() => codec.patchGraphStyleFields(graphBytes, [{ path, value: property === 'borderColor' ? '#123456' : 2 }], options),
      /no verified native field/);
  }
  assert.equal(codec.readGraphStyleBaseline(graphBytes,
    '/payload/config/outerBorderEnabled', options).found, true,
  'Independent perimeter controls retain their native read mapping');
  assert.equal(codec.readGraphStyleBaseline(graphBytes,
    '/payload/config/outerBorderColor', options).found, true);
  assert.equal(codec.readGraphStyleBaseline(graphBytes,
    '/payload/config/outerBorderWidth', options).found, true);
  const archive = await graphSource(sourceBytes);
  const baseline = { type: 'pie', data: [['one', 3]],
    config: { borderColor: '#ffffff', borderWidth: 1 } };
  const proofMeta = { type: 'pie', title: 'Native Pie', uiState: null };
  const proof = await document.createSavebackProof(baseline, {}, proofMeta);
  proof.prismGraphBinaryHash = await document.sha256(graphBytes);
  const optionsFor = async payload => ({
    sourceBytes, descriptor: { baselineHash: await document.sha256(sourceBytes) },
    bindings: [{
      tab: { id: 'pie-owner', ...proofMeta, payload, layout: {} },
      binding: {
        component: 'pie', graphId: archive.graphId, dataSheetId: archive.dataSheetId,
        tableId: archive.table.table.uid, datasetIds: archive.table.table.dataSets,
        graphDatasetIds: archive.graphSheet.inputDataSets, savebackProof: proof
      }
    }]
  });
  for (const [property, value] of [['borderColor', '#ff0000'], ['borderWidth', 3]]) {
    const modified = clone(baseline);
    modified.config[property] = value;
    const blocked = await writer.preflight(await optionsFor(modified));
    assert.equal(blocked.available, false, `Pie divider ${property} must fail writer preflight`);
    assert.ok(blocked.changes.some(conflict => conflict.paths?.includes(`/payload/config/${property}`)
      && /Prism Pie baseline is unavailable/.test(conflict.guidance || '')));
    assert.equal(blocked.candidateBytes, undefined, 'No ZIP may be produced for unsupported native edits');
  }
  console.log('PASS Pie/Donut perimeter manual mode, preset/mirror readback, unrelated inner state preservation, unsupported combined-border refusal');
}

async function authenticOrphanRetention() {
  const sourceBytes = new Uint8Array(fs.readFileSync(path.join(root, '__tests__', 'fixtures',
    'prism-binary', 'v10', 'linked', 'one-table-2-box.prism')));
  const { zip, graphBytes, graphId, dataSheetId, table, graphSheet } = await graphSource(sourceBytes);
  const manifest = JSON.parse(await zip.file('document.json').async('string'));
  const orphans = Object.keys(zip.files).filter(name => /^graphs\/[^/]+\/(?:data\.bin|sheet\.json)$/.test(name)
    && !manifest.sheets.graphs.includes(name.split('/')[1]));
  assert.equal(orphans.filter(name => name.endsWith('/data.bin')).length, 1);
  const points = binary.extractAxisThickness(binary.parseOuter(graphBytes)).points;
  const calibration = codec.capabilities.axisThickness.importCalibration;
  const meta = { title: graphSheet.title, type: 'box', uiState: null };
  const baseline = { type: 'box', data: [['Unchanged']], config: {
    axis: { strokeWidth: points * calibration.slope + calibration.intercept }
  } };
  const layout = {};
  const proof = await document.createSavebackProof(baseline, layout, meta);
  proof.prismGraphBinaryHash = await document.sha256(graphBytes);
  proof.prismAxisThicknessPoints = points;
  const binding = { component: 'box', graphId, dataSheetId, tableId: table.table.uid,
    datasetIds: table.table.dataSets, graphDatasetIds: graphSheet.inputDataSets, savebackProof: proof };
  const payload = clone(baseline);
  payload.config.axis.strokeWidth += calibration.slope;
  const prepared = await writer.preflight({ sourceBytes, descriptor: { baselineHash: await document.sha256(sourceBytes) },
    bindings: [{ tab: { id: 'authentic-orphan-owner', ...meta, payload, layout }, binding }] });
  assert.equal(prepared.available, true, prepared.reason);
  const candidate = await JSZip.loadAsync(prepared.candidateBytes);
  assert.deepEqual(JSON.parse(await candidate.file('document.json').async('string')).sheets.graphs, manifest.sheets.graphs);
  for (const [name, member] of Object.entries(zip.files)) {
    if (member.dir || name === `graphs/${graphId}/data.bin`) continue;
    assert.deepEqual(await candidate.file(name).async('uint8array'), await member.async('uint8array'), name);
  }
  const edited = await candidate.file(`graphs/${graphId}/data.bin`).async('uint8array');
  assert.equal(binary.extractAxisThickness(binary.parseOuter(edited)).points, points + 1);
  console.log('PASS authentic orphan graph and all unedited members retained in native export');
}

(async () => { await boxSaveback(); await pieSaveback(); await authenticOrphanRetention(); })().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
