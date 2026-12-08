describe('graphArchive payload lite load', () => {
  function installGraphArchiveWithZipLoadMock(files, transformsApi) {
    jest.resetModules();
    class JSZipMock {}
    JSZipMock.loadAsync = jest.fn(async () => ({
      file: path => {
        if (!Object.prototype.hasOwnProperty.call(files, path)) {
          return null;
        }
        return {
          async: async () => files[path]
        };
      }
    }));

    window.JSZip = JSZipMock;
    window.Shared = {
      dataTransforms: transformsApi || null
    };
    require('../../js/shared/graphArchive.js');
    return window.Shared.graphArchive;
  }

  afterEach(() => {
    delete window.JSZip;
    delete window.Shared;
  });

  test.each([3, 4])('rehydrates v%i payload data and sparse dataViews for lite payload mode', async version => {
    const files = {
      'manifest.json': JSON.stringify({
        format: 'venn-graph-archive',
        version,
        scope: 'tab',
        createdAt: new Date().toISOString(),
        activeIndex: 0,
        tabCount: 1,
        tabs: [{
          index: 0,
          title: 'XY Plots',
          type: 'scatter',
          folder: 'tabs/XY Plots',
          rawDataMode: 'matrix',
          payloadMode: 'lite',
          files: {
            payload: 'tabs/XY Plots/payload.json',
            rawCsv: 'tabs/XY Plots/raw/data.csv',
            exclusions: 'tabs/XY Plots/raw/exclusions.json',
            layout: 'tabs/XY Plots/layout.json'
          }
        }]
      }),
      'tabs/XY Plots/payload.json': JSON.stringify({
        type: 'scatter',
        config: { title: 'XY' },
        dataViews: {
          version: 1,
          activeViewId: 'view-2',
          views: [
            { id: 'raw', kind: 'raw', title: 'Raw' },
            {
              id: 'view-2',
              kind: 'derived',
              title: 'Derived',
              sourceViewId: 'raw',
              replayable: true,
              transformOptions: { headerRows: 0, startCol: 0 },
              transformSpec: { type: 'add', value: 1 }
            }
          ]
        },
        activeDataViewId: 'view-2'
      }),
      'tabs/XY Plots/raw/data.csv': 'A,B\r\n1,2',
      'tabs/XY Plots/raw/exclusions.json': JSON.stringify({ rows: [1], cols: [], cells: [] }),
      'tabs/XY Plots/layout.json': 'null'
    };
    const transformsApi = {
      applyTransform: jest.fn((matrix, spec) => ({
        ok: true,
        spec,
        data: Array.isArray(matrix) ? matrix.map(row => Array.isArray(row) ? row.slice() : row) : [],
        summary: { hydrated: true }
      }))
    };
    const graphArchive = installGraphArchiveWithZipLoadMock(files, transformsApi);

    const parsed = await graphArchive.parseArchiveBuffer(new Uint8Array([0x50, 0x4b, 0x03, 0x04]).buffer, {
      fileName: 'workspace.graph'
    });

    expect(parsed?.session?.tabs?.length).toBe(1);
    const payload = parsed.session.tabs[0].payload;
    expect(Array.isArray(payload.data)).toBe(true);
    expect(payload.data.length).toBe(2);
    expect(payload.exclusions).toEqual({ rows: [1], cols: [], cells: [] });
    expect(payload.dataViews.views[0].data).toEqual(payload.data);
    expect(Array.isArray(payload.dataViews.views[1].data)).toBe(true);
    expect(payload.dataViews.views[1].data.length).toBe(2);
    expect(transformsApi.applyTransform).toHaveBeenCalled();
  });

  test.each([3, 4])('v%i full payload mode reconciles stale top-level data to the serialized Raw DataView', async version => {
    const files = {
      'manifest.json': JSON.stringify({
        format: 'venn-graph-archive',
        version,
        scope: 'tab',
        activeIndex: 0,
        tabCount: 1,
        tabs: [{
          index: 0,
          title: 'XY Plots',
          type: 'scatter',
          payloadMode: 'full',
          rawDataMode: 'matrix',
          files: {
            payload: 'tabs/XY Plots/payload.json'
          }
        }]
      }),
      'tabs/XY Plots/payload.json': JSON.stringify({
        type: 'scatter',
        data: [['DERIVED-ACTIVE-PROJECTION']],
        dataViews: {
          version: 3,
          activeViewId: 'view-2',
          views: [
            { id: 'raw', kind: 'raw', title: 'Raw', data: [['RAW'], ['10']] },
            {
              id: 'view-2',
              kind: 'derived',
              title: 'Derived',
              sourceViewId: 'raw',
              transformSpec: { type: 'log10' },
              data: [['DERIVED-ACTIVE-PROJECTION']]
            }
          ]
        },
        activeDataViewId: 'view-2'
      })
    };
    const graphArchive = installGraphArchiveWithZipLoadMock(files, null);

    const parsed = await graphArchive.parseArchiveBuffer(new Uint8Array([0x50, 0x4b, 0x03, 0x04]).buffer);
    const payload = parsed.session.tabs[0].payload;

    expect(payload.data).toEqual([['RAW'], ['10']]);
    expect(payload.dataViews.activeViewId).toBe('view-2');
    expect(payload.dataViews.views[1].data).toEqual([['DERIVED-ACTIVE-PROJECTION']]);
  });

  test('replays a sparse PCA RNA-seq filtered view from canonical raw data', async () => {
    jest.resetModules();
    window.Shared = {};
    require('../../js/shared/dataTransforms.js');
    const transformsApi = window.Shared.dataTransforms;
    const files = {
      'manifest.json': JSON.stringify({
        format: 'venn-graph-archive',
        version: 4,
        scope: 'tab',
        activeIndex: 0,
        tabCount: 1,
        tabs: [{
          index: 0,
          title: 'PCA',
          type: 'pca',
          payloadMode: 'lite',
          rawDataMode: 'matrix',
          files: {
            payload: 'tabs/PCA/payload.json',
            rawCsv: 'tabs/PCA/raw/data.csv'
          }
        }]
      }),
      'tabs/PCA/payload.json': JSON.stringify({
        type: 'pca',
        dataViews: {
          version: 3,
          activeViewId: 'view-2',
          views: [
            { id: 'raw', kind: 'raw', title: 'Raw' },
            {
              id: 'view-2',
              kind: 'derived',
              title: 'RNA-seq log (filtered genes)',
              sourceViewId: 'raw',
              replayable: true,
              transformOptions: { headerRows: 2, startCol: 1 },
              transformSpec: {
                type: 'rnaSeqNormalizedLog',
                headerRows: 2,
                startCol: 1,
                labelCol: 0,
                topFeatureLimit: 2
              }
            }
          ]
        },
        activeDataViewId: 'view-2'
      }),
      'tabs/PCA/raw/data.csv': [
        'Label point,true,false,false',
        'Variable,S1,S2,S3',
        'stable-a,10,10,10',
        'variable-b,10,20,40',
        'stable-c,20,20,20',
        'variable-d,10,40,160'
      ].join('\r\n')
    };
    const graphArchive = installGraphArchiveWithZipLoadMock(files, transformsApi);

    const parsed = await graphArchive.parseArchiveBuffer(new Uint8Array([0x50, 0x4b, 0x03, 0x04]).buffer);
    const payload = parsed.session.tabs[0].payload;
    expect(payload.data).toHaveLength(6);
    expect(payload.dataViews.views[0].data).toEqual(payload.data);
    expect(payload.dataViews.views[1].data).toHaveLength(4);
    expect(payload.dataViews.views[1].data.slice(2).map(row => row[0]))
      .toEqual(['variable-d', 'variable-b']);
  });

  test('replays deterministic transform pipelines whose matrices were omitted from lite payloads', async () => {
    const files = {
      'manifest.json': JSON.stringify({
        format: 'venn-graph-archive',
        version: 4,
        scope: 'tab',
        activeIndex: 0,
        tabCount: 1,
        tabs: [{
          index: 0,
          title: 'Pipeline',
          type: 'scatter',
          payloadMode: 'lite',
          rawDataMode: 'matrix',
          files: {
            payload: 'tabs/Pipeline/payload.json',
            rawCsv: 'tabs/Pipeline/raw/data.csv'
          }
        }]
      }),
      'tabs/Pipeline/payload.json': JSON.stringify({
        type: 'scatter',
        dataViews: {
          version: 3,
          activeViewId: 'pipeline-view',
          views: [
            { id: 'raw', kind: 'raw', title: 'Raw' },
            {
              id: 'pipeline-view',
              kind: 'derived',
              title: 'Pipeline',
              sourceViewId: 'raw',
              replayable: true,
              transformOptions: { headerRows: 1, startCol: 1 },
              transformSpec: {
                type: 'pipeline',
                specs: [{ type: 'add', value: 1 }, { type: 'log2', pseudoCount: 1 }]
              }
            }
          ]
        },
        activeDataViewId: 'pipeline-view'
      }),
      'tabs/Pipeline/raw/data.csv': 'A,B\r\n1,2'
    };
    const transformsApi = {
      applyTransform: jest.fn(),
      applyPipeline: jest.fn((matrix, specs) => ({
        ok: true,
        data: [['A', 'B'], [1.5, 2]],
        steps: specs.map(spec => ({ ok: true, spec }))
      }))
    };
    const graphArchive = installGraphArchiveWithZipLoadMock(files, transformsApi);

    const parsed = await graphArchive.parseArchiveBuffer(new Uint8Array([0x50, 0x4b, 0x03, 0x04]).buffer);
    const payload = parsed.session.tabs[0].payload;

    expect(transformsApi.applyPipeline).toHaveBeenCalledWith(
      payload.dataViews.views[0].data,
      [{ type: 'add', value: 1 }, { type: 'log2', pseudoCount: 1 }],
      { headerRows: 1, startCol: 1, sourceExclusions: null }
    );
    expect(transformsApi.applyTransform).not.toHaveBeenCalled();
    expect(payload.dataViews.views[1].data).toEqual([['A', 'B'], [1.5, 2]]);
  });

  test('retains non-replayable lite DataViews verbatim instead of attempting reconstruction', async () => {
    const files = {
      'manifest.json': JSON.stringify({
        format: 'venn-graph-archive',
        version: 4,
        scope: 'tab',
        activeIndex: 0,
        tabCount: 1,
        tabs: [{
          index: 0,
          title: 'Heatmap',
          type: 'heatmap',
          payloadMode: 'lite',
          rawDataMode: 'matrix',
          files: {
            payload: 'tabs/Heatmap/payload.json',
            rawCsv: 'tabs/Heatmap/raw/data.csv'
          }
        }]
      }),
      'tabs/Heatmap/payload.json': JSON.stringify({
        type: 'heatmap',
        dataViews: {
          version: 3,
          activeViewId: 'correlation',
          views: [
            { id: 'raw', kind: 'raw', title: 'Raw' },
            {
              id: 'correlation',
              kind: 'derived',
              title: 'Correlation',
              sourceViewId: 'raw',
              replayable: false,
              transformSpec: { type: 'heatmapCorrelationMatrix' },
              data: [['Feature', 'A'], ['A', 1]]
            }
          ]
        },
        activeDataViewId: 'correlation'
      }),
      'tabs/Heatmap/raw/data.csv': 'Feature,A\r\nA,10'
    };
    const transformsApi = {
      applyTransform: jest.fn(),
      applyPipeline: jest.fn()
    };
    const graphArchive = installGraphArchiveWithZipLoadMock(files, transformsApi);

    const parsed = await graphArchive.parseArchiveBuffer(new Uint8Array([0x50, 0x4b, 0x03, 0x04]).buffer);
    const payload = parsed.session.tabs[0].payload;

    expect(payload.data).toEqual([['Feature', 'A'], ['A', '10']]);
    expect(payload.dataViews.views[1].data).toEqual([['Feature', 'A'], ['A', 1]]);
    expect(transformsApi.applyTransform).not.toHaveBeenCalled();
    expect(transformsApi.applyPipeline).not.toHaveBeenCalled();
  });

});
