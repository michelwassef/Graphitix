const { loadComponentTestBootstrap } = require('../../test-support/componentTestBootstrap');

describe('Line regression overlay segmentation', () => {
  beforeEach(() => {
    jest.resetModules();
    global.Main = {};
    global.Components = {};
    global.Shared = {};
    loadComponentTestBootstrap('line');
  });

  test('manual axis bounds reject hidden trend samples before the clamping projector runs', () => {
    const hooks = window.Components.line.__testHooks;
    const path = hooks.buildRegressionTrendPath([
      { x: 1, y: 100 },
      { x: 2, y: 150 },
      { x: 3, y: 220 },
      { x: 4, y: 240 }
    ], {
      xMin: 0,
      xMax: 5,
      yMin: 0,
      yMax: 200,
      projectX: value => value,
      // Line's production projector clamps, so hidden samples must be filtered first.
      projectY: value => Math.min(200, Math.max(0, value))
    });

    expect(path).toEqual({
      d: 'M1,100 L2,150',
      commandCount: 2,
      segmentCount: 1
    });
    expect(path.d).not.toContain(',200');
  });

  test('a nonlinear trend that leaves and re-enters the visible range restarts its SVG subpath', () => {
    const hooks = window.Components.line.__testHooks;
    const path = hooks.buildRegressionTrendPath([
      { x: 1, y: 100 },
      { x: 2, y: 120 },
      { x: 3, y: 220 },
      { x: 4, y: 230 },
      { x: 5, y: 140 },
      { x: 6, y: 160 }
    ], {
      xMin: 0,
      xMax: 7,
      yMin: 0,
      yMax: 200,
      projectX: value => value,
      projectY: value => value
    });

    expect(path).toEqual({
      d: 'M1,100 L2,120 M5,140 L6,160',
      commandCount: 4,
      segmentCount: 2
    });
  });

  test('broken-axis gaps also terminate and restart the trend path', () => {
    const hooks = window.Components.line.__testHooks;
    const path = hooks.buildRegressionTrendPath([
      { x: 1, y: 100 },
      { x: 2, y: 120 },
      { x: 3, y: 150 },
      { x: 4, y: 180 },
      { x: 5, y: 190 }
    ], {
      xMin: 0,
      xMax: 6,
      yMin: 0,
      yMax: 200,
      isYVisible: value => value < 130 || value > 170,
      projectX: value => value,
      projectY: value => value
    });

    expect(path).toEqual({
      d: 'M1,100 L2,120 M4,180 L5,190',
      commandCount: 4,
      segmentCount: 2
    });
  });

  test('connection controls and rendering resolve the same source identity, even with missing plot IDs', () => {
    const hooks = window.Components.line.__testHooks;
    const options = {prismDatasetPresentation:[
      {sourceId:'A',index:0,connectLines:false},
      {sourceId:'B',index:1,connectLines:true}
    ],prismDatasetIds:['A','B'],seriesStyles:{}};
    expect(hooks.resolveSeriesConnection(options,{sourceId:'B',index:1,name:'same'},false)).toBe(true);
    expect(hooks.resolveSeriesConnection(options,{sourceId:'A',index:0,name:'same'},false)).toBe(false);
    expect(hooks.resolveSeriesConnection(options,{sourceId:'missing',index:0,name:'same'},false)).toBe(true);
    expect(hooks.createSeriesPresentation(['same','same'],options).map(entry=>entry.connectLines)).toEqual([false,true]);
    const override = {...options,seriesStyles:{'plot:20':{connectLines:false}},
      prismDatasetPresentation:[{sourceId:'B',plotObjectId:20,index:1,connectLines:true}]};
    expect(hooks.resolveSeriesConnection(override,{plotObjectId:20,sourceId:'B',index:1,name:'same'},false)).toBe(false);
  });
});
