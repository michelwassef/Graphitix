'use strict';
// Zero-install regression: a control event is never implicitly rebound to the
// currently active tab when its original DOM ownership cannot be established.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

global.window = global;
global.Shared = {};
require('../js/shared/componentLifecycle.js');
const lifecycle = Shared.componentLifecycle;
const resolve = lifecycle.resolveControlEventTabId;
assert.equal(typeof resolve, 'function');

function node(tabId = null, parent = null){
  const handlers = new Map();
  const el = {
    dataset: tabId ? { workspaceTabId: tabId } : {},
    parentElement: parent,
    getAttribute: () => null,
    closest(selector){
      let current = this;
      while(current){
        if(current.dataset?.workspaceTabId || current.dataset?.tabId){ return current; }
        current = current.parentElement;
      }
      return null;
    },
    addEventListener(name, callback){ handlers.set(name, callback); },
    removeEventListener(name, callback){
      if(handlers.get(name) === callback){ handlers.delete(name); }
    },
    fire(name){ handlers.get(name)?.({ currentTarget: this, target: this, type: name }); }
  };
  return el;
}

const ownerA = node('owner-A');
const ownerB = node('owner-B');
const controlA = node(null, ownerA);
const controlB = node(null, ownerB);
const detached = node();
assert.equal(resolve({ currentTarget: controlA }), 'owner-A');
assert.equal(resolve({ currentTarget: controlB }), 'owner-B');
assert.equal(resolve({ target: controlA }), 'owner-A');
assert.equal(resolve({ currentTarget: controlA }, { tabId: 'owner-A' }), 'owner-A');
assert.equal(resolve({ currentTarget: controlA }, { tabId: 'owner-B' }), null);
assert.equal(resolve({ currentTarget: detached }), null);
const detachedPreviouslyOwned = node('owner-A');
detachedPreviouslyOwned.isConnected = false;
assert.equal(resolve({ currentTarget: detachedPreviouslyOwned }), null,
  'A removed control cannot write into a new active projection of the same tab');
assert.equal(resolve(null, { target: detached, tabId: 'owner-A' }), null);
assert.equal(resolve(null, { tabId: 'owner-A' }), 'owner-A');
assert.equal(resolve(null), '', 'Programmatic no-target calls preserve their legacy active-session fallback');

// Exercise the production owner-control binder rather than a mock dispatcher.
const sessions = {
  'owner-A': { tabId: 'owner-A', changed: 0 },
  'owner-B': { tabId: 'owner-B', changed: 0 }
};
let activeId = 'owner-A';
const binder = lifecycle.createOwnerControlBinder({
  componentKey: 'pie',
  resolveOwner: event => {
    const tabId = resolve(event);
    return tabId ? sessions[tabId] : null;
  },
  isOwnerActive: session => !!session && session.tabId === activeId
});
for(const control of [controlA, controlB, detached]){
  assert.equal(binder(control, 'change', 'stats-option', (_event, session) => {
    session.changed += 1;
  }), true);
}
controlA.fire('change');
controlB.fire('change');
detached.fire('change');
assert.deepEqual([sessions['owner-A'].changed, sessions['owner-B'].changed], [1, 0]);
activeId = 'owner-B';
controlA.fire('change');
controlB.fire('change');
detached.fire('change');
assert.deepEqual([sessions['owner-A'].changed, sessions['owner-B'].changed], [1, 1]);

// Enforce the same shared boundary across the four components; do not restore
// component-local active-tab fallbacks in the binder or its control callback.
const source = file => fs.readFileSync(path.join(__dirname, '..', 'js/components', file), 'utf8');
for(const [file, prefix] of [
  ['pie.js', 'Pie'], ['roc.js', 'Roc'],
  ['survival.js', 'Survival'], ['line.js', 'Line']
]){
  const code = source(file);
  assert.match(code, /Shared\.componentLifecycle\.resolveControlEventTabId\(event, meta\)/,
    `${file}: control event must resolve its own DOM owner`);
  assert.match(code, /if\(ownerId === null\)\{ return null; \}/,
    `${file}: an unidentified DOM owner must fail closed`);
  assert.match(code, new RegExp(`isOwnerActive: session => !!session && is${prefix}SessionActive\\(session\\)`),
    `${file}: an absent control owner must not pass the active-owner gate`);
}
console.log('PASS control event owner isolation: identified, conflicting, inactive and detached events; Pie/ROC/Survival/Line wiring');
