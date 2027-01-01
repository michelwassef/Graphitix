'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const summary = require('../../js/shared/summaryData.js');
const { planIndependentSummaryCopy: plan } = require('../../js/shared/tableImport.js');
const { privateWitnessTest } = require('../../test-support/privateWitness');
const PRIVATE_WITNESS_REASON = '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2027-03-31 gate=private-native-fixture-provisioning] Private native file unavailable.';
const BAR_FIXTURE_PATH = path.resolve(__dirname, '../fixtures/prism-binary/v10/controlled/individual-baseline-bar.prism');
const BAR_FIXTURE_KEY = 'GRAPHITIX_PRISM_SUMMARY_BAR_FIXTURE';
if (!process.env[BAR_FIXTURE_KEY] && fs.existsSync(BAR_FIXTURE_PATH)) process.env[BAR_FIXTURE_KEY] = BAR_FIXTURE_PATH;
const GROUPED_BAR_FIXTURE_PATH = path.resolve(__dirname, '../fixtures/prism-binary/v10/controlled/grouped-bar.prism');
const GROUPED_BAR_FIXTURE_KEY = 'GRAPHITIX_PRISM_SUMMARY_GROUPED_BAR_FIXTURE';
if (!process.env[GROUPED_BAR_FIXTURE_KEY] && fs.existsSync(GROUPED_BAR_FIXTURE_PATH)) process.env[GROUPED_BAR_FIXTURE_KEY] = GROUPED_BAR_FIXTURE_PATH;

const col = (values, excludedRows = [], flagsByRow = []) => ({ values, excludedRows, flagsByRow });
const series = (title, ...subcolumns) => ({ title, subcolumns: subcolumns.map(column => Array.isArray(column) ? col(column) : column) });
const view = (model, extra = {}) => ({ source: 'native-prism-table',
  canonicalModel: { sourceFormat: 'pzfx', tableType: 'grouped', dataFormat: 'y_sd_n', ...model }, ...extra });

function projected(p, display = 'entered') {
  return summary.projectDisplay(p.schema, p.matrix, {
    rowIds: p.matrix.map((_, i) => i), columnIds: p.matrix[0].map((_, i) => i), display,
    isExcluded: (row, col) => p.exclusions.cells.some(cell => cell.row === row && cell.col === col)
  });
}

test('SD/SEM native role formats become exact independent summary records, with or without N', () => {
  for (const [dataFormat, uncertainty, n] of [['y_sd_n', 'sd', true], ['y_se_n', 'sem', true], ['y_sd', 'sd', false], ['y_se', 'sem', false]]) {
    for (const sourceFormat of ['prism', 'pzfx']) {
      const input = view({ sourceFormat, dataFormat, sourceYSeries: [series('Control', ['10'], ['2'], ...(n ? [['6']] : [])), series('Same', ['14'], [''], ...(n ? [['']] : []))] });
      const before = JSON.stringify(input);
      const p = plan(input);
      assert.equal(p.schema.layout, 'column');
      assert.equal(p.schema.format.uncertainty, uncertainty);
      assert.equal(p.schema.format.sampleSize, n);
      assert.deepEqual(p.components, ['box']);
      assert.deepEqual(p.matrix, n ? [['Control','Same'],['10','14'],['2',''],['6','']] : [['Control','Same'],['10','14'],['2','']]);
      assert.equal(projected(p).series[0].points[0].lower, 8);
      assert.equal(projected(p).series[1].points[0].lower, null);
      const payload = summary.createIndependentPayload({ type:'box', config:{} }, p.schema, {matrix:p.matrix});
      assert.deepEqual(payload.data,p.matrix);
      assert.notEqual(payload.data,p.matrix);
      assert.equal(JSON.stringify(input),before);
    }
  }
});

test('grouped copy transposes native row conditions, retains duplicate titles, blank named conditions and cell exclusions', () => {
  const input = view({ rowTitles:series('Conditions',['Day 1','Day 2','Day 3','']), sourceYSeries:[
    series('Same',['10','','12',''],col(['2','','3',''],[2]),['6','','8','']),
    series('Same',['14','','16',''],['3','','4',''],['8','','9',''])] });
  const p = plan(input);
  assert.deepEqual(p.schema,{layout:'grouped',datasets:6,conditionsPerGroup:3,orientation:'rows',format:{version:1,kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true}});
  assert.deepEqual(p.matrix[0],['Same','','','Same','','']);
  assert.deepEqual(p.matrix[1],['Day 1','Day 2','Day 3','Day 1','Day 2','Day 3']);
  assert.deepEqual(p.matrix.slice(2),[['10','','12','14','','16'],['2','','3','3','','4'],['6','','8','8','','9']]);
  assert.deepEqual(p.exclusions.cells,[{row:3,col:2}]);
  assert.equal(projected(p).series[2].points[0].lower,null);
  assert.equal(projected(p).series[2].points[0].y,12);
});

test('XY copy preserves gaps, labels, zero errors, N and exclusions without allocating replicates', () => {
  const input = view({ tableType:'xy',xFormat:'numbers',x:series('Dose',['1','','3','4','']),
    rowTitles:series('Point',col(['a','','c','d',''],[2])),sourceYSeries:[
      series('A',['10','','14','16',''],col(['2','','0','3',''],[3]),['6','','9007199254740991','8',''])] });
  const p = plan(input);
  assert.deepEqual(p.components,['scatter']);
  assert.equal(p.schema.layout,'xy-labelled');
  assert.deepEqual(p.matrix,[['Point','Dose','A','',''],['a','1','10','2','6'],['','','','',''],['c','3','14','0','9007199254740991'],['d','4','16','3','8']]);
  assert.deepEqual(p.exclusions.cells,[{row:3,col:0},{row:4,col:3}]);
  const points = projected(p).series[0].points;
  assert.equal(points[1],null);
  assert.equal(points[2].lower,14);
  assert.equal(points[2].label,undefined);
  assert.equal(points[3].lower,null);
  const plain = plan(view({...input.canonicalModel,rowTitles:null}));
  assert.deepEqual(plain.components,['scatter','line']);
  assert.equal(plain.schema.layout,'xy');
});

test('absolute PZFX limits and offset transports map to lower/upper in the correct order', () => {
  const cases = [
    view({dataFormat:'y_high_low',sourceYSeries:[series('A',['10'],['13'],['8'])]}),
    view({dataFormat:'y_plus_minus',sourceYSeries:[series('A',['10'],['3'],['2'])]}),
    view({sourceFormat:'prism',dataFormat:'y_high_low',sourceYSeries:[series('A',['10'],['3'],['2'])]}, {nativeCsvIntervalEncoding:'offsets-from-estimate'})
  ];
  for (const input of cases) {
    const before = JSON.stringify(input);
    const p = plan(input);
    assert.equal(p.schema.format.center,'estimate');
    assert.equal(p.schema.format.uncertainty,'limits');
    assert.deepEqual(p.matrix.slice(1).map(row=>Number(row[0])),[10,8,13]);
    assert.equal(projected(p).series[0].points[0].lower,8);
    assert.equal(projected(p).series[0].points[0].upper,13);
    assert.equal(JSON.stringify(input),before);
  }
});

test('offset copies retain individual native flags without propagating a center exclusion to other roles', () => {
  const p = plan(view({dataFormat:'y_plus_minus',sourceYSeries:[series('A',col(['10'],[0]),['3'],col(['2'],[0]))]}));
  assert.deepEqual(p.matrix.slice(1),[['10'],[8],[13]]);
  assert.deepEqual(p.exclusions.cells,[{row:1,col:0},{row:2,col:0}]);
  assert.equal(projected(p).series[0].points[0],null);
});

test('unsupported roles, malformed records and unknown native encodings fail closed', () => {
  const base = {sourceYSeries:[series('A',['10'],['2'],['6'])]};
  for (const model of [
    {...base,dataFormat:'y_replicates'}, {...base,dataFormat:'y_cv_n'},
    {...base,sourceFormat:'prism',dataFormat:'y_high_low'},
    {...base,sourceFormat:'prism',dataFormat:'y_plus_minus'},
    {...base,tableType:'survival'}, {...base,xCoordinate:{unit:'days'}},
    {...base,tableType:'xy',x:series('X',[1],[2])},
    {...base,tableType:'xy',x:series('X',['date'])},
    {...base,sourceYSeries:[series('A',['10'],['2'])]},
    {...base,sourceYSeries:[series('A',['10'],['-2'],['6'])]},
    {...base,sourceYSeries:[series('A',['10'],['2'],['6.1'])]},
    {...base,sourceYSeries:[series('A',col(['10'],[],[['CENSORED']]),['2'],['6'])]},
    {...base,sourceYSeries:[series('A',[''],[''],[''])]},
    {...base,dataFormat:'y_plus_minus',sourceYSeries:[series('A',[''],['3'],['2'])]},
    {...base,dataFormat:'y_plus_minus',sourceYSeries:[series('A',['10'],['-3'],['2'])]},
    {...base,tableType:'column',sourceYSeries:[series('A',['10','11'],['2','3'],['6','7'])]}
  ]) assert.throws(() => plan(view(model)),Error,JSON.stringify(model));
  assert.throws(() => plan(view(base,{physicalRows:[[10,2,6,'unmapped']]})),/unmapped/);
  assert.throws(() => plan(view({...base,sourceYSeries:Array.from({length:101},()=>base.sourceYSeries[0])})),/1–100/);
});

test('grouped summary copies retain a numeric zero condition label', () => {
  const p=plan(view({rowTitles:series('Time',[0,1]),sourceYSeries:[series('Control',[10,12],[2,3],[6,6])]}));
  assert.equal(String(p.matrix[1][0]),'0');
  assert.equal(String(p.matrix[1][1]),'1');
});

test('verified native graph projection retains selected source identities, not duplicate titles', () => {
  const typedSeries = id => ({title:'Same',subcolumns:[['10'],['2'],['6']].map((values, i)=>({values, source:{datasetUid:id, replicateIndex:i}}))});
  const a = typedSeries('A'), b = typedSeries('B'), c = typedSeries('C');
  c.subcolumns[0].values = ['30']; b.subcolumns[0].values = ['20'];
  const input = view({sourceFormat:'prism',tableType:'column',sourceYSeries:[a,b,c]}, {summaryGraphCopies:[{
    id:'graph',title:'Subset',component:'box',graphType:'bar',datasetIds:['C','A'],settings:{metric:'entered'}
  }]});
  const before = JSON.stringify(input);
  assert.deepEqual(plan(input).matrix,[['Same','Same','Same'],['10','20','30'],['2','2','2'],['6','6','6']]);
  const selected = plan(input,'graph');
  assert.deepEqual(selected.matrix,[['Same','Same'],['30','10'],['2','2'],['6','6']]);
  assert.deepEqual(selected.components,['box']);
  assert.equal(selected.graph.settings.metric,'entered');
  selected.graph.settings.metric='none';
  assert.equal(JSON.stringify(input),before);
  assert.throws(()=>plan(input,'missing'),/no verified summary projection/);
  input.summaryGraphCopies[0].datasetIds=['C','C'];
  assert.throws(()=>plan(input,'graph'),/identities/);
  input.summaryGraphCopies[0].datasetIds=['C','A'];
  c.subcolumns[1].source.datasetUid='B';
  assert.throws(()=>plan(input,'graph'),/identities/);
});

