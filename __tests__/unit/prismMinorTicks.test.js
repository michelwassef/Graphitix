'use strict';
const fs=require('node:fs');
const path=require('node:path');
const reader=require('../../js/shared/prismBinary.js');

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
