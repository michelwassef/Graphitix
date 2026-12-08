'use strict';

function setupHotAggridClipboardFixture() {
  let originalAgGrid;
  let capturedGridOptions;
  let capturedApi;
  let originalClipboard;
  let originalMain;
  let createdTables;

  beforeEach(() => {
    jest.resetModules();
    capturedGridOptions = null;
    capturedApi = null;
    createdTables = [];

    originalAgGrid = global.window?.agGrid;
    originalClipboard = global.window?.navigator?.clipboard;
    originalMain = global.window?.Main;
    const api = {
      refreshCells: jest.fn(),
      setRowData: jest.fn(next => {
        if (capturedGridOptions) capturedGridOptions.rowData = next;
      }),
      setColumnDefs: jest.fn(next => {
        if (capturedGridOptions) capturedGridOptions.columnDefs = next;
      }),
      destroy: jest.fn(),
      getFocusedCell: jest.fn(() => null)
    };
    capturedApi = api;

    global.window.agGrid = {
      createGrid: (container, gridOptions) => {
        capturedGridOptions = gridOptions;
        gridOptions?.onGridReady?.({ api, columnApi: {} });
        return api;
      }
    };

    require('../js/vendor.js');
    require('../js/shared/undo.js');
    require('../js/shared/menuKeyboard.js');
    require('../js/shared/agGridAdapter.js');
    require('../js/shared/hot.js');
    global.window?.Shared?.undoManager?.clear?.();
  });

  afterEach(() => {
    if (Array.isArray(createdTables)) {
      createdTables.forEach(table => {
        try {
          table?.destroy?.();
        } catch (_err) {
          // best-effort teardown
        }
      });
      createdTables.length = 0;
    }
    global.window?.Shared?.undoManager?.clear?.();
    global.window.agGrid = originalAgGrid;
    global.window.Main = originalMain;
    if (global.window?.navigator) {
      global.window.navigator.clipboard = originalClipboard;
    }
    if (global.document?.body) {
      global.document.body.innerHTML = '';
    }
    capturedGridOptions = null;
    capturedApi = null;
  });

  const waitForNextFrame = async () => {
    if (typeof global.window.requestAnimationFrame === 'function') {
      await new Promise(resolve => global.window.requestAnimationFrame(resolve));
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 20));
  };

  let fixtureSession = null;
  let fixtureActiveTab = null;
  let fixtureOwnerSequence = 0;
  const createTable = (...args) => {
    const [container, dimensions, , options] = args;
    if (!container.dataset.workspaceTabId &&
        (!global.window.Main?.session || global.window.Main.session === fixtureSession)) {
      if (!fixtureSession || global.window.Main?.session !== fixtureSession) {
        fixtureSession = {
          workspaceState: { tabs: [] },
          getActiveTab: () => fixtureActiveTab,
          updateTabPayload: (owner, update) => {
            if (!fixtureSession.workspaceState.tabs.includes(owner)) throw new Error('Unregistered fixture owner');
            owner.payload = update(owner.payload) || owner.payload;
            return true;
          },
          commitTabPayload: (owner, payload) => {
            if (!fixtureSession.workspaceState.tabs.includes(owner)) throw new Error('Unregistered fixture owner');
            owner.payload = payload;
            return true;
          },
          markTabUserModified: () => true
        };
        global.window.Main = { session: fixtureSession, components: { registry: { box: {} } } };
        fixtureOwnerSequence = 0;
      }
      const owner = {
        id: 'clipboard-fixture-' + (++fixtureOwnerSequence), type: 'box',
        payload: { type: 'box', data: Array.isArray(options?.data)
          ? options.data.map(row => row.slice())
          : global.window.Shared.createEmptyData(dimensions.rows, dimensions.cols) }
      };
      fixtureSession.workspaceState.tabs.push(owner);
      fixtureActiveTab = owner;
      container.dataset.workspaceTabId = owner.id;
      container.dataset.componentType = owner.type;
    }
    const table = global.window.Shared.hot.createStandardTable(...args);
    createdTables.push(table);
    return table;
  };

  const undoUntil = (undoManager, predicate, maxSteps = 8) => {
    if (typeof predicate !== 'function') {
      return { reached: false, steps: 0 };
    }
    if (predicate()) {
      return { reached: true, steps: 0 };
    }
    let steps = 0;
    while (steps < maxSteps) {
      const didUndo = undoManager?.undo?.() === true;
      if (!didUndo) {
        return { reached: !!predicate(), steps };
      }
      steps += 1;
      if (predicate()) {
        return { reached: true, steps };
      }
    }
    return { reached: !!predicate(), steps };
  };

  const redoUntil = (undoManager, predicate, maxSteps = 8) => {
    if (typeof predicate !== 'function') {
      return { reached: false, steps: 0 };
    }
    if (predicate()) {
      return { reached: true, steps: 0 };
    }
    let steps = 0;
    while (steps < maxSteps) {
      const didRedo = undoManager?.redo?.() === true;
      if (!didRedo) {
        return { reached: !!predicate(), steps };
      }
      steps += 1;
      if (predicate()) {
        return { reached: true, steps };
      }
    }
    return { reached: !!predicate(), steps };
  };

  // Old mock grids provided viewport rectangles but omitted AG Grid's native
  // content containers. Mount those explicitly for native selection geometry.
  const mountNativeSelectionPanes = root => {
    const parents = new Set(Array.from(root.querySelectorAll('.ag-row'), row => row.parentElement));
    for (const viewport of parents) {
      if (viewport.matches('.ag-center-cols-container, .ag-floating-top-container, .ag-pinned-left-cols-container, .ag-pinned-right-cols-container, .ag-pinned-left-floating-top, .ag-pinned-right-floating-top')) continue;
      const pane = document.createElement('div');
      const pinnedTop = !!viewport.closest('.ag-floating-top, .ag-pinned-top');
      pane.className = pinnedTop ? 'ag-floating-top-container' : 'ag-center-cols-container';
      const base = viewport.getBoundingClientRect();
      const cells = Array.from(viewport.querySelectorAll('.ag-cell'));
      const width = Math.max(base.width, ...cells.map(cell => cell.getBoundingClientRect().right - base.left));
      const height = Math.max(base.height, ...cells.map(cell => cell.getBoundingClientRect().bottom - base.top));
      Object.defineProperties(pane, {
        clientWidth: { get: () => width },
        clientHeight: { get: () => height }
      });
      pane.getBoundingClientRect = () => {
        const rect = viewport.getBoundingClientRect();
        const left = rect.left - viewport.scrollLeft;
        const body = viewport.closest('.ag-body-viewport');
        const top = rect.top - (pinnedTop ? 0 : (body?.scrollTop || 0));
        return { left, top, right: left + width, bottom: top + height, width, height };
      };
      for (const row of Array.from(viewport.children).filter(child => child.matches('.ag-row'))) pane.appendChild(row);
      viewport.appendChild(pane);
    }
  };

  const outlinePosition = outline => {
    const pane = outline.parentElement.parentElement;
    const rect = pane.getBoundingClientRect();
    return {
      left: (rect.left + parseFloat(outline.style.left)) + 'px',
      top: (rect.top + parseFloat(outline.style.top)) + 'px'
    };
  };

  return {
    get originalAgGrid() { return originalAgGrid; },
    get capturedGridOptions() { return capturedGridOptions; },
    set capturedGridOptions(value) { capturedGridOptions = value; },
    get capturedApi() { return capturedApi; },
    set capturedApi(value) { capturedApi = value; },
    get originalClipboard() { return originalClipboard; },
    get originalMain() { return originalMain; },
    get createdTables() { return createdTables; },
    waitForNextFrame,
    createTable,
    mountNativeSelectionPanes,
    outlinePosition,
    undoUntil,
    redoUntil
  };
}

module.exports = { setupHotAggridClipboardFixture };