privateWitnessTest(test, BAR_FIXTURE_KEY, 'file', PRIVATE_WITNESS_REASON)('native graph admission requires real graph family, exact plot identities and compatible summary roles', async () => {
  const JSZip = require('../../libs/jszip.min.js');
  const binary = require('../../js/shared/prismBinary.js');
  const {describeIndependentSummaryGraph: describe} = require('../../js/shared/tableImport.js');
  const zip = await JSZip.loadAsync(fs.readFileSync(BAR_FIXTURE_PATH));
  const doc = JSON.parse(await zip.file('document.json').async('string'));
  const id = doc.sheets.graphs[0];
  const graph = { ...JSON.parse(await zip.file(`graphs/${id}/sheet.json`).async('string')), id };
  const bytes = await zip.file(`graphs/${id}/data.bin`).async('uint8array');
  const info = await binary.inspect(bytes, bytes => require('../../libs/pako.min.js').inflate(bytes));
  const ids = graph.inputDataSets;
  const plots = ids.map((_id,i)=>info.seriesPlotModes.find(mode=>mode.dataSetIndex===i).plotObjectId);
  const input = view({sourceFormat:'prism',tableType:'column',sourceYSeries:ids.map(uid=>({title:'Same',subcolumns:[['10'],['2'],['6']].map(values=>({values,source:{datasetUid:uid}}))}))}, {dataShape:{kind:'entered-summary',columnRoles:['mean','sd','n']}});
  const descriptor = describe(input,graph,info,plots);
  assert.equal(descriptor?.graphType,'bar');
  assert.equal(descriptor.settings.metric,'entered');
  assert.deepEqual(descriptor.datasetIds,ids);
  assert.equal(describe(input,graph,info,[...plots].reverse()),null);
  assert.equal(describe(input,graph,null,plots),null);
  assert.equal(describe(input,graph,{...info,seriesPlotModes:info.seriesPlotModes.map(mode=>({...mode,individualValues:true}))},plots),null);
  const converted = describe({...input,dataShape:{kind:'entered-summary',columnRoles:['mean','sem','n']}},graph,info,plots);
  assert.equal(converted?.settings.metric,'sd');
  assert.equal(describe({...input,dataShape:{kind:'entered-summary',columnRoles:['mean','sem']}},graph,info,plots),null);
  assert.equal(descriptor.presentation.seriesStyles.length,ids.length);
  assert.deepEqual(descriptor.presentation.seriesStyles.map(style=>style.dataSetId),ids);
  assert.ok(descriptor.presentation.seriesStyles.every(style=>style.plotObjectId != null));
  assert.equal(describe(input,graph,{...info,seriesStyles:info.seriesStyles.map((style,index)=>index===0?{...style,plotObjectId:'unbound-plot'}:style)},plots),null);
  assert.equal(describe(input,{...graph,inputDataSets:[ids[0],ids[0],ids[2]]},info,plots),null);
});

test('shared XY axis projection preserves ranges, independent grids and persisted axis representation', () => {
  const projection = require('../../js/shared/prismSemanticProjection.js');
  const tableImport = require('../../js/shared/tableImport.js');
  if(typeof window === 'undefined') global.window = global;
  require('../../js/shared/chartStyle.js');
  require('../../js/shared/gridControls.js');
  const chartStyle = Shared.chartStyle;
  const native = {
    axisThickness: {points: 2}, axisColor:'#123456',
    axisScales:{x:{type:'log',base:2},primaryY:{type:'linear'}},
    axisRanges:{x:{manual:true,min:1,max:4,tickStart:1,majorTickInterval:1},
      primaryY:{manual:false,min:-10,max:30,tickStart:0,majorTickInterval:10}},
    axisOrigins:{x:'minimum',primaryY:'zero'},
    axisFrameGrid:{gridAxes:{x:true,y:false},showFrame:true},
    axisTickLengths:{x:{lengthPx:6},y:{lengthPx:8}},
    axisNumberFormats:{x:{notation:'scientific'},primaryY:{notation:'decimal'}},
    axisGeometry:{x:{cssPixelsAt96Dpi:240},y:{cssPixelsAt96Dpi:180}},
    axisTextStyles:{x:{fontSizePt:14,bold:false,italic:true}},
    legendVisible:false, gridStyle:{color:'#abcdef',transparency:31}
  };
  const presentation={axisStyle:tableImport.resolvePrismAxisStyle(native),fontStyles:tableImport.resolvePrismFontStyles(native),legendVisible:native.legendVisible,gridStyle:native.gridStyle};
  const before=JSON.stringify(presentation);
  const normalizers={normalizeLogBase:chartStyle.normalizeLogBase,normalizeAutoRangeHint:chartStyle.axisTicks.normalizeAutoRangeHint,
    normalizeGridStyle:(value,thickness)=>Shared.gridControls.sanitizeStyle(value,{color:'#888888',pattern:'solid',transparency:0,thickness})};
  for(const component of ['line','scatter']){
    const initial={strokeWidth:1,color:'#000000',x:{},y:{}};
    const raw=projection.projectXYAxisSettings({component,currentSettings:initial,axisStyle:presentation.axisStyle,...normalizers});
    const typed={ ...projection.projectXYOriginControls(presentation.axisStyle), ...projection.projectXYRangeControls(component,presentation.axisStyle),
      ...projection.projectXYGraphVisibility({style:native,axisStyle:presentation.axisStyle}),
      axis:projection.serializeXYAxisSettings(component,raw),fontStyles:JSON.parse(JSON.stringify(presentation.fontStyles)),
      gridStyle:normalizers.normalizeGridStyle(native.gridStyle,initial.strokeWidth) };
    assert.deepEqual(typed.axis.gridAxes,{x:true,y:false});
    assert.equal(typed.showGrid,true);assert.equal(typed.showFrame,true);assert.equal(typed.showLegend,false);
    assert.equal(typed.logX,true);assert.equal(typed.logY,false);
    assert.equal(Number(typed.xMin),2);assert.equal(Number(typed.xMax),16);
    assert.equal(typed.yMin,'');assert.equal(typed.yMax,'');
    assert.equal(typed.axis.logBaseX,2);assert.equal(typed.axis.tickStartX,2);
    assert.equal(typed.axis.tickStartY,0);assert.equal(typed.axis.autoRangeHintY.min,-10);
    assert.deepEqual(typed.axis.prismAxisTargetPx,{x:240,y:180});
    assert.equal(typed.gridStyle.thickness,1);assert.equal(typed.gridStyle.transparency,31);
    assert.equal(typed.fontStyles.xTick.fontSize,'14pt');assert.equal(typed.fontStyles.xTick.fontStyle,'italic');
    typed.fontStyles.xTick.fontSize='2pt';typed.axis.gridAxes.x=false;
    assert.equal(JSON.stringify(presentation),before);
    assert.deepEqual(initial,{strokeWidth:1,color:'#000000',x:{},y:{}});
  }
});

test('physical XY paint uses ordinary owner fields, not the historical nominal projection', () => {
  const projection=require('../../js/shared/prismSemanticProjection.js');
  const tableImport=require('../../js/shared/tableImport.js');
  const paint=require('../../js/shared/prismCapabilities.js').projectCalibratedXYTickPaint({strokeUnits:12,codes:{x:3,y:4}});
  if(typeof window==='undefined') global.window=global;
  require('../../js/shared/chartStyle.js');
  const native={axisThickness:{points:1},axisTickLengths:{x:{lengthPx:8},y:{lengthPx:10}},calibratedXYTickPaint:paint};
  const before=JSON.stringify(native);
  const normalizers={normalizeLogBase:Shared.chartStyle.normalizeLogBase,normalizeAutoRangeHint:Shared.chartStyle.axisTicks.normalizeAutoRangeHint};
  for(const component of ['line','scatter']){
    const initial={strokeWidth:1,x:{},y:{}};
    const axisStyle=tableImport.resolvePrismAxisStyle(native);
    const owner=projection.projectXYAxisSettings({component,currentSettings:initial,axisStyle,...normalizers});
    const serialized=projection.serializeXYAxisSettings(component,owner);
    assert.equal(serialized.strokeWidth,1.92);
    assert.equal(serialized.majorTickLengthX,7.2);
    assert.equal(serialized.majorTickLengthY,9.6);
    assert.equal(serialized.minorTickLengthPercentX,100*22/45);
    assert.equal(serialized.minorTickLengthPercentY,50);
    assert.equal(serialized.minorTickStrokeY,'axis');
    assert.equal(serialized.tickLengthReferenceX,'edge');
    const receipt=projection.readXYAxisOwner({component,style:native,axisStyle,axisSettings:owner,controls:{}});
    assert.equal(receipt.applied.filter(row=>row.sourcePath.startsWith('graph.axes.calibratedTickPaint.')).length,9);
    assert.deepEqual(receipt.ambiguous,[]);
    const legacyStyle=tableImport.resolvePrismAxisStyle({...native,calibratedXYTickPaint:null});
    const legacy=projection.serializeXYAxisSettings(component,projection.projectXYAxisSettings({component,currentSettings:owner,axisStyle:legacyStyle,...normalizers}));
    assert.equal(legacy.majorTickLengthX,8);
    assert.equal(legacy.strokeWidth,1.9168);
    assert.equal(Object.hasOwn(legacy,'tickLengthReferenceX'),false);
    assert.equal(Object.hasOwn(legacy,'minorTickLengthPercentX'),false);
    assert.equal(Object.hasOwn(legacy,'minorTickStrokeX'),false);
    assert.equal(JSON.stringify(native),before);
    assert.deepEqual(initial,{strokeWidth:1,x:{},y:{}});
  }
});

test('workspace admission reuses the verified typed plan without changing native raw admission', () => {
  const {planPrismWorkspaceImport} = require('../../js/shared/tableImport.js');
  const native = view({sourceFormat:'prism',tableType:'column',sourceYSeries:[{
    title:'Control',subcolumns:[['10'],['2'],['6']].map(values=>({values,source:{datasetUid:'A'}}))
  }]}, {sheetId:'summary',summaryGraphCopies:[{id:'s',title:'Summary graph',component:'box',graphType:'bar',datasetIds:['A'],settings:{metric:'entered'},presentation:{title:'Summary graph'}}]});
  const raw = {tableId:'raw',graphId:'r',prismMeta:{supported:true,component:'line'}};
  const unsupported = {tableId:'summary',graphId:'s',prismMeta:{supported:false,component:'',unsupportedReason:'Entered summary'}};
  const tables = [{id:'raw',prismMeta:raw.prismMeta},{id:'summary',prismMeta:unsupported.prismMeta}];
  const input = {prismTables:tables,prismImportViews:[raw,unsupported],prismNativeTableViews:[native]};
  const before=JSON.stringify(input);
  const result=planPrismWorkspaceImport(input);
  assert.equal(result.views[0],raw);
  assert.equal(result.views[1].prismMeta.adapter,'prism-independent-summary');
  assert.equal(result.views[1].prismMeta.supported,true);
  assert.deepEqual(result.views[1].summaryPlan,plan(native,'s'));
  assert.deepEqual(result.tables,[tables[0]]);
  assert.deepEqual(result.nativeTableViews,[]);
  assert.equal(JSON.stringify(input),before);
  assert.equal(input.prismImportViews[1].prismMeta.supported,false);
  // An unsupported sibling must retain access to the original read-only table.
  const partial=planPrismWorkspaceImport({...input,prismImportViews:[raw,unsupported,{...unsupported,graphId:'missing'}]});
  assert.deepEqual(partial.tables,tables);
  assert.deepEqual(partial.nativeTableViews,[native]);
  assert.equal(partial.views[2].prismMeta.supported,false);
  // Duplicate inventory identities and cross-table aliases are never admitted.
  for(const views of [[raw,unsupported,{...unsupported}], [raw,{...unsupported,tableId:'other'}]]){
    const rejected=planPrismWorkspaceImport({...input,prismImportViews:views});
    assert.ok(rejected.views.every(item=>!item.summaryPlan));
    assert.deepEqual(rejected.nativeTableViews,[native]);
  }
  const invalid=JSON.parse(JSON.stringify(input));invalid.prismNativeTableViews[0].canonicalModel.sourceYSeries[0].subcolumns[1].values=['-1'];
  const rejected=planPrismWorkspaceImport(invalid);
  assert.match(rejected.views[1].prismMeta.unsupportedReason,/Invalid summary value/);
  assert.equal(rejected.views[1].prismMeta.supported,false);
  assert.deepEqual(rejected.nativeTableViews,invalid.prismNativeTableViews);
});

