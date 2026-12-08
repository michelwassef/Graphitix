'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const JSZip=require('../libs/jszip.min.js');
global.pako=require('../libs/pako.min.js');
require('../js/shared/prismCapabilities.js');
const binary=require('../js/shared/prismBinary.js');
require('../js/shared/prismCodec.js');
const codec=global.Shared.prismCodec;
const cases=[
  ['column','GRAPHITIX_PRISM_COLUMN_POINT_FIXTURE',
    ['EB986608-6FE6-4E16-BEDE-B86129444A5D','E0B5D430-B4DB-439E-898F-9C5F60E755F5'],
    ['E4455F2A-1C62-4296-A935-7D42E093BC8E']],
  ['grouped','GRAPHITIX_PRISM_GROUPED_POINT_FIXTURE',
    ['183620EC-C26A-4A53-964D-1618D7CBA9CD','D2A30AE6-75FB-4761-9543-0FB6D51143CF',
      '544A1195-4C9B-4812-B76A-E0527282DA51','FE8D4B0C-9237-445D-90B3-B09BAC697525'],
    ['3AFE9185-8632-416D-A9D7-EC820D33EF63','D8941807-95F0-4DEC-B93A-BED478853BC4']]
];
const colorPath='/payload/config/summaryStyles/0/color',widthPath='/payload/config/summaryStyles/0/thickness';
const inspect=bytes=>binary.inspect(bytes,data=>global.pako.inflate(data));
(async()=>{
  let count=0;
  for(const [tableFormat,key,ids,rejected] of cases){
    const fixture=process.env[key];
    if(!fixture){
      assert.notEqual(process.env.GRAPHITIX_REQUIRE_PRIVATE_WITNESSES,'1',key);
      console.log('SKIP private Point witness',key);continue;
    }
    const original=fs.readFileSync(fixture),zip=await JSZip.loadAsync(original,{checkCRC32:true});
    const options={component:'box',sourceFormat:'prism',graphType:'point',tableFormat};
    for(const id of rejected){
      const bytes=await zip.file('graphs/'+id+'/data.bin').async('uint8array');
      for(const field of [colorPath,widthPath])assert.equal(codec.readGraphStyleBaseline(bytes,field,options).found,false);
    }
    for(const id of ids){
      const member='graphs/'+id+'/data.bin',bytes=await zip.file(member).async('uint8array');
      const info=await inspect(bytes),before=info.seriesStyles.find(x=>x.dataSetIndex===0);
      assert.equal(info.columnGraphType,'point');
      const color=codec.readGraphStyleBaseline(bytes,colorPath,options),width=codec.readGraphStyleBaseline(bytes,widthPath,options);
      assert.equal(color.found,true);assert.equal(width.found,true);
      assert.equal(color.value.toLowerCase(),before.errorColor.hex.toLowerCase());
      const px=global.Shared.prismCapabilities.strokeWidthToCssPixels;
      assert.ok(Math.abs(width.value-px(before.errorBarThickness.points))<0.002);
      const requestedColor=color.value.toLowerCase()==='#c00000'?'#0070c0':'#c00000';
      const requestedPoints=Math.abs(before.errorBarThickness.points-2)<0.001?3:2;
      const edits=[{path:colorPath,baseline:color.value,value:requestedColor},
        {path:widthPath,baseline:width.value,value:px(requestedPoints)}];
      const patched=codec.patchGraphStyleFields(bytes,edits,options).after;
      const after=await inspect(patched),style=after.seriesStyles.find(x=>x.dataSetIndex===0);
      assert.equal(after.columnGraphType,'point');
      assert.equal(style.errorColor.hex.toLowerCase(),requestedColor);
      assert.ok(Math.abs(style.errorBarThickness.points-requestedPoints)<0.001);
      for(const field of ['symbolColor','symbolBorderColor','symbolBorderThickness','symbolSize','shape','lineColor','lineThickness']){
        assert.deepEqual(style[field],before[field],field+' must remain independent');
      }
      for(const other of info.seriesStyles.filter(x=>x.dataSetIndex!==0)){
        const actual=after.seriesStyles.find(x=>x.dataSetIndex===other.dataSetIndex);
        for(const field of ['errorColor','errorBarThickness','symbolColor','symbolBorderColor','lineColor']){
          assert.deepEqual(actual[field],other[field],field+' sibling changed');
        }
      }
      const replay=codec.patchGraphStyleFields(patched,edits.map(x=>({...x,baseline:x.value})),options).after;
      assert.deepEqual(Buffer.from(replay),Buffer.from(patched));
      zip.file(member,patched);count++;console.log('PASS Point uncertainty paint and width',tableFormat,id);
    }
    if(process.env.GRAPHITIX_POINT_STYLE_OUTPUT){
      fs.writeFileSync(path.join(process.env.GRAPHITIX_POINT_STYLE_OUTPUT,tableFormat+'-edited.prism'),await zip.generateAsync({type:'nodebuffer'}));
    }
    assert.deepEqual(fs.readFileSync(fixture),original);
  }
  if(process.env.GRAPHITIX_REQUIRE_PRIVATE_WITNESSES==='1')assert.equal(count,6);
  console.log('PASS categorical Point error style profiles',count);
})().catch(error=>{console.error(error);process.exitCode=1;});
