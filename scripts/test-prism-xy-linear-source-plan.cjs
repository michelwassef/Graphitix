'use strict';

// Native Prism XY regression contract. Numerical oracles are read only in this
// offline test; neither the importer nor the owner receives native results.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

console.debug = () => {};
global.window = global;
global.Shared = {};
global.Components = {};
global.Main = {};
global.JSZip = require('../libs/jszip.min.js');
global.pako = require('../libs/pako.min.js');
global.jStat = require('../libs/jstat.min.js');
global.alert = () => {};
global.FileReader = class {
  readAsArrayBuffer(file) {
    file.arrayBuffer().then(result => this.onload({ target: { result } }),
      error => this.onerror(error));
  }
};
for (const moduleName of ['prismBinary', 'prismSourceModel', 'tableImport',
  'chartStyle', 'regression', 'prismAnalyses', 'componentLifecycle']) {
  require(`../js/shared/${moduleName}.js`);
}
require('../js/shared/workspaceToolbar.js');
require('../js/components/scatter.js');
require('../js/components/line.js');

const analyses = Shared.prismAnalyses;
const archiveRoot = process.argv[2] || process.env.PRISM_ATLAS_ROOT;
const nativeSource = archiveRoot
  ? (archiveRoot.endsWith('.prism') ? archiveRoot
    : path.join(archiveRoot, 'seeds/user-e-distances-copie/baseline.prism'))
  : null;
const fixtures = [
  path.resolve(__dirname, '..', '__tests__/fixtures/prism-binary/v10/controlled/linear-replicates-individual-1715.prism'),
  ...(nativeSource && fs.existsSync(nativeSource) ? [nativeSource] : [])
];

function close(actual, expected, tol, label) {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= tol,
    `${label}: expected ${expected} ± ${tol}, got ${actual}`);
}

