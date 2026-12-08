'use strict';

// SG03: real native record spans, immutable field provenance and deliberate
// fail-closed behavior. A correct offset is E1 evidence, NEVER write authority.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const JSZip = require('../libs/jszip.min.js');
const semantics = require('../js/shared/prismGraphSemantics.js');
const { project, base } = require('./prism-semantic-test-fixtures.cjs');
const { fieldAtlas, verifyNativeFieldAnchors } = require('./audit-prism-semantic-graph.cjs');

const files = [
  'v10/controlled/individual-baseline-boxplot-1px-border.prism',
  'v10/controlled/line-graph-mean-reaction-time-line-red.prism',
  'v10/controlled/pie-outer-border-1pt.prism',
  'v10/linked/one-table-2-box.prism'
];
const test = async (name, fn) => { await fn(); console.log('PASS ' + name); };
const field = (view, role) => view.fields.find(item => item.role === role);
const decode = (buffer, site) => {
  const offset = site.payloadOffset;
  switch(site.encoding){
    case 'u8-le': return buffer.readUInt8(offset);
    case 'u16-le': return buffer.readUInt16LE(offset);
    case 'u32-le': return buffer.readUInt32LE(offset);
    case 'f32-le': return buffer.readFloatLE(offset);
    case 'f64-le': return buffer.readDoubleLE(offset);
    default: return null;
  }
};

