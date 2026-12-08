'use strict';
const { setupHotAggridClipboardFixture } = require('../../test-support/hotAggridClipboardSuite');

describe('Shared.hot AG Grid clipboard + selection behaviors', () => {
  const fixture = setupHotAggridClipboardFixture();

  // Exercise the same explicit owner contract as mounted component tables.
  // The standalone grid mock is not a substitute for a workspace history.
  const createOwnedTable = (container, dimensions, schedule, options) => {
    const tab = {
      id: 'clipboard-undo-owner',
      type: 'box',
      payload: { type: 'box', data: options.data.map(row => row.slice()) }
    };
    window.Main = {
      session: {
        workspaceState: { tabs: [tab] },
        getActiveTab: () => tab,
        updateTabPayload: (owner, update) => {
          expect(owner).toBe(tab);
          owner.payload = update(owner.payload) || owner.payload;
          return true;
        },
        commitTabPayload: (owner, payload) => {
          expect(owner).toBe(tab);
          owner.payload = payload;
          return true;
        },
        markTabUserModified: () => true
      },
      components: { registry: { box: {} } }
    };
    container.dataset.workspaceTabId = tab.id;
    container.dataset.componentType = tab.type;
    const table = fixture.createTable(container, dimensions, schedule, options);
    expect(table.__workspaceTabId).toBe(tab.id);
    return table;
  };


  test('undo after cut+paste restores both source and destination', async () => {
    const Shared = global.window.Shared;
    const container = document.createElement('div');
    container.id = 'agUndoMoveHot';
    document.body.appendChild(container);

    let clipboardText = '';
    global.window.navigator.clipboard = {
      writeText: jest.fn(async text => {
        clipboardText = text;
      })
    };

    const hot = createOwnedTable(
      container,
      { rows: 3, cols: 3 },
      () => {},
      {
        debugLabel: 'ag-undo-move',
        data: [
          ['H1', 'H2', 'H3'],
          ['A', '', ''],
          ['', '', '']
        ]
      }
    );

    hot.selectCell(1, 0);

    const cutEvt = new global.window.KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      key: 'x',
      ctrlKey: true
    });
    container.dispatchEvent(cutEvt);
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(clipboardText.trim()).toBe('A');
    expect(hot.getDataAtCell(1, 0)).toBe('');

    hot.selectCell(1, 1);
    const pasteEvt = new global.window.Event('paste', { bubbles: true, cancelable: true });
    pasteEvt.clipboardData = { getData: () => clipboardText };
    container.dispatchEvent(pasteEvt);

    expect(hot.getDataAtCell(1, 1)).toBe('A');
    expect(hot.getDataAtCell(1, 0)).toBe('');

    expect(typeof hot.undo).toBe('function');
    const undoResult = fixture.undoUntil(Shared.undoManager, () => (
      hot.getDataAtCell(1, 0) === 'A'
      && hot.getDataAtCell(1, 1) === ''
    ));
    expect(undoResult.reached).toBe(true);
  });

  test('undo after cut without paste restores the cleared source range', async () => {
    const Shared = global.window.Shared;
    const container = document.createElement('div');
    container.id = 'agUndoCutOnlyHot';
    document.body.appendChild(container);

    global.window.navigator.clipboard = {
      writeText: jest.fn(async () => {})
    };

    const hot = createOwnedTable(
      container,
      { rows: 4, cols: 4 },
      () => {},
      {
        debugLabel: 'ag-undo-cut-only',
        data: [
          ['H1', 'H2', 'H3', 'H4'],
          ['A', 'B', '', ''],
          ['C', 'D', '', ''],
          ['', '', '', '']
        ]
      }
    );

    hot.selectCell(1, 0, 2, 1);

    const cutEvt = new global.window.KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      key: 'x',
      ctrlKey: true
    });
    container.dispatchEvent(cutEvt);
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(hot.getDataAtCell(1, 0)).toBe('');
    expect(hot.getDataAtCell(1, 1)).toBe('');
    expect(hot.getDataAtCell(2, 0)).toBe('');
    expect(hot.getDataAtCell(2, 1)).toBe('');

    const undoResult = fixture.undoUntil(Shared.undoManager, () => (
      hot.getDataAtCell(1, 0) === 'A'
      && hot.getDataAtCell(1, 1) === 'B'
      && hot.getDataAtCell(2, 0) === 'C'
      && hot.getDataAtCell(2, 1) === 'D'
    ));
    expect(undoResult.reached).toBe(true);
  });

  test('large paste undo restores the original table dimensions as one compact step', () => {
    const Shared = global.window.Shared;
    const tab = {
      id: 'workspace-undo-large-paste',
      type: 'box',
      payload: { type: 'box', data: [['old', '', ''], ['', '', '']] }
    };
    global.window.Main = {
      session: {
        workspaceState: { tabs: [tab] },
        getActiveTab: () => tab,
        updateTabPayload: jest.fn((ownerTab, updater) => {
          ownerTab.payload = updater(ownerTab.payload) || ownerTab.payload;
          return true;
        }),
        commitTabPayload: jest.fn((ownerTab, payload) => {
          ownerTab.payload = payload;
          return true;
        }),
        markTabUserModified: jest.fn(() => true)
      },
      components: { registry: { box: {} } }
    };
    const container = document.createElement('div');
    container.id = 'agUndoLargePasteHot';
    container.dataset.workspaceTabId = tab.id;
    container.dataset.componentType = tab.type;
    document.body.appendChild(container);

    const hot = fixture.createTable(
      container,
      { rows: 2, cols: 3 },
      () => {},
      {
        debugLabel: 'ag-undo-large-paste',
        data: [['old', '', ''], ['', '', '']]
      }
    );
    const originalData = hot.getSourceData().map(row => row.slice());
    const originalCols = hot.countCols();
    expect(hot.__workspaceTabId).toBe(tab.id);
    const rows = 2100;
    const text = Array.from({ length: rows }, (_, row) => `value-${row}`).join('\n');
    hot.selectCell(0, 0);
    const pasteEvent = new global.window.Event('paste', { bubbles: true, cancelable: true });
    pasteEvent.clipboardData = { getData: () => text };
    container.dispatchEvent(pasteEvent);

    expect(hot.countRows()).toBe(rows);
    expect(hot.getDataAtCell(rows - 1, 0)).toBe(`value-${rows - 1}`);
    expect(global.window.Main.session.commitTabPayload).toHaveBeenCalled();
    expect(tab.payload.data).toHaveLength(rows);
    expect(Shared.undoManager.undo()).toBe(true);
    expect(hot.countRows()).toBe(2);
    expect(hot.countCols()).toBe(originalCols);
    expect(hot.getSourceData()).toEqual(originalData);
    expect(tab.payload.data).toHaveLength(2);

    expect(Shared.undoManager.redo()).toBe(true);
    expect(hot.countRows()).toBe(rows);
    expect(hot.getDataAtCell(rows - 1, 0)).toBe(`value-${rows - 1}`);
    expect(tab.payload.data).toHaveLength(rows);
  });

  test('global undo after cut+paste restores the moved block as a single step', async () => {
    const Shared = global.window.Shared;
    const undoManager = Shared.undoManager;
    const container = document.createElement('div');
    container.id = 'agUndoMoveGlobalHot';
    document.body.appendChild(container);

    let clipboardText = '';
    global.window.navigator.clipboard = {
      writeText: jest.fn(async text => {
        clipboardText = text;
      })
    };

    const hot = createOwnedTable(
      container,
      { rows: 4, cols: 4 },
      () => {},
      {
        debugLabel: 'ag-undo-move-global',
        data: [
          ['H1', 'H2', 'H3', 'H4'],
          ['A', 'B', '', ''],
          ['C', 'D', '', ''],
          ['', '', '', '']
        ]
      }
    );

    hot.selectCell(1, 0, 2, 1);

    const cutEvt = new global.window.KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      key: 'x',
      ctrlKey: true
    });
    container.dispatchEvent(cutEvt);
    await new Promise(resolve => setTimeout(resolve, 0));

    hot.selectCell(1, 2);
    const pasteEvt = new global.window.Event('paste', { bubbles: true, cancelable: true });
    pasteEvt.clipboardData = { getData: () => clipboardText };
    container.dispatchEvent(pasteEvt);
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(hot.getDataAtCell(1, 0)).toBe('');
    expect(hot.getDataAtCell(1, 1)).toBe('');
    expect(hot.getDataAtCell(2, 0)).toBe('');
    expect(hot.getDataAtCell(2, 1)).toBe('');
    expect(hot.getDataAtCell(1, 2)).toBe('A');
    expect(hot.getDataAtCell(1, 3)).toBe('B');
    expect(hot.getDataAtCell(2, 2)).toBe('C');
    expect(hot.getDataAtCell(2, 3)).toBe('D');

    const undoResult = fixture.undoUntil(undoManager, () => (
      hot.getDataAtCell(1, 0) === 'A'
      && hot.getDataAtCell(1, 1) === 'B'
      && hot.getDataAtCell(2, 0) === 'C'
      && hot.getDataAtCell(2, 1) === 'D'
      && hot.getDataAtCell(1, 2) === ''
      && hot.getDataAtCell(1, 3) === ''
      && hot.getDataAtCell(2, 2) === ''
      && hot.getDataAtCell(2, 3) === ''
    ));
    expect(undoResult.reached).toBe(true);

    const redoResult = fixture.redoUntil(undoManager, () => (
      hot.getDataAtCell(1, 0) === ''
      && hot.getDataAtCell(1, 1) === ''
      && hot.getDataAtCell(2, 0) === ''
      && hot.getDataAtCell(2, 1) === ''
      && hot.getDataAtCell(1, 2) === 'A'
      && hot.getDataAtCell(1, 3) === 'B'
      && hot.getDataAtCell(2, 2) === 'C'
      && hot.getDataAtCell(2, 3) === 'D'
    ));
    expect(redoResult.reached).toBe(true);
  });

  test('Ctrl+Z inside the grid follows the shared global undo order', async () => {
    const Shared = global.window.Shared;
    const undoManager = Shared.undoManager;
    const container = document.createElement('div');
    container.id = 'agUndoBridgeHot';
    document.body.appendChild(container);

    let clipboardText = '';
    global.window.navigator.clipboard = {
      writeText: jest.fn(async text => {
        clipboardText = text;
      })
    };

    const hot = createOwnedTable(
      container,
      { rows: 4, cols: 4 },
      () => {},
      {
        debugLabel: 'ag-undo-bridge',
        data: [
          ['H1', 'H2', 'H3', 'H4'],
          ['A', 'B', '', ''],
          ['C', 'D', '', ''],
          ['', '', '', '']
        ]
      }
    );

    hot.selectCell(1, 0, 2, 1);
    container.dispatchEvent(new global.window.KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      key: 'x',
      ctrlKey: true
    }));
    await new Promise(resolve => setTimeout(resolve, 0));

    hot.selectCell(1, 2);
    const pasteEvt = new global.window.Event('paste', { bubbles: true, cancelable: true });
    pasteEvt.clipboardData = { getData: () => clipboardText };
    container.dispatchEvent(pasteEvt);

    expect(hot.getDataAtCell(1, 0)).toBe('');
    expect(hot.getDataAtCell(1, 2)).toBe('A');

    let marker = 'after';
    undoManager.record({
      label: 'manual:later-entry',
      scope: 'manual',
      undo: () => {
        marker = 'before';
        return true;
      },
      redo: () => {
        marker = 'after';
        return true;
      }
    });

    expect(undoManager.performCommand('undo', { target: container })).toBe(true);

    expect(marker).toBe('before');
    expect(hot.getDataAtCell(1, 0)).toBe('');
    expect(hot.getDataAtCell(1, 2)).toBe('A');

    const undoMoveResult = fixture.undoUntil(undoManager, () => (
      hot.getDataAtCell(1, 0) === 'A'
      && hot.getDataAtCell(1, 1) === 'B'
      && hot.getDataAtCell(2, 0) === 'C'
      && hot.getDataAtCell(2, 1) === 'D'
      && hot.getDataAtCell(1, 2) === ''
      && hot.getDataAtCell(1, 3) === ''
      && hot.getDataAtCell(2, 2) === ''
      && hot.getDataAtCell(2, 3) === ''
    ));
    expect(undoMoveResult.reached).toBe(true);
  });

  test('replacement undo restores the source settings captured by that exact table entry', () => {
    const Shared = global.window.Shared;
    const container = document.createElement('div');
    document.body.appendChild(container);
    let selected = ['initial'];
    const hot = createOwnedTable(container, { rows: 3, cols: 3 }, () => {}, {
      debugLabel: 'source-settings-history',
      data: [['initial'], [1]],
      hotOptions: {
        afterLoadData(transaction){
          if(transaction?.structureOperation === 'replace') selected = [hot.getDataAtCell(0, 0)];
        },
        captureSourceStructureState: () => ({ selected: selected.slice() }),
        restoreSourceStructureState: snapshot => { selected = snapshot.selected.slice(); }
      }
    });
    hot.loadData([['recorded'], [2]], { recordUndo: true });
    // This later unrecorded load must not hijack the earlier entry's settings.
    hot.loadData([['unrecorded'], [3]], { recordUndo: false });
    expect(selected).toEqual(['unrecorded']);
    expect(Shared.undoManager.undo()).toBe(true);
    expect(hot.getDataAtCell(0, 0)).toBe('initial');
    expect(selected).toEqual(['initial']);
    expect(Shared.undoManager.redo()).toBe(true);
    expect(hot.getDataAtCell(0, 0)).toBe('recorded');
    expect(selected).toEqual(['recorded']);
  });

  describe('shared asynchronous clipboard write ownership',()=>{
    const setup = () => {
      const container=document.createElement('div');
      document.body.appendChild(container);
      const table=createOwnedTable(container,{rows:4,cols:3},()=>{},{
        debugLabel:'async-clipboard-owner',data:[['Header','Second','Third'],['A','B',''],['C','D',''],['','','']]
      });
      const tab=window.Main.session.getActiveTab();
      const pending=[];
      window.navigator.clipboard={writeText:jest.fn(text=>new Promise(resolve=>pending.push({text,resolve})))};
      const start=(key,row=1,col=0)=>{
        table.selectCell(row,col);
        container.dispatchEvent(new window.KeyboardEvent('keydown',{bubbles:true,cancelable:true,key,ctrlKey:true}));
        expect(pending.length).toBeGreaterThan(0);
        return pending[pending.length-1];
      };
      const settle=async operation=>{operation.resolve();await new Promise(resolve=>setTimeout(resolve,0));};
      return {table,tab,start,settle};
    };
    test('a pending cut does not erase a newer source revision',async()=>{
      const {table,tab,start,settle}=setup();
      const operation=start('x');
      expect(operation.text).toBe('A');
      table.setDataAtCell(1,0,'NEW','edit');
      await settle(operation);
      expect(table.getDataAtCell(1,0)).toBe('NEW');
      expect(tab.payload.data[1][0]).toBe('NEW');
      expect(window.Shared.undoManager.undo()).toBe(true);
      expect(table.getDataAtCell(1,0)).toBe('A');
    });
    test('a pending cut cannot clear a different row after the visual order changes',async()=>{
      const {table,start,settle}=setup();
      let order=[0,1,2,3];
      fixture.capturedApi.getDisplayedRowCount=()=>order.length;
      fixture.capturedApi.getDisplayedRowAtIndex=i=>({data:{__rowIndex:order[i]}});
      const operation=start('x');
      expect(operation.text).toBe('A');
      order=[0,2,1,3];
      await settle(operation);
      expect(table.getSourceData()[1][0]).toBe('A');
      expect(table.getSourceData()[2][0]).toBe('C');
    });
    test('a pending cut cannot mutate an owner after a same-type activation',async()=>{
      const {table,tab,start,settle}=setup();
      const operation=start('x');
      const sibling={id:'sibling',type:tab.type,payload:{type:tab.type,data:[['S'],['OTHER']]}};
      window.Main.session.workspaceState.tabs.push(sibling);
      window.Main.session.getActiveTab=()=>sibling;
      await settle(operation);
      expect(table.getSourceData()[1][0]).toBe('A');
      expect(tab.payload.data[1][0]).toBe('A');
      expect(sibling.payload.data[1][0]).toBe('OTHER');
    });
    test('a later copy supersedes an earlier unresolved cut',async()=>{
      const {table,start,settle}=setup();
      const cut=start('x');
      const copy=start('c',1,1);
      expect(copy.text).toBe('B');
      await settle(copy);
      await settle(cut);
      expect(table.getSourceData()[1].slice(0,2)).toEqual(['A','B']);
      expect(window.Shared.hot.__pendingClipboardMove).toBeNull();
    });
    test('a successful cut retains physical undo identity when displayed rows change during publication',async()=>{
      const {table,start,settle}=setup();
      let order=[0,1,2,3];
      fixture.capturedApi.getDisplayedRowCount=()=>order.length;
      fixture.capturedApi.getDisplayedRowAtIndex=i=>({data:{__rowIndex:order[i]}});
      const operation=start('x');
      expect(operation.text).toBe('A');
      table.addHook('afterChange',(_changes,source)=>{
        if(source==='cut') order=[0,2,1,3];
      });
      await settle(operation);
      expect(table.getSourceData()[1][0]).toBe('');
      expect(table.getSourceData()[2][0]).toBe('C');
      expect(window.Shared.undoManager.undo()).toBe(true);
      expect(table.getSourceData()[1][0]).toBe('A');
      expect(table.getSourceData()[2][0]).toBe('C');
      expect(window.Shared.undoManager.redo()).toBe(true);
      expect(table.getSourceData()[1][0]).toBe('');
      expect(table.getSourceData()[2][0]).toBe('C');
    });
  });

});
