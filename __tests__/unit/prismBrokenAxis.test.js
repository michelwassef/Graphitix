'use strict';
const { privateWitnessTest } = require('../../test-support/privateWitness');
const PRIVATE_WITNESS_REASON = '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Private native file unavailable.';
const fs=require('node:fs');
const path=require('node:path');
const reader=require('../../js/shared/prismBinary.js');

const fixtures=path.join(__dirname,'../fixtures/prism-binary');
function witness(file,axisIndex=0){
  // Synthetic record-level witness: use the existing independent framing
  // fixtures, replacing only the segment fields under test. Native
  // application evidence is provided by the separate PONE browser audit.
  const bytes=new Uint8Array(fs.readFileSync(path.join(fixtures,file)));
  const outer=reader.parseOuter(bytes);
  const records=reader.axisSegmentsByRole(outer);
  const summaries=outer.records.filter(record=>record.type===0x17&&record.size===60);
  const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const write=(index,{start,end,flags,length,gap,step,origin})=>{
    const at=records.get(index).start;
    d.setFloat64(at+2,start,true);d.setFloat64(at+10,end,true);
    d.setUint16(at+26,flags,true);d.setUint16(at+30,length,true);
    d.setUint16(at+32,gap,true);d.setFloat64(at+54,step,true);
    d.setFloat64(at+62,origin,true);
  };
  write(axisIndex*3,{start:-9,end:-4,flags:0x2000,length:184,gap:0,step:2,origin:-9});
  write(axisIndex*3+1,{start:-3,end:2,flags:0x1000,length:3715,gap:114,step:1,origin:0});
  d.setUint16(records.get(axisIndex*3+2).start+26,0,true);
  const at=summaries[axisIndex].start;
  d.setFloat64(at+16,-9,true);d.setFloat64(at+24,2,true);
  d.setUint16(at+42,3899,true);
  return {outer,d,records,summary:at};
}

describe.each(['prism10_graph_data.bin','column_pzfx_pcf.bin'])('segmented axis records in %s',file=>{
  test('cross-checks full extent and separates the preceding gap from segment length',()=>{
    const {outer}=witness(file);
    expect(reader.hasSegmentedAxes(outer)).toBe(true);
    expect(reader.extractAxisDiscontinuities(outer).x).toEqual({storedUnits:3899,segments:[
      {start:-9,end:-4,lengthWeight:184,tickInterval:2,tickStart:-9,gapAfterPx:18.24},
      {start:-3,end:2,lengthWeight:3601,tickInterval:1,tickStart:0}
    ]});
    expect(reader.extractAxes(outer).x).toEqual({min:-9,max:2});
    expect(reader.extractAxisRanges(outer).x).toMatchObject({min:-9,max:2});
    expect(reader.extractAxisGeometry(outer).x.cssPixelsAt96Dpi).toBeCloseTo(623.84,8);
    expect(reader.locateAxisNumericFields(outer)).toBeNull();
  });
  test.each(['length','range','flags','gap'])('rejects inconsistent %s while withholding single-segment writes',field=>{
    const {outer,d,records,summary}=witness(file);
    if(field==='length') d.setUint16(summary+42,3898,true);
    if(field==='range') d.setFloat64(summary+24,3,true);
    if(field==='flags') d.setUint16(records.get(1).start+26,0x3000,true);
    if(field==='gap') d.setUint16(records.get(1).start+32,3715,true);
    expect(reader.extractAxisDiscontinuities(outer)?.x).toBeUndefined();
    expect(reader.hasSegmentedAxes(outer)).toBe(true);
    expect(reader.locateAxisNumericFields(outer)).toBeNull();
  });
  test('continuous source remains unchanged',()=>{
    const outer=reader.parseOuter(fs.readFileSync(path.join(fixtures,file)));
    expect(reader.hasSegmentedAxes(outer)).toBe(false);
    expect(reader.extractAxisDiscontinuities(outer)).toBeNull();
  });
});