async function runFixture(file) {
  const bytes = fs.readFileSync(file);
  const zip = await JSZip.loadAsync(bytes);
  const document = JSON.parse(await zip.file('document.json').async('string'));
  const sourceSheets = new Map();
  for (const name of Object.keys(zip.files)) {
    if (name.startsWith('data/sheets/') && name.endsWith('/sheet.json')) {
      sourceSheets.set(name.split('/')[2], JSON.parse(await zip.file(name).async('string')));
    }
  }
  const readJson = async name => zip.file(name)
    ? JSON.parse(await zip.file(name).async('string')) : null;
  const definitions = (await analyses.discover({ document, sourceSheets, readJson }))
    .filter(definition => definition.analysisClass === 'SIMPLE_LINEAR_REGRESSION');
  assert.ok(definitions.length, 'Expected at least one native XY OLS recipe');
  for (const def of definitions) {
    let rows;
    const errors = [];
    const imported = await Shared.tableImport.openFile({
      files: [Object.assign(new Blob([bytes]), { name: path.basename(file) })], dataset: {}
    }, {
      prismTableId: def.sourceSheetIds[0], suppressPrismBatch: true,
      onRows: matrix => { rows = matrix; return { count: matrix.length }; },
      onError: error => errors.push(String(error))
    });
    assert.deepEqual(errors, []);
    assert.ok(rows?.length >= 4 && imported?.prismSourceBinding);
    const bridges = analyses.createNativeAnalysisBridges(imported.prismAnalyses, {
      sourceSheetId: imported.prismTableId,
      sourceDatasetIds: imported.prismSourceBinding.viewDatasetIds,
      analysisClasses: ['SIMPLE_LINEAR_REGRESSION']
    });
    assert.equal(bridges.length, 1);
    const args = {
      component: 'scatter', rows, sourceBinding: imported.prismSourceBinding,
      exclusions: imported.prismExclusions
    };
    const scatterPlan = analyses.planNativeXYLinearRegression(bridges, args);
    assert.ok(scatterPlan, `${path.basename(file)} ${def.id}: should bind native XY OLS core`);
    assert.deepEqual(scatterPlan.controls, { regressionMode: 'linear', fitMethod: 'ols' });
    assert.equal(scatterPlan.sourceDatasetId, def.datasetIds[0]);
    assert.equal(scatterPlan.sourceXDatasetId, imported.prismSourceBinding.xDatasetId);
    const experimentalUnits = analyses.resolveNativeXYOwnerObservations(bridges[0], args);
    assert.ok(experimentalUnits && experimentalUnits.unitContractVersion === 1);
    assert.equal(experimentalUnits.subjectIdentity, null,
      'Native row alignment does not establish a biological subject identity');
    assert.equal(experimentalUnits.observationGroups[0].observationCount,
      scatterPlan.observationCount);
    assert.ok(experimentalUnits.rowUnits.every(unit => Number.isInteger(unit.sourceRowIndex)));
    if(experimentalUnits.source.dataFormat === 'y_replicates'){
      const replicateColumns = imported.prismSourceBinding.sourceCellMap.sourceColumns
        .filter(column => column.role === 'y' && column.datasetUid === def.datasetIds[0]);
      assert.ok(replicateColumns.length > 1);
      assert.ok(experimentalUnits.rowUnits.every(unit =>
        unit.datasets[def.datasetIds[0]].length === replicateColumns.length));
      assert.equal(experimentalUnits.observationGroups[0].observations.length,
        experimentalUnits.rowUnits.reduce((count, unit) => count +
          (unit.x === null ? 0 : unit.datasets[def.datasetIds[0]]
            .filter(entry => entry.value !== null).length),0),
        'Replicates must be counted individually, never as inferred paired subjects');
    }
    assert.deepEqual(scatterPlan.deferredNativeOutputs,
      ['inverse-X-confidence-interval', 'prediction-at-X-confidence-interval']);
    // Resolve Line against its OWN projected view. Passing Scatter's table
    // into a Line planner would falsely suggest that the native UUIDs were
    // unavailable or that Line could consume Scatter's display columns.
    let lineRows;
    const lineErrors = [];
    const importedLine = await Shared.tableImport.openFile({
      files: [Object.assign(new Blob([bytes]), { name: path.basename(file) })], dataset: {}
    }, {
      componentKey: 'line', prismTableId: def.sourceSheetIds[0], suppressPrismBatch: true,
      onRows: matrix => { lineRows = matrix; return { count: matrix.length }; },
      onError: error => lineErrors.push(String(error))
    });
    assert.deepEqual(lineErrors, []);
    assert.ok(lineRows?.length >= 4 && importedLine?.prismSourceBinding,
      'Line must use its own source-bound table projection');
    const lineBridges = analyses.createNativeAnalysisBridges(importedLine.prismAnalyses, {
      sourceSheetId: importedLine.prismTableId,
      sourceDatasetIds: importedLine.prismSourceBinding.viewDatasetIds,
      analysisClasses: ['SIMPLE_LINEAR_REGRESSION']
    });
    assert.equal(lineBridges.length, 1);
    const linePlan = analyses.planNativeXYLinearRegression(lineBridges, {
      component: 'line', rows: lineRows,
      sourceBinding: importedLine.prismSourceBinding,
      exclusions: importedLine.prismExclusions
    });
    assert.ok(linePlan,
      `${path.basename(file)} ${def.id}: native OLS must bind its Line-projected data`);
    assert.equal(linePlan.observationCount, scatterPlan.observationCount,
      'Both component-specific projections must preserve the native observation count');
    assert.equal(linePlan.sourceXDatasetId, scatterPlan.sourceXDatasetId);
    assert.equal(linePlan.sourceDatasetId, scatterPlan.sourceDatasetId);
    assert.deepEqual(linePlan.controls, scatterPlan.controls);
    assert.equal(analyses.planNativeXYLinearRegression(bridges, {
      ...args, component: 'line'
    }), null, 'A Scatter-projected source must not masquerade as Line data');

    // Reconstruct observations from the same UUID-bound physical input map.
    const sourceColumns = imported.prismSourceBinding.sourceCellMap.sourceColumns;
    const xCol = sourceColumns.find(col => col.role === 'x'
      && col.datasetUid === imported.prismSourceBinding.xDatasetId);
    const yCols = sourceColumns.filter(col => col.role === 'y'
      && col.datasetUid === def.datasetIds[0]);
    const offset = sourceColumns.some(col => col.role === 'row-title') ? 0 : 1;
    const points = rows.slice(1).flatMap(row => {
      const x = Number(row[xCol.physicalColumn + offset]);
      return yCols.flatMap(col => {
        const raw = row[col.physicalColumn + offset];
        return raw == null || String(raw).trim() === '' ? [] : [{ x, y: Number(raw) }];
      });
    });
    assert.equal(points.length, scatterPlan.observationCount);
    const shared = Shared.regressionTools.fitRegression(points, {
      modelId: 'linear', fitSpec: { alpha: 0.05 }
    });
    assert.ok(shared?.summary && shared.metrics?.sampleSize === points.length);
    const line = Components.line.__testHooks.computeLineStats(points, 'pearson', {
      regressionMode: 'linear', alpha: 0.05
    });
    const scatter = Components.scatter.__testHooks.computeScatterStats(points, 'pearson', {
      regressionMode: 'linear', fitMethod: 'ols'
    });
    for (const fit of [line.regression, scatter.regression]) {
      close(fit.summary.slope, shared.summary.slope, 1e-12, 'shared/component slope');
      close(fit.summary.intercept, shared.summary.intercept, 1e-12, 'shared/component intercept');
      assert.equal(fit.metrics.sampleSize, points.length);
    }
    // Read results.json ONLY HERE as an external numerical reference.
    const oracle = await readJson(`analyses/${def.id}/results.json`);
    const value = Object.values(oracle?.content?.models || {})[0]?.value;
    if (value) {
      close(shared.summary.slope, value.model.parameters.Slope.estimate, 1e-8, 'native Prism slope');
      close(shared.summary.intercept, value.model.parameters['Y-intercept'].estimate,
        1e-8, 'native Prism intercept');
      close(shared.metrics.r2, value.model.goodnessOfFit.r2, 1e-8, 'native Prism R²');
      assert.equal(shared.metrics.sampleSize, value.dataSummary.pointsAnalyzed);
    } else {
      // The controlled 1715 fixture has a parameter-only results.json; its
      // independent numerical values are transcribed in the test contract.
      assert.ok(file.includes('linear-replicates-individual-1715.prism'),
        'Only the controlled 1715 fixture may omit the native numerical OLS oracle');
      close(shared.summary.slope, 15.25, 1e-10, 'controlled Prism slope');
      close(shared.summary.intercept, 9.333333333333332, 1e-10,
        'controlled Prism intercept');
    }
    assert.ok(!Object.hasOwn(bridges[0].nativeDescriptor, 'results'),
      'Prism oracle must never enter the imported bridge');

    const wrongSheetBridge = analyses.parameterOnlyBridge(bridges[0]);
    wrongSheetBridge.nativeDescriptor.sheet.inputSheets = ['other-source-sheet'];
    assert.equal(analyses.planNativeXYLinearRegression([wrongSheetBridge], args), null,
      'A forged native analysis input-sheet UUID must not restore OLS');
    const wrongDatasetBridge = analyses.parameterOnlyBridge(bridges[0]);
    wrongDatasetBridge.nativeDescriptor.sheet.inputDataSets = ['other-dataset'];
    assert.equal(analyses.planNativeXYLinearRegression([wrongDatasetBridge], args), null,
      'A forged native input dataset UUID must not restore OLS');
    const wrongSource = { ...args, sourceBinding: { ...args.sourceBinding,
      xDatasetId: 'different-X' } };
    assert.equal(analyses.planNativeXYLinearRegression(bridges, wrongSource), null);
    assert.equal(analyses.planNativeXYLinearRegression(bridges, { ...args,
      exclusions: { cells: [{ row: 1, col: 2 }] } }), null);
    const wrongRows = rows.map(row => row.slice());
    wrongRows[1][xCol.physicalColumn + offset] = 'not a number';
    assert.equal(analyses.planNativeXYLinearRegression(bridges, { ...args,
      rows: wrongRows }), null);
    const alteredBridge = analyses.parameterOnlyBridge(bridges[0]);
    alteredBridge.nativeDescriptor.parameters.content.calc.interpolation = true;
    const deferred = analyses.planNativeXYLinearRegression([alteredBridge], args);
    assert.ok(deferred, 'Supported ordinary OLS core remains independently executable');
    assert.equal(deferred.coverage, 'core-fit-only');
    assert.ok(deferred.deferredNativeOutputs.includes('linear-interpolation-report'),
      'An absent ordinary interpolation report must remain explicitly deferred');
    assert.deepEqual(deferred.controls, scatterPlan.controls,
      'Deferred native report requests must not change ordinary fit settings');
    // Reopen-style recovery cannot launder a fake result or become executable.
    const recovered = analyses.parameterOnlyBridge(JSON.parse(JSON.stringify({
      ...bridges[0], status: 'executable', results: { slope: -999 }
    })));
    assert.ok(recovered && !Object.hasOwn(recovered, 'results'));
    assert.ok(analyses.planNativeXYLinearRegression([recovered], args));
    console.log('PASS XY', path.basename(file), def.id,
      `n=${points.length}`, `slope=${shared.summary.slope}`, `R2=${shared.metrics.r2}`);
  }
}
async function runPredictionFixture(file, profile) {
  const bytes=fs.readFileSync(file);
  const zip=await JSZip.loadAsync(bytes);
  const document=JSON.parse(await zip.file('document.json').async('string'));
  const aid='9B5C2E3E-6C2F-4F8D-B835-FE7B1476BE2E';
  assert.ok(document.sheets.analyses.includes(aid));
  const sheet=JSON.parse(await zip.file('analyses/'+aid+'/sheet.json').async('string'));
  const sourceId=sheet.inputSheets[0].uid;
  const unknown=profile==='combined'||profile==='unknown-only';
  const explicit=profile==='combined'||profile==='explicit-only';
  const readJson=async name=>JSON.parse(await zip.file(name).async('string'));
  const dataSheets=new Map();
  for(const name of Object.keys(zip.files)){
    if(name.startsWith('data/sheets/')&&name.endsWith('/sheet.json')) dataSheets.set(name.split('/')[2],await readJson(name));
  }
  const graphs=new Map();
  for(const id of document.sheets.graphs) graphs.set(id,{...await readJson('graphs/'+id+'/sheet.json'),id});
  const index=await Shared.prismSourceModel.buildModernIndex({document,dataSheets,graphs,
    additionalDataSheetIds:[...dataSheets.keys()],readJson});
  const graphId='F1B583E5-1846-47FF-945B-1921D48280AE';
  const binaryInfo=await Shared.prismBinary.inspect(await zip.file('graphs/'+graphId+'/data.bin').async('uint8array'),data=>pako.inflate(data));
  const table=index.tablesByUid.get(dataSheets.get(sourceId).table.uid);
  const analysis=index.analysesByUid.get(aid);
  for(const component of ['scatter','line']){
    let rows;
    const errors=[];
    const imported=await Shared.tableImport.openFile({
      files:[Object.assign(new Blob([bytes]),{name:path.basename(file)})],dataset:{}
    },{componentKey:component,prismTableId:sourceId,suppressPrismBatch:true,
      onRows:matrix=>{rows=matrix;return {count:matrix.length};},
      onError:error=>errors.push(String(error))});
    assert.deepEqual(errors,[]);
    const definition=imported.prismAnalyses.find(def=>def.id===aid);
    assert.ok(definition);
    const result={...imported,prismAnalyses:[definition]};
    const {batch,bridges,recomputeRequested}=analyses.planXYOwnerImport(result,component,rows);
    assert.equal(batch?.status,'supported',component+' '+profile);
    assert.equal(recomputeRequested,true);
    const plan=batch.regression;
    assert.equal(plan.observationCount,unknown||profile==='disabled'?243:247);
    assert.deepEqual(plan.deferredNativeOutputs,[]);
    if(!unknown&&!explicit){
      assert.equal(plan.predictionSettings,undefined);
    }else{
      const settings=plan.predictionSettings;
      assert.ok(settings,component+' '+profile);
      assert.equal(settings.includeUnknowns,unknown);
      assert.equal(settings.forwardInterval,explicit?'mean':'none');
      assert.equal(settings.inverseInterval,explicit?'mean':'none');
      assert.deepEqual(settings.targets.map(t=>[t.direction,t.target]),explicit?[['forward',4],['inverse',1.2]]:[]);
      if(unknown){
        assert.equal(settings.unknownForwardInterval,'none');
        assert.equal(settings.unknownInverseInterval,'none');
      }
      const core=analyses.planNativeXYLinearRegression(bridges,{component,rows,
        sourceBinding:imported.prismSourceBinding,exclusions:imported.prismExclusions});
      assert.ok(core.deferredNativeOutputs.length);
      assert.equal(core.predictionSettings,undefined);
      const opts={component,rows,sourceBinding:imported.prismSourceBinding,exclusions:imported.prismExclusions};
      const encode=target=>analyses.planNativeLinearPredictionParameterEdit(bridges,opts,target);
      const baseline=JSON.stringify(bridges);
      assert.equal(encode(settings).changed,false);
      const edit={...settings,forwardInterval:'mean',inverseInterval:'mean',
        targets:[{id:'owner-forward',direction:'forward',target:5},{id:'owner-inverse',direction:'inverse',target:1.5}]};
      const inverse=encode(edit);
      assert.ok(inverse?.changed,component+' '+profile);
      assert.equal(inverse.parameters.content.calc.yCI.x,5);
      assert.equal(inverse.parameters.content.calc.xCI.y,1.5);
      assert.equal(inverse.parameters.content.calc.interpolation,unknown);
      assert.deepEqual(inverse.parameters.content.model,bridges[0].nativeDescriptor.parameters.content.model);
      assert.deepEqual(inverse.parameters.content.graph,bridges[0].nativeDescriptor.parameters.content.graph);
      assert.equal(JSON.stringify(bridges),baseline);
      const transition=analyses.planNativeLinearPredictionCacheTransition(analysis,table,{index,graphId,binaryInfo},inverse);
      assert.ok(transition,component+' '+profile+' native cache closure');
      assert.equal(transition.cacheMembers.length,unknown?14:8);
      assert.equal(transition.retainedResultTableIds.length,unknown?4:2);
      assert.ok(transition.cacheMembers.every(name=>zip.file(name)));
      assert.ok(!transition.cacheMembers.some(name=>name.startsWith('data/tables/'+table.uid+'/')));
      assert.deepEqual(transition.resultViewUids,analysis.resultViewUids);
      assert.deepEqual(transition.jsonChanges[0].after,inverse.parameters);
      assert.equal(analyses.planNativeLinearPredictionCacheTransition(analysis,table,{index,graphId,binaryInfo},encode(settings)),null);
      assert.equal(analyses.planNativeLinearPredictionCacheTransition(analysis,table,{index,graphId:'foreign',binaryInfo},inverse),null);
      // A current result must be scientifically reproducible, not merely
      // internally consistent with its own archived receipt.
      const bound=analyses.resolveNativeXYOwnerObservations(bridges[0],{...opts,includeRowUnits:true});
      const sourceEvidence={sourceIdentity:'offline-native-owner',sourceRevision:0,
        rowIds:rows.map((_row,i)=>i),columnIds:rows[0].map((_cell,i)=>i)};
      const cells=opts.sourceBinding.sourceCellMap.sourceCells[1];
      const x=cells.findIndex(cell=>cell?.role==='x'),y=cells.findIndex(cell=>cell?.role==='y');
      const datasetId=JSON.stringify(['xy-source-dataset-v1',sourceEvidence.sourceIdentity,'raw',[y]]);
      const sourceDataset={datasetId,sourceIdentity:sourceEvidence.sourceIdentity,sourceRevision:0,xColumnIds:[x],columnIds:[y]};
      const targets=[];
      if(unknown)for(const row of bound.rowUnits){
        const value=row.datasets[bound.datasetIds[0]][0].value;
        if((row.x===null)===(value===null)) continue;
        targets.push({sourceDataset,sourceBinding:{rowId:row.rowIndex,xColumnIds:[x],columnIds:[y]},
          direction:row.x===null?'inverse':'forward',target:row.x??value,newObservationCount:1});
      }
      const engine=Shared.regressionTools;
      const model=engine.fitRegression(bound.points,{mode:'linear',method:'ols',alpha:.05});
      const report=engine.buildXYPredictionReport({settings:edit,series:[{datasetId,sourceDataset,model,predictionTargets:targets}],
        sourceIdentity:sourceEvidence.sourceIdentity,sourceRevision:0,fitSignature:'offline-verified-source'});
      const verify=(r,e=sourceEvidence)=>analyses.verifyNativeLinearPredictionReport(bridges[0],opts,edit,r,e);
      assert.equal(verify(report),true,component+' '+profile+' independent report');
      const forged=structuredClone(report);forged.outcomes[0].estimate+=1;
      assert.equal(verify(forged),false);
      const badBounds=structuredClone(report);badBounds.outcomes[0].confidenceSet.intervals[0].lower-=1;
      assert.equal(verify(badBounds),false);
      const wrongTarget=structuredClone(report);wrongTarget.outcomes[0].target+=1;
      assert.equal(verify(wrongTarget),false);
      assert.equal(verify(report,{...sourceEvidence,sourceRevision:1}),false);
      assert.equal(verify(report,{...sourceEvidence,columnIds:sourceEvidence.columnIds.map(i=>i+1)}),false);
      if(unknown){
        const swapped=structuredClone(report);swapped.outcomes.find(row=>row.identity.kind==='table').identity.rowId+=1;
        assert.equal(verify(swapped),false);
      }
      for(const invalid of [{...edit,includeUnknowns:!unknown},{...edit,confidenceLevel:90},
        {...edit,allowExtrapolation:true},{...edit,datasetIds:['foreign']},{...edit,forwardInterval:'prediction'},
        {...edit,targets:[...edit.targets,{id:'extra',direction:'forward',target:4}]},
        {...edit,targets:[{...edit.targets[0],target:1e12},edit.targets[1]]}]){
        assert.equal(encode(invalid),null);
      }
      if(unknown)assert.equal(encode({...edit,unknownForwardInterval:'mean'}),null);
    }
    console.log('PASS native prediction import and bounded parameter inverse',component,profile,plan.observationCount);
  }
}
async function runCurveConfidenceFixture(fileForLevel,level,connected=false){
  const readArchive=async n=>JSZip.loadAsync(fs.readFileSync(fileForLevel(n)));
  const zip=await readArchive(level),reference=await readArchive(level===90?95:90);
  const readJson=async name=>JSON.parse(await zip.file(name).async('string'));
  const document=await readJson('document.json'),aid=document.sheets.analyses[0];
  const sheet=await readJson('analyses/'+aid+'/sheet.json'),sourceId=sheet.inputSheets[0].uid;
  const graphId=document.sheets.graphs[0];
  const dataSheets=new Map();
  for(const name of Object.keys(zip.files)){
    if(name.startsWith('data/sheets/')&&name.endsWith('/sheet.json')) dataSheets.set(name.split('/')[2],await readJson(name));
  }
  const graphs=new Map();
  for(const id of document.sheets.graphs) graphs.set(id,{...await readJson('graphs/'+id+'/sheet.json'),id});
  const index=await Shared.prismSourceModel.buildModernIndex({document,dataSheets,graphs,
    additionalDataSheetIds:[...dataSheets.keys()],readJson});
  const binaryInfo=await Shared.prismBinary.inspect(await zip.file('graphs/'+graphId+'/data.bin').async('uint8array'),data=>pako.inflate(data));
  const table=index.tablesByUid.get(dataSheets.get(sourceId).table.uid),analysis=index.analysesByUid.get(aid);
  const expected=JSON.parse(await reference.file('analyses/'+aid+'/parameters.json').async('string'));
  const bytes=fs.readFileSync(fileForLevel(level));
  for(const component of connected?['line']:['scatter','line']){
    let rows;
    const errors=[];
    const imported=await Shared.tableImport.openFile({
      files:[Object.assign(new Blob([bytes]),{name:'ols-'+level+'.prism'})],dataset:{}
    },{componentKey:component,prismTableId:sourceId,suppressPrismBatch:true,
      onRows:matrix=>{rows=matrix;return {count:matrix.length};},onError:e=>errors.push(String(e))});
    assert.deepEqual(errors,[]);
    const definition=imported.prismAnalyses.find(def=>def.id===aid);
    const {bridges,batch}=analyses.planXYOwnerImport({...imported,prismAnalyses:[definition]},component,rows);
    assert.equal(batch.status,'supported');
    assert.equal(batch.regression.controls.curveConfidenceLevel,level);
    assert.equal(batch.regression.confidenceLevel,95);
    const options={component,rows,sourceBinding:imported.prismSourceBinding,exclusions:imported.prismExclusions};
    const origin=JSON.stringify(bridges);
    const encode=n=>analyses.planNativeOlsCurveConfidenceParameterEdit(bridges,options,n);
    const edit=encode(level===90?95:90);
    assert.ok(edit?.changed,JSON.stringify({component,level,origin:batch.regression,
      descriptor:bridges[0]?.nativeDescriptor?.source,source:bridges[0]?.nativeDescriptor?.sourceTable,
      calculated:analyses.isNativeAnalysisCalculated(bridges[0]),
      standalonePlan:analyses.planNativeXYLinearRegression(bridges,options),edit}));
    assert.deepEqual(edit.parameters,expected);
    assert.equal(JSON.stringify(bridges),origin);
    assert.equal(encode(level).changed,false);
    for(const n of [80,99,'95',null])assert.equal(encode(n),null);
    const context={index,graphId,binaryInfo,parameterCachePresent:!!zip.file('analyses/'+aid+'/parameters.dt')};
    assert.equal(context.parameterCachePresent,false);
    const plan=analyses.planNativeOlsCurveConfidenceCacheTransition(analysis,table,context,edit);
    assert.ok(plan,component+' '+level+' existing graph/cache ownership');
    assert.equal(plan.olsGraphId,graphId);
    assert.equal(plan.parameterCachePolicy,'require-absent-binary-parameters');
    assert.equal(plan.cacheMembers.length,7);
    assert.ok(plan.cacheMembers.every(name=>zip.file(name)));
    assert.equal(analyses.planNativeOlsCurveConfidenceCacheTransition(analysis,table,{...context,parameterCachePresent:true},edit),null);
    assert.equal(analyses.planNativeOlsCurveConfidenceCacheTransition(analysis,table,{...context,parameterCachePresent:undefined},edit),null);
    assert.ok(!plan.cacheMembers.some(name=>name.startsWith('data/tables/'+table.uid+'/')));
    assert.deepEqual(plan.resultViewUids,analysis.resultViewUids);
    assert.deepEqual(plan.jsonChanges[0].after,expected);
    assert.equal(analyses.planNativeOlsCurveConfidenceCacheTransition(analysis,table,context,encode(level)),null);
    assert.equal(analyses.planNativeOlsCurveConfidenceCacheTransition(analysis,table,{...context,graphId:'foreign'},edit),null);
    const forged=structuredClone(edit);
    forged.parameters.content.calc.interpolation=true;
    assert.equal(analyses.planNativeOlsCurveConfidenceCacheTransition(analysis,table,context,forged),null);
    if(connected){
      assert.equal(analyses.planNativeOlsSourceCache(analysis,table,context),null);
      assert.equal(analyses.planNativeLinearPredictionCacheTransition(analysis,table,context,edit),null);
    }
    console.log('PASS native OLS confidence band transition',connected?'connected':'disconnected',component,level,'->',expected.content.graph.regressionLineBands.level);
  }
}
(async () => {
  for (const file of fixtures) await runFixture(file);
  if(process.env.PRISM_OLS_BAND_WITNESS_ROOT){
    for(const level of [90,95])await runCurveConfidenceFixture(n=>path.join(process.env.PRISM_OLS_BAND_WITNESS_ROOT,'ols-'+n+'-reopened.prism'),level);
  }
  if(process.env.GRAPHITIX_PRISM_LINE_OLS_BAND_90_FIXTURE && process.env.GRAPHITIX_PRISM_LINE_OLS_BAND_95_FIXTURE){
    for(const level of [90,95])await runCurveConfidenceFixture(n=>process.env['GRAPHITIX_PRISM_LINE_OLS_BAND_'+n+'_FIXTURE'],level,true);
  }
  if(process.env.PRISM_PREDICTION_WITNESS_ROOT){
    for(const profile of ['explicit-only','unknown-only','combined','disabled']){
      await runPredictionFixture(path.join(process.env.PRISM_PREDICTION_WITNESS_ROOT,profile+'-reopen.prism'),profile);
    }
  }
  console.log('PASS native XY OLS core source/UUID mapping, real Prism numerical oracles, line/scatter engine parity, strict fail-closed options');
})().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
