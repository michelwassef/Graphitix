const JSZip = require('jszip');
const { webcrypto } = require('crypto');
const { Blob } = require('buffer');

const originalWindowBlob = window.Blob;

async function sha256(bytes) {
  const value = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || 0);
  const digest = await webcrypto.subtle.digest('SHA-256', value);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

function createSourceFixture() {
  const bytes = new Uint8Array(Buffer.from('original Prism project bytes'));
  return sha256(bytes).then(baselineHash => ({
    bytes,
    sourceDocuments: [{
      sourceId: 'prism-source-a',
      schemaVersion: 1,
      sourceFormat: 'prism',
      originalName: 'original.prism',
      baselineAssetId: 'prism-source-a',
      baselineByteLength: bytes.byteLength,
      baselineHash
    }],
    sourceAssets: [{ sourceId: 'prism-source-a', bytes }],
    tabs: [{
      title: 'Imported box plot',
      type: 'box',
      prismImportName: 'original.prism',
      payload: { type: 'box', data: [['Group A'], [1]], config: {} },
      layout: null,
      prismBinding: {
        schemaVersion: 1,
        sourceId: 'prism-source-a',
        dataSheetId: 'sheet-a',
        tableId: 'table-a',
        datasetIds: ['dataset-a']
      }
    }]
  }));
}

