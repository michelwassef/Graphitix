'use strict';
const fs=require('node:fs');
const path=require('node:path');
const reader=require('../../js/shared/prismBinary.js');
const { privateWitnessTest } = require('../../test-support/privateWitness');
const MINOR_AUTHORITY_DIR = 'GRAPHITIX_PRISM_MINOR_AUTHORITY_DIR';
const DIRECTORY_WITNESS_REASON = '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Private native minor authority references unavailable.';

function witness(){
  const bytes=new Uint8Array(fs.readFileSync(path.join(__dirname,'../fixtures/prism-binary/prism10_graph_data.bin')));
  const outer=reader.parseOuter(bytes);
  const segments=reader.axisSegmentsByRole(outer);
  const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const set=(index,flags,intervals)=>{
    const at=segments.get(index).start;
    data.setUint16(at+26,flags,true);
    data.setUint16(at+52,intervals,true);
  };
  return {outer,set};
}

test('verified continuous minor tick interval counts and spacing are independently decoded',()=>{
  const {outer,set}=witness();
  set(0,0x20,9);
  set(3,0,5);
  expect(reader.extractAxisMinorTicks(outer)).toMatchObject({
    x:{enabled:true,subdivisions:8,spacing:'logarithmic'},
    primaryY:{enabled:true,subdivisions:4,spacing:'equal'}
  });
});

test.each([0,1])('native count %s contains no interior ticks',count=>{
  const {outer,set}=witness();
  set(0,0,count);
  expect(reader.extractAxisMinorTicks(outer).x).toEqual({enabled:false});
});

test.each([[0x2000,9],[0x80,5],[0,14],[0x200,5]])('unverified profile %s/%s is not admitted', (flags,count)=>{
  const {outer,set}=witness();
  set(0,flags,count);
  expect(reader.extractAxisMinorTicks(outer)?.x).toBeUndefined();
});



async function nativeAxisWitness(name) {
  const Zip = require('jszip');
  const file = path.join(process.env[MINOR_AUTHORITY_DIR], name + '.prism');
  const zip = await Zip.loadAsync(fs.readFileSync(file),{checkCRC32:true});
  const document = JSON.parse(await zip.file('document.json').async('string'));
  return reader.parseOuter(await zip.file('graphs/' + document.sheets.graphs[0] + '/data.bin').async('uint8array'));
}

for (const [name, count] of [['zero', 0], ['four', 4], ['nine', 9]]) {
  privateWitnessTest(test, MINOR_AUTHORITY_DIR, 'directory', DIRECTORY_WITNESS_REASON)(`native automatic minor authority is independent of cached count (${name})`, async () => {
    const outer = await nativeAxisWitness('axis-minor-auto-' + name);
    const before = Buffer.from(outer.bytes);
    expect(reader.extractAxisMinorTicks(outer).primaryY).toEqual(count
      ? {enabled:true,subdivisions:count,spacing:'equal'} : {enabled:false});
    const semantics = reader.extractAxisSemantics(outer);
    expect(semantics.primaryY.minorTickDensity).toEqual({mode:'automatic',spacing:'equal',extent:'full',storedSubdivisions: count});
    expect(semantics.x.minorTickDensity).toBeUndefined();
    expect(semantics.secondaryY.minorTickDensity).toBeUndefined();
    expect(Buffer.from(outer.bytes)).toEqual(before);
  });
}

