'use strict';
require('../../js/shared/workspaceToolbar.js');

const toolbarKeyCounter = { count: 0 };
let mountedContainers = [];
let previousMain;
let previousComponentLayout;
let previousWorkspaceTabs;

function mountToolbar(sections) {
  const key = `panel-visibility-${++toolbarKeyCounter.count}`;
  const container = document.createElement('div');
  container.className = 'workspace-page__topbar';
  container.dataset.toolbar = key;
  container.innerHTML = '<div data-toolbar-root></div>';
  document.body.appendChild(container);
  mountedContainers.push(container);
  window.Shared.workspaceToolbar.register(key, { sections });
  window.Shared.workspaceToolbar.renderForElement(container);
  return container;
}

beforeEach(() => {
  previousMain = window.Main;
  previousComponentLayout = window.Shared.componentLayout;
  previousWorkspaceTabs = window.Shared.workspaceTabs;
  window.Main = {
    session: {
      getActiveTab: () => null,
      readPanelVisibility: tab => tab?.visibility || { graph: true, statistics: true }
    }
  };
  window.Shared.componentLayout = {
    getPanelVisibility: tab => ({ statisticsAvailable: tab?.statisticsAvailable !== false })
  };
});

afterEach(() => {
  mountedContainers.forEach(container => {
    const toolbar = container.querySelector('.workspace-toolbar');
    if (toolbar) window.Shared.toolbarOverflow.detach(toolbar);
    container.remove();
  });
  mountedContainers = [];
  window.Main = previousMain;
  window.Shared.componentLayout = previousComponentLayout;
  window.Shared.workspaceTabs = previousWorkspaceTabs;
});

test('visibility toggles render pressed and sync state, action titles and availability', () => {
  const container = mountToolbar([{
    type: 'buttons', caption: 'Display', buttons: [
      { label: 'Graph', icon: 'graph', pressed: true,
        dataset: { panelVisibilityToggle: 'graph' } },
      { label: 'Statistics', icon: 'statistics', pressed: true,
        dataset: { panelVisibilityToggle: 'statistics' } }
    ]
  }]);
  const graph = container.querySelector('[data-panel-visibility-toggle="graph"]');
  const statistics = container.querySelector('[data-panel-visibility-toggle="statistics"]');
  expect(graph.getAttribute('aria-pressed')).toBe('true');
  expect(statistics.getAttribute('aria-pressed')).toBe('true');

  const tab = { id: 'tab-a', type: 'box', visibility: { graph: false, statistics: true } };
  expect(window.Shared.workspaceToolbar.syncPanelVisibilityControls(
    container.querySelector('.workspace-toolbar'), tab)).toBe(2);
  expect(graph.getAttribute('aria-pressed')).toBe('false');
  expect(graph.title).toBe('Show graph');
  expect(graph.dataset.tooltip).toBe('Show graph');
  expect(graph.disabled).toBe(false);
  expect(statistics.getAttribute('aria-pressed')).toBe('true');
  expect(statistics.title).toBe('Hide statistics');
  expect(statistics.disabled).toBe(false);

  tab.visibility = { graph: true, statistics: true };
  tab.statisticsAvailable = false;
  expect(window.Shared.workspaceToolbar.syncPanelVisibilityControls(
    container.querySelector('.workspace-toolbar'), tab)).toBe(2);
  expect(statistics.disabled).toBe(true);
  expect(statistics.title).toBe('Statistics are unavailable for this summary layout.');
  expect(statistics.dataset.tooltip).toBe(statistics.title);
  expect(statistics.getAttribute('aria-pressed')).toBe('true');
});

test('refresh finds the mounted owner toolbar and skips welcome owners', () => {
  const container = mountToolbar([{
    type: 'buttons', caption: 'Display', buttons: [
      { label: 'Graph', icon: 'graph', pressed: true,
        dataset: { panelVisibilityToggle: 'graph' } }
    ]
  }]);
  const tab = { id: 'tab-b', type: 'box', visibility: { graph: false, statistics: true } };
  window.Shared.workspaceTabs = {
    getMountedRoot: owner => owner === tab ? container : null
  };
  expect(window.Shared.workspaceToolbar.refreshPanelVisibility(tab)).toBe(true);
  expect(container.querySelector('[data-panel-visibility-toggle="graph"]')
    .getAttribute('aria-pressed')).toBe('false');
  expect(window.Shared.workspaceToolbar.refreshPanelVisibility(
    { id: 'welcome', isWelcome: true })).toBe(false);
});
