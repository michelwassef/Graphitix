#!/usr/bin/env node
'use strict';
// Exercise real Prism import-operation code with an isolated owner-disposal
// contract. No rendering or synthetic Prism statistical results are needed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const listeners = new Map();
const calls = [];
const existing = { id: 'existing', type: 'scatter' };
const welcome = { id: 'welcome', isWelcome: true };
const state = {
  tabs: [welcome, existing], activeTabId: existing.id,
  sourceDocuments: [], documentGeneration: 1,
  prismImportOperation: null, documentOperation: null
};
const document = {
  body: { appendChild(node) { node.parentNode = this; } },
  createElement() {
    return { className: '', style: {}, setAttribute() {},
      remove() { this.removed = true; } };
  },
  addEventListener(name, callback) { listeners.set(name, callback); },
  removeEventListener(name, callback) {
    if (listeners.get(name) === callback) listeners.delete(name);
  }
};
const window = {
  document,
  addEventListener() {}, removeEventListener() {},
  setTimeout() { return 1; }, clearTimeout() {},
  Shared: { prismAssetStore: { create: () => ({
    hold: () => () => {}, retain: () => () => {}, collect: async () => ({})
  }) } },
  Main: {
    tabs: {
      renderTabs() { calls.push('render'); },
      closeTab(id, options) {
        assert.equal(options.allowDuringPrismImport, true);
        assert.equal(options.skipDirty, true);
        assert.equal(options.skipPersist, true);
        const index = state.tabs.findIndex(tab => tab.id === id);
        if (index === -1) return false;
        state.tabs.splice(index, 1);
        calls.push(`close:${id}`);
        state.activeTabId = state.tabs[state.tabs.length - 1].id;
        return true;
      },
      activateTab(id, options) {
        assert.equal(options.allowDuringPrismImport, true);
        assert.ok(state.tabs.some(tab => tab.id === id));
        state.activeTabId = id;
        calls.push(`activate:${id}`);
        return true;
      }
    }
  }
};
const context = vm.createContext({ window, document, console, Map, Set, WeakMap,
  WeakSet, Uint8Array, ArrayBuffer, Blob, Date, Math, JSON });
vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/main/prismDocuments.js'), 'utf8'), context);
const docs = window.Main.prismDocuments;
const session = { pruneLinkedDatasets() { calls.push('prune'); } };
docs.init({ workspaceState: state, session });

(async () => {
  const operation = docs.beginImportOperation({ name: 'drug-response.prism' });
  const first = { id: 'new-source', type: 'scatter' };
  const second = { id: 'new-derived', type: 'scatter' };
  state.tabs.push(first, second);
  state.activeTabId = second.id;
  assert.throws(() => docs.beginImportOperation({ name: 'other.prism' }), /progress/);
  docs.abortImportOperation(operation);
  docs.abortImportOperation(operation); // idempotent, no duplicate disposal
  docs.endImportOperation(operation);
  assert.deepEqual(state.tabs.map(tab => tab.id), ['welcome', 'existing']);
  assert.equal(state.activeTabId, existing.id);
  assert.deepEqual(calls.filter(call => call.startsWith('close:')),
    ['close:new-derived', 'close:new-source']);
  assert.equal(state.prismImportOperation, null);
  assert.equal(listeners.has('keydown'), false);
  assert.equal(operation.overlay.removed, true);

  // An invalid computed graph must reject the import, not report source
  // retention unavailable and leave an unlinked graph looking successful.
  const dependent = { id: 'dependent', type: 'scatter', prismBinding: null };
  state.tabs.push(dependent);
  const ownerToken = {
    workspaceState: state, sourceDocuments: state.sourceDocuments,
    documentGeneration: state.documentGeneration, tab: dependent, binding: null
  };
  await assert.rejects(docs.bindImportedTab({ name: 'broken.prism' }, {
    prismImportAccepted: true, prismImportOwnerTabId: dependent.id,
    prismMeta: { component: 'scatter' },
    prismDerivedGraphPlan: { graphId: 'g', sourceSheetId: 's' },
    prismGraphId: 'g', prismTableId: 's'
  }, { ownerToken }), /no canonical source/i);
  state.tabs.pop();

  const op2 = docs.beginImportOperation({ name: 'good.prism' });
  state.tabs.push({ id: 'successful', type: 'box' });
  docs.endImportOperation(op2);
  assert.ok(state.tabs.some(tab => tab.id === 'successful'), 'success must not rollback');
  console.log('PASS Prism import rollback: reverse-order new-owner disposal, baseline preservation, release, successful commit');
})().catch(error => { console.error(error); process.exitCode = 1; });
