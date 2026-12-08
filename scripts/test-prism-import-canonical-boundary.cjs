#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
require('../js/shared/prismCapabilities.js');
const document = require('../js/shared/prismDocument.js');
const tableImport = require('../js/shared/tableImport.js');

const merge = tableImport.mergePrismOwnerPayloadPatches;
const style = {
  config: {
    axis: { strokeWidth: 2, tickIntervalX: 5, gridAxes: { x: true, y: false } },
    colors: ['#cc0000'], title: 'Original native graph'
  },
  layout: { boxGeometry: { graphGeometry: { frame: { widthPx: 600 } } } }
};
const metadata = {
  config: { axis: { tickStartX: 10 }, prismAnalysisBridges: [], colorMode: 'solid' },
  data: [['X', 'Y'], [1, 2]]
};
const beforeStyle = structuredClone(style);
const beforeMetadata = structuredClone(metadata);
const projected = merge(style, metadata);
assert.deepEqual(projected, {
  config: { axis: { strokeWidth: 2, tickIntervalX: 5,
    tickStartX: 10, gridAxes: { x: true, y: false } },
    colors: ['#cc0000'], title: 'Original native graph', prismAnalysisBridges: [], colorMode: 'solid' },
  layout: { boxGeometry: { graphGeometry: { frame: { widthPx: 600 } } } },
  data: [['X', 'Y'], [1, 2]]
});
projected.config.colors.push('#000000');
projected.data[1][1] = 99;
assert.deepEqual(style, beforeStyle, 'style source remains immutable to the editor projection');
assert.deepEqual(metadata, beforeMetadata, 'metadata source remains immutable to the editor projection');
assert.deepEqual(merge(null, { config: { showGrid: false } }), { config: { showGrid: false } });
assert.equal(merge(null, null), null);
assert.throws(() => merge({ config: JSON.parse('{"__proto__":{"hijacked":true}}') }), /Unsafe/);
assert.equal({}.hijacked, undefined);

const sha = 'a'.repeat(64);
const graphId = 'graph-uuid';
const sourceId = 'prism-native-source';
const native = { graphType: 'line', axisRanges: { x: { min: 1, max: 100 } },
  seriesStyles: [{ plotObjectId: 'plot-1', lineColor: { hex: '#cc0000' } }] };
const descriptor = { schemaVersion: 1, sourceId, sourceFormat: 'prism', baselineHash: sha,
  baselineByteLength: 1024,
  originalGraphSettings: { [`${sha}:${graphId}`]: {
    version: 1, graphId, sourceHash: sha, sourceGeneration: 1, settings: structuredClone(native)
  } } };
const binding = { schemaVersion: 1, sourceId, graphId, tableId: 'table-uuid',
  dataSheetId: 'datasheet-uuid', datasetIds: ['dataset-1'], sourceFormat: 'prism',
  originalGraphSettingsRef: { version: 1, graphId, sourceHash: sha } };
const original = document.readOriginalGraphSettings(descriptor, binding);
original.settings.seriesStyles[0].lineColor.hex = '#ffffff';
assert.equal(descriptor.originalGraphSettings[`${sha}:${graphId}`]
  .settings.seriesStyles[0].lineColor.hex, '#cc0000');
assert.equal(document.readOriginalGraphSettings(descriptor, binding)
  .settings.seriesStyles[0].lineColor.hex, '#cc0000');
const anotherTab = structuredClone(binding);
assert.deepEqual(document.readOriginalGraphSettings(descriptor, anotherTab).settings, native);
assert.throws(() => document.readOriginalGraphSettings(descriptor, {
  ...binding, originalGraphSettingsRef: { version: 1, graphId, sourceHash: 'b'.repeat(64) }
}), /missing|inconsistent/);
assert.throws(() => document.readOriginalGraphSettings(descriptor, {
  ...binding, originalGraphSettingsRef: { version: 1, graphId: 'another graph', sourceHash: sha }
}), /Invalid Prism tab binding/);
// An older .graph may have no semantic index; its binary asset remains
// authoritative. The absence of the new index must never block reopening.
assert.equal(document.readOriginalGraphSettings(descriptor,
  { ...binding, originalGraphSettingsRef: undefined }), null);
console.log('PASS canonical import boundary: owner deep merge, immutable source settings, source identity, legacy reopen');

