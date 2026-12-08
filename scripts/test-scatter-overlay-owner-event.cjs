'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Exercise the production callback boundary. A native input event has already
// changed the live control; rebinding its *existing* owner must not overwrite it.
const source = fs.readFileSync(path.resolve(__dirname, '../js/components/scatter.js'), 'utf8');
const start = source.indexOf('  function runScatterOwnedCallback(owner = null, callback = null, meta = {}){');
const end = source.indexOf('  function runScatterEventOwnerCallback(', start);
assert.ok(start > 0 && end > start, 'Scatter owner callback is present');

const input = { id: 'scatterShowLine', checked: true };
const ownerA = { tabId: 'workspace-2', session: { tabId: 'workspace-2' } };
const ownerB = { tabId: 'workspace-3', session: { tabId: 'workspace-3' } };
const calls = { bind: [], sync: [] };
const root = {};
const scope = {
  scatter: { __scatterOwnedRuntimeTabId: ownerA.tabId },
  scatterControlOwnerContext: null,
  isScatterCallbackOwnerActive() { return true; },
  isScatterSessionActiveForModuleState() { return true; },
  bindScatterSessionForTab(tabId) { return tabId === ownerA.tabId ? ownerA.session : ownerB.session; },
  Shared: { workspaceTabs: { getMountedRoot() { return root; } } },
  resolveScatterRoot() { return root; },
  bindScatterDomRefs() {},
  bindScatterOwnedRuntimeRecord(tabId) {
    calls.bind.push(tabId);
    // Real runtime projection restores the owner value onto the DOM. Simulate
    // the regression: if the same tab is rebound, the user's click is lost.
    input.checked = false;
    scope.scatter.__scatterOwnedRuntimeTabId = tabId;
  },
  syncScatterSessionDurableStateFromModule(session) { calls.sync.push(session.tabId); },
  scatterDebug() {},
  getScatterCallbackOwner() { throw new Error('The supplied owner must be respected'); }
};
vm.createContext(scope);
vm.runInContext(`${source.slice(start, end)}\nthis.run = runScatterOwnedCallback;`, scope);
let observed;
scope.run(ownerA, () => { observed = input.checked; }, { event: { currentTarget: input }, reason: 'showLine-change' });
assert.equal(observed, true, 'the current owner must not replay saved controls over the event');
assert.equal(input.checked, true, 'a checked input stays checked');
assert.deepEqual(calls.bind, [], 'no full runtime rebind for an already bound owner');
assert.deepEqual(calls.sync, [ownerA.tabId], 'the active owner is still durably synchronized');

// A genuine same-component owner transition must still restore that owner's
// runtime before its callback executes, preserving tab isolation.
input.checked = true;
scope.run(ownerB, () => { observed = scope.scatter.__scatterOwnedRuntimeTabId; }, { reason: 'other-owner-change' });
assert.equal(observed, ownerB.tabId);
assert.deepEqual(calls.bind, [ownerB.tabId]);
assert.deepEqual(calls.sync, [ownerA.tabId, ownerB.tabId]);
console.log('PASS: active Scatter events preserve native input changes; changed owners still rebind exactly once');
