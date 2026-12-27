describe('shared graph frame publication', () => {
  const NS = 'http://www.w3.org/2000/svg';

  beforeEach(() => {
    jest.resetModules();
    delete window.Shared;
    document.body.innerHTML = '';
    require('../../js/shared/dom.js');
  });

  test('keeps the committed frame visible until the replacement commits', () => {
    const container = document.createElement('div');
    const previous = document.createElementNS(NS, 'svg');
    const replacement = document.createElementNS(NS, 'svg');
    previous.id = 'graphSvg';
    container.appendChild(previous);

    const publication = window.Shared.framePublication.stage({
      container,
      frame: replacement,
      publishedId: 'graphSvg',
      component: 'test',
      tabId: 'tab-a',
      canCommit: () => true
    });

    expect(container.querySelector('#graphSvg')).toBe(previous);
    expect(replacement.dataset.graphFramePublication).toBe('staged');
    expect(replacement.dataset.graphFrameOwnerTabId).toBe('tab-a');
    expect(replacement.style.visibility).toBe('hidden');
    expect(window.Shared.framePublication.hasStaged({ component: 'test', tabId: 'tab-a', root: container })).toBe(true);
    expect(window.Shared.framePublication.getStagedCount({ component: 'test', tabId: 'tab-a' })).toBe(1);
    expect(publication.commit()).toBe(true);
    expect(window.Shared.framePublication.hasStaged({ component: 'test', tabId: 'tab-a', root: container })).toBe(false);
    expect(container.querySelector('#graphSvg')).toBe(replacement);
    expect(previous.parentNode).toBeNull();
    expect(replacement.dataset.graphFramePublication).toBe('committed');
    expect(replacement.style.visibility).toBe('');
  });

  test('hidden Graph staging keeps the live frame and discards the replacement after commit', () => {
    const markHidden = jest.fn();
    window.Shared.componentLifecycle = {
      isGraphHidden: (component, meta) => component === 'test' && meta?.tabId === 'hidden-tab',
      markOwnerDrawGraphHidden: markHidden
    };
    const container = document.createElement('div');
    const previous = document.createElementNS(NS, 'svg');
    const replacement = document.createElementNS(NS, 'svg');
    previous.id = 'graphSvg';
    previous.appendChild(document.createElementNS(NS, 'path'));
    container.appendChild(previous);
    const before = container.innerHTML;

    const publication = window.Shared.framePublication.stage({
      container,
      frame: replacement,
      publishedId: 'graphSvg',
      component: 'test',
      tabId: 'hidden-tab',
      canCommit: () => true
    });

    expect(replacement.dataset.graphFramePublication).toBe('suppressed');
    expect(replacement.style.visibility).toBe('hidden');
    expect(markHidden).toHaveBeenCalledWith('test', 'hidden-tab');
    expect(window.Shared.framePublication.hasStaged({ component: 'test', tabId: 'hidden-tab', root: container })).toBe(true);
    expect(window.Shared.framePublication.getStagedCount({ component: 'test', tabId: 'hidden-tab' })).toBe(1);
    expect(container.querySelector('#graphSvg')).toBe(previous);
    replacement.appendChild(document.createElementNS(NS, 'rect'));
    expect(publication.commit()).toBe(true);
    expect(publication.state).toBe('committed');
    expect(publication.cleanup()).toBe(true);
    expect(container.childNodes).toHaveLength(1);
    expect(container.innerHTML).toBe(before);
    expect(replacement.parentNode).toBeNull();
    expect(window.Shared.framePublication.hasStaged({ root: container })).toBe(false);
    expect(window.Shared.framePublication.getStagedCount({ component: 'test', tabId: 'hidden-tab' })).toBe(0);
  });

  test('hiding Graph after staging refuses the pending frame and marks its draw hidden', () => {
    let graphHidden = false;
    const markHidden = jest.fn();
    window.Shared.componentLifecycle = {
      isGraphHidden: (component, meta) => component === 'test' && meta?.tabId === 'pending-hidden-tab' && graphHidden,
      markOwnerDrawGraphHidden: markHidden
    };
    const container = document.createElement('div');
    const previous = document.createElementNS(NS, 'svg');
    const replacement = document.createElementNS(NS, 'svg');
    previous.id = 'graphSvg';
    previous.appendChild(document.createElementNS(NS, 'path'));
    container.appendChild(previous);
    const before = container.innerHTML;

    const publication = window.Shared.framePublication.stage({
      container,
      frame: replacement,
      publishedId: 'graphSvg',
      component: 'test',
      tabId: 'pending-hidden-tab',
      canCommit: () => true
    });
    graphHidden = true;

    expect(publication.commit()).toBe(false);
    expect(markHidden).toHaveBeenCalledWith('test', 'pending-hidden-tab');
    expect(container.querySelector('#graphSvg')).toBe(previous);
    expect(publication.cleanup()).toBe(true);
    expect(container.innerHTML).toBe(before);
  });

  test('plot notices do not mutate a hidden Graph panel', () => {
    const page = document.createElement('div');
    const graphPanel = document.createElement('div');
    const plot = document.createElement('div');
    plot.innerHTML = '<svg><path d="M0 0L1 1"/></svg>';
    graphPanel.setAttribute('data-workspace-graph-hidden', '');
    graphPanel.appendChild(plot);
    page.appendChild(graphPanel);
    document.body.appendChild(page);
    const before = plot.innerHTML;
    expect(window.Shared.renderPlotNotice(plot, 'Hidden notice', { show: true })).toBeNull();
    expect(plot.innerHTML).toBe(before);
    graphPanel.removeAttribute('data-workspace-graph-hidden');
    const notice = window.Shared.renderPlotNotice(plot, 'Visible notice', { show: true });
    expect(notice).not.toBeNull();
    expect(plot.querySelector('[data-plot-notice="1"]')?.textContent).toBe('Visible notice');
  });

  test('rejects stale publication and discards only the staged frame', () => {
    const container = document.createElement('div');
    const previous = document.createElementNS(NS, 'svg');
    const replacement = document.createElementNS(NS, 'svg');
    previous.id = 'graphSvg';
    container.appendChild(previous);

    const publication = window.Shared.framePublication.stage({
      container,
      frame: replacement,
      publishedId: 'graphSvg',
      canCommit: () => false
    });

    expect(publication.commit()).toBe(false);
    expect(window.Shared.framePublication.hasStaged({ root: container })).toBe(true);
    expect(publication.cleanup()).toBe(true);
    expect(publication.state).toBe('discarded');
    expect(window.Shared.framePublication.hasStaged({ root: container })).toBe(false);
    expect(container.childNodes).toHaveLength(1);
    expect(container.querySelector('#graphSvg')).toBe(previous);
    expect(replacement.parentNode).toBeNull();
  });

  test('admits a prepared frame operation only after the stage owner guard', () => {
    const container = document.createElement('div');
    const previous = document.createElementNS(NS, 'svg');
    const replacement = document.createElementNS(NS, 'svg');
    previous.id = 'graphSvg';
    container.appendChild(previous);
    let current = false;
    const admit = jest.fn(() => false);
    const publication = window.Shared.framePublication.stage({
      container, frame: replacement, publishedId: 'graphSvg', canCommit: () => current
    });
    expect(publication.commit({ admit })).toBe(false);
    expect(admit).not.toHaveBeenCalled();
    current = true;
    expect(publication.commit({ admit })).toBe(false);
    expect(admit).toHaveBeenCalledTimes(1);
    expect(container.querySelector('#graphSvg')).toBe(previous);
    expect(publication.state).toBe('staged');
    admit.mockImplementation(() => {
      expect(container.querySelector('#graphSvg')).toBe(previous);
      return true;
    });
    expect(publication.commit({ admit })).toBe(true);
    expect(container.querySelector('#graphSvg')).toBe(replacement);
    expect(publication.commit({ admit })).toBe(false);
    expect(admit).toHaveBeenCalledTimes(2);
  });

  test('publishes a nested SVG without changing its wrapper layout styles', () => {
    const container = document.createElement('div');
    const wrapper = document.createElement('div');
    const svg = document.createElementNS(NS, 'svg');
    wrapper.style.display = 'flex';
    wrapper.style.pointerEvents = 'all';
    wrapper.appendChild(svg);

    const publication = window.Shared.framePublication.stage({
      container,
      frame: wrapper,
      publishedNode: svg,
      publishedId: 'graphSvg',
      canCommit: () => true
    });

    expect(publication.commit()).toBe(true);
    expect(svg.id).toBe('graphSvg');
    expect(wrapper.style.display).toBe('flex');
    expect(wrapper.style.pointerEvents).toBe('all');
    expect(wrapper.style.position).toBe('');
  });

  test('carries the visible statistical summary across an atomic frame replacement', () => {
    const container = document.createElement('div');
    const previous = document.createElementNS(NS, 'svg');
    const previousSummary = document.createElementNS(NS, 'g');
    const replacement = document.createElementNS(NS, 'svg');
    previous.id = 'graphSvg';
    previousSummary.setAttribute('data-stats-figure-summary', '1');
    previousSummary.setAttribute('data-stats-summary-tab-id', 'tab-a');
    previousSummary.dataset.statsSummaryReserveBottom = '80';
    previous.dataset.statsFigureSummaryReserveBottom = '80';
    previous.dataset.statsFigureSummaryBaseViewBoxHeight = '300';
    previous.dataset.statsFigureSummaryRenderedScaleY = '1.25';
    previous.appendChild(previousSummary);
    container.appendChild(previous);

    const publication = window.Shared.framePublication.stage({
      container,
      frame: replacement,
      publishedId: 'graphSvg',
      component: 'test',
      tabId: 'tab-a',
      canCommit: () => true
    });

    const carriedSummary = replacement.querySelector('g[data-stats-figure-summary="1"]');
    expect(carriedSummary).not.toBeNull();
    expect(carriedSummary).not.toBe(previousSummary);
    expect(replacement.dataset.statsFigureSummaryCarried).toBe('1');
    expect(replacement.dataset.statsFigureSummaryCarryReserveBottom).toBe('80');
    expect(replacement.dataset.statsFigureSummaryReserveBottom).toBe('80');
    expect(replacement.dataset.statsFigureSummaryBaseViewBoxHeight).toBe('300');
    expect(replacement.dataset.statsFigureSummaryRenderedScaleY).toBe('1.25');
    expect(previous.querySelector('g[data-stats-figure-summary="1"]')).toBe(previousSummary);
    expect(publication.commit()).toBe(true);
    expect(replacement.querySelector('g[data-stats-figure-summary="1"]')).toBe(carriedSummary);
  });

  test('does not carry a summary owned by another tab', () => {
    const container = document.createElement('div');
    const previous = document.createElementNS(NS, 'svg');
    const replacement = document.createElementNS(NS, 'svg');
    const summary = document.createElementNS(NS, 'g');
    summary.setAttribute('data-stats-figure-summary', '1');
    summary.setAttribute('data-stats-summary-tab-id', 'tab-b');
    previous.appendChild(summary);
    container.appendChild(previous);

    const publication = window.Shared.framePublication.stage({
      container,
      frame: replacement,
      component: 'test',
      tabId: 'tab-a',
      canCommit: () => true
    });

    expect(replacement.querySelector('g[data-stats-figure-summary="1"]')).toBeNull();
    expect(replacement.dataset.statsFigureSummaryCarried).toBeUndefined();
    expect(publication.commit()).toBe(true);
  });

  test('captures and restores the complete SVG root publication state', () => {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 400 280');
    svg.setAttribute('data-heatmap-render-complete', 'true');
    svg.setAttribute('data-graph-content-base-height', '280');
    svg.setAttribute('data-stats-figure-summary-reserve-bottom', '72');
    svg.style.display = 'block';

    const snapshot = window.Shared.graphViewport.captureSvgRootState(svg, {
      attributes: ['viewBox', 'data-heatmap-render-complete'],
      styles: ['display']
    });

    svg.setAttribute('viewBox', '0 0 400 500');
    svg.setAttribute('data-graph-content-base-height', '500');
    svg.setAttribute('data-stale-owner-state', 'true');
    svg.style.display = 'none';

    expect(window.Shared.graphViewport.restoreSvgRootState(svg, snapshot, {
      attributes: ['viewBox', 'data-heatmap-render-complete'],
      styles: ['display']
    })).toBe(true);
    expect(svg.getAttribute('viewBox')).toBe('0 0 400 280');
    expect(svg.getAttribute('data-heatmap-render-complete')).toBe('true');
    expect(svg.getAttribute('data-graph-content-base-height')).toBe('280');
    expect(svg.getAttribute('data-stats-figure-summary-reserve-bottom')).toBe('72');
    expect(svg.hasAttribute('data-stale-owner-state')).toBe(false);
    expect(svg.style.display).toBe('block');
  });
});