// Desktop vector witnesses: the same retained automatic count of zero
// can render either no minors or four per interval at different lengths.
for (const axis of ['x', 'y']) {
  for (const [units, rendered] of [[1200, 0], [1800, 4]]) {
    privateWitnessTest(test, MINOR_AUTHORITY_DIR, 'directory', DIRECTORY_WITNESS_REASON)(
      `native ${axis} automatic geometry ${units} separates raw count from rendered density`, async () => {
        const outer = await nativeAxisWitness(`axis-minor-auto-geometry-scatter-${axis}-${units}`);
        const role = axis === 'x' ? 'x' : 'primaryY';
        const range = reader.extractAxisRanges(outer)[role];
        const geometry = reader.extractAxisGeometry(outer)[axis];
        const before = Buffer.from(outer.bytes);
        expect(reader.extractAxisMinorTicks(outer)[role]).toEqual({ enabled: false });
        expect(reader.extractAxisSemantics(outer)[role].minorTickDensity).toEqual({
          mode: 'automatic', spacing: 'equal', extent: 'full', storedSubdivisions: 0
        });
        expect(geometry.storedUnits).toBe(units);
        expect(range).toEqual({ manual: true, min: 0, max: 15, majorTickInterval: 5, tickStart: 0 });
        // No rendering algorithm in the binary reader. The ordinary compiler
        // independently predicts the count measured in the native vectors.
        require('../../js/shared/chartStyle.js');
        const chart = window.Shared.chartStyle;
        expect(chart.resolveMinorTickCount({ subdivisions: 'auto', spacing: 'equal', extent: 'full',
          scale: 'linear', notation: 'decimal', min: range.min, max: range.max,
          majorStep: range.majorTickInterval, majorOrigin: range.tickStart,
          majorTicks: chart.axisTicks.buildAnchoredMajorTicks(range.min, range.max, range.majorTickInterval, range.tickStart),
          axisLengthPx: geometry.cssPixelsAt96Dpi })).toBe(rendered);
        expect(Buffer.from(outer.bytes)).toEqual(before);
      });
  }
}

privateWitnessTest(test, MINOR_AUTHORITY_DIR, 'directory', DIRECTORY_WITNESS_REASON)('native minor authority refuses unqualified origin and independent mode/scale/segment conflicts', async () => {
  const negative = await nativeAxisWitness('axis-minor-auto-unqualified-origin');
  expect(reader.extractAxisSemantics(negative).primaryY.minorTickDensity).toBeUndefined();
  const outer = await nativeAxisWitness('axis-minor-auto-nine');
  const loc = reader.locateAxisMinorTickFields(outer,'primaryY');
  const settings = outer.records.filter(record=>record.type === 0x00a5)[1];
  const segments = reader.axisSegmentsByRole(outer);
  const cases = [
    bytes=>bytes.writeUInt32LE(loc.modeFlags & ~2,loc.modeOffset),
    bytes=>bytes.writeUInt16LE(0,settings.start + 6),
    bytes=>bytes.writeUInt16LE(17,settings.start + 6),
    bytes=>bytes.writeUInt16LE(4,settings.start + 4),
    bytes=>bytes.writeUInt16LE(1,settings.start + 66),
    bytes=>bytes.writeUInt16LE(0x20,loc.flagOffset),
    bytes=>bytes.writeUInt16LE(6,loc.countOffset),
    bytes=>bytes.writeDoubleLE(1,segments.get(4).start + 18),
    bytes=>bytes.writeDoubleLE(1,segments.get(3).start + 62)
  ];
  for (const edit of cases) {
    const bytes = Buffer.from(outer.bytes);
    edit(bytes);
    expect(reader.extractAxisSemantics(reader.parseOuter(bytes))?.primaryY?.minorTickDensity).toBeUndefined();
  }
});


// Actual Prism desktop Save As and subsequent independent interval edits
// on explicit-width candidates, not synthetic flag mutations.
for (const [name, before, after] of [['zero', 0, 4], ['four', 4, 0], ['nine', 9, 0]]) {
  privateWitnessTest(test, MINOR_AUTHORITY_DIR, 'directory', DIRECTORY_WITNESS_REASON)(`native explicit width preserves automatic minor authority (${name})`, async () => {
    for (const [variant, count] of [['resaved', before], ['native-interval', after]]) {
      const outer = await nativeAxisWitness(`axis-minor-mode5-${name}-${variant}`);
      expect(reader.extractAxisThickness(outer).points).toBe(2);
      expect(reader.locateAxisMinorTickFields(outer, 'primaryY').modeFlags).toBe(5);
      expect(reader.extractAxisSemantics(outer).primaryY.minorTickDensity)
        .toEqual({ mode: 'automatic', spacing: 'equal', extent: 'full', storedSubdivisions: count });
    }
  });
}


