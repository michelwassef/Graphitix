const fs=require('node:fs/promises');
const path=require('node:path');
const JSZip=require('../../libs/jszip.min.js');
const binary=require('../../js/shared/prismBinary.js');
const pako=require('pako');
global.pako=global.pako||pako;
require('../../js/shared/prismCapabilities.js');
const codec=require('../../js/shared/prismCodec.js');
const { privateWitnessTest }=require('../../test-support/privateWitness');

const PRIVATE_WITNESS_REASON='[skip-policy issue=GTX-053 owner=test-infrastructure expires=2027-03-31 gate=private-native-fixture-provisioning] Private native file unavailable.';
const RECORD_BOUNDARY_FIXTURE=path.join(__dirname,'../fixtures/prism-binary/v10/controlled/scatter-graph.prism');
const RECORD_BOUNDARY_FIXTURE_KEY='GRAPHITIX_PRISM_RECORD_BOUNDARY_FIXTURE';
if(!process.env[RECORD_BOUNDARY_FIXTURE_KEY]&&require('node:fs').existsSync(RECORD_BOUNDARY_FIXTURE)){
  process.env[RECORD_BOUNDARY_FIXTURE_KEY]=RECORD_BOUNDARY_FIXTURE;
}
const privateRecordBoundaryTest=privateWitnessTest(test,RECORD_BOUNDARY_FIXTURE_KEY,'file',PRIVATE_WITNESS_REASON);

privateWitnessTest(test, 'GRAPHITIX_PRISM_GROUPED_REDUCTION_FIXTURE', 'file',
  '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2027-03-31 gate=private-native-fixture-provisioning] Private grouped Heatmap witness unavailable.')(
  'native perceptual palette selector is authoritative only with coherent object ownership', async()=>{
    const zip=await JSZip.loadAsync(await fs.readFile(process.env.GRAPHITIX_PRISM_GROUPED_REDUCTION_FIXTURE));
    const members=Object.keys(zip.files).filter(name=>/^graphs\/[^/]+\/data\.bin$/.test(name));
    const graphs=await Promise.all(members.map(async name=>binary.parseOuter(await zip.file(name).async('uint8array'))));
    const heatmaps=graphs.filter(outer=>outer.records.some(record=>record.type===0x80f4));
    expect(heatmaps).toHaveLength(2);
    const read=outer=>binary.extractGraphFamilyEvidence(outer).evidence.heatmapPreset;
    expect(heatmaps.map(read).map(preset=>preset?.preset).sort()).toEqual(['magma','viridis']);
    for(const graph of heatmaps){
      const owner=graph.records.find(record=>record.type===0x80f4);
      const descriptor=graph.records.find(record=>record.type===0xf5);
      for(const wrongOwner of [1,2,4,5]){
        const outer=binary.parseOuter(new Uint8Array(graph.bytes));
        const data=new DataView(outer.bytes.buffer,outer.bytes.byteOffset,outer.bytes.byteLength);
        // Desktop probes retain the palette selector but render the fallback
        // rainbow when these references no longer resolve to the graph objects.
        data.setUint32(owner.start+4,wrongOwner,true);
        data.setUint32(descriptor.start+8,wrongOwner,true);
        expect(read(outer)).toBeNull();
      }
      const outer=binary.parseOuter(new Uint8Array(graph.bytes));
      new DataView(outer.bytes.buffer,outer.bytes.byteOffset,outer.bytes.byteLength).setUint32(descriptor.start+8,1,true);
      expect(read(outer)).toBeNull();
    }
  });

async function originalGraph(){
  const zip=await JSZip.loadAsync(await fs.readFile(path.join(__dirname,
    '../fixtures/prism-binary/v10/controlled/scatter-graph.prism')));
  const member=Object.keys(zip.files).find(name=>/^graphs\/[^/]+\/data\.bin$/.test(name));
  return binary.parseOuter(await zip.file(member).async('uint8array'));
}

privateRecordBoundaryTest.each([177,249])('short %i-byte style never reads marker size from the following record',async size=>{
  const outer=await originalGraph();
  const records=outer.records.filter(record=>record.type===0x009c&&record.size>=293);
  expect(records.length).toBeGreaterThan(0);
  const bytes=new Uint8Array(outer.bytes.length+160);
  bytes.set(outer.bytes);
  const poison=new DataView(bytes.buffer);
  // A positive explicit-looking value belongs to the unrelated following
  // record, not to the short style. Build a structurally valid stream.
  poison.setFloat32(outer.bytes.length+289-size-6,23.5,true);
  const shortened=outer.records.flatMap(record=>{
    if(!records.includes(record))return [record];
    bytes[record.start+81]=4;
    return [{...record,size},{type:0x00fe,start:outer.bytes.length,size:160}];
  });
  const parsed=binary.parseOuter(binary.serializeOuter({bytes,records:shortened}));
  const styles=binary.extractSeriesStyles(parsed,null);
  expect(styles).toHaveLength(records.length);
  expect(styles.every(style=>style.symbolSize===4)).toBe(true);
  // A short profile must not acquire the extended write-field contract.
  expect(binary.locateSeriesStyleFields(parsed)).toBeNull();
});

