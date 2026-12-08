const binary=require('../../js/shared/prismBinary.js');
const source=require('../../js/shared/prismSourceModel.js');

function fixture(rows,graphFen=4){
  const strings=Buffer.from('ns\0');
  const bytes=new Uint8Array(40+16+strings.length+rows.length*56);
  const data=new DataView(bytes.buffer);
  const set=(offset,n)=>data.setUint32(offset,n,true);
  set(0,24);set(4,graphFen);set(8,rows.length);
  set(20,56);set(24,16);set(28,16+strings.length);
  set(32,32+strings.length);set(36,rows.length*56);
  set(40,1);set(44,16);set(48,0);set(52,2);
  bytes.set(strings,56);
  rows.forEach(([fen,a,b],i)=>{
    const start=59+i*56;set(start,fen);set(start+4,a);set(start+8,b);
  });
  const graph={type:0x8012,depth:1,offset:1};
  const record={type:0x200f,depth:2,offset:2,start:0,size:bytes.length};
  return {bytes,records:[graph,record],nodes:new Map([[1,{children:[record]}]])};
}
function index(){
  const graph={uid:'g',raw:{fenID:4},inputRefs:['a','b','c'].map(uid=>({uid}))};
  const analyses=[{uid:'analysis-visible',raw:{fenID:0},inputSheets:['s']},
    {uid:'analysis-hidden',raw:{fenID:9},inputSheets:['s']}];
  return {transport:'prism',graphsByUidOrLocator:new Map([['g',graph]]),
    analysesByUid:new Map(analyses.map(a=>[a.uid,a])),
    tablesByUid:new Map([['t',{uid:'t',sheetUid:'s',kind:'source',format:'column',raw:{dataSets:['a','b','c']}}]]),
    datasetsByUid:new Map(['a','b','c'].map(uid=>[uid,{owners:[{tableUid:'t',derived:false}]}]))};
}
function inspect(rows){
  const outer=fixture(rows);
  return {graphFenId:4,comparisonTable:binary.extractComparisonTable(outer),
    comparisonPresentation:binary.extractComparisonPresentation(outer,[])};
}
test('all native rows survive independent of visible drawing admission',()=>{
  const info=inspect([[0,0,1],[9,1,2]]);
  expect(info.comparisonPresentation).toEqual({status:'unresolved'});
  expect(info.comparisonTable).toEqual({status:'decoded',graphFenId:4,rows:[
    {rowIndex:0,analysisFenId:0,sourceColumns:[0,1],label:'ns'},
    {rowIndex:1,analysisFenId:9,sourceColumns:[1,2],label:'ns'}]});
  const dependencies=source.resolveGraphComparisonDependencies(index(),'g',info);
  expect(dependencies).toEqual({status:'resolved',analysisUids:['analysis-visible','analysis-hidden'],rows:[
    {rowIndex:0,analysisUid:'analysis-visible',sourceTableUid:'t',datasetUids:['a','b']},
    {rowIndex:1,analysisUid:'analysis-hidden',sourceTableUid:'t',datasetUids:['b','c']}]});
  expect(Object.isFrozen(dependencies.rows[0])).toBe(true);
});
test('a visible pair from another analysis cannot hide a retained affected row',()=>{
  const info=inspect([[0,0,1],[9,1,2]]);
  info.comparisonPresentation={status:'decoded',graphFenId:4,labelMode:'stars',
    pairs:[{analysisFenId:0,sourceColumns:[0,1]}]};
  expect(source.resolveGraphComparisonDependencies(index(),'g',info).analysisUids)
    .toContain('analysis-hidden');
});
test.each([{rows:[[99,0,1]]},{rows:[[0,0,3]]},{rows:[[0,0,0]]}])('unknown or invalid comparison identities remain unresolved (%j)',({rows})=>{
  expect(source.resolveGraphComparisonDependencies(index(),'g',inspect(rows)).status).toBe('unresolved');
});
test('ambiguous analysis, mismatched graph, and missing source ownership fail closed',()=>{
  const info=inspect([[0,0,1]]);
  const ambiguous=index();
  ambiguous.analysesByUid.set('duplicate',{uid:'duplicate',raw:{fenID:0},inputSheets:['s']});
  expect(source.resolveGraphComparisonDependencies(ambiguous,'g',info).status).toBe('unresolved');
  expect(source.resolveGraphComparisonDependencies(index(),'g',{...info,graphFenId:5}).status).toBe('unresolved');
  const shared=index();shared.datasetsByUid.get('a').owners.push({tableUid:'other',derived:false});
  expect(source.resolveGraphComparisonDependencies(shared,'g',info).status).toBe('unresolved');
});
test('absence of a comparison table is different from missing comparison evidence',()=>{
  expect(source.resolveGraphComparisonDependencies(index(),'g',{comparisonTable:null,comparisonPresentation:null}).status).toBe('none');
  expect(source.resolveGraphComparisonDependencies(index(),'g',{comparisonPresentation:{status:'decoded'}}).status).toBe('unresolved');
  const outer=fixture([[0,0,1]]);
  outer.nodes.get(1).children.push({...outer.records[1],offset:3});
  expect(binary.extractComparisonTable(outer)).toEqual({status:'unresolved'});
});
