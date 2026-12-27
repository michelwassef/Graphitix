'use strict';
const { loadFreshLifecycle } = require('../../test-support/componentLifecycleTestSetup');
let lc;
const loadFresh = () => { lc = loadFreshLifecycle(); };

describe('componentLifecycle — diffPayload / validatePayload / normalizePayloadEnvelope', () => {
  beforeEach(loadFresh);

  test('diffPayload: identical payloads → ok:true, no changedPaths', () => {
    const p = { config: { x: 1 }, data: [1, 2, 3] };
    const result = lc.diffPayload(p, p);
    expect(result.ok).toBe(true);
    expect(result.changedPaths).toHaveLength(0);
  });

  test('diffPayload: different config value → ok:false, changedPaths non-empty', () => {
    const before = { config: { x: 1 } };
    const after = { config: { x: 2 } };
    const result = lc.diffPayload(before, after);
    expect(result.ok).toBe(false);
    expect(result.changedPaths.length).toBeGreaterThan(0);
  });

  test('diffPayload: extra key in after → changedPaths includes it', () => {
    const before = { config: {} };
    const after = { config: {}, newKey: 'added' };
    const result = lc.diffPayload(before, after);
    expect(result.ok).toBe(false);
  });

  test('validatePayload: non-object → error payload-not-object', () => {
    const result = lc.validatePayload('not-an-object');
    expect(result.ok).toBe(false);
    expect(result.errors).toContain('payload-not-object');
  });

  test('validatePayload: valid object → ok:true', () => {
    expect(lc.validatePayload({ config: {} }).ok).toBe(true);
  });

  test('validatePayload: type mismatch with descriptor componentKey → error', () => {
    const result = lc.validatePayload({ type: 'scatter' }, { componentKey: 'box' });
    expect(result.ok).toBe(false);
    expect(result.errors.some(e => e.includes('payload-type-mismatch'))).toBe(true);
  });

  test('validatePayload: custom validator returning false → error', () => {
    const descriptor = { validatePayload: () => false };
    const result = lc.validatePayload({ config: {} }, descriptor);
    expect(result.ok).toBe(false);
    expect(result.errors).toContain('custom-validator-failed');
  });

  test('normalizePayloadEnvelope: extracts config and data', () => {
    const payload = { config: { colors: ['red'] }, data: [1, 2] };
    const result = lc.normalizePayloadEnvelope(payload);
    expect(result.config).toEqual({ colors: ['red'] });
    expect(result.data).toEqual([1, 2]);
  });

  test('normalizePayloadEnvelope: null payload defaults gracefully', () => {
    const result = lc.normalizePayloadEnvelope(null);
    expect(result.version).toBe(3);
    expect(result.data).toBeNull();
    expect(result.config).toEqual({});
  });

  test('normalizePayloadEnvelope: clones objects (not same reference)', () => {
    const original = { config: { x: 1 }, data: [1] };
    const result = lc.normalizePayloadEnvelope(original);
    expect(result.config).not.toBe(original.config);
    expect(result.data).not.toBe(original.data);
  });
});