test('native numeric metadata is not an exclusion or missing-value flag', () => {
  const numeric = (values, flags, role = 'y') => ({
    ...col(values, [], values.map(() => flags)),
    source: { role, provenance: { valueType: 'real', commonFlags: flags } }
  });
  const input = view({sourceFormat:'prism',tableType:'xy',xFormat:'numbers',
    x:series('Hours',numeric(['0','6'],['NUMERIC','NOTCONV'],'x')),
    sourceYSeries:[series('Control',numeric(['45.9','56'],['NUMERIC']),
      numeric(['6.3','5.4'],['NUMERIC','POSITIVE']),
      numeric(['4','5'],['NUMERIC','INTEGER','POSITIVE']))]});
  const before = JSON.stringify(input);
  const p = plan(input);
  assert.deepEqual(p.matrix,[['Hours','Control','',''],['0','45.9','6.3','4'],['6','56','5.4','5']]);
  assert.deepEqual(p.exclusions,{rows:[],cols:[],cells:[]});
  assert.equal(JSON.stringify(input),before);
  const bad = structuredClone(input);
  bad.canonicalModel.sourceYSeries[0].subcolumns[0].flagsByRow[0].push('NOTCONV');
  assert.throws(()=>plan(bad),/native flags/);
  bad.canonicalModel.sourceYSeries[0].subcolumns[0].flagsByRow[0] = ['UNKNOWN_ATTRIBUTE'];
  assert.throws(()=>plan(bad),/native flags/);
  const negative = structuredClone(input);
  negative.canonicalModel.sourceYSeries[0].subcolumns[1].values[0] = '-2';
  assert.throws(()=>plan(negative),/Invalid summary value/);
});


test('native summary source projection retains complete physical roles, excluded cells and reordered graph subsets', () => {
  const linked = require('../../js/shared/linkedDatasets.js');
  const typed = (id, values, start) => ({title:'Same',subcolumns:values.map((v,i)=>({
    values:v, excludedRows:id==='B' && i===1 ? [1] : [],
    source:{transport:'prism',tableUid:'table',datasetUid:id,role:'y',subcolumnIndex:i,physicalColumn:start+i},
    flagsByRow:id==='B' && i===1 ? [[],['EXCLUDED']] : []
  }))});
  const native = view({sourceFormat:'prism',rowTitles:{title:'Conditions',subcolumns:[{values:['Day 1','Day 2'],source:{transport:'prism',tableUid:'table',datasetUid:'labels',role:'row-title',subcolumnIndex:0,physicalColumn:0}}]},
    sourceYSeries:[typed('A',[[10,11],[2,3],[6,7]],1),typed('B',[[20,21],[4,5],[8,9]],4),typed('C',[[30,31],[6,7],[10,11]],7)]},
    {sheetId:'sheet',summaryGraphCopies:[{id:'one',component:'box',graphType:'bar',datasetIds:['B','A']},{id:'two',component:'box',graphType:'bar',datasetIds:['B']}]});
  const views = native.summaryGraphCopies.map(g=>({tableId:'sheet',graphId:g.id,prismMeta:{supported:false}}));
  const before = JSON.stringify(native);
  const result = require('../../js/shared/tableImport.js').planPrismWorkspaceImport({prismImportViews:views,prismTables:[{id:'sheet',prismMeta:{supported:false}}],prismNativeTableViews:[native]});
  const [a,b] = result.views.map(v=>v.summaryPlan);
  assert.ok(a && b);
  assert.equal(a.sourceTable.data,b.sourceTable.data,'one immutable-by-contract import-scoped physical source');
  assert.deepEqual(a.sourceTable.data[1],['Day 1',10,2,6,20,4,8,30,6,10]);
  assert.deepEqual(a.matrix,[['Same','','Same',''],['Day 1','Day 2','Day 1','Day 2'],[20,21,10,11],[4,5,2,3],[8,9,6,7]]);
  assert.deepEqual(a.matrix,linked.projectData(a.sourceTable.data,a.sourceTable.projection));
  assert.equal(a.sourceTable.projection.hasRepeatedCells,true);
  const cell = a.sourceTable.sourceCells[3][1];
  assert.equal(cell.datasetUid,'B');assert.equal(cell.physicalRow,1);assert.equal(cell.physicalColumn,5);
  assert.equal(cell.provenance.summaryRole,'sd');assert.deepEqual(cell.flags,['EXCLUDED']);
  assert.deepEqual(a.exclusions.cells,[{row:3,col:1}]);
  assert.equal(a.sourceTable.sourceColumns[6].summaryRole,'n');
  assert.deepEqual(result.nativeTableViews,[native],'unplotted C retains the unsupported-table inventory');
  assert.equal(result.tables.length,1);
  a.matrix[2][0]=999;
  assert.equal(b.matrix[2][0],20);assert.equal(a.sourceTable.data[1][4],20);
  assert.equal(JSON.stringify(native),before);
  const covered = structuredClone(native);covered.summaryGraphCopies[1].datasetIds=['B','C'];
  const complete = require('../../js/shared/tableImport.js').planPrismWorkspaceImport({prismImportViews:views,prismTables:[{id:'sheet',prismMeta:{supported:false}}],prismNativeTableViews:[covered]});
  assert.deepEqual(complete.nativeTableViews,[]);assert.deepEqual(complete.tables,[]);
});

test('generated summary headers remain local and zero-valued native labels retain their coordinates', () => {
  const native = view({sourceFormat:'prism',rowTitles:{title:'',subcolumns:[{values:[0,''],source:{datasetUid:'label',role:'row-title'}}]},
    sourceYSeries:[{title:'',subcolumns:[[1,2],[0,1],[3,4]].map((values,i)=>({values,source:{datasetUid:'Y',subcolumnIndex:i}}))}]},
    {summaryGraphCopies:[{id:'g',component:'box',graphType:'bar',datasetIds:['Y']}]});
  const p = plan(native,'g');
  assert.equal(p.matrix[0][0],'Group 1');
  assert.equal(p.matrix[1][0],0);assert.equal(p.matrix[1][1],'Condition 2');
  assert.equal(p.sourceTable.projection.cells[0][0],null);
  assert.notEqual(p.sourceTable.projection.cells[1][0],null);
  assert.equal(p.sourceTable.projection.cells[1][1],null);
});

// The native physical table is not an editor schema. Box transposes its
// roles and each graph can select and reorder a different set of datasets.
function linkedSummaryFixture(){
  const sourceYSeries = ['A','B','C'].map((id,i)=>({title:'Same',subcolumns:[[10+i,20+i],[2+i,3+i],[6+i,7+i]].map((values,j)=>({values,
    source:{transport:'prism',tableUid:'table',datasetUid:id,role:'y',subcolumnIndex:j,physicalColumn:1+i*3+j}}))}));
  const native = view({sourceFormat:'prism',rowTitles:{title:'Conditions',subcolumns:[{values:['Day 1','Day 2'],source:{transport:'prism',tableUid:'table',datasetUid:'labels',role:'row-title',physicalColumn:0,subcolumnIndex:0}}]},sourceYSeries},
    {sheetId:'sheet',summaryGraphCopies:[{id:'one',component:'box',graphType:'bar',datasetIds:['B','A']},{id:'two',component:'box',graphType:'bar',datasetIds:['B']}]});
  const plans = ['one','two'].map(id=>plan(native,id));
  const tabs = plans.map((p,i)=>({id:`tab-${i}`,title:`Graph ${i}`,type:'box',payload:summary.createIndependentPayload({type:'box',config:{color:i?'blue':'red'}},p.schema,{matrix:p.matrix})}));
  const linked = require('../../js/shared/linkedDatasets.js');
  const store = linked.createStore({tabs},{admitProjectedSummarySource:true});
  const bind = (i,key='project:sheet')=>store.importView(tabs[i],{sourceKey:key,...plans[i].sourceTable});
  return {linked,store,tabs,plans,bind,native};
}

test('native summary source uses the raw linked transaction with typed role admission and subset isolation',()=>{
  const {store,tabs,plans,bind,linked}=linkedSummaryFixture();
  assert.throws(()=>linked.createStore({tabs}).importView(tabs[0],{sourceKey:'source',...plans[0].sourceTable}),/certified/);
  bind(0);bind(1);const id=tabs[0].datasetId;
  assert.equal(id,tabs[1].datasetId);assert.equal(store.datasetCount(),1);
  const before=store.get(id);
  const commit=changes=>store.commit({datasetId:id,originTabId:tabs[1].id,expectedRevision:store.get(id).revision,changes});
  assert.throws(()=>commit([{row:1,col:5,value:-1}]),/role mapping or value/);
  assert.throws(()=>commit([{row:1,col:6,value:2.5}]),/role mapping or value/);
  assert.throws(()=>commit([{row:1,col:1,value:99}]),/outside/);
  assert.throws(()=>commit([{row:1,col:4,value:12},{row:1,col:4,value:13}]),/Conflicting/);
  assert.equal(store.get(id),before);
  const tx=commit([{row:1,col:4,value:100},{row:1,col:5,value:0},{row:1,col:6,value:9}]);
  const matrices=tabs.map(t=>linked.projectPayload(t.payload,tx.after.cells,{binding:t.dataBindings[0]}));
  assert.deepEqual(matrices.map(p=>[p.data[2][0],p.data[3][0],p.data[4][0]]),[[100,0,9],[100,0,9]]);
  assert.deepEqual(matrices.map(p=>p.config.color),['red','blue']);
  assert.equal(tx.after.cells[1][7],before.cells[1][7]);
  assert.throws(()=>store.replace({datasetId:id,expectedRevision:1,originTabId:tabs[0].id,data:before.cells}),/structural/);
  assert.throws(()=>store.commit({datasetId:id,expectedRevision:1,originTabId:tabs[0].id,changes:[],appendRows:1}),/structure/);
  const restore=(from,to)=>store.restore({datasetId:id,expectedCells:from.cells,cells:to.cells,rowIds:to.rowIds,columnIds:to.columnIds});
  restore(tx.after,tx.before);assert.deepEqual(store.get(id).cells,before.cells);
  restore(tx.before,tx.after);assert.deepEqual(store.get(id).cells,tx.after.cells);
});

