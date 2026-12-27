const { loadComponentTestBootstrap } = require('../../test-support/componentTestBootstrap');

describe('Scatter point Fill/Shape overrides', () => {
  beforeEach(() => {
    jest.resetModules();
    global.Main = {};
    global.Components = {};
    global.Shared = {};
    loadComponentTestBootstrap('scatter');
  });

  test('keeps an edited point style when unique labels use uniform defaults', () => {
    const hooks = window.Components.scatter.__testHooks;

    expect(hooks.resolveLabelVisualStyle('sample-8', {
      useUniformLabelStyle: true,
      fill: '#000000',
      fallbackShape: 'circle',
      styleOverride: { fill: '#ff0000', shape: 'triangle' }
    })).toEqual({
      fill: '#ff0000',
      shape: 'triangle',
      legendLabel: ''
    });

    expect(hooks.resolveLabelVisualStyle('sample-9', {
      useUniformLabelStyle: true,
      fill: '#000000',
      fallbackShape: 'square'
    })).toEqual({
      fill: '#000000',
      shape: 'circle',
      legendLabel: ''
    });
  });

  test('orders grouped legends by dataset identity rather than first nonempty observation', () => {
    const hooks = window.Components.scatter.__testHooks;
    const points = [
      { seriesId:'C', datasetIndex:2, series:'Third' },
      { seriesId:'A', datasetIndex:0, series:'First' },
      { seriesId:'B', datasetIndex:1, series:'Second' },
      { seriesId:'C', datasetIndex:2, series:'Third' }
    ];
    expect(hooks.buildGroupedLegendSeries(points).map(e => e.id)).toEqual(['A','B','C']);
  });

  test('keeps a Prism legend label separate from the data group name', () => {
    const hooks = window.Components.scatter.__testHooks;
    expect(hooks.resolveLabelVisualStyle('Lymphoma', {
      styleOverride: { fill: '#ff00ff', legendLabel: 'Lymphoma > EZH2 LOF' }
    })).toEqual({
      fill: '#ff00ff',
      shape: 'circle',
      legendLabel: 'Lymphoma > EZH2 LOF'
    });
  });

  test('typed Scatter uncertainty uses each physical dataset setting',()=>{
    const hooks=window.Components.scatter.__testHooks;
    const summary=window.Shared.summaryData;
    const schema={layout:'xy',datasets:2,format:{version:1,kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true}};
    const matrix=summary.emptySource(schema);
    const reader=summary.createSourceReader(schema);
    matrix[1]=Array(reader.width).fill('');
    matrix[0][reader.xColumn]='X';
    reader.blocks.forEach((block,index)=>{
      matrix[0][block.firstColumn]=index?'Treatment':'Control';
      matrix[1][reader.xColumn]=1;
      matrix[1][block.firstColumn]=index?20:10;
      matrix[1][block.firstColumn+1]=2;
      matrix[1][block.firstColumn+2]=3;
    });
    const evidence={sourceIdentity:'scatter-typed-xy',sourceRevision:1,
      rowIds:matrix.map((_,index)=>index),columnIds:matrix[0].map((_,index)=>index)};
    const datasets=summary.bindXYSummarySourceDatasets(evidence,reader);
    const model=hooks.buildSummaryPoints({schema,matrix,sourceEvidence:evidence,
      rowIds:evidence.rowIds,columnIds:evidence.columnIds,rowOrder:[1]}, {
      display:'entered',confidenceLevel:0.95,
      uncertaintySeries:[
        {key:datasets[0].datasetId,displayEffective:'bars',metricEffective:'entered',confidenceLevel:0.95},
        {key:datasets[1].datasetId,displayEffective:'none',metricEffective:'entered',confidenceLevel:0.95}
      ]
    });
    expect(model.points).toHaveLength(2);
    expect(model.points[0]).toMatchObject({datasetIndex:0,prismErrorBars:true,uncertaintyStatus:'valid'});
    expect(model.points[0].lower).toBeLessThan(model.points[0].y);
    expect(model.points[1]).toMatchObject({datasetIndex:1,prismErrorBars:false,lower:null,upper:null});
  });

  test('group style remapping follows source order and restores only its owner snapshot',()=>{
    const hooks=window.Components.scatter.__testHooks;
    const owner={tabId:'scatter-a',state:{grouped:{seriesGroupLabels:['A','B']},styles:{
      labelColors:{'group:0':'#aa0000','group:1':'#0000bb'},
      labelShapes:{'group:0':'triangle','group:1':'square'},
      labelStyles:{'group:0':{fill:'#aa0000',xyUncertaintyDisplay:'none'},
        'group:1':{fill:'#0000bb',xyUncertaintyMetric:'sem'},legacy:{opacity:0.5}}
    }}};
    const sibling={tabId:'scatter-b',state:{styles:{labelStyles:{'group:0':{fill:'#00aa00'}}}}};
    const snapshot=hooks.captureSourceStructureState(owner);
    expect(hooks.remapGroupPresentation(owner,[0,1],[1,0])).toBeUndefined();
    expect(owner.state.styles.labelStyles).toMatchObject({
      'group:0':{fill:'#0000bb',xyUncertaintyMetric:'sem'},
      'group:1':{fill:'#aa0000',xyUncertaintyDisplay:'none'},legacy:{opacity:0.5}
    });
    expect(owner.state.styles.labelColors).toEqual({'group:0':'#0000bb','group:1':'#aa0000'});
    expect(hooks.restoreSourceStructureState(owner,snapshot)).toBe(true);
    expect(owner.state.styles.labelStyles['group:0']).toMatchObject({fill:'#aa0000',xyUncertaintyDisplay:'none'});
    expect(sibling.state.styles.labelStyles).toEqual({'group:0':{fill:'#00aa00'}});
  });

  test('applies Global shape when unique-label shape maps are empty', () => {
    const hooks = window.Components.scatter.__testHooks;
    expect(hooks.applyGlobalShape('square')).toBe('square');

    expect(hooks.resolveLabelVisualStyle('sample-8', {
      useUniformLabelStyle: true,
      fill: '#000000',
      fallbackShape: 'circle'
    }).shape).toBe('square');
  });

  test('atomically restores heterogeneous point shapes after Global shape', () => {
    const hooks = window.Components.scatter.__testHooks;
    hooks.applyAggregateSymbolStyleState({
      globalShape: null,
      labelShapes: {},
      labelColors: {},
      labelStyles: {
        A: { shape: 'triangle' },
        B: { shape: 'diamond' }
      }
    }, 'test-seed');
    const before = hooks.captureAggregateSymbolStyleState();

    hooks.applyGlobalShape('square');
    expect(hooks.resolveLabelVisualStyle('A', { useUniformLabelStyle: true }).shape).toBe('square');

    expect(hooks.applyAggregateSymbolStyleState(before, 'undo')).toBe(true);
    expect(hooks.resolveLabelVisualStyle('A', { useUniformLabelStyle: true }).shape).toBe('triangle');
    expect(hooks.resolveLabelVisualStyle('B', { useUniformLabelStyle: true }).shape).toBe('diamond');
  });
});
