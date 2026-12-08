const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { webcrypto } = require('crypto');

describe('graphArchive worker schema', () => {
  class JSZipMock {
    constructor() {
      this._files = {};
      this._options = {};
      JSZipMock.__lastInstance = this;
    }

    file(filePath, content, options) {
      this._files[filePath] = content;
      this._options[filePath] = options;
      return this;
    }

    async generateAsync() {
      JSZipMock.__lastFiles = { ...this._files };
      JSZipMock.__lastOptions = { ...this._options };
      return new ArrayBuffer(2);
    }
  }

  function loadWorker() {
    JSZipMock.__lastFiles = {};
    JSZipMock.__lastOptions = {};
    JSZipMock.__lastInstance = null;
    const workerPath = path.join(__dirname, '../..', 'js', 'workers', 'graphArchive.worker.js');
    const workerDir = path.dirname(workerPath);
    const source = fs.readFileSync(workerPath, 'utf8');
    const messages = [];
    let context;
    const self = {
      JSZip: JSZipMock,
      crypto: webcrypto,
      importScripts: jest.fn(scriptPath => {
        if (/^https?:\/\//i.test(String(scriptPath || ''))) {
          return;
        }
        const resolved = path.resolve(workerDir, scriptPath);
        const importedSource = fs.readFileSync(resolved, 'utf8');
        vm.runInContext(importedSource, context, { filename: resolved });
      }),
      postMessage: message => {
        messages.push(message);
      }
    };
    context = vm.createContext({
      self,
      console,
      Object,
      String,
      Number,
      Array,
      ArrayBuffer,
      Date,
      JSON,
      RegExp,
      Math,
      Set
    });
    vm.runInContext(source, context, { filename: workerPath });
    return { self, messages };
  }

  async function buildWorkerFiles(payload) {
    const { self, messages } = loadWorker();
    await self.onmessage({
      data: {
        id: 'archive-1',
        action: 'build-archive',
        payload
      }
    });
    expect(messages[0]).toEqual(expect.objectContaining({ ok: true }));
    return { ...JSZipMock.__lastFiles };
  }

  async function buildMainFiles(payload) {
    jest.resetModules();
    JSZipMock.__lastFiles = {};
    JSZipMock.__lastOptions = {};
    JSZipMock.__lastInstance = null;
    window.Shared = {};
    window.Shared.prismDocument = {
      sha256: async bytes => {
        const value = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || 0);
        const digest = await webcrypto.subtle.digest('SHA-256', value);
        return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      }
    };
    window.JSZip = JSZipMock;
    require('../../js/shared/graphArchive.js');
    await window.Shared.graphArchive.buildArchiveBlob({
      ...payload,
      useWorker: false
    });
    return { ...JSZipMock.__lastFiles };
  }

  function normalizeManifestForParity(manifestText) {
    const manifest = JSON.parse(manifestText);
    delete manifest.createdAt;
    return manifest;
  }

  afterEach(() => {
    delete window.Shared;
    delete window.JSZip;
  });

  test('build-archive writes ui-state.json and advertises it in the manifest', async () => {
    const files = await buildWorkerFiles({
      tabs: [{
        title: 'Box on Data',
        type: 'box',
        payload: { type: 'box', data: [['', 'A'], ['s1', 1]], config: {} },
        layout: { version: 1, component: 'box' },
        uiState: {
          toolbarActiveSection: 'data',
          component: {
            table: {
              firstDisplayedRow: 12,
              scrollTopPx: 360,
              selection: { from: { row: 2, col: 1 }, to: { row: 4, col: 1 } }
            }
          }
        }
      }],
      activeIndex: 0,
      scope: 'workspace',
      fileName: 'worker.graph',
      payloadMode: 'full',
      compression: 'STORE'
    });

    const manifest = JSON.parse(files['manifest.json']);
    const uiStatePath = manifest.tabs[0].files.uiState;

    expect(uiStatePath).toBe('tabs/Box on Data/ui-state.json');
    expect(JSON.parse(files[uiStatePath])).toEqual({
      toolbarActiveSection: 'data',
      component: {
        table: {
          firstDisplayedRow: 12,
          scrollTopPx: 360,
          selection: { from: { row: 2, col: 1 }, to: { row: 4, col: 1 } }
        }
      }
    });
  });

  test('worker loads Prism capability declarations before document helpers', () => {
    const { self } = loadWorker();
    expect(self.Shared.prismCapabilities?.contract?.profile?.id).toBeTruthy();
    expect(self.Shared.prismDocument).toBeTruthy();
  });

  test('worker and main-thread builders both source raw.csv from the Raw DataView', async () => {
    const payload = {
      tabs: [{
        title: 'Derived active',
        type: 'scatter',
        payload: {
          type: 'scatter',
          data: [['DERIVED']],
          dataViews: {
            version: 3,
            activeViewId: 'view-2',
            views: [
              { id: 'raw', kind: 'raw', title: 'Raw', data: [['RAW'], [10]] },
              { id: 'view-2', kind: 'derived', title: 'Derived', sourceViewId: 'raw', data: [['DERIVED'], [1]] }
            ]
          },
          activeDataViewId: 'view-2',
          config: {}
        },
        layout: null
      }],
      activeIndex: 0,
      scope: 'tab',
      fileName: 'raw-contract.graph',
      payloadMode: 'full',
      compression: 'STORE'
    };

    const mainFiles = await buildMainFiles(payload);
    const workerFiles = await buildWorkerFiles(payload);
    const mainManifest = JSON.parse(mainFiles['manifest.json']);
    const workerManifest = JSON.parse(workerFiles['manifest.json']);
    const mainRawPath = mainManifest.tabs[0].files.rawCsv;
    const workerRawPath = workerManifest.tabs[0].files.rawCsv;

    expect(mainFiles[mainRawPath]).toBe('RAW\r\n10');
    expect(workerFiles[workerRawPath]).toBe('RAW\r\n10');
    expect(workerFiles[workerRawPath]).toBe(mainFiles[mainRawPath]);

    const mainPayloadPath = mainManifest.tabs[0].files.payload;
    const workerPayloadPath = workerManifest.tabs[0].files.payload;
    expect(JSON.parse(mainFiles[mainPayloadPath]).data).toEqual([['RAW'], [10]]);
    expect(JSON.parse(workerFiles[workerPayloadPath]).data).toEqual([['RAW'], [10]]);
  });

  test('worker and main-thread builders preserve only linked Prism sources and bindings', async () => {
    const bytes = new TextEncoder().encode('opaque Prism source bytes');
    const digest = await webcrypto.subtle.digest('SHA-256', bytes);
    const baselineHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    const sourceDocuments = ['source-a', 'source-b'].map(sourceId => ({
      sourceId,
      schemaVersion: 1,
      sourceFormat: 'prism',
      originalName: `${sourceId}.prism`,
      baselineAssetId: sourceId,
      baselineByteLength: bytes.byteLength,
      baselineHash
    }));
    const payload = {
      tabs: [{
        title: 'Linked graph',
        type: 'box',
        payload: { type: 'box', data: [['A'], [1]], config: {} },
        prismBinding: { schemaVersion: 1, sourceId: 'source-a', dataSheetId: 'sheet-1', tableId: 'table-1', datasetIds: ['y-1'] }
      }],
      sourceDocuments,
      sourceAssets: sourceDocuments.map(document => ({ sourceId: document.sourceId, bytes })),
      activeIndex: 0,
      scope: 'tab',
      fileName: 'linked.graph',
      payloadMode: 'full',
      compression: 'STORE'
    };

    const mainFiles = await buildMainFiles(payload);
    const workerFiles = await buildWorkerFiles(payload);
    const mainManifest = JSON.parse(mainFiles['manifest.json']);
    const workerManifest = JSON.parse(workerFiles['manifest.json']);
    const sourcePath = 'sources/source-a/baseline.prism';

    expect(mainManifest.sourceDocuments).toHaveLength(1);
    expect(workerManifest.sourceDocuments).toHaveLength(1);
    expect(mainManifest.sourceDocuments[0].sourceId).toBe('source-a');
    expect(workerManifest.sourceDocuments[0].sourceId).toBe('source-a');
    expect(mainManifest.tabs[0].prismBinding).toEqual(payload.tabs[0].prismBinding);
    expect(workerManifest.tabs[0].prismBinding).toEqual(payload.tabs[0].prismBinding);
    expect(new Uint8Array(mainFiles[sourcePath])).toEqual(bytes);
    expect(new Uint8Array(workerFiles[sourcePath])).toEqual(bytes);
    expect(mainFiles['sources/source-b/baseline.prism']).toBeUndefined();
    expect(workerFiles['sources/source-b/baseline.prism']).toBeUndefined();
    expect(JSON.parse(mainFiles[mainManifest.tabs[0].files.tab]).prismBinding)
      .toEqual(payload.tabs[0].prismBinding);
    expect(JSON.parse(workerFiles[workerManifest.tabs[0].files.tab]).prismBinding)
      .toEqual(payload.tabs[0].prismBinding);
  });


  test('worker and main-thread lite payloads retain derived matrices without verified replay proof', async () => {
    const payload = {
      tabs: [{
        title: 'Lite DataViews',
        type: 'heatmap',
        payload: {
          type: 'heatmap',
          data: [['RAW']],
          dataViews: {
            version: 3,
            activeViewId: 'materialized',
            views: [
              { id: 'raw', kind: 'raw', data: [['RAW']] },
              {
                id: 'replayable',
                kind: 'derived',
                sourceViewId: 'raw',
                replayable: true,
                transformOptions: { headerRows: 0, startCol: 0 },
                transformSpec: { type: 'add', value: 1 },
                data: [['REPLAYABLE']]
              },
              {
                id: 'materialized',
                kind: 'derived',
                sourceViewId: 'raw',
                replayable: false,
                transformOptions: null,
                transformSpec: { type: 'heatmapCorrelationMatrix' },
                data: [['MATERIALIZED']]
              }
            ]
          },
          activeDataViewId: 'materialized',
          config: {}
        },
        layout: null
      }],
      activeIndex: 0,
      scope: 'tab',
      fileName: 'lite-dataviews.graph',
      payloadMode: 'lite',
      compression: 'STORE'
    };

    const mainFiles = await buildMainFiles(payload);
    const workerFiles = await buildWorkerFiles(payload);
    const mainManifest = JSON.parse(mainFiles['manifest.json']);
    const workerManifest = JSON.parse(workerFiles['manifest.json']);
    const mainPayload = JSON.parse(mainFiles[mainManifest.tabs[0].files.payload]);
    const workerPayload = JSON.parse(workerFiles[workerManifest.tabs[0].files.payload]);
    const mainConfig = JSON.parse(mainFiles[mainManifest.tabs[0].files.config]);
    const workerConfig = JSON.parse(workerFiles[workerManifest.tabs[0].files.config]);

    expect(mainPayload.dataViews).toEqual(workerPayload.dataViews);
    expect(Object.prototype.hasOwnProperty.call(mainPayload.dataViews.views[0], 'data')).toBe(false);
    expect(mainPayload.dataViews.views[1].data).toEqual([['REPLAYABLE']]);
    expect(mainPayload.dataViews.views[2].data).toEqual([['MATERIALIZED']]);
    expect(mainConfig.dataViews.views.every(view => !Object.prototype.hasOwnProperty.call(view, 'data'))).toBe(true);
    expect(workerConfig.dataViews.views.every(view => !Object.prototype.hasOwnProperty.call(view, 'data'))).toBe(true);
  });

  test('main-thread and worker archive builders advertise the same schema files', async () => {
    const payload = {
      tabs: [{
        title: 'Box/One',
        type: 'box',
        prismImportName: 'Imported source.prism',
        payload: {
          type: 'box',
          data: [['Group A', 'Group B'], [1, 2]],
          exclusions: { rows: [2], cols: [], cells: [] },
          config: { stats: { test: 'anova' } },
          dataViews: {
            activeViewId: 'filtered',
            views: [
              { id: 'base', data: [['Group A', 'Group B'], [1, 2]] },
              { id: 'filtered', data: [['Group A'], [1]] }
            ]
          }
        },
        layout: { version: 1, component: 'box' },
        previewMarkup: '<svg></svg>',
        previewSignature: 'preview:sig',
        previewMeta: { rows: 2 },
        archiveRenderCache: { plot: '<svg data-cache="1"></svg>' },
        archiveRenderCacheSignature: 'payload:sig',
        archiveRenderCacheLayoutSignature: 'layout:sig',
        uiState: {
          toolbarActiveSection: 'data',
          component: {
            table: {
              firstDisplayedRow: 5
            }
          }
        }
      }],
      activeIndex: 0,
      scope: 'workspace',
      fileName: 'parity.graph',
      payloadMode: 'full',
      compression: 'STORE'
    };

    const mainFiles = await buildMainFiles(payload);
    const workerFiles = await buildWorkerFiles(payload);
    const mainManifest = normalizeManifestForParity(mainFiles['manifest.json']);
    const workerManifest = normalizeManifestForParity(workerFiles['manifest.json']);

    expect(workerManifest).toEqual(mainManifest);
    expect(Object.keys(workerFiles).sort()).toEqual(Object.keys(mainFiles).sort());
    const entry = mainManifest.tabs[0];
    expect(entry.prismImportName).toBe('Imported source.prism');
    expect(JSON.parse(workerFiles[entry.files.tab]).prismImportName).toBe(entry.prismImportName);
    Object.values(entry.files).filter(Boolean).forEach(filePath => {
      expect(mainFiles[filePath]).toBeDefined();
      expect(workerFiles[filePath]).toBeDefined();
      if(filePath === entry.files.tab){
        expect(JSON.parse(workerFiles[filePath])).toEqual(JSON.parse(mainFiles[filePath]));
      }else{
        expect(workerFiles[filePath]).toEqual(mainFiles[filePath]);
      }
    });
    expect(workerFiles['README.txt']).toContain('ui-state.json');
    expect(mainFiles['README.txt']).toContain('ui-state.json');
  });
});