for (const [name, automaticCount, width] of [['scatter', 9, 1], ['line', 9, 1], ['box-width', 4, 2]]) {
  privateWitnessTest(test, MINOR_AUTHORITY_DIR, 'directory', DIRECTORY_WITNESS_REASON)(`native explicit full-edge policy and reverse automatic retention (${name})`, async () => {
    for (const variant of ['explicit-resaved', 'explicit-native-interval']) {
      const outer = await nativeAxisWitness(`axis-minor-policy-${name}-${variant}`);
      expect(reader.extractAxisThickness(outer).points).toBe(width);
      expect(reader.extractAxisSemantics(outer).primaryY.minorTickDensity)
        .toEqual({ mode: 'explicit', spacing: 'equal', extent: 'full', subdivisions: 3 });
    }
    for (const [variant, count] of [['auto-resaved', automaticCount], ['auto-native-interval', 0]]) {
      const outer = await nativeAxisWitness(`axis-minor-policy-${name}-${variant}`);
      expect(reader.extractAxisSemantics(outer).primaryY.minorTickDensity)
        .toEqual({ mode: 'automatic', spacing: 'equal', extent: 'full', storedSubdivisions: count });
    }
  });
}

for (const count of [1, 2, 4, 5, 6, 7, 8, 9]) {
  privateWitnessTest(test, MINOR_AUTHORITY_DIR, 'directory', DIRECTORY_WITNESS_REASON)(`native explicit full-edge count ${count} survives desktop reopening`, async () => {
    const outer = await nativeAxisWitness(`axis-minor-policy-scatter-count-${count}-resaved`);
    expect(reader.extractAxisSemantics(outer).primaryY.minorTickDensity)
      .toEqual({ mode: 'explicit', spacing: 'equal', extent: 'full', subdivisions: count });
  });
}


for (const [name, count] of [
  ['policy-scatter-count-10', 10], ['policy-scatter-count-11', 11], ['policy-scatter-count-12', 12],
  ['effective-line-y-10', 10], ['effective-box-y-12', 12]
]) {
  privateWitnessTest(test, MINOR_AUTHORITY_DIR, 'directory', DIRECTORY_WITNESS_REASON)(`native clipped minor count preserves stored authority (${name})`, async () => {
    const outer = await nativeAxisWitness(`axis-minor-${name}-resaved`);
    expect(reader.extractAxisMinorTicks(outer).primaryY.subdivisions).toBe(count);
    expect(reader.extractAxisSemantics(outer).primaryY.minorTickDensity)
      .toEqual({ mode: 'explicit', spacing: 'equal', extent: 'full', subdivisions: 9, storedSubdivisions: count });
    expect(reader.isFullMinorTickCount(count)).toBe(false);
  });
}


for (const [name, count, yCount] of [['scatter-x-fixed', 9, 3], ['line-x', 3, 3], ['scatter-width-x', 3, 'auto'], ['scatter-width-xy', 3, 3], ['scatter-x-high', 9, 3]]) {
  privateWitnessTest(test, MINOR_AUTHORITY_DIR, 'directory', DIRECTORY_WITNESS_REASON)(`native explicit X full-edge authority (${name})`, async () => {
    const outer = await nativeAxisWitness(`axis-minor-x-${name}-native`);
    const semantics = reader.extractAxisSemantics(outer);
    expect(semantics.x.majorTickSpacing).toEqual({ mode: 'explicit' });
    expect(semantics.x.minorTickDensity).toEqual({ mode: 'explicit', spacing: 'equal', extent: 'full', subdivisions: count,
      ...(name === 'scatter-x-high' ? { storedSubdivisions: 12 } : {}) });
    expect(semantics.primaryY.minorTickDensity).toEqual(yCount === 'auto'
      ? { mode: 'automatic', spacing: 'equal', extent: 'full', storedSubdivisions: 0 }
      : { mode: 'explicit', spacing: 'equal', extent: 'full', subdivisions: yCount });
    const loc = reader.locateAxisMinorTickFields(outer, 'x');
    const bytes = Buffer.from(outer.bytes);
    bytes.writeUInt32LE(loc.modeFlags | 1, loc.modeOffset);
    // Automatic mode is now decoded when the cached count is one of the
    // independently measured encodings; an arbitrary count remains unknown.
    bytes.writeUInt16LE(6, loc.countOffset);
    expect(reader.extractAxisSemantics(reader.parseOuter(bytes)).x.minorTickDensity).toBeUndefined();
  });
}