privateRecordBoundaryTest('extended marker-size reader and writer locator agree on the explicit value and compact fallback',async()=>{
  const outer=await originalGraph(),view=new DataView(outer.bytes.buffer,outer.bytes.byteOffset,outer.bytes.byteLength);
  const records=outer.records.filter(record=>record.type===0x009c&&record.size>=293);
  expect(records.length).toBeGreaterThan(0);
  for(const record of records){
    outer.bytes[record.start+81]=4;
    view.setFloat32(record.start+289,6.5,true);
  }
  const styles=binary.extractSeriesStyles(outer,null),fields=binary.locateSeriesStyleFields(outer);
  expect(styles.every(style=>style.symbolSize===6.5)).toBe(true);
  for(const style of styles)expect(fields[style.dataSetIndex].effectiveSymbolSize.value).toBe(style.symbolSize);
  for(const record of records)view.setFloat32(record.start+289,-3,true);
  expect(binary.extractSeriesStyles(outer,null).every(style=>style.symbolSize===4)).toBe(true);
  expect(Object.values(binary.locateSeriesStyleFields(outer)).every(field=>field.effectiveSymbolSize.value===4)).toBe(true);
});


privateRecordBoundaryTest('legacy axis tick record cannot expose extended writable fields',async()=>{
  const outer=await originalGraph();
  const baseline=binary.locateAxisNumericFields(outer);
  expect(baseline.x.tickLength.stored).toBeDefined();
  expect(baseline.y.tickLength.stored).toBeDefined();
  const records=outer.records.map(record=>record.type===0x0022&&record.size===20
    ? {...record,size:12} : record);
  const shortened=binary.parseOuter(binary.serializeOuter({bytes:outer.bytes,records}));
  const located=binary.locateAxisNumericFields(shortened);
  expect(located.x.tickLength).toBeNull();
  expect(located.y.tickLength).toBeNull();
  expect(located.x.geometry.value).toBe(baseline.x.geometry.value);
  expect(located.y.geometry.value).toBe(baseline.y.geometry.value);
  expect(binary.extractAxisTickLengths(shortened)).toBeNull();
  require('../../js/shared/prismCapabilities.js');
  const codec=require('../../js/shared/prismCodec.js');
  const options={component:'scatter',sourceFormat:'pzfx'};
  for(const axis of ['x','y']){
    const field='/payload/config/axis/majorTickLength/'+axis;
    expect(codec.readAxisNumericBaseline(binary.serializeOuter(shortened),field,options)).toEqual({found:false});
  }
});

privateRecordBoundaryTest('legacy XY grid color inverse preserves the matched Prism graph fields',async()=>{
  const root=path.join(__dirname,'../fixtures/prism-binary/v10/summary');
  const prismZip=await JSZip.loadAsync(await fs.readFile(path.join(root,'XY-summary-baseline.prism')));
  const prismDocument=JSON.parse(await prismZip.file('document.json').async('string'));
  const prismGraphs=await Promise.all(prismDocument.sheets.graphs.map(id=>
    prismZip.file(`graphs/${id}/data.bin`).async('uint8array')));
  const pzfxXml=await fs.readFile(path.join(root,'XY-summary-baseline.pzfx'),'utf8');
  const encodedTemplate=pzfxXml.match(/<Template(?:\s[^>]*)?>([\s\S]*?)<\/Template>/)?.[1];
  expect(encodedTemplate).toBeTruthy();
  const template=pako.inflate(Buffer.from(encodedTemplate.replace(/\s/g,''),'base64'));
  const pzfxGraphs=binary.extractTemplateGraphs(template).map(graph=>graph.bytes);
  expect(pzfxGraphs).toHaveLength(2);
  const pathName='/payload/config/gridStyle/color';
  const options={component:'scatter',tableFormat:'xy',sourceFormat:'pzfx'};
  const inspectColor=bytes=>{
    const outer=binary.parseOuter(bytes),frame=binary.extractZvalFrame(outer);
    const tree=binary.parsePropertyTree(pako.inflate(frame.payload));
    return {outer,tree,colors:binary.extractAxisFrameGrid(outer,tree).gridColors};
  };
  const prismColors=prismGraphs.map(inspectColor).map(item=>item.colors);
  for(let graphIndex=0;graphIndex<pzfxGraphs.length;graphIndex+=1){
    const before=inspectColor(pzfxGraphs[graphIndex]);
    expect(before.colors).toEqual(prismColors[graphIndex]);
    expect(codec.readGraphStyleBaseline(pzfxGraphs[graphIndex],pathName,options))
      .toEqual({found:true,value:'#000000'});
    const gridRecordBytes=before.outer.records.filter(record=>record.type===0x00a4)
      .map(record=>Array.from(before.outer.bytes.subarray(record.start,record.start+record.size)));
    const patched=codec.patchGraphStyleFields(pzfxGraphs[graphIndex],[{
      path:pathName,baseline:'#000000',value:'#123456'
    }],options).after;
    const after=inspectColor(patched);
    expect(after.colors.x.rgba).toEqual([18,52,86,16]);
    expect(after.colors.y.rgba).toEqual([18,52,86,16]);
    expect(after.outer.records.filter(record=>record.type===0x00a4)
      .map(record=>Array.from(after.outer.bytes.subarray(record.start,record.start+record.size))))
      .toEqual(gridRecordBytes.map(bytes=>bytes.map((value,index)=>index>=12&&index<=14?[18,52,86][index-12]:value)));
    expect(codec.readGraphStyleBaseline(patched,pathName,options)).toEqual({found:true,value:'#123456'});
    const visibility='/payload/config/axis/gridAxes/x';
    const visible=codec.patchAxisNumericFields(patched,[{path:visibility,baseline:false,value:true}],options).after;
    expect(binary.extractAxisFrameGrid(binary.parseOuter(visible)).gridAxes).toEqual({x:true,y:false});
    expect(codec.readAxisNumericBaseline(visible,visibility,options)).toEqual({found:true,value:true});
    const mismatched=patched.slice();
    const mirror=after.outer.records.find(record=>record.type===0x00a4);
    mismatched[mirror.start+12]^=1;
    expect(codec.readGraphStyleBaseline(mismatched,pathName,options)).toEqual({found:false});
  }
});
