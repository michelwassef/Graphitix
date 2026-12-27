describe('Shared Box statistics model ownership', () => {
  let model;

  beforeAll(() => {
    jest.resetModules();
    const jStatModule = require('jstat');
    const jStat = jStatModule?.jStat || jStatModule;
    global.Shared = {};
    global.jStat = jStat;
    if(typeof window !== 'undefined'){
      window.Shared = global.Shared;
      window.jStat = jStat;
    }
    require('../../js/shared/stats.js');
    require('../../js/shared/boxStatsModel.js');
    model = (typeof window !== 'undefined' ? window.Shared : global.Shared).boxStatsModel;
  });

  test('descriptive quartile methods use the admitted observations, not a differently computed trace cache', () => {
    const trace = Object.freeze({ name: 'A', rawY: Object.freeze([4, 1, 3, 2]),
      summary: Object.freeze({ count: 4, q1: 99, q3: 101 }) });
    const traces = Object.freeze([trace, Object.freeze({ name: 'Empty', rawY: Object.freeze([]) })]);
    const linear = model.buildDescriptiveSummary(traces, 'linear');
    const prism = model.buildDescriptiveSummary(traces, 'prism');
    expect(linear.rows[0]).toEqual({
      name: 'A', n: '4', mean: '2.50', median: '2.50', sd: '1.29',
      min: '1.00', q1: '1.75', q3: '3.25', max: '4.00'
    });
    expect(prism.rows[0]).toEqual({ ...linear.rows[0], q1: '1.25', q3: '3.75' });
    expect(linear.footnotes[0]).toContain('type 7');
    expect(prism.footnotes[0]).toContain('type 6');
    expect(prism.rows[1]).toEqual({
      name: 'Empty', n: '0', mean: '—', median: '—', sd: '—',
      min: '—', q1: '—', q3: '—', max: '—'
    });
    expect(model.buildDescriptiveSummary(traces, 'linear')).toEqual(linear);
    expect(trace.rawY).toEqual([4, 1, 3, 2]);
    expect(trace.summary).toEqual({ count: 4, q1: 99, q3: 101 });
  });

  test('entered summaries never acquire observation-level quartiles', () => {
    const traces = [{ name: 'Entered mean', enteredSummary: { centerKind: 'mean',
      centerValue: 5, sampleCount: 4 }, summaryMoments: { n: 4, M2: 12 } }];
    const result = model.buildDescriptiveSummary(traces, 'linear');
    expect(result.columnKeys).toEqual(['name', 'n', 'mean', 'sd']);
    expect(result.rows).toEqual([{ name: 'Entered mean', n: '4', mean: '5', sd: '2' }]);
    expect(model.buildDescriptiveSummary(traces, 'prism')).toEqual(result);
    expect(result.footnotes[0]).toContain('No observation-level');
  });

  test('raw column observation ranges preserve physical rows and chunk parity', () => {
    require('../../js/shared/dataTransforms.js');
    const parseValue = window.Shared.dataTransforms.toFiniteNumber;
    const matrix = [
      ['Group A', 'Group B'], ['Condition A', 'Condition B'],
      [4, 17], [null, 8], [-2], ['', 99], ['1,5', 9], [Infinity, 11],
      [0, 0], ['invalid', 6], [3, 3]
    ];
    const before = matrix.map(row => row.slice());
    const full = model.collectRawColumnObservations(matrix, 0, {
      startRow: 2, endRow: matrix.length, parseValue
    });
    expect(full).toEqual({ rawY: [4, -2, 1.5, 0, 3], rowIndices: [2, 4, 6, 8, 10], hasNonPositiveRaw: true });
    let chunked;
    for(const [startRow, endRow] of [[2, 4], [4, 7], [7, 9], [9, 11]]){
      chunked = model.collectRawColumnObservations(matrix, 0, { startRow, endRow, parseValue }, chunked);
    }
    expect(chunked).toEqual(full);
    expect(model.collectRawColumnObservations(matrix, 1, {
      startRow: 2, endRow: matrix.length, parseValue
    })).toEqual({ rawY: [17, 8, 99, 9, 11, 0, 6, 3], rowIndices: [2, 3, 5, 6, 7, 8, 9, 10], hasNonPositiveRaw: true });
    expect(model.collectRawColumnObservations(matrix, 2, {
      startRow: 2, endRow: matrix.length, parseValue
    })).toEqual({ rawY: [], rowIndices: [], hasNonPositiveRaw: false });
    expect(matrix).toEqual(before);
  });

  test('grouped raw projection preserves physical identity, gaps and layout order without changing observations', () => {
    const cell = (g,c,values) => ({ groupName: 'Same group', groupIndex: g,
      replicateName: c === 0 ? 'Day 1' : 'Day 3', replicateIndex: c,
      columnIndex: g*3+c, rawY: values, rowIndices: values.map((_,i)=>2+i*2) });
    const entries = [cell(1,2,[8]),cell(0,0,[1,3]),cell(1,0,[5]),cell(0,2,[])];
    const before = structuredClone(entries);
    for(const layout of ['interleaved','stacked','superimposed','separated']){
      const separated = layout === 'separated';
      const projected = model.projectGroupedRawTraces(entries, layout);
      expect(projected.axisLabels).toEqual(separated ? ['Day 1','Day 1','Day 3'] : ['Day 1','Day 3']);
      expect(projected.axisGroupIndices).toEqual(separated ? [0,1,1] : [null,null]);
      expect(projected.traces.map(t=>t.columnIndex)).toEqual([0,3,5]);
      expect(projected.traces.map(t=>t.categoryIndex)).toEqual(separated ? [0,1,2] : [0,0,1]);
      expect(projected.traces.map(t=>t.rawY)).toEqual([[1,3],[5],[8]]);
      expect(projected.traces.map(t=>t.rowIndices)).toEqual([[2,4],[2],[2]]);
      expect(projected.traceLabels).toEqual(separated ? ['Day 1','Day 1','Day 3'] : ['Same group – Day 1','Same group – Day 1','Same group – Day 3']);
    }
    const cross = [cell(0,2,[7]),cell(1,0,[5]),cell(0,0,[1])];
    expect(model.projectGroupedRawTraces(cross,'separated').traces.map(t=>t.columnIndex)).toEqual([0,2,3]);
    expect(model.projectGroupedRawTraces(cross,'interleaved').traces.map(t=>t.columnIndex)).toEqual([0,3,2]);
    expect(model.projectGroupedRawTraces([],'separated')).toEqual({ traces: [],axisLabels: [],axisGroupIndices: [],traceLabels: [] });
    expect(entries).toEqual(before);
  });

  test('post-hoc metadata has one complete shared owner', () => {
    const options = model.listPostHocOptions();
    expect(options.map(option => option.value)).toEqual([
      'auto', 'standard', 'anovaPooled', 'tukey', 'gamesHowell', 'tamhaneT2',
      'dunn', 'friedmanDunn', 'nemenyi', 'pairedDunnett', 'pairedMaxT', 'dunnettTest', 'dunnettT3Reference', 'dunnettT3Test', 'dunnett', 'dunnettT3'
    ]);
    expect(model.getPostHocSummary('tamhaneT2', { groupCount: 3, test: 'parametric', variant: 'welch' })).toMatch(/Tamhane/i);
    expect(model.getPostHocSummary('nemenyi', { groupCount: 3, test: 'nonparametric', paired: true })).toMatch(/Nemenyi/i);
  });

  test('Tamhane T2 and Nemenyi are real model branches, not UI-only options', () => {
    const tamhane = model.computeBoxStatsModel({
      mode: 'single',
      statsTest: 'parametric',
      statsMode: 'all',
      statsPaired: false,
      statsPostHoc: 'tamhaneT2',
      statsParametricVariant: 'welch',
      statsCorrection: 'holm',
      statsAlpha: 0.05,
      statsEffectParametric: 'cohenD',
      statsEffectNonParametric: 'rankBiserial',
      selection: [
        { index: 0, label: 'A', values: [1, 2, 2, 3, 4, 5] },
        { index: 1, label: 'B', values: [5, 7, 9, 12, 18, 24] },
        { index: 2, label: 'C', values: [10, 15, 22, 30, 42, 55] }
      ]
    });
    expect(tamhane.ok).toBe(true);
    expect(tamhane.postHoc).toBe('tamhaneT2');
    expect(tamhane.pairs).toHaveLength(3);
    expect(tamhane.pairs.every(pair => pair.method === 'tamhaneT2' && Number.isFinite(pair.adjP))).toBe(true);
    expect(tamhane).not.toHaveProperty('overallRangeMax');
    expect(tamhane.pairs.every(pair => !Object.prototype.hasOwnProperty.call(pair, 'rangeMax'))).toBe(true);

    const nemenyi = model.computeBoxStatsModel({
      mode: 'single',
      statsTest: 'nonparametric',
      statsMode: 'all',
      statsPaired: true,
      statsPostHoc: 'nemenyi',
      statsCorrection: 'holm',
      statsResamplingMode: 'auto',
      statsMonteCarloIterations: 2000,
      statsSeed: 42,
      statsEffectParametric: 'cohenD',
      statsEffectNonParametric: 'rankBiserial',
      selection: [
        { index: 0, label: 'A', values: [1, 2, 3, 4, 5, 6] },
        { index: 1, label: 'B', values: [2, 3, 4, 5, 6, 7] },
        { index: 2, label: 'C', values: [4, 5, 6, 7, 8, 9] }
      ]
    });
    expect(nemenyi.ok).toBe(true);
    expect(nemenyi.postHoc).toBe('nemenyi');
    expect(nemenyi.pairs).toHaveLength(3);
    expect(nemenyi.pairs.every(pair => pair.method === 'nemenyi' && Number.isFinite(pair.adjP))).toBe(true);
  });

  test('simultaneous post-hoc intervals use the requested CI level independently of inferential alpha', () => {
    const comparisonInference = {
      criterion: 'alpha',
      level: 0.01,
      method: 'tamhane-t2',
      errorControl: 'fwer',
      valueKind: 'adjusted-p'
    };
    const result = model.computeBoxStatsModel({
      mode: 'single',
      statsTest: 'parametric',
      statsMode: 'all',
      statsPaired: false,
      statsPostHoc: 'tamhaneT2',
      statsParametricVariant: 'welch',
      statsCorrection: 'holm',
      statsAlpha: 0.01,
      statsCiLevel: 0.95,
      statsEffectParametric: 'cohenD',
      statsEffectNonParametric: 'rankBiserial',
      inferenceSnapshot: {
        overall: { criterion: 'alpha', level: 0.01, method: 'none', valueKind: 'raw-p' },
        comparisons: comparisonInference
      },
      selection: [
        { index: 0, label: 'A', values: [1, 2, 2, 3, 4, 5] },
        { index: 1, label: 'B', values: [5, 7, 9, 12, 18, 24] },
        { index: 2, label: 'C', values: [10, 15, 22, 30, 42, 55] }
      ]
    });

    expect(result.ok).toBe(true);
    const comparisons = result.tables.find(table => table.caption === 'Pairwise comparisons');
    expect(comparisons).toBeTruthy();
    expect(comparisons.columns.find(column => column.key === 'ci')?.label).toBe('95% simultaneous CI');
    expect(comparisons.columns.find(column => column.key === 'padj')?.inference).toEqual(comparisonInference);
    expect(comparisons.rows[0].padj).toEqual(expect.objectContaining({
      type: 'pValue',
      value: expect.any(Number)
    }));
  });

  test('grouped comparison confidence level remains an explicit reporting setting when not mathematically tied to family-wise alpha', () => {
    const grouped = model.analyzeGroupedMultipleComparisons({
      groupsCount: 2,
      conditionsCount: 1,
      groupLabels: ['A', 'B'],
      conditionLabels: ['T1'],
      observedCellData: [
        [[1, 2, 3, 4]],
        [[4, 5, 6, 7]]
      ]
    }, {
      comparisonScope: 'groupsWithinCondition',
      correction: 'holm',
      ciLevel: 0.90
    });

    expect(grouped.ok).toBe(true);
    expect(grouped.columns.find(column => column.key === 'ciText')?.label).toBe('90% CI');
    expect(grouped.effectiveComparisonMethod).toBe('none');
    expect(grouped.columns.find(column => column.key === 'pText')?.inferenceRole).toBe('comparison');
    expect(grouped.columns.some(column => column.key === 'adjPText')).toBe(false);
    expect(grouped.rows[0].pText).toEqual(expect.objectContaining({ type: 'pValue', value: expect.any(Number) }));
    expect(grouped.rows[0].adjPText).toBeUndefined();
    expect(grouped.footnotes.join(' ')).not.toMatch(/holm|correction applied across 1 test/i);
  });


  test('grouped omnibus and multiplicity tables attach inference only to explicitly typed decision columns', () => {
    const rows = Array.from({ length: 5 }, (_, row) => [
      [1 + row, 2 + row],
      [5 + row, 7 + row]
    ]);
    const groupedData = {
      ok: true,
      groupsCount: 2,
      conditionsCount: 2,
      rowsWithData: rows.length,
      observedRowsWithData: rows.length,
      partialRowsSkipped: 0,
      groupLabels: ['A', 'B'],
      conditionLabels: ['T1', 'T2'],
      rows,
      allRows: rows,
      cellData: [
        [rows.map(row => row[0][0]), rows.map(row => row[0][1])],
        [rows.map(row => row[1][0]), rows.map(row => row[1][1])]
      ],
      observedCellData: [
        [rows.map(row => row[0][0]), rows.map(row => row[0][1])],
        [rows.map(row => row[1][0]), rows.map(row => row[1][1])]
      ]
    };
    const overallInference = {
      criterion: 'alpha',
      level: 0.05,
      method: 'none',
      errorControl: 'unadjusted',
      valueKind: 'raw-p'
    };
    const comparisonInference = {
      criterion: 'alpha',
      level: 0.05,
      method: 'holm',
      errorControl: 'fwer',
      valueKind: 'adjusted-p'
    };

    const omnibus = model.computeBoxStatsModel({
      mode: 'grouped',
      grouped: { analysis: 'twoWayAnova', data: groupedData },
      statsCorrection: 'holm',
      statsAlpha: 0.05,
      statsCiLevel: 0.95,
      inferenceSnapshot: { overall: overallInference }
    });
    expect(omnibus.ok).toBe(true);
    const omnibusP = omnibus.tables[0].columns.find(column => column.key === 'p');
    expect(omnibusP.inferenceRole).toBe('overall');
    expect(omnibusP.inference).toEqual(overallInference);

    const comparisons = model.computeBoxStatsModel({
      mode: 'grouped',
      grouped: {
        analysis: 'rowTTests',
        comparisonScope: 'groupsWithinCondition',
        multiplicityFamily: 'within-scope',
        data: groupedData
      },
      statsCorrection: 'holm',
      statsAlpha: 0.05,
      statsCiLevel: 0.95,
      inferenceSnapshot: { comparisons: comparisonInference }
    });
    expect(comparisons.ok).toBe(true);
    const rawP = comparisons.tables[0].columns.find(column => column.key === 'p');
    const adjustedP = comparisons.tables[0].columns.find(column => column.key === 'padjust');
    expect(rawP.inferenceRole).toBe('raw');
    expect(rawP.inference).toBeUndefined();
    expect(adjustedP.inferenceRole).toBe('comparison');
    expect(adjustedP.inference).toEqual(comparisonInference);
  });

});
