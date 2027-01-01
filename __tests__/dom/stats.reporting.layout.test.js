describe('Shared stats reporting layout', () => {
  const flush = () => new Promise(resolve => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => resolve());
      return;
    }
    setTimeout(resolve, 0);
  });

  const flushAll = async (count = 8) => {
    for (let i = 0; i < count; i += 1) {
      await flush();
    }
  };

  beforeEach(async () => {
    jest.resetModules();
    document.body.innerHTML = '';
    global.Shared = {};
    require('../../js/shared/stats.js');
    await flushAll();
  });

  test('preserves statistical warning accessibility across panel capture and restore', () => {
    const source = document.createElement('div');
    source.innerHTML = '<div class="roc-auc-ci-warning" role="alert" aria-live="polite">AUC CI unavailable.</div>';
    const target = document.createElement('div');
    const reporting = global.Shared.statsReporting;
    const saved = reporting.capturePanelModel(source);
    reporting.restorePanelModel(target, saved);
    const warning = target.querySelector('.roc-auc-ci-warning');
    expect(warning?.textContent).toBe('AUC CI unavailable.');
    expect(warning?.getAttribute('role')).toBe('alert');
    expect(warning?.getAttribute('aria-live')).toBe('polite');
  });

  test('reporting panel is rendered as a standalone bottom section when no advanced content exists', async () => {
    const target = document.createElement('div');
    target.id = 'pieStatsResults';
    document.body.appendChild(target);

    const reporting = global.Shared.statsReporting;
    expect(reporting).toBeTruthy();
    reporting.installEnhancedPanels({ selectors: ['#pieStatsResults'] });
    await flushAll();

    reporting.appendReportPanel(target, {
      methodsText: 'Chi-square test was used.',
      resultsText: 'Observed proportions differed across groups.'
    }, { title: 'Reporting and reproducibility' });
    reporting.refreshEnhancedPanels('test-report-only');
    await flushAll();

    const advancedPanel = target.querySelector(':scope > .stats-results-advanced-panel');
    const reportPanel = target.querySelector(':scope > .stats-report-panel');
    expect(reportPanel).toBeTruthy();
    expect(reportPanel.textContent || '').toContain('Reporting and reproducibility');
    expect(advancedPanel).toBeTruthy();
    expect(advancedPanel.hidden).toBe(true);
    expect(target.querySelector('.stats-results-advanced-panel .stats-report-panel')).toBeNull();
    expect(target.querySelector('.stats-pvalue-format-select')?.value).toBe('decimal');
  });

  test('appending a report installs presentation-only p-value formatting on its tracked panel', () => {
    const target = document.createElement('div');
    target.id = 'pieStatsResults';
    const table = document.createElement('table');
    table.innerHTML = '<tbody><tr><th>P value</th><td>0.004</td></tr></tbody>';
    target.appendChild(table);
    document.body.appendChild(target);

    global.Shared.statsReporting.appendReportPanel(target, {
      methodsText: 'A chi-square test was used.',
      resultsParts: ['p = ', { type: 'pValue', value: 0.004 }, '.']
    });

    expect(target.querySelector(':scope > .stats-inference-controls')).toBeNull();
    expect(target.querySelector(':scope > .stats-significance-controls')).toBeNull();
    expect(target.querySelector('.stats-pvalue-format-inline')).toBeTruthy();
    expect(target.querySelector('td .stats-significance-badge')).toBeNull();
  });

  test('shared results header keeps its title and format control outside saved results', () => {
    const target = document.createElement('div');
    target.id = 'scatterStatsResults';
    target.innerHTML = '<div class="stats-table-card"><table><tbody><tr><td>Previous result</td></tr></tbody></table></div>';
    document.body.appendChild(target);
    const reporting = global.Shared.statsReporting;
    target.__statsExtraControlFactory = context => reporting.createResultsHeaderControls(context.target, {
      document: context.document
    });

    reporting.enhancePanelNow(target, 'results-header');

    const controls = target.querySelector(':scope > .stats-reporting-controls');
    expect(controls.querySelector('.stats-results-title')?.textContent).toBe('Results');
    expect(controls.querySelector('.stats-pvalue-format-select')).toBeTruthy();
    expect(JSON.stringify(reporting.capturePanelModel(target))).not.toContain('stats-results-title');
  });

  test('configuration details and copy preserve every reported setting beyond the old 14-entry limit', () => {
    const target = document.createElement('div');
    document.body.appendChild(target);
    const analysisSpec = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [
      `setting${i + 1}`, `value-${i + 1}`
    ]));

    global.Shared.statsReporting.appendReportPanel(target, {
      methodsText: 'Methods.',
      resultsText: 'Results.',
      analysisSpec
    });

    const details = target.querySelector('.stats-report-panel__configuration');
    const settings = Array.from(details.querySelectorAll('.stats-report-panel__summary-item'));
    expect(details.open).toBe(false);
    expect(details.querySelector('summary').textContent).toBe('Configuration (20 settings)');
    expect(Array.from(target.querySelectorAll('.stats-report-panel__header .stats-table-lead'), node => node.textContent)).toEqual(['Methods', 'Results']);
    expect(settings).toHaveLength(20);
    expect(settings[19].querySelector('dd').textContent).toBe('value-20');
    const copy = target.querySelector('.stats-report-panel__settings > button[aria-label="Configuration: copy to clipboard"]');
    expect(copy.__statsReportCopyText).toContain('value-20');
  });

  test('a separate report host enhances its tracked ancestor, not the host itself', () => {
    const target = document.createElement('div');
    target.id = 'scatterStatsResults';
    const reportHost = document.createElement('div');
    reportHost.className = 'stats-report-host';
    target.appendChild(reportHost);
    document.body.appendChild(target);

    global.Shared.statsReporting.appendReportPanel(reportHost, {
      methodsText: 'Regression inference was used.',
      resultsText: 'The model was significant.'
    });

    expect(target.querySelector(':scope > .stats-significance-controls')).toBeNull();
    expect(reportHost.querySelector(':scope > .stats-significance-controls')).toBeNull();
    expect(target.querySelector('.stats-pvalue-format-inline')).toBeTruthy();
    expect(target.querySelector('.stats-pvalue-format-select')?.value).toBe('decimal');
  });

  test('explicit diagnostics stay collapsed while reporting remains a separate bottom section', async () => {
    const target = document.createElement('div');
    target.id = 'pieStatsResults';
    document.body.appendChild(target);

    const reporting = global.Shared.statsReporting;
    expect(reporting).toBeTruthy();
    reporting.installEnhancedPanels({ selectors: ['#pieStatsResults'] });
    await flushAll();

    const advancedNode = document.createElement('div');
    advancedNode.className = 'stats-table-card';
    advancedNode.setAttribute('data-stats-section', 'diagnostics');
    advancedNode.textContent = 'Pairwise comparison details';
    target.appendChild(advancedNode);

    reporting.appendReportPanel(target, {
      methodsText: 'Chi-square test was used.',
      resultsText: 'Observed proportions differed across groups.'
    }, { title: 'Reporting and reproducibility' });
    reporting.refreshEnhancedPanels('test-advanced-and-report');
    await flushAll();

    const advancedPanel = target.querySelector(':scope > .stats-results-advanced-panel');
    const reportPanel = target.querySelector(':scope > .stats-report-panel');
    expect(advancedPanel).toBeTruthy();
    expect(advancedPanel.hidden).toBe(false);
    expect(advancedPanel.querySelector('.stats-table-card')).toBeTruthy();
    expect(advancedPanel.querySelector('.stats-report-panel')).toBeNull();
    expect(reportPanel).toBeTruthy();
  });

  test('captions never determine hierarchy and semantic sections survive restore', async () => {
    const target = document.createElement('div');
    target.id = 'statsResults';
    document.body.appendChild(target);
    const reporting = global.Shared.statsReporting;
    reporting.installEnhancedPanels({ selectors: ['#statsResults'] });

    const primary = document.createElement('div');
    primary.className = 'stats-table-card';
    primary.setAttribute('data-stats-section', 'comparisons');
    primary.textContent = 'Pairwise t-test with confidence interval';
    target.appendChild(primary);
    const diagnostics = document.createElement('div');
    diagnostics.className = 'stats-table-card';
    diagnostics.setAttribute('data-stats-section', 'diagnostics');
    diagnostics.textContent = 'Neutral title';
    target.appendChild(diagnostics);
    const descriptive = document.createElement('div');
    descriptive.className = 'stats-table-card';
    descriptive.setAttribute('data-stats-section', 'descriptive');
    descriptive.textContent = 'Descriptive statistics';
    target.insertBefore(descriptive, primary);
    reporting.enhancePanelNow(target, 'semantic-sections');

    expect(target.querySelector('.stats-results-main')?.contains(primary)).toBe(true);
    expect(target.querySelector('.stats-results-advanced-panel__body')?.contains(diagnostics)).toBe(true);
    expect(target.querySelector('.stats-results-descriptive')?.contains(descriptive)).toBe(true);
    expect(target.querySelector('.stats-results-advanced-panel summary')?.textContent).toBe('Diagnostics and model details');
    const ordered = Array.from(target.children);
    expect(ordered.indexOf(target.querySelector('.stats-results-main'))).toBeLessThan(ordered.indexOf(target.querySelector('.stats-results-advanced-panel')));
    expect(ordered.indexOf(target.querySelector('.stats-results-advanced-panel'))).toBeLessThan(ordered.indexOf(target.querySelector('.stats-results-descriptive')));

    const saved = reporting.capturePanelModel(target);
    target.innerHTML = '';
    reporting.restorePanelModel(target, saved);
    reporting.enhancePanelNow(target, 'semantic-sections-restored');
    expect(target.querySelector('.stats-results-main')?.textContent).toContain('Pairwise t-test');
    expect(target.querySelector('.stats-results-advanced-panel__body')?.textContent).toContain('Neutral title');
    expect(target.querySelector('.stats-results-descriptive')?.textContent).toContain('Descriptive statistics');
  });

  test('panel enhancement does not persist p-value metadata on ordinary summary text', () => {
    const target = document.createElement('div');
    target.id = 'statsResults';
    document.body.appendChild(target);
    const reporting = global.Shared.statsReporting;
    const summary = document.createElement('div');
    summary.className = 'stats-table-lead';
    summary.textContent = 'Samples analyzed: 8';
    target.appendChild(summary);

    reporting.enhancePanelNow(target, 'ordinary-summary');

    expect(summary.dataset.statsPvalueSourceText).toBeUndefined();
    expect(JSON.stringify(reporting.capturePanelModel(target))).not.toContain('statsPvalueSourceText');
  });

  test('enhancer scaffolding is excluded from the canonical panel model', () => {
    const target = document.createElement('div');
    target.id = 'statsResults';
    document.body.appendChild(target);
    const reporting = global.Shared.statsReporting;
    for (const [section, text] of [['summary', 'Overall'], ['supplementary', 'Details'], ['descriptive', 'Descriptive']]) {
      const card = document.createElement('div');
      card.className = 'stats-table-card';
      card.dataset.statsSection = section;
      card.textContent = text;
      target.appendChild(card);
    }
    const before = reporting.capturePanelModel(target);

    reporting.installEnhancedPanels({ selectors: ['#statsResults'] });
    reporting.enhancePanelNow(target, 'canonical-capture');
    const afterEnhance = reporting.capturePanelModel(target);
    target.textContent = '';
    reporting.restorePanelModel(target, afterEnhance);
    reporting.enhancePanelNow(target, 'canonical-recapture');
    const afterRestore = reporting.capturePanelModel(target);

    expect(afterEnhance).toEqual(before);
    expect(afterRestore).toEqual(before);
  });

  test('report host override places reporting at the end of the containing statistics section', async () => {
    const section = document.createElement('fieldset');
    const target = document.createElement('div');
    target.id = 'statsResults';
    const siblingTable = document.createElement('div');
    siblingTable.id = 'statsTable';
    const reportHost = document.createElement('div');
    reportHost.id = 'boxStatsReportHost';
    section.appendChild(target);
    section.appendChild(siblingTable);
    section.appendChild(reportHost);
    document.body.appendChild(section);

    target.__statsReportHost = reportHost;

    const reporting = global.Shared.statsReporting;
    expect(reporting).toBeTruthy();
    reporting.installEnhancedPanels({ selectors: ['#statsResults'] });
    await flushAll();

    const summaryCard = document.createElement('div');
    summaryCard.className = 'stats-table-card';
    summaryCard.textContent = 'Overall test summary';
    target.appendChild(summaryCard);

    reporting.appendReportPanel(target, {
      methodsText: 'ANOVA was used.',
      resultsText: 'At least one group differed.'
    }, { title: 'Reporting and reproducibility' });
    reporting.refreshEnhancedPanels('test-report-host');
    await flushAll();

    expect(target.querySelector(':scope > .stats-report-panel')).toBeNull();
    expect(reportHost.querySelector(':scope > .stats-report-panel')).toBeTruthy();
    expect(section.lastElementChild).toBe(reportHost);
  });

  test('null structured parts do not suppress plain reporting text', async () => {
    const target = document.createElement('div');
    target.id = 'scatterStatsResults';
    document.body.appendChild(target);

    const reporting = global.Shared.statsReporting;
    expect(reporting).toBeTruthy();
    reporting.appendReportPanel(target, {
      methodsText: 'Scatter data were cleaned to numeric X/Y pairs before fitting.',
      resultsText: 'The fitted model was reported.',
      methodsParts: null,
      resultsParts: null
    }, { title: 'Reporting and reproducibility' });
    await flushAll();

    const panel = target.querySelector(':scope > .stats-report-panel');
    expect(panel).toBeTruthy();
    const methodBlock = panel.querySelector('[data-stats-report-block="methods"]');
    const resultBlock = panel.querySelector('[data-stats-report-block="results"]');
    expect(methodBlock?.textContent || '').toContain('Scatter data were cleaned');
    expect(resultBlock?.textContent || '').toContain('The fitted model was reported');
  });

  test('same-component report hosts stay inside their owning workspace root', () => {
    const reporting = global.Shared.statsReporting;
    const makeRoot = (tabId) => {
      const root = document.createElement('div');
      root.className = 'workspace-page';
      root.dataset.tabId = tabId;
      const target = document.createElement('div');
      target.id = 'rocStatsResults';
      root.appendChild(target);
      document.body.appendChild(root);
      return { root, target };
    };

    const a = makeRoot('tab-a');
    const hostA = reporting.ensureReportHost(a.target, {
      id: 'rocStatsReportHost',
      className: 'stats-report-host',
      attachToTarget: true,
      position: 'last'
    });
    const b = makeRoot('tab-b');
    const hostB = reporting.ensureReportHost(b.target, {
      id: 'rocStatsReportHost',
      className: 'stats-report-host',
      attachToTarget: true,
      position: 'last'
    });

    expect(hostA).toBeTruthy();
    expect(hostB).toBeTruthy();
    expect(hostB).not.toBe(hostA);
    expect(hostA.parentNode).toBe(a.target);
    expect(hostB.parentNode).toBe(b.target);
    expect(a.target.__statsReportHost).toBe(hostA);
    expect(b.target.__statsReportHost).toBe(hostB);
  });

  test('detached report-host lookup is scoped to the target workspace root', () => {
    const reporting = global.Shared.statsReporting;
    const makeRoot = (tabId) => {
      const root = document.createElement('div');
      root.className = 'workspace-page';
      root.dataset.tabId = tabId;
      const target = document.createElement('div');
      target.id = 'survivalStatsCox';
      const host = document.createElement('div');
      host.id = 'survivalStatsReportHost';
      host.className = 'stats-report-host';
      root.appendChild(target);
      root.appendChild(host);
      document.body.appendChild(root);
      return { root, target, host };
    };

    const a = makeRoot('tab-a');
    const b = makeRoot('tab-b');
    const resolved = reporting.ensureReportHost(b.target, {
      id: 'survivalStatsReportHost',
      className: 'stats-report-host',
      attachToTarget: false,
      position: 'last'
    });

    expect(resolved).toBe(b.host);
    expect(resolved).not.toBe(a.host);
    expect(b.target.__statsReportHost).toBe(b.host);
    expect(b.host.parentNode).toBe(b.root);
  });

});

