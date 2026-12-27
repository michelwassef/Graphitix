'use strict';

// C09: one parameter translation drives both ordinary Line and Scatter
// regression engines. Native numerical results must never enter the runtime.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
console.debug = () => {};
global.window = global;
global.Shared = {};
global.Components = {};
global.Main = {};
global.jStat = require('../libs/jstat.min.js');
require('../test-support/componentTestBootstrap.js').loadSharedProductionModules();
const analyses = require('../js/shared/prismAnalyses.js');
require('../js/components/line.js');
require('../js/components/scatter.js');

function nativeLinearDefinition(){
  const sheetId = 'native-xy-sheet';
  const sourceId = 'native-Y';
  const sheet = { uid: 'native-linear', analysisClass: 'SIMPLE_LINEAR_REGRESSION',
    isAllDataAnalyzed: true,
    inputSheets: [{ uid: sheetId }], inputDataSets: [{ uid: sourceId }] };
  const parameters = { $id: 'analyses/simple_linear_regression/parameters.schema.json',
    content: {
      data: { handleReplicatesAs: 'AVERAGE' },
      model: { constrainLineToFixedPoint: false },
      calc: { interpolation: false, modelComparisonTest: false,
        departureFromLinearityTest: false },
      graph: { residualPlot: false,
        regressionLineRange: { minX: { isAuto: true }, maxX: { isAuto: true } },
        regressionLineBands: { type: 'NONE' } }
    } };
  return { id: sheet.uid, analysisClass: sheet.analysisClass,
    sourceSheetIds: [sheetId], datasetIds: [sourceId], nativeDescriptor: {
    uid: sheet.uid, sheet, parameters, inputSheets: [sheetId],
    inputDatasets: [sourceId], sourceTable: {
      sheetId, format: 'xy', dataFormat: 'y_single', xDataSet: 'native-X', datasetIds: [sourceId]
    }, resultViews: [{ uid: 'native-fit-sheet', results: { slope: 999999 },
      dataCsv: '0,999999' }], results: { slope: 999999 }
  } };
}

