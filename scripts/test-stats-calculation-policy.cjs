'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/shared/componentLifecycle.js'), 'utf8');
const types = ['box', 'scatter', 'line', 'pie', 'hist', 'roc', 'survival', 'venn'];

// Exercise the real scheduler with a deterministic clock and owner publication
// barrier. No browser, component DOM, or numerical engine is replaced in the
// browser regression suite; this test isolates the cross-component policy.
function fixture(type = 'box', outputsCurrent, invalidateOutputs) {
  const records = new WeakMap();
  const timers = new Map();
  const runs = [];
  const presentations = [];
  const captures = [];
  const tabs = [1, 2].map(n => ({ id: `${type}-${n}`, type, payload: { type }, uiState: {} }));
  let capture = tab => { tab.payloadDirty = false; };
  let active = tabs[0];
  let counter = 0;
  let barrier = async () => ({ ok: true });
  let calculate = async id => policy.project(type, id, 'current', false);
  const workspaceState = { tabs };
  const ensureRecord = tab => {
    if (!records.has(tab)) records.set(tab, {});
    return records.get(tab);
  };
  const context = {
    console, setTimeout(fn, delay) { assert.equal(delay, 300); timers.set(++counter, fn); return counter; },
    clearTimeout(id) { timers.delete(id); },
    Main: { session: { workspaceState, getActiveTab: () => active, markTabUserModified() {},
      persistActiveTabState(tab, options) { captures.push({tab, options}); return capture(tab); } } },
    Shared: {
      workspaceTabs: { ensureSessionRecord: ensureRecord, getSessionRecord: tab => records.get(tab),
        getMountedRoot: tab => ({ querySelector: () => ({ tabId: tab.id }) }) },
      statsReporting: { projectCalculationAction(button, options) {
        presentations.push({ tabId: button.tabId, phase: policy.presentation(type, options.owner).phase });
      } }
    },
    Components: { [type]: { awaitReadyForSnapshot: opts => barrier(opts) } }
  };
  vm.runInNewContext(source, context, { filename: 'componentLifecycle.js' });
  const policy = context.Shared.componentLifecycle.statsCalculation;
  policy.register(type, { buttonId: `${type}ComputeStats`, outputsCurrent, invalidateOutputs, run(id) { runs.push(id); return calculate(id); } });
  const project = (tab, phase = 'ready', disabled = false) => policy.project(type, tab, phase, disabled);
  const flush = async () => {
    const callbacks = [...timers.entries()];
    for (const [id, fn] of callbacks) { if (!timers.delete(id)) continue; await fn(); }
  };
  const switchTo = tab => { policy.pause(active); active = tab; policy.resume(tab); };
  return { tabs, workspaceState, policy, project, runs, presentations, timers, flush, switchTo,
    setBarrier: fn => { barrier = fn; }, setCalculate: fn => { calculate = fn; },
    captures, setCapture: fn => { capture = fn; } };
}

test('committed calculation source checkpoints only its active registered owner', () => {
  for(const type of types){
    const f = fixture(type);
    const [a,b] = f.tabs;
    const prepare = owner => f.policy.prepareCommittedSource(type, owner);
    a.userRevision = 7;
    b.payloadDirty = true;
    assert.equal(prepare(a), true);
    assert.equal(f.captures.length, 0);
    assert.equal(prepare(b), false);
    assert.equal(prepare({...a}), false);
    assert.equal(f.policy.prepareCommittedSource('unregistered', a), false);
    a.payloadDirty = true;
    assert.equal(prepare(a), true);
    assert.equal(f.captures.length, 1);
    assert.equal(f.captures[0].tab, a);
    assert.equal(f.captures[0].options.origin, 'lifecycle');
    assert.equal(f.captures[0].options.snapshotIntent.captureLivePayload, true);
    assert.equal(f.captures[0].options.snapshotIntent.allowSkipLivePayloadCapture, false);
    assert.equal(a.userRevision, 7);
    assert.equal(b.payloadDirty, true);
    a.linkedDatasetProjectionPending = true;
    assert.equal(prepare(a), false);
    assert.equal(f.captures.length, 1);
    a.linkedDatasetProjectionPending = false;
    a.payloadDirty = true;
    f.setCapture(() => true);
    assert.equal(prepare(a), false);
    assert.equal(a.payloadDirty, true);
    f.setCapture(tab => { tab.payloadDirty = false; f.switchTo(b); });
    assert.equal(prepare(a), false);
    assert.equal(b.payloadDirty, true);
    f.switchTo(a);
    a.payload = {type:'foreign'};
    assert.equal(prepare(a), false);
  }
});

