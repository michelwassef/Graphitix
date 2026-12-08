describe('linked workspace tab presentation', () => {
  const tab = (id, groupId = null) => Object.freeze({
    id, title: id, type: 'box', linkGroupId: groupId,
    datasetId: groupId && 'dataset-' + groupId
  });

  function setup(tabs) {
    jest.resetModules();
    document.body.innerHTML = '<div><div id="workspaceTabsList"></div></div>';
    window.Main = {};
    require('../../js/main/tabs/render.js');
    const workspaceState = { tabs: Object.freeze(tabs), activeTabId: tabs[0].id };
    const markSessionDirty = jest.fn();
    const tabsList = document.getElementById('workspaceTabsList');
    const { renderTabs } = window.Main.tabs.createRenderHelpers({
      dom: { tabsList }, workspaceState, session: { markSessionDirty },
      getTabById: id => workspaceState.tabs.find(item => item.id === id)
    });
    const button = id => tabsList.querySelector('[data-tab-id="' + id + '"]');
    const colors = () => Array.from(tabsList.children, node => node.dataset.linkGroupColor || null);
    renderTabs();
    return { workspaceState, markSessionDirty, renderTabs, button, colors };
  }

  afterEach(() => {
    delete window.Main;
  });

  test('projects group membership once from ordered identities, without modifying frozen owners', () => {
    const { workspaceState, markSessionDirty, renderTabs, button, colors } = setup([
      Object.freeze({ id: 'welcome', isWelcome: true }),
      tab('a1', 'a'), tab('a2', 'a'), tab('b1', 'b'), tab('b2', 'b'),
      tab('single', 'c'), tab('independent'), tab('d1', 'd'), tab('d2', 'd')
    ]);
    const expected = [null, 'sage', 'sage', 'blue', 'blue', null, null, 'sand', 'sand'];
    expect(colors()).toEqual(expected);
    expect(button('a2').classList.contains('is-linked-group-end')).toBe(true);
    expect(button('b2').classList.contains('is-linked-group-end')).toBe(false);
    expect(button('single').classList.contains('is-data-linked')).toBe(false);
    expect(button('single').hasAttribute('title')).toBe(false);
    expect(button('single').querySelector('.workspace-tab__label').title).toBe('Double-click or press F2 to rename this tab');
    expect(button('a1').title).toBe('Linked data, group 1. Graph settings are independent.');
    expect(button('a1').querySelector('.workspace-tab__label').title)
      .toBe('Linked data, group 1. Graph settings are independent. Double-click or press F2 to rename this tab');
    expect(button('a1').getAttribute('aria-label')).toBe('a1, linked data, group 1');
    expect(button('b1').getAttribute('aria-label')).toBe('b1, linked data, group 2');
    workspaceState.activeTabId = 'b2';
    renderTabs();
    expect(colors()).toEqual(expected);
    expect(button('b2').getAttribute('aria-selected')).toBe('true');
    expect(markSessionDirty).not.toHaveBeenCalled();
  });

  test('recomputes after linking, unlinking, group reordering and replacement with restored owners', () => {
    const a1 = tab('a1', 'a'), a2 = tab('a2', 'a');
    const b1 = tab('b1', 'b'), b2 = tab('b2', 'b');
    const { workspaceState, renderTabs, colors, button } = setup([a1, b1, b2]);
    expect(colors()).toEqual([null, 'sage', 'sage']);
    workspaceState.tabs = Object.freeze([a1, a2, b1, b2]);
    renderTabs();
    expect(colors()).toEqual(['sage', 'sage', 'blue', 'blue']);
    const duplicate = tab('a3', 'a');
    const renamed = Object.freeze({ ...a1, title: 'Renamed' });
    workspaceState.tabs = Object.freeze([renamed, a2, duplicate, b1, b2]);
    renderTabs();
    expect(colors()).toEqual(['sage', 'sage', 'sage', 'blue', 'blue']);
    workspaceState.tabs = Object.freeze([b1, b2, a1, a2]);
    renderTabs();
    expect(colors()).toEqual(['sage', 'sage', 'blue', 'blue']);
    expect(button('a1').dataset.linkGroupColor).toBe('blue');
    workspaceState.tabs = Object.freeze([b1, b2, a1, tab('a2')]);
    renderTabs();
    expect(colors()).toEqual(['sage', 'sage', null, null]);
    expect(button('a1').classList.contains('is-data-linked')).toBe(false);
    workspaceState.tabs = Object.freeze(workspaceState.tabs.map(owner => Object.freeze({ ...owner })));
    renderTabs();
    expect(colors()).toEqual(['sage', 'sage', null, null]);
  });

  test('wraps the palette without assigning adjacent groups the same color', () => {
    const { colors } = setup(Array.from({ length: 10 }, (_, index) => [
      tab(index + '-1', 'group-' + index), tab(index + '-2', 'group-' + index)
    ]).flat());
    const palette = colors().filter((_, index) => index % 2 === 0);
    expect(new Set(palette.slice(0, 8)).size).toBe(8);
    expect(palette.slice(8)).toEqual(palette.slice(0, 2));
    expect(palette.every((color, index) => index === 0 || color !== palette[index - 1])).toBe(true);
  });
});