async function main(){
  const native = nativeLinearDefinition();
  const first = analyses.createNativeAnalysisBridges([native], {
    sourceSheetId: 'native-xy-sheet', sourceDatasetIds: ['native-Y'],
    analysisClasses: ['SIMPLE_LINEAR_REGRESSION']
  });
  assert.equal(first.length, 1);
  assert.equal(first[0].status, 'parameter-mapped-not-executable');
  assert.ok(!('results' in first[0].nativeDescriptor));
  assert.ok(!('results' in first[0].resultViews[0]));
  assert.deepEqual(analyses.regressionControlsForBridges(first), {
    regressionMode: 'linear', fitMethod: 'ols'
  });
  const recovered = analyses.parameterOnlyBridge(JSON.parse(JSON.stringify({
    ...first[0], status: 'executable', engine: 'regression',
    settings: { test: 'fake-statistic', modelId: 'fake-model' },
    results: { slope: 999999 }
  })));
  assert.deepEqual(analyses.regressionControlsForBridges([recovered]), {
    regressionMode: 'linear', fitMethod: 'ols'
  }, 'Recovered options must come from the native parameter JSON');
  const ownerA = analyses.parameterOnlyBridge(first[0]);
  const ownerB = analyses.parameterOnlyBridge(first[0]);
  ownerA.nativeDescriptor.parameters.content.model.constrainLineToFixedPoint = true;
  assert.equal(analyses.regressionControlsForBridges([ownerA]), null,
    'Owner A native edit invalidates only A');
  assert.deepEqual(analyses.regressionControlsForBridges([ownerB]), {
    regressionMode: 'linear', fitMethod: 'ols'
  }, 'Owner B retains independently recovered native parameters');
  assert.equal(analyses.regressionControlsForBridges([first[0], first[0]]), null,
    'Two potential analyses are ambiguous');
  assert.equal(analyses.createNativeAnalysisBridges([native], {
    sourceSheetId: 'native-xy-sheet', sourceDatasetIds: ['some-other-dataset']
  }).length, 0, 'A different source dataset cannot receive the regression');

  const invalid = [
    ['unknown calculation', d => { d.nativeDescriptor.parameters.content.calc.newOption = true; }],
    ['weighted fit option', d => { d.nativeDescriptor.parameters.content.method = { weighting: 'WEIGHTED' }; }],
    ['manual X range', d => { d.nativeDescriptor.parameters.content.graph.regressionLineRange.minX.isAuto = false; }],
    ['CI bands', d => { d.nativeDescriptor.parameters.content.graph.regressionLineBands.type = 'CONFIDENCE'; }],
    ['mean of replicates', d => { d.nativeDescriptor.sourceTable.dataFormat = 'y_replicates'; }],
    ['missing native X', d => { delete d.nativeDescriptor.sourceTable.xDataSet; }],
    ['source mismatch', d => { d.nativeDescriptor.sheet.inputDataSets[0].uid = 'different-Y'; }],
    ['unknown schema', d => { d.nativeDescriptor.parameters.$id = 'unknown/schema'; }],
    ['unverified source table', d => { delete d.nativeDescriptor.sourceTable; }],
    ['second data series', d => {
      d.nativeDescriptor.sheet.inputDataSets.push({ uid: 'native-Y2' });
      d.nativeDescriptor.inputDatasets.push('native-Y2');
      d.nativeDescriptor.sourceTable.datasetIds.push('native-Y2');
    }]
  ];
  for(const [name, mutate] of invalid){
    const def = nativeLinearDefinition();
    mutate(def);
    const bridge = analyses.createNativeAnalysisBridge(def);
    assert.equal(analyses.regressionControlsForBridges([bridge]), null, name);
  }

  const points = [
    { x: 0, y: 1.1 }, { x: 1, y: 3.0 }, { x: 2, y: 5.1 },
    { x: 3, y: 6.9 }, { x: 4, y: 9.2 }
  ];
  const control = analyses.regressionControlsForBridges(first);
  const line = global.Components.line.__testHooks.computeLineStats(points, 'pearson', {
    regressionMode: control.regressionMode, alpha: 0.05
  });
  const scatter = global.Components.scatter.__testHooks.computeScatterStats(points, 'pearson', {
    regressionMode: control.regressionMode, fitMethod: control.fitMethod
  });
  assert.ok(line?.regression && scatter?.regression);
  for(const key of ['slope', 'intercept']){
    const a = line.regression.summary[key];
    const b = scatter.regression.summary[key];
    assert.ok(Number.isFinite(a) && Number.isFinite(b));
    assert.ok(Math.abs(a - b) <= 1e-12, `Line/Scatter ${key} diverged`);
  }

  // Real bundled Prism specimen: 4PL's profile-likelihood CI, optimizer,
  // and replicate handling are NOT mapped to arbitrary Graphitix defaults.
  const archive = await require('../libs/jszip.min.js').loadAsync(fs.readFileSync(
    path.join(__dirname, '..', '__tests__/fixtures/prism-binary/v10/matched-pzfx/testnew.prism')
  ));
  const document = JSON.parse(await archive.file('document.json').async('string'));
  const sourceSheets = new Map();
  for(const name of Object.keys(archive.files)){
    if(name.startsWith('data/sheets/') && name.endsWith('/sheet.json')){
      sourceSheets.set(name.split('/')[2], JSON.parse(await archive.file(name).async('string')));
    }
  }
  const definitions = await analyses.discover({ document, sourceSheets,
    readJson: async name => archive.file(name)
      ? JSON.parse(await archive.file(name).async('string')) : null });
  const nlr = definitions.find(def => def.analysisClass === 'NONLINEAR_REGRESSION');
  assert.ok(nlr, 'Native fixture must contain a 4PL analysis');
  assert.equal(nlr.settings?.modelId, 'doseResponse4pl');
  assert.equal(nlr.nativeDescriptor.sourceTable.dataFormat, 'y_replicates');
  assert.ok(nlr.nativeDescriptor.sourceTable.xDataSet, 'Native X dataset identity retained');
  const realBridge = analyses.createNativeAnalysisBridge(nlr);
  assert.equal(analyses.regressionControlsForBridges([realBridge]), null,
    'Prism 4PL options not supported by Graphitix must not be approximated');
  assert.equal(realBridge.nativeDescriptor.parameters.content.confidence.ciMethod,
    'PROFILE_LIKELIHOOD');
  assert.ok(!Object.hasOwn(realBridge.nativeDescriptor, 'results'));

  const nativeStyleFixture = process.argv[2];
  if(nativeStyleFixture){
    const { inspectFile } = require('./prism-semantic-projection-fixtures.cjs');
    const { result, errors } = await inspectFile(nativeStyleFixture);
    assert.deepEqual(errors, []);
    const views = result.prismImportViews.filter(view =>
      view.prismMeta?.graphTypeSource === 'verified-native-ols-source-lineage');
    assert.equal(views.length, 4, 'Expected four independent native OLS views');
    const plotIds = new Set();
    for(const view of views){
      const selected = await inspectFile(nativeStyleFixture, {
        prismTableId: view.tableId, prismGraphId: view.graphId
      });
      assert.deepEqual(selected.errors, []);
      const styles = selected.result.prismStyle.seriesStyles;
      assert.equal(styles.length, 1);
      const style = styles[0];
      assert.equal(style.nativeFitLineColor?.hex, '#000000', view.title);
      assert.equal(style.nativeFitLineColor?.opacity, 1, view.title);
      assert.ok(Math.abs(style.nativeFitLineThickness?.cssPixels - 1.438) < 1e-9, view.title);
      plotIds.add(style.plotObjectId);
    }
    assert.equal(plotIds.size, 4, 'Each regression graph retains its own source plot');
    console.log('PASS four authentic source-qualified OLS fit appearances');
  }
  const paintRoot=process.env.GRAPHITIX_OLS_PAINT_PROBE_ROOT;
  if(paintRoot){
    const {inspectFile}=require('./prism-semantic-projection-fixtures.cjs');
    const dirs=['native-fit-source-color-probes','native-band-paint-probes','native-fit-stroke-probes'];
    const cases=[[0,'control'],[0,'source-symbol'],[0,'source-connection','#ff0000'],[1,'connection'],[1,'error'],[2,'line-width','#000000',4],[2,'error-width']];
    for(const [dir,name,color='#000000',points=2] of cases){
      const file=dirs[dir]+'/'+name+'-resaved.prism',filename=path.resolve(paintRoot,file);
      const original=fs.readFileSync(filename);
      const {result,errors}=await inspectFile(filename);
      assert.deepEqual(errors,[]);
      const style=result.prismStyle;
      assert.equal(result.prismNativeOlsGraphPlan.verifiedFitPlotIds.length,1,file);
      assert.equal(style.seriesStyles.length,1,file);
      assert.equal(style.seriesStyles[0].nativeFitLineColor.hex,color,file);
      assert.equal(style.seriesStyles[0].nativeFitLineThickness.points,points,file);
      assert.deepEqual(style.regressionTrendAppearance,{color,
        thickness:style.seriesStyles[0].nativeFitLineThickness.cssPixels,
        transparency:0,colorIntent:'explicit',pattern:'solid'},file);
      assert.deepEqual(style.regressionConfidenceAppearance,{
        boundaryMode:'curves',boundaryColor:name==='error'?'#ff0000':'#000000',
        boundaryTransparency:0,boundaryVisible:true,fillVisible:false,
        thickness:name==='error-width'?4.7896:1.9168,pattern:'dotted'},file);
      assert.deepEqual(fs.readFileSync(filename),original,file);
    }
    console.log('PASS seven OLS paint witnesses');
  }
  console.log('PASS shared Line/Scatter parameter translation, independent OLS parity, source isolation, '+
    'legacy recovery, strict unsupported options, and real Prism 4PL fail-closed');
}
main().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