test('native summary admission rejects wrong role mapping, mixed raw owners and inconsistent source matrices',()=>{
  const {store,tabs,plans,bind}=linkedSummaryFixture();
  const corrupt=structuredClone(plans[0].sourceTable);
  // Mean and SD are both numeric, but interchanging them is not a valid projection.
  [corrupt.projection.cells[2][0],corrupt.projection.cells[3][0]]=[corrupt.projection.cells[3][0],corrupt.projection.cells[2][0]];
  assert.throws(()=>store.importView(tabs[0],{sourceKey:'project:sheet',...corrupt}),/role mapping/);
  const malformed=structuredClone(plans[0].sourceTable);
  malformed.projection.summaryRoles[8]='n'; // hidden C must still have a complete physical block
  assert.throws(()=>store.importView(tabs[0],{sourceKey:'project:sheet',...malformed}),/physical role blocks/);
  assert.equal(store.datasetCount(),0);bind(0);
  const raw={id:'raw',type:'box',payload:{type:'box',data:[['X'],[1]],config:{}}};tabs.push(raw);
  assert.throws(()=>store.importView(raw,{sourceKey:'project:sheet',data:plans[0].sourceTable.data}),/input kind/);
  const conflict=structuredClone(plans[1].sourceTable);conflict.data[1][7]=999;
  assert.throws(()=>store.importView(tabs[1],{sourceKey:'project:sheet',...conflict}),/Conflicting native/);
  assert.equal(tabs[1].datasetId,undefined);assert.equal(store.datasetCount(),1);
});

test('native summary projection round-trips the single physical source and distinct typed owners through full and lite archives',async()=>{
  const {store,tabs,bind,linked}=linkedSummaryFixture();bind(0);bind(1);
  const id=tabs[0].datasetId;
  store.commit({datasetId:id,originTabId:tabs[0].id,expectedRevision:0,changes:[{row:2,col:5,value:7}]});
  const record=store.get(id);
  const snapshots=tabs.map(t=>({...t,linkedSourceData:record.cells,linkedSourceRows:{ids:record.rowIds,nextId:record.nextRowId},linkedSourceColumns:{ids:record.columnIds,nextId:record.nextColumnId},payload:linked.projectPayload(t.payload,record.cells,{binding:t.dataBindings[0]})}));
  global.JSZip=require('../../libs/jszip.min.js');require('../../js/shared/graphArchive.js');
  const archive=global.Shared.graphArchive;
  for(const payloadMode of ['full','lite']){
    const blob=await archive.buildArchiveBlob({tabs:snapshots,useWorker:false,payloadMode});
    const result=await archive.parseArchiveBuffer(await blob.arrayBuffer());
    assert.equal(result.manifest.version,6);assert.equal(result.manifest.datasets.length,1);
    assert.equal(result.manifest.datasets[0].schema,undefined);
    const reopened=result.session.tabs;
    assert.deepEqual(reopened.map(t=>t.payload.data),snapshots.map(t=>t.payload.data));
    assert.deepEqual(reopened.map(t=>t.payload.config.inputData),snapshots.map(t=>t.payload.config.inputData));
    assert.deepEqual(reopened.map(t=>t.payload.config.color),['red','blue']);
    assert.throws(()=>linked.createStore({tabs:reopened}).validateTabs(reopened),/certified/);
    const reloaded=linked.createStore({tabs:reopened},{admitProjectedSummarySource:true});reloaded.rebuildFromTabs();
    assert.deepEqual(reloaded.get(id).cells,record.cells);assert.deepEqual(reloaded.get(id).rowIds,record.rowIds);
    const stale=structuredClone(snapshots);
    stale[0].payload.data[2][0]=9999;
    assert.throws(()=>linked.createStore({tabs:stale},{admitProjectedSummarySource:true}).validateTabs(stale),/differs from its source projection/);
  }
});


test('mapped grid batches reject conflicting repeated native coordinates before either edit or paste is applied',()=>{
  const {linked,plans}=linkedSummaryFixture();
  const projection=plans[0].sourceTable.projection;
  assert.equal(projection.cells[1][0],projection.cells[1][2]);
  const allowed=(r,c)=>Array.isArray(projection.cells[r]) && c>=0 && c<projection.cells[r].length;
  const validate=()=>linked.createProjectionEditValidator(projection,allowed);
  let accepts=validate();
  assert.equal(accepts(1,0,'Day 1'),true);
  assert.equal(accepts(1,2,'Changed'),false);
  accepts=validate();
  assert.equal(accepts(1,0,'Changed'),true);
  assert.equal(accepts(1,2,'Changed'),true);
  assert.equal(accepts(999,0,'Out of bounds'),false);
  // The same preflight is source-kind independent, including raw projections.
  const {summaryRoles,...raw}=projection;
  const rawAccepts=linked.createProjectionEditValidator(raw,allowed);
  assert.equal(rawAccepts(1,0,'First'),true);
  assert.equal(rawAccepts(1,2,'Second'),false);
});

test('native typed XY projections reuse one source across Scatter and Line for SD and SEM with or without N',()=>{
  const linked=require('../../js/shared/linkedDatasets.js');
  for(const [format,roles] of [['y_sd_n',['mean','sd','n']],['y_se_n',['mean','sem','n']],['y_sd',['mean','sd']],['y_se',['mean','sem']]]){
    const native=view({sourceFormat:'prism',tableType:'xy',xFormat:'numbers',dataFormat:format,
      x:{title:'Dose',subcolumns:[{values:[0,1,2],source:{datasetUid:'X',role:'x'}}]},
      sourceYSeries:['A','B'].map((id,i)=>({title:id,subcolumns:roles.map((_,j)=>({values:j===0?[10+i,20+i,30+i]:j===1?[1,2,3]:[5,6,7],source:{datasetUid:id,subcolumnIndex:j}}))}))},
      {summaryGraphCopies:[{id:'scatter',component:'scatter',graphType:'scatter',datasetIds:['A','B']},{id:'line',component:'line',graphType:'line',datasetIds:['B']}]});
    const plans=['scatter','line'].map(id=>plan(native,id));
    const tabs=plans.map((p,i)=>({id:`t${i}`,type:p.graph.component,payload:summary.createIndependentPayload({type:p.graph.component,config:{lineWidth:i+1}},p.schema,{rows:p.matrix.length-1,matrix:p.matrix})}));
    const store=linked.createStore({tabs},{admitProjectedSummarySource:true});
    tabs.forEach((t,i)=>store.importView(t,{sourceKey:'p:xy',...plans[i].sourceTable}));
    const source=store.get(tabs[0].datasetId);
    assert.deepEqual(plans[0].sourceTable.projection.summaryRoles,['x',...roles,...roles]);
    const transaction=store.commit({datasetId:source.id,originTabId:tabs[1].id,expectedRevision:0,changes:[{row:1,col:0,value:0.25},{row:1,col:1+roles.length,value:99}]});
    const a=linked.projectPayload(tabs[0].payload,transaction.after.cells,{binding:tabs[0].dataBindings[0]});
    const b=linked.projectPayload(tabs[1].payload,transaction.after.cells,{binding:tabs[1].dataBindings[0]});
    assert.equal(a.data[1][0],0.25);assert.equal(b.data[1][0],0.25);
    assert.equal(a.data[1][1+roles.length],99);assert.equal(b.data[1][1],99);
    assert.equal(a.config.lineWidth,1);assert.equal(b.config.lineWidth,2);
    assert.throws(()=>store.restore({datasetId:source.id,expectedCells:transaction.after.cells,cells:source.cells,rowIds:[...source.rowIds].reverse(),columnIds:source.columnIds}),/physical source identities/);
    assert.equal(store.get(source.id),transaction.after);
  }
});

test('store-owned fixed summary mapping is immutable and survives ordinary source revisions',()=>{
  const {store,tabs,bind,linked}=linkedSummaryFixture();bind(0);bind(1);
  const tab=tabs[0], id=tab.datasetId, projection=tab.dataBindings[0].projection;
  assert.ok(Object.isFrozen(projection));
  assert.ok(Object.isFrozen(projection.cells));
  assert.ok(Object.isFrozen(projection.cells[2]));
  assert.ok(Object.isFrozen(projection.local[0]));
  assert.ok(Object.isFrozen(projection.summaryRoles));
  assert.throws(()=>{projection.cells[2][0]=projection.cells[3][0];},TypeError);
  for(const [revision,value] of [[0,100],[1,101]]){
    const tx=store.commit({datasetId:id,originTabId:tab.id,expectedRevision:revision,changes:[{row:1,col:4,value}]});
    const projected=linked.projectBinding(tab.payload,tab.dataBindings[0],tx.after);
    assert.equal(projected.binding.projection,projection);
    tab.dataBindings[0]=projected.binding;
    tab.payload=linked.projectPayload(projected.payload,tx.after.cells,{binding:projected.binding});
    assert.equal(tab.payload.data[2][0],value);
  }
  assert.throws(()=>store.commit({datasetId:id,originTabId:tab.id,expectedRevision:2,changes:[{row:1,col:5,value:-1}]}),/role mapping or value/);
});

test('fixed summary projection permits blank grid padding but rejects nonblank cells outside its geometry',()=>{
  const {plans}=linkedSummaryFixture();
  const p=plans[0], padded=p.matrix.map(row=>[...row,'']);
  padded.push(Array(padded[0].length).fill(''));
  assert.deepEqual(summary.sourceMatrix(p.schema,padded,{fixedRows:p.matrix.length}),p.matrix);
  padded.at(-1)[0]=42;
  assert.throws(()=>summary.sourceMatrix(p.schema,padded,{fixedRows:p.matrix.length}),/outside/);
  assert.throws(()=>summary.sourceMatrix(p.schema,p.matrix,{fixedRows:p.matrix.length+1}),/geometry/);
  const xy={layout:'xy',datasets:1,format:{version:1,kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true}};
  const matrix=[['X','A','',''],[0,10,2,4],['','','','']];
  assert.deepEqual(summary.sourceMatrix(xy,matrix,{fixedRows:2}),matrix.slice(0,2));
  matrix[2][1]=100;
  assert.throws(()=>summary.sourceMatrix(xy,matrix,{fixedRows:2}),/outside/);
});


test('native summary admission rejects same-role cells borrowed from another dataset or condition',()=>{
  const {store,tabs,plans,linked}=linkedSummaryFixture();
  for(const [a,b] of [[0,2],[0,1]]){
    const source=structuredClone(plans[0].sourceTable);
    const row=source.projection.cells[3];
    [row[a],row[b]]=[row[b],row[a]];
    tabs[0].payload.data=linked.projectData(source.data,source.projection);
    assert.throws(()=>store.importView(tabs[0],{sourceKey:'source',...source}),/record mapping/);
    assert.equal(store.datasetCount(),0);
  }
});