describe('graph archive retained Prism sources', () => {
  let graphArchive;

  beforeEach(() => {
    jest.resetModules();
    window.Shared = { prismDocument: { sha256 } };
    window.JSZip = JSZip;
    window.Blob = Blob;
    require('../../js/shared/graphArchive.js');
    graphArchive = window.Shared.graphArchive;
  });

  afterEach(() => {
    delete window.Shared;
    delete window.JSZip;
    window.Blob = originalWindowBlob;
  });

  test('round-trips exact source bytes and tab identity metadata', async () => {
    const fixture = await createSourceFixture();
    fixture.projectDetails = [{ id: 'project', title: 'Project details', notes: 'Shared context', fields: [{ id: 'new:1234567890abcdef1234567890abcdef', name: 'Batch', value: '42' }] }];
    fixture.sourceDocuments[0].projectNotes = [{ id: 'info', title: 'Project info', notes: 'Prism notes', nativeFormattingOmitted: true, fields: [
      { id: 'native:2', name: 'Study', value: 'B' }, { id: 'native:0', name: 'Study', value: 'A' }
    ] }];
    const archive = await graphArchive.buildArchiveBlob({
      ...fixture,
      activeIndex: 0,
      scope: 'workspace',
      fileName: 'linked.graph',
      useWorker: false
    });

    const parsed = await graphArchive.parseArchiveBuffer(await archive.arrayBuffer());

    expect(parsed.session.tabs[0].prismBinding).toEqual(fixture.tabs[0].prismBinding);
    expect(parsed.session.tabs[0].prismImportName).toBe(fixture.tabs[0].prismImportName);
    expect(parsed.session.projectDetails).toEqual(fixture.projectDetails);
    expect(parsed.session.sourceDocuments[0].projectNotes).toEqual(fixture.sourceDocuments[0].projectNotes);
    expect(parsed.session.sourceDocuments).toHaveLength(1);
    expect(parsed.session.sourceDocuments[0].baselineHash).toBe(fixture.sourceDocuments[0].baselineHash);
    expect(parsed.sourceAssets).toHaveLength(1);
    expect(parsed.sourceAssets[0].bytes).toEqual(fixture.bytes);
  });

  test('round-trips edited tab state, owner cache, and native provenance together', async () => {
    const fixture = await createSourceFixture();
    fixture.tabs[0] = {
      ...fixture.tabs[0],
      runtimeTabId: 'runtime-tab-a',
      payload: {
        ...fixture.tabs[0].payload,
        exclusions: { cells: [{ row: 1, column: 0, flag: 'EXCLUDED' }] },
        config: {
          graphType: 'box',
          statistics: { test: 'wilcoxon', confidence: 0.95 },
          styles: { fill: '#008000', stroke: '#111111' }
        }
      },
      layout: { svgBox: { style: { width: 640, aspectRatio: 1.4 } }, graphView: { zoomLevel: 1.25 } },
      uiState: { toolbar: { activePanel: 'statistics' }, table: { scrollTop: 42 } },
      archiveRenderCache: {
        __graphitixRenderCache: { version: 3, component: 'box', type: 'box', tabId: 'runtime-tab-a', complete: true },
        plot: { frame: { width: 640, height: 457 } }
      },
      archiveRenderCacheSignature: 'payload-after-edit',
      archiveRenderCacheLayoutSignature: 'layout-after-edit'
    };
    fixture.tabs[0].prismBinding = {
      ...fixture.tabs[0].prismBinding,
      graphId: 'graph-native-a',
      savebackProof: { schemaVersion: 6, nativeProfile: 'prism-v10' }
    };

    const archive = await graphArchive.buildArchiveBlob({ ...fixture, useWorker: false });
    const parsed = await graphArchive.parseArchiveBuffer(await archive.arrayBuffer());
    const tab = parsed.session.tabs[0];

    expect(tab.payload).toEqual(fixture.tabs[0].payload);
    expect(tab.layout).toEqual(fixture.tabs[0].layout);
    expect(tab.uiState).toEqual(fixture.tabs[0].uiState);
    expect(tab.archiveRenderCache).toEqual(fixture.tabs[0].archiveRenderCache);
    expect(tab.archiveRenderCacheSignature).toBe('payload-after-edit');
    expect(tab.archiveRenderCacheLayoutSignature).toBe('layout-after-edit');
    expect(tab.prismBinding).toEqual(fixture.tabs[0].prismBinding);
    expect(parsed.session.sourceDocuments[0].baselineHash).toBe(fixture.sourceDocuments[0].baselineHash);
    expect(parsed.sourceAssets[0].bytes).toEqual(fixture.bytes);
  });

  test('persists independent native source proofs and rejects corrupted proof references', async () => {
    const fixture = await createSourceFixture();
    require('../../js/shared/prismCapabilities.js');
    require('../../js/shared/prismDocument.js');
    const doc = window.Shared.prismDocument;
    const descriptor = fixture.sourceDocuments[0], tab = fixture.tabs[0];
    const binding = {...tab.prismBinding,sourceFormat:'prism',tableType:'column',dataFormat:'y_single',
      sourceTableOnly:true,graphId:'',savebackProof:null,
      sourceProjection:{version:1,width:1,cells:[[0],[1]],local:[[''],['']]}};
    tab.prismBinding = binding;
    doc.registerSourceTableProof(descriptor,await doc.createSourceTableProof(descriptor,binding,tab.payload.data));
    const blob = await graphArchive.buildArchiveBlob({...fixture,useWorker:false});
    const buffer = await blob.arrayBuffer();
    const parsed = await graphArchive.parseArchiveBuffer(buffer);
    expect(parsed.session.sourceDocuments[0].sourceTableProofs).toEqual(descriptor.sourceTableProofs);
    expect(parsed.session.tabs[0].prismBinding).toEqual(binding);
    expect(parsed.sourceAssets[0].bytes).toEqual(fixture.bytes);
    for(const corruption of ['duplicate','wrong-source','wrong-dataset','missing']){
      const zip = await JSZip.loadAsync(buffer);
      const manifest = JSON.parse(await zip.file('manifest.json').async('string'));
      const saved = manifest.sourceDocuments[0], proof = saved.sourceTableProofs[0];
      if(corruption==='duplicate')saved.sourceTableProofs.push({...proof});
      if(corruption==='wrong-source')proof.sourceHash='0'.repeat(64);
      if(corruption==='wrong-dataset')proof.datasetIds=['another-dataset'];
      if(corruption==='missing')delete saved.sourceTableProofs;
      zip.file('manifest.json',JSON.stringify(manifest));
      await expect(graphArchive.parseArchiveBuffer(await zip.generateAsync({type:'arraybuffer'})))
        .rejects.toThrow(/source-table proof/);
    }
  });

  test('PZFX source identity compares exact historical aliases without rewriting the saved binding or proof', async () => {
    const fixture = await createSourceFixture();
    require('../../js/shared/prismCapabilities.js');
    require('../../js/shared/prismDocument.js');
    const doc = window.Shared.prismDocument;
    const descriptor = fixture.sourceDocuments[0], tab = fixture.tabs[0];
    descriptor.sourceFormat = 'pzfx';
    descriptor.originalName = 'original.pzfx';
    const common = {...tab.prismBinding,sourceFormat:'pzfx',tableId:'Table0',dataSheetId:'Table0',
      tableType:'xy',dataFormat:'y_single',graphId:'pzfx-template:0:graph:0'};
    const canonical = {...common,datasetIds:['Table0:Y1'],xDatasetId:'Table0:x',rowTitlesDatasetId:''};
    const legacy = {...common,datasetIds:['pzfx:Table0:Y1'],xDatasetId:'pzfx:Table0:x',rowTitlesDatasetId:''};
    const matrix = [['X','A'],[1,2]];
    const proof = await doc.createSourceTableProof(descriptor,canonical,matrix);
    const oldProof = {...proof,datasetIds:legacy.datasetIds.slice(),xDatasetId:legacy.xDatasetId};
    descriptor.sourceTableProofs = [oldProof];
    tab.prismBinding = legacy;
    tab.payload.data = matrix;
    expect(doc.registerSourceTableProof(descriptor,proof)).toBe(oldProof);
    expect(doc.validateSourceBindingProof(descriptor,canonical)).toBe(oldProof);
    expect(doc.validateSourceBindingProof(descriptor,legacy)).toBe(oldProof);
    expect(await doc.createSourceTableProof(descriptor,legacy,matrix)).toEqual(proof);
    for(const bad of [{...canonical,datasetIds:['pzfx:Table1:Y1']},
      {...canonical,datasetIds:['pzfx:Table0:Y2']},{...canonical,xDatasetId:'pzfx:Table0:Y1'}]){
      expect(()=>doc.validateSourceBindingProof(descriptor,bad)).toThrow(/source-table proof/);
    }
    expect(()=>doc.registerSourceTableProof(descriptor,{...proof,matrixHash:'a'.repeat(64)})).toThrow(/Conflicting/);
    expect(()=>doc.validateSourceBindingProof({...descriptor,sourceFormat:'prism'},canonical)).toThrow(/source-table proof/);
    const archive=await graphArchive.buildArchiveBlob({...fixture,useWorker:false});
    const parsed=await graphArchive.parseArchiveBuffer(await archive.arrayBuffer());
    expect(parsed.session.tabs[0].prismBinding).toEqual(legacy);
    expect(parsed.session.sourceDocuments[0].sourceTableProofs).toEqual([oldProof]);
    expect(parsed.sourceAssets[0].bytes).toEqual(fixture.bytes);
  });


  test('retained raw native sources are not entered-summary owners', async () => {
    const fixture = await createSourceFixture();
    require('../../js/shared/prismCapabilities.js');
    require('../../js/shared/prismDocument.js');
    const doc = window.Shared.prismDocument;
    const tab = fixture.tabs[0];
    const binding = {...tab.prismBinding,sourceFormat:'prism',tableType:'column',dataFormat:'y_single',
      retentionOnly:true,graphId:'native-graph-a',savebackProof:null};
    tab.prismBinding = binding;
    expect(doc.isSummarySourceBinding(binding)).toBe(false);
    expect(doc.isSummaryWritebackBinding(binding)).toBe(false);
    expect(()=>doc.bindingSignature(binding,tab.payload)).not.toThrow();
    const typed = {...tab.payload,config:{inputData:{}}};
    expect(()=>doc.bindingSignature(binding,typed)).toThrow(/summary provenance/);
    const entered = {...binding,dataFormat:'y_sd_n'};
    expect(doc.isSummarySourceBinding(entered)).toBe(true);
    expect(doc.isSummaryWritebackBinding(entered)).toBe(false);
    expect(()=>doc.bindingSignature(entered,typed)).not.toThrow();
    expect(()=>doc.bindingSignature(entered,tab.payload)).toThrow(/summary provenance/);
    const retainedTable={...binding,retentionOnly:undefined,tableRetentionOnly:true,
      savebackProof:{prismGraphBinaryHash:'a'.repeat(64)}};
    expect(doc.isSummarySourceBinding(retainedTable)).toBe(false);
    expect(doc.isSummarySourceBinding({...retainedTable,dataFormat:'y_se_n'})).toBe(true);
    const blob = await graphArchive.buildArchiveBlob({...fixture,useWorker:false});
    const parsed = await graphArchive.parseArchiveBuffer(await blob.arrayBuffer());
    expect(parsed.session.tabs[0].prismBinding).toEqual(binding);
    expect(parsed.session.tabs[0].payload).toEqual(tab.payload);
    expect(parsed.sourceAssets[0].bytes).toEqual(fixture.bytes);
  });

  test('rejects source bytes that no longer match the recorded hash', async () => {
    const fixture = await createSourceFixture();
    const archive = await graphArchive.buildArchiveBlob({
      ...fixture,
      activeIndex: 0,
      scope: 'workspace',
      fileName: 'linked.graph',
      useWorker: false
    });
    const zip = await JSZip.loadAsync(await archive.arrayBuffer());
    zip.file('sources/prism-source-a/baseline.prism', new Uint8Array(Buffer.from('changed source bytes')));
    const tampered = await zip.generateAsync({ type: 'arraybuffer' });

    await expect(graphArchive.parseArchiveBuffer(tampered))
      .rejects.toThrow('Prism source asset integrity check failed');
  });

  test('portable recovery keeps candidate evidence without exporting runtime storage ownership', async () => {
    const fixture = await createSourceFixture();
    Object.assign(fixture.sourceDocuments[0], {
      previousBaselineAssetId: 'another-live-baseline',
      pendingSave: { candidateAssetId: 'another-live-candidate', candidateHash: 'a'.repeat(64), bindingProofs: [] }
    });
    const archive = await graphArchive.buildArchiveBlob({ ...fixture, useWorker: false });
    const parsed = await graphArchive.parseArchiveBuffer(await archive.arrayBuffer());
    expect(parsed.session.sourceDocuments[0]).toMatchObject({ previousBaselineAssetId: null,
      pendingSave: { candidateAssetId: null, candidateHash: 'a'.repeat(64), bindingProofs: [] } });
    expect(fixture.sourceDocuments[0].pendingSave.candidateAssetId).toBe('another-live-candidate');
  });

  test.each(['schema-version', 'binding-mismatch'])('rejects inconsistent source metadata: %s', async corruption => {
    const fixture = await createSourceFixture();
    const archive = await graphArchive.buildArchiveBlob({ ...fixture, useWorker: false });
    const zip = await JSZip.loadAsync(await archive.arrayBuffer());
    const manifest = JSON.parse(await zip.file('manifest.json').async('string'));
    if (corruption === 'schema-version') manifest.sourceDocuments[0].schemaVersion = 2;
    else manifest.tabs[0].prismBinding.graphId = 'unrelated-graph';
    zip.file('manifest.json', JSON.stringify(manifest));

    await expect(graphArchive.parseArchiveBuffer(await zip.generateAsync({ type: 'arraybuffer' })))
      .rejects.toThrow(corruption === 'schema-version'
        ? 'unsupported source schema' : 'Prism tab binding metadata disagrees');
  });
});
