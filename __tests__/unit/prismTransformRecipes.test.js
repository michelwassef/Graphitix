'use strict';
const linked = require('../../js/shared/linkedDatasets.js');
require('../../js/shared/dataTransforms.js');
const analyses = require('../../js/shared/prismAnalyses.js');

function definition(format, dataFormat, calc, replicateMode = 'INDIVIDUAL') {
  const descriptor = {
    sheet: { uid: 'transform', analysisClass: 'TRNSFORM', isAllDataAnalyzed: true,
      inputSheets: [{uid:'sheet'}], inputDataSets: [{uid:'a'}] },
    inputSheets: ['sheet'], inputDatasets: ['a'],
    sourceTable: { sheetId: 'sheet', format, dataFormat, datasetIds: ['a'],
      ...(format === 'xy' ? {xDataSet:'x'} : {}) },
    parameters: { $id:'analyses/transform/parameters.schema.json',
      content:{ data:{handleReplicatesAs:replicateMode}, calc, graph:{create:true} } }
  };
  return analyses.parameterOnlyDefinition({nativeDescriptor:{...descriptor,uid:"transform"}});
}
const standard = (x, y) => ({
  transformType:'STANDARD',
  standardFunction:{interchangeXY:false,handleSDAs:'CONVERT_TO_CI',
    xTransform:{enabled:!!x,function:x || 'X',k:2},
    yTransform:{enabled:!!y,function:y || 'Y',k:2,kSameForAll:true,kList:[]}}
});
const custom = (target, formula) => ({
  transformType: target === 'x' ? 'USER_DEFINED_X' : 'USER_DEFINED_Y',
  [target === 'x' ? 'userDefinedXFunction' : 'userDefinedYFunction']:
    {name:'',definition:formula,parameters:{}}
});
test('equivalent native standard and user-defined X expressions preserve replicate semantics', () => {
  const a=definition('xy','y_replicates',standard('LOG10(X)',null));
  const b=definition('xy','y_replicates',custom('x','X = LOG10(X)\r\n'),'AVERAGE');
  expect(a.settings).toBeTruthy();
  expect(b.settings).toEqual(a.settings);
  expect(a.settings.transformSpec).toEqual({type:'log',base:10,pseudoCount:0});
});
test.each(['column','grouped'])('categorical %s raw transforms act on observations, not X', format => {
  const a=definition(format,'y_replicates',standard(null,'LOG10(Y)'));
  expect(a.settings).toMatchObject({target:'y',transformSpec:{type:'log',base:10,pseudoCount:0}});
  const b=definition(format,'y_replicates',standard(null,'LOG10(Y)'),'AVERAGE');
  expect(b.settings).toBeNull();
  expect(definition(format,'y_replicates',standard('LOG10(X)',null)).settings).toBeNull();
});
test('native typed affine Y admits uncertainty propagation but rejects nonlinear Y', () => {
  const a=definition('grouped','y_sd_n',standard(null,'Y*K'));
  expect(a.settings).toMatchObject({target:'y',transformSpec:{type:'scale',factor:2}});
  expect(definition('grouped','y_sd_n',standard(null,'LOG10(Y)')).settings).toBeNull();
  expect(definition('xy','y_sd_n',custom('x','X = LN(X)')).settings).toMatchObject({target:'x',transformSpec:{type:'log',base:Math.E}});
  expect(definition('xy','y_single',custom('y','Y=X+Y')).settings).toBeNull();
});
test('raw recipe replays both axes, leaves protected labels and headers intact, clears invalid logs', () => {
  const c=linked.createRawTransformComputation([
    {transformSpec:{type:'log',base:10,pseudoCount:0},transformOptions:{headerRows:1,startCol:1,endCol:1,invalidNumeric:'missing'}},
    {transformSpec:{type:'scale',factor:2},transformOptions:{headerRows:1,startCol:2,endCol:3}}
  ],'Transform','analysis');
  const data=[['Label','X','A','B'],['11',0,2,3],['12',100,4,'']];
  expect(linked.computePrimaryData(data,c)).toEqual([data[0],['11','',4,6],['12',2,8,'']]);
});
