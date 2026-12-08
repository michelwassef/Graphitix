describe('Close after Save uses captured owner revisions', () => {
  let tab;
  let save;
  let closeTab;
  let handlers;

  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = '<div id="prompt"></div><button id="save"></button><button id="discard"></button><button id="cancel"></button>';
    tab = { id: 'tab-a', type: 'box', userRevision: 4, userModified: true };
    const workspace = { tabs: [tab], activeTabId: tab.id, pendingClosePrompt: { tabId: tab.id } };
    save = jest.fn(async () => ({ status: 'saved', savedTabRevisions: [{ tabId: tab.id, userRevision: 4 }] }));
    closeTab = jest.fn();
    window.Main = { sessionActions: { handleSessionSaveClick: save }, tabs: { getSessionActionsContext: () => ({}) } };
    window.Shared = {};
    require('../../js/main/tabs/unsavedPrompt.js');
    handlers = window.Main.tabs.createUnsavedPromptHandlers({
      dom: { unsavedPrompt: document.getElementById('prompt'), unsavedSave: document.getElementById('save'),
        unsavedDiscard: document.getElementById('discard'), unsavedCancel: document.getElementById('cancel') },
      workspaceState: workspace,
      session: { persistActiveTabState: jest.fn() },
      getActiveTab: () => tab,
      getTabById: id => workspace.tabs.find(item => item.id === id),
      closeTab
    });
  });

  afterEach(() => {
    delete window.Main;
    delete window.Shared;
    document.body.replaceChildren();
  });

  test.each(['saved', 'downloaded'])('closes when the %s checkpoint includes the current owner revision', async status => {
    save.mockResolvedValue({ status, savedTabRevisions: [{ tabId: tab.id, userRevision: 4 }] });
    await handlers.handleUnsavedSave();
    expect(closeTab).toHaveBeenCalledWith(tab.id, expect.objectContaining({ force: true, skipPrompt: true }));
  });

  test('keeps an edit made while Save was pending open', async () => {
    save.mockImplementation(async () => {
      tab.userRevision = 5;
      return { status: 'saved', savedTabRevisions: [{ tabId: tab.id, userRevision: 4 }] };
    });
    await handlers.handleUnsavedSave();
    expect(closeTab).not.toHaveBeenCalled();
    expect(tab.userModified).toBe(true);
  });

  test('does not close after a verified disk write with unreconciled source ownership', async () => {
    save.mockResolvedValue({ status: 'saved', safeToClose: false, savedTabRevisions: [{ tabId: tab.id, userRevision: 4 }] });
    await handlers.handleUnsavedSave();
    expect(closeTab).not.toHaveBeenCalled();
  });

  test('does not close an owner absent from the saved checkpoint', async () => {
    save.mockResolvedValue({ status: 'saved', savedTabRevisions: [{ tabId: 'sibling', userRevision: 4 }] });
    await handlers.handleUnsavedSave();
    expect(closeTab).not.toHaveBeenCalled();
  });
});
