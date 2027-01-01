'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const binary = require('../../js/shared/prismBinary.js');
const source = require('../../js/shared/prismSourceModel.js');
const { privateWitnessTest } = require('../../test-support/privateWitness');
const PRIVATE_WITNESS_REASON = '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2027-03-31 gate=private-native-fixture-provisioning] Private native file unavailable.';
const LINEAGE_FIXTURE = path.join(__dirname, '..', 'fixtures', 'prism-binary', 'v10', 'controlled', 'linear-replicates-individual-1715.pzfx');
const LINEAGE_FIXTURE_KEY = 'GRAPHITIX_PRISM_LEGACY_LINEAGE_FIXTURE';
if (!process.env[LINEAGE_FIXTURE_KEY] && fs.existsSync(LINEAGE_FIXTURE)) process.env[LINEAGE_FIXTURE_KEY] = LINEAGE_FIXTURE;

const u16 = n => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const words = (...values) => { const b = Buffer.alloc(4 * values.length); values.forEach((v,i) => b.writeUInt32LE(v,4*i)); return b; };
const record = (type, payload) => Buffer.concat([u16(type),words(payload.length),payload]);
const section = (type, payload, ...children) => Buffer.concat([record(type,payload),...children,u16(type & 0x3fff | 0x4000)]);
function table(id, dataset, origin, name, owner = id) {
  return section(0x8008,u16(id),
    record(9,Buffer.from(name+'\0')),
    record(13,words(0,dataset,1,0,0,0)),
    section(0x800f,words(dataset,0,1,origin,owner,...Array(10).fill(0))));
}
function fixture({ sourceDataset=10, mirror=sourceDataset, owner=2, result=2, recipeRecords=[],
  calculated=null }={}) {
  const sourceRecords=[record(0x3b,words(1,1)),
    record(0x3d,Buffer.concat([u16(1),words(sourceDataset,0,0)])),
    record(0xa0,words(2,1,mirror,...Array(7).fill(0)))];
  const outputs=record(0x3c,words(1,result));
  const tag=record(0x3a,words(0,0x10007,0x10000,65535));
  const options=Buffer.alloc(1352);
  const definitionInputs=calculated ? [record(0x3b,words(0)),record(0x3d,u16(0)),
    record(0xa0,words(2,calculated.count ?? 1)),tag,record(0x46,options)] : sourceRecords;
  const definition=section(0x8039,u16(7),
    outputs,...definitionInputs,...recipeRecords);
  const calculatedOptions=Buffer.from(options);
  if(calculated?.differentOptions) calculatedOptions[0]=1;
  const actual=calculated && section(0x80e1,u16(calculated.id ?? 7),...sourceRecords,tag,
    calculated.differentOutput ? record(0x3c,words(1,9)) : outputs,record(0x46,calculatedOptions));
  return binary.parseOuter(Buffer.concat([Buffer.from('PCFFGRA4'),
    section(0x8001,Buffer.alloc(0),
      table(1,sourceDataset,0xffffffff,'Source'),table(2,20,7,'Result',owner),definition,
      ...(actual ? (calculated.duplicate ? [actual,actual] : [actual]) : []))]));
}
const graph = (scope, lineage, ids) => ({
  sourceLocator: `pzfx-template:${scope}:graph:0`,
  legacyLineage:lineage, sourceReferences:{status:'valid',ids}
});
const build = infos => source.buildPzfxIndex({
  tableDescriptors:[{id:'Table1',title:'Source',dataSets:[{uid:'raw'}]}],
  templateInfos:infos
});
test('legacy lineage requires independent ownership, input and result references',()=>{
  const lineage=binary.extractLegacyAnalysisLineage(fixture());
  expect(lineage.analyses).toEqual([{id:7,title:'',sourceTableIds:['Table1'],inputDatasetIds:[10],resultTableIds:['Table2']}]);
  const index=build([graph(0,lineage,[20])]);
  const resolved=source.resolveGraphLineage(index,'pzfx-template:0:graph:0');
  expect(resolved).toMatchObject({status:'analysis-derived',sourceTableOwners:['Table1'],analysisUids:['pzfx-template:0:analysis:7']});
  expect(resolved.inputs[0].provenance).toBe('native-analysis-result-fen-chain');
  expect(source.dependencyImpact(index,{datasetIds:['raw']}).graphIds).toEqual(['pzfx-template:0:graph:0']);
  for(const options of [{mirror:99},{owner:3},{result:1}]){
    const invalid=binary.extractLegacyAnalysisLineage(fixture(options));
    expect(invalid.analyses).toEqual([]);
    expect(source.resolveGraphLineage(build([graph(0,invalid,[20])]),'pzfx-template:0:graph:0').status).toBe('unresolved');
  }
});
test('legacy calculated input records establish mixed graph lineage without an executable recipe',()=>{
  const lineage=binary.extractLegacyAnalysisLineage(fixture({calculated:{}}));
  expect(lineage.analyses).toEqual([{id:7,title:'',sourceTableIds:['Table1'],
    inputDatasetIds:[10],resultTableIds:['Table2']}]);
  const info=graph(0,lineage,[10,20]);
  expect(source.resolveGraphLineage(build([info]),info.sourceLocator)).toMatchObject({
    status:'mixed-source-derived',sourceTableOwners:['Table1'],analysisUids:['pzfx-template:0:analysis:7']});
  for(const options of [{calculated:{id:8}},{calculated:{count:2}},
    {calculated:{differentOutput:true}},{calculated:{differentOptions:true}},
    {calculated:{duplicate:true}},{calculated:{},mirror:99},{calculated:{},owner:3}]){
    const invalid=binary.extractLegacyAnalysisLineage(fixture(options));
    expect(invalid.analyses).toEqual([]);
    expect(source.resolveGraphLineage(build([{...info,legacyLineage:invalid}]),info.sourceLocator).status)
      .toBe('unresolved');
  }
});
test('legacy templates keep independent generated IDs and unresolved positions',()=>{
  const lineage=binary.extractLegacyAnalysisLineage(fixture());
  const index=build([graph(0,lineage,[20]),graph(1,lineage,[20,99])]);
  expect(source.resolveGraphLineage(index,'pzfx-template:0:graph:0').inputs[0].datasetUid).toBe('pzfx-template:0:dataset:20');
  const second=source.resolveGraphLineage(index,'pzfx-template:1:graph:0');
  expect(second.status).toBe('unresolved');
  expect(second.inputs.map(input=>input.datasetUid)).toEqual(['pzfx-template:1:dataset:20',null]);
  expect(index.analysesByUid.size).toBe(2);
});
test('conflicting graph source evidence cannot certify lineage',()=>{
  const lineage=binary.extractLegacyAnalysisLineage(fixture());
  const info={...graph(0,lineage,[20]),
    sourceAssociation:{status:'matched',tableId:'Table1',columnIndices:[0]}};
  const index=build([info]);
  expect(index.graphsByUidOrLocator.get(info.sourceLocator).inputConflict).toBe(true);
  expect(source.resolveGraphLineage(index,info.sourceLocator)).toMatchObject({
    status:'unresolved',diagnostics:[{code:'conflicting-native-dataset-references'}]
  });
});

