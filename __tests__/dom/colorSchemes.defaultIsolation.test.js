const deepClone = value => (value == null ? value : JSON.parse(JSON.stringify(value)));

describe('color scheme default isolation', () => {
  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = `
      <div id="linePage">
        <div class="config-panel"></div>
        <div id="lineGraphPanel"><div class="svgbox"></div></div>
      </div>
    `;
  });

  afterEach(() => {
    if (typeof global.__suppressTestDebugLogs === 'function') {
      global.__suppressTestDebugLogs();
    }
  });

  test('applying a theme to one line tab cannot mutate defaults for new line tabs', () => {
    let activeTab = {
      id: 'workspace-1',
      type: 'line',
      payload: {
        type: 'line',
        data: [['X title', 'Series 1']],
        config: {
          colorScheme: 'scientific',
          title: 'Line & Area Charts',
          colors: ['#0000ff'],
          labelColors: { 'Series 1': '#0000ff' }
        }
      }
    };

    const setWorkspaceDefaultPayload = jest.fn();
    const lineWorkspace = {
      createEmptyPayload: jest.fn(() => ({
        type: 'line',
        data: [['X title', 'Series 1']],
        config: {
          colorScheme: 'scientific',
          title: 'Line & Area Charts',
          colors: ['#0000ff'],
          labelColors: { 'Series 1': '#0000ff' }
        }
      })),
      getPayload: jest.fn(() => deepClone(activeTab.payload)),
      applyColorSchemePayload: jest.fn(() => true)
    };

    window.Main = {
      session: {
        getActiveTab: jest.fn(() => activeTab),
        persistActiveTabState: jest.fn(),
        assignTabPayload: jest.fn((tab, payload) => {
          tab.payload = deepClone(payload);
        }),
        markSessionDirty: jest.fn()
      },
      domControls: {
        setWorkspaceDefaultPayload,
        applyWorkspacePayload: jest.fn()
      },
      components: {
        get: jest.fn(type => (type === 'line' ? lineWorkspace : null))
      }
    };

    require('../../js/shared/theme/themeCatalog.js');
    require('../../js/shared/colorSchemes.js');
    const schemes = window.Shared?.colorSchemes;
    expect(schemes?.applyToActiveTab).toBeTruthy();

    expect(schemes.applyToActiveTab('line', 'dark')).toBe(true);
    expect(activeTab.payload?.config?.colorScheme).toBe('dark');
    expect(setWorkspaceDefaultPayload).not.toHaveBeenCalled();
    expect(lineWorkspace.createEmptyPayload).not.toHaveBeenCalled();

    activeTab = {
      id: 'workspace-2',
      type: 'line',
      payload: {
        type: 'line',
        data: [['X title', 'Series 1']],
        config: {}
      }
    };

    expect(schemes.getSelectedSchemeId('line')).toBe('normal');
  });

  test.each([true, false])('missing saved payload resolves the live owner before empty defaults (live payload: %s)', hasLivePayload => {
    const activeTab = {
      id: 'workspace-meta-line',
      type: 'line',
      payload: null
    };
    const lineWorkspace = {
      createEmptyPayload: jest.fn(() => ({ type: 'line', config: { colorScheme: 'scientific' } })),
      getPayload: jest.fn(() => hasLivePayload ? { type: 'line', data: [['X', 'Owned Y'], [1, 2]], config: { colorScheme: 'scientific' } } : null),
      applyColorSchemePayload: jest.fn(() => true)
    };

    window.Main = {
      session: {
        getActiveTab: jest.fn(() => activeTab),
        persistActiveTabState: jest.fn(),
        assignTabPayload: jest.fn((tab, payload) => {
          tab.payload = deepClone(payload);
        }),
        markSessionDirty: jest.fn()
      },
      domControls: {
        setWorkspaceDefaultPayload: jest.fn(),
        applyWorkspacePayload: jest.fn()
      },
      components: {
        get: jest.fn(type => (type === 'line' ? lineWorkspace : null))
      }
    };

    require('../../js/shared/theme/themeCatalog.js');
    require('../../js/shared/colorSchemes.js');
    const schemes = window.Shared?.colorSchemes;
    expect(schemes.applyToActiveTab('line', 'dark')).toBe(true);
    expect(lineWorkspace.createEmptyPayload).toHaveBeenCalledTimes(hasLivePayload ? 0 : 1);
    expect(lineWorkspace.getPayload).toHaveBeenCalledWith(expect.objectContaining({ tabId: activeTab.id, type: 'line' }));
    if(hasLivePayload) expect(activeTab.payload.data).toEqual([['X', 'Owned Y'], [1, 2]]);
    expect(activeTab.payload?.config?.colorScheme).toBe('dark');
  });
});

