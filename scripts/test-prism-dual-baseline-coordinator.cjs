'use strict';

// Exercise the real copy-only coordinator, retained source proofs, independent
// owners, and archive restoration. A download never commits workspace changes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const JSZip = require('../libs/jszip.min.js');

global.window = global;
global.JSZip = JSZip;
global.pako = require('../libs/pako.min.js');
global.addEventListener = () => {};
global.removeEventListener = () => {};
Object.defineProperty(global, 'navigator', { value: { locks: null }, configurable: true });
global.Components = { box: { awaitReadyForSnapshot: async () => ({ ok: true }) } };
const Shared = global.Shared = {};
const Main = global.Main = {
  documentState: {
    persistCanonicalJournalNow: () => true,
    scheduleCanonicalJournal: () => {},
    getPrismRecoveryAssetIds: async () => []
  },
  projectDetails: { refresh() {} },
  tabs: { renderTabs() {} }
};
for (const name of ['prismCapabilities', 'prismDocument', 'prismBinary', 'prismAnalyses',
  'prismCodec', 'prismWriter']) require(`../js/shared/${name}.js`);
const assets = new Map();
Shared.prismAssetStore = { create: () => ({
  hold: () => () => {},
  put: async (id, blob) => { assets.set(id, blob); },
  get: async id => assets.get(id) || null,
  cache: (id, blob) => { assets.set(id, blob); },
  collect: async () => ({ status: 'complete' }),
  dispose: async () => {},
  retain: () => () => {}
}) };
require('../js/main/prismDocuments.js');
const doc = Shared.prismDocument;
const api = Main.prismDocuments;
const clone = value => structuredClone(value);
const fixture = new Uint8Array(fs.readFileSync(path.join(__dirname, '..', '__tests__', 'fixtures',
  'prism-binary', 'v10', 'matched-pzfx', 'individual-baseline-boxplot.prism')));