test('legacy native plot proof uses template-scoped FEN identity for the same XML source',()=>{
  const first=binary.extractLegacyAnalysisLineage(fixture());
  const second=binary.extractLegacyAnalysisLineage(fixture({sourceDataset:12}));
  const index=build([graph(0,first,[10,20]),graph(1,second,[12,20])]);
  const plot=(id,i,fen)=>({plotObjectId:id,dataSetIndex:i,nativeDataSetId:fen,role:'dataset'});
  for(const [scope,fen] of [[0,10],[1,12]]){
    const id='pzfx-template:'+scope+':graph:0';
    const info={plotOccurrences:[plot(0,0,fen),plot(1,1,20)]};
    expect(source.resolveGraphPlotOccurrences(index,id,info)).toMatchObject({
      status:'complete',occurrences:[
        {status:'native-id-verified',datasetUid:'raw',nativeFenId:fen,sourceRole:'source'},
        {status:'native-id-verified',datasetUid:'pzfx-template:'+scope+':dataset:20',nativeFenId:20,sourceRole:'derived'}
      ]
    });
    expect(source.resolveGraphInputs(index,id).inputs[0].fenId).toBe(fen);
    const wrong={plotOccurrences:[plot(0,0,fen===10?12:10),plot(1,1,20)]};
    expect(source.resolveGraphPlotOccurrences(index,id,wrong)).toMatchObject({
      status:'partial',occurrences:[{status:'unresolved',datasetUid:null},{status:'native-id-verified'}]
    });
  }
  expect(index.datasetsByUid.get('raw').fenID).toBeNull();
  const fallback=build([{...graph(0,null,[10]),
    sourceAssociation:{status:'matched',tableId:'Table1',columnIndices:[0]}}]);
  expect(source.resolveGraphPlotOccurrences(fallback,'pzfx-template:0:graph:0',
    {plotOccurrences:[plot(0,0,10)]})).toMatchObject({status:'partial',occurrences:[{status:'unresolved'}]});
});