// Exercise the real generic owner persistence entry point with two independent
// same-component tabs. Active and inactive imports must use the same projection
// and keep sibling edits out of each other's state.
require('../js/shared/componentLifecycle.js');
const lifecycle = globalThis.Shared.componentLifecycle;
const first = { id: 'tab-a', type: 'scatter', payload: {
  type: 'scatter', config: { colorMode: 'auto', axis: { tickIntervalX: 1 }, localOnly: 'a' }
} };
const second = { id: 'tab-b', type: 'scatter', payload: structuredClone(first.payload) };
second.payload.config.localOnly = 'b';
const workspaceState = { activeTabId: first.id, tabs: [first, second] };
const captures = [];
globalThis.Main = {
  session: {
    workspaceState,
    persistActiveTabState(tab, options) {
      captures.push({ tabId: tab.id, origin: options.origin });
      return true;
    },
    updateTabPayload(tab, update) {
      const previous = JSON.stringify(tab.payload);
      const next = update(structuredClone(tab.payload));
      tab.payload = next;
      return previous !== JSON.stringify(next);
    }
  },
  components: { registry: { scatter: {} } }
};
globalThis.Shared.workspaceTabs = { captureRuntimeState: () => ({ saved: true }) };
const imported = { config: { colorMode: 'solid', axis: { tickIntervalY: 4 } } };
const fromImport = tab => lifecycle.persistOwnedUserState('scatter', { tabId: tab.id }, {
  tabId: tab.id, reason: 'test-canonical-import', origin: 'import', payloadPatch: imported
});
assert.equal(fromImport(first), true);
assert.equal(fromImport(second), true);
assert.equal(captures.length, 1, 'only the active owner is live-captured');
assert.equal(captures[0].origin, 'lifecycle', 'import is not a user-edit capture');
for (const owner of [first, second]) {
  assert.equal(owner.payload.config.colorMode, 'solid');
  assert.deepEqual(owner.payload.config.axis, { tickIntervalX: 1, tickIntervalY: 4 });
}
assert.equal(first.payload.config.localOnly, 'a');
assert.equal(second.payload.config.localOnly, 'b');
assert.equal(fromImport(first), true, 'idempotent owner import is accepted');
first.payload.config.axis.tickIntervalY = 8;
assert.equal(second.payload.config.axis.tickIntervalY, 4, 'no cross-tab aliasing');
const wrongOwner = lifecycle.persistOwnedUserState('box', { tabId: first.id }, {
  tabId: first.id, origin: 'import', payloadPatch: imported
});
assert.equal(wrongOwner, false);
assert.equal(second.payload.config.axis.tickIntervalY, 4);

// Portable original-state roundtrip: encoded archive metadata must preserve
// native settings by source hash without leaking new editor values.
(async () => {
  const originalBytes = new Uint8Array(Buffer.from('independent native Prism project fixture'));
  const originalHash = await document.sha256(originalBytes);
  const portableDescriptor = {
    ...descriptor, baselineHash: originalHash,
    baselineByteLength: originalBytes.byteLength,
    originalGraphSettings: { [`${originalHash}:${graphId}`]: {
      ...descriptor.originalGraphSettings[`${sha}:${graphId}`],
      sourceHash: originalHash
    } }
  };
  const portableBinding = { ...binding,
    originalGraphSettingsRef: { version: 1, graphId, sourceHash: originalHash } };
  const packaged = await document.prepareArchiveSources([portableDescriptor],
    [{ sourceId, bytes: originalBytes }], [{ prismBinding: portableBinding }]);
  assert.equal(packaged.length, 1);
  assert.deepEqual(new Uint8Array(packaged[0].bytes), originalBytes);
  const decodedDescriptor = JSON.parse(JSON.stringify(packaged[0].metadata));
  assert.deepEqual(document.readOriginalGraphSettings(decodedDescriptor, portableBinding).settings, native);
  first.payload.config.colorMode = 'palette';
  assert.deepEqual(document.readOriginalGraphSettings(decodedDescriptor, portableBinding).settings, native,
    'editor edits cannot change portable native source settings');
  console.log('PASS canonical Prism owner: active/inactive commits, tab isolation, source archive roundtrip');
})().catch(error => { console.error(error); process.exitCode = 1; });