async function main() {
  const zip = await JSZip.loadAsync(fixture);
  const manifest = JSON.parse(await zip.file('document.json').async('string'));
  const graphId = manifest.sheets.graphs[0];
  const sheetId = manifest.sheets.data[0];
  const graphSheet = JSON.parse(await zip.file(`graphs/${graphId}/sheet.json`).async('string'));
  const tableSheet = JSON.parse(await zip.file(`data/sheets/${sheetId}/sheet.json`).async('string'));
  const graphBytes = await zip.file(`graphs/${graphId}/data.bin`).async('uint8array');
  const axisPoints = Shared.prismBinary.extractAxisThickness(Shared.prismBinary.parseOuter(graphBytes)).points;
  const calibration = Shared.prismCodec.capabilities.axisThickness.importCalibration;
  const px = points => points * calibration.slope + calibration.intercept;
  const first = { id: 'owner-1', type: 'box', title: 'Native Box', userRevision: 1,
    userModified: true, uiState: null, layoutState: {},
    payload: { type: 'box', data: [['Unchanged']], config: {
      axis: { strokeWidth: px(axisPoints) },
      summaryGlobalStylesByType: { strip: { color: '#223344' } }
    } }
  };
  const unrelated = { id: 'owner-2', type: 'box', title: 'Other owner', userRevision: 5,
    userModified: true, payload: { type: 'box', data: [[1]] } };
  const workspace = { tabs: [first, unrelated], activeTabId: first.id,
    sourceDocuments: [], sessionRevision: 1, sessionUserDirty: true };
  const cleaned = [];
  const session = {
    getActiveTab: () => first,
    serializePayloadSignature: JSON.stringify,
    persistActiveTabState: (_tab, opts) => { opts.captureReceipt.captured = true; },
    markTabCoverageSaved: coverage => { cleaned.push(coverage.map(item => item.tab.id));
      coverage.forEach(item => { item.tab.userModified = false; });
      return { status: 'saved', savedTabIds: coverage.map(item => item.tab.id) }; }
  };
  const result = {
    prismMeta: { sourceFormat: 'prism', component: 'box' },
    prismImportAccepted: true,
    prismImportOwnerTabId: first.id,
    prismDocumentProfile: { formatVersion: '1-2-0', prismVersion: '99.0.0', prismPlatform: 'Win' },
    prismGraphBinaryBytes: graphBytes,
    prismSourceBinding: { dataSheetId: sheetId, tableId: tableSheet.table.uid, graphId,
      datasetIds: tableSheet.table.dataSets, graphDatasetIds: graphSheet.inputDataSets, tableType: 'column' }
  };
  api.init({ workspaceState: workspace, session });
  const imported = await api.bindImportedTab({ name: 'study.prism' }, result, {
    ownerToken: api.captureImportOwner({ importOwnerTabId: first.id }), sourceBytes: fixture
  });
  assert.equal(imported.status, 'bound');
  assert.equal(first.prismBinding.savebackProof.schemaVersion, 7);
  assert.equal(api.getSaveAvailability(first.id).available, true);
  const original = clone(first.prismBinding.savebackProof);
  first.payload.config.axis.strokeWidth = px(axisPoints + 1);
  first.payload.config.summaryGlobalStylesByType.strip.color = '#aabbcc';
  const downloads = [];
  global.showOpenFilePicker = async () => { throw new Error('Original-file access is forbidden'); };
  Shared.fileIO = { downloadBlob: (blob, name) => { downloads.push({ blob, name }); return true; } };
  Main.sessionActions = { createDocumentCheckpoint: async () => ({
    sourceArchive: { documents: clone(workspace.sourceDocuments), assets: [] },
    snapshot: { tabs: workspace.tabs.filter(tab => tab.prismBinding).map(tab => ({
      id: tab.id, title: tab.title, type: tab.type,
      payload: clone(tab.payload), layout: clone(tab.layoutState), uiState: clone(tab.uiState),
      prismBinding: clone(tab.prismBinding)
    })) },
    coverage: workspace.tabs.filter(tab => tab.prismBinding).map(tab => ({ tab, userRevision: tab.userRevision })),
    sessionRevision: workspace.sessionRevision
  }) };
  const descriptor = workspace.sourceDocuments[0];
  const options = { sourceId: descriptor.sourceId, sourceGeneration: descriptor.sourceGeneration,
    initiatingTabId: first.id };
  const originalHash = await doc.sha256(fixture);
  const originalPendingSave = descriptor.pendingSave;
  const saved = await api.saveToPrism({}, options);
  assert.equal(saved.status, 'downloaded', saved.message || saved.reason);
  assert.equal(saved.savePolicy, 'native-save-with-local-differences');
  assert.equal(saved.format, 'prism-copy');
  assert.equal(saved.safeToClose, false);
  assert.equal(downloads.length, 1);
  assert.match(downloads[0].name, /^study-Graphitix-copy-.+\.prism$/);
  const candidate = new Uint8Array(await downloads[0].blob.arrayBuffer());
  assert.equal(saved.candidateHash, await doc.sha256(candidate));
  assert.equal(descriptor.baselineHash, originalHash);
  assert.deepEqual(first.prismBinding.savebackProof, original);
  assert.deepEqual(saved.savedTabRevisions, []);
  assert.equal(first.userModified, true);
  assert.equal(unrelated.userModified, true);
  assert.deepEqual(cleaned, []);
  assert.equal(descriptor.pendingSave, originalPendingSave);
  const candidateZip = await JSZip.loadAsync(candidate);
  const changedGraph = 'graphs/' + graphId + '/data.bin';
  for (const [name, member] of Object.entries(zip.files)) {
    if (member.dir || name === changedGraph) continue;
    assert.deepEqual(await candidateZip.file(name).async('uint8array'), await member.async('uint8array'),
      'Copy unexpectedly changed ZIP member ' + name);
  }
  assert.ok(Math.abs(Shared.prismBinary.extractAxisThickness(Shared.prismBinary.parseOuter(
    await candidateZip.file(changedGraph).async('uint8array'))).points - (axisPoints + 1)) < 0.001);
  const compared = await doc.compareSavebackProof(original, first.payload, first.layoutState,
    { title: first.title, type: first.type, uiState: first.uiState });
  assert.equal(compared.valid, true);
  assert.deepEqual(compared.changedPaths, ['/payload/config/axis/strokeWidth']);
  assert.deepEqual(compared.localPaths, ['/payload/config/summaryGlobalStylesByType/strip/color']);

  // Failed copy download and retry cannot advance the original baseline.
  const downloadBlob = Shared.fileIO.downloadBlob;
  Shared.fileIO.downloadBlob = () => false;
  const failed = await api.saveToPrism({}, options);
  assert.equal(failed.status, 'error');
  assert.equal(failed.safeToClose, false);
  assert.deepEqual(first.prismBinding.savebackProof, original);
  assert.equal(descriptor.baselineHash, originalHash);
  assert.equal(descriptor.pendingSave, originalPendingSave);
  Shared.fileIO.downloadBlob = downloadBlob;
  const retried = await api.saveToPrism({}, options);
  assert.equal(retried.status, 'downloaded', retried.message || retried.reason);
  assert.equal(downloads.length, 2);
  assert.notEqual(downloads[0].name, downloads[1].name);
  assert.deepEqual(cleaned, []);
  assert.equal(first.userModified, true);

  first.payload.config.axis.strokeWidth = px(axisPoints);
  const localOnly = await api.saveToPrism({}, options);
  assert.equal(localOnly.status, 'downloaded', localOnly.message || localOnly.reason);
  assert.equal(localOnly.savePolicy, 'no-native-change-with-local-differences');
  assert.equal(localOnly.candidateHash, originalHash);
  assert.equal(downloads.length, 3);
  assert.deepEqual(new Uint8Array(await downloads[2].blob.arrayBuffer()), fixture);
  assert.deepEqual(first.prismBinding.savebackProof, original);
  assert.deepEqual(localOnly.savedTabRevisions, []);
  assert.equal(first.userModified, true);
  assert.deepEqual(cleaned, []);
  first.payload.config.axis.strokeWidth = px(axisPoints + 1);

  // Interrupted legacy original-file writes remain explicitly blocked.
  descriptor.pendingSave = { sourceHash: originalHash };
  const interrupted = await api.saveToPrism({}, options);
  assert.equal(interrupted.status, 'blocked');
  assert.match(interrupted.reason, /previous original-file update was interrupted/i);
  assert.equal(downloads.length, 3);
  if (originalPendingSave === undefined) delete descriptor.pendingSave;
  else descriptor.pendingSave = originalPendingSave;

  // Old proofs can describe a valid axis patch but have no independent
  // Graphitix-local authority. Stop at availability, before physical writes.
  const currentProof = first.prismBinding.savebackProof;
  first.prismBinding.savebackProof = { ...currentProof, schemaVersion: 5 };
  assert.match(api.getSaveAvailability(first.id).reason, /Reimport the original Prism project/);
  const oldProofResult = await api.saveToPrism({}, { sourceId: descriptor.sourceId,
    sourceGeneration: descriptor.sourceGeneration, initiatingTabId: first.id });
  assert.equal(oldProofResult.status, 'blocked');
  assert.equal(downloads.length, 3);
  first.prismBinding.savebackProof = currentProof;

  const archive = await api.captureArchiveState([first]);
  // The .graph serializer replaces ephemeral IndexedDB asset keys with logical
  // source IDs. Restore must consume that portable representation.
  const portable = await doc.prepareArchiveSources(archive.documents, archive.assets, [first]);
  const reopened = await api.restoreArchiveState(portable.map(item => item.metadata),
    portable.map(item => ({ sourceId: item.metadata.sourceId, bytes: item.bytes })));
  const freshOwner = clone(first);
  const isolated = { tabs: [freshOwner], activeTabId: freshOwner.id, sourceDocuments: reopened };
  api.init({ workspaceState: isolated, session: { ...session, getActiveTab: () => freshOwner } });
  const reopenedComparison = await doc.compareSavebackProof(freshOwner.prismBinding.savebackProof,
    freshOwner.payload, freshOwner.layoutState,
    { title: freshOwner.title, type: freshOwner.type, uiState: freshOwner.uiState });
  assert.equal(reopenedComparison.valid, true);
  assert.deepEqual(reopenedComparison.changedPaths, compared.changedPaths);
  assert.deepEqual(reopenedComparison.localPaths, compared.localPaths);
  assert.equal(reopened[0].baselineHash, await doc.sha256(archive.assets[0].bytes));
  api.releaseStagedSources(reopened);
  await api.dispose();
  assert.equal(reopened[0].baselineHash, originalHash);
  console.log('PASS Prism coordinator: independent copy, failed download/retry, original proof, archive/reopen and retained local dirtiness');
}

