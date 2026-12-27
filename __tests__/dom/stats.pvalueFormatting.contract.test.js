const fs = require('fs');
const path = require('path');

describe('Shared p-value formatting contract', () => {
  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = '';
    window.Shared = {};
    global.Shared = window.Shared;
    require('../../js/shared/pValueFormatter.js');
    require('../../js/shared/chartStyle.js');
    require('../../js/shared/stats.js');
    require('../../js/shared/stats-table.js');
  });

  afterEach(() => {
    delete global.Shared;
    delete window.Shared;
  });

  const renderPValueTable = values => {
    const target = document.createElement('div');
    target.id = 'scatterStatsResults';
    document.body.appendChild(target);
    const rendered = window.Shared.statsTable.render({
      target,
      caption: 'Coefficient estimates',
      columns: [
        { key: 'term', label: 'Term' },
        { key: 'p', label: 'p-value' }
      ],
      rows: values.map(entry => ({ term: entry.term, p: entry.value })),
      options: { fileName: 'p-value-contract', contextLabel: 'p-value-contract' }
    });
    return { target, rendered };
  };

  const pCells = target => Array.from(target.querySelectorAll('tbody td:nth-child(2)'));
  const pCellTexts = target => pCells(target).map(cell => window.Shared.chartStyle.readMathText(cell));

  test('indexed table metadata is JSON-stable at render and DOM recapture boundaries', () => {
    const { target, rendered } = renderPValueTable([
      { term: 'Slope', value: { type:'pValue', value:0.012, operator:'=' } },
      { term: 'Intercept', value: { type:'pValue', value:0, operator:'=' } }
    ]);
    const api=window.Shared.statsReporting;
    expect(rendered.model.cellMetaRows).toStrictEqual([
      [null,{pValueRaw:0.012,pValueOperator:'='}],
      [null,{pValueRaw:0,pValueOperator:'='}]
    ]);
    const before=api.capturePanelModel(target);
    expect(JSON.parse(JSON.stringify(before))).toStrictEqual(before);
    const card=target.querySelector('.stats-table-card');
    delete card.__statsTableModel;
    const captured=api.capturePanelModel(target);
    expect(JSON.parse(JSON.stringify(captured))).toStrictEqual(captured);
  });

  test('calculated values retain equality as their source operator when display-thresholded', () => {
    const formatted = window.Shared.formatPValue(0, { scientific: false });
    const scientific = window.Shared.formatPValue(0, { scientific: true });

    expect(String(formatted)).toBe('<0.0001');
    expect(formatted.__statsPValueRaw).toBe(0);
    expect(formatted.__statsPValueOperator).toBe('=');
    expect(formatted.__statsPValueDisplayOperator).toBe('<');
    expect(formatted.__statsPValueThresholded).toBe(true);
    expect(String(scientific)).toBe('<1 × 10⁻⁴');
    expect(scientific.__statsPValueOperator).toBe('=');
    expect(scientific.__statsPValueDisplayOperator).toBe('<');
    expect(scientific.__statsPValueThresholded).toBe(true);
  });

  test('table render and repeated enhancement never turn underflow into an impossible bound', () => {
    const { target, rendered } = renderPValueTable([
      { term: 'Underflowed slope', value: window.Shared.formatPValue(0, { scientific: false }) },
      { term: 'Tiny intercept', value: window.Shared.formatPValue(1.87499e-62, { scientific: false }) }
    ]);

    expect(rendered.model.cellMetaRows.map(row => row[1].pValueOperator)).toEqual(['=', '=']);
    expect(pCellTexts(target)).toEqual(['< 0.001', '< 0.001']);

    window.Shared.statsReporting.enhancePanelNow(target, 'first-pass');
    window.Shared.statsReporting.enhancePanelNow(target, 'second-pass');

    // One spacing policy survives enhancement: a bound is always "< 0.001".
    expect(pCellTexts(target)).toEqual(['< 0.001', '< 0.001']);
    expect(pCells(target).every(cell => cell.querySelector('.stats-significance-badge') === null)).toBe(true);
    expect(target.textContent).not.toContain('<0*');
  });

  test('decimal-scientific-decimal switching is lossless for zero and tiny calculated values', () => {
    const { target, rendered } = renderPValueTable([
      { term: 'Underflowed slope', value: window.Shared.formatPValue(0, { scientific: false }) },
      { term: 'Tiny intercept', value: window.Shared.formatPValue(1.87499e-62, { scientific: false }) }
    ]);

    window.Shared.statsReporting.setPanelPValueFormatScientific(target, true);
    window.Shared.statsTable.refreshPValueFormatting(target);
    expect(pCellTexts(target)).toEqual([
      '< 1 × 10⁻⁴',
      '1.87499 × 10⁻⁶²'
    ]);
    expect(pCells(target).every(cell => cell.querySelector('sup.stats-math-sup'))).toBe(true);
    expect(pCells(target).every(cell => !/[⁻⁰¹²³⁴⁵⁶⁷⁸⁹]/.test(cell.textContent || ''))).toBe(true);
    expect(rendered.model.rows.map(row => row[1])).toEqual([
      '< 1 × 10⁻⁴',
      '1.87499 × 10⁻⁶²'
    ]);

    window.Shared.statsReporting.setPanelPValueFormatScientific(target, false);
    window.Shared.statsTable.refreshPValueFormatting(target);
    expect(pCellTexts(target)).toEqual(['< 0.001', '< 0.001']);
    expect(target.textContent).not.toContain('<0<');
  });

  test('serialized report DOM retains source semantics without its live table model', () => {
    const { target } = renderPValueTable([
      { term: 'Underflowed slope', value: window.Shared.formatPValue(0, { scientific: false }) },
      { term: 'Tiny intercept', value: window.Shared.formatPValue(1.87499e-62, { scientific: false }) }
    ]);
    const serialized = target.innerHTML;
    target.remove();

    const restored = document.createElement('div');
    restored.id = 'scatterStatsResults';
    restored.innerHTML = serialized;
    document.body.appendChild(restored);
    expect(restored.querySelector('.stats-table-card').__statsTableModel).toBeUndefined();

    window.Shared.statsReporting.setPanelPValueFormatScientific(restored, true);
    window.Shared.statsReporting.enhancePanelNow(restored, 'serialized-scientific');
    expect(pCellTexts(restored)).toEqual([
      '< 1 × 10⁻⁴',
      '1.87499 × 10⁻⁶²'
    ]);

    window.Shared.statsReporting.setPanelPValueFormatScientific(restored, false);
    window.Shared.statsReporting.enhancePanelNow(restored, 'serialized-decimal');
    expect(pCellTexts(restored)).toEqual(['< 0.001', '< 0.001']);
  });

  test('explicit probability bounds remain bounds instead of becoming display thresholds', () => {
    const { target } = renderPValueTable([
      { term: 'Lower bound', value: { type: 'pValue', value: 1e-6, operator: '>' } },
      { term: 'Upper bound', value: { type: 'pValue', value: 1.23e-6, operator: '≤' } },
      { term: 'Underflow bound', value: { type: 'pValue', value: 0, operator: '<' } }
    ]);

    expect(pCellTexts(target)).toEqual(['> 0.000001', '≤ 0.00000123', '< 0.001']);

    window.Shared.statsReporting.setPanelPValueFormatScientific(target, true);
    window.Shared.statsTable.refreshPValueFormatting(target);
    expect(pCellTexts(target)).toEqual(['> 1 × 10⁻⁶', '≤ 1.23 × 10⁻⁶', '< 1 × 10⁻³']);
  });

  test('the table compatibility path preserves explicit bounds', () => {
    delete window.Shared.statsReporting;
    const { target } = renderPValueTable([
      { term: 'Positive bound', value: { type: 'pValue', value: 0, operator: '>' } },
      { term: 'Lower bound', value: { type: 'pValue', value: 1e-30, operator: '≥' } },
      { term: 'Underflow bound', value: { type: 'pValue', value: 0, operator: '<' } },
      { term: 'Invalid bound', value: { type: 'pValue', value: 1.4, operator: '<' } }
    ]);

    expect(pCellTexts(target)).toEqual([
      '> 0',
      '≥ 1 × 10⁻³⁰',
      '< 0.0001',
      'unavailable (invalid probability)'
    ]);
  });

  test('finite values outside the probability range are reported as invalid', () => {
    const decimal = window.Shared.formatPValue(-0.01, { scientific: false });
    const scientific = window.Shared.formatPValue(1.01, { scientific: true });

    expect(String(decimal)).toBe('unavailable (invalid probability)');
    expect(String(scientific)).toBe('unavailable (invalid probability)');
    expect(window.Shared.statsReporting.formatPValueExpression(-0.01, { scientific: false }))
      .toBe('p = unavailable (invalid probability)');
    expect(window.Shared.statsReporting.renderTextParts([
      'p = ', { type: 'pValue', value: 1.01 }
    ], { scientific: false })).toBe('p = unavailable (invalid probability)');
  });

  test('non-numeric inputs are not coerced into probabilities', () => {
    [null, undefined, '', ' ', true, false].forEach(value => {
      const formatted = window.Shared.formatPValue(value, { scientific: false });
      expect(String(formatted)).toBe('unavailable (not estimable)');
      expect(Number.isNaN(formatted.__statsPValueRaw)).toBe(true);
    });
    expect(window.Shared.statsReporting.formatPValueExpression(null, { scientific: false }))
      .toBe('p = n/a');
  });

  test('decimal output retains representable tiny probabilities', () => {
    expect(String(window.Shared.formatPValue(0.0001, { scientific: false }))).toBe('0.0001');
    const formatted = window.Shared.formatPValue(0.00009999, { scientific: false });
    expect(String(formatted)).toBe('0.00009999');
    expect(formatted.__statsPValueThresholded).toBe(false);
  });

  test('the dependency-free scientific fallback trims insignificant zeros', () => {
    const chartStyle = window.Shared.chartStyle;
    delete window.Shared.chartStyle;
    expect(window.Shared.pValueFormatter.formatScientific(1e-8, { significantDigits: 6 }))
      .toBe('1 × 10⁻⁸');
    expect(window.Shared.pValueFormatter.formatScientific(1.2e-5, { significantDigits: 6 }))
      .toBe('1.2 × 10⁻⁵');
    window.Shared.chartStyle = chartStyle;
  });

  test('component p-value adapters delegate to the canonical formatter', () => {
    [
      'line', 'scatter', 'box', 'hist', 'pie', 'roc', 'survival', 'heatmap', 'venn'
    ].forEach(component => {
      const source = fs.readFileSync(path.resolve(__dirname, '..', '..', 'js', 'components', `${component}.js`), 'utf8');
      expect(source).toContain('Shared.pValueFormatter?.format');
    });
    expect(fs.readFileSync(path.resolve(__dirname, '..', '..', 'js', 'shared', 'boxStatsModel.js'), 'utf8'))
      .toContain('P_VALUE_FORMATTER_URL');
    const scatter = fs.readFileSync(path.resolve(__dirname, '..', '..', 'js', 'components', 'scatter.js'), 'utf8');
    expect(scatter).toContain('formatScatterPExpressionText');
    expect(scatter).not.toContain('Slopes differ (P = ${formatP(slopesP)}).');
  });
});
