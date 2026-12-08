'use strict';
const assert = require('node:assert/strict');
require('../../js/shared/summaryData.js');
const analyses = require('../../js/shared/prismAnalyses.js');
const fixtures = require('../fixtures/prism-summary-analysis-recipes.json');
const source = {sheetId:fixtures.student.nativeDescriptor.sourceTable.sheetId,
  datasetIds:fixtures.student.nativeDescriptor.sourceTable.datasetIds};
const schema = {layout:'column',orientation:'rows',datasets:3,
  format:{version:1,kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true}};
const matrix = [['Same','Same','Same'],['3.2','5','9.833333333333334'],['1.9235384061671346','1.632993161855452','3.8686776379877745'],['5','4','6']];
const bind = (defs,projection=source,input=schema) => analyses.forIndependentSummary(defs,projection,input);
const validate = (def,data=matrix,excluded=()=>false,input=schema) => analyses.validateImportedBoxInput(def,data,null,{schema:input,matrix:data,isExcluded:excluded});

test('native summary recipes use the existing translator and bind contrast order to source slots',()=>{
  const before=JSON.stringify(fixtures);
  const mapped=bind([fixtures.student]).preferred;
  assert.ok(mapped);assert.equal(mapped.settings.statsRunOmnibus,false);assert.equal(mapped.settings.statsRunPairwise,true);
  assert.deepEqual(mapped.sourceColumnIndexes,[2,0]);
  assert.deepEqual(analyses.orderedNativeTwoSampleColumns(mapped),[0,2]);
  assert.ok(validate(mapped));
  const permuted=bind([fixtures.student],{...source,datasetIds:[source.datasetIds[2],source.datasetIds[0]]},{...schema,datasets:2}).preferred;
  assert.deepEqual(analyses.orderedNativeTwoSampleColumns(permuted),[1,0]);
  assert.equal(bind([fixtures.student],{...source,datasetIds:[source.datasetIds[0],source.datasetIds[1]]},{...schema,datasets:2}).preferred,null);
  assert.equal(bind([fixtures.student],{...source,datasetIds:[source.datasetIds[0],'foreign',source.datasetIds[2]]}).preferred,null);
  assert.equal(bind([fixtures.student,fixtures.student]).preferred,null);
  assert.equal(bind([fixtures.student,fixtures.student]).analyses.every(d=>d.status==='unsupported'),true);
  assert.equal(bind([fixtures.student,fixtures.tukey]).preferred,null);
  const ordinary=bind([fixtures.tukey]).preferred;assert.equal(ordinary.settings.statsRunOmnibus,true);assert.equal(ordinary.settings.statsRunPairwise,true);assert.ok(validate(ordinary));
  assert.equal(JSON.stringify(fixtures),before);
});

test('summary execution rejects missing, excluded and invalid moments and raw-matrix substitution',()=>{
  const def=bind([fixtures.student]).preferred;
  for(const [row,col,value] of [[1,0,''],[2,0,'0'],[2,2,''],[3,0,'1'],[3,2,'2.5']]){
    const edited=matrix.map(row=>row.slice());edited[row][col]=value;assert.equal(validate(def,edited),false);
  }
  assert.equal(validate(def,matrix,(row,col)=>row===3&&col===2),false);
  assert.equal(validate(def,matrix,(row,col)=>row===3&&col===1),true,'unselected dataset does not change the family');
  assert.equal(analyses.validateImportedBoxInput(def,matrix),false);
  const sem={...schema,format:{...schema.format,uncertainty:'sem'}};
  assert.equal(bind([fixtures.student],source,sem).preferred,null);
  const welch=bind([fixtures.welch],source,sem).preferred;
  assert.equal(welch.settings.statsAlternative,'greater');assert.equal(welch.settings.statsCiAlternative,'two-sided');
  assert.equal(validate(welch,matrix,()=>false,sem),true);
  assert.equal(validate(welch,matrix),false);
});

test('observation-dependent or insufficient source formats remain unavailable',()=>{
  for(const name of ['paired','missing-n']){
    const result=bind([fixtures[name]]);assert.equal(result.preferred,null,name);assert.equal(result.analyses[0].status,'unsupported',name);
  }
  for(const format of ['y_sd','y_se','y_cv_n','y_high_low','y_plus_minus','y_error']){
    const def=JSON.parse(JSON.stringify(fixtures.student));def.nativeDescriptor.sourceTable.dataFormat=format;
    assert.equal(analyses.parameterOnlyDefinition(def).status,'unsupported',format);
  }
  assert.equal(bind([fixtures.student],{...source,sheetId:'wrong'}).preferred,null);
});