// The same record schema now supplies native read and write locations. These
// are structural tests; independent native Prism evidence is kept outside
// the repository in the paired Box and weak-LTP experiment archives.
describe('bidirectional native field contracts',()=>{
  const pathName='/payload/config/axis/brokenAxis/y/segments';
  const options={component:'box'};
  let codec;
  beforeAll(()=>{
    require('../../js/shared/prismCapabilities.js');
    codec=require('../../js/shared/prismCodec.js');
  });
  const source=()=>witness('prism10_graph_data.bin',1).outer.bytes;
  const baseline=bytes=>codec.readNativeFieldBaseline(bytes,pathName,options).value;
  const patch=(bytes,value,old=baseline(bytes))=>codec.patchNativeFieldContracts(bytes,[{path:pathName,value,baseline:old}],options);
  test('native scalar encoding is a typed inverse, not unchecked DataView coercion',()=>{
    for(const [type,value] of [['uint8',255],['uint16',65535],['uint32',4294967295],['float32',18],['float64',0.03125]]){
      const bytes=reader.encodeNativeScalar(type,value);
      expect(reader.readNativeScalar(bytes,{type,offset:0})).toBe(value);
    }
    for(const [type,value] of [['uint8',256],['uint16',-1],['uint32',1.5],['float32',Number.MAX_VALUE],['float64',NaN]]){
      expect(()=>reader.encodeNativeScalar(type,value)).toThrow();
    }
    expect(()=>reader.readNativeScalar(new Uint8Array(2),{type:'float64',offset:0})).toThrow();
    expect(()=>reader.nativeScalarField({start:0,size:2},1,'uint16')).toThrow();
  });
  test('reads and writes relative weights, gap and second interval in one verified transaction',()=>{
    const bytes=source(),before=bytes.slice(),old=baseline(bytes);
    expect(old).toHaveLength(2);
    const requested=[{...old[0],lengthWeight:1,gapAfterPx:36.48},{...old[1],lengthWeight:1,tickInterval:0.5}];
    const result=patch(bytes,requested);
    const read=baseline(result.after);
    expect(read).toEqual([
      {...old[0],lengthWeight:1836,gapAfterPx:36.48},
      {...old[1],lengthWeight:1835,tickInterval:0.5}
    ]);
    expect(reader.extractAxisDiscontinuities(reader.parseOuter(result.after)).primaryY.storedUnits).toBe(3899);
    expect(bytes).toEqual(before);
    for(let i=0;i<bytes.length;i++){
      if(bytes[i]!==result.after[i])expect(result.ranges.some(r=>i>=r.offset&&i<r.offset+r.length)).toBe(true);
    }
    // Both the original requested ratio and canonical readback must replay
    // without modifying the already-written native representation.
    expect(patch(result.after,requested).after).toEqual(result.after);
    expect(patch(result.after,read).after).toEqual(result.after);
  });
  test('writes both regular intervals and internal break endpoints on verified Y profiles',()=>{
    const bytes=source(),old=baseline(bytes);
    const requested=[{...old[0],end:-5,tickInterval:1},{...old[1],start:-2,tickInterval:0.5}];
    const edited=patch(bytes,requested).after;
    expect(baseline(edited)).toEqual(requested);
    expect(patch(edited,requested).after).toEqual(edited);
  });
  test('shares geometry for X while refusing unverified tick or endpoint edits',()=>{
    const bytes=witness('prism10_graph_data.bin').outer.bytes;
    const field='/payload/config/axis/brokenAxis/x/segments', opts={component:'scatter'};
    const read=data=>codec.readNativeFieldBaseline(data,field,opts);
    const old=read(bytes).value;
    const apply=value=>codec.patchNativeFieldContracts(bytes,[{path:field,value,baseline:old}],opts);
    const requested=[{...old[0],lengthWeight:1,gapAfterPx:36.48},{...old[1],lengthWeight:1}];
    expect(read(apply(requested).after).value).toEqual([
      {...old[0],lengthWeight:1836,gapAfterPx:36.48},{...old[1],lengthWeight:1835}
    ]);
    expect(()=>apply([{...old[0],end:-5},old[1]])).toThrow('structural');
    expect(()=>apply([old[0],{...old[1],tickInterval:0.5}])).toThrow('tick-mode');
    expect(codec.readNativeFieldBaseline(bytes,field,{component:'box'})).toEqual({found:false});
  });
  privateWitnessTest(test, 'GRAPHITIX_PRISM_PONE_FIXTURE', 'file', PRIVATE_WITNESS_REASON)(
    'native split-X geometry and inherited stroke preserve custom marks and reject automatic-width mode',async()=>{
      const JSZip=require('jszip');
      const archive=await JSZip.loadAsync(fs.readFileSync(process.env.GRAPHITIX_PRISM_PONE_FIXTURE));
      const bytes=await archive.file('graphs/DB6137D9-6BD6-4BAF-8E73-5BF6ABE33ADA/data.bin').async('uint8array');
      const opts={component:'scatter'},widthPath='/payload/config/axis/strokeWidth';
      const original=reader.parseOuter(bytes),located=reader.locateInheritedAxisThicknessRecords(original);
      expect(located.records).toHaveLength(1);
      expect(located.points).toBe(2);
      const width=global.Shared.prismCapabilities.strokeWidthToCssPixels(4);
      const edited=codec.patchAxisNumericFields(bytes,[{path:widthPath,value:width}],opts).after;
      const actual=reader.parseOuter(edited);
      expect(reader.extractAxisThickness(actual).points).toBe(4);
      expect(reader.extractAxisDiscontinuities(actual)).toEqual(reader.extractAxisDiscontinuities(original));
      const expected=bytes.slice(),d=new DataView(expected.buffer,expected.byteOffset,expected.byteLength);
      const record=located.records[0];
      d.setUint16(record.codeOffset,12,true);d.setUint16(record.mirroredCodeOffset,12,true);
      d.setFloat32(record.valueOffset,30,true);
      expect(edited).toEqual(expected);
      expect(codec.patchAxisNumericFields(edited,[{path:widthPath,value:width}],opts).after).toEqual(edited);
      const field='/payload/config/axis/brokenAxis/x/segments';
      const old=codec.readNativeFieldBaseline(edited,field,opts).value;
      const changed=[{...old[0],lengthWeight:1,gapAfterPx:36.48},{...old[1],lengthWeight:2}];
      const result=codec.patchNativeFieldContracts(edited,[{path:field,baseline:old,value:changed}],opts);
      expect(reader.extractAxisThickness(reader.parseOuter(result.after)).points).toBe(4);
      const marks=original.records.filter(r=>r.type===0x26);
      expect(marks.length).toBeGreaterThan(0);
      for(const mark of marks)expect(result.after.slice(mark.start,mark.start+mark.size))
        .toEqual(bytes.slice(mark.start,mark.start+mark.size));
      const mode=original.records.find(r=>r.type===0xad&&r.size===41);
      const automatic=bytes.slice();
      new DataView(automatic.buffer,automatic.byteOffset,automatic.byteLength).setUint32(mode.start+29,2,true);
      expect(reader.locateInheritedAxisThicknessRecords(reader.parseOuter(automatic))).toBeNull();
      expect(()=>codec.patchAxisNumericFields(automatic,[{path:widthPath,value:width}],opts)).toThrow();
    });
  test('resolves touching split-axis typography without admitting unsupported break geometry',()=>{
    const bytes=witness('prism10_graph_data.bin').outer.bytes;
    const original=reader.parseOuter(bytes),records=reader.axisSegmentsByRole(original);
    const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const first=records.get(0),second=records.get(1),third=records.get(2);
    d.setFloat64(second.start+2,-4,true);
    d.setFloat64(first.start+18,5/184,true);
    d.setFloat64(second.start+18,6/3601,true);
    d.setFloat64(third.start+18,0,true);
    for(const segment of [first,second]){
      d.setUint32(segment.start+38,12,true);
      d.setUint16(segment.start+42,0,true);
      const mode=original.nodes.get(segment.offset).children.find(record=>record.type===0xad);
      expect(mode.size).toBe(41);
      d.setUint32(mode.start+29,0,true);
      d.setFloat32(mode.start+33,12,true);
      d.setUint32(mode.start+37,46,true);
    }
    const before=bytes.slice();
    expect(reader.extractAxisDiscontinuities(reader.parseOuter(bytes))?.x).toBeUndefined();
    const prefix='/payload/config/fontStyles/xTick/';
    const edits=[{path:prefix+'fontSize',baseline:'12pt',value:'16pt'},
      {path:prefix+'fontWeight',baseline:'400',value:'700'},{path:prefix+'fontStyle',baseline:'normal',value:'italic'}];
    const after=codec.patchAxisNumericFields(bytes,edits,{component:'scatter'}).after;
    const fields=reader.locateAxisTextStyleFields(reader.parseOuter(after),'x');
    expect(fields.fontSize.map(field=>field.value)).toEqual([16,16]);
    expect(fields.fontSizeSetting.map(field=>field.value)).toEqual([16,16]);
    expect(fields.fontWeight.map(field=>field.value)).toEqual([3,3]);
    expect(after.slice(third.start,third.start+third.size)).toEqual(before.slice(third.start,third.start+third.size));
    expect(bytes).toEqual(before);
    expect(reader.extractAxisDiscontinuities(reader.parseOuter(after))?.x).toBeUndefined();
  });

  privateWitnessTest(test, 'GRAPHITIX_PRISM_PONE_FIXTURE', 'file', PRIVATE_WITNESS_REASON)(
    'composes native split-axis custom label typography, color and geometry in the owned record transaction',async()=>{
      const JSZip=require('jszip'),pako=require('pako');
      global.pako=pako;
      const archive=await JSZip.loadAsync(fs.readFileSync(process.env.GRAPHITIX_PRISM_PONE_FIXTURE));
      const opts={component:'scatter',sourceFormat:'prism'};
      const prefix='/payload/config/fontStyles/xTick/';
      const field='/payload/config/axis/brokenAxis/x/segments';
      for(const id of ['DB6137D9-6BD6-4BAF-8E73-5BF6ABE33ADA','BBA5DE44-EEFF-4408-B70C-2E73C5EB0D64','B978A9E0-947E-48E4-9E59-440F569A17F6']){
        const bytes=await archive.file(`graphs/${id}/data.bin`).async('uint8array'),before=bytes.slice();
        const outer=reader.parseOuter(bytes),source=reader.locateAxisTextStyleFields(outer,'x');
        const old=codec.readNativeFieldBaseline(bytes,field,opts).value;
        const edits=[['fontSize','16pt'],['fontWeight','700'],['fontStyle','italic']].map(([name,value])=>{
          const path=prefix+name;
          return {path,value,baseline:codec.readAxisNumericBaseline(bytes,path,opts).value};
        });
        expect(source.labelStyles.length).toBeGreaterThan(1);
        const geometry={path:field,baseline:old,value:old.map((segment,index)=>({...segment,lengthWeight:index+1}))};
        const combined=codec.patchGraphGeometryFields(bytes,edits,[geometry],opts);
        expect(combined.after.length).toBeGreaterThan(bytes.length);
        const scalar=codec.patchAxisNumericFields(bytes,edits,opts).after;
        expect(codec.patchNativeFieldContracts(scalar,[geometry],opts).after).toEqual(combined.after);
        const after=reader.parseOuter(combined.after),located=reader.locateAxisTextStyleFields(after,'x');
        expect(located.labelStyles.map(t=>[t.objectId,t.value,t.fontSize,t.bold,t.italic]))
          .toEqual(source.labelStyles.map(t=>[t.objectId,t.value,16,true,true]));
        expect(located.fontSizeSetting.map(field=>field.value)).toEqual([16,16]);
        expect(located.fontWeight.map(field=>field.value)).toEqual([3,3]);
        const color=prefix+'fill',paint={path:color,baseline:codec.readGraphStyleBaseline(combined.after,color,opts).value,value:'#123456'};
        const painted=codec.patchGraphStyleFields(combined.after,[paint],opts).after;
        const final=reader.parseOuter(painted);
        const tree=reader.parsePropertyTree(pako.inflate(reader.extractZvalFrame(final).payload));
        const colors=reader.locateAxisTickTextColors(final,tree).x;
        expect(colors.mirrors.map(m=>m.color.hex)).toEqual(['#123456','#123456']);
        expect(colors.labelStyles.map(t=>t.effectiveRuns[0].color.hex)).toEqual(source.labelStyles.map(()=> '#123456'));
        expect(codec.patchGraphStyleFields(painted,[{...paint,baseline:paint.value}],opts).after).toEqual(painted);
        const replay=edits.map(edit=>({...edit,baseline:codec.readAxisNumericBaseline(painted,edit.path,opts).value}));
        expect(codec.patchAxisNumericFields(painted,replay,opts).after).toEqual(painted);
        expect(bytes).toEqual(before);
        // Unknown/duplicate mark owners must fail closed instead of changing
        // only a subset of the generated label objects.
        const bad=bytes.slice(),d=new DataView(bad.buffer,bad.byteOffset,bad.byteLength);
        const second=reader.axisSegmentsByRole(outer).get(1);
        const layouts=outer.nodes.get(second.offset).children.filter(r=>r.type===0xa2);
        d.setUint16(layouts[1].start+12,d.getUint16(layouts[0].start+12,true),true);
        expect(reader.locateAxisTextStyleFields(reader.parseOuter(bad),'x')).toBeNull();
        expect(()=>codec.patchAxisNumericFields(bad,edits,opts)).toThrow(/font-size authority/);
      }
    });

  test('rejects stale baselines, unsupported extent/mode, bad geometry, duplicates and unknown source profiles',()=>{
    const bytes=source(),old=baseline(bytes);
    expect(old).toHaveLength(2);
    expect(()=>patch(bytes,old,[{...old[0],lengthWeight:2},old[1]])).toThrow('baseline');
    for(const requested of [
      [old[0]],
      [{...old[0],end:old[1].start},old[1]],
      [{...old[0],tickStart:1},old[1]],
      [{...old[0],start:-10},old[1]],
      [{...old[0],gapAfterPx:10000},old[1]],
      [old[0],{...old[1],showRegularTicks:false}],
      [old[0],{...old[1],tickInterval:0}]
    ])expect(()=>patch(bytes,requested)).toThrow();
    expect(()=>codec.patchNativeFieldContracts(bytes,[{path:pathName,value:old},{path:pathName,value:old}],options)).toThrow();
    const legacy=witness('column_pzfx_pcf.bin',1).outer.bytes;
    expect(codec.readNativeFieldBaseline(legacy,pathName,options)).toEqual({found:false});
    expect(()=>codec.patchNativeFieldContracts(legacy,[{path:pathName,value:old}],options)).toThrow();
    const ordinary=new Uint8Array(fs.readFileSync(path.join(fixtures,'prism10_graph_data.bin')));
    expect(codec.readNativeFieldBaseline(ordinary,pathName,options)).toEqual({found:false});
  });
});