test('native XY summary row splices reuse physical identities and preserve hidden datasets across history',async()=>{
  const linked=require('../../js/shared/linkedDatasets.js');
  for(const [format,roleCount,labelled] of [['y_sd_n',3,true],['y_se_n',3,false],['y_sd',2,false],['y_se',2,true]]){
    const native=view({sourceFormat:'prism',tableType:'xy',xFormat:'numbers',dataFormat:format,
      x:{title:'Dose',subcolumns:[{values:[0,1,2,''],source:{datasetUid:'X',role:'x'}}]},
      ...(labelled ? {rowTitles:{title:'Point',subcolumns:[{values:['a','b','c',''],source:{datasetUid:'labels',role:'row-title'}}]}} : {}),
      sourceYSeries:['A','B','C'].map((id,i)=>({title:id,subcolumns:Array.from({length:roleCount},(_,j)=>({values:[10+i+j,20+i+j,30+i+j,''],source:{datasetUid:id,subcolumnIndex:j}}))}))},
      {summaryGraphCopies:[{id:'scatter',component:'scatter',graphType:'scatter',datasetIds:['B','A']},{id:'line',component:labelled?'scatter':'line',graphType:labelled?'scatter':'line',datasetIds:['B']} ]});
    const plans=['scatter','line'].map(id=>plan(native,id));
    const tabs=plans.map((p,i)=>({id:`t${i}`,type:p.graph.component,payload:summary.createIndependentPayload({type:p.graph.component,config:{lineWidth:i+1}},p.schema,{rows:p.matrix.length-1,matrix:p.matrix})}));
    const store=linked.createStore({tabs},{admitProjectedSummarySource:true});
    tabs.forEach((t,i)=>store.importView(t,{sourceKey:'p:xy',...plans[i].sourceTable}));
    const id=tabs[0].datasetId, before=store.get(id), prefix=labelled?2:1;
    assert.ok(tabs.every(t=>t.dataBindings[0].projection.rowPlan));
    const sync=record=>tabs.forEach(t=>{
      const p=linked.projectBinding(t.payload,t.dataBindings[0],record);
      t.dataBindings[0]=p.binding;
      t.payload=linked.projectPayload(p.payload,record.cells,{binding:p.binding});
    });
    const data=[...before.cells.slice(0,2),Array(before.cells[0].length).fill(''),...before.cells.slice(2)];
    const rowIds=[...before.rowIds.slice(0,2),before.nextRowId,...before.rowIds.slice(2)];
    const replace=(matrix,ids)=>store.replace({datasetId:id,originTabId:tabs[1].id,expectedRevision:store.get(id).revision,data:matrix,rowIds:ids,nextRowId:before.nextRowId+1});
    const overwritten=data.map(row=>row.slice());overwritten[1][2]=999;
    assert.throws(()=>replace(overwritten,rowIds),/overwrite/);
    const populated=data.map(row=>row.slice());populated[2][2]=999;
    assert.throws(()=>replace(populated,rowIds),/blank/);
    assert.throws(()=>replace([before.cells[0]], [before.rowIds[0]]),/summary|geometry|observation/i);
    assert.equal(store.get(id),before);
    const tx=replace(data,rowIds);sync(tx.after);
    assert.deepEqual(tabs[0].payload.data[2],Array(tabs[0].payload.data[0].length).fill(''));
    assert.deepEqual(tx.after.cells[3],before.cells[2]);
    assert.equal(tabs[1].payload.data[3][prefix],before.cells[2][prefix+roleCount]);
    assert.deepEqual(tabs.map(t=>t.payload.config.lineWidth),[1,2]);
    const restore=(from,to)=>store.restore({datasetId:id,expectedCells:from.cells,cells:to.cells,rowIds:to.rowIds,columnIds:to.columnIds});
    assert.throws(()=>store.restore({datasetId:id,expectedCells:tx.after.cells,cells:before.cells}),/explicit physical/);
    const undone=restore(tx.after,before);sync(undone.after);
    assert.deepEqual(undone.after.cells,before.cells);
    const redone=restore(undone.after,tx.after);sync(redone.after);
    assert.deepEqual(redone.after.rowIds,rowIds);
    assert.ok(Object.isFrozen(tabs[0].dataBindings[0].projection.rowPlan));
    const record=redone.after;
    const snapshots=tabs.map(t=>({...t,linkedSourceData:record.cells,linkedSourceRows:{ids:record.rowIds,nextId:record.nextRowId},linkedSourceColumns:{ids:record.columnIds,nextId:record.nextColumnId}}));
    global.JSZip=require('../../libs/jszip.min.js');require('../../js/shared/graphArchive.js');
    for(const payloadMode of ['full','lite']){
      const blob=await global.Shared.graphArchive.buildArchiveBlob({tabs:snapshots,useWorker:false,payloadMode});
      const result=await global.Shared.graphArchive.parseArchiveBuffer(await blob.arrayBuffer());
      const reopened=result.session.tabs;
      const reloaded=linked.createStore({tabs:reopened},{admitProjectedSummarySource:true});reloaded.rebuildFromTabs();
      assert.deepEqual(reloaded.get(id).rowIds,rowIds);
      assert.deepEqual(reopened.map(t=>t.payload.data),snapshots.map(t=>t.payload.data));
      const forged=structuredClone(snapshots);
      forged[0].dataBindings[0].projection.rowPlan.blocks[0].columns[2]=0;
      assert.throws(()=>linked.createStore({tabs:forged},{admitProjectedSummarySource:true}).validateTabs(forged),/row plan/);
    }
  }
});

// Exercise both physical axes with repeated labels and reordered owner subsets.
function categoricalAxisFixture(tableType, dataFormat){
  const grouped = tableType === 'grouped';
  const roles = dataFormat.endsWith('_n') ? 3 : 2;
  const native = view({sourceFormat:'prism', tableType, dataFormat,
    ...(grouped ? {rowTitles:series('Condition',['Same','Same',''])} : {}),
    sourceYSeries:['A','B','C'].map((id,i)=>({title:'Same',subcolumns:Array.from({length:roles},(_,j)=>({
      values:grouped?[10+i+j,20+i+j,'']:[10+i+j],source:{datasetUid:id,subcolumnIndex:j}
    }))}))}, {summaryGraphCopies:[{id:'one',component:'box',graphType:'bar',datasetIds:['B','A']},
      {id:'two',component:'box',graphType:'bar',datasetIds:['B']}]});
  const linked=require('../../js/shared/linkedDatasets.js');
  const plans=['one','two'].map(id=>plan(native,id));
  const tabs=plans.map((p,i)=>({id:`t${i}`,type:'box',payload:summary.createIndependentPayload({type:'box',config:{color:i?'blue':'red'}},p.schema,{matrix:p.matrix})}));
  const store=linked.createStore({tabs},{admitProjectedSummarySource:true});
  tabs.forEach((tab,i)=>store.importView(tab,{sourceKey:'p:table',...plans[i].sourceTable}));
  const id=tabs[0].datasetId;
  const layouts=(axis, record=store.get(id))=>linked.describeSummaryAxisOwners(tabs,record,axis);
  const planSplice=(axis,column,action,owner=0)=>linked.planSummarySplice(layouts(axis)?.get(tabs[owner].id),store.get(id),{axis,column,action});
  const groups=()=>new Map([...layouts('dataset')].map(([key,l])=>[key,l.groups.map(g=>g.id)]));
  const replace=(p,selections,owner=0)=>store.replace({datasetId:id,expectedRevision:store.get(id).revision,originTabId:tabs[owner].id,...p,datasetSelections:selections});
  const restore=(from,to,selections)=>store.restore({datasetId:id,expectedCells:from.cells,cells:to.cells,rowIds:to.rowIds,columnIds:to.columnIds,datasetSelections:selections});
  const sync=(tx,selections,history=new Map())=>tabs.map(tab=>{
    const projected=linked.projectSummaryAxes(tab.payload,tab.dataBindings[0],tx.before,tx.after,history.get(tab.id),selections?.get(tab.id));
    assert.ok(projected);tab.dataBindings[0]=projected.binding;tab.payload=projected.payload;
    history.set(tab.id,projected.transform.detached);
    return projected;
  });
  return {linked,store,tabs,id,roles,layouts,planSplice,groups,replace,restore,sync};
}

for(const format of ['y_sd_n','y_se_n','y_sd','y_se']){
  test(`linked grouped ${format}: conditions follow physical rows, not display labels`,()=>{
    const f=categoricalAxisFixture('grouped',format), {store,tabs,id,planSplice,replace,sync,restore}=f;
    const before=store.get(id), beforeMatrix=tabs.map(t=>t.payload.data);
    const layout=f.layouts('condition').get(tabs[0].id);
    assert.equal(layout.conditionIds.length,2);
    assert.ok(before.rowIds.length>layout.conditionIds.length+1,'Fixture must retain hidden row capacity');
    assert.deepEqual(beforeMatrix[0][1],['Same','Same','Same','Same']);
    const splice=planSplice('condition',1,'before');
    const overwritten=structuredClone(splice);overwritten.data[1][1]=999;
    assert.throws(()=>replace(overwritten),/overwrite/);
    const populated=structuredClone(splice);populated.data[2][1]=999;
    assert.throws(()=>replace(populated),/blank/);
    const hidden=before.rowIds.findIndex((key,row)=>row>0&&!layout.conditionIds.includes(key));
    const hiddenDeletion=f.linked.planDirectRowSplice(before,{index:hidden,remove:1,insert:0});
    assert.throws(()=>replace(hiddenDeletion),/incompatible owner/);
    assert.equal(store.get(id),before);
    const inserted=replace(splice), history=new Map();const [a,b]=sync(inserted,undefined,history);
    assert.deepEqual(tabs[0].payload.data[2],[11,'',21,10,'',20]);
    assert.deepEqual(tabs[1].payload.data[2],[11,'',21]);
    assert.equal(a.transform.index(1),2);assert.equal(a.transform.index(2),3);
    assert.deepEqual(a.transform.exclusions({rows:[],cols:[1],cells:[[2,1]]}),{rows:[],cols:[2],cells:[[2,2]]});
    assert.deepEqual(b.transform.exclusions({rows:[],cols:[],cells:[]}),{rows:[],cols:[],cells:[]});
    const undone=restore(inserted.after,before);sync(undone,undefined,history);
    assert.deepEqual(tabs.map(t=>t.payload.data),beforeMatrix);
    const redone=restore(undone.after,inserted.after);sync(redone,undefined,history);
    const deleted=replace(planSplice('condition',0,'delete'));sync(deleted);
    assert.deepEqual(tabs[0].payload.data[2],['',21,'',20]);
    assert.deepEqual(deleted.after.cells.at(-1),before.cells.at(-1));
    const remaining=replace(planSplice('condition',0,'delete'));sync(remaining);
    assert.equal(planSplice('condition',0,'delete'),null);
  });
  for(const tableType of ['grouped','column']){
    test(`linked ${tableType} ${format}: complete dataset blocks, owner selections, history and archive`,async()=>{
      const f=categoricalAxisFixture(tableType,format), {linked,store,tabs,id,roles,planSplice,groups,replace,sync,restore}=f;
      const grouped=tableType==='grouped', span=grouped?2:1, center=grouped?2:1;
      const before=store.get(id), initial=groups(), [b,a]=initial.get(tabs[0].id), prefix=grouped?1:0;
      const p=planSplice('dataset',0,'before'), added=p.columnIds[p.structure.index];
      const selected=new Map([[tabs[0].id,[added,b,a]],[tabs[1].id,[b]]]);
      const populated=structuredClone(p);populated.data[1][p.structure.index]=999;
      assert.throws(()=>replace(populated,selected),/blank/);
      const wrongTitle=structuredClone(p);wrongTitle.data[0][p.structure.index+1]='Wrong';
      assert.throws(()=>replace(wrongTitle,selected),/one source title/);
      const overwritten=structuredClone(p);overwritten.data[1][overwritten.data[1].length-1]=999;
      assert.throws(()=>replace(overwritten,selected),/overwrite/);
      const partial=linked.planDirectColumnSplice(before,{index:prefix+roles,remove:1,insert:0});
      assert.throws(()=>replace(partial,initial),/complete native role blocks/);
      const hidden=linked.planDirectColumnSplice(before,{index:prefix+2*roles,remove:roles,insert:0});
      assert.throws(()=>replace(hidden,initial),/visible source block/);
      assert.throws(()=>replace(p,new Map([[tabs[0].id,[b,a]],[tabs[1].id,[added,b]]])),/incompatible owner/);
      assert.throws(()=>replace(planSplice('dataset',0,'delete'),new Map([[tabs[0].id,[a]],[tabs[1].id,[]]])),/incompatible owner/);
      assert.equal(store.get(id),before);
      const tx=replace(p,selected), history=new Map(), first=sync(tx,selected,history);
      assert.deepEqual(tabs[0].payload.data[center],[...Array(span).fill(''),...(grouped?[11,21,10,20]:[11,10])]);
      assert.deepEqual(tabs[1].payload.data[center],grouped?[11,21]:[11]);
      assert.deepEqual(first[0].groups.indexed(['red','blue'],'palette'),Array(1).concat(['red','blue']));
      assert.deepEqual(first[0].transform.indexed(Object.fromEntries([[0,'red'],[span,'blue']]),'trace'),{[span]:'red',[2*span]:'blue'});
      const undone=restore(tx.after,before,initial);sync(undone,initial,history);
      const redone=restore(undone.after,tx.after,selected);sync(redone,selected,history);
      assert.deepEqual(redone.after.columnIds,p.columnIds);
      const deletion=planSplice('dataset',2*span,'delete'), remaining=new Map([[tabs[0].id,[added,b]],[tabs[1].id,[b]]]);
      const deleted=replace(deletion,remaining), deletedHistory=new Map(), projections=sync(deleted,remaining,deletedHistory);
      const palette=projections[0].groups.indexed(['green','red','blue'],'palette');
      assert.deepEqual(palette,['green','red']);
      const trace=projections[0].transform.indexed({[2*span]:'removed trace'},'trace');assert.deepEqual(trace,{});
      const restored=restore(deleted.after,redone.after,selected), restoredProjection=sync(restored,selected,deletedHistory)[0];
      assert.deepEqual(restoredProjection.groups.indexed(['purple','red'],'palette'),['purple','red','blue']);
      assert.deepEqual(restoredProjection.transform.indexed({[0]:'edited trace'},'trace'),{[0]:'edited trace',[2*span]:'removed trace'});
      assert.deepEqual(tabs.map(t=>t.payload.config.color),['red','blue']);
      const record=restored.after;
      const snapshots=tabs.map(t=>({...t,linkedSourceData:record.cells,linkedSourceRows:{ids:record.rowIds,nextId:record.nextRowId},linkedSourceColumns:{ids:record.columnIds,nextId:record.nextColumnId}}));
      global.JSZip=require('../../libs/jszip.min.js');require('../../js/shared/graphArchive.js');
      for(const payloadMode of ['full','lite']){
        const blob=await global.Shared.graphArchive.buildArchiveBlob({tabs:snapshots,useWorker:false,payloadMode});
        const reopened=(await global.Shared.graphArchive.parseArchiveBuffer(await blob.arrayBuffer())).session.tabs;
        const reloaded=linked.createStore({tabs:reopened},{admitProjectedSummarySource:true});reloaded.rebuildFromTabs();
        assert.deepEqual(reloaded.get(id).columnIds,record.columnIds);
        assert.deepEqual(reopened.map(t=>t.payload.data),snapshots.map(t=>t.payload.data));
        const forged=structuredClone(snapshots);
        const projection=forged[0].dataBindings[0].projection;
        const ids=projection.sourceColumnIds=projection.sourceColumnIds.slice();
        [ids[prefix],ids[prefix+roles]]=[ids[prefix+roles],ids[prefix]];
        assert.throws(()=>linked.createStore({tabs:forged},{admitProjectedSummarySource:true}).validateTabs(forged),/identities/);
        await assert.rejects(global.Shared.graphArchive.buildArchiveBlob({tabs:forged,useWorker:false,payloadMode}),/identities/);
      }
    });
  }
}

