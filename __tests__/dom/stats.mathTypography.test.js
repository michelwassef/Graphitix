const { createStatsFigureSummaryRendererHarness } = require('../../test-support/statsFigureSummaryRendererSuite');

describe('statistics reporting math typography', () => {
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

  test('stats table renders semantic superscripts, exported SVG runs, and canonical models', () => {
    const { chartStyle, statsTable } = window.Shared;
    const target = document.createElement('div');
    document.body.appendChild(target);
    const rendered = statsTable.render({
      target,
      caption: 'Coefficient estimates',
      columns: [
        { key: 'term', label: 'Term' },
        { key: 'p', label: 'p-value' }
      ],
      rows: [{ term: 'Tiny intercept', p: { type: 'pValue', value: 1.87499e-62 } }],
      footnotes: ['Two-sided p-value threshold: p < 1 × 10⁻⁴.'],
      pValueScientific: true,
      options: { fileName: 'stats-math', contextLabel: 'stats-math' }
    });

    expect(rendered.model.rows[0][1]).toBe('1.87499 × 10⁻⁶²');
    const cell = target.querySelector('tbody td:nth-child(2)');
    expect(cell.querySelector('sup.stats-math-sup')?.textContent).toBe('−62');
    expect(cell.textContent).not.toMatch(/[⁻⁰¹²³⁴⁵⁶⁷⁸⁹]/);
    expect(chartStyle.readMathText(cell)).toBe('1.87499 × 10⁻⁶²');

    const svg = statsTable.buildSvgString(rendered.model);
    expect(svg).not.toContain('·');
    expect(svg).toContain('<tspan font-size="0.75em" dy="-0.4667em" data-math-script="super">−62</tspan>');
    const parsedSvg = new DOMParser().parseFromString(svg, 'image/svg+xml');
    expect(parsedSvg.querySelector('parsererror')).toBeNull();
    const parsedTexts = Array.from(parsedSvg.querySelectorAll('text'));
    const richTableCell = parsedTexts.find(node => chartStyle.readMathText(node) === '1.87499 × 10⁻⁶²');
    expect(richTableCell).toBeTruthy();
    expect(richTableCell.getAttribute('aria-label')).toBe('1.87499 × 10^(-62)');
    expect(Array.from(parsedSvg.querySelectorAll('tspan[data-math-script="super"]'))
      .some(node => node.textContent === '−4')).toBe(true);

    statsTable.enhanceAbbreviations(target);
    expect(cell.querySelector('sup.stats-math-sup')?.textContent).toBe('−62');
    expect(chartStyle.readMathText(cell)).toBe('1.87499 × 10⁻⁶²');
    const thresholdNote = Array.from(target.querySelectorAll('.stats-table-footnote'))
      .find(node => /Two-sided p-value threshold/.test(chartStyle.readMathText(node)));
    expect(thresholdNote).toBeTruthy();
    expect(thresholdNote.querySelector('sup.stats-math-sup')?.textContent).toBe('−4');
    expect(chartStyle.readMathText(thresholdNote)).toBe('Two-sided p-value threshold: p < 1 × 10⁻⁴.');

    const capturedSvg = [];
    window.Shared.exporter = {
      mountSvgStringControls: config => capturedSvg.push(config)
    };
    const serialized = target.innerHTML;
    const restored = document.createElement('div');
    restored.innerHTML = serialized;
    document.body.appendChild(restored);
    statsTable.rehydrateExportControls(restored);
    expect(capturedSvg).toHaveLength(1);
    const rebuiltSvg = capturedSvg[0].getSvgString();
    expect(rebuiltSvg).toContain('1.87499 × 10');
    expect(rebuiltSvg).toContain('data-math-script="super"');
    expect(rebuiltSvg).toContain('−62');
  });

  test('report panel renders semantic superscripts while copy and capture keep canonical text', () => {
    const { chartStyle, statsReporting, statsTable } = window.Shared;
    const target = document.createElement('div');
    document.body.appendChild(target);
    statsReporting.setPanelPValueFormatScientific(target, true);
    statsReporting.appendReportPanel(target, {
      methodsText: 'Methods used a two-sided test.',
      resultsParts: ['Model p-value: p = ', { type: 'pValue', value: 1.87499e-62 }, '.'],
      resultsText: ''
    }, { title: 'Reporting and reproducibility' });

    let panel = target.querySelector('.stats-report-panel');
    let pre = panel.querySelector('pre[data-stats-report-block="results"]');
    expect(pre.querySelectorAll('sup.stats-math-sup')).toHaveLength(1);
    expect(pre.querySelector('sup.stats-math-sup')?.textContent).toBe('−62');
    expect(chartStyle.readMathText(pre)).toBe('Model p-value: p = 1.87499 × 10⁻⁶².');
    const copyButton = panel.querySelector(
      '.stats-report-panel__header[data-stats-report-block-header="results"] .stats-report-panel__copy-btn'
    );
    expect(copyButton.__statsReportCopyText).toBe('Model p-value: p = 1.87499 × 10⁻⁶².');

    const captured = statsReporting.capturePanelModel(target);
    const capturedJson = JSON.stringify(captured);
    expect(capturedJson).not.toContain('10−62');
    expect(captured.reportModel.resultsParts[1]).toEqual(expect.objectContaining({
      type: 'pValue',
      value: 1.87499e-62
    }));
    expect(captured.reportModel.resultsText).toBe('Model p-value: p < 0.001.');

    statsTable.enhanceAbbreviations(target);
    pre = panel.querySelector('pre[data-stats-report-block="results"]');
    expect(pre.querySelector('sup.stats-math-sup')?.textContent).toBe('−62');
    expect(chartStyle.readMathText(pre)).toBe('Model p-value: p = 1.87499 × 10⁻⁶².');

    statsReporting.setPanelPValueFormatScientific(target, false);
    statsReporting.enhancePanelNow(target, 'decimal');
    panel = target.querySelector('.stats-report-panel');
    pre = panel.querySelector('pre[data-stats-report-block="results"]');
    expect(pre.querySelector('sup.stats-math-sup')).toBeNull();
    expect(chartStyle.readMathText(pre)).toBe('Model p-value: p < 0.001.');
    const decimalCopy = panel.querySelector(
      '.stats-report-panel__header[data-stats-report-block-header="results"] .stats-report-panel__copy-btn'
    );
    expect(decimalCopy.__statsReportCopyText).toBe('Model p-value: p < 0.001.');

    statsReporting.setPanelPValueFormatScientific(target, true);
    statsReporting.enhancePanelNow(target, 'scientific');
    panel = target.querySelector('.stats-report-panel');
    pre = panel.querySelector('pre[data-stats-report-block="results"]');
    expect(pre.querySelector('sup.stats-math-sup')?.textContent).toBe('−62');
    expect(chartStyle.readMathText(pre)).toBe('Model p-value: p = 1.87499 × 10⁻⁶².');
  });
});