test('current fit cannot complete stale output intent or skip the existing automatic scheduler', async () => {
  const current=new Set(['line-1','line-2']);
  const invalidations=[];
  const f=fixture('line',id=>current.has(id),(id,reason)=>{current.delete(id);invalidations.push([id,reason]);});
  const [a,b]=f.tabs;
  f.project(a,'current');
  f.policy.settingsChanged('line',a);
  assert.deepEqual(invalidations,[[a.id,'settings']]);
  assert.equal(f.project(a,'current').phase,'invalidated');
  assert.equal(f.policy.succeeded('line',a),false);
  assert.equal(f.policy.read('line',a).confirmationRequired,true);
  f.switchTo(b);
  assert.equal(f.project(b,'current').phase,'current');
  f.switchTo(a);
  current.add(a.id);
  assert.equal(f.policy.succeeded('line',a),true);
  assert.equal(f.policy.read('line',a).confirmationRequired,false);
  f.policy.sourceChanged(a);
  assert.deepEqual(invalidations,[[a.id,'settings'],[a.id,'source']]);
  assert.equal(f.project(a,'current').phase,'recalculating');
  f.setCalculate(async id=>{current.add(id);return f.project(a,'current');});
  await f.flush();
  assert.deepEqual(f.runs,[a.id]);
  assert.equal(f.policy.presentation('line',a).phase,'current');
  assert.equal(f.policy.read('line',a).pendingData,false);
});

test('report-only intent invalidates outputs without releasing a busy fit',()=>{
  let current=true;
  const f=fixture('scatter',()=>current,()=>{current=false;});
  const [a]=f.tabs;
  f.project(a,'current');
  f.project(a,'calculating',true);
  f.policy.settingsChanged('scatter',a,{outputOnly:true});
  assert.equal(f.policy.presentation('scatter',a).phase,'calculating');
  assert.equal(f.policy.read('scatter',a).confirmationRequired,true);
  assert.equal(f.project(a,'current',false).phase,'invalidated');
  current=true;
  assert.equal(f.project(a,'current',false).phase,'current');
});

for (const type of types) {
  test(`${type}: first calculation, settings confirmation, debounced source edits, opt-out`, async () => {
    const f = fixture(type);
    const [a] = f.tabs;
    assert.equal(f.project(a).phase, 'ready');
    f.policy.settingsChanged(type, a);
    assert.equal(f.project(a, 'invalidated').phase, 'ready');
    f.policy.sourceChanged(a);
    await f.flush();
    assert.deepEqual(f.runs, []);
    assert.equal(f.project(a, 'calculating', true).phase, 'calculating');
    assert.equal(f.project(a, 'current').phase, 'current');
    assert.equal(f.policy.read(type, a).hasCalculated, true);
    f.policy.sourceChanged(a);
    f.policy.sourceChanged(a);
    f.policy.sourceChanged(a);
    assert.equal(f.timers.size, 1);
    assert.deepEqual(f.presentations.at(-1), { tabId: a.id, phase: 'recalculating' });
    assert.equal(f.project(a).phase, 'recalculating');
    await f.flush();
    assert.deepEqual(f.runs, [a.id]);
    assert.equal(f.policy.presentation(type, a).phase, 'current');
    f.policy.sourceChanged(a);
    f.policy.settingsChanged(type, a);
    assert.equal(f.project(a).phase, 'invalidated');
    f.policy.sourceChanged(a);
    await f.flush();
    assert.equal(f.runs.length, 1);
    assert.equal(f.policy.read(type, a).confirmationRequired, true);
    f.project(a, 'current');
    assert.equal(f.policy.read(type, a).confirmationRequired, false);
    f.policy.setAutomatic(type, a, false);
    f.policy.sourceChanged(a);
    assert.equal(f.project(a).phase, 'invalidated');
    await f.flush();
    assert.equal(f.runs.length, 1);
    assert.equal(f.policy.read(type, a).autoRecalculate, false);
  });
}