test('single-condition native Grouped summary projects to Column analysis without changing native format',()=>{
  const definition=JSON.parse(JSON.stringify(fixtures.student));
  const table=definition.nativeDescriptor.sourceTable;
  table.format='grouped';table.rowTitlesDataSet='native-row-labels';
  assert.equal(bind([definition]).preferred,null);
  const makeColumn=(values,uid)=>({values,source:{datasetUid:uid}});
  const input={source:'native-prism-table',sheetId:source.sheetId,prismAnalyses:[definition],canonicalModel:{sourceFormat:'prism',tableType:'grouped',dataFormat:'y_sd_n',
    rowTitles:{title:'Category',subcolumns:[makeColumn([''],'native-row-labels')]},
    sourceYSeries:source.datasetIds.map((uid,i)=>({title:`Dataset ${i+1}`,subcolumns:matrix.slice(1).map(row=>makeColumn([row[i]],uid))}))}};
  const plan=require('../../js/shared/tableImport.js').planIndependentSummaryCopy;
  const before=JSON.stringify(input);
  const p=plan(input);assert.equal(p.schema.layout,'column');
  assert.ok(p.prismPreferredAnalysis);
  assert.equal(p.prismPreferredAnalysis.nativeDescriptor.sourceTable.format,'grouped');
  assert.equal(p.prismPreferredAnalysis.nativeDescriptor.sourceTable.summaryLayout,'column');
  assert.ok(validate(p.prismPreferredAnalysis,p.matrix));
  const restored=bind(JSON.parse(JSON.stringify(p.prismAnalyses))).preferred;
  assert.deepEqual(restored,p.prismPreferredAnalysis);
  assert.equal(JSON.stringify(input),before);
  assert.equal(analyses.validateImportedBoxInput(restored,p.matrix),false);
  const grouped=structuredClone(input);
  grouped.canonicalModel.rowTitles.subcolumns[0].values=['First','Second'];
  grouped.canonicalModel.sourceYSeries.forEach(series=>series.subcolumns.forEach(col=>col.values.push(col.values[0])));
  const gp=plan(grouped);assert.equal(gp.schema.layout,'grouped');assert.equal(gp.prismPreferredAnalysis,null);
  const named=structuredClone(input);named.canonicalModel.rowTitles.subcolumns[0].values=['Named condition'];
  assert.equal(plan(named).schema.layout,'grouped');assert.equal(plan(named).prismPreferredAnalysis,null);
});

test('ordinary summary ANOVA omits unavailable residual diagnostics, retaining the native flag',()=>{
  const definition=structuredClone(fixtures.tukey);
  const content=definition.nativeDescriptor.parameters.content;
  content.postTests.pairwiseTests.multipleComparisons.statistical.test='BONFERRONI_SIDAK';
  const mapped=bind([definition]).preferred;assert.ok(mapped);
  assert.equal(mapped.settings.statsMode,'all');assert.equal(mapped.settings.statsPostHoc,'anovaPooled');
  assert.equal(mapped.settings.statsCorrection,'sidak');assert.ok(validate(mapped));
  content.residuals.diagnostics.heteroscedasticityTests=true;
  const withInactiveDiagnostic=bind([definition]).preferred;
  assert.ok(withInactiveDiagnostic);
  assert.deepEqual(withInactiveDiagnostic.settings,mapped.settings);
  assert.equal(withInactiveDiagnostic.nativeDescriptor.parameters.content.residuals.diagnostics.heteroscedasticityTests,true);
  assert.ok(validate(withInactiveDiagnostic));
  assert.ok(bind([fixtures.diagnostics]).preferred);
  // Active observation-dependent normality and residual-plot requests remain unsupported.
  content.residuals.diagnostics.normalityTests=true;
  assert.equal(bind([definition]).preferred,null);
  content.residuals.diagnostics.normalityTests=false;
  content.residuals.graphs.residualsPlot=true;
  assert.equal(bind([definition]).preferred,null);
});
