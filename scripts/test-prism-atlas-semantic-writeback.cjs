'use strict';
// Independent authoring specimens supplied at runtime; not distributed with Graphitix.
// This is a native BYTE/codec test, NOT a Prism application Open/Save As (E5) test.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const corpus = process.argv[2];
const outputFlag = process.argv.indexOf('--native-output');
const nativeOutput = outputFlag >= 0 ? path.resolve(process.argv[outputFlag + 1]) : null;
if (!corpus) { console.error('Usage: node scripts/test-prism-atlas-semantic-writeback.cjs /path/to/extracted/atlas'); process.exit(2); }
global.Shared = {};
global.JSZip = require(path.join(root, 'libs/jszip.min.js'));
global.pako = require(path.join(root, 'libs/pako.min.js'));
for (const name of ['prismBinary', 'prismCapabilities', 'prismDocument', 'prismSourceModel', 'prismCodec', 'prismWriter']) {
  require(path.join(root, 'js/shared', `${name}.js`));
}
const S = global.Shared;
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const profile = 'prism-Win-format-1-2-0';

async function sourceRecord(directory, filename, graphIndex) {
  const sourceBytes = new Uint8Array(await fs.readFile(path.join(corpus, directory, filename)));
  const zip = await global.JSZip.loadAsync(sourceBytes, { checkCRC32: true });
  const document = JSON.parse(await zip.file('document.json').async('string'));
  const graphUid = document.sheets.graphs[graphIndex];
  const graphBytes = await zip.file(`graphs/${graphUid}/data.bin`).async('uint8array');
  return { sourceBytes, zip, document, graphUid, graphBytes,
    sourceFingerprint: sha(sourceBytes), graphBinaryHash: sha(graphBytes) };
}
function semanticBatch(record, component, fields, tabId = 'tab-A') {
  const edits = fields.map(({path, value}) => {
    const field = S.prismDocument.classifyPrismWritePath(path);
    assert.ok(field, `Unknown native write field ${path}`);
    const baseline = field.id === 'graph-text'
      ? S.prismCodec.readTextBaseline(record.graphBytes, path)
      : S.prismCodec.readAxisNumericBaseline(record.graphBytes, path, { component });
    assert.equal(baseline.found, true, `Missing independent native baseline ${path}`);
    return { path, fieldId: field.id, oldValue: baseline.value, newValue: value,
      sourceMode: 'explicit', nativeObjectOccurrenceId: `graph:${record.graphUid}`,
      expectedOwnerRevision: 17, expectedNativeProfile: profile,
      sourceFingerprint: record.sourceFingerprint, graphUid: record.graphUid };
  });
  const options = { sourceBytes: record.sourceBytes, sourceFingerprint: record.sourceFingerprint,
    graphUid: record.graphUid, expectedGraphBinaryHash: record.graphBinaryHash,
    expectedNativeProfile: profile, component, ownerTabId: tabId, ownerRevision: 17, edits };
  return options;
}
async function main() {
  const cases = [
    ['Column', 'column-animals', 'column-animals.prism', 0, 'box', 'bar', 2],
    ['Grouped separated', 'column-animals', 'column-animals.prism', 7, 'box', 'bar', 2],
    ['Box', 'Box and whiskers graph', 'Box and whiskers graph.prism', 0, 'box', 'box', 50],
    ['XY', 'mitotic-index', 'mitotic-index.prism', 0, 'line', 'series', 4]
  ];
  let checks = 0;
  const results = [];
  const nativeCases = [];
  for (const [name, dir, filename, graphIndex, component, family, interval] of cases) {
    const record = await sourceRecord(dir, filename, graphIndex);
    const originalSourceHash = sha(record.sourceBytes);
    const originalTitle = S.prismCodec.readTextBaseline(record.graphBytes, '/payload/config/title').value;
    assert.equal(typeof originalTitle, 'string');
    const desiredTitle = `${originalTitle} (Graphitix)`; // deliberate variable-length text
    const requestedFields = [
      {path: '/payload/config/title', value: desiredTitle},
      {path: family !== 'bar' ? '/payload/config/fontStyles/graphTitle/fontSize' : '/payload/config/axis/tickInterval/x',
        value: family !== 'bar' ? '16pt' : interval}
    ];
    // A hidden native title is latent state. Explicitly show it when this
    // fixture is intended to establish a visible native text edit.
    if (family !== 'bar') {
      const visibilityPath = '/payload/config/fontStyles/graphTitle/hidden';
      const visibility = S.prismCodec.readTextBaseline(record.graphBytes, visibilityPath);
      if (visibility.found && visibility.value === true) requestedFields.push({path: visibilityPath, value: false});
    }
    const options = semanticBatch(record, component, requestedFields);
    assert.equal(S.prismBinary.extractGraphFamilyEvidence(S.prismBinary.parseOuter(record.graphBytes)).family, family);
    const result = await S.prismWriter.compileSemanticEditCandidate(options);
    assert.equal(result.status, 'candidate-uncertified');
    assert.equal(result.patchPlan.nativeCertification, 'E5-not-performed');
    assert.equal(result.patchPlan.ownerTabId, 'tab-A');
    assert.equal(result.patchPlan.nativeFamily, family);
    assert.equal(result.patchPlan.changedFields.length, requestedFields.length);
    assert.equal(sha(record.sourceBytes), originalSourceHash, 'Input source must remain unchanged');
    const candidateZip = await global.JSZip.loadAsync(result.candidateBytes, {checkCRC32: true});
    assert.deepEqual(Object.keys(candidateZip.files).sort(), Object.keys(record.zip.files).sort());
    for (const name of Object.keys(record.zip.files)) {
      if (name.endsWith('/') || name === `graphs/${record.graphUid}/data.bin`) continue;
      const before = await record.zip.file(name).async('uint8array');
      const after = await candidateZip.file(name).async('uint8array');
      assert.deepEqual(after, before, `Unexpected modification of native ${name}`);
    }
    const candidateBinary = await candidateZip.file(`graphs/${record.graphUid}/data.bin`).async('uint8array');
    assert.equal(S.prismCodec.readTextBaseline(candidateBinary, '/payload/config/title').value, desiredTitle);
    if (family !== 'bar') assert.equal(S.prismCodec.readTextBaseline(candidateBinary, '/payload/config/fontStyles/graphTitle/fontSize').value, '16pt');
    else assert.equal(S.prismCodec.readAxisNumericBaseline(candidateBinary, '/payload/config/axis/tickInterval/x', {component}).value, interval);
    // Both the returned candidate and its metadata refer to one graph and tab.
    assert.equal(sha(candidateBinary), result.candidateGraphBinaryHash);
    const second = await S.prismWriter.compileSemanticEditCandidate({ ...options, ownerTabId: 'tab-B' });
    assert.equal(second.patchPlan.ownerTabId, 'tab-B');
    assert.equal(sha(second.candidateBytes), sha(result.candidateBytes));
    assert.notEqual(second.patchPlan.ownerTabId, result.patchPlan.ownerTabId);
    assert.equal(sha(record.sourceBytes), originalSourceHash);
    if (nativeOutput) {
      await fs.mkdir(nativeOutput, { recursive: true });
      const key = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const file = path.join(nativeOutput, `${key}-candidate.prism`);
      await fs.writeFile(file, result.candidateBytes);
      await fs.writeFile(path.join(nativeOutput, `${key}-patch-plan.json`), JSON.stringify(result.patchPlan, null, 2) + '\n');
      nativeCases.push({ component: key, styleOptions: {component}, file, resolveGraphUid: true,
        sourceFile: path.resolve(corpus, dir, filename),
        graphId: record.graphUid, sourceSha256: originalSourceHash,
        requestedEdits: options.edits.map(edit => ({path: edit.path, value: edit.newValue})),
        writeFieldCoverage: options.edits.map(edit => {
          const field = S.prismDocument.classifyPrismWritePath(edit.path);
          return {path: edit.path, capabilityId: field.id, baselineReader: field.baselineReader, writer: field.writer};
        }) });
    }
    checks += 12;
    results.push({ name, family, edits: requestedFields.length, memberIntegrity: 'PASS', internalCodec: 'PASS',
      prismApplicationE5: 'NOT_RUN' });
    console.log(`PASS ${name} ${family}: ${requestedFields.length} owner-bound edits + ZIP member preservation + tab independence`);
  }
  const record = await sourceRecord('column-animals', 'column-animals.prism', 0);
  const legitimate = semanticBatch(record, 'box', [
    {path:'/payload/config/title', value:'Bounded native title'},
    {path:'/payload/config/axis/tickInterval/x', value:2}
  ]);
  const failures = [
    ['stale source fingerprint', {...legitimate, sourceFingerprint:'a'.repeat(64)}],
    ['stale graph binary hash', {...legitimate, expectedGraphBinaryHash:'b'.repeat(64)}],
    ['unsupported Prism profile', {...legitimate, expectedNativeProfile:'unknown'}],
    ['wrong family owner', {...legitimate, component:'scatter'}],
    ['missing tab identity', {...legitimate, ownerTabId:''}],
    ['wrong owner revision', {...legitimate, edits:legitimate.edits.map((e,i)=>i===0?{...e,expectedOwnerRevision:99}:e)}],
    ['stale field baseline', {...legitimate, edits:legitimate.edits.map((e,i)=>i===0?{...e,oldValue:'incorrect'}:e)}],
    ['wrong native graph ownership', {...legitimate, edits:legitimate.edits.map((e,i)=>i===0?{...e,nativeObjectOccurrenceId:'graph:elsewhere'}:e)}],
    ['unsupported native mode', {...legitimate, edits:legitimate.edits.map((e,i)=>i===0?{...e,sourceMode:'inferred'}:e)}],
    ['duplicate path', {...legitimate, edits:[legitimate.edits[0],legitimate.edits[0]]}],
    ['unsupported stats results', {...legitimate, edits:[{...legitimate.edits[0],path:'/payload/results/pValue',fieldId:'graph-text'},legitimate.edits[1]]}],
    ['zero-change value', {...legitimate, edits:legitimate.edits.map((e,i)=>i===0?{...e,newValue:e.oldValue}:e)}],
    ['too few edits', {...legitimate, edits:legitimate.edits.slice(0,1)}],
    ['unresolved native graph', {...legitimate, graphUid:'missing'}]
  ];
  for (const [name, bad] of failures) {
    await assert.rejects(S.prismWriter.compileSemanticEditCandidate(bad), Error, `${name} should fail closed`);
    checks++;
    console.log(`PASS reject ${name}`);
  }
  // Native drug-response plots reference the results of a Transform analysis
  // and a dependent nonlinear fit. The graph-owned title/axis codecs remain
  // perfectly capable of editing their bytes; the shared source-lineage gate,
  // rather than patch representability, must prevent this candidate.
  const derived = await sourceRecord('drug-response', 'drug-response.prism', 1);
  const nativeTitle = S.prismCodec.readTextBaseline(derived.graphBytes, '/payload/config/title');
  assert.equal(nativeTitle.found, true, 'Native derived graph title is required for rejection proof');
  const nativeDerivedEdits = semanticBatch(derived, 'line', [
    {path: '/payload/config/title', value: nativeTitle.value + ' (Graphitix)'},
    {path: '/payload/config/fontStyles/graphTitle/fontSize', value: '16pt'}
  ]);
  await assert.rejects(S.prismWriter.compileSemanticEditCandidate(nativeDerivedEdits),
    /ownership is not uniquely resolved/, 'Analysis-derived graph editing must fail closed');
  checks++;
  console.log('PASS reject analysis-derived native graph despite representable graph-owned edits');
  console.log(`PASS ${checks} native-safe checks; ${cases.length} Prism-authored writable graph candidates across three native families. E5 NOT RUN.`);
  console.log(JSON.stringify({cases: results, failClosed: failures.length + 1, checks, certification:'E5-NOT-RUN'}));
  if (nativeOutput) await fs.writeFile(path.join(nativeOutput, 'manifest.json'), JSON.stringify(nativeCases, null, 2) + '\n');
}
main().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
