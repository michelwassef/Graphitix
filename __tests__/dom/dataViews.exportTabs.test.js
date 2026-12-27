describe('data view tab export menu', () => {
  beforeEach(() => {
    jest.resetModules();
    require('../../js/vendor.js');
    require('../../js/shared/dataTransforms.js');
    require('../../js/shared/menuKeyboard.js');
    require('../../js/shared/dataViews.js');
    window.Shared.disableDebugLogging?.();
    window.Main = window.Main || {};
    window.Main.session = {
      getActiveTab: () => ({ title: 'test' })
    };
  });

  test('table-bound view operations notify once, with complete replay proof and selection', () => {
    const Shared = window.Shared;
    const ownerTable = {};
    const previousHot = Shared.hot;
    const snapshots = [];
    const publish = jest.fn((table, manager, reason) => {
      snapshots.push({table, reason, snapshot: manager.serialize({includeData:true})});
    });
    Shared.hot = {...previousHot, markOwnedDataViewsMutation:publish};
    try {
      const manager = Shared.dataViews.createManager({componentKey:'box', ownerTable, initialData:[['Value'],[2],[4]]});
      expect(publish).not.toHaveBeenCalled();
      const options = {transformOptions:{headerRows:1,startCol:0}};
      const first = manager.applyTransform({type:'add',value:3}, options);
      expect(first.ok).toBe(true);
      expect(snapshots).toHaveLength(1);
      expect(snapshots[0].table).toBe(ownerTable);
      expect(snapshots[0].reason).toBe('create-derived');
      expect(snapshots[0].snapshot.activeViewId).toBe(first.view.id);
      expect(snapshots[0].snapshot.views[1].replayProof).toEqual(manager.serialize({includeData:true}).views[1].replayProof);
      expect(snapshots[0].snapshot.views[1].replayProof).toBeTruthy();
      expect(manager.activateView(first.view.id)).toBeTruthy();
      expect(snapshots).toHaveLength(1);
      expect(manager.activateView('raw')).toBeTruthy();
      expect(snapshots[1].reason).toBe('activate');
      expect(snapshots[1].snapshot.activeViewId).toBe('raw');
      const pipeline=manager.applyPipeline([{type:'add',value:1},{type:'add',value:2}], {...options,activate:false});
      expect(pipeline.ok).toBe(true);
      expect(snapshots).toHaveLength(3);
      expect(snapshots[2].snapshot.views.find(v=>v.id===pipeline.view.id).replayProof).toBeTruthy();
      expect(snapshots[2].snapshot.activeViewId).toBe('raw');
      const silent=manager.applyTransform({type:'identity'}, {...options,userMutation:false});
      expect(silent.ok).toBe(true);
      expect(snapshots).toHaveLength(3);
      expect(manager.removeView(silent.view.id)).toBe(true);
      expect(snapshots).toHaveLength(4);
      expect(snapshots[3].snapshot.activeViewId).toBe('raw');
      expect(snapshots[3].snapshot.views.some(v=>v.id===silent.view.id)).toBe(false);
      const saved=manager.serialize({includeData:true});
      expect(manager.deserialize(saved,{silent:true,activate:false})).toBe(true);
      manager.updateActiveData([['Value'],[5],[8]]);
      expect(snapshots).toHaveLength(4);
      manager.updateActiveData([['Value'],[6],[9]],{userMutation:true});
      expect(snapshots).toHaveLength(5);
      expect(snapshots[4].reason).toBe('source-recomputed');
    } finally {
      Shared.hot = previousHot;
    }
  });

  function createMountedManager() {
    const manager = window.Shared.dataViews.createManager({ componentKey: 'unit' });
    manager.initialize([
      ['Gene', 'Value'],
      ['A', 1],
      ['B', 2]
    ]);

    manager.createDerivedView({
      title: 'log2(x+1)',
      data: [
        ['Gene', 'Value'],
        ['A', 1],
        ['B', 1.58]
      ],
      activate: false
    });

    const wrapper = document.createElement('div');
    const tableContainer = document.createElement('div');
    document.body.appendChild(wrapper);
    wrapper.appendChild(tableContainer);
    manager.mount({ wrapper, tableContainer });
    return { manager, wrapper };
  }

  test('read-only DataView borrows cannot bypass owner revisions or alter another tab', () => {
    'use strict'; // Frozen arrays reject assignment by throwing in strict mode.
    const data = [['Value'], [1]];
    const a = window.Shared.dataViews.createManager({ componentKey: 'box', initialData: data });
    const b = window.Shared.dataViews.createManager({ componentKey: 'box', initialData: data });
    const child = a.createDerivedView({ data: [['Value'], [2]], sourceViewId: 'raw', activate: false });
    const raw = a.getView('raw');
    const revision = raw.revision;
    const borrowed = a.getViews()[0].data;

    expect(() => { raw.data[1][0] = 9; }).toThrow(TypeError);
    expect(() => { borrowed.push(['unowned']); }).toThrow(TypeError);
    expect(() => { Object.getOwnPropertyDescriptor(borrowed, '1').value[0] = 9; }).toThrow(TypeError);
    expect(a.getView('raw').revision).toBe(revision);
    expect(a.getView(child.id).sourceDataStale).toBe(false);

    const exported = a.serialize({ includeData: true });
    exported.views[0].data[1][0] = 9;
    expect(a.getView('raw').data[1][0]).toBe(1);
    expect(a.updateViewData('raw', [['Value'], [5]])).toBe(true);
    expect(a.getView('raw').revision).toBe(revision + 1);
    expect(a.getView(child.id).sourceDataStale).toBe(true);
    expect(b.getView('raw').data[1][0]).toBe(1);
    a.destroy(); b.destroy();
  });

  test('mount and unmount own only the tab strip inside a shared input header', () => {
    const { manager, wrapper } = createMountedManager();
    const tableContainer = wrapper.querySelector('.data-view-host__table');
    manager.unmount();
    const header = document.createElement('div');
    header.className = 'workspace-input-header';
    const actions = document.createElement('div');
    actions.className = 'workspace-panel-actions';
    header.appendChild(actions);
    wrapper.prepend(header);

    manager.mount({ wrapper, tableContainer });
    expect(header.firstElementChild.classList.contains('data-view-tabs')).toBe(true);
    expect(header.lastElementChild).toBe(actions);
    expect(header.querySelectorAll('.data-view-tabs__tab')).toHaveLength(2);
    manager.refresh();
    expect(header.lastElementChild).toBe(actions);
    manager.unmount();
    expect(Array.from(header.children)).toEqual([actions]);
    manager.mount({ wrapper, tableContainer });
    expect(header.querySelectorAll('.data-view-tabs')).toHaveLength(1);
    expect(header.lastElementChild).toBe(actions);
    manager.destroy();
    wrapper.remove();
  });

  test('updates existing controls in place across selection, publication and removal', () => {
    const { manager, wrapper } = createMountedManager();
    const tab = id => wrapper.querySelector(`.data-view-tabs__tab[data-view-id="${id}"]`);
    const raw = tab('raw');
    const derived = tab('view-2');
    const extra = manager.createDerivedView({ data: [['Gene', 'Value'], ['A', 3]], sourceViewId: 'raw', activate: false });
    const extraTab = tab(extra.id);
    derived.focus();
    manager.refresh();
    manager.activateView('view-2');
    expect(tab('view-2')).toBe(derived);
    expect(document.activeElement).toBe(derived);
    expect(derived.getAttribute('aria-pressed')).toBe('true');
    manager.activateView('raw');
    expect(tab('raw')).toBe(raw);
    expect(derived.getAttribute('aria-pressed')).toBe('false');

    manager.removeView('view-2');
    expect(tab(extra.id)).toBe(extraTab);
    expect(derived.isConnected).toBe(false);
    expect(document.activeElement).toBe(raw);
    manager.updateViewData('raw', [['Gene', 'Value'], ['A', 4]]);
    expect(tab(extra.id)).toBe(extraTab);
    expect(extraTab.disabled).toBe(true);
    expect(manager.activateView(extra.id)).toBeNull();
    manager.destroy();
    wrapper.remove();
  });

  test('keeps export trigger ownership on refresh and closes an invalidated result menu', () => {
    const { manager, wrapper } = createMountedManager();
    const save = wrapper.querySelector('.data-view-tabs__save[data-view-id="view-2"]');
    const menu = wrapper.querySelector('.data-view-tabs__export-menu');
    save.click();
    expect(menu.hidden).toBe(false);
    manager.refresh();
    expect(wrapper.querySelector('.data-view-tabs__save[data-view-id="view-2"]')).toBe(save);
    expect(save.getAttribute('aria-expanded')).toBe('true');
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.activeElement).toBe(save);
    save.click();
    manager.updateViewData('raw', [['Gene', 'Value'], ['A', 10]]);
    expect(menu.hidden).toBe(true);
    expect(save.disabled).toBe(true);
    expect(save.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(wrapper.querySelector('.data-view-tabs__tab--active'));
    manager.destroy();
    wrapper.remove();
  });

  test('renders save icon for raw and derived views', () => {
    const { wrapper } = createMountedManager();
    const saveButtons = wrapper.querySelectorAll('.data-view-tabs__save');
    expect(saveButtons.length).toBe(2);
    expect(wrapper.querySelectorAll('.data-view-tabs__close').length).toBe(1);
    const exportLabel = wrapper.querySelector('.data-view-tabs__export-label');
    expect(exportLabel?.textContent).toBe('Save as:');
  });

  test('export menu supports roving keyboard focus and restores its save trigger', () => {
    const { wrapper } = createMountedManager();
    const save = wrapper.querySelector('.data-view-tabs__save[data-view-id="raw"]');
    const menu = wrapper.querySelector('.data-view-tabs__export-menu');
    const [csv, tsv, ods, xlsx] = menu.querySelectorAll('[role="menuitem"]');

    save.click();
    expect(menu.hidden).toBe(false);
    expect(save.getAttribute('aria-expanded')).toBe('true');
    expect(save.getAttribute('aria-controls')).toBe(menu.id);
    expect(document.activeElement).toBe(csv);

    tsv.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(ods);
    ods.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(xlsx);
    xlsx.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(menu.hidden).toBe(true);
    expect(save.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(save);
  });

  test('exports csv for selected view with save-as', async () => {
    const { wrapper } = createMountedManager();
    const saveGraphFileAs = jest.fn().mockResolvedValue({ status: 'saved', via: 'picker' });
    window.Shared.fileIO = { saveGraphFileAs };

    const firstSave = wrapper.querySelector('.data-view-tabs__save[data-view-id="raw"]');
    firstSave.click();
    const csvItem = wrapper.querySelector('.data-view-tabs__export-item[data-format="csv"]');
    csvItem.click();
    await Promise.resolve();

    expect(saveGraphFileAs).toHaveBeenCalledTimes(1);
    const call = saveGraphFileAs.mock.calls[0][0];
    expect(call.fileName).toBe('test_Raw.csv');
    expect(call.downloadFileName).toBe('test_Raw.csv');
    expect(call.payload.type).toContain('text/csv');
    expect(call.payload.size).toBeGreaterThan(0);
  });

  test('exports xlsx for selected view with save-as', async () => {
    const { wrapper } = createMountedManager();
    const saveGraphFileAs = jest.fn().mockResolvedValue({ status: 'saved', via: 'picker' });
    window.Shared.fileIO = { saveGraphFileAs };
    window.Shared.lazyXlsx = jest.fn().mockResolvedValue({
      utils: {
        book_new: () => ({ sheets: [] }),
        aoa_to_sheet: data => ({ data }),
        book_append_sheet: (book, sheet, sheetName) => {
          book.sheets.push({ sheet, sheetName });
        }
      },
      write: () => new Uint8Array([1, 2, 3])
    });

    const save = wrapper.querySelector('.data-view-tabs__save[data-view-id="view-2"]');
    save.click();
    const xlsxItem = wrapper.querySelector('.data-view-tabs__export-item[data-format="xlsx"]');
    xlsxItem.click();
    await Promise.resolve();
    await Promise.resolve();

    expect(window.Shared.lazyXlsx).toHaveBeenCalledTimes(1);
    expect(saveGraphFileAs).toHaveBeenCalledTimes(1);
    const call = saveGraphFileAs.mock.calls[0][0];
    expect(call.fileName).toBe('test_log2(x+1).xlsx');
    expect(call.payload.type).toContain('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });

  test('serializes and restores active view filters without sharing references', () => {
    const manager = window.Shared.dataViews.createManager({ componentKey: 'unit' });
    manager.initialize([
      ['Gene', 'Value'],
      ['A', 1],
      ['B', 2]
    ]);

    const filters = {
      version: 1,
      columns: {
        c1: {
          kind: 'condition',
          operator: 'greaterThan',
          value: '1',
          columnType: 'numeric'
        }
      }
    };
    manager.updateActiveFilters(filters);
    filters.columns.c1.value = '99';

    const serialized = manager.serialize({ includeData: false });
    expect(serialized.views[0].filters).toEqual({
      version: 1,
      columns: {
        c1: {
          kind: 'condition',
          operator: 'greaterThan',
          value: '1',
          columnType: 'numeric'
        }
      }
    });

    const restored = window.Shared.dataViews.createManager({ componentKey: 'unit' });
    restored.deserialize(serialized, {
      fallbackData: [
        ['Gene', 'Value'],
        ['A', 1],
        ['B', 2]
      ],
      silent: true,
      activate: false
    });
    expect(restored.getActiveView()?.filters).toEqual(serialized.views[0].filters);
  });

  test('keeps exclusions shared across existing, new, and restored views', () => {
    const manager = window.Shared.dataViews.createManager({ componentKey: 'unit' });
    manager.initialize([
      ['Gene', 'Value'],
      ['A', 1]
    ]);
    manager.createDerivedView({
      title: 'CPM',
      data: [
        ['Gene', 'Value'],
        ['A', 1000000]
      ],
      activate: false
    });

    const exclusions = { rows: [1], cols: [0], cells: [[1, 1]] };
    manager.updateSharedExclusions(exclusions);
    exclusions.rows.push(99);

    const sharedExclusions = manager.getSharedExclusions();
    expect(sharedExclusions).toEqual({ rows: [1], cols: [0], cells: [[1, 1]] });
    sharedExclusions.rows.push(88);
    expect(manager.getSharedExclusions()).toEqual({ rows: [1], cols: [0], cells: [[1, 1]] });
    expect(manager.getViews().map(view => view.exclusions)).toEqual([
      { rows: [1], cols: [0], cells: [[1, 1]] },
      { rows: [1], cols: [0], cells: [[1, 1]] }
    ]);

    const newView = manager.createDerivedView({
      title: 'log2(x+1)',
      data: [
        ['Gene', 'Value'],
        ['A', 19.93]
      ],
      activate: false
    });
    expect(newView.exclusions).toEqual({ rows: [1], cols: [0], cells: [[1, 1]] });

    const restored = window.Shared.dataViews.createManager({ componentKey: 'unit' });
    restored.deserialize(manager.serialize(), { silent: true, activate: false });
    expect(restored.getViews().every(view => (
      JSON.stringify(view.exclusions) === JSON.stringify({ rows: [1], cols: [0], cells: [[1, 1]] })
    ))).toBe(true);
  });

  test('applies transform-owned exclusions to schema-changing derived views', () => {
    const manager = window.Shared.dataViews.createManager({
      componentKey: 'unit',
      initialData: [
        ['Gene', 'A', 'B'],
        ['g1', 1, 2]
      ]
    });
    const result = manager.applyTransform({ type: 'add', value: 1 }, {
      shareExclusions: false,
      exclusions: { rows: [], cols: [2], cells: [] },
      transformOptions: { headerRows: 1, startCol: 1 }
    });
    expect(result.ok).toBe(true);
    expect(result.view.shareExclusions).toBe(false);
    expect(result.view.exclusions).toEqual({ rows: [], cols: [2], cells: [] });
  });


  test('isolates exclusions for schema-changing views without losing Raw/derived exclusions', () => {
    const manager = window.Shared.dataViews.createManager({ componentKey: 'unit' });
    manager.initialize([
      ['Gene', 'Value'],
      ['A', 1],
      ['B', 2]
    ]);
    manager.updateSharedExclusions({ rows: [2], cols: [], cells: [] });
    const cpm = manager.createDerivedView({
      title: 'CPM',
      data: [
        ['Gene', 'Value'],
        ['A', 333333],
        ['B', 666667]
      ],
      sourceViewId: 'raw',
      activate: false
    });
    const frequency = manager.createDerivedView({
      title: 'Frequency table',
      data: [
        ['Bin', 'Count'],
        ['0-1', 1]
      ],
      sourceViewId: 'raw',
      shareExclusions: false,
      activate: false
    });

    expect(cpm.shareExclusions).toBe(true);
    expect(cpm.exclusions).toEqual({ rows: [2], cols: [], cells: [] });
    expect(frequency.shareExclusions).toBe(false);
    expect(frequency.exclusions).toBeNull();

    manager.activateView(frequency.id, { silent: true });
    manager.updateActiveExclusions({ rows: [1], cols: [], cells: [] });
    expect(manager.getView(frequency.id).exclusions).toEqual({ rows: [1], cols: [], cells: [] });
    expect(manager.getSharedExclusions()).toEqual({ rows: [2], cols: [], cells: [] });

    manager.activateView(cpm.id, { silent: true });
    manager.updateActiveExclusions({ rows: [1], cols: [0], cells: [] });
    expect(manager.getSharedExclusions()).toEqual({ rows: [1], cols: [0], cells: [] });
    expect(manager.getView('raw').exclusions).toEqual({ rows: [1], cols: [0], cells: [] });
    expect(manager.getView(frequency.id).exclusions).toEqual({ rows: [1], cols: [], cells: [] });
    expect(manager.getView(frequency.id).sourceDataStale).toBe(true);

    const serialized = manager.serialize();
    expect(serialized.version).toBe(4);
    const restored = window.Shared.dataViews.createManager({ componentKey: 'unit' });
    restored.deserialize(serialized, { silent: true, activate: false });
    expect(restored.getView('raw').exclusions).toEqual({ rows: [1], cols: [0], cells: [] });
    expect(restored.getView(cpm.id).exclusions).toEqual({ rows: [1], cols: [0], cells: [] });
    expect(restored.getView(frequency.id).shareExclusions).toBe(false);
    expect(restored.getView(frequency.id).exclusions).toEqual({ rows: [1], cols: [], cells: [] });
  });

  test('infers isolated exclusions for legacy schema-changing views and preserves archived Raw data', () => {
    const manager = window.Shared.dataViews.createManager({ componentKey: 'unit' });
    manager.deserialize({
      version: 2,
      activeViewId: 'view-2',
      sharedExclusions: { rows: [1], cols: [], cells: [] },
      views: [
        {
          id: 'raw',
          kind: 'raw',
          title: 'Raw',
          data: [['Gene', 'Value'], ['A', 1]],
          exclusions: { rows: [1], cols: [], cells: [] }
        },
        {
          id: 'view-2',
          kind: 'derived',
          title: 'Frequency table',
          sourceViewId: 'raw',
          data: [['Bin', 'Count'], ['0-1', 1], ['1-2', 0]],
          exclusions: null
        }
      ]
    }, { silent: true, activate: false });

    expect(manager.getView('raw').data).toEqual([['Gene', 'Value'], ['A', 1]]);
    expect(manager.getView('raw').shareExclusions).toBe(true);
    expect(manager.getView('view-2').shareExclusions).toBe(false);
    expect(manager.getView('view-2').exclusions).toBeNull();
  });

  test('restores legacy shared exclusions from the active compatible view when Raw has none', () => {
    const manager = window.Shared.dataViews.createManager({ componentKey: 'unit' });
    manager.deserialize({
      version: 1,
      activeViewId: 'view-2',
      views: [
        {
          id: 'raw',
          kind: 'raw',
          title: 'Raw',
          data: [['A'], [1]],
          exclusions: null
        },
        {
          id: 'view-2',
          kind: 'derived',
          title: 'CPM',
          sourceViewId: 'raw',
          data: [['A'], [1000000]],
          exclusions: { rows: [1], cols: [], cells: [] }
        }
      ]
    }, { silent: true, activate: false });

    expect(manager.getSharedExclusions()).toEqual({ rows: [1], cols: [], cells: [] });
    expect(manager.getView('raw').exclusions).toEqual({ rows: [1], cols: [], cells: [] });
    expect(manager.getView('view-2').exclusions).toEqual({ rows: [1], cols: [], cells: [] });
  });

  test('view projection is atomic and snapshots target view state before synchronous load hooks', () => {
    const targetExclusions = { rows: [2], cols: [1], cells: [] };
    const targetFilters = { version: 1, columns: { c1: { kind: 'condition', value: 'A' } } };
    const view = {
      data: [['Name', 'Value'], ['A', 1]],
      exclusions: targetExclusions,
      filters: targetFilters
    };
    const projectionStates = [];
    const table = {
      loadData: jest.fn(() => {
        projectionStates.push(window.Shared.dataViews.isTableProjectionActive(table));
        // Simulate a synchronous component hook mutating the active view while
        // loadData is still projecting the previous table state.
        view.exclusions = { rows: [99], cols: [], cells: [] };
        view.filters = null;
      }),
      applyExclusions: jest.fn(() => {
        projectionStates.push(window.Shared.dataViews.isTableProjectionActive(table));
      }),
      applyFilters: jest.fn(() => {
        projectionStates.push(window.Shared.dataViews.isTableProjectionActive(table));
      })
    };

    window.Shared.dataViews.applyViewToTable(table, view);

    expect(projectionStates).toEqual([true, true, true]);
    expect(window.Shared.dataViews.isTableProjectionActive(table)).toBe(false);
    expect(table.applyExclusions).toHaveBeenCalledWith(targetExclusions, expect.objectContaining({ silent: true }));
    expect(table.applyFilters).toHaveBeenCalledWith(targetFilters, expect.objectContaining({ schedule: false }));
  });

  test('uses fallback Raw data only when serialized DataViews omit matrices', () => {
    const fallbackData = [['Gene', 'Value'], ['A', 7]];
    const manager = window.Shared.dataViews.createManager({ componentKey: 'unit' });
    manager.deserialize({
      version: 3,
      activeViewId: 'raw',
      sharedExclusions: { rows: [1], cols: [], cells: [] },
      views: [{
        id: 'raw',
        kind: 'raw',
        title: 'Raw',
        shareExclusions: true,
        exclusions: { rows: [1], cols: [], cells: [] }
      }]
    }, { fallbackData, silent: true, activate: false });

    expect(manager.getView('raw').data).toEqual(fallbackData);
    expect(manager.getView('raw').exclusions).toEqual({ rows: [1], cols: [], cells: [] });
  });

  test('view projection suppresses intermediate redraws unless a specialized view opts out', () => {
    const table = {
      loadData: jest.fn(),
      applyExclusions: jest.fn(),
      applyFilters: jest.fn()
    };
    const view = {
      data: [['A'], [1]],
      exclusions: null,
      filters: null
    };

    window.Shared.dataViews.applyViewToTable(table, view, {
      loadOptions: { source: 'ordinary-view' }
    });
    expect(table.loadData).toHaveBeenLastCalledWith(view.data, {
      source: 'ordinary-view',
      structureOperation: 'view-projection',
      suppressSchedule: true
    });

    window.Shared.dataViews.applyViewToTable(table, view, {
      loadOptions: { source: 'specialized-view' },
      suppressLoadSchedule: false
    });
    expect(table.loadData).toHaveBeenLastCalledWith(view.data, {
      source: 'specialized-view',
      structureOperation: 'view-projection',
      suppressSchedule: false
    });
  });

  test('normalizes legacy per-view exclusions and clears table state on view switch', () => {
    const manager = window.Shared.dataViews.createManager({ componentKey: 'unit' });
    manager.deserialize({
      version: 1,
      activeViewId: 'view-2',
      views: [
        {
          id: 'raw',
          kind: 'raw',
          title: 'Raw',
          data: [['A'], [1]],
          exclusions: { rows: [1], cols: [], cells: [] }
        },
        {
          id: 'view-2',
          kind: 'derived',
          title: 'CPM',
          data: [['A'], [1000000]],
          exclusions: null
        }
      ]
    }, { silent: true, activate: false });

    expect(manager.getViews().map(view => view.exclusions)).toEqual([
      { rows: [1], cols: [], cells: [] },
      { rows: [1], cols: [], cells: [] }
    ]);

    const table = {
      loadData: jest.fn(),
      applyExclusions: jest.fn(),
      applyFilters: jest.fn()
    };
    window.Shared.dataViews.applyViewToTable(table, {
      data: [['A'], [2]],
      exclusions: null,
      filters: null
    }, {
      loadOptions: { source: 'unit-view-switch' }
    });

    expect(table.loadData).toHaveBeenCalledWith([['A'], [2]], {
      source: 'unit-view-switch',
      structureOperation: 'view-projection',
      suppressSchedule: true
    });
    expect(table.applyExclusions).toHaveBeenCalledWith(null, {
      silent: true,
      source: 'data-view-switch'
    });
    expect(table.applyFilters).toHaveBeenCalledWith(null, {
      schedule: false,
      reason: 'data-view-switch'
    });
  });

  test('keeps deterministic derived views read-only and replayable', () => {
    const manager = window.Shared.dataViews.createManager({ componentKey: 'unit' });
    manager.initialize([
      ['Gene', 'Value'],
      ['A', 1],
      ['B', 2]
    ]);

    const transformed = manager.applyTransform({ type: 'add', value: 1 }, {
      transformOptions: { headerRows: 1, startCol: 1 }
    });
    expect(transformed.ok).toBe(true);
    expect(manager.getActiveView()?.replayable).toBe(true);

    const edited = manager.updateActiveData([
      ['Gene', 'Value'],
      ['A', 42],
      ['B', 43]
    ], { userMutation: true });

    expect(edited).toBe(false);
    expect(manager.getActiveView()?.replayable).toBe(true);
    const serialized = manager.serialize({ includeData: true });
    expect(serialized.views[1].replayable).toBe(true);
    expect(serialized.views[1].transformOptions).toEqual({ headerRows: 1, startCol: 1 });
    expect(serialized.views[1].data[1][1]).toBe(2);
  });

  test('source recomputation failure leaves DataViews source and live handles unchanged', () => {
    const Shared = window.Shared;
    const onComputedInvalidated = jest.fn();
    const onActiveViewChanged = jest.fn();
    const manager = Shared.dataViews.createManager({
      componentKey: 'box', initialData: [['Value'], [2], [4]],
      onComputedInvalidated, onActiveViewChanged
    });
    const derived = manager.applyTransform({ type: 'add', value: 3 }, {
      transformOptions: { headerRows: 1, startCol: 0 }, activate: false
    });
    expect(derived.ok).toBe(true);
    const raw = manager.getView('raw');
    const child = manager.getView(derived.view.id);
    const rawMatrix = raw.data;
    const childMatrix = child.data;
    const before = manager.serialize({ includeData: true });
    onComputedInvalidated.mockClear();
    onActiveViewChanged.mockClear();
    const prepare = jest.spyOn(Shared.dataViewPersistence, 'recomputeDependents')
      .mockImplementationOnce(() => { throw new Error('injected preparation failure'); });
    try {
      expect(() => manager.updateActiveData([['Value'], [5], [8]])).toThrow('injected preparation failure');
    } finally {
      prepare.mockRestore();
    }
    expect(manager.serialize({ includeData: true })).toEqual(before);
    expect(manager.getView('raw')).toBe(raw);
    expect(manager.getView(child.id)).toBe(child);
    expect(raw.data).toBe(rawMatrix);
    expect(child.data).toBe(childMatrix);
    expect(onComputedInvalidated).not.toHaveBeenCalled();
    expect(onActiveViewChanged).not.toHaveBeenCalled();
    expect(manager.updateActiveData([['Value'], [5], [8]])).toBe(true);
    expect(manager.getView('raw')).toBe(raw);
    expect(manager.getView(child.id)).toBe(child);
    expect(raw.data).toEqual([['Value'], [5], [8]]);
    expect(raw.revision).toBe(before.views[0].revision + 1);
    expect(child.data).toEqual([['Value'], [8], [11]]);
  });

  test.each(['shared', 'private', 'sharing'])('%s exclusion preparation failure preserves DataViews state', mode => {
    const Shared = window.Shared;
    const onComputedInvalidated = jest.fn();
    const onActiveViewChanged = jest.fn();
    const manager = Shared.dataViews.createManager({
      componentKey: 'box', initialData: [['Value'], [2], [4], [6]],
      onComputedInvalidated, onActiveViewChanged
    });
    const shared = { rows: [1], cols: [], cells: [] };
    const isolated = { rows: [2], cols: [], cells: [] };
    const next = { rows: [3], cols: [], cells: [] };
    manager.updateSharedExclusions(shared);
    const options = { transformOptions: { headerRows: 1, startCol: 0 }, activate: false };
    const local = manager.applyTransform({ type: 'add', value: 3 }, {
      ...options, shareExclusions: false, exclusions: isolated
    });
    const peer = manager.applyTransform({ type: 'add', value: 5 }, options);
    expect(local.ok && peer.ok).toBe(true);
    const raw = manager.getView('raw');
    const child = manager.getView(local.view.id);
    const sibling = manager.getView(peer.view.id);
    expect(child.shareExclusions).toBe(false);
    expect(sibling.shareExclusions).toBe(true);
    if(mode === 'private') manager.activateView(child.id, { silent: true });
    const before = manager.serialize({ includeData: true });
    const matrices = [raw.data, child.data, sibling.data];
    const change = () => mode === 'shared' ? manager.updateSharedExclusions(next)
      : mode === 'private' ? manager.updateActiveExclusions(next)
        : manager.setViewExclusionSharing(child.id, true);
    onComputedInvalidated.mockClear();
    onActiveViewChanged.mockClear();
    const prepare = jest.spyOn(Shared.dataViewPersistence, 'recomputeDependents')
      .mockImplementationOnce(() => { throw new Error('injected exclusion preparation failure'); });
    try {
      expect(change).toThrow('injected exclusion preparation failure');
    } finally {
      prepare.mockRestore();
    }
    expect(manager.serialize({ includeData: true })).toEqual(before);
    expect(manager.getSharedExclusions()).toEqual(shared);
    expect(manager.getView('raw')).toBe(raw);
    expect(manager.getView(child.id)).toBe(child);
    expect(manager.getView(sibling.id)).toBe(sibling);
    [raw, child, sibling].forEach((view, index) => expect(view.data).toBe(matrices[index]));
    expect(onComputedInvalidated).not.toHaveBeenCalled();
    expect(onActiveViewChanged).not.toHaveBeenCalled();
    expect(change()).toBe(true);
    expect(manager.getView('raw')).toBe(raw);
    expect(manager.getView(child.id)).toBe(child);
    expect(manager.getView(sibling.id)).toBe(sibling);
    expect(raw.data).toBe(matrices[0]);
    expect(manager.getSharedExclusions()).toEqual(mode === 'shared' ? next : shared);
    expect(raw.exclusions).toEqual(mode === 'shared' ? next : shared);
    expect(sibling.exclusions).toEqual(mode === 'shared' ? next : shared);
    expect(child.exclusions).toEqual(mode === 'shared' ? isolated : mode === 'private' ? next : shared);
    expect(child.shareExclusions).toBe(mode === 'sharing');
    expect(raw.revision).toBe(before.views[0].revision + (mode === 'shared' ? 1 : 0));
    if(mode !== 'shared'){
      expect(child.revision).toBe(before.views.find(view => view.id === child.id).revision + 1);
      expect(sibling.data).toBe(matrices[2]);
    }
  });

  test('prepared runtime output detaches an explicitly cleared mask only on publication',()=>{
    const manager=window.Shared.dataViews.createManager({initialData:[['Value'],[1]]});
    const operation={sourceViewId:'raw',expectedSourceRevision:manager.getView('raw').revision,
      computationKey:'unit:frequency',transformSpec:{type:'histFrequencyTable',runtimeOnly:true},
      data:[['Count'],[1]],shareExclusions:true,activate:false};
    const output=manager.publishComputedView(operation);
    const prepared=manager.prepareComputedPublication([{...operation,shareExclusions:false,exclusions:null}]);
    expect(manager.getView(output.id).shareExclusions).toBe(true);
    const candidate=prepared.serialize();
    expect(candidate.views[1]).toMatchObject({shareExclusions:false,exclusions:null,revision:output.revision+1});
    expect(prepared.publish()).toBe(true);
    expect(manager.serialize()).toEqual(candidate);
    expect(manager.getView('raw').shareExclusions).toBe(true);
    manager.destroy();
  });

  test('prepared Raw source transition publishes the exact candidate only after acceptance', () => {
    const api = window.Shared.dataViews;
    const observed = [];
    const source = [['Value'], [2], [4], [6]];
    const manager = api.createManager({initialData:source,
      onPresentationViewChanged: () => observed.push(manager.serialize()),
      onComputedInvalidated: () => observed.push(manager.serialize())
    });
    const peer = api.createManager({initialData:source});
    const child = manager.applyTransform({type:'add',value:3}, {
      transformOptions:{headerRows:1,startCol:0},activate:false
    }).view;
    const raw = manager.getView('raw');
    const params = {sourceViewId:'raw',expectedSourceRevision:raw.revision,
      computationKey:'unit:prepared-output',data:[['Estimate'],[9]],
      transformSpec:{type:'test-predictions',runtimeOnly:true,presentationOnly:true}};
    const output = manager.publishComputedView(params);
    manager.activateView(output.id);
    observed.length = 0;
    const before = manager.serialize(), peerBefore = peer.serialize();
    const data = [['Value'],[5],[8],[9]];
    const exclusions = {rows:[2],cols:[],cells:[]};
    const filters = {version:1,columns:{c0:{kind:'condition',operator:'greaterThan',value:'5',columnType:'numeric'}}};
    const prepared = manager.prepareActiveSourceUpdate({data,exclusions,filters});
    const candidate = prepared.serialize();
    expect(prepared.changed).toBe(true);
    expect(prepared.isCurrent()).toBe(true);
    expect(manager.serialize()).toEqual(before);
    expect(observed).toEqual([]);
    expect(candidate.activeViewId).toBe('raw');
    expect(candidate.views[0].revision).toBe(raw.revision+1);
    expect(candidate.views[0].data).toEqual(data);
    expect(candidate.views[0].filters).toEqual(filters);
    expect(candidate.sharedExclusions).toEqual(exclusions);
    expect(candidate.views.find(v=>v.id===child.id).data).toEqual([['Value'],[8],[11],[12]]);
    expect(candidate.views.find(v=>v.id===output.id).sourceDataStale).toBe(true);
    data[1][0]=100;
    exclusions.rows.push(3);
    filters.columns.c0.value='99';
    prepared.serialize().views[0].data[1][0]=-1;
    expect(prepared.serialize()).toEqual(candidate);
    expect(prepared.publish()).toBe(true);
    expect(prepared.publish()).toBe(false);
    expect(manager.serialize()).toEqual(candidate);
    expect(manager.getView('raw')).toBe(raw);
    expect(manager.getView(child.id)).toBe(child);
    expect(manager.getView(output.id)).toBe(output);
    expect(manager.hasPendingComputedSelection()).toBe(true);
    expect(observed.length).toBeGreaterThan(0);
    for(const snapshot of observed) expect(snapshot).toEqual(candidate);
    expect(peer.serialize()).toEqual(peerBefore);
    manager.publishComputedView({...params,expectedSourceRevision:raw.revision,data:[['Estimate'],[12]]});
    expect(manager.getActiveViewId()).toBe(output.id);
  });

  test('prepared Raw source transition rejects stale candidates and preserves no-op identity', () => {
    const manager = window.Shared.dataViews.createManager({initialData:[['Value'],[2]]});
    const raw = manager.getView('raw'), matrix = raw.data;
    const prepared = manager.prepareActiveSourceUpdate({data:[['Value'],[7]]});
    manager.updateActiveFilters({version:1,columns:{c0:{kind:'condition',operator:'greaterThan',value:'1'}}});
    const current = manager.serialize();
    expect(prepared.isCurrent()).toBe(false);
    expect(prepared.publish()).toBe(false);
    expect(manager.serialize()).toEqual(current);
    const noOp = manager.prepareActiveSourceUpdate({data:[['Value'],[2]],filters:current.views[0].filters});
    expect(noOp.changed).toBe(false);
    expect(noOp.publish()).toBe(true);
    expect(manager.serialize()).toEqual(current);
    expect(raw.data).toBe(matrix);
    const retired = manager.prepareActiveSourceUpdate({data:[['Value'],[8]]});
    manager.applyTransform({type:'add',value:1},{transformOptions:{headerRows:1,startCol:0}});
    expect(retired.publish()).toBe(false);
    expect(manager.prepareActiveSourceUpdate({data:[['Value'],[9]]})).toBeNull();
  });

  test('scientific settings stage all affected computed outputs before notifications', () => {
    const observed = [];
    const manager = window.Shared.dataViews.createManager({initialData:[['Value'],[2],[4]],
      onComputedInvalidated:()=>observed.push(manager.serialize()),
      onPresentationViewChanged:()=>observed.push(manager.serialize())});
    const raw = manager.getView('raw');
    const output = key => manager.publishComputedView({
      sourceViewId:'raw',expectedSourceRevision:raw.revision,computationKey:key,
      data:[['Estimate'],[9]],transformSpec:{type:'test-predictions',runtimeOnly:true,presentationOnly:true}
    });
    const a=output('unit:a'), b=output('unit:b'), c=output('unit:c');
    manager.activateView(a.id);
    observed.length=0;
    const before=manager.serialize();
    const prepared=manager.prepareComputedInvalidation(['unit:a','unit:b']);
    const candidate=prepared.serialize();
    expect(prepared.count).toBe(2);
    expect(manager.serialize()).toEqual(before);
    expect(observed).toEqual([]);
    expect(candidate.activeViewId).toBe('raw');
    expect(candidate.views.find(v=>v.id===a.id).sourceDataStale).toBe(true);
    expect(candidate.views.find(v=>v.id===b.id).sourceDataStale).toBe(true);
    expect(candidate.views.find(v=>v.id===c.id)).toEqual(before.views.find(v=>v.id===c.id));
    expect(prepared.publish({deferNotifications:true})).toBe(true);
    expect(observed).toEqual([]);
    expect(manager.serialize()).toEqual(candidate);
    expect(prepared.publish()).toBe(false);
    expect(prepared.notify()).toBe(true);
    expect(observed.length).toBeGreaterThan(0);
    observed.forEach(snapshot=>expect(snapshot).toEqual(candidate));
    expect(prepared.notify()).toBe(false);
    expect(raw.revision).toBe(before.views[0].revision);
    const stale=manager.prepareComputedInvalidation(['unit:c']);
    manager.updateActiveFilters({version:1,columns:{c0:{kind:'condition',operator:'greaterThan',value:'1'}}});
    const current=manager.serialize();
    expect(stale.publish()).toBe(false);
    expect(manager.serialize()).toEqual(current);
  });

  test('scientific settings select an admitted source without changing matrices or notifying early', () => {
    const observed=[];
    const manager=window.Shared.dataViews.createManager({initialData:[['Value'],[2],[4]],
      onActiveViewChanged:()=>observed.push(manager.serialize())});
    const raw=manager.getView('raw');
    const transformed=manager.applyTransform({type:'add',value:1},{transformOptions:{headerRows:1,startCol:0}});
    expect(transformed.ok).toBe(true);
    const source=manager.getActiveViewId();
    expect(source).not.toBe('raw');
    const before=manager.serialize();
    const rawMatrix=raw.data;
    const transformedMatrix=manager.getView(source).data;
    observed.length=0;
    expect(manager.prepareComputedInvalidation([],{selectViewId:'missing'})).toBeNull();
    const prepared=manager.prepareComputedInvalidation([],{selectViewId:'raw'});
    expect(prepared.selectionChanged).toBe(true);
    expect(prepared.count).toBe(0);
    const candidate=prepared.serialize();
    expect(candidate).toEqual({...before,activeViewId:'raw'});
    expect(manager.serialize()).toEqual(before);
    expect(prepared.publish({deferNotifications:true})).toBe(true);
    expect(observed).toEqual([]);
    expect(manager.serialize()).toEqual(candidate);
    expect(prepared.notify()).toBe(true);
    expect(manager.getView('raw').data).toBe(rawMatrix);
    expect(manager.getView(source).data).toBe(transformedMatrix);
    const reverse=manager.prepareComputedInvalidation([],{selectViewId:source});
    expect(reverse.publish()).toBe(true);
    expect(manager.serialize()).toEqual(before);
    expect(observed).toEqual([candidate,before]);
  });

  test('recomputes replayable descendants when Raw is edited', () => {
    const manager = window.Shared.dataViews.createManager({ componentKey: 'unit' });
    manager.initialize([
      ['Gene', 'Value'],
      ['A', 1],
      ['B', 2]
    ]);

    const parent = manager.applyTransform({ type: 'add', value: 1 }, {
      title: 'Parent',
      transformOptions: { headerRows: 1, startCol: 1 }
    });
    expect(parent.ok).toBe(true);
    const child = manager.applyTransform({ type: 'multiply', value: 2 }, {
      title: 'Child',
      transformOptions: { headerRows: 1, startCol: 1 }
    });
    expect(child.ok).toBe(true);
    const sibling = manager.applyTransform({ type: 'subtract', value: 1 }, {
      title: 'Raw sibling',
      sourceViewId: 'raw',
      transformOptions: { headerRows: 1, startCol: 1 }
    });
    expect(sibling.ok).toBe(true);

    manager.activateView('raw');
    manager.updateActiveData([
      ['Gene', 'Value'],
      ['A', 100],
      ['B', 200]
    ], { userMutation: true });

    expect(manager.getView(parent.view.id)?.replayable).toBe(true);
    expect(manager.getView(child.view.id)?.replayable).toBe(true);
    expect(manager.getView(sibling.view.id)?.replayable).toBe(true);
  });

  test('parameter invalidation preserves computed view identity and isolates owners', () => {
    const Shared = window.Shared;
    const data = [['X', 'Y'], [1, 2], [2, 5], [3, 7]];
    const createOwner = () => Shared.dataViews.createManager({componentKey:'unit', initialData:data});
    const owner = createOwner();
    const otherOwner = createOwner();
    const publish = (manager, value) => manager.publishComputedView({
      computationKey:'unit:residuals', title:'Residuals', sourceViewId:'raw',
      expectedSourceRevision:manager.getView('raw').revision,
      transformSpec:{type:'residuals',runtimeOnly:true,
        numericalVersion:Shared.dataViewPersistence.REGRESSION_RESIDUAL_VERSION},
      data:[['X','Residual'],[1,value]], activate:false
    });
    const result = publish(owner, 0.1);
    expect(result).toBeTruthy();
    expect(publish(otherOwner, 0.2)).toBeTruthy();
    const otherBaseline = otherOwner.serialize();
    const rawRevision = owner.getView('raw').revision;
    expect(owner.invalidateComputedViews(['unit:residuals'])).toBe(1);
    expect(owner.getView(result.id).sourceDataStale).toBe(true);
    expect(owner.getView('raw').revision).toBe(rawRevision);
    expect(otherOwner.serialize()).toEqual(otherBaseline);
    expect(owner.invalidateComputedViews(['unit:residuals'])).toBe(0);
    expect(publish(owner, 0.3).id).toBe(result.id);
    expect(owner.getView(result.id).sourceDataStale).toBe(false);
    expect(owner.getView(result.id).data).toEqual([['X','Residual'],[1,0.3]]);
  });

  test('committed source projection notifies the computation owner after the new view graph is installed', () => {
    const Shared = window.Shared;
    const initialData = [['X', 'Y'], [1, 2], [2, 5], [3, 7]];
    const events = [];
    const otherOwner = Shared.dataViews.createManager({componentKey:'unit',initialData});
    const invalidated = jest.fn(event => {
      events.push({event, source: manager.getView('raw'), views: manager.getViews()});
    });
    const manager = Shared.dataViews.createManager({
      componentKey:'unit', initialData, onComputedInvalidated:invalidated
    });
    const source = manager.getView('raw');
    const view = manager.publishComputedView({
      computationKey:'unit:residuals',title:'Residuals',
      sourceViewId:'raw',expectedSourceRevision:source.revision,
      transformSpec:{type:'residuals',runtimeOnly:true,
        numericalVersion:Shared.dataViewPersistence.REGRESSION_RESIDUAL_VERSION},
      data:[['X','Residual'],[1,-0.1],[2,0.2],[3,-0.1]],
      activate:false
    });
    expect(view).toBeTruthy();
    const baseline = manager.serialize();
    const otherBaseline = otherOwner.serialize();
    expect(manager.deserialize(baseline,{sourceProjection:true})).toBe(true);
    expect(invalidated).not.toHaveBeenCalled();

    const raw = baseline.views.find(v=>v.id==='raw');
    const changed = baseline.views.map(v=>v.id==='raw' ? {
      ...v,revision:raw.revision+1,data:[['X','Y'],[1,8],[2,5],[3,7]]
    } : v);
    const projected = {...baseline,views:Shared.dataViewPersistence.recomputeDependents(changed,'raw').views};
    // Loading an archived stale output must not itself assert a new user
    // transaction or silently calculate an unsupported materialized table.
    expect(manager.deserialize(projected,{silent:true,activate:false})).toBe(true);
    expect(manager.getView(view.id).sourceDataStale).toBe(true);
    expect(invalidated).not.toHaveBeenCalled();

    expect(manager.deserialize(baseline,{silent:true,activate:false})).toBe(true);
    expect(manager.deserialize(projected,{sourceProjection:true})).toBe(true);
    expect(invalidated).toHaveBeenCalledTimes(1);
    expect(events[0].event).toMatchObject({
      sourceViewId:'raw',componentKey:'unit',
      affected:[{id:view.id,computationKey:'unit:residuals',type:'residuals',sourceViewId:'raw'}]
    });
    expect(events[0].source.revision).toBe(raw.revision+1);
    expect(events[0].source.data).toEqual(changed.find(v=>v.id==='raw').data);
    expect(events[0].views.find(v=>v.id===view.id).sourceDataStale).toBe(true);
    expect(otherOwner.serialize()).toEqual(otherBaseline);
    manager.updateActiveData(initialData);
    expect(invalidated).toHaveBeenCalledTimes(2);
  });

  test('recomputes every derived descendant when Raw is edited', () => {
    const manager = window.Shared.dataViews.createManager({ componentKey: 'unit' });
    manager.initialize([
      ['Gene', 'Value'],
      ['A', 1],
      ['B', 2]
    ]);

    const parent = manager.applyTransform({ type: 'add', value: 1 }, {
      transformOptions: { headerRows: 1, startCol: 1 }
    });
    const child = manager.applyTransform({ type: 'multiply', value: 2 }, {
      transformOptions: { headerRows: 1, startCol: 1 }
    });
    expect(parent.ok).toBe(true);
    expect(child.ok).toBe(true);

    manager.activateView('raw');
    manager.updateActiveData([
      ['Gene', 'Value'],
      ['A', 10],
      ['B', 20]
    ], { userMutation: true });

    expect(manager.getView(parent.view.id)?.replayable).toBe(true);
    expect(manager.getView(child.view.id)?.replayable).toBe(true);
  });

  test('programmatic source-matrix replacement recomputes replayable descendants', () => {
    const manager = window.Shared.dataViews.createManager({ componentKey: 'unit' });
    manager.initialize([
      ['Gene', 'Value'],
      ['A', 1],
      ['B', 2]
    ]);
    const materialized = manager.createDerivedView({
      title: 'Materialized source',
      data: [
        ['Gene', 'Value'],
        ['A', 5],
        ['B', 6]
      ],
      sourceViewId: 'raw',
      transformSpec: { type: 'heatmapMaterialized', numericalVersion: window.Shared.dataViewPersistence.HEATMAP_NUMERICAL_VERSION },
      activate: true
    });
    const child = manager.applyTransform({ type: 'add', value: 1 }, {
      sourceViewId: materialized.id,
      transformOptions: { headerRows: 1, startCol: 1 }
    });
    expect(child.ok).toBe(true);
    expect(manager.getView(child.view.id)?.replayable).toBe(true);

    manager.updateViewData(materialized.id, [
      ['Gene', 'Value'],
      ['A', 50],
      ['B', 60]
    ], { sourceRecomputed: true, invalidateDescendants: true });

    expect(manager.getView(child.view.id)?.replayable).toBe(true);
  });

  test('serializes transform pipelines as replayable only when every step is deterministic', () => {
    const manager = window.Shared.dataViews.createManager({ componentKey: 'unit' });
    manager.initialize([
      ['Gene', 'Value'],
      ['A', 1],
      ['B', 2]
    ]);

    const result = manager.applyPipeline([
      { type: 'add', value: 1 },
      { type: 'log2', pseudoCount: 1 }
    ], {
      transformOptions: { headerRows: 1, startCol: 1 }
    });

    expect(result.ok).toBe(true);
    const serialized = manager.serialize({ includeData: true });
    expect(serialized.views[1].transformSpec?.type).toBe('pipeline');
    expect(serialized.views[1].transformOptions).toEqual({ headerRows: 1, startCol: 1 });
    expect(serialized.views[1].replayable).toBe(true);
  });

  test('terminal presentation selection preserves the scientific projection and its owner',()=>{
    const api=window.Shared.dataViews;
    const scientific=jest.fn(),presentation=jest.fn();
    const raw=[['X','Y'],[1,2],[2,4]];
    const a=api.createManager({initialData:raw,onActiveViewChanged:scientific,onPresentationViewChanged:presentation});
    const b=api.createManager({initialData:[['X','Y'],[9,10]],onPresentationViewChanged:jest.fn()});
    const options={computationKey:'unit:predictions',sourceViewId:'raw',expectedSourceRevision:0,
      transformSpec:{type:'test-predictions',runtimeOnly:true,presentationOnly:true},data:[['Estimate','Other'],[3,6],[4,8]]};
    const output=a.publishComputedView(options);
    expect(output.shareExclusions).toBe(false);
    expect(a.getActiveViewId()).toBe('raw');
    a.activateView(output.id);
    expect(a.getAnalysisViewId()).toBe('raw');
    expect(a.getAnalysisView().data).toEqual(raw);
    expect(a.getActiveView().data).toEqual(options.data);
    expect(scientific).not.toHaveBeenCalled();
    expect(presentation).toHaveBeenLastCalledWith(a.getActiveView(),expect.objectContaining({analysisViewId:'raw'}));
    expect(a.applyTransform({type:'add',value:1}).ok).toBe(false);
    expect(a.applyPipeline([{type:'add',value:1}]).ok).toBe(false);
    expect(a.createDerivedView({sourceViewId:output.id,data:[[9]]})).toBeNull();
    expect(a.publishComputedView({...options,sourceViewId:output.id,expectedSourceRevision:output.revision})).toBeNull();
    expect(a.updateViewData(output.id,[[99]],{sourceRecomputed:true})).toBe(false);
    expect(a.setViewExclusionSharing(output.id,true)).toBe(false);
    a.publishComputedView({...options,data:[['Estimate'],[11]]});
    expect(a.getActiveView().id).toBe(output.id);
    expect(presentation).toHaveBeenLastCalledWith(a.getActiveView(),expect.objectContaining({reason:'presentation-recomputed'}));
    expect(scientific).not.toHaveBeenCalled();
    const before=b.serialize();
    a.updateActiveData([['X','Y'],[3,4]]);
    expect(a.getActiveViewId()).toBe('raw');
    expect(a.getView(output.id).sourceDataStale).toBe(true);
    expect(presentation).toHaveBeenLastCalledWith(null,expect.objectContaining({reason:'source-invalidated'}));
    expect(a.publishComputedView(options)).toBeNull();
    a.publishComputedView({...options,expectedSourceRevision:1,data:[['Estimate'],[7]]});
    expect(a.getActiveViewId()).toBe(output.id);
    expect(a.getAnalysisViewId()).toBe('raw');
    expect(b.serialize()).toEqual(before);
    a.removeView(output.id);
    expect(a.getActiveViewId()).toBe('raw');
    expect(scientific).not.toHaveBeenCalled();
    a.destroy();b.destroy();
  });

  test('presentation outputs preserve transformed source semantics and require an explicit projection adapter',()=>{
    const api=window.Shared.dataViews;
    const scientific=jest.fn(),presentation=jest.fn();
    const manager=api.createManager({initialData:[['X'],[1]],onActiveViewChanged:scientific,onPresentationViewChanged:presentation});
    const legacy=manager.applyTransform({type:'add',value:2},{transformOptions:{headerRows:1,startCol:0}}).view;
    expect(manager.getAnalysisViewId()).toBe(legacy.id);
    const params={computationKey:'unit:terminal',sourceViewId:legacy.id,expectedSourceRevision:legacy.revision,
      transformSpec:{type:'test-result',runtimeOnly:true,presentationOnly:true},data:[['Estimate'],[9]]};
    const output=manager.publishComputedView(params);
    scientific.mockClear();
    manager.activateView(output.id);
    expect(manager.getAnalysisViewId()).toBe(legacy.id);
    expect(scientific).not.toHaveBeenCalled();
    const saved=manager.serialize();
    const reopened=api.createManager({onActiveViewChanged:scientific,onPresentationViewChanged:presentation});
    reopened.deserialize(saved);
    expect(reopened.getActiveViewId()).toBe(output.id);
    expect(reopened.getAnalysisView().data).toEqual(legacy.data);
    expect(scientific).toHaveBeenLastCalledWith(reopened.getAnalysisView(),expect.objectContaining({analysisViewId:legacy.id}));
    expect(presentation).toHaveBeenLastCalledWith(reopened.getActiveView(),expect.anything());
    reopened.removeView(output.id);
    expect(reopened.getActiveViewId()).toBe(legacy.id);
    const unadapted=api.createManager({initialData:[['X'],[1]]});
    expect(unadapted.publishComputedView({...params,sourceViewId:'raw',expectedSourceRevision:0})).toBeNull();
    unadapted.deserialize(saved);
    expect(unadapted.getActiveViewId()).toBe(legacy.id);
    expect(unadapted.activateView(output.id)).toBeNull();
    const malformed=JSON.parse(JSON.stringify(saved));
    const broken=malformed.views.find(view=>view.id===output.id);
    broken.sourceViewId=broken.id;
    reopened.deserialize(malformed);
    expect(reopened.getActiveViewId()).toBe('raw');
    expect(reopened.getView(output.id).sourceDataStale).toBe(true);
    manager.destroy();reopened.destroy();unadapted.destroy();
  });

  test('typed source managers allow terminal outputs but reject scientific transformations',()=>{
    const api=window.Shared.dataViews,raw=[['X','A','',''],[1,2,1,3]];
    const manager=api.createManager({initialData:raw,terminalSource:true,onPresentationViewChanged:jest.fn()});
    const opts={sourceViewId:'raw',expectedSourceRevision:0,data:[['Estimate'],[5]],
      computationKey:'report',transformSpec:{type:'report',runtimeOnly:true,presentationOnly:true}};
    expect(manager.applyTransform({type:'add',value:1}).ok).toBe(false);
    expect(manager.applyPipeline([{type:'add',value:1}]).ok).toBe(false);
    expect(manager.createDerivedView({data:raw,sourceViewId:'raw'})).toBeNull();
    expect(manager.publishComputedView({...opts,transformSpec:{type:'residuals',runtimeOnly:true}})).toBeNull();
    const result=manager.publishComputedView(opts);
    manager.activateView(result.id);
    expect(manager.getAnalysisView().data).toEqual(raw);
    const saved=manager.serialize();
    manager.deserialize(saved,{fallbackData:raw});
    expect(manager.getActiveViewId()).toBe(result.id);
    const broken={...saved,views:saved.views.map(view=>view.id===result.id?{...view,transformSpec:{type:'log'}}:view)};
    expect(()=>manager.deserialize(broken,{fallbackData:raw})).toThrow(/derived data views/);
    expect(manager.getActiveViewId()).toBe(result.id);
    manager.destroy();
  });

  test('prediction identities are inspectable independently without changing the report or other owners',()=>{
    require('../../js/shared/agGridAdapter.js');
    require('../../js/shared/regression.js');
    const original=window.agGrid, instances=[];
    window.agGrid={createGrid:jest.fn((host,options)=>{
      const api={destroy:jest.fn(),setGridOption:jest.fn(),refreshCells:jest.fn()};
      instances.push({options,api});return api;
    })};
    const matrix=[['Dataset','Dataset identity','Target identity','Estimate'],['Same','dataset:1','target:2',7]];
    const create=()=>{
      const wrapper=document.body.appendChild(document.createElement('div'));
      const source=wrapper.appendChild(document.createElement('div'));
      const prefs={show:false};
      const manager=window.Shared.dataViews.createManager({initialData:[['X'],[4]],presentationTable:true,
        predictionPresentation:{read:()=>prefs.show,write:value=>{prefs.show=value;return true;}}});
      manager.mount({wrapper,tableContainer:source});
      const output=manager.publishComputedView({computationKey:'test:predictions',sourceViewId:'raw',expectedSourceRevision:manager.getView('raw').revision,
        transformSpec:{type:'xy-predictions',runtimeOnly:true,presentationOnly:true},title:'Predictions',data:matrix});
      manager.activateView(output.id);
      return {wrapper,manager,output,prefs};
    };
    const a=create(),b=create();
    try{
      const names=defs=>defs.map(col=>col.headerName);
      expect(names(instances[0].options.columnDefs)).toEqual(['Dataset','Estimate']);
      expect(names(instances[1].options.columnDefs)).toEqual(['Dataset','Estimate']);
      const before=a.manager.serialize({includeData:true});
      const toggle=a.wrapper.querySelector('.data-view-host__result-options input');
      toggle.checked=true;toggle.dispatchEvent(new Event('change',{bubbles:true}));
      expect(a.prefs.show).toBe(true);
      expect(b.prefs.show).toBe(false);
      expect(names(instances[0].api.setGridOption.mock.calls.find(([key])=>key==='columnDefs')[1])).toEqual(['Dataset','Estimate','Dataset identity','Target identity']);
      expect(instances[1].api.setGridOption).not.toHaveBeenCalled();
      expect(a.manager.serialize({includeData:true})).toEqual(before);
      expect(a.manager.getView(a.output.id).data).toEqual(matrix);
      expect(a.manager.getAnalysisView().data).toEqual([['X'],[4]]);
      expect(b.wrapper.querySelector('.data-view-host__result-options input').checked).toBe(false);
      toggle.checked=false;toggle.dispatchEvent(new Event('change',{bubbles:true}));
      expect(names(instances[0].api.setGridOption.mock.calls.at(-1)[1])).toEqual(['Dataset','Estimate']);
    }finally{
      for(const owner of [a,b]){owner.manager.destroy();owner.wrapper.remove();}
      window.agGrid=original;
    }
  });

  test('read-only result projection is mounted independently of its scientific editor',()=>{
    require('../../js/shared/agGridAdapter.js');
    const original=window.agGrid;
    const instances=[];
    window.agGrid={createGrid:jest.fn((host,options)=>{
      host.appendChild(document.createElement('div')).className='ag-root';
      const api={destroy:jest.fn(),setGridOption:jest.fn(),refreshCells:jest.fn()};
      instances.push({host,options,api});return api;
    })};
    const api=window.Shared.dataViews,changed=jest.fn();
    const create=()=>{
      const wrapper=document.body.appendChild(document.createElement('div'));
      const source=wrapper.appendChild(document.createElement('div'));
      source.appendChild(document.createElement('input')).value='source input';
      const manager=api.createManager({initialData:[['X'],[4]],presentationTable:true,onActiveViewChanged:changed});
      manager.mount({wrapper,tableContainer:source});
      return {wrapper,source,manager};
    };
    const a=create(),b=create();
    try{
      const publish=(owner,data,revision=owner.manager.getView('raw').revision)=>owner.manager.publishComputedView({
        computationKey:'test:report',sourceViewId:'raw',expectedSourceRevision:revision,
        transformSpec:{type:'test-report',runtimeOnly:true,presentationOnly:true},
        title:'Predictions',data
      });
      const output=publish(a,[['Estimate','CI'],[2,3]]);
      const result=a.wrapper.querySelector('.data-view-host__result');
      expect(result.hidden).toBe(true);
      a.manager.activateView(output.id);
      expect(a.wrapper.classList.contains('data-view-host--presentation')).toBe(true);
      expect(result.hidden).toBe(false);
      expect(result.getAttribute('aria-label')).toBe('Predictions (read-only results)');
      expect(a.source.querySelector('input').value).toBe('source input');
      expect(a.manager.getAnalysisView().data).toEqual([['X'],[4]]);
      expect(changed).not.toHaveBeenCalled();
      expect(instances).toHaveLength(1);
      const first=instances[0];
      expect(first.options.rowData).toEqual([{__rowIndex:1}]);
      const col=first.options.columnDefs[0];
      expect(col.headerName).toBe('Estimate');
      expect(col.valueGetter({data:first.options.rowData[0]})).toBe(2);
      expect(col.editable).toBe(false);
      expect(col.valueSetter).toBeUndefined();
      expect(b.wrapper.querySelector('.data-view-host__result').hidden).toBe(true);
      a.manager.refresh();
      expect(first.api.setGridOption).not.toHaveBeenCalled();
      publish(a,[['Estimate','CI'],[6,7]]);
      expect(col.valueGetter({data:{__rowIndex:1}})).toBe(6);
      expect(first.api.refreshCells).toHaveBeenCalledTimes(1);
      expect(a.manager.getActiveViewId()).toBe(output.id);
      a.manager.updateActiveData([['X'],[8]]);
      expect(result.hidden).toBe(true);
      expect(first.api.destroy).toHaveBeenCalledTimes(1);
      expect(a.wrapper.classList.contains('data-view-host--presentation')).toBe(false);
      publish(a,[['Estimate','CI'],[9,10]]);
      expect(result.hidden).toBe(false);
      expect(instances).toHaveLength(2);
      const saved=a.manager.serialize();
      a.manager.unmount();
      expect(instances[1].api.destroy).toHaveBeenCalledTimes(1);
      expect(a.source.querySelector('input').value).toBe('source input');
      expect(a.wrapper.querySelector('.data-view-host__result')).toBeNull();
      a.manager.mount({wrapper:a.wrapper,tableContainer:a.source});
      expect(instances).toHaveLength(3);
      expect(a.manager.getActiveViewId()).toBe(output.id);
      b.manager.deserialize(saved,{silent:true});
      expect(b.wrapper.querySelector('.data-view-host__result').hidden).toBe(false);
      expect(instances).toHaveLength(4);
      expect(instances[3].options.columnDefs[0].valueGetter({data:{__rowIndex:1}})).toBe(9);
      publish(a,[['Estimate','CI'],[11,12]]);
      expect(instances[3].options.columnDefs[0].valueGetter({data:{__rowIndex:1}})).toBe(9);
    }finally{
      for(const owner of [a,b]){owner.manager.destroy();owner.wrapper.remove();}
      window.agGrid=original;
    }
  });

});
