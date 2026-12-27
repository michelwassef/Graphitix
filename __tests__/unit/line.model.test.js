'use strict';

describe('Line model and normalization helpers', () => {
  let hooks;

  beforeEach(() => {
    jest.resetModules();
    global.Shared = global.window.Shared = {};
    global.Components = global.window.Components = {};
    global.Main = global.window.Main = {};
    require('../../js/shared/chartStyle.js');
    require('../../js/shared/workspaceToolbar.js');
    require('../../js/shared/stats.js');
    require('../../js/shared/summaryData.js');
    require('../../js/shared/linkedDatasets.js');
    require('../../js/components/line.js');
    hooks = global.Components.line.__testHooks;
  });

  test('ordinary area paint is independent of stroke with exact legacy defaults',()=>{
    const resolve=hooks.resolveAreaFill;
    expect(resolve({}, {connected:true,color:'#123456',alpha:.2}))
      .toEqual({visible:true,color:'#123456',opacity:.8*.35});
    expect(resolve({}, {connected:false,color:'#123456',alpha:0}))
      .toEqual({visible:false,color:'#123456',opacity:.35});
    const independent={areaFillVisible:true,areaFillColor:'#c00000',areaFillOpacity:.8};
    for(const connected of [true,false]){
      expect(resolve(independent,{connected,color:'#0070c0',alpha:1}))
        .toEqual({visible:true,color:'#c00000',opacity:.8});
    }
    expect(resolve({...independent,areaFillVisible:false,areaFillOpacity:0}))
      .toEqual({visible:false,color:'#c00000',opacity:0});
  });

  test('first one-axis redraw after restore cannot freeze a provisional Line margin', () => {
    const svgBox = {
      dataset: {
        resizerAspectLocked: 'false',
        resizerLastAxis: 'x',
        resizerAxisViewportLockAxis: 'x',
        resizerAxisViewportLockUntil: String(Date.now() + 5000)
      }
    };

    const provisional = hooks.stabilizeResizeMargin(
      { top: 36, right: 24, bottom: 64, left: 56 },
      { svgBox, commitBaseline: false }
    );
    const measured = hooks.stabilizeResizeMargin(
      { top: 36, right: 24, bottom: 64, left: 92 },
      { svgBox }
    );
    const laterPass = hooks.stabilizeResizeMargin(
      { top: 36, right: 24, bottom: 64, left: 108 },
      { svgBox }
    );

    expect(provisional.left).toBe(56);
    expect(measured.left).toBe(92);
    expect(laterPass.left).toBe(92);
  });

  test('Line view state drops legacy transient resize locks during hydration', () => {
    const normalized = hooks.normalizeViewState({
      viewMode: '2d',
      resizeMarginLock: { top: 1, right: 2, bottom: 3, left: 4 },
      resizeViewportLock: {
        axis: 'x',
        until: Date.now() + 5000,
        stable: { graphViewportStableWidth: '427', graphViewportStableHeight: '427' }
      }
    });

    expect(normalized).not.toHaveProperty('resizeMarginLock');
    expect(normalized).not.toHaveProperty('resizeViewportLock');
  });

  test('grouped header cleanup preserves literal punctuation and removes only explicit replicate suffixes', () => {
    expect(hooks.normalizeGroupedHeaderLabel('Ezh2 -/-', 'Group 1 title')).toBe('Ezh2 -/-');
    expect(hooks.normalizeGroupedHeaderLabel('Condition -', 'Group 1 title')).toBe('Condition -');
    expect(hooks.normalizeGroupedHeaderLabel('Condition Rep 2', 'Group 1 title')).toBe('Condition');
    expect(hooks.normalizeGroupedHeaderLabel('Condition: Replicate 3', 'Group 1 title')).toBe('Condition');
    expect(hooks.normalizeGroupedHeaderLabel('Condition - Replicate 3', 'Group 1 title')).toBe('Condition');
    expect(hooks.normalizeGroupedHeaderLabel('Ezh2 -/- Rep 1', 'Group 1 title')).toBe('Ezh2 -/-');
    expect(hooks.normalizeGroupedHeaderLabel('Ezh2 -/- (Rep 1)', 'Group 1 title')).toBe('Ezh2 -/-');
    expect(hooks.normalizeGroupedHeaderLabel('Condition-Rep 1', 'Group 1 title')).toBe('Condition');
    expect(hooks.normalizeGroupedHeaderLabel('Series 1', 'Group 1 title')).toBe('Group 1 title');
    expect(hooks.normalizeGroupedHeaderLabel('Series 1 Rep 2', 'Group 1 title')).toBe('Group 1 title');
    expect(hooks.normalizeGroupedHeaderLabel('Group 1 title', 'Group 1 title')).toBe('Group 1 title');
    expect(hooks.normalizeGroupedHeaderLabel('Dose title', 'Group 1 title')).toBe('Dose title');
    expect(hooks.normalizeGroupedHeaderLabel('Dose title Rep 1', 'Group 1 title')).toBe('Dose title');
    expect(hooks.inferSeriesBaseName('Cecr2', 'Series 1')).toBe('Cecr2');
    expect(hooks.inferSeriesBaseName('Hey1', 'Series 1')).toBe('Hey1');
    expect(hooks.inferSeriesBaseName('Y1', 'Series 1')).toBe('Y1');
    expect(hooks.inferSeriesBaseName('Y2', 'Series 1')).toBe('Y2');
    expect(hooks.inferSeriesBaseName('Ezh2 -/- Rep 1', 'Series 1')).toBe('Ezh2 -/-');
    expect(hooks.resolve2dSeriesLabelsFromHeader(['X', 'Cecr2', 'Hey1', 'Y1', 'Y2'], 4, { replicates: 1 }))
      .toEqual(['Cecr2', 'Hey1', 'Y1', 'Y2']);
  });

  test('Line grouped tables retain Prism replicate counts above the old ten-column cap', () => {
    expect(hooks.clampReplicateCount(200)).toBe(200);
    expect(hooks.clampReplicateCount(1001)).toBe(1000);
    const labels = ['Control', 'Treatment'];
    const header = ['X'];
    for (const label of labels) {
      for (let replicate = 1; replicate <= 200; replicate += 1) {
        header.push(`${label} Rep ${replicate}`);
      }
    }
    const source = [header, [0, ...Array.from({ length: 400 }, (_, index) => index + 1)]];

    const normalized = hooks.normalizeGroupedHeaderRow({
      getData: () => source,
      setDataAtCell: changes => changes.forEach(([row, column, value]) => { source[row][column] = value; }),
      countCols: () => source[0].length
    }, { forceGrouped: true, replicates: 200 });

    expect(normalized).toBe(true);
    expect(source[0][1]).toBe('Control');
    expect(source[0][200]).toBe('');
    expect(source[0][201]).toBe('Treatment');
    expect(source[0][400]).toBe('');
  });

  test('grouped row normalization preserves Prism group identity and clears replicate headings', () => {
    const data = [
      ['X', 'Ezh2 -/- Rep 1', 'Ezh2 -/- Rep 2', 'Ezh2 rescue Rep 1', 'Ezh2 rescue Rep 2'],
      [0, 1, 2, 3, 4]
    ];
    const hot = {
      getData: () => data,
      setDataAtCell: changes => changes.forEach(([row, column, value]) => { data[row][column] = value; }),
      countCols: () => data[0].length
    };

    expect(hooks.normalizeGroupedHeaderRow(hot, { forceGrouped: true, replicates: 2 })).toBe(true);
    expect(data[0]).toEqual(['X', 'Ezh2 -/-', '', 'Ezh2 rescue', '']);
  });

  test('canonical grouped header normalization is idempotent and keeps display names separate', () => {
    const data = [
      ['Hours', 'Series 1', 'Rep 2', 'Dose title Rep 1', 'Dose title Rep 2'],
      [0, 1, 2, 3, 4]
    ];
    const hot = {
      getData: () => data,
      setDataAtCell: jest.fn(changes => changes.forEach(([row, column, value]) => { data[row][column] = value; })),
      countCols: () => data[0].length
    };
    const options = { forceGrouped: true, replicates: 2 };
    expect(hooks.normalizeGroupedHeaderRow(hot, options)).toBe(true);
    expect(data[0]).toEqual(['Hours', 'Group 1 title', '', 'Dose title', '']);
    const canonical = JSON.parse(JSON.stringify(data));
    expect(hooks.resolve2dSeriesLabelsFromHeader(data[0], 2, options)).toEqual(['Group 1', 'Dose']);
    for(let i=0;i<3;i++){
      expect(hooks.normalizeGroupedHeaderRow(hot, options)).toBe(false);
      expect(data).toEqual(canonical);
    }
    expect(hot.setDataAtCell).toHaveBeenCalledTimes(1);
  });

  test('3D conversion from grouped replicates keeps custom X headers stable', () => {
    const grouped = [
      ['Hours', 'Control Rep 1', 'Control Rep 2', 'Control Rep 3', 'Treated Rep 1', 'Treated Rep 2', 'Treated Rep 3'],
      [0, 45, 43, 47, 50, 48, 49],
      [24, 58, 60, 57, 68, 70, 69],
      [48, 72, 71, 74, 80, 82, 81]
    ];

    const converted = hooks.buildLine3dMatrixFrom2d(grouped, 3);
    expect(hooks.isLine3dDatasetHeaderMatrix(converted.data)).toBe(true);
    expect(hooks.inferLine3dSeriesCount(converted.data)).toBe(2);
    expect(converted.data[1].slice(0, 6)).toEqual(['Hours', 'Y', 'Z', 'Hours', 'Y', 'Z']);

    const once = hooks.applyLine3dHeaderRow(converted.data, hooks.inferLine3dSeriesCount(converted.data));
    const twice = hooks.applyLine3dHeaderRow(once, hooks.inferLine3dSeriesCount(once));

    expect(hooks.inferLine3dSeriesCount(once)).toBe(2);
    expect(hooks.inferLine3dSeriesCount(twice)).toBe(2);
    expect(once[0].length).toBe(6);
    expect(twice[0].length).toBe(6);
  });

  test('canonical 3D headers remain idempotent with descriptive axis titles', () => {
    const matrix = [
      ['Subject 1', '', '', 'Subject 2', '', ''],
      ['Time (h)', 'Concentration (µg/mL)', 'Subject index', 'Time (h)', 'Concentration (µg/mL)', 'Subject index'],
      [0.25, 1.5, 1, 0.25, 2.03, 2],
      [0.5, 0.94, 1, 0.5, 1.63, 2]
    ];

    expect(hooks.isLine3dDatasetHeaderMatrix(matrix)).toBe(true);
    expect(hooks.inferLine3dSeriesCount(matrix)).toBe(2);
    const once = hooks.applyLine3dHeaderRow(matrix, 2);
    const twice = hooks.applyLine3dHeaderRow(once, 2);

    expect(once.slice(0, 4)).toEqual(matrix);
    expect(twice).toEqual(once);
    expect(twice[0]).toHaveLength(6);

    const withBlankEditableTitle = matrix.map(row => row.slice());
    withBlankEditableTitle[1][1] = '';
    expect(hooks.isLine3dDatasetHeaderMatrix(withBlankEditableTitle)).toBe(true);
    const normalizedBlankTitle = hooks.applyLine3dHeaderRow(withBlankEditableTitle, 2);
    expect(normalizedBlankTitle[1][1]).toBe('Y');
    expect(hooks.applyLine3dHeaderRow(normalizedBlankTitle, 2)).toEqual(normalizedBlankTitle);
  });

  test('empty X columns use observation numbers without filling or compressing the source', () => {
    const matrix = [['X', 'Y'], ['', 3], [null, ''], ['  ', 5]];
    const model = hooks.build2dSeriesDataModel(matrix, { replicates: 1 });
    expect(model.series[0].points.map(point => point && [point.x, point.y])).toEqual([[1, 3], null, [3, 5]]);
    expect(matrix).toEqual([['X', 'Y'], ['', 3], [null, ''], ['  ', 5]]);
    const explicit = hooks.build2dSeriesDataModel([['X', 'Y'], [0, 3], ['', 4], [8, 5]], { replicates: 1 });
    expect(explicit.series[0].points.map(point => point && point.x)).toEqual([0, null, 8]);
    const invalid = hooks.build2dSeriesDataModel([['X', 'Y'], ['bad', 3], ['', 4]], { replicates: 1 });
    expect(invalid.ok).toBe(false);
  });

  test('line 2D series data model keeps raw replicate statistics independent of log display', () => {
    const matrix = [
      ['X', 'Control', 'Control', 'Treatment', 'Treatment'],
      [0, 2, 4, 10, 14],
      [1, 3, 5, 12, 16]
    ];
    const model = hooks.build2dSeriesDataModel(matrix, {
      replicates: 2,
      logX: true,
      logY: true,
      logPlusOneX: true,
      logPlusOneY: true
    });

    expect(model.ok).toBe(true);
    expect(model.labels).toEqual(['Control', 'Treatment']);
    expect(model.seriesWithData).toHaveLength(2);
    expect(model.seriesWithData[0].points[0]).toEqual(expect.objectContaining({
      x: 0,
      y: 3,
      replicateCount: 2,
      replicates: [2, 4]
    }));
    expect(model.seriesWithData[0].points[0].stdev).toBeCloseTo(Math.SQRT2, 10);
    expect(model.seriesWithData[0].points[0].lower).toBeCloseTo(3 - Math.SQRT2, 10);
    expect(model.seriesWithData[0].points[0].upper).toBeCloseTo(3 + Math.SQRT2, 10);
    expect(model.xMinRaw).toBe(0);
    expect(model.xMaxRaw).toBe(1);
  });

  test('grouped uncertainty band reuses the exact mean ± sample-SD bounds used by error bars', () => {
    const matrix = [
      ['Time', 'Group A', 'Group A', 'Group A'],
      [0, 1, 2, 3],
      [1, 2, 4, 6],
      [2, '', '', '']
    ];
    const model = hooks.build2dSeriesDataModel(matrix, { replicates: 3, uncertaintyDisplay: 'bars' });
    const band = hooks.build2dSeriesDataModel(matrix, { replicates: 3, uncertaintyDisplay: 'band' });

    expect(model.ok).toBe(true);
    expect(band.ok).toBe(true);
    expect(model.seriesWithData).toHaveLength(1);
    expect(model.seriesWithData[0].uncertaintyDisplay).toBe('bars');
    expect(band.seriesWithData[0].uncertaintyDisplay).toBe('band');
    expect(band.seriesWithData[0].points).toEqual(model.seriesWithData[0].points);
    expect([band.xMinRaw, band.xMaxRaw, band.yMinRaw, band.yMaxRaw]).toEqual([0, 1, 1, 6]);
    expect([model.xMinRaw, model.xMaxRaw, model.yMinRaw, model.yMaxRaw]).toEqual([0, 1, 1, 6]);
    const [firstPoint, secondPoint, gapPoint] = model.seriesWithData[0].points;
    expect(firstPoint).toEqual(expect.objectContaining({
      x: 0,
      y: 2,
      replicateCount: 3,
      replicates: [1, 2, 3],
      stdev: 1,
      lower: 1,
      upper: 3
    }));
    expect(secondPoint).toEqual(expect.objectContaining({
      x: 1,
      y: 4,
      replicateCount: 3,
      replicates: [2, 4, 6],
      stdev: 2,
      lower: 2,
      upper: 6
    }));
    expect(gapPoint).toBeNull();

    expect(hooks.buildProjectedUncertaintyBandPath([
      { x: 10, upperY: 30, lowerY: 50 },
      { x: 40, upperY: 20, lowerY: 60 }
    ])).toBe('M10,30 L40,20 L40,60 L10,50 Z');
    expect(hooks.buildProjectedUncertaintyBandPath([
      { x: 10, upperY: 30, lowerY: 50 }
    ])).toBeNull();
    expect(hooks.buildProjectedUncertaintyBandPath([
      { x: 10, upperY: 30, lowerY: 50 },
      { x: 40, upperY: Number.NaN, lowerY: 60 }
    ])).toBeNull();
    expect(hooks.sanitizeUncertaintyDisplay('band')).toBe('band');
    expect(hooks.sanitizeUncertaintyDisplay('source')).toBe('source');
    expect(hooks.sanitizeUncertaintyDisplay('none')).toBe('none');
    expect(hooks.sanitizeUncertaintyDisplay('anything-else')).toBe('bars');
  });

  test.each([
    ['mean', [null, null]],
    ['mean-sd', [1, 3]],
    ['mean-sem', [2 - 1 / Math.sqrt(3), 2 + 1 / Math.sqrt(3)]],
    ['mean-range', [1, 3]],
    ['mean-ci', [2 - 4.302652729911275 / Math.sqrt(3), 2 + 4.302652729911275 / Math.sqrt(3)]]
  ])('renders Prism XY %s summary bounds from its replicates', (presentation, bounds) => {
    const matrix = [
      ['Time', 'Group A', 'Group A', 'Group A'],
      [0, 1, 2, 3]
    ];
    const model = hooks.build2dSeriesDataModel(matrix, {
      replicates: 3,
      uncertaintyDisplay: 'source',
      prismXYPresentation: [presentation],
      prismXYUncertaintyVisible: [true]
    });

    if(bounds[0] == null){
      expect(model.seriesWithData[0].points[0].lower).toBeNull();
    }else{
      expect(model.seriesWithData[0].points[0].lower).toBeCloseTo(bounds[0], presentation === 'mean-ci' ? 8 : 10);
    }
    if(bounds[1] == null){
      expect(model.seriesWithData[0].points[0].upper).toBeNull();
    }else{
      expect(model.seriesWithData[0].points[0].upper).toBeCloseTo(bounds[1], presentation === 'mean-ci' ? 8 : 10);
    }
    expect(model.seriesWithData[0].uncertaintyDisplay).toBe(presentation === 'mean-ci' ? 'band'
      : presentation === 'mean' ? 'none' : 'bars');
  });

  test.each([false, true])('explicit bars and band retain identical SD even with native CI metadata (logY=%s)', logY => {
    const matrix = [['X', 'A', 'A', 'A'], [1, 1, 2, 3], [2, 2, 4, 6], [3, 5, '', '']];
    const options = { replicates: 3, logY, prismDatasetIds: ['a'],
      prismDatasetPresentation: [{ sourceId: 'a', xyPresentation: 'mean-ci', uncertaintyVisible: true }] };
    const source = hooks.build2dSeriesDataModel(matrix, { ...options, uncertaintyDisplay: 'source' });
    const bars = hooks.build2dSeriesDataModel(matrix, { ...options, uncertaintyDisplay: 'bars' });
    const band = hooks.build2dSeriesDataModel(matrix, { ...options, uncertaintyDisplay: 'band' });
    expect(source.seriesWithData[0].points[0].upper).toBeCloseTo(2 + 4.302652729911275 / Math.sqrt(3), 8);
    expect(bars.seriesWithData[0].points).toEqual(band.seriesWithData[0].points);
    expect([bars.yMinRaw, bars.yMaxRaw]).toEqual([1, 6]);
    expect([band.yMinRaw, band.yMaxRaw]).toEqual([1, 6]);
    expect(band.seriesWithData[0].points[2]).toMatchObject({ y: 5, lower: null, upper: null });
    expect(options.prismDatasetPresentation[0].xyPresentation).toBe('mean-ci');
  });

  test.each(['bars', 'band'])('ordinary %s uses the selected SEM with unequal replicate counts', display => {
    const data = [['X', 'A', 'A', 'A'], [0, 1, 2, 3], [1, 2, 4, ''], [2, 7, '', '']];
    const model = hooks.build2dSeriesDataModel(data, { replicates: 3, uncertaintyDisplay: display, uncertaintyMetric: 'sem' });
    expect(model.seriesWithData[0].points[0]).toMatchObject({ summary: 'mean-sem' });
    expect(model.seriesWithData[0].points[0].upper).toBeCloseTo(2 + 1 / Math.sqrt(3), 12);
    expect(model.seriesWithData[0].points[1]).toMatchObject({ lower: 2, upper: 4 });
    expect(model.seriesWithData[0].points[2]).toMatchObject({ lower: null, upper: null });
  });

  test('legacy imported uniform and mixed uncertainty settings migrate without changing computed geometry', () => {
    const matrix = [['X', 'A', 'A', 'B', 'B'], [0, 2, 4, 6, 10], [1, 4, 8, 10, 12]];
    for(const presentations of [['mean-sem', 'mean-sem'], ['mean-sd', 'mean-sem'], ['mean-ci', 'individual'], ['mean', 'mean-sd']]){
      const previous = { uncertaintyDisplay: 'source', replicates: 2,
        prismXYPresentation: presentations, prismXYUncertaintyVisible: [true, true] };
      const settings = hooks.normalizeUncertaintySettings(previous);
      expect(settings.uncertaintyDisplay).not.toBe('source');
      const original = hooks.build2dSeriesDataModel(matrix, previous);
      const migrated = hooks.build2dSeriesDataModel(matrix, { ...previous, ...settings });
      expect(migrated.seriesWithData).toEqual(original.seriesWithData);
      expect([migrated.yMinRaw, migrated.yMaxRaw]).toEqual([original.yMinRaw, original.yMaxRaw]);
    }
    expect(hooks.normalizeUncertaintySettings({ uncertaintyDisplay: 'source', prismXYPresentation: ['mean-sem'] }))
      .toEqual({ uncertaintyDisplay: 'bars', uncertaintyMetric: 'sem' });
  });

  test('ordinary display changes preserve mixed dataset metrics and exact source identities', () => {
    const records = Shared.datasetPresentation.normalize([
      { sourceId: 'a', plotObjectId: 'p-a', xyPresentation: 'mean-sd', uncertaintyVisible: true },
      { sourceId: 'b', plotObjectId: 'p-b', xyPresentation: 'mean-sem', uncertaintyVisible: true }
    ]);
    const previous = { uncertaintyDisplay: 'bars', uncertaintyMetric: 'mixed',
      prismDatasetPresentation: records, prismXYPresentation: ['mean-sd', 'mean-sem'] };
    const band = hooks.planUncertaintySettings(previous, { uncertaintyDisplay: 'band' });
    expect(band.prismDatasetPresentation).toEqual(records.map(record=>({...record,uncertaintyGeometry:'band'})));
    const sem = hooks.planUncertaintySettings(band, { uncertaintyMetric: 'sem' });
    expect(sem.prismDatasetPresentation.map(r => [r.sourceId, r.plotObjectId, r.xyPresentation]))
      .toEqual([['a','p-a','mean-sem'], ['b','p-b','mean-sem']]);
    expect(previous.prismDatasetPresentation).toEqual(records);
  });

  test('mixed Line geometry is independent of interval type in the ordinary series model',()=>{
    const matrix=[['X','A','A','B','B','C','C'],[1,2,4,6,10,1,3],[2,4,8,10,12,2,4]];
    const records=Shared.datasetPresentation.normalize([
      {sourceId:'a',xyPresentation:'mean-ci',uncertaintyGeometry:'bars',uncertaintyVisible:true},
      {sourceId:'b',xyPresentation:'mean-sem',uncertaintyGeometry:'band',uncertaintyVisible:true},
      {sourceId:'c',xyPresentation:'mean',uncertaintyVisible:false}
    ]);
    const model=hooks.build2dSeriesDataModel(matrix,{replicates:2,uncertaintyDisplay:'mixed',
      uncertaintyMetric:'mixed',prismDatasetIds:['a','b','c'],prismDatasetPresentation:records});
    expect(model.seriesWithData.map(series=>series.uncertaintyDisplay)).toEqual(['bars','band','none']);
    const reopened=hooks.build2dSeriesDataModel(matrix,{replicates:2,
      ...Shared.datasetPresentation.xyUncertaintyFromRecords({prismDatasetPresentation:records},'line'),
      prismDatasetIds:['a','b','c'],prismDatasetPresentation:JSON.parse(JSON.stringify(records))});
    expect(reopened.seriesWithData).toEqual(model.seriesWithData);
  });

  test('entered summary uncertainty retains its selected metric when switching display', () => {
    const matrix = [['X', 'A', '', ''], [1, 2, 1, 4], [2, 4, 2, 4]];
    const summarySource = { layout: 'xy', datasets: 1,
      format: { version: 1, kind: 'summary', center: 'mean', uncertainty: 'sd', sampleSize: true } };
    for(const [metric, expected] of [['sd', [1, 3]], ['sem', [1.5, 2.5]]]){
      const options = { summarySource, summaryDisplay: metric };
      const bars = hooks.build2dSeriesDataModel(matrix, { ...options, uncertaintyDisplay: 'bars' });
      const band = hooks.build2dSeriesDataModel(matrix, { ...options, uncertaintyDisplay: 'band' });
      expect(bars.ok).toBe(true);
      expect(band.seriesWithData[0].points).toEqual(bars.seriesWithData[0].points);
      const first = band.seriesWithData[0].points[0];
      expect([first.lower, first.upper]).toEqual(expected);
      expect([band.yMinRaw, band.yMaxRaw]).toEqual([bars.yMinRaw, bars.yMaxRaw]);
    }
  });

  test('ordinary grouped Line supports individual replicate values without Prism metadata', () => {
    const matrix = [
      ['Time', 'Group A', 'Group A', 'Group B', 'Group B'],
      [1, 2, 10, 4, 9],
      [2, '', 11, 5, 10],
      [3, 6, 12, 6, 11]
    ];
    const individual = hooks.build2dSeriesDataModel(matrix, { replicates: 2, uncertaintyDisplay: 'individual' });
    expect(individual.seriesWithData).toHaveLength(2);
    expect(individual.seriesWithData.every(series => series.individualValues && series.uncertaintyDisplay === 'none'))
      .toBe(true);
    expect(individual.seriesWithData[0].points.map(point => point.replicateSlots))
      .toEqual([[2, 10], [null, 11], [6, 12]]);
    const range = { xMin: 1, xMax: 3, yMin: 0, yMax: 20 };
    expect(hooks.projectIndividualDisplayPoints(individual.seriesWithData[0].points, 2, range)
      .map(point => point && [point.x, point.y, point.replicateIndex]))
      .toEqual([[1, 2, 0], null, [3, 6, 0], null, [1, 10, 1], [2, 11, 1], [3, 12, 1]]);
    expect([individual.yMinRaw, individual.yMaxRaw]).toEqual([2, 12]);
    const aggregate = hooks.build2dSeriesDataModel(matrix, { replicates: 2, uncertaintyDisplay: 'bars' });
    expect(aggregate.seriesWithData[0].individualValues).toBe(false);
    expect(aggregate.seriesWithData[0].points[0].y).toBe(6);
    expect(hooks.sanitizeUncertaintyDisplay('individual')).toBe('individual');
  });

  test('derived residual view keeps the physical replicate columns and missing cells', () => {
    const source = [
      ['X', 'A', 'A'],
      [1, 2, 10],
      [2, '', 11],
      [3, 6, 12]
    ];
    const model = hooks.build2dSeriesDataModel(source, { replicates: 2, uncertaintyDisplay: 'individual' });
    const entry = { ...model.seriesWithData[0], regression:{mode:"linear",residualContract:{scale:"original Y",range:{}},predictionBasis:{kind:"scaled-linear",xOrigin:0,yOrigin:0,xScale:1,yScale:1,xCenter:0,yCenter:0,slope:1}} };
    const residuals = hooks.buildResidualsMatrix(source, [entry], 2);
    expect(residuals).toEqual([
      ['X', 'A (residual r1)', 'A (residual r2)'],
      [1, 1, 9],
      [2, '', 9],
      [3, 3, 9]
    ]);
    expect(source[2]).toEqual([2, '', 11]);
  });

  test('source presentation stays independent of Graphitix individual-value override', () => {
    const matrix = [['X', 'A', 'A'], [1, 2, 10], [2, 4, 12]];
    const source = [{ sourceId: 'a', xyPresentation: 'mean-sd', uncertaintyVisible: true }];
    const options = { replicates: 2, prismDatasetIds: ['a'], prismDatasetPresentation: source };
    const individual = hooks.build2dSeriesDataModel(matrix, { ...options, uncertaintyDisplay: 'individual' });
    const native = hooks.build2dSeriesDataModel(matrix, { ...options, uncertaintyDisplay: 'source' });
    expect(individual.seriesWithData[0].individualValues).toBe(true);
    expect(individual.seriesWithData[0].uncertaintyDisplay).toBe('none');
    expect(native.seriesWithData[0].individualValues).toBe(false);
    expect(native.seriesWithData[0].uncertaintyDisplay).toBe('bars');
    expect(source[0].xyPresentation).toBe('mean-sd');
    expect(source[0].uncertaintyVisible).toBe(true);
  });

  test('Prism can retain a selected summary while hiding its uncertainty', () => {
    const model = hooks.build2dSeriesDataModel([
      ['Time', 'Group A', 'Group A', 'Group A'],
      [0, 1, 2, 3]
    ], {
      replicates: 3,
      uncertaintyDisplay: 'source',
      prismXYPresentation: ['mean-ci'],
      prismXYUncertaintyVisible: [false]
    });

    expect(model.seriesWithData[0].points[0]).toMatchObject({ y: 2, lower: null, upper: null, summary: 'mean' });
    expect(model.seriesWithData[0].uncertaintyDisplay).toBe('none');
  });

  test('canonical Prism dataset presentation keeps source identity and symbol visibility', () => {
    const model = hooks.build2dSeriesDataModel([
      ['Time', 'Group A', 'Group A', 'Group B', 'Group B'],
      [0, 1, 2, 3, 4]
    ], {
      replicates: 2,
      uncertaintyDisplay: 'source',
      prismDatasetIds: ['b', 'a'],
      prismDatasetPresentation: [
        { sourceId: 'a', connectLines: false, symbolsVisible: false, xyPresentation: 'individual' },
        { sourceId: 'b', connectLines: true, symbolsVisible: true, xyPresentation: 'mean' }
      ]
    });

    expect(model.seriesWithData.map(series => ({ id: series.dataSetId, connect: series.connectLines, symbols: series.symbolsVisible })))
      .toEqual([
        { id: 'b', connect: true, symbols: true },
        { id: 'a', connect: false, symbols: false }
      ]);
  });

  test('ordinary per-series connection settings override imported presentation', () => {
    const model = hooks.build2dSeriesDataModel([
      ['Time', 'Connected', 'Points only'],
      [0, 1, 2],
      [1, 3, 4]
    ], {
      replicates: 1,
      seriesStyles: { Connected: { connectLines: true }, 'Points only': { connectLines: false } }
    });
    expect(model.seriesWithData.map(series => [series.name, series.connectLines]))
      .toEqual([['Connected', true], ['Points only', false]]);
  });

  test('ordinary connection override uses the physical slot despite native plot provenance', () => {
    const model = hooks.build2dSeriesDataModel([
      ['Time', 'Imported'],
      [0, 1],
      [1, 3]
    ], {
      replicates: 1,
      prismDatasetIds: ['dataset-a'],
      prismDatasetPresentation: [{ sourceId: 'dataset-a', plotObjectId: 'plot-a', connectLines: true }],
      seriesStyles: {
        'group:0': { connectLines: false },
        'plot:plot-a': { connectLines: true }
      }
    });
    expect(model.seriesWithData[0].connectLines).toBe(false);
    expect(model.seriesWithData[0].plotObjectId).toBe('plot-a');
  });

  test('line plot statistics summary is density-aware for multiple series', () => {
    const makeSeries = (name, slope, r2) => ({
      name,
      regression: {
        coefficientStats: [{ term: 'slope', estimate: slope, ciLow: slope - 0.1, ciHigh: slope + 0.1, p: 0.01 }],
        metrics: { r2, sampleSize: 20 },
        summary: { metrics: { r2, sampleSize: 20 } }
      }
    });
    const single = hooks.buildPlotStatsLines([makeSeries('Control', 1.2, 0.8)], { regressionMode: 'linear' });
    expect(single).toHaveLength(1);
    expect(single[0]).toMatch(/slope\s*=\s*1\.200/);
    expect(single[0]).toMatch(/95% CI/);
    const compact = hooks.buildPlotStatsLines([
      makeSeries('A', 1, 0.8), makeSeries('B', 2, 0.7), makeSeries('C', 3, 0.6)
    ], { regressionMode: 'linear' });
    expect(compact).toHaveLength(3);
    const crowded = hooks.buildPlotStatsLines(Array.from({ length: 5 }, (_, i) => makeSeries(`S${i}`, i + 1, 0.5)), { regressionMode: 'linear' });
    expect(crowded).toEqual([]);
  });

test('forecast bounds include only visible valid estimates and enabled intervals',()=>{
  const base={xMin:1,xMax:6,yMin:2,yMax:20};
  const series=[{regression:{forecast:{points:[{x:7,y:21},{x:8,y:25}]},intervals:{samples:[
    {x:7,ciLow:18,ciHigh:24,piLow:15,piHigh:32},{x:8,ciLow:22,ciHigh:28,piLow:17,piHigh:40}
  ]}}}];
  expect(hooks.extendForecastBounds(series,base)).toEqual({xMin:1,xMax:8,yMin:2,yMax:25});
  expect(hooks.extendForecastBounds(series,base,{showPredictionIntervals:true})).toEqual({xMin:1,xMax:8,yMin:2,yMax:40});
  expect(hooks.extendForecastBounds(series,base,{xMaxManual:6,showPredictionIntervals:true})).toEqual(base);
  expect(hooks.extendForecastBounds(series,{...base,yMax:20},{yMaxManual:20})).toEqual(base);
  expect(hooks.extendForecastBounds([{...series[0],visible:false}],base)).toEqual(base);
  const keyed=[{...series[0],styleKey:'group:0'}];
  expect(hooks.extendForecastBounds(keyed,base,{seriesStyles:{'group:0':{fitCurveVisible:false}},showPredictionIntervals:true})).toEqual(base);
  expect(hooks.extendForecastBounds(keyed,base,{seriesStyles:{'group:1':{fitCurveVisible:false}},showPredictionIntervals:true})).toEqual({xMin:1,xMax:8,yMin:2,yMax:40});
  const negative=[{regression:{forecast:{points:[{x:7,y:-.5},{x:8,y:0}]}}}];
  expect(hooks.extendForecastBounds(negative,base,{logY:true})).toEqual(base);
  expect(hooks.extendForecastBounds(negative,base,{logY:true,logPlusOneY:true})).toEqual({xMin:1,xMax:8,yMin:-.5,yMax:20});
});

test('residual matrix writes only admitted physical cells, not excluded or failed series',()=>{
  const source=[['X','A','A','B','B','',''],[1,10,20,50,60,'',''],[2,11,21,51,61,'',''],[3,12,22,52,62,'','']];
  const series=[
    {sourceIndex:0,regression:{mode:"linear",residualContract:{scale:"original Y",range:{}},predictionBasis:{kind:"scaled-linear",xOrigin:0,yOrigin:0,xScale:1,yScale:1,xCenter:0,yCenter:0,slope:1}},points:[{x:3,sourceRow:3,replicateIndex:1,sourceColumn:2,y:22},{x:1,sourceRow:1,replicates:[10],sourceColumns:[1]}]},
    {sourceIndex:1,regression:{ok:false},points:[{x:1,sourceRow:1,sourceColumn:3,y:50}]}
  ];
  expect(hooks.buildResidualsMatrix(source,series,2)).toEqual([
    ['X','A (residual r1)','A (residual r2)','B (residual r1)','B (residual r2)','',''],
    [1,9,'','','','',''],[2,'','','','','',''],[3,'',19,'','','','']
  ]);
});
});
