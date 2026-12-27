const { loadComponentTestBootstrap } = require('../../test-support/componentTestBootstrap');

describe('Scatter regression overlay range', () => {
  beforeEach(() => {
    jest.resetModules();
    global.Main = {};
    global.Components = {};
    global.Shared = {};
    loadComponentTestBootstrap('scatter');
  });

  test('saved Scatter raw analysis preserves observation identity and rejects unverified projections', () => {
    const { projectSavedRawStatsContext } = window.Components.scatter;
    const payload = {
      type: 'scatter',
      data: [['Label', 'X', 'Y'], ['A', 1, 2], ['B', 2, 4], ['C', 3, 5]],
      config: { graphType: 'scatter', tableFormat: 'single', stats: { observationUnit: 'individual' } },
      exclusions: { cells: [[2, 2]] }
    };
    const context = projectSavedRawStatsContext(payload, { sort: [] });
    expect(context.points.map(({ x, y, sourceRow, sourceColumn }) => [x, y, sourceRow, sourceColumn]))
      .toEqual([[1, 2, 1, 2], [3, 5, 3, 2]]);
    expect(projectSavedRawStatsContext(payload, { sort: [{ colId: 'c1', sort: 'desc' }] })).toBeNull();
    expect(projectSavedRawStatsContext({ ...payload, activeDataViewId: 'analysis' })).toBeNull();
    expect(projectSavedRawStatsContext({ ...payload, filters: { columns: { c1: {} } } })).toBeNull();
  });

  test('saveback verifies independently refitted diagnostics and rejects changed definitions, forged output and stale revisions', async () => {
    const scatter = window.Components.scatter;
    const regression = window.Shared.regressionTools;
    const persistence = window.Shared.dataViewPersistence;
    const payload = {
      type: 'scatter',
      data: [['Label', 'X', 'Y'], ['A', 1, 2], ['B', 2, 4], ['C', 3, 5], ['D', 4, 8]],
      config: { graphType: 'scatter', tableFormat: 'single',
        stats: { observationUnit: 'individual', regressionMode: 'linear', fitMethod: 'ols', fitSpec: {} } }
    };
    const fit = () => {
      const { points, domain } = scatter.projectSavedRawStatsContext(payload, {});
      const model = scatter.__testHooks.fitScatterRegressionModel(points, { mode: 'linear', method: 'ols', domain });
      return { points, model };
    };
    const { points, model } = fit();
    const output = (id, type, computationKey, data) => ({
      id, kind: 'derived', readOnly: false, replayable: false, sourceViewId: 'raw',
      sourceDatasetRevision: 4, computationKey, data,
      transformSpec: { type, runtimeOnly: true, numericalVersion: persistence.REGRESSION_RESIDUAL_VERSION }
    });
    const raw = { id: 'raw', kind: 'raw', revision: 4, data: payload.data };
    const residual = output('residual', 'residuals', 'scatter:residuals', regression.buildResidualsMatrix(points, model));
    const qq = output('qq', 'qq-residuals', 'scatter:residual-qq', regression.buildResidualQqMatrix(points, model));
    payload.dataViews = { views: [raw, residual, qq] };
    expect(scatter.verifySavedRawRegressionViews(payload, {})).toEqual(['residual', 'qq']);
    const document = window.Shared.prismDocument;
    const proof = await document.createSavebackProof(payload, {});
    expect(proof.verifiedPrimaryViewDefinitionHash).toMatch(/^[a-f0-9]{64}$/);
    const compare = () => document.compareSavebackProof(proof, payload, {});
    payload.data[2][2] = 3;
    raw.revision += 1;
    residual.sourceDatasetRevision = qq.sourceDatasetRevision = raw.revision;
    const replay = fit();
    residual.data = regression.buildResidualsMatrix(replay.points, replay.model);
    qq.data = regression.buildResidualQqMatrix(replay.points, replay.model);
    const comparison = await compare();
    expect(comparison.valid).toBe(true);
    expect(comparison.changedPaths).toEqual(['/payload/data']);
    residual.title = 'Edited';
    expect((await compare()).valid).toBe(false);
    delete residual.title;
    raw.revision += 1;
    expect((await compare()).valid).toBe(false);
    raw.revision -= 1;
    qq.data[1][1] += 1;
    expect((await compare()).valid).toBe(false);
  });

  test('automatic overlay bounds include a nonlinear fitted curve even without CI/PI', () => {
    const hooks = window.Components.scatter.__testHooks;
    const stats = {
      regression: {
        curveSamples: [
          { x: 7, y: 48 },
          { x: 18, y: 118 },
          { x: 28, y: 240 }
        ]
      }
    };

    expect(hooks.collectRegressionOverlayYBounds(stats, {
      includeTrend: true,
      includeConfidence: false,
      includePrediction: false,
      minX: 0,
      maxX: 30
    })).toEqual(expect.objectContaining({
      minY: 48,
      maxY: 240,
      modelCount: 1,
      trendSampleCount: 3,
      intervalSampleCount: 0
    }));
  });

  test('blank owner-state axis limits remain automatic during drawing', () => {
    const hooks = window.Components.scatter.__testHooks;

    expect(Number.isNaN(hooks.resolveManualLimitForDraw(null))).toBe(true);
    expect(Number.isNaN(hooks.resolveManualLimitForDraw(''))).toBe(true);
    expect(Number.isNaN(hooks.resolveManualLimitForDraw('   '))).toBe(true);
    expect(Number.isNaN(hooks.resolveManualLimitForDraw(false))).toBe(true);
    expect(hooks.resolveManualLimitForDraw(0)).toBe(0);
    expect(hooks.resolveManualLimitForDraw('12.5')).toBe(12.5);
  });

  test('keeps Prism automatic axis envelopes out of manual owner limits', () => {
    const hooks = window.Components.scatter.__testHooks;
    const automatic = hooks.resolveImportedAxisSettings({
      x: { manualMin: 1, manualMax: 2 },
      y: { manualMin: 3, manualMax: 4 }
    }, {
      axisRanges: {
        x: { min: 10, max: 20, manual: false },
        primaryY: { min: 100, max: 200, manual: false }
      },
      axisScales: {
        x: { type: 'linear', base: 10 },
        primaryY: { type: 'linear', base: 10 }
      }
    });

    expect(automatic.x).toEqual(expect.objectContaining({
      manualMin: null,
      manualMax: null,
      autoRangeHint: expect.objectContaining({ min: 10, max: 20 })
    }));
    expect(automatic.y).toEqual(expect.objectContaining({
      manualMin: null,
      manualMax: null,
      autoRangeHint: expect.objectContaining({ min: 100, max: 200 })
    }));

    const manual = hooks.resolveImportedAxisSettings({ x: {}, y: {} }, {
      axisRanges: {
        x: { min: 11, max: 19, manual: true },
        primaryY: { min: 101, max: 199, manual: true }
      }
    });
    expect(manual.x).toEqual(expect.objectContaining({ manualMin: 11, manualMax: 19 }));
    expect(manual.y).toEqual(expect.objectContaining({ manualMin: 101, manualMax: 199 }));
  });

  test('rebuilds missing cached raw bounds from valid cached points', () => {
    const hooks = window.Components.scatter.__testHooks;
    expect(hooks.expandRawBoundsFromPoints([
      { x: 17.99, y: 122.8 },
      { x: 28.11, y: 188.5 }
    ], {
      xMin: NaN,
      xMax: NaN,
      yMin: NaN,
      yMax: NaN
    })).toEqual({ xMin: 17.99, xMax: 28.11, yMin: 122.8, yMax: 188.5 });
  });

  test('does not filter valid points when axis limits are automatic', () => {
    const hooks = window.Components.scatter.__testHooks;
    const points = [
      { x: 17.99, y: 122.8 },
      { x: 28.11, y: 188.5 }
    ];
    expect(hooks.filterPointsToExplicitAxisRange(points, {
      xMin: NaN, xMax: NaN, yMin: NaN, yMax: NaN
    }, {
      xMin: NaN, xMax: NaN, yMin: NaN, yMax: NaN
    })).toEqual({ points, removed: 0 });
    expect(hooks.filterPointsToExplicitAxisRange(points, {
      xMin: -1000, xMax: 1000, yMin: -1000, yMax: 1000
    }, {
      xMin: 18, xMax: NaN, yMin: NaN, yMax: NaN
    })).toEqual({ points: [points[1]], removed: 1 });
  });

  test('overlay bounds combine trend and enabled uncertainty limits only inside the visible X domain', () => {
    const hooks = window.Components.scatter.__testHooks;
    const stats = {
      regression: {
        curveSamples: [
          { x: 5, y: 40 },
          { x: 15, y: 100 },
          { x: 25, y: 220 }
        ],
        intervals: {
          samples: [
            { x: 5, y: 40, ciLow: 35, ciHigh: 45, piLow: 30, piHigh: 50 },
            { x: 15, y: 100, ciLow: 90, ciHigh: 110, piLow: 80, piHigh: 120 },
            { x: 25, y: 220, ciLow: 200, ciHigh: 245, piLow: 180, piHigh: 270 }
          ]
        }
      }
    };

    const bounds = hooks.collectRegressionOverlayYBounds(stats, {
      includeTrend: true,
      includeConfidence: true,
      includePrediction: false,
      minX: 10,
      maxX: 20
    });

    expect(bounds).toEqual(expect.objectContaining({
      minY: 90,
      maxY: 110,
      modelCount: 1,
      trendSampleCount: 1,
      intervalSampleCount: 2
    }));
    const group={datasetIndex:0,seriesId:'group:0',stats};
    const options={includeTrend:true,includeConfidence:true,includePrediction:true,minX:10,maxX:20};
    const visible=hooks.collectRegressionOverlayYBounds({groupedSeriesStats:[group]},options);
    expect(visible).toEqual(expect.objectContaining({minY:80,maxY:120,modelCount:1}));
    const hiddenStyles={'group:0':{fitCurveVisible:false}};
    expect(hooks.collectRegressionOverlayYBounds({groupedSeriesStats:[group]},{...options,seriesStyles:hiddenStyles})).toBeNull();
    expect(hooks.collectRegressionOverlayYBounds(stats,{...options,groupedSeries:[group],seriesStyles:hiddenStyles})).toBeNull();
    expect(hooks.collectRegressionOverlayYBounds({groupedSeriesStats:[group]},{...options,seriesStyles:{'group:1':{fitCurveVisible:false}}})).toEqual(visible);
  });

  test('shared sampled support clips to the viewport without extrapolating or mutating the fit', () => {
    const samples = Object.freeze([
      Object.freeze({x:1,y:2,ciLow:1,ciHigh:3}),
      Object.freeze({x:3,y:6,ciLow:4,ciHigh:8})
    ]);
    const project = window.Shared.chartStyle.projectXYRegressionSamplesToView;
    expect(project(samples,0,4)).toEqual(samples);
    expect(project(samples,2,4)).toEqual([
      {x:2,y:4,ciLow:2.5,ciHigh:5.5},samples[1]
    ]);
    expect(project(samples,4,5)).toEqual([]);
    expect(window.Components.scatter.__testHooks.projectCurveSamplesToView(samples,2,4))
      .toEqual(project(samples,2,4));
    expect(samples[0]).toEqual({x:1,y:2,ciLow:1,ciHigh:3});
  });

  test('fitted trends do not bridge an unsampled broken log Y axis', () => {
    const build = window.Components.scatter.__testHooks.buildRegressionTrendPath;
    const points = [2,4,32,64].map((y,i) => ({x:i+1,y}));
    const project = {logY:true,logBaseY:2,projectX:x=>x,projectY:y=>y};
    const scale = {isBroken:true,segments:[{start:0,end:2},{start:5,end:7}]};
    expect(build(points,project).d).toBe('M1,1 L2,2 L3,5 L4,6');
    expect(build(points,{...project,brokenYScale:scale})).toEqual({
      d:'M1,1 L2,2 M3,5 L4,6',commandCount:4,segmentCount:2
    });
  });

  test('shared interval geometry respects log policies and never bridges an invalid sample',()=>{
    const build=window.Shared.chartStyle.buildXYRegressionIntervalPaths;
    const samples=[{x:1,lo:1,hi:4},{x:2,lo:2,hi:8},{x:4,lo:0,hi:16},
      {x:8,lo:4,hi:16},{x:16,lo:8,hi:32}];
    const result=build(samples,{lowerKey:'lo',upperKey:'hi',logX:true,logY:true,logBaseX:2,logBaseY:2,
      projectX:x=>x,projectY:y=>y});
    expect(result).toEqual({fill:'M0,2 L1,3 L1,1 L0,0 Z M3,4 L4,5 L4,3 L3,2 Z',
      lower:'M0,0 L1,1 M3,2 L4,3',upper:'M0,2 L1,3 M3,4 L4,5',segmentCount:2});
  });

  test('trend projection never turns out-of-range samples into a flat axis-edge plateau', () => {
    const hooks = window.Components.scatter.__testHooks;
    const path = hooks.buildRegressionTrendPath([
      { x: 7, y: 50 },
      { x: 20, y: 180 },
      { x: 25, y: 220 },
      { x: 28, y: 240 }
    ], {
      xMin: 0,
      xMax: 30,
      yMin: 0,
      yMax: 200,
      projectX: value => value,
      // Deliberately clamping projector: out-of-range samples must be rejected before this runs.
      projectY: value => Math.min(200, Math.max(0, value))
    });

    expect(path).toEqual({
      d: 'M7,50 L20,180',
      commandCount: 2,
      segmentCount: 1
    });
    expect(path.d).not.toContain(',200');
  });

  test('trend projection transforms base-2 axes with their owning scale bases', () => {
    const hooks = window.Components.scatter.__testHooks;
    const path = hooks.buildRegressionTrendPath([
      { x: 1, y: 1 },
      { x: 2, y: 4 },
      { x: 4, y: 16 }
    ], {
      logX: true,
      logY: true,
      logBaseX: 2,
      logBaseY: 2,
      xMin: 0,
      xMax: 2,
      yMin: 0,
      yMax: 4,
      projectX: value => value,
      projectY: value => value
    });

    expect(path).toEqual({
      d: 'M0,0 L1,2 L2,4',
      commandCount: 3,
      segmentCount: 1
    });
  });

  test('trend projection starts a new segment after an out-of-range excursion instead of bridging across it', () => {
    const hooks = window.Components.scatter.__testHooks;
    const path = hooks.buildRegressionTrendPath([
      { x: 1, y: 100 },
      { x: 2, y: 220 },
      { x: 3, y: 150 },
      { x: 4, y: 160 }
    ], {
      xMin: 0,
      xMax: 5,
      yMin: 0,
      yMax: 200,
      projectX: value => value,
      projectY: value => value
    });

    expect(path).toEqual({
      d: 'M3,150 L4,160',
      commandCount: 2,
      segmentCount: 1
    });
  });

  test('shared XY source rows preserve physical identities, exclusion and grouped replicate positions', () => {
    const hooks=window.Components.scatter.__testHooks;
    const data=[['Label','X1','X2','A1','A2','B1','B2'],['P',2,4,10,null,20,22],['Q',null,null,1,2,3,4]];
    const analysis={data,rowCount:3,colCount:7,isColumnExcluded:col=>col===4||col===5,
      toPhysicalRow:row=>row===1?9:row,toPhysicalColumn:col=>100+col};
    const grouped=hooks.buildColumnLayout(data,{graphType:'scatter',tableFormat:'grouped',replicates:2,groupedXReplicates:true,seriesGroupLabels:['A','B']});
    const columns=hooks.resolveSourceColumns(analysis,grouped);
    const series={plotObjectIdAt:i=>'plot-'+i,nativeDatasetIdAt:i=>'dataset-'+i};
    const row=hooks.readXYSourceRow(analysis,grouped,columns,series,1);
    expect(row.reason).toBeNull();
    expect(row.observations).toEqual([
      expect.objectContaining({x:3,sourceRow:9,sourceColumns:[103],replicates:[10],replicateIndices:[0],nativeDatasetId:'dataset-0'}),
      expect.objectContaining({x:3,sourceRow:9,sourceColumns:[106],replicates:[22],replicateIndices:[1],nativeDatasetId:'dataset-1'})
    ]);
    expect(hooks.readXYSourceRow(analysis,grouped,columns,series,2).observations).toEqual([]);
    const raw=hooks.buildColumnLayout(data,{graphType:'scatter',tableFormat:'single'});
    const single=hooks.readXYSourceRow(analysis,raw,hooks.resolveSourceColumns(analysis,raw),series,1);
    expect(single.observations).toEqual([expect.objectContaining({x:2,y:4,sourceRow:9,sourceColumn:102})]);
    const context=hooks.buildStatsContextPayload({statisticalObservations:row.observations,groupedScatterActive:true,tabId:'owner-A'});
    expect(context.tabId).toBe('owner-A');
    expect(context.points.map(p=>p.y)).toEqual([10,22]);
  });

  test('seed inputs are owner-local, editable and scoped to their original source', () => {
    const hooks = window.Components.scatter.__testHooks;
    const recipe = {modelId:'onePhaseDecay',xScale:'linear',series:[
      {sourceDatasetId:'A',initialValues:{Y0:10,Plateau:1,K:0.2}},
      {sourceDatasetId:'B',initialValues:{Y0:20,Plateau:2,K:0.5}}
    ]};
    let analysisView = {id:'raw',readOnly:false};
    let selectedView = analysisView;
    const owner = {tabId:'owner-A',state:{prismDatasetIds:['A','B'],
      analysisSettings:hooks.normalizeAnalysisSettings({regressionMode:recipe.modelId,...hooks.fitInputsFromRecipe(recipe)})},
      managers:{dataViews:{getActiveView:()=>selectedView,getAnalysisView:()=>analysisView}}};
    const before = hooks.buildFitSpec(owner);
    expect(before.initialValuesBySourceId).toEqual({A:recipe.series[0].initialValues,B:recipe.series[1].initialValues});
    expect(owner.state.analysisSettings.comparisonIntent).toBe('none');
    expect(before.globalFit).toBeUndefined();
    const legacy={...owner,state:{...owner.state,analysisSettings:{...owner.state.analysisSettings,comparisonIntent:'legacy'}}};
    expect(hooks.buildFitSpec(legacy).globalFit).toEqual(expect.objectContaining({enabled:false,compareCommonCurve:false}));
    expect(hooks.buildFitSpec({tabId:'owner-B',state:{analysisSettings:hooks.normalizeAnalysisSettings()}}).initialValuesBySourceId).toBeUndefined();
    // Selecting a terminal report must not change its scientific source.
    selectedView = {id:'result',readOnly:true,sourceViewId:'raw'};
    expect(hooks.buildFitSpec(owner).initialValuesBySourceId).toEqual(before.initialValuesBySourceId);
    analysisView = {id:'another-view',readOnly:false};
    selectedView = analysisView;
    expect(hooks.buildFitSpec(owner).initialValuesBySourceId).toBeUndefined();
    analysisView = {id:'raw',readOnly:false};
    selectedView = analysisView;
    const stored = JSON.parse(JSON.stringify({regression:{fitInputs:owner.state.analysisSettings}}));
    expect(hooks.fitInputsFromPayload(stored,recipe.modelId,recipe).initialValuesJson).toBe(owner.state.analysisSettings.initialValuesJson);
    owner.state.analysisSettings.initialValuesJson = '{"Y0":8,"Plateau":0,"K":0.1}';
    expect(hooks.buildFitSpec(owner).initialValues).toEqual({Y0:8,Plateau:0,K:0.1});
    expect(hooks.buildFitSpec(owner).initialValuesBySourceId).toBeUndefined();
    owner.state.analysisSettings.initialValuesJson = '';
    expect(hooks.buildFitSpec(owner).initialValues).toBeUndefined();
    expect(hooks.fitInputsFromPayload({regression:{fitInputs:owner.state.analysisSettings}},recipe.modelId,recipe).initialValuesJson).toBe('');
  });
});