test('completed owner activation projects the restored appearance without delayed work', () => {
  jest.resetModules();
  delete window.Shared;
  document.body.innerHTML = '<div id="linePage"><div class="config-panel"></div><div class="svgbox"></div></div>';
  require('../../js/shared/theme/themeCatalog.js');
  require('../../js/shared/colorSchemes.js');
  const cs = window.Shared.colorSchemes;
  const root = document.getElementById('linePage');
  const light = cs.applyToPayload('line', { type: 'line', config: {} }, 'normal');
  const dark = cs.applyAppearanceToPayload('line', light, 'dark');
  const owner = { id: 'restored-line', type: 'line', payload: light };
  const subscribe = jest.fn();
  const schedule = jest.fn();
  window.Shared.workspaceTabs = { resolveTabScopedRoot: () => root };
  window.Shared.componentLifecycle = {
    onLifecycleEvent: subscribe,
    scheduleComponentTimeout: schedule,
    scheduleComponentFrame: schedule
  };
  window.Main = {
    session: { getActiveTab: () => owner },
    components: { get: () => ({ getPayload: () => owner.payload }) }
  };
  cs.init();
  const appearance = root.querySelector('[data-color-appearance-select="1"]');
  expect(appearance.value).toBe('light');
  owner.payload = dark;
  const notify = subscribe.mock.calls[0][0];
  notify({ action: 'activate-complete', componentKey: 'line', tabId: 'other-line' });
  expect(appearance.value).toBe('light');
  notify({ action: 'activate-complete', componentKey: 'line', tabId: owner.id });
  expect(appearance.value).toBe('dark');
  expect(root.querySelector('.svgbox').dataset.colorScheme).toBe('normal-dark');
  expect(owner.payload).toBe(dark);
  expect(schedule).not.toHaveBeenCalled();
});

test('tab-list selection reads the canonical cold owner until activation completes', async () => {
  jest.resetModules();
  delete window.Shared;
  document.body.innerHTML = '<div id="workspaceTabsList"></div><div id="scatterPage"><div class="config-panel"></div><div class="svgbox"></div></div>';
  require('../../js/shared/theme/themeCatalog.js');
  require('../../js/shared/colorSchemes.js');
  const cs = window.Shared.colorSchemes;
  const root = document.getElementById('scatterPage');
  const payload = cs.applyToPayload('scatter', { type: 'scatter', data: [['Label', 'X', 'Y'], ['A', 1, 2]], config: {} }, 'normal');
  const restored = cs.applyAppearanceToPayload('scatter', payload, 'dark');
  const owner = { id: 'cold-scatter', type: 'scatter', payload: restored };
  let active = { id: 'welcome', isWelcome: true };
  let mounted = false;
  const getPayload = jest.fn(() => {
    if (!mounted) throw new Error('Cold editor must not be captured');
    return owner.payload;
  });
  const subscribe = jest.fn();
  const schedule = jest.fn();
  window.Shared.workspaceTabs = { resolveTabScopedRoot: () => root };
  window.Shared.componentLifecycle = { onLifecycleEvent: subscribe, scheduleComponentTimeout: schedule };
  window.Main = { session: { getActiveTab: () => active }, components: { get: () => ({ getPayload }) } };
  cs.init();
  active = owner;
  document.getElementById('workspaceTabsList').appendChild(document.createElement('button'));
  await Promise.resolve();
  expect(getPayload).not.toHaveBeenCalled();
  expect(schedule).not.toHaveBeenCalled();
  expect(root.querySelector('[data-color-appearance-select="1"]').value).toBe('dark');
  mounted = true;
  subscribe.mock.calls[0][0]({ action: 'activate-complete', componentKey: 'scatter', tabId: owner.id });
  expect(getPayload).toHaveBeenCalledWith(expect.objectContaining({ tabId: owner.id, type: 'scatter' }));
  expect(owner.payload).toBe(restored);
});