describe('Shared stats reporting disclosure persistence', () => {
  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = '';
    global.Shared = {};
    require('../../js/shared/stats.js');
  });

  test('re-rendering a report preserves the open reporting disclosure state', () => {
    const target = document.createElement('div');
    document.body.appendChild(target);
    const reporting = global.Shared.statsReporting;

    reporting.appendReportPanel(target, {
      methodsText: 'Initial methods.',
      resultsText: 'Initial results.',
      analysisSpec: { component: 'surface', rows: 4 }
    }, { title: 'Reporting and reproducibility' });

    const firstPanel = target.querySelector('.stats-report-panel');
    firstPanel.open = true;
    firstPanel.dispatchEvent(new Event('toggle'));

    reporting.appendReportPanel(target, {
      methodsText: 'Updated methods.',
      resultsText: 'Updated results.',
      analysisSpec: { component: 'surface', rows: 8 }
    }, { title: 'Reporting and reproducibility' });

    const updatedPanel = target.querySelector('.stats-report-panel');
    expect(updatedPanel.open).toBe(true);
    expect(updatedPanel.textContent).toContain('Updated methods.');
    expect(updatedPanel.querySelector('.stats-report-panel__advanced')).toBeNull();
    expect(updatedPanel.textContent).not.toContain('Technical analysis record');
  });

  test('capture and restore retain reporting disclosure state', () => {
    const target = document.createElement('div');
    document.body.appendChild(target);
    const reporting = global.Shared.statsReporting;

    reporting.appendReportPanel(target, {
      methodsText: 'Methods.',
      resultsText: 'Results.',
      analysisSpec: { component: 'surface' }
    }, { title: 'Reporting and reproducibility' });

    const panel = target.querySelector('.stats-report-panel');
    panel.open = true;
    panel.dispatchEvent(new Event('toggle'));

    const saved = reporting.capturePanelModel(target);
    target.textContent = '';
    reporting.restorePanelModel(target, saved);

    expect(target.querySelector('.stats-report-panel')?.open).toBe(true);
    expect(target.querySelector('.stats-report-panel__advanced')).toBeNull();
  });

  test('panel restore can update the report registry without queuing a duplicate figure summary render', () => {
    const target = document.createElement('div');
    document.body.appendChild(target);
    const registerReportModel = jest.fn();
    global.Shared.statsFigureSummary = { registerReportModel };

    global.Shared.statsReporting.restorePanelModel(target, {
      resultsModel: null,
      reportModel: {
        kind: 'stats-report',
        methodsText: 'Methods.',
        resultsText: 'Results.',
        figureSummary: {
          kind: 'analysis',
          sections: [{ key: 'analysis', rows: [{ label: 'Result', value: 'Complete.' }] }]
        }
      }
    }, { scheduleFigureSummary: false });

    expect(registerReportModel).toHaveBeenCalledWith(expect.objectContaining({
      scheduleRender: false
    }));
  });

  test('calculation action distinguishes ready, current, invalidated and running results', () => {
    const button = document.createElement('button');
    const panel = document.createElement('div');
    const reporting = global.Shared.statsReporting;
    reporting.projectCalculationAction(button, { disabled: false, panel });
    expect(button.textContent).toBe('Calculate statistics');
    reporting.projectCalculationAction(button, { disabled: false, phase: 'current' });
    expect(button.textContent).toBe('Calculate statistics again');
    reporting.markPanelStale(panel);
    reporting.projectCalculationAction(button, { disabled: false, panel });
    expect(button.textContent).toBe('Calculate statistics');
    reporting.projectCalculationAction(button, { disabled: false, phase: 'invalidated' });
    expect(button.textContent).toBe('Recalculate statistics');
    reporting.projectCalculationAction(button, { phase: 'calculating' });
    expect(button.disabled).toBe(true);
    expect(button.textContent).toBe('Calculating…');
  });

  test('invalidation preserves a separately mounted report host identity but clears its contents', () => {
    const target = document.createElement('div');
    const host = document.createElement('div');
    target.appendChild(host);
    target.__statsReportHost = host;
    host.textContent = 'Previous report';
    target.prepend(document.createTextNode('Previous results'));
    global.Shared.statsReporting.markPanelStale(target);
    expect(target.firstElementChild).toBe(host);
    expect(target.textContent).toBe('');
    expect(host.textContent).toBe('');
  });

  test('invalidation clears previous results and excludes them from the saved model', () => {
    const target = document.createElement('div');
    document.body.appendChild(target);
    const reporting = global.Shared.statsReporting;
    target.innerHTML = '<section class="stats-table-card">Previous results</section>';
    reporting.appendReportPanel(target, {
      methodsText: 'Previous method.',
      resultsText: 'Previous report.'
    });
    reporting.markPanelStale(target);

    expect(target.getAttribute('data-stats-stale')).toBe('true');
    expect(target.textContent).toBe('');
    expect(target.querySelector('.stats-table-card, .stats-report-panel')).toBeNull();
    expect(reporting.capturePanelModel(target)).toEqual({ resultsModel: null, reportModel: null });
  });

  test('explicit result publication retains current status text and does not resurrect old results', () => {
    const target = document.createElement('div');
    const peer = document.createElement('div');
    const reporting = global.Shared.statsReporting;
    target.innerHTML = '<section class="stats-table-card">Old results</section>';
    peer.innerHTML = '<section class="stats-table-card">Peer results</section>';
    const peerBefore = reporting.capturePanelModel(peer);
    reporting.markPanelStale(target);
    target.innerHTML = '<p class="stats-table-lead">Analysis disabled.</p>';
    expect(reporting.capturePanelModel(target)).toEqual({ resultsModel: null, reportModel: null });
    const status = reporting.publishPanelModel(target);
    expect(status.resultsModel).toBeTruthy();
    expect(target.hasAttribute('data-stats-stale')).toBe(false);
    const reopened = document.createElement('div');
    reporting.restorePanelModel(reopened, status);
    expect(reopened.textContent).toBe('Analysis disabled.');
    expect(reopened.querySelector('.stats-table-card')).toBeNull();
    reporting.markPanelStale(target);
    const empty = reporting.publishPanelModel(target);
    expect(empty).toEqual({ resultsModel: null, reportModel: null });
    reporting.restorePanelModel(reopened, empty);
    expect(reopened.textContent).toBe('');
    expect(reporting.capturePanelModel(peer)).toEqual(peerBefore);
  });
});