function xyDatasetFixture(dataFormat, labelled = false, dormantLabel = false){
  const roles = dataFormat.endsWith('_n') ? 3 : 2;
  const native = view({sourceFormat:'prism', tableType:'xy', dataFormat, xFormat:'numbers',
    x:{title:'Dose',subcolumns:[{values:[0,1,2,''],source:{datasetUid:'X',role:'x'}}]},
    ...(labelled || dormantLabel ? {rowTitles:{title:'Point',subcolumns:[{values:labelled?['a','b','c','']:['','','',''],source:{datasetUid:'labels',role:'row-title'}}]}} : {}),
    sourceYSeries:['A','B','C'].map((id,i)=>({title:'Same',subcolumns:Array.from({length:roles},(_,j)=>({
      values:[10+i+j,20+i+j,30+i+j,''],source:{datasetUid:id,subcolumnIndex:j}
    }))}))}, {summaryGraphCopies:[{id:'one',component:'scatter',graphType:'scatter',datasetIds:['B','A']},
      {id:'two',component:labelled?'scatter':'line',graphType:labelled?'scatter':'line',datasetIds:['B']}]});
  const linked=require('../../js/shared/linkedDatasets.js');
  const plans=['one','two'].map(id=>plan(native,id));
  const tabs=plans.map((p,i)=>({id:`t${i}`,type:p.graph.component,payload:summary.createIndependentPayload({type:p.graph.component,config:{lineWidth:i+1}},p.schema,{rows:p.matrix.length-1,matrix:p.matrix})}));
  const store=linked.createStore({tabs},{admitProjectedSummarySource:true});
  tabs.forEach((tab,i)=>store.importView(tab,{sourceKey:'p:xy-blocks',...plans[i].sourceTable}));
  const id=tabs[0].datasetId, prefix=labelled?2:1;
  const layouts=(record=store.get(id))=>linked.describeSummaryAxisOwners(tabs,record,'dataset');
  const selections=()=>new Map([...layouts()].map(([key,l])=>[key,l.groups.map(g=>g.id)]));
  const splice=(column,action,owner=0)=>linked.planSummarySplice(layouts()?.get(tabs[owner].id),store.get(id),{axis:'dataset',column,action});
  const replace=(p,datasetSelections,owner=0)=>store.replace({datasetId:id,expectedRevision:store.get(id).revision,originTabId:tabs[owner].id,...p,datasetSelections});
  const restore=(from,to,datasetSelections)=>store.restore({datasetId:id,expectedCells:from.cells,cells:to.cells,rowIds:to.rowIds,columnIds:to.columnIds,datasetSelections});
  const sync=(tx,selection,history=new Map())=>tabs.map(tab=>{
    const projected=linked.projectSummaryAxes(tab.payload,tab.dataBindings[0],tx.before,tx.after,history.get(tab.id),selection.get(tab.id));
    assert.ok(projected);tab.dataBindings[0]=projected.binding;tab.payload=projected.payload;
    history.set(tab.id,projected.transform.detached);
    return projected;
  });
  return {linked,store,tabs,id,roles,prefix,layouts,selections,splice,replace,restore,sync};
}

for(const [format,labelled,dormantLabel] of [['y_sd_n',false],['y_se_n',true],['y_sd',true],['y_se',false],['y_sd_n',false,true]]){
  test(`linked XY ${format}${labelled?' labelled':dormantLabel?' dormant physical label':''}: complete role blocks share source selection and history`,async()=>{
    const f=xyDatasetFixture(format,labelled,dormantLabel), {linked,store,tabs,id,roles,prefix,selections,splice,replace,restore,sync}=f;
    const physicalPrefix = prefix + Number(!!dormantLabel);
    const before=store.get(id), initial=selections(), [b,a]=initial.get(tabs[0].id), history=new Map();
    const beforeMatrices=tabs.map(t=>t.payload.data);
    if(dormantLabel){
      assert.equal(tabs[0].payload.config.inputData.layout,'xy');
      assert.deepEqual(tabs[0].dataBindings[0].projection.summaryRoles.slice(0,2),['label','x']);
      assert.deepEqual(before.cells.slice(1).map(row=>row[0]),Array(before.cells.length-1).fill(''));
      const invalid=linked.copyMatrix(before.cells);invalid[1][0]='Hidden observation label';
      assert.throws(()=>linked.validateSummaryProjection(tabs[0].payload,invalid,tabs[0].dataBindings[0].projection),/physical role blocks/);
      assert.equal(tabs[0].dataBindings[0].projection.rowPlan.blocks[0].columns[0],1);
    }
    assert.equal(splice(prefix-1,'before'),null);
    assert.equal(linked.describeSummaryAxisOwners(tabs,before,'condition'),null);
    const p=splice(prefix+roles-1,'before'); // click any role, not just mean
    const added=p.columnIds[p.structure.index], selected=new Map([[tabs[0].id,[added,b,a]],[tabs[1].id,[b]]]);
    const partial=linked.planDirectColumnSplice(before,{index:physicalPrefix+roles,remove:1,insert:0});
    assert.throws(()=>replace(partial,initial),/complete native role blocks/);
    const hidden=linked.planDirectColumnSplice(before,{index:physicalPrefix+roles*2,remove:roles,insert:0});
    assert.throws(()=>replace(hidden,initial),/visible source block/);
    const populated=structuredClone(p);populated.data[1][p.structure.index]=999;
    assert.throws(()=>replace(populated,selected),/blank/);
    assert.throws(()=>replace(p,new Map([[tabs[0].id,[b,a]],[tabs[1].id,[added,b]]])),/incompatible owner/);
    assert.throws(()=>replace(splice(prefix,'delete'),new Map([[tabs[0].id,[a]],[tabs[1].id,[]]])),/incompatible owner/);
    assert.equal(store.get(id),before);
    const tx=replace(p,selected), projections=sync(tx,selected,history);
    assert.equal(projections[0].groups.index(0),1);
    assert.equal(projections[0].transform.index(prefix+roles-1),prefix+roles*2-1);
    assert.deepEqual(tabs[0].payload.data[1].slice(prefix,prefix+roles),Array(roles).fill(''));
    assert.deepEqual(tabs[1].payload.data,beforeMatrices[1]);
    assert.deepEqual(tx.after.cells[2].slice(-roles),before.cells[2].slice(-roles));
    if(dormantLabel) assert.deepEqual(tx.after.cells.map(row=>row[0]),before.cells.map(row=>row[0]));
    assert.deepEqual(tabs.map(t=>t.payload.config.lineWidth),[1,2]);
    const undone=restore(tx.after,before,initial);sync(undone,initial,history);
    assert.deepEqual(tabs.map(t=>t.payload.data),beforeMatrices);
    const redone=restore(undone.after,tx.after,selected);sync(redone,selected,history);
    const deletion=splice(prefix+roles*2,'delete'); // remove A, not B
    const afterSelection=new Map([[tabs[0].id,[added,b]],[tabs[1].id,[b]]]);
    const deleted=replace(deletion,afterSelection);sync(deleted,afterSelection);
    assert.equal(tabs[0].payload.config.inputData.datasets,2);
    assert.equal(tabs[1].payload.config.inputData.datasets,1);
    assert.deepEqual(deleted.after.cells[2].slice(-roles),before.cells[2].slice(-roles));
    const rows=linked.planDirectRowSplice(deleted.after,{index:2,remove:0,insert:1});
    const rowTx=store.replace({datasetId:id,expectedRevision:deleted.after.revision,originTabId:tabs[1].id,...rows});
    for(const tab of tabs){
      const p=linked.projectBinding(tab.payload,tab.dataBindings[0],rowTx.after);
      tab.dataBindings[0]=p.binding;tab.payload=linked.projectPayload(p.payload,rowTx.after.cells,{binding:p.binding});
    }
    assert.deepEqual(tabs[0].payload.data[2],Array(prefix+roles*2).fill(''));
    global.JSZip=require('../../libs/jszip.min.js');require('../../js/shared/graphArchive.js');
    for(const payloadMode of ['full','lite']){
      const r=store.get(id), snapshots=tabs.map(t=>({...t,linkedSourceData:r.cells,
        linkedSourceRows:{ids:r.rowIds,nextId:r.nextRowId},linkedSourceColumns:{ids:r.columnIds,nextId:r.nextColumnId}}));
      const blob=await global.Shared.graphArchive.buildArchiveBlob({tabs:snapshots,useWorker:false,payloadMode});
      const result=await global.Shared.graphArchive.parseArchiveBuffer(await blob.arrayBuffer());
      const reloaded=linked.createStore({tabs:result.session.tabs},{admitProjectedSummarySource:true});reloaded.rebuildFromTabs();
      assert.deepEqual(reloaded.get(id).cells,r.cells);
      assert.deepEqual(result.session.tabs.map(t=>t.payload.data),tabs.map(t=>t.payload.data));
    }
  });
}

