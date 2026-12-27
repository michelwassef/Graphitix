describe('workspace tab document-operation lock', () => {
  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = '<div id="tabs"></div>';
    window.Main = {};
    require('../../js/main/tabs/render.js');
    require('../../js/main/tabDrag.js');
  });

  afterEach(() => {
    delete window.Main;
  });

  test('rendered tabs are disabled and cannot activate while a document opens', () => {
    const tab = {
      id: 'workspace-1',
      title: 'Scatter',
      type: 'scatter',
      isWelcome: false,
      allowClose: true,
      isRenaming: false
    };
    const workspaceState = {
      tabs: [tab],
      activeTabId: tab.id,
      documentOperation: { active: true, token: 'open-1' }
    };
    const activateTab = jest.fn();
    const dom = { tabsList: document.getElementById('tabs') };
    const helpers = window.Main.tabs.createRenderHelpers({
      dom,
      previews: {},
      workspaceState,
      session: {
        generateUniqueTabTitle: title => title,
        markSessionDirty: jest.fn()
      },
      getTabById: id => id === tab.id ? tab : null,
      isInteractionLocked: () => workspaceState.documentOperation?.active === true,
      activateTab,
      applyTabDragClasses: jest.fn(),
      dragHandlers: {}
    });

    helpers.renderTabs();
    const button = dom.tabsList.querySelector('.workspace-tab');
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.draggable).toBe(false);
    button.click();
    expect(activateTab).not.toHaveBeenCalled();

    workspaceState.documentOperation = null;
    helpers.renderTabs();
    const enabledButton = dom.tabsList.querySelector('.workspace-tab');
    expect(enabledButton.disabled).toBe(false);
    enabledButton.click();
    expect(activateTab).not.toHaveBeenCalled();
  });

  test('clicking an inactive rendered tab still activates it', () => {
    const tabs = [
      { id: 'workspace-1', title: 'Scatter', type: 'scatter', isWelcome: false, allowClose: true, isRenaming: false },
      { id: 'workspace-2', title: 'Surface', type: 'surface', isWelcome: false, allowClose: true, isRenaming: false }
    ];
    const workspaceState = {
      tabs,
      activeTabId: tabs[0].id,
      documentOperation: null
    };
    const activateTab = jest.fn();
    const dom = { tabsList: document.getElementById('tabs') };
    const helpers = window.Main.tabs.createRenderHelpers({
      dom,
      previews: {},
      workspaceState,
      session: {
        generateUniqueTabTitle: title => title,
        markSessionDirty: jest.fn()
      },
      getTabById: id => tabs.find(tab => tab.id === id) || null,
      isInteractionLocked: () => false,
      activateTab,
      applyTabDragClasses: jest.fn(),
      dragHandlers: {}
    });

    helpers.renderTabs();
    const inactiveButton = dom.tabsList.querySelector('[data-tab-id="workspace-2"]');
    inactiveButton.click();

    expect(activateTab).toHaveBeenCalledTimes(1);
    expect(activateTab).toHaveBeenCalledWith('workspace-2');
  });

  test('a hidden Graph tab stays selectable by name and drops its preview marker', () => {
    require('../../js/main/previews.js');
    const hidden = {
      id: 'hidden-1', title: 'Hidden Graph', type: 'line', isWelcome: false, allowClose: true, isRenaming: false,
      previewMarkup: '<svg xmlns="http://www.w3.org/2000/svg"></svg>', uiState: { panelVisibility: { graph: false } }
    };
    const visible = {
      id: 'visible-1', title: 'Visible Graph', type: 'line', isWelcome: false, allowClose: true, isRenaming: false,
      previewMarkup: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    };
    const workspaceState = { tabs: [hidden, visible], activeTabId: visible.id, documentOperation: null };
    const activateTab = jest.fn();
    const dom = { tabsList: document.getElementById('tabs') };
    const helpers = window.Main.tabs.createRenderHelpers({
      dom,
      previews: window.Main.previews,
      workspaceState,
      session: {
        generateUniqueTabTitle: title => title,
        markSessionDirty: jest.fn()
      },
      getTabById: id => workspaceState.tabs.find(tab => tab.id === id) || null,
      isInteractionLocked: () => false,
      activateTab,
      applyTabDragClasses: jest.fn(),
      dragHandlers: {}
    });

    helpers.renderTabs();
    const hiddenButton = dom.tabsList.querySelector('[data-tab-id="hidden-1"]');
    const visibleButton = dom.tabsList.querySelector('[data-tab-id="visible-1"]');
    expect(hiddenButton.textContent).toContain('Hidden Graph');
    expect(hiddenButton.dataset.hasPreview).toBeUndefined();
    expect(visibleButton.dataset.hasPreview).toBe('true');
    hiddenButton.click();
    expect(activateTab).toHaveBeenCalledWith('hidden-1');
  });

  test('tab reordering is rejected at the mutation boundary', () => {
    const workspaceState = {
      tabs: [{ id: 'a' }, { id: 'b' }],
      documentOperation: { active: true, token: 'open-1' }
    };

    const result = window.Main.tabDrag.moveWorkspaceTab({ workspaceState }, 'a', 2);

    expect(result).toEqual(expect.objectContaining({
      moved: false,
      fromIndex: -1,
      toIndex: -1
    }));
    expect(workspaceState.tabs.map(tab => tab.id)).toEqual(['a', 'b']);
  });

  test('active selection is projected explicitly after the document lock clears', () => {
    const tabs = [
      { id: 'workspace-1', title: 'First', type: 'box', allowClose: true },
      { id: 'workspace-2', title: 'Restored active', type: 'box', allowClose: true },
      { id: 'workspace-3', title: 'Last', type: 'roc', allowClose: true }
    ];
    const workspaceState = {
      tabs,
      activeTabId: tabs[1].id,
      documentOperation: { active: true, token: 'open-2' }
    };
    const dom = { tabsList: document.getElementById('tabs') };
    const helpers = window.Main.tabs.createRenderHelpers({
      dom,
      previews: {},
      workspaceState,
      session: {
        generateUniqueTabTitle: title => title,
        markSessionDirty: jest.fn()
      },
      getTabById: id => tabs.find(tab => tab.id === id) || null,
      isInteractionLocked: () => workspaceState.documentOperation?.active === true,
      activateTab: jest.fn(),
      applyTabDragClasses: jest.fn(),
      dragHandlers: {}
    });

    helpers.renderTabs();
    workspaceState.documentOperation = null;
    helpers.renderTabs();

    const buttons = Array.from(dom.tabsList.querySelectorAll('.workspace-tab'));
    expect(buttons.map(button => button.classList.contains('is-active'))).toEqual([false, true, false]);
    expect(buttons.map(button => button.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false']);
  });
});