async function multiOwner() {
  const source = new Uint8Array(fs.readFileSync(path.join(__dirname, '..', '__tests__',
    'fixtures', 'prism-binary', 'v10', 'linked', 'one-table-2-box.prism')));
  const zip = await JSZip.loadAsync(source);
  const json = async name => JSON.parse(await zip.file(name).async('string'));
  const manifest = await json('document.json');
  const sheetId = manifest.sheets.data[0];
  const table = await json(`data/sheets/${sheetId}/sheet.json`);
  const calibration = Shared.prismCodec.capabilities.axisThickness.importCalibration;
  const px = points => points * calibration.slope + calibration.intercept;
  const tabs = [];
  const originals = [];
  for (let index = 0; index < 2; index++) {
    const id = manifest.sheets.graphs[index];
    const nativeGraph = await zip.file(`graphs/${id}/data.bin`).async('uint8array');
    const initialPoints = Shared.prismBinary.extractAxisThickness(Shared.prismBinary.parseOuter(nativeGraph)).points;
    originals.push(initialPoints);
    tabs.push({ id: `linked-owner-${index}`, type: 'box', title: `Linked owner ${index}`,
      userRevision: 1, userModified: true, uiState: null, layoutState: {},
      payload: { type: 'box', data: [['Unchanged']], config: {
        axis: { strokeWidth: px(initialPoints) },
        summaryGlobalStylesByType: { strip: { color: `#11223${index}` } }
      } } });
  }
  const workspace = { tabs, activeTabId: tabs[0].id, sessionRevision: 1,
    sourceDocuments: [], sessionUserDirty: true };
  const cleaned = [];
  const session = {
    getActiveTab: () => tabs.find(tab => tab.id === workspace.activeTabId), serializePayloadSignature: JSON.stringify,
    persistActiveTabState: (_tab, receipt) => { receipt.captureReceipt.captured = true; },
    markTabCoverageSaved: coverage => {
      cleaned.push(...coverage.map(item => item.tab.id));
      coverage.forEach(item => { item.tab.userModified = false; });
      return { status: 'saved' };
    }
  };
  api.init({ workspaceState: workspace, session });
  const file = { name: 'linked-study.prism' };
  for (let index = 0; index < 2; index++) {
    workspace.activeTabId = tabs[index].id;
    const id = manifest.sheets.graphs[index];
    const graph = await json(`graphs/${id}/sheet.json`);
    const result = {
      prismMeta: { sourceFormat: 'prism', component: 'box' },
      prismImportAccepted: true, prismImportOwnerTabId: tabs[index].id,
      prismDocumentProfile: { formatVersion: '1-2-0', prismVersion: '99.0.0', prismPlatform: 'Win' },
      prismGraphBinaryBytes: await zip.file(`graphs/${id}/data.bin`).async('uint8array'),
      prismSourceBinding: { dataSheetId: sheetId, tableId: table.table.uid, graphId: id,
        datasetIds: table.table.dataSets, graphDatasetIds: graph.inputDataSets, tableType: 'column' }
    };
    const bound = await api.bindImportedTab(file, result, {
      ownerToken: api.captureImportOwner({ importOwnerTabId: tabs[index].id }), sourceBytes: source
    });
    assert.equal(bound.status, 'bound');
  }
  workspace.activeTabId = tabs[0].id;
  assert.equal(workspace.sourceDocuments.length, 1);
  const sourceId = workspace.sourceDocuments[0].sourceId;
  assert.equal(tabs[0].prismBinding.sourceId, sourceId);
  assert.equal(tabs[1].prismBinding.sourceId, sourceId);
  assert.notEqual(tabs[0].prismBinding.graphId, tabs[1].prismBinding.graphId);
  tabs[0].payload.config.summaryGlobalStylesByType.strip.color = '#ccddee';
  tabs[1].payload.config.axis.strokeWidth = px(originals[1] + 1);
  const downloads = [];
  Shared.fileIO = { downloadBlob: (blob, name) => { downloads.push({ blob, name }); return true; } };
  const originalProofs = tabs.map(tab => clone(tab.prismBinding.savebackProof));
  Main.documentState.persistCanonicalJournalNow = () => true;
  Main.sessionActions = { createDocumentCheckpoint: async () => ({
    sourceArchive: { documents: clone(workspace.sourceDocuments), assets: [] },
    snapshot: { tabs: tabs.map(tab => ({ id: tab.id, title: tab.title, type: tab.type,
      payload: clone(tab.payload), layout: clone(tab.layoutState), uiState: tab.uiState,
      prismBinding: clone(tab.prismBinding) })) },
    coverage: tabs.map(tab => ({ tab, userRevision: tab.userRevision })),
    sessionRevision: workspace.sessionRevision
  }) };
  const result = await api.saveToPrism({}, { sourceId, sourceGeneration: 1, initiatingTabId: tabs[0].id });
  assert.equal(result.status, 'downloaded', result.message || result.reason);
  assert.equal(result.savePolicy, 'native-save-with-local-differences');
  assert.equal(result.safeToClose, false);
  assert.equal(downloads.length, 1);
  assert.deepEqual(cleaned, []);
  assert.equal(tabs[0].userModified, true);
  assert.equal(tabs[1].userModified, true);
  assert.deepEqual(result.savedTabRevisions, []);
  assert.deepEqual(tabs.map(tab => tab.prismBinding.savebackProof), originalProofs);
  const firstState = await doc.compareSavebackProof(tabs[0].prismBinding.savebackProof,
    tabs[0].payload, tabs[0].layoutState,
    { title: tabs[0].title, type: tabs[0].type, uiState: tabs[0].uiState });
  const secondState = await doc.compareSavebackProof(tabs[1].prismBinding.savebackProof,
    tabs[1].payload, tabs[1].layoutState,
    { title: tabs[1].title, type: tabs[1].type, uiState: tabs[1].uiState });
  assert.deepEqual(firstState.changedPaths, []);
  assert.ok(firstState.localPaths.includes('/payload/config/summaryGlobalStylesByType/strip/color'));
  assert.deepEqual(secondState.changedPaths, ['/payload/config/axis/strokeWidth']);
  assert.deepEqual(secondState.localPaths, []);
  assert.equal(workspace.sourceDocuments[0].baselineHash, await doc.sha256(source));
  const candidate = new Uint8Array(await downloads[0].blob.arrayBuffer());
  assert.equal(result.candidateHash, await doc.sha256(candidate));
  const savedZip = await JSZip.loadAsync(candidate);
  const untouchedGraph = `graphs/${manifest.sheets.graphs[0]}/data.bin`;
  const changedGraph = `graphs/${manifest.sheets.graphs[1]}/data.bin`;
  for (const [name, member] of Object.entries(zip.files)) {
    if (member.dir || name === changedGraph) continue;
    assert.deepEqual(await savedZip.file(name).async('uint8array'),
      await member.async('uint8array'), `Native save unexpectedly changed ZIP member ${name}`);
  }
  assert.ok(Math.abs(Shared.prismBinary.extractAxisThickness(Shared.prismBinary.parseOuter(
    await savedZip.file(changedGraph).async('uint8array'))).points - (originals[1] + 1)) < 0.001);
  assert.deepEqual(await savedZip.file(untouchedGraph).async('uint8array'),
    await zip.file(untouchedGraph).async('uint8array'));
  await api.dispose();
  console.log('PASS linked Prism Box owners: same original source, independent proofs and copy-only dirty coverage');
}

(async () => { await main(); await multiOwner(); })()
  .catch(error => { console.error(error); process.exitCode = 1; });