function publishFormatForTest(f, transaction, format){
  for(const tab of f.tabs){
    const projected=f.linked.projectNativeSummaryFormat(tab.payload,tab.dataBindings[0],transaction.after,format);
    tab.dataBindings[0]=projected.binding;tab.payload=projected.payload;
  }
}

for(const layout of ['column','grouped','xy','xy-labelled']) for(const input of ['y_sd_n','y_se_n']){
  test(`linked ${layout} ${input}: canonical SD/SEM conversion preserves all source blocks and graph-local displays`,async()=>{
    const f=layout.startsWith('xy')?xyDatasetFixture(input,layout==='xy-labelled'):categoricalAxisFixture(layout,input);
    const {linked,store,tabs,id}=f, before=store.get(id);
    const sourceFormat=tabs[0].payload.config.inputData.format;
    const target=summary.changeFormat(sourceFormat,{uncertainty:sourceFormat.uncertainty==='sd'?'sem':'sd'});
    const initialBindings=tabs.map(t=>t.dataBindings[0]);
    const roles=initialBindings[0].projection.summaryRoles;
    tabs[0].payload.config.summaryDisplay={metric:'entered',confidenceLevel:0.99};
    tabs[1].payload.config.summaryDisplay={metric:target.uncertainty,confidenceLevel:0.9};
    // This exclusion belongs to one graph only. It must not suppress the
    // conversion of the actual stored source value, including excluded N.
    const reader=summary.createSourceReader(tabs[0].payload.config.inputData);
    const n=reader.roleCoordinate(reader.headerRows,reader.blocks[0].firstColumn,2);
    tabs[0].payload.exclusions={rows:[],cols:[],cells:[[n.row,n.column]]};
    const oldExclusions={rows:[],cols:[],cells:[[n.row,n.column]]};
    const proposal=linked.planNativeSummaryFormat(tabs,before,target);
    const expected=before.cells.map((row,r)=>row.map((v,c)=>{
      if(r===0||roles[c]!==sourceFormat.uncertainty||v==null||v==='')return v;
      return sourceFormat.uncertainty==='sd'?Number(v)/Math.sqrt(Number(row[c+1])):Number(v)*Math.sqrt(Number(row[c+1]));
    }));
    assert.deepEqual(proposal.data,expected);
    const replace=p=>store.replace({datasetId:id,expectedRevision:store.get(id).revision,originTabId:tabs[0].id,...p});
    const corrupt=structuredClone(proposal);corrupt.data[1][roles.lastIndexOf('mean')]=999;
    assert.throws(()=>replace(corrupt),/Invalid canonical/);
    assert.throws(()=>replace({...proposal,structure:{axis:'column',kind:'splice',beforeSize:before.columnIds.length,index:1,insert:0,remove:0}}),/cannot also change/);
    assert.equal(store.get(id),before);
    const tx=replace(proposal);publishFormatForTest(f,tx,target);
    assert.deepEqual(tx.after.cells,expected);assert.deepEqual(tx.after.columnIds,before.columnIds);assert.deepEqual(tx.after.rowIds,before.rowIds);
    assert.deepEqual(tabs[0].payload.exclusions,oldExclusions);
    assert.equal(tabs[0].payload.config.summaryDisplay.metric,sourceFormat.uncertainty);
    assert.equal(tabs[1].payload.config.summaryDisplay.metric,'entered');
    assert.equal(tabs[0].payload.config.summaryDisplay.confidenceLevel,0.99);
    assert.deepEqual(tabs.map(t=>t.dataBindings[0].projection.cells),initialBindings.map(b=>b.projection.cells));
    assert.ok(tabs.every(t=>t.dataBindings[0].projection.summaryRoles.includes(target.uncertainty)));
    const restore=(from,to,format)=>store.restore({datasetId:id,expectedCells:from.cells,cells:to.cells,rowIds:to.rowIds,columnIds:to.columnIds,summaryFormat:format});
    const forged=Object.freeze(before.cells.map((row,r)=>Object.freeze(row.map((v,c)=>r===1&&c===roles.lastIndexOf('mean')?999:v))));
    assert.throws(()=>restore(tx.after,{...before,cells:forged},sourceFormat),/does not match/);
    assert.equal(store.get(id),tx.after);
    const undone=restore(tx.after,before,sourceFormat);publishFormatForTest(f,undone,sourceFormat);
    assert.deepEqual(undone.after.cells,before.cells); // exact snapshot, not an inverse calculation
    assert.equal(tabs[0].payload.config.summaryDisplay.metric,'entered');
    assert.equal(tabs[1].payload.config.summaryDisplay.metric,target.uncertainty);
    const redone=restore(undone.after,tx.after,target);publishFormatForTest(f,redone,target);
    const record=redone.after;
    global.JSZip=require('../../libs/jszip.min.js');require('../../js/shared/graphArchive.js');
    for(const payloadMode of ['full','lite']){
      const snapshots=tabs.map(t=>({...t,linkedSourceData:record.cells,linkedSourceRows:{ids:record.rowIds,nextId:record.nextRowId},linkedSourceColumns:{ids:record.columnIds,nextId:record.nextColumnId}}));
      const blob=await global.Shared.graphArchive.buildArchiveBlob({tabs:snapshots,useWorker:false,payloadMode});
      const parsed=await global.Shared.graphArchive.parseArchiveBuffer(await blob.arrayBuffer());
      const reloaded=linked.createStore({tabs:parsed.session.tabs},{admitProjectedSummarySource:true});reloaded.rebuildFromTabs();
      assert.deepEqual(reloaded.get(id).cells,expected);
      assert.deepEqual(parsed.session.tabs.map(t=>t.payload.config.inputData.format),[target,target]);
    }
  });
}

test('canonical summary conversion checks unplotted blocks and never silently discards entered uncertainty',()=>{
  const {linked,store,tabs,id}=xyDatasetFixture('y_sd_n');
  const before=store.get(id), target=summary.changeFormat(tabs[0].payload.config.inputData.format,{uncertainty:'sem'});
  const record=hiddenN=>({...before,cells:before.cells.map((row,i)=>i===1?[...row.slice(0,-1),hiddenN]:row)});
  for(const n of ['',1,0,2.5,'NaN']) assert.throws(()=>linked.planNativeSummaryFormat(tabs,record(n),target),/source row 2.*valid N/);
  assert.equal(store.get(id),before);
  const noN=xyDatasetFixture('y_sd');
  assert.throws(()=>linked.planNativeSummaryFormat(noN.tabs,noN.store.get(noN.id),summary.changeFormat(noN.tabs[0].payload.config.inputData.format,{uncertainty:'sem'})),/same mean and N/);
  const bad={...target,center:'median',uncertainty:'sd'};
  assert.throws(()=>linked.planNativeSummaryFormat(tabs,before,bad),/same mean and N/);
  assert.equal(linked.planNativeSummaryFormat(tabs,before,tabs[0].payload.config.inputData.format),null);
});

test('native data-only admission exposes hidden datasets without claiming unsupported graph fidelity', () => {
  const {planPrismWorkspaceImport} = require('../../js/shared/tableImport.js');
  const {native} = linkedSummaryFixture();
  native.tableUid = 'table';
  native.title = 'Entered summary';
  const tables = [{id:'sheet',title:native.title,prismMeta:{supported:false}}];
  const views = [{tableId:'sheet',graphId:'one',prismMeta:{supported:false}},
    {tableId:'sheet',graphId:'unknown',prismMeta:{supported:false,unsupportedReason:'Unknown graph'}}];
  const result = planPrismWorkspaceImport({prismTables:tables,prismImportViews:views,prismNativeTableViews:[native]});
  const [graph, unsupported, dataOnly] = result.views;
  assert.equal(unsupported.prismMeta.supported,false);
  assert.equal(dataOnly.title,'Entered summary (data only)');
  assert.equal(dataOnly.graphId,'');
  assert.equal(dataOnly.summaryPlan.nativeBinding.retentionOnly,true);
  assert.equal(dataOnly.summaryPlan.nativeBinding.graphId,'');
  assert.deepEqual(dataOnly.summaryPlan.nativeBinding.datasetIds,['A','B','C']);
  assert.deepEqual(graph.summaryPlan.nativeBinding.viewDatasetIds,['B','A']);
  assert.equal(graph.summaryPlan.nativeBinding.graphId,'one');
  assert.equal(graph.summaryPlan.sourceTable.data,dataOnly.summaryPlan.sourceTable.data);
  assert.deepEqual(result.tables,[]);
  assert.equal(result.nativeTableViews.length,0);
  const alone = planPrismWorkspaceImport({prismTables:tables,prismNativeTableViews:[native]});
  assert.equal(alone.views.length,1);
  assert.equal(alone.views[0].summaryPlan.nativeBinding.graphId,'');
  const invalid = structuredClone(native);
  invalid.canonicalModel.sourceYSeries[2].subcolumns[1].values[0] = -1;
  const rejected = planPrismWorkspaceImport({prismTables:tables,prismNativeTableViews:[invalid]});
  assert.equal(rejected.views[0].prismMeta.supported,false);
  assert.deepEqual(rejected.nativeTableViews,[invalid]);
});