describe('statistics figure summary math typography', () => {
  const harness = createStatsFigureSummaryRendererHarness();

  beforeEach(harness.setup);
  afterEach(harness.cleanup);

  test('typesets power-of-ten summary values as superscript runs with accessible labels', () => {
    const tabId = harness.installWorkspace();
    require('../../js/shared/statsFigureSummary.js');
    window.Shared.statsFigureSummary.setEnabledInSharedState(tabId, true);
    expect(window.Shared.statsFigureSummary.renderForTab(tabId, {
      reportModel: harness.reportWithValue('p < 1 × 10⁻⁴'),
      componentType: 'box'
    })).toBe(true);

    const value = harness.svg.querySelector(
      'text[data-stats-summary-role="value"][data-stats-summary-row="0"]'
    );
    expect(value).toBeTruthy();
    expect(value.getAttribute('data-font-preserve-structure')).toBe('children');
    expect(value.getAttribute('aria-label')).toBe('p < 1 × 10^(-4)');
    expect(Array.from(value.children).map(node => node.textContent)).toEqual(['p < 1 × 10', '−4']);
    expect(Array.from(value.children).every(node => node.getAttribute('data-font-structure-part') === '1')).toBe(true);
    const exponent = value.querySelector('[data-math-script="super"]');
    expect(exponent?.getAttribute('font-size')).toBe('0.75em');
    expect(Number.parseFloat(exponent?.getAttribute('dy'))).toBeLessThan(0);
    expect(window.Shared.chartStyle.readMathText(value)).toBe('p < 1 × 10⁻⁴');
  });
});