(async()=>{
  const projects = await Promise.all(files.map(project));
  const sources = await Promise.all(files.map(async (file, index) => {
    const bytes = await fs.readFile(path.join(base, file));
    const zip = await JSZip.loadAsync(bytes, {checkCRC32: true});
    const member = projects[index].view.graph.memberPath;
    return Buffer.from(await zip.file(member).async('uint8array'));
  }));

  await test('E1 origins point to actual native record bytes in four graph families', () => {
    for(let index = 0; index < projects.length; index++){
      const { view } = projects[index];
      const bytes = sources[index];
      assert.equal(semantics.validate(view).ok, true);
      assert.equal(view.coverage.nativeWriteEnabled, false);
      assert.deepEqual(semantics.projectableFields(view), []);
      for(const item of view.fields){
        for(const site of item.provenance){
          const type = Number.parseInt(site.recordType, 16);
          const size = bytes.readUInt32LE(site.recordOffset + 2);
          assert.equal(bytes.readUInt16LE(site.recordOffset), type);
          assert.equal(size, site.recordSize);
          assert.ok(site.payloadOffset >= site.recordOffset + 6);
          assert.ok(site.payloadOffset + site.byteWidth <= site.recordOffset + 6 + size);
          if(site.encoding !== 'record-opaque'){
            assert.equal(decode(bytes, site), site.observedValue);
          }
          assert.equal(site.memberSha256, view.graph.sourceBinarySha256);
        }
      }
      assert.ok(view.fields.filter(item => item.role.endsWith('.range'))
        .every(item => item.provenance.length >= 5));
      assert.ok(view.objects.filter(item => item.geometry?.provenance?.length === 2).length > 0);
    }
  });

  await test('axis stored bounds have exact segment/mirror provenance but automatic remains a hint', () => {
    const { view } = projects[0];
    for(const axis of ['x', 'primaryY', 'secondaryY']){
      const range = field(view, `${axis}.range`);
      assert.equal(range.readStatus, 'decoded');
      assert.equal(range.provenance.filter(item => item.relationship === 'mirror').length, 2);
      assert.equal(range.authority, 'unknown');
      if(range.valueMode === 'automatic') assert.equal(range.effectiveValue, null);
      else if(range.valueMode === 'explicit') assert.deepEqual(range.effectiveValue, range.nativeStoredValue);
      assert.equal(range.provenance.length, 7);
    }
  });

  await test('scale, number format, length, grid and typography retain independently scoped origins', () => {
    const { view } = projects[1];
    for(const axis of ['x', 'primaryY']){
      for(const name of ['scale', 'numberFormat', 'nativeLength', 'gridEnabled', 'tickTypography']){
        const entry = field(view, `${axis}.${name}`);
        assert.ok(entry, `${axis}.${name}`);
        assert.equal(entry.readStatus, 'decoded');
        assert.ok(entry.provenance.length);
        assert.equal(entry.effectiveValue, null);
        assert.equal(entry.authority, 'unknown');
      }
    }
    assert.equal(field(view, 'graph.frameVisible').readStatus, 'decoded');
  });

  await test('text runs are owned by drawing records but content is never duplicated', () => {
    for(const {view, options} of projects){
      const typography = view.fields.filter(item => item.role === 'text.typography');
      assert.ok(typography.length > 0);
      assert.ok(typography.every(item => item.readStatus === 'partial'
        && item.provenance.length === 1 && item.provenance[0].encoding === 'record-opaque'
        && item.nativeStoredValue.runCount >= 1));
      // The decoded original text may be sensitive; the semantic field stores
      // only a summarized style and an owner-scoped, hash-bound native span.
      for(const original of options.binaryInfo.textObjects.filter(item => item.value?.length > 8)){
        assert.ok(!view.fields.some(item => JSON.stringify(item.nativeStoredValue).includes(original.value)));
      }
    }
  });

  await test('plot style anchors are scoped to verified native plot occurrences only', () => {
    for(const {view} of projects){
      const styles = view.fields.filter(item => item.role === 'plot.style');
      assert.ok(styles.length >= 1);
      assert.ok(styles.every(item => item.readStatus === 'partial'
        && item.provenance.every(site => ['shapeCode', 'symbolSize'].includes(site.property))
        && item.effectiveValue === null));
      assert.ok(styles.some(item => item.provenance.length >= 3));
    }
  });

  await test('contradictory range mirror is visible but never silently promoted', () => {
    const { options } = projects[1];
    const origins = options.binaryInfo.fieldOrigins;
    const x = origins.axes.x;
    const alteredX = {...x, range: {...x.range, min: {...x.range.min,
      mirror: {...x.range.min.mirror, observedValue: x.range.min.primary.observedValue + 1}}}};
    const altered = semantics.build({...options, binaryInfo: {...options.binaryInfo,
      fieldOrigins: {...origins, axes: {...origins.axes, x: alteredX}}}});
    assert.equal(field(altered, 'x.range').readStatus, 'partial');
    assert.ok(altered.diagnostics.some(item => item.code === 'conflicting-native-field-mirror'
      && item.details?.property === 'min'));
    assert.equal(field(altered, 'primaryY.range').readStatus, 'decoded');
  });

  await test('contradictory decoded value cannot inherit an unrelated native anchor', () => {
    const { options } = projects[1];
    const range = options.binaryInfo.axisRanges;
    const changed = semantics.build({...options, binaryInfo: {...options.binaryInfo,
      axisRanges: {...range, primaryY: {...range.primaryY, majorTickInterval: 125}}}});
    const y = field(changed, 'primaryY.range');
    assert.equal(y.readStatus, 'partial');
    assert.ok(!y.provenance.some(site => site.property === 'majorTickInterval'));
    assert.ok(changed.diagnostics.some(item => item.code === 'native-field-origin-mismatch'));
  });

  await test('unavailable provenance stays partial and never authorizes writing', () => {
    const { options } = projects[0];
    const noOrigin = semantics.build({...options, binaryInfo: {...options.binaryInfo,
      fieldOrigins: null}});
    assert.ok(noOrigin.fields.filter(item => item.role.endsWith('.range'))
      .every(item => item.readStatus === 'partial' && item.provenance.length === 0));
    assert.equal(noOrigin.coverage.nativeWriteEnabled, false);
    assert.deepEqual(semantics.projectableFields(noOrigin), []);
  });

  await test('cross-member field provenance fails public validation', () => {
    const fake = JSON.parse(JSON.stringify(projects[0].view));
    const entry = fake.fields.find(item => item.provenance.length);
    entry.provenance[0].memberSha256 = projects[1].view.graph.sourceBinarySha256;
    assert.equal(semantics.validate(fake).ok, false);
    assert.ok(semantics.validate(fake).diagnostics.includes('invalid-field-provenance'));
    const geometry = JSON.parse(JSON.stringify(projects[0].view));
    geometry.objects.find(item => item.geometry?.provenance?.length).geometry.provenance[0].memberPath = 'graphs/other/data.bin';
    assert.ok(semantics.validate(geometry).diagnostics.includes('invalid-native-geometry-provenance'));
  });

  await test('the independent native-byte auditor rejects forged values despite a valid source envelope', () => {
    const edited = JSON.parse(JSON.stringify(projects[0].view));
    const site = edited.fields.find(item => item.provenance.length).provenance[0];
    site.observedValue += 1;
    // The semantic view does NOT contain original bytes; independent E1
    // verification is deliberately the separate corpus auditor's obligation.
    assert.equal(semantics.validate(edited).ok, true);
    assert.throws(() => verifyNativeFieldAnchors(sources[0], edited), /does not match native bytes/);
  });

  await test('PZFX templates do not fabricate modern graphs/data.bin field origins', () => {
    const {options} = projects[0];
    const uid = options.graph.uid;
    const record = {uid, locator: uid, inputRefs: []};
    const sourceIndex = {sourceHash: options.source.sourceSha256, transport: 'pzfx',
      graphsByUidOrLocator: new Map([[uid, record]]), datasetsByUid: new Map()};
    const view = semantics.build({...options, sourceIndex,
      source: {...options.source, transport: 'pzfx'}});
    assert.equal(view.graph.memberPath, null);
    assert.ok(view.fields.every(item => item.provenance.length === 0));
    assert.equal(view.coverage.nativeWriteEnabled, false);
  });

  await test('independent owners are immutable; SG03 adds no tab state or data/result payloads', () => {
    const first = projects[0].view;
    const second = semantics.build(projects[0].options);
    assert.deepEqual(first, second);
    assert.notEqual(first, second);
    assert.throws(() => { first.fields[0].provenance[0].observedValue = 10000; }, TypeError);
    assert.ok(!JSON.stringify(first).includes('rawPayload'));
    assert.ok(!JSON.stringify(first).includes('fakePValue'));
  });

  await test('field atlas is deterministic, family-stratified and does not overclaim E2/E5', () => {
    const specimen = {fileCount: 4, nativeGraphSections: 4, semanticallyIndexed: 4,
      families: {box: 1, series: 1, strip: 1, pie: 1},
      fieldRoles: {'x.range': 4}, fieldStatuses: {decoded: 4},
      anchoredFieldCount: 4, fieldAnchorCount: 28, anchoredDrawingGeometryCount: 4,
      fieldCoverageByFamily: {box: {fields: {'x.range': 1}}}};
    const atlas = fieldAtlas(specimen);
    assert.deepEqual(fieldAtlas(specimen), atlas);
    assert.equal(atlas.evidenceLevel, 'E1/native-record-location-only');
    assert.ok(atlas.limitations.some(item => item.includes('renderer')));
    assert.equal(JSON.stringify(atlas).includes('rawPayload'), false);
  });
  console.log('PASS SG03 native field provenance contracts');
})().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
