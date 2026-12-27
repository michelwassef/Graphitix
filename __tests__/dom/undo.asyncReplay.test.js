describe('Asynchronous owner history replay', () => {
  let undo, workspace;
  const deferred = () => {
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    return {promise, resolve};
  };
  beforeEach(() => {
    jest.resetModules();
    window.Shared = {};
    global.Shared = window.Shared;
    workspace = { tabs: [{id:'a'},{id:'b'}], documentGeneration:1 };
    window.Main = {session:{workspaceState:workspace,getActiveTab:()=>workspace.tabs[0]}};
    require('../../js/shared/undo.js');
    undo = window.Shared.undoManager;
  });
  afterEach(() => { delete window.Main; });
  const info = () => undo.getTabHistoryInfo('a');

  test('reserves the selected entry and commits the pointer only after successful activation', async () => {
    const gate = deferred();
    const apply = jest.fn(async ({isCurrent}) => {
      expect(isCurrent()).toBe(true);
      await gate.promise;
      return isCurrent();
    });
    undo.record({tabId:'a',label:'ordinary',undo:()=>true,redo:()=>true});
    undo.record({tabId:'a',label:'linked owner',async:true,undo:apply,redo:apply});
    const promise = undo.undo({tabId:'a'});
    expect(info().pointer).toBe(1);
    expect(info().canUndo).toBe(false);
    expect(info().canRedo).toBe(false);
    expect(undo.undo({tabId:'b'})).toBe(false);
    expect(undo.performCommand('redo',{tabId:'a',preferBridge:false})).toBe(true);
    gate.resolve();
    await expect(promise).resolves.toBe(true);
    expect(info().pointer).toBe(0);
    expect(await undo.redo({tabId:'a'})).toBe(true);
    expect(info().pointer).toBe(1);
    expect(apply).toHaveBeenCalledTimes(2);
  });

  test('blocked or failed async actions are not skipped', async () => {
    const older = jest.fn(()=>true);
    undo.record({tabId:'a',undo:older,redo:older});
    undo.record({tabId:'a',async:true,undo:async()=>false,redo:async()=>true});
    expect(await undo.undo({tabId:'a'})).toBe(false);
    expect(info().pointer).toBe(1);
    expect(info().canUndo).toBe(true);
    expect(older).not.toHaveBeenCalled();
  });

  test('document replacement cancels an outstanding reservation without changing successor history', async () => {
    const gate = deferred(), publish = jest.fn();
    undo.record({tabId:'a',async:true,undo:async ({isCurrent})=>{
      await gate.promise;
      if(!isCurrent()) return undo.BLOCKED;
      publish();
      return true;
    }});
    const result = undo.undo({tabId:'a'});
    workspace.documentGeneration++;
    workspace.tabs=[{id:'a'}];
    undo.clearAll();
    undo.record({tabId:'a',label:'successor',undo:()=>true});
    gate.resolve();
    expect(await result).toBe(false);
    expect(publish).not.toHaveBeenCalled();
    expect(info().labels).toEqual(['successor']);
    expect(info().pointer).toBe(0);
  });

  test('a new history branch invalidates pending publication, without discarding the new edit', async () => {
    const gate=deferred(), publish=jest.fn();
    undo.record({tabId:'a',async:true,label:'old',undo:async({isCurrent})=>{
      await gate.promise;
      if(!isCurrent()) return undo.BLOCKED;
      publish();
      return true;
    }});
    const result=undo.undo({tabId:'a'});
    undo.record({tabId:'a',label:'new edit',undo:()=>true});
    gate.resolve();
    expect(await result).toBe(false);
    expect(publish).not.toHaveBeenCalled();
    expect(info().labels).toEqual(['old','new edit']);
    expect(info().pointer).toBe(1);
  });

  test('detaching an owner releases topology entries once without clearing unrelated edits', () => {
    const dispose = jest.fn();
    const release = undo.registerSharedScope('dataset', () => ['a','b']);
    undo.record({tabId:'a',label:'source style',undo:()=>true});
    undo.record({tabId:'a',sharedScope:'dataset',async:true,label:'create',ownerIds:['a','b'],onDiscard:dispose,undo:async()=>true});
    undo.record({tabId:'b',label:'target style',undo:()=>true});
    expect(undo.discardOwnerTopology('b')).toBe(1);
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(info().labels).toEqual(['source style']);
    expect(undo.getTabHistoryInfo('b').labels).toEqual(['target style']);
    release();
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  test('detachment retires only source-dependent local history and preserves remaining shared history', () => {
    const sourceUndo = jest.fn(()=>true), graphUndo = jest.fn(()=>true), sharedUndo = jest.fn(()=>true);
    const release = undo.registerSharedScope('dataset', () => ['b']);
    undo.record({tabId:'a',label:'old table',sourceHistory:true,undo:sourceUndo});
    undo.record({tabId:'a',label:'old graph style',undo:graphUndo});
    const tx=undo.beginTransaction({tabId:'a',label:'atomic source transaction'});
    undo.record({tabId:'a',sourceHistory:true,undo:sourceUndo});
    undo.record({tabId:'a',undo:sourceUndo});
    undo.commitTransaction(tx);
    undo.record({tabId:'b',label:'sibling source history',sourceHistory:true,undo:sourceUndo});
    undo.record({tabId:'b',label:'shared edit',sharedScope:'dataset',undo:sharedUndo});
    expect(undo.discardOwnerTopology('a')).toBe(2);
    expect(info().labels).toEqual(['old graph style']);
    expect(undo.undo({tabId:'a'})).toBe(true);
    expect(graphUndo).toHaveBeenCalledTimes(1);
    expect(sourceUndo).not.toHaveBeenCalled();
    expect(undo.undo({tabId:'b'})).toBe(true);
    expect(sharedUndo).toHaveBeenCalledTimes(1);
    expect(undo.getTabHistoryInfo('b').labels).toContain('sibling source history');
    release();
  });

  test('branch replacement releases a retired owner and its private history', async () => {
    const release = undo.registerSharedScope('dataset', () => ['a','b']);
    const dispose = jest.fn(() => undo.clearTab('b'));
    undo.record({tabId:'a',sharedScope:'dataset',async:true,ownerIds:['a','b'],onDiscard:dispose,undo:async()=>true});
    undo.record({tabId:'b',label:'private edit',undo:()=>true});
    expect(await undo.undo({tabId:'a'})).toBe(true);
    workspace.tabs.pop();
    undo.record({tabId:'a',label:'new branch',undo:()=>true});
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(undo.getTabHistoryInfo('b').labels).toEqual([]);
    expect(info().labels).toEqual(['new branch']);
    release();
  });

  test('ordinary history stays synchronous and async entries cannot enter synchronous compound history', () => {
    undo.record({tabId:'a',undo:()=>true,redo:()=>true});
    expect(undo.undo({tabId:'a'})).toBe(true);
    expect(undo.redo({tabId:'a'})).toBe(true);
    const tx=undo.beginTransaction({tabId:'a'});
    expect(()=>undo.record({tabId:'a',async:true,undo:async()=>true})).toThrow(/synchronous transaction/);
    undo.rollbackTransaction(tx);
    expect(info().stackLength).toBe(1);
  });
});

