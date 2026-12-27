const { createSessionActionsSaveTestContext } = require('../../test-support/sessionActionsSaveSuite');

describe('sessionActions — UI save and load actions', () => {
  const { installSessionActions, createContext } = createSessionActionsSaveTestContext();

  test('first Save uses Save As when the document has no file target', async () => {
    const sessionActions = installSessionActions();
    window.Shared.fileIO.saveGraphFile = jest.fn().mockResolvedValue({
      status: 'saved',
      via: 'existingHandle',
      fileName: 'workspace.graph'
    });
    window.Shared.fileIO.saveGraphFileAs = jest.fn(async options => {
      await options.getPayload();
      return { status: 'saved', via: 'picker', fileName: 'workspace.graph' };
    });
    const context = createContext({
      workspaceState: {
        ...createContext().workspaceState,
        sessionFileHandle: null,
        sessionFileScope: null
      }
    });

    const result = await sessionActions.handleSessionSaveClick(context, {
      reason: 'toolbar-save'
    });

    expect(window.Shared.fileIO.saveGraphFileAs).toHaveBeenCalledTimes(1);
    expect(window.Shared.fileIO.saveGraphFile).not.toHaveBeenCalled();
    expect(result.status).toBe('saved');
  });

  test('download fallback keeps a new document on the new-file Save path', async () => {
    const sessionActions = installSessionActions();
    const context = createContext({
      workspaceState: {
        ...createContext().workspaceState,
        sessionFileHandle: null,
        sessionFileName: '',
        sessionFilePath: '',
        sessionFileScope: null,
        sessionFileTabId: null,
        sessionFileTargetKind: 'new'
      }
    });
    window.Shared.fileIO.saveGraphFile = jest.fn();
    window.Shared.fileIO.saveGraphFileAs = jest.fn(async options => {
      await options.getPayload();
      return { status: 'downloaded', via: 'download', fileName: 'workspace.graph' };
    });

    const firstSave = await sessionActions.handleSessionSaveClick(context, { reason: 'toolbar-save' });
    const secondSave = await sessionActions.handleSessionSaveClick(context, { reason: 'toolbar-save' });

    expect(firstSave.status).toBe('downloaded');
    expect(secondSave.status).toBe('downloaded');
    expect(window.Shared.fileIO.saveGraphFile).not.toHaveBeenCalled();
    expect(window.Shared.fileIO.saveGraphFileAs).toHaveBeenCalledTimes(2);
    expect(context.workspaceState.sessionFileTargetKind).toBe('new');
    expect(context.workspaceState.sessionFileHandle).toBeNull();
  });

  test('downloaded explicit Save As retires the prior target before later Save', async () => {
    const sessionActions = installSessionActions();
    const originalHandle = { name: 'original.graph' };
    const context = createContext({
      workspaceState: {
        ...createContext().workspaceState,
        sessionFileHandle: originalHandle,
        sessionFileName: 'original.graph',
        sessionFileScope: 'workspace',
        sessionFileTargetKind: 'existing'
      }
    });
    window.Shared.fileIO.saveGraphFile = jest.fn();
    window.Shared.fileIO.saveGraphFileAs = jest.fn(async options => {
      await options.getPayload();
      return { status: 'downloaded', via: 'download', fileName: 'copy.graph' };
    });

    const saveAsResult = await sessionActions.handleSessionSaveClick(context, {
      reason: 'toolbar-save-as',
      forcePicker: true
    });
    const saveResult = await sessionActions.handleSessionSaveClick(context, { reason: 'toolbar-save' });

    expect(saveAsResult.status).toBe('downloaded');
    expect(saveResult.status).toBe('downloaded');
    expect(window.Shared.fileIO.saveGraphFile).not.toHaveBeenCalled();
    expect(window.Shared.fileIO.saveGraphFileAs).toHaveBeenCalledTimes(2);
    expect(context.workspaceState.sessionFileHandle).toBeNull();
    expect(context.workspaceState.sessionFileTargetKind).toBe('new');
  });

  test('toolbar Save preserves the existing tab-scoped file target', async () => {
    const sessionActions = installSessionActions();
    const existingHandle = { name: 'existing.graph' };
    window.Shared.fileIO.saveGraphFile = jest.fn(async options => {
      await options.getPayload();
      return {
        status: 'saved',
        via: 'existingHandle',
        fileName: 'existing.graph'
      };
    });
    window.Shared.fileIO.saveGraphFileAs = jest.fn(async options => {
      await options.getPayload();
      return { status: 'saved', via: 'picker', fileName: 'renamed.graph' };
    });
    const baseContext = createContext({
      workspaceState: {
        ...createContext().workspaceState,
        sessionFileHandle: existingHandle,
        sessionFileScope: 'tab',
        sessionFileName: 'existing.graph'
      }
    });

    const saveResult = await sessionActions.handleSessionSaveClick(baseContext, {
      reason: 'toolbar-save'
    });
    expect(window.Shared.fileIO.saveGraphFile).toHaveBeenCalledTimes(1);
    expect(window.Shared.fileIO.saveGraphFileAs).not.toHaveBeenCalled();
    expect(saveResult.status).toBe('saved');
    expect(baseContext.session.markTabCoverageSaved).toHaveBeenCalledTimes(1);
    expect(baseContext.session.clearSessionDirty).not.toHaveBeenCalled();

    const saveAsResult = await sessionActions.handleSessionSaveClick(baseContext, {
      reason: 'toolbar-save-as',
      forcePicker: true
    });
    expect(window.Shared.fileIO.saveGraphFileAs).toHaveBeenCalledTimes(1);
    expect(saveAsResult.status).toBe('saved');
  });

  test('linked Prism Save routes through the format choice for the initiating tab', async () => {
    const sessionActions = installSessionActions();
    const context = createContext();
    const linkedTab = {
      ...context.workspaceState.tabs[0],
      prismBinding: { sourceId: 'source-b', dataSheetId: 'sheet-b' },
      userModified: true
    };
    const siblingTab = {
      ...context.workspaceState.tabs[0],
      id: 'tab-2',
      title: 'Sibling graph',
      prismBinding: { sourceId: 'source-b', dataSheetId: 'sheet-c' },
      userModified: false
    };
    context.workspaceState.tabs = [linkedTab, siblingTab];
    context.workspaceState.sourceDocuments = [{
      sourceId: 'source-b',
      originalName: 'source.prism'
    }];
    context.session.getActiveTab.mockReturnValue(linkedTab);
    const promptOptions = [];
    window.Main.saveFormatPrompt = {
      request: jest.fn(options => {
        promptOptions.push(options);
        return Promise.resolve({ status: 'cancelled' });
      })
    };
    window.Main.prismDocuments = {
      getSaveAvailability: jest.fn(() => ({ available: false, reason: 'writer-not-certified' }))
    };
    window.Shared.fileIO.saveGraphFile = jest.fn();
    window.Shared.fileIO.saveGraphFileAs = jest.fn();

    const result = await sessionActions.handleSessionSaveClick(context, { reason: 'toolbar-save' });

    expect(result).toEqual({ status: 'cancelled' });
    expect(window.Main.saveFormatPrompt.request).toHaveBeenCalledTimes(1);
    expect(promptOptions[0]).toMatchObject({
      sourceName: 'source.prism',
      prismAvailable: false,
      nativeScopeLabel: 'Workspace',
      linkedTabs: [
        { title: 'XY Plots', modified: true },
        { title: 'Sibling graph', modified: false }
      ]
    });
    expect(promptOptions[0].onPrism).toBeNull();
    expect(window.Shared.fileIO.saveGraphFile).not.toHaveBeenCalled();
    expect(window.Shared.fileIO.saveGraphFileAs).not.toHaveBeenCalled();
  });

  test('checks Prism write support before opening a blocked save choice', async () => {
    const sessionActions = installSessionActions();
    const context = createContext();
    const linkedTab = {
      ...context.workspaceState.tabs[0],
      prismBinding: { sourceId: 'source-preflight', dataSheetId: 'sheet-preflight' },
      userModified: true
    };
    context.workspaceState.tabs = [linkedTab];
    context.workspaceState.sourceDocuments = [{
      sourceId: 'source-preflight', originalName: 'source.prism', sourceGeneration: 1
    }];
    context.session.getActiveTab.mockReturnValue(linkedTab);
    const order = [];
    let promptOptions;
    window.Main.saveFormatPrompt = {
      request: jest.fn(options => {
        order.push('prompt');
        promptOptions = options;
        return Promise.resolve({ status: 'cancelled' });
      })
    };
    window.Main.prismDocuments = {
      getSaveAvailability: jest.fn(() => ({ available: true, sourceName: 'source.prism' })),
      preflightSaveToPrism: jest.fn(async () => {
        order.push('preflight');
        return { status: 'blocked', result: {
          status: 'blocked', reason: 'Prism graph type changes are unsupported.',
          changes: [{ paths: ['/payload/config/graphType'] }]
        } };
      }),
      saveToPrism: jest.fn()
    };

    const result = await sessionActions.handleSessionSaveClick(context, { reason: 'toolbar-save' });

    expect(result).toEqual({ status: 'cancelled' });
    expect(order).toEqual(['preflight', 'prompt']);
    expect(promptOptions).toMatchObject({
      prismAvailable: false,
      blockedReason: 'Prism graph type changes are unsupported.',
      blockedResult: { status: 'blocked', changes: [{ paths: ['/payload/config/graphType'] }] },
      onPrism: null
    });
    expect(window.Main.prismDocuments.saveToPrism).not.toHaveBeenCalled();
  });

  test('passes the preflight snapshot into the selected Prism save', async () => {
    const sessionActions = installSessionActions();
    const context = createContext();
    const linkedTab = {
      ...context.workspaceState.tabs[0],
      prismBinding: { sourceId: 'source-prepared', dataSheetId: 'sheet-prepared' }
    };
    context.workspaceState.tabs = [linkedTab];
    context.workspaceState.sourceDocuments = [{
      sourceId: 'source-prepared', originalName: 'source.prism', sourceGeneration: 1
    }];
    context.session.getActiveTab.mockReturnValue(linkedTab);
    const preparedSave = { prepared: true };
    window.Main.prismDocuments = {
      getSaveAvailability: jest.fn(() => ({ available: true, sourceName: 'source.prism' })),
      preflightSaveToPrism: jest.fn(async () => ({ status: 'ready', prepared: preparedSave })),
      saveToPrism: jest.fn(async () => ({ status: 'saved' }))
    };
    window.Main.saveFormatPrompt = {
      request: jest.fn(async options => options.onPrism())
    };

    const result = await sessionActions.handleSessionSaveClick(context, { reason: 'toolbar-save' });

    expect(result).toEqual({ status: 'saved' });
    expect(window.Main.prismDocuments.saveToPrism).toHaveBeenCalledWith(context,
      expect.objectContaining({ preparedSave }));
  });

  test.each(['workspace-replaced', 'source-rebound', 'destination-changed', 'tab-added'])(
    'a pending Prism format choice cannot save after %s', async change => {
      const sessionActions = installSessionActions();
      const context = createContext();
      const tab = context.workspaceState.tabs[0];
      tab.prismBinding = { sourceId: 'source-a' };
      context.workspaceState.sourceDocuments = [{ sourceId: 'source-a', sourceGeneration: 1 }];
      let choice;
      let finishChoice;
      window.Main.saveFormatPrompt = { request: jest.fn(options => {
        choice = options;
        return new Promise(resolve => { finishChoice = resolve; });
      }) };
      const nativeSave = jest.spyOn(sessionActions, 'saveWorkspaceArchiveWithScope');
      const pending = sessionActions.handleSessionSaveClick(context);

      if (change === 'workspace-replaced') context.workspaceState.tabs = [{ ...tab }];
      if (change === 'source-rebound') tab.prismBinding = { sourceId: 'source-b' };
      if (change === 'destination-changed') context.workspaceState.sessionFileHandle = { name: 'other.graph' };
      if (change === 'tab-added') context.workspaceState.tabs.push({ ...tab, id: 'tab-2' });
      finishChoice(await choice.onNative());

      await expect(pending).resolves.toMatchObject({ status: 'cancelled', reason: 'save-choice-owner-changed' });
      expect(nativeSave).not.toHaveBeenCalled();
    }
  );

  test('Save As remains a native Graphitix save for a linked Prism tab', async () => {
    const sessionActions = installSessionActions();
    const context = createContext();
    context.workspaceState.tabs[0].prismBinding = { sourceId: 'source-a' };
    window.Main.saveFormatPrompt = { request: jest.fn() };
    window.Main.prismDocuments = { getSaveAvailability: jest.fn() };
    window.Shared.fileIO.saveGraphFileAs = jest.fn(async options => {
      await options.getPayload();
      return { status: 'saved', via: 'picker', fileName: 'copy.graph' };
    });

    const result = await sessionActions.handleSessionSaveClick(context, {
      reason: 'toolbar-save-as',
      forcePicker: true
    });

    expect(result).toMatchObject({ status: 'saved', fileName: 'copy.graph' });
    expect(window.Main.saveFormatPrompt.request).not.toHaveBeenCalled();
    expect(window.Shared.fileIO.saveGraphFileAs).toHaveBeenCalledTimes(1);
  });

  test('an opened file without a browser handle cannot silently switch Save to Save As', async () => {
    const sessionActions = installSessionActions();
    const context = createContext({
      workspaceState: {
        ...createContext().workspaceState,
        sessionFileTargetKind: 'existing',
        sessionFileName: 'opened.graph',
        sessionFileScope: 'workspace',
        sessionFileHandle: null
      }
    });
    window.Shared.fileIO.saveGraphFile = jest.fn();
    window.Shared.fileIO.saveGraphFileAs = jest.fn();

    const result = await sessionActions.handleSessionSaveClick(context, { reason: 'toolbar-save' });

    expect(result).toMatchObject({ status: 'error', reason: 'existing-file-handle-unavailable' });
    expect(window.Shared.fileIO.saveGraphFile).not.toHaveBeenCalled();
    expect(window.Shared.fileIO.saveGraphFileAs).not.toHaveBeenCalled();
    expect(window.Shared.graphArchive.buildArchiveBlob).not.toHaveBeenCalled();
  });

  test('saving a different tab cannot reuse the tab-scoped file handle', async () => {
    const sessionActions = installSessionActions();
    const context = createContext();
    const ownerA = { ...context.workspaceState.tabs[0], id: 'tab-a', title: 'Owner A' };
    const ownerB = { ...context.workspaceState.tabs[0], id: 'tab-b', title: 'Owner B' };
    context.workspaceState.tabs = [ownerA, ownerB];
    context.workspaceState.sessionFileHandle = { name: 'owner-a.graph' };
    context.workspaceState.sessionFileScope = 'tab';
    context.workspaceState.sessionFileTabId = ownerA.id;
    context.session.getActiveTab.mockReturnValue(ownerA);
    window.Shared.fileIO.saveGraphFile = jest.fn().mockResolvedValue({ status: 'saved', fileName: 'owner-a.graph' });
    window.Shared.fileIO.saveGraphFileAs = jest.fn(async options => {
      await options.getPayload();
      return { status: 'saved', fileName: 'owner-b.graph' };
    });

    const result = await sessionActions.saveWorkspaceArchiveWithScope(context, {
      scope: 'tab',
      targetTabId: ownerB.id,
      reason: 'tab-owner-save'
    });

    expect(window.Shared.fileIO.saveGraphFile).not.toHaveBeenCalled();
    expect(window.Shared.fileIO.saveGraphFileAs).not.toHaveBeenCalled();
    expect(result).toMatchObject({ status: 'error', reason: 'existing-file-target-mismatch' });
    expect(context.workspaceState.sessionFileTabId).toBe(ownerA.id);
    expect(window.Shared.graphArchive.buildArchiveBlob).not.toHaveBeenCalled();
    expect(context.session.persistActiveTabState).not.toHaveBeenCalled();
  });

  test('append namespaces independent source identities before session hydration', async () => {
    const sessionActions = installSessionActions();
    require('../../js/shared/linkedDatasets.js');
    const data = [['X','Y'],[1,2]];
    const payload = {type:'line',data,sourceAxes:{version:1,sourceId:'old-xy',revision:4,
      rowIds:[9,7],columnIds:[1,5],nextRowId:12,nextColumnId:8}};
    const tabs = [{title:'One',type:'line',payload},{title:'Two',type:'line',payload}];
    window.Shared.graphArchive.parseFile.mockResolvedValue({source:'graph-archive',session:{tabs,activeIndex:0}});
    const applySessionData = jest.fn();
    const context = {
      Shared:window.Shared, session:{applySessionData,fastClonePayload:value=>JSON.parse(JSON.stringify(value)),
        markSessionDirty:jest.fn()}, workspaceState:{tabs:[]}, withSessionContext:value=>value
    };
    await sessionActions.loadWorkspaceFile(context,{name:'incoming.graph'},{loadMode:'append',fileName:'incoming.graph'});
    const restored = applySessionData.mock.calls[0][0].tabs.map(tab=>tab.payload.sourceAxes);
    expect(restored[0]).toEqual(payload.sourceAxes);
    expect(restored[1]).toMatchObject({revision:0,rowIds:[9,7],columnIds:[1,5],nextRowId:12,nextColumnId:8});
    expect(restored[1].sourceId).not.toBe(restored[0].sourceId);
    expect(tabs[1].payload.sourceAxes).toBe(payload.sourceAxes);
  });

  test('loadWorkspaceFile appends tabs when loadMode is append and marks session dirty', async () => {
    const sessionActions = installSessionActions();
    const parsed = {
      source: 'graph-archive',
      session: {
        activeIndex: 0,
        tabs: [{
          title: 'Loaded Scatter',
          type: 'scatter',
          payload: { type: 'scatter', data: [[7, 9, 'L']] },
          layout: null
        }],
        scope: 'tab'
      }
    };
    window.Shared.graphArchive.parseFile.mockResolvedValue(parsed);
    const applySessionData = jest.fn();
    const markSessionDirty = jest.fn();
    const context = {
      Shared: window.Shared,
      session: {
        fastClonePayload: value => (value == null ? value : JSON.parse(JSON.stringify(value))),
        applySessionData,
        markSessionDirty
      },
      workspaceState: {
        tabs: [],
        sessionFileHandle: { name: 'existing.graph' },
        sessionFileScope: 'workspace',
        sessionFileName: 'existing.graph'
      },
      withSessionContext: value => value
    };

    const result = await sessionActions.loadWorkspaceFile(context, { name: 'incoming.graph' }, {
      fileName: 'incoming.graph',
      fileHandle: { name: 'incoming.graph' },
      loadMode: 'append',
      reason: 'welcome-graph-load'
    });

    expect(window.Shared.graphArchive.parseFile).toHaveBeenCalledTimes(1);
    expect(applySessionData).toHaveBeenCalledTimes(1);
    const [payload, options] = applySessionData.mock.calls[0];
    expect(payload.tabs).toHaveLength(1);
    expect(payload.activeIndex).toBe(0);
    expect(options.fileHandle).toBeNull();
    expect(options.fileScope).toBe('workspace');
    expect(context.workspaceState.sessionFileHandle).toBeNull();
    expect(context.workspaceState.sessionFileScope).toBe('workspace');
    expect(context.workspaceState.sessionFileName).toBe('workspace.graph');
    expect(markSessionDirty).toHaveBeenCalledTimes(0);
    expect(result.loadMode).toBe('append');
    expect(result.tabCount).toBeGreaterThanOrEqual(1);
  });

});

