const api = require('../../js/shared/linkedDatasets.js');
require('../../js/shared/dataTransforms.js');
require('../../js/shared/dataViewPersistence.js');
const Shared = window.Shared;
const raw = [['Label','X','Y'],['a',.01,100],['b',10,20],['c',0,30],['d',-1,40]];
const xLog = {type:'log',base:10,pseudoCount:0,invalidNumeric:'missing'};
const xScope = {headerRows:1,startCol:1,endCol:1,targetScope:'x'};
const yScope = {headerRows:1,startCol:2,targetScope:'y'};
const payload = data => ({type:'scatter',data,config:{tableFormat:'single',viewMode:'2d'}});
test('scoped raw computation survives serialization',()=>{
  const c=api.buildRawTransformComputation(payload(raw),null,'raw',xLog,xScope,'log10(X)');
  const expected=[raw[0],['a',-2,100],['b',1,20],['c','',30],['d','',40]];
  expect(api.computePrimaryData(raw,c)).toEqual(expected);
  expect(api.computePrimaryData(raw,JSON.parse(JSON.stringify(c)))).toEqual(expected);
  expect(raw[1][1]).toBe(.01);
});
test('proof chain composes local and linked transformations',()=>{
  const first=Shared.dataTransforms.applyTransform(raw,xLog,xScope);
  const local={id:'derived',kind:'derived',sourceViewId:'raw',data:first.data,replayable:true,
    transformSpec:first.spec,transformOptions:xScope,replayProof:Shared.dataViewPersistence.createReplayProof(raw,first.data,first.spec,xScope)};
  const source={...payload(raw),dataViews:{views:[{id:'raw',kind:'raw',data:raw},local]}};
  const c=api.buildRawTransformComputation(source,null,'derived',xLog,yScope,'X then Y');
  expect(api.computePrimaryData(raw,c)[1]).toEqual(['a',-2,2]);
  const next=api.buildRawTransformComputation(payload(api.computePrimaryData(raw,c)),{computed:c},'raw',{type:'scale',factor:2},yScope,'Scale Y');
  expect(api.computePrimaryData(raw,next)[1]).toEqual(['a',-2,4]);
  const edited=raw.map(r=>r.slice()); edited[1][1]=100;
  expect(api.computePrimaryData(edited,next)[1]).toEqual(['a',2,4]);
});
