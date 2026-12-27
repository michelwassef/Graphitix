'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const semantic = require('../js/shared/prismGraphSemantics.js');
const inventory = require('./audit-prism-semantic-graph.cjs');

const { project, base } = require('./prism-semantic-test-fixtures.cjs');

async function test(name, fn){
  await fn();
  console.log(`PASS ${name}`);
}

(async()=>{
  const box = await project('v10/controlled/individual-baseline-boxplot-1px-border.prism');
  const line = await project('v10/controlled/line-graph-mean-reaction-time-line-red.prism');
  const pie = await project('v10/controlled/pie-outer-border-1pt.prism');
  await test('SG01 joins three real Prism graph families through the existing source index', () => {
    assert.deepEqual([box, line, pie].map(item => item.view.family.value), ['box', 'series', 'pie']);
    for(const { view } of [box, line, pie]){
      assert.equal(semantic.validate(view).ok, true);
      assert.equal(view.coverage.stage, 'read-only-observation');
      assert.equal(view.coverage.nativeWriteEnabled, false);
      assert.equal(view.coverage.projectedFieldCount, 0);
      assert.equal(view.coverage.drawingCount,
        view.objects.filter(item => item.nativeRole === 'drawing').length);
      assert.ok(view.objects.filter(item => item.nativeRole === 'drawing').length > 0);
      assert.ok(view.objects.some(item => item.nativeRole === 'plot'));
      assert.ok(view.edges.some(item => item.relation === 'plots-dataset'));
      assert.deepEqual(semantic.projectableFields(view), []);
    }
  });
  await test('document-scoped, deterministic IDs do not depend on display titles', () => {
    const first = box.view;
    const second = semantic.build(box.options);
    assert.deepEqual(first, second);
    const altered = { ...box.options, binaryInfo: { ...box.options.binaryInfo,
      labels: { title: 'SAME TITLE IN EVERY GRAPH' } } };
    assert.deepEqual(semantic.build(altered), first);
    const different = {
      ...box.options, graph: { ...box.options.graph,
        sourceBinarySha256: 'a'.repeat(64) }
    };
    assert.notEqual(semantic.build(different).graph.id, first.graph.id);
    // Distinct graphs that happen to have identical titles cannot share IDs.
    const otherUid = `${box.options.graph.uid}-other-graph`;
    const own = box.options.sourceIndex.graphsByUidOrLocator.get(box.options.graph.uid);
    const other = { ...own, uid: otherUid, locator: otherUid };
    const index = { ...box.options.sourceIndex,
      graphsByUidOrLocator: new Map([
        [own.uid, own], [otherUid, other]
      ]) };
    const firstGraph = semantic.build({ ...box.options, sourceIndex: index });
    const secondGraph = semantic.build({ ...box.options, sourceIndex: index,
      graph: { ...box.options.graph, uid: otherUid, locator: otherUid } });
    assert.notEqual(firstGraph.graph.id, secondGraph.graph.id);
    assert.notEqual(firstGraph.objects[0].id, secondGraph.objects[0].id);
  });
  await test('source observations, raw PCFF bytes and native results never enter NSGV', () => {
    const source = box.options.sourceIndex;
    const fixtureInput = box.options.binaryInfo;
    const view = semantic.build({ ...box.options, binaryInfo: {
      ...fixtureInput, results: { fakePValue: 99999999 },
      graphObjectTree: fixtureInput.graphObjectTree.map(obj => ({ ...obj,
        child: obj.child ? { ...obj.child, rawPayload: Uint8Array.of(11, 27, 43) } : null }))
    } });
    assert.equal(JSON.stringify(view).includes('rawPayload'), false);
    assert.equal(JSON.stringify(view).includes('fakePValue'), false);
    assert.ok([...source.datasetsByUid.values()].every(item => item.metadata));
    const walk = value => {
      assert.equal(value instanceof Map || value instanceof Set || ArrayBuffer.isView(value), false);
      if(value && typeof value === 'object') Object.values(value).forEach(walk);
    };
    walk(view);
  });
  await test('read-only data is deeply frozen and cannot leak across independent views', () => {
    const first = box.view;
    const second = semantic.build(box.options);
    assert.notEqual(first, second);
    assert.notEqual(first.objects, second.objects);
    assert.throws(() => { first.objects[0].nativeRole = 'text'; }, TypeError);
    assert.throws(() => { first.fields[0].nativeStoredValue.min = 500; }, TypeError);
    const drawing = first.objects.find(item => item.geometry?.nativeTuples);
    assert.ok(drawing);
    assert.throws(() => { drawing.geometry.nativeTuples[0][0] = 123; }, TypeError);
    assert.deepEqual(first, second);
  });
  await test('automatic remembered limits stay separate from effective manual limits', () => {
    const { view } = box;
    for(const field of view.fields.filter(item => item.role.endsWith('.range'))){
      assert.ok(['automatic', 'explicit', 'unresolved'].includes(field.valueMode));
      if(field.valueMode === 'automatic') assert.equal(field.effectiveValue, null);
      if(field.valueMode === 'explicit') assert.deepEqual(field.effectiveValue, field.nativeStoredValue);
      assert.equal(field.authority, 'unknown');
      assert.ok(field.provenance.length > 0, 'Existing axis range has a native record origin');
      assert.ok(field.provenance.every(site => site.memberSha256 === view.graph.sourceBinarySha256));
    }
  });
  await test('verified major spacing authority is independent of manual endpoints', async () => {
    const automatic = await project('v10/controlled/axis-major-spacing-stale.prism');
    const fixed = await project('v10/controlled/axis-major-spacing-fixed.prism');
    for(const { view } of [automatic, fixed]){
      assert.equal(semantic.validate(view).ok, true);
      assert.deepEqual(semantic.projectableFields(view), []);
      const bounds = view.fields.find(field => field.role === 'primaryY.range');
      assert.deepEqual(bounds.nativeStoredValue, { min: 0, max: 30, majorTickInterval: 2, tickStart: 0 });
      assert.deepEqual(bounds.effectiveValue, { min: 0, max: 30 });
      const spacing = view.fields.find(field => field.role === 'primaryY.majorTickSpacing');
      assert.equal(spacing.readStatus, 'decoded');
      assert.equal(spacing.authority, 'verified');
      assert.deepEqual(spacing.nativeStoredValue, { tickInterval: 2, tickStart: 0 });
      assert.deepEqual(spacing.dependencies, [bounds.id]);
      assert.equal(spacing.provenance.length, 3);
      const mode = spacing.provenance.find(site => site.property === 'mode');
      assert.equal(mode.recordType, '0x00a5');
      assert.equal(mode.payloadOffset - mode.recordOffset - 6, 6);
      assert.equal(mode.observedValue, view === automatic.view ? 0 : 1);
    }
    const auto = automatic.view.fields.find(field => field.role === 'primaryY.majorTickSpacing');
    assert.equal(auto.valueMode, 'automatic');
    assert.equal(auto.effectiveValue, null);
    assert.deepEqual(auto.displayObservation, { tickInterval: 10, tickStart: 0 });
    const explicit = fixed.view.fields.find(field => field.role === 'primaryY.majorTickSpacing');
    assert.equal(explicit.valueMode, 'explicit');
    assert.deepEqual(explicit.effectiveValue, { tickInterval: 2 });
    assert.equal(explicit.displayObservation, undefined);
    const invalid = structuredClone(automatic.view);
    invalid.fields.find(field => field.role === 'primaryY.majorTickSpacing').displayObservation.tickInterval = -1;
    assert.ok(semantic.validate(invalid).diagnostics.includes('invalid-automatic-spacing-observation'));
  });
  await test('plot occurrences remain distinct when the same dataset is plotted twice', () => {
    const uid = box.options.graph.uid;
    const data = 'dataset-same-label';
    const refs = [{ uid: data, index: 0, plotId: 'object-7' },
      { uid: data, index: 1, plotId: 'object-8' }];
    const record = { uid, locator: uid, inputRefs: refs };
    const idx = { sourceHash: box.options.source.sourceSha256, transport: 'prism',
      graphsByUidOrLocator: new Map([[uid, record]]),
      datasetsByUid: new Map([[data, { uid: data, metadata: { uid: data } }]]) };
    const view = semantic.build({ ...box.options, sourceIndex: idx,
      binaryInfo: { ...box.options.binaryInfo, seriesStyles: [] } });
    const plots = view.objects.filter(item => item.nativeRole === 'plot');
    assert.equal(plots.length, 2);
    assert.notEqual(plots[0].id, plots[1].id);
    assert.deepEqual(plots.map(item => item.linkedNativePlotId), ['object-7', 'object-8']);
    assert.deepEqual(plots.map(item => item.linkedDatasetUid), [data, data]);
    const links = view.edges.filter(edge => edge.relation === 'plots-dataset');
    assert.equal(links.length, 2);
    assert.equal(links[0].to, links[1].to);
  });
  await test('duplicate plot IDs and unlinked inputs are flagged, never silently merged', () => {
    const uid = box.options.graph.uid;
    const refs = [{ uid: 'source-a', plotId: 'same', index: 0 },
      { uid: 'source-a', plotId: 'same', index: 1 }, { uid: 'unknown', index: 2 }];
    const rec = { uid, locator: uid, inputRefs: refs };
    const idx = { sourceHash: box.options.source.sourceSha256, transport: 'prism',
      graphsByUidOrLocator: new Map([[uid, rec]]),
      datasetsByUid: new Map([['source-a', { uid: 'source-a', metadata: { uid: 'source-a' } }]]) };
    const view = semantic.build({ ...box.options, sourceIndex: idx, binaryInfo: {
      ...box.options.binaryInfo, seriesStyles: [{ dataSetIndex: 1, plotObjectId: 'same' },
        { dataSetIndex: 1, plotObjectId: 'same' }] } });
    assert.equal(view.objects.filter(item => item.id.startsWith('plot-instance:')).length, 3);
    assert.equal(view.objects.filter(item => item.nativeRole === 'plot').length, 0);
    for(const code of ['duplicate-native-plot-id', 'unresolved-native-plot-id',
      'unresolved-source-dataset', 'ambiguous-native-style-occurrence']){
      assert.ok(view.diagnostics.some(item => item.code === code), code);
    }
    assert.ok(view.fields.every(item => item.role !== 'plot.style'));
  });
  await test('short child profiles and conflicting mirrored geometry are never treated as proven coordinate systems', () => {
    const root = box.options.binaryInfo.graphObjectTree[0];
    const short = { ...root, profile: 'short-12', child: { type: '0x00DB',
      recordOffset: root.child.recordOffset, size: 12, rawPayload: Uint8Array.of(254) },
      rectTuple: null, mirror: null, geometry: null, diagnostics: [{ code: 'legacy-short-profile' }] };
    const mismatch = { ...root, recordOffset: root.recordOffset + 1_000_000,
      profile: 'expanded-210', mirror: { ...root.mirror, coordinateMatch: false },
      diagnostics: [{ code: 'coordinate-mirror-mismatch' }] };
    const view = semantic.build({ ...box.options, binaryInfo: {
      ...box.options.binaryInfo, graphObjectTree: [short, mismatch] } });
    const drawings = view.objects.filter(item => item.nativeRole === 'drawing');
    assert.equal(drawings[0].geometry, null);
    assert.equal(drawings[1].geometry.mirrorStatus, 'mismatched');
    assert.equal(drawings[1].geometry.units, 'unknown');
    assert.ok(view.diagnostics.some(item => item.code === 'conflicting-native-geometry-mirror'));
  });
  await test('unresolved graph families do not become Pie/Line through titles or header codes', () => {
    const view = semantic.build({ ...box.options, binaryInfo: { ...box.options.binaryInfo,
      graphFamilyEvidence: { family: 'unknown', confidence: 'unresolved',
        candidates: ['pie', 'series'], evidence: { header: { familyCodes: [1, 1] } } } } });
    assert.equal(view.family.value, null);
    assert.deepEqual(view.family.candidates, ['pie', 'series']);
    assert.ok(view.diagnostics.some(item => item.code === 'graph-family-unresolved'));
  });
  await test('wrong source hash, missing graph and inconsistent index aliases reject rather than guess', () => {
    assert.throws(() => semantic.build({ ...box.options,
      source: { ...box.options.source, sourceSha256: 'b'.repeat(64) } }), /different document/);
    assert.throws(() => semantic.build({ ...box.options,
      graph: { ...box.options.graph, uid: 'unknown' } }), /absent or inconsistent/);
    const conflictIndex = { ...box.options.sourceIndex,
      graphsByUidOrLocator: new Map([[box.options.graph.uid, { uid: box.options.graph.uid,
        locator: 'different', inputRefs: [] }], ['different', { uid: 'different', locator: 'different', inputRefs: [] }]]) };
    assert.throws(() => semantic.build({ ...box.options, sourceIndex: conflictIndex,
      graph: { ...box.options.graph, locator: 'different' } }), /different native graphs/);
  });
  await test('PZFX has no guessed binary member path or native write permission', () => {
    const uid = box.options.graph.uid;
    const rec = { uid, locator: uid, inputRefs: [] };
    const idx = { sourceHash: box.options.source.sourceSha256, transport: 'pzfx',
      graphsByUidOrLocator: new Map([[uid, rec]]), datasetsByUid: new Map() };
    const view = semantic.build({ ...box.options,
      source: { ...box.options.source, transport: 'pzfx' }, sourceIndex: idx });
    assert.equal(view.graph.memberPath, null);
    assert.ok(view.objects.filter(item => item.nativeRole === 'drawing')
      .every(item => item.sourceAnchor === null));
    assert.ok(view.diagnostics.some(item => item.code === 'unresolved-record-member'));
    assert.equal(view.coverage.nativeWriteEnabled, false);
  });
  await test('invalid read-only state fails validation and excessive objects fail closed', () => {
    const fabricated = JSON.parse(JSON.stringify(box.view));
    fabricated.coverage.nativeWriteEnabled = true;
    assert.equal(semantic.validate(fabricated).ok, false);
    const next = JSON.parse(JSON.stringify(box.view));
    next.fields[0].valueMode = 'automatic';
    next.fields[0].effectiveValue = { min: 0, max: 10 };
    assert.ok(semantic.validate(next).diagnostics.includes('automatic-axis-hint-is-active'));
    assert.throws(() => semantic.build({ ...box.options, binaryInfo: {
      ...box.options.binaryInfo, graphObjectTree: Array(25001).fill({}) } }), /too large/);
  });
  await test('SG00 inventory is deterministic and never includes raw source observations', async () => {
    const files = await inventory.collectFiles(base);
    const sorted = [...files].map(item => item.relative).sort();
    assert.deepEqual(files.map(item => item.relative), sorted);
    assert.ok(files.length >= 100);
    const bytes = await fs.readFile(path.join(base,
      'v10/controlled/individual-baseline-boxplot-1px-border.prism'));
    const a = await inventory.analyzePrism(bytes);
    const b = await inventory.analyzePrism(bytes);
    assert.deepEqual(a, b);
    assert.equal(a.graphs[0].semanticStatus, 'built-read-only');
    assert.equal(JSON.stringify(a).includes('rawPayload'), false);
  });
  console.log('PASS SG00/SG01 semantic graph contract');
})().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