test.each(['prism','pzfx'])('unused unnamed native capacity does not create an extra workspace tab (%s)', sourceFormat => {
  const {planPrismWorkspaceImport} = require('../../js/shared/tableImport.js');
  const {native} = linkedSummaryFixture();
  native.tableUid = 'table';
  native.canonicalModel.sourceFormat = sourceFormat;
  const empty = native.canonicalModel.sourceYSeries[2];
  empty.title = '';
  for(const column of empty.subcolumns){
    column.values = ['', ''];
    column.flagsByRow = sourceFormat === 'prism' ? [['NUMERIC'], ['NUMERIC']] : [[], []];
    column.source.transport = sourceFormat;
  }
  native.summaryGraphCopies = native.summaryGraphCopies.slice(0,1);
  const input = {
    prismTables:[{id:'sheet',prismMeta:{supported:false}}],
    prismNativeTableViews:[native],
    prismImportViews:[{tableId:'sheet',graphId:'one',prismMeta:{supported:false},graphDataSetIds:['B','A']}]
  };
  if(sourceFormat === 'prism'){
    native.prismAnalyses = [{datasetIds:['A','B','C'],sourceSheetIds:['sheet'],
      nativeDescriptor:{sheet:{isCalculated:false,isAllDataAnalyzed:true},parameters:{content:{}}}}];
  }
  const before = JSON.stringify(input);
  const result = planPrismWorkspaceImport(input);
  assert.equal(result.views.length,1);
  const plan = result.views[0].summaryPlan;
  assert.ok(plan);
  assert.deepEqual(plan.nativeBinding.datasetIds,['A','B','C']);
  assert.deepEqual(plan.nativeBinding.viewDatasetIds,['B','A']);
  assert.equal(plan.nativeBinding.retentionOnly,true,'coverage must not grant write authority');
  assert.equal(plan.sourceTable.data[0].length,10,'physical columns are not removed');
  assert.deepEqual(result.tables,[]);
  assert.deepEqual(result.nativeTableViews,[]);
  assert.equal(JSON.stringify(input),before,'canonical source and analysis metadata are unchanged');

  const mutations = {
    named: n => {n.canonicalModel.sourceYSeries[2].title = 'Planned dataset';},
    zero: n => {n.canonicalModel.sourceYSeries[2].subcolumns[0].values[0] = 0;},
    uncertainty: n => {n.canonicalModel.sourceYSeries[2].subcolumns[1].values[0] = 1;},
    excluded: n => {n.canonicalModel.sourceYSeries[2].subcolumns[0].excludedRows = [0];},
    referenced: (n,i) => {i.prismNativeGraphInventory = [{graphId:'external',inputDatasetUids:['C']}];},
    plotReference: (n,i) => {i.prismNativeGraphInventory = [{graphId:'external',plots:[{datasetUid:'C'}]}];},
    viewReference: (n,i) => {i.prismImportViews[0].graphDataSetIds.push('C');},
    nativeGraphReference: n => {n.summaryGraphCopies[0].nativeGraphDatasetIds=['B','A','C'];},
    explicitAnalysis: n => {n.prismAnalyses = [{datasetIds:['C'],nativeDescriptor:{sheet:{isCalculated:false,isAllDataAnalyzed:false}}}];},
    calculatedAnalysis: n => {n.prismAnalyses = [{datasetIds:['A','B','C'],nativeDescriptor:{sheet:{isCalculated:true,isAllDataAnalyzed:true}}}];},
    unknownAnalysis: (n,i) => {i.prismNativeAnalysisDescriptors=[{datasetIds:['C']}];},
    explicitParameter: n => {n.prismAnalyses = [{datasetIds:['A','B','C'],nativeDescriptor:{sheet:{isCalculated:false,isAllDataAnalyzed:true},parameters:{content:{selectedPairs:[{uid:'C'}]}}}}];},
    unsupportedGraph: (n,i) => {i.prismImportViews.push({tableId:'sheet',graphId:'unknown',prismMeta:{supported:false}});}
  };
  for(const [name,mutate] of Object.entries(mutations)){
    const changed = structuredClone(input);
    mutate(changed.prismNativeTableViews[0],changed);
    const kept = planPrismWorkspaceImport(changed);
    assert.ok(kept.views.some(v=>!v.graphId && v.summaryPlan) || kept.nativeTableViews.length,
      name+' must retain a data-only projection or native inventory');
  }
  const noGraph = structuredClone(input);
  noGraph.prismImportViews = [];
  assert.ok(planPrismWorkspaceImport(noGraph).views.some(v=>!v.graphId && v.summaryPlan),
    'a source table without a graph remains available');
});

privateWitnessTest(test, GROUPED_BAR_FIXTURE_KEY, 'file', PRIVATE_WITNESS_REASON)('retained native summary provenance round-trips without granting native save authority', async () => {
  global.JSZip ||= require('../../libs/jszip.min.js');
  require('../../js/shared/prismCapabilities.js');
  require('../../js/shared/prismDocument.js');
  require('../../js/shared/graphArchiveSchema.js');
  require('../../js/shared/dataViewPersistence.js');
  require('../../js/shared/graphArchive.js');
  const {native} = linkedSummaryFixture();
  native.tableUid = 'table';
  const projected = require('../../js/shared/tableImport.js').planPrismWorkspaceImport({
    prismNativeTableViews:[native],prismTables:[{id:'sheet',prismMeta:{supported:false}}]
  }).views[0].summaryPlan;
  const {schema,matrix} = projected;
  const payload = summary.createIndependentPayload({type:'box',config:{}},schema,{matrix});
  const binding = {schemaVersion:1,sourceId:'prism-test',...projected.nativeBinding,savebackProof:null};
  const tab = {title:'Summary data',type:'box',payload,prismBinding:binding};
  const bytes = new Uint8Array(fs.readFileSync(GROUPED_BAR_FIXTURE_PATH));
  const document = {schemaVersion:1,sourceId:binding.sourceId,sourceFormat:'prism',originalName:'controlled.prism',
    baselineByteLength:bytes.length,baselineHash:await Shared.prismDocument.sha256(bytes)};
  const options = {scope:'workspace',fileName:'retained-summary.graph',useWorker:false,tabs:[tab],
    sourceDocuments:[document],sourceAssets:[{sourceId:binding.sourceId,bytes}],activeIndex:0};
  for(const payloadMode of ['full','lite']){
    const blob = await Shared.graphArchive.buildArchiveBlob({...options,payloadMode});
    const result = await Shared.graphArchive.parseArchiveBuffer(await blob.arrayBuffer());
    assert.equal(result.manifest.version,6);
    assert.deepEqual(result.session.tabs[0].prismBinding,binding);
    assert.deepEqual(result.session.tabs[0].payload.data,matrix);
    assert.deepEqual(result.sourceAssets[0].bytes,bytes);
  }
  await assert.rejects(Shared.graphArchive.buildArchiveBlob({...options,tabs:[{...tab,prismBinding:{...binding,savebackProof:{}}}]}),/Invalid Prism tab binding/);
  await assert.rejects(Shared.graphArchive.buildArchiveBlob({...options,tabs:[{...tab,prismBinding:{...binding,retentionOnly:undefined}}]}),/provenance does not match/);
  // The old archive has no preservation proof. It must not be silently
  // rebased from potentially edited data; fresh import is required.
  assert.equal((await Shared.prismDocument.compareRetentionProof(document,binding,tab)).valid,false);
  const proof = await Shared.prismDocument.createSavebackProof(payload,tab.layout,
    {title:tab.title,type:tab.type,uiState:tab.uiState});
  const retained = {...binding,retentionProof:{sourceHash:document.baselineHash,state:proof}};
  assert.equal((await Shared.prismDocument.compareRetentionProof(document,retained,tab)).valid,true);
  const changed = JSON.parse(JSON.stringify(tab));
  changed.payload.data[1][0]='12345';
  assert.equal((await Shared.prismDocument.compareRetentionProof(document,retained,changed)).valid,false);
  assert.throws(()=>Shared.prismDocument.validateSourceBindingProof({...document,baselineHash:'0'.repeat(64)},retained),
    /does not belong/);

});

test('verified native numeric formatting does not exclude summary observations or grant writeback', () => {
  const x = { values: ['1e-9', '2'], excludedRows: [],
    flagsByRow: [['NUMERIC','NOTCONV','SCI_NOTATION'], ['NUMERIC','NOTCONV','NOAUTODEC']],
    source: { transport:'prism', tableUid:'table', datasetUid:'x', role:'x',
      physicalColumn:0, provenance:{valueType:'real',commonFlags:['NUMERIC','NOTCONV']} } };
  const y = {title:'Response',subcolumns:[['1','2'],['0.5','0.6'],['3','4']].map((values,i)=>({
    values,flagsByRow:[[],[]],excludedRows:[],
    source:{transport:'prism',tableUid:'table',datasetUid:'y',role:'y',physicalColumn:i+1,
      provenance:{valueType:i===2?'int':'real',commonFlags:i===0?['NUMERIC']:i===1?['NUMERIC','POSITIVE']:['NUMERIC','POSITIVE','INTEGER']}}
  }))};
  const input = view({sourceFormat:'prism',tableType:'xy',x:series('Dose',x),sourceYSeries:[y]},
    {sheetId:'sheet',tableUid:'table',xDatasetId:'x',summaryGraphCopies:[{
      id:'graph',component:'scatter',graphType:'scatter',datasetIds:['y'],graphBinaryBytes:[1]
    }]});
  const before = JSON.stringify(input);
  const p = plan(input,'graph');
  assert.deepEqual(p.matrix,[['Dose','Response','',''],['1e-9','1','0.5','3'],['2','2','0.6','4']]);
  assert.deepEqual(p.exclusions.cells,[]);
  assert.equal(p.nativeBinding.tableRetentionOnly,true);
  assert.equal(p.nativeBinding.retentionOnly,undefined);
  assert.deepEqual(p.nativeGraphBinaryBytes,[1]);
  assert.deepEqual(p.sourceTable.sourceCells[1][0].flags,['NUMERIC','NOTCONV','SCI_NOTATION']);
  assert.equal(JSON.stringify(input),before);
  for(const flag of ['CENSORED','BAD_VALUE','UNKNOWN_ATTRIBUTE']){
    const bad=structuredClone(input);
    bad.canonicalModel.x.subcolumns[0].flagsByRow[0].push(flag);
    assert.throws(()=>plan(bad,'graph'),/native flags/);
  }
  const bad=structuredClone(input);
  bad.canonicalModel.x.subcolumns[0].source.provenance.valueType='string';
  assert.throws(()=>plan(bad,'graph'),/native flags/);
});

test('qualified modern SD/N source retains its physical label column for writeback', () => {
  const column = (values, datasetUid, role, physicalColumn, valueType, commonFlags) => ({
    values, excludedRows: [], flagsByRow: [[], []],
    source: { transport: 'prism', tableUid: 'table', datasetUid, role, physicalColumn,
      subcolumnIndex: role === 'y' ? physicalColumn - 2 : 0, provenance: { valueType, commonFlags } }
  });
  const labels = column(['A', ''], 'labels', 'row-title', 0, 'string', ['NUMERIC']);
  const x = column(['1', '2'], 'x', 'x', 1, 'real', ['NUMERIC', 'NOTCONV']);
  x.flagsByRow[0] = ['NUMERIC', 'NOTCONV', 'SCI_NOTATION'];
  const input = view({ sourceFormat: 'prism', tableType: 'xy',
    rowTitles: series('Labels', labels), x: series('Dose', x),
    sourceYSeries: [series('Response',
      column(['10', '12'], 'y', 'y', 2, 'real', ['NUMERIC']),
      column(['2', '3'], 'y', 'y', 3, 'real', ['POSITIVE', 'NUMERIC']),
      column(['4', '4'], 'y', 'y', 4, 'int', ['INTEGER', 'POSITIVE', 'NUMERIC']))]
  }, { sheetId: 'sheet', tableUid: 'table', rowTitlesDatasetId: 'labels', xDatasetId: 'x' });
  const admitted = plan(input, null, new Map());
  assert.equal(admitted.nativeBinding.sourceTableOnly, true);
  assert.deepEqual(admitted.sourceTable.projection.summaryRoles, ['label', 'x', 'mean', 'sd', 'n']);
  assert.deepEqual(admitted.sourceTable.data[1], ['A', '1', '10', '2', '4']);
  labels.source.provenance.commonFlags.push('USER');
  assert.equal(plan(input, null, new Map()).nativeBinding.retentionOnly, true);
});

test('unused native XY row-title capacity does not change the ordinary summary layout', () => {
  const base = {tableType:'xy',x:series('Dose',['1','2']),
    sourceYSeries:[series('Response',['10','12'],['2','3'],['6','6'])]};
  const modern = plan(view({...base,sourceFormat:'prism',rowTitles:series('Category',['',''])}));
  const legacy = plan(view(base));
  assert.deepEqual(modern.schema,legacy.schema);
  assert.deepEqual(modern.matrix,legacy.matrix);
  assert.deepEqual(modern.components,legacy.components);
  const named = plan(view({...base,rowTitles:series('Category',[0,''])}));
  assert.equal(named.schema.layout,'xy-labelled');
  const excluded = plan(view({...base,rowTitles:series('Category',col(['',''],[1]))}));
  assert.equal(excluded.schema.layout,'xy-labelled');
  assert.deepEqual(excluded.exclusions.cells,[{row:2,col:0}]);
});
