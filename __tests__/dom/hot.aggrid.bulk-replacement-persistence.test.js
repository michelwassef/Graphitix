'use strict';

const { setupHotAggridBindingFixture } = require('../../test-support/hotAggridBindingSuite');

describe('AG Grid owner-scoped full-table history', () => {
  setupHotAggridBindingFixture();

  const makeTable = () => {
    require('../../js/shared/linkedDatasets.js');
    require('../../js/main/session.js');
    const session = global.window.Main.session;
    const initial = [['Label', 'Value'], ['A', 1], ['B', 2]];
    const tab = session.createTab({
      title: 'Bulk data history', type: 'box',
      payload: { type: 'box', data: initial.map(row => row.slice()), config: {} }
    });
    session.workspaceState.tabs.push(tab);
    session.workspaceState.activeTabId = tab.id;
    const container = document.createElement('div');
    container.dataset.workspaceTabId = tab.id;
    document.body.appendChild(container);
    const hot = global.window.Shared.hot.createStandardTable(container, { rows: 3, cols: 2 },
      () => {}, { debugLabel: 'bulk-replacement-history', data: initial });
    return { session, tab, hot };
  };

  test('recorded replacement and undo/redo publish to the canonical owner immediately', () => {
    const { tab, hot } = makeTable();
    const matrix = hot.getData().map(row => row.slice());
    matrix[2][1] = 73.5;
    hot.loadData(matrix, { source: 'user-replace', recordUndo: true });
    expect([hot.getDataAtCell(2, 1), tab.payload.data[2][1]]).toEqual([73.5, 73.5]);

    expect(hot.undo()).toBe(true);
    expect([hot.getDataAtCell(2, 1), tab.payload.data[2][1]]).toEqual([2, 2]);
    expect(hot.redo()).toBe(true);
    expect([hot.getDataAtCell(2, 1), tab.payload.data[2][1]]).toEqual([73.5, 73.5]);
    expect(hot.undo()).toBe(true);
    expect([hot.getDataAtCell(2, 1), tab.payload.data[2][1]]).toEqual([2, 2]);
  });

  test('internal hydration does not publish or append user history', () => {
    const { tab, hot } = makeTable();
    const history = global.window.Shared.undoManager;
    const before = history.getTabHistoryInfo({ tabId: tab.id });
    const original = tab.payload.data[2][1];
    hot.loadData([['X', 'Y'], ['C', 41], ['D', 99]], {
      source: 'payload-load', structureOperation: 'hydrate', skipUndo: true
    });
    expect(hot.getDataAtCell(2, 1)).toBe(99);
    expect(tab.payload.data[2][1]).toBe(original);
    expect(history.getTabHistoryInfo({ tabId: tab.id })).toMatchObject({
      stackLength: before.stackLength, pointer: before.pointer
    });
  });

  test.each(['scatter', 'line'])('%s direct Raw replacement commits before drawing without recording history', type => {
    require('../../js/shared/linkedDatasets.js');
    require('../../js/main/session.js');
    const { Main, Shared } = window;
    const session = Main.session;
    const initial = [['X', 'Y'], [1, 2]];
    const create = title => session.createTab({ type, title,
      payload: { type, data: initial.map(row => row.slice()), config: {} } });
    const tab = create('Source'), sibling = create('Sibling');
    session.workspaceState.tabs.push(tab, sibling);
    session.workspaceState.activeTabId = sibling.id;
    const wrapper = document.createElement('div');
    document.body.appendChild(wrapper);
    const draws = [];
    const { instance: hot } = Shared.hot.mountTableForTab({ type, tabId: tab.id, wrapper,
      createInstance: container => Shared.hot.createStandardTable(container, { rows: 8, cols: 5 },
        () => draws.push(tab.payload), { data: initial }) });
    const history = Shared.undoManager;
    const before = history.getTabHistoryInfo({ tabId: tab.id });
    const matrix = [['X', 'Y'], [10, 20], [30, 40]];
    hot.loadData(matrix);
    expect(tab.payload.data).toEqual(matrix);
    expect(tab.payload.sourceAxes.rowIds).toHaveLength(3);
    expect(tab.payload.sourceAxes.columnIds).toHaveLength(2);
    const sourceId = tab.payload.sourceAxes.sourceId;
    expect(draws.at(-1)).toBe(tab.payload);
    expect(sibling.payload.data).toEqual(initial);
    expect(history.getTabHistoryInfo({ tabId: tab.id })).toMatchObject({
      stackLength: before.stackLength, pointer: before.pointer
    });
    hot.loadData(initial, { structureOperation: 'hydrate' });
    expect(tab.payload.data).toEqual(matrix);
    expect(tab.payload.sourceAxes.sourceId).toBe(sourceId);
  });

  test.each(['heatmap','box'])('%s ordinary source geometry is independent of grid capacity and another owner',type=>{
    require('../../js/shared/linkedDatasets.js');
    require('../../js/shared/dataViewPersistence.js');
    require('../../js/shared/dataViews.js');
    require('../../js/main/session.js');
    const {Main,Shared}=window,session=Main.session;
    const initial=[['Guide','A','B'],['one',0,3],['two',4],['three',5,6]];
    const create=title=>session.createTab({type,title,payload:{type,data:initial.map(row=>row.slice()),config:{}}});
    const tab=create('Source'),peer=create('Peer');
    session.workspaceState.tabs.push(tab,peer);
    session.workspaceState.activeTabId=tab.id;
    const wrapper=document.body.appendChild(document.createElement('div'));
    const {instance:hot}=Shared.hot.mountTableForTab({type,tabId:tab.id,wrapper,
      createInstance:container=>Shared.hot.createStandardTable(container,{rows:8,cols:12},()=>{},{data:initial})});
    const manager=Shared.dataViews.createManager({componentKey:type,initialData:initial,ownerTable:hot});
    hot.__ordinaryDataViewsManager=manager;
    try{
      const derived=manager.createDerivedView({title:'Derived',data:[['result'],[7]],
        sourceViewId:'raw',transformSpec:{type:'test'},activate:false,userMutation:false});
      expect(derived).toBeTruthy();
      hot.alter('remove_row',1,1,'header-menu');
      const removed=[initial[0],initial[2],initial[3]];
      expect(tab.payload.data).toEqual(removed);
      expect(manager.getView('raw').data).toEqual(removed);
      expect(tab.payload.dataViews.views.find(view=>view.id==='raw').data).toEqual(removed);
      expect(hot.spliceSourceColumns(1,1,true)).toBe(true);
      const inserted=[['Guide','','A','B'],['two','',4],['three','',5,6]];
      expect(tab.payload.data).toEqual(inserted);
      expect(manager.getView('raw').data).toEqual(inserted);
      expect(hot.undo()).toBe(true);
      expect(tab.payload.data).toEqual(removed);
      expect(hot.redo()).toBe(true);
      expect(tab.payload.data).toEqual(inserted);
      expect(peer.payload.data).toEqual(initial);
      expect(tab.payload.sourceAxes).toBeUndefined();
    }finally{manager.destroy();hot.destroy();wrapper.remove();}
  });
});