function ordinaryOlsRecords(flags=0x10){
  const tag=Buffer.alloc(16);
  [1,0,7,1,0,0,65535,65535].forEach((value,i)=>tag.writeUInt16LE(value,i*2));
  const options=Buffer.alloc(1352);
  options.writeUInt32LE(flags,0);options.writeUInt32LE(0xb1eab0,4);
  options.fill(255,980,1060);options.writeUInt32LE(3,984);
  const fields=[100,...Array(5).fill(65535),4,0,2,...Array(11).fill(65535)];
  options.writeUInt32LE(1,1260);
  fields.forEach((value,i)=>{
    options.writeUInt16LE(value,1060+2*i);
    options.writeUInt32LE(value===65535?(i===2?0xffffffff:0x7fffffff):value,1268+4*i);
  });
  [0,0,-6,12,-6,12,0,0,1,1,...Array(10).fill(Number.MAX_VALUE)]
    .forEach((value,i)=>options.writeDoubleLE(value,1100+8*i));
  return {tag,options};
}
test.each([[0x10,true,true],[0x10010,true,false],[0x20010,false,true]])(
  'legacy ordinary OLS options map to the native-reconverted recipe (%s)',(flags,xEnabled,yEnabled)=>{
    const {tag,options}=ordinaryOlsRecords(flags);
    const decode=(t,o)=>binary.extractLegacyAnalysisLineage(fixture({recipeRecords:[record(0x3a,t),record(0x46,o)]}));
    const lineage=decode(tag,options),analysis=lineage.analyses[0];
    const expected={
      data:{handleReplicatesAs:'AVERAGE'},
      model:{constrainLineToFixedPoint:false,fixedPoint:{x:0,y:0}},
      calc:{xCI:{enabled:xEnabled,y:0},yCI:{enabled:yEnabled,x:0},interpolation:false,modelComparisonTest:false,departureFromLinearityTest:false},
      graph:{residualPlot:false,regressionLineRange:{minX:{isAuto:true,value:-6},maxX:{isAuto:true,value:12}},regressionLineBands:{type:'NONE',level:95}},
      output:{significantDigitCount:4,pValueStyle:{type:'P_VALUE_STYLE_GP',decimalDigitCount:2}}
    };
    expect(analysis.analysisClass).toBe('SIMPLE_LINEAR_REGRESSION');
    expect(analysis.parameters.content).toEqual(expected);
    const index=build([graph(0,lineage,[10,20])]);
    expect(index.analysesByUid.get('pzfx-template:0:analysis:7').parameters.content).toEqual(expected);
    for(const [offset,value] of [[0,options[0]^4],[8,1],[1062,1],[1132,1],[1272,1]]){
      const changed=Buffer.from(options);changed[offset]=value;
      const unresolved=decode(tag,changed).analyses[0];
      expect(unresolved.inputDatasetIds).toEqual(analysis.inputDatasetIds);
      expect(unresolved.parameters).toBeUndefined();
    }
    const wrongTag=Buffer.from(tag);wrongTag[0]=2;
    expect(decode(wrongTag,options).analyses[0].parameters).toBeUndefined();
  });
privateWitnessTest(test, LINEAGE_FIXTURE_KEY, 'file', PRIVATE_WITNESS_REASON)('authentic replicated legacy OLS profile selects native row averages and rejects unknown flags',()=>{
  const base = LINEAGE_FIXTURE;
  const xml=fs.readFileSync(base,'utf8'),match=xml.match(/<Template\b[^>]*>([\s\S]*?)<\/Template>/);
  expect(match).toBeTruthy();
  const raw=zlib.inflateSync(Buffer.from(match[1].replace(/\s/g,''),'base64'));
  const lineage=binary.extractLegacyAnalysisLineage(binary.parseOuter(raw));
  expect(lineage.analyses).toHaveLength(1);
  expect(lineage.analyses[0]).toMatchObject({sourceTableIds:['Table0'],inputDatasetIds:[1],resultTableIds:['Table1','Table2']});
  expect(lineage.analyses[0]).toMatchObject({
    analysisClass:'SIMPLE_LINEAR_REGRESSION',olsSourceDataFormat:'y_replicates',
    parameters:{content:{
      data:{handleReplicatesAs:'AVERAGE'},
      graph:{regressionLineRange:{minX:{isAuto:true,value:1},maxX:{isAuto:true,value:3}}},
      output:{pValueStyle:{decimalDigitCount:6}}
    }}
  });
  const outer=binary.parseOuter(raw);
  const records=outer.records.filter(record=>record.type===0x46 && record.size===1352);
  expect(records).toHaveLength(1);
  const changed=Buffer.from(raw);
  changed[records[0].start]^=4;
  const rejected=binary.extractLegacyAnalysisLineage(binary.parseOuter(changed));
  expect(rejected.analyses[0].inputDatasetIds).toEqual(lineage.analyses[0].inputDatasetIds);
  expect(rejected.analyses[0].parameters).toBeUndefined();
});
