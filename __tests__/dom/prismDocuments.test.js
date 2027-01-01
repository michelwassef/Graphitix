const { createPrismLockManager } = require('../../test-support/prismLockManager');
const { Blob: NodeBlob, Buffer } = require('node:buffer');
const { webcrypto } = require('node:crypto');
const fs = require('fs');
const path = require('path');
const JSZip = require('jszip');
const { privateWitnessTest } = require('../../test-support/privateWitness');

const PRIVATE_WITNESS_REASON = '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2027-03-31 gate=private-native-fixture-provisioning] Private native file unavailable.';
const SOURCE_BASELINE_PATH = path.join(__dirname, '../fixtures/prism-binary/v10/matched-pzfx/individual-baseline-boxplot.prism');
const SOURCE_BASELINE_KEY = 'GRAPHITIX_PRISM_DOCUMENT_BASELINE';
if (!process.env[SOURCE_BASELINE_KEY] && fs.existsSync(SOURCE_BASELINE_PATH)) {
  process.env[SOURCE_BASELINE_KEY] = SOURCE_BASELINE_PATH;
}
const privateSourceDocumentTest = privateWitnessTest(
  test, SOURCE_BASELINE_KEY, 'file', PRIVATE_WITNESS_REASON
);

describe('Prism source ownership and restoration', () => {
  let api;
  let workspace;
  let session;
  let originalIndexedDb;
  let originalBlob;
  let holdWrites;
  let failWrites;
  let pendingWrites;
  let storedAssets;
  let originalPicker;
  let originalJSZip;
  let originalLocks;
  let originalSubtle;

  function installAssetStore() {
    const assets = new Map();
    storedAssets = assets;
    const owners = new Map();
    const database = {
      close() {},
      objectStoreNames: { contains: () => true },
      transaction() {
        let count = 0;
        let failed = false;
        const start = action => {
          count++;
          return () => { action(); count--; if (!count && !failed) tx.oncomplete?.(); };
        };
        const tx = {
          abort() {},
          objectStore: name => {
            const records = name === 'owners' ? owners : assets;
            return {
              put(value, key) {
                if (failWrites && name === 'assets') {
                  failed = true;
                  queueMicrotask(() => { tx.error = new Error('Source storage full'); tx.onerror?.(); });
                  return;
                }
                const commit = start(() => records.set(key, value));
                if (holdWrites && name === 'assets') pendingWrites.push(commit);
                else queueMicrotask(commit);
              },
              get(key) {
                const request = {};
                queueMicrotask(start(() => { request.result = records.get(key); request.onsuccess?.(); }));
                return request;
              },
              getAll() {
                const request = {};
                queueMicrotask(start(() => { request.result = [...records.values()]; request.onsuccess?.(); }));
                return request;
              },
              openKeyCursor() {
                const request = {};
                const keys = [...records.keys()];
                let position = 0;
                count++;
                const advance = () => queueMicrotask(() => {
                  request.result = position < keys.length ? { key: keys[position++], continue: advance } : null;
                  request.onsuccess?.();
                  if (!request.result) { count--; if (!count && !failed) tx.oncomplete?.(); }
                });
                advance();
                return request;
              },
              delete(key) { queueMicrotask(start(() => records.delete(key))); }
            };
          }
        };
        return tx;
      }
    };
    return { open: () => {
      const request = { result: database };
      queueMicrotask(() => request.onsuccess?.());
      return request;
    } };
  }

  function makeResult(tabId, sheetId = 'sheet-a') {
    return {
      prismMeta: { sourceFormat: 'prism', component: 'box' },
      prismImportAccepted: true,
      prismImportOwnerTabId: tabId,
      prismSourceBinding: {
        dataSheetId: sheetId, tableId: `table-${sheetId}`, datasetIds: ['y-1', 'y-2'],
        graphDatasetIds: ['y-2', 'y-1'], tableType: 'column', graphId: `graph-${sheetId}`,
        nativePlotStyles: [{ plotObjectId: 17, graphDataSetId: 'y-2', style: { symbolSize: 8 } }]
      },
      prismAnalyses: [{ id: 'analysis-1', title: 'Native test', analysisClass: 'UNKNOWN',
        status: 'unsupported', sourceSheetIds: [sheetId], datasetIds: ['y-1'],
        nativeDescriptor: { uid: 'analysis-1', sheet: { title: 'Native test', analysisClass: 'UNKNOWN' },
          parameters: { $id: 'analyses/native/parameters.schema.json' },
          source: { sourceHash: 'source-hash', sheet: 'analyses/analysis-1/sheet.json',
            parameters: 'analyses/analysis-1/parameters.json', results: 'analyses/analysis-1/results.json', resultViews: [] },
          resultViews: [] } }],
      prismNativeAnalysisDescriptors: [
        { id: 'analysis-1', analysisClass: 'UNKNOWN', status: 'unsupported', nativeDescriptor: {
          uid: 'analysis-1', sheet: { analysisClass: 'UNKNOWN' }, parameters: {},
          inputSheets: [], inputDatasets: [], resultViews: []
        } },
        { id: 'analysis-2', analysisClass: 'TWO_WAY_ANOVA', status: 'unsupported', nativeDescriptor: {
          uid: 'analysis-2', sheet: { analysisClass: 'TWO_WAY_ANOVA' }, parameters: {},
          inputSheets: [], inputDatasets: [], resultViews: []
        } }
      ]
    };
  }

  function bind(file, result, bytes = new Uint8Array([1, 2, 3])) {
    return api.bindImportedTab(file, result, {
      ownerToken: api.captureImportOwner({ importOwnerTabId: result.prismImportOwnerTabId }),
      sourceBytes: bytes
    });
  }

  async function prepareSave() {
    window.JSZip = JSZip;
    require('../../js/shared/prismBinary.js');
    require('../../js/shared/prismCodec.js');
    require('../../js/shared/prismWriter.js');
    // Transport tests simulate a certified codec. Production remains gated
    // separately by the real-Prism acceptance ledger.
    const codec = window.Shared.prismCodec;
    codec.capabilities = { ...codec.capabilities,
      axisThickness: { ...codec.capabilities.axisThickness, status: 'certified' } };
    window.Shared.fileIO = { downloadBlob: jest.fn(() => true) };
    const source = new Uint8Array(fs.readFileSync(path.join(__dirname, '..', 'fixtures',
      'prism-binary', 'v10', 'matched-pzfx', 'individual-baseline-boxplot.prism')));
    const zip = await JSZip.loadAsync(source);
    const json = async name => JSON.parse(await zip.file(name).async('string'));
    const document = await json('document.json');
    const graphId = document.sheets.graphs[0];
    const dataSheetId = document.sheets.data[0];
    const graph = await json(`graphs/${graphId}/sheet.json`);
    const table = await json(`data/sheets/${dataSheetId}/sheet.json`);
    const px = points => 0.9576 * points + 0.9592;
    const tab = workspace.tabs[0];
    Object.assign(tab, {
      title: 'Col: Entering replicate data', userRevision: 1, userModified: true, uiState: null,
      payload: { type: 'box', data: [['Unchanged']], config: { axis: { strokeWidth: px(1) } } },
      layoutState: {}
    });
    workspace.sessionRevision = 1;
    workspace.sessionUserDirty = true;
    const result = {
      prismMeta: { sourceFormat: 'prism', component: 'box' },
      prismImportAccepted: true, prismImportOwnerTabId: tab.id,
      prismDocumentProfile: { formatVersion: '1-2-0', prismVersion: '99.0.0', prismPlatform: 'Win' },
      prismGraphBinaryBytes: await zip.file(`graphs/${graphId}/data.bin`).async('uint8array'),
      prismSourceBinding: { dataSheetId, tableId: table.table.uid, graphId,
        datasetIds: table.table.dataSets, graphDatasetIds: graph.inputDataSets, tableType: 'column' }
    };
    await bind({ name: 'study.prism' }, result, source);
    expect(api.getSaveAvailability(tab.id)).toMatchObject({ available: true });
    tab.payload.config.axis.strokeWidth = px(3);
    let diskBytes = new Uint8Array(source);
    const handle = {
      name: 'study.prism',
      getFile: jest.fn(async () => ({ name: 'study.prism', arrayBuffer: async () => new Uint8Array(diskBytes).buffer })),
      createWritable: jest.fn(async () => { throw new Error('Original write forbidden'); })
    };
    window.showOpenFilePicker = jest.fn(async () => [handle]);
    window.Main.documentState.persistCanonicalJournalNow = jest.fn(() => true);
    session.markTabCoverageSaved = jest.fn(() => ({ status: 'saved' }));
    window.Main.sessionActions = { createDocumentCheckpoint: jest.fn(async () => ({
      sourceArchive: { documents: JSON.parse(JSON.stringify(workspace.sourceDocuments)), assets: [] },
      snapshot: { tabs: [{ id: tab.id, title: tab.title, type: tab.type,
        payload: JSON.parse(JSON.stringify(tab.payload)), layout: JSON.parse(JSON.stringify(tab.layoutState)),
        uiState: null, prismBinding: JSON.parse(JSON.stringify(tab.prismBinding)) }] },
      coverage: [{ tab, userRevision: tab.userRevision }], sessionRevision: workspace.sessionRevision
    })) };
    const descriptor = workspace.sourceDocuments[0];
    return { source, tab, descriptor, handle, graphId,
      options: { sourceId: descriptor.sourceId, sourceGeneration: descriptor.sourceGeneration, initiatingTabId: tab.id },
      disk: () => diskBytes, setDisk: bytes => { diskBytes = new Uint8Array(bytes); } };
  }

  beforeEach(() => {
    jest.resetModules();
    holdWrites = false;
    failWrites = false;
    pendingWrites = [];
    originalIndexedDb = Object.getOwnPropertyDescriptor(window, 'indexedDB');
    originalBlob = window.Blob;
    originalLocks = Object.getOwnPropertyDescriptor(window.navigator, 'locks');
    originalSubtle = Object.getOwnPropertyDescriptor(window.crypto, 'subtle');
    // JSDOM and Node WebCrypto use different BufferSource realms. Keep the
    // real SHA-256 implementation and copy exactly the input byte range.
    Object.defineProperty(window.crypto, 'subtle', { configurable: true, value: {
      digest(algorithm, data) {
        const bytes = ArrayBuffer.isView(data)
          ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
          : new Uint8Array(data);
        return webcrypto.subtle.digest(algorithm, Buffer.from(bytes));
      }
    } });
    Object.defineProperty(window.navigator, 'locks', { configurable: true, value: createPrismLockManager() });
    originalPicker = window.showOpenFilePicker;
    originalJSZip = window.JSZip;
    window.Blob = NodeBlob;
    Object.defineProperty(window, 'indexedDB', { configurable: true, value: installAssetStore() });
    workspace = {
      tabs: [{ id: 'tab-a', type: 'box', payload: { type: 'box', data: [[1]] } }],
      sourceDocuments: []
    };
    session = { getActiveTab: () => workspace.tabs[0], serializePayloadSignature: JSON.stringify,
      persistActiveTabState: jest.fn((_tab, options) => { options.captureReceipt.captured = true; }) };
    const awaitReadyForSnapshot = jest.fn(async () => ({ ok: true }));
    window.Components = { box: { awaitReadyForSnapshot }, pie: { awaitReadyForSnapshot } };
    window.Main = { documentState: { scheduleCanonicalJournal: jest.fn(), getPrismRecoveryAssetIds: jest.fn(async () => []) } };
    window.Shared = {};
    require('../../js/shared/prismCapabilities.js');
    require('../../js/shared/prismDocument.js');
    require('../../js/shared/prismAnalyses.js');
    require('../../js/shared/prismAssetStore.js');
    require('../../js/main/prismDocuments.js');
    api = window.Main.prismDocuments.init({ workspaceState: workspace, session });
  });

  afterEach(async () => {
    await api.dispose();
    if (originalSubtle) Object.defineProperty(window.crypto, 'subtle', originalSubtle);
    else delete window.crypto.subtle;
    if (originalLocks) Object.defineProperty(window.navigator, 'locks', originalLocks);
    else delete window.navigator.locks;
    window.Blob = originalBlob;
    if (originalPicker) window.showOpenFilePicker = originalPicker;
    else delete window.showOpenFilePicker;
    if (originalJSZip) window.JSZip = originalJSZip;
    else delete window.JSZip;
    if (originalIndexedDb) Object.defineProperty(window, 'indexedDB', originalIndexedDb);
    else delete window.indexedDB;
    delete window.Main;
    delete window.Shared;
    delete window.Components;
  });

  test('a batch shares one immutable source and preserves source dataset ordering', async () => {
    const file = { name: 'study.prism' };
    const first = await bind(file, makeResult('tab-a'));
    workspace.tabs.push({ id: 'tab-b', type: 'box', payload: { type: 'box', data: [[2]] } });
    const second = await bind(file, makeResult('tab-b', 'sheet-b'));

    expect(first.status).toBe('bound');
    expect(second.sourceId).toBe(first.sourceId);
    expect(workspace.sourceDocuments).toHaveLength(1);
    expect(workspace.sourceDocuments[0]).toMatchObject({
      nativeAnalysisDescriptorsComplete: true,
      nativeAnalysisDescriptors: [
        { id: 'analysis-1', analysisClass: 'UNKNOWN', status: 'unsupported' },
        { id: 'analysis-2', analysisClass: 'TWO_WAY_ANOVA', status: 'unsupported' }
      ]
    });
    expect(workspace.tabs[0].prismBinding).toMatchObject({
      datasetIds: ['y-1', 'y-2'], graphDatasetIds: ['y-2', 'y-1'], tableType: 'column',
      nativePlotStyles: [{ plotObjectId: 17, graphDataSetId: 'y-2', style: { symbolSize: 8 } }],
      nativeAnalysisSummaries: [{ id: 'analysis-1', analysisClass: 'UNKNOWN', status: 'unsupported' }]
    });
    const archive = await api.captureArchiveState(workspace.tabs);
    expect(new Uint8Array(archive.assets[0].bytes)).toEqual(new Uint8Array([1, 2, 3]));
  });

  test('settled baseline includes owner preparation without publishing provisional native write authority', async () => {
    const tab = workspace.tabs[0];
    const sibling = { id: 'tab-b', type: 'box', payload: { type: 'box', data: [[42]] } };
    workspace.tabs.push(sibling);
    const result = makeResult(tab.id);
    const preparePrismSource = jest.fn(async ({tabId}) => {
      expect(tabId).toBe(tab.id);
      expect(tab.prismBinding).toBeUndefined();
      expect(api.getAnalysisSourceBinding(tab)).toMatchObject({
        dataSheetId: 'sheet-a', tableId: 'table-sheet-a', datasetIds: ['y-1', 'y-2']
      });
      expect(api.getAnalysisSourceBinding(sibling)).toBeNull();
      expect(api.getSaveAvailability(tab.id).available).toBe(false);
      tab.payload.config = { preparedRecipe: 'settled' };
    });
    const retained = await api.bindImportedTab({name:'study.prism'}, result, {
      ownerToken:api.captureImportOwner({importOwnerTabId:tab.id}),
      sourceBytes:new Uint8Array([1,2,3]), options:{preparePrismSource}
    });
    expect(retained.status).toBe('bound');
    expect(preparePrismSource).toHaveBeenCalledTimes(1);
    expect(api.getAnalysisSourceBinding(tab)).toBe(tab.prismBinding);
    expect(sibling.payload.data).toEqual([[42]]);
    const diff = await window.Shared.prismDocument.compareSavebackProof(
      tab.prismBinding.savebackProof,tab.payload,tab.layoutState||null,
      {title:tab.title,type:tab.type,uiState:tab.uiState});
    expect(diff.changedPaths).toEqual([]);
  });

  test('a user revision during preparation cannot authorize a new baseline', async () => {
    const tab=workspace.tabs[0];
    tab.userRevision=3;
    const preparePrismSource=async () => {
      tab.userRevision++;
      tab.payload.data=[[99]];
    };
    const result=await api.bindImportedTab({name:'study.prism'},makeResult(tab.id),{
      ownerToken:api.captureImportOwner({importOwnerTabId:tab.id}),
      sourceBytes:new Uint8Array([1,2,3]),options:{preparePrismSource}
    });
    expect(result.status).toBe('bound');
    expect(tab.prismBinding.savebackProof).toBeNull();
    expect(tab.payload.data).toEqual([[99]]);
    expect(session.persistActiveTabState).not.toHaveBeenCalled();
  });

  test('a cancelled preparation cannot leave source identity on a replacement owner', async () => {
    const tab = workspace.tabs[0],result=makeResult(tab.id);
    const replacement = { ...tab, payload:{type:'box',data:[[9]]} };
    const preparePrismSource = async () => {
      expect(api.getAnalysisSourceBinding(tab)).toBeTruthy();
      workspace.tabs=[replacement];
      workspace.sourceDocuments=[];
    };
    const retained=await api.bindImportedTab({name:'study.prism'}, result, {
      ownerToken:api.captureImportOwner({importOwnerTabId:tab.id}),
      sourceBytes:new Uint8Array([1,2,3]), options:{preparePrismSource}
    });
    expect(retained.status).toBe('cancelled');
    expect(api.getAnalysisSourceBinding(tab)).toBeNull();
    expect(api.getAnalysisSourceBinding(replacement)).toBeNull();
    expect(replacement.prismBinding).toBeUndefined();
  });

  test('archive restore preserves the complete source-owned native analysis index', async () => {
    await bind({ name: 'study.prism' }, makeResult('tab-a'));
    const archive = await api.captureArchiveState(workspace.tabs);
    const restored = await api.restoreArchiveState(archive.documents, archive.assets);

    expect(restored[0].nativeAnalysisDescriptors).toMatchObject([
      { id: 'analysis-1', analysisClass: 'UNKNOWN', status: 'unsupported' },
      { id: 'analysis-2', analysisClass: 'TWO_WAY_ANOVA', status: 'unsupported' }
    ]);
    expect(restored[0].nativeAnalysisDescriptorsComplete).toBe(true);
    api.releaseStagedSources(restored);
  });

  test('a removed owner never falls back to the active sibling', async () => {
    const result = makeResult('missing-owner');
    const retained = await bind({ name: 'study.prism' }, result);
    expect(retained).toMatchObject({ status: 'cancelled', reason: 'import-owner-changed' });
    expect(workspace.tabs[0].prismBinding).toBeUndefined();
    expect(workspace.sourceDocuments).toEqual([]);
  });

  test('reimporting the same source view creates a detached copy instead of competing bindings', async () => {
    const file = { name: 'study.prism' };
    await bind(file, makeResult('tab-a'));
    workspace.tabs.push({ id: 'tab-b', type: 'box', payload: { type: 'box', data: [[2]] } });

    await expect(bind(file, makeResult('tab-b'))).resolves.toMatchObject({
      status: 'detached', reason: 'source-view-already-linked'
    });
    expect(workspace.tabs[1].prismBinding).toBeNull();
    expect(workspace.tabs[0].prismBinding.sourceId).toBe(workspace.sourceDocuments[0].sourceId);
    expect(workspace.sourceDocuments).toHaveLength(1);
  });

  test('a replacement document cannot receive a source after delayed storage completes', async () => {
    holdWrites = true;
    const originalTab = workspace.tabs[0];
    const pending = bind({ name: 'study.prism' }, makeResult('tab-a'));
    for (let pass = 0; pass < 50 && !pendingWrites.length; pass += 1) {
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    expect(pendingWrites).toHaveLength(1);
    workspace.tabs = [{ ...originalTab, payload: { type: 'box', data: [[99]] } }];
    workspace.sourceDocuments = [];
    pendingWrites.shift()();

    await expect(pending).resolves.toMatchObject({ status: 'cancelled', reason: 'import-owner-changed' });
    expect(workspace.tabs[0].prismBinding).toBeUndefined();
    expect(originalTab.prismBinding).toBeUndefined();
    expect(workspace.sourceDocuments).toEqual([]);
  });

  test('a replacement document cannot receive a binding after delayed proof creation', async () => {
    const originalTab = workspace.tabs[0];
    const createProof = window.Shared.prismDocument.createSavebackProof;
    let finishProof;
    jest.spyOn(window.Shared.prismDocument, 'createSavebackProof').mockImplementation(async (...args) => {
      await new Promise(resolve => { finishProof = resolve; });
      return createProof(...args);
    });
    const pending = bind({ name: 'study.prism' }, makeResult(originalTab.id));
    for (let pass = 0; pass < 50 && !finishProof; pass += 1) {
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    expect(finishProof).toBeDefined();
    workspace.tabs = [{ ...originalTab, payload: { type: 'box', data: [[99]] } }];
    workspace.sourceDocuments = [];
    finishProof();

    expect(await pending).toMatchObject({ status: 'cancelled', reason: 'import-owner-changed' });
    expect(originalTab.prismBinding).toBeUndefined();
    expect(workspace.tabs[0].prismBinding).toBeUndefined();
  });

  test('stale table import completion cannot publish a source binding', async () => {
    const result = { ...makeResult('tab-a'), prismImportAccepted: false };
    await expect(bind({ name: 'study.prism' }, result)).resolves.toMatchObject({ status: 'cancelled' });
    expect(workspace.sourceDocuments).toEqual([]);
  });

  test('an accepted replacement import cannot retain the previous source when new storage fails', async () => {
    await bind({ name: 'original.prism' }, makeResult('tab-a'));
    failWrites = true;
    await expect(bind({ name: 'replacement.prism' }, makeResult('tab-a', 'replacement-sheet')))
      .resolves.toMatchObject({ status: 'unavailable' });
    expect(workspace.tabs[0].prismBinding).toBeNull();
  });

  test('staging another archive with the same source ID preserves the live source on rollback', async () => {
    await bind({ name: 'study.prism' }, makeResult('tab-a'));
    const source = workspace.sourceDocuments[0];
    const replacementBytes = new Uint8Array([9, 8, 7]);
    const staged = await api.restoreArchiveState([{
      ...source, baselineHash: await window.Shared.prismDocument.sha256(replacementBytes)
    }], [{ sourceId: source.sourceId, bytes: replacementBytes }]);

    expect(staged[0].baselineAssetId).not.toBe(source.baselineAssetId);
    expect(staged[0]).toMatchObject({ identity: 'relink-required', assetStatus: 'available' });
    expect(workspace.sourceDocuments[0]).toBe(source);
    const original = await api.captureArchiveState(workspace.tabs);
    expect(new Uint8Array(original.assets[0].bytes)).toEqual(new Uint8Array([1, 2, 3]));
    const restored = await api.captureArchiveState(workspace.tabs, staged);
    expect(new Uint8Array(restored.assets[0].bytes)).toEqual(replacementBytes);
    await api.collectRetiredAssets();
    expect(storedAssets.size).toBe(2);
    api.releaseStagedSources(staged);
    await api.collectRetiredAssets();
    expect(storedAssets.size).toBe(1);
    expect(storedAssets.has(source.baselineAssetId)).toBe(true);
  });

  test('repeated replacement imports retire unreachable assets and source descriptors', async () => {
    for (let index = 0; index < 5; index++) {
      await bind({ name: `source-${index}.prism` }, makeResult('tab-a'));
      await api.collectRetiredAssets();
      expect(storedAssets.size).toBe(1);
      expect(workspace.sourceDocuments).toHaveLength(1);
    }
    workspace.tabs.length = 0;
    await api.collectRetiredAssets();
    expect(workspace.sourceDocuments).toEqual([]);
    expect(storedAssets.size).toBe(0);
  });

  test('a removed source stays recoverable until its last journal reference is cleared', async () => {
    await bind({ name: 'study.prism' }, makeResult('tab-a'));
    const descriptor = workspace.sourceDocuments[0];
    const roots = [descriptor.baselineAssetId];
    window.Main.documentState.getPrismRecoveryAssetIds.mockImplementation(async () => roots);
    workspace.tabs.length = 0;
    await api.collectRetiredAssets();
    expect(storedAssets.has(descriptor.baselineAssetId)).toBe(true);
    roots.length = 0;
    await api.collectRetiredAssets();
    expect(storedAssets.size).toBe(0);
  });

  test('source hashing uses the raw bytes of offset binary views', async () => {
    const bytes = new Uint8Array([0, 1, 2, 3, 4, 0]);
    const view = new DataView(bytes.buffer, 1, 4);
    const hash = await window.Shared.prismDocument.sha256(bytes.subarray(1, 5));
    expect(hash).toBe('9f64a747e1b97f131fabb6b447296c9b6f0201e79fb3c5356e6c77e89b6a806a');
    await expect(window.Shared.prismDocument.sha256(view)).resolves.toBe(hash);
  });

  test('imports retain a full unchanged-state proof even without axis settings', async () => {
    const tab = workspace.tabs[0];
    tab.type = 'pie';
    tab.payload = { type: 'pie', data: [['A', 2]], config: {} };
    const result = makeResult(tab.id);
    result.prismMeta.component = 'pie';
    await bind({ name: 'parts.prism' }, result);
    expect(tab.prismBinding.savebackProof).toMatchObject({ schemaVersion: 7, axisThicknessSupported: false });
    await expect(window.Shared.prismDocument.compareSavebackProof(tab.prismBinding.savebackProof,
      tab.payload, null, { title: tab.title, type: tab.type, uiState: tab.uiState }))
      .resolves.toMatchObject({ valid: true });
  });

  test('Graphitix Box import minima do not count as Prism source edits', () => {
    expect(window.Shared.prismDocument.isPrismIgnoredLayoutPath(
      '/payload/config/axis/importedMinimumPlotPx'
    )).toBe(true);
    expect(window.Shared.prismDocument.isPrismIgnoredLayoutPath(
      '/payload/config/axis/importedMinimumPlotPx/x'
    )).toBe(true);
    expect(window.Shared.prismDocument.isPrismIgnoredLayoutPath(
      '/payload/config/axis/prismAxisTargetPx'
    )).toBe(true);
    expect(window.Shared.prismDocument.isPrismIgnoredLayoutPath(
      '/payload/config/axis/prismAxisTargetPx/x'
    )).toBe(false);
    expect(window.Shared.prismCapabilities.classifyPath(
      '/payload/config/axis/prismAxisTargetPx/x'
    )?.id).toBe('axis-numeric');
  });

  privateSourceDocumentTest('a real Box payload field produces an enabled Prism thickness save', async () => {
    window.JSZip = JSZip;
    require('../../js/shared/prismBinary.js');
    require('../../js/shared/prismCodec.js');
    const source = new Uint8Array(fs.readFileSync(path.join(__dirname, '..', 'fixtures',
      'prism-binary', 'v10', 'matched-pzfx', 'individual-baseline-boxplot.prism')));
    const zip = await JSZip.loadAsync(source);
    const document = JSON.parse(await zip.file('document.json').async('string'));
    const graphId = String(document.sheets.graphs[0]);
    const dataSheetId = String(document.sheets.data[0]);
    const table = JSON.parse(await zip.file(`data/sheets/${dataSheetId}/sheet.json`).async('string'));
    const graph = JSON.parse(await zip.file(`graphs/${graphId}/sheet.json`).async('string'));
    const graphBytes = new Uint8Array(await zip.file(`graphs/${graphId}/data.bin`).async('uint8array'));
    const points = window.Shared.prismBinary.extractAxisThickness(
      window.Shared.prismBinary.parseOuter(graphBytes)
    ).points;
    const tab = workspace.tabs[0];
    workspace.activeTabId = tab.id;
    tab.payload = { type: 'box', data: [['Unchanged']], config: {} };
    session.persistActiveTabState = jest.fn((owner, options) => {
      owner.payload = { type: 'box', data: [['Unchanged']], config: {
        axis: { strokeWidth: 0.9576 * points + 0.9592 }
      } };
      options.captureReceipt.captured = true;
      return true;
    });
    const result = makeResult(tab.id);
    result.prismDocumentProfile = { formatVersion: '1-2-0', prismVersion: '99.0.0', prismPlatform: 'Win' };
    result.prismGraphBinaryBytes = graphBytes;
    result.prismSourceBinding = {
      dataSheetId, tableId: table.table.uid, graphId,
      datasetIds: table.table.dataSets, graphDatasetIds: graph.inputDataSets,
      tableType: 'column'
    };

    holdWrites = true;
    const bindingPromise = bind({ name: 'individual-baseline-boxplot.prism' }, result, source);
    for (let pass = 0; pass < 50 && !pendingWrites.length; pass += 1) {
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    expect(pendingWrites).toHaveLength(1);
    tab.payload.data[0][0] = 'Edited after baseline capture';
    pendingWrites.shift()();
    await bindingPromise;

    expect(session.persistActiveTabState).toHaveBeenCalledWith(tab, expect.objectContaining({
      reason: 'prism-import-saveback-baseline', origin: 'lifecycle',
      snapshotIntent: { captureLivePayload: true, allowSkipLivePayloadCapture: false, snapshotCapture: false }
    }));
    expect(tab.prismBinding.savebackProof).toMatchObject({ schemaVersion: 7, axisThicknessSupported: true,
      prismAxisThicknessPoints: points });
    expect(api.getSaveAvailability(tab.id)).toMatchObject({ available: true });
    await expect(window.Shared.prismDocument.compareSavebackProof(
      tab.prismBinding.savebackProof,
      tab.payload,
      tab.layoutState || null,
      { title: tab.title, type: tab.type, uiState: tab.uiState }
    )).resolves.toMatchObject({ valid: true, numericPaths: [] });
  });

  privateSourceDocumentTest('does not snapshot a different active tab while binding an inactive Prism owner', async () => {
    window.JSZip = JSZip;
    require('../../js/shared/prismBinary.js');
    require('../../js/shared/prismCodec.js');
    const source = new Uint8Array(fs.readFileSync(path.join(__dirname, '..', 'fixtures',
      'prism-binary', 'v10', 'matched-pzfx', 'individual-baseline-boxplot.prism')));
    const zip = await JSZip.loadAsync(source);
    const document = JSON.parse(await zip.file('document.json').async('string'));
    const graphId = String(document.sheets.graphs[0]);
    const dataSheetId = String(document.sheets.data[0]);
    const table = JSON.parse(await zip.file(`data/sheets/${dataSheetId}/sheet.json`).async('string'));
    const graph = JSON.parse(await zip.file(`graphs/${graphId}/sheet.json`).async('string'));
    const tab = workspace.tabs[0];
    workspace.activeTabId = 'another-tab';
    session.persistActiveTabState = jest.fn();
    tab.payload = { type: 'box', data: [['Unchanged']], config: {} };
    const result = makeResult(tab.id);
    result.prismDocumentProfile = { formatVersion: '1-2-0', prismVersion: '99.0.0', prismPlatform: 'Win' };
    result.prismGraphBinaryBytes = new Uint8Array(await zip.file(`graphs/${graphId}/data.bin`).async('uint8array'));
    result.prismSourceBinding = {
      dataSheetId, tableId: table.table.uid, graphId,
      datasetIds: table.table.dataSets, graphDatasetIds: graph.inputDataSets, tableType: 'column'
    };

    await bind({ name: 'individual-baseline-boxplot.prism' }, result, source);

    expect(session.persistActiveTabState).not.toHaveBeenCalled();
    expect(tab.prismBinding.savebackProof).toBeNull();
  });

  test('an edit while the imported owner settles cannot become its Prism baseline', async () => {
    const tab = workspace.tabs[0];
    tab.userRevision = 3;
    tab.payload = { type: 'box', data: [['Original']], config: { axis: { strokeWidth: 1.9168 } } };
    let finishReadiness;
    window.Components.box.awaitReadyForSnapshot.mockImplementation(() => new Promise(resolve => { finishReadiness = resolve; }));
    const pending = bind({ name: 'study.prism' }, makeResult(tab.id));
    expect(finishReadiness).toBeDefined();
    tab.userRevision++;
    tab.payload.data[0][0] = 'User edit';
    finishReadiness({ ok: true });

    expect(await pending).toMatchObject({ status: 'bound' });
    expect(session.persistActiveTabState).not.toHaveBeenCalled();
    expect(tab.prismBinding.savebackProof).toBeNull();
    expect(tab.payload.data[0][0]).toBe('User edit');
  });

  test('a failed owner capture cannot authorize a stale Prism baseline', async () => {
    const tab = workspace.tabs[0];
    tab.payload = { type: 'box', data: [['Old']], config: { axis: { strokeWidth: 1.9168 } } };
    session.persistActiveTabState = jest.fn(() => false);

    expect(await bind({ name: 'study.prism' }, makeResult(tab.id))).toMatchObject({ status: 'bound' });
    expect(tab.prismBinding.savebackProof).toBeNull();
  });

  test('a tab switch while the imported owner settles cannot capture the active sibling', async () => {
    const tab = workspace.tabs[0];
    const sibling = { id: 'tab-b', type: 'box', payload: { type: 'box', data: [['Sibling']] } };
    workspace.tabs.push(sibling);
    workspace.activeTabId = tab.id;
    let finishReadiness;
    window.Components.box.awaitReadyForSnapshot.mockImplementation(() => new Promise(resolve => { finishReadiness = resolve; }));
    const pending = bind({ name: 'study.prism' }, makeResult(tab.id));
    expect(finishReadiness).toBeDefined();
    workspace.activeTabId = sibling.id;
    finishReadiness({ ok: true });

    expect(await pending).toMatchObject({ status: 'bound' });
    expect(session.persistActiveTabState).not.toHaveBeenCalled();
    expect(tab.prismBinding.savebackProof).toBeNull();
    expect(sibling.payload.data[0][0]).toBe('Sibling');
  });

  test('switching away and back while import settles invalidates that readiness result', async () => {
    const tab = workspace.tabs[0];
    workspace.activeTabId = tab.id;
    let activation = 1;
    window.Main.domControls = {
      getActivationSequence: () => activation,
      isActivationCurrent: token => token === activation
    };
    let finishReadiness;
    window.Components.box.awaitReadyForSnapshot.mockImplementation(() => new Promise(resolve => { finishReadiness = resolve; }));
    const pending = bind({ name: 'study.prism' }, makeResult(tab.id));
    expect(finishReadiness).toBeDefined();
    workspace.activeTabId = 'tab-b';
    activation++;
    workspace.activeTabId = tab.id;
    activation++;
    finishReadiness({ ok: true });

    expect(await pending).toMatchObject({ status: 'bound' });
    expect(session.persistActiveTabState).not.toHaveBeenCalled();
    expect(tab.prismBinding.savebackProof).toBeNull();
  });

  function expectOriginalUntouched(item) {
    expect(window.showOpenFilePicker).not.toHaveBeenCalled();
    expect(item.handle.createWritable).not.toHaveBeenCalled();
    expect(session.markTabCoverageSaved).not.toHaveBeenCalled();
    expect(item.descriptor.sourceGeneration).toBe(item.options.sourceGeneration);
    expect(item.tab.userModified).toBe(true);
  }

  privateSourceDocumentTest('exports validated native edits while preserving the original baseline and dirty coverage', async () => {
    const item = await prepareSave();
    const baseline = JSON.stringify(item.descriptor);
    const proof = JSON.stringify(item.tab.prismBinding);
    workspace.tabs.push({ id: 'unrelated', type: 'box', userRevision: 2, userModified: true });
    const result = await api.saveToPrism({}, item.options);
    expect(result).toMatchObject({ status: 'downloaded', format: 'prism-copy', safeToClose: false, savedTabRevisions: [] });
    const [blob, name] = window.Shared.fileIO.downloadBlob.mock.calls[0];
    expect(name).toMatch(/^study-Graphitix-copy-.+\.prism$/);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect(await window.Shared.prismDocument.sha256(bytes)).toBe(result.candidateHash);
    expect(bytes).not.toEqual(item.source);
    const zip = await JSZip.loadAsync(bytes);
    const original = await JSZip.loadAsync(item.source);
    const graphPath = 'graphs/' + item.graphId + '/data.bin';
    expect(await zip.file(graphPath).async('uint8array')).not.toEqual(await original.file(graphPath).async('uint8array'));
    expect(Object.keys(zip.files).sort()).toEqual(Object.keys(original.files).sort());
    for (const [name, entry] of Object.entries(original.files)) {
      if (!entry.dir && name !== graphPath) expect(await zip.file(name).async('uint8array')).toEqual(await entry.async('uint8array'));
    }
    expect(JSON.stringify(item.descriptor)).toBe(baseline);
    expect(JSON.stringify(item.tab.prismBinding)).toBe(proof);
    expect(workspace.tabs[1].userModified).toBe(true);
    const retained = await api.captureArchiveState([item.tab]);
    expect(new Uint8Array(retained.assets[0].bytes)).toEqual(item.source);
    expectOriginalUntouched(item);
  });

  privateSourceDocumentTest('external modifications during candidate preparation cannot be overwritten', async () => {
    const item = await prepareSave();
    const foreign = new Uint8Array([9, 8, 7]);
    const preflight = window.Shared.prismWriter.preflight;
    jest.spyOn(window.Shared.prismWriter, 'preflight').mockImplementation(async options => {
      const result = await preflight(options);
      item.setDisk(foreign);
      return result;
    });
    expect(await api.saveToPrism({}, item.options)).toMatchObject({ status: 'downloaded' });
    expect(item.disk()).toEqual(foreign);
    expectOriginalUntouched(item);
  });

  privateSourceDocumentTest('a real edit during preflight blocks the copy and remains dirty', async () => {
    const item = await prepareSave();
    const preflight = window.Shared.prismWriter.preflight;
    jest.spyOn(window.Shared.prismWriter, 'preflight').mockImplementation(async options => {
      const candidate = await preflight(options);
      item.tab.userRevision++;
      item.tab.payload.data[0][0] = 'New edit';
      return candidate;
    });
    expect(await api.saveToPrism({}, item.options)).toMatchObject({ status: 'error', reason: 'PRISM_SAVE_REVISION_CHANGED' });
    expect(window.Shared.fileIO.downloadBlob).not.toHaveBeenCalled();
    expectOriginalUntouched(item);
  });

  privateSourceDocumentTest('download failure does not mark workspace coverage saved', async () => {
    const item = await prepareSave();
    window.Shared.fileIO.downloadBlob.mockReturnValue(false);
    expect(await api.saveToPrism({}, item.options)).toMatchObject({ status: 'error', safeToClose: false });
    expect(item.disk()).toEqual(item.source);
    expectOriginalUntouched(item);
  });

  privateSourceDocumentTest('local-only edits export identical retained bytes without clearing workspace changes', async () => {
    const item = await prepareSave();
    item.tab.payload.config.axis.strokeWidth = 0.9576 + 0.9592;
    item.tab.payload.config.summaryGlobalStylesByType = { strip: { color: '#abc123' } };
    expect(await api.saveToPrism({}, item.options)).toMatchObject({ status: 'downloaded', savePolicy: 'no-native-change-with-local-differences' });
    const [blob] = window.Shared.fileIO.downloadBlob.mock.calls[0];
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(item.source);
    expectOriginalUntouched(item);
  });

  privateSourceDocumentTest('candidate tampering after validation blocks export', async () => {
    const item = await prepareSave();
    const preflight = window.Shared.prismWriter.preflight;
    jest.spyOn(window.Shared.prismWriter, 'preflight').mockImplementation(async options => {
      const result = await preflight(options);
      return { ...result, candidateBytes: new Uint8Array([1, 2, 3]) };
    });
    expect(await api.saveToPrism({}, item.options)).toMatchObject({ status: 'error' });
    expect(window.Shared.fileIO.downloadBlob).not.toHaveBeenCalled();
    expectOriginalUntouched(item);
  });

  privateSourceDocumentTest('an interrupted historical original update cannot promote a baseline through copy export', async () => {
    const item = await prepareSave();
    item.descriptor.pendingSave = { candidateAssetId: 'legacy-candidate' };
    expect(await api.saveToPrism({}, item.options)).toMatchObject({ status: 'blocked' });
    expect(window.Shared.fileIO.downloadBlob).not.toHaveBeenCalled();
    expect(item.descriptor.pendingSave).toEqual({ candidateAssetId: 'legacy-candidate' });
    expectOriginalUntouched(item);
  });

  function batchFixture() {
    const first = { prismImportOwnerTabId: 'tab-a', prismTableId: 'first', prismMeta: { component: 'box' },
      prismTables: ['first', 'second', 'third'].map(id => ({ id, prismMeta: { component: 'box' } })) };
    const callbacks = {
      resolveComponent: meta => meta?.component,
      awaitReady: jest.fn(async () => {}),
      importTable: jest.fn(async (_file, type, table, token) => {
        api.assertImportBatchCurrent(token);
        const tabId = `tab-${table.id}`;
        workspace.tabs.push({ id: tabId, type });
        return { prismImportAccepted: true, prismImportOwnerTabId: tabId };
      })
    };
    return { first, callbacks };
  }

  test('publishes the final admission report only for completed import owners', async () => {
    const { first, callbacks } = batchFixture();
    const file = { name: 'study.prism' };
    const unrelated = { id: 'unrelated', type: 'box' };
    workspace.tabs.push(unrelated);
    const publishImportNotice = jest.fn();
    window.Shared.prismFidelityDetails = { publishImportNotice };
    const operation = api.beginImportOperation(file);
    try {
      // The raw parser rejected a summary that the final plan admits.
      operation.planLimitations = ['Table summary: Raw projection unsupported.'];
      first.prismTables.push({
        id: 'skipped', title: 'Unsupported source',
        prismMeta: { supported: false, unsupportedReason: 'Unsupported format.' }
      });
      const result = await api.runImportBatch(file, first, callbacks);
      expect(result.status).toBe('completed');
      expect(publishImportNotice).not.toHaveBeenCalled();
    } finally {
      api.endImportOperation(operation);
    }
    expect(publishImportNotice).toHaveBeenCalledTimes(1);
    const [owners, limitations] = publishImportNotice.mock.calls[0];
    expect(owners.map(tab => tab.id)).toEqual(['tab-a', 'tab-second', 'tab-third']);
    expect(owners).not.toContain(unrelated);
    expect(limitations).toEqual(['Table Unsupported source: Unsupported format.']);
  });

  test('batch readiness always uses the imported owner rather than the active sibling', async () => {
    const { first, callbacks } = batchFixture();
    const result = await api.runImportBatch({ name: 'study.prism' }, first, callbacks);
    expect(result.status).toBe('completed');
    expect(callbacks.awaitReady.mock.calls).toEqual([
      ['box', 'tab-a'], ['box', 'tab-second'], ['box', 'tab-third']
    ]);
  });

  test('batch imports every explicitly planned graph view while sharing a source table', async () => {
    const { first, callbacks } = batchFixture();
    first.prismGraphId = 'graph-a';
    first.prismImportViews = [
      { id: 'first:graph-a', tableId: 'first', graphId: 'graph-a', prismMeta: { component: 'box' } },
      { id: 'first:graph-b', tableId: 'first', graphId: 'graph-b', prismMeta: { component: 'scatter' } }
    ];

    const result = await api.runImportBatch({ name: 'study.prism' }, first, callbacks);

    expect(result.status).toBe('completed');
    expect(callbacks.importTable).toHaveBeenCalledTimes(1);
    expect(callbacks.importTable.mock.calls[0][1]).toBe('scatter');
    expect(callbacks.importTable.mock.calls[0][2]).toMatchObject({ tableId: 'first', graphId: 'graph-b' });
    expect(callbacks.awaitReady.mock.calls).toEqual([['box', 'tab-a'], ['scatter', 'tab-first:graph-b']]);
  });

  test('batch restores Prism graph sequence when the originally selected graph is not first', async () => {
    const { first, callbacks } = batchFixture();
    first.prismGraphId = 'graph-three';
    first.prismImportViews = [
      { id: 'first:graph-three', tableId: 'first', graphId: 'graph-three', prismMeta: { component: 'box' } },
      { id: 'first:graph-one', tableId: 'first', graphId: 'graph-one', prismMeta: { component: 'box' } },
      { id: 'first:graph-two', tableId: 'first', graphId: 'graph-two', prismMeta: { component: 'box' } }
    ];
    first.prismNativeGraphInventory = [
      { graphId: 'graph-one' }, { graphId: 'graph-two' }, { graphId: 'graph-three' }
    ];
    const untouched = { id: 'user-unrelated', type: 'scatter' };
    workspace.tabs.unshift(untouched);
    const result = await api.runImportBatch({ name: 'study.prism' }, first, callbacks);
    expect(result).toMatchObject({ status: 'completed' });
    expect(workspace.tabs.map(tab => tab.id)).toEqual([
      'user-unrelated', 'tab-first:graph-one', 'tab-first:graph-two', 'tab-a'
    ]);
    expect(workspace.tabs[0]).toBe(untouched);
  });

  test('Prism navigator ordering keeps linked owners contiguous', async () => {
    const { first, callbacks } = batchFixture();
    first.prismGraphId = 'graph-a';
    first.prismImportViews = [
      { id: 'graph-a', tableId: 'first', graphId: 'graph-a' },
      { id: 'graph-b', tableId: 'second', graphId: 'graph-b' },
      { id: 'graph-c', tableId: 'first', graphId: 'graph-c' }
    ].map(view => ({ ...view, prismMeta: { component: 'box' } }));
    first.prismNativeGraphInventory = first.prismImportViews;
    workspace.tabs[0].linkGroupId = 'shared-source';
    callbacks.importTable.mockImplementation(async (_file, type, view) => {
      const id = `tab-${view.id}`;
      workspace.tabs.push({ id, type, linkGroupId: view.tableId === 'first' ? 'shared-source' : null });
      return { prismImportAccepted: true, prismImportOwnerTabId: id };
    });
    await api.runImportBatch({ name: 'study.prism' }, first, callbacks);
    expect(workspace.tabs.map(tab => tab.id)).toEqual(['tab-a', 'tab-graph-c', 'tab-graph-b']);
  });

  test('PZFX graph ordinals reorder only imported owners without a native inventory', async () => {
    const { first, callbacks } = batchFixture();
    first.prismGraphId = 'graph-two';
    first.prismImportViews = [
      { id: 'first:graph-two', tableId: 'first', graphId: 'graph-two', prismGraphOrdinal: 1, prismMeta: { component: 'box' } },
      { id: 'first:graph-one', tableId: 'first', graphId: 'graph-one', prismGraphOrdinal: 0, prismMeta: { component: 'box' } }
    ];
    await api.runImportBatch({ name: 'study.pzfx' }, first, callbacks);
    expect(workspace.tabs.map(tab => tab.id)).toEqual(['tab-first:graph-one', 'tab-a']);
  });

  test('a completed document operation during readiness cancels later table launches', async () => {
    const { first, callbacks } = batchFixture();
    callbacks.awaitReady.mockImplementationOnce(async () => { workspace.documentGeneration = 1; });
    const result = await api.runImportBatch({ name: 'study.prism' }, first, callbacks);
    expect(result.status).toBe('cancelled');
    expect(callbacks.importTable).not.toHaveBeenCalled();

  });

  test('replacement during a later table readiness stops the rest of the batch', async () => {
    const { first, callbacks } = batchFixture();
    callbacks.awaitReady.mockImplementation(async (_type, owner) => {
      if (owner === 'tab-second') workspace.sourceDocuments = [];
    });
    const result = await api.runImportBatch({ name: 'study.prism' }, first, callbacks);
    expect(result.status).toBe('cancelled');
    expect(callbacks.importTable).toHaveBeenCalledTimes(1);
    expect(workspace.tabs.some(tab => tab.id === 'tab-third')).toBe(false);
  });

  test('a stale readiness failure is cancellation, not an error projected into the replacement', async () => {
    const { first, callbacks } = batchFixture();
    callbacks.awaitReady.mockImplementationOnce(async () => {
      workspace.tabs = [];
      throw new Error('Old component was disposed');
    });
    await expect(api.runImportBatch({ name: 'study.prism' }, first, callbacks))
      .resolves.toMatchObject({ status: 'cancelled' });
    expect(callbacks.importTable).not.toHaveBeenCalled();
  });

  test('a cancelled Prism operation cannot roll back replacement document tabs', async () => {
    const { first, callbacks } = batchFixture();
    const file = { name: 'study.prism' };
    const publishImportNotice = jest.fn();
    window.Shared.prismFidelityDetails = { publishImportNotice };
    const operation = api.beginImportOperation(file);
    window.Main.tabs = { closeTab: jest.fn() };
    callbacks.awaitReady.mockImplementationOnce(async () => {
      workspace.documentGeneration = 1;
      workspace.tabs = [{ id: 'replacement', type: 'box' }];
    });
    try {
      await expect(api.runImportBatch(file, first, callbacks)).resolves.toEqual({ status: 'cancelled' });
      api.abortImportOperation(operation);
      expect(operation.aborted).toBe(true);
      expect(workspace.tabs.map(tab => tab.id)).toEqual(['replacement']);
      expect(window.Main.tabs.closeTab).not.toHaveBeenCalled();
    } finally {
      api.endImportOperation(operation);
    }
    expect(publishImportNotice).not.toHaveBeenCalled();
  });
});