describe('componentLifecycle — createAsyncScope', () => {
  beforeEach(loadFresh);

  test('isCurrent true for fresh getMeta token', () => {
    const scope = lc.createAsyncScope('box');
    const meta = scope.getMeta({ tabId: 'tab1' });
    expect(scope.isCurrent(meta)).toBe(true);
  });

  test('nextToken increments generation; old token becomes stale', () => {
    const scope = lc.createAsyncScope('box');
    const old = scope.getMeta({ tabId: 'tab1' });
    scope.nextToken({ tabId: 'tab1' });
    expect(scope.isCurrent(old)).toBe(false);
  });

  test('nextToken result is current', () => {
    const scope = lc.createAsyncScope('box');
    const token = scope.nextToken({ tabId: 'tab1' });
    expect(scope.isCurrent(token)).toBe(true);
  });

  test('cancelAllForTab invalidates current meta for that tab', () => {
    const scope = lc.createAsyncScope('box');
    const meta = scope.getMeta({ tabId: 'tab1' });
    expect(scope.isCurrent(meta)).toBe(true);
    scope.cancelAllForTab('tab1');
    expect(scope.isCurrent(meta)).toBe(false);
  });

  test('cancelAllForTab for other tab does not affect this tab', () => {
    const scope = lc.createAsyncScope('box');
    const meta = scope.getMeta({ tabId: 'tab1' });
    scope.cancelAllForTab('tab2');
    expect(scope.isCurrent(meta)).toBe(true);
  });

  test('separate scopes have independent generations', () => {
    const s1 = lc.createAsyncScope('box');
    const s2 = lc.createAsyncScope('scatter');
    const m1 = s1.getMeta({ tabId: 'tab1' });
    s2.nextToken({ tabId: 'tab1' });
    expect(s1.isCurrent(m1)).toBe(true);
  });

  test('missing tab id is rejected instead of using a global scope', () => {
    const scope = lc.createAsyncScope('box');
    expect(() => scope.getMeta({})).toThrow(/requires an explicit tab id/);
    expect(() => scope.nextToken({})).toThrow(/requires an explicit tab id/);
    expect(() => scope.cancelAllForTab()).toThrow(/requires an explicit tab id/);
  });

  test('runPromise suppresses stale completion callbacks after tab cancellation', async () => {
    const scope = lc.createAsyncScope('box');
    const onResolve = jest.fn();
    const token = scope.nextToken({ tabId: 'tab1', reason: 'stats-worker' });
    const wrapped = scope.runPromise(token, Promise.resolve('done'), onResolve);

    scope.cancelAllForTab('tab1', 'deactivate-tab');

    await expect(wrapped).resolves.toBe('done');
    expect(onResolve).not.toHaveBeenCalled();
  });

  test('async result acceptance remains busy until its asynchronous publication finishes', async () => {
    const scope = lc.createAsyncScope('box');
    const token = scope.getMeta({tabId:'tab-a'});
    let publish;
    const publication = new Promise(resolve => { publish=resolve; });
    const started = jest.fn(() => publication);
    const wrapped = scope.runPromise(token,Promise.resolve('result'),started);
    await Promise.resolve();
    expect(started).toHaveBeenCalledTimes(1);
    expect(scope.snapshot('tab-a').idle).toBe(false);
    expect(scope.snapshot('tab-b').idle).toBe(true);
    publish('accepted');
    await expect(wrapped).resolves.toBe('accepted');
    expect(scope.snapshot('tab-a').idle).toBe(true);
  });

  test('scheduled asynchronous publication participates in the shared snapshot barrier', async () => {
    jest.useFakeTimers();
    const originalRequestAnimationFrame = global.requestAnimationFrame;
    const originalCancelAnimationFrame = global.cancelAnimationFrame;
    global.requestAnimationFrame = cb => setTimeout(cb,0);
    global.cancelAnimationFrame = id => clearTimeout(id);
    try{
      const owner={type:'survival',isIdleForSnapshot:()=>true};
      let finish;
      const draw = new Promise(resolve=>{finish=resolve;});
      const schedule=lc.createTabScopedFrameDebouncer(owner,'survival',()=>draw);
      const meta={componentKey:'survival',tabId:'tab-a'};
      schedule(meta);
      expect(lc.isPublicationSettled(owner,meta).ok).toBe(false);
      jest.runOnlyPendingTimers();
      expect(lc.isPublicationSettled(owner,meta).ok).toBe(false);
      expect(lc.isPublicationSettled(owner,{...meta,tabId:'tab-b'}).ok).toBe(true);
      const ready=lc.awaitReadyForSnapshot(owner,{...meta,settleFrames:0,timeoutMs:1000});
      finish(true);
      await expect(ready).resolves.toMatchObject({ok:true,tabId:'tab-a'});
      expect(lc.isPublicationSettled(owner,meta).ok).toBe(true);
    }finally{
      global.requestAnimationFrame=originalRequestAnimationFrame;
      global.cancelAnimationFrame=originalCancelAnimationFrame;
      jest.useRealTimers();
    }
  });

  test.each(['frame', 'timeout', 'cancel-frame', 'cancel-timeout', 'cancel-owner'])(
    'snapshot readiness wakes when the last owner %s barrier is released',
    async operation => {
      jest.useFakeTimers();
      try{
        const scope = lc.createAsyncScope('line');
        const owner = {type:'line',__asyncScope:scope,isIdleForSnapshot:()=>true};
        const meta = {componentKey:'line',tabId:'tab-a',reason:'legend-layout'};
        const peer = {...meta,tabId:'tab-b'};
        const finishPeer = jest.fn();
        scope.setTimeout(peer,finishPeer,900);
        const callback = jest.fn();
        const frame = operation === 'frame' || operation === 'cancel-frame';
        const handle = frame
          ? scope.requestAnimationFrame(meta,callback)
          : scope.setTimeout(meta,callback,operation === 'timeout' ? 16 : 900);
        let accept;
        const publication = scope.runPromise(meta,new Promise(resolve=>{accept=resolve;}));
        const settled = jest.fn();
        const ready = lc.awaitReadyForSnapshot(owner,{...meta,timeoutMs:1000,settleFrames:1}).then(settled);
        accept(true);
        await publication;
        expect(scope.snapshot(meta.tabId).idle).toBe(false);
        expect(settled).not.toHaveBeenCalled();
        if(operation === 'cancel-frame') scope.cancelAnimationFrame(handle);
        if(operation === 'cancel-timeout') scope.clearTimeout(handle);
        if(operation === 'cancel-owner') scope.cancelAllForTab(meta.tabId);
        await jest.advanceTimersByTimeAsync(80);
        expect(scope.snapshot(meta.tabId).idle).toBe(true);
        expect(scope.snapshot(peer.tabId).idle).toBe(false);
        expect(settled).toHaveBeenCalledWith(expect.objectContaining({ok:true,tabId:meta.tabId}));
        expect(callback).toHaveBeenCalledTimes(operation.startsWith('cancel') ? 0 : 1);
        expect(finishPeer).not.toHaveBeenCalled();
        await ready;
      }finally{
        jest.useRealTimers();
      }
    }
  );

  test('setTimeout suppresses stale callbacks after tab cancellation', () => {
    jest.useFakeTimers();
    try{
      const scope = lc.createAsyncScope('pca');
      const callback = jest.fn();

      scope.setTimeout({ tabId: 'tab1', reason: 'activation-retry' }, callback, 20);
      scope.cancelAllForTab('tab1', 'deactivate-tab');
      jest.runOnlyPendingTimers();

      expect(callback).not.toHaveBeenCalled();
    }finally{
      jest.useRealTimers();
    }
  });

  test('requestAnimationFrame suppresses callbacks invalidated by a newer token', () => {
    jest.useFakeTimers();
    const originalRequestAnimationFrame = global.requestAnimationFrame;
    const originalCancelAnimationFrame = global.cancelAnimationFrame;
    global.requestAnimationFrame = cb => setTimeout(cb, 0);
    global.cancelAnimationFrame = id => clearTimeout(id);
    try{
      const scope = lc.createAsyncScope('pca');
      const callback = jest.fn();

      scope.requestAnimationFrame({ tabId: 'tab1', reason: 'overlay-frame' }, callback);
      scope.nextToken({ tabId: 'tab1', reason: 'new-data-draw' });
      jest.runOnlyPendingTimers();

      expect(callback).not.toHaveBeenCalled();
    }finally{
      global.requestAnimationFrame = originalRequestAnimationFrame;
      global.cancelAnimationFrame = originalCancelAnimationFrame;
      jest.useRealTimers();
    }
  });

  test('tab-scoped frame debouncer keeps same-component tabs independent', () => {
    jest.useFakeTimers();
    const originalRequestAnimationFrame = global.requestAnimationFrame;
    const originalCancelAnimationFrame = global.cancelAnimationFrame;
    global.requestAnimationFrame = cb => setTimeout(cb, 0);
    global.cancelAnimationFrame = id => clearTimeout(id);
    try{
      const component = { __componentKey: 'box' };
      const callback = jest.fn();
      const debounced = lc.createTabScopedFrameDebouncer(component, 'box', meta => callback(meta.tabId), {
        reason: 'unit-tab-frame-debounce'
      });

      debounced({ tabId: 'tab-a', reason: 'unit-tab-a' });
      debounced({ tabId: 'tab-b', reason: 'unit-tab-b' });
      jest.runOnlyPendingTimers();

      expect(callback).toHaveBeenCalledTimes(2);
      expect(callback).toHaveBeenCalledWith('tab-a');
      expect(callback).toHaveBeenCalledWith('tab-b');
    }finally{
      global.requestAnimationFrame = originalRequestAnimationFrame;
      global.cancelAnimationFrame = originalCancelAnimationFrame;
      jest.useRealTimers();
    }
  });

  test('resize draws stay live through pointer start and move phases', () => {
    jest.useFakeTimers();
    const originalRequestAnimationFrame = global.requestAnimationFrame;
    const originalCancelAnimationFrame = global.cancelAnimationFrame;
    global.requestAnimationFrame = cb => setTimeout(cb, 0);
    global.cancelAnimationFrame = id => clearTimeout(id);
    try{
      const callback = jest.fn();
      const debounced = lc.createTabScopedFrameDebouncer({ __componentKey: 'scatter' }, 'scatter', callback);

      debounced({ tabId: 'tab-a', reason: 'resize', resizePhase: 'start' });
      jest.runOnlyPendingTimers();
      expect(callback).toHaveBeenCalledTimes(1);
      expect(callback).toHaveBeenLastCalledWith(expect.objectContaining({ resizePhase: 'start' }));

      debounced({ tabId: 'tab-a', reason: 'resize', resizePhase: 'move' });
      jest.runOnlyPendingTimers();

      expect(callback).toHaveBeenCalledTimes(2);
      expect(callback).toHaveBeenLastCalledWith(expect.objectContaining({ resizePhase: 'move' }));
    }finally{
      global.requestAnimationFrame = originalRequestAnimationFrame;
      global.cancelAnimationFrame = originalCancelAnimationFrame;
      jest.useRealTimers();
    }
  });

  test('tab-scoped frame debouncer reports terminal stale discards to the owner', () => {
    jest.useFakeTimers();
    const originalRequestAnimationFrame = global.requestAnimationFrame;
    const originalCancelAnimationFrame = global.cancelAnimationFrame;
    global.requestAnimationFrame = cb => setTimeout(cb, 0);
    global.cancelAnimationFrame = id => clearTimeout(id);
    try{
      const component = { __componentKey: 'roc' };
      const callback = jest.fn();
      const onStaleDiscard = jest.fn();
      const debounced = lc.createTabScopedFrameDebouncer(component, 'roc', callback, {
        reason: 'unit-roc-frame-discard',
        onStaleDiscard
      });

      debounced({ tabId: 'tab-a', drawGeneration: 7, reason: 'scheduled-roc' });
      component.__asyncScope.nextToken({ tabId: 'tab-a', reason: 'owner-generation-advanced' });
      jest.runOnlyPendingTimers();

      expect(callback).not.toHaveBeenCalled();
      expect(onStaleDiscard).toHaveBeenCalledTimes(1);
      expect(onStaleDiscard).toHaveBeenCalledWith(expect.objectContaining({
        componentKey: 'roc',
        tabId: 'tab-a',
        args: [expect.objectContaining({ drawGeneration: 7, reason: 'scheduled-roc' })]
      }));
    }finally{
      global.requestAnimationFrame = originalRequestAnimationFrame;
      global.cancelAnimationFrame = originalCancelAnimationFrame;
      jest.useRealTimers();
    }
  });

  test('tab-scoped frame debouncer can requeue current owner work after a stale generation', () => {
    jest.useFakeTimers();
    const originalRequestAnimationFrame = global.requestAnimationFrame;
    const originalCancelAnimationFrame = global.cancelAnimationFrame;
    global.requestAnimationFrame = cb => setTimeout(cb, 0);
    global.cancelAnimationFrame = id => clearTimeout(id);
    try{
      const component = { __componentKey: 'heatmap' };
      const callback = jest.fn();
      const shouldRetryStale = jest.fn(() => true);
      const debounced = lc.createTabScopedFrameDebouncer(component, 'heatmap', callback, {
        reason: 'unit-heatmap-frame-retry',
        retryOnStale: true,
        shouldRetryStale
      });

      debounced({ tabId: 'tab-a', reason: 'heavy-paste' });
      component.__asyncScope.nextToken({ tabId: 'tab-a', reason: 'payload-commit' });
      jest.runOnlyPendingTimers();
      jest.runOnlyPendingTimers();

      expect(shouldRetryStale).toHaveBeenCalledTimes(1);
      expect(callback).toHaveBeenCalledTimes(1);
      expect(callback).toHaveBeenCalledWith(expect.objectContaining({
        tabId: 'tab-a',
        reason: 'heavy-paste'
      }));
    }finally{
      global.requestAnimationFrame = originalRequestAnimationFrame;
      global.cancelAnimationFrame = originalCancelAnimationFrame;
      jest.useRealTimers();
    }
  });

  test('tab-scoped frame debouncer is cancelled with the owning async scope', () => {
    jest.useFakeTimers();
    const originalRequestAnimationFrame = global.requestAnimationFrame;
    const originalCancelAnimationFrame = global.cancelAnimationFrame;
    global.requestAnimationFrame = cb => setTimeout(cb, 0);
    global.cancelAnimationFrame = id => clearTimeout(id);
    try{
      const component = { __componentKey: 'box' };
      const callback = jest.fn();
      const debounced = lc.createTabScopedFrameDebouncer(component, 'box', callback, {
        reason: 'unit-tab-frame-debounce-cancel'
      });

      debounced({ tabId: 'tab-a', reason: 'unit-tab-a' });
      component.__asyncScope.cancelAllForTab('tab-a', 'unit-dispose');
      jest.runOnlyPendingTimers();

      expect(callback).not.toHaveBeenCalled();
    }finally{
      global.requestAnimationFrame = originalRequestAnimationFrame;
      global.cancelAnimationFrame = originalCancelAnimationFrame;
      jest.useRealTimers();
    }
  });
});
