/*
 * Shared SVG statistical/analysis summary contract.
 * These tests exercise the shared renderer through one minimal DOM harness.
 */

const { createStatsFigureSummaryRendererHarness } = require('../../test-support/statsFigureSummaryRendererSuite');

describe('statsFigureSummary renderer reporting contracts', () => {
  const harness = createStatsFigureSummaryRendererHarness();

  beforeEach(harness.setup);
  afterEach(harness.cleanup);

  test('generated statistical tables keep common expressions intact while wrapping', () => {
    const cases = [
      {
        name:'Line association and model',
        value:'n = 10; r = 0.989; 95% CI [0.954, 0.998]; p < 0.001 · R² = 0.979; adjusted R² = 0.976; F(1, 8) = 368.48; p < 0.001; RMSE = 4.43',
        expressions:['n = 10', 'r = 0.989', '95% CI [0.954, 0.998]', 'p < 0.001', 'R² = 0.979', 'adjusted R² = 0.976', 'F(1, 8) = 368.48', 'RMSE = 4.43']
      },
      {
        name:'Box comparison',
        value:'Difference (A-B) = -8.79; t(18) = -7.46; df = 18; 95% CI [-11.26, -6.32]; p < 0.001; Cohen’s d = -3.34',
        expressions:['Difference (A-B) = -8.79', 't(18) = -7.46', 'df = 18', '95% CI [-11.26, -6.32]', 'p < 0.001', 'Cohen’s d = -3.34']
      },
      {
        name:'ROC performance',
        value:'n+ = 18; n− = 22; AUC = 0.824; 95% CI [0.749, 0.899]; p = 0.002; sensitivity = 0.81; specificity = 0.76',
        expressions:['n+ = 18', 'n− = 22', 'AUC = 0.824', '95% CI [0.749, 0.899]', 'p = 0.002', 'sensitivity = 0.81', 'specificity = 0.76']
      },
      {
        name:'Chi-square association',
        value:'χ²(4) = 40.14; p < 0.001; Cramér’s V = 0.215; N = 870',
        expressions:['χ²(4) = 40.14', 'p < 0.001', 'Cramér’s V = 0.215', 'N = 870']
      },
      {
        name:'Distribution diagnostics',
        value:'KS D = 0.068; p = 0.002; AD A² = 3.14; p = 0.002; ΔAICc = 12.5',
        expressions:['KS D = 0.068', 'p = 0.002', 'AD A² = 3.14', 'ΔAICc = 12.5']
      },
      {
        name:'Survival result',
        value:'Hazard ratio = 1.42; 95% CI [1.11, 1.82]; z = 2.67; p = 0.008; events = 37',
        expressions:['Hazard ratio = 1.420', '95% CI [1.110, 1.820]', 'z = 2.67', 'p = 0.008', 'events = 37']
      },
      {
        name:'Association without intervals',
        value:'Spearman ρ = 0.950; p < 0.001; n = 10; separate per-series inferential p-values are not multiplicity-adjusted',
        expressions:['ρ = 0.95', 'p < 0.001', 'n = 10']
      },
      {
        name:'Long explanatory text',
        value:'This sentence explains the analysis context before reporting the estimate = 6.88; 95% CI [6.84, 6.92]; p = 0.004, followed by the interpretation.',
        expressions:['estimate = 6.88', '95% CI [6.84, 6.92]', 'p = 0.004']
      }
    ];
    const tabId = harness.installWorkspace('tab-a', 'line');
    harness.svg.setAttribute('width', '300');
    harness.svg.setAttribute('viewBox', '0 0 300 300');
    harness.svg.getBoundingClientRect = () => ({ x:0, y:0, left:0, top:0, right:300, bottom:300, width:300, height:300 });
    require('../../js/shared/statsFigureSummary.js');
    window.Shared.statsFigureSummary.setEnabledInSharedState(tabId, true);

    cases.forEach(({ name, value, expressions }) => {
      window.Shared.statsFigureSummary.renderForTab(tabId, { reportModel:harness.reportWithValue(value), componentType:'line' });
      const result = harness.svg.querySelector('text[data-stats-summary-role="value"][data-stats-summary-row="0"]');
      const lines = [...(result?.querySelectorAll('tspan') || [])].map(node => node.textContent || '');
      expect(lines.join(' ')).toContain(value.split(' ')[0]);
      expressions.forEach(expression => {
        expect(lines.some(line => line.includes(expression))).toBe(true);
      });
      expect(lines.some(line => /^(?:p|q)\s*[<>=≤≥]\s*$/.test(line.trim()))).toBe(false);
      expect(lines.some(line => /^(?:R²|R2|CI|df|AUC|RMSE|KS D|AD A²)\s*$/.test(line.trim()))).toBe(false);
      expect(lines.some(line => /^(?:=|,|;|·|\))/.test(line.trim()))).toBe(false);
      if(name === 'Line association and model'){
        expect(lines.some(line => line.includes('p < 0.001'))).toBe(true);
        expect(lines.some(line => line.includes('R² = 0.979'))).toBe(true);
        expect(lines.some(line => line.includes('F(1, 8) = 368.48'))).toBe(true);
        expect(lines.some(line => line.includes('RMSE = 4.43'))).toBe(true);
      }
    });
  });

  test.each([[15.814, '15.81'], [0.427012, '0.427'], [0.000427, '0.000427'], [0, '0']])('Tukey q statistic %s remains a statistic beside its p-value', (statistic, expected) => {
    const tabId = harness.installWorkspace();
    require('../../js/shared/statsFigureSummary.js');
    const summary = window.Shared.statsFigureSummary;
    summary.setEnabledInSharedState(tabId, true);
    summary.renderForTab(tabId, {
      componentType:'box',
      reportModel:harness.reportWithValue(`statistic = q = ${statistic}; df = 54; difference = -18.16; p = 0.00000000000000169`)
    });
    const text = harness.svg.querySelector('g[data-stats-figure-summary="1"]').textContent;
    expect(text).toContain(`statistic = q = ${expected}`);
    expect(text).toContain('p < 0.001');
    expect(text).not.toContain('unavailable');
  });

  test('explicit figure roles outrank legacy text heuristics', () => {
    const tabId = harness.installWorkspace();
    require('../../js/shared/statsFigureSummary.js');
    window.Shared.statsFigureSummary.setEnabledInSharedState(tabId, true);
    const reportModel = {
      figureSummary: {
        kind:'analysis',
        sections:[
          { key:'analysis', rows:[
            { label:'Analysis', value:'Analysis uses input variables selected for the current graph.', figureRole:'analysis', figurePriority:80 },
            { label:'Configuration', value:'Configuration input and scaling metadata.', figureRole:'metadata', figureInclude:false }
          ] },
          { key:'results', rows:[
            { label:'Slope', value:'slope = 0.82; 95% CI [0.40, 1.24]; p = 0.004', figureRole:'effect', figurePriority:70 }
          ] }
        ]
      }
    };
    expect(window.Shared.statsFigureSummary.renderForTab(tabId, { reportModel, componentType:'box' })).toBe(true);
    const text = harness.svg.querySelector('g[data-stats-figure-summary="1"]')?.textContent || '';
    expect(text).toContain('input variables');
    expect(text).not.toContain('Configuration input');
  });

  test('Friedman Q and adjusted q probabilities retain distinct formatting', () => {
    harness.installWorkspace();
    require('../../js/shared/statsFigureSummary.js');
    const format = window.Shared.statsFigureSummary.formatCompactSummaryValue;
    expect(format('Friedman; Q = 15.814; df = 5; p = 0.00042')).toBe('Friedman; Q = 15.81; df = 5; p < 0.001');
    expect(format('0.000427', { label:'Q' })).toBe('0.000427');
    expect(format('15.814', { label:'Q' })).toBe('15.81');
    expect(format('q = 0.000427; adjusted q = 0.0123456')).toBe('q < 0.001; adjusted q = 0.012');
    expect(format('0.000427', { label:'q-value' })).toBe('< 0.001');
    expect(format('q = 1.2; p = -0.1')).toBe('q = unavailable (invalid probability); p = unavailable (invalid probability)');
  });

  test('compact summary precision rounds statistics without weakening p-value or interval reporting', () => {
    harness.installWorkspace();
    require('../../js/shared/statsFigureSummary.js');
    const format = window.Shared.statsFigureSummary.formatCompactSummaryValue;
    expect(format('One-way ANOVA; F = 41.5572; df = 5.00, 54.00; p < 0.0001; difference = -18.0800; 95% CI [-20.6180, -15.5420]', {
      section:'results',
      figureRole:'test'
    })).toBe('One-way ANOVA; F = 41.56; df = 5, 54; p < 0.001; difference = -18.08; 95% CI [-20.62, -15.54]');
    expect(format('r = 0.9979; R² = 0.9957; p = 0.0488; RMSE = 1.5892', {
      section:'results',
      figureRole:'effect'
    })).toBe('r = 0.998; R² = 0.996; p = 0.049; RMSE = 1.59');
    expect(format('p = 0.0272; p = 0.0057; p = 0.10', {
      section:'results',
      figureRole:'test'
    })).toBe('p = 0.027; p = 0.006; p = 0.1');
    expect(format('p = 0.04996; q = 0.999', {
      section:'results',
      figureRole:'test'
    })).toBe('p < 0.05; q = 0.999');
    expect(format('p < 0.00001; p = -0.2; p = 1.4', {
      section:'results',
      figureRole:'test'
    })).toBe('p < 0.001; p = unavailable (invalid probability); p = unavailable (invalid probability)');
    expect(format('p = < 0.0001; p > 0.0002; p >= 0.00001', {
      section:'results',
      figureRole:'test'
    })).toBe('p < 0.001; p > 0.0002; p >= 0.00001');
    expect(format('p = 0', {
      section:'results',
      figureRole:'test'
    })).toBe('p < 0.001');
    expect(format('p = 0.0000027757; p = 0.00003742; p = 0.00064923', {
      section:'results',
      figureRole:'test'
    })).toBe('p < 0.001; p < 0.001; p < 0.001');
    expect(format('p = 0.99996', {
      section:'results',
      figureRole:'test'
    })).toBe('p > 0.999');
    expect(format('p = 0.00000000000123', {
      section:'results',
      figureRole:'test'
    })).toBe('p < 0.001');
    expect(format(['p = ', { type:'pValue', value:null }], {
      section:'results',
      figureRole:'test'
    })).toBe('p = unavailable (not estimable)');
    expect(format(['p = ', { type:'pValue', value:true }], {
      section:'results',
      figureRole:'test'
    })).toBe('p = unavailable (not estimable)');
    expect(format('Difference (A-B) = -8.7900; 95% CI -11.2643 to -6.3157', {
      section:'results',
      figureRole:'effect'
    })).toBe('Difference (A-B) = -8.79; 95% CI -11.26 to -6.32');
    expect(format('-3.338', {
      label:"Effect (Cohen's d)",
      section:'results',
      figureRole:'effect'
    })).toBe('-3.338');
    expect(format('-1.000', {
      label:'Effect (Rank-biserial r)',
      section:'results',
      figureRole:'effect'
    })).toBe('-1');
    expect(format('25.0', {
      label:'Sample size',
      section:'results',
      figureRole:'effect'
    })).toBe('25');
    expect(format('0.0001', {
      label:'p-value',
      section:'results',
      figureRole:'test'
    })).toBe('< 0.001');
    expect(format('1.000', {
      label:'R²',
      section:'results',
      figureRole:'effect'
    })).toBe('1');
    expect(format('χ²(4) = 40.1367; p < 0.001; Cramér’s V = 0.2148', {
      section:'results',
      figureRole:'effect'
    })).toBe('χ²(4) = 40.14; p < 0.001; Cramér’s V = 0.215');
    expect(format('KS D = 0.0677; AD A² = 3.1415; ΔAICc = 12.5000', {
      section:'diagnostics',
      figureRole:'diagnostic'
    })).toBe('KS D = 0.068; AD A² = 3.14; ΔAICc = 12.5');
    expect(format('37.50% variance explained · eigenvalue = 0.1234', {
      section:'results',
      figureRole:'effect'
    })).toBe('37.5% variance explained · eigenvalue = 0.123');
    expect(format('0.9876 · 123 comparable pairs', {
      label:"Harrell's C",
      section:'diagnostics',
      figureRole:'diagnostic'
    })).toBe('0.988 · 123 comparable pairs');
    expect(format('observed overlap = 14.000; expected under the hypergeometric null = 7.5000', {
      section:'results',
      figureRole:'effect'
    })).toBe('observed overlap = 14; expected under the hypergeometric null = 7.5');
    expect(format('0.0677', {
      label:'KS D',
      section:'diagnostics',
      figureRole:'diagnostic'
    })).toBe('0.068');
    expect(format('Pearson χ² = 40.1367; p = 0.0149', {
      section:'results',
      figureRole:'effect'
    })).toBe('Pearson χ² = 40.14; p = 0.015');
    expect(format('VC 0.5 mg, VC 1.0 mg; α = 0.05', {
      section:'analysis',
      figureRole:'analysis'
    })).toBe('VC 0.5 mg, VC 1.0 mg; α = 0.05');
    expect(format('r = 0.820; 95% CI [0.8200, 0.9900]; p = 0.032', {
      section:'results',
      figureRole:'association'
    })).toBe('r = 0.820; 95% CI [0.820, 0.990]; p = 0.032');
    expect(format('r = 0.9979; 95% CI [0.9975, 0.9982]; p < 0.001', {
      section:'results',
      figureRole:'association'
    })).toBe('r = 0.9979; 95% CI [0.9975, 0.9982]; p < 0.001');
    expect(format('95% CI [0.00012, 0.00018]', {
      section:'results',
      figureRole:'effect'
    })).toBe('95% CI [0.000120, 0.000180]');
    expect(window.Shared.statsFigureSummary.COMPACT_P_VALUE_DISPLAY_FLOOR).toBe(0.001);
  });

  test('uses the compact p-value floor in the SVG summary', () => {
    const tabId = harness.installWorkspace();
    require('../../js/shared/statsFigureSummary.js');
    window.Shared.statsFigureSummary.setEnabledInSharedState(tabId, true);
    const reportModel = {
      figureSummary: {
        schemaVersion:1,
        kind:'inferential',
        sections:[{
          key:'results',
          rows:[{
            label:'Key result',
            value:'p < 0.0001; p = 0.0007; p > 0.0002'
          }]
        }]
      }
    };
    expect(window.Shared.statsFigureSummary.registerReportModel({
      tabId,
      componentType:'box',
      reportModel
    })).toBe(true);
    expect(window.Shared.statsFigureSummary.renderForTab(tabId, {
      componentType:'box'
    })).toBe(true);

    const expected = 'p < 0.001; p < 0.001; p > 0.0002';
    const group = harness.svg.querySelector('g[data-stats-figure-summary="1"]');
    expect(group?.textContent).toContain(expected);
    expect(harness.root.querySelector('details')).toBeNull();
  });

  test('structured underflowed p-values are rendered as inequalities, never exact zero', () => {
    const tabId = harness.installWorkspace('tab-a', 'scatter');
    require('../../js/shared/statsFigureSummary.js');
    window.Shared.statsFigureSummary.setEnabledInSharedState(tabId, true);
    const reportModel = {
      figureSummary: {
        kind:'inferential',
        sections:[{
          key:'results',
          rows:[{
            label:'Association',
            valueParts:['r = 0.998; p = ', { type:'pValue', value:0 }],
            figureRole:'effect'
          }]
        }]
      }
    };
    expect(window.Shared.statsFigureSummary.renderForTab(tabId, { reportModel, componentType:'scatter' })).toBe(true);
    const text = harness.svg.textContent || '';
    expect(text).toContain('p < 0.001');
    expect(text).not.toContain('p = 0');
  });

  test('summary style changes distinguish layout edits from paint-only edits', () => {
    const tabId = harness.installWorkspace();
    require('../../js/shared/statsFigureSummary.js');
    const summary = window.Shared.statsFigureSummary;
    expect(summary.summaryStyleChangesLayout({
      tabId,
      style:{ fill:'#123456' },
      patchKeys:['fill']
    })).toBe(false);
    expect(summary.summaryStyleChangesLayout({
      tabId,
      style:{ fontSize:'18px' },
      patchKeys:['fontSize']
    })).toBe(true);
    expect(summary.summaryStyleChangesLayout({
      tabId,
      style:{ fontFamily:'Georgia', fill:'#123456' }
    })).toBe(true);
  });

  test('compact series and overlap families disclose their full size without cherry-picking', () => {
    let tabId = harness.installWorkspace('tab-a', 'line');
    require('../../js/shared/statsFigureSummary.js');
    const line = window.Shared.statsFigureSummary.normalizeModel({
      figureSummary: {
        sections: [
          { key:'analysis', rows:[
            { label:'Analysis', value:'4 series', figureRole:'analysis' },
            { label:'Inference', value:'95% confidence intervals', figureRole:'inference' }
          ] },
          { key:'results', rows:[
            { label:'Mean reaction time · association', value:'r = 0.82; p = 0.01', figureRole:'association' },
            { label:'Median reaction time · association', value:'r = 0.81; p = 0.02', figureRole:'association' },
            { label:'25th percentile · association', value:'r = 0.80; p = 0.03', figureRole:'association' },
            { label:'75th percentile · association', value:'r = 0.79; p = 0.04', figureRole:'association' }
          ] }
        ]
      }
    }, tabId, 'line');
    expect(line.sections[0].rows.map(row => row.label)).toEqual([
      'Analysis', 'Inference', 'Series results'
    ]);
    expect(line.sections[0].rows[2].value).toContain('4 series analyzed separately');
    expect(line.sections[0].rows[2].value).toContain('complete statistical report');

    tabId = harness.installWorkspace('tab-a', 'venn');
    const venn = window.Shared.statsFigureSummary.normalizeModel({
      figureSummary: {
        sections: [
          { key:'analysis', rows:[{ label:'Analysis', value:'4 overlap tests', figureRole:'analysis' }] },
          { key:'results', rows:[
            { label:'A ∩ B', value:'observed overlap = 14; p = 0.01', figureRole:'comparison' },
            { label:'A ∩ C', value:'observed overlap = 12; p = 0.02', figureRole:'comparison' },
            { label:'B ∩ C', value:'observed overlap = 10; p = 0.03', figureRole:'comparison' },
            { label:'A ∩ B ∩ C', value:'observed overlap = 8; p = 0.04', figureRole:'comparison' }
          ] }
        ]
      }
    }, tabId, 'venn');
    expect(venn.sections[0].rows.map(row => row.label)).toEqual(['Analysis', 'Comparisons']);
    expect(venn.sections[0].rows[1].value).toContain('4 comparisons evaluated');
    expect(venn.sections[0].rows[1].value).toContain('complete statistical report');
  });

  test('figure projection is deliberately compact and keeps only key statistical rows', () => {
    const tabId = harness.installWorkspace('tab-a', 'survival');
    require('../../js/shared/statsFigureSummary.js');
    window.Shared.statsFigureSummary.setEnabledInSharedState(tabId, true);
    const reportModel = {
      figureSummary: {
        schemaVersion:1,
        kind:'inferential',
        title:'Statistical analysis summary',
        sections:[
          { key:'analysis', label:'', rows:[
            { label:'Analysis', value:'Kaplan–Meier survival analysis · 3 groups · censoring accounted for' },
            { label:'Multiplicity', value:'Holm across 3 pairwise comparisons.' }
          ]},
          { key:'groups', label:'Groups', rows:[
            { label:'Control', value:'n = 30; events = 18; censored = 12; median survival = 12' },
            { label:'Drug A', value:'n = 31; events = 13; censored = 18; median survival = 19' },
            { label:'Drug B', value:'n = 29; events = 11; censored = 18; median survival = 22' }
          ]},
          { key:'tests', label:'Tests', rows:[
            { label:'Log-rank', value:'χ²(2) = 8.7; p = 0.0129' },
            { label:'Gehan–Breslow–Wilcoxon', value:'χ²(2) = 7.9; p = 0.019' }
          ]},
          { key:'estimates', label:'Estimates', rows:[
            { label:'HR: Drug A vs Control', value:'HR = 0.61; 95% CI [0.37, 0.98]; p = 0.043' },
            { label:'Cox overall model', value:'likelihood-ratio χ²(3) = 11.2; p = 0.0107' }
          ]},
          { key:'diagnostics', label:'Diagnostics', rows:[
            { label:"Harrell's C", value:'0.73' },
            { label:'PH diagnostic scope', value:'Long explanatory diagnostic scope text.' }
          ]}
        ]
      }
    };
    expect(window.Shared.statsFigureSummary.renderForTab(tabId, { reportModel, componentType:'survival' })).toBe(true);
    const rows = [...harness.svg.querySelectorAll('text[data-stats-summary-role="label"]')].map(node => node.textContent.trim());
    expect(rows).toEqual(['Analysis', 'Inference', 'Overall tests', 'Groups', 'HR: Drug A vs Control']);
    expect(harness.svg.textContent).toContain('Log-rank');
    expect(harness.svg.textContent).toContain('Cox overall model');
    expect(harness.svg.textContent).toContain('3 survival groups evaluated');
    expect(harness.svg.textContent).toContain('complete statistical report');
    expect(harness.svg.textContent).toContain('HR = 0.61');
    expect(harness.svg.textContent).not.toContain('PH diagnostic scope');
    expect(harness.svg.textContent).toContain('Statistical summary');
  });

  test('single-dataset scatter projection uses the concise Analysis / Inference / Key result / Diagnostics story', () => {
    const tabId = harness.installWorkspace('tab-a', 'scatter');
    require('../../js/shared/statsFigureSummary.js');
    window.Shared.statsFigureSummary.setEnabledInSharedState(tabId, true);
    const reportModel = {
      figureSummary: {
        schemaVersion:1,
        kind:'inferential',
        title:'Statistical analysis summary',
        sections:[
          { key:'analysis', label:'', rows:[
            { label:'Analysis', value:'1 dataset · Pearson association · Linear (Ordinary least squares)' },
            { label:'Statistical settings', value:'Regression coefficient intervals: 95%; association intervals: 95%; α = 0.05; association tests are two-sided' }
          ]},
          { key:'results', label:'Results', rows:[
            { label:'Association', value:'n = 569; r = 0.9979; 95% CI [0.9975, 0.9982]; p < 0.0001' },
            { label:'Regression', value:'Slope = 6.8804; 95% CI [6.8432, 6.9176]; p < 0.0001; R² = 0.9957; RMSE = 1.5892' },
            { label:'Intercept', value:'Estimate = -5.2324; p < 0.0001' }
          ]},
          { key:'diagnostics', label:'Diagnostics', rows:[
            { label:'Regression diagnostics', value:'Jarque–Bera p < 0.0001; runs p = 0.2303' }
          ]}
        ]
      }
    };
    expect(window.Shared.statsFigureSummary.renderForTab(tabId, { reportModel, componentType:'scatter' })).toBe(true);
    const rows = [...harness.svg.querySelectorAll('text[data-stats-summary-role="label"]')].map(node => node.textContent.trim());
    expect(rows).toEqual(['Analysis', 'Inference', 'Key result', 'Diagnostics']);
    expect(harness.svg.textContent).toContain('Association: n = 569');
    expect(harness.svg.textContent).toContain('Regression: Slope = 6.88');
    expect(harness.svg.textContent).toContain('runs p = 0.23');
    expect(reportModel.figureSummary.sections[1].rows.find(row => row.label === 'Intercept').value).toContain('-5.2324');
  });

  test('publication table uses a restrained title rule and row separators without vertical grid lines', () => {
    const tabId = harness.installWorkspace();
    require('../../js/shared/statsFigureSummary.js');
    window.Shared.statsFigureSummary.setEnabledInSharedState(tabId, true);
    const reportModel = {
      figureSummary: {
        schemaVersion:1,
        kind:'inferential',
        title:'Statistical analysis summary',
        sections:[{
          key:'results',
          label:'',
          rows:[
            { label:'Analysis', value:'Welch t-test · Control vs Drug' },
            { label:'Result', value:'t(17.8) = -2.41; 95% CI [-6.0, -0.4]; p = 0.027; this result remains wrapped in the publication summary' },
            { label:'Goodness of fit', value:'R² = 0.91' }
          ]
        }]
      }
    };
    expect(window.Shared.statsFigureSummary.renderForTab(tabId, { reportModel, componentType:'box' })).toBe(true);
    const group = harness.svg.querySelector('g[data-stats-figure-summary="1"]');
    expect(group.querySelector('text[data-stats-summary-role="title"]')?.textContent).toBe('Statistical summary');
    expect(group.querySelectorAll('line[data-stats-summary-role="title-rule"]')).toHaveLength(1);
    expect(group.querySelectorAll('line[data-stats-summary-role="row-rule"]')).toHaveLength(2);
    expect(group.querySelector('line[data-stats-summary-role="title-rule"]')?.getAttribute('stroke')).toBe('#000000');
    expect([...group.querySelectorAll('line[data-stats-summary-role="row-rule"]')].every(rule => rule.getAttribute('stroke') === '#000000')).toBe(true);
    expect(group.querySelector('text[data-stats-summary-role="title"]')?.getAttribute('font-family')).toBe('Georgia, "Times New Roman", serif');
    expect(group.querySelector('line[data-stats-summary-role="top-rule"]')).toBeNull();
    expect(group.querySelector('line[data-stats-summary-role="bottom-rule"]')?.getAttribute('stroke')).toBe('#000000');
    expect(group.querySelector('line[data-stats-summary-role="bottom-rule"]')?.getAttribute('stroke-width'))
      .toBe(group.querySelector('line[data-stats-summary-role="title-rule"]')?.getAttribute('stroke-width'));
    expect([...group.querySelectorAll('text')].every(node => node.getAttribute('fill') === '#000000')).toBe(true);
    expect(group.getAttribute('pointer-events')).toBe('visiblePainted');
    expect(group.getAttribute('data-font-scope')).toBe('box');
    expect(group.getAttribute('data-font-tab-id')).toBe(tabId);
    expect(group.getAttribute('data-font-collection')).toBe('stats-summary');
    const wrappedValue = group.querySelector('text[data-stats-summary-role="value"][data-stats-summary-row="1"]');
    expect(wrappedValue?.getAttribute('data-font-preserve-structure')).toBe('children');
    expect(wrappedValue?.querySelectorAll('tspan').length).toBeGreaterThan(1);
    expect([...wrappedValue?.querySelectorAll('tspan') || []].every(part => part.getAttribute('data-font-structure-part') === '1')).toBe(true);
    const rules = [...group.querySelectorAll('line')];
    expect(rules).toHaveLength(4);
    expect(rules.every(rule => rule.getAttribute('y1') === rule.getAttribute('y2'))).toBe(true);
  });

  test('rejects legacy reports that have no non-empty figure summary', () => {
    const tabId = harness.installWorkspace();
    require('../../js/shared/statsFigureSummary.js');
    window.Shared.statsFigureSummary.setEnabledInSharedState(tabId, true);
    expect(window.Shared.statsFigureSummary.registerReportModel({
      tabId,
      componentType:'box',
      reportModel:{ methodsText:'Legacy report without figureSummary', resultsText:'Results' }
    })).toBe(false);
    expect(window.Shared.statsFigureSummary.__getReportForTab(tabId)).toBeNull();
  });

  test('uses an analysis title for descriptive summaries', () => {
    const tabId = harness.installWorkspace();
    require('../../js/shared/statsFigureSummary.js');
    window.Shared.statsFigureSummary.setEnabledInSharedState(tabId, true);
    const reportModel = {
      figureSummary:{
        schemaVersion:1,
        kind:'analysis',
        sections:[{ key:'analysis', rows:[{ label:'Analysis', value:'Descriptive summary of the plotted values.' }] }]
      }
    };
    expect(window.Shared.statsFigureSummary.renderForTab(tabId, { reportModel, componentType:'box' })).toBe(true);
    expect(harness.svg.querySelector('text[data-stats-summary-role="title"]')?.textContent).toBe('Analysis summary');
  });
});