test('inactive owners, serialized preference, restored pending work and exact tab identity', async () => {
  const f = fixture();
  const [a, b] = f.tabs;
  f.project(a, 'current');
  f.policy.sourceChanged(a);
  f.switchTo(b);
  assert.equal(f.project(b, 'invalidated').phase, 'ready');
  f.policy.setAutomatic('box', b, false);
  await f.flush();
  assert.deepEqual(f.runs, []);
  assert.equal(f.policy.read('box', a).autoRecalculate, true);
  // Reopening retains archive policy, but no runtime task or numerical state.
  const reopened = { id: a.id, type: a.type, payload: {}, uiState: JSON.parse(JSON.stringify(a.uiState)) };
  f.tabs[0] = reopened;
  f.switchTo(reopened);
  assert.equal(f.project(reopened).phase, 'recalculating');
  await f.flush();
  assert.deepEqual(f.runs, [reopened.id]);
  assert.equal(f.policy.read('box', a), null);
  assert.equal(f.policy.read('box', reopened).pendingData, false);
  assert.equal(f.policy.read('box', b).autoRecalculate, false);
});

test('superseded readiness continuation cannot run a new or different owner', async () => {
  const f = fixture();
  const [a, b] = f.tabs;
  f.project(a, 'current');
  let release;
  f.setBarrier(() => new Promise(resolve => { release = resolve; }));
  f.policy.sourceChanged(a);
  f.project(a);
  const waiting = f.flush();
  await Promise.resolve();
  assert.equal(typeof release, 'function');
  f.policy.settingsChanged('box', a);
  f.project(a, 'invalidated');
  f.switchTo(b);
  release({ ok: true });
  await waiting;
  assert.deepEqual(f.runs, []);
  assert.equal(f.project(b).phase, 'ready');
  f.switchTo(a);
  assert.equal(f.project(a).phase, 'invalidated');
});

test('unavailable input, failed calculation and document lock do not spin or publish', async () => {
  const f = fixture();
  const [a] = f.tabs;
  f.project(a, 'current');
  f.policy.sourceChanged(a);
  f.project(a, 'ready', true);
  await f.flush();
  assert.equal(f.runs.length, 0);
  assert.equal(f.policy.read('box', a).pendingData, false);
  f.policy.sourceChanged(a);
  f.project(a);
  f.workspaceState.prismImportOperation = { active: true };
  await f.flush();
  assert.equal(f.runs.length, 0);
  assert.equal(f.timers.size, 1);
  f.workspaceState.prismImportOperation = null;
  f.setCalculate(async () => false);
  await f.flush();
  assert.equal(f.runs.length, 1);
  assert.equal(f.timers.size, 0);
  assert.equal(f.policy.presentation('box', a).phase, 'invalidated');
});

test('validated existing calculation satisfies a queued update without a duplicate run', async () => {
  const f = fixture();
  const [a] = f.tabs;
  f.project(a, 'current');
  f.policy.sourceChanged(a);
  f.project(a, 'current');
  assert.equal(f.policy.read('box', a).pendingData, true);
  await f.flush();
  assert.equal(f.policy.read('box', a).pendingData, false);
  assert.deepEqual(f.runs, []);
});

test('duplicated analysis inherits durable intent independently, including unconfirmed settings and opt-out', async () => {
  const f = fixture('scatter');
  const [a, b] = f.tabs;
  f.project(a, 'current');
  f.policy.settingsChanged('scatter', a);
  f.policy.setAutomatic('scatter', a, false);
  assert.equal(f.policy.copyForDuplicate('scatter', a.id, b.id), true);
  assert.deepEqual(f.policy.read('scatter', b), f.policy.read('scatter', a));
  assert.notEqual(b.uiState.statisticsCalculation, a.uiState.statisticsCalculation);
  f.switchTo(b);
  f.policy.sourceChanged(b);
  assert.equal(f.project(b).phase, 'invalidated');
  assert.equal(f.policy.read('scatter', b).confirmationRequired, true);
  await f.flush();
  assert.deepEqual(f.runs, []);
  f.project(b, 'current');
  f.policy.setAutomatic('scatter', b, true);
  f.policy.sourceChanged(b);
  f.project(b);
  await f.flush();
  assert.deepEqual(f.runs, [b.id]);
  assert.equal(f.policy.read('scatter', a).autoRecalculate, false);
  assert.equal(f.policy.read('scatter', a).confirmationRequired, true);
});
