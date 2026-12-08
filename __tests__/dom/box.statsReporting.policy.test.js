describe('Box statistics reporting policy', () => {
  let statsModel;
  let tableModel;

  const separationSelection = [
    { index: 0, label: 'Low', values: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] },
    { index: 1, label: 'High', values: [21, 22, 23, 24, 25, 26, 27, 28, 29, 30] },
    { index: 2, label: 'Middle', values: [11, 12, 13, 14, 15, 16, 17, 18, 19, 20] }
  ];

  function compute(overrides = {}) {
    return statsModel.computeBoxStatsModel({
      mode: 'single',
      statsTest: 'parametric',
      statsMode: 'all',
      statsPaired: false,
      statsParametricVariant: 'classic',
      statsNonParametricVariant: 'mannWhitney',
      statsPostHoc: 'standard',
      statsCorrection: 'none',
      statsAlpha: 0.05,
      statsCiLevel: 0.95,
      statsAlternative: 'two-sided',
      statsResamplingMode: 'auto',
      statsMonteCarloIterations: 2000,
      statsSeed: 7,
      statsEffectParametric: 'cohenD',
      statsEffectNonParametric: 'rankBiserial',
      selection: separationSelection.slice(0, 2),
      ...overrides
    });
  }

  const caption = (model, text) => model.tables.find(table => table.caption === text);

  beforeAll(() => {
    jest.resetModules();
    const jStatModule = require('jstat');
    global.Shared = {};
    global.jStat = jStatModule?.jStat || jStatModule;
    require('../../js/shared/stats.js');
    require('../../js/shared/stats-table.js');
    require('../../js/shared/boxStatsModel.js');
    statsModel = global.Shared.boxStatsModel;
    tableModel = global.Shared.statsTable;
  });

  test('a t-test reports only the d-family effect, never a dominance measure', () => {
    const result = compute({ statsTest: 'parametric' });
    expect(result.ok).toBe(true);
    const summary = caption(result, 'Overall test summary');
    const metrics = summary.rows.map(row => String(row.metric));
    expect(metrics).toContain("Effect (Cohen's d (d_s))");
    expect(metrics.some(metric => /rank-biserial/i.test(metric))).toBe(false);
    const effectRow = summary.rows.find(row => /^Effect \(/.test(row.metric));
    expect(Number(effectRow.value)).toBeLessThan(-6);
    expect(result.effectReporting).toMatchObject({
      family: 'parametric',
      policy: 'test-matched-single-effect'
    });
    expect(result.report.analysisSpec.primaryEffect).toBe("Cohen's d (d_s)");
  });

  test('a Mann–Whitney test reports a rank effect and a Hodges–Lehmann shift instead of a mean difference', () => {
    const result = compute({
      statsTest: 'nonparametric',
      statsNonParametricVariant: 'mannWhitney'
    });
    expect(result.ok).toBe(true);
    const summary = caption(result, 'Overall test summary');
    const metrics = summary.rows.map(row => String(row.metric));
    expect(metrics).toContain("Effect (Rank-biserial (Cliff's δ))");
    expect(metrics.some(metric => /Cohen's d/.test(metric))).toBe(false);
    expect(metrics).toContain('Hodges–Lehmann shift (A-B)');
    expect(metrics).not.toContain('Mean difference (A-B)');
    const shift = summary.rows.find(row => row.metric === 'Hodges–Lehmann shift (A-B)');
    expect(Number(shift.value)).toBeCloseTo(-20, 6);
    expect(summary.footnotes.join(' ')).toMatch(/Hodges–Lehmann interval/i);
    expect(summary.footnotes.join(' ')).toMatch(/Decision rule/i);
  });

  test('an unpaired t-test still reports a mean difference', () => {
    const summary = caption(compute(), 'Overall test summary');
    expect(summary.rows.map(row => row.metric)).toContain('Mean difference (A-B)');
  });

  test('the overall summary states the alternative and the confidence level', () => {
    const summary = caption(compute(), 'Overall test summary');
    const metrics = summary.rows.map(row => row.metric);
    expect(metrics).toContain('Alternative');
    expect(metrics).toContain('95% CI');
    const alternative = summary.rows.find(row => row.metric === 'Alternative');
    expect(alternative.value).toBe('Two-sided');
  });

  test('one-way ANOVA reports eta-squared and omega-squared on the omnibus row', () => {
    const result = compute({ statsTest: 'parametric', selection: separationSelection });
    expect(result.ok).toBe(true);
    const summary = caption(result, 'Overall test summary');
    const metrics = summary.rows.map(row => row.metric);
    expect(metrics).toContain('Effect (η²)');
    expect(metrics).toContain('Effect (ω²)');
    const eta = Number(summary.rows.find(row => row.metric === 'Effect (η²)').value);
    expect(eta).toBeGreaterThan(0.85);
    expect(summary.footnotes.join(' ')).toMatch(/share of total variance/i);
  });

  test('Kruskal–Wallis reports epsilon-squared and Friedman reports Kendall’s W', () => {
    const kw = compute({
      statsTest: 'nonparametric',
      statsNonParametricVariant: 'kruskalWallis',
      selection: separationSelection
    });
    const kwSummary = caption(kw, 'Overall test summary');
    const kwEffect = kwSummary.rows.find(row => row.metric === 'Effect (ε²)');
    expect(kwEffect).toBeDefined();
    expect(Number(kwEffect.value)).toBeGreaterThan(0.8);

    const friedman = compute({
      statsTest: 'nonparametric',
      statsNonParametricVariant: 'friedman',
      statsPaired: true,
      selection: separationSelection
    });
    const friedmanSummary = caption(friedman, 'Overall test summary');
    expect(friedmanSummary.rows.map(row => row.metric)).toContain("Effect (Kendall's W)");
  });

  test('one-sample tests report an effect and an interval', () => {
    const result = compute({
      statsTest: 'parametric',
      statsMode: 'oneSample',
      statsOneSampleNull: 0,
      selection: separationSelection.slice(0, 1)
    });
    expect(result.ok).toBe(true);
    const table = caption(result, 'One-sample t-tests');
    const keys = table.columns.map(column => column.key);
    expect(keys).toContain('ci');
    expect(keys).toContain('effectParametric');
    expect(table.columns.find(column => column.key === 'effectParametric').label)
      .toBe("Effect (Cohen's d (d_z))");
  });

  test('log-scale analyses report no standardized mean difference', () => {
    const result = compute({
      statsTest: 'parametric',
      statsParametricVariant: 'lognormalClassic',
      selection: [
        { index: 0, label: 'Low', values: [1.1, 1.4, 1.2, 1.8, 2.1, 1.6, 2.4, 1.9] },
        { index: 1, label: 'High', values: [2.2, 2.8, 2.5, 3.4, 4.1, 3.3, 4.8, 3.9] }
      ]
    });
    expect(result.ok).toBe(true);
    const summary = caption(result, 'Overall test summary');
    expect(summary.rows.some(row => /^Effect \(/.test(String(row.metric)))).toBe(false);
    expect(summary.footnotes.join(' ')).toMatch(/log-scale analyses/i);
    expect(summary.rows.map(row => row.metric)).toContain('Geometric mean ratio (A/B)');
  });

  test('p-values are printed at the shared three-decimal policy with a documented floor', () => {
    const target = document.createElement('div');
    document.body.appendChild(target);
    const rendered = tableModel.render({
      target,
      caption: 'Policy check',
      columns: [
        { key: 'metric', label: 'Metric', align: 'left' },
        { key: 'value', label: 'Value', align: 'right' }
      ],
      rows: [
        { metric: 'p-value', value: { type: 'pValue', value: 0.000000649226 } },
        { metric: 'p-value', value: { type: 'pValue', value: 0.02341 } }
      ],
      options: { fileName: 'policy-check', contextLabel: 'policy-check' }
    });
    const cells = Array.from(target.querySelectorAll('tbody td'));
    expect(cells.map(cell => cell.textContent)).toEqual(['< 0.001', '0.023']);
    expect(rendered.model.cellMetaRows[0][1].pValueRaw).toBeCloseTo(0.000000649226, 15);
  });

  test('degrees of freedom print as counts, not padded decimals', () => {
    const summary = caption(compute(), 'Overall test summary');
    const dfRow = summary.rows.find(row => row.metric === 'df');
    expect(dfRow.value).toBe('18');
  });
});
