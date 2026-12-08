describe('Shared statistical inference contract', () => {
  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = '';
    window.Shared = {};
    global.Shared = window.Shared;
    require('../../js/shared/stats.js');
    require('../../js/shared/statsInference.js');
    require('../../js/shared/stats-table.js');
  });

  afterEach(() => {
    delete global.Shared;
    delete window.Shared;
  });

  test('FWER and FDR procedures retain distinct decision semantics', () => {
    const inference = window.Shared.statsInference;
    expect(inference.getMethodSemantics('holm')).toMatchObject({ criterion: 'alpha', errorControl: 'fwer' });
    expect(inference.getMethodSemantics('tukey')).toMatchObject({ criterion: 'alpha', errorControl: 'fwer' });
    expect(inference.getMethodSemantics('bh')).toMatchObject({ criterion: 'fdr', errorControl: 'fdr' });
    expect(inference.getMethodSemantics('benjamini-yekutieli')).toMatchObject({ method: 'by', criterion: 'fdr' });
  });

  test('alpha and target FDR are separate levels and equality meets the selected criterion', () => {
    const inference = window.Shared.statsInference;
    const alphaSpec = inference.createDecisionSpec({ method: 'holm', level: 0.01, valueKind: 'adjusted-p' });
    const fdrSpec = inference.createDecisionSpec({ method: 'bh', level: 0.1, valueKind: 'adjusted-p' });
    expect(inference.classifyPValue(0.01, alphaSpec)).toMatchObject({ meetsCriterion: true, token: '*', criterion: 'alpha' });
    expect(inference.classifyPValue(0.011, alphaSpec)).toMatchObject({ meetsCriterion: false, token: 'NS' });
    expect(inference.classifyPValue(0.1, fdrSpec)).toMatchObject({ meetsCriterion: true, token: 'Discovery', criterion: 'fdr' });
    expect(inference.classifyPValue(0.101, fdrSpec)).toMatchObject({ meetsCriterion: false, token: 'No discovery' });
  });

  test('graded figure labels use conventional bands without changing inferential decisions', () => {
    const inference = window.Shared.statsInference;
    const spec = inference.createDecisionSpec({ method: 'tukey', level: 0.05, valueKind: 'adjusted-p' });
    for(const [p, token] of [[1,'ns'],[0.050001,'ns'],[0.05,'*'],[0.01,'**'],
      [0.001,'***'],[0.0001,'****'],[0,'****']]){
      expect(inference.formatSignificanceToken(p, spec, 'stars')).toBe(token);
      expect(inference.formatSignificanceToken(p, spec, 'decision')).toBe(p <= 0.05 ? '*' : 'NS');
      expect(inference.classifyPValue(p, spec).token).toBe(p <= 0.05 ? '*' : 'NS');
    }
    const fdr = inference.createDecisionSpec({ method: 'bh', level: 0.1 });
    const strict = inference.createDecisionSpec({ method: 'holm', level: 0.01 });
    expect(inference.formatSignificanceToken(0.004, fdr, 'stars')).toBe('Discovery');
    expect(inference.formatSignificanceToken(0.02, strict, 'stars')).toBe('NS');
    expect(inference.formatSignificanceToken(NaN, spec, 'stars')).toBe('');
    expect(inference.normalizeSignificanceLabelMode('stars')).toBe('stars');
    expect(inference.normalizeSignificanceLabelMode('unknown')).toBe('p');
  });

  test('pre-analysis controls show alpha plus target FDR only when the selected analysis requires both', () => {
    const inference = window.Shared.statsInference;
    const host = document.createElement('div');
    document.body.appendChild(host);
    const config = { method: 'bh', includeOverall: true, includeComparisons: true, source: 'unit-controls' };
    const controller = inference.mountControls(host, config);
    expect(host.querySelector('[data-stats-inference-key="alpha"]')).toBeTruthy();
    expect(host.querySelector('[data-stats-inference-key="targetFdr"]')).toBeTruthy();
    expect(host.textContent).toMatch(/Overall-test significance level/);
    expect(host.textContent).toMatch(/Pairwise target FDR/);

    controller.destroy();
    const descriptive = document.createElement('div');
    document.body.appendChild(descriptive);
    inference.mountControls(descriptive, { includeOverall: false, includeComparisons: false, source: 'unit-none' });
    expect(descriptive.hidden).toBe(true);
    expect(descriptive.querySelector('input')).toBeNull();
  });


  test('detached, replaced and inactive inference fields cannot mutate an owner or invoke its callback', () => {
    require('../../js/shared/componentLifecycle.js');
    const previousMain = window.Main;
    const tabs = [{id:'A', type:'box'}, {id:'B', type:'box'}];
    let active = tabs[0];
    const states = new Map(tabs.map(tab => [tab.id, {}]));
    window.Main = {session: {
      getActiveTab: () => active,
      getTabById: id => tabs.find(tab => tab.id === id),
      updateTabPayload: jest.fn(() => true)
    }};
    window.Shared.workspaceTabs = {
      getSharedControlState: tab => states.get(tab.id),
      ensureSharedControlState: tab => states.get(tab.id)
    };
    try {
      const inference = window.Shared.statsInference;
      const root = document.createElement('section');
      root.dataset.workspaceTabId = 'A';
      const host = root.appendChild(document.createElement('div'));
      document.body.appendChild(root);
      const onChange = jest.fn();
      const controller = inference.mountControls(host, {
        tabId: () => active.id, method:'bh', includeOverall:true, includeComparisons:true, onChange
      });
      const field = key => host.querySelector('[data-stats-inference-key="'+key+'"]');
      const change = (input,value) => {
        input.value = String(value);
        input.dispatchEvent(new Event('change', {bubbles:true}));
      };
      const stale = field('alpha');
      controller.refresh();
      change(stale,.02);
      expect(onChange).not.toHaveBeenCalled();
      expect(states.get('A')).toEqual({});
      const alpha = field('alpha');
      const fdr = field('targetFdr');
      active = tabs[1];
      controller.refresh();
      expect(host.dataset.statsInferenceTabId).toBe('A');
      change(alpha,.03);
      change(fdr,.04);
      expect(states.get('A')).toEqual({});
      expect(states.get('B')).toEqual({});
      expect(onChange).not.toHaveBeenCalled();
      active = tabs[0];
      root.remove();
      change(alpha,.03);
      expect(states.get('A')).toEqual({});
      document.body.appendChild(root);
      controller.refresh();
      change(field('alpha'),.01);
      expect(inference.getAlpha({tabId:'A'})).toBe(.01);
      expect(inference.getAlpha({tabId:'B'})).toBe(.05);
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({key:'alpha',tabId:'A'}));
      controller.destroy();
    } finally {
      window.Main = previousMain;
    }
  });

  test('FDR-only analyses use a generic Target FDR label rather than implying a separate overall test', () => {
    const inference = window.Shared.statsInference;
    const host = document.createElement('div');
    document.body.appendChild(host);
    inference.mountControls(host, {
      method: 'bh',
      includeOverall: false,
      includeComparisons: true,
      source: 'unit-fdr-only'
    });
    expect(host.textContent).toMatch(/Target FDR/);
    expect(host.textContent).not.toMatch(/Pairwise target FDR/);
    expect(host.querySelector('[data-stats-inference-key="alpha"]')).toBeNull();
    expect(host.querySelector('[data-stats-inference-key="targetFdr"]')).toBeTruthy();
  });

  test('stats tables render decisions only from explicit structured inference metadata and preserve it in the DOM', () => {
    const inference = window.Shared.statsInference;
    const target = document.createElement('div');
    target.id = 'statsResults';
    document.body.appendChild(target);
    const spec = inference.createDecisionSpec({
      method: 'holm',
      level: 0.01,
      valueKind: 'adjusted-p'
    });

    window.Shared.statsTable.render({
      target,
      caption: 'Pairwise comparisons',
      section: 'comparisons',
      columns: [
        { key: 'comparison', label: 'Comparison', align: 'left' },
        { key: 'padj', label: 'Holm-adjusted p', align: 'right' }
      ],
      rows: [{
        comparison: 'A vs B',
        padj: { type: 'pValue', value: 0.008, __statsInference: spec }
      }],
      options: { fileName: 'inference-contract' }
    });
    window.Shared.statsReporting.enhancePanelNow(target, 'inference-contract-test');

    const pCell = target.querySelector('td[data-stats-pvalue-raw]');
    expect(pCell).toBeTruthy();
    expect(pCell.dataset.statsInferenceCriterion).toBe('alpha');
    expect(pCell.dataset.statsInferenceLevel).toBe('0.01');
    expect(pCell.dataset.statsInferenceMethod).toBe('holm');
    expect(pCell.dataset.statsInferenceValueKind).toBe('adjusted-p');
    expect(pCell.querySelector('.stats-significance-badge')?.textContent).toBe('*');

    const untyped = document.createElement('div');
    document.body.appendChild(untyped);
    window.Shared.statsTable.render({
      target: untyped,
      columns: [{ key: 'p', label: 'p-value', align: 'right' }],
      rows: [{ p: 0.00001 }]
    });
    window.Shared.statsReporting.enhancePanelNow(untyped, 'inference-contract-untyped');
    expect(untyped.querySelector('.stats-significance-badge')).toBeNull();
  });


  test('generic stats-panel capture and restore preserves inference metadata for reopen parity', () => {
    const source = document.createElement('div');
    const table = document.createElement('table');
    const tbody = document.createElement('tbody');
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.textContent = '0.008';
    cell.dataset.statsPvalueRaw = '0.008';
    cell.dataset.statsPvalueOperator = '=';
    cell.dataset.statsInferenceCriterion = 'alpha';
    cell.dataset.statsInferenceLevel = '0.01';
    cell.dataset.statsInferenceMethod = 'holm';
    cell.dataset.statsInferenceErrorControl = 'fwer';
    cell.dataset.statsInferenceValueKind = 'adjusted-p';
    cell.dataset.statsInferenceDecisionLabel = 'Significant';
    cell.dataset.statsInferenceNegativeDecisionLabel = 'Not significant';
    row.appendChild(cell);
    tbody.appendChild(row);
    table.appendChild(tbody);
    source.appendChild(table);
    document.body.appendChild(source);

    const saved = window.Shared.statsReporting.capturePanelModel(source);
    const restored = document.createElement('div');
    document.body.appendChild(restored);
    const result = window.Shared.statsReporting.restorePanelModel(restored, saved);

    expect(result.restoredMain).toBe(true);
    const restoredCell = restored.querySelector('td[data-stats-pvalue-raw]');
    expect(restoredCell).toBeTruthy();
    expect(restoredCell.dataset.statsInferenceCriterion).toBe('alpha');
    expect(restoredCell.dataset.statsInferenceLevel).toBe('0.01');
    expect(restoredCell.dataset.statsInferenceMethod).toBe('holm');
    expect(restoredCell.dataset.statsInferenceErrorControl).toBe('fwer');
    expect(restoredCell.dataset.statsInferenceValueKind).toBe('adjusted-p');
    expect(restoredCell.querySelector('.stats-significance-badge')?.textContent).toBe('*');
  });


  test('inference decisions use one-or-none tokens rather than a threshold-derived star ladder', () => {
    const inference = window.Shared.statsInference;
    const spec = inference.createDecisionSpec({ method: 'holm', level: 0.05, valueKind: 'adjusted-p' });
    expect(inference.classifyPValue(0.049, spec).token).toBe('*');
    expect(inference.classifyPValue(0.0049, spec).token).toBe('*');
    expect(inference.classifyPValue(0.000049, spec).token).toBe('*');
    expect(inference.classifyPValue(0.051, spec).token).toBe('NS');
  });

  test('invalid probabilities never receive an inferential decision', () => {
    const inference = window.Shared.statsInference;
    const alphaSpec = inference.createDecisionSpec({ method: 'holm', level: 0.05, valueKind: 'adjusted-p' });
    const fdrSpec = inference.createDecisionSpec({ method: 'bh', level: 0.05, valueKind: 'adjusted-p' });
    [-0.001, 1.001, Number.NaN, Number.POSITIVE_INFINITY, null, '', false, true].forEach(value => {
      expect(inference.classifyPValue(value, alphaSpec)).toMatchObject({ valid: false, meetsCriterion: false, token: '', label: '' });
      expect(inference.classifyPValue(value, fdrSpec)).toMatchObject({ valid: false, meetsCriterion: false, token: '', label: '' });
    });
  });

});

// Source identities must not be interpreted as compact trace positions.
describe('Dataset selection projection', () => {
  test('preserves unavailable requests, sparse identities and explicit empty selections', () => {
    jest.resetModules();
    window.Shared = {};
    global.Shared = window.Shared;
    require('../../js/shared/statsInference.js');
    const resolve = window.Shared.statsInference.resolveDatasetSelection;
    expect(resolve([0,5], [0,1,5], true)).toEqual({ requested:new Set([0,1,5]), effective:new Set([0,5]) });
    expect(resolve([0,5], [], true)).toEqual({ requested:new Set(), effective:new Set() });
    expect(resolve([0,5], [], false)).toEqual({ requested:new Set([0,5]), effective:new Set([0,5]) });
    delete global.Shared;
    delete window.Shared;
  });
});
