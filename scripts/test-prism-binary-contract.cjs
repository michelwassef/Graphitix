'use strict';
// Independent, dependency-free binary regression gate. Run: node scripts/test-prism-binary-contract.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const prismBinary = require('../js/shared/prismBinary.js');
const fixture = file => fs.readFileSync(path.join(__dirname, '..', '__tests__', 'fixtures', 'prism-binary', file));
const inflate = (payload, limit) => zlib.inflateSync(payload, { maxOutputLength: limit });
const clone = value => Uint8Array.from(value);
const pzfxTemplate = file => {
  const xml = fs.readFileSync(path.join(__dirname, '..', '__tests__', 'fixtures', 'prism-binary', file), 'utf8');
  const match = xml.match(/<Template[^>]*>([\s\S]*?)<\/Template>/i);
  assert.ok(match, `PZFX template missing in ${file}`);
  return zlib.inflateSync(Buffer.from(match[1].replace(/\s/g, ''), 'base64'));
};
const record = (type, payload) => {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(type, 0);
  header.writeUInt32LE(payload.length, 2);
  return Buffer.concat([header, payload]);
};
const directoryFixture = (entries, graphReferences = []) => {
  const children = entries.map(entry => {
    const size = entry.size ?? (12 + 12 * entry.repeatCount);
    const payload = Buffer.alloc(size);
    payload.writeUInt32LE(entry.index >>> 0, 0);
    payload.writeUInt32LE(entry.id >>> 0, 4);
    payload.writeUInt32LE(entry.repeatCount >>> 0, 8);
    for(let offset = 12; offset + 12 <= size; offset += 12){
      payload.writeUInt32LE(entry.id >>> 0, offset);
    }
    return record(0x000D, payload);
  });
  const section = Buffer.alloc(2);
  section.writeUInt16LE(7, 0);
  const graph = [];
  if(graphReferences.length){
    const inputs = Buffer.alloc(2 + graphReferences.length * 12);
    inputs.writeUInt16LE(graphReferences.length, 0);
    graphReferences.forEach((id, index) => inputs.writeUInt32LE(id >>> 0, 2 + index * 12));
    graph.push(record(0x8012, Buffer.alloc(2)), record(0x0016, inputs), Buffer.from([0x12, 0x40]));
  }
  return Buffer.concat([
    Buffer.from('PCFFGRA4', 'ascii'), record(0x8001, Buffer.alloc(0)), record(0x8008, section), ...children,
    Buffer.from([0x08, 0x40]), ...graph, Buffer.from([0x01, 0x40])
  ]);
};
let passed = 0;
async function test(name, callback){
  try{
    await callback();
    passed += 1;
    console.log('PASS', name);
  }catch(error){
    console.error('FAIL', name);
    throw error;
  }
}
(async()=>{
  const modern = fixture('prism10_graph_data.bin');
  const narrow = fixture('prism10_axis_thickness_graph_data.bin');
  const legacy = fixture('column_pzfx_pcf.bin');
  await test('modern Prism record framing 314', () => {
    const parsed = prismBinary.parseOuter(modern);
    assert.equal(parsed.records.length, 314);
    assert.equal(parsed.legacyUnclosed8003, false);
    const end = parsed.records.at(-1);
    assert.equal(end.start + end.size, modern.length);
  });
  await test('legacy PZFX known close-of-ancestor convention 375', () => {
    const parsed = prismBinary.parseOuter(legacy);
    assert.equal(parsed.records.length, 375);
    assert.equal(parsed.legacyUnclosed8003, true);
  });
  await test('variable PZFX directory records resolve their native source table', async () => {
    for(const [file, expectedGraphs] of [
      ['v10/controlled/grouped-individual-2-bar-upper.pzfx', 1],
      ['v10/controlled/C&RwKingFisher_Fig2-individual.pzfx', 2]
    ]){
      const graphs = await prismBinary.inspectAll(pzfxTemplate(file), inflate);
      assert.equal(graphs.length, expectedGraphs, file);
      assert.ok(graphs.every(graph => graph.sourceAssociation?.status === 'matched'), file);
    }
  });
  await test('bounded variable PZFX directory grammar rejects malformed records', () => {
    const valid = prismBinary.tableDirectory(prismBinary.parseOuter(directoryFixture([
      { index: 0, id: 101, repeatCount: 1 },
      { index: 1, id: 102, repeatCount: 2 },
      { index: 2, id: 103, repeatCount: 3 },
      { index: 3, id: 104, repeatCount: 4 }
    ])))[0];
    assert.equal(valid.directoryStatus, 'valid');
    assert.deepEqual(valid.dataSets, [101, 102, 103, 104]);
    assert.deepEqual(valid.dataSetSlots, [0, 1, 2, 3]);
    assert.deepEqual(valid.directoryColumns.map(column => column.repeatCount), [1, 2, 3, 4]);
    for(const entry of [
      { index: 0, id: 101, repeatCount: 0 },
      { index: 0, id: 101, repeatCount: 2, size: 35 },
      { index: 0, id: 101, repeatCount: 2, size: 48 },
      { index: 1, id: 101, repeatCount: 1 }
    ]){
      const table = prismBinary.tableDirectory(prismBinary.parseOuter(directoryFixture([
        { index: 0, id: 101, repeatCount: 1 }, entry
      ])))[0];
      assert.equal(table.directoryStatus, 'invalid');
      assert.deepEqual(table.dataSets, []);
      assert.deepEqual(table.dataSetSlots, []);
    }
    assert.throws(() => prismBinary.parseOuter(directoryFixture([
      { index: 0, id: 101, repeatCount: 1 }
    ]).subarray(0, -1)), /Truncated|Unclosed/);
  });
  await test('vacant Prism directory slots do not mask live source associations', () => {
    const vacant = 0xFFFFFFFF;
    const oneLive = prismBinary.tableDirectory(prismBinary.parseOuter(directoryFixture([
      { index: 0, id: vacant, repeatCount: 1 },
      { index: 1, id: vacant, repeatCount: 1 },
      { index: 2, id: 17, repeatCount: 1 }
    ])))[0];
    assert.equal(oneLive.directoryStatus, 'valid');
    assert.deepEqual(oneLive.directoryColumns.map(column => column.id), [vacant, vacant, 17]);
    assert.deepEqual(oneLive.dataSets, [17]);
    assert.deepEqual(oneLive.dataSetSlots, [2]);
    const interspersed = prismBinary.tableDirectory(prismBinary.parseOuter(directoryFixture([
      { index: 0, id: 13, repeatCount: 1 },
      { index: 1, id: vacant, repeatCount: 1 },
      { index: 2, id: 14, repeatCount: 1 },
      { index: 3, id: vacant, repeatCount: 1 },
      { index: 4, id: 15, repeatCount: 1 }
    ])))[0];
    assert.equal(interspersed.directoryStatus, 'valid');
    assert.deepEqual(interspersed.dataSets, [13, 14, 15]);
    assert.deepEqual(interspersed.dataSetSlots, [0, 2, 4]);
    for(const entries of [
      [{ index: 0, id: vacant, repeatCount: 1 }, { index: 1, id: vacant, repeatCount: 1 }],
      [{ index: 0, id: vacant, repeatCount: 1 }, { index: 1, id: 17, repeatCount: 1 },
        { index: 2, id: vacant, repeatCount: 1 }, { index: 3, id: 17, repeatCount: 1 }],
      [{ index: 0, id: vacant, repeatCount: 1 }, { index: 2, id: 17, repeatCount: 1 }]
    ]){
      const invalid = prismBinary.tableDirectory(prismBinary.parseOuter(directoryFixture(entries)))[0];
      assert.equal(invalid.directoryStatus, 'invalid');
      assert.deepEqual(invalid.dataSets, []);
      assert.deepEqual(invalid.dataSetSlots, []);
    }
  });
  await test('graph source associations address physical Y slots, not compact live-ID positions', async () => {
    const vacant = 0xFFFFFFFF;
    for(const [columns, references, expectedIndices] of [
      [[{ index: 0, id: vacant, repeatCount: 1 }, { index: 1, id: vacant, repeatCount: 1 },
        { index: 2, id: 17, repeatCount: 1 }], [17], [2]],
      [[{ index: 0, id: 13, repeatCount: 1 }, { index: 1, id: vacant, repeatCount: 1 },
        { index: 2, id: 14, repeatCount: 1 }, { index: 3, id: vacant, repeatCount: 1 },
        { index: 4, id: 15, repeatCount: 1 }], [15, 13], [4, 0]],
      [[{ index: 0, id: 13, repeatCount: 1 }, { index: 1, id: 14, repeatCount: 1 }],
        [14, 13], [1, 0]]
    ]){
      const info = await prismBinary.inspect(directoryFixture(columns, references), null);
      assert.equal(info.sourceAssociation.status, 'matched');
      assert.equal(info.sourceAssociation.tableId, 'Table7');
      assert.deepEqual(info.sourceAssociation.columnIndices, expectedIndices);
    }
  });
  await test('Prism exact duplicated axis limits', () => {
    assert.deepEqual(prismBinary.extractAxes(prismBinary.parseOuter(modern)), {
      x: { min: 1, max: 3 }, primaryY: { min: 0, max: 10 }, secondaryY: { min: 0, max: 150 }
    });
  });
  await test('Prism 6 exact duplicated axis limits', () => {
    assert.deepEqual(prismBinary.extractAxes(prismBinary.parseOuter(legacy)), {
      x: { min: 1, max: 2 }, primaryY: { min: 0, max: 150 }, secondaryY: { min: 0, max: 100 }
    });
  });
  await test('text objects and text sizes come from records', () => {
    const values = prismBinary.extractTexts(prismBinary.parseOuter(modern));
    assert.deepEqual(values.labels, {
      title: 'Individual values', xLabel: 'my different experimental conditions', yLabel: 'signal intensity'
    });
    assert.deepEqual(values.texts.map(v => v.fontSize), [14,12,12,12]);
    assert.deepEqual(values.texts.map(v => v.rotation), [null,null,90,270]);
  });
  await test('custom secondary-axis title remains identifiable by rotation', () => {
    const a=clone(modern);
    const last=prismBinary.parseOuter(a).records.filter(r=>r.type===0x002C).at(-1);
    assert.equal(last.size,7);
    a.set(Buffer.from('Y1Label','ascii'),last.start);
    const labels=prismBinary.extractTexts(prismBinary.parseOuter(a)).labels;
    assert.equal(labels.title,'Individual values');
    assert.equal(labels.yLabel,'signal intensity');
  });
  await test('Prism 1252 text labels are decoded from explicit style metadata', () => {
    const a=clone(modern);
    const label=prismBinary.parseOuter(a).records.find(r=>r.type===0x002C);
    a[label.start]=0xE9; // cp1252 é replaces one byte, preserving framing.
    const parsed=prismBinary.extractTexts(prismBinary.parseOuter(a));
    assert.ok(parsed.labels.title.startsWith('é'));
  });
  await test('legacy text objects decoded without scanning raw strings', () => {
    const values = prismBinary.extractTexts(prismBinary.parseOuter(legacy));
    assert.deepEqual(values.labels, { title: 'Data 1', xLabel: 'XTitle', yLabel: 'YTitle' });
  });
  await test('inner Zval frame exact', () => {
    const outer = prismBinary.parseOuter(modern);
    const frame = prismBinary.extractZvalFrame(outer);
    assert.equal(frame.expanded, 5959);
    assert.equal(frame.payload.length, 510);
  });
  await test('typed inner tree reads real named colors', () => {
    const outer = prismBinary.parseOuter(modern);
    const frame = prismBinary.extractZvalFrame(outer);
    const tree = prismBinary.parsePropertyTree(inflate(frame.payload, frame.expanded));
    const colors = prismBinary.colorsFromTree(tree);
    assert.equal(colors.rawNamedColors.length, 84);
    assert.ok(colors.rawNamedColors.some(c => c.key === 'PCFF_Graph::bkgndcolor'));
    assert.equal(colors.fontColor, '#000000');
  });
  await test('mixed per-axis colors are not collapsed into a guessed global color', () => {
    const frame=prismBinary.extractZvalFrame(prismBinary.parseOuter(modern));
    const tree=prismBinary.parsePropertyTree(inflate(frame.payload,frame.expanded));
    let altered=false;
    function visit(node){
      if(node instanceof Map){
        for(const [k,v] of node){
          if(!altered && k==='IPGAxSeg::textcolor' && v?.bytes?.length===4){
            v.bytes=Uint8Array.of(128,128,128,255);altered=true;
          }else visit(v);
        }
      }else if(Array.isArray(node))node.forEach(visit);
    }
    visit(tree);
    assert.equal(altered,true);
    const colors=prismBinary.colorsFromTree(tree);
    assert.equal(colors.fontColor,'');
    assert.equal(colors.axisColor,'#000000');
  });
  await test('full semantic inspection works for legacy and modern', async()=>{
    for(const b of [modern,narrow,legacy]){
      const result = await prismBinary.inspect(b, inflate);
      assert.equal(result.recordCount, b === legacy ? 375 : 314);
      assert.equal(result.textObjects.length, 4);
      assert.ok(result.axes);
    }
  });
  await test('binary metadata remains independent per call and per specimen', async()=>{
    const first = await prismBinary.inspect(modern,inflate);
    const second = await prismBinary.inspect(narrow,inflate);
    first.textObjects[0].value = 'changed by another tab';
    assert.equal(second.textObjects[0].value,'Individual values');
    assert.notEqual(first.textObjects,second.textObjects);
    assert.notEqual(first.axes,second.axes);
  });
  await test('unrelated payloads are not treated as graph binaries', async()=>{
    assert.equal(prismBinary.parseOuter(new Uint8Array([1,2,3,4])),null);
    assert.equal(await prismBinary.inspect(new Uint8Array([1,2,3,4]),inflate),null);
  });
  await test('truncated or overstated outer record length fails closed',()=>{
    const a=clone(modern); a[12]=0xFF; a[13]=0xFF; a[14]=0xFF; a[15]=0x7F;
    assert.throws(()=>prismBinary.parseOuter(a),/extends beyond/);
    assert.throws(()=>prismBinary.parseOuter(modern.subarray(0,999)),/beyond|Truncated|Unclosed/);
  });
  await test('invalid trailing closing tag fails closed',()=>{
    const a=clone(modern);a[a.length-1]=0x12;
    assert.throws(()=>prismBinary.parseOuter(a),/Unbalanced|Unclosed|Truncated/);
  });
  await test('disagreement between duplicated axis ranges is not accepted',()=>{
    const a=clone(modern);const parsed=prismBinary.parseOuter(a);
    const first=parsed.records.find(r=>r.type===0x0017);
    a[first.start+16]=0x20;
    assert.equal(prismBinary.extractAxes(prismBinary.parseOuter(a)),null);
  });
  await test('corrupted inner frame is not interpreted as a property dictionary',()=>{
    const a=clone(modern);
    const r=prismBinary.parseOuter(a).records.find(r=>r.type===0x0852);
    a[r.start+12] ^= 0x10;
    // Framing stays valid; compression/integrity rejects when parsed.
    const frame=prismBinary.extractZvalFrame(prismBinary.parseOuter(a));
    if(frame){
      assert.throws(()=>prismBinary.parsePropertyTree(inflate(frame.payload,frame.expanded)));
    }
  });
  await test('corrupted record style does not generate fabricated labels',()=>{
    const a=clone(modern),r=prismBinary.parseOuter(a).records.find(r=>r.type===0x002D);
    a[r.start+2]=0xff;a[r.start+3]=0xff;
    const value=prismBinary.extractTexts(prismBinary.parseOuter(a));
    assert.equal(value.labels.title,'');
  });
  await test('no inflater means no color decoding, not guessed values', async()=>{
    const result=await prismBinary.inspect(modern,null);
    assert.equal(result.colors.fontColor,'');
    assert.deepEqual(result.axes.primaryY,{ min:0,max:10 });
  });
  await test('inflater output length mismatch is rejected',async()=>{
    await assert.rejects(()=>prismBinary.inspect(modern,async()=>new Uint8Array(3)),/size differs/);
  });
  await test('graph selection refuses ambiguity, partial coverage, or foreign datasets', () => {
    const table={dataSets:['A1','A2'],xDataSet:'X1',rowTitlesDataSet:'R1'};
    const exclusive={id:'G1',inputDataSets:['A1','A2','X1']};
    const second={id:'G2',inputDataSets:['A1','A2']};
    const partial={id:'P',inputDataSets:['A1']};
    const foreign={id:'F',inputDataSets:['A1','A2','OTHER']};
    assert.equal(prismBinary.selectGraphForTable(table,[exclusive]),exclusive);
    assert.equal(prismBinary.selectGraphForTable(table,[exclusive,second]),null);
    assert.equal(prismBinary.selectGraphForTable(table,[exclusive,partial]),null);
    assert.equal(prismBinary.selectGraphForTable(table,[foreign]),null);
    assert.equal(prismBinary.selectGraphForTable(table,[partial]),null);
    assert.equal(prismBinary.selectGraphForTable(table,[exclusive,foreign]),null);
    assert.equal(prismBinary.selectGraphForTable(table,[exclusive,second],'G2'),second);
    assert.equal(prismBinary.selectGraphForTable(table,[exclusive,foreign],'F'),null);
    assert.equal(prismBinary.selectGraphForTable(table,[exclusive,second],'NONEXISTENT'),null);
    assert.equal(prismBinary.selectGraphForTable({dataSets:[]},[exclusive]),null);
  });
  await test('unsupported explicit Prism text code page is not guessed as UTF-8',()=>{
    const a=clone(modern);
    const style=prismBinary.parseOuter(a).records.find(r=>r.type===0x002D);
    let found=false;
    for(let i=style.start+8;i<style.start+style.size;i+=6){
      const key=a[i]|a[i+1]<<8;
      if(key===10){a[i+2]=0xE3;a[i+3]=0x04;found=true;break;} // 1251 (Cyrillic)
    }
    assert.ok(found);
    const texts=prismBinary.extractTexts(prismBinary.parseOuter(a));
    assert.equal(texts.texts.length,3);
    assert.equal(texts.labels.title,'');
  });
  await test('malformed present Zval record rejects partial graph metadata',async()=>{
    const a=clone(modern);
    const rec=prismBinary.parseOuter(a).records.find(r=>r.type===0x0852);
    a[rec.start+rec.size-1] ^= 1; // break final 'Zend', leave outer length valid
    assert.ok(prismBinary.parseOuter(a));
    await assert.rejects(()=>prismBinary.inspect(a,inflate),/Invalid Prism Zval record/);
  });
  await test('range activation follows settings authority rather than a stale summary',async()=>{
    for(const [summaryManual,settingsManual] of [[false,false],[true,false],[false,true],[true,true]]){
      const raw=clone(modern),outer=prismBinary.parseOuter(raw),view=new DataView(raw.buffer);
      const summaries=outer.records.filter(record=>record.type===0x0017&&record.size===60);
      const settings=outer.records.filter(record=>record.type===0x00A5&&record.size===68);
      view.setUint16(summaries[1].start+40,summaryManual?12:0,true);
      view.setUint16(settings[1].start+4,settingsManual?12:0,true);
      const info=await prismBinary.inspect(raw,inflate);
      assert.equal(info.axisRanges.primaryY.manual,settingsManual);
      assert.equal(info.axisSemantics.primaryY.rangeModeSource.controlBitsAgree,summaryManual===settingsManual);
      assert.equal(info.fieldOrigins.axes.primaryY.range.mode.primary.recordType,'0x00a5');
      assert.equal(info.fieldOrigins.axes.primaryY.range.mode.legacyMirror.recordType,'0x0017');
    }
  });
  await test('font tables preserve native identifiers and resolve rich-text references',()=>{
    const a=Buffer.from('Arial'),b=Buffer.from('Fønt');
    const font=(id,offset,length)=>{const bytes=Buffer.alloc(44);bytes.writeUInt32LE(id,0);bytes.writeUInt32LE(offset,8);bytes.writeUInt32LE(length,12);return {descriptorBytes:bytes};};
    const raw=prismBinary.serializeFontTable({profile:'pcff-font-table-32-44',stringBytes:Buffer.concat([a,b]),
      fonts:[font(42,0,a.length),font(7,a.length,b.length)]});
    const table=prismBinary.parseFontTable(raw);
    assert.deepEqual(Buffer.from(prismBinary.serializeFontTable(table)),Buffer.from(raw));
    assert.equal(table.fonts[1].name,'Fønt');
    const refs=prismBinary.resolveTextFontReferences([{objectId:1,role:'title',runs:[
      {start:0,properties:{0:42}},{start:3,properties:{}},{start:5,properties:{0:7}}
    ]}],table.fonts);
    assert.deepEqual(refs[0].runs.map(run=>run.family),['Arial','Arial','Fønt']);
    assert.equal(refs[0].runs[1].referenceMode,'inherited-run');
    const corrupt=Buffer.from(raw);corrupt.writeUInt32LE(99999,corrupt.readUInt32LE(24)+8);
    assert.throws(()=>prismBinary.parseFontTable(corrupt),/font-name/);
    const payload=Buffer.alloc(66);payload.writeUInt32LE(73);payload.write('Verdana',6,'ascii');
    const template=Buffer.concat([Buffer.from('PCFFGRA4'),record(0x8006,Buffer.alloc(2)),record(7,payload),Buffer.from([6,0x40])]);
    const fonts=prismBinary.templateFontDirectory(prismBinary.parseOuter(template));
    assert.equal(fonts[0].id,73);assert.equal(fonts[0].name,'Verdana');
    assert.equal(prismBinary.resolveTextFontReferences([{runs:[{start:0,properties:{}}]}],fonts)[0].runs[0].family,null);
    const binary=prismBinary.parseOuter(modern),axisRefs=prismBinary.extractAxisFontReferences(binary,[]);
    assert.equal(axisRefs.length,3);
    for(const ref of axisRefs){
      assert.equal(new DataView(modern.buffer,modern.byteOffset,modern.byteLength).getUint32(ref.payloadOffset,true),ref.fontId);
      assert.equal(ref.family,null);
      assert.equal(ref.status,'unresolved-font-reference');
    }
  });
  await test('record inverse preserves modern, legacy and unknown record payloads',()=>{
    for(const input of [modern,legacy])assert.deepEqual(Buffer.from(prismBinary.serializeOuter(prismBinary.parseOuter(input))),input);
    const unknown=Buffer.concat([Buffer.from('PCFFGRA4'),record(0x1fff,Buffer.from([3,4,5]))]);
    assert.deepEqual(Buffer.from(prismBinary.serializeOuter(prismBinary.parseOuter(unknown))),unknown);
    const invalid=prismBinary.parseOuter(unknown);invalid.records[0].size=99999;
    assert.throws(()=>prismBinary.serializeOuter(invalid),/span/);
  });
  await test('named property inverse preserves arrays, unknown types and exact colors',()=>{
    const original=new Map([
      ['a/b~c',[new Map([['PCFF_Plot::fillcolor_p6',{type:1,bytes:Uint8Array.of(17,34,51,64)}]])]],
      ['future',{type:77,bytes:Uint8Array.of(0,255,1)}]
    ]);
    const encoded=prismBinary.serializePropertyTree(original);
    const decoded=prismBinary.parsePropertyTree(encoded);
    assert.deepEqual(prismBinary.serializePropertyTree(decoded),encoded);
    const fields=prismBinary.propertyTreeFields(decoded);
    assert.equal(fields[0].path,'/a~1b~0c/0/PCFF_Plot::fillcolor_p6');
    assert.equal(fields[0].storageType,'rgba8');
    assert.equal(fields[0].storedValue.hex,'#11223340');
    assert.equal(fields[0].storedValue.opacity,64/255);
    assert.equal(fields[0].effectiveValue,null);
    assert.equal(fields[1].storageType,'opaque');
    assert.equal(fields[1].rawHex,'00ff01');
    assert.equal(fields[1].storedValue,null);
    assert.throws(()=>prismBinary.serializePropertyTree({type:5,bytes:new Uint8Array()}));
    const cyclic=new Map();cyclic.set('self',cyclic);
    assert.throws(()=>prismBinary.serializePropertyTree(cyclic),/bounds/);
  });
  await test('rich text style inverse preserves property order, unknown values and run boundaries',()=>{
    for(const input of [modern,legacy]){
      for(const record of prismBinary.parseOuter(input).records.filter(record=>[0x2d,0x102d].includes(record.type))){
        const parsed=prismBinary.parseTextStyle(input,record);assert.ok(parsed);
        assert.deepEqual(Buffer.from(prismBinary.serializeTextStyle(parsed)),input.subarray(record.start,record.start+record.size));
      }
    }
    const style={runs:[{start:0,properties:new Map([[9,12500],[1,12],[65535,0xffffffff]])},
      {start:3,properties:new Map([[2,3]])}]};
    const bytes=prismBinary.serializeTextStyle(style),record={type:0x2d,start:0,size:bytes.length};
    assert.deepEqual(prismBinary.parseTextStyle(bytes,record),style);
    assert.equal(prismBinary.parseTextStyle(bytes,{...record,size:bytes.length+1}),null);
    assert.equal(prismBinary.parseTextStyle(bytes,{...record,size:bytes.length-1}),null);
    assert.throws(()=>prismBinary.serializeTextStyle({runs:[style.runs[1]]}));
    assert.throws(()=>prismBinary.serializeTextStyle({runs:[style.runs[0],style.runs[0]]}));
  });
  await test('native named-property tree has a byte-identical inverse',()=>{
    const frame=prismBinary.extractZvalFrame(prismBinary.parseOuter(modern));
    const bytes=inflate(frame.payload,frame.expanded);
    const tree=prismBinary.parsePropertyTree(bytes);
    assert.deepEqual(Buffer.from(prismBinary.serializePropertyTree(tree)),bytes);
    const fields=prismBinary.propertyTreeFields(tree);
    assert.ok(fields.some(field=>field.storageType==='rgba8'));
    assert.ok(fields.every(field=>field.nativeType===1&&field.byteLength===4));
    assert.equal(fields.find(field=>field.path==='/PCFF_GridLine_Array/0').storageType,'rgba8');
  });
  console.log(`Prism binary contract: ${passed} tests passed.`);
})().catch(error=>{console.error(error);process.exitCode=1});
